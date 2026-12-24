// The box score email after a game is finalized on the Attitude Board (Adam, 12/11/26: "can you email me
// the box score immediately after the game is finalized"). Pure code, no network: api/box-email.js reads
// the game from the board and sends.
//
// The numbers are the board's own box score math, copied from attitude-board/js/box.js (emptyLine,
// lineupBox, boxTotals, boxParts, sumLines, boxMin, periodScores, startersOf) and js/app.js (plusMinus,
// mergedTotals, eventTotals, byNumber). The board is a separate app and its code can't be imported here,
// so keep these in step with it. tests/boxmail.test.mjs checks them against the board's own output.

const STATS = { ast: 1, to: 1, reb: 1, oreb: 1, dreb: 1, stl: 1, blk: 1 };   // box.js BOX_LABELS keys
const SHOT_PTS = { 2: 2, 3: 3, ft: 1 };
const KINDS = new Set(['sub', 'clock', 'shot', 'stat', 'foul', 'timeout', 'period']);

export const emptyLine = () => ({ min: 0, pts: 0, fgm: 0, fga: 0, fg3m: 0, fg3a: 0, ftm: 0, fta: 0, oreb: 0, dreb: 0, reb: 0, ast: 0, stl: 0, blk: 0, fb: 0, to: 0, pf: 0 });
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
// "__proto__" passes the id pattern, and as a key of a plain object it IS Object.prototype: a play doc
// written with that as its player would have its numbers land on every object in the function. Ids like
// that are dropped, and the maps keyed by ids have no prototype at all.
const PROTO = new Set(['__proto__', 'constructor', 'prototype']);
const okId = (v) => typeof v === 'string' && ID_RE.test(v) && !PROTO.has(v);
const int = (v, lo, hi) => { const n = Number(v); return Number.isFinite(n) && n >= lo && n <= hi ? Math.floor(n) : null; };

/** One lineup doc from Firestore, trimmed to what the box uses (the board's cleanLineup, loosely). */
export function cleanPlay(l) {
  if (!l || typeof l !== 'object' || !KINDS.has(l.kind)) return null;
  const side = l.side === 'them' ? 'them' : 'us';
  const o = { kind: l.kind, side, ts: Number(l.ts) || 0, period: int(l.period, 1, 9) || 1 };
  if (okId(l.pid)) o.pid = l.pid;
  if (l.onum != null && /^[0-9]{1,2}$|^unk$/.test(String(l.onum))) o.onum = String(l.onum);
  if (l.kind === 'shot') { o.shot = ['2', '3', 'ft'].includes(String(l.shot)) ? String(l.shot) : '2'; o.made = l.made === true; }
  if (l.kind === 'stat') { if (!STATS[l.stat]) return null; o.stat = l.stat; }
  if (l.kind === 'sub') o.on = l.on === true;
  return o;
}
export function cleanHustle(e) {
  if (!e || typeof e !== 'object' || !okId(e.pid) || typeof e.stat !== 'string' || !/^[A-Za-z0-9_]{1,40}$/.test(e.stat) || PROTO.has(e.stat)) return null;
  return { pid: e.pid, stat: e.stat, ts: Number(e.ts) || 0, period: int(e.period, 1, 9) || 1 };
}

function lineupBox(side, docs, out = Object.create(null)) {
  const get = (k) => (out[k] = out[k] || emptyLine());
  for (const l of docs) {
    if (l.side !== side) continue;
    const key = side === 'us' ? (l.pid || 'team') : (l.onum || 'team');
    if (l.kind === 'shot') {
      const t = get(key);
      if (l.shot === 'ft') { t.fta++; if (l.made) { t.ftm++; t.pts++; } }
      else { t.fga++; if (l.shot === '3') t.fg3a++; if (l.made) { t.fgm++; if (l.shot === '3') { t.fg3m++; t.pts += 3; } else t.pts += 2; } }
    } else if (l.kind === 'stat' && STATS[l.stat]) get(key)[l.stat]++;
  }
  return out;
}
// mergedTotals: once the game has hustle events they are the truth; else the totals saved at Finalize
function hustleTotals(game, events) {
  if (game.source !== 'import' && events.length) {
    const t = Object.create(null);
    for (const e of events) { t[e.pid] = t[e.pid] || Object.create(null); t[e.pid][e.stat] = (t[e.pid][e.stat] || 0) + 1; }
    return t;
  }
  // the totals saved on the game: only real ids, each a plain map of numbers
  const out = Object.create(null), saved = game.totals && typeof game.totals === 'object' ? game.totals : {};
  for (const pid of Object.keys(saved)) if (okId(pid) && saved[pid] && typeof saved[pid] === 'object') out[pid] = saved[pid];
  return out;
}
function boxTotals(side, game, docs, events) {
  const out = lineupBox(side, docs);
  const get = (k) => (out[k] = out[k] || emptyLine());
  if (side === 'us') {
    for (const [pid, t] of Object.entries(hustleTotals(game, events))) for (const k of ['oreb', 'dreb', 'stl', 'blk', 'fb']) if (t && t[k]) get(pid)[k] += Number(t[k]) || 0;
    for (const [pid, n] of Object.entries(game.pfouls || {})) if (n) get(pid).pf = Number(n) || 0;
  } else {
    for (const [n, c] of Object.entries(game.ofouls || {})) if (c) get(n === 'unk' ? 'team' : n).pf = Number(c) || 0;
  }
  for (const t of Object.values(out)) t.reb = t.oreb + t.dreb + t.reb;
  return out;
}
export function sumLines(lines) {
  const s = emptyLine();
  for (const t of lines) for (const k of Object.keys(s)) s[k] += t[k] || 0;
  return s;
}
export function plusMinus(docs) {
  const log = docs.slice().sort((a, b) => a.ts - b.ts);
  const on = new Set(), players = {};
  for (const e of log) {
    if (e.kind === 'sub') { if (e.on) on.add(e.pid); else on.delete(e.pid); continue; }
    if (e.kind !== 'shot' || !e.made || !on.size) continue;
    const v = (SHOT_PTS[e.shot] || 0) * (e.side === 'us' ? 1 : -1);
    on.forEach((pid) => (players[pid] = (players[pid] || 0) + v));
  }
  return players;
}
export function periodScores(docs) {
  const per = {};
  for (const l of docs) {
    if (l.kind !== 'shot' || !l.made) continue;
    const p = l.period || 1;
    per[p] = per[p] || { us: 0, them: 0 };
    per[p][l.side] += SHOT_PTS[l.shot] || 0;
  }
  return per;
}
export function startersOf(docs) {
  const on = new Set();
  docs.filter((l) => l.kind === 'sub').sort((a, b) => a.ts - b.ts).some((l) => { if (l.on && l.pid) on.add(l.pid); return on.size >= 5; });
  return on;
}
function byNumber(a, b) {
  const an = parseInt(a.num, 10), bn = parseInt(b.num, 10);
  if (isFinite(an) && isFinite(bn)) return an - bn;
  if (isFinite(an)) return -1;
  if (isFinite(bn)) return 1;
  return String(a.name).localeCompare(String(b.name));
}
// whole minutes, but under half a minute shows the seconds (board boxMin)
export const boxMin = (m) => (m == null ? '' : m > 0 && m < 0.5 ? '0:' + String(Math.round(m * 60)).padStart(2, '0') : String(Math.round(m)));

