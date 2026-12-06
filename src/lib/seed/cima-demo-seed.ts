import {and, eq} from 'drizzle-orm';
import {
  ARRANGEMENT_CRITICALITY,
  ASSET_LIFECYCLE,
  AUDIT_ACTION,
  AUDIT_SUBJECT,
  CIMA_INCIDENT_AFFECTED_KIND,
  CIMA_INCIDENT_MATERIALITY,
  CIMA_INCIDENT_SEVERITY,
  CIMA_SOURCE,
  DATA_CLASSIFICATION,
  DEFAULT_ENTITY_TIME_ZONE,
  ENTITY_RISK_PROFILE,
  EVIDENCE_KIND,
  LICENCE_TYPE,
  MATERIALITY,
  PACK_KEY,
  REGULATED_STATUS,
  RENEWAL_TYPE,
  SCAN_STATUS,
} from '@/lib/constants';
import {localDateTimeIn, todayIn} from '@/lib/contract-dates';
import type {AppDatabase} from '@/lib/db/client';
import {newId} from '@/lib/db/ids';
import {auditEvents, cimaAssessmentSchedules, evidenceAssets, evidenceControls, evidenceItems, evidenceMeasures, evidenceVersions, legalEntities, recoveryExercises} from '@/lib/db/schema';
import {checkEvidenceFile} from '@/lib/evidence-files';
import {sha256Hex} from '@/lib/hash';
import {addDaysIso} from '@/lib/notice-alerts';
import {exerciseOutcome} from '@/lib/recovery-outcome';
import {DEMO_ACTOR, actorColumns, type Actor} from '@/lib/services/actor';
import {createAgreement} from '@/lib/services/cima-contracts';
import {createContinuityPlan, scheduleExercise} from '@/lib/services/cima-continuity';
import {recordIncident} from '@/lib/services/cima-incidents';
import {createArrangement, createProvider} from '@/lib/services/cima-providers';
import {createRisk} from '@/lib/services/cima-risks';
import {loadControlPack} from '@/lib/services/control-packs';
import {linkEntityAsset} from '@/lib/services/entity-assets';
import {createLegalEntity, type EntityCaller, type LegalEntityView} from '@/lib/services/legal-entities';

/**
 * [107] The fictional CIMA demo (spec §6, AC1), loaded with the rest of the demo data (demo-seed.ts): a Cayman corporate
 * services entity with two critical apps and one internal app, a cloud provider with a material outsourced service, an
 * incomplete contract, an overdue assessment, a failed restore test, an expired evidence item and a potentially
 * material incident, beside a private fund profile that the cybersecurity pack does not apply to and [105] a VASP with
 * the VASP profile. The October 2026 drafts are loaded only as previews, never as in force. Every name is made up
 * and the one evidence file is a line of synthetic text. Each entity is marked as demo, so removing the demo data removes
 * all of it and no entity someone added (onboarding.ts).
 *
 * The seed acts as a tenant admin through the services wherever a script may act. What only a signed-in person may do
 * (approve a schedule, record an exercise result, add evidence) is written as already done by a fictional demo person,
 * named but with no account, as demo-seed.ts writes checks as already run. Nothing a person must review is marked
 * reviewed: the pack is loaded, not reviewed or published, so its source mapping stays a gap for a real person to check.
 */

export const DEMO_CIMA_ENTITY_NAME = 'Harbour Point Corporate Services Ltd';
export const DEMO_PRIVATE_FUND_NAME = 'Coral Bay Private Fund LP';
/** [105] A virtual asset service provider: the entity the VASP profile (a preview of a draft, not in force) is for. */
export const DEMO_VASP_NAME = 'Seagrape Digital Assets Ltd';
export const DEMO_CLOUD_PROVIDER_NAME = 'Stratus Cloud Services Ltd';
/** The entity's apps, from DEMO_APPS: two critical apps and one internal app. */
export const DEMO_CIMA_APPS = {portal: 'Northwind Portal', vault: 'Client Records Vault', internal: 'Staff Directory'} as const;
export const DEMO_MATERIAL_SERVICE = 'Hosting of the client records vault';
export const DEMO_AGREEMENT_TITLE = 'Stratus cloud hosting agreement';
export const DEMO_EXPIRED_EVIDENCE_TITLE = 'Client portal restore test report (2025)';
export const DEMO_FILE_EVIDENCE_TITLE = 'Backup configuration export';
export const DEMO_INCIDENT_TITLE = 'Suspicious sign-ins to the client portal';
export const DEMO_RECOVERY_PLAN_TITLE = 'Client portal recovery plan';
/** The demo person who, in the story, approved the schedule and ran the restore test (by name only, no account). */
const DEMO_COMPLIANCE_LEAD = 'Avery Quinn';
const DEMO_RECOVERY_LEAD = 'Sam Rivera';

