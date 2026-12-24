import type { ModelProvider } from '@anvio/core';
import { ClaudeCodeModelProvider } from '@anvio/runtimes';

/**
 * The model behind summaries, memory reviews and skill reviews.
 *
 * A configured API provider comes first. Agents on `runtime: claude-code` often
 * have none, and their learning loop then stored cut-off excerpts and no facts, so
 * the Claude Code login is used instead.
 */
export async function resolveLearningModel(
  configured: ModelProvider | undefined,
  claudeCodeToken: () => Promise<string | null>,
): Promise<ModelProvider | undefined> {
  if (configured && configured.providerId !== 'mock') return configured;
  try {
    const oauthToken = await claudeCodeToken();
    return oauthToken ? new ClaudeCodeModelProvider({ oauthToken }) : undefined;
  } catch (error) {
    console.warn(
      '[platform] Claude Code login could not be read; learning runs without a model:',
      error instanceof Error ? error.message : error,
    );
    return undefined;
  }
}
