import { Body, Controller, Delete, Get, HttpCode, Inject, Patch, Post, Req, Res, UseGuards } from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';
import {
  AppleSignInBody,
  AdminSignInBody,
  DevSignInBody,
  EmailRequestBody,
  EmailVerifyBody,
  GoogleSignInBody,
  RefreshBody,
  UpdateProfileBody,
  type Profile,
  type SessionResponse,
  type TokenPair,
} from '@finscope/contracts';
import { CAPTCHA_VERIFIER, requireCaptcha, type CaptchaVerifier } from '../../../shared/kernel/captcha.js';
import { RateLimit } from '../../../shared/http/rate-limit.guard.js';
import { DomainError } from '../../../shared/kernel/domain-error.js';
import { ZodPipe } from '../../../shared/http/zod.pipe.js';
import { AdminPasswordSignIn } from '../application/admin-password-sign-in.js';
import { LinkEmail } from '../application/link-email.js';
import { LogoutAll } from '../application/logout-all.js';
import { RequestEmailCode } from '../application/request-email-code.js';
import { VerifyEmailCode } from '../application/verify-email-code.js';
import { DemoSignIn } from '../application/demo-sign-in.js';
import { DevSignIn } from '../application/dev-sign-in.js';
import { DeleteAccount } from '../application/delete-account.js';
import { GetProfile } from '../application/get-profile.js';
import { RefreshSession } from '../application/refresh-session.js';
import { SignIn } from '../application/sign-in.js';
import { SignOut } from '../application/sign-out.js';
import { UpdateProfile } from '../application/update-profile.js';
import type { AuthUser } from '../application/authenticate.js';
import { AuthGuard } from './auth.guard.js';
import { CurrentUser } from './current-user.js';
import { ENV, type Env } from '../../../shared/config/env.js';
import { clearRefreshCookie, cookiePath, refreshCookieOf, wantsCookie } from './session-cookie.js';

const SIGN_IN_LIMIT = { bucket: 'auth', limit: 20, windowSeconds: 60 } as const;
/** Codes one address (IP) may have mailed per hour, to anyone: sign-in and linking together. */
const CODE_MAIL_LIMIT = { bucket: 'email-code-ip', limit: 10, windowSeconds: 3600 } as const;

@Controller()
export class AuthController {
  constructor(
    private readonly signIn: SignIn,
    private readonly refreshSession: RefreshSession,
    private readonly signOut: SignOut,
    private readonly getProfile: GetProfile,
    private readonly updateProfile: UpdateProfile,
    private readonly deleteAccount: DeleteAccount,
    private readonly devSignIn: DevSignIn,
    private readonly demoSignIn: DemoSignIn,
    private readonly requestEmailCode: RequestEmailCode,
    private readonly verifyEmailCode: VerifyEmailCode,
    private readonly linkEmail: LinkEmail,
    private readonly logoutAll: LogoutAll,
    @Inject(CAPTCHA_VERIFIER) private readonly captcha: CaptchaVerifier,
    private readonly adminSignIn: AdminPasswordSignIn,
    @Inject(ENV) private readonly env: Env,
  ) {}

  @Post('auth/google')
  @HttpCode(200)
  @RateLimit(SIGN_IN_LIMIT)
  google(@Body(new ZodPipe(GoogleSignInBody)) body: { idToken: string }): Promise<SessionResponse> {
    return this.signIn.execute({ provider: 'google', idToken: body.idToken });
  }

  @Post('auth/apple')
  @HttpCode(200)
  @RateLimit(SIGN_IN_LIMIT)
  apple(
    @Body(new ZodPipe(AppleSignInBody)) body: { idToken: string; nonce: string; name?: string },
  ): Promise<SessionResponse> {
    return this.signIn.execute({
      provider: 'apple',
      idToken: body.idToken,
      nonce: body.nonce,
      ...(body.name ? { name: body.name } : {}),
    });
  }

  // a password can be guessed, so this is slower than the rest: 8 tries a minute and 20 an hour per address
  @Post('auth/admin')
  @HttpCode(200)
  @RateLimit({ bucket: 'admin-auth', limit: 8, windowSeconds: 60 }, { bucket: 'admin-auth-hour', limit: 20, windowSeconds: 3600 })
  admin(@Body(new ZodPipe(AdminSignInBody)) body: { password: string }): Promise<SessionResponse> {
    return this.adminSignIn.execute(body.password);
  }

  @Post('auth/dev')
  @HttpCode(200)
  @RateLimit({ bucket: 'dev-auth', limit: 300, windowSeconds: 60 }) // the secret is 40 random characters: guessing it is hopeless at this rate
  dev(@Body(new ZodPipe(DevSignInBody)) body: { secret: string; email: string; name?: string }): Promise<SessionResponse> {
    return this.devSignIn.execute(body);
  }

