import {AZURE_LOGIN_URL, AZURE_MANAGEMENT_URL} from '@/lib/constants';

/**
 * Test-only: a `fetch` that answers like Microsoft sign-in and Azure Resource Graph, and records what it was asked.
 * Fictional tenants, subscriptions and resources only.
 */

export const FAKE_TENANT = '11111111-2222-4333-8444-555555555555';
export const FAKE_CLIENT = '66666666-7777-4888-9999-aaaaaaaaaaaa';
export const FAKE_SECRET = 'Fict~ional.Secret_0123456789abcdefWXYZ';
export const FAKE_SUBSCRIPTION = 'bbbbbbbb-cccc-4ddd-8eee-ffffffffffff';
const ACCESS_TOKEN = 'fictional-arm-access-token';

export type FakeAzure = {
  /** Resource Graph rows, as `resources` answers them (`objectArray`). */
  resources?: Record<string, unknown>[];
  /** Subscriptions the service principal can see; one by default. */
  subscriptions?: {subscriptionId: string; name: string}[];
  /** Sign-in answers 400 with these AADSTS codes. */
  signInErrorCodes?: number[];
  /** Resource Graph answers this status. */
  graphStatus?: number;
  /** Rows per page: more rows than this are answered over several pages with a `$skipToken`. */
  pageSize?: number;
};

export type AzureCall = {url: string; method: string; headers: Record<string, string>; body: string};

/**
 * One App Service row as Resource Graph projects it. The stack is in `siteConfig` by default; with `isInSiteProperties`
 * it is only in the site properties list, as Resource Graph often answers. Tags come as Azure's whole bag.
 */
export function siteRow(
  name: string,
  options: {kind?: string; linuxFxVersion?: string; isInSiteProperties?: boolean; appTag?: string; environmentTag?: string; tags?: Record<string, string>; group?: string} = {},
): Record<string, unknown> {
  const group = options.group ?? 'rg-harbour';
  const fx = options.linuxFxVersion ?? 'NODE|20-lts';
  const tags = {...(options.appTag ? {'app-register': options.appTag} : {}), ...(options.environmentTag ? {environment: options.environmentTag} : {}), ...options.tags};
  return {
    id: `/subscriptions/${FAKE_SUBSCRIPTION}/resourceGroups/${group}/providers/Microsoft.Web/sites/${name}`,
    name,
    type: 'microsoft.web/sites',
    kind: options.kind ?? 'app,linux',
    location: 'uksouth',
    resourceGroup: group,
    subscriptionId: FAKE_SUBSCRIPTION,
    linuxFxVersion: options.isInSiteProperties ? '' : fx,
    windowsFxVersion: '',
    siteProperties: options.isInSiteProperties
      ? [
          {name: 'LinuxFxVersion', value: fx},
          {name: 'WindowsFxVersion', value: null},
        ]
      : null,
    netFrameworkVersion: 'v4.0',
    image: '',
    version: '',
    tags,
  };
}

export function fakeAzure(azure: FakeAzure = {}): {send: typeof fetch; calls: AzureCall[]} {
  const calls: AzureCall[] = [];
  const subscriptions = azure.subscriptions ?? [{subscriptionId: FAKE_SUBSCRIPTION, name: 'Harbour Production'}];
  const pageSize = azure.pageSize ?? 1000;
  const send = async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = String(input);
    const body = typeof init.body === 'string' ? init.body : '';
    calls.push({url, method: init.method ?? 'GET', headers: {...(init.headers as Record<string, string>)}, body});
    if (url.startsWith(`${AZURE_LOGIN_URL}/`)) {
      return azure.signInErrorCodes
        ? Response.json({error: 'invalid_client', error_description: 'AADSTS fictional description', error_codes: azure.signInErrorCodes}, {status: 401})
        : Response.json({token_type: 'Bearer', expires_in: 3599, access_token: ACCESS_TOKEN});
    }
    if (url.startsWith(`${AZURE_MANAGEMENT_URL}/providers/Microsoft.ResourceGraph/resources?`)) {
      if (azure.graphStatus) {
        return Response.json({error: {code: 'AuthorizationFailed'}}, {status: azure.graphStatus});
      }
      if ((init.headers as Record<string, string>).authorization !== `Bearer ${ACCESS_TOKEN}`) {
        return Response.json({error: {code: 'InvalidAuthenticationToken'}}, {status: 401});
      }
      const {query, options} = JSON.parse(body) as {query: string; options: {$skipToken?: string}};
      const rows = query.startsWith('resourcecontainers') ? subscriptions : (azure.resources ?? []);
      const start = Number(options.$skipToken ?? 0);
      const page = rows.slice(start, start + pageSize);
      const next = start + pageSize < rows.length ? String(start + pageSize) : undefined;
      return Response.json({totalRecords: rows.length, count: page.length, data: page, resultTruncated: 'false', ...(next ? {$skipToken: next} : {})});
    }
    throw new Error(`The fake Azure does not answer ${url}`);
  };
  return {send: send as typeof fetch, calls};
}
