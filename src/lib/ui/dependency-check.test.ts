import {describe, expect, it} from 'vitest';
import {CHANGE_KIND, CHECK_NOTICES, CHECK_READ_STATUS, SOURCE_PROVIDER, STORED_VERSIONS_ORIGIN} from '@/lib/constants';
import type {DependencyCheck} from './api-client';
import {checkResultView} from './dependency-check';

/** [131] What the Dependencies tab says after Check now. Fictional repositories and advisories. */

const READ: DependencyCheck['read'] = {
  status: CHECK_READ_STATUS.read,
  provider: SOURCE_PROVIDER.github,
  repository: 'octo-org/portal',
  branch: 'main',
  file: 'package-lock.json',
  error: null,
  lastGoodReadAt: '2026-12-06T09:00:00Z',
};

const check = (overrides: Partial<DependencyCheck> = {}): DependencyCheck => ({
  refresh: {checked: 2, notFound: 0, unavailable: 0, invalidVersion: 0, advisories: 1},
  notChecked: 0,
  indirectNotKnown: 0,
  notices: CHECK_NOTICES.updated,
  read: READ,
  changes: [],
  notApplied: [],
  productionDeploy: null,
  githubDeploy: null,
  resolved: [],
  stillOpen: [],
  storedVersions: [],
  ...overrides,
});

const NOT_LINKED: DependencyCheck['read'] = {...READ, status: CHECK_READ_STATUS.notLinked, provider: null, repository: null, branch: null, file: null, lastGoodReadAt: null};
const FAILED: DependencyCheck['read'] = {...READ, status: CHECK_READ_STATUS.failed, branch: null, error: 'GitHub refused the token', lastGoodReadAt: '2026-12-03T09:00:00Z'};

const lines = (view: ReturnType<typeof checkResultView>, heading: string) => view.sections.find((section) => section.heading === heading)?.lines;
const headings = (view: ReturnType<typeof checkResultView>) => view.sections.map((section) => section.heading);

