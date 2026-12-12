import { describe, expect, it } from 'vitest';
import { originalOption, permutation } from './participation.js';

const seeded = (values: number[]) => {
  let i = 0;
  return { int: (max: number) => values[i++ % values.length]! % max };
};

describe('permutation', () => {
  it('is always a rearrangement of 0..n-1', () => {
    for (const seed of [[0], [1, 2, 3], [9, 9, 9, 9], [5, 0, 4, 1]]) {
      expect([...permutation(5, seeded(seed))].sort()).toEqual([0, 1, 2, 3, 4]);
    }
  });

  it('can differ between participants', () => {
    expect(permutation(4, seeded([0, 0, 0]))).not.toEqual(permutation(4, seeded([1, 2, 0])));
  });
});

describe('originalOption', () => {
  it('maps what was shown back to the stored option', () => {
    expect(originalOption([2, 0, 1], 0)).toBe(2);
    expect(originalOption([2, 0, 1], 2)).toBe(1);
  });
  it('rejects positions that were never shown', () => {
    expect(originalOption([2, 0, 1], 3)).toBeNull();
    expect(originalOption([2, 0, 1], -1)).toBeNull();
  });
});
