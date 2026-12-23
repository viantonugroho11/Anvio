/**
 * Built-in tools that only read: no file, process, network-write or state
 * change. Consecutive calls to these may run concurrently within one tool round
 * (T-029). Deliberately conservative: `http_request` can POST, `browser_*`
 * shares one page, MCP tools are opaque — all stay sequential.
 */
export const READ_ONLY_BUILTIN_TOOLS: ReadonlySet<string> = new Set([
  'web_fetch',
  'web_search',
  'web_extract',
  'file_read',
  'glob_files',
  'grep_search',
  'search_files',
  'list_dir',
  'path_exists',
  'json_parse',
  'datetime_now',
  'memory_recall',
  'session_search',
  'skills_list',
  'skill_view',
  'kanban_list',
  'kanban_show',
  'ha_list_entities',
  'ha_get_state',
  'ha_list_services',
  'x_search',
  'spotify_search',
  'feishu_doc_read',
]);

export function isReadOnlyTool(toolName: string): boolean {
  if (!toolName.startsWith('anvio_tools__')) return false;
  return READ_ONLY_BUILTIN_TOOLS.has(toolName.slice('anvio_tools__'.length));
}

/** What a tool call can change; the vocabulary of `approvals.requiredFor`. */
export const TOOL_EFFECTS = ['destructive', 'external-write', 'filesystem', 'database'] as const;
export type ToolEffect = (typeof TOOL_EFFECTS)[number];

const NONE: readonly ToolEffect[] = [];
/** Runs arbitrary code, or something this process cannot see into. */
const ANYTHING: readonly ToolEffect[] = TOOL_EFFECTS;

/**
 * Effects of every built-in that is not in `READ_ONLY_BUILTIN_TOOLS`. A spec in
 * `@anvio/tools` fails when a new built-in is missing from both lists.
 *
 * `destructive` means the call can lose data that is hard to get back. Writing or
 * editing a file is `filesystem` only, so an agent can ask for approval on deletes
 * and shell commands without being stopped at every edit.
 *
 * Delegation tools have no effect of their own: the sub-agent's calls are checked
 * against the sub-agent's policy.
 */
const BUILTIN_EFFECTS: Readonly<Record<string, readonly ToolEffect[]>> = {
  run_shell: ANYTHING,
  terminal: ANYTHING,
  execute_code: ANYTHING,
  execute_code_pipeline: ANYTHING,
  computer_use: ANYTHING,
  // Skill steps call the tool gateway directly, past the per-agent policy.
  skill_call: ANYTHING,
  // Registers a process to spawn or a host to send data to.
  mcp_manage: ANYTHING,

  process: ['destructive'],
  file_delete: ['destructive', 'filesystem'],
  file_write: ['filesystem'],
  edit_file: ['filesystem'],
  append_file: ['filesystem'],
  patch_file: ['filesystem'],
  skill_manage: ['filesystem'],
  cronjob: ['filesystem'],

  http_request: ['external-write'],
  browser_click: ['external-write'],
  browser_type: ['external-write'],
  browser_press: ['external-write'],
  browser_dialog: ['external-write'],
  browser_cdp: ['external-write'],
  a2a_delegate: ['external-write'],
  send_message: ['external-write'],
  ha_call_service: ['external-write'],
  rl_tool: ['external-write'],
  yb_tool: ['external-write'],
  honcho_tool: ['external-write'],

  browser: NONE,
  browser_navigate: NONE,
  browser_snapshot: NONE,
  browser_scroll: NONE,
  browser_back: NONE,
  browser_console: NONE,
  browser_get_images: NONE,
  browser_vision: NONE,
  image_generate: NONE,
  text_to_speech: NONE,
  vision_analyze: NONE,
  video_analyze: NONE,
  video_generate: NONE,
  todo: NONE,
  clarify: NONE,
  discord_admin: NONE,
  delegate_task: NONE,
  mixture_of_agents: NONE,
  kanban_create: NONE,
  kanban_move: NONE,
  kanban_complete: NONE,
  kanban_block: NONE,
  kanban_unblock: NONE,
  kanban_heartbeat: NONE,
  kanban_comment: NONE,
  kanban_link: NONE,
};

const BUILTIN_PREFIX = 'anvio_tools__';

/** True when a built-in (short name) has been given an effect list. */
export function isClassifiedBuiltin(shortName: string): boolean {
  return READ_ONLY_BUILTIN_TOOLS.has(shortName) || Object.hasOwn(BUILTIN_EFFECTS, shortName);
}

/** The one channel tool under tool policy; the others carry the agent's own words. */
export const SEND_FILE_TOOL = 'anvio_channel__send_file';

/** MCP tools and anything unknown are opaque, so they count as every effect. */
export function toolEffects(toolName: string): readonly ToolEffect[] {
  if (toolName === SEND_FILE_TOOL) return ['external-write'];
  if (!toolName.startsWith(BUILTIN_PREFIX)) return ANYTHING;
  const short = toolName.slice(BUILTIN_PREFIX.length);
  if (READ_ONLY_BUILTIN_TOOLS.has(short)) return NONE;
  return Object.hasOwn(BUILTIN_EFFECTS, short) ? BUILTIN_EFFECTS[short]! : ANYTHING;
}
