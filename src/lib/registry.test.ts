import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { registryConnectionSchema, registryProductSchema } from '@contracts/hive-registry/browser';
import { catalogConnectionSchema, catalogProductSchema, FIRST_PAINT_BUDGET_MS, readRegistryState } from './registry';
import type { Product } from './transport';

const INSTALLATION = '/api/registry/v1/installation';
const runtimeJson = (products: Partial<Record<Product, string>>) => ({
  schema: 1,
  products,
  identity: {
    issuer: 'https://hive.example.com/api/oathweave',
    apiPrefix: '/api/oathweave',
    clients: Object.fromEntries(Object.keys(products).map((name) => [name, `hivexui-${name}`])),
  },
});
const configured = { oathweave: '/api/oathweave', emberpath: '/api/emberpath', magnus: '/api/magnus' };
const installed = (...products: string[]) => Response.json({ schema: 1, id: 'lab-one', products });

/** Fresh module state each time: runtime and the Registry are per-page singletons. */
async function boot(registry: () => Promise<Response> | Response, products: Partial<Record<Product, string>> = configured) {
  vi.resetModules();
  const calls: Array<{ url: string; init: RequestInit | undefined }> = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    if (url === '/runtime.json') return Response.json(runtimeJson(products));
    return registry();
  }));
  const runtime = await import('./runtime');
  const state = await import('./registry');
  const navigation = await import('./navigation');
  await runtime.initializeRuntime();
  return { runtime, state, navigation, calls };
}
const productIds = (groups: ReadonlyArray<{ label: string }>) => groups.map((group) => group.label);

beforeEach(() => vi.stubGlobal('location', { origin: 'https://hive.example.com', pathname: '/', search: '' }));
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('what the console treats as installed', () => {
  it('shows a product that is both configured and installed', async () => {
    const { runtime } = await boot(() => installed('hive-registry', 'oathweave', 'emberpath', 'magnus'));
    for (const name of ['oathweave', 'emberpath', 'magnus'] as const) expect(runtime.productInstalled(name)).toBe(true);
  });
  it('hides a product that is configured but not registered, from every gate and the sidebar', async () => {
    const { runtime, navigation } = await boot(() => installed('oathweave', 'emberpath'));
    expect(runtime.productInstalled('magnus')).toBe(false);
    expect(runtime.productEnabled('magnus')).toBe(false);
    expect(navigation.viewAvailable('magnus', runtime.productInstalled)).toBe(false);
    expect(productIds(navigation.visibleNavGroups(runtime.productInstalled))).toContain('Emberpath');
    expect(navigation.navProducts(navigation.visibleNavGroups(runtime.productInstalled)).map((product) => product.label)).not.toContain('Magnus');
    expect(navigation.resolveDeepLink({ pathname: '/fleet/nodes', search: '' }, runtime.productInstalled)).toEqual({ view: 'hive', url: '/', missing: "Magnus isn't installed here" });
  });
  it('hides a product that is registered but not configured', async () => {
    const { runtime, navigation } = await boot(() => installed('oathweave', 'emberpath', 'magnus', 'hivemem'));
    expect(runtime.productInstalled('hivemem')).toBe(false);
    expect(runtime.productEnabled('hivemem')).toBe(false);
    expect(productIds(navigation.visibleNavGroups(runtime.productInstalled))).not.toContain('HiveMem');
  });
  it('never touches the API prefix a hidden product was configured with', async () => {
    const { runtime } = await boot(() => installed('oathweave'));
    const { productPrefix } = await import('./transport');
    expect(runtime.productInstalled('emberpath')).toBe(false);
    expect(productPrefix('emberpath')).toBe('/api/emberpath');
  });
});

