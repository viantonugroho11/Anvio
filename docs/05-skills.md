# Skills

Reusable capability modules attachable to any agent. A skill adds typed inputs, structured execution steps, and defined outputs to an agent's system prompt — making authoring explicit and composable rather than free-form prose.

## Skill format

Skills are Markdown files with YAML frontmatter (or plain `.yaml`). The minimal form is just `name` + `description` + body instructions. The full structured form adds parameters, steps, outputs, and triggers.

### Minimal (prose-only)

```markdown
---
name: Research
description: Deep research and synthesis
---

When researching a topic:
1. Gather sources from multiple angles
2. Cross-check claims
3. Synthesise into a clear summary
```

### Structured (v2 — parameters, steps, outputs, triggers)

```markdown
---
name: Code Review
description: Structured code review with findings output
version: "2.0.0"
parameters:
  - name: target
    type: string          # string | number | boolean | array | object
    description: File path or PR URL to review
    required: true
  - name: focus
    type: string
    required: false
    enum: [correctness, security, performance, style, all]
    default: "all"
steps:
  - id: gather
    action: Read code changes
    tool: file_read        # gateway tool key
    output: code_content   # stores result as $code_content
  - id: security_scan
    action: Check for OWASP top 10 vulnerabilities
    condition: "focus == 'security' || focus == 'all'"
    output: security_findings
    onError: skip          # fail | skip | retry
  - id: report
    action: Merge and rank findings by severity
    output: final_report
outputs:
  - name: findings
    type: array            # string | number | boolean | array | object | markdown
    description: Review findings with file, line, severity
  - name: summary
    type: markdown
    description: Prioritised review summary
triggers:
  - code review            # string pattern
  - review this PR
  - event: pull_request    # structured event trigger
    channel: github
composable: true           # can be called from other skills
timeout: 120000            # ms
---

When reviewing code:
1. Check correctness and edge cases
2. Identify security vulnerabilities
3. Prioritise findings by severity (critical → error → warning → info)
```

## Schema reference

| Field | Type | Description |
|-------|------|-------------|
| `parameters[]` | array | Typed inputs the agent must collect |
| `parameters[].name` | string | Input name |
| `parameters[].type` | enum | `string` `number` `boolean` `array` `object` |
| `parameters[].required` | bool | Default `true` |
| `parameters[].default` | any | Used when not required and not provided |
| `parameters[].enum` | string[] | Allowed values |
| `steps[]` | array | Ordered execution steps |
| `steps[].id` | string | Unique step identifier |
| `steps[].action` | string | Human-readable description of what this step does |
| `steps[].tool` | string | Gateway tool key to call (optional) |
| `steps[].args` | object | Tool arguments, supports `{{param}}` interpolation |
| `steps[].condition` | string | Expression — step skipped when falsy |
| `steps[].onError` | enum | `fail` (default) `skip` `retry` |
| `steps[].maxRetries` | int | Used with `onError: retry` |
| `steps[].output` | string | Variable name to store step result |
| `outputs[]` | array | Defined result values the skill produces |
| `triggers[]` | array | String patterns or `{event, condition, channel}` objects |
| `composable` | bool | Skill can be called from other skills |
| `timeout` | int | Max execution time in ms |

## Trigger index cache (P1.S8, since v1.27.0)

`DefaultAgentRuntime` no longer parses every skill YAML per message. It holds one `SkillTriggerCache` (from `@anvio/skills`) which:

- stats every `*.yaml` in the bundled + workspace catalog directories on each `matchAll(message, ctx)` call
- re-parses only files whose `mtimeMs` changed since the last refresh
- drops cache entries for files that were deleted
- prefers workspace over bundled when both define the same slug

Rebuilding the index is O(N) `fs.stat` calls per message, not O(N) `readFile + parseYaml`. For a 30-skill catalog the per-message overhead drops from tens of ms to sub-ms. The cache is process-local; multi-process workers each hold their own.

Programmatic use — outside the runtime — via `SkillTriggerCache.fromResolver(catalogResolver)` or the direct `new SkillTriggerCache({ bundledDir, workspaceDir })` constructor.

