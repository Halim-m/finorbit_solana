import { describe, expect, it } from 'vitest';
import { holdingTier, phaseOf, publishProblems, type Campaign, type Tier } from './campaign.js';

const BONK_MINT = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';

const text = { tr: 'a', en: 'a' };
const base: Campaign = {
  id: 1, title: text, blurb: null, sponsor: null, isOnboarding: false, status: 'draft',
  opensAt: new Date('2026-12-01T10:00:00Z'), closesAt: new Date('2026-12-01T11:00:00Z'),
  claimDeadline: new Date('2026-12-31T00:00:00Z'), publishedAt: null, penaltySeconds: 30,
  coverUrl: null, videoUrl: null, tokenAddress: BONK_MINT, eligibility: 'list', audience: 'all',
  tiers: [{ id: 1, position: 0, name: 'Gold', rewardPerUser: '10', maxWinners: 5, minHoldingUsd: null, rule: null }],
  questions: [{ id: 1, position: 0, prompt: text, options: [text, text], correctIndex: 1 }],
  content: [],
};
const now = new Date('2026-11-01T00:00:00Z');

describe('publishProblems', () => {
  it('lets a complete campaign publish', () => {
    expect(publishProblems(base, 12, now)).toEqual([]);
    expect(publishProblems(base, 12, now, 3)).toEqual([]);
  });

  it('refuses a list whose wallets nobody has linked yet: only accounts known at publish may ever play', () => {
    expect(publishProblems(base, 12, now, 0)).toEqual(['no_eligible_accounts']);
  });

  it('names everything that is missing', () => {
    const broken: Campaign = {
      ...base, tiers: [], tokenAddress: null, opensAt: null,
      questions: [{ ...base.questions[0]!, correctIndex: 2 }],
    };
    expect(publishProblems(broken, 0, now).sort()).toEqual(
      ['correct_index_out_of_range', 'no_eligible_wallets', 'no_tiers', 'schedule_missing', 'token_missing'].sort(),
    );
  });

  it('refuses a window that is already over or backwards', () => {
    expect(publishProblems({ ...base, closesAt: new Date('2026-10-01T00:00:00Z'), opensAt: new Date('2026-09-01T00:00:00Z') }, 1, now)).toContain('closes_in_the_past');
    expect(publishProblems({ ...base, closesAt: base.opensAt }, 1, now)).toContain('closes_before_opens');
  });

  it('keeps the intro campaign free of tiers, windows and wallets', () => {
    const intro: Campaign = { ...base, isOnboarding: true, tiers: [], opensAt: null, closesAt: null, tokenAddress: null };
    expect(publishProblems(intro, 0, now)).toEqual([]);
    expect(publishProblems({ ...intro, tiers: base.tiers }, 0, now)).toContain('onboarding_has_tiers');
  });
});

describe('phaseOf', () => {
  const live = { ...base, status: 'published' as const };
  it('follows the clock', () => {
    expect(phaseOf(live, new Date('2026-12-01T09:59:59Z'))).toBe('upcoming');
    expect(phaseOf(live, new Date('2026-12-01T10:00:00Z'))).toBe('open');
    expect(phaseOf(live, new Date('2026-12-01T11:00:00Z'))).toBe('closed');
  });
  it('treats a closed campaign as closed and the intro as always open', () => {
    expect(phaseOf({ ...live, status: 'closed' }, new Date('2026-12-01T10:30:00Z'))).toBe('closed');
    expect(phaseOf({ ...live, isOnboarding: true }, new Date('2030-01-01T00:00:00Z'))).toBe('open');
  });
});

describe('holding campaigns', () => {
  const tiers: Tier[] = [
    { id: 1, position: 0, name: 'Whale', rewardPerUser: '20', maxWinners: 5, minHoldingUsd: '1000', rule: null },
    { id: 2, position: 1, name: 'Holder', rewardPerUser: '5', maxWinners: 50, minHoldingUsd: '10', rule: null },
  ];
  const holding: Campaign = { ...base, eligibility: 'holding', tiers };

  it('publishes without a list, but only when every tier has its minimum', () => {
    expect(publishProblems(holding, 0, now, 0)).toEqual([]);
    expect(publishProblems({ ...holding, tiers: [{ ...tiers[0]!, minHoldingUsd: null }] }, 0, now, 0)).toEqual(['holding_minimum_missing']);
  });

  it('gives the tier with the highest minimum the holding meets, exactly at the boundary too', () => {
    expect(holdingTier(tiers, '9.999999')).toBeNull();
    expect(holdingTier(tiers, '10')?.name).toBe('Holder');
    expect(holdingTier(tiers, '999.99')?.name).toBe('Holder');
    expect(holdingTier(tiers, '1000.000001')?.name).toBe('Whale');
    // order in the list does not matter
    expect(holdingTier([...tiers].reverse(), '5000')?.name).toBe('Whale');
  });
});

describe('segment campaigns', () => {
  const rule = { op: 'and', negate: false, rules: [{ metric: 'tx_count', cmp: '>=', value: 1, param: null }] };
  const segment: Campaign = { ...base, eligibility: 'segment', tiers: [{ ...base.tiers[0]!, rule }] };

  it('publishes the accounts its rules matched, and needs a rule on every tier', () => {
    expect(publishProblems(segment, 3, now)).toEqual([]);
    expect(publishProblems(segment, 0, now, 0)).toEqual(['no_matching_accounts']);
    expect(publishProblems({ ...segment, tiers: [{ ...segment.tiers[0]!, rule: null }] }, 3, now)).toEqual(['segment_rule_missing']);
  });
});
