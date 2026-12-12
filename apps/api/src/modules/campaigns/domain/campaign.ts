export interface Localized {
  tr: string;
  en: string;
}

export type CampaignStatus = 'draft' | 'published' | 'closed';
/**
 * list: who may play was frozen at publish. holding: whoever holds enough of the token when they join. segment: each
 * tier has a segment rule; at publish the app accounts matching it (first matching tier) are frozen into the list.
 */
export type EligibilityRule = 'list' | 'holding' | 'segment';
/** eligible: listed only to accounts that may join it; all: listed to everyone (ineligible ones see why). */
export type Audience = 'all' | 'eligible';
export type Phase = 'upcoming' | 'open' | 'closed';

export interface Tier {
  id: number;
  position: number;
  name: string;
  rewardPerUser: string;
  maxWinners: number;
  /** Holding campaigns: the USD value of the token needed for this tier (decimal string). */
  minHoldingUsd: string | null;
  /** Segment campaigns: the segment rule tree this tier is for. */
  rule: Record<string, unknown> | null;
}

export interface Question {
  id: number;
  position: number;
  prompt: Localized;
  options: Localized[];
  correctIndex: number;
}

export interface ContentSection {
  title: Localized;
  body: Localized;
  imageUrl?: string;
  videoUrl?: string;
}

export interface Campaign {
  id: number;
  title: Localized;
  blurb: Localized | null;
  sponsor: string | null;
  isOnboarding: boolean;
  status: CampaignStatus;
  opensAt: Date | null;
  closesAt: Date | null;
  claimDeadline: Date | null;
  publishedAt: Date | null;
  penaltySeconds: number;
  coverUrl: string | null;
  videoUrl: string | null;
  tokenAddress: string | null;
  eligibility: EligibilityRule;
  audience: Audience;
  tiers: Tier[];
  questions: Question[];
  content: ContentSection[];
}

/** Where the campaign is on the clock. The intro campaign has no window: it is open once published. */
export function phaseOf(campaign: Campaign, now: Date): Phase {
  if (campaign.status === 'closed') return 'closed';
  if (campaign.status === 'draft') return 'upcoming';
  if (campaign.isOnboarding) return 'open';
  if (campaign.opensAt && now < campaign.opensAt) return 'upcoming';
  if (campaign.closesAt && now >= campaign.closesAt) return 'closed';
  return 'open';
}

export function msUntil(target: Date | null, now: Date): number | null {
  return target ? Math.max(0, target.getTime() - now.getTime()) : null;
}

/**
 * Everything that must hold before a campaign may go live. Returns stable codes, empty when it can publish.
 * `eligibleAccounts` is how many accounts the listed wallets resolve to right now: only those may ever play.
 */
export function publishProblems(campaign: Campaign, eligibleCount: number, now: Date, eligibleAccounts = eligibleCount): string[] {
  const problems: string[] = [];
  if (campaign.status !== 'draft') problems.push('not_a_draft');
  if (campaign.questions.length === 0) problems.push('no_questions');
  if (campaign.questions.some((q) => q.correctIndex >= q.options.length)) {
    problems.push('correct_index_out_of_range');
  }
  if (campaign.isOnboarding) {
    if (campaign.tiers.length > 0) problems.push('onboarding_has_tiers');
    return problems;
  }
  if (campaign.tiers.length === 0) problems.push('no_tiers');
  if (!campaign.opensAt || !campaign.closesAt) problems.push('schedule_missing');
  else if (campaign.closesAt <= campaign.opensAt) problems.push('closes_before_opens');
  else if (campaign.closesAt <= now) problems.push('closes_in_the_past');
  if (campaign.claimDeadline && campaign.closesAt && campaign.claimDeadline <= campaign.closesAt) {
    problems.push('claim_deadline_before_close');
  }
  if (!campaign.tokenAddress) problems.push('token_missing');
  if (campaign.eligibility === 'holding') {
    // nobody is listed: the holding decides at join, so every tier needs its minimum
    if (campaign.tiers.some((t) => t.minHoldingUsd === null)) problems.push('holding_minimum_missing');
    return problems;
  }
  if (campaign.eligibility === 'segment' && campaign.tiers.some((t) => t.rule === null)) problems.push('segment_rule_missing');
  // a segment campaign's list is the accounts its rules matched at publish
  if (eligibleCount === 0) problems.push(campaign.eligibility === 'segment' ? 'no_matching_accounts' : 'no_eligible_wallets');
  else if (eligibleAccounts === 0) problems.push('no_eligible_accounts');
  return problems;
}

const USD_DECIMALS = 6;

/** "12.5" → 12500000 (micro-dollars), exact. */
export function usdMicros(amount: string): bigint {
  const [whole = '0', fraction = ''] = amount.trim().split('.');
  if (!/^\d+$/.test(whole) || !/^\d*$/.test(fraction)) throw new Error(`not an amount: ${amount}`);
  return BigInt(whole) * 10n ** BigInt(USD_DECIMALS) + BigInt(fraction.padEnd(USD_DECIMALS, '0').slice(0, USD_DECIMALS) || '0');
}

/**
 * The tier a holding worth `valueUsd` qualifies for: the one with the highest minimum it meets (the lower position
 * on a tie); null when it meets none.
 */
export function holdingTier(tiers: Tier[], valueUsd: string): Tier | null {
  const value = usdMicros(valueUsd);
  let best: Tier | null = null;
  for (const tier of tiers) {
    if (tier.minHoldingUsd === null) continue;
    const min = usdMicros(tier.minHoldingUsd);
    if (value < min) continue;
    if (!best || min > usdMicros(best.minHoldingUsd!) || (min === usdMicros(best.minHoldingUsd!) && tier.position < best.position)) best = tier;
  }
  return best;
}
