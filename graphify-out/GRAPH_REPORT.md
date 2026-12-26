# Graph Report - Anvio  (2026-12-26)

## Corpus Check
- 993 files · ~791,338 words
- Verdict: corpus is large enough that graph structure adds value.

## Summary
- 9153 nodes · 14339 edges · 674 communities (556 shown, 118 thin omitted)
- Extraction: 99% EXTRACTED · 1% INFERRED · 0% AMBIGUOUS · INFERRED: 152 edges (avg confidence: 0.76)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `d28a3685`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- README.md
- index.ts
- soul-md-parser.ts
- ChannelType
- buffer
- automation-engine.ts
- runtime-provider.port.ts
- index.ts
- package.json
- CHANGELOG.md
- index.ts
- types.ts
- claude-code-runtime.ts
- harness.ts
- api.ts
- package.json
- index.ts
- main.ts
- telegram.ts
- goal.schema.ts
- codex-runtime.ts
- package.json
- create-channels.ts
- dependencies
- package.json
- index.ts
- slack.ts
- GbrainMemoryProvider
- imap-client.ts
- dependencies
- Implementation Units
- Implementation Units
- index.ts
- package.json
- 00-executive-summary.md
- Hermes vNext — Architecture Design Document
- dependencies
- index.ts
- Architecture, errors, observability, tooling
- niche-tools.ts
- Anvio
- kanban.schema.ts
- index.ts
- Detailed findings
- 2. Hermes core toolsets (semua tools)
- workspace.schema.ts
- provider-factory.ts
- index.ts
- package.json
- package.json
- FilesystemAgentInbox
- unified-gateway.ts
- ChatMessage
- index.ts
- index.ts
- package.json
- index.ts
- Changelog
- 12-executive-summary.md
- BlueprintCatalogRegistry
- index.ts
- registerPlatformExtras
- index.ts
- batch.schema.ts
- SingularityRuntimeProvider
- docs-generate.mjs
- browser-session.ts
- scripts
- package.json
- DiscordChannel
- KanbanEngineImpl
- package.json
- runBuiltinTool
- compilerOptions
- package.json
- package.json
- package.json
- package.json
- index.ts
- .read
- KnowledgeBaseStore
- devDependencies
- package.json
- credential.schema.ts
- package.json
- package.json
- package.json
- package.json
- package.json
- openai-compatible.provider.ts
- package.json
- egress.ts
- package.json
- batch-engine.ts
- WhatsAppChannel
- runInProcessSandbox
- mcp-bridge.ts
- gemini.provider.ts
- model-router.ts
- index.ts
- AppService
- Channels — Channel Hub Architecture
- package.json
- BaseChannelAdapter
- package.json
- package.json
- provider-error.ts
- compilerOptions
- package.json
- package.json
- package.json
- dag-executor.ts
- tasks
- 3. Rincian per channel
- Anvio vNext — Architecture Review Report
- overrides
- DefaultAgentRuntime
- RuntimeRoutingAgentRuntime
- HarnessGateway
- hook-engine.ts
- condition-expression.ts
- compilerOptions
- scripts
- 2. Master Engineering Backlog
- package.json
- acp-server.ts
- model-router-pools.spec.ts
- package.json
- package.json
- package.json
- tsconfig.json
- createPlatform
- schema.ts
- McpHttpClient
- Decision
- channel-health.ts
- FilesystemMemoryProvider
- MemoryRecallIndex
- anthropic.provider.ts
- SqliteSessionStore
- scripts
- ChannelSessionBridge
- soul-md-definition.ts
- skill-evolution-summarizer.spec.ts
- SkillEvolutionWriter
- tsconfig.json
- trash.ts
- P1 — High priority (reliability & agent-core maintainability)
- index.ts
- ApprovalGate
- dependencies
- Runtime Providers & Code Execution
- A2A Protocol Integration
- P1 — Fungsionalitas inti & kompatibilitas
- Anvio
- Gap Register — Hermes + slaude → Anvio
- tool-round.ts
- runtime.ts
- SkillTriggerCache
- skill-md.ts
- workflow.schema.ts
- runtime-tool-port.ts
- McpStdioClient
- remote-binding.ts
- TailnetSshTarget
- FilesystemSessionStore
- install.sh
- dependencies
- Automation Engine
- Kanban System & Multi-Agent Board
- Decision
- ADR-0016: Token accounting invariant, and one source for model ids
- ADR-0026: A2A Protocol Integration (Agent-to-Agent)
- 04 — Plugin Installation & Lifecycle
- SessionStore
- MattermostChannel
- harness.schema.ts
- ProviderCircuitBreaker
- Event Hooks
- ADR-0015: The provider catalog describes capability, not just transport
- index.ts
- agent.schema.ts
- output-port.ts
- index.ts
- run-completed.ts
- CursorRuntimeProvider
- RemoteRuntimeStub
- SkillCatalogResolver
- planner-engine.ts
- Skills
- MCP Architecture
- Credential Pools
- Editor Integration (ACP)
- Decision
- Jawaban eksplisit 10 pertanyaan
- Usage Guide
- CliChannel
- ExternalRuntimeStub
- Parser
- FilesystemStorageProvider
- Added
- Memory Providers
- Blueprint Catalog
- Subagent Delegation
- Decision
- Decision
- Decision
- Decision
- 03 — Learning Loop Audit
- item
- Soul System
- Batch Processing
- Workspace Architecture
- Provider Routing & Fallback
- Skills Catalog & Marketplace Architecture
- Anvio gateway tools (42)
- 01 — Soul & Agent Identity
- 14-prioritized-roadmap.md
- Phase P12 — Integration polish & slaude UX
- Post P11 Gap Register — v1.17.0 → Roadmap P12+
- README.md
- Anvio documentation
- FilesystemGoalStore
- IntegrationRegistry
- McpBridge
- RedisShortTermMemory
- Architect Soul — identity + harness policy
- auth.guard.spec.ts
- Auth
- Added
- Goal System
- ADR-0014: Provider error classification — decide retryability at the wrap site
- ADR-0018: The API refuses to be both unauthenticated and reachable
- ADR-0020: A surface for pasting provider keys
- Decision
- ADR-0027: A2A End-to-End Integration Testing
- 04 — Model Integration Audit
- Documentation maintenance report — 2026-10-25
- package.json
- Semaphore
- ScriptedModelProvider
- SkillInstaller
- skill-import.ts
- .init
- CredentialsController
- WhatsAppController
- tsconfig.json
- Architecture
- Architecture
- Integration Architecture
- Skill Execution Engine (v2)
- ADR-0010: Token Optimization Strategy
- ADR-0017: Streaming provider failover, bounded by committed output
- ADR-0019: Credential pools reach the request path
- ADR-0022: One transport-security module for both HTTP surfaces
- 06 — MCP & Tool Execution
- 3. Perubahan minimal per area
- 02 — A2A Client/Server Interoperability (wire-level)
- 00 — Executive Summary: Code Quality & Maintainability Audit
- 08 — Testing & Observability
- Phase K — Priority Pillars (2026)
- runtime-lifecycle.spec.ts
- routing.schema.ts
- ConnectionStore
- createOneOnOneCommand
- mcp-http-client.spec.ts
- tsconfig.json
- tsconfig.json
- tsconfig.json
- GitWorktreeManager
- Workspace
- WorkspaceConfigLoader
- identity.ts
- boot.integration.spec.ts
- Agent Runtime
- Model Router
- Security
- ADR 0008: Channel Hub Architecture
- ADR-0023: Workspace-scoped slash commands, cross-channel
- 02 — Code Readability & Writing Standards
- 03 — Architecture & Maintainability
- 05 — AI Agent-Specific Code Quality
- 06 — Error Handling & Reliability
- 07 — Security, Configuration & Dependencies
- 03 — Refactoring and Rewrites
- Roadmap
- Roadmap
- split-message.ts
- TeamsChannel
- slash-command.port.ts
- automation.schema.ts
- ModelRouter
- tsconfig.json
- devDependencies
- MatrixController
- devDependencies
- tsconfig.json
- tsconfig.json
- tsconfig.json
- Added
- ADR-0013: Model Gateway — evolve `packages/models` instead of greenfield rewrite
- ADR-0024: Complete the slash-command surface — introspection, session control, per-thread overrides
- 02 — Agent Brain & Reasoning Loop
- 03 — Perbandingan dengan Hermes Agent, OpenClaw, Orca
- 05 — ACP (Agent Client Protocol) Compatibility
- 02 — Planning & Future Task Continuation
- 08 — Prioritized Implementation Roadmap
- 04 — Node.js Runtime Best Practices
- 00 — Remediation Summary
- 07 — Change Inventory
- Subsystem inventory
- Getting started
- tsconfig.json
- tsconfig.json
- DelegationProgressTracker
- tsconfig.json
- tsconfig.json
- tsconfig.json
- tsconfig.json
- tsconfig.json
- tsconfig.json
- hook.schema.ts
- tsconfig.json
- tsconfig.json
- tsconfig.json
- tsconfig.json
- tsconfig.json
- tsconfig.json
- tsconfig.json
- tsconfig.json
- SessionSummarizer
- session-summary-job.spec.ts
- tsconfig.json
- tsconfig.json
- tsconfig.json
- package.json
- delegation-depth.ts
- tsconfig.json
- tsconfig.json
- tsconfig.json
- tsconfig.json
- tsconfig.json
- tsconfig.json
- tsconfig.json
- tsconfig.json
- credentials.controller.ts
- Added
- [2.0.0] - 2026-08-23
- [2.2.0] - 2026-09-01
- Observability
- Advanced Agent OS — Overview
- Channel Harness (Phase G)
- MCP setup guide
- ADR 0032: Channel-Agnostic Engagement State and `/1on1` Thread Lock
- 04 — Automatic Skill Creation & Update Lifecycle
- 00-executive-summary.md
- 03 — Soul & Persona Comparison
- 01 — Repository Architecture Map
- 02 — Architecture Changes
- 04 — Regression & Test Results
- Phase L6 — Runtime Learning & LLM Skill Evolution (2026)
- Phase P6 — OpenAI native tools, memory recall, strict harness
- Hermes vNext — Master Implementation Blueprint
- Environment variables
- MCP reference
- artifact-store.port.ts
- SkillRegistry
- tool.port.ts
- knowledge.schema.ts
- PostgresLongTermMemory
- ConnectionBroker
- MemoryNudgeEngine
- slash-commands.ts
- DockerRuntimeProvider
- ComposableSkillRegistry
- homeassistant-tools.ts
- workspace-tools.ts
- AgentsController
- package.json
- scripts
- skills.ts
- Learning Loop (Phase H → L6)
- Unified Gateway (Hermes-style)
- ADR 0007: Local-First File-First Architecture
- ADR 0033: End-to-End Gateway Simulator Without Live Channels
- ADR 0034: Remote Tool Execution on the User's Machine over a Tailnet
- ADR 0035: gbrain Episodic Timeline and Learning-Loop Consolidation
- 01 — Arsitektur Aktual (Codebase-first)
- 07 — Multi-Agent & Orchestration
- 08 — Runtime Reliability & Security
- 12 — Validation Results & Scorecard
- 01 — A2A Protocol Compliance
- 01 — Analisis Arsitektur Slaude
- 11 — Verification Results
- 05 — Remaining Issues, Blockers and Accepted Risks
- Phase P3 — Tools, slaude import & scheduled learning (2026)
- Phase P4 — Native tool_use & expanded gateway (2026)
- Phase P5 — Multi-channel approval loop (2026)
- Phase P7 — Gemini native tools + MCP agent runtime
- Phase P9 — Token usage, MCP reconnect, SMTP, Teams cards
- Phase P11b — Hermes tool parity expansion
- 5-Minute Quick Start
- CLI Reference
- Project Management Artifacts
- runtime-stream-failure.spec.ts
- LocalAgentInbox
- MatrixChannel
- fs-paths.ts
- AgentInbox
- code-execution.port.ts
- exec-target.port.ts
- WorktreeManager
- approver-matcher.ts
- FilesystemShortTermMemory
- devDependencies
- remote-keys.ts
- a2a.integration.spec.ts
- MetricsController
- ToolsController
- [1.25.1] - 2026-08-12
- [1.26.0] - 2026-08-12
- Added
- [2.11.0] - 2026-10-26
- Workflow Engine (Phase I)
- Workspace Artifacts — MD-first (Phase J)
- Observability — Langfuse + OpenTelemetry
- Workflow → Skill pattern
- 07 — Backlog Terpadu (Phase 1 + Phase 2)
- 00 — Rekonsiliasi Temuan Phase 1 & Phase 2
- 06 — Plugin Security & Isolation
- 07 — Skills & Knowledge Comparison
- 06 — Final Quality Review
- Phase P1 — Channel Harness & Contextual Connections (2026)
- Phase P11a — Tool breadth, OTel wiring, planner CLI
- Phase P11c — Hermes depth tools
- Phase P11d — Platform integrations & Hermes niche tools
- Detached document manifest
- Hermes + slaude Parity Audit
- Epic 1 — Runtime Engine
- Epic 2 — Prompt Engine
- Epic 3 — Memory Engine
- Epic 4 — Knowledge Engine
- Epic 5 — Tool Engine
- Epic 6 — MCP Gateway
- Epic 7 — Planner Engine
- Epic 8 — Evaluation Framework
- Implementation Plan — Five Phases
- CLI reference
- smtp-client.ts
- sandbox-env.ts
- connection.schema.ts
- FilesystemLongTermMemory
- scripts
- main.ts
- OverviewController
- .receive
- verify-cohere.ts
- [1.27.0] - 2026-08-12
- [2.1.0] - 2026-08-31
- [2.1.1] - 2026-08-31
- [2.8.0] - 2026-10-03
- Memory Architecture
- API Reference
- Troubleshooting
- 21-development-guide.md
- Remote Runtimes (Phase I / P13)
- Voice Mode (Phase I → v1.20)
- ADR 0001: Technology Stack
- ADR-0012: zod 3 → 4 migration — deferred
- ADR-0036: Agent-managed skills and MCP servers
- ADR-0038: Position Anvio as an extensible multi-agent platform; keep local-by-default deployment
- ADR-0039: In-house MCP client conforming to the MCP transports
- 00 — Rekonsiliasi Audit Phase 1
- 06 — Cross-Cutting Architecture Assessment
- 09 — Validation & Test Plan
- 02 — Agent Core Comparison
- 04 — Session & Context Comparison
- 05 — Slack & Channel Comparison
- 06 — Tool & Approval Comparison
- Phase P13 — Remote runtimes, voice streaming, email depth
- Vision
- @typescript-eslint/eslint-plugin
- Epic 9 — Dashboard
- WebhookChannelStore
- vitepress-plugin-mermaid
- model-ids.ts
- @anvio/memory
- 05 — Regression Fixes
- sliding-window.spec.ts
- config-model-ids.spec.ts
- capture-goldens.ts
- README.md
- [1.11.0] - 2026-06-19
- [1.14.0] - 2026-06-19
- [1.18.0] - 2026-06-20
- [1.19.0] - 2026-06-20
- [1.7.0] - 2026-06-19
- [1.9.0] - 2026-06-19
- [2.10.0] - 2026-10-23
- [2.1.2] - 2026-08-31
- @anvio/core
- [2.3.0] - 2026-09-01
- [2.5.0] - 2026-09-09
- [2.6.3] - 2026-09-14
- learned-text-scan.ts
- [2.9.0] - 2026-10-04
- Personas
- Tool Runtime
- Runbooks
- agent-placeholder-policy.ts
- ADR-0042: Official SDK client behind `McpBridge`, live tool catalog and tool search
- A2ATool
- anvio-error.ts
- skill-md-text.ts
- 10 — Executive Summary (Phase 2)
- 08 — Planning & Learning Comparison
- mcp-preset.ts
- patchFile
- [2.14.0] - 2026-12-21
- [2.17.0] - 2026-12-24
- [2.18.0] - 2026-12-24
- official-mcp-server.mjs
- runtime-provider.integration.spec.ts
- Architect Persona
- [2.3.0] - 2026-09-01
- MCP Architecture
- [1.17.0] - 2026-06-19
- [1.20.0] - 2026-06-20
- [1.21.0] - 2026-07-02
- ADR 0004: Qdrant for Semantic Memory
- [1.23.0] - 2026-07-04
- [1.24.0] - 2026-07-04
- ADR 0006: MCP Architecture
- ADR-0037: Remote MCP servers over HTTP
- [1.8.0] - 2026-06-19
- 09-plugin-and-protocol-comparison.md
- [1.10.0] - 2026-06-19
- [2.6.2] - 2026-09-14
- 16-database-schema.md
- Expanded Channels (Phase I)
- skill-ledger.integration.spec.ts
- curated-memory.integration.spec.ts
- esbuild
- @eslint/js
- mermaid
- migrate.ts
- anvio.integration.spec.ts
- session-serialization.integration.spec.ts
- simulation.integration.spec.ts
- AGENTS.md
- @types/node
- vitepress-plugin-mermaid
- @anvio/automation
- @anvio/blueprints
- @anvio/channels
- @anvio/credentials
- @anvio/events
- @anvio/execution
- @anvio/harness
- @anvio/integrations
- @anvio/kanban
- @anvio/knowledge
- @anvio/models
- @anvio/platform
- @anvio/runtimes
- @anvio/skills
- @anvio/soul-gate
- @anvio/storage
- @anvio/workflows
- @anvio/workspace
- next.config.ts
- next-env.d.ts
- postcss.config.mjs
- Workflows
- copilot-instructions.md
- mcp-stdio.integration.spec.ts
- @anvio/a2a
- @anvio/auth
- @anvio/automation
- @anvio/channels
- @anvio/core
- @anvio/credentials
- @anvio/goals
- @anvio/harness
- @anvio/hooks
- @anvio/integrations
- @anvio/kanban
- @anvio/knowledge
- @anvio/learning
- @anvio/models
- @anvio/observability
- @anvio/runtimes
- @anvio/skills
- @anvio/soul-gate
- @anvio/storage
- @anvio/tools
- @anvio/workflows
- ws
- yaml
- import-hermes-skills.sh
- @a2a-js/sdk
- @anvio/a2a
- @anvio/acp
- @anvio/agents
- @anvio/auth
- @anvio/automation
- @anvio/batch
- @anvio/blueprints
- @anvio/channels
- @anvio/core
- @anvio/credentials
- @anvio/events
- @anvio/execution
- @anvio/goals
- @anvio/integrations
- @anvio/kanban
- @anvio/knowledge
- @anvio/learning
- @anvio/memory
- @anvio/models
- @anvio/platform
- @anvio/runtimes
- @anvio/souls
- @anvio/storage
- @anvio/tools
- @anvio/voice
- @anvio/workflows
- @anvio/workspace
- vitest
- yaml
- architect.md
- README.md

## God Nodes (most connected - your core abstractions)
1. `runBuiltinTool()` - 81 edges
2. `Changelog` - 72 edges
3. `buffer` - 50 edges
4. `createPlatform()` - 47 edges
5. `main()` - 46 edges
6. `resolveWorkspacePath()` - 41 edges
7. `BaseChannelAdapter` - 35 edges
8. `Detailed findings` - 35 edges
9. `HarnessGateway` - 31 edges
10. `TelegramChannel` - 30 edges

