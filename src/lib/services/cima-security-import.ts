import {and, desc, eq, inArray, sql} from 'drizzle-orm';
import {
  AUDIT_ACTION,
  AUDIT_SUBJECT,
  BYTES_PER_MB,
  CSV_IMPORT_MAX_BYTES,
  CSV_IMPORT_MAX_ROWS,
  CONTROL_COVERAGE,
  ENTITY_ACTION,
  EVIDENCE_RATE_WINDOW_MS,
  EVIDENCE_UPLOAD_RATE_LIMIT,
  EVIDENCE_TEXT_MAX_LENGTH,
  FINDING_SEVERITIES,
  FINDING_STATUS,
  RETEST_RESULT,
  SECURITY_AREAS,
  SECURITY_AREA_CONTROL,
  SECURITY_CSV_COLUMN,
  SECURITY_CSV_COLUMNS,
  SECURITY_CSV_REQUIRED,
  SECURITY_RESULT,
  SECURITY_RESULTS,
  SECURITY_ROW_ACTION,
  SECURITY_ROW_ACTIONS,
  SECURITY_TEXT_MAX_LENGTH,
  type FindingSeverity,
  type SecurityArea,
  type SecurityResult,
  type SecurityRowAction,
} from '@/lib/constants';
import {todayIn} from '@/lib/contract-dates';
import {parseCsvRecords, unescapeFormula, type CsvLine} from '@/lib/csv';
import type {AppDatabase} from '@/lib/db/client';
import {newId} from '@/lib/db/ids';
import {findings, legalEntities, memberships, packControls, securityResults, securityTasks} from '@/lib/db/schema';
import {sha256Hex} from '@/lib/hash';
import {createRateLimiter} from '@/lib/rate-limit';
import {isIsoDateOnly} from '@/lib/notice-alerts';
import type {Actor} from './actor';
import {openFinding, recordRetest} from './cima-findings';
import {assertWithinRate} from './cima-evidence';
import {coverageOf, openSecurityEntity, recordSecurityEvent} from './cima-security';
import type {ImportSummary} from './dependency-import';
import {NotFoundError, ValidationError} from './errors';
import type {EntityCaller} from './legal-entities';
import {atMost, optionalLine, optionalText} from './validation';

/**
 * [103] AC2: results from outside scanners and testers, imported from CSV (area, tool, reference, scope, performed_on,
 * result, severity, remediation). App Register runs no scan: each row is what the file says a tool found, kept with who
 * imported it. Like the access import ([79]) it is a dry run first, then a commit that applies exactly that plan, or
 * refuses if the file or the register changed since, or while any row has an error. A row already imported is skipped.
 * T07: a fail opens a finding ([95]) about the area's control, with its severity and remediation. A later result with the
 * same area and reference as an open finding is a retest of that finding only, recorded by a signed-in person: a pass lets
 * a reviewer close it, and the finding stays open until one does. An area only outside evidence can satisfy takes no
 * imported result. Like evidence uploads ([95] AC8), each person (or API key) may send so many files in a window.
 */

/** Files per person (or API key) in each window, as for evidence uploads, counted before the file is read. */
const allowImport = createRateLimiter(EVIDENCE_UPLOAD_RATE_LIMIT, EVIDENCE_RATE_WINDOW_MS);
const IMPORTS = 'CSV imports';

type Column = (typeof SECURITY_CSV_COLUMNS)[number];

export type SecurityImportRow = {line: number; area: string; reference: string; result: string; action: SecurityRowAction; errors: string[]};
export type SecurityImportPlan = {rows: SecurityImportRow[]; counts: Record<SecurityRowAction, number>; planHash: string};

