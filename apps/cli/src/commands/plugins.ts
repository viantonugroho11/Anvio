import { findRepoRoot, PluginManager } from '@anvio/platform';
import { createSkillCatalogResolver, createSkillInstaller } from '@anvio/skills';
import { SkillLedger } from '@anvio/workspace';
import { resolveWorkspacePath } from '../cli-context.js';

const USAGE = `Usage:
  anvio plugin install <dir|git-url> [--path <subdir>] [--ref <branch|tag>]
  anvio plugin list
  anvio plugin info <name>
  anvio plugin remove <name> [--force]`;

export async function cmdPlugin(sub: string[]) {
  const action = sub[0] ?? 'list';
  const wsPath = resolveWorkspacePath();
  const catalog = createSkillCatalogResolver(wsPath, findRepoRoot(wsPath));
  const plugins = new PluginManager(
    wsPath,
    createSkillInstaller(catalog, wsPath, new SkillLedger(wsPath)),
  );
  const target = sub[1] && !sub[1].startsWith('--') ? sub[1] : undefined;
  const flag = (name: string) => {
    const idx = sub.indexOf(name);
    if (idx < 0) return undefined;
    const value = sub[idx + 1];
    if (!value || value.startsWith('--')) throw new Error(`${name} needs a value\n${USAGE}`);
    return value;
  };

  if (action === 'list') {
    const installed = await plugins.list();
    if (installed.length === 0) console.log('No plugins installed.');
    for (const p of installed) console.log(`  ${p.name}@${p.version}  ${p.source}`);
    return;
  }
  if (!target) throw new Error(USAGE);

  switch (action) {
    case 'install': {
      const result = await plugins.install(target, { path: flag('--path'), ref: flag('--ref') });
      const { plugin } = result;
      console.log(`Installed plugin: ${plugin.name}@${plugin.version}`);
      const print = (label: string, names: string[]) => {
        if (names.length > 0) console.log(`  ${label}: ${names.join(', ')}`);
      };
      print('skills', plugin.skills);
      print('agents', plugin.agents);
      print('personas', plugin.personas);
      print('commit', plugin.commit ? [plugin.commit] : []);
      const servers = Object.entries(plugin.mcpServers);
      if (servers.length > 0) {
        console.log('  MCP servers, added disabled:');
        for (const [id, run] of servers) console.log(`    ${id}: ${run}`);
        console.log(
          '    Review them, set enabled: true in mcp/servers.yaml, then restart the gateway.',
        );
      }
      print('uses these tools (not enabled for you; see tools/gateway.yaml)', result.tools);
      print('environment variables not set', result.missingEnv);
      print('programs not found on PATH', result.missingBins);
      print('needs anvio version (not checked)', result.anvioVersion ? [result.anvioVersion] : []);
      break;
    }
    case 'info':
      console.log(JSON.stringify(await plugins.get(target), null, 2));
      break;
    case 'remove': {
      const result = await plugins.remove(target, { force: sub.includes('--force') });
      console.log(`Removed plugin: ${result.plugin.name}@${result.plugin.version}`);
      if (result.keptServers.length > 0) {
        console.log(`  kept MCP servers you changed: ${result.keptServers.join(', ')}`);
      }
      break;
    }
    default:
      throw new Error(USAGE);
  }
}
