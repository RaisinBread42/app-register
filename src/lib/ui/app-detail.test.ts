import {describe, expect, it} from 'vitest';
import {
  ADVISORY_SEVERITY,
  APP_ENVIRONMENT,
  APP_KIND,
  DEPENDENCY_CHECK_ERROR,
  HEALTH_STATUS,
  MATCH_STATUS,
  NOTICE_CATEGORY,
  NOTICE_SEVERITY,
  PACKAGE_STATE,
  type MatchStatus,
  type NoticeCategory,
} from '@/lib/constants';
import type {AppDetail, Dependency, NotAffected, PackageFile, Repository} from './api-client';
import {dependencyStatus} from '@/lib/services/dependency-health';
import {LOCAL_PACKAGE_NOTE} from './copy';
import {statusNote} from './register-view';
import {
  attentionMeta,
  checkedAgo,
  checkedCoverageLine,
  contractLine,
  deductionTone,
  environmentsLine,
  firstToFix,
  isPackageAtRisk,
  notAffectedNotes,
  packageFixRows,
  packageState,
  packageFileWarnings,
  packagesLine,
  reasonLength,
  repositoryLabel,
  riskiestPackagesFirst,
  runsOn,
} from './app-detail';
import type {InboxRow} from './notice-inbox';

/** [77] The application page as the approved mockup shows it. Fictional data only. */

const NOW = new Date('2026-11-30T12:00:00Z');
const FOUR_MIN_AGO = '2026-11-30T11:56:00Z';
const TWO_DAYS_AGO = '2026-11-28T09:00:00Z';

const dependency = (name: string, extra: Partial<Dependency> = {}): Dependency =>
  ({name, currentVersion: '1.0.0', latestVersion: '1.0.0', vulnerabilities: [], advisories: [], checkedAt: FOUR_MIN_AGO, checkError: null, status: HEALTH_STATUS.ok, ...extra}) as Dependency;
const advisory = (id: string, severity: Dependency['advisories'][number]['severity']) => ({id, aliases: [], severity, summary: id, url: `https://osv.dev/vulnerability/${id}`});

const row = (component: string, category: NoticeCategory = NOTICE_CATEGORY.security, status: MatchStatus = MATCH_STATUS.new): InboxRow =>
  ({
    notice: {category, severity: NOTICE_SEVERITY.critical, title: `Prototype pollution in ${component}`, externalId: 'GHSA-4r6h-8v6p-xvw6', sourceName: 'OSV'},
    match: {component, status, firstSeenAt: '2026-11-30T11:40:00Z'},
  }) as InboxRow;

describe('[77] the hero says what to fix first and how fresh it is', () => {
  it('names the package to fix first when a code change fixes the top notice, otherwise the notice itself', () => {
    expect(firstToFix(row('xlsx'))).toBe('Fix xlsx first');
    expect(firstToFix(row('Node.js 18', NOTICE_CATEGORY.lifecycle))).toBe('Fix Node.js 18 first');
    expect(firstToFix(row('contract', NOTICE_CATEGORY.deadline))).toBe('Prototype pollution in contract');
  });

  it('says when the stalest source last answered, so an old reading is never hidden behind a fresh one (spec §8)', () => {
    const app = {dependencies: [dependency('xlsx')], hosting: [{lastGoodCheckAt: TWO_DAYS_AGO}]} as unknown as AppDetail;
    expect(checkedAgo(app, NOW)).toBe('checked 2 days ago');
    expect(checkedAgo({...app, hosting: []} as AppDetail, NOW)).toBe('checked 4 min ago');
    expect(checkedAgo({dependencies: [], hosting: []} as unknown as AppDetail, NOW)).toBe('not checked yet');
    // A source that never answered is named, not dropped.
    expect(checkedAgo({...app, hosting: [{lastGoodCheckAt: null, healthError: null}]} as unknown as AppDetail, NOW)).toBe('checked: Dependencies 30 Nov 2026 · Hosting not checked yet');
  });

  it('the hero foot gives the coverage and the freshness: "8 of 8 items checked · checked 4 min ago"', () => {
    const app = {dependencies: [dependency('xlsx')], hosting: [], health: {coverage: {checked: 8, total: 8}}} as unknown as AppDetail;
    expect(checkedCoverageLine(app, NOW)).toBe('8 of 8 items checked · checked 4 min ago');
    expect(checkedCoverageLine({...app, health: {coverage: {checked: 0, total: 1}}} as AppDetail, NOW)).toBe('0 of 1 item checked · checked 4 min ago');
    expect(checkedCoverageLine({...app, dependencies: [], health: {coverage: {checked: 0, total: 0}}} as unknown as AppDetail, NOW)).toBe('Nothing recorded can be checked yet');
  });

  it('a Needs attention row says its id, source and when it was found, and that someone is reviewing it', () => {
    expect(attentionMeta(row('xlsx'), NOW)).toBe('GHSA-4r6h-8v6p-xvw6 · OSV · found 20 min ago');
    expect(attentionMeta(row('xlsx', NOTICE_CATEGORY.security, MATCH_STATUS.reviewing), NOW)).toBe('GHSA-4r6h-8v6p-xvw6 · OSV · found 20 min ago · Reviewing');
  });
});

