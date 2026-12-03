// The setup checklist says what is still unfinished on an installation, so it is read as the
// signed-in administrator. A Registry that keeps it for signed-in readers omits it from the
// anonymous answer; one from before that still includes it there and refuses the browser's token on
// this path. The console works against both, and needs no checklist before sign-in.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Product } from './transport';

const INSTALLATION = '/api/registry/v1/installation';
const REGISTRY_PRODUCT = '/api/registry/v1/products/hive-registry';
const UPDATED = '2026-11-12T10:00:00Z';
const configured: Partial<Record<Product, string>> = { oathweave: '/api/oathweave', emberpath: '/api/emberpath', magnus: '/api/magnus' };
const runtimeJson = {
  schema: 1,
  products: configured,
  identity: {
    issuer: 'https://hive.example.com/api/oathweave',
    apiPrefix: '/api/oathweave',
    clients: Object.fromEntries(Object.keys(configured).map((name) => [name, `hivexui-${name}`])),
  },
};
const item = (id: string, status = 'pending') => ({ id, title: `Step ${id}`, status, command: `./hive.sh setup done ${id}`, docs: 'deployment/FULL.md#setup-checklist' });
const checklist = (...items: unknown[]) => ({ items, updatedAt: UPDATED });
const installation = (setup?: unknown, id = 'lab-one') => Response.json({ schema: 1, id, products: ['hive-registry', 'oathweave', 'emberpath', 'magnus'], ...(setup ? { setup } : {}) });
const registryProduct = (capabilities: Record<string, unknown>) => Response.json({
  id: 'hive-registry', displayName: 'Hive Registry', description: 'Install catalog and lookup API.',
  links: { repository: null, documentation: null, license: null, licenseSpdx: null },
  consoleSection: null, required: true, installed: true, dependencies: [], capabilities,
});

interface Registry {
  /** The installation answer for a request without a token. */
  anonymous: () => Response;
  /** The installation answer for a request that carries the signed-in person's token. */
  signedIn: () => Response | Promise<Response>;
  announcesSignIn?: boolean;
}
/** The Registry after the change: the checklist only for a signed-in reader. */
const signedInOnly = (setup: () => unknown): Registry => ({ anonymous: () => installation(), signedIn: () => installation(setup()) });
/** The Registry before it: the checklist for anyone, and no browser token accepted on this path. */
const anonymousToo = (setup: () => unknown): Registry => ({
  anonymous: () => installation(setup()),
  signedIn: () => Response.json({ error: { code: 'invalid_credential', message: 'Registry credential was not accepted' } }, { status: 401 }),
});

async function boot(registry: Registry) {
  vi.resetModules();
  const calls: Array<{ url: string; signedIn: boolean }> = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const authorization = new Headers(init?.headers).get('authorization');
    calls.push({ url, signedIn: !!authorization });
    if (url === '/runtime.json') return Response.json(runtimeJson);
    if (url === REGISTRY_PRODUCT) return registryProduct(registry.announcesSignIn === false ? {} : { 'inventory.v1': { path: '/v1/inventory' } });
    if (url === INSTALLATION) return authorization ? registry.signedIn() : registry.anonymous();
    return new Response('', { status: 404 });
  }));
  const runtime = await import('./runtime');
  const state = await import('./registry');
  const transport = await import('./transport');
  await runtime.initializeRuntime();
  // Stands in for the Oathweave sign-in: the Registry token is in memory, as after an authorization.
  transport.setAccessProvider(async (product) => {
    if (product === 'hive-registry') transport.rememberAccess(product, 'obviously-fake-registry-token', Date.now() + 60_000);
  });
  transport.setUnauthorizedHandler(undefined);
  const signedInReads = () => calls.filter((call) => call.url === INSTALLATION && call.signedIn).length;
  const pending = () => state.pendingSetupItems(state.registryState()).map((entry) => entry.id);
  return { runtime, state, transport, calls, signedInReads, pending };
}

beforeEach(() => vi.stubGlobal('location', { origin: 'https://hive.example.com', pathname: '/', search: '' }));
afterEach(() => vi.unstubAllGlobals());

