// 1-on-1 direct messages. One conversation per pair of members (user_a is always the lower id).

const MAX_MESSAGE_LENGTH = 4000;

const pair = (a, b) => (a < b ? [a, b] : [b, a]);

async function findConversation(db, meId, otherId) {
  const [a, b] = pair(meId, otherId);
  return db.one('SELECT * FROM conversations WHERE user_a = $1 AND user_b = $2', [a, b]);
}

async function findOrCreateConversation(db, meId, otherId) {
  const [a, b] = pair(meId, otherId);
  return db.one(
    `INSERT INTO conversations (user_a, user_b) VALUES ($1, $2)
     ON CONFLICT (user_a, user_b) DO UPDATE SET user_a = EXCLUDED.user_a
     RETURNING *`,
    [a, b],
  );
}

/** Either member has blocked the other. */
async function isBlockedBetween(db, aId, bId) {
  const row = await db.one(
    'SELECT 1 FROM blocks WHERE (blocker_id = $1 AND blocked_id = $2) OR (blocker_id = $2 AND blocked_id = $1)',
    [aId, bId],
  );
  return Boolean(row);
}

async function markRead(db, conversation, meId) {
  const column = conversation.user_a === meId ? 'a_last_read_at' : 'b_last_read_at';
  await db.query(`UPDATE conversations SET ${column} = now() WHERE id = $1`, [conversation.id]);
}

/** Unread conversations and notifications, for the navigation badges. */
async function unreadCounts(db, userId) {
  return db.one(
    `SELECT
       (SELECT COUNT(*) FROM conversations
         WHERE (user_a = $1 AND last_message_at > a_last_read_at) OR (user_b = $1 AND last_message_at > b_last_read_at)) AS messages,
       (SELECT COUNT(*) FROM notifications WHERE user_id = $1 AND read_at IS NULL) AS notifications`,
    [userId],
  );
}

/**
 * What a message is about. A bulletin ('post') or a film ('film'); the film context is what a future
 * "Inquire" button on film pages would send (see docs/PRODUCT_DECISIONS.md).
 */
async function loadContext(db, type, id) {
  if (!id) return null;
  if (type === 'post') {
    const p = await db.one('SELECT id, title, author_id FROM board_posts WHERE id = $1 AND hidden_at IS NULL', [id]);
    return p && { type, id: p.id, title: p.title, href: `/board/${p.id}`, label: 'Bulletin', ownerId: p.author_id };
  }
  if (type === 'film') {
    const f = await db.one('SELECT id, title, owner_id FROM films WHERE id = $1 AND hidden_at IS NULL', [id]);
    return f && { type, id: f.id, title: f.title, href: `/films/${f.id}`, label: 'Film', ownerId: f.owner_id };
  }
  return null;
}

/** Attach the bulletin/film each message refers to, in one query per kind. */
async function withContexts(db, messages) {
  const ids = (type) => [...new Set(messages.filter((m) => m.context_type === type).map((m) => m.context_id))];
  const [posts, films] = await Promise.all([
    ids('post').length ? db.query('SELECT id, title FROM board_posts WHERE id = ANY($1::int[])', [ids('post')]) : [],
    ids('film').length ? db.query('SELECT id, title FROM films WHERE id = ANY($1::int[])', [ids('film')]) : [],
  ]);
  const titles = { post: new Map(posts.map((p) => [p.id, p.title])), film: new Map(films.map((f) => [f.id, f.title])) };
  return messages.map((m) => {
    const title = m.context_type && titles[m.context_type].get(m.context_id);
    return {
      ...m,
      context: title ? { title, href: m.context_type === 'post' ? `/board/${m.context_id}` : `/films/${m.context_id}`, label: m.context_type === 'post' ? 'Bulletin' : 'Film' } : null,
    };
  });
}

module.exports = { MAX_MESSAGE_LENGTH, findConversation, findOrCreateConversation, isBlockedBetween, markRead, unreadCounts, loadContext, withContexts };
