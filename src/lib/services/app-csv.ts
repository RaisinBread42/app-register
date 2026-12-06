import {eq, sql} from 'drizzle-orm';
import {
  APP_CSV_COLUMN,
  BYTES_PER_MB,
  APP_CSV_COLUMNS,
  APP_CSV_REQUIRED,
  ASSET_CSV_COLUMNS,
  CSV_IMPORT_MAX_BYTES,
  CSV_IMPORT_MAX_ROWS,
  CSV_LIST_SEPARATOR,
  IMPORT_ROW_ACTION,
  ON_DUPLICATE,
  ON_DUPLICATES,
  PERSON_STATUS,
  type ImportRowAction,
  type OnDuplicate,
} from '@/lib/constants';
import {parseCsvRecords, toCsv, unescapeFormula, type CsvLine} from '@/lib/csv';
import type {AppDatabase} from '@/lib/db/client';
import {people} from '@/lib/db/schema';
import {sha256Hex} from '@/lib/hash';
import {todayIso} from '@/lib/notice-alerts';
import type {Actor} from './actor';
import {createApp, listActiveApps, updateApp, validateCreateAppInput, validateEnvironments, type AppView, type CreateAppInput, type UpdateAppInput} from './apps';
import type {ImportSummary} from './dependency-import';
import {ValidationError} from './errors';
import {createPerson, isValidEmail} from './people';
import {appsRoom, assertRoomForApps, getPlanUsage} from './plans';
import {assertNoDemoData, DEMO_DATA_NOT_EXPORTED} from './workspaces';

/**
 * [39] Applications to and from CSV (spec §3 P1 bulk import, §9). An import is a dry run first: each row says
 * whether it will be created, update an application already registered (same name and supplier), be skipped,
 * or what is wrong with it. Nothing is written until the commit, which applies exactly that plan in one
 * transaction, or refuses if the file or the register changed since. Owners are matched to People by email;
 * someone not there yet is added with the name in the file. Imported text is only ever stored, never run.
 */

type AppColumn = (typeof APP_CSV_COLUMNS)[number];
/** [96] Any column an import may name: the application's, and the asset import's CIMA columns. */
type Column = (typeof ASSET_CSV_COLUMNS)[number];
type CsvRecord = Record<AppColumn, string>;
/** One data row of the file: its line, and the value of each column the file has (a column it leaves out is absent). */
export type FileValues = Partial<Record<Column, string>>;
type FileRow = {line: number; values: FileValues; hasExtraCells: boolean};

export type ImportRowPlan = {line: number; name: string; action: ImportRowAction; appId: string | null; errors: string[]};

export type ImportPlan = {
  rows: ImportRowPlan[];
  counts: Record<ImportRowAction, number>;
  /** People the commit adds, by name (their emails are in the file). */
  newPeople: string[];
  /** What the commit checks it is still applying. */
  planHash: string;
  /** [83] How many more active applications the plan has room for; null when it has no limit. */
  appsRoom: number | null;
};

/** A row's plan and what the commit writes: the fields the file gives (an update keeps the others) and when its target last changed. */
export type PlannedRow = ImportRowPlan & {input: UpdateAppInput | null; targetUpdatedAt: string | null; values: FileValues};
/** The plan, the people it adds (email to name) and the stand-in id each new email has until the commit adds them. */
export type Plan = {rows: PlannedRow[]; newPeople: Map<string, string>; placeholders: Map<string, string>; planHash: string};

const CENTS = 100;
const COST_PATTERN = /^\d+(\.\d{1,2})?$/;
const PLACEHOLDER_PREFIX = '00000000-0000-4000-8000-';
const PLACEHOLDER_DIGITS = 12;
const HEX = 16;
const EXTRA_CELLS = 'The row has more values than the first line has columns: put a value that holds a comma in double quotes';

/** Names match as the register's unique index does: ignoring case and the spaces around them. */
const normalised = (value: string | null | undefined) => (value ?? '').trim().toLowerCase();
/** Two rows are the same application when their names and suppliers match. */
const appKey = (name: string | null | undefined, supplier: string | null | undefined) => `${normalised(name)}\u0000${normalised(supplier)}`;
const blankToNull = (value: string) => (value.trim() === '' ? null : value.trim());
/** A stand-in person id, one per new email, so a row can be checked (owner and backup differ) before they exist. */
const placeholderId = (index: number) => `${PLACEHOLDER_PREFIX}${index.toString(HEX).padStart(PLACEHOLDER_DIGITS, '0')}`;
const withoutUndefined = <T extends object>(value: T) => Object.fromEntries(Object.entries(value).filter(([, field]) => field !== undefined)) as Partial<T>;

