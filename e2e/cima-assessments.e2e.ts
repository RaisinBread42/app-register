import {randomUUID} from 'node:crypto';
import {expect, test, type Page} from '@playwright/test';
import {captureAtAllWidths, expectNoAxeViolations, expectNoHorizontalScroll} from './helpers';

/**
 * [101] Governance › CIMA › Assessment & board: an Admin approves the annual assessment schedule, starts the assessment,
 * attests a control, records a board decision with an action already past due, and the Overview leads with what needs
 * attention. Fictional names only.
 */

const PACK = 'CIMA cybersecurity: Rule and Statement of Guidance (April 2023)';

/** A date this many days from today, as the date fields take it. A few days either side keeps it clear of the entity's time zone. */
const isoFromToday = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

/** An ISO date as the register writes it, "31 Mar 2030". */
const shown = (iso: string) => new Intl.DateTimeFormat('en-GB', {day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC'}).format(new Date(`${iso}T00:00:00Z`));

/** Types an ISO date into a date field, as cima-contracts.e2e.ts does. */
async function typeDate(page: Page, field: ReturnType<Page['getByRole']>, iso: string) {
  await field.click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type(iso);
  await page.keyboard.press('Tab');
}

/** Adds a corporate services entity and publishes the CIMA pack for it, as cima-controls.e2e.ts does; returns its Overview. */
async function entityWithPack(page: Page): Promise<string> {
  const name = `Island Corporate Services ${randomUUID().slice(0, 6)} Ltd`;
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
  const overview = page.url();

  await page.goto(`${overview}/controls`);
  await page.getByRole('button', {name: `Load ${PACK}`}).click();
  await page.getByRole('button', {name: 'Review source mapping'}).click();
  dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', {name: 'What you checked'}).fill('Checked each clause against the April 2023 documents.');
  await dialog.getByRole('button', {name: 'Mark as reviewed'}).click();
  await expect(dialog).toBeHidden();
  await page.getByRole('button', {name: 'Publish version 1'}).click();
  dialog = page.getByRole('dialog');
  await dialog.getByRole('button', {name: 'Publish'}).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('First version: 118 controls')).toBeVisible();
  return overview;
}

test('an Admin approves the schedule, starts the annual assessment and attests a control; a board action past due leads the Overview until it is completed, and only someone else may verify it', async ({page}) => {
  // The whole journey (load and publish the pack, schedule, attest, board action, axe on each screen) runs past the default 30 s on CI.
  test.setTimeout(120_000);
  const overview = await entityWithPack(page);

  // With a pack active and no schedule, the Overview says so, and the one primary step opens the schedule.
  await page.goto(overview);
  await expect(page.getByText('Not set: No annual assessment schedule')).toBeVisible();
  await expect(page.getByRole('heading', {level: 2, name: 'Application health'})).toBeVisible();

  await page.getByRole('link', {name: 'Assessment & board', exact: true}).click();
  await expect(page).toHaveURL(/\/assessment$/);
  await expect(page.getByRole('heading', {name: 'No assessment yet', exact: true})).toBeVisible();
  await expectNoAxeViolations(page);

  // Saving the schedule approves it in the Admin's name; each later assessment is due on its anniversary. Due in 20
  // days, it is due soon, so it can be started now.
  const due = isoFromToday(20);
  await page.getByRole('button', {name: 'Set schedule'}).click();
  let dialog = page.getByRole('dialog');
  await typeDate(page, dialog.getByRole('combobox', {name: /^First assessment due/}), due);
  await expectNoAxeViolations(page);
  await dialog.getByRole('button', {name: 'Approve schedule'}).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText(`The next annual assessment is due on ${shown(due)}`)).toBeVisible();

  await page.getByRole('button', {name: `Start the assessment due ${shown(due)}`}).click();
  await expect(page.getByRole('heading', {level: 2, name: `Assessment due ${shown(due)}`})).toBeVisible();
  // Not every applicable control is attested, so it cannot be submitted yet.
  await expect(page.getByText('Applicable controls not attested')).toBeVisible();
  await expect(page.getByRole('button', {name: 'Submit for approval'})).toHaveCount(0);

  // An uploaded file alone does not satisfy a control: with no reviewed evidence, Satisfied is not offered.
  await page.getByRole('button', {name: 'Attest CIMA-R1-6.5.1'}).click();
  dialog = page.getByRole('dialog', {name: 'Attest control'});
  await expect(dialog.getByText('an uploaded file alone does not satisfy a control')).toBeVisible();
  await dialog.getByRole('combobox', {name: /^Result/}).click();
  await expect(page.getByRole('option', {name: 'Satisfied', exact: true})).toHaveCount(0);
  await page.getByRole('option', {name: 'Not satisfied', exact: true}).click();
  await dialog.getByRole('textbox', {name: 'Note'}).fill('No provider register entry for the backup site yet.');
  await dialog.getByRole('button', {name: 'Attest'}).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', {name: 'Change CIMA-R1-6.5.1'})).toBeVisible();

  // A board decision ten days ago, and its action due three days ago: past due.
  await page.getByRole('button', {name: 'Record a decision'}).click();
  dialog = page.getByRole('dialog', {name: 'Record a decision'});
  await typeDate(page, dialog.getByRole('combobox', {name: /^Decided on/}), isoFromToday(-10));
  await dialog.getByRole('textbox', {name: 'Decision'}).fill('Fund a second backup site');
  await dialog.getByRole('button', {name: 'Record decision'}).click();
  await expect(dialog).toBeHidden();
  await page.getByRole('button', {name: 'Add action to Fund a second backup site'}).click();
  dialog = page.getByRole('dialog', {name: 'Add an action'});
  await dialog.getByRole('textbox', {name: 'Action'}).fill('Price two backup sites');
  await typeDate(page, dialog.getByRole('combobox', {name: /^Due on/}), isoFromToday(-3));
  await dialog.getByRole('button', {name: 'Add action'}).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('heading', {level: 2, name: '1 open board action, 1 past due'})).toBeVisible();
  await expectNoAxeViolations(page);

  // The Overview leads with the overdue action; its one primary step opens the board actions.
  await page.goto(overview);
  await expect(page.getByText('Overdue: Board action overdue: Price two backup sites')).toBeVisible();
  await expect(page.getByText(`${shown(due)} · Annual cybersecurity assessment`)).toBeVisible();
  await expect(page.getByRole('heading', {level: 2, name: 'Latest approved assessment'})).toBeVisible();
  await expect(page.getByText('None approved yet.')).toBeVisible();
  await page.getByRole('link', {name: 'Review board actions: Board action overdue: Price two backup sites'}).click();
  await expect(page).toHaveURL(/\/assessment$/);

  // Completed, it stays open until someone else verifies it: whoever completed it is not offered Verify.
  await page.getByRole('button', {name: 'Complete Price two backup sites'}).click();
  dialog = page.getByRole('dialog', {name: 'Complete action'});
  await dialog.getByRole('textbox', {name: 'Note'}).fill('Two quotes received.');
  await dialog.getByRole('button', {name: 'Mark completed'}).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('Completed, to verify')).toBeVisible();
  await expect(page.getByRole('button', {name: 'Verify Price two backup sites'})).toHaveCount(0);

  await page.setViewportSize({width: 360, height: 780});
  for (const [path, shot] of [
    [`${overview}/assessment`, 'cima-assessment'],
    [overview, 'cima-entity-overview-attention'],
  ]) {
    await page.goto(path);
    await expectNoHorizontalScroll(page);
    await expectNoAxeViolations(page);
    await captureAtAllWidths(page, shot);
  }

  // [115] The app follows the system's dark setting: both screens pass axe in dark too.
  await page.emulateMedia({colorScheme: 'dark'});
  for (const path of [`${overview}/assessment`, overview]) {
    await page.goto(path);
    await expectNoAxeViolations(page);
  }
  await page.emulateMedia({colorScheme: 'light'});
});
