import {eq} from 'drizzle-orm';
import {beforeEach, describe, expect, it} from 'vitest';
import {API_HEADER, ICON_FAILURE, ICON_HEAD_MAX_BYTES, ICON_MAX_BYTES, ICON_TYPE} from '@/lib/constants';
import {appIcons} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {fetchIconAgain, fetchSiteIcon, getAppIcon, iconAfterSave, isPublicAddress, refreshAppIcon, chooseInitials} from './app-icons';
import {createApp, getApp, updateApp} from './apps';
import {ValidationError} from './errors';
import {createPerson} from './people';
import {fakeWebsites, html, ico, png, redirect, ICO_BYTES, PNG_BYTES, type FakeWebsites} from './test/fake-websites';

/** Public addresses for the fake DNS (documentation ranges are refused like private ones). */
const PUBLIC = '93.184.216.34';
const PUBLIC_V6 = '2606:2800:220:1:248:1893:25c8:1946';
const SITE = 'https://atlas.example';
const DNS = {'atlas.example': [PUBLIC], 'cdn.atlas.example': [PUBLIC_V6]};

const fetchFrom = (sites: FakeWebsites, website = SITE, timeoutMs?: number) => {
  const fake = fakeWebsites({dns: DNS, ...sites});
  return {result: fetchSiteIcon(website, fake.network, timeoutMs), reached: fake.reached};
};

