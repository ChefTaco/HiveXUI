// The color theme: the UI follows the operating system's scheme (each project emulates one), the top
// bar's theme menu pins light or dark across a reload, and the switched page still passes axe.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { FIXED_NOW, installMocks } from './mock-runtime';

const theme = (page: Page) => page.evaluate(() => document.documentElement.dataset.theme);
const background = (page: Page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);

async function blocking(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  return results.violations.filter((violation) => violation.impact === 'serious' || violation.impact === 'critical').map((violation) => violation.id);
}

test('the theme follows the system, and the theme menu keeps a choice across a reload', async ({ page }, testInfo) => {
  const system = testInfo.project.name === 'light' ? 'light' : 'dark';
  const other = system === 'light' ? 'dark' : 'light';
  await page.clock.setFixedTime(FIXED_NOW);
  await installMocks(page);
  await page.goto('/', { waitUntil: 'networkidle' });
  await expect(page.locator('main h2').first()).toBeVisible();
  expect(await theme(page)).toBe(system);
  expect(await background(page)).toBe(system === 'light' ? 'rgb(243, 245, 249)' : 'rgb(0, 0, 0)');
  // Scanlines are dark-theme texture only.
  await expect(page.locator('.console-scanlines')).toBeVisible({ visible: system === 'dark' });

  const menu = page.getByRole('button', { name: `Theme: System (${system})` });
  await menu.click();
  await expect(page.getByRole('menuitemradio', { name: 'System' })).toHaveAttribute('aria-checked', 'true');
  await page.getByRole('menuitemradio', { name: other === 'light' ? 'Light' : 'Dark' }).click();
  expect(await theme(page)).toBe(other);
  await expect(page.getByRole('button', { name: `Theme: ${other === 'light' ? 'Light' : 'Dark'}` })).toBeFocused();
  await page.waitForTimeout(300);
  expect(await blocking(page)).toEqual([]);

  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.locator('main h2').first()).toBeVisible();
  expect(await theme(page)).toBe(other);

  await page.getByRole('button', { name: `Theme: ${other === 'light' ? 'Light' : 'Dark'}` }).click();
  await page.getByRole('menuitemradio', { name: 'System' }).click();
  expect(await theme(page)).toBe(system);
});

test('the sign-in screen takes the theme before the app loads', async ({ page }, testInfo) => {
  const system = testInfo.project.name === 'light' ? 'light' : 'dark';
  await installMocks(page, [], { signedOut: true });
  await page.goto('/', { waitUntil: 'commit' });
  // Set by public/theme-boot.js, a classic script that runs before the module bundle.
  await page.waitForFunction(() => document.documentElement.dataset.theme !== undefined);
  expect(await theme(page)).toBe(system);
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
});