export function onDuplicateOf(value: string | null | undefined): OnDuplicate {
  if (!value) {
    return ON_DUPLICATE.skip;
  }
  if (!(ON_DUPLICATES as readonly string[]).includes(value)) {
    throw new ValidationError(`onDuplicate must be one of: ${ON_DUPLICATES.join(', ')}`);
  }
  return value as OnDuplicate;
}

/** The header's columns; a 400 for one that is unknown, named twice or required and missing. */
function readColumns(header: string[], allowed: readonly Column[]): Column[] {
  const columns = header.map((name) => name.trim().toLowerCase());
  const unknown = columns.filter((name) => !(allowed as readonly string[]).includes(name));
  if (unknown.length > 0) {
    throw new ValidationError(`Unknown columns: ${unknown.join(', ')}. The columns are: ${allowed.join(', ')}`);
  }
  const twice = columns.filter((name, index) => columns.indexOf(name) !== index);
  if (twice.length > 0) {
    throw new ValidationError(`Columns named more than once: ${[...new Set(twice)].join(', ')}`);
  }
  const missing = APP_CSV_REQUIRED.filter((name) => !columns.includes(name));
  if (missing.length > 0) {
    throw new ValidationError(`Missing columns: ${missing.join(', ')}`);
  }
  return columns as Column[];
}

/** The file's data rows with their line in the file; a 400 for a file that is too big, not CSV, or has bad columns. */
function readRows(text: string, allowed: readonly Column[]): FileRow[] {
  if (Buffer.byteLength(text) > CSV_IMPORT_MAX_BYTES) {
    throw new ValidationError(`The file is larger than ${CSV_IMPORT_MAX_BYTES / BYTES_PER_MB} MB`);
  }
  let records: CsvLine[];
  try {
    records = parseCsvRecords(text);
  } catch (error) {
    throw new ValidationError(`The file is not valid CSV: ${(error as Error).message}`);
  }
  const [header, ...data] = records;
  if (!header) {
    throw new ValidationError('The file is empty: the first line must name the columns');
  }
  const columns = readColumns(header.cells, allowed);
  if (data.length > CSV_IMPORT_MAX_ROWS) {
    throw new ValidationError(`The file has ${data.length} rows; at most ${CSV_IMPORT_MAX_ROWS} can be imported at once`);
  }
  return data.map(({line, cells}) => ({
    line,
    values: Object.fromEntries(columns.map((column, index) => [column, unescapeFormula(cells[index] ?? '').trim()])),
    hasExtraCells: cells.slice(columns.length).some((cell) => cell.trim() !== ''),
  }));
}

function costCents(value: string): number | null {
  if (value === '') {
    return null;
  }
  if (!COST_PATTERN.test(value)) {
    throw new ValidationError('cost must be an amount such as 1200 or 1200.50');
  }
  return Math.round(Number(value) * CENTS);
}

/** The row's values as application fields: a column the file leaves out stays undefined (an update keeps it), a blank cell is null. */
function appFields(values: FileValues, ownerId: string | null | undefined, backupOwnerId: string | null | undefined): UpdateAppInput {
  const text = (column: AppColumn) => {
    const value = values[column];
    return value === undefined ? undefined : blankToNull(value);
  };
  const environments = values[APP_CSV_COLUMN.environments];
  const cost = values[APP_CSV_COLUMN.cost];
  return {
    name: values[APP_CSV_COLUMN.name],
    kind: values[APP_CSV_COLUMN.kind],
    ownerId: ownerId ?? undefined,
    backupOwnerId,
    criticality: text(APP_CSV_COLUMN.criticality),
    category: text(APP_CSV_COLUMN.category),
    vendor: text(APP_CSV_COLUMN.supplier),
    description: text(APP_CSV_COLUMN.description),
    renewalDate: text(APP_CSV_COLUMN.renewalDate),
    noticeDeadline: text(APP_CSV_COLUMN.noticeDeadline),
    billingCycle: text(APP_CSV_COLUMN.billingCycle),
    costCents: cost === undefined ? undefined : costCents(cost),
    repositoryUrl: text(APP_CSV_COLUMN.repositoryUrl),
    environments: environments === undefined ? undefined : validateEnvironments(environments.split(CSV_LIST_SEPARATOR).map((value) => value.trim()).filter(Boolean)),
    runtimeLocation: text(APP_CSV_COLUMN.runtimeLocation),
    dataAndKeys: text(APP_CSV_COLUMN.dataAndKeys),
    whatBreaksIfStopped: text(APP_CSV_COLUMN.whatBreaksIfStopped),
  };
}

