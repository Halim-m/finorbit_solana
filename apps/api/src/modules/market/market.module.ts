import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/index.js';
import { MarketService } from './application/market-service.js';
import { MarketAdminController, MarketController } from './http/market.controller.js';
import { CoinGeckoClient, PacedCoinGeckoClient } from './infrastructure/coingecko-client.js';
import { SolanaTokenBalances } from './infrastructure/solana-token-balances.js';
import { MARKET_DATA, ONCHAIN_DATA, TOKEN_BALANCES } from './ports/market-ports.js';

@Module({
  imports: [IdentityModule],
  controllers: [MarketController, MarketAdminController],
  providers: [
    MarketService,
    { provide: MARKET_DATA, useClass: CoinGeckoClient },
    // its own instance: background jobs are paced and retried, the app's requests are not slowed by them
    { provide: ONCHAIN_DATA, useClass: PacedCoinGeckoClient },
    { provide: TOKEN_BALANCES, useClass: SolanaTokenBalances },
  ],
  exports: [MarketService, TOKEN_BALANCES, ONCHAIN_DATA],
})
export class MarketModule {}
