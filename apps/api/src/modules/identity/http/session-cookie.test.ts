import { describe, expect, it } from 'vitest';
import { cookiePath } from './session-cookie.js';

describe('cookiePath', () => {
  it('follows the path the API is served under', () => {
    expect(cookiePath({ PUBLIC_API_URL: 'https://api.finorbit.app' })).toBe('/auth');
    expect(cookiePath({ PUBLIC_API_URL: 'https://solana.finorbit.app/api' })).toBe('/api/auth');
    expect(cookiePath({ PUBLIC_API_URL: 'https://solana.finorbit.app/api/' })).toBe('/api/auth');
  });
});
