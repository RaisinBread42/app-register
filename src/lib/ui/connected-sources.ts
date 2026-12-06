import {CODE_LINK_RETRY_DAYS, CONNECTED_SOURCE_KIND, MCP_PATH, SOURCE_SYNC_STATUS, SOURCE_SYNC_STATUSES, type ConnectedSourceKind, type SourceSyncStatus} from '@/lib/constants';
import type {AppsNamed, ConnectedSource} from './api-client';
import {formatDateTime, timeAgo} from './register-view';

/**
 * [88] What Settings › Sources and syncing says about each connected source: its name, what it reads, how its last read
 * went, when it runs next and how many applications it feeds. Pass the page's `now` from the server, so the server and
 * the browser draw the same words.
 */

type BadgeVariant = 'green' | 'warning' | 'error' | 'neutral';

export const SOURCE_COPY: Record<ConnectedSourceKind, {name: string; reads: string}> = {
  // [143] Each application's Code link says which repository: no application is linked one by one.
  [CONNECTED_SOURCE_KIND.github]: {name: 'GitHub', reads: "The repository in each application's Code link, and its package file. Each application needs its Code link."},
  [CONNECTED_SOURCE_KIND.azureDevOps]: {name: 'Azure DevOps', reads: "The repository in each application's Code link, and its package file. Each application needs its Code link."},
  [CONNECTED_SOURCE_KIND.azure]: {name: 'Azure subscriptions', reads: 'App Services, Function Apps, Container Apps, databases and their runtimes'},
  [CONNECTED_SOURCE_KIND.entra]: {name: 'Microsoft Entra ID', reads: 'SaaS apps staff sign in to, and how many people use each'},
  [CONNECTED_SOURCE_KIND.deployReports]: {name: 'Deploy reports', reads: 'What each deploy shipped: packages, version and commit'},
  [CONNECTED_SOURCE_KIND.mcp]: {name: 'AI assistants (MCP)', reads: 'Nothing: the assistants you approve read the register'},
};

const STATUS_BADGE: Record<SourceSyncStatus, {label: string; variant: BadgeVariant}> = {
  [SOURCE_SYNC_STATUS.upToDate]: {label: 'Up to date', variant: 'green'},
  [SOURCE_SYNC_STATUS.partial]: {label: 'Partly read', variant: 'warning'},
  [SOURCE_SYNC_STATUS.failing]: {label: 'Failing', variant: 'error'},
  [SOURCE_SYNC_STATUS.notReadYet]: {label: 'Not read yet', variant: 'neutral'},
};

/** Deploy reports and assistants are not read by App Register: they come to it, so their badges and lines say so. */
const OWN_BADGE: Partial<Record<ConnectedSourceKind, Partial<Record<SourceSyncStatus, string>>>> = {
  [CONNECTED_SOURCE_KIND.deployReports]: {[SOURCE_SYNC_STATUS.upToDate]: 'Receiving', [SOURCE_SYNC_STATUS.notReadYet]: 'No report yet'},
  [CONNECTED_SOURCE_KIND.mcp]: {[SOURCE_SYNC_STATUS.upToDate]: 'Connected', [SOURCE_SYNC_STATUS.notReadYet]: 'None connected'},
};
const LAST_ANSWER: Partial<Record<ConnectedSourceKind, string>> = {
  [CONNECTED_SOURCE_KIND.deployReports]: 'Last report',
  [CONNECTED_SOURCE_KIND.mcp]: 'Last connected',
};
/** What to do when nothing has come yet: there is no secret to replace, only a step or an assistant to add. */
const NOTHING_YET: Partial<Record<ConnectedSourceKind, string>> = {
  [CONNECTED_SOURCE_KIND.deployReports]: 'Add the deploy step below to a pipeline',
  [CONNECTED_SOURCE_KIND.mcp]: 'Connect one with the card below',
};

const TIME_FORMAT = new Intl.DateTimeFormat('en-GB', {hour: '2-digit', minute: '2-digit', timeZone: 'UTC'});

