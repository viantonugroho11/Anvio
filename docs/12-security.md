# Security

## Default: No Authentication

Anvio runs with `auth.enabled: false` by default. Local tools work without login:

- Filesystem
- Local browser
- Local memory
- Local sessions

## Optional Auth Plugin

Enable only when required (MCP OAuth for GitHub, Google, Slack):

```yaml
spec:
  auth:
    enabled: true
    provider: oauth2
```

Providers: `none` (default), `jwt`, `oauth2`

## RBAC (Level 3+)

Role-based access when multi-user PostgreSQL deployment is enabled.

## Audit

Tool execution audit logs stored in `workspace/` (filesystem) or PostgreSQL (Level 3).

## Secrets

Environment variables for API keys. Vault/SSM for Level 4.

## Tool policy layer (since v1.26.0)

`@anvio/core` (`packages/core/src/tool-policy.ts`) provides a layered `ToolPolicy` schema that gates which tools an agent may invoke. Precedence chain: **default → tenant → project → agent**.

```ts
import { mergeToolPolicies, decideToolCall } from '@anvio/core';

const policy = mergeToolPolicies([
  { layer: 'default', policy: { denied: ['fs_delete'], requireApproval: ['exec'] } },
  { layer: 'project', policy: { allowed: ['fs_*', 'web_fetch'] } },
  { layer: 'agent',   policy: { allowed: ['fs_read', 'web_fetch'] } },
]);
// merged.allowed === ['fs_read', 'web_fetch']   (agent narrows project)
// merged.denied  contains  'fs_delete'          (denies union)
// merged.requireApproval contains 'exec'        (approval union)

const verdict = decideToolCall(policy, 'exec');
// { allowed: false, reason: 'notInAllowList' }
```

Merge semantics — enforced by the tests in `packages/core/src/tool-policy.spec.ts`:

- **`allowed`**: intersects across layers; agent cannot broaden beyond project. Glob (`fs_*`) matches by prefix.
- **`denied`**: union — denies never soften.
- **`requireApproval`**: union — an approval gate at any layer applies.
- **`argumentOverrides` / `note`**: last non-empty layer wins.

`decideToolCall(policy, name)` returns `{ allowed: true, requiresApproval }` or `{ allowed: false, reason: 'blocked' | 'notInAllowList' }`. Denies win over the allow-list (a tool in `allowed` but also `denied` is `blocked`).

Enforcement: `createPolicyEnforcingToolPort` (`packages/platform/src/tool-policy-port.ts`) checks the agent `tools` allow-list and `approvals.requiredFor` on every runtime tool call. Channel output tools are exempt, except `anvio_channel__send_file` ([details](10-channels.md#sending-files)). Skill `permissions` are not enforced yet (T-006 in the [roadmap](ROADMAP.md)).

### Approval by effect

```yaml
approvals:
  requiredFor: [destructive, external-write] # also: filesystem, database
```

The default is `[]`: nothing pauses unless the agent asks for it. Effects per built-in are in `packages/core/src/tool-effects.ts`. Shell, code execution, MCP and unknown tools count as every effect. Writing a file is `filesystem`; deleting one is also `destructive`.

- An approval covers one call: same session, tool and arguments, once. After a restart the agent has to ask again.
- Runs with nobody to answer (automations, A2A) stop at the approval. Do not set `requiredFor` on their agents unless that is what you want.
- Tools that a vendor runtime runs itself (Claude Code built-ins, Cursor, Codex) do not pass through this check.

### Approval on the Claude Code runtime

Claude Code asks before it runs its own tools, such as `WebSearch`, `Bash` or `Edit`, and Anvio sends the question to an approver. One approval covers every later call of that tool in the session, with any arguments; for a tool of an MCP server it covers the whole server. `/reset` starts a new session, which asks again. A refusal is not remembered.

> Approving `Bash` once lets the agent run any command until the session ends. Approve it only in a chat where you would accept that.

## Spend budget enforcement (since v1.27.0)

`SpendBudgetLedger` (`@anvio/models`) enforces per-key USD caps at the router boundary:

```ts
const ledger = new SpendBudgetLedger();
ledger.setCap('tenant:acme', 100);   // 100 USD hard cap
const router = new ModelRouter({ storage, providers, spendBudget: ledger });
await router.chat({ messages, budgetKey: 'tenant:acme' });
```

- Router charges the ledger post-call using `estimateModelCostUsd` from the `ModelDescriptor` registry.
- Charges that would exceed the cap throw `AnvioError` code `MODEL_SPEND_BUDGET_EXCEEDED` (HTTP `402`) **without** being recorded — prior spend stays exact.
- Ledger is process-local. Multi-process budget enforcement is deferred to Epic 0 substrate ([ADR-0013 D3](adr/0013-model-gateway-evolution.md)).

## Soul-gated auto-evolution

`SoulDefinition.spec.evolution.allowAutoUpdate` — set `false` on a soul to block the runtime learning loop from writing skill drafts or memory nudges after a session. Enforced at both `onSessionCompleted` and `onToolUseCompleted` boundaries (see `packages/learning/src/index.ts`).

## Two-layer model auth

Model API keys and runtime OAuth are distinct and must not be conflated — see [ADR-0011](adr/0011-model-provider-auth-and-switching.md) D1. Setting `ANTHROPIC_API_KEY` in the same environment as `runtime.provider: claude-code` silently bills API credits instead of the OAuth subscription.
