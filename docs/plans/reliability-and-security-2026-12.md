# Reliability and security plan (December 2026)

**Status:** stages 1 to 3 implemented, stage 4 blocked on an owner decision. IDs refer to the [roadmap](../ROADMAP.md), which holds the current status of each gap.

## Goal

Close the open P0 and P1 gaps before adding new surface: first what can leak or run out of control, then what loses or repeats work, then extensibility.

## Stage 1: A2A and secrets (done)

| ID    | Change                                                                                    |
| ----- | ----------------------------------------------------------------------------------------- |
| T-049 | One session per caller, agent and `contextId`                                             |
| T-051 | Cancel stops the run on the `local` runtime                                               |
| R-08  | A2A and channel runs share one queue, concurrency cap and shutdown drain (`RunAdmission`) |
| T-047 | `mcp_manage` may only reference variables in `agentAllowedEnv`                            |

## Stage 2: reliability and approvals (done)

| ID       | Change                                                                                           |
| -------- | ------------------------------------------------------------------------------------------------ |
| T-006    | `approvals.requiredFor` pauses matching tool calls; an approval covers one exact call            |
| T-065    | Inline approvals lost in a restart fail visibly; a non-approver can no longer unlock an MCP tool |
| T-027    | Cron overlap guard; `catchUp` and `maxCatchUp` implemented                                       |
| Issue 64 | The learning loop runs when a session goes quiet, not after every turn                           |
| R-06     | The gbrain client is closed on shutdown                                                          |

### Behaviour changes

- `approvals.requiredFor` now defaults to `[]`. The old default, `[destructive]`, was never enforced; enforcing it would have stopped every existing agent at its first shell command.
- An agent that uses `${VAR}` in `mcp_manage` needs the name in `agentAllowedEnv`.
- The agent answering A2A requests is `spec.defaultAgent` when it is exposed.
- An A2A run that needs approval ends as `failed`, not `completed`.
- In the gateway worker, skill drafts and session summaries appear about 5 minutes after the last turn (`ANVIO_LEARNING_IDLE_MS`).

### Known limits

- Vendor runtimes have no abort path and run their own tools outside the policy port.
- Approvals granted but unused are lost in a restart; the agent asks again.
- A process that is killed, not shut down, loses the learning work still waiting.
- Skill `permissions` are still not enforced.

## Stage 3: backlog cleanup (done)

Audit findings, removal of the unused tool bus and roadmap reconciliation (PR 136).

## Stage 4: plugins (blocked)

Phase 1 of [ADR-0040](../adr/README.md) (T-058): bundle format, plus local and git install with rollback. It starts once the ADR is accepted. Large files (`slash-commands-extras.ts`, `packages/platform/src/index.ts`) are split when a change touches them, not as a task of its own.

## Open decisions

1. Accept or reject ADR-0040.
2. Qdrant: implement or deprecate the stub. Recommendation: deprecate.
3. R-07: whether the agent body or the persona is the system prompt.
