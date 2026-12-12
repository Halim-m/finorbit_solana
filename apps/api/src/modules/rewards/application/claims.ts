import { Inject, Injectable, Logger } from '@nestjs/common';
import { isWalletAddress } from '@finscope/chain';
import { claimMemo, signaturesOf, transactionId } from '@finscope/chain/solana';
import type { ClaimConfirmBody, ClaimStatus, ClaimTransaction } from '@finscope/contracts';
import { CLOCK, type Clock } from '../../../shared/kernel/clock.js';
import { DomainError } from '../../../shared/kernel/domain-error.js';
import { TRANSACTOR, type Transactor } from '../../../shared/kernel/transactor.js';
import { type Entitlement, issuedClaimExpired, toTokens } from '../domain/money.js';
import {
  ACCOUNT_STATUS,
  DISTRIBUTION_REPOSITORY,
  ENTITLEMENT_REPOSITORY,
  REWARD_CHAIN,
  type AccountStatus,
  type DistributionRepository,
  type EntitlementRepository,
  type RewardChain,
} from '../ports/rewards-ports.js';

/** The chain did not answer: a DomainError for the client, the cause for the log. */
const chainDown = (log: Logger, error: unknown): never => {
  if (error instanceof DomainError) throw error;
  log.warn(`reward chain: ${error instanceof Error ? error.message : String(error)}`);
  throw new DomainError('unavailable', 'chain_unavailable');
};

/**
 * Claims on Solana. The winner claims with their own wallet and pays the network fee: the server hands out a
 * transaction the treasury has signed (transfer to the winner's token account, memo naming the entitlement) whose fee
 * payer is the winner's frozen payout wallet, so nothing moves until that wallet signs.
 *
 * At most one such transaction is outstanding per entitlement. It is kept with the block height after which it can
 * never land; while the chain is below that height the same transaction is handed out again. A new one is issued only
 * once the old one has expired (finalized height above it) and did not land, or is known to have failed. All of it
 * runs under the entitlement's row lock, so two requests cannot both decide to issue.
 */
@Injectable()
export class Claims {
  private readonly log = new Logger('Claims');

  constructor(
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(TRANSACTOR) private readonly transactor: Transactor,
    @Inject(ENTITLEMENT_REPOSITORY) private readonly entitlements: EntitlementRepository,
    @Inject(DISTRIBUTION_REPOSITORY) private readonly distributions: DistributionRepository,
    @Inject(ACCOUNT_STATUS) private readonly accounts: AccountStatus,
    @Inject(REWARD_CHAIN) private readonly chain: RewardChain,
  ) {}

  /** The signed-in winner asks for their claim transaction. */
  request(userId: number, campaignId: number): Promise<ClaimTransaction> {
    return this.transactor.run(async () => this.issue(await this.entitlements.lockForClaim(campaignId, userId), campaignId));
  }

  /**
   * A Solana Action: `account` is whoever opened the Blink. Only an entitlement frozen to that very wallet answers,
   * and only that wallet can sign the transaction as fee payer; the funds go to its own token account.
   */
  async requestForWallet(campaignId: number, account: string): Promise<ClaimTransaction & { userId: number }> {
    if (!isWalletAddress(account)) throw new DomainError('invalid', 'invalid_account');
    const mine = (await this.entitlements.forAddress(campaignId, account)).filter((e) => e.inPayout);
    // several accounts may share a payout wallet: the first still unclaimed one, else the first one
    const pick = mine.find((e) => !e.claimedAt) ?? mine[0];
    if (!pick) throw new DomainError('not_found', 'no_reward');
    const tx = await this.transactor.run(async () => this.issue(await this.entitlements.lockForClaim(campaignId, pick.userId), campaignId));
    return { ...tx, userId: pick.userId };
  }

  private async issue(e: Entitlement | null, campaignId: number): Promise<ClaimTransaction> {
    if (!e || e.status !== 'won') throw new DomainError('not_found', 'no_reward');
    const d = await this.distributions.find(campaignId);
    if (!d || d.status !== 'funded' || !e.inPayout) throw new DomainError('conflict', 'not_claimable_yet');
    if (e.claimedAt) return this.claimedView(e, d.mint);
    if (!(await this.accounts.isActive(e.userId))) throw new DomainError('forbidden', 'account_inactive');
    if (d.deadline <= this.clock.now()) throw new DomainError('conflict', 'claim_deadline_passed');
    if (!isWalletAddress(e.address)) throw new DomainError('invalid', 'payout_wallet_not_solana');
    if (!this.chain.configured()) throw new DomainError('unavailable', 'claims_unavailable');
    // the treasury pays what it was funded with: never another mint than the one the distribution was prepared for
    if (this.chain.info().mint !== d.mint) throw new DomainError('unavailable', 'reward_mint_changed');
    const memo = claimMemo(campaignId, e.id);
    try {
      if (e.issued) {
        // height first: once it is past the issued one's limit, every block it could be in is final, so a
        // "not found" read after it cannot turn into "landed" later
        const height = await this.chain.finalizedHeight();
        const outcome = await this.chain.claimOutcome({ winner: e.address, memo, treasurySignature: e.issued.signature, reported: e.issued.reported, since: e.issued.issuedAt });
        if (outcome.state === 'landed') {
          await this.entitlements.markClaimed(e.id, outcome.signature, this.clock.now());
          return this.claimedView({ ...e, claimTx: outcome.signature }, d.mint);
        }
        if (outcome.state !== 'failed' && !issuedClaimExpired(e.issued, height)) {
          return this.view(e, d.mint, { status: 'issued', transaction: e.issued.transaction, lastValidBlockHeight: e.issued.validHeight });
        }
      }
      const fresh = await this.chain.issueClaim({ winner: e.address, amount: e.amountUnits, memo });
      await this.entitlements.setIssued(e.id, {
        signature: fresh.treasurySignature, transaction: fresh.transaction, validHeight: fresh.lastValidBlockHeight, issuedAt: this.clock.now(),
      });
      return this.view(e, d.mint, { status: 'issued', transaction: fresh.transaction, lastValidBlockHeight: fresh.lastValidBlockHeight });
    } catch (error) {
      return chainDown(this.log, error);
    }
  }