## Bundled skills

Available in `configs/skills/` — no install needed:

| Skill | Category | v2 structured |
|-------|----------|---------------|
| `code-review` | Engineering | ✅ |
| `architecture` | Engineering | ✅ |
| `coding` | Engineering | — |
| `debugging` | Engineering | — |
| `research` | Knowledge | — |
| `planning` | Productivity | — |
| `documentation` | Knowledge | — |
| `finance` | Domain | — |
| `coach` | Personal | — |
| `assistant` | General | — |
| `project-manager` | Productivity | — |

## Attach skills to an agent

```markdown
---
# workspace/agents/reviewer.md
persona: reviewer
skills:
  - code-review
  - architecture
---
You are a senior code reviewer.
```

## CLI

```bash
anvio skill catalog            # list all bundled + workspace skills
anvio skill catalog --source bundled
anvio skill install aws        # install optional skill
anvio skill list               # list installed
```

## Skill resolution order

1. `workspace/skills/{slug}.yaml` (user override wins)
2. `configs/skills/{slug}.yaml` (bundled)
3. `workspace/skills/{slug}.md` or `{slug}/SKILL.md`; a YAML skill with the same name hides it
4. Remote catalog (future)

## Learning loop

A few seconds after the reply that makes a review due, or when a session has been quiet for `ANVIO_LEARNING_IDLE_MS` (default 5 minutes; one-shot CLI runs and `/capture` do not wait), and if the soul's `evolution.allowAutoUpdate` is enabled, the learning loop (`packages/learning`) may auto-draft a skill from the session pattern. Drafts land in `workspace/skills/_drafts/`, named by their topic like the skill they become (`check-service-health.md`), with a number when the name is taken.

Each draft carries lineage under a `source:` key in its frontmatter — `sessionId`, `agentId`, `channel`, `userId`, `messages` (count), `capturedAt`, and `targetSlug` (the name it is published under). This survives the skill parser (which ignores unknown top-level keys) and stays grepable.

Manage drafts from the CLI:

```bash
anvio skill drafts               # list pending drafts (alias of `anvio learning drafts`)
anvio skill promote <slug>       # promote to workspace/skills/ (alias of `anvio learning promote`)
anvio skill promote all          # promote every draft that passes the checks
```

Or from any channel with the shared slash-command router (v2.1.0, ADR-0023):

```
/drafts               # list pending drafts
/draft <slug>         # show a draft's frontmatter + body
/promote <slug>       # promote a draft (add --force to overwrite)
/promote all          # promote every draft that passes the checks
/discard <slug>       # soft-delete (moves to _drafts/_discarded/)
/capture              # force-extract a draft from the current session
```

When the learning loop produces a draft during a chat session, the bot announces it by its title. On Telegram it has Save, Discard and View buttons, and so have `/drafts` and `/draft`; other channels show the commands as text. A button does the same as typing its command. `/drafts` leaves out drafts that are already saved.

`promote all` does not ask about each draft, so some stay drafts, with the reason: those that only copy tool output, look like an injected instruction or contain a credential, or would replace another skill or change one that was not learned. Each saved skill can be undone on its own.

A draft ends with an excerpt of the chat for its reviewer. The excerpt is not copied into the skill.

### Save skills without asking

By default a person saves each draft. To let the agent save what it learns, put this at the very top of the `SOUL.md` of its soul, above the first heading:

```yaml
---
evolution:
  requireApproval: false
---
```

The bot then announces each new or improved skill with an Undo button (`/skills rollback <id>`). A draft still waits for a person when the scan finds text that looks like an injected instruction, when another skill has its name, or when it would change a skill that was not learned. The scan does not catch everything: tool results, such as a fetched page, can influence what is learned.

The system prompt tells agents when their chats are reviewed and which commands the user has, following the settings below.

### Force capture and offline transcripts

`SkillEvolutionSummarizer.shouldCreate` returning `false` used to drop the session silently. `--force` on the CLI and `/capture` in chat bypass that gate:

