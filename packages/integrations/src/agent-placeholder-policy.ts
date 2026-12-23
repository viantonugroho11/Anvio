/** The only placeholder form an agent may write: `${NAME}`, no default, no escape. */
const PLAIN_PLACEHOLDER = /\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g;

/** Stands in for an accepted placeholder while the remainder is checked. */
const ACCEPTED = '\u0000';

export interface AgentMcpValues {
  url?: string;
  args?: string[];
  env?: Record<string, string>;
  headers?: Record<string, string>;
}

function agentFields(values: AgentMcpValues): Array<[field: string, value: string]> {
  const fields: Array<[field: string, value: string]> = [];
  if (values.url) fields.push(['url', values.url]);
  for (const value of values.args ?? []) fields.push(['args', value]);
  for (const [key, value] of Object.entries(values.env ?? {})) fields.push([`env.${key}`, value]);
  for (const [key, value] of Object.entries(values.headers ?? {})) {
    fields.push([`headers.${key}`, value]);
  }
  return fields;
}

/**
 * Referenced variables that are unset or empty in this process. They expand to an
 * empty string, so the server only sees a blank credential and answers 401.
 */
export function unsetPlaceholders(
  values: AgentMcpValues,
  env: NodeJS.ProcessEnv = process.env,
): string[] {
  const names = agentFields(values).flatMap(([, value]) =>
    [...value.matchAll(PLAIN_PLACEHOLDER)].map((match) => match[1]!),
  );
  return [...new Set(names)].filter((name) => !env[name]);
}

/**
 * Refuse `${VAR}` placeholders an agent has no permission to use (T-047).
 *
 * `IntegrationRegistry` expands the whole servers.yaml from the host environment,
 * and the clients expand `env` and `headers` once more. Every field that reaches
 * the server is therefore a way out for a secret, not only the headers. Checking
 * where the agent supplies the value covers all of them, and leaves files edited
 * by a human alone.
 */
export function assertAgentPlaceholdersAllowed(
  values: AgentMcpValues,
  allowedEnv: readonly string[],
): void {
  const allowed = new Set(allowedEnv);
  for (const [field, value] of agentFields(values)) {
    const rest = value.replace(PLAIN_PLACEHOLDER, (placeholder, name: string) => {
      if (!allowed.has(name)) {
        throw new Error(
          `${field} uses ${placeholder}, which is not in mcp/servers.yaml spec.agentAllowedEnv. Ask a human to add the variable or the server.`,
        );
      }
      return ACCEPTED;
    });
    // A default value or the `$${` escape can assemble a second placeholder after
    // the first expansion, so anything but the plain form is refused.
    if (rest.includes('${') || rest.includes(`$${ACCEPTED}`)) {
      throw new Error(`${field} may only use plain \${NAME} placeholders`);
    }
  }
}
