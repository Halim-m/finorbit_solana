import { Injectable } from '@nestjs/common';
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import { DbContext } from '../../../shared/db/transaction-context.js';
import type { WalletProofView } from '../domain/wallet.js';
import type { StoredNonce, WalletRepository } from '../ports/wallet-repository.js';
import { payoutWallets, walletNonces, walletProofs, wallets } from './wallets.schema.js';

@Injectable()
export class DrizzleWalletRepository implements WalletRepository {
  constructor(private readonly context: DbContext) {}

  private get db() {
    return this.context.current();
  }

  async insertNonce(nonce: StoredNonce) {
    await this.db.insert(walletNonces).values(nonce);
  }

  async findNonceForUpdate(nonce: string, userId: number | null): Promise<StoredNonce | null> {
    const [row] = await this.db
      .select()
      .from(walletNonces)
      .where(
        and(eq(walletNonces.nonce, nonce), userId === null ? isNull(walletNonces.userId) : eq(walletNonces.userId, userId)),
      )
      .for('update');
    return row ?? null;
  }

  async markNonceUsed(nonce: string, at: Date) {
    await this.db.update(walletNonces).set({ usedAt: at }).where(eq(walletNonces.nonce, nonce));
  }

  async ensureWallet(address: string): Promise<number> {
    await this.db.insert(wallets).values({ address }).onConflictDoNothing({ target: wallets.address });
    const [row] = await this.db.select({ id: wallets.id }).from(wallets).where(eq(wallets.address, address));
    return row!.id;
  }

  async findWalletId(address: string): Promise<number | null> {
    const [row] = await this.db.select({ id: wallets.id }).from(wallets).where(eq(wallets.address, address));
    return row?.id ?? null;
  }

  async proofOwnerForUpdate(walletId: number): Promise<number | null> {
    const [row] = await this.db
      .select({ userId: walletProofs.userId })
      .from(walletProofs)
      .where(eq(walletProofs.walletId, walletId))
      .for('update');
    return row?.userId ?? null;
  }

  async insertProof(proof: { walletId: number; userId: number; message: string; signature: string; source?: 'signature' | 'legacy' }) {
    await this.db.insert(walletProofs).values(proof);
  }

  async deleteProof(userId: number, walletId: number): Promise<boolean> {
    const gone = await this.db
      .delete(walletProofs)
      .where(and(eq(walletProofs.walletId, walletId), eq(walletProofs.userId, userId)))
      .returning({ id: walletProofs.walletId });
    return gone.length > 0;
  }

  async listProofs(userId: number): Promise<WalletProofView[]> {
    const rows = await this.db
      .select({
        walletId: wallets.id,
        address: wallets.address,
        verifiedAt: walletProofs.verifiedAt,
        payoutWalletId: payoutWallets.walletId,
      })
      .from(walletProofs)
      .innerJoin(wallets, eq(wallets.id, walletProofs.walletId))
      .leftJoin(payoutWallets, eq(payoutWallets.userId, walletProofs.userId))
      .where(eq(walletProofs.userId, userId))
      .orderBy(asc(walletProofs.verifiedAt), asc(wallets.id));
    return rows.map((r) => ({
      walletId: r.walletId,
      address: r.address,
      verifiedAt: r.verifiedAt,
      payout: r.payoutWalletId === r.walletId,
    }));
  }

  async hasProof(userId: number, walletId: number): Promise<boolean> {
    const rows = await this.db
      .select({ id: walletProofs.walletId })
      .from(walletProofs)
      .where(and(eq(walletProofs.walletId, walletId), eq(walletProofs.userId, userId)));
    return rows.length > 0;
  }

  async ownersOf(addresses: string[]): Promise<Map<string, number>> {
    const owners = new Map<string, number>();
    for (let i = 0; i < addresses.length; i += 5000) {
      const rows = await this.db
        .select({ address: wallets.address, userId: walletProofs.userId })
        .from(walletProofs)
        .innerJoin(wallets, eq(wallets.id, walletProofs.walletId))
        .where(inArray(wallets.address, addresses.slice(i, i + 5000)));
      for (const r of rows) owners.set(r.address, r.userId);
    }
    return owners;
  }

  async getPayoutWalletId(userId: number): Promise<number | null> {
    const [row] = await this.db
      .select({ walletId: payoutWallets.walletId })
      .from(payoutWallets)
      .where(eq(payoutWallets.userId, userId));
    return row?.walletId ?? null;
  }

  async setPayoutWalletId(userId: number, walletId: number | null) {
    if (walletId === null) {
      await this.db.delete(payoutWallets).where(eq(payoutWallets.userId, userId));
      return;
    }
    await this.db
      .insert(payoutWallets)
      .values({ userId, walletId })
      .onConflictDoUpdate({ target: payoutWallets.userId, set: { walletId } });
  }

  async deleteAllForUser(userId: number) {
    await this.db.delete(payoutWallets).where(eq(payoutWallets.userId, userId));
    await this.db.delete(walletProofs).where(eq(walletProofs.userId, userId));
    await this.db.delete(walletNonces).where(eq(walletNonces.userId, userId));
  }

  async moveAccount(fromUserId: number, intoUserId: number) {
    await this.db.update(walletProofs).set({ userId: intoUserId }).where(eq(walletProofs.userId, fromUserId));
    const [keeper] = await this.db.select({ walletId: payoutWallets.walletId }).from(payoutWallets).where(eq(payoutWallets.userId, intoUserId));
    if (keeper) await this.db.delete(payoutWallets).where(eq(payoutWallets.userId, fromUserId));
    else await this.db.update(payoutWallets).set({ userId: intoUserId }).where(eq(payoutWallets.userId, fromUserId));
    await this.db.delete(walletNonces).where(eq(walletNonces.userId, fromUserId));
  }
}
