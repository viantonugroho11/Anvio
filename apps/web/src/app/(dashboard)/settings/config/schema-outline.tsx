import type { JsonSchemaNode } from '@/lib/api';

/**
 * Field reference built from the API's JSON Schema of `spec`, so it follows the
 * zod source instead of a hand-written list. Read-only: editing stays in the YAML,
 * which is the only form that keeps comments and `${ENV}` references intact.
 */

/** Optional fields arrive as `anyOf: [T, null]`-style unions; show the real T. */
function unwrap(node: JsonSchemaNode): JsonSchemaNode {
  const variants = node.anyOf ?? node.oneOf;
  if (!variants) return node;
  const real = variants.filter((v) => v.type !== 'null');
  return real.length === 1 ? { ...real[0], default: node.default ?? real[0].default } : node;
}

function typeLabel(node: JsonSchemaNode): string {
  const n = unwrap(node);
  if (n.enum) return n.enum.map((v) => JSON.stringify(v)).join(' | ');
  if (n.const !== undefined) return JSON.stringify(n.const);
  if (n.anyOf || n.oneOf) return (n.anyOf ?? n.oneOf)!.map(typeLabel).join(' | ');
  if (n.type === 'array') return `${n.items ? typeLabel(n.items) : 'any'}[]`;
  if (Array.isArray(n.type)) return n.type.join(' | ');
  if (n.type === 'object' && !n.properties) return 'map';
  return n.type ?? 'any';
}

function Fields({ node, depth }: { node: JsonSchemaNode; depth: number }) {
  const props = unwrap(node).properties;
  if (!props) return null;
  return (
    <ul className={depth > 0 ? 'ml-3 border-l border-[var(--border)] pl-3' : ''}>
      {Object.entries(props).map(([name, child]) => {
        const c = unwrap(child);
        return (
          <li key={name} className="py-1">
            <div className="flex flex-wrap items-baseline gap-x-2 font-mono text-xs">
              <span>{name}</span>
              <span className="text-[var(--accent-hover)]">{typeLabel(child)}</span>
              {c.default !== undefined && (
                <span className="text-[var(--text-muted)]">= {JSON.stringify(c.default)}</span>
              )}
            </div>
            {c.description && (
              <div className="text-xs text-[var(--text-muted)]">{c.description}</div>
            )}
            {depth < 3 && <Fields node={c} depth={depth + 1} />}
          </li>
        );
      })}
    </ul>
  );
}

export function SchemaOutline({ schema }: { schema: JsonSchemaNode }) {
  const sections = Object.entries(schema.properties ?? {});
  return (
    <aside className="rounded-xl border border-[var(--border)] bg-[var(--bg-card)] p-4 xl:sticky xl:top-6 xl:max-h-[calc(100vh-3rem)] xl:overflow-y-auto">
      <h2 className="mb-1 text-sm font-medium">spec reference</h2>
      <p className="mb-3 text-xs text-[var(--text-muted)]">
        Every key under <code className="font-mono">spec:</code>, generated from the schema.
      </p>
      <div className="space-y-1">
        {sections.map(([name, node]) => {
          const n = unwrap(node);
          return n.properties ? (
            <details key={name} className="rounded-lg px-2 py-1 hover:bg-[var(--bg-hover)]">
              <summary className="cursor-pointer font-mono text-sm">{name}</summary>
              <div className="mt-1 pb-1">
                <Fields node={n} depth={0} />
              </div>
            </details>
          ) : (
            <div key={name} className="flex items-baseline gap-2 px-2 py-1 font-mono text-sm">
              <span>{name}</span>
              <span className="text-xs text-[var(--accent-hover)]">{typeLabel(node)}</span>
              {n.default !== undefined && (
                <span className="text-xs text-[var(--text-muted)]">
                  = {JSON.stringify(n.default)}
                </span>
              )}
            </div>
          );
        })}
      </div>
    </aside>
  );
}
