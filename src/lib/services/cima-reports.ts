import {and, asc, desc, eq, inArray} from 'drizzle-orm';
import {
  CIMA_REPORT_KIND,
  CIMA_REPORT_KINDS,
  CONTROL_STATUS,
  EXERCISE_RESULT,
  PACK_STATUS,
  PROPOSAL_CONTROL_REF_PREFIX,
  REDACTED,
  REPORT_BUNDLE_FILE,
  REPORT_COLUMN,
  REPORT_FORMAT,
  REPORT_MANIFEST_COLUMNS,
  REPORT_PDF_ROWS_MAX,
  type CimaReportKind,
} from '@/lib/constants';
import {parseCsv, toCsv, unescapeFormula} from '@/lib/csv';
import type {AppDatabase} from '@/lib/db/client';
import {controlPacks, packControls} from '@/lib/db/schema';
import {sha256Hex} from '@/lib/hash';
import {renderGovernancePdf} from '@/lib/pdf/governance-pdf';
import {ASSET_GAP_LABEL, ASSET_LIFECYCLE_LABEL, DATA_CLASSIFICATION_LABEL} from '@/lib/ui/cima-assets';
import {ASSESSMENT_GAP_LABEL, ASSESSMENT_STATUS_LABEL, BOARD_ACTION_GAP_LABEL, BOARD_ACTION_STATUS_LABEL} from '@/lib/ui/cima-assessments';
import {CONTINUITY_GAP_LABEL, EXERCISE_RESULT_LABEL, EXIT_TASK_KIND_LABEL} from '@/lib/ui/cima-continuity';
import {AGREEMENT_GAP_LABEL, OBLIGATION_STATUS_LABEL, RENEWAL_TYPE_LABEL} from '@/lib/ui/cima-contracts';
import {FINDING_GAP_LABEL, FINDING_SEVERITY_LABEL, RETEST_RESULT_LABEL} from '@/lib/ui/cima-evidence';
import {clockTag, MATERIALITY_LABEL as INCIDENT_MATERIALITY_LABEL, NOTIFICATION_KIND_LABEL, NOTIFICATION_STATUS_LABEL, SEVERITY_LABEL} from '@/lib/ui/cima-incidents';
import {ARRANGEMENT_CRITICALITY_LABEL, ARRANGEMENT_GAP_LABEL, ARRANGEMENT_STATUS_LABEL, DUE_DILIGENCE_LABEL, MATERIALITY_LABEL} from '@/lib/ui/cima-providers';
import {
  approvalLine,
  ARCHIVED_EVIDENCE,
  COLUMN,
  COVER_LABEL,
  EMPTY_REGISTER,
  EVIDENCE_STATE_LABEL,
  EXIT_TASK_STATUS_LABEL,
  FINDING_STATUS_LABEL,
  INCIDENT_EVENT,
  INSPECTION_AID_LABEL,
  NO_CLAUSES,
  NO_COMPLIANCE_OWNER,
  NO_EVIDENCE_LINKED,
  NO_GAPS_RECORDED,
  NO_OWNER,
  NO_PACK,
  NOT_HELD,
  NOT_USABLE,
  NOT_RECORDED,
  OVERDUE,
  packVersionLabel,
  REDACTED_NOTE,
  REPORT_DEFINITION,
  reportFileName,
  ROW_KIND,
  SECTION_TITLE,
  UNCOVERED,
  UNKNOWN_AND_UNCOVERED,
} from '@/lib/ui/cima-reports';
import {RISK_GAP_LABEL, RISK_TREATMENT_LABEL} from '@/lib/ui/cima-risks';
import {APPLICABILITY_LABEL, clauseLabel, CONTROL_STATUS_LABEL} from '@/lib/ui/cima';
import {CRITICALITY_LABEL} from '@/lib/ui/copy';
import type {GovernanceReport, ReportTable} from '@/lib/ui/governance-report';
import {zipStored, type ZipEntry} from '@/lib/zip';
import {getAssessmentRegister} from './cima-assessments';
import {continuityRegister, type EvidenceRef} from './cima-continuity';
import {contractRegister} from './cima-contracts';
import {listEvidence, NO_BUNDLED_EVIDENCE, type BundledEvidence, type CitedVersion, type EvidenceFileFacts, type EvidenceView} from './cima-evidence';
import {listFindings} from './cima-findings';
import {entityTime, getIncident, listIncidents} from './cima-incidents';
import {isOpen, providerRegister} from './cima-providers';
import {riskRegister} from './cima-risks';
import {listEntityControls} from './control-packs';
import {listEntityAssets} from './entity-assets';
import {entityToday, getLegalEntity} from './legal-entities';

/**
 * [106] The nine inspection reports (spec F12). Each is built from its register's own service, so it keeps that
 * register's rules: unknown is a gap, expired or archived evidence is not cover, archived apps are left out. A report is
 * a table (its CSV): the record's id, the register's columns, then the record's unresolved gaps, its evidence references
 * (id, version, state and SHA-256: never sensitive) and their detail (titles and links: sensitive). The PDF and the
 * preview are drawn from that table and a cover, so a snapshot's frozen CSV gives the same report every time.
 */

