import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import type { AdminWhoami } from '@finscope/contracts';
import { AdminGuard, JuryCanRead, type AdminRole } from './admin.guard.js';

/** Who the console is talking to: a full admin, or the jury's read-only account (the console hides what it cannot do). */
@Controller('admin')
@UseGuards(AdminGuard)
export class AdminRoleController {
  @Get('whoami')
  @JuryCanRead()
  whoami(@Req() request: FastifyRequest & { adminRole?: AdminRole }): AdminWhoami {
    return { role: request.adminRole ?? 'admin' };
  }
}
