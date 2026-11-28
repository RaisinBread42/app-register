import {describe, expect, it} from 'vitest';
import {ROUTES} from '@/lib/constants';
import {safeNextPath} from './ui-access';

/**
 * [37] Adversarial: `?next=` after sign-in. Both Next's server-action redirect and its client router resolve the
 * returned value with the WHATWG URL parser (`new URL(value, base)`, next/dist/client/assign-location.js), which
 * drops tabs and newlines first. So the host the browser lands on is what `new URL` says.
 */

const SITE = 'https://register.test';

describe('adversarial: sign-in returns only to a path on this site', () => {
  it('safeNextPath contract: "never //host or a full URL", whatever the browser strips before parsing', () => {
    // `/sign-in?next=/%09/evil.example` decodes to "/\t/evil.example".
    for (const value of ['/\t/evil.example', '/\t\\evil.example', '/\t\t/evil.example/phish']) {
      const landed = new URL(safeNextPath(value, ROUTES.home), SITE);
      expect(landed.host, JSON.stringify(value)).toBe('register.test');
    }
  });
});
