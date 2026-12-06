import {randomUUID} from 'node:crypto';
import {expect, test, type Locator, type Page} from '@playwright/test';
import {captureAtAllWidths, expectNoAxeViolations, expectNoHorizontalScroll} from './helpers';

/**
 * [100] Governance › CIMA › Incidents: an Admin records a material incident, sees the 72-hour clock and the deadlines
 * from the verified sources (a missing one shown as a gap), drafts the notification, approves it and records it as sent.
 * Fictional names only.
 */

const DAY_MS = 86_400_000;

/** Adds an entity through the dialog, as an Admin does, and opens its Incidents tab. */
async function openIncidentsTab(page: Page): Promise<void> {
  const name = `Coral Bay Fund ${randomUUID().slice(0, 6)} Ltd`;
  await page.goto('/governance/cima');
  await page.getByRole('button', {name: 'Add legal entity'}).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', {name: 'Legal name'}).fill(name);
  await dialog.getByRole('combobox', {name: 'Licence type'}).click();
  await page.getByRole('option', {name: 'Investment fund (mutual)'}).click();
  await dialog.getByRole('button', {name: 'Add legal entity'}).click();
  await expect(dialog).toBeHidden();
  await page.getByRole('link', {name}).click();
  // The entity's tab strip is the navigation that holds its Controls tab.
  await page.getByRole('navigation').filter({has: page.getByRole('link', {name: 'Controls', exact: true})}).getByRole('link', {name: 'Incidents', exact: true}).click();
  await expect(page).toHaveURL(/\/incidents$/);
}

/** The date field (a combobox beside its calendar button) and the time field (a textbox) are named by their label. */
const dateField = (dialog: Locator, label: string) => dialog.getByRole('combobox', {name: new RegExp(`^${label}\\b`)});
const timeField = (dialog: Locator) => dialog.getByRole('textbox', {name: /^At\b/});

/** Types into an Astryx date or time field, as a person does. */
async function typeInto(page: Page, field: Locator, value: string): Promise<void> {
  await field.click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type(value);
  await page.keyboard.press('Tab');
}

/** Picks an option from an Astryx selector in the dialog. */
async function choose(page: Page, dialog: Locator, label: string, option: string): Promise<void> {
  await dialog.getByRole('combobox', {name: label}).click();
  await page.getByRole('option', {name: option, exact: true}).click();
}

test('an Admin records a material incident, sees the 72-hour clock and its sources, then drafts, approves and records the notification as sent', async ({page}) => {
  await openIncidentsTab(page);
  await expect(page.getByRole('heading', {name: 'No incidents yet', exact: true})).toBeVisible();
  await expectNoAxeViolations(page);

  await page.getByRole('button', {name: 'Record an incident'}).click();
  const dialog = page.getByRole('dialog');
  // Discovered yesterday at 09:00 on the entity's clock: well inside the 72 hours.
  const yesterday = new Date(Date.now() - DAY_MS).toISOString().slice(0, 10);
  await dialog.getByRole('textbox', {name: 'Title'}).fill('Ransomware on the file server');
  await typeInto(page, dateField(dialog, 'Discovered on'), yesterday);
  await typeInto(page, timeField(dialog), '09:00');
  await choose(page, dialog, 'Severity', 'High');
  await choose(page, dialog, 'Materiality', 'Material');
  await expectNoAxeViolations(page);
  await dialog.getByRole('button', {name: 'Record incident'}).click();
  await expect(dialog).toBeHidden();

  // The list leads with the incident to notify now; the incident page leads with the clock and its one next step.
  await expect(page.getByText('Notify now: Ransomware on the file server')).toBeVisible();
  await page.getByRole('table', {name: 'Incidents'}).getByRole('link', {name: 'Ransomware on the file server'}).click();
  await expect(page.getByText(/^Notify CIMA now\. \d+ hours? left before the outer limit\.$/)).toBeVisible();
  const deadlines = page.getByRole('table', {name: 'Notification deadlines'});
  await expect(deadlines).toContainText('R1v2 8.1');
  await expect(deadlines).toContainText('Gap: the verified sources set no interval');
  await expect(deadlines).toContainText('Gap: the verified sources set no deadline');
  await expectNoAxeViolations(page);

  await page.getByRole('button', {name: 'Draft notification'}).click();
  const notifications = page.getByRole('table', {name: 'Notifications to CIMA'});
  await expect(notifications).toContainText('Draft');
  await page.getByRole('button', {name: 'Approve notification'}).click();
  await expect(notifications).toContainText('Approved, not sent');

  await page.getByRole('button', {name: 'Record as sent'}).first().click();
  // Sent an hour after discovery: inside the limit, and never in the future.
  await typeInto(page, dateField(dialog, 'Sent on'), yesterday);
  await typeInto(page, timeField(dialog), '10:00');
  await dialog.getByRole('button', {name: 'Record as sent'}).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('The notification was recorded as sent within the 72-hour limit.')).toBeVisible();
  await expect(notifications).toContainText('Sent');
  await expect(page.getByText('Notify now: Ransomware on the file server')).toHaveCount(0);
  await expectNoAxeViolations(page);

  await page.setViewportSize({width: 360, height: 780});
  await expectNoHorizontalScroll(page);
  await captureAtAllWidths(page, 'cima-incident');
});
