import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import { ANALYTICS_STORE, type AnalyticsStore } from '../../ports/data/analytics-store.js';
import { APP_ACCOUNTS, type AppAccountsSource } from '../../ports/data/sources.js';
import { JobRegistry, type AnalyticsJob, type JobContext } from '../jobs.js';

/** Mirrors the app's accounts and their proven Solana wallets as `app` people (accounts with no wallet too). */
@Injectable()
export class SyncOwnersJob implements AnalyticsJob, OnModuleInit {
  readonly key = 'sync-owners';
  readonly title = 'Sync app accounts';
  readonly about = 'Mirrors every app account and its proven Solana wallets as an app person; a wallet an account now proves moves to it, an unlinked one is dropped.';

  constructor(
    private readonly registry: JobRegistry,
    @Inject(APP_ACCOUNTS) private readonly accounts: AppAccountsSource,
    @Inject(ANALYTICS_STORE) private readonly store: AnalyticsStore,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  async run(ctx: JobContext): Promise<void> {
    const result = await this.store.mirrorAppPeople(await this.accounts.list());
    Object.assign(ctx.stats, result);
    ctx.log(`${result.people} accounts with ${result.wallets} wallets: ${result.added} new accounts, ${result.removed} removed; `
      + `${result.walletsAdded} wallets added, ${result.walletsRemoved} unlinked, ${result.moved} moved from tracked people`);
  }
}
