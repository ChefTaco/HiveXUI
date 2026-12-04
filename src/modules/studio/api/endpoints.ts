// One function per Studio service route this console uses, typed by the vendored contract.
import { z } from 'zod';
import {
  activitySchema,
  agentOperationResponseSchema,
  buildDefinitionResponseSchema,
  definitionDeployCheckResponseSchema,
  type definitionDeployCheckRequestSchema,
  type definitionDeployRequestSchema,
  conversationResponseSchema,
  decisionResponseSchema,
  layoutResponseSchema,
  listConversationsResponseSchema,
  listDecisionsResponseSchema,
  listMessagesResponseSchema,
  messageSchema,
  deleteFileResponseSchema,
  listPeopleResponseSchema,
  projectMembersResponseSchema,
  purgeProjectResponseSchema,
  type putProjectMembersRequestSchema,
  fileResponseSchema,
  linkResponseSchema,
  listAgentsResponseSchema,
  listLinksResponseSchema,
  listTeamProposalsResponseSchema,
  listFilesResponseSchema,
  listProjectsResponseSchema,
  listTemplatesResponseSchema,
  teamProposalResponseSchema,
  projectResponseSchema,
  reindexProjectResponseSchema,
  teamStateSchema,
  templateDetailSchema,
  templateVersionSchema,
  validationResultSchema,
  type answerRequestSchema,
  type createConversationRequestSchema,
  type createDecisionRequestSchema,
  type createTaskRequestSchema,
  type postMessageRequestSchema,
  type putLayoutRequestSchema,
  type recipientSchema,
  type createLinkRequestSchema,
  type createProjectRequestSchema,
  type createTemplateRequestSchema,
  type createTemplateVersionRequestSchema,
  type putTeamDraftRequestSchema,
  type saveAsTemplateRequestSchema,
  type teamDraftBodySchema,
  type updateLinkRequestSchema,
  type updateProjectRequestSchema,
} from '@contracts/ardentstudio.generated';
import { segment, studio } from './client';
import { studioDeliverablesSchema, studioPostMessageSchema, studioSnapshotSchema, studioTaskListSchema, studioTaskSchema } from './execution';

export type Project = z.infer<typeof projectResponseSchema>;
export type ProjectSummary = z.infer<typeof listProjectsResponseSchema>['projects'][number];
export type StudioFile = z.infer<typeof fileResponseSchema>;
export type ReferenceLink = z.infer<typeof linkResponseSchema>;
export type KnowledgeSync = StudioFile['knowledge'];
export type TeamProposalRecord = z.infer<typeof teamProposalResponseSchema>;
export type TeamProposal = NonNullable<TeamProposalRecord['proposal']>;
/** The snapshot, with the recovery and ancestry Studio 0.5.0 adds to its tasks. */
export type Snapshot = z.infer<typeof studioSnapshotSchema>;
export type TeamState = z.infer<typeof teamStateSchema>;
export type TeamRevision = NonNullable<TeamState['current']>;
export type ValidationResult = z.infer<typeof validationResultSchema>;
export type ValidationIssue = ValidationResult['issues'][number];
export type TemplateSummary = z.infer<typeof listTemplatesResponseSchema>['templates'][number];
export type TemplateDetail = z.infer<typeof templateDetailSchema>;
export type TemplateVersion = z.infer<typeof templateVersionSchema>;
export type BuiltDefinition = z.infer<typeof buildDefinitionResponseSchema>;
export type DeployCheck = z.input<typeof definitionDeployCheckRequestSchema>;
export type DeployCheckResult = z.infer<typeof definitionDeployCheckResponseSchema>;
export type DefinitionDeploy = z.input<typeof definitionDeployRequestSchema>;
export type StudioAgentOperation = z.infer<typeof agentOperationResponseSchema>;
export type Task = z.infer<typeof studioTaskSchema>;
export type Conversation = z.infer<typeof conversationResponseSchema>;
export type Message = z.infer<typeof messageSchema>;
export type Decision = z.infer<typeof decisionResponseSchema>;
export type Activity = z.infer<typeof activitySchema>;
export type RoomLayoutRecord = NonNullable<z.infer<typeof layoutResponseSchema>['layout']>;
export type Deliverable = z.infer<typeof studioDeliverablesSchema>['deliverables'][number];
export type Recipient = z.input<typeof recipientSchema>;
export type PostMessage = z.input<typeof postMessageRequestSchema>;
export type CreateConversation = z.input<typeof createConversationRequestSchema>;
export type CreateDecision = z.input<typeof createDecisionRequestSchema>;
export type CreateTask = z.input<typeof createTaskRequestSchema>;
export type PutLayout = z.input<typeof putLayoutRequestSchema>;
export type Answer = z.input<typeof answerRequestSchema>;
export type Agent = z.infer<typeof listAgentsResponseSchema>['agents'][number];
export type AgentList = z.infer<typeof listAgentsResponseSchema>;
export type CreateProject = z.input<typeof createProjectRequestSchema>;
export type UpdateProject = z.input<typeof updateProjectRequestSchema>;
export type TeamDraftBody = z.input<typeof teamDraftBodySchema>;
export type PutTeamDraft = z.input<typeof putTeamDraftRequestSchema>;
export type CreateTemplate = z.input<typeof createTemplateRequestSchema>;
export type CreateTemplateVersion = z.input<typeof createTemplateVersionRequestSchema>;
export type SaveAsTemplate = z.input<typeof saveAsTemplateRequestSchema>;
export type CreateLink = z.input<typeof createLinkRequestSchema>;
export type UpdateLink = z.input<typeof updateLinkRequestSchema>;

