import type { AgentDefinition } from '@anvio/core';
import type { AgentCard } from '@a2a-js/sdk';
import { A2A_PROTOCOL_VERSION } from '@a2a-js/sdk';

export interface AgentCardBuilderOptions {
  baseUrl: string;
  provider?: { organization: string; url: string };
  /** Advertise X-API-Key / Bearer security schemes (T-052). */
  authEnabled?: boolean;
  pushNotifications?: boolean;
}

function securityFor(authEnabled: boolean): Pick<AgentCard, 'securitySchemes' | 'securityRequirements'> {
  if (!authEnabled) return { securitySchemes: {}, securityRequirements: [] };
  return {
    securitySchemes: {
      apiKey: {
        scheme: {
          $case: 'apiKeySecurityScheme',
          value: { description: 'Anvio A2A API key', location: 'header', name: 'X-API-Key' },
        },
      },
      bearer: {
        scheme: {
          $case: 'httpAuthSecurityScheme',
          value: { description: 'Anvio A2A API key as Bearer token', scheme: 'Bearer', bearerFormat: '' },
        },
      },
    },
    // Either scheme satisfies the requirement (OR semantics across entries).
    securityRequirements: [
      { schemes: { apiKey: { list: [] } } },
      { schemes: { bearer: { list: [] } } },
    ],
  };
}

/**
 * Converts an Anvio AgentDefinition into an A2A v1.0 AgentCard
 * using the official SDK types.
 */
export function buildAgentCard(
  agent: AgentDefinition,
  options: AgentCardBuilderOptions,
): AgentCard {
  const baseUrl = options.baseUrl.replace(/\/$/, '');
  const security = securityFor(options.authEnabled ?? false);

  return {
    name: agent.metadata.name,
    description: agent.spec.description ?? '',
    version: agent.metadata.version ?? '1.0.0',
    provider: options.provider ?? {
      organization: 'Anvio',
      url: baseUrl,
    },
    supportedInterfaces: [
      {
        url: `${baseUrl}/a2a`,
        protocolBinding: 'JSONRPC',
        tenant: '',
        protocolVersion: A2A_PROTOCOL_VERSION,
      },
      {
        url: `${baseUrl}/a2a`,
        protocolBinding: 'HTTP+JSON',
        tenant: '',
        protocolVersion: A2A_PROTOCOL_VERSION,
      },
    ],
    capabilities: {
      streaming: true,
      pushNotifications: options.pushNotifications ?? false,
      extensions: [],
      extendedAgentCard: false,
    },
    skills: (agent.spec.skills ?? []).map((s: string) => ({
      id: s,
      name: s,
      description: '',
      tags: [],
      examples: [],
      inputModes: ['text'],
      outputModes: ['text'],
      securityRequirements: [],
    })),
    ...security,
    defaultInputModes: ['text'],
    defaultOutputModes: ['text'],
    documentationUrl: '',
    signatures: [],
  };
}

export function buildAgentCards(
  agents: AgentDefinition[],
  options: AgentCardBuilderOptions,
): AgentCard[] {
  return agents.map((a) => buildAgentCard(a, options));
}
