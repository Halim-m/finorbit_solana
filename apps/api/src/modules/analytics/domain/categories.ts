/**
 * Token category vocabulary of the Solana edition. CoinGecko fills it (coin categories and GeckoTerminal token
 * categories are mapped to these keys), the AI token labeler may only answer in it, and segment rules, metrics and
 * the console read it. A category outside this list cannot be compared across sources.
 */
export const TOKEN_CATEGORIES = [
  { key: 'stablecoin', label: 'Stablecoins' },
  { key: 'lst', label: 'Liquid staking' },
  { key: 'meme', label: 'Meme' },
  { key: 'ai', label: 'AI' },
  { key: 'gaming', label: 'Gaming' },
  { key: 'rwa', label: 'Real-world assets' },
  { key: 'depin', label: 'DePIN' },
  { key: 'nft', label: 'NFT' },
  { key: 'defi', label: 'DeFi' },
  { key: 'infrastructure', label: 'Infrastructure' },
  { key: 'l1', label: 'Layer 1' },
] as const;

export type TokenCategory = (typeof TOKEN_CATEGORIES)[number]['key'];

/** Most specific first: a stablecoin that is also "defi" reads as a stablecoin. The list order above. */
export const PRIMARY_CATEGORY_PRIORITY: readonly TokenCategory[] = TOKEN_CATEGORIES.map((c) => c.key);

const KNOWN = new Set<string>(PRIMARY_CATEGORY_PRIORITY);
export const isTokenCategory = (value: unknown): value is TokenCategory => typeof value === 'string' && KNOWN.has(value);

/** The one category a token is shown under, or null when it is in none of ours. */
export function pickPrimaryCategory(categories: ReadonlySet<string>): TokenCategory | null {
  return PRIMARY_CATEGORY_PRIORITY.find((c) => categories.has(c)) ?? null;
}

/** Wrapped SOL, USDC and USDT. */
export const SOL_MINT = 'So11111111111111111111111111111111111111112';
export const NATIVE_SOL = '11111111111111111111111111111111';
export const STABLE_MINTS = new Set(['EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB']);
