import { describe, expect, it } from 'vitest';
import { phaseOf, publishProblems, type Campaign } from './campaign.js';

const text = { tr: 'a', en: 'a' };
const base: Campaign = {
  id: 1, title: text, blurb: null, sponsor: null, isOnboarding: false, status: 'draft',
  opensAt: new Date('2026-12-01T10:00:00Z'), closesAt: new Date('2026-12-01T11:00:00Z'),
  claimDeadline: new Date('2026-12-31T00:00:00Z'), publishedAt: null, penaltySeconds: 30,
  coverUrl: null, videoUrl: null, tokenAddress: '0x55d398326f99059ff775485246999027b3197955',
  tiers: [{ id: 1, position: 0, name: 'Gold', rewardPerUser: '10', maxWinners: 5 }],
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
