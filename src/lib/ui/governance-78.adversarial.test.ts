import {describe, expect, it} from 'vitest';
import {DECISION_REASON, HEALTH_STATUS, MATCH_STATUS, NOTICE_CATEGORY, NOTICE_SEVERITY} from '@/lib/constants';
import type {App, Notice} from './api-client';
import {accountability, decisionsByOwner, isDecisionLoud} from './governance';

/** [78] Adversarial: the hero's grouping, counts and loudness against the board's own rules. Fictional data only. */

const TODAY = '2026-11-28';
const contractFor = (extra: Partial<App>) => (extra.noticeDeadline ? {cancellationDeadline: extra.noticeDeadline, isDeadlinePassed: extra.noticeDeadline < TODAY, isOverdue: extra.noticeDeadline < TODAY, decision: null} : null);
const app = (name: string, extra: Partial<App> = {}): App =>
  ({
    id: `${name}-id`,
    name,
    owner: {id: 'ada', name: 'Ada Owner'},
    backupOwner: {id: 'ben', name: 'Ben Backup'},
    noticeDeadline: null,
    renewalDate: null,
    health: {score: 100, status: HEALTH_STATUS.ok, staleSince: null},
    contract: contractFor(extra),
    ...extra,
  }) as unknown as App;
const notice = (title: string, appName: string, match: Record<string, unknown> = {}, extra: Record<string, unknown> = {}): Notice =>
  ({
    id: title,
    title,
    category: NOTICE_CATEGORY.lifecycle,
    severity: NOTICE_SEVERITY.high,
    dueOn: null,
    lastSeenAt: '2026-11-28T09:00:00Z',
    matches: [{id: `${title}-m`, app: {id: `${appName}-id`, name: appName}, status: MATCH_STATUS.new, resolvedAt: null, assignee: null, snoozedUntil: null, statusChangedAt: null, ...match}],
    ...extra,
  }) as unknown as Notice;

const ACTIVE = ['ada', 'ben'];
const LEAVER = {id: 'casey', name: 'Casey Gone'};

describe('[78 adversarial] who a decision is grouped under', () => {
  it('a notice whose assignee has left is "No owner" (DecisionGroup: null for an owner no longer active), not filed under the leaver', () => {
    // Marking a person as left does not clear their notice assignments (services/people.ts), so this is reachable.
    const groups = decisionsByOwner([app('Fine')], ACTIVE, [notice('Node 18 end of support', 'Fine', {assignee: LEAVER}, {dueOn: '2026-11-01'})], TODAY);
    expect(groups.map((group) => group.owner?.name ?? null)).toEqual([null]);
  });

  it('a notice assigned to a leaver and back in the queue is loud like any item nobody owns', () => {
    const groups = decisionsByOwner([app('Fine')], ACTIVE, [notice('Back from snooze', 'Fine', {assignee: LEAVER, statusChangedAt: '2026-11-01T09:00:00Z'})], TODAY);
    expect(isDecisionLoud(groups)).toBe(true);
  });
});

describe('[78 adversarial] the one primary and the hero lines', () => {
  it('the first row (the only primary) is the loudest item on the board: a passed deadline outranks three backup gaps', () => {
    const apps = [
      app('Alpha', {backupOwner: null}),
      app('Bravo', {backupOwner: null}),
      app('Charlie', {backupOwner: null}),
      app('Lapsed', {owner: {id: 'ben', name: 'Ben Backup'}, backupOwner: {id: 'ada', name: 'Ada Owner'}, noticeDeadline: '2026-11-20'}),
    ];
    const groups = decisionsByOwner(apps, ACTIVE, [], TODAY);
    expect(isDecisionLoud(groups)).toBe(true);
    expect(groups[0].items[0].steps[0].reason).toBe(DECISION_REASON.deadlinePassed);
  });

  it('every app the board lists as "owner no longer active" is in the "No owner" group, even when its backup is active', () => {
    const apps = [app('Orphan', {owner: LEAVER})];
    const owners = accountability(apps, ACTIVE, [], TODAY);
    const groups = decisionsByOwner(apps, ACTIVE, [], TODAY);
    expect(owners.ownerLeft.map((item) => item.label)).toEqual(['Orphan']);
    expect(groups[0]).toMatchObject({owner: null, items: [{label: 'Orphan'}]});
  });
});
