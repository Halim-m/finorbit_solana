import { Body, Controller, Get, HttpCode, Param, ParseIntPipe, Post, UseGuards } from '@nestjs/common';
import {
  AnswerBody,
  type AnswerResult,
  type CampaignListResponse,
  type CampaignSummary,
  type EligibilityCheck,
  type LiveView,
  type QuestionView,
  type ResultView,
  type TokenHealth,
  type TokenMarket,
} from '@finscope/contracts';
import { RateLimit } from '../../../shared/http/rate-limit.guard.js';
import { ZodPipe } from '../../../shared/http/zod.pipe.js';
import { AuthGuard, CurrentUser, type AuthUser } from '../../identity/index.js';
import { CampaignMarket } from '../application/campaign-market.js';
import { GetCampaign } from '../application/get-campaign.js';
import { GetLive } from '../application/get-live.js';
import { GetQuestion } from '../application/get-question.js';
import { JoinCampaign } from '../application/join-campaign.js';
import { ListCampaigns } from '../application/list-campaigns.js';
import { SubmitAnswer } from '../application/submit-answer.js';

// limited per account, never per address: mobile carriers put many people behind one
// the hottest path: counted per replica, so playing never waits on an extra database round trip
const QUIZ_LIMIT = { bucket: 'quiz', limit: 120, windowSeconds: 60, by: 'user', scope: 'local' } as const;
// each check reads the chain and a price: a person asking now and then is plenty
const HOLDING_LIMIT = { bucket: 'holding-check', limit: 10, windowSeconds: 60, by: 'user' } as const;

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
    private readonly market: CampaignMarket,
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

  @Get(':id/market')
  @RateLimit(QUIZ_LIMIT)
  marketCard(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number): Promise<TokenMarket> {
    return this.market.card(user.onboarded, id);
  }

  @Get(':id/health')
  @RateLimit(QUIZ_LIMIT)
  healthCard(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number): Promise<TokenHealth> {
    return this.market.health(user.onboarded, id);
  }

  @Get(':id/eligibility/check')
  @RateLimit(HOLDING_LIMIT)
  checkEligibility(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number): Promise<EligibilityCheck> {
    return this.market.check(user.id, user.onboarded, id);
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
