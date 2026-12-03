import { describe, expect, it, vi } from 'vitest';

const { order, identity } = vi.hoisted(() => {
  const order: string[] = [];
  return { order, identity: { logout: vi.fn(async () => { order.push('oathweave'); }) } };
});
vi.mock('./runtime', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./runtime')>()),
  browserIdentity: () => identity,
  localSignIn: () => false,
}));
vi.mock('./transport', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./transport')>()),
  endChatSession: vi.fn(async () => { order.push('chattermost'); }),
}));
const { adminApi } = await import('./api');

describe('sign-out', () => {
  it('ends the chat session before the identity session forgets it', async () => {
    await adminApi.logout();
    expect(order).toEqual(['chattermost', 'oathweave']);
  });
});

describe('cross-tab sign-out', () => {
  async function seenByAnotherTab(signOut: () => Promise<unknown>): Promise<unknown[]> {
    const other = new BroadcastChannel('hivexui-session');
    const seen: unknown[] = [];
    other.onmessage = (event) => seen.push(event.data);
    await signOut();
    // A marker posted afterwards arrives after anything the sign-out posted.
    const marker = new BroadcastChannel('hivexui-session');
    marker.postMessage({ type: 'marker' });
    await vi.waitFor(() => expect(seen).toContainEqual({ type: 'marker' }));
    marker.close();
    other.close();
    const { resetSessionEvents } = await import('./session-events');
    resetSessionEvents();
    return seen.filter((message) => (message as { type?: string }).type !== 'marker');
  }

  it('tells the other tabs once the identity service ended the session', async () => {
    expect(await seenByAnotherTab(() => adminApi.logout())).toEqual([{ type: 'signed-out' }]);
  });

  it('leaves the other tabs signed in when the identity service fails to answer', async () => {
    identity.logout.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    expect(await seenByAnotherTab(() => expect(adminApi.logout()).rejects.toThrow('Failed to fetch'))).toEqual([]);
  });
});
