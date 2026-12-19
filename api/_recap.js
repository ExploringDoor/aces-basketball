// Game recap drafts for the News page (Adam, 12/18/26, pick "9": "When a game goes final, the
// site emails you a recap written from the box score. You fix it up and approve it, and it posts
// to News").
//
// How it fits together:
//   * api/_recapstep.js runs at the end of the box score email cron (api/box-email.js). Once a
//     game's box score has gone out it has Claude write a recap from that box score (the writing
//     call is api/_recapwrite.js), saves it as a DRAFT and emails Adam a link.
//   * The link opens /recap.html, which talks to api/recap.js: read the draft, change the words,
//     Post to the site, Take it down, Throw it away. The link carries a code only that email has.
//   * api/news.js gives the POSTED recaps to the News page and the home page.
// Nothing is ever public until Adam posts it.
//
// This file is the pure part (no network): the facts handed to the writer, reading the writer's
// answer, cleaning what gets saved, the link code, and the shape the News page reads.
// Storage: one Firestore doc, RECAPS_PATH, { json: { <board game id>: recap } }.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { SITE_TAG } from './_site.js';

export const RECAPS_PATH = `scouting_meta/${SITE_TAG}_recaps`;
export const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DOW = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

// ── the code in the emailed link ────────────────────────────────────────
// HMAC of the game id under the site's cron secret: nothing to store, can't be guessed, and it
// only opens that one recap.
export function recapToken(id, secret = process.env.RECAP_SECRET || process.env.CRON_SECRET || '') {
  if (!secret || !ID_RE.test(String(id || ''))) return '';
  return createHmac('sha256', secret).update('aces-recap|' + id).digest('hex').slice(0, 40);
}
export function tokenOk(id, given, secret) {
  const want = recapToken(id, secret);
  const got = String(given || '');
  if (!want || got.length !== want.length) return false;
  try { return timingSafeEqual(Buffer.from(want), Buffer.from(got)); } catch { return false; }
}

