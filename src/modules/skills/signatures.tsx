import { useCallback, useEffect, useState } from 'react';
import { productEnabled } from '../../lib/runtime';
import { HiveApiError } from '../../lib/api-error';
import {
  Badge,
  Button,
  CopyField,
  DataTable,
  EmptyState,
  LoadingRows,
  PageHeader,
  Panel,
  ResourceError,
  Select,
  StatCard,
  type DataTableColumn,
  type Tone,
} from '../../components/ui';
import { RelativeTime } from '../../components/relative-time';
import { signaturesApi, type SignatureOverview, type SignatureStatus } from './signatures-api';

type Api = Pick<typeof signaturesApi, 'me' | 'overview'>;
type ReleaseRow = SignatureOverview['releases'][number];

export const STATUS: Record<SignatureStatus, { label: string; tone: Tone; attention: boolean }> = {
  verified: { label: 'Verified', tone: 'success', attention: false },
  unsigned: { label: 'Unsigned', tone: 'warning', attention: true },
  unknown_key: { label: 'Unknown key', tone: 'warning', attention: true },
  invalid: { label: 'Invalid signature', tone: 'danger', attention: true },
  revoked_key: { label: 'Key revoked', tone: 'danger', attention: true },
  revoked: { label: 'Revoked', tone: 'danger', attention: true },
};
const FILTERS = [
  { value: 'all', label: 'All releases' },
  { value: 'attention', label: 'Needs attention' },
  ...Object.entries(STATUS).map(([value, { label }]) => ({ value, label })),
];
const short = (value: string) => `${value.slice(0, 12)}…`;

type Load =
  | { state: 'loading' }
  | { state: 'forbidden' }
  | { state: 'unsupported' }
  | { state: 'failed'; error: unknown }
  | { state: 'ready'; overview: SignatureOverview };

export default function SignaturesScreen() {
  if (!productEnabled('hiveskills'))
    return <EmptyState framed title="HiveSkills is not configured" message="The skills registry is not configured for this installation." />;
  return <Signatures api={signaturesApi} />;
}

/**
 * Publisher keys, release signature status, revocations and the transparency log head. Readable by
 * registry administrators only, exactly as the registry's own `GET /admin/signatures` is.
 */
