import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/index.js';
import { MarketService } from './application/market-service.js';
import { MarketAdminController, MarketController } from './http/market.controller.js';
import { CoinGeckoClient } from './infrastructure/coingecko-client.js';
import { SolanaTokenBalances } from './infrastructure/solana-token-balances.js';
import { MARKET_DATA, TOKEN_BALANCES } from './ports/market-ports.js';

@Module({
  imports: [IdentityModule],
  controllers: [MarketController, MarketAdminController],
  providers: [
    MarketService,
    { provide: MARKET_DATA, useClass: CoinGeckoClient },
    { provide: TOKEN_BALANCES, useClass: SolanaTokenBalances },
  ],
  exports: [MarketService, TOKEN_BALANCES],
})
export class MarketModule {}
