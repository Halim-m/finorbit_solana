import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { SessionResponse } from '@finscope/contracts';
import { CLOCK, type Clock } from '../../../shared/kernel/clock.js';
import { DomainError } from '../../../shared/kernel/domain-error.js';
import { TRANSACTOR, type Transactor } from '../../../shared/kernel/transactor.js';
import type { Provider, User, VerifiedIdentity } from '../domain/user.js';
import { ID_TOKEN_LEDGER, type IdTokenLedger } from '../ports/id-token-ledger.js';
import { IDENTITY_VERIFIER, type IdentityVerifier } from '../ports/identity-verifier.js';
import { USER_REPOSITORY, type UserRepository } from '../ports/user-repository.js';
import { GetProfile } from './get-profile.js';
import { IssueSession } from './issue-session.js';

export interface SignInCommand {
  provider: Extract<Provider, 'google' | 'apple'>;
  idToken: string;
  nonce?: string;
  /** Apple sends the name to the app once; it is not in the token. */
  name?: string;
}

@Injectable()
export class SignIn {
  constructor(
    @Inject(IDENTITY_VERIFIER) private readonly verifier: IdentityVerifier,
    @Inject(USER_REPOSITORY) private readonly users: UserRepository,
    @Inject(TRANSACTOR) private readonly transactor: Transactor,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly issueSession: IssueSession,
    private readonly getProfile: GetProfile,
    @Inject(ID_TOKEN_LEDGER) private readonly idTokens: IdTokenLedger,
  ) {}

  async execute(command: SignInCommand): Promise<SessionResponse> {
    const verified = await this.verifier.verify(command.provider, command.idToken, command.nonce);
    // each ID token signs in once: Google's live an hour, Apple's ten minutes, so an hour of memory covers both
    const hash = createHash('sha256').update(command.idToken).digest('hex');
    if (!(await this.idTokens.useOnce(hash, new Date(this.clock.now().getTime() + 3_600_000)))) {
      throw new DomainError('unauthenticated', 'id_token_reused');
    }
    const identity = command.name && !verified.name ? { ...verified, name: command.name.trim() || null } : verified;
    return this.signInWith(identity);
  }

  /** Everything after the provider vouched for the person. */
  async signInWith(identity: VerifiedIdentity): Promise<SessionResponse> {
    const { user, tokens } = await this.signInOrRetry(identity);
    return { ...tokens, user: await this.getProfile.execute(user.id) };
  }

  /** A session for someone another module already proved is them (the owner of a verified wallet). */
  async signInAsUser(userId: number): Promise<SessionResponse> {
    const user = await this.users.findById(userId);
    if (!user || user.status !== 'active') throw new DomainError('forbidden', 'account_banned');
    return { ...(await this.issueSession.execute(user.id)), user: await this.getProfile.execute(user.id) };
  }

  private async signInOrRetry(identity: VerifiedIdentity) {
    try {
      return await this.transactor.run(() => this.signInOnce(identity));
    } catch (error) {
      // a concurrent first sign-in of the same person won the insert; the second pass finds them
      if (error instanceof DomainError && error.code === 'identity_exists') {
        return this.transactor.run(() => this.signInOnce(identity));
      }
      throw error;
    }
  }

  private async signInOnce(identity: VerifiedIdentity) {
    let user = await this.users.findByIdentity(identity.provider, identity.subject);
    if (user) {
      await this.users.touchIdentity(identity.provider, identity.subject, identity.email, identity.emailVerified, this.clock.now());
    } else {
      user = await this.firstSignIn(identity);
    }
    if (user.status !== 'active') throw new DomainError('forbidden', 'account_banned');
    return { user, tokens: await this.issueSession.execute(user.id) };
  }

  /** A verified email that matches a legacy user takes over that account, so history and metrics carry over. */
  private async firstSignIn(identity: VerifiedIdentity): Promise<User> {
    const email = identity.emailVerified ? identity.email : null;
    const legacy = email ? await this.users.findLegacyByEmail(email) : null;
    const user =
      legacy ?? (await this.users.create({ externalId: email, name: identity.name }));
    await this.users.addIdentity(user.id, identity);
    return user;
  }
}
