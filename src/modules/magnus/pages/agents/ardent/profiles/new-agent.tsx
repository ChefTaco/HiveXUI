// New Agent: creates an Ardent agent on a fleet node through Magnus (POST /ardent/agents) and follows
// the deploy operation step by step. The fleet profiles page shows it inline; the Studio can host the
// same component in a Drawer and hear the new agent through onDone.
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, ArrowRight, Brain, ExternalLink, Rocket, RotateCcw } from 'lucide-react';
import { Badge, Button, Field, Select, TextArea, TextInput, Toggle } from '@ui';
import { cn } from '@lib/cn';
import { errorMessage, MagnusApiError } from '../../../../api/errors';
import { useMagnusResource } from '../../../../api/use-resource';
import { ADMIN_ONLY, RequireRole } from '../../../../session';
import { identityFileName } from '../profile/editors';
import { deployAgent, listInstallations, readResource, resumeAgentOperation } from '../api';
import { providersSchema, skillsSchema, type ArdentInstallation } from '../schemas';
import { NodeCommandOwners } from '../command-owners';
import { agentOperationError, OperationChecklist, useAgentOperation } from './agent-operation';
import { EmberpathKeyField } from './emberpath-key-field';
import {
  agentRef,
  ARTIFACT_SIZES,
  buildRequest,
  emberpathKeyError,
  emberpathRefusal,
  emptyDraft,
  formatMiB,
  nodeChoices,
  skillList,
  starterIdentity,
  stoppedAt,
  suggestPort,
  validateStep,
  WIZARD_STEPS,
  type NewAgentDraft,
  type NodeChoice,
  type StepErrors,
  type WizardStep,
} from './new-agent-logic';
import './new-agent.css';

export interface NewAgentWizardProps {
  /** The fleet's Ardent installations, when the host already has them. Otherwise the wizard reads them. */
  installations?: readonly ArdentInstallation[] | undefined;
  /** The new agent's reference (`node~profile`), once the operator opens it after a successful deploy. */
  onDone: (agentRef: string) => void;
  /** Offers Cancel before the deploy starts. */
  onCancel?: (() => void) | undefined;
  /** The deploy was accepted and is running, for a host that shows the agent as being created. */
  onDeployStarted?: ((agentRef: string) => void) | undefined;
  /** A completed deploy, before the operator chooses to leave the wizard. */
  onDeployed?: ((agentRef: string) => void) | undefined;
  /** The label of the button that calls onDone after a successful deploy. */
  doneLabel?: string | undefined;
  className?: string | undefined;
}

/** ADMIN only, like every Ardent action. Other roles see why instead. */
export function NewAgentWizard(props: NewAgentWizardProps) {
  return (
    <RequireRole roles={ADMIN_ONLY} fallback={<p className={cn('m-0 text-sm text-text-muted', props.className)}>Creating Ardent agents needs the Magnus ADMIN role.</p>}>
      <Wizard {...props} />
    </RequireRole>
  );
}

const FieldError = ({ message }: { message: string | undefined }) => (message ? <span role="alert" className="text-xs text-danger">{message}</span> : null);

function StepRail({ step }: { step: WizardStep }) {
  return (
    <ol className="agent-wizard-rail" aria-label="New Agent steps">
      {WIZARD_STEPS.map((label, index) => (
        <li key={label} className={cn('agent-wizard-rail__step', index === step && 'agent-wizard-rail__step--current', index < step && 'agent-wizard-rail__step--done')} aria-current={index === step ? 'step' : undefined}>
          <span className="agent-wizard-rail__index num" aria-hidden="true">{index + 1}</span>
          <span className="agent-wizard-rail__label">{label}</span>
        </li>
      ))}
    </ol>
  );
}

