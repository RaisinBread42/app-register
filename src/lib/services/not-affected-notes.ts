import {and, eq, inArray} from 'drizzle-orm';
import {AUDIT_ACTION} from '@/lib/constants';
import type {AppDatabase} from '@/lib/db/client';
import {dependencyNotAffected, indirectNotAffected} from '@/lib/db/schema';
import type {AuditEventView} from './notice-actions';

const REASON_FIELD = 'reason';
/** A mark's record and its audit event are written in one transaction: this far apart at most. */
const SAME_MARK_MS = 60_000;

/** [129] A Not affected mark's audit note: the package and version, the reason named by its field, never its words. */
export const notAffectedNote = (name: string, version: string) => `${name} ${version} (${REASON_FIELD} recorded)`;
/** [130] The same for an indirect package. */
export const indirectNotAffectedNote = (name: string, version: string) => `${name} ${version}, indirect (${REASON_FIELD} recorded)`;

type Mark = {appId: string; advisoryId: string; note: string; reason: string; decidedAt: Date};

/**
 * [160] Each Not affected mark in the list with the reason the person gave, read from the mark's own record (the audit
 * trail never holds the words). The record is the one on the same app, advisory, package and version, decided nearest
 * the event; no record (a removed app), no reason.
 */
export async function withNotAffectedReasons(db: AppDatabase, workspaceId: string, events: AuditEventView[]): Promise<AuditEventView[]> {
  const marked = events.filter((event) => event.action === AUDIT_ACTION.notAffectedMarked && event.appId && event.toValue);
  if (marked.length === 0) {
    return events;
  }
  const appIds = [...new Set(marked.map((event) => event.appId as string))];
  const advisoryIds = [...new Set(marked.map((event) => event.toValue as string))];
  const columns = (table: typeof dependencyNotAffected | typeof indirectNotAffected) => ({
    appId: table.appId,
    advisoryId: table.advisoryId,
    packageName: table.packageName,
    version: table.version,
    reason: table.reason,
    decidedAt: table.decidedAt,
  });
  const [direct, indirect] = await Promise.all(
    [dependencyNotAffected, indirectNotAffected].map((table) =>
      db
        .select(columns(table))
        .from(table)
        .where(and(eq(table.workspaceId, workspaceId), inArray(table.appId, appIds), inArray(table.advisoryId, advisoryIds))),
    ),
  );
  const marks: Mark[] = [
    ...direct.map((row) => ({...row, note: notAffectedNote(row.packageName, row.version)})),
    ...indirect.map((row) => ({...row, note: indirectNotAffectedNote(row.packageName, row.version)})),
  ];
  return events.map((event) => (marked.includes(event) ? {...event, reason: reasonFor(event, marks)} : event));
}

function reasonFor(event: AuditEventView, marks: Mark[]): string | null {
  const gap = (mark: Mark) => Math.abs(mark.decidedAt.getTime() - event.occurredAt.getTime());
  const candidates = marks
    .filter((mark) => mark.appId === event.appId && mark.advisoryId === event.toValue && mark.note === event.note && gap(mark) <= SAME_MARK_MS)
    .sort((a, b) => gap(a) - gap(b));
  return candidates[0]?.reason ?? null;
}
