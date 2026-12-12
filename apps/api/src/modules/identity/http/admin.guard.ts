import { CanActivate, ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { timingSafeEqual } from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import { ENV, type Env } from '../../../shared/config/env.js';
import { DomainError } from '../../../shared/kernel/domain-error.js';
import { Authenticate, type AuthUser } from '../application/authenticate.js';
import { GetProfile } from '../application/get-profile.js';

/** Signed-in accounts whose email is on the ADMIN_EMAILS allowlist; everyone else gets 403. */
@Injectable()
export class AdminGuard implements CanActivate {
  private readonly allowed: Set<string>;
  private readonly internal: Buffer | null;

  constructor(
    @Inject(ENV) env: Env,
    private readonly authenticate: Authenticate,
    private readonly profiles: GetProfile,
  ) {
    this.internal = env.INTERNAL_ADMIN_TOKEN ? Buffer.from(env.INTERNAL_ADMIN_TOKEN) : null;
    this.allowed = new Set(env.ADMIN_EMAILS.split(',').map((e) => e.trim().toLowerCase()).filter(Boolean));
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<FastifyRequest & { authUser?: AuthUser }>();
    // the analytics panel signs its own admins in and calls through with a shared secret (never exposed by the proxy)
    const internal = request.headers['x-internal-admin'];
    if (typeof internal === 'string' && this.internal) {
      const given = Buffer.from(internal);
      if (given.length === this.internal.length && timingSafeEqual(given, this.internal)) return true;
      throw new DomainError('forbidden', 'not_admin');
    }
    const [scheme, token] = (request.headers.authorization ?? '').split(' ');
    if (scheme?.toLowerCase() !== 'bearer' || !token) throw new DomainError('unauthenticated', 'not_authenticated');
    const user = await this.authenticate.execute(token);
    // a verified address only: a Google account carrying someone's address unverified must not become an admin
    const emails = await this.profiles.verifiedEmails(user.id);
    if (!emails.some((e) => this.allowed.has(e))) throw new DomainError('forbidden', 'not_admin');
    request.authUser = user;
    return true;
  }
}
