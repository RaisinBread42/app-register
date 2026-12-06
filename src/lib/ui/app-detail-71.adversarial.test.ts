/**
 * Adversarial tests for [71] Application detail redesign, rendering the real AppDetailView to static markup.
 * Fictional data only. Left uncommitted on purpose: each failing test is a finding (see the report).
 */
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe, expect, it, vi} from 'vitest';
import {
  APP_KIND,
  APP_TAB,
  HEALTH_STATUS,
  MATCH_CONFIDENCE,
  MATCH_STATUS,
  NOTICE_CATEGORY,
  NOTICE_ORIGIN,
  NOTICE_SEVERITY,
  NOTICE_SOURCE,
  SCORING_VERSION,
  type AppTab,
  type MatchStatus,
  type NoticeCategory,
  type NoticeSeverity,
} from '@/lib/constants';
import type {AppDetail, Notice} from './api-client';

vi.mock('next/navigation', () => ({
  useRouter: () => ({push: vi.fn(), replace: vi.fn(), refresh: vi.fn()}),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => '/applications/portal-id',
  redirect: vi.fn(),
  unstable_rethrow: vi.fn(),
}));
vi.mock('@/app/(register)/actions', () => ({archiveAppAction: vi.fn(), unarchiveAppAction: vi.fn()}));

const TODAY = '2026-11-28';
const CHECKED = '2026-11-28T05:00:00.000Z';
const APP_ID = 'portal-id';

const health = (extra: Partial<AppDetail['health']> = {}): AppDetail['health'] => ({
  score: 72,
  status: HEALTH_STATUS.attention,
  dimensions: {
    dependencies: {status: HEALTH_STATUS.attention, deductions: [{dimension: 'dependencies', label: 'Critical advisory', detail: 'left-pad 1.0.0', points: 28}]},
    hosting: {status: HEALTH_STATUS.ok, deductions: []},
    licence: null,
    pricing: null,
  },
  staleSince: null,
  hasFailedCheck: false,
  scoringVersion: SCORING_VERSION.v2,
  coverage: {checked: 1, total: 4},
  ...extra,
});

/** A fully set-up in-house app (no setup checklist), checked today. */
const app = (extra: Partial<AppDetail> = {}): AppDetail =>
  ({
    id: APP_ID,
    name: 'Northwind Portal',
    kind: APP_KIND.inHouse,
    category: 'Customer portal',
    vendor: null,
    description: 'The customer self-service portal',
    owner: {id: 'p1', name: 'Alex Fictional'},
    backupOwner: null,
    criticality: null,
    environments: [],
    runtimeLocation: null,
    repositoryUrl: 'https://git.example.test/portal',
    whatBreaksIfStopped: null,
    dataAndKeys: null,
    renewalDate: null,
    noticeDeadline: null,
    archivedAt: null,
    contract: null,
    contractHistory: [],
    contractDecisions: [],
    indirectPackages: {readAt: null, count: 0, atRisk: 0, notChecked: 0, failed: 0, withAdvisories: []},
    alerts: [],
    dependencies: [
      {
        id: 'd1',
        appId: APP_ID,
        name: 'left-pad',
        currentVersion: '1.0.0',
        latestVersion: '1.3.0',
        vulnerabilities: [],
        recommendedAction: null,
        source: 'manual',
        isDev: false,
        advisories: [],
        checkedAt: CHECKED,
        checkError: null,
        status: HEALTH_STATUS.ok,
        createdAt: CHECKED,
        updatedAt: CHECKED,
      },
    ],
    hosting: [
      {
        id: 'h1',
        appId: APP_ID,
        provider: 'Azure',
        service: 'App Service',
        region: 'UK South',
        version: null,
        runtime: null,
        runtimeVersion: null,
        endOfSupportOn: null,
        endOfSupportSource: null,
        isVersionInexact: false,
        incidents: [],
        healthCheckedAt: CHECKED,
        healthError: null,
        lastGoodCheckAt: CHECKED,
        isMonitored: true,
        status: HEALTH_STATUS.ok,
        createdAt: CHECKED,
        updatedAt: CHECKED,
      },
    ],
    health: health(),
    createdAt: CHECKED,
    updatedAt: CHECKED,
    ...extra,
  }) as unknown as AppDetail;