function NodeStep({ draft, update, choices, errors }: StepProps & { choices: readonly NodeChoice[] }) {
  return (
    <div className="grid gap-4">
      <fieldset className="m-0 grid gap-2 border-0 p-0">
        <legend className="mb-2">Node</legend>
        {choices.length === 0 ? <p className="m-0 text-sm text-text-muted">No managed node reports an Ardent installation.</p> : null}
        {choices.map(({ installation, disabledReason }) => (
          <label key={installation.nodeId} className={cn('agent-wizard-choice', draft.nodeId === installation.nodeId && 'agent-wizard-choice--selected', disabledReason && 'agent-wizard-choice--disabled')}>
            <input type="radio" name="new-agent-node" value={installation.nodeId} checked={draft.nodeId === installation.nodeId} disabled={!!disabledReason}
              onChange={() => update({ nodeId: installation.nodeId, lucent: undefined, apiPort: String(suggestPort(installation) ?? '') })} />
            <span className="min-w-0">
              <span className="block font-medium">{installation.nodeName}</span>
              <span className="flex flex-wrap gap-x-2 font-mono text-xs text-text-muted">
                <span className="break-all">{installation.hostname}</span>
                <span aria-hidden="true">·</span>
                <span>Ardent {installation.version ?? 'version unknown'}</span>
                <span aria-hidden="true">·</span>
                <span>{installation.profiles.length} {installation.profiles.length === 1 ? 'profile' : 'profiles'}</span>
              </span>
              {disabledReason ? <span className="mt-1 block text-xs text-warning">{disabledReason}</span> : null}
            </span>
          </label>
        ))}
        <FieldError message={errors.nodeId} />
      </fieldset>
      <div className="form-grid form-grid--compact">
        <Field label="Profile ID" hint="Letters, digits, hyphens and underscores. It names the agent's service and its HiveMem identity.">
          <TextInput value={draft.profileId} maxLength={64} spellCheck={false} autoComplete="off" aria-invalid={!!errors.profileId}
            onChange={(profileId) => update({ profileId, ...(draft.identity === starterIdentity(draft.profileId) ? { identity: starterIdentity(profileId) } : {}) })} />
          <FieldError message={errors.profileId} />
        </Field>
        <Field label="API port" hint="The next free port on the node is suggested.">
          <TextInput type="number" inputMode="numeric" min={1024} max={65535} value={draft.apiPort} aria-invalid={!!errors.apiPort} onChange={(apiPort) => update({ apiPort })} />
          <FieldError message={errors.apiPort} />
        </Field>
      </div>
    </div>
  );
}

function IdentityStep({ draft, update, errors }: StepProps) {
  return (
    <div className="grid gap-3">
      <p className="m-0 text-sm text-text-muted">The agent reads both files on every turn. Start from these and make them its own; you can edit them later on the profile&apos;s Identity tab.</p>
      <div className="agent-wizard-identity">
        {(['soul', 'identity'] as const).map((kind) => (
          <Field key={kind} label={identityFileName(kind)} hint={kind === 'soul' ? 'Character and values: how it thinks and behaves.' : 'Role: what it works on and how.'}>
            <TextArea aria-label={identityFileName(kind)} spellCheck value={draft[kind]} onChange={(value) => update(kind === 'soul' ? { soul: value } : { identity: value })} className="agent-wizard-editor font-mono text-xs" />
            <FieldError message={errors[kind]} />
          </Field>
        ))}
      </div>
    </div>
  );
}

