import { ed25519 } from '@noble/curves/ed25519';
import bs58 from 'bs58';

/** A Solana wallet for tests: an ed25519 key whose base58 public key is the address; signatures come back base58, as the apps send them. */
export interface TestWallet {
  address: string;
  signMessage(input: { message: string }): Promise<string>;
}

export function newWallet(): TestWallet {
  const secret = ed25519.utils.randomPrivateKey();
  return {
    address: bs58.encode(ed25519.getPublicKey(secret)),
    signMessage: ({ message }) => Promise.resolve(bs58.encode(ed25519.sign(new TextEncoder().encode(message), secret))),
  };
}