/** A registered application's fields, so an update can be checked as the whole application it leaves. */
function registeredFields(app: AppView): CreateAppInput {
  return {...app, ownerId: app.owner.id, backupOwnerId: app.backupOwner?.id ?? null};
}

type Person = {id: string; name: string; isActive: boolean};

/**
 * Works out the whole plan: read-only, so a dry run and the commit (inside its transaction) compute the same thing.
 * A row that is skipped is not checked further and adds no one; a person who has left only blocks a row that
 * assigns them anew.
 */
export async function plan(db: AppDatabase, workspaceId: string, text: string, onDuplicate: OnDuplicate, allowed: readonly Column[] = APP_CSV_COLUMNS): Promise<Plan> {
  const fileRows = readRows(text, allowed);
  await assertNoDemoData(db, workspaceId);
  const everyone = await db.select({id: people.id, name: people.name, email: people.email, status: people.status}).from(people).where(eq(people.workspaceId, workspaceId));
  const byEmail = new Map<string, Person>(everyone.map((person) => [normalised(person.email), {...person, isActive: person.status === PERSON_STATUS.active}]));
  const registered = await listActiveApps(db, workspaceId);
  const byKey = new Map(registered.map((app) => [appKey(app.name, app.vendor), app]));
  const byName = new Map(registered.map((app) => [normalised(app.name), app]));
  const newPeople = new Map<string, string>();
  const placeholders = new Map<string, string>();
  const seen = new Map<string, number>();

  const rows = fileRows.map(({line, values, hasExtraCells}): PlannedRow => {
    const name = values[APP_CSV_COLUMN.name] ?? '';
    const errors: string[] = hasExtraCells ? [EXTRA_CELLS] : [];
    const earlier = seen.get(normalised(name));
    if (earlier !== undefined) {
      errors.push(`Line ${earlier} has the same name: each application needs a name of its own`);
    } else if (name !== '') {
      seen.set(normalised(name), line);
    }
    const match = byKey.get(appKey(name, values[APP_CSV_COLUMN.supplier]));
    const sameName = byName.get(normalised(name));
    if (!match && sameName) {
      errors.push(`An application named ${sameName.name} is registered with ${sameName.vendor ? `supplier ${sameName.vendor}` : 'no supplier'}: give the same supplier to update it, or another name`);
    }
    const isSkipped = match !== undefined && onDuplicate === ON_DUPLICATE.skip;
    if (isSkipped) {
      return {line, name, action: errors.length > 0 ? IMPORT_ROW_ACTION.error : IMPORT_ROW_ACTION.skip, appId: match.id, errors, input: null, targetUpdatedAt: null, values};
    }

    // The person an email column names: someone in People, someone this import adds, or undefined when the column is not in the file.
    const assign = (emailColumn: AppColumn, nameColumn: AppColumn, label: string): string | null | undefined => {
      const email = values[emailColumn];
      if (email === undefined || email === '') {
        return email === undefined ? undefined : null;
      }
      const key = normalised(email);
      const known = byEmail.get(key);
      if (known) {
        const isNewlyAssigned = !match || (known.id !== match.owner.id && known.id !== match.backupOwner?.id);
        if (!known.isActive && isNewlyAssigned) {
          errors.push(`The ${label} ${known.name} has left: choose someone active`);
        }
        return known.id;
      }
      if (!newPeople.has(key)) {
        const personName = values[nameColumn] ?? '';
        if (!isValidEmail(key)) {
          errors.push(`${emailColumn} is not a valid email`);
        } else if (personName === '') {
          errors.push(`No one in People has the ${label}'s email: add ${nameColumn} so they can be added`);
        } else {
          newPeople.set(key, personName);
        }
      }
      if (!placeholders.has(key)) {
        placeholders.set(key, placeholderId(placeholders.size));
      }
      return placeholders.get(key);
    };
    const ownerId = assign(APP_CSV_COLUMN.ownerEmail, APP_CSV_COLUMN.ownerName, 'owner');
    const backupOwnerId = assign(APP_CSV_COLUMN.backupOwnerEmail, APP_CSV_COLUMN.backupOwnerName, 'backup owner');
    let input: UpdateAppInput | null = null;
    try {
      if (!ownerId) {
        throw new ValidationError(`${APP_CSV_COLUMN.ownerEmail} is required`);
      }
      input = withoutUndefined(appFields(values, ownerId, backupOwnerId));
      validateCreateAppInput(match ? {...registeredFields(match), ...input} : (input as CreateAppInput));
    } catch (error) {
      if (!(error instanceof ValidationError)) {
        throw error;
      }
      errors.push(error.message);
    }
    const action = errors.length > 0 ? IMPORT_ROW_ACTION.error : match ? IMPORT_ROW_ACTION.update : IMPORT_ROW_ACTION.create;
    return {line, name, action, appId: match?.id ?? null, errors, input: errors.length > 0 ? null : input, targetUpdatedAt: match ? match.updatedAt.toISOString() : null, values};
  });

  // The plan the commit must still be applying: the choice, each row's action, target and its last change, and the values it writes.
  const planHash = sha256Hex(JSON.stringify({onDuplicate, rows: rows.map((row) => [row.line, row.action, row.appId, row.targetUpdatedAt, row.input]), newPeople: [...newPeople]}));
  return {rows, newPeople, placeholders, planHash};
}

