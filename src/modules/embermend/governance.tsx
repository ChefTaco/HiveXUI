// Embermend configuration and on-demand work: auto-remediation policies (`/policies`), assessment
// profiles (`POST /profiles`, `POST /profile-assignments`), recurring work (`GET` and `POST /schedules`),
// source scans (`POST /scans`) and the suite audit export (`GET /audit/export`). Each control
// appears only for the access Embermend grants it, every write is checked against the vendored
// contract before it is sent, and none is sent without a confirmation that says what it does.
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { z } from 'zod';
import {
  actionClassSchema,
  assessmentRequestSchema,
  entitySchema,
  hiveAuditPageSchema,
  jobSchema,
  policySchema,
  profileAssignmentSchema,
  profileSchema,
  scanRequestSchema,
  scheduleFilterSchema,
  schedulePageSchema,
  scheduleSchema,
  vulnerabilityAssessmentSchema,
  type Entity,
  type Policy,
  type ScanRequest,
} from '@contracts/embermend.generated';
import { Badge, Button, Field, Panel, Select, TextArea, TextInput, Toggle, useConfirm } from '../../components/ui';
import { exportAuditRecords } from '../../lib/audit-export';
import { HiveApiError } from '../../lib/api-error';
import { embermendError, embermendRequest, holds, type EmbermendAccess } from './api';

type Scope = EmbermendAccess['scope'];
type Assignment = z.infer<typeof profileAssignmentSchema>;
type Job = z.infer<typeof jobSchema>;
type Binding = Extract<Entity, { kind: 'source-binding' }>;
type Repository = Extract<Entity, { kind: 'repository' }>;
type Target = Extract<Entity, { kind: 'target' }>;

const list = (text: string): string[] => text.split(',').map((item) => item.trim()).filter(Boolean);
const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
const uuid = () => crypto.randomUUID();
const startOfDay = (date: string) => new Date(`${date}T00:00:00.000Z`).toISOString();
const endOfDay = (date: string) => new Date(`${date}T23:59:59.000Z`).toISOString();
const dateOf = (timestamp: string) => timestamp.slice(0, 10);
const today = () => new Date().toISOString().slice(0, 10);
/** The first problem a contract check found, in words with the field it concerns. */
function contractProblem(error: z.ZodError): string {
  const issue = error.issues[0];
  if (!issue) return 'The request does not match the Embermend contract.';
  return issue.path.length ? `${issue.path.join('.')}: ${issue.message}` : issue.message;
}
/** Builds a request, or says what is missing: `build` throws an Error whose message the form shows. */
function attempt<T>(build: () => T): { value: T; problem: null } | { value: null; problem: string } {
  try {
    return { value: build(), problem: null };
  } catch (error) {
    return { value: null, problem: error instanceof z.ZodError ? contractProblem(error) : error instanceof Error ? error.message : 'Check the fields.' };
  }
}

/** A list Embermend serves, read again with every refresh; `null` until it answers. */
function useList<T>(path: string, schema: z.ZodType<T>, reload: number, enabled = true): { rows: T[] | null; error: string; again: () => void } {
  const [rows, setRows] = useState<T[] | null>(null);
  const [error, setError] = useState('');
  const [local, setLocal] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    embermendRequest(path)
      .then((value) => {
        if (!active) return;
        setRows(z.array(schema).parse(value));
        setError('');
      })
      .catch((reason: unknown) => active && setError(embermendError(reason, 'Embermend did not answer')));
    return () => {
      active = false;
    };
  }, [path, reload, local, enabled]);
  return { rows, error, again: () => setLocal((value) => value + 1) };
}

/** Checkboxes for the targets in the caller's scope. */
function TargetChoice({ legend, scope, chosen, onChange }: { legend: string; scope: Scope; chosen: readonly string[]; onChange: (next: string[]) => void }) {
  if (!scope.targetIds.length) return <p>Your access covers no target.</p>;
  return (
    <fieldset className="grid gap-2">
      <legend className="field-label">{legend}</legend>
      {scope.targetIds.map((target) => (
        <label key={target} className="flex items-center gap-2">
          <input type="checkbox" checked={chosen.includes(target)} onChange={(event) => onChange(event.target.checked ? [...chosen, target] : chosen.filter((item) => item !== target))} />
          {target}
        </label>
      ))}
    </fieldset>
  );
}

/** A set of checkboxes over fixed options. */
function OptionChoice<T extends string>({ legend, options, chosen, onChange }: { legend: string; options: readonly T[]; chosen: readonly T[]; onChange: (next: T[]) => void }) {
  return (
    <fieldset className="flex flex-wrap gap-3">
      <legend className="field-label">{legend}</legend>
      {options.map((option) => (
        <label key={option} className="flex items-center gap-2">
          <input type="checkbox" checked={chosen.includes(option)} onChange={(event) => onChange(event.target.checked ? [...chosen, option] : chosen.filter((item) => item !== option))} />
          {option}
        </label>
      ))}
    </fieldset>
  );
}

/** The caller's scope, which every write here uses; throws while access is still loading. */
function scopeOf(access: EmbermendAccess | null): Scope {
  if (!access) throw new Error('Your access is still loading.');
  return access.scope;
}

const Problem = ({ problem }: { problem: string | null }) => (problem ? <p className="field-hint" role="status">{problem}</p> : null);

// ---------------------------------------------------------------------------------------------
// Policies

const ACTION_CLASSES = actionClassSchema.options;
const DISRUPTIONS = ['none', 'restart', 'reboot', 'outage'] as const;
type Disruption = (typeof DISRUPTIONS)[number];
type ActionClass = (typeof ACTION_CLASSES)[number];
interface PolicyDraft {
  id: string;
  enabled: boolean;
  classes: ActionClass[];
  disruptions: Disruption[];
  actionVersions: string;
  branches: string;
  environments: string;
  notBefore: string;
  expires: string;
  maxTargets: string;
  requireVerifiedRecovery: boolean;
}
const NEW_POLICY = '';
/** Action classes whose plans Embermend matches against the policy's branches too. */
const BRANCH_CLASSES: ReadonlySet<ActionClass> = new Set(['repository-write', 'merge', 'prepare', 'build', 'artifact-publish']);
const blankPolicy = (): PolicyDraft => ({ id: '', enabled: true, classes: [], disruptions: ['none'], actionVersions: '', branches: '', environments: '', notBefore: today(), expires: '', maxTargets: '1', requireVerifiedRecovery: true });
const draftOf = (policy: Policy): PolicyDraft => ({
  id: policy.id,
  enabled: policy.enabled,
  classes: [...policy.actionClasses],
  disruptions: [...policy.disruptions],
  actionVersions: (policy.actionVersions ?? []).join(', '),
  branches: policy.branches.join(', '),
  environments: policy.environments.join(', '),
  notBefore: dateOf(policy.notBefore),
  expires: dateOf(policy.expiresAt),
  maxTargets: String(policy.maxTargets),
  requireVerifiedRecovery: policy.requireVerifiedRecovery,
});

