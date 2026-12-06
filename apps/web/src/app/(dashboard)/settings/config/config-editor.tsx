'use client';

import { useState, useTransition } from 'react';
import { saveConfig, validateConfig, type ConfigActionResult } from './actions';

interface Props {
  path: string;
  exists: boolean;
  initialSource: string;
  initialHash: string;
}

export function ConfigEditor({ path, exists, initialSource, initialHash }: Props) {
  const [source, setSource] = useState(initialSource);
  const [saved, setSaved] = useState({ source: initialSource, hash: initialHash });
  const [result, setResult] = useState<ConfigActionResult | null>(null);
  const [pending, startTransition] = useTransition();
  const dirty = source !== saved.source;
  const lineCount = source.split('\n').length;

  const run = (fn: () => Promise<ConfigActionResult>, onOk?: (r: ConfigActionResult) => void) =>
    startTransition(async () => {
      const r = await fn();
      setResult(r);
      if (r.ok) onOk?.(r);
    });

  return (
    <section className="rounded-xl border border-[var(--border)] bg-[var(--bg-card)]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] px-4 py-3">
        <div className="min-w-0">
          <div className="truncate font-mono text-xs text-[var(--text-muted)]">{path}</div>
          <div className="text-xs text-[var(--text-muted)]">
            {exists ? `${lineCount} lines` : 'Not created yet — running on defaults'}
            {dirty && <span className="ml-2 text-[var(--yellow)]">● unsaved changes</span>}
          </div>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            disabled={pending || !dirty}
            onClick={() => {
              setSource(saved.source);
              setResult(null);
            }}
            className="rounded-lg border border-[var(--border)] px-3 py-1.5 text-xs text-[var(--text-muted)] hover:text-[var(--text)] disabled:opacity-40"
          >
            Discard
          </button>
          <button
            type="button"
            disabled={pending}
            onClick={() => run(() => validateConfig(source))}
            className="rounded-lg border border-[var(--border)] px-3 py-1.5 text-xs text-[var(--text-muted)] hover:text-[var(--text)] disabled:opacity-40"
          >
            Validate
          </button>
          <button
            type="button"
            disabled={pending || !dirty}
            onClick={() =>
              run(
                () => saveConfig(source, saved.hash),
                (r) => r.hash && setSaved({ source, hash: r.hash }),
              )
            }
            className="rounded-lg bg-[var(--accent)] px-4 py-1.5 text-xs font-medium text-white disabled:opacity-40"
          >
            {pending ? 'Working…' : 'Save'}
          </button>
        </div>
      </div>

      <textarea
        aria-label="anvio.yaml"
        value={source}
        onChange={(e) => setSource(e.target.value)}
        onKeyDown={(e) => {
          // Tab inserts two spaces instead of leaving the field: YAML is indentation.
          if (e.key === 'Tab' && !e.shiftKey) {
            e.preventDefault();
            const el = e.currentTarget;
            const { selectionStart: s, selectionEnd: end } = el;
            setSource(source.slice(0, s) + '  ' + source.slice(end));
            requestAnimationFrame(() => el.setSelectionRange(s + 2, s + 2));
          }
          if ((e.metaKey || e.ctrlKey) && e.key === 's') {
            e.preventDefault();
            if (dirty && !pending)
              run(
                () => saveConfig(source, saved.hash),
                (r) => r.hash && setSaved({ source, hash: r.hash }),
              );
          }
        }}
        spellCheck={false}
        placeholder={
          'apiVersion: anvio.io/v1\nkind: Workspace\nmetadata:\n  name: default\nspec: {}'
        }
        className="block min-h-[560px] w-full resize-y bg-[var(--bg)] p-4 font-mono text-[13px] leading-6 outline-none"
      />

      {result && (
        <div role="status" className="border-t border-[var(--border)] px-4 py-3 text-sm">
          <p className={result.ok ? 'text-[var(--green)]' : 'text-[var(--red)]'}>
            {result.message}
          </p>
          {result.issues.length > 0 && (
            <ul className="mt-2 space-y-1 font-mono text-xs">
              {result.issues.map((issue, i) => (
                <li key={i}>
                  <span className="text-[var(--yellow)]">{issue.path || '(root)'}</span>{' '}
                  <span className="text-[var(--text-muted)]">{issue.message}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
