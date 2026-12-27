import type { Options, SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import { compactionTrigger, type CompactionConfig } from '@anvio/core';

/** How long a new message waits for a compaction before going ahead without it. */
const MAX_HOLD_MS = 10_000;
/** From this share of the window Claude Code would compact inside the turn anyway. */
const MUST_FINISH_RATIO = 0.9;
/** A compaction that hangs must not hold the chat forever. */
const COMPACTION_TIMEOUT_MS = 300_000;
const FAILURE_COOLDOWN_MS = 300_000;

const COMPACT_PROMPT =
  '/compact Keep under separate headings: goal, constraints and preferences, progress ' +
  '(done, in progress, blocked), key decisions, relevant files, next steps, and critical context. ' +
  'Keep file paths, commands, ids, numbers and error messages exactly. Leave out passwords, tokens and keys.';

type RunQuery = (params: { prompt: string; options?: Options }) => AsyncIterable<SDKMessage>;

function modelFamily(id: string): string {
  return id.replace(/\[.*\]$/, '').replace(/-\d{8}$/, '');
}

/** Reads the size of the chat from the messages of one turn. */
export class ContextGauge {
  private model: string | undefined;
  tokens = 0;
  window: number | undefined;

  see(message: SDKMessage): void {
    // Subagents have a context of their own.
    if (message.type === 'assistant' && !message.parent_tool_use_id) {
      const usage = message.message.usage;
      if (!usage) return;
      this.model = message.message.model;
      this.tokens =
        (usage.input_tokens ?? 0) +
        (usage.cache_read_input_tokens ?? 0) +
        (usage.cache_creation_input_tokens ?? 0) +
        (usage.output_tokens ?? 0);
    }
    if (message.type === 'result' && this.model) {
      // The key is the id without its date (`claude-haiku-4-5` for
      // `claude-haiku-4-5-20251001`) and can carry a suffix such as `[1m]`.
      const id = modelFamily(this.model);
      this.window = Object.entries(message.modelUsage ?? {}).find(
        ([key, usage]) => modelFamily(key) === id || modelFamily(usage.canonicalModel ?? '') === id,
      )?.[1].contextWindow;
    }
  }
}

interface RunningCompaction {
  controller: AbortController;
  done: Promise<void>;
  mustFinish: boolean;
}

/**
 * Compacts a Claude Code session after a reply instead of inside the next turn
 * (ADR-0043). Claude Code owns the transcript, so this sends its own `/compact`;
 * Anvio only chooses the moment. Without it the user waits, for minutes on a long
 * chat, while Claude Code compacts before answering.
 */
export class ClaudeCodeSessionCompactor {
  private readonly running = new Map<string, RunningCompaction>();
  private readonly retryAt = new Map<string, number>();

  constructor(
    private readonly config: CompactionConfig,
    private readonly runQuery: RunQuery,
    private readonly holdMs = MAX_HOLD_MS,
  ) {}

  /** Start a compaction if the chat is large enough. Returns at once and never throws. */
  startIfNeeded(sessionId: string, gauge: ContextGauge, options: Options): void {
    const { tokens, window } = gauge;
    if (!this.config.enabled || !this.config.prepareAhead || !window) return;
    // Nothing is prepared on the side here, so start where preparing would start.
    if (tokens < compactionTrigger(window, this.config).prepareAt) return;
    if (this.running.has(sessionId) || Date.now() < (this.retryAt.get(sessionId) ?? 0)) return;

    const controller = new AbortController();
    const done = this.compact(sessionId, { ...options, maxTurns: 1, abortController: controller })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        this.retryAt.set(sessionId, Date.now() + FAILURE_COOLDOWN_MS);
        console.warn(
          `[claude-code] could not compact session ${sessionId}:`,
          error instanceof Error ? error.message : error,
        );
      })
      .finally(() => this.running.delete(sessionId));
    this.running.set(sessionId, {
      controller,
      done,
      mustFinish: tokens >= window * MUST_FINISH_RATIO,
    });
  }

  /**
   * Call before a turn: two processes must not write one transcript. Waits briefly,
   * then cancels the compaction, which leaves the transcript as it was. A chat that
   * is nearly full waits for the end, because the turn would have to compact first.
   */
  async settle(sessionId: string): Promise<void> {
    const current = this.running.get(sessionId);
    if (!current) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const limit = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, current.mustFinish ? COMPACTION_TIMEOUT_MS : this.holdMs);
    });
    await Promise.race([current.done, limit]);
    clearTimeout(timer);
    if (!this.running.has(sessionId)) return;
    current.controller.abort();
    await current.done;
  }

  private async compact(sessionId: string, options: Options): Promise<void> {
    const timer = setTimeout(() => options.abortController?.abort(), COMPACTION_TIMEOUT_MS);
    timer.unref();
    try {
      let compacted = false;
      let reason = '';
      for await (const message of this.runQuery({ prompt: COMPACT_PROMPT, options })) {
        if (message.type === 'system' && message.subtype === 'compact_boundary') compacted = true;
        if (message.type === 'result') {
          reason = message.subtype === 'success' ? message.result : message.errors.join('; ');
        }
      }
      if (!compacted) throw new Error(reason || 'Claude Code did not compact');
      this.retryAt.delete(sessionId);
    } finally {
      clearTimeout(timer);
    }
  }
}
