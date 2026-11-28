const express = require('express');

const { requireVerified, requireAdmin } = require('../lib/auth');
const { rateLimit } = require('../lib/rateLimit');
const { audit } = require('../lib/moderation');
const { notify } = require('../lib/notifications');
const { AFFILIATIONS } = require('../constants');

const router = express.Router();
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;

// ---------- Members: ask for an institution affiliation to be verified ----------

async function renderRequest(req, res, status, { form = {}, errors = [] } = {}) {
  const db = req.app.locals.db;
  const latest = await db.one('SELECT * FROM verification_requests WHERE user_id = $1 ORDER BY created_at DESC, id DESC LIMIT 1', [req.user.id]);
  res.status(status).render('people/verification', { title: 'Request verification', latest, form, errors });
}

router.get('/settings/verification', requireVerified, (req, res) => renderRequest(req, res, 200));

router.post('/settings/verification', requireVerified, rateLimit('verificationPerUser', (req) => req.user.id), async (req, res) => {
  const db = req.app.locals.db;
  const form = {
    institutional_email: String(req.body.institutional_email || '').trim(),
    evidence_url: String(req.body.evidence_url || '').trim(),
    note: String(req.body.note || '').trim(),
  };
  const errors = [];
  if (!req.user.school || !req.user.affiliation) errors.push('Add your institution and how you are connected to it in your profile first.');
  if (req.user.affiliation_verified_at) errors.push('Your affiliation is already verified.');
  if (form.institutional_email && !EMAIL_RE.test(form.institutional_email)) errors.push('That institutional email address looks wrong.');
  if (form.evidence_url && !(/^https:\/\/[^\s]+\.[^\s]+$/i.test(form.evidence_url) && form.evidence_url.length <= 300)) {
    errors.push('The link must be a full https:// address.');
  }
  if (!form.institutional_email && !form.evidence_url) {
    errors.push('Give us something to check: an institutional email address, or a link to a page that lists you (staff page, graduation programme, school film credits).');
  }
  if (form.note.length > 1000) errors.push('Keep the note under 1,000 characters.');
  const pending = await db.one("SELECT 1 FROM verification_requests WHERE user_id = $1 AND status = 'pending'", [req.user.id]);
  if (pending) errors.push('You already have a request waiting for review.');
  if (errors.length) return renderRequest(req, res, 422, { form, errors });

  await db.query(
    `INSERT INTO verification_requests (user_id, institution_name, affiliation, institutional_email, evidence_url, note)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [req.user.id, req.user.school, req.user.affiliation, form.institutional_email, form.evidence_url, form.note],
  );
  res.redirect('/settings/verification');
});

// ---------- Admins: review the queue ----------

router.post('/admin/verifications/:id', requireAdmin, async (req, res, next) => {
  const db = req.app.locals.db;
  const request = await db.one("SELECT * FROM verification_requests WHERE id = $1 AND status = 'pending'", [Number(req.params.id) || 0]);
  if (!request) return next();
  const approve = req.body.action === 'approve';
  if (!approve && req.body.action !== 'reject') return res.redirect('/admin');
  const reason = String(req.body.reason || '').trim().slice(0, 300);

  await db.tx(async (tx) => {
    await tx.query('UPDATE verification_requests SET status = $1, reviewed_by = $2, reviewed_at = now() WHERE id = $3', [
      approve ? 'approved' : 'rejected',
      req.user.id,
      request.id,
    ]);
    if (approve) {
      // The badge certifies exactly what was checked, even if the profile changed meanwhile.
      await tx.query(
        `UPDATE users SET school = $1, affiliation = $2, affiliation_verified_at = now(),
           institution_id = (SELECT id FROM institutions WHERE lower(name) = lower($1))
         WHERE id = $3`,
        [request.institution_name, request.affiliation, request.user_id],
      );
    }
    await notify(tx, {
      userId: request.user_id,
      kind: 'verification_result',
      actorId: req.user.id,
      subjectType: 'verification_request',
      subjectId: request.id,
      message: approve
        ? `Your affiliation (${AFFILIATIONS[request.affiliation]}, ${request.institution_name}) is now verified.`
        : `We couldn't verify your affiliation with ${request.institution_name}.${reason ? ` ${reason}` : ''} You can send a new request with more details.`,
    });
    await audit(tx, req.user, approve ? 'verify' : 'reject-verification', 'user', request.user_id, `${request.institution_name} (${request.affiliation})`);
  });
  res.redirect('/admin#verifications');
});

module.exports = router;
