// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { button, click, dialog, mount, settle, stubApi, stubBrowser, type, type Mounted } from '../../../../test-dom';
import type { ArdentProfileClient } from '../api';
import { ConfigEditor, IdentityFile, MemoryPanel, PeerEditor, SettingsForm, SkillList, TaskTest } from './editors';

const REF = { nodeId: 'node-1', profileId: 'writer' };
let view: Mounted | undefined;
beforeEach(() => stubBrowser());
afterEach(async () => {
  await view?.unmount();
  view = undefined;
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

/** A client that answers every action with `answer` and records what it was asked. */
function fakeClient(answer: (action: string) => unknown) {
  const calls: Array<{ action: string; options: unknown }> = [];
  const client: ArdentProfileClient = {
    action: async (action, schema, options) => {
      calls.push({ action, options });
      return schema.parse(answer(action));
    },
    read: async (_resource, schema) => schema.parse({ history: [] }),
  };
  return { client, calls };
}

describe('the reusable profile editors', () => {
  it('submits Fleet test tasks with a UUID idempotency key', async () => {
    const { client, calls } = fakeClient(() => ({ task_id: 'task-1', state: 'queued' }));
    view = await mount(<TaskTest {...REF} client={client} />);
    await type(view.container.querySelector('textarea'), '  Test memory recall.  ');
    await click(button('Submit test'));

    expect(calls).toEqual([{
      action: 'task-submit',
      options: {
        body: {
          prompt: 'Test memory recall.',
          idempotency_key: expect.stringMatching(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/),
        },
      },
    }]);
  });

  it('save an identity file through the client they are given and report the new revision', async () => {
    const { client, calls } = fakeClient(() => ({ text: 'A careful cartographer.', revision: 'rev-2' }));
    const onSaved = vi.fn();
    view = await mount(<IdentityFile {...REF} client={client} kind="soul" entry={{ text: 'Draft', revision: 'rev-1' }} onSaved={onSaved} savedMessage="Applies from the agent's next turn." className="studio-panel" />);
    expect(view.container.querySelector('.studio-panel')?.textContent).toContain('SOUL.md');
    await type(view.container.querySelector('textarea'), 'A careful cartographer.');
    await click(button('Save'));
    expect(calls).toEqual([{ action: 'identity-save', options: { body: { text: 'A careful cartographer.', revision: 'rev-1' }, target: 'soul' } }]);
    expect(onSaved).toHaveBeenCalledWith({ text: 'A careful cartographer.', revision: 'rev-2' });
    expect(view.container.textContent).toContain("Applies from the agent's next turn.");
  });

  it('go to the node through Magnus by default, as the fleet profile page uses them', async () => {
    const api = stubApi(({ method, path }) => (method === 'POST' && path === '/ardent/installations/node-1/profiles/writer/action' ? { success: true, data: { revision: 'rev-9' } } : undefined));
    vi.stubGlobal('fetch', api.request);
    const onChange = vi.fn();
    view = await mount(<SkillList {...REF} initial={[{ name: 'research', description: 'Finds sources', hash: 'abc', enabled: true }]} initialRevision="rev-8" onChange={onChange} />);
    await click(button('Disable'));
    await settle();
    expect(api.mutations()).toEqual([{ method: 'POST', path: '/ardent/installations/node-1/profiles/writer/action', body: { action: 'skill-set', target: 'research', body: { enabled: false, revision: 'rev-8' } } }]);
    expect(onChange).toHaveBeenCalledWith([{ name: 'research', description: 'Finds sources', hash: 'abc', enabled: false }], 'rev-9');
    expect(view.container.textContent).toContain('Disabled');
  });

  it('switch a skill from its configured state and say when the running profile has not caught up', async () => {
    const { client, calls } = fakeClient(() => ({ revision: 'rev-3' }));
    view = await mount(<SkillList {...REF} client={client} initial={[{ name: 'web-research', description: 'Searches', hash: 'abc', enabled: true, running: false }]} initialRevision="rev-2" />);
    expect(view.container.textContent).toContain('Enabled — applies after restart');
    await click(button('Disable'));
    await settle();
    expect(calls).toEqual([{ action: 'skill-set', options: { body: { enabled: false, revision: 'rev-2' }, target: 'web-research' } }]);
    // Configured off and not running: nothing waits for a restart any more.
    expect(view.container.textContent).toContain('Disabled');
    expect(view.container.textContent).not.toContain('applies after restart');
  });

  it('name the raw editor the host offers when the form cannot read the configuration', async () => {
    view = await mount(<SettingsForm {...REF} entry={{ text: 'execution: [unclosed', revision: 'rev-1' }} section="providers" running={false} rawEditorHint="in Fleet details" />);
    expect(view.container.textContent).toContain('Edit it in Fleet details.');
    expect(view.container.textContent).not.toContain('Configuration tab');
  });

  it('save settings through the client and hand the host the saved configuration', async () => {
    const { client, calls } = fakeClient((action) => (action === 'config-validate' ? { valid: true } : { revision: 'rev-2' }));
    const onSaved = vi.fn();
    view = await mount(<SettingsForm {...REF} client={client} entry={{ text: 'execution:\n  backend: llamacpp\n', revision: 'rev-1' }} section="providers" running onSaved={onSaved} />);
    await click(button('Validate and save'));
    expect(calls.map((call) => call.action)).toEqual(['config-validate', 'config-save']);
    expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ revision: 'rev-2' }));
  });

  it('offer a confirmed Restart where a saved configuration waits for one, through the same Magnus action as Installations', async () => {
    const ACTION = '/ardent/installations/node-1/profiles/writer/action';
    const api = stubApi(({ method, path, body }) => {
      if (method !== 'POST' || path !== ACTION) return undefined;
      return body?.action === 'config-save' ? { success: true, data: { revision: 'rev-2' } } : { success: true, data: { service: 'ardent-writer', running: true } };
    });
    vi.stubGlobal('fetch', api.request);
    const onRestarted = vi.fn();
    view = await mount(<ConfigEditor {...REF} entry={{ text: 'a: 1\n', revision: 'rev-1' }} running onRestarted={onRestarted} />);
    expect(button('Restart profile')).toBeUndefined();
    await type(view.container.querySelector('textarea'), 'a: 2\n');
    await click(button('Save revision'));
    await settle();
    expect(view.container.textContent).toContain('Saved on the node. Restart this profile to activate the new configuration.');
    await click(button('Restart profile'));
    // Nothing restarts before the operator confirms, in the Installations page's words.
    expect(dialog()?.textContent).toContain('Restart this profile?');
    expect(dialog()?.textContent).toContain('Restart writer on this node? Work it is doing now is interrupted.');
    expect(api.mutations().map((item) => item.body?.action)).toEqual(['config-save']);
    await click(button('Restart', dialog()!));
    await settle();
    expect(api.mutations().at(-1)).toEqual({ method: 'POST', path: ACTION, body: { action: 'service-restart', body: {} } });
    expect(onRestarted).toHaveBeenCalledWith({ service: 'ardent-writer', running: true });
    expect(view.container.querySelector('[role="status"]')?.textContent).toBe('Profile restarted. writer running on this node.');
    expect(button('Restart profile')).toBeUndefined();
  });

  it('keep the Restart offer and say why when the restart fails', async () => {
    const { client, calls } = fakeClient((action) => {
      if (action === 'service-restart') throw new Error('The node is busy');
      return { revision: 'rev-2' };
    });
    view = await mount(<ConfigEditor {...REF} client={client} entry={{ text: 'a: 1\n', revision: 'rev-1' }} />);
    await type(view.container.querySelector('textarea'), 'a: 2\n');
    await click(button('Save revision'));
    await click(button('Restart profile'));
    await click(button('Restart', dialog()!));
    await settle();
    expect(calls.map((call) => call.action)).toEqual(['config-save', 'service-restart']);
    expect(view.container.querySelector('[role="alert"]')?.textContent).toBe('The node is busy');
    expect(button('Restart profile')?.disabled).toBe(false);
  });

  it('offer no restart for a stopped profile, which takes the change when it starts', async () => {
    const { client } = fakeClient((action) => (action === 'config-validate' ? { valid: true, peers: 1 } : { revision: 'rev-2' }));
    view = await mount(<ConfigEditor {...REF} client={client} entry={{ text: 'a: 1\n', revision: 'rev-1' }} running={false} />);
    await type(view.container.querySelector('textarea'), 'a: 2\n');
    await click(button('Save revision'));
    expect(view.container.textContent).toContain('The new configuration activates when this profile starts.');
    expect(button('Restart profile')).toBeUndefined();
    await view.unmount();
    view = await mount(<SettingsForm {...REF} client={client} entry={{ text: 'execution:\n  backend: llamacpp\n', revision: 'rev-1' }} section="providers" running={false} />);
    await click(button('Validate and save'));
    expect(view.container.textContent).toContain('Settings activate when this profile starts.');
    expect(button('Restart profile')).toBeUndefined();
  });

  it('offer Restart after settings, peers or a skill switch change a running profile', async () => {
    const { client, calls } = fakeClient((action) => (action === 'peer-validate' ? { valid: true, peers: 1 } : action === 'config-validate' ? { valid: true } : action === 'service-restart' ? { service: 'ardent-writer', running: true } : { revision: 'rev-2' }));
    view = await mount(<SettingsForm {...REF} client={client} entry={{ text: 'execution:\n  backend: llamacpp\n', revision: 'rev-1' }} section="channels" running />);
    await click(button('Validate and save'));
    expect(view.container.textContent).toContain('Saved. Restart this profile to activate the new settings.');
    await click(button('Restart profile'));
    await click(button('Restart', dialog()!));
    await settle();
    expect(calls.map((call) => call.action)).toEqual(['config-validate', 'config-save', 'service-restart']);
    await view.unmount();
    view = await mount(<PeerEditor {...REF} client={client} entry={{ text: 'peers: []\n', revision: 'rev-1' }} running />);
    await type(view.container.querySelector('textarea'), 'peers: [a]\n');
    await click(button('Validate and save'));
    expect(view.container.textContent).toContain('Restart this profile to activate them.');
    expect(button('Restart profile')).toBeDefined();
    await view.unmount();
    view = await mount(<SkillList {...REF} client={client} profileRunning initial={[{ name: 'research', description: 'Finds sources', hash: 'abc', enabled: true, running: true }]} initialRevision="rev-1" />);
    await click(button('Disable'));
    expect(view.container.textContent).toContain('research disabled. Restart the profile to activate.');
    expect(button('Restart profile')).toBeDefined();
    // Switched back to what the running profile loaded: nothing waits for a restart.
    await click(button('Enable'));
    expect(view.container.querySelector('[role="status"]')?.textContent).toBe('research enabled.');
    expect(button('Restart profile')).toBeUndefined();
  });

  it('let the host label private memory', async () => {
    view = await mount(<MemoryPanel {...REF} status={{ status: 'ready', agent_id: 'agent-1', workspace_id: 'ws-1', retrieval: 'hybrid', storage: 'sqlite', reason: null }} title="Private to this agent" placeholder="Search this agent's memory" />);
    expect(view.container.querySelector('h3')?.textContent).toBe('Private to this agent');
    expect(view.container.querySelector('input')?.getAttribute('placeholder')).toBe("Search this agent's memory");
  });
});
