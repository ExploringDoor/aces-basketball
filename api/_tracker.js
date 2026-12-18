// Central League Alumni Tracker data (aceshoops.com/tracker, the home page "Aces in College" strip
// and the Monday "Aces in College" email).
//
// Since 12/18/26 the live copy lives in Firestore (TRACKER_PATH, the whole tracker as one JSON
// string) and the website's own server keeps it up to date (api/tracker-sync.js, a cron). Adam,
// 12/18/26, about the old morning job on his Mac: "why is it asking me every morning", then "3."
// (move it to the server). public/data/cl-alumni.json is now only the starting copy and the
// fallback when Firestore can't be read.
//
// This file holds the pure parts: reading the college athletics pages (Sidearm "classic" pages,
// Sidearm "Nuxt" pages), matching our player in a box score, and the checks that keep a sync
// from ever writing a broken tracker. No network here except loadTracker().
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SITE_TAG } from './_site.js';
import { fbAdminConfigured, fsGetMeta } from './_firestore.js';

export const TRACKER_PATH = `scouting_meta/${SITE_TAG}_cl_tracker`;
export const SYNC_PATH = `scouting_meta/${SITE_TAG}_cl_tracker_sync`;
export const MAX_JSON_BYTES = 900000;   // Firestore caps a document at 1 MiB

export function bundledTracker() {
  return JSON.parse(readFileSync(join(process.cwd(), 'public', 'data', 'cl-alumni.json'), 'utf8'));
}

/**
 * The tracker the site shows: Firestore first, else the copy bundled with the deploy.
 * strict: a Firestore failure (or a broken live copy) throws instead of falling back; only a live
 * copy that doesn't exist yet (or no Firestore at all, as in local tests) falls back. The Monday email uses this, the public page doesn't.
 */
export async function loadTracker({ strict = false } = {}) {
  if (fbAdminConfigured()) {
    try {
      const m = await fsGetMeta(TRACKER_PATH);
      if (m) {
        const data = typeof m.doc.json === 'string' ? JSON.parse(m.doc.json) : null;
        if (data && typeof data === 'object' && !Array.isArray(data) && Object.keys(data).length) {
          return { data, source: 'live', updated_at: m.doc.updated_at || '', updateTime: m.updateTime };
        }
        throw new Error('tracker_doc_broken');
      }
    } catch (e) { if (strict) throw e; }
  }
  return { data: bundledTracker(), source: 'bundled', updated_at: '' };
}

