function wordCount(text) {
  const words = String(text || '').trim().match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu);
  return words ? words.length : 0;
}

// Usernames keep the capitalisation people choose (OmerCohen, SIVANtest) but are unique
// regardless of case (enforced by a unique index on lower(username)). Dots are allowed between
// other characters, not at the ends or doubled.
const USERNAME_RE = /^(?=.{3,24}$)[A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)*$/;

function cleanUsername(s) {
  return String(s || '').trim().replace(/^@/, '');
}
const LETTERBOXD_RE = /^[A-Za-z0-9_]{2,30}$/;

// Accept either a bare Letterboxd username or a full profile URL.
function parseLetterboxd(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  const m = s.match(/letterboxd\.com\/([A-Za-z0-9_]+)/i);
  const name = m ? m[1] : s.replace(/^@/, '');
  return LETTERBOXD_RE.test(name) ? name : null;
}

function isIsoDate(s) {
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
}

function toList(value) {
  if (value === undefined || value === null || value === '') return [];
  return Array.isArray(value) ? value : [value];
}

module.exports = { wordCount, cleanUsername, USERNAME_RE, parseLetterboxd, isIsoDate, toList };
