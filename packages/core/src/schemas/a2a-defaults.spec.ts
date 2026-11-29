import { describe, expect, it } from 'vitest';
import { a2aConfigSchema } from './workspace.schema.js';

describe('a2a config defaults (T-052)', () => {
  it('is secure by default', () => {
    const cfg = a2aConfigSchema.parse({});
    expect(cfg.auth.enabled).toBe(true);
    expect(cfg.pushNotifications).toBe(false);
  });

  it('still allows explicit opt-out', () => {
    const cfg = a2aConfigSchema.parse({ auth: { enabled: false }, pushNotifications: true });
    expect(cfg.auth.enabled).toBe(false);
    expect(cfg.pushNotifications).toBe(true);
  });
});
