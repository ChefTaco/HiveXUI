// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, useState } from 'react';
import { button, click, dialog, mount, settle, stubBrowser, type, type Mounted } from '../magnus/test-dom';
import type { EmbermendAccess } from './api';
import { AssignmentsPanel } from './operations';
import { AuditExportPanel, PoliciesPanel, ScansPanel, SchedulesPanel, policyFrom, scheduleFrom } from './governance';

const { api } = vi.hoisted(() => ({ api: vi.fn<(path: string, init?: RequestInit) => Promise<Response>>() }));
vi.mock('../../lib/transport', () => ({ apiFetch: api }));

const scope = { installationId: 'fixture', applicationIds: ['fixture-app'], targetIds: ['fixture-node', 'fixture-worker'] };
const provenance = { source: 'magnus', assurance: 'established', evidenceIds: [], observedAt: '2026-11-20T00:00:00.000Z' };
const commit = 'c'.repeat(40);
const policy = { id: 'lab-file-modes', revision: 2, scope, enabled: true, actionVersions: ['file-mode.v1'], actionClasses: ['host-change'], branches: [], environments: ['lab'], disruptions: ['none'], notBefore: '2026-11-01T06:00:00.000Z', expiresAt: '2027-01-31T23:59:59.000Z', maxTargets: 5, requireVerifiedRecovery: true };
const assignment = { id: 'assignment-1', scope, profileId: 'ubuntu-baseline', profileVersion: '1.2.0', targetIds: ['fixture-node'], impact: 'Read-only checks', supersedes: null };
const entities = [
  { id: 'fixture-app', scope, label: 'Shop', provenance, kind: 'application', owner: null, importance: 'high', deploymentExpectation: 'deployed', environments: ['lab'] },
  { id: 'fixture-repo', scope, label: 'shop repository', provenance, kind: 'repository', provider: 'github', providerInstance: 'https://github.example.com', providerId: 'gh-1', owner: 'example', name: 'shop', accessRevision: 1 },
  { id: 'fixture-binding', scope, label: 'shop binding', provenance, kind: 'source-binding', repositoryId: 'fixture-repo', applicationId: 'fixture-app', includedPaths: ['src'], excludedPaths: [], maintainedBranches: ['main'], buildDefinitions: [], modelPolicy: { providerRefs: ['local-model'], allowRemote: false, allowExecution: false } },
  { id: 'fixture-worker', scope, label: 'scan worker', provenance, kind: 'target', magnusInstallationId: 'fixture', magnusTargetId: 'worker-1', agentId: 'agent-1', targetKind: 'worker', enrollment: 'enrolled', platform: 'ubuntu-24.04', capabilities: [], lastSeenAt: '2026-11-20T00:00:00.000Z', parentHostId: null, workloadId: null, instanceId: null, executionNamespace: 'default', lifecycle: 'active' },
];
const auditRecord = (n: number) => ({ id: `embermend:audit:${n}`, product: 'embermend', occurredAt: '2026-11-20T00:00:00.000Z', action: 'policy.revised', outcome: 'success', actor: { type: 'user', id: 'operator' }, details: { revision: n } });

const scheduled = (id: string, kind: 'assessment' | 'vulnerabilities', enabled = true) => ({
  id,
  scope,
  kind,
  payload: kind === 'assessment'
    ? { id, scope, targetIds: ['fixture-node'], profileId: 'ubuntu-baseline', profileVersion: '1.2.0', deadline: '2099-01-01T03:00:00.000Z' }
    : { id, scope, targetId: 'fixture-node', kind: 'ubuntu', imageRef: null, deadline: '2099-01-01T03:00:00.000Z' },
  intervalSeconds: 86400,
  nextAt: '2099-01-01T02:00:00.000Z',
  enabled,
});
type Scheduled = ReturnType<typeof scheduled>;

