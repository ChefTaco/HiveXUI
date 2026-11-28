// Chat sidebar unread and mention badges against the mocked runtime: counts from the server,
// live updates from WebSocket events, read marks, and no badges on a server without counts.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page, type WebSocketRoute } from '@playwright/test';
import { CHAT_DIRECT, CHAT_INCIDENTS, FIXED_NOW, installMocks } from './mock-runtime';

const CHAT = '/?page=chat&chatTeam=team00000000000000000000001&chatChannel=chan00000000000000000000001';
const ME = 'cu00000000000000000000adm1';
const ALICE = 'cu00000000000000000000ali1';

async function openChat(page: Page) {
  let socket: WebSocketRoute | undefined;
  const views: string[] = [];
  await page.clock.setFixedTime(FIXED_NOW);
  await installMocks(page);
  // Registered after the shared mocks, so these win.
  await page.routeWebSocket(/\/api\/chat\/api\/v4\/websocket/, (ws) => {
    socket = ws;
  });
  await page.route(/\/api\/chat\/api\/v4\/channels\/members\/[^/]+\/view$/, async (route) => {
    views.push((route.request().postDataJSON() as { channel_id: string }).channel_id);
    await route.fulfill({ json: { status: 'OK' } });
  });
  await page.goto(CHAT, { waitUntil: 'networkidle' });
  const send = (event: string, data: Record<string, unknown>) => {
    if (!socket) throw new Error('chat socket not connected');
    socket.send(JSON.stringify({ event, data, broadcast: {}, seq: 1 }));
  };
  return { send, views };
}
const nav = (page: Page) => page.getByRole('navigation', { name: 'Chat channels' });
const posted = (channelId: string, userId: string, mentions?: string[]) => ({
  post: JSON.stringify({ id: 'live0000000000000000000001', channel_id: channelId, user_id: userId, message: 'hello', create_at: FIXED_NOW }),
  channel_id: channelId,
  ...(mentions ? { mentions: JSON.stringify(mentions) } : {}),
});

test('channel badges name their unread and mention counts and pass axe', async ({ page }) => {
  const { views } = await openChat(page);
  await expect(nav(page).getByRole('button', { name: 'Incidents (3 unread messages, 1 mention)' })).toBeVisible();
  await expect(nav(page).getByRole('button', { name: 'alice (2 unread messages, 2 mentions)' })).toBeVisible();
  // The open channel is read: no badge, and the server is told.
  await expect(nav(page).getByRole('button', { name: 'Town square', exact: false })).toHaveAttribute('aria-current', 'page');
  await expect(nav(page).getByRole('button', { name: /Town square \(/ })).toHaveCount(0);
  await expect.poll(() => views).toContain('chan00000000000000000000001');
  const results = await new AxeBuilder({ page }).include('.chat-rail').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(results.violations.filter((violation) => violation.impact === 'serious' || violation.impact === 'critical')).toEqual([]);
});

test('badges follow posted and channel_viewed events, and opening a channel clears it', async ({ page }) => {
  const { send, views } = await openChat(page);
  await expect(nav(page).getByRole('button', { name: 'Incidents (3 unread messages, 1 mention)' })).toBeVisible();
  send('posted', posted(CHAT_INCIDENTS.id, ALICE));
  await expect(nav(page).getByRole('button', { name: 'Incidents (4 unread messages, 1 mention)' })).toBeVisible();
  send('posted', posted(CHAT_INCIDENTS.id, ALICE, [ME]));
  await expect(nav(page).getByRole('button', { name: 'Incidents (5 unread messages, 2 mentions)' })).toBeVisible();
  // Read on another device.
  send('channel_viewed', { channel_id: CHAT_DIRECT.id, user_id: ME });
  await expect(nav(page).getByRole('button', { name: 'alice', exact: true })).toBeVisible();
  // A message in the open channel stays read.
  send('posted', posted('chan00000000000000000000001', ALICE));
  await expect(nav(page).getByRole('button', { name: /Town square \(/ })).toHaveCount(0);
  await nav(page).getByRole('button', { name: /^Incidents \(/ }).click();
  await expect(nav(page).getByRole('button', { name: 'Incidents', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect.poll(() => views).toContain(CHAT_INCIDENTS.id);
});

test('a server without per-member counts shows no badges', async ({ page }) => {
  const requested: string[] = [];
  page.on('request', (request) => requested.push(new URL(request.url()).pathname));
  await page.clock.setFixedTime(FIXED_NOW);
  await installMocks(page);
  await page.route(/\/api\/chat\/api\/v4\/config\/client(\?.*)?$/, (route) => route.fulfill({ json: { Version: '9.11.0' } }));
  await page.goto(CHAT, { waitUntil: 'networkidle' });
  await expect(nav(page).getByRole('button', { name: 'Incidents', exact: true })).toBeVisible();
  await expect(nav(page).locator('.chat-unread-badge')).toHaveCount(0);
  expect(requested.some((path) => path.endsWith('/channels/members'))).toBe(false);
});

test('leaving a channel sends its pending read mark instead of dropping it', async ({ page }) => {
  const { send, views } = await openChat(page);
  const town = 'chan00000000000000000000001';
  await expect.poll(() => views.filter((id) => id === town).length).toBe(1);
  // A message lands in the open channel; its read mark waits for the burst to end.
  send('posted', posted(town, ALICE));
  await nav(page).getByRole('button', { name: /^Incidents \(/ }).click();
  await expect.poll(() => views.filter((id) => id === town).length).toBe(2);
});

test('a refused read mark is sent again, and the client config is asked again after a failure', async ({ page }) => {
  let configCalls = 0;
  let viewCalls = 0;
  await page.clock.setFixedTime(FIXED_NOW);
  await installMocks(page);
  await page.route(/\/api\/chat\/api\/v4\/config\/client(\?.*)?$/, (route) =>
    ++configCalls === 1
      ? route.fulfill({ status: 503, json: { id: 'unavailable', message: 'Try again', detailed_error: '', request_id: '', status_code: 503 } })
      : route.fulfill({ json: { Version: '9.11.0', ChannelReadState: 'mentions-v1' } }));
  await page.route(/\/api\/chat\/api\/v4\/channels\/members\/[^/]+\/view$/, (route) =>
    ++viewCalls === 1
      ? route.fulfill({ status: 429, json: { id: 'api.context.rate_limit.app_error', message: 'Too many requests', detailed_error: '', request_id: '', status_code: 429 } })
      : route.fulfill({ json: { status: 'OK' } }));
  await page.goto(CHAT, { waitUntil: 'networkidle' });
  await expect(nav(page).getByRole('button', { name: 'Incidents (3 unread messages, 1 mention)' })).toBeVisible({ timeout: 10_000 });
  expect(configCalls).toBe(2);
  await expect.poll(() => viewCalls, { timeout: 10_000 }).toBe(2);
});
