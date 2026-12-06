import {randomUUID} from 'node:crypto';
import {expect, test} from '@playwright/test';
import postgres from 'postgres';
import {freshWorkspaceAdmin, signedInSession} from './fresh-workspace';

/**
 * [129] Mark an advisory Not affected on one package version: on the Dependencies tab a person marks the advisory OSV
 * found on xlsx 0.20.3 with why, the package's status clears, then they withdraw it and it counts again. Outside sources
 * are blocked in the e2e server, so the check's answer is written straight into the throwaway database. Fictional data only.
 */

const ADVISORY = 'GHSA-4r6h-8v6p-xvw6';
const REASON = 'We install 0.20.3 from cdn.sheetjs.com, which carries the fix.';

test('a person marks an advisory Not affected, sees the package status clear, then withdraws it and it counts again', async ({browser}) => {
  test.setTimeout(120_000);
  const email = await freshWorkspaceAdmin();
  const {page, token} = await signedInSession(browser, email);
  const post = async (path: string, data: unknown) => {
    const response = await page.request.post(path, {headers: {authorization: `Bearer ${token}`, 'idempotency-key': randomUUID()}, data});
    expect(response.ok()).toBe(true);
    return response.json();
  };
  const {person} = await post('/api/people', {name: 'Casey Owner', email: `casey.${randomUUID().slice(0, 8)}@example.test`});
  const {app} = await post('/api/apps', {name: 'Contoso Reports', kind: 'in_house', ownerId: person.id});
  const {dependency} = await post(`/api/apps/${app.id}/dependencies`, {name: 'xlsx', currentVersion: '0.20.3'});

  // What the npm and OSV check would have found: an older registry latest and one High advisory.
  const sql = postgres(process.env.DATABASE_URL!, {max: 1, onnotice: () => {}});
  try {
    await sql`update app_dependencies set latest_version = '0.18.5', checked_at = now(), check_error = null where id = ${dependency.id}`;
    await sql`insert into dependency_advisories (id, workspace_id, dependency_id, advisory_id, source, severity, summary, position)
      select gen_random_uuid(), workspace_id, id, ${ADVISORY}, 'osv', 'high', 'Prototype Pollution in sheetJS', 0 from app_dependencies where id = ${dependency.id}`;
  } finally {
    await sql.end();
  }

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
  await expect(table.getByText(new RegExp(`^${ADVISORY}: ${REASON.replaceAll('.', '\\.')} \\(Robin New, `))).toBeVisible();
  await expect(table.getByText('Up to date', {exact: true})).toBeVisible();
  await expect(page.getByRole('tab', {name: 'Dependencies', exact: true})).toBeVisible();

  await table.getByRole('button', {name: `Withdraw Not affected on ${ADVISORY}`, exact: true}).click();
  await page.getByRole('alertdialog').getByRole('button', {name: 'Withdraw', exact: true}).click();
  await expect(severity).toBeVisible();
  await expect(table.getByText('Not affected', {exact: true})).toHaveCount(0);
  await expect(page.getByRole('tab', {name: 'Dependencies · 1 at risk', exact: true})).toBeVisible();
});
