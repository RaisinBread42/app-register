import {expect, test, type Page} from '@playwright/test';
import {expectNoAxeViolations} from './helpers';

/** [77] On a wide screen (the default 1280 px) the open notice sits in a panel beside the list, not in a modal drawer. */
const panel = (page: Page) => page.getByRole('region', {name: 'Selected notice'});

test('Journey C: open a notice, see app, reason and source, snooze it with a reason, and the list updates', async ({page}) => {
  await page.goto('/notices');
  await expect(page.getByRole('heading', {level: 1, name: 'Notices'})).toBeVisible();
  const first = page.locator('a[data-inbox-row]').first();
  await expect(first).toHaveText('Demo advisory: request smuggling in the router');

  await first.click();
  await expect(page).toHaveURL(/notice=/);
  const drawer = panel(page);
  await expect(drawer.getByRole('heading', {name: 'What to do'})).toBeVisible();
  for (const label of ['What happened', 'Why we think so', 'Source']) {
    await expect(drawer.getByText(label, {exact: true})).toBeVisible();
  }
  await expect(drawer.getByText(/^Affects Northwind Portal, which uses express /)).toBeVisible();
  await expect(drawer.getByRole('link', {name: 'Northwind Portal'})).toBeVisible();
  await expect(drawer.getByText('High confidence')).toBeVisible();
  await expectNoAxeViolations(page);

  await drawer.getByRole('button', {name: 'Snooze'}).click();
  await drawer.getByRole('button', {name: 'Snooze'}).click();
  await expect(drawer.getByText(/date after today/)).toBeVisible();
  await drawer.getByLabel('Snooze until').fill('2099-01-01');
  await drawer.getByRole('textbox', {name: 'Reason'}).fill('Waiting for the vendor fix');
  await drawer.getByRole('button', {name: 'Snooze'}).click();
  await expect(page.getByText(/^Snoozed:/).first()).toBeVisible();

  await page.goBack();
  await expect(page).not.toHaveURL(/notice=/);
  await expect(page.locator('a[data-inbox-row]', {hasText: 'request smuggling'})).toHaveCount(0);
  // [70] The view switch replaced the Status list; [77] it is a segmented control.
  await page.getByRole('radio', {name: /^Snoozed/}).click();
  await expect(page.locator('a[data-inbox-row]', {hasText: 'request smuggling'})).toHaveCount(1);
});

test('mark reviewing confirms with Undo, and Undo brings the notice back to new', async ({page}) => {
  await page.goto('/notices');
  await page.locator('a[data-inbox-row]', {hasText: 'prototype pollution'}).click();
  const drawer = panel(page);
  await expect(drawer.getByRole('heading', {level: 2})).toContainText('prototype pollution');
  await drawer.getByRole('button', {name: 'Mark reviewing'}).click();
  await expect(drawer.getByText(/ · Reviewing · /)).toBeVisible();
  await page.getByRole('button', {name: 'Undo'}).click();
  await expect(drawer.getByText(/ · New · /)).toBeVisible();
});

test('the inbox works by keyboard: j moves between notices, Enter opens, ? lists the shortcuts', async ({page}) => {
  await page.goto('/notices');
  // [38] A page-wide loading state streams first: wait for the inbox before using its keys.
  await expect(page.locator('a[data-inbox-row]').first()).toBeVisible();
  // The rows are drawn before the page is interactive; a key pressed before that does nothing. Each try starts again.
  await expect(async () => {
    await page.getByRole('heading', {level: 1, name: 'Notices'}).click();
    await page.keyboard.press('j');
    await expect(page.locator('a[data-inbox-row]').first()).toBeFocused({timeout: 1000});
  }).toPass({timeout: 15_000});
  await page.keyboard.press('j');
  const second = page.locator('a[data-inbox-row]').nth(1);
  await expect(second).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(panel(page).getByRole('heading', {level: 2, name: (await second.textContent())!})).toBeFocused();
  await page.keyboard.press('Escape');
  // The shortcuts listen beside the panel and once it has closed.
  await expect(panel(page)).toBeHidden();
  await page.keyboard.press('?');
  await expect(page.getByRole('heading', {name: 'Keyboard shortcuts'})).toBeVisible();
});

test('a deep link to a notice opens it, and the side nav shows the open count as text', async ({page}) => {
  await page.goto('/notices');
  const second = page.locator('a[data-inbox-row]').nth(1);
  const href = await second.getAttribute('href');
  const title = (await second.textContent())!;
  await page.goto(href!);
  await expect(panel(page).getByRole('heading', {level: 2, name: title})).toBeVisible();
  await expect(page.getByRole('navigation').first().getByRole('link', {name: /^Notices \d+$/})).toBeVisible();
});
