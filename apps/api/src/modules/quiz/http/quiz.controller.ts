import { Body, Controller, Get, HttpCode, Param, ParseIntPipe, Post, UseGuards } from '@nestjs/common';
import {
  AnswerBody,
  type AnswerResult,
  type CampaignListResponse,
  type CampaignSummary,
  type LiveView,
  type QuestionView,
  type ResultView,
} from '@finscope/contracts';
import { RateLimit } from '../../../shared/http/rate-limit.guard.js';
import { ZodPipe } from '../../../shared/http/zod.pipe.js';
import { AuthGuard, CurrentUser, type AuthUser } from '../../identity/index.js';
import { GetCampaign } from '../application/get-campaign.js';
import { GetLive } from '../application/get-live.js';
import { GetQuestion } from '../application/get-question.js';
import { JoinCampaign } from '../application/join-campaign.js';
import { ListCampaigns } from '../application/list-campaigns.js';
import { SubmitAnswer } from '../application/submit-answer.js';

// limited per account, never per address: mobile carriers put many people behind one
// the hottest path: counted per replica, so playing never waits on an extra database round trip
const QUIZ_LIMIT = { bucket: 'quiz', limit: 120, windowSeconds: 60, by: 'user', scope: 'local' } as const;

@Controller('campaigns')
@UseGuards(AuthGuard)
export class QuizController {
  constructor(
    private readonly list: ListCampaigns,
    private readonly getCampaign: GetCampaign,
    private readonly join: JoinCampaign,
    private readonly getQuestion: GetQuestion,
    private readonly submit: SubmitAnswer,
    private readonly live: GetLive,
  ) {}

  @Get()
  campaigns(@CurrentUser() user: AuthUser): Promise<CampaignListResponse> {
    return this.list.execute(user.id, user.onboarded);
  }

  @Get(':id')
  @RateLimit(QUIZ_LIMIT)
  one(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number): Promise<CampaignSummary> {
    return this.getCampaign.execute(user.id, user.onboarded, id);
  }

  @Post(':id/join')
  @HttpCode(200)
  @RateLimit(QUIZ_LIMIT)
  joinCampaign(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number): Promise<CampaignSummary> {
    return this.join.execute(user.id, user.onboarded, id);
  }

  @Get(':id/question')
  @RateLimit(QUIZ_LIMIT)
  question(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number): Promise<QuestionView> {
    return this.getQuestion.execute(user.id, id);
  }

  @Post(':id/answers')
  @HttpCode(200)
  @RateLimit(QUIZ_LIMIT)
  answer(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(AnswerBody)) body: { questionId: number; option: number; idemKey: string },
  ): Promise<AnswerResult> {
    return this.submit.execute(user.id, id, body);
  }

  @Get(':id/live')
  @RateLimit(QUIZ_LIMIT)
  liveView(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number): Promise<LiveView> {
    return this.live.live(id, user.onboarded);
  }

  @Get(':id/result')
  result(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number): Promise<ResultView> {
    return this.live.result(user.id, id);
  }
}