let sequence = 0;
const notice = (severity: NoticeSeverity, status: MatchStatus = MATCH_STATUS.new, category: NoticeCategory = NOTICE_CATEGORY.security): Notice => {
  sequence += 1;
  return {
    id: `n${sequence}`,
    category,
    severity,
    title: `Fictional advisory ${sequence}`,
    summary: '',
    source: NOTICE_SOURCE.osv,
    sourceName: 'OSV',
    sourceUrl: null,
    externalId: `GHSA-${sequence}`,
    origin: NOTICE_ORIGIN.external,
    publishedAt: null,
    dueOn: null,
    firstSeenAt: CHECKED,
    lastSeenAt: CHECKED,
    resolvedUpstreamAt: null,
    generatedSummary: null,
    matches: [
      {
        id: `m${sequence}`,
        app: {id: APP_ID, name: 'Northwind Portal'},
        component: 'left-pad',
        version: '1.0.0',
        region: null,
        matchReason: 'Northwind Portal uses left-pad 1.0.0, which the advisory names.',
        confidence: MATCH_CONFIDENCE.high,
        firstSeenAt: CHECKED,
        lastSeenAt: CHECKED,
        resolvedAt: null,
        status,
        statusNote: null,
        snoozedUntil: status === MATCH_STATUS.snoozed ? '2026-12-05' : null,
        statusChangedAt: null,
        assignee: null,
        whereItRuns: null,
      },
    ],
  };
};

async function render(props: {app?: AppDetail; notices: Notice[] | null; tab?: AppTab}): Promise<string> {
  const {AppDetailView} = await import('@/app/(register)/applications/[id]/AppDetailView');
  const html = renderToStaticMarkup(
    createElement(AppDetailView, {
      app: props.app ?? app(),
      notices: props.notices,
      activity: [],
      initialTab: props.tab ?? APP_TAB.dependencies,
      keys: {archive: 'a', unarchive: 'u', addDependency: 'd', importDependencies: 'i', addHosting: 'h', addRelationship: 'r', saveContract: 's', recordDecision: 'c', dependencies: {}, hosting: {}},
      catalog: {providers: [], runtimes: []},
      today: TODAY,
      now: CHECKED,
      repository: null,
      credentials: [],
      scoreHistory: [],
      relationships: {dependsOn: [], usedBy: []},
      otherApps: [],
    } as never),
  );
  // [77] A closed dialog is not shown: the copy-by-hand fallback beside each "Copy fix instructions" renders one in place.
  const shown = html.replace(/<dialog[^>]*data-astryx-layer-root[^>]*>[\s\S]*?<\/dialog>/g, '');
  const layers = shown.indexOf('data-astryx-layer-root');
  return layers === -1 ? shown : shown.slice(0, layers);
}

const textOf = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

/** The page's pressable elements filled in the primary style, by their text. */
const primaries = (html: string) => (html.match(/<(a|button)[^>]*data-variant="primary"[^>]*data-astryx-pressable[^>]*>[\s\S]*?<\/(a|button)>/g) ?? []).map((button) => textOf(button).trim());
/** [77][119] The text of the "Health score" card's summary: from its heading to "Contributing findings" (what lowers it). */
const scoreCard = (text: string) => text.slice(text.indexOf('Health score'), text.indexOf('Contributing findings'));
/** A severity breakdown badge's colour, found by its words (e.g. "Low and info 1"). */
const badgeVariant = (html: string, label: string) => html.match(new RegExp(`data-variant="([a-z]+)" title="${label}"`))?.[1];

describe('[71] adversarial: one primary button on the page (AC3)', () => {
  it('ADV71-U1 AC3: with an open notice, the Hosting, Licences and Relationships tabs still have one primary button on the page, not two', async () => {
    // Before [71] the hero had no button and "Review notice" sat in the Overview tab; now the hero, shown on every tab, holds a primary.
    const notices = [notice(NOTICE_SEVERITY.critical), notice(NOTICE_SEVERITY.medium)];
    const shown: Record<string, string[]> = {};
    for (const tab of [APP_TAB.hosting, APP_TAB.licence, APP_TAB.relationships]) {
      shown[tab] = primaries(await render({notices, tab}));
    }
    const counts = Object.fromEntries(Object.entries(shown).map(([tab, labels]) => [tab, labels.length]));
    // Found: hosting ["Review notice", "Add hosting"], licence ["Review notice", "Add contract"], relationships ["Review notice", "Add relationship"].
    expect(counts, `primary buttons per tab: ${JSON.stringify(shown)}`).toEqual({[APP_TAB.hosting]: 1, [APP_TAB.licence]: 1, [APP_TAB.relationships]: 1});
  });
});

