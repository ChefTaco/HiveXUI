// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mount, settle, stubBrowser, type Mounted } from '../magnus/test-dom';

const product = {
  id: 'proser',
  displayName: 'Proser',
  description: 'Writing studio for novelists',
  links: { repository: 'https://github.com/HiveMagnus/proser', documentation: 'https://proser.example.com/docs', license: null, licenseSpdx: 'Apache-2.0' },
  consoleSection: null,
  required: false,
  installed: true,
  dependencies: [],
};
const connection = (browserPrefix: string | null) => ({ id: 'proser', consolePath: null, browserPrefix, nativeApis: { web: 'https://proser.example.com' }, documentation: null });

let view: Mounted | undefined;
let calls: Array<{ url: string; init: RequestInit | undefined }> = [];
async function card(installed: string[], browserPrefix: string | null, readiness?: () => Response) {
  vi.resetModules();
  calls = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    if (url === '/api/registry/v1/installation') return Response.json({ schema: 1, id: 'lab-one', products: installed });
    if (url === '/api/registry/v1/products?installed=true') return Response.json({ schema: 1, products: [product] });
    if (url === '/api/registry/v1/products/proser/connection') return Response.json(connection(browserPrefix));
    if (url === '/api/proser/api/readiness' && readiness) return readiness();
    return new Response('Not found', { status: 404 });
  }));
  const registry = await import('../../lib/registry');
  await registry.startRegistry(['oathweave']);
  const { ProserCard } = await import('./proser-card');
  view = await mount(<ProserCard />);
  await settle(20);
  return view.container;
}

beforeEach(() => stubBrowser());
afterEach(async () => {
  await view?.unmount();
  view = undefined;
  vi.unstubAllGlobals();
});

describe('the Proser card', () => {
  it('is absent when the Hive Registry does not list Proser', async () => {
    const container = await card(['oathweave'], '/api/proser');
    expect(container.textContent).toBe('');
    expect(calls.some((call) => call.url.includes('proser'))).toBe(false);
  });
  it('shows readiness and links out to the app when the Registry lists it with a route', async () => {
    const container = await card(['oathweave', 'proser'], '/api/proser', () => Response.json({ success: true, data: { ready: true, components: { database: 'ready' } } }));
    expect(container.textContent).toContain('Proser answered its readiness check.');
    expect(container.querySelector('a[href="https://proser.example.com"]')?.textContent).toContain('Open Proser');
    expect(container.querySelector('a[href="https://proser.example.com"]')?.getAttribute('rel')).toBe('noopener noreferrer');
    expect(container.textContent).toContain('Writing studio for novelists');
    const probe = calls.find((call) => call.url === '/api/proser/api/readiness');
    expect(probe?.init?.credentials).toBe('omit');
    // The browser never calls Proser's own origin.
    expect(calls.some((call) => call.url.startsWith('https://'))).toBe(false);
  });
  it('says the Registry lists it, without probing, when there is no route through the ingress', async () => {
    const container = await card(['oathweave', 'proser'], null);
    expect(container.textContent).toContain('The Hive Registry lists Proser');
    expect(container.textContent).toContain('listed');
    expect(calls.some((call) => call.url.endsWith('/api/readiness'))).toBe(false);
    expect(container.querySelector('a[href="https://proser.example.com"]')).not.toBeNull();
  });
  it('reports a Proser that is not ready', async () => {
    const container = await card(['oathweave', 'proser'], '/api/proser', () => Response.json({ success: false, data: { ready: false, components: { workers: 'unavailable' } } }, { status: 503 }));
    expect(container.textContent).toContain('these are not ready: workers');
  });
});
