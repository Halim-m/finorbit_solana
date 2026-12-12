import { CallHandler, ExecutionContext, Inject, Injectable, NestInterceptor } from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { map, type Observable } from 'rxjs';
import { ENV, type Env } from '../../../shared/config/env.js';
import { DomainError } from '../../../shared/kernel/domain-error.js';

/**
 * Refresh tokens for browsers live in an HttpOnly cookie, where page scripts cannot read them. A client opts in
 * with `X-Session-Transport: cookie` (the web app); without it (the mobile app, which keeps the token in the
 * device's secure store) everything stays as it was: the token in the JSON body.
 *
 * The cookie is host-only on the API, `Path=<API path>/auth` (only sign-in, refresh and sign-out ever see it; the API may
 * sit under a path such as `/api` behind a proxy, which PUBLIC_API_URL says), Secure,
 * HttpOnly and SameSite=Strict. The app and the API are one site, so the browser sends it on the app's calls;
 * a cookie-mode request must also come from an allowed origin, so a sibling subdomain cannot spend or end it.
 */
export const REFRESH_COOKIE = 'fs_refresh';
const TRANSPORT_HEADER = 'x-session-transport';

type Req = FastifyRequest;

export function wantsCookie(request: Req): boolean {
  return String(request.headers[TRANSPORT_HEADER] ?? '').toLowerCase() === 'cookie';
}

export function refreshCookieOf(request: Req): string | undefined {
  for (const part of String(request.headers.cookie ?? '').split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name === REFRESH_COOKIE) return decodeURIComponent(rest.join('='));
  }
  return undefined;
}

/** The browser origins allowed to use cookie mode: the web app and site (CORS_ORIGINS), and the API's own pages (/console/). */
export function allowedOrigins(env: Pick<Env, 'CORS_ORIGINS' | 'PUBLIC_API_URL'>): Set<string> {
  const own = new URL(env.PUBLIC_API_URL).origin;
  return new Set([own, ...env.CORS_ORIGINS.split(',').map((o) => o.trim().replace(/\/$/, '')).filter(Boolean)]);
}

/** Cookie mode is for our own pages only: an Origin that is not ours is refused before anything happens. */
export function assertCookieOrigin(env: Pick<Env, 'CORS_ORIGINS' | 'PUBLIC_API_URL'>, request: Req): void {
  const origin = String(request.headers.origin ?? '').replace(/\/$/, '');
  if (!origin || !allowedOrigins(env).has(origin)) throw new DomainError('forbidden', 'origin_not_allowed');
}

/** `/auth` under the path the API is served at publicly: `https://x/api` → `/api/auth`. */
export function cookiePath(env: Pick<Env, 'PUBLIC_API_URL'>): string {
  return `${new URL(env.PUBLIC_API_URL).pathname.replace(/\/+$/, '')}/auth`;
}

export function setRefreshCookie(reply: FastifyReply, token: string, maxAgeSeconds: number, path = '/auth'): void {
  void reply.header('set-cookie', `${REFRESH_COOKIE}=${encodeURIComponent(token)}; Max-Age=${maxAgeSeconds}; Path=${path}; Secure; HttpOnly; SameSite=Strict`);
}

export function clearRefreshCookie(reply: FastifyReply, path = '/auth'): void {
  void reply.header('set-cookie', `${REFRESH_COOKIE}=; Max-Age=0; Path=${path}; Secure; HttpOnly; SameSite=Strict`);
}

/** Moves `refreshToken` out of every response body into the cookie when the client asked for cookie transport. */
@Injectable()
export class SessionCookieInterceptor implements NestInterceptor {
  constructor(@Inject(ENV) private readonly env: Env) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const http = context.switchToHttp();
    const request = http.getRequest<Req>();
    if (!wantsCookie(request)) return next.handle();
    assertCookieOrigin(this.env, request);
    const reply = http.getResponse<FastifyReply>();
    return next.handle().pipe(
      map((body) => {
        if (body && typeof body === 'object' && typeof (body as { refreshToken?: unknown }).refreshToken === 'string') {
          const { refreshToken, ...rest } = body as { refreshToken: string };
          setRefreshCookie(reply, refreshToken, this.env.REFRESH_TTL_DAYS * 86_400, cookiePath(this.env));
          return rest;
        }
        return body;
      }),
    );
  }
}
