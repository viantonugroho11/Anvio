import { afterEach, describe, expect, it } from 'vitest';
import { resolveEnv } from './mcp-stdio-client.js';

describe('MCP stdio resolveEnv (T-047)', () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });

  it('does not leak host secrets but resolves ${VAR} in the server env block', () => {
    process.env.ANTHROPIC_API_KEY = 'sk-secret';
    process.env.GITHUB_TOKEN = 'gh';
    const env = resolveEnv({ GITHUB_TOKEN: '${GITHUB_TOKEN}' });
    expect(env.ANTHROPIC_API_KEY).toBeUndefined();
    expect(env.GITHUB_TOKEN).toBe('gh');
    expect(env.PATH).toBe(process.env.PATH);
  });
});