let posted: { path: string; body: unknown }[] = [];
/** Schedules the fake Embermend lists (two per page), or null for a release without `GET /schedules`. */
let stored: Scheduled[] | null = [];
let scheduleReads: string[] = [];
let refusal: { path: string; code: string; status: number } | null = null;
let jobReads = 0;
beforeEach(() => {
  stubBrowser();
  posted = [];
  refusal = null;
  jobReads = 0;
  stored = [];
  scheduleReads = [];
  api.mockImplementation(async (path, init) => {
    const route = path.replace('/api/embermend/api/v1/', '');
    if (init?.method === 'POST') {
      const body = JSON.parse(String(init.body)) as unknown;
      posted.push({ path: route, body });
      if (refusal && route.startsWith(refusal.path)) return Response.json({ error: refusal.code }, { status: refusal.status });
      if (route === 'scans') return Response.json({ jobId: 'scan-job' }, { status: 202 });
      if (route.endsWith('/cancel')) return Response.json({ cancellationRequested: true });
      if (route === 'schedules' && stored) stored = [...stored.filter((item) => item.id !== (body as Scheduled).id), body as Scheduled].sort((a, b) => a.id.localeCompare(b.id));
      return Response.json({ id: (body as { id?: string }).id ?? 'fixture' }, { status: 201 });
    }
    if (route.startsWith('schedules')) {
      scheduleReads.push(route);
      if (!stored) return Response.json({ error: 'NOT_FOUND' }, { status: 404 });
      const query = new URL(path, 'https://console.example.com').searchParams;
      const matching = stored.filter((item) => (!query.get('kind') || item.kind === query.get('kind')) && (!query.get('enabled') || String(item.enabled) === query.get('enabled')));
      const after = query.get('after');
      const rest = after ? matching.filter((item) => item.id > after) : matching;
      const page = rest.slice(0, 2);
      return Response.json({ data: page, nextCursor: rest.length > 2 ? page.at(-1)!.id : null });
    }
    if (route === 'policies') return Response.json([policy]);
    if (route === 'profile-assignments') return Response.json([assignment]);
    if (route === 'entities') return Response.json(entities);
    if (route === 'jobs/scan-job') {
      jobReads += 1;
      return Response.json({ id: 'scan-job', kind: 'scan', status: jobReads > 1 ? 'completed' : 'running', progress: jobReads > 1 ? 1 : 0.4, cancelRequested: false, deadline: '2099-01-01T00:00:00.000Z', error: null, result: null });
    }
    if (route.startsWith('audit/export')) {
      const after = new URL(path, 'https://console.example.com').searchParams.get('after');
      if (!after) return Response.json({ data: [auditRecord(1), auditRecord(2)], nextCursor: 'c2' });
      return Response.json({ data: after === 'c2' ? [auditRecord(3)] : [], nextCursor: after === 'c2' ? 'c3' : null });
    }
    return Response.json({ error: 'NOT_FOUND' }, { status: 404 });
  });
});
let view: Mounted | undefined;
afterEach(async () => {
  await view?.unmount();
  view = undefined;
  api.mockReset();
  vi.useRealTimers();
});

const access = (permissions: string[], kind: EmbermendAccess['kind'] = 'operator'): EmbermendAccess => ({ actorId: 'fixture-operator', kind, permissions, scope });
const field = (label: string, within: ParentNode = document) => [...within.querySelectorAll('label')].find((item) => item.querySelector('.field-label')?.textContent === label)?.querySelector('input, textarea, select');
const checkbox = (label: string, within: ParentNode = document) => [...within.querySelectorAll('label')].find((item) => item.textContent?.trim() === label)?.querySelector('input');
async function choose(element: Element | null | undefined, value: string) {
  if (!(element instanceof HTMLSelectElement)) throw new Error('Nothing to choose from');
  const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!;
  await act(async () => {
    setter.call(element, value);
    element.dispatchEvent(new Event('change', { bubbles: true }));
  });
}
async function confirm(label: string) {
  const box = dialog();
  if (!box) throw new Error('Missing confirmation');
  await click(button(label, box));
  await settle(20);
}

