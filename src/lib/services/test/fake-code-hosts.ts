import {vi} from 'vitest';
import {AZURE_DEVOPS_URL, GITHUB_API_URL} from '@/lib/constants';

/**
 * Test-only: a fake GitHub organisation and Azure DevOps project for [84] "Find my applications". It lists the
 * repositories (GitHub in pages of `pageSize`, with a `rel="next"` Link while more follow), answers each one's
 * metadata, package.json and latest commit (or push), and records every call.
 * Fictional organisations, repositories and people (example.test) only.
 */

export type FakeRepository = {name: string; description?: string | null; archived?: boolean; fork?: boolean; author?: string | null; dependencies?: Record<string, string> | null};

type Options = {listStatus?: number; brokenRepository?: string; pageSize?: number};

function packageJson(dependencies: Record<string, string>): string {
  return JSON.stringify({name: 'fictional', dependencies});
}

export function fakeCodeHosts(repositories: FakeRepository[], options: Options = {}) {
  const calls: {url: string; headers: Record<string, string>}[] = [];
  const byName = new Map(repositories.map((repo) => [repo.name, repo]));
  const send = vi.fn(async (input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    calls.push({url: url.toString(), headers: (init?.headers ?? {}) as Record<string, string>});
    const path = decodeURIComponent(url.pathname);
    if (url.origin === GITHUB_API_URL) {
      if (/^\/orgs\/[^/]+\/repos$/.test(path)) {
        if (options.listStatus) return Response.json({message: 'refused'}, {status: options.listStatus});
        const listed = repositories.map((repo) => ({name: repo.name, description: repo.description ?? null, archived: Boolean(repo.archived), fork: Boolean(repo.fork), default_branch: 'main'}));
        const size = options.pageSize ?? listed.length;
        const page = Number(url.searchParams.get('page') ?? '1');
        const hasNext = page * size < listed.length;
        return Response.json(listed.slice((page - 1) * size, page * size), {headers: hasNext ? {link: `<${GITHUB_API_URL}${path}?page=${page + 1}>; rel="next"`} : {}});
      }
      const match = /^\/repos\/[^/]+\/([^/]+)(\/.*)?$/.exec(path);
      const repo = match ? byName.get(match[1]) : undefined;
      if (!repo) return new Response('not found', {status: 404});
      if (repo.name === options.brokenRepository) return Response.json({message: 'rate limited'}, {status: 403});
      const rest = match![2] ?? '';
      if (rest === '') return Response.json({default_branch: 'main', pushed_at: '2026-12-01T10:00:00Z', archived: Boolean(repo.archived)});
      if (rest === '/contents/package.json') return repo.dependencies ? new Response(packageJson(repo.dependencies)) : new Response('not found', {status: 404});
      if (rest.startsWith('/contents/')) return new Response('not found', {status: 404});
      if (rest === '/commits') return Response.json(repo.author === null ? [] : [{commit: {author: {name: 'Fictional', email: repo.author ?? 'nobody@example.test'}}}]);
      return new Response('not found', {status: 404});
    }
    if (url.origin === AZURE_DEVOPS_URL) {
      const match = /^\/[^/]+\/[^/]+\/_apis\/git\/repositories(?:\/([^/]+)(\/.*)?)?$/.exec(path);
      if (!match) return new Response('not found', {status: 404});
      if (!match[1]) {
        if (options.listStatus) return new Response('refused', {status: options.listStatus});
        return Response.json({value: repositories.map((repo) => ({name: repo.name, isDisabled: Boolean(repo.archived), isFork: Boolean(repo.fork), defaultBranch: 'refs/heads/main'}))});
      }
      const repo = byName.get(match[1]);
      if (!repo) return new Response('not found', {status: 404});
      const rest = match[2] ?? '';
      if (rest === '') return Response.json({defaultBranch: 'refs/heads/main', isDisabled: Boolean(repo.archived)});
      if (rest === '/pushes') return Response.json({value: repo.author === null ? [] : [{date: '2026-12-01T10:00:00Z', pushedBy: {uniqueName: repo.author ?? 'nobody@example.test'}}]});
      if (rest === '/items') {
        const file = url.searchParams.get('path');
        return file === '/package.json' && repo.dependencies ? new Response(packageJson(repo.dependencies)) : new Response('not found', {status: 404});
      }
    }
    return new Response('not found', {status: 404});
  });
  return {send: send as unknown as typeof fetch, calls};
}
