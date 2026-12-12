import { z } from 'zod';

export const LocalizedText = z.object({ tr: z.string().min(1).max(2000), en: z.string().min(1).max(2000) });
export type LocalizedText = z.infer<typeof LocalizedText>;

const Address = z.string().regex(/^0x[0-9a-fA-F]{40}$/);
const Money = z.string().regex(/^\d{1,18}(\.\d{1,6})?$/);

// ---------------------------------------------------------------- admin (correct answers live only here)

export const TierInput = z.object({
  name: z.string().min(1).max(80),
  rewardPerUser: Money,
  maxWinners: z.number().int().positive().max(100_000),
});

export const QuestionInput = z.object({
  prompt: LocalizedText,
  options: z.array(LocalizedText).min(2).max(6),
  correctIndex: z.number().int().min(0),
});

/** One block of the intro a participant reads or watches before the quiz: text in both languages, optionally a picture or a video. */
export const ContentSection = z.object({
  title: LocalizedText,
  body: LocalizedText,
  imageUrl: z.url().optional(),
  videoUrl: z.url().optional(),
});
export type ContentSection = z.infer<typeof ContentSection>;

export const CampaignInput = z.object({
  title: LocalizedText,
  blurb: LocalizedText.optional(),
  sponsor: z.string().max(120).optional(),
  isOnboarding: z.boolean().default(false),
  opensAt: z.iso.datetime().optional(),
  closesAt: z.iso.datetime().optional(),
  claimDeadline: z.iso.datetime().optional(),
  // at least 5 s: with no penalty a script tries every option at once and guessing costs nothing
  penaltySeconds: z.number().int().min(5).max(600).default(30),
  coverUrl: z.url().optional(),
  videoUrl: z.url().optional(),
  tokenAddress: Address.optional(),
  tiers: z.array(TierInput).max(20).default([]),
  content: z.array(ContentSection).max(20).default([]),
  questions: z.array(QuestionInput).max(50).default([]),
});
export type CampaignInput = z.infer<typeof CampaignInput>;

/**
 * Who may play. The analysis panel sends accounts (`userId`, cut from the accounts' data at publish time);
 * a hand-pasted list may name wallets (`address`), each standing for the account that owns it at publish.
 */
export const EligibilityEntry = z.union([
  z.object({ userId: z.number().int().positive(), tierPosition: z.number().int().min(0) }),
  z.object({ address: Address, tierPosition: z.number().int().min(0) }),
]);
export type EligibilityEntry = z.infer<typeof EligibilityEntry>;

export const EligibilityInput = z.object({
  entries: z.array(EligibilityEntry).max(200_000),
});
export type EligibilityInput = z.infer<typeof EligibilityInput>;

export const AdminCampaign = CampaignInput.extend({
  id: z.number().int(),
  status: z.enum(['draft', 'published', 'closed']),
  publishedAt: z.string().nullable(),
  /** Entries on the list: accounts plus wallets. */
  eligibleCount: z.number().int(),
  /** Accounts the listed wallets were frozen into at publish; null while a draft. Only these may ever play. */
  eligibleAccounts: z.number().int().nullable(),
});
export type AdminCampaign = z.infer<typeof AdminCampaign>;

export const AdminCampaignList = z.object({
  campaigns: z.array(
    z.object({
      id: z.number().int(),
      title: LocalizedText,
      status: z.enum(['draft', 'published', 'closed']),
      isOnboarding: z.boolean(),
      opensAt: z.string().nullable(),
    }),
  ),
});

// ---------------------------------------------------------------- participant

export const CampaignSummary = z.object({
  id: z.number().int(),
  title: LocalizedText,
  blurb: LocalizedText.nullable(),
  coverUrl: z.string().nullable(),
  videoUrl: z.string().nullable(),
  isOnboarding: z.boolean(),
  phase: z.enum(['upcoming', 'open', 'closed']),
  // durations, never absolute times: the app counts down on its own monotonic clock
  opensInMs: z.number().int().nullable(),
  closesInMs: z.number().int().nullable(),
  eligibility: z.object({
    eligible: z.boolean(),
    tier: z.object({ name: z.string(), rewardPerUser: z.string(), maxWinners: z.number().int() }).nullable(),
  }),
  // the intro, only on the single-campaign view
  content: z.array(ContentSection).optional(),
  joined: z.boolean(),
  outcome: z.enum(['won', 'full', 'done', 'disqualified']).nullable(),
});
export type CampaignSummary = z.infer<typeof CampaignSummary>;
export const CampaignListResponse = z.object({
  onboardingRequired: z.boolean(),
  campaigns: z.array(CampaignSummary),
});

export const QuestionView = z.object({
  id: z.number().int(),
  index: z.number().int(),
  total: z.number().int(),
  prompt: LocalizedText,
  // shuffled per participant; position i is what the app sends back as `option: i`
  options: z.array(LocalizedText),
  lockedForMs: z.number().int(),
});
export type QuestionView = z.infer<typeof QuestionView>;

export const AnswerBody = z.object({
  questionId: z.number().int(),
  option: z.number().int().min(0).max(5),
  idemKey: z.string().min(8).max(64),
});
export const AnswerResult = z.object({
  correct: z.boolean(),
  retryAfterMs: z.number().int(),
  finished: z.boolean(),
  outcome: z.enum(['won', 'full', 'done']).nullable(),
  slotNo: z.number().int().nullable(),
});
export type AnswerResult = z.infer<typeof AnswerResult>;

export const LiveView = z.object({
  phase: z.enum(['upcoming', 'open', 'closed']),
  opensInMs: z.number().int().nullable(),
  closesInMs: z.number().int().nullable(),
  tiers: z.array(z.object({ name: z.string(), maxWinners: z.number().int(), filled: z.number().int() })),
});
export type LiveView = z.infer<typeof LiveView>;

export const ResultView = z.object({
  outcome: z.enum(['won', 'full', 'done', 'disqualified']).nullable(),
  slotNo: z.number().int().nullable(),
  completed: z.boolean(),
});

export type ResultView = z.infer<typeof ResultView>;
export type CampaignListResponse = z.infer<typeof CampaignListResponse>;
