// Vercel Serverless Function: /api/college-weekly   (weekly cron, see vercel.json)
// "Aces in College": every Monday at 7 AM Eastern, one email about how each Lower Merion grad
// did in college basketball the week before, plus his games this week. Adam, 12/8/26:
// "a newsletter type of thing to be emailed out after each week showing how each player from
// LM did in college that week with upcoming games". For now it goes ONLY to Adam
// (COLLEGE_EMAIL_TO if set, else ADMIN_EMAIL, the address that gets the nightly donation summary).
//
// Data: public/data/cl-alumni.json (the Alumni Tracker file), bundled with this function
// (vercel.json includeFiles), so each deploy (the daily box score update pushes one) carries the
// latest numbers.
//
// Cron runs at 11:00 and 12:00 UTC on Mondays; only the run that lands at 7 AM Eastern sends
// (one of them, whichever matches daylight saving time). Off season (no games last week or this
// week) sends nothing.
//
// Auth: Vercel cron sends `Authorization: Bearer <CRON_SECRET>`. An admin (x-admin-key) may call
// GET ?preview=1 to see the email without sending, or ?send=1 to send it now.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { sendMail, emailConfigured, ADMIN_EMAIL } from './_email.js';
import { keyGate } from './_staffauth.js';
import { collegeWeekFor, buildCollegeWeeklyEmail, easternParts } from './_college.js';

function ctEq(a, b) {
  a = String(a || ''); b = String(b || '');
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
const isCron = (req) => { const c = process.env.CRON_SECRET || ''; return !!c && ctEq(req.headers['authorization'] || '', `Bearer ${c}`); };
const isAdmin = (req) => keyGate(req, req.headers['x-admin-key'], [process.env.ADMIN_PASSWORD]);

// The bundled copy first; if the bundle doesn't have it, the copy the live site serves.
const DATA_URL = process.env.TRACKER_DATA_URL || 'https://aces-basketball.vercel.app/data/cl-alumni.json';
export async function loadPlayers() {
  let raw;
  try { raw = JSON.parse(readFileSync(join(process.cwd(), 'public', 'data', 'cl-alumni.json'), 'utf8')); }
  catch (e) {
    const r = await fetch(DATA_URL, { headers: { accept: 'application/json' } });
    if (!r.ok) throw new Error('tracker data ' + r.status);
    raw = await r.json();
  }
  return Object.values(raw || {});
}

export default function handler(req, res) { return run(req, res, new Date()); }

// `at` is the moment to act as of (the tests pass one).
export async function run(req, res, at) {
  res.setHeader('Cache-Control', 'no-store');
  const cron = isCron(req);
  const admin = !cron && await isAdmin(req);
  if (!cron && !admin) return res.status(401).json({ error: 'unauthorized' });
  const q = req.query || {};
  // A one-off test cron can say ?asof=<ISO time> to act as of that moment (subject gets [TEST]).
  // Only the cron (CRON_SECRET) can do this.
  let test = false;
  if (cron && q.asof) { const t = Date.parse(String(q.asof)); if (Number.isFinite(t)) { at = new Date(t); test = true; } }
  const now = easternParts(at);

  if (cron && !(now.weekday === 1 && now.hour === 7)) return res.status(200).json({ ok: true, sent: false, skipped: 'not_monday_7am_eastern' });

  let players;
  try { players = await loadPlayers(); } catch (e) { return res.status(500).json({ error: 'data_unreadable' }); }
  const d = collegeWeekFor(players, now.date);
  if (!d) return res.status(200).json({ ok: true, sent: false, skipped: 'no_games' });
  const email = buildCollegeWeeklyEmail(d, process.env.SITE_URL);
  if (test) {
    email.subject = '[TEST] ' + email.subject;
    email.html = email.html.replace('<h2', `<p style="background:#fff7e0;border:1px solid #f0d890;border-radius:8px;padding:10px 12px;color:#6b5500;font-size:13px;line-height:1.5;margin:0 0 16px">Test send: this is what the Monday email would have looked like at 7 AM on ${now.date}.</p><h2`);
    email.text = '[TEST] What the Monday email would have looked like at 7 AM on ' + now.date + '\n\n' + email.text;
  }

  if (admin && String(q.preview || '') === '1') return res.status(200).json({ ok: true, preview: true, subject: email.subject, html: email.html, text: email.text });
  if (admin && String(q.send || '') !== '1') return res.status(400).json({ error: 'say preview=1 or send=1' });

  const to = process.env.COLLEGE_EMAIL_TO || ADMIN_EMAIL;
  if (!emailConfigured() || !to) return res.status(200).json({ ok: true, sent: false, skipped: 'email_not_configured' });
  const ok = await sendMail({ to, subject: email.subject, html: email.html, text: email.text });
  if (!ok) return res.status(502).json({ error: 'send_failed' });
  return res.status(200).json({ ok: true, sent: true, test, week: d.range, grads: d.grads, games: d.gamesPlayed });
}