// ── text helpers ────────────────────────────────────────────────────────
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', ndash: '–', mdash: '—' };
export function decode(s) {
  return String(s == null ? '' : s).replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,8});/gi, (m, e) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m;
    }
    const v = ENT[e.toLowerCase()];
    return v === undefined ? m : v;
  });
}
export function textOf(h) {
  return decode(String(h == null ? '' : h).replace(/<(script|style|svg)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ').trim();
}
// The first whole number in a cell ("34:12" → 34, "12.5" → 12, "1,050" → 1050, "" → 0).
const toInt = (v) => { const m = /-?\d+/.exec(String(v == null ? '' : v).replace(/(\d),(?=\d{3}\b)/g, '$1')); return m ? parseInt(m[0], 10) : 0; };
// A score: digits only, else null (a missing score must never become 0).
const toScore = (v) => { const m = /^\s*(\d{1,3})\s*$/.exec(String(v == null ? '' : v)); return m ? +m[1] : null; };
const absUrl = (u, base) => { try { return new URL(decode(u), base).href; } catch { return ''; } };

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
  january: 1, february: 2, march: 3, april: 4, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12 };
const pad = (n) => String(n).padStart(2, '0');
/** "Dec 13" + season start year 2026 → "2026-12-13"; January to July belong to the next year. */
export function seasonDate(month, day, startYear) {
  const m = MONTHS[String(month || '').toLowerCase().replace(/\.$/, '')];
  const d = parseInt(day, 10);
  if (!m || !(d >= 1 && d <= 31) || !startYear) return '';
  return `${m >= 7 ? startYear : startYear + 1}-${pad(m)}-${pad(d)}`;
}
/** Season start year from a player's games (the year of his earliest game, moved back for Jan to Jul). */
export function seasonStartYear(games) {
  const ds = (games || []).map((g) => String(g && g.date || '')).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
  if (!ds.length) return 0;
  const y = +ds[0].slice(0, 4), m = +ds[0].slice(5, 7);
  return m >= 7 ? y : y - 1;
}

// ── names ───────────────────────────────────────────────────────────────
const SUFFIX = new Set(['jr', 'sr', 'ii', 'iii', 'iv', 'v']);
const clean = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const word = (s) => clean(s).replace(/[^a-z]/g, '');
/** "Hicke, Jackson" / "HICKE,JACKSON" / "Pendergrass III, Teddy" / "Teddy Pendergrass III" → { last, first }. */
export function nameKey(s) {
  s = decode(String(s || '')).replace(/\s+/g, ' ').trim();
  let last, first;
  if (s.includes(',')) {
    const [a, ...b] = s.split(',');
    last = a; first = b.join(' ');
  } else {
    // "Teddy Pendergrass III" → first "teddy", last "pendergrass"; "Luke Van Horn" → last "vanhorn"
    const parts = s.split(' ');
    while (parts.length > 1 && SUFFIX.has(word(parts[parts.length - 1]))) parts.pop();
    first = parts.length > 1 ? parts.shift() : ''; last = parts.join(' ');
  }
  const lastWords = String(last).split(/\s+/).filter((w) => w && !SUFFIX.has(word(w)));
  return { last: lastWords.map(word).join(''), first: word(String(first).trim().split(/\s+/)[0] || '') };
}
const numKey = (n) => { const s = String(n == null ? '' : n).trim(); return /^\d+$/.test(s) ? s : ''; };
/**
 * How sure a row is him: 0 unless the last name matches and the first initial doesn't clash; then
 * +2 for his jersey number, +2 for his first name (+1 for just its initial). A row needs 2 or more
 * to count: a last name alone is never enough (a teammate can share it).
 */
function matchScore(r, me, num) {
  const k = nameKey(r.name);
  if (!me.last || k.last !== me.last) return 0;
  // A first name that clearly isn't his rules the row out, whatever the number says.
  if (me.first && k.first && k.first[0] !== me.first[0]) return 0;
  let s = 0;
  if (num && numKey(r.num) === num) s += 2;
  if (me.first && k.first) s += k.first === me.first ? 2 : 1;
  return s;
}
/**
 * Our player's row among one team's rows ({ name, num }). Returns { row }, or { row: null, why }
 * where why is "not_listed" ONLY when nothing on that team could be him (no row with his last
 * name, something like it, or his number); otherwise "unsure" or "two_players_same_name".
 */
export function findPlayer(rows, player) {
  const me = nameKey(player.name);
  const num = numKey(player.num);
  const list = Array.isArray(rows) ? rows : [];
  const scored = list.map((r) => ({ r, s: matchScore(r, me, num) })).filter((x) => x.s >= 2).sort((a, b) => b.s - a.s);
  if (scored.length && (scored.length === 1 || scored[0].s > scored[1].s)) return { row: scored[0].r };
  if (scored.length) return { row: null, why: 'two_players_same_name' };
  const maybe = list.some((r) => {
    const k = nameKey(r.name);
    if (num && numKey(r.num) === num) return true;
    return !!me.last && !!k.last && (k.last === me.last || (k.last.length >= 4 && me.last.length >= 4 && (k.last.includes(me.last) || me.last.includes(k.last))));
  });
  return { row: null, why: maybe ? 'unsure' : 'not_listed' };
}

/** A box line that adds up: points = 2 x field goals + threes + free throws, makes within tries. */
export function lineLooksRight(b) {
  if (!b || b.dnp) return !!b;
  const pair = (x) => { const m = /^(\d+)-(\d+)$/.exec(String(x || '')); return m ? [+m[1], +m[2]] : null; };
  const fg = pair(b.fg), tp = pair(b.tp), ft = pair(b.ft);
  if (!fg || !tp || !ft) return false;
  const nums = ['min', 'reb', 'ast', 'stl', 'blk', 'pts'].map((k) => b[k]);
  if (!nums.every((n) => Number.isInteger(n) && n >= 0)) return false;
  return b.pts === 2 * fg[0] + tp[0] + ft[0] && fg[0] <= fg[1] && tp[0] <= tp[1] && ft[0] <= ft[1] && tp[0] <= fg[0] && tp[1] <= fg[1] && b.min <= 70;
}

// ── opponent names ──────────────────────────────────────────────────────
const OPP_DROP = new Set(['university', 'college', 'of', 'the', 'at', 'vs', 'state', 'st', 'u', 'pa', 'ny', 'nj', 'md', 'exhibition', 'no', 'community', 'cc', 'game', 'games', 'men', 'mens', 'basketball']);
const oppWords = (s) => clean(decode(s)).replace(/\(.*?\)/g, ' ').replace(/#\d+|\bno\.\s*\d+/g, ' ').split(/[^a-z0-9]+/)
  .filter((w) => w && !OPP_DROP.has(w) && !/^\d+$/.test(w));
/** 0..1, how alike two opponent names are ("King's College (Pa.)" vs "King's" = 1). */
export function oppSimilarity(a, b) {
  const A = oppWords(a), B = oppWords(b);
  if (!A.length || !B.length) return 0;
  const hit = A.filter((w) => B.some((x) => x === w || (w.length >= 4 && x.length >= 4 && (x.startsWith(w) || w.startsWith(x))))).length;
  return hit / Math.min(A.length, B.length);
}
/** "TCNJ" = The College of New Jersey, "NYU", "UCCS", "UDC", "NJIT". */
export function oppAcronym(short, long) {
  const t = String(short || '').trim();
  if (!/^[A-Za-z]{2,6}$/.test(t)) return false;
  const a = t.toLowerCase();
  const words = clean(decode(long)).replace(/\(.*?\)/g, ' ').replace(/#\d+|\bno\.\s*\d+/g, ' ').split(/[^a-z]+/).filter(Boolean);
  const init = (skip) => words.filter((w) => !skip.includes(w)).map((w) => w[0]).join('');
  return [init([]), init(['of', 'at', 'in', 'and']), init(['of', 'the', 'at', 'in', 'and'])].includes(a);
}
// Other teams' games at a tournament a college hosts: "Sarah Lawrence v Regis (MA)", "RPI vs. Haverford".
const otherTeamsGame = (opp) => /\s(vs?\.?)\s/i.test(String(opp || ''));
export const PLACEHOLDER = /\b(tba|tbd|winner|loser|consolation|championship|semifinals?|quarterfinals?|finals?|first round|playoffs?|tournament|opponent)\b/i;

// ── result text ─────────────────────────────────────────────────────────
/** "W, 92-66" / "L, 73-74 (OT)" / "W, 81-76 OT" / "L, 85-87 (3 OT)" → { wl, a, b, ot }. */
export function parseResultText(s) {
  const t = String(s || '').replace(/\s+/g, ' ').trim();
  const m = /^([WLT])\b\s*,?\s*(\d{1,3})\s*-\s*(\d{1,3})(.*)$/i.exec(t);
  if (!m) return null;
  const o = /(\d)?\s*OT\b/i.exec(m[4] || '');
  return { wl: m[1].toUpperCase(), a: +m[2], b: +m[3], ot: o ? (o[1] ? +o[1] : 1) : 0 };
}
/** Our score first, whatever order the site printed: a win is the higher score. */
export function resultString(wl, x, y, ot) {
  if (wl !== 'W' && wl !== 'L') return '';
  if (!Number.isFinite(x) || !Number.isFinite(y) || x === y) return '';
  const us = wl === 'W' ? Math.max(x, y) : Math.min(x, y);
  const them = wl === 'W' ? Math.min(x, y) : Math.max(x, y);
  return `${wl} ${us}-${them}` + (ot > 1 ? ` ${ot}OT` : ot === 1 ? ' OT' : '');
}

// ── Nuxt pages (the big D1 Sidearm sites) ───────────────────────────────
/** The page's __NUXT_DATA__ payload with a resolver for its index references, or null. */
export function nuxtData(html) {
  const m = /<script[^>]*id="__NUXT_DATA__"[^>]*>([\s\S]*?)<\/script>/.exec(String(html || ''));
  if (!m) return null;
  let a;
  try { a = JSON.parse(m[1]); } catch { return null; }
  if (!Array.isArray(a)) return null;
  const WRAP = new Set(['Reactive', 'ShallowReactive', 'Ref', 'ShallowRef', 'EmptyRef', 'EmptyShallowRef', 'Object']);
  const resolve = (i, depth = 0) => {
    if (typeof i !== 'number' || i < 0 || i >= a.length || depth > 40) return null;
    const x = a[i];
    if (Array.isArray(x)) {
      if (x.length && typeof x[0] === 'string') {
        if (WRAP.has(x[0])) return x.length > 1 ? resolve(x[1], depth + 1) : null;
        if (x[0] === 'Date') return x[1];
        if (x[0] === 'Set') return x.slice(1).map((j) => resolve(j, depth + 1));
        if (x[0] === 'Map' || x[0] === 'null' || x[0] === 'RegExp' || x[0] === 'BigInt') return null;
      }
      return x.map((j) => resolve(j, depth + 1));
    }
    if (x && typeof x === 'object') {
      const o = {};
      for (const [k, v] of Object.entries(x)) o[k] = resolve(v, depth + 1);
      return o;
    }
    return x;
  };
  return { a, resolve };
}
const nuxtObjects = (nd, test) => {
  const out = [];
  if (!nd) return out;
  nd.a.forEach((x, i) => { if (x && typeof x === 'object' && !Array.isArray(x) && test(x)) out.push(nd.resolve(i)); });
  return out;
};

// ── schedule rows: { date, time, opp, site, wl, a, b, ot, box, other } ─────
export function nuxtSchedule(html, base) {
  const nd = nuxtData(html);
  if (!nd) return null;
  const byId = new Map();
  for (const g of nuxtObjects(nd, (x) => 'opponent' in x && 'date' in x && 'result' in x)) {
    if (!g || !g.id) continue;
    const prev = byId.get(g.id) || {};
    for (const [k, v] of Object.entries(g)) if (prev[k] == null && v != null) prev[k] = v;
    byId.set(g.id, prev);
  }
  // Only this page's own sport: a page header can carry other sports' scores. Rows with a known
  // sport that isn't the one most rows have are dropped.
  const sportOf = (g) => String((g.sport && (g.sport.shortname || g.sport.globalSportShortname)) || (/\/sports\/([a-z-]+)\//.exec(String(g.opponent_history_path || '')) || [])[1] || '').toLowerCase();
  const counts = new Map();
  for (const g of byId.values()) { const sp = sportOf(g); if (sp) counts.set(sp, (counts.get(sp) || 0) + 1); }
  const main = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  const rows = [];
  for (const g of byId.values()) {
    const sp = sportOf(g);
    if (sp && main && sp !== main[0]) continue;
    const date = String(g.date || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const r = g.result && typeof g.result === 'object' ? g.result : {};
    const wl = /^[WL]$/.test(String(r.status || '')) ? r.status : '';
    const box = r.boxscore ? (typeof r.boxscore === 'string' ? r.boxscore : r.boxscore.url) : '';
    const loc = String(g.location_indicator || g.locationIndicator || '').toUpperCase();
    const opp = textOf((g.opponent && (g.opponent.title || g.opponent.name)) || '');
    rows.push({
      date, time: String(g.time || ''), opp, site: /^[HAN]$/.test(loc) ? loc : '',
      wl, a: wl ? toScore(r.team_score ?? r.teamScore) : null, b: wl ? toScore(r.opponent_score ?? r.opponentScore) : null,
      ot: 0, box: box ? absUrl(box, base) : '', other: otherTeamsGame(opp),
      exhibition: /exhibition/i.test(opp) || /^E$/i.test(String(g.type || '')),
      note: /postpon|cancel|suspend/i.test(`${r.prescore_info || ''} ${g.noplay_text || ''}`) ? `${textOf(r.prescore_info || '')} ${textOf(g.noplay_text || '')}`.trim() : '',
    });
  }
  return rows;
}

export function classicSchedule(html, base, startYear) {
  const parts = String(html || '').split(/<li class="sidearm-schedule-game /).slice(1);
  if (!parts.length) return null;
  const rows = [];
  for (let p of parts) {
    const cut = p.search(/<\/ul>\s*<\/div>\s*<\/div>\s*<\/section>|<footer\b/i);
    if (cut > 0) p = p.slice(0, cut);
    const cls = ' ' + p.slice(0, p.indexOf('"')) + ' ';
    const site = /home-game/.test(cls) ? 'H' : /away-game/.test(cls) ? 'A' : /neutral-game/.test(cls) ? 'N' : '';
    const dm = /sidearm-schedule-game-opponent-date[^>]*>\s*<span>([\s\S]*?)<\/span>(?:\s*<span>([\s\S]*?)<\/span>)?/.exec(p);
    const dtxt = dm ? textOf(dm[1]) : '';
    const md = /([A-Za-z]{3,9})\.?\s+(\d{1,2})/.exec(dtxt);
    let date = md ? seasonDate(md[1], md[2], startYear) : '';
    const om = /class="sidearm-schedule-game-opponent-name">([\s\S]*?)<\/div>/.exec(p);
    const opp = om ? textOf(om[1]) : '';
    const rm = /class="sidearm-schedule-game-result[^"]*">([\s\S]*?)<\/div>/.exec(p);
    const rtxt = rm ? textOf(rm[1]) : '';
    const pr = parseResultText(rtxt);
    const clsWL = (/\s([WL])\s/.exec(cls) || [])[1] || '';
    const wl = pr ? pr.wl : (/sidearm-schedule-game-completed/.test(cls) ? clsWL : '');
    // The box score link, checked against the row's own date when the link says one.
    let box = '';
    const re = /<a\b[^>]*href="([^"]*\/boxscore\/[^"]*)"[^>]*>/gi;
    let am;
    while ((am = re.exec(p))) {
      const lab = (/aria-label="([^"]*)"/.exec(am[0]) || [])[1] || '';
      const ld = /on ([A-Za-z]+) (\d{1,2}), (\d{4})/.exec(decode(lab));
      if (ld) {
        const m = MONTHS[ld[1].toLowerCase()];
        const iso = m ? `${ld[3]}-${pad(m)}-${pad(+ld[2])}` : '';
        if (!date) date = iso;
        if (iso && iso !== date) continue;
      }
      box = absUrl(am[1], base);
      break;
    }
    if (!date) continue;
    const tm = dm && dm[2] ? textOf(dm[2]) : '';
    rows.push({
      date, time: tm, opp, site, wl: wl === 'W' || wl === 'L' ? wl : '',
      a: pr && pr.wl !== 'T' ? pr.a : null, b: pr && pr.wl !== 'T' ? pr.b : null, ot: pr ? pr.ot : 0,
      box, other: otherTeamsGame(opp), exhibition: /exhibition/i.test(opp) || /\bexhibition\b/i.test(cls),
      note: /postpon|cancel|suspend/i.test(rtxt) ? rtxt : '',
    });
  }
  return rows;
}

/** Either kind of Sidearm schedule page → rows, or null when the page isn't one we can read. */
export function parseSchedule(html, base, startYear) {
  if (/__NUXT_DATA__/.test(html)) { const r = nuxtSchedule(html, base); if (r && r.length) return { kind: 'nuxt', rows: r }; }
  const r = classicSchedule(html, base, startYear);
  if (r && r.length) return { kind: 'classic', rows: r };
  return null;
}

// ── box scores: { periods, teams: [{ name, score, tenant, rows: [{ num, name, line, played }] }] } ──
const lineOf = (o) => ({
  min: o.min, fg: `${o.fgm}-${o.fga}`, tp: `${o.tpm}-${o.tpa}`, ft: `${o.ftm}-${o.fta}`,
  reb: o.reb, ast: o.ast, stl: o.stl, blk: o.blk, pts: o.pts,
});
const pairOf = (s) => { const m = /(\d+)\s*-\s*(\d+)/.exec(String(s || '')); return m ? [+m[1], +m[2]] : [0, 0]; };
const minutesOf = (s) => { const m = /^(\d+)(?::(\d+))?/.exec(String(s || '').trim()); return m ? (+m[1] + (m[2] && +m[2] >= 30 ? 1 : 0)) : 0; };

function cellsOf(tr) {
  const out = [];
  const re = /<(t[hd])\b([^>]*)>([\s\S]*?)<\/\1>/gi;
  let m;
  while ((m = re.exec(tr))) out.push({ attrs: m[2], label: decode((/data-label="([^"]*)"/i.exec(m[2]) || [])[1] || '').trim().toUpperCase(), html: m[3], text: textOf(m[3]) });
  return out;
}

export function classicBox(html) {
  const tables = String(html || '').match(/<table\b[\s\S]*?<\/table>/gi) || [];
  let periods = 0;
  const totals = [];
  const teams = [];
  const seen = new Set();
  for (const t of tables) {
    const trs = t.match(/<tr\b[\s\S]*?<\/tr>/gi) || [];
    const rows = trs.map(cellsOf);
    const cap = textOf((/<caption\b[\s\S]*?<\/caption>/i.exec(t) || [''])[0]);
    const head = rows[0] ? rows[0].map((c) => c.text) : [];
    // the score by half table: Team | 1 | 2 | (OT...) | Total
    if (!periods && head.length >= 3 && /^team$/i.test(head[0])) {
      const ti = head.findIndex((x, i) => i > 0 && /^(total|t|f|final|tot)\b/i.test(x));
      if (ti >= 3) {
        periods = ti - 1;
        for (const r of rows.slice(1)) if (r.length > ti) totals.push({ name: r[0].text.replace(/^winner\s+/i, ''), score: toInt(r[ti].text) });
        continue;
      }
    }
    if (!/data-label="PTS"/i.test(t) || teams.length >= 2) continue;
    // Some pages repeat each team's table per half ("Gettysburg 31", "Gettysburg 32") after
    // the full game one: the first table for each team is the game.
    const cm = /^(.*?)\s+(\d{1,3})$/.exec(cap);
    const key = (cm ? cm[1] : cap).toLowerCase();
    if (key && seen.has(key)) continue;
    if (key) seen.add(key);
    const team = { name: cm ? cm[1] : cap, score: cm ? +cm[2] : null, tenant: null, rows: [] };
    for (const r of rows) {
      const by = {};
      for (const c of r) if (c.label) by[c.label] = c.text;
      if (by.PTS == null) continue;
      const nameCell = r.find((c) => /<a\b|,/.test(c.html) && !c.label) || r[1];
      if (!nameCell) continue;
      const an = /<a\b[^>]*>([\s\S]*?)<\/a>/i.exec(nameCell.html);
      let name = an ? textOf(an[1]) : nameCell.text.replace(/^\d+\s+/, '');
      name = name.replace(/^\d+\s+/, '').trim();
      if (!name || /^(totals?|team|tm)$/i.test(name)) continue;
      const num = (/\b(\d{1,2})\b/.exec(r[0] && !r[0].label ? r[0].text : '') || [])[1] || (/mobile-jersey-number[^>]*>\s*(\d{1,2})/.exec(nameCell.html) || [])[1] || '';
      const [fgm, fga] = pairOf(by.FG || by.FGM), [tpm, tpa] = pairOf(by['3PT'] || by['3P'] || by['3PM']), [ftm, fta] = pairOf(by.FT || by.FTM);
      const line = lineOf({ min: minutesOf(by.MIN), fgm, fga, tpm, tpa, ftm, fta,
        reb: toInt(by.REB), ast: toInt(by.A ?? by.AST), stl: toInt(by.STL), blk: toInt(by.BLK), pts: toInt(by.PTS) });
      const dnpText = /\bdnp\b|did not play/i.test(r.map((c) => c.text).join(' '));
      team.rows.push({ num, name, line, played: !dnpText });
    }
    if (team.rows.length) teams.push(team);
  }
  for (const tm of teams) {
    if (tm.score == null) { const hit = totals.find((x) => oppSimilarity(x.name, tm.name) >= 1); if (hit) tm.score = hit.score; }
  }
  return teams.length ? { periods, teams } : null;
}

export function nuxtBox(html) {
  const nd = nuxtData(html);
  if (!nd) return null;
  const teams = [];
  const seen = new Set();
  let periods = 0;
  for (const t of nuxtObjects(nd, (x) => 'players' in x && 'isTenantTeam' in x)) {
    if (!t || !Array.isArray(t.players)) continue;
    const key = `${t.name}|${t.isTenantTeam}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const ss = t.scoreSummary || {};
    if (Array.isArray(ss.periodSummaries)) periods = Math.max(periods, ss.periodSummaries.length);
    const rows = [];
    for (const p of t.players) {
      if (!p || !p.name) continue;
      const s = p.stats || {};
      const line = lineOf({ min: minutesOf(s.minutesPlayed), fgm: toInt(s.totalFieldGoalsMade), fga: toInt(s.totalFieldGoalsAttempted),
        tpm: toInt(s.threePointFieldGoalsMade), tpa: toInt(s.threePointFieldGoalsAttempted), ftm: toInt(s.freeThrowsMade), fta: toInt(s.freeThrowsAttempted),
        reb: toInt(s.totalRebounds), ast: toInt(s.assists), stl: toInt(s.steals), blk: toInt(s.blockedShots), pts: toInt(s.totalPointsScored) });
      rows.push({ num: String(p.uniform || ''), name: String(p.name), line, played: String(p.gamePlayed) !== '0' });
    }
    teams.push({ name: String(t.name || ''), score: toScore(ss.score), tenant: !!t.isTenantTeam, rows });
  }
  return teams.length ? { periods, teams } : null;
}

export function parseBox(html) {
  if (/__NUXT_DATA__/.test(html)) { const b = nuxtBox(html); if (b && b.teams.some((t) => t.rows.length)) return { kind: 'nuxt', ...b }; }
  const b = classicBox(html);
  return b ? { kind: 'classic', ...b } : null;
}

/**
 * Our team's side of a box score: the tenant team (Nuxt), else the team whose score is ours.
 * `us` = our score from the schedule (null if the schedule only said "Final").
 */
export function ourTeam(box, us, player) {
  if (!box || !box.teams.length) return null;
  const tenants = box.teams.filter((t) => t.tenant);
  if (tenants.length === 1) return tenants[0];
  if (us != null) {
    const byScore = box.teams.filter((t) => t.score === us);
    if (byScore.length === 1) return byScore[0];
  }
  const withMe = box.teams.filter((t) => findPlayer(t.rows, player).row);
  return withMe.length === 1 ? withMe[0] : null;
}

/** The two final scores from a box score (for schedules that only say "Final"). */
export function boxScores(box) {
  const s = box ? box.teams.map((t) => t.score).filter((x) => Number.isFinite(x)) : [];
  return s.length === 2 ? s : null;
}

// ── season stats pages ──────────────────────────────────────────────────
const STAT_KEYS = ['gp', 'gs', 'min', 'pts', 'reb', 'ast', 'stl', 'blk', 'fgm', 'fga', 'tpm', 'tpa', 'ftm', 'fta'];
export function classicStats(html) {
  const out = [];
  const tables = String(html || '').match(/<table\b[\s\S]*?<\/table>/gi) || [];
  for (const t of tables) {
    if (!/data-label="GP"/i.test(t) || !/data-label="FGA"/i.test(t)) continue;
    for (const tr of t.match(/<tr\b[\s\S]*?<\/tr>/gi) || []) {
      const r = cellsOf(tr);
      const by = {};
      for (const c of r) if (c.label) by[c.label] = c.text;
      if (by.GP == null || by.FGA == null || by.PTS == null) continue;
      const nameCell = r.find((c) => /<a\b|<button\b/.test(c.html) && !c.label);
      if (!nameCell) continue;
      const an = /<a\b[^>]*>([\s\S]*?)<\/a>/i.exec(nameCell.html);
      const name = (an ? textOf(an[1]) : nameCell.text).replace(/^\d+\s+/, '').trim();
      if (!name || /^(totals?|team|opponents?)$/i.test(name)) continue;
      const num = (/\b(\d{1,2})\b/.exec(r[0] && !r[0].label ? r[0].text : '') || [])[1] || '';
      out.push({ name, num, gp: toInt(by.GP), gs: toInt(by.GS), min: toInt(by.MIN), pts: toInt(by.PTS), reb: toInt(by.REB),
        ast: toInt(by.AST), stl: toInt(by.STL), blk: toInt(by.BLK), fgm: toInt(by.FGM), fga: toInt(by.FGA),
        tpm: toInt(by['3PT'] ?? by['3PM'] ?? by['3FG']), tpa: toInt(by['3PTA'] ?? by['3PA'] ?? by['3FGA']),
        ftm: toInt(by.FT ?? by.FTM), fta: toInt(by.FTA) });
    }
  }
  return out;
}
export function nuxtStats(html) {
  const nd = nuxtData(html);
  if (!nd) return [];
  return nuxtObjects(nd, (x) => 'playerName' in x && 'gamesPlayed' in x && 'fieldGoalsAttempted' in x).filter(Boolean).map((s) => ({
    name: String(s.playerName || ''), num: String(s.playerUniform || ''),
    gp: toInt(s.gamesPlayed), gs: toInt(s.gamesStarted), min: toInt(s.minutesPlayed), pts: toInt(s.points), reb: toInt(s.rebounds),
    ast: toInt(s.assists), stl: toInt(s.steals), blk: toInt(s.blocks), fgm: toInt(s.fieldGoals), fga: toInt(s.fieldGoalsAttempted),
    tpm: toInt(s.threePointFieldGoals), tpa: toInt(s.threePointFieldGoalsAttempted), ftm: toInt(s.freeThrows), fta: toInt(s.freeThrowsAttempted),
  }));
}
/** Our player's overall season line (the overall table has the most games, conference tables fewer). */
export function seasonLine(html, player) {
  const rows = /__NUXT_DATA__/.test(html) ? nuxtStats(html) : classicStats(html);
  const me = nameKey(player.name);
  const num = numKey(player.num);
  const scored = rows.map((r) => ({ r, s: matchScore(r, me, num) })).filter((x) => x.s >= 2);
  if (!scored.length) return null;
  const top = Math.max(...scored.map((x) => x.s));
  const best = scored.filter((x) => x.s === top).map((x) => x.r);
  if (new Set(best.map((r) => nameKey(r.name).first + '|' + numKey(r.num))).size !== 1) return null;
  best.sort((x, y) => y.gp - x.gp || y.min - x.min);
  const o = {};
  for (const k of STAT_KEYS) o[k] = best[0][k];
  return o;
}
/** Season totals that add up (points = 2 x field goals + threes + free throws, makes within tries). */
export function totalsLookRight(t) {
  if (!t || !STAT_KEYS.every((k) => Number.isInteger(t[k]) && t[k] >= 0)) return false;
  return t.pts === 2 * t.fgm + t.tpm + t.ftm && t.fgm <= t.fga && t.tpm <= t.tpa && t.ftm <= t.fta && t.tpm <= t.fgm && t.gs <= t.gp;
}
export { STAT_KEYS };

// ── the guard every save goes through ───────────────────────────────────
const done = (g) => !!(g && g.result && g.url && g.box);
/**
 * A sync may only fill in. Same players in the same order, every field kept, no game removed,
 * no finished game changed, photo/honors/name/number untouched, and a sane size.
 * Returns '' when safe, else the reason.
 */
export function unsafeChange(before, after) {
  if (!before || !after || typeof after !== 'object') return 'missing';
  const kb = Object.keys(before), ka = Object.keys(after);
  if (kb.length !== ka.length || kb.some((k, i) => ka[i] !== k)) return 'players_changed';
  for (const k of kb) {
    const b = before[k], a = after[k];
    if (!a || typeof a !== 'object') return 'player_missing:' + k;
    for (const f of Object.keys(b)) if (!(f in a)) return 'field_dropped:' + k + '.' + f;
    for (const f of ['name', 'hs', 'college', 'division', 'cls', 'num', 'grad', 'photo', 'honors', 'schedule_url', 'stats_url']) {
      if (JSON.stringify(b[f]) !== JSON.stringify(a[f])) return 'field_changed:' + k + '.' + f;
    }
    if (!Array.isArray(a.games)) return 'games_dropped:' + k;
    // The only games a sync may take away are unplayed tournament placeholders ("Consolation
    // Game") on a day that turned out to have one game for us, not two. (Unplayed games may also
    // move to a new date or get their real opponent's name, so they are counted, not matched.)
    const placeholders = (b.games || []).filter((g) => !done(g) && !g.result && PLACEHOLDER.test(String(g.opp || ''))).length;
    if (a.games.length < (b.games || []).length - placeholders) return 'games_dropped:' + k;
    // Every finished game must still be there, byte for byte (counted, so duplicates are fine).
    const have = new Map();
    for (const g of a.games) { const j = JSON.stringify(g); have.set(j, (have.get(j) || 0) + 1); }
    for (const g of b.games || []) {
      if (!done(g)) continue;
      const j = JSON.stringify(g);
      if (!have.get(j)) return 'finished_game_changed:' + k + '.' + g.date;
      have.set(j, have.get(j) - 1);
    }
    // A total that was a good number must stay one (a record entered by hand without totals is left alone).
    for (const s of STAT_KEYS) if (Number.isFinite(b[s]) && !(Number.isFinite(a[s]) && a[s] >= 0)) return 'bad_total:' + k + '.' + s;
  }
  const size = Buffer.byteLength(JSON.stringify(after));
  if (size > MAX_JSON_BYTES) return 'too_big';
  return '';
}
export const gameDone = done;
