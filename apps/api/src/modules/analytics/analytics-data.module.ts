import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/index.js';
import { InsightsModule } from '../insights/index.js';
import { MarketModule } from '../market/index.js';
import { AnalyticsAiModule } from './analytics-ai.module.js';
import { AiTokensJob } from './application/data/ai-tokens.job.js';
import { AnalyticsConsole } from './application/data/analytics-console.js';
import { DailySchedule } from './application/data/daily-schedule.js';
import { DiscoverJob } from './application/data/discover.job.js';
import { JobRunner } from './application/data/job-runner.js';
import { MetricsJob } from './application/data/metrics.job.js';
import { Population } from './application/data/population.js';
import { SnapshotJob } from './application/data/snapshot.job.js';
import { SyncOwnersJob } from './application/data/sync-owners.job.js';
import { SyncWalletsJob } from './application/data/sync-wallets.job.js';
import { TokensJob } from './application/data/tokens.job.js';
import { JobRegistry } from './application/jobs.js';
import { AnalyticsDataController } from './http/data/analytics-data.controller.js';
import { PgAnalyticsReader } from './infrastructure/data/pg-analytics-reader.js';
import { PgAnalyticsStore } from './infrastructure/data/pg-analytics-store.js';
import { PgJobRunStore } from './infrastructure/data/pg-job-run-store.js';
import { CatalogLiveCampaigns, InsightsAppAccounts } from './infrastructure/data/sources.js';
import { ANALYTICS_READER } from './ports/data/analytics-reader.js';
import { ANALYTICS_STORE } from './ports/data/analytics-store.js';
import { JOB_RUN_STORE } from './ports/data/job-run-store.js';
import { APP_ACCOUNTS, LIVE_CAMPAIGNS } from './ports/data/sources.js';

/**
 * Data side of the analytics (owner: data work): tracked people, CoinGecko sync, tokens and AI labels, holdings
 * closes, metrics and scores, job runner and nightly schedule, overview, data browser, people detail.
 *
 * Other parts add jobs by registering them in the exported JobRegistry (in a provider's onModuleInit) under a key of
 * DAILY_ORDER; the exported JobRunner runs any registered job (`run` waits for the end, `start` returns at once).
 */
@Module({
  imports: [AnalyticsAiModule, IdentityModule, MarketModule, InsightsModule],
  controllers: [AnalyticsDataController],
  providers: [
    JobRegistry,
    JobRunner,
    DailySchedule,
    Population,
    AnalyticsConsole,
    SyncOwnersJob,
    DiscoverJob,
    SyncWalletsJob,
    TokensJob,
    AiTokensJob,
    SnapshotJob,
    MetricsJob,
    { provide: JOB_RUN_STORE, useClass: PgJobRunStore },
    { provide: ANALYTICS_STORE, useClass: PgAnalyticsStore },
    { provide: ANALYTICS_READER, useClass: PgAnalyticsReader },
    { provide: APP_ACCOUNTS, useClass: InsightsAppAccounts },
    { provide: LIVE_CAMPAIGNS, useClass: CatalogLiveCampaigns },
  ],
  exports: [JobRegistry, JobRunner, AnalyticsAiModule],
})
export class AnalyticsDataModule {}
