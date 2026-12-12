import { describe, expect, it } from 'vitest';
import { NATIVE_SOL, SOL_MINT } from '../categories.js';
import { categoryKeysOf, isSpamByRule, primaryCategoryOf } from './category-map.js';

const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const SOME = 'HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3';

describe('CoinGecko and GeckoTerminal categories mapped to ours', () => {
  it('maps the coin categories CoinGecko gives real Solana tokens (recorded 12 Dec 2026)', () => {
    // BONK, mSOL, JTO, JUP, RENDER, PYTH, USDC as /coins/{id} lists them
    expect(primaryCategoryOf(SOME, ['BNB Chain Ecosystem', 'Solana Ecosystem', 'Meme', 'Dog-Themed', 'Solana Meme', 'GMCI Meme Index', 'Made in USA', '4chan-Themed'])).toBe('meme');
    expect(primaryCategoryOf(SOME, ['Decentralized Finance (DeFi)', 'Solana Ecosystem', 'Liquid Staking Tokens', 'Liquid Staked SOL', 'Liquid Staking'])).toBe('lst');
    expect(primaryCategoryOf(SOME, ['Decentralized Finance (DeFi)', 'Solana Ecosystem', 'Liquid Staking Governance Tokens', 'Multicoin Capital Portfolio', 'Liquid Staking'])).toBe('defi');
    expect(primaryCategoryOf(SOME, ['Decentralized Exchange (DEX)', 'Exchange-based Tokens', 'Perpetuals', 'Dex Aggregator', 'GMCI Index'])).toBe('defi');
    expect(primaryCategoryOf(SOME, ['Artificial Intelligence (AI)', 'NFT', 'Metaverse', 'DePIN', 'GMCI DePIN Index', 'Coinbase 50 Index'])).toBe('ai');
    expect(categoryKeysOf(['Artificial Intelligence (AI)', 'NFT', 'Metaverse', 'DePIN'])).toEqual(new Set(['ai', 'nft', 'gaming', 'depin']));
    expect(primaryCategoryOf(SOME, ['Infrastructure', 'Decentralized Finance (DeFi)', 'Oracle', 'Analytics'])).toBe('defi');
    expect(primaryCategoryOf(SOME, ['Stablecoins', 'USD Stablecoin', 'Fiat-backed Stablecoin', 'GENIUS Act Compliant Stablecoin'])).toBe('stablecoin');
  });

  it('maps GeckoTerminal token categories and themed names', () => {
    expect(primaryCategoryOf(SOME, ['Pump Fun', 'Wojak'])).toBe('meme');
    expect(primaryCategoryOf(SOME, ['Perpetuals Platforms'])).toBe('defi');
    expect(primaryCategoryOf(SOME, ['Cat-Themed'])).toBe('meme');
    expect(primaryCategoryOf(SOME, ['AI Agents'])).toBe('ai');
    expect(primaryCategoryOf(SOME, ['Tokenized Gold'])).toBe('rwa');
    expect(primaryCategoryOf(SOME, ['Layer 1 (L1)'])).toBe('l1');
    expect(primaryCategoryOf(SOME, ['Gaming (GameFi)', 'Play To Earn'])).toBe('gaming');
    // wrapped BTC is the coin, not a real-world asset; a bridged stablecoin stays a stablecoin
    expect(primaryCategoryOf(SOME, ['Crypto-Backed Tokens', 'Tokenized BTC', 'Wrapped-Tokens', 'Solana Ecosystem'])).toBe('l1');
    expect(primaryCategoryOf(SOME, ['Solana Ecosystem', 'Bridged-Tokens'])).toBe('l1');
    expect(primaryCategoryOf(SOME, ['Bridged-Tokens', 'Stablecoins'])).toBe('stablecoin');
  });

  it('ignores names that only say where or by whom', () => {
    expect(categoryKeysOf(['Solana Ecosystem', 'Multicoin Capital Portfolio', 'GMCI Meme Index', 'Made in USA', 'Binance Alpha Spotlight', 'Exchange-based Tokens'])).toEqual(new Set());
    expect(primaryCategoryOf(SOME, [])).toBeNull();
  });

  it('fixes SOL and the big stablecoins whatever their names say', () => {
    expect(primaryCategoryOf(SOL_MINT, [])).toBe('l1');
    expect(primaryCategoryOf(NATIVE_SOL, ['Meme'])).toBe('l1');
    expect(primaryCategoryOf(USDC, [])).toBe('stablecoin');
  });

  it('calls a token spam when it has no price or under $1k of liquidity, never SOL or a big stablecoin', () => {
    expect(isSpamByRule({ mint: SOME, priceUsd: null, liquidityUsd: 1e9 })).toBe(true);
    expect(isSpamByRule({ mint: SOME, priceUsd: 0.1, liquidityUsd: 999 })).toBe(true);
    expect(isSpamByRule({ mint: SOME, priceUsd: 0.1, liquidityUsd: null })).toBe(true);
    expect(isSpamByRule({ mint: SOME, priceUsd: 0.1, liquidityUsd: 1_000 })).toBe(false);
    expect(isSpamByRule({ mint: USDC, priceUsd: null, liquidityUsd: null })).toBe(false);
    expect(isSpamByRule({ mint: NATIVE_SOL, priceUsd: null, liquidityUsd: null })).toBe(false);
  });
});
