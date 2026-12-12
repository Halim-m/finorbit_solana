import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Env } from '../../../shared/config/env.js';
import { hmacSha1Signature, percentEncode, signatureBaseString } from '../domain/x-oauth.js';
import { XOAuthClient } from './providers.js';

afterEach(() => vi.unstubAllGlobals());

describe('XOAuthClient.requestToken', () => {
  it('asks X for read access only, and signs that parameter', async () => {
    const calls: { url: string; authorization: string }[] = [];
    vi.stubGlobal('fetch', async (url: string, init: { headers: { authorization: string } }) => {
      calls.push({ url, authorization: init.headers.authorization });
      return new Response('oauth_token=tok-123&oauth_token_secret=sec-456&oauth_callback_confirmed=true');
    });
    const client = new XOAuthClient({ X_API_KEY: 'ck', X_API_SECRET: 'cs' } as Env);
    expect(await client.requestToken('https://api.example/social/x/callback')).toEqual({ token: 'tok-123', secret: 'sec-456' });

    const [call] = calls;
    expect(call!.url).toBe('https://api.x.com/oauth/request_token?x_auth_access_type=read');
    // the header's signature covers x_auth_access_type, so X accepts the request as sent
    const fields = Object.fromEntries([...call!.authorization.slice(6).matchAll(/(\w+)="([^"]*)"/g)].map((m) => [m[1]!, decodeURIComponent(m[2]!)]));
    const { oauth_signature: signature, ...protocol } = fields;
    const base = signatureBaseString('POST', 'https://api.x.com/oauth/request_token', [...Object.entries(protocol), ['x_auth_access_type', 'read']]);
    expect(signature).toBe(hmacSha1Signature(base, 'cs'));
    expect(percentEncode(protocol.oauth_callback!)).toBe(percentEncode('https://api.example/social/x/callback'));
  });
});