const DAY_MS = 86_400_000;
const TENANT_ADMIN: EntityCaller = {userId: null, isTenantAdmin: true};
/** The annual assessment fell due this many days ago and nobody has started it: overdue. */
const ASSESSMENT_OVERDUE_DAYS = 45;
/** The restore test ran two weeks ago: 5 hours against a 4-hour RTO, so it failed. */
const RESTORE_TEST_DAYS_AGO = 14;
const PORTAL_RTO_HOURS = 4;
const PORTAL_RPO_HOURS = 1;
const RESTORE_MINUTES = 300;
const RESTORE_DATA_LOSS_MINUTES = 30;
/** The incident was found yesterday: inside the 72-hour outer limit, so it says notify now. */
const INCIDENT_HOURS_AGO = 26;
const EXPIRED_EVIDENCE_COLLECTED_DAYS_AGO = 400;
const EXPIRED_EVIDENCE_EXPIRED_DAYS_AGO = 35;
const EXPIRED_EVIDENCE_URL = 'https://evidence.example.test/harbour-point/restore-test-2025';
const EVIDENCE_CONTROL = 'CIMA-R2-7.2.5';
const BACKUP_EXPORT_DAYS_AGO = 10;
const BACKUP_EXPORT_VALID_DAYS = 365;
const SYNTHETIC_BACKUP_EXPORT = 'Synthetic demo file: nightly backup of the client portal database, kept 35 days in a second region.\n';
const AGREEMENT_START_DAYS_AGO = 400;
const AGREEMENT_END_IN_DAYS = 240;
const AGREEMENT_NOTICE_DAYS = 90;
const AGREEMENT_ANNUAL_CENTS = 1_800_000;
const COUNTRY_US = 'US';
const CURRENCY_USD = 'USD';

/** What the CIMA demo uses from the rest of the demo data: app ids by name, and the demo people it names. */
export type CimaSeedPeople = {appIds: Map<string, string>; ownerId: string; contactId: string};
export type CimaSeedResult = {entitiesCreated: number};

/** The demo's entities, once each: a later run adds only what is missing, and never touches an entity of the same name twice. */
export async function seedCimaDemoData(db: AppDatabase, workspaceId: string, demo: CimaSeedPeople, now = new Date()): Promise<CimaSeedResult> {
  const actor = DEMO_ACTOR;
  let entitiesCreated = 0;
  if (!(await hasEntity(db, workspaceId, DEMO_CIMA_ENTITY_NAME))) {
    await seedCorporateServices(db, workspaceId, demo, actor, now);
    entitiesCreated += 1;
  }
  if (!(await hasEntity(db, workspaceId, DEMO_PRIVATE_FUND_NAME))) {
    // The Rule and the SOG exclude private funds (R1 3.1 footnote 1): no pack is loaded for it.
    await createDemoEntity(db, workspaceId, {legalName: DEMO_PRIVATE_FUND_NAME, licenceType: LICENCE_TYPE.privateFund, regulatedStatus: REGULATED_STATUS.regulated, riskProfile: ENTITY_RISK_PROFILE.low}, actor, now);
    entitiesCreated += 1;
  }
  if (!(await hasEntity(db, workspaceId, DEMO_VASP_NAME))) {
    await seedVasp(db, workspaceId, actor, now);
    entitiesCreated += 1;
  }
  return {entitiesCreated};
}

/**
 * [105] The VASP: the in-force pack, and beside it the two October 2026 drafts as previews (the draft for every regulated
 * entity and the VASP profile that supplements it). Each is loaded, not reviewed: a proposal, not in force, so it shows
 * under its draft watermark and never counts in readiness or a report.
 */
async function seedVasp(db: AppDatabase, workspaceId: string, actor: Actor, now: Date): Promise<void> {
  const entity = await createDemoEntity(db, workspaceId, {legalName: DEMO_VASP_NAME, licenceType: LICENCE_TYPE.vasp, regulatedStatus: REGULATED_STATUS.regulated, riskProfile: ENTITY_RISK_PROFILE.high}, actor, now);
  for (const packKey of [PACK_KEY.cimaCyber2023, PACK_KEY.cimaCyberProposal2026, PACK_KEY.cimaVaspProposal2026]) {
    await loadControlPack(db, workspaceId, entity.id, {packKey}, actor, TENANT_ADMIN, now);
  }
}

