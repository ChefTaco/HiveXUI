// @vitest-environment jsdom
// @vitest-environment-options {"url":"https://console.example.com"}
// The authorization portal serves other applications. A link that names the console itself as the
// application is refused before anything is asked of Oathweave, so no code for one of the console's
// own clients can end up in an address.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mount, settle, stubBrowser, type Mounted } from './modules/magnus/test-dom';

const runtime = {
  schema: 1,
  products: { emberpath: '/api/emberpath', oathweave: '/api/oathweave' },
  identity: { issuer: 'https://console.example.com/api/oathweave', apiPrefix: '/api/oathweave', clients: { emberpath: 'hivexui-emberpath', oathweave: 'hivexui-oathweave' } },
};
const parameters = {
  client_id: 'hivexui-security-console', redirect_uri: 'https://security.example.com/api/auth/callback', response_type: 'code',
  state: 's'.repeat(43), nonce: 'n'.repeat(43), code_challenge: 'c'.repeat(43), code_challenge_method: 'S256', scope: 'openid profile',
};
let view: Mounted | undefined;
let requests: string[] = [];
const origin = 'https://console.example.com';

async function portal(change: Partial<typeof parameters>) {
  history.replaceState(null, '', '/auth/authorize?' + new URLSearchParams({ ...parameters, ...change }));
  vi.resetModules();
  await (await import('./lib/runtime')).initializeRuntime();
  const { App } = await import('./app');
  view = await mount(<App />);
  await settle(30);
}

beforeEach(() => {
  stubBrowser();
  requests = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input), origin).pathname;
    requests.push(`${init?.method ?? 'GET'} ${path}`);
    if (path === '/runtime.json') return Response.json(runtime);
    if (path === '/api/oathweave/browser/session') return Response.json({ principal: { sub: 'user-1', username: 'operator', roles: [], permissions: [] } });
    if (path === '/api/oathweave/oauth/authorize') {
      const body = JSON.parse(String(init?.body)) as { state: string };
      return Response.json({ code: 'obviously-fake-authorization-code', state: body.state, iss: runtime.identity.issuer });
    }
    return Response.json({ error: 'not here' }, { status: 404 });
  }));
});
afterEach(async () => {
  await view?.unmount();
  view = undefined;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  history.replaceState(null, '', '/');
});

describe('the authorization portal', () => {
  it('runs at the console origin', () => expect(location.origin).toBe(origin));

  it.each([
    ['a callback on the console origin', { redirect_uri: origin + '/auth/callback' }],
    ['a client the console signs in with', { client_id: 'hivexui-emberpath' }],
    ['the Registry client the console signs in with', { client_id: 'hivexui-registry' }],
    ['the console client and callback together', { client_id: 'hivexui-emberpath', redirect_uri: origin + '/auth/callback' }],
  ])('refuses %s and asks Oathweave for nothing', async (_name, change) => {
    await portal(change);
    expect(document.querySelector('[role="alert"]')?.textContent).toBe(
      'This sign-in link names the console itself as the application, so it was refused and nothing was authorized. Open the console from its own address instead.',
    );
    expect(requests).toEqual(['GET /runtime.json']);
    expect(document.querySelector('input[type="password"]')).toBeNull();
  });

  it('still asks Oathweave for another application', async () => {
    await portal({});
    expect(requests).toContain('POST /api/oathweave/oauth/authorize');
    expect(document.querySelector('.error-banner')).toBeNull();
  });
});
