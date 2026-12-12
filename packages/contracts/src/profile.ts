import { z } from 'zod';

/** Ranges and ratios only: the product never shows (or stores for display) exact amounts. */
const Band = z.string().max(40);

export const ProfileSummary = z.object({
  computedAt: z.string(),
  size: z.enum(['shrimp', 'fish', 'dolphin', 'whale']).nullable(),
  portfolio: Band.nullable(),
  tags: z.array(z.string().max(40)).max(8),
  activity: z.object({ transactions: Band.nullable(), age: Band.nullable(), months: Band.nullable() }),
  categories: z.array(z.object({ key: z.string().max(40), share: Band })).max(8),
  chains: z.array(z.string().max(30)).max(12),
  // what stands between this person and a campaign that is closed to them
  suggestions: z.array(z.object({ campaignId: z.number().int(), metric: z.string().max(80), have: Band, need: z.string().max(40) })).max(10),
  // the last twelve months, oldest first: how busy each month was (a range) and what it traded, as coarse shares
  // (5-point steps of the month's traded value); never an amount
  timeline: z
    .array(
      z.object({
        month: z.string().regex(/^\d{4}-\d{2}$/),
        activity: Band.nullable(),
        categories: z.array(z.object({ key: z.string().max(40), share: z.number().min(0).max(1) })).max(5),
      }),
    )
    .max(12)
    .optional(),
});
export type ProfileSummary = z.infer<typeof ProfileSummary>;

export const ProfileSummaryResponse = z.object({ summary: ProfileSummary.nullable() });
export type ProfileSummaryResponse = z.infer<typeof ProfileSummaryResponse>;

export const PutProfileSummariesBody = z.object({
  items: z.array(z.object({ userId: z.number().int(), summary: ProfileSummary })).max(500),
});
export type PutProfileSummariesBody = z.infer<typeof PutProfileSummariesBody>;

export const WalletOwnersResponse = z.object({
  owners: z.array(z.object({
    userId: z.number().int(),
    addresses: z.array(z.string()),
    /** the account's email (sign-in or the old-system one it took over); the analysis merges by it */
    email: z.string().nullable().optional(),
    /** what the person is called in the app (their nickname) */
    nickname: z.string().nullable().optional(),
  })),
});
export type WalletOwnersResponse = z.infer<typeof WalletOwnersResponse>;
