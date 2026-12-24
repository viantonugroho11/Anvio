import { existsSync } from 'node:fs';
import type { Options, SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ClaudeCodeModelProvider } from './claude-code-model.js';

function provider(result: Record<string, unknown> | undefined, seen: { options?: Options } = {}) {
  return new ClaudeCodeModelProvider({
    oauthToken: 'test-token',
    queryImpl: async function* (params) {
      seen.options = params.options;
      if (result) {
        yield {
          type: 'result',
          usage: { input_tokens: 3, output_tokens: 2 },
          is_error: false,
          ...result,
        } as unknown as SDKMessage;
      }
    },
  });
}
const request = { messages: [{ role: 'user' as const, content: 'hi' }], systemPrompt: 'Be brief' };

describe('ClaudeCodeModelProvider', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('answers without tools, settings or a saved session', async () => {
    const seen: { options?: Options } = {};
    const response = await provider({ subtype: 'success', result: '{"a":1}' }, seen).chat(request);

    expect(response).toMatchObject({ content: '{"a":1}', usage: { totalTokens: 5 } });
    expect(seen.options).toMatchObject({
      systemPrompt: 'Be brief',
      tools: [],
      settingSources: [],
      strictMcpConfig: true,
      persistSession: false,
      maxTurns: 1,
    });
  });

  it('gives each call its own config directory, so no account details reach the model', async () => {
    vi.stubEnv('CLAUDE_CONFIG_DIR', '/home/someone/.claude');
    const first: { options?: Options } = {};
    const second: { options?: Options } = {};
    await provider({ subtype: 'success', result: 'ok' }, first).chat(request);
    await expect(provider(undefined, second).chat(request)).rejects.toThrow();

    const dirs = [first, second].map((seen) => seen.options!.env!.CLAUDE_CONFIG_DIR!);
    expect(dirs).not.toContain('/home/someone/.claude');
    expect(new Set(dirs).size).toBe(2);
    expect(dirs.some((dir) => existsSync(dir))).toBe(false);
    expect(first.options?.env?.CLAUDE_CODE_DISABLE_ENVIRONMENT_INFO).toBe('1');
  });

  it('uses the login even when an API key is set', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'test-key');
    const seen: { options?: Options } = {};
    await provider({ subtype: 'success', result: 'ok' }, seen).chat(request);
    expect(seen.options?.env?.ANTHROPIC_API_KEY).toBeUndefined();
    expect(seen.options?.env?.CLAUDE_CODE_OAUTH_TOKEN).toBe('test-token');
  });

  it.each([
    [{ subtype: 'success', is_error: true, result: 'Invalid token' }, /Invalid token/],
    [{ subtype: 'error_during_execution', errors: ['boom'] }, /boom/],
    [undefined, /without an answer/],
  ])('throws when there is no answer (%#)', async (result, message) => {
    await expect(provider(result).chat(request)).rejects.toThrow(message);
  });
});
