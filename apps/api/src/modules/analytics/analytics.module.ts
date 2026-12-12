import { Module } from '@nestjs/common';
import { AnalyticsDataModule } from './analytics-data.module.js';
import { AnalyticsSegmentsModule } from './analytics-segments.module.js';

/** Analytics of the Solana edition, from CoinGecko and the Solana network only. Design: docs/analytics.md. */
@Module({ imports: [AnalyticsDataModule, AnalyticsSegmentsModule] })
export class AnalyticsModule {}
