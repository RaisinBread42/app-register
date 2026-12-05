import {BlockList, isIP} from 'node:net';
import {and, eq, sql} from 'drizzle-orm';
import {
  API_HEADER,
  FAVICON_PATH,
  ICON_ANSWER_TYPES,
  ICON_FAILURE,
  ICON_FETCH_AGAIN_AFTER_MS,
  ICON_FETCH_TIMEOUT_MS,
  ICON_HEAD_MAX_BYTES,
  ICON_MAX_BYTES,
  ICON_MAX_REDIRECTS,
  ICON_TYPE,
  WEB_PROTOCOLS,
  type IconFailure,
  type IconType,
} from '@/lib/constants';
import {readBytesUpTo} from '@/lib/capped-body';
import type {AppDatabase} from '@/lib/db/client';
import {isUuid} from '@/lib/db/ids';
import {appIcons, apps} from '@/lib/db/schema';
import type {RecordChange} from './agent-connections';
import {activeAppsIn, lockActiveApp} from './app-scope';
import {NotFoundError, ValidationError} from './errors';
import {nodeIconNetwork, whenAborted, type IconNetwork} from './icon-network';

/**
 * [80] An application's icon, fetched from its own website (no outside favicon service) and stored in the register.
 * The website is a URL a user typed, so the fetch is fenced in: http or https on their default ports only; every
 * address the host resolves to, and every address a redirect leads to (at most ICON_MAX_REDIRECTS), must be public;
 * one short time limit covers the whole fetch, every network step raced against it; only the page's head is read,
 * and the image up to a size cap; the page is parsed by linear scans (no regex backtracking on hostile text); and
 * only an image whose first bytes show an allowed type is stored. A failure is stored as a code (its words are UI
 * copy), never thrown at the user, and no address is ever logged.
 */

export type FetchedIcon = {contentType: IconType; bytes: Uint8Array; sourceUrl: string};
export type IconResult = {icon: FetchedIcon; failure: null} | {icon: null; failure: IconFailure};

/** Address families, as BlockList names them. */
const IPV4 = 'ipv4';
const IPV6 = 'ipv6';

/** Addresses no fetch may reach: private, loopback, link-local (cloud metadata), unique-local, multicast, reserved. */
const BLOCKED = new BlockList();
for (const [network, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['168.63.129.16', 32], // Azure WireServer (the platform's metadata and agent channel)
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const) {
  BLOCKED.addSubnet(network, prefix, IPV4);
}
for (const [network, prefix] of [
  ['::', 96], // unspecified, loopback and IPv4-compatible (::a.b.c.d)
  ['::ffff:0:0:0', 96], // IPv4-translated (::ffff:0:a.b.c.d)
  ['64:ff9b::', 96], // NAT64 can reach any IPv4 address
  ['64:ff9b:1::', 48], // local-use NAT64
  ['100::', 64],
  ['2001::', 32], // Teredo
  ['2001:db8::', 32],
  ['2002::', 16], // 6to4 can embed a private IPv4 address
  ['fc00::', 7], // unique-local (fd00:ec2::254 is a metadata address)
  ['fe80::', 10],
  ['fec0::', 10], // site-local (deprecated, still routed on some networks)
  ['ff00::', 8],
] as const) {
  BLOCKED.addSubnet(network, prefix, IPV6);
}

/**
 * True only for a public IPv4 or IPv6 address; anything else, a host name included, is not. BlockList checks an
 * IPv4-mapped IPv6 address (`::ffff:127.0.0.1`) against the IPv4 rules, so it is refused like the IPv4 address.
 */
export function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 0) {
    return false;
  }
  return !BLOCKED.check(address, family === 4 ? IPV4 : IPV6);
}

/** Names that always mean this machine (RFC 6761), whatever a resolver says. */
const LOCAL_NAME = 'localhost';

class IconFetchError extends Error {
  constructor(readonly failure: IconFailure) {
    super(failure);
  }
}

const REDIRECT_STATUSES: readonly number[] = [301, 302, 303, 307, 308];

