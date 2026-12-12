import { Injectable } from '@nestjs/common';
import type { RateLimiter } from '../kernel/rate-limiter.js';

const MAX_KEYS = 50_000;

/** Process-local sliding window. Enough for one replica; the port lets Valkey replace it. */
@Injectable()
export class MemoryRateLimiter implements RateLimiter {
  private readonly hits = new Map<string, number[]>();

  async hit(key: string, limit: number, windowSeconds: number): Promise<boolean> {
    const now = Date.now();
    const cutoff = now - windowSeconds * 1000;
    if (!this.hits.has(key) && this.hits.size >= MAX_KEYS) this.prune(cutoff);
    const recent = (this.hits.get(key) ?? []).filter((t) => t > cutoff);
    if (recent.length >= limit) {
      this.hits.set(key, recent);
      return false;
    }
    recent.push(now);
    this.hits.set(key, recent);
    return true;
  }

  private prune(cutoff: number): void {
    for (const [key, times] of this.hits) {
      if (times.every((t) => t <= cutoff)) this.hits.delete(key);
    }
    if (this.hits.size >= MAX_KEYS) {
      for (const key of [...this.hits.keys()].slice(0, MAX_KEYS / 2)) this.hits.delete(key);
    }
  }
}