## Surprising Connections (you probably didn't know these)
- `readAllStdin()` --indirect_call--> `chunk()`  [INFERRED]
  apps/cli/src/cli-context.ts → packages/channels/src/base-channel-adapter.spec.ts
- `cmdBatch()` --indirect_call--> `options()`  [INFERRED]
  apps/cli/src/commands/planning.ts → packages/channels/src/send-attachment.spec.ts
- `runLearning()` --indirect_call--> `soul()`  [INFERRED]
  apps/cli/src/commands/skills.ts → packages/learning/src/consolidate-episodic.spec.ts
- `MetricsPage()` --indirect_call--> `text()`  [INFERRED]
  apps/web/src/app/(dashboard)/metrics/page.tsx → packages/integrations/src/mcp-client.spec.ts
- `mapWithConcurrency()` --indirect_call--> `item()`  [INFERRED]
  packages/agents/src/orchestrator.ts → docs/.vitepress/config.mts

## Import Cycles
- 2-file cycle: `packages/platform/src/index.ts -> packages/platform/src/simulation.ts -> packages/platform/src/index.ts`
- 2-file cycle: `packages/platform/src/index.ts -> packages/platform/src/unified-gateway.ts -> packages/platform/src/index.ts`

## Communities (674 total, 118 thin omitted)

### Community 0 - "README.md"
Cohesion: 0.12
Nodes (3): Deployment, Operating notes, Contributing

### Community 1 - "index.ts"
Cohesion: 0.05
Nodes (29): AGENT, AGENT, A2AClient, A2AClientOptions, createA2AFetch(), A2ATool, A2AToolConfig, A2AToolResult (+21 more)

### Community 2 - "soul-md-parser.ts"
Cohesion: 0.06
Nodes (32): ModelProvider, SoulStore, hashSoulSource(), readCachedPolicy(), writeCachedPolicy(), bulletValues(), fieldValue(), loadSoulPolicy() (+24 more)

### Community 3 - "ChannelType"
Cohesion: 0.03
Nodes (43): ChannelAdapter, ChannelHubPort, ChannelStartFailure, InboundFile, InboundMessage, InboundMessageHandler, MessageAction, OutboundAttachment (+35 more)

### Community 4 - "buffer"
Cohesion: 0.08
Nodes (38): ADR-0030, buffer, botFrameworkJwks, enqueueRun(), handleGatewayHttp(), HttpError, json(), parseJson() (+30 more)

### Community 5 - "automation-engine.ts"
Cohesion: 0.06
Nodes (28): ActionExecutionContext, ActionExecutionResult, ActionExecutor, ActionExecutorDeps, sleep(), AutomationEngine, AutomationEngineOptions, AutomationEventBus (+20 more)

### Community 6 - "runtime-provider.port.ts"
Cohesion: 0.05
Nodes (49): AgentMdFrontmatter, AgentResult, AgentRuntime, AgentRuntimeContext, AgentStopReason, AgentStreamEvent, ApprovalDecision, Session (+41 more)

### Community 7 - "index.ts"
Cohesion: 0.07
Nodes (23): createRealtimeSttSession(), OpenAiRealtimeSttOptions, OpenAiRealtimeSttSession, RealtimeSttSession, RealtimeTranscriptEvent, streamRealtimeTranscribe(), extensionForMime(), OpenAiSpeechAdapter (+15 more)

### Community 8 - "package.json"
Cohesion: 0.05
Nodes (40): bcryptjs, drizzle-kit, drizzle-orm, dependencies, @anvio/core, bcryptjs, drizzle-orm, postgres (+32 more)

### Community 9 - "CHANGELOG.md"
Cohesion: 0.08
Nodes (14): ADR 0002: NestJS for Apps, Decision, Rationale, ADR 0006: MCP Architecture, Decision, Rationale, Reconciliation note (2026-10-25), ADR-0037: Remote MCP servers over HTTP (+6 more)

### Community 10 - "index.ts"
Cohesion: 0.06
Nodes (24): RFC-7231, EmailChannelOptions, FeishuChannel, FeishuChannelOptions, FetchRetryOptions, fetchWithRetry(), retryAfterMs(), sleep() (+16 more)

### Community 11 - "types.ts"
Cohesion: 0.06
Nodes (34): createEvent(), deserializeEvent(), serializeEvent(), EventBus, EventBusOptions, EventHandler, createEventBus(), LocalEventBus (+26 more)

### Community 12 - "claude-code-runtime.ts"
Cohesion: 0.08
Nodes (25): ResolveClaudeCodeOAuthOptions, resolveClaudeCodeOAuthToken(), buildClaudeCodeAppend(), ClaudeCodeRuntimeOptions, ClaudeCodeRuntimeProvider, escapeSdkSlashPrompt(), extractAssistantText(), extractStreamDelta() (+17 more)

### Community 13 - "harness.ts"
Cohesion: 0.06
Nodes (47): A2ATask, boot(), KEYS, rpc(), send(), turn(), boot(), harnesses (+39 more)

### Community 14 - "api.ts"
Cohesion: 0.06
Nodes (45): MetricLine, MetricsPage(), parsePrometheus(), SessionsPage(), statusVariant(), ConfigActionResult, failure(), saveConfig() (+37 more)

### Community 15 - "package.json"
Cohesion: 0.06
Nodes (34): @opentelemetry/api, @opentelemetry/auto-instrumentations-node, @opentelemetry/exporter-trace-otlp-http, @opentelemetry/resources, @opentelemetry/sdk-node, @opentelemetry/semantic-conventions, dependencies, @opentelemetry/api (+26 more)

### Community 16 - "index.ts"
Cohesion: 0.10
Nodes (19): webSearch(), imageGenerate(), textToSpeech(), ToolCompletedHandler, ToolGateway, ToolGatewayCallContext, ctx, gateway() (+11 more)

### Community 17 - "main.ts"
Cohesion: 0.18
Nodes (30): getPlatform(), readAllStdin(), cmdAutomation(), cmdCron(), cmdAcp(), cmdChannels(), cmdCredentials(), cmdExecution() (+22 more)

### Community 18 - "telegram.ts"
Cohesion: 0.07
Nodes (21): actionKeyboard(), Call, buildTelegramCommandList(), DEFAULT_SLASH_COMMANDS, Call, Update, escapeLeadingSlash(), escapeLegacyMarkdown() (+13 more)

### Community 19 - "goal.schema.ts"
Cohesion: 0.07
Nodes (19): CreateGoalInput, GoalEngine, GoalStore, UpdateGoalProgressInput, goalAssigneeSchema, GoalDefinition, goalDefinitionSchema, goalIndexSchema (+11 more)

### Community 20 - "codex-runtime.ts"
Cohesion: 0.14
Nodes (14): buildAntigravityAgentEnv(), isAntigravityRuntimeConfigured(), parseAntigravityConnectionPayload(), ResolveAntigravityAuthOptions, resolveAntigravityOAuthToken(), AntigravityRuntimeOptions, AntigravityRuntimeProvider, CodexRuntimeOptions (+6 more)

### Community 21 - "package.json"
Cohesion: 0.07
Nodes (29): dependencies, @anvio/core, @anvio/voice, yaml, devDependencies, typescript, vitest, exports (+21 more)

### Community 22 - "create-channels.ts"
Cohesion: 0.05
Nodes (29): ChannelHubBundle, ChannelHub, APPROVAL_OUTCOME_MESSAGE, setup(), CHANNELS_WITH_NATIVE_APPROVAL_FEEDBACK, createApprovalHandler(), createChannelHub(), CreateChannelHubOptions (+21 more)

### Community 23 - "dependencies"
Cohesion: 0.04
Nodes (45): dependencies, clsx, lucide-react, next, react, react-dom, recharts, swr (+37 more)

### Community 24 - "package.json"
Cohesion: 0.07
Nodes (30): @anthropic-ai/sdk, dependencies, @anthropic-ai/sdk, @anvio/core, @anvio/observability, @anvio/storage, yaml, devDependencies (+22 more)

### Community 25 - "index.ts"
Cohesion: 0.06
Nodes (44): ADR-0011, ADR-0028, ADR-0029, channel(), definition(), findRepoRoot(), findWorkspacePath(), createPlatform() (+36 more)

### Community 26 - "slack.ts"
Cohesion: 0.07
Nodes (17): RecentIds, ReconnectScheduler, detectSlackMentions(), parseSlackTarget(), SlackChannel, SlackChannelOptions, SlackMessageEvent, SlackSocketEnvelope (+9 more)

### Community 27 - "GbrainMemoryProvider"
Cohesion: 0.08
Nodes (4): MemoryEntry, MemoryProvider, SoulContext, HonchoMemoryProvider

### Community 28 - "imap-client.ts"
Cohesion: 0.08
Nodes (21): AcpServer, createAcpServer(), readJson(), AcpErrorResponse, AcpHealthResponse, AcpPromptRequest, AcpPromptResponse, AcpRunHandler (+13 more)

### Community 29 - "dependencies"
Cohesion: 0.04
Nodes (44): dependencies, @anvio/channels, @anvio/core, @anvio/events, @anvio/observability, @anvio/platform, @nestjs/common, @nestjs/core (+36 more)

### Community 30 - "Implementation Units"
Cohesion: 0.10
Nodes (29): BundleItem, check(), insideBundle(), itemName(), listFiles(), PluginBundle, readMarkdownItems(), readPluginBundle() (+21 more)

### Community 31 - "Implementation Units"
Cohesion: 0.08
Nodes (20): EventBusLike, A2ABootstrapOptions, ActiveTask, bootstrapA2A(), terminalStatus(), finalizeAgentRun(), publishAgentRunCompleted(), CHAT_CHANNELS (+12 more)

### Community 32 - "index.ts"
Cohesion: 0.16
Nodes (19): AntigravitySetupTokenOptions, isAuthSuccess(), runAntigravitySetupToken(), CodexSetupTokenOptions, defaultCodexAuthPath(), parseCodexConnectionPayload(), runCodexSetupToken(), CursorSetupTokenOptions (+11 more)

### Community 33 - "package.json"
Cohesion: 0.07
Nodes (28): nats, dependencies, @anvio/core, nats, uuid, devDependencies, @types/uuid, typescript (+20 more)

### Community 34 - "00-executive-summary.md"
Cohesion: 0.29
Nodes (7): 00 — Executive Summary: Post-Refactoring Verification, Conditions that remain, Headline results, Report index, The most serious defects found (all fixed), Verdict, What was done

### Community 35 - "Hermes vNext — Architecture Design Document"
Cohesion: 0.05
Nodes (41): 10. Indexing Pipeline, 11. Tool & MCP Architecture, 12. Model Provider Layer, 13. Model Routing Strategy, 14. Workflow / Planner Engine, 15. Reflection & Evaluation Pipeline, 16. Security Model, 17. Multi-tenant Design (+33 more)

### Community 36 - "dependencies"
Cohesion: 0.05
Nodes (40): dependencies, @anvio/core, @anvio/events, @anvio/memory, @anvio/models, @anvio/personas, @anvio/skills, @anvio/souls (+32 more)

### Community 37 - "index.ts"
Cohesion: 0.11
Nodes (30): CostEstimateInput, costInputFromUsage(), DESCRIPTORS, estimateModelCostUsd(), getModelDescriptor(), INDEX, listModelDescriptors(), ModelCost (+22 more)

### Community 38 - "Architecture, errors, observability, tooling"
Cohesion: 0.05
Nodes (39): 01 — Implementation Log, Agent core, Architecture, errors, observability, tooling, CQ-001 — JWT secret fallback `'dev-secret'` · **FIXED**, CQ-002 — Network tools without egress policy · **PARTIALLY FIXED**, CQ-003 — Process sandbox leaks secrets / no network isolation · **PARTIALLY FIXED**, CQ-004 / CQ-025 — Approval pause dropped tool results; duplicated loops · **FIXED**, CQ-005 — Silent iteration cap · **FIXED** (+31 more)

### Community 39 - "niche-tools.ts"
Cohesion: 0.09
Nodes (36): clarifyTool(), sessionSearchTool(), TodoItem, todoStore, todoTool(), atroposDirectCall(), computerUse(), discordAdmin() (+28 more)

### Community 40 - "Anvio"
Cohesion: 0.05
Nodes (39): A2A Integration, Agent Management, Agent runtime and orchestration, Anvio, Architecture, At a glance, Channels, Channels (+31 more)

### Community 41 - "kanban.schema.ts"
Cohesion: 0.09
Nodes (23): CreateKanbanTaskInput, KanbanEngine, KanbanStore, AgentWorkStatus, agentWorkStatusSchema, AssigneeState, assigneeStateSchema, assigneeTypeSchema (+15 more)

### Community 42 - "index.ts"
Cohesion: 0.10
Nodes (23): loadHarnessConfig(), loadHarnessProfiles(), resolveChannelProfile(), LoginHostOptions, LoginHostSession, startLoginHost(), EngagementState, EngagementStore (+15 more)

### Community 43 - "Detailed findings"
Cohesion: 0.05
Nodes (37): 09 — Findings Register, CQ-001 — JWT secret falls back to `'dev-secret'` (CRITICAL, HIGH confidence), CQ-002 — Network tools on by default with no egress policy (HIGH, HIGH), CQ-003 — Process sandbox leaks secrets and does not isolate network (HIGH, HIGH), CQ-004 — Pre-approval tool results discarded (HIGH, HIGH), CQ-005 — Iteration cap exhaustion is silent (HIGH, HIGH), CQ-006 — No cancellation or timeout propagation (HIGH, HIGH), CQ-007 — Serial event dispatch and no per-session serialization (HIGH, MEDIUM) (+29 more)

### Community 44 - "2. Hermes core toolsets (semua tools)"
Cohesion: 0.57
Nodes (7): haCallService(), haConfig(), haFail(), haFetch(), haGetState(), haListEntities(), haListServices()

### Community 45 - "workspace.schema.ts"
Cohesion: 0.05
Nodes (38): A2AApiKey, a2aApiKeySchema, A2AAuthConfig, a2aAuthConfigSchema, A2AConfig, a2aConfigSchema, A2ARemoteConfig, a2aRemoteSchema (+30 more)

### Community 46 - "provider-factory.ts"
Cohesion: 0.12
Nodes (18): createMemoryProviderFromConfig(), createMemoryStore(), createMemoryProvider(), createStubProvider(), fallbackSummary(), FilesystemMemoryOptions, SummarizerFn, createGbrainProvider() (+10 more)

### Community 47 - "index.ts"
Cohesion: 0.11
Nodes (30): A2ADelegateFn, a2aDelegateTool(), SessionSearchFn, BuiltinToolContext, ADR-0034, memoryRecall(), MemoryRecallFn, McpDelegateFn (+22 more)

### Community 48 - "package.json"
Cohesion: 0.06
Nodes (32): @anthropic-ai/claude-agent-sdk, @openai/codex, dependencies, @anthropic-ai/claude-agent-sdk, @anvio/core, @anvio/harness, @modelcontextprotocol/sdk, @openai/codex (+24 more)

### Community 49 - "package.json"
Cohesion: 0.08
Nodes (26): jsonwebtoken, dependencies, @anvio/core, jsonwebtoken, devDependencies, @types/jsonwebtoken, typescript, vitest (+18 more)

### Community 50 - "FilesystemAgentInbox"
Cohesion: 0.08
Nodes (6): FilesystemAgentInbox, ConfigLoader, StorageObject, StorageProvider, PersonaService, appendJsonl()

### Community 51 - "unified-gateway.ts"
Cohesion: 0.11
Nodes (17): WebChatChannel, WebChatClient, ApiBinding, assertSafeBinding(), BindingEnv, InsecureBindingError, isLoopbackHost(), LOOPBACK_HOSTS (+9 more)

### Community 52 - "ChatMessage"
Cohesion: 0.15
Nodes (10): buildCodexAgentEnv(), isCodexRuntimeConfigured(), parseCodexAuthJson(), prepareCodexAuthHome(), resolveCodexAuthJson(), ResolveCodexAuthOptions, CodexCommand, require (+2 more)

### Community 53 - "index.ts"
Cohesion: 0.15
Nodes (13): RuntimeFactory, AGENT_RUNTIME_PROVIDER_IDS, AgentRuntimeProviderId, buildAgentRuntimeChain(), dedupeRuntimeChain(), firstConfiguredRuntimeId(), isRuntimeFailoverRetryable(), isRuntimeFailoverRetryableMessage() (+5 more)

### Community 54 - "index.ts"
Cohesion: 0.12
Nodes (21): evaluateConditionExpression(), parseCondition(), validateCondition(), activeSkillStack, assertValidConditions(), buildTrace(), evaluateCondition(), executeSkill() (+13 more)

### Community 55 - "package.json"
Cohesion: 0.06
Nodes (34): dependencies, @anvio/core, @anvio/storage, better-sqlite3, uuid, yaml, devDependencies, @types/better-sqlite3 (+26 more)

### Community 56 - "index.ts"
Cohesion: 0.20
Nodes (15): gatewayPidPath(), resolveWorkspacePath(), cmdGateway(), cmdMcp(), cmdTrash(), cmdWorkspace(), loggedIfSkill(), cmdBatch() (+7 more)

### Community 57 - "Changelog"
Cohesion: 0.05
Nodes (40): [1.21.1] - 2026-07-02, [1.24.1] - 2026-07-04, [1.25.0] - 2026-08-03, [1.5.0] - 2026-06-19, [2.0.2] - 2026-08-31, [2.13.1] - 2026-11-30, [2.15.1] - 2026-12-23, [2.16.0] - 2026-12-24 (+32 more)

### Community 58 - "12-executive-summary.md"
Cohesion: 0.07
Nodes (23): 02 — A2A Client/Server Interoperability (wire-level), 1. Metode, 2. Hasil, 3. Jawaban interoperabilitas, 4. Rencana test interop lanjutan (memerlukan persetujuan instalasi), 07 — Plugin & Extension Error Handling, Apakah satu ekstensi yang gagal dapat menjatuhkan runtime?, Rekomendasi (+15 more)

### Community 59 - "BlueprintCatalogRegistry"
Cohesion: 0.11
Nodes (12): BlueprintExecutionDeps, BlueprintExecutor, BlueprintRunOptions, BlueprintRunResult, BlueprintStepResult, callTool(), BlueprintCatalogRegistry, CatalogPaths (+4 more)

### Community 60 - "index.ts"
Cohesion: 0.09
Nodes (21): createMcpToolPort(), mapMcpStatus(), McpToolPort, McpToolPortOptions, pendingApprovalResult(), replaceOwn(), ROOT_COMBINATORS, ctx (+13 more)

### Community 61 - "registerPlatformExtras"
Cohesion: 0.11
Nodes (22): PendingMutation, PendingMutationAction, PendingMutationStore, PendingMutationStoreOptions, ADR-0025, errMsg(), extractFencedBody(), ExtrasOptions (+14 more)

### Community 62 - "index.ts"
Cohesion: 0.11
Nodes (21): DelegationEventPublisher, DelegationProgressSnapshot, DelegationProgressTracker, backoffMs(), createOrchestrationPlan(), isRetryableRunError(), mapWithConcurrency(), sleep() (+13 more)

