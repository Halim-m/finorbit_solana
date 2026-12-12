import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import type { ErrorResponse } from '@finscope/contracts';
import type { FastifyReply } from 'fastify';
import { ZodError } from 'zod';
import { DomainError, type ErrorKind } from '../kernel/domain-error.js';

const STATUS: Record<ErrorKind, number> = {
  invalid: 422,
  unauthenticated: 401,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  rate_limited: 429,
  unavailable: 503,
};

/** The one place errors become responses: always `{ code, message?, details? }`. */
@Catch()
export class ErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger(ErrorFilter.name);

  catch(error: unknown, host: ArgumentsHost): void {
    const reply = host.switchToHttp().getResponse<FastifyReply>();
    const { status, body } = this.describe(error);
    if (status >= 500) this.logger.error(error);
    // a refusal that says when to come back says it the standard way too
    const wait = (body.details as { retryAfterMs?: unknown } | undefined)?.retryAfterMs;
    if (status === 429 && typeof wait === 'number') void reply.header('retry-after', String(Math.max(1, Math.ceil(wait / 1000))));
    void reply.status(status).send(body);
  }

  private describe(error: unknown): { status: number; body: ErrorResponse } {
    if (error instanceof DomainError) {
      return {
        status: STATUS[error.kind],
        body: error.details === undefined ? { code: error.code } : { code: error.code, details: error.details },
      };
    }
    if (error instanceof ZodError) {
      const details = error.issues.map(({ path, code }) => ({ path: path.join('.'), code }));
      return { status: 422, body: { code: 'validation_failed', details } };
    }
    if (error instanceof HttpException) {
      const status = error.getStatus();
      return { status, body: { code: status === 404 ? 'not_found' : `http_${status}` } };
    }
    // the cause goes to the log; the client learns nothing about internals
    return { status: 500, body: { code: 'internal_error' } };
  }
}
