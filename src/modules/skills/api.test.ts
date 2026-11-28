import { describe, it, expect, vi } from 'vitest';
import { archiveQuery, createSkillsApi, MAX_ARCHIVE_BYTES, MAX_ARCHIVE_QUERY } from './api';
import { rawUploads } from './index';
describe('generated registry contract client', () => {
  it('uses the direct resource API and preserves immutable upload bytes', async () => {
    const release = {
      skillSlug: 'fixture',
      version: '1.0.0',
      sha256: 'a'.repeat(64),
      notes: null,
      createdAt: '2026-01-01T00:00:00Z',
      archivePath: '/opt/private/archive.tgz',
    };
    const send = vi
      .fn<typeof fetch>()
      .mockResolvedValue(Response.json(release));
    const result = await createSkillsApi(send).upload('fixture', {
      version: '1.0.0',
      archiveBase64: 'ZmFrZS1maXh0dXJl',
    });
    expect(send.mock.calls[0]?.[0]).toBe(
      '/api/skills/admin/skills/fixture/releases',
    );
    expect(send.mock.calls[0]?.[1]?.method).toBe('POST');
    expect(
      JSON.parse(String(send.mock.calls[0]?.[1]?.body)).archiveBase64,
    ).toBe('ZmFrZS1maXh0dXJl');
    expect(result).not.toHaveProperty('archivePath');
  });
  it('rejects malformed response digests and propagates owner authorization failures', async () => {
    const send = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json([
        {
          skillSlug: 'fixture',
          version: '1.0.0',
          sha256: 'invalid',
          notes: null,
          createdAt: '2026-01-01',
        },
      ]),
    );
    await expect(createSkillsApi(send).releases('fixture')).rejects.toThrow();
    send.mockResolvedValue(
      Response.json({ error: 'Permission required' }, { status: 403 }),
    );
    await expect(createSkillsApi(send).skills()).rejects.toThrow(
      'Permission required',
    );
  });
  it('keeps enrollment credentials in the one response and never rewrites a target identity', async () => {
    const send = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({
        target: 'fixture-target',
        token: 'obviously-fake-test-token',
        oneTime: true,
      }),
    );
    await createSkillsApi(send).enroll('fixture-target', {
      channel: 'canary',
      skills: ['fixture-skill'],
    });
    expect(send.mock.calls[0]?.[0]).toBe(
      '/api/skills/admin/targets/fixture-target/enroll',
    );
    expect(JSON.parse(String(send.mock.calls[0]?.[1]?.body))).toEqual({
      channel: 'canary',
      skills: ['fixture-skill'],
    });
  });
});

describe('reviewed native deployment workflow',()=>{
 const job={id:'fixture-job',target:'fixture-target',actor:'admin',status:'awaiting_approval',result:null,created_at:'2026-01-01T00:00:00Z',updated_at:'2026-01-01T00:00:00Z',manifest_json:JSON.stringify({schemaVersion:1,channel:'stable',skills:[]}),publication_sha256:'a'.repeat(64),approval_expires_at:'2026-01-01T00:05:00Z',approved_at:null,magnus_job_id:null};
 it('previews and approves the exact owning digest through the product API',async()=>{const send=vi.fn<typeof fetch>().mockImplementation(async()=>Response.json(job));const api=createSkillsApi(send);const preview=await api.prepareDeployment('fixture-target');expect(preview.publication_sha256).toBe(job.publication_sha256);await api.approveDeployment(job.id,job.publication_sha256);expect(send.mock.calls[0]?.[0]).toBe('/api/skills/admin/deployments/fixture-target');expect(send.mock.calls[1]?.[0]).toBe('/api/skills/admin/deployments/jobs/fixture-job/approve');expect(JSON.parse(String(send.mock.calls[1]?.[1]?.body))).toEqual({publicationSha256:job.publication_sha256});expect(()=>api.approveDeployment(job.id,'invalid')).toThrow();expect(send).toHaveBeenCalledTimes(2)});
 it('reads and reconciles an unknown operation without creating or replaying a deployment',async()=>{const send=vi.fn<typeof fetch>().mockImplementation(async()=>Response.json({...job,status:'unknown',magnus_job_id:'magnus-original'}));const api=createSkillsApi(send);expect((await api.deployment(job.id)).status).toBe('unknown');await api.reconcileDeployment(job.id);expect(send.mock.calls.map(call=>call[0])).toEqual(['/api/skills/admin/deployments/jobs/fixture-job','/api/skills/admin/deployments/jobs/fixture-job/reconcile']);expect(send.mock.calls[0]?.[1]?.method).toBe('GET');expect(send.mock.calls[1]?.[1]?.method).toBe('POST')});
});

