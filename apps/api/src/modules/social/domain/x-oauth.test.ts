import { createHash, createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  appReturnUrl, authenticateUrl, challengeCode, hmacSha1Signature, isAppPath, oauthHeader, parseAccessToken, parseRequestToken,
  percentEncode, readCallback, sameSecret, signatureBaseString, X_ACCESS_TOKEN_URL, X_REQUEST_TOKEN_URL,
} from './x-oauth.js';

/** The parameters of an `Authorization: OAuth …` header, decoded. */
const headerParams = (header: string) => {
  expect(header.startsWith('OAuth ')).toBe(true);
  return Object.fromEntries(header.slice(6).split(', ').map((p) => {
    const m = /^([\w%.~-]+)="([^"]*)"$/.exec(p)!;
    return [decodeURIComponent(m[1]!), decodeURIComponent(m[2]!)];
  }));
};

describe('OAuth 1.0a signing', () => {
  it('percent-encodes per RFC 3986', () => {
    expect(percentEncode('Ladies + Gentlemen')).toBe('Ladies%20%2B%20Gentlemen');
    expect(percentEncode("An encoded string!*'()")).toBe('An%20encoded%20string%21%2A%27%28%29');
    expect(percentEncode('Dogs, Cats & Mice')).toBe('Dogs%2C%20Cats%20%26%20Mice');
    expect(percentEncode('☃')).toBe('%E2%98%83');
    expect(percentEncode('AZaz09-._~')).toBe('AZaz09-._~');
  });

  it('builds the base string of RFC 5849 §3.4.1.1, duplicate names sorted by value', () => {
    const params: [string, string][] = [
      ['b5', '=%3D'], ['a3', 'a'], ['c@', ''], ['a2', 'r b'], ['c2', ''], ['a3', '2 q'],
      ['oauth_consumer_key', '9djdj82h48djs9d2'], ['oauth_token', 'kkk9d7dh3k39sjv7'], ['oauth_signature_method', 'HMAC-SHA1'],
      ['oauth_timestamp', '137131201'], ['oauth_nonce', '7d8f3e4a'],
    ];
    expect(signatureBaseString('post', 'http://example.com/request', params)).toBe(
      'POST&http%3A%2F%2Fexample.com%2Frequest&a2%3Dr%2520b%26a3%3D2%2520q%26a3%3Da%26b5%3D%253D%25253D%26c%2540%3D%26c2%3D%26oauth_consumer_key%3D9djdj82h48djs9d2%26oauth_nonce%3D7d8f3e4a%26oauth_signature_method%3DHMAC-SHA1%26oauth_timestamp%3D137131201%26oauth_token%3Dkkk9d7dh3k39sjv7',
    );
  });

  it('signs the example of X\'s "Creating a signature" docs', () => {
    const header = oauthHeader({
      method: 'POST', url: 'https://api.twitter.com/1.1/statuses/update.json',
      consumerKey: 'xvz1evFS4wEEPTGEFPHBog', consumerSecret: 'kAcSOqF21Fu85e7zjz7ZN2U4ZRhfV3WpwPAoE3Z7kBw',
      token: '370773112-GmHxMAgYyLbNEtIKZeRNFsMKPR9EyMZeS9weJAEb', tokenSecret: 'LswwdoUaIvS8ltyTt5jkRh4J50vUPVVHtR2YPi5kE',
      params: [['include_entities', 'true'], ['status', 'Hello Ladies + Gentlemen, a signed OAuth request!']],
      nonce: 'kYjzVBB8Y0ZFabxSWbWovY3uYSQ2pTgmZeNu2VS4cg', timestamp: 1318622958,
    });
    expect(headerParams(header)['oauth_signature']).toBe('hCtSmYh+iHYCEqBWrE7C7hYmtUk=');
    // the header lists the protocol parameters only, encoded and in order
    expect(header).toBe('OAuth oauth_consumer_key="xvz1evFS4wEEPTGEFPHBog", oauth_nonce="kYjzVBB8Y0ZFabxSWbWovY3uYSQ2pTgmZeNu2VS4cg", oauth_signature="hCtSmYh%2BiHYCEqBWrE7C7hYmtUk%3D", oauth_signature_method="HMAC-SHA1", oauth_timestamp="1318622958", oauth_token="370773112-GmHxMAgYyLbNEtIKZeRNFsMKPR9EyMZeS9weJAEb", oauth_version="1.0"');
  });

  it('keys the HMAC with consumer_secret&token_secret, empty before there is a token', () => {
    expect(hmacSha1Signature('base', 'c s', 't&s')).toBe(createHmac('sha1', 'c%20s&t%26s').update('base').digest('base64'));
    expect(hmacSha1Signature('base', 'cs')).toBe(createHmac('sha1', 'cs&').update('base').digest('base64'));
  });

  it('asks for a request token with the callback, and no token', () => {
    const before = Math.floor(Date.now() / 1000);
    const header = oauthHeader({ method: 'POST', url: X_REQUEST_TOKEN_URL, consumerKey: 'ck', consumerSecret: 'cs', oauth: { oauth_callback: 'https://api.example.com/social/x/callback' } });
    const p = headerParams(header);
    expect(Object.keys(p).sort()).toEqual(['oauth_callback', 'oauth_consumer_key', 'oauth_nonce', 'oauth_signature', 'oauth_signature_method', 'oauth_timestamp', 'oauth_version']);
    expect(p).toMatchObject({ oauth_callback: 'https://api.example.com/social/x/callback', oauth_signature_method: 'HMAC-SHA1', oauth_version: '1.0' });
    expect(p['oauth_nonce']).toMatch(/^[0-9a-f]{32}$/);
    expect(Number(p['oauth_timestamp'])).toBeGreaterThanOrEqual(before);
    expect(Number(p['oauth_timestamp'])).toBeLessThanOrEqual(Math.floor(Date.now() / 1000));
    // recomputed independently: base string over every protocol parameter but the signature, key "cs&"
    const { oauth_signature: sig, ...rest } = p;
    const enc = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
    const norm = Object.keys(rest).sort().map((k) => `${enc(k)}=${enc(rest[k]!)}`).join('&');
    expect(sig).toBe(createHmac('sha1', 'cs&').update(`POST&${enc(X_REQUEST_TOKEN_URL)}&${enc(norm)}`).digest('base64'));
    expect(oauthHeader({ method: 'POST', url: X_REQUEST_TOKEN_URL, consumerKey: 'ck', consumerSecret: 'cs' })).not.toBe(header);
  });

  it('trades the verifier signed with the request token secret', () => {
    const p = headerParams(oauthHeader({ method: 'POST', url: X_ACCESS_TOKEN_URL, consumerKey: 'ck', consumerSecret: 'cs', token: 'rt', tokenSecret: 'rts', oauth: { oauth_verifier: 'ver' }, nonce: 'n', timestamp: 1 }));
    expect(p).toMatchObject({ oauth_token: 'rt', oauth_verifier: 'ver' });
    const base = signatureBaseString('POST', X_ACCESS_TOKEN_URL, Object.entries(p).filter(([k]) => k !== 'oauth_signature'));
    expect(p['oauth_signature']).toBe(createHmac('sha1', 'cs&rts').update(base).digest('base64'));
  });
});

