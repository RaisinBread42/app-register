import http from 'node:http';
import {gzipSync} from 'node:zlib';
import type {AddressInfo} from 'node:net';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import {API_HEADER, ICON_FAILURE, ICON_HEAD_MAX_BYTES, ICON_TYPE} from '@/lib/constants';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {fetchSiteIcon, getAppIcon, iconAfterSave, isPublicAddress, sniffIconType} from './app-icons';
import {createApp, getApp, updateApp} from './apps';
import {nodeIconNetwork, type IconNetwork} from './icon-network';
import {createPerson} from './people';
import {fakeWebsites, html, png, PNG_BYTES} from './test/fake-websites';

/** Adversarial review of PR #145 ([80]). Uncommitted. */

const PUBLIC = '93.184.216.34';
const SITE = 'https://atlas.example';
const DNS = {'atlas.example': [PUBLIC], 'other.example': [PUBLIC]};

describe('ADV: hostile HTML cannot hold the server past the time limit', () => {
  it('a 120 KB <link> tag of letters (a quarter of the page cap) is answered within the time limit and does not freeze the event loop', async () => {
    const page = {headers: {[API_HEADER.contentType]: 'text/html'}, body: `<link ${'a'.repeat(120_000)}>`};
    // Adapted (decision 1): only the head is read, up to 64 KB, so this tag is longer than what is read.
    expect(page.body.length).toBeGreaterThan(ICON_HEAD_MAX_BYTES);
    const {network} = fakeWebsites({dns: DNS, pages: {[`${SITE}/`]: page}});
    let lateBy = 0;
    const scheduled = Date.now();
    const timer = new Promise<void>((resolve) => setTimeout(() => {
      lateBy = Date.now() - scheduled - 10;
      resolve();
    }, 10));
    const started = Date.now();
    const result = await fetchSiteIcon(SITE, network, 1_000);
    const took = Date.now() - started;
    await timer;
    expect(result.icon).toBeNull();
    // Contract: "one short time limit covers the whole fetch" (1 s here, 5 s in production).
    // Tightened (decision 1): well under 100 ms, and a 10 ms timer is not held up.
    expect({took: took < 100, timerLateBy: lateBy < 50}).toEqual({took: true, timerLateBy: true});
  }, 60_000);

  it('a page of repeated "<link " with no ">" (half the page cap) is answered within the time limit', async () => {
    const page = {headers: {[API_HEADER.contentType]: 'text/html'}, body: '<link '.repeat(40_000)};
    const {network} = fakeWebsites({dns: DNS, pages: {[`${SITE}/`]: page}});
    const started = Date.now();
    await fetchSiteIcon(SITE, network, 1_000);
    // Tightened (decision 1).
    expect(Date.now() - started).toBeLessThan(100);
  }, 60_000);
});

describe('ADV: address checks', () => {
  it.each(['::ffff:7f00:1', '::ffff:a9fe:a9fe', '0:0:0:0:0:ffff:127.0.0.1', '::ffff:10.0.0.1'])('IPv4-mapped %s is not public', (address) => {
    expect(isPublicAddress(address)).toBe(false);
  });

  it.each(['::7f00:1', '::ffff:0:7f00:1', '64:ff9b:1::a9fe:a9fe', 'fec0::1', '168.63.129.16'])('REASONED: %s (IPv4-compatible / translated / local NAT64 / site-local / Azure WireServer) is public by this list', (address) => {
    expect(isPublicAddress(address)).toBe(false);
  });

  it.each(['http://localhost/', 'http://localhost./', 'http://LOCALHOST:3000/', 'http://0/', 'http://0x7f.1/', 'http://0177.0.0.1/', 'http://127.1/', 'http://[::ffff:169.254.169.254]/', 'http://[0:0:0:0:0:0:0:1]/'])('%s is refused with the real resolver, nothing reached', async (website) => {
    const reached: string[] = [];
    const network: IconNetwork = {resolve: nodeIconNetwork.resolve, get: async (url) => {
      reached.push(url.href);
      return new Response(null, {status: 404});
    }};
    expect(await fetchSiteIcon(website, network, 3_000)).toEqual({icon: null, failure: ICON_FAILURE.blockedAddress});
    expect(reached).toEqual([]);
  });

  it('a redirect to a protocol-relative metadata address is refused', async () => {
    const {network, reached} = fakeWebsites({dns: DNS, pages: {[`${SITE}/`]: {status: 301, headers: {location: '//169.254.169.254/latest'}}}});
    expect(await fetchSiteIcon(SITE, network)).toEqual({icon: null, failure: ICON_FAILURE.blockedAddress});
    expect(reached.length).toBe(1);
  });
});

