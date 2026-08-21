import { Server, Loader2 } from 'lucide-react';

/**
 * Extract the parenthesised token from a Tamil quality name,
 * e.g. "Pyaar Prema Kalyanam (1080p HD)" -> "1080p HD".
 * Falls back to the raw name when no "(...)" token exists.
 */
// eslint-disable-next-line react-refresh/only-export-components -- pure helpers are unit-tested straight from this file
export function qualityLabel(name) {
  if (typeof name !== 'string') return '';
  const match = name.match(/\(([^)]+)\)/);
  return match ? match[1].trim() : name;
}

/** Resolution number from a label ("1080p HD" -> 1080); null when absent. */
const resolutionOf = (label) => {
  const text = typeof label === 'string' ? label : '';
  const match = text.match(/(\d{3,4})\s*p/i);
  return match ? parseInt(match[1], 10) : null;
};

/**
 * Derive quality chips from FILE rows when the movie exposes a single
 * quality folder (the common Moviesda layout: one "Original HD" folder
 * containing 360p/720p/1080p encodes). Keeps only plausible video files,
 * labels each by its embedded resolution token, dedupes + sorts desc.
 * Returns [] when fewer than two distinct resolutions exist.
 */
// eslint-disable-next-line react-refresh/only-export-components -- pure helpers are unit-tested straight from this file
export function qualitiesFromFiles(files) {
  const candidates = (Array.isArray(files) ? files : []).filter(
    (f) => f?.name?.length > 3 && !/sample/i.test(f.name)
  );
  const seen = new Map();
  for (const file of candidates) {
    const res = resolutionOf(file.name);
    if (res === null) continue;
    const label = `${res}p`;
    if (!seen.has(label)) seen.set(label, { label, link: file.link });
  }
  // A single resolution is no "choice" — the picker hides below two chips.
  if (seen.size < 2) return [];
  return sortQualities([...seen.values()]).filter((q) => q.link);
}

/**
 * Sort quality entries by extracted resolution number (desc); entries without
 * a resolution go LAST, stably. Dedupes by label keeping the first occurrence.
 * Returns a new array; accepts {label} objects or bare strings.
 */
// eslint-disable-next-line react-refresh/only-export-components -- pure helpers are unit-tested straight from this file
export function sortQualities(list) {
  const labelOf = (q) => (typeof q === 'string' ? q : (q?.label ?? ''));
  const seen = new Set();
  const deduped = [];
  (list || []).forEach((item) => {
    const label = labelOf(item);
    if (!label || seen.has(label)) return;
    seen.add(label);
    deduped.push(item);
  });
  // Array#sort is stable in every modern runtime, so equal/unnumbered items
  // keep their relative order.
  return [...deduped].sort((a, b) => {
    const ra = resolutionOf(labelOf(a));
    const rb = resolutionOf(labelOf(b));
    if (ra === null && rb === null) return 0;
    if (ra === null) return 1;
    if (rb === null) return -1;
    return rb - ra;
  });
}

/**
 * Quality chip row for the Tamil watch page, styled after WatchEnglish's
 * server picker. Hidden entirely while fewer than two variants exist.
 */
export default function QualityPicker({ qualities = [], onSelect, loading = false }) {
  if (!Array.isArray(qualities) || qualities.length < 2) return null;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="flex items-center gap-1.5 text-xs font-bold text-slate-400 uppercase tracking-wider mr-1">
        <Server size={13} /> Quality
      </span>
      {qualities.map((q) => (
        <button
          key={q.label}
          onClick={() => onSelect?.(q.label, q.link)}
          aria-pressed={!!q.active}
          disabled={loading}
          className={`px-4 py-2 rounded-lg text-xs font-bold border transition-all duration-200 cursor-pointer disabled:opacity-60 ${
            q.active
              ? 'bg-brand-500 border-brand-400 text-white shadow-glow'
              : 'bg-ink-800 border-ink-700 text-slate-300 hover:border-brand-500/40 hover:text-white'
          }`}
        >
          {q.label}
        </button>
      ))}
      {loading && <Loader2 size={13} className="animate-spin text-brand-400" />}
    </div>
  );
}
