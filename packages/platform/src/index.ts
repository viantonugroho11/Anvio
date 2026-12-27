import { ActionExecutor, createAutomationEngine, parseCronExpression } from '@anvio/automation';
import { stringify as stringifyYaml } from 'yaml';
import { BlueprintExecutor, createCatalogRegistry } from '@anvio/blueprints';
import {
  createIntegrationRegistry,
  createMcpBridge,
  createMcpFirstCallGate,
  createMcpStdioClient,
  createMcpToolPort,
  createMcpToolSearchPort,
  McpCatalogSync,
  assertAgentPlaceholdersAllowed,
  unsetPlaceholders,
} from '@anvio/integrations';
import { createHookEngine } from '@anvio/hooks';
import { DefaultAgentRuntime } from '@anvio/agents';
import {
  createChannelHub,
  ChannelHub,
  FilesystemAgentInbox,
  type WhatsAppChannel,
} from '@anvio/channels';
import { createAuthProvider } from '@anvio/auth';
import { agentToolPolicy, parseAutomationDefinition } from '@anvio/core';
import { resolveLearningModel } from './learning-model.js';
import { openMcpOAuthStore } from './mcp-oauth-store.js';
import { createPolicyEnforcingToolPort } from './tool-policy-port.js';
import type {
  ChannelHubPort,
  AgentInbox,
  ModelProvider,
  ChannelType,
  MemoryConfig,
} from '@anvio/core';
import { createEventBus, EventSubjects } from '@anvio/events';
import { createLogger } from '@anvio/observability';
import { runShutdownSteps } from './process-guards.js';
import { RunAdmission } from './run-admission.js';
import { SessionIdleQueue } from './session-idle-queue.js';
import { createRuntimeApprovalPort } from './runtime-approval-port.js';
import { ToolApprovalGate } from './tool-approval-gate.js';
import {
  createMemoryProvider,
  CuratedMemory,
  MemoryBlocks,
  type GbrainClient,
  type GbrainConfig,
} from '@anvio/memory';
import { createCredentialPoolManager } from '@anvio/credentials';
import {
  createModelProviderRegistryFromEnv,
  createModelProviderRegistryInstance,
  createModelRouter,
  ProviderCircuitBreaker,
  allKnownProviderIds,
} from '@anvio/models';
import { PersonaService } from '@anvio/personas';
import { createSoulService } from '@anvio/souls';
import { SkillRegistry, createSkillCatalogResolver } from '@anvio/skills';
import { createHarnessFromWorkspace, createHarnessAwareToolPort } from '@anvio/harness';
import {
  CLAUDE_CODE_CONNECTION_SERVICE,
  createRuntimeFactory,
  parseClaudeCodeConnectionPayload,
  resolveClaudeCodeOAuthToken,
} from '@anvio/runtimes';
import { createKanbanEngine } from '@anvio/kanban';
import { createGoalEngine } from '@anvio/goals';
import { LearningEngine, SessionSummarizer, ToolUseBuffer } from '@anvio/learning';
import { ToolGateway, type ToolCompletedHandler } from '@anvio/tools';
import { createCodeExecutor } from '@anvio/execution';
import { DagExecutor, createWorkflowRegistry } from '@anvio/workflows';
import { SkillLedger, SkillUsage, Workspace } from '@anvio/workspace';
import { findRepoRoot, findWorkspacePath } from './find-workspace.js';
import { createTokenUsageAudit } from './token-usage-audit.js';
import type { PlatformContext } from './platform-context.js';
import { storedSessionToRuntime } from './session-runtime.js';
import { RuntimeRoutingAgentRuntime } from './runtime-routing-agent-runtime.js';
import { bootstrapA2A } from './a2a-bootstrap.js';
import { A2ATool, createAnvioUserBuilder } from '@anvio/a2a';
import { renderLearningGuidance } from './learning-guidance.js';
import { createSlashCommandRegistry } from './slash-commands.js';
import { registerPlatformExtras } from './slash-commands-extras.js';
import { createRemoteBinding } from './remote-binding.js';
import { createRunCompletedHandler } from './handlers/run-completed.js';
import { APPROVED_TOOLS_KEY, MEMORY_REVIEW_COUNT_KEY, SKILL_REVIEW_COUNT_KEY } from '@anvio/core';
import { createMockModelProvider } from './mock-model-provider.js';
import { MAX_MIXTURE_AGENTS, withDelegationDepth } from './delegation-depth.js';

export type { PlatformContext } from './platform-context.js';

export interface PlatformOptions {
  workspacePath?: string;
  anthropicApiKey?: string;
  /**
   * When false, channel adapters are registered (so outbound sendMessage
   * still works) but no inbound polling / listener is started. Set false
   * for short-lived callers like `anvio run` — a second poller would race
   * the gateway for the same Telegram updates and silently drop them
   * (issue #48). Defaults to true for backward compatibility with the
   * gateway/worker/api entrypoints, which do want inbound.
   */
  startChannels?: boolean;
  /**
   * End-to-end simulation (ADR 0033): every model provider id resolves to `modelProvider`
   * (env API keys are ignored) and `adapters` are registered over the built-in channels.
   * Real channel listeners are never started in this mode.
   */
  /** Repo root for bundled catalogs (configs/skills, …); found by walking up from the workspace when omitted. */
  repoRoot?: string;
  simulation?: {
    modelProvider: ModelProvider;
    adapters: NonNullable<Parameters<typeof createChannelHub>[0]['extraAdapters']>;
  };
}

/**
 * gbrain wiring for createMemoryProvider: an MCP stdio client for `gbrain serve`
 * (spawned lazily on first call). Empty for every other provider. Exported so
 * CLI entrypoints that build their own MemoryProvider stay in sync with the platform.
 */
export function gbrainMemoryOptions(memory: MemoryConfig): {
  gbrainClient?: GbrainClient;
  gbrain?: GbrainConfig;
} {
  if (memory.provider !== 'gbrain') return {};
  const g = memory.gbrain;
  return {
    gbrainClient: createMcpStdioClient({
      command: g?.command ?? 'gbrain',
      // Timeline writes (episodic) need operations beyond the seven MEMORY_VERBS.
      args: g?.args ?? (g?.episodic ? ['serve'] : ['serve', '--surface', 'verbs']),
      env: g?.env ?? {},
      headers: {},
      enabled: true,
      transport: 'stdio',
    }),
    gbrain: g
      ? { recallLimit: g.recallLimit, budgetTokens: g.budgetTokens, episodic: g.episodic }
      : undefined,
  };
}