/**
 * The whole box score from what the board saves: game doc, its lineup and events, and the team's players.
 * -> { rows, usTot, themTot, oppRows, quarters, anyMin, starters }
 */
export function boxFromBoard({ game, lineup, events, players }) {
  const docs = (lineup || []).map(cleanPlay).filter(Boolean).sort((a, b) => a.ts - b.ts);
  const hus = (events || []).map(cleanHustle).filter(Boolean);
  const ps = (players || []).filter((p) => p && typeof p.id === 'string').map((p) => ({ id: p.id, name: String(p.name || '').slice(0, 60), num: p.num == null ? '' : String(p.num).slice(0, 3), active: p.active !== false }));
  const ours = boxTotals('us', game, docs, hus), theirs = boxTotals('them', game, docs, hus);
  const pm = plusMinus(docs);
  const starters = startersOf(docs);
  const noMins = game.noMins === true;
  const minOf = (pid) => (noMins ? null : game.minutes && game.minutes[pid] != null && Number.isFinite(Number(game.minutes[pid])) ? Number(game.minutes[pid]) : null);
  const anyStat = (t) => !!t && Object.values(t).some((v) => v);
  const active = ps.filter((p) => p.active);
  const seen = new Set(active.map((p) => p.id));
  const list = active.concat(Object.keys(ours).filter((k) => k !== 'team' && !seen.has(k)).map((k) => ps.find((p) => p.id === k) || { id: k, name: 'Removed player', num: '' })).sort(byNumber);
  const rows = list.map((p) => ({ key: p.id, name: p.name, num: p.num, t: ours[p.id] || emptyLine(), min: minOf(p.id), pm: pm[p.id], starter: starters.has(p.id) }))
    .map((r) => (r.pm == null && r.min > 0 ? { ...r, pm: 0 } : r))
    .filter((r) => anyStat(r.t) || r.min || (game.oncourt && game.oncourt[r.key]))
    .sort((a, b) => b.t.pts - a.t.pts || b.t.reb - a.t.reb || 0);
  if (anyStat(ours.team)) rows.push({ key: 'team', name: 'Team', num: '', t: ours.team, min: null, pm: null, starter: false });
  const oppRows = Object.entries(theirs).filter(([k]) => k !== 'team').map(([n, t]) => ({ onum: n, t })).sort((a, b) => b.t.pts - a.t.pts);
  if (anyStat(theirs.team)) oppRows.push({ onum: '', t: theirs.team });
  return { rows, usTot: sumLines(Object.values(ours)), themTot: sumLines(Object.values(theirs)), oppRows, quarters: periodScores(docs), anyMin: rows.some((r) => r.min != null), starters: starters.size };
}

