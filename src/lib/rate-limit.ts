/**
 * [90] A fixed-window request counter per key (a visitor's address), kept in this server's memory: at most `limit`
 * requests per key in each `windowMs`. It resets when the server restarts, which is fine for slowing down guessing.
 */

/** At most this many keys are held; when full, the key whose window started longest ago is dropped first. */
export const RATE_LIMIT_MAX_KEYS = 10_000;
const MS_PER_SECOND = 1000;

export type RateLimiter = (key: string, now?: number) => {isAllowed: boolean; retryAfterSeconds: number};

export function createRateLimiter(limit: number, windowMs: number, maxKeys = RATE_LIMIT_MAX_KEYS): RateLimiter {
  // A Map keeps insertion order, and a key is re-inserted when its window starts: the first key is always the oldest.
  const windows = new Map<string, {startedAt: number; count: number}>();
  return (key, now = Date.now()) => {
    let window = windows.get(key);
    if (!window || now - window.startedAt >= windowMs) {
      windows.delete(key);
      if (windows.size >= maxKeys) {
        windows.delete(windows.keys().next().value as string);
      }
      window = {startedAt: now, count: 0};
      windows.set(key, window);
    }
    window.count += 1;
    const retryAfterSeconds = Math.max(1, Math.ceil((window.startedAt + windowMs - now) / MS_PER_SECOND));
    return {isAllowed: window.count <= limit, retryAfterSeconds};
  };
}

/**
 * [90] The visitor's address from X-Forwarded-For: the LAST entry, which the platform's ingress appends. Earlier entries
 * are whatever the client sent, so they are never trusted. Null when the header is missing or empty.
 */
export function visitorAddress(forwardedFor: string | null | undefined): string | null {
  return forwardedFor?.split(',').at(-1)?.trim() || null;
}
