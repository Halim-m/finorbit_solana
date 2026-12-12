import { NATIVE_SOL, SOL_MINT, STABLE_MINTS, pickPrimaryCategory, type TokenCategory } from '../categories.js';

/**
 * CoinGecko coin categories (`/coins/{id}`) and GeckoTerminal token categories (`/onchain/.../tokens/{mint}/info`)
 * mapped to our keys. Exact names first (case ignored), then patterns for the long tail of themed names. Names that say
 * nothing about what a token is (ecosystems, portfolios, indexes, "Made in USA") map to nothing.
 */
const EXACT: Readonly<Record<string, TokenCategory>> = {
  // stablecoins
  'stablecoins': 'stablecoin',
  'stablecoin': 'stablecoin',
  'usd stablecoin': 'stablecoin',
  'eur stablecoin': 'stablecoin',
  'fiat-backed stablecoin': 'stablecoin',
  'crypto-backed stablecoin': 'stablecoin',
  'algorithmic stablecoin': 'stablecoin',
  'yield-bearing stablecoins': 'stablecoin',
  'synthetic dollar': 'stablecoin',
  // liquid staking receipts (not the protocols' governance tokens)
  'liquid staking tokens': 'lst',
  'liquid staking token': 'lst',
  'liquid staked sol': 'lst',
  'liquid staked eth': 'lst',
  'liquid restaking tokens': 'lst',
  'liquid restaked sol': 'lst',
  'lst': 'lst',
  // meme
  'meme': 'meme',
  'memes': 'meme',
  'solana meme': 'meme',
  'pump fun': 'meme',
  'pump.fun': 'meme',
  'pump.fun ecosystem': 'meme',
  'bonk fun': 'meme',
  'bonk.fun': 'meme',
  'letsbonk.fun ecosystem': 'meme',
  'moonshot': 'meme',
  'believe': 'meme',
  'boop': 'meme',
  'murad picks': 'meme',
  'political meme': 'meme',
  'celebrity-themed': 'meme',
  // ai
  'artificial intelligence (ai)': 'ai',
  'artificial intelligence': 'ai',
  'ai agents': 'ai',
  'ai agent launchpad': 'ai',
  'ai framework': 'ai',
  'ai applications': 'ai',
  'ai': 'ai',
  // gaming
  'gaming (gamefi)': 'gaming',
  'gaming': 'gaming',
  'gamefi': 'gaming',
  'play to earn': 'gaming',
  'metaverse': 'gaming',
  'on-chain gaming': 'gaming',
  // real-world assets
  'real world assets (rwa)': 'rwa',
  'real world assets': 'rwa',
  'rwa': 'rwa',
  'tokenized gold': 'rwa',
  'tokenized stock': 'rwa',
  'tokenized treasury bills (t-bills)': 'rwa',
  'tokenized real estate': 'rwa',
  'xstocks ecosystem': 'rwa',
  // depin
  'depin': 'depin',
  'decentralized physical infrastructure network (depin)': 'depin',
  // nft
  'nft': 'nft',
  'non-fungible tokens (nft)': 'nft',
  'nft marketplace': 'nft',
  'collectibles': 'nft',
  // defi
  'decentralized finance (defi)': 'defi',
  'defi': 'defi',
  'decentralized exchange (dex)': 'defi',
  'dex aggregator': 'defi',
  'automated market maker (amm)': 'defi',
  'perpetuals': 'defi',
  'perpetuals platforms': 'defi',
  'derivatives': 'defi',
  'lending/borrowing': 'defi',
  'lending/borrowing protocols': 'defi',
  'yield farming': 'defi',
  'yield aggregator': 'defi',
  'liquid staking': 'defi',
  'liquid staking governance tokens': 'defi',
  'restaking': 'defi',
  'prediction markets': 'defi',
  'options': 'defi',
  'synthetic assets': 'defi',
  'insurance': 'defi',
  'launchpad': 'defi',
  // infrastructure
  'infrastructure': 'infrastructure',
  'oracle': 'infrastructure',
  'interoperability': 'infrastructure',
  'cross-chain communication': 'infrastructure',
  'data availability': 'infrastructure',
  'zero knowledge (zk)': 'infrastructure',
  'storage': 'infrastructure',
  'wallets': 'infrastructure',
  'developer tools': 'infrastructure',
  'identity': 'infrastructure',
  'privacy': 'infrastructure',
  // layer 1
  'layer 1 (l1)': 'l1',
  'layer 1': 'l1',
  'smart contract platform': 'l1',
  // wrapped and bridged coins of other chains (cbBTC, WBTC, ZEC on Solana): the coin itself, not a real-world asset
  'tokenized btc': 'l1',
  'wrapped-tokens': 'l1',
  'bridged-tokens': 'l1',
  'crypto-backed tokens': 'l1',
};