describe('[77] the score card colours each deduction by the state it alone would cause', () => {
  it('a deduction that alone makes a full score critical is red, one below healthy amber, a small one quiet', () => {
    expect([deductionTone(40), deductionTone(8), deductionTone(4)]).toEqual(['red', 'yellow', 'neutral']);
  });
});

describe('[77] About this application', () => {
  it('shows environments in sentence case, where it runs, the repository without its scheme, and the contract', () => {
    expect(environmentsLine({environments: [APP_ENVIRONMENT.production, APP_ENVIRONMENT.staging]})).toBe('Production, staging');
    expect(environmentsLine({environments: []})).toBeNull();
    expect(runsOn({hosting: [{provider: 'Azure', service: 'App Service', region: 'uksouth'}, {provider: 'Vercel', service: 'Hosting', region: null}], runtimeLocation: 'Office server'} as AppDetail)).toEqual([
      'Azure App Service · uksouth',
      'Vercel Hosting',
      'Office server',
    ]);
    expect(repositoryLabel('https://git.example.test/acme/harbour-bookings')).toBe('git.example.test/acme/harbour-bookings');
  });

  it('the contract reads its renewal and notice deadline, "None: built in-house" for an in-house app with neither, else nothing', () => {
    const app = {kind: APP_KIND.saas, contract: null, renewalDate: null, noticeDeadline: null} as AppDetail;
    expect(contractLine({...app, contract: {renewalDate: '2026-12-12', cancellationDeadline: '2026-11-12'}} as AppDetail)).toBe('Renews 12 Dec 2026 · notice deadline 12 Nov 2026');
    expect(contractLine({...app, noticeDeadline: '2027-01-05'})).toBe('Notice deadline 5 Jan 2027');
    expect(contractLine({...app, kind: APP_KIND.inHouse})).toBe('None: built in-house');
    expect(contractLine(app)).toBeNull();
  });
});

