import { KeyedSerialQueue } from '@anvio/core';
import type { A2AConfig, AgentDefinition, AgentRuntime, StoredSession } from '@anvio/core';
import { A2AServer } from '@anvio/a2a';
import type { A2AServerConfig } from '@anvio/a2a';
import { TaskState, Role } from '@a2a-js/sdk';
import { AgentEvent, type RequestContext } from '@a2a-js/sdk/server';
import type { Workspace } from '@anvio/workspace';
import type { RunAdmission } from './run-admission.js';
import { storedSessionToRuntime } from './session-runtime.js';

export interface A2ABootstrapOptions {
  config: A2AConfig;
  workspace: Workspace;
  runtime: AgentRuntime;
  /** Shared with the gateway worker: concurrency cap, session queue and drain. */
  runAdmission: RunAdmission;
  /** Workspace default agent; answers A2A requests when it is exposed. */
  defaultAgent?: string;
  gatewayBaseUrl: string;
  userBuilder?: A2AServerConfig['userBuilder'];
}

const A2A_CHANNEL = 'a2a';
const SHUTDOWN_MESSAGE = 'The agent service is restarting. Please send the request again.';

interface ActiveTask {
  sessionId?: string;
  /** True once the turn left the queue and owns the session's runtime. */
  started: boolean;
  cancelled: boolean;
}

