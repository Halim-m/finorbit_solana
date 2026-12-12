import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import { CLOCK, type Clock } from '../../../../shared/kernel/clock.js';
import { ONCHAIN_DATA, type OnchainData } from '../../../market/index.js';
import { isSpamByRule } from '../../domain/data/category-map.js';
import { dayOf } from '../../domain/data/person-metrics.js';
import { ANALYTICS_STORE, type AnalyticsStore, type StoredHolding, type TokenStub } from '../../ports/data/analytics-store.js';
import { JobRegistry, type AnalyticsJob, type JobContext } from '../jobs.js';
import { eachLimit, shortAddress } from './each.js';
import { errorText } from './job-runner.js';

const CONCURRENCY = 8;
/** 100 holdings a page, biggest first: three pages cover every holding worth anything */
const PAGES = 3;

/** Today's close of every wallet (CoinGecko balances), into analytics_holdings: the latest close is "now". */
@Injectable()
export class SnapshotJob implements AnalyticsJob, OnModuleInit {
  readonly key = 'snapshot';
  readonly title = 'Take holdings close';
  readonly about = 'Today\'s holdings of every wallet with USD values and liquidity (CoinGecko balances); older closes answer "as of" questions and draw the history chart.';

  constructor(
    private readonly registry: JobRegistry,
    @Inject(ONCHAIN_DATA) private readonly onchain: OnchainData,
    @Inject(ANALYTICS_STORE) private readonly store: AnalyticsStore,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  async run(ctx: JobContext): Promise<void> {
    const day = dayOf(this.clock.now());
    const wallets = await this.store.walletsToSnapshot();
    const stats = { day, wallets: wallets.length, ok: 0, errors: 0, holdings: 0, valueUsd: 0 };
    ctx.stats['snapshot'] = stats;
    await eachLimit(wallets, CONCURRENCY, async (wallet) => {
      try {
        const rows: StoredHolding[] = [];
        const tokens: TokenStub[] = [];
        for (let page = 1; page <= PAGES; page++) {
          const balances = await this.onchain.walletHoldingsPage(wallet.address, page);
          if (!balances) break;
          for (const h of balances.holdings) {
            rows.push({ mint: h.mint, amount: h.balance, priceUsd: h.priceUsd, valueUsd: h.valueUsd, liquidityUsd: h.liquidityUsd });
            tokens.push({
              mint: h.mint, symbol: h.symbol, name: h.name, decimals: null, coinId: h.coinId, priceUsd: h.priceUsd, liquidityUsd: h.liquidityUsd,
              isSpam: isSpamByRule({ mint: h.mint, priceUsd: h.priceUsd, liquidityUsd: h.liquidityUsd }),
            });
          }
          // sorted by value: a short page is the last, a page of dust means the rest is dust too
          if (balances.holdings.length < 100 || balances.holdings.every((h) => (h.valueUsd ?? 0) < 0.01)) break;
        }
        await this.store.saveHoldings(day, wallet, rows, tokens);
        stats.ok += 1;
        stats.holdings += rows.length;
        stats.valueUsd = Math.round(stats.valueUsd + rows.reduce((s, r) => s + (r.valueUsd ?? 0), 0));
      } catch (e) {
        stats.errors += 1;
        ctx.log(`${shortAddress(wallet.address)}: ${errorText(e)}`);
      }
    }, () => ctx.cancelled);
    ctx.log(`${day}: ${stats.ok} wallets, ${stats.holdings} holdings, $${stats.valueUsd.toLocaleString('en-US')} in all (spam included); ${stats.errors} errors`);
  }
}
