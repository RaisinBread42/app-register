/**
 * [143] The Dependencies tab's Source repository, rendering the real RepositoryPanel to static markup: one read-only
 * status, never a link form. Fictional repositories and tokens only.
 */
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe, expect, it} from 'vitest';
import {SETTINGS_SECTION, SOURCE_PROVIDER, editAppRoute, settingsRoute} from '@/lib/constants';
import type {Repository, SourceCredential} from '@/lib/ui/api-client';
import {RepositoryPanel} from './RepositoryPanel';

const APP = {id: 'harbour-id', repositoryUrl: 'https://github.com/harbour-digital/harbour-bookings', archivedAt: null};
const NOW = '2026-11-30T12:00:00.000Z';
const TOKEN: SourceCredential = {id: 'cred-harbour', provider: SOURCE_PROVIDER.github, label: 'Harbour Digital', hint: 'WXYZ', isRevoked: false, repositories: 1, organization: 'harbour-digital', project: null, createdAt: NOW, updatedAt: NOW};
const REVOKED: SourceCredential = {...TOKEN, isRevoked: true};

const repository = (extra: Partial<Repository> = {}): Repository => ({
  appId: APP.id,
  provider: SOURCE_PROVIDER.github,
  owner: 'harbour-digital',
  project: null,
  name: 'harbour-bookings',
  credentialId: TOKEN.id,
  defaultBranch: 'main',
  lastPushAt: null,
  isArchived: false,
  manifestFile: 'package-lock.json',
  syncedAt: '2026-11-30T05:17:00.000Z',
  syncError: null,
  ...extra,
});

/** The panel's words, with the markup and React's escaping taken out. */
function panel(app: {id: string; repositoryUrl: string | null; archivedAt: string | null}, linked: Repository | null, credentials = [TOKEN]): string {
  return renderToStaticMarkup(createElement(RepositoryPanel, {app, repository: linked, credentials})).replaceAll('&#x27;', "'");
}

const linkTo = (html: string, label: string) => new RegExp(`href="([^"]+)"[^>]*>(?:<[^>]+>)*${label}<`).exec(html)?.[1];

describe('[143] the Source repository status', () => {
  it('AC4: says which repository is read (the Code link), with which source and when; or why none is (no source can read it, the read failed and why); never a link form', () => {
    const read = panel(APP, repository());
    expect(read).toContain('GitHub repository: harbour-digital/harbour-bookings');
    expect(read).toContain("The Code link's repository, read with the GitHub token Harbour Digital.");
    expect(read).toContain('Last read 30 Nov 2026, 05:17 UTC, from package-lock.json');
    expect(read).not.toMatch(/Link and read|Unlink|<input/);

    const failed = panel(APP, repository({syncError: 'GitHub refused the token: replace it in Settings › Sources and syncing'}));
    expect(failed).toContain('The last read did not bring dependencies');
    expect(failed).toContain('GitHub refused the token: replace it in Settings › Sources and syncing');

    const unreadable = panel(APP, null);
    expect(unreadable).toContain('No connected source can read the Code link github.com/harbour-digital/harbour-bookings.');
    expect(linkTo(unreadable, 'Sources and syncing')).toBe(settingsRoute(SETTINGS_SECTION.sources));
  });

  it('AC8: an application without a Code link says to add it to read its packages, with a link to edit it', () => {
    const html = panel({...APP, repositoryUrl: null}, null);

    expect(html).toContain('Add the Code link to read its packages from a connected GitHub or Azure DevOps source.');
    expect(linkTo(html, 'Edit the Code link')).toBe(editAppRoute(APP.id));
  });

  it('AC2: while the Code link names another repository no source can read yet, the repository linked before is read and the page says why', () => {
    const html = panel({...APP, repositoryUrl: 'https://github.com/harbour-digital/harbour-admin'}, repository());

    expect(html).toContain('GitHub repository: harbour-digital/harbour-bookings');
    expect(html).toContain('Read with the GitHub token Harbour Digital until a connected source can read the Code link github.com/harbour-digital/harbour-admin, which names another repository.');
    expect(linkTo(html, 'Sources and syncing')).toBe(settingsRoute(SETTINGS_SECTION.sources));
  });

  it('edge: an application linked before, with no Code link, keeps its link and says it is still read (AC7); a Code link on another host says why it cannot be read', () => {
    expect(panel({...APP, repositoryUrl: null}, repository())).toContain('Linked before the Code link was read, with the GitHub token Harbour Digital; it is still read.');

    const gitlab = panel({...APP, repositoryUrl: 'https://gitlab.com/harbour-digital/harbour-bookings'}, null);
    expect(gitlab).toContain('The Code link gitlab.com/harbour-digital/harbour-bookings is not on GitHub or Azure DevOps, so its packages cannot be read.');
    expect(linkTo(gitlab, 'Edit the Code link')).toBe(editAppRoute(APP.id));
  });

  it('[143] review: an application linked before, with no Code link, that is not read (its token revoked, or its last read failed) says to add the Code link, with a way to edit it, never that it is still read', () => {
    const revoked = panel({...APP, repositoryUrl: null}, repository(), [REVOKED]);
    const failed = panel({...APP, repositoryUrl: null}, repository({syncError: 'Repository not found, or the token cannot read it'}));

    for (const html of [revoked, failed]) {
      expect(html).toContain('Add the Code link to read its packages from a connected GitHub or Azure DevOps source.');
      expect(linkTo(html, 'Edit the Code link')).toBe(editAppRoute(APP.id));
      expect(html).not.toContain('still read');
    }
  });

  it('[143] review: a link whose token was revoked is not read: the tab says so, never that it is read with that token, and links to Sources and syncing', () => {
    const codeLinks = panel(APP, repository(), [REVOKED]);
    expect(codeLinks).toContain("The Code link's repository is not read: the GitHub token Harbour Digital was revoked.");
    expect(codeLinks).toContain('Connect GitHub with a read-only token that can read it: connecting it links it.');

    const another = panel({...APP, repositoryUrl: 'https://github.com/harbour-digital/harbour-admin'}, repository(), [REVOKED]);
    expect(another).toContain('The repository linked before is not read: the GitHub token Harbour Digital was revoked.');
    expect(another).toContain('No connected source can read the Code link github.com/harbour-digital/harbour-admin.');

    for (const html of [codeLinks, another]) {
      expect(html).not.toMatch(/read with/i);
      expect(linkTo(html, 'Sources and syncing')).toBe(settingsRoute(SETTINGS_SECTION.sources));
    }
  });

  it('[143] review: an application linked before, with no Code link, that is still read says so, and to add the Code link, with a way to edit it', () => {
    const html = panel({...APP, repositoryUrl: null}, repository());

    expect(html).toContain('Linked before the Code link was read, with the GitHub token Harbour Digital; it is still read.');
    expect(html).toContain('Add the Code link to read its packages from a connected GitHub or Azure DevOps source.');
    expect(linkTo(html, 'Edit the Code link')).toBe(editAppRoute(APP.id));
  });

  it('edge: an archived application is not read and offers no fix', () => {
    const html = panel({...APP, repositoryUrl: null, archivedAt: '2026-11-20T10:00:00.000Z'}, null);

    expect(html).toContain('Archived: no repository is read.');
    expect(html).not.toMatch(/Edit details|Sources and syncing/);
  });
});
