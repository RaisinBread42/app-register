import {
  APP_ENVIRONMENT,
  AZURE_APP_TAG,
  AZURE_ENVIRONMENT_TAGS,
  AZURE_ID_MAX_LENGTH,
  AZURE_LOGIN_URL,
  AZURE_MANAGEMENT_URL,
  AZURE_MAX_PAGES,
  AZURE_NAME_MAX_LENGTH,
  AZURE_PAGE_SIZE,
  AZURE_READ_DEADLINE_MS,
  AZURE_RESOURCE_GRAPH_API_VERSION,
  AZURE_RESOURCE_KIND,
  AZURE_TAGS_MAX,
  HTTP_METHOD,
  HTTP_STATUS,
  SOURCE_TIMEOUT_MS,
  type AppEnvironment,
  type AzureResourceKind,
} from '@/lib/constants';
import {parseJson, SourceReadError, timedRequest} from '@/lib/source-read';

/**
 * [86] The only calls App Register makes to Azure, all read-only, as a service principal that should hold the Reader
 * role and nothing else:
 * 1. POST login.microsoftonline.com/{tenant}/oauth2/v2.0/token: a token for Azure Resource Manager (client credentials).
 * 2. POST management.azure.com/providers/Microsoft.ResourceGraph/resources: two Resource Graph queries, across every
 *    subscription the service principal can see: the subscriptions (id and name), then the App Services, Function
 *    Apps, Container Apps and databases with their runtimes and tags, and nothing else. Of the tags, only `app-register`
 *    and the environment are used. Pages are followed up to AZURE_MAX_PAGES; a larger estate is a failure, never a cut list.
 * Redirects are not followed, every call and its body have a time limit and the whole read has AZURE_READ_DEADLINE_MS,
 * the secret never appears in an error, and every value that comes back is checked against its format before it is
 * used: a row that fails is skipped and counted. Text from Azure is only ever looked up in a Map, never as an object key.
 */

export type AzureCredentials = {tenantId: string; clientId: string; clientSecret: string};
export type AzureSubscription = {id: string; name: string};
export type AzureResourceRead = {
  /** In lower case: Azure ids are not case-sensitive. */
  resourceId: string;
  kind: AzureResourceKind;
  name: string;
  resourceGroup: string;
  subscriptionId: string;
  location: string | null;
  /** What it runs, in words ("Node.js 20", "PostgreSQL 16", a container image without its tag), or null when Azure does not say. */
  runtime: string | null;
  environment: AppEnvironment | null;
  /** The `app-register` tag's value: an app's id or exact name. */
  appTag: string | null;
  /** The repository its container image names ("contoso/bookings", or just "bookings"), for matching. */
  repository: string | null;
};
export type AzureRead = {subscriptions: AzureSubscription[]; resources: AzureResourceRead[]; skipped: number};

const LOGIN_HOST = 'Microsoft sign-in';
const GRAPH_HOST = 'Azure Resource Graph';
const SCOPE = `${AZURE_MANAGEMENT_URL}/.default`;
const GRAPH_URL = `${AZURE_MANAGEMENT_URL}/providers/Microsoft.ResourceGraph/resources?api-version=${AZURE_RESOURCE_GRAPH_API_VERSION}`;
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f-\u009f]/;
/** Azure's widest naming rule (Azure SQL databases): any character but < > * % & : \ / ? and control characters, which `text` refuses. */
const RESOURCE_NAME = /^[^<>*%&:\\/?]+$/;
const TOO_LONG = 'Azure took too long to answer: Read now to try again';
const LOCATION = /^[a-z0-9]{1,40}$/;

