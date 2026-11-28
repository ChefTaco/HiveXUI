// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mount, settle, stubBrowser, type Mounted } from '../magnus/test-dom';
import { createSignaturesApi, type SignatureOverview } from './signatures-api';
import { Signatures } from './signatures';

const key = (fill: string) => fill.repeat(43).slice(0, 43);
const digest = (fill: string) => fill.repeat(64);
const overview: SignatureOverview = {
  requireSignedReleases: true,
  publisherKeys: [
    { keyId: 'publisher-2026', publicKey: key('A'), revocation: { reason: 'Synthetic key compromise', revokedAt: '2026-11-20T00:00:00.000Z' } },
    { keyId: 'publisher-2027', publicKey: key('B'), revocation: null },
  ],
  revocationKeys: [{ keyId: 'revocations-2026', publicKey: key('C') }],
  revocations: {
    sequence: 3, issuedAt: '2026-11-20T00:00:00.000Z', expiresAt: '2026-12-20T00:00:00.000Z', expired: false,
    signatureKeyId: 'revocations-2026', payloadSha256: digest('d'), publishedAt: '2026-11-20T00:01:00.000Z',
    keys: [{ keyId: 'publisher-2026', publicKey: key('A'), reason: 'Synthetic key compromise', revokedAt: '2026-11-20T00:00:00.000Z' }],
    releases: [{ slug: 'incident', version: '1.0.0', sha256: digest('e'), reason: 'Synthetic incident', revokedAt: '2026-11-20T00:00:00.000Z' }],
  },
  releases: [
    { slug: 'steady', version: '2.0.0', sha256: digest('a'), createdAt: '2026-11-21T00:00:00.000Z', channels: ['stable'], signatureKeyId: 'publisher-2027', status: 'verified' },
    { slug: 'legacy', version: '1.0.0', sha256: digest('b'), createdAt: '2026-11-19T00:00:00.000Z', channels: ['stable'], signatureKeyId: 'publisher-2026', status: 'revoked_key' },
    { slug: 'incident', version: '1.0.0', sha256: digest('e'), createdAt: '2026-11-18T00:00:00.000Z', channels: [], signatureKeyId: 'publisher-2026', status: 'revoked' },
    { slug: 'draft', version: '0.1.0', sha256: digest('c'), createdAt: '2026-11-17T00:00:00.000Z', channels: [], signatureKeyId: null, status: 'unsigned' },
  ],
  releasesTruncated: false,
  log: { size: 12, headHash: digest('f'), signedAt: '2026-11-21T00:00:00.000Z', logKey: { keyId: 'log-0123456789abcdef', publicKey: key('D') }, signature: 'S'.repeat(86) },
};

let view: Mounted | undefined;
afterEach(async () => {
  await view?.unmount();
  view = undefined;
});
const text = () => document.body.textContent ?? '';
const answer = (routes: Record<string, () => Response>) => vi.fn<typeof fetch>(async (input) => {
  const path = String(input).replace(/^\/api\/skills/, '');
  const route = routes[path];
  return route ? route() : Response.json({ error: { code: 'not_found', message: 'Not found' } }, { status: 404 });
});

describe('the signatures screen', () => {
  it('reads the overview through the registry and checks it against the contract', async () => {
    const send = answer({ '/auth/me': () => Response.json({ username: 'admin', isAdmin: true }), '/admin/signatures': () => Response.json(overview) });
    const api = createSignaturesApi(send);
    expect((await api.overview()).log.size).toBe(12);
    expect(send.mock.calls.map((call) => call[0])).toEqual(['/api/skills/admin/signatures']);
    // A field the registry does not send, or a status it does not know, is a contract mismatch.
    const drifted = createSignaturesApi(answer({ '/admin/signatures': () => Response.json({ ...overview, extra: true }) }));
    await expect(drifted.overview()).rejects.toThrow();
    const unknown = createSignaturesApi(answer({ '/admin/signatures': () => Response.json({ ...overview, releases: [{ ...overview.releases[0], status: 'trusted' }] }) }));
    await expect(unknown.overview()).rejects.toThrow();
  });

  it('shows keys, releases needing attention, the revocation list and the log head', async () => {
    stubBrowser();
    const api = createSignaturesApi(answer({ '/auth/me': () => Response.json({ username: 'admin', isAdmin: true }), '/admin/signatures': () => Response.json(overview) }));
    view = await mount(<Signatures api={api} />);
    await settle();
    expect(text()).toContain('Signatures and keys');
    // Releases needing attention by default: the verified one is hidden.
    const releases = document.querySelector('[aria-label="Release signatures"]')!.textContent!;
    expect(releases).toContain('Key revoked');
    expect(releases).toContain('Revoked');
    expect(releases).toContain('Unsigned');
    expect(releases).not.toContain('steady');
    expect(text()).toContain('Synthetic key compromise');
    expect(document.querySelector('[aria-label="Revoked releases"]')!.textContent).toContain('Synthetic incident');
    expect(document.querySelector('[aria-label="Revocation authority keys"]')!.textContent).toContain('revocations-2026');
    expect(text()).toContain('#3');
    expect(text()).toContain(`12:${digest('f')}`);
    expect(text()).toContain(key('D'));
  });

  it('is shown to registry administrators only, as the registry API is', async () => {
    stubBrowser();
    const send = answer({ '/auth/me': () => Response.json({ username: 'viewer', isAdmin: false }), '/admin/signatures': () => Response.json(overview) });
    view = await mount(<Signatures api={createSignaturesApi(send)} />);
    await settle();
    expect(text()).toContain('Registry administrator access is required');
    // The overview is never requested.
    expect(send.mock.calls.map((call) => call[0])).toEqual(['/api/skills/auth/me']);
    await view.unmount();
    // A registry that refuses the read is shown the same way.
    view = await mount(<Signatures api={createSignaturesApi(answer({ '/auth/me': () => Response.json({ username: 'admin', isAdmin: true }), '/admin/signatures': () => Response.json({ error: { code: 'forbidden', message: 'Local administrator access is required' } }, { status: 403 }) }))} />);
    await settle();
    expect(text()).toContain('Registry administrator access is required');
    expect(text()).not.toContain(key('D'));
  });

  it('explains an older registry, an expired list and a missing list', async () => {
    stubBrowser();
    view = await mount(<Signatures api={createSignaturesApi(answer({ '/auth/me': () => Response.json({ username: 'admin', isAdmin: true }) }))} />);
    await settle();
    expect(text()).toContain('This registry does not report signatures yet');
    await view.unmount();
    const expired = { ...overview, revocations: { ...overview.revocations!, expired: true } };
    view = await mount(<Signatures api={createSignaturesApi(answer({ '/auth/me': () => Response.json({ username: 'admin', isAdmin: true }), '/admin/signatures': () => Response.json(expired) }))} />);
    await settle();
    expect(text()).toContain('This revocation list has expired');
    await view.unmount();
    const none = { ...overview, revocations: null, releases: overview.releases.filter((release) => release.status === 'verified') };
    view = await mount(<Signatures api={createSignaturesApi(answer({ '/auth/me': () => Response.json({ username: 'admin', isAdmin: true }), '/admin/signatures': () => Response.json(none) }))} />);
    await settle();
    expect(text()).toContain('No revocation list has been published.');
    expect(text()).toContain('Every release is signed by a pinned, unrevoked key');
  });
});