type Column = {label: string; isSensitive?: boolean};
type Row = {id: string; cells: string[]; gaps: string[]; evidence: string[]; evidenceDetail: string[]};
/** The CSV of a report: the header, then one row per record. */
export type ReportRows = string[][];

/** Everything on a report's cover besides its kind. */
export type ReportCover = {
  legalName: string;
  /** The entity's day the records were read on. */
  asOf: string;
  pack: {title: string; version: number} | null;
  owners: string[];
  generatedAt: Date;
  generatedByName: string | null;
  approvedByName: string | null;
  approvedAt: Date | null;
  isRedacted: boolean;
};

/**
 * The current state of all nine reports, read now: never approved. `citedVersions`: every evidence version the reports
 * cite, and whether it is usable now (a clean file kept, of a record not archived); a snapshot keeps them all.
 */
export type CurrentReports = {cover: ReportCover; packId: string | null; tables: Record<CimaReportKind, ReportRows>; citedVersions: CitedVersion[]};

const LIST = '; ';
const orBlank = (value: string | number | null | undefined) => (value === null || value === undefined ? '' : String(value));
const labelOr = <T extends string>(labels: Record<T, string>, value: T | null) => (value === null ? NOT_RECORDED : labels[value]);
const utcTime = (instant: Date) => `${instant.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
const utcDay = (instant: Date) => instant.toISOString().slice(0, 10);

const COLUMNS: Record<CimaReportKind, Column[]> = {
  [CIMA_REPORT_KIND.providers]: [
    {label: COLUMN.provider},
    {label: 'Service', isSensitive: true},
    {label: COLUMN.materiality},
    {label: COLUMN.criticality},
    {label: COLUMN.owner, isSensitive: true},
    {label: 'Service countries'},
    {label: 'Data locations'},
    {label: 'Due diligence'},
    {label: 'Next review'},
    {label: COLUMN.status},
  ],
  [CIMA_REPORT_KIND.assets]: [
    {label: 'Application'},
    {label: COLUMN.criticality},
    {label: 'Business function', isSensitive: true},
    {label: 'Lifecycle'},
    {label: 'Data classification'},
    {label: 'RTO (hours)'},
    {label: 'RPO (hours)'},
    {label: 'Last reviewed'},
    {label: COLUMN.owner, isSensitive: true},
  ],
  [CIMA_REPORT_KIND.risks]: [
    {label: COLUMN.title, isSensitive: true},
    {label: 'Inherent score'},
    {label: 'Residual score'},
    {label: 'Treatment'},
    {label: COLUMN.owner, isSensitive: true},
    {label: 'Review on'},
    {label: 'Approved on'},
  ],
  [CIMA_REPORT_KIND.contracts]: [
    {label: COLUMN.kind},
    {label: COLUMN.provider},
    {label: COLUMN.title, isSensitive: true},
    {label: COLUMN.owner, isSensitive: true},
    {label: 'Ends on'},
    {label: 'Renewal'},
    {label: 'Notice deadline'},
    {label: COLUMN.dueOn},
    {label: COLUMN.status},
  ],
  [CIMA_REPORT_KIND.controls]: [
    {label: 'Control'},
    {label: 'Clause'},
    {label: 'Heading'},
    {label: 'Applicability'},
    {label: COLUMN.status},
    {label: COLUMN.owner, isSensitive: true},
    {label: 'Open findings'},
  ],
  [CIMA_REPORT_KIND.board]: [
    {label: COLUMN.kind},
    {label: COLUMN.title, isSensitive: true},
    {label: COLUMN.date},
    {label: COLUMN.status},
    {label: COLUMN.owner, isSensitive: true},
    {label: COLUMN.dueOn},
  ],
  [CIMA_REPORT_KIND.findings]: [
    {label: COLUMN.title, isSensitive: true},
    {label: COLUMN.severity},
    {label: 'Source', isSensitive: true},
    {label: COLUMN.owner, isSensitive: true},
    {label: COLUMN.dueOn},
    {label: COLUMN.status},
    {label: 'Controls'},
    {label: 'Latest retest'},
  ],
  [CIMA_REPORT_KIND.continuity]: [
    {label: COLUMN.kind},
    {label: COLUMN.title, isSensitive: true},
    {label: 'Covers'},
    {label: COLUMN.owner, isSensitive: true},
    {label: COLUMN.date},
    {label: COLUMN.status},
  ],
  [CIMA_REPORT_KIND.incidents]: [
    {label: 'Incident', isSensitive: true},
    {label: 'Time'},
    {label: 'Event'},
    {label: 'Detail', isSensitive: true},
    {label: COLUMN.severity},
    {label: COLUMN.materiality},
  ],
};

/** The evidence reference a report prints: never its title (that is the detail), so a redacted report keeps it. */
function evidenceReference(item: EvidenceView): string {
  const {current} = item;
  const state = item.archivedAt ? ARCHIVED_EVIDENCE : EVIDENCE_STATE_LABEL[current.state];
  return [`${item.id} v${current.version} (${state})`, current.sha256 ? `SHA-256 ${current.sha256}` : null].filter(Boolean).join(' ');
}

/** The entity's evidence by id, and the ids the reports cite (filled in as the rows are built). */
type Vault = {items: Map<string, EvidenceView>; cited: Set<string>};

/** A row's evidence from the vault, by id: its reference and, as detail, its title. */
function fromVault(vault: Vault, refs: (EvidenceRef | {id: string; title: string} | null | undefined)[]): Pick<Row, 'evidence' | 'evidenceDetail'> {
  const known = refs.filter((ref): ref is {id: string; title: string} => Boolean(ref));
  return {
    evidence: known.map((ref) => {
      const item = vault.items.get(ref.id);
      if (!item) {
        return `${ref.id} (${ARCHIVED_EVIDENCE})`;
      }
      vault.cited.add(item.id);
      return evidenceReference(item);
    }),
    evidenceDetail: known.map((ref) => ref.title),
  };
}

async function providerRows(db: AppDatabase, workspaceId: string, entityId: string): Promise<Row[]> {
  const {providers} = await providerRegister(db, workspaceId, entityId);
  return providers.flatMap((provider) =>
    provider.arrangements.filter(isOpen).map((arrangement) => ({
      id: arrangement.id,
      cells: [
        provider.legalName,
        arrangement.service,
        labelOr(MATERIALITY_LABEL, arrangement.materiality),
        labelOr(ARRANGEMENT_CRITICALITY_LABEL, arrangement.criticality),
        arrangement.owner?.name ?? NO_OWNER,
        arrangement.serviceCountries.join(' ') || NOT_RECORDED,
        arrangement.dataLocations.join(' ') || NOT_RECORDED,
        labelOr(DUE_DILIGENCE_LABEL, arrangement.dueDiligenceStatus),
        orBlank(arrangement.nextReviewOn),
        ARRANGEMENT_STATUS_LABEL[arrangement.status],
      ],
      gaps: arrangement.gaps.map((gap) => ARRANGEMENT_GAP_LABEL[gap]),
      evidence: [],
      evidenceDetail: arrangement.contractUrl ? [arrangement.contractUrl] : [],
    })),
  );
}

async function assetRows(db: AppDatabase, workspaceId: string, entityId: string, vault: Vault): Promise<Row[]> {
  const {assets} = await listEntityAssets(db, workspaceId, entityId);
  return assets
    .filter((asset) => asset.app.archivedAt === null)
    .map((asset) => {
      const linked = fromVault(
        vault,
        [...vault.items.values()].filter((item) => item.assets.some((linkedAsset) => linkedAsset.id === asset.id)),
      );
      return {
        id: asset.id,
        cells: [
          asset.app.name,
          labelOr(CRITICALITY_LABEL, asset.app.criticality),
          asset.businessFunction ?? NOT_RECORDED,
          labelOr(ASSET_LIFECYCLE_LABEL, asset.lifecycle),
          labelOr(DATA_CLASSIFICATION_LABEL, asset.dataClassification),
          orBlank(asset.rtoHours),
          orBlank(asset.rpoHours),
          orBlank(asset.lastReviewedOn),
          asset.app.isOwnerActive ? asset.app.ownerName : NO_OWNER,
        ],
        gaps: asset.gaps.map((gap) => ASSET_GAP_LABEL[gap]),
        evidence: linked.evidence,
        evidenceDetail: [...linked.evidenceDetail, ...asset.evidence.map((link) => `${link.label} ${link.url}`)],
      };
    });
}

async function riskRows(db: AppDatabase, workspaceId: string, entityId: string): Promise<Row[]> {
  const {risks} = await riskRegister(db, workspaceId, entityId);
  return risks.map((risk) => ({
    id: risk.id,
    cells: [
      risk.title,
      orBlank(risk.inherentScore) || NOT_RECORDED,
      orBlank(risk.residualScore) || NOT_RECORDED,
      labelOr(RISK_TREATMENT_LABEL, risk.treatment),
      risk.owner?.name ?? NO_OWNER,
      orBlank(risk.reviewOn),
      risk.approvedAt ? utcDay(risk.approvedAt) : '',
    ],
    gaps: risk.gaps.map((gap) => RISK_GAP_LABEL[gap]),
    evidence: [],
    evidenceDetail: [],
  }));
}

async function contractRows(db: AppDatabase, workspaceId: string, entityId: string, now: Date): Promise<Row[]> {
  const {agreements} = await contractRegister(db, workspaceId, entityId, now);
  return agreements.flatMap((agreement) => [
    {
      id: agreement.id,
      cells: [
        ROW_KIND.agreement,
        agreement.providerName,
        agreement.title,
        agreement.owner?.name ?? NO_OWNER,
        orBlank(agreement.current.endsOn),
        labelOr(RENEWAL_TYPE_LABEL, agreement.current.renewalType),
        orBlank(agreement.noticeDeadline),
        '',
        '',
      ],
      gaps: agreement.gaps.map((gap) => AGREEMENT_GAP_LABEL[gap]),
      evidence: [],
      evidenceDetail: agreement.current.clauses.flatMap((clause) => (clause.evidence ? [clause.evidence] : [])),
    },
    ...agreement.obligations.map((obligation) => ({
      id: obligation.id,
      cells: [
        ROW_KIND.obligation,
        agreement.providerName,
        obligation.description,
        obligation.owner?.name ?? NO_OWNER,
        '',
        '',
        '',
        obligation.dueOn,
        OBLIGATION_STATUS_LABEL[obligation.status],
      ],
      gaps: [...(obligation.owner ? [] : [NO_OWNER]), ...(obligation.isOverdue ? [OVERDUE] : [])],
      evidence: [],
      evidenceDetail: [],
    })),
  ]);
}

/** A control counts as a gap until it is verified or decided not applicable: missing, expired and pending evidence all show. */
const SETTLED_CONTROL = new Set<string>([CONTROL_STATUS.verified, CONTROL_STATUS.notApplicable]);

async function controlRows(db: AppDatabase, workspaceId: string, entityId: string, vault: Vault, now: Date): Promise<Row[]> {
  const {controls} = await listEntityControls(db, workspaceId, entityId, undefined, now);
  return controls
    .filter((control) => !control.isPreview)
    .map((control) => ({
      id: control.id,
      cells: [
        control.controlRef,
        clauseLabel(control),
        control.clauseHeading,
        APPLICABILITY_LABEL[control.applicability],
        CONTROL_STATUS_LABEL[control.status],
        control.owner?.name ?? NO_OWNER,
        String(control.openFindings.length),
      ],
      gaps: [...(SETTLED_CONTROL.has(control.status) ? [] : [CONTROL_STATUS_LABEL[control.status]]), ...(control.owner ? [] : [NO_OWNER])],
      ...fromVault(vault, control.linkedEvidence),
    }));
}

async function boardRows(db: AppDatabase, workspaceId: string, entityId: string, vault: Vault, now: Date): Promise<Row[]> {
  const register = await getAssessmentRegister(db, workspaceId, entityId, now);
  const assessments: Row[] = register.assessments.map((assessment) => ({
    id: assessment.id,
    cells: [ROW_KIND.selfAssessment, packVersionLabel(assessment.packVersion), assessment.dueOn, ASSESSMENT_STATUS_LABEL[assessment.status], assessment.startedByName, assessment.dueOn],
    gaps: assessment.gaps.map((gap) => ASSESSMENT_GAP_LABEL[gap]),
    ...fromVault(vault, assessment.documents.map((document) => ({id: document.evidenceId, title: document.title}))),
  }));
  const decisions: Row[] = register.decisions.flatMap((decision) => [
    {id: decision.id, cells: [ROW_KIND.decision, decision.title, decision.decidedOn, '', decision.recordedByName, ''], gaps: [], evidence: [], evidenceDetail: []},
    ...decision.actions.map((action) => ({
      id: action.id,
      cells: [ROW_KIND.action, action.title, '', BOARD_ACTION_STATUS_LABEL[action.status], action.owner?.name ?? NO_OWNER, orBlank(action.dueOn)],
      gaps: action.gaps.map((gap) => BOARD_ACTION_GAP_LABEL[gap]),
      evidence: [],
      evidenceDetail: [],
    })),
  ]);
  return [...assessments, ...decisions];
}

/**
 * [105] T13, AC3: a finding's control references, less any of a preview pack. A finding can no longer be linked to a
 * proposal, but an older or imported row could be, and a report never prints a draft reference as if it were in force.
 */
function inForceRefs(refs: string[]): string {
  return refs.filter((ref) => !ref.startsWith(PROPOSAL_CONTROL_REF_PREFIX)).join(' ');
}

async function findingRows(db: AppDatabase, workspaceId: string, entityId: string, vault: Vault, now: Date): Promise<Row[]> {
  const findings = await listFindings(db, workspaceId, entityId, now);
  return findings.map((finding) => {
    const latest = finding.retests[0];
    return {
      id: finding.id,
      cells: [
        finding.title,
        FINDING_SEVERITY_LABEL[finding.severity],
        finding.source,
        finding.owner?.name ?? NO_OWNER,
        orBlank(finding.dueOn),
        FINDING_STATUS_LABEL[finding.status],
        inForceRefs(finding.controlRefs),
        latest ? `${RETEST_RESULT_LABEL[latest.result]} ${latest.testedOn}` : '',
      ],
      gaps: finding.gaps.map((gap) => FINDING_GAP_LABEL[gap]),
      ...fromVault(
        vault,
        finding.retests.flatMap((retest) => (retest.evidenceId ? [{id: retest.evidenceId, title: vault.items.get(retest.evidenceId)?.title ?? ''}] : [])),
      ),
    };
  });
}

async function continuityRows(db: AppDatabase, workspaceId: string, entityId: string, vault: Vault, now: Date): Promise<Row[]> {
  const register = await continuityRegister(db, workspaceId, entityId, now);
  const plans = register.plans.flatMap((plan): Row[] => [
    {
      id: plan.id,
      cells: [ROW_KIND.plan, plan.title, plan.assets.map((asset) => asset.name).join(LIST), plan.owner?.name ?? NO_OWNER, '', ''],
      gaps: plan.gaps.map((gap) => CONTINUITY_GAP_LABEL[gap]),
      ...fromVault(vault, [plan.planEvidence, plan.backupEvidence, ...plan.providers.flatMap((provider) => [provider.recoveryEvidence, provider.exitPlanEvidence])]),
    },
    ...plan.exercises.map((exercise) => ({
      id: exercise.id,
      cells: [ROW_KIND.recoveryTest, exercise.title, exercise.asset.name, '', exercise.performedOn ?? exercise.scheduledOn, exercise.result ? EXERCISE_RESULT_LABEL[exercise.result] : NOT_RECORDED],
      gaps: [...(exercise.isOverdue ? [OVERDUE] : []), ...(exercise.result && exercise.result !== EXERCISE_RESULT.pass ? [EXERCISE_RESULT_LABEL[exercise.result]] : [])],
      ...fromVault(vault, [exercise.evidence]),
    })),
  ]);
  const exitTasks: Row[] = register.exitTasks.map((task) => ({
    id: task.id,
    cells: [EXIT_TASK_KIND_LABEL[task.kind], `${task.title} (${task.service})`, task.provider.name, '', orBlank(task.doneOn ?? task.dueOn), EXIT_TASK_STATUS_LABEL[task.status]],
    gaps: [...task.gaps.map((gap) => CONTINUITY_GAP_LABEL[gap]), ...(task.isOverdue ? [OVERDUE] : [])],
    ...fromVault(vault, [task.evidence]),
  }));
  const uncovered = (kind: string, refs: typeof register.uncoveredApps): Row[] =>
    refs.map((ref) => ({
      id: ref.id,
      cells: [kind, ref.name, '', '', '', NOT_RECORDED],
      gaps: [ref.isUnknown ? UNKNOWN_AND_UNCOVERED : UNCOVERED],
      evidence: [],
      evidenceDetail: [],
    }));
  return [...plans, ...exitTasks, ...uncovered(ROW_KIND.appWithoutPlan, register.uncoveredApps), ...uncovered(ROW_KIND.providerWithoutPlan, register.uncoveredProviders)];
}

async function incidentRows(db: AppDatabase, workspaceId: string, entityId: string, timeZone: string, now: Date): Promise<Row[]> {
  const summaries = await listIncidents(db, workspaceId, entityId, now);
  const rows: Row[] = [];
  for (const summary of summaries) {
    const incident = await getIncident(db, workspaceId, summary.id, entityId, now);
    const facts = [SEVERITY_LABEL[incident.severity], INCIDENT_MATERIALITY_LABEL[incident.materiality]];
    const event = (id: string, at: Date, what: string, detail: string, gaps: string[] = []): Row => ({
      id,
      cells: [incident.title, entityTime(at, timeZone), what, detail, ...facts],
      gaps,
      evidence: [],
      evidenceDetail: [],
    });
    const clock = clockTag(incident);
    const incidentGaps = [...(clock.tone === 'error' || clock.tone === 'warning' ? [clock.label] : []), ...(incident.owner ? [] : [NO_OWNER])];
    rows.push(event(incident.id, incident.discoveredAt, INCIDENT_EVENT.discovered, '', incidentGaps));
    for (const entry of incident.chronology) {
      rows.push(event(entry.id, entry.occurredAt, INCIDENT_EVENT.chronology, entry.description));
    }
    for (const correction of incident.corrections) {
      rows.push(event(correction.id, correction.createdAt, INCIDENT_EVENT.correction, `${correction.fromValue} to ${correction.toValue}: ${correction.reason}`));
    }
    for (const notification of incident.notifications) {
      const at = notification.sentAt ?? notification.approvedAt ?? notification.createdAt;
      rows.push(event(notification.id, at, `${NOTIFICATION_KIND_LABEL[notification.kind]}: ${NOTIFICATION_STATUS_LABEL[notification.status]}`, notification.body));
    }
    if (incident.closedAt) {
      rows.push(event(incident.id, incident.closedAt, INCIDENT_EVENT.closed, ''));
    }
  }
  return rows;
}

/** The report as its CSV rows: header first. */
function table(kind: CimaReportKind, rows: Row[]): ReportRows {
  const header = [REPORT_COLUMN.recordId, ...COLUMNS[kind].map((column) => column.label), REPORT_COLUMN.gaps, REPORT_COLUMN.evidence, REPORT_COLUMN.evidenceDetail];
  return [header, ...rows.map((row) => [row.id, ...row.cells, row.gaps.join(LIST), row.evidence.join(LIST), row.evidenceDetail.join(LIST)])];
}

/** The entity's active control pack (not a preview), the one a report's clauses come from. */
async function activePack(db: AppDatabase, workspaceId: string, entityId: string) {
  const [pack] = await db
    .select({id: controlPacks.id, title: controlPacks.title, version: controlPacks.version})
    .from(controlPacks)
    .where(and(eq(controlPacks.workspaceId, workspaceId), eq(controlPacks.entityId, entityId), eq(controlPacks.status, PACK_STATUS.active), eq(controlPacks.isPreview, false)))
    .orderBy(desc(controlPacks.version));
  return pack ?? null;
}

export async function packOf(db: AppDatabase, workspaceId: string, packId: string | null): Promise<{title: string; version: number} | null> {
  if (!packId) {
    return null;
  }
  const [pack] = await db.select({title: controlPacks.title, version: controlPacks.version}).from(controlPacks).where(and(eq(controlPacks.workspaceId, workspaceId), eq(controlPacks.id, packId)));
  return pack ?? null;
}

/** AC2: the clauses a report cites: its features' controls in the pack, or every control's own for the controls report. */
export async function sourceClauses(db: AppDatabase, workspaceId: string, packId: string | null, kind: CimaReportKind): Promise<string[]> {
  if (!packId) {
    return [];
  }
  const {features} = REPORT_DEFINITION[kind];
  const rows = await db
    .select({controlRef: packControls.controlRef, sourceId: packControls.sourceId, clauseRef: packControls.clauseRef, clauseHeading: packControls.clauseHeading})
    .from(packControls)
    .where(and(eq(packControls.workspaceId, workspaceId), eq(packControls.packId, packId), ...(features.length > 0 ? [inArray(packControls.featureId, features)] : [])))
    .orderBy(asc(packControls.controlRef));
  return rows.map((row) => `${clauseLabel(row)} ${row.clauseHeading} (${row.controlRef})`);
}

/** Each report's records, as its rows; the vault gives their evidence (which no record count or gap depends on). */
async function reportRows(db: AppDatabase, workspaceId: string, entityId: string, timeZone: string, vault: Vault, now: Date): Promise<Record<CimaReportKind, Row[]>> {
  return {
    [CIMA_REPORT_KIND.providers]: await providerRows(db, workspaceId, entityId),
    [CIMA_REPORT_KIND.assets]: await assetRows(db, workspaceId, entityId, vault),
    [CIMA_REPORT_KIND.risks]: await riskRows(db, workspaceId, entityId),
    [CIMA_REPORT_KIND.contracts]: await contractRows(db, workspaceId, entityId, now),
    [CIMA_REPORT_KIND.controls]: await controlRows(db, workspaceId, entityId, vault, now),
    [CIMA_REPORT_KIND.board]: await boardRows(db, workspaceId, entityId, vault, now),
    [CIMA_REPORT_KIND.findings]: await findingRows(db, workspaceId, entityId, vault, now),
    [CIMA_REPORT_KIND.continuity]: await continuityRows(db, workspaceId, entityId, vault, now),
    [CIMA_REPORT_KIND.incidents]: await incidentRows(db, workspaceId, entityId, timeZone, now),
  };
}

export type ReportCount = {rowCount: number; gapCount: number};

/**
 * AC1, S07: how many records and gaps each report holds now, counted from the registers the reports read, without
 * reading the evidence vault or making any CSV. The counts are the reports' own: the same records, the same gaps.
 */
export async function reportCounts(db: AppDatabase, workspaceId: string, entityId: string, now = new Date()): Promise<{asOf: string; counts: Record<CimaReportKind, ReportCount>}> {
  const entity = await getLegalEntity(db, workspaceId, entityId, null);
  const asOf = await entityToday(db, workspaceId, entityId, now);
  const rows = await reportRows(db, workspaceId, entityId, entity.timeZone, {items: new Map(), cited: new Set()}, now);
  const counts = Object.fromEntries(CIMA_REPORT_KINDS.map((kind) => [kind, {rowCount: rows[kind].length, gapCount: rows[kind].filter((row) => row.gaps.length > 0).length}]));
  return {asOf, counts: counts as Record<CimaReportKind, ReportCount>};
}

/** T12: all nine reports of the entity as its records stand now, with the cover they share. */
export async function currentReports(db: AppDatabase, workspaceId: string, entityId: string, now = new Date()): Promise<CurrentReports> {
  const entity = await getLegalEntity(db, workspaceId, entityId, null);
  const [{evidence}, pack, asOf] = await Promise.all([listEvidence(db, workspaceId, entityId, now), activePack(db, workspaceId, entityId), entityToday(db, workspaceId, entityId, now)]);
  const vault: Vault = {items: new Map(evidence.map((item) => [item.id, item])), cited: new Set()};
  const rows = await reportRows(db, workspaceId, entityId, entity.timeZone, vault, now);
  const tables = Object.fromEntries(CIMA_REPORT_KINDS.map((kind) => [kind, table(kind, rows[kind])])) as Record<CimaReportKind, ReportRows>;
  return {
    cover: {
      legalName: entity.legalName,
      asOf,
      pack: pack ? {title: pack.title, version: pack.version} : null,
      owners: entity.complianceOwners.map((owner) => owner.name),
      generatedAt: now,
      generatedByName: null,
      approvedByName: null,
      approvedAt: null,
      isRedacted: false,
    },
    packId: pack?.id ?? null,
    tables,
    citedVersions: [...vault.cited].flatMap((id) => {
      const item = vault.items.get(id);
      return item ? [{id: item.current.id, isUsable: !item.archivedAt && item.current.isDownloadable}] : [];
    }),
  };
}

/** T12: a redacted report: every sensitive column (names, free text, links) and the evidence detail read [redacted]. */
export function redactRows(kind: CimaReportKind, rows: ReportRows): ReportRows {
  const sensitive = new Set([...COLUMNS[kind].filter((column) => column.isSensitive).map((column) => column.label), REPORT_COLUMN.evidenceDetail]);
  const [header, ...records] = rows;
  const hidden = header.map((label) => sensitive.has(label));
  return [header, ...records.map((record) => record.map((cell, index) => (hidden[index] && cell !== '' ? REDACTED : cell)))];
}

export const rowsCsv = (rows: ReportRows): string => toCsv(rows);

/** A frozen CSV read back as the rows it was written from. */
export const csvRows = (csv: string): ReportRows => parseCsv(csv).map((cells) => cells.map(unescapeFormula));

const column = (rows: ReportRows, label: string) => rows[0].indexOf(label);

/** T12: "Draft: not approved" until a second person approves the snapshot; the current state is always a draft. */
const coverApproval = (cover: ReportCover) => approvalLine({approvedByName: cover.isRedacted && cover.approvedByName ? REDACTED : cover.approvedByName, approvedAt: cover.approvedAt}, utcDay);

/** A06: a section of the PDF or the preview shows at most REPORT_PDF_ROWS_MAX rows and says how many more the CSV holds. */
function capped(columns: string[], rows: string[][]): ReportTable {
  return {columns, rows: rows.slice(0, REPORT_PDF_ROWS_MAX), more: Math.max(rows.length - REPORT_PDF_ROWS_MAX, 0)};
}

/** AC2: the report as the PDF and the preview show it: the cover, then the register, its gaps, its evidence, its clauses and exclusions. */
export function reportDocument(kind: CimaReportKind, rows: ReportRows, cover: ReportCover, clauses: string[]): GovernanceReport {
  const definition = REPORT_DEFINITION[kind];
  const [header, ...records] = rows;
  const gapsAt = column(rows, REPORT_COLUMN.gaps);
  const evidenceAt = column(rows, REPORT_COLUMN.evidence);
  const detailAt = column(rows, REPORT_COLUMN.evidenceDetail);
  const nameOf = (record: string[]) => (record[1] && record[1] !== REDACTED ? record[1] : record[0]);
  const registerColumns = header.slice(1, gapsAt);
  const register = capped(registerColumns, records.map((record) => record.slice(1, gapsAt)));
  const gaps = capped(
    [COLUMN.title, REPORT_COLUMN.gaps],
    records.filter((record) => record[gapsAt] !== '').map((record) => [nameOf(record), record[gapsAt]]),
  );
  const evidence = capped(
    [COLUMN.title, REPORT_COLUMN.evidence, REPORT_COLUMN.evidenceDetail],
    records.filter((record) => record[evidenceAt] !== '' || record[detailAt] !== '').map((record) => [nameOf(record), record[evidenceAt], record[detailAt]]),
  );
  return {
    title: definition.title,
    cover: [
      {label: COVER_LABEL.entity, value: cover.legalName},
      {label: COVER_LABEL.report, value: definition.title},
      {label: COVER_LABEL.asOf, value: cover.asOf},
      {label: COVER_LABEL.pack, value: cover.pack ? `${cover.pack.title}, version ${cover.pack.version}` : NO_PACK},
      {label: COVER_LABEL.scope, value: definition.scope},
      {label: COVER_LABEL.owner, value: cover.owners.length > 0 ? (cover.isRedacted ? REDACTED : cover.owners.join(LIST)) : NO_COMPLIANCE_OWNER},
      {label: COVER_LABEL.approval, value: coverApproval(cover)},
      {label: COVER_LABEL.generated, value: cover.generatedByName ? `${utcTime(cover.generatedAt)} by ${cover.isRedacted ? REDACTED : cover.generatedByName}` : utcTime(cover.generatedAt)},
      {label: COVER_LABEL.records, value: String(records.length)},
      ...(cover.isRedacted ? [{label: COVER_LABEL.redacted, value: REDACTED_NOTE}] : []),
      {label: COVER_LABEL.label, value: INSPECTION_AID_LABEL},
    ],
    sections: [
      {title: SECTION_TITLE.register, blocks: [{table: register, empty: EMPTY_REGISTER}]},
      {
        title: SECTION_TITLE.gaps,
        blocks: [{table: gaps, empty: records.length === 0 ? EMPTY_REGISTER : NO_GAPS_RECORDED}],
      },
      {
        title: SECTION_TITLE.evidence,
        blocks: [{table: evidence, empty: NO_EVIDENCE_LINKED}],
      },
      {title: SECTION_TITLE.clauses, blocks: clauses.length > 0 ? [{lines: clauses}] : [{empty: NO_CLAUSES}]},
      {title: SECTION_TITLE.exclusions, blocks: [{lines: definition.exclusions}]},
    ],
  };
}

export const reportPdf = (document: GovernanceReport, generatedAt: Date): Promise<Buffer> => renderGovernancePdf(document, generatedAt);

/** One report in the bundle: its CSV rows, and its PDF bytes when they are stored (an approved snapshot's). */
export type BundleReport = {kind: CimaReportKind; rows: ReportRows; pdf: Buffer};

/** The record ids a report holds, once each, in order. */
const recordIds = (rows: ReportRows) => [...new Set(rows.slice(1).map((record) => record[0]))];

/** The path of an evidence file in the bundle. */
const attachmentName = (file: EvidenceFileFacts) => `${REPORT_BUNDLE_FILE.attachments}/${file.evidenceId}-v${file.version}-${safeFileName(file.fileName)}`;

/**
 * AC4, T12: the inspection bundle: a README, every report as PDF and CSV, the evidence files (left out when redacted),
 * and a manifest naming each file with its SHA-256, its size and the record ids it holds. A file a snapshot cites that is
 * not attached is listed with its recorded SHA-256 and why: NOT_HELD (its bytes were deleted) or NOT_USABLE (it was not
 * usable when the snapshot was made). It carries only this entity's records and nothing secret: no download token, no
 * key, no other tenant's data. `attachments` says which versions it carries; `state` (the day and draft, approved or
 * current) is in each report's file name, so a file taken out of the bundle still says what it is.
 */
export function inspectionBundle(input: {cover: ReportCover; reports: BundleReport[]; evidence: BundledEvidence; attachments: string; state: string}): Buffer {
  const {cover, reports, attachments, state} = input;
  const {files, leftOut, notHeld, notUsable} = cover.isRedacted ? NO_BUNDLED_EVIDENCE : input.evidence;
  const readme = [
    INSPECTION_AID_LABEL,
    '',
    `${COVER_LABEL.entity}: ${cover.legalName}`,
    `${COVER_LABEL.asOf}: ${cover.asOf}`,
    `${COVER_LABEL.approval}: ${coverApproval(cover)}`,
    `${COVER_LABEL.pack}: ${cover.pack ? `${cover.pack.title}, version ${cover.pack.version}` : NO_PACK}`,
    ...(cover.isRedacted ? [`${COVER_LABEL.redacted}: ${REDACTED_NOTE}`] : []),
    '',
    `${REPORT_BUNDLE_FILE.manifest} lists every other file with its SHA-256: check a file by computing its SHA-256 (for example "sha256sum <file>") and comparing.`,
    attachments,
    ...(leftOut.length > 0 ? ['', 'Evidence files left out for size (download them from the evidence vault):', ...leftOut.map((file) => `${file.evidenceId} v${file.version} ${file.fileName} SHA-256 ${file.sha256}`)] : []),
    ...(notHeld.length > 0 ? ['', `Evidence files the reports cite that are ${NOT_HELD} (their bytes were deleted past retention); the manifest names each with its recorded SHA-256:`, ...notHeld.map(attachmentName)] : []),
    ...(notUsable.length > 0 ? ['', `Evidence files the reports cite that were ${NOT_USABLE} (waiting for a scan, quarantined or archived), so not attached; the manifest names each with its recorded SHA-256:`, ...notUsable.map(attachmentName)] : []),
    '',
  ].join('\n');
  const entries: (ZipEntry & {ids: string[]})[] = [{name: REPORT_BUNDLE_FILE.readme, content: readme, ids: []}];
  const listed = (note: string) => (file: EvidenceFileFacts) => [attachmentName(file), file.sha256, '', '1', file.evidenceId, note];
  const missing = [...notHeld.map(listed(NOT_HELD)), ...notUsable.map(listed(NOT_USABLE))];
  reports.forEach((report, index) => {
    const ids = recordIds(report.rows);
    entries.push({name: `${REPORT_BUNDLE_FILE.reports}/${reportFileName(report.kind, index, state, REPORT_FORMAT.pdf)}`, content: report.pdf, ids});
    entries.push({name: `${REPORT_BUNDLE_FILE.reports}/${reportFileName(report.kind, index, state, REPORT_FORMAT.csv)}`, content: rowsCsv(report.rows), ids});
  });
  for (const file of files) {
    entries.push({name: attachmentName(file), content: Buffer.from(file.bytes), ids: [file.evidenceId]});
  }
  const manifest = toCsv([
    [...REPORT_MANIFEST_COLUMNS],
    ...entries.map((entry) => {
      const bytes = typeof entry.content === 'string' ? Buffer.from(entry.content, 'utf8') : entry.content;
      return [entry.name, sha256Hex(bytes), String(bytes.length), String(entry.ids.length), entry.ids.join(' '), ''];
    }),
    ...missing,
  ]);
  return zipStored([...entries.map(({name, content}) => ({name, content})), {name: REPORT_BUNDLE_FILE.manifest, content: manifest}]);
}

/** A file name safe inside the archive: no folders, no traversal, no control characters (S03). */
export function safeFileName(name: string): string {
  const cleaned = name
    .replace(/[\\/]/g, '_')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/^\.+/, '');
  return cleaned || 'file';
}