```bash
anvio learning promote-session <sid> --force
anvio learning capture --messages transcript.json --agent tech-lead
```

The transcript is an array of `{ role, content }` — paste from Slack, an issue thread, or a saved conversation and extract a skill without a running Anvio session.

### Capture-on modes

`soul.spec.evolution.captureOn` governs the auto-draft path:

| Mode | Behavior |
|---|---|
| `auto` (default) | Review after 10 tool calls in the session (`spec.learning.skillReviewInterval` in `anvio.yaml`, `0` turns it off), or when the session contains a `/capture` marker |
| `always` | Review every session that goes quiet |
| `mention` | Only draft when the session contains a `/capture` marker |
| `manual` | Never draft automatically; only `--force` / `/capture` produce drafts |

A review looks at the conversation and the recent tool results together, and updates the session's own draft instead of adding files. Calls to Anvio's own tools, to MCP servers and to Claude Code's built-in tools, such as `Bash`, count; failed calls, `ToolSearch` and the built-in tools of the other vendor CLIs do not. The review reads up to 800 characters of each of the last 10 results, so what a command printed can reach the model that reviews. Scheduled runs and delegated sub-agents do not count either. The mode also applies to agents without a soul, which use `auto`.

`allowAutoUpdate: false` still wins — a soul with evolution off never drafts, regardless of `captureOn`.

### Draft housekeeping

```bash
anvio learning drafts prune --older-than 7d      # or 24h / 60m / 3600s
```

### Diff-mode promotion

When the promoted skill would overwrite an existing file with different content, `promote` refuses and prints the diff. Re-run with `--force` to apply.

### Changes to existing skills

A review prefers improving a skill the session used over adding a new one. The draft is named `patch-<skill>-…`, and the chat message, `/draft` and `/promote` show what it changes.

- Only the text of `workspace/skills/<slug>.md` can change, not its frontmatter. YAML skills and skill folders are left alone.
- If the skill changed after the draft was made, `promote` stops and shows a diff. `--force` replaces the newer text with the draft.

### Unused skills

Anvio counts the turns in which a skill is in the prompt, and `skill_view` calls, in `workspace/audit/skill-usage.json`.

```bash
anvio skill unused [--days 30]          # learned skills neither used nor changed since
anvio skill archive <slug> [--force]    # move one to skills/_archive/
```

Nothing is archived automatically. Only learned skills can be archived, not hand-written or installed ones. A skill that an agent or goal names needs `--force`, because that agent stops working without it. `anvio skill rollback <id>` brings a skill back.

### Undo a skill change

Every change Anvio makes to a skill is recorded with the content it replaced: promote, `/new`, `/edit`, `/rm`, `anvio trash rm|restore`, install, import, upgrade, archive and plugin installs.

```bash
anvio skill history [slug]              # changes, newest first, with their ids
anvio skill rollback <id> [--force]     # put the files back to before that change
```

In chat: `/skills history [slug]` and `/skills rollback <id> [--force]`.

- If the skill changed since that entry, the rollback stops and shows a diff. `--force` applies it anyway.
- A rollback is an entry too, so it can be undone the same way.
- Not recorded: edits made in an editor or by an agent's file tools, and changes from before this feature. A skill folder with links or files over 5 MB cannot be rolled back.

The log is `workspace/audit/mutations.jsonl` and the old content is in `workspace/audit/blobs/`, up to 50 MB; the oldest copies are dropped first. **Deleting a skill does not delete these copies.** If a skill contained a secret, find its hashes under `files` in the log and delete those blobs as well, along with the copy in `workspace/_trash/`.

### Publishing without review

With `evolution.requireApproval: false` in the soul, every learned draft is published right away, and the chat message includes the rollback command. The change is recorded first; if that fails, or another skill has the same name, the draft waits for review. The default stays `true`. Changes to skills that were not learned always wait for review. Learned text can carry instructions from web pages and other tool output. A scanner catches known phrasings but misses reworded ones, so keep the default for agents that read untrusted content.

See `docs/adr/0023-workspace-slash-commands.md` for the cross-channel router shape.
