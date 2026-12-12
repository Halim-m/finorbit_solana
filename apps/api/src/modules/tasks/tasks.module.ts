import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/index.js';
import { NotificationsModule } from '../notifications/index.js';
import { Tasks } from './application/tasks.js';
import { TasksAdminController, TasksController } from './http/tasks.controller.js';
import { DrizzleTaskRepository } from './infrastructure/drizzle-task-repository.js';
import { ViemBalanceReader } from './infrastructure/viem-balance-reader.js';
import { BALANCE_READER, TASK_REPOSITORY } from './ports/task-ports.js';

@Module({
  imports: [IdentityModule, NotificationsModule],
  controllers: [TasksController, TasksAdminController],
  providers: [Tasks, { provide: TASK_REPOSITORY, useClass: DrizzleTaskRepository }, { provide: BALANCE_READER, useClass: ViemBalanceReader }],
})
export class TasksModule {}
