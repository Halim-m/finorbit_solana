import { Inject, Injectable, Logger } from '@nestjs/common';
import { ENV, type Env } from '../../../shared/config/env.js';
import { DomainError } from '../../../shared/kernel/domain-error.js';
import { oauthHeader, parseAccessToken, parseRequestToken, X_ACCESS_TOKEN_URL, X_REQUEST_TOKEN_URL } from '../domain/x-oauth.js';
import { telegramLabel } from '../domain/telegram.js';
import type { TelegramApi, XApi, XIdentity, XOAuth, XRequestToken } from '../ports/social-ports.js';

const unavailable = () => new DomainError('unavailable', 'provider_unavailable');

/**
 * What X said when it refused: the status and its error text (first 200 characters). The OAuth endpoints answer
 * errors as JSON (`{"errors":[{"message":…}]}`), XML or plain text; none of them carries a token or secret.
 */
async function xRefusal(res: Response): Promise<string> {
  let text = '';
  try {
    text = await res.text();
    const b = JSON.parse(text) as { errors?: { code?: unknown; message?: unknown }[]; error?: unknown; detail?: unknown };
    const e = b.errors?.[0];
    text = e ? `code=${String(e.code)} ${String(e.message)}` : String(b.error ?? b.detail ?? text);
  } catch {
    /* not JSON: the text as it came */
  }
  return `${res.status} ${text.replace(/\s+/g, ' ').slice(0, 200)}`.trim();
}

/** Telegram's Bot API. The bot must be an admin of the channel to see who is in it. */
@Injectable()
export class TelegramBotApi implements TelegramApi {
  constructor(@Inject(ENV) private readonly env: Env) {}

  configured() {
    return !!(this.env.TELEGRAM_BOT_TOKEN && this.env.TELEGRAM_BOT_USERNAME);
  }

  botUsername() {
    return this.env.TELEGRAM_BOT_USERNAME?.replace(/^@/, '') ?? null;
  }

  private async call(method: string, body: Record<string, unknown>): Promise<{ ok: boolean; result?: unknown }> {
    if (!this.env.TELEGRAM_BOT_TOKEN) throw unavailable();
    const res = await fetch(`https://api.telegram.org/bot${this.env.TELEGRAM_BOT_TOKEN}/${method}`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(8000),
    });
    return (await res.json()) as { ok: boolean; result?: unknown };
  }

  async isMember(channel: string, telegramUserId: string) {
    const r = await this.call('getChatMember', { chat_id: `@${channel.replace(/^@/, '')}`, user_id: Number(telegramUserId) });
    if (!r.ok) return false;
    const m = r.result as { status?: string; is_member?: boolean };
    return m.status === 'creator' || m.status === 'administrator' || m.status === 'member' || (m.status === 'restricted' && m.is_member === true);
  }

  async displayName(telegramUserId: string) {
    // works for anyone who has started the bot, which every linked account has
    const r = await this.call('getChat', { chat_id: Number(telegramUserId) }).catch(() => null);
    return r?.ok ? telegramLabel(r.result as Parameters<typeof telegramLabel>[0]) : null;
  }

  async send(chatId: string, text: string) {
    await this.call('sendMessage', { chat_id: chatId, text }).catch(() => undefined);
  }

  async setWebhook(url: string) {
    // messages sent while no webhook was set are stale (their link codes are long expired): drop them
    const r = await this.call('setWebhook', { url, secret_token: this.env.TELEGRAM_WEBHOOK_SECRET, allowed_updates: ['message'], drop_pending_updates: true });
    if (!r.ok) throw new DomainError('unavailable', 'webhook_failed');
  }
}

/**
 * twitterapi.io. The response shapes below follow its public docs and are read defensively;
 * they are to be confirmed once with a real key (see BEKLEYENLER.md).
 */
@Injectable()
export class TwitterApiIo implements XApi {
  constructor(@Inject(ENV) private readonly env: Env) {}

  configured() {
    return !!this.env.TWITTERAPI_KEY;
  }

  private async get(path: string, params: Record<string, string>): Promise<Record<string, unknown>> {
    if (!this.env.TWITTERAPI_KEY) throw unavailable();
    const res = await fetch(`https://api.twitterapi.io${path}?${new URLSearchParams(params)}`, { headers: { 'x-api-key': this.env.TWITTERAPI_KEY }, signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw unavailable();
    return (await res.json()) as Record<string, unknown>;
  }

  async follows(username: string, target: string) {
    const body = await this.get('/twitter/user/check_follow_relationship', { source_user_name: username, target_user_name: target });
    const data = body['data'] as { following?: boolean } | undefined;
    return data?.following === true;
  }
}

/**
 * X's OAuth 1.0a endpoints, signed with the app's consumer key and secret (HMAC-SHA1). Only the request token's
 * secret leaves this class, to come back at the callback; the access token and its secret from the last step are
 * never kept, returned or logged.
 */
/**
 * Asks X for read access only, whatever the app's own setting says: the consent screen then lists no posting,
 * following or profile changes. Linking only needs who approved; the access token is dropped at once anyway.
 */
const X_READ_ONLY = { x_auth_access_type: 'read' };

@Injectable()
export class XOAuthClient implements XOAuth {
  private readonly logger = new Logger('XOAuth');

  constructor(@Inject(ENV) private readonly env: Env) {}

  private async post(url: string, what: string, sign: { oauth: Record<string, string>; token?: XRequestToken; query?: Record<string, string> }): Promise<string> {
    const { X_API_KEY: key, X_API_SECRET: secret } = this.env;
    if (!key || !secret) throw unavailable();
    const authorization = oauthHeader({
      method: 'POST', url, consumerKey: key, consumerSecret: secret, oauth: sign.oauth, params: Object.entries(sign.query ?? {}),
      ...(sign.token ? { token: sign.token.token, tokenSecret: sign.token.secret } : {}),
    });
    const res = await fetch(sign.query ? `${url}?${new URLSearchParams(sign.query)}` : url, { method: 'POST', headers: { authorization }, signal: AbortSignal.timeout(5000) });
    if (!res.ok) {
      this.logger.warn(`X ${what} refused: ${await xRefusal(res)}`);
      throw unavailable();
    }
    return res.text();
  }

  async requestToken(callbackUrl: string): Promise<XRequestToken> {
    const token = parseRequestToken(await this.post(X_REQUEST_TOKEN_URL, 'request_token', { oauth: { oauth_callback: callbackUrl }, query: X_READ_ONLY }));
    if (!token) {
      this.logger.warn('X request_token answered without a confirmed callback');
      throw unavailable();
    }
    return token;
  }

  async identify(requestToken: XRequestToken, verifier: string): Promise<XIdentity> {
    const who = parseAccessToken(await this.post(X_ACCESS_TOKEN_URL, 'access_token', { oauth: { oauth_verifier: verifier }, token: requestToken }));
    if (!who) {
      this.logger.warn('X access_token answered without a user id and screen name');
      throw unavailable();
    }
    return who;
  }
}