/** `step`, or a failure when the time limit passes first: no network call outlives it. */
function inTime<T>(step: Promise<T>, signal: AbortSignal, failure: IconFailure = ICON_FAILURE.unreachable): Promise<T> {
  return Promise.race([step, whenAborted(signal)]).catch((error: unknown) => {
    throw error instanceof IconFetchError ? error : new IconFetchError(failure);
  });
}

/** The answer for `start`, after at most ICON_MAX_REDIRECTS redirects, each address checked before it is reached. */
async function getChecked(start: URL, network: IconNetwork, signal: AbortSignal): Promise<{response: Response; url: URL}> {
  let url = start;
  for (let hop = 0; hop <= ICON_MAX_REDIRECTS; hop++) {
    if (!WEB_PROTOCOLS.includes(url.protocol) || url.username || url.password) {
      throw new IconFetchError(ICON_FAILURE.blockedAddress);
    }
    const address = await checkedAddress(url, network, signal);
    // The URL parser leaves the port empty when it is the scheme's default (80 for http, 443 for https).
    if (url.port !== '') {
      throw new IconFetchError(ICON_FAILURE.blockedPort);
    }
    const response = await inTime(network.get(url, address, signal), signal);
    const location = response.headers.get(API_HEADER.location);
    if (!REDIRECT_STATUSES.includes(response.status) || !location) {
      return {response, url};
    }
    await response.body?.cancel().catch(() => undefined);
    const next = parseUrl(location, url);
    if (!next) {
      throw new IconFetchError(ICON_FAILURE.unreachable);
    }
    url = next;
  }
  throw new IconFetchError(ICON_FAILURE.tooManyRedirects);
}

/** The address to connect to: the host itself when it is an IP address, else its first; every one must be public. */
async function checkedAddress(url: URL, network: IconNetwork, signal: AbortSignal): Promise<string> {
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase().replace(/\.$/, '');
  if (host === LOCAL_NAME || host.endsWith(`.${LOCAL_NAME}`)) {
    throw new IconFetchError(ICON_FAILURE.blockedAddress);
  }
  const addresses = isIP(host) ? [host] : await inTime(network.resolve(host, signal), signal);
  if (addresses.length === 0 || !addresses.every(isPublicAddress)) {
    throw new IconFetchError(ICON_FAILURE.blockedAddress);
  }
  return addresses[0];
}

function parseUrl(text: string, base?: URL): URL | null {
  try {
    return new URL(text, base);
  } catch {
    return null;
  }
}

type Tag = {name: string; attributes: Record<string, string>};

/** The characters the markup scanner reads. */
const MARKUP = {tagOpen: '<', tagClose: '>', slash: '/', equals: '='} as const;
const SPACES: readonly string[] = [' ', '\n', '\t', '\r', '\f'];
const isSpace = (character: string) => SPACES.includes(character);
const QUOTES = ['"', "'"];
/** Tags the scanner looks for: a page's icon links, and an icon document's root. */
const TAG = {link: 'link', svg: 'svg'} as const;

/** Where the tag that starts at `from` ends (its `>`, outside quotes), or -1. One pass. */
function tagEnd(text: string, from: number): number {
  let quote = '';
  for (let i = from; i < text.length; i++) {
    const character = text[i];
    if (quote) {
      quote = character === quote ? '' : quote;
    } else if (QUOTES.includes(character)) {
      quote = character;
    } else if (character === MARKUP.tagClose) {
      return i;
    }
  }
  return -1;
}

/**
 * Every start tag in `text`, in one linear pass: its local name in lower case (`s:script` is `script`) and its
 * attributes. Closing tags, comments and declarations are skipped. `isComplete` is false when the text ends inside a tag.
 */
function startTags(text: string): {tags: Tag[]; isComplete: boolean} {
  const tags: Tag[] = [];
  for (let at = text.indexOf(MARKUP.tagOpen); at !== -1; ) {
    const end = tagEnd(text, at + 1);
    if (end === -1) {
      return {tags, isComplete: false};
    }
    const inner = text.slice(at + 1, end);
    if (!['/', '!', '?'].includes(inner.charAt(0))) {
      let nameEnd = 0;
      while (nameEnd < inner.length && !isSpace(inner[nameEnd]) && inner[nameEnd] !== MARKUP.slash) {
        nameEnd++;
      }
      const qualified = inner.slice(0, nameEnd).toLowerCase();
      tags.push({name: qualified.slice(qualified.lastIndexOf(':') + 1), attributes: attributes(inner.slice(nameEnd))});
    }
    at = text.indexOf(MARKUP.tagOpen, end + 1);
  }
  return {tags, isComplete: true};
}

