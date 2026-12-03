// @vitest-environment jsdom
// The sign-in form after Sign out must mean the session is over. A sign-out the identity service
// refused, or never answered, keeps the console open and says so.
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { button, click, mount, settle, stubBrowser, type Mounted } from './modules/magnus/test-dom';
import { resetSessionEvents } from './lib/session-events';

const { me, logout } = vi.hoisted(() => ({ me: vi.fn(), logout: vi.fn() }));
vi.mock('./lib/transport', async (importOriginal) => ({ ...(await importOriginal<typeof import('./lib/transport')>()), endChatSession: vi.fn(async () => {}) }));
vi.mock('./lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./lib/api')>();
  return { ...actual, adminApi: { ...actual.adminApi, me, logout } };
});
vi.mock('./lib/store', () => {
  const state = {
    data: { providers: [], traces: [], audit: [], actors: [], incidents: [], clientKeys: [], telemetry: null },
    loading: true,
    refreshing: false,
    error: null,
    loadIssues: [],
    incidentNotes: [],
    lastSync: null,
    refresh: async () => {},
    resourceFreshness: {},
    onAuthExpired: () => {},
    demand: () => () => {},
  };
  return {
    StoreProvider: ({ children }: { children: ReactNode }) => children,
    useStoreDemand: () => {},
    useStoreStatus: () => state,
    useStore: () => state,
  };
});

let view: Mounted | undefined;
beforeEach(() => {
  stubBrowser();
  me.mockResolvedValue({ user: { id: 'user-1', username: 'operator', roles: ['admin'] } });
  vi.stubGlobal('fetch', vi.fn(async () => new Response('Not found', { status: 404 })));
});
afterEach(async () => {
  await view?.unmount();
  view = undefined;
  me.mockReset();
  logout.mockReset();
  resetSessionEvents();
  vi.unstubAllGlobals();
  history.replaceState(null, '', '/');
});

async function until(found: () => unknown) {
  const deadline = Date.now() + 3_000;
  while (!found() && Date.now() < deadline) await settle(10);
  expect(found()).toBeTruthy();
}
const failed = () => document.querySelector('[data-testid="sign-out-failed"]');

describe('signing out', () => {
  it('stays signed in, with the reason and a retry, when the identity service does not end the session', async () => {
    logout.mockRejectedValueOnce(new Error('Oathweave did not answer within 10 seconds. Try again in a moment.'));
    const { App } = await import('./app');
    view = await mount(<App />);
    await until(() => document.querySelector('.app-shell'));
    await click(button('Sign out'));
    await until(failed);
    // Still the console, never a sign-in form that a reload would walk straight past.
    expect(document.querySelector('.app-shell')).not.toBeNull();
    expect(document.querySelector('input[type="password"]')).toBeNull();
    expect(failed()!.getAttribute('role')).toBe('alert');
    expect(failed()!.textContent).toContain('Sign-out failed. You are still signed in on this browser.');
    expect(failed()!.textContent).toContain('Oathweave did not answer within 10 seconds.');

    logout.mockResolvedValueOnce({ ok: true });
    await click(button('Try signing out again', failed()!));
    await until(() => document.querySelector('input[type="password"]'));
    expect(document.querySelector('.app-shell')).toBeNull();
    expect(logout).toHaveBeenCalledTimes(2);
  });

  it('shows the sign-in form once the session is confirmed over', async () => {
    logout.mockResolvedValueOnce({ ok: true });
    const { App } = await import('./app');
    view = await mount(<App />);
    await until(() => document.querySelector('.app-shell'));
    await click(button('Sign out'));
    await until(() => document.querySelector('input[type="password"]'));
    expect(failed()).toBeNull();
  });
});
