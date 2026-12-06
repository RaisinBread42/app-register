import {randomUUID} from 'node:crypto';
import {expect, test} from '@playwright/test';
import {freshWorkspaceAdmin, signedInSession} from './fresh-workspace';
import {captureAtAllWidths, expectNoAxeViolations} from './helpers';

/** [42] Settings › Sources and syncing ([88]) › GitHub: what is read, before anything is connected; a token added, rotated and revoked. No real token, no call to GitHub. */

test('an Admin sees exactly what GitHub sync reads, adds a read-only token shown only by its last four characters, rotates it and revokes it', async ({page}) => {
  const suffix = randomUUID().slice(0, 4);
  await page.goto('/settings?section=sources');
  await expect(page.getByRole('heading', {name: 'GitHub', exact: true})).toBeVisible();
  await expect(page.getByText(/package-lock\.json, pnpm-lock\.yaml, yarn\.lock, npm-shrinkwrap\.json, bun\.lock, package\.json at its root/).first()).toBeVisible();
  await expect(page.getByText(/No code, issues or other files are read or stored/)).toBeVisible();

  await page.getByRole('button', {name: 'Add token'}).first().click();
  const dialog = page.getByRole('dialog', {name: 'Add a GitHub token'});
  await dialog.getByLabel('Label').fill(`Portal read-only ${suffix}`);
  await dialog.getByLabel('Token').fill(`github_pat_11FICTIONAL0000000000_e2e${suffix}wxyz`);
  await dialog.getByRole('button', {name: 'Add token'}).click();
  const row = page.getByRole('table', {name: 'GitHub tokens'}).getByRole('row').filter({hasText: `Portal read-only ${suffix}`});
  await expect(row).toContainText('…wxyz');
  await expect(page.getByText(`github_pat_11FICTIONAL0000000000_e2e${suffix}wxyz`)).toHaveCount(0);
  await expectNoAxeViolations(page);
  await captureAtAllWidths(page, 'settings-github');

  await row.getByRole('button', {name: 'Rotate'}).click();
  await page.getByRole('dialog').getByLabel('Token').fill(`github_pat_11FICTIONAL0000000000_e2e${suffix}rot1`);
  await page.getByRole('dialog').getByRole('button', {name: 'Replace token'}).click();
  await expect(row).toContainText('…rot1');

  await row.getByRole('button', {name: 'Revoke'}).click();
  await page.getByRole('alertdialog').getByRole('button', {name: 'Revoke'}).click();
  await expect(row).toContainText('Revoked');
});

test('an application with no linked repository shows its Source repository status on its Dependencies tab', async ({page}) => {
  await page.goto('/applications');
  await page.getByRole('link', {name: 'Northwind Portal'}).first().click();
  await page.getByRole('tab', {name: /Dependencies/}).click();
  await expect(page.getByRole('heading', {name: 'Source repository'})).toBeVisible();
});

/**
 * [143] No application is linked by hand: the repository its Code link names is linked and read once a connected token
 * can read it. The outside network is blocked here, so no token can read GitHub: the Dependencies tab and Check now say
 * so and point to Sources and syncing, an application with no Code link points to Edit details, and Sources and syncing
 * names both. No real token, no call to GitHub.
 */
