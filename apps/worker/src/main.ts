import { initObservability, shutdownObservability } from '@anvio/observability';
import {
  createPlatform,
  DEFAULT_SHUTDOWN_TIMEOUT_MS,
  resolveDrainTimeoutMs,
  exitOnShutdownSignals,
  installProcessErrorGuards,
  registerGatewayWorker,
  runShutdownSteps,
} from '@anvio/platform';

async function main() {
  installProcessErrorGuards('worker');
  initObservability({
    serviceName: process.env.OTEL_SERVICE_NAME ?? 'anvio-worker',
    enabled: process.env.ANVIO_OTEL_ENABLED === 'true' || !!process.env.OTEL_EXPORTER_OTLP_ENDPOINT,
  });

  const platform = await createPlatform({
    workspacePath: process.env.ANVIO_WORKSPACE,
    anthropicApiKey: process.env.ANTHROPIC_API_KEY,
  });

  const worker = await registerGatewayWorker(platform);
  console.log('Worker ready — use `anvio gateway start` for unified Hermes-style daemon');

  const drainMs = resolveDrainTimeoutMs();
  exitOnShutdownSignals('worker', () =>
    runShutdownSteps(
      'worker',
      [
        // Let running and queued turns finish before the channels stop (R-01).
        { name: 'drain runs', run: () => worker.drain(drainMs) },
        { name: 'platform', run: () => platform.shutdown() },
        { name: 'observability', run: () => shutdownObservability() },
      ],
      drainMs + DEFAULT_SHUTDOWN_TIMEOUT_MS,
    ),
  );
}

// A failed boot must exit non-zero, or a supervisor treats it as a clean stop.
main().catch((err) => {
  console.error('[worker] failed to start:', err);
  process.exit(1);
});