describe('a Registry that cannot be used falls back to runtime.json with a warning', () => {
  const unusable: Array<[string, () => Promise<Response> | Response, string]> = [
    ['404, as on a stack from before the Registry', () => new Response('API unavailable', { status: 404 }), 'unreachable'],
    ['500', () => Response.json({ error: { code: 'internal' } }, { status: 500 }), 'unreachable'],
    ['a network failure', () => Promise.reject(new TypeError('Failed to fetch')), 'unreachable'],
    ['the console page served in its place', () => new Response('<!doctype html><html></html>', { status: 200 }), 'malformed'],
    ['an empty body', () => new Response('', { status: 200 }), 'malformed'],
    ['JSON null', () => Response.json(null), 'malformed'],
    ['an array', () => Response.json([]), 'malformed'],
    ['another schema version', () => Response.json({ schema: 2, id: 'lab-one', products: ['magnus'] }), 'malformed'],
    ['products of the wrong type', () => Response.json({ schema: 1, id: 'lab-one', products: 'magnus' }), 'malformed'],
    ['a product ID that cannot be one', () => Response.json({ schema: 1, id: 'lab-one', products: ['../magnus'] }), 'malformed'],
    ['no installation ID', () => Response.json({ schema: 1, products: ['magnus'] }), 'malformed'],
    ['none of the configured products', () => installed('hive-registry'), 'empty'],
    ['nothing at all, before its first sync', () => installed(), 'empty'],
  ];
  it.each(unusable)('on %s', async (_name, registry, reason) => {
    const { runtime, state } = await boot(registry);
    expect(state.registryState()).toEqual({ status: 'unavailable', reason });
    for (const name of ['oathweave', 'emberpath', 'magnus'] as const) expect(runtime.productInstalled(name)).toBe(true);
    expect(runtime.productInstalled('hivemem')).toBe(false);
    expect(state.registryWarning(state.registryState())).toMatch(/runtime\.json/);
  });
  it('warns about nothing while it works', async () => {
    const { state } = await boot(() => installed('oathweave'));
    expect(state.registryWarning(state.registryState())).toBeNull();
  });
  it('clears the warning and narrows the sections once it answers again', async () => {
    let up = false;
    const { runtime, state } = await boot(() => (up ? installed('oathweave') : new Response('', { status: 503 })));
    const changed = vi.fn();
    state.subscribeRegistry(changed);
    expect(runtime.productInstalled('magnus')).toBe(true);
    up = true;
    await state.refreshRegistry();
    expect(changed).toHaveBeenCalledOnce();
    expect(state.registryWarning(state.registryState())).toBeNull();
    expect(runtime.productInstalled('magnus')).toBe(false);
    await state.refreshRegistry();
    expect(changed).toHaveBeenCalledOnce();
  });
});

describe('how it is read', () => {
  it('asks anonymously, with no bearer, cookie or redirect, under its own prefix', async () => {
    const { calls } = await boot(() => installed('oathweave'));
    const call = calls.find(({ url }) => url === INSTALLATION)!;
    expect(call.init).toMatchObject({ credentials: 'omit', redirect: 'error', cache: 'no-store' });
    expect(new Headers(call.init?.headers).has('authorization')).toBe(false);
  });
  it('does not hold the first paint for a slow Registry, and applies its late answer', async () => {
    vi.useFakeTimers();
    let answer!: (response: Response) => void;
    const slow = new Promise<Response>((resolve) => { answer = resolve; });
    vi.resetModules();
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => (String(input) === '/runtime.json' ? Response.json(runtimeJson(configured)) : slow)));
    const runtime = await import('./runtime');
    const state = await import('./registry');
    let painted = false;
    const started = runtime.initializeRuntime().then(() => { painted = true; });
    await vi.advanceTimersByTimeAsync(FIRST_PAINT_BUDGET_MS - 1);
    expect(painted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await started;
    expect(state.registryState().status).toBe('pending');
    expect(runtime.productInstalled('magnus')).toBe(true);
    answer(installed('oathweave'));
    await vi.advanceTimersByTimeAsync(0);
    expect(runtime.productInstalled('magnus')).toBe(false);
  });
  it('leaves the authorization portal alone: no request and no filtering', async () => {
    vi.stubGlobal('location', { origin: 'https://hive.example.com', pathname: '/auth/authorize', search: '' });
    const { runtime, state, calls } = await boot(() => installed('oathweave'));
    expect(calls.map(({ url }) => url)).toEqual(['/runtime.json']);
    expect(state.registryState().status).toBe('pending');
    expect(runtime.productInstalled('magnus')).toBe(true);
    expect(runtime.browserIdentity()).toBeDefined();
  });
  it('never asks in legacy recovery, which has no suite identity', async () => {
    vi.resetModules();
    const fetcher = vi.fn(async () => Response.json({ schema: 1, mode: 'legacy', products: {} }));
    vi.stubGlobal('fetch', fetcher);
    const runtime = await import('./runtime');
    await runtime.initializeRuntime();
    expect(fetcher).toHaveBeenCalledOnce();
    expect(runtime.productInstalled('magnus')).toBe(true);
  });
  it('a failed read never rejects', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))));
    await expect(readRegistryState(['oathweave'])).resolves.toEqual({ status: 'unavailable', reason: 'unreachable' });
  });
});

