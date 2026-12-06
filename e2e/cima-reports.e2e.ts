import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect, test} from '@playwright/test';
import {E2E} from './e2e-config';
import {captureAtAllWidths, expectNoAxeViolations, expectNoHorizontalScroll} from './helpers';

/**
 * [106] Governance › CIMA › Reports: an Admin opens the nine inspection reports of a new entity, previews one (its cover
 * says Draft and that it is a product-generated inspection aid), downloads it as CSV, generates a snapshot (a draft that
 * someone else must approve) and exports the redacted bundle. Fictional names only.
 */

const REPORTS = [
  'Outsourcing and critical provider register',
  'Asset inventory',
  'Risk register',
  'Contract obligations and renewal schedule',
  'Control assessment and gaps',
  'Board oversight pack',
  'Audit findings and remediation',
  'Continuity and testing',
  'Incident chronology and notification history',
];

test('the Reports tab lists the nine reports; a preview says Draft, a CSV downloads, and a generated snapshot waits for someone else to approve it', async ({page}) => {
  test.setTimeout(120_000);
  const entity = `Harbour Trust ${randomUUID().slice(0, 6)} Ltd`;
  await page.goto('/governance/cima');
  await page.getByRole('button', {name: 'Add legal entity'}).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', {name: 'Legal name'}).fill(entity);
  await dialog.getByRole('combobox', {name: 'Licence type'}).click();
  await page.getByRole('option', {name: 'Corporate services'}).click();
  await dialog.getByRole('button', {name: 'Add legal entity'}).click();
  await expect(dialog).toBeHidden();
  await page.getByRole('link', {name: entity}).click();

  // AC1: the nine reports of the current state come first; no snapshot yet.
  await page.getByRole('link', {name: 'Reports', exact: true}).click();
  await expect(page).toHaveURL(/\/reports$/);
  const reports = page.getByRole('table', {name: 'Inspection reports'});
  for (const title of REPORTS) {
    await expect(reports.getByRole('link', {name: title, exact: true})).toBeVisible();
  }
  await expect(page.getByText('Product-generated inspection aid, not an official CIMA form', {exact: false}).first()).toBeVisible();
  await expect(page.getByRole('heading', {name: 'No snapshots yet', exact: true})).toBeVisible();
  await expectNoAxeViolations(page);

  // AC4: a report is previewed beside the tab, its cover first; the current state is a draft (AC2).
  await reports.getByRole('link', {name: 'Risk register', exact: true}).click();
  const preview = page.getByRole('dialog', {name: 'Risk register'});
  await expect(preview).toBeVisible();
  await expect(preview.getByText('Draft: not approved')).toBeVisible();
  await expect(preview.getByText('Product-generated inspection aid, not an official CIMA form')).toBeVisible();
  await expect(preview.getByRole('heading', {name: 'Unresolved gaps'})).toBeVisible();
  await expect(preview.getByRole('heading', {name: 'Exclusions'})).toBeVisible();
  await expectNoAxeViolations(page);

  // The CSV downloads through a single-use link: its header starts with the record id and ends with the evidence.
  const [csv] = await Promise.all([page.waitForEvent('download'), preview.getByRole('button', {name: 'Download CSV'}).click()]);
  expect(csv.suggestedFilename()).toBe('03-risks-current.csv');
  const csvPath = `${E2E.artifactsDir}/cima-risks.csv`;
  await csv.saveAs(csvPath);
  const [header] = readFileSync(csvPath, 'utf8').replace(/^﻿/, '').trim().split('\r\n');
  expect(header.startsWith('Record id,')).toBe(true);
  expect(header.endsWith('Gaps,Evidence,Evidence detail')).toBe(true);
  await preview.getByRole('button', {name: 'Close'}).click();
  await expect(preview).toBeHidden();
  await expect(page).toHaveURL(/\/reports$/);

  // T12: a generated snapshot is a draft, and who generated it cannot approve it.
  await page.getByRole('button', {name: 'Generate snapshot'}).click();
  const snapshots = page.getByRole('table', {name: 'Report snapshots'});
  await expect(snapshots.getByRole('row').nth(1)).toContainText('Draft');
  await expect(snapshots.getByText('You generated it: someone else approves it.')).toBeVisible();
  await expect(snapshots.getByRole('button', {name: 'Approve'})).toHaveCount(0);

  // T12: the redacted bundle downloads, named for the snapshot's day.
  const [zip] = await Promise.all([page.waitForEvent('download'), snapshots.getByRole('button', {name: 'Redacted ZIP'}).click()]);
  expect(zip.suggestedFilename()).toMatch(/^inspection-bundle-\d{4}-\d{2}-\d{2}-draft-redacted\.zip$/);

  await page.setViewportSize({width: 360, height: 780});
  await page.reload();
  await expectNoHorizontalScroll(page);
  await expectNoAxeViolations(page);
  await captureAtAllWidths(page, 'cima-reports');

  // [115] Dark: the tab and a snapshot's preview pass axe.
  await page.emulateMedia({colorScheme: 'dark'});
  await page.reload();
  await expectNoAxeViolations(page);
  await snapshots.getByRole('link', {name: 'Preview'}).click();
  const snapshotPreview = page.getByRole('dialog', {name: 'Outsourcing and critical provider register'});
  await expect(snapshotPreview).toBeVisible();
  await expectNoAxeViolations(page);
  await page.keyboard.press('Escape');
  await expect(snapshotPreview).toBeHidden();
  await page.emulateMedia({colorScheme: 'light'});
});
