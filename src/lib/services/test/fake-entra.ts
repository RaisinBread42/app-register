import {vi} from 'vitest';
import {ENTRA_LOGIN_URL, MICROSOFT_GRAPH_URL} from '@/lib/constants';

/**
 * Test-only: a fake Microsoft (the sign-in host and Graph) for the [87] Entra ID connector. It answers the
 * client-credentials token, the service principals and the sign-ins, one page each unless `appPages` splits them,
 * and records every call. Fictional tenants, apps and people (example.test) only.
 */

export const TENANT_ID = '11111111-2222-4333-8444-555555555555';
export const CLIENT_ID = '99999999-8888-4777-8666-555555555555';
export const CLIENT_SECRET = 'Fake~Secret.Value_0123456789abcdefWXYZ';
export const ACCESS_TOKEN = 'fake-graph-access-token';
export const FIGMA = 'aaaaaaaa-0000-4000-8000-000000000001';
export const SLACK = 'aaaaaaaa-0000-4000-8000-000000000002';
export const GRAPH_EXPLORER = 'aaaaaaaa-0000-4000-8000-000000000003';
export const OWN_APP = 'aaaaaaaa-0000-4000-8000-000000000004';
const MICROSOFT_SERVICES = 'f8cdef31-a31e-4b4a-93e4-5f571e91255a';
const VENDOR_TENANT = 'bbbbbbbb-0000-4000-8000-00000000000b';

export type FakeServicePrincipal = {appId: string; displayName: string; appOwnerOrganizationId: string; servicePrincipalType: string};
/** A sign-in as Graph answers it: it names the person; only appId and a count may ever leave the connector. */
export type FakeSignIn = {appId: string; userId: string; userPrincipalName: string; userDisplayName: string};

export const servicePrincipal = (appId: string, displayName: string, owner = VENDOR_TENANT): FakeServicePrincipal => ({appId, displayName, appOwnerOrganizationId: owner, servicePrincipalType: 'Application'});

/** Figma and Slack (SaaS), Graph Explorer (Microsoft's own) and the tenant's own registration. */
export const TENANT_APPS: FakeServicePrincipal[] = [
  servicePrincipal(FIGMA, 'Figma'),
  servicePrincipal(SLACK, 'Slack'),
  servicePrincipal(GRAPH_EXPLORER, 'Graph Explorer', MICROSOFT_SERVICES),
  servicePrincipal(OWN_APP, 'App Register connector', TENANT_ID),
  {...servicePrincipal('aaaaaaaa-0000-4000-8000-000000000005', 'A managed identity'), servicePrincipalType: 'ManagedIdentity'},
];

/** `n` people's sign-ins to an app (two each, so counting is by person, not by sign-in). */
export function signIns(appId: string, n: number, from = 0): FakeSignIn[] {
  return Array.from({length: n}, (_, index) => {
    const person = from + index;
    const userId = `cccccccc-0000-4000-8000-${String(person).padStart(12, '0')}`;
    const signIn = {appId, userId, userPrincipalName: `person${person}@example.test`, userDisplayName: `Fictional Person ${person}`};
    return [signIn, signIn];
  }).flat();
}

type Options = {tokenStatus?: number; appsStatus?: number; signInsStatus?: number; nextLink?: string; appPages?: number};

export function fakeEntra(apps: FakeServicePrincipal[], signInList: FakeSignIn[], options: Options = {}) {
  const calls: {method: string; url: string; headers: Record<string, string>; body: string}[] = [];
  const send = vi.fn(async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({method: init?.method ?? 'GET', url, headers: (init?.headers ?? {}) as Record<string, string>, body: String(init?.body ?? '')});
    if (url === `${ENTRA_LOGIN_URL}/${TENANT_ID}/oauth2/v2.0/token`) {
      return options.tokenStatus ? Response.json({error: 'invalid_client', error_description: `AADSTS7000215 for ${CLIENT_ID}`}, {status: options.tokenStatus}) : Response.json({access_token: ACCESS_TOKEN, token_type: 'Bearer'});
    }
    if (url.startsWith(`${MICROSOFT_GRAPH_URL}/v1.0/servicePrincipals`)) {
      if (options.appsStatus) return Response.json({}, {status: options.appsStatus});
      const page = Number(new URL(url).searchParams.get('page') ?? '0');
      const pages = options.appPages ?? 1;
      const size = Math.ceil(apps.length / pages);
      const next = page + 1 < pages ? `${MICROSOFT_GRAPH_URL}/v1.0/servicePrincipals?page=${page + 1}` : options.nextLink;
      return Response.json({value: apps.slice(page * size, (page + 1) * size), ...(next ? {'@odata.nextLink': next} : {})});
    }
    if (url.startsWith(`${MICROSOFT_GRAPH_URL}/v1.0/auditLogs/signIns`)) {
      return options.signInsStatus ? Response.json({}, {status: options.signInsStatus}) : Response.json({value: signInList});
    }
    return new Response('not found', {status: 404});
  });
  return {send: send as unknown as typeof fetch, calls};
}