// ---------------------------------------------------------------- the Attitude Board
// The board's own Attitude Board rows (attitude-board js/app.js: DEFAULT_STATS, statDefs, playPts, defPts,
// boardRows, ptsNote). Keep in step with the board; tests/boxmail.test.mjs and the scratchpad compare
// check them.
export const DEFAULT_STATS = [
  { key: 'oreb', label: 'Off. Rebounds', abbr: 'OR' }, { key: 'dreb', label: 'Def. Rebounds', abbr: 'DR' }, { key: 'defl', label: 'Deflections', abbr: 'DEF' },
  { key: 'stl', label: 'Steals', abbr: 'STL' }, { key: 'blk', label: 'Blocks', abbr: 'BLK' }, { key: 'chgAtt', label: 'Charge Attempts', abbr: 'CH A' },
  { key: 'chgTaken', label: 'Charges Taken', abbr: 'CHG' }, { key: 'fb', label: 'Floor Burns', abbr: 'FB' }, { key: 'bt', label: 'Backtaps', abbr: 'BT' },
];
const SAFE_KEY = /^[A-Za-z0-9_]{1,40}$/;
function statDefsOf(team) {
  const d = team && Array.isArray(team.statDefs) ? team.statDefs.filter((x) => x && SAFE_KEY.test(String(x.key || ''))).map((x) => ({ key: x.key, label: String(x.label || x.key).slice(0, 40), abbr: String(x.abbr || x.key).slice(0, 6) })) : [];
  return d.length ? d : DEFAULT_STATS;
}
function ptsMapOf(team) {
  const out = {}, m = team && team.statPts;
  if (m && typeof m === 'object' && !Array.isArray(m)) for (const k of Object.keys(m)) { const n = Number(m[k]); if (SAFE_KEY.test(k) && Number.isInteger(n) && n >= 2 && n <= 10) out[k] = n; }
  return out;
}
/** -> { rows: [{ pid, name, num, t, sum, min, apm }], anyMin, defs, note } sorted the board's way. */
export function attFromBoard({ game, events, players, team }) {
  const defs = statDefsOf(team), pts = ptsMapOf(team);
  const playPts = (k) => (Object.prototype.hasOwnProperty.call(pts, k) && pts[k] > 1 ? pts[k] : 1);
  const totals = hustleTotals(game, (events || []).map(cleanHustle).filter(Boolean));
  const ps = (players || []).filter((p) => p && typeof p.id === 'string');
  const pids = new Set([...Object.keys(totals), ...ps.filter((p) => p.active !== false).map((p) => p.id)]);
  const rows = [...pids].map((pid) => {
    const t = totals[pid] || {}, p = ps.find((x) => x.id === pid);
    const sum = defs.reduce((a, sd) => a + ((Number(t[sd.key]) || 0) * playPts(sd.key)), 0);
    const mv = game.minutes && game.minutes[pid] != null && Number.isFinite(Number(game.minutes[pid])) ? Number(game.minutes[pid]) : null;
    return { pid, name: p ? String(p.name || '').slice(0, 60) : '?', num: p && p.num != null ? String(p.num).slice(0, 3) : '', t, sum, min: mv, apm: mv && mv > 0 ? sum / mv : null };
  });
  const anyMin = rows.some((r) => r.min != null);
  rows.sort((a, b) => {
    if (anyMin) { const av = a.apm ?? -1, bv = b.apm ?? -1; if (bv !== av) return bv - av; }
    return b.sum - a.sum || a.name.localeCompare(b.name);
  });
  const w = Object.keys(pts).filter((k) => playPts(k) > 1).map((k) => {
    const d = defs.find((x) => x.key === k);
    if (d) return { i: defs.indexOf(d), t: `${d.label} count ${playPts(k)}` };
    const old = DEFAULT_STATS.find((x) => x.key === k);
    return { i: 99, t: `${old ? old.label : k} (not on the board) count ${playPts(k)}` };
  }).sort((a, b) => a.i - b.i).map((x) => x.t);
  return { rows, anyMin, defs, note: w.length ? `In the totals, ${w.join(' and ')}.` : '' };
}

