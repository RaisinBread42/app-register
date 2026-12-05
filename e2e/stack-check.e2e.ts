import {createHash, randomBytes, randomUUID} from 'node:crypto';
import {expect, test} from '@playwright/test';
import postgres from 'postgres';
import {freshWorkspaceAdmin, signedInPage} from './fresh-workspace';
import {captureAtAllWidths, expectNoAxeViolations, expectNoHorizontalScroll} from './helpers';

/**
 * [91] The free public stack check (mockup 6), signed out. Outside sources are blocked in e2e, so the shared result the
 * mockup shows is stored straight in the throwaway database (fictional data). A live check of a registry package
 * meets the registry not answering and is refused; one of a local package is never looked up, so it runs.
 */

const SIGNED_OUT = {storageState: {cookies: [], origins: []}};

/** A stored result like the mockup's: one critical advisory and two past end of support. Answers its share token. */
async function storedResult(): Promise<string> {
  // An underscore on purpose: share tokens are base64url, and every character of it must reach the page.
  const token = `e2e_${randomBytes(32).toString('base64url')}`;
  const sql = postgres(process.env.DATABASE_URL!, {max: 1, onnotice: () => {}});
  try {
    const now = new Date();
    const [check] = await sql`insert into stack_checks (id, token_hash, project_name, node_version, checked_at, expires_at)
      values (gen_random_uuid(), ${createHash('sha256').update(token).digest('hex')}, 'harbour-bookings', '16.x', ${now}, ${new Date(now.getTime() + 30 * 86_400_000)}) returning id`;
    const packages = [
      ['@angular/core', '14.2.12'],
      ['express', '4.21.2'],
      ['xlsx', '0.18.5'],
      ['twilio', '5.3.0'],
    ];
    for (const [position, [name, version]] of packages.entries()) {
      await sql`insert into stack_check_packages (id, check_id, position, name, version, is_dev, is_on_npm, is_version_checked)
        values (gen_random_uuid(), ${check.id}, ${position}, ${name}, ${version}, false, true, true)`;
    }
    await sql`insert into stack_check_findings (id, check_id, position, kind, subject, version, severity, advisory_id, summary, latest_version, source_url)
      values (gen_random_uuid(), ${check.id}, 0, 'advisory', 'xlsx', '0.18.5', 'critical', 'GHSA-4r6h-8v6p-xvw6', 'A crafted spreadsheet can change objects in your app (prototype pollution)', '0.20.2', 'https://osv.dev/vulnerability/GHSA-4r6h-8v6p-xvw6')`;
    await sql`insert into stack_check_findings (id, check_id, position, kind, subject, version, label, end_of_support_on, source_url)
      values (gen_random_uuid(), ${check.id}, 1, 'end_of_support', 'engines.node', '16.x', 'Node.js', '2023-09-11', 'https://endoflife.date/nodejs')`;
    await sql`insert into stack_check_findings (id, check_id, position, kind, subject, version, label, end_of_support_on, source_url)
      values (gen_random_uuid(), ${check.id}, 2, 'end_of_support', '@angular/core', '14.2.12', 'Angular', '2023-11-18', 'https://endoflife.date/angular')`;
  } finally {
    await sql.end();
  }
  return token;
}

