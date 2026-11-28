import { useEffect, useRef, useState } from 'react';
import { browserIdentity, productEnabled } from '../../lib/runtime';
import { can } from '../../lib/permissions';
import type { AdminUser } from '../../lib/types';
import {
  Panel,
  Button,
  Field,
  TextInput,
  TextArea,
  Select,
  Toggle,
  JsonBlock,
  CopyField,
  ConfirmDialog,
  PageHeader,
  EmptyState,
  LoadingRows,
  TableFrame,
} from '../../components/ui';
import { archiveQuery, isGzip, MAX_ARCHIVE_BYTES, MAX_ARCHIVE_QUERY, skillsApi as api, type UpdateStatus } from './api';
import { exportAuditRecords } from '../../lib/audit-export';
import { safeExternalUrl } from '../../lib/external-url';
import type {
  Skill,
  Release,
  Channel,
  Target,
  Audit,
  Receipt,
  DeploymentJob,
  ManagedDeployment, DeploymentCapabilities,
} from '../../../contracts/hiveskills.generated';
import { describeApiError } from '@lib/api-error';

export default function SkillsModule({
  currentUser,
}: {
  currentUser: AdminUser | null;
}) {
  if (!productEnabled('hiveskills'))
    return (
      <EmptyState
        framed
        title="HiveSkills is not configured"
        message="The skills registry is not configured for this installation."
      />
    );
  return <Registry currentUser={currentUser} />;
}
function Registry({ currentUser }: { currentUser: AdminUser | null }) {
  const [skills, setSkills] = useState<Skill[]>([]),
    [channels, setChannels] = useState<Channel[]>([]),
    [targets, setTargets] = useState<Target[]>([]),
    [audit, setAudit] = useState<Audit[]>([]),
    [receipts, setReceipts] = useState<Receipt[]>([]),
    [jobs, setJobs] = useState<DeploymentJob[]>([]);
  const [deploymentPreview,setDeploymentPreview]=useState<ManagedDeployment|null>(null),[deploymentCapabilities,setDeploymentCapabilities]=useState<DeploymentCapabilities|null>(null);
  const [admin, setAdmin] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [busy, setBusy] = useState(false),
    [loaded, setLoaded] = useState(false);
  const [selected, setSelected] = useState(''),
    [releases, setReleases] = useState<Release[]>([]),
    [version, setVersion] = useState(''),
    [channel, setChannel] = useState<'stable' | 'canary'>('canary');
  const [form, setForm] = useState({
      slug: '',
      name: '',
      description: '',
      homepage: '',
      enabled: true,
    }),
    [target, setTarget] = useState({
      name: '',
      host: '',
      username: '',
      enabled: true,
    }),
    [allowlist, setAllowlist] = useState('');
  const [upload, setUpload] = useState({
      version: '',
      notes: '',
      minHermesVersion: '',
      maxHermesVersion: '',
      signatureKeyId: '',
      signature: '',
    }),
    [progress, setProgress] = useState<{ sent: number; total: number } | null>(null),
    [file, setFile] = useState<File | null>(null),
    [oneTime, setOneTime] = useState(''),
    [confirm, setConfirm] = useState<'delete' | 'withdraw' | null>(null);
  const [updates, setUpdates] = useState<UpdateStatus | null>(null);
  const canWrite =
    admin &&
    (can(currentUser, 'hiveskills:write') ||
      can(currentUser, 'hiveskills:admin'));
  const canDeploy=admin&&(can(currentUser,'hiveskills:deploy')||can(currentUser,'hiveskills:admin'));
  async function refresh() {
    setError('');
    const catalog = await api.catalog();
    setSkills(catalog);
    const identity = await api.me();
    setAdmin(identity.isAdmin);
    if (identity.isAdmin) {
      const result = await Promise.allSettled([
        api.skills(),
        api.channels(),
        api.targets(),
        api.receipts(),
        api.deployments(),
        api.audit(),
        api.deploymentCapabilities(),
        api.updates(),
      ]);
      const [s, c, t, r, j, a,capabilities,update] = result;
      if (update?.status === 'fulfilled') setUpdates(update.value);
      if(capabilities?.status==='fulfilled')setDeploymentCapabilities(capabilities.value);
      if (s?.status === 'fulfilled') setSkills(s.value as Skill[]);
      if (c?.status === 'fulfilled') setChannels(c.value as Channel[]);
      if (t?.status === 'fulfilled') setTargets(t.value as Target[]);
      if (r?.status === 'fulfilled') setReceipts(r.value);
      if (j?.status === 'fulfilled') setJobs(j.value);
      if (a?.status === 'fulfilled') setAudit(a.value as Audit[]);
      const failures = result.filter((entry) => entry.status === 'rejected');
      if (failures.length)
        setError(
          'Some registry administration panels are unavailable for this identity.',
        );
    }
  }
  useEffect(() => {
    void refresh()
      .catch((e) =>
        setError(describeApiError(e, 'Registry unavailable')),
      )
      .finally(() => setLoaded(true));
    return () => setOneTime('');
  }, []);
  useEffect(() => {
    let active = true;
    setReleases([]);
    setVersion('');
    if (selected && admin)
      void api
        .releases(selected)
        .then((value) => {
          if (active) setReleases(value);
        })
        .catch((e) => {
          if (active) setError(String(e));
        });
    return () => {
      active = false;
    };
  }, [selected, admin]);
  async function run(action: () => Promise<unknown>, refreshAfter = true) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await action();
      if (refreshAfter) await refresh();
    } catch (e) {
      setError(describeApiError(e, 'Registry operation failed'));
    } finally {
      setBusy(false);
    }
  }
  function select(skill: Skill) {
    setSelected(skill.slug);
    setForm({ ...skill, homepage: skill.homepage ?? '' });
    setOneTime('');
  }
  const uploading = useRef<AbortController | null>(null);
  useEffect(() => () => uploading.current?.abort(), []);
  async function uploadArchive() {
    if (!file || !selected)
      throw Error('Choose a skill and a release archive.');
    if ((upload.signature.trim() === '') !== (upload.signatureKeyId.trim() === ''))
      throw Error('Enter both the publisher key ID and the signature, or neither.');
    const fields = {
      version: upload.version,
      notes: upload.notes,
      minHermesVersion: upload.minHermesVersion,
      maxHermesVersion: upload.maxHermesVersion,
      ...(upload.signature.trim() ? { signatureKeyId: upload.signatureKeyId.trim(), signature: upload.signature.trim() } : {}),
    };
    // A registry older than 1.10.0 takes only the JSON upload, whose base64 body caps the archive
    // lower. Release fields too long for a query string (long notes) go as JSON too.
    const fitsQuery = archiveQuery(fields).length <= MAX_ARCHIVE_QUERY;
    const raw = rawUploads(updates) && fitsQuery;
    const limit = raw ? MAX_ARCHIVE_BYTES : JSON_ARCHIVE_BYTES;
    if (!fitsQuery && rawUploads(updates) && file.size > limit)
      throw Error(`These release notes are too long to send with an archive over ${mib(JSON_ARCHIVE_BYTES)}. Shorten the notes, or the archive to ${mib(JSON_ARCHIVE_BYTES)} or less.`);
    if (file.size > limit)
      throw Error(`The archive is ${mib(file.size)}; the registry accepts at most ${mib(limit)}.`);
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!isGzip(bytes))
      throw Error('This file is not a gzip archive. Choose the release as a .tar.gz file.');
    const expected = Array.from(
      new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
    )
      .map((value) => value.toString(16).padStart(2, '0'))
      .join('');
    let release: Release;
    if (raw) {
      const controller = new AbortController();
      uploading.current = controller;
      setProgress({ sent: 0, total: file.size });
      try {
        release = await api.uploadArchive(selected, file, fields, {
          signal: controller.signal,
          onProgress: (sent, total) => setProgress({ sent, total: total ?? file.size }),
        });
      } catch (error) {
        if (controller.signal.aborted) throw Error('Upload cancelled. No release was stored unless the list below shows it.');
        throw error;
      } finally {
        uploading.current = null;
        setProgress(null);
      }
    } else {
      let binary = '';
      for (let index = 0; index < bytes.length; index += 32768)
        binary += String.fromCharCode(...bytes.subarray(index, index + 32768));
      release = await api.upload(selected, { ...fields, archiveBase64: btoa(binary) });
    }
    if (release.sha256 !== expected)
      throw Error(
        'Uploaded archive digest does not match. Do not promote this release.',
      );
    setReleases(await api.releases(selected));
    setFile(null);
    setNotice('Immutable release stored; review the digest before promotion.');
  }
  return (
    <div className="skills-module">
      <PageHeader
        title="Skills and assignments"
        description="Versioned archives, release channels and scoped agent distribution."
        actions={<Button onClick={() => { browserIdentity()?.retryConsent(); void run(refresh); }} loading={busy}>
          Refresh
        </Button>}
      />
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      <Panel title="Catalogue" eyebrow={`${skills.length} skills`}>
        <div className="check-list">
          {skills.map((skill) => (
            <div className="check-row" key={skill.slug}>
              <div>
                <strong>{skill.name}</strong>
                <span>
                  {skill.description} · {skill.enabled ? 'Enabled' : 'Disabled'}
                </span>
              </div>
              <Button onClick={() => select(skill)}>Open {skill.slug}</Button>
            </div>
          ))}
          {!skills.length && (loaded ? <EmptyState compact title="No skills yet" message="No skills have been registered." /> : <LoadingRows rows={3} />)}
        </div>
      </Panel>
      {admin && (
        <>
          <Panel title={selected ? 'Edit ' + selected : 'Register a skill'}>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void run(async () => {
                  const body = { ...form, homepage: form.homepage || null };
                  if (selected) await api.update(selected, body);
                  else {
                    const created = await api.create(body);
                    select(created);
                  }
                });
              }}
            >
              <div className="form-grid">
                {(['slug', 'name', 'homepage'] as const).map((key) => (
                  <Field
                    key={key}
                    label={
                      key === 'slug'
                        ? 'Skill identifier'
                        : key === 'name'
                          ? 'Name'
                          : 'Project URL'
                    }
                  >
                    <TextInput
                      value={form[key]}
                      disabled={
                        !canWrite || (key === 'slug' && Boolean(selected))
                      }
                      required={key !== 'homepage'}
                      onChange={(event) => setForm({ ...form, [key]: event })}
                    />
                  </Field>
                ))}
              </div>
              <Field label="Description">
                <TextArea
                  value={form.description}
                  required
                  disabled={!canWrite}
                  onChange={(event) => setForm({ ...form, description: event })}
                />
              </Field>
              <Toggle
                disabled={!canWrite}
                label="Enabled"
                checked={form.enabled}
                onChange={(enabled) => setForm({ ...form, enabled })}
              />
              <Button type="submit" disabled={!canWrite} loading={busy}>
                Save skill
              </Button>{' '}
              <Button
                type="button"
                onClick={() => {
                  setSelected('');
                  setForm({
                    slug: '',
                    name: '',
                    description: '',
                    homepage: '',
                    enabled: true,
                  });
                }}
              >
                New skill
              </Button>{' '}
              {selected && (
                <Button
                  type="button"
                  variant="danger"
                  disabled={!canWrite}
                  onClick={() => setConfirm('delete')}
                >
                  Delete skill
                </Button>
              )}
            </form>
          </Panel>
          {selected && (
            <Panel title="Immutable releases">
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  void run(uploadArchive);
                }}
              >
                <div className="form-grid">
                  {(
                    ['version', 'minHermesVersion', 'maxHermesVersion', 'signatureKeyId', 'signature'] as const
                  ).map((key) => (
                    <Field
                      label={
                        {
                          version: 'Version',
                          minHermesVersion: 'Minimum Hermes version',
                          maxHermesVersion: 'Maximum Hermes version',
                          signatureKeyId: 'Publisher key ID',
                          signature: 'Publisher signature',
                        }[key]
                      }
                      {...(key === 'signature' ? { hint: 'Optional; required when the registry accepts only signed releases' } : {})}
                      key={key}
                    >
                      <TextInput
                        value={upload[key]}
                        required={key === 'version'}
                        disabled={!canWrite}
                        onChange={(event) =>
                          setUpload({ ...upload, [key]: event })
                        }
                      />
                    </Field>
                  ))}
                </div>
                <Field label="Release notes">
                  <TextArea
                    value={upload.notes}
                    disabled={!canWrite}
                    onChange={(event) => setUpload({ ...upload, notes: event })}
                  />
                </Field>
                <Field label={`Archive (.tar.gz, up to ${mib(rawUploads(updates) ? MAX_ARCHIVE_BYTES : JSON_ARCHIVE_BYTES)})`}>
                  <input
                    type="file"
                    accept=".tar.gz,.tgz,application/gzip"
                    disabled={!canWrite || progress !== null}
                    onChange={(event) =>
                      setFile(event.target.files?.[0] ?? null)
                    }
                  />
                </Field>
                {progress ? (
                  <div className="flex flex-wrap items-center gap-2" role="status">
                    <progress aria-label="Upload progress" max={progress.total || 1} value={progress.sent} />
                    <span>
                      {progress.sent >= progress.total ? 'Sent; the registry is checking the archive.' : `Uploading ${mib(progress.sent)} of ${mib(progress.total)}`}
                    </span>
                    <Button type="button" variant="ghost" size="sm" onClick={() => uploading.current?.abort()}>
                      Cancel upload
                    </Button>
                  </div>
                ) : null}
                <Button
                  type="submit"
                  disabled={!canWrite || !file}
                  loading={busy}
                >
                  Upload release
                </Button>
              </form>
              {releases.map((release) => (
                <div className="check-row" key={release.version}>
                  <div>
                    <strong>{release.version}</strong>
                    <span>
                      {release.minHermesVersion ?? 'Any minimum'} –{' '}
                      {release.maxHermesVersion ?? 'Any maximum'}
                    </span>
                    <code className="break-all">
                      {release.sha256}
                    </code>
                  </div>
                </div>
              ))}
              <Field label="Release to promote">
                <Select
                  value={version}
                  onChange={setVersion}
                  options={[
                    { value: '', label: 'Choose a version' },
                    ...releases.map((release) => ({
                      value: release.version,
                      label: release.version,
                    })),
                  ]}
                />
              </Field>
              <Field label="Channel">
                <Select
                  value={channel}
                  onChange={(value) => setChannel(value as 'stable' | 'canary')}
                  options={[
                    { value: 'canary', label: 'Canary' },
                    { value: 'stable', label: 'Stable' },
                  ]}
                />
              </Field>
              <Button
                disabled={!canWrite || !version}
                loading={busy}
                onClick={() =>
                  void run(() => api.promote(selected, channel, version))
                }
              >
                Promote reviewed release
              </Button>{' '}
              <Button
                disabled={!canWrite}
                onClick={() => setConfirm('withdraw')}
              >
                Withdraw from {channel}
              </Button>
            </Panel>
          )}
          <Panel title="Channel assignments">
            {channels.length ? (
              <TableFrame label="Channel assignments">
                <table>
                  <thead>
                    <tr>
                      <th>Channel</th>
                      <th>Skill</th>
                      <th>Version</th>
                    </tr>
                  </thead>
                  <tbody>
                    {channels.map((entry) => (
                      <tr key={entry.channel + entry.skill_slug}>
                        <td>{entry.channel}</td>
                        <td>{entry.skill_slug}</td>
                        <td>{entry.version}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableFrame>
            ) : (
              <EmptyState compact title="No channel assignments" message="No releases have been assigned to a channel." />
            )}
          </Panel>
          <Panel title="Agent targets">
            <div className="check-list">
              {targets.map((entry) => (
                <div className="check-row" key={entry.name}>
                  <div>
                    <strong>{entry.name}</strong>
                    <span>{entry.enabled ? 'Enabled' : 'Disabled'}</span>
                  </div>
                  <Button
                    onClick={() => {
                      setTarget(entry);
                      setOneTime('');
                    }}
                  >
                    Configure
                  </Button>
                </div>
              ))}
              {!targets.length && <EmptyState compact title="No agent targets" message="Save a target below to distribute skills to an agent host." />}
            </div>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void run(() => api.target(target.name, target));
              }}
            >
              <div className="form-grid">
                {(['name', 'host', 'username'] as const).map((key) => (
                  <Field
                    key={key}
                    label={
                      {
                        name: 'Target name',
                        host: 'Host endpoint',
                        username: 'Host account',
                      }[key]
                    }
                  >
                    <TextInput
                      value={target[key]}
                      required
                      disabled={!canWrite}
                      onChange={(event) =>
                        setTarget({ ...target, [key]: event })
                      }
                    />
                  </Field>
                ))}
              </div>
              <Toggle
                disabled={!canWrite}
                label="Target enabled"
                checked={target.enabled}
                onChange={(enabled) => setTarget({ ...target, enabled })}
              />
              <Button type="submit" disabled={!canWrite} loading={busy}>
                Save target
              </Button>
            </form>
            <Field label="Allowed skill identifiers (comma separated; blank permits the selected channel catalogue)">
              <TextInput
                value={allowlist}
                onChange={(event) => setAllowlist(event)}
              />
            </Field>
            <p>
              Enrollment uses the {channel} channel. Re-enrollment replaces the
              target credential.
            </p>
            <Button
              disabled={!canWrite || !target.name}
              loading={busy}
              onClick={() =>
                void run(async () => {
                  setOneTime('');
                  const result = await api.enroll(target.name, {
                    channel,
                    ...(allowlist.trim()
                      ? {
                          skills: allowlist
                            .split(',')
                            .map((s) => s.trim())
                            .filter(Boolean),
                        }
                      : {}),
                  });
                  setOneTime(result.token);
                })
              }
            >
              Enroll target and show credential once
            </Button>
            {oneTime && (
              <>
                <CopyField label="One-time target credential" value={oneTime} />
                <Button onClick={() => setOneTime('')}>
                  Dismiss credential
                </Button>
              </>
            )}
          </Panel>
          <Panel title="Distribution receipts">
            {receipts.length ? (
              <TableFrame label="Distribution receipts">
                <table>
                  <thead>
                    <tr>
                      <th>Target</th>
                      <th>Channel</th>
                      <th>Latest agent report</th>
                      <th>Reported skills</th>
                    </tr>
                  </thead>
                  <tbody>
                    {receipts.map((entry) => {
                      const receipt = parseDetails(entry.receipt_json),
                        skills = parseDetails(
                          JSON.stringify(receipt.skills ?? {}),
                        );
                      return (
                        <tr key={entry.target}>
                          <td>{entry.target}</td>
                          <td>{entry.channel}</td>
                          <td>
                            {typeof receipt.status === 'string'
                              ? receipt.status
                              : 'Awaiting agent report'}
                            <br />
                            <small>Agent-reported; {entry.updated_at}</small>
                          </td>
                          <td>
                            {Object.entries(skills).map(([slug, value]) => (
                              <div key={slug}>
                                {slug}:{' '}
                                {String(
                                  parseDetails(JSON.stringify(value)).version ??
                                    'Unknown version',
                                )}
                              </div>
                            ))}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </TableFrame>
            ) : (
              <EmptyState compact title="No receipts yet" message="No agent distribution receipts have been received." />
            )}
          </Panel>
          <Panel title="Deployment jobs">
            <p>
              {deploymentCapabilities?.message??'Deployment capability is being checked.'}
            </p>
            {canDeploy&&deploymentCapabilities?.enabled&&<div className="button-row">{targets.filter(entry=>entry.enabled).map(entry=><Button key={entry.name} disabled={busy} onClick={()=>void run(async()=>{setDeploymentPreview(await api.prepareDeployment(entry.name))})}>Review deployment to {entry.name}</Button>)}</div>}
            {deploymentPreview&&<Panel title="Review exact skill deployment">
              <p>Target: {deploymentPreview.target}. This approval expires at {deploymentPreview.approval_expires_at} and can be used once.</p>
              <p>Publication SHA-256: <code>{deploymentPreview.publication_sha256}</code></p>
              <JsonBlock value={parseDetails(deploymentPreview.manifest_json)} />
              <p>Current status: {deploymentPreview.status}. {deploymentPreview.result??''}</p>
              {deploymentPreview.magnus_job_id&&<p>Magnus job: <code>{deploymentPreview.magnus_job_id}</code></p>}
              {deploymentPreview.status==='awaiting_approval'&&<Button disabled={!canDeploy||busy||Date.parse(deploymentPreview.approval_expires_at)<=Date.now()} onClick={()=>void run(async()=>{setDeploymentPreview(await api.approveDeployment(deploymentPreview.id,deploymentPreview.publication_sha256));setNotice('Approved once. Magnus will execute this exact publication; refresh to inspect its signed outcome.')})}>Approve exact publication</Button>}
              {['unknown','running'].includes(deploymentPreview.status)&&<Button disabled={!canDeploy||busy} onClick={()=>void run(async()=>{setDeploymentPreview(await api.reconcileDeployment(deploymentPreview.id))})}>Reconcile original receipt</Button>}
              <Button onClick={()=>setDeploymentPreview(null)}>Close review</Button>
            </Panel>}
            {jobs.length ? (
              <TableFrame label="Deployment jobs">
                <table>
                  <thead>
                    <tr>
                      <th>Target</th>
                      <th>Status</th>
                      <th>Outcome</th>
                      <th>Requested by</th>
                      <th>Updated</th>
                    </tr>
                  </thead>
                  <tbody>
                    {jobs.map((job) => (
                      <tr key={job.id}>
                        <td>{job.target}{['awaiting_approval','unknown','running'].includes(job.status)&&<Button disabled={busy} onClick={()=>void run(async()=>{setDeploymentPreview(await api.deployment(job.id))},false)}>Inspect original job</Button>}</td>
                        <td>{job.status}</td>
                        <td>{job.result ?? 'Awaiting outcome'}</td>
                        <td>{job.actor}</td>
                        <td>{job.updated_at}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableFrame>
            ) : (
              <EmptyState compact title="No deployment jobs" message="No deployment jobs have been recorded." />
            )}
          </Panel>
          {updates ? <RegistryRelease status={updates} /> : null}
          <Panel title="Registry audit">
            {audit.length ? (
              <TableFrame label="Registry audit">
                <table>
                  <thead>
                    <tr>
                      <th>When</th>
                      <th>Actor</th>
                      <th>Action</th>
                      <th>Subject</th>
                      <th>Details</th>
                    </tr>
                  </thead>
                  <tbody>
                    {audit.map((event) => (
                      <tr key={event.id}>
                        <td>{event.created_at}</td>
                        <td>{event.actor}</td>
                        <td>{event.action}</td>
                        <td>{event.subject}</td>
                        <td>
                          <details>
                            <summary>Event details</summary>
                            <JsonBlock value={parseDetails(event.details)} />
                          </details>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableFrame>
            ) : (
              <EmptyState compact title="No audit events" message="No registry audit events have been recorded." />
            )}
            <Button
              disabled={!audit.length || busy}
              onClick={() =>
                void run(async () => {
                  const last = audit.at(-1);
                  if (last) {
                    const next = await api.audit(last.id);
                    setAudit((previous) => [...previous, ...next]);
                  }
                }, false)
              }
            >
              Older events
            </Button>
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  const exported = await exportAuditRecords(api.auditExport);
                  setNotice(exported.truncated
                    ? `Saved the first ${exported.count} audit records; the export stops there. Collect the rest with Cindertrace or the API.`
                    : `Saved ${exported.count} audit records (HiveAuditRecord v1).`);
                }, false)
              }
            >
              Export audit records
            </Button>
          </Panel>
        </>
      )}
      <ConfirmDialog
        open={confirm !== null}
        title={
          confirm === 'delete' ? 'Delete this skill?' : 'Withdraw this release?'
        }
        message={
          confirm === 'delete'
            ? 'This removes the registry entry and its assignments. Retain required archives before continuing.'
            : `Agents following ${channel} will no longer receive this skill.`
        }
        onCancel={() => setConfirm(null)}
        onConfirm={() => {
          const action = confirm;
          setConfirm(null);
          void run(async () => {
            if (action === 'delete') {
              await api.remove(selected);
              setSelected('');
            } else await api.withdraw(selected, channel);
          });
        }}
      />
    </div>
  );
}

function parseDetails(value: string | null): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(value ?? '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

/** The registry's own release, and the newer one its update check found (`GET /admin/updates`). */
export function RegistryRelease({ status }: { status: UpdateStatus }) {
  const notes = safeExternalUrl(status.notesUrl);
  return (
    <Panel title="Registry release" eyebrow={`HiveSkills ${status.installed}`}>
      {!status.enabled ? (
        <p className="m-0 text-text-muted">Update checks are off for this registry (HIVE_UPDATE_CHECK). Upgrades come with the suite release.</p>
      ) : status.available ? (
        <div className="grid gap-1">
          <p className="m-0">
            HiveSkills <strong>{status.available}</strong> is available{status.summary ? `: ${status.summary}` : '.'}
          </p>
          {status.newRequiredEnv?.length ? <p className="m-0 text-sm">New required settings: {status.newRequiredEnv.map((entry) => entry.name).join(', ')}.</p> : null}
          {status.migrations?.length ? <p className="m-0 text-sm">Migrations: {[...new Set(status.migrations.map((entry) => entry.impact ?? 'unspecified'))].join(', ')}.</p> : null}
          {notes ? <a href={notes} target="_blank" rel="noopener noreferrer">Release notes</a> : null}
        </div>
      ) : (
        <p className="m-0">{status.error ?? 'This is the newest release the update check knows.'}</p>
      )}
      {status.checkedAt ? <p className="m-0 text-xs text-text-muted">Checked {status.checkedAt}{status.stale ? ' (out of date)' : ''}</p> : null}
    </Panel>
  );
}

/** The largest archive the JSON upload carries: its base64 body stays under HiveSkills' 70 MiB JSON limit. */
const JSON_ARCHIVE_BYTES = 48 * 1024 * 1024;
/** A size in MiB with one decimal, as the upload limit is stated. */
export function mib(bytes: number): string {
  return `${Math.round((bytes / (1024 * 1024)) * 10) / 10} MiB`;
}
/** Whether this registry takes a raw `application/gzip` upload: HiveSkills 1.10.0 and later, or a version it does not report. */
export function rawUploads(status: UpdateStatus | null): boolean {
  const match = status ? /^v?(\d+)\.(\d+)\.(\d+)/.exec(status.installed) : null;
  if (!match) return true;
  const [major, minor] = [Number(match[1]), Number(match[2])];
  return major > 1 || (major === 1 && minor >= 10);
}
