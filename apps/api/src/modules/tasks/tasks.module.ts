import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/index.js';
import { MarketModule } from '../market/index.js';
import { NotificationsModule } from '../notifications/index.js';
import { Tasks } from './application/tasks.js';
import { TasksAdminController, TasksController } from './http/tasks.controller.js';
import { DrizzleTaskRepository } from './infrastructure/drizzle-task-repository.js';
import { SolanaBalanceReader } from './infrastructure/solana-balance-reader.js';
import { BALANCE_READER, TASK_REPOSITORY } from './ports/task-ports.js';

@Module({
  imports: [IdentityModule, NotificationsModule, MarketModule],
  controllers: [TasksController, TasksAdminController],
  providers: [Tasks, { provide: TASK_REPOSITORY, useClass: DrizzleTaskRepository }, { provide: BALANCE_READER, useClass: SolanaBalanceReader }],
  exports: [Tasks],
})
export class TasksModule {}
