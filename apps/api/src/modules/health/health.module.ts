import { Module } from '@nestjs/common';
import { CheckHealth } from './application/check-health.js';
import { HealthController } from './http/health.controller.js';
import { PgDatabaseProbe } from './infrastructure/pg-database-probe.js';
import { DATABASE_PROBE } from './ports/database-probe.js';

@Module({
  controllers: [HealthController],
  providers: [CheckHealth, { provide: DATABASE_PROBE, useClass: PgDatabaseProbe }],
})
export class HealthModule {}
