import { Body, Controller, Delete, Get, Headers, HttpCode, Param, ParseIntPipe, Post, Query, Redirect, UseGuards } from '@nestjs/common';
import { RequirementInput, TelegramConfirmBody, XStartBody, type RequirementAdminList, type SocialState, type StepsView } from '@finscope/contracts';
import { z } from 'zod';
import { RateLimit } from '../../../shared/http/rate-limit.guard.js';
import { ZodPipe } from '../../../shared/http/zod.pipe.js';
import { AdminGuard, AuthGuard, CurrentUser, type AuthUser } from '../../identity/index.js';
import { Social } from '../application/social.js';

// older clients send no body at all
const OptionalXStartBody = z.preprocess((v) => v ?? {}, XStartBody);

@Controller()
export class SocialController {
  constructor(private readonly social: Social) {}

  @Get('social')
  @UseGuards(AuthGuard)
  state(@CurrentUser() user: AuthUser): Promise<SocialState> {
    return this.social.state(user.id);
  }

  @Post('social/telegram/start')
  @HttpCode(200)
  @RateLimit({ bucket: 'social-start', limit: 20, windowSeconds: 3600, by: 'user' })
  @UseGuards(AuthGuard)
  telegramStart(@CurrentUser() user: AuthUser): Promise<{ url: string }> {
    return this.social.telegramStart(user.id);
  }

  @Post('social/telegram/confirm')
  @HttpCode(200)
  @RateLimit({ bucket: 'social-confirm', limit: 10, windowSeconds: 900, by: 'user' })
  @UseGuards(AuthGuard)
  telegramConfirm(@CurrentUser() user: AuthUser, @Body(new ZodPipe(TelegramConfirmBody)) body: TelegramConfirmBody): Promise<SocialState> {
    return this.social.telegramConfirm(user.id, body.code);
  }

  /** Called by Telegram, not by people: guarded by the secret the webhook was registered with. */
  @Post('social/telegram/webhook')
  @HttpCode(200)
  async webhook(@Headers('x-telegram-bot-api-secret-token') secret: string | undefined, @Body() update: { message?: { text?: string; chat?: { id?: number }; from?: { id?: number; username?: string; first_name?: string; last_name?: string } } }): Promise<{ ok: true }> {
    await this.social.telegramUpdate(secret, update ?? {});
    return { ok: true };
  }

  /** "Sign in with X": the X consent page to send the browser to. */
  @Post('social/x/start')
  @HttpCode(200)
  @RateLimit({ bucket: 'social-start', limit: 20, windowSeconds: 3600, by: 'user' })
  @UseGuards(AuthGuard)
  xStart(@CurrentUser() user: AuthUser, @Body(new ZodPipe(OptionalXStartBody)) body: XStartBody): Promise<{ url: string }> {
    return this.social.xStart(user.id, body);
  }

  @Delete('social/telegram')
  @UseGuards(AuthGuard)
  telegramUnlink(@CurrentUser() user: AuthUser): Promise<SocialState> {
    return this.social.unlink(user.id, 'telegram');
  }

  @Delete('social/x')
  @UseGuards(AuthGuard)
  xUnlink(@CurrentUser() user: AuthUser): Promise<SocialState> {
    return this.social.unlink(user.id, 'x');
  }

  /**
   * X sends the browser back here (`oauth_token` + `oauth_verifier`, or `denied`). Not signed in: the single-use
   * request token ties it to the account that started it. The answer is always a redirect to the web app, which
   * shows how it went.
   */
  @Get('social/x/callback')
  @Redirect()
  @RateLimit({ bucket: 'social-callback', limit: 30, windowSeconds: 600 })
  async xCallback(@Query() query: Record<string, unknown>): Promise<{ url: string; statusCode: number }> {
    const one = (v: unknown) => (typeof v === 'string' ? v : undefined);
    const url = await this.social.xCallback({ oauth_token: one(query['oauth_token']), oauth_verifier: one(query['oauth_verifier']), denied: one(query['denied']) });
    return { url, statusCode: 302 };
  }

  @Get('campaigns/:id/steps')
  @UseGuards(AuthGuard)
  steps(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number): Promise<StepsView> {
    return this.social.steps(user.id, id);
  }

  @Post('campaigns/:id/steps/verify')
  @HttpCode(200)
  @RateLimit({ bucket: 'steps-verify', limit: 30, windowSeconds: 3600, by: 'user' })
  @UseGuards(AuthGuard)
  verify(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number): Promise<StepsView> {
    return this.social.verify(user.id, id);
  }
}

@Controller('admin')
@UseGuards(AdminGuard)
export class SocialAdminController {
  constructor(private readonly social: Social) {}

  @Get('campaigns/:id/requirements')
  list(@Param('id', ParseIntPipe) id: number): Promise<RequirementAdminList> {
    return this.social.adminList(id);
  }

  @Post('campaigns/:id/requirements')
  add(@Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(RequirementInput)) body: RequirementInput) {
    return this.social.adminAdd(id, body);
  }

  @Delete('campaigns/:id/requirements/:requirementId')
  @HttpCode(204)
  async remove(@Param('id', ParseIntPipe) id: number, @Param('requirementId', ParseIntPipe) requirementId: number): Promise<void> {
    await this.social.adminRemove(id, requirementId);
  }

  @Post('social/telegram/webhook')
  @HttpCode(204)
  async webhook(): Promise<void> {
    await this.social.registerWebhook();
  }
}
