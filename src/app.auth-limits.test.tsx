// @vitest-environment jsdom
// "Sign-in limits are relaxed" is for people who are signed in. The sign-in screens neither ask
// Oathweave for the mode nor show it.
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mount, settle, stubBrowser, type Mounted } from './modules/magnus/test-dom';
import { resetSessionEvents } from './lib/session-events';
import { configureEndpoint } from './lib/transport';

const { me } = vi.hoisted(() => ({ me: vi.fn() }));
vi.mock('./lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./lib/api')>();
  return { ...actual, adminApi: { ...actual.adminApi, me } };
});
vi.mock('./lib/store', () => {
  const state = {
    data: { providers: [], traces: [], audit: [], actors: [], incidents: [], clientKeys: [], telemetry: null },
    loading: true, refreshing: false, error: null, loadIssues: [], incidentNotes: [], lastSync: null,
    refresh: async () => {}, resourceFreshness: {}, onAuthExpired: () => {}, demand: () => () => {},
  };
  return { StoreProvider: ({ children }: { children: ReactNode }) => children, useStoreDemand: () => {}, useStoreStatus: () => state, useStore: () => state };
});

const HEALTH = '/api/oathweave/health/live';
let view: Mounted | undefined;
let requests: string[] = [];
beforeEach(() => {
  stubBrowser();
  requests = [];
  configureEndpoint('oathweave', '/api/oathweave');
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const path = String(input);
    requests.push(path);
    return path === HEALTH ? Response.json({ status: 'ok', authLimitsRelaxed: true }) : new Response('Not found', { status: 404 });
  }));
});
afterEach(async () => {
  await view?.unmount();
  view = undefined;
  me.mockReset();
  resetSessionEvents();
  vi.unstubAllGlobals();
  history.replaceState(null, '', '/');
});

const notice = () => document.querySelector('[data-testid="auth-limits-relaxed"]');
async function until(found: () => unknown) {
  const deadline = Date.now() + 3_000;
  while (!found() && Date.now() < deadline) await settle(10);
  expect(found()).toBeTruthy();
}

describe('the relaxed sign-in limits notice', () => {
  it('is not asked for or shown on the sign-in form', async () => {
    me.mockRejectedValue(Object.assign(new Error('Sign in to continue'), { status: 401 }));
    const { App } = await import('./app');
    view = await mount(<App />);
    await until(() => document.querySelector('input[type="password"]'));
    await settle(30);
    expect(notice()).toBeNull();
    expect(requests).not.toContain(HEALTH);
  });

  it('is not asked for or shown while the identity service is unreachable', async () => {
    me.mockRejectedValue(new TypeError('Failed to fetch'));
    const { App } = await import('./app');
    view = await mount(<App />);
    await until(() => document.body.textContent?.includes('The identity service is unreachable'));
    await settle(30);
    expect(notice()).toBeNull();
    expect(requests).not.toContain(HEALTH);
  });

  it('is shown once someone is signed in', async () => {
    me.mockResolvedValue({ user: { id: 'user-1', username: 'operator', roles: ['admin'] } });
    const { App } = await import('./app');
    view = await mount(<App />);
    await until(() => document.querySelector('.app-shell'));
    await until(notice);
    expect(notice()!.textContent).toContain('Sign-in limits are relaxed for testing.');
    expect(requests).toContain(HEALTH);
  });
});
