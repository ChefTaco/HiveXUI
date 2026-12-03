import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { deleteNodeResponseSchema } from '@contracts/magnus/browser';
import { Button, ConfirmDialog, Field, Select, TextInput } from '@ui';
import { useToast } from '../../../../../components/toast';
import { magnus, segment } from '../../../api/client';
import { errorMessage } from '../../../api/errors';
import { FxPanel, PageItem } from '../../../effects';
import type { NodeRow } from './nodes-api';

type UnenrollmentTarget = Pick<NodeRow, 'id' | 'name' | 'hostname' | 'status'>;

export function NodeDangerOperations({ nodes, node, onUnenrolled }: {
  nodes?: readonly UnenrollmentTarget[];
  node?: UnenrollmentTarget;
  onUnenrolled: () => void;
}) {
  const toast = useToast();
  const [selectedId, setSelectedId] = useState('');
  const [target, setTarget] = useState<UnenrollmentTarget | null>(null);
  const [hostname, setHostname] = useState('');
  const [busy, setBusy] = useState(false);
  const selected = node ?? nodes?.find((entry) => entry.id === selectedId);
  const confirmed = !!target && hostname === target.hostname;

  async function unenroll() {
    if (!target || !confirmed || busy) return;
    setBusy(true);
    try {
      await magnus.delete(`/nodes/${segment(target.id)}`, deleteNodeResponseSchema);
      toast.success(`${target.name} unenrolled`);
      setTarget(null);
      setSelectedId('');
      onUnenrolled();
    } catch (error) {
      toast.error('The node could not be unenrolled', errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <PageItem>
      <FxPanel title="Danger Operations" aria-label="Danger Operations" fxTone="danger" interactive={false}>
        <p className="m-0 text-sm text-text-muted">
          Unenrolling permanently removes the node’s registration, credentials, and associated history from Magnus.
        </p>
        <div className="mt-4 flex flex-wrap items-end gap-3">
          {nodes ? (
            <div className="min-w-0 max-w-full">
              <Field label="Node to unenroll">
                <Select className="w-full" value={selectedId} onChange={setSelectedId} options={[
                  { value: '', label: 'Select a node' },
                  ...nodes.map((entry) => ({ value: entry.id, label: `${entry.name} (${entry.hostname}) · ${entry.status}` })),
                ]} />
              </Field>
            </div>
          ) : null}
          <Button variant="danger" icon={<Trash2 className="size-4" />} disabled={!selected} onClick={() => {
            if (!selected) return;
            setHostname('');
            setTarget(selected);
          }}>Unenroll node</Button>
        </div>
      </FxPanel>
      <ConfirmDialog
        open={!!target}
        title="Unenroll this node?"
        message={target ? `Unenroll “${target.name}” (${target.hostname}, ${target.status})? This permanently removes its registration, credentials, and associated history from Magnus.` : ''}
        confirmLabel="Unenroll node"
        confirmDisabled={!confirmed}
        loading={busy}
        onConfirm={() => void unenroll()}
        onCancel={() => { if (!busy) setTarget(null); }}
      >
        <Field label="Type the hostname to confirm">
          <TextInput value={hostname} onChange={setHostname} disabled={busy} autoComplete="off" spellCheck={false} />
        </Field>
      </ConfirmDialog>
    </PageItem>
  );
}
