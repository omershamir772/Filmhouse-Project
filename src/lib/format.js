// View helpers, exposed to every template via app.locals.

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// Timestamps arrive as Date objects; DATE columns as 'YYYY-MM-DD' strings.
function parseDbDate(s) {
  if (!s) return null;
  return s instanceof Date ? s : new Date(s);
}

function fmtDate(s) {
  if (!s) return '';
  const iso = s instanceof Date ? s.toISOString() : String(s);
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

function fmtRange(start, end) {
  if (!start && !end) return 'Dates flexible';
  if (start && end && start !== end) return `${fmtDate(start)} – ${fmtDate(end)}`;
  return fmtDate(start || end);
}

function timeAgo(s) {
  const date = parseDbDate(s);
  if (!date) return '';
  const secs = Math.round((Date.now() - date.getTime()) / 1000);
  if (secs < 60) return 'just now';
  const units = [
    ['year', 31536000],
    ['month', 2592000],
    ['week', 604800],
    ['day', 86400],
    ['hour', 3600],
    ['minute', 60],
  ];
  for (const [name, size] of units) {
    const n = Math.floor(secs / size);
    if (n >= 1) return `${n} ${name}${n > 1 ? 's' : ''} ago`;
  }
  return 'just now';
}

function initials(name) {
  return String(name || '?')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join('');
}

// Split long text into paragraphs for display (escaping is still done by the template).
function paragraphs(text) {
  return String(text || '')
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
}

function excerpt(text, words = 40) {
  const parts = String(text || '').trim().split(/\s+/);
  return parts.length <= words ? parts.join(' ') : parts.slice(0, words).join(' ') + '…';
}

/** A member's crafts for display, with "Other" replaced by what they typed. */
function craftLabels(user) {
  return String(user.crafts || '')
    .split(',')
    .filter(Boolean)
    .map((c) => (c === 'Other' && user.craft_other ? user.craft_other : c));
}

/** "Current Student · Sapir College" (or just the school), for profile lines and cards. */
function affiliationLine(user, affiliations) {
  if (!user.school) return '';
  return user.affiliation ? `${affiliations[user.affiliation]} · ${user.school}` : user.school;
}

/** Where a bulletin is: "Remote / From home", "Haifa, Israel", or "" if unknown. */
function postPlace(post) {
  if (post.is_remote) return post.city || post.country ? `Remote / From home · ${[post.city, post.country].filter(Boolean).join(', ')}` : 'Remote / From home';
  return [post.city, post.country].filter(Boolean).join(', ');
}

/** Seconds → "M:SS" or "H:MM:SS". */
function fmtRuntime(seconds) {
  if (!seconds) return '';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = String(seconds % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

module.exports = { postPlace, craftLabels, affiliationLine, fmtRuntime, fmtDate, fmtRange, timeAgo, initials, paragraphs, excerpt };
