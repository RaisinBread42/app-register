import {eq} from 'drizzle-orm';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {APP_KIND, AUDIT_ACTION, NOTICE_CATEGORY, NOTICE_SEVERITY} from '@/lib/constants';
import {auditEvents, scoreSnapshots} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {createApp, getAppHealth} from './apps';
import {enterNotice} from './entered-notices';
import {areNoticeSummariesEnabled, setNoticeSummaries} from './notice-summary-settings';
import {listNotices} from './notices';
import {createPerson} from './people';

/** [46] Generated notice summaries: off by default, extractive, and never a cause of anything else. Fictional data only. */

const ACTOR = {name: 'Morgan Admin', keyId: null};
const NOW = new Date('2026-11-28T09:00:00Z');
const FIRST = 'From 1 March 2027 the Standard plan is priced per seat instead of per site.';
const LONG = `${FIRST} ${'Annual contracts keep their price until renewal, then move to the new list price. '.repeat(6)}`.trim();

describe('[46] notice summaries', () => {
  let t: TestDb;
  let appId: string;

  beforeEach(async () => {
    t = await createTestDb();
    const owner = await createPerson(t.db, t.workspaceId, {name: 'Avery Owner', email: 'avery@example.test'});
    appId = (await createApp(t.db, t.workspaceId, {name: 'Fabrikam Drive', kind: APP_KIND.saas, ownerId: owner.id})).id;
    const enter = (title: string, summary: string) =>
      enterNotice(t.db, t.workspaceId, {category: NOTICE_CATEGORY.pricing, severity: NOTICE_SEVERITY.high, title, summary, effectiveOn: '2027-03-01', sourceUrl: 'https://supplier.example/pricing', appIds: [appId]}, ACTOR, NOW);
    await enter('Per-seat pricing', LONG);
    await enter('Short note', 'Prices go up 3% next year.');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const byTitle = async () => Object.fromEntries((await listNotices(t.db, t.workspaceId)).map((notice) => [notice.title, notice]));

  it('AC3: summaries are off by default: no notice has one', async () => {
    expect(await areNoticeSummariesEnabled(t.db, t.workspaceId)).toBe(false);
    expect(Object.values(await byTitle()).map((notice) => notice.generatedSummary)).toEqual([null, null]);
  });

  it('AC1: turned on, a long notice gets its first sentences quoted from its own text; a short one gets none', async () => {
    await setNoticeSummaries(t.db, t.workspaceId, {isEnabled: true}, ACTOR);
    const notices = await byTitle();
    expect(notices['Per-seat pricing'].generatedSummary).toMatch(new RegExp(`^${FIRST.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
    expect(notices['Per-seat pricing'].summary.startsWith(notices['Per-seat pricing'].generatedSummary!)).toBe(true);
    expect(notices['Short note'].generatedSummary).toBeNull();
  });

  it('AC2/AC3: turning summaries on changes no severity, match or score, stores nothing about notices, and calls nothing outside', async () => {
    const send = vi.spyOn(globalThis, 'fetch');
    const strip = (notices: Awaited<ReturnType<typeof listNotices>>) => notices.map((notice) => ({...notice, generatedSummary: undefined}));
    const before = {notices: strip(await listNotices(t.db, t.workspaceId)), health: (await getAppHealth(t.db, t.workspaceId, appId))?.health, snapshots: (await t.db.select().from(scoreSnapshots)).length};
    await setNoticeSummaries(t.db, t.workspaceId, {isEnabled: true}, ACTOR);
    const after = {notices: strip(await listNotices(t.db, t.workspaceId)), health: (await getAppHealth(t.db, t.workspaceId, appId))?.health, snapshots: (await t.db.select().from(scoreSnapshots)).length};
    expect(after).toEqual(before);
    expect(send).not.toHaveBeenCalled();
  });

  it('turning it on or off is an audit event; choosing what is already set records nothing; anything but true or false is refused', async () => {
    await setNoticeSummaries(t.db, t.workspaceId, {isEnabled: true}, ACTOR);
    await setNoticeSummaries(t.db, t.workspaceId, {isEnabled: true}, ACTOR);
    await setNoticeSummaries(t.db, t.workspaceId, {isEnabled: false}, ACTOR);
    const events = await t.db.select({from: auditEvents.fromValue, to: auditEvents.toValue, actor: auditEvents.actor}).from(auditEvents).where(eq(auditEvents.action, AUDIT_ACTION.noticeSummariesChanged));
    expect(events).toEqual([
      {from: 'off', to: 'on', actor: 'Morgan Admin'},
      {from: 'on', to: 'off', actor: 'Morgan Admin'},
    ]);
    await expect(setNoticeSummaries(t.db, t.workspaceId, {isEnabled: 'yes'}, ACTOR)).rejects.toThrow(/isEnabled: true or false/);
  });
});
