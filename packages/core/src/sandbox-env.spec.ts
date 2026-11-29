import { describe, expect, it } from 'vitest';
import { buildChildEnv } from './sandbox-env.js';

describe('buildChildEnv', () => {
  const host = {
    PATH: '/usr/bin',
    HOME: '/home/u',
    ANTHROPIC_API_KEY: 'sk-secret',
    JWT_SECRET: 'jwt',
    GITHUB_TOKEN: 'gh',
  };

  it('drops secrets from the host environment', () => {
    const env = buildChildEnv({}, host);
    expect(env).toEqual({ PATH: '/usr/bin', HOME: '/home/u' });
  });

  it('keeps explicitly configured values', () => {
    const env = buildChildEnv({ GITHUB_TOKEN: 'explicit' }, host);
    expect(env.GITHUB_TOKEN).toBe('explicit');
    expect(env.ANTHROPIC_API_KEY).toBeUndefined();
  });

  it('honours ANVIO_CHILD_ENV_PASSTHROUGH', () => {
    const env = buildChildEnv({}, { ...host, ANVIO_CHILD_ENV_PASSTHROUGH: 'GITHUB_TOKEN' });
    expect(env.GITHUB_TOKEN).toBe('gh');
    expect(env.JWT_SECRET).toBeUndefined();
  });
});
