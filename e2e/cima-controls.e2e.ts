import {randomUUID} from 'node:crypto';
import {expect, test, type Page} from '@playwright/test';
import {captureAtAllWidths, expectNoAxeViolations, expectNoHorizontalScroll} from './helpers';

/** [94] Governance › CIMA › Controls: load the CIMA pack, review its source mapping, publish it, find a control and drill down to its clause and evidence; the Overview shows readiness. Fictional names only. */

const PACK = 'CIMA cybersecurity: Rule and Statement of Guidance (April 2023)';

/** Adds a corporate services entity through the dialog, as an Admin does, and opens its Controls tab. */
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

test('an Admin loads the CIMA pack, reviews its source mapping and publishes it; a control drills down to its clause and evidence, and the Overview shows readiness', async ({page}) => {
  const overview = await addEntity(page);
  // Nothing is applied because the entity is in Cayman: readiness is N/A until a pack is published.
  await expect(page.getByRole('heading', {level: 2, name: 'Regulatory readiness'})).toBeVisible();
  await expect(page.getByRole('heading', {level: 3, name: 'N/A'})).toBeVisible();

  await page.goto(`${overview}/controls`);
  await expect(page.getByRole('heading', {level: 2, name: 'No control pack yet'})).toBeVisible();
  await page.getByRole('button', {name: `Load ${PACK}`}).click();
  await expect(page.getByText('Not active until reviewed')).toBeVisible();
  await expectNoAxeViolations(page);

  await page.getByRole('button', {name: 'Review source mapping'}).click();
  const review = page.getByRole('dialog');
  await review.getByRole('textbox', {name: 'What you checked'}).fill('Checked each clause against the April 2023 documents.');
  await review.getByRole('button', {name: 'Mark as reviewed'}).click();
  await expect(review).toBeHidden();
  await page.getByRole('button', {name: 'Publish version 1'}).click();
  const publish = page.getByRole('dialog');
  await publish.getByRole('button', {name: 'Publish'}).click();
  await expect(publish).toBeHidden();
  await expect(page.getByText('First version: 118 controls')).toBeVisible();

  // Search and filter, then open one control: its exact clause, its source and the evidence it asks for.
  await page.getByRole('searchbox', {name: 'Search controls'}).fill('outsource IT functions');
  const row = page.getByRole('link', {name: /Rule 6\.5\.1/});
  await expect(row).toBeVisible();
  await expect(page.getByRole('row').filter({has: row}).getByText('Missing evidence')).toBeVisible();
  await row.click();
  const drawer = page.getByRole('dialog', {name: /Rule 6\.5\.1/});
  await expect(drawer.getByRole('heading', {name: 'Source clause'})).toBeVisible();
  await expect(drawer.getByText('No evidence recorded yet. Until there is, this control is a gap.')).toBeVisible();
  await expect(drawer.getByRole('link', {name: /Rule – Cybersecurity for Regulated Entities, April 2023/})).toBeVisible();
  await expectNoAxeViolations(page);

  // Marked not applicable, it waits for someone else to approve its rationale.
  await drawer.getByRole('button', {name: 'Change applicability or owner'}).click();
  const change = page.getByRole('dialog', {name: 'Change applicability or owner'});
  await change.getByRole('combobox', {name: 'Does this control apply?'}).click();
  await page.getByRole('option', {name: 'Does not apply'}).click();
  await change.getByRole('textbox', {name: 'Rationale'}).fill('Nothing is outsourced: every system is run in house.');
  await change.getByRole('button', {name: 'Save'}).click();
  await expect(change).toBeHidden();
  await expect(drawer.getByText('Not yet: someone else must approve it')).toBeVisible();
  // The person who decided never sees the approve action on their own rationale.
  await expect(drawer.getByRole('button', {name: 'Approve rationale'})).toHaveCount(0);
  await page.keyboard.press('Escape');

  await page.goto(overview);
  await expect(page.getByRole('heading', {level: 3, name: '0%'})).toBeVisible();
  await expect(page.getByText(/0 of \d+ applicable controls verified\. \d+ still to decide whether they apply\./)).toBeVisible();

  for (const [path, shot] of [
    [`${overview}/controls`, 'cima-controls'],
    [overview, 'cima-entity-overview-readiness'],
  ]) {
    await page.setViewportSize({width: 360, height: 780});
    await page.goto(path);
    await expectNoHorizontalScroll(page);
    await expectNoAxeViolations(page);
    await captureAtAllWidths(page, shot);
  }

  // [115] The app follows the system's dark setting: both screens pass axe in dark too.
  await page.emulateMedia({colorScheme: 'dark'});
  for (const path of [`${overview}/controls`, overview]) {
    await page.goto(path);
    await expectNoAxeViolations(page);
  }
  await page.emulateMedia({colorScheme: 'light'});
});
