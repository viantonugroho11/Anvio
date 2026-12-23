// `anvio update` — self-update by re-running the canonical installer
// (scripts/install.sh). One source of install logic: it already handles both
// the prebuilt npm-prefix install and the --from-source checkout, picks the
// GitHub release tarball when the registry is unreachable, and regenerates the
// CLI wrapper + PATH. See scripts/install.sh.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAW_INSTALLER =
  process.env.ANVIO_INSTALLER_URL ??
  'https://raw.githubusercontent.com/viantonugroho11/Anvio/main/scripts/install.sh';
const NPM_PACKAGE = '@viantech/anvio';

/** Repo root three levels up from a source build's entry (apps/cli/dist). */
function repoRootFromEntry(): string | undefined {
  const entryDir = path.dirname(fileURLToPath(import.meta.url));
  // commands/ -> cli/dist (or src) -> cli -> apps -> root
  const candidate = path.resolve(entryDir, '..', '..', '..', '..');
  return fs.existsSync(path.join(candidate, '.git')) &&
    fs.existsSync(path.join(candidate, 'scripts', 'install.sh'))
    ? candidate
    : undefined;
}

/** A local install.sh to run, if this is a source checkout we can see. */
function localInstaller(anvioHome: string): { script: string; fromSource: boolean } | undefined {
  const repoRoot = repoRootFromEntry();
  if (repoRoot) return { script: path.join(repoRoot, 'scripts', 'install.sh'), fromSource: true };
  const linked = path.join(anvioHome, 'app', 'scripts', 'install.sh');
  if (fs.existsSync(linked)) return { script: linked, fromSource: true };
  return undefined;
}

function latestVersion(): string | undefined {
  const res = spawnSync('npm', ['view', NPM_PACKAGE, 'version'], { encoding: 'utf8' });
  const out = res.stdout?.trim();
  return res.status === 0 && out ? out : undefined;
}

export async function cmdUpdate(sub: string[], currentVersion: string): Promise<void> {
  const anvioHome = process.env.ANVIO_HOME ?? path.join(process.env.HOME ?? '', '.anvio');

  if (sub.includes('--help') || sub.includes('-h')) {
    console.log(`Usage: anvio update [--check] [-- <install.sh args>]

Updates Anvio by re-running the installer (scripts/install.sh).
  --check    Only compare the installed version with the latest published one.
  --         Pass the remaining arguments straight to install.sh
             (e.g. --from-source, --version X, --home DIR).

Env: ANVIO_HOME, ANVIO_INSTALLER_URL`);
    return;
  }

  if (sub.includes('--check')) {
    const latest = latestVersion();
    console.log(`current: ${currentVersion}`);
    console.log(`latest:  ${latest ?? '(could not reach npm registry)'}`);
    if (latest && latest !== currentVersion && currentVersion !== 'dev') {
      console.log(`\nA newer version is available. Run \`anvio update\` to install it.`);
    } else if (latest && latest === currentVersion) {
      console.log('\nAlready up to date.');
    }
    return;
  }

  // Everything after a bare `--` is forwarded to install.sh verbatim.
  const dashIdx = sub.indexOf('--');
  const passthrough = dashIdx >= 0 ? sub.slice(dashIdx + 1) : [];

  const local = localInstaller(anvioHome);
  const installerArgs = ['--home', anvioHome, ...passthrough];
  if (local?.fromSource && !passthrough.includes('--from-source')) {
    installerArgs.push('--from-source');
  }

  const env = { ...process.env, ANVIO_HOME: anvioHome };
  let child;
  if (local) {
    console.log(`Updating via ${local.script} ...`);
    child = spawn('bash', [local.script, ...installerArgs], { stdio: 'inherit', env });
  } else {
    console.log(`Updating via ${RAW_INSTALLER} ...`);
    const quoted = installerArgs.map((a) => `'${a.replace(/'/g, `'\\''`)}'`).join(' ');
    child = spawn('bash', ['-c', `curl -fsSL '${RAW_INSTALLER}' | bash -s -- ${quoted}`], {
      stdio: 'inherit',
      env,
    });
  }

  await new Promise<void>((resolve) => {
    child.on('exit', (code) => {
      if (code && code !== 0) {
        console.error(`\nUpdate failed (install.sh exited ${code}).`);
        process.exitCode = code;
      } else {
        console.log(
          '\nUpdate complete. If a gateway is running, restart it to pick up the new version' +
            ' (e.g. scripts/start-gateway.sh).',
        );
      }
      resolve();
    });
  });
}
