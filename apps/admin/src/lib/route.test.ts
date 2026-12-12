import { describe, expect, it } from 'vitest';
import type { View } from './hooks';
import { fromHash, section, toHash } from './route';

describe('hash routes', () => {
  it('round-trips every view that fits in a URL', () => {
    const views: View[] = [
      { kind: 'overview' }, { kind: 'people' }, { kind: 'person', id: 12 }, { kind: 'segments' }, { kind: 'list' }, { kind: 'edit', id: 5 },
      { kind: 'edit', id: 0 }, { kind: 'analysis' }, { kind: 'wallets' }, { kind: 'tracking' }, { kind: 'tracking', id: 3 }, { kind: 'boards' },
      { kind: 'tasks' }, { kind: 'users' }, { kind: 'support' }, { kind: 'data' }, { kind: 'data', tab: 'trades' }, { kind: 'system' },
    ];
    for (const v of views) expect(fromHash(toHash(v))).toEqual(v);
  });

  it('opens the overview for anything unknown or memory-only', () => {
    expect(fromHash('')).toEqual({ kind: 'overview' });
    expect(fromHash('#/nope')).toEqual({ kind: 'overview' });
    expect(fromHash('#/person/abc')).toEqual({ kind: 'overview' });
    expect(fromHash(toHash({ kind: 'preview', draft: {} as never }))).toEqual({ kind: 'overview' });
  });

  it('names a payout from its id', () => {
    expect(fromHash('#/payout/7')).toEqual({ kind: 'payout', id: 7, title: 'Campaign #7' });
  });

  it('puts detail views under their list in the navigation', () => {
    expect(section({ kind: 'person', id: 1 })).toBe('people');
    expect(section({ kind: 'edit', id: 1 })).toBe('list');
    expect(section({ kind: 'system' })).toBe('system');
  });
});
