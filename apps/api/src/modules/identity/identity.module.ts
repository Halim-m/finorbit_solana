import { Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { AccountMergeSupport } from './application/account-merge-support.js';
import { AdminPasswordSignIn } from './application/admin-password-sign-in.js';
import { Authenticate } from './application/authenticate.js';
import { LinkEmail } from './application/link-email.js';
import { LogoutAll } from './application/logout-all.js';
import { NicknameDirectory } from './application/nickname-directory.js';
import { ImportLegacyUsers } from './application/import-legacy-users.js';
import { RequestEmailCode } from './application/request-email-code.js';
import { VerifyEmailCode } from './application/verify-email-code.js';
import { DemoSignIn } from './application/demo-sign-in.js';
import { DevSignIn } from './application/dev-sign-in.js';
import { MarkOnboarded } from './application/mark-onboarded.js';
import { DeleteAccount } from './application/delete-account.js';
import { PurgeTestAccounts } from './application/purge-test-accounts.js';
import { TestAccountsController } from './http/test-accounts.controller.js';
import { GetProfile } from './application/get-profile.js';
import { IssueSession } from './application/issue-session.js';
import { RefreshSession } from './application/refresh-session.js';
import { SignIn } from './application/sign-in.js';
import { SignOut } from './application/sign-out.js';
import { UpdateProfile } from './application/update-profile.js';
import { AdminRoleController } from './http/admin-role.controller.js';
import { AuthController } from './http/auth.controller.js';
import { AdminGuard } from './http/admin.guard.js';
import { AuthGuard } from './http/auth.guard.js';
import { SessionCookieInterceptor } from './http/session-cookie.js';
import { DrizzleEmailCodeRepository } from './infrastructure/drizzle-email-code-repository.js';
import { DrizzleRefreshTokenRepository } from './infrastructure/drizzle-refresh-token-repository.js';
import { DrizzleUserRepository } from './infrastructure/drizzle-user-repository.js';
import { JoseIdentityVerifier, KEY_RESOLVER, remoteKeys } from './infrastructure/jose-identity-verifier.js';
import { JoseAccessTokenSigner, RandomRefreshTokenCodec } from './infrastructure/jose-token-services.js';
import { EMAIL_CODE_REPOSITORY } from './ports/email-code-repository.js';
import { IDENTITY_VERIFIER } from './ports/identity-verifier.js';
import { REFRESH_TOKEN_REPOSITORY } from './ports/refresh-token-repository.js';
import { ID_TOKEN_LEDGER } from './ports/id-token-ledger.js';
import { DrizzleIdTokenLedger } from './infrastructure/drizzle-id-token-ledger.js';
import { ACCESS_TOKEN_SIGNER, REFRESH_TOKEN_CODEC } from './ports/token-services.js';
import { USER_REPOSITORY } from './ports/user-repository.js';

@Module({
  controllers: [AuthController, TestAccountsController, AdminRoleController],
  providers: [
    // every route that hands out a session (here and in other modules, such as wallet sign-in) gets cookie transport
    { provide: APP_INTERCEPTOR, useClass: SessionCookieInterceptor },
    AccountMergeSupport,
    SignIn,
    RefreshSession,
    SignOut,
    GetProfile,
    UpdateProfile,
    DeleteAccount,
    PurgeTestAccounts,
    IssueSession,
    Authenticate,
    AuthGuard,
    AdminGuard,
    MarkOnboarded,
    DevSignIn,
    DemoSignIn,
    RequestEmailCode,
    ImportLegacyUsers,
    LinkEmail,
    LogoutAll,
    NicknameDirectory,
    VerifyEmailCode,
    { provide: EMAIL_CODE_REPOSITORY, useClass: DrizzleEmailCodeRepository },
    AdminPasswordSignIn,
    { provide: USER_REPOSITORY, useClass: DrizzleUserRepository },
    { provide: REFRESH_TOKEN_REPOSITORY, useClass: DrizzleRefreshTokenRepository },
    { provide: ID_TOKEN_LEDGER, useClass: DrizzleIdTokenLedger },
    { provide: ACCESS_TOKEN_SIGNER, useClass: JoseAccessTokenSigner },
    { provide: REFRESH_TOKEN_CODEC, useClass: RandomRefreshTokenCodec },
    { provide: IDENTITY_VERIFIER, useClass: JoseIdentityVerifier },
    // tests swap this for a local key set; production fetches Google's and Apple's
    { provide: KEY_RESOLVER, useValue: remoteKeys },
  ],
  exports: [AccountMergeSupport, Authenticate, GetProfile, SignIn, NicknameDirectory, AuthGuard, AdminGuard, ImportLegacyUsers],
})
export class IdentityModule {}
