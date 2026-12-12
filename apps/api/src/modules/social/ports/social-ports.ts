export type RequirementKind = 'telegram_join' | 'x_follow';
export type Provider = 'telegram' | 'x';
export interface Requirement { id: number; campaignId: number; kind: RequirementKind; target: string }

export interface SocialRepository {
  requirements(campaignId: number): Promise<Requirement[]>;
  addRequirement(campaignId: number, kind: RequirementKind, target: string): Promise<Requirement>;
  removeRequirement(campaignId: number, id: number): Promise<boolean>;
  link(userId: number, provider: Provider): Promise<string | null>;
  /** The linked account and how it is shown to its owner (Telegram: "@username" or their name; null when not known yet). */
  linkWithLabel(userId: number, provider: Provider): Promise<{ externalId: string; label: string | null } | null>;
  setLabel(userId: number, provider: Provider, label: string): Promise<void>;
  /**
   * 'taken' when that external account is already linked to someone else. `subject` is the provider's permanent id
   * when `externalId` is a name that can change (X: the numeric user id beside the username).
   */
  upsertLink(userId: number, provider: Provider, externalId: string, subject?: string | null, label?: string | null): Promise<'ok' | 'taken'>;
  /** Removes the link and any half-finished linking for that provider. */
  unlink(userId: number, provider: Provider): Promise<void>;
  /** One open challenge per person and provider; a new one replaces the old. */
  createChallenge(userId: number, provider: Provider, code: string, payload: string | null, ttlMinutes: number): Promise<void>;
  findChallengeByCode(code: string, provider: Provider): Promise<{ userId: number; code: string; payload: string | null } | null>;
  findChallengeOf(userId: number, provider: Provider): Promise<{ code: string; payload: string | null } | null>;
  /** Removes the challenge only if it still holds this code: true for exactly one caller, so a code works once. */
  consumeChallenge(userId: number, provider: Provider, code: string): Promise<boolean>;
  setChallengePayload(userId: number, provider: Provider, payload: string): Promise<void>;
  dropChallenge(userId: number, provider: Provider): Promise<void>;
  checks(userId: number, campaignId: number): Promise<Map<number, boolean>>;
  saveChecks(userId: number, results: { requirementId: number; ok: boolean }[]): Promise<void>;
  isWinner(userId: number, campaignId: number): Promise<boolean>;
  deleteForUser(userId: number): Promise<void>;
  /** Merging accounts: what the old account holds becomes the keeper's. */
  moveAccount(fromUserId: number, intoUserId: number): Promise<void>;
}

export interface TelegramApi {
  configured(): boolean;
  botUsername(): string | null;
  isMember(channel: string, telegramUserId: string): Promise<boolean>;
  send(chatId: string, text: string): Promise<void>;
  /** "@username", or the name when the account has no username; null when Telegram does not say. */
  displayName(telegramUserId: string): Promise<string | null>;
  setWebhook(url: string): Promise<void>;
}

export interface XApi {
  configured(): boolean;
  follows(username: string, target: string): Promise<boolean>;
}

/** Who approved on X's consent screen. */
export interface XIdentity { id: string; username: string }

/** A request token from X: the token goes to the browser, the secret stays with us until the callback. */
export interface XRequestToken { token: string; secret: string }

/** X's own OAuth 1.0a endpoints ("Sign in with X"), signed with the app's consumer key and secret. */
export interface XOAuth {
  /** `oauth/request_token` with this callback; throws when X refuses or does not confirm the callback. */
  requestToken(callbackUrl: string): Promise<XRequestToken>;
  /**
   * `oauth/access_token`: trades the verifier for who approved. The access token in the same answer is dropped on
   * the spot, never stored or logged. Throws when X refuses the verifier or does not answer.
   */
  identify(requestToken: XRequestToken, verifier: string): Promise<XIdentity>;
}

export const SOCIAL_REPOSITORY = Symbol('SocialRepository');
export const TELEGRAM_API = Symbol('TelegramApi');
export const X_API = Symbol('XApi');
export const X_OAUTH = Symbol('XOAuth');