export async function createPlatform(options: PlatformOptions = {}): Promise<PlatformContext> {
  const workspacePath = options.workspacePath ?? findWorkspacePath();
  const workspace = await Workspace.open(workspacePath);
  const { spec } = workspace.config;
  const defaultAgent = spec.defaultAgent ?? 'architect';

  const auth = createAuthProvider(spec.auth, {
    jwtSecret: process.env.JWT_SECRET,
    defaultUserId: spec.defaultUserId,
  });

  let slidingWindowSummarizer: SessionSummarizer | null = null;
  // Kept so shutdown can stop its `gbrain serve` child process (R-06).
  const gbrain = gbrainMemoryOptions(spec.memory);
  const memoryProvider = createMemoryProvider(spec.memory.provider, workspace.storage, undefined, {
    ...gbrain,
    fts: spec.memory.fts,
    maxShortTermMessages: spec.memory.maxShortTermMessages,
    summarizeOnOverflow: spec.memory.summarizeOnOverflow,
    summarize: async (msgs) => {
      if (!slidingWindowSummarizer) return '';
      const { summary } = await slidingWindowSummarizer.summarize(msgs);
      return summary;
    },
  });
  const repoRoot = options.repoRoot ?? findRepoRoot(workspacePath);
  const personaService = new PersonaService(workspace.loader);
  const skillCatalog = createSkillCatalogResolver(workspacePath, repoRoot);
  const skillRegistry = new SkillRegistry(workspace.loader, skillCatalog);
  const soulService = createSoulService(workspace.storage, memoryProvider);

  const providerMap = options.simulation
    ? new Map<string, ModelProvider>()
    : createModelProviderRegistryFromEnv({ anthropicApiKey: options.anthropicApiKey });
  if (providerMap.size === 0) {
    if (!options.simulation) {
      // Runs still "complete" against the mock, so say it once at boot (audit CQ-030).
      console.warn(
        '[platform] No model provider credentials found; every agent will answer with the mock provider. ' +
          'Set a model API key (e.g. ANTHROPIC_API_KEY) or run `anvio setup-token`.',
      );
    }
    const mock = options.simulation?.modelProvider ?? createMockModelProvider();
    for (const id of allKnownProviderIds()) {
      providerMap.set(id, mock);
    }
  }
  const modelProviders = createModelProviderRegistryInstance(providerMap);
  const modelProvider =
    modelProviders.getOptional('anthropic') ?? modelProviders.first() ?? createMockModelProvider();

  const eventBus = await createEventBus(spec.events.provider, {
    url: spec.events.url ?? process.env.NATS_URL,
    source: '/anvio/platform',
  });

  const inbox = new FilesystemAgentInbox(workspace.storage);

  let soulDefinition;
  if (spec.defaultSoul) {
    try {
      soulDefinition = await soulService.get(spec.defaultSoul);
    } catch (error) {
      console.warn(
        `[platform] defaultSoul "${spec.defaultSoul}" could not be loaded; harness runs without it:`,
        error instanceof Error ? error.message : error,
      );
      soulDefinition = undefined;
    }
  }

  const channelHub = new ChannelHub();
  const harness = await createHarnessFromWorkspace({
    workspaceRoot: workspacePath,
    channelHub,
    sessions: workspace.sessions,
    soulDefinition,
    // Simulation keeps the scripted model for agent turns only; SOUL.md extraction falls
    // back to the rule-based parser so it cannot consume scripted turns.
    modelProvider: options.simulation
      ? undefined
      : (modelProviders.getOptional('anthropic') ??
        (modelProviders.first()?.providerId !== 'mock' ? modelProviders.first() : undefined)),
    onApprovalTimedOut: async (sessionId, requestId) => {
      // Replacing the metadata dropped the checkpoint the denied turn resumes from.
      const stored = await workspace.sessions.get(sessionId);
      await workspace.sessions.update(sessionId, {
        pendingApproval: undefined,
        status: 'failed',
        metadata: { ...stored?.metadata, approvalTimeout: requestId },
      });
      await eventBus.publish(EventSubjects.APPROVAL_DECIDED, 'anvio.approval.decided', {
        sessionId,
        requestId,
        approved: false,
        reason: 'approval_timeout',
      });
    },
  });

  const learningModelProvider = options.simulation
    ? undefined
    : await resolveLearningModel(
        modelProviders.getOptional('anthropic') ?? modelProviders.first(),
        // The operator's login only: learning reads every user's chats, so it must
        // not run on a login one of them connected for their own use.
        () =>
          resolveClaudeCodeOAuthToken({
            userId: spec.defaultUserId,
            channel: 'cli',
            resolveOAuthToken: async (who) => {
              const payload = await harness.connectBroker?.getPayloadForAccess({
                requesterUserId: who.userId,
                channel: who.channel,
                threadId: who.threadId,
                service: CLAUDE_CODE_CONNECTION_SERVICE,
              });
              return payload ? parseClaudeCodeConnectionPayload(payload) : null;
            },
          }),
      );
  const skillLedger = new SkillLedger(workspacePath);
  const skillUsage = new SkillUsage(workspacePath);
  const curatedMemory = new CuratedMemory(memoryProvider, workspace.storage, {
    user: spec.memory.userCharLimit,
    memory: spec.memory.memoryCharLimit,
  });
  const learningEngine = new LearningEngine(memoryProvider, workspacePath, {
    curatedMemory,
    ledger: skillLedger,
    // YAML skills win over a Markdown file with the same name.
    hiddenSkills: async () => (await skillCatalog.listAll()).map((skill) => skill.slug),
    modelProvider: learningModelProvider,
  });

  // MCP registry needs to exist before the slash-command registry, because
  // /mcp reads from it. Loading the config here is idempotent — the later
  // call at the tool-gateway wiring will hit the already-loaded value.
  const integrationRegistry = createIntegrationRegistry(workspace.storage);
  const mcpConfig = await integrationRegistry.load();
  const mcpBridge = createMcpBridge(integrationRegistry, {
    oauthStore: await openMcpOAuthStore(workspace.rootDir),
  });

  // Slash-command registry — ADR-0023. Composed from the workspace loader
  // (agents + skills) and the learning engine's draft list, plus the
  // built-ins. Passed to createChannelHub so every adapter shares one
  // dispatcher rather than each hand-rolling its own.
  //
  // Goal engine is a closure getter because it is constructed further
  // down (workflow executor + goal engine reference each other in a
  // cycle). The registry only reads it at dispatch time.
  let sharedGoalEngineRef: import('@anvio/core').GoalEngine | undefined;
  const slashCommands = createSlashCommandRegistry({
    loader: workspace.loader,
    sessions: workspace.sessions,
    defaultAgent,
    learningEngine,
    skillLedger,
    workspacePath,
    soulService,
    mcpBridge,
    integrationRegistry,
    goalEngine: () => sharedGoalEngineRef,
  });

  const toolApprovals = new ToolApprovalGate();

  const { whatsapp } = createChannelHub({
    hub: channelHub,
    sessions: workspace.sessions,
    eventBus,
    defaultAgent,
    defaultUserId: spec.defaultUserId,
    workspaceRoot: workspacePath,
    channels: spec.channels,
    harness,
    slashCommands,
    extraAdapters: options.simulation?.adapters,
    onApproval: async (sessionId, requestId, approved, userId) => {
      const stored = await workspace.sessions.get(sessionId);
      const pendingToolName =
        stored?.pendingApproval?.id === requestId ? stored.pendingApproval.toolName : undefined;
      if (harness.enabled && userId) {
        const outcome = await harness.resolveApproval(sessionId, requestId, userId, approved);
        if (outcome.status !== 'resolved') return outcome;
      } else {
        await workspace.sessions.update(sessionId, { pendingApproval: undefined });
      }
      // Only after the harness accepted the decision: granting first let a click by
      // someone who is not an approver unlock the tool for the session (T-065).
      if (approved && pendingToolName?.startsWith('anvio_mcp__')) {
        await mcpFirstCallGate.approveToolName(sessionId, pendingToolName);
      }
      toolApprovals.decide(requestId, approved);
      await eventBus.publish(EventSubjects.APPROVAL_DECIDED, 'anvio.approval.decided', {
        sessionId,
        requestId,
        approved,
      });
      return { status: 'resolved' as const };
    },
  });

  if (harness.enabled && harness.rehydrateApprovals) {
    await harness.rehydrateApprovals();
  }

  slidingWindowSummarizer = new SessionSummarizer(memoryProvider, {
    modelProvider: learningModelProvider,
  });
  const codeExecutor = createCodeExecutor({
    storage: workspace.storage,
    workspaceRoot: workspacePath,
    allowedRuntimes: ['shell', 'python', 'node', 'go', 'docker'],
  });
  const kanbanEngine = createKanbanEngine({ storage: workspace.storage });
  // ADR 0034: off unless execution.remote.enabled — then /remote binds a thread's
  // shell/file tools to the binding user's machine.
  const remoteBinding = spec.execution.remote.enabled
    ? createRemoteBinding({ sessions: workspace.sessions, workspacePath })
    : undefined;
  const toolGateway = await ToolGateway.load(workspacePath, {
    resolveExecTarget: remoteBinding?.resolveExecTarget,
    codeExecutor,
    workspaceRoot: workspacePath,
    kanban: kanbanEngine,
    memoryRecall: async (userId, query, limit) => {
      if (memoryProvider.search) {
        return memoryProvider.search(query, { userId, limit });
      }
      return [];
    },
    searchSessions: async (userId = spec.defaultUserId, query, limit) =>
      (await workspace.sessions.searchMessages?.(userId, query, limit)) ?? [],
    listSkills: () => workspace.loader.listSkills(),
    getSkill: async (slug) => {
      const skill = await workspace.loader.loadSkill(slug);
      return {
        slug: skill.metadata.slug,
        name: skill.spec.name,
        description: skill.spec.description,
        instructions: skill.spec.instructions,
      };
    },
  });

  // The soul whose evolution policy gates learning for a run: the agent's own,
  // else the workspace default. Reading only the default soul let an agent with
  // `allowAutoUpdate: false` learn anyway (audit T-020).
  const resolveLearningSoul = async (agentId: string) => {
    try {
      const agent = await workspace.loader.loadAgent(agentId);
      if (agent.spec.soul) return await soulService.get(agent.spec.soul);
    } catch {
      // unknown agent or soul: fall through to the default
    }
    if (!spec.defaultSoul) return undefined;
    try {
      return await soulService.get(spec.defaultSoul);
    } catch {
      return undefined;
    }
  };

  // Awaited inside the turn, so it only records; the review runs after the reply (ADR-0041).
  const toolUseBuffer = new ToolUseBuffer();
  const recordToolUse: ToolCompletedHandler = async (ctx, call, result) => {
    if (call.name === 'anvio_tools__skill_view' && typeof call.arguments?.slug === 'string') {
      await skillUsage.record(ctx.sessionId, [call.arguments.slug]).catch((error: unknown) => {
        console.warn('[platform] could not record skill use:', error);
      });
    }
    if (ctx.channel && UNREVIEWED_CHANNELS.has(ctx.channel)) return;
    if (call.name === 'anvio_tools__skill_manage' && call.arguments?.action === 'create') {
      toolUseBuffer.restart(ctx.sessionId);
      return;
    }
    const output = JSON.stringify(result.output ?? null);
    toolUseBuffer.record(
      ctx.sessionId,
      call.name,
      result.error != null ? `${result.error}\n${output}` : output,
    );
  };
  toolGateway.setOnToolCompleted(recordToolUse);

  const mcpFirstCallGate = createMcpFirstCallGate({
    enabled: mcpConfig.spec.firstCallApproval !== false,
    getServerPolicy: async (serverId) => (await integrationRegistry.get(serverId))?.server,
    getApproved: async (sessionId) => {
      const stored = await workspace.sessions.get(sessionId);
      const keys = stored?.metadata?.[APPROVED_TOOLS_KEY];
      return Array.isArray(keys)
        ? keys.filter((key): key is string => typeof key === 'string')
        : [];
    },
    persistApproved: async (sessionId, keys) => {
      const stored = await workspace.sessions.get(sessionId);
      if (!stored) return;
      await workspace.sessions.update(sessionId, {
        metadata: { ...stored.metadata, [APPROVED_TOOLS_KEY]: keys },
      });
    },
  });

  let toolPort = harness.enabled ? createHarnessAwareToolPort(toolGateway, harness) : toolGateway;

  // Always wrapped, even with an empty catalog: mcp_manage (ADR-0036) can add
  // a server at runtime, and the port is where the new tools get swapped in.
  // With no MCP tools the wrapper is a pass-through.
  const mcpToolPort = createMcpToolPort(toolPort, {
    mcpBridge,
    gate: mcpFirstCallGate,
    toolSearch: {
      mode: mcpConfig.spec.toolSearch,
      thresholdTokens: mcpConfig.spec.toolSearchThresholdTokens,
    },
    onToolCompleted: recordToolUse,
  });
  toolPort = mcpToolPort;
  // One policy decision per call, whatever the tool kind (T-006).
  toolPort = createPolicyEnforcingToolPort(
    toolPort,
    {
      async resolve(agentId) {
        try {
          const agent = await workspace.loader.loadAgent(agentId);
          return agentToolPolicy(agent.spec.tools, agent.spec.approvals.requiredFor);
        } catch {
          // No agent file means no declared policy (ad-hoc and delegated ids).
          return undefined;
        }
      },
    },
    toolApprovals,
  );
  // Outermost, so that everything inside sees the MCP tool a search call stands for.
  toolPort = createMcpToolSearchPort(toolPort, mcpToolPort);

  const mcpCatalogSync = new McpCatalogSync({
    bridge: mcpBridge,
    port: mcpToolPort,
    listServers: async () =>
      (await integrationRegistry.listEnabled()).map((entry) => ({
        id: entry.id,
        allowedTools: entry.server.allowedTools,
        askTools: entry.server.askTools,
      })),
  });
  const reloadMcpCatalog = () => mcpCatalogSync.loadAll();
  await reloadMcpCatalog();

  // Credential pools reach the request path for the first time here. Without a
  // passphrase the feature stays off rather than falling back to a known key:
  // ADR-0011 claimed the router rotated pooled keys, and it never could, because
  // nothing ever supplied a manager.
  const credentialsPassphrase = process.env.ANVIO_CREDENTIALS_PASSPHRASE;
  const credentialPools = credentialsPassphrase
    ? createCredentialPoolManager(workspace.storage, credentialsPassphrase)
    : undefined;

  // First production construction of the breaker: until now it existed only in
  // its own module and its specs, so no call path could ever open a circuit.
  const modelRouter = createModelRouter({
    storage: workspace.storage,
    providers: providerMap,
    breaker: new ProviderCircuitBreaker(),
    credentialPools,
  });

  const runtimeLog = createLogger('agents:runtime');
  const localRuntime = new DefaultAgentRuntime({
    warn: (message, error) => runtimeLog.warn({ err: error }, message),
    personaService,
    skillRegistry,
    skillCatalog,
    memoryStore: memoryProvider,
    memoryBlocks: new MemoryBlocks(curatedMemory),
    learningGuidance: async (agentId) =>
      renderLearningGuidance(
        (await resolveLearningSoul(agentId))?.spec.evolution,
        spec.learning.skillReviewInterval,
      ),
    soulService,
    modelProviders,
    modelRouter,
    toolPort,
    compaction: spec.compaction,
    onSkillsUsed: (sessionId, slugs) => skillUsage.record(sessionId, slugs),
    activeGoalSkillsResolver: async () => {
      const activeGoals = await sharedGoalEngine.list('active');
      return activeGoals.flatMap((g) => g.spec.skills ?? []);
    },
    // No `onProgress` here: stream consumers (gateway worker, CLI) already get every
    // progress event. The callback re-published each phase with a hard-coded
    // `channel: 'cli'`, so every phase was emitted twice (audit CQ-020).
  });

  const resolveConnectionPayload = harness.connectBroker
    ? async ({
        userId,
        channel,
        threadId,
        service,
      }: {
        userId: string;
        channel: string;
        threadId: string;
        service: string;
      }) =>
        harness.connectBroker!.getPayloadForAccess({
          requesterUserId: userId,
          channel,
          threadId,
          service,
        })
    : undefined;

  // Vendor runtimes gate their own tool calls, so the harness approval flow
  // that hangs off the tool gateway never sees them (issue #69). This port
  // lets such a runtime hold its call open on a real channel approval. Only
  // wired when the harness is on — with no approver policy there is nothing
  // to ask, and the SDK keeps its own default behaviour.
  const runtimeApprovalPort = createRuntimeApprovalPort({
    requestApprovalAndWait: (...args) => harness.requestApprovalAndWait(...args),
    mcpGate: mcpFirstCallGate,
  });

  const runtimeFactory = createRuntimeFactory({
    agentRuntime: localRuntime,
    options: {
      defaultRuntime: spec.runtime.default,
      runtimeToolPort: toolPort,
      runtimeApprovalPort: harness.enabled ? runtimeApprovalPort : undefined,
      onVendorToolCompleted: recordToolUse,
      compaction: spec.compaction,
      acpEndpoint: spec.acp.enabled
        ? `http://${spec.acp.host}:${spec.acp.port}`
        : process.env.ANVIO_ACP_ENDPOINT,
      claudeCodeCwd: workspacePath,
      codexCwd: workspacePath,
      antigravityCwd: workspacePath,
      resolveConnectionPayload,
      resolveClaudeCodeOAuthToken: resolveConnectionPayload
        ? async ({ userId, channel, threadId }) => {
            const payload = await resolveConnectionPayload({
              userId,
              channel,
              threadId,
              service: CLAUDE_CODE_CONNECTION_SERVICE,
            });
            return payload ? parseClaudeCodeConnectionPayload(payload) : null;
          }
        : undefined,
    },
    codeExecutor,
  });

  const runtime = new RuntimeRoutingAgentRuntime(
    localRuntime,
    runtimeFactory,
    spec.runtime.default,
  );

  const startChannels = options.simulation ? false : (options.startChannels ?? true);
  if (startChannels) {
    await channelHub.startAll();
  }

  const catalog = createCatalogRegistry(workspacePath, repoRoot);
  const workflowRegistry = createWorkflowRegistry(workspacePath, repoRoot);

  // Shared goal engine — wired before workflowExecutor so onComplete.workflow can reference it
  const sharedGoalEngine = createGoalEngine(workspace.storage, {
    onWorkflowTrigger: async (wfSlug) => {
      await workflowExecutor.run(wfSlug, {});
    },
  });

  const workflowExecutor = new DagExecutor({
    registry: workflowRegistry,
    runAgent: async (agentId, input) => {
      const agent = await workspace.loader.loadAgent(agentId);
      const stored = await workspace.sessions.create({
        userId: spec.defaultUserId,
        agentName: agentId,
        channel: 'automation',
        messages: [],
        status: 'idle',
        detached: true,
      });
      const session = storedSessionToRuntime(stored);
      const result = await runtime.run(session, agent, { content: input });
      return result.content;
    },
    runBlueprint: async (slug, inputs) => {
      const bp = await catalog.load(slug);
      const executor = new BlueprintExecutor({ catalog, mcpBridge });
      const result = await executor.executeDefinition(bp, inputs);
      return { outputs: result.outputs };
    },
    runSkill: async (slug, params) => {
      const { executeSkill: execSkill, createComposableSkillRegistry: createReg } =
        await import('@anvio/skills');
      const skill = await skillCatalog.load(slug);
      const reg = createReg([], skillCatalog, toolGateway);
      const result = await execSkill({
        skill,
        params,
        toolPort: toolGateway,
        ctx: { sessionId: 'workflow_skill', agentId: 'workflow_skill' },
        resolveSkill: (s) => reg.resolve(s),
      });
      return { outputs: result.outputs, trace: result.trace };
    },
    mcpBridge,
  });
  const blueprintExecutor = new BlueprintExecutor({
    catalog,
    mcpBridge,
    runWorkflow: async (slug, inputs) => {
      const result = await workflowExecutor.run(slug, inputs);
      await eventBus.publishCore(EventSubjects.WORKFLOW_COMPLETED, 'anvio.workflow.completed.v1', {
        workflowId: slug,
        status: result.status,
      });
      return { outputs: result.outputs, status: result.status };
    },
    runAgent: async (agentId, input) => {
      const agent = await workspace.loader.loadAgent(agentId);
      const stored = await workspace.sessions.create({
        userId: spec.defaultUserId,
        agentName: agentId,
        channel: 'automation',
        messages: [],
        status: 'idle',
        detached: true,
      });
      const session = storedSessionToRuntime(stored);
      const result = await runtime.run(session, agent, { content: input });
      return result.content;
    },
  });

  const actionExecutor = new ActionExecutor({
    blueprintExecutor,
    runAgent: async (agentId, input) => {
      const agent = await workspace.loader.loadAgent(agentId);
      const stored = await workspace.sessions.create({
        userId: spec.defaultUserId,
        agentName: agentId,
        channel: 'automation',
        messages: [],
        status: 'idle',
        detached: true,
      });
      const session = storedSessionToRuntime(stored);
      const result = await runtime.run(session, agent, { content: input });
      return result.content;
    },
    summarizeSessions: async () => {
      const sessions = await workspace.sessions.list(spec.defaultUserId);
      return learningEngine.summarizeStaleSessions(
        sessions.map((s) => ({
          id: s.id,
          userId: s.userId,
          messages: s.messages,
          status: s.status,
        })),
      );
    },
  });

  const automationEngine = createAutomationEngine({
    storage: workspace.storage,
    actionExecutor,
    userId: spec.defaultUserId,
    eventBus: {
      subscribeCore: (subject, handler) =>
        eventBus.subscribeCore(subject as typeof EventSubjects.SESSION_STARTED, handler),
      publish: (subject, type, data) =>
        eventBus.publish(subject as typeof EventSubjects.SESSION_STARTED, type, data),
    },
  });

  const hookEngine = createHookEngine(workspacePath, eventBus);
  await hookEngine.start();
  await automationEngine.start();

  // Late-bound slash commands (ADR-0023 + ADR-0024) — every workspace
  // noun the CLI covers is now reachable from `/`. Goal engine also gets
  // its closure assigned now that sharedGoalEngine exists.
  sharedGoalEngineRef = sharedGoalEngine;
  if (remoteBinding) slashCommands.register(remoteBinding.command);
  registerPlatformExtras({
    registry: slashCommands,
    workspace,
    channelHub,
    automation: automationEngine,
    hooks: hookEngine,
    toolGateway,
    workflowRegistry,
    blueprintCatalog: catalog,
    kanban: kanbanEngine,
    personas: personaService,
    eventBus,
    memory: memoryProvider,
    harness,
    blueprintExecutor,
    probeModelRoute: async (route, prompt) => {
      const started = Date.now();
      const result = await modelRouter.chat({
        messages: [{ role: 'user', content: prompt }],
        routeOverride: route as import('@anvio/models').TaskRoute,
      });
      return {
        selectedProvider: result.selectedProvider,
        content: result.content,
        latencyMs: Date.now() - started,
      };
    },
  });

  toolGateway.mergeContext({
    delegateTask: ({ agent, task, context }) =>
      withDelegationDepth(async () => {
        const agentDef = await workspace.loader.loadAgent(agent);
        const stored = await workspace.sessions.create({
          userId: spec.defaultUserId,
          agentName: agent,
          channel: 'delegation',
          messages: [],
          status: 'idle',
          detached: true,
        });
        const session = storedSessionToRuntime(stored);
        const prompt = context ? `${task}\n\nContext:\n${context}` : task;
        const result = await runtime.run(session, agentDef, { content: prompt });
        return { sessionId: session.id, content: result.content, status: result.status };
      }),
    manageCronjob: async (input) => {
      switch (input.action) {
        case 'list':
          return (await automationEngine.list()).map((a) => ({
            slug: a.metadata.slug,
            enabled: a.metadata.enabled,
            trigger: a.spec.trigger,
          }));
        case 'run':
          await automationEngine.run(input.slug!, true);
          return { ok: true, slug: input.slug };
        case 'create': {
          // Values come from a model tool call. They used to be interpolated into
          // YAML text, so a crafted schedule or agent name could inject arbitrary
          // automation fields (e.g. a different action type).
          const slug = input.slug ?? '';
          if (!/^[a-z0-9][a-z0-9-]{1,63}$/.test(slug)) {
            throw new Error('create needs a kebab-case slug (a-z, 0-9, -)');
          }
          if (!input.schedule) throw new Error('create needs a cron schedule');
          parseCronExpression(input.schedule);
          if (!input.agent) throw new Error('create needs an agent');
          await workspace.loader.loadAgent(input.agent);
          const definition = parseAutomationDefinition({
            apiVersion: 'anvio.io/v1',
            kind: 'Automation',
            metadata: { slug, enabled: true },
            spec: {
              trigger: {
                type: 'cron',
                schedule: input.schedule,
                timezone: input.timezone ?? 'UTC',
              },
              action: { type: 'agent', agent: input.agent, input: input.prompt ?? '' },
            },
          });
          await workspace.storage.write(`automations/${slug}.yaml`, stringifyYaml(definition));
          return { ok: true, slug };
        }
        default:
          throw new Error(`Unknown cronjob action: ${String(input.action)}`);
      }
    },
    sendMessage: async ({ message, channel, sessionId }) => {
      let ch: ChannelType = 'cli';
      const sid = sessionId ?? 'default';
      if (sessionId) {
        const stored = await workspace.sessions.get(sessionId);
        if (stored?.channel) ch = stored.channel as ChannelType;
      } else if (channel) {
        ch = channel as ChannelType;
      }
      await channelHub.sendMessage(ch, sid, { sessionId: sid, content: message, type: 'message' });
      return { ok: true };
    },
    mixtureOfAgents: ({ task, agents, synthesizer }) =>
      withDelegationDepth(async () => {
        if (agents.length > MAX_MIXTURE_AGENTS) {
          throw new Error(
            `mixture_of_agents accepts at most ${MAX_MIXTURE_AGENTS} agents (got ${agents.length})`,
          );
        }
        const agentResults = await Promise.all(
          agents.map(async (agentId) => {
            const agentDef = await workspace.loader.loadAgent(agentId);
            const stored = await workspace.sessions.create({
              userId: spec.defaultUserId,
              agentName: agentId,
              channel: 'moa',
              messages: [],
              status: 'idle',
              detached: true,
            });
            const session = storedSessionToRuntime(stored);
            const result = await runtime.run(session, agentDef, { content: task });
            return { agent: agentId, sessionId: session.id, content: result.content };
          }),
        );
        const synthId = synthesizer ?? agents[0] ?? defaultAgent;
        const synthAgent = await workspace.loader.loadAgent(synthId);
        const synthStored = await workspace.sessions.create({
          userId: spec.defaultUserId,
          agentName: synthId,
          channel: 'moa',
          messages: [],
          status: 'idle',
          detached: true,
        });
        const synthSession = storedSessionToRuntime(synthStored);
        const body = agentResults.map((r) => `## ${r.agent}\n${r.content}`).join('\n\n');
        const synthesisResult = await runtime.run(synthSession, synthAgent, {
          content: `Task: ${task}\n\nAgent outputs:\n${body}\n\nSynthesize the best combined answer.`,
        });
        return { agentResults, synthesis: synthesisResult.content };
      }),
    skillManage: async ({ action, slug, description, instructions, tags }) => {
      if (action === 'list_drafts') {
        return { drafts: await learningEngine.listDrafts() };
      }
      if (action === 'promote' && slug) {
        const promotedPath = await learningEngine.promoteDraft(slug, workspacePath, {
          actor: 'agent',
          unattended: true,
        });
        return { promotedPath };
      }
      if (action === 'create') {
        if (!slug || !/^[a-z0-9][a-z0-9-]{1,63}$/.test(slug)) {
          throw new Error('create needs a kebab-case slug (a-z, 0-9, -)');
        }
        if (!instructions?.trim()) throw new Error('create needs instructions');
        const draft = await learningEngine.createDraft({
          slug,
          sessionId: 'skill_manage',
          agentId: 'agent',
          instructions,
          description,
          tags,
        });
        return {
          ...draft,
          next: `Draft only — call skill_manage promote with slug "${draft.slug}" to make it live.`,
        };
      }
      throw new Error('slug required for promote action');
    },
    mcpManage: async ({ action, id, command, args, env, url, headers, allowedTools }) => {
      if (action === 'list') {
        return {
          servers: (await integrationRegistry.list()).map((e) => ({
            id: e.id,
            command: e.server.command,
            args: e.server.args,
            url: e.server.url,
            transport: e.server.transport,
            enabled: e.enabled,
          })),
        };
      }
      if (!id || !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(id)) {
        throw new Error('id must be lowercase a-z, 0-9, _ or -');
      }
      if (action === 'remove') {
        const removed = await integrationRegistry.remove(id);
        mcpBridge.invalidate(id);
        await reloadMcpCatalog();
        return { removed };
      }
      const mcpSpec = (await integrationRegistry.load()).spec;
      assertAgentPlaceholdersAllowed({ url, args, env, headers }, mcpSpec.agentAllowedEnv);
      if (url) {
        let parsed: URL;
        try {
          parsed = new URL(url);
        } catch {
          throw new Error(`invalid url: ${url}`);
        }
        const local = ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname);
        if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && local)) {
          throw new Error('remote MCP url must be https (plain http only for localhost)');
        }
        // Remote servers run nowhere locally, so the command allow-list does not apply.
        await integrationRegistry.upsert(id, {
          url,
          headers: headers ?? {},
          args: [],
          env: {},
          enabled: true,
          transport: 'http',
          ...(allowedTools?.length ? { allowedTools } : {}),
        });
      } else {
        if (!command) throw new Error('add needs a command (local) or url (remote)');
        const allowed = mcpSpec.agentAllowedCommands;
        const executable = command.split('/').pop() ?? command;
        if (command.includes('/') || !allowed.includes(executable)) {
          throw new Error(
            `command "${command}" is not in mcp/servers.yaml spec.agentAllowedCommands (${allowed.join(', ')}). Ask a human to add the server.`,
          );
        }
        await integrationRegistry.upsert(id, {
          command,
          args: args ?? [],
          env: env ?? {},
          headers: {},
          enabled: true,
          transport: 'stdio',
          ...(allowedTools?.length ? { allowedTools } : {}),
        });
      }
      mcpBridge.invalidate(id);
      const catalog = await reloadMcpCatalog();
      const tools = catalog.names.filter((name) => name.startsWith(`anvio_mcp__${id}__`));
      const error = mcpBridge.getListError(id);
      const unsetEnv = unsetPlaceholders({ url, args, env, headers });
      return {
        added: id,
        tools,
        ...(error ? { error } : {}),
        ...(unsetEnv.length ? { unsetEnv } : {}),
        note: tools.length
          ? 'Tools are live from the next turn; first use of each still needs approval.'
          : url
            ? 'Server saved but listed no tools — see error. Variables in unsetEnv are not set in the gateway process: a human must set them and restart it.'
            : 'Server saved but listed no tools — see error, and check the command, args and env.',
      };
    },
    callMcpTool: async (serverId, toolName, args) => {
      const result = await mcpBridge.callTool({ serverId, toolName, arguments: args });
      return {
        output: result.output,
        status: result.status === 'completed' ? 'completed' : 'failed',
        error: result.error,
      };
    },
    callSkill: async ({ slug, params }) => {
      const { executeSkill, createComposableSkillRegistry } = await import('@anvio/skills');
      const skill = await skillCatalog.load(slug);
      const reg = createComposableSkillRegistry([], skillCatalog, toolGateway);
      const result = await executeSkill({
        skill,
        params,
        toolPort: toolGateway,
        ctx: { sessionId: 'skill_call', agentId: 'skill_call' },
        resolveSkill: (s) => reg.resolve(s),
        updateGoalProgress: async (goalSlug, increment) => {
          const goal = await sharedGoalEngine.get(goalSlug);
          if (!goal) return;
          const newPercent = Math.min(100, goal.spec.progress.percent + increment);
          await sharedGoalEngine.updateProgress(goalSlug, { percent: newPercent });
        },
      });
      return { outputs: result.outputs, trace: result.trace };
    },
  });

  const runAdmission = new RunAdmission();
  const learningQueue = new SessionIdleQueue(
    (sessionId, error) =>
      console.error(
        `[platform] learning loop for session ${sessionId} failed:`,
        error instanceof Error ? (error.stack ?? error.message) : error,
      ),
    (sessionId) => runAdmission.isBusy(sessionId),
  );
  const tokenUsageAudit = createTokenUsageAudit(workspace.storage);

  const saveSessionCount = async (sessionId: string, key: string, count: number) => {
    const stored = await workspace.sessions.get(sessionId);
    if (!stored) return;
    await workspace.sessions.update(sessionId, { metadata: { ...stored.metadata, [key]: count } });
  };

  await eventBus.subscribeCore(
    EventSubjects.AGENT_RUN_COMPLETED,
    createRunCompletedHandler({
      sessions: workspace.sessions,
      loadAgent: (name) => workspace.loader.loadAgent(name),
      tokenUsageAudit,
      resolveLearningSoul,
      learningEngine,
      learningQueue,
      activeSkills: (sessionId) => skillUsage.inSession(sessionId),
      toolReview: {
        buffer: toolUseBuffer,
        interval: spec.learning.skillReviewInterval,
        saveCount: (sessionId, count) => saveSessionCount(sessionId, SKILL_REVIEW_COUNT_KEY, count),
      },
      memoryReview: {
        interval: spec.learning.memoryReviewInterval,
        saveCount: (sessionId, count) =>
          saveSessionCount(sessionId, MEMORY_REVIEW_COUNT_KEY, count),
        skipChannels: UNREVIEWED_CHANNELS,
      },
      sendMessage: (channel, sessionId, message) =>
        channelHub.sendMessage(channel, sessionId, message),
      fallbackProviderId: modelProvider.providerId,
    }),
  );

  // A2A protocol server (ADR-0028)
  let a2aServer: PlatformContext['a2aServer'];
  if (spec.a2a.enabled) {
    if (spec.a2a.auth.enabled && spec.a2a.auth.apiKeys.length === 0) {
      console.warn(
        '[platform] a2a.auth is enabled but no a2a.auth.apiKeys are configured; every A2A request will be rejected. Add a key or set a2a.auth.enabled: false explicitly.',
      );
    }
    try {
      const gatewayPort = process.env.ANVIO_GATEWAY_PORT ?? '3000';
      const gatewayHost = process.env.ANVIO_GATEWAY_HOST ?? 'http://localhost';
      a2aServer = await bootstrapA2A({
        config: spec.a2a,
        workspace,
        runtime,
        runAdmission,
        defaultAgent: spec.defaultAgent,
        gatewayBaseUrl: `${gatewayHost}:${gatewayPort}`,
        userBuilder: createAnvioUserBuilder(spec.a2a.auth),
      });
    } catch (error) {
      // Non-fatal for the rest of the platform, but `a2a.enabled: true` with no
      // server must be visible (audit CQ-012).
      console.error(
        '[platform] A2A server failed to start; continuing without it:',
        error instanceof Error ? (error.stack ?? error.message) : error,
      );
    }
  }

  // A2A delegation tools (ADR-0029)
  if (spec.a2a.remotes && spec.a2a.remotes.length > 0) {
    const a2aTools = new Map<string, A2ATool>();
    for (const remote of spec.a2a.remotes) {
      a2aTools.set(
        remote.alias,
        new A2ATool({
          alias: remote.alias,
          url: remote.url,
          apiKey: remote.apiKey,
          bearerToken: remote.bearerToken,
          description: remote.description,
          timeoutMs: remote.timeoutMs,
        }),
      );
    }
    toolGateway.mergeContext({
      a2aDelegate: async (alias, message, contextId) => {
        const tool = a2aTools.get(alias);
        if (!tool) {
          throw new Error(
            `A2A remote '${alias}' not configured. Available: ${[...a2aTools.keys()].join(', ')}`,
          );
        }
        return tool.invoke(message, contextId);
      },
    });
  }

  let shutdownPromise: Promise<void> | null = null;
  const shutdown = () => {
    if (shutdownPromise) return shutdownPromise;
    // Producers first (they publish onto the bus), the bus last. Closing the bus
    // alongside them let a cron tick or channel message publish into a closed bus.
    shutdownPromise = runShutdownSteps('platform', [
      {
        // Before the channels stop: a drafted skill is announced in its chat.
        name: 'session learning',
        run: async () => {
          const { finished } = await learningQueue.flush(LEARNING_FLUSH_MS);
          if (!finished) console.warn('[platform] learning loop cut short by shutdown');
        },
      },
      {
        name: 'producers',
        run: async () => {
          const results = await Promise.allSettled([
            channelHub.stopAll(),
            Promise.resolve(automationEngine.stop()),
            hookEngine.stop(),
            ...(a2aServer ? [a2aServer.stop()] : []),
          ]);
          const failures = results.filter(
            (r): r is PromiseRejectedResult => r.status === 'rejected',
          );
          for (const failure of failures) {
            console.error('[platform] stopping a subsystem failed:', failure.reason);
          }
        },
      },
      {
        // MCP servers are child processes; without this they outlived the
        // platform (and in a restarted daemon, accumulated one set per restart).
        name: 'mcp servers',
        run: async () => {
          mcpCatalogSync.stop();
          await Promise.all([mcpBridge.close(), gbrain.gbrainClient?.close?.()]);
        },
      },
      {
        name: 'event bus',
        run: async () => {
          const bus = eventBus as EventBusLikeWithClose;
          if (typeof bus.close === 'function') await bus.close();
        },
      },
    ]).then(() => undefined);
    return shutdownPromise;
  };

  return {
    workspace,
    auth,
    runtime,
    runtimeFactory,
    eventBus,
    modelProvider,
    modelProviders,
    credentialPools,
    channelHub,
    inbox,
    whatsapp,
    blueprintExecutor,
    automationEngine,
    hookEngine,
    harness,
    learningEngine,
    toolGateway,
    mcpFirstCallGate,
    toolApprovals,
    runAdmission,
    learningQueue,
    slashCommands,
    a2aServer,
    shutdown,
  };
}