const TYPE = {
  site: 'microsoft.web/sites',
  containerApp: 'microsoft.app/containerapps',
  sqlDatabase: 'microsoft.sql/servers/databases',
  postgres: 'microsoft.dbforpostgresql/flexibleservers',
  mysql: 'microsoft.dbformysql/flexibleservers',
  cosmos: 'microsoft.documentdb/databaseaccounts',
} as const;
const DATABASE_LABEL = new Map<string, string>([
  [TYPE.sqlDatabase, 'Azure SQL Database'],
  [TYPE.postgres, 'PostgreSQL'],
  [TYPE.mysql, 'MySQL'],
  [TYPE.cosmos, 'Cosmos DB'],
]);
/** The stacks an App Service or Function App names in `linuxFxVersion`, in words. */
const STACK_LABEL = new Map<string, string>([
  ['NODE', 'Node.js'],
  ['PYTHON', 'Python'],
  ['DOTNETCORE', '.NET'],
  ['DOTNET', '.NET'],
  ['DOTNET-ISOLATED', '.NET isolated'],
  ['JAVA', 'Java'],
  ['PHP', 'PHP'],
  ['RUBY', 'Ruby'],
  ['POWERSHELL', 'PowerShell'],
  ['TOMCAT', 'Tomcat'],
  ['JBOSSEAP', 'JBoss EAP'],
]);
const CONTAINER_STACKS = ['DOCKER', 'COMPOSE'];
/** The words people use for each environment, in a tag or at the end of a resource's name. */
const ENVIRONMENT_WORDS = new Map<string, AppEnvironment>([
  ['production', APP_ENVIRONMENT.production],
  ['prod', APP_ENVIRONMENT.production],
  ['prd', APP_ENVIRONMENT.production],
  ['live', APP_ENVIRONMENT.production],
  ['staging', APP_ENVIRONMENT.staging],
  ['stage', APP_ENVIRONMENT.staging],
  ['stg', APP_ENVIRONMENT.staging],
  ['uat', APP_ENVIRONMENT.staging],
  ['preprod', APP_ENVIRONMENT.staging],
  ['development', APP_ENVIRONMENT.development],
  ['dev', APP_ENVIRONMENT.development],
  ['test', APP_ENVIRONMENT.other],
  ['qa', APP_ENVIRONMENT.other],
  ['sandbox', APP_ENVIRONMENT.other],
]);
/** App Service's name/value list of site properties, where Resource Graph often keeps the stack when `siteConfig` is empty. */
const SITE_PROPERTY = {linuxFx: 'linuxfxversion', windowsFx: 'windowsfxversion'} as const;

const SUBSCRIPTIONS_QUERY = "resourcecontainers | where type =~ 'microsoft.resources/subscriptions' | project subscriptionId, name | order by subscriptionId asc";
const RESOURCES_QUERY = [
  'resources',
  `| where type in~ (${Object.values(TYPE).map((type) => `'${type}'`).join(', ')})`,
  `| where not(type =~ '${TYPE.sqlDatabase}' and name =~ 'master')`,
  '| project id, name, type, kind, location, resourceGroup, subscriptionId,',
  '  linuxFxVersion = tostring(properties.siteConfig.linuxFxVersion), windowsFxVersion = tostring(properties.siteConfig.windowsFxVersion),',
  '  siteProperties = properties.siteProperties.properties, netFrameworkVersion = tostring(properties.siteConfig.netFrameworkVersion),',
  '  image = tostring(properties.template.containers[0].image), version = tostring(properties.version), tags',
  '| order by id asc',
].join('\n');

/** Whether a tenant or client id is a GUID (also keeps it from steering the sign-in URL). */
export function isAzureGuid(value: string): boolean {
  return GUID.test(value);
}

/** Microsoft sign-in's AADSTS codes that a person can fix, and how. */
const SIGN_IN_FIXES: Record<number, string> = {
  7000222: 'The client secret has expired: add a new one on the app registration (Certificates & secrets) and paste it here',
  7000215: "Microsoft sign-in refused the client secret: paste the secret's Value, not its Secret ID",
  700016: 'No app registration has this client id in the tenant: check the client id and the tenant id',
  90002: 'Tenant not found: check the tenant id (Microsoft Entra ID › Overview)',
  7000112: 'The app registration is disabled in the tenant: enable it, or connect another one',
};

type Call = (url: string, request: {headers: Record<string, string>; body: string}, hostName: string) => Promise<{status: number; text: string | null}>;

