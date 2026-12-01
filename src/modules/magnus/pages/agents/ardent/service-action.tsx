import { useState } from 'react';
import { Button } from '@ui';
import { errorMessage } from '../../../api/errors';
import { HaloDot } from '../../../effects';
import { ActionConfirm } from '../../../ui/action-confirm';
import type { ArdentProfileClient } from './api';
import { serviceStateSchema, type ServiceState } from './schemas';

export type ServiceAction = 'service-start' | 'service-stop' | 'service-restart';

/**
 * Starts, stops or restarts one profile's service through the node's action route (Magnus
 * POST .../profiles/:profile/action), and checks the node acknowledged the service state.
 */
export async function runServiceAction(client: ArdentProfileClient, action: ServiceAction): Promise<ServiceState> {
  const result = await client.action(action, serviceStateSchema);
  if (!result.service) throw new Error('The node did not acknowledge the Ardent service state');
  return result;
}

/** What the operator confirms before a stop or a restart interrupts the profile. */
export function serviceConfirm(action: 'service-stop' | 'service-restart', profileId: string): { title: string; message: string; confirmLabel: string } {
  const verb = action === 'service-stop' ? 'Stop' : 'Restart';
  return { title: `${verb} this profile?`, message: `${verb} ${profileId} on this node? Work it is doing now is interrupted.`, confirmLabel: verb };
}

export const serviceFeedback = (profileId: string, state: ServiceState): string => `${profileId} ${state.running ? 'running' : 'stopped'} on this node.`;

/**
 * A Restart button for a saved change that activates on restart: the same action, confirmation and
 * node receipt as the Installations page's Restart, offered where the change was made.
 */
export function RestartOffer({ client, profileId, onRestarted }: { client: ArdentProfileClient; profileId: string; onRestarted?: (state: ServiceState) => void }) {
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState('');
  const confirm = serviceConfirm('service-restart', profileId);
  async function restart() {
    setConfirming(false);
    setBusy(true);
    setError('');
    try {
      onRestarted?.(await runServiceAction(client, 'service-restart'));
    } catch (caught) {
      setError(errorMessage(caught, 'The profile could not be restarted'));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <Button size="sm" loading={busy} disabled={busy} onClick={() => setConfirming(true)}>Restart profile</Button>
      {busy ? <span className="flex items-center gap-2 text-xs text-text-muted"><HaloDot tone="accent" />Waiting for node receipt…</span> : null}
      {error ? <span role="alert" className="text-xs text-danger">{error}</span> : null}
      <ActionConfirm open={confirming} title={confirm.title} message={confirm.message} confirmLabel={confirm.confirmLabel} onConfirm={() => void restart()} onCancel={() => setConfirming(false)} />
    </div>
  );
}
