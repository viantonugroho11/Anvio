export interface ToolOutcome {
  toolName: string;
  outcome: string;
}

export interface ToolUseBufferOptions {
  /** Outcomes kept per session; the oldest are dropped first. */
  maxOutcomes?: number;
  /** Characters kept per outcome. */
  maxChars?: number;
  /** Sessions kept at once, so runs that never finish cannot grow the buffer. */
  maxSessions?: number;
}

interface SessionToolUse {
  /** Calls not yet added to the saved count. */
  calls: number;
  /** The agent wrote a skill itself, so the saved count starts over. */
  restarted: boolean;
  outcomes: ToolOutcome[];
}

/**
 * Tool use waiting for a skill review (ADR-0041). The tool hook runs inside the
 * turn, so it only records here; the model is asked once, after the reply.
 *
 * Outcomes live in memory only. The count is added to a saved one with
 * `settleCount`, so it survives restarts and separate `anvio run` calls.
 */
export class ToolUseBuffer {
  private readonly sessions = new Map<string, SessionToolUse>();
  private readonly maxOutcomes: number;
  private readonly maxChars: number;
  private readonly maxSessions: number;

  constructor(options: ToolUseBufferOptions = {}) {
    this.maxOutcomes = options.maxOutcomes ?? 10;
    this.maxChars = options.maxChars ?? 800;
    this.maxSessions = options.maxSessions ?? 200;
  }

  record(sessionId: string, toolName: string, outcome: string): void {
    const entry = this.entry(sessionId);
    entry.calls++;
    entry.outcomes.push({ toolName, outcome: outcome.slice(0, this.maxChars) });
    if (entry.outcomes.length > this.maxOutcomes) entry.outcomes.shift();
  }

  /** The agent saved a skill on its own: what came before is already covered. */
  restart(sessionId: string): void {
    const entry = this.entry(sessionId);
    entry.calls = 0;
    entry.restarted = true;
    entry.outcomes = [];
  }

  /** The new count to save, given the saved one. Counts each call once. */
  settleCount(sessionId: string, saved: number): number {
    const entry = this.sessions.get(sessionId);
    if (!entry) return saved;
    const count = (entry.restarted ? 0 : saved) + entry.calls;
    entry.calls = 0;
    entry.restarted = false;
    return count;
  }

  outcomes(sessionId: string): ToolOutcome[] {
    return [...(this.sessions.get(sessionId)?.outcomes ?? [])];
  }

  clearOutcomes(sessionId: string): void {
    const entry = this.sessions.get(sessionId);
    if (entry) entry.outcomes = [];
  }

  private entry(sessionId: string): SessionToolUse {
    const entry = this.sessions.get(sessionId) ?? { calls: 0, restarted: false, outcomes: [] };
    // Re-insert so the session idle for longest is the one evicted.
    this.sessions.delete(sessionId);
    this.sessions.set(sessionId, entry);
    if (this.sessions.size > this.maxSessions) {
      this.sessions.delete(this.sessions.keys().next().value!);
    }
    return entry;
  }
}