export function Signatures({ api }: { api: Api }) {
  const [load, setLoad] = useState<Load>({ state: 'loading' });
  const [filter, setFilter] = useState('attention');
  const refresh = useCallback(async () => {
    setLoad({ state: 'loading' });
    try {
      const me = await api.me();
      if (!me.isAdmin) { setLoad({ state: 'forbidden' }); return; }
      setLoad({ state: 'ready', overview: await api.overview() });
    } catch (error) {
      if (error instanceof HiveApiError && (error.status === 401 || error.status === 403)) setLoad({ state: 'forbidden' });
      else if (error instanceof HiveApiError && error.status === 404) setLoad({ state: 'unsupported' });
      else setLoad({ state: 'failed', error });
    }
  }, [api]);
  useEffect(() => { void refresh(); }, [refresh]);

  const header = (
    <PageHeader
      eyebrow="HiveSkills"
      title="Signatures and keys"
      description="Publisher keys agent hosts trust, the signature status of every release, signed revocations and the transparency log."
      actions={<Button size="sm" onClick={() => void refresh()} disabled={load.state === 'loading'}>Refresh</Button>}
    />
  );
  if (load.state === 'loading') return <div className="grid gap-5">{header}<Panel><LoadingRows /></Panel></div>;
  if (load.state === 'forbidden')
    return <div className="grid gap-5">{header}<EmptyState framed title="Registry administrator access is required" message="Signatures, revocations and the transparency log are shown to HiveSkills registry administrators, the same accounts the registry lets read them." /></div>;
  if (load.state === 'unsupported')
    return <div className="grid gap-5">{header}<EmptyState framed title="This registry does not report signatures yet" message="Upgrade HiveSkills to a release with revocation lists and the transparency log to see them here." /></div>;
  if (load.state === 'failed')
    return <div className="grid gap-5">{header}<ResourceError error={load.error} title="Could not load signatures" onRetry={() => void refresh()} /></div>;

  const { overview } = load;
  const attention = overview.releases.filter((release) => STATUS[release.status].attention);
  const revokedKeys = overview.publisherKeys.filter((key) => key.revocation).length;
  const rows = filter === 'all' ? overview.releases : filter === 'attention' ? attention : overview.releases.filter((release) => release.status === filter);
  const columns: DataTableColumn<ReleaseRow>[] = [
    { key: 'skill', header: 'Skill', cell: (row) => <span className="cell-strong">{row.slug}</span> },
    { key: 'version', header: 'Version', className: 'cell-mono', cell: (row) => row.version },
    { key: 'status', header: 'Signature', cell: (row) => <Badge tone={STATUS[row.status].tone} dot>{STATUS[row.status].label}</Badge> },
    { key: 'key', header: 'Signed by', className: 'cell-mono', cell: (row) => row.signatureKeyId ?? '—' },
    { key: 'channels', header: 'Channels', cell: (row) => row.channels.length ? row.channels.join(', ') : 'Not promoted' },
    { key: 'digest', header: 'SHA-256', className: 'cell-mono', cell: (row) => <span title={row.sha256}>{short(row.sha256)}</span> },
    { key: 'created', header: 'Published', cell: (row) => <RelativeTime value={row.createdAt} /> },
  ];
  const revocations = overview.revocations;
  return (
    <div className="grid gap-5">
      {header}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Publisher keys" value={overview.publisherKeys.length} sub={revokedKeys ? `${revokedKeys} revoked` : overview.requireSignedReleases ? 'Signed uploads required' : 'Unsigned uploads allowed'} tone={revokedKeys ? 'danger' : 'neutral'} footer={false} />
        <StatCard label="Releases needing attention" value={attention.length} sub={`of ${overview.releases.length}${overview.releasesTruncated ? '+' : ''} releases`} tone={attention.some((release) => STATUS[release.status].tone === 'danger') ? 'danger' : attention.length ? 'warning' : 'success'} footer={false} />
        <StatCard label="Revocation list" value={revocations ? `#${revocations.sequence}` : 'None'} sub={revocations ? (revocations.expired ? 'Expired' : revocations.expiresAt ? 'Expires ' + new Date(revocations.expiresAt).toLocaleDateString() : 'Does not expire') : overview.revocationKeys.length ? 'Publish one before hosts pin revocation keys' : 'No revocation key configured'} tone={revocations?.expired ? 'danger' : 'neutral'} footer={false} />
        <StatCard label="Transparency log" value={overview.log.size} sub="entries" footer={false} />
      </div>

      <Panel title="Releases" description="Each release's signature, checked against the registry's pinned publisher keys and its current revocation list. Agent hosts check the same before they install anything."
        actions={<Select aria-label="Show releases" className="min-w-48" value={filter} onChange={setFilter} options={FILTERS} />}>
        <DataTable label="Release signatures" columns={columns} rows={rows} rowKey={(row) => `${row.slug}@${row.version}`}
          empty={filter === 'attention' ? 'Every release is signed by a pinned, unrevoked key' : 'No releases in this view'} />
        {overview.releasesTruncated ? <p className="pt-3 text-sm text-muted">Showing the newest {overview.releases.length} releases.</p> : null}
      </Panel>

      <div className="grid gap-5 xl:grid-cols-2">
        <Panel title="Publisher keys" description="Pinned on the registry (HIVE_SKILLS_PUBLISHER_KEYS). Pin the same keys on agent hosts.">
          <DataTable label="Publisher keys" rows={overview.publisherKeys} rowKey={(row) => row.keyId}
            empty="No publisher keys are pinned; releases are trusted by digest only"
            columns={[
              { key: 'id', header: 'Key id', className: 'cell-mono', cell: (row) => row.keyId },
              { key: 'key', header: 'Public key', className: 'cell-mono', cell: (row) => <span title={row.publicKey}>{short(row.publicKey)}</span> },
              { key: 'state', header: 'State', cell: (row) => row.revocation ? <span><Badge tone="danger" dot>Revoked</Badge> <span className="text-sm">{row.revocation.reason}</span></span> : <Badge tone="success" dot>Trusted</Badge> },
            ]} />
        </Panel>
        <Panel title="Revocation authority keys" description="Pinned separately (HIVE_SKILLS_REVOCATION_KEYS). Only these can sign a revocation list.">
          <DataTable label="Revocation authority keys" rows={overview.revocationKeys} rowKey={(row) => row.keyId}
            empty="No revocation authority key is configured"
            columns={[
              { key: 'id', header: 'Key id', className: 'cell-mono', cell: (row) => row.keyId },
              { key: 'key', header: 'Public key', className: 'cell-mono', cell: (row) => <span title={row.publicKey}>{short(row.publicKey)}</span> },
            ]} />
        </Panel>
      </div>

      <Panel title="Revocation list" description={revocations ? `Sequence ${revocations.sequence}, signed by ${revocations.signatureKeyId}, issued ${new Date(revocations.issuedAt).toLocaleString()}${revocations.expiresAt ? `, ${revocations.expired ? 'expired' : 'expires'} ${new Date(revocations.expiresAt).toLocaleString()}` : ''}.` : 'No revocation list has been published.'}
        tone={revocations?.expired ? 'danger' : undefined}>
        {revocations ? (
          <div className="grid gap-4">
            {revocations.expired ? <EmptyState compact tone="danger" title="This revocation list has expired" message="Agent hosts that pin revocation keys refuse to sync until the revocation authority publishes a fresh list." /> : null}
            <DataTable label="Revoked keys" rows={revocations.keys} rowKey={(row) => `${row.keyId}:${row.publicKey}`} empty="No keys are revoked"
              columns={[
                { key: 'id', header: 'Revoked key', className: 'cell-mono', cell: (row) => row.keyId },
                { key: 'key', header: 'Public key', className: 'cell-mono', cell: (row) => <span title={row.publicKey}>{short(row.publicKey)}</span> },
                { key: 'reason', header: 'Reason', cell: (row) => row.reason },
                { key: 'when', header: 'Revoked', cell: (row) => <RelativeTime value={row.revokedAt} /> },
              ]} />
            <DataTable label="Revoked releases" rows={revocations.releases} rowKey={(row) => `${row.slug}@${row.version}`} empty="No releases are revoked"
              columns={[
                { key: 'skill', header: 'Revoked release', cell: (row) => <span className="cell-strong">{row.slug} <span className="cell-mono">{row.version}</span></span> },
                { key: 'digest', header: 'SHA-256', className: 'cell-mono', cell: (row) => <span title={row.sha256}>{short(row.sha256)}</span> },
                { key: 'reason', header: 'Reason', cell: (row) => row.reason },
                { key: 'when', header: 'Revoked', cell: (row) => <RelativeTime value={row.revokedAt} /> },
              ]} />
          </div>
        ) : null}
      </Panel>

      <Panel title="Transparency log" description="Every publication, signature and revocation list, hash-chained and signed by the registry's log key. Pin the log key and verify the whole log with scripts/verify-transparency-log.mjs from HiveSkills.">
        <dl className="grid gap-3 text-sm">
          <div><dt className="text-muted">Entries</dt><dd>{overview.log.size} <span className="text-muted">(head signed <RelativeTime value={overview.log.signedAt} />)</span></dd></div>
          <div><dt className="text-muted">Head hash</dt><dd className="cell-mono"><CopyField value={overview.log.headHash} label="Copy head hash" /></dd></div>
          <div><dt className="text-muted">Known head (for --known-head)</dt><dd className="cell-mono"><CopyField value={`${overview.log.size}:${overview.log.headHash}`} label="Copy known head" /></dd></div>
          <div><dt className="text-muted">Log key {overview.log.logKey.keyId}</dt><dd className="cell-mono"><CopyField value={overview.log.logKey.publicKey} label="Copy log public key" /></dd></div>
        </dl>
      </Panel>
    </div>
  );
}

