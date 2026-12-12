import { Body, Controller, Get, HttpCode, NotFoundException, Param, ParseIntPipe, Post, Query, UseGuards } from '@nestjs/common';
import { ZodPipe } from '../../../shared/http/zod.pipe.js';
import { UserStatusBody } from '@finscope/contracts';
import { AdminGuard } from '../../identity/index.js';
import { Insights } from '../application/insights.js';

@Controller('admin')
@UseGuards(AdminGuard)
export class InsightsController {
  constructor(private readonly insights: Insights) {}

  @Get('stats')
  stats() {
    return this.insights.platform();
  }

  @Get('campaigns/:id/tracking')
  async tracking(@Param('id', ParseIntPipe) id: number) {
    const result = await this.insights.campaign(id);
    if (!result) throw new NotFoundException();
    return result;
  }

  @Get('wallet-owners')
  async walletOwners() {
    return { owners: await this.insights.walletOwners() };
  }

  @Get('users')
  users(@Query('q') q = '', @Query('page') page = '1') {
    return this.insights.users(q.trim(), Math.max(1, Number(page) || 1));
  }

  @Post('users/:id/status')
  @HttpCode(200)
  async status(@Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(UserStatusBody)) body: { status: 'active' | 'banned' }) {
    await this.insights.setStatus(id, body.status);
    return { ok: true };
  }
}
