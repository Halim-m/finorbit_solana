import { describe, expect, it } from 'vitest';
import { DomainError } from '../../../shared/kernel/domain-error.js';
import type { Env } from '../../../shared/config/env.js';
import { RandomRefreshTokenCodec } from '../infrastructure/jose-token-services.js';
import type { RefreshTokenRepository, StoredRefreshToken } from '../ports/refresh-token-repository.js';
import type { User } from '../domain/user.js';
import { IssueSession } from './issue-session.js';
import { RefreshSession } from './refresh-session.js';

class MemoryRefreshTokens implements RefreshTokenRepository {
  rows: (StoredRefreshToken & { hash: string })[] = [];
  private seq = 0;

  async insert(t: { userId: number; tokenHash: string; familyId: string; expiresAt: Date }) {
    this.rows.push({ id: ++this.seq, hash: t.tokenHash, userId: t.userId, familyId: t.familyId, expiresAt: t.expiresAt, revokedAt: null, rotatedAt: null, graceUsedAt: null });
  }
  async findByHashForUpdate(hash: string) {
    return this.rows.find((r) => r.hash === hash) ?? null;
  }
  async markRotated(id: number, at: Date) {
    this.rows.find((r) => r.id === id)!.rotatedAt = at;
  }
  async markGraceUsed(id: number, at: Date) {
    this.rows.find((r) => r.id === id)!.graceUsedAt = at;
  }
  async revokeFamily(familyId: string, at: Date) {
    for (const r of this.rows) if (r.familyId === familyId && !r.revokedAt) r.revokedAt = at;
  }
  async deleteForUser() {}
  async revokeAllForUser(userId: number, at: Date) {
    for (const r of this.rows) if (r.userId === userId && !r.revokedAt) r.revokedAt = at;
  }
}

function setup(user: Partial<User> = {}) {
  const clock = { time: new Date('2026-01-01T00:00:00Z'), now() { return this.time; } };
  const tokens = new MemoryRefreshTokens();
  const codec = new RandomRefreshTokenCodec();
  const env = { REFRESH_TTL_DAYS: 30, ACCESS_TTL_SECONDS: 900 } as Env;
  const signer = { sign: async (id: number) => `access-${id}`, verify: async () => 1 };
  const issue = new IssueSession(env, clock, signer, codec, tokens);
  const users = {
    findById: async (id: number): Promise<User> => ({ id, name: null, nickname: null, locale: 'tr', status: 'active', onboardedAt: null, ...user }),
  };
  const transactor = { run: <T>(work: () => Promise<T>) => work() };
  const refresh = new RefreshSession(tokens, codec, users as never, transactor, clock, issue);
  return { clock, tokens, issue, refresh };
}

describe('RefreshSession', () => {
  it('replaces the token and keeps the family', async () => {
    const { issue, refresh, tokens } = setup();
    const first = await issue.execute(7);
    const second = await refresh.execute(first.refreshToken);
    expect(second.refreshToken).not.toBe(first.refreshToken);
    expect(new Set(tokens.rows.map((r) => r.familyId)).size).toBe(1);
  });

  it('tolerates the old token for a few seconds (two refreshes racing on app resume)', async () => {
    const { issue, refresh, clock } = setup();
    const first = await issue.execute(7);
    await refresh.execute(first.refreshToken);
    clock.time = new Date(clock.time.getTime() + 5_000);
    await expect(refresh.execute(first.refreshToken)).resolves.toMatchObject({ tokenType: 'bearer' });
  });

  it('tolerates it once only: a second use inside the window is a copy, and the whole family goes', async () => {
    const { issue, refresh, clock } = setup();
    const first = await issue.execute(7);
    const winner = await refresh.execute(first.refreshToken);
    clock.time = new Date(clock.time.getTime() + 2_000);
    const racer = await refresh.execute(first.refreshToken);
    clock.time = new Date(clock.time.getTime() + 2_000);
    await expect(refresh.execute(first.refreshToken)).rejects.toMatchObject({ code: 'invalid_refresh_token' });
    // nobody keeps a parallel chain: both successors died with the family
    await expect(refresh.execute(winner.refreshToken)).rejects.toMatchObject({ code: 'invalid_refresh_token' });
    await expect(refresh.execute(racer.refreshToken)).rejects.toMatchObject({ code: 'invalid_refresh_token' });
  });

  it('treats a later replay as theft and revokes the whole family', async () => {
    const { issue, refresh, clock } = setup();
    const first = await issue.execute(7);
    const second = await refresh.execute(first.refreshToken);
    clock.time = new Date(clock.time.getTime() + 60_000);
    await expect(refresh.execute(first.refreshToken)).rejects.toMatchObject({ code: 'invalid_refresh_token' });
    await expect(refresh.execute(second.refreshToken)).rejects.toMatchObject({ code: 'invalid_refresh_token' });
  });

  it('refuses expired, unknown and banned-account tokens', async () => {
    const expired = setup();
    const token = await expired.issue.execute(7);
    expired.clock.time = new Date(expired.clock.time.getTime() + 31 * 86_400_000);
    await expect(expired.refresh.execute(token.refreshToken)).rejects.toBeInstanceOf(DomainError);
    await expect(setup().refresh.execute('nope')).rejects.toMatchObject({ code: 'invalid_refresh_token' });
    const banned = setup({ status: 'banned' });
    const t = await banned.issue.execute(7);
    await expect(banned.refresh.execute(t.refreshToken)).rejects.toMatchObject({ code: 'invalid_refresh_token' });
  });
});
