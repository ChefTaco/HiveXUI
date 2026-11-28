// @vitest-environment jsdom
// Uploading a release: the raw archive with its progress, a cancel, and the checks before sending.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { button, click, mount, settle, stubBrowser, type, type Mounted } from '../magnus/test-dom';
import SkillsModule from './index';

const { registry } = vi.hoisted(() => ({ registry: {} as Record<string, ReturnType<typeof vi.fn>> }));
vi.mock('../../lib/runtime', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../lib/runtime')>()), productEnabled: () => true, browserIdentity: () => null }));
vi.mock('./api', async (importOriginal) => ({ ...(await importOriginal<typeof import('./api')>()), skillsApi: registry }));

const skill = { slug: 'demo', name: 'Demo', description: 'A demo skill', homepage: null, enabled: true, createdAt: '2026-11-01T00:00:00Z', updatedAt: '2026-11-01T00:00:00Z' };
const gzip = new Uint8Array([0x1f, 0x8b, 8, 0, 1, 2, 3, 4]);
const digest = async (bytes: Uint8Array<ArrayBuffer>) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))).map((value) => value.toString(16).padStart(2, '0')).join('');
let finish: (() => void) | undefined;
let installed = '1.11.1';

beforeEach(() => {
  stubBrowser();
  finish = undefined;
  installed = '1.11.1';
  const empty = async () => [];
  Object.assign(registry, {
    catalog: vi.fn(async () => [skill]),
    me: vi.fn(async () => ({ username: 'admin', isAdmin: true })),
    skills: vi.fn(async () => [skill]),
    channels: vi.fn(empty),
    targets: vi.fn(empty),
    receipts: vi.fn(empty),
    deployments: vi.fn(empty),
    audit: vi.fn(empty),
    deploymentCapabilities: vi.fn(async () => { throw new Error('not here'); }),
    updates: vi.fn(async () => ({ enabled: true, installed })),
    releases: vi.fn(empty),
    upload: vi.fn(async (_slug: string, body: { archiveBase64: string }) => ({ skillSlug: 'demo', version: '1.0.0', sha256: await digest(Uint8Array.from(atob(body.archiveBase64), (c) => c.charCodeAt(0))), notes: null, createdAt: '2026-11-28T00:00:00Z' })),
    uploadArchive: vi.fn(async (_slug: string, archive: Blob, _fields: unknown, options: { onProgress: (sent: number, total: number | null) => void; signal: AbortSignal }) => {
      options.onProgress(3, archive.size);
      await new Promise<void>((resolve, reject) => {
        finish = resolve;
        options.signal.addEventListener('abort', () => reject(new DOMException('cancelled', 'AbortError')));
      });
      return { skillSlug: 'demo', version: '1.0.0', sha256: await digest(new Uint8Array(await archive.arrayBuffer())), notes: null, createdAt: '2026-11-28T00:00:00Z' };
    }),
  });
});
let view: Mounted | undefined;
afterEach(async () => {
  await view?.unmount();
  view = undefined;
});

