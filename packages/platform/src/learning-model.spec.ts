import type { ModelProvider } from '@anvio/core';
import { describe, expect, it, vi } from 'vitest';
import { resolveLearningModel } from './learning-model.js';

const model = (providerId: string) => ({ providerId }) as ModelProvider;

describe('resolveLearningModel', () => {
  it('prefers a configured API provider', async () => {
    const token = vi.fn(async () => 'test-token');
    expect((await resolveLearningModel(model('openai'), token))?.providerId).toBe('openai');
    expect(token).not.toHaveBeenCalled();
  });

  it('uses the Claude Code login instead of the mock', async () => {
    const found = await resolveLearningModel(model('mock'), async () => 'test-token');
    expect(found?.providerId).toBe('claude-code');
  });

  it('has no model without a login, or when it cannot be read', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(await resolveLearningModel(undefined, async () => null)).toBeUndefined();
    expect(
      await resolveLearningModel(undefined, async () => Promise.reject(new Error('bad key'))),
    ).toBeUndefined();
    vi.restoreAllMocks();
  });
});
