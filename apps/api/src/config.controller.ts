import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Post,
  Put,
  UnprocessableEntityException,
  Inject,
} from '@nestjs/common';
import { workspaceSpecJsonSchema, type AuthContext } from '@anvio/core';
import {
  readWorkspaceConfigSource,
  validateWorkspaceConfigSource,
  writeWorkspaceConfigSource,
  WorkspaceConfigConflictError,
  WorkspaceConfigInvalidError,
  type ConfigIssue,
} from '@anvio/platform';
import { AppService } from './app.service.js';
import { Auth } from './auth.guard.js';

/**
 * The dashboard's editor for `anvio.yaml`.
 *
 * Text in, text out: the parsed config is never sent, because it holds `${ENV}`
 * values already expanded — secrets included. A save is validated with the same
 * parser the platform boots with and only takes effect on the next start.
 */
@Controller('config')
export class ConfigController {
  constructor(@Inject(AppService) private readonly appService: AppService) {}

  private get rootDir(): string {
    return this.appService.platform.workspace.rootDir;
  }

  @Get()
  async read(@Auth() _ctx: AuthContext) {
    const config = await readWorkspaceConfigSource(this.rootDir);
    return { ...config, schema: workspaceSpecJsonSchema() };
  }

  @Post('validate')
  validate(
    @Auth() _ctx: AuthContext,
    @Body() body: { source?: unknown },
  ): { ok: boolean; issues: ConfigIssue[] } {
    if (typeof body.source !== 'string') throw new BadRequestException('"source" must be a string');
    const result = validateWorkspaceConfigSource(body.source);
    return result.ok ? { ok: true, issues: [] } : result;
  }

  @Put()
  async write(
    @Auth() _ctx: AuthContext,
    @Body() body: { source?: unknown; hash?: unknown },
  ): Promise<{ hash: string; restartRequired: true }> {
    if (typeof body.source !== 'string' || typeof body.hash !== 'string') {
      throw new BadRequestException('"source" and "hash" must be strings');
    }
    try {
      const saved = await writeWorkspaceConfigSource(this.rootDir, body.source, {
        expectedHash: body.hash,
      });
      return { hash: saved.hash, restartRequired: true };
    } catch (error) {
      if (error instanceof WorkspaceConfigConflictError) throw new ConflictException(error.message);
      if (error instanceof WorkspaceConfigInvalidError) {
        throw new UnprocessableEntityException({ message: error.message, issues: error.issues });
      }
      throw error;
    }
  }
}
