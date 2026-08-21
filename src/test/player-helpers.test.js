import { describe, it, expect } from 'vitest';
import { upNextTick } from '../components/VideoPlayer';

describe('upNextTick', () => {
  it('decrements 10 to 9', () => {
    expect(upNextTick(10)).toBe(9);
  });

  it('decrements 1 to 0', () => {
    expect(upNextTick(1)).toBe(0);
  });

  it('stays at 0 (never goes negative)', () => {
    expect(upNextTick(0)).toBe(0);
  });
});