/** An entity made as any other is, then marked as demo: "Remove demo data" removes only marked entities (onboarding.ts). */
async function createDemoEntity(db: AppDatabase, workspaceId: string, input: Parameters<typeof createLegalEntity>[2], actor: Actor, now: Date): Promise<LegalEntityView> {
  const entity = await createLegalEntity(db, workspaceId, input, actor, null, now);
  await db.update(legalEntities).set({isDemo: true}).where(and(eq(legalEntities.workspaceId, workspaceId), eq(legalEntities.id, entity.id)));
  return entity;
}

async function hasEntity(db: AppDatabase, workspaceId: string, legalName: string): Promise<boolean> {
  const rows = await db.select({id: legalEntities.id}).from(legalEntities).where(and(eq(legalEntities.workspaceId, workspaceId), eq(legalEntities.legalName, legalName)));
  return rows.length > 0;
}

function idOf(ids: Map<string, string>, name: string): string {
  const id = ids.get(name);
  if (!id) {
    throw new Error(`CIMA seed data names an unknown app: ${name}`);
  }
  return id;
}

async function seedCorporateServices(db: AppDatabase, workspaceId: string, {appIds, ownerId: owner, contactId}: CimaSeedPeople, actor: Actor, now: Date): Promise<void> {
  const entity = await createDemoEntity(
    db,
    workspaceId,
    {
      legalName: DEMO_CIMA_ENTITY_NAME,
      licenceType: LICENCE_TYPE.corporateServices,
      regulatedStatus: REGULATED_STATUS.regulated,
      riskProfile: ENTITY_RISK_PROFILE.medium,
      governingBody: 'Board of directors',
      reportingContactIds: [contactId],
    },
    actor,
    now,
  );
  const entityId = entity.id;
  const today = todayIn(DEFAULT_ENTITY_TIME_ZONE, now);
  // Loaded, not reviewed: a person checks the source mapping before it is published (C4). [105] The October 2026 draft
  // for every regulated entity is loaded beside it as a preview: a proposal, not in force.
  await loadControlPack(db, workspaceId, entityId, {packKey: PACK_KEY.cimaCyber2023}, actor, TENANT_ADMIN, now);
  await loadControlPack(db, workspaceId, entityId, {packKey: PACK_KEY.cimaCyberProposal2026}, actor, TENANT_ADMIN, now);

  const portal = await linkEntityAsset(
    db,
    workspaceId,
    entityId,
    {appId: idOf(appIds, DEMO_CIMA_APPS.portal), businessFunction: 'Client portal: account access and invoice payment', lifecycle: ASSET_LIFECYCLE.inUse, dataClassification: DATA_CLASSIFICATION.confidential, rtoHours: PORTAL_RTO_HOURS, rpoHours: PORTAL_RPO_HOURS},
    actor,
    TENANT_ADMIN,
    now,
  );
  // The second critical app has no recovery objectives yet: a gap.
  await linkEntityAsset(db, workspaceId, entityId, {appId: idOf(appIds, DEMO_CIMA_APPS.vault), businessFunction: 'Client due diligence records', lifecycle: ASSET_LIFECYCLE.inUse, dataClassification: DATA_CLASSIFICATION.restricted}, actor, TENANT_ADMIN, now);
  await linkEntityAsset(db, workspaceId, entityId, {appId: idOf(appIds, DEMO_CIMA_APPS.internal), businessFunction: 'Staff contact list', lifecycle: ASSET_LIFECYCLE.inUse, dataClassification: DATA_CLASSIFICATION.internal}, actor, TENANT_ADMIN, now);

  const provider = await createProvider(
    db,
    workspaceId,
    entityId,
    {legalName: DEMO_CLOUD_PROVIDER_NAME, services: 'Cloud hosting and backups', appIds: [idOf(appIds, DEMO_CIMA_APPS.vault), idOf(appIds, DEMO_CIMA_APPS.portal)]},
    actor,
    TENANT_ADMIN,
    now,
  );
  // Material, with no due diligence yet: it stays proposed, and both gaps show.
  const arrangement = await createArrangement(
    db,
    workspaceId,
    entityId,
    provider.id,
    {
      service: DEMO_MATERIAL_SERVICE,
      materiality: MATERIALITY.material,
      materialityRationale: 'Holds client due diligence records; an outage stops client onboarding.',
      criticality: ARRANGEMENT_CRITICALITY.critical,
      ownerId: owner,
      serviceCountries: [COUNTRY_US],
      dataLocations: [COUNTRY_US],
      startOn: addDaysIso(today, -AGREEMENT_START_DAYS_AGO),
    },
    actor,
    TENANT_ADMIN,
    now,
  );
  // Incomplete: every checklist clause is still pending review.
  await createAgreement(
    db,
    workspaceId,
    entityId,
    {
      providerId: provider.id,
      title: DEMO_AGREEMENT_TITLE,
      ownerId: owner,
      arrangementIds: [arrangement.id],
      startsOn: addDaysIso(today, -AGREEMENT_START_DAYS_AGO),
      endsOn: addDaysIso(today, AGREEMENT_END_IN_DAYS),
      renewalType: RENEWAL_TYPE.automatic,
      noticePeriodDays: AGREEMENT_NOTICE_DAYS,
      currency: CURRENCY_USD,
      annualCostCents: AGREEMENT_ANNUAL_CENTS,
    },
    actor,
    TENANT_ADMIN,
    now,
  );
  await createRisk(db, workspaceId, entityId, {title: 'Single cloud region for client records'}, actor, TENANT_ADMIN, now);
  await overdueAssessmentSchedule(db, workspaceId, entityId, today, now);
  await failedRestoreTest(db, workspaceId, entityId, portal.id, provider.id, actor, now);
  await seedEvidence(db, workspaceId, entityId, portal.id, today, now);
  await recordIncident(
    db,
    workspaceId,
    entityId,
    {
      title: DEMO_INCIDENT_TITLE,
      discoveredAt: localDateTimeIn(new Date(now.getTime() - INCIDENT_HOURS_AGO * 3_600_000), DEFAULT_ENTITY_TIME_ZONE),
      severity: CIMA_INCIDENT_SEVERITY.high,
      materiality: CIMA_INCIDENT_MATERIALITY.potentiallyMaterial,
      impact: 'Several client accounts were signed in to from an unknown network; no data loss is confirmed yet.',
      ownerPersonId: owner,
      affected: [{kind: CIMA_INCIDENT_AFFECTED_KIND.asset, appId: idOf(appIds, DEMO_CIMA_APPS.portal)}],
    },
    actor,
    TENANT_ADMIN,
    now,
  );
}

