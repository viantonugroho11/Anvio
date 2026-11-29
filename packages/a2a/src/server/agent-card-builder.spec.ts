import { describe, expect, it } from 'vitest';
import type { AgentDefinition } from '@anvio/core';
import { buildAgentCard } from './agent-card-builder.js';

const agent = {
  metadata: { name: 'researcher', version: '1.0.0' },
  spec: { description: 'Research agent', skills: ['web-search'] },
} as unknown as AgentDefinition;

describe('buildAgentCard security (T-052)', () => {
  it('advertises API key and Bearer schemes when auth is enabled', () => {
    const card = buildAgentCard(agent, { baseUrl: 'http://localhost:3000', authEnabled: true });
    expect(Object.keys(card.securitySchemes)).toEqual(['apiKey', 'bearer']);
    expect(card.securitySchemes.apiKey?.scheme).toMatchObject({
      $case: 'apiKeySecurityScheme',
      value: { location: 'header', name: 'X-API-Key' },
    });
    expect(card.securityRequirements).toHaveLength(2);
  });

  it('advertises no security when auth is disabled', () => {
    const card = buildAgentCard(agent, { baseUrl: 'http://localhost:3000', authEnabled: false });
    expect(card.securitySchemes).toEqual({});
    expect(card.securityRequirements).toEqual([]);
  });

  it('push notifications are off unless enabled', () => {
    expect(buildAgentCard(agent, { baseUrl: 'http://x' }).capabilities?.pushNotifications).toBe(false);
    expect(
      buildAgentCard(agent, { baseUrl: 'http://x', pushNotifications: true }).capabilities?.pushNotifications,
    ).toBe(true);
  });
});
