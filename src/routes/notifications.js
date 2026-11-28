const express = require('express');

const { requireAuth } = require('../lib/auth');
const { notify } = require('../lib/notifications');
const { roleLabel } = require('../lib/credits');
const { CREDIT_STATUS } = require('../constants');

const router = express.Router();

router.get('/notifications', requireAuth, async (req, res) => {
  const db = req.app.locals.db;
  const items = await db.query(
    `SELECT n.*, a.username AS actor_username, a.display_name AS actor_name,
       c.status AS credit_status, c.film_id, c.role, c.custom_role, f.title AS film_title
     FROM notifications n
     LEFT JOIN users a ON a.id = n.actor_id
     LEFT JOIN credits c ON n.subject_type = 'credit' AND c.id = n.subject_id
     LEFT JOIN films f ON f.id = c.film_id
     WHERE n.user_id = $1
     ORDER BY n.created_at DESC, n.id DESC LIMIT 100`,
    [req.user.id],
  );
  res.set('Cache-Control', 'no-store');
  res.render('people/notifications', { title: 'Notifications', items });
  // Opening the page counts as reading them.
  await db.query('UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL', [req.user.id]);
});

// Confirm or decline a credit someone tagged you in.
router.post('/credits/:id/respond', requireAuth, async (req, res, next) => {
  const db = req.app.locals.db;
  const credit = await db.one(
    `SELECT c.*, f.title, f.owner_id FROM credits c JOIN films f ON f.id = c.film_id
     WHERE c.id = $1 AND c.user_id = $2`,
    [Number(req.params.id) || 0, req.user.id],
  );
  if (!credit) return next();
  const confirm = req.body.answer === 'confirm';
  if (!confirm && req.body.answer !== 'decline') return res.redirect('/notifications');

  await db.query('UPDATE credits SET status = $1, responded_at = now() WHERE id = $2', [
    confirm ? CREDIT_STATUS.confirmed : CREDIT_STATUS.declined,
    credit.id,
  ]);
  await notify(db, {
    userId: credit.added_by || credit.owner_id,
    kind: 'credit_response',
    actorId: req.user.id,
    subjectType: 'credit',
    subjectId: credit.id,
    message: confirm
      ? `${req.user.display_name} confirmed their credit as ${roleLabel(credit)} on “${credit.title}”.`
      : `${req.user.display_name} says they weren't the ${roleLabel(credit)} on “${credit.title}”. The credit now shows as plain text — you may want to correct it.`,
  });
  res.redirect(req.body.back === 'film' ? `/films/${credit.film_id}` : '/notifications');
});

module.exports = router;
