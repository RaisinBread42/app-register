import {randomUUID} from 'node:crypto';
import {expect, test} from '@playwright/test';
import postgres from 'postgres';
import {freshWorkspaceAdmin, signedInSession} from './fresh-workspace';
import {expectNoAxeViolations, expectNoHorizontalScroll} from './helpers';

/**
 * [130] An imported package-lock.json gives the app its indirect packages: the Dependencies tab's Indirect section
 * counts them, shows the one at risk first with its version, advisory and the direct package that brings it in, and
 * lists the rest on "Show all"; its advisory can be marked Not affected and withdrawn. Outside sources are blocked in e2e, so the advisory OSV would find is stored straight
 * in the throwaway database. Its own workspace; fictional data only.
 */

const LOCKFILE = JSON.stringify({
  name: 'harbor-portal',
  lockfileVersion: 3,
  packages: {
    '': {name: 'harbor-portal', dependencies: {express: '^4.21.0'}, devDependencies: {'lint-kit': '9.2.0'}},
    'node_modules/express': {version: '4.21.2', dependencies: {'body-parser': '1.20.3', debug: '2.6.9'}},
    'node_modules/body-parser': {version: '1.20.3', dependencies: {debug: '2.6.9'}},
    'node_modules/debug': {version: '2.6.9', dependencies: {ms: '2.0.0'}},
    'node_modules/ms': {version: '2.0.0'},
    'node_modules/lint-kit': {version: '9.2.0', dev: true},
  },
});

test('an imported lockfile shows an indirect package at risk with the direct package that brings it in', async ({browser}) => {
  const {page, token} = await signedInSession(browser, await freshWorkspaceAdmin());
  const post = async (path: string, data?: unknown) => {
    const response = await page.request.post(path, {headers: {authorization: `Bearer ${token}`, 'idempotency-key': randomUUID()}, data});
    expect(response.ok(), `${path} ${await response.text()}`).toBe(true);
    return response.json();
  };
  const owner = await post('/api/people', {name: 'Robin Indirect', email: `robin.${randomUUID().slice(0, 8)}@example.test`});
  const {app} = (await post('/api/apps', {name: 'Harbor Portal', kind: 'in_house', ownerId: owner.person.id})) as {app: {id: string}};

  await page.setViewportSize({width: 1280, height: 900});
  await page.goto(`/applications/${app.id}`);
  const panel = page.getByRole('tabpanel');
  await expect(panel.getByText('Indirect packages need a lockfile: package-lock.json (npm 7 or later), npm-shrinkwrap.json, pnpm-lock.yaml, yarn.lock or bun.lock')).toBeVisible();
  await panel.getByRole('button', {name: 'Import package file'}).click();
  const dialog = page.getByRole('dialog', {name: 'Import a package file'});
  await dialog.locator('input[type=file]').setInputFiles({name: 'package-lock.json', mimeType: 'application/json', buffer: Buffer.from(LOCKFILE)});
  await dialog.getByRole('button', {name: 'Import'}).click();
  await expect(panel.getByText('Import finished')).toBeVisible();

  // What OSV would have found for body-parser 1.20.3.
  const sql = postgres(process.env.DATABASE_URL!, {max: 1, onnotice: () => {}});
  try {
    const [row] = await sql`select id, workspace_id from app_indirect_packages where app_id = ${app.id} and name = 'body-parser'`;
    await sql`insert into indirect_package_advisories (id, workspace_id, package_id, advisory_id, severity, summary, fixed_version, position)
              values (gen_random_uuid(), ${row.workspace_id}, ${row.id}, 'GHSA-e2e1-3000-bbbb', 'high', 'Demo advisory: denial of service in body-parser', '1.20.4', 0)`;
  } finally {
    await sql.end();
  }

  await page.reload();
  await expect(page.getByRole('tab', {name: 'Dependencies · 1 at risk'})).toBeVisible();
  await expect(panel.getByRole('heading', {level: 3, name: 'Indirect packages'})).toBeVisible();
  await expect(panel.getByText('3 indirect packages read from the lockfile · read', {exact: false})).toBeVisible();
  const indirect = panel.getByRole('table', {name: 'Indirect packages'});
  const first = indirect.getByRole('row').nth(1);
  await expect(first).toContainText('body-parser');
  await expect(first).toContainText('via express');
  await expect(first).toContainText('1.20.3');
  await expect(first).toContainText('fixed in 1.20.4');
  await expect(first.getByRole('link', {name: /^High advisory GHSA-e2e1-3000-bbbb/})).toBeVisible();
  await expect(indirect.getByRole('row')).toHaveCount(2);

  await panel.getByRole('button', {name: 'Show all 3 indirect packages'}).click();
  await expect(indirect.getByRole('row')).toHaveCount(4);
  await expect(indirect.getByRole('row').nth(1)).toContainText('body-parser');
  await expect(indirect).toContainText('ms');
  await expect(indirect).not.toContainText('lint-kit');
  await expectNoHorizontalScroll(page);
  await expectNoAxeViolations(page);

  // [130] AC8: a person marks the advisory Not affected on body-parser 1.20.3, as on a direct package, then withdraws it.
  await indirect.getByRole('button', {name: 'Mark GHSA-e2e1-3000-bbbb Not affected on body-parser', exact: true}).click();
  const mark = page.getByRole('dialog', {name: 'Not affected on body-parser 1.20.3'});
  await mark.getByRole('textbox', {name: 'Why this version is not affected'}).fill('Our proxy rejects the oversized bodies this needs.');
  await mark.getByRole('button', {name: 'Mark not affected', exact: true}).click();
  await expect(mark).toBeHidden();
  await expect(indirect.getByText('Not affected', {exact: true})).toBeVisible();
  await expect(indirect.getByRole('link', {name: /^High advisory GHSA-e2e1-3000-bbbb/})).toHaveCount(0);
  await expect(page.getByRole('tab', {name: 'Dependencies', exact: true})).toBeVisible();

  await indirect.getByRole('button', {name: 'Withdraw Not affected on GHSA-e2e1-3000-bbbb', exact: true}).click();
  await page.getByRole('alertdialog').getByRole('button', {name: 'Withdraw', exact: true}).click();
  await expect(indirect.getByText('Not affected', {exact: true})).toHaveCount(0);
  await expect(page.getByRole('tab', {name: 'Dependencies · 1 at risk'})).toBeVisible();
  await expectNoAxeViolations(page);
  await page.context().close();
});
