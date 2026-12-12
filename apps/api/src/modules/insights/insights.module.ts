import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/index.js';
import { Insights } from './application/insights.js';
import { PgInsightsReader } from './infrastructure/pg-insights-reader.js';
import { INSIGHTS_READER } from './ports/insights-reader.js';
import { InsightsController } from './http/insights.controller.js';

@Module({
  imports: [IdentityModule],
  controllers: [InsightsController],
  providers: [Insights, { provide: INSIGHTS_READER, useClass: PgInsightsReader }],
  exports: [Insights],
})
export class InsightsModule {}