### Community 63 - "batch.schema.ts"
Cohesion: 0.09
Nodes (20): BatchEngine, BatchRunOptions, BatchRunResult, BlueprintRunner, batchInputSchema, BatchItemRecord, batchItemRecordSchema, BatchItemStatus (+12 more)

### Community 64 - "SingularityRuntimeProvider"
Cohesion: 0.07
Nodes (13): DockerRuntimeOptions, DockerRuntimeProvider, execCommand(), ExecCommandResult, LocalRuntimeProvider, RemoteExecResult, RemoteRuntimeStubOptions, createRuntimeFactory() (+5 more)

### Community 65 - "docs-generate.mjs"
Cohesion: 0.20
Nodes (17): categorize(), CATEGORY_RULES, check, countChannels(), countProviders(), countSpecs(), defaults, esc() (+9 more)

### Community 66 - "browser-session.ts"
Cohesion: 0.13
Nodes (30): Browser, browserBack(), browserCdp(), browserClick(), browserConsole(), browserDialog(), browserGetImages(), browserNavigate() (+22 more)

### Community 67 - "scripts"
Cohesion: 0.06
Nodes (30): dependencies, @anvio/channels, @anvio/core, @anvio/events, @anvio/observability, @anvio/platform, devDependencies, tsx (+22 more)

### Community 68 - "package.json"
Cohesion: 0.07
Nodes (30): dependencies, @anvio/blueprints, @anvio/core, @anvio/events, @anvio/storage, yaml, devDependencies, typescript (+22 more)

### Community 69 - "DiscordChannel"
Cohesion: 0.12
Nodes (8): DiscordChannel, DiscordChannelOptions, DiscordGatewayPayload, DiscordInteraction, DiscordMessage, guessAudioMime(), isAudioAttachment(), threadKey()

### Community 70 - "KanbanEngineImpl"
Cohesion: 0.13
Nodes (9): assertWipLimit(), ensureDefaultBoard(), createKanbanEngine(), KanbanEngineDeps, KanbanEngineImpl, AgentCapability, defaultAgentCapabilities(), defaultWorkerLanes() (+1 more)

### Community 71 - "package.json"
Cohesion: 0.07
Nodes (29): dependencies, @anvio/core, @anvio/storage, devDependencies, @types/better-sqlite3, typescript, vitest, exports (+21 more)

### Community 72 - "runBuiltinTool"
Cohesion: 0.13
Nodes (26): appendFile(), editFile(), executeCodeWithExecutor(), fileDelete(), fileRead(), fileWrite(), listDir(), pathExists() (+18 more)

### Community 73 - "compilerOptions"
Cohesion: 0.07
Nodes (29): compilerOptions, allowJs, esModuleInterop, incremental, isolatedModules, jsx, lib, module (+21 more)

### Community 74 - "package.json"
Cohesion: 0.07
Nodes (28): express, dependencies, @a2a-js/sdk, @anvio/core, express, devDependencies, @types/express, typescript (+20 more)

### Community 75 - "package.json"
Cohesion: 0.07
Nodes (28): dependencies, @anvio/core, @anvio/events, @anvio/voice, uuid, devDependencies, typescript, vitest (+20 more)

### Community 76 - "package.json"
Cohesion: 0.06
Nodes (32): dependencies, @anvio/core, @anvio/storage, @modelcontextprotocol/sdk, yaml, zod, devDependencies, @anvio/workspace (+24 more)

### Community 77 - "package.json"
Cohesion: 0.07
Nodes (28): dependencies, @anvio/core, @anvio/events, @anvio/storage, yaml, devDependencies, typescript, vitest (+20 more)

### Community 78 - "index.ts"
Cohesion: 0.12
Nodes (28): appendMutationAudit(), MutationAction, MutationAuditRecord, MutationFile, readMutationAudit(), shortHash(), ADR-0025, ADR-0041 (+20 more)

### Community 79 - ".read"
Cohesion: 0.14
Nodes (3): FilesystemProgressStore, FilesystemEngagementStore, FilesystemTaskStore

### Community 80 - "KnowledgeBaseStore"
Cohesion: 0.14
Nodes (8): cmdKb(), IngestResult, KnowledgeIngestEngine, KnowledgeBaseStore, WorkspaceManifest, WorkspaceManifestImporter, WorkspaceManifestImportResult, workspaceManifestSchema

### Community 81 - "devDependencies"
Cohesion: 0.11
Nodes (19): eslint, devDependencies, eslint, prettier, turbo, typescript, typescript-eslint, @typescript-eslint/eslint-plugin (+11 more)

### Community 82 - "package.json"
Cohesion: 0.08
Nodes (26): dependencies, @anvio/core, @anvio/storage, yaml, devDependencies, typescript, vitest, exports (+18 more)

### Community 83 - "credential.schema.ts"
Cohesion: 0.08
Nodes (13): AcquiredCredential, CredentialPoolManager, CredentialStore, CredentialEntry, credentialEntrySchema, CredentialPool, credentialPoolSchema, credentialPoolsIndexSchema (+5 more)

### Community 84 - "package.json"
Cohesion: 0.08
Nodes (26): dependencies, @anvio/core, @anvio/storage, yaml, devDependencies, typescript, vitest, exports (+18 more)

### Community 85 - "package.json"
Cohesion: 0.08
Nodes (26): dependencies, @anvio/core, @anvio/storage, yaml, devDependencies, typescript, vitest, exports (+18 more)

### Community 86 - "package.json"
Cohesion: 0.08
Nodes (26): dependencies, @anvio/core, @anvio/soul-gate, yaml, devDependencies, typescript, vitest, exports (+18 more)

### Community 87 - "package.json"
Cohesion: 0.08
Nodes (26): dependencies, @anvio/core, @anvio/events, yaml, devDependencies, typescript, vitest, exports (+18 more)

### Community 88 - "package.json"
Cohesion: 0.08
Nodes (26): dependencies, @anvio/core, yaml, zod, devDependencies, typescript, vitest, exports (+18 more)

### Community 89 - "openai-compatible.provider.ts"
Cohesion: 0.11
Nodes (14): extractToolCalls(), formatStreamFrameError(), OpenAIChatCompletionResponse, OpenAICompatibleProvider, OpenAICompatibleProviderOptions, OpenAIStreamFrame, OpenAIToolCall, OpenAIToolCallDelta (+6 more)

### Community 90 - "package.json"
Cohesion: 0.08
Nodes (26): dependencies, @anvio/core, @anvio/storage, yaml, devDependencies, typescript, vitest, exports (+18 more)

### Community 91 - "egress.ts"
Cohesion: 0.19
Nodes (20): browserAction(), BrowserActionInput, tryLoadPlaywright(), assertEgressAllowed(), DEFAULT_EGRESS_POLICY, EgressDeniedError, EgressPolicy, guardedFetch() (+12 more)

### Community 92 - "package.json"
Cohesion: 0.08
Nodes (26): dependencies, @anvio/core, ws, devDependencies, @types/ws, typescript, vitest, exports (+18 more)

### Community 93 - "batch-engine.ts"
Cohesion: 0.17
Nodes (11): BatchEngineDeps, BatchEngineImpl, createBatchEngine(), sleep(), computeProgress(), backoffDelay(), buildItemsFromLines(), isRetryableError() (+3 more)

### Community 94 - "WhatsAppChannel"
Cohesion: 0.12
Nodes (9): Sent, parseWhatsAppTarget(), threadKey(), WhatsAppChannel, WhatsAppChannelOptions, WhatsAppInboundMessage, whatsAppMedia(), WhatsAppTarget (+1 more)

### Community 95 - "runInProcessSandbox"
Cohesion: 0.14
Nodes (12): ExecutionAuditLog, CodeExecutorDeps, createCodeExecutor(), DefaultCodeExecutor, buildCommand(), CappedOutput, killTree(), ProcessSandboxOptions (+4 more)

### Community 96 - "mcp-bridge.ts"
Cohesion: 0.39
Nodes (6): defaultWorkspacePath(), ensureDefaultWorkspace(), registerShutdownOnExit(), env, writeStarterAgent(), cmdInit()

### Community 97 - "gemini.provider.ts"
Cohesion: 0.14
Nodes (14): recordStreamMetrics(), withCallMetrics(), extractGeminiText(), extractGeminiToolCalls(), GEMINI_SCHEMA_KEYS, GeminiContent, GeminiPart, toGeminiContents() (+6 more)

### Community 98 - "model-router.ts"
Cohesion: 0.11
Nodes (13): bigUsage, stubStorage, createModelRouter(), ModelRouterDeps, PrimedStream, RoutedChatRequest, RoutedChatResponse, SpendBudgetLedger (+5 more)

### Community 99 - "index.ts"
Cohesion: 0.13
Nodes (10): ObservabilityOptions, buildRoot(), createLogger(), getRoot(), setRootLogger(), getMetricsRegistry(), labelKey(), Labels (+2 more)

### Community 100 - "AppService"
Cohesion: 0.13
Nodes (18): AnvioAuthGuard, bearerToken(), Public(), RequestWithAuth, Injectable, HealthController, Controller, Get (+10 more)

### Community 101 - "Channels — Channel Hub Architecture"
Cohesion: 0.08
Nodes (26): Adding a New Channel, Agent Artifacts, Agent Command Center (CLI), Agent Inbox, Agent Workspace Layout, Background / Detached Sessions, Channel Health Check, Channel Hub (+18 more)

### Community 102 - "package.json"
Cohesion: 0.08
Nodes (24): dependencies, @anvio/core, yaml, devDependencies, typescript, vitest, exports, import (+16 more)

### Community 103 - "BaseChannelAdapter"
Cohesion: 0.07
Nodes (6): BaseChannelAdapter, chunk(), TestAdapter, TERMINAL_NOTIFICATIONS, adapter(), SocketAdapter

### Community 104 - "package.json"
Cohesion: 0.08
Nodes (24): dependencies, yaml, zod, devDependencies, typescript, vitest, exports, import (+16 more)

### Community 105 - "package.json"
Cohesion: 0.08
Nodes (24): dependencies, @anvio/core, yaml, devDependencies, typescript, vitest, exports, import (+16 more)

### Community 106 - "provider-error.ts"
Cohesion: 0.17
Nodes (20): defaultRetryable(), FallbackResult, RouteAttempt, walkFallbackChain(), build(), describe(), httpErrorChunk(), httpProviderError() (+12 more)

### Community 107 - "compilerOptions"
Cohesion: 0.13
Nodes (16): sha256(), assertSlug(), belongsTo(), diffOf(), FileState, FLAT_EXTENSIONS, formatSkillHistory(), ignoreMissing() (+8 more)

### Community 108 - "package.json"
Cohesion: 0.08
Nodes (24): dependencies, @anvio/core, yaml, devDependencies, typescript, vitest, exports, import (+16 more)

### Community 109 - "package.json"
Cohesion: 0.13
Nodes (16): bullets(), field(), parseSoulDefinitionMd(), sectionBody(), SoulMdFrontmatter, SoulEngine, parseSoulDefinition(), soulCommunicationStyleSchema (+8 more)

### Community 110 - "package.json"
Cohesion: 0.08
Nodes (24): dependencies, @anvio/core, yaml, devDependencies, typescript, vitest, exports, import (+16 more)

### Community 111 - "dag-executor.ts"
Cohesion: 0.15
Nodes (12): buildDefaultInputs(), callTool(), DagExecutor, renderTemplate(), TemplateContext, WorkflowExecutionDeps, WorkflowNodeResult, WorkflowRunOptions (+4 more)

### Community 112 - "tasks"
Cohesion: 0.09
Nodes (24): ^build, .env, dependsOn, outputs, cache, cache, persistent, globalDependencies (+16 more)

### Community 113 - "3. Rincian per channel"
Cohesion: 0.08
Nodes (23): 05 — Channel Inventory & Error Handling, 1. Lapisan bersama (berlaku ke semua channel), 2. Inventaris & matriks kapabilitas, 3. Rincian per channel, 4. Lifecycle channel & titik kegagalan, 5. Matriks reliabilitas lintas channel, 6. Pengalaman user saat gagal, 7. Registri temuan channel (+15 more)

### Community 114 - "Anvio vNext — Architecture Review Report"
Cohesion: 0.08
Nodes (24): 10. MCP Integration — Rating: B *(sampled)*, 11–12. Performance & Caching — Rating: C+, 13. Security — Rating: B-, 14. Observability — Rating: C, 15. Testing — Rating: D, 16. Cost Analysis, 17. Scalability — Rating: C+, 18. Code Quality — Rating: B- (+16 more)

### Community 115 - "overrides"
Cohesion: 0.08
Nodes (26): body-parser@>=2.0.0 <2.4.0, brace-expansion, esbuild@<0.28.1, fast-uri@<3.1.5, fast-uri@>=4.0.0 <4.2.3, gaxios>rimraf, hono@<4.12.34, @hono/node-server@<2.0.5 (+18 more)

### Community 116 - "DefaultAgentRuntime"
Cohesion: 0.15
Nodes (7): harness(), AgentRuntimeDeps, DefaultAgentRuntime, explicitRoute(), SESSION, render(), patch()

### Community 117 - "RuntimeRoutingAgentRuntime"
Cohesion: 0.12
Nodes (8): RuntimeRoutingAgentRuntime, session, ADR-0024, AgentRuntimeOverride, applySessionOverrides(), readSessionOverrides(), SessionOverrides, ADR-0024

### Community 118 - "HarnessGateway"
Cohesion: 0.11
Nodes (4): HarnessGateway, runSimulationScenario(), SimulatedMessage, SimulationTransport

### Community 119 - "hook-engine.ts"
Cohesion: 0.08
Nodes (33): parseAgentMd(), ParsedMarkdownDocument, parseFrontmatter(), parsePersonaMd(), PersonaMdFrontmatter, collectTags(), parseSkillMd(), ParseSkillMdOptions (+25 more)

### Community 120 - "condition-expression.ts"
Cohesion: 0.16
Nodes (17): ALLOWED_METHODS, callMethod(), ConditionEvaluationError, ConditionSyntaxError, ESCAPES, evaluate(), evaluateBinary(), FORBIDDEN_PROPERTIES (+9 more)

### Community 121 - "compilerOptions"
Cohesion: 0.08
Nodes (25): node, compilerOptions, composite, declaration, declarationMap, esModuleInterop, forceConsistentCasingInFileNames, incremental (+17 more)

### Community 122 - "scripts"
Cohesion: 0.09
Nodes (22): dependencies, @anvio/platform, devDependencies, tsx, typescript, vitest, @anvio/platform, tsx (+14 more)

### Community 123 - "2. Master Engineering Backlog"
Cohesion: 0.09
Nodes (23): 0. Backlog Conventions (apply to every story — stated once, not repeated), 1. Repository Mapping (target packages), 2. Master Engineering Backlog, 3. Dependency Graph, 4. Pull Request Roadmap, 5. Sprint, Milestone, Release Plans, 6. Risk Register, 7. Architecture Compliance Checklist (apply per PR review) (+15 more)

### Community 124 - "package.json"
Cohesion: 0.09
Nodes (22): dependencies, @anvio/core, devDependencies, typescript, vitest, exports, import, @anvio/core (+14 more)

### Community 125 - "acp-server.ts"
Cohesion: 0.12
Nodes (14): BlueprintDefinition, blueprintDefinitionSchema, blueprintInputSchema, BlueprintSpec, blueprintSpecSchema, BlueprintStep, blueprintStepSchema, workflowDefinitionSchema (+6 more)

### Community 126 - "model-router-pools.spec.ts"
Cohesion: 0.10
Nodes (8): ModelProviderRegistry, ASK, { createProviderSpy }, fetchMock, routerFor(), sentKeys(), storageWith(), UNPOOLED_ROUTING

### Community 127 - "package.json"
Cohesion: 0.09
Nodes (22): dependencies, @anvio/core, devDependencies, typescript, vitest, exports, import, @anvio/core (+14 more)

### Community 128 - "package.json"
Cohesion: 0.09
Nodes (22): dependencies, @anvio/core, devDependencies, typescript, vitest, exports, import, @anvio/core (+14 more)

### Community 129 - "package.json"
Cohesion: 0.09
Nodes (22): dependencies, @anvio/core, devDependencies, typescript, vitest, exports, import, @anvio/core (+14 more)

### Community 130 - "tsconfig.json"
Cohesion: 0.17
Nodes (11): compilerOptions, outDir, rootDir, exclude, extends, include, src/**/*, ../../tsconfig.base.json (+3 more)

### Community 131 - "createPlatform"
Cohesion: 0.08
Nodes (24): parseDurationMs(), runLearning(), soul(), EpisodicMemory, hasCaptureMention(), lastUserTurns(), LearningEngine, LearningEngineOptions (+16 more)

### Community 133 - "schema.ts"
Cohesion: 0.09
Nodes (21): createDb(), Database, Agent, agents, agentSkills, memoryEntries, Persona, personas (+13 more)

### Community 134 - "McpHttpClient"
Cohesion: 0.11
Nodes (11): createMcpOAuthProvider(), listenForCallback(), loadState(), loginMcpServer(), loginRequired(), McpLoginOptions, McpOAuthStore, OAuthState (+3 more)

### Community 135 - "Decision"
Cohesion: 0.10
Nodes (21): ADR 0009: Runtime OAuth Authentication (Vendor-Native Agents), Alternatives Rejected, Antigravity (implemented), Claude Code (implemented), Codex (implemented), Context, Cursor (implemented), Decision (+13 more)

### Community 136 - "channel-health.ts"
Cohesion: 0.27
Nodes (20): BUILTIN_CHANNELS, incrementHealthSummary(), isEnabled(), OPTIONAL_CHANNELS, probeAllChannels(), probeBuiltin(), probeDiscord(), probeEmail() (+12 more)

### Community 137 - "FilesystemMemoryProvider"
Cohesion: 0.18
Nodes (3): FilesystemMemoryProvider, makeHistory(), mkMsg()

### Community 138 - "MemoryRecallIndex"
Cohesion: 0.16
Nodes (7): openSqliteFtsRecall(), SqliteFtsDb, SqliteFtsRecall, MemoryRecallIndex, RecallHit, scoreOverlap(), tokenize()

### Community 139 - "anthropic.provider.ts"
Cohesion: 0.16
Nodes (13): createMock, streamMock, AnthropicMessage, ContentBlock, toAnthropicMessages(), AnthropicProvider, AnthropicProviderOptions, AnthropicUsage (+5 more)

### Community 140 - "SqliteSessionStore"
Cohesion: 0.12
Nodes (10): pnpm, onlyBuiltDependencies, createSessionStore(), openSqliteSessionStore(), resolveSessionDbPath(), rowToSession(), SessionRow, SqliteSessionDb (+2 more)

### Community 141 - "scripts"
Cohesion: 0.10
Nodes (21): scripts, anvio, build, clean, cli, cli:bundle, db:generate, db:migrate (+13 more)

### Community 142 - "ChannelSessionBridge"
Cohesion: 0.10
Nodes (12): callResultSchema, Connection, describeError(), isTimeout(), McpClientToolDescriptor, McpSdkClient, McpToolError, toolPageSchema (+4 more)

### Community 143 - "soul-md-definition.ts"
Cohesion: 0.13
Nodes (16): config, docsDir, group(), here, item(), MERMAID_DEPS, expandEnvDeep(), expandEnvString() (+8 more)