const entry = (id: string, extra: object = {}) => ({
  id,
  displayName: id,
  description: 'Synthetic product',
  links: { repository: 'https://example.com/repo', documentation: 'https://example.com/docs', license: 'https://example.com/license', licenseSpdx: 'Apache-2.0' },
  consoleSection: null,
  required: false,
  installed: true,
  dependencies: [],
  ...extra,
});

describe('the product catalog', () => {
  const route = (url: string) => {
    if (url === INSTALLATION) return installed('oathweave', 'emberpath', 'hivemem', 'ingress');
    if (url === '/api/registry/v1/products?installed=true')
      return Response.json({ schema: 1, products: ['oathweave', 'emberpath', 'hivemem', 'ingress'].map((id) => entry(id)) });
    if (url.endsWith('/emberpath/connection'))
      return Response.json({ id: 'emberpath', consolePath: null, browserPrefix: '/api/emberpath', nativeApis: { model: 'https://hive.example.com/v1' }, documentation: null });
    if (url.endsWith('/connection')) return new Response('', { status: 500 });
    return new Response('', { status: 404 });
  };
  async function catalog() {
    vi.resetModules();
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => (String(input) === '/runtime.json' ? Response.json(runtimeJson({ oathweave: '/api/oathweave', emberpath: '/api/emberpath' })) : route(String(input)))));
    const runtime = await import('./runtime');
    const state = await import('./registry');
    await runtime.initializeRuntime();
    return state.readRegistryCatalog(runtime.registryEntryPresented);
  }
  it('omits a registered console product that is not configured and keeps products with no section', async () => {
    expect((await catalog()).map((item) => item.product.id)).toEqual(['oathweave', 'emberpath', 'ingress']);
  });
  it('keeps the rest of the list when one connection fails', async () => {
    const items = await catalog();
    expect(items.find((item) => item.product.id === 'emberpath')?.connection?.nativeApis).toEqual({ model: 'https://hive.example.com/v1' });
    expect(items.find((item) => item.product.id === 'oathweave')?.connection).toBeNull();
  });
});

describe('the vendored browser contract', () => {
  it('drops private fields, so a version or host can never reach the console', () => {
    const product = registryProductSchema.parse(entry('emberpath', { kind: 'application', versions: [{ version: '1.0.0' }], installation: { inventoryHost: 'host-one', version: '1.0.0' } }));
    expect(Object.keys(product).sort()).toEqual(['consoleSection', 'dependencies', 'description', 'displayName', 'id', 'installed', 'links', 'required']);
    const connection = registryConnectionSchema.parse({ id: 'emberpath', consolePath: null, browserPrefix: null, nativeApis: {}, documentation: null, inventoryHost: 'host-one', internalEndpoints: { admin: 'https://emberpath:9443' } });
    expect(Object.keys(connection).sort()).toEqual(['browserPrefix', 'consolePath', 'documentation', 'id', 'nativeApis']);
  });
  it('accepts only plain HTTPS links, because the console renders them', () => {
    for (const url of ['javascript:alert(1)', 'http://hive.example.com', 'https://user:password@hive.example.com', 'https://hive.example.com/?token=fake', 'https://hive.example.com/#fragment', '/v1']) {
      expect(registryProductSchema.safeParse(entry('emberpath', { links: { repository: url, documentation: null, license: null, licenseSpdx: null } })).success).toBe(false);
      expect(registryConnectionSchema.safeParse({ id: 'emberpath', consolePath: null, browserPrefix: null, nativeApis: { model: url }, documentation: null }).success).toBe(false);
    }
  });
});