describe('ADV: the real network module against a local server', () => {
  let server: http.Server;
  let port: number;
  let handler: (req: http.IncomingMessage, res: http.ServerResponse) => void = () => undefined;
  beforeEach(async () => {
    server = http.createServer((req, res) => handler(req, res));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = (server.address() as AddressInfo).port;
  });
  afterEach(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });

  /**
   * The real `get`, pinned to the local server, behind a fake public DNS answer (a "public" site we control).
   * Adapted (decision 8, default ports only): the site is addressed on its default port and the request is sent on to
   * the local server's port.
   */
  const publicLocal: IconNetwork = {
    resolve: async () => [PUBLIC],
    get: (url, _address, signal) => nodeIconNetwork.get(new URL(`${url.pathname}${url.search}`, `http://atlas.example:${port}`), '127.0.0.1', signal),
  };
  const LOCAL_SITE = 'http://atlas.example/';

  it('get connects to the pinned address, never resolving the name again', async () => {
    handler = (req, res) => res.end(req.headers.host);
    const answer = await nodeIconNetwork.get(new URL(`http://rebind.invalid:${port}/`), '127.0.0.1', AbortSignal.timeout(2_000));
    expect(await answer.text()).toBe(`rebind.invalid:${port}`);
  });

  it('a page that drips one byte every 100 ms is cut off by the time limit', async () => {
    handler = (_req, res) => {
      res.writeHead(200, {'content-type': 'text/html'});
      const drip = setInterval(() => res.write('a'), 100);
      res.on('close', () => clearInterval(drip));
    };
    const started = Date.now();
    const result = await fetchSiteIcon(LOCAL_SITE, publicLocal, 700);
    expect(result.failure).toBe(ICON_FAILURE.unreachable);
    expect(Date.now() - started).toBeLessThan(1_500);
  });

  it('a server that never sends headers is cut off by the time limit', async () => {
    handler = () => undefined;
    const started = Date.now();
    const result = await fetchSiteIcon(LOCAL_SITE, publicLocal, 500);
    expect(result.failure).toBe(ICON_FAILURE.unreachable);
    expect(Date.now() - started).toBeLessThan(1_500);
  });

  it('a gzip bomb is never inflated: only the compressed bytes are read, and they are not an image', async () => {
    const bomb = gzipSync(Buffer.alloc(50 * 1024 * 1024));
    handler = (req, res) => {
      if (req.url === '/') {
        res.writeHead(200, {'content-type': 'text/html'});
        res.end('<link rel=icon href=/i.png>');
        return;
      }
      res.writeHead(200, {'content-type': 'image/png', 'content-encoding': 'gzip'});
      res.end(bomb);
    };
    const before = process.memoryUsage().rss;
    const result = await fetchSiteIcon(LOCAL_SITE, publicLocal, 3_000);
    expect(result.icon).toBeNull();
    expect(process.memoryUsage().rss - before).toBeLessThan(40 * 1024 * 1024);
  });
});

describe('ADV: SVG sniffing', () => {
  it.each([
    '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><circle r="4"/></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg"><s:script xmlns:s="http://www.w3.org/2000/svg">alert(1)</s:script></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg"><foreignObject width="999" height="999"><form xmlns="http://www.w3.org/1999/xhtml" action="https://evil.example/steal"><input name="password" type="password"/></form></foreignObject></svg>',
  ])('contract "an SVG holding a script is none": %s', (svg) => {
    expect(sniffIconType(new TextEncoder().encode(svg))).toBeNull();
  });
});

describe('ADV: two saves of the same app at the same time', () => {
  let t: TestDb;
  let ownerId: string;
  beforeEach(async () => {
    t = await createTestDb();
    ownerId = (await createPerson(t.db, t.workspaceId, {name: 'Ada Owner', email: 'ada@example.test'})).id;
  });

  /** A site whose page answers only when `release` is called. */
  function slowSite(host: string): {network: IconNetwork; release: () => void} {
    let release = () => undefined as void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const {network} = fakeWebsites({dns: DNS, pages: {[`https://${host}/`]: html('<link rel="icon" href="/i.png">'), [`https://${host}/i.png`]: png()}});
    return {
      release,
      network: {resolve: network.resolve, get: async (url, address, signal) => {
        await gate;
        return network.get(url, address, signal);
      }},
    };
  }

  it('contract "forgets the icon when the website was removed": a fetch still running when the website is removed does not bring the icon back', async () => {
    const app = await createApp(t.db, t.workspaceId, {name: 'Atlas', kind: 'saas', ownerId, websiteUrl: SITE});
    const slow = slowSite('atlas.example');
    const inFlight = iconAfterSave(t.db, t.workspaceId, app.id, slow.network);
    await new Promise((resolve) => setTimeout(resolve, 20));
    await updateApp(t.db, t.workspaceId, app.id, {websiteUrl: null});
    await iconAfterSave(t.db, t.workspaceId, app.id, fakeWebsites({pages: {}}).network);
    slow.release();
    await inFlight;
    const after = await getApp(t.db, t.workspaceId, app.id);
    expect({websiteUrl: after.websiteUrl, hasIcon: after.hasIcon}).toEqual({websiteUrl: null, hasIcon: false});
  });

  it('a slow fetch for the old website does not overwrite the icon fetched for the new one', async () => {
    const app = await createApp(t.db, t.workspaceId, {name: 'Atlas', kind: 'saas', ownerId, websiteUrl: SITE});
    const slowOld = slowSite('atlas.example');
    const inFlight = iconAfterSave(t.db, t.workspaceId, app.id, slowOld.network);
    await new Promise((resolve) => setTimeout(resolve, 20));
    await updateApp(t.db, t.workspaceId, app.id, {websiteUrl: 'https://other.example'});
    const fastNew = slowSite('other.example');
    fastNew.release();
    await iconAfterSave(t.db, t.workspaceId, app.id, fastNew.network);
    slowOld.release();
    await inFlight;
    const rows = await t.client.query<{website_url: string; source_url: string}>('select website_url, source_url from app_icons where app_id = $1', [app.id]);
    expect(rows.rows[0]).toEqual({website_url: 'https://other.example', source_url: 'https://other.example/i.png'});
    expect((await getAppIcon(t.db, t.workspaceId, app.id)).contentType).toBe(ICON_TYPE.png);
    expect(PNG_BYTES.length).toBeGreaterThan(0);
  });
});
