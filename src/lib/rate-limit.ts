/**
 * [90] A fixed-window request counter per key (a visitor's address), kept in this server's memory: at most `limit`
 * requests per key in each `windowMs`. It resets when the server restarts, which is fine for slowing down guessing.
 */

/** Windows that ended are dropped once this many keys are held, so the map cannot grow without bound. */
const PRUNE_AT_KEYS = 10_000;
const MS_PER_SECOND = 1000;

export type RateLimiter = (key: string, now?: number) => {isAllowed: boolean; retryAfterSeconds: number};

export function createRateLimiter(limit: number, windowMs: number): RateLimiter {
  const windows = new Map<string, {startedAt: number; count: number}>();
  return (key, now = Date.now()) => {
    if (windows.size >= PRUNE_AT_KEYS) {
      for (const [held, window] of windows) {
        if (now - window.startedAt >= windowMs) windows.delete(held);
      }
    }
    const current = windows.get(key);
    const window = current && now - current.startedAt < windowMs ? current : {startedAt: now, count: 0};
    window.count += 1;
    windows.set(key, window);
    const retryAfterSeconds = Math.max(1, Math.ceil((window.startedAt + windowMs - now) / MS_PER_SECOND));
    return {isAllowed: window.count <= limit, retryAfterSeconds};
  };
}