type Signal = AbortSignal | undefined;
type Key = string | undefined;
const project = (id: string, rest = '') => `/projects/${segment(id)}${rest}`;

// Projects
export const listProjects = (query: { status?: 'active' | 'archived' | 'all'; q?: string; needs_review?: 'true' | 'false' }, signal?: Signal) =>
  studio.get('/projects', listProjectsResponseSchema, { query, signal }).then((result) => result.projects);
export const getProject = (id: string, signal?: Signal) => studio.get(project(id), projectResponseSchema, { signal });
export const createProject = (body: CreateProject, idempotencyKey?: Key) => studio.post('/projects', projectResponseSchema, { body, idempotencyKey });
export const updateProject = (id: string, body: UpdateProject, idempotencyKey?: Key) => studio.patch(project(id), projectResponseSchema, { body, idempotencyKey });
export const archiveProject = (id: string, idempotencyKey?: Key) => studio.post(project(id, '/archive'), projectResponseSchema, { idempotencyKey });
// Membership and purge (the ArdentStudio release after 0.6.1).
export type ProjectMembers = z.infer<typeof projectMembersResponseSchema>;
export type ProjectMembersWrite = z.input<typeof putProjectMembersRequestSchema>;
export type LinkedPerson = z.infer<typeof listPeopleResponseSchema>['people'][number];
export const getProjectMembers = (id: string, signal?: Signal) => studio.get(project(id, '/members'), projectMembersResponseSchema, { signal });
/** 409 VERSION_CONFLICT, 422 MEMBERS_NOT_ALLOWED, OWNER_REQUIRED or SELF_LOCKOUT. */
export const putProjectMembers = (id: string, body: ProjectMembersWrite, idempotencyKey?: Key) => studio.put(project(id, '/members'), projectMembersResponseSchema, { body, idempotencyKey });
/** People with an account link, by prefix; at most 50 with `truncated` when more match. Owners and admins only. */
export const listPeople = (q: string, signal?: Signal) => studio.get('/people', listPeopleResponseSchema, { query: { q }, signal });
/** Archived projects only, admins only: 409 PROJECT_NOT_ARCHIVED, TASKS_ACTIVE, FILE_IN_USE; 422 CONFIRMATION_MISMATCH. */
export const purgeProject = (id: string, confirmName: string, idempotencyKey?: Key) => studio.post(project(id, '/purge'), purgeProjectResponseSchema, { body: { confirm_name: confirmName }, idempotencyKey });
export const reopenProject = (id: string, idempotencyKey?: Key) => studio.post(project(id, '/reopen'), projectResponseSchema, { idempotencyKey });
export const getSnapshot = (id: string, signal?: Signal) => studio.get(project(id, '/snapshot'), studioSnapshotSchema, { signal });

// Files
export const listFiles = (id: string, signal?: Signal) => studio.get(project(id, '/files'), listFilesResponseSchema, { signal }).then((result) => result.files);
export const uploadFile = (id: string, file: Blob, name: string, mime: string, idempotencyKey?: Key, purpose: 'reference' | 'attachment' = 'reference') =>
  studio.upload(project(id, '/files'), fileResponseSchema, file, mime, { query: { name, purpose }, idempotencyKey });
export const reindexFile = (fileId: string, idempotencyKey?: Key) => studio.post(`/files/${segment(fileId)}/reindex`, fileResponseSchema, { idempotencyKey });
/** 409 FILE_IN_USE (details agents, roles) while a portrait or a team role names the file; 409 PROJECT_ARCHIVED.  Needs the ArdentStudio release after 0.5.1. */
export const deleteFile = (fileId: string, idempotencyKey?: Key) => studio.delete(`/files/${segment(fileId)}`, deleteFileResponseSchema, { idempotencyKey });
/** Queues every reference file and link of the project for HiveMem sync again.  Needs the ArdentStudio release after 0.5.1. */
export const reindexProject = (id: string, idempotencyKey?: Key) => studio.post(project(id, '/reindex'), reindexProjectResponseSchema, { idempotencyKey });

