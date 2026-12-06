import {randomUUID} from 'node:crypto';
import {expect, test, type Page} from '@playwright/test';
import postgres from 'postgres';
import {freshWorkspaceAdmin, signedInSession} from './fresh-workspace';
import {VIEWPORTS} from './e2e-config';
import {captureAtAllWidths, expectNoAxeViolations} from './helpers';

/**
 * [129] Mark an advisory Not affected on one package version: on the Dependencies tab a person marks the advisory OSV
 * found on xlsx 0.20.3 with why, the package's status clears, then they withdraw it and it counts again; marked again, a
 * new version lapses it. Outside sources are blocked in the e2e server, so the check's answer is written straight into the
 * throwaway database. Fictional data only.
 */

const ADVISORY = 'GHSA-4r6h-8v6p-xvw6';
const REASON = 'We install 0.20.3 from cdn.sheetjs.com, which carries the fix.';

/** What the npm and OSV check would have found for the version in use: an older registry latest and one High advisory. */
async function seedCheck(dependencyId: string): Promise<void> {
  const sql = postgres(process.env.DATABASE_URL!, {max: 1, onnotice: () => {}});
  try {
    await sql`update app_dependencies set latest_version = '0.18.5', checked_at = now(), check_error = null where id = ${dependencyId}`;
    await sql`insert into dependency_advisories (id, workspace_id, dependency_id, advisory_id, source, severity, summary, position)
      select gen_random_uuid(), workspace_id, id, ${ADVISORY}, 'osv', 'high', 'Prototype Pollution in sheetJS', 0 from app_dependencies where id = ${dependencyId}`;
  } finally {
    await sql.end();
  }
}

/** A state as people see it: screenshots at 360, 768 and 1280 px, and no WCAG 2.2 A/AA violation in light or dark at each. */
async function checkState(page: Page, name: string): Promise<void> {
  await captureAtAllWidths(page, `not-affected-${name}`);
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({colorScheme: scheme});
    for (const {width, height} of VIEWPORTS) {
      await page.setViewportSize({width, height});
      // From the top, as a person arrives: scrolled to the table, the phone's sticky header covers the top bar's links.
      await page.evaluate(() => window.scrollTo(0, 0));
      await expectNoAxeViolations(page);
    }
  }
  await page.emulateMedia({colorScheme: 'light'});
}

test('a person marks an advisory Not affected, sees the package status clear, withdraws it and it counts again; a new version lapses a mark', async ({browser}) => {
  test.setTimeout(240_000);
  const email = await freshWorkspaceAdmin();
  const {page, token} = await signedInSession(browser, email);
  const send = async (method: 'POST' | 'PATCH', path: string, data: unknown) => {
    const response = await page.request.fetch(path, {method, headers: {authorization: `Bearer ${token}`, 'idempotency-key': randomUUID()}, data});
    expect(response.ok()).toBe(true);
    return response.json();
  };
  const post = (path: string, data: unknown) => send('POST', path, data);
  const {person} = await post('/api/people', {name: 'Casey Owner', email: `casey.${randomUUID().slice(0, 8)}@example.test`});
  const {app} = await post('/api/apps', {name: 'Contoso Reports', kind: 'in_house', ownerId: person.id});
  const {dependency} = await post(`/api/apps/${app.id}/dependencies`, {name: 'xlsx', currentVersion: '0.20.3'});

  await seedCheck(dependency.id);

  await page.setViewportSize({width: 1280, height: 900});
  await page.goto(`/applications/${app.id}`);
  const table = page.getByRole('table', {name: 'Packages'});
  const severity = table.getByRole('link', {name: `High advisory ${ADVISORY}`, exact: true});
  await expect(severity).toBeVisible();
  await expect(page.getByRole('tab', {name: 'Dependencies · 1 at risk', exact: true})).toBeVisible();
  // The registry's latest is older than the version in use: noted, never "Update available".
  await expect(table.getByText('The version in use is newer', {exact: true})).toBeVisible();

  await table.getByRole('button', {name: `Mark ${ADVISORY} Not affected on xlsx`, exact: true}).click();
  const dialog = page.getByRole('dialog', {name: 'Not affected on xlsx 0.20.3'});
  await dialog.getByRole('textbox', {name: 'Why this version is not affected'}).fill(REASON);
  await dialog.getByRole('button', {name: 'Mark not affected', exact: true}).click();
  await expect(dialog).toBeHidden();

  await expect(severity).toHaveCount(0);
  await expect(table.getByText('Not affected', {exact: true})).toBeVisible();
  // Who and when come before the reason, so the two-line clamp never hides them.
  await expect(table.getByText(new RegExp(`^${ADVISORY}: Robin New, \\d{1,2} [A-Z][a-z]{2} \\d{4}: ${REASON.replaceAll('.', '\\.')}$`))).toBeVisible();
  await expect(table.getByText('Up to date', {exact: true})).toBeVisible();
  await expect(page.getByRole('tab', {name: 'Dependencies', exact: true})).toBeVisible();
  await checkState(page, 'marked');

  await table.getByRole('button', {name: `Withdraw Not affected on ${ADVISORY}`, exact: true}).click();
  await page.getByRole('alertdialog').getByRole('button', {name: 'Withdraw', exact: true}).click();
  await expect(severity).toBeVisible();
  await expect(table.getByText('Not affected', {exact: true})).toHaveCount(0);
  await expect(page.getByRole('tab', {name: 'Dependencies · 1 at risk', exact: true})).toBeVisible();

  // Marked again, then a new version is in use: the mark has lapsed and the advisory counts again.
  await post(`/api/apps/${app.id}/dependencies/${dependency.id}/not-affected`, {advisoryId: ADVISORY, reason: REASON});
  await send('PATCH', `/api/apps/${app.id}/dependencies/${dependency.id}`, {currentVersion: '0.20.4'});
  await seedCheck(dependency.id);
  await page.reload();
  await expect(severity).toBeVisible();
  await expect(table.getByText(`${ADVISORY}: marked Not affected on xlsx 0.20.3, lapsed: version changed`, {exact: true})).toBeVisible();
  await expect(table.getByText('Not affected', {exact: true})).toHaveCount(0);
  await checkState(page, 'lapsed');
});
