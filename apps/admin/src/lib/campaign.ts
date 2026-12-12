import type { AudiencePreviewBody, CampaignInput, Segment } from '@finscope/contracts';
import type { z } from 'zod';
import { cleanRule, emptyRule, ruleComplete } from './rule';

/** A draft campaign whose first tier is a segment's rule; rewards, winners and questions are filled in the editor. */
export function campaignFromSegment(s: Pick<Segment, 'name' | 'rule'>): CampaignInput {
  const name = s.name.trim() || 'Segment';
  return {
    title: { tr: name, en: name },
    isOnboarding: false,
    penaltySeconds: 30,
    eligibility: 'segment',
    audience: 'eligible',
    tiers: [{ name: name.slice(0, 80), rewardPerUser: '10', maxWinners: 50, rule: cleanRule(s.rule) }],
    content: [],
    questions: [],
  };
}

/** Another eligibility picked: segment tiers get a rule to fill (everyone, until conditions are added). */
export function withEligibility(form: CampaignInput, eligibility: CampaignInput['eligibility']): CampaignInput {
  if (eligibility !== 'segment') return { ...form, eligibility };
  return { ...form, eligibility, tiers: form.tiers.map((t) => ({ ...t, rule: t.rule ?? emptyRule() })) };
}

/** What is saved: a tier keeps the field of its eligibility only (a rule for segment, a minimum for holding). */
export function forSave(form: CampaignInput): CampaignInput {
  return {
    ...form,
    tiers: form.tiers.map(({ rule, minHoldingUsd, ...t }) => ({
      ...t,
      ...(form.eligibility === 'segment' ? { rule: cleanRule(rule ?? emptyRule()) } : {}),
      ...(form.eligibility === 'holding' && minHoldingUsd ? { minHoldingUsd } : {}),
    })),
  };
}

/** The audience preview's body, or null while a tier's rule is unfinished (nothing worth asking yet). */
export function audienceBody(tiers: CampaignInput['tiers']): z.input<typeof AudiencePreviewBody> | null {
  if (!tiers.length || tiers.length > 10) return null;
  if (!tiers.every((t) => ruleComplete(t.rule ?? emptyRule()))) return null;
  return {
    tiers: tiers.map((t) => ({
      name: t.name || 'Tier',
      rewardPerUser: /^\d{1,18}(\.\d{1,6})?$/.test(t.rewardPerUser) ? t.rewardPerUser : '0',
      maxWinners: Number.isInteger(t.maxWinners) && t.maxWinners > 0 ? t.maxWinners : 1,
      rule: cleanRule(t.rule ?? emptyRule()),
    })),
  };
}
