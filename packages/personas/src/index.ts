import type { ConfigLoader, PersonaProfile } from '@anvio/core';
import { AnvioError, personaProfileSchema } from '@anvio/core';

export class PersonaService {
  constructor(private readonly loader: ConfigLoader) {}

  async getBySlug(slug: string): Promise<PersonaProfile> {
    try {
      const profile = await this.loader.loadPersona(slug);
      return personaProfileSchema.parse(profile);
    } catch (error) {
      if (error instanceof AnvioError && error.code === 'NOT_FOUND') {
        throw new AnvioError('NOT_FOUND', `Persona not found: ${slug}`);
      }
      // A broken file is not a missing one: an agent may do without the latter.
      const reason = error instanceof Error ? error.message : String(error);
      throw new AnvioError('VALIDATION_ERROR', `Persona ${slug} is invalid: ${reason}`, {
        cause: error instanceof Error ? error : undefined,
      });
    }
  }

  renderSystemPrompt(profile: PersonaProfile): string {
    const behaviorLines = profile.behavior.map((b) => `- ${b}`).join('\n');
    return `${profile.systemPrompt}

Communication style: ${profile.communicationStyle}
Tone: ${profile.tone}
${behaviorLines ? `\nBehavior guidelines:\n${behaviorLines}` : ''}`.trim();
  }
}

export { PersonaService as PersonaLoader };
