import { describe, expect, it } from 'vitest';
import { CheckHealth } from './check-health.js';

describe('CheckHealth', () => {
  it('is ok while the database answers', async () => {
    const health = new CheckHealth({ isUp: async () => true });
    await expect(health.execute()).resolves.toEqual({ status: 'ok', database: 'up' });
  });

  it('reports degraded when it does not', async () => {
    const health = new CheckHealth({ isUp: async () => false });
    await expect(health.execute()).resolves.toEqual({ status: 'degraded', database: 'down' });
  });
});
