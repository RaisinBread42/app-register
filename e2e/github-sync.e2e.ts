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

test('an application with no linked repository offers the link form on its Dependencies tab', async ({page}) => {
  await page.goto('/applications');
  await page.getByRole('link', {name: 'Northwind Portal'}).first().click();
  await page.getByRole('tab', {name: /Dependencies/}).click();
  await expect(page.getByRole('heading', {name: 'Source repository'})).toBeVisible();
});

/**
 * [113] The outside network is blocked here, so GitHub cannot be reached (nor faked in the app server): the Repository
 * field says it could not list the repositories, never "no repositories", and the name typed still links and reads.
 */
test('[113] when the repositories cannot be listed, the Repository field says so and still links the name typed', async ({browser}) => {
  test.setTimeout(120_000);
  const {page, token} = await signedInSession(browser, await freshWorkspaceAdmin());
  const post = async (path: string, data?: unknown) => {
    const response = await page.request.post(path, {headers: {authorization: `Bearer ${token}`, 'idempotency-key': randomUUID()}, data});
    expect(response.ok(), `${path} ${await response.text()}`).toBe(true);
    return response.json();
  };
  const owner = await post('/api/people', {name: 'Robin Harbour', email: `robin.${randomUUID().slice(0, 8)}@example.test`});
  const {app} = (await post('/api/apps', {name: 'Harbour Bookings', kind: 'in_house', ownerId: owner.person.id})) as {app: {id: string}};
  const githubToken = 'github_pat_11FICTIONAL0000000000_e2epickerwxyz';
  await post('/api/settings/source-credentials', {provider: 'github', label: 'Harbour org read-only', token: githubToken, organization: 'harbour-digital'});

  await page.goto(`/applications/${app.id}?tab=dependencies`);
  await expect(page.getByRole('heading', {name: 'Source repository'})).toBeVisible();
  await page.getByRole('button', {name: 'List repositories'}).click();
  const warning = page.getByRole('status').filter({hasText: 'Could not list the repositories: type the name instead'});
  await expect(warning).toContainText('GitHub did not answer in time', {timeout: 30_000});
  await expect(page.getByText(/no repositories/i)).toHaveCount(0);
  expect(await page.content(), 'the token never reaches the page, its server payload included').not.toContain(githubToken);
  await expectNoAxeViolations(page);
  await captureAtAllWidths(page, 'app-detail-repository-not-listed');

  const repositoryField = page.getByRole('combobox', {name: 'Repository'});
  await repositoryField.fill('harbour-bookings');
  await expect(page.getByRole('option', {name: 'Type owner/repository'})).toBeVisible();
  await expect(page.getByRole('button', {name: 'Link and read'})).toBeDisabled();
  await repositoryField.fill('harbour-digital/harbour-bookings');
  await expect(page.getByRole('option', {name: 'Link and read uses the name as typed'})).toBeVisible();
  await page.getByRole('button', {name: 'Link and read'}).click();
  await expect(page.getByRole('heading', {name: 'GitHub repository: harbour-digital/harbour-bookings'})).toBeVisible({timeout: 30_000});
  await expect(page.getByText('The last read did not bring dependencies')).toBeVisible();
  await page.context().close();
});

/**
 * [113] Two tokens that name no organisation, as tokens added before [84] do. What the Admin named for Azure DevOps
 * (organization and project) is forgotten when the code host changes, so a GitHub list asks GitHub for the organisation
 * named for it and never carries the Azure DevOps project. GitHub can't be reached here, so it says it did not answer.
 */
test('[113] switching from Azure DevOps to GitHub lists the GitHub organisation without the Azure DevOps project', async ({browser}) => {
  test.setTimeout(120_000);
  const {page, token} = await signedInSession(browser, await freshWorkspaceAdmin());
  const post = async (path: string, data?: unknown) => {
    const response = await page.request.post(path, {headers: {authorization: `Bearer ${token}`, 'idempotency-key': randomUUID()}, data});
    expect(response.ok(), `${path} ${await response.text()}`).toBe(true);
    return response.json();
  };
  const owner = await post('/api/people', {name: 'Robin Harbour', email: `robin.${randomUUID().slice(0, 8)}@example.test`});
  const {app} = (await post('/api/apps', {name: 'Harbour Bookings', kind: 'in_house', ownerId: owner.person.id})) as {app: {id: string}};
  await post('/api/settings/source-credentials', {provider: 'github', label: 'Older GitHub read', token: 'github_pat_11FICTIONAL0000000000_e2eswitchwxyz'});
  await post('/api/settings/source-credentials', {provider: 'azure_devops', label: 'Older Azure read', token: 'fictionalazuredevopspate2eswitchabcd'});

  await page.goto(`/applications/${app.id}?tab=dependencies`);
  await page.getByRole('combobox', {name: 'Code host'}).click();
  await page.getByRole('option', {name: 'Azure DevOps'}).click();
  await page.getByRole('textbox', {name: 'Organization'}).fill('contoso');
  await page.getByRole('textbox', {name: 'Project'}).fill('Portal');
  await page.getByRole('combobox', {name: 'Repository'}).fill('Portal/harbour-bookings');
  await expect(page.getByRole('option', {name: 'Type organization/project/repository'})).toBeVisible();
  await expect(page.getByRole('button', {name: 'Link and read'})).toBeDisabled();

  await page.getByRole('combobox', {name: 'Code host'}).click();
  await page.getByRole('option', {name: 'GitHub'}).click();
  await expect(page.getByRole('textbox', {name: 'Project'})).toHaveCount(0);
  await expect(page.getByRole('textbox', {name: 'Organisation'})).toHaveValue('');
  await page.getByRole('textbox', {name: 'Organisation'}).fill('harbour-digital');
  await page.getByRole('button', {name: 'List repositories'}).click();
  const warning = page.getByRole('status').filter({hasText: 'Could not list the repositories'});
  await expect(warning).toContainText('GitHub did not answer in time', {timeout: 30_000});
  await expect(warning, 'no Azure DevOps project went with the GitHub organisation').not.toContainText('project');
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
