import type { McpServerSpec, SlashCommand } from '@anvio/core';
import {
  loginMcpServer,
  type IntegrationRegistry,
  type McpBridge,
  type McpOAuthStore,
} from '@anvio/integrations';

const USAGE =
  'Usage: /mcp [list|health]\n/mcp register <name> <url>: add a remote server and connect it\n/mcp connect <name>: turn a server on, with a login if it needs one';

/** Time to log in on a phone and paste the address back. */
const LOGIN_TIMEOUT_MS = 10 * 60_000;
const MAX_LISTED_TOOLS = 15;

export interface McpCommandOptions {
  registry: IntegrationRegistry;
  bridge: McpBridge;
  oauthStore?: McpOAuthStore;
  /** Makes the tools of new servers visible to agents. */
  reloadCatalog: () => Promise<unknown>;
  /** Servers reach the outside world with this workspace's logins, so not everyone may add one. */
  mayManage: (channel: string, userId: string) => boolean;
}

interface PendingLogin {
  paste: (url: string) => void;
  cancel: () => void;
  /** Settles with the reply once the login is over; never rejects. */
  done: Promise<string>;
}

export function assertMcpServerId(id: string | undefined): asserts id is string {
  if (!id || !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(id)) {
    throw new Error('id must be lowercase a-z, 0-9, _ or -');
  }
}

export function parseRemoteMcpUrl(url: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(`invalid url: ${url}`);
  }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname);
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && local)) {
    throw new Error('remote MCP url must be https (plain http only for localhost)');
  }
  return parsed;
}

/** Channels turn a typed address into a link. */
function linkTarget(text: string): string {
  return /^\[[^\]]*\]\((.+)\)$/.exec(text)?.[1] ?? text.replace(/^<(.+)>$/, '$1');
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** `/mcp [list|health|register|connect]`: see the MCP servers, and add remote ones from chat. */
export function createMcpCommand(options: McpCommandOptions): SlashCommand {
  const { registry, bridge, oauthStore } = options;
  const logins = new Map<string, PendingLogin>();

  /** Turn the server on and list its tools; a server that fails goes back to how it was. */
  const activate = async (
    id: string,
    change: Partial<Pick<McpServerSpec, 'auth'>> = {},
  ): Promise<{ ok: boolean; reply: string }> => {
    const before = await registry.get(id);
    await registry.patch(id, { ...change, enabled: true });
    bridge.invalidate(id);
    const { ok, tools, message } = await bridge.testServer(id);
    if (!ok && before && !before.enabled) {
      await registry.patch(id, { enabled: false });
      bridge.invalidate(id);
    }
    await options.reloadCatalog();
    if (!ok) return { ok, reply: message };
    const names = tools.slice(0, MAX_LISTED_TOOLS).map((tool) => `\`${tool.name}\``);
    if (tools.length > names.length) names.push(`and ${tools.length - names.length} more`);
    return {
      ok,
      reply: `✅ ${id} is connected with ${tools.length} tools${names.length ? `: ${names.join(', ')}` : ''}.\nAgents can use them from the next message.`,
    };
  };

  /** Resolves to the address to open; the login itself goes on in the background. */
  const startLogin = async (
    id: string,
    spec: McpServerSpec,
    store: McpOAuthStore,
  ): Promise<string> => {
    const previous = logins.get(id);
    previous?.cancel();
    await previous?.done;

    let paste!: (url: string) => void;
    let cancel!: () => void;
    const pastedUrl = new Promise<string>((resolve, reject) => {
      paste = resolve;
      cancel = () => reject(new Error('a newer login replaced this one'));
    });
    pastedUrl.catch(() => undefined);

    return new Promise<string>((resolve, reject) => {
      const login = loginMcpServer({
        serverId: id,
        spec,
        store,
        openUrl: resolve,
        pastedUrl,
        timeoutMs: LOGIN_TIMEOUT_MS,
      });
      login.catch(reject);
      const pending: PendingLogin = {
        paste,
        cancel,
        done: login
          .then(async () => (await activate(id, { auth: 'oauth' })).reply)
          .catch((error: unknown) => `Login to ${id} failed: ${messageOf(error)}`)
          .finally(() => {
            if (logins.get(id) === pending) logins.delete(id);
          }),
      };
      logins.set(id, pending);
    });
  };

  const connect = async (id: string, pasted?: string): Promise<string> => {
    if (pasted) {
      const login = logins.get(id);
      if (!login) return `No login is waiting for ${id}. Start one with /mcp connect ${id}.`;
      login.paste(linkTarget(pasted));
      return login.done;
    }
    // Read again: the file may have been edited by hand.
    await registry.load();
    const entry = await registry.get(id);
    if (!entry) return `Unknown server: ${id}. Add it with /mcp register ${id} <url>.`;

    const result = await activate(id);
    if (result.ok || entry.server.transport !== 'http') return result.reply;
    if (!oauthStore) {
      return `${result.reply}\nIf it needs a login, set ANVIO_CONNECTION_ENCRYPTION_KEY first: it encrypts the stored login.`;
    }
    let url: string;
    try {
      url = await startLogin(id, entry.server, oauthStore);
    } catch {
      // Not a server that offers a login, so the first error is the one that matters.
      return result.reply;
    }
    return [
      `🔑 ${id} needs a login. Within 10 minutes:`,
      `1. Open ${url}`,
      '2. After you approve, the browser ends on a 127.0.0.1 page that does not load. That is expected.',
      `3. Copy the address of that page and send: /mcp connect ${id} <address>`,
    ].join('\n');
  };

  const add = async (id: string, rawUrl: string): Promise<string> => {
    assertMcpServerId(id);
    const url = parseRemoteMcpUrl(linkTarget(rawUrl));
    if (url.username || url.password || url.href.includes('${')) {
      throw new Error('leave passwords and variables out of the url');
    }
    await registry.load();
    if (await registry.get(id)) {
      return `${id} is already registered. Turn it on with /mcp connect ${id}.`;
    }
    await registry.upsert(id, {
      transport: 'http',
      url: url.href,
      headers: {},
      args: [],
      env: {},
      enabled: false,
    });
    return `Registered ${id}.\n${await connect(id)}`;
  };

  const run = async (args: string[], mayManage: boolean): Promise<string> => {
    const [sub = 'list', id, value] = args;
    switch (sub.toLowerCase()) {
      case 'list': {
        const entries = await registry.list();
        if (entries.length === 0) return 'No MCP servers configured.';
        return entries
          .map(
            (e) =>
              `  ${e.id} [${e.enabled ? 'enabled' : 'disabled'}] ${e.server.command ?? e.server.url}`,
          )
          .join('\n');
      }
      case 'health':
        return JSON.stringify(await bridge.getHealthReport(), null, 2);
      case 'register':
      case 'connect': {
        if (!mayManage) return '⛔ Only the manager in SOUL.md can add or connect MCP servers.';
        if (sub.toLowerCase() === 'connect') return id ? connect(id, value) : USAGE;
        return id && value ? add(id, value) : USAGE;
      }
      default:
        return USAGE;
    }
  };

  return {
    name: 'mcp',
    description: 'MCP servers: /mcp [list|health|register <name> <url>|connect <name>]',
    handler: async (ctx) => {
      try {
        const mayManage = options.mayManage(ctx.channel, ctx.userId);
        return { swallow: true, reply: await run(ctx.argsList, mayManage) };
      } catch (error) {
        return { swallow: true, reply: `Failed: ${messageOf(error)}` };
      }
    },
  };
}
