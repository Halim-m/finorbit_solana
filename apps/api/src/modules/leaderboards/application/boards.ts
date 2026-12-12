import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import type { BoardInput, BoardList, BoardRows, BoardView, PutBoardScoresBody } from '@finscope/contracts';
import { DomainError } from '../../../shared/kernel/domain-error.js';
import { EVENT_BUS, type EventBus } from '../../../shared/kernel/events.js';
import { GetLeaderboard } from '../../rewards/index.js';
import { BOARD_REPOSITORY, type BoardRepository } from '../ports/board-repository.js';

@Injectable()
export class Boards implements OnModuleInit {
  constructor(
    @Inject(BOARD_REPOSITORY) private readonly repo: BoardRepository,
    @Inject(EVENT_BUS) private readonly events: EventBus,
    private readonly earned: GetLeaderboard,
  ) {}

  onModuleInit(): void {
    this.events.on('account.deleted', ({ userId }) => this.repo.deleteScoresForUser(userId));
    // scores are rewritten nightly for the keeper
    this.events.on('account.merged', ({ fromUserId }) => this.repo.deleteScoresForUser(fromUserId));
  }

  async list(onlyEnabled: boolean): Promise<BoardList> {
    return { boards: await this.repo.list(onlyEnabled) };
  }

  /** The top rows and the caller's place. An 'earned' board reads the rewards; a metric board reads the scores the analysis wrote. */
  async rows(userId: number, id: number, limit: number): Promise<BoardRows> {
    const board = await this.repo.find(id);
    if (!board || !board.enabled) throw new DomainError('not_found', 'board_not_found');
    if (board.kind === 'earned') {
      const r = await this.earned.execute(userId, limit);
      return { board, top: r.top.map((t) => ({ rank: t.rank, label: t.label, score: t.earned })), me: r.me ? { rank: r.me.rank, score: r.me.earned } : null };
    }
    const [rows, mine] = await Promise.all([this.repo.top(id, limit), this.repo.scoreOf(id, userId)]);
    return {
      board,
      top: rows.map((r, i) => ({ rank: i + 1, label: r.label, score: r.score })),
      me: mine ? { rank: await this.repo.rankOf(id, mine), score: mine } : null,
    };
  }

  async put(id: number, input: BoardInput): Promise<BoardView> {
    if (input.kind === 'metric' && !input.metric?.trim()) throw new DomainError('invalid', 'metric_required');
    if (id === 0) return this.repo.create(input);
    const updated = await this.repo.update(id, input);
    if (!updated) throw new DomainError('not_found', 'board_not_found');
    return updated;
  }

  remove(id: number): Promise<void> {
    return this.repo.remove(id);
  }

  async putScores(id: number, body: PutBoardScoresBody): Promise<void> {
    const board = await this.repo.find(id);
    if (!board) throw new DomainError('not_found', 'board_not_found');
    if (board.kind !== 'metric') throw new DomainError('invalid', 'not_a_metric_board');
    await this.repo.replaceScores(id, body.scores);
  }
}
