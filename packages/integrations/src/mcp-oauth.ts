import { randomBytes } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  UnauthorizedError,
  type OAuthClientProvider,
} from '@modelcontextprotocol/sdk/client/auth.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type {
  OAuthClientInformationMixed,
  OAuthClientMetadata,
  OAuthTokens,
} from '@modelcontextprotocol/sdk/shared/auth.js';
import type { McpServerSpec } from '@anvio/core';
import { resolveHeaders } from './mcp-http-client.js';

const LOGIN_TIMEOUT_MS = 5 * 60_000;

/** Encrypted at rest by whoever implements it; the payload holds refresh tokens. */
export interface McpOAuthStore {
  load(serverId: string): Promise<string | null>;
  save(serverId: string, payload: string): Promise<void>;
  delete(serverId: string): Promise<void>;
}

interface OAuthState {
  /** Credentials are only ever used for the URL they were issued for. */
  url: string;
  redirectUrl: string;
  client?: OAuthClientInformationMixed;
  tokens?: OAuthTokens;
}

/** Keeps one server's client registration and tokens; the SDK drives the flow and the refresh. */
class StoredOAuthProvider implements OAuthClientProvider {
  private verifier = '';

  constructor(
    private readonly serverId: string,
    private readonly spec: McpServerSpec,
    private readonly store: McpOAuthStore,
    private state_: OAuthState,
    /** Absent in the gateway, where nobody can open a browser. */
    private readonly login?: { state: string; openUrl: (url: string) => void },
  ) {}

  get redirectUrl(): string {
    return this.state_.redirectUrl;
  }

  get clientMetadata(): OAuthClientMetadata {
    return {
      client_name: 'Anvio',
      redirect_uris: [this.state_.redirectUrl],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: this.spec.oauth?.clientSecret ? 'client_secret_post' : 'none',
      ...(this.spec.oauth?.scope ? { scope: this.spec.oauth.scope } : {}),
    };
  }

  state(): string {
    return this.login?.state ?? '';
  }

  clientInformation(): OAuthClientInformationMixed | undefined {
    const { clientId, clientSecret } = this.spec.oauth ?? {};
    if (!clientId) return this.state_.client;
    // Keep the issuer the SDK stamped on it, so the secret stays with that server.
    if (this.state_.client?.client_id === clientId) return this.state_.client;
    return { client_id: clientId, ...(clientSecret ? { client_secret: clientSecret } : {}) };
  }

  async saveClientInformation(client: OAuthClientInformationMixed): Promise<void> {
    await this.update({ client });
  }

  tokens(): OAuthTokens | undefined {
    return this.state_.tokens;
  }

  async saveTokens(tokens: OAuthTokens): Promise<void> {
    await this.update({ tokens });
  }

  redirectToAuthorization(url: URL): void {
    if (!this.login) throw loginRequired(this.serverId);
    this.login.openUrl(url.toString());
  }

  saveCodeVerifier(verifier: string): void {
    this.verifier = verifier;
  }

  codeVerifier(): string {
    return this.verifier;
  }

  async invalidateCredentials(
    scope: 'all' | 'client' | 'tokens' | 'verifier' | 'discovery',
  ): Promise<void> {
    if (scope === 'verifier' || scope === 'discovery') return;
    // `anvio mcp login` in another process may have replaced the tokens we hold.
    const stored = await loadState(this.serverId, this.spec, this.store);
    if (stored?.tokens && stored.tokens.access_token !== this.state_.tokens?.access_token) {
      this.state_ = stored;
      return;
    }
    await this.update({
      tokens: undefined,
      ...(scope === 'tokens' ? {} : { client: undefined }),
    });
  }

  private async update(change: Partial<OAuthState>): Promise<void> {
    this.state_ = { ...this.state_, ...change };
    await this.store.save(this.serverId, JSON.stringify(this.state_));
  }
}

function loginRequired(serverId: string): Error {
  return new Error(`MCP server ${serverId} needs a login. Run: anvio mcp login ${serverId}`);
}

async function loadState(
  serverId: string,
  spec: McpServerSpec,
  store: McpOAuthStore,
): Promise<OAuthState | undefined> {
  const raw = await store.load(serverId);
  if (!raw) return undefined;
  const state = JSON.parse(raw) as OAuthState;
  return state.url === spec.url ? state : undefined;
}

