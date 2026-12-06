import {and, desc, eq, isNull} from 'drizzle-orm';
import {EVIDENCE_KIND, EVIDENCE_STATE, FINDING_STATUS, SCAN_STATUS, type EvidenceState} from '@/lib/constants';
import type {AppDatabase} from '@/lib/db/client';
import {evidenceControls, evidenceItems, evidenceVersions, findingControls, findings} from '@/lib/db/schema';

/**
 * [95] What the evidence vault and the findings tell the readiness rules ([94] `controlStatus`) about each control of a
 * legal entity, by control reference. Only an evidence record's current version counts, and only while it is usable: a
 * link, or a file whose malware scan is clean and whose bytes are kept. Usable and not expired is current; usable and
 * expired is stale (it reopens the control); anything else is missing. A person's review of a current version is what
 * verifies a control: an added file alone never does. An open finding about a control makes it failed.
 */

export type LinkedEvidence = {id: string; title: string; version: number; expiresOn: string; state: EvidenceState; isReviewed: boolean};
export type LinkedFinding = {id: string; title: string};
export type ControlSignals = {evidence: EvidenceState; isReviewed: boolean; isFailed: boolean; linkedEvidence: LinkedEvidence[]; openFindings: LinkedFinding[]};

export const NO_SIGNALS: ControlSignals = {evidence: EVIDENCE_STATE.missing, isReviewed: false, isFailed: false, linkedEvidence: [], openFindings: []};

type CurrentVersion = {kind: string; expiresOn: string; scanStatus: string | null; filesDeletedAt: Date | null; reviewedAt: Date | null};

/** One version's state on `today`: what a control may count on it. */
export function versionState(version: CurrentVersion, today: string): EvidenceState {
  const isUsable = version.kind === EVIDENCE_KIND.link || (version.scanStatus === SCAN_STATUS.clean && version.filesDeletedAt === null);
  if (!isUsable) {
    return EVIDENCE_STATE.missing;
  }
  return version.expiresOn >= today ? EVIDENCE_STATE.current : EVIDENCE_STATE.stale;
}

/** The best state among a control's evidence: current beats stale beats missing. */
function bestState(states: EvidenceState[]): EvidenceState {
  return [EVIDENCE_STATE.current, EVIDENCE_STATE.stale].find((state) => states.includes(state)) ?? EVIDENCE_STATE.missing;
}

/** Every control reference of the entity that has evidence or an open finding, with what they say about it on `today`. */
export async function controlSignals(db: AppDatabase, workspaceId: string, entityId: string, today: string): Promise<Map<string, ControlSignals>> {
  const [links, versions, failing] = await Promise.all([
    db
      .select({controlRef: evidenceControls.controlRef, id: evidenceItems.id, title: evidenceItems.title})
      .from(evidenceControls)
      .innerJoin(evidenceItems, eq(evidenceItems.id, evidenceControls.evidenceId))
      .where(and(eq(evidenceControls.workspaceId, workspaceId), eq(evidenceControls.entityId, entityId), isNull(evidenceItems.archivedAt))),
    db
      .select({
        evidenceId: evidenceVersions.evidenceId,
        version: evidenceVersions.version,
        kind: evidenceVersions.kind,
        expiresOn: evidenceVersions.expiresOn,
        scanStatus: evidenceVersions.scanStatus,
        filesDeletedAt: evidenceVersions.filesDeletedAt,
        reviewedAt: evidenceVersions.reviewedAt,
      })
      .from(evidenceVersions)
      .where(and(eq(evidenceVersions.workspaceId, workspaceId), eq(evidenceVersions.entityId, entityId)))
      .orderBy(desc(evidenceVersions.version)),
    db
      .select({controlRef: findingControls.controlRef, id: findings.id, title: findings.title})
      .from(findingControls)
      .innerJoin(findings, eq(findings.id, findingControls.findingId))
      .where(and(eq(findingControls.workspaceId, workspaceId), eq(findingControls.entityId, entityId), eq(findings.status, FINDING_STATUS.open))),
  ]);
  // Versions come newest first: the first seen for each record is its current version.
  const current = new Map<string, (typeof versions)[number]>();
  for (const version of versions) {
    if (!current.has(version.evidenceId)) {
      current.set(version.evidenceId, version);
    }
  }
  const signals = new Map<string, ControlSignals>();
  const of = (ref: string) => signals.get(ref) ?? {...NO_SIGNALS, linkedEvidence: [], openFindings: []};
  for (const link of links) {
    const version = current.get(link.id);
    if (!version) {
      continue;
    }
    const entry = of(link.controlRef);
    const state = versionState(version, today);
    entry.linkedEvidence.push({id: link.id, title: link.title, version: version.version, expiresOn: version.expiresOn, state, isReviewed: version.reviewedAt !== null});
    signals.set(link.controlRef, entry);
  }
  for (const finding of failing) {
    const entry = of(finding.controlRef);
    entry.openFindings.push({id: finding.id, title: finding.title});
    signals.set(finding.controlRef, entry);
  }
  for (const entry of signals.values()) {
    entry.evidence = bestState(entry.linkedEvidence.map((evidence) => evidence.state));
    entry.isReviewed = entry.linkedEvidence.some((evidence) => evidence.state === EVIDENCE_STATE.current && evidence.isReviewed);
    entry.isFailed = entry.openFindings.length > 0;
  }
  return signals;
}

