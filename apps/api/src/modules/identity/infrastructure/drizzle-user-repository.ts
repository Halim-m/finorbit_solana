import { Injectable } from '@nestjs/common';
import { and, eq, inArray, ne, sql } from 'drizzle-orm';
import { DbContext, isUniqueViolation } from '../../../shared/db/transaction-context.js';
import { DomainError } from '../../../shared/kernel/domain-error.js';
import { isDefaultNickname } from '../domain/nickname.js';
import type { LinkedIdentity, Locale, Provider, User, VerifiedIdentity } from '../domain/user.js';
import type { UserRepository } from '../ports/user-repository.js';
import { userIdentities, users } from './identity.schema.js';

type Row = typeof users.$inferSelect;

const toUser = (row: Row): User => ({
  id: row.id,
  name: row.name,
  nickname: row.nickname,
  locale: row.locale as Locale,
  status: row.status as User['status'],
  onboardedAt: row.onboardedAt,
});

@Injectable()
export class DrizzleUserRepository implements UserRepository {
  constructor(private readonly context: DbContext) {}

  private get db() {
    return this.context.current();
  }

  async findById(id: number): Promise<User | null> {
    const [row] = await this.db.select().from(users).where(eq(users.id, id));
    return row ? toUser(row) : null;
  }

  async findByIdentity(provider: Provider, subject: string): Promise<User | null> {
    const [row] = await this.db
      .select({ user: users })
      .from(userIdentities)
      .innerJoin(users, eq(users.id, userIdentities.userId))
      .where(and(eq(userIdentities.provider, provider), eq(userIdentities.subject, subject)));
    return row ? toUser(row.user) : null;
  }

  async findLegacyByEmail(email: string): Promise<User | null> {
    const [row] = await this.db
      .select()
      .from(users)
      .where(and(eq(sql`lower(${users.externalId})`, email.toLowerCase()), ne(users.status, 'deleted')));
    return row ? toUser(row) : null;
  }

  async existingEmails(emails: string[]): Promise<Set<string>> {
    if (emails.length === 0) return new Set();
    const rows = await this.db
      .select({ email: sql<string>`lower(${users.externalId})` })
      .from(users)
      .where(and(inArray(sql`lower(${users.externalId})`, emails), ne(users.status, 'deleted')));
    return new Set(rows.map((r) => r.email));
  }

  async idsByEmail(emails: string[]): Promise<Map<string, number>> {
    const out = new Map<string, number>();
    for (let i = 0; i < emails.length; i += 5000) {
      const rows = await this.db
        .select({ email: sql<string>`lower(${users.externalId})`, id: users.id })
        .from(users)
        .where(and(inArray(sql`lower(${users.externalId})`, emails.slice(i, i + 5000)), ne(users.status, 'deleted')));
      for (const r of rows) out.set(r.email, r.id);
    }
    return out;
  }

  async importLegacy(rows: { email: string; name: string | null }[]): Promise<number> {
    if (rows.length === 0) return 0;
    const inserted = await this.db
      .insert(users)
      .values(rows.map((r) => ({ externalId: r.email, name: r.name })))
      .onConflictDoNothing({ target: users.externalId })
      .returning({ id: users.id });
    return inserted.length;
  }

  async create(input: { externalId: string | null; name: string | null }): Promise<User> {
    try {
      const [row] = await this.db
        .insert(users)
        .values({ externalId: input.externalId, name: input.name })
        .returning();
      return toUser(row!);
    } catch (error) {
      // the same verified email raced in through another provider
      if (isUniqueViolation(error)) throw new DomainError('conflict', 'identity_exists');
      throw error;
    }
  }

  async addIdentity(userId: number, identity: VerifiedIdentity): Promise<void> {
    try {
      await this.db
        .insert(userIdentities)
        .values({ userId, provider: identity.provider, subject: identity.subject, email: identity.email, emailVerified: identity.email !== null && identity.emailVerified });
    } catch (error) {
      if (isUniqueViolation(error)) throw new DomainError('conflict', 'identity_exists');
      throw error;
    }
  }

  async touchIdentity(provider: Provider, subject: string, email: string | null, emailVerified: boolean, at: Date): Promise<void> {
    await this.db
      .update(userIdentities)
      .set({ lastLoginAt: at, ...(email ? { email, emailVerified } : {}) })
      .where(and(eq(userIdentities.provider, provider), eq(userIdentities.subject, subject)));
  }