export async function bootstrapA2A(options: A2ABootstrapOptions): Promise<A2AServer> {
  const { config, workspace, runtime, runAdmission, gatewayBaseUrl } = options;

  const allAgents = await workspace.loader.listAgents();
  const agentDefs: AgentDefinition[] = [];

  for (const name of allAgents) {
    if (config.agents !== '*' && !config.agents.includes(name)) continue;
    try {
      agentDefs.push(await workspace.loader.loadAgent(name));
    } catch {
      // skip agents that fail to load
    }
  }

  if (agentDefs.length === 0) {
    throw new Error('A2A enabled but no agents found to expose');
  }

  // One agent answers, and the Agent Card describes the first entry, so the
  // workspace default goes first rather than whichever file sorts first.
  const defaultIndex = agentDefs.findIndex((a) => a.metadata.name === options.defaultAgent);
  if (defaultIndex > 0) agentDefs.unshift(...agentDefs.splice(defaultIndex, 1));
  const agent = agentDefs[0]!;

  const activeTasks = new Map<string, ActiveTask>();
  const sessionLookups = new KeyedSerialQueue();

  /** One session per caller and A2A context, so follow-up messages keep history (T-049). */
  const resolveSession = (request: RequestContext): Promise<StoredSession> => {
    // The authenticated caller is part of the key: a context id is chosen by the
    // client and must not open another caller's conversation.
    const caller = request.context.user?.userName ?? '';
    const threadId = JSON.stringify([caller, agent.metadata.name, request.contextId]);
    return sessionLookups.run(
      threadId,
      async () =>
        (await workspace.sessions.getByChannelThread(A2A_CHANNEL, threadId)) ??
        (await workspace.sessions.create({
          userId: 'a2a-remote',
          agentName: agent.metadata.name,
          channel: A2A_CHANNEL,
          channelThread: { channel: A2A_CHANNEL, threadId },
          messages: [],
          status: 'idle',
        })),
    );
  };

  /** Runs one turn and returns the reply; throws when the turn did not complete. */
  const runTurn = async (sessionId: string, content: string, task: ActiveTask): Promise<string> => {
    // Read inside the queue: the turn ahead of this one may have added messages.
    const stored = await workspace.sessions.get(sessionId);
    if (!stored) throw new Error('A2A session no longer exists');
    await workspace.sessions.update(sessionId, { status: 'calling_model' });

    let reply = '';
    let vendorSessions = stored.metadata?.vendorSessions as Record<string, string> | undefined;
    try {
      const events = runtime.stream(storedSessionToRuntime(stored), agent, { content });
      for await (const event of events) {
        // `runtime.stop` cannot reach a turn that is still being set up, nor a
        // vendor runtime; leaving the loop ends both at their next event.
        if (task.cancelled) break;
        if (event.type === 'chunk' && event.delta) reply += event.delta;
        if (event.type === 'error') throw new Error(event.error ?? 'Agent runtime error');
        if (event.type === 'approval_required') {
          throw new Error(
            `Tool ${event.request.toolName ?? 'call'} needs human approval, which cannot be given over A2A`,
          );
        }
        if (event.type === 'done' && event.vendorSessionId && event.runtimeId) {
          vendorSessions = { ...vendorSessions, [event.runtimeId]: event.vendorSessionId };
        }
      }
      if (task.cancelled) throw new Error('Task was canceled');
    } catch (error) {
      await workspace.sessions.update(sessionId, { status: 'failed' });
      throw error;
    }

    await workspace.sessions.update(sessionId, {
      messages: [
        ...stored.messages,
        { role: 'user', content },
        { role: 'assistant', content: reply },
      ],
      status: 'completed',
      metadata: { ...stored.metadata, ...(vendorSessions ? { vendorSessions } : {}) },
    });
    return reply;
  };

  const onMessage: A2AServerConfig['onMessage'] = async (requestContext, eventBus) => {
    const content = requestContext.userMessage.parts
      .filter((p) => p.content?.$case === 'text')
      .map((p) => (p.content as { $case: 'text'; value: string }).value)
      .join('\n');

    const { taskId } = requestContext;
    const task: ActiveTask = { started: false, cancelled: false };
    activeTasks.set(taskId, task);

    const finish = (state: TaskState, text: string): void => {
      // The executor has already published the terminal canceled status.
      if (task.cancelled) return;
      eventBus.publish(terminalStatus(requestContext, state, text));
    };

    try {
      const { id: sessionId } = await resolveSession(requestContext);
      task.sessionId = sessionId;
      await runAdmission.run(
        sessionId,
        async () => {
          if (task.cancelled) return;
          task.started = true;
          try {
            finish(TaskState.TASK_STATE_COMPLETED, await runTurn(sessionId, content, task));
          } finally {
            // From here on the session may belong to the next turn in the queue.
            task.started = false;
          }
        },
        () => finish(TaskState.TASK_STATE_FAILED, SHUTDOWN_MESSAGE),
      );
    } catch (error) {
      finish(TaskState.TASK_STATE_FAILED, error instanceof Error ? error.message : String(error));
    } finally {
      activeTasks.delete(taskId);
    }
  };

  const onCancel = async (taskId: string): Promise<void> => {
    const task = activeTasks.get(taskId);
    if (!task) return;
    task.cancelled = true;
    // A queued task must not stop the turn that is running ahead of it.
    if (task.started && task.sessionId) await runtime.stop?.(task.sessionId);
  };

  return new A2AServer({
    host: '0.0.0.0',
    port: 0,
    agents: agentDefs,
    cardOptions: {
      baseUrl: gatewayBaseUrl,
      provider: config.provider,
      authEnabled: config.auth?.enabled ?? true,
      pushNotifications: config.pushNotifications,
    },
    onMessage,
    onCancel,
    enablePushNotifications: config.pushNotifications,
    userBuilder: options.userBuilder,
  });
}

function terminalStatus(request: RequestContext, state: TaskState, text: string) {
  const { taskId, contextId } = request;
  const suffix = state === TaskState.TASK_STATE_COMPLETED ? 'response' : 'error';
  return AgentEvent.statusUpdate({
    taskId,
    contextId,
    status: {
      state,
      message: {
        messageId: `${taskId}-${suffix}`,
        contextId,
        taskId,
        role: Role.ROLE_AGENT,
        parts: [
          {
            content: { $case: 'text' as const, value: text },
            metadata: undefined,
            filename: '',
            mediaType: 'text/plain',
          },
        ],
        metadata: undefined,
        extensions: [],
        referenceTaskIds: [],
      },
      timestamp: new Date().toISOString(),
    },
    metadata: undefined,
  });
}
