import { describe, expect, it, vi } from 'vitest';
import { proserAppUrl, readProserStatus, sameOriginPrefix } from './proser';
import { registryConnectionSchema } from '@contracts/hive-registry/browser';
import type { RegistryConnection } from './registry';

const connection = (overrides: Partial<RegistryConnection> = {}): RegistryConnection => ({
  id: 'proser',
  consolePath: null,
  browserPrefix: '/api/proser',
  nativeApis: { web: 'https://proser.example.com' },
  documentation: null,
  ...overrides,
});
const readiness = (ready: boolean, components: Record<string, string>) => ({ success: ready, data: { ready, components } });

describe('Proser status', () => {
  it('links out to the web app the Registry names, and to nothing else', () => {
    expect(proserAppUrl(connection())).toBe('https://proser.example.com');
    expect(proserAppUrl(connection({ nativeApis: {} }))).toBeNull();
    expect(proserAppUrl(null)).toBeNull();
  });
  it('asks nothing without a same-origin route, so the browser never calls Proser itself', async () => {
    const request = vi.fn<typeof fetch>();
    expect(await readProserStatus(connection({ browserPrefix: null }), request)).toEqual({ state: 'listed' });
    expect(await readProserStatus(null, request)).toEqual({ state: 'listed' });
    expect(request).not.toHaveBeenCalled();
  });
  it('treats a protocol-relative prefix as no route and never fetches another origin', async () => {
    const request = vi.fn<typeof fetch>();
    for (const browserPrefix of ['//evil.example', '//evil.example/api', '///evil.example', '/\\evil.example', 'api/proser', 'https://evil.example']) {
      expect(sameOriginPrefix(browserPrefix)).toBeNull();
      expect(await readProserStatus(connection({ browserPrefix }), request)).toEqual({ state: 'listed' });
    }
    expect(request).not.toHaveBeenCalled();
    expect(sameOriginPrefix('/api/proser/')).toBe('/api/proser/');
    // Registry contract 5 refuses a leading // or /\ too; the card keeps its own check for any other source.
    for (const browserPrefix of ['//evil.example', '/\\evil.example']) expect(registryConnectionSchema.safeParse({ ...connection(), browserPrefix }).success).toBe(false);
  });
  it('reads readiness anonymously through the ingress prefix', async () => {
    const request = vi.fn<typeof fetch>(async () => Response.json(readiness(true, { database: 'ready', redis: 'healthy', workers: 'disabled' })));
    const status = await readProserStatus(connection(), request);
    expect(status.state).toBe('ready');
    const [url, init] = request.mock.calls[0]!;
    expect(url).toBe('/api/proser/api/readiness');
    expect(init?.credentials).toBe('omit');
    expect(init?.redirect).toBe('error');
    expect(new Headers(init?.headers).has('Authorization')).toBe(false);
  });
  it('names the components a 503 says are waiting', async () => {
    const request = vi.fn<typeof fetch>(async () => Response.json(readiness(false, { database: 'ready', workers: 'unavailable', publicationFonts: 'unavailable' }), { status: 503 }));
    expect(await readProserStatus(connection(), request)).toMatchObject({ state: 'not-ready', waiting: ['publicationFonts', 'workers'] });
  });
  it('never counts a page served in its place, or a failure, as ready', async () => {
    const html = vi.fn<typeof fetch>(async () => new Response('<!doctype html><title>UI</title>', { status: 200, headers: { 'Content-Type': 'text/html' } }));
    expect(await readProserStatus(connection(), html)).toEqual({ state: 'unavailable', reason: 'malformed' });
    const missing = vi.fn<typeof fetch>(async () => new Response('Not found', { status: 404 }));
    expect(await readProserStatus(connection(), missing)).toEqual({ state: 'unavailable', reason: 'unreachable' });
    const offline = vi.fn<typeof fetch>(async () => { throw new TypeError('network'); });
    expect(await readProserStatus(connection(), offline)).toEqual({ state: 'unavailable', reason: 'unreachable' });
    const inconsistent = vi.fn<typeof fetch>(async () => Response.json(readiness(true, { database: 'unavailable' })));
    expect(await readProserStatus(connection(), inconsistent)).toMatchObject({ state: 'not-ready', waiting: ['database'] });
  });
});