/** One POST and its body, inside what is left of the read's deadline: past it, the read fails as too long. */
function callWithin(deadline: number, send: typeof fetch): Call {
  return async (url, request, hostName) => {
    const left = deadline - Date.now();
    if (left <= 0) {
      throw new SourceReadError(TOO_LONG);
    }
    try {
      const answer = await timedRequest(url, {method: HTTP_METHOD.post, ...request}, send, hostName, undefined, Math.min(SOURCE_TIMEOUT_MS, left));
      return {status: answer.response.status, text: await answer.body()};
    } catch (error: unknown) {
      throw Date.now() >= deadline ? new SourceReadError(TOO_LONG) : error;
    }
  };
}

async function signIn(credentials: AzureCredentials, call: Call): Promise<string> {
  if (!isAzureGuid(credentials.tenantId) || !isAzureGuid(credentials.clientId)) {
    throw new SourceReadError('The tenant id and client id must be GUIDs');
  }
  const body = new URLSearchParams({grant_type: 'client_credentials', client_id: credentials.clientId, client_secret: credentials.clientSecret, scope: SCOPE});
  const answer = await call(
    `${AZURE_LOGIN_URL}/${credentials.tenantId}/oauth2/v2.0/token`,
    {headers: {'content-type': 'application/x-www-form-urlencoded', accept: 'application/json'}, body: body.toString()},
    LOGIN_HOST,
  );
  const json = parseJson(answer.text) as {access_token?: unknown; error_codes?: unknown} | null;
  if (answer.status === HTTP_STATUS.ok && typeof json?.access_token === 'string' && json.access_token !== '') {
    return json.access_token;
  }
  const codes = Array.isArray(json?.error_codes) ? json.error_codes.filter((code): code is number => Number.isInteger(code)) : [];
  const fix = codes.map((code) => SIGN_IN_FIXES[code]).find(Boolean);
  if (fix) {
    throw new SourceReadError(fix);
  }
  const code = codes.length ? ` (AADSTS${codes[0]})` : ` (${answer.status})`;
  throw new SourceReadError(`Microsoft sign-in refused the service principal${code}: check the tenant id, client id and secret`);
}

function graphFailure(status: number): SourceReadError {
  if (status === HTTP_STATUS.unauthorized || (status >= 300 && status < 400)) {
    return new SourceReadError('Azure refused the sign-in token: connect Azure again in Settings › Monitoring sources');
  }
  if (status === HTTP_STATUS.forbidden) {
    return new SourceReadError('Azure refused to list resources: give the service principal the Reader role on the subscriptions to read');
  }
  if (status === HTTP_STATUS.tooManyRequests) {
    return new SourceReadError('Azure is limiting how often Resource Graph is read: it is read again at the next run');
  }
  return new SourceReadError(`Azure Resource Graph answered ${status}`);
}

/** Every row of one Resource Graph query, page after page. */
async function query(accessToken: string, text: string, call: Call): Promise<unknown[]> {
  const rows: unknown[] = [];
  let skipToken: string | undefined;
  for (let page = 0; page < AZURE_MAX_PAGES; page += 1) {
    const options = {$top: AZURE_PAGE_SIZE, resultFormat: 'objectArray', ...(skipToken ? {$skipToken: skipToken} : {})};
    const answer = await call(
      GRAPH_URL,
      {headers: {authorization: `Bearer ${accessToken}`, 'content-type': 'application/json', accept: 'application/json'}, body: JSON.stringify({query: text, options})},
      GRAPH_HOST,
    );
    if (answer.status !== HTTP_STATUS.ok) {
      throw graphFailure(answer.status);
    }
    const json = parseJson(answer.text) as {data?: unknown; $skipToken?: unknown} | null;
    if (!json || !Array.isArray(json.data)) {
      throw new SourceReadError('Azure Resource Graph answered in an unexpected shape');
    }
    rows.push(...json.data);
    if (typeof json.$skipToken !== 'string' || json.$skipToken === '') {
      return rows;
    }
    skipToken = json.$skipToken;
  }
  throw new SourceReadError(`Azure listed more than ${AZURE_MAX_PAGES * AZURE_PAGE_SIZE} resources: nothing was read this time`);
}

