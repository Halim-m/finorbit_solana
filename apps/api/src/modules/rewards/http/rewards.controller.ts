import { Body, Controller, Get, HttpCode, Param, ParseIntPipe, Post, Query, UseGuards } from '@nestjs/common';
import {
  ClaimConfirmBody,
  type ClaimStatus,
  type ClaimTransaction,
  type EarningsResponse,
  type LeaderboardResponse,
  type PayoutView,
  type WinnersResponse,
} from '@finscope/contracts';
import { RateLimit } from '../../../shared/http/rate-limit.guard.js';
import { ZodPipe } from '../../../shared/http/zod.pipe.js';
import { AdminGuard, AuthGuard, CurrentUser, JuryCanRead, type AuthUser } from '../../identity/index.js';
import { Claims } from '../application/claims.js';
import { GetEarnings, GetLeaderboard } from '../application/earnings.js';
import { PayoutAdmin } from '../application/payout.js';

@Controller()
export class RewardsController {
  constructor(
    private readonly earnings: GetEarnings,
    private readonly leaderboard: GetLeaderboard,
    private readonly claims: Claims,
  ) {}

  @Get('earnings')
  @UseGuards(AuthGuard)
  mine(@CurrentUser() user: AuthUser): Promise<EarningsResponse> {
    return this.earnings.execute(user.id);
  }

  @Get('leaderboard')
  @UseGuards(AuthGuard)
  top(@CurrentUser() user: AuthUser, @Query('limit') limit?: string): Promise<LeaderboardResponse> {
    return this.leaderboard.execute(user.id, Math.min(100, Math.max(1, Number(limit) || 50)));
  }

  @Post('campaigns/:id/claim')
  @HttpCode(200)
  @RateLimit({ bucket: 'claim', limit: 30, windowSeconds: 600, by: 'user' })
  @UseGuards(AuthGuard)
  claim(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number): Promise<ClaimTransaction> {
    return this.claims.request(user.id, id);
  }

  @Post('campaigns/:id/claim/confirm')
  @HttpCode(200)
  @RateLimit({ bucket: 'claim-confirm', limit: 60, windowSeconds: 600, by: 'user' })
  @UseGuards(AuthGuard)
  confirm(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(ClaimConfirmBody)) body: ClaimConfirmBody): Promise<ClaimStatus> {
    return this.claims.confirm(user.id, id, body);
  }
}

@Controller('admin/campaigns')
@UseGuards(AdminGuard)
export class PayoutAdminController {
  constructor(private readonly payout: PayoutAdmin) {}

  @Get(':id/winners')
  @JuryCanRead()
  winners(@Param('id', ParseIntPipe) id: number): Promise<WinnersResponse> {
    return this.payout.winners(id);
  }

  @Get(':id/payout')
  @JuryCanRead()
  view(@Param('id', ParseIntPipe) id: number): Promise<PayoutView> {
    return this.payout.view(id);
  }

  @Post(':id/payout/prepare')
  @HttpCode(200)
  prepare(@Param('id', ParseIntPipe) id: number): Promise<PayoutView> {
    return this.payout.prepare(id);
  }

  @Post(':id/payout/fund-check')
  @HttpCode(200)
  fundCheck(@Param('id', ParseIntPipe) id: number): Promise<PayoutView> {
    return this.payout.checkFunding(id);
  }
}
