import type { AgentRuntime, SlashCommandRegistry } from '@anvio/core';
import type { RuntimeFactory } from '@anvio/runtimes';
import type { CredentialPoolManager } from '@anvio/core';
import type { AuthProvider, AgentInbox, ChannelHubPort, ModelProvider } from '@anvio/core';
import type { AutomationEngine } from '@anvio/automation';
import type { BlueprintExecutor } from '@anvio/blueprints';
import type { HookEngine } from '@anvio/hooks';
import type { HarnessGateway } from '@anvio/harness';
import type { McpFirstCallGate } from '@anvio/integrations';
import type { LearningEngine } from '@anvio/learning';
import type { ModelProviderRegistry } from '@anvio/models';
import type { ToolGateway } from '@anvio/tools';
import type { WhatsAppChannel } from '@anvio/channels';
import type { EventBusLike } from '@anvio/events';
import type { Workspace } from '@anvio/workspace';

export interface PlatformContext {
  workspace: Workspace;
  auth: AuthProvider;
  runtime: AgentRuntime;
  runtimeFactory: RuntimeFactory;
  eventBus: EventBusLike;
  modelProvider: ModelProvider;
  modelProviders: ModelProviderRegistry;
  /**
   * Present only when ANVIO_CREDENTIALS_PASSPHRASE is set. Absent means the
   * feature is off — never that credentials are stored under a weaker key.
   */
  credentialPools?: CredentialPoolManager;
  channelHub: ChannelHubPort;
  inbox: AgentInbox;
  whatsapp?: WhatsAppChannel;
  blueprintExecutor: BlueprintExecutor;
  automationEngine: AutomationEngine;
  hookEngine: HookEngine;
  harness: HarnessGateway;
  learningEngine: LearningEngine;
  toolGateway: ToolGateway;
  mcpFirstCallGate: McpFirstCallGate;
  /** Human approvals of single tool calls (`approvals.requiredFor`). */
  toolApprovals: import('./tool-approval-gate.js').ToolApprovalGate;
  /** Session-end work waiting for its session to go quiet. */
  learningQueue: import('./session-idle-queue.js').SessionIdleQueue;
  /** Per-session queue, concurrency cap and shutdown drain for every agent turn. */
  runAdmission: import('./run-admission.js').RunAdmission;
  /**
   * Cross-channel slash-command router — see ADR-0023. Every adapter with
   * slash-prefixed traffic dispatches through this before the harness
   * gate. The registry is composed at platform-boot from workspace agents
   * and skills plus built-in commands (`/help`, `/whoami`, `/reset`, …).
   */
  slashCommands: SlashCommandRegistry;
  /**
   * Optional A2A protocol server (ADR-0026). When present, the unified gateway
   * routes `/a2a/*` and `/.well-known/agent.json` through it. Set by the
   * platform boot sequence when `anvio.yaml` enables `a2a`.
   */
  a2aServer?: {
    handleRequest(
      req: import('node:http').IncomingMessage,
      res: import('node:http').ServerResponse,
      pathname: string,
    ): Promise<boolean>;
    stop(): Promise<void>;
  };
  /**
   * Tear down every background task started by createPlatform — channel
   * pollers, cron/automation timers, hook watchers, event-bus connections.
   * Short-lived callers (`anvio run`, `anvio chat`) must call this before
   * exit; otherwise a stale Telegram poller keeps running and quietly eats
   * inbound updates that were meant for the gateway (issue #48).
   *
   * Safe to call more than once. Errors from individual subsystems are
   * logged and do not block teardown of the rest; the whole sequence is capped
   * by a timeout.
   */
  shutdown: () => Promise<void>;
  /**
   * Turn tracker set by `registerGatewayWorker`. While it is draining the
   * gateway reports not-ready on `/readyz` (R-01 / T-067).
   */
  runDrain?: import('./run-drain.js').RunDrain;
}
