import {eq} from 'drizzle-orm';
import {beforeEach, describe, expect, it} from 'vitest';
import {NOTICE_CATEGORY, NOTICE_SEVERITY} from '@/lib/constants';
import {apps, notices, people} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {createSinkEmail} from '@/lib/email';
import {exportAppsCsv} from './app-csv';
import {enterNotice} from './entered-notices';
import {listAuditEvents} from './notice-actions';
import {dryRunNoticeAlerts, sendDueNoticeAlerts, updateNotificationSettings} from './notice-alert-send';
import {loadDemoData, removeDemoData} from './onboarding';
import {updatePerson} from './people';
import {DEMO_DATA_NOT_EXPORTED} from './workspaces';

/**
 * ADV38: adversarial tests for [38] (first run, demo data), as decided in D14 after the review. Each test states the
 * rule it holds the change to. Fictional data only.
 */

const TODAY = '2026-11-29';
// 25 days on: Brightdesk's 30-day and Inkpad CRM's 60-day notice reminders are due (offsets 90/60/30).
const NOW = new Date('2026-12-24T09:00:00Z');
const ACTOR = {name: 'API key "Test"', keyId: null};

describe('ADV38 demo data: labelled everywhere, never mixed, gone after removal', () => {
  let t: TestDb;

  beforeEach(async () => {
    t = await createTestDb();
  });

  it('ADV38-1 AC3/D14: demo data never leaves as a CSV file that could pass for the real inventory, or be imported as real data later', async () => {
    await loadDemoData(t.db, t.workspaceId, TODAY);
    await expect(exportAppsCsv(t.db, t.workspaceId)).rejects.toThrow(DEMO_DATA_NOT_EXPORTED);
    await removeDemoData(t.db, t.workspaceId);
    expect(await exportAppsCsv(t.db, t.workspaceId)).toMatch(/^\uFEFFname,kind,/);
  }, 60_000);

  it('ADV38-3 AC3/D14: a notice entered on a demo application is part of the demo, as the banner says, and goes with it', async () => {
    await loadDemoData(t.db, t.workspaceId, TODAY);
    const [ledgerline] = await t.db.select({id: apps.id}).from(apps).where(eq(apps.name, 'Ledgerline'));
    const enteredId = await enterNotice(
      t.db,
      t.workspaceId,
      {
        category: NOTICE_CATEGORY.pricing,
        severity: NOTICE_SEVERITY.high,
        title: 'Per-seat price rises 8% at renewal',
        summary: 'The supplier wrote that the per-seat price goes up at the next renewal.',
        effectiveOn: '2027-01-01',
        sourceUrl: 'https://supplier.example/pricing-2027',
        appIds: [ledgerline.id],
      },
      ACTOR,
    );
    await removeDemoData(t.db, t.workspaceId);
    expect(await t.db.select().from(notices).where(eq(notices.id, enteredId))).toEqual([]);
  }, 60_000);

  it('ADV38-4 D14: after removal no event about a demo application or notice is listed; a workspace event a real person caused (a dry run) stays', async () => {
    await loadDemoData(t.db, t.workspaceId, TODAY);
    // An Admin tries the reminders on the demo apps: the dry run counts the demo deadlines.
    const planned = await dryRunNoticeAlerts(t.db, t.workspaceId, NOW);
    expect(planned.length, 'the demo apps have due reminders').toBeGreaterThan(0);
    await removeDemoData(t.db, t.workspaceId);
    expect([await t.db.select().from(apps), await t.db.select().from(people), await t.db.select().from(notices)]).toEqual([[], [], []]);
    const left = await listAuditEvents(t.db, t.workspaceId);
    expect(left.length, 'the dry run stays: a real person ran it').toBeGreaterThan(0);
    expect(left.filter((event) => event.appId !== null || event.noticeId !== null)).toEqual([]);
  }, 60_000);

  it('ADV38-5 AC3/D14: no deadline reminder about a demo application is sent, even to an address someone typed in', async () => {
    await loadDemoData(t.db, t.workspaceId, TODAY);
    // Not guarded while demo data is loaded: an Admin points a demo owner at an address of their own to try the reminders.
    const [brightdesk] = await t.db.select({ownerId: apps.ownerId}).from(apps).where(eq(apps.name, 'Brightdesk'));
    await updatePerson(t.db, t.workspaceId, brightdesk.ownerId, {email: 'robin.trial@example.test'});
    await dryRunNoticeAlerts(t.db, t.workspaceId, NOW);
    await updateNotificationSettings(t.db, t.workspaceId, {isSendingEnabled: true});
    const sink = createSinkEmail();
    const result = await sendDueNoticeAlerts(t.db, t.workspaceId, {email: sink, from: 'register@example.test', now: NOW});
    expect({sent: result.sent, queued: result.queued, messages: sink.messages.length}).toEqual({sent: 0, queued: 0, messages: 0});
  }, 60_000);
});
