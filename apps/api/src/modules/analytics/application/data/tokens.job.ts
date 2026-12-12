import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import { CLOCK, type Clock } from '../../../../shared/kernel/clock.js';
import { ONCHAIN_DATA, type OnchainData, type OnchainToken } from '../../../market/index.js';
import { NATIVE_SOL, SOL_MINT } from '../../domain/categories.js';
import { isSpamByRule, isStableMint, primaryCategoryOf } from '../../domain/data/category-map.js';
import { ANALYTICS_STORE, type AnalyticsStore, type TokenRefresh } from '../../ports/data/analytics-store.js';
import { JobRegistry, type AnalyticsJob, type JobContext } from '../jobs.js';
import { eachLimit } from './each.js';
import { errorText } from './job-runner.js';

const BATCH = 30;
/** token info (+ coin) lookups a night at most: the rest wait for the next run */
const INFO_LIMIT = 1_500;
const INFO_CONCURRENCY = 4;

/**
 * Every mint seen in trades, transfers, holdings and PnL: name, symbol, decimals, price, liquidity and market cap from
 * CoinGecko's onchain data (30 a call); spam by rule (no price, or under $1k of liquidity) unless set by hand;
 * categories from GeckoTerminal's token info and, when the token is a listed coin, CoinGecko's coin categories, mapped
 * to our keys. Transfers are then valued at the tokens' prices.
 */
@Injectable()
export class TokensJob implements AnalyticsJob, OnModuleInit {
  readonly key = 'tokens';
  readonly title = 'Refresh tokens';
  readonly about = 'Prices, liquidity and market cap of every token seen (CoinGecko onchain, 30 per call), spam by rule (no price or under $1k liquidity, unless hand-edited), and categories from GeckoTerminal and CoinGecko mapped to ours.';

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
    const seen = await this.store.mintsSeen();
    const native = seen.includes(NATIVE_SOL);
    const mints = [...new Set([...seen.filter((m) => m !== NATIVE_SOL), ...(native ? [SOL_MINT] : [])])];
    const stats = { mints: seen.length, known: 0, unknown: 0, failed: 0, spam: 0, checked: 0, categorised: 0, transfersValued: 0 };
    ctx.stats['tokens'] = stats;

    const rows: TokenRefresh[] = [];
    for (let i = 0; i < mints.length && !ctx.cancelled; i += BATCH) {
      const batch = mints.slice(i, i + BATCH);
      let found: Map<string, OnchainToken>;
      try {
        found = new Map((await this.onchain.tokensMulti(batch)).map((t) => [t.mint, t]));
      } catch (e) {
        stats.failed += batch.length;
        if (stats.failed === batch.length) ctx.log(`token batch failed: ${errorText(e)}`);
        continue;
      }
      for (const mint of batch) {
        const t = found.get(mint);
        rows.push(t ? refreshOf(t) : unknownToken(mint));
        if (t) stats.known += 1;
        else stats.unknown += 1;
      }
    }
    const sol = rows.find((r) => r.mint === SOL_MINT);
    if (native && sol) rows.push({ ...sol, mint: NATIVE_SOL, name: 'Solana', symbol: 'SOL', coinId: 'solana' });
    stats.spam = rows.filter((r) => r.isSpam).length;
    await this.store.refreshTokens(rows, this.clock.now());
    ctx.log(`${rows.length} tokens refreshed: ${stats.known} known to CoinGecko, ${stats.unknown} not (spam), ${stats.spam} spam in all, ${stats.failed} failed`);

    const need = await this.store.tokensNeedingCategories(INFO_LIMIT);
    const results: { mint: string; categories: string[]; category: string | null; gtScore: number | null }[] = [];
    let infoErrors = 0;
    await eachLimit(need, INFO_CONCURRENCY, async ({ mint, coinId }) => {
      const info = await this.onchain.tokenInfo(mint).catch(() => {
        infoErrors += 1;
        return null;
      });
      const coin = coinId ? await this.onchain.coin(coinId).catch(() => null) : null;
      const names = [...new Set([...(info?.categories ?? []), ...(coin?.categories ?? [])])];
      results.push({ mint, categories: names, category: primaryCategoryOf(mint, names), gtScore: info?.gtScore ?? null });
    }, () => ctx.cancelled);
    await this.store.setCoinGeckoCategories(results);
    stats.checked = results.length;
    stats.categorised = results.filter((r) => r.category).length;
    ctx.log(`${results.length} uncategorised tokens looked up: ${stats.categorised} categorised${infoErrors ? `, ${infoErrors} lookups failed` : ''}`);

    stats.transfersValued = await this.store.valueTransfers();
    ctx.log(`${stats.transfersValued} transfers valued at current prices`);
  }
}

function refreshOf(t: OnchainToken): TokenRefresh {
  return {
    mint: t.mint, symbol: t.symbol, name: t.name, coinId: t.coinId, decimals: t.decimals || null, priceUsd: t.priceUsd, liquidityUsd: t.liquidityUsd,
    marketCapUsd: t.marketCapUsd, isSpam: isSpamByRule(t), isStable: isStableMint(t.mint),
  };
}

function unknownToken(mint: string): TokenRefresh {
  return {
    mint, symbol: '', name: '', coinId: null, decimals: null, priceUsd: null, liquidityUsd: null, marketCapUsd: null,
    isSpam: isSpamByRule({ mint, priceUsd: null, liquidityUsd: null }), isStable: isStableMint(mint),
  };
}