describe('Embermend policies', () => {
  it('lists policies for a reader and offers no change without the operator policy permission', async () => {
    view = await mount(<PoliciesPanel access={access(['read', 'policy'], 'coordinator')} reload={0} />);
    await settle(10);
    const listed = document.querySelector('[aria-label="Auto-remediation policies"]');
    expect(listed?.textContent).toContain('lab-file-modes · revision 2');
    expect(listed?.textContent).toContain('Allows host-change · disruption none · up to 5 targets · verified recovery required');
    expect(document.body.textContent).not.toContain('Define or revise a policy');
  });

  it('creates a policy at revision 1 in the caller scope after a confirmation that says what it allows', async () => {
    view = await mount(<PoliciesPanel access={access(['read', 'policy'])} reload={0} />);
    await settle(10);
    expect(button('Create policy')?.disabled).toBe(true);
    await type(field('Policy ID'), 'lab-ssh');
    await type(field('Ends on'), '2099-03-31');
    await click(checkbox('host-change'));
    // Embermend matches only listed versions and environments: without them the policy would never authorize.
    expect(button('Create policy')?.disabled).toBe(true);
    expect(document.body.textContent).toContain('Name at least one action version the policy allows');
    await type(field('Action versions'), 'file-mode.v1, ssh-policy.v1');
    expect(document.body.textContent).toContain('Name at least one environment');
    await type(field('Environments'), 'lab');
    await click(button('Create policy'));
    expect(dialog()?.textContent).toContain('Allows host-change actions (file-mode.v1, ssh-policy.v1) in lab, with none disruption on up to 1 target per plan');
    expect(dialog()?.textContent).toContain('A matching plan can then be authorized by this policy instead of a separate approval.');
    await confirm('Create policy');
    expect(posted).toHaveLength(1);
    expect(posted[0]).toMatchObject({ path: 'policies', body: { id: 'lab-ssh', revision: 1, scope, enabled: true, actionVersions: ['file-mode.v1', 'ssh-policy.v1'], environments: ['lab'], branches: [], actionClasses: ['host-change'], disruptions: ['none'], expiresAt: '2099-03-31T23:59:59.000Z', maxTargets: 1, requireVerifiedRecovery: true } });
  });

  it('revises an existing policy at the next revision, keeping its scope and unchanged window', async () => {
    view = await mount(<PoliciesPanel access={access(['read', 'policy'])} reload={0} />);
    await settle(10);
    await choose(field('Policy'), 'lab-file-modes');
    await click(document.querySelectorAll<HTMLInputElement>('.toggle input')[0]);
    await click(button('Record revision 3'));
    expect(dialog()?.textContent).toContain('Authorizations made under the earlier revision are revoked.');
    await confirm('Record revision');
    expect(posted[0]?.body).toMatchObject({ id: 'lab-file-modes', revision: 3, enabled: false, notBefore: policy.notBefore, expiresAt: policy.expiresAt, environments: ['lab'] });
  });

  it('names the branches a repository action needs, and lists them in the confirmation', async () => {
    view = await mount(<PoliciesPanel access={access(['read', 'policy'])} reload={0} />);
    await settle(10);
    await type(field('Policy ID'), 'lab-merge');
    await type(field('Ends on'), '2099-03-31');
    await type(field('Action versions'), 'merge.v1');
    await type(field('Environments'), 'lab');
    await click(checkbox('merge'));
    expect(document.body.textContent).toContain('Name at least one branch: merge actions match only a listed branch.');
    await type(field('Branches'), 'main');
    await click(button('Create policy'));
    expect(dialog()?.textContent).toContain('Allows merge actions (merge.v1) in lab on branches main,');
  });

  it('keeps edits in progress when the policies are read again', async () => {
    const operator = access(['read', 'policy']);
    function Reloading() {
      const [reads, setReads] = useState(0);
      return <><button type="button" onClick={() => setReads((value) => value + 1)}>Read again</button><PoliciesPanel access={operator} reload={reads} /></>;
    }
    view = await mount(<Reloading />);
    await settle(10);
    await choose(field('Policy'), 'lab-file-modes');
    await type(field('Most targets per plan'), '7');
    await click(button('Read again'));
    await settle(20);
    expect(api.mock.calls.filter(([path]) => path.endsWith('/policies'))).toHaveLength(2);
    expect((field('Most targets per plan') as HTMLInputElement).value).toBe('7');
  });

  it('says when someone revised the policy in the meantime', async () => {
    refusal = { path: 'policies', code: 'POLICY_REVISION_CONFLICT', status: 409 };
    view = await mount(<PoliciesPanel access={access(['read', 'policy'])} reload={0} />);
    await settle(10);
    await choose(field('Policy'), 'lab-file-modes');
    await click(button('Record revision 3'));
    await confirm('Record revision');
    expect(document.querySelector('[role="alert"]')?.textContent).toBe('This policy was revised in the meantime. Refresh and revise the current revision.');
  });

  it('refuses a draft Embermend would refuse, before sending it', () => {
    const draft = { id: 'x', enabled: true, classes: ['host-change' as const], disruptions: ['none' as const], actionVersions: '', branches: '', environments: '', notBefore: '2099-02-01', expires: '2099-01-01', maxTargets: '1', requireVerifiedRecovery: true };
    expect(() => policyFrom(draft, null, scope, [])).toThrow('The policy must end on or after the day it starts.');
    expect(() => policyFrom({ ...draft, expires: '2099-03-01', maxTargets: '1001' }, null, scope, [])).toThrow('Allow 1 to 1000 targets per plan.');
    expect(() => policyFrom({ ...draft, id: 'lab-file-modes', expires: '2099-03-01' }, null, scope, [policy as never])).toThrow('Choose it above to revise it.');
  });
});

