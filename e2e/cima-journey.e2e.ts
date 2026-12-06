import {createHash, randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect, test, type Download, type Locator, type Page} from '@playwright/test';
import {parseCsv} from '../src/lib/csv';
import {readStoredZip} from '../src/lib/zip';
import {freshWorkspaceAdmin, signedInSession} from './fresh-workspace';
import {expectNoAxeViolations} from './helpers';

/**
 * [107] The whole CIMA inspection journey in a new workspace (spec §6): onboard → import apps → link a provider and a
 * contract → assess a risk → upload evidence → independent review → generate the board report → simulate an incident →
 * export the inspection bundle → the approved snapshot is unchanged after edits. Gaps stay visible at every step, and no
 * page claims readiness. The helpers are the per-tab files' own (cima-controls, cima-assets, cima-risks, cima-evidence,
 * cima-incidents), copied as they are. Fictional names and synthetic files only.
 */

const DAY_MS = 86_400_000;
const PACK = 'CIMA cybersecurity: Rule and Statement of Guidance (April 2023)';
const SERVICE = 'Hosting of the client portal';
const EVIDENCE = 'Outsourcing register review';
const FILE_EVIDENCE = 'Restore test log';
const INCIDENT = 'Suspicious sign-ins to the client portal';
/** The trust-claims guard's words (src/lib/services/personal-data.test.ts): no page may claim them. */
const CLAIM = /\b(SOC[- ]?[12]|ISO\/?(IEC )?[\s-]?27001|HIPAA|PCI[- ]?DSS|FedRAMP|Cyber Essentials)\b|\b(certified|certification|accredited|accreditation|audited|compliant|endorsed|endorsement|CIMA[- ]approved)\b/i;
const MANIFEST = 'manifest.csv';
const NOT_USABLE_NOTE = 'not usable when the snapshot was made';
const RULE_651 = 'Rule 6.5.1 · Role of the Governing Body > Management of Outsourcing Risks';
const INDEPENDENT_REVIEWER = 'Independent reviewer Reads everything and approves what others recorded. Cannot record.';

const tabLink = (page: Page, name: string) => page.getByRole('navigation').filter({has: page.getByRole('link', {name: 'Controls', exact: true})}).getByRole('link', {name, exact: true});

/**
 * Every field is matched by its full name: its label and its Required or Optional marker. The date field is a combobox
 * beside its calendar button; the time field is a textbox.
 */
const dateField = (dialog: Locator, name: string) => dialog.getByRole('combobox', {name, exact: true});
const timeField = (dialog: Locator) => dialog.getByRole('textbox', {name: 'At Required', exact: true});

/** Types into an Astryx date or time field, as a person does. */
async function typeInto(page: Page, field: Locator, value: string): Promise<void> {
  await field.click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type(value);
  await page.keyboard.press('Tab');
}

/** Picks an option from an Astryx selector in the dialog, both by their full names. */
async function choose(page: Page, dialog: Locator, name: string, option: string): Promise<void> {
  await dialog.getByRole('combobox', {name, exact: true}).click();
  await page.getByRole('option', {name: option, exact: true}).click();
}

/** The green readiness level and its sentence (src/lib/ui/cima.ts): never shown while a gap is open, and every step leaves gaps open. */
const FULLY_READY = /every applicable control (verified|has reviewed, current evidence)/i;

/** No readiness verdict anywhere on the page: what is missing is said as a gap. */
async function expectNoClaim(page: Page): Promise<void> {
  const main = page.getByRole('main');
  await expect(main).not.toHaveText(CLAIM);
  await expect(main).not.toHaveText(FULLY_READY);
}

/** A downloaded bundle: every file its manifest lists as attached is in the ZIP with that SHA-256. Answers the manifest's rows. */
async function verifiedManifest(download: Download): Promise<string[][]> {
  const entries = readStoredZip(readFileSync((await download.path())!));
  const manifest = entries.find((entry) => entry.name === MANIFEST)!;
  const [, ...rows] = parseCsv(String(manifest.content).replace(/^﻿/, ''));
  const attached = rows.filter(([, , size]) => size !== '');
  expect(attached.map(([name]) => name).sort()).toEqual(entries.map((entry) => entry.name).filter((name) => name !== MANIFEST).sort());
  for (const [name, sha256] of attached) {
    const entry = entries.find((candidate) => candidate.name === name)!;
    expect(createHash('sha256').update(entry.content).digest('hex'), name).toBe(sha256);
  }
  return rows;
}

