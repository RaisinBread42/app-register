import {describe, expect, it} from 'vitest';
import {GITHUB_API_URL, SOURCE_TIMEOUT_MS} from '@/lib/constants';
import {readRepository} from './github';

/**
 * ADV42 (adversarial): src/lib/github.ts promises "every call has a time limit" (SOURCE_TIMEOUT_MS). The repo's own
 * capped reader says why that needs the signal on the body read too: "The signal given to `fetch` does not reliably stop
 * a body that is already streaming, so a sender that drips one byte at a time would never be cut off" (capped-body.ts),
 * and src/lib/capped-body.test.ts proves the npm, OSV and hosting readers against exactly this fake ("Like Node 22's
 * fetch after the headers have arrived: the signal given to fetch does not stop the body"). GitHub is never called.
 */

const TOKEN = 'github_pat_11FICTIONAL0000000000_abcdefghijklmnop';
/** Well past the time limit, so only a read that is never cut off is still going. */
const GRACE_MS = 3_000;

/** A body that keeps dripping one byte every few milliseconds and never ends; `isCancelled` says whether the reader stopped it. */
function drippingBody(first = '') {
  const state = {isCancelled: false};
  let drip: ReturnType<typeof setInterval>;
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(first));
      drip = setInterval(() => controller.enqueue(new TextEncoder().encode(' ')), 5);
    },
    cancel() {
      clearInterval(drip);
      state.isCancelled = true;
    },
  });
  return {body, state, stop: () => clearInterval(drip)};
}

/** Settles with how the read ended, or 'still reading' once the time limit and a grace period are over. */
async function within(run: Promise<unknown>, ms: number): Promise<string> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const guard = new Promise<string>((resolve) => {
    timer = setTimeout(() => resolve('still reading'), ms);
  });
  const outcome = run.then(
    () => 'answered',
    (error: unknown) => `failed: ${(error as Error).name}`,
  );
  try {
    return await Promise.race([outcome, guard]);
  } finally {
    clearTimeout(timer);
  }
}

describe('ADV42 GitHub reads have a time limit (adversarial)', () => {
  it('ADV42-6: a manifest that answers 200 and then drips its body is cut off at the time limit', async () => {
    const drip = drippingBody('{"dependencies":{');
    const send = (async (input: string | URL) => {
      const path = String(input).replace(GITHUB_API_URL, '');
      if (path === '/repos/octo-org/portal') return Response.json({default_branch: 'main', pushed_at: '2026-11-27T10:00:00Z', archived: false});
      return new Response(drip.body);
    }) as typeof fetch;

    try {
      const outcome = await within(readRepository('octo-org', 'portal', TOKEN, send), SOURCE_TIMEOUT_MS + GRACE_MS);

      expect(outcome).toMatch(/^failed/);
      expect(drip.state.isCancelled).toBe(true);
    } finally {
      drip.stop();
    }
  }, SOURCE_TIMEOUT_MS + 20_000);

  it('ADV42-7: repository metadata that answers 200 and then drips its body is cut off at the time limit', async () => {
    const drip = drippingBody('{"default_branch":"main"');
    const send = (async () => new Response(drip.body)) as unknown as typeof fetch;

    try {
      const outcome = await within(readRepository('octo-org', 'portal', TOKEN, send), SOURCE_TIMEOUT_MS + GRACE_MS);

      expect(outcome).toMatch(/^failed/);
      expect(drip.state.isCancelled).toBe(true);
    } finally {
      drip.stop();
    }
  }, SOURCE_TIMEOUT_MS + 20_000);

  it('holds: names that could steer the URL never reach fetch, and nothing but the metadata and the agreed manifests is requested', async () => {
    const calls: string[] = [];
    const send = (async (input: string | URL) => {
      calls.push(String(input));
      return String(input).endsWith('/portal') ? Response.json({default_branch: 'main'}) : new Response('{}', {status: 404});
    }) as typeof fetch;
    for (const [owner, name] of [
      ['octo-org', '..'],
      ['octo-org', '.'],
      ['octo-org', 'portal%2F..%2F..'],
      ['octo-org', 'portal/contents'],
      ['octo-org', 'portal?ref=x'],
      ['octo-org', 'portal#x'],
      ['-octo', 'portal'],
      ['octo org', 'portal'],
      ['octo-org', 'portal\u0000'],
      ['octo-org', 'pаrtal'],
      ['octo@evil.example', 'portal'],
    ]) {
      await expect(readRepository(owner, name, TOKEN, send)).rejects.toThrow(/Not a GitHub owner and repository name/);
    }
    expect(calls).toEqual([]);
    await readRepository('octo-org', 'portal', TOKEN, send);
    expect(calls).toEqual([
      `${GITHUB_API_URL}/repos/octo-org/portal`,
      `${GITHUB_API_URL}/repos/octo-org/portal/contents/package.json?ref=main`,
      `${GITHUB_API_URL}/repos/octo-org/portal/contents/package-lock.json?ref=main`,
      `${GITHUB_API_URL}/repos/octo-org/portal/contents/pnpm-lock.yaml?ref=main`,
      `${GITHUB_API_URL}/repos/octo-org/portal/contents/yarn.lock?ref=main`,
    ]);
  });

  it('holds: a redirect is never followed and a failed call never quotes the token', async () => {
    const seen: RequestInit[] = [];
    const answers = [
      new Response(null, {status: 302, headers: {location: 'https://evil.example/steal'}}),
      new Response(`{"message":"Bad credentials ${TOKEN}"}`, {status: 401}),
      new Response('{"message":"x"}', {status: 500}),
    ];
    for (const answer of answers) {
      const send = (async (_input: string | URL, init?: RequestInit) => {
        seen.push(init!);
        return answer;
      }) as typeof fetch;
      const error = await readRepository('octo-org', 'portal', TOKEN, send).catch((caught: unknown) => caught as Error);
      expect(JSON.stringify({message: (error as Error).message, stack: (error as Error).stack})).not.toContain(TOKEN);
    }
    const throwing = (async () => {
      throw new TypeError(`connect ECONNREFUSED with header Bearer ${TOKEN}`);
    }) as typeof fetch;
    const error = (await readRepository('octo-org', 'portal', TOKEN, throwing).catch((caught: unknown) => caught)) as Error;
    expect(`${error.message} ${error.stack} ${String(error.cause)}`).not.toContain(TOKEN);
    expect(seen.every((init) => init.redirect === 'manual')).toBe(true);
  });
});