// ── dates ───────────────────────────────────────────────────────────────
const dayOf = (iso) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || '')); return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], 12)) : null; };
/** "2026-12-17" → "Thursday, December 17, 2026" (or without the weekday). */
export function longDate(iso, weekday = true) {
  const d = dayOf(iso);
  if (!d) return '';
  const md = `${MONTH[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
  return weekday ? `${DOW[d.getUTCDay()]}, ${md}` : md;
}

// ── the facts the writer gets ───────────────────────────────────────────
const n = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const shot = (m, a) => `${n(m)}-${n(a)}`;
/** One player's line in words: "#24 Kyle Parrish: 22 points (8-13 FG, 3-5 3PT, 3-4 FT), 5 rebounds, 6 assists, 2 steals". */
export function playerLine(r) {
  const t = r.t || {};
  const cnt = (v, word) => `${n(v)} ${word}${n(v) === 1 ? '' : 's'}`;
  const bits = [`${cnt(t.pts, 'point')} (${shot(t.fgm, t.fga)} FG, ${shot(t.fg3m, t.fg3a)} 3PT, ${shot(t.ftm, t.fta)} FT)`];
  if (n(t.reb)) bits.push(cnt(t.reb, 'rebound'));
  if (n(t.ast)) bits.push(cnt(t.ast, 'assist'));
  if (n(t.stl)) bits.push(cnt(t.stl, 'steal'));
  if (n(t.blk)) bits.push(cnt(t.blk, 'block'));
  return `${r.num !== '' && r.num != null ? '#' + r.num + ' ' : ''}${r.name}: ${bits.join(', ')}${r.starter ? ' (started)' : ''}`;
}
/** The first day of the season a date falls in (seasons run August to July). */
export function seasonStart(date) {
  const y = Number(String(date).slice(0, 4)), m = Number(String(date).slice(5, 7));
  return `${m >= 8 ? y : y - 1}-08-01`;
}
/** Wins and losses from the board's finals ({ date: { us, them } }) in the season of `date`, up to and including it. */
export function recordThrough(finals, date, sched = []) {
  const league = new Set((sched || []).filter((g) => g && g.conf && g.iso).map((g) => String(g.iso).slice(0, 10)));
  const from = seasonStart(date);
  let w = 0, l = 0, lw = 0, ll = 0;
  for (const [d, f] of Object.entries(finals || {})) {
    if (d > date || d < from || !f || !Number.isFinite(f.us) || !Number.isFinite(f.them) || f.us === f.them) continue;
    const win = f.us > f.them;
    if (win) w++; else l++;
    if (league.has(d)) { if (win) lw++; else ll++; }
  }
  return { w, l, lw, ll };
}
/**
 * What comes next after `date`: { day, game } for a scheduled game, { day, tournament } for a
 * tournament day (opponent not known yet), or null. tournaments = [{ name, days, venue }].
 */
export function nextGameAfter(sched, date, tournaments = []) {
  const g = (sched || []).filter((x) => x && x.iso && String(x.iso).slice(0, 10) > date && x.opp).sort((a, b) => (a.iso < b.iso ? -1 : 1))[0] || null;
  const t = (tournaments || []).flatMap((x) => (x && Array.isArray(x.days) ? x.days.filter((d) => d > date).map((d) => ({ day: d, tournament: x })) : []))
    .sort((a, b) => (a.day < b.day ? -1 : 1))[0] || null;
  const gDay = g ? String(g.iso).slice(0, 10) : '';
  if (t && (!g || t.day < gDay)) return t;
  return g ? { day: gDay, game: g } : null;
}

/**
 * Everything the writer may use, as plain lines. Only what the scorer's table recorded: no
 * play by play, no quotes, nothing about the crowd.
 * game = the board's game doc; box = boxFromBoard(); oppNames = { jersey: name } when we have them;
 * sched = the site's schedule rows (aces-games.json); finals = the board's finals this season.
 */
export function recapFacts({ game, box, oppNames = {}, sched = [], tournaments = [], finals = {} }) {
  const us = n(game.us), them = n(game.them), opp = String(game.opponent || 'the opponent').trim();
  const date = String(game.date || '').slice(0, 10);
  const row = (sched || []).find((g) => g && String(g.iso || '').slice(0, 10) === date) || null;
  const lines = [];
  lines.push(`Result: Lower Merion ${us}, ${opp} ${them} (${us > them ? 'Aces win' : 'Aces loss'}).`);
  if (longDate(date)) lines.push(`Date: ${longDate(date)}.`);
  if (row) {
    lines.push(`Where: ${row.neutral ? `neutral site${row.venue ? ', ' + row.venue : ''}` : row.home ? `home, ${row.venue || 'Kobe Bryant Gymnasium'}` : `away${row.venue ? ', ' + row.venue : ''}`}.`);
    lines.push(row.conf ? 'This was a Central League game.' : 'This was a non-league game.');
  }
  // The board keeps period scores as { 1: { us, them }, 2: ... }. They are only used when every
  // period from the first is there and they add up to the final (a missed tap must not become a fact).
  const per = box && box.quarters && typeof box.quarters === 'object' ? box.quarters : {};
  const nums = Object.keys(per).map(Number).filter((k) => Number.isInteger(k) && k >= 1).sort((x, y) => x - y);
  const q = nums.map((k) => per[k]);
  const whole = nums.length >= 4 && nums.every((k, i) => k === i + 1) && q.every((x) => x && Number.isFinite(x.us) && Number.isFinite(x.them))
    && q.reduce((t, x) => t + x.us, 0) === us && q.reduce((t, x) => t + x.them, 0) === them;
  if (whole) {
    const label = (i) => (i < 4 ? `Q${i + 1}` : `OT${i - 3}`);
    lines.push(`Score by period (Lower Merion-${opp}): ${q.map((x, i) => `${label(i)} ${x.us}-${x.them}`).join(', ')}.`);
    lines.push(`Halftime: Lower Merion ${q[0].us + q[1].us}, ${opp} ${q[0].them + q[1].them}.`);
    if (q.length > 4) lines.push(`The game went to ${q.length - 4 === 1 ? 'overtime' : q.length - 4 + ' overtimes'}.`);
  }
  const rec = recordThrough(finals, date, sched);
  if (rec.w + rec.l > 0) lines.push(`Aces record after this game: ${rec.w}-${rec.l}${rec.lw + rec.ll ? ` (${rec.lw}-${rec.ll} in the Central League)` : ''}.`);
  // players the roster no longer knows are left out rather than written up as "Removed player"
  const rows = ((box && box.rows) || []).filter((r) => r && r.key !== 'team' && r.name && r.name !== 'Removed player');
  if (rows.length) {
    lines.push('', 'Aces box score, highest scorer first:');
    for (const r of rows) lines.push('  ' + playerLine(r));
  }
  const tot = box && box.usTot;
  if (tot && n(tot.fga)) {
    const extra = [['reb', 'rebounds'], ['ast', 'assists'], ['stl', 'steals']].filter(([k]) => n(tot[k]) > 0).map(([k, w]) => `${n(tot[k])} ${w}`);
    lines.push(`Aces team totals: ${shot(tot.fgm, tot.fga)} FG, ${shot(tot.fg3m, tot.fg3a)} 3PT, ${shot(tot.ftm, tot.fta)} FT${extra.length ? ', ' + extra.join(', ') : ''}.`);
  }
  const oppRows = ((box && box.oppRows) || []).filter((r) => r && /^[0-9]{1,2}$/.test(String(r.onum)) && n(r.t && r.t.pts) > 0).slice(0, 4);
  if (oppRows.length) {
    lines.push('', `${opp} leading scorers:`);
    for (const r of oppRows) lines.push(`  ${oppNames[r.onum] ? oppNames[r.onum] : '#' + r.onum}: ${n(r.t.pts)} points`);
  }
  // No tip times: a game far from home is listed in Eastern time, and a wrong time is worse than none.
  const next = nextGameAfter(sched, date, tournaments);
  if (next && next.game) lines.push('', `Next game: ${longDate(next.day)}, ${next.game.neutral ? 'vs' : next.game.home ? 'home vs' : 'at'} ${next.game.opp}${next.game.neutral && next.game.venue ? ' (' + next.game.venue + ')' : ''}.`);
  if (next && next.tournament) lines.push('', `Next game: ${longDate(next.day)}, in the ${next.tournament.name} tournament${next.tournament.venue ? ' (' + next.tournament.venue + ')' : ''}; the opponent is not set yet.`);
  return lines.join('\n');
}

// ── reading and cleaning recap text ─────────────────────────────────────
const tidy = (s) => String(s == null ? '' : s).replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').replace(/[ \t]+/g, ' ').trim();
/** A headline and paragraphs fit to save: plain text, sane lengths. */
export function cleanRecap({ headline, body } = {}) {
  const paras = (Array.isArray(body) ? body : String(body == null ? '' : body).split(/\n\s*\n|\r\n\s*\r\n/))
    .map((p) => tidy(String(p).replace(/\s*\n\s*/g, ' '))).filter(Boolean).slice(0, 14).map((p) => p.slice(0, 1600));
  return { headline: tidy(String(headline == null ? '' : headline).replace(/\s*\n\s*/g, ' ')).replace(/^["'“”]+|["'“”]+$/g, '').slice(0, 140), body: paras };
}
/** The writer answers with the headline on the first line, a blank line, then the paragraphs. */
export function parseDraft(text) {
  const t = String(text || '').replace(/\r\n/g, '\n').trim();
  const cut = t.indexOf('\n');
  if (cut < 0) return cleanRecap({ headline: '', body: t });
  const head = t.slice(0, cut).replace(/^#+\s*/, '').replace(/^(headline|title)\s*:\s*/i, '').replace(/\*\*/g, '');
  return cleanRecap({ headline: head, body: t.slice(cut + 1) });
}
export const recapOk = (r) => !!r && typeof r.headline === 'string' && r.headline.length >= 4 && Array.isArray(r.body) && r.body.length >= 1 && r.body.join(' ').length >= 80;

// ── storage shape ───────────────────────────────────────────────────────
export function recapsOf(doc) {
  try { const v = JSON.parse(String((doc && doc.json) || '{}')); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; }
  catch { return {}; }
}
const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
const firstSentence = (p) => { const m = /^(.{40,220}?[.!?])(\s|$)/.exec(String(p || '')); return m ? m[1] : String(p || '').slice(0, 200); };

/** A posted recap in the shape the News page reads (see `news` in src/shared/index.jsx). */
export function newsItem(r) {
  const date = String(r.date || '').slice(0, 10);
  return {
    id: `recap-${date}-${slug(r.opp)}`,
    date: longDate(date, false),
    sortKey: Number(date.replace(/-/g, '')) || 0,
    category: 'Game Recap',
    title: r.headline,
    excerpt: firstSentence(r.body[0]),
    body: r.body,
    score: Number.isFinite(r.us) && Number.isFinite(r.them) ? { us: r.us, them: r.them, opp: String(r.opp || '') } : null,
  };
}
/** Posted recaps only, newest first, as News items. */
export function postedNews(recaps) {
  return Object.values(recaps || {})
    .filter((r) => r && r.state === 'posted' && recapOk(r) && /^\d{4}-\d{2}-\d{2}/.test(String(r.date || '')))
    .map(newsItem).sort((a, b) => b.sortKey - a.sortKey);
}
