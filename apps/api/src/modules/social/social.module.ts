import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/index.js';
import { Requirements, Social } from './application/social.js';
import { SocialAdminController, SocialController } from './http/social.controller.js';
import { DrizzleSocialRepository } from './infrastructure/drizzle-social-repository.js';
import { TelegramBotApi, TwitterApiIo, XOAuthClient } from './infrastructure/providers.js';
import { SOCIAL_REPOSITORY, TELEGRAM_API, X_API, X_OAUTH } from './ports/social-ports.js';

@Module({
  imports: [IdentityModule],
  controllers: [SocialController, SocialAdminController],
  providers: [
    Social, Requirements,
    { provide: SOCIAL_REPOSITORY, useClass: DrizzleSocialRepository },
    { provide: TELEGRAM_API, useClass: TelegramBotApi },
    { provide: X_API, useClass: TwitterApiIo },
    { provide: X_OAUTH, useClass: XOAuthClient },
  ],
  exports: [Requirements],
})
export class SocialModule {}
