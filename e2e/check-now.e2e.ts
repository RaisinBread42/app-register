import {randomUUID} from 'node:crypto';
import {expect, test} from '@playwright/test';
import postgres from 'postgres';
import {freshWorkspaceAdmin, signedInSession} from './fresh-workspace';
import {expectNoAxeViolations} from './helpers';

/**
 * [131] Check now on a linked application reads the repository, then checks, and says what was resolved and what is
 * still open. The e2e server cannot reach GitHub or OSV, so the read fails (and says so) and the fix is played in the
 * database: left-pad's recorded advisory goes, as a fixed version's would, without the notice sync a write runs.
 * Fictional application, repository, token and advisories only.
 */
test('[131] Check now on a linked app shows what was read, Resolved and Still open, and the repository panel has no Sync now', async ({browser}) => {
  test.setTimeout(120_000);
  const {page, token} = await signedInSession(browser, await freshWorkspaceAdmin());
  const post = async (path: string, data?: unknown) => {
    const response = await page.request.post(path, {headers: {authorization: `Bearer ${token}`, 'idempotency-key': randomUUID()}, data});
    expect(response.ok(), `${path} ${await response.text()}`).toBe(true);
    return response.json();
  };
  const owner = await post('/api/people', {name: 'Robin Harbour', email: `robin.${randomUUID().slice(0, 8)}@example.test`});
  const {app} = (await post('/api/apps', {name: 'Harbour Bookings', kind: 'in_house', ownerId: owner.person.id})) as {app: {id: string}};
  const leftPad = (await post(`/api/apps/${app.id}/dependencies`, {name: 'left-pad', currentVersion: '1.1.0', vulnerabilities: ['CVE-2026-1311']})) as {dependency: {id: string}};
  await post(`/api/apps/${app.id}/dependencies`, {name: 'quill-forms', currentVersion: '3.9.0', vulnerabilities: ['CVE-2026-1312']});
  const {credential} = (await post('/api/settings/source-credentials', {provider: 'github', label: 'Harbour read-only', token: 'github_pat_11FICTIONAL0000000000_e2echecknowwxyz'})) as {credential: {id: string}};
  await post(`/api/apps/${app.id}/repository`, {owner: 'harbour-digital', name: 'harbour-bookings', credentialId: credential.id});
  const sql = postgres(process.env.DATABASE_URL!, {max: 1, onnotice: () => {}});
  try {
    await sql`delete from dependency_advisories where dependency_id = ${leftPad.dependency.id} and source = 'manual'`;
  } finally {
    await sql.end();
  }

  await page.goto(`/applications/${app.id}?tab=dependencies`);
  await expect(page.getByRole('heading', {name: 'GitHub repository: harbour-digital/harbour-bookings'})).toBeVisible();
  // [143] One read-only status: no link form. A link from before the Code link was read whose read failed (GitHub cannot
  // be reached here) says to add the Code link.
  await expect(page.getByRole('button', {name: 'Unlink', exact: true})).toHaveCount(0);
  await expect(page.getByText('Linked before the Code link was read, with the GitHub token Harbour read-only; its last read failed.')).toBeVisible();
  await expect(page.getByText('Add the Code link to read its packages from a connected GitHub or Azure DevOps source.')).toBeVisible();
  await expect(page.getByRole('button', {name: 'Sync now', exact: true})).toHaveCount(0);

  await page.getByRole('button', {name: 'Check now', exact: true}).click();
  const result = page.getByRole('status', {name: 'Check result'});
  await expect(result).toContainText('Checked, but the repository could not be read', {timeout: 60_000});
  await expect(result).toContainText('The read of GitHub repository harbour-digital/harbour-bookings failed');
  await expect(result).toContainText('2 packages entered by hand or imported from a file: the register does not record which, or when');
  await expect(result).toContainText('No package changes');
  await expect(result).toContainText('Resolved');
  await expect(result).toContainText('left-pad: CVE-2026-1311');
  await expect(result).toContainText('Still open');
  await expect(result).toContainText('quill-forms 3.9.0: CVE-2026-1312. Upgrade to a version without it, mark it Not affected if your version is fixed outside the registry, or record why the risk is accepted.');
  await expectNoAxeViolations(page);
  await page.context().close();
});