export function summary(rows: PlannedRow[], newPeople: Map<string, string>, planHash: string, room: number | null): ImportPlan {
  const counts = {create: 0, update: 0, skip: 0, error: 0} satisfies Record<ImportRowAction, number>;
  for (const row of rows) {
    counts[row.action] += 1;
  }
  return {rows: rows.map(({line, name, action, appId, errors}) => ({line, name, action, appId, errors})), counts, newPeople: [...newPeople.values()], planHash, appsRoom: room};
}

/** The dry run: what an import of this file would do, writing nothing. */
export async function planAppImport(db: AppDatabase, workspaceId: string, text: string, onDuplicateValue: string | null | undefined): Promise<ImportPlan> {
  const {rows, newPeople, planHash} = await plan(db, workspaceId, text, onDuplicateOf(onDuplicateValue));
  return summary(rows, newPeople, planHash, appsRoom(await getPlanUsage(db, workspaceId)));
}

/**
 * Applies the dry run's plan in one transaction: adds the new people, creates and updates the applications.
 * Refused when the file or the register changed since the dry run (the plan differs), or while any row has
 * an error. Returns the counts and the applications it wrote, for the checks that follow.
 */
export async function commitAppImport(
  tx: AppDatabase,
  workspaceId: string,
  text: string,
  onDuplicateValue: string | null | undefined,
  planHash: string | null | undefined,
  actor: Actor,
  today = todayIso(),
): Promise<{counts: ImportSummary; appIds: string[]}> {
  await lockAppImports(tx, workspaceId);
  const current = await plan(tx, workspaceId, text, onDuplicateOf(onDuplicateValue));
  if (!planHash || planHash !== current.planHash) {
    throw new ValidationError('The file or the register changed since the dry run: run the dry run again');
  }
  const failed = current.rows.filter((row) => row.action === IMPORT_ROW_ACTION.error);
  if (failed.length > 0) {
    throw new ValidationError(`Fix the rows with errors first (lines ${failed.map((row) => row.line).join(', ')})`);
  }
  const written = await writePlannedRows(tx, workspaceId, current, current.rows, actor, today);
  const appIds = [...written.values()];
  const added = current.rows.filter((row) => row.action === IMPORT_ROW_ACTION.create).length;
  const updated = current.rows.filter((row) => row.action === IMPORT_ROW_ACTION.update).length;
  return {counts: {added, updated, unchanged: current.rows.length - added - updated, removed: 0}, appIds};
}

