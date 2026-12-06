import {expect, test, type Page} from '@playwright/test';
import {VIEWPORTS} from './e2e-config';
import {captureAtAllWidths, expectNoAxeViolations, expectNoHorizontalScroll} from './helpers';

/**
 * [88] Settings › Sources and syncing as an Admin: every connected source in one table with its status, last sync, next
 * run and the applications it feeds; a failing source leads the page with what is wrong, and its fix is the one primary
 * action; the deploy steps to copy (the action pinned to a commit SHA) and the MCP server's address. Azure cannot be
 * reached here (the e2e server blocks the outside network), so connecting it gives a real failed read. Fictional ids only.
 */

const TENANT = '22222222-3333-4444-8555-666666666666';
const CLIENT = '77777777-8888-4999-aaaa-bbbbbbbbbbbb';
const SECRET = 'Fict~ional.Secret_e2e88-0123456789WXYZ';
const NEW_SECRET = 'Fict~ional.Secret_e2e88-9876543210ABCD';

const clipboard = (page: Page) => page.evaluate(() => navigator.clipboard.readText());
/** The primary buttons and links a person can see in the page's content: the brand allows one per screen ([115] the shell is not counted). */
const primaryActions = (page: Page) => page.locator('main, [role="main"]').first().locator('[data-variant="primary"]:visible');

test('[88] a failing source leads Sources and syncing with its fix; each source shows its status, next run and what it feeds; the deploy steps and MCP address copy', async ({page, baseURL}) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/settings?section=sources');
  await expect(page.getByRole('navigation').first().getByRole('link', {name: 'Sources and syncing', exact: true})).toHaveAttribute('aria-current', 'page');
  const table = page.getByRole('table', {name: 'Connected sources'});
  const row = (name: string) => table.getByRole('row').filter({hasText: name});
  await expect(row('Deploy reports')).toContainText('On every deploy');
  await expect(row('AI assistants (MCP)')).toContainText('When an assistant asks');
  await expect(row('AI assistants (MCP)')).toContainText('Not linked to applications');

  // AC2: connect Azure; its read cannot reach Azure, so it fails and leads the page.
  await page.getByRole('button', {name: 'Connect Azure'}).click();
  const connect = page.getByRole('dialog', {name: 'Connect Azure'});
  await connect.getByLabel('Directory (tenant) ID').fill(TENANT);
  await connect.getByLabel('Application (client) ID').fill(CLIENT);
  await connect.getByLabel('Client secret value').fill(SECRET);
  await connect.getByRole('button', {name: 'Connect Azure'}).click();

  const banner = page.getByText('Azure subscriptions could not be read');
  await expect(banner).toBeVisible();
  expect((await banner.boundingBox())!.y).toBeLessThan((await table.boundingBox())!.y);
  await expect(page.getByText(/applications? (is|are) not being updated from it|No application is linked to it yet/).first()).toBeVisible();
  await expect(primaryActions(page)).toHaveCount(1);
  await expect(primaryActions(page)).toHaveText('Replace secret');

  // AC1: the failing source is the table's first row, with its status, when it failed, its next try and what it feeds.
  await expect(table.getByRole('row').nth(1)).toContainText('Azure subscriptions');
  await expect(row('Azure subscriptions')).toContainText(`Tenant ${TENANT}`);
  await expect(row('Azure subscriptions')).toContainText('Failing');
  await expect(row('Azure subscriptions')).toContainText(/Failed (just now|\d+ min ago)/);
  await expect(row('Azure subscriptions')).toContainText(/Tries again (in \d+ min|today, \d\d:\d\d UTC|tomorrow, \d\d:\d\d UTC)/);
  await expect(row('Azure subscriptions')).toContainText(/\d+ applications?|No application yet/);
  await expect(page.getByText(SECRET)).toHaveCount(0);

  // AC5: accessible and without sideways scrolling at 360, 768 and 1280 (before any copy toast shows).
  for (const viewport of VIEWPORTS) {
    await page.setViewportSize({width: viewport.width, height: viewport.height});
    await expectNoAxeViolations(page);
    await expectNoHorizontalScroll(page);
  }
  await captureAtAllWidths(page, 'settings-sources-syncing');

  // AC3: both deploy steps copy, the action pinned to a full commit SHA, the address https only.
  await page.getByRole('button', {name: 'Copy the GitHub Actions step'}).click();
  await expect(page.getByRole('region', {name: 'Notifications'}).getByText('GitHub Actions step copied')).toBeVisible();
  const githubStep = await clipboard(page);
  expect(githubStep).toMatch(/uses: RaisinBread42\/app-register\/\.github\/actions\/deploy-report@[0-9a-f]{40} # a full commit SHA/);
  expect(githubStep).toContain('url: https://register.example.com\n');
  await page.getByRole('button', {name: 'Copy the Azure Pipelines step'}).click();
  const pipelineStep = await clipboard(page);
  expect(pipelineStep).toContain('- script: node deploy-report.mjs');
  expect(pipelineStep).toContain('APP_REGISTER_URL: https://register.example.com\n');
  await expect(page.getByText(/not served over https, so the steps show an example address/)).toBeVisible();

  // AC4: the MCP server's address on this App Register, and which token to use.
  await expect(page.getByRole('textbox', {name: 'Server URL', exact: true})).toHaveValue(`${baseURL}/api/mcp`);
  await expect(page.getByText('Which token')).toBeVisible();
  await page.getByRole('button', {name: 'Copy URL'}).click();
  expect(await clipboard(page)).toBe(`${baseURL}/api/mcp`);

  // The fix: the banner's Replace secret opens the same dialog as the Azure card's, with the ids filled in.
  await primaryActions(page).click();
  const replace = page.getByRole('dialog', {name: 'Replace the Azure service principal'});
  await expect(replace.getByLabel('Directory (tenant) ID')).toHaveValue(TENANT);
  await replace.getByLabel('Client secret value').fill(NEW_SECRET);
  await replace.getByRole('button', {name: 'Replace secret'}).click();
  await expect(page.getByText(/secret ending …ABCD/)).toBeVisible();

  await page.getByRole('button', {name: 'Disconnect'}).click();
  await page.getByRole('alertdialog').getByRole('button', {name: 'Disconnect'}).click();
  await expect(banner).toHaveCount(0);
  await expect(row('Azure subscriptions')).toHaveCount(0);
});
