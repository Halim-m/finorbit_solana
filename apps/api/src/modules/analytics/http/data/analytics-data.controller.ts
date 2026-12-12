import { Body, Controller, Get, HttpCode, Param, ParseIntPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { TokenPatch, TrackBody, routes, type AnalyticsOverview, type DataPage, type JobList, type JobRun, type PersonActivity, type PersonDetail } from '@finscope/contracts';
import type { z } from 'zod';
import { RateLimit } from '../../../../shared/http/rate-limit.guard.js';
import { ZodPipe } from '../../../../shared/http/zod.pipe.js';
import { AdminGuard, JuryCanRead } from '../../../identity/index.js';
import { AnalyticsConsole } from '../../application/data/analytics-console.js';
import { JobRunner, runView } from '../../application/data/job-runner.js';

const READ = { bucket: 'analytics-read', limit: 120, windowSeconds: 60, by: 'user', scope: 'local' } as const;
const WRITE = { bucket: 'analytics-write', limit: 30, windowSeconds: 60, by: 'user', scope: 'local' } as const;
const PageQuery = routes.analyticsData.query;
const ActivityQuery = routes.analyticsPersonActivity.query;

/** The data side of the console's analytics: overview, jobs, data browser, people detail (the jury may read all of it). */
@Controller('admin/analytics')
@UseGuards(AdminGuard)
export class AnalyticsDataController {
  constructor(
    private readonly console: AnalyticsConsole,
    private readonly runner: JobRunner,
  ) {}

  @Get('overview')
  @JuryCanRead()
  @RateLimit(READ)
  overview(): Promise<AnalyticsOverview> {
    return this.console.overview();
  }

  @Get('jobs')
  @JuryCanRead()
  @RateLimit(READ)
  jobs(): Promise<JobList> {
    return this.runner.list();
  }

  /** Starts a job now (`daily` runs the nightly order); 409 job_running while another one runs. */
  @Post('jobs/:key/run')
  @HttpCode(200)
  @RateLimit(WRITE)
  async run(@Param('key') key: string): Promise<JobRun> {
    return runView(await this.runner.start(key, 'manual'));
  }

  @Get('data/:name')
  @JuryCanRead()
  @RateLimit(READ)
  data(@Param('name') name: string, @Query(new ZodPipe(PageQuery)) query: z.infer<typeof PageQuery>): Promise<DataPage> {
    return this.console.data(name, query.page ?? 1, query.q);
  }

  @Patch('tokens/:mint')
  @RateLimit(WRITE)
  patchToken(@Param('mint') mint: string, @Body(new ZodPipe(TokenPatch)) body: z.infer<typeof TokenPatch>): Promise<DataPage> {
    return this.console.patchToken(mint, body);
  }

  @Post('people/track')
  @HttpCode(200)
  @RateLimit(WRITE)
  track(@Body(new ZodPipe(TrackBody)) body: z.infer<typeof TrackBody>) {
    return this.console.track(body);
  }

  @Get('people/:id')
  @JuryCanRead()
  @RateLimit(READ)
  person(@Param('id', ParseIntPipe) id: number): Promise<PersonDetail> {
    return this.console.person(id);
  }

  @Get('people/:id/activity')
  @JuryCanRead()
  @RateLimit(READ)
  activity(@Param('id', ParseIntPipe) id: number, @Query(new ZodPipe(ActivityQuery)) query: z.infer<typeof ActivityQuery>): Promise<PersonActivity> {
    return this.console.activity(id, query.page ?? 1, query.type ?? null);
  }
}