describe('what X answers', () => {
  it('takes the request token only when X confirmed the callback', () => {
    expect(parseRequestToken('oauth_token=NPcudxy0yU5T3tBzho7iCotZ3cnetKwcTIRlX0iwRl0&oauth_token_secret=veNRnAWe6inFuo8o2u8SLLZLjolYDmDP7SzL0YfYI&oauth_callback_confirmed=true'))
      .toEqual({ token: 'NPcudxy0yU5T3tBzho7iCotZ3cnetKwcTIRlX0iwRl0', secret: 'veNRnAWe6inFuo8o2u8SLLZLjolYDmDP7SzL0YfYI' });
    for (const bad of ['oauth_token=a&oauth_token_secret=b', 'oauth_token=a&oauth_token_secret=b&oauth_callback_confirmed=false', 'oauth_token_secret=b&oauth_callback_confirmed=true', 'oauth_token=a%20b&oauth_token_secret=b&oauth_callback_confirmed=true', '<html>', '']) {
      expect(parseRequestToken(bad)).toBeNull();
    }
  });

  it('reads who approved from the access token answer', () => {
    expect(parseAccessToken('oauth_token=6253282-eWudHldSbIaelX7swmsiHImEL4KinwaGloHANdrY&oauth_token_secret=2EEfA6BG3ly3sR3RjE0IBSnlQu4ZrUzPiYKmrkVU&user_id=6253282&screen_name=twitterapi'))
      .toEqual({ id: '6253282', username: 'twitterapi' });
    for (const bad of ['user_id=abc&screen_name=x', 'user_id=1&screen_name=a%20b', 'user_id=1', 'screen_name=x', '']) expect(parseAccessToken(bad)).toBeNull();
  });

  it('reads the callback: approved, denied, or nothing usable', () => {
    expect(readCallback({ oauth_token: 'tok', oauth_verifier: 'ver' })).toEqual({ kind: 'approved', token: 'tok', verifier: 'ver' });
    expect(readCallback({ denied: 'tok' })).toEqual({ kind: 'denied', token: 'tok' });
    expect(readCallback({ denied: 'tok', oauth_token: 'tok', oauth_verifier: 'ver' })).toEqual({ kind: 'denied', token: 'tok' });
    expect(readCallback({ denied: '' })).toEqual({ kind: 'denied', token: null });
    expect(readCallback({ oauth_token: 'tok' })).toEqual({ kind: 'invalid', token: 'tok' });
    expect(readCallback({ oauth_verifier: 'ver' })).toEqual({ kind: 'invalid', token: null });
    expect(readCallback({ oauth_token: 'a b', oauth_verifier: 'ver' })).toEqual({ kind: 'invalid', token: null });
    expect(readCallback({ oauth_token: 'tok', oauth_verifier: 'v'.repeat(201) })).toEqual({ kind: 'invalid', token: 'tok' });
    expect(readCallback({})).toEqual({ kind: 'invalid', token: null });
  });
});

