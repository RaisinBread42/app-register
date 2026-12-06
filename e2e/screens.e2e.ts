import {expect, test, type Page} from '@playwright/test';
import {VIEWPORTS} from './e2e-config';
import {captureAtAllWidths, expectNoAxeViolations, expectNoHorizontalScroll} from './helpers';

/**
 * Every primary screen: loads, passes axe, has no sideways scroll at 360, 768 or 1280 px, and is captured at those widths.
 * [47] AC2/AC3: the list covers every screen in the navigation and every Settings section (docs/quality/accessibility.md).
 * [115] The app follows the system's light or dark setting, so each screen passes axe in dark too.
 */

/** [115] Axe again with the system set to dark, at the widest and narrowest width. */
async function expectNoAxeViolationsInDark(page: Page): Promise<void> {
  await page.emulateMedia({colorScheme: 'dark'});
  for (const width of [1280, 360]) {
    await page.setViewportSize(VIEWPORTS.find((viewport) => viewport.width === width) ?? VIEWPORTS[0]);
    await expectNoAxeViolations(page);
  }
  await page.emulateMedia({colorScheme: 'light'});
}
const SCREENS = [
  {name: 'overview', path: '/', heading: 'Overview'},
  {name: 'applications', path: '/applications', heading: 'Applications'},
  {name: 'notices', path: '/notices', heading: 'Notices'},
  {name: 'settings-sources', path: '/settings?section=sources', heading: 'Sources and syncing'},
  {name: 'settings-people', path: '/settings?section=people', heading: 'People'},
  {name: 'settings-api-keys', path: '/settings?section=api-keys', heading: 'API keys'},
  {name: 'settings-scoring', path: '/settings?section=scoring', heading: 'Health scoring'},
  {name: 'settings-notifications', path: '/settings?section=notifications', heading: 'Notifications'},
  {name: 'settings-users', path: '/settings?section=users', heading: 'Users'},
  {name: 'settings-data', path: '/settings?section=data', heading: 'Data'},
  {name: 'governance', path: '/governance', heading: 'Governance'},
  {name: 'governance-history', path: '/governance/history', heading: 'History'},
  {name: 'not-found', path: '/no-such-page', heading: 'Page not found'},
] as const;

for (const screen of SCREENS) {
  test(`${screen.name}: loads, is accessible and fits every width`, async ({page}) => {
    await page.goto(screen.path);
    await expect(page.getByRole('heading', {level: 1, name: screen.heading})).toBeVisible();
    await expectNoAxeViolations(page);
    for (const viewport of VIEWPORTS) {
      await page.setViewportSize(viewport);
      await expectNoHorizontalScroll(page);
    }
    await page.setViewportSize({width: 360, height: 780});
    await expectNoAxeViolations(page);
    await captureAtAllWidths(page, screen.name);
    await expectNoAxeViolationsInDark(page);
  });
}

test('application detail: loads, is accessible and fits every width', async ({page}) => {
  await page.goto('/applications');
  await page.getByRole('link', {name: 'Northwind Portal'}).first().click();
  await expect(page.getByRole('heading', {level: 1, name: 'Northwind Portal'})).toBeVisible();
  await expectNoAxeViolations(page);
  for (const viewport of VIEWPORTS) {
    await page.setViewportSize(viewport);
    await expectNoHorizontalScroll(page);
  }
  await page.setViewportSize({width: 360, height: 780});
  await expectNoAxeViolations(page);
  await captureAtAllWidths(page, 'application-detail');
  await expectNoAxeViolationsInDark(page);
});
