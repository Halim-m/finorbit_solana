import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/index.js';
import { RewardsModule } from '../rewards/index.js';
import { Boards } from './application/boards.js';
import { BoardsAdminController, BoardsController } from './http/boards.controller.js';
import { DrizzleBoardRepository } from './infrastructure/drizzle-board-repository.js';
import { BOARD_REPOSITORY } from './ports/board-repository.js';

@Module({
  imports: [IdentityModule, RewardsModule],
  controllers: [BoardsController, BoardsAdminController],
  providers: [Boards, { provide: BOARD_REPOSITORY, useClass: DrizzleBoardRepository }],
  exports: [Boards],
})
export class LeaderboardsModule {}
