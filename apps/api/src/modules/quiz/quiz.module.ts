import { MergeParticipations } from './application/merge-participations.js';
import { Module } from '@nestjs/common';
import { CampaignsModule } from '../campaigns/index.js';
import { IdentityModule } from '../identity/index.js';
import { WalletsModule } from '../wallets/index.js';
import { CampaignViews } from './application/campaign-views.js';
import { DisqualifyWinner } from './application/disqualify-winner.js';
import { GetCampaign } from './application/get-campaign.js';
import { GetLive } from './application/get-live.js';
import { GetQuestion } from './application/get-question.js';
import { JoinCampaign } from './application/join-campaign.js';
import { ListCampaigns } from './application/list-campaigns.js';
import { SubmitAnswer } from './application/submit-answer.js';
import { QuizAdminController } from './http/quiz-admin.controller.js';
import { QuizController } from './http/quiz.controller.js';
import { AccountWinnerChecks, CryptoRandomness } from './infrastructure/adapters.js';
import { DrizzleParticipationRepository } from './infrastructure/drizzle-participation-repository.js';
import { RANDOMNESS, WINNER_CHECKS } from './ports/collaborators.js';
import { PARTICIPATION_REPOSITORY } from './ports/participation-repository.js';

@Module({
  imports: [IdentityModule, CampaignsModule, WalletsModule],
  controllers: [QuizController, QuizAdminController],
  providers: [
    MergeParticipations, CampaignViews, ListCampaigns, GetCampaign, JoinCampaign, GetQuestion, SubmitAnswer, GetLive, DisqualifyWinner,
    { provide: PARTICIPATION_REPOSITORY, useClass: DrizzleParticipationRepository },
    { provide: RANDOMNESS, useClass: CryptoRandomness },
    { provide: WINNER_CHECKS, useClass: AccountWinnerChecks },
  ],
})
export class QuizModule {}
