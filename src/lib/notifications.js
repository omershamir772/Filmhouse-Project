// In-app notifications (credit requests, verification results, …).

async function notify(db, { userId, kind, actorId = null, subjectType = '', subjectId = null, message = '' }) {
  if (!userId || userId === actorId) return;
  await db.query(
    'INSERT INTO notifications (user_id, kind, actor_id, subject_type, subject_id, message) VALUES ($1, $2, $3, $4, $5, $6)',
    [userId, kind, actorId, subjectType, subjectId, message],
  );
}

module.exports = { notify };