### Community 144 - "skill-evolution-summarizer.spec.ts"
Cohesion: 0.14
Nodes (19): formatSessionExcerpt(), formatSkill(), formatSkills(), formatToolOutcomes(), FromSessionOptions, LlmSkillProposal, SkillEvolutionProposal, SkillEvolutionSummarizer (+11 more)

### Community 145 - "SkillEvolutionWriter"
Cohesion: 0.13
Nodes (17): describeDraft(), draftBody(), DraftLineage, freeName(), ProposeDraftOptions, readOptional(), readSourceField(), renderSkillMd() (+9 more)

### Community 146 - "tsconfig.json"
Cohesion: 0.20
Nodes (9): compilerOptions, outDir, rootDir, exclude, extends, include, src/**/*.spec.ts, ../../tsconfig.base.json (+1 more)

### Community 147 - "trash.ts"
Cohesion: 0.19
Nodes (16): ensureDir(), guessExtension(), listTrash(), moveToTrash(), parseEntryName(), parseTimestamp(), pathExists(), primitiveDir() (+8 more)

### Community 148 - "P1 — High priority (reliability & agent-core maintainability)"
Cohesion: 0.11
Nodes (18): 10 — Refactoring Roadmap, Coverage check, Dependency graph between tasks, P0-1 Fail fast on missing JWT secret, P0-2 Egress policy for network tools, P0-3 Harden code execution and skill conditions, P0-4 Patch vulnerable dependencies, P0 — Immediate (security / production-critical) (+10 more)

### Community 149 - "index.ts"
Cohesion: 0.17
Nodes (12): Approval by effect, Approval on the Claude Code runtime, Audit, Default: No Authentication, Optional Auth Plugin, RBAC (Level 3+), Secrets, Security (+4 more)

### Community 150 - "ApprovalGate"
Cohesion: 0.13
Nodes (8): ApprovalGate, ApprovalGateOptions, PendingApprovalRecord, approverMatchesSummary(), isAuthorizedApprover(), resolveApproversForSummary(), STOP_WORDS, tokenize()

### Community 151 - "dependencies"
Cohesion: 0.11
Nodes (19): dependencies, @anvio/agents, @anvio/batch, @anvio/blueprints, @anvio/events, @anvio/execution, @anvio/memory, @anvio/personas (+11 more)

### Community 152 - "Runtime Providers & Code Execution"
Cohesion: 0.11
Nodes (18): Agent Runtime Binding, Architecture, Claude Code OAuth (subscription auth), Code Execution Engine, Configuration, Configuration, Design Constraint, Execution Port (+10 more)

### Community 153 - "A2A Protocol Integration"
Cohesion: 0.11
Nodes (19): 1. A2A Server — Expose Anvio Agents, 2. A2A Client — Delegate to External Agents, A2A Protocol Integration, Agent Card Generation, Architecture Integration, Authentication (secure by default), Current limitations (verified 2026-12-23), Enabling A2A Server (+11 more)

### Community 154 - "P1 — Fungsionalitas inti & kompatibilitas"
Cohesion: 0.11
Nodes (18): 11 — Implementation Roadmap, P0-1 Hentikan penghapusan history saat turn gagal (G-01), P0-2 Presedensi pemilihan provider (G-02, G-22), P0-3 Budget iterasi: penutup + configurable (G-03), P0-4 Checkpoint approval lengkap (G-04), P0-5 Tegakkan kebijakan tool (G-05) & scrub env sandbox (G-06), P0 — Correctness & arsitektur kritis, P1-1 Cancellation nyata (G-10) (+10 more)

### Community 155 - "Anvio"
Cohesion: 0.22
Nodes (3): SkillNotFoundError, renderOneSkill(), SkillRegistry

### Community 156 - "Gap Register — Hermes + slaude → Anvio"
Cohesion: 0.19
Nodes (10): ENV, platformWith(), post(), request(), response(), ADR-0018, ADR-0021, PlatformContext (+2 more)

### Community 157 - "tool-round.ts"
Cohesion: 0.20
Nodes (13): abortable(), approvalSummary(), batchToolCalls(), executeToolRound(), resolveMaxParallelTools(), resolveMaxToolOutputChars(), call(), ro() (+5 more)

### Community 158 - "runtime.ts"
Cohesion: 0.09
Nodes (27): AgentRunCheckpoint, buildRunCheckpoint(), chatMessageSchema, CheckpointReadResult, checkpointSchema, readRunCheckpoint(), toolCallSchema, usageSchema (+19 more)

### Community 159 - "SkillTriggerCache"
Cohesion: 0.13
Nodes (10): SkillExecuteResult, createSkillTestRunner(), SkillTestCall, SkillTestResult, SkillTestRunner, CacheEntry, SkillTriggerCache, matchTriggers() (+2 more)

### Community 160 - "skill-md.ts"
Cohesion: 0.13
Nodes (7): memory(), reviewed(), toolReview(), input, messages, setup(), ToolUseBuffer

### Community 161 - "workflow.schema.ts"
Cohesion: 0.10
Nodes (16): CuratedMemoryPort, MemoryBlockEntries, MemoryBlockName, MemoryEdit, MemoryEditResult, ADR-0041, SessionLearningInput, formatConversation() (+8 more)

### Community 162 - "runtime-tool-port.ts"
Cohesion: 0.20
Nodes (6): harnessToolDefinitions(), createHarnessAwareToolPort(), filterForToolSurface(), HarnessAwareToolPort, HarnessBuiltinToolCaller, mcpAndChannelOnly()

### Community 163 - "McpStdioClient"
Cohesion: 0.14
Nodes (20): RFC-2177, RFC-822, EmailChannel, awaitTaggedResponse(), dispatchNewMessages(), extractFetchBody(), hasIdleCapability(), idleWatchInbox() (+12 more)

### Community 164 - "remote-binding.ts"
Cohesion: 0.16
Nodes (9): createRemoteBinding(), ForeignBindingTarget, readBinding(), RemoteBindingOptions, RemoteBindingRecord, binding(), fakeSessions(), key (+1 more)

### Community 165 - "TailnetSshTarget"
Cohesion: 0.22
Nodes (6): defaultSpawn(), shellQuote(), SshSpawn, TailnetSshTarget, TailnetSshTargetOptions, ADR-0034

### Community 166 - "FilesystemSessionStore"
Cohesion: 0.13
Nodes (3): FilesystemArtifactStore, FilesystemSessionStore, dirs

### Community 167 - "install.sh"
Cohesion: 0.30
Nodes (17): build_anvio(), check_node(), ensure_path(), ensure_pnpm(), err(), install_cli_wrapper(), install_prebuilt(), install_source() (+9 more)

### Community 168 - "dependencies"
Cohesion: 0.12
Nodes (17): dependencies, @anvio/acp, @anvio/batch, @anvio/hooks, @anvio/learning, @anvio/memory, @anvio/souls, @anvio/tools (+9 more)

### Community 169 - "Automation Engine"
Cohesion: 0.12
Nodes (17): Architecture, Automation Engine, Automation Schema, CLI, Cron Scheduler, Cron Schema Extension, Event Trigger Example, Extension Guide (+9 more)

### Community 170 - "Kanban System & Multi-Agent Board"
Cohesion: 0.12
Nodes (17): Architecture, Auto-Assignment Flow, Board Schema, Built-in Lanes, CLI, Events, Extension Guide, File Layout (+9 more)

### Community 171 - "Decision"
Cohesion: 0.12
Nodes (17): ADR-0011: Model Provider Authentication and Runtime Switching, Consequences, Context, Current switching mechanism, D1 — Two-layer auth remains the canonical model, D2 — Provider selection order is fixed, D3 — `routing.yaml` is the operator's knob for provider switching, D4 — CLI surface for provider inspection (+9 more)

