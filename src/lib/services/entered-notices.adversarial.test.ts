import {beforeEach, describe, expect, it} from 'vitest';
import {APP_KIND, HEALTH_DIMENSION, MATCH_STATUS, NOTICE_CATEGORY, NOTICE_SEVERITY} from '@/lib/constants';
import {newId} from '@/lib/db/ids';
import {workspaces} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {addDaysIso, todayIso} from '@/lib/notice-alerts';
import {archiveApp, createApp, getApp, unarchiveApp} from './apps';
import {saveContract} from './contracts';
import {enterNotice, linkEnteredNotice} from './entered-notices';
import {changeMatchStatus, undoLastAction} from './notice-actions';
import {getNotice, listNotices, syncAppNotices} from './notices';
import {createPerson} from './people';
import type {Notice} from '@/lib/ui/api-client';
import {nextStep} from '@/lib/ui/notice-inbox';

/** [36] Adversarial review: entered licensing and pricing notices against the database (PGlite). */

const ACTOR = {name: 'API key "Adversary"', keyId: null};

describe('[36] adversarial: entered notices', () => {
  let t: TestDb;
  let ledgerline: string;
  let brightdesk: string;

  beforeEach(async () => {
    t = await createTestDb();
    const owner = await createPerson(t.db, t.workspaceId, {name: 'Avery Owner', email: 'avery@example.test'});
    const add = async (name: string) => (await createApp(t.db, t.workspaceId, {name, kind: APP_KIND.saas, ownerId: owner.id})).id;
    ledgerline = await add('Ledgerline');
    brightdesk = await add('Brightdesk');
  });

  const pricing = (appIds: string[], extra: Record<string, unknown> = {}) =>
    enterNotice(
      t.db,
      t.workspaceId,
      {category: NOTICE_CATEGORY.pricing, severity: NOTICE_SEVERITY.high, title: 'Per-seat price rises 8%', summary: 'From £10 to £10.80 a seat.', effectiveOn: '2027-01-01', appIds, ...extra},
      ACTOR,
    );
  const pricingPoints = async (appId: string) => (await getApp(t.db, t.workspaceId, appId)).health.dimensions[HEALTH_DIMENSION.pricing]?.deductions.map((d) => d.points) ?? null;

  it('ADV-4 handling the Deadline notice is not a decision: the deadline keeps counting on licence, and the next step says so', async () => {
    // Deadline 10 days ago, nobody recorded a decision: a high Deadline notice and −12 on licence.
    await saveContract(t.db, t.workspaceId, ledgerline, {renewalDate: addDaysIso(todayIso(), 20), noticePeriodDays: 30}, ACTOR);
    await syncAppNotices(t.db, t.workspaceId, ledgerline);
    const [deadline] = await listNotices(t.db, t.workspaceId, {category: NOTICE_CATEGORY.deadline});
    await changeMatchStatus(t.db, t.workspaceId, deadline.matches[0].id, {status: MATCH_STATUS.handled, note: 'Renewed by phone with the supplier on 18 Nov'}, ACTOR);

    const licence = (await getApp(t.db, t.workspaceId, ledgerline)).health.dimensions[HEALTH_DIMENSION.licence];
    expect(licence?.deductions.map((d) => d.points)).toEqual([12]);
    // The inbox gets the notice as JSON, as the API sends it.
    const asSent = JSON.parse(JSON.stringify(deadline)) as Notice;
    expect(nextStep(asSent, asSent.matches[0], todayIso())).toContain('Marking this notice handled does not record a decision');
  });

  it('HELD an entered notice on two apps handled on one keeps counting on the other; undo makes it count again; archive and unarchive keep it', async () => {
    const id = await pricing([ledgerline, brightdesk]);
    const matchOf = async (appId: string) => (await getNotice(t.db, t.workspaceId, id)).matches.find((m) => m.app.id === appId)!;
    await changeMatchStatus(t.db, t.workspaceId, (await matchOf(ledgerline)).id, {status: MATCH_STATUS.handled, note: 'Budget raised'}, ACTOR);
    expect(await pricingPoints(ledgerline)).toBeNull();
    expect(await pricingPoints(brightdesk)).toEqual([12]);

    await undoLastAction(t.db, t.workspaceId, (await matchOf(ledgerline)).id, ACTOR);
    expect(await pricingPoints(ledgerline)).toEqual([12]);

    await changeMatchStatus(t.db, t.workspaceId, (await matchOf(brightdesk)).id, {status: MATCH_STATUS.snoozed, note: 'Waiting for the quote', snoozedUntil: addDaysIso(todayIso(), 10)}, ACTOR);
    expect(await pricingPoints(brightdesk)).toEqual([12]);

    await archiveApp(t.db, t.workspaceId, ledgerline);
    await unarchiveApp(t.db, t.workspaceId, ledgerline);
    expect(await pricingPoints(ledgerline)).toEqual([12]);
    expect((await matchOf(ledgerline)).resolvedAt).toBeNull();
  });

  it('HELD workspace isolation: a notice or app of another workspace cannot be linked; an impossible date and a link with a password are refused', async () => {
    const other = newId();
    await t.db.insert(workspaces).values({id: other, name: 'Fabrikam', slug: 'fabrikam'});
    const otherOwner = await createPerson(t.db, other, {name: 'Fay Other', email: 'fay@example.test'});
    const foreignApp = (await createApp(t.db, other, {name: 'Foreign', kind: APP_KIND.saas, ownerId: otherOwner.id})).id;
    const id = await pricing([ledgerline]);

    await expect(linkEnteredNotice(t.db, t.workspaceId, id, {appIds: [foreignApp]}, ACTOR)).rejects.toThrow(/active application/);
    await expect(linkEnteredNotice(t.db, other, id, {appIds: [foreignApp]}, ACTOR)).rejects.toThrow(/Notice not found/);
    await expect(pricing([ledgerline], {effectiveOn: '2027-02-30'})).rejects.toThrow(/effective date/);
    await expect(pricing([ledgerline], {sourceUrl: 'https://ada:secret@supplier.example/x'})).rejects.toThrow(/user name, password or token/);
    await expect(pricing([ledgerline], {sourceUrl: 'data:text/html,<script>alert(1)</script>'})).rejects.toThrow(/https/);
    await expect(pricing([ledgerline], {appIds: 'not-a-list'})).rejects.toThrow(/Choose between 1 and/);
  });

  it('ADV-5 a link carrying an access token in its query string is refused, as the validator promises ("must not contain a user name, password or token")', async () => {
    await expect(pricing([ledgerline], {sourceUrl: 'https://supplier.example/notice?access_token=sk_live_51Hx'})).rejects.toThrow(/token/);
  });
});