/** The policy body to send: a new policy at revision 1, or the next revision of `current`. */
export function policyFrom(draft: PolicyDraft, current: Policy | null, scope: Scope, existing: readonly Policy[]): Policy {
  const id = current?.id ?? draft.id.trim();
  if (!id) throw new Error('Name the policy.');
  if (!current && existing.some((policy) => policy.id === id)) throw new Error(`Policy ${id} exists. Choose it above to revise it.`);
  if (!draft.classes.length) throw new Error('Choose at least one action class the policy allows.');
  if (!draft.disruptions.length) throw new Error('Choose the disruption the policy accepts, at least none.');
  if (!draft.notBefore || !draft.expires) throw new Error('Choose when the policy starts and ends.');
  if (draft.expires < draft.notBefore) throw new Error('The policy must end on or after the day it starts.');
  const maxTargets = Number(draft.maxTargets);
  if (!Number.isInteger(maxTargets) || maxTargets < 1 || maxTargets > 1000) throw new Error('Allow 1 to 1000 targets per plan.');
  // Embermend matches a plan only against listed values: a missing or empty list matches nothing.
  const versions = list(draft.actionVersions);
  if (!versions.length) throw new Error('Name at least one action version the policy allows, such as file-mode.v1.');
  if (!list(draft.environments).length) throw new Error('Name at least one environment: a plan matches only an environment the policy lists.');
  if (draft.classes.some((item) => BRANCH_CLASSES.has(item)) && !list(draft.branches).length) throw new Error(`Name at least one branch: ${draft.classes.filter((item) => BRANCH_CLASSES.has(item)).join(', ')} actions match only a listed branch.`);
  // An unchanged day keeps the stored instant, so a revision does not move the window.
  const notBefore = current && dateOf(current.notBefore) === draft.notBefore ? current.notBefore : startOfDay(draft.notBefore);
  const expiresAt = current && dateOf(current.expiresAt) === draft.expires ? current.expiresAt : endOfDay(draft.expires);
  return policySchema.parse({
    id,
    revision: (current?.revision ?? 0) + 1,
    scope: current?.scope ?? scope,
    enabled: draft.enabled,
    actionVersions: versions,
    actionClasses: draft.classes,
    branches: list(draft.branches),
    environments: list(draft.environments),
    disruptions: draft.disruptions,
    notBefore,
    expiresAt,
    maxTargets,
    requireVerifiedRecovery: draft.requireVerifiedRecovery,
  });
}

/**
 * Auto-remediation policies (`GET /policies`). With the operator `policy` permission, define one or
 * revise it (`POST /policies`): an enabled policy lets a matching plan be authorized without a
 * separate approval, and every revision revokes what the earlier one authorized.
 */
export function PoliciesPanel({ access, reload }: { access: EmbermendAccess | null; reload: number }) {
  const policies = useList('policies', policySchema, reload);
  const canWrite = holds(access, 'policy', true);
  const [chosen, setChosen] = useState(NEW_POLICY);
  const [draft, setDraft] = useState<PolicyDraft>(blankPolicy);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // The policy just recorded, whose new revision refills the form once it is read back.
  const [saved, setSaved] = useState<{ id: string; revision: number } | null>(null);
  const [confirmAction, confirmDialog] = useConfirm();
  const current = policies.rows?.find((policy) => policy.id === chosen) ?? null;
  const built = attempt(() => {
    if (!access) throw new Error('Your access is still loading.');
    return policyFrom(draft, current, access.scope, policies.rows ?? []);
  });
  function choose(id: string) {
    setChosen(id);
    const policy = policies.rows?.find((item) => item.id === id);
    setDraft(policy ? draftOf(policy) : blankPolicy());
  }
  async function save() {
    const policy = built.value;
    if (!policy) return;
    const confirmed = await confirmAction({
      title: policy.revision === 1 ? `Create policy ${policy.id}` : `Record revision ${policy.revision} of ${policy.id}`,
      message: `${policy.enabled ? 'Enabled' : 'Disabled'}. Allows ${policy.actionClasses.join(', ')} actions (${(policy.actionVersions ?? []).join(', ')}) in ${policy.environments.join(', ')}${policy.actionClasses.some((item) => BRANCH_CLASSES.has(item)) ? ` on branches ${policy.branches.join(', ')}` : ''}, with ${policy.disruptions.join(', ')} disruption on up to ${plural(policy.maxTargets, 'target')} per plan, from ${dateOf(policy.notBefore)} until ${dateOf(policy.expiresAt)}${policy.requireVerifiedRecovery ? ', only with verified recovery' : ''}. ${policy.enabled ? 'A matching plan can then be authorized by this policy instead of a separate approval.' : 'No plan can be authorized by it while it is disabled.'}${policy.revision > 1 ? ' Authorizations made under the earlier revision are revoked.' : ''}`,
      confirmLabel: policy.revision === 1 ? 'Create policy' : 'Record revision',
      tone: 'warning',
    });
    if (!confirmed) return;
    setBusy(true);
    try {
      await embermendRequest('policies', policy);
      setError('');
      setChosen(policy.id);
      setSaved({ id: policy.id, revision: policy.revision });
      policies.again();
    } catch (reason) {
      setError(embermendError(reason, 'The policy could not be recorded'));
    } finally {
      setBusy(false);
    }
  }
  // Refill the form only when the policy just recorded comes back at its new revision. Any other
  // reload (Refresh, an observation) leaves edits in progress alone.
  useEffect(() => {
    if (!saved) return;
    const policy = policies.rows?.find((item) => item.id === saved.id && item.revision === saved.revision);
    if (!policy) return;
    setDraft(draftOf(policy));
    setSaved(null);
  }, [policies.rows, saved]);
  return (
    <Panel title="Auto-remediation policies" eyebrow={policies.rows ? plural(policies.rows.length, 'policy', 'policies') : undefined}>
      {confirmDialog}
      {policies.error ? <p role="alert">{policies.error}</p> : null}
      {policies.rows && policies.rows.length === 0 ? <p>No policy is defined. Every recommendation needs an operator&apos;s approval.</p> : null}
      {policies.rows?.length ? (
        <ul className="check-list m-0 p-0" aria-label="Auto-remediation policies">
          {policies.rows.map((policy) => (
            <li key={policy.id} className="check-row">
              <div>
                <strong>
                  {policy.id} · revision {policy.revision} <Badge tone={policy.enabled ? 'warning' : 'neutral'}>{policy.enabled ? 'enabled' : 'disabled'}</Badge>
                </strong>
                <span>
                  Allows {policy.actionClasses.join(', ')} · disruption {policy.disruptions.join(', ')} · up to {plural(policy.maxTargets, 'target')}
                  {policy.requireVerifiedRecovery ? ' · verified recovery required' : ''}
                </span>
                <span>
                  {new Date(policy.notBefore).toLocaleDateString()} to {new Date(policy.expiresAt).toLocaleDateString()}
                  {policy.branches.length ? ` · branches ${policy.branches.join(', ')}` : ''}
                  {policy.environments.length ? ` · environments ${policy.environments.join(', ')}` : ''}
                  {policy.actionVersions?.length ? ` · actions ${policy.actionVersions.join(', ')}` : ''}
                </span>
              </div>
            </li>
          ))}
        </ul>
      ) : null}
      {canWrite && access && policies.rows ? (
        <details className="mt-3">
          <summary>Define or revise a policy</summary>
          {error ? <p role="alert">{error}</p> : null}
          <div className="field-grid">
            <Field label="Policy">
              <Select value={chosen} onChange={choose} options={[{ value: NEW_POLICY, label: 'New policy' }, ...policies.rows.map((policy) => ({ value: policy.id, label: `${policy.id} (revision ${policy.revision})` }))]} />
            </Field>
            {current ? null : (
              <Field label="Policy ID">
                <TextInput value={draft.id} onChange={(id) => setDraft({ ...draft, id })} maxLength={200} />
              </Field>
            )}
            <Field label="Starts on">
              <TextInput type="date" value={draft.notBefore} onChange={(notBefore) => setDraft({ ...draft, notBefore })} />
            </Field>
            <Field label="Ends on">
              <TextInput type="date" min={draft.notBefore} value={draft.expires} onChange={(expires) => setDraft({ ...draft, expires })} />
            </Field>
            <Field label="Most targets per plan">
              <TextInput type="number" min={1} max={1000} value={draft.maxTargets} onChange={(maxTargets) => setDraft({ ...draft, maxTargets })} />
            </Field>
            <Field label="Action versions" hint="Comma-separated, such as file-mode.v1; a plan matches only the versions listed">
              <TextInput value={draft.actionVersions} onChange={(actionVersions) => setDraft({ ...draft, actionVersions })} />
            </Field>
            <Field label="Branches" hint="Comma-separated; needed for repository, merge, prepare, build and publish actions">
              <TextInput value={draft.branches} onChange={(branches) => setDraft({ ...draft, branches })} />
            </Field>
            <Field label="Environments" hint="Comma-separated, such as lab; a plan matches only the environments listed">
              <TextInput value={draft.environments} onChange={(environments) => setDraft({ ...draft, environments })} />
            </Field>
          </div>
          <OptionChoice legend="Action classes allowed" options={ACTION_CLASSES} chosen={draft.classes} onChange={(classes) => setDraft({ ...draft, classes })} />
          <OptionChoice legend="Disruption accepted" options={DISRUPTIONS} chosen={draft.disruptions} onChange={(disruptions) => setDraft({ ...draft, disruptions })} />
          <div className="flex flex-wrap gap-4 py-2">
            <Toggle label="Enabled" checked={draft.enabled} onChange={(enabled) => setDraft({ ...draft, enabled })} />
            <Toggle label="Require verified recovery" checked={draft.requireVerifiedRecovery} onChange={(requireVerifiedRecovery) => setDraft({ ...draft, requireVerifiedRecovery })} />
          </div>
          <Problem problem={built.problem} />
          <Button variant="primary" loading={busy} disabled={!built.value} onClick={() => void save()}>
            {current ? `Record revision ${current.revision + 1}` : 'Create policy'}
          </Button>
        </details>
      ) : null}
    </Panel>
  );
}

