// Vercel Serverless Function: /api/scout-email   (daily cron in season, see vercel.json)
// The game day SCOUTING email: the morning of every Aces game, one detailed email on that opponent
// from our Hudl film (keys, us vs them, their players with notes, team numbers, shot areas, lineups,
// games on film) plus the coaches' own keys from that game's scouting report when there are any.
// Adam, 12/11/26: "game day you send a complete detailed email against the team we are playing with
// all stats and great info".
//
// Who gets it: Adam (SCOUT_EMAIL_TO, else GAMEDAY_EMAIL_TO, else COLLEGE_EMAIL_TO, else ADMIN_EMAIL)
// plus the coaches in SCOUT_EMAIL_ALSO, or GAMEDAY_EMAIL_ALSO / COLLEGE_EMAIL_ALSO when that isn't set
// (the same coaches who get the Game Day email; Adam, 12/11/26: "send it to all coaches").
// Addresses live only in Vercel env (this repo is public). Test sends go to Adam only.
// A one-off cron entry can say ?test=<game day YYYY-MM-DD>&on=<today YYYY-MM-DD> to send that game's
// email to Adam only, right away, with [TEST] on the subject. Only honored on the `on` date (Eastern).
//
// Sends at 8 AM Eastern (cron runs 12:00 and 13:00 UTC, one of them is 8 AM). No Aces game that
// day, or no film on the opponent: nothing is sent.
//
// Auth: Vercel cron sends `Authorization: Bearer <CRON_SECRET>`. An admin (x-admin-key) may call
// GET ?preview=1 (add &date=YYYY-MM-DD for another day) to see it, or ?send=1 to send to Adam only.
import { sendMail, emailConfigured, ADMIN_EMAIL, dropNever } from './_email.js';
import { keyGate } from './_staffauth.js';
import { fsGet } from './_firestore.js';
import { SITE_TAG } from './_site.js';
import { easternParts } from './_college.js';
import { loadAcesGames, siteUrl } from './_emailart.js';
import { buildScoutEmail } from './_scoutmail.js';

export const SEND_HOUR = 8;
const EMAIL_RE = /^[^@\s,;<>]+@[^@\s,;<>]+\.[a-z]{2,}$/i;
export function scoutRecipients(env = process.env, adminEmail = ADMIN_EMAIL, { test = false } = {}) {
  const split = (v) => String(v || '').split(/[,;\s]+/).map((x) => x.trim().toLowerCase()).filter((x) => EMAIL_RE.test(x));
  const main = split(env.SCOUT_EMAIL_TO || env.GAMEDAY_EMAIL_TO || env.COLLEGE_EMAIL_TO || adminEmail);
  return dropNever([...new Set(test ? main : main.concat(split(env.SCOUT_EMAIL_ALSO || env.GAMEDAY_EMAIL_ALSO || env.COLLEGE_EMAIL_ALSO)))], env);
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

/** The Aces game on `date` (YYYY-MM-DD, Eastern) from aces-games.json rows, or null. */
export function gameOn(games, date) {
  return (games || []).find((g) => g && g.iso && easternParts(new Date(g.iso)).date === date) || null;
}
/** That opponent in the box score doc, by slug then by name. */
export function teamFor(teams, game) {
  return (teams || []).find((t) => t && (t.slug === game.slug || String(t.team || '').toLowerCase() === String(game.opp || '').toLowerCase())) || null;
}

export default function handler(req, res) { return run(req, res, new Date()); }

export async function run(req, res, at, deps = {}) {
  const send = deps.sendMail || sendMail;
  const configured = deps.emailConfigured || emailConfigured;
  const get = deps.fsGet || fsGet;
  res.setHeader('Cache-Control', 'no-store');
  const cron = isCron(req);
  const admin = !cron && await isAdmin(req);
  if (!cron && !admin) return res.status(401).json({ error: 'unauthorized' });
  const q = req.query || {};
  const now = easternParts(at);
  const DAY = /^\d{4}-\d{2}-\d{2}$/;
  let test = false;
  if (cron && q.test) {
    if (String(q.on || '') !== now.date || !DAY.test(String(q.test))) return res.status(200).json({ ok: true, sent: false, skipped: 'test_is_another_day' });
    test = true;
  }
  if (cron && !test && now.hour !== SEND_HOUR) return res.status(200).json({ ok: true, sent: false, skipped: 'not_send_hour' });
  const date = test ? String(q.test) : (admin && DAY.test(String(q.date || '')) ? String(q.date) : now.date);

  const game = gameOn(await (deps.loadAcesGames || loadAcesGames)(), date);
  if (!game) return res.status(200).json({ ok: true, sent: false, skipped: 'no_game', date });
  let boxes = null;
  try { const d = await get(`scouting_meta/${SITE_TAG}_boxscores`); boxes = d && typeof d.json === 'string' ? JSON.parse(d.json) : null; } catch { boxes = null; }
  const team = boxes && teamFor(boxes.teams, game);
  if (!team || !Array.isArray(team.players) || !team.players.length) return res.status(200).json({ ok: true, sent: false, skipped: 'no_film', date, opp: game.opp });
  let coachKeys = [];
  try { const r = await get(`scouting_reports/${SITE_TAG}_${game.key}`); coachKeys = ((r && r.keys) || []).map((k) => String(k || '').trim()).filter(Boolean).slice(0, 8); } catch { /* goes without them */ }
  const email = buildScoutEmail({ game, team, us: boxes.us || null, coachKeys, site: siteUrl() });
  if (test) email.subject = '[TEST] ' + email.subject;

  if (admin && String(q.preview || '') === '1') return res.status(200).json({ ok: true, preview: true, date, subject: email.subject, html: email.html, text: email.text });
  if (admin && String(q.send || '') !== '1') return res.status(400).json({ error: 'say preview=1 or send=1' });

  const to = scoutRecipients(process.env, ADMIN_EMAIL, { test: test || !cron });
  if (!configured() || !to.length) return res.status(200).json({ ok: true, sent: false, skipped: 'email_not_configured' });
  let delivered = 0;
  for (const addr of to) if (await send({ to: addr, subject: email.subject, html: email.html, text: email.text })) delivered++;
  console.log('scout-email', JSON.stringify({ date, opp: team.team, recipients: to.length, delivered, films: team.games.length }));
  if (!delivered) return res.status(502).json({ error: 'send_failed' });
  return res.status(200).json({ ok: true, sent: true, date, opp: team.team, recipients: to.length, delivered });
}
