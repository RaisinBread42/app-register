import {expect, test} from '@playwright/test';
import {captureAtAllWidths, expectNoAxeViolations} from './helpers';

/**
 * [85] New this week (mockup 3): a deploy report is compared with the app's packages; what it changed is recorded,
 * a new vendor's package waits for a person's OK, and accepting it records the service. Seeded demo workspace, fictional data.
 */

const API = {authorization: `Bearer ${process.env.APP_REGISTER_API_KEY}`};
const APP = 'Northwind Portal';

test('a deploy report shows on New this week: the new service needs an OK first, the facts are recorded, and accepting adds it', async ({page, request}) => {
  const {apps} = (await (await request.get('/api/apps', {headers: API})).json()) as {apps: {id: string; name: string}[]};
  const app = apps.find((row) => row.name === APP)!;
  const report = (buildId: string, packages: {name: string; version: string}[]) =>
    request.post(`/api/apps/${app.id}/deploy-reports`, {
      headers: API,
      data: {buildId, environment: 'production', commit: 'a1b2c3d', packages: packages.map((row) => ({ecosystem: 'npm', ...row}))},
    });
  expect((await report('e2e-411', [{name: 'left-pad', version: '1.3.0'}, {name: 'moment', version: '2.29.4'}])).status()).toBe(201);
  expect((await report('e2e-412', [{name: 'left-pad', version: '1.3.1'}, {name: 'twilio', version: '5.3.0'}])).status()).toBe(201);
  expect((await report('e2e-412', [{name: 'left-pad', version: '1.3.1'}, {name: 'twilio', version: '5.3.0'}])).status(), 'the same build again changes nothing').toBe(200);

  // The Overview is the way in: one link, with the count of what needs an OK.
  await page.goto('/');
  await page.getByRole('link', {name: /^New this week \(\d+\)$/}).click();
  await expect(page.getByRole('heading', {level: 1, name: 'New this week'})).toBeVisible();
  const proposals = page.getByRole('list', {name: 'Needs your OK'});
  await expect(proposals.getByText(/Add Twilio \(SMS and voice\) as a third-party service of/)).toBeVisible();
  const recorded = page.getByRole('list', {name: 'Recorded automatically'});
  await expect(recorded.getByText(/deployed build e2e-412:/)).toBeVisible();
  await expect(recorded.getByText('left-pad 1.3.0 → 1.3.1')).toBeVisible();
  const proposalTop = (await proposals.boundingBox())!.y;
  expect(proposalTop, 'what needs an OK comes before what was recorded').toBeLessThan((await recorded.boundingBox())!.y);
  await expectNoAxeViolations(page);
  await captureAtAllWidths(page, 'changes');

  await proposals.getByRole('button', {name: 'Add Twilio'}).click();
  await expect(page.getByText(/Add Twilio \(SMS and voice\)/)).toHaveCount(0);
});
