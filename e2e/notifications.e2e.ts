import {expect, test} from '@playwright/test';
import {captureAtAllWidths, expectNoAxeViolations, expectNoHorizontalScroll} from './helpers';

/** [35] Settings › Notifications: recipients, the dry run that comes before sending, and deliveries. */

const API = {authorization: `Bearer ${process.env.APP_REGISTER_API_KEY}`};

// The suites after this one expect sending off.
test.afterEach(async ({request}) => {
  await request.patch('/api/settings/notifications', {headers: API, data: {isSendingEnabled: false}});
});

test('sending stays off until a dry run lists what would go to whom; the section passes axe at every width', async ({page}) => {
  await page.goto('/settings?section=notifications');
  await expect(page.getByRole('navigation').first().getByRole('link', {name: 'Notifications', exact: true})).toHaveAttribute('aria-current', 'page');
  await expect(page.getByText(/Off: nothing is sent/)).toBeVisible();
  const turnOn = page.getByRole('button', {name: 'Turn sending on'});
  await expect(turnOn).toBeDisabled();

  await page.getByRole('button', {name: 'Run dry run'}).click();
  await expect(page.getByRole('table', {name: 'What the next send would email'})).toBeVisible();
  await expect(page.getByText(/Last dry run:/)).toBeVisible();
  await expect(turnOn).toBeEnabled();
  await expect(page.getByRole('table', {name: 'Reminder deliveries'})).toBeVisible();
  await expect(turnOn, 'after a dry run, turning sending on is the next step').toHaveAttribute('data-variant', 'primary');

  // [121] Unsaved recipients make saving them the one primary step.
  const backup = page.getByRole('checkbox', {name: "Each application's backup owner"});
  await backup.click();
  await expect(page.getByRole('button', {name: 'Save recipients'})).toHaveAttribute('data-variant', 'primary');
  await expect(turnOn).not.toHaveAttribute('data-variant', 'primary');
  await expect(page.getByRole('button', {name: 'Run dry run'})).not.toHaveAttribute('data-variant', 'primary');
  await backup.click();
  await expect(page.getByRole('button', {name: 'Save recipients'})).toBeDisabled();
  await expectNoAxeViolations(page);
  await page.setViewportSize({width: 360, height: 780});
  await expectNoHorizontalScroll(page);
  await captureAtAllWidths(page, 'settings-notifications');
});
