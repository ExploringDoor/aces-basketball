// Vercel Serverless Function: /api/cl-finals   (cron every 5 minutes, see vercel.json)
// Central League final scores texted to Adam as soon as they're posted. Adam, 12/8/26: "I want to
// get the central league scores after each game sent to me as fast as they are posted" ... "text me".
//
// Source: Beyond the Arc's master schedule (beyondthearkbasketball.com/master-schedules) reads a
// public Google Apps Script feed: [{Date "12/8/26", League "CAL"|"PCL"|"IA"|"NL", "Away Team",
// "Home Team", "Away Score", "Home Score", Status "FINAL"|"Upcoming", ...}]. On 12/8/26 every
// Central League final was up there by 8:48 PM (7:00 tips); MaxPreps still had 5 of 6 missing at 10:20.
//
// Delivery: an EMAIL to Adam (Adam, 12/8: "just email me the final scores then"), to CL_EMAIL_TO, else
// ADMIN_EMAIL. Since 12/10/26 it's the Final Scores email (api/_gameday.js buildFinalsEmail: the Aces'
// game up top, every other game with its score, "Score not in yet" for the rest, the table after the
// night, logos inside). Adam: "do it in the format how you did it with the final email ....then just keep
// adding to it as they come in". Each new score sends a fresh copy with EVERY score so far, the new one
// marked JUST IN, under the same subject all night with a References header so the mail app keeps the
// night in one thread. (Twilio path below still texts instead if TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN,
// TWILIO_MESSAGING_SERVICE_SID or TWILIO_FROM, and CL_TEXT_PHONE are ever all set.)
// Each game is sent once: before sending, a marker file cl-finals/sent/<game> goes into the Blob
// store; if the send then fails the marker is removed so the next run tries again. Marker first means
// a Blob outage can never turn into the same score texted every 5 minutes.
// Only games dated today or yesterday (Eastern) are texted, so the first run doesn't send the season.
// Checks only Tuesday and Thursday nights, every 5 minutes from 8:00 to 10:00 PM Eastern (Adam, 12/8:
// "I only want it to check the site every 5 minutes from 8-10 PM EST every Tuesday and Thursday").
// The cron (UTC) is wider so it covers both standard and daylight time; inWindow() does the gating.
//
// Auth: Vercel cron (Authorization: Bearer CRON_SECRET). An admin (x-admin-key) may GET ?preview=1 to
// see what would be sent right now without sending or marking anything.
import { put, list, del } from '@vercel/blob';
import { sendMail, emailConfigured, ADMIN_EMAIL } from './_email.js';
import { keyGate } from './_staffauth.js';
import { easternParts } from './_college.js';
import { finalsFor, buildFinalsEmail } from './_gameday.js';
import { attachLogos, logoAttachments, loadAcesGames, siteUrl } from './_emailart.js';

import { FEED_URL, isoOf, loadFeed } from './_btafeed.js';
export { FEED_URL, isoOf, loadFeed };

const PREFIX = process.env.CL_FINALS_PREFIX || 'cl-finals/sent/';   // tests use their own
const MAX_CHARS = 135;   // the score lines in one text (the header line makes it fit in one 160 character SMS)

function ctEq(a, b) {
  a = String(a || ''); b = String(b || '');
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
const isCron = (req) => { const c = process.env.CRON_SECRET || ''; return !!c && ctEq(req.headers['authorization'] || '', `Bearer ${c}`); };
const isAdmin = (req) => keyGate(req, req.headers['x-admin-key'], [process.env.ADMIN_PASSWORD]);

const dayBefore = (iso) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10); };
const clean = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, 40);
const score = (s) => (/^\d{1,3}$/.test(String(s).trim()) ? Number(s) : null);

