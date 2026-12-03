// The review of captured Hermes skills: read a skill, then approve it behind a confirmation. Checked with axe
// while the files and the dialog are open, in both themes.
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { FIXED_NOW, HELD_CAPTURE, installMocks, MAGNUS_SESSION_V3 } from './mock-runtime';

const LIST = /\/api\/magnus\/hermes-registry\/held-captures$/;
const DECISION = /\/api\/magnus\/hermes-registry\/revisions\/skill\/draw-maps\/2\/(consent|reject)$/;

async function violations(page: import('@playwright/test').Page) {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  return results.violations.filter(({ impact }) => impact === 'serious' || impact === 'critical').map(({ id, nodes }) => ({ id, targets: nodes.map((node) => node.target.join(' ')).slice(0, 5) }));
}

test('an administrator reads a captured skill and approves it only after a confirmation', async ({ page }) => {
  await page.clock.setFixedTime(FIXED_NOW);
  await installMocks(page);
  let waiting = [HELD_CAPTURE];
  const decisions: Array<{ path: string; body: unknown }> = [];
  await page.route(LIST, (route) => route.fulfill({ json: { success: true, data: { total: waiting.length, captures: waiting } } }));
  await page.route(DECISION, (route) => {
    decisions.push({ path: new URL(route.request().url()).pathname, body: route.request().postDataJSON() });
    waiting = [];
    return route.fulfill({ json: { success: true, data: { kind: 'skill', slug: 'draw-maps', revision: 2, status: 'published', assignedTargets: 2 } } });
  });

  await page.goto('/fleet/orchestra/skill-captures', { waitUntil: 'networkidle' });
  await expect(page.getByText('1 captured skill is waiting for your approval')).toBeVisible();
  const card = page.getByRole('article', { name: 'draw-maps, revision 2' });
  await expect(card.getByRole('cell', { name: 'Program, can be run (0755)' })).toBeVisible();
  const approve = card.getByRole('button', { name: 'Approve for other hosts: draw-maps' });
  await expect(approve).toBeDisabled();

  await card.getByRole('button', { name: 'Read the files of draw-maps' }).click();
  await expect(card.getByRole('region', { name: 'Text of SKILL.md' })).toContainText('Run scripts/draw.sh with a place name.');
  await expect(card.getByRole('region', { name: 'Text of scripts/draw.sh' })).toContainText('#!/bin/sh');
  await expect(approve).toBeEnabled();
  expect(await violations(page)).toEqual([]);

  await approve.click();
  const dialog = page.getByRole('alertdialog', { name: 'Approve draw-maps for other hosts?' });
  await expect(dialog).toContainText('Magnus will install draw-maps (revision 2) on the other hosts whose profiles are assigned this skill.');
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  expect(await violations(page)).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  expect(decisions).toEqual([]);

  await approve.click();
  await dialog.getByRole('textbox', { name: 'Note (optional)' }).fill('The script only prints a line.');
  await dialog.getByRole('button', { name: 'Approve for other hosts' }).click();
  await expect(page.getByText('No captured skills are waiting for your approval')).toBeVisible();
  expect(decisions).toHaveLength(1);
  expect(decisions[0]!.path).toBe('/api/magnus/hermes-registry/revisions/skill/draw-maps/2/consent');
  expect((decisions[0]!.body as { evidence: string }).evidence).toContain('Note: The script only prints a line.');
});

test('the Hermes overview tells an administrator how many captured skills wait, and nobody else', async ({ page }) => {
  await page.clock.setFixedTime(FIXED_NOW);
  await installMocks(page);
  let role = 'ADMIN';
  const listed: string[] = [];
  await page.route(/\/api\/magnus\/console\/session$/, (route) => route.fulfill({ json: { success: true, data: { ...MAGNUS_SESSION_V3, role } } }));
  await page.route(LIST, (route) => {
    listed.push(role);
    return route.fulfill({ json: { success: true, data: { total: 3, captures: [HELD_CAPTURE] } } });
  });
  await page.goto('/fleet/orchestra', { waitUntil: 'networkidle' });
  const alert = page.getByRole('alert').filter({ hasText: '3 captured skills are waiting for your approval' });
  await expect(alert).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await alert.getByRole('link', { name: 'Review captured skills' }).click();
  await expect(page).toHaveURL(/\/fleet\/orchestra\/skill-captures$/);
  await expect(page.getByRole('article', { name: 'draw-maps, revision 2' })).toBeVisible();

  role = 'OPERATOR';
  listed.length = 0;
  await page.goto('/fleet/orchestra', { waitUntil: 'networkidle' });
  await expect(page.locator('main h2', { hasText: 'Hermes agents' })).toBeVisible();
  await expect(page.getByText('waiting for your approval')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Captured skills' })).toHaveCount(0);
  await page.goto('/fleet/orchestra/skill-captures', { waitUntil: 'networkidle' });
  await expect(page.getByText('Not available for your role')).toBeVisible();
  expect(listed).toEqual([]);
});
