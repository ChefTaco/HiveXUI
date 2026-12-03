import { useId, useState, type ReactNode } from 'react';
import { Check, FileText, ShieldAlert, X } from 'lucide-react';
import { Badge, Button, DataTable, EmptyState, LoadingRows, PageHeader, Panel, ResourceError, TextArea, type DataTableColumn } from '@ui';
import { formatTime, relativeTime } from '@lib/format';
import { useToast } from '../../../../../components/toast';
import { errorMessage } from '../../../api/errors';
import { useMagnusResource } from '../../../api/use-resource';
import { PageItem } from '../../../effects';
import { ADMIN_ONLY, useMagnusSession } from '../../../session';
import { ActionConfirm } from '../../../ui/action-confirm';
import { Fact } from '../shared/fx';
import { approveCapture, decisionErrorMessage, listHeldCaptures, readCaptureFiles, rejectCapture, type CaptureFile, type HeldCapture } from './api';
import { approvalEvidence, approvalMessage, formatBytes, hiddenCharacters, hostLabel, inReadingOrder, isExecutable, modeLabel, NOTE_MAX, profileLabel, rejectionMessage, revealHidden, waitingHeadline } from './model';
import { REASON_MAX } from './schemas';

const POLL_MS = 60_000;
const captureKey = (capture: HeldCapture): string => `${capture.slug}:${capture.revision}`;

type Decision = { capture: HeldCapture; kind: 'reject' } | { capture: HeldCapture; kind: 'approve'; files: CaptureFile[] };

/** A bounded text field for the confirmation, with its count shown so nothing is cut off unseen. */
function NoteField({ label, hint, value, max, onChange }: { label: string; hint: string; value: string; max: number; onChange: (value: string) => void }) {
  const id = useId();
  const hintId = useId();
  return (
    <div className="field mb-5">
      <label className="field-label" htmlFor={id}>{label}</label>
      <TextArea id={id} value={value} onChange={onChange} rows={2} maxLength={max} aria-describedby={hintId} />
      <span id={hintId} className="field-hint"><span className="num">{value.length}/{max}</span> characters. {hint}</span>
    </div>
  );
}

/** Approve or reject behind the shared confirmation. The caller renders `dialog` once. */
function useCaptureDecisions(onDecided: () => void): { ask: (decision: Decision) => void; busyKey: string | null; dialog: ReactNode } {
  const toast = useToast();
  const [asking, setAsking] = useState<Decision | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [note, setNote] = useState('');
  async function decide(decision: Decision, typed: string) {
    const { capture } = decision;
    setBusyKey(captureKey(capture));
    try {
      if (decision.kind === 'approve') {
        const result = await approveCapture(capture, approvalEvidence(capture, decision.files, typed));
        const assigned = result.assignedTargets;
        toast.success(`${capture.slug} is approved for other hosts`, `${assigned === undefined ? '' : `Its tags assign it to ${assigned} profile${assigned === 1 ? '' : 's'}. `}Each host installs it on its next sync.`);
      } else {
        await rejectCapture(capture, typed);
        toast.success(`${capture.slug} was rejected`, `No other host will get revision ${capture.revision}.`);
      }
    } catch (error) {
      toast.error(decision.kind === 'approve' ? `${capture.slug} could not be approved` : `${capture.slug} could not be rejected`, decisionErrorMessage(error, decision.kind));
    } finally {
      setBusyKey(null);
      onDecided();
    }
  }
  const approving = asking?.kind === 'approve';
  const dialog = (
    <ActionConfirm
      open={asking !== null}
      title={asking ? (approving ? `Approve ${asking.capture.slug} for other hosts?` : `Reject ${asking.capture.slug}?`) : ''}
      message={asking ? (approving ? approvalMessage(asking.capture) : rejectionMessage(asking.capture)) : ''}
      confirmLabel={approving ? 'Approve for other hosts' : 'Reject'}
      tone={approving ? 'primary' : 'danger'}
      onConfirm={() => {
        const decision = asking;
        setAsking(null);
        if (decision) void decide(decision, note);
      }}
      onCancel={() => setAsking(null)}
    >
      {approving
        ? <NoteField label="Note (optional)" hint="Magnus keeps it with the approval, beside a record of the files this page showed you." value={note} max={NOTE_MAX} onChange={setNote} />
        : <NoteField label="Reason (optional)" hint="Magnus records it in the audit log with your name." value={note} max={REASON_MAX} onChange={setNote} />}
    </ActionConfirm>
  );
  return {
    ask: (decision) => {
      setNote('');
      setAsking(decision);
    },
    busyKey,
    dialog,
  };
}

