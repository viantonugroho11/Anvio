# ADR-0043: Token-Based Context Compaction

## Status

PROPOSED (2026-12-27), implemented. Extends layer 1 of [ADR-0010](0010-token-optimization.md).

## Context

Long chats outgrow the model's context window. Two things went wrong:

- **`local` runtime.** The only limit was `memory.maxShortTermMessages`, which counts messages and is off by default. Without it a chat grew until the provider refused it.
- **`claude-code` runtime.** Claude Code compacts its own transcript, but inside the next turn. On a chat of 257,000 tokens a user waited 110 seconds for a reply; 101 of them were compaction.

Hermes Agent compacts by token count, keeps the latest messages as they are, updates one structured summary, and prepares it in the background.

## Decision

**When.** Compaction starts at `compaction.threshold` (50%) of the context window, and at 75% or more for windows under 512K tokens. `thresholdTokens` caps it. The window comes from the model descriptors, else `defaultContextWindow`.

**`local` runtime** (`packages/agents/src/context-compactor.ts`):

1. Token counts are estimated from characters and corrected with what the provider counted in the session's last call.
2. The latest messages stay unchanged: 2.5% of the window, between 10,000 and 25,000 tokens and at most 20% of a small window. The current turn is never cut, and a tool result stays with its call.
3. Everything before that is replaced by one summary with fixed sections, written by the chat's own model. Old tool results are shortened first. The next compaction updates that summary.
4. After a reply that brings the chat within 12% of the trigger, the next summary is written in the background and used when it still matches the history.
5. If a provider still says that the prompt is too long, the turn compacts and retries once.
6. If no summary can be written, the history is kept and tried again after a minute. Only when the chat no longer fits do excerpts replace it.

**`claude-code` runtime** (`packages/runtimes/src/claude-code/claude-code-compaction.ts`): Claude Code owns the transcript, so Anvio sends its `/compact` after a reply and only chooses the moment. A new message waits up to 10 seconds, then the compaction is cancelled and the turn goes ahead. From 90% of the window it waits for the end, because the turn would have to compact first.

`cursor`, `codex` and `antigravity` are unchanged: Anvio sends them at most 12,000 characters of history. CLI runs do not work in the background, because the process ends with the reply.

## Consequences

- On by default. `compaction.enabled: false` restores the old behaviour.
- Details from old messages can get lost in the summary. The full chat stays in the session store, where `session_search` finds it.
- Each compaction costs one model call. A prepared summary that no longer matches is wasted, and its tokens are not in the turn's usage.
- A switch to a model with a smaller window can still make one message slow: the size of the new window is known only after its first reply.
- Prepared summaries live in memory. After a restart the summary is written during the turn.

## Differences from Hermes

Not taken over: pinning the first messages (the summary has a goal section), a separate summary model, a manual command, saving prepared summaries across restarts, and compaction after idle time.