// ---------------------------------------------------------------------------------------------
// Profiles

const PROFILE_EXAMPLE = JSON.stringify(
  {
    id: 'ubuntu-baseline',
    version: '1.0.0',
    platform: 'ubuntu-24.04',
    description: 'Baseline host checks',
    rules: [{ id: 'ssh-password-auth', explanation: 'ssh-password-sign-in-disabled', capability: 'embermend:inventory.v1', field: 'configuration.sshd.passwordAuthentication', expected: false, actionVersion: 'ssh-policy.v1' }],
  },
  null,
  2,
);

/** Parses a profile the operator pasted, or says what is wrong with it. */
export function parseProfile(text: string): z.infer<typeof profileSchema> {
  if (!text.trim()) throw new Error('Paste the profile as JSON.');
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error('The profile is not valid JSON.');
  }
  return profileSchema.parse(value);
}

/**
 * Publishing an assessment profile version (`POST /profiles`) and assigning one to targets
 * (`POST /profile-assignments`). Both need the operator `policy` permission; a published version
 * is immutable.
 */
export function ProfileForms({ access, assignments, onChanged }: { access: EmbermendAccess; assignments: readonly Assignment[]; onChanged: () => void }) {
  const [text, setText] = useState('');
  const [profileId, setProfileId] = useState('');
  const [profileVersion, setProfileVersion] = useState('');
  const [targets, setTargets] = useState<string[]>([]);
  const [impact, setImpact] = useState('');
  const [supersedes, setSupersedes] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmAction, confirmDialog] = useConfirm();
  const profile = attempt(() => parseProfile(text));
  const assignment = attempt(() => {
    if (!profileId.trim() || !profileVersion.trim()) throw new Error('Name the profile and its version.');
    if (!targets.length) throw new Error('Choose at least one target.');
    if (!impact.trim()) throw new Error('Say what the assessment does to the targets.');
    return profileAssignmentSchema.parse({ id: 'assignment-draft', scope: access.scope, profileId: profileId.trim(), profileVersion: profileVersion.trim(), targetIds: targets, impact: impact.trim(), supersedes: supersedes || null });
  });
  async function publish() {
    const value = profile.value;
    if (!value) return;
    const confirmed = await confirmAction({
      title: `Publish ${value.id} ${value.version}`,
      message: `${value.platform} profile with ${plural(value.rules.length, 'rule')}. A published version never changes: to change its rules later, publish a new version.`,
      confirmLabel: 'Publish profile',
      tone: 'warning',
    });
    if (!confirmed) return;
    setBusy(true);
    try {
      await embermendRequest('profiles', value);
      setError('');
      setNotice(`Published ${value.id} ${value.version}. Assign it to targets to assess them.`);
      setProfileId(value.id);
      setProfileVersion(value.version);
      setText('');
    } catch (reason) {
      setError(embermendError(reason, 'The profile could not be published'));
    } finally {
      setBusy(false);
    }
  }
  async function assign() {
    const value = assignment.value;
    if (!value) return;
    const replaced = assignments.find((item) => item.id === value.supersedes);
    const confirmed = await confirmAction({
      title: `Assign ${value.profileId} ${value.profileVersion}`,
      message: `Assesses ${plural(value.targetIds.length, 'target')} (${value.targetIds.join(', ')}) against this profile. Impact: ${value.impact}${replaced ? ` It replaces the assignment of ${replaced.profileId} ${replaced.profileVersion}.` : ''}`,
      confirmLabel: 'Assign profile',
      tone: 'warning',
    });
    if (!confirmed) return;
    setBusy(true);
    try {
      await embermendRequest('profile-assignments', { ...value, id: `assignment-${uuid()}` });
      setError('');
      setNotice(`Assigned ${value.profileId} ${value.profileVersion} to ${plural(value.targetIds.length, 'target')}.`);
      setTargets([]);
      setImpact('');
      setSupersedes('');
      onChanged();
    } catch (reason) {
      setError(embermendError(reason, 'The profile could not be assigned'));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      {confirmDialog}
      {error ? <p role="alert">{error}</p> : null}
      {notice ? <p role="status">{notice}</p> : null}
      <details className="mt-3">
        <summary>Publish a profile version</summary>
        <Field label="Profile (JSON)" hint="id, version, platform and at least one rule, as the Embermend contract describes">
          <TextArea value={text} onChange={setText} rows={10} spellCheck={false} className="font-mono" placeholder={PROFILE_EXAMPLE} />
        </Field>
        <Problem problem={text.trim() ? profile.problem : null} />
        <Button variant="primary" loading={busy} disabled={!profile.value} onClick={() => void publish()}>
          Publish profile
        </Button>
      </details>
      <details className="mt-3">
        <summary>Assign a profile to targets</summary>
        <div className="field-grid">
          <Field label="Profile ID">
            <TextInput value={profileId} onChange={setProfileId} maxLength={200} />
          </Field>
          <Field label="Profile version">
            <TextInput value={profileVersion} onChange={setProfileVersion} maxLength={200} />
          </Field>
          <Field label="Replaces">
            <Select value={supersedes} onChange={setSupersedes} options={[{ value: '', label: 'No earlier assignment' }, ...assignments.map((item) => ({ value: item.id, label: `${item.profileId} ${item.profileVersion} · ${item.targetIds.join(', ')}` }))]} />
          </Field>
        </div>
        <TargetChoice legend="Targets to assess" scope={access.scope} chosen={targets} onChange={setTargets} />
        <Field label="Impact" hint="What the assessment does to the targets, such as read-only checks">
          <TextArea value={impact} onChange={setImpact} maxLength={4000} />
        </Field>
        <Problem problem={profileId || targets.length || impact ? assignment.problem : null} />
        <Button variant="primary" loading={busy} disabled={!assignment.value} onClick={() => void assign()}>
          Assign profile
        </Button>
      </details>
    </>
  );
}

