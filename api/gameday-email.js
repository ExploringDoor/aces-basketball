// Vercel Serverless Function: /api/gameday-email   (daily cron in season, see vercel.json)
// "Central League Game Day": the morning of every day a Central League team plays, one email
// with every game that day (the Aces' game up top, then around the league, then non-league games)
// and the league table going in. Adam, 12/10/26: "I want an email with the central league games
// for the day. Gameday email. Make it look nice. Sent to all coaches."
//
// Who gets it: Adam (GAMEDAY_EMAIL_TO, else COLLEGE_EMAIL_TO, else ADMIN_EMAIL) plus the coaches in
// GAMEDAY_EMAIL_ALSO, or COLLEGE_EMAIL_ALSO when that isn't set (the same five coaches who get the
// Monday "Aces in College" email). Addresses live only in Vercel env (this repo is public). One
// copy each. Test sends (?send=1, ?asof=) go to Adam only.
//
// Data: Beyond the Arc's feed (api/_btafeed.js), the same source as /standings.
//
// Cron runs at 12:00 and 13:00 UTC, November to March; only the run that lands at 8 AM Eastern
// sends (one of them, whichever matches daylight saving time). Adam picked 8 AM and kept the
// records on each team (12/10/26). A day with no Central League game sends nothing.
//
// Auth: Vercel cron sends `Authorization: Bearer <CRON_SECRET>`. An admin (x-admin-key) may call
// GET ?preview=1 (add &date=YYYY-MM-DD for another day) to see the email without sending, or
// ?send=1 to send it to Adam only.
import { sendMail, emailConfigured, ADMIN_EMAIL } from './_email.js';
import { keyGate } from './_staffauth.js';
import { loadFeed as realLoadFeed } from './_btafeed.js';
import { easternParts } from './_college.js';
import { gamedayFor, buildGamedayEmail, finalsFor, buildFinalsEmail, inlineLogos } from './_gameday.js';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// The logo files for the inline pictures: the copies bundled with this function (vercel.json
// includeFiles), else the ones the site serves. A logo that can't be read stays a web link.
async function logoAttachments(slugs, site) {
  const out = [];
  for (const slug of slugs) {
    let buf = null;
    try { buf = readFileSync(join(process.cwd(), 'public', 'email-logos', `${slug}.png`)); } catch (e) {
      try { const r = await fetch(`${site}/email-logos/${slug}.png`); if (r.ok) buf = Buffer.from(await r.arrayBuffer()); } catch (e2) { /* stays a link */ }
    }
    if (buf && buf.length) out.push({ content: buf.toString('base64'), filename: `${slug}.png`, type: 'image/png', disposition: 'inline', content_id: `logo-${slug}` });
  }
  return out;
}

export const SEND_HOUR = 8;

// The Aces' own schedule as the site publishes it (built from the Schedule page at deploy). Its
// time and gym win over the league feed for the Aces' game. Missing or slow: the feed alone.
async function loadAcesGames() {
  const site = String(process.env.SITE_URL || 'https://www.aceshoops.com').replace(/\/+$/, '');
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 6000);
  try {
    const r = await fetch(`${site}/aces-games.json`, { headers: { accept: 'application/json' }, signal: ctl.signal });
    if (!r.ok) return [];
    const j = await r.json();
    return Array.isArray(j && j.games) ? j.games : [];
  } catch (e) { return []; } finally { clearTimeout(t); }
}
const EMAIL_RE = /^[^@\s,;<>]+@[^@\s,;<>]+\.[a-z]{2,}$/i;
/** Adam first, then (real send only) the coaches, no repeats. */
export function gamedayRecipients(env = process.env, adminEmail = ADMIN_EMAIL, { test = false } = {}) {
  const split = (v) => String(v || '').split(/[,;\s]+/).map((x) => x.trim().toLowerCase()).filter((x) => EMAIL_RE.test(x));
  const main = split(env.GAMEDAY_EMAIL_TO || env.COLLEGE_EMAIL_TO || adminEmail);
  const list = test ? main : main.concat(split(env.GAMEDAY_EMAIL_ALSO || env.COLLEGE_EMAIL_ALSO));
  return [...new Set(list)];
}