type PlannedRow = SecurityImportRow & {
  taskId: string | null;
  tool: string;
  scope: string;
  performedOn: string;
  severity: FindingSeverity | null;
  remediation: string | null;
  /** The open finding a retest row retests, or the line of the fail in this file that opens it. */
  findingId: string | null;
  retestOfLine: number | null;
  /** A retest's earliest day: when the result it retests failed. */
  foundOn: string | null;
};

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
  const unknown = columns.filter((name) => !(SECURITY_CSV_COLUMNS as readonly string[]).includes(name));
  if (unknown.length > 0) {
    throw new ValidationError(`Unknown columns: ${unknown.join(', ')}. The columns are: ${SECURITY_CSV_COLUMNS.join(', ')}`);
  }
  const missing = SECURITY_CSV_REQUIRED.filter((name) => !columns.includes(name));
  if (missing.length > 0) {
    throw new ValidationError(`Missing columns: ${missing.join(', ')}`);
  }
  if (data.length > CSV_IMPORT_MAX_ROWS) {
    throw new ValidationError(`The file has ${data.length} rows; at most ${CSV_IMPORT_MAX_ROWS} can be imported at once`);
  }
  return data.map(({line, cells}) => ({line, values: Object.fromEntries(columns.map((column, index) => [column, unescapeFormula(cells[index] ?? '').trim()]))}));
}

/** A cell checked by the rule the API applies to the same field when a person types it, or the reason it fails it. */
function checked(errors: string[], check: () => string | null): string | null {
  try {
    return check();
  } catch (error) {
    if (error instanceof ValidationError) {
      errors.push(error.message);
      return null;
    }
    throw error;
  }
}

/** A required one-line cell, by `optionalLine`'s rule, so the commit never refuses what the dry run passed. */
function lineCell(value: string | undefined, column: Column, max: number, errors: string[]): string {
  const before = errors.length;
  const text = checked(errors, () => optionalLine(value ?? '', column, max));
  if (text === null && errors.length === before) {
    errors.push(`${column} is required`);
  }
  return text ?? value ?? '';
}

/** An optional cell of free text, by the rule of the finding field it fills (`optionalText`, at most `max`). */
function textCell(value: string | undefined, column: Column, max: number, errors: string[]): string | null {
  return checked(errors, () => {
    const text = optionalText(value ?? '', column);
    return text === null ? null : atMost(text, max, column);
  });
}

/** Area and reference, whatever their case: "pt-1" is "PT-1". */
const keyOf = (area: string, reference: string) => `${area}\u0000${reference.toLowerCase()}`;
/** A result already imported, whatever the case of its tool and reference (as the `security_results_once` index). */
const resultKey = (taskId: string, tool: string, reference: string, performedOn: string, result: string) => [taskId, tool.toLowerCase(), reference.toLowerCase(), performedOn, result].join('\u0000');

/** The finding a row would retest: one already open, or one an earlier fail in the same file opens, and the day it failed. */
type Opened = {findingId: string | null; line: number | null; foundOn: string};

/**
 * T07: a row's place in its area and reference's history, oldest first. A fail with no open finding opens one; every
 * later row is a retest of it, dated no earlier than the failing result (an outside tool's history can come in after the
 * fact, even in one file). Two rows about one area and reference on one day cannot be ordered: the later line is an error.
 */
function chain(rows: PlannedRow[], open: Map<string, Opened>, actor: Actor): void {
  const byKey = new Map<string, PlannedRow[]>();
  for (const row of rows.filter((candidate) => candidate.action === SECURITY_ROW_ACTION.add)) {
    const key = keyOf(row.area, row.reference);
    byKey.set(key, [...(byKey.get(key) ?? []), row]);
  }
  for (const [key, history] of byKey) {
    let current = open.get(key) ?? null;
    let previous: PlannedRow | null = null;
    for (const row of history.sort((a, b) => a.performedOn.localeCompare(b.performedOn) || a.line - b.line)) {
      if (previous && previous.performedOn === row.performedOn) {
        row.errors.push(`Line ${previous.line} is about the same area and reference on the same day: keep one of them`);
      } else if (current && row.performedOn < current.foundOn) {
        row.errors.push(`This retests an open finding: it must be performed on or after ${current.foundOn}, the day the failing result was performed`);
      } else if (current && !actor.userId) {
        row.errors.push('This retests an open finding: a retest needs a person signed in, not an API key');
      } else if (current) {
        Object.assign(row, {action: SECURITY_ROW_ACTION.retest, findingId: current.findingId, retestOfLine: current.line, foundOn: current.foundOn});
      } else if (row.result === SECURITY_RESULT.fail) {
        current = {findingId: null, line: row.line, foundOn: row.performedOn};
      }
      if (row.errors.length > 0) {
        row.action = SECURITY_ROW_ACTION.error;
      }
      previous = row;
    }
  }
}

