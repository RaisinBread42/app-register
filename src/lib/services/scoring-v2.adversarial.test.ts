import {describe, expect, it} from 'vitest';
import {
  ADVISORY_SEVERITY,
  APP_CRITICALITY,
  APP_ENVIRONMENT,
  APP_HEALTH_FILTER,
  DEPENDENCY_CHECK_ERROR,
  HEALTH_STATUS,
  INCIDENT_IMPACT,
  INCIDENT_SCOPE,
  SCORING_VERSION,
  type AppCriticality,
  type AppEnvironment,
} from '@/lib/constants';
import type {App, Health} from '@/lib/ui/api-client';
import {matchesHealth} from '@/lib/ui/catalog';
import {portfolioHealth} from '@/lib/ui/governance';
import {healthWord} from '@/lib/ui/register-view';
import type {DependencyFacts} from './dependency-health';
import {appHealth, type AppHealth, type HealthFacts} from './health';
import type {HostingFacts} from './hosting-health';

/**
 * Adversarial tests for [32] Health score v2, kept as regression tests after the fixes. Each `it` names
 * the finding it held the change to. (The reviewer also proved v1 equal to the parent commit on 3000
 * random fact sets; that one-off differential is not kept.)
 */

const TODAY = '2026-11-28';
const CHECKED = new Date('2026-11-27T06:00:00Z');

function dependency(name: string, overrides: Partial<DependencyFacts> = {}): DependencyFacts {
  return {name, currentVersion: '2.4.1', latestVersion: '2.4.1', vulnerabilities: [], advisories: [], isDev: false, checkedAt: CHECKED, checkError: null, ...overrides};
}
const unchecked = (name: string) => dependency(name, {checkedAt: null});
const advisory = (id: string, severity: (typeof ADVISORY_SEVERITY)[keyof typeof ADVISORY_SEVERITY] = ADVISORY_SEVERITY.critical) => ({
  id,
  aliases: [],
  severity,
  summary: `Flaw ${id}`,
  url: `https://osv.dev/vulnerability/${id}`,
});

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

const ctx = (criticality: AppCriticality | null, environments: AppEnvironment[]) => ({criticality, environments});
const facts = (patch: Partial<HealthFacts> = {}): HealthFacts => ({dependencies: [], hosting: [], today: TODAY, ...patch});
const v2 = (patch: Partial<HealthFacts>) => appHealth(facts(patch), SCORING_VERSION.v2);
const v1 = (patch: Partial<HealthFacts>) => appHealth(facts(patch), SCORING_VERSION.v1);
const asApp = (health: AppHealth, name = 'App'): App => ({id: name, name, health: health as unknown as Health}) as unknown as App;

