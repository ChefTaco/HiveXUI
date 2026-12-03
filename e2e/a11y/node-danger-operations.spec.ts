import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { CREDENTIAL_NODES, installMocks, MAGNUS_SESSION_V3 } from './mock-runtime';

const retired = { ...CREDENTIAL_NODES[1]!, status: 'OFFLINE' };
const retained = CREDENTIAL_NODES[0]!;
const listEndpoint = /\/api\/magnus\/nodes\?page=1&pageSize=\d+$/;
const nodeEndpoint = /\/api\/magnus\/nodes\/(node-[12])$/;

test('an administrator can unenroll only the node they confirm by hostname', async ({ page }) => {
  await installMocks(page);
  let nodes = [retained, retired];
  const attempts: string[] = [];
  await page.route(listEndpoint, (route) => route.fulfill({
    json: { success: true, data: nodes, meta: { total: nodes.length, page: 1, pageSize: 100, hasMore: false } },
  }));
  await page.route(nodeEndpoint, (route) => {
    if (route.request().method() !== 'DELETE') return route.fallback();
    const id = new URL(route.request().url()).pathname.split('/').at(-1)!;
    attempts.push(id);
    nodes = nodes.filter((node) => node.id !== id);
    return route.fulfill({ json: { success: true, data: { deleted: true } } });
  });

  await page.goto('/fleet/nodes');
  const danger = page.getByRole('region', { name: 'Danger Operations' });
  const begin = danger.getByRole('button', { name: 'Unenroll node' });
  await expect(begin).toBeDisabled();
  await danger.getByRole('combobox', { name: 'Node to unenroll' }).selectOption(retired.id);
  await begin.click();
  const dialog = page.getByRole('alertdialog', { name: 'Unenroll this node?' });
  await expect(dialog).toContainText(retired.hostname);
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  const input = dialog.getByRole('textbox', { name: 'Type the hostname to confirm' });
  const confirm = dialog.getByRole('button', { name: 'Unenroll node' });
  await input.fill(retained.hostname);
  await expect(confirm).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  expect(attempts).toEqual([]);

  await begin.click();
  await expect(input).toHaveValue('');
  const a11y = await new AxeBuilder({ page }).include('[aria-label="Danger Operations"], [role="alertdialog"]')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(a11y.violations.filter(({ impact }) => impact === 'serious' || impact === 'critical')).toEqual([]);
  await input.fill(retired.hostname);
  await confirm.click();
  const table = page.getByRole('region', { name: 'Fleet nodes' });
  await expect(table.getByRole('link', { name: retired.name, exact: true })).toHaveCount(0);
  await expect(table.getByRole('link', { name: retained.name, exact: true })).toBeVisible();
  expect(attempts).toEqual([retired.id]);
});

test('node detail shows unenrollment only to Magnus administrators', async ({ page }) => {
  await installMocks(page);
  let role = 'ADMIN';
  await page.route(/\/api\/magnus\/console\/session$/, (route) =>
    route.fulfill({ json: { success: true, data: { ...MAGNUS_SESSION_V3, role } } }));
  await page.route(nodeEndpoint, (route) => route.fulfill({ json: { success: true, data: retired } }));
  await page.goto(`/fleet/nodes/${retired.id}`);
  const danger = page.getByRole('region', { name: 'Danger Operations' });
  await expect(danger.getByRole('button', { name: 'Unenroll node' })).toBeVisible();

  role = 'OPERATOR';
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Node information' })).toBeVisible();
  await expect(danger).toHaveCount(0);
  await page.route(listEndpoint, (route) => route.fulfill({
    json: { success: true, data: [retired], meta: { total: 1, page: 1, pageSize: 100, hasMore: false } },
  }));
  await page.goto('/fleet/nodes');
  await expect(page.getByRole('region', { name: 'Fleet nodes' })).toBeVisible();
  await expect(danger).toHaveCount(0);
});
