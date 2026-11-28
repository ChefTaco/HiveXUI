import { useCallback, useEffect, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { Badge, Button, Panel, type Tone } from '../../components/ui';
import { readRegistryCatalog, useRegistry, type RegistryEntry } from '../../lib/registry';
import { PROSER_PRODUCT_ID, proserAppUrl, readProserStatus, type ProserStatus } from '../../lib/proser';

const statusView = (status: ProserStatus): { tone: Tone; label: string; message: string } => {
  switch (status.state) {
    case 'ready':
      return { tone: 'success', label: 'ready', message: 'Proser answered its readiness check.' };
    case 'not-ready':
      return {
        tone: 'warning',
        label: 'not ready',
        message: status.waiting.length ? `Proser answered, and these are not ready: ${status.waiting.join(', ')}.` : 'Proser answered that it is not ready.',
      };
    case 'unavailable':
      return {
        tone: 'danger',
        label: 'unavailable',
        message: status.reason === 'malformed' ? 'Proser sent a readiness answer this console cannot read.' : 'Proser did not answer its readiness check.',
      };
    default:
      return { tone: 'neutral', label: 'listed', message: 'The Hive Registry lists Proser. It has no route through this ingress, so open Proser to see its status.' };
  }
};

/**
 * Proser's card on the overview: only when the Hive Registry lists it, with its status and a link
 * out to the app. Books stay in Proser, behind its own sign-in, so the card shows no book data.
 */
export function ProserCard() {
  const registry = useRegistry();
  const listed = registry.status === 'ready' && registry.installed.has(PROSER_PRODUCT_ID);
  const [entry, setEntry] = useState<RegistryEntry | null | undefined>(undefined);
  const [status, setStatus] = useState<ProserStatus | null>(null);
  const [checking, setChecking] = useState(false);
  const check = useCallback(async (current: RegistryEntry | null) => {
    setChecking(true);
    try {
      setStatus(await readProserStatus(current?.connection ?? null));
    } finally {
      setChecking(false);
    }
  }, []);
  useEffect(() => {
    if (!listed) return;
    let active = true;
    void readRegistryCatalog((id) => id === PROSER_PRODUCT_ID).then(
      (entries) => entries.find((item) => item.product.id === PROSER_PRODUCT_ID) ?? null,
      () => null,
    ).then(async (found) => {
      if (!active) return;
      setEntry(found);
      const next = await readProserStatus(found?.connection ?? null);
      if (active) setStatus(next);
    });
    return () => { active = false; };
  }, [listed]);
  if (!listed) return null;
  const app = proserAppUrl(entry?.connection ?? null);
  const docs = entry?.product.links.documentation ?? entry?.connection?.documentation ?? null;
  const view = status ? statusView(status) : null;
  return (
    <Panel
      title={entry?.product.displayName ?? 'Proser'}
      eyebrow="Writing studio"
      aria-label="Proser"
      actions={entry?.connection?.browserPrefix ? <Button size="sm" loading={checking} onClick={() => void check(entry)}>Check Proser</Button> : undefined}
    >
      <div className="product-tile content-start">
        <div className="product-tile__row">
          <span className="product-tile__name">Status</span>
          {view ? <Badge tone={view.tone} dot>{view.label}</Badge> : <Badge>checking</Badge>}
        </div>
        <p role="status" className="text-sm text-text-muted">
          {entry === undefined ? 'Loading Proser from the Hive Registry.' : entry === null ? 'Proser is listed, but its Registry entry could not be loaded.' : view?.message ?? 'Checking Proser.'}
          {status && 'latencyMs' in status ? <span className="num data-figure"> {status.latencyMs} ms</span> : null}
        </p>
        {entry?.product.description ? <p className="text-sm text-text-muted">{entry.product.description}</p> : null}
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          {app ? (
            <a className="inline-flex items-center gap-1 text-sm text-accent" href={app} target="_blank" rel="noopener noreferrer">
              Open Proser
              <ExternalLink aria-hidden="true" className="size-3" />
            </a>
          ) : entry ? <span className="text-sm text-text-muted">Its Registry entry names no web app address.</span> : null}
          {docs ? (
            <a className="inline-flex items-center gap-1 text-sm text-accent" href={docs} target="_blank" rel="noopener noreferrer" aria-label="Proser: Documentation">
              Documentation
              <ExternalLink aria-hidden="true" className="size-3" />
            </a>
          ) : null}
        </div>
        <p className="text-sm text-text-muted">Books and manuscripts stay in Proser, behind its own sign-in.</p>
      </div>
    </Panel>
  );
}
