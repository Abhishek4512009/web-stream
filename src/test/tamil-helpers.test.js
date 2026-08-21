import { describe, it, expect } from 'vitest';
import { qualityLabel, sortQualities } from '../components/QualityPicker';

describe('qualityLabel', () => {
  it('extracts the parenthesised token', () => {
    expect(qualityLabel('Foo (1080p HD)')).toBe('1080p HD');
  });
  it('falls back to the raw name when no token exists', () => {
    expect(qualityLabel('Foo')).toBe('Foo');
  });
});

describe('sortQualities', () => {
  it('sorts by resolution desc with unnumbered entries last', () => {
    const list = [{ label: '720p' }, { label: 'Original' }, { label: '1080p' }];
    expect(sortQualities(list).map((q) => q.label)).toEqual(['1080p', '720p', 'Original']);
  });
  it('dedupes repeated labels keeping the first occurrence', () => {
    const list = [
      { label: '720p', link: 'a' },
      { label: '1080p', link: 'b' },
      { label: '720p', link: 'c' },
    ];
    const sorted = sortQualities(list);
    expect(sorted).toHaveLength(2);
    expect(sorted.map((q) => q.label)).toEqual(['1080p', '720p']);
    expect(sorted[1].link).toBe('a');
  });
});
