import { Body, Controller, Delete, Get, HttpCode, Param, ParseIntPipe, Put, Query, UseGuards } from '@nestjs/common';
import { BoardInput, PutBoardScoresBody, type BoardList, type BoardRows, type BoardView } from '@finscope/contracts';
import { ZodPipe } from '../../../shared/http/zod.pipe.js';
import { AdminGuard, AuthGuard, CurrentUser, JuryCanRead, type AuthUser } from '../../identity/index.js';
import { Boards } from '../application/boards.js';

@Controller('leaderboards')
@UseGuards(AuthGuard)
export class BoardsController {
  constructor(private readonly boards: Boards) {}

  @Get()
  list(): Promise<BoardList> {
    return this.boards.list(true);
  }

  @Get(':id')
  rows(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number, @Query('limit') limit?: string): Promise<BoardRows> {
    return this.boards.rows(user.id, id, Math.min(100, Math.max(1, Number(limit) || 50)));
  }
}

@Controller('admin/leaderboards')
@UseGuards(AdminGuard)
export class BoardsAdminController {
  constructor(private readonly boards: Boards) {}

  @Get()
  @JuryCanRead()
  list(): Promise<BoardList> {
    return this.boards.list(false);
  }

  @Put(':id')
  put(@Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(BoardInput)) body: BoardInput): Promise<BoardView> {
    return this.boards.put(id, body);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@Param('id', ParseIntPipe) id: number): Promise<void> {
    await this.boards.remove(id);
  }

  @Put(':id/scores')
  @HttpCode(204)
  async scores(@Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(PutBoardScoresBody)) body: PutBoardScoresBody): Promise<void> {
    await this.boards.putScores(id, body);
  }
}
