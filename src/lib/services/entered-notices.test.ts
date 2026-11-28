import {beforeEach, describe, expect, it} from 'vitest';
import {APP_KIND, AUDIT_ACTION, ENTERED_NOTICE_POINTS, HEALTH_DIMENSION, MATCH_STATUS, NOTICE_CATEGORY, NOTICE_ORIGIN, NOTICE_SEVERITY, NOTICE_SOURCE, SCORE_CAUSE} from '@/lib/constants';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {addDaysIso, todayIso} from '@/lib/notice-alerts';
import {archiveApp, createApp, getApp} from './apps';
import {saveContract} from './contracts';
import {enterNotice, linkEnteredNotice} from './entered-notices';
import {changeMatchStatus, listAuditEvents} from './notice-actions';
import {getNotice, listNotices, syncAppNotices} from './notices';
import {recordScoreChange} from './score-history';
import {createPerson} from './people';

/** [36] Licensing and pricing notices a person enters: labelled as such, linked to apps, and the only thing the licence and pricing scores count. */

const ACTOR = {name: 'API key "Test"', keyId: null};

describe('licensing and pricing notices entered by a person', () => {
  let t: TestDb;
  let ledgerline: string;
  let brightdesk: string;
  let roomBooker: string;

  beforeEach(async () => {
    t = await createTestDb();
    const owner = await createPerson(t.db, t.workspaceId, {name: 'Avery Owner', email: 'avery@example.test'});
    const add = async (name: string) => (await createApp(t.db, t.workspaceId, {name, kind: APP_KIND.saas, ownerId: owner.id})).id;
    ledgerline = await add('Ledgerline');
    brightdesk = await add('Brightdesk');
    roomBooker = await add('Room Booker');
  });

  const pricing = (appIds: string[], extra: Record<string, unknown> = {}) =>
    enterNotice(
      t.db,
      t.workspaceId,
      {
        category: NOTICE_CATEGORY.pricing,
        severity: NOTICE_SEVERITY.high,
        title: 'Per-seat price rises 8% at renewal',
        summary: 'The supplier wrote that the per-seat price goes from £10 to £10.80.',
        effectiveOn: '2027-01-01',
        sourceUrl: 'https://supplier.example/pricing-2027',
        appIds,
        ...extra,
      },
      ACTOR,
    );

  it('AC1: a pricing notice for two apps keeps its title, what changed, effective date, link and severity, and is labelled entered by a person', async () => {
    const notice = await getNotice(t.db, t.workspaceId, await pricing([ledgerline, brightdesk]));
    expect(notice).toMatchObject({
      category: NOTICE_CATEGORY.pricing,
      severity: NOTICE_SEVERITY.high,
      title: 'Per-seat price rises 8% at renewal',
      summary: 'The supplier wrote that the per-seat price goes from £10 to £10.80.',
      dueOn: '2027-01-01',
      sourceUrl: 'https://supplier.example/pricing-2027',
      source: NOTICE_SOURCE.manual,
      sourceName: 'Entered by a person',
      origin: NOTICE_ORIGIN.person,
    });
    expect(notice.matches.map((match) => [match.app.name, match.component, match.status])).toEqual([
      ['Brightdesk', 'Pricing', MATCH_STATUS.new],
      ['Ledgerline', 'Pricing', MATCH_STATUS.new],
    ]);
  });

  it('AC1: linking adds the notice to more apps once each, with an audit event per app; a notice from a source cannot be linked by hand', async () => {
    const id = await pricing([ledgerline]);
    expect(await linkEnteredNotice(t.db, t.workspaceId, id, {appIds: [ledgerline, brightdesk]}, ACTOR)).toEqual([brightdesk]);
    expect(await linkEnteredNotice(t.db, t.workspaceId, id, {appIds: [brightdesk]}, ACTOR)).toEqual([]);
    expect((await getNotice(t.db, t.workspaceId, id)).matches.map((match) => match.app.name)).toEqual(['Brightdesk', 'Ledgerline']);
    const events = await listAuditEvents(t.db, t.workspaceId, {noticeId: id});
    expect(events.map((event) => [event.action, event.appName, event.actor]).sort()).toEqual([
      [AUDIT_ACTION.noticeEntered, 'Ledgerline', ACTOR.name],
      [AUDIT_ACTION.noticeLinked, 'Brightdesk', ACTOR.name],
    ]);

    await saveContract(t.db, t.workspaceId, roomBooker, {renewalDate: addDaysIso(todayIso(), 20), noticePeriodDays: 30}, ACTOR);
    await syncAppNotices(t.db, t.workspaceId, roomBooker);
    const [deadline] = await listNotices(t.db, t.workspaceId, {category: NOTICE_CATEGORY.deadline});
    await expect(linkEnteredNotice(t.db, t.workspaceId, deadline.id, {appIds: [ledgerline]}, ACTOR)).rejects.toThrow(/Only a licensing or pricing notice entered by a person/);
  });

  it('AC2: an entered notice is in the inbox, takes the actions with its audit trail, and no check ever resolves it', async () => {
    const id = await pricing([ledgerline]);
    const [open] = await listNotices(t.db, t.workspaceId);
    expect(open.id).toBe(id);
    await syncAppNotices(t.db, t.workspaceId, ledgerline);
    const [match] = (await getNotice(t.db, t.workspaceId, id)).matches;
    expect(match.resolvedAt).toBeNull();

    await changeMatchStatus(t.db, t.workspaceId, match.id, {status: MATCH_STATUS.handled, note: 'Budget raised for 2027'}, ACTOR);
    expect((await getNotice(t.db, t.workspaceId, id)).matches[0]).toMatchObject({status: MATCH_STATUS.handled, statusNote: 'Budget raised for 2027'});
    expect((await listAuditEvents(t.db, t.workspaceId, {matchId: match.id})).map((event) => event.action)).toEqual([AUDIT_ACTION.noticeStatusChanged, AUDIT_ACTION.noticeEntered]);
  });

  it('AC3: with nothing entered and no contract deadline, licence and pricing are not monitored and the score is not touched', async () => {
    const app = await getApp(t.db, t.workspaceId, ledgerline);
    expect(app.health.dimensions[HEALTH_DIMENSION.licence]).toBeNull();
    expect(app.health.dimensions[HEALTH_DIMENSION.pricing]).toBeNull();
    expect(app.health.score).toBeNull();
  });

  it('AC3: an entered pricing notice counts on the pricing dimension until it is marked handled; licence counts only licensing notices and the contract deadline', async () => {
    const id = await pricing([ledgerline]);
    await saveContract(t.db, t.workspaceId, ledgerline, {renewalDate: addDaysIso(todayIso(), 40), noticePeriodDays: 30}, ACTOR);
    let health = (await getApp(t.db, t.workspaceId, ledgerline)).health;
    expect(health.dimensions[HEALTH_DIMENSION.pricing]?.deductions).toEqual([
      expect.objectContaining({label: 'Per-seat price rises 8% at renewal', points: ENTERED_NOTICE_POINTS.high}),
    ]);
    expect(health.dimensions[HEALTH_DIMENSION.licence]?.deductions).toEqual([
      expect.objectContaining({label: `Cancellation deadline on ${addDaysIso(todayIso(), 10)}`, points: ENTERED_NOTICE_POINTS.medium}),
    ]);
    expect(health.score).toBe(100 - ENTERED_NOTICE_POINTS.high - ENTERED_NOTICE_POINTS.medium);

    const [match] = (await getNotice(t.db, t.workspaceId, id)).matches;
    await changeMatchStatus(t.db, t.workspaceId, match.id, {status: MATCH_STATUS.handled, note: 'Budget raised'}, ACTOR);
    health = (await getApp(t.db, t.workspaceId, ledgerline)).health;
    expect(health.dimensions[HEALTH_DIMENSION.pricing]).toBeNull();
    expect(health.score).toBe(100 - ENTERED_NOTICE_POINTS.medium);
  });

  it('AC3: what people entered alone shows known risk but never calls an app healthy: a deadline 60 days off leaves it unscored', async () => {
    await saveContract(t.db, t.workspaceId, ledgerline, {renewalDate: addDaysIso(todayIso(), 90), noticePeriodDays: 30}, ACTOR);
    const health = (await getApp(t.db, t.workspaceId, ledgerline)).health;
    expect(health.dimensions[HEALTH_DIMENSION.licence]?.deductions).toEqual([expect.objectContaining({points: ENTERED_NOTICE_POINTS.low})]);
    expect(health.score).toBeNull();
  });

  it('a minor deadline coming or going on an app with no score is stored in its history but is not a score-change event ("none → none")', async () => {
    await saveContract(t.db, t.workspaceId, ledgerline, {renewalDate: addDaysIso(todayIso(), 90), noticePeriodDays: 30}, ACTOR);
    await recordScoreChange(t.db, t.workspaceId, ledgerline, SCORE_CAUSE.contractEdit);
    await saveContract(t.db, t.workspaceId, ledgerline, {renewalDate: addDaysIso(todayIso(), 300), noticePeriodDays: 30}, ACTOR);
    await recordScoreChange(t.db, t.workspaceId, ledgerline, SCORE_CAUSE.contractEdit);
    const events = (await listAuditEvents(t.db, t.workspaceId, {appId: ledgerline})).filter((event) => event.action === AUDIT_ACTION.scoreChanged);
    expect(events).toEqual([]);
  });

  it('refuses a kind other than licensing or pricing, a severity of unknown, a link that is not https, a blank title, no apps, and an archived app', async () => {
    await expect(pricing([ledgerline], {category: NOTICE_CATEGORY.security})).rejects.toThrow(/Kind must be one of: licensing, pricing/);
    await expect(pricing([ledgerline], {severity: NOTICE_SEVERITY.unknown})).rejects.toThrow(/Severity must be one of/);
    await expect(pricing([ledgerline], {sourceUrl: 'javascript:alert(1)'})).rejects.toThrow(/Link must be an https:\/\/ address/);
    await expect(pricing([ledgerline], {title: '   '})).rejects.toThrow(/Title is required/);
    await expect(pricing([])).rejects.toThrow(/Choose between 1 and/);
    await archiveApp(t.db, t.workspaceId, roomBooker);
    await expect(pricing([ledgerline, roomBooker])).rejects.toThrow(/active application/);
    expect(await listNotices(t.db, t.workspaceId, {state: 'all'})).toEqual([]);
  });

  it('a title is kept on one line, and the same app twice in one request is linked once', async () => {
    const id = await pricing([ledgerline, ledgerline], {title: 'Per-seat price\nrises 8%'});
    const notice = await getNotice(t.db, t.workspaceId, id);
    expect(notice.title).toBe('Per-seat price rises 8%');
    expect(notice.matches).toHaveLength(1);
  });
});
