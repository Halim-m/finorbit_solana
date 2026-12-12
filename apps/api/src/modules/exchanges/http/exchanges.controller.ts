import { Body, Controller, Delete, Get, HttpCode, Param, Post, UseGuards } from '@nestjs/common';
import { ConnectExchangeBody, ExchangeName, type ExchangeList, type ExchangeStatsList, type ExchangeTradeDays, type ExchangeView } from '@finscope/contracts';
import { RateLimit } from '../../../shared/http/rate-limit.guard.js';
import { ZodPipe } from '../../../shared/http/zod.pipe.js';
import { AdminGuard, AuthGuard, CurrentUser, type AuthUser } from '../../identity/index.js';
import { Exchanges } from '../application/exchanges.js';

@Controller('exchanges')
@UseGuards(AuthGuard)
export class ExchangesController {
  constructor(private readonly exchanges: Exchanges) {}

  @Get()
  list(@CurrentUser() user: AuthUser): Promise<ExchangeList> {
    return this.exchanges.list(user.id);
  }

  @Post()
  @HttpCode(201)
  @RateLimit({ bucket: 'exchange-connect', limit: 10, windowSeconds: 3600, by: 'user' })
  connect(@CurrentUser() user: AuthUser, @Body(new ZodPipe(ConnectExchangeBody)) body: ConnectExchangeBody): Promise<ExchangeView> {
    return this.exchanges.connect(user.id, body);
  }

  @Post(':exchange/sync')
  @HttpCode(200)
  @RateLimit({ bucket: 'exchange-sync', limit: 6, windowSeconds: 3600, by: 'user' })
  sync(@CurrentUser() user: AuthUser, @Param('exchange', new ZodPipe(ExchangeName)) exchange: ExchangeName): Promise<ExchangeView> {
    return this.exchanges.sync(user.id, exchange);
  }

  @Delete(':exchange')
  @HttpCode(204)
  async disconnect(@CurrentUser() user: AuthUser, @Param('exchange', new ZodPipe(ExchangeName)) exchange: ExchangeName): Promise<void> {
    await this.exchanges.disconnect(user.id, exchange);
  }
}

@Controller('admin/exchange-stats')
@UseGuards(AdminGuard)
export class ExchangesAdminController {
  constructor(private readonly exchanges: Exchanges) {}

  @Get()
  stats(): Promise<ExchangeStatsList> {
    return this.exchanges.stats();
  }
}

@Controller('admin/exchange-trade-days')
@UseGuards(AdminGuard)
export class ExchangeTradeDaysController {
  constructor(private readonly exchanges: Exchanges) {}

  @Get()
  days(): Promise<ExchangeTradeDays> {
    return this.exchanges.tradeDays();
  }
}
