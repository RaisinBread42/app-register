import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {API_ROUTES, ENV, HTTP_STATUS, JSON_CONTENT_TYPE} from '@/lib/constants';
import {fetchFromRoutes} from '@/lib/api/test/client';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {DEMO_APPS} from '@/lib/seed/demo-seed';
import {loadDemoData} from '@/lib/services/onboarding';
import {signIn} from '@/lib/services/sessions';
import {createFirstAdmin} from '@/lib/services/users';
import ApplicationsPage from './applications/page';
import RegisterLayout from './layout';

let t: TestDb;
let token = '';

vi.mock('@/lib/db/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/client')>()),
  getDb: () => t.db,
}));
vi.mock('next/cache', () => ({revalidatePath: vi.fn()}));
vi.mock('next/headers', () => ({cookies: async () => ({get: () => ({value: token})})}));

/**
 * ADV38-10: layout.tsx says of the Demo banner "if the API cannot answer, the page itself shows the error". Here
 * only the onboarding read fails (a dropped connection, a timeout): the register pages render the demo data
 * with no banner and no error. Fictional data only.
 */

const SETUP = 'setup-password-for-tests';
const PASSWORD = 'a long enough password';

describe('ADV38 the Demo banner when the onboarding read fails', () => {
  beforeEach(async () => {
    t = await createTestDb();
    const {workspaceId} = await createFirstAdmin(t.db, {setupPassword: SETUP, name: 'Morgan Admin', email: 'morgan@example.test', password: PASSWORD}, SETUP);
    token = (await signIn(t.db, {email: 'morgan@example.test', password: PASSWORD})).token;
    await loadDemoData(t.db, workspaceId, '2026-11-29');
    vi.stubEnv(ENV.appUrl, 'http://register.test');
    vi.stubGlobal('fetch', async (input: string, init?: RequestInit) =>
      new URL(input).pathname === API_ROUTES.onboarding
        ? new Response(JSON.stringify({error: 'Internal error'}), {status: HTTP_STATUS.serviceUnavailable, headers: {'content-type': JSON_CONTENT_TYPE}})
        : fetchFromRoutes(input, init),
    );
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('ADV38-10 AC3/AC5: demo applications never render without the Demo banner and without an error', async () => {
    const layout = (await RegisterLayout({children: null})) as {props: {hasDemoData: boolean}};
    const page = await ApplicationsPage({searchParams: Promise.resolve({})}).then(
      (element) => ({isError: false, apps: (element as {props: {apps: unknown[]}}).props.apps.length}),
      () => ({isError: true, apps: 0}),
    );
    expect(page.apps, 'the Applications page shows the demo applications').toBe(DEMO_APPS.length);
    expect({isBannerShown: layout.props.hasDemoData, isError: page.isError}, 'either the banner or an error, never neither').not.toEqual({isBannerShown: false, isError: false});
  }, 60_000);
});
