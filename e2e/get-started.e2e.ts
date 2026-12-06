import {randomUUID} from 'node:crypto';
import {expect, test} from '@playwright/test';
import postgres from 'postgres';
import {E2E} from './e2e-config';
import {freshWorkspaceAdmin, signedInPage, signedInSession} from './fresh-workspace';
import {captureAtAllWidths, expectNoAxeViolations} from './helpers';

/**
 * [84] Connect sources and bulk review on a fresh workspace: the checklist leads to "Where are your apps?", a GitHub
 * token with an organisation shows its card as connected, and a find that cannot reach GitHub says which source it
 * could not read, never "nothing found". The outside network is blocked here; fictional names and tokens only.
 */

test('an Admin connects a GitHub organisation, finds applications, and a source that cannot be read says so; the review is empty', async ({browser}) => {
  test.setTimeout(120_000);
  const page = await signedInPage(browser, await freshWorkspaceAdmin());

  await page.goto('/');
  await page.getByRole('link', {name: /Add your applications/}).click();
  await expect(page.getByRole('heading', {name: 'Where are your apps?'})).toBeVisible();
  for (const source of ['GitHub organisation', 'Azure DevOps', 'Azure subscriptions', 'Microsoft Entra ID', 'Spreadsheet (CSV)', 'Ask your AI assistant']) {
    await expect(page.getByRole('heading', {name: source})).toBeVisible();
  }
  await expect(page.getByRole('button', {name: 'Find my applications in 0 sources'})).toBeDisabled();
  await expectNoAxeViolations(page);
  await captureAtAllWidths(page, 'get-started-empty');

  await page.goto('/settings?section=sources');
  await page.getByRole('button', {name: 'Add token'}).first().click();
  const dialog = page.getByRole('dialog', {name: 'Add a GitHub token'});
  await dialog.getByLabel('Label').fill('Harbour org read-only');
  await dialog.getByLabel('Token').fill('github_pat_11FICTIONAL0000000000_e2eharbourwxyz');
  await dialog.getByLabel('Organisation').fill('harbour-digital');
  await dialog.getByRole('button', {name: 'Add token'}).click();
  // [88] The Sources table also lists the token by its label; the token table's row is the one ending in its last four.
  await expect(page.getByRole('row').filter({hasText: 'Harbour org read-only'}).filter({hasText: '…wxyz'})).toContainText('harbour-digital');

  await page.goto('/get-started');
  await expect(page.getByText('Connected', {exact: true})).toBeVisible();
  await expect(page.getByText('harbour-digital', {exact: true})).toBeVisible();
  await page.getByRole('button', {name: 'Find my applications in 1 source'}).click();
  await expect(page.getByText('Could not read one source')).toBeVisible({timeout: 30_000});
  await expect(page.getByText(/GitHub \(harbour-digital\)/)).toBeVisible();
  await expectNoAxeViolations(page);
  await captureAtAllWidths(page, 'get-started-connected');

  await page.getByRole('button', {name: 'Review what was found'}).click();
  await expect(page.getByRole('heading', {name: 'Nothing waiting to add'})).toBeVisible();
  await expectNoAxeViolations(page);
  await captureAtAllWidths(page, 'get-started-review-empty');
});

/** A found repository waiting in the review, written as a find writes it (the outside network is blocked here). */
async function seedFoundRepository(workspaceId: string, name: string) {
  const sql = postgres(process.env.DATABASE_URL!, {max: 1, onnotice: () => {}});
  const subjectKey = `github:harbour-digital/${name}`;
  try {
    const [credential] = await sql`insert into source_credentials (id, workspace_id, provider, label, secret_ciphertext, secret_iv, secret_tag, secret_hint, organization)
      values (gen_random_uuid(), ${workspaceId}, 'github', ${`Harbour ${name}`}, 'fictional', 'fictional', 'fictional', 'wxyz', 'harbour-digital') returning id`;
    await sql`insert into discovered_repositories (id, workspace_id, credential_id, provider, subject_key, owner, name, is_archived, is_fork, first_seen_at, last_seen_at)
      values (gen_random_uuid(), ${workspaceId}, ${credential.id}, 'github', ${subjectKey}, 'harbour-digital', ${name}, false, false, now(), now())`;
    await sql`insert into proposals (id, workspace_id, source, kind, subject_key, subject_name, evidence, status, proposed_at)
      values (gen_random_uuid(), ${workspaceId}, 'github', 'repository_app', ${subjectKey}, ${name}, 'Found in harbour-digital', 'open', now())`;
  } finally {
    await sql.end();
  }
}

test('[84] a found repository named like an application in the register starts left out, with Link to that application; Link takes it off the review', async ({browser}) => {
  test.setTimeout(120_000);
  const {page, token} = await signedInSession(browser, await freshWorkspaceAdmin());
  const post = async (path: string, data: unknown) => {
    const response = await page.request.post(path, {headers: {authorization: `Bearer ${token}`, 'idempotency-key': randomUUID()}, data});
    expect(response.ok(), `${path} ${await response.text()}`).toBe(true);
    return response.json();
  };
  const owner = await post('/api/people', {name: 'Robin Review', email: `robin.${randomUUID().slice(0, 8)}@example.test`});
  const bookings = (await post('/api/apps', {name: 'Harbour Bookings', kind: 'in_house', ownerId: owner.person.id})).app as {id: string};
  const sql = postgres(process.env.DATABASE_URL!, {max: 1, onnotice: () => {}});
  const [{workspace_id: workspaceId}] = await sql`select workspace_id from apps where id = ${bookings.id}`;
  await sql.end();
  await seedFoundRepository(workspaceId, 'harbour-bookings');
  await seedFoundRepository(workspaceId, 'crew-rota');

  await page.goto('/get-started/review');
  const row = page.getByRole('row').filter({hasText: 'harbour-bookings'});
  await expect(row).toContainText('Already in the register as Harbour Bookings');
  await expect(row.getByRole('checkbox')).not.toBeChecked();
  await expect(page.getByRole('button', {name: 'Add 1 application'})).toBeVisible();
  for (const width of [390, 1280]) {
    await page.setViewportSize({width, height: 900});
    await expect(row.getByRole('button', {name: 'Link to Harbour Bookings'})).toBeVisible();
    await expectNoAxeViolations(page);
    await page.screenshot({path: `${E2E.screenshotsDir}/get-started-review-in-register-${width}.png`, fullPage: true});
  }

  await row.getByRole('button', {name: 'Link to Harbour Bookings'}).click();
  await expect(page.getByRole('row').filter({hasText: 'harbour-bookings'})).toHaveCount(0);
  await expect(page.getByRole('row').filter({hasText: 'crew-rota'})).toBeVisible();
});
