import {expect, test} from '@playwright/test';
import {captureAtAllWidths, expectNoAxeViolations} from './helpers';

/**
 * [115] The redesigned shell (Figma 30:2598 light, 32:4382 dark) under each system colour scheme: the app follows
 * prefers-color-scheme with no toggle, the side nav and top bar keep every destination and control, and the shell
 * passes axe in both. Fictional demo data only.
 */
const SCHEMES = [
  {colorScheme: 'light', headingColour: 'rgb(32, 38, 53)', sideNavColour: 'rgb(238, 242, 247)'},
  {colorScheme: 'dark', headingColour: 'rgb(241, 243, 250)', sideNavColour: 'rgb(16, 19, 27)'},
] as const;

for (const scheme of SCHEMES) {
  test.describe(`with the system set to ${scheme.colorScheme}`, () => {
    test.use({colorScheme: scheme.colorScheme});

    test(`AC2: the app follows the system's ${scheme.colorScheme} scheme, with no switch of its own`, async ({page}) => {
      await page.goto('/applications');
      await expect(page.getByRole('heading', {level: 1, name: 'Applications'})).toHaveCSS('color', scheme.headingColour);
      await expect(page.locator('.astryx-side-nav').first()).toHaveCSS('background-color', scheme.sideNavColour);
      await expect(page.locator('html')).not.toHaveAttribute('data-theme');
      await expect(page.getByRole('button', {name: /dark|light|theme/i})).toHaveCount(0);
    });

    test(`AC3/AC4/AC5: the side nav and top bar keep every destination and control, and pass axe (${scheme.colorScheme})`, async ({page}) => {
      await page.goto('/');
      const nav = page.getByRole('navigation').first();
      await expect(nav.getByText('Workspace', {exact: true})).toBeVisible();
      for (const name of [/^Overview( \d+)?$/, /^Applications( \d+)?$/, /^Notices( \d+)?$/, /^Governance$/, /^Settings$/]) {
        await expect(nav.getByRole('link', {name})).toBeVisible();
      }
      await expect(page.getByRole('navigation', {name: 'Breadcrumb'})).toBeVisible();
      await expect(page.getByRole('searchbox', {name: 'Search applications'})).toBeVisible();
      await expect(page.getByRole('button', {name: 'About this data'})).toBeVisible();
      await expectNoAxeViolations(page);
      await captureAtAllWidths(page, `shell-overview-${scheme.colorScheme}`);
      await page.goto('/applications');
      await expectNoAxeViolations(page);
      await captureAtAllWidths(page, `shell-applications-${scheme.colorScheme}`);
    });
  });
}
