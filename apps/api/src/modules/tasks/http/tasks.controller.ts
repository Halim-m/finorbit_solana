import { Body, Controller, Delete, Get, HttpCode, Param, ParseIntPipe, Post, Put, UseGuards } from '@nestjs/common';
import { TaskInput, TaskPaidBody, type AdminTask, type AdminTaskList, type TaskCheckSummary, type TaskList, type TaskPayoutList, type TaskView } from '@finscope/contracts';
import { RateLimit } from '../../../shared/http/rate-limit.guard.js';
import { ZodPipe } from '../../../shared/http/zod.pipe.js';
import { AdminGuard, AuthGuard, CurrentUser, JuryCanRead, type AuthUser } from '../../identity/index.js';
import { Tasks } from '../application/tasks.js';

@Controller()
@UseGuards(AuthGuard)
export class TasksController {
  constructor(private readonly tasks: Tasks) {}

  @Get('tasks')
  mine(@CurrentUser() user: AuthUser): Promise<TaskList> {
    return this.tasks.mine(user.id);
  }

  @Post('campaigns/:id/tasks/:taskId/start')
  @HttpCode(200)
  @RateLimit({ bucket: 'task-start', limit: 20, windowSeconds: 3600, by: 'user' })
  start(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number, @Param('taskId', ParseIntPipe) taskId: number): Promise<TaskView> {
    return this.tasks.start(user.id, id, taskId);
  }

  @Post('campaigns/:id/tasks/:taskId/check')
  @HttpCode(200)
  @RateLimit({ bucket: 'task-check', limit: 12, windowSeconds: 3600, by: 'user' })
  check(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number, @Param('taskId', ParseIntPipe) taskId: number): Promise<TaskView> {
    return this.tasks.check(user.id, id, taskId);
  }
}

@Controller('admin')
@UseGuards(AdminGuard)
export class TasksAdminController {
  constructor(private readonly tasks: Tasks) {}

  @Get('campaigns/:id/tasks')
  @JuryCanRead()
  list(@Param('id', ParseIntPipe) id: number): Promise<AdminTaskList> {
    return this.tasks.adminList(id);
  }

  @Put('campaigns/:id/tasks/:taskId')
  put(@Param('id', ParseIntPipe) id: number, @Param('taskId', ParseIntPipe) taskId: number, @Body(new ZodPipe(TaskInput)) body: TaskInput): Promise<AdminTask> {
    return this.tasks.put(id, taskId, body);
  }

  @Delete('campaigns/:id/tasks/:taskId')
  @HttpCode(204)
  async remove(@Param('id', ParseIntPipe) id: number, @Param('taskId', ParseIntPipe) taskId: number): Promise<void> {
    await this.tasks.remove(id, taskId);
  }

  @Post('tasks/check')
  @HttpCode(200)
  check(): Promise<TaskCheckSummary> {
    return this.tasks.checkAll();
  }

  @Get('tasks/payouts')
  @JuryCanRead()
  payouts(): Promise<TaskPayoutList> {
    return this.tasks.payouts();
  }

  @Post('tasks/:taskId/paid/:userId')
  @HttpCode(204)
  async paid(@Param('taskId', ParseIntPipe) taskId: number, @Param('userId', ParseIntPipe) userId: number, @Body(new ZodPipe(TaskPaidBody)) body: { txHash: string }): Promise<void> {
    await this.tasks.markPaid(taskId, userId, body.txHash);
  }
}
