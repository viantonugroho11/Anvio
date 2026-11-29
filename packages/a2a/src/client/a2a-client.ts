import { randomUUID } from 'node:crypto';
import type { AgentCard, Task, Message, SendMessageRequest } from '@a2a-js/sdk';
import { Role } from '@a2a-js/sdk';
import {
  ClientFactory,
  DefaultAgentCardResolver,
  JsonRpcTransportFactory,
  RestTransportFactory,
  type Client,
} from '@a2a-js/sdk/client';

export interface A2AClientOptions {
  baseUrl: string;
  apiKey?: string;
  bearerToken?: string;
  preferredTransport?: 'JSONRPC' | 'HTTP+JSON';
  /** Per-request timeout for non-streaming calls (T-048). Streams are not cut off. */
  timeoutMs?: number;
  /** Override for tests. */
  fetchImpl?: typeof fetch;
}

/**
 * Wraps fetch so every SDK request (card, JSON-RPC, REST) carries the configured
 * credentials and a timeout. `X-API-Key` and `Authorization: Bearer` match what the
 * Anvio A2A server accepts (`anvio-user-builder.ts`).
 */
export function createA2AFetch(options: A2AClientOptions): typeof fetch {
  const baseFetch = options.fetchImpl ?? globalThis.fetch;
  return (input, init = {}) => {
    const headers = new Headers(init.headers);
    if (options.apiKey && !headers.has('x-api-key')) headers.set('X-API-Key', options.apiKey);
    if (options.bearerToken && !headers.has('authorization')) {
      headers.set('Authorization', `Bearer ${options.bearerToken}`);
    }
    const isStream = headers.get('accept')?.includes('text/event-stream') ?? false;
    let signal = init.signal ?? undefined;
    if (options.timeoutMs && !isStream) {
      const timeout = AbortSignal.timeout(options.timeoutMs);
      signal = signal ? AbortSignal.any([signal, timeout]) : timeout;
    }
    return baseFetch(input, { ...init, headers, signal });
  };
}

export class A2AClient {
  private sdkClient?: Client;
  private cachedCard?: AgentCard;
  private readonly options: A2AClientOptions;
  private readonly fetchImpl: typeof fetch;

  constructor(options: A2AClientOptions) {
    this.options = options;
    this.fetchImpl = createA2AFetch(options);
  }

  async getAgentCard(): Promise<AgentCard> {
    if (!this.cachedCard) {
      await this.getClient();
      this.cachedCard = (this.sdkClient as any).agentCard ?? await this.fetchCard();
    }
    return this.cachedCard!;
  }

  async sendMessage(
    content: string,
    opts?: { contextId?: string; metadata?: Record<string, unknown> },
  ): Promise<Task> {
    const client = await this.getClient();
    const message = this.buildMessage(content, opts?.contextId);
    const request: SendMessageRequest = {
      tenant: '',
      message,
      metadata: opts?.metadata as any,
      configuration: undefined,
    };
    const result = await client.sendMessage(request);
    return result as Task;
  }

  async *sendStreamingMessage(
    content: string,
    opts?: { contextId?: string },
  ): AsyncGenerator<any> {
    const client = await this.getClient();
    const message = this.buildMessage(content, opts?.contextId);
    const request: SendMessageRequest = {
      tenant: '',
      message,
      configuration: undefined,
      metadata: undefined,
    };
    const stream = client.sendMessageStream(request);
    for await (const event of stream) {
      yield event;
    }
  }

  async getTask(taskId: string): Promise<Task> {
    const client = await this.getClient();
    return client.getTask({ id: taskId, tenant: '' });
  }

  async cancelTask(taskId: string): Promise<Task> {
    const client = await this.getClient();
    return client.cancelTask({ id: taskId, tenant: '', metadata: undefined });
  }

  private async getClient(): Promise<Client> {
    if (!this.sdkClient) {
      const factory = new ClientFactory({
        transports: [
          new JsonRpcTransportFactory({ fetchImpl: this.fetchImpl }),
          new RestTransportFactory({ fetchImpl: this.fetchImpl }),
        ],
        preferredTransports: [this.options.preferredTransport ?? 'JSONRPC'],
        cardResolver: new DefaultAgentCardResolver({ fetchImpl: this.fetchImpl }),
      });

      this.sdkClient = await factory.createFromUrl(this.options.baseUrl);
    }
    return this.sdkClient;
  }

  private buildMessage(content: string, contextId?: string): Message {
    return {
      messageId: randomUUID(),
      contextId: contextId ?? '',
      taskId: '',
      role: Role.ROLE_USER,
      parts: [{
        content: { $case: 'text' as const, value: content },
        metadata: undefined,
        filename: '',
        mediaType: 'text/plain',
      }],
      metadata: undefined,
      extensions: [],
      referenceTaskIds: [],
    };
  }

  private async fetchCard(): Promise<AgentCard> {
    const url = `${this.options.baseUrl.replace(/\/$/, '')}/.well-known/agent.json`;
    const res = await this.fetchImpl(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`Agent Card fetch failed: ${res.status}`);
    return (await res.json()) as AgentCard;
  }
}
