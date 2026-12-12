import { createHash, timingSafeEqual } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { SessionResponse } from '@finscope/contracts';
import { ENV, type Env } from '../../../shared/config/env.js';
import { DomainError } from '../../../shared/kernel/domain-error.js';
import { JURY_EMAIL } from '../domain/jury.js';
import { SignIn } from './sign-in.js';

const digest = (value: string) => createHash('sha256').update(value).digest();
/** Shorter than this and the password sign-in stays closed, whatever is configured. */
export const MIN_ADMIN_PASSWORD = 16;

/**
 * The admin console's sign-in: one shared password (the same ADMIN_PASSWORD the analytics panel uses), which
 * signs in as the first address on the ADMIN_EMAILS allowlist. The allowlist still decides who is an admin.
 * Without both settings the route does not exist.
 */
@Injectable()
export class AdminPasswordSignIn {
  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly signIn: SignIn,
  ) {}

  execute(password: string): Promise<SessionResponse> {
    const email = this.env.ADMIN_EMAILS.split(',').map((e) => e.trim().toLowerCase()).find(Boolean);
    const admin = this.env.ADMIN_PASSWORD && this.env.ADMIN_PASSWORD.length >= MIN_ADMIN_PASSWORD && email ? this.env.ADMIN_PASSWORD : null;
    const jury = this.env.JURY_PASSWORD && this.env.JURY_PASSWORD.length >= MIN_ADMIN_PASSWORD ? this.env.JURY_PASSWORD : null;
    if (!admin && !jury) throw new DomainError('not_found', 'not_found');
    // compare digests, so neither length nor content of the password leaks through timing; both are always compared
    const isAdmin = admin !== null && timingSafeEqual(digest(password), digest(admin));
    const isJury = jury !== null && timingSafeEqual(digest(password), digest(jury));
    if (isAdmin) return this.signIn.signInWith({ provider: 'admin', subject: email!, email: email!, emailVerified: true, name: null });
    // the jury's read-only account: AdminGuard lets it through only on routes marked @JuryCanRead
    if (isJury) return this.signIn.signInWith({ provider: 'admin', subject: JURY_EMAIL, email: JURY_EMAIL, emailVerified: true, name: 'Jury' });
    throw new DomainError('unauthenticated', 'invalid_admin_password');
  }
}
