import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { DomainError } from '../../../shared/kernel/domain-error.js';
import { Authenticate, type AuthUser } from '../application/authenticate.js';

type AuthedRequest = FastifyRequest & { authUser?: AuthUser };

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly authenticate: Authenticate) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthedRequest>();
    const [scheme, token] = (request.headers.authorization ?? '').split(' ');
    if (scheme?.toLowerCase() !== 'bearer' || !token) {
      throw new DomainError('unauthenticated', 'not_authenticated');
    }
    request.authUser = await this.authenticate.execute(token);
    return true;
  }
}
