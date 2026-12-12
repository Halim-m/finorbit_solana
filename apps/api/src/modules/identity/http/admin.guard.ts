import { CanActivate, ExecutionContext, Inject, Injectable, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { timingSafeEqual } from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import { ENV, type Env } from '../../../shared/config/env.js';
import { DomainError } from '../../../shared/kernel/domain-error.js';
import { Authenticate, type AuthUser } from '../application/authenticate.js';
import { GetProfile } from '../application/get-profile.js';
import { JURY_EMAIL } from '../domain/jury.js';

const JURY_READS = 'finorbit:jury-reads';

/** Marks an admin route the jury account may call: reads only, nothing that saves, publishes or moves money. */
export const JuryCanRead = () => SetMetadata(JURY_READS, true);

export type AdminRole = 'admin' | 'jury';

/**
 * Signed-in accounts whose email is on the ADMIN_EMAILS allowlist; everyone else gets 403. The jury account (when
 * JURY_PASSWORD is set) passes only on routes marked with @JuryCanRead, and gets 403 read_only everywhere else.
 */
@Injectable()
export class AdminGuard implements CanActivate {
  private readonly allowed: Set<string>;
  private readonly internal: Buffer | null;
  private readonly jury: boolean;

  constructor(
    @Inject(ENV) env: Env,
    private readonly authenticate: Authenticate,
    private readonly profiles: GetProfile,
    private readonly reflector: Reflector,
  ) {
    this.jury = Boolean(env.JURY_PASSWORD);
    this.internal = env.INTERNAL_ADMIN_TOKEN ? Buffer.from(env.INTERNAL_ADMIN_TOKEN) : null;
    this.allowed = new Set(env.ADMIN_EMAILS.split(',').map((e) => e.trim().toLowerCase()).filter(Boolean));
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<FastifyRequest & { authUser?: AuthUser; adminRole?: AdminRole }>();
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
    if (emails.some((e) => this.allowed.has(e))) {
      request.authUser = user;
      request.adminRole = 'admin';
      return true;
    }
    if (this.jury && emails.includes(JURY_EMAIL)) {
      const readable = this.reflector.getAllAndOverride<boolean | undefined>(JURY_READS, [context.getHandler(), context.getClass()]);
      if (!readable) throw new DomainError('forbidden', 'read_only');
      request.authUser = user;
      request.adminRole = 'jury';
      return true;
    }
    throw new DomainError('forbidden', 'not_admin');
  }
}