/** Read-only, so the dry run and the commit (inside its transaction) work out the same plan. */
async function plan(db: AppDatabase, workspaceId: string, entityId: string, text: string, actor: Actor, now: Date): Promise<{rows: PlannedRow[]; planHash: string}> {
  const fileRows = readRows(text);
  const [entity] = await db.select().from(legalEntities).where(and(eq(legalEntities.workspaceId, workspaceId), eq(legalEntities.id, entityId)));
  if (!entity) {
    throw new NotFoundError('Legal entity not found');
  }
  const today = todayIn(entity.timeZone, now);
  const tasks = await db.select().from(securityTasks).where(and(eq(securityTasks.workspaceId, workspaceId), eq(securityTasks.entityId, entityId)));
  const taskOf = new Map(tasks.map((task) => [task.area as string, task]));
  const taskIds = tasks.map((task) => task.id);
  const earlier = taskIds.length
    ? await db
        .select({
          taskId: securityResults.taskId,
          tool: securityResults.tool,
          reference: securityResults.reference,
          performedOn: securityResults.performedOn,
          result: securityResults.result,
          isRetest: securityResults.isRetest,
          findingId: findings.id,
          findingStatus: findings.status,
          findingCreatedAt: findings.createdAt,
        })
        .from(securityResults)
        .leftJoin(findings, eq(findings.id, securityResults.findingId))
        .where(and(eq(securityResults.workspaceId, workspaceId), inArray(securityResults.taskId, taskIds)))
        .orderBy(desc(securityResults.createdAt))
    : [];
  const areaOfTask = new Map(tasks.map((task) => [task.id, task.area as string]));
  const imported = new Set(earlier.map((row) => resultKey(row.taskId, row.tool, row.reference, row.performedOn, row.result)));
  // The open finding each area and reference has, from the newest result that links one, and the day its failing result was performed.
  const open = new Map<string, Opened>();
  for (const row of earlier) {
    const key = keyOf(areaOfTask.get(row.taskId)!, row.reference);
    if (row.findingId && row.findingStatus === FINDING_STATUS.open && !open.has(key)) {
      const failed = earlier.find((other) => other.findingId === row.findingId && !other.isRetest);
      open.set(key, {findingId: row.findingId, line: null, foundOn: failed?.performedOn ?? todayIn(entity.timeZone, row.findingCreatedAt!)});
    }
  }
  const rows = fileRows.map(({line, values}): PlannedRow => {
    const errors: string[] = [];
    const area = values[SECURITY_CSV_COLUMN.area] ?? '';
    const task = taskOf.get(area);
    if (!SECURITY_AREAS.includes(area as SecurityArea)) {
      errors.push(`area must be one of: ${SECURITY_AREAS.join(', ')}`);
    } else if (!task) {
      errors.push(`This entity has no evidence task for ${area} yet: set up its evidence tasks first`);
    } else if (coverageOf(task.area) === CONTROL_COVERAGE.externalEvidence) {
      errors.push(`This area needs evidence from the vault: an imported result never counts for ${area}. Link reviewed evidence to its task instead`);
    }
    const tool = lineCell(values[SECURITY_CSV_COLUMN.tool], SECURITY_CSV_COLUMN.tool, SECURITY_TEXT_MAX_LENGTH, errors);
    const reference = lineCell(values[SECURITY_CSV_COLUMN.reference], SECURITY_CSV_COLUMN.reference, SECURITY_TEXT_MAX_LENGTH, errors);
    const scope = lineCell(values[SECURITY_CSV_COLUMN.scope], SECURITY_CSV_COLUMN.scope, EVIDENCE_TEXT_MAX_LENGTH, errors);
    const performedOn = values[SECURITY_CSV_COLUMN.performedOn] ?? '';
    if (!isIsoDateOnly(performedOn)) {
      errors.push(`${SECURITY_CSV_COLUMN.performedOn} must be a date as YYYY-MM-DD`);
    } else if (performedOn > today) {
      errors.push(`${SECURITY_CSV_COLUMN.performedOn} cannot be in the future (today is ${today})`);
    }
    const result = SECURITY_RESULTS.find((allowed) => allowed === values[SECURITY_CSV_COLUMN.result]?.toLowerCase());
    if (!result) {
      errors.push(`result must be one of: ${SECURITY_RESULTS.join(', ')}`);
    }
    const severityText = (values[SECURITY_CSV_COLUMN.severity] ?? '').toLowerCase();
    const severity = FINDING_SEVERITIES.find((allowed) => allowed === severityText) ?? null;
    if (result === SECURITY_RESULT.fail && !severity) {
      errors.push(`A fail needs a severity: one of ${FINDING_SEVERITIES.join(', ')}`);
    } else if (result === SECURITY_RESULT.pass && severityText !== '') {
      errors.push('A pass has no severity: leave it blank');
    }
    const remediation = textCell(values[SECURITY_CSV_COLUMN.remediation], SECURITY_CSV_COLUMN.remediation, EVIDENCE_TEXT_MAX_LENGTH, errors);
    const isDuplicate = Boolean(task && result && imported.has(resultKey(task.id, tool, reference, performedOn, result)));
    const action = errors.length > 0 ? SECURITY_ROW_ACTION.error : isDuplicate ? SECURITY_ROW_ACTION.duplicate : SECURITY_ROW_ACTION.add;
    return {line, area, reference, result: result ?? values[SECURITY_CSV_COLUMN.result] ?? '', action, errors, taskId: task?.id ?? null, tool, scope, performedOn, severity, remediation, findingId: null, retestOfLine: null, foundOn: null};
  });
  chain(rows, open, actor);
  const planHash = sha256Hex(JSON.stringify(rows.map((row) => [row.line, row.action, row.taskId, row.findingId, row.retestOfLine, row.foundOn, row.tool, row.reference, row.scope, row.performedOn, row.result, row.severity, row.remediation])));
  return {rows, planHash};
}