describe('request token as the state', () => {
  it('is kept only as its hash, and sends the browser to X\'s authorize page', () => {
    expect(challengeCode('tok')).toBe(`x1.${createHash('sha256').update('tok').digest('base64url')}`);
    expect(challengeCode('tok')).not.toContain('tok');
    expect(authenticateUrl('a+b')).toBe('https://api.x.com/oauth/authenticate?oauth_token=a%2Bb');
  });

  it('compares secrets whole, whatever their length', () => {
    expect(sameSecret('abc', 'abc')).toBe(true);
    expect(sameSecret('abc', 'abd')).toBe(false);
    expect(sameSecret('abc', 'abcd')).toBe(false);
    expect(sameSecret('', 'a')).toBe(false);
  });
});

describe('URLs', () => {
  it('sends the browser back to a page of the web app, adding how it went', () => {
    expect(appReturnUrl('https://app.example.com', null, { ok: true })).toBe('https://app.example.com/account/?x=linked');
    expect(appReturnUrl('https://app.example.com/somewhere/', '/steps/?id=7', { ok: false, reason: 'taken' })).toBe('https://app.example.com/steps/?id=7&x=error&reason=taken');
    expect(appReturnUrl('https://app.example.com', '/steps/?id=7&x=error&reason=denied', { ok: true })).toBe('https://app.example.com/steps/?id=7&x=linked');
  });

  it('never sends it to another site', () => {
    for (const evil of ['https://evil.example', '//evil.example/x', '/\\evil.example', '/%2F/evil.example', 'javascript:alert(1)', 'steps/', '/steps/#frag', `/${'a'.repeat(200)}`, '/a b']) {
      expect(new URL(appReturnUrl('https://app.example.com', evil, { ok: true })).origin).toBe('https://app.example.com');
    }
    expect(isAppPath('//evil.example')).toBe(false);
    expect(isAppPath('/\\evil.example')).toBe(false);
    expect(isAppPath('https://evil.example')).toBe(false);
    expect(isAppPath('/steps/?id=7')).toBe(true);
    expect(appReturnUrl('https://app.example.com', '//evil.example', { ok: true })).toBe('https://app.example.com/account/?x=linked');
  });
});
