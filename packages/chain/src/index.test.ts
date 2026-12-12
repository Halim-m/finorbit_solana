import { describe, expect, it } from 'vitest';
import { chainById } from './index.js';

describe('chainById', () => {
  it('knows BSC mainnet and testnet', () => {
    expect(chainById(56).name).toBe('BNB Smart Chain');
    expect(chainById(97).testnet).toBe(true);
  });

  it('refuses a chain rewards do not run on', () => {
    expect(() => chainById(1)).toThrow('unsupported chain: 1');
  });
});