/** The annual schedule, approved by the demo compliance lead, with its first assessment past due and not started. */
async function overdueAssessmentSchedule(db: AppDatabase, workspaceId: string, entityId: string, today: string, now: Date): Promise<void> {
  const firstDueOn = addDaysIso(today, -ASSESSMENT_OVERDUE_DAYS);
  const approvedAt = new Date(now.getTime() - (ASSESSMENT_OVERDUE_DAYS + 30) * DAY_MS);
  await db.insert(cimaAssessmentSchedules).values({id: newId(), workspaceId, entityId, firstDueOn, hasMonthlyBoardPack: false, approvedByName: DEMO_COMPLIANCE_LEAD, approvedAt, createdAt: approvedAt, updatedAt: approvedAt});
  await db.insert(auditEvents).values({
    id: newId(),
    workspaceId,
    occurredAt: approvedAt,
    ...actorColumns({name: DEMO_COMPLIANCE_LEAD, keyId: null}),
    action: AUDIT_ACTION.assessmentScheduleSet,
    subjectKind: AUDIT_SUBJECT.legalEntity,
    subjectId: entityId,
    note: 'firstDueOn',
    toValue: firstDueOn,
  });
}

/** The portal's recovery plan and its restore test two weeks ago, recorded by the demo recovery lead: 5 hours against a 4-hour RTO. */
async function failedRestoreTest(db: AppDatabase, workspaceId: string, entityId: string, assetId: string, providerId: string, actor: Actor, now: Date): Promise<void> {
  const ranAt = new Date(now.getTime() - RESTORE_TEST_DAYS_AGO * DAY_MS);
  const ranOn = todayIn(DEFAULT_ENTITY_TIME_ZONE, ranAt);
  const plan = await createContinuityPlan(db, workspaceId, entityId, {title: DEMO_RECOVERY_PLAN_TITLE, scope: 'Client portal and its database', backups: 'Nightly database backup to a second region', assetIds: [assetId], providerIds: [providerId]}, actor, TENANT_ADMIN, ranAt);
  const exercise = await scheduleExercise(db, workspaceId, entityId, plan.id, {title: 'Restore the client portal database', assetId, scheduledOn: ranOn}, actor, TENANT_ADMIN, ranAt);
  const measured = {isRecovered: true, recoveryMinutes: RESTORE_MINUTES, dataLossMinutes: RESTORE_DATA_LOSS_MINUTES, targetRtoHours: PORTAL_RTO_HOURS, targetRpoHours: PORTAL_RPO_HOURS};
  const {result} = exerciseOutcome(measured);
  await db
    .update(recoveryExercises)
    .set({performedOn: ranOn, ...measured, result, exceptions: 'The restore script stopped once and was restarted by hand.', followUp: 'Script the restore end to end and test again within a month.', recordedByName: DEMO_RECOVERY_LEAD, recordedAt: ranAt, updatedAt: ranAt})
    .where(eq(recoveryExercises.id, exercise.id));
}

