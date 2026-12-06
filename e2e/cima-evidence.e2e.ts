import {randomUUID} from 'node:crypto';
import {expect, test, type Locator, type Page} from '@playwright/test';
import {captureAtAllWidths, expectNoAxeViolations, expectNoHorizontalScroll} from './helpers';

/**
 * [95] Governance › CIMA › Evidence & Findings: an Admin adds a link as evidence for a control and a file that waits for
 * its malware scan (no scanner in this run), opens a finding and records a retest. Nobody reviews evidence they added or
 * closes a finding on their own retest, so neither button is offered; the control shows its evidence. Fictional names only.
 */

const DAY_MS = 86_400_000;
const PACK = 'CIMA cybersecurity: Rule and Statement of Guidance (April 2023)';
const EVIDENCE = 'Outsourcing register review';
const FILE_EVIDENCE = 'Restore test log';
const FINDING = 'Restore took longer than the recovery objective';

/** Adds a corporate services entity, then loads, reviews and publishes the CIMA pack on its Controls tab. */
async function entityWithControls(page: Page): Promise<string> {
  const name = `Seven Mile Trust ${randomUUID().slice(0, 6)} Ltd`;
  await page.goto('/governance/cima');
  await page.getByRole('button', {name: 'Add legal entity'}).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', {name: 'Legal name'}).fill(name);
  await dialog.getByRole('combobox', {name: 'Licence type'}).click();
  await page.getByRole('option', {name: 'Corporate services'}).click();
  await dialog.getByRole('button', {name: 'Add legal entity'}).click();
  await expect(dialog).toBeHidden();
  await page.getByRole('link', {name}).click();
  await expect(page.getByRole('heading', {level: 1, name})).toBeVisible();
  const overview = page.url();
  await page.goto(`${overview}/controls`);
  await page.getByRole('button', {name: `Load ${PACK}`}).click();
  await page.getByRole('button', {name: 'Review source mapping'}).click();
  const review = page.getByRole('dialog');
  await review.getByRole('textbox', {name: 'What you checked'}).fill('Checked each clause against the April 2023 documents.');
  await review.getByRole('button', {name: 'Mark as reviewed'}).click();
  await expect(review).toBeHidden();
  await page.getByRole('button', {name: 'Publish version 1'}).click();
  const publish = page.getByRole('dialog');
  await publish.getByRole('button', {name: 'Publish'}).click();
  await expect(publish).toBeHidden();
  return overview;
}

/** The date field (a combobox beside its calendar button) is named by its label. */
const dateField = (dialog: Locator, label: string) => dialog.getByRole('combobox', {name: new RegExp(`^${label}\\b`)});

/** Types into an Astryx date field, as a person does. */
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

