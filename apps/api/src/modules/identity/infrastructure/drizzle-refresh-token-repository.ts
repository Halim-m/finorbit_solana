import { Injectable } from '@nestjs/common';
import { and, eq, isNull } from 'drizzle-orm';
import { DbContext } from '../../../shared/db/transaction-context.js';
import type {
  RefreshTokenRepository,
  StoredRefreshToken,
} from '../ports/refresh-token-repository.js';
import { refreshTokens } from './identity.schema.js';

@Injectable()
export class DrizzleRefreshTokenRepository implements RefreshTokenRepository {
  constructor(private readonly context: DbContext) {}

  private get db() {
    return this.context.current();
  }

  async insert(token: { userId: number; tokenHash: string; familyId: string; expiresAt: Date }) {
    await this.db.insert(refreshTokens).values(token);
  }

  async findByHashForUpdate(tokenHash: string): Promise<StoredRefreshToken | null> {
    const [row] = await this.db
      .select()
      .from(refreshTokens)
      .where(eq(refreshTokens.tokenHash, tokenHash))
      .for('update');
    return row ?? null;
  }

  async markRotated(id: number, at: Date) {
    await this.db.update(refreshTokens).set({ rotatedAt: at }).where(eq(refreshTokens.id, id));
  }

  async markGraceUsed(id: number, at: Date) {
    await this.db.update(refreshTokens).set({ graceUsedAt: at }).where(eq(refreshTokens.id, id));
  }

  async revokeAllForUser(userId: number, at: Date) {
    await this.db
      .update(refreshTokens)
      .set({ revokedAt: at })
      .where(and(eq(refreshTokens.userId, userId), isNull(refreshTokens.revokedAt)));
  }

  async revokeFamily(familyId: string, at: Date) {
    await this.db
      .update(refreshTokens)
      .set({ revokedAt: at })
      .where(and(eq(refreshTokens.familyId, familyId), isNull(refreshTokens.revokedAt)));
  }

  async deleteForUser(userId: number) {
    await this.db.delete(refreshTokens).where(eq(refreshTokens.userId, userId));
  }
}