/** The dry run: what an import of this file would do, writing nothing. */
export async function planSecurityImport(db: AppDatabase, workspaceId: string, entityId: string, text: string, actor: Actor, now = new Date()): Promise<SecurityImportPlan> {
  assertWithinRate(allowImport, actor, IMPORTS);
  const {rows, planHash} = await plan(db, workspaceId, entityId, text, actor, now);
  const counts = Object.fromEntries(SECURITY_ROW_ACTIONS.map((action) => [action, rows.filter((row) => row.action === action).length])) as Record<SecurityRowAction, number>;
  return {rows: rows.map(({line, area, reference, result, action, errors}) => ({line, area, reference, result, action, errors})), counts, planHash};
}

/** The id of one of the entity's loaded controls with this reference, so a finding can be about it; null before any pack is loaded. */
async function controlIdOf(tx: AppDatabase, workspaceId: string, entityId: string, controlRef: string): Promise<string | null> {
  const [control] = await tx
    .select({id: packControls.id})
    .from(packControls)
    .where(and(eq(packControls.workspaceId, workspaceId), eq(packControls.entityId, entityId), eq(packControls.controlRef, controlRef)))
    .limit(1);
  return control?.id ?? null;
}

/** The task owner, while they are still a member of the workspace: a finding's owner must be one. */
async function ownerOf(tx: AppDatabase, workspaceId: string, ownerUserId: string | null): Promise<string | null> {
  if (!ownerUserId) {
    return null;
  }
  const [member] = await tx.select({userId: memberships.userId}).from(memberships).where(and(eq(memberships.workspaceId, workspaceId), eq(memberships.userId, ownerUserId)));
  return member?.userId ?? null;
}

/**
 * Applies the dry run's plan in one transaction. Each fail opens a finding and each retest is recorded on its finding,
 * through [95]'s own services, so their audit events and rules are the ones a person entering them by hand gets.
 * Counts: added (new results), updated (retests), unchanged (rows already imported).
 */