/** One file's contents, always as text: React writes it as a text node, so markup in a skill is shown, never run. */
function FileContents({ file }: { file: CaptureFile }) {
  const hidden = file.text === undefined ? 0 : hiddenCharacters(file.text);
  return (
    <section className="grid gap-2" aria-label={`Contents of ${file.path}`}>
      <div className="flex flex-wrap items-center gap-2">
        <h5 className="m-0 break-all font-mono text-sm font-semibold">{file.path}</h5>
        <Badge tone={isExecutable(file) ? 'warning' : 'neutral'}>{modeLabel(file.mode)}</Badge>
        <span className="num text-xs text-text-muted">{formatBytes(file.size)}</span>
      </div>
      {hidden > 0 ? (
        <p role="alert" className="m-0 flex items-start gap-2 rounded-control border border-warning bg-warning-soft px-3 py-2 text-sm">
          <ShieldAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warning" />
          <span>This file holds {hidden} hidden or direction-changing character{hidden === 1 ? '' : 's'}. Each is written out below as its code, for example &lt;U+202E&gt;, because such characters can make a script read differently from what it does.</span>
        </p>
      ) : null}
      {file.text === undefined ? (
        <p className="m-0 text-sm text-text-muted">This file is not text, so it cannot be shown here. SHA-256 <span className="num break-all">{file.sha256}</span>.</p>
      ) : (
        <pre tabIndex={0} role="region" aria-label={`Text of ${file.path}`} className="m-0 max-h-96 overflow-auto rounded-control bg-surface-raised p-3 font-mono text-xs whitespace-pre-wrap break-words">{hidden > 0 ? revealHidden(file.text) : file.text}</pre>
      )}
    </section>
  );
}

function CaptureCard({ capture, busy, anyBusy, onAsk }: { capture: HeldCapture; busy: boolean; anyBusy: boolean; onAsk: (decision: Decision) => void }) {
  const [reading, setReading] = useState(false);
  const contents = useMagnusResource((signal) => readCaptureFiles(capture, signal), [capture.slug, capture.revision], { enabled: reading });
  const files = contents.data;
  const hintId = useId();
  const columns: Array<DataTableColumn<HeldCapture['files'][number]>> = [
    { key: 'path', header: 'File', className: 'cell-mono', cell: (file) => <span className="break-all">{file.path}</span> },
    { key: 'mode', header: 'Kind', cell: (file) => <Badge tone={isExecutable(file) ? 'warning' : 'neutral'}>{modeLabel(file.mode)}</Badge> },
    { key: 'size', header: 'Size', className: 'cell-mono', cell: (file) => <span className="num whitespace-nowrap">{formatBytes(file.size)}</span> },
  ];
  return (
    <Panel
      as="article"
      aria-label={`${capture.slug}, revision ${capture.revision}`}
      title={<span className="break-all">{capture.slug}</span>}
      description={`Captured on ${hostLabel(capture)}, which already uses it. No other host has it.`}
      actions={<Badge tone="warning">waiting for approval</Badge>}
    >
      <div className="grid gap-4">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Fact label="Host that captured it">{hostLabel(capture)}</Fact>
          <Fact label="Profile">{profileLabel(capture)}</Fact>
          <Fact label="Revision"><span className="num">{capture.revision}</span></Fact>
          <Fact label="Captured">{formatTime(capture.createdAt)} <span className="whitespace-nowrap text-text-muted">({relativeTime(capture.createdAt)})</span></Fact>
          <Fact label="Installs into" className="col-span-2">{capture.installPath ? <span className="break-all font-mono">skills/{capture.installPath}</span> : 'unknown'}</Fact>
          <Fact label="Tags" className="col-span-2">{capture.tags.length ? capture.tags.join(', ') : 'none'}</Fact>
        </div>
        <div className="grid gap-2">
          <h4 className="m-0 text-sm font-semibold">Files in this skill</h4>
          {capture.files.length
            ? <DataTable label={`Files in ${capture.slug}`} columns={columns} rows={capture.files} rowKey={(file) => file.path} empty="This skill has no files." />
            : <p className="m-0 text-sm text-warning">Magnus could not read this capture&apos;s files. It cannot be reviewed here: reject it, or inspect it with the Magnus API.</p>}
        </div>
        {reading ? (
          <div className="grid gap-4">
            {files ? inReadingOrder(files).map((file) => <FileContents key={file.path} file={file} />)
              : contents.loading || contents.refreshing ? <div role="status" aria-label={`Reading the files of ${capture.slug}`}><LoadingRows rows={3} /></div>
                : <ResourceError error={contents.error} title="The files could not be read" onRetry={() => void contents.refresh()} />}
          </div>
        ) : null}
        <div className="grid gap-2">
          <div className="flex flex-wrap gap-2">
            {reading ? null : <Button icon={<FileText className="size-4" />} onClick={() => setReading(true)} aria-label={`Read the files of ${capture.slug}`}>Read the files</Button>}
            <Button variant="primary" icon={<Check className="size-4" />} disabled={!files || anyBusy} loading={busy} aria-describedby={files ? undefined : hintId} onClick={() => files && onAsk({ capture, kind: 'approve', files })} aria-label={`Approve for other hosts: ${capture.slug}`}>Approve for other hosts</Button>
            <Button variant="danger" icon={<X className="size-4" />} disabled={anyBusy} onClick={() => onAsk({ capture, kind: 'reject' })} aria-label={`Reject ${capture.slug}`}>Reject</Button>
          </div>
          {files ? null : <p id={hintId} className="m-0 text-sm text-text-muted">Read the files before you approve. Programs in a skill run with the agent&apos;s permissions.</p>}
        </div>
      </div>
    </Panel>
  );
}