/** Text from Azure, or null when it is missing, too long or holds control characters. */
function text(value: unknown, max = AZURE_NAME_MAX_LENGTH): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed !== '' && trimmed.length <= max && !CONTROL_CHARACTERS.test(trimmed) ? trimmed : null;
}

/** A container image without its tag or digest: a new tag is a deploy, not a runtime change. */
function imageName(image: string): string | null {
  const withoutDigest = image.split('@')[0];
  const lastSlash = withoutDigest.lastIndexOf('/');
  const colon = withoutDigest.indexOf(':', lastSlash + 1);
  return text(colon === -1 ? withoutDigest : withoutDigest.slice(0, colon));
}

/** "NODE|20-lts" reads "Node.js 20"; "DOCKER|ghcr.io/contoso/bookings:412" reads as its image, without the tag. */
function stackRuntime(fx: string): string | null {
  const [stack, version = ''] = fx.split('|');
  if (CONTAINER_STACKS.includes(stack.toUpperCase())) {
    return imageName(version);
  }
  const label = STACK_LABEL.get(stack.toUpperCase()) ?? stack;
  return text(`${label} ${version.split('-')[0]}`.trim());
}

/** A resource's tags by lower-case name (Azure's tag names are not case-sensitive); none when the bag is not one Azure could answer. */
function tagsOf(value: unknown): Map<string, string> {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length > AZURE_TAGS_MAX) {
    return new Map();
  }
  return new Map(
    Object.entries(value).flatMap(([name, tagValue]) => {
      const checked = text(tagValue);
      return checked ? [[name.toLowerCase(), checked] as const] : [];
    }),
  );
}

/** One entry of App Service's site properties list (`[{name, value}]`), by its name in lower case. */
function siteProperty(list: unknown, name: string): string | null {
  if (!Array.isArray(list)) {
    return null;
  }
  const entry = list.slice(0, AZURE_TAGS_MAX).find((item) => typeof item?.name === 'string' && item.name.toLowerCase() === name);
  return text(entry?.value);
}

/** The repository a container image names: its path without the registry and the tag. */
function imageRepository(image: string | null): string | null {
  if (!image) {
    return null;
  }
  const parts = image.split('@')[0].split('/');
  const path = (parts.length > 1 && /[.:]/.test(parts[0]) ? parts.slice(1) : parts).join('/');
  return text(path.split(':')[0].toLowerCase());
}

/** Naming-convention prefixes ("func-quay-tracker"), left out when a resource's name is matched to an app's. */
const NAME_PREFIXES = ['app', 'func', 'fn', 'ca', 'web', 'sql', 'sqldb', 'psql', 'mysql', 'cosmos'];

/** A name as letters and digits in lower case, so "Harbour Bookings" and "harbour-bookings" compare equal. */
export function nameKey(name: string): string {
  return name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
}

/** A resource's name without a naming-convention prefix or an environment suffix ("func-quay-tracker-prod" → "quay-tracker"). */
export function resourceBaseName(name: string): string {
  const parts = name.toLowerCase().split(/[-_.]/).filter(Boolean);
  if (parts.length > 1 && ENVIRONMENT_WORDS.has(parts[parts.length - 1])) {
    parts.pop();
  }
  if (parts.length > 1 && NAME_PREFIXES.includes(parts[0])) {
    parts.shift();
  }
  return parts.join('-');
}

/** The key a resource's name is matched on: its base name as letters and digits ("func-quay-tracker-prod" → "quaytracker"). */
export function resourceNameKey(name: string): string {
  return nameKey(resourceBaseName(name));
}

function environmentOf(environmentTag: string | null, name: string): AppEnvironment | null {
  const fromTag = environmentTag ? ENVIRONMENT_WORDS.get(environmentTag.toLowerCase()) : undefined;
  return fromTag ?? ENVIRONMENT_WORDS.get(name.toLowerCase().split(/[-_]/).pop() ?? '') ?? null;
}

