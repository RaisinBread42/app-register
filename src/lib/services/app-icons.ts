import {BlockList, isIP} from 'node:net';
import {and, eq} from 'drizzle-orm';
import {
  API_HEADER,
  FAVICON_PATH,
  ICON_ANSWER_TYPES,
  ICON_FAILURE,
  ICON_FETCH_TIMEOUT_MS,
  ICON_MAX_BYTES,
  ICON_MAX_REDIRECTS,
  ICON_PAGE_MAX_BYTES,
  ICON_TYPE,
  WEB_PROTOCOLS,
  type IconFailure,
  type IconType,
} from '@/lib/constants';
import {readBytesUpTo, readTextUpTo} from '@/lib/capped-body';
import type {AppDatabase} from '@/lib/db/client';
import {isUuid} from '@/lib/db/ids';
import {appIcons, apps} from '@/lib/db/schema';
import {activeAppsIn} from './app-scope';
import {NotFoundError, ValidationError} from './errors';
import {nodeIconNetwork, type IconNetwork} from './icon-network';

/**
 * [80] An application's icon, fetched from its own website (no outside favicon service) and stored in the register.
 * The website is a URL a user typed, so the fetch is fenced in: http or https only; every address the host resolves
 * to, and every address a redirect leads to (at most ICON_MAX_REDIRECTS), must be public; one short time limit covers
 * the whole fetch; the page and the image are read up to a size cap; and only an image whose first bytes show an
 * allowed type is stored. A failure is stored as a code (its words are UI copy), never thrown at the user, and no
 * address is ever logged.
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
  ['::', 127], // unspecified and loopback
  ['64:ff9b::', 96], // NAT64 can reach any IPv4 address
  ['100::', 64],
  ['2001::', 32], // Teredo
  ['2001:db8::', 32],
  ['2002::', 16], // 6to4 can embed a private IPv4 address
  ['fc00::', 7], // unique-local (fd00:ec2::254 is a metadata address)
  ['fe80::', 10],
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

class IconFetchError extends Error {
  constructor(readonly failure: IconFailure) {
    super(failure);
  }
}

const REDIRECT_STATUSES: readonly number[] = [301, 302, 303, 307, 308];

/** The answer for `start`, after at most ICON_MAX_REDIRECTS redirects, each address checked before it is reached. */
async function getChecked(start: URL, network: IconNetwork, signal: AbortSignal): Promise<{response: Response; url: URL}> {
  let url = start;
  for (let hop = 0; hop <= ICON_MAX_REDIRECTS; hop++) {
    if (!WEB_PROTOCOLS.includes(url.protocol) || url.username || url.password) {
      throw new IconFetchError(ICON_FAILURE.blockedAddress);
    }
    const address = await checkedAddress(url, network, signal);
    const response = await network.get(url, address, signal).catch(() => {
      throw new IconFetchError(ICON_FAILURE.unreachable);
    });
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
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const addresses = isIP(host)
    ? [host]
    : await network.resolve(host, signal).catch(() => {
        throw new IconFetchError(ICON_FAILURE.unreachable);
      });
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

/** The icons a page declares, best first: its apple-touch-icon, then its largest `rel~=icon`; then `/favicon.ico`. */
export function iconCandidates(html: string, page: URL): URL[] {
  const links = [...html.matchAll(/<link\b[^>]*>/gi)].map(([tag]) => attributes(tag));
  const hrefOf = (link: Record<string, string>) => (link.href ? parseUrl(decodeEntities(link.href), page) : null);
  const rels = (link: Record<string, string>) => (link.rel ?? '').toLowerCase().split(/\s+/);
  const apple = links.find((link) => rels(link).some((rel) => rel.startsWith('apple-touch-icon')) && link.href);
  const icons = links.filter((link) => rels(link).includes('icon') && link.href).sort((a, b) => largestSize(b.sizes) - largestSize(a.sizes));
  const found = [apple && hrefOf(apple), icons[0] && hrefOf(icons[0]), new URL(FAVICON_PATH, page)].filter((url): url is URL => Boolean(url));
  return found.filter((url, index) => found.findIndex((other) => other.href === url.href) === index);
}

function attributes(tag: string): Record<string, string> {
  const found: Record<string, string> = {};
  for (const [, name, , doubleQuoted, singleQuoted, bare] of tag.matchAll(/([a-z-]+)\s*=\s*("([^"]*)"|'([^']*)'|([^\s"'>]+))/gi)) {
    found[name.toLowerCase()] ??= doubleQuoted ?? singleQuoted ?? bare ?? '';
  }
  return found;
}

function decodeEntities(text: string): string {
  return text.replace(/&amp;/gi, '&').replace(/&#x2f;/gi, '/').replace(/&#47;/g, '/');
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

/** The image type the first bytes show, or null when they show none we store (an SVG holding a script is none). */
export function sniffIconType(bytes: Uint8Array): IconType | null {
  if (startsWith(bytes, [0x89, ...ascii('PNG\r\n\x1a\n')])) return ICON_TYPE.png;
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return ICON_TYPE.jpeg;
  if (startsWith(bytes, ascii('GIF87a')) || startsWith(bytes, ascii('GIF89a'))) return ICON_TYPE.gif;
  if (startsWith(bytes, ascii('RIFF')) && startsWith(bytes, ascii('WEBP'), 8)) return ICON_TYPE.webp;
  if (startsWith(bytes, [0, 0, 1, 0])) return ICON_TYPE.ico;
  return isSafeSvg(Buffer.from(bytes).toString('utf8')) ? ICON_TYPE.svg : null;
}

/** An SVG document: after an optional XML declaration, comments and doctype, the root is `<svg`; and no script in it. */
function isSafeSvg(text: string): boolean {
  const start = text
    .replace(/^﻿/, '')
    .replace(/^(\s|<\?xml[^>]*\?>|<!--[\s\S]*?-->|<!doctype svg[^>]*>)*/i, '');
  return /^<svg[\s>]/i.test(start) && !/<script/i.test(text);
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
  const bytes = await readBytesUpTo(response, ICON_MAX_BYTES, signal).catch(() => {
    throw new IconFetchError(ICON_FAILURE.unreachable);
  });
  const contentType = bytes && bytes.byteLength > 0 ? sniffIconType(bytes) : null;
  if (!bytes || !contentType) {
    throw new IconFetchError(ICON_FAILURE.notAnImage);
  }
  return {contentType, bytes, sourceUrl: finalUrl.href};
}

/** The page's HTML, or '' when it is not HTML or too long to read (its icons are then looked for at /favicon.ico). */
async function readPage(response: Response, signal: AbortSignal): Promise<string> {
  const isHtml = (response.headers.get(API_HEADER.contentType) ?? '').toLowerCase().includes('html');
  if (!response.ok || !isHtml) {
    await response.body?.cancel().catch(() => undefined);
    return '';
  }
  return (await readTextUpTo(response, ICON_PAGE_MAX_BYTES, signal).catch(() => null)) ?? '';
}

/**
 * The website's own icon. Reads the page (after its redirects), then tries each icon it declares, best first, until
 * one is a stored image type. Never throws: a failure is answered as its code, the most telling one when several
 * candidates failed.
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
    for (const candidate of iconCandidates(await readPage(response, signal), page)) {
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

async function storeIcon(db: AppDatabase, workspaceId: string, appId: string, row: Omit<typeof appIcons.$inferInsert, 'appId' | 'workspaceId'>): Promise<void> {
  const values = {fetchedAt: new Date(), contentType: null, bytes: null, sourceUrl: null, failure: null, ...row};
  await db.insert(appIcons).values({appId, workspaceId, ...values}).onConflictDoUpdate({target: appIcons.appId, set: values});
}

/** "Fetch again": fetches the app's website icon now and stores the result (the icon, or why there is none). */
export async function refreshAppIcon(db: AppDatabase, workspaceId: string, appId: string, network: IconNetwork = nodeIconNetwork): Promise<IconFacts> {
  const {websiteUrl} = await activeApp(db, workspaceId, appId);
  if (!websiteUrl) {
    throw new ValidationError('Add the application\'s website first: its icon is fetched from there');
  }
  const result = await fetchSiteIcon(websiteUrl, network);
  await storeIcon(db, workspaceId, appId, {websiteUrl, ...result.icon, failure: result.failure});
  return {hasIcon: result.icon !== null, iconFetchedAt: new Date(), iconFailure: result.failure};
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

/** "Use initials instead": forgets the icon; the initials show until someone fetches it again or changes the website. */
export async function chooseInitials(db: AppDatabase, workspaceId: string, appId: string): Promise<void> {
  const {websiteUrl} = await activeApp(db, workspaceId, appId);
  await storeIcon(db, workspaceId, appId, {websiteUrl});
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
