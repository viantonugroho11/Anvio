# MCP reference

::: info What Anvio is, in MCP terms
Anvio is an **MCP client** (host). It connects agents to external MCP servers over **stdio** or **HTTP** and exposes their tools to the model next to the [built-in tools](./builtin-tools.md).

Anvio does **not** ship a standalone MCP server. You cannot point Claude Desktop, Cursor or VS Code at Anvio as an MCP server. To call Anvio agents from another system, use the [A2A server](../78-a2a-protocol.md), the gateway HTTP API, or the [ACP editor bridge](../39-editor-integration.md).

The one MCP server in the codebase is an **in-process** bridge named `anvio`, created only for the Claude Code runtime (see [below](#in-process-server-for-the-claude-code-runtime)).
:::

![MCP reference](../assets/diagrams/reference-mcp-1.svg)

## Configuration — `workspace/mcp/servers.yaml`

Schema: `packages/core/src/schemas/mcp.schema.ts`.

```yaml
apiVersion: anvio.io/v1
kind: McpConfig
metadata:
  name: default
spec:
  firstCallApproval: true # default — first call to each MCP server needs a human OK
  toolSearch: auto # auto | on | off, see "Tool search"
  agentAllowedCommands: [npx, uvx, node, python3, docker] # what mcp_manage may spawn
  agentAllowedEnv: [] # ${VAR} names mcp_manage may reference; default none
  servers:
    github: # local server over stdio
      command: npx
      args: ['-y', '@modelcontextprotocol/server-github']
      env:
        GITHUB_TOKEN: ${GITHUB_TOKEN}
      enabled: true
    docs: # remote server over HTTP
      transport: http
      url: https://mcp.example.com/mcp
      headers:
        Authorization: Bearer ${DOCS_MCP_TOKEN}
      allowedTools: [search, fetch_page]
      trust: full # run its tools without asking …
      askTools: [fetch_page] # … except this one
```

### Server fields

| Field            | Type                        | Default                     | Notes                                                                                             |
| ---------------- | --------------------------- | --------------------------- | ------------------------------------------------------------------------------------------------- |
| `transport`      | `stdio` \| `http` \| `stub` | `stdio`                     | `http` tries Streamable HTTP, then falls back to legacy HTTP+SSE                                  |
| `command`        | string                      | —                           | Required for `stdio` / `stub`                                                                     |
| `args`           | string[]                    | `[]`                        |                                                                                                   |
| `env`            | map                         | `{}`                        | Values may use `${VAR}` placeholders                                                              |
| `url`            | URL                         | —                           | Required for `http`                                                                               |
| `headers`        | map                         | `{}`                        | Values may use `${VAR}` placeholders                                                              |
| `allowedTools`   | string[]                    | all                         | Only these tool names are exposed to the agent                                                    |
| `trust`          | `ask` \| `full`             | follows `firstCallApproval` | Whether the first call per session needs approval, see [below](#permissions-and-safety)           |
| `askTools`       | string[]                    | none                        | Tools that need their own approval whatever `trust` says                                          |
| `timeoutSeconds` | number                      | `30`                        | Limit for one request; a tool that reports progress may take up to 10 minutes                     |
| `auth`           | `oauth`                     | —                           | `http` only: log in with `anvio mcp login <id>`, see [below](#oauth)                              |
| `oauth`          | map                         | —                           | `clientId`, `clientSecret`, `scope`, `redirectPort`; only for servers without client registration |
| `enabled`        | boolean                     | `true`                      |                                                                                                   |

Keep secrets as `${VAR}` placeholders — never literal values in the workspace.

A server added by an agent through `mcp_manage` may only reference variables listed in `agentAllowedEnv`, in `url`, `args`, `env` and `headers`. Otherwise an agent could send any secret of the process to a host it picks. Files you edit yourself are not restricted.

## Capabilities used

| MCP capability                         | Supported | Where                                           |
| -------------------------------------- | --------- | ----------------------------------------------- |
| `tools/list` (all pages), `tools/call` | Yes       | `packages/integrations/src/mcp-client.ts`       |
| `notifications/tools/list_changed`     | Yes       | `packages/integrations/src/mcp-catalog-sync.ts` |
| OAuth 2.1 authorization                | Yes       | `packages/integrations/src/mcp-oauth.ts`        |
| `resources/*`                          | No        | Not consumed by the agent loop                  |
| `prompts/*`                            | No        | Not consumed by the agent loop                  |
| Sampling, roots, elicitation           | No        | —                                               |

Tools are discovered at startup, when `mcp_manage` adds a server, and when a server reports a change or reconnects. A server that was down is tried again every 30 seconds, slowing to every 5 minutes. New tools appear on the agent's **next turn**.

## OAuth

For a remote server that needs a login:

```yaml
servers:
  tracker:
    transport: http
    url: https://mcp.example.com/mcp
    auth: oauth
```

```bash
anvio mcp login tracker
```

The command prints a URL and waits for the browser to come back to `127.0.0.1`. If the browser runs on another machine, that last page does not load: paste its address into the terminal. A running gateway picks the login up within 5 minutes and refreshes the tokens itself. When a login ends, tool calls fail with the command to run again.

- `ANVIO_CONNECTION_ENCRYPTION_KEY` must be set, with the same value for the command and the gateway. Tokens are stored encrypted in `workspace/connections/`.
- A login belongs to one URL. After changing `url`, log in again.
- If the server does not let clients register themselves, set `oauth.clientId` (and `clientSecret`), and `oauth.redirectPort` so that you can register `http://127.0.0.1:<port>/callback`.

## Tool search

Tool definitions are sent to the model with every request. When those of all MCP servers together exceed `toolSearchThresholdTokens` (default 10,000, estimated), agents get three tools instead:

| Tool                 | Purpose                                      |
| -------------------- | -------------------------------------------- |
| `anvio_mcp_search`   | Find tools by keyword                        |
| `anvio_mcp_describe` | Load the argument schemas of the tools found |
| `anvio_mcp_call`     | Run one tool by its full `anvio_mcp__…` name |

`toolSearch: on` always does this, `off` never. Approvals, `trust`, `askTools` and an agent's tool allow-list apply to the tool that is run, not to `anvio_mcp_call`, so existing rules keep working.

## Managing servers

| How                       | Command / tool                                                                                                               |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| List configured servers   | `anvio mcp list`                                                                                                             |
| Connect and list tools    | `anvio mcp test <id>`                                                                                                        |
| Health of all servers     | `anvio mcp health`                                                                                                           |
| Log in to an OAuth server | `anvio mcp login <id>`                                                                                                       |
| Ready-made presets        | `anvio mcp preset` — examples in `workspace/mcp/presets/*.yaml.example`                                                      |
| From inside an agent      | `mcp_manage` tool: `{ "action": "list"\|"add"\|"remove", ... }` — restricted to `agentAllowedCommands` and `agentAllowedEnv` |

## Permissions and safety

- **First-call approval** (`firstCallApproval: true`): the first call to an MCP server pauses the run for a human decision, resumed with `anvio approve <session> <id>` or a channel approval. The approval covers all tools of that server until a new session starts, for example with `/reset`. A tool in `askTools` needs its own.
- **Trust per server** (`trust`, `askTools`) overrides `firstCallApproval` for one server:

  | Setting                   | First call to a server in a session        |
  | ------------------------- | ------------------------------------------ |
  | `trust` not set           | follows `firstCallApproval`                |
  | `trust: ask`              | asks, also with `firstCallApproval: false` |
  | `trust: full`             | runs without asking                        |
  | tool listed in `askTools` | asks, whatever the settings above          |

  Names in `askTools` are the server's own tool names and must match exactly: a misspelt one protects nothing, so the gateway logs a warning at startup. If a server has a tool that runs other tools or commands (for example `execute_tools`), put it in `askTools`, because approving nothing there means approving everything behind it. An agent's own `approvals.requiredFor` still applies to trusted servers. Changes take effect after a gateway restart.

- **`trust` is for you to set.** `mcp_manage` and plugin installs never write it, so a server they add or replace has none. An agent that can write files in the workspace can still edit `servers.yaml`.
- **`allowedTools`** narrows what a server exposes.
- **Agent-registered servers** may only spawn executables listed in `agentAllowedCommands`.
- **Known gap:** stdio MCP servers currently inherit the full process environment ([ROADMAP T-047](../ROADMAP.md#p0-security-and-correctness)). Run untrusted servers in `docker` until this is closed.

## In-process server for the Claude Code runtime

When an agent runs on `runtime.provider: claude-code`, `packages/runtimes/src/claude-code/claude-code-tool-bridge.ts` wraps Anvio's runtime tool port (built-in tools + channel harness tools such as `anvio_channel__reply` and `anvio_channel__request_approval`) in an SDK MCP server named **`anvio`** via `createSdkMcpServer`. It lives only inside that run's process; it is not reachable over a transport.

Tool results come back as one `text` content item (JSON-encoded output); a failed tool sets `isError: true` with the error message.

## Related

- [07 — MCP architecture](../07-mcp.md)
- [71 — MCP setup guide](../71-mcp-setup-guide.md)
- [38 — Integration architecture](../38-integration-architecture.md)
