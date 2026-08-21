/**
 * FreakyMustard HTTP layer.
 *
 * Production concerns handled here:
 *  - Render free-tier cold starts can take 30-50s: generous first-attempt
 *    timeout + automatic retry with backoff.
 *  - Request deduplication: identical in-flight GETs share one fetch.
 *  - Small TTL cache: shelves re-render instantly on back-navigation and
 *    we stop hammering the backend on every route change.
 *  - AbortController support for component unmounts.
 */

const DEFAULT_TIMEOUT = 45_000;
const MAX_RETRIES = 2;
const RETRY_BASE_DELAY = 1_200;

/** In-flight GET dedup: url -> Promise */
const inflight = new Map();

/** TTL cache: url -> { data, expires } */
const cache = new Map();
const CACHE_TTL = 5 * 60 * 1000; // 5 minutes
const CACHE_MAX = 120;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function cacheGet(url) {
  const hit = cache.get(url);
  if (!hit) return undefined;
  if (Date.now() > hit.expires) {
    cache.delete(url);
    return undefined;
  }
  return hit.data;
}

function cacheSet(url, data) {
  if (cache.size >= CACHE_MAX) {
    // Evict oldest entry (Map preserves insertion order)
    const oldest = cache.keys().next().value;
    cache.delete(oldest);
  }
  cache.set(url, { data, expires: Date.now() + CACHE_TTL });
}

/**
 * Drop cached entries (e.g. pull-to-refresh semantics).
 * @internal production code never calls this; kept as the HTTP-layer test reset helper.
 */
export function invalidateCache(prefix = '') {
  for (const key of [...cache.keys()]) {
    if (!prefix || key.startsWith(prefix)) cache.delete(key);
  }
}

/**
 * Fetch JSON with timeout, retries and dedup.
 *
 * Dedup semantics: identical concurrent GETs share ONE network request.
 * Caller abort signals never cancel the shared request — an aborted caller
 * just gets an AbortError back while the fetch finishes for everyone else
 * (and lands in the cache). This keeps StrictMode's double-effect mounts
 * from poisoning first loads.
 *
 * @param {string} url
 * @param {object} [options]
 * @param {number} [options.timeout]
 * @param {AbortSignal} [options.signal] only marks THIS caller's result as cancelled
 * @param {boolean} [options.cache] default true for GET
 * @param {number} [options.retries]
 */
export async function fetchJson(url, options = {}) {
  const {
    timeout = DEFAULT_TIMEOUT,
    signal,
    cache: useCache = true,
    retries = MAX_RETRIES,
  } = options;

  if (useCache) {
    const cached = cacheGet(url);
    if (cached !== undefined) return cached;
  }

  // Dedup identical in-flight requests
  if (inflight.has(url)) return inflight.get(url);

  const attempt = async () => {
    let lastError;
    for (let i = 0; i <= retries; i++) {
      // The internal controller serves the TIMEOUT only. Caller abort
      // signals are deliberately NOT chained into it: the request is
      // shared with every dedup'd caller of this URL, and letting one
      // caller's unmount abort it killed the fetch for all of them
      // (React StrictMode's mount → abort → remount cycle made every
      // first page-load fail with "signal is aborted without reason").
      // Callers that abort get a per-caller AbortError from the wrapper
      // below, while the shared request completes in the background and
      // warms the cache for the next caller.
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort('timeout'), timeout);

      try {
        const res = await fetch(url, { signal: controller.signal });
        if (!res.ok) {
          throw new Error(
            res.status === 404
              ? 'Content not found on server.'
              : `Server responded with ${res.status}.`
          );
        }
        const data = await res.json();
        if (useCache) cacheSet(url, data);
        return data;
      } catch (err) {
        lastError = err;
        if (i < retries) {
          // Cold start or transient failure — back off and retry.
          await sleep(RETRY_BASE_DELAY * (i + 1));
        }
      } finally {
        clearTimeout(timer);
      }
    }
    throw normalizeError(lastError);
  };

  const promise = attempt().finally(() => inflight.delete(url));
  inflight.set(url, promise);

  // Per-caller view: an aborted caller must see a rejection (its guards
  // key off that) even though the shared request itself keeps running.
  // The rejection is immediate — we race the caller's signal against the
  // shared promise instead of waiting for the network to settle.
  if (!signal) return promise;
  const cancelled = () => {
    const err = new Error('The request was cancelled.');
    err.name = 'AbortError';
    return err;
  };
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(cancelled());
      return;
    }
    const onAbort = () => reject(cancelled());
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (data) => {
        signal.removeEventListener('abort', onAbort);
        if (signal.aborted) reject(cancelled());
        else resolve(data);
      },
      (err) => {
        signal.removeEventListener('abort', onAbort);
        if (signal.aborted) reject(cancelled());
        else reject(err);
      }
    );
  });
}

function normalizeError(err) {
  if (!err) return new Error('Network request failed.');
  if (err === 'timeout' || err?.name === 'AbortError') {
    return new Error(
      'The server took too long to respond. It may be waking up from sleep — please try again in a few seconds.'
    );
  }
  return err instanceof Error ? err : new Error(String(err));
}
