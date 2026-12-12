import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import { CLOCK, type Clock } from '../../../../shared/kernel/clock.js';
import { ONCHAIN_DATA, type OnchainData, type WalletTrade, type WalletTransfer } from '../../../market/index.js';
import {
  MAX_TRADES, MAX_TRANSFERS, isDustTransfer, looksLikeBotPage, syncStart, syncWindows, windowEnd,
} from '../../domain/data/sync-plan.js';
import {
  ANALYTICS_STORE, type AnalyticsStore, type StoredPnl, type StoredTrade, type StoredTransfer, type SyncWallet, type TokenStub,
} from '../../ports/data/analytics-store.js';
import { JobRegistry, type AnalyticsJob, type JobContext } from '../jobs.js';
import { eachLimit, shortAddress } from './each.js';
import { errorText } from './job-runner.js';

/** wallets synced at once; CoinGecko calls are paced by the client on top of this */
const CONCURRENCY = 8;
const PNL_PAGES = 3;

type Outcome = { status: 'ok'; trades: number; transfers: number; capped: boolean } | { status: 'bot' };

/**
 * Reads every wallet's DEX trades, token transfers and PnL from CoinGecko: a year back the first time, then from where
 * the last sync ended, newest first in 30-day windows, at most ~3000 trades and ~3000 transfers a wallet. A wallet
 * whose first page shows 100+ trades a day is a program and is marked `skipped_bot`. Transfers that are legs of the
 * wallet's own swaps (or their fees) and native SOL dust are not kept. One wallet failing does not stop the rest.
 */
@Injectable()
export class SyncWalletsJob implements AnalyticsJob, OnModuleInit {
  readonly key = 'sync-wallets';
  readonly title = 'Sync wallets from CoinGecko';
  readonly about = 'Reads each wallet\'s trades, transfers and PnL from CoinGecko (a year back the first time, then incremental; up to ~3000 trades a wallet). Bot-like wallets (100+ trades a day) are skipped.';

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
    const wallets = await this.store.walletsToSync();
    const stats = { wallets: wallets.length, ok: 0, errors: 0, bots: 0, capped: 0, trades: 0, transfers: 0 };
    ctx.stats['sync'] = stats;
    ctx.log(`${wallets.length} wallets to sync`);
    await eachLimit(wallets, CONCURRENCY, async (wallet) => {
      try {
        const outcome = await this.syncWallet(wallet);
        if (outcome.status === 'bot') {
          stats.bots += 1;
          ctx.log(`${shortAddress(wallet.address)}: 100+ trades a day, skipped as a bot`);
          return;
        }
        stats.ok += 1;
        stats.trades += outcome.trades;
        stats.transfers += outcome.transfers;
        if (outcome.capped) stats.capped += 1;
      } catch (e) {
        stats.errors += 1;
        ctx.log(`${shortAddress(wallet.address)}: ${errorText(e)}`);
        await this.store.markWallet(wallet.address, 'error', errorText(e), this.clock.now()).catch(() => undefined);
      }
    }, () => ctx.cancelled);
    ctx.log(`${stats.ok} synced (${stats.trades} trades and ${stats.transfers} transfers read, already stored ones skipped; ${stats.capped} capped), ${stats.bots} bots, ${stats.errors} errors`);
  }

  private async syncWallet(wallet: SyncWallet): Promise<Outcome> {
    const now = this.clock.now();
    const end = windowEnd(now);
    const windows = syncWindows(syncStart(wallet.syncedUntil, now), end);
    let horizon = windows.at(-1)?.from ?? end;
    let capped = false;

    const trades: WalletTrade[] = [];
    let first = true;
    reading: for (const window of windows) {
      let cursor: string | null = null;
      do {
        const page = await this.onchain.walletTradesPage(wallet.address, window, cursor);
        if (first) {
          first = false;
          if (looksLikeBotPage(page.items.map((t) => t.at))) {
            await this.store.markWallet(wallet.address, 'skipped_bot', 'over 100 trades a day', now);
            return { status: 'bot' };
          }
        }
        trades.push(...page.items);
        cursor = page.nextCursor;
        if (trades.length >= MAX_TRADES) {
          // the oldest trade read: transfers are read no further back, so every kept transfer can be checked against them
          capped = true;
          horizon = new Date(Math.min(...trades.map((t) => new Date(t.at).getTime())));
          break reading;
        }
      } while (cursor);
    }

    const tradeTxs = new Set(trades.map((t) => t.txHash));
    const transfers: WalletTransfer[] = [];
    let read = 0;
    reading: for (const window of windows) {
      if (window.to.getTime() <= horizon.getTime()) break;
      const from = window.from.getTime() < horizon.getTime() ? horizon : window.from;
      let cursor: string | null = null;
      do {
        const page = await this.onchain.walletTransfersPage(wallet.address, { from, to: window.to }, cursor);
        read += page.items.length;
        for (const t of page.items) {
          if (new Date(t.at).getTime() < horizon.getTime() || tradeTxs.has(t.txHash) || isDustTransfer(t)) continue;
          transfers.push(t);
        }
        cursor = page.nextCursor;
        if (read >= MAX_TRANSFERS) {
          capped = true;
          break reading;
        }
      } while (cursor);
    }

    const pnl: StoredPnl[] = [];
    let pnlKnown = false;
    for (let page = 1; page <= PNL_PAGES; page++) {
      const result = await this.onchain.walletPnlPage(wallet.address, page);
      if (!result) break;
      pnlKnown = true;
      pnl.push(...result.tokens.map((t) => ({
        mint: t.mint, realizedUsd: t.realizedUsd, unrealizedUsd: t.unrealizedUsd, buys: t.buys, sells: t.sells, boughtUsd: t.boughtUsd, soldUsd: t.soldUsd,
      })));
      if (result.tokens.length < 300) break;
    }

    const stubs: TokenStub[] = [
      ...transfers.map((t) => ({ mint: t.mint, symbol: t.symbol, name: t.name, decimals: t.decimals })),
      ...(pnlKnown ? pnl.map((p) => ({ mint: p.mint, symbol: '', name: '', decimals: null })) : []),
    ];
    const times = [...trades, ...transfers].map((t) => new Date(t.at).getTime());
    await this.store.saveWalletSync(wallet, {
      trades: trades.map(storedTrade),
      transfers: transfers.map(storedTransfer),
      pnl: pnlKnown ? pnl : null,
      tokens: stubs,
      syncedUntil: end,
      firstSeenAt: times.length ? new Date(Math.min(...times)) : null,
      at: now,
    });
    return { status: 'ok', trades: trades.length, transfers: transfers.length, capped };
  }
}

const storedTrade = (t: WalletTrade): StoredTrade => ({
  id: t.id, at: new Date(t.at), kind: t.kind, fromMint: t.fromMint, toMint: t.toMint, fromAmount: t.fromAmount, toAmount: t.toAmount,
  volumeUsd: t.volumeUsd, protocol: t.dex ?? '', pool: t.poolAddress, txHash: t.txHash,
});

const storedTransfer = (t: WalletTransfer): StoredTransfer => ({
  id: t.id, at: new Date(t.at), direction: t.direction, mint: t.mint, amount: t.amount, counterparty: t.counterparty, txHash: t.txHash,
});
