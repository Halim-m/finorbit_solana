import { Body, Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import { MergeBody, type Profile } from '@finscope/contracts';
import { RateLimit } from '../../../shared/http/rate-limit.guard.js';
import { ZodPipe } from '../../../shared/http/zod.pipe.js';
import { AuthGuard, CurrentUser, type AuthUser } from '../../identity/index.js';
import { MergeAccounts } from '../application/merge-accounts.js';

@Controller('me/merge')
@UseGuards(AuthGuard)
export class MergeController {
  constructor(private readonly merge: MergeAccounts) {}

  @Post()
  @HttpCode(200)
  @RateLimit({ bucket: 'merge', limit: 5, windowSeconds: 3600, by: 'user' })
  run(@CurrentUser() user: AuthUser, @Body(new ZodPipe(MergeBody)) body: MergeBody): Promise<Profile> {
    return this.merge.execute(user.id, body);
  }
}