describe('application icons from the website [80]', () => {
  describe('AC2: the site\'s declared icon, best first', () => {
    it('AC2: setting the website fetches its apple-touch-icon first, then the largest rel=icon, then /favicon.ico', async () => {
      const appleFirst = fetchFrom({
        pages: {
          [`${SITE}/`]: html('<link rel="icon" sizes="16x16" href="/small.png"><link rel="apple-touch-icon" href="https://cdn.atlas.example/touch.png?v=2&amp;x=1">'),
          'https://cdn.atlas.example/touch.png?v=2&x=1': png(),
        },
      });
      expect((await appleFirst.result).icon).toMatchObject({contentType: ICON_TYPE.png, sourceUrl: 'https://cdn.atlas.example/touch.png?v=2&x=1'});

      const largest = fetchFrom({
        pages: {
          [`${SITE}/`]: html("<link rel='shortcut icon' href='/16.png' sizes='16x16'><LINK REL=icon HREF=/96.png SIZES=96x96><link rel=\"icon\" href=\"/32.png\" sizes=\"32x32\">"),
          [`${SITE}/96.png`]: png(),
        },
      });
      expect((await largest.result).icon?.sourceUrl).toBe(`${SITE}/96.png`);

      const favicon = fetchFrom({pages: {[`${SITE}/`]: html('<title>No icons named</title>'), [`${SITE}/favicon.ico`]: ico()}});
      const {icon} = await favicon.result;
      expect(icon).toMatchObject({contentType: ICON_TYPE.ico, sourceUrl: `${SITE}/favicon.ico`});
      expect(Buffer.from(icon!.bytes)).toEqual(Buffer.from(ICO_BYTES));
    });

    it('a declared icon that cannot be read falls back to the next one', async () => {
      const {result} = fetchFrom({pages: {[`${SITE}/`]: html('<link rel="apple-touch-icon" href="/gone.png">'), [`${SITE}/favicon.ico`]: ico()}});
      expect((await result).icon?.sourceUrl).toBe(`${SITE}/favicon.ico`);
    });
  });

  describe('AC5: only public http(s) addresses, checked after every redirect', () => {
    it.each([
      ['loopback', 'http://127.0.0.1/'],
      ['a private 10.x address', 'http://10.1.2.3/'],
      ['the cloud metadata address', 'http://169.254.169.254/latest/meta-data/'],
      ['IPv6 loopback', 'http://[::1]/'],
      ['an IPv4-mapped IPv6 loopback', 'http://[::ffff:127.0.0.1]/'],
      ['a decimal-encoded loopback', 'http://2130706433/'],
      ['a name that resolves to a private address', 'https://intranet.atlas.example/'],
    ])('AC5: %s is refused before anything is reached', async (_case, website) => {
      const {result, reached} = fetchFrom({dns: {'intranet.atlas.example': [PUBLIC, '192.168.1.10']}, pages: {}}, website);
      expect(await result).toEqual({icon: null, failure: ICON_FAILURE.blockedAddress});
      expect(reached).toEqual([]);
    });

    it.each(['ftp://atlas.example/', 'file:///etc/passwd', 'javascript:alert(1)', 'gopher://atlas.example/', 'https://user:secret@atlas.example/'])(
      'AC5: %s (not http or https, or with a password) is refused',
      async (website) => {
        const {result, reached} = fetchFrom({pages: {}}, website);
        expect(await result).toEqual({icon: null, failure: ICON_FAILURE.blockedAddress});
        expect(reached).toEqual([]);
      },
    );

    it('AC5: a public page redirecting to a private address, or an icon on one, never reaches it', async () => {
      const toMetadata = fetchFrom({pages: {[`${SITE}/`]: redirect('http://169.254.169.254/latest/meta-data/')}});
      expect(await toMetadata.result).toEqual({icon: null, failure: ICON_FAILURE.blockedAddress});
      expect(toMetadata.reached.map((hop) => hop.url)).toEqual([`${SITE}/`]);

      const iconOnLoopback = fetchFrom({pages: {[`${SITE}/`]: html('<link rel="icon" href="http://[::1]:8080/icon.png">')}});
      expect(await iconOnLoopback.result).toEqual({icon: null, failure: ICON_FAILURE.blockedAddress});
      expect(iconOnLoopback.reached.every((hop) => hop.address === PUBLIC)).toBe(true);
    });

    it('AC5: at most 3 redirects are followed', async () => {
      const hops = (count: number) => Object.fromEntries(Array.from({length: count}, (_, i) => [`${SITE}/${i}`, redirect(`/${i + 1}`)]));
      const three = fetchFrom({pages: {...hops(3), [`${SITE}/3`]: html(''), [`${SITE}/favicon.ico`]: ico()}}, `${SITE}/0`);
      expect((await three.result).icon?.contentType).toBe(ICON_TYPE.ico);
      const four = fetchFrom({pages: {...hops(4), [`${SITE}/4`]: html('')}}, `${SITE}/0`);
      expect(await four.result).toEqual({icon: null, failure: ICON_FAILURE.tooManyRedirects});
    });

    it('the connection goes to the address that was checked', async () => {
      const {result, reached} = fetchFrom({pages: {[`${SITE}/`]: html(''), [`${SITE}/favicon.ico`]: ico()}});
      await result;
      expect(reached).toEqual([
        {url: `${SITE}/`, address: PUBLIC},
        {url: `${SITE}/favicon.ico`, address: PUBLIC},
      ]);
    });

    it.each(['0.0.0.0', '100.64.0.1', '172.16.0.1', '192.168.0.1', '224.0.0.1', 'fd00:ec2::254', 'fe80::1', '::', '64:ff9b::a9fe:a9fe', '2002:7f00:1::'])(
      '%s is not a public address',
      (address) => expect(isPublicAddress(address)).toBe(false),
    );

    it('public IPv4 and IPv6 addresses are', () => {
      expect([PUBLIC, PUBLIC_V6, '8.8.8.8'].every(isPublicAddress)).toBe(true);
    });
  });

  describe('AC5: a short timeout, size limits and image types only', () => {
    it('AC5: an image over 256 KB, by its header or by what arrives, is not stored', async () => {
      const big = new Uint8Array(ICON_MAX_BYTES + 1);
      big.set(PNG_BYTES);
      const arrives = fetchFrom({pages: {[`${SITE}/`]: html('<link rel="icon" href="/big.png">'), [`${SITE}/big.png`]: png(big)}});
      expect(await arrives.result).toEqual({icon: null, failure: ICON_FAILURE.notAnImage});
      const declared = fetchFrom({pages: {[`${SITE}/`]: html(''), [`${SITE}/favicon.ico`]: {headers: {[API_HEADER.contentType]: ICON_TYPE.ico, [API_HEADER.contentLength]: String(ICON_MAX_BYTES + 1)}, body: ICO_BYTES}}});
      expect(await declared.result).toEqual({icon: null, failure: ICON_FAILURE.notAnImage});
    });

    it('AC5: an HTML page served as an image, or an image whose bytes do not match an allowed type, is not stored', async () => {
      const pageAsPng = fetchFrom({pages: {[`${SITE}/`]: html('<link rel="icon" href="/fake.png">'), [`${SITE}/fake.png`]: {headers: {[API_HEADER.contentType]: ICON_TYPE.png}, body: '<html><script>alert(1)</script></html>'}}});
      expect(await pageAsPng.result).toEqual({icon: null, failure: ICON_FAILURE.notAnImage});
      const pngAsHtml = fetchFrom({pages: {[`${SITE}/`]: html('<link rel="icon" href="/real.png">'), [`${SITE}/real.png`]: {headers: {[API_HEADER.contentType]: 'text/html'}, body: PNG_BYTES}}});
      expect(await pngAsHtml.result).toEqual({icon: null, failure: ICON_FAILURE.notAnImage});
    });

    it('AC5: an SVG holding a <script> is not stored; a plain SVG is', async () => {
      const svg = (body: string) => ({headers: {[API_HEADER.contentType]: ICON_TYPE.svg}, body});
      const withScript = fetchFrom({pages: {[`${SITE}/`]: html('<link rel="icon" href="/i.svg" sizes="any">'), [`${SITE}/i.svg`]: svg('<svg xmlns="http://www.w3.org/2000/svg"><script>fetch("/x")</script></svg>')}});
      expect(await withScript.result).toEqual({icon: null, failure: ICON_FAILURE.notAnImage});
      const plain = fetchFrom({pages: {[`${SITE}/`]: html('<link rel="icon" href="/i.svg" sizes="any">'), [`${SITE}/i.svg`]: svg('<?xml version="1.0"?>\n<!-- logo --><svg xmlns="http://www.w3.org/2000/svg"><circle r="4"/></svg>')}});
      expect((await plain.result).icon?.contentType).toBe(ICON_TYPE.svg);
    });

    it('AC5: a site that never answers is given up on after the time limit', async () => {
      const started = Date.now();
      const {result} = fetchFrom({hanging: ['atlas.example'], pages: {}}, SITE, 50);
      expect(await result).toEqual({icon: null, failure: ICON_FAILURE.unreachable});
      expect(Date.now() - started).toBeLessThan(2_000);
    });

    it('only the head is read, up to 64 KB: an icon named after that is never fetched; /favicon.ico still is', async () => {
      const long = {headers: {[API_HEADER.contentType]: 'text/html'}, body: `<head>${' '.repeat(ICON_HEAD_MAX_BYTES)}<link rel="icon" href="/late.png">`};
      const afterHead = html('<title>x</title></head><body><link rel="icon" href="/body.png">');
      for (const page of [long, afterHead]) {
        const {result, reached} = fetchFrom({pages: {[`${SITE}/`]: page, [`${SITE}/late.png`]: png(), [`${SITE}/body.png`]: png(), [`${SITE}/favicon.ico`]: ico()}});
        expect((await result).icon?.sourceUrl).toBe(`${SITE}/favicon.ico`);
        expect(reached.map((hop) => hop.url)).toEqual([`${SITE}/`, `${SITE}/favicon.ico`]);
      }
    });

    it('an address on a port other than 80 or 443, or a redirect to one, is refused with its own code', async () => {
      const typed = fetchFrom({pages: {}}, 'https://atlas.example:8443/');
      expect(await typed.result).toEqual({icon: null, failure: ICON_FAILURE.blockedPort});
      expect(typed.reached).toEqual([]);
      const redirected = fetchFrom({pages: {[`${SITE}/`]: redirect('http://atlas.example:6379/')}});
      expect(await redirected.result).toEqual({icon: null, failure: ICON_FAILURE.blockedPort});
      expect(await fetchFrom({pages: {[`${SITE}/`]: html(''), [`${SITE}/favicon.ico`]: ico()}}, 'https://atlas.example:443/').result).toMatchObject({failure: null});
    });
  });

  describe('stored in the register', () => {
    let t: TestDb;
    let ownerId: string;

    beforeEach(async () => {
      t = await createTestDb();
      ownerId = (await createPerson(t.db, t.workspaceId, {name: 'Ada Owner', email: 'ada@example.test'})).id;
    });

    const site = (pages: FakeWebsites['pages'], down?: string[]) => fakeWebsites({dns: DNS, pages, down});
    const iconSite = () => site({[`${SITE}/`]: html('<link rel="icon" href="/i.png">'), [`${SITE}/i.png`]: png()});

    it('AC1: an application has an optional http or https website; any other scheme is refused', async () => {
      const plain = await createApp(t.db, t.workspaceId, {name: 'Atlas', kind: 'saas', ownerId});
      expect(plain).toMatchObject({websiteUrl: null, hasIcon: false, iconFetchedAt: null, iconFailure: null});
      const http = await updateApp(t.db, t.workspaceId, plain.id, {websiteUrl: 'http://atlas.example'});
      expect(http.websiteUrl).toBe('http://atlas.example');
      await expect(updateApp(t.db, t.workspaceId, plain.id, {websiteUrl: 'javascript:alert(1)'})).rejects.toThrow(ValidationError);
      await expect(updateApp(t.db, t.workspaceId, plain.id, {websiteUrl: 'ftp://atlas.example'})).rejects.toThrow(/http:\/\/ or https:\/\//);
    });

    it('AC2: a new or changed website fetches its icon, which is stored; an unchanged one fetches nothing', async () => {
      const app = await createApp(t.db, t.workspaceId, {name: 'Atlas', kind: 'saas', ownerId, websiteUrl: SITE});
      const first = iconSite();
      await iconAfterSave(t.db, t.workspaceId, app.id, first.network);
      expect(await getAppIcon(t.db, t.workspaceId, app.id)).toEqual({contentType: ICON_TYPE.png, bytes: PNG_BYTES});
      expect(await getApp(t.db, t.workspaceId, app.id)).toMatchObject({hasIcon: true, iconFailure: null, iconFetchedAt: expect.any(Date)});

      await updateApp(t.db, t.workspaceId, app.id, {description: 'Bookings'});
      const unchanged = iconSite();
      await iconAfterSave(t.db, t.workspaceId, app.id, unchanged.network);
      expect(unchanged.reached).toEqual([]);

      await updateApp(t.db, t.workspaceId, app.id, {websiteUrl: null});
      await iconAfterSave(t.db, t.workspaceId, app.id, unchanged.network);
      expect(await getApp(t.db, t.workspaceId, app.id)).toMatchObject({hasIcon: false, iconFetchedAt: null});
    });

    it('AC4: "Fetch again" fetches now; "Use initials instead" clears the icon and a later edit does not bring it back', async () => {
      const app = await createApp(t.db, t.workspaceId, {name: 'Atlas', kind: 'saas', ownerId, websiteUrl: SITE});
      await refreshAppIcon(t.db, t.workspaceId, app.id, iconSite().network);
      expect(await getApp(t.db, t.workspaceId, app.id)).toMatchObject({hasIcon: true, iconFailure: null});
      await chooseInitials(t.db, t.workspaceId, app.id);
      expect(await getApp(t.db, t.workspaceId, app.id)).toMatchObject({hasIcon: false, iconFailure: null});
      await expect(getAppIcon(t.db, t.workspaceId, app.id)).rejects.toThrow(/no icon/);
      const later = iconSite();
      await updateApp(t.db, t.workspaceId, app.id, {vendor: 'Atlas Ltd'});
      await iconAfterSave(t.db, t.workspaceId, app.id, later.network);
      expect(later.reached).toEqual([]);
      await fetchIconAgain(t.db, t.workspaceId, app.id, later.network);
      expect((await getApp(t.db, t.workspaceId, app.id)).hasIcon).toBe(true);
    });

    it('"Fetch again" within a minute of a fetch of the same website fetches nothing; the stored source address has no query', async () => {
      const app = await createApp(t.db, t.workspaceId, {name: 'Atlas', kind: 'saas', ownerId, websiteUrl: SITE});
      const first = site({[`${SITE}/`]: html('<link rel="icon" href="/i.png?token=abc#x">'), [`${SITE}/i.png?token=abc#x`]: png()});
      await iconAfterSave(t.db, t.workspaceId, app.id, first.network);
      expect((await t.db.select({sourceUrl: appIcons.sourceUrl}).from(appIcons).where(eq(appIcons.appId, app.id)))[0].sourceUrl).toBe(`${SITE}/i.png`);
      const again = iconSite();
      await fetchIconAgain(t.db, t.workspaceId, app.id, again.network);
      expect(again.reached).toEqual([]);
      await fetchIconAgain(t.db, t.workspaceId, app.id, again.network, new Date(Date.now() + 61_000));
      expect(again.reached.length).toBeGreaterThan(0);
    });

    it('AC6: a site that is down stores the failure and the app keeps its initials; the save itself stands', async () => {
      const app = await createApp(t.db, t.workspaceId, {name: 'Atlas', kind: 'saas', ownerId, websiteUrl: SITE});
      await iconAfterSave(t.db, t.workspaceId, app.id, site({}, ['atlas.example']).network);
      expect(await getApp(t.db, t.workspaceId, app.id)).toMatchObject({websiteUrl: SITE, hasIcon: false, iconFailure: ICON_FAILURE.unreachable});
    });

    it('"Fetch again" without a website asks for one; another workspace\'s app is not found', async () => {
      const app = await createApp(t.db, t.workspaceId, {name: 'Atlas', kind: 'saas', ownerId});
      await expect(refreshAppIcon(t.db, t.workspaceId, app.id, iconSite().network)).rejects.toThrow(/website first/);
      await expect(chooseInitials(t.db, crypto.randomUUID(), app.id)).rejects.toThrow(/not found/);
      await expect(getAppIcon(t.db, crypto.randomUUID(), app.id)).rejects.toThrow(/no icon/);
      expect(await t.db.select().from(appIcons).where(eq(appIcons.appId, app.id))).toEqual([]);
    });
  });
});
