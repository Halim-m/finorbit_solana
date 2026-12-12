import { Inject, Injectable } from '@nestjs/common';
import type { SessionResponse } from '@finscope/contracts';
import { ENV, type Env } from '../../../shared/config/env.js';
import { DomainError } from '../../../shared/kernel/domain-error.js';
import { SignIn } from './sign-in.js';

export const DEMO_EMAIL = 'demo@finscope.app';

/**
 * Sign in as the one shared demo user, so a visitor can look around the app without Google or Apple.
 * Off unless DEMO_LOGIN=true, and the environment schema refuses to start production with it on.
 */
@Injectable()
export class DemoSignIn {
  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly signIn: SignIn,
  ) {}

  execute(): Promise<SessionResponse> {
    // identical to a route that is not there, so probing learns nothing
    if (this.env.DEMO_LOGIN !== 'true') throw new DomainError('not_found', 'not_found');
    return this.signIn.signInWith({ provider: 'dev', subject: DEMO_EMAIL, email: DEMO_EMAIL, emailVerified: true, name: 'Demo' });
  }
}
