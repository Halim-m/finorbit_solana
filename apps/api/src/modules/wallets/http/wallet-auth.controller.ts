import { Body, Controller, HttpCode, Inject, Post, Req } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { NonceBody, VerifyBody, type NonceResponse, type SessionResponse } from '@finscope/contracts';
import { CAPTCHA_VERIFIER, requireCaptcha, type CaptchaVerifier } from '../../../shared/kernel/captcha.js';
import { RateLimit } from '../../../shared/http/rate-limit.guard.js';
import { ZodPipe } from '../../../shared/http/zod.pipe.js';
import { CreateNonce } from '../application/create-nonce.js';
import { WalletSignIn } from '../application/wallet-sign-in.js';

const LIMIT = { bucket: 'siwe', limit: 20, windowSeconds: 60 } as const;

/** Sign-in with a wallet, before any account exists. */
@Controller('auth/siwe')
export class WalletAuthController {
  constructor(
    private readonly createNonce: CreateNonce,
    private readonly walletSignIn: WalletSignIn,
    @Inject(CAPTCHA_VERIFIER) private readonly captcha: CaptchaVerifier,
  ) {}

  @Post('nonce')
  @HttpCode(200)
  @RateLimit(LIMIT)
  async nonce(@Body(new ZodPipe(NonceBody)) body: { address: string; captchaToken?: string }, @Req() request: FastifyRequest): Promise<NonceResponse> {
    await requireCaptcha(this.captcha, body.captchaToken, request.ip);
    return this.createNonce.execute(null, body.address);
  }

  @Post()
  @HttpCode(200)
  @RateLimit(LIMIT)
  signIn(@Body(new ZodPipe(VerifyBody)) body: { nonce: string; signature: string }): Promise<SessionResponse> {
    return this.walletSignIn.execute(body.nonce, body.signature);
  }
}
