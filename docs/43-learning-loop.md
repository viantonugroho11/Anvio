# Learning Loop (Phase H → L6)

Hermes-style **self-improving** layer — opt-in via soul evolution settings.

## Components

| Component         | Package           | Description                                                       |
| ----------------- | ----------------- | ----------------------------------------------------------------- |
| Memory review     | `@anvio/learning` | A model edits the memory blocks; patterns when there is no model  |
| Session summary   | `@anvio/learning` | LLM summary when model available; rule-based fallback             |
| Skill evolution   | `@anvio/learning` | LLM-analyzed drafts in `workspace/skills/_drafts/`                |
| Tool-use learning | `@anvio/learning` | `ToolUseBuffer` counts tool calls; one review after 10 (ADR-0041) |
| Skill patches     | `@anvio/learning` | Drafts that change an existing skill instead of adding one        |
| Bounded memory    | `@anvio/memory`   | `CuratedMemory` stores two blocks, `MemoryBlocks` shows them      |
| Honcho sync       | `@anvio/memory`   | Filesystem delegate + optional Honcho API sync                    |

## Enable

Soul must allow evolution (default: `allowAutoUpdate: true`):

```yaml
spec:
  evolution:
    allowAutoUpdate: true
    requireApproval: true # default; false publishes every learned draft without review
```

Learning runs on `AGENT_RUN_COMPLETED` (worker, detached, `anvio chat`, inline `anvio run`).

Tool calls are only counted during a turn. When a session reaches `skillReviewInterval` calls, one skill review covers the conversation and the recent tool results. It starts a few seconds after the reply, or after the next one if the user has already written again. Chats without a due review are summarized once they have been quiet for `ANVIO_LEARNING_IDLE_MS` (5 minutes). The count is kept in the session, so it carries over between runs.

```yaml
# anvio.yaml
spec:
  learning:
    skillReviewInterval: 10 # tool calls between skill reviews; 0 = off
    memoryReviewInterval: 10 # user turns between memory reviews; 0 = simple patterns only
  memory:
    userCharLimit: 1375 # characters about the user in the system prompt; 0 = off
    memoryCharLimit: 2200 # characters about environment and projects; 0 = off
```

A review first tries to improve a skill the session used, then another existing skill, and creates a new one last. See [Changes to existing skills](05-skills.md#changes-to-existing-skills).

## Memory in the prompt

Every agent, with or without a soul, gets two short blocks: `user` (who the person is and what they prefer) and `memory` (their environment and projects). They are kept per person in `workspace/memory/blocks/`.

After 10 user turns, a model reads the conversation and adds, corrects or removes entries. Messages such as "remember that I use vim" bring this forward. An edit that does not fit the limit is refused until room is made. Without a model, only such patterns are stored, in English, and the newest that fit are shown.

The text stays the same for a session and is rebuilt when the history is compressed or the process restarts, so a new fact shows up in the next session. Removed entries, older facts and summaries are found with `memory_recall`, and full transcripts with `session_search`. Both only search the person the agent is talking to, and agents are told to look before saying that something was not saved. Recall from gbrain or Honcho is added to the current turn and not saved to history.

To forget something completely, delete it from `workspace/memory/blocks/<user>.json`, `workspace/memory/<user>.json` and `workspace/memory/_recall-index.json` (and `recall.sqlite` with FTS), and from Honcho or gbrain if you use them.

## Injection scanner

Memory entries, and skills published without review, are checked for known prompt-injection phrases (English and Indonesian), hidden characters and credentials. Memory that matches is not stored; a skill stays a draft and the chat message says why. The check knows fixed phrasings and misses reworded ones, so keep `requireApproval: true` for agents that read web pages, mail or other outside content.

## LLM summarizer

The learning loop uses the Anthropic provider, else the first configured one. Without any, it uses the Claude Code login: `CLAUDE_CODE_OAUTH_TOKEN`, or the one stored by `anvio setup-token --claude`. A login that a chat user connected for their own use is never used. These calls count towards the subscription, have no tools, and do not load settings or `CLAUDE.md`. The login is read at startup, so restart the gateway after adding one.

Without a model, summaries are cut-off excerpts of the last messages, and facts come from simple English patterns.

LLM returns JSON with `shouldCreate: false` to skip low-value skills.

## CLI

```bash
anvio learning drafts
anvio learning promote <draft-slug>
anvio skill history              # recorded skill changes
anvio skill rollback <id>        # undo one
anvio skill unused [--days 30]   # learned skills nobody uses
anvio skill archive <slug>       # put one away
```

## Flow

![Flow](assets/diagrams/43-learning-loop-1.svg)

## Related

- [ROADMAP.md](ROADMAP.md)
- [37-skills-catalog.md](./37-skills-catalog.md)
- [29-memory-providers.md](./29-memory-providers.md)
