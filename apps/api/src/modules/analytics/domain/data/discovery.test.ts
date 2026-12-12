import { describe, expect, it } from 'vitest';
import { label, personLikeHolders, personLikeTraders, roundRobin, type Candidate } from './discovery.js';

const c = (address: string, source: Candidate['source'] = 'top_holder'): Candidate => ({ address, source, label: 'x' });

describe('discovery', () => {
  it('takes top traders that look like people: no label, some trades, not thousands', () => {
    const traders = [
      { address: 'a', label: null, type: null, buys: 132_977, sells: 374_148 },
      { address: 'b', label: null, type: null, buys: 21, sells: 88 },
      { address: 'c', label: 'Binance', type: 'exchange', buys: 2, sells: 3 },
      { address: 'd', label: null, type: null, buys: 0, sells: 0 },
      { address: 'e', label: null, type: null, buys: 600, sells: 400 },
    ];
    expect(personLikeTraders(traders).map((t) => t.address)).toEqual(['b', 'e']);
  });

  it('takes top holders without a label (or a rank-only one)', () => {
    const holders = [{ address: 'a', label: null }, { address: 'b', label: 'Wallet 1' }, { address: 'c', label: 'Raydium Authority V4' }];
    expect(personLikeHolders(holders).map((h) => h.address)).toEqual(['a', 'b']);
  });

  it('labels people by token and source', () => {
    expect(label('JUP', 'top_trader')).toBe('JUP top trader');
    expect(label('BONK', 'top_holder')).toBe('BONK top holder');
    expect(label('BEAT', 'active_trader')).toBe('BEAT active trader');
  });

  it('takes one from each source in turn, skipping known and repeated addresses, up to the limit', () => {
    const lists = [[c('a1', 'active_trader'), c('a2', 'active_trader')], [c('t1', 'top_trader'), c('a1', 'top_trader'), c('t3', 'top_trader')], [c('h1'), c('h2')]];
    expect(roundRobin(lists, 10, new Set(['h2'])).map((x) => x.address)).toEqual(['a1', 't1', 'h1', 'a2', 't3']);
    expect(roundRobin(lists, 2).map((x) => x.address)).toEqual(['a1', 't1']);
  });
});