  async identitiesOf(userId: number): Promise<LinkedIdentity[]> {
    const rows = await this.db
      .select({ provider: userIdentities.provider, email: userIdentities.email, emailVerified: userIdentities.emailVerified })
      .from(userIdentities)
      .where(eq(userIdentities.userId, userId))
      .orderBy(sql`${userIdentities.lastLoginAt} desc`);
    return rows.map((r) => ({ provider: r.provider as Provider, email: r.email, emailVerified: r.emailVerified }));
  }

  async setLocale(userId: number, locale: Locale): Promise<void> {
    await this.db.update(users).set({ locale }).where(eq(users.id, userId));
  }

  async setNickname(userId: number, nickname: string | null): Promise<void> {
    try {
      await this.db.update(users).set({ nickname }).where(eq(users.id, userId));
    } catch (error) {
      if (isUniqueViolation(error)) throw new DomainError('conflict', 'nickname_taken');
      throw error;
    }
  }

  async nicknamesOf(userIds: number[]): Promise<Map<number, string>> {
    if (userIds.length === 0) return new Map();
    const rows = await this.db
      .select({ id: users.id, nickname: users.nickname })
      .from(users)
      .where(and(inArray(users.id, userIds), sql`${users.nickname} is not null`));
    return new Map(rows.map((r) => [r.id, r.nickname!]));
  }

  async claimExternalId(userId: number, email: string): Promise<boolean> {
    try {
      const done = await this.db
        .update(users)
        .set({ externalId: email })
        .where(and(eq(users.id, userId), sql`${users.externalId} is null`))
        .returning({ id: users.id });
      return done.length > 0;
    } catch (error) {
      if (isUniqueViolation(error)) return false;
      throw error;
    }
  }

  async markOnboarded(userId: number, at: Date): Promise<void> {
    await this.db
      .update(users)
      .set({ onboardedAt: at })
      .where(and(eq(users.id, userId), sql`${users.onboardedAt} is null`));
  }

  async smokeTestAccounts(): Promise<number[]> {
    const rows = await this.db
      .select({ id: users.id })
      .from(users)
      .where(and(sql`lower(${users.externalId}) ~ '^smoke-[a-z0-9-]+@example\.com$'`, eq(users.status, 'active')))
      .orderBy(users.id);
    return rows.map((r) => r.id);
  }

  async anonymise(userId: number): Promise<void> {
    await this.db.delete(userIdentities).where(eq(userIdentities.userId, userId));
    await this.db
      .update(users)
      .set({ status: 'deleted', externalId: null, name: null })
      .where(eq(users.id, userId));
  }

  async absorb(fromUserId: number, intoUserId: number): Promise<void> {
    const [from] = await this.db.select().from(users).where(eq(users.id, fromUserId)).for('update');
    const [into] = await this.db.select().from(users).where(eq(users.id, intoUserId)).for('update');
    if (!from || !into) throw new DomainError('not_found', 'merge_not_found');
    await this.db.update(userIdentities).set({ userId: intoUserId }).where(eq(userIdentities.userId, fromUserId));
    // the unique columns leave the old row first, then land on the keeper
    await this.db.update(users).set({ status: 'merged', externalId: null, nickname: null, name: null }).where(eq(users.id, fromUserId));
    await this.db.update(users).set({
      externalId: into.externalId ?? from.externalId,
      // a name the person chose wins over a default one
      nickname: into.nickname && !isDefaultNickname(into.nickname) ? into.nickname : (from.nickname && !isDefaultNickname(from.nickname) ? from.nickname : into.nickname ?? from.nickname),
      name: into.name ?? from.name,
      onboardedAt: [into.onboardedAt, from.onboardedAt].filter((d): d is Date => d !== null).sort((a, b) => a.getTime() - b.getTime())[0] ?? null,
    }).where(eq(users.id, intoUserId));
  }

  async isWalletOnly(userId: number): Promise<boolean> {
    const [row] = await this.db.select({ externalId: users.externalId }).from(users).where(eq(users.id, userId));
    if (!row || row.externalId) return false;
    const others = await this.db.select({ provider: userIdentities.provider }).from(userIdentities)
      .where(and(eq(userIdentities.userId, userId), ne(userIdentities.provider, 'wallet')));
    return others.length === 0;
  }
}
