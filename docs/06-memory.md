# Memory Architecture

## Default: Filesystem (Level 1)

```
workspace/memory/
  sessions/{session-id}.json   # Short-term conversation context
  {user-id}.json               # Long-term facts and preferences
  blocks/{user-id}.json        # What agents see in their system prompt (see 43-learning-loop.md)
```

No Redis, PostgreSQL, or Qdrant required.

## Optional Providers (Progressive Enhancement)

| Provider | Level | Use Case |
|----------|-------|----------|
| filesystem | 1 | Solo developer, portable workspace |
| sqlite | 2 | Small team, single file DB |
| postgresql | 3 | Multi-user production |
| qdrant | 3 | Semantic/knowledge retrieval |
| redis | 3 | High-throughput session cache |

Configure in `workspace/anvio.yaml`:

```yaml
spec:
  memory:
    provider: filesystem
    basePath: memory
```

## Long chats

When a chat fills most of the model's context window, its older part is replaced by a summary ([ADR-0043](adr/0043-token-based-context-compaction.md)). The latest messages stay as they are, and the full chat stays searchable with `session_search`.

```yaml
spec:
  compaction:
    enabled: true
    threshold: 0.5 # share of the context window; at least 0.75 below 512K windows
    thresholdTokens: 150000 # optional: never let a chat grow beyond this
    defaultContextWindow: 128000 # for models Anvio has no data on
    prepareAhead: true # summarize after a reply, so nobody waits for it
```

This applies to the `local` and `claude-code` runtimes. With `prepareAhead: false`, Claude Code compacts on its own, inside a turn. `memory.maxShortTermMessages` still works and limits the number of messages in addition.

## Policies (Phase 2+)

- Memory ranking by recency and relevance
- Retention policies per memory type
