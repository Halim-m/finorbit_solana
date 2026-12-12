export interface Localized {
  tr: string;
  en: string;
}

export type CampaignStatus = 'draft' | 'published' | 'closed';
export type Phase = 'upcoming' | 'open' | 'closed';

export interface Tier {
  id: number;
  position: number;
  name: string;
  rewardPerUser: string;
  maxWinners: number;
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
  if (eligibleCount === 0) problems.push('no_eligible_wallets');
  else if (eligibleAccounts === 0) problems.push('no_eligible_accounts');
  return problems;
}
