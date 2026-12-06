import {expect, test, type Page} from '@playwright/test';

/**
 * [120 adversarial] The Governance link tabs (Portfolio, History, CIMA), kept as regression tests: they live in the
 * Governance layout, so following one keeps keyboard focus on the strip, and the CIMA page they lead to shows them too.
 * Fictional seeded data only.
 */

const tabs = (page: Page) => page.getByRole('navigation', {name: 'Tabs'});

test('ADV120-7 a keyboard user who follows a Governance tab keeps focus on the tab strip (as on a CIMA entity, whose tabs live in a layout)', async ({page}) => {
  await page.goto('/governance');
  await tabs(page).getByRole('link', {name: 'Portfolio'}).focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/governance\/history$/);
  await expect(page.getByRole('heading', {level: 2, name: 'Period summary'})).toBeVisible();
  await expect(tabs(page).getByRole('link', {name: 'History'}), 'focus stays on the tab the user chose').toBeFocused();
});

test('ADV120-2 the CIMA tab leads to a page that still shows the Governance tabs, with CIMA marked current and one name for the page', async ({page}) => {
  await page.goto('/governance');
  await tabs(page).getByRole('link', {name: 'CIMA', exact: true}).click();
  await expect(page).toHaveURL(/\/governance\/cima$/);
  await expect(page.getByRole('heading', {level: 1, name: 'CIMA', exact: true})).toBeVisible();
  const cima = tabs(page).getByRole('link', {name: 'CIMA', exact: true});
  await expect(cima, 'the tab strip is still there on the tab it leads to').toHaveCount(1);
  await expect(cima).toHaveAttribute('aria-current', /true|page/);
});