// ---------------------------------------------------------------- the 10 Pack
// The board's own 10 Pack (attitude-board js/box.js: TEN_PACK, tenPackCore, ddPoints, ddName; js/app.js:
// cleanDD, ptsOf). Ten wars from the same totals as the box score, each a win, a loss or a tie; Energy,
// Charges and Double Figures are ours only, against a goal. Keep in step with the board:
// tests/boxmail.test.mjs checks the rules, and the real games were compared with the board's own cards.
const TEN_PACK = [
  { k: 'ast', label: 'Assist War', v: (t) => t.ast }, { k: 'reb', label: 'Board War', v: (t) => t.reb }, { k: 'to', label: 'Turnover War', v: (t) => t.to, fewer: true },
  { k: 'fg3m', label: '3 Balls', v: (t) => t.fg3m }, { k: 'ftm', label: 'FT War', v: (t) => t.ftm },
  { k: 'fg', label: 'FG%', v: (t) => (t.fga ? Math.round((100 * t.fgm) / t.fga) : 0), pct: true },
  { k: 'dd', label: 'Daily Double' }, { k: 'energy', label: 'Energy' }, { k: 'chg', label: 'Charges', goal: 2 }, { k: 'dbl', label: 'Double Figures', goal: 3 },
];
function cleanDD(d) {
  if (!d || typeof d !== 'object') return null;
  const numOr = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const nums = Array.isArray(d.nums) ? [...new Set(d.nums.map(String).filter((n) => /^\d{1,2}$/.test(n)))].slice(0, 3) : [];
  const max = numOr(d.max), pts = numOr(d.pts);
  const typed = pts != null && pts >= 0 && pts <= 300;
  if ((!nums.length && !typed) || max == null || max < 1 || max > 200) return null;
  const out = { nums, max: Math.round(max) };
  if (typed) { out.pts = Math.round(pts); if (!nums.length) out.size = d.size === 3 ? 3 : 2; }
  if (d.held === true) out.held = true;
  return out;
}
const andList = (xs) => (xs.length < 3 ? xs.join(' and ') : xs.slice(0, -1).join(', ') + ' and ' + xs[xs.length - 1]);
/** -> { items: [{ k, label, sub, us, them, goal, limit, res }], won, n, open, held } or null when nothing was scored. */
export function tenPackFromBoard({ game, lineup, events, team, box }) {
  const u = box.usTot, th = box.themTot;
  if (!(u.fga + u.fta + th.fga + th.fta)) return null;
  const docs = (lineup || []).map(cleanPlay).filter(Boolean);
  const wts = ptsMapOf(team);
  const playPts = (k) => (Object.prototype.hasOwnProperty.call(wts, k) && wts[k] > 1 ? wts[k] : 1);
  const ptsOf = (t) => Object.keys(t || {}).reduce((n, k) => n + (Number(t[k]) || 0) * playPts(k), 0);
  const tots = Object.values(hustleTotals(game, (events || []).map(cleanHustle).filter(Boolean)));
  const ours = {
    chg: tots.reduce((n, t) => n + ((t && Number(t.chgTaken)) || 0), 0),
    dbl: box.rows.filter((r) => r.key !== 'team' && r.t.pts >= 10).length,
    energy: tots.reduce((n, t) => n + ptsOf(t), 0),
  };
  const energyGoal = Number(game.goal) > 0 ? Number(game.goal) : team && Number(team.goal) > 0 ? Number(team.goal) : 70;
  const dd = cleanDD(game.dd);
  let open = 0;
  const items = TEN_PACK.map((d) => {
    if (d.k === 'dd') {
      if (!dd) return { k: 'dd', label: d.label, res: null };          // not picked for this game: never counted
      let pts = 0;
      if (dd.pts != null) pts = dd.pts;                                 // typed in by a coach
      else for (const l of docs) {
        if (l.kind !== 'shot' || l.side !== 'them' || !l.made) continue;
        const n = l.onum && l.onum !== 'unk' ? l.onum : '';
        if (!n) { open++; continue; }
        if (dd.nums.includes(n)) pts += SHOT_PTS[l.shot] || 0;
      }
      const size = dd.nums.length || dd.size || 2;
      const name = size === 3 ? 'Tricky Triple' : dd.nums.length === 1 ? 'Stop #' + dd.nums[0] : 'Daily Double';
      // over the number is a loss for sure; under it is a win only when every one of their baskets has a
      // number, or the coach has said they were held under
      const held = !!(open && dd.held && pts < dd.max);
      return { k: 'dd', label: name, nums: dd.nums, size, max: dd.max, held, limit: 'Under ' + dd.max, us: '', them: String(pts), res: pts >= dd.max ? 'loss' : open && !held ? 'check' : 'win' };
    }
    const goal = d.k === 'energy' ? energyGoal : d.goal;
    if (goal) { const us = ours[d.k]; return { k: d.k, label: d.label, us: String(us), them: '', goal: goal + '+', res: us >= goal ? 'win' : 'loss' }; }
    const a = d.v(u), b = d.v(th), diff = d.fewer ? b - a : a - b;
    return { k: d.k, label: d.label, us: a + (d.pct ? '%' : ''), them: b + (d.pct ? '%' : ''), res: diff > 0 ? 'win' : diff < 0 ? 'loss' : 'tie' };
  });
  const scored = items.filter((i) => i.res && i.res !== 'check');
  const ddItem = items.find((i) => i.k === 'dd');
  return { items, won: scored.filter((i) => i.res === 'win').length, n: scored.length, open: dd ? open : 0, held: !!(ddItem && ddItem.held) };
}

// ---------------------------------------------------------------- email
const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const pct = (m, a) => (a ? `${Math.round((100 * m) / a)}%` : '');
const fmtPM = (n) => (n == null ? '' : n > 0 ? '+' + n : n < 0 ? '-' + -n : '0');
const periodName = (k) => (k <= 4 ? `Q${k}` : k === 5 ? 'OT' : `OT${k - 4}`);
const longDate = (iso) => { const d = new Date(`${iso}T12:00:00Z`); return Number.isNaN(d.getTime()) ? String(iso || '') : d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }); };

/**
 * { subject, html, text }. team = the board's team doc (name), game = the game doc, box = boxFromBoard(),
 * oppNames = { jersey: name } for their side when we know it (from our Hudl film), updated = a second
 * email after the game was reopened and finalized again.
 * pics = [{ cid, label }]: the board's own pictures, riding in the email as inline attachments (Adam,
 * 12/24/26: "better graphics like the pics do when I download them off the site and not just basic
 * text"; then, asked about tables under them, "pictures only"). With pictures the email is the pictures
 * and nothing else; with none it is the tables, as before. The plain text part carries every number
 * either way, their box player by player included.
 */
