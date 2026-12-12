import { Inject, Injectable } from '@nestjs/common';
import type { ActionGetResponse, ActionPostResponse } from '@finscope/contracts';
import { ENV, type Env } from '../../../shared/config/env.js';
import { DomainError } from '../../../shared/kernel/domain-error.js';
import { CampaignCatalog } from '../../campaigns/index.js';
import { DISTRIBUTION_REPOSITORY, type DistributionRepository } from '../ports/rewards-ports.js';
import { Claims } from './claims.js';

/**
 * The claim as a Solana Action, so a winner can claim from a Blink (an X post, dial.to) with no Finorbit session:
 * the wallet that opens it gets the claim transaction only if a reward is frozen to that very wallet, it must sign as
 * fee payer, and the funds can only go to its own token account. Same transaction and double-pay rules as the app.
 */
@Injectable()
export class ClaimAction {
  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(DISTRIBUTION_REPOSITORY) private readonly distributions: DistributionRepository,
    private readonly catalog: CampaignCatalog,
    private readonly claims: Claims,
  ) {}

  /** Where the Action lives; `solana-action:` + this is the Blink URL. */
  url(campaignId: number): string {
    return `${this.env.PUBLIC_API_URL.replace(/\/$/, '')}/actions/claim/${campaignId}`;
  }

  async metadata(campaignId: number): Promise<ActionGetResponse> {
    const campaign = await this.catalog.get(campaignId);
    if (!campaign || campaign.status === 'draft') throw new DomainError('not_found', 'campaign_not_found');
    const d = await this.distributions.find(campaignId);
    const open = d?.status === 'funded' && d.deadline > new Date();
    const icon = campaign.coverUrl && /^https:\/\//.test(campaign.coverUrl) ? campaign.coverUrl : `${this.env.APP_URL.replace(/\/$/, '')}/apple-icon.png`;
    return {
      type: 'action',
      icon,
      title: `Finorbit · ${campaign.title.tr || campaign.title.en}`,
      description: 'Bu kampanyada kazandıysan ödülünü (USDC) kendi cüzdanınla al; ağ ücretini cüzdanın öder. '
        + 'Won this campaign? Claim your USDC reward with your own wallet; your wallet pays the network fee.',
      label: 'Ödülü al · Claim',
      ...(open
        ? { links: { actions: [{ type: 'transaction' as const, label: 'Ödülü al · Claim', href: `/actions/claim/${campaignId}` }] } }
        : { disabled: true, error: { message: d?.status === 'funded' ? 'Ödül alma süresi doldu · The claim period has ended' : 'Ödemeler henüz açılmadı · Claims are not open yet' } }),
    };
  }

  async transaction(campaignId: number, account: string): Promise<ActionPostResponse> {
    const tx = await this.claims.requestForWallet(campaignId, account);
    if (tx.status === 'claimed' || !tx.transaction) throw new DomainError('conflict', 'already_claimed');
    return { type: 'transaction', transaction: tx.transaction, message: `Finorbit ödülün: ${tx.amount} USDC · Your Finorbit reward: ${tx.amount} USDC` };
  }
}
