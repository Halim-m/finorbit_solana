import { MergeParticipations } from './application/merge-participations.js';
import { Module } from '@nestjs/common';
import { CampaignsModule } from '../campaigns/index.js';
import { MarketModule } from '../market/index.js';
import { IdentityModule } from '../identity/index.js';
import { WalletsModule } from '../wallets/index.js';
import { CampaignMarket } from './application/campaign-market.js';
import { CampaignViews } from './application/campaign-views.js';
import { HoldingEligibility } from './application/holding-eligibility.js';
import { DisqualifyWinner } from './application/disqualify-winner.js';
import { GetCampaign } from './application/get-campaign.js';
import { GetLive } from './application/get-live.js';
import { GetQuestion } from './application/get-question.js';
import { JoinCampaign } from './application/join-campaign.js';
import { ListCampaigns } from './application/list-campaigns.js';
import { SubmitAnswer } from './application/submit-answer.js';
import { WalletInsight } from './application/wallet-insight.js';
import { QuizAdminController } from './http/quiz-admin.controller.js';
import { QuizController } from './http/quiz.controller.js';
import { WalletInsightController } from './http/wallet-insight.controller.js';
import { AccountWinnerChecks, CryptoRandomness, MarketHoldings } from './infrastructure/adapters.js';
import { DrizzleParticipationRepository } from './infrastructure/drizzle-participation-repository.js';
import { HOLDINGS, RANDOMNESS, WINNER_CHECKS } from './ports/collaborators.js';
import { PARTICIPATION_REPOSITORY } from './ports/participation-repository.js';

@Module({
  imports: [IdentityModule, CampaignsModule, WalletsModule, MarketModule],
  controllers: [QuizController, QuizAdminController, WalletInsightController],
  providers: [
    MergeParticipations, CampaignViews, ListCampaigns, GetCampaign, JoinCampaign, GetQuestion, SubmitAnswer, GetLive, DisqualifyWinner, HoldingEligibility, CampaignMarket, WalletInsight,
    { provide: PARTICIPATION_REPOSITORY, useClass: DrizzleParticipationRepository },
    { provide: RANDOMNESS, useClass: CryptoRandomness },
    { provide: WINNER_CHECKS, useClass: AccountWinnerChecks },
    { provide: HOLDINGS, useClass: MarketHoldings },
  ],
})
export class QuizModule {}
