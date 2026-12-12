import type { BoardInput, BoardView } from '@finscope/contracts';

export interface BoardScoreRow { userId: number; label: string; score: string }

export interface BoardRepository {
  list(onlyEnabled: boolean): Promise<BoardView[]>;
  find(id: number): Promise<BoardView | null>;
  create(input: BoardInput): Promise<BoardView>;
  update(id: number, input: BoardInput): Promise<BoardView | null>;
  remove(id: number): Promise<void>;
  replaceScores(id: number, scores: { userId: number; score: number }[]): Promise<void>;
  top(id: number, limit: number): Promise<BoardScoreRow[]>;
  scoreOf(id: number, userId: number): Promise<string | null>;
  rankOf(id: number, score: string): Promise<number>;
  deleteScoresForUser(userId: number): Promise<void>;
}

export const BOARD_REPOSITORY = Symbol('BoardRepository');
