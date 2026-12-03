import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const runtimeJson = {
  schema: 1,
  products: { oathweave: '/api/oathweave' },
  identity: { issuer: 'https://hive.example.com/api/oathweave', apiPrefix: '/api/oathweave', clients: { oathweave: 'hivexui-oathweave' } },
};
async function overview(registry: () => Response, runtime: object = runtimeJson) {
  vi.resetModules();
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => (String(input) === '/runtime.json' ? Response.json(runtime) : registry())));
  await (await import('../../lib/runtime')).initializeRuntime();
  const { default: SuiteOverview } = await import('./index');
  return renderToStaticMarkup(<SuiteOverview />);
}

beforeEach(() => vi.stubGlobal('location', { origin: 'https://hive.example.com', pathname: '/', search: '' }));
afterEach(() => vi.unstubAllGlobals());

describe('the Hive overview', () => {
  it('warns without blocking when the Registry is unreachable', async () => {
    const page = await overview(() => new Response('API unavailable', { status: 404 }));
    expect(page).toContain('warning-banner');
    expect(page).toContain('The Hive Registry is not answering');
    expect(page).toContain('Installation overview');
    expect(page).not.toContain('Installed products');
  });
  it('shows the installation ID and no warning when it answers', async () => {
    const page = await overview(() => Response.json({ schema: 1, id: 'lab-one', products: ['oathweave'] }));
    expect(page).toContain('lab-one');
    expect(page).not.toContain('warning-banner');
    expect(page).toContain('Installed products');
  });
  it('has one form: a runtime without Oathweave sign-in gets no overview of the retired native status API', async () => {
    const page = await overview(() => new Response('unused', { status: 404 }), { schema: 1, mode: 'legacy', products: { emberpath: '/api/emberpath' } });
    expect(page).toContain('Installation overview');
    expect(page).not.toContain('native status API');
    expect(page).not.toContain('Open native');
    expect(page).not.toContain('Public endpoint');
    expect(page).not.toContain('Skills registry');
  });
});
