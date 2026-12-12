import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/index.js';
import { Exchanges } from './application/exchanges.js';
import { ExchangesAdminController, ExchangesController, ExchangeTradeDaysController } from './http/exchanges.controller.js';
import { RealExchangeApis } from './infrastructure/apis.js';
import { DrizzleExchangeRepository } from './infrastructure/drizzle-exchange-repository.js';
import { AesSecretBox } from './infrastructure/secret-box.js';
import { EXCHANGE_APIS, EXCHANGE_REPOSITORY, SECRET_BOX } from './ports/exchange-ports.js';

@Module({
  imports: [IdentityModule],
  controllers: [ExchangesController, ExchangesAdminController, ExchangeTradeDaysController],
  providers: [
    Exchanges,
    { provide: EXCHANGE_REPOSITORY, useClass: DrizzleExchangeRepository },
    { provide: EXCHANGE_APIS, useClass: RealExchangeApis },
    { provide: SECRET_BOX, useClass: AesSecretBox },
  ],
})
export class ExchangesModule {}
