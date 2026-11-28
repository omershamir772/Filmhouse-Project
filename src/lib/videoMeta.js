const { parseVideoUrl } = require('./video');

// Runtime (and title) for a YouTube or Vimeo link, so the Add Film form can fill them in.
// Vimeo's oEmbed endpoint needs no key. YouTube only exposes durations through its Data API, so
// that needs YOUTUBE_API_KEY; without it the browser falls back to YouTube's player API.

const cache = new Map();
const CACHE_LIMIT = 500;

/** ISO 8601 duration ("PT1H2M3S") → seconds. */
function parseIsoDuration(iso) {
  const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(String(iso || ''));
  if (!m) return null;
  const [, d = 0, h = 0, min = 0, s = 0] = m.map((v) => Number(v || 0));
  const total = d * 86400 + h * 3600 + min * 60 + s;
  return total > 0 ? total : null;
}

async function getJson(url, fetchImpl) {
  const res = await fetchImpl(url, { signal: AbortSignal.timeout(4000), headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function lookupVideo(rawUrl, { youtubeApiKey = '', fetchImpl = fetch } = {}) {
  const video = parseVideoUrl(rawUrl);
  if (!video) return null;
  const key = `${video.provider}:${video.id}`;
  if (cache.has(key)) return cache.get(key);

  let meta = { ...video, duration: null, title: null, source: null };
  try {
    if (video.provider === 'vimeo') {
      const data = await getJson(`https://vimeo.com/api/oembed.json?url=${encodeURIComponent(`https://vimeo.com/${video.id}`)}`, fetchImpl);
      meta = { ...meta, duration: Number(data.duration) || null, title: data.title || null, source: 'vimeo' };
    } else if (youtubeApiKey) {
      const data = await getJson(
        `https://www.googleapis.com/youtube/v3/videos?part=contentDetails,snippet&id=${encodeURIComponent(video.id)}&key=${encodeURIComponent(youtubeApiKey)}`,
        fetchImpl,
      );
      const item = data.items && data.items[0];
      if (item) meta = { ...meta, duration: parseIsoDuration(item.contentDetails?.duration), title: item.snippet?.title || null, source: 'youtube' };
    }
  } catch {
    return meta; // don't cache failures; the user can type the runtime
  }
  if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value);
  cache.set(key, meta);
  return meta;
}

/** "12:34", "1:02:03" or a plain number of minutes → seconds; null if empty, NaN if invalid. */
function parseRuntime(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  if (/^\d{1,3}$/.test(s)) return Number(s) * 60;
  const m = /^(?:(\d{1,2}):)?(\d{1,3}):([0-5]\d)$/.exec(s);
  if (!m) return NaN;
  return Number(m[1] || 0) * 3600 + Number(m[2]) * 60 + Number(m[3]);
}

module.exports = { lookupVideo, parseIsoDuration, parseRuntime };