/** A tag's attributes (names in lower case, the first of a repeated name kept), read in one linear pass. */
function attributes(text: string): Record<string, string> {
  const found: Record<string, string> = {};
  let i = 0;
  while (i < text.length) {
    while (i < text.length && (isSpace(text[i]) || text[i] === MARKUP.slash)) i++;
    const nameStart = i;
    while (i < text.length && !isSpace(text[i]) && text[i] !== MARKUP.equals && text[i] !== MARKUP.slash) i++;
    const name = text.slice(nameStart, i).toLowerCase();
    while (i < text.length && isSpace(text[i])) i++;
    let value = '';
    if (text[i] === MARKUP.equals) {
      i++;
      while (i < text.length && isSpace(text[i])) i++;
      if (QUOTES.includes(text[i])) {
        const close = text.indexOf(text[i], i + 1);
        const valueEnd = close === -1 ? text.length : close;
        value = text.slice(i + 1, valueEnd);
        i = valueEnd + 1;
      } else {
        const valueStart = i;
        while (i < text.length && !isSpace(text[i])) i++;
        value = text.slice(valueStart, i);
      }
    }
    if (name) {
      found[name] ??= value;
    } else if (i === nameStart) {
      i++;
    }
  }
  return found;
}

/** The icons a page's head declares, best first: its apple-touch-icon, then its largest `rel~=icon`; then `/favicon.ico`. */
export function iconCandidates(head: string, page: URL): URL[] {
  const links = startTags(head).tags.filter((tag) => tag.name === TAG.link).map((tag) => tag.attributes);
  const hrefOf = (link: Record<string, string>) => (link.href ? parseUrl(decodeEntities(link.href), page) : null);
  const rels = (link: Record<string, string>) => (link.rel ?? '').toLowerCase().split(/\s+/);
  const apple = links.find((link) => rels(link).some((rel) => rel.startsWith('apple-touch-icon')) && link.href);
  const icons = links.filter((link) => rels(link).includes('icon') && link.href).sort((a, b) => largestSize(b.sizes) - largestSize(a.sizes));
  const found = [apple && hrefOf(apple), icons[0] && hrefOf(icons[0]), new URL(FAVICON_PATH, page)].filter((url): url is URL => Boolean(url));
  return found.filter((url, index) => found.findIndex((other) => other.href === url.href) === index);
}

function decodeEntities(text: string): string {
  return text.replaceAll('&amp;', '&').replaceAll('&#x2f;', '/').replaceAll('&#x2F;', '/').replaceAll('&#47;', '/');
}

/** `sizes="16x16 32x32"` → 32; "any" (a scalable icon) counts as the largest; none → 0. */
function largestSize(sizes: string | undefined): number {
  const values = (sizes ?? '').toLowerCase().split(/\s+/);
  if (values.includes('any')) {
    return Number.MAX_SAFE_INTEGER;
  }
  return Math.max(0, ...values.map((value) => Number(value.split('x')[0])).filter(Number.isFinite));
}

const startsWith = (bytes: Uint8Array, prefix: number[], offset = 0) => prefix.every((value, index) => bytes[offset + index] === value);
const ascii = (text: string) => [...text].map((character) => character.charCodeAt(0));

/** The image type the first bytes show, or null when they show none we store (an SVG that could run anything is none). */
export function sniffIconType(bytes: Uint8Array): IconType | null {
  if (startsWith(bytes, [0x89, ...ascii('PNG\r\n\x1a\n')])) return ICON_TYPE.png;
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return ICON_TYPE.jpeg;
  if (startsWith(bytes, ascii('GIF87a')) || startsWith(bytes, ascii('GIF89a'))) return ICON_TYPE.gif;
  if (startsWith(bytes, ascii('RIFF')) && startsWith(bytes, ascii('WEBP'), 8)) return ICON_TYPE.webp;
  if (startsWith(bytes, [0, 0, 1, 0])) return ICON_TYPE.ico;
  return isSafeSvg(Buffer.from(bytes).toString('utf8')) ? ICON_TYPE.svg : null;
}

