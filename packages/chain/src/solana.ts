/**
 * Server-side Solana helpers (`@finscope/chain/solana`): building the reward claim transaction. Kept out of the root
 * export so the browser bundle does not carry @solana/web3.js for pages that only format addresses.
 */
import { Keypair, PublicKey, TransactionInstruction, TransactionMessage, VersionedTransaction } from '@solana/web3.js';
import bs58 from 'bs58';

export const TOKEN_PROGRAM_ID = new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');
export const TOKEN_2022_PROGRAM_ID = new PublicKey('TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb');
export const ASSOCIATED_TOKEN_PROGRAM_ID = new PublicKey('ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL');
export const MEMO_PROGRAM_ID = new PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr');
const SYSTEM_PROGRAM_ID = new PublicKey('11111111111111111111111111111111');

/** The memo every claim carries; how a claim is found again on chain. */
export const claimMemo = (campaignId: number, entitlementId: number) => `finorbit:claim:${campaignId}:${entitlementId}`;

/** A keypair from what `solana-keygen` writes (a JSON array of 64 bytes) or a base58 secret key. */
export function parseSecretKey(value: string): Keypair {
  const s = value.trim();
  const bytes = s.startsWith('[') ? Uint8Array.from(JSON.parse(s) as number[]) : bs58.decode(s);
  if (bytes.length !== 64) throw new Error('secret key must be 64 bytes');
  return Keypair.fromSecretKey(bytes);
}

/** The associated token account of `owner` for `mint`. */
export function associatedTokenAddress(owner: PublicKey, mint: PublicKey, tokenProgram: PublicKey = TOKEN_PROGRAM_ID): PublicKey {
  return PublicKey.findProgramAddressSync([owner.toBuffer(), tokenProgram.toBuffer(), mint.toBuffer()], ASSOCIATED_TOKEN_PROGRAM_ID)[0];
}

/** Creates the ATA when missing and does nothing when it exists (instruction 1 of the ATA program). */
function createAtaIdempotent(payer: PublicKey, ata: PublicKey, owner: PublicKey, mint: PublicKey, tokenProgram: PublicKey) {
  return new TransactionInstruction({
    programId: ASSOCIATED_TOKEN_PROGRAM_ID,
    keys: [
      { pubkey: payer, isSigner: true, isWritable: true },
      { pubkey: ata, isSigner: false, isWritable: true },
      { pubkey: owner, isSigner: false, isWritable: false },
      { pubkey: mint, isSigner: false, isWritable: false },
      { pubkey: SYSTEM_PROGRAM_ID, isSigner: false, isWritable: false },
      { pubkey: tokenProgram, isSigner: false, isWritable: false },
    ],
    data: Buffer.from([1]),
  });
}

/** SPL Token `TransferChecked` (12): amount as u64 little endian, then the mint's decimals. */
function transferChecked(source: PublicKey, mint: PublicKey, destination: PublicKey, owner: PublicKey, amount: bigint, decimals: number, tokenProgram: PublicKey) {
  if (amount <= 0n || amount >= 1n << 64n) throw new Error('amount out of range');
  const data = Buffer.alloc(10);
  data.writeUInt8(12, 0);
  data.writeBigUInt64LE(amount, 1);
  data.writeUInt8(decimals, 9);
  return new TransactionInstruction({
    programId: tokenProgram,
    keys: [
      { pubkey: source, isSigner: false, isWritable: true },
      { pubkey: mint, isSigner: false, isWritable: false },
      { pubkey: destination, isSigner: false, isWritable: true },
      { pubkey: owner, isSigner: true, isWritable: false },
    ],
    data,
  });
}

export interface ClaimTransactionInput {
  treasury: Keypair;
  /** The winner's wallet: fee payer, rent payer for their token account, and the only one who receives. */
  winner: PublicKey;
  mint: PublicKey;
  decimals: number;
  amount: bigint;
  memo: string;
  recentBlockhash: string;
  tokenProgram?: PublicKey;
}

export interface ClaimTransaction {
  transaction: VersionedTransaction;
  /** base64 of the serialized, treasury-signed transaction: what a wallet signs (and Solana Actions return). */
  base64: string;
  /** The treasury's signature (base58): identifies this exact transaction even before the winner signs it. */
  treasurySignature: string;
}

/**
 * The claim: the winner's token account is created if needed (the winner pays its rent), the reward moves from the
 * treasury's token account with `transferChecked`, and a memo names the entitlement. The winner is the fee payer, so
 * the transaction lands only with their signature; the treasury signs its part here.
 */
export function buildClaimTransaction(i: ClaimTransactionInput): ClaimTransaction {
  const tokenProgram = i.tokenProgram ?? TOKEN_PROGRAM_ID;
  const owner = i.treasury.publicKey;
  if (owner.equals(i.winner)) throw new Error('winner is the treasury');
  const source = associatedTokenAddress(owner, i.mint, tokenProgram);
  const destination = associatedTokenAddress(i.winner, i.mint, tokenProgram);
  const message = new TransactionMessage({
    payerKey: i.winner,
    recentBlockhash: i.recentBlockhash,
    instructions: [
      createAtaIdempotent(i.winner, destination, i.winner, i.mint, tokenProgram),
      transferChecked(source, i.mint, destination, owner, i.amount, i.decimals, tokenProgram),
      new TransactionInstruction({ programId: MEMO_PROGRAM_ID, keys: [], data: Buffer.from(i.memo, 'utf8') }),
    ],
  }).compileToV0Message();
  const transaction = new VersionedTransaction(message);
  transaction.sign([i.treasury]);
  const index = message.staticAccountKeys.findIndex((k) => k.equals(owner));
  const signature = transaction.signatures[index];
  if (!signature) throw new Error('treasury did not sign');
  return { transaction, base64: Buffer.from(transaction.serialize()).toString('base64'), treasurySignature: bs58.encode(signature) };
}

/** The signatures (base58) present on a serialized transaction; unsigned slots are left out. */
export function signaturesOf(serialized: Uint8Array): string[] {
  return VersionedTransaction.deserialize(serialized).signatures.filter((s) => s.some((b) => b !== 0)).map((s) => bs58.encode(s));
}

/** A transaction's id: the fee payer's signature (base58), or null while the fee payer has not signed. */
export function transactionId(serialized: Uint8Array): string | null {
  const first = VersionedTransaction.deserialize(serialized).signatures[0];
  return first && first.some((b) => b !== 0) ? bs58.encode(first) : null;
}
