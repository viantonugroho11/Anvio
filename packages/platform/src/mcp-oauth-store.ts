import { ConnectionStore, loadHarnessConfig } from '@anvio/harness';
import type { McpOAuthStore } from '@anvio/integrations';

const CHANNEL = 'mcp';
const USER = 'workspace';
/** The refresh token decides when a login ends, not this record. */
const NEVER = '9999-12-31T00:00:00.000Z';

/**
 * MCP logins live with the other encrypted connections in `workspace/connections/`.
 * Undefined without an encryption key: tokens are never written in plain text.
 */
export async function openMcpOAuthStore(workspaceRoot: string): Promise<McpOAuthStore | undefined> {
  const { connectBroker } = await loadHarnessConfig(workspaceRoot);
  const key = process.env[connectBroker.encryptionKeyEnv];
  if (!key) return undefined;
  const store = new ConnectionStore(workspaceRoot, key);
  const service = (serverId: string) => `mcp-${encodeURIComponent(serverId)}`;
  const id = (serverId: string) => store.connectionId(CHANNEL, USER, service(serverId));

  return {
    load: async (serverId) => (await store.read(id(serverId)))?.payload ?? null,
    save: async (serverId, payload) => {
      await store.save({
        id: id(serverId),
        channel: CHANNEL,
        userId: USER,
        service: service(serverId),
        createdAt: new Date().toISOString(),
        expiresAt: NEVER,
        threadIds: [],
        payload,
      });
    },
    delete: async (serverId) => {
      await store.delete(id(serverId));
    },
  };
}
