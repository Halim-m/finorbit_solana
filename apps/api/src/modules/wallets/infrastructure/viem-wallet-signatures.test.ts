import { describe, expect, it } from 'vitest';
import type { Env } from '../../../shared/config/env.js';
import { ViemWalletSignatures } from './viem-wallet-signatures.js';

const env = { SIWE_CHAIN_ID: 56, SIWE_DOMAIN: 'example.com', RPC_URL: 'http://rpc.invalid' } as Env;
const ADDRESS = '0x' + 'ab'.repeat(20);

/** A contract wallet (not a plain key) that says "valid" to anything: only the chain check stands in the way. */
function withChain(chainId: number) {
  const sigs = new ViemWalletSignatures(env);
  Object.assign(sigs, { client: { getChainId: async () => chainId, verifyMessage: async () => true } });
  return sigs;
}

describe('contract wallet signatures', () => {
  it('are believed only on the chain the sign-in message names', async () => {
    expect(await withChain(56).verify({ address: ADDRESS, message: 'hi', signature: '0x00' })).toBe(true);
    expect(await withChain(1).verify({ address: ADDRESS, message: 'hi', signature: '0x00' })).toBe(false);
  });
});
