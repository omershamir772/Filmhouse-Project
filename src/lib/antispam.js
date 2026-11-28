const crypto = require('node:crypto');

// Lightweight bot protection for public forms, on top of rate limits and email verification:
//  - a honeypot field humans never see (bots fill every input), and
//  - a signed timestamp, so forms submitted faster than a person could type are refused.
// No third-party CAPTCHA, so no tracking scripts and nothing extra for the CSP to allow.

const HONEYPOT = 'company';
const MAX_AGE_MS = 24 * 60 * 60 * 1000;

function sign(secret, ts) {
  return crypto.createHmac('sha256', secret).update(`form:${ts}`).digest('hex').slice(0, 24);
}

/** Token to embed in the form as `form_ts`. */
function formToken(secret, now = Date.now()) {
  return `${now}.${sign(secret, now)}`;
}

/** True when the submission looks like a real person filled the form in. */
function looksHuman(body, secret, minSeconds, now = Date.now()) {
  if (String(body[HONEYPOT] || '') !== '') return false;
  const [tsRaw, sig] = String(body.form_ts || '').split('.');
  const ts = Number(tsRaw);
  if (!Number.isFinite(ts) || !sig) return false;
  const expected = sign(secret, ts);
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return false;
  const age = now - ts;
  return age >= minSeconds * 1000 && age <= MAX_AGE_MS;
}

module.exports = { HONEYPOT, formToken, looksHuman };
