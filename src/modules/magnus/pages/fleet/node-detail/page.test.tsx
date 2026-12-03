// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearAccess, configureEndpoint } from '../../../../../lib/transport';
import { sessionStore } from '../../../session-store';
import { button, click, mount, settle, stubApi, stubBrowser, type RecordedRequest } from '../../../test-dom';
import NodeDetailPage from './page';

vi.mock('@xterm/xterm', () => ({
  Terminal: class {
    cols = 80;
    rows = 24;
    options = {};
    loadAddon() {}
    open() {}
    focus() {}
    dispose() {}
    write() {}
    attachCustomKeyEventHandler() {}
    onData = () => ({ dispose() {} });
    onBinary = () => ({ dispose() {} });
    onResize = () => ({ dispose() {} });
  },
}));
vi.mock('@xterm/addon-fit', () => ({ FitAddon: class { fit() {} } }));

const AT = '2026-11-05T12:00:00.000Z';
const NODE = {
  id: 'node-1', name: 'node one', hostname: 'node-1.example.com', ipAddress: '192.0.2.10', port: 4100, status: 'ONLINE', os: 'linux', arch: 'x64', tags: '[]', metadata: '{}', roleId: null,
  lastHeartbeatAt: AT, createdAt: AT, updatedAt: AT, role: null, upgradeReadiness: null,
  agent: { id: 'agent-1', nodeId: 'node-1', version: '1.1.1', status: 'RUNNING', pid: 1, startedAt: AT, lastCheckIn: AT, capabilities: '{}' },
};

const HEALTH = {
  id: 'health-1', nodeId: 'node-1', timestamp: AT, cpuUsagePercent: 1, cpuCores: 4, cpuLoadAverage: '[]', memoryTotalBytes: 2048, memoryUsedBytes: 1024, memoryPercent: 50,
  swapTotalBytes: 0, swapUsedBytes: 0, disks: '[]', network: '{}', services: '[]', wazuh: '{}', systemUpdates: '{}', cockpitAvailable: true, source: 'agent',
};

function api(role: string, terminal: boolean, node: Partial<typeof NODE> = {}, health?: typeof HEALTH) {
  return stubApi(({ method, path }: RecordedRequest) => {
    if (path === '/console/session') return { success: true, data: { userId: 'alice', role, capabilities: { hermes: false, terminal, agentVersion: '1.1.1', magnusVersion: '1.1.1', securityConsoleUrl: null } } };
    if (method === 'GET' && path === '/nodes/node-1') return { success: true, data: { ...NODE, ...node } };
    if (method === 'GET' && path === '/nodes/node-1/health' && health) return { success: true, data: health };
    return undefined;
  });
}
async function load(role: string, terminal: boolean, node: Partial<typeof NODE> = {}, health?: typeof HEALTH) {
  const stub = api(role, terminal, node, health);
  vi.stubGlobal('fetch', stub.request);
  await sessionStore.load();
  const mounted = await mount(<NodeDetailPage />, { nodeId: 'node-1' });
  await settle(5);
  return { stub, mounted };
}

beforeEach(() => {
  stubBrowser();
  configureEndpoint('magnus', '/api/magnus');
  sessionStore.reset();
});
afterEach(() => {
  clearAccess();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('terminal controls on node detail', () => {
  it('are hidden unless the session has the terminal capability', async () => {
    const { mounted } = await load('ADMIN', false);
    expect(button('Unenroll node')).toBeDefined();
    expect(button('Terminal')).toBeUndefined();
    await mounted.unmount();
  });
  it('follow the capability, not the role', async () => {
    const { mounted } = await load('VIEWER', true);
    expect(button('Terminal')).toBeDefined();
    await mounted.unmount();
  });
  it('contact no gateway until someone opens a terminal', async () => {
    const { stub, mounted } = await load('ADMIN', true);
    expect(stub.requests.filter((request) => request.path.startsWith('/terminal/'))).toEqual([]);
    await mounted.unmount();
  });
  it('open the panel on a click, which starts a session', async () => {
    const { stub, mounted } = await load('ADMIN', true);
    await click(button('Terminal'));
    // The panel is a lazy chunk.
    await vi.waitFor(() => expect(document.querySelector('[role="dialog"]')?.getAttribute('aria-label')).toBe('Terminal on node one'), { timeout: 5000 });
    await mounted.unmount();
    expect(stub.mutations().filter((request) => !request.path.startsWith('/terminal/'))).toEqual([]);
  });
});

describe('the Cockpit link on node detail', () => {
  const cockpitRow = () => [...document.querySelectorAll('dt')].find((item) => item.textContent === 'Cockpit')?.nextElementSibling;
  const cockpitLinks = () => [...document.querySelectorAll('a')].filter((item) => (item.getAttribute('href') ?? '').includes('9090') || /cockpit/i.test(item.textContent ?? ''));

  it('names the host it opens', async () => {
    const { mounted } = await load('VIEWER', false, {}, HEALTH);
    const link = cockpitRow()?.querySelector('a');
    expect(link?.getAttribute('href')).toBe('https://192.0.2.10:9090/');
    expect(link?.textContent).toBe('Open Cockpit (192.0.2.10)');
    expect(link?.getAttribute('rel')).toBe('noopener noreferrer');
    expect(link?.getAttribute('target')).toBe('_blank');
    await mounted.unmount();
  });
  it('names an IPv6 host in brackets', async () => {
    const { mounted } = await load('VIEWER', false, { ipAddress: '2001:DB8:0:0:0:0:0:10' }, HEALTH);
    const link = cockpitRow()?.querySelector('a');
    expect(link?.getAttribute('href')).toBe('https://[2001:db8::10]:9090/');
    expect(link?.textContent).toBe('Open Cockpit ([2001:db8::10])');
    await mounted.unmount();
  });
  it.each(['node-1.example.com/path', 'user@node-1.example.com', 'node-1.example.com:8443', 'node-1.example.com#frag', 'javascript:alert(1)', 'node 1.example.com', 'node_1.example.com', '%6eode-1.example.com', '192.0.2.010'])('is not offered for the address %j', async (ipAddress) => {
    const { mounted } = await load('VIEWER', false, { ipAddress }, HEALTH);
    expect(cockpitRow()?.textContent).toBe('Not available');
    expect(cockpitLinks()).toEqual([]);
    await mounted.unmount();
  });
  it('is not offered when the node reports no Cockpit', async () => {
    const { mounted } = await load('VIEWER', false, {}, { ...HEALTH, cockpitAvailable: false });
    expect(cockpitRow()?.textContent).toBe('Not available');
    expect(cockpitLinks()).toEqual([]);
    await mounted.unmount();
  });
});
