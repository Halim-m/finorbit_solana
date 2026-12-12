import { Injectable } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import type { ExchangeName } from '@finscope/contracts';
import { DbContext } from '../../../shared/db/transaction-context.js';
import type { ExchangeRepository, StoredConnection, Summary } from '../ports/exchange-ports.js';
import { exchangeConnections, exchangeTradeDays } from './exchanges.schema.js';

const toStored = (r: typeof exchangeConnections.$inferSelect): StoredConnection => ({
  userId: r.userId, exchange: r.exchange as ExchangeName, keyHint: r.keyHint, sealedKey: r.sealedKey, sealedSecret: r.sealedSecret,
  sealedPassphrase: r.sealedPassphrase, keyFingerprint: r.keyFingerprint, status: r.status as StoredConnection['status'], lastSyncAt: r.lastSyncAt,
  tradeCount: r.tradeCount, volumeUsd365d: r.volumeUsd365d === null ? null : Number(r.volumeUsd365d), assets: r.assets,
});

@Injectable()
export class DrizzleExchangeRepository implements ExchangeRepository {
  constructor(private readonly context: DbContext) {}
  private get db() {
    return this.context.current();
  }

  async list(userId: number) {
    return (await this.db.select().from(exchangeConnections).where(eq(exchangeConnections.userId, userId)).orderBy(exchangeConnections.exchange)).map(toStored);
  }

  async find(userId: number, exchange: ExchangeName) {
    const [row] = await this.db.select().from(exchangeConnections).where(and(eq(exchangeConnections.userId, userId), eq(exchangeConnections.exchange, exchange)));
    return row ? toStored(row) : null;
  }

  async upsert(c: Parameters<ExchangeRepository['upsert']>[0]) {
    const values = { userId: c.userId, exchange: c.exchange, keyHint: c.keyHint, sealedKey: c.sealedKey, sealedSecret: c.sealedSecret, sealedPassphrase: c.sealedPassphrase, keyFingerprint: c.keyFingerprint, status: 'connected', lastSyncAt: null, tradeCount: null, volumeUsd365d: null, assets: null };
    await this.db.insert(exchangeConnections).values(values).onConflictDoUpdate({ target: [exchangeConnections.userId, exchangeConnections.exchange], set: values });
  }

  async fingerprintOwner(exchange: ExchangeName, fingerprint: string) {
    const [row] = await this.db.select({ userId: exchangeConnections.userId }).from(exchangeConnections)
      .where(and(eq(exchangeConnections.exchange, exchange), eq(exchangeConnections.keyFingerprint, fingerprint)));
    return row?.userId ?? null;
  }

  async setFingerprint(userId: number, exchange: ExchangeName, fingerprint: string) {
    await this.db.update(exchangeConnections).set({ keyFingerprint: fingerprint })
      .where(and(eq(exchangeConnections.userId, userId), eq(exchangeConnections.exchange, exchange)));
  }

  async saveSummary(userId: number, exchange: ExchangeName, s: Summary) {
    await this.db.update(exchangeConnections).set({ status: 'connected', lastSyncAt: sql`now()`, tradeCount: s.tradeCount, volumeUsd365d: String(s.volumeUsd365d), assets: s.assets })
      .where(and(eq(exchangeConnections.userId, userId), eq(exchangeConnections.exchange, exchange)));
    await this.db.delete(exchangeTradeDays).where(and(eq(exchangeTradeDays.userId, userId), eq(exchangeTradeDays.exchange, exchange)));
    for (let i = 0; i < s.days.length; i += 1000) {
      await this.db.insert(exchangeTradeDays).values(
        s.days.slice(i, i + 1000).map((d) => ({ userId, exchange, day: d.day, asset: d.asset, side: d.side, trades: d.trades, volumeUsd: d.volumeUsd.toFixed(2) })),
      );
    }
  }

  async tradeDays() {
    const rows = await this.db.select().from(exchangeTradeDays).orderBy(exchangeTradeDays.userId, exchangeTradeDays.day);
    return rows.map((r) => ({ userId: r.userId, exchange: r.exchange as ExchangeName, day: r.day, asset: r.asset, side: r.side as 'buy' | 'sell', trades: r.trades, volumeUsd: Number(r.volumeUsd) }));
  }

  async markError(userId: number, exchange: ExchangeName) {
    await this.db.update(exchangeConnections).set({ status: 'error' }).where(and(eq(exchangeConnections.userId, userId), eq(exchangeConnections.exchange, exchange)));
  }

  async remove(userId: number, exchange: ExchangeName) {
    await this.db.delete(exchangeConnections).where(and(eq(exchangeConnections.userId, userId), eq(exchangeConnections.exchange, exchange)));
    await this.db.delete(exchangeTradeDays).where(and(eq(exchangeTradeDays.userId, userId), eq(exchangeTradeDays.exchange, exchange)));
  }

  async deleteForUser(userId: number) {
    await this.db.delete(exchangeConnections).where(eq(exchangeConnections.userId, userId));
    await this.db.delete(exchangeTradeDays).where(eq(exchangeTradeDays.userId, userId));
  }

  async stats() {
    const rows = await this.db.select().from(exchangeConnections).where(sql`${exchangeConnections.lastSyncAt} is not null`);
    return rows.map((r) => ({ userId: r.userId, exchange: r.exchange as ExchangeName, tradeCount: r.tradeCount ?? 0, volumeUsd365d: Number(r.volumeUsd365d ?? 0), assets: r.assets ?? 0, syncedAt: r.lastSyncAt! }));
  }

  async moveAccount(fromUserId: number, intoUserId: number) {
    // the keeper's connection wins, and with it its trade days
    await this.db.execute(sql`delete from core.exchange_trade_days a using core.exchange_connections b where a.user_id = ${fromUserId} and b.user_id = ${intoUserId} and b.exchange = a.exchange`);
    await this.db.execute(sql`delete from core.exchange_connections a using core.exchange_connections b where a.user_id = ${fromUserId} and b.user_id = ${intoUserId} and b.exchange = a.exchange`);
    await this.db.update(exchangeConnections).set({ userId: intoUserId }).where(eq(exchangeConnections.userId, fromUserId));
    await this.db.update(exchangeTradeDays).set({ userId: intoUserId }).where(eq(exchangeTradeDays.userId, fromUserId));
  }
}
