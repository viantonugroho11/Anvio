import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { query, type Options, type SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import {
  DEFAULT_MODELS,
  type ChatRequest,
  type ChatResponse,
  type ModelProvider,
  type StreamChunk,
} from '@anvio/core';
import { buildClaudeCodeAgentEnv } from './claude-code-auth.js';

const DEFAULT_TIMEOUT_MS = 120_000;

export interface ClaudeCodeModelProviderOptions {
  oauthToken: string;
  timeoutMs?: number;
  queryImpl?: (params: { prompt: string; options?: Options }) => AsyncIterable<SDKMessage>;
}

/**
 * Single text answers through the Claude Code login, for background work such as
 * the learning loop on setups without a model API key.
 *
 * Not an agent: the transcripts it reads are untrusted, so it has no tools, no
 * settings, skills or MCP servers, and it leaves no session on disk. The SDK has no
 * `maxTokens` or `temperature`, so those are ignored.
 */
export class ClaudeCodeModelProvider implements ModelProvider {
  readonly providerId = 'claude-code';

  constructor(private readonly options: ClaudeCodeModelProviderOptions) {}

  async chat(request: ChatRequest): Promise<ChatResponse> {
    const model = request.model ?? DEFAULT_MODELS.anthropic;
    const abortController = new AbortController();
    const abort = () => abortController.abort();
    const timer = setTimeout(abort, this.options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
    if (request.signal?.aborted) abort();
    request.signal?.addEventListener('abort', abort, { once: true });

    // Claude Code tells the model the account's email from its config directory, and
    // the answer can end up in another user's memory. A new directory has no account.
    const configDir = await mkdtemp(path.join(os.tmpdir(), 'anvio-claude-'));
    try {
      const messages = (this.options.queryImpl ?? query)({
        prompt: toPrompt(request),
        options: {
          model,
          systemPrompt: request.systemPrompt ?? '',
          tools: [],
          settingSources: [],
          strictMcpConfig: true,
          persistSession: false,
          maxTurns: 1,
          // Outside the workspace, so its CLAUDE.md and auto-memory are not read.
          cwd: os.tmpdir(),
          env: {
            ...buildClaudeCodeAgentEnv(this.options.oauthToken),
            CLAUDE_CONFIG_DIR: configDir,
            CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1',
            CLAUDE_CODE_DISABLE_ENVIRONMENT_INFO: '1',
          },
          abortController,
        },
      });
      for await (const message of messages) {
        if (message.type !== 'result') continue;
        if (message.subtype !== 'success' || message.is_error) {
          const detail = message.subtype === 'success' ? message.result : message.errors.join('; ');
          throw new Error(`Claude Code gave no answer: ${detail || message.subtype}`);
        }
        const { input_tokens: inputTokens, output_tokens: outputTokens } = message.usage;
        return {
          content: message.result,
          usage: { inputTokens, outputTokens, totalTokens: inputTokens + outputTokens },
          model,
          finishReason: message.stop_reason ?? 'end_turn',
        };
      }
      throw new Error('Claude Code ended without an answer');
    } finally {
      clearTimeout(timer);
      request.signal?.removeEventListener('abort', abort);
      await rm(configDir, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
    }
  }

  async *stream(request: ChatRequest): AsyncIterable<StreamChunk> {
    const { content, usage, finishReason } = await this.chat(request);
    yield { type: 'text_delta', delta: content };
    yield { type: 'done', usage, finishReason };
  }
}

function toPrompt({ messages }: ChatRequest): string {
  if (messages.length === 1) return messages[0]!.content;
  return messages.map((m) => `${m.role.toUpperCase()}: ${m.content}`).join('\n\n');
}
