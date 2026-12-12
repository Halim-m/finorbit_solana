export { CampaignsModule } from './campaigns.module.js';
export { CampaignCatalog } from './application/campaign-catalog.js';
export { phaseOf, msUntil, holdingTier } from './domain/campaign.js';
export type { Campaign, Tier, Question, Localized, Phase, EligibilityRule, Audience } from './domain/campaign.js';
export { CAMPAIGN_AUDIENCE, type CampaignAudience } from './ports/audience.js';
