import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe, expect, it, vi} from 'vitest';
import {CONNECTED_SOURCE_KIND, SOURCE_PROVIDER, SOURCE_SYNC_STATUS} from '@/lib/constants';
import type {AzureConnection, ConnectedSource, EntraConnection, SourceCredential} from '@/lib/ui/api-client';
import {nextRunLine} from '@/lib/ui/connected-sources';
import {SourcesAndSyncing} from './SourcesAndSyncing';

vi.mock('../actions', () => ({}));

/** [88] Adversarial: the one-primary rule on Sources and syncing in every state combination, and the Next run words. Fictional data only. */

const NOW = '2026-12-05T09:00:00.000Z';
const TENANT = '11111111-2222-4333-8444-555555555555';
const CLIENT = '99999999-8888-4777-8666-555555555555';

const source = (fields: Partial<ConnectedSource> & Pick<ConnectedSource, 'id' | 'kind'>): ConnectedSource => ({
  scope: null,
  status: SOURCE_SYNC_STATUS.upToDate,
  lastSyncAt: '2026-12-05T05:18:00.000Z',
  lastFailedAt: null,
  error: null,
  nextRunAt: '2026-12-06T05:17:00.000Z',
  appsFed: 1,
  appsNotUpdated: 0,
  connectedNow: null,
  repositories: null,
  repositoriesNotRead: null,
  isRevoked: false,
  codeLinksNotRead: null,
  codeLinksMissing: null,
  ...fields,
});
const failing = {status: SOURCE_SYNC_STATUS.failing, lastFailedAt: '2026-12-05T05:18:00.000Z', error: 'Fictional failure: fix it', appsNotUpdated: 1};

const TOKEN: SourceCredential = {id: 'cred-github', provider: SOURCE_PROVIDER.github, label: 'Portal token', hint: 'WXYZ', isRevoked: false, repositories: 1, organization: null, project: null, createdAt: NOW, updatedAt: NOW};
const AZURE: AzureConnection = {
  tenantId: TENANT,
  clientId: CLIENT,
  hint: 'ABCD',
  connectedAt: NOW,
  updatedAt: NOW,
  lastAttemptAt: '2026-12-05T05:17:00.000Z',
  lastSuccessAt: null,
  lastError: 'Fictional failure: fix it',
  subscriptionCount: null,
  skippedCount: null,
  resourceCount: 0,
  linkedCount: 0,
  unlinked: [],
};
const ENTRA = {
  tenantId: TENANT,
  clientId: CLIENT,
  hint: 'EFGH',
  isConnected: true,
  lastAttemptAt: '2026-12-05T05:17:00.000Z',
  lastSuccessAt: '2026-12-04T05:17:00.000Z',
  lastError: 'Fictional failure: fix it',
  signInsCountedAt: null,
  signInsError: null,
  credentialsChangedAt: null,
  apps: 0,
  appsInRegister: 0,
} as unknown as EntraConnection;
/** [88] Review round 1: Entra ID's secret replaced since its last good read, so Check now is the page's one primary. */
const ENTRA_REPLACED = {...ENTRA, lastError: null, credentialsChangedAt: '2026-12-05T08:30:00.000Z'} as unknown as EntraConnection;
const QUIET = [
  source({id: CONNECTED_SOURCE_KIND.deployReports, kind: CONNECTED_SOURCE_KIND.deployReports, status: SOURCE_SYNC_STATUS.notReadYet, lastSyncAt: null, nextRunAt: null, appsFed: 0}),
  source({id: CONNECTED_SOURCE_KIND.mcp, kind: CONNECTED_SOURCE_KIND.mcp, status: SOURCE_SYNC_STATUS.notReadYet, lastSyncAt: null, nextRunAt: null, appsFed: null, connectedNow: 0}),
];

function page(connected: ConnectedSource[], options: {fullSources?: {used: number; limit: number} | null; entra?: EntraConnection | null} = {}): string {
  return renderToStaticMarkup(
    createElement(SourcesAndSyncing, {
      connected,
      credentials: [TOKEN],
      isKeySet: true,
      azure: AZURE,
      entra: {connection: options.entra ?? null, isKeySet: true},
      apps: [],
      publicSources: [],
      fullSources: options.fullSources ?? null,
      origin: 'https://register.harbour.example',
      now: NOW,
      keys: {
        add: {[SOURCE_PROVIDER.github]: 'key-add-github', [SOURCE_PROVIDER.azureDevOps]: 'key-add-devops'},
        rotate: {[TOKEN.id]: 'key-rotate'},
        revoke: {[TOKEN.id]: 'key-revoke'},
        connect: {azure: 'key-azure', entra: 'key-entra'},
        disconnectEntra: 'key-disconnect',
      },
    }),
  );
}

