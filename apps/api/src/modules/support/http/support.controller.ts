import { Body, Controller, Get, HttpCode, Param, ParseIntPipe, Post, Query, UseGuards } from '@nestjs/common';
import { SupportBody, SupportReplyBody, type AdminSupportList, type SupportItem, type SupportList } from '@finscope/contracts';
import { RateLimit } from '../../../shared/http/rate-limit.guard.js';
import { ZodPipe } from '../../../shared/http/zod.pipe.js';
import { AdminGuard, AuthGuard, CurrentUser, type AuthUser } from '../../identity/index.js';
import { SupportService } from '../application/support-service.js';

@Controller('support')
@UseGuards(AuthGuard)
export class SupportController {
  constructor(private readonly support: SupportService) {}

  @Post()
  @HttpCode(201)
  @RateLimit({ bucket: 'support', limit: 10, windowSeconds: 600, by: 'user' })
  create(@CurrentUser() user: AuthUser, @Body(new ZodPipe(SupportBody)) body: SupportBody): Promise<SupportItem> {
    return this.support.create(user.id, body);
  }

  @Get()
  mine(@CurrentUser() user: AuthUser): Promise<SupportList> {
    return this.support.mine(user.id);
  }
}

@Controller('admin/support')
@UseGuards(AdminGuard)
export class SupportAdminController {
  constructor(private readonly support: SupportService) {}

  @Get()
  list(@Query('status') status?: string): Promise<AdminSupportList> {
    return this.support.adminList(status && ['open', 'reviewing', 'resolved', 'rejected'].includes(status) ? status : undefined);
  }

  @Post(':id')
  @HttpCode(200)
  answer(@Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(SupportReplyBody)) body: SupportReplyBody): Promise<SupportItem> {
    return this.support.answer(id, body);
  }
}