describe('[77] the Dependencies tab', () => {
  const xlsx = dependency('xlsx', {currentVersion: '0.20.3', latestVersion: '0.18.5', status: HEALTH_STATUS.critical, advisories: [advisory('GHSA-5pgg', ADVISORY_SEVERITY.medium), advisory('GHSA-4r6h', ADVISORY_SEVERITY.critical)]});
  const next = dependency('next', {currentVersion: '16.0.0', latestVersion: '16.0.4', status: HEALTH_STATUS.attention});
  const react = dependency('react');

  it('lists the riskiest packages first: the worst advisory, then the package status, then by name', () => {
    const typed = dependency('left-pad', {vulnerabilities: ['CVE-2026-1234'], status: HEALTH_STATUS.attention});
    expect(riskiestPackagesFirst([react, next, typed, xlsx]).map((row) => row.name)).toEqual(['xlsx', 'left-pad', 'next', 'react']);
  });

  it('a package is at risk with advisories (found or typed by hand) or an open end of support; not for being behind', () => {
    expect(isPackageAtRisk(xlsx, [])).toBe(true);
    expect(isPackageAtRisk(dependency('left-pad', {vulnerabilities: ['CVE-2026-1234']}), [])).toBe(true);
    expect(isPackageAtRisk(next, [])).toBe(false);
    expect(isPackageAtRisk(react, [row('react', NOTICE_CATEGORY.lifecycle)])).toBe(true);
    expect(isPackageAtRisk(react, [row('react', NOTICE_CATEGORY.lifecycle, MATCH_STATUS.handled)])).toBe(false);
  });

  it('a package copies only its own open notices that a code change can fix (#119)', () => {
    const rows = [row('xlsx'), row('xlsx', NOTICE_CATEGORY.security, MATCH_STATUS.snoozed), row('next'), row('xlsx', NOTICE_CATEGORY.outage)];
    expect(packageFixRows(rows, 'xlsx')).toEqual([rows[0]]);
    expect(packageFixRows(rows, 'react')).toEqual([]);
  });

  it('the status says advisories, update available or up to date; a stale, failed or unchecked reading never says up to date', () => {
    expect(packageState(xlsx)).toBe(PACKAGE_STATE.advisories);
    expect(packageState(next)).toBe(PACKAGE_STATE.updateAvailable);
    expect(packageState(react)).toBe(PACKAGE_STATE.upToDate);
    expect(packageState(dependency('react', {status: HEALTH_STATUS.stale, checkError: DEPENDENCY_CHECK_ERROR.unavailable}))).toBe(PACKAGE_STATE.check);
    expect(packageState(dependency('react', {status: HEALTH_STATUS.na, checkedAt: null}))).toBe(PACKAGE_STATE.check);
    expect(packageState(dependency('react', {currentVersion: '^18.0.0', status: HEALTH_STATUS.attention, checkError: DEPENDENCY_CHECK_ERROR.invalidVersion}))).toBe(PACKAGE_STATE.check);
  });

  it('the header says how many packages, from which file and when it was read, and when they were checked', () => {
    const repository = {manifestFile: 'package-lock.json', syncedAt: TWO_DAYS_AGO} as Repository;
    expect(packagesLine([xlsx, next, react], repository, null, NOW)).toBe('3 packages from package-lock.json · read 2 days ago · checked 4 min ago');
    expect(packagesLine([dependency('react', {checkedAt: null})], null, null, NOW)).toBe('1 package · not checked yet');
  });

  it('[132] AC3: the header names the package file last read, imported or from the repository, and when', () => {
    const repository = {manifestFile: 'package-lock.json', syncedAt: TWO_DAYS_AGO} as Repository;
    const imported: PackageFile = {file: 'pnpm-lock.yaml', readAt: new Date(NOW.getTime() - 2 * 60_000).toISOString(), otherLockfiles: [], unreadImporters: [], binaryLockfiles: []};
    expect(packagesLine([xlsx, next, react], repository, imported, NOW)).toBe('3 packages from pnpm-lock.yaml · read 2 min ago · checked 4 min ago');
    expect(packageFileWarnings(imported)).toEqual([]);
  });

  it('[132] AC2 and AC4: the tab warns that two lockfiles were found, naming the one read, and lists workspace projects not read', () => {
    const read: PackageFile = {file: 'pnpm-lock.yaml', readAt: TWO_DAYS_AGO, otherLockfiles: ['package-lock.json'], unreadImporters: ['packages/api', 'packages/web'], binaryLockfiles: []};
    expect(packageFileWarnings(read).map((warning) => `${warning.title}: ${warning.description}`)).toEqual([
      'Two lockfiles found: read pnpm-lock.yaml: package-lock.json was not read. Without "packageManager" in package.json, the lockfile changed most recently is read (package-lock.json when the dates cannot be told). Set "packageManager" to choose.',
      'Only the root project of this workspace was read: Not read: packages/api and packages/web. Link each project\'s repository folder to its own application to track it.',
    ]);
  });

  it('[132] edge: a local link: or file: package is shown as not checkable, never as a range or a pass', () => {
    expect(statusNote(dependency('@harbor/shared', {currentVersion: 'link:../shared', status: HEALTH_STATUS.na, checkError: DEPENDENCY_CHECK_ERROR.invalidVersion}))).toBe(LOCAL_PACKAGE_NOTE);
    // Its health: no deduction for a "range", and unknown (n/a) rather than ok, even once the check has run.
    const local = {name: '@harbor/shared', currentVersion: 'file:../shared', latestVersion: null, isDev: false, checkedAt: NOW, checkError: DEPENDENCY_CHECK_ERROR.invalidVersion, vulnerabilities: [], advisories: []};
    expect(dependencyStatus(local)).toBe(HEALTH_STATUS.na);
  });
});

describe('[129] a Not affected mark on the Dependencies tab', () => {
  const mark = (extra: Partial<NotAffected> = {}): NotAffected => ({
    id: 'n1',
    advisoryId: 'GHSA-4r6h',
    packageName: 'xlsx',
    version: '0.20.3',
    reason: 'SheetJS ships the fix from its own site.',
    decidedBy: 'Morgan Admin',
    decidedByUserId: 'u1',
    decidedAt: '2026-12-06T09:00:00Z',
    isApplying: true,
    ...extra,
  });
  const marked = (record: NotAffected, extra: Partial<Dependency> = {}) =>
    dependency('xlsx', {currentVersion: '0.20.3', advisories: [{...advisory('GHSA-4r6h', ADVISORY_SEVERITY.high), notAffected: record}], ...extra});

  it('the Status cell names who and when before the reason, so a clamped line never hides them', () => {
    const long = 'x'.repeat(1000);
    expect(notAffectedNotes(marked(mark({reason: long}))).map((note) => note.text)).toEqual([`GHSA-4r6h: Morgan Admin, 6 Dec 2026: ${long}`]);
  });

  it('a lapsed mark says whether the version or the package changed', () => {
    expect(notAffectedNotes(marked(mark({isApplying: false}), {currentVersion: '0.20.4'}))[0].text).toBe('GHSA-4r6h: marked Not affected on xlsx 0.20.3, lapsed: version changed');
    expect(notAffectedNotes(marked(mark({isApplying: false}), {name: '@vendor/xlsx'}))[0].text).toBe('GHSA-4r6h: marked Not affected on xlsx 0.20.3, lapsed: package changed');
  });

  it('the dialog counts the reason in whole characters, trimmed, as the server does', () => {
    expect(reasonLength('  Fixed 👍👍  ')).toBe(8);
    expect(reasonLength('🔒'.repeat(1000))).toBe(1000);
  });
});
