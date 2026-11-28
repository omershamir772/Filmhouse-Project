const { REQUIRED_ROLES, ALL_ROLES, CREDIT_STATUS } = require('../constants');
const { toList } = require('./text');
const { notify } = require('./notifications');

/**
 * Turn the credit editor's parallel form arrays into credit rows.
 *
 *   credit_role[]    role from the list ('Other' allows a custom label in credit_custom[])
 *   credit_person[]  the name as shown in the editor
 *   credit_member[]  username picked from the member search (empty for unregistered crew)
 *
 * Without JavaScript, typing "@username" still links a member. A name that matches no member is
 * kept as plain-text "Unregistered Crew" — an upload is never blocked because someone isn't on
 * FilmHouse yet.
 */
async function parseCredits(db, body) {
  const roles = toList(body.credit_role);
  const people = toList(body.credit_person);
  const members = toList(body.credit_member);
  const customs = toList(body.credit_custom);
  const credits = [];
  const errors = [];
  const seen = new Set();

  for (const [i, rawRole] of roles.entries()) {
    const role = String(rawRole || '').trim();
    let person = String(people[i] || '').trim();
    const memberHandle = String(members[i] || '').trim().replace(/^@/, '');
    const customRole = role === 'Other' ? String(customs[i] || '').trim() : '';
    if (!person && !memberHandle) continue;
    if (!ALL_ROLES.includes(role)) {
      errors.push(`Pick a role for ${person || '@' + memberHandle}.`);
      continue;
    }
    if (customRole.length > 60) {
      errors.push('Custom role names must be under 60 characters.');
      continue;
    }
    if (person.length > 80) {
      errors.push('Credit names must be under 80 characters.');
      continue;
    }

    const handle = memberHandle || (person.startsWith('@') ? person.slice(1) : '');
    const user = handle
      ? await db.one('SELECT id, username, display_name FROM users WHERE lower(username) = lower($1) AND suspended_at IS NULL', [handle])
      : null;
    let credit;
    if (user) {
      credit = { role, custom_role: customRole, user_id: user.id, username: user.username, name: user.display_name };
    } else {
      // An unknown @handle becomes a plain name rather than an error.
      if (person.startsWith('@')) person = person.slice(1);
      if (!person) continue;
      credit = { role, custom_role: customRole, user_id: null, username: null, name: person };
    }
    const key = creditKey(credit);
    if (seen.has(key)) continue;
    seen.add(key);
    credits.push({ ...credit, position: credits.length });
  }
  if (credits.length > 60) errors.push('That is a lot of credits — please keep it to 60.');

  for (const role of REQUIRED_ROLES) {
    if (!credits.some((c) => c.role === role)) errors.push(`Every film needs a credited ${role}. If they're not on FilmHouse yet, just type their name.`);
  }
  return { credits, errors };
}

const creditKey = (c) => `${c.role}|${c.custom_role || ''}|${c.user_id ?? 'name:' + c.name.toLowerCase()}`;

/** Rows to pre-fill the credit editor with: required roles first, then any extras, then blanks. */
function creditFormRows(credits = []) {
  const rows = credits.map((c) => ({
    role: c.role,
    custom_role: c.custom_role || '',
    person: c.name,
    member: c.user_id && c.username ? c.username : '',
  }));
  for (const role of REQUIRED_ROLES) {
    if (!rows.some((r) => r.role === role)) rows.push({ role, custom_role: '', person: '', member: '' });
  }
  rows.sort((a, b) => Number(!REQUIRED_ROLES.includes(a.role)) - Number(!REQUIRED_ROLES.includes(b.role)));
  rows.push({ role: '', custom_role: '', person: '', member: '' }, { role: '', custom_role: '', person: '', member: '' });
  return rows;
}

/**
 * Save a film's credits, keeping the approval state of credits that didn't change.
 *
 * Members tagged for the first time get a 'pending' credit and an approval request; the uploader
 * tagging themselves is confirmed straight away. A credit someone declined stays declined if the
 * uploader tags them again, so nobody is asked twice.
 */
async function saveCredits(db, film, credits, actor) {
  const existing = await db.query('SELECT * FROM credits WHERE film_id = $1', [film.id]);
  const byKey = new Map(existing.map((c) => [creditKey(c), c]));
  const kept = new Set();

  for (const c of credits) {
    const prev = byKey.get(creditKey(c));
    if (prev) {
      kept.add(prev.id);
      await db.query('UPDATE credits SET position = $1, name = $2 WHERE id = $3', [c.position, c.name, prev.id]);
      continue;
    }
    let status = CREDIT_STATUS.unregistered;
    if (c.user_id) status = c.user_id === actor.id ? CREDIT_STATUS.confirmed : CREDIT_STATUS.pending;
    const row = await db.one(
      `INSERT INTO credits (film_id, role, custom_role, user_id, name, position, status, added_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
      [film.id, c.role, c.custom_role, c.user_id, c.name, c.position, status, actor.id],
    );
    if (status === CREDIT_STATUS.pending) {
      await notify(db, {
        userId: c.user_id,
        kind: 'credit_request',
        actorId: actor.id,
        subjectType: 'credit',
        subjectId: row.id,
        message: `${actor.display_name} credited you as ${roleLabel(c)} on “${film.title}”. Is that you?`,
      });
    }
  }
  const removed = existing.filter((c) => !kept.has(c.id)).map((c) => c.id);
  if (removed.length) await db.query('DELETE FROM credits WHERE id = ANY($1::int[])', [removed]);
}

function roleLabel(credit) {
  return credit.role === 'Other' && credit.custom_role ? credit.custom_role : credit.role;
}

/** How a credit should appear: a profile link only once the member has confirmed it. */
function creditDisplay(credit) {
  if (credit.status === CREDIT_STATUS.confirmed && credit.username) return 'linked';
  if (credit.status === CREDIT_STATUS.pending && credit.username) return 'pending';
  if (credit.status === CREDIT_STATUS.unregistered) return 'unregistered';
  return 'plain';
}

module.exports = { parseCredits, creditFormRows, saveCredits, roleLabel, creditDisplay };
