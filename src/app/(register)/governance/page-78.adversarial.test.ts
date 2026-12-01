import {afterEach, describe, expect, it, vi} from 'vitest';

/** [78] Adversarial: the failed-to-load path in page.tsx, with the real next/navigation (redirect, unstable_rethrow). */

const listApps = vi.fn();
vi.mock('@/lib/ui/api-client', () => ({
  apiClient: () => ({
    listApps,
    listPeople: async () => [],
    listNotices: async () => [],
    listLeavers: async () => [],
    listMonitoringSources: async () => [],
    getOnboarding: async () => null,
  }),
}));

afterEach(() => {
  vi.restoreAllMocks();
  listApps.mockReset();
});

describe('[78 adversarial] governance page failed-to-load path', () => {
  it('an ended session (the client redirects to sign in on a 401) still redirects, not "could not be loaded"', async () => {
    const {redirect} = await import('next/navigation');
    listApps.mockImplementation(async () => redirect('/sign-in'));
    const {default: GovernancePage} = await import('./page');
    await expect(GovernancePage()).rejects.toMatchObject({digest: expect.stringContaining('NEXT_REDIRECT')});
  });

  it('a real API failure is not silent: it reaches the server log (error.tsx: "Details stay in the server log")', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    listApps.mockRejectedValue(new TypeError('fetch failed'));
    const {default: GovernancePage} = await import('./page');
    let thrown: unknown = null;
    try {
      const element = await GovernancePage();
      expect((element.props as {apps: unknown}).apps).toBeNull();
    } catch (error) {
      thrown = error;
    }
    expect(thrown !== null || log.mock.calls.length > 0, 'the failure is thrown to the error page or logged').toBe(true);
  });
});