const incidentRecords = (rows: string[][]) => rows.find(([name]) => /^reports\/09-incidents-.+\.csv$/.test(name))![3];

test('the CIMA inspection journey: onboard, import apps, link a provider and a contract, assess a risk, upload evidence, an independent review, the board report, an incident, the inspection bundle, and the approved snapshot unchanged after edits', async ({browser}) => {
  test.setTimeout(300_000);
  const tag = randomUUID().slice(0, 6);
  const {page} = await signedInSession(browser, await freshWorkspaceAdmin());
  const reviewerName = `Riley Reviewer ${tag}`;
  const reviewerEmail = `riley.${tag}@example.test`;
  const reviewerPassword = `starting-${tag}-password`;
  const portal = `Client Portal ${tag}`;
  const provider = `Stratus Cloud ${tag} Ltd`;

  // Onboard: the independent reviewer gets an account, the legal entity is added and the reviewer given their role.
  await page.goto('/settings?section=users');
  await page.getByRole('button', {name: '+ Add user', exact: true}).click();
  let dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', {name: 'Name Required', exact: true}).fill(reviewerName);
  await dialog.getByRole('textbox', {name: 'Email Required', exact: true}).fill(reviewerEmail);
  await dialog.getByRole('textbox', {name: 'Starting password Required', exact: true}).fill(reviewerPassword);
  await dialog.getByRole('button', {name: 'Add user', exact: true}).click();
  await expect(dialog).toBeHidden();

  const entity = `Harbour Point ${tag} Corporate Services Ltd`;
  await page.goto('/governance/cima');
  await page.getByRole('button', {name: 'Add legal entity', exact: true}).click();
  dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', {name: 'Legal name Required', exact: true}).fill(entity);
  await choose(page, dialog, 'Licence type Required', 'Corporate services');
  await dialog.getByRole('button', {name: 'Add legal entity', exact: true}).click();
  await expect(dialog).toBeHidden();
  await page.getByRole('link', {name: entity, exact: true}).click();
  await expect(page.getByRole('heading', {level: 1, name: entity})).toBeVisible();
  const overview = page.url();
  await expectNoClaim(page);

  await tabLink(page, 'Settings').click();
  await page.getByRole('button', {name: 'Give a role', exact: true}).click();
  dialog = page.getByRole('dialog');
  // A searchable Selector is a button named by its label, its required marker and its value (add-archive.e2e.ts).
  await dialog.getByRole('button', {name: 'Member Required Choose a member', exact: true}).click();
  await page.getByRole('option', {name: reviewerName, exact: true}).click();
  // Each role option's name carries what the role may do.
  await choose(page, dialog, 'Role Required', INDEPENDENT_REVIEWER);
  await dialog.getByRole('button', {name: 'Give role', exact: true}).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('table', {name: 'Roles on this legal entity'})).toContainText('Independent reviewer');

  // T01: the CIMA pack is loaded, its source mapping reviewed and published; nothing is verified yet, and readiness says so.
  await page.goto(`${overview}/controls`);
  await page.getByRole('button', {name: `Load ${PACK}`, exact: true}).click();
  await expect(page.getByText('Not active until reviewed')).toBeVisible();
  await page.getByRole('button', {name: 'Review source mapping', exact: true}).click();
  dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', {name: 'What you checked Required', exact: true}).fill('Checked each clause against the April 2023 documents.');
  await dialog.getByRole('button', {name: 'Mark as reviewed', exact: true}).click();
  await expect(dialog).toBeHidden();
  await page.getByRole('button', {name: 'Publish version 1', exact: true}).click();
  dialog = page.getByRole('dialog');
  await dialog.getByRole('button', {name: 'Publish', exact: true}).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('First version: 118 controls')).toBeVisible();
  await page.goto(overview);
  await expect(page.getByRole('heading', {level: 3, name: '0%'})).toBeVisible();
  await expect(page.getByText(/0 of \d+ applicable controls verified\. \d+ still to decide whether they apply\./)).toBeVisible();
  await expectNoClaim(page);

  // T02: the apps come in from a CSV; the critical one without recovery objectives is a gap.
  await tabLink(page, 'Assets').click();
  await page.getByRole('button', {name: 'Import from CSV', exact: true}).click();
  dialog = page.getByRole('dialog', {name: 'Import assets'});
  const file = [
    'name,kind,criticality,owner_name,owner_email,rto_hours',
    `${portal},saas,critical,Sam Rivera ${tag},sam.${tag}@example.test,`,
    `Staff Directory ${tag},in_house,low,Sam Rivera ${tag},sam.${tag}@example.test,48`,
  ].join('\n');
  await dialog.locator('input[type=file]').setInputFiles({name: 'apps.csv', mimeType: 'text/csv', buffer: Buffer.from(file)});
  await dialog.getByRole('button', {name: 'Check file', exact: true}).click();
  await dialog.getByRole('button', {name: 'Import 2 rows', exact: true}).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('row').filter({hasText: portal})).toContainText('Critical, without RTO and RPO');
  await expect(page.getByRole('heading', {level: 2, name: '2 assets have gaps, of 2'})).toBeVisible();
  await expectNoClaim(page);

  // T03: a provider the portal relies on, and a material arrangement that shows what it lacks.
  await tabLink(page, 'Providers').click();
  await page.getByRole('button', {name: 'Add provider', exact: true}).click();
  dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', {name: 'Legal name Required', exact: true}).fill(provider);
  // A searchable multi-selector's trigger is a button named by its label and its optional marker.
  await dialog.getByRole('button', {name: 'Applications that rely on it Optional', exact: true}).click();
  await page.getByRole('option', {name: portal, exact: true}).click();
  await dialog.getByRole('textbox', {name: 'Legal name Required', exact: true}).click();
  await dialog.getByRole('button', {name: 'Add provider', exact: true}).click();
  await expect(dialog).toBeHidden();
  await page.getByRole('link', {name: provider, exact: true}).click();
  await page.getByRole('button', {name: 'Add arrangement', exact: true}).click();
  dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', {name: 'Service Required', exact: true}).fill(SERVICE);
  await choose(page, dialog, 'Materiality Optional', 'Material');
  await dialog.getByRole('textbox', {name: 'Why Optional', exact: true}).fill('Holds client data');
  await dialog.getByRole('button', {name: 'Add arrangement', exact: true}).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('No contract, Due diligence not complete')).toBeVisible();

  // T04: the contract with that provider, covering the arrangement: its notice deadline comes first.
  await tabLink(page, 'Contracts').click();
  await page.getByRole('button', {name: 'Add agreement', exact: true}).click();
  dialog = page.getByRole('dialog');
  await dialog.getByRole('button', {name: 'Provider Required Select…', exact: true}).click();
  await page.getByRole('option', {name: provider, exact: true}).click();
  await dialog.getByRole('textbox', {name: 'Title Required', exact: true}).fill('Stratus master services agreement');
  // Without a search box, a multi-selector's trigger is a combobox.
  await dialog.getByRole('combobox', {name: 'Arrangements it covers Optional', exact: true}).click();
  await page.getByRole('option', {name: SERVICE, exact: true}).click();
  await dialog.getByRole('textbox', {name: 'Title Required', exact: true}).click();
  await typeInto(page, dateField(dialog, 'Ends or renews Optional'), '2027-12-31');
  await dialog.getByRole('spinbutton', {name: 'Notice period (days) Optional', exact: true}).fill('60');
  await page.keyboard.press('Tab');
  await dialog.getByRole('button', {name: 'Add agreement', exact: true}).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('heading', {level: 2, name: 'Next notice deadline: 1 Nov 2027, Stratus master services agreement'})).toBeVisible();
  // Back on the providers, the agreement is the arrangement's contract: "No contract" clears; due diligence is still a gap.
  await tabLink(page, 'Providers').click();
  const arrangementRow = page.getByRole('table', {name: 'Outsourcing arrangements'}).getByRole('row').filter({hasText: SERVICE});
  await expect(arrangementRow).toContainText('Due diligence not complete');
  await expect(arrangementRow).not.toContainText('No contract');
  await expectNoClaim(page);

  // T05: a risk scored 4 × 5; with no approved tolerance, that stays a gap.
  await tabLink(page, 'Risks').click();
  await page.getByRole('button', {name: 'Add risk', exact: true}).click();
  dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', {name: 'Risk Required', exact: true}).fill('Single cloud region for client records');
  await choose(page, dialog, 'Inherent likelihood Optional', '4');
  await choose(page, dialog, 'Inherent impact Optional', '5');
  await choose(page, dialog, 'Residual likelihood Optional', '4');
  await choose(page, dialog, 'Residual impact Optional', '4');
  await choose(page, dialog, 'Treatment Optional', 'Mitigate');
  await dialog.getByRole('button', {name: 'Add risk', exact: true}).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('cell', {name: '4 × 5 = 20'})).toBeVisible();
  await expect(page.getByText('No approved risk tolerance', {exact: true})).toBeVisible();
  await expectNoClaim(page);

  // T10: evidence for Rule 6.5.1 as a link, and a synthetic file that waits for its malware scan (no scanner here).
  const nextYear = new Date(Date.now() + 365 * DAY_MS).toISOString().slice(0, 10);
  await page.goto(`${overview}/evidence`);
  await page.getByRole('button', {name: 'Add evidence', exact: true}).click();
  dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', {name: 'Title Required', exact: true}).fill(EVIDENCE);
  await dialog.getByRole('button', {name: 'Controls it is evidence for', exact: true}).click();
  await page.getByRole('combobox', {name: 'Search options', exact: true}).fill('6.5.1');
  await page.getByRole('option', {name: RULE_651, exact: true}).click();
  await dialog.getByRole('textbox', {name: 'Title Required', exact: true}).click();
  await dialog.getByRole('textbox', {name: 'Link Required', exact: true}).fill('https://docs.example.test/outsourcing-review-2026');
  await typeInto(page, dateField(dialog, 'Expires on Required'), nextYear);
  await dialog.getByRole('button', {name: 'Add evidence', exact: true}).click();
  await expect(dialog).toBeHidden();
  await page.getByRole('button', {name: 'Add evidence', exact: true}).click();
  dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', {name: 'Title Required', exact: true}).fill(FILE_EVIDENCE);
  await dialog.getByRole('button', {name: 'Controls it is evidence for', exact: true}).click();
  await page.getByRole('combobox', {name: 'Search options', exact: true}).fill('6.5.1');
  await page.getByRole('option', {name: RULE_651, exact: true}).click();
  await dialog.getByRole('textbox', {name: 'Title Required', exact: true}).click();
  await dialog.getByRole('radio', {name: 'A file', exact: true}).click();
  await dialog.locator('input[type=file]').setInputFiles({name: 'restore-test.txt', mimeType: 'text/plain', buffer: Buffer.from('Synthetic demo file: restore of the client portal took 5 hours (fictional)\n')});
  await typeInto(page, dateField(dialog, 'Expires on Required'), nextYear);
  await dialog.getByRole('button', {name: 'Add evidence', exact: true}).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('row').filter({hasText: FILE_EVIDENCE}).getByText('Waiting for malware scan')).toBeVisible();
  await expect(page.getByRole('row').filter({hasText: EVIDENCE}).getByText('Awaiting review')).toBeVisible();
  await expectNoClaim(page);

  // T06, T10: the independent reviewer signs in, cannot record, and reviews the evidence someone else added.
  const reviewer = await (await browser.newContext({storageState: {cookies: [], origins: []}})).newPage();
  await reviewer.goto('/sign-in');
  await reviewer.getByRole('textbox', {name: 'Email Required', exact: true}).fill(reviewerEmail);
  await reviewer.getByRole('textbox', {name: 'Password Required', exact: true}).fill(reviewerPassword);
  await reviewer.getByRole('button', {name: 'Sign in', exact: true}).click();
  await expect(reviewer).not.toHaveURL(/\/sign-in/);
  await reviewer.goto(`${overview}/evidence`);
  // An absence is checked by any button whose name holds the words, which is stricter than the full name.
  await expect(reviewer.getByRole('button', {name: 'Add evidence'})).toHaveCount(0);
  await reviewer.getByRole('link', {name: EVIDENCE, exact: true}).click();
  const drawer = reviewer.getByRole('dialog', {name: EVIDENCE});
  await drawer.getByRole('button', {name: 'Review version 1', exact: true}).click();
  await reviewer.getByRole('dialog', {name: 'Review version 1'}).getByRole('button', {name: 'Mark as reviewed', exact: true}).click();
  await expect(drawer.getByText(new RegExp(`^${reviewerName}, `))).toBeVisible();
  await reviewer.keyboard.press('Escape');

  // T12: the board report. The Admin previews the board pack (a draft) and generates a snapshot; the reviewer approves it.
  await tabLink(page, 'Reports').click();
  await page.getByRole('table', {name: 'Inspection reports'}).getByRole('link', {name: 'Board oversight pack', exact: true}).click();
  const preview = page.getByRole('dialog', {name: 'Board oversight pack'});
  await expect(preview.getByText('Draft: not approved')).toBeVisible();
  await expect(preview.getByText('Product-generated inspection aid, not an official CIMA form')).toBeVisible();
  await expectNoClaim(page);
  await preview.getByRole('button', {name: 'Close', exact: true}).click();
  await page.getByRole('button', {name: 'Generate snapshot', exact: true}).click();
  const snapshots = page.getByRole('table', {name: 'Report snapshots'});
  await expect(snapshots.getByRole('row').nth(1)).toContainText('Draft');
  await expect(snapshots.getByRole('button', {name: 'Approve'})).toHaveCount(0);
  await reviewer.goto(`${overview}/reports`);
  await reviewer.getByRole('table', {name: 'Report snapshots'}).getByRole('button', {name: 'Approve', exact: true}).click();
  await expect(reviewer.getByRole('table', {name: 'Report snapshots'}).getByRole('row').nth(1)).toContainText(`${reviewerName}, `);
  await reviewer.context().close();
  await page.reload();
  await expect(snapshots.getByRole('row').nth(1)).toContainText('Approved');

  // The approved snapshot's bundle: every file it holds verifies against the manifest, and the file still waiting for
  // its scan is named, not attached.
  const [first] = await Promise.all([page.waitForEvent('download'), snapshots.getByRole('button', {name: 'ZIP', exact: true}).click()]);
  expect(first.suggestedFilename()).toMatch(/^inspection-bundle-\d{4}-\d{2}-\d{2}-approved\.zip$/);
  const approved = await verifiedManifest(first);
  expect(approved.find(([name]) => name.endsWith('restore-test.txt'))?.[5]).toBe(NOT_USABLE_NOTE);
  expect(incidentRecords(approved)).toBe('0');

  // T09: an incident after the snapshot, potentially material: notify now.
  await tabLink(page, 'Incidents').click();
  await page.getByRole('button', {name: 'Record an incident', exact: true}).click();
  dialog = page.getByRole('dialog');
  const yesterday = new Date(Date.now() - DAY_MS).toISOString().slice(0, 10);
  await dialog.getByRole('textbox', {name: 'Title Required', exact: true}).fill(INCIDENT);
  await typeInto(page, dateField(dialog, 'Discovered on Required'), yesterday);
  await typeInto(page, timeField(dialog), '09:00');
  await choose(page, dialog, 'Severity Required', 'High');
  await choose(page, dialog, 'Materiality Required', 'Potentially material');
  await dialog.getByRole('button', {name: 'Record incident', exact: true}).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText(`Notify now: ${INCIDENT}`)).toBeVisible();
  await expectNoClaim(page);

  // Export the inspection bundle again: the approved snapshot is exactly as it was; the current state has the incident.
  await tabLink(page, 'Reports').click();
  const [again] = await Promise.all([page.waitForEvent('download'), snapshots.getByRole('button', {name: 'ZIP', exact: true}).click()]);
  expect(await verifiedManifest(again)).toEqual(approved);
  const [current] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', {name: 'Export ZIP', exact: true}).click()]);
  expect(incidentRecords(await verifiedManifest(current))).toBe('1');

  // The Overview at the end: the incident and the gaps come first, and nothing claims readiness.
  await page.goto(overview);
  await expect(page.getByText(/still to decide whether they apply/)).toBeVisible();
  await expectNoClaim(page);
  await expectNoAxeViolations(page);
});
