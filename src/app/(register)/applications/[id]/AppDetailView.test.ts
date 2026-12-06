/**
 * [77] The application page's states, rendering the real AppDetailView to static markup: one primary action in every
 * state, every state in words, and what each control offers. Fictional data only.
 */
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe, expect, it, vi} from 'vitest';
import {
  ADVISORY_SEVERITY,
  APP_KIND,
  APP_TAB,
  HEALTH_STATUS,
  MATCH_CONFIDENCE,
  MATCH_STATUS,
  NOTICE_CATEGORY,
  NOTICE_ORIGIN,
  NOTICE_SEVERITY,
  NOTICE_SOURCE,
  REPOSITORY_FIX,
  SCORING_VERSION,
  type AppTab,
  type MatchStatus,
  type NoticeCategory,
  type NoticeSeverity,
} from '@/lib/constants';
import type {AppDetail, Notice} from '@/lib/ui/api-client';

vi.mock('next/navigation', () => ({
  useRouter: () => ({push: vi.fn(), replace: vi.fn(), refresh: vi.fn()}),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => '/applications/harbour-id',
  redirect: vi.fn(),
  unstable_rethrow: vi.fn(),
}));
vi.mock('@/app/(register)/actions', () => ({archiveAppAction: vi.fn(), unarchiveAppAction: vi.fn()}));

const TODAY = '2026-11-30';
const NOW = '2026-11-30T12:00:00.000Z';
const CHECKED = '2026-11-30T11:56:00.000Z';
const APP_ID = 'harbour-id';

const dependency = (name: string, extra: Partial<AppDetail['dependencies'][number]> = {}) => ({
  id: `d-${name}`,
  appId: APP_ID,
  name,
  currentVersion: '1.0.0',
  latestVersion: '1.0.0',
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
  ...extra,
});

/** An in-house app with two packages (xlsx has a critical advisory), one hosting row, checked 4 min ago. */
const app = (extra: Partial<AppDetail> = {}): AppDetail =>
  ({
    id: APP_ID,
    name: 'Harbour Bookings',
    kind: APP_KIND.inHouse,
    category: 'Bookings',
    vendor: null,
    description: null,
    owner: {id: 'p1', name: 'Avery Fictional'},
    backupOwner: {id: 'p2', name: 'Blake Fictional'},
    criticality: 'high',
    environments: ['production', 'staging'],
    runtimeLocation: null,
    repositoryUrl: 'https://git.example.test/acme/harbour-bookings',
    whatBreaksIfStopped: 'Customers cannot book berths.',
    dataAndKeys: 'Customer names and booking payments',
    renewalDate: null,
    noticeDeadline: null,
    archivedAt: null,
    contract: null,
    contractHistory: [],
    contractDecisions: [],
    indirectPackages: {readAt: null, count: 0, atRisk: 0, notChecked: 0, failed: 0, withAdvisories: []},
    alerts: [],
    dependencies: [
      dependency('xlsx', {currentVersion: '0.20.3', latestVersion: '0.18.5', status: HEALTH_STATUS.critical, advisories: [{id: 'GHSA-4r6h', aliases: [], severity: ADVISORY_SEVERITY.critical, summary: 'Prototype pollution', url: 'https://osv.dev/vulnerability/GHSA-4r6h'}]}),
      dependency('react'),
    ],
    hosting: [{id: 'h1', appId: APP_ID, provider: 'Vercel', service: 'Hosting', region: null, version: null, runtime: null, runtimeVersion: null, endOfSupportOn: null, endOfSupportSource: null, isVersionInexact: false, incidents: [], healthCheckedAt: CHECKED, healthError: null, lastGoodCheckAt: CHECKED, isMonitored: true, status: HEALTH_STATUS.ok, createdAt: CHECKED, updatedAt: CHECKED}],
    health: {
      score: 48,
      status: HEALTH_STATUS.critical,
      dimensions: {dependencies: {status: HEALTH_STATUS.critical, deductions: [{dimension: 'dependencies', label: 'xlsx: critical advisory', detail: 'GHSA-4r6h', points: 40}]}, hosting: {status: HEALTH_STATUS.ok, deductions: []}, licence: null, pricing: null},
      staleSince: null,
      hasFailedCheck: false,
      scoringVersion: SCORING_VERSION.v2,
      coverage: {checked: 8, total: 8},
    },
    createdAt: CHECKED,
    updatedAt: CHECKED,
    ...extra,
  }) as unknown as AppDetail;

