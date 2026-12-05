import {
  ENTRA_LOGIN_URL,
  ENTRA_MAX_APP_PAGES,
  ENTRA_MAX_SIGN_IN_PAGES,
  FEED_NAME_MAX_LENGTH,
  HTTP_STATUS,
  MICROSOFT_FIRST_PARTY_TENANTS,
  MICROSOFT_GRAPH_SCOPE,
  MICROSOFT_GRAPH_URL,
} from '@/lib/constants';
import {cleanText} from '@/lib/monitoring/feed-values';
import {parseJson, SourceReadError, timedGet, timedRequest} from '@/lib/source-read';

/**
 * [87] The only calls App Register makes to Microsoft, all read-only, as an app registration with client credentials:
 * 1. POST login.microsoftonline.com/{tenant}/oauth2/v2.0/token: an access token for Microsoft Graph (`.default` scope,
 *    so exactly the application permissions an admin consented to).
 * 2. GET graph.microsoft.com/v1.0/servicePrincipals: the tenant's enterprise applications (id, name, owning tenant).
 *    Needs Application.Read.All.
 * 3. GET graph.microsoft.com/v1.0/auditLogs/signIns since a date: successful sign-ins, to count the people per app.
 *    Needs AuditLog.Read.All and an Entra ID P1 or P2 licence; without them only the counts are missing.
 * Each sign-in names a person: only its app id and user id are kept as each page arrives, the user ids only to count
 * distinct people per app in memory; a count per app leaves this module, never who. Paging links are followed only on graph.microsoft.com. Redirects are not
 * followed, every call has a time limit, and the secret and token never appear in an error.
 */

/** An enterprise application as App Register keeps it: its application (client) id and its name. */
export type EntraApp = {entraAppId: string; name: string};
export type EntraSettings = {tenantId: string; clientId: string; clientSecret: string};

const LOGIN_HOST = 'Microsoft sign-in';
const GRAPH_HOST = 'Microsoft Graph';
const GUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SERVICE_PRINCIPAL_TYPE_APPLICATION = 'Application';
const APP_PAGE_SIZE = '999';
const SIGN_IN_PAGE_SIZE = '1000';

export function isGuid(value: unknown): value is string {
  return typeof value === 'string' && GUID_PATTERN.test(value);
}

function graphFailure(status: number, what: string, permission: string): SourceReadError {
  if (status === HTTP_STATUS.unauthorized) {
    return new SourceReadError('Microsoft Graph refused the token: check the app registration and its client secret');
  }
  if (status === HTTP_STATUS.forbidden) {
    return new SourceReadError(`Microsoft Graph refused to list ${what}: grant ${permission} with admin consent`);
  }
  if (status === HTTP_STATUS.tooManyRequests) {
    return new SourceReadError('Microsoft Graph asked App Register to slow down: the next read tries again');
  }
  return new SourceReadError(`Microsoft Graph answered ${status} when listing ${what}`);
}

/** A client-credentials access token for Microsoft Graph. */
export async function entraToken(settings: EntraSettings, send: typeof fetch = fetch): Promise<string> {
  if (!isGuid(settings.tenantId) || !isGuid(settings.clientId)) {
    throw new SourceReadError('The tenant id and client id must be the GUIDs shown on the app registration');
  }
  const form = new URLSearchParams({client_id: settings.clientId, client_secret: settings.clientSecret, scope: MICROSOFT_GRAPH_SCOPE, grant_type: 'client_credentials'});
  const answer = await timedRequest(
    `${ENTRA_LOGIN_URL}/${settings.tenantId}/oauth2/v2.0/token`,
    {method: 'POST', headers: {'content-type': 'application/x-www-form-urlencoded', accept: 'application/json'}, body: form.toString()},
    send,
    LOGIN_HOST,
  );
  if (answer.response.status !== HTTP_STATUS.ok) {
    // Microsoft's error text can echo the client id; only the status is kept.
    throw new SourceReadError(`Microsoft sign-in refused the app registration (${answer.response.status}): check the tenant id, client id and client secret, and that the secret has not expired`);
  }
  const token = (parseJson(await answer.body()) as {access_token?: unknown} | null)?.access_token;
  if (typeof token !== 'string' || token === '') {
    throw new SourceReadError('Microsoft sign-in answered without an access token');
  }
  return token;
}

type PageRules<T> = {
  maxPages: number;
  /** Why a page was refused, by its HTTP status. */
  fail: (status: number) => SourceReadError;
  /** What to say when the list goes on past `maxPages`: nothing from a cut list is used. */
  tooMany: string;
  /** What is kept of each item as soon as its page arrives; the rest of the item is dropped. */
  pick: (item: unknown) => T;
};

