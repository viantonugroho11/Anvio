import type { ConfigLoader, SkillDefinition } from '@anvio/core';
import { AnvioError, parseSkillDefinition } from '@anvio/core';
import { SkillNotFoundError, type SkillCatalogResolver } from './catalog-resolver.js';

export class SkillRegistry {
  constructor(
    private readonly loader: ConfigLoader,
    private readonly catalog?: SkillCatalogResolver,
  ) {}

  async getBySlugs(slugs: string[]): Promise<SkillDefinition['spec'][]> {
    if (slugs.length === 0) return [];
    const results: SkillDefinition['spec'][] = [];
    for (const slug of slugs) {
      try {
        results.push((await this.load(slug)).spec);
      } catch (error) {
        // A skill file that exists but does not parse used to be reported as
        // "not found", which sent operators looking for a missing file.
        const missing =
          (error instanceof AnvioError && error.code === 'NOT_FOUND') ||
          (error as NodeJS.ErrnoException).code === 'ENOENT';
        if (missing) throw new AnvioError('NOT_FOUND', `Skill not found: ${slug}`);
        const reason = error instanceof Error ? error.message : String(error);
        throw new AnvioError('VALIDATION_ERROR', `Skill ${slug} is invalid: ${reason}`, {
          cause: error instanceof Error ? error : undefined,
        });
      }
    }
    return results;
  }

  /** The catalog only knows YAML skills; the loader also reads Markdown ones. */
  private async load(slug: string): Promise<SkillDefinition> {
    if (this.catalog) {
      try {
        return await this.catalog.load(slug);
      } catch (error) {
        if (!(error instanceof SkillNotFoundError)) throw error;
      }
    }
    return parseSkillDefinition(await this.loader.loadSkill(slug));
  }

  renderSkillInstructions(skillSpecs: SkillDefinition['spec'][]): string {
    if (skillSpecs.length === 0) return '';
    return skillSpecs.map((s) => renderOneSkill(s)).join('\n\n---\n\n');
  }
}

function renderOneSkill(s: SkillDefinition['spec']): string {
  const parts: string[] = [`## Skill: ${s.name}`, s.description, ''];

  if (s.parameters.length > 0) {
    parts.push('### Parameters');
    for (const p of s.parameters) {
      const req = p.required ? '(required)' : '(optional)';
      const desc = p.description ? ` — ${p.description}` : '';
      const def = p.default !== undefined ? ` [default: ${JSON.stringify(p.default)}]` : '';
      const vals = p.enum?.length ? ` (values: ${p.enum.join(', ')})` : '';
      parts.push(`- \`${p.name}\`: ${p.type} ${req}${desc}${def}${vals}`);
    }
    parts.push('');
  }

  parts.push(s.instructions);

  if (s.steps.length > 0) {
    parts.push('', '### Steps');
    for (let i = 0; i < s.steps.length; i++) {
      const step = s.steps[i];
      let line = `${i + 1}. **${step.action}**`;
      if (step.tool) line += ` → tool: \`${step.tool}\``;
      if (step.condition) line += ` (when: ${step.condition})`;
      if (step.output) line += ` → $${step.output}`;
      parts.push(line);
    }
    parts.push('');
  }

  if (s.outputs.length > 0) {
    parts.push('### Outputs');
    for (const o of s.outputs) {
      const desc = o.description ? ` — ${o.description}` : '';
      parts.push(`- \`${o.name}\`: ${o.type}${desc}`);
    }
    parts.push('');
  }

  return parts.join('\n');
}

export {
  SkillCatalogResolver,
  SkillNotFoundError,
  createSkillCatalogResolver,
} from './catalog-resolver.js';
export { SkillInstaller, createSkillInstaller } from './skill-installer.js';
export {
  importSkills,
  findSkillDirs,
  isGitSource,
  cloneGitSource,
  type SkillImportOptions,
} from './skill-import.js';
export { validateParams, interpolateArgs, SkillParamError } from './param-validator.js';
export type { ParamContext } from './param-validator.js';
export { executeSkill, SkillStepError } from './executor.js';
export type { SkillExecuteInput, SkillExecuteResult, SkillStepResult } from './executor.js';
export { matchTriggers, mergeSkillSlugs } from './trigger-matcher.js';
export type { TriggerMatchContext } from './trigger-matcher.js';
export { SkillTriggerCache } from './trigger-index.js';
export { ComposableSkillRegistry, createComposableSkillRegistry } from './composable-registry.js';
export { SkillTestRunner, createSkillTestRunner } from './test-runner.js';
export type { SkillTestResult, SkillTestCall } from './test-runner.js';
