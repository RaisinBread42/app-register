import {randomUUID} from 'node:crypto';
import {expect, test} from '@playwright/test';
import {freshWorkspaceAdmin, signedInSession} from './fresh-workspace';
import {expectNoAxeViolations, expectNoHorizontalScroll} from './helpers';

/**
 * [134] Importing a bun.lock: the Dependencies tab lists the direct packages at their installed versions, names
 * bun.lock in its header and counts the indirect packages it gave. Its own workspace; fictional data only.
 */

const BUN_LOCK = `{
  "lockfileVersion": 1,
  "workspaces": {
    "": {
      "name": "tide-planner",
      "dependencies": {
        "next": "^15.5.9",
        "react": "^19.0.0",
      },
      "devDependencies": {
        "lint-kit": "9.2.0",
      },
    },
  },
  "packages": {
    "lint-kit": ["lint-kit@9.2.0", "", {}, "sha512-lint"],

    "nanoid": ["nanoid@3.3.8", "", {}, "sha512-nanoid"],

    "next": ["next@15.5.9", "", { "dependencies": { "postcss": "8.4.31" }, "peerDependencies": { "react": "^19.0.0" } }, "sha512-next"],

    "postcss": ["postcss@8.4.31", "", { "dependencies": { "nanoid": "^3.3.6" } }, "sha512-postcss"],

    "react": ["react@19.0.0", "", {}, "sha512-react"],
  }
}
`;

test('importing a bun.lock shows its packages and the file name', async ({browser}) => {
  const {page, token} = await signedInSession(browser, await freshWorkspaceAdmin());
  const post = async (path: string, data?: unknown) => {
    const response = await page.request.post(path, {headers: {authorization: `Bearer ${token}`, 'idempotency-key': randomUUID()}, data});
    expect(response.ok(), `${path} ${await response.text()}`).toBe(true);
    return response.json();
  };
  const owner = await post('/api/people', {name: 'Bea Lockwood', email: `bea.${randomUUID().slice(0, 8)}@example.test`});
  const {app} = (await post('/api/apps', {name: 'Tide Planner', kind: 'in_house', ownerId: owner.person.id})) as {app: {id: string}};

  await page.setViewportSize({width: 1280, height: 900});
  await page.goto(`/applications/${app.id}`);
  const panel = page.getByRole('tabpanel');
  await panel.getByRole('button', {name: 'Import package file'}).click();
  const dialog = page.getByRole('dialog', {name: 'Import a package file'});
  await dialog.locator('input[type=file]').setInputFiles({name: 'bun.lock', mimeType: 'text/plain', buffer: Buffer.from(BUN_LOCK)});
  await dialog.getByRole('button', {name: 'Import'}).click();
  await expect(panel.getByText('Import finished')).toBeVisible();

  await expect(panel.getByText('3 packages from bun.lock · read', {exact: false})).toBeVisible();
  const packages = panel.getByRole('table', {name: 'Packages'});
  await expect(packages).toContainText('next');
  await expect(packages).toContainText('15.5.9');
  await expect(panel.getByText('2 indirect packages read from the lockfile · read', {exact: false})).toBeVisible();
  await expectNoHorizontalScroll(page);
  await expectNoAxeViolations(page);
  await page.context().close();
});
