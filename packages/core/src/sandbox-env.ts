/**
 * Variables a child needs to find interpreters and behave normally. Everything else
 * in the host environment — model API keys, `JWT_SECRET`,
 * `ANVIO_CREDENTIALS_PASSPHRASE` — used to be inherited by model-written code
 * (audit CQ-003). Operators can pass more through with
 * `ANVIO_SANDBOX_ENV_PASSTHROUGH=NAME1,NAME2`.
 */
const SAFE_ENV_KEYS = [
  'PATH',
  'HOME',
  'USER',
  'LOGNAME',
  'SHELL',
  'LANG',
  'LC_ALL',
  'LC_CTYPE',
  'TERM',
  'TZ',
  'TMPDIR',
  'TMP',
  'TEMP',
  'GOPATH',
  'GOROOT',
  'GOCACHE',
  'GOMODCACHE',
  'SystemRoot',
  'ComSpec',
  'PATHEXT',
];

function pickEnv(hostEnv: NodeJS.ProcessEnv, passthroughVar: string): Record<string, string> {
  const passthrough = (hostEnv[passthroughVar] ?? '')
    .split(',')
    .map((name) => name.trim())
    .filter(Boolean);
  const env: Record<string, string> = {};
  for (const key of [...SAFE_ENV_KEYS, ...passthrough]) {
    const value = hostEnv[key];
    if (value !== undefined) env[key] = value;
  }
  return env;
}

export function buildSandboxEnv(
  extra: Record<string, string>,
  networkEnabled: boolean,
  hostEnv: NodeJS.ProcessEnv = process.env,
): Record<string, string> {
  return {
    ...pickEnv(hostEnv, 'ANVIO_SANDBOX_ENV_PASSTHROUGH'),
    ...extra,
    ANVIO_NETWORK: networkEnabled ? '1' : '0',
  };
}

/**
 * Environment for operator-configured child processes (MCP stdio servers, hook
 * scripts). Same safe base as the sandbox; secrets reach the child only when named
 * explicitly — in the server's own `env` block (e.g. `GITHUB_TOKEN: ${GITHUB_TOKEN}`)
 * or via `ANVIO_CHILD_ENV_PASSTHROUGH=NAME1,NAME2` (audit T-047).
 */
export function buildChildEnv(
  extra: Record<string, string> = {},
  hostEnv: NodeJS.ProcessEnv = process.env,
): Record<string, string> {
  return { ...pickEnv(hostEnv, 'ANVIO_CHILD_ENV_PASSTHROUGH'), ...extra };
}
