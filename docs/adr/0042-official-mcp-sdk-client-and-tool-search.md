# ADR-0042: Official SDK client behind `McpBridge`, live tool catalog and tool search

- **Status:** Proposed
- **Date:** 2026-12-24
- **Related:** [ADR-0006](0006-mcp-architecture.md), [ADR-0037](0037-remote-mcp-servers-over-http.md), [ADR-0039](0039-in-house-mcp-client.md) (replaced by this ADR once accepted)

## Context

ADR-0039 recorded the hand-written MCP clients and left the choice between keeping them and moving to the SDK open. Since then these gaps mattered in use:

- `tools/list` read only the first page, and ran only at startup. A server that was down at startup stayed without tools until a restart.
- Remote servers that need OAuth could not be used.
- Every tool of every server went to the model on every request. A few large servers cost tens of thousands of tokens.

Hermes Agent solves the same problems with a long-lived task per server and three bridge tools. We want the behaviour, but Anvio is one process without background workers at Level 1.

## Decision

1. **Client.** `McpStdioClient` and `McpHttpClient` are thin subclasses of `McpSdkClient`, which wraps the SDK's `Client`. The `McpBridge` surface (`listTools`, `callTool`, `close`, `invalidate`) does not change.
2. **Lenient results.** Requests go through `client.request` with loose schemas. The SDK's own helpers reject a whole page for one malformed tool, and discard the result of a call that has already run when it does not match `outputSchema`.
3. **Connection on demand.** No task per server and no keepalive. A client connects on first use and reconnects on the next use.
   - An error the server answered with keeps the connection. After a timeout, a ping decides.
   - A call is repeated only when the server refused it for an expired session (HTTP 404). After any other lost connection the server may have run it.
   - After three connection failures in a row, calls are refused for 5 s, growing to 60 s.
4. **Live catalog.** `McpCatalogSync` reloads one server on `tools/list_changed` or after a reconnect, and retries servers that could not be listed (30 s, growing to 5 min). A server that fails to reload keeps its tools.
5. **OAuth.** `auth: oauth` uses the SDK's flow (PKCE, dynamic registration, refresh). Only `anvio mcp login <id>` opens a browser; the gateway only uses and refreshes tokens. They are stored encrypted with the other connections, are bound to the server URL, and are never written without an encryption key.
6. **Tool search.** Above `toolSearchThresholdTokens` (10,000, estimated as characters / 4), the model sees `anvio_mcp_search`, `anvio_mcp_describe` and `anvio_mcp_call` instead of the MCP tools. The port that resolves `anvio_mcp_call` is the outermost one, so tool policy, `approvals.requiredFor`, `trust`, `askTools` and first-call approval see the real tool. It can only reach tools in the MCP catalog.

## Consequences

- `packages/integrations` depends on `@modelcontextprotocol/sdk`. SDK upgrades bring protocol revisions; the end-to-end test against an SDK server stays.
- `Content-Length` framing on stdio is no longer accepted, and a server must answer `initialize` with a valid result.
- A change of the visible tools invalidates the model provider's prompt cache once.
- With tool search a task takes one or two extra model turns before the first MCP call.
- Resources, prompts, sampling and elicitation are still not used.

## Alternatives

- **Keep the in-house clients and add the features.** OAuth alone is several hundred lines of security-sensitive code that the SDK maintains.
- **A task per server with keepalive, like Hermes.** Notices a dead server sooner. Not needed while the next call reconnects, and it would run on every Level 1 installation.
- **Always use tool search.** Costs small catalogs extra turns and saves them nothing.
