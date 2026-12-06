import {readdirSync, readFileSync, statSync} from 'node:fs';
import {join} from 'node:path';
import {and, count, eq, getTableName} from 'drizzle-orm';
import {beforeEach, describe, expect, it} from 'vitest';
import {APP_KIND, AUDIT_ACTION, DELIVERY_STATUS, NOTICE_CATEGORY, NOTICE_SEVERITY, REMOVED_PERSON_NAME} from '@/lib/constants';
import {parseCsv} from '@/lib/csv';
import * as schema from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {todayIso} from '@/lib/notice-alerts';
import {readStoredZip} from '@/lib/zip';
import {createApiKey} from './api-keys';
import {archiveApp, createApp, updateApp} from './apps';
import {enterNotice} from './entered-notices';
import {governanceHistory} from './governance-history';
import {assignMatch, listAuditEvents} from './notice-actions';
import {applyRetention, removePersonalData} from './personal-data';
import {createPerson, getPerson} from './people';
import {updateDigestSettings} from './digest';
import {exportWorkspace} from './workspace-export';

/** [41] Export everything, remove a person's personal data with the audit trail intact, and the retention policy. Fictional data only. */

const ACTOR = {name: 'Morgan Admin', keyId: null};
const TODAY = '2026-11-29';

describe('[41] export, personal data and retention', () => {
  let t: TestDb;
  let avery: {id: string};
  let blake: {id: string};
  let portal: {id: string};

  beforeEach(async () => {
    t = await createTestDb();
    avery = await createPerson(t.db, t.workspaceId, {name: 'Avery Owner', email: 'avery@example.test'});
    blake = await createPerson(t.db, t.workspaceId, {name: 'Blake Backup', email: 'blake@example.test'});
    portal = await createApp(t.db, t.workspaceId, {name: 'Northwind Portal', kind: APP_KIND.saas, ownerId: avery.id, backupOwnerId: blake.id, renewalDate: '2027-06-30', noticeDeadline: '2027-05-31'});
  });

  it('AC1: the export holds every table of the workspace with every row, never a secret, and nothing of another workspace', async () => {
    await enterNotice(t.db, t.workspaceId, {category: NOTICE_CATEGORY.pricing, severity: NOTICE_SEVERITY.high, title: 'Price rises', summary: 'The supplier wrote to us.', effectiveOn: '2027-01-01', sourceUrl: 'https://supplier.example/notice', appIds: [portal.id]}, ACTOR);
    await createApiKey(t.db, t.workspaceId, 'Daily job');
    await updateDigestSettings(t.db, t.workspaceId, {recipientIds: [avery.id]});
    const other = await createTestDb();
    await createPerson(other.db, other.workspaceId, {name: 'Somebody Else', email: 'else@example.test'});

    const tables = [schema.people, schema.apps, schema.appContracts, schema.notices, schema.appNoticeMatches, schema.noticeAlerts, schema.auditEvents, schema.apiKeys, schema.digestRecipients];
    // Counted before the export. [55] The export commits its own workspace.exported audit event before its snapshot
    // opens (no byte leaves unaudited), so audit_events.csv holds that event too: one row more than counted here.
    const counts = new Map<string, number>();
    for (const table of tables) {
      const [{n}] = await t.db.select({n: count()}).from(table).where(eq((table as typeof schema.people).workspaceId, t.workspaceId));
      counts.set(getTableName(table), n);
    }
    const files = new Map(readStoredZip(await exportWorkspace(t.db, t.workspaceId, ACTOR)).map((entry) => [entry.name, Buffer.from(entry.content).toString('utf8')]));
    expect(files.has('README.txt')).toBe(true);
    for (const [name, n] of counts) {
      const [header, ...rows] = parseCsv(files.get(`${name}.csv`) ?? '');
      const itsOwnExportEvent = name === getTableName(schema.auditEvents) ? 1 : 0;
      expect({name, rows: rows.length}).toEqual({name, rows: n + itsOwnExportEvent});
      expect(header).toContain('workspace_id');
    }
    expect(files.get(`${getTableName(schema.auditEvents)}.csv`)).toContain(AUDIT_ACTION.workspaceExported);
    const [{exports}] = await t.db.select({exports: count()}).from(schema.auditEvents).where(eq(schema.auditEvents.action, AUDIT_ACTION.workspaceExported));
    expect(exports).toBe(1);
    const everything = [...files.values()].join('\n');
    expect(everything).not.toMatch(/key_hash|password_hash|token_hash/);
    expect(everything).not.toContain('else@example.test');
    expect(files.get('people.csv')).toContain('avery@example.test');
  }, 60_000);

  it('AC2: removing a person replaces their name and email; history keeps every event and now reads "Removed person"', async () => {
    const noticeId = await enterNotice(t.db, t.workspaceId, {category: NOTICE_CATEGORY.pricing, severity: NOTICE_SEVERITY.high, title: 'Price rises', summary: 'The supplier wrote to us.', effectiveOn: '2027-01-01', sourceUrl: 'https://supplier.example/notice', appIds: [portal.id]}, ACTOR);
    const [match] = await t.db.select({id: schema.appNoticeMatches.id}).from(schema.appNoticeMatches).where(eq(schema.appNoticeMatches.noticeId, noticeId));
    await assignMatch(t.db, t.workspaceId, match.id, {assigneeId: blake.id}, ACTOR);
    const casey = await createPerson(t.db, t.workspaceId, {name: 'Casey Next', email: 'casey@example.test'});
    await updateApp(t.db, t.workspaceId, portal.id, {backupOwnerId: casey.id}, TODAY, ACTOR);
    const eventsBefore = (await t.db.select({n: count()}).from(schema.auditEvents))[0].n;

    const {person: removed} = await removePersonalData(t.db, t.workspaceId, blake.id, ACTOR, TODAY);
    expect({name: removed.name, email: removed.email, status: removed.status}).toEqual({name: REMOVED_PERSON_NAME, email: `removed-${blake.id}@removed.invalid`, status: 'left'});
    expect((await t.db.select({n: count()}).from(schema.auditEvents))[0].n).toBe(eventsBefore + 1);
    const events = await listAuditEvents(t.db, t.workspaceId, {appId: portal.id});
    const named = events.flatMap((event) => [event.fromName, event.toName]).filter(Boolean);
    expect(named).toContain(REMOVED_PERSON_NAME);
    expect(JSON.stringify(events)).not.toContain('Blake');
    // The removal is recorded at the real time, so the history it should appear in runs to the real date, not TODAY.
    const history = await governanceHistory(t.db, t.workspaceId, {}, todayIso());
    expect(JSON.stringify(history)).not.toMatch(/Blake|blake@example\.test/);
    expect(history.entries.some((entry) => entry.event.action === AUDIT_ACTION.personDataRemoved)).toBe(true);
    // A repeat changes nothing, and no other event is added.
    await removePersonalData(t.db, t.workspaceId, blake.id, ACTOR, TODAY);
    expect((await t.db.select({n: count()}).from(schema.auditEvents))[0].n).toBe(eventsBefore + 1);
  }, 60_000);

  it('AC2: a person who still owns or backs up an active application keeps their data until it has another owner', async () => {
    await expect(removePersonalData(t.db, t.workspaceId, avery.id, ACTOR, TODAY)).rejects.toThrow(/own or back up 1 active application/);
    expect((await getPerson(t.db, t.workspaceId, avery.id)).name).toBe('Avery Owner');
    await archiveApp(t.db, t.workspaceId, portal.id);
    expect((await removePersonalData(t.db, t.workspaceId, avery.id, ACTOR, TODAY)).person.name).toBe(REMOVED_PERSON_NAME);
  }, 60_000);

  it('AC3: retention removes only alert and digest deliveries older than two years; audit events stay', async () => {
    const [alert] = await t.db.select({id: schema.noticeAlerts.id}).from(schema.noticeAlerts).where(eq(schema.noticeAlerts.appId, portal.id));
    const delivery = (createdAt: Date, key: string) => ({workspaceId: t.workspaceId, id: crypto.randomUUID(), alertId: alert.id, appId: portal.id, personId: avery.id, deadline: '2024-05-31', offsetDays: 30, deliveryKey: key, status: DELIVERY_STATUS.sent, createdAt});
    await t.db.insert(schema.alertDeliveries).values([delivery(new Date('2024-11-28T00:00:00Z'), 'old'), delivery(new Date('2024-11-30T00:00:00Z'), 'young')]);
    await t.db.insert(schema.digestDeliveries).values([
      {id: crypto.randomUUID(), workspaceId: t.workspaceId, personId: avery.id, weekStart: '2024-11-18', status: DELIVERY_STATUS.sent, createdAt: new Date('2024-11-25T05:00:00Z')},
      {id: crypto.randomUUID(), workspaceId: t.workspaceId, personId: avery.id, weekStart: '2026-11-16', status: DELIVERY_STATUS.sent, createdAt: new Date('2026-11-23T05:00:00Z')},
    ]);
    const eventsBefore = (await t.db.select({n: count()}).from(schema.auditEvents))[0].n;
    const result = await applyRetention(t.db, t.workspaceId, new Date('2026-11-29T05:00:00Z'));
    expect(result).toEqual({before: '2024-11-29T05:00:00.000Z', alertDeliveries: 1, digestDeliveries: 1, calendarReminders: 0});
    expect((await t.db.select({key: schema.alertDeliveries.deliveryKey}).from(schema.alertDeliveries)).map((row) => row.key)).toEqual(['young']);
    expect(await t.db.select().from(schema.digestDeliveries).where(and(eq(schema.digestDeliveries.workspaceId, t.workspaceId), eq(schema.digestDeliveries.weekStart, '2026-11-16')))).toHaveLength(1);
    expect((await t.db.select({n: count()}).from(schema.auditEvents))[0].n).toBe(eventsBefore);
    expect(await applyRetention(t.db, t.workspaceId, new Date('2026-11-29T05:00:00Z'))).toMatchObject({alertDeliveries: 0, digestDeliveries: 0});
  }, 60_000);

  it('AC4: neither the product nor its docs claim a compliance certification ([93]: nor call an entity compliant or CIMA-approved)', () => {
    const CLAIM = /\b(SOC[- ]?[12]|ISO\/?(IEC )?[\s-]?27001|HIPAA|PCI[- ]?DSS|FedRAMP|Cyber Essentials)\b|\b(certified|certification|accredited|accreditation|audited|compliant|endorsed|endorsement|CIMA[- ]approved)\b/i;
    // Saying that no certification is claimed is the point, not a claim: "does not claim", "never promise".
    const DISCLAIMER = /\b(?:does not|do not|never|not) (?:claim|promise)\b/i;
    // The spec is where the rule is written ("do not promise compliance certification"); research notes are sources.
    const allowed = ['docs/product/spec-v1.md', 'docs/research'];
    const files = (dir: string): string[] =>
      readdirSync(dir).flatMap((name) => {
        const path = join(dir, name);
        return statSync(path).isDirectory() ? files(path) : /\.(md|ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
      });
    // ADV41 points its own run of this guard at a probe page outside docs/ (trust-claims-guard.adversarial.test.ts).
    const probe = process.env.TRUST_PROBE_DIR ? files(process.env.TRUST_PROBE_DIR) : [];
    const claims = (path: string, isQuoted: (line: string) => boolean = () => false) =>
      readFileSync(path, 'utf8')
        .split('\n')
        .filter((line) => CLAIM.test(line) && !DISCLAIMER.test(line) && !isQuoted(line))
        .map((line) => `${path}: ${line.trim()}`);
    // [94] The CIMA pack's own mapping and its traceability matrix are product text too; the clause text quoted from CIMA is a source.
    const QUOTED_CLAUSE = /^\s*"(clauseText|clauseHeading|docTitle)":/;
    const offending = [
      ...[...files('docs'), ...files('src'), 'README.md', ...probe].filter((path) => !allowed.some((part) => path.includes(part))).flatMap((path) => claims(path)),
      ...claims('src/lib/cima/cima-cyber-2023.controls.json', (line) => QUOTED_CLAUSE.test(line)),
      ...claims('docs/compliance/cima/traceability.csv'),
    ];
    expect(offending).toEqual([]);
  });
});
