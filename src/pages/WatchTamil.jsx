import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Share2, Film, BadgeCheck, Download } from 'lucide-react';
import { getAutoStream, getQualities, getFilesForQuality, getStreamForFile } from '../api/tamilApi';
import QualityPicker, {
  qualityLabel,
  sortQualities,
  qualitiesFromFiles,
} from '../components/QualityPicker';
import { useApp } from '../context/AppContext';
import { usePageMeta } from '../hooks';
import { cleanTitle } from '../lib/format';
import { triggerDownload } from '../lib/download';
import VideoPlayer from '../components/VideoPlayer';
import Button from '../components/ui/Button';
import Badge from '../components/ui/Badge';
import { ErrorState } from '../components/ui/States';

/**
 * Tamil watch page.
 * Resolves the best-quality direct stream from the backend, plays it in
 * the custom player, and saves REAL progress (seconds watched / duration)
 * so Continue Watching can resume from the right position. Quality variants
 * (/details -> /files -> /stream) let the user switch resolution without
 * losing their place.
 */
export default function WatchTamil() {
  const { encodedUrl } = useParams();
  const [searchParams] = useSearchParams();
  const rawTitle = searchParams.get('title') || 'Tamil Movie';
  const navigate = useNavigate();
  const { saveProgress, showToast, continueWatching } = useApp();

  const [streamUrl, setStreamUrl] = useState(null);
  const [downloadUrl, setDownloadUrl] = useState(null);
  const [quality, setQuality] = useState('');
  const [serverLabel, setServerLabel] = useState('');
  const [filename, setFilename] = useState('');
  const [poster, setPoster] = useState(null);
  const [desc, setDesc] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // Quality picker state: sorted variant list + which one the user picked.
  const [qualities, setQualities] = useState([]);
  const [pickedQuality, setPickedQuality] = useState('');
  const [switching, setSwitching] = useState(false);
  // Remembers the live playback position so a quality swap resumes in place.
  const lastPosRef = useRef(0);
  // Poster URL that failed to load (hidden instead of showing a broken img).
  const [brokenPoster, setBrokenPoster] = useState(null);

  const itemId = encodeURIComponent(decodeURIComponent(encodedUrl));
  const watchLink = `/watch/tamil/${itemId}?title=${encodeURIComponent(rawTitle)}`;
  const title = cleanTitle(rawTitle);

  usePageMeta(`${title} — FreakyMustard`);

  // Resume position from Continue Watching (seconds, if we stored them).
  const [resumeAt, setResumeAt] = useState(0);
  useEffect(() => {
    const existing = continueWatching.find((x) => x.id === itemId);
    if (existing?.positionSec && existing?.durationSec) {
      // One-time resume restore on mount.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setResumeAt(existing.positionSec);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const link = decodeURIComponent(encodedUrl);

    const resolve = async () => {
      setLoading(true);
      setError(null);
      try {
        const result = await getAutoStream(link, controller.signal);
        if (!result?.stream_url) throw new Error('No stream could be resolved for this movie.');
        setStreamUrl(result.stream_url);
        // Signed relay link served by our backend (resumable attachment).
        setDownloadUrl(result.download_url || null);
        setQuality(result.quality || '');
        setServerLabel(result.server_label || '');
        setFilename(result.filename || '');
        setPoster(result.poster || null);
        setDesc(result.desc || '');

        // Mark as started (progress filled in as the user actually watches).
        saveProgress({
          id: itemId,
          title: rawTitle,
          type: 'tamil',
          poster: result.poster,
          progress: null,
          watchLink,
        });
      } catch (err) {
        if (!controller.signal.aborted) setError(err.message);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }

      // Quality variants are a nice-to-have: resolve them alongside the
      // stream but never fail the page when /details hiccups.
      try {
        const rows = await getQualities(link, controller.signal);
        if (!controller.signal.aborted && Array.isArray(rows)) {
          setQualities(
            sortQualities(rows.map((q) => ({ label: qualityLabel(q.name), link: q.link })))
          );
          // Common Moviesda layout: ONE quality folder ("Original HD") that
          // holds several resolution encodes. /details alone can't offer a
          // choice then — look inside the folder and derive 360p/720p/1080p
          // chips from the file names instead.
          if (rows.length <= 1 && rows[0]?.link) {
            try {
              const files = await getFilesForQuality(rows[0].link, controller.signal);
              const derived = qualitiesFromFiles(files);
              if (!controller.signal.aborted && derived.length >= 2) {
                setQualities(derived);
              }
            } catch {
              /* folder unreadable — picker stays as-is */
            }
          }
        }
      } catch {
        /* no quality list — the picker simply stays hidden */
      }
    };

    resolve();
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [encodedUrl]);

  // Real progress: throttled by the player (~5s), saved with position.
  const handleProgress = useCallback(
    (seconds, duration) => {
      lastPosRef.current = seconds;
      if (!duration || duration <= 0) return;
      const pct = Math.round((seconds / duration) * 100);
      saveProgress({
        id: itemId,
        title: rawTitle,
        type: 'tamil',
        poster,
        progress: pct,
        positionSec: Math.floor(seconds),
        durationSec: Math.floor(duration),
        watchLink,
      });
    },
    [itemId, rawTitle, poster, watchLink, saveProgress]
  );

  /**
   * Quality switch: /details link -> /files (filter nav/sample junk) ->
   * /stream. Swapping src remounts VideoPlayer via key={streamUrl}, so we
   * snapshot the current position into resumeAt first to keep playback
   * continuous.
   */
  const selectQuality = async (label, link) => {
    if (switching || !link) return;
    setSwitching(true);
    try {
      const files = await getFilesForQuality(link);
      // /files rows are contaminated with single-letter A–Z navigation rows
      // and 'sample' rips — keep plausible video files only.
      const candidates = (Array.isArray(files) ? files : []).filter(
        (f) => f.name?.length > 3 && !/sample/i.test(f.name)
      );
      if (!candidates.length) throw new Error('No usable file for this quality.');
      // Prefer the richest encode; ties keep their upstream order.
      const rank = (name) => {
        const n = name.toLowerCase();
        if (n.includes('1080')) return 0;
        if (n.includes('720')) return 1;
        if (n.includes('640')) return 2;
        if (n.includes('480')) return 3;
        if (n.includes('original')) return 4;
        if (n.includes('hd')) return 5;
        return 6;
      };
      candidates.sort((a, b) => rank(a.name) - rank(b.name));

      const res = await getStreamForFile(candidates[0].link);
      // Remember where the user is BEFORE swapping src so playback continues
      // from the current position after the remount.
      setResumeAt(lastPosRef.current);
      setStreamUrl(res.stream_url);
      setDownloadUrl(res.download_url || null);
      setServerLabel(res.server_label || '');
      setPickedQuality(label);
    } catch {
      showToast('Could not switch quality — staying on the current stream.', 'error');
    } finally {
      setSwitching(false);
    }
  };

  const handleShare = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      showToast('Watch link copied to clipboard', 'success');
    } catch {
      showToast('Could not copy the link', 'error');
    }
  };

  const handleDownloadStart = () => {
    showToast('Download started — the FreakyMustard server is fetching the video.', 'success');
  };

  const handleDownloadError = () => {
    showToast(
      'Download failed — the stream link may have expired. Reload the page and try again.',
      'error'
    );
  };

  // Active chip: what the user picked, else the auto-stream's own quality.
  const activeQuality =
    pickedQuality ||
    qualities.find((q) => q.label && (quality || '').toLowerCase().includes(q.label.toLowerCase()))
      ?.label ||
    quality;
  const pickerEntries = qualities.map((q) => ({
    ...q,
    active: !!activeQuality && q.label === activeQuality,
  }));

  return (
    <div className="min-h-screen bg-ink-950 flex flex-col">
      {/* Header */}
      <div className="px-4 md:px-10 pt-6 md:pt-8 pb-4 flex items-center justify-between gap-4">
        <div className="flex items-center gap-4 min-w-0">
          <button
            onClick={() => navigate(-1)}
            aria-label="Go back"
            className="p-2.5 bg-ink-800 hover:bg-ink-700 rounded-full transition-colors cursor-pointer shrink-0"
          >
            <ArrowLeft size={20} />
          </button>
          <div className="min-w-0">
            <h1 className="text-xl md:text-2xl font-black text-white truncate font-display">
              {title}
            </h1>
            <div className="flex items-center gap-2 mt-0.5">
              {quality && (
                <Badge tone="success">
                  <BadgeCheck size={11} /> {quality}
                </Badge>
              )}
              <Badge tone="neutral">Direct stream</Badge>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Button variant="secondary" size="sm" onClick={handleShare}>
            <Share2 size={14} /> <span className="hidden sm:inline">Share</span>
          </Button>
          {downloadUrl && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() =>
                triggerDownload(downloadUrl, {
                  onStarted: handleDownloadStart,
                  onError: () =>
                    showToast(
                      'Download failed — the stream link may have expired. Reload the page and try again.',
                      'error'
                    ),
                })
              }
            >
              <Download size={14} /> <span className="hidden sm:inline">Download</span>
            </Button>
          )}
        </div>
      </div>

      {/* Player */}
      <div className="px-4 md:px-10 max-w-[1400px] w-full mx-auto">
        <div className="relative aspect-video bg-black rounded-2xl overflow-hidden border border-ink-700 shadow-card">
          {loading ? (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-5 px-6 text-center">
              <div className="relative w-16 h-16">
                <div className="absolute inset-0 border-4 border-brand-500/15 rounded-full" />
                <div className="absolute inset-0 border-4 border-t-brand-500 rounded-full animate-spin" />
                <Film
                  className="absolute inset-0 m-auto text-brand-400 animate-pulse-soft"
                  size={22}
                />
              </div>
              <div>
                <p className="text-white font-bold mb-1">Resolving best quality stream…</p>
                <p className="text-xs text-slate-500 max-w-xs">
                  The backend scans mirrors for the highest-quality file. Cold starts can take up to
                  a minute.
                </p>
              </div>
            </div>
          ) : error ? (
            <div className="absolute inset-0 overflow-y-auto flex items-center justify-center">
              <ErrorState compact message={error} onRetry={() => window.location.reload()} />
            </div>
          ) : streamUrl ? (
            <VideoPlayer
              key={streamUrl}
              src={streamUrl}
              poster={poster}
              title={title}
              initialTime={resumeAt}
              onProgress={handleProgress}
              downloadUrl={downloadUrl}
              onDownload={handleDownloadStart}
              onDownloadError={handleDownloadError}
            />
          ) : null}
        </div>

        {/* Quality picker */}
        {!loading && !error && (
          <div className="mt-4">
            <QualityPicker qualities={pickerEntries} onSelect={selectQuality} loading={switching} />
          </div>
        )}

        {/* Player tips */}
        {!loading && !error && (
          <div className="mt-4 mb-10 flex flex-wrap gap-x-5 gap-y-1.5 text-[11px] text-slate-500">
            <span>
              <kbd className="px-1.5 py-0.5 bg-ink-800 rounded border border-ink-700 font-mono">
                Space
              </kbd>{' '}
              play/pause
            </span>
            <span>
              <kbd className="px-1.5 py-0.5 bg-ink-800 rounded border border-ink-700 font-mono">
                ←
              </kbd>
              /
              <kbd className="px-1.5 py-0.5 bg-ink-800 rounded border border-ink-700 font-mono">
                →
              </kbd>{' '}
              seek 10s
            </span>
            <span>
              <kbd className="px-1.5 py-0.5 bg-ink-800 rounded border border-ink-700 font-mono">
                F
              </kbd>{' '}
              fullscreen
            </span>
            <span>
              <kbd className="px-1.5 py-0.5 bg-ink-800 rounded border border-ink-700 font-mono">
                M
              </kbd>{' '}
              mute
            </span>
            <span>Double-tap sides to seek</span>
          </div>
        )}
      </div>

      {/* About card */}
      {(desc || poster || quality) && (
        <section className="mt-6 mb-10 max-w-[1400px] w-full mx-auto px-4 md:px-10">
          <div className="bg-ink-900/70 border border-ink-700/60 rounded-2xl p-5 md:p-6">
            <h2 className="text-sm font-bold text-slate-300 uppercase tracking-wider mb-3">
              About
            </h2>
            <div className="flex gap-5">
              {poster && brokenPoster !== poster && (
                <img
                  src={poster}
                  alt={`${title} poster`}
                  onError={() => setBrokenPoster(poster)}
                  className="hidden sm:block w-24 shrink-0 aspect-[2/3] object-cover rounded-xl border border-ink-700"
                />
              )}
              <div className="min-w-0">
                {desc && <p className="text-sm text-slate-300 leading-relaxed mb-3">{desc}</p>}
                <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                  {activeQuality && (
                    <Badge tone="success">
                      <BadgeCheck size={11} /> {activeQuality}
                    </Badge>
                  )}
                  {serverLabel && <Badge tone="neutral">{serverLabel}</Badge>}
                  {filename && (
                    <span className="truncate max-w-full font-mono text-[11px] text-slate-500">
                      {filename}
                    </span>
                  )}
                </div>
              </div>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