describe('Embermend profiles', () => {
  it('shows no profile forms without the operator policy permission', async () => {
    view = await mount(<AssignmentsPanel reload={0} access={access(['read'])} />);
    await settle(10);
    expect(document.body.textContent).toContain('ubuntu-baseline 1.2.0');
    expect(document.body.textContent).not.toContain('Publish a profile version');
  });

  it('publishes a checked profile version and assigns it, replacing an earlier assignment', async () => {
    view = await mount(<AssignmentsPanel reload={0} access={access(['read', 'policy'])} />);
    await settle(10);
    await type(field('Profile (JSON)'), '{"id":"ubuntu-baseline"}');
    expect(document.body.textContent).toContain('version:');
    expect(button('Publish profile')?.disabled).toBe(true);
    const profile = { id: 'ubuntu-baseline', version: '1.3.0', platform: 'ubuntu-24.04', rules: [{ id: 'ssh', explanation: 'ssh-hardened', capability: 'embermend:inventory.v1', field: 'configuration.sshd.passwordAuthentication', expected: false, actionVersion: null }] };
    await type(field('Profile (JSON)'), JSON.stringify(profile));
    await click(button('Publish profile'));
    expect(dialog()?.textContent).toContain('ubuntu-24.04 profile with 1 rule. A published version never changes');
    await confirm('Publish profile');
    expect(posted[0]).toEqual({ path: 'profiles', body: profile });
    // Publishing fills in the assignment's profile and version.
    expect((field('Profile version') as HTMLInputElement).value).toBe('1.3.0');
    await click(checkbox('fixture-node'));
    await type(field('Impact'), 'Read-only checks');
    await choose(field('Replaces'), 'assignment-1');
    await click(button('Assign profile'));
    expect(dialog()?.textContent).toContain('It replaces the assignment of ubuntu-baseline 1.2.0.');
    await confirm('Assign profile');
    expect(posted[1]).toMatchObject({ path: 'profile-assignments', body: { scope, profileId: 'ubuntu-baseline', profileVersion: '1.3.0', targetIds: ['fixture-node'], impact: 'Read-only checks', supersedes: 'assignment-1' } });
    expect((posted[1]?.body as { id: string }).id).toMatch(/^assignment-/);
  });

  it('says when the version to assign is not published', async () => {
    refusal = { path: 'profile-assignments', code: 'PROFILE_VERSION_UNAVAILABLE', status: 409 };
    view = await mount(<AssignmentsPanel reload={0} access={access(['read', 'policy'])} />);
    await settle(10);
    await type(field('Profile ID'), 'cis');
    await type(field('Profile version'), '9.9.9');
    await click(checkbox('fixture-node'));
    await type(field('Impact'), 'Read-only checks');
    await click(button('Assign profile'));
    await confirm('Assign profile');
    expect(document.querySelector('[role="alert"]')?.textContent).toBe('That profile version is not published. Publish it first, then assign it.');
  });
});

