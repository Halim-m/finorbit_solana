import { Body, Controller, Get, HttpCode, Put, UseGuards } from '@nestjs/common';
import { PutProfileSummariesBody, type ProfileSummaryResponse } from '@finscope/contracts';
import { ZodPipe } from '../../../shared/http/zod.pipe.js';
import { AdminGuard, AuthGuard, CurrentUser, type AuthUser } from '../../identity/index.js';
import { ProfileService } from '../application/profile-service.js';

@Controller('me/profile-summary')
@UseGuards(AuthGuard)
export class ProfileController {
  constructor(private readonly profile: ProfileService) {}

  @Get()
  mine(@CurrentUser() user: AuthUser): Promise<ProfileSummaryResponse> {
    return this.profile.mine(user.id);
  }
}

@Controller('admin/profile-summaries')
@UseGuards(AdminGuard)
export class ProfileAdminController {
  constructor(private readonly profile: ProfileService) {}

  @Put()
  @HttpCode(204)
  async put(@Body(new ZodPipe(PutProfileSummariesBody)) body: PutProfileSummariesBody): Promise<void> {
    await this.profile.put(body);
  }
}
