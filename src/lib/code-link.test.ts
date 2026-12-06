import {describe, expect, it} from 'vitest';
import {SOURCE_PROVIDER} from '@/lib/constants';
import {codeLinkRepository, isCodeLinkRepository} from './code-link';

/** [143] The repository an application's Code link names. Fictional organisations and repositories only. */

const HARBOUR = {provider: SOURCE_PROVIDER.github, owner: 'harbour-digital', project: null, name: 'harbour-bookings'};
const PORTAL = {provider: SOURCE_PROVIDER.azureDevOps, owner: 'contoso', project: 'Portal', name: 'portal-web'};

describe('[143] the repository a Code link names', () => {
  it('edge: a GitHub link with .git, a trailing slash, a page inside the repository, www or plain http names the same repository', () => {
    for (const url of [
      'https://github.com/harbour-digital/harbour-bookings',
      'https://github.com/harbour-digital/harbour-bookings.git',
      'https://github.com/harbour-digital/harbour-bookings/',
      'https://github.com/harbour-digital/harbour-bookings/tree/main/src',
      'https://www.github.com/harbour-digital/harbour-bookings',
      'http://github.com/harbour-digital/harbour-bookings',
    ]) {
      expect(codeLinkRepository(url), url).toEqual(HARBOUR);
    }
    expect(isCodeLinkRepository(HARBOUR, {...HARBOUR, owner: 'Harbour-Digital'}), 'code hosts ignore case').toBe(true);
  });

  it('edge: an Azure DevOps link on dev.azure.com or the older visualstudio.com names organization/project/repository', () => {
    expect(codeLinkRepository('https://dev.azure.com/contoso/Portal/_git/portal-web')).toEqual(PORTAL);
    expect(codeLinkRepository('https://contoso.visualstudio.com/Portal/_git/portal-web')).toEqual(PORTAL);
    expect(codeLinkRepository('https://contoso.visualstudio.com/DefaultCollection/Portal/_git/portal-web')).toEqual(PORTAL);
    expect(codeLinkRepository('https://dev.azure.com/contoso/Harbour%20Digital/_git/portal-web')).toEqual({...PORTAL, project: 'Harbour Digital'});
  });

  it('edge: another host, or an address that names no repository, names none', () => {
    for (const url of [
      null,
      '',
      'not an address',
      'https://gitlab.com/harbour-digital/harbour-bookings',
      'https://github.com/harbour-digital',
      'https://dev.azure.com/contoso/Portal',
      'https://dev.azure.com/contoso/_git/portal-web',
      'https://dev.azure.com/contoso/Portal/_git/%E0%A4%A',
      'ssh://git@github.com/harbour-digital/harbour-bookings.git',
      'https://github.com.evil.example/harbour-digital/harbour-bookings',
    ]) {
      expect(codeLinkRepository(url), String(url)).toBeNull();
    }
  });
});