// ---------------------------------------------------------------------------------------------
// Scans

const scanEntities = z.array(entitySchema);
interface ScanDraft {
  bindingId: string;
  commit: string;
  branch: string;
  pullRequest: string;
  included: string;
  excluded: string;
  mode: 'full' | 'incremental';
  workerTargetId: string;
  providerRef: string;
  allowRemoteModel: boolean;
  allowRepositoryExecution: boolean;
  maxFiles: string;
  maxBytes: string;
}
const blankScan = (): ScanDraft => ({ bindingId: '', commit: '', branch: '', pullRequest: '', included: '', excluded: '', mode: 'full', workerTargetId: '', providerRef: '', allowRemoteModel: false, allowRepositoryExecution: false, maxFiles: '2000', maxBytes: '5000000' });
const bindingsOf = (entities: readonly Entity[]) => entities.filter((entity): entity is Binding => entity.kind === 'source-binding');
const targetsOf = (entities: readonly Entity[]) => entities.filter((entity): entity is Target => entity.kind === 'target' && entity.lifecycle === 'active');
const repositoryOf = (entities: readonly Entity[], id: string) => entities.find((entity): entity is Repository => entity.kind === 'repository' && entity.id === id);
const labelOf = (entities: readonly Entity[], id: string) => entities.find((entity) => entity.id === id)?.label ?? id;

/** The scan request the draft describes, for the deadline and IDs given. */
export function scanRequestFrom(draft: ScanDraft, entities: readonly Entity[], scope: Scope, deadline: string, ids: { operationId: string; cancellationId: string }): ScanRequest {
  const binding = bindingsOf(entities).find((item) => item.id === draft.bindingId);
  if (!binding) throw new Error('Choose the source binding to scan.');
  const repository = repositoryOf(entities, binding.repositoryId);
  if (!repository) throw new Error('The repository of this source binding is not in your scope.');
  if (!/^[a-f0-9]{40,64}$/.test(draft.commit.trim())) throw new Error('Enter the full commit hash (40 to 64 lowercase hex characters).');
  if (!draft.workerTargetId) throw new Error('Choose the worker target that reads the source.');
  if (!draft.providerRef) throw new Error('This source binding names no model provider, so it cannot be scanned.');
  const pullRequest = draft.pullRequest.trim() ? Number(draft.pullRequest) : null;
  if (pullRequest !== null && (!Number.isInteger(pullRequest) || pullRequest < 1)) throw new Error('A pull request number is a positive whole number.');
  const included = list(draft.included);
  if (!included.length) throw new Error('Name at least one path to scan; . is the whole binding.');
  return scanRequestSchema.parse({
    repositoryId: repository.id,
    providerId: repository.providerId,
    commit: draft.commit.trim(),
    applicationId: binding.applicationId,
    scope,
    branch: draft.branch.trim() || null,
    pullRequest,
    includedPaths: included,
    excludedPaths: list(draft.excluded),
    profile: 'typescript-security.v1',
    mode: draft.mode,
    workerTargetId: draft.workerTargetId,
    operationId: ids.operationId,
    deadline,
    cancellationId: ids.cancellationId,
    maxFiles: Number(draft.maxFiles),
    maxBytes: Number(draft.maxBytes),
    sourcePolicy: { providerRef: draft.providerRef, allowRemoteModel: draft.allowRemoteModel, allowRepositoryExecution: draft.allowRepositoryExecution },
  });
}
const scanSummary = (request: ScanRequest, entities: readonly Entity[]) => {
  const repository = repositoryOf(entities, request.repositoryId);
  return `${repository ? `${repository.owner}/${repository.name}` : request.repositoryId} at ${request.commit.slice(0, 12)} (${request.includedPaths.join(', ')}, ${request.mode}) on worker ${labelOf(entities, request.workerTargetId)}. The source goes to model provider ${request.sourcePolicy.providerRef}; remote model ${request.sourcePolicy.allowRemoteModel ? 'allowed' : 'not allowed'}; running repository code ${request.sourcePolicy.allowRepositoryExecution ? 'allowed' : 'not allowed'}.`;
};

