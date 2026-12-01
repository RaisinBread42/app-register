import net from 'node:net';
import type {AddressInfo} from 'node:net';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import {ICON_FAILURE} from '@/lib/constants';
import {fetchSiteIcon} from './app-icons';
import {nodeIconNetwork, type IconNetwork} from './icon-network';

/** Adversarial review of PR #145 ([80]): a hostile site answering with a status `Response` refuses. Uncommitted. */

describe('ADV: a site answering with an out-of-range status', () => {
  let server: net.Server;
  let port: number;
  const uncaught: unknown[] = [];
  const onUncaught = (error: unknown) => uncaught.push(error);

  beforeEach(async () => {
    uncaught.length = 0;
    process.on('uncaughtException', onUncaught);
    server = net.createServer((socket) => {
      socket.on('data', () => socket.end('HTTP/1.1 600 Weird\r\nContent-Length: 0\r\n\r\n'));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = (server.address() as AddressInfo).port;
  });
  afterEach(async () => {
    process.off('uncaughtException', onUncaught);
    await new Promise((resolve) => server.close(resolve));
  });

  it('is answered as a failure code, with no uncaught exception (which would end the Node process) and without waiting out the time limit', async () => {
    // Adapted (decision 8, default ports only): the site is addressed on its default port, sent on to the local server.
    const publicLocal: IconNetwork = {
      resolve: async () => ['93.184.216.34'],
      get: (url, _address, signal) => nodeIconNetwork.get(new URL(`${url.pathname}${url.search}`, `http://atlas.example:${port}`), '127.0.0.1', signal),
    };
    const NEVER = 'still pending 4 s after a 1.5 s time limit';
    const result = await Promise.race([
      fetchSiteIcon('http://atlas.example/', publicLocal, 1_500),
      new Promise((resolve) => setTimeout(() => resolve(NEVER), 4_000)),
    ]);
    expect({result, uncaught: uncaught.map((error) => String(error))}).toEqual({result: {icon: null, failure: ICON_FAILURE.unreachable}, uncaught: []});
  }, 10_000);
});