export function buildBoxEmail({ team, game, box, att = null, pack = null, pics = [], oppNames = {}, updated = false, site = 'https://www.aceshoops.com' }) {
  const usName = String((team && team.name) || 'Lower Merion Aces').slice(0, 60);
  const us = Number(game.us) || 0, them = Number(game.them) || 0;
  const opp = String(game.opponent || 'Opponent').slice(0, 60);
  const scrim = game.type === 'scrimmage', practice = game.type === 'practice';
  const res = us > them ? 'W' : us < them ? 'L' : 'T';
  const where = game.loc === 'away' ? 'at' : 'vs';
  const M = '#6e1423', G = '#c9a44a';
  const subject = `${updated ? 'Updated box score' : 'Box score'}: Aces ${us}, ${opp} ${them}${scrim ? ' (scrimmage)' : practice ? ' (practice)' : ` (${res})`}`;
  const th = (t, al = 'center') => `<th style="font:700 10px Arial,Helvetica,sans-serif;letter-spacing:.5px;text-transform:uppercase;color:#666;text-align:${al};padding:6px 4px;border-bottom:1px solid #999;white-space:nowrap">${t}</th>`;
  const td = (t, al = 'center', extra = '') => `<td style="font:13px Arial,Helvetica,sans-serif;color:#111;text-align:${al};padding:6px 4px;border-bottom:1px solid #e5e5e5;white-space:nowrap;${extra}">${t}</td>`;
  const h2 = (t) => `<tr><td style="padding:20px 18px 8px"><div style="font:700 12px Arial,Helvetica,sans-serif;letter-spacing:2px;text-transform:uppercase;color:${M};border-bottom:2px solid ${G};padding-bottom:5px">${esc(t)}</div></td></tr>`;
  const block = (inner) => `<tr><td style="padding:0 18px">${inner}</td></tr>`;
  const ma = (m, a) => `${m}-${a}`;
  const short = (nm) => { const w = String(nm || '').trim().split(/\s+/); return w.length > 1 ? `${w[0][0]}. ${w.slice(1).join(' ')}` : w[0] || ''; };
  // Two narrow tables per team instead of one wide one, so it reads on a phone without zooming:
  // points and shooting first, then rebounds and the rest.
  const showMin = box.anyMin;
  const A = (side) => [...(side === 'us' && showMin ? [['MIN', (r) => (r.min == null ? '' : boxMin(r.min))]] : []), ['PTS', (r) => `<b>${r.t.pts}</b>`], ['2PT', (r) => ma(r.t.fgm - r.t.fg3m, r.t.fga - r.t.fg3a)], ['3PT', (r) => ma(r.t.fg3m, r.t.fg3a)], ['FT', (r) => ma(r.t.ftm, r.t.fta)],
    ...(side === 'us' ? [['+/-', (r) => (r.pm == null ? '' : `<span style="color:${r.pm > 0 ? '#1a7f37' : r.pm < 0 ? '#b42318' : '#555'}">${fmtPM(r.pm)}</span>`)]] : [])];
  const B = [['OR', (r) => r.t.oreb], ['DR', (r) => r.t.dreb], ['REB', (r) => `<b>${r.t.reb}</b>`], ['AST', (r) => r.t.ast], ['STL', (r) => r.t.stl], ['BLK', (r) => r.t.blk], ['TO', (r) => r.t.to], ['PF', (r) => r.t.pf]];
  const nameOf = (r, side) => (side === 'us'
    ? (r.key === 'team' ? '<i>Team</i>' : `<b style="color:${M}">${esc(r.num)}</b> ${esc(short(r.name))}`)
    : (r.onum ? `<b style="color:#555">${esc(r.onum)}</b>${oppNames[r.onum] ? ' ' + esc(short(oppNames[r.onum])) : ''}` : '<i>No number</i>'));
  const sub = (label, n) => `<tr><td colspan="${n}" style="font:700 10px Arial,Helvetica,sans-serif;letter-spacing:1.5px;text-transform:uppercase;color:#999;padding:8px 4px 3px">${label}</td></tr>`;
  const tableOf = (title, cols, side, rows, tot, groups) => {
    const n = cols.length + 1;
    const body = (list) => list.map((r) => `<tr>${td(nameOf(r, side), 'left', 'white-space:normal;')}${cols.map(([, f]) => td(f(r))).join('')}</tr>`).join('');
    const totRow = `<tr>${td('<b>TOTAL</b>', 'left', 'border-top:2px solid #111;')}${cols.map(([h, f]) => td(h === 'MIN' || h === '+/-' ? '' : `<b>${String(f({ t: tot, min: null, pm: null })).replace(/<[^>]+>/g, '')}</b>`, 'center', 'border-top:2px solid #111;')).join('')}</tr>`;
    return `<div style="font:700 10px Arial,Helvetica,sans-serif;letter-spacing:1.5px;text-transform:uppercase;color:#555;margin:10px 0 2px">${title}</div><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr>${th('Player', 'left')}${cols.map(([h]) => th(h)).join('')}</tr>${groups ? groups.map(([lbl, list]) => (list.length ? sub(lbl, n) + body(list) : '')).join('') : body(rows)}${totRow}</table>`;
  };
  const pctLine = (t) => `<div style="font:12px Arial,Helvetica,sans-serif;color:#555;margin-top:6px">FG ${ma(t.fgm, t.fga)} ${pct(t.fgm, t.fga)} &nbsp;·&nbsp; 3PT ${ma(t.fg3m, t.fg3a)} ${pct(t.fg3m, t.fg3a)} &nbsp;·&nbsp; FT ${ma(t.ftm, t.fta)} ${pct(t.ftm, t.fta)}</div>`;
  const starters = box.rows.filter((r) => r.starter), bench = box.rows.filter((r) => !r.starter && r.key !== 'team'), teamRow = box.rows.filter((r) => r.key === 'team');
  const ourGroups = box.starters >= 5 ? [['Starters', starters], ['Bench', bench.concat(teamRow)]] : null;
  const ourRows = box.rows;
  const ourTable = tableOf('Points and shooting', A('us'), 'us', ourRows, box.usTot, ourGroups) + pctLine(box.usTot) + tableOf('Rebounds and the rest', B, 'us', ourRows, box.usTot, ourGroups);
  const oppTable = box.oppRows.length ? tableOf('Points and shooting', A('them'), 'them', box.oppRows, box.themTot, null) + pctLine(box.themTot) + tableOf('Rebounds and the rest', B, 'them', box.oppRows, box.themTot, null) : '';
  // The Attitude Board, player by player (Adam, 12/11: "also send the attitude board player by player
  // below that"): the ranking first, then each player's plays, so it fits a phone.
  const fmtMin = (m) => (m == null ? '-' : (Math.round(m * 100) / 100).toFixed(2));
  const fmtApm = (a) => (a == null ? '-' : a.toFixed(3));
  let attHtml = '', attText = [];
  const played = att ? att.rows.filter((r) => r.sum > 0 || r.min) : [];
  if (att && played.length) {
    const tt = {}; let tSum = 0, tSumM = 0, tMin = 0;
    for (const r of att.rows) { for (const sd of att.defs) tt[sd.key] = (tt[sd.key] || 0) + (Number(r.t[sd.key]) || 0); tSum += r.sum; tMin += r.min || 0; if (r.min > 0) tSumM += r.sum; }
    const nm = (r) => `${r.num ? `<b style="color:${M}">${esc(r.num)}</b> ` : ''}${esc(short(r.name))}`;
    const tdT = (t, al = 'center', extra = '') => td(t, al, 'padding:6px 3px;' + extra);
    const thT = (t, al = 'center') => th(t, al).replace('padding:6px 4px', 'padding:6px 3px');
    const rank = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr>${thT('')}${thT('Player', 'left')}${thT('Tot')}${att.anyMin ? thT('Min') + thT('Att/Min') : ''}</tr>${played.map((r, i) => {
      const win = i === 0 && r.sum > 0;
      return `<tr>${tdT(r.sum > 0 || r.min ? `<span style="display:inline-block;min-width:18px;padding:1px 4px;border-radius:4px;font-weight:700;${i < 3 && r.sum > 0 ? `background:${['#c9a44a', '#b8b8b8', '#c08a5a'][i]};color:#fff` : 'color:#666'}">${i + 1}</span>` : '')}${tdT(nm(r) + (win ? ` <span style="font:700 9px Arial,Helvetica,sans-serif;letter-spacing:1px;color:${G};border:1px solid ${G};border-radius:3px;padding:1px 4px;margin-left:4px">WINNER</span>` : ''), 'left', 'white-space:normal;')}${tdT(`<b>${r.sum || 0}</b>`)}${att.anyMin ? tdT(fmtMin(r.min)) + tdT(`<b>${fmtApm(r.apm)}</b>`) : ''}</tr>`;
    }).join('')}<tr>${tdT('', 'center', 'border-top:2px solid #111;')}${tdT('<b>TEAM</b>', 'left', 'border-top:2px solid #111;')}${tdT(`<b>${tSum}</b>`, 'center', 'border-top:2px solid #111;')}${att.anyMin ? tdT(`<b>${fmtMin(tMin)}</b>`, 'center', 'border-top:2px solid #111;') + tdT(`<b>${tMin > 0 ? fmtApm(tSumM / tMin) : '-'}</b>`, 'center', 'border-top:2px solid #111;') : ''}</tr></table>`;
    const plays = `<div style="font:700 10px Arial,Helvetica,sans-serif;letter-spacing:1.5px;text-transform:uppercase;color:#555;margin:14px 0 2px">Plays</div><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr>${thT('Player', 'left')}${att.defs.map((sd) => thT(esc(sd.abbr))).join('')}</tr>${played.map((r) => `<tr>${tdT(nm(r), 'left', 'white-space:normal;')}${att.defs.map((sd) => tdT(Number(r.t[sd.key]) || '')).join('')}</tr>`).join('')}<tr>${tdT('<b>TEAM</b>', 'left', 'border-top:2px solid #111;')}${att.defs.map((sd) => tdT(`<b>${tt[sd.key] || ''}</b>`, 'center', 'border-top:2px solid #111;')).join('')}</tr></table>`;
    const key = `<div style="font:12px/1.5 Arial,Helvetica,sans-serif;color:#555;margin-top:6px">${att.defs.map((sd) => `${esc(sd.abbr)} ${esc(sd.label.toLowerCase())}`).join(', ')}.${att.note ? ' ' + esc(att.note) : ''}</div>`;
    attHtml = h2('Attitude Board') + block(rank + plays + key);
    attText = ['ATTITUDE BOARD', ...played.map((r, i) => `${i + 1}. ${r.num ? '#' + r.num + ' ' : ''}${r.name}: ${r.sum}${att.anyMin ? `, ${fmtMin(r.min)} min, ${fmtApm(r.apm)} a minute` : ''}${att.defs.filter((sd) => Number(r.t[sd.key])).map((sd) => ` · ${sd.abbr} ${r.t[sd.key]}`).join('')}`), `TEAM: ${tSum}`, ''];
  }
  // The 10 Pack (Adam, 12/23/26: the postgame email to the coaches carries "box score, 10 Pack and energy
  // leaders"): the same card the board shows after the game, one war a row.
  let packHtml = '', packText = [];
  const packRows = pack ? pack.items.filter((i) => i.res) : [];
  if (pack && packRows.length) {
    const WORD = { win: 'Win', loss: 'Loss', tie: 'Tie', check: 'Check' };
    const pill = (r) => `<span style="display:inline-block;min-width:38px;padding:2px 6px;border-radius:10px;font:700 11px Arial,Helvetica,sans-serif;text-align:center;${r === 'win' ? 'background:#1a7f37;color:#fff' : r === 'loss' ? 'background:#fff;color:#b42318;border:1px solid #b42318' : 'background:#fff;color:#666;border:1px dashed #888'}">${WORD[r]}</span>`;
    const tag = (n) => `#${n}${oppNames[n] ? ' ' + short(oppNames[n]) : ''}`;
    const ddSub = (i) => (i.nums.length ? andList(i.nums.map(tag)) : 'Their top ' + i.size) + ', under ' + i.max + (i.held ? ". Coach's call" : '');
    const rowOf = (i) => `<tr>${td(pill(i.res), 'left')}${td(`<b>${esc(i.label)}</b>${i.k === 'dd' ? `<div style="font:12px Arial,Helvetica,sans-serif;color:#666">${esc(ddSub(i))}</div>` : ''}`, 'left', 'white-space:normal;')}` +
      `${td(i.limit ? `<span style="color:#666">${esc(i.limit)}</span>` : `<b>${esc(i.us)}</b>`)}${td(i.goal ? `<span style="color:#666">Goal ${esc(i.goal)}</span>` : esc(i.them))}</tr>`;
    const notes = ['Energy, Charges and Double Figures are ours only. Energy is the hustle plays total.'];
    if (pack.open && pack.held) notes.push(`Coach's call: the stop counts as a win. ${pack.open} of their ${pack.open === 1 ? 'baskets has' : 'baskets have'} no number.`);
    else if (pack.open && packRows.some((i) => i.k === 'dd' && i.res === 'check')) notes.push(`${pack.open} of their ${pack.open === 1 ? 'baskets has' : 'baskets have'} no number, so the stop can't count as a win yet.`);
    packHtml = h2(`10 Pack: ${pack.won} of ${pack.n}`) + block(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr>${th('', 'left')}${th('', 'left')}${th('Aces')}${th(esc(opp))}</tr>${packRows.map(rowOf).join('')}</table>` +
      `<div style="font:12px/1.5 Arial,Helvetica,sans-serif;color:#555;margin-top:6px">${esc(notes.join(' '))}</div>`);
    packText = [`10 PACK: ${pack.won} of ${pack.n}`, ...packRows.map((i) => `${WORD[i.res]}: ${i.label}${i.k === 'dd' ? ` (${ddSub(i)})` : ''}, ${i.limit ? 'they had ' + i.them : i.goal ? `${i.us}, goal ${i.goal}` : `${i.us} to ${i.them}`}`), ''];
  }
  const picList = (Array.isArray(pics) ? pics : []).filter((p) => p && /^[A-Za-z0-9_-]{1,40}$/.test(String(p.cid || ''))).map((p) => ({ cid: String(p.cid), label: String(p.label || 'Picture').slice(0, 60) }));
  const qs = Object.keys(box.quarters).map(Number).sort((a, b) => a - b);
  const qTot = (side) => qs.reduce((a, k) => a + box.quarters[k][side], 0);
  const qTable = qs.length ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr>${th('', 'left')}${qs.map((k) => th(periodName(k))).join('')}${th('Final')}</tr>${[['us', 'Aces'], ['them', opp]].map(([s, n]) => `<tr>${td(`<b>${esc(n)}</b>`, 'left')}${qs.map((k) => { const v = box.quarters[k][s], o = box.quarters[k][s === 'us' ? 'them' : 'us']; return td(v > o ? `<b>${v}</b>` : String(v)); }).join('')}${td(`<b>${qTot(s)}</b>`)}</tr>`).join('')}</table>` : '';
  const kicker = [scrim ? 'Scrimmage' : practice ? 'Practice' : 'Final', longDate(game.date), `${where} ${opp}`].join(' · ');
  const leaders = box.rows.filter((r) => r.key !== 'team').slice().sort((a, b) => b.t.pts - a.t.pts).slice(0, 3).filter((r) => r.t.pts > 0).map((r) => `${esc(r.name)} ${r.t.pts}`).join(', ');
  const anyOppNames = box.oppRows.some((o) => o.onum && oppNames[o.onum]);
  // Pictures only (Adam, 12/24/26, asked whether to keep the tables under them: "pictures only"): the
  // board's four pictures and nothing else. No header block either: the first picture is the score.
  // What the inbox shows under the subject comes from a line the email itself doesn't show.
  const peek = esc(`Aces ${us}, ${opp} ${them}. ${kicker}.`) + (leaders ? ` Leading scorers: ${leaders}.` : '');   // (leaders is already escaped)
  const hidden = `<div style="display:none;max-height:0;max-width:0;overflow:hidden;opacity:0;color:transparent;font-size:1px;line-height:1px">${peek}</div>`;
  const shellOpen = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head><body style="margin:0;background:#ececec"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#ececec"><tr><td align="center" style="padding:16px 6px">`;
  const html = picList.length
    ? shellOpen.replace('<body style="margin:0;background:#ececec">', (m) => m + hidden) + `
<table role="presentation" width="700" cellpadding="0" cellspacing="0" style="width:100%;max-width:700px;background:#ffffff;overflow:hidden">
${updated ? `<tr><td style="background:${M};padding:10px 18px;font:700 13px Arial,Helvetica,sans-serif;color:#ffe08a">Updated: the game was reopened and ended again. These are the corrected pictures.</td></tr>` : ''}
${picList.map((p, i) => `<tr><td style="padding:${i || updated ? 10 : 0}px 0 0;font-size:0;line-height:0"><img src="cid:${esc(p.cid)}" width="700" alt="${esc(p.label)}" style="display:block;width:100%;max-width:700px;height:auto;border:0;outline:none"></td></tr>`).join('\n')}
<tr><td style="padding:12px 18px 16px;font:12px/1.5 Arial,Helvetica,sans-serif;color:#777">From the Attitude Board. Press and hold a picture to save or share it.</td></tr>
</table></td></tr></table></body></html>`
    : shellOpen + `
<table role="presentation" width="700" cellpadding="0" cellspacing="0" style="width:100%;max-width:700px;background:#ffffff;border-radius:10px;overflow:hidden">
<tr><td style="background:${M};padding:20px 18px;border-bottom:5px solid ${G}">
<div style="font:700 12px Arial,Helvetica,sans-serif;letter-spacing:3px;text-transform:uppercase;color:${G}">${updated ? 'Updated box score' : 'Box score'}</div>
<div style="font:700 30px Arial,Helvetica,sans-serif;color:#ffffff;margin-top:6px">Aces ${us}, ${esc(opp)} ${them}${scrim || practice ? '' : ` <span style="color:${res === 'W' ? '#7ee2a1' : res === 'L' ? '#ff9f94' : '#fff'}">${res}</span>`}</div>
<div style="font:14px Arial,Helvetica,sans-serif;color:#ffffff;margin-top:6px">${esc(kicker)}</div>
${leaders ? `<div style="font:13px Arial,Helvetica,sans-serif;color:#d9d9d9;margin-top:4px">Leading scorers: ${leaders}</div>` : ''}
${updated ? '<div style="font:13px Arial,Helvetica,sans-serif;color:#ffe08a;margin-top:6px">The game was reopened and finalized again. These are the corrected numbers.</div>' : ''}</td></tr>
${qTable ? h2('By quarter') + block(qTable) : ''}
${packHtml}
${h2(usName)}${block(ourTable)}
${oppTable ? h2(opp) + block(oppTable) : ''}
${attHtml}
<tr><td style="padding:18px 18px 20px"><div style="font:12px/1.5 Arial,Helvetica,sans-serif;color:#666;border-top:1px solid #ddd;padding-top:12px">From the Attitude Board, sent when the game was finalized. Shooting is made-tried. 2PT is two point shots only, free throws are their own column.${anyOppNames ? ` ${esc(opp)} names come from our Hudl film and can be off when a player changes numbers.` : ''}${scrim ? ' Scrimmages do not count in the season numbers.' : ''} Plays from a phone that lost signal can still land after Finalize, so the board can change by a few plays.</div></td></tr>
</table></td></tr></table></body></html>`;

  const line = (t) => `${t.pts} pts, 2PT ${ma(t.fgm - t.fg3m, t.fga - t.fg3a)}, 3PT ${ma(t.fg3m, t.fg3a)}, FT ${ma(t.ftm, t.fta)}, ${t.reb} reb, ${t.ast} ast, ${t.stl} stl, ${t.blk} blk, ${t.to} to, ${t.pf} pf`;
  const text = [
    `${updated ? 'UPDATED BOX SCORE' : 'BOX SCORE'}: Aces ${us}, ${opp} ${them}`, kicker, '',
    ...(qs.length ? ['BY QUARTER', `Aces: ${qs.map((k) => `${periodName(k)} ${box.quarters[k].us}`).join(', ')}`, `${opp}: ${qs.map((k) => `${periodName(k)} ${box.quarters[k].them}`).join(', ')}`, ''] : []),
    ...packText,
    usName.toUpperCase(),
    ...box.rows.map((r) => `${r.key === 'team' ? 'Team' : `#${r.num} ${r.name}`}${showMin && r.min != null ? ` (${boxMin(r.min)} min)` : ''}: ${line(r.t)}${r.pm != null ? `, ${fmtPM(r.pm)}` : ''}`),
    `TOTAL: ${line(box.usTot)}`, '',
    ...(box.oppRows.length ? [opp.toUpperCase(), ...box.oppRows.map((o) => `${o.onum ? '#' + o.onum + (oppNames[o.onum] ? ' ' + oppNames[o.onum] : '') : 'No number'}: ${line(o.t)}`), `TOTAL: ${line(box.themTot)}`, ''] : []),
    ...attText,
    'From the Attitude Board, sent when the game was finalized.',
  ].join('\n');
  return { subject, html, text };
}

/** The board's id for an opponent's roster doc (attitude-board js/box.js oppKey): teams/<team>/opponents/<this>. */
export const oppKey = (name) => String(name || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'opponent';
/** { jersey: name } from the board's own roster doc for an opponent (what the managers see when they tap a number). */
export function boardOppNames(doc) {
  const out = {}, p = doc && doc.players && typeof doc.players === 'object' && !Array.isArray(doc.players) ? doc.players : {};
  for (const n of Object.keys(p)) if (/^\d{1,2}$/.test(n) && typeof p[n] === 'string' && p[n].trim()) out[n] = p[n].trim().slice(0, 40);
  return out;
}
/** Their jersey number -> name from our Hudl box score doc (scouting_meta/<site>_boxscores), when we have film on them. */
export function oppNamesFrom(boxes, opponent) {
  const key = String(opponent || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  const t = boxes && Array.isArray(boxes.teams) ? boxes.teams.find((x) => x && (x.slug === key || String(x.team || '').toLowerCase() === String(opponent || '').toLowerCase())) : null;
  const out = {}, games = {};
  if (!t || !Array.isArray(t.players)) return out;
  for (const r of t.players) {
    const num = String(r[0] || ''), gp = Number(r[16]) || 0;
    if (!/^[0-9]{1,2}$/.test(num) || !r[1]) continue;
    if (!(num in out) || gp > games[num]) { out[num] = String(r[1]).slice(0, 40); games[num] = gp; }
  }
  return out;
}