/** The scan fields, shared by an on-demand scan and a scheduled one. */
function ScanFields({ draft, onChange, entities }: { draft: ScanDraft; onChange: (draft: ScanDraft) => void; entities: readonly Entity[] }) {
  const bindings = bindingsOf(entities);
  const targets = targetsOf(entities);
  const binding = bindings.find((item) => item.id === draft.bindingId);
  function chooseBinding(id: string) {
    const next = bindings.find((item) => item.id === id);
    const workers = targets.filter((target) => target.targetKind === 'worker');
    onChange({
      ...draft,
      bindingId: id,
      included: next ? (next.includedPaths.length ? next.includedPaths.join(', ') : '.') : '',
      providerRef: next?.modelPolicy.providerRefs[0] ?? '',
      allowRemoteModel: false,
      allowRepositoryExecution: false,
      workerTargetId: draft.workerTargetId || (workers[0] ?? targets[0])?.id || '',
    });
  }
  if (!bindings.length) return <p>No source binding is in your scope. A repository is scanned through its binding to an application, which your coordinator records.</p>;
  return (
    <>
      <div className="field-grid">
        <Field label="Source binding">
          <Select value={draft.bindingId} onChange={chooseBinding} options={[{ value: '', label: 'Choose a binding' }, ...bindings.map((item) => { const repository = repositoryOf(entities, item.repositoryId); return { value: item.id, label: `${repository ? `${repository.owner}/${repository.name}` : item.repositoryId} → ${labelOf(entities, item.applicationId)}` }; })]} />
        </Field>
        <Field label="Commit" hint="The full hash of the revision to scan">
          <TextInput value={draft.commit} onChange={(commit) => onChange({ ...draft, commit })} spellCheck={false} maxLength={64} />
        </Field>
        <Field label="Branch" hint="Optional">
          <TextInput value={draft.branch} onChange={(branch) => onChange({ ...draft, branch })} maxLength={200} />
        </Field>
        <Field label="Pull request" hint="Optional number">
          <TextInput type="number" min={1} value={draft.pullRequest} onChange={(pullRequest) => onChange({ ...draft, pullRequest })} />
        </Field>
        <Field label="Paths to scan" hint={binding ? `Comma-separated, under ${binding.includedPaths.join(', ') || 'the binding'}` : 'Comma-separated'}>
          <TextInput value={draft.included} onChange={(included) => onChange({ ...draft, included })} />
        </Field>
        <Field label="Paths to skip" hint="Optional; the binding's own exclusions always apply">
          <TextInput value={draft.excluded} onChange={(excluded) => onChange({ ...draft, excluded })} />
        </Field>
        <Field label="Mode">
          <Select value={draft.mode} onChange={(mode) => onChange({ ...draft, mode: mode === 'incremental' ? 'incremental' : 'full' })} options={[{ value: 'full', label: 'Full' }, { value: 'incremental', label: 'Incremental' }]} />
        </Field>
        <Field label="Worker target">
          <Select value={draft.workerTargetId} onChange={(workerTargetId) => onChange({ ...draft, workerTargetId })} options={[{ value: '', label: 'Choose a target' }, ...targets.map((target) => ({ value: target.id, label: `${target.label} · ${target.targetKind}` }))]} />
        </Field>
        <Field label="Model provider">
          <Select value={draft.providerRef} onChange={(providerRef) => onChange({ ...draft, providerRef })} options={(binding?.modelPolicy.providerRefs ?? []).map((ref) => ({ value: ref, label: ref }))} />
        </Field>
        <Field label="Most files">
          <TextInput type="number" min={1} max={10000} value={draft.maxFiles} onChange={(maxFiles) => onChange({ ...draft, maxFiles })} />
        </Field>
        <Field label="Most bytes">
          <TextInput type="number" min={1} max={10000000} value={draft.maxBytes} onChange={(maxBytes) => onChange({ ...draft, maxBytes })} />
        </Field>
      </div>
      <div className="flex flex-wrap gap-4 py-2">
        <Toggle label="Allow a remote model" disabled={!binding?.modelPolicy.allowRemote} checked={draft.allowRemoteModel} onChange={(allowRemoteModel) => onChange({ ...draft, allowRemoteModel })} />
        <Toggle label="Allow running repository code" disabled={!binding?.modelPolicy.allowExecution} checked={draft.allowRepositoryExecution} onChange={(allowRepositoryExecution) => onChange({ ...draft, allowRepositoryExecution })} />
      </div>
    </>
  );
}

const SETTLED: ReadonlySet<Job['status']> = new Set(['completed', 'failed', 'unknown', 'canceled']);
/** Follows a queued job (`GET /jobs/{id}`) until it settles. */
function useJob(jobId: string | null): [Job | null, string] {
  const [job, setJob] = useState<Job | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    setJob(null);
    setError('');
    if (!jobId) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const controller = new AbortController();
    const read = async () => {
      try {
        const value = jobSchema.parse(await embermendRequest(`jobs/${encodeURIComponent(jobId)}`, undefined, controller.signal));
        if (!active) return;
        setJob(value);
        setError('');
        if (!SETTLED.has(value.status)) timer = setTimeout(() => void read(), 2000);
      } catch (reason) {
        if (active) setError(embermendError(reason, 'The scan job could not be read. Refresh to see its retained state.'));
      }
    };
    void read();
    return () => {
      active = false;
      controller.abort();
      if (timer) clearTimeout(timer);
    };
  }, [jobId]);
  return [job, error];
}

/**
 * A source scan on demand (`POST /scans`, the `assess` permission): a repository revision read
 * through its source binding by a worker target, then followed as a job until it settles.
 */
