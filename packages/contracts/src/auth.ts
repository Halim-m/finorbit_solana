import { z } from 'zod';

export const Locale = z.enum(['tr', 'en']);

export const GoogleSignInBody = z.object({ idToken: z.string().min(20).max(8192) });
export const AppleSignInBody = z.object({
  idToken: z.string().min(20).max(8192),
  // the raw nonce whose SHA-256 the app sent to Apple
  nonce: z.string().min(8).max(128),
  // Apple hands the name to the app once, on the first sign-in only
  name: z.string().max(120).optional(),
});
export const DevSignInBody = z.object({
  secret: z.string().min(24).max(200),
  email: z.email().max(200),
  name: z.string().max(120).optional(),
});
export const EmailRequestBody = z.object({ email: z.email().max(200), locale: Locale.optional(), captchaToken: z.string().max(4096).optional() });
export const EmailVerifyBody = z.object({ email: z.email().max(200), code: z.string().regex(/^\d{6}$/) });
export const LegacyImportBody = z.object({
  users: z.array(z.object({
    email: z.string().max(200),
    name: z.string().max(200).nullish(),
    /** The person's wallets in the old system; they count as linked to the account from the start. */
    wallets: z.array(z.string().max(100)).max(200).default([]),
  })).max(50_000),
  dryRun: z.boolean().default(true),
});
export const AdminSignInBody = z.object({ password: z.string().min(1).max(200) });
/** The refresh token in the body (mobile), or none when the browser carries it in the HttpOnly cookie (web). */
export const RefreshBody = z.object({ refreshToken: z.string().min(20).max(200).optional() });

export const Profile = z.object({
  id: z.number().int(),
  name: z.string().nullable(),
  nickname: z.string().nullable(),
  email: z.string().nullable(),
  providers: z.array(z.enum(['google', 'apple', 'email', 'wallet', 'dev', 'admin'])),
  locale: Locale,
  onboarded: z.boolean(),
});
export type Profile = z.infer<typeof Profile>;

export const TokenPair = z.object({
  accessToken: z.string(),
  /** Absent when the client asked for cookie transport (`X-Session-Transport: cookie`): then it is in an HttpOnly cookie. */
  refreshToken: z.string().optional(),
  tokenType: z.literal('bearer'),
  expiresIn: z.number().int(),
});
export type TokenPair = z.infer<typeof TokenPair>;

export const SessionResponse = TokenPair.extend({ user: Profile });
export type SessionResponse = z.infer<typeof SessionResponse>;

export const UpdateProfileBody = z.object({ locale: Locale.optional(), nickname: z.string().max(40).nullable().optional() });

export const UserStatusBody = z.object({ status: z.enum(['active', 'banned']) });

/** GET /admin/whoami: a full admin, or the jury's read-only console account. */
export const AdminWhoami = z.object({ role: z.enum(['admin', 'jury']) });
export type AdminWhoami = z.infer<typeof AdminWhoami>;
