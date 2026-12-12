import { createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { Inject, Injectable, Logger, OnApplicationBootstrap, OnModuleInit } from '@nestjs/common';
import type { RequirementAdminList, RequirementInput, SocialState, StepsView, XStartBody } from '@finscope/contracts';
import { ENV, type Env } from '../../../shared/config/env.js';
import { DomainError } from '../../../shared/kernel/domain-error.js';
import { EVENT_BUS, type EventBus } from '../../../shared/kernel/events.js';
import { appReturnUrl, authenticateUrl, challengeCode, isAppPath, readCallback, sameSecret, type XCallbackQuery, type XLinkFailure } from '../domain/x-oauth.js';
import { telegramLabel } from '../domain/telegram.js';
import {
  SOCIAL_REPOSITORY, TELEGRAM_API, X_API, X_OAUTH,
  type Provider, type Requirement, type SocialRepository, type TelegramApi, type XApi, type XIdentity, type XOAuth,
} from '../ports/social-ports.js';

const handle = (s: string) => s.trim().replace(/^@/, '');
/** What an open X challenge holds: the request token and its secret, and the web app page to return to. */
interface PendingX { t: string; s: string; r: string | null }

/** What rewards ask: does the campaign have steps to finish before payment, and does this winner still pass them? */
@Injectable()
export class Requirements {
  constructor(
    @Inject(SOCIAL_REPOSITORY) private readonly repo: SocialRepository,
    @Inject(TELEGRAM_API) private readonly telegram: TelegramApi,
    @Inject(X_API) private readonly x: XApi,
  ) {}

  async hasFor(campaignId: number): Promise<boolean> {
    return (await this.repo.requirements(campaignId)).length > 0;
  }

  /** Asks Telegram and X now, step by step; `unavailable` when a provider could not answer. */
  async check(userId: number, reqs: Requirement[]): Promise<{ results: { requirementId: number; ok: boolean }[]; unavailable: boolean }> {
    const [tg, x] = await Promise.all([this.repo.link(userId, 'telegram'), this.repo.link(userId, 'x')]);
    const results: { requirementId: number; ok: boolean }[] = [];
    let unavailable = false;
    for (const r of reqs) {
      const provider = r.kind === 'telegram_join' ? this.telegram : this.x;
      const linked = r.kind === 'telegram_join' ? tg : x;
      if (!provider.configured()) { unavailable = true; continue; }
      if (!linked) { results.push({ requirementId: r.id, ok: false }); continue; }
      try {
        const ok = r.kind === 'telegram_join' ? await this.telegram.isMember(r.target, linked) : await this.x.follows(linked, r.target);
        results.push({ requirementId: r.id, ok });
      } catch {
        unavailable = true;
      }
    }
    return { results, unavailable };
  }

  /**
   * Right before the payout is fixed: does the winner still pass every step? Joining and leaving again (or
   * following and unfollowing) after verifying does not keep a reward.
   */
  async recheck(campaignId: number, userId: number): Promise<'ok' | 'failed' | 'unavailable'> {
    const reqs = await this.repo.requirements(campaignId);
    if (reqs.length === 0) return 'ok';
    const { results, unavailable } = await this.check(userId, reqs);
    await this.repo.saveChecks(userId, results);
    if (results.some((r) => !r.ok)) return 'failed';
    if (unavailable || results.length < reqs.length) return 'unavailable';
    return 'ok';
  }
}

@Injectable()
export class Social implements OnModuleInit, OnApplicationBootstrap {
  private readonly logger = new Logger('Social');

  constructor(
    @Inject(SOCIAL_REPOSITORY) private readonly repo: SocialRepository,
    @Inject(TELEGRAM_API) private readonly telegram: TelegramApi,
    @Inject(X_API) private readonly x: XApi,
    @Inject(X_OAUTH) private readonly xOAuth: XOAuth,
    @Inject(EVENT_BUS) private readonly events: EventBus,
    @Inject(ENV) private readonly env: Env,
    private readonly requirements: Requirements,
  ) {}

  /** The bot's webhook is (re)registered at every start, so no one has to remember a button for Telegram to reach us. */
  onApplicationBootstrap(): void {
    if (!this.telegram.configured() || !this.env.TELEGRAM_WEBHOOK_SECRET) return;
    void this.registerWebhook().then(
      () => this.logger.log('Telegram webhook registered'),
      (error: unknown) => this.logger.warn(`Telegram webhook not registered: ${error instanceof Error ? error.message : String(error)}`),
    );
  }

  onModuleInit(): void {
    this.events.on('account.deleted', ({ userId }) => this.repo.deleteForUser(userId));
    this.events.on('account.merged', ({ fromUserId, intoUserId }) => this.repo.moveAccount(fromUserId, intoUserId));
  }

  async state(userId: number): Promise<SocialState> {
    const [tg, x] = await Promise.all([this.repo.linkWithLabel(userId, 'telegram'), this.repo.link(userId, 'x')]);
    return { telegram: tg !== null, telegramName: tg ? await this.telegramName(userId, tg) : null, x, providers: { telegram: this.telegram.configured(), x: this.xAvailable() } };
  }

  /** Links made before names were kept learn theirs the first time they are shown (Telegram's getChat). */
  private async telegramName(userId: number, link: { externalId: string; label: string | null }): Promise<string | null> {
    if (link.label !== null || !this.telegram.configured()) return link.label;
    const label = await this.telegram.displayName(link.externalId).catch(() => null);
    if (label) await this.repo.setLabel(userId, 'telegram', label);
    return label;
  }

  async telegramStart(userId: number): Promise<{ url: string }> {
    const bot = this.telegram.botUsername();
    if (!this.telegram.configured() || !bot) throw new DomainError('unavailable', 'provider_unavailable');
    const code = randomBytes(9).toString('base64url');
    await this.repo.createChallenge(userId, 'telegram', code, null, 30);
    return { url: `https://t.me/${bot}?start=${code}` };
  }

  /**
   * The bot received "/start CODE". The Telegram user who sent it is not linked yet: they are sent a six-digit code,
   * and only the account owner typing that code into the app links them. Otherwise anyone could hand their own link to
   * a channel member ("tap to get access") and borrow that member's membership for their reward steps.
   */
  async telegramUpdate(secret: string | undefined, update: { message?: { text?: string; chat?: { id?: number }; from?: { id?: number; username?: string; first_name?: string; last_name?: string } } }): Promise<void> {
    if (!this.env.TELEGRAM_WEBHOOK_SECRET || secret !== this.env.TELEGRAM_WEBHOOK_SECRET) throw new DomainError('forbidden', 'bad_webhook_secret');
    const text = update.message?.text ?? '';
    const from = update.message?.from?.id;
    const chat = update.message?.chat?.id;
    const code = /^\/start\s+([\w-]{8,40})$/.exec(text.trim())?.[1];
    if (!from || !chat) return;
    if (!code) {
      // someone opened the bot by hand: the link only works from the app's button, which carries a one-time code
      if (/^\/start\b/.test(text.trim())) {
        await this.telegram.send(String(chat), 'Telegram hesabını bağlamak için Finorbit uygulamasında Ayarlar → Bağlı hesaplar → "Telegram\'ı bağla"ya bas; bu bot seni oradan gelen bağlantıyla tanır.\n\nTo link your Telegram account, press "Link Telegram" in Finorbit under Settings → Connected accounts.');
      }
      return;
    }
    const challenge = await this.repo.findChallengeByCode(code, 'telegram');
    if (!challenge) {
      await this.telegram.send(String(chat), 'Bu bağlantının süresi dolmuş. Uygulamadan yeniden iste. / This link expired; ask for a new one in the app.');
      return;
    }
    const confirm = String(randomInt(0, 1_000_000)).padStart(6, '0');
    await this.repo.setChallengePayload(challenge.userId, 'telegram', JSON.stringify({ tg: String(from), n: telegramLabel(update.message?.from), h: this.codeHash(challenge.userId, confirm), tries: 0 }));
    await this.telegram.send(String(chat), `Finorbit onay kodun: ${confirm}\nBağlamayı uygulamada sen başlattıysan bu kodu orada yaz. Kodu kimseye verme; başlatmadıysan bu mesajı yok say.\n\nYour Finorbit code: ${confirm}. Type it in the app only if you started this yourself; never share it.`);
  }

  /** The account owner types the code the bot sent: that Telegram account becomes theirs. */
  async telegramConfirm(userId: number, code: string): Promise<SocialState> {
    const challenge = await this.repo.findChallengeOf(userId, 'telegram');
    const pending = challenge?.payload ? (JSON.parse(challenge.payload) as { tg: string; n?: string | null; h: string; tries: number }) : null;
    if (!pending) throw new DomainError('conflict', 'no_open_challenge');
    const given = Buffer.from(this.codeHash(userId, code));
    if (!timingSafeEqual(given, Buffer.from(pending.h))) {
      // five tries per code, then the link has to be started again
      if (pending.tries + 1 >= 5) await this.repo.dropChallenge(userId, 'telegram');
      else await this.repo.setChallengePayload(userId, 'telegram', JSON.stringify({ ...pending, tries: pending.tries + 1 }));
      throw new DomainError('invalid', 'invalid_code');
    }
    await this.repo.dropChallenge(userId, 'telegram');
    if ((await this.repo.upsertLink(userId, 'telegram', pending.tg, null, pending.n ?? null)) === 'taken') throw new DomainError('conflict', 'social_account_taken');
    return this.state(userId);
  }

  private codeHash(userId: number, code: string): string {
    return createHmac('sha256', this.env.APP_JWT_SECRET).update(`telegram|${userId}|${code}`).digest('hex');
  }

  /** X linking works when the X app is set up (to link) and twitterapi.io is too (to check follows). */
  private xAvailable(): boolean {
    return !!(this.env.X_API_KEY && this.env.X_API_SECRET) && this.x.configured();
  }

  private xRedirectUri(): string {
    return this.env.X_REDIRECT_URI ?? `${this.env.PUBLIC_API_URL.replace(/\/$/, '')}/social/x/callback`;
  }

  /**
   * "Sign in with X", step one: X hands out a request token for our callback, and the browser goes to X with it. The
   * token, its secret and the page to come back to wait here for ten minutes, bound to the account.
   */
  async xStart(userId: number, body: XStartBody = {}): Promise<{ url: string }> {
    if (!this.xAvailable()) throw new DomainError('unavailable', 'provider_unavailable');
    let token: { token: string; secret: string };
    try {
      token = await this.xOAuth.requestToken(this.xRedirectUri());
    } catch (error) {
      if (!(error instanceof DomainError)) this.logger.warn(`X request token failed: ${error instanceof Error ? error.message : String(error)}`);
      throw new DomainError('unavailable', 'provider_unavailable');
    }
    const pending: PendingX = { t: token.token, s: token.secret, r: body.returnTo && isAppPath(body.returnTo) ? body.returnTo : null };
    await this.repo.createChallenge(userId, 'x', challengeCode(token.token), JSON.stringify(pending), 10);
    return { url: authenticateUrl(token.token) };
  }

  /**
   * Step two: X sent the browser back. The request token names the open challenge it was issued for (once, within ten
   * minutes); the verifier is traded for who approved. Always answers with where the browser goes next: the page of
   * the web app the link was started from.
   */
  async xCallback(query: XCallbackQuery): Promise<string> {
    const callback = readCallback(query);
    const found = callback.token === null ? null : await this.takeXChallenge(callback.token);
    const outcome = callback.kind === 'denied' ? 'denied' : await this.xFinish(found, callback.kind === 'approved' ? callback.verifier : null);
    return appReturnUrl(this.env.APP_URL, found?.pending.r ?? null, outcome === 'linked' ? { ok: true } : { ok: false, reason: outcome });
  }

  private async xFinish(found: { userId: number; pending: PendingX } | null, verifier: string | null): Promise<'linked' | XLinkFailure> {
    if (found === null) return 'expired';
    if (verifier === null || !this.xAvailable()) return 'provider_error';
    let who: XIdentity;
    try {
      who = await this.xOAuth.identify({ token: found.pending.t, secret: found.pending.s }, verifier);
    } catch (error) {
      if (!(error instanceof DomainError)) this.logger.warn(`X sign-in failed: ${error instanceof Error ? error.message : String(error)}`);
      return 'provider_error';
    }
    const taken = (await this.repo.upsertLink(found.userId, 'x', who.username.toLowerCase(), who.id)) === 'taken';
    return taken ? 'taken' : 'linked';
  }

  /** The open X challenge issued with this request token; it is used up the moment it matches. */
  private async takeXChallenge(requestToken: string): Promise<{ userId: number; pending: PendingX } | null> {
    const code = challengeCode(requestToken);
    const open = await this.repo.findChallengeByCode(code, 'x');
    if (!open?.payload || !sameSecret(open.code, code)) return null;
    let pending: PendingX;
    try {
      const p = JSON.parse(open.payload) as Partial<PendingX>;
      if (typeof p.t !== 'string' || typeof p.s !== 'string' || !sameSecret(p.t, requestToken)) return null;
      pending = { t: p.t, s: p.s, r: typeof p.r === 'string' ? p.r : null };
    } catch {
      return null;
    }
    // a second callback with the same token (a replay, a double click) loses this race and reads as expired
    if (!(await this.repo.consumeChallenge(open.userId, 'x', open.code))) return null;
    return { userId: open.userId, pending };
  }

  /** Removes the person's Telegram or X link. Steps already checked stay as they were; the payout recheck asks again. */
  async unlink(userId: number, provider: Provider): Promise<SocialState> {
    await this.repo.unlink(userId, provider);
    return this.state(userId);
  }

  private async stepsFor(userId: number, campaignId: number, reqs: Requirement[]): Promise<StepsView> {
    const [checks, social] = await Promise.all([this.repo.checks(userId, campaignId), this.state(userId)]);
    const requirements = reqs.map((r) => ({ id: r.id, kind: r.kind, target: r.target, done: checks.get(r.id) === true }));
    const status = reqs.length === 0 ? 'none' : requirements.every((r) => r.done) ? 'verified' : 'pending';
    return { campaignId, status, requirements, social };
  }

  async steps(userId: number, campaignId: number): Promise<StepsView> {
    if (!(await this.repo.isWinner(userId, campaignId))) throw new DomainError('forbidden', 'not_a_winner');
    return this.stepsFor(userId, campaignId, await this.repo.requirements(campaignId));
  }

  /** Checks every step against Telegram and X; when all pass the reward becomes payable. */
  async verify(userId: number, campaignId: number): Promise<StepsView> {
    if (!(await this.repo.isWinner(userId, campaignId))) throw new DomainError('forbidden', 'not_a_winner');
    const reqs = await this.repo.requirements(campaignId);
    const { results, unavailable } = await this.requirements.check(userId, reqs);
    await this.repo.saveChecks(userId, results);
    const view = await this.stepsFor(userId, campaignId, reqs);
    if (view.status === 'verified') await this.events.emit('social.verified', { campaignId, userId });
    return unavailable && view.status !== 'verified' ? { ...view, status: 'unavailable' } : view;
  }

  async adminList(campaignId: number): Promise<RequirementAdminList> {
    return { requirements: (await this.repo.requirements(campaignId)).map((r) => ({ id: r.id, kind: r.kind, target: r.target })) };
  }

  async adminAdd(campaignId: number, input: RequirementInput) {
    const r = await this.repo.addRequirement(campaignId, input.kind, handle(input.target));
    await this.events.emit('social.requirements_changed', { campaignId, required: true });
    return { id: r.id, kind: r.kind, target: r.target };
  }

  async adminRemove(campaignId: number, id: number): Promise<void> {
    if (!(await this.repo.removeRequirement(campaignId, id))) throw new DomainError('not_found', 'requirement_not_found');
    await this.events.emit('social.requirements_changed', { campaignId, required: (await this.repo.requirements(campaignId)).length > 0 });
  }

  async registerWebhook(): Promise<void> {
    if (!this.telegram.configured() || !this.env.TELEGRAM_WEBHOOK_SECRET) throw new DomainError('unavailable', 'provider_unavailable');
    await this.telegram.setWebhook(`${this.env.PUBLIC_API_URL.replace(/\/$/, '')}/social/telegram/webhook`);
  }
}
