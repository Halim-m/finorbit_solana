/** Where the API lives; the build sets NEXT_PUBLIC_API_URL for other environments. */
export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "https://api.finorbit.app";
/** Cloudflare Turnstile site key; unset = no challenge shown (the server skips it too when its secret is unset). */
export const TURNSTILE_SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "";
/** The Solana cluster rewards are paid on (must match the API's SOLANA_CLUSTER); used for explorer and Blink links. */
export const SOLANA_CLUSTER = (process.env.NEXT_PUBLIC_SOLANA_CLUSTER ?? "devnet") as "mainnet-beta" | "devnet" | "testnet";
