import { z } from 'zod';
import { LocalizedText } from './campaigns.js';

export const BoardKind = z.enum(['earned', 'metric']);

/** A leaderboard the team defines: ranked by what people won, or by one number the analysis computes (swaps, volume ...). */
export const BoardInput = z.object({
  key: z.string().regex(/^[a-z0-9_-]{2,40}$/),
  title: LocalizedText,
  kind: BoardKind,
  // "metric|param|chain", the segment catalog's value key; only for kind 'metric'
  metric: z.string().max(120).nullable().optional(),
  unit: LocalizedText.nullable().optional(),
  enabled: z.boolean().default(true),
  position: z.number().int().min(0).max(99).default(0),
});
export type BoardInput = z.infer<typeof BoardInput>;

export const BoardView = z.object({
  id: z.number().int(),
  key: z.string(),
  title: LocalizedText,
  kind: BoardKind,
  metric: z.string().nullable(),
  unit: LocalizedText.nullable(),
  enabled: z.boolean(),
  position: z.number().int(),
});
export type BoardView = z.infer<typeof BoardView>;
export const BoardList = z.object({ boards: z.array(BoardView) });
export type BoardList = z.infer<typeof BoardList>;

export const BoardRows = z.object({
  board: BoardView,
  top: z.array(z.object({ rank: z.number().int(), label: z.string(), score: z.string() })),
  me: z.object({ rank: z.number().int(), score: z.string() }).nullable(),
});
export type BoardRows = z.infer<typeof BoardRows>;

export const PutBoardScoresBody = z.object({
  scores: z.array(z.object({ userId: z.number().int(), score: z.number().finite().nonnegative() })).max(1000),
});
export type PutBoardScoresBody = z.infer<typeof PutBoardScoresBody>;
