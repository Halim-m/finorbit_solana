import { AudiencePreviewBody, CampaignInput } from '@finscope/contracts';
import { describe, expect, it } from 'vitest';
import { audienceBody, campaignFromSegment, forSave, withEligibility } from './campaign';

const rule = { op: 'and' as const, negate: false, rules: [{ metric: 'portfolio_usd', cmp: '>=', value: 1000, window: null }] };

describe('campaign from a segment', () => {
  it('is a valid draft with the rule on tier 1, shown only to eligible accounts', () => {
    const draft = campaignFromSegment({ name: 'Meme buyers', rule });
    expect(CampaignInput.parse(draft)).toBeTruthy();
    expect(draft.eligibility).toBe('segment');
    expect(draft.audience).toBe('eligible');
    expect(draft.tiers[0]?.rule).toEqual({ op: 'and', rules: [{ metric: 'portfolio_usd', cmp: '>=', value: 1000 }] });
  });
});

describe('tiers by eligibility', () => {
  const base = CampaignInput.parse({ title: { tr: 'a', en: 'a' }, tiers: [{ name: 'T', rewardPerUser: '5', maxWinners: 3, minHoldingUsd: '10' }] });

  it('gives segment tiers an empty rule', () => {
    expect(withEligibility(base, 'segment').tiers[0]?.rule).toEqual({ op: 'and', rules: [] });
    expect(withEligibility(base, 'holding').tiers[0]?.rule).toBeUndefined();
  });

  it('saves only the field of the eligibility', () => {
    const seg = forSave(withEligibility(base, 'segment'));
    expect(seg.tiers[0]).toEqual({ name: 'T', rewardPerUser: '5', maxWinners: 3, rule: { op: 'and', rules: [] } });
    const holding = forSave({ ...base, eligibility: 'holding', tiers: [{ ...base.tiers[0]!, rule }] });
    expect(holding.tiers[0]).toEqual({ name: 'T', rewardPerUser: '5', maxWinners: 3, minHoldingUsd: '10' });
    expect(CampaignInput.parse(seg)).toBeTruthy();
  });
});

describe('audience preview body', () => {
  it('waits for finished rules', () => {
    expect(audienceBody([])).toBeNull();
    expect(audienceBody([{ name: 'T', rewardPerUser: '5', maxWinners: 3, rule: { op: 'and', rules: [{ metric: 'x', cmp: '>=', value: '' }] } }])).toBeNull();
  });

  it('sends valid numbers even while the form is half typed', () => {
    const body = audienceBody([{ name: '', rewardPerUser: '5.', maxWinners: 0, rule }]);
    expect(body).toEqual({ tiers: [{ name: 'Tier', rewardPerUser: '0', maxWinners: 1, rule: { op: 'and', rules: [{ metric: 'portfolio_usd', cmp: '>=', value: 1000 }] } }] });
    expect(AudiencePreviewBody.parse(body)).toBeTruthy();
  });
});