// Reference links
export const listLinks = (id: string, signal?: Signal) => studio.get(project(id, '/links'), listLinksResponseSchema, { signal }).then((result) => result.links);
/** 409 LINK_EXISTS when the project already holds this URL. */
export const createLink = (id: string, body: CreateLink, idempotencyKey?: Key) => studio.post(project(id, '/links'), linkResponseSchema, { body, idempotencyKey });
export const updateLink = (linkId: string, body: UpdateLink, idempotencyKey?: Key) => studio.patch(`/links/${segment(linkId)}`, linkResponseSchema, { body, idempotencyKey });
export const deleteLink = (linkId: string, idempotencyKey?: Key) => studio.delete(`/links/${segment(linkId)}`, linkResponseSchema, { idempotencyKey });
export const reindexLink = (linkId: string, idempotencyKey?: Key) => studio.post(`/links/${segment(linkId)}/reindex`, linkResponseSchema, { idempotencyKey });

// Templates
export const listTemplates = (query: { kind?: 'agent' | 'team'; source?: 'seed' | 'user'; archived?: 'true' | 'false' | 'all'; q?: string }, signal?: Signal) =>
  studio.get('/templates', listTemplatesResponseSchema, { query, signal }).then((result) => result.templates);
export const getTemplate = (id: string, signal?: Signal) => studio.get(`/templates/${segment(id)}`, templateDetailSchema, { signal });
export const getTemplateVersion = (id: string, version: number, signal?: Signal) => studio.get(`/templates/${segment(id)}/versions/${version}`, templateVersionSchema, { signal });
/** The agent definition (hive-agent-definition/1) an agent template version becomes, with what it leaves out. */
export const buildDefinition = (id: string, version: number) =>
  studio.post(`/templates/${segment(id)}/versions/${version}/definition`, buildDefinitionResponseSchema, { body: {} });
/**
 * Magnus's preflight of the version's definition for a node and bindings. An Emberpath-alias definition carries
 * the write-only emberpath_client_key (needs the ArdentStudio release after 0.7.0 and the Magnus release after 3.4.1).
 */
export const checkDefinitionDeploy = (id: string, version: number, body: DeployCheck) =>
  studio.post(`/templates/${segment(id)}/versions/${version}/deploy-check`, definitionDeployCheckResponseSchema, { body });
/** Create agent from definition: 409 PREFLIGHT_FAILED (error.details.problems) creates nothing. Same key rules as the check. */
export const deployDefinition = (id: string, version: number, body: DefinitionDeploy, idempotencyKey?: Key) =>
  studio.post(`/templates/${segment(id)}/versions/${version}/deploy`, agentOperationResponseSchema, { body, idempotencyKey });
export const getAgentOperation = (operationId: string, signal?: Signal) => studio.get(`/agents/operations/${segment(operationId)}`, agentOperationResponseSchema, { signal });
export const createTemplate = (body: CreateTemplate, idempotencyKey?: Key) => studio.post('/templates', templateDetailSchema, { body, idempotencyKey });
export const createTemplateVersion = (id: string, body: CreateTemplateVersion, idempotencyKey?: Key) =>
  studio.post(`/templates/${segment(id)}/versions`, templateDetailSchema, { body, idempotencyKey });
export const archiveTemplate = (id: string, archived: boolean, idempotencyKey?: Key) =>
  studio.post(`/templates/${segment(id)}/archive`, templateDetailSchema, { body: { archived }, idempotencyKey });

// Team assignment
export const getTeam = (id: string, signal?: Signal) => studio.get(project(id, '/team'), teamStateSchema, { signal });
export const putTeamDraft = (id: string, body: PutTeamDraft, idempotencyKey?: Key) => studio.put(project(id, '/team/draft'), teamStateSchema, { body, idempotencyKey });
/** Read-only on the service; it takes no idempotency key, so none is sent. */
export const validateTeam = (id: string, body: TeamDraftBody | undefined, signal?: Signal) =>
  studio.post(project(id, '/team/validate'), validationResultSchema, { body: body ? { body } : {}, signal });
export const publishTeam = (id: string, draftRevision: number, idempotencyKey?: Key) =>
  studio.post(project(id, '/team/publish'), teamStateSchema, { body: { draft_revision: draftRevision }, idempotencyKey });
export const applyTemplate = (id: string, templateId: string, version: number, replaceDraft: boolean, idempotencyKey?: Key) =>
  studio.post(project(id, '/team/apply-template'), teamStateSchema, { body: { template_id: templateId, version, replace_draft: replaceDraft }, idempotencyKey });
