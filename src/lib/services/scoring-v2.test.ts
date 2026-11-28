import {describe, expect, it} from 'vitest';
import {
  ADVISORY_SEVERITY,
  APP_CRITICALITY,
  APP_ENVIRONMENT,
  DEPENDENCY_CHECK_ERROR,
  HEALTH_STATUS,
  INCIDENT_IMPACT,
  INCIDENT_SCOPE,
  SCORING_VERSION,
} from '@/lib/constants';
import type {DependencyFacts} from './dependency-health';
import {appHealth, type HealthFacts} from './health';
import type {HostingFacts} from './hosting-health';

/** [32] Scoring v2: each rule of docs/product/scoring.md, and spec §8 checks 20–23 by name. */

const TODAY = '2026-11-28';
const CHECKED = new Date('2026-11-27T06:00:00Z');

function dependency(name: string, overrides: Partial<DependencyFacts> = {}): DependencyFacts {
  return {name, currentVersion: '2.4.1', latestVersion: '2.4.1', vulnerabilities: [], advisories: [], isDev: false, checkedAt: CHECKED, checkError: null, ...overrides};
}

const critical = (id: string) => ({id, aliases: [], severity: ADVISORY_SEVERITY.critical, summary: `Flaw ${id}`, url: `https://osv.dev/vulnerability/${id}`});

function hosting(overrides: Partial<HostingFacts> = {}): HostingFacts {
  return {
    provider: 'Azure',
    service: 'App Service',
    version: null,
    runtime: null,
    runtimeVersion: null,
    endOfSupportOn: null,
    isVersionInexact: false,
    incidents: [],
    healthError: null,
    lastGoodCheckAt: CHECKED,
    ...overrides,
  };
}

const facts = (patch: Partial<HealthFacts> = {}): HealthFacts => ({dependencies: [], hosting: [], today: TODAY, ...patch});
const v2 = (patch: Partial<HealthFacts>) => appHealth(facts(patch), SCORING_VERSION.v2);

