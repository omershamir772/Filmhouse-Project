const express = require('express');

const { requireAuth, requireVerified } = require('../lib/auth');
const { consume } = require('../lib/rateLimit');
const {
  MAX_MESSAGE_LENGTH,
  findConversation,
  findOrCreateConversation,
  isBlockedBetween,
  markRead,
  loadContext,
  withContexts,
} = require('../lib/messages');

const router = express.Router();
const PAGE = 200;

// ---------- Inbox ----------

router.get('/messages', requireAuth, async (req, res) => {
  const db = req.app.locals.db;
  const conversations = await db.query(
    `SELECT c.id, c.last_message_at,
       o.username, o.display_name, o.school,
       (CASE WHEN c.user_a = $1 THEN c.last_message_at > c.a_last_read_at ELSE c.last_message_at > c.b_last_read_at END) AS unread,
       last.body AS last_body, last.sender_id = $1 AS last_mine
     FROM conversations c
     JOIN users o ON o.id = CASE WHEN c.user_a = $1 THEN c.user_b ELSE c.user_a END
     LEFT JOIN LATERAL (
       SELECT body, sender_id FROM messages m WHERE m.conversation_id = c.id AND m.hidden_at IS NULL ORDER BY m.id DESC LIMIT 1
     ) last ON true
     WHERE $1 IN (c.user_a, c.user_b) AND o.suspended_at IS NULL AND last.body IS NOT NULL
     ORDER BY c.last_message_at DESC LIMIT 200`,
    [req.user.id],
  );
  res.set('Cache-Control', 'no-store');
  res.render('messages/index', { title: 'Messages', conversations });
});

// ---------- One conversation ----------

async function loadOther(req, res, next) {
  const other = await req.app.locals.db.one('SELECT * FROM users WHERE lower(username) = lower($1) AND suspended_at IS NULL', [
    String(req.params.username),
  ]);
  if (!other || other.id === req.user.id) return next('route');
  req.other = other;
  next();
}

async function threadMessages(db, conversation, afterId = 0) {
  if (!conversation) return [];
  const rows = await db.query(
    `SELECT * FROM (
       SELECT m.* FROM messages m WHERE m.conversation_id = $1 AND m.id > $2 ORDER BY m.id DESC LIMIT ${PAGE}
     ) recent ORDER BY id`,
    [conversation.id, afterId],
  );
  return withContexts(db, rows);
}

/** The bulletin or film a new message would be about, from ?post= / ?film= (or the form). */
async function requestedContext(db, src) {
  if (src.post) return loadContext(db, 'post', Number(src.post) || 0);
  if (src.film) return loadContext(db, 'film', Number(src.film) || 0);
  return null;
}

async function renderThread(req, res, status, { draft = '', errors = [] } = {}) {
  const db = req.app.locals.db;
  const conversation = await findConversation(db, req.user.id, req.other.id);
  const messages = await threadMessages(db, conversation);
  if (conversation) await markRead(db, conversation, req.user.id);
  const context = await requestedContext(db, { ...req.query, ...req.body });
  res.set('Cache-Control', 'no-store');
  res.status(status).render('messages/thread', {
    title: `Messages with ${req.other.display_name}`,
    other: req.other,
    messages,
    context,
    draft: draft || defaultDraft(context, req.other),
    errors,
    blocked: await isBlockedBetween(db, req.user.id, req.other.id),
  });
}

// A friendly opening line when starting from a bulletin or a film.
function defaultDraft(context, other) {
  if (!context) return '';
  const first = other.first_name || other.display_name.split(' ')[0];
  return context.type === 'post'
    ? `Hi ${first}, I saw your bulletin “${context.title}” and I'd like to hear more.`
    : `Hi ${first}, I watched “${context.title}” and wanted to ask you about it.`;
}

router.get('/messages/:username', requireAuth, loadOther, (req, res) => renderThread(req, res, 200));

router.post('/messages/:username', requireVerified, loadOther, async (req, res) => {
  const { db, config } = req.app.locals;
  const body = String(req.body.body || '').trim();
  const errors = [];
  if (!body) errors.push('Write a message first.');
  if (body.length > MAX_MESSAGE_LENGTH) errors.push(`Messages can be up to ${MAX_MESSAGE_LENGTH.toLocaleString('en')} characters.`);
  if (await isBlockedBetween(db, req.user.id, req.other.id)) errors.push("You can't message this member.");
  if (errors.length) return renderThread(req, res, 422, { draft: body, errors });

  if (!(await consume(db, `messagesPerUser:${req.user.id}`, config.rateLimits.messagesPerUser)).allowed) {
    return renderThread(req, res, 429, { draft: body, errors: ["You're sending messages very quickly. Please wait a little and try again."] });
  }
  const existing = await findConversation(db, req.user.id, req.other.id);
  if (!existing && !(await consume(db, `newConversationsPerUser:${req.user.id}`, config.rateLimits.newConversationsPerUser)).allowed) {
    return renderThread(req, res, 429, { draft: body, errors: ["You've started a lot of new conversations today. Please try again tomorrow."] });
  }

  const context = await requestedContext(db, req.body);
  await db.tx(async (tx) => {
    const conversation = existing || (await findOrCreateConversation(tx, req.user.id, req.other.id));
    await tx.query('INSERT INTO messages (conversation_id, sender_id, body, context_type, context_id) VALUES ($1, $2, $3, $4, $5)', [
      conversation.id,
      req.user.id,
      body,
      context ? context.type : null,
      context ? context.id : null,
    ]);
    await tx.query('UPDATE conversations SET last_message_at = now() WHERE id = $1', [conversation.id]);
    await markRead(tx, conversation, req.user.id);
  });
  res.redirect(`/messages/${encodeURIComponent(req.other.username)}#latest`);
});

// New messages since `after`, as HTML fragments for the open thread (polled every few seconds).
router.get('/messages/:username/poll', requireAuth, loadOther, async (req, res) => {
  const db = req.app.locals.db;
  const conversation = await findConversation(db, req.user.id, req.other.id);
  const messages = await threadMessages(db, conversation, Number(req.query.after) || 0);
  if (conversation && messages.length) await markRead(db, conversation, req.user.id);
  res.set('Cache-Control', 'no-store');
  res.render('messages/_messages', { messages, other: req.other });
});

module.exports = router;
