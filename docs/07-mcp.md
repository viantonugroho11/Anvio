# MCP Architecture

Anvio is an **MCP client**. It connects agents to external MCP servers and exposes their tools through the tool loop. Anvio does not run an MCP server itself.

## Components

| Component            | Location                                            | Responsibility                                                                                                                                                        |
| -------------------- | --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Integration registry | `packages/integrations/src/integration-registry.ts` | Loads `workspace/mcp/servers.yaml`; add, enable, disable and remove servers at runtime                                                                                |
| `McpBridge`          | `packages/integrations/src/mcp-bridge.ts`           | Pools one client per server; `listTools`, `callTool`, `invalidate`, `close`                                                                                           |
| Client               | `packages/integrations/src/mcp-client.ts`           | One SDK client per server: pagination, reconnect, timeouts                                                                                                            |
| stdio client         | `packages/integrations/src/mcp-stdio-client.ts`     | Spawns the server process. Newline-delimited JSON-RPC only                                                                                                            |
| HTTP client          | `packages/integrations/src/mcp-http-client.ts`      | Remote servers by URL ([ADR-0037](adr/0037-remote-mcp-servers-over-http.md))                                                                                          |
| OAuth                | `packages/integrations/src/mcp-oauth.ts`            | `anvio mcp login`; token refresh                                                                                                                                      |
| Catalog sync         | `packages/integrations/src/mcp-catalog-sync.ts`     | Reloads tools that changed; retries servers that were down                                                                                                            |
| Tool search          | `packages/integrations/src/mcp-tool-search.ts`      | Search, describe and call tools for large catalogs                                                                                                                    |
| Tool catalog / port  | `packages/platform`                                 | MCP tools appear to agents as `anvio_mcp__<server>__<tool>`                                                                                                           |
| First-call gate      | `packages/platform` (`mcpFirstCallGate`)            | The first call to each MCP server in a session requires human approval; the run pauses and resumes after the decision. `trust` and `askTools` on a server override this |

The clients wrap the official SDK client ([ADR-0042](adr/0042-official-mcp-sdk-client-and-tool-search.md)). Conformance is checked by an end-to-end test against a server built with `@modelcontextprotocol/sdk` (`tests/integration/e2e/mcp-approval.e2e.integration.spec.ts`).

## Behaviour

- **Agent-managed servers.** With the `mcp_manage` tool enabled (off by default), agents can register and toggle servers without a restart ([ADR-0036](adr/0036-agent-managed-skills-and-mcp-servers.md)).
- **Failure handling.**
  - A server binary that is missing or crashes is logged and does not stop the platform.
  - A lost connection is opened again on the next call. The failed call itself is not repeated, because the server may have run it; the exception is a call refused for an expired session.
  - After three failed connections in a row, calls fail at once for 5 to 60 seconds.
  - A server that cannot be listed is tried again in the background, so its tools appear once it is up.
- **Changing tools.** When a server sends `tools/list_changed` or reconnects, its tools are listed again; agents see the change on their next turn.
- **Many tools.** Above about 10,000 tokens of MCP tool definitions, agents get three search tools instead ([reference](reference/mcp.md#tool-search)).
  - Server processes are terminated on `platform.shutdown()`.
- **Environment.** stdio servers currently inherit the full process environment, including every API key ([ROADMAP T-047](ROADMAP.md#p0-security-and-correctness)). Only run MCP servers you trust.

## Configuration

See [71 — MCP setup guide](71-mcp-setup-guide.md). CLI: `anvio mcp list|test|health|login|preset`.