export function ScansPanel({ access, reload }: { access: EmbermendAccess | null; reload: number }) {
  const allowed = holds(access, 'assess');
  const entities = useList('entities', entitySchema, reload, allowed);
  const [draft, setDraft] = useState<ScanDraft>(blankScan);
  const [jobId, setJobId] = useState<string | null>(null);
  const [job, jobError] = useJob(jobId);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmAction, confirmDialog] = useConfirm();
  const rows = entities.rows ?? [];
  const built = attempt(() => scanRequestFrom(draft, rows, scopeOf(access), new Date(Date.now() + 3_600_000).toISOString(), { operationId: 'scan-draft', cancellationId: 'cancel-draft' }));
  if (!allowed || !access) return null;
  async function start() {
    if (!built.value || !access) return;
    if (!(await confirmAction({ title: 'Scan this source', message: `${scanSummary(built.value, rows)} The scan must finish within an hour.`, confirmLabel: 'Start scan', tone: 'warning' }))) return;
    setBusy(true);
    try {
      const request = scanRequestFrom(draft, rows, access.scope, new Date(Date.now() + 3_600_000).toISOString(), { operationId: `scan-${uuid()}`, cancellationId: `cancel-${uuid()}` });
      const queued = z.object({ jobId: z.string().min(1) }).parse(await embermendRequest('scans', request));
      setError('');
      setJobId(queued.jobId);
    } catch (reason) {
      setError(embermendError(reason, 'The scan could not be started'));
    } finally {
      setBusy(false);
    }
  }
  async function cancel() {
    if (!jobId) return;
    if (!(await confirmAction({ title: 'Cancel this scan', message: 'Embermend stops the scan at its next checkpoint; work already done stays recorded.', confirmLabel: 'Cancel scan', tone: 'danger' }))) return;
    try {
      await embermendRequest(`jobs/${encodeURIComponent(jobId)}/cancel`, {});
    } catch (reason) {
      setError(embermendError(reason, 'The cancellation could not be recorded'));
    }
  }
  return (
    <Panel title="Source scans" description="Scan a repository revision for security findings through its source binding.">
      {confirmDialog}
      {entities.error ? <p role="alert">{entities.error}</p> : null}
      {error ? <p role="alert">{error}</p> : null}
      {entities.rows ? (
        <details>
          <summary>Scan a repository revision</summary>
          <ScanFields draft={draft} onChange={setDraft} entities={rows} />
          <Problem problem={draft.bindingId ? built.problem : null} />
          <Button variant="primary" loading={busy} disabled={!built.value || Boolean(job && !SETTLED.has(job.status))} onClick={() => void start()}>
            Start scan
          </Button>
        </details>
      ) : null}
      {jobId ? (
        <div className="mt-3" role="status" aria-label="Scan progress">
          {job ? (
            <p className="m-0">
              Scan {job.status} · {Math.round(job.progress * 100)}%{job.cancelRequested ? ' · cancellation requested' : ''}
              {job.error ? ` · ${job.error}` : ''}
            </p>
          ) : (
            <p className="m-0">Scan queued.</p>
          )}
          {jobError ? <p className="m-0">{jobError}</p> : null}
          {job?.status === 'completed' ? <p className="m-0">Findings from this scan appear under Remaining security work after a refresh.</p> : null}
        </div>
      ) : null}
      {jobId && job && !SETTLED.has(job.status) && !job.cancelRequested ? <Button onClick={() => void cancel()}>Cancel scan</Button> : null}
    </Panel>
  );
}

// ---------------------------------------------------------------------------------------------
// Schedules

type ScheduleKind = 'assessment' | 'vulnerabilities' | 'scan';
const UNITS = { minutes: 60, hours: 3600, days: 86400 } as const;
type Unit = keyof typeof UNITS;
type Schedule = z.infer<typeof scheduleSchema>;
interface ScheduleDraft {
  id: string;
  kind: ScheduleKind;
  every: string;
  unit: Unit;
  firstRun: string;
  enabled: boolean;
  assignmentId: string;
  targets: string[];
  vulnerabilityTarget: string;
  vulnerabilityKind: 'ubuntu' | 'image';
  imageRef: string;
}
/** `<input type="datetime-local">` wants local time without a zone. */
function localInput(date: Date): string {
  const shifted = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return shifted.toISOString().slice(0, 16);
}
const blankSchedule = (): ScheduleDraft => ({ id: `schedule-${uuid().slice(0, 8)}`, kind: 'assessment', every: '1', unit: 'days', firstRun: localInput(new Date(Date.now() + 15 * 60_000)), enabled: true, assignmentId: '', targets: [], vulnerabilityTarget: '', vulnerabilityKind: 'ubuntu', imageRef: '' });
const describeInterval = (seconds: number) => (seconds % 86400 === 0 ? plural(seconds / 86400, 'day') : seconds % 3600 === 0 ? plural(seconds / 3600, 'hour') : plural(seconds / 60, 'minute'));

/** The schedule the draft describes: the work's payload is checked against its own request schema. */
export function scheduleFrom(draft: ScheduleDraft, scan: ScanDraft, entities: readonly Entity[], assignments: readonly Assignment[], scope: Scope): Schedule {
  const id = draft.id.trim();
  if (!id) throw new Error('Name the schedule.');
  const every = Number(draft.every);
  const intervalSeconds = every * UNITS[draft.unit];
  if (!Number.isInteger(intervalSeconds) || intervalSeconds < 300 || intervalSeconds > 2_592_000) throw new Error('Run it every 5 minutes to every 30 days.');
  const first = new Date(draft.firstRun);
  if (Number.isNaN(first.getTime())) throw new Error('Choose when it first runs.');
  const nextAt = first.toISOString();
  // Embermend sets each occurrence's own deadline; the stored one only has to be well formed.
  const deadline = new Date(first.getTime() + Math.min(intervalSeconds, 3600) * 1000).toISOString();
  let payload: unknown;
  if (draft.kind === 'assessment') {
    const assignment = assignments.find((item) => item.id === draft.assignmentId);
    if (!assignment) throw new Error('Choose the assigned profile to assess against.');
    if (!draft.targets.length) throw new Error('Choose at least one target.');
    payload = assessmentRequestSchema.parse({ id, scope, targetIds: draft.targets, profileId: assignment.profileId, profileVersion: assignment.profileVersion, deadline });
  } else if (draft.kind === 'vulnerabilities') {
    if (!draft.vulnerabilityTarget) throw new Error('Choose the target to check.');
    payload = vulnerabilityAssessmentSchema.parse({ id, scope, targetId: draft.vulnerabilityTarget, kind: draft.vulnerabilityKind, imageRef: draft.vulnerabilityKind === 'image' ? draft.imageRef.trim() : null, deadline });
  } else {
    payload = scanRequestFrom(scan, entities, scope, deadline, { operationId: id, cancellationId: `${id}-cancel` });
  }
  return scheduleSchema.parse({ id, scope, kind: draft.kind, payload, intervalSeconds, nextAt, enabled: draft.enabled });
}
const KIND_LABEL: Record<ScheduleKind, string> = { assessment: 'Profile assessment', vulnerabilities: 'Vulnerability check', scan: 'Source scan' };
function scheduleWork(schedule: Schedule, entities: readonly Entity[]): string {
  if (schedule.kind === 'assessment') {
    const payload = assessmentRequestSchema.parse(schedule.payload);
    return `assesses ${payload.targetIds.join(', ')} against ${payload.profileId} ${payload.profileVersion}`;
  }
  if (schedule.kind === 'vulnerabilities') {
    const payload = vulnerabilityAssessmentSchema.parse(schedule.payload);
    return `checks ${payload.targetId} for known vulnerabilities (${payload.kind === 'image' ? `image ${payload.imageRef}` : 'Ubuntu packages'})`;
  }
  return `scans ${scanSummary(scanRequestSchema.parse(schedule.payload), entities)}`;
}

type ScheduleFilter = z.infer<typeof scheduleFilterSchema>;
const SCHEDULE_PAGE = 50;
/** The `GET /schedules` query for one page; the filter is checked against the contract. */
export function schedulesPath(filter: ScheduleFilter, after?: string): string {
  const checked = scheduleFilterSchema.parse(filter);
  const query = new URLSearchParams({ limit: String(SCHEDULE_PAGE) });
  if (checked.kind) query.set('kind', checked.kind);
  if (checked.enabled) query.set('enabled', checked.enabled);
  if (after) query.set('after', after);
  return `schedules?${query.toString()}`;
}

