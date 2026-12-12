/**
 * Who the tier rules of a segment campaign reach. The analytics module's segment engine answers it: it provides this
 * token from a global module, so the campaigns module never imports the analytics (which imports campaigns for the
 * profile suggestions). Rules are the segment rule tree of the contracts (`SegmentRule`).
 */
export interface CampaignAudience {
  /** The rule as the engine stores it, checked against the catalog; throws DomainError('invalid', 'rule_invalid'). */
  checkRule(rule: unknown): Record<string, unknown>;
  /** Brings the app accounts' metrics up to date when they are stale (best effort, never inside a transaction). */
  refresh(): Promise<void>;
  /** Every app account in the first tier whose rule it matches; `tierPosition` indexes `rules`. */
  assign(rules: readonly Record<string, unknown>[]): Promise<{ userId: number; tierPosition: number }[]>;
}

export const CAMPAIGN_AUDIENCE = Symbol('CampaignAudience');
