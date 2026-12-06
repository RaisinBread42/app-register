import {describe, expect, it, vi} from 'vitest';
import {AZURE_DEVOPS_URL, BUN_BINARY_LOCKFILE, MANIFEST_READ_ORDER} from '@/lib/constants';
import {isAzureRepositoryName, readAzureRepository} from './azure-devops';
import {SourceReadError} from './source-read';

/** ADV43 Azure DevOps reads against a fake Azure DevOps (adversarial). Fictional data only; Azure DevOps is never called. */

const PAT = 'fictionalazuredevopspat0123456789abcdefghijklmnopq';
const REPO = `${AZURE_DEVOPS_URL}/contoso/Portal/_apis/git/repositories/portal-web`;
const LOCK = JSON.stringify({lockfileVersion: 3, packages: {'': {dependencies: {react: '^19.0.0'}}}});

/** A fake Azure DevOps whose metadata answer can be anything; every call is recorded. */
function fakeAzure(meta: unknown, files: Record<string, string> = {'package-lock.json': LOCK}) {
  const calls: string[] = [];
  const send = vi.fn(async (input: string | URL) => {
    const url = String(input);
    calls.push(url);
    const [path, query] = url.split('?');
    if (path === REPO) return Response.json(meta);
    if (path === `${REPO}/pushes`) return Response.json({value: [{date: '2026-11-26T08:00:00.2434002Z'}]});
    const file = new URLSearchParams(query).get('path')?.replace(/^\//, '');
    return path === `${REPO}/items` && file && file in files ? new Response(files[file]) : new Response('{}', {status: 404});
  });
  return {send: send as unknown as typeof fetch, calls};
}

describe('ADV43 Azure DevOps reads (adversarial)', () => {
  it('ADV43-1: a default branch from the answer that tries to add query parameters cannot widen what the items call reads', async () => {
    const azure = fakeAzure({defaultBranch: 'refs/heads/main&path=/secrets.txt&$format=zip&recursionLevel=full&scopePath=/', isDisabled: false});
    await readAzureRepository('contoso', 'Portal', 'portal-web', PAT, azure.send);
    const items = azure.calls.filter((url) => url.split('?')[0] === `${REPO}/items`);
    for (const url of items) {
      const query = new URLSearchParams(url.split('?')[1]);
      expect(query.getAll('path')).toHaveLength(1);
      expect(MANIFEST_READ_ORDER.map((file) => `/${file}`)).toContain(query.get('path'));
      // [134] A file's bytes come as a stream; whether a bun.lockb is there is asked by its metadata only.
      expect(query.getAll('$format')).toEqual(query.get('path') === `/${BUN_BINARY_LOCKFILE}` ? [] : ['octetStream']);
      expect(query.has('recursionLevel') || query.has('scopePath')).toBe(false);
    }
    expect(azure.calls.every((url) => [REPO, `${REPO}/pushes`, `${REPO}/items`].includes(url.split('?')[0]))).toBe(true);
  });

  it('ADV43-2: a default branch with path segments or a fragment stays a query value, never part of the path', async () => {
    const azure = fakeAzure({defaultBranch: 'refs/heads/../../../../_apis/projects#x', isDisabled: false});
    await readAzureRepository('contoso', 'Portal', 'portal-web', PAT, azure.send);
    expect(azure.calls.every((url) => url.startsWith(`${REPO}?`) || url.startsWith(`${REPO}/pushes?`) || url.startsWith(`${REPO}/items?`))).toBe(true);
    expect(azure.calls.every((url) => !url.includes('#'))).toBe(true);
  });

  it('ADV43-3: an answer whose default branch is only "refs/heads/" (no branch name) is an unexpected shape, not a branch called ""', async () => {
    const azure = fakeAzure({defaultBranch: 'refs/heads/', isDisabled: false});
    await expect(readAzureRepository('contoso', 'Portal', 'portal-web', PAT, azure.send)).rejects.toBeInstanceOf(SourceReadError);
  });

  it('ADV43-4: project and repository names Azure DevOps allows (accents, &, parentheses) are "ones Azure DevOps could have", as isAzureRepositoryName promises', () => {
    // learn.microsoft.com/azure/devops/organizations/settings/naming-restrictions: a project name must not hold control
    // characters or \ / : * ? " ' < > ; # $ { } , + = [ ] |, start with _ or start or end with a period (64 Unicode
    // characters); a Git repository name the same list without '. Accented letters, &, % and parentheses are allowed.
    expect({
      cafe: isAzureRepositoryName('contoso', 'Café', 'portal-web'),
      rAndD: isAzureRepositoryName('contoso', 'R&D', 'portal-web'),
      eu: isAzureRepositoryName('contoso', 'Portal (EU)', 'portal-web'),
      osterreich: isAzureRepositoryName('contoso', 'Kundenportal Österreich', 'portal-web'),
      legacyRepo: isAzureRepositoryName('contoso', 'Portal', 'portal (legacy)'),
    }).toEqual({cafe: true, rAndD: true, eu: true, osterreich: true, legacyRepo: true});
  });

  it('ADV43-5: names that could steer the URL are still refused before any call', async () => {
    const send = vi.fn(async () => new Response('{}')) as unknown as typeof fetch;
    for (const [organization, project, name] of [
      ['contoso', 'Portal', '..'],
      ['contoso', '..', 'web'],
      ['contoso', 'Portal', 'web\u0000'],
      ['contoso.visualstudio.com', 'Portal', 'web'],
      ['contoso', 'Portal', 'web.'],
      ['contoso', 'Portal', ' web'],
      ['con/toso', 'Portal', 'web'],
    ]) {
      await expect(readAzureRepository(organization, project, name, PAT, send)).rejects.toBeInstanceOf(SourceReadError);
    }
    expect(send).not.toHaveBeenCalled();
  });

  it('ADV43-5b: a % is a legal name character and is sent encoded, so an encoded slash cannot steer the URL', async () => {
    const urls: string[] = [];
    const send = vi.fn(async (input: string | URL) => {
      urls.push(String(input));
      return new Response('{}', {status: 404});
    }) as unknown as typeof fetch;
    await expect(readAzureRepository('contoso', 'Portal', 'web%2F..%2Fx', PAT, send)).rejects.toBeInstanceOf(SourceReadError);
    expect(urls).toEqual([expect.stringContaining('/_apis/git/repositories/web%252F..%252Fx?')]);
  });

  it('ADV43-6: a refused token answered on the items call (sign-in page, redirect) is a refusal, and no other call follows it', async () => {
    for (const status of [203, 301, 302, 401]) {
      const calls: string[] = [];
      const send = vi.fn(async (input: string | URL) => {
        const url = String(input);
        calls.push(url);
        const path = url.split('?')[0];
        if (path === REPO) return Response.json({defaultBranch: 'refs/heads/main'});
        if (path === `${REPO}/pushes`) return Response.json({value: []});
        return new Response('<html>Sign in</html>', {status, headers: status < 400 && status >= 300 ? {location: 'https://example.test/login'} : {}});
      }) as unknown as typeof fetch;
      await expect(readAzureRepository('contoso', 'Portal', 'portal-web', PAT, send)).rejects.toThrow(/refused the token/);
      expect(calls).toHaveLength(3);
    }
  });

  it('ADV43-7: a sign-in page answered with 200 to the metadata call is not read as a repository', async () => {
    const send = vi.fn(async () => new Response('<html><body>Sign in to your account</body></html>', {status: 200, headers: {'content-type': 'text/html'}})) as unknown as typeof fetch;
    await expect(readAzureRepository('contoso', 'Portal', 'portal-web', PAT, send)).rejects.toBeInstanceOf(SourceReadError);
  });

  it('ADV43-8: no error message ever holds the PAT or its Basic header, whatever the answer', async () => {
    const basic = Buffer.from(`:${PAT}`).toString('base64');
    for (const status of [203, 302, 400, 401, 403, 404, 429, 500]) {
      const send = vi.fn(async () => new Response(`echo ${PAT} ${basic}`, {status})) as unknown as typeof fetch;
      const error = await readAzureRepository('contoso', 'Portal', 'portal-web', PAT, send).catch((caught: unknown) => caught as Error);
      expect(String((error as Error).message)).not.toContain(PAT);
      expect(String((error as Error).message)).not.toContain(basic);
    }
    const throwing = vi.fn(async () => {
      throw new TypeError(`fetch failed for Basic ${basic}`);
    }) as unknown as typeof fetch;
    const error = await readAzureRepository('contoso', 'Portal', 'portal-web', PAT, throwing).catch((caught: unknown) => caught as Error);
    expect(String((error as Error).message)).not.toContain(basic);
  });
});
