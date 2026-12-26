export type DelegateTaskFn = (input: {
  agent: string;
  task: string;
  context?: string;
}) => Promise<{ sessionId: string; content: string; status: string }>;

export type CronjobFn = (input: {
  action: 'list' | 'run' | 'create';
  slug?: string;
  schedule?: string;
  agent?: string;
  prompt?: string;
  timezone?: string;
}) => Promise<unknown>;

export type ListSkillsFn = () => Promise<string[]>;

export type GetSkillFn = (slug: string) => Promise<{
  slug: string;
  name: string;
  description: string;
  instructions: string;
}>;

export type SendMessageFn = (input: {
  message: string;
  channel?: string;
  sessionId?: string;
}) => Promise<{ ok: boolean }>;

export type MixtureOfAgentsFn = (input: {
  task: string;
  agents: string[];
  synthesizer?: string;
}) => Promise<{
  agentResults: Array<{ agent: string; sessionId: string; content: string }>;
  synthesis: string;
}>;

export type SkillManageFn = (input: {
  action: 'promote' | 'list_drafts' | 'create';
  slug?: string;
  /** create: one-line purpose. */
  description?: string;
  /** create: markdown body — the instructions the skill carries. */
  instructions?: string;
  tags?: string[];
}) => Promise<unknown>;

export type McpManageFn = (input: {
  action: 'list' | 'add' | 'remove';
  id?: string;
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  /** Remote server endpoint; when set the server uses transport http. */
  url?: string;
  headers?: Record<string, string>;
  allowedTools?: string[];
}) => Promise<unknown>;

export async function delegateTaskTool(
  fn: DelegateTaskFn | undefined,
  input: { agent: string; task: string; context?: string },
): Promise<{ sessionId: string; content: string; status: string }> {
  if (!fn) throw new Error('delegateTask handler not configured');
  return fn(input);
}

export async function cronjobTool(
  fn: CronjobFn | undefined,
  input: {
    action: 'list' | 'run' | 'create';
    slug?: string;
    schedule?: string;
    agent?: string;
    prompt?: string;
    timezone?: string;
  },
): Promise<unknown> {
  if (!fn) throw new Error('manageCronjob handler not configured');
  return fn(input);
}

/** Agents read an empty list as proof that chats never become skills. */
const SKILLS_LIST_NOTE =
  'Published skills only. A skill learned from a chat is listed once it is saved; the user sees unsaved ones with /drafts.';

export async function skillsListTool(
  fn: ListSkillsFn | undefined,
): Promise<{ skills: string[]; note: string }> {
  if (!fn) throw new Error('listSkills handler not configured');
  const skills = await fn();
  return { skills, note: SKILLS_LIST_NOTE };
}

export async function skillViewTool(
  fn: GetSkillFn | undefined,
  slug: string,
): Promise<{ skill: Awaited<ReturnType<GetSkillFn>> }> {
  if (!fn) throw new Error('getSkill handler not configured');
  const skill = await fn(slug);
  return { skill };
}

export async function sendMessageTool(
  fn: SendMessageFn | undefined,
  input: { message: string; channel?: string; sessionId?: string },
): Promise<{ ok: boolean }> {
  if (!fn) throw new Error('sendMessage handler not configured');
  return fn(input);
}

export async function mixtureOfAgentsTool(
  fn: MixtureOfAgentsFn | undefined,
  input: { task: string; agents: string[]; synthesizer?: string },
): Promise<Awaited<ReturnType<MixtureOfAgentsFn>>> {
  if (!fn) throw new Error('mixtureOfAgents handler not configured');
  return fn(input);
}

export async function skillManageTool(
  fn: SkillManageFn | undefined,
  input: Parameters<SkillManageFn>[0],
): Promise<unknown> {
  if (!fn) throw new Error('skillManage handler not configured');
  return fn(input);
}

export async function mcpManageTool(
  fn: McpManageFn | undefined,
  input: Parameters<McpManageFn>[0],
): Promise<unknown> {
  if (!fn) throw new Error('mcpManage handler not configured');
  return fn(input);
}