/** A sibling's selected llama.cpp endpoint and model, when both are literal values (not ${ENV} references). */
function sameModel(providers: { selected?: string | null | undefined; llamacpp?: Record<string, unknown> | undefined } | undefined) {
  const entry = providers?.selected === 'llamacpp' ? providers.llamacpp : undefined;
  const baseUrl = entry?.base_url, model = entry?.model;
  if (typeof baseUrl !== 'string' || typeof model !== 'string' || !/^https?:\/\//.test(baseUrl) || !model || model.includes('${')) return undefined;
  return { baseUrl, model };
}

function ModelStep({ draft, update, errors, installation, emberpathKey, setEmberpathKey }: StepProps & { installation: ArdentInstallation | undefined; emberpathKey: string; setEmberpathKey: (key: string) => void }) {
  // The skills a running profile on the node reports: every profile on a node shares its skill directory.
  const sibling = installation?.profiles.find((profile) => profile.running);
  const known = useMagnusResource((signal) => readResource(installation!.nodeId, sibling!.id, 'skills', skillsSchema, signal), [installation?.nodeId, sibling?.id], { enabled: !!installation && !!sibling });
  const skills = known.data?.skills ?? [];
  // The llama.cpp model a running profile on this node already uses, offered with one click.
  const siblingProviders = useMagnusResource((signal) => readResource(installation!.nodeId, sibling!.id, 'providers', providersSchema, signal), [installation?.nodeId, sibling?.id], { enabled: !!installation && !!sibling });
  const reuse = sameModel(siblingProviders.data);
  const reusing = draft.modelKind === 'llamacpp' && draft.baseUrl === reuse?.baseUrl && draft.model === reuse?.model;
  const lucent = installation?.extensions?.find(item => item.name === '@hivemagnus/lucent');
  const lucentHint = useId();
  const toggle = (name: string, on: boolean) => update({ skills: on ? [...draft.skills, name] : draft.skills.filter((item) => item !== name) });
  return (
    <div className="grid gap-5">
      <fieldset className="m-0 grid gap-3 border-0 p-0">
        <legend className="mb-1">Model</legend>
        {reuse && sibling && !reusing ? (
          <p className="m-0 flex flex-wrap items-center gap-2 text-sm">
            <span>
              {sibling.id} on this node uses <span className="font-mono">{reuse.model}</span> at <span className="break-all font-mono">{reuse.baseUrl}</span>.
            </span>
            <Button size="sm" onClick={() => update({ modelKind: 'llamacpp', baseUrl: reuse.baseUrl, model: reuse.model })}>
              Use the same model
            </Button>
          </p>
        ) : null}
        <div className="agent-wizard-pair">
          {([['emberpath', 'Emberpath alias', 'A model alias served by the Emberpath gateway Magnus is configured with.'], ['llamacpp', 'llama.cpp server', 'Any OpenAI-compatible server, by URL and model name.']] as const).map(([kind, label, hint]) => (
            <label key={kind} className={cn('agent-wizard-choice', draft.modelKind === kind && 'agent-wizard-choice--selected')}>
              <input type="radio" name="new-agent-model" value={kind} checked={draft.modelKind === kind} onChange={() => update({ modelKind: kind })} />
              <span><span className="block font-medium">{label}</span><span className="block text-xs text-text-muted">{hint}</span></span>
            </label>
          ))}
        </div>
        {draft.modelKind === 'emberpath' ? (
          <div className="form-grid">
            <Field label="Emberpath alias">
              <TextInput value={draft.alias} maxLength={200} spellCheck={false} placeholder="general" aria-invalid={!!errors.alias} onChange={(alias) => update({ alias })} />
              <FieldError message={errors.alias} />
            </Field>
            <EmberpathKeyField value={emberpathKey} onChange={setEmberpathKey} error={errors.emberpathKey} profileId={draft.profileId} />
          </div>
        ) : (
          <div className="form-grid">
            <Field label="Base URL">
              <TextInput value={draft.baseUrl} type="url" maxLength={2048} spellCheck={false} placeholder="http://192.0.2.20:8080/v1" aria-invalid={!!errors.baseUrl} onChange={(baseUrl) => update({ baseUrl })} />
              <FieldError message={errors.baseUrl} />
            </Field>
            <Field label="Model">
              <TextInput value={draft.model} maxLength={200} spellCheck={false} placeholder="model name" aria-invalid={!!errors.model} onChange={(model) => update({ model })} />
              <FieldError message={errors.model} />
            </Field>
          </div>
        )}
      </fieldset>
      <fieldset className="m-0 grid gap-2 border-0 p-0">
        <legend className="mb-1">Cognition</legend>
        <label className="check-field">
          <input type="checkbox" disabled={!lucent} checked={!!draft.lucent} aria-describedby={lucentHint}
            onChange={event => update({ lucent: event.target.checked && lucent ? { ...lucent, name: '@hivemagnus/lucent' } : undefined })} />
          Enable Lucent{lucent ? ` ${lucent.version}` : ' (requires a reviewed package on this node)'}
        </label>
        <p id={lucentHint} className="field-hint m-0">
          {LUCENT_HINT} In the profile YAML (Configuration tab), <code>plugins_config.lucent.screen</code> sets that screen model; with a reasoning model
          on llama.cpp, <code>providers.llamacpp.thinking: false</code> (Ardent 3.8.2 or later) makes Lucent's calls much faster.
        </p>
      </fieldset>
      <fieldset className="m-0 grid gap-2 border-0 p-0">
        <legend className="mb-1">Skills</legend>
        {skills.length ? (
          <div className="agent-wizard-skills">
            {skills.map((skill) => (
              <label key={skill.name} className="check-field">
                <input type="checkbox" checked={draft.skills.includes(skill.name)} onChange={(event) => toggle(skill.name, event.target.checked)} />
                <span className="min-w-0"><span className="block font-medium">{skill.name}</span>{skill.description ? <span className="block text-xs text-text-muted">{skill.description}</span> : null}</span>
              </label>
            ))}
          </div>
        ) : <p className="m-0 text-xs text-text-muted">{known.loading ? 'Reading the skills on this node…' : 'No running profile on this node lists its skills. Name them below.'}</p>}
        <Field label="More skills" hint="Comma-separated skill names. The profile template's default skills stay enabled.">
          <TextInput value={draft.extraSkills} spellCheck={false} placeholder="skill-name, another-skill" aria-invalid={!!errors.skills} onChange={(extraSkills) => update({ extraSkills })} />
          <FieldError message={errors.skills} />
        </Field>
      </fieldset>
      <div className="agent-wizard-pair">
        <div className="agent-wizard-note">
          <Toggle checked disabled onChange={() => undefined} label="HiveMem memory (required)" />
          <p className="m-0 mt-2 text-xs text-text-muted">
            Every new agent gets its own HiveMem identity. Magnus enrolls it, gives the node a credential only this profile reads, and points the
            profile&apos;s memory at it, private by default. Studio projects share knowledge through it, so it cannot be turned off.
          </p>
        </div>
        <Field label="Largest artifact" hint={`Applied on Ardent 2.2.0 or later${installation?.version ? `; this node runs ${installation.version}` : ''}.`}>
          <Select value={String(draft.artifactsMaxBytes)} onChange={(value) => update({ artifactsMaxBytes: Number(value) })}
            options={ARTIFACT_SIZES.map((size) => ({ value: String(size), label: `${formatMiB(size)}${size === 2 * 1024 * 1024 ? ' (Ardent default)' : ''}` }))} />
        </Field>
      </div>
    </div>
  );
}

/** Lucent's state store starts in mode off: nothing is recorded until an operator picks a mode. */
const LUCENT_STARTS_OFF = "It starts Off; choose a mode in Studio's Cognitive Lab.";
const LUCENT_HINT = "An optional self-observation extension. It starts Off and records nothing until you choose a mode in Studio's Cognitive Lab, where studies and calibrations run extra model calls as ordinary tasks and agent-written strategies wait for operator review until a screen model is set.";

const Fact = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="agent-wizard-fact"><dt className="text-xs text-text-muted">{label}</dt><dd className="m-0 break-words text-sm">{children}</dd></div>
);

