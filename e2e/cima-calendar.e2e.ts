import {randomUUID} from 'node:crypto';
import {expect, test, type Page} from '@playwright/test';
import {captureAtAllWidths, expectNoAxeViolations, expectNoHorizontalScroll} from './helpers';

/**
 * [102] Governance › CIMA › Calendar: an Admin opens a new entity's calendar (nothing dated, every gap shown), approves the
 * annual assessment schedule with the monthly board pack, and the calendar reads both from it, with what sets each cadence;
 * then filters by kind and changes the reminder offsets. Fictional names only.
 */

/** A date this many days from today, as the date fields take it. Far enough out to stay clear of the entity's time zone. */
const isoFromToday = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

/** Types an ISO date into a date field, as cima-assessments.e2e.ts does. */
async function typeDate(page: Page, field: ReturnType<Page['getByRole']>, iso: string) {
  await field.click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type(iso);
  await page.keyboard.press('Tab');
}

test('an Admin sees a new entity’s calendar as gaps, approves the schedule, and the calendar shows the annual assessment (R2 5.3) and the monthly board pack (policy), filters by kind and changes the reminders', async ({page}) => {
  // The journey (entity, schedule, filters, reminders, axe on each screen and three widths) runs past the default 30 s on CI.
  test.setTimeout(120_000);
  const name = `Harbour Trust ${randomUUID().slice(0, 6)} Ltd`;
  await page.goto('/governance/cima');
  await page.getByRole('button', {name: 'Add legal entity'}).click();
  let dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', {name: 'Legal name'}).fill(name);
  await dialog.getByRole('combobox', {name: 'Licence type'}).click();
  await page.getByRole('option', {name: 'Corporate services'}).click();
  await dialog.getByRole('button', {name: 'Add legal entity'}).click();
  await expect(dialog).toBeHidden();
  await page.getByRole('link', {name}).click();
  await expect(page.getByRole('heading', {level: 1, name})).toBeVisible();

  // Nothing is dated yet: the annual assessment has no date until a schedule is approved, a gap; nobody holds the
  // compliance owner role, so the reminders have nobody to go to.
  await page.getByRole('link', {name: 'Calendar', exact: true}).click();
  await expect(page).toHaveURL(/\/calendar$/);
  await expect(page.getByRole('heading', {level: 2, name: 'No dates yet'})).toBeVisible();
  await expect(page.getByText('Nobody gets the reminders')).toBeVisible();
  const dates = page.getByRole('table', {name: 'Due dates'});
  await expect(dates.getByRole('row').filter({hasText: 'Annual cybersecurity self-assessment'})).toContainText('No date');
  await expectNoAxeViolations(page);

  // The calendar links to the record that sets the date rather than copying it.
  await dates.getByRole('link', {name: 'Annual cybersecurity self-assessment'}).click();
  await expect(page).toHaveURL(/\/assessment$/);
  await page.getByRole('button', {name: 'Set schedule'}).click();
  dialog = page.getByRole('dialog');
  await typeDate(page, dialog.getByRole('combobox', {name: /^First assessment due/}), isoFromToday(200));
  await dialog.getByRole('button', {name: 'Approve schedule'}).click();
  await expect(dialog).toBeHidden();

  // The board pack is due at this month's end, before the assessment: it comes first. The annual cadence cites the
  // verified clause; the monthly pack is a product default, labelled policy.
  await page.getByRole('link', {name: 'Calendar', exact: true}).click();
  await expect(page.getByRole('heading', {level: 2, name: /^Next due .+: Monthly board pack$/})).toBeVisible();
  const assessment = dates.getByRole('row').filter({hasText: 'Annual cybersecurity self-assessment'});
  await expect(assessment).toContainText('Every year');
  await expect(assessment).toContainText('R2 5.3');
  await expect(assessment).toContainText('Upcoming');
  const boardPack = dates.getByRole('row').filter({hasText: 'Monthly board pack'});
  await expect(boardPack).toContainText('Every month');
  await expect(boardPack).toContainText('Policy');
  await expectNoAxeViolations(page);

  // A filter keeps one kind.
  await page.getByRole('combobox', {name: 'Kind'}).click();
  await page.getByRole('option', {name: 'Board reporting', exact: true}).click();
  await expect(dates.getByRole('link', {name: 'Monthly board pack'})).toBeVisible();
  await expect(dates.getByRole('link', {name: 'Annual cybersecurity self-assessment'})).toHaveCount(0);

  // The compliance owner (here a tenant admin) changes how many days before each date the reminders go.
  await page.getByRole('button', {name: 'Change reminders'}).click();
  dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', {name: 'Days before the due date'}).fill('45, 15');
  await dialog.getByRole('button', {name: 'Save reminders'}).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('45, 15 days before the due date.')).toBeVisible();
  await expect(page.getByRole('table', {name: 'Reminder deliveries'})).toContainText('No reminders yet');

  await page.setViewportSize({width: 360, height: 780});
  await page.reload();
  await expectNoHorizontalScroll(page);
  await expectNoAxeViolations(page);
  await captureAtAllWidths(page, 'cima-calendar');
});