describe('[131] the Check now result', () => {
  it('names what was read and changed, what it resolved by package, and for each package still open what to do', () => {
    const view = checkResultView(
      check({
        changes: [{kind: CHANGE_KIND.packageChanged, name: 'left-pad', from: '1.1.0', to: '1.3.0'}],
        resolved: [{noticeId: 'n1', component: 'left-pad', title: 'left-pad pads too far', externalId: 'GHSA-lp00-0001-0001', severity: 'high'}],
        stillOpen: [{name: 'quill-forms', currentVersion: '3.9.0', isIndirect: false, notices: [{noticeId: 'n2', title: 'quill-forms trusts its input', externalId: 'GHSA-qf00-0002-0002', severity: 'medium'}]}],
      }),
    );

    expect(view).toMatchObject({status: 'warning', title: 'Checked: 1 package still at risk', isOfferingSources: false});
    expect(lines(view, 'What was read')).toEqual(['package-lock.json from GitHub repository octo-org/portal, branch main']);
    expect(lines(view, 'What changed')).toEqual(['left-pad 1.1.0 → 1.3.0']);
    expect(lines(view, 'Resolved')).toEqual(['left-pad: GHSA-lp00-0001-0001']);
    expect(lines(view, 'Still open')).toEqual(['quill-forms 3.9.0: GHSA-qf00-0002-0002. Upgrade to a version without it, mark it Not affected if your version is fixed outside the registry, or record why the risk is accepted.']);
  });

  it('says plainly that there is nothing to do, in green, when a read worked, the answer is complete and nothing is open', () => {
    const view = checkResultView(check());

    expect(view).toMatchObject({status: 'success', title: 'Checked: nothing to do'});
    expect(lines(view, 'What changed')).toEqual(['No package changes']);
    expect(lines(view, 'Nothing to do')).toEqual(['No package has an open notice.']);
    expect(headings(view)).not.toContain('Not known');
  });

  it.each([
    ['a package a source did not answer for', {refresh: {checked: 2, notFound: 0, unavailable: 1, invalidVersion: 0, advisories: 0}}, '1 package could not be checked: a source did not answer in time. Their last reading is kept.'],
    ['a package npm does not know, so OSV was never asked', {refresh: {checked: 2, notFound: 2, unavailable: 0, invalidVersion: 0, advisories: 0}}, '2 packages not on the public npm registry, so OSV was not asked about them: advisories are not known.'],
    ['a version that is not exact, so OSV cannot be asked', {refresh: {checked: 2, notFound: 0, unavailable: 0, invalidVersion: 1, advisories: 0}}, '1 package with a version that is not exact, so OSV cannot be asked about it: import package-lock.json for exact versions.'],
    ['packages this check did not answer', {notChecked: 3}, '3 packages not checked: Check now ran out of time, or the version changed while it checked. Check now again to check them.'],
    ['[130] indirect packages OSV has not answered for', {indirectNotKnown: 2}, '2 indirect packages with advisories not known: this check got no answer from OSV for them (it ran out of time, or OSV did not answer). Check now again to check them.'],
    ['notices that could not be updated', {notices: CHECK_NOTICES.failed}, 'The notices could not be updated, so this result is incomplete: what was resolved and what is still open may be out of date.'],
    ['notices the deadline left no time to check', {notices: CHECK_NOTICES.notChecked}, 'The notices were not checked: Check now ran out of time before the check, so what was resolved and what is still open may be out of date.'],
  ])('"Nothing to do" only when the answer is complete: with %s it says what is not known instead', (_, overrides, notKnown) => {
    const view = checkResultView(check(overrides));

    expect(view).toMatchObject({status: 'warning', title: 'Checked, but the result is incomplete'});
    expect(headings(view)).not.toContain('Nothing to do');
    expect(lines(view, 'Still open')).toEqual(['No open notice found, but this result is incomplete.']);
    expect(lines(view, 'Not known')).toEqual([notKnown]);
  });

  it('with no repository, says the versions may be out of date and where each came from and when (unknown when not recorded), offers the sources, and is never green', () => {
    const view = checkResultView(
      check({
        read: NOT_LINKED,
        storedVersions: [
          {origin: STORED_VERSIONS_ORIGIN.deployReport, packages: 12, at: '2026-12-02T08:00:00Z'},
          {origin: STORED_VERSIONS_ORIGIN.unknown, packages: 1, at: null},
        ],
      }),
    );

    expect(view).toMatchObject({status: 'warning', title: 'Checked the versions stored: nothing to do', isOfferingSources: true});
    expect(lines(view, 'What was read')).toEqual([
      'No Code link: checked the versions stored, which may be out of date. Add the Code link in Edit details.',
      '12 packages from production deploy reports (latest 2 Dec 2026)',
      '1 package entered by hand or imported from a file: the register does not record which, or when',
    ]);
    expect(lines(view, 'Nothing to do')).toEqual(['No package has an open notice.']);
  });

  it('a failed read says why, names its last good read by date, says where the versions checked came from, and never says nothing to do', () => {
    const view = checkResultView(
      check({
        read: FAILED,
        storedVersions: [
          {origin: STORED_VERSIONS_ORIGIN.repository, packages: 2, at: '2026-12-03T09:00:00Z'},
          {origin: STORED_VERSIONS_ORIGIN.unknown, packages: 1, at: null},
        ],
      }),
    );

    expect(view).toMatchObject({status: 'warning', title: 'Checked, but the repository could not be read'});
    expect(lines(view, 'What was read')).toEqual([
      'The read of GitHub repository octo-org/portal failed: GitHub refused the token',
      'The last good read was on 3 Dec 2026 (package-lock.json). Checked the versions stored instead, which may be out of date:',
      '2 packages from repository reads (latest 3 Dec 2026)',
      '1 package entered by hand or imported from a file: the register does not record which, or when',
    ]);
    expect(headings(view)).not.toContain('Nothing to do');
  });

  it('while production deploys say what runs, it names the latest build and the differences the read found, which show once deployed', () => {
    const view = checkResultView(
      check({
        productionDeploy: {buildId: 'build-9', receivedAt: '2026-12-04T08:00:00Z'},
        notApplied: [{kind: CHANGE_KIND.packageChanged, name: 'left-pad', from: '1.1.0', to: '1.3.0'}],
        storedVersions: [{origin: STORED_VERSIONS_ORIGIN.deployReport, packages: 2, at: '2026-12-04T08:00:00Z'}],
      }),
    );

    expect(lines(view, 'What was read')).toEqual([
      'package-lock.json from GitHub repository octo-org/portal, branch main',
      'Versions come from production deploys (latest build build-9, 4 Dec 2026). The repository read found these differences, which will show once deployed:',
      'left-pad 1.1.0 → 1.3.0',
      'The versions checked that this read did not give:',
      '2 packages from production deploy reports (latest 4 Dec 2026)',
    ]);
  });
});

describe('[143] the Check now result says why no repository was read, by the Code link', () => {
  const whyNotRead = (codeUrl: string | null) => lines(checkResultView(check({read: NOT_LINKED}), codeUrl), 'What was read')?.[0];

  it('AC3: when no connected source can read the Code link it names the Code link and points to Sources and syncing; with none, or another host, to the Code link in Edit details', () => {
    expect(whyNotRead('https://github.com/harbour-digital/harbour-bookings')).toBe(
      'No connected source can read the Code link github.com/harbour-digital/harbour-bookings: checked the versions stored, which may be out of date. Connect it in Settings › Sources and syncing.',
    );
    expect(whyNotRead(null)).toBe('No Code link: checked the versions stored, which may be out of date. Add the Code link in Edit details.');
    expect(whyNotRead('https://gitlab.com/harbour-digital/harbour-bookings')).toBe(
      'The Code link gitlab.com/harbour-digital/harbour-bookings is not on GitHub or Azure DevOps: checked the versions stored, which may be out of date. Add its GitHub or Azure DevOps address as the Code link in Edit details.',
    );
  });
});