/**
 * The schedules Embermend lists (`GET /schedules`, the `read` permission), one page at a time.
 * `unsupported` is true when Embermend answers 404: a release from before the list route.
 */
function useSchedules(filter: ScheduleFilter, reload: number, enabled: boolean) {
  const [rows, setRows] = useState<Schedule[] | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [unsupported, setUnsupported] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [local, setLocal] = useState(0);
  const key = `${filter.kind ?? ''}|${filter.enabled ?? ''}`;
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    setLoading(true);
    embermendRequest(schedulesPath(filter))
      .then((value) => {
        if (!active) return;
        const page = schedulePageSchema.parse(value);
        setRows(page.data);
        setNextCursor(page.nextCursor);
        setUnsupported(false);
        setError('');
      })
      .catch((reason: unknown) => {
        if (!active) return;
        if (reason instanceof HiveApiError && reason.status === 404) setUnsupported(true);
        else setError(embermendError(reason, 'Embermend did not list the schedules'));
      })
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [key, reload, local, enabled]);
  async function more() {
    if (!nextCursor) return;
    setLoading(true);
    try {
      const page = schedulePageSchema.parse(await embermendRequest(schedulesPath(filter, nextCursor)));
      setRows((current) => [...(current ?? []), ...page.data.filter((item) => !(current ?? []).some((known) => known.id === item.id))]);
      setNextCursor(page.nextCursor);
      setError('');
    } catch (reason) {
      setError(embermendError(reason, 'Embermend did not list more schedules'));
    } finally {
      setLoading(false);
    }
  }
  return { rows, nextCursor, unsupported, error, loading, more, again: () => setLocal((value) => value + 1) };
}

/** What a listed schedule does, or a plain note when its stored work does not match this contract. */
function scheduleSummary(schedule: Schedule, entities: readonly Entity[]): string {
  try {
    return `Embermend ${scheduleWork(schedule, entities)}`;
  } catch {
    return 'Its work is in a form this page does not read.';
  }
}

/**
 * Recurring work: a profile assessment, a vulnerability check or a source scan, run with the
 * access of whoever configured it. Anyone with `read` sees the schedules in their scope
 * (`GET /schedules`); configuring, disabling or enabling one (`POST /schedules`) needs the
 * operator `policy` permission and `assess`. Against an Embermend without the list route, the
 * page shows only the schedules configured here since it opened.
 */
