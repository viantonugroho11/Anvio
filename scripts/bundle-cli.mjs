#!/usr/bin/env node
/**
 * Bundle the Anvio CLI into a standalone, publishable npm package.
 *
 *   pnpm build && node scripts/bundle-cli.mjs [--version 2.12.1] [--out dist-cli]
 *
 * Every `@anvio/*` workspace package is inlined into one ESM file. Third-party
 * packages stay external and become real `dependencies` of the published
 * package (versions taken from the workspace manifests), so native modules
 * (`better-sqlite3`), worker-thread loggers (`pino`) and vendor binaries
 * (`@openai/codex`) keep working exactly as in the monorepo. Packages only
 * needed by optional tiers or tools are `optionalDependencies`.
 *
 * Output: <out>/package.json, <out>/bin/anvio.mjs, README.md, LICENSE.
 */
import { build } from 'esbuild';
import { builtinModules } from 'node:module';
import { mkdir, readFile, readdir, rm, writeFile, copyFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** npm rejects the bare name `anvio` as too similar to `ansis`; the command stays `anvio`. */
const PACKAGE_NAME = '@viantech/anvio';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
}

/** Tier-specific or tool-specific packages: install failures must not block the CLI. */
const OPTIONAL = new Set([
  'better-sqlite3',
  'playwright',
  'postgres',
  'drizzle-orm',
  'nats',
  '@openai/codex',
]);

async function releaseVersion() {
  const explicit = arg('version');
  if (explicit) return explicit.replace(/^v/, '');
  const changelog = await readFile(path.join(root, 'CHANGELOG.md'), 'utf8');
  const match = changelog.match(/^## \[(\d+\.\d+\.\d+[^\]]*)\]/m);
  if (!match) throw new Error('No released version in CHANGELOG.md; pass --version');
  return match[1];
}

/** name -> version range, from every workspace manifest. */
async function workspaceDependencyVersions() {
  const versions = new Map();
  for (const group of ['packages', 'apps']) {
    for (const dir of await readdir(path.join(root, group))) {
      const file = path.join(root, group, dir, 'package.json');
      if (!existsSync(file)) continue;
      const manifest = JSON.parse(await readFile(file, 'utf8'));
      for (const [name, range] of Object.entries({
        ...manifest.dependencies,
        ...manifest.optionalDependencies,
      })) {
        if (String(range).startsWith('workspace:')) continue;
        if (!versions.has(name)) versions.set(name, range);
      }
    }
  }
  return versions;
}

/** `@scope/pkg/sub` -> `@scope/pkg`, `pkg/sub` -> `pkg`. */
function packageName(specifier) {
  const parts = specifier.split('/');
  return specifier.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0];
}

const builtins = new Set([...builtinModules, ...builtinModules.map((m) => `node:${m}`)]);

async function main() {
  const version = await releaseVersion();
  const out = path.resolve(root, arg('out') ?? 'dist-cli');
  const entry = path.join(root, 'apps/cli/dist/main.js');
  if (!existsSync(entry)) throw new Error(`Missing ${entry}; run \`pnpm build\` first`);

  await rm(out, { recursive: true, force: true });
  await mkdir(path.join(out, 'bin'), { recursive: true });

  const externals = new Set();
  const result = await build({
    entryPoints: [entry],
    outfile: path.join(out, 'bin/anvio.mjs'),
    bundle: true,
    platform: 'node',
    target: 'node22',
    format: 'esm',
    metafile: true,
    define: { __ANVIO_VERSION__: JSON.stringify(version) },
    logLevel: 'warning',
    // CJS deps bundled into ESM sometimes call require(); give them one.
    banner: {
      js: [
        '#!/usr/bin/env node',
        "import { createRequire as __anvioCreateRequire } from 'node:module';",
        'const require = __anvioCreateRequire(import.meta.url);',
      ].join('\n'),
    },
    plugins: [
      {
        name: 'externalize-third-party',
        setup(b) {
          b.onResolve({ filter: /^[^./]/ }, (args) => {
            if (builtins.has(args.path)) return { path: args.path, external: true };
            if (args.path.startsWith('@anvio/')) return undefined; // inline
            externals.add(packageName(args.path));
            return { path: args.path, external: true };
          });
        },
      },
    ],
  });

  // The entry carried its own shebang; esbuild keeps only the banner one.
  const bundlePath = path.join(out, 'bin/anvio.mjs');
  const code = await readFile(bundlePath, 'utf8');
  await writeFile(bundlePath, code.replace(/\n#!\/usr\/bin\/env node\n/g, '\n'), { mode: 0o755 });

  const versions = await workspaceDependencyVersions();
  const dependencies = {};
  const optionalDependencies = {};
  const missing = [];
  for (const name of [...externals].sort()) {
    const range = versions.get(name);
    if (!range) {
      missing.push(name);
      continue;
    }
    (OPTIONAL.has(name) ? optionalDependencies : dependencies)[name] = range;
  }
  if (missing.length) {
    throw new Error(`No version found in workspace manifests for: ${missing.join(', ')}`);
  }

  const rootManifest = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
  const manifest = {
    name: PACKAGE_NAME,
    version,
    description:
      'Anvio — extensible AI agent platform. Agents in Markdown, infra in YAML, one CLI.',
    type: 'module',
    bin: { anvio: 'bin/anvio.mjs' },
    files: ['bin', 'README.md', 'LICENSE'],
    engines: { node: '>=22.12.0' },
    license: rootManifest.license ?? 'MIT',
    repository: { type: 'git', url: 'git+https://github.com/viantonugroho11/Anvio.git' },
    homepage: 'https://github.com/viantonugroho11/Anvio#readme',
    keywords: ['ai', 'agents', 'llm', 'cli', 'mcp', 'a2a'],
    dependencies,
    optionalDependencies,
  };
  await writeFile(path.join(out, 'package.json'), JSON.stringify(manifest, null, 2) + '\n');
  for (const file of ['README.md', 'LICENSE']) {
    if (existsSync(path.join(root, file)))
      await copyFile(path.join(root, file), path.join(out, file));
  }

  const bytes = Object.values(result.metafile.outputs)[0]?.bytes ?? 0;
  console.log(
    `[bundle-cli] ${PACKAGE_NAME}@${version} → ${path.relative(root, out)} ` +
      `(${(bytes / 1024 / 1024).toFixed(1)} MB, ${Object.keys(dependencies).length} deps, ` +
      `${Object.keys(optionalDependencies).length} optional)`,
  );
}

main().catch((error) => {
  console.error(`[bundle-cli] ${error instanceof Error ? error.message : error}`);
  process.exit(1);
});
