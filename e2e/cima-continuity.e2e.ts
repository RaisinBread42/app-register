import {randomUUID} from 'node:crypto';
import {expect, test} from '@playwright/test';
import {captureAtAllWidths, expectNoAxeViolations, expectNoHorizontalScroll} from './helpers';

/**
 * [104] Governance › CIMA › Continuity: terminating an outsourcing arrangement prompts returning or destroying the data
 * and carrying out the exit plan; an Admin adds a continuity plan, sees what it lacks as gaps, and marks an exit step done.
 * Fictional names only.
 */

const PLAN = 'Client services continuity plan';

test('terminating an arrangement prompts its exit tasks; a new plan shows its gaps first, and an exit step is marked done', async ({page}) => {
  const entity = `Harbour Trust ${randomUUID().slice(0, 6)} Ltd`;
  await page.goto('/governance/cima');
  await page.getByRole('button', {name: 'Add legal entity'}).click();
  let dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', {name: 'Legal name'}).fill(entity);
  await dialog.getByRole('combobox', {name: 'Licence type'}).click();
  await page.getByRole('option', {name: 'Corporate services'}).click();
  await dialog.getByRole('button', {name: 'Add legal entity'}).click();
  await expect(dialog).toBeHidden();
  await page.getByRole('link', {name: entity}).click();

  // Nothing recorded yet: the tab says what goes there.
  await page.getByRole('link', {name: 'Continuity', exact: true}).click();
  await expect(page).toHaveURL(/\/continuity$/);
  await expect(page.getByRole('heading', {name: 'No continuity plans yet', exact: true})).toBeVisible();
  await expectNoAxeViolations(page);

  // A provider with an arrangement, terminated on the Providers tab.
  await page.getByRole('link', {name: 'Providers', exact: true}).click();
  await page.getByRole('button', {name: 'Add provider'}).click();
  dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', {name: 'Legal name'}).fill('Northwind Cloud Ltd');
  await dialog.getByRole('button', {name: 'Add provider'}).click();
  await expect(dialog).toBeHidden();
  await page.getByRole('link', {name: 'Northwind Cloud Ltd'}).first().click();
  await page.getByRole('button', {name: 'Add arrangement'}).click();
  dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', {name: 'Service'}).fill('Hosting of the client portal');
  await dialog.getByRole('button', {name: 'Add arrangement'}).click();
  await expect(dialog).toBeHidden();
  await page.getByRole('button', {name: 'Terminate Hosting of the client portal'}).click();
  await page.getByRole('dialog').getByRole('button', {name: 'Terminate'}).click();
  await expect(page.getByRole('dialog')).toBeHidden();

  // T08: the Continuity tab now lists returning or destroying the data and the exit plan, both open.
  await page.getByRole('link', {name: 'Continuity', exact: true}).click();
  await expect(page.getByRole('heading', {level: 2, name: '2 open exit tasks'})).toBeVisible();
  await expect(page.getByRole('cell', {name: /Return or destroy the entity’s data/})).toBeVisible();
  await expect(page.getByRole('cell', {name: /Carry out the exit plan/})).toBeVisible();

  // A plan with only a title: everything it lacks is a gap, never a pass.
  await page.getByRole('button', {name: 'Add a plan'}).click();
  dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', {name: 'Plan'}).fill(PLAN);
  await expectNoAxeViolations(page);
  await dialog.getByRole('button', {name: 'Add plan'}).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('heading', {level: 2, name: '1 plan has gaps · 2 open exit tasks'})).toBeVisible();
  await page.getByRole('link', {name: PLAN}).click();
  const drawer = page.getByRole('dialog', {name: PLAN});
  await expect(drawer.getByText('No plan document').first()).toBeVisible();
  await expect(drawer.getByText('No critical apps linked').first()).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();

  // Marking the exit step done: a signed-in person, today.
  await page.getByRole('row', {name: /Carry out the exit plan/}).getByRole('button', {name: 'Mark done'}).click();
  dialog = page.getByRole('dialog');
  await dialog.getByRole('button', {name: 'Mark done'}).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('heading', {level: 2, name: '1 plan has gaps · 1 open exit task'})).toBeVisible();
  await expect(page.getByRole('row', {name: /Carry out the exit plan/})).toContainText('Done');

  await page.setViewportSize({width: 360, height: 780});
  await page.reload();
  await expectNoHorizontalScroll(page);
  await expectNoAxeViolations(page);
  await captureAtAllWidths(page, 'cima-continuity');

  // The plan drawer at phone width: it fits and passes axe.
  await page.getByRole('link', {name: PLAN}).click();
  await expect(drawer).toBeVisible();
  await expectNoHorizontalScroll(page);
  await expectNoAxeViolations(page);
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();

  // [115] The app follows the system's dark setting: the tab and the plan drawer pass axe in dark too.
  await page.emulateMedia({colorScheme: 'dark'});
  await page.reload();
  await expectNoAxeViolations(page);
  await page.getByRole('link', {name: PLAN}).click();
  await expect(drawer).toBeVisible();
  await expectNoAxeViolations(page);
  await page.keyboard.press('Escape');
  await page.emulateMedia({colorScheme: 'light'});
});