// Central League finals from the feed, dated `today` or the day before (Eastern ISO dates).
export function leagueFinals(rows, today) {
  const days = new Set([today, dayBefore(today)]);
  const out = [];
  for (const r of Array.isArray(rows) ? rows : []) {
    if (!r || String(r.League).trim().toUpperCase() !== 'CAL') continue;
    if (String(r.Status).trim().toUpperCase() !== 'FINAL') continue;
    const date = isoOf(r.Date);
    if (!date || !days.has(date)) continue;
    const away = clean(r['Away Team']), home = clean(r['Home Team']);
    const as = score(r['Away Score']), hs = score(r['Home Score']);
    if (!away || !home || as == null || hs == null) continue;
    out.push({ date, away, home, as, hs, key: gameKey(date, away, home) });
  }
  return out;
}
export const gameKey = (date, away, home) => `${date}_${away}_at_${home}`.toLowerCase().replace(/[^a-z0-9_-]+/g, '-');

// "Haverford 52, Ridley 41": the winner first
export function lineOf(g) {
  return g.as >= g.hs ? `${g.away} ${g.as}, ${g.home} ${g.hs}` : `${g.home} ${g.hs}, ${g.away} ${g.as}`;
}
// one text per group of finals that fits in MAX_CHARS
export function textsFor(games) {
  const out = [];
  let cur = [];
  for (const g of games) {
    const next = [...cur, g];
    if (cur.length && next.map(lineOf).join('\n').length > MAX_CHARS) { out.push(cur); cur = [g]; } else cur = next;
  }
  if (cur.length) out.push(cur);
  return out.map((gs) => {
    const subject = gs.length > 1 ? 'Central League finals' : 'Central League final';
    const text = gs.map(lineOf).join('\n');
    return { games: gs, subject, text, sms: gs.length > 1 ? `${subject}\n${text}` : `${subject}: ${text}` };
  });
}