  /**
   * After the wallet signed: either the app sends the signed transaction here (the server broadcasts it) or the
   * wallet sent it and the app reports its signature. Either way the chain decides whether it is claimed.
   */
  async confirm(userId: number, campaignId: number, body: ClaimConfirmBody): Promise<ClaimStatus> {
    let sendError: unknown = null;
    const result = await this.transactor.run(async (): Promise<ClaimStatus> => {
      const e = await this.entitlements.lockForClaim(campaignId, userId);
      if (!e || e.status !== 'won') throw new DomainError('not_found', 'no_reward');
      if (e.claimedAt) return { status: 'claimed', claimTx: e.claimTx };
      if (!e.issued) throw new DomainError('conflict', 'no_claim_issued');
      let reported = body.signature ?? null;
      if (body.transaction) {
        let signatures: string[];
        try {
          const bytes = Buffer.from(body.transaction, 'base64');
          signatures = signaturesOf(bytes);
          reported = transactionId(bytes);
        } catch {
          throw new DomainError('invalid', 'invalid_transaction');
        }
        // only the transaction the treasury signed for this entitlement, signed by the winner (it is the fee payer)
        if (!signatures.includes(e.issued.signature) || !reported) throw new DomainError('invalid', 'not_this_claim');
        try {
          await this.chain.submit(body.transaction);
        } catch (error) {
          sendError = error; // perhaps the wallet already sent it: the chain decides below
        }
      }
      if (reported) await this.entitlements.setReported(e.id, reported);
      try {
        const outcome = await this.chain.claimOutcome({
          winner: e.address, memo: claimMemo(campaignId, e.id), treasurySignature: e.issued.signature, reported, since: e.issued.issuedAt,
        });
        if (outcome.state === 'landed') {
          await this.entitlements.markClaimed(e.id, outcome.signature, this.clock.now());
          return { status: 'claimed', claimTx: outcome.signature };
        }
        return { status: outcome.state === 'failed' ? 'failed' : 'pending', claimTx: null };
      } catch (error) {
        return chainDown(this.log, error);
      }
    });
    // after the commit, so the reported signature stays recorded
    if (sendError && result.status !== 'claimed') {
      this.log.warn(`claim send failed: ${sendError instanceof Error ? sendError.message : String(sendError)}`);
      throw new DomainError('conflict', 'claim_send_failed', { message: sendError instanceof Error ? sendError.message.slice(0, 300) : null });
    }
    return result;
  }

  /**
   * Before showing rewards: issued, unclaimed claims are looked up on chain and marked claimed when they landed (a
   * claim sent from a Blink counts the same). If the chain cannot answer, nothing changes and the page still loads.
   * Returns true when any became claimed.
   */
  async sync(entries: readonly Entitlement[]): Promise<boolean> {
    if (!this.chain.configured()) return false;
    let changed = false;
    for (const e of entries) {
      if (e.status !== 'won' || e.claimedAt || !e.issued) continue;
      try {
        const outcome = await this.chain.claimOutcome({
          winner: e.address, memo: claimMemo(e.campaignId, e.id), treasurySignature: e.issued.signature, reported: e.issued.reported, since: e.issued.issuedAt,
        });
        if (outcome.state === 'landed' && (await this.entitlements.markClaimed(e.id, outcome.signature, this.clock.now()))) changed = true;
      } catch (error) {
        this.log.warn(`claim check failed for entitlement ${e.id}: ${error instanceof Error ? error.message : String(error)}`);
        break; // the node is down: try again on the next view
      }
    }
    return changed;
  }

  private view(e: Entitlement, mint: string, tx: Pick<ClaimTransaction, 'status' | 'transaction' | 'lastValidBlockHeight'>): ClaimTransaction {
    return {
      ...tx, campaignId: e.campaignId, account: e.address, mint, cluster: this.chain.info().cluster as ClaimTransaction['cluster'],
      amountUnits: e.amountUnits.toString(), amount: toTokens(e.amountUnits), claimTx: e.claimTx,
    };
  }

  private claimedView(e: Entitlement, mint: string): ClaimTransaction {
    return this.view(e, mint, { status: 'claimed', transaction: null, lastValidBlockHeight: null });
  }
}
