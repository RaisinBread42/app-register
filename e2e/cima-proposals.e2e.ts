import {randomUUID} from 'node:crypto';
import {expect, test, type Page} from '@playwright/test';
import {captureAtAllWidths, expectNoAxeViolations, expectNoHorizontalScroll} from './helpers';

/**
 * [105] Governance › CIMA › Controls: load the October 2026 proposal, review its source mapping, open a candidate
 * workflow under the draft watermark; it is never published and the Overview's readiness does not move. Fictional names only.
 */

const PROPOSAL = 'Proposal, not in force: Cybersecurity and Incident Reporting (October 2026 consultation)';
const WATERMARK = 'Draft: proposal, not in force';

/** Adds a corporate services entity through the dialog, as an Admin does, and opens its Overview. */
async function addEntity(page: Page): Promise<string> {
  const name = `Island Corporate Services ${randomUUID().slice(0, 6)} Ltd`;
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
  return page.url();
}

test('an Admin loads the October 2026 proposal and reviews it under a draft watermark; it is never published and readiness does not move', async ({page}) => {
  // Several screens with axe on each, in light and dark, run past the default 30 s on CI.
  test.setTimeout(120_000);
  const overview = await addEntity(page);
  await expect(page.getByRole('heading', {level: 3, name: 'N/A'})).toBeVisible();

  await page.goto(`${overview}/controls`);
  await expect(page.getByRole('heading', {level: 2, name: PROPOSAL})).toBeVisible();
  await expect(page.getByText(WATERMARK)).toBeVisible();
  // The VASP profile is for VASPs only: a corporate services entity is not offered it.
  await expect(page.getByRole('heading', {name: /VASP profile/})).toHaveCount(0);
  await page.getByRole('button', {name: `Load ${PROPOSAL}`}).click();
  await expect(page.getByText('Version 1 · Source mapping not reviewed · 7 proposed controls')).toBeVisible();
  await expectNoAxeViolations(page);

  await page.getByRole('button', {name: 'Review source mapping'}).click();
  const review = page.getByRole('dialog');
  await review.getByRole('textbox', {name: 'What you checked'}).fill('Checked each candidate against the consultation record.');
  await review.getByRole('button', {name: 'Mark as reviewed'}).click();
  await expect(review).toBeHidden();
  await expect(page.getByText('Version 1 · Reviewed, not published · 7 proposed controls')).toBeVisible();
  // A proposal is never published.
  await expect(page.getByRole('button', {name: /^Publish/})).toHaveCount(0);

  // A candidate workflow: no clause, no cadence, no date until the final text and its commencement are verified.
  await page.getByRole('link', {name: 'Proposal · Change notification'}).click();
  const drawer = page.getByRole('dialog', {name: /Change notification/});
  await expect(drawer.getByText(WATERMARK)).toBeVisible();
  await expect(drawer.getByText('No clause is mapped: the final text and its commencement are not verified.')).toBeVisible();
  await expect(drawer.getByText('Not mapped until the final text and its commencement are verified', {exact: true})).toBeVisible();
  await expectNoAxeViolations(page);
  await page.keyboard.press('Escape');

  // Nothing in the proposal counts: readiness is still N/A with no in-force pack.
  await page.goto(overview);
  await expect(page.getByRole('heading', {level: 3, name: 'N/A'})).toBeVisible();

  await page.setViewportSize({width: 360, height: 780});
  await page.goto(`${overview}/controls`);
  await expectNoHorizontalScroll(page);
  await expectNoAxeViolations(page);
  await captureAtAllWidths(page, 'cima-proposals');

  // [115] The app follows the system's dark setting: the screen passes axe in dark too.
  await page.emulateMedia({colorScheme: 'dark'});
  await page.goto(`${overview}/controls`);
  await expectNoAxeViolations(page);
  await page.emulateMedia({colorScheme: 'light'});
});