export function twilioConfig(env = process.env) {
  const sid = env.TWILIO_ACCOUNT_SID || '', token = env.TWILIO_AUTH_TOKEN || '', service = env.TWILIO_MESSAGING_SERVICE_SID || '';
  const from = env.TWILIO_FROM || '', to = env.CL_TEXT_PHONE || '';
  return sid && token && (service || from) && /^\+1\d{10}$/.test(to) ? { sid, token, service, from, to } : null;
}
// true when Twilio took the message
export async function sendSms(c, body) {
  const form = new URLSearchParams({ To: c.to, Body: body });
  if (c.service) form.set('MessagingServiceSid', c.service); else form.set('From', c.from);
  try {
    const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(c.sid)}/Messages.json`, {
      method: 'POST',
      headers: { Authorization: 'Basic ' + Buffer.from(`${c.sid}:${c.token}`).toString('base64'), 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
    });
    if (!r.ok) { const j = await r.json().catch(() => ({})); console.log('cl-finals: twilio refused', r.status, j && j.code); }
    return r.ok;
  } catch (e) { return false; }
}

async function sentKeys(lister = list) {
  const keys = new Set();
  let cursor;
  do {
    const r = await lister({ prefix: PREFIX, cursor, limit: 1000 });
    for (const b of r.blobs) keys.add(b.pathname.slice(PREFIX.length));
    cursor = r.hasMore ? r.cursor : undefined;
  } while (cursor);
  return keys;
}

// Tuesday or Thursday, 8:00 to 10:00 PM Eastern (10:00 itself included). Eastern minutes = UTC minutes.
export function inWindow(at) {
  const p = easternParts(at), min = at.getUTCMinutes();
  return (p.weekday === 2 || p.weekday === 4) && (p.hour === 20 || p.hour === 21 || (p.hour === 22 && min === 0));
}

export default function handler(req, res) { return run(req, res, new Date()); }

// `deps` lets the tests swap the feed, the Blob store and the mailer.
export async function run(req, res, at, deps = {}) {
  const feed = deps.loadFeed || loadFeed, putB = deps.put || put, delB = deps.del || del;
  const send = deps.sendMail || sendMail, configured = deps.emailConfigured || emailConfigured;
  res.setHeader('Cache-Control', 'no-store');
  const cron = isCron(req);
  const admin = !cron && await isAdmin(req);
  if (!cron && !admin) return res.status(401).json({ error: 'unauthorized' });
  const preview = admin && String((req.query || {}).preview || '') === '1';
  if (!preview && !cron) return res.status(400).json({ error: 'preview_only' });

  const now = easternParts(at);
  if (cron && !inWindow(at)) return res.status(200).json({ ok: true, skipped: 'outside Tue/Thu 8-10 PM' });
  const tw = deps.twilio !== undefined ? deps.twilio : twilioConfig();
  const to = process.env.CL_EMAIL_TO || ADMIN_EMAIL || '';
  if (!preview && !tw && (!to || !configured())) return res.status(200).json({ ok: true, skipped: 'not configured' });

  let rows;
  try { rows = await feed(); } catch (e) { return res.status(200).json({ ok: false, error: 'feed', detail: String(e && e.message || e) }); }
  const finals = leagueFinals(rows, now.date);
  let sent;
  try { sent = await sentKeys(deps.list || list); } catch (e) { return res.status(200).json({ ok: false, error: 'blob_list' }); }
  const fresh = finals.filter((g) => !sent.has(g.key));
  if (preview) return res.status(200).json({ ok: true, today: now.date, finals: finals.length, fresh: fresh.length, via: tw ? 'twilio' : 'email', new: fresh.map(lineOf) });
  if (!fresh.length) return res.status(200).json({ ok: true, today: now.date, via: tw ? 'twilio' : 'email', sent: 0 });

  // marker first (see the top of the file); a send that fails takes its markers back off
  const mark = async (gs) => {
    const marked = [];
    try {
      for (const g of gs) {
        await putB(PREFIX + g.key, JSON.stringify({ line: lineOf(g), at: Date.now() }), { access: 'public', addRandomSuffix: false, contentType: 'application/json' });
        marked.push(g);
      }
      return true;
    } catch (e) {
      if (marked.length) await delB(marked.map((g) => PREFIX + g.key)).catch(() => {});
      return false;
    }
  };
  const unmark = (gs) => delB(gs.map((g) => PREFIX + g.key)).catch(() => {});

  const done = [], failed = [];
  if (tw) {
    for (const t of textsFor(fresh)) {
      if (!(await mark(t.games))) { failed.push(t.text); continue; }
      if (await sendSms(tw, t.sms)) done.push(t.text); else { await unmark(t.games); failed.push(t.text); }
    }
    return res.status(200).json({ ok: !failed.length, today: now.date, via: 'twilio', sent: done.length, failed: failed.length });
  }

  // one Final Scores email per night that has a new score (almost always just tonight)
  const acesGames = await (deps.loadAcesGames || loadAcesGames)();
  const site = siteUrl();
  for (const date of [...new Set(fresh.map((g) => g.date))].sort()) {
    const gs = fresh.filter((g) => g.date === date);
    const d = finalsFor(rows, date, acesGames);
    if (!d) continue;
    if (!(await mark(gs))) { failed.push(date); continue; }
    const email = buildFinalsEmail(d, site, { live: true, fresh: gs });
    const { html, attachments } = await attachLogos(email.html, site, deps.logoAttachments || logoAttachments);
    const ref = `<cl-finals-${date}@aceshoops.com>`;
    const ok = await send({ to, subject: email.subject, html, text: email.text, attachments, headers: { 'In-Reply-To': ref, References: ref } });
    console.log('cl-finals', JSON.stringify({ date, new: gs.length, games: d.games.length, final: d.games.filter((g) => g.final).length, delivered: ok, logos: attachments.length }));
    if (ok) done.push(date); else { await unmark(gs); failed.push(date); }
  }
  return res.status(200).json({ ok: !failed.length, today: now.date, via: 'email', sent: done.length, failed: failed.length });
}
