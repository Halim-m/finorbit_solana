import { Body, Controller, Get, Param, ParseIntPipe, Post, Res } from '@nestjs/common';
import { SOLANA_CAIP2 } from '@finscope/chain';
import { ActionPostBody } from '@finscope/contracts';
import type { FastifyReply } from 'fastify';
import { Inject } from '@nestjs/common';
import { ENV, type Env } from '../../../shared/config/env.js';
import { RateLimit } from '../../../shared/http/rate-limit.guard.js';
import { DomainError } from '../../../shared/kernel/domain-error.js';
import { ClaimAction } from '../application/claim-action.js';

/** What a Blink shows for a refusal: Actions clients read `{ message }`. */
const MESSAGES: Record<string, string> = {
  no_reward: 'Bu cüzdana ait bir ödül yok · This wallet has no reward in this campaign',
  not_claimable_yet: 'Ödemeler henüz açılmadı · Claims are not open yet',
  already_claimed: 'Bu ödül zaten alındı · This reward was already claimed',
  claim_deadline_passed: 'Ödül alma süresi doldu · The claim period has ended',
  invalid_account: 'Geçersiz cüzdan adresi · Not a valid wallet address',
  payout_wallet_not_solana: 'Ödeme cüzdanı bir Solana cüzdanı değil · The payout wallet is not a Solana wallet',
  account_inactive: 'Bu hesap ödeme alamaz · This account cannot be paid',
  campaign_not_found: 'Kampanya bulunamadı · Campaign not found',
  claims_unavailable: 'Ödül alma şu an kapalı · Claims are unavailable right now',
  chain_unavailable: 'Solana şu an yanıt vermiyor, biraz sonra dene · Solana is not answering, try again shortly',
};
const STATUS: Record<string, number> = { not_found: 404, conflict: 409, invalid: 422, forbidden: 403, unavailable: 503, rate_limited: 429 };

/**
 * Solana Actions (solana.com/docs/advanced/actions). The CORS headers every Actions client needs (any origin) are set
 * for /actions* in create-app.ts. A Blink URL is `solana-action:<PUBLIC_API_URL>/actions/claim/<campaignId>`.
 */
@Controller()
export class ActionsController {
  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly action: ClaimAction,
  ) {}

  private headers(reply: FastifyReply) {
    void reply.header('X-Action-Version', '2.4').header('X-Blockchain-Ids', SOLANA_CAIP2[this.env.SOLANA_CLUSTER]);
  }

  private async answer(reply: FastifyReply, work: () => Promise<unknown>) {
    this.headers(reply);
    try {
      return reply.status(200).send(await work());
    } catch (error) {
      if (!(error instanceof DomainError)) throw error;
      return reply.status(STATUS[error.kind] ?? 400).send({ message: MESSAGES[error.code] ?? error.code });
    }
  }

  /** For the API origin. The web origin (finorbit.app/actions.json) serves its own mapping to here: apps/app/app/actions.json/route.ts. */
  @Get('actions.json')
  actionsJson(@Res() reply: FastifyReply) {
    return this.answer(reply, async () => ({ rules: [{ pathPattern: '/actions/**', apiPath: '/actions/**' }] }));
  }

  @Get('actions/claim/:id')
  metadata(@Param('id', ParseIntPipe) id: number, @Res() reply: FastifyReply) {
    return this.answer(reply, () => this.action.metadata(id));
  }

  @Post('actions/claim/:id')
  @RateLimit({ bucket: 'action-claim', limit: 20, windowSeconds: 60 })
  transaction(@Param('id', ParseIntPipe) id: number, @Body() body: unknown, @Res() reply: FastifyReply) {
    return this.answer(reply, async () => {
      const parsed = ActionPostBody.safeParse(body);
      if (!parsed.success) throw new DomainError('invalid', 'invalid_account');
      return this.action.transaction(id, parsed.data.account);
    });
  }
}
