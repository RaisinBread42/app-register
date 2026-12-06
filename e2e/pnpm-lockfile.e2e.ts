import {randomUUID} from 'node:crypto';
import {expect, test} from '@playwright/test';
import {freshWorkspaceAdmin, signedInSession} from './fresh-workspace';
import {expectNoAxeViolations, expectNoHorizontalScroll} from './helpers';

/**
 * [132] Importing a pnpm-lock.yaml: the Dependencies tab lists its direct packages at their installed versions, names
 * the file in its header, counts the indirect packages it gave, and warns that the workspace's other project was not
 * read. Its own workspace; fictional data only.
 */

const PNPM_LOCK = `lockfileVersion: '9.0'

importers:

  .:
    dependencies:
      next:
        specifier: ^15.5.9
        version: 15.5.9(react@19.0.0)
      react:
        specifier: ^19.0.0
        version: 19.0.0
    devDependencies:
      lint-kit:
        specifier: 9.2.0
        version: 9.2.0

  packages/api:
    dependencies:
      express:
        specifier: ^4.21.0
        version: 4.21.2

snapshots:

  express@4.21.2: {}

  lint-kit@9.2.0: {}

  nanoid@3.3.8: {}

  next@15.5.9(react@19.0.0):
    dependencies:
      postcss: 8.4.31
      react: 19.0.0

  postcss@8.4.31:
    dependencies:
      nanoid: 3.3.8

  react@19.0.0: {}
`;

test('importing a pnpm-lock.yaml shows its packages and the file name', async ({browser}) => {
  const {page, token} = await signedInSession(browser, await freshWorkspaceAdmin());
  const post = async (path: string, data?: unknown) => {
    const response = await page.request.post(path, {headers: {authorization: `Bearer ${token}`, 'idempotency-key': randomUUID()}, data});
    expect(response.ok(), `${path} ${await response.text()}`).toBe(true);
    return response.json();
  };
  const owner = await post('/api/people', {name: 'Pia Lockwood', email: `pia.${randomUUID().slice(0, 8)}@example.test`});
  const {app} = (await post('/api/apps', {name: 'Tide Planner', kind: 'in_house', ownerId: owner.person.id})) as {app: {id: string}};

  await page.setViewportSize({width: 1280, height: 900});
  await page.goto(`/applications/${app.id}`);
  const panel = page.getByRole('tabpanel');
  await panel.getByRole('button', {name: 'Import package file'}).click();
  const dialog = page.getByRole('dialog', {name: 'Import a package file'});
  await dialog.locator('input[type=file]').setInputFiles({name: 'pnpm-lock.yaml', mimeType: 'application/yaml', buffer: Buffer.from(PNPM_LOCK)});
  await dialog.getByRole('button', {name: 'Import'}).click();
  await expect(panel.getByText('Import finished')).toBeVisible();

  await expect(panel.getByText('3 packages from pnpm-lock.yaml · read', {exact: false})).toBeVisible();
  const packages = panel.getByRole('table', {name: 'Packages'});
  await expect(packages).toContainText('next');
  await expect(packages).toContainText('15.5.9');
  await expect(packages).not.toContainText('express');
  await expect(panel.getByText('Only the root project of this pnpm workspace was read')).toBeVisible();
  await expect(panel.getByText('Not read: packages/api.', {exact: false})).toBeVisible();
  await expect(panel.getByText('2 indirect packages read from the lockfile · read', {exact: false})).toBeVisible();
  await expectNoHorizontalScroll(page);
  await expectNoAxeViolations(page);
  await page.context().close();
});
