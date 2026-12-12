import { Body, Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { ZodPipe } from '../../../shared/http/zod.pipe.js';
import { PurgeTestAccounts } from '../application/purge-test-accounts.js';
import { AdminGuard } from './admin.guard.js';

@Controller('admin/test-accounts')
@UseGuards(AdminGuard)
export class TestAccountsController {
  constructor(private readonly purge: PurgeTestAccounts) {}

  /** The smoke test's accounts: counted, or deleted with `dryRun: false`. */
  @Post('purge')
  @HttpCode(200)
  run(@Body(new ZodPipe(z.object({ dryRun: z.boolean().default(true) }))) body: { dryRun: boolean }) {
    return this.purge.execute(body.dryRun);
  }
}
