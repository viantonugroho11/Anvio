import http, { type ServerResponse } from 'node:http';
import { URL } from 'node:url';
import { WebSocketServer, WebSocket } from 'ws';
import { EventSubjects, type AgentRunChunkData, type AgentRunCompletedData } from '@anvio/events';
import { WebChatChannel } from '@anvio/channels';
import { initObservability, shutdownObservability } from '@anvio/observability';
import { DEFAULT_SHUTDOWN_TIMEOUT_MS, runShutdownSteps } from './process-guards.js';
import { resolveDrainTimeoutMs } from './run-drain.js';
import type { AddressInfo } from 'node:net';
import { createPlatform, type PlatformOptions } from './index.js';
import { registerGatewayWorker } from './gateway-worker.js';
import { handleGatewayHttp } from './gateway-http.js';
import { assertSafeBinding, isLoopbackHost } from './http-binding.js';

export interface UnifiedGatewayOptions {
  workspacePath?: string;
  /** 0 picks a free port; the handle reports the one actually bound. */
  port?: number;
  host?: string;
  anthropicApiKey?: string;
  /** Extra platform options (e.g. `simulation` for end-to-end tests). */
  platform?: Omit<PlatformOptions, 'workspacePath' | 'anthropicApiKey'>;
}

export interface UnifiedGatewayHandle {
  port: number;
  shutdown: () => Promise<void>;
}

const sessionClients = new Map<string, Set<WebSocket>>();

function broadcastToSession(sessionId: string, data: unknown): void {
  const clients = sessionClients.get(sessionId);
  if (!clients) return;
  const payload = JSON.stringify(data);
  for (const ws of clients) {
    if (ws.readyState === WebSocket.OPEN) ws.send(payload);
  }
}

/**
 * Hermes-style unified gateway: one process for channels, worker, REST API, and WebSocket.
 */
