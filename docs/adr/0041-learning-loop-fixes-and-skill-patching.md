# ADR-0041: Learning loop fixes, skill ledger and skill patching

- **Status:** Accepted (all four phases implemented)
- **Date:** 2026-12-24
- **Related:** ADR-0010 (token optimization), ADR-0023 (skill promotion), ADR-0035 (episodic consolidation), ADR-0036 (agent-managed skills), `docs/43-learning-loop.md`, backlog T-019 (skill rollback)

## Context

We compared the learning loop with [Hermes Agent](https://github.com/NousResearch/hermes-agent) at commit `a223631c`, by reading the source of both. The Anvio findings below come from code reading. Only the slug problem was checked by running the regex; the others still need a reproducing test.

### Current behavior

| Step              | Code                                                    | What it does                                                                                               |
| ----------------- | ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Session learning  | `LearningEngine.onSessionCompleted`                     | Once the session is quiet: regex facts, a summary, and a skill draft if `captureOn` allows it              |
| Tool-use learning | `ToolGateway.call`, `LearningEngine.onToolUseCompleted` | After every successful tool call: one model call that may write a draft                                    |
| Recall            | `MemoryProvider.getContext`                             | Searches past entries and returns them as `longTerm`                                                       |
| Prompt            | `packages/agents/src/runtime.ts`                        | Uses `shortTerm` only. Agents with a soul also get the user's last 20 facts through `SoulEngineImpl`       |
| Publishing        | `SkillEvolutionWriter.promoteDraft`                     | Copies a reviewed draft to `workspace/skills/`, and refuses to overwrite a different skill without `force` |

### Limitations

1. **Tool-use learning delays the agent.** `ToolGateway.call` awaits the hook, so the next step waits for a model call whenever a provider is available and the output is at least 20 characters. Each accepted proposal writes a new file, and `captureOn` is not consulted.
2. **Recall is computed and discarded.** Nothing reads `longTerm`. Session summaries reach the model only if it calls `memory_recall`, and agents without a soul do not get facts either. The recall query is also the last _stored_ user message, not the incoming one.
3. **Promoted slugs can be wrong.** `skill_manage create` uses the session id `skill_manage`, which is shortened to `skill_ma`. The suffix regex in `promoteDraft` does not accept `_`, so `deploy-helper` is published as `deploy-helper-skill_ma-<timestamp>`.
4. **Fact extraction is four regexes and a `prefer` check.** It is effectively English-only.
5. **Learning only adds.** A lesson about an existing skill becomes a separate draft, and nothing records which skills are used.
6. **Skill changes cannot be undone one by one.** `/edit` and `/rm` record hashes in `workspace/audit/mutations.jsonl` and keep the old file in the trash. `promoteDraft`, `SkillInstaller` and plugin installs record nothing there, and `promote --force` overwrites the old skill without a copy. The audit stores hashes but no content, so it cannot restore anything.

### What Hermes does differently

- **Trigger.** Learning is on by default and counter-driven: a memory review after 10 user turns, a skill review after 10 tool iterations. The review runs after the reply is delivered. The counters restart when a review runs or when the agent uses the memory or skill tool itself.
- **Built-in memory.** Two small curated stores, `USER.md` (1,375 characters) and `MEMORY.md` (2,200 characters), are rendered into the system prompt. The text is a frozen snapshot, reloaded when the prompt is rebuilt, so the prompt cache stays valid. A write over the limit is refused until the agent makes room. Entries are scanned for injection patterns.
- **Older history** is not injected. The agent looks it up with `session_search`. External memory providers may add fenced recall to a turn.
- **Skills.** The review prefers patching an existing skill to creating one, and must read a skill before editing it. A curator later archives unused skills.
- **Publishing.** Edits go live directly by default, backed by a ledger and rollback. Anvio reviews before publishing.

## Decision

Evolve `packages/learning`; do not add a subsystem. Follow the Hermes pattern for when learning runs and how memory reaches the prompt. Add a ledger with rollback so that skills can also be published directly, as Hermes does, where the owner allows it.

| Part                     | Verdict  | Reason                                                   |
| ------------------------ | -------- | -------------------------------------------------------- |
| Draft and `promote` gate | KEEP     | Learned text can carry prompt injection from tool output |
| `SessionIdleQueue`       | KEEP     | Already runs learning once per quiet session             |
| Tool-use learning        | REFACTOR | Useful signal, wrong time to process it                  |
| Recall into the prompt   | REPLACE  | Bounded memory blocks replace a search nobody reads      |
| Regex fact extraction    | REPLACE  | Kept only as the fallback when no model is configured    |
| Mutation audit           | REFACTOR | Has the right shape, but lacks content and most writers  |
| `SkillEvolutionWriter`   | REFACTOR | Needs patch drafts and an explicit target slug           |

### Phase 1: fix defects

1. **Count, then review.** The tool hook only increments a counter and adds the outcome to a bounded per-session buffer. After 10 tool iterations, one skill review covers the whole buffer. It starts after the reply is delivered and never blocks a turn. The counter is stored in session metadata, so it survives separate `anvio run` calls and restarts. Scheduled runs and delegated sub-agents do not trigger reviews.
2. **New default `captureOn: auto`.** `auto` means the counter decides. An explicit `always`, `mention` or `manual` keeps its meaning and now also covers tool-use learning. A later review in the same session updates that session's draft instead of adding a file.
3. **Bounded memory in the system prompt.** Two blocks are added for every agent, with or without a soul:
   - `user`: who the user is and what they prefer, at most 1,375 characters.
   - `memory`: facts about the environment and projects, at most 2,200 characters.

   Both are scoped to the user, because one Anvio workspace can serve many people. They are frozen per session and rebuilt when the history is compressed, which already invalidates the prompt cache. They are labelled as unverified notes, not instructions. The `user` block replaces the soul's list of 20 facts, so nothing appears twice. In this phase it holds the newest stored facts that fit, and the `memory` block stays empty.

4. **Look up history on demand.** Summaries and old conversations stay behind `memory_recall` and `session_search`. The built-in provider stops running a search in `getContext` that nobody reads. Recall from an external provider (Honcho, gbrain) is added to the current turn as a labelled block, queried with the incoming message, and not saved to history.
5. **Record the target slug.** Drafts store their target slug in frontmatter, and `promoteDraft` reads it. The regex remains for drafts written before this change.

### Phase 2: skill ledger and rollback

6. **Extend the existing audit.** `mutations.jsonl` stays the only log. Skill entries gain an id, the source session, and a list of affected files with their full SHA-256 before and after. File contents go to `workspace/audit/blobs/<sha256>`, so identical content is stored once. Old entries stay readable but cannot be rolled back.
7. **Cover every writer.** Promote, `/new`, `/edit`, `/rm`, skill install, upgrade and remove, plugin installs, and archiving all go through one `SkillLedger`. It lives in `packages/workspace`, next to the audit and trash code. `learning` and `skills` receive it through a port in `core`, so they gain no new dependency. Changes made in an external editor are not recorded.
8. **Rollback.** `anvio skills history [slug]` lists entries and `anvio skills rollback <id>` restores the state before one of them, with the same commands in chat. A rollback:
   - checks that every needed blob exists and matches its hash before changing anything;
   - refuses if the skill has changed since that entry, unless forced, and shows the diff;
   - records itself as a new entry, so it can be undone too;
   - only touches paths inside the skills directory.
9. **Direct publishing.** `evolution.requireApproval: false` already publishes tool-use skills without review. It now covers every learned draft. The ledger entry is written first, and if that fails nothing is published. The user is told what changed and gets the rollback command. Changes made by a person still go through when the ledger fails, with a warning.
10. **Keep the default at review.** `requireApproval` stays `true`. Audit finding T-001 set it because learned text can carry instructions from untrusted tool output. A rollback repairs a bad skill after someone notices it; it does not stop the skill from being used before that.

The log and blobs are size-limited. The oldest entries are dropped first, then blobs that no entry refers to.

### Phase 3: curated memory

11. **Let the model curate.** After 10 user turns, a memory review reads the conversation and both blocks, then adds, replaces or removes entries. Each fact goes to exactly one block and must be grounded in a user message or tool result. A write over the limit is refused, so the review has to make room first. The regexes remain only for setups without a model.
12. **Scan before storing.** Entries that match prompt-injection patterns are rejected, because they would persist in the system prompt. The same check runs on learned skills before direct publishing. We found no such scanner in Anvio today.
13. **Say what not to learn.** The prompts exclude transient errors, missing setup, claims that a tool "does not work", one-off tasks, attempts that never succeeded, and guesses about the user.

### Phase 4: patch instead of add

14. **Patch drafts.** The review prefers changing a skill that was active in the session, then another existing skill, and creates a new one last. It receives the current text of the skill it changes. The draft stores the target slug and a hash of the version it was based on. `promote` shows the diff and refuses if the skill has changed since.
15. **Skill usage.** A sidecar file records use count and last use, outside skill frontmatter. A CLI command lists unused learned skills and archives them on request. Nothing is archived automatically, and hand-written or installed skills are never candidates.

Each phase ships separately. Phase 1 starts with a failing test for each defect. Later phases do not block it. Phase 4 needs the ledger from phase 2, and direct publishing should not be enabled for untrusted input before the scanner in phase 3 also covers skills.

`evolution.allowAutoUpdate: false` still disables all learning writes. Everything here works at Level 1 with filesystem storage.

### Phase 1 implementation notes

- The count is saved once per run, when the run completes, not on every tool call. Calls from a run that crashes are not counted.
- `auto` also reviews a session that contains a `/capture` marker, as `mention` did.
- The frozen memory text is kept in process memory, so a restart rebuilds it.
- The Honcho endpoint Anvio uses takes no query, so its recall is still selected by user and session. gbrain is queried with the incoming message.
- Vendor runtimes get the memory block through the system prompt, but not external recall.
- `onToolUseCompleted` and `proposeFromToolUse` are removed. `onSessionCompleted` takes the buffered tool outcomes instead.
- Only the settings phase 1 uses exist so far: `learning.skillReviewInterval` and `memory.userCharLimit`.

### Phase 2 implementation notes

- **The log is not trimmed.** The decision above limits both the log and the blobs. `mutations.jsonl` also audits agents, souls and other primitives, so trimming it would lose their history. Only the blobs are limited, to 50 MB. An entry whose content was dropped stays in the log and refuses to roll back.
- A rollback restores the files its entry changed, not the whole skill, and also the skill's install record. Without the latter, `skill upgrade` would report the old version as up to date.
- Two more writers were found and covered: `anvio kb import-manifest` and `anvio trash rm|restore`.
- `skill_manage promote` is called by an agent, so it follows the direct-publishing rule: no log entry, no publishing.
- Session drafts that are published directly are named `<agent>-<topic>`. Under the agent's name alone, the second one would always collide.
- A direct publish never replaces a different skill. A later review of the same session therefore leaves a draft, until patch drafts exist (phase 4).
- Skill folders with links or files over 5 MB are recorded but cannot be rolled back.
- Order across processes is not guaranteed: two processes that change one skill at the same moment may record the wrong "before" state.

### Phase 3 implementation notes

- The blocks are one document per person, `memory/blocks/<user>.json`, written through the storage provider. Until the first review it does not exist, and the newest stored facts that fit are shown. Facts stored after the last review are shown too, so setups without a model keep learning.
- **A review never deletes stored facts.** Text it adds is also stored as a fact, so it stays searchable and syncs to Honcho and gbrain. Removing an entry takes it out of the prompt only; `memory_recall` can still find it. A bad review can therefore not destroy anything.
- **"Remember that …" does not wait for the counter.** The old patterns now also bring the review forward. Otherwise a one-turn `anvio run` would never learn.
- `learning.memoryReviewInterval: 0` turns the review off and goes back to the patterns alone.
- Turns are counted when a run completes. Scheduled runs and delegated sub-agents are not counted. A review that fails keeps the count and is tried again when the session next goes quiet.
- If an edit is refused, the model is told why and gets one more try. A review is therefore one or two calls.
- The scanner, `scanLearnedText` in `core`, was written for Anvio in English and Indonesian. It also rejects known credential formats and hidden characters. It knows fixed phrasings only, so a reworded attack passes. It does not make `requireApproval: false` safe for agents that read untrusted content.
- The scanner checks memory when it is stored and when it is read, and skills only when they are published without review. A person who promotes a draft is not blocked.
- When a setup without a model has learned a wrong fact, only editing the files corrects it. There is no command to view or edit the blocks yet.

### Phase 4 implementation notes

- **Only `skills/<slug>.md` can be changed**, and only the text after the frontmatter, so a review cannot alter triggers or permissions. YAML skills and skill folders (`<slug>/SKILL.md`) are left alone. So is a Markdown file with the name of a YAML skill, because the runtime uses the YAML one.
- The model sends find-and-replace edits; each must match exactly once. It sees up to five active skills in full and the others by name, and has to get a skill's text before it can change it. A review is at most three calls. If no edit fits, there is no draft: a new skill about the same subject would be a duplicate.
- A patch draft is a short header followed by the whole new skill. `--force` on a changed skill therefore replaces the newer text; the diff shows what would be lost.
- A second review in the same session builds on its pending patch, unless changes to that skill are published directly. There, a pending patch means that somebody rolled it back.
- **Publishing without review only changes learned skills.** Changes to a hand-written skill wait for a person even with `requireApproval: false`.
- `/capture` as a command still creates a new skill.
- **Learned skills did not work before this phase.** `SkillRegistry` read only YAML, so an agent that listed a Markdown skill failed with "Skill not found". Markdown is now read when there is no YAML skill with that name. Triggers in Markdown skills are still not matched.
- Drafts whose name or description contained a colon had frontmatter that did not parse. New drafts quote them.
- A use is a turn with the skill in its prompt, or a `skill_view` call. Counts are in `workspace/audit/skill-usage.json`. Which skills a session used is kept in process memory, so after a restart a review sees them by name only.
- A skill counts as unused if it was neither used nor changed for 30 days (`--days`), counted from when counting started. Learned means that its frontmatter records a source session. Skills that an agent or goal names are not listed, and archiving one needs `--force`.
- Archived skills move to `skills/_archive/`; a rollback of the entry brings them back.

## Consequences

- Tool calls no longer wait for learning. A session makes at most one skill review per 10 tool iterations instead of one model call per tool call.
- **Behavior change:** souls that do not set `captureOn` move from `mention` to `auto`, so long sessions produce drafts without `/capture`. Issue #64 changed the default to `mention` because `always` drafted on every turn. The counter and one draft per session are meant to prevent that from returning. Souls that set a value are unaffected. This needs a changelog entry.
- **Behavior change:** a soul with `requireApproval: false` published only tool-use skills. It now publishes every learned skill, including session drafts.
- Outcomes still in the buffer are lost if the process stops; the counter is not.
- Each system prompt grows by at most 3,575 characters plus labels. A fact learned during a session appears in the prompt only after a rebuild or in the next session.
- A wrong stored fact now affects every agent that talks to that user, not only agents with a soul.
- Existing users may have more facts than fit. Older ones stay in storage and remain searchable.
- Every skill change can be traced to a person or session and undone. Skill content is also kept in `workspace/audit/blobs`, so deleting a skill no longer deletes its text. Removing a leaked secret means purging the blob as well.
- Patch drafts are harder to review than new files, so the diff output must be readable in chat channels.

## Alternatives considered

- **Fork a full agent for review, like Hermes.** Deferred. A comment in the Hermes source puts it at about 30K tokens per review, and keeping that affordable depends on prompt-cache parity with the parent. Revisit if patch drafts from a single call prove too weak.
- **Publish directly by default, like Hermes.** Not chosen for now. The ledger makes it possible, but the default would reopen T-001. Owners can opt in per soul.
- **A separate ledger file for skills.** Rejected. Skill edits would then be recorded in two places.
- **Use git for history.** Rejected. A workspace is not always a git repository, and Level 1 should not require one.
- **Let the ledger fail open, like Hermes.** Rejected for direct publishing, because rollback is what makes publishing without review acceptable.
- **Make tool-use learning opt-in through `captureOn: mention`.** Rejected by the owner in favor of the counter.
- **Inject the top search results on every turn.** Rejected by the owner in favor of the bounded blocks. It would change the prompt each turn and hide which facts are active.
- **Run the tool hook without awaiting it.** Rejected. It removes the delay but keeps one model call per tool call.
- **Literal `USER.md` and `MEMORY.md` files.** Not adopted. The blocks are stored through the existing storage provider, so they work with every storage tier.

## Settings

The Hermes values are the defaults: 10 user turns, 10 tool iterations, 1,375 and 2,200 characters. They become workspace settings, and an interval of `0` turns that review off.
