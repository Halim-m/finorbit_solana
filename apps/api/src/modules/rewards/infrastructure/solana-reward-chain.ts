import { Inject, Injectable } from '@nestjs/common';
import { USDC_MINT } from '@finscope/chain';
import { TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID, associatedTokenAddress, buildClaimTransaction, parseSecretKey } from '@finscope/chain/solana';
import { Connection, PublicKey, type Keypair } from '@solana/web3.js';
import { ENV, type Env } from '../../../shared/config/env.js';
import { TOKEN_DECIMALS } from '../domain/money.js';
import type { ClaimOutcome, RewardChain } from '../ports/rewards-ports.js';

const PAGE = 1000;
const MAX_PAGES = 5;

/** The treasury on SOLANA_CLUSTER through SOLANA_RPC_URL; pays rewards in REWARD_MINT (default: the cluster's USDC). */
@Injectable()
export class SolanaRewardChain implements RewardChain {
  private readonly connection: Connection;
  private readonly treasury: Keypair | null;
  private readonly mint: PublicKey;
  private mintMeta: Promise<{ decimals: number; program: PublicKey }> | null = null;

  constructor(@Inject(ENV) private readonly env: Env) {
    this.connection = new Connection(env.SOLANA_RPC_URL, 'confirmed');
    this.treasury = env.TREASURY_SECRET_KEY ? parseSecretKey(env.TREASURY_SECRET_KEY) : null;
    this.mint = new PublicKey(env.REWARD_MINT ?? USDC_MINT[env.SOLANA_CLUSTER]);
  }

  configured(): boolean {
    return this.treasury !== null;
  }

  info() {
    return { cluster: this.env.SOLANA_CLUSTER, mint: this.mint.toBase58(), treasury: this.treasury?.publicKey.toBase58() ?? null };
  }

  private signer(): Keypair {
    if (!this.treasury) throw new Error('TREASURY_SECRET_KEY is not set');
    return this.treasury;
  }

  /** The mint's token program (classic or Token-2022) and decimals, read once from the chain. */
  private meta(): Promise<{ decimals: number; program: PublicKey }> {
    this.mintMeta ??= (async () => {
      const account = await this.connection.getAccountInfo(this.mint);
      if (!account) throw new Error(`reward mint ${this.mint.toBase58()} not found on ${this.env.SOLANA_CLUSTER}`);
      if (!account.owner.equals(TOKEN_PROGRAM_ID) && !account.owner.equals(TOKEN_2022_PROGRAM_ID)) throw new Error('reward mint is not an SPL token');
      return { decimals: account.data[44]!, program: account.owner };
    })().catch((error: unknown) => {
      this.mintMeta = null; // try again next time
      throw error;
    });
    return this.mintMeta;
  }

  async treasuryBalance(): Promise<bigint> {
    const { program } = await this.meta();
    const account = await this.connection.getAccountInfo(associatedTokenAddress(this.signer().publicKey, this.mint, program));
    // SPL token account layout: mint (32), owner (32), amount (u64 LE)
    return account ? account.data.readBigUInt64LE(64) : 0n;
  }

  finalizedHeight(): Promise<number> {
    return this.connection.getBlockHeight('finalized');
  }

  async issueClaim({ winner, amount, memo }: { winner: string; amount: bigint; memo: string }) {
    const { decimals, program } = await this.meta();
    // amounts are stored in 6-decimal units; a mint with other decimals would pay a different sum
    if (decimals !== TOKEN_DECIMALS) throw new Error(`reward mint has ${decimals} decimals, expected ${TOKEN_DECIMALS}`);
    const { blockhash, lastValidBlockHeight } = await this.connection.getLatestBlockhash('confirmed');
    const built = buildClaimTransaction({
      treasury: this.signer(), winner: new PublicKey(winner), mint: this.mint, decimals, amount, memo, recentBlockhash: blockhash, tokenProgram: program,
    });
    return { transaction: built.base64, treasurySignature: built.treasurySignature, lastValidBlockHeight };
  }

  /** The transaction behind `signature`, if it is the one the treasury signed: landed, or processed with an error. */
  private async check(signature: string, treasurySignature: string): Promise<ClaimOutcome | null> {
    const tx = await this.connection.getTransaction(signature, { commitment: 'confirmed', maxSupportedTransactionVersion: 0 });
    if (!tx || !tx.transaction.signatures.includes(treasurySignature)) return null;
    return tx.meta?.err ? { state: 'failed' } : { state: 'landed', signature };
  }

  async claimOutcome({ winner, memo, treasurySignature, reported, since }: { winner: string; memo: string; treasurySignature: string; reported: string | null; since: Date }): Promise<ClaimOutcome> {
    if (reported) {
      const r = await this.check(reported, treasurySignature);
      if (r) return r;
    }
    // the claim writes to the winner's token account, so it is in that account's (short) history, with its memo
    const { program } = await this.meta();
    const ata = associatedTokenAddress(new PublicKey(winner), this.mint, program);
    const oldest = Math.floor(since.getTime() / 1000) - 600;
    let before: string | undefined;
    for (let page = 0; page < MAX_PAGES; page++) {
      const entries = await this.connection.getSignaturesForAddress(ata, { limit: PAGE, ...(before ? { before } : {}) }, 'confirmed');
      for (const entry of entries) {
        if (!entry.memo?.includes(memo)) continue;
        const r = await this.check(entry.signature, treasurySignature);
        if (r) return r;
      }
      const last = entries.at(-1);
      if (entries.length < PAGE || !last || (last.blockTime ?? 0) < oldest) return { state: 'unknown' };
      before = last.signature;
    }
    // more history since the claim was issued than we read: never guess "not landed"
    throw new Error('token account history too long to search');
  }

  async submit(transaction: string): Promise<string> {
    return this.connection.sendRawTransaction(Buffer.from(transaction, 'base64'), { preflightCommitment: 'confirmed', maxRetries: 5 });
  }
}