const plural = (count: number, one: string) => `${count} ${one}${count === 1 ? '' : 's'}`;
const sentenceStart = (words: string) => `${words.charAt(0).toUpperCase()}${words.slice(1)}`;
/** GitHub and Azure DevOps: one source per token, fixed with a new token. */
export const isCodeHost = (kind: ConnectedSourceKind) => kind === CONNECTED_SOURCE_KIND.github || kind === CONNECTED_SOURCE_KIND.azureDevOps;

/** Under the name: the token's label, or the tenant of Azure or Entra ID. */
export function sourceScope(source: Pick<ConnectedSource, 'kind' | 'scope'>): string | null {
  if (source.scope === null) {
    return null;
  }
  return isCodeHost(source.kind) ? source.scope : `Tenant ${source.scope}`;
}

export function statusBadge(source: Pick<ConnectedSource, 'kind' | 'status'>): {label: string; variant: BadgeVariant} {
  const badge = STATUS_BADGE[source.status];
  return {label: OWN_BADGE[source.kind]?.[source.status] ?? badge.label, variant: badge.variant};
}

/** Under the badge: when it failed, when it last answered, or that it never has. */
export function statusLine(source: ConnectedSource, now: Date): string {
  const answered = source.lastSyncAt ? `${LAST_ANSWER[source.kind] ?? 'Last synced'} ${timeAgo(source.lastSyncAt, now)}` : null;
  if (source.status === SOURCE_SYNC_STATUS.failing) {
    return source.lastFailedAt ? `${source.isRevoked ? 'Revoked' : 'Failed'} ${timeAgo(source.lastFailedAt, now)}` : 'The last read failed';
  }
  if (source.status === SOURCE_SYNC_STATUS.partial) {
    return [`Partly read: ${source.error}`, answered].filter(Boolean).join(' · ');
  }
  const nothingYet = NOTHING_YET[source.kind];
  if (source.status === SOURCE_SYNC_STATUS.notReadYet && nothingYet) {
    return answered ?? nothingYet;
  }
  if (source.status === SOURCE_SYNC_STATUS.notReadYet && isCodeHost(source.kind)) {
    return tokenNotReadLine(source, answered);
  }
  if (source.status === SOURCE_SYNC_STATUS.notReadYet) {
    // A connection that answered before and is not read yet had its secret replaced since.
    return answered ? `Not read since the secret was replaced · ${answered.toLowerCase()}` : 'Never answered yet';
  }
  return answered ?? '';
}

/** A token not read yet: some of its repositories, or none of them since it answered before, so since it was replaced. */
function tokenNotReadLine(source: ConnectedSource, answered: string | null): string {
  const repositories = source.repositories ?? 0;
  const notRead = source.repositoriesNotRead ?? 0;
  if (notRead < repositories) {
    return [`${notRead} of ${repositories} repositories not read yet`, answered].filter(Boolean).join(' · ');
  }
  return answered ? `Not read since the token was replaced · ${answered.toLowerCase()}` : 'Never answered yet';
}

/** "in 54 min", "today, 05:17" or "tomorrow, 05:17" (UTC): the daily job is never more than a day away. */
function untilRun(iso: string, now: Date): string {
  const at = new Date(iso);
  const minutes = Math.ceil((at.getTime() - now.getTime()) / 60_000);
  if (minutes < 60) {
    return `in ${Math.max(minutes, 1)} min`;
  }
  return `${at.getUTCDate() === now.getUTCDate() ? 'today' : 'tomorrow'}, ${TIME_FORMAT.format(at)} UTC`;
}

/** The Next run column: the daily job (a failing source is tried again then), or how a source that comes to App Register is updated. */
export function nextRunLine(source: ConnectedSource, now: Date): string {
  if (source.kind === CONNECTED_SOURCE_KIND.deployReports) {
    return 'On every deploy';
  }
  if (source.kind === CONNECTED_SOURCE_KIND.mcp) {
    return 'When an assistant asks';
  }
  if (!source.nextRunAt) {
    return '—';
  }
  const when = untilRun(source.nextRunAt, now);
  return source.status === SOURCE_SYNC_STATUS.failing ? `Tries again ${when}` : sentenceStart(when);
}