describe('scoring v2', () => {
  it('check 20: the same inputs and scoring version always give the same score, run after run', () => {
    const input = facts({
      dependencies: [dependency('ledger', {advisories: [critical('GHSA-1')]}), dependency('tally', {currentVersion: '1.0.0', latestVersion: '3.0.0'})],
      hosting: [hosting({endOfSupportOn: '2026-12-20'})],
      app: {criticality: APP_CRITICALITY.high, environments: [APP_ENVIRONMENT.production]},
    });
    const runs = Array.from({length: 5}, () => appHealth(input, SCORING_VERSION.v2));
    expect(new Set(runs.map((run) => JSON.stringify(run))).size).toBe(1);
    // High criticality ×1.25: critical advisory 10→13, a major version behind 3→4, end of support in 22 days 12×1.5→23.
    expect(runs[0]).toMatchObject({score: 60, scoringVersion: SCORING_VERSION.v2});
    expect(appHealth(input, SCORING_VERSION.v1)).toMatchObject({score: 75, scoringVersion: SCORING_VERSION.v1});
  });

  it('check 21: a dependency the app does not have cannot affect its score', () => {
    const vulnerable = dependency('ledger', {advisories: [critical('GHSA-1')]});
    const withIt = v2({dependencies: [dependency('tally'), vulnerable]});
    const without = v2({dependencies: [dependency('tally')]});
    expect(without.score).toBe(100);
    expect(withIt.score).toBe(90);
  });

  it('check 22: an incident the feed does not tie to the app\'s service or region is low confidence and never lowers the v2 score (generic news, §8)', () => {
    const providerWide = {title: 'Network issues in some regions', impact: INCIDENT_IMPACT.major, scope: INCIDENT_SCOPE.provider, url: null, startedAt: null};
    const onService = {...providerWide, title: 'App Service outage', scope: INCIDENT_SCOPE.service};
    expect(v2({hosting: [hosting({incidents: [providerWide]})]})).toMatchObject({score: 100, status: HEALTH_STATUS.ok});
    expect(v2({hosting: [hosting({incidents: [onService]})]}).score).toBe(92);
    // v1, the default, still takes its fixed 3 points for the provider-wide notice.
    expect(appHealth(facts({hosting: [hosting({incidents: [providerWide]})]}), SCORING_VERSION.v1).score).toBe(97);
  });

  it('check 23: a source outage gives a stale state under v2 too, never a green one', () => {
    const outage = v2({dependencies: [dependency('ledger', {checkError: DEPENDENCY_CHECK_ERROR.unavailable})]});
    expect(outage).toMatchObject({score: 100, status: HEALTH_STATUS.stale});
    expect(outage.staleSince).toBe(CHECKED.toISOString());
  });

  it('business criticality and production exposure weigh each finding; unknown counts in full, never as safer', () => {
    const flaw = [dependency('ledger', {advisories: [critical('GHSA-1')]})];
    expect(v2({dependencies: flaw, app: {criticality: APP_CRITICALITY.critical, environments: [APP_ENVIRONMENT.production]}}).score).toBe(85);
    expect(v2({dependencies: flaw, app: {criticality: APP_CRITICALITY.low, environments: [APP_ENVIRONMENT.production]}}).score).toBe(92);
    expect(v2({dependencies: flaw, app: {criticality: APP_CRITICALITY.medium, environments: [APP_ENVIRONMENT.staging]}}).score).toBe(95);
    expect(v2({dependencies: flaw, app: {criticality: null, environments: []}}).score).toBe(90);
  });

  it('an end of support still ahead counts more the closer it is; one already past counts in full; a date matched to several releases is medium confidence', () => {
    const soon = (endOfSupportOn: string, isVersionInexact = false) => v2({hosting: [hosting({endOfSupportOn, isVersionInexact})]}).score;
    expect(soon('2026-12-20')).toBe(100 - 18);
    expect(soon('2027-01-20')).toBe(100 - 12);
    expect(soon('2027-02-20')).toBe(100 - 6);
    expect(soon('2026-11-01')).toBe(100 - 25);
    expect(soon('2026-11-01', true)).toBe(100 - 19);
  });

  it('each deduction names the factors that changed its points (worked example)', () => {
    const health = v2({
      dependencies: [dependency('ledger', {advisories: [critical('GHSA-1')]})],
      app: {criticality: APP_CRITICALITY.critical, environments: [APP_ENVIRONMENT.staging]},
    });
    expect(health.dimensions.dependencies?.deductions).toEqual([
      {
        dimension: 'dependencies',
        label: 'Critical advisory in ledger 2.4.1',
        detail: 'GHSA-1 · Flaw GHSA-1 · Base 10 × critical criticality 1.5 × not in production 0.5 = 8',
        points: 8,
      },
    ]);
  });

  it('coverage is shown beside the score; under v2, below half of the monitorable items checked the app shows Insufficient data (no score), and v1 is unchanged', () => {
    const unchecked = (name: string) => dependency(name, {checkedAt: null});
    const thin = facts({dependencies: [dependency('a'), unchecked('b'), unchecked('c')]});
    expect(appHealth(thin, SCORING_VERSION.v2)).toMatchObject({score: null, status: HEALTH_STATUS.na, coverage: {checked: 1, total: 3}});
    expect(appHealth(thin, SCORING_VERSION.v1)).toMatchObject({score: 100, coverage: {checked: 1, total: 3}});
    expect(v2({dependencies: [dependency('a'), unchecked('b')]})).toMatchObject({score: 100, coverage: {checked: 1, total: 2}});
    // A hosting row nothing can check, or a name that is not an npm package, is not counted either way.
    expect(v2({hosting: [hosting({provider: 'Server room', lastGoodCheckAt: null})], dependencies: [dependency('Windows Server')]}).coverage).toEqual({checked: 0, total: 0});
  });
});
