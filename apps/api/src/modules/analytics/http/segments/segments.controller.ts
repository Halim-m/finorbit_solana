import { Body, Controller, Delete, Get, HttpCode, Param, ParseIntPipe, Post, Put, UseGuards } from '@nestjs/common';
import {
  AudiencePreviewBody,
  ExplainBody,
  PeopleGroupBody,
  PeopleQueryBody,
  RuleFormatBody,
  RuleNlBody,
  RuleParseBody,
  SegmentInput,
  type AnalyticsCatalog,
  type AudiencePreview,
  type ExplainResult,
  type PeopleGroupResult,
  type PeopleQueryResult,
  type RuleNlResult,
  type Segment,
} from '@finscope/contracts';
import type { z } from 'zod';
import { RateLimit } from '../../../../shared/http/rate-limit.guard.js';
import { ZodPipe } from '../../../../shared/http/zod.pipe.js';
import { AdminGuard, JuryCanRead } from '../../../identity/index.js';
import { Audiences } from '../../application/segments/audience.js';
import { SavedSegments } from '../../application/segments/saved-segments.js';
import { Segments } from '../../application/segments/segments.js';

/** Queries over the whole population: 60 a minute per account, across people query, group, explain and preview. */
const QUERY_LIMIT = { bucket: 'analytics-query', limit: 60, windowSeconds: 60, by: 'user', scope: 'local' } as const;
/** Each plain-English rule is a DeepSeek call. */
const NL_LIMIT = { bucket: 'analytics-nl', limit: 10, windowSeconds: 60, by: 'user', scope: 'local' } as const;

/** Segments in the console: catalog, rule language, people, saved segments. The jury reads, never saves. */
@Controller('admin/analytics')
@UseGuards(AdminGuard)
export class SegmentsController {
  constructor(
    private readonly segments: Segments,
    private readonly saved: SavedSegments,
  ) {}

  @Get('catalog')
  @JuryCanRead()
  catalog(): Promise<AnalyticsCatalog> {
    return this.segments.catalog();
  }

  @Post('rule/parse')
  @HttpCode(200)
  @JuryCanRead()
  parse(@Body(new ZodPipe(RuleParseBody)) body: z.infer<typeof RuleParseBody>) {
    return this.segments.parse(body.text);
  }

  @Post('rule/format')
  @HttpCode(200)
  @JuryCanRead()
  format(@Body(new ZodPipe(RuleFormatBody)) body: z.infer<typeof RuleFormatBody>): { text: string } {
    return this.segments.format(body.rule);
  }

  @Post('rule/nl')
  @HttpCode(200)
  @JuryCanRead()
  @RateLimit(NL_LIMIT)
  nl(@Body(new ZodPipe(RuleNlBody)) body: z.infer<typeof RuleNlBody>): Promise<RuleNlResult> {
    return this.segments.nl(body.text);
  }

  @Post('people/query')
  @HttpCode(200)
  @JuryCanRead()
  @RateLimit(QUERY_LIMIT)
  query(@Body(new ZodPipe(PeopleQueryBody)) body: PeopleQueryBody): Promise<PeopleQueryResult> {
    return this.segments.query(body);
  }

  @Post('people/group')
  @HttpCode(200)
  @JuryCanRead()
  @RateLimit(QUERY_LIMIT)
  group(@Body(new ZodPipe(PeopleGroupBody)) body: z.infer<typeof PeopleGroupBody>): Promise<PeopleGroupResult> {
    return this.segments.group(body);
  }

  @Post('people/:id/explain')
  @HttpCode(200)
  @JuryCanRead()
  @RateLimit(QUERY_LIMIT)
  explain(@Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(ExplainBody)) body: z.infer<typeof ExplainBody>): Promise<ExplainResult> {
    return this.segments.explain(id, body.rule);
  }

  @Get('segments')
  @JuryCanRead()
  list(): Promise<{ segments: Segment[] }> {
    return this.saved.list();
  }

  // id 0 creates a segment; any other id replaces that one
  @Put('segments/:id')
  save(@Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(SegmentInput)) body: SegmentInput): Promise<Segment> {
    return this.saved.save(id, body);
  }

  @Delete('segments/:id')
  @HttpCode(204)
  async remove(@Param('id', ParseIntPipe) id: number): Promise<void> {
    await this.saved.remove(id);
  }
}

/** Who a segment campaign's tiers reach, while it is edited (id 0: an unsaved draft). */
@Controller('admin/campaigns')
@UseGuards(AdminGuard)
export class AudienceController {
  constructor(private readonly audiences: Audiences) {}

  @Post(':id/audience/preview')
  @HttpCode(200)
  @JuryCanRead()
  @RateLimit(QUERY_LIMIT)
  preview(@Param('id', ParseIntPipe) _id: number, @Body(new ZodPipe(AudiencePreviewBody)) body: z.infer<typeof AudiencePreviewBody>): Promise<AudiencePreview> {
    return this.audiences.preview(body);
  }
}