/** One import at a time per workspace (applications or [96] assets), so two commits cannot both create the same application. */
export async function lockAppImports(tx: AppDatabase, workspaceId: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`app-import:${workspaceId}`}))`);
}

/**
 * Writes the chosen rows of a plan (create and update rows; any other is left alone): adds the new people those rows
 * name, then creates and updates their applications. [83] All or nothing: rows that would cross the free plan's limit
 * write nothing. Returns each written row's application id, by line.
 */
export async function writePlannedRows(tx: AppDatabase, workspaceId: string, current: Plan, rows: PlannedRow[], actor: Actor, today: string): Promise<Map<number, string>> {
  await assertRoomForApps(tx, workspaceId, rows.filter((row) => row.action === IMPORT_ROW_ACTION.create).length);
  const named = new Set(rows.flatMap((row) => [row.input?.ownerId, row.input?.backupOwnerId]));
  const idOf = new Map<string, string>();
  for (const [email, name] of current.newPeople) {
    const placeholder = current.placeholders.get(email)!;
    if (named.has(placeholder)) {
      idOf.set(placeholder, (await createPerson(tx, workspaceId, {name, email})).id);
    }
  }
  const resolve = (input: UpdateAppInput): UpdateAppInput => {
    const swap = (id: string | null | undefined) => (id && idOf.has(id) ? idOf.get(id) : id);
    return withoutUndefined({...input, ownerId: swap(input.ownerId) ?? undefined, backupOwnerId: swap(input.backupOwnerId)});
  };
  const written = new Map<number, string>();
  for (const row of rows) {
    if (row.action === IMPORT_ROW_ACTION.create && row.input) {
      written.set(row.line, (await createApp(tx, workspaceId, resolve(row.input) as CreateAppInput, today, actor)).id);
    } else if (row.action === IMPORT_ROW_ACTION.update && row.appId && row.input) {
      await updateApp(tx, workspaceId, row.appId, resolve(row.input), today, actor);
      written.set(row.line, row.appId);
    }
  }
  return written;
}

/** Every active application as CSV, in the APP_CSV_COLUMNS order; every cell escaped against spreadsheet formulas. Refused while the workspace holds demo data ([38]). */
export async function exportAppsCsv(db: AppDatabase, workspaceId: string): Promise<string> {
  await assertNoDemoData(db, workspaceId, DEMO_DATA_NOT_EXPORTED);
  const apps = await listActiveApps(db, workspaceId);
  const everyone = await db.select({id: people.id, email: people.email}).from(people).where(eq(people.workspaceId, workspaceId));
  const emailOf = new Map(everyone.map((person) => [person.id, person.email]));
  const rows = apps.map((app) => {
    const record: CsvRecord = {
      [APP_CSV_COLUMN.name]: app.name,
      [APP_CSV_COLUMN.kind]: app.kind,
      [APP_CSV_COLUMN.criticality]: app.criticality ?? '',
      [APP_CSV_COLUMN.category]: app.category ?? '',
      [APP_CSV_COLUMN.supplier]: app.vendor ?? '',
      [APP_CSV_COLUMN.description]: app.description ?? '',
      [APP_CSV_COLUMN.ownerName]: app.owner.name,
      [APP_CSV_COLUMN.ownerEmail]: emailOf.get(app.owner.id) ?? '',
      [APP_CSV_COLUMN.backupOwnerName]: app.backupOwner?.name ?? '',
      [APP_CSV_COLUMN.backupOwnerEmail]: app.backupOwner ? (emailOf.get(app.backupOwner.id) ?? '') : '',
      [APP_CSV_COLUMN.renewalDate]: app.renewalDate ?? '',
      [APP_CSV_COLUMN.noticeDeadline]: app.noticeDeadline ?? '',
      [APP_CSV_COLUMN.billingCycle]: app.billingCycle ?? '',
      [APP_CSV_COLUMN.cost]: app.costCents === null ? '' : (app.costCents / CENTS).toFixed(2),
      [APP_CSV_COLUMN.repositoryUrl]: app.repositoryUrl ?? '',
      [APP_CSV_COLUMN.environments]: app.environments.join(CSV_LIST_SEPARATOR),
      [APP_CSV_COLUMN.runtimeLocation]: app.runtimeLocation ?? '',
      [APP_CSV_COLUMN.dataAndKeys]: app.dataAndKeys ?? '',
      [APP_CSV_COLUMN.whatBreaksIfStopped]: app.whatBreaksIfStopped ?? '',
    };
    return APP_CSV_COLUMNS.map((column) => record[column]);
  });
  return toCsv([[...APP_CSV_COLUMNS], ...rows]);
}