function ReviewStep({ draft, installation }: { draft: NewAgentDraft; installation: ArdentInstallation | undefined }) {
  const skills = skillList(draft);
  return (
    <div className="grid gap-4">
      <dl className="agent-wizard-facts m-0">
        <Fact label="Node">{installation ? `${installation.nodeName} (${installation.hostname})` : draft.nodeId}</Fact>
        <Fact label="Profile"><span className="font-mono">{draft.profileId}</span> on port <span className="num">{draft.apiPort}</span></Fact>
        <Fact label="Model">{draft.modelKind === 'emberpath' ? <>Emberpath alias <span className="font-mono">{draft.alias}</span></> : <><span className="break-all font-mono">{draft.baseUrl}</span> · <span className="font-mono">{draft.model}</span></>}</Fact>
        {draft.modelKind === 'emberpath' ? <Fact label="Emberpath client key">Entered; Magnus checks it and writes it only to this agent</Fact> : null}
        {draft.lucent ? <Fact label="Cognition">Lucent {draft.lucent.version}. {LUCENT_STARTS_OFF}</Fact> : null}
        <Fact label="Skills">{skills.length ? skills.join(', ') : 'Template defaults only'}</Fact>
        <Fact label="HiveMem"><Badge tone="success" dot>Enrolled on deploy</Badge></Fact>
        <Fact label="Largest artifact">{formatMiB(draft.artifactsMaxBytes)}</Fact>
      </dl>
      <div className="agent-wizard-identity">
        {(['soul', 'identity'] as const).map((kind) => (
          <details key={kind} className="agent-wizard-preview" open>
            <summary className="text-sm font-medium">{identityFileName(kind)}</summary>
            <pre className="code-block m-0 mt-2 whitespace-pre-wrap">{draft[kind]}</pre>
          </details>
        ))}
      </div>
    </div>
  );
}

