import { z } from 'zod';

export const RequirementKind = z.enum(['telegram_join', 'x_follow']);
const Handle = z.string().trim().regex(/^@?[A-Za-z0-9_]{3,40}$/);

/** A step a winner completes before the reward is paid: join a Telegram channel, follow an X account. */
export const RequirementInput = z.object({ kind: RequirementKind, target: Handle });
export type RequirementInput = z.infer<typeof RequirementInput>;
export const RequirementAdmin = z.object({ id: z.number().int(), kind: RequirementKind, target: z.string() });
export const RequirementAdminList = z.object({ requirements: z.array(RequirementAdmin) });
export type RequirementAdminList = z.infer<typeof RequirementAdminList>;

export const SocialState = z.object({
  telegram: z.boolean(), // linked
  telegramName: z.string().nullable(), // the linked Telegram account as its owner knows it: "@username" or their name
  x: z.string().nullable(), // linked X username
  providers: z.object({ telegram: z.boolean(), x: z.boolean() }), // can we verify at all right now
});
export type SocialState = z.infer<typeof SocialState>;

export const TelegramStartResponse = z.object({ url: z.string() });
/** The code the bot sent to the Telegram account that opened the link; entering it in the app completes the link. */
export const TelegramConfirmBody = z.object({ code: z.string().regex(/^\d{6}$/) });
export type TelegramConfirmBody = z.infer<typeof TelegramConfirmBody>;
/**
 * Where in the web app the browser lands after X: a path of this app only ("/steps/?id=7"), never another site. The
 * API adds `x=linked` or `x=error&reason=…` to it. Default: the account page.
 */
export const AppReturnPath = z.string().max(200).regex(/^\/(?![/\\])[\w\-./?=&%]*$/);
export const XStartBody = z.object({ returnTo: AppReturnPath.optional() });
export type XStartBody = z.infer<typeof XStartBody>;
/** "Sign in with X": X's consent page. After it, X sends the browser to /social/x/callback and from there to the web app. */
export const XStartResponse = z.object({ url: z.string() });
/**
 * What X puts in the callback query (OAuth 1.0a): the request token and verifier once the person approved, or
 * `denied` (the request token) when they cancelled. Anything else in the query is ignored.
 */
export const XCallbackQuery = z.object({
  oauth_token: z.string().max(200).optional(),
  oauth_verifier: z.string().max(200).optional(),
  denied: z.string().max(200).optional(),
});
export type XCallbackQuery = z.infer<typeof XCallbackQuery>;

export const StepsView = z.object({
  campaignId: z.number().int(),
  status: z.enum(['none', 'pending', 'verified', 'unavailable']),
  requirements: z.array(z.object({ id: z.number().int(), kind: RequirementKind, target: z.string(), done: z.boolean() })),
  social: SocialState,
});
export type StepsView = z.infer<typeof StepsView>;