/** Scheduled runs and delegated sub-agents do not count towards a skill review (ADR-0041). */
const UNREVIEWED_CHANNELS: ReadonlySet<string> = new Set(['automation', 'delegation', 'moa']);

/** Part of the platform's shutdown budget given to waiting session-end work. */
const LEARNING_FLUSH_MS = 4_000;

interface EventBusLikeWithClose {
  close?: () => Promise<void>;
}

export { createSlashCommandRegistry, applySlashUpdate } from './slash-commands.js';
export {
  DEFAULT_MAX_DELEGATION_DEPTH,
  DelegationDepthError,
  currentDelegationDepth,
  withDelegationDepth,
} from './delegation-depth.js';
export { loadAgent, storedSessionToRuntime } from './session-runtime.js';
export { registerGatewayWorker, type GatewayWorkerHandle } from './gateway-worker.js';
export {
  RunDrain,
  resolveDrainTimeoutMs,
  DEFAULT_SHUTDOWN_DRAIN_MS,
  type DrainResult,
} from './run-drain.js';
export {
  installProcessErrorGuards,
  runShutdownSteps,
  exitOnShutdownSignals,
  DEFAULT_SHUTDOWN_TIMEOUT_MS,
  type ShutdownStep,
} from './process-guards.js';
export {
  startUnifiedGateway,
  type UnifiedGatewayHandle,
  type UnifiedGatewayOptions,
} from './unified-gateway.js';

