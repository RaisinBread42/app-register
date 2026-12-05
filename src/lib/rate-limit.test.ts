import {describe, expect, it} from 'vitest';
import {createRateLimiter, visitorAddress} from './rate-limit';

/** [90] The public share page's rate limit, and which address it counts. */

describe('[90] rate limit', () => {
  it('AC3: a key gets `limit` requests per window, then waits; a new window starts afresh', () => {
    const allow = createRateLimiter(2, 60_000);
    expect([allow('a', 0), allow('a', 1), allow('a', 2)].map((visit) => visit.isAllowed)).toEqual([true, true, false]);
    expect(allow('a', 2).retryAfterSeconds).toBe(60);
    expect(allow('a', 60_000).isAllowed).toBe(true);
  });

  it('edge: the map never holds more than its cap of keys; the oldest window is dropped first', () => {
    const allow = createRateLimiter(1, 60_000, 3);
    for (const key of ['a', 'b', 'c']) allow(key, 0);
    expect(allow('a', 1).isAllowed).toBe(false);
    allow('d', 2);
    // 'a' was the oldest and was dropped, so it starts a new window; 'c' is still held and still limited.
    expect(allow('a', 3).isAllowed).toBe(true);
    expect(allow('c', 4).isAllowed).toBe(false);
  });

  it('security: the visitor is the last X-Forwarded-For entry, which the ingress appends, never the first', () => {
    expect(visitorAddress('10.0.0.1, 198.51.100.23')).toBe('198.51.100.23');
    expect(visitorAddress(' 198.51.100.23 ')).toBe('198.51.100.23');
    expect(visitorAddress('')).toBeNull();
    expect(visitorAddress(null)).toBeNull();
  });
});