test.describe('free stack check, signed out', () => {
  test.use(SIGNED_OUT);

  test('a shared result says how many things to fix first, explains each with its source, and offers to keep watching it', async ({page}) => {
    const token = await storedResult();
    await page.goto(`/check/r/${token}`);
    await expect(page.getByRole('heading', {name: 'Is your stack out of date?'})).toBeVisible();
    await expect(page.getByRole('heading', {name: /3\s+things to fix/})).toBeVisible();
    await expect(page.getByText('harbour-bookings · 4 packages and 1 runtime checked')).toBeVisible();
    await expect(page.getByText('1 critical advisory · 2 past end of support')).toBeVisible();
    const rows = page.getByRole('list', {name: 'Things to fix'}).getByRole('listitem');
    await expect(rows).toHaveCount(3);
    await expect(rows.nth(0)).toContainText('xlsx 0.18.5 has a critical security advisory');
    await expect(rows.nth(1)).toContainText('Node.js 16.x is past end of support');
    await expect(rows.nth(2)).toContainText('Angular 14.2.12 is past end of support');
    await expect(rows.nth(0).getByRole('link', {name: /OSV\.dev/})).toHaveAttribute('href', 'https://osv.dev/vulnerability/GHSA-4r6h-8v6p-xvw6');
    await expect(page.getByText('express 4.21.2 and twilio 5.3.0: no known issues')).toBeVisible();
    await expect(page.getByLabel('Share this result')).toHaveValue(new RegExp(`/check/r/${token}$`));
    await expect(page.getByRole('link', {name: 'Keep watching this, free'})).toBeVisible();
    await expectNoAxeViolations(page);
    await expectNoHorizontalScroll(page);
    await captureAtAllWidths(page, 'check');

    // Keeping it needs an account: sign-in (or first-run sign-up) first, then back to keep it.
    await page.getByRole('link', {name: 'Keep watching this, free'}).click();
    await expect(page).toHaveURL(/\/sign-in\?next=%2Fcheck%2Fkeep%3Fresult%3D/);
  });

  test('a pasted package.json is checked without signing in; an address that is not a public GitHub repository, or a registry that does not answer, is refused', async ({page}) => {
    await page.goto('/check');
    await expect(page.getByText('Your result appears here')).toBeVisible();
    const input = page.getByLabel('Paste a package.json or a public GitHub repository URL');
    await input.fill('https://gitlab.example/harbour/bookings');
    await page.getByRole('button', {name: 'Check my stack'}).click();
    await expect(page.getByRole('alert').filter({hasText: 'Not checked'})).toContainText('Only a public GitHub repository can be read');

    // Outside sources are blocked here: a package the registry does not answer for is never shown as clean.
    await input.fill(JSON.stringify({name: 'quay-tools', dependencies: {express: '4.21.2'}}, null, 2));
    await page.getByRole('button', {name: 'Check my stack'}).click();
    await expect(page.getByRole('alert').filter({hasText: 'Not checked'})).toContainText('The npm registry did not answer');

    // A local package is never looked up, and its path (which names someone's home folder) is neither stored nor shown.
    const localPath = 'file:/Users/quay.example/work/harbour-internal-ui';
    await input.fill(JSON.stringify({name: `quay-tools-${randomUUID().slice(0, 4)}`, dependencies: {'harbour-internal-ui': localPath}}, null, 2));
    await page.getByRole('button', {name: 'Check my stack'}).click();
    await expect(page.getByRole('heading', {name: /0\s+things to fix/})).toBeVisible();
    await expect(page.getByText(/1 package is not on the public npm registry/)).toBeVisible();
    await expect(page.getByLabel('Share this result')).toHaveValue(/\/check\/r\/[A-Za-z0-9_-]+$/);
    await expect(page.getByRole('button', {name: 'Check again'})).toBeVisible();
    await expectNoAxeViolations(page);
    await page.goto(await page.getByLabel('Share this result').inputValue());
    await expect(page.getByText(/1 package is not on the public npm registry/)).toBeVisible();
    expect(await page.content()).not.toContain('quay.example');
  });

  test('an unknown or expired share link says so and leads back to the check', async ({page}) => {
    await page.goto('/check/r/not-a-real-token');
    await expect(page.getByRole('heading', {name: 'This result is no longer available'})).toBeVisible();
    await expect(page.getByRole('link', {name: 'Run the free check'})).toHaveAttribute('href', '/check');
  });
});

test('after signing up, "Keep watching this" makes the checked packages an application in the new workspace', async ({browser}) => {
  const token = await storedResult();
  const page = await signedInPage(browser, await freshWorkspaceAdmin());
  await page.goto(`/check/keep?result=${token}`);
  await expect(page.getByRole('heading', {name: 'Keep watching harbour-bookings'})).toBeVisible();
  await page.getByRole('button', {name: /^Add to First Run/}).click();
  await expect(page).toHaveURL(/\/applications\/[0-9a-f-]{36}/);
  await expect(page.getByRole('heading', {name: 'harbour-bookings'}).first()).toBeVisible();
  await expect(page.getByText('xlsx').first()).toBeVisible();
});