test('[143] the repository in the Code link is read with no link form, and each page says why one is not read', async ({browser}) => {
  test.setTimeout(120_000);
  const {page, token} = await signedInSession(browser, await freshWorkspaceAdmin());
  const post = async (path: string, data?: unknown) => {
    const response = await page.request.post(path, {headers: {authorization: `Bearer ${token}`, 'idempotency-key': randomUUID()}, data});
    expect(response.ok(), `${path} ${await response.text()}`).toBe(true);
    return response.json();
  };
  const githubToken = 'github_pat_11FICTIONAL0000000000_e2ecodelinkwxyz';
  await post('/api/settings/source-credentials', {provider: 'github', label: 'Harbour org read-only', token: githubToken, organization: 'harbour-digital'});
  const owner = await post('/api/people', {name: 'Robin Harbour', email: `robin.${randomUUID().slice(0, 8)}@example.test`});
  const {app} = (await post('/api/apps', {name: 'Harbour Bookings', kind: 'in_house', ownerId: owner.person.id, repositoryUrl: 'https://github.com/harbour-digital/harbour-bookings'})) as {app: {id: string}};
  const {app: wiki} = (await post('/api/apps', {name: 'Harbour Wiki', kind: 'in_house', ownerId: owner.person.id})) as {app: {id: string}};

  await page.goto(`/applications/${app.id}?tab=dependencies`);
  const panel = page.locator('#source-repository');
  await expect(panel.getByRole('heading', {name: 'Source repository'})).toBeVisible();
  await expect(panel).toContainText('No connected source can read the Code link github.com/harbour-digital/harbour-bookings.');
  await expect(panel.getByRole('link', {name: 'Sources and syncing', exact: true})).toHaveAttribute('href', '/settings?section=sources');
  await expect(page.getByRole('combobox', {name: 'Repository'})).toHaveCount(0);
  await expect(page.getByRole('button', {name: 'Link and read', exact: true})).toHaveCount(0);
  expect(await page.content(), 'the token never reaches the page, its server payload included').not.toContain(githubToken);

  await page.getByRole('button', {name: 'Check now', exact: true}).click();
  const result = page.getByRole('status', {name: 'Check result'});
  await expect(result).toContainText(
    'No connected source can read the Code link github.com/harbour-digital/harbour-bookings: checked the versions stored, which may be out of date. Connect it in Settings › Sources and syncing.',
    {timeout: 60_000},
  );
  await expectNoAxeViolations(page);
  await captureAtAllWidths(page, 'app-detail-code-link-not-read');

  await page.goto(`/applications/${wiki.id}?tab=dependencies`);
  await expect(panel).toContainText('Add the Code link to read its packages from a connected GitHub or Azure DevOps source.');
  await panel.getByRole('link', {name: 'Edit details', exact: true}).click();
  await expect(page).toHaveURL(new RegExp(`/applications/${wiki.id}/edit$`));
  await expect(page.getByText(/Needed for its packages to be read from a connected GitHub or Azure DevOps source/)).toBeVisible();

  await page.goto('/settings?section=sources');
  const row = page.getByRole('table', {name: 'Connected sources'}).getByRole('row').filter({hasText: 'Harbour org read-only'});
  await expect(row).toContainText("The repository in each application's Code link, and its package file. Each application needs its Code link.");
  await expect(row).toContainText('1 Code link no connected token can read: Harbour Bookings');
  await expect(row).toContainText('1 application with no Code link: Harbour Wiki');
  await expect(page.getByText(/Deploy reports and repository reads combine: while an application reports production deploys/)).toBeVisible();
  await page.context().close();
});

test('[43] the Azure DevOps card says what is read and takes a Code (Read) token, shown only by its last four characters', async ({page}) => {
  const suffix = randomUUID().slice(0, 4);
  await page.goto('/settings?section=sources');
  const card = page.getByRole('heading', {name: 'Azure DevOps'});
  await expect(card).toBeVisible();
  await expect(page.getByText(/No code, work items or other files are read or stored/)).toBeVisible();
  await page.getByRole('button', {name: 'Add token'}).nth(1).click();
  const dialog = page.getByRole('dialog', {name: 'Add an Azure DevOps token'});
  await dialog.getByLabel('Label').fill(`Contoso code read ${suffix}`);
  await dialog.getByLabel('Token').fill(`fictionalazuredevopspat0123456789${suffix}abcd`);
  await dialog.getByRole('button', {name: 'Add token'}).click();
  await expect(page.getByRole('table', {name: 'Azure DevOps tokens'}).getByRole('row').filter({hasText: `Contoso code read ${suffix}`})).toContainText('…abcd');
});
