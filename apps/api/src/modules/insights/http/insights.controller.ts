import { Body, Controller, Get, HttpCode, NotFoundException, Param, ParseIntPipe, Post, Query, Req, UseGuards } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { ZodPipe } from '../../../shared/http/zod.pipe.js';
import { UserStatusBody } from '@finscope/contracts';
import { AdminGuard, JuryCanRead, type AdminRole } from '../../identity/index.js';

type Request = FastifyRequest & { adminRole?: AdminRole };
/** The jury reads these pages but never personal data: emails are blanked for it. */
const noEmails = (rows: unknown, request: Request): unknown =>
  request.adminRole === 'jury' && Array.isArray(rows) ? rows.map((r: unknown) => (r && typeof r === 'object' ? { ...r, email: null } : r)) : rows;
import { Insights } from '../application/insights.js';

@Controller('admin')
@UseGuards(AdminGuard)
export class InsightsController {
  constructor(private readonly insights: Insights) {}

  @Get('stats')
  @JuryCanRead()
  async stats(@Req() request: Request) {
    const stats = await this.insights.platform();
    return { ...stats, recent: noEmails(stats.recent, request) };
  }

  @Get('campaigns/:id/tracking')
  @JuryCanRead()
  async tracking(@Param('id', ParseIntPipe) id: number, @Req() request: Request) {
    const result = await this.insights.campaign(id);
    if (!result) throw new NotFoundException();
    return { ...result, participants: noEmails(result.participants, request) };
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