function ctEq(a, b) {
  a = String(a || ''); b = String(b || '');
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
const isCron = (req) => { const c = process.env.CRON_SECRET || ''; return !!c && ctEq(req.headers['authorization'] || '', `Bearer ${c}`); };
const isAdmin = (req) => keyGate(req, req.headers['x-admin-key'], [process.env.ADMIN_PASSWORD]);

export default function handler(req, res) { return run(req, res, new Date()); }

// `at` is the moment to act as of; deps lets the tests swap the feed and the mailer.
export async function run(req, res, at, deps = {}) {
  const loadFeed = deps.loadFeed || realLoadFeed;
  const send = deps.sendMail || sendMail;
  const configured = deps.emailConfigured || emailConfigured;
  res.setHeader('Cache-Control', 'no-store');
  const cron = isCron(req);
  const admin = !cron && await isAdmin(req);
  if (!cron && !admin) return res.status(401).json({ error: 'unauthorized' });
  const q = req.query || {};
  // A one-off test cron can say ?asof=<ISO time> to act as of that moment (subject gets [TEST]).
  let test = false;
  if (cron && q.asof) { const t = Date.parse(String(q.asof)); if (Number.isFinite(t)) { at = new Date(t); test = true; } }
  const now = easternParts(at);
  // A one-off cron entry can say ?now=YYYY-MM-DD to send that day's email to everyone right away
  // (Adam, 12/10/26: "Send it out now to all coaches"). Only honored on that date (Eastern), so an
  // entry left behind can never send on another day.
  let sendNow = false;
  if (cron && q.now) {
    if (String(q.now) !== now.date) return res.status(200).json({ ok: true, sent: false, skipped: 'now_is_another_day' });
    sendNow = true;
  }
  // ?finals=YYYY-MM-DD: that night's FINAL SCORES instead (Adam, 12/10/26: "Send me an email that
  // looks really nice with all the final scores from Central league tonight"). Adam only. From a
  // one-off cron entry it's only honored on that date (Eastern); an admin may preview it (?finals=1).
  const finals = !!q.finals;
  if (cron && finals && String(q.finals) !== now.date) return res.status(200).json({ ok: true, sent: false, skipped: 'finals_is_another_day' });
  if (cron && !sendNow && !finals && now.hour !== SEND_HOUR) return res.status(200).json({ ok: true, sent: false, skipped: 'not_send_hour' });
  const date = admin && /^\d{4}-\d{2}-\d{2}$/.test(String(q.date || '')) ? String(q.date) : now.date;

  let rows;
  try { rows = await loadFeed(); } catch (e) { return res.status(502).json({ ok: false, error: 'feed' }); }
  const acesGames = await (deps.loadAcesGames || loadAcesGames)();
  const d = finals ? finalsFor(rows, date, acesGames) : gamedayFor(rows, date, acesGames);
  if (!d) return res.status(200).json({ ok: true, sent: false, skipped: 'no_games', date });
  const email = finals ? buildFinalsEmail(d, process.env.SITE_URL) : buildGamedayEmail(d, process.env.SITE_URL);
  if (test) email.subject = '[TEST] ' + email.subject;

  if (admin && String(q.preview || '') === '1') return res.status(200).json({ ok: true, preview: true, date, subject: email.subject, html: email.html, text: email.text });
  if (admin && String(q.send || '') !== '1') return res.status(400).json({ error: 'say preview=1 or send=1' });

  const to = gamedayRecipients(process.env, ADMIN_EMAIL, { test: test || finals || !cron });   // finals: Adam only
  if (!configured() || !to.length) return res.status(200).json({ ok: true, sent: false, skipped: 'email_not_configured' });
  const site = String(process.env.SITE_URL || 'https://www.aceshoops.com').replace(/\/+$/, '');
  const { html: inlined, slugs } = inlineLogos(email.html, site);
  const attachments = await (deps.logoAttachments || logoAttachments)(slugs, site);
  // any logo that couldn't be attached goes back to a web link
  const have = new Set(attachments.map((a) => a.content_id));
  const html = inlined.replace(/cid:logo-([a-z0-9-]+)/g, (m, slug) => (have.has(`logo-${slug}`) ? m : `${site}/email-logos/${slug}.png`));
  let delivered = 0;
  for (const addr of to) {
    if (await send({ to: addr, subject: email.subject, html, text: email.text, attachments })) delivered++;
  }
  console.log(finals ? 'finals-email' : 'gameday-email', JSON.stringify({ date, test, now: sendNow, recipients: to.length, delivered, games: d.games.length, logos: attachments.length }));
  if (!delivered) return res.status(502).json({ error: 'send_failed' });
  return res.status(200).json({ ok: true, sent: true, test, finals, date, recipients: to.length, delivered, games: d.games.length });
}
