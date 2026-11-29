import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {API_HEADER, APP_KIND, CSV_CONTENT_TYPE, ENV, HTTP_STATUS, MEMBER_ROLE, NO_STORE, ROUTES} from '@/lib/constants';
import {ROUTES as API_HANDLERS} from '@/lib/api/test/client';
import {parseCsv} from '@/lib/csv';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {createApp} from '@/lib/services/apps';
import {loadDemoData} from '@/lib/services/onboarding';
import {createPerson} from '@/lib/services/people';
import {signIn} from '@/lib/services/sessions';
import {addUser, createFirstAdmin} from '@/lib/services/users';
import {GET as downloadPortfolio} from './portfolio/route';
import {GET as downloadReport} from './report/route';

let t: TestDb;
let token = '';

vi.mock('@/lib/db/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/client')>()),
  getDb: () => t.db,
}));
vi.mock('next/headers', () => ({cookies: async () => ({get: () => ({value: token})})}));

/** ADV45: adversarial review of [45] Governance › Portfolio CSV (GET /governance/portfolio), run against the real API handlers. Fictional data only. */

const SETUP = 'setup-password-for-tests';
const PASSWORD = 'a long enough password';
const ADMIN = {name: 'Morgan Admin', keyId: null};

/** A `fetch` that answers from the API route handlers (text as well as JSON), so the UI's API client runs for real. */
async function fetchHandlers(input: string, init: RequestInit = {}): Promise<Response> {
  const request = new Request(input, init);
  const handler = API_HANDLERS[new URL(request.url).pathname]?.[request.method] as ((request: Request, context: unknown) => Promise<Response>) | undefined;
  if (!handler) {
    throw new Error(`No handler for ${request.method} ${request.url}`);
  }
  return handler(request, {params: Promise.resolve({})});
}

describe('ADV45 Governance › Portfolio CSV download', () => {
  let workspaceId: string;

  beforeEach(async () => {
    t = await createTestDb();
    workspaceId = (await createFirstAdmin(t.db, {setupPassword: SETUP, name: 'Morgan Admin', email: 'morgan@example.test', password: PASSWORD}, SETUP)).workspaceId;
    token = (await signIn(t.db, {email: 'morgan@example.test', password: PASSWORD})).token;
    vi.stubEnv(ENV.appUrl, 'http://register.test');
    vi.stubGlobal('fetch', fetchHandlers);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('ADV45-20: with demo data loaded (the button is shown), the download answers the refusal like Governance › Export PDF does, not a 500 error page', async () => {
    await loadDemoData(t.db, workspaceId, '2026-11-29');
    // The closest existing route turns the API's 400 into a 400 answer with the reason (report/route.ts).
    const pdf = await downloadReport(new Request(`http://register.test${ROUTES.governanceReport}?period=custom&from=2026-12-01&to=2026-11-01`)).then(
      (response) => response.status,
      () => HTTP_STATUS.serverError,
    );
    const csv = await downloadPortfolio().then(
      (response) => response.status,
      () => HTTP_STATUS.serverError,
    );
    expect({pdf, csv}).toEqual({pdf: HTTP_STATUS.badRequest, csv: HTTP_STATUS.badRequest});
  });

  it('ADV45-21: an Admin and a Member get the file, never cached, named for today, with the header row', async () => {
    const owner = await createPerson(t.db, workspaceId, {name: 'Avery Owner', email: 'avery@example.test'});
    await createApp(t.db, workspaceId, {name: 'Customer Portal', kind: APP_KIND.inHouse, ownerId: owner.id});
    await addUser(t.db, workspaceId, {name: 'Riley Member', email: 'riley@example.test', password: PASSWORD, role: MEMBER_ROLE.member}, ADMIN);
    const admin = await downloadPortfolio();
    token = (await signIn(t.db, {email: 'riley@example.test', password: PASSWORD})).token;
    const member = await downloadPortfolio();
    for (const response of [admin, member]) {
      expect(response.status).toBe(200);
      expect(response.headers.get(API_HEADER.cacheControl)).toBe(NO_STORE);
      expect(response.headers.get(API_HEADER.contentType)).toBe(CSV_CONTENT_TYPE);
      expect(response.headers.get(API_HEADER.contentDisposition)).toMatch(/^attachment; filename="portfolio-\d{4}-\d{2}-\d{2}\.csv"$/);
      const rows = parseCsv(await response.text());
      expect(rows.map((row) => row[0])).toEqual(['name', 'Customer Portal']);
    }
  });

  it('ADV45-22: signed out, the download sends the browser to sign in and never answers the file', async () => {
    token = '';
    const outcome = await downloadPortfolio().then(
      (response) => `answered ${response.status}`,
      (error: {digest?: string}) => error.digest ?? String(error),
    );
    expect(outcome).toContain(ROUTES.signIn);
  });
});
