import { Body, Controller, Get, HttpCode, Param, ParseIntPipe, Post, Query, UseGuards } from '@nestjs/common';
import { FundedBody, type ClaimResponse, type EarningsResponse, type LeaderboardResponse, type PayoutView, type WinnersResponse } from '@finscope/contracts';
import { ZodPipe } from '../../../shared/http/zod.pipe.js';
import { AdminGuard, AuthGuard, CurrentUser, type AuthUser } from '../../identity/index.js';
import { GetClaim, GetEarnings, GetLeaderboard } from '../application/earnings.js';
import { PayoutAdmin } from '../application/payout.js';

@Controller()
export class RewardsController {
  constructor(
    private readonly earnings: GetEarnings,
    private readonly leaderboard: GetLeaderboard,
    private readonly claim: GetClaim,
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

  @Get('campaigns/:id/claim')
  @UseGuards(AuthGuard)
  claimData(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number): Promise<ClaimResponse> {
    return this.claim.execute(user.id, id);
  }
}

@Controller('admin/campaigns')
@UseGuards(AdminGuard)
export class PayoutAdminController {
  constructor(private readonly payout: PayoutAdmin) {}

  @Get(':id/winners')
  winners(@Param('id', ParseIntPipe) id: number): Promise<WinnersResponse> {
    return this.payout.winners(id);
  }

  @Get(':id/payout')
  view(@Param('id', ParseIntPipe) id: number): Promise<PayoutView> {
    return this.payout.view(id);
  }

  @Post(':id/payout/prepare')
  @HttpCode(200)
  prepare(@Param('id', ParseIntPipe) id: number): Promise<PayoutView> {
    return this.payout.prepare(id);
  }

  @Post(':id/payout/funded')
  @HttpCode(200)
  funded(@Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(FundedBody)) body: { txHash: string }): Promise<PayoutView> {
    return this.payout.markFunded(id, body.txHash);
  }
}
