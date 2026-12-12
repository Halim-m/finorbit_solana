import { randomUUID } from 'node:crypto';
import { DynamicModule, Module, type Type } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { LoggerModule } from 'nestjs-pino';
import { AccountsModule } from './modules/accounts/index.js';
import { AnalyticsModule } from './modules/analytics/index.js';
import { CampaignsModule } from './modules/campaigns/index.js';
import { ExchangesModule } from './modules/exchanges/index.js';
import { HealthModule } from './modules/health/index.js';
import { IdentityModule } from './modules/identity/index.js';
import { InsightsModule } from './modules/insights/index.js';
import { LeaderboardsModule } from './modules/leaderboards/index.js';
import { MarketModule } from './modules/market/index.js';
import { NotificationsModule } from './modules/notifications/index.js';
import { SocialModule } from './modules/social/index.js';
import { SupportModule } from './modules/support/index.js';
import { ProfileModule } from './modules/profile/index.js';
import { RewardsModule } from './modules/rewards/index.js';
import { QuizModule } from './modules/quiz/index.js';
import { TasksModule } from './modules/tasks/index.js';
import { WalletsModule } from './modules/wallets/index.js';
import { ConfigModule } from './shared/config/config.module.js';
import type { Env } from './shared/config/env.js';
import { DatabaseModule } from './shared/db/database.module.js';
import { ErrorFilter } from './shared/http/error.filter.js';
import { KernelModule } from './shared/kernel.module.js';

const REQUEST_ID = /^[\w-]{8,64}$/;

@Module({})
export class AppModule {
  static forRoot(env: Env, extraModules: Type[] = []): DynamicModule {
    return {
      module: AppModule,
      imports: [
        ConfigModule.forRoot(env),
        LoggerModule.forRoot({
          pinoHttp: {
            level: env.LOG_LEVEL,
            // keep the proxy's id so one request can be followed across services
            genReqId: (req) => {
              const incoming = req.headers['x-request-id'];
              return typeof incoming === 'string' && REQUEST_ID.test(incoming)
                ? incoming
                : randomUUID();
            },
            // tokens never reach the logs
            redact: ['req.headers.authorization', 'req.headers.cookie'],
            // nor does anything X sends back in the query string (oauth_token, oauth_verifier, denied): the whole query goes
            serializers: { req: (req: { url?: string }) => { if (req.url?.startsWith('/social/x/callback')) req.url = '/social/x/callback?[redacted]'; return req; } },
          },
        }),
        KernelModule,
        DatabaseModule,
        HealthModule,
        IdentityModule,
        WalletsModule,
        MarketModule,
        AnalyticsModule,
        CampaignsModule,
        QuizModule,
        RewardsModule,
        InsightsModule,
        NotificationsModule,
        SupportModule,
        ProfileModule,
        LeaderboardsModule,
        TasksModule,
        SocialModule,
        ExchangesModule,
        AccountsModule,
        ...extraModules,
      ],
      providers: [{ provide: APP_FILTER, useClass: ErrorFilter }],
    };
  }
}