/** One Resource Graph row, checked value by value; null when it is not one App Register can use. */
export function resourceOf(row: unknown): AzureResourceRead | null {
  const value = (row ?? {}) as Record<string, unknown>;
  const id = text(value.id, AZURE_ID_MAX_LENGTH)?.toLowerCase();
  const name = text(value.name);
  const type = text(value.type)?.toLowerCase();
  const subscriptionId = text(value.subscriptionId);
  const resourceGroup = text(value.resourceGroup);
  if (!id?.startsWith('/subscriptions/') || !name || !RESOURCE_NAME.test(name) || !type || !subscriptionId || !isAzureGuid(subscriptionId) || !resourceGroup || !RESOURCE_NAME.test(resourceGroup)) {
    return null;
  }
  const kindText = text(value.kind)?.toLowerCase() ?? '';
  const fx =
    text(value.linuxFxVersion) ??
    text(value.windowsFxVersion) ??
    siteProperty(value.siteProperties, SITE_PROPERTY.linuxFx) ??
    siteProperty(value.siteProperties, SITE_PROPERTY.windowsFx);
  const image = type === TYPE.containerApp ? text(value.image) : fx && CONTAINER_STACKS.includes(fx.split('|')[0].toUpperCase()) ? text(fx.split('|')[1]) : null;
  const dotnet = text(value.netFrameworkVersion);
  const version = text(value.version);
  let kind: AzureResourceKind;
  let runtime: string | null;
  if (type === TYPE.site) {
    kind = kindText.includes('functionapp') ? AZURE_RESOURCE_KIND.functionApp : AZURE_RESOURCE_KIND.appService;
    // A Windows app always names a .NET Framework (v4.0 by default, whatever it runs): only .NET 5 and later say something.
    runtime = fx ? stackRuntime(fx) : dotnet && /^v([5-9]|\d{2,})\./.test(dotnet) ? `.NET ${dotnet.slice(1)}` : null;
  } else if (type === TYPE.containerApp) {
    kind = AZURE_RESOURCE_KIND.containerApp;
    runtime = image ? imageName(image) : null;
  } else if (DATABASE_LABEL.has(type)) {
    const label = DATABASE_LABEL.get(type)!;
    kind = AZURE_RESOURCE_KIND.database;
    runtime = text(version ? `${label} ${version}` : label);
  } else {
    return null;
  }
  const location = text(value.location)?.toLowerCase() ?? null;
  const tags = tagsOf(value.tags);
  return {
    resourceId: id,
    kind,
    name,
    resourceGroup,
    subscriptionId: subscriptionId.toLowerCase(),
    location: location && LOCATION.test(location) ? location : null,
    runtime,
    environment: environmentOf(AZURE_ENVIRONMENT_TAGS.map((tagName) => tags.get(tagName)).find(Boolean) ?? null, name),
    appTag: tags.get(AZURE_APP_TAG) ?? null,
    repository: imageRepository(image),
  };
}

/** Signs in as the service principal and reads the subscriptions it can see, then their resources, all before the deadline. */
export async function readAzure(credentials: AzureCredentials, send: typeof fetch = fetch, deadline = Date.now() + AZURE_READ_DEADLINE_MS): Promise<AzureRead> {
  const call = callWithin(deadline, send);
  const accessToken = await signIn(credentials, call);
  const subscriptions = (await query(accessToken, SUBSCRIPTIONS_QUERY, call)).flatMap((row) => {
    const value = (row ?? {}) as Record<string, unknown>;
    const id = text(value.subscriptionId);
    const name = text(value.name);
    return id && isAzureGuid(id) && name ? [{id: id.toLowerCase(), name}] : [];
  });
  // No subscription is no access, never "nothing found": Resource Graph answers an empty list when it may read nothing.
  if (subscriptions.length === 0) {
    throw new SourceReadError('The service principal can see no subscription: give it the Reader role on each subscription to read');
  }
  const rows = await query(accessToken, RESOURCES_QUERY, call);
  // One row per resource, even if an answer lists one twice.
  const byId = new Map(rows.map(resourceOf).flatMap((resource) => (resource ? [[resource.resourceId, resource] as const] : [])));
  const resources = [...byId.values()];
  return {subscriptions, resources, skipped: rows.length - resources.length};
}