/** The Feeds column: applications linked to it through repositories, resources, Entra ID apps or deploy reports. */
export function feedsLine(source: Pick<ConnectedSource, 'appsFed'>): string {
  if (source.appsFed === null) {
    return 'Not linked to applications';
  }
  return source.appsFed === 0 ? 'No application yet' : plural(source.appsFed, 'application');
}

/** "Harbour Bookings, Crew Rota and 3 more": the names shown, and how many more there are. */
function namesLine({total, names}: AppsNamed): string {
  return total > names.length ? `${names.join(', ')} and ${total - names.length} more` : names.join(', ');
}

/**
 * [143] Under a code host's Feeds: the active applications it cannot read, by name, and when their Code links are tried
 * again. Their Code link names a repository no connected token can read, or they have code and no Code link at all.
 * Empty for every other source, and when there are none.
 */
export function codeLinkLines(source: Pick<ConnectedSource, 'codeLinksNotRead' | 'codeLinksMissing'>): string[] {
  const {codeLinksNotRead: notRead, codeLinksMissing: missing} = source;
  return [
    ...(notRead && notRead.total > 0
      ? [`${plural(notRead.total, 'Code link')} no connected token can read: ${namesLine(notRead)}`, `Tried again every ${CODE_LINK_RETRY_DAYS} days and when a token is added, or at once with Check now`]
      : []),
    ...(missing && missing.total > 0 ? [`${plural(missing.total, 'application')} with no Code link: ${namesLine(missing)}`] : []),
  ];
}

/** "6 sources · 4 up to date · 1 failing · 1 not read yet": the statuses there are, in a fixed order. */
export function sourcesSummary(sources: Pick<ConnectedSource, 'status'>[]): string {
  const counts = SOURCE_SYNC_STATUSES.map((status) => ({status, count: sources.filter((source) => source.status === status).length}))
    .filter(({count}) => count > 0)
    .map(({status, count}) => `${count} ${STATUS_BADGE[status].label.toLowerCase()}`);
  return [plural(sources.length, 'source'), ...counts].join(' · ');
}

/** The failing banner's title: since when it has not answered, that it never has, or that it was revoked. A token is named by its label. */
export function failingTitle(source: ConnectedSource): string {
  const name = isCodeHost(source.kind) && source.scope ? `${SOURCE_COPY[source.kind].name} (${source.scope})` : SOURCE_COPY[source.kind].name;
  if (source.isRevoked) {
    return `${name} was revoked, but applications still use it`;
  }
  return source.lastSyncAt ? `${name} has not answered since ${formatDateTime(source.lastSyncAt)}` : `${name} could not be read`;
}

/** What is wrong (the connector's message says how to fix it), what it costs, and that nothing read before is lost. */
export function failingDescription(source: ConnectedSource): string {
  const notUpdated = source.appsNotUpdated === 0 ? 'No application is linked to it yet.' : `${plural(source.appsNotUpdated, 'application')} ${source.appsNotUpdated === 1 ? 'is' : 'are'} not being updated from it.`;
  const kept = source.lastSyncAt ? ' What was read before is kept.' : '';
  return `${source.error ?? 'The last read failed'}. ${notUpdated}${kept}`;
}

/** A failing source with a fix on this page (a new token or secret). A revoked token has none: [143] a token that can read each Code link is added, and the next read links it. */
export const isFixable = (source: Pick<ConnectedSource, 'status' | 'isRevoked'>) => source.status === SOURCE_SYNC_STATUS.failing && !source.isRevoked;

/** The fix, the page's one primary action: a new token for a code host, a new secret for Azure or Entra ID. */
export function fixLabel(kind: ConnectedSourceKind): string {
  return isCodeHost(kind) ? 'Replace token' : 'Replace secret';
}

/** The MCP server's address, from this App Register's own address. */
export function mcpServerUrl(origin: string): string {
  return `${origin}${MCP_PATH}`;
}