describe('[71] adversarial: the hero states', () => {
  it('ADV71-U2 notices could not be loaded: the hero does not also say "Nothing open" or count zero critical', async () => {
    const text = textOf(await render({notices: null}));
    expect(text).toContain('Notices could not be loaded');
    // Found: "Notices could not be loaded  Nothing open. Snoozed and handled notices are in the Notices inbox.  Critical 0 High 0 Medium 0 Low and info 0".
    expect(text, 'nothing is known about the notices, so the hero cannot say none are open').not.toContain('Nothing open');
    expect(text, 'a breakdown of zeros is a claim the page cannot make').not.toMatch(/Critical 0|High 0|Medium 0|Low and info 0/);
  });

  it('ADV71-U3 archived application: the hero does not point to the Notices inbox, which hides archived apps (ADV-E13)', async () => {
    const archived = app({archivedAt: '2026-11-20T10:00:00.000Z'});
    const text = textOf(await render({app: archived, notices: []}));
    expect(text).toContain('Its notices closed when it was archived');
    expect(text, 'the inbox hides archived apps, so do not point there').not.toContain('are in the Notices inbox');
  });

  it('ADV71-U4 an Unrated notice is not coloured as Low in the breakdown (its own badge is grey; brand.md: Unknown is grey)', async () => {
    const html = await render({notices: [notice(NOTICE_SEVERITY.unknown)]});
    expect(badgeVariant(html, 'Unrated'), 'the row badge of the same notice').toBe('gray');
    // Found: "Low and info 1" takes Low's blue, so an unrated notice (ranked above Low by SEVERITY_RANK) reads as a low one.
    expect(badgeVariant(html, 'Low and info 1')).not.toBe('blue');
  });
});

describe('[71] adversarial: the score card (AC2, spec §8)', () => {
  it('ADV71-U6 spec §8 "stale source checks must be visible": a stale reading still shows on the Licences tab, as the old hero showed it on every tab', async () => {
    const stale = app({
      health: health({score: 100, status: HEALTH_STATUS.stale, staleSince: '2026-10-01T05:00:00.000Z', hasFailedCheck: true, coverage: {checked: 2, total: 2}, dimensions: {dependencies: {status: HEALTH_STATUS.ok, deductions: []}, hosting: {status: HEALTH_STATUS.stale, deductions: []}, licence: null, pricing: null}}),
    });
    const text = textOf(await render({app: stale, notices: [], tab: APP_TAB.licence}));
    // Found: the hero reads "0 open notices Nothing open. … Coverage: 2 of 2 monitorable items have a reading", and nothing on the tab says the reading is stale.
    expect(text, 'the page must not read as safe while its last check failed').toMatch(/stale since/i);
  });

  it('ADV71-U5 spec §8 "use coverage beside score": the Health score card shows the coverage next to the score, as the old hero did', async () => {
    const text = textOf(await render({notices: [notice(NOTICE_SEVERITY.high)]}));
    expect(text, 'the coverage is on the page (in the hero)').toContain('Coverage: 1 of 4 monitorable items have a reading');
    // Found: the card says "72 / 100 Needs attention … Based on dependencies and hosting (2 of 2 checks)"; the 1-of-4 coverage is in another card.
    expect(scoreCard(text)).toContain('72 / 100');
    expect(scoreCard(text)).toContain('Coverage: 1 of 4');
  });

  it('ADV71-U7 a notice deadline passed with no decision is named in the hero even with its notice handled (decided in [71], as for the Overview in [68])', async () => {
    const overdue = app({contract: {isOverdue: true, isDeadlinePassed: true, decision: null} as AppDetail['contract']});
    const text = textOf(await render({app: overdue, notices: []}));
    expect(text).toContain('Notice deadline passed with no decision');
  });
});
