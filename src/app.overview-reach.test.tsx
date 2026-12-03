// @vitest-environment jsdom
// The installation overview opens only in the shell that follows an Oathweave sign-in. A runtime
// without one never loads it: a legacy runtime shows how to configure sign-in, and local mode shows
// Cindertrace's pages. That is why the overview has no form for an installation without Oathweave.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { settle, stubBrowser, type Mounted } from './modules/magnus/test-dom';

const { overviewLoaded } = vi.hoisted(() => ({ overviewLoaded: vi.fn() }));
vi.mock('./modules/suite', () => {
  overviewLoaded();
  return { default: () => <div data-testid="overview" /> };
});
vi.mock('./modules/security', () => ({ default: () => <div data-testid="cindertrace" /> }));

const suite = {
  schema: 1,
  products: { oathweave: '/api/oathweave' },
  identity: { issuer: 'https://console.example.com/api/oathweave', apiPrefix: '/api/oathweave', clients: { oathweave: 'hivexui-oathweave' } },
};
const legacy = { schema: 1, mode: 'legacy', products: { emberpath: '/api/emberpath' } };
const local = { schema: 1, mode: 'local', products: { cindertrace: '/api/cindertrace' } };

let view: Mounted | undefined;
async function open(runtime: object) {
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const path = new URL(String(input), 'https://console.example.com').pathname;
    if (path === '/runtime.json') return Response.json(runtime);
    if (path === '/api/oathweave/browser/session') return Response.json({ principal: { sub: 'user-1', username: 'operator', roles: [], permissions: [] } });
    if (path === '/api/cindertrace/auth/local/session') return Response.json({ username: 'admin', userId: 'local-admin', role: 'ADMIN', provider: 'local' });
    return Response.json({ error: 'not here' }, { status: 404 });
  }));
  vi.resetModules();
  const runtimeModule = await import('./lib/runtime');
  await runtimeModule.initializeRuntime();
  const { App } = await import('./app');
  // After the reset, so the page and its providers come from the same module instances.
  const { mount } = await import('./modules/magnus/test-dom');
  view = await mount(<App />);
  await settle(50);
  return runtimeModule;
}

beforeEach(() => {
  stubBrowser();
  overviewLoaded.mockClear();
  sessionStorage.clear();
});
afterEach(async () => {
  await view?.unmount();
  view = undefined;
  vi.unstubAllGlobals();
  history.replaceState(null, '', '/');
});

describe('where the installation overview opens', () => {
  it('opens in the shell after an Oathweave sign-in', async () => {
    const runtime = await open(suite);
    expect(runtime.browserIdentity()).toBeDefined();
    expect(document.querySelector('.app-shell')).not.toBeNull();
    expect(overviewLoaded).toHaveBeenCalled();
    expect(document.querySelector('[data-testid="overview"]')).not.toBeNull();
  });

  it('is never loaded by a runtime without Oathweave sign-in: it shows how to configure sign-in', async () => {
    const runtime = await open(legacy);
    expect(runtime.browserIdentity()).toBeUndefined();
    expect(document.querySelector('h1')?.textContent).toBe('Configure Oathweave browser sign-in');
    expect(overviewLoaded).not.toHaveBeenCalled();
  });

  it('is never loaded in local mode: a Cindertrace session shows only Cindertrace', async () => {
    const runtime = await open(local);
    expect(runtime.browserIdentity()).toBeUndefined();
    expect(document.querySelector('[data-testid="cindertrace"]')).not.toBeNull();
    expect(overviewLoaded).not.toHaveBeenCalled();
    expect(document.querySelector('[data-testid="overview"]')).toBeNull();
  });
});