describe('Embermend schedules', () => {
  it('lists schedules to anyone with read; only an operator with policy and assess may change them', async () => {
    stored = [scheduled('nightly-baseline', 'assessment'), scheduled('weekly-packages', 'vulnerabilities', false)];
    view = await mount(<SchedulesPanel access={access(['assess'])} reload={0} />);
    await settle(10);
    expect(document.body.textContent).toBe('');
    expect(scheduleReads).toEqual([]);
    await view.unmount();
    for (const [permissions, kind] of [[['read', 'assess'], 'operator'], [['read', 'assess', 'policy'], 'coordinator']] as const) {
      view = await mount(<SchedulesPanel access={access([...permissions], kind)} reload={0} />);
      await settle(10);
      const list = document.querySelector('[aria-label="Schedules"]');
      expect(list?.textContent).toContain('nightly-baseline · Profile assessment');
      expect(list?.textContent).toContain('Embermend assesses fixture-node against ubuntu-baseline 1.2.0');
      expect(list?.textContent).toContain('weekly-packages · Vulnerability check');
      expect(list?.textContent).toContain('disabled');
      expect(button('Disable nightly-baseline')).toBeUndefined();
      expect(button('Enable weekly-packages')).toBeUndefined();
      expect(document.body.textContent).not.toContain('Configure a schedule');
      await view.unmount();
    }
    view = undefined;
  });

  it('filters by work and state and pages through the list', async () => {
    stored = [scheduled('a-nightly', 'assessment'), scheduled('b-packages', 'vulnerabilities'), scheduled('c-nightly', 'assessment', false), scheduled('d-nightly', 'assessment')];
    view = await mount(<SchedulesPanel access={access(['read'])} reload={0} />);
    await settle(10);
    const ids = () => [...document.querySelectorAll('[aria-label="Schedules"] li strong')].map((item) => item.textContent?.split(' · ')[0]);
    expect(ids()).toEqual(['a-nightly', 'b-packages']);
    await click(button('Show more schedules'));
    await settle(10);
    expect(ids()).toEqual(['a-nightly', 'b-packages', 'c-nightly', 'd-nightly']);
    expect(button('Show more schedules')).toBeUndefined();
    expect(scheduleReads.at(-1)).toBe('schedules?limit=50&after=b-packages');
    await choose(field('Show work'), 'assessment');
    await settle(10);
    await choose(field('Show state'), 'false');
    await settle(10);
    expect(scheduleReads.at(-1)).toBe('schedules?limit=50&kind=assessment&enabled=false');
    expect(ids()).toEqual(['c-nightly']);
    await choose(field('Show work'), 'scan');
    await settle(10);
    expect(document.body.textContent).toContain('No schedule in your scope matches.');
  });

  it('says so when no schedule is configured', async () => {
    view = await mount(<SchedulesPanel access={access(['read'])} reload={0} />);
    await settle(10);
    expect(document.body.textContent).toContain('No schedule is configured in your scope.');
  });

  it('enables a disabled schedule from the list', async () => {
    stored = [scheduled('weekly-packages', 'vulnerabilities', false)];
    view = await mount(<SchedulesPanel access={access(['read', 'assess', 'policy'])} reload={0} />);
    await settle(10);
    await click(button('Enable weekly-packages'));
    expect(dialog()?.textContent).toContain('Embermend checks fixture-node for known vulnerabilities (Ubuntu packages)');
    await confirm('Enable schedule');
    await settle(10);
    expect(posted[0]).toEqual({ path: 'schedules', body: { ...scheduled('weekly-packages', 'vulnerabilities'), enabled: true } });
    expect(button('Disable weekly-packages')).toBeDefined();
  });

  it('shows the schedules configured here against an Embermend without the list route', async () => {
    stored = null;
    view = await mount(<SchedulesPanel access={access(['read', 'assess', 'policy'])} reload={0} />);
    await settle(10);
    expect(document.body.textContent).toContain('This Embermend does not list schedules yet');
    expect(document.querySelector('[role="alert"]')).toBeNull();
    await type(field('Schedule ID'), 'nightly-baseline');
    await choose(field('Assigned profile'), 'assignment-1');
    await type(field('First run'), '2099-01-01T02:00');
    await click(button('Save schedule'));
    await confirm('Save schedule');
    await settle(10);
    expect(document.querySelector('[aria-label="Schedules configured here"]')?.textContent).toContain('nightly-baseline · Profile assessment');
  });

  it('configures a recurring profile assessment, then disables it by its ID', async () => {
    view = await mount(<SchedulesPanel access={access(['read', 'assess', 'policy'])} reload={0} />);
    await settle(10);
    expect(document.body.textContent).toContain('No schedule is configured in your scope.');
    await type(field('Schedule ID'), 'nightly-baseline');
    await choose(field('Assigned profile'), 'assignment-1');
    expect((checkbox('fixture-node') as HTMLInputElement).checked).toBe(true);
    await type(field('First run'), '2099-01-01T02:00');
    await click(button('Save schedule'));
    expect(dialog()?.textContent).toContain('Every 1 day from');
    expect(dialog()?.textContent).toContain('assesses fixture-node against ubuntu-baseline 1.2.0');
    await confirm('Save schedule');
    expect(posted[0]).toMatchObject({ path: 'schedules', body: { id: 'nightly-baseline', scope, kind: 'assessment', intervalSeconds: 86400, enabled: true, payload: { id: 'nightly-baseline', scope, targetIds: ['fixture-node'], profileId: 'ubuntu-baseline', profileVersion: '1.2.0' } } });
    await settle(10);
    // The list is read again after the change, so it shows what Embermend stored.
    expect(document.querySelector('[aria-label="Schedules"]')?.textContent).toContain('nightly-baseline · Profile assessment');
    await click(button('Disable nightly-baseline'));
    await confirm('Disable schedule');
    await settle(10);
    expect(posted[1]).toMatchObject({ path: 'schedules', body: { id: 'nightly-baseline', enabled: false, intervalSeconds: 86400 } });
    expect(document.querySelector('[aria-label="Schedules"]')?.textContent).toContain('disabled');
    expect(button('Enable nightly-baseline')).toBeDefined();
  });

  it('keeps the interval within what Embermend accepts and checks the work it schedules', () => {
    const draft = { id: 's', kind: 'vulnerabilities' as const, every: '4', unit: 'minutes' as const, firstRun: '2099-01-01T02:00', enabled: true, assignmentId: '', targets: [], vulnerabilityTarget: 'fixture-node', vulnerabilityKind: 'image' as const, imageRef: 'registry.example.com/shop:latest' };
    const scan = { bindingId: '', commit: '', branch: '', pullRequest: '', included: '', excluded: '', mode: 'full' as const, workerTargetId: '', providerRef: '', allowRemoteModel: false, allowRepositoryExecution: false, maxFiles: '1', maxBytes: '1' };
    expect(() => scheduleFrom(draft, scan, [], [], scope)).toThrow('Run it every 5 minutes to every 30 days.');
    expect(() => scheduleFrom({ ...draft, every: '31', unit: 'days' }, scan, [], [], scope)).toThrow('Run it every 5 minutes to every 30 days.');
    // A mutable image tag is refused: an image check needs an immutable digest.
    expect(() => scheduleFrom({ ...draft, every: '6', unit: 'hours' }, scan, [], [], scope)).toThrow();
    const image = scheduleFrom({ ...draft, every: '6', unit: 'hours', imageRef: `registry.example.com/shop@sha256:${'d'.repeat(64)}` }, scan, [], [], scope);
    expect(image).toMatchObject({ kind: 'vulnerabilities', intervalSeconds: 21600, payload: { targetId: 'fixture-node', kind: 'image' } });
  });
});

