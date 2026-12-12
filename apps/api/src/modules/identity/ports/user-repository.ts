import type { LinkedIdentity, Locale, Provider, User, VerifiedIdentity } from '../domain/user.js';

export interface UserRepository {
  findById(id: number): Promise<User | null>;
  /** Active accounts the smoke test opened (smoke-<run>-<n>@example.com through the dev sign-in). */
  smokeTestAccounts(): Promise<number[]>;
  findByIdentity(provider: Provider, subject: string): Promise<User | null>;
  /** A legacy (pre-app) user whose external id is this email, if one exists and is not taken over yet. */
  findLegacyByEmail(email: string): Promise<User | null>;
  /** Which of these emails already belong to an account (legacy row or a signed-up person). */
  existingEmails(emails: string[]): Promise<Set<string>>;
  /** Live accounts keyed by email (lowercase): imported ones and those that signed up with a verified email. */
  idsByEmail(emails: string[]): Promise<Map<string, number>>;
  /** Adds legacy users that are not there yet (matched by email, ignoring case); returns how many were new. */
  importLegacy(rows: { email: string; name: string | null }[]): Promise<number>;
  create(input: { externalId: string | null; name: string | null }): Promise<User>;
  /** Throws DomainError('conflict', 'identity_exists') when another request linked it first. */
  addIdentity(userId: number, identity: VerifiedIdentity): Promise<void>;
  touchIdentity(provider: Provider, subject: string, email: string | null, emailVerified: boolean, at: Date): Promise<void>;
  identitiesOf(userId: number): Promise<LinkedIdentity[]>;
  setLocale(userId: number, locale: Locale): Promise<void>;
  /** Throws DomainError('conflict', 'nickname_taken') when someone has it (ignoring case). */
  setNickname(userId: number, nickname: string | null): Promise<void>;
  nicknamesOf(userIds: number[]): Promise<Map<number, string>>;
  /** Gives the account its email as external id when it has none and nobody else does; false when not set. */
  claimExternalId(userId: number, email: string): Promise<boolean>;
  /** Idempotent: keeps the first completion time. */
  markOnboarded(userId: number, at: Date): Promise<void>;
  /** Strips everything that identifies the person; the row stays so results that point at it keep their integrity. */
  anonymise(userId: number): Promise<void>;
  /** Moves the identities, the legacy email and what the keeper lacks (name, nickname, intro done) onto the keeper; the other row becomes 'merged'. */
  absorb(fromUserId: number, intoUserId: number): Promise<void>;
  /** True when the account has signed in only with wallets: no email, Google, Apple or legacy email. */
  isWalletOnly(userId: number): Promise<boolean>;
}

export const USER_REPOSITORY = Symbol('UserRepository');
