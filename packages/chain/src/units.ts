/** USDC on Solana (both mainnet and the devnet faucet mint) has 6 decimals. */
export const USDC_DECIMALS = 6;

/** "25.5" → exact base units. Floating point never touches money. */
export function toBaseUnits(amount: string, decimals = USDC_DECIMALS): bigint {
  const s = amount.trim();
  if (!/^\d+(\.\d+)?$/.test(s)) throw new Error(`not an amount: ${amount}`);
  const [whole = '0', fraction = ''] = s.split('.');
  return BigInt(whole) * 10n ** BigInt(decimals) + BigInt(fraction.padEnd(decimals, '0').slice(0, decimals) || '0');
}

/** Base units → "25.5" (no trailing zeros). */
export function fromBaseUnits(units: bigint | string, decimals = USDC_DECIMALS): string {
  const v = BigInt(units);
  const neg = v < 0n;
  const abs = neg ? -v : v;
  const base = 10n ** BigInt(decimals);
  const frac = (abs % base).toString().padStart(decimals, '0').replace(/0+$/, '');
  return `${neg ? '-' : ''}${abs / base}${frac ? `.${frac}` : ''}`;
}