test('an Admin adds evidence for a control and a file that waits for its malware scan, opens a finding and records a retest; nobody approves their own work', async ({page}) => {
  const overview = await entityWithControls(page);
  const nextYear = new Date(Date.now() + 365 * DAY_MS).toISOString().slice(0, 10);

  await page.goto(`${overview}/evidence`);
  await expect(page.getByRole('heading', {level: 2, name: 'Evidence', exact: true})).toBeVisible();
  // No scanner is set up in this run: the page says so before anything is uploaded.
  await expect(page.getByText('Uploaded files wait for their malware scan')).toBeVisible();
  await expectNoAxeViolations(page);

  // A link to evidence kept elsewhere, for Rule 6.5.1.
  await page.getByRole('button', {name: 'Add evidence'}).click();
  let dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', {name: 'Title'}).fill(EVIDENCE);
  // A multi-selector's trigger is a button named by its label; its panel opens with a search field.
  await dialog.getByRole('button', {name: 'Controls it is evidence for'}).click();
  await page.getByRole('combobox', {name: 'Search options'}).fill('6.5.1');
  await page.getByRole('option', {name: /^Rule 6\.5\.1 ·/}).click();
  await dialog.getByRole('textbox', {name: 'Title'}).click();
  await dialog.getByRole('textbox', {name: 'Link'}).fill('https://docs.example.test/outsourcing-review-2026');
  await typeInto(page, dateField(dialog, 'Expires on'), nextYear);
  await dialog.getByRole('button', {name: 'Add evidence'}).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('heading', {level: 2, name: '1 evidence record has gaps, of 1'})).toBeVisible();
  const row = page.getByRole('row').filter({hasText: EVIDENCE});
  await expect(row.getByText('Awaiting review')).toBeVisible();
  // Its Owner cell says so (the Gaps cell lists it too).
  await expect(row.getByRole('cell', {name: 'No accountable owner', exact: true})).toBeVisible();

  // Whoever added it never sees the review step on it.
  await page.getByRole('link', {name: EVIDENCE}).click();
  let drawer = page.getByRole('dialog', {name: EVIDENCE});
  await expect(drawer.getByRole('button', {name: 'Add a new version'})).toBeVisible();
  await expect(drawer.getByRole('button', {name: /^Review version/})).toHaveCount(0);
  await expect(drawer.getByText('Not reviewed by a person')).toBeVisible();
  await expectNoAxeViolations(page);
  await page.keyboard.press('Escape');

  // A file waits for its scan: it cannot be downloaded.
  await page.getByRole('button', {name: 'Add evidence'}).click();
  dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', {name: 'Title'}).fill(FILE_EVIDENCE);
  await dialog.getByRole('radio', {name: /^A file/}).click();
  await dialog.locator('input[type=file]').setInputFiles({name: 'restore-test.txt', mimeType: 'text/plain', buffer: Buffer.from('Restore of the client database completed in 42 minutes (fictional)\n')});
  await typeInto(page, dateField(dialog, 'Expires on'), nextYear);
  await dialog.getByRole('button', {name: 'Add evidence'}).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('row').filter({hasText: FILE_EVIDENCE}).getByText('Waiting for malware scan')).toBeVisible();
  await page.getByRole('link', {name: FILE_EVIDENCE}).click();
  drawer = page.getByRole('dialog', {name: FILE_EVIDENCE});
  await expect(drawer.getByText('restore-test.txt')).toBeVisible();
  await expect(drawer.getByRole('link', {name: /^Download/})).toHaveCount(0);
  await page.keyboard.press('Escape');

  // A finding, and a passing retest by the same person: someone else must close it.
  await page.getByRole('button', {name: 'Open a finding'}).click();
  dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', {name: 'Finding'}).fill(FINDING);
  await choose(page, dialog, 'Severity', 'High');
  await dialog.getByRole('textbox', {name: 'Source'}).fill('Internal audit');
  await dialog.getByRole('button', {name: 'Open finding'}).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('heading', {level: 2, name: '1 open finding'})).toBeVisible();
  await page.getByRole('link', {name: FINDING}).click();
  drawer = page.getByRole('dialog', {name: FINDING});
  await drawer.getByRole('button', {name: 'Record a retest'}).click();
  dialog = page.getByRole('dialog', {name: 'Record a retest'});
  await choose(page, dialog, 'Result', 'Passed');
  await dialog.getByRole('button', {name: 'Record retest'}).click();
  await expect(dialog).toBeHidden();
  await expect(drawer.getByRole('table', {name: `Retests of ${FINDING}`}).getByText('Passed')).toBeVisible();
  await expect(drawer.getByRole('button', {name: 'Close finding'})).toHaveCount(0);
  await page.keyboard.press('Escape');

  // The control lists its evidence; until a person reviews it, it is not verified.
  await page.goto(`${overview}/controls`);
  await page.getByRole('searchbox', {name: 'Search controls'}).fill('outsource IT functions');
  const control = page.getByRole('link', {name: /Rule 6\.5\.1/});
  await expect(page.getByRole('row').filter({has: control}).getByText('Pending review')).toBeVisible();
  await control.click();
  const controlDrawer = page.getByRole('dialog', {name: /Rule 6\.5\.1/});
  await expect(controlDrawer.getByRole('link', {name: EVIDENCE})).toBeVisible();
  await expect(controlDrawer.getByText(/^Awaiting review, version 1/)).toBeVisible();
  await page.keyboard.press('Escape');

  // [103] A retention period: the months commit as the field loses focus, so Save right after typing saves them.
  await page.goto(`${overview}/evidence`);
  await page.getByRole('button', {name: 'Set Rule retention'}).click();
  dialog = page.getByRole('dialog', {name: /^Rule: how long files are kept/});
  await dialog.getByRole('spinbutton', {name: /^Months after the evidence expires/}).fill('24');
  await dialog.getByRole('button', {name: 'Save'}).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('table', {name: 'Retention'}).getByText('Rule: 24 months after the evidence expires')).toBeVisible();

  await page.setViewportSize({width: 360, height: 780});
  await page.goto(`${overview}/evidence`);
  await expectNoHorizontalScroll(page);
  await expectNoAxeViolations(page);
  await captureAtAllWidths(page, 'cima-evidence');

  // [115] The app follows the system's dark setting: the tab passes axe in dark too.
  await page.emulateMedia({colorScheme: 'dark'});
  await page.goto(`${overview}/evidence`);
  await expectNoAxeViolations(page);
  await page.emulateMedia({colorScheme: 'light'});
});
