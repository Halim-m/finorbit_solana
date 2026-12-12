// The shape the screens were designed around. viewmodel.ts fills it from the API.
export type Question = { q: string; options: string[]; correct: number };
export type Campaign = {
  id: string; name: string; ticker: string; cat: string;
  glyph: string; color: string; reward: number; segment: string;
  slotsTotal: number; slotsLeft: number;
  status: "active" | "upcoming" | "ended";
  eligible: boolean;
  endsInSec?: number; startsInSec?: number;
  result?: "won" | "missed";
  blurb: string; desc: string[]; questions: Question[];
};
