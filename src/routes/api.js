const express = require('express');

const { rateLimit } = require('../lib/rateLimit');
const { lookupVideo } = require('../lib/videoMeta');
const { AFFILIATIONS } = require('../constants');

const router = express.Router();

// Small JSON endpoints used by forms. Members only, so they can't be used to scrape or as a proxy.
function requireMemberJson(req, res, next) {
  if (req.user) return next();
  res.status(401).json({ error: 'Sign in first.' });
}
const lookups = rateLimit('lookupsPerUser', (req) => req.user.id);

/**
 * Member search for crew tagging: enough detail (full name, @username, school, verified) to pick
 * the right person among people with similar names.
 */
router.get('/api/members', requireMemberJson, lookups, async (req, res) => {
  const q = String(req.query.q || '').trim().replace(/^@/, '').slice(0, 60);
  if (q.length < 2) return res.json({ members: [] });
  const rows = await req.app.locals.db.query(
    `SELECT username, display_name, school, affiliation, affiliation_verified_at IS NOT NULL AS verified
     FROM users
     WHERE suspended_at IS NULL
       AND (username ILIKE $1 || '%' OR display_name ILIKE '%' || $1 || '%' OR last_name ILIKE $1 || '%')
     ORDER BY (lower(username) = lower($1)) DESC, (username ILIKE $1 || '%') DESC, verified DESC, display_name
     LIMIT 8`,
    [q],
  );
  res.set('Cache-Control', 'no-store');
  res.json({
    members: rows.map((m) => ({
      username: m.username,
      name: m.display_name,
      initials: m.display_name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join(''),
      school: m.school || null,
      affiliation: m.affiliation ? AFFILIATIONS[m.affiliation] : null,
      verified: m.verified,
    })),
  });
});

/** Runtime/title for a pasted YouTube or Vimeo link. */
router.get('/api/video-meta', requireMemberJson, lookups, async (req, res) => {
  const meta = await lookupVideo(String(req.query.url || ''), { youtubeApiKey: req.app.locals.config.features.youtubeApiKey });
  if (!meta) return res.status(400).json({ error: 'Not a YouTube or Vimeo link.' });
  res.json(meta);
});

module.exports = router;
