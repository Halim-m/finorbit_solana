import { Injectable } from '@nestjs/common';
import type { ExchangeName } from '@finscope/contracts';
import type { ExchangeApi, ExchangeApis } from '../ports/exchange-ports.js';
import { BinanceApi } from './binance.js';
import { BybitApi } from './bybit.js';
import { CoinbaseApi } from './coinbase.js';
import { OkxApi } from './okx.js';

/** The exchanges with an adapter; one missing from here shows as "soon" in the app. */
@Injectable()
export class RealExchangeApis implements ExchangeApis {
  private readonly adapters: Partial<Record<ExchangeName, ExchangeApi>> = {
    binance: new BinanceApi(), okx: new OkxApi(), bybit: new BybitApi(), coinbase: new CoinbaseApi(),
  };

  supported() {
    return Object.keys(this.adapters) as ExchangeName[];
  }

  forExchange(name: ExchangeName) {
    return this.adapters[name] ?? null;
  }
}