  @Post('auth/demo')
  @HttpCode(200)
  @RateLimit({ bucket: 'demo-auth', limit: 20, windowSeconds: 60 })
  demo(): Promise<SessionResponse> {
    return this.demoSignIn.execute();
  }

  @Post('auth/email/request')
  @HttpCode(200)
  @RateLimit(SIGN_IN_LIMIT, CODE_MAIL_LIMIT)
  async emailRequest(
    @Body(new ZodPipe(EmailRequestBody)) body: { email: string; locale?: 'tr' | 'en'; captchaToken?: string },
    @Req() request: FastifyRequest,
  ): Promise<{ sent: true }> {
    await requireCaptcha(this.captcha, body.captchaToken, request.ip);
    await this.requestEmailCode.execute(body.email, body.locale);
    return { sent: true };
  }

  @Post('auth/email/verify')
  @HttpCode(200)
  @RateLimit(SIGN_IN_LIMIT)
  emailVerify(@Body(new ZodPipe(EmailVerifyBody)) body: { email: string; code: string }): Promise<SessionResponse> {
    return this.verifyEmailCode.execute(body.email, body.code);
  }

  // the token comes in the body (mobile) or in the HttpOnly cookie (web, X-Session-Transport: cookie)
  @Post('auth/refresh')
  @HttpCode(200)
  @RateLimit({ bucket: 'refresh', limit: 30, windowSeconds: 60 })
  async refresh(
    @Body(new ZodPipe(RefreshBody)) body: { refreshToken?: string },
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<TokenPair> {
    const token = body.refreshToken ?? (wantsCookie(request) ? refreshCookieOf(request) : undefined);
    if (!token) throw new DomainError('unauthenticated', 'invalid_refresh_token');
    try {
      return await this.refreshSession.execute(token);
    } catch (error) {
      if (wantsCookie(request)) clearRefreshCookie(reply, cookiePath(this.env));
      throw error;
    }
  }

  @Post('auth/logout')
  @HttpCode(204)
  async logout(
    @Body(new ZodPipe(RefreshBody)) body: { refreshToken?: string },
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<void> {
    const token = body.refreshToken ?? (wantsCookie(request) ? refreshCookieOf(request) : undefined);
    if (token) await this.signOut.execute(token);
    if (wantsCookie(request)) clearRefreshCookie(reply, cookiePath(this.env));
  }

  @Get('me')
  @UseGuards(AuthGuard)
  me(@CurrentUser() user: AuthUser): Promise<Profile> {
    return this.getProfile.execute(user.id);
  }

  @Patch('me')
  @UseGuards(AuthGuard)
  patchMe(
    @CurrentUser() user: AuthUser,
    @Body(new ZodPipe(UpdateProfileBody)) body: { locale?: 'tr' | 'en'; nickname?: string | null },
  ): Promise<Profile> {
    return this.updateProfile.execute(user.id, body);
  }

  // adding an email to an account that came in another way (a wallet)
  // the same codes as sign-in, so the same challenge and the same per-address mail limit
  @Post('me/email/request')
  @HttpCode(200)
  @RateLimit({ bucket: 'link-email', limit: 5, windowSeconds: 60, by: 'user' }, CODE_MAIL_LIMIT)
  @UseGuards(AuthGuard)
  async linkEmailRequest(
    @Body(new ZodPipe(EmailRequestBody)) body: { email: string; locale?: 'tr' | 'en'; captchaToken?: string },
    @Req() request: FastifyRequest,
  ): Promise<{ sent: true }> {
    await requireCaptcha(this.captcha, body.captchaToken, request.ip);
    await this.requestEmailCode.execute(body.email, body.locale);
    return { sent: true };
  }

  @Post('me/email/verify')
  @HttpCode(200)
  @RateLimit({ bucket: 'link-email-verify', limit: 10, windowSeconds: 60, by: 'user' })
  @UseGuards(AuthGuard)
  linkEmailVerify(@CurrentUser() user: AuthUser, @Body(new ZodPipe(EmailVerifyBody)) body: { email: string; code: string }): Promise<Profile> {
    return this.linkEmail.execute(user.id, body.email, body.code);
  }

  @Post('auth/logout-all')
  @HttpCode(204)
  @UseGuards(AuthGuard)
  async logoutEverywhere(@CurrentUser() user: AuthUser): Promise<void> {
    await this.logoutAll.execute(user.id);
  }

  @Delete('me')
  @HttpCode(204)
  @UseGuards(AuthGuard)
  async deleteMe(@CurrentUser() user: AuthUser): Promise<void> {
    await this.deleteAccount.execute(user.id);
  }
}
