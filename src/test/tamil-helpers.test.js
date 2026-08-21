import { describe, it, expect } from 'vitest';
import { qualityLabel, sortQualities, qualitiesFromFiles } from '../components/QualityPicker';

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

describe('qualitiesFromFiles', () => {
  const FILES = [
    { name: 'Moviesda.Mobi - Pyaar Prema Kalyanam 2026 Original 360p HD.mp4', link: 'f360' },
    { name: 'Moviesda.Mobi - Pyaar Prema Kalyanam 2026 Original 1080p HD.mp4', link: 'f1080' },
    { name: 'Moviesda.Mobi - Pyaar Prema Kalyanam 2026 Original 720p HD.mp4', link: 'f720' },
    { name: 'A', link: 'nav-a' }, // navigation junk row
    { name: 'B', link: 'nav-b' },
    { name: 'Sample 720p', link: 'sample' }, // sample rip
  ];

  it('derives sorted resolution chips from file names, dropping junk rows', () => {
    const out = qualitiesFromFiles(FILES);
    expect(out.map((q) => q.label)).toEqual(['1080p', '720p', '360p']);
    expect(out[0].link).toBe('f1080');
    expect(out.every((q) => q.link.startsWith('f'))).toBe(true);
  });

  it('returns [] when fewer than two distinct resolutions exist', () => {
    expect(
      qualitiesFromFiles([
        { name: 'A', link: 'x' },
        { name: 'Movie 720p.mp4', link: 'only' },
      ])
    ).toEqual([]);
    expect(qualitiesFromFiles(null)).toEqual([]);
  });
});