describe('product-owned write bounds',()=>{
 it('rejects malformed target, oversized updates and empty promotion without dispatch',()=>{const send=vi.fn<typeof fetch>();const api=createSkillsApi(send);expect(()=>api.target('fixture',{host:'agent.example.com;command',username:'deploy'})).toThrow();expect(()=>api.update('fixture',{name:'x'.repeat(121)})).toThrow();expect(()=>api.promote('fixture','stable','')).toThrow();expect(send).not.toHaveBeenCalled()});
 it('requires an explicit one-time enrollment response',async()=>{const send=vi.fn<typeof fetch>().mockImplementation(async()=>Response.json({target:'fixture',token:'obviously-fake',oneTime:false}));await expect(createSkillsApi(send).enroll('fixture',{channel:'stable'})).rejects.toThrow();expect(send).toHaveBeenCalledTimes(1)});
  it('uploads a raw archive as application/gzip with the release fields in the query string', async () => {
    const release = { skillSlug: 'fixture', version: '1.0.0', sha256: 'a'.repeat(64), notes: null, createdAt: '2026-01-01T00:00:00Z' };
    const send = vi.fn<typeof fetch>().mockResolvedValue(Response.json(release, { status: 201 }));
    const uploadVia = vi.fn((_onProgress: (sent: number, total: number | null) => void) => send);
    const progress = vi.fn();
    const archive = new Blob([new Uint8Array([0x1f, 0x8b, 8])]);
    const api = createSkillsApi(vi.fn<typeof fetch>(), uploadVia);
    const signal = new AbortController().signal;
    await expect(api.uploadArchive('fixture', archive, { version: ' 1.0.0 ', notes: 'First & only', minHermesVersion: '', maxHermesVersion: '' }, { onProgress: progress, signal })).resolves.toMatchObject({ version: '1.0.0' });
    expect(send.mock.calls[0]?.[0]).toBe('/api/skills/admin/skills/fixture/releases?version=1.0.0&notes=First+%26+only');
    const init = send.mock.calls[0]?.[1];
    expect(init?.method).toBe('POST');
    expect(new Headers(init?.headers).get('content-type')).toBe('application/gzip');
    expect(init?.body).toBe(archive);
    expect(init?.signal).toBe(signal);
    // Progress reaches the caller through the upload transport.
    uploadVia.mock.calls[0]![0](1, 3);
    expect(progress).toHaveBeenCalledWith(1, 3);
  });
  it('refuses an oversized archive or an unknown field before sending, and words a 413', async () => {
    const send = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ error: 'Request body is too large' }, { status: 413 }));
    const api = createSkillsApi(vi.fn<typeof fetch>(), () => send);
    const huge = { size: MAX_ARCHIVE_BYTES + 1 } as Blob;
    await expect(api.uploadArchive('fixture', huge, { version: '1.0.0' })).rejects.toThrow('at most 50 MiB');
    await expect(api.uploadArchive('fixture', new Blob(['x']), { version: '1.0.0', archiveBase64: 'eA==' } as never)).rejects.toThrow();
    expect(send).not.toHaveBeenCalled();
    await expect(api.uploadArchive('fixture', new Blob(['x']), { version: '1.0.0' })).rejects.toThrow('The archive is larger than this registry accepts (50 MiB).');
  });
  it('keeps the release fields within a query string the registry accepts, and words a 431', async () => {
    const send = vi.fn<typeof fetch>().mockResolvedValue(new Response('', { status: 431 }));
    const api = createSkillsApi(vi.fn<typeof fetch>(), () => send);
    // 3000 characters of notes is within the contract, but percent-encoded it is 18,000 bytes.
    const notes = 'é'.repeat(3000);
    expect(archiveQuery({ version: '1.0.0', notes }).length).toBeGreaterThan(MAX_ARCHIVE_QUERY);
    await expect(api.uploadArchive('fixture', new Blob(['x']), { version: '1.0.0', notes })).rejects.toThrow('The release notes are too long to send with the raw archive.');
    expect(send).not.toHaveBeenCalled();
    await expect(api.uploadArchive('fixture', new Blob(['x']), { version: '1.0.0', notes: 'short' })).rejects.toThrow('The registry refused the release fields as too long.');
  });
  it('uploads raw archives to HiveSkills 1.10.0 and later, and to a registry that reports no version', () => {
    expect(rawUploads(null)).toBe(true);
    expect(rawUploads({ enabled: true, installed: '1.11.1' })).toBe(true);
    expect(rawUploads({ enabled: true, installed: '2.0.0' })).toBe(true);
    expect(rawUploads({ enabled: true, installed: '1.9.1' })).toBe(false);
  });
});