/** Elements an icon never needs and that could run or show something: refused wherever they are, with any prefix. */
const UNSAFE_SVG_ELEMENTS: readonly string[] = ['script', 'foreignobject'];
const EVENT_ATTRIBUTE_PREFIX = 'on';

/**
 * An SVG document: nothing but white space before its first tag (declarations and comments aside), whose root is
 * `svg`; every tag closed; no script or foreignObject element; and no `on…` event attribute.
 */
function isSafeSvg(text: string): boolean {
  const body = text.replace(/^﻿/, '');
  const {tags, isComplete} = startTags(body);
  const beforeFirstTag = body.slice(0, body.indexOf(MARKUP.tagOpen));
  return (
    isComplete &&
    beforeFirstTag.trim() === '' &&
    tags[0]?.name === TAG.svg &&
    tags.every((tag) => !UNSAFE_SVG_ELEMENTS.includes(tag.name) && Object.keys(tag.attributes).every((name) => !name.startsWith(EVENT_ATTRIBUTE_PREFIX)))
  );
}

/** One candidate image: an allowed type by its header and by its first bytes, no larger than ICON_MAX_BYTES. */
async function readIcon(url: URL, network: IconNetwork, signal: AbortSignal): Promise<FetchedIcon> {
  const {response, url: finalUrl} = await getChecked(url, network, signal);
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    throw new IconFetchError(ICON_FAILURE.notFound);
  }
  const declared = (response.headers.get(API_HEADER.contentType) ?? '').split(';')[0].trim().toLowerCase();
  const isDeclaredTooLarge = Number(response.headers.get(API_HEADER.contentLength)) > ICON_MAX_BYTES;
  if (!ICON_ANSWER_TYPES.includes(declared) || isDeclaredTooLarge) {
    await response.body?.cancel().catch(() => undefined);
    throw new IconFetchError(ICON_FAILURE.notAnImage);
  }
  const bytes = await inTime(readBytesUpTo(response, ICON_MAX_BYTES, signal), signal);
  const contentType = bytes && bytes.byteLength > 0 ? sniffIconType(bytes) : null;
  if (!bytes || !contentType) {
    throw new IconFetchError(ICON_FAILURE.notAnImage);
  }
  return {contentType, bytes, sourceUrl: finalUrl.href};
}

const HEAD_END = '</head>';

/**
 * The page's head: read until `</head>` or ICON_HEAD_MAX_BYTES, whichever comes first, the rest never read. '' when
 * the page is not HTML (its icon is then looked for at /favicon.ico).
 */