export type { ChannelHubPort, AgentInbox, WhatsAppChannel };
export { bootstrapA2A, type A2ABootstrapOptions } from './a2a-bootstrap.js';
export {
  PluginManager,
  type PluginInstallOptions,
  type PluginInstallResult,
  type PluginRemoveResult,
} from './plugins/plugin-manager.js';
export { findRepoRoot, findWorkspacePath } from './find-workspace.js';
export { openMcpOAuthStore } from './mcp-oauth-store.js';
export { publishAgentRunCompleted, finalizeAgentRun } from './agent-run.js';
export {
  createTokenUsageAudit,
  estimateTokenCostUsd,
  TokenUsageAudit,
} from './token-usage-audit.js';
export {
  aggregateTokenUsage,
  parseUsageLastFlag,
  readTokenUsageAudit,
  type TokenUsageStats,
} from './usage-stats.js';
export {
  exportSessionTrajectory,
  trajectoryToMarkdown,
  type TrajectoryExport,
  type TrajectoryEntry,
} from './trajectory-export.js';

/**
 * Transport-level security shared by both HTTP surfaces.
 *
 * These lived in `apps/api` and covered only `apps/api`, while
 * `unified-gateway.ts` served the same routes with none of it — bound `0.0.0.0`,
 * resolved a failed `authenticate()` to the default context, and dispatched the
 * channel webhooks unverified (issue #42). They are pure and depend on nothing
 * but `node:crypto`, so there is no reason for two copies to exist.
 */
export {
  isLoopbackHost,
  resolveApiBinding,
  assertSafeBinding,
  InsecureBindingError,
  type ApiBinding,
  type BindingEnv,
} from './http-binding.js';
export {
  verifyMetaSignature,
  verifyMatrixToken,
  verifyTeamsJwt,
  createBotFrameworkJwks,
  resolveWebhookSecrets,
  unconfiguredWebhookIsAllowed,
  BOT_FRAMEWORK_ISSUER,
  BOT_FRAMEWORK_OPENID_URL,
  type WebhookVerdict,
  type WebhookSecrets,
  type JwksSource,
} from './webhook-auth.js';
export {
  runSimulation,
  parseSimulationScenario,
  prepareSimulationWorkspace,
  type SimulationScenario,
  type SimulationStep,
  type SimulationResult,
} from './simulation.js';
// Config editor surface (dashboard): text in, validated text out. Re-exported so
// apps keep depending on platform alone.
export {
  readWorkspaceConfigSource,
  validateWorkspaceConfigSource,
  writeWorkspaceConfigSource,
  WorkspaceConfigConflictError,
  WorkspaceConfigInvalidError,
  type WorkspaceConfigSource,
  type ConfigIssue,
} from '@anvio/workspace';
