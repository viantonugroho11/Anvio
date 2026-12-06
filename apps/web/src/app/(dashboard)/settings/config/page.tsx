export const dynamic = 'force-dynamic';

import { apiFetch, type WorkspaceConfigView } from '@/lib/api';
import { ConfigEditor } from './config-editor';
import { SchemaOutline } from './schema-outline';

export default async function ConfigPage() {
  let config: WorkspaceConfigView | null = null;
  let error: string | null = null;

  try {
    config = await apiFetch<WorkspaceConfigView>('/config');
  } catch (err) {
    error = err instanceof Error ? err.message : 'Could not reach the API.';
  }

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-bold">Workspace config</h1>
        <p className="mt-1 max-w-2xl text-sm text-[var(--text-muted)]">
          Edit <code className="font-mono text-xs">anvio.yaml</code> directly. Every save is checked
          with the same parser Anvio boots with, so an invalid file is never written.{' '}
          <code className="font-mono text-xs">{'${ENV_VAR}'}</code> references stay as written —
          keep secrets in the environment or in Provider keys, not here.
        </p>
      </div>

      {error || !config ? (
        <div className="rounded-xl border border-[var(--border)] bg-[var(--bg-card)] p-4 text-sm text-[var(--text-muted)]">
          {error}
        </div>
      ) : (
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
          <ConfigEditor
            path={config.path}
            exists={config.exists}
            initialSource={config.source}
            initialHash={config.hash}
          />
          <SchemaOutline schema={config.schema} />
        </div>
      )}
    </div>
  );
}