/** Themed names CoinGecko keeps adding ("Dog-Themed", "Frog-Themed", "AI Meme", "GMCI Meme Index" is skipped first). */
const PATTERNS: readonly [RegExp, TokenCategory][] = [
  [/stablecoins?$/i, 'stablecoin'],
  [/^liquid (re)?stak(ed|ing) (tokens?|sol|eth)$/i, 'lst'],
  [/\bmemes?\b/i, 'meme'],
  [/-themed$/i, 'meme'],
  [/\bpump\.?\s?fun\b/i, 'meme'],
  [/\bAI\b/, 'ai'],
  [/artificial intelligence/i, 'ai'],
  [/\bgam(e|ing)/i, 'gaming'],
  [/real[- ]world assets?/i, 'rwa'],
  [/^tokenized /i, 'rwa'],
  [/depin/i, 'depin'],
  [/\bnfts?\b/i, 'nft'],
  [/\bdefi\b/i, 'defi'],
  [/\bdex\b/i, 'defi'],
  [/lending|borrowing/i, 'defi'],
  [/\byield\b/i, 'defi'],
  [/perpetual/i, 'defi'],
  [/layer 1\b/i, 'l1'],
];

/** Names that only say where or by whom: never a category, even when a pattern would match ("GMCI Meme Index"). */
const NOISE = [/ecosystem$/i, /portfolio$/i, /\bindex\b/i, /^made in /i, /^binance /i, /^coinbase /i, /alpha spotlight/i];

/** Our keys for a list of CoinGecko / GeckoTerminal category names (empty when none says what the token is). */
export function categoryKeysOf(names: readonly string[]): Set<TokenCategory> {
  const keys = new Set<TokenCategory>();
  for (const raw of names) {
    const name = raw.trim();
    const exact = EXACT[name.toLowerCase()];
    if (exact) {
      keys.add(exact);
      continue;
    }
    if (!name || NOISE.some((n) => n.test(name))) continue;
    const hit = PATTERNS.find(([pattern]) => pattern.test(name));
    if (hit) keys.add(hit[1]);
  }
  return keys;
}

export const isSolMint = (mint: string) => mint === SOL_MINT || mint === NATIVE_SOL;
export const isStableMint = (mint: string) => STABLE_MINTS.has(mint);
/** SOL (native or wrapped) and the big stablecoins: the cash side of most trades, never a "position" of their own. */
export const isQuoteMint = (mint: string) => isSolMint(mint) || isStableMint(mint);

/** The one category a token is shown under: SOL and the big stablecoins are fixed, the rest come from its names. */
export function primaryCategoryOf(mint: string, names: readonly string[]): TokenCategory | null {
  if (isSolMint(mint)) return 'l1';
  if (isStableMint(mint)) return 'stablecoin';
  return pickPrimaryCategory(categoryKeysOf(names));
}

/** A token worth less than this in pools is not something anyone could sell: spam. */
export const SPAM_LIQUIDITY_USD = 1_000;

/** Spam by rule: no price, or under $1k of liquidity. SOL and the big stablecoins never are. */
export function isSpamByRule(token: { mint: string; priceUsd: number | null; liquidityUsd: number | null }): boolean {
  if (isQuoteMint(token.mint)) return false;
  return token.priceUsd === null || token.priceUsd <= 0 || (token.liquidityUsd ?? 0) < SPAM_LIQUIDITY_USD;
}