describe('Embermend source scans', () => {
  it('needs the assess permission', async () => {
    view = await mount(<ScansPanel access={access(['read'])} reload={0} />);
    await settle(10);
    expect(document.body.textContent).toBe('');
    expect(api.mock.calls.some(([path]) => path.endsWith('/entities'))).toBe(false);
  });

  it('starts a scan within the binding policy and follows its job', async () => {
    view = await mount(<ScansPanel access={access(['read', 'assess'])} reload={0} />);
    await settle(10);
    await choose(field('Source binding'), 'fixture-binding');
    // The binding allows neither a remote model nor running repository code.
    expect([...document.querySelectorAll<HTMLInputElement>('.toggle input')].every((input) => input.disabled)).toBe(true);
    expect((field('Paths to scan') as HTMLInputElement).value).toBe('src');
    expect((field('Worker target') as HTMLSelectElement).value).toBe('fixture-worker');
    expect(button('Start scan')?.disabled).toBe(true);
    await type(field('Commit'), commit);
    await type(field('Branch'), 'main');
    await click(button('Start scan'));
    expect(dialog()?.textContent).toContain(`example/shop at ${commit.slice(0, 12)} (src, full) on worker scan worker. The source goes to model provider local-model; remote model not allowed; running repository code not allowed.`);
    await confirm('Start scan');
    expect(posted[0]).toMatchObject({ path: 'scans', body: { repositoryId: 'fixture-repo', providerId: 'gh-1', commit, applicationId: 'fixture-app', scope, branch: 'main', pullRequest: null, includedPaths: ['src'], profile: 'typescript-security.v1', mode: 'full', workerTargetId: 'fixture-worker', sourcePolicy: { providerRef: 'local-model', allowRemoteModel: false, allowRepositoryExecution: false } } });
    expect(document.querySelector('[aria-label="Scan progress"]')?.textContent).toContain('Scan running · 40%');
    for (let i = 0; i < 30 && jobReads < 2; i++) await settle(100);
    await settle(10);
    expect(document.querySelector('[aria-label="Scan progress"]')?.textContent).toContain('Scan completed · 100%');
  });

  it('says why Embermend refused the scan', async () => {
    refusal = { path: 'scans', code: 'SCAN_PATHS_OUTSIDE_APPLICATION_SCOPE', status: 409 };
    view = await mount(<ScansPanel access={access(['read', 'assess'])} reload={0} />);
    await settle(10);
    await choose(field('Source binding'), 'fixture-binding');
    await type(field('Commit'), commit);
    await type(field('Paths to scan'), 'docs');
    await click(button('Start scan'));
    await confirm('Start scan');
    expect(document.querySelector('[role="alert"]')?.textContent).toBe('Every path to scan must lie under a path the source binding includes.');
  });
});

