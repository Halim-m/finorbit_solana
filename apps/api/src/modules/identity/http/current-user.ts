import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { AuthUser } from '../application/authenticate.js';

/** The account behind the request; only set on routes guarded by AuthGuard. */
export const CurrentUser = createParamDecorator((_data: unknown, context: ExecutionContext): AuthUser => {
  return context.switchToHttp().getRequest<{ authUser: AuthUser }>().authUser;
});
