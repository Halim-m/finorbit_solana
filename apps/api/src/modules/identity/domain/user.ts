export type Provider = 'google' | 'apple' | 'email' | 'wallet' | 'dev' | 'admin';
export type Locale = 'tr' | 'en';
export type UserStatus = 'active' | 'banned' | 'deleted' | 'merged';

export interface User {
  id: number;
  name: string | null;
  nickname: string | null;
  locale: Locale;
  status: UserStatus;
  onboardedAt: Date | null;
}

export interface LinkedIdentity {
  provider: Provider;
  email: string | null;
  /** The provider said this address belongs to the person (a code, or a token with email_verified). */
  emailVerified: boolean;
}

/** What a provider vouched for after its token was verified. */
export interface VerifiedIdentity {
  provider: Provider;
  subject: string;
  email: string | null;
  emailVerified: boolean;
  name: string | null;
}

/** A refresh token replaced less than this long ago may be presented again (two refreshes racing on app resume). */
export const REFRESH_GRACE_MS = 10_000;