/** Asks one agent for a team proposal; nothing is applied. Without agentRef the bound coordinator is asked. */
export const proposeTeam = (id: string, agentRef: string | undefined, idempotencyKey?: Key) =>
  studio.post(project(id, '/team/propose'), teamProposalResponseSchema, { body: agentRef ? { agent_ref: agentRef } : {}, idempotencyKey });
/** Newest first, at most 20. */
export const listTeamProposals = (id: string, signal?: Signal) => studio.get(project(id, '/team/proposals'), listTeamProposalsResponseSchema, { signal }).then((result) => result.proposals);
export const saveTeamAsTemplate = (id: string, body: SaveAsTemplate, idempotencyKey?: Key) =>
  studio.post(project(id, '/team/save-as-template'), templateDetailSchema, { body, idempotencyKey });

// Room
export const getLayout = (id: string, signal?: Signal) => studio.get(project(id, '/layout'), layoutResponseSchema, { signal }).then((result) => result.layout);
export const putLayout = (id: string, body: PutLayout, idempotencyKey?: Key) => studio.put(project(id, '/layout'), layoutResponseSchema, { body, idempotencyKey }).then((result) => result.layout);
export const listConversations = (id: string, signal?: Signal) => studio.get(project(id, '/conversations'), listConversationsResponseSchema, { signal }).then((result) => result.conversations);
export const createConversation = (id: string, body: CreateConversation, idempotencyKey?: Key) => studio.post(project(id, '/conversations'), conversationResponseSchema, { body, idempotencyKey });
export const stopConversation = (conversationId: string, idempotencyKey?: Key) => studio.post(`/conversations/${segment(conversationId)}/stop`, conversationResponseSchema, { idempotencyKey });
export const listMessages = (conversationId: string, after: number, signal?: Signal) =>
  studio.get(`/conversations/${segment(conversationId)}/messages`, listMessagesResponseSchema, { query: { after, limit: 200 }, signal });
export const postMessage = (conversationId: string, body: PostMessage, idempotencyKey?: Key) =>
  studio.post(`/conversations/${segment(conversationId)}/messages`, studioPostMessageSchema, { body, idempotencyKey });
export const answerClarification = (messageId: string, body: Answer, idempotencyKey?: Key) => studio.post(`/messages/${segment(messageId)}/answer`, studioPostMessageSchema, { body, idempotencyKey });
export const requestFollowUp = (messageId: string, note: string, idempotencyKey?: Key) =>
  studio.post(`/messages/${segment(messageId)}/follow-up`, studioPostMessageSchema, { body: { body_md: note }, idempotencyKey });

// Decisions
export const listDecisions = (id: string, signal?: Signal) => studio.get(project(id, '/decisions'), listDecisionsResponseSchema, { signal }).then((result) => result.decisions);
export const createDecision = (id: string, body: CreateDecision, idempotencyKey?: Key) => studio.post(project(id, '/decisions'), decisionResponseSchema, { body, idempotencyKey });

// Tasks
// Older Studio releases return the full list and omit the cursor.
const taskListPage = studioTaskListSchema.extend({ nextCursor: z.string().min(1).max(120).nullable().optional() });
export async function listTasks(id: string, query: { state?: 'active' | 'finished' | 'all'; conversation_id?: string }, signal?: Signal): Promise<Task[]> {
  const tasks = new Map<string, Task>();
  let after: string | undefined;
  for (;;) {
    const result: z.output<typeof taskListPage> = await studio.get(project(id, '/tasks'), taskListPage, {
      query: { ...query, limit: 100, ...(after ? { after } : {}) }, signal,
    });
    for (const task of result.tasks) tasks.set(task.id, task);
    if (!result.nextCursor) return [...tasks.values()];
    if (result.nextCursor === after) throw new Error('Studio repeated a task page cursor.');
    after = result.nextCursor;
  }
}
export const createTask = (id: string, body: CreateTask, idempotencyKey?: Key) => studio.post(project(id, '/tasks'), studioTaskSchema, { body, idempotencyKey });
export type TaskControl = 'pause' | 'resume' | 'cancel';
export const controlTask = (taskId: string, control: TaskControl, idempotencyKey?: Key) => studio.post(`/tasks/${segment(taskId)}/${control}`, studioTaskSchema, { idempotencyKey });
/** Cancels the task if it is still active and creates the same work under the current team revision. */
export const reassignTask = (taskId: string, roleKey: string, idempotencyKey?: Key) =>
  studio.post(`/tasks/${segment(taskId)}/reassign`, studioTaskSchema, { body: { role_key: roleKey }, idempotencyKey });

// Deliverables
export const listDeliverables = (id: string, signal?: Signal) => studio.get(project(id, '/deliverables'), studioDeliverablesSchema, { signal });

// Agents
export const listAgents = (signal?: Signal) => studio.get('/agents', listAgentsResponseSchema, { signal });
