// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearAccess, configureEndpoint } from '../../../../../../lib/transport';
import { sessionStore } from '../../../../session-store';
import { button, click, dialog, mount, settle, stubApi, stubBrowser, type Mounted } from '../../../../test-dom';
import type { ArdentInstallation } from '../schemas';
import ArdentInstallationsPage from './page';

const ACTION = '/ardent/installations/node-1/profiles/ember/action';
const INSTALLATION: ArdentInstallation = { nodeId: 'node-1', nodeName: 'alpha', hostname: 'alpha.example.com', reachable: true, error: null, installed: true, version: '3.8.3', owner: 'operator',
  checkedAt: '2026-11-08T00:00:00.000Z', profiles: [{ id: 'ember', name: 'ember', backend: 'llamacpp', apiPort: 9910, running: true, a2aEnabled: false, channels: {}, error: null }] };

let view: Mounted | undefined;
beforeEach(() => {
  stubBrowser();
  configureEndpoint('magnus', '/api/magnus');
  sessionStore.reset();
});
afterEach(async () => {
  await view?.unmount();
  view = undefined;
  clearAccess();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('Ardent installations service controls', () => {
  it('restarts a profile only after the confirmation, and reports what the node acknowledged', async () => {
    const stub = stubApi(({ method, path }) => {
      if (path === '/console/session') return { success: true, data: { userId: 'alice', role: 'ADMIN', capabilities: { hermes: false, terminal: false, agentVersion: '1.2.0', magnusVersion: '1.2.0', securityConsoleUrl: null } } };
      if (method === 'GET' && path === '/ardent/installations') return { success: true, data: [INSTALLATION] };
      if (method === 'POST' && path === ACTION) return { success: true, data: { service: 'ardent-ember', running: true } };
      return undefined;
    });
    vi.stubGlobal('fetch', stub.request);
    await sessionStore.load();
    view = await mount(<ArdentInstallationsPage />);
    await settle(10);
    await click(button('Restart'));
    expect(dialog()?.textContent).toContain('Restart this profile?');
    expect(dialog()?.textContent).toContain('Restart ember on this node? Work it is doing now is interrupted.');
    expect(stub.mutations()).toEqual([]);
    await click(button('Restart', dialog()!));
    await settle(10);
    expect(stub.mutations()).toEqual([{ method: 'POST', path: ACTION, body: { action: 'service-restart', body: {} } }]);
    expect(document.querySelector('[role="status"]')?.textContent).toBe('ember running on this node.');
    await click(button('Stop'));
    expect(dialog()?.textContent).toContain('Stop ember on this node? Work it is doing now is interrupted.');
  });
});