/** Captured Hermes skills that wait for an administrator: read each one, then approve it for other hosts or reject it. */
export default function SkillCapturesPage() {
  const { can, hermes } = useMagnusSession();
  const isAdmin = can(ADMIN_ONLY);
  const waiting = useMagnusResource((signal) => listHeldCaptures(signal), [], { enabled: isAdmin && hermes, pollMs: POLL_MS });
  const { ask, busyKey, dialog } = useCaptureDecisions(() => void waiting.refresh());
  const data = waiting.data;
  return (
    <div className="page-stack">
      <PageItem>
        <PageHeader
          eyebrow="Hermes Agent"
          title="Captured skills"
          description="A Hermes agent wrote or changed these skills on one host. That host already uses them. The other hosts get a skill only after you approve it here."
        />
      </PageItem>
      <PageItem>
        {!isAdmin ? (
          <EmptyState framed title="Only a Magnus administrator can review captured skills" message="Ask an administrator to approve or reject the skills that are waiting." />
        ) : data === undefined ? (
          waiting.loading ? <div role="status" aria-label="Loading captured skills"><LoadingRows /></div> : <ResourceError error={waiting.error} title="Captured skills could not be loaded" onRetry={() => void waiting.refresh()} />
        ) : data === null ? (
          <EmptyState framed tone="warning" title="This Magnus does not offer the review of captured skills yet" message="Magnus, or the suite's ingress in front of it, is older than this page. Upgrade both, or approve a capture with the Magnus API as its Hermes registry guide describes." />
        ) : (
          <div className="grid gap-4">
            <div className="grid gap-1">
              <p className="m-0 text-base font-semibold" role="status">{waitingHeadline(data.total)}</p>
              {data.total > data.captures.length ? <p className="m-0 text-sm text-text-muted">This page shows the {data.captures.length} that have waited longest. The rest appear as you decide these.</p> : null}
              {waiting.error ? <p role="alert" className="m-0 text-sm text-warning">Showing the last list that loaded: {errorMessage(waiting.error)}</p> : null}
            </div>
            {data.captures.length === 0
              ? <EmptyState framed icon={<Check className="size-5" />} title="Nothing to review" message="When a Hermes agent writes or changes a skill on a host, it appears here until you approve or reject it." />
              : data.captures.map((capture) => <CaptureCard key={captureKey(capture)} capture={capture} busy={busyKey === captureKey(capture)} anyBusy={busyKey !== null} onAsk={ask} />)}
          </div>
        )}
      </PageItem>
      {dialog}
    </div>
  );
}