export async function startUnifiedGateway(
  options: UnifiedGatewayOptions = {},
): Promise<UnifiedGatewayHandle> {
  initObservability({
    serviceName: process.env.OTEL_SERVICE_NAME ?? 'anvio-gateway',
    enabled: process.env.ANVIO_OTEL_ENABLED === 'true' || !!process.env.OTEL_EXPORTER_OTLP_ENDPOINT,
  });

  const platform = await createPlatform({
    ...options.platform,
    workspacePath: options.workspacePath ?? process.env.ANVIO_WORKSPACE,
    anthropicApiKey: options.anthropicApiKey ?? process.env.ANTHROPIC_API_KEY,
  });

  const worker = await registerGatewayWorker(platform);

  const webChat = new WebChatChannel();
  await webChat.start();

  await platform.eventBus.subscribeCore<AgentRunChunkData>(
    EventSubjects.AGENT_RUN_CHUNK,
    async (event) => {
      broadcastToSession(event.data.sessionId, {
        type: 'chunk',
        sessionId: event.data.sessionId,
        delta: event.data.delta,
      });
    },
  );

  await platform.eventBus.subscribeCore<AgentRunCompletedData>(
    EventSubjects.AGENT_RUN_COMPLETED,
    async (event) => {
      broadcastToSession(event.data.sessionId, {
        type: 'done',
        sessionId: event.data.sessionId,
        content: event.data.content,
        usage: event.data.usage,
      });
    },
  );

  const port = options.port ?? parseInt(process.env.ANVIO_GATEWAY_PORT ?? '3001', 10);
  // Loopback by default, matching `apps/api` since ADR-0018. This served
  // `/api/*` on every interface while the other surface had already been pulled
  // back, so the hardening was one `anvio gateway start` away from irrelevant
  // (issue #42).
  const host = options.host ?? process.env.ANVIO_GATEWAY_HOST ?? '127.0.0.1';

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
    const handled = await handleGatewayHttp(platform, req, res, url.pathname);
    if (!handled) {
      json(res, 404, { error: 'Not found' });
    }
  });

  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws, req) => {
    const url = new URL(req.url ?? '/', `http://${req.headers.host}`);
    const token = url.searchParams.get('token') ?? undefined;
    const sessionId = url.searchParams.get('sessionId');

    if (platform.auth.enabled && !token) {
      ws.close(4001, 'Unauthorized');
      return;
    }
    if (!sessionId) {
      ws.close(4002, 'sessionId required');
      return;
    }

    if (!sessionClients.has(sessionId)) sessionClients.set(sessionId, new Set());
    sessionClients.get(sessionId)!.add(ws);
    webChat.registerClient(sessionId, { sessionId, send: (data) => ws.send(data) });

    ws.on('message', async (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as {
          type: string;
          sessionId: string;
          content: string;
        };
        if (msg.type === 'message' && msg.content) {
          const stored = await platform.workspace.sessions.get(sessionId);
          if (!stored) {
            ws.send(JSON.stringify({ type: 'error', error: 'Session not found' }));
            return;
          }
          // Not awaited: on the local bus that would hold this handler for the
          // whole turn, and a run failure would surface as "Invalid message format".
          platform.eventBus
            .publish(EventSubjects.AGENT_RUN_REQUESTED, 'anvio.agent.run.requested', {
              sessionId,
              userId: stored.userId,
              agentId: stored.agentName,
              content: msg.content,
              channel: stored.channel,
              detached: stored.detached,
            })
            .catch((error: unknown) => {
              console.error(
                `[gateway] run for session ${sessionId} failed to dispatch:`,
                error instanceof Error ? error.message : error,
              );
            });
        }
      } catch {
        ws.send(JSON.stringify({ type: 'error', error: 'Invalid message format' }));
      }
    });

    ws.on('close', () => {
      sessionClients.get(sessionId)?.delete(ws);
      webChat.unregisterClient(sessionId);
    });
  });

  // Refuses to open the port at all when an unauthenticated surface would be
  // reachable off loopback. Checked here rather than at the caller for the same
  // reason as `apps/api`: it needs the resolved auth state, and it decides
  // whether to listen.
  assertSafeBinding({
    host,
    authEnabled: platform.auth.enabled,
    allowInsecure: process.env.ANVIO_API_ALLOW_INSECURE === 'true',
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => resolve());
  });
  const boundPort = (server.address() as AddressInfo | null)?.port ?? port;

  const storage = platform.workspace.config.spec.storage.provider;
  const reach = isLoopbackHost(host) ? 'this machine only' : `reachable on ${host}`;
  console.log(
    `Anvio unified gateway on http://${host}:${boundPort} — ${reach}, ` +
      `auth ${platform.auth.enabled ? 'enabled' : 'disabled'}`,
  );
  console.log(`  REST API   /api/*`);
  console.log(`  WebSocket  /ws?sessionId=<id>`);
  console.log(`  Health     /health · /readyz`);
  console.log(`  Sessions   ${storage} store · Channel Hub active · Cron/automation running`);

  // Stop taking requests, drain agent turns, stop producers, close the bus,
  // then flush telemetry.
  // The old order closed the event bus before the hook and automation engines
  // that publish to it, and one failing step skipped every step after it.
  const shutdown = async () => {
    const serverClosed = new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
    server.closeIdleConnections?.();
    const drainMs = resolveDrainTimeoutMs();
    await runShutdownSteps(
      'gateway',
      [
        // Drain first: running turns still deliver through web chat and the
        // channels that platform.shutdown() stops (R-01).
        { name: 'drain runs', run: () => worker.drain(drainMs) },
        { name: 'web chat', run: () => webChat.stop() },
        { name: 'platform', run: () => platform.shutdown() },
        { name: 'http server', run: () => serverClosed },
        { name: 'observability', run: () => shutdownObservability() },
      ],
      drainMs + DEFAULT_SHUTDOWN_TIMEOUT_MS,
    );
  };

  return { port: boundPort, shutdown };
}

function json(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}
