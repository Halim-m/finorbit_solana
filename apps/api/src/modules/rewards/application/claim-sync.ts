import { Inject, Injectable, Logger } from '@nestjs/common';
import { ENV, type Env } from '../../../shared/config/env.js';
import { CLOCK, type Clock } from '../../../shared/kernel/clock.js';
import type { Entitlement } from '../domain/money.js';
import {
  DISTRIBUTION_CHAIN,
  DISTRIBUTION_REPOSITORY,
  ENTITLEMENT_REPOSITORY,
  type DistributionChain,
  type DistributionRepository,
  type EntitlementRepository,
} from '../ports/rewards-ports.js';

/**
 * Winners claim straight from the contract with their own wallet, so the server learns of a claim from the chain:
 * before showing rewards, the funded and still unclaimed ones are asked about (`hasClaimed`) and marked. A claim made
 * outside the app counts the same. If the chain cannot answer, nothing changes and the page still loads.
 */
@Injectable()
export class ClaimSync {
  private readonly log = new Logger('ClaimSync');

  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(ENTITLEMENT_REPOSITORY) private readonly entitlements: EntitlementRepository,
    @Inject(DISTRIBUTION_REPOSITORY) private readonly distributions: DistributionRepository,
    @Inject(DISTRIBUTION_CHAIN) private readonly chain: DistributionChain,
  ) {}

  /** Checks these entitlements (any campaigns); returns true when any became claimed. */
  async sync(entries: readonly Entitlement[]): Promise<boolean> {
    if (!this.chain.configured()) return false;
    const open = entries.filter((e) => e.status === 'won' && e.claimedAt === null && e.proof);
    let changed = false;
    for (const campaignId of new Set(open.map((e) => e.campaignId))) {
      const d = await this.distributions.find(campaignId);
      const contract = d?.contract ?? this.env.DISTRIBUTOR_ADDRESS;
      if (!d || d.status !== 'funded' || !contract) continue;
      // winners sharing a payout address share one leaf: one question per address
      for (const address of new Set(open.filter((e) => e.campaignId === campaignId).map((e) => e.address))) {
        try {
          const r = await this.chain.claimed({ chainId: d.chainId, contract, id: BigInt(campaignId), account: address, sinceTx: d.fundedTx });
          if (r.claimed && (await this.entitlements.markClaimed(campaignId, address, r.txHash, this.clock.now()))) changed = true;
        } catch (error) {
          this.log.warn(`claim check failed for campaign ${campaignId}: ${error instanceof Error ? error.message : String(error)}`);
          break; // the node is down or on the wrong chain: try again on the next view
        }
      }
    }
    return changed;
  }
}