async function readHead(response: Response, signal: AbortSignal): Promise<string> {
  const isHtml = (response.headers.get(API_HEADER.contentType) ?? '').toLowerCase().includes('html');
  if (!response.ok || !isHtml || !response.body) {
    await response.body?.cancel().catch(() => undefined);
    return '';
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let head = '';
  let size = 0;
  try {
    while (size < ICON_HEAD_MAX_BYTES) {
      const {done, value} = await inTime(reader.read(), signal);
      if (done) {
        break;
      }
      const searchFrom = Math.max(0, head.length - HEAD_END.length);
      size += value.byteLength;
      head += decoder.decode(value, {stream: true});
      const close = head.slice(searchFrom).toLowerCase().indexOf(HEAD_END);
      if (close !== -1) {
        return head.slice(0, searchFrom + close);
      }
    }
  } finally {
    void reader.cancel().catch(() => undefined);
  }
  return head.slice(0, ICON_HEAD_MAX_BYTES);
}

/**
 * The website's own icon. Reads the page's head (after its redirects), then tries each icon it declares, best first,
 * until one is a stored image type. Never throws, and never takes longer than the time limit: a failure is answered
 * as its code, the most telling one when several candidates failed.
 */
export async function fetchSiteIcon(website: string, network: IconNetwork = nodeIconNetwork, timeoutMs = ICON_FETCH_TIMEOUT_MS): Promise<IconResult> {
  const signal = AbortSignal.timeout(timeoutMs);
  const failures: IconFailure[] = [];
  try {
    const start = parseUrl(website);
    if (!start) {
      throw new IconFetchError(ICON_FAILURE.blockedAddress);
    }
    const {response, url: page} = await getChecked(start, network, signal);
    for (const candidate of iconCandidates(await readHead(response, signal), page)) {
      try {
        return {icon: await readIcon(candidate, network, signal), failure: null};
      } catch (error) {
        failures.push(failureOf(error));
      }
    }
  } catch (error) {
    failures.push(failureOf(error));
  }
  return {icon: null, failure: failures.find((failure) => failure !== ICON_FAILURE.notFound) ?? ICON_FAILURE.notFound};
}

function failureOf(error: unknown): IconFailure {
  return error instanceof IconFetchError ? error.failure : ICON_FAILURE.unreachable;
}

/** The address without its query string and fragment, which can carry tokens: how a source address is stored. */
function withoutQuery(address: string): string {
  const url = new URL(address);
  url.search = '';
  url.hash = '';
  return url.href;
}

/** What an app's API view says about its icon. */
export type IconFacts = {hasIcon: boolean; iconFetchedAt: Date | null; iconFailure: IconFailure | null};
export const NO_ICON: IconFacts = {hasIcon: false, iconFetchedAt: null, iconFailure: null};

/** The active app in the workspace, or a 404. */
async function activeApp(db: AppDatabase, workspaceId: string, appId: string): Promise<{websiteUrl: string | null}> {
  const [app] = isUuid(appId)
    ? await db.select({websiteUrl: apps.websiteUrl}).from(apps).where(and(activeAppsIn(workspaceId), eq(apps.id, appId)))
    : [];
  if (!app) {
    throw new NotFoundError('App not found');
  }
  return app;
}

type IconRow = Omit<typeof appIcons.$inferInsert, 'appId' | 'workspaceId'>;

async function storeIcon(db: AppDatabase, workspaceId: string, appId: string, row: IconRow): Promise<void> {
  const values = {fetchedAt: new Date(), contentType: null, bytes: null, sourceUrl: null, failure: null, ...row};
  await db.insert(appIcons).values({appId, workspaceId, ...values}).onConflictDoUpdate({target: appIcons.appId, set: values});
}

/**
 * Stores a fetch's result only while the app's website is still the one it was fetched for (the app row is locked
 * for the check and the write). A save that changed or removed the website meanwhile wins: the result is dropped.
 * `recordChange` is called in the transaction that stores the result, never for a dropped one.
 */
async function storeIfWebsiteUnchanged(db: AppDatabase, workspaceId: string, appId: string, websiteUrl: string, result: IconResult, recordChange?: RecordChange): Promise<void> {
  await db.transaction(async (tx) => {
    const [app] = await tx.select({websiteUrl: apps.websiteUrl}).from(apps).where(and(activeAppsIn(workspaceId), eq(apps.id, appId))).for('update');
    if (app?.websiteUrl !== websiteUrl) {
      return;
    }
    const icon = result.icon ? {...result.icon, sourceUrl: withoutQuery(result.icon.sourceUrl)} : {};
    await storeIcon(tx, workspaceId, appId, {websiteUrl, ...icon, failure: result.failure});
    await recordChange?.(tx);
  });
}

/** Fetches the app's website icon now and stores the result (the icon, or why there is none), unless the website changed meanwhile. */
export async function refreshAppIcon(db: AppDatabase, workspaceId: string, appId: string, network: IconNetwork = nodeIconNetwork, recordChange?: RecordChange): Promise<void> {
  const {websiteUrl} = await activeApp(db, workspaceId, appId);
  if (!websiteUrl) {
    throw new ValidationError('Add the application\'s website first: its icon is fetched from there');
  }
  await storeIfWebsiteUnchanged(db, workspaceId, appId, websiteUrl, await fetchSiteIcon(websiteUrl, network), recordChange);
}

/**
 * "Fetch again": as `refreshAppIcon`, except that a fetch of the same website less than ICON_FETCH_AGAIN_AFTER_MS ago
 * stands (repeated clicks fetch nothing). Choosing the initials is not a fetch.
 */
export async function fetchIconAgain(db: AppDatabase, workspaceId: string, appId: string, network: IconNetwork = nodeIconNetwork, now = new Date(), recordChange?: RecordChange): Promise<void> {
  const {websiteUrl} = await activeApp(db, workspaceId, appId);
  const [last] = await db
    .select({websiteUrl: appIcons.websiteUrl, fetchedAt: appIcons.fetchedAt, wasFetched: sql<boolean>`${appIcons.bytes} is not null or ${appIcons.failure} is not null`})
    .from(appIcons)
    .where(and(eq(appIcons.workspaceId, workspaceId), eq(appIcons.appId, appId)));
  const isRecent = last?.wasFetched && websiteUrl !== null && last.websiteUrl === websiteUrl && now.getTime() - last.fetchedAt.getTime() < ICON_FETCH_AGAIN_AFTER_MS;
  if (!isRecent) {
    await refreshAppIcon(db, workspaceId, appId, network, recordChange);
  }
}

/**
 * After an app is saved: fetches its icon when its website is new or changed since the last fetch, and forgets the
 * icon when the website was removed. An unchanged website fetches nothing. Never fails the save: a failed fetch is stored.
 */
export async function iconAfterSave(db: AppDatabase, workspaceId: string, appId: string, network: IconNetwork = nodeIconNetwork): Promise<void> {
  const [app] = await db
    .select({websiteUrl: apps.websiteUrl, iconWebsite: appIcons.websiteUrl, hasRow: appIcons.appId})
    .from(apps)
    .leftJoin(appIcons, eq(appIcons.appId, apps.id))
    .where(and(activeAppsIn(workspaceId), eq(apps.id, appId)));
  if (!app || (app.hasRow && app.iconWebsite === app.websiteUrl)) {
    return;
  }
  if (!app.websiteUrl) {
    await db.delete(appIcons).where(and(eq(appIcons.workspaceId, workspaceId), eq(appIcons.appId, appId)));
    return;
  }
  await refreshAppIcon(db, workspaceId, appId, network);
}

/**
 * "Use initials instead": forgets the icon; the initials show until someone fetches it again or changes the website.
 * When the initials already show for this website, nothing is stored. `recordChange` is called in the transaction that
 * stores the choice.
 */
export async function chooseInitials(db: AppDatabase, workspaceId: string, appId: string, recordChange?: RecordChange): Promise<void> {
  const {websiteUrl} = await activeApp(db, workspaceId, appId);
  await db.transaction(async (tx) => {
    // The app row is locked, so two choices at once are stored and recorded once.
    await lockActiveApp(tx, workspaceId, appId);
    const [icon] = await tx
      .select({websiteUrl: appIcons.websiteUrl, bytes: appIcons.bytes, failure: appIcons.failure})
      .from(appIcons)
      .where(and(eq(appIcons.workspaceId, workspaceId), eq(appIcons.appId, appId)));
    const isInitialsAlready = icon !== undefined && icon.websiteUrl === websiteUrl && icon.bytes === null && icon.failure === null;
    if (isInitialsAlready) {
      return;
    }
    await storeIcon(tx, workspaceId, appId, {websiteUrl});
    await recordChange?.(tx);
  });
}

/** The stored icon of an app in the workspace (archived apps too, as their history shows them), or a 404. */
export async function getAppIcon(db: AppDatabase, workspaceId: string, appId: string): Promise<{contentType: IconType; bytes: Uint8Array}> {
  const [icon] = isUuid(appId)
    ? await db
        .select({contentType: appIcons.contentType, bytes: appIcons.bytes})
        .from(appIcons)
        .where(and(eq(appIcons.workspaceId, workspaceId), eq(appIcons.appId, appId)))
    : [];
  if (!icon?.bytes || !icon.contentType) {
    throw new NotFoundError('This application has no icon');
  }
  return {contentType: icon.contentType as IconType, bytes: icon.bytes};
}