describe('product capabilities', () => {
  const connection = { id: 'magnus', consolePath: null, browserPrefix: '/api/magnus', nativeApis: {}, documentation: null };
  it('reads events.v1 and drops capabilities it does not know', () => {
    const parsed = registryConnectionSchema.parse({ ...connection, capabilities: { 'events.v1': { path: '/hive/events' }, 'future.v2': { x: 1 } } });
    expect(parsed.capabilities).toEqual({ 'events.v1': { path: '/hive/events' } });
    expect(registryProductSchema.parse(entry('magnus', { capabilities: { 'events.v1': { path: '/hive/events' } } })).capabilities).toEqual({ 'events.v1': { path: '/hive/events' } });
  });
  it('is optional', () => {
    expect(registryConnectionSchema.parse(connection).capabilities).toBeUndefined();
  });
  it('the contract refuses a feed path that is not same-origin', () => {
    // Contract 5: a path a browser would read as another host (`//host`, `/\host`) is refused too.
    for (const path of ['https://example.com/events', '/api/../oathweave', 'relative', '//example.com/events', '/\\example.com/events'])
      expect(registryConnectionSchema.safeParse({ ...connection, capabilities: { 'events.v1': { path } } }).success).toBe(false);
  });
  it('the catalog drops only an unusable capability, and keeps the product', () => {
    for (const capabilities of [{ 'events.v1': { path: 'https://example.com/events' } }, { 'events.v1': 'yes' }, 'all']) {
      const product = catalogProductSchema.parse(entry('magnus', { capabilities }));
      expect(product.id).toBe('magnus');
      expect(product.capabilities?.['events.v1']).toBeUndefined();
      const parsed = catalogConnectionSchema.parse({ ...connection, capabilities });
      expect(parsed.browserPrefix).toBe('/api/magnus');
      expect(parsed.capabilities?.['events.v1']).toBeUndefined();
    }
    expect(catalogConnectionSchema.parse({ ...connection, capabilities: { 'events.v1': { path: '/hive/events' } } }).capabilities).toEqual({ 'events.v1': { path: '/hive/events' } });
  });
  it('reads audit.v1, and an unusable one never costs the product its other capabilities', () => {
    const capabilities = { 'events.v1': { path: '/hive/events' }, 'audit.v1': { path: '/audit/export' } };
    expect(catalogConnectionSchema.parse({ ...connection, capabilities }).capabilities).toEqual(capabilities);
    for (const audit of [{ path: '//example.com/audit' }, { path: 'https://example.com/audit' }, 'yes']) {
      const parsed = catalogConnectionSchema.parse({ ...connection, capabilities: { ...capabilities, 'audit.v1': audit } });
      expect(parsed.capabilities).toEqual({ 'events.v1': { path: '/hive/events' } });
    }
  });
});

describe('the setup checklist on the installation', () => {
  const item = (id: string, status = 'pending', extra: Record<string, unknown> = {}) => ({
    id, title: `Step ${id}`, status, command: `./hive.sh setup done ${id}`, docs: 'deployment/FULL.md#setup-checklist', ...extra,
  });
  const withSetup = (setup: unknown) => Response.json({ schema: 1, id: 'lab-one', products: ['oathweave', 'emberpath', 'magnus'], setup });
  const UPDATED = '2026-11-12T10:00:00Z';

  it('is null when the Registry records none, as an older Registry does', async () => {
    const { state } = await boot(() => installed('oathweave'));
    expect(state.registrySetup(state.registryState())).toBeNull();
    expect(state.pendingSetupItems(state.registryState())).toEqual([]);
  });
  it('keeps every item, known or not, and lists the pending ones', async () => {
    const { state } = await boot(() => withSetup({ items: [item('magnus-agent-enrolled', 'pending', { product: 'magnus', check: 'magnus.agent' }), item('first-admin', 'done'), item('some-future-step', 'pending', { check: 'future.probe' })], updatedAt: UPDATED }));
    expect(state.registrySetup(state.registryState())?.items.map((entry) => entry.id)).toEqual(['magnus-agent-enrolled', 'first-admin', 'some-future-step']);
    expect(state.pendingSetupItems(state.registryState()).map((entry) => entry.id)).toEqual(['magnus-agent-enrolled', 'some-future-step']);
  });
  it('drops an item it cannot read, and keeps the rest', async () => {
    const { state } = await boot(() => withSetup({ items: [item('first-admin'), item('Bad ID'), item('certificate-renewal', 'someday'), item('docs-elsewhere', 'pending', { docs: 'https://docs.example.com/x' })], updatedAt: UPDATED }));
    expect(state.registrySetup(state.registryState())?.items.map((entry) => entry.id)).toEqual(['first-admin']);
  });
  it('never lets a checklist it cannot read cost the installation', async () => {
    for (const setup of [{ items: 'none', updatedAt: UPDATED }, { items: [] }, 'pending', null]) {
      const { runtime, state } = await boot(() => withSetup(setup));
      expect(state.registryState()).toMatchObject({ status: 'ready', setup: null });
      expect(runtime.productInstalled('magnus')).toBe(true);
    }
  });
  it('tells the shell when the checklist changes, and only then', async () => {
    let status = 'pending';
    const { state } = await boot(() => withSetup({ items: [item('first-admin', status)], updatedAt: UPDATED }));
    const changed = vi.fn();
    state.subscribeRegistry(changed);
    await state.refreshRegistry();
    expect(changed).not.toHaveBeenCalled();
    status = 'done';
    await state.refreshRegistry();
    expect(changed).toHaveBeenCalledOnce();
    expect(state.pendingSetupItems(state.registryState())).toEqual([]);
  });
});

