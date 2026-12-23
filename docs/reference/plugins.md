# Plugin reference

A plugin bundle is a directory or git repository that adds skills, agents, personas and MCP servers to a workspace in one step. It contains only files; it cannot add built-in tools, channels, runtimes or other code. Design: [ADR-0040](../adr/0040-plugin-packaging-and-marketplace.md).

## Commands

```bash
anvio plugin install ./my-plugin
anvio plugin install https://github.com/owner/repo.git --path my-plugin --ref v1.2.0
anvio plugin list
anvio plugin info my-plugin
anvio plugin remove my-plugin
```

## Bundle

```
my-plugin/
  anvio-plugin.yaml
  skills/deep-research/SKILL.md
  agents/researcher.md
  personas/scholar.md
  mcp.json
```

```yaml
apiVersion: anvio.io/v1
kind: Plugin
metadata:
  name: my-plugin # kebab-case
  version: 1.2.0
  description: Web research skill and search server
spec:
  skills: [./skills/deep-research]
  agents: [./agents/researcher.md]
  personas: [./personas/scholar.md]
  mcpServers: ./mcp.json # or an inline map
  tools: [web_search] # shown at install, never enabled
  requires:
    env: [BRAVE_API_KEY]
    bins: [uv]
    engines: { anvio: '>=2.15.0' } # shown, not checked
```

`mcp.json` uses the `mcpServers` object of Claude Code and Cursor: `{ command, args, env }` or `{ url, headers }`. Names of skills, agents and personas come from their folder or file name and must be kebab-case. Schema: `packages/core/src/schemas/plugin.schema.ts`.

## What an install does

- It applies completely or not at all. If a step fails, earlier steps are undone.
- It refuses to replace anything. Every conflict is listed.
- It adds MCP servers with `enabled: false`. Review the command, set `enabled: true` in `mcp/servers.yaml`, then restart the gateway.
- It lists missing environment variables and programs. It does not set or install them.
- It records version, source, git commit and file hashes in `workspace/plugins/_installed/manifest.yaml`.

## Removing

`remove` stops when an installed file was edited or a file was added to an installed skill; `--force` deletes them anyway. An MCP server that now has a different command or URL is kept.

## Trust

Skills, agents and personas are active as soon as they are installed, and their text steers the model. Read a third-party bundle before installing it. Paths outside the bundle and symlinks are refused, and MCP servers and tools stay off until you enable them, but the instructions themselves are not checked.

## Not available yet

Upgrade (remove, then install again), a registry with search, importing Claude Code, Hermes or Cursor plugins, and export.