/** The label of every primary button or link shown; a closed dialog is not shown. */
const primaryActions = (html: string) =>
  [...html.replace(/<dialog\b(?![^>]*\sopen)[\s\S]*?<\/dialog>/g, '').matchAll(/data-variant="primary"[^>]*>(?:<span[^>]*>)*([^<]+)/g)].map((match) => match[1]);

describe('[88] adversarial: Sources and syncing', () => {
  it('ADV88-U1 holds: exactly one primary in every state: several failing with the plan full, Entra ID failing alone, partly read, nothing connected, a secret replaced, a revoked token', () => {
    const all = [
      source({id: TOKEN.id, kind: CONNECTED_SOURCE_KIND.github, scope: TOKEN.label, ...failing}),
      source({id: CONNECTED_SOURCE_KIND.azure, kind: CONNECTED_SOURCE_KIND.azure, scope: TENANT, ...failing}),
      source({id: CONNECTED_SOURCE_KIND.entra, kind: CONNECTED_SOURCE_KIND.entra, scope: TENANT, ...failing}),
      ...QUIET,
    ];
    expect(primaryActions(page(all, {fullSources: {used: 1, limit: 1}, entra: ENTRA}))).toEqual(['Replace token']);
    const entraOnly = [source({id: CONNECTED_SOURCE_KIND.entra, kind: CONNECTED_SOURCE_KIND.entra, scope: TENANT, ...failing}), ...QUIET];
    expect(primaryActions(page(entraOnly, {fullSources: {used: 1, limit: 1}, entra: ENTRA}))).toEqual(['Replace secret']);
    const partly = [source({id: CONNECTED_SOURCE_KIND.entra, kind: CONNECTED_SOURCE_KIND.entra, scope: TENANT, status: SOURCE_SYNC_STATUS.partial, error: 'Sign-ins could not be counted'}), ...QUIET];
    expect(primaryActions(page(partly, {entra: ENTRA}))).toEqual(['Connect a source']);
    expect(primaryActions(page(QUIET))).toEqual(['Connect a source']);

    // Review round 1: Entra ID not read since its secret was replaced: its Check now outranks Connect a source and the
    // upgrade card, but never a failing source's fix.
    const replaced = [source({id: CONNECTED_SOURCE_KIND.entra, kind: CONNECTED_SOURCE_KIND.entra, scope: TENANT, status: SOURCE_SYNC_STATUS.notReadYet}), ...QUIET];
    expect(primaryActions(page(replaced, {entra: ENTRA_REPLACED}))).toEqual(['Check now']);
    expect(primaryActions(page(replaced, {fullSources: {used: 1, limit: 1}, entra: ENTRA_REPLACED}))).toEqual(['Check now']);
    const tokenFailing = [source({id: TOKEN.id, kind: CONNECTED_SOURCE_KIND.github, scope: TOKEN.label, ...failing}), ...replaced];
    expect(primaryActions(page(tokenFailing, {entra: ENTRA_REPLACED}))).toEqual(['Replace token']);

    // A revoked token still used has no fix on this page: the next failing source's fix leads, else Connect a source.
    const revoked = source({id: 'cred-revoked', kind: CONNECTED_SOURCE_KIND.github, scope: 'Old token', ...failing, nextRunAt: null, isRevoked: true});
    expect(primaryActions(page([revoked, source({id: CONNECTED_SOURCE_KIND.azure, kind: CONNECTED_SOURCE_KIND.azure, scope: TENANT, ...failing}), ...QUIET]))).toEqual(['Replace secret']);
    expect(primaryActions(page([revoked, ...QUIET]))).toEqual(['Connect a source']);
  });

  it('ADV88-U2 holds: Next run words at the boundary, over midnight UTC and for a failing source', () => {
    const run = (nextRunAt: string, status: ConnectedSource['status'] = SOURCE_SYNC_STATUS.upToDate) => source({id: 'x', kind: CONNECTED_SOURCE_KIND.github, status, nextRunAt});
    expect(nextRunLine(run('2026-12-05T05:17:00.000Z'), new Date('2026-12-05T05:16:59.000Z'))).toBe('In 1 min');
    expect(nextRunLine(run('2026-12-05T05:17:00.000Z'), new Date('2026-12-05T00:00:00.000Z'))).toBe('Today, 05:17 UTC');
    expect(nextRunLine(run('2027-01-01T05:17:00.000Z'), new Date('2026-12-31T23:30:00.000Z'))).toBe('Tomorrow, 05:17 UTC');
    expect(nextRunLine(run('2026-12-06T05:17:00.000Z', SOURCE_SYNC_STATUS.failing), new Date(NOW))).toBe('Tries again tomorrow, 05:17 UTC');
  });
});
