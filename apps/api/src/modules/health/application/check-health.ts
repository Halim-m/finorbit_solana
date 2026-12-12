import { Inject, Injectable } from '@nestjs/common';
import type { HealthResponse } from '@finscope/contracts';
import { DATABASE_PROBE, type DatabaseProbe } from '../ports/database-probe.js';

@Injectable()
export class CheckHealth {
  constructor(@Inject(DATABASE_PROBE) private readonly database: DatabaseProbe) {}

  async execute(): Promise<HealthResponse> {
    const up = await this.database.isUp();
    return { status: up ? 'ok' : 'degraded', database: up ? 'up' : 'down' };
  }
}
