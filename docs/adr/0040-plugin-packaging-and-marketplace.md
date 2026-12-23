# ADR-0040: Plugin packaging + cross-ecosystem marketplace

- **Status:** Accepted (2026-12-23); phase 1 implemented
- **Date:** 2026-12-21
- **Deciders:** Repository owner
- **Related:** [ADR-0036](0036-agent-managed-skills-and-mcp-servers.md) (agent-managed skills/MCP), [ADR-0037](0037-remote-mcp-servers-over-http.md) (remote MCP), [ADR-0038](0038-extensible-agent-platform-positioning.md) (extensible platform), [ADR-0039](0039-in-house-mcp-client.md) (MCP client)

## Context

Anvio is extensible today, but there is **no single "install a plugin" unit**. Capabilities are added by editing config and importing pieces separately:

- **Skills** — `anvio skill catalog|install|import|validate|upgrade`. `packages/skills/src/skill-import.ts` already clones **git/URL** sources (`isGitSource()`, `cloneImpl`, `subDir`) and `skill-installer.ts` records an install manifest (`workspace/skills/_installed/manifest.yaml`, source `bundled|url|dir`).
- **MCP servers** — `anvio mcp list|test|health|preset`. `packages/integrations/src/mcp-preset.ts` merges a preset into `workspace/mcp/servers.yaml` (`applyMcpPreset`).
- **Blueprints** — `packages/blueprints/src/catalog-registry.ts`.
- **SKILL.md parsing** — `packages/core/src/markdown/skill-md.ts` already parses **agentskills.io / Hermes-style `SKILL.md`** into an Anvio `SkillDefinition`.

What is missing versus a marketplace like Hermes (`hermesagent.com/marketplace`, Claude Code plugins, Cursor):

