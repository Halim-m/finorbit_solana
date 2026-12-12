import { Body, Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import { LegacyImportBody } from '@finscope/contracts';
import { ZodPipe } from '../../../shared/http/zod.pipe.js';
import { AdminGuard } from '../../identity/index.js';
import { ImportLegacy, type LegacyImportReport } from '../application/import-legacy.js';

@Controller('admin/legacy-users')
@UseGuards(AdminGuard)
export class LegacyImportController {
  constructor(private readonly importer: ImportLegacy) {}

  @Post('import')
  @HttpCode(200)
  run(
    @Body(new ZodPipe(LegacyImportBody)) body: { users: { email: string; name?: string | null; wallets: string[] }[]; dryRun: boolean },
  ): Promise<LegacyImportReport> {
    return this.importer.execute(body);
  }
}
