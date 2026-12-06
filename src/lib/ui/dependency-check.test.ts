import {describe, expect, it} from 'vitest';
import {CHANGE_KIND, CHECK_READ_STATUS, SOURCE_PROVIDER, STORED_VERSIONS_ORIGIN} from '@/lib/constants';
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
  refresh: {checked: 2, notFound: 0, unavailable: 0, advisories: 1},
  read: READ,
  changes: [],
  resolved: [],
  stillOpen: [],
  storedVersions: [],
  ...overrides,
});

const lines = (view: ReturnType<typeof checkResultView>, heading: string) => view.sections.find((section) => section.heading === heading)?.lines;

describe('[131] the Check now result', () => {
  it('names what was read and changed, what it resolved by package, and for each package still open what to do', () => {
    const view = checkResultView(
      check({
        changes: [{kind: CHANGE_KIND.packageChanged, name: 'left-pad', from: '1.1.0', to: '1.3.0'}],
        resolved: [{noticeId: 'n1', component: 'left-pad', title: 'left-pad pads too far', externalId: 'GHSA-lp00-0001-0001', severity: 'high'}],
        stillOpen: [{name: 'quill-forms', currentVersion: '3.9.0', notices: [{noticeId: 'n2', title: 'quill-forms trusts its input', externalId: 'GHSA-qf00-0002-0002', severity: 'medium'}]}],
      }),
    );

    expect(view).toMatchObject({status: 'warning', title: 'Checked: 1 package still at risk', isOfferingSources: false});
    expect(lines(view, 'What was read')).toEqual(['package-lock.json from GitHub repository octo-org/portal, branch main']);
    expect(lines(view, 'What changed')).toEqual(['left-pad 1.1.0 → 1.3.0']);
    expect(lines(view, 'Resolved')).toEqual(['left-pad: GHSA-lp00-0001-0001']);
    expect(lines(view, 'Still open')).toEqual(['quill-forms 3.9.0: GHSA-qf00-0002-0002. Upgrade to a version without it, or record why it does not apply.']);
  });

  it('says plainly that there is nothing to do, in green, when a read worked and nothing is open', () => {
    const view = checkResultView(check());

    expect(view).toMatchObject({status: 'success', title: 'Checked: nothing to do'});
    expect(lines(view, 'What changed')).toEqual(['No package changes']);
    expect(lines(view, 'Nothing to do')).toEqual(['No package has an open notice.']);
  });

  it('with no repository, says the versions may be out of date, where they came from and when, and offers Link a repository and Import package file', () => {
    const view = checkResultView(
      check({
        read: {...READ, status: CHECK_READ_STATUS.notLinked, provider: null, repository: null, branch: null, file: null, lastGoodReadAt: null},
        storedVersions: [
          {origin: STORED_VERSIONS_ORIGIN.deployReport, packages: 12, at: '2026-12-02T08:00:00Z'},
          {origin: STORED_VERSIONS_ORIGIN.manual, packages: 1, at: '2026-10-01T08:00:00Z'},
        ],
      }),
    );

    expect(view).toMatchObject({status: 'warning', isOfferingSources: true});
    expect(lines(view, 'What was read')).toEqual([
      'No repository is linked: checked the versions stored, which may be out of date.',
      '12 packages from deploy reports (latest report 2 Dec 2026)',
      '1 package entered by hand (newest added 1 Oct 2026)',
    ]);
  });

  it('a failed read says why and checks the last good read, by its date; a source that did not answer in time is said too', () => {
    const view = checkResultView(
      check({
        read: {...READ, status: CHECK_READ_STATUS.failed, branch: null, error: 'GitHub did not answer in time', lastGoodReadAt: '2026-12-03T09:00:00Z'},
        refresh: {checked: 2, notFound: 0, unavailable: 2, advisories: 0},
      }),
    );

    expect(view).toMatchObject({status: 'warning', title: 'Checked, but the repository could not be read'});
    expect(lines(view, 'What was read')).toEqual([
      'The read of GitHub repository octo-org/portal failed: GitHub did not answer in time',
      'Checked the versions of the last good read instead, on 3 Dec 2026 (package-lock.json): they may be out of date.',
      '2 packages could not be checked: a source did not answer in time. Their last reading is kept.',
    ]);
  });
});
