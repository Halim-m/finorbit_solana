import { z } from 'zod';

export const ExchangeName = z.enum(['binance', 'okx', 'bybit', 'coinbase']);
export type ExchangeName = z.infer<typeof ExchangeName>;

/** A read-only API key. Keys that can trade or withdraw are refused. */
export const ConnectExchangeBody = z.object({
  exchange: ExchangeName,
  apiKey: z.string().trim().min(8).max(200),
  apiSecret: z.string().trim().min(8).max(600), // a Coinbase CDP private key is a PEM block
  passphrase: z.string().trim().max(200).optional(),
});
export type ConnectExchangeBody = z.infer<typeof ConnectExchangeBody>;

export const ExchangeView = z.object({
  exchange: ExchangeName,
  keyHint: z.string(), // the last four characters, never the key
  status: z.enum(['connected', 'error']),
  lastSyncAt: z.string().nullable(),
  trades: z.string().nullable(), // a range, not the exact count
  assets: z.number().int().nullable(),
  supported: z.boolean(),
});
export type ExchangeView = z.infer<typeof ExchangeView>;
export const ExchangeList = z.object({ exchanges: z.array(ExchangeView), supported: z.array(ExchangeName) });
export type ExchangeList = z.infer<typeof ExchangeList>;

export const ExchangeStatsList = z.object({
  stats: z.array(z.object({ userId: z.number().int(), exchange: ExchangeName, tradeCount: z.number().int(), volumeUsd365d: z.number(), assets: z.number().int(), syncedAt: z.string() })),
});
export type ExchangeStatsList = z.infer<typeof ExchangeStatsList>;

/** Trading per account, exchange, UTC day, asset and side; volume counts dollar-quoted pairs only (a floor). */
export const ExchangeTradeDays = z.object({
  days: z.array(
    z.object({
      userId: z.number().int(),
      exchange: ExchangeName,
      day: z.string(),
      asset: z.string(),
      side: z.enum(['buy', 'sell']),
      trades: z.number().int(),
      volumeUsd: z.number(),
    }),
  ),
});
export type ExchangeTradeDays = z.infer<typeof ExchangeTradeDays>;