/** Provider for a running gateway: uses and refreshes stored tokens, never opens a browser. */
export async function createMcpOAuthProvider(
  serverId: string,
  spec: McpServerSpec,
  store: McpOAuthStore | undefined,
): Promise<OAuthClientProvider> {
  if (!store) {
    throw new Error(
      `MCP server ${serverId} uses auth: oauth, which needs ANVIO_CONNECTION_ENCRYPTION_KEY to store its tokens`,
    );
  }
  const state = await loadState(serverId, spec, store);
  if (!state?.tokens) throw loginRequired(serverId);
  return new StoredOAuthProvider(serverId, spec, store, state);
}

export interface McpLoginOptions {
  serverId: string;
  spec: McpServerSpec;
  store: McpOAuthStore;
  /** Shows the authorization URL to the user. */
  openUrl: (url: string) => void;
  /**
   * Resolves to the URL the browser ended on, for a login from another machine
   * where the callback on 127.0.0.1 cannot be reached.
   */
  pastedUrl?: Promise<string>;
  timeoutMs?: number;
}

/** Run the browser login for one server and store its tokens. */
export async function loginMcpServer(options: McpLoginOptions): Promise<void> {
  const { serverId, spec, store } = options;
  if (spec.transport !== 'http' || !spec.url) {
    throw new Error(`MCP server ${serverId} is not an http server`);
  }
  const state = randomBytes(24).toString('base64url');
  const callback = await listenForCallback(spec.oauth?.redirectPort ?? 0, state);
  try {
    // Starts from nothing, so a login also repairs a revoked or half-registered client.
    const provider = new StoredOAuthProvider(
      serverId,
      spec,
      store,
      { url: spec.url, redirectUrl: callback.url },
      { state, openUrl: options.openUrl },
    );
    const transport = new StreamableHTTPClientTransport(new URL(spec.url), {
      authProvider: provider,
      requestInit: { headers: resolveHeaders(spec) },
    });
    const client = new Client({ name: 'anvio', version: '1.0.0' }, { capabilities: {} });
    try {
      await client.connect(transport);
      throw new Error(
        `MCP server ${serverId} answered without a login; remove auth: oauth from its entry`,
      );
    } catch (error) {
      if (!(error instanceof UnauthorizedError)) throw error;
    } finally {
      await client.close();
    }
    const code = await withTimeout(
      Promise.race([
        callback.code,
        ...(options.pastedUrl ? [options.pastedUrl.then((url) => readCode(url, state))] : []),
      ]),
      options.timeoutMs ?? LOGIN_TIMEOUT_MS,
    );
    await transport.finishAuth(code);
  } finally {
    callback.close();
  }
}

function readCode(rawUrl: string, state: string): string {
  const params = new URL(rawUrl.trim(), 'http://127.0.0.1').searchParams;
  // Without this check a page the user visits could log Anvio in to another account.
  if (params.get('state') !== state) throw new Error('Login rejected: the state does not match');
  const error = params.get('error');
  if (error) throw new Error(`Login failed: ${params.get('error_description') ?? error}`);
  const code = params.get('code');
  if (!code) throw new Error('Login failed: the callback carried no code');
  return code;
}

async function listenForCallback(
  port: number,
  state: string,
): Promise<{ url: string; code: Promise<string>; close: () => void }> {
  let settle!: { resolve: (code: string) => void; reject: (error: Error) => void };
  const code = new Promise<string>((resolve, reject) => {
    settle = { resolve, reject };
  });
  // The race may already be over when a late callback fails.
  code.catch(() => undefined);

  const server: Server = createServer((request, response) => {
    const url = request.url ?? '/';
    if (!url.startsWith('/callback')) {
      response.writeHead(404).end();
      return;
    }
    const reply = (status: number, text: string) =>
      response.writeHead(status, { 'content-type': 'text/plain', connection: 'close' }).end(text);
    try {
      const value = readCode(url, state);
      reply(200, 'Anvio is logged in. You can close this tab.');
      settle.resolve(value);
    } catch (error) {
      reply(400, 'Login failed. See the terminal.');
      // A request with a foreign state is not the user's callback: keep waiting.
      const message = error instanceof Error ? error.message : String(error);
      if (!message.includes('state does not match')) settle.reject(new Error(message));
    }
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  const { port: actual } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${actual}/callback`, code, close: () => server.close() };
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Login timed out')), ms);
    promise.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}
