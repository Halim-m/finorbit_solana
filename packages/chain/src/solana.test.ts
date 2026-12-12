import { decodeTransferCheckedInstruction, getAssociatedTokenAddressSync } from '@solana/spl-token';
import { Keypair, PublicKey, VersionedTransaction } from '@solana/web3.js';
import bs58 from 'bs58';
import { ed25519 } from '@noble/curves/ed25519';
import { describe, expect, it } from 'vitest';
import { USDC_MINT } from './index.js';
import { ASSOCIATED_TOKEN_PROGRAM_ID, MEMO_PROGRAM_ID, TOKEN_PROGRAM_ID, associatedTokenAddress, buildClaimTransaction, claimMemo, parseSecretKey, signaturesOf } from './solana.js';

const treasury = Keypair.generate();
const winner = Keypair.generate().publicKey;
const mint = new PublicKey(USDC_MINT.devnet);
const blockhash = bs58.encode(Buffer.alloc(32, 7));

describe('claim transaction', () => {
  const built = buildClaimTransaction({ treasury, winner, mint, decimals: 6, amount: 12_500_000n, memo: claimMemo(42, 7), recentBlockhash: blockhash });
  const tx = VersionedTransaction.deserialize(Buffer.from(built.base64, 'base64'));
  const keys = tx.message.staticAccountKeys;
  const ix = tx.message.compiledInstructions.map((c) => ({
    programId: keys[c.programIdIndex]!,
    keys: c.accountKeyIndexes.map((i) => ({ pubkey: keys[i]!, isSigner: tx.message.isAccountSigner(i), isWritable: tx.message.isAccountWritable(i) })),
    data: Buffer.from(c.data),
  }));

  it('has the winner pay the fee, and the treasury signature is there and valid', () => {
    expect(keys[0]!.equals(winner)).toBe(true);
    expect(tx.message.header.numRequiredSignatures).toBe(2);
    expect(tx.message.recentBlockhash).toBe(blockhash);
    // the winner has not signed yet; the treasury has, over exactly this message
    expect(tx.signatures[0]!.every((b) => b === 0)).toBe(true);
    const t = keys.findIndex((k) => k.equals(treasury.publicKey));
    expect(bs58.encode(tx.signatures[t]!)).toBe(built.treasurySignature);
    expect(ed25519.verify(tx.signatures[t]!, tx.message.serialize(), treasury.publicKey.toBytes())).toBe(true);
    expect(signaturesOf(Buffer.from(built.base64, 'base64'))).toEqual([built.treasurySignature]);
  });

  it('creates the winner token account idempotently, transfers the exact amount, and names the entitlement', () => {
    expect(ix.map((i) => i.programId.toBase58())).toEqual([ASSOCIATED_TOKEN_PROGRAM_ID.toBase58(), TOKEN_PROGRAM_ID.toBase58(), MEMO_PROGRAM_ID.toBase58()]);
    const winnerAta = getAssociatedTokenAddressSync(mint, winner);
    expect(associatedTokenAddress(winner, mint).equals(winnerAta)).toBe(true);
    expect([...ix[0]!.data]).toEqual([1]);
    expect(ix[0]!.keys[0]!.pubkey.equals(winner)).toBe(true);
    expect(ix[0]!.keys[1]!.pubkey.equals(winnerAta)).toBe(true);
    const transfer = decodeTransferCheckedInstruction(ix[1]!);
    expect(transfer.data.amount).toBe(12_500_000n);
    expect(transfer.data.decimals).toBe(6);
    expect(transfer.keys.source.pubkey.equals(getAssociatedTokenAddressSync(mint, treasury.publicKey))).toBe(true);
    expect(transfer.keys.destination.pubkey.equals(winnerAta)).toBe(true);
    expect(transfer.keys.owner.pubkey.equals(treasury.publicKey)).toBe(true);
    expect(ix[2]!.data.toString('utf8')).toBe('finorbit:claim:42:7');
  });

  it('a changed message no longer matches the treasury signature', () => {
    const other = buildClaimTransaction({ treasury, winner, mint, decimals: 6, amount: 12_500_001n, memo: claimMemo(42, 7), recentBlockhash: blockhash });
    expect(other.treasurySignature).not.toBe(built.treasurySignature);
  });

  it('refuses nonsense amounts', () => {
    expect(() => buildClaimTransaction({ treasury, winner, mint, decimals: 6, amount: 0n, memo: 'm', recentBlockhash: blockhash })).toThrow('amount');
  });
});

describe('secret keys', () => {
  it('reads the solana-keygen JSON array and base58', () => {
    const k = Keypair.generate();
    expect(parseSecretKey(JSON.stringify([...k.secretKey])).publicKey.equals(k.publicKey)).toBe(true);
    expect(parseSecretKey(bs58.encode(k.secretKey)).publicKey.equals(k.publicKey)).toBe(true);
    expect(() => parseSecretKey('[1,2,3]')).toThrow();
  });
});
