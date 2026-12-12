import { timingSafeEqual } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { SessionResponse } from '@finscope/contracts';
import { ENV, type Env } from '../../../shared/config/env.js';
import { DomainError } from '../../../shared/kernel/domain-error.js';
import { SignIn } from './sign-in.js';

/**
 * Sign in as any email with a shared secret. Exists for the prototype and for tests (smoke scripts, the
 * mobile app before Google and Apple are configured). Without DEV_LOGIN_SECRET the route does not exist,
 * and the environment schema refuses to start production with it.
 */
@Injectable()
export class DevSignIn {
  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly signIn: SignIn,
  ) {}

  execute(input: { secret: string; email: string; name?: string | undefined }): Promise<SessionResponse> {
    const expected = this.env.DEV_LOGIN_SECRET;
    // identical to a route that is not there, so probing learns nothing
    if (!expected) throw new DomainError('not_found', 'not_found');
    const a = Buffer.from(input.secret);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) throw new DomainError('unauthenticated', 'invalid_dev_secret');
    const email = input.email.trim().toLowerCase();
    return this.signIn.signInWith({
      provider: 'dev',
      subject: email,
      email,
      emailVerified: true,
      name: input.name?.trim() || null,
    });
  }
}
