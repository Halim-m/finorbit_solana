import { Inject, Injectable } from '@nestjs/common';
import { buildPayoutTree, fundingBatch, payoutProofs } from '@finscope/chain';
import type { PayoutView, WinnersResponse } from '@finscope/contracts';

import { ENV, type Env } from '../../../shared/config/env.js';
import { DomainError } from '../../../shared/kernel/domain-error.js';
import { TRANSACTOR, type Transactor } from '../../../shared/kernel/transactor.js';
import { CampaignCatalog } from '../../campaigns/index.js';
import { isPayable, toTokens } from '../domain/money.js';
import {
  ACCOUNT_STATUS,
  DISTRIBUTION_CHAIN,
  DISTRIBUTION_REPOSITORY,
  ENTITLEMENT_REPOSITORY,
  SOCIAL_RECHECK,
  type AccountStatus,
  type DistributionChain,
  type DistributionRepository,
  type EntitlementRepository,
  type SocialRecheck,
} from '../ports/rewards-ports.js';
import { ClaimSync } from './claim-sync.js';

type Hex = `0x${string}`;

@Injectable()
export class PayoutAdmin {
  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(ENTITLEMENT_REPOSITORY) private readonly entitlements: EntitlementRepository,
    @Inject(DISTRIBUTION_REPOSITORY) private readonly distributions: DistributionRepository,
    @Inject(TRANSACTOR) private readonly transactor: Transactor,
    @Inject(ACCOUNT_STATUS) private readonly accounts: AccountStatus,
    @Inject(SOCIAL_RECHECK) private readonly social: SocialRecheck,
    @Inject(DISTRIBUTION_CHAIN) private readonly chain: DistributionChain,
    private readonly catalog: CampaignCatalog,
    private readonly claims: ClaimSync,
  ) {}

  async winners(campaignId: number): Promise<WinnersResponse> {
    let all = await this.entitlements.forCampaign(campaignId);
    if (await this.claims.sync(all)) all = await this.entitlements.forCampaign(campaignId);
    return {
      winners: all.map((e) => ({
        userId: e.userId, address: e.address, slotNo: e.slotNo, amount: toTokens(e.amountUnits), status: e.status,
        social: e.socialStatus, claimed: e.claimedAt !== null,
      })),
    };
  }

  /**
   * Builds the Merkle tree from the winners who are payable and stores each person's proof. Repeatable until the
   * Safe has funded it; after that the tree is on-chain and cannot change.
   *
   * Right before, each winner is checked again: a banned account is left out, and a winner whose reward steps no
   * longer pass (left the channel after verifying) is marked failed and left out. If Telegram or X cannot answer,
   * nothing is prepared: better wait than pay on a guess. Winners who chose the same payout address share one
   * leaf with their amounts added up, so the address claims once and the contract pays the sum.
   */
  async prepare(campaignId: number): Promise<PayoutView> {
    const winners = (await this.entitlements.forCampaign(campaignId)).filter(isPayable);
    for (const e of winners) {
      if (e.socialStatus !== 'verified') continue;
      const verdict = await this.social.recheck(campaignId, e.userId);
      if (verdict === 'unavailable') throw new DomainError('unavailable', 'social_check_unavailable');
      if (verdict === 'failed') await this.entitlements.setSocialStatus(campaignId, e.userId, 'failed');
    }
    return this.transactor.run(async () => {
      const campaign = await this.catalog.get(campaignId);
      if (!campaign) throw new DomainError('not_found', 'campaign_not_found');
      if (campaign.status !== 'closed') throw new DomainError('conflict', 'campaign_not_closed');
      const existing = await this.distributions.find(campaignId);
      if (existing?.status === 'funded') throw new DomainError('conflict', 'payout_funded');
      if (!campaign.claimDeadline) throw new DomainError('invalid', 'claim_deadline_missing');
      if (!campaign.tokenAddress) throw new DomainError('invalid', 'token_missing');

      const payable = [];
      for (const e of (await this.entitlements.forCampaign(campaignId)).filter(isPayable)) {
        if (await this.accounts.isActive(e.userId)) payable.push(e);
      }
      if (payable.length === 0) throw new DomainError('invalid', 'no_payable_winners');
      const byAddress = new Map<string, { amount: bigint; userIds: number[] }>();
      for (const e of payable) {
        const key = e.address.toLowerCase();
        const leaf = byAddress.get(key) ?? { amount: 0n, userIds: [] };
        leaf.amount += e.amountUnits;
        leaf.userIds.push(e.userId);
        byAddress.set(key, leaf);
      }
      const tree = buildPayoutTree(BigInt(campaignId), [...byAddress].map(([address, l]) => ({ address: address as Hex, amount: l.amount })));
      await this.entitlements.setProofs(
        campaignId,
        payoutProofs(tree).flatMap((p) => byAddress.get(p.account.toLowerCase())!.userIds.map((userId) => ({ userId, proof: p.proof }))),
      );
      await this.distributions.upsertPrepared({
        campaignId, chainId: this.env.REWARD_CHAIN_ID, contract: this.env.DISTRIBUTOR_ADDRESS?.toLowerCase() ?? null,
        token: campaign.tokenAddress, root: tree.root, totalUnits: payable.reduce((s, e) => s + e.amountUnits, 0n),
        deadline: campaign.claimDeadline,
      });
      return this.view(campaignId);
    });
  }

  /**
   * The Safe says it funded the distribution. Believed only after reading the chain: the transaction succeeded and
   * the contract holds exactly this tree (root, total, token, deadline). Otherwise the stored proofs would point at a
   * root nobody can claim against.
   */
  async markFunded(campaignId: number, txHash: string): Promise<PayoutView> {
    const d = await this.distributions.find(campaignId);
    if (!d) throw new DomainError('conflict', 'payout_not_prepared');
    if (d.status === 'funded') throw new DomainError('conflict', 'payout_funded');
    const contract = d.contract ?? this.env.DISTRIBUTOR_ADDRESS?.toLowerCase();
    if (!contract) throw new DomainError('unavailable', 'contract_not_configured');
    if (!this.chain.configured()) throw new DomainError('unavailable', 'reward_rpc_not_configured');
    if (!(await this.chain.succeeded(d.chainId, txHash))) throw new DomainError('conflict', 'funding_tx_not_confirmed');
    const onChain = await this.chain.read({ chainId: d.chainId, contract, id: BigInt(campaignId) });
    const same = onChain
      && onChain.root.toLowerCase() === d.root.toLowerCase()
      && onChain.total === d.totalUnits
      && onChain.token.toLowerCase() === d.token.toLowerCase()
      && onChain.deadline === Math.floor(d.deadline.getTime() / 1000);
    if (!same) throw new DomainError('conflict', 'funding_mismatch', { onChain: onChain ? { root: onChain.root, total: onChain.total.toString() } : null });
    await this.distributions.markFunded(campaignId, txHash);
    return this.view(campaignId);
  }

  async view(campaignId: number): Promise<PayoutView> {
    const [d, all] = await Promise.all([this.distributions.find(campaignId), this.entitlements.forCampaign(campaignId)]);
    const won = all.filter((e) => e.status === 'won');
    const payable = won.filter(isPayable);
    if (!d) {
      return { status: 'none', chainId: null, contract: null, token: null, root: null, totalUnits: null, total: null, winners: payable.length, excluded: won.length - payable.length, safeBatch: null };
    }
    const contract = d.contract ?? this.env.DISTRIBUTOR_ADDRESS?.toLowerCase() ?? null;
    return {
      status: d.status, chainId: d.chainId, contract, token: d.token, root: d.root,
      totalUnits: d.totalUnits.toString(), total: toTokens(d.totalUnits), winners: payable.length, excluded: won.length - payable.length,
      // the Safe owners import this file in the Safe app, review it and sign: approve the distributor, then create it
      safeBatch: contract && d.status === 'prepared' ? fundingBatch({
        chainId: d.chainId, distributor: contract as Hex, token: d.token as Hex, distributionId: BigInt(campaignId),
        root: d.root as Hex, total: d.totalUnits, deadline: Math.floor(d.deadline.getTime() / 1000), name: `Finorbit kampanya ${campaignId}`,
      }) : null,
    };
  }
}
