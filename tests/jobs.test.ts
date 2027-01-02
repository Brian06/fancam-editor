import { describe, expect, it } from 'vitest';
import { MAX_SHARE, shareCount } from '../src/lib/jobs';

describe('saving several files with one tap', () => {
  it('takes every file when they fit', () => expect(shareCount([1e6, 2e6, 3e6])).toBe(3));
  it('stops before the total gets too big', () => expect(shareCount([MAX_SHARE / 2, MAX_SHARE / 2, 1])).toBe(2));
  it('always offers at least one, even a huge one', () => expect(shareCount([MAX_SHARE * 2, 1])).toBe(1));
  it('has nothing to save without files', () => expect(shareCount([])).toBe(0));
});