### Community 172 - "ADR-0016: Token accounting invariant, and one source for model ids"
Cohesion: 0.12
Nodes (17): A duplicate price table shadowed the registry, ADR-0016: Token accounting invariant, and one source for model ids, Amendment — shipped config is guarded too (issue #26), Amendment — the default model, decided on its own terms (issue #25), Consequences, Context, Cross-references, D1 — State the invariant on the type, and enforce it in one function (+9 more)

### Community 173 - "ADR-0026: A2A Protocol Integration (Agent-to-Agent)"
Cohesion: 0.12
Nodes (17): Action Items, ADR-0026: A2A Protocol Integration (Agent-to-Agent), Consequences, Context, Decision, Dependency Graph, Forces, Option A: New `packages/a2a` (chosen) (+9 more)

### Community 174 - "04 — Plugin Installation & Lifecycle"
Cohesion: 0.20
Nodes (3): GbrainMemoryProvider, isGbrainError(), sessionTimelineSlug()

### Community 175 - "SessionStore"
Cohesion: 0.29
Nodes (6): FenceState, fenceTransition(), safeCut(), splitLine(), splitMessage(), Unit

### Community 176 - "MattermostChannel"
Cohesion: 0.21
Nodes (12): captureOptions(), mockRequest(), buildAnvioToolDefinitions(), createAnvioMcpServer(), createRefInliner(), jsonSchemaToZodShape(), leafSchema(), lookupPointer() (+4 more)

### Community 177 - "harness.schema.ts"
Cohesion: 0.18
Nodes (7): ConfigController, Body, Controller, Get, Inject, Post, Put

### Community 178 - "ProviderCircuitBreaker"
Cohesion: 0.12
Nodes (7): CircuitBreakerOptions, CircuitState, ProviderCircuitBreaker, Slot, WalkFallbackOptions, ASK, collect()

### Community 179 - "Event Hooks"
Cohesion: 0.12
Nodes (16): Architecture, Event Hooks, Extension Guide, File Layout, Filtering, Handler Contract, Hook Events, Hook Registry Schema (+8 more)

### Community 180 - "ADR-0015: The provider catalog describes capability, not just transport"
Cohesion: 0.12
Nodes (16): ADR-0015: The provider catalog describes capability, not just transport, Amendment — two entries that had never been called (issues #24, #27), cohere — the URL was right, the model was a generation behind, Consequences, Context, Cross-references, D1 — Three capability fields, and deliberately not a fourth, D2 — Ceilings clamp; they do not default (+8 more)

### Community 181 - "index.ts"
Cohesion: 0.17
Nodes (5): createAuthProvider(), JwtAuthProvider, NoAuthProvider, OAuth2AuthProvider, requireJwtSecret()

### Community 182 - "agent.schema.ts"
Cohesion: 0.15
Nodes (12): agentApprovalsSchema, agentDefinitionSchema, agentMemorySchema, agentModelSchema, agentOrchestrationSchema, agentRuntimeBindingSchema, AgentSpec, agentSpecSchema (+4 more)

### Community 183 - "output-port.ts"
Cohesion: 0.20
Nodes (9): isPrivatePath(), MIME_TYPES, PRIVATE_DIRS, readAttachmentFile(), createHarnessOutputPort(), createHarnessToolHandlers(), HarnessOutputPortImpl, OutputPortDeps (+1 more)

### Community 184 - "index.ts"
Cohesion: 0.13
Nodes (8): isUsableModelProvider(), parseLlmJson(), SessionSummarizer, SessionSummarizerOptions, SessionSummaryResult, SessionSummaryJob, SessionSummaryJobResult, StaleSessionInput

### Community 185 - "run-completed.ts"
Cohesion: 0.09
Nodes (16): AgentRunCompletedEventData, CHAT_CHANNELS_FOR_DRAFT_PROMPT, createRunCompletedHandler(), describeLearned(), formatDiff(), RunCompletedHandlerDeps, counted(), deps() (+8 more)

### Community 186 - "CursorRuntimeProvider"
Cohesion: 0.24
Nodes (5): hasCursorCliSession(), isCursorRuntimeConfigured(), parseCursorConnectionPayload(), ResolveCursorSessionOptions, CursorRuntimeProvider

### Community 187 - "RemoteRuntimeStub"
Cohesion: 0.20
Nodes (3): DaytonaRuntimeProvider, ModalRuntimeProvider, RemoteRuntimeStub

### Community 188 - "SkillCatalogResolver"
Cohesion: 0.12
Nodes (8): createSkillCatalogResolver(), SkillCatalogPaths, SkillCatalogResolver, ComposableSkillRegistry, createComposableSkillRegistry(), createSkillInstaller(), InstalledSkillManifest, SkillInstallSource

### Community 189 - "planner-engine.ts"
Cohesion: 0.17
Nodes (7): loadPlannerEngine(), PlanExecuteReviewEngine, PlannerConfig, PlannerPhase, PlannerPhaseResult, PlannerRunInput, PlannerRunner

### Community 190 - "Skills"
Cohesion: 0.10
Nodes (20): Attach skills to an agent, Bundled skills, Capture-on modes, Changes to existing skills, CLI, Diff-mode promotion, Draft housekeeping, Force capture and offline transcripts (+12 more)

### Community 191 - "MCP Architecture"
Cohesion: 0.21
Nodes (4): KeyedSerialQueue, Semaphore, delay(), ToolPolicyResolver

### Community 192 - "Credential Pools"
Cohesion: 0.13
Nodes (15): Architecture, CLI, Credential Pools, Encrypted Filesystem Storage (Level 1), Extension Guide, Fallback Chains, File Layout, Operational Runbook (+7 more)

### Community 193 - "Editor Integration (ACP)"
Cohesion: 0.13
Nodes (15): ACP Server, Architecture, Bidirectional Modes, CLI, Configuration per Agent, Design Constraint, Editor Integration (ACP), Endpoints (+7 more)

### Community 194 - "Decision"
Cohesion: 0.13
Nodes (14): 1. Disable Response Buffering for A2A Routes, 2. Connection Timeout Management, 3. Graceful Shutdown, 4. Concurrency Limits, 5. What the SDK Already Handles, ADR-0030: A2A Gateway SSE Streaming Support, Consequences, Context (+6 more)

### Community 195 - "Jawaban eksplisit 10 pertanyaan"
Cohesion: 0.13
Nodes (15): 00 — Executive Summary: Audit Agent Core, Brain, ACP & Model Integration, 10. Apa yang harus diperbaiki pertama?, 1. Arsitektur apa yang sebenarnya diimplementasikan?, 2. Bagaimana agent brain bekerja?, 3. Apakah loop-nya sebanding dengan Hermes Agent?, 4. Kapabilitas OpenClaw mana yang diimplementasikan?, 5. Pola Orca mana yang relevan?, 6. Apakah ACP benar-benar kompatibel? (+7 more)

### Community 196 - "Usage Guide"
Cohesion: 0.19
Nodes (3): LongTermMemoryPort, ShortTermMemoryPort, CompositeMemoryStore

### Community 198 - "ExternalRuntimeStub"
Cohesion: 0.19
Nodes (4): CodexRuntimeProvider, CursorRuntimeProvider, ExternalRuntimeOptions, ExternalRuntimeStub

### Community 200 - "FilesystemStorageProvider"
Cohesion: 0.15
Nodes (3): FilesystemSoulStore, FilesystemStorageProvider, isMissing()

### Community 201 - "Added"
Cohesion: 0.14
Nodes (14): [1.0.0] - 2026-06-19, Added, Agent runtime, Apps (optional Level 2+), Changed, Channel health, Channels, CI (+6 more)

### Community 202 - "Memory Providers"
Cohesion: 0.14
Nodes (14): Architecture, Configuration, Custom Provider Plugin, Extension Guide, Filesystem Layout (Default), Honcho Integration, Interchangeability Rules, Memory Providers (+6 more)

### Community 203 - "Blueprint Catalog"
Cohesion: 0.14
Nodes (14): Architecture, Blueprint Catalog, Blueprint Schema, Bundled Catalog, Example: Repository Analysis, Extension Guide, File Layout, Install Manifest (+6 more)

### Community 204 - "Subagent Delegation"
Cohesion: 0.14
Nodes (14): Agent Configuration, Architecture, Delegation Model, Enhanced Orchestration Plan, Extension Guide, Failure Handling, Kanban Integration, Operational Runbook (+6 more)

### Community 205 - "Decision"
Cohesion: 0.14
Nodes (14): ADR-0021: Authenticating the channel webhooks, Amendment — the published default verify token (issue #39), Consequences, Context, Cross-references, D1 — Each provider is verified by its own mechanism, D2 — Fail closed when nothing is configured, D3 — The raw request body, or nothing (+6 more)

### Community 206 - "Decision"
Cohesion: 0.14
Nodes (13): 1. Configuration in `anvio.yaml`, 2. Platform Bootstrap (`packages/platform/src/a2a-bootstrap.ts`), 3. Message Handler Bridge, 4. Gateway Integration, 5. Agent Card Auto-Generation, ADR-0028: Wire A2A Server into Platform Context and Gateway, Consequences, Context (+5 more)

### Community 207 - "Decision"
Cohesion: 0.14
Nodes (13): 1. A2A Tool Registration in Tool Gateway, 2. Tool Gateway Integration (`packages/tools`), 3. Agent Definition Usage, 4. Local Agent-to-Agent (Same Workspace), 5. What's Deferred, ADR-0029: Multi-Agent Delegation via A2A Tool, Consequences, Context (+5 more)

### Community 208 - "Decision"
Cohesion: 0.14
Nodes (14): 1. Configuration in `anvio.yaml`, 2. UserBuilder Implementation, 3. Agent Card Security Metadata, 4. Scope-Based Authorization, 5. Integration with `packages/auth`, 6. Transport to A2AServer, ADR-0031: A2A Server Authentication Layer, Consequences (+6 more)

### Community 209 - "03 — Learning Loop Audit"
Cohesion: 0.14
Nodes (13): 03 — Learning Loop Audit, 1. Titik masuk, 2. Lifecycle: konseptual vs aktual, 3. Mekanisme, 4. Kualitas pembelajaran, 5. Umpan balik & pengukuran, 6. Perbandingan, 7. Usulan loop pembelajaran yang aman (+5 more)

### Community 210 - "item"
Cohesion: 0.21
Nodes (13): archiveSkill(), findReferences(), ignoreMissing(), isRecord(), listUnusedSkills(), namesSkill(), queue, readOptional() (+5 more)

### Community 211 - "Soul System"
Cohesion: 0.15
Nodes (13): Architecture, CLI Examples, Evolution & Safety, Extension Guide, File Layout, Operational Runbook, Package Boundaries, Persistence Rules (+5 more)

### Community 212 - "Batch Processing"
Cohesion: 0.15
Nodes (13): Architecture, Batch Job Schema, Batch Processing, CLI, Extension Guide, Integration with Blueprints, Operational Runbook, Package Boundaries (+5 more)

### Community 213 - "Workspace Architecture"
Cohesion: 0.15
Nodes (13): anvio.yaml Extensions (Target), Configuration Hierarchy, Directory Layout, Extension Guide, Files Created by `anvio init`, Git Workflow, Migration Between Levels, Multi-Workspace Support (Future) (+5 more)

### Community 214 - "Provider Routing & Fallback"
Cohesion: 0.15
Nodes (13): Agent Override, Architecture, CLI, Configuration, Extension Guide, Fallback Rules, Metrics & Observability, Package Boundaries (+5 more)

### Community 215 - "Skills Catalog & Marketplace Architecture"
Cohesion: 0.15
Nodes (13): Bundled Skills Catalog, Catalog Types, Extension Guide, File Layout, Installation, Marketplace Architecture (Future), Operational Runbook, Optional Skills Catalog (+5 more)

### Community 216 - "Anvio gateway tools (42)"
Cohesion: 0.15
Nodes (13): Agent orchestration, Anvio gateway tools (42), Browser (Playwright session), CLI, Configuration, MCP (Hermes `mcp-*` toolsets), Media & vision, Package (+5 more)

### Community 217 - "01 — Soul & Agent Identity"
Cohesion: 0.15
Nodes (13): 01 — Soul & Agent Identity, 1. Arsitektur saat ini, 2. Soul vs Memory vs Skills vs Planning, 3. Lifecycle, 4. Evolusi soul, 5. Perbandingan referensi, 6. Arsitektur yang direkomendasikan, Kapabilitas (+5 more)

### Community 218 - "14-prioritized-roadmap.md"
Cohesion: 0.15
Nodes (10): 12 — Previous Findings Reconciliation, 1. Ringkasan status, 2. Temuan yang dikaitkan dengan pola Slaude (ID tidak diubah), 3. Koreksi dokumen internal Anvio, 13 — Adoption Recommendations, 14 — Prioritized Roadmap, 1. Task baru, 2. Perluasan acceptance (ID lama) (+2 more)

### Community 219 - "Phase P12 — Integration polish & slaude UX"
Cohesion: 0.11
Nodes (17): ADR-0041: Learning loop fixes, skill ledger and skill patching, Alternatives considered, Consequences, Context, Current behavior, Decision, Limitations, Phase 1: fix defects (+9 more)

### Community 220 - "Post P11 Gap Register — v1.17.0 → Roadmap P12+"
Cohesion: 0.18
Nodes (11): 0. Prerequisites on the host, 1. Install from source, 2. Create the workspace, 3. Set the connection encryption key (required for OAuth), 4. Authenticate the Claude Code runtime (OAuth), 5. Point the agent at the claude-code runtime, 6. Configure the Telegram channel, 73 — Self-hosted Telegram bot (OAuth runtime) (+3 more)

### Community 221 - "README.md"
Cohesion: 0.06
Nodes (29): Credential pools, Deferred (see [ADR-0013](adr/0013-model-gateway-evolution.md)), Fallback + circuit breaker, Metrics, Model Router, ModelDescriptor registry, ModelProvider port, Routing (`workspace/providers/routing.yaml`) (+21 more)

### Community 222 - "Anvio documentation"
Cohesion: 0.07
Nodes (26): Agent management and orchestration, Agent-to-agent and editor protocols, Anvio documentation, Architecture, Channels, Decisions, plans and audits, Getting started, Memory and learning (+18 more)

### Community 225 - "IntegrationRegistry"
Cohesion: 0.10
Nodes (18): createIntegrationRegistry(), IntegrationRegistry, ADR-0036, createMcpBridge(), DEFAULT_STUB_TOOLS, ADR-0037, LiveTransport, McpClient (+10 more)

### Community 228 - "Architect Soul — identity + harness policy"
Cohesion: 0.15
Nodes (12): Approval timeout, Approvers, Architect Soul — identity + harness policy, Behavioral tendencies, Communication, Identity, Long-term goals, Mandate (+4 more)

### Community 229 - "auth.guard.spec.ts"
Cohesion: 0.29
Nodes (4): ANON, disabledAuth, enabledAuth, VALID

### Community 230 - "Auth"
Cohesion: 0.24
Nodes (8): Auth, SessionsController, Body, Controller, Get, Inject, Param, Post

### Community 231 - "Added"
Cohesion: 0.17
Nodes (12): [1.1.0] - 2026-06-19, Added, Automation & workflows, Changed, CLI commands, Coordination, Core schemas & ports, Documentation (+4 more)

### Community 232 - "Goal System"
Cohesion: 0.17
Nodes (12): Architecture, Extension Guide, File Layout, Goal System, Integration Points, Lifecycle, Operational Runbook, Operations (+4 more)

### Community 233 - "ADR-0014: Provider error classification — decide retryability at the wrap site"
Cohesion: 0.17
Nodes (12): ADR-0014: Provider error classification — decide retryability at the wrap site, Consequences, Context, Cross-references, D1 — `ProviderErrorDetails` carries an explicit `retryable`, decided at the wrap site, D2 — Read the status before parsing the body, D3 — `defaultRetryable` reads details, and keeps the regex as a fallback, D4 — Streaming still yields an error chunk; it does not throw (+4 more)

### Community 234 - "ADR-0018: The API refuses to be both unauthenticated and reachable"
Cohesion: 0.17
Nodes (12): ADR-0018: The API refuses to be both unauthenticated and reachable, Consequences, Context, Cross-references, D1 — Loopback by default; a reachable host is an explicit choice, D2 — Refuse to start on the dangerous combination, D3 — CORS reflects only loopback origins unless told otherwise, D4 — One global guard, not nine controllers (+4 more)

### Community 235 - "ADR-0020: A surface for pasting provider keys"
Cohesion: 0.17
Nodes (12): ADR-0020: A surface for pasting provider keys, Consequences, Context, Cross-references, D1 — Server actions, so no secret and no token reaches the browser, D2 — The response shape is built field by field, D3 — Disabled is a 503 with the fix, not a 500, D4 — The CLI stops requiring a secret in argv (+4 more)

### Community 236 - "Decision"
Cohesion: 0.17
Nodes (12): ADR-0025: Mutation surface (`/new`, `/edit`, `/rm`), session forking, batch/worktree/connections/setup-token, Alternatives considered, Batch (v2.3.0), Connections (v2.3.0), Consequences, Context, Decision, Mutation surface (v2.3.0) (+4 more)

### Community 237 - "ADR-0027: A2A End-to-End Integration Testing"
Cohesion: 0.17
Nodes (11): ADR-0027: A2A End-to-End Integration Testing, Consequences, Context, Decision, Forces, Negative, Positive, Risks (+3 more)

### Community 238 - "04 — Model Integration Audit"
Cohesion: 0.17
Nodes (11): 04 — Model Integration Audit, 1. Kontrak abstraksi, 2. Adapter yang ada, 3. Model integration matrix, 4. Penanganan kapabilitas model, 5.1 Tiga mekanisme pemilihan yang tumpang tindih, 5.2 Ringkasan kapabilitas routing, 5. Model routing (+3 more)

### Community 239 - "Documentation maintenance report — 2026-10-25"
Cohesion: 0.17
Nodes (12): 10. Limitations and follow-up actions, 1. Documents rewritten, 2. Documents updated (partial edits), 3. Documents moved, 4. Documents preserved unchanged, 5. ADRs superseded or deprecated, 6. Plans: status, 7. Remaining documentation gaps (+4 more)

### Community 240 - "package.json"
Cohesion: 0.20
Nodes (9): description, engines, node, pnpm, name, packageManager, private, type (+1 more)

### Community 241 - "Semaphore"
Cohesion: 0.17
Nodes (9): HarnessChannelProfile, harnessChannelProfileSchema, HarnessConfig, harnessConfigSchema, harnessDefaultsSchema, harnessEngageTriggerSchema, HarnessProfilesConfig, harnessProfilesSchema (+1 more)

### Community 242 - "ScriptedModelProvider"
Cohesion: 0.18
Nodes (5): createScriptedModelProvider(), ScriptedModelProvider, ScriptedTurn, ADR-0033, ZERO_USAGE

### Community 244 - "skill-import.ts"
Cohesion: 0.29
Nodes (10): cloneGitSource(), execFileAsync, findSkillDirs(), hasSkillMd(), importSkills(), isGitSource(), SkillImportOptions, SKIP_DIRS (+2 more)

### Community 245 - ".init"
Cohesion: 0.09
Nodes (29): createWorktreeManager(), defaultAnvioYaml(), defaultHarnessProfilesYaml(), defaultHarnessYaml(), defaultHooksYaml(), defaultMcpServersYaml(), defaultRoutingYaml(), defaultToolGatewayYaml() (+21 more)

### Community 246 - "CredentialsController"
Cohesion: 0.13
Nodes (12): CredentialsController, PoolView, CTX, POOL, ADR-0019, Body, Controller, ADR-0019 (+4 more)

### Community 247 - "WhatsAppController"
Cohesion: 0.25
Nodes (6): Body, Get, Post, Query, Req, Res

### Community 248 - "tsconfig.json"
Cohesion: 0.18
Nodes (10): compilerOptions, emitDecoratorMetadata, experimentalDecorators, outDir, rootDir, extends, include, src/**/* (+2 more)

### Community 249 - "Architecture"
Cohesion: 0.18
Nodes (9): Agent definition & tool loop, Apps (`apps/`), Architecture, Commands, Dependency rule, Documentation authority, Packages (`packages/`) — grouped by role, Progressive storage/infra tiers (+1 more)

### Community 250 - "Architecture"
Cohesion: 0.18
Nodes (11): Agents, personas and souls, Architecture, Dependency rule, Extension points, How a request is executed, Managing other agents, Packages by role, Progressive tiers (+3 more)

### Community 251 - "Integration Architecture"
Cohesion: 0.18
Nodes (11): Architecture, Blueprint & Automation Integration, Channel vs Integration, Configuration, Extension Guide, Integration Architecture, Integration Port, MCP-First Policy (+3 more)

### Community 252 - "Skill Execution Engine (v2)"
Cohesion: 0.09
Nodes (20): CLI, Components, Enable, Flow, Injection scanner, Learning Loop (Phase H → L6), LLM summarizer, Memory in the prompt (+12 more)

### Community 253 - "ADR-0010: Token Optimization Strategy"
Cohesion: 0.29
Nodes (7): 02 — E2E Test Results, Gateway over real HTTP and WebSocket: `gateway-http.e2e.integration.spec.ts`, Live vs mocked, Load and failure suites, MCP with an official-SDK server over stdio: `mcp-approval.e2e.integration.spec.ts`, Scheduler: `scheduler.e2e.integration.spec.ts`, Workflows: `workflows.e2e.integration.spec.ts`

### Community 254 - "ADR-0017: Streaming provider failover, bounded by committed output"
Cohesion: 0.18
Nodes (11): ADR-0017: Streaming provider failover, bounded by committed output, Consequences, Context, Cross-references, D1 — Failover is bounded by committed output, D2 — Candidates are primed, and the priming is replayed, D3 — Adapters classify; the router routes, D4 — No `routing.yaml`, no behaviour change (+3 more)

### Community 255 - "ADR-0019: Credential pools reach the request path"
Cohesion: 0.18
Nodes (11): ADR-0019: Credential pools reach the request path, Amendment — same-id rotation (issue #33), Consequences, Context, Cross-references, D1 — The pool is the authority for its target's key, D2 — No passphrase means the feature is off, not weakly encrypted, D3 — The registry accepts writes (+3 more)

### Community 256 - "ADR-0022: One transport-security module for both HTTP surfaces"
Cohesion: 0.18
Nodes (11): ADR-0022: One transport-security module for both HTTP surfaces, Consequences, Context, Cross-references, D1 — The shared pieces move to `packages/platform`, not a new package, D2 — `resolveAuth` returns null, and every caller handles it, D3 — The gateway binds loopback and refuses an insecure binding, D4 — Webhooks are verified with the same functions, not equivalent ones (+3 more)

### Community 257 - "06 — MCP & Tool Execution"
Cohesion: 0.18
Nodes (11): 06 — MCP & Tool Execution, 1. Rantai tool port, 2.1 Client, 2.2 Temuan MCP, 2.3 Integrasi MCP ke agent loop, 2. MCP, 3. Built-in tools (`ToolGateway`), 4. Apakah agent dapat menjalankan workflow multi-langkah dengan tool eksternal secara aman? (+3 more)

### Community 258 - "3. Perubahan minimal per area"
Cohesion: 0.18
Nodes (11): 10 — Recommended Target Architecture, 1. Apa yang dipertahankan, 2. Konsep target (disesuaikan dengan codebase), 3.1 Agent loop (`packages/agents`), 3.2 Context (`packages/agents` + `packages/memory`), 3.3 Model selection (`packages/models`), 3.4 Tool layer, 3.5 Sesi (+3 more)

### Community 259 - "02 — A2A Client/Server Interoperability (wire-level)"
Cohesion: 0.17
Nodes (12): 1. Anvio Plugin Bundle, 2. Install flow — one transaction, then gate, 3. Marketplace index, 4. Cross-ecosystem compatibility, 5. CLI surface, 6. Phasing, 7. Phase 1 as implemented, ADR-0040: Plugin packaging + cross-ecosystem marketplace (+4 more)

### Community 260 - "00 — Executive Summary: Code Quality & Maintainability Audit"
Cohesion: 0.18
Nodes (10): 00 — Executive Summary: Code Quality & Maintainability Audit, 1. Overall health, 2. Weighted maintainability score, 3. Audit coverage, 4. Critical risks, 5. Major strengths, 6. Top 10 improvement opportunities, 7. Findings by severity (+2 more)

### Community 261 - "08 — Testing & Observability"
Cohesion: 0.18
Nodes (10): 08 — Testing & Observability, 1. Test inventory (executed: `pnpm test` → 148 files, 800 tests, all passing, 15.1 s), 2. Missing scenarios (each maps to a finding), 3. Test design observations, 4. Logging, 5. Metrics and tracing, 6. Correlation and identifiers, 7. Can a production failure be diagnosed without reconstructing the flow? (+2 more)

### Community 262 - "Phase K — Priority Pillars (2026)"
Cohesion: 0.22
Nodes (11): CuratedMemory, key(), newestThatFit(), oneLine(), ORDER, sameKey(), size(), from (+3 more)

### Community 263 - "runtime-lifecycle.spec.ts"
Cohesion: 0.18
Nodes (5): AGENT, deps(), memory(), Script, ModelIdleTimeoutError

### Community 264 - "routing.schema.ts"
Cohesion: 0.18
Nodes (9): ProviderRouting, providerRoutingSchema, providerRoutingSpecSchema, RouteDefinition, routeDefinitionSchema, RouteTarget, routeTargetSchema, RoutingStrategy (+1 more)

### Community 265 - "ConnectionStore"
Cohesion: 0.29
Nodes (3): ConnectionStore, deriveKey(), openMcpOAuthStore()

### Community 266 - "createOneOnOneCommand"
Cohesion: 0.29
Nodes (5): createOneOnOneCommand(), mention(), ThreadOwnerPort, ADR-0032, UNSUPPORTED_CHANNELS

### Community 267 - "mcp-http-client.spec.ts"
Cohesion: 0.15
Nodes (11): open, Tool, createMcpHttpClient(), isLegacyServer(), McpHttpClient, McpHttpClientOptions, resolveHeaders(), ADR-0037 (+3 more)

### Community 268 - "tsconfig.json"
Cohesion: 0.18
Nodes (10): compilerOptions, outDir, rootDir, exclude, extends, include, src/**/*, src/**/*.spec.ts (+2 more)

### Community 269 - "tsconfig.json"
Cohesion: 0.18
Nodes (10): compilerOptions, outDir, rootDir, exclude, extends, include, src/**/*, src/**/*.spec.ts (+2 more)

### Community 270 - "tsconfig.json"
Cohesion: 0.18
Nodes (10): compilerOptions, outDir, rootDir, exclude, extends, include, src/**/*, src/**/*.spec.ts (+2 more)

### Community 271 - "GitWorktreeManager"
Cohesion: 0.35
Nodes (3): exec, GitWorktreeManager, GitWorktreeManagerOptions

### Community 274 - "identity.ts"
Cohesion: 0.22
Nodes (9): ADR-0013: Model Gateway — evolve `packages/models` instead of greenfield rewrite, Consequences, Context, Cross-references, D1 — Named gaps, tracked as follow-up stories, D2 — Do not create `packages/model-gateway/`, D3 — Kernel scaffolding (Epic 0) still applies, Decision (+1 more)

### Community 275 - "boot.integration.spec.ts"
Cohesion: 0.20
Nodes (8): ADR-0020, ADR-0022, API_ENTRY, HERE, REPO_ROOT, REPO_WORKSPACE, ADR-0018, ADR-0021

### Community 276 - "Agent Runtime"
Cohesion: 0.20
Nodes (10): Agent Inbox, Agent Runtime, Approval Workflow, Channel-Agnostic Execution, CLI Command Center, Detached / Background Sessions, Orchestration Patterns, Progress Streaming (+2 more)

### Community 277 - "Model Router"
Cohesion: 0.20
Nodes (8): callKey(), PendingCall, setup(), stableJson(), summarize(), ToolApprovalGate, createPolicyEnforcingToolPort(), ctx

### Community 279 - "ADR 0008: Channel Hub Architecture"
Cohesion: 0.20
Nodes (10): ADR 0008: Channel Hub Architecture, Alternatives Rejected, Consequences, Context, Decision, Implementation Map, Negative, Positive (+2 more)

### Community 280 - "ADR-0023: Workspace-scoped slash commands, cross-channel"
Cohesion: 0.20
Nodes (9): Adapter integration, ADR-0023: Workspace-scoped slash commands, cross-channel, Alternatives considered, Consequences, Context, Decision, Dispatch flow, Registration order (+1 more)

### Community 281 - "02 — Code Readability & Writing Standards"
Cohesion: 0.20
Nodes (9): 02 — Code Readability & Writing Standards, 1. Naming, 2. Function design and complexity, 3. Duplication, 4. Comments, 5. Magic numbers / hard-coded values, 6. Coding conventions and style compliance, 7. Technically correct but hard to maintain — examples (+1 more)

### Community 282 - "03 — Architecture & Maintainability"
Cohesion: 0.20
Nodes (9): 03 — Architecture & Maintainability, 1. Coupling and cohesion, 2. Responsibility boundaries, 3. Circular dependencies, 4. Abstraction quality, 5. God modules / modules with too many responsibilities, 6. Components difficult to test independently, 7. Extensibility (+1 more)

### Community 283 - "05 — AI Agent-Specific Code Quality"
Cohesion: 0.20
Nodes (9): 05 — AI Agent-Specific Code Quality, 1. Agent runtime (`packages/agents`), 2. LLM integration (`packages/models`), 3. Tool execution (`packages/tools`, `harness`, `integrations`), 4. Memory and context (`packages/memory`), 5. Skills (`packages/skills`, `learning`), 6. Plugins / integrations (MCP, A2A), 7. Channels (`packages/channels`) (+1 more)

### Community 284 - "06 — Error Handling & Reliability"
Cohesion: 0.20
Nodes (9): 06 — Error Handling & Reliability, 1. Patterns observed, 2. Propagation and traceability, 3. Retryable vs non-retryable, 4. Timeouts, retry limits, backoff, 5. Recovery after partial failure, 6. Failure isolation across components, 7. Duplicate side effects (+1 more)

### Community 285 - "07 — Security, Configuration & Dependencies"
Cohesion: 0.20
Nodes (9): 07 — Security, Configuration & Dependencies, 1. Security boundaries, 2. Configuration, 3. Input validation, 4. Dependencies (`pnpm audit --prod`, executed 2026-10-24), 5. Secret management, 6. Unsafe dynamic behaviour, 7. Confirmed vs potential (+1 more)

### Community 286 - "03 — Refactoring and Rewrites"
Cohesion: 0.20
Nodes (9): 03 — Refactoring and Rewrites, 1. Inventory, 2.1 Agent runtime + tool round (L4/L5), 2.2 Skill condition evaluator (L5), 2.3 Process sandbox (L4), 2.4 Socket channel lifecycle (L4, Slack/Discord only), 2. L4/L5 changes — design records, 3. Refactors without behaviour change (+1 more)

### Community 287 - "Roadmap"
Cohesion: 0.22
Nodes (6): drain(), HISTORY, OK, provider(), registry(), SESSION

### Community 288 - "Roadmap"
Cohesion: 0.20
Nodes (10): 1. Current capabilities, 2. Priority gaps, 3. Not verified (needs live infrastructure), 4. Planned enhancements (plan of record), 5. Owner decisions pending, 6. Dependencies, P0: security and correctness, P1: reliability and interoperability (+2 more)

### Community 291 - "slash-command.port.ts"
Cohesion: 0.21
Nodes (3): SessionStore, resetSession(), applySlashUpdate()

### Community 292 - "automation.schema.ts"
Cohesion: 0.20
Nodes (8): AutomationAction, automationActionSchema, AutomationDefinition, automationDefinitionSchema, automationRetrySchema, automationSpecSchema, AutomationTrigger, automationTriggerSchema

### Community 294 - "tsconfig.json"
Cohesion: 0.20
Nodes (9): compilerOptions, outDir, rootDir, exclude, extends, include, src/**/*, src/**/*.spec.ts (+1 more)

### Community 295 - "devDependencies"
Cohesion: 0.20
Nodes (9): devDependencies, @anvio/harness, @anvio/hooks, @anvio/skills, @anvio/soul-gate, @anvio/harness, @anvio/hooks, @anvio/skills (+1 more)

### Community 296 - "MatrixController"
Cohesion: 0.33
Nodes (5): Body, Post, Query, Req, Res

### Community 297 - "devDependencies"
Cohesion: 0.22
Nodes (9): devDependencies, tsx, typescript, vitest, yaml, tsx, typescript, vitest (+1 more)

### Community 298 - "tsconfig.json"
Cohesion: 0.22
Nodes (8): compilerOptions, outDir, rootDir, extends, include, src/**/*, ../../tsconfig.base.json, references

### Community 299 - "tsconfig.json"
Cohesion: 0.22
Nodes (8): compilerOptions, outDir, rootDir, extends, include, src/**/*, ../../tsconfig.base.json, references

### Community 300 - "tsconfig.json"
Cohesion: 0.22
Nodes (8): compilerOptions, outDir, rootDir, extends, include, src/**/*, ../../tsconfig.base.json, references

### Community 301 - "Added"
Cohesion: 0.22
Nodes (9): [1.3.0] - 2026-06-19, Added, Authoring & workspace (Phase J), Automation & workflows, Changed, Documentation, Learning & memory, Runtime (+1 more)

### Community 302 - "ADR-0013: Model Gateway — evolve `packages/models` instead of greenfield rewrite"
Cohesion: 0.24
Nodes (11): decideToolCall(), escapeRegex(), LayeredPolicy, matches(), matchesTool(), mergeToolPolicies(), POLICY_LAYER_ORDER, PolicyDecision (+3 more)

### Community 303 - "ADR-0024: Complete the slash-command surface — introspection, session control, per-thread overrides"
Cohesion: 0.22
Nodes (9): ADR-0024: Complete the slash-command surface — introspection, session control, per-thread overrides, Alternatives considered, Command surface (v2.2.0), Consequences, Context, Decision, Deferred (ADR-0025), What we deliberately do NOT do (+1 more)

### Community 304 - "02 — Agent Brain & Reasoning Loop"
Cohesion: 0.22
Nodes (9): 02 — Agent Brain & Reasoning Loop, 1. Anatomi loop, 2. Reasoning & planning, 3. Agent state, 4. Context & memory, 5. Tabel perbandingan kapabilitas, 6. Kesimpulan: agent runtime otonom atau LLM wrapper?, Fakta implementasi (+1 more)

### Community 305 - "03 — Perbandingan dengan Hermes Agent, OpenClaw, Orca"
Cohesion: 0.22
Nodes (9): 03 — Perbandingan dengan Hermes Agent, OpenClaw, Orca, 1. Versi referensi & sumber, 2. Ringkasan tiap referensi (hanya yang relevan), 3. Matriks perbandingan 14 dimensi, 4. Di mana Anvio setara atau lebih baik, 5. Area yang **tidak** direkomendasikan untuk diadopsi hanya demi paritas, Hermes Agent, OpenClaw (+1 more)

### Community 306 - "05 — ACP (Agent Client Protocol) Compatibility"
Cohesion: 0.22
Nodes (9): 05 — ACP (Agent Client Protocol) Compatibility, 1. Spesifikasi yang dipakai sebagai acuan, 2. Implementasi Anvio, 3. Klasifikasi, 4. Protocol compliance per item, 5. Masalah tambahan pada implementasi saat ini, 6. Komponen adapter yang dibutuhkan, 7. Arsitektur integrasi yang direkomendasikan (+1 more)

### Community 307 - "02 — Planning & Future Task Continuation"
Cohesion: 0.22
Nodes (8): 02 — Planning & Future Task Continuation, 1. Komponen yang ada, 2. Kapabilitas planning, 3. Future planning, 4. State machine aktual, 5. Strategi planning: rekomendasi, 6. Arsitektur yang diusulkan, Temuan

### Community 308 - "08 — Prioritized Implementation Roadmap"
Cohesion: 0.22
Nodes (9): 08 — Prioritized Implementation Roadmap, Keputusan yang perlu dari pemilik proyek, M1 — Hotfix keamanan & integritas data (semua S/M, independen), M2 — Fondasi eksekusi, M3 — Reliabilitas channel & tool, M4 — Kemampuan, M5 — Learning terukur, Milestone (+1 more)

### Community 309 - "04 — Node.js Runtime Best Practices"
Cohesion: 0.22
Nodes (8): 04 — Node.js Runtime Best Practices, 1. Async / await and promise handling, 2. Cancellation, timeouts, retries, 3. Event loop and performance, 4. Timers, listeners, memory leaks, 5. Resource lifecycle and graceful shutdown, 6. Type safety, 7. Node.js-specific risks — ranked

### Community 310 - "00 — Remediation Summary"
Cohesion: 0.22
Nodes (8): 00 — Remediation Summary, Findings addressed, Major changes, Readiness, Remaining issues (highlights), Reports, Scores, Verification summary

### Community 311 - "07 — Change Inventory"
Cohesion: 0.22
Nodes (8): 07 — Change Inventory, Configuration changes, Dependencies, Files created, Files deleted, Files modified (source and config), Public API changes, Storage / persistence migrations

### Community 312 - "Subsystem inventory"
Cohesion: 0.22
Nodes (8): 01 — System Verification: What Is Implemented and How It Was Checked, Advanced Agent OS, Apps, Connectivity, Method, Observations that are not defects, Runtime engine, Subsystem inventory

### Community 313 - "Getting started"
Cohesion: 0.22
Nodes (9): 1. Install, 2. First run, 3. Configure a model (optional), 4. Run and verify, 5. Start the gateway (optional), Getting started, How a turn runs, Next steps (+1 more)

### Community 314 - "tsconfig.json"
Cohesion: 0.22
Nodes (8): compilerOptions, outDir, rootDir, extends, include, src/**/*, ../../tsconfig.base.json, references

### Community 315 - "tsconfig.json"
Cohesion: 0.22
Nodes (8): compilerOptions, outDir, rootDir, extends, include, src/**/*, ../../tsconfig.base.json, references

### Community 316 - "DelegationProgressTracker"
Cohesion: 0.21
Nodes (13): p(), chromePath(), [cmd, arg], esc(), extract(), frame(), INDEX, markdownFiles() (+5 more)

### Community 317 - "tsconfig.json"
Cohesion: 0.22
Nodes (8): compilerOptions, outDir, rootDir, extends, include, src/**/*, ../../tsconfig.base.json, references

### Community 318 - "tsconfig.json"
Cohesion: 0.22
Nodes (8): compilerOptions, outDir, rootDir, extends, include, src/**/*, ../../tsconfig.base.json, references

### Community 319 - "tsconfig.json"
Cohesion: 0.22
Nodes (8): compilerOptions, outDir, rootDir, extends, include, src/**/*, ../../tsconfig.base.json, references

### Community 320 - "tsconfig.json"
Cohesion: 0.22
Nodes (8): compilerOptions, outDir, rootDir, extends, include, src/**/*, ../../tsconfig.base.json, references

### Community 321 - "tsconfig.json"
Cohesion: 0.22
Nodes (8): compilerOptions, outDir, rootDir, extends, include, src/**/*, ../../tsconfig.base.json, references

### Community 322 - "tsconfig.json"
Cohesion: 0.22
Nodes (8): compilerOptions, outDir, rootDir, extends, include, src/**/*, ../../tsconfig.base.json, references

### Community 323 - "hook.schema.ts"
Cohesion: 0.15
Nodes (11): 03 — Plugin System Architecture, 1. Kesimpulan, 2. Penilaian kapabilitas plugin manager, 3. Mengapa ini penting, 4. Perbandingan referensi, 04 — Plugin Installation & Lifecycle, 1. Sepuluh skenario instalasi, 2. Lifecycle aktual (MCP, satu-satunya yang hot) (+3 more)

### Community 324 - "tsconfig.json"
Cohesion: 0.22
Nodes (8): compilerOptions, outDir, rootDir, extends, include, src/**/*, ../../tsconfig.base.json, references

### Community 325 - "tsconfig.json"
Cohesion: 0.22
Nodes (8): compilerOptions, outDir, rootDir, extends, include, src/**/*, ../../tsconfig.base.json, references

### Community 326 - "tsconfig.json"
Cohesion: 0.22
Nodes (8): compilerOptions, outDir, rootDir, extends, include, src/**/*, ../../tsconfig.base.json, references

### Community 327 - "tsconfig.json"
Cohesion: 0.22
Nodes (8): compilerOptions, outDir, rootDir, extends, include, src/**/*, ../../tsconfig.base.json, references

### Community 328 - "tsconfig.json"
Cohesion: 0.22
Nodes (8): compilerOptions, outDir, rootDir, extends, include, src/**/*, ../../tsconfig.base.json, references

### Community 329 - "tsconfig.json"
Cohesion: 0.22
Nodes (8): compilerOptions, outDir, rootDir, extends, include, src/**/*, ../../tsconfig.base.json, references

### Community 330 - "tsconfig.json"
Cohesion: 0.22
Nodes (8): compilerOptions, outDir, rootDir, extends, include, src/**/*, ../../tsconfig.base.json, references

### Community 331 - "tsconfig.json"
Cohesion: 0.22
Nodes (8): compilerOptions, outDir, rootDir, extends, include, src/**/*, ../../tsconfig.base.json, references

### Community 332 - "SessionSummarizer"
Cohesion: 0.08
Nodes (12): ChannelSessionBridge, ChannelSessionBridgeDefaults, MattermostChannel, MattermostChannelOptions, MattermostPost, MattermostWebSocketEvent, threadKey(), SimulatedChannel (+4 more)

### Community 334 - "tsconfig.json"
Cohesion: 0.22
Nodes (8): compilerOptions, outDir, rootDir, extends, include, src/**/*, ../../tsconfig.base.json, references

### Community 335 - "tsconfig.json"
Cohesion: 0.22
Nodes (8): compilerOptions, outDir, rootDir, extends, include, src/**/*, ../../tsconfig.base.json, references

### Community 336 - "tsconfig.json"
Cohesion: 0.22
Nodes (8): compilerOptions, outDir, rootDir, extends, include, src/**/*, ../../tsconfig.base.json, references

### Community 337 - "package.json"
Cohesion: 0.25
Nodes (8): exports, import, main, name, private, type, types, version

### Community 338 - "delegation-depth.ts"
Cohesion: 0.39
Nodes (6): currentDelegationDepth(), delegationDepth, DelegationDepthError, resolveMaxDelegationDepth(), delegateForever(), withDelegationDepth()

### Community 339 - "tsconfig.json"
Cohesion: 0.22
Nodes (8): compilerOptions, outDir, rootDir, extends, include, src/**/*, ../../tsconfig.base.json, references

### Community 340 - "tsconfig.json"
Cohesion: 0.22
Nodes (8): compilerOptions, outDir, rootDir, extends, include, src/**/*, ../../tsconfig.base.json, references

### Community 341 - "tsconfig.json"
Cohesion: 0.22
Nodes (8): compilerOptions, outDir, rootDir, extends, include, src/**/*, ../../tsconfig.base.json, references

### Community 342 - "tsconfig.json"
Cohesion: 0.22
Nodes (8): compilerOptions, outDir, rootDir, extends, include, src/**/*, ../../tsconfig.base.json, references

### Community 343 - "tsconfig.json"
Cohesion: 0.22
Nodes (8): compilerOptions, outDir, rootDir, extends, include, src/**/*, ../../tsconfig.base.json, references

### Community 344 - "tsconfig.json"
Cohesion: 0.22
Nodes (8): compilerOptions, outDir, rootDir, extends, include, src/**/*, ../../tsconfig.base.json, references

### Community 345 - "tsconfig.json"
Cohesion: 0.22
Nodes (8): compilerOptions, outDir, rootDir, extends, include, src/**/*, ../../tsconfig.base.json, references

### Community 346 - "tsconfig.json"
Cohesion: 0.22
Nodes (8): compilerOptions, outDir, rootDir, extends, include, src/**/*, ../../tsconfig.base.json, references

### Community 348 - "Added"
Cohesion: 0.25
Nodes (8): [1.2.0] - 2026-06-19, Added, Changed, CLI & workspace (U19), Core schemas, Multi-model providers, Platform (Phase E), Tests

### Community 349 - "[2.0.0] - 2026-08-23"
Cohesion: 0.25
Nodes (8): [2.0.0] - 2026-08-23, Added, ⚠️ Breaking changes, Changed, Docs, Fixed, Known gaps, Tests

### Community 350 - "[2.2.0] - 2026-09-01"
Cohesion: 0.25
Nodes (8): [2.2.0] - 2026-09-01, Added — debug + feedback, Added — introspection, Added — per-thread overrides (the headline), Added — session control, Changed, Deferred to ADR-0025, Tests

### Community 351 - "Observability"
Cohesion: 0.29
Nodes (7): 03 — Concurrency and Performance, Before and after PR-18 (session lookup by thread), LOAD-01: N sessions × M turns (after all fixes), LOAD-02 … LOAD-04: concurrency behaviour, Not covered, Reading the numbers, Setup

### Community 352 - "Advanced Agent OS — Overview"
Cohesion: 0.25
Nodes (8): Advanced Agent OS — Overview, CLI Surface, Design Principles (Mandatory), Feature Index, Layered Delivery, Non-Goals, Relationship to Existing Concepts, System Map

### Community 353 - "Channel Harness (Phase G)"
Cohesion: 0.25
Nodes (8): Architecture, Channel Harness (Phase G), CLI, Enable Harness, Packages, Related, SOUL.md Authoring, What It Does

### Community 354 - "MCP setup guide"
Cohesion: 0.22
Nodes (9): First-call approval, Harness MCP-only surface, MCP setup guide, Per-server tool allowlist, Presets, Quick start, Servers that need a login, servers.yaml structure (+1 more)

### Community 355 - "ADR 0032: Channel-Agnostic Engagement State and `/1on1` Thread Lock"
Cohesion: 0.29
Nodes (7): ADR 0032: Channel-Agnostic Engagement State and `/1on1` Thread Lock, Alternatives considered, Consequences, Context, Decision, Reconciliation note (2026-10-25), Status

### Community 356 - "04 — Automatic Skill Creation & Update Lifecycle"
Cohesion: 0.25
Nodes (8): 04 — Automatic Skill Creation & Update Lifecycle, 1. Arsitektur skill saat ini, 2. Pembuatan skill otomatis — 10 langkah, 3. Update skill otomatis, 4. Temuan, 5. Evaluasi arsitektur kandidat, 6. Metrik evaluasi, 7. Rencana bertahap

### Community 357 - "00-executive-summary.md"
Cohesion: 0.18
Nodes (7): 00 — Executive Summary (Phase 4: Slaude Comparison), Jawaban 15 pertanyaan, Ringkasan satu kalimat, 10 — Deployment & Reliability, Penilaian, Yang relevan untuk Anvio, 11 — Architecture Gap Matrix

### Community 358 - "03 — Soul & Persona Comparison"
Cohesion: 0.25
Nodes (7): 03 — Soul & Persona Comparison, 1. Arsitektur dua lapis Slaude, 2. Anvio (status setelah PR #112), 3. Perbandingan, 4. Kebutuhan Anvio, Batas kepercayaan model vs aplikasi, Data terstruktur (SoulData)

### Community 359 - "01 — Repository Architecture Map"
Cohesion: 0.25
Nodes (7): 01 — Repository Architecture Map, 1. Repository structure, 2. Component inventory and status, 3. Dependency relationships (from package.json), 4. Agent execution lifecycle (as implemented), 5. Architectural boundaries identified, 6. Mermaid diagram

### Community 360 - "02 — Architecture Changes"
Cohesion: 0.25
Nodes (7): 02 — Architecture Changes, 1. Before / after — turn execution path, 2. New shared primitives (`@anvio/core`, no new dependencies), 3. Module boundary changes, 4. Dependency changes, 5. Major design decisions, 6. Compatibility considerations

### Community 361 - "04 — Regression & Test Results"
Cohesion: 0.25
Nodes (7): 04 — Regression & Test Results, Baseline (before changes), Compatibility checks performed, Existing failures / new regressions, Final run (after changes), Remaining coverage gaps, Tests added (157)

### Community 362 - "Phase L6 — Runtime Learning & LLM Skill Evolution (2026)"
Cohesion: 0.50
Nodes (4): [2.8.1] - 2026-10-03, Dependencies, Fixed, Known limitations

### Community 363 - "Phase P6 — OpenAI native tools, memory recall, strict harness"
Cohesion: 0.17
Nodes (11): InstalledPlugin, installedPluginSchema, pluginLedgerSchema, PluginManifest, pluginManifestSchema, pluginMcpFileSchema, PluginMcpServer, pluginMcpServerSchema (+3 more)

### Community 364 - "Hermes vNext — Master Implementation Blueprint"
Cohesion: 0.25
Nodes (8): 0. Shared Conventions (apply to every epic), 10.1 Purpose & Current Gap, 10.2 Target Architecture, 10.3–10.4 Flows & Cross-cutting, 10.5 Delivery, Epic 10 — SDK, Hermes vNext — Master Implementation Blueprint, Quality Requirements Rollup (WHY, per program outcome)

### Community 365 - "Environment variables"
Cohesion: 0.25
Nodes (8): Channels, Core platform, Environment variables, Gateway and API, Memory, observability, infrastructure, Model providers, Secrets at rest, Tools and sandbox

### Community 366 - "MCP reference"
Cohesion: 0.20
Nodes (10): Capabilities used, Configuration — `workspace/mcp/servers.yaml`, In-process server for the Claude Code runtime, Managing servers, MCP reference, OAuth, Permissions and safety, Related (+2 more)

### Community 367 - "artifact-store.port.ts"
Cohesion: 0.08
Nodes (23): AgentInbox, ApprovalRequest, ArtifactStore, CreateArtifactInput, SessionSearchHit, StoredSession, ADR-0041, latestSessions() (+15 more)

### Community 368 - "SkillRegistry"
Cohesion: 0.40
Nodes (5): cmdLearning(), cmdSkill(), cmdTools(), GbrainOptions, ADR-0035

### Community 369 - "tool.port.ts"
Cohesion: 0.25
Nodes (4): ToolAuditLogger, ToolExecutionInput, ToolExecutionResult, ToolExecutor

### Community 370 - "knowledge.schema.ts"
Cohesion: 0.25
Nodes (5): KnowledgeBaseDefinition, knowledgeBaseDefinitionSchema, knowledgeBaseSpecSchema, KnowledgeManifest, knowledgeManifestSchema

### Community 372 - "PostgresLongTermMemory"
Cohesion: 0.60
Nodes (4): drain(), handleMessage(), send(), TOOLS

### Community 374 - "MemoryNudgeEngine"
Cohesion: 0.36
Nodes (4): FACT_PATTERNS, MemoryNudgeEngine, normalizeFact(), ADR-0041

### Community 375 - "slash-commands.ts"
Cohesion: 0.27
Nodes (8): createSlashCommandRegistry(), cut(), describePromoteAll(), rollbackSkill(), shorten(), SlashCommandFactoryOptions, baseCtx, ADR-0023

### Community 376 - "DockerRuntimeProvider"
Cohesion: 0.50
Nodes (4): [2.17.0] - 2026-12-24, Added, ⚠️ Behaviour changes, Fixed

### Community 377 - "ComposableSkillRegistry"
Cohesion: 0.33
Nodes (3): SkillChange, SkillLedgerPort, ADR-0041

### Community 378 - "homeassistant-tools.ts"
Cohesion: 0.22
Nodes (6): MemoryBlocks, MemoryBlocksInput, renderBlock(), Snapshot, TITLES, ADR-0041

### Community 379 - "workspace-tools.ts"
Cohesion: 0.50
Nodes (6): searchFiles(), CodePipelineStep, globFiles(), globToRegExp(), grepSearch(), walkFiles()

### Community 380 - "AgentsController"
Cohesion: 0.25
Nodes (5): AgentsController, Controller, Get, Inject, Param

### Community 381 - "package.json"
Cohesion: 0.29
Nodes (6): bin, anvio, name, private, type, version

### Community 382 - "scripts"
Cohesion: 0.29
Nodes (7): scripts, build, clean, dev, lint, test, typecheck

### Community 383 - "skills.ts"
Cohesion: 0.50
Nodes (4): [2.2.1] - 2026-09-01, Added, Docs, Notes

### Community 385 - "Unified Gateway (Hermes-style)"
Cohesion: 0.29
Nodes (7): Migration from worker + API, OpenAI Realtime STT, Related, SQLite sessions (Hermes `state.db`), Start, Unified Gateway (Hermes-style), What runs in one process

### Community 386 - "ADR 0007: Local-First File-First Architecture"
Cohesion: 0.07
Nodes (24): ADR 0001: Technology Stack, Alternatives, Decision, Rationale, Reconciliation note (2026-10-25), ADR 0003: PostgreSQL + Drizzle, Decision, Rationale (+16 more)

### Community 387 - "ADR 0033: End-to-End Gateway Simulator Without Live Channels"
Cohesion: 0.29
Nodes (7): ADR 0033: End-to-End Gateway Simulator Without Live Channels, Alternatives considered, Consequences, Context, Decision, Reconciliation note (2026-10-25), Status

### Community 388 - "ADR 0034: Remote Tool Execution on the User's Machine over a Tailnet"
Cohesion: 0.29
Nodes (7): ADR 0034: Remote Tool Execution on the User's Machine over a Tailnet, Alternatives considered, Consequences, Context, Decision, Reconciliation note (2026-10-25), Status

### Community 389 - "ADR 0035: gbrain Episodic Timeline and Learning-Loop Consolidation"
Cohesion: 0.29
Nodes (7): ADR 0035: gbrain Episodic Timeline and Learning-Loop Consolidation, Alternatives considered, Consequences, Context, Decision, Reconciliation note (2026-10-25), Status

### Community 390 - "01 — Arsitektur Aktual (Codebase-first)"
Cohesion: 0.29
Nodes (7): 01 — Arsitektur Aktual (Codebase-first), 1. Lapisan & dependency rule, 2. Diagram komponen, 3. Runtime bootstrap, 4. Jalur eksekusi yang ditrace (User Request → Response), 5. Dua sumber kebenaran untuk history, 6. Subsistem yang diinspeksi dan statusnya

### Community 391 - "07 — Multi-Agent & Orchestration"
Cohesion: 0.29
Nodes (6): 07 — Multi-Agent & Orchestration, 1. Mekanisme yang ada, 2. Penilaian kapabilitas, 3. Temuan, 4. Genuine orchestration vs konfigurasi multi-agent, 5. Perbandingan

### Community 392 - "08 — Runtime Reliability & Security"
Cohesion: 0.29
Nodes (7): 08 — Runtime Reliability & Security, 1. Reliability, 2.1 Temuan, 2.2 Kontrol yang sudah baik, 2.3 Tabel kontrol keamanan, 2. Security, 3. Risiko deployment produksi (urutan)

### Community 393 - "12 — Validation Results & Scorecard"
Cohesion: 0.29
Nodes (7): 12 — Validation Results & Scorecard, 1. Apa yang dieksekusi, 2. 16 skenario wajib, 3. Scenario yang tidak dijalankan & rencana reproduksi, 4. Kode probe, 5. Scorecard, Kriteria

### Community 394 - "01 — A2A Protocol Compliance"
Cohesion: 0.29
Nodes (7): 01 — A2A Protocol Compliance, 1. Referensi & versi, 2. Arsitektur, 3. Kepatuhan server, 4. Kepatuhan klien, 5. Temuan, 6. Klasifikasi

### Community 395 - "01 — Analisis Arsitektur Slaude"
Cohesion: 0.29
Nodes (6): 01 — Analisis Arsitektur Slaude, 1. Identitas yang diaudit, 2. Lingkup produk, 3. Peta komponen (dari source), 4. Alur turn (mode gateway + node), 5. Yang SDK sediakan vs yang Slaude bangun

### Community 396 - "11 — Verification Results"
Cohesion: 0.29
Nodes (6): 11 — Verification Results, Checks not executed, Commands executed, Coverage of manual inspection, Final quality gate (self-check), Verification gaps that affect conclusions

### Community 397 - "05 — Remaining Issues, Blockers and Accepted Risks"
Cohesion: 0.10
Nodes (16): Anvio Desktop (P14 scaffold), Build (future), Env, 05 — Remaining Issues, Blockers and Accepted Risks, Accepted risks (documented, not fixed), Blocked (need a decision or a dedicated change), Needs approval (contract changes I did not make), Not verified (+8 more)

### Community 398 - "Phase P3 — Tools, slaude import & scheduled learning (2026)"
Cohesion: 0.33
Nodes (6): 05 — A2A Plugin Integration, 1. Dapatkah A2A diinstal/dikelola sebagai plugin tanpa mengubah core?, 2. Kapabilitas yang ditanyakan, 3. A2A extension ≠ plugin, 4. Desain yang disarankan, 5. Acceptance criteria

### Community 399 - "Phase P4 — Native tool_use & expanded gateway (2026)"
Cohesion: 0.31
Nodes (8): cmdConnect(), cmdHarness(), cmdSetupToken(), cmdSoul(), GbrainOptions, openConnectBroker(), runSoul(), ADR-0033

### Community 400 - "Phase P5 — Multi-channel approval loop (2026)"
Cohesion: 0.40
Nodes (5): [2.12.0] - 2026-11-29, ⚠️ Breaking changes, Fixed, Known limitations, Security

### Community 401 - "Phase P7 — Gemini native tools + MCP agent runtime"
Cohesion: 0.40
Nodes (5): 09 — Architecture Recommendations, 1. Penilaian kandidat dari brief, 2. Arsitektur target (adapter-based), 3. Perubahan minimal, berurutan, Kontrak plugin minimal

### Community 402 - "Phase P9 — Token usage, MCP reconnect, SMTP, Teams cards"
Cohesion: 0.50
Nodes (4): Codebase, Not reported here, Platform surface, Project metrics

### Community 403 - "Phase P11b — Hermes tool parity expansion"
Cohesion: 0.50
Nodes (4): [2.11.1] - 2026-11-08, Added, Changed, Security

### Community 404 - "5-Minute Quick Start"
Cohesion: 0.50
Nodes (4): [2.13.0] - 2026-11-30, Added, Changed, Performance

### Community 405 - "CLI Reference"
Cohesion: 0.33
Nodes (6): [2.15.0] - 2026-12-23, Added, ⚠️ Behaviour changes, Documentation, Fixed, Known limitations

### Community 406 - "Project Management Artifacts"
Cohesion: 0.29
Nodes (7): ADRs to write (numbered continuation of v1's series), Product backlog (post-2.0 candidates, unscheduled), Project Management Artifacts, RFC list (design-before-build items needing team input), Sprint & release cadence, Team recommendation (steady state), Technical debt backlog (v1 items that must not port)

### Community 407 - "runtime-stream-failure.spec.ts"
Cohesion: 0.50
Nodes (4): [2.14.3] - 2026-12-21, Fixed, Fixed, Fixed

### Community 408 - "LocalAgentInbox"
Cohesion: 0.50
Nodes (4): [2.7.0] - 2026-10-02, Added, Fixed, Known limitations

### Community 409 - "MatrixChannel"
Cohesion: 0.40
Nodes (5): CLI, OpenAI Realtime STT (v1.20), Pipeline, Related, Voice Mode (Phase I → v1.20)

### Community 410 - "fs-paths.ts"
Cohesion: 0.62
Nodes (5): isInside(), realpathOfNearestExisting(), realpathOrSelf(), resolveInsideRoot(), resolveRealInsideRoot()

### Community 411 - "AgentInbox"
Cohesion: 0.50
Nodes (4): [2.9.0] - 2026-10-04, Added, Changed, Known limitations

### Community 412 - "code-execution.port.ts"
Cohesion: 0.29
Nodes (5): CodeExecutionRequest, CodeExecutionResult, CodeExecutor, CodeRuntime, ExecutionAuditRecord

### Community 413 - "exec-target.port.ts"
Cohesion: 0.13
Nodes (11): ExecOptions, ExecResult, ExecTarget, RemoteErrorCode, RemoteExecError, ADR-0034, fail(), HOST_ONLY_TOOLS (+3 more)

### Community 415 - "approver-matcher.ts"
Cohesion: 0.50
Nodes (4): 09 — Gap Analysis, 1. Register gap, 2. Peta per dimensi (14), 3. Yang **bukan** gap (sengaja tidak direkomendasikan)

### Community 416 - "FilesystemShortTermMemory"
Cohesion: 0.67
Nodes (3): [1.10.0] - 2026-06-19, Added, Docs

### Community 417 - "devDependencies"
Cohesion: 0.29
Nodes (7): devDependencies, @types/ws, typescript, vitest, @types/ws, typescript, vitest

### Community 418 - "remote-keys.ts"
Cohesion: 0.10
Nodes (25): buildClaudeCodeAgentEnv(), extractOAuthTokenFromSetupOutput(), parseClaudeCodeConnectionPayload(), runClaudeSetupToken(), ClaudeCodeModelProvider, ClaudeCodeModelProviderOptions, request, toPrompt() (+17 more)

### Community 420 - "MetricsController"
Cohesion: 0.33
Nodes (4): MetricsController, Controller, Get, Header

### Community 421 - "ToolsController"
Cohesion: 0.29
Nodes (4): ToolsController, Controller, Get, Inject

### Community 422 - "[1.25.1] - 2026-08-12"
Cohesion: 0.33
Nodes (6): [1.25.1] - 2026-08-12, Added, Docs, Fixed, Security, Tests

### Community 423 - "[1.26.0] - 2026-08-12"
Cohesion: 0.33
Nodes (6): [1.26.0] - 2026-08-12, Added, Changed, Deferred, Docs, Tests

### Community 424 - "Added"
Cohesion: 0.33
Nodes (6): [1.4.0] - 2026-06-19, Added, Changed, Learning & memory, Runtime & editor integration, Tooling

### Community 425 - "[2.11.0] - 2026-10-26"
Cohesion: 0.33
Nodes (6): [2.11.0] - 2026-10-26, Added, Changed, Fixed, Known issues, Security

### Community 426 - "Workflow Engine (Phase I)"
Cohesion: 0.29
Nodes (6): Blueprint Integration, CLI, DAG Semantics, Events, Layout, Workflow Engine (Phase I)

### Community 427 - "Workspace Artifacts — MD-first (Phase J)"
Cohesion: 0.10
Nodes (17): Examples, Learning loop drafts, Loader precedence, What stays YAML, What uses Markdown, Workspace Artifacts — MD-first (Phase J), Authoring checklist, CLI flow (+9 more)

### Community 428 - "Observability — Langfuse + OpenTelemetry"
Cohesion: 0.33
Nodes (6): Dashboard checklist, Langfuse self-hosted, Local dev stack (optional), Observability — Langfuse + OpenTelemetry, OTLP export (built-in), What gets traced

### Community 429 - "Workflow → Skill pattern"
Cohesion: 0.22
Nodes (9): Behaviour changes, Goal, Known limits, Open decisions, Reliability and security plan (December 2026), Stage 1: A2A and secrets (done), Stage 2: reliability and approvals (done), Stage 3: backlog cleanup (done) (+1 more)

### Community 430 - "07 — Backlog Terpadu (Phase 1 + Phase 2)"
Cohesion: 0.33
Nodes (6): 07 — Backlog Terpadu (Phase 1 + Phase 2), P0, P1, P2, P3, Urutan implementasi (dependency-aware)

### Community 431 - "00 — Rekonsiliasi Temuan Phase 1 & Phase 2"
Cohesion: 0.33
Nodes (6): 00 — Rekonsiliasi Temuan Phase 1 & Phase 2, 1. Status ringkas, 2. Phase 2 — verifikasi M1 (PR #112), 3. Phase 1 — revalidasi area yang relevan dengan Phase 3, 4. Pekerjaan tersisa yang relevan Phase 3, Koreksi — klien MCP stdio tidak dapat berbicara dengan server MCP standar

### Community 432 - "06 — Plugin Security & Isolation"
Cohesion: 0.33
Nodes (6): 06 — Plugin Security & Isolation, 1. Kontrol, 2. Temuan spesifik, 3. Apa yang dapat dilakukan plugin/MCP berbahaya hari ini, 4. Kontrol yang direkomendasikan (urut prioritas), 5. Persetujuan yang disarankan

### Community 433 - "07 — Skills & Knowledge Comparison"
Cohesion: 0.33
Nodes (5): 07 — Skills & Knowledge Comparison, 1. Skills, 2. Knowledge base, 3. Rekomendasi, Pembuatan/pembaruan otomatis

### Community 434 - "06 — Final Quality Review"
Cohesion: 0.33
Nodes (5): 06 — Final Quality Review, Readiness assessment, Scores, Verification limitations, Weighted overall

### Community 435 - "Phase P1 — Channel Harness & Contextual Connections (2026)"
Cohesion: 0.67
Nodes (3): [1.15.0] - 2026-06-19, Added, Docs

### Community 437 - "Phase P11c — Hermes depth tools"
Cohesion: 0.67
Nodes (3): [1.12.0] - 2026-06-19, Added, Docs

### Community 438 - "Phase P11d — Platform integrations & Hermes niche tools"
Cohesion: 0.50
Nodes (4): [2.18.0] - 2026-12-24, Added, ⚠️ Behaviour changes, Fixed

### Community 440 - "Hermes + slaude Parity Audit"
Cohesion: 0.22
Nodes (7): hookBindingSchema, HookEventName, hookEventNameSchema, HookHandler, hookHandlerSchema, HookRegistry, hookRegistrySchema

### Community 441 - "Epic 1 — Runtime Engine"
Cohesion: 0.33
Nodes (6): 1.1 Purpose & Current Gap, 1.2 Target Architecture, 1.3 Flows, 1.4 Cross-cutting, 1.5 Delivery, Epic 1 — Runtime Engine

### Community 442 - "Epic 2 — Prompt Engine"
Cohesion: 0.33
Nodes (6): 2.1 Purpose & Current Gap, 2.2 Target Architecture, 2.3 Flows, 2.4 Cross-cutting, 2.5 Delivery, Epic 2 — Prompt Engine

### Community 443 - "Epic 3 — Memory Engine"
Cohesion: 0.33
Nodes (6): 3.1 Purpose & Current Gap, 3.2 Target Architecture, 3.3 Flows, 3.4 Cross-cutting, 3.5 Delivery, Epic 3 — Memory Engine

### Community 444 - "Epic 4 — Knowledge Engine"
Cohesion: 0.33
Nodes (6): 4.1 Purpose & Current Gap, 4.2 Target Architecture, 4.3 Flows, 4.4 Cross-cutting, 4.5 Delivery, Epic 4 — Knowledge Engine

### Community 445 - "Epic 5 — Tool Engine"
Cohesion: 0.33
Nodes (6): 5.1 Purpose & Current Gap, 5.2 Target Architecture, 5.3 Flows, 5.4 Cross-cutting, 5.5 Delivery, Epic 5 — Tool Engine

### Community 446 - "Epic 6 — MCP Gateway"
Cohesion: 0.33
Nodes (6): 6.1 Purpose & Current Gap, 6.2 Target Architecture, 6.3 Flows, 6.4 Cross-cutting, 6.5 Delivery, Epic 6 — MCP Gateway

### Community 447 - "Epic 7 — Planner Engine"
Cohesion: 0.33
Nodes (6): 7.1 Purpose & Current Gap, 7.2 Target Architecture, 7.3 Flows, 7.4 Cross-cutting, 7.5 Delivery, Epic 7 — Planner Engine

### Community 448 - "Epic 8 — Evaluation Framework"
Cohesion: 0.33
Nodes (6): 8.1 Purpose & Current Gap, 8.2 Target Architecture, 8.3 Flows, 8.4 Cross-cutting, 8.5 Delivery, Epic 8 — Evaluation Framework

### Community 449 - "Implementation Plan — Five Phases"
Cohesion: 0.33
Nodes (6): Implementation Plan — Five Phases, Phase 1 — Fund & Measure (on current repo; ≈ 4 ew, 2 eng), Phase 2 — Kernel Foundations (≈ 10 ew calendar, 3–4 eng), Phase 3 — Runtime Cutover (≈ 10 ew calendar, 3–4 eng), Phase 4 — Capabilities (≈ 12 ew calendar, 4–5 eng, parallel tracks), Phase 5 — Platform & Ecosystem (≈ 10 ew calendar, 4 eng)

### Community 450 - "CLI reference"
Cohesion: 0.33
Nodes (6): CLI reference, Core, Gateway and channels, Identity, planning, automation, Models, runtimes, credentials, Tools, MCP, skills, knowledge

### Community 451 - "smtp-client.ts"
Cohesion: 0.53
Nodes (5): expectCode(), readResponse(), sendLine(), sendSmtpMail(), SmtpSendOptions

### Community 453 - "connection.schema.ts"
Cohesion: 0.06
Nodes (18): AnvioError, AnvioErrorCode, AuthContext, AuthProvider, MemoryContext, MemoryEntryType, MemoryStore, SearchOptions (+10 more)

### Community 454 - "FilesystemLongTermMemory"
Cohesion: 0.14
Nodes (4): newConversationEntries(), a(), FilesystemLongTermMemory, FilesystemMemoryStore

### Community 455 - "scripts"
Cohesion: 0.33
Nodes (6): scripts, build, clean, lint, test, typecheck

### Community 456 - "main.ts"
Cohesion: 0.13
Nodes (10): AppModule, AppService, Injectable, Inject, bootstrap(), ADR-0021, Inject, Inject (+2 more)

### Community 457 - "OverviewController"
Cohesion: 0.29
Nodes (4): OverviewController, Controller, Get, Inject

### Community 458 - ".receive"
Cohesion: 0.40
Nodes (4): Body, Post, Req, Res

### Community 459 - "verify-cohere.ts"
Cohesion: 0.50
Nodes (4): check(), main(), provider, ADR-0015

### Community 460 - "[1.27.0] - 2026-08-12"
Cohesion: 0.40
Nodes (5): [1.27.0] - 2026-08-12, Added, Changed, Docs, Tests

### Community 461 - "[2.1.0] - 2026-08-31"
Cohesion: 0.40
Nodes (5): [2.1.0] - 2026-08-31, Added, Changed, Docs, Follow-up

### Community 462 - "[2.1.1] - 2026-08-31"
Cohesion: 0.40
Nodes (5): [2.1.1] - 2026-08-31, Added, Changed, Fixed, Tests

### Community 463 - "[2.8.0] - 2026-10-03"
Cohesion: 0.40
Nodes (5): [2.8.0] - 2026-10-03, Added, Fixed, Known limitations, Security

### Community 464 - "Memory Architecture"
Cohesion: 0.40
Nodes (4): Default: Filesystem (Level 1), Memory Architecture, Optional Providers (Progressive Enhancement), Policies (Phase 2+)

### Community 465 - "API Reference"
Cohesion: 0.50
Nodes (4): Agents, API Reference, Auth, Sessions

### Community 466 - "Troubleshooting"
Cohesion: 0.22
Nodes (9): Agent fails with `spec.runtime: expected object, received string`, Anthropic API errors, `anvio setup-token --claude` hangs at "Running official claude login flow…", Bot/agent answers with `[Mock — set a model API key]`, Database migration failures, NATS connection refused, "Set ANVIO_CONNECTION_ENCRYPTION_KEY to use contextual connections", Telegram bot replies to `/commands` but ignores plain messages (+1 more)

### Community 467 - "21-development-guide.md"
Cohesion: 0.50
Nodes (4): Development Guide, End-user install, Prerequisites (contributors), Setup (from source)

### Community 468 - "Remote Runtimes (Phase I / P13)"
Cohesion: 0.33
Nodes (5): Configuration, Daytona / Modal exec, Remote Runtimes (Phase I / P13), Singularity / Apptainer exec, SSH exec

### Community 469 - "Voice Mode (Phase I → v1.20)"
Cohesion: 0.22
Nodes (7): McpConfig, mcpConfigSchema, McpServerSpec, mcpServerSpecSchema, ADR-0036, ADR-0037, ADR-0042

### Community 470 - "ADR 0001: Technology Stack"
Cohesion: 0.50
Nodes (4): Import & validate, Related, Soul Gate (Phase G), Soul identity vs policy

### Community 471 - "ADR-0012: zod 3 → 4 migration — deferred"
Cohesion: 0.33
Nodes (6): ADR-0012: zod 3 → 4 migration — deferred, Consequences, Context, Decision, Reconciliation note (2026-12-23), Status

### Community 472 - "ADR-0036: Agent-managed skills and MCP servers"
Cohesion: 0.40
Nodes (5): ADR-0036: Agent-managed skills and MCP servers, Alternatives considered, Consequences, Context, Decision

### Community 473 - "ADR-0038: Position Anvio as an extensible multi-agent platform; keep local-by-default deployment"
Cohesion: 0.40
Nodes (5): ADR-0038: Position Anvio as an extensible multi-agent platform; keep local-by-default deployment, Alternatives considered, Consequences, Context, Decision

### Community 474 - "ADR-0039: In-house MCP client conforming to the MCP transports"
Cohesion: 0.40
Nodes (5): ADR-0039: In-house MCP client conforming to the MCP transports, Alternatives, Consequences, Context, Decision (proposed)

### Community 475 - "00 — Rekonsiliasi Audit Phase 1"
Cohesion: 0.40
Nodes (5): 00 — Rekonsiliasi Audit Phase 1, 1. Metode verifikasi, 2. Matriks status semua temuan Phase 1, 3. Rincian pekerjaan tersisa, 4. Koreksi terhadap laporan Phase 1

### Community 476 - "06 — Cross-Cutting Architecture Assessment"
Cohesion: 0.40
Nodes (5): 06 — Cross-Cutting Architecture Assessment, 1. Peta interaksi, 2. Interaksi yang dinilai, 3. Logika ganda, siklus, state bersama, 4. Bisa lewat ekstensi atau perlu perubahan struktural?

### Community 477 - "09 — Validation & Test Plan"
Cohesion: 0.40
Nodes (4): 09 — Validation & Test Plan, 1. Yang dieksekusi pada audit ini, 2. Matriks skenario wajib, 3. Rencana test untuk perbaikan (regression suite yang diusulkan)

### Community 478 - "02 — Agent Core Comparison"
Cohesion: 0.40
Nodes (5): 02 — Agent Core Comparison, 1. Dua filosofi, 2. Perbandingan kapabilitas, 3. Tradeoff, 4. Rekomendasi

### Community 479 - "04 — Session & Context Comparison"
Cohesion: 0.40
Nodes (5): 04 — Session & Context Comparison, 1. Slaude, 2. Anvio, 3. Kontinuitas per permukaan, 4. Model sesi yang direkomendasikan (channel-independent)

### Community 480 - "05 — Slack & Channel Comparison"
Cohesion: 0.40
Nodes (4): 05 — Slack & Channel Comparison, 1. Slack: Slaude vs Anvio, 2. Matriks gap per channel Anvio (mekanisme reliabilitas Slaude), 3. Rekomendasi

### Community 481 - "06 — Tool & Approval Comparison"
Cohesion: 0.40
Nodes (4): 06 — Tool & Approval Comparison, 1. Di mana otorisasi ditegakkan, 2. Keamanan yang hanya bergantung pada instruksi LLM (Anvio), 3. Rekomendasi deterministik

### Community 482 - "Phase P13 — Remote runtimes, voice streaming, email depth"
Cohesion: 0.31
Nodes (8): BUILTIN_EFFECTS, isClassifiedBuiltin(), isReadOnlyTool(), NONE, READ_ONLY_BUILTIN_TOOLS, TOOL_EFFECTS, ToolEffect, toolEffects()

### Community 484 - "@typescript-eslint/eslint-plugin"
Cohesion: 0.50
Nodes (4): 06 — Production Readiness, Deployment conditions (READY WITH CONDITIONS), Overall, Per area

### Community 485 - "Epic 9 — Dashboard"
Cohesion: 0.40
Nodes (5): 9.1 Purpose & Current Gap, 9.2 Target Architecture, 9.3–9.4 Flows & Cross-cutting, 9.5 Delivery, Epic 9 — Dashboard

### Community 486 - "WebhookChannelStore"
Cohesion: 0.67
Nodes (3): [2.0.1] - 2026-08-31, Fixed, Tests

### Community 487 - "vitepress-plugin-mermaid"
Cohesion: 0.67
Nodes (3): [2.3.1] - 2026-09-08, Added, Fixed

### Community 488 - "model-ids.ts"
Cohesion: 0.29
Nodes (7): Bundle, Commands, Not available yet, Plugin reference, Removing, Trust, What an install does

### Community 489 - "@anvio/memory"
Cohesion: 0.50
Nodes (4): 07 — Remaining Risks, Carried over from the remediation (still open, revalidated against current code), New in this phase (found, not fixed), Not verified at all

### Community 490 - "05 — Regression Fixes"
Cohesion: 0.33
Nodes (6): AGENT, collect(), deps(), INPUT, scriptedProvider(), SESSION

### Community 491 - "sliding-window.spec.ts"
Cohesion: 0.52
Nodes (5): byCommonLines(), byPosition(), compareLines(), lineDiff(), toLines()

### Community 492 - "config-model-ids.spec.ts"
Cohesion: 0.50
Nodes (3): HERE, repoRoot(), trackedConfigFiles()

### Community 494 - "capture-goldens.ts"
Cohesion: 0.67
Nodes (3): Args, main(), parseArgs()

### Community 495 - "README.md"
Cohesion: 0.57
Nodes (5): formatForChannel(), markdownToDiscord(), markdownToPlain(), markdownToSlackMrkdwn(), markdownToTelegramMarkdown()

### Community 496 - "[1.11.0] - 2026-06-19"
Cohesion: 0.50
Nodes (4): [1.11.0] - 2026-06-19, Added, Docs, Fixed

### Community 497 - "[1.14.0] - 2026-06-19"
Cohesion: 0.50
Nodes (4): [1.14.0] - 2026-06-19, Added, Changed, Docs

### Community 498 - "[1.18.0] - 2026-06-20"
Cohesion: 0.50
Nodes (4): [1.18.0] - 2026-06-20, Added, Docs, Fixed

### Community 499 - "[1.19.0] - 2026-06-20"
Cohesion: 0.50
Nodes (4): [1.19.0] - 2026-06-20, Added — P13, Added — P14 (P12 partial closure), Docs

### Community 500 - "[1.7.0] - 2026-06-19"
Cohesion: 0.50
Nodes (4): [1.7.0] - 2026-06-19, Added, Changed, Docs

### Community 501 - "[1.9.0] - 2026-06-19"
Cohesion: 0.50
Nodes (4): [1.9.0] - 2026-06-19, Added, Changed, Docs

### Community 502 - "[2.10.0] - 2026-10-23"
Cohesion: 0.50
Nodes (4): [2.10.0] - 2026-10-23, Added, Changed, Fixed

### Community 503 - "[2.1.2] - 2026-08-31"
Cohesion: 0.50
Nodes (4): [2.1.2] - 2026-08-31, Added, Docs, Tests

### Community 505 - "[2.3.0] - 2026-09-01"
Cohesion: 0.28
Nodes (4): AskedCall, createRuntimeApprovalPort(), RuntimeApprovalPortDeps, setup()

### Community 506 - "[2.5.0] - 2026-09-09"
Cohesion: 0.50
Nodes (4): [2.5.0] - 2026-09-09, Added, Changed, Removed

### Community 507 - "[2.6.3] - 2026-09-14"
Cohesion: 0.50
Nodes (4): [2.6.3] - 2026-09-14, Added, Changed, Fixed

### Community 508 - "learned-text-scan.ts"
Cohesion: 0.47
Nodes (4): LearnedTextFinding, PATTERNS, scanLearnedText(), ADR-0041

### Community 509 - "[2.9.0] - 2026-10-04"
Cohesion: 0.40
Nodes (5): [2.12.1] - 2026-11-30, Added, ⚠️ Behaviour changes, Fixed, Known limitations

### Community 510 - "Personas"
Cohesion: 0.50
Nodes (3): Built-in Catalog, Personas, Schema

### Community 511 - "Tool Runtime"
Cohesion: 0.50
Nodes (3): Categories, Features, Tool Runtime

### Community 512 - "Runbooks"
Cohesion: 0.50
Nodes (3): Health Checks, Runbooks, Start Services

### Community 513 - "agent-placeholder-policy.ts"
Cohesion: 0.19
Nodes (14): agentFields(), AgentMcpValues, assertAgentPlaceholdersAllowed(), unsetPlaceholders(), McpCatalogSyncOptions, setup(), ADR-0042, createMcpFirstCallGate() (+6 more)

### Community 514 - "ADR-0042: Official SDK client behind `McpBridge`, live tool catalog and tool search"
Cohesion: 0.40
Nodes (5): ADR-0042: Official SDK client behind `McpBridge`, live tool catalog and tool search, Alternatives, Consequences, Context, Decision

### Community 515 - "A2ATool"
Cohesion: 0.50
Nodes (3): 08 — Final Verification Matrix, Completion gate, Gate results (final run)

### Community 517 - "skill-md-text.ts"
Cohesion: 0.70
Nodes (3): isLearnedSkill(), splitSkillMd(), ADR-0041

### Community 518 - "10 — Executive Summary (Phase 2)"
Cohesion: 0.50
Nodes (4): 10 — Executive Summary (Phase 2), Jawaban 13 pertanyaan, Penilaian keseluruhan, Scorecard Phase 2

### Community 519 - "08 — Planning & Learning Comparison"
Cohesion: 0.50
Nodes (3): 08 — Planning & Learning Comparison, Penilaian, Pola terpilih

### Community 520 - "mcp-preset.ts"
Cohesion: 0.14
Nodes (11): text(), INITIALIZED, Seen, spec(), start(), applyMcpPreset(), listMcpPresets(), parsePresetServers() (+3 more)

### Community 521 - "patchFile"
Cohesion: 0.67
Nodes (3): [1.13.0] - 2026-06-19, Added, Docs

### Community 522 - "[2.14.0] - 2026-12-21"
Cohesion: 0.50
Nodes (4): [2.14.0] - 2026-12-21, Added, Documentation, Fixed

### Community 523 - "[2.17.0] - 2026-12-24"
Cohesion: 0.67
Nodes (3): [1.17.0] - 2026-06-19, Added, Docs

### Community 524 - "[2.18.0] - 2026-12-24"
Cohesion: 0.50
Nodes (4): [2.20.0] - 2026-12-26, Added, ⚠️ Behaviour changes, Fixed

### Community 525 - "official-mcp-server.mjs"
Cohesion: 0.40
Nodes (4): fakeServer(), here, sdk, server

### Community 527 - "Architect Persona"
Cohesion: 0.50
Nodes (3): Architect Persona, Output style, Principles

### Community 528 - "[2.3.0] - 2026-09-01"
Cohesion: 0.50
Nodes (4): [2.3.0] - 2026-09-01, Added, Changed, Deferred (documented, not shipped)

### Community 529 - "MCP Architecture"
Cohesion: 0.50
Nodes (4): Behaviour, Components, Configuration, MCP Architecture

### Community 530 - "[1.17.0] - 2026-06-19"
Cohesion: 0.67
Nodes (3): [1.21.0] - 2026-07-02, Added, Docs

### Community 531 - "[1.20.0] - 2026-06-20"
Cohesion: 0.67
Nodes (3): [1.20.0] - 2026-06-20, Added, Docs

### Community 532 - "[1.21.0] - 2026-07-02"
Cohesion: 0.67
Nodes (3): [1.22.0] - 2026-07-04, Added, Fixed

### Community 533 - "ADR 0004: Qdrant for Semantic Memory"
Cohesion: 0.67
Nodes (3): [1.24.0] - 2026-07-04, Added, Changed

### Community 534 - "[1.23.0] - 2026-07-04"
Cohesion: 0.67
Nodes (3): [1.23.0] - 2026-07-04, Added, Changed

### Community 535 - "[1.24.0] - 2026-07-04"
Cohesion: 0.67
Nodes (3): [1.6.0] - 2026-06-19, Added, Changed

### Community 537 - "ADR 0006: MCP Architecture"
Cohesion: 0.67
Nodes (3): [2.6.0] - 2026-09-13, Added, Changed

### Community 539 - "[1.8.0] - 2026-06-19"
Cohesion: 0.67
Nodes (3): [1.8.0] - 2026-06-19, Added, Docs

### Community 540 - "09-plugin-and-protocol-comparison.md"
Cohesion: 0.50
Nodes (3): 09 — Plugin & Protocol Comparison, 1. Plugin & ekstensibilitas, 2. Protokol

### Community 541 - "[1.10.0] - 2026-06-19"
Cohesion: 0.67
Nodes (3): 04 — Failure Injection, Failure cases in other suites, Not injected

### Community 542 - "[2.6.2] - 2026-09-14"
Cohesion: 0.67
Nodes (3): 05 — Regression Fixes, Files changed in this phase, Untested parts of fixes

### Community 543 - "16-database-schema.md"
Cohesion: 0.27
Nodes (4): Database Schema, Tables, Sequence Diagrams, Web Chat Flow

### Community 546 - "Expanded Channels (Phase I)"
Cohesion: 0.50
Nodes (3): Environment, Expanded Channels (Phase I), Health

## Knowledge Gaps
- **3652 isolated node(s):** `name`, `version`, `private`, `type`, `build` (+3647 more)
  These have ≤1 connection - possible missing edges or undocumented components.
- **118 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `buffer` connect `buffer` to `index.ts`, `index.ts`, `ConnectionStore`, `index.ts`, `ChannelSessionBridge`, `index.ts`, `main.ts`, `telegram.ts`, `codex-runtime.ts`, `imap-client.ts`, `exec-target.port.ts`, `index.ts`, `remote-keys.ts`, `McpStdioClient`, `TailnetSshTarget`, `niche-tools.ts`, `registerPlatformExtras`, `smtp-client.ts`, `DiscordChannel`, `runBuiltinTool`, `index.ts`, `egress.ts`, `runInProcessSandbox`, `compilerOptions`, `PostgresLongTermMemory`?**
  _High betweenness centrality (0.076) - this node is a cross-community bridge._
- **Why does `createPlatform()` connect `index.ts` to `createPlatform`, `buffer`, `ConnectionStore`, `index.ts`, `Model Router`, `create-channels.ts`, `Implementation Units`, `skill-md.ts`, `split-message.ts`, `remote-binding.ts`, `unified-gateway.ts`, `index.ts`, `run-completed.ts`, `BlueprintCatalogRegistry`, `registerPlatformExtras`, `delegation-depth.ts`, `item`, `dag-executor.ts`, `RuntimeRoutingAgentRuntime`, `slash-commands.ts`, `[2.3.0] - 2026-09-01`?**
  _High betweenness centrality (0.038) - this node is a cross-community bridge._
- **Why does `text()` connect `mcp-preset.ts` to `McpHttpClient`, `Phase K — Priority Pillars (2026)`, `mcp-http-client.spec.ts`, `harness.ts`, `api.ts`, `HarnessGateway`, `Implementation Units`?**
  _High betweenness centrality (0.037) - this node is a cross-community bridge._
- **Are the 3 inferred relationships involving `createPlatform()` (e.g. with `channel()` and `definition()`) actually correct?**
  _`createPlatform()` has 3 INFERRED edges - model-reasoned connections that need verification._
- **What connects `name`, `version`, `private` to the rest of the system?**
  _3652 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `README.md` be split into smaller, more focused modules?**
  _Cohesion score 0.12019566736547868 - nodes in this community are weakly interconnected._
- **Should `index.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.050351721584598295 - nodes in this community are weakly interconnected._