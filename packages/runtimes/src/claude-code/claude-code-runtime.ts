import { query, type Options, type SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import type {
  CompactionConfig,
  RuntimeApprovalPort,
  RuntimeCapabilities,
  RuntimeProvider,
  RuntimeRequest,
  RuntimeResult,
  RuntimeStreamEvent,
  RuntimeToolPort,
  TokenUsage,
  VendorToolCompletedHandler,
} from '@anvio/core';
import { AnvioError } from '@anvio/core';
import {
  buildResumeAwarePrompt,
  readVendorSessionId,
} from '../shared/session-history.js';
import { createAnvioMcpServer, mcpToolName } from './claude-code-tool-bridge.js';
import { ClaudeCodeSessionCompactor, ContextGauge } from './claude-code-compaction.js';
import { ActivityTracker } from './claude-code-activity.js';
import { summarizeToolCall, VendorToolWatcher } from './claude-code-tool-watcher.js';
import {
  buildClaudeCodeAgentEnv,
  resolveClaudeCodeOAuthToken,
  type ResolveClaudeCodeOAuthOptions,
} from './claude-code-auth.js';

export interface ClaudeCodeRuntimeOptions extends ResolveClaudeCodeOAuthOptions {
  cwd?: string;
  model?: string;
  permissionMode?: Options['permissionMode'];
  queryImpl?: (params: { prompt: string; options?: Options }) => AsyncIterable<SDKMessage>;
  /**
   * Built-in + harness tool surface. When supplied it is served to the SDK
   * as an in-process MCP server and its instructions are appended to the
   * system prompt, so `anvio_channel__reply` /
   * `anvio_channel__request_approval` exist on this runtime the way they do
   * on `local` (issue #69). Omitted in tests and standalone use — the
   * runtime then behaves exactly as before.
   */
  toolPort?: RuntimeToolPort;
  /**
   * Translates the SDK's own tool-permission prompts into harness
   * approvals. Without it the SDK has no permission surface, so every
   * "ask" decision is terminal and the gating is invisible to the user.
   */
  approvalPort?: RuntimeApprovalPort;
  /** Told about each tool the SDK ran itself; those of `toolPort` are left out. */
  onToolCompleted?: VendorToolCompletedHandler;
  /** Compact long sessions after a reply (ADR-0043). Omitted: Claude Code decides on its own. */
  compaction?: CompactionConfig;
}

function toolContext(request: RuntimeRequest) {
  const { id, agentId, userId, channel } = request.session;
  return { sessionId: id, agentId, userId, channel };
}

function mapUsage(usage?: {
  input_tokens?: number;
  output_tokens?: number;
  cache_creation_input_tokens?: number;
  cache_read_input_tokens?: number;
}): TokenUsage {
  const inputTokens = usage?.input_tokens ?? 0;
  const outputTokens = usage?.output_tokens ?? 0;
  return {
    inputTokens,
    outputTokens,
    totalTokens: inputTokens + outputTokens,
  };
}

function extractStreamDelta(message: SDKMessage): string | null {
  if (message.type !== 'stream_event') return null;
  const event = message.event;
  if (
    event.type === 'content_block_delta' &&
    'delta' in event &&
    event.delta &&
    typeof event.delta === 'object' &&
    'type' in event.delta &&
    event.delta.type === 'text_delta' &&
    'text' in event.delta &&
    typeof event.delta.text === 'string'
  ) {
    return event.delta.text;
  }
  return null;
}

function extractAssistantText(message: SDKMessage): string | null {
  if (message.type !== 'assistant') return null;
  const blocks = message.message.content;
  if (!Array.isArray(blocks)) return null;
  return blocks
    .filter((block): block is Extract<(typeof blocks)[number], { type: 'text' }> => block.type === 'text')
    .map((block) => block.text)
    .join('');
}

/**
 * The Claude Agent SDK reads a leading `/` as its own CLI slash-command
 * (`/help`, `/model`, `/clear`, …) and returns an empty result — every
 * `/foo` prompt from a channel came back with no content (issue #54(b)).
 * Prefix with a zero-width space so the SDK treats the same text as user
 * input. Invisible in the transcript.
 */
function escapeSdkSlashPrompt(text: string): string {
  return text.startsWith('/') ? `\u200b${text}` : text;
}

const ANVIO_RUNTIME_PREAMBLE = `You are running as an Anvio agent, not an interactive Claude Code CLI session.
There is no human at a terminal: Claude Code's own slash commands (/config, /permissions, …) and \`claude …\` CLI commands are unavailable to the user. In chat channels the user has Anvio's commands instead; /help lists them.
MCP servers are registered with Anvio, in \`mcp/servers.yaml\` of its workspace. Never add one to a Claude Code file such as \`.claude/settings.json\` or \`.mcp.json\`: Anvio does not know servers from there. When a user wants to add one and you do not have the \`mcp_manage\` tool, tell them that the manager can send \`/mcp register <name> <url>\`; a server that needs an API key or a local command has to be added to \`mcp/servers.yaml\` by the operator, with the key in an environment variable. Never ask for a key in chat.
Use an MCP server only through the tools you were given for it. If there are none, say that it is not connected (\`/mcp health\` shows why) instead of calling it with raw HTTP requests.
Anvio tools are exposed over MCP as \`mcp__anvio__anvio_tools__<name>\` and channel tools as \`mcp__anvio__anvio_channel__<name>\`; call them by those exact names.
Follow the agent persona and instructions below; they take precedence over generic Claude Code habits.`;

/**
 * Text appended to the \`claude_code\` preset: the Anvio preamble, the
 * agent's persona/soul prompt, then the tool instructions. Without it the
 * model believed it was an interactive CLI and ignored the persona (#102).
 */
export function buildClaudeCodeAppend(request: RuntimeRequest, toolInstructions?: string): string {
  return [ANVIO_RUNTIME_PREAMBLE, request.systemPrompt?.trim(), toolInstructions?.trim()]
    .filter(Boolean)
    .join('\n\n---\n\n');
}

export class ClaudeCodeRuntimeProvider implements RuntimeProvider {
  readonly runtimeId = 'claude-code' as const;
  private readonly options: ClaudeCodeRuntimeOptions;
  private readonly runQuery: (params: { prompt: string; options?: Options }) => AsyncIterable<SDKMessage>;
  private readonly compactor: ClaudeCodeSessionCompactor | undefined;
  private configuredToken: string | null | undefined;

  constructor(options: ClaudeCodeRuntimeOptions = {}) {
    this.options = options;
    this.runQuery =
      options.queryImpl ??
      ((params) => query({ prompt: params.prompt, options: params.options }));
    this.compactor =
      options.compaction && new ClaudeCodeSessionCompactor(options.compaction, this.runQuery);
  }

  capabilities(): RuntimeCapabilities {
    return {
      supportsTools: true,
      supportsStreaming: true,
      supportsSubagents: true,
      supportsMcp: true,
      supportedLanguages: ['typescript', 'python', 'go', 'shell'],
      supportsNativeResume: true,
    };
  }

  isConfigured(): boolean {
    return Boolean(
      this.options.oauthToken?.trim() ||
        process.env.CLAUDE_CODE_OAUTH_TOKEN?.trim() ||
        this.options.resolveOAuthToken,
    );
  }

  private async oauthTokenForRequest(request: RuntimeRequest): Promise<string> {
    if (this.configuredToken !== undefined && this.configuredToken !== null) {
      return this.configuredToken;
    }

    const token = await resolveClaudeCodeOAuthToken({
      ...this.options,
      userId: request.session.userId,
      channel: request.session.channel,
      threadId: request.session.id,
    });

    if (!token) {
      throw new AnvioError(
        'VALIDATION_ERROR',
        'Claude Code runtime is not configured. Run `anvio connect login claude-code` or set CLAUDE_CODE_OAUTH_TOKEN.',
      );
    }

    this.configuredToken = token;
    return token;
  }

  private buildQueryOptions(
    request: RuntimeRequest,
    oauthToken: string,
    resume?: string,
  ): Options {
    // Prefer the runtime-scoped model. Falling through to `spec.model.model`
    // used to be the only path, which conflated the vendor's model id with
    // the local fallback's model provider config (issue #49). When both are
    // absent, the SDK picks its own default.
    const model =
      this.options.model ??
      request.agent.spec.runtime?.model ??
      (request.agent.spec.model.provider === 'anthropic'
        ? request.agent.spec.model.model
        : undefined);
    const toolPort = this.options.toolPort;
    const toolNames = toolPort?.listTools() ?? [];
    const ctx = toolContext(request);

    return {
      cwd: this.options.cwd ?? process.cwd(),
      model,
      permissionMode: this.options.permissionMode ?? 'default',
      includePartialMessages: true,
      env: buildClaudeCodeAgentEnv(oauthToken),
      // Continue the transcript the SDK already holds for this Anvio
      // session (issue #63). Without it every turn is a cold start.
      ...(resume ? { resume } : {}),
      // Harness tool surface (issue #69). Absent without a tool port, so
      // the standalone runtime keeps its original SDK options.
      ...(toolPort && toolNames.length > 0
        ? {
            mcpServers: { anvio: createAnvioMcpServer(toolPort, ctx) },
            // Only channel tools are auto-approved: prompting for
            // anvio_channel__reply would deadlock the reply behind an
            // approval. Everything else falls through to canUseTool.
            allowedTools: toolNames
              .filter((name) => name.startsWith('anvio_channel__'))
              .map(mcpToolName),
          }
        : {}),
      systemPrompt: {
        type: 'preset' as const,
        preset: 'claude_code' as const,
        append: buildClaudeCodeAppend(request, toolPort?.getToolInstructions()),
        // By default Claude Code records the prompt on the first turn and ignores
        // later ones on resume, so a changed persona, soul or skill did not
        // reach a running chat.
        snapshot: false,
      },
      ...(this.options.approvalPort ? { canUseTool: this.buildPermissionHandler(request) } : {}),
    };
  }

  /**
   * The SDK asks before running a gated tool; answer from the harness so
   * the SOUL.md approver policy actually applies on this runtime. Anvio's
   * own MCP tools are allowed outright (see `allowedTools`) and never reach
   * here. Fails closed: any error denies.
   */
  private buildPermissionHandler(request: RuntimeRequest): NonNullable<Options['canUseTool']> {
    const approvalPort = this.options.approvalPort!;
    return async (toolName, input) => {
      // Block SDK built-in WebFetch — agent must use anvio_tools__web_fetch
      // which has content-size limits and prevents context-window blowup.
      if (toolName === 'WebFetch') {
        return {
          behavior: 'deny' as const,
          message:
            'WebFetch is disabled. Use anvio_tools__web_fetch or anvio_tools__web_extract instead — they have content-size limits.',
        };
      }
      // AskUserQuestion renders only in an interactive Claude Code terminal.
      // On a channel it waits forever for a choice nobody can make, so the
      // run hangs even after the approval button is pressed.
      if (toolName === 'AskUserQuestion') {
        return {
          behavior: 'deny' as const,
          message:
            'AskUserQuestion is unavailable on this channel. Ask the user in plain text via anvio_channel__reply and wait for their next message.',
        };
      }
      // Auto-approve Anvio built-in tools — they have their own safety
      // limits (size caps, timeouts) and should not block on human approval.
      if (toolName.startsWith('mcp__anvio__anvio_tools__')) {
        return { behavior: 'allow' as const, updatedInput: input };
      }
      try {
        const outcome = await approvalPort.requestApproval({
          sessionId: request.session.id,
          agentId: request.session.agentId,
          userId: request.session.userId,
          channel: request.session.channel,
          toolName,
          summary: summarizeToolCall(toolName, input),
          input,
        });
        return outcome.approved
          ? { behavior: 'allow' as const, updatedInput: input }
          : {
              behavior: 'deny' as const,
              message: outcome.reason ?? 'Human approval was not granted.',
            };
      } catch (error) {
        return {
          behavior: 'deny' as const,
          message: error instanceof Error ? error.message : 'Approval failed',
        };
      }
    };
  }

  /**
   * A stored handle can go stale — the SDK's transcript lives under
   * `~/.claude/projects/` keyed by cwd, so a moved workspace, a pruned
   * transcript, or a different machine all invalidate it. Treat that as a
   * cold start rather than a failed turn: the caller retries once without
   * `resume`, replaying history as a prompt prelude.
   */
  private isStaleResumeError(error: unknown): boolean {
    const message = error instanceof Error ? error.message : String(error ?? '');
    return /resume|session.*(not found|does not exist|unknown)|no conversation found/i.test(message);
  }

  async run(request: RuntimeRequest): Promise<RuntimeResult> {
    const oauthToken = await this.oauthTokenForRequest(request);
    await this.compactor?.settle(request.session.id);
    const resume = readVendorSessionId(request, this.runtimeId);

    try {
      return await this.runOnce(request, oauthToken, resume);
    } catch (error) {
      if (!resume || !this.isStaleResumeError(error)) throw error;
      // Stored handle no longer resolves — retry cold, with the transcript
      // replayed as a prelude so the turn still has context.
      return await this.runOnce(request, oauthToken, undefined);
    }
  }

  /** A CLI run ends with its reply; a compaction would only hold it open. */
  private compactLater(
    request: RuntimeRequest,
    oauthToken: string,
    vendorSessionId: string | undefined,
    gauge: ContextGauge,
  ): void {
    if (!this.compactor || !vendorSessionId || request.session.channel === 'cli') return;
    this.compactor.startIfNeeded(
      request.session.id,
      gauge,
      this.buildQueryOptions(request, oauthToken, vendorSessionId),
    );
  }

  private watchTools(request: RuntimeRequest): VendorToolWatcher | undefined {
    const { onToolCompleted } = this.options;
    return onToolCompleted && new VendorToolWatcher(onToolCompleted, toolContext(request));
  }

  private async runOnce(
    request: RuntimeRequest,
    oauthToken: string,
    resume: string | undefined,
  ): Promise<RuntimeResult> {
    let content = '';
    let usage: TokenUsage = { inputTokens: 0, outputTokens: 0, totalTokens: 0 };
    let status: RuntimeResult['status'] = 'completed';
    let sessionId = request.session.id;
    let vendorSessionId: string | undefined;

    const tools = this.watchTools(request);
    const gauge = new ContextGauge();
    for await (const message of this.runQuery({
      prompt: escapeSdkSlashPrompt(buildResumeAwarePrompt(request, resume)),
      options: this.buildQueryOptions(request, oauthToken, resume),
    })) {
      await tools?.see(message);
      gauge.see(message);
      if (message.type === 'result') {
        sessionId = message.session_id;
        vendorSessionId = message.session_id;
        usage = mapUsage(message.usage);
        if (message.subtype === 'success') {
          content = message.result;
          status = 'completed';
        } else {
          status = 'failed';
          content = message.errors.join('\n') || 'Claude Code execution failed';
        }
        continue;
      }

      const assistantText = extractAssistantText(message);
      if (assistantText) {
        content = assistantText;
      }
    }

    if (status === 'completed') this.compactLater(request, oauthToken, vendorSessionId, gauge);
    return {
      sessionId,
      content,
      usage,
      status,
      runtimeId: this.runtimeId,
      vendorSessionId,
    };
  }

  async *stream(request: RuntimeRequest): AsyncIterable<RuntimeStreamEvent> {
    try {
      const oauthToken = await this.oauthTokenForRequest(request);
      await this.compactor?.settle(request.session.id);
      const resume = readVendorSessionId(request, this.runtimeId);

      try {
        yield* this.streamOnce(request, oauthToken, resume);
      } catch (error) {
        // Only safe to retry while nothing has been emitted yet —
        // `streamOnce` rethrows a stale-resume failure before its first
        // chunk, so a retry cannot duplicate output the channel already
        // rendered.
        if (!resume || !this.isStaleResumeError(error)) throw error;
        yield* this.streamOnce(request, oauthToken, undefined);
      }
    } catch (error) {
      yield {
        type: 'error',
        error: error instanceof Error ? error.message : 'Claude Code runtime error',
      };
    }
  }

  private async *streamOnce(
    request: RuntimeRequest,
    oauthToken: string,
    resume: string | undefined,
  ): AsyncIterable<RuntimeStreamEvent> {
    let usage: TokenUsage = { inputTokens: 0, outputTokens: 0, totalTokens: 0 };
    let vendorSessionId: string | undefined;
    let emitted = false;
    const tools = this.watchTools(request);
    const gauge = new ContextGauge();
    const activities = new ActivityTracker();

    const iterator = this.runQuery({
      prompt: escapeSdkSlashPrompt(buildResumeAwarePrompt(request, resume)),
      options: this.buildQueryOptions(request, oauthToken, resume),
    })[Symbol.asyncIterator]();

    while (true) {
      let next: IteratorResult<SDKMessage>;
      try {
        next = await iterator.next();
      } catch (error) {
        // Once a chunk is on the wire the turn is no longer retryable —
        // a second attempt would render the reply twice. Report instead.
        if (emitted) {
          yield {
            type: 'error',
            error: error instanceof Error ? error.message : 'Claude Code runtime error',
          };
          return;
        }
        throw error;
      }
      if (next.done) break;
      const message = next.value;
      await tools?.see(message);
      gauge.see(message);
      const activity = activities.see(message);
      if (activity) yield activity;

      const delta = extractStreamDelta(message);
      if (delta) {
        emitted = true;
        yield { type: 'chunk', delta };
      }

      if (message.type === 'result') {
        vendorSessionId = message.session_id;
        usage = mapUsage(message.usage);
        if (message.subtype !== 'success') {
          yield {
            type: 'error',
            error: message.errors.join('\n') || 'Claude Code execution failed',
          };
          return;
        }
      }
    }

    this.compactLater(request, oauthToken, vendorSessionId, gauge);
    yield { type: 'done', usage, vendorSessionId, runtimeId: this.runtimeId };
  }
}
