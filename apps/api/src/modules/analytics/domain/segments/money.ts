/** Exact USD amounts as micro-dollars (6 decimals, as the campaign tiers store them): no floating point in budgets. */

const DECIMALS = 6;
const SCALE = 10n ** BigInt(DECIMALS);
const AMOUNT = /^\d{1,18}(\.\d{1,6})?$/;

/** "12.5" -> 12500000n; null when it is not a plain decimal amount. */
export function toMicros(amount: string): bigint | null {
  const text = amount.trim();
  if (!AMOUNT.test(text)) return null;
  const [whole = '0', fraction = ''] = text.split('.');
  return BigInt(whole) * SCALE + BigInt(fraction.padEnd(DECIMALS, '0'));
}

/** 12500000n -> "12.5"; 0n -> "0". */
export function fromMicros(micros: bigint): string {
  const whole = micros / SCALE;
  const fraction = (micros % SCALE).toString().padStart(DECIMALS, '0').replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : String(whole);
}
