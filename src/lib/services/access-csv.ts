import {and, eq, isNull, sql} from 'drizzle-orm';
import {
  ACCESS_CSV_COLUMN,
  ACCESS_CSV_COLUMNS,
  ACCESS_CSV_REQUIRED,
  ACCESS_NOTE_MAX_LENGTH,
  ACCESS_SOURCE,
  BYTES_PER_MB,
  CSV_IMPORT_MAX_BYTES,
  CSV_IMPORT_MAX_ROWS,
  IMPORT_ROW_ACTION,
  type ImportRowAction,
} from '@/lib/constants';
import {parseCsvRecords, unescapeFormula, type CsvLine} from '@/lib/csv';
import type {AppDatabase} from '@/lib/db/client';
import {appAccess, people} from '@/lib/db/schema';
import {sha256Hex} from '@/lib/hash';
import type {Actor} from './actor';
import {addAccess} from './app-access';
import {listActiveApps} from './apps';
import type {ImportSummary} from './dependency-import';
import {ValidationError} from './errors';
import {isValidEmail} from './people';

/**
 * [79] Who has access to which application, from CSV: one row per application and person (app_name, person_email,
 * person_name, note). Like the applications import ([39]) it is a dry run first, then a commit that applies exactly
 * that plan in one transaction, or refuses if the file or the register changed since. Applications are matched by
 * name, people by email; someone not in People yet is added with the name in the file. Access already recorded is
 * skipped. Nothing is removed.
 */

type Column = (typeof ACCESS_CSV_COLUMNS)[number];

export type AccessImportRow = {line: number; appName: string; personName: string; action: ImportRowAction; errors: string[]};
export type AccessImportPlan = {rows: AccessImportRow[]; counts: Record<ImportRowAction, number>; newPeople: string[]; planHash: string};

type PlannedRow = AccessImportRow & {appId: string | null; email: string; note: string | null};

const normalised = (value: string | undefined) => (value ?? '').trim().toLowerCase();

function readRows(text: string): {line: number; values: Partial<Record<Column, string>>}[] {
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
  const columns = header.cells.map((name) => name.trim().toLowerCase());
  const unknown = columns.filter((name) => !(ACCESS_CSV_COLUMNS as readonly string[]).includes(name));
  if (unknown.length > 0) {
    throw new ValidationError(`Unknown columns: ${unknown.join(', ')}. The columns are: ${ACCESS_CSV_COLUMNS.join(', ')}`);
  }
  const missing = ACCESS_CSV_REQUIRED.filter((name) => !columns.includes(name));
  if (missing.length > 0) {
    throw new ValidationError(`Missing columns: ${missing.join(', ')}`);
  }
  if (data.length > CSV_IMPORT_MAX_ROWS) {
    throw new ValidationError(`The file has ${data.length} rows; at most ${CSV_IMPORT_MAX_ROWS} can be imported at once`);
  }
  return data.map(({line, cells}) => ({line, values: Object.fromEntries(columns.map((column, index) => [column, unescapeFormula(cells[index] ?? '').trim()]))}));
}