describe('Embermend audit export', () => {
  it('is offered only with audit:read, and saves every page as JSON Lines', async () => {
    view = await mount(<AuditExportPanel access={access(['read'])} />);
    expect(document.body.textContent).toBe('');
    await view.unmount();
    const save = vi.fn();
    view = await mount(<AuditExportPanel access={access(['read', 'audit:read'])} save={save} />);
    await click(button('Export audit records'));
    await settle(20);
    expect(api.mock.calls.map(([path]) => path)).toEqual(['/api/embermend/api/v1/audit/export?limit=200', '/api/embermend/api/v1/audit/export?limit=200&after=c2', '/api/embermend/api/v1/audit/export?limit=200&after=c3']);
    const [text, name] = save.mock.calls[0]!;
    expect((text as string).trim().split('\n').map((line) => JSON.parse(line).id)).toEqual(['embermend:audit:1', 'embermend:audit:2', 'embermend:audit:3']);
    expect(name).toMatch(/^embermend-audit-\d{4}-\d{2}-\d{2}\.jsonl$/);
    expect(document.querySelector('[role="status"]')?.textContent).toBe('Saved 3 audit records (HiveAuditRecord v1).');
  });

  it('saves nothing when a page does not match the contract', async () => {
    api.mockImplementation(async () => Response.json({ data: [{ id: 'not-a-record' }], nextCursor: null }));
    const save = vi.fn();
    view = await mount(<AuditExportPanel access={access(['audit:read'])} save={save} />);
    await click(button('Export audit records'));
    await settle(20);
    expect(save).not.toHaveBeenCalled();
    expect(document.querySelector('[role="alert"]')).not.toBeNull();
  });
});