export async function commitSecurityImport(
  db: AppDatabase,
  workspaceId: string,
  entityId: string,
  text: string,
  planHash: string | null | undefined,
  actor: Actor,
  caller: EntityCaller,
  now = new Date(),
): Promise<ImportSummary> {
  assertWithinRate(allowImport, actor, IMPORTS);
  return db.transaction(async (tx) => {
    await openSecurityEntity(tx, workspaceId, entityId, caller, ENTITY_ACTION.record);
    // One import at a time per entity, so two commits cannot both open a finding for the same failure.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`security-import:${entityId}`}))`);
    const current = await plan(tx, workspaceId, entityId, text, actor, now);
    if (!planHash || planHash !== current.planHash) {
      throw new ValidationError('The file or the register changed since the dry run: run the dry run again');
    }
    if (current.rows.some((row) => row.action === SECURITY_ROW_ACTION.error)) {
      throw new ValidationError('Some rows have errors: fix them and run the dry run again');
    }
    const tasks = await tx.select().from(securityTasks).where(and(eq(securityTasks.workspaceId, workspaceId), eq(securityTasks.entityId, entityId)));
    const counts: ImportSummary = {added: 0, updated: 0, unchanged: 0, removed: 0};
    // Oldest first, so a fail opens its finding before a later row in the file retests it.
    const openedByLine = new Map<number, string>();
    for (const row of [...current.rows].sort((a, b) => a.performedOn.localeCompare(b.performedOn) || a.line - b.line)) {
      if (row.action === SECURITY_ROW_ACTION.duplicate) {
        counts.unchanged += 1;
        continue;
      }
      const task = tasks.find((candidate) => candidate.id === row.taskId)!;
      const result = row.result as SecurityResult;
      let findingId = row.findingId ?? (row.retestOfLine === null ? null : openedByLine.get(row.retestOfLine)!);
      if (row.action === SECURITY_ROW_ACTION.retest) {
        const retest = {result: result === SECURITY_RESULT.pass ? RETEST_RESULT.pass : RETEST_RESULT.fail, testedOn: row.performedOn, note: `Imported from CSV: ${row.tool}, ${row.reference}`};
        await recordRetest(tx, workspaceId, entityId, findingId!, retest, actor, caller, now, row.foundOn!);
        counts.updated += 1;
      } else if (result === SECURITY_RESULT.fail) {
        const controlId = await controlIdOf(tx, workspaceId, entityId, SECURITY_AREA_CONTROL[task.area]);
        const finding = await openFinding(
          tx,
          workspaceId,
          entityId,
          {
            title: `${row.reference} (${row.tool})`,
            severity: row.severity,
            source: `Outside result imported from CSV: ${row.tool}, performed ${row.performedOn}`,
            action: row.remediation,
            ownerUserId: await ownerOf(tx, workspaceId, task.ownerUserId),
            controlIds: controlId ? [controlId] : [],
          },
          actor,
          caller,
          now,
        );
        findingId = finding.id;
        openedByLine.set(row.line, finding.id);
        counts.added += 1;
      } else {
        counts.added += 1;
      }
      await tx.insert(securityResults).values({
        id: newId(),
        workspaceId,
        entityId,
        taskId: task.id,
        tool: row.tool,
        reference: row.reference,
        scope: row.scope,
        performedOn: row.performedOn,
        result,
        severity: row.severity,
        remediation: row.remediation,
        findingId,
        isRetest: row.action === SECURITY_ROW_ACTION.retest,
        importedByUserId: actor.userId ?? null,
        importedByName: actor.name,
        createdAt: now,
      });
    }
    await recordSecurityEvent(
      tx,
      workspaceId,
      {action: AUDIT_ACTION.securityResultsImported, subjectKind: AUDIT_SUBJECT.legalEntity, subjectId: entityId, note: `added ${counts.added}, retests ${counts.updated}, already imported ${counts.unchanged}`},
      actor,
      now,
    );
    return counts;
  });
}
