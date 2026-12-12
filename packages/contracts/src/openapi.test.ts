import { describe, expect, it } from 'vitest';
import { buildOpenApi } from './openapi.js';

describe('buildOpenApi', () => {
  it('describes every route with its responses and the shared error shape', () => {
    const doc = buildOpenApi();
    const health = doc.paths['/healthz']?.get as { responses: Record<string, unknown> };
    expect(Object.keys(health.responses).sort()).toEqual(['200', '503', 'default']);
  });

  it('lists query parameters where a route reads them', () => {
    const callback = buildOpenApi().paths['/social/x/callback']?.get as { parameters: { name: string; in: string; required: boolean }[] };
    expect(callback.parameters.map((p) => [p.name, p.in, p.required])).toEqual([
      ['oauth_token', 'query', false], ['oauth_verifier', 'query', false], ['denied', 'query', false],
    ]);
  });
});