describe('the setup checklist, read as the signed-in person', () => {
  it('needs no checklist before sign-in: the sections and the sign-in screen work without one', async () => {
    const { runtime, state, signedInReads, pending } = await boot(signedInOnly(() => checklist(item('first-admin'))));
    expect(state.registryState()).toMatchObject({ status: 'ready', installationId: 'lab-one', setup: null });
    expect(pending()).toEqual([]);
    for (const name of ['oathweave', 'emberpath', 'magnus'] as const) expect(runtime.productInstalled(name)).toBe(true);
    // Nothing asks Oathweave for a Registry token before someone is signed in.
    expect(signedInReads()).toBe(0);
    expect(runtime.productEnabled('hive-registry')).toBe(false);
  });

  it('reads the checklist with the Registry sign-in once signed in, and keeps it current', async () => {
    let status = 'pending';
    const { runtime, state, calls, signedInReads, pending } = await boot(signedInOnly(() => checklist(item('first-admin', status), item('certificate-renewal'))));
    const changed = vi.fn();
    state.subscribeRegistry(changed);
    await runtime.readRegistrySetupSignedIn();
    expect(pending()).toEqual(['first-admin', 'certificate-renewal']);
    expect(changed).toHaveBeenCalledOnce();
    expect(runtime.browserClientIds()).toContain('hivexui-registry');
    expect(calls.filter((call) => call.url === INSTALLATION).at(-1)).toEqual({ url: INSTALLATION, signedIn: true });
    // Turning it on again asks nothing; a refresh reads the list again.
    await runtime.readRegistrySetupSignedIn();
    expect(signedInReads()).toBe(1);
    status = 'done';
    await state.refreshRegistry();
    expect(pending()).toEqual(['certificate-renewal']);
    expect(signedInReads()).toBe(2);
  });

  it('uses the anonymous checklist of a Registry from before the change, and sends it no token', async () => {
    const { runtime, state, signedInReads, pending } = await boot(anonymousToo(() => checklist(item('first-admin'))));
    expect(pending()).toEqual(['first-admin']);
    await runtime.readRegistrySetupSignedIn();
    await state.refreshRegistry();
    expect(pending()).toEqual(['first-admin']);
    expect(signedInReads()).toBe(0);
  });

  it('asks a Registry that refuses the token once, and stays usable without a checklist', async () => {
    const { runtime, state, signedInReads, pending } = await boot(anonymousToo(() => undefined));
    await runtime.readRegistrySetupSignedIn();
    await state.refreshRegistry();
    await state.refreshRegistry();
    expect(signedInReads()).toBe(1);
    expect(state.registryState()).toMatchObject({ status: 'ready', setup: null });
    expect(pending()).toEqual([]);
    expect(runtime.productInstalled('magnus')).toBe(true);
  });

  it('asks nothing of a Registry that announces no sign-in', async () => {
    const { runtime, signedInReads, pending } = await boot({ ...signedInOnly(() => checklist(item('first-admin'))), announcesSignIn: false });
    await runtime.readRegistrySetupSignedIn();
    expect(signedInReads()).toBe(0);
    expect(pending()).toEqual([]);
    expect(runtime.productEnabled('hive-registry')).toBe(false);
  });

  it('keeps the last checklist and the installation when a later signed-in read fails', async () => {
    let answer: () => Response | Promise<Response> = () => installation(checklist(item('first-admin')));
    const { runtime, state, pending } = await boot({ anonymous: () => installation(), signedIn: () => answer() });
    await runtime.readRegistrySetupSignedIn();
    expect(pending()).toEqual(['first-admin']);
    for (const failure of [() => new Response('Bad gateway', { status: 502 }), () => Promise.reject(new TypeError('Failed to fetch')), () => new Response('not json'), () => installation(checklist(item('other-step')), 'another-installation')]) {
      answer = failure;
      await state.refreshRegistry();
      expect(pending()).toEqual(['first-admin']);
      expect(state.registryState().status).toBe('ready');
    }
  });

  it('forgets the checklist at sign-out and reads none until the next sign-in', async () => {
    const { runtime, state, transport, signedInReads, pending } = await boot(signedInOnly(() => checklist(item('first-admin'))));
    await runtime.readRegistrySetupSignedIn();
    expect(pending()).toEqual(['first-admin']);
    const changed = vi.fn();
    state.subscribeRegistry(changed);
    transport.clearAccess();
    expect(pending()).toEqual([]);
    expect(changed).toHaveBeenCalledOnce();
    await state.refreshRegistry();
    expect(pending()).toEqual([]);
    expect(signedInReads()).toBe(1);
    // The next person to sign in gets their own read.
    await runtime.readRegistrySetupSignedIn();
    expect(pending()).toEqual(['first-admin']);
    expect(signedInReads()).toBe(2);
  });

  it('drops an answer that arrives after sign-out', async () => {
    let release!: (response: Response) => void;
    const { runtime, transport, pending } = await boot({ anonymous: () => installation(), signedIn: () => new Promise<Response>((resolve) => { release = resolve; }) });
    const reading = runtime.readRegistrySetupSignedIn();
    await vi.waitFor(() => expect(release).toBeDefined());
    transport.clearAccess();
    release(installation(checklist(item('first-admin'))));
    await reading;
    expect(pending()).toEqual([]);
  });
});