interface StepProps {
  draft: NewAgentDraft;
  update: (patch: Partial<NewAgentDraft>) => void;
  errors: StepErrors;
}

function Wizard({ installations: given, onDone, onCancel, onDeployStarted, onDeployed, doneLabel = 'Open profile', className }: NewAgentWizardProps) {
  const loaded = useMagnusResource((signal) => listInstallations(signal), [], { enabled: !given });
  const installations = given ?? loaded.data;
  const choices = useMemo(() => nodeChoices(installations ?? []), [installations]);
  const [step, setStep] = useState<WizardStep>(0);
  const [draft, setDraft] = useState<NewAgentDraft>(emptyDraft);
  const [errors, setErrors] = useState<StepErrors>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [operationId, setOperationId] = useState<string | null>(null);
  // The Emberpath client key lives here, apart from the draft, only until the request that carries it is sent.
  const [emberpathKey, setEmberpathKey] = useState('');
  // Resume answered EMBERPATH_KEY_REQUIRED: the server no longer holds the key, so the operator enters it again.
  const [resumeKey, setResumeKey] = useState<{ value: string; error: string | undefined } | null>(null);
  const { operation, note, follow } = useAgentOperation();
  const notified = useRef<string | null>(null);
  const installation = installations?.find((item) => item.nodeId === draft.nodeId);
  const update = (patch: Partial<NewAgentDraft>) => setDraft((current) => ({ ...current, ...patch }));

  // Start on the first node that can take an agent, with its next free port.
  const first = choices.find((choice) => !choice.disabledReason)?.installation;
  useEffect(() => {
    if (first && !draft.nodeId) update({ nodeId: first.nodeId, apiPort: String(suggestPort(first) ?? '') });
  }, [first?.nodeId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (operation?.status !== 'succeeded' || notified.current === operation.id) return;
    notified.current = operation.id;
    onDeployed?.(agentRef(operation.nodeId, operation.profile));
  }, [operation, onDeployed]);

  function next() {
    const found = validateStep(step, draft, choices, emberpathKey);
    setErrors(found);
    if (Object.keys(found).length === 0) setStep((step + 1) as WizardStep);
  }
  async function deploy() {
    // A key dropped after an earlier attempt is asked for again on the Model step.
    const missing = validateStep(2, draft, choices, emberpathKey);
    if (Object.keys(missing).length) {
      setErrors(missing);
      setStep(2);
      return;
    }
    let request: ReturnType<typeof buildRequest>;
    try {
      request = buildRequest(draft, emberpathKey);
    } finally {
      // The key is in the request now; the field never holds it again.
      setEmberpathKey('');
    }
    setBusy(true);
    setProblem('');
    try {
      const id = await deployAgent(request);
      setOperationId(id);
      setStep(4);
      follow(id);
      onDeployStarted?.(agentRef(draft.nodeId, draft.profileId));
    } catch (caught) {
      const refusal = caught instanceof MagnusApiError ? emberpathRefusal(caught.code) : undefined;
      if (refusal?.field) {
        // Show the refusal beside the field it is about, on the step that has it.
        setErrors({ [refusal.field]: refusal.message });
        setStep(2);
      } else setProblem(agentOperationError(caught, installation?.nodeName, 'The agent could not be deployed'));
    } finally {
      setBusy(false);
    }
  }
  async function resume() {
    if (!operationId) return;
    const key = resumeKey?.value;
    if (resumeKey) {
      const error = emberpathKeyError(resumeKey.value);
      if (error) { setResumeKey({ value: resumeKey.value, error }); return; }
      setResumeKey({ value: '', error: undefined });
    }
    setBusy(true);
    setProblem('');
    try {
      follow(await resumeAgentOperation(operationId, key ? { emberpath_client_key: key } : undefined));
      setResumeKey(null);
    } catch (caught) {
      const code = caught instanceof MagnusApiError ? caught.code : undefined;
      const refusal = emberpathRefusal(code);
      if (code === 'EMBERPATH_KEY_REQUIRED') setResumeKey({ value: '', error: key ? refusal?.message : undefined });
      else if (refusal?.field === 'emberpathKey' && key) setResumeKey({ value: '', error: refusal.message });
      else setProblem(agentOperationError(caught, installation?.nodeName, 'The deploy could not be resumed'));
    } finally {
      setBusy(false);
    }
  }

  if (!installations) {
    return <p className={cn('m-0 text-sm', loaded.error ? 'text-danger' : 'text-text-muted', className)} role={loaded.error ? 'alert' : undefined}>{loaded.error ? errorMessage(loaded.error, 'Ardent installations are unavailable') : 'Reading Ardent installations…'}</p>;
  }
  const status = operation?.status ?? 'running';
  return (
    <div className={cn('agent-wizard', className)}>
      <StepRail step={step} />
      <div className="agent-wizard-body">
        {step === 0 ? <NodeStep draft={draft} update={update} errors={errors} choices={choices} /> : null}
        {step === 1 ? <IdentityStep draft={draft} update={update} errors={errors} /> : null}
        {step === 2 ? <ModelStep draft={draft} update={update} errors={errors} installation={installation} emberpathKey={emberpathKey} setEmberpathKey={setEmberpathKey} /> : null}
        {step === 3 ? <ReviewStep draft={draft} installation={installation} /> : null}
        {step === 4 ? (
          <div className="grid gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={status === 'succeeded' ? 'success' : status === 'failed' ? 'danger' : 'info'} dot>{status === 'succeeded' ? 'Deployed' : status === 'failed' ? 'Stopped' : 'Deploying'}</Badge>
              <span className="text-sm text-text-muted"><span className="font-mono">{draft.profileId}</span> on {installation?.nodeName ?? draft.nodeId}</span>
            </div>
            <OperationChecklist operation={operation} kind="deploy" />
            {note ? <p role="status" className="m-0 text-sm text-warning">{note}</p> : null}
            {status === 'failed' ? <p role="alert" className="m-0 break-words text-sm text-danger">{stoppedAt(operation)} Finished steps are kept; Resume continues from the step that failed.</p> : null}
            {status === 'failed' && resumeKey ? (
              <div className="agent-wizard-note grid gap-2">
                <p className="m-0 text-sm">The Emberpath client key has not reached the agent yet, and Magnus no longer holds the one you entered. Enter it again to resume.</p>
                <EmberpathKeyField value={resumeKey.value} onChange={(value) => setResumeKey({ value, error: undefined })} error={resumeKey.error} profileId={draft.profileId} />
              </div>
            ) : null}
            {status === 'failed' && operation ? <NodeCommandOwners key={operation.attempts} nodeId={operation.nodeId} /> : null}
            {status === 'succeeded' ? <p role="status" className="m-0 text-sm text-success">The agent is running with its identity, model and HiveMem memory.</p> : null}
            {status === 'succeeded' && draft.lucent ? <p className="m-0 text-sm text-text-muted">Lucent {draft.lucent.version} is installed. {LUCENT_STARTS_OFF}</p> : null}
          </div>
        ) : null}
        {problem ? <p role="alert" className="m-0 mt-3 break-words text-sm text-danger">{problem}</p> : null}
      </div>
      <div className="agent-wizard-actions">
        {step < 4 && onCancel ? <Button variant="ghost" onClick={onCancel}>Cancel</Button> : null}
        {step > 0 && step < 4 ? <Button icon={<ArrowLeft className="size-4" />} disabled={busy} onClick={() => { setErrors({}); setProblem(''); setStep((step - 1) as WizardStep); }}>Back</Button> : null}
        {step < 3 ? <Button variant="primary" icon={<ArrowRight className="size-4" />} onClick={next}>Next</Button> : null}
        {step === 3 ? <Button variant="primary" icon={<Rocket className="size-4" />} loading={busy} onClick={() => void deploy()}>Deploy</Button> : null}
        {step === 4 && status === 'failed' ? <Button variant="primary" icon={<RotateCcw className="size-4" />} loading={busy} onClick={() => void resume()}>{resumeKey ? 'Resume with key' : 'Resume'}</Button> : null}
        {step === 4 && status === 'succeeded' ? <Button variant="primary" icon={<ExternalLink className="size-4" />} onClick={() => onDone(agentRef(draft.nodeId, draft.profileId))}>{doneLabel}</Button> : null}
        {step === 4 && status === 'running' ? <span className="inline-flex items-center gap-2 text-sm text-text-muted"><Brain className="size-4" aria-hidden="true" /> The deploy continues on the server if you leave this page.</span> : null}
      </div>
    </div>
  );
}