1. a **remote registry/index** that can be browsed and fetched (Anvio's catalog is local-only);
2. a **single bundle unit** that carries MCP + skills + tools + channels together;
3. a **one-command install** that resolves a name from a registry and applies every piece in one transaction;
4. **importers** so bundles authored for Hermes / Claude Code / Cursor install into Anvio.

The user's goal: a marketplace-style install, and bundles from other ecosystems (Hermes, Claude Code, Cursor) should work.

## Decision

Define an **Anvio Plugin Bundle** format, a **marketplace index**, an `anvio plugin` CLI, and **importers** that map foreign bundle formats onto Anvio's. Reuse the existing installers (`skill-import`, `applyMcpPreset`, `IntegrationRegistry`) rather than re-implementing them. Nothing here changes Level-1 local-first defaults (ADR-0007/0038): a plugin is just files merged into the workspace.

### 1. Anvio Plugin Bundle

A directory (git repo, tarball, or local dir) with a manifest at the root:

```
my-plugin/
  anvio-plugin.yaml      # manifest
  skills/<name>/SKILL.md # agentskills.io/Hermes-compatible
  mcp.json               # MCP servers (Claude/Cursor-compatible schema)
  tools/                 # optional native tool defs
  agents/*.md            # optional agent defs
  personas/*.md          # optional persona bodies
```

`anvio-plugin.yaml`:

```yaml
apiVersion: anvio.io/v1
kind: Plugin
metadata:
  name: deep-research          # kebab-case, unique
  version: 1.2.0
  description: Web research skill + Brave MCP
  author: { name: vianto }
  homepage: https://...
  tags: [research, web]
spec:
  skills: [./skills/deep-research]       # dirs or SKILL.md
  mcpServers: ./mcp.json                 # or inline map
  tools: []                              # native tool ids this plugin registers
  agents: []
  personas: []
  requires:                              # declared, surfaced at install
    env: [BRAVE_API_KEY]
    bins: [uv]
    engines: { anvio: ">=2.15.0" }
```

Design choices:

- **Manifest is thin** — it points at files the existing installers already understand. No new execution model.
- **`mcp.json` uses the standard `mcpServers` schema** (`{ command, args, env }` or `{ url }`) — the same object Claude Code (`.mcp.json`) and Cursor (`.cursor/mcp.json`) use, so the file is portable in both directions.
- **Skills stay `SKILL.md`** — already the agentskills.io/Hermes shape Anvio parses.

### 2. Install flow — one transaction, then gate

`anvio plugin install <name|source>`:

1. Resolve source: registry name → git/url/archive; or a direct git/url/path/`owner/repo`.
2. Fetch into a temp dir (reuse `skill-import` clone path).
3. Detect format (Anvio / Claude Code / Hermes / Cursor — §4) and normalize to an Anvio bundle in memory.
4. Apply, recording each step so a failure rolls back:
   - skills → `SkillInstaller.installFromDir` (manifest source `plugin`)
   - MCP → `applyMcpPreset`-style merge into `workspace/mcp/servers.yaml`
   - tools → register ids, left **disabled** in the gateway allow-list
   - agents/personas → copy into `workspace/`
5. Write `workspace/plugins/_installed/manifest.yaml` (name, version, source, ecosystem, files touched) for clean `remove`/`upgrade`.

**Security gating (non-negotiable):**

- A plugin that brings **new tools** never auto-enables them. New tool ids land **disabled** behind the gateway allow-list and require the **soul** to grant them (see `docs/42-soul-gate.md`), just like agent-authored tools today.
- **New MCP servers are added disabled**; enabling one is an explicit step (it can run arbitrary commands).
- `requires.env` / `requires.bins` are **surfaced, never silently set**; secrets stay with the user (`connect put` / `secrets.env`).
- Installs are recorded with lineage so every change is auditable and reversible — consistent with the learning-loop draft model (`docs/43-learning-loop.md`).

### 3. Marketplace index

A JSON file in a git repo (Anvio-hosted + user-addable), fetched with the existing HTTP client:

```json
{
  "name": "anvio-official",
  "owner": { "name": "anvio" },
  "plugins": [
    { "name": "deep-research", "source": "github",
      "repo": "anvio/plugins", "path": "deep-research",
      "ecosystem": "anvio", "tier": "official",
      "category": "web", "tags": ["research"] }
  ]
}
```

This is intentionally **shape-compatible with Claude Code's `.claude-plugin/marketplace.json`** (`name`, `owner`, `plugins[]` with `source` of `github`/`url`/`git-subdir`/`npm`/`archive`), so a Claude Code marketplace can be consumed directly and an Anvio index reused there. CLI: `anvio plugin marketplace add <source>`, `anvio plugin search <q>`.

### 4. Cross-ecosystem compatibility

Importers normalize foreign bundles into the Anvio bundle at install time. What maps cleanly, and what does not:

| Source | Unit | MCP | Skills | Other | Fit |
| :- | :- | :- | :- | :- | :- |
| **Hermes** | "Portable Agent Plugins v1" = `mcp.json` + `skills/` | ✅ `mcpServers` | ✅ `SKILL.md` already parsed | voice/memory extras → ignored or mapped to providers | **High** |
| **Claude Code** | `.claude-plugin/plugin.json` + root dirs | ✅ `.mcp.json` | ✅ `skills/<n>/SKILL.md` | `commands/*.md`→skills; `agents/*.md`→agents; `hooks/hooks.json`→`packages/hooks`; `outputStyles`,`lspServers`,`workflows`→partial | **High** |
| **Cursor** | `.cursor/mcp.json` + `.cursor/rules/*.mdc` | ✅ same schema | rules → skill/persona text | no tool/agent concept | **Medium** |
| **Anvio** | `anvio-plugin.yaml` | native | native | native | **Native** |

Mapping rules:

- **MCP is the universal layer** — every ecosystem uses the same `mcpServers` object, so MCP servers port 1:1 in and out.
- **Claude Code `plugin.json`** — read `mcpServers`, `skills`, `commands`, `agents`, `hooks`; map by directory convention; ignore unknown keys with a warning (same tolerance Claude Code itself applies).
- **Claude Code `commands/*.md`** → Anvio skills (closest equivalent; the Claude docs themselves now prefer skills over commands).
- **Hooks** → `packages/hooks` where the event has an Anvio equivalent; otherwise recorded and skipped, not silently dropped.
- **Cursor rules (`.mdc`)** → injected as skill/persona guidance (Anvio has no separate "rules" concept).
- Anything with **no Anvio equivalent** (output styles, LSP, Claude-specific workflow JS) is **reported at install**, never faked.

Anvio → others: an Anvio bundle whose capabilities are MCP + `SKILL.md` is already a valid Hermes/Claude bundle; emit a `plugin.json` / `marketplace.json` shim on `anvio plugin export --format claude`.

### 5. CLI surface

```
anvio plugin install <name|git|url|path> [--enable-tools] [--scope project|user]
anvio plugin list|info <name>|remove <name>|upgrade <name>
anvio plugin marketplace add|list|remove <source>
anvio plugin search <query>
anvio plugin export --format anvio|claude|hermes
```

### 6. Phasing

1. **Bundle + local install** — `anvio-plugin.yaml`, `anvio plugin install <path|git>`, manifest, rollback. Reuses `skill-import` + `applyMcpPreset`. Ships value alone.
2. **Importers** — Claude Code + Hermes detection/normalization (highest-fit first).
3. **Registry** — marketplace index fetch, `search`, `marketplace add`.
4. **Cursor import + `export`** — rules mapping, shim emission.
5. **(Optional) web marketplace** in `apps/web`, backed by the same index.

### 7. Phase 1 as implemented

See the [plugin reference](../reference/plugins.md). Differences from the design above:

- `spec.tools` is shown at install and never written to the gateway allow-list. A bundle cannot carry tool code, so there is nothing to register, and `--enable-tools` does not exist.
- An install refuses to replace an existing skill, agent, persona or MCP server.
- The installed git commit is recorded. `requires.engines` is shown, not checked.
- `upgrade`, `--scope`, `owner/repo` shorthand and archives are not implemented. Upgrade waits for the open question on user edits.

## Consequences

- **Positive:** one install unit; reuses existing installers (small net-new code); consumes Hermes/Claude bundles without re-authoring; MCP ports both ways; stays Level-1 (just files in the workspace); security preserved (tools/MCP install disabled, soul-gated).
- **Negative / limits:** non-MCP, non-skill capabilities map imperfectly (hooks, output styles, LSP, Cursor rules) — honest degradation, not silent loss; a registry implies some curation/trust-tier policy (defer to Phase 3); supply-chain risk from third-party bundles is mitigated by disabled-by-default tools/MCP and explicit enablement, not eliminated.
- **Open questions:** trust tiers / signing for the registry; whether to adopt Claude Code's `marketplace.json` verbatim as Anvio's index format (maximizes interop) vs a thin Anvio superset; how `upgrade` reconciles user edits to installed files.

## Compatibility note

Claude Code and Hermes schemas above were read from their live docs on 2026-12-21. The **Cursor** mapping uses the well-established `.cursor/mcp.json` (`mcpServers`) + `.cursor/rules/*.mdc` layout but was **not** re-verified against live Cursor docs this session (the docs URL redirected); confirm before implementing Phase 4.