let sequence = 0;
const notice = (severity: NoticeSeverity, category: NoticeCategory = NOTICE_CATEGORY.security, status: MatchStatus = MATCH_STATUS.new, dueOn: string | null = null): Notice => {
  sequence += 1;
  return {
    id: `n${sequence}`,
    category,
    severity,
    title: `Fictional notice ${sequence}`,
    summary: '',
    source: NOTICE_SOURCE.osv,
    sourceName: 'OSV',
    sourceUrl: null,
    externalId: `GHSA-${sequence}`,
    origin: NOTICE_ORIGIN.external,
    publishedAt: null,
    dueOn,
    firstSeenAt: CHECKED,
    lastSeenAt: CHECKED,
    resolvedUpstreamAt: null,
    generatedSummary: null,
    matches: [
      {
        id: `m${sequence}`,
        app: {id: APP_ID, name: 'Harbour Bookings'},
        component: category === NOTICE_CATEGORY.deadline ? 'contract' : 'xlsx',
        version: '0.20.3',
        region: null,
        matchReason: 'Harbour Bookings uses xlsx 0.20.3, which the advisory names.',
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
  const {AppDetailView} = await import('./AppDetailView');
  const html = renderToStaticMarkup(
    createElement(AppDetailView, {
      app: props.app ?? app(),
      notices: props.notices,
      activity: [],
      initialTab: props.tab ?? APP_TAB.dependencies,
      keys: {archive: 'a', unarchive: 'u', addDependency: 'd', importDependencies: 'i', addHosting: 'h', addRelationship: 'r', saveContract: 's', recordDecision: 'c', dependencies: {}, hosting: {}},
      catalog: {providers: [], runtimes: []},
      today: TODAY,
      now: NOW,
      repository: null,
      credentials: [],
      scoreHistory: [],
      relationships: {dependsOn: [], usedBy: []},
      otherApps: [],
    } as never),
  );
  // A closed dialog is not shown (each "Copy fix instructions" renders its copy-by-hand fallback in place).
  return html.replace(/<dialog[^>]*data-astryx-layer-root[^>]*>[\s\S]*?<\/dialog>/g, '');
}

const textOf = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
/** The page's pressable elements filled in the primary style, by their text. */
const primaries = (html: string) => (html.match(/<(a|button)[^>]*data-variant="primary"[^>]*data-astryx-pressable[^>]*>[\s\S]*?<\/(a|button)>/g) ?? []).map((button) => textOf(button).trim());
/** Accessible names of the page's buttons named by aria-label (icon-only buttons and the menu). */
const labels = (html: string) => [...html.matchAll(/aria-label="([^"]+)"/g)].map((match) => match[1]);

describe('[77] one primary action in every state', () => {
  it('on the Dependencies and Activity tabs the hero\'s first "Review notice" is the only primary', async () => {
    for (const tab of [APP_TAB.dependencies, APP_TAB.activity]) {
      expect(primaries(await render({notices: [notice(NOTICE_SEVERITY.critical), notice(NOTICE_SEVERITY.medium)], tab})), tab).toEqual(['Review notice']);
    }
  });

  it('with nothing open there is no primary button: there is nothing to act on (screens.md)', async () => {
    expect(primaries(await render({notices: []}))).toEqual([]);
  });
});

describe('[77][119] the hero and its open notices', () => {
  it('leads with the count, what to fix first, and how much is checked and when', async () => {
    const text = textOf(await render({notices: [notice(NOTICE_SEVERITY.critical), notice(NOTICE_SEVERITY.medium)]}));
    expect(text).toContain('1 critical of 2 open notices');
    expect(text).toContain('Fix xlsx first');
    expect(text).toContain('8 of 8 items checked · checked 4 min ago');
    expect(text).toContain('In-house · Bookings · owner Avery Fictional · checked 4 min ago');
    expect(text).toContain('Open notices 2');
  });

  it('[150] AC5: an advisory says where its version runs and whether the repository already has the fix', async () => {
    const advisory = notice(NOTICE_SEVERITY.critical);
    advisory.matches[0].whereItRuns = {
      deploy: {environment: 'production', branch: 'release', commit: '859c8970aa1b2c3d4e5f60718293a4b5c6d7e8f9', deployedAt: CHECKED},
      repository: {branch: 'develop', readAt: CHECKED, versions: ['0.20.4'], fix: REPOSITORY_FIX.fixed},
    };
    expect(textOf(await render({notices: [advisory]}))).toContain('In production (release branch, commit 859c897), deployed 4 min ago. develop already has xlsx 0.20.4: release develop to production to clear this.');
  });

  it('offers fix instructions for all and for each notice a code change fixes, named by what they copy (#119)', async () => {
    const [advisory, outage] = [notice(NOTICE_SEVERITY.critical), notice(NOTICE_SEVERITY.medium, NOTICE_CATEGORY.outage)];
    const names = labels(await render({notices: [advisory, outage]}));
    expect(names).toContain(`Copy fix instructions for ${advisory.title}`);
    expect(names, 'an outage is not fixed in code').not.toContain(`Copy fix instructions for ${outage.title}`);
    expect(names).toContain('Copy fix instructions for xlsx');
    expect(textOf(await render({notices: [notice(NOTICE_SEVERITY.medium, NOTICE_CATEGORY.outage)]}))).not.toContain('Copy fix instructions for all');
  });

  it('a deadline shows when it is due in place of a severity pill, and "Record decision" opens the Licences tab', async () => {
    const html = await render({notices: [notice(NOTICE_SEVERITY.high, NOTICE_CATEGORY.deadline, MATCH_STATUS.new, '2026-11-20'), notice(NOTICE_SEVERITY.low, NOTICE_CATEGORY.deadline, MATCH_STATUS.new, '2026-12-06')]});
    expect(html).toMatch(/data-variant="error" title="Passed"/);
    expect(html).toMatch(/data-variant="warning" title="Due in 6 days"/);
    expect(html).toMatch(/<a[^>]*href="\/applications\/harbour-id\?tab=licence"[^>]*>[\s\S]*?Record decision/);
    expect(textOf(html)).not.toContain('Review notice');
  });

  it('snoozed and handled notices stay out of the count, the queue and the copied instructions', async () => {
    const text = textOf(await render({notices: [notice(NOTICE_SEVERITY.critical, NOTICE_CATEGORY.security, MATCH_STATUS.snoozed), notice(NOTICE_SEVERITY.high, NOTICE_CATEGORY.security, MATCH_STATUS.handled)]}));
    expect(text).toContain('0 open notices');
    expect(text).toContain('No open notices');
    expect(text).not.toContain('Copy fix instructions');
  });

  it('notices that could not be loaded: says so, with no count and nothing to copy', async () => {
    const text = textOf(await render({notices: null}));
    expect(text).toContain('Notices could not be loaded');
    expect(text, 'no count beside the heading').not.toMatch(/Open notices \d/);
    expect(text).not.toContain('Copy fix instructions for all');
  });
});

describe('[77][119] identity, Business context and the score', () => {
  it('Edit details and Archive (in "More actions") show only for an active app; an archived one offers Unarchive', async () => {
    const active = await render({notices: []});
    expect(textOf(active)).toContain('Edit details');
    expect(labels(active)).toContain('More actions');
    expect(textOf(active)).not.toContain('All applications');
    const archived = await render({app: app({archivedAt: '2026-11-20T10:00:00.000Z'}), notices: []});
    expect(textOf(archived)).not.toContain('Edit details');
    expect(labels(archived)).not.toContain('More actions');
    expect(textOf(archived)).toContain('Unarchive');
  });

  it('Business context shows label-above-value pairs, with "None: built in-house" as the contract of an in-house app', async () => {
    const text = textOf(await render({notices: []}));
    for (const pair of ['Owner Avery Fictional', 'Backup owner Blake Fictional', 'Criticality High', 'Environments Production, staging', 'Runs on Vercel Hosting', 'Code git.example.test/acme/harbour-bookings', 'Contract None: built in-house']) {
      expect(text).toContain(pair);
    }
  });

  it('the score card: "48 / 100", its word, what lowers it, and "How the score works" closed until asked', async () => {
    const html = await render({notices: []});
    expect(textOf(html)).toContain('48 / 100');
    expect(textOf(html)).toContain('Contributing findings xlsx: critical advisory −40');
    expect(html).toMatch(/aria-expanded="false"[^>]*>[\s\S]{0,200}How the score works/);
    expect(textOf(html)).not.toContain('Starting score');
  });

  it('an app with nothing recorded says so in words: no score, nothing checked, the setup checklist and no packages', async () => {
    const empty = app({dependencies: [], hosting: [], repositoryUrl: null, health: {...app().health, score: null, status: HEALTH_STATUS.na, dimensions: {dependencies: null, hosting: null, licence: null, pricing: null}, coverage: {checked: 0, total: 0}} as unknown as AppDetail['health']});
    const text = textOf(await render({app: empty, notices: []}));
    expect(text).toContain('Insufficient data');
    expect(text).toContain('Nothing recorded can be checked yet');
    expect(text).toContain('Set up monitoring');
    expect(text).toContain('No packages recorded yet');
    expect(text).not.toContain('How the score works');
  });
});

describe('[77] the tabs', () => {
  it('Dependencies first with its at-risk count, Hosting with its count, and no Overview tab', async () => {
    const html = await render({notices: []});
    // Each tab draws its label twice (once hidden, to hold the width of the bold selected label).
    const tabs = (html.match(/role="tab"[\s\S]*?<\/button>/g) ?? []).map((tab) => textOf(`<${tab}`).trim());
    expect(tabs).toEqual(['Dependencies · 1 at risk Dependencies · 1 at risk', 'Hosting · 1 Hosting · 1', 'Licences Licences', 'Relationships Relationships', 'People with access People with access', 'Deploys Deploys', 'Activity Activity']);
  });
});

describe('[130] the Indirect section of the Dependencies tab', () => {
  const advisory = (id: string, severity: AppDetail['dependencies'][number]['advisories'][number]['severity'], fixedVersion: string | null) => ({id, aliases: [], severity, summary: `Advisory ${id}`, url: `https://osv.dev/vulnerability/${id}`, fixedVersion});
  const indirect = (name: string, version: string, via: string[], advisories: ReturnType<typeof advisory>[], viaCount = via.length) => ({
    id: `i-${name}`,
    name,
    version,
    via,
    viaCount,
    advisories,
    checkedAt: CHECKED,
    checkError: null,
    isAtRisk: advisories.some((found) => found.severity === ADVISORY_SEVERITY.critical || found.severity === ADVISORY_SEVERITY.high),
  });
  const withIndirect = app({
    indirectPackages: {
      readAt: '2026-11-28T12:00:00.000Z',
      count: 312,
      atRisk: 1,
      notChecked: 0,
      failed: 0,
      withAdvisories: [
        indirect('body-parser', '1.20.3', ['express', 'next'], [advisory('GHSA-bdyp-2222-bbbb', ADVISORY_SEVERITY.high, '1.20.4')], 4),
        indirect('ms', '2.0.0', ['express'], [advisory('GHSA-msms-3333-cccc', ADVISORY_SEVERITY.medium, null)]),
      ],
    },
  });

  it('AC6: the header gives the count read; packages at risk come first with version, advisories and "via"; the rest are behind "Show all N indirect packages"; the tab counts the indirect one at risk', async () => {
    const html = await render({app: withIndirect, notices: []});
    const text = textOf(html);
    expect(text).toContain('Indirect packages 312 indirect packages read from the lockfile · read 2 days ago · 1 at risk');
    expect(text).toMatch(/body-parser via express, next and 2 more 1\.20\.3 High fixed in 1\.20\.4[\s\S]*ms via express 2\.0\.0 Medium no fixed version listed/);
    expect(text).toContain('Show all 312 indirect packages');
    const tabs = (html.match(/role="tab"[\s\S]*?<\/button>/g) ?? []).map((tab) => textOf(`<${tab}`).trim());
    expect(tabs[0], 'xlsx (direct) and body-parser (indirect, High)').toBe('Dependencies · 2 at risk Dependencies · 2 at risk');
  });

  it('AC12: with no lockfile read (a package.json, or a v1 lockfile refused), the section shows the gap, never "none"', async () => {
    const text = textOf(await render({notices: []}));
    expect(text).toContain('Indirect packages Indirect packages need a lockfile: package-lock.json (npm 7 or later), pnpm-lock.yaml or yarn.lock');
    expect(text).not.toContain('Show all 0');
  });
});
