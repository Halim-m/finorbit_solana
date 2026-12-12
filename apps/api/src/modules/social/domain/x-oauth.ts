import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * "Sign in with X": OAuth 1.0a, three-legged (RFC 5849). Its last step answers with the user id and screen name, so
 * no v2 API call (which needs a paid X plan) is made. Every X endpoint hangs off this one base URL.
 */
export const X_OAUTH_BASE = 'https://api.x.com';
export const X_REQUEST_TOKEN_URL = `${X_OAUTH_BASE}/oauth/request_token`;
export const X_AUTHENTICATE_URL = `${X_OAUTH_BASE}/oauth/authenticate`;
export const X_ACCESS_TOKEN_URL = `${X_OAUTH_BASE}/oauth/access_token`;

/** Why linking X did not work, as the web app is told in `?x=error&reason=…`. */
export type XLinkFailure = 'denied' | 'expired' | 'taken' | 'provider_error';

// ---- OAuth 1.0a signing (RFC 5849 §3.4, HMAC-SHA1) ----

/** RFC 3986 percent-encoding: everything but A-Z a-z 0-9 - . _ ~ (encodeURIComponent leaves !'()* alone). */
export const percentEncode = (s: string): string =>
  encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

export type OAuthParam = readonly [name: string, value: string];

/** The signature base string: METHOD & encoded URL & encoded, sorted, normalized parameters (RFC 5849 §3.4.1). */
export function signatureBaseString(method: string, url: string, params: readonly OAuthParam[]): string {
  const normalized = params
    .map(([k, v]) => [percentEncode(k), percentEncode(v)] as const)
    .sort(([ak, av], [bk, bv]) => (ak < bk ? -1 : ak > bk ? 1 : av < bv ? -1 : av > bv ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join('&');
  return [method.toUpperCase(), percentEncode(url), percentEncode(normalized)].join('&');
}

/** HMAC-SHA1 of the base string, keyed with `consumer_secret&token_secret` (an empty token secret before there is a token). */
export const hmacSha1Signature = (baseString: string, consumerSecret: string, tokenSecret = ''): string =>
  createHmac('sha1', `${percentEncode(consumerSecret)}&${percentEncode(tokenSecret)}`).update(baseString).digest('base64');

export interface OAuthRequest {
  method: string;
  /** Without a query: query and form-body parameters go in `params`. */
  url: string;
  consumerKey: string;
  consumerSecret: string;
  token?: string;
  tokenSecret?: string;
  /** Extra protocol parameters for the header, such as `oauth_callback` or `oauth_verifier`. */
  oauth?: Record<string, string>;
  /** Query or form parameters that are signed but sent outside the header. */
  params?: readonly OAuthParam[];
  /** Fixed only in tests; otherwise 16 random bytes and the clock. */
  nonce?: string;
  timestamp?: number;
}

/** The `Authorization: OAuth …` header value for a request, signed with HMAC-SHA1. */
export function oauthHeader(r: OAuthRequest): string {
  const protocol: Record<string, string> = {
    ...r.oauth,
    oauth_consumer_key: r.consumerKey,
    oauth_nonce: r.nonce ?? randomBytes(16).toString('hex'),
    oauth_signature_method: 'HMAC-SHA1',
    oauth_timestamp: String(r.timestamp ?? Math.floor(Date.now() / 1000)),
    oauth_version: '1.0',
    ...(r.token === undefined ? {} : { oauth_token: r.token }),
  };
  const base = signatureBaseString(r.method, r.url, [...Object.entries(protocol), ...(r.params ?? [])]);
  protocol['oauth_signature'] = hmacSha1Signature(base, r.consumerSecret, r.tokenSecret);
  return `OAuth ${Object.keys(protocol).sort().map((k) => `${percentEncode(k)}="${percentEncode(protocol[k]!)}"`).join(', ')}`;
}

// ---- what X answers ----

const TOKEN = /^[\w.~-]{1,200}$/;

/** The request token from `oauth/request_token`, or null unless X confirmed the callback and sent a usable token. */
export function parseRequestToken(body: string): { token: string; secret: string } | null {
  const f = new URLSearchParams(body);
  const token = f.get('oauth_token') ?? '';
  const secret = f.get('oauth_token_secret') ?? '';
  if (f.get('oauth_callback_confirmed') !== 'true' || !TOKEN.test(token) || !TOKEN.test(secret)) return null;
  return { token, secret };
}

/** Who approved, from `oauth/access_token`; the access token and secret in the same answer are not read at all. */
export function parseAccessToken(body: string): { id: string; username: string } | null {
  const f = new URLSearchParams(body);
  const id = f.get('user_id') ?? '';
  const username = f.get('screen_name') ?? '';
  return /^\d{1,25}$/.test(id) && /^\w{1,50}$/.test(username) ? { id, username } : null;
}

/** What X put in the callback query; anything but a single string counts as missing. */
export interface XCallbackQuery { oauth_token?: string | undefined; oauth_verifier?: string | undefined; denied?: string | undefined }

/** The callback, read: the person said no (on that request token), approved, or it is not a callback we can use. */
export type XCallback = { kind: 'denied'; token: string | null } | { kind: 'approved'; token: string; verifier: string } | { kind: 'invalid'; token: string | null };

export function readCallback(q: XCallbackQuery): XCallback {
  const ok = (v: string | undefined) => (v !== undefined && TOKEN.test(v) ? v : null);
  if (q.denied !== undefined) return { kind: 'denied', token: ok(q.denied) };
  const token = ok(q.oauth_token);
  const verifier = ok(q.oauth_verifier);
  return token && verifier ? { kind: 'approved', token, verifier } : { kind: 'invalid', token };
}

/**
 * The request token is what ties the callback to the account that started it (it plays the old `state`). It is
 * looked up by its SHA-256, so neither the database nor its timing ever sees the token itself.
 */
export const challengeCode = (requestToken: string): string => `x1.${createHash('sha256').update(requestToken).digest('base64url')}`;

/** The browser on its way to X's "Authorize app" page. */
export const authenticateUrl = (requestToken: string): string => `${X_AUTHENTICATE_URL}?${new URLSearchParams({ oauth_token: requestToken })}`;

/** Constant-time equality for secrets; different lengths are simply unequal. */
export function sameSecret(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Where the browser lands when the start named no page (or one we would not send it to). */
export const DEFAULT_RETURN = '/account/';

/** A path inside the web app: starts with one "/", no "//" or "/\" (another host), only plain URL characters. */
export const isAppPath = (path: string): boolean => path.length <= 200 && /^\/(?![/\\])[\w\-./?=&%]*$/.test(path);

/**
 * Where the browser goes back to: a path of the configured web app, never a host that came with the request. The
 * outcome is added to the query (`x=linked`, or `x=error&reason=…`).
 */
export function appReturnUrl(appUrl: string, returnTo: string | null, outcome: { ok: true } | { ok: false; reason: XLinkFailure }): string {
  const origin = new URL(appUrl).origin;
  let url = new URL(returnTo && isAppPath(returnTo) ? returnTo : DEFAULT_RETURN, origin);
  if (url.origin !== origin) url = new URL(DEFAULT_RETURN, origin);
  url.hash = '';
  url.searchParams.delete('reason');
  url.searchParams.set('x', outcome.ok ? 'linked' : 'error');
  if (!outcome.ok) url.searchParams.set('reason', outcome.reason);
  return url.toString();
}
