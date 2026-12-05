import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe, expect, it, vi} from 'vitest';
import {CONNECTED_SOURCE_KIND, SOURCE_PROVIDER, SOURCE_SYNC_STATUS} from '@/lib/constants';
import type {AzureConnection, ConnectedSource, SourceCredential} from '@/lib/ui/api-client';
import {SourcesAndSyncing} from './SourcesAndSyncing';

vi.mock('../actions', () => ({}));

/**
 * [88] Settings › Sources and syncing as an Admin sees it, drawn from fictional data: AC2 (a failing source leads the
 * page with what is wrong and its fix, the page's one primary action) and AC4 (the MCP server's address and which token).
 */

const NOW = '2026-12-05T09:00:00.000Z';
const ORIGIN = 'https://register.harbour.example';
const DEVOPS_ERROR = 'Azure DevOps refused the token: rotate it in Settings › Sources and syncing';

const source = (fields: Partial<ConnectedSource> & Pick<ConnectedSource, 'id' | 'kind'>): ConnectedSource => ({
  scope: null,
  status: SOURCE_SYNC_STATUS.upToDate,
  lastSyncAt: '2026-12-05T05:18:00.000Z',
  lastFailedAt: null,
  error: null,
  nextRunAt: '2026-12-06T05:17:00.000Z',
  appsFed: 3,
  appsNotUpdated: 0,
  connectedNow: null,
  ...fields,
});

const DEVOPS_TOKEN: SourceCredential = {id: 'cred-devops', provider: SOURCE_PROVIDER.azureDevOps, label: 'Contoso code read', hint: 'WXYZ', isRevoked: false, repositories: 4, createdAt: NOW, updatedAt: NOW};
const AZURE: AzureConnection = {
  tenantId: '11111111-2222-4333-8444-555555555555',
  clientId: '99999999-8888-4777-8666-555555555555',
  hint: 'ABCD',
  connectedAt: NOW,
  updatedAt: NOW,
  lastAttemptAt: '2026-12-05T05:17:00.000Z',
  lastSuccessAt: '2026-12-02T05:17:00.000Z',
  lastError: 'The service principal can see no subscription: give it the Reader role on each subscription to read',
  subscriptionCount: 1,
  skippedCount: 0,
  resourceCount: 2,
  linkedCount: 2,
  unlinked: [],
};

const FAILING = [
  source({id: DEVOPS_TOKEN.id, kind: CONNECTED_SOURCE_KIND.azureDevOps, scope: DEVOPS_TOKEN.label, status: SOURCE_SYNC_STATUS.failing, lastSyncAt: '2026-12-02T05:18:00.000Z', lastFailedAt: '2026-12-05T05:18:00.000Z', error: DEVOPS_ERROR, appsFed: 4, appsNotUpdated: 4}),
  source({id: CONNECTED_SOURCE_KIND.azure, kind: CONNECTED_SOURCE_KIND.azure, scope: AZURE.tenantId, status: SOURCE_SYNC_STATUS.failing, lastSyncAt: AZURE.lastSuccessAt, lastFailedAt: AZURE.lastAttemptAt, error: AZURE.lastError, appsFed: 2, appsNotUpdated: 2}),
];
const ANSWERING = [
  source({id: 'cred-github', kind: CONNECTED_SOURCE_KIND.github, scope: 'Portal repositories'}),
  source({id: CONNECTED_SOURCE_KIND.deployReports, kind: CONNECTED_SOURCE_KIND.deployReports, nextRunAt: null, appsFed: 2}),
  source({id: CONNECTED_SOURCE_KIND.mcp, kind: CONNECTED_SOURCE_KIND.mcp, nextRunAt: null, appsFed: null, connectedNow: 2}),
];

function page(connected: ConnectedSource[], fullSources: {used: number; limit: number} | null = null): string {
  return renderToStaticMarkup(
    createElement(SourcesAndSyncing, {
      connected,
      credentials: [DEVOPS_TOKEN],
      isKeySet: true,
      azure: AZURE,
      entra: {connection: null, isKeySet: true},
      apps: [],
      publicSources: [],
      fullSources,
      origin: ORIGIN,
      now: NOW,
      keys: {
        add: {[SOURCE_PROVIDER.github]: 'key-add-github', [SOURCE_PROVIDER.azureDevOps]: 'key-add-devops'},
        rotate: {[DEVOPS_TOKEN.id]: 'key-rotate'},
        revoke: {[DEVOPS_TOKEN.id]: 'key-revoke'},
        connect: {azure: 'key-azure', entra: 'key-entra'},
        disconnectEntra: 'key-disconnect',
      },
    }),
  );
}

/** The label of every primary button or link shown on the page; a closed dialog (a `<dialog>` without `open`) is not shown. */
const primaryActions = (html: string) =>
  [...html.replace(/<dialog\b(?![^>]*\sopen)[\s\S]*?<\/dialog>/g, '').matchAll(/data-variant="primary"[^>]*>(?:<span[^>]*>)*([^<]+)/g)].map((match) => match[1]);

describe('[88] Settings › Sources and syncing', () => {
  it('AC2: a failing source leads the page with what is wrong and how to fix it, and that fix is the one primary action', () => {
    const html = page([...FAILING, ...ANSWERING], {used: 1, limit: 1});

    const banner = html.indexOf('Azure DevOps (Contoso code read) has not answered since 2 Dec 2026, 05:18 UTC');
    expect(banner).toBeGreaterThanOrEqual(0);
    expect(banner).toBeLessThan(html.indexOf('Connected sources'));
    expect(banner).toBeLessThan(html.indexOf('See the paid plan'));
    expect(html).toContain(`${DEVOPS_ERROR}. 4 applications are not being updated from it. What was read before is kept.`);
    // Each failing source says so; only the first one's fix is primary, never the upgrade card or Connect a source.
    expect(html).toContain('Azure subscriptions has not answered since 2 Dec 2026, 05:17 UTC');
    expect(primaryActions(html)).toEqual(['Replace token']);

    // Nothing failing: Connect a source is the one primary, or the upgrade card's when the plan is full.
    expect(primaryActions(page(ANSWERING))).toEqual(['Connect a source']);
    expect(primaryActions(page(ANSWERING, {used: 1, limit: 1}))).toEqual(['See the paid plan']);
  });

  it("AC4: the AI assistants card shows the MCP server's address on this App Register and which token to use", () => {
    const html = page(ANSWERING);

    expect(html).toContain(`value="${ORIGIN}/api/mcp"`);
    expect(html).toContain('Which token');
    expect(html).toContain('needs no token from you: you approve it in the browser, and it works as you for 60 minutes');
    expect(html).toContain('A client you set up by hand holds an API key instead');
    expect(html).toContain('2 assistants connected now');

    // None connected now: when one last did, never a secret to replace (assistants have none).
    const quiet = page([source({id: CONNECTED_SOURCE_KIND.mcp, kind: CONNECTED_SOURCE_KIND.mcp, status: SOURCE_SYNC_STATUS.notReadYet, lastSyncAt: '2026-12-03T09:00:00.000Z', nextRunAt: null, appsFed: null, connectedNow: 0})]);
    expect(quiet).toContain('None connected');
    expect(quiet).toContain('Last connected 2 days ago');
    expect(quiet).not.toContain('secret was replaced');
    expect(quiet).toContain('0 assistants connected now');
  });
});