async function open() {
  view = await mount(<SkillsModule currentUser={{ id: 'admin', username: 'admin', permissions: ['hiveskills:write'] }} />);
  await settle(20);
  await click(button('Open demo'));
  await settle(10);
}
const field = (label: string) => [...document.querySelectorAll('label')].find((item) => item.querySelector('.field-label')?.textContent?.startsWith(label))?.querySelector('input, textarea');
async function choose(bytes: Uint8Array<ArrayBuffer>, name = 'demo-1.0.0.tar.gz', size?: number) {
  const input = field('Archive') as HTMLInputElement;
  const file = new File([bytes], name, { type: 'application/gzip' });
  if (size !== undefined) Object.defineProperty(file, 'size', { value: size });
  Object.defineProperty(input, 'files', { value: [file], configurable: true });
  await act(async () => {
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
}

describe('HiveSkills release upload', () => {
  it('sends the raw archive, shows its progress and checks the stored digest', async () => {
    await open();
    expect(document.body.textContent).toContain('Archive (.tar.gz, up to 50 MiB)');
    await type(field('Version'), '1.0.0');
    await type(field('Release notes'), 'First release');
    await choose(gzip);
    await click(button('Upload release'));
    await settle(10);
    expect(registry.uploadArchive).toHaveBeenCalledTimes(1);
    expect(registry.uploadArchive!.mock.calls[0]![2]).toEqual({ version: '1.0.0', notes: 'First release', minHermesVersion: '', maxHermesVersion: '' });
    expect(registry.upload).not.toHaveBeenCalled();
    const bar = document.querySelector<HTMLProgressElement>('progress[aria-label="Upload progress"]');
    expect(bar?.value).toBe(3);
    expect(bar?.max).toBe(gzip.length);
    await act(async () => finish?.());
    await settle(20);
    expect(document.querySelector('progress')).toBeNull();
    expect(document.querySelector('[role="status"]')?.textContent).toBe('Immutable release stored; review the digest before promotion.');
  });

  it('cancels an upload in flight and says so', async () => {
    await open();
    await type(field('Version'), '1.0.0');
    await choose(gzip);
    await click(button('Upload release'));
    await settle(10);
    await click(button('Cancel upload'));
    await settle(10);
    expect(document.querySelector('[role="alert"]')?.textContent).toContain('Upload cancelled.');
    expect(document.querySelector('progress')).toBeNull();
  });

  it('refuses a file that is not gzip, or half a signature, before sending anything', async () => {
    await open();
    await type(field('Version'), '1.0.0');
    await choose(new TextEncoder().encode('not an archive'), 'notes.txt');
    await click(button('Upload release'));
    await settle(10);
    expect(document.querySelector('[role="alert"]')?.textContent).toBe('This file is not a gzip archive. Choose the release as a .tar.gz file.');
    await choose(gzip);
    await type(field('Publisher key ID'), 'release-key');
    await click(button('Upload release'));
    await settle(10);
    expect(document.querySelector('[role="alert"]')?.textContent).toBe('Enter both the publisher key ID and the signature, or neither.');
    expect(registry.uploadArchive).not.toHaveBeenCalled();
  });

  it('sends release notes too long for a query string as a JSON upload', async () => {
    await open();
    await type(field('Version'), '1.0.0');
    await type(field('Release notes'), 'é'.repeat(3000));
    await choose(gzip);
    await click(button('Upload release'));
    await settle(20);
    expect(registry.uploadArchive).not.toHaveBeenCalled();
    expect(registry.upload).toHaveBeenCalledTimes(1);
    expect((registry.upload!.mock.calls[0]![1] as { notes: string }).notes).toHaveLength(3000);
    expect(document.querySelector('[role="status"]')?.textContent).toBe('Immutable release stored; review the digest before promotion.');
  });

  it('says to shorten long notes when the archive is too large for a JSON upload', async () => {
    await open();
    await type(field('Version'), '1.0.0');
    await type(field('Release notes'), 'é'.repeat(3000));
    await choose(gzip, 'demo-1.0.0.tar.gz', 49 * 1024 * 1024);
    await click(button('Upload release'));
    await settle(10);
    expect(document.querySelector('[role="alert"]')?.textContent).toBe('These release notes are too long to send with an archive over 48 MiB. Shorten the notes, or the archive to 48 MiB or less.');
    expect(registry.uploadArchive).not.toHaveBeenCalled();
    expect(registry.upload).not.toHaveBeenCalled();
  });

  it('keeps the JSON upload for a registry older than HiveSkills 1.10.0', async () => {
    installed = '1.9.1';
    await open();
    expect(document.body.textContent).toContain('Archive (.tar.gz, up to 48 MiB)');
    await type(field('Version'), '1.0.0');
    await choose(gzip);
    await click(button('Upload release'));
    await settle(20);
    expect(registry.uploadArchive).not.toHaveBeenCalled();
    expect(registry.upload).toHaveBeenCalledTimes(1);
    expect(document.querySelector('[role="status"]')?.textContent).toBe('Immutable release stored; review the digest before promotion.');
  });
});