/** Read-only, so the dry run and the commit (inside its transaction) work out the same plan. */
async function plan(db: AppDatabase, workspaceId: string, text: string): Promise<{rows: PlannedRow[]; newPeople: Map<string, string>; planHash: string}> {
  const fileRows = readRows(text);
  const appByName = new Map((await listActiveApps(db, workspaceId)).map((app) => [normalised(app.name), app]));
  const everyone = await db.select({id: people.id, name: people.name, email: people.email}).from(people).where(eq(people.workspaceId, workspaceId));
  const personByEmail = new Map(everyone.map((person) => [person.email, person]));
  const active = await db.select({appId: appAccess.appId, personId: appAccess.personId}).from(appAccess).where(and(eq(appAccess.workspaceId, workspaceId), isNull(appAccess.removedAt)));
  const hasAccess = new Set(active.map((row) => `${row.appId}:${row.personId}`));
  const newPeople = new Map<string, string>();
  const seen = new Map<string, number>();

  const rows = fileRows.map(({line, values}): PlannedRow => {
    const errors: string[] = [];
    const appName = values[ACCESS_CSV_COLUMN.appName] ?? '';
    const email = normalised(values[ACCESS_CSV_COLUMN.personEmail]);
    const app = appByName.get(normalised(appName));
    const known = personByEmail.get(email);
    // A new person named twice is added once, with the first name the file gives them.
    const personName = known?.name ?? newPeople.get(email) ?? values[ACCESS_CSV_COLUMN.personName] ?? '';
    const note = values[ACCESS_CSV_COLUMN.note] || null;
    if (!app) {
      errors.push(`No active application is named ${appName || '(blank)'}: check the name on Applications`);
    }
    if (!isValidEmail(email)) {
      errors.push(`${ACCESS_CSV_COLUMN.personEmail} is not a valid email`);
    } else if (!known && personName === '') {
      errors.push(`No one in People has this email: add ${ACCESS_CSV_COLUMN.personName} so they can be added`);
    } else if (!known && !newPeople.has(email)) {
      newPeople.set(email, personName);
    }
    if (note && note.length > ACCESS_NOTE_MAX_LENGTH) {
      errors.push(`${ACCESS_CSV_COLUMN.note} is longer than ${ACCESS_NOTE_MAX_LENGTH} characters`);
    }
    const key = `${normalised(appName)}:${email}`;
    const earlier = seen.get(key);
    if (earlier !== undefined) {
      errors.push(`Line ${earlier} names the same application and person`);
    }
    seen.set(key, earlier ?? line);
    const isRecorded = Boolean(app && known && hasAccess.has(`${app.id}:${known.id}`));
    const action = errors.length > 0 ? IMPORT_ROW_ACTION.error : isRecorded ? IMPORT_ROW_ACTION.skip : IMPORT_ROW_ACTION.create;
    return {line, appName: app?.name ?? appName, personName, action, errors, appId: app?.id ?? null, email, note};
  });
  const planHash = sha256Hex(JSON.stringify({rows: rows.map((row) => [row.line, row.action, row.appId, row.email, row.note]), newPeople: [...newPeople]}));
  return {rows, newPeople, planHash};
}

/** The dry run: what an import of this file would do, writing nothing. */
export async function planAccessImport(db: AppDatabase, workspaceId: string, text: string): Promise<AccessImportPlan> {
  const {rows, newPeople, planHash} = await plan(db, workspaceId, text);
  const counts = {create: 0, update: 0, skip: 0, error: 0} satisfies Record<ImportRowAction, number>;
  for (const row of rows) {
    counts[row.action] += 1;
  }
  return {rows: rows.map(({line, appName, personName, action, errors}) => ({line, appName, personName, action, errors})), counts, newPeople: [...newPeople.values()], planHash};
}

/**
 * Applies the dry run's plan in one transaction (each new row through `addAccess`, so People and the audit trail are
 * kept as when access is added by hand). Refused when the plan changed, or while any row has an error.
 */
export async function commitAccessImport(tx: AppDatabase, workspaceId: string, text: string, planHash: string | null | undefined, actor: Actor): Promise<ImportSummary> {
  // One import at a time per workspace, so two commits cannot both add the same person.
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`access-import:${workspaceId}`}))`);
  const current = await plan(tx, workspaceId, text);
  if (!planHash || planHash !== current.planHash) {
    throw new ValidationError('The file or the register changed since the dry run: run the dry run again');
  }
  const failed = current.rows.filter((row) => row.action === IMPORT_ROW_ACTION.error);
  if (failed.length > 0) {
    throw new ValidationError(`Fix the rows with errors first (lines ${failed.map((row) => row.line).join(', ')})`);
  }
  const created = current.rows.filter((row) => row.action === IMPORT_ROW_ACTION.create);
  for (const row of created) {
    await addAccess(tx, workspaceId, row.appId!, {email: row.email, name: row.personName, note: row.note}, actor, ACCESS_SOURCE.csv);
  }
  return {added: created.length, updated: 0, unchanged: current.rows.length - created.length, removed: 0};
}