export function SchedulesPanel({ access, reload }: { access: EmbermendAccess | null; reload: number }) {
  const canRead = holds(access, 'read');
  const allowed = holds(access, 'policy', true) && holds(access, 'assess');
  const [filter, setFilter] = useState<ScheduleFilter>({});
  const listed = useSchedules(filter, reload, canRead);
  const assignments = useList('profile-assignments', profileAssignmentSchema, reload, allowed);
  const entities = useList('entities', entitySchema, reload, canRead);
  const [draft, setDraft] = useState<ScheduleDraft>(blankSchedule);
  const [scan, setScan] = useState<ScanDraft>(blankScan);
  const [configured, setConfigured] = useState<Schedule[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmAction, confirmDialog] = useConfirm();
  const rows = entities.rows ?? [];
  const built = attempt(() => scheduleFrom(draft, scan, rows, assignments.rows ?? [], scopeOf(access)));
  const assignmentOptions = useMemo(() => (assignments.rows ?? []).map((item) => ({ value: item.id, label: `${item.profileId} ${item.profileVersion} · ${item.targetIds.join(', ')}` })), [assignments.rows]);
  if (!canRead || !access) return null;
  async function send(schedule: Schedule, title: string, message: string, confirmLabel: string) {
    if (!(await confirmAction({ title, message, confirmLabel, tone: 'warning' }))) return;
    setBusy(true);
    try {
      await embermendRequest('schedules', schedule);
      setError('');
      setConfigured((current) => [schedule, ...current.filter((item) => item.id !== schedule.id)]);
      setDraft(blankSchedule());
      listed.again();
    } catch (reason) {
      setError(embermendError(reason, 'The schedule could not be configured'));
    } finally {
      setBusy(false);
    }
  }
  function configure() {
    const schedule = built.value;
    if (!schedule) return;
    void send(
      schedule,
      `${schedule.enabled ? 'Schedule' : 'Disable'} ${schedule.id}`,
      schedule.enabled
        ? `Every ${describeInterval(schedule.intervalSeconds)} from ${new Date(schedule.nextAt).toLocaleString()}, Embermend ${scheduleWork(schedule, rows)}. It runs with your current access and stops if that access no longer allows it. A schedule with this ID is replaced.`
        : `Schedule ${schedule.id} stops running. Work it already queued keeps its recorded state.`,
      schedule.enabled ? 'Save schedule' : 'Disable schedule',
    );
  }
  function disable(schedule: Schedule) {
    void send({ ...schedule, enabled: false }, `Disable ${schedule.id}`, `Schedule ${schedule.id} stops running. Work it already queued keeps its recorded state.`, 'Disable schedule');
  }
  function enable(schedule: Schedule) {
    void send(
      { ...schedule, enabled: true },
      `Enable ${schedule.id}`,
      `Every ${describeInterval(schedule.intervalSeconds)}, ${scheduleSummary(schedule, rows)} Its next run is ${new Date(schedule.nextAt).toLocaleString()}, or as soon as Embermend next checks if that time has passed. It runs with your current access.`,
      'Enable schedule',
    );
  }
  // Listed schedules when Embermend lists them; otherwise those configured here.
  const shown = listed.unsupported ? configured : (listed.rows ?? []);
  const setKind = (kind: string) => setDraft({ ...draft, kind: kind === 'scan' || kind === 'vulnerabilities' ? kind : 'assessment' });
  let work: ReactNode = null;
  if (draft.kind === 'assessment') {
    work = (
      <>
        <Field label="Assigned profile">
          <Select
            value={draft.assignmentId}
            onChange={(assignmentId) => setDraft({ ...draft, assignmentId, targets: assignments.rows?.find((item) => item.id === assignmentId)?.targetIds.filter((id) => access.scope.targetIds.includes(id)) ?? [] })}
            options={[{ value: '', label: assignmentOptions.length ? 'Choose a profile' : 'No profile is assigned' }, ...assignmentOptions]}
          />
        </Field>
        <TargetChoice legend="Targets to assess" scope={access.scope} chosen={draft.targets} onChange={(targets) => setDraft({ ...draft, targets })} />
      </>
    );
  } else if (draft.kind === 'vulnerabilities') {
    work = (
      <div className="field-grid">
        <Field label="Target">
          <Select value={draft.vulnerabilityTarget} onChange={(vulnerabilityTarget) => setDraft({ ...draft, vulnerabilityTarget })} options={[{ value: '', label: 'Choose a target' }, ...access.scope.targetIds.map((id) => ({ value: id, label: labelOf(rows, id) }))]} />
        </Field>
        <Field label="Check">
          <Select value={draft.vulnerabilityKind} onChange={(kind) => setDraft({ ...draft, vulnerabilityKind: kind === 'image' ? 'image' : 'ubuntu' })} options={[{ value: 'ubuntu', label: 'Ubuntu packages' }, { value: 'image', label: 'Container image' }]} />
        </Field>
        {draft.vulnerabilityKind === 'image' ? (
          <Field label="Image" hint="An immutable reference, name@sha256:…">
            <TextInput value={draft.imageRef} onChange={(imageRef) => setDraft({ ...draft, imageRef })} spellCheck={false} />
          </Field>
        ) : null}
      </div>
    );
  } else {
    work = <ScanFields draft={scan} onChange={setScan} entities={rows} />;
  }
  return (
    <Panel title="Schedules" description="Recurring assessments, vulnerability checks and source scans. Each runs with the access of whoever configured it.">
      {confirmDialog}
      {assignments.error || entities.error ? <p role="alert">{assignments.error || entities.error}</p> : null}
      {error ? <p role="alert">{error}</p> : null}
      <div className="field-grid">
        <Field label="Show work">
          <Select value={filter.kind ?? ''} onChange={(kind) => setFilter({ ...filter, kind: kind === 'assessment' || kind === 'vulnerabilities' || kind === 'scan' ? kind : undefined })} options={[{ value: '', label: 'All work' }, ...(Object.keys(KIND_LABEL) as ScheduleKind[]).map((kind) => ({ value: kind, label: KIND_LABEL[kind] }))]} />
        </Field>
        <Field label="Show state">
          <Select value={filter.enabled ?? ''} onChange={(state) => setFilter({ ...filter, enabled: state === 'true' || state === 'false' ? state : undefined })} options={[{ value: '', label: 'Enabled and disabled' }, { value: 'true', label: 'Enabled only' }, { value: 'false', label: 'Disabled only' }]} />
        </Field>
      </div>
      {listed.error ? <p role="alert">{listed.error}</p> : null}
      {listed.unsupported ? <p>This Embermend does not list schedules yet, so this page shows only those configured here since it opened. To change or stop another one, configure it again with its schedule ID.</p> : null}
      {!listed.unsupported && listed.rows !== null && shown.length === 0 ? <p>{filter.kind || filter.enabled ? 'No schedule in your scope matches.' : 'No schedule is configured in your scope.'}</p> : null}
      {shown.length ? (
        <ul className="check-list m-0 p-0" aria-label={listed.unsupported ? 'Schedules configured here' : 'Schedules'}>
          {shown.map((schedule) => (
            <li key={schedule.id} className="check-row">
              <div>
                <strong>
                  {schedule.id} · {KIND_LABEL[schedule.kind]} <Badge tone={schedule.enabled ? 'success' : 'neutral'}>{schedule.enabled ? 'enabled' : 'disabled'}</Badge>
                </strong>
                <span>
                  Every {describeInterval(schedule.intervalSeconds)}, next {new Date(schedule.nextAt).toLocaleString()}. {scheduleSummary(schedule, rows)}
                </span>
              </div>
              {allowed ? (
                schedule.enabled ? (
                  <Button size="sm" disabled={busy} onClick={() => disable(schedule)}>
                    Disable {schedule.id}
                  </Button>
                ) : (
                  <Button size="sm" disabled={busy} onClick={() => enable(schedule)}>
                    Enable {schedule.id}
                  </Button>
                )
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {!listed.unsupported && listed.nextCursor ? (
        <Button size="sm" loading={listed.loading} onClick={() => void listed.more()}>
          Show more schedules
        </Button>
      ) : null}
      {allowed ? (
        <details className="mt-3">
          <summary>Configure a schedule</summary>
          <div className="field-grid">
            <Field label="Schedule ID" hint="An existing ID replaces that schedule">
              <TextInput value={draft.id} onChange={(id) => setDraft({ ...draft, id })} maxLength={180} />
            </Field>
            <Field label="Work">
              <Select value={draft.kind} onChange={setKind} options={(Object.keys(KIND_LABEL) as ScheduleKind[]).map((kind) => ({ value: kind, label: KIND_LABEL[kind] }))} />
            </Field>
            <Field label="Every">
              <TextInput type="number" min={1} value={draft.every} onChange={(every) => setDraft({ ...draft, every })} />
            </Field>
            <Field label="Unit">
              <Select value={draft.unit} onChange={(unit) => setDraft({ ...draft, unit: unit === 'minutes' || unit === 'hours' ? unit : 'days' })} options={[{ value: 'minutes', label: 'Minutes' }, { value: 'hours', label: 'Hours' }, { value: 'days', label: 'Days' }]} />
            </Field>
            <Field label="First run" hint="Your local time">
              <TextInput type="datetime-local" value={draft.firstRun} onChange={(firstRun) => setDraft({ ...draft, firstRun })} />
            </Field>
          </div>
          {work}
          <div className="py-2">
            <Toggle label="Enabled" checked={draft.enabled} onChange={(enabled) => setDraft({ ...draft, enabled })} />
          </div>
          <Problem problem={built.problem} />
          <Button variant="primary" loading={busy} disabled={!built.value} onClick={configure}>
            {draft.enabled ? 'Save schedule' : 'Disable schedule'}
          </Button>
        </details>
      ) : null}
    </Panel>
  );
}

// ---------------------------------------------------------------------------------------------
// Audit export

/** Reads one page of Embermend's suite audit export (`GET /audit/export`), checked against the contract. */
export async function readAuditPage(after?: string) {
  return hiveAuditPageSchema.parse(await embermendRequest(`audit/export?limit=200${after ? `&after=${encodeURIComponent(after)}` : ''}`));
}

/** Saves the installation's audit trail as HiveAuditRecord v1 JSON Lines (the `audit:read` permission). */
export function AuditExportPanel({ access, save }: { access: EmbermendAccess | null; save?: (lines: string, name: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  if (!holds(access, 'audit:read')) return null;
  async function run() {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const exported = await exportAuditRecords(readAuditPage, save, undefined, 'embermend');
      setNotice(exported.truncated ? `Saved the first ${exported.count} audit records; the export stops there. Collect the rest with Cindertrace or the API.` : `Saved ${exported.count} audit records (HiveAuditRecord v1).`);
    } catch (reason) {
      setError(embermendError(reason, 'The audit export is unavailable'));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Panel title="Audit records" description="Embermend's audit trail for your installation, oldest first, as JSON Lines. Cindertrace collects the complete trail.">
      {error ? <p role="alert">{error}</p> : null}
      {notice ? <p role="status">{notice}</p> : null}
      <Button loading={busy} onClick={() => void run()}>
        Export audit records
      </Button>
    </Panel>
  );
}
