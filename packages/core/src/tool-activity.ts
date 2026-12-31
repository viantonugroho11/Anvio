const MAX_DETAIL_LENGTH = 60;

const FILE_READ = 'reading $';
const FILE_WRITE = 'editing $';
const FILE_SEARCH = 'searching files';
const WEB_SEARCH = 'searching the web';
const OPEN_URL = 'opening $';
const RUN_CODE = 'running code';
const DELEGATE = 'working with another agent';
/** Tool name, without its prefix, to what it does; `$` stands for the detail. */
const PHRASES: Record<string, string> = {
  Read: FILE_READ,
  file_read: FILE_READ,
  Write: FILE_WRITE,
  Edit: FILE_WRITE,
  NotebookEdit: FILE_WRITE,
  file_write: FILE_WRITE,
  edit_file: FILE_WRITE,
  append_file: FILE_WRITE,
  patch_file: FILE_WRITE,
  file_delete: 'deleting $',
  Grep: FILE_SEARCH,
  Glob: FILE_SEARCH,
  grep_search: FILE_SEARCH,
  glob_files: FILE_SEARCH,
  search_files: FILE_SEARCH,
  WebSearch: WEB_SEARCH,
  web_search: WEB_SEARCH,
  WebFetch: OPEN_URL,
  web_fetch: OPEN_URL,
  web_extract: OPEN_URL,
  browser: OPEN_URL,
  browser_navigate: OPEN_URL,
  http_request: 'calling $',
  execute_code: RUN_CODE,
  execute_code_pipeline: RUN_CODE,
  Task: DELEGATE,
  Agent: DELEGATE,
  delegate_task: DELEGATE,
  a2a_delegate: DELEGATE,
  memory_recall: 'searching memory',
  session_search: 'searching past chats',
  ToolSearch: 'looking for a tool',
  anvio_mcp_search: 'looking for a tool',
  anvio_mcp_describe: 'looking for a tool',
};
const SHELL_TOOLS = new Set(['Bash', 'run_shell', 'terminal']);

/**
 * What a tool call does, in a few words that follow "is", such as "running curl to
 * api.github.com". Everyone in a channel can read it, so of the arguments it shows only
 * a program, a host or a file name: commands and URLs often carry tokens. Undefined for
 * the tools that talk to the channel itself.
 */
export function describeToolActivity(
  toolName: string,
  args: Record<string, unknown> = {},
): string | undefined {
  const name = toolName.replace(/^mcp__anvio__/, '').replace(/^anvio_tools__/, '');
  if (name.startsWith('anvio_channel__')) return undefined;
  if (name === 'anvio_mcp_call' && typeof args.name === 'string') {
    return describeToolActivity(args.name);
  }
  const mcp = /^(?:anvio_)?mcp__(.+?)__(.+)$/.exec(name);
  if (mcp) return `using ${words(mcp[2]!)} from ${words(mcp[1]!)} (MCP)`;
  if (SHELL_TOOLS.has(name)) return describeCommand(args.command);

  const phrase = Object.hasOwn(PHRASES, name) ? PHRASES[name]! : `using ${words(name)}`;
  if (!phrase.includes('$')) return phrase;
  const detail = hostOf(args.url) ?? fileNameOf(args.file_path ?? args.notebook_path ?? args.path);
  return phrase.replace('$', () => detail ?? (phrase === FILE_READ ? 'a file' : 'something'));
}

function describeCommand(command: unknown): string {
  const program = typeof command === 'string' ? programOf(command) : undefined;
  if (!program) return 'running a command';
  const url = /\bhttps?:\/\/[^\s'"]+/.exec(command as string)?.[0];
  const host = program === 'curl' || program === 'wget' ? hostOf(url) : undefined;
  return host ? `running ${program} to ${host}` : `running ${program}`;
}

/** The program a command starts, past `cd`, `sudo` and variables; undefined when unsure. */
function programOf(command: string): string | undefined {
  const start = command
    .trimStart()
    .replace(/^cd\s+(?:"[^"$`]*"|'[^']*'|[^\s"'$`;&|]+)\s*(?:&&|;|\n)\s*/, '')
    .replace(/^(?:\w+=(?:"[^"$`\\]*"|'[^']*'|[^\s"'$`\\;&|()]*)\s+)+/, '')
    .replace(/^sudo\s+/, '');
  const program = /^[\w./-]+(?=\s|$|[;|&])/.exec(start)?.[0].split('/').pop();
  return program && program.length <= 30 ? program : undefined;
}

function hostOf(url: unknown): string | undefined {
  if (typeof url !== 'string' || !URL.canParse(url)) return undefined;
  return clip(new URL(url).hostname);
}

function fileNameOf(path: unknown): string | undefined {
  if (typeof path !== 'string') return undefined;
  return clip(path.split(/[\\/]/).pop() ?? '');
}

function words(name: string): string {
  return clip(name.replace(/[_\s]+/g, ' ').trim()) ?? 'a tool';
}

/** One line without the characters Slack gives a meaning. */
function clip(text: string): string | undefined {
  return (
    text
      .replace(/[\s<>&*`]+/g, ' ')
      .trim()
      .slice(0, MAX_DETAIL_LENGTH) || undefined
  );
}
