import {
  CanActivate,
  ExecutionContext,
  Inject,
  Injectable,
  SetMetadata,
  applyDecorators,
  UseGuards,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { FastifyRequest } from 'fastify';
import { DomainError } from '../kernel/domain-error.js';
import { LOCAL_RATE_LIMITER, RATE_LIMITER, type RateLimiter } from '../kernel/rate-limiter.js';

interface Rule {
  bucket: string;
  limit: number;
  windowSeconds: number;
  by: 'ip' | 'user';
  /** 'shared' (default): every replica counts together, for sign-in and anything worth guessing at. 'local': per replica, for hot paths. */
  scope: 'shared' | 'local';
}

const RULE = Symbol('rate-limit-rule');

@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(RATE_LIMITER) private readonly shared: RateLimiter,
    @Inject(LOCAL_RATE_LIMITER) private readonly local: RateLimiter,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const rules = this.reflector.get<Rule[] | undefined>(RULE, context.getHandler());
    if (!rules?.length) return true;
    const request = context.switchToHttp().getRequest<FastifyRequest & { authUser?: { id: number } }>();
    for (const rule of rules) {
      // mobile carriers share addresses (CGNAT), so signed-in routes are limited per account. Falling back to the
      // address would quietly turn a per-account limit into a per-address one, so a misordered guard is a bug.
      if (rule.by === 'user' && !request.authUser) throw new Error(`rate limit '${rule.bucket}' is per user: AuthGuard must run first`);
      const who = rule.by === 'user' ? `u${request.authUser!.id}` : request.ip;
      const limiter = rule.scope === 'local' ? this.local : this.shared;
      if (!(await limiter.hit(`${rule.bucket}:${who}`, rule.limit, rule.windowSeconds))) {
        throw new DomainError('rate_limited', 'rate_limited', { retryAfterMs: rule.windowSeconds * 1000 });
      }
    }
    return true;
  }
}

type RuleInput = Omit<Rule, 'by' | 'scope'> & { by?: Rule['by']; scope?: Rule['scope'] };

/**
 * `@RateLimit({ bucket: 'auth', limit: 20, windowSeconds: 60 })`, or several rules that must all pass. A user-keyed
 * rule needs AuthGuard to run first: put `@RateLimit` above `@UseGuards(AuthGuard)` (decorators apply bottom-up),
 * or put AuthGuard on the controller.
 */
export const RateLimit = (...rules: RuleInput[]) =>
  applyDecorators(SetMetadata(RULE, rules.map((rule) => ({ by: 'ip', scope: 'shared', ...rule }))), UseGuards(RateLimitGuard));