/**
 * Last year's restore test report, kept as a link (on the reserved example.test domain), expired five weeks ago: the
 * control it covered is open again. Beside it, this year's backup configuration export, a synthetic text file still
 * waiting for its malware scan: no scanner has looked at it, and the seed never says one did.
 */
async function seedEvidence(db: AppDatabase, workspaceId: string, entityId: string, assetId: string, today: string, now: Date): Promise<void> {
  const addedAt = new Date(now.getTime() - EXPIRED_EVIDENCE_COLLECTED_DAYS_AGO * DAY_MS);
  const expired = await evidenceItem(db, {workspaceId, entityId}, DEMO_EXPIRED_EVIDENCE_TITLE, 'Client portal database restore', addedAt);
  await db.insert(evidenceVersions).values({
    id: newId(),
    ...expired,
    version: 1,
    kind: EVIDENCE_KIND.link,
    collectedOn: addDaysIso(today, -EXPIRED_EVIDENCE_COLLECTED_DAYS_AGO),
    expiresOn: addDaysIso(today, -EXPIRED_EVIDENCE_EXPIRED_DAYS_AGO),
    url: EXPIRED_EVIDENCE_URL,
    addedByName: DEMO_RECOVERY_LEAD,
    createdAt: addedAt,
  });
  await linkEvidence(db, expired, assetId, addedAt);

  const collectedAt = new Date(now.getTime() - BACKUP_EXPORT_DAYS_AGO * DAY_MS);
  const file = checkEvidenceFile({name: 'backup-configuration-export.txt', contentBase64: Buffer.from(SYNTHETIC_BACKUP_EXPORT).toString('base64')});
  const current = await evidenceItem(db, {workspaceId, entityId}, DEMO_FILE_EVIDENCE_TITLE, 'Nightly backup of the client portal database', collectedAt);
  await db.insert(evidenceVersions).values({
    id: newId(),
    ...current,
    version: 1,
    kind: EVIDENCE_KIND.file,
    collectedOn: addDaysIso(today, -BACKUP_EXPORT_DAYS_AGO),
    expiresOn: addDaysIso(today, BACKUP_EXPORT_VALID_DAYS - BACKUP_EXPORT_DAYS_AGO),
    fileName: file.fileName,
    contentType: file.contentType,
    sizeBytes: file.bytes.length,
    sha256: sha256Hex(file.bytes),
    bytes: file.bytes,
    // C5: a file waits for its scan.
    scanStatus: SCAN_STATUS.pending,
    addedByName: DEMO_RECOVERY_LEAD,
    createdAt: collectedAt,
  });
  await linkEvidence(db, current, assetId, collectedAt);
}

async function evidenceItem(db: AppDatabase, owner: {workspaceId: string; entityId: string}, title: string, scope: string, at: Date): Promise<{workspaceId: string; entityId: string; evidenceId: string}> {
  const evidenceId = newId();
  await db.insert(evidenceItems).values({id: evidenceId, ...owner, title, source: DEMO_CLOUD_PROVIDER_NAME, scope, classification: DATA_CLASSIFICATION.internal, createdAt: at, updatedAt: at});
  return {...owner, evidenceId};
}

/** Evidence for the backup control (R2 7.2.5) and the portal: its retention follows the Statement of Guidance. */
async function linkEvidence(db: AppDatabase, owner: {workspaceId: string; entityId: string; evidenceId: string}, assetId: string, at: Date): Promise<void> {
  await db.insert(evidenceControls).values({id: newId(), ...owner, controlRef: EVIDENCE_CONTROL, createdAt: at});
  await db.insert(evidenceMeasures).values({id: newId(), ...owner, measure: CIMA_SOURCE.guidance, createdAt: at});
  await db.insert(evidenceAssets).values({id: newId(), ...owner, assetId, createdAt: at});
}