/** Every page of a Graph list, following `@odata.nextLink` on Graph only, at most `rules.maxPages`. */
async function graphPages<T>(firstUrl: string, token: string, send: typeof fetch, rules: PageRules<T>): Promise<T[]> {
  const headers = {authorization: `Bearer ${token}`, accept: 'application/json'};
  const items: T[] = [];
  let url: string | null = firstUrl;
  for (let page = 0; url !== null; page += 1) {
    if (page === rules.maxPages) {
      throw new SourceReadError(rules.tooMany);
    }
    const answer = await timedGet(url, headers, send, GRAPH_HOST);
    if (answer.response.status !== HTTP_STATUS.ok) {
      throw rules.fail(answer.response.status);
    }
    const text = await answer.body();
    if (text === null) {
      throw new SourceReadError('A Microsoft Graph page was larger than the read limit');
    }
    const body = parseJson(text) as {value?: unknown; '@odata.nextLink'?: unknown} | null;
    if (!body || !Array.isArray(body.value)) {
      throw new SourceReadError('Microsoft Graph answered in an unexpected shape');
    }
    items.push(...body.value.map(rules.pick));
    const next = body['@odata.nextLink'];
    if (next !== undefined && (typeof next !== 'string' || !next.startsWith(`${MICROSOFT_GRAPH_URL}/`))) {
      throw new SourceReadError('Microsoft Graph sent a paging link to another host: it was not followed');
    }
    url = typeof next === 'string' ? next : null;
  }
  return items;
}

/**
 * The tenant's SaaS apps: enterprise applications (service principals of type Application), less Microsoft's own
 * first-party apps and the tenant's own app registrations (in-house apps, App Register's own registration among them).
 * An entry with a malformed id or no name is skipped; names are cleaned of control characters and cut to length.
 */
export async function listEntraApps(tenantId: string, token: string, send: typeof fetch = fetch): Promise<EntraApp[]> {
  const query = new URLSearchParams({$select: 'appId,displayName,appOwnerOrganizationId,servicePrincipalType', $top: APP_PAGE_SIZE});
  const items = await graphPages(`${MICROSOFT_GRAPH_URL}/v1.0/servicePrincipals?${query}`, token, send, {
    maxPages: ENTRA_MAX_APP_PAGES,
    fail: (status) => graphFailure(status, 'enterprise applications', 'Application.Read.All'),
    tooMany: `Microsoft Graph listed more than ${ENTRA_MAX_APP_PAGES} pages of enterprise applications: nothing was used from a cut list`,
    pick: (item) => item as {appId?: unknown; displayName?: unknown; appOwnerOrganizationId?: unknown; servicePrincipalType?: unknown} | null,
  });
  const excluded = new Set<string>([...MICROSOFT_FIRST_PARTY_TENANTS, tenantId.toLowerCase()]);
  const apps = new Map<string, EntraApp>();
  for (const item of items) {
    const owner = typeof item?.appOwnerOrganizationId === 'string' ? item.appOwnerOrganizationId.toLowerCase() : '';
    const name = typeof item?.displayName === 'string' ? cleanText(item.displayName, FEED_NAME_MAX_LENGTH) : '';
    if (item?.servicePrincipalType !== SERVICE_PRINCIPAL_TYPE_APPLICATION || !isGuid(item.appId) || name === '' || excluded.has(owner)) {
      continue;
    }
    apps.set(item.appId.toLowerCase(), {entraAppId: item.appId.toLowerCase(), name});
  }
  return [...apps.values()];
}

/**
 * How many different people signed in to each app (by application id) since `since`: successful sign-ins only. The
 * user ids are counted here and dropped; nothing about a person is returned.
 */
export async function countEntraSignIns(token: string, since: Date, send: typeof fetch = fetch): Promise<Map<string, number>> {
  // No $select: Graph's sign-in list does not honour it reliably, so each item arrives whole and only its two ids are kept.
  const query = new URLSearchParams({$filter: `createdDateTime ge ${since.toISOString()} and status/errorCode eq 0`, $top: SIGN_IN_PAGE_SIZE});
  const items = await graphPages(`${MICROSOFT_GRAPH_URL}/v1.0/auditLogs/signIns?${query}`, token, send, {
    maxPages: ENTRA_MAX_SIGN_IN_PAGES,
    fail: (status) => graphFailure(status, 'sign-ins', 'AuditLog.Read.All (with an Entra ID P1 or P2 licence)'),
    tooMany: `Too many sign-ins to count this month (more than ${ENTRA_MAX_SIGN_IN_PAGES} pages); earlier counts kept`,
    pick: (item) => {
      const signIn = item as {appId?: unknown; userId?: unknown} | null;
      return {appId: signIn?.appId, userId: signIn?.userId};
    },
  });
  const people = new Map<string, Set<string>>();
  for (const item of items) {
    if (isGuid(item?.appId) && isGuid(item.userId)) {
      const appId = item.appId.toLowerCase();
      const seen = people.get(appId) ?? new Set<string>();
      seen.add(item.userId.toLowerCase());
      people.set(appId, seen);
    }
  }
  return new Map([...people].map(([appId, seen]) => [appId, seen.size]));
}