describe('[32] adversarial: coverage', () => {
  it('F1 private / not-on-npm packages the registry answered "not found" for count as unchecked forever, so v2 shows Insufficient data for an app whose every checkable item is checked', () => {
    const health = v2({
      dependencies: [
        dependency('express'),
        dependency('@acme/ui-kit', {checkedAt: null, checkError: DEPENDENCY_CHECK_ERROR.notFound, latestVersion: null}),
        dependency('@acme/auth', {checkedAt: null, checkError: DEPENDENCY_CHECK_ERROR.notFound, latestVersion: null}),
      ],
      app: ctx(APP_CRITICALITY.medium, [APP_ENVIRONMENT.production]),
    });
    // v1 gives 100. No source can ever check @acme/*, so the user has no way out of "Insufficient data".
    expect(v1({dependencies: [dependency('express'), dependency('@acme/ui-kit', {checkedAt: null, checkError: DEPENDENCY_CHECK_ERROR.notFound})]}).score).toBe(100);
    expect(health.coverage).toEqual({checked: 1, total: 1});
    expect(health.score).toBe(100);
  });

  it('F2 a known critical finding is hidden behind "Insufficient data": past end-of-support hosting + 3 not-yet-checked deps → v2 status na, out of the Critical filter and the Governance critical figure', () => {
    const input = {
      hosting: [hosting({provider: 'Server room', service: 'Windows Server', version: '2012', endOfSupportOn: '2023-10-10'})],
      dependencies: [unchecked('express'), unchecked('lodash'), unchecked('react')],
      app: ctx(APP_CRITICALITY.high, [APP_ENVIRONMENT.production]),
    };
    expect(v1(input)).toMatchObject({score: 75, status: HEALTH_STATUS.critical});
    const health = v2(input);
    // The hosting dimension itself says critical, yet the app says "unknown".
    expect(health.dimensions.hosting?.status).toBe(HEALTH_STATUS.critical);
    const app = asApp(health);
    expect({
      status: health.status,
      inCriticalFilter: matchesHealth(app, APP_HEALTH_FILTER.critical),
      inAttentionFilter: matchesHealth(app, APP_HEALTH_FILTER.attention),
      governanceCritical: portfolioHealth([app]).figures[APP_HEALTH_FILTER.critical].count,
    }).toEqual({status: HEALTH_STATUS.critical, inCriticalFilter: true, inAttentionFilter: true, governanceCritical: 1});
  });

  it('F2b same with a critical advisory on 1 of 3 dependencies checked', () => {
    const health = v2({dependencies: [dependency('ledger', {advisories: [advisory('GHSA-1')]}), unchecked('b'), unchecked('c')]});
    expect(v1({dependencies: [dependency('ledger', {advisories: [advisory('GHSA-1')]}), unchecked('b'), unchecked('c')]}).score).toBe(90);
    // A critical advisory is known, yet v2 answers "unknown": no score, status na.
    expect({score: health.score, status: health.status}).toEqual({score: 90, status: HEALTH_STATUS.attention});
  });

  it('F3 unknown never counts as healthy: every dependency is a range (advisories cannot be checked) on a low-criticality staging app', () => {
    const ranges = Array.from({length: 12}, (_, index) =>
      dependency(`pkg-${index}`, {currentVersion: '^4.17.0', latestVersion: '4.17.0', checkError: DEPENDENCY_CHECK_ERROR.invalidVersion}),
    );
    const input = {dependencies: ranges, app: ctx(APP_CRITICALITY.low, [APP_ENVIRONMENT.staging])};
    expect(v1(input)).toMatchObject({score: 88, status: HEALTH_STATUS.attention});
    const health = v2(input);
    // A range is never covered (its advisories cannot be checked), and a finding that counts costs at least 1 point.
    expect(health.coverage).toEqual({checked: 0, total: 12});
    expect(health.dimensions.dependencies?.deductions.map((deduction) => deduction.points)).toEqual(Array(12).fill(1));
    expect({score: health.score, status: health.status, word: healthWord(health as unknown as Health)}).toEqual({score: 88, status: HEALTH_STATUS.attention, word: 'Needs attention'});
  });
});

describe('[32] adversarial: factors', () => {
  it('F4 order dependence: the same incident on two rows (provider-wide on one, on the service of the other) counts 0 or 3 under v2 depending on row order', () => {
    const incident = {title: 'Degraded performance', impact: INCIDENT_IMPACT.minor, url: 'https://status.example.test/1', startedAt: null};
    const database = hosting({service: 'Database for PostgreSQL', incidents: [{...incident, scope: INCIDENT_SCOPE.provider}]});
    const appService = hosting({service: 'App Service', incidents: [{...incident, scope: INCIDENT_SCOPE.service}]});
    const scores = {
      databaseFirst: v2({hosting: [database, appService]}).score,
      appServiceFirst: v2({hosting: [appService, database]}).score,
    };
    // The incident IS on the app's App Service row, so it must count (3) whichever row is listed first.
    expect(scores).toEqual({databaseFirst: 97, appServiceFirst: 97});
  });

  it('F5 an "other" environment (unknown) is treated as not-production and halves every finding; unknown should count in full', () => {
    const flaw = [dependency('ledger', {advisories: [advisory('GHSA-1')]})];
    expect(v2({dependencies: flaw, app: ctx(null, [])}).score).toBe(90);
    expect(v2({dependencies: flaw, app: ctx(null, [APP_ENVIRONMENT.other])}).score).toBe(90);
  });

  it('F6 under v1, the catalog word for an app with monitorable items not checked yet changed from "Not monitored" (parent) to "Insufficient data", while the filter it sits in is still labelled "Not monitored"', () => {
    const health = v1({dependencies: [unchecked('express')]}) as unknown as Health;
    expect(matchesHealth(asApp(health as unknown as AppHealth), APP_HEALTH_FILTER.notMonitored)).toBe(true);
    expect(healthWord(health)).toBe('Not monitored');
  });
});
