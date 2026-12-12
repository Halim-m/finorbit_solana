import { Controller, Get, Param, UseGuards } from '@nestjs/common';
import { isSolanaAddress } from '@finscope/chain';
import type { ActiveWallets, HolderList, TokenAnalysis, TrendingResponse } from '@finscope/contracts';
import { RateLimit } from '../../../shared/http/rate-limit.guard.js';
import { DomainError } from '../../../shared/kernel/domain-error.js';
import { AdminGuard, AuthGuard, JuryCanRead } from '../../identity/index.js';
import { MarketService } from '../application/market-service.js';

const MARKET_LIMIT = { bucket: 'market', limit: 60, windowSeconds: 60, by: 'user', scope: 'local' } as const;

@Controller('market')
@UseGuards(AuthGuard)
export class MarketController {
  constructor(private readonly market: MarketService) {}

  @Get('trending')
  @RateLimit(MARKET_LIMIT)
  trending(): Promise<TrendingResponse> {
    return this.market.trending();
  }
}

@Controller('admin/market')
@UseGuards(AdminGuard)
export class MarketAdminController {
  constructor(private readonly market: MarketService) {}

  @Get('holders/:mint')
  @JuryCanRead()
  holders(@Param('mint') mint: string): Promise<HolderList> {
    if (!isSolanaAddress(mint)) throw new DomainError('invalid', 'invalid_mint');
    return this.market.holders(mint);
  }

  /** Wallets trading Solana's trending pools right now, to try the wallet analysis on. */
  @Get('active-wallets')
  @JuryCanRead()
  @RateLimit({ bucket: 'market-analysis', limit: 30, windowSeconds: 60, by: 'user', scope: 'local' })
  activeWallets(): Promise<ActiveWallets> {
    return this.market.activeWallets();
  }

  /** A CoinGecko coin id or a Solana mint: market card, health checks and top holders, for the console. */
  @Get('analysis/:query')
  @JuryCanRead()
  @RateLimit({ bucket: 'market-analysis', limit: 30, windowSeconds: 60, by: 'user', scope: 'local' })
  analysis(@Param('query') query: string): Promise<TokenAnalysis> {
    return this.market.analysis(query);
  }
}
