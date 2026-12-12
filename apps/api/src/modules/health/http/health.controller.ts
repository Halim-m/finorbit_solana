import { Controller, Get, Res } from '@nestjs/common';
import type { HealthResponse } from '@finscope/contracts';
import type { FastifyReply } from 'fastify';
import { CheckHealth } from '../application/check-health.js';

@Controller()
export class HealthController {
  constructor(private readonly checkHealth: CheckHealth) {}

  // Caddy takes a replica out of rotation on anything but 200
  @Get('healthz')
  async health(@Res({ passthrough: true }) reply: FastifyReply): Promise<HealthResponse> {
    const result = await this.checkHealth.execute();
    void reply.status(result.status === 'ok' ? 200 : 503);
    return result;
  }
}