describe('the signed-in inventory read', () => {
  const registryProduct = (capabilities?: Record<string, unknown>) => ({
    id: 'hive-registry', displayName: 'Hive Registry', description: 'Install catalog and lookup API.',
    links: { repository: null, documentation: null, license: null, licenseSpdx: null },
    consoleSection: null, required: true, installed: true, dependencies: [], ...(capabilities ? { capabilities } : {}),
  });
  async function bootWith(product: () => Response) {
    vi.resetModules();
    const calls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      calls.push(url);
      if (url === '/runtime.json') return Response.json(runtimeJson(configured));
      if (url === INSTALLATION) return installed('hive-registry', 'oathweave', 'emberpath', 'magnus');
      if (url === '/api/registry/v1/products/hive-registry') return product();
      return new Response('', { status: 404 });
    }));
    const runtime = await import('./runtime');
    const state = await import('./registry');
    const transport = await import('./transport');
    const availability = await import('../modules/software/availability');
    await runtime.initializeRuntime();
    return { runtime, state, transport, availability, calls };
  }

  it('is off until the Registry announces it, and runtime.json never needs to name it', async () => {
    const { runtime, transport, availability } = await bootWith(() => Response.json(registryProduct({ 'events.v1': { path: '/v1/events' } })));
    await expect(availability.inventoryAvailable()).resolves.toBe(false);
    expect(runtime.productEnabled('hive-registry')).toBe(false);
    expect(transport.productPrefix('hive-registry')).toBeUndefined();
    expect(runtime.browserClientIds()).not.toContain('hivexui-registry');
  });
  it('enables the Registry sign-in with its fixed client and prefix once announced', async () => {
    const { runtime, transport, availability, calls } = await bootWith(() => Response.json(registryProduct({ 'inventory.v1': { path: '/v1/inventory' } })));
    await expect(availability.inventoryAvailable()).resolves.toBe(true);
    expect(runtime.productEnabled('hive-registry')).toBe(true);
    expect(transport.productPrefix('hive-registry')).toBe('/api/registry');
    expect(runtime.browserClientIds()).toContain('hivexui-registry');
    // Asked once per page load.
    await availability.inventoryAvailable();
    expect(calls.filter((url) => url === '/api/registry/v1/products/hive-registry')).toHaveLength(1);
  });
  it('ignores an announced path other than the one the ingress forwards', async () => {
    const { availability } = await bootWith(() => Response.json(registryProduct({ 'inventory.v1': { path: '/v1/products' } })));
    await expect(availability.inventoryAvailable()).resolves.toBe(false);
  });
  it('asks again after a failed read', async () => {
    let answer = (): Response => new Response('', { status: 503 });
    const { availability, calls } = await bootWith(() => answer());
    await expect(availability.inventoryAvailable()).resolves.toBe(false);
    answer = () => Response.json(registryProduct({ 'inventory.v1': { path: '/v1/inventory' } }));
    await expect(availability.inventoryAvailable()).resolves.toBe(true);
    expect(calls.filter((url) => url === '/api/registry/v1/products/hive-registry')).toHaveLength(2);
  });
});
