// The Alumni Tracker's box score update, run by the website's own server (api/tracker-sync.js).
// It replaced the morning job on Adam's Mac (12/18/26) that kept stopping to ask him to approve
// every command.
//
// Each run: find tracked games that are over but have no result, box score link or box line yet;
// read each of those colleges' schedule page (one page per college, then the box scores it links,
// then the season stats page); fill in result, link and box line; refresh the season totals; save.
//
// Rules it keeps (same as the old job's):
//   * It only FILLS IN. A finished game is never changed, no player or game is ever removed, and
//     every save goes through unsafeChange() first. A save is conditional on the copy it read
//     (updateTime), so it can never write over a hand edit made while it ran.
//   * Only facts from the colleges' own athletics pages. If a page can't be read it tries again
//     later (30 min, then 1, 2, 4, 6 hours; once a day after two weeks). It never guesses a stat.
//   * Polite: runs once a night, one page at a time per college, a pause between pages, at most
//     4 colleges at once. A game whose box score isn't up yet is looked at again the next night.
//   * Things a person should look at (a game missing from a schedule, a new game on a schedule,
//     a player missing from a box score) go into the status doc's "needs" list, not into the data.
// Colleges on Presto pages (Carnegie Mellon, Penn State Brandywine, Harcum College on Region 19)
// sit behind a bot check, so they are skipped and listed under "not_supported".
import { fsGetMeta, fsPatchVerified, fsCreate } from './_firestore.js';
import { SITE_TAG } from './_site.js';
import { easternParts } from './_college.js';
import {
  TRACKER_PATH, SYNC_PATH, bundledTracker, parseSchedule, parseBox, ourTeam, findPlayer, boxScores,
  resultString, seasonLine, seasonStartYear, oppSimilarity, oppAcronym, unsafeChange, gameDone, STAT_KEYS, PLACEHOLDER, lineLooksRight,
  totalsLookRight,
} from './_tracker.js';

export const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR;
export const LEASE_MS = 330 * 1000;   // longer than the function's 300 s limit
const POOL = 4;
const PAUSE_MS = 1000;
const MAX_BOXES_PER_COLLEGE = 6;
// One run a night has to cover every college: 4 minutes of work inside the 300 s function limit.
const BUDGET_MS = 240 * 1000;
const STATS_TRIES = 8;   // a season page that lags gets this many more looks (30 min apart) before we take it as is

export async function fetchPage(url) {
  const r = await fetch(url, {
    headers: { 'user-agent': UA, accept: 'text/html,application/xhtml+xml,*/*;q=0.8', 'accept-language': 'en-US,en;q=0.9' },
    redirect: 'follow', signal: AbortSignal.timeout(15000),
  });
  const text = await r.text();
  return { status: r.status, text };
}
const unreadable = (pg) => !pg || pg.status !== 200 || typeof pg.text !== 'string' || pg.text.length < 3000;

/** Sidearm men's basketball pages only (Presto /sports/mbkb/ pages are behind a bot check). */
export const supported = (p) => /\/sports\/mens-basketball\/schedule\b/.test(String(p && p.schedule_url || ''));

// ── timing ──────────────────────────────────────────────────────────────
/** Tip off as a UTC time, treating the listed time as Eastern (close enough: we wait 3 hours). */
export function tipoffMs(date, time) {
  const t = String(time || '').trim();
  let h, m = 0;
  if (/^noon\b/i.test(t)) h = 12;
  else {
    const x = /^(\d{1,2})(?::(\d{2}))?\s*([AP])\.?\s*M/i.exec(t);
    if (!x) return null;
    h = (+x[1] % 12) + (x[3].toUpperCase() === 'P' ? 12 : 0); m = +(x[2] || 0);
  }
  const base = Date.parse(date + 'T00:00:00Z');
  if (!Number.isFinite(base)) return null;
  const month = +date.slice(5, 7);
  const offset = month >= 4 && month <= 10 ? 4 : 5;   // EDT / EST, near enough for a 3 hour wait
  return base + (h + offset) * HOUR + m * MIN;
}
/** When a game can first be looked for: 3 hours after tip off, or 1 AM Eastern the next day. */
export function readyAt(g) {
  const tip = tipoffMs(g.date, g.time);
  if (tip != null) return tip + 3 * HOUR;
  const base = Date.parse(g.date + 'T00:00:00Z');
  return Number.isFinite(base) ? base + DAY + 6 * HOUR : Infinity;
}
export function retryGapMs(n, ageDays) {
  if (ageDays > 14) return DAY;
  return [0, 30 * MIN, HOUR, 2 * HOUR, 4 * HOUR][n] ?? 6 * HOUR;
}
const gameKey = (pid, g) => `${pid}|${g.date}|${g.opp}`;
const parseJson = (s, dflt) => { try { const v = JSON.parse(String(s || '')); return v && typeof v === 'object' ? v : dflt; } catch { return dflt; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Which colleges have something to do now, and when the next thing comes due. */
export function planRun(data, tries, statsDue, nowMs) {
  const groups = new Map();
  let next = Infinity;
  const notSupported = new Set();
  const group = (p) => {
    const k = p.schedule_url;
    if (!groups.has(k)) groups.set(k, { url: k, stats_url: p.stats_url, games: [], stats: new Set(), first: Infinity });
    return groups.get(k);
  };
  for (const [pid, p] of Object.entries(data)) {
    if (!p || !Array.isArray(p.games)) continue;
    if (!supported(p)) { if (p.games.some((g) => !gameDone(g) && readyAt(g) <= nowMs)) notSupported.add(p.college); continue; }
    p.games.forEach((g, idx) => {
      if (!g || gameDone(g)) return;
      const ready = readyAt(g);
      if (ready > nowMs) { next = Math.min(next, ready); return; }
      const k = gameKey(pid, g);
      const tr = tries[k];
      const age = (nowMs - Date.parse(g.date + 'T12:00:00Z')) / DAY;
      const at = tr ? Date.parse(tr.last) + retryGapMs(tr.n, age) : ready;
      if (at > nowMs) { next = Math.min(next, at); return; }
      const gr = group(p);
      gr.games.push({ pid, idx, key: k });
      gr.first = Math.min(gr.first, ready);
    });
    if (statsDue[pid]) { const gr = group(p); gr.stats.add(pid); gr.first = Math.min(gr.first, nowMs); }
  }
  const list = [...groups.values()].sort((a, b) => a.first - b.first);
  return { groups: list, next, notSupported: [...notSupported] };
}

// The schedule row for one of our games. The only row on that day counts when its opponent looks
// like ours (name, initials like "TCNJ", a tournament placeholder); see syncCollege for the rest.
const alikeOpp = (r, opp) => oppSimilarity(r.opp, opp) >= 0.5 || oppAcronym(opp, r.opp) || oppAcronym(r.opp, opp) || PLACEHOLDER.test(String(opp || '')) || PLACEHOLDER.test(r.opp);
const pickRow = (rows, opp) => {
  if (rows.length === 1) return alikeOpp(rows[0], opp) ? rows[0] : null;
  const scored = rows.map((r) => ({ r, s: oppSimilarity(r.opp, opp) })).sort((a, b) => b.s - a.s);
  return scored.length && scored[0].s >= 0.5 && (scored.length < 2 || scored[0].s > scored[1].s) ? scored[0].r : null;
};
const statsBits = (b) => b.dnp ? 'did not play' : `${b.pts} pts, ${b.reb} reb, ${b.ast} ast`;

/**
 * One college: read its schedule, fill what it can. Mutates `data`; returns what happened.
 * `ctx` = { fetchPage, deadline, today, nowMs, tries, statsDue, log, changes, needs, notes, hosts }
 */
export async function syncCollege(data, gr, ctx) {
  const host = (() => { try { return new URL(gr.url).host; } catch { return gr.url; } })();
  const pids = [...new Set([...gr.games.map((x) => x.pid), ...gr.stats])];
  const college = data[pids[0]].college;
  const bump = (item) => { const t = ctx.tries[item.key] || { n: 0 }; ctx.tries[item.key] = { last: new Date(ctx.nowMs).toISOString(), n: t.n + 1 }; };
  let changed = false;
  let fetches = 0;
  const get = async (url) => {
    if (Date.now() > ctx.deadline) return null;
    if (fetches++) await sleep(ctx.pauseMs ?? PAUSE_MS);
    try { return await ctx.fetchPage(url); } catch (e) { return { status: 0, text: '', error: String(e && e.message || e) }; }
  };
  // A stats page owed with no game to look for: no need for the schedule.
  const statsOnly = !gr.games.length;
  const countStats = () => { for (const pid of gr.stats) { const n = (ctx.statsDue[pid] || 0) + 1; if (n > STATS_TRIES) delete ctx.statsDue[pid]; else ctx.statsDue[pid] = n; } };
  const sp = statsOnly ? null : await get(gr.url);
  if (!statsOnly) ctx.hosts[host] = { at: new Date(ctx.nowMs).toISOString(), status: sp ? sp.status : 'skipped' };
  if (!statsOnly && unreadable(sp)) {
    gr.games.forEach(bump);
    countStats();
    ctx.log.push(`${college}: schedule not readable (${sp ? sp.status : 'out of time'})`);
    return { changed };
  }
  const startYear = seasonStartYear(data[pids[0]].games);
  const sched = statsOnly ? { kind: 'none', rows: [] } : parseSchedule(sp.text, gr.url, startYear);
  if (!sched) {
    gr.games.forEach(bump);
    countStats();
    ctx.log.push(`${college}: schedule page not understood`);
    ctx.needs[college] = [`The ${college} schedule page changed and could not be read.`];
    return { changed };
  }
  if (!statsOnly) ctx.hosts[host].kind = sched.kind;
  // Box score links must stay on the college's own site (a page can't send the server elsewhere).
  const sameSite = (u) => { try { return new URL(u).host === host && /^https?:$/.test(new URL(u).protocol); } catch { return false; } };
  const rows = sched.rows.filter((r) => !r.other).map((r) => (r.box && !sameSite(r.box) ? { ...r, box: '' } : r));
  const needs = [];
  const boxes = new Map();
  const newLines = new Set();
  let boxFetches = 0;
  // A game moved to a new date shows up as our date missing + the same opponent on a date we don't have.
  // Rows each player's games have claimed this run (two of our players can share a college).
  const usedBy = new Map();
  const usedFor = (pid) => { if (!usedBy.has(pid)) usedBy.set(pid, new Set()); return usedBy.get(pid); };
  const remove = new Set();
  for (const item of gr.games) {
    const p = data[item.pid];
    const used = usedFor(item.pid);
    let g = p.games[item.idx];
    // A row is taken if this run already used it or another of his games that day has its name.
    const others = p.games.filter((x, j) => j !== item.idx && x.date === g.date);
    const sameDayAll = rows.filter((r) => r.date === g.date);
    const sameDay = sameDayAll.filter((r) => !used.has(r) && !others.some((x) => oppSimilarity(x.opp, r.opp) >= 1));
    let row = pickRow(sameDay, g.opp);
    if (!row && sameDayAll.length && !sameDay.length && others.length && !g.result && PLACEHOLDER.test(String(g.opp || ''))) {
      // Two placeholders that day ("Consolation Game", "Championship Game") and one game played.
      remove.add(g);
      delete ctx.tries[item.key];
      ctx.log.push(`${p.name}: ${g.date} ${g.opp} not played (he played one game that day)`);
      changed = true;
      continue;
    }
    if (!row) {
      // Moved: his opponent shows up on a date he has no game, and nothing like it on his date.
      const ours = new Set(p.games.map((x) => x.date));
      const moved = rows.filter((r) => !ours.has(r.date) && !used.has(r) && !r.exhibition && oppSimilarity(r.opp, g.opp) >= 1);
      if (moved.length === 1) {
        const m = moved[0];
        used.add(m);
        ctx.log.push(`${p.name}: game vs ${g.opp} moved from ${g.date} to ${m.date}`);
        const ng = { ...g, date: m.date };
        if (m.time && !m.wl) ng.time = m.time;
        p.games[item.idx] = ng; g = ng;
        delete ctx.tries[item.key];
        item.key = gameKey(item.pid, g);
        changed = true;
        if (readyAt(g) > ctx.nowMs) continue;
        row = m;
      } else if (!moved.length && sameDay.length === 1 && sameDay[0].site && sameDay[0].site === g.site && sameDay[0].opp) {
        // One game that day on the same side under another name ("WashU" / "Washington University
        // in St. Louis", or a replacement opponent): it's his game that day, under the college's name.
        row = sameDay[0];
        const ng = { ...g, opp: row.opp.replace(/^(#\d+|No\.\s*\d+)\s+/i, '').trim() };
        if (!g.result && !g.box && !g.url && ng.opp !== g.opp) {
          ctx.log.push(`${p.name}: ${g.date} opponent ${g.opp} is ${ng.opp} on the ${college} schedule`);
          p.games[item.idx] = ng; g = ng;
          delete ctx.tries[item.key];
          item.key = gameKey(item.pid, g);
          changed = true;
        }
      }
    }
    if (!row) {
      bump(item);
      needs.push(sameDayAll.length > 1
        ? `${p.name}: ${sameDayAll.length} games on ${g.date} on the ${college} schedule, not sure which is vs ${g.opp}.`
        : sameDayAll.length
          ? `${p.name}: the ${college} schedule has ${sameDayAll[0].opp} on ${g.date}, not ${g.opp}.`
          : `${p.name}: no game on ${g.date} vs ${g.opp} on the ${college} schedule (moved or canceled?).`);
      continue;
    }
    used.add(row);
    // A tournament placeholder ("TBA", "Championship") gets the real opponent's name.
    if (row.opp && PLACEHOLDER.test(g.opp) && oppSimilarity(row.opp, g.opp) === 0) {
      const ng = { ...g, opp: row.opp.replace(/^(#\d+|No\.\s*\d+)\s+/i, '').trim() };
      p.games[item.idx] = ng;
      ctx.log.push(`${p.name}: ${g.date} opponent ${g.opp} is now ${ng.opp}`);
      delete ctx.tries[item.key];
      item.key = gameKey(item.pid, ng);
      g = ng; changed = true;
    }
    if (!row.wl) {
      bump(item);
      if (row.note) needs.push(`${p.name}: ${g.date} vs ${g.opp} says "${row.note}" on the ${college} schedule.`);
      continue;
    }
    let box = null;
    if (row.box) {
      if (!boxes.has(row.box) && boxFetches < MAX_BOXES_PER_COLLEGE) {
        boxFetches++;
        const bp = await get(row.box);
        boxes.set(row.box, unreadable(bp) ? null : parseBox(bp.text));
        if (unreadable(bp)) ctx.log.push(`${college}: box score not readable yet (${bp ? bp.status : 'out of time'})`);
      }
      box = boxes.get(row.box) || null;
    }
    const ot = box && box.periods > 2 ? box.periods - 2 : row.ot;
    let result = '';
    if (row.a != null && row.b != null) result = resultString(row.wl, row.a, row.b, ot);
    else { const s = boxScores(box); if (s) result = resultString(row.wl, s[0], s[1], ot); }
    if (!result) { bump(item); continue; }
    const us = +result.split(' ')[1].split('-')[0];
    let line = null;
    if (box) {
      const team = ourTeam(box, us, p);
      const f = team ? findPlayer(team.rows, p) : { row: null, why: 'team_not_found' };
      if (f.row) line = f.row.played ? f.row.line : { dnp: true };
      else if (team && f.why === 'not_listed' && team.rows.length >= 5) line = { dnp: true };
      else needs.push(`${p.name}: could not find him in the ${g.date} box score vs ${g.opp} (${f.why}).`);
      if (line && !lineLooksRight(line)) {
        needs.push(`${p.name}: his ${g.date} box line vs ${g.opp} doesn't add up, left it out: ${JSON.stringify(line)}`);
        line = null;
      }
    }
    // Only fill in what's missing: a result, box line or link already there stays as it is.
    const ng = {};
    for (const [k, v] of Object.entries(g)) if (k !== 'time' && k !== 'result' && k !== 'box' && k !== 'url') ng[k] = v;
    if (!ng.site && row.site) ng.site = row.site;
    // A result saved before the box score was readable can still gain its "OT" (same W/L and score).
    const core = (x) => String(x || '').split(' ').slice(0, 2).join(' ');
    ng.result = g.result && core(g.result) !== core(result) ? g.result : (box || !g.result ? result : g.result);
    if (g.box || line) ng.box = g.box || line;
    if (g.url || row.box) ng.url = g.url || row.box;
    if (!gameDone(ng) && g.time) ng.time = g.time;   // keep the tip time until it's finished (retry timing)
    if (JSON.stringify(ng) !== JSON.stringify(g)) {
      p.games[item.idx] = ng;
      changed = true;
      if (ng.box && !g.box) {
        ctx.changes.push({ at: new Date(ctx.nowMs).toISOString(), date: ng.date, text: `${p.name} (${p.college}) ${ng.result} ${ng.site === 'A' ? 'at' : 'vs'} ${ng.opp}: ${statsBits(ng.box)}` });
        if (!ng.box.dnp) newLines.add(item.pid);
      }
    }
    if (gameDone(ng)) delete ctx.tries[item.key]; else bump(item);
  }
  if (remove.size) for (const pid of pids) data[pid].games = data[pid].games.filter((g) => !remove.has(g));
  // Games on the schedule that we don't have. A finished conference tournament game (late
  // February on) is added, so the next run fills it in; anything else is only reported, because
  // exhibitions and JV games look just like real ones on these pages.
  const postseason = `${startYear + 1}-02-15`;
  const soon = new Date(ctx.nowMs + 14 * DAY).toISOString().slice(0, 10);
  const recent = new Date(ctx.nowMs - 3 * DAY).toISOString().slice(0, 10);
  for (const pid of pids) {
    const p = data[pid];
    const used = usedFor(pid);
    const first = (p.games[0] || {}).date || '';
    const ours = new Set(p.games.map((g) => g.date));
    for (const r of rows) {
      if (used.has(r) || r.exhibition || ours.has(r.date) || !first || r.date < first) continue;
      if (r.wl && r.box && r.date >= postseason && r.opp && !PLACEHOLDER.test(r.opp)) {
        p.games.push({ date: r.date, opp: r.opp.replace(/^(#\d+|No\.\s*\d+)\s+/i, '').trim(), site: r.site || 'N', time: r.time || '' });
        ours.add(r.date);
        ctx.log.push(`${p.name}: added ${r.date} ${r.opp} from the ${college} schedule`);
        changed = true;
        continue;
      }
      if (r.date < recent || r.date > soon || (!r.wl && PLACEHOLDER.test(r.opp))) continue;
      const line = `${college} schedule has a game we don't: ${r.date} ${r.site === 'A' ? 'at' : 'vs'} ${r.opp}.`;
      if (!needs.includes(line)) needs.push(line);
    }
  }
  // Season totals, from the college's own season stats page. If the page hasn't caught up with
  // his box lines yet (fewer games), look again in 30 minutes, up to STATS_TRIES times.
  const want = [...new Set([...newLines, ...gr.stats])];
  if (want.length) {
    const st = await get(gr.stats_url);
    for (const pid of want) {
      const p = data[pid];
      const s = unreadable(st) ? null : seasonLine(st.text, p);
      const lines = p.games.filter((g) => g.box && !g.box.dnp);
      const tries = (ctx.statsDue[pid] || 0) + 1;
      if (!s || s.gp < lines.length) {
        if (lines.length && tries <= STATS_TRIES) { ctx.statsDue[pid] = tries; ctx.log.push(`${p.name}: season stats ${s ? 'not caught up' : 'not readable'} yet`); continue; }
        delete ctx.statsDue[pid];
        if (!s) { if (lines.length) ctx.notes[pid] = `${p.name}: could not find him on ${p.college}'s season stats page.`; continue; }
      }
      delete ctx.statsDue[pid];
      const down = ['gp', 'min', 'pts'].filter((k) => Number.isFinite(p[k]) && s[k] < p[k]);
      if (!totalsLookRight(s) || down.length) {
        ctx.notes[pid] = `${p.name}: ${p.college}'s season line ${down.length ? 'went down (' + down.join(', ') + ')' : "doesn't add up"}, kept the old totals: ${JSON.stringify(s)}`;
        continue;
      }
      const before = JSON.stringify(STAT_KEYS.map((k) => p[k]));
      for (const k of STAT_KEYS) p[k] = s[k];
      p.stats_asof = ctx.today;
      if (JSON.stringify(STAT_KEYS.map((k) => p[k])) !== before) changed = true;
      const sum = (k) => lines.reduce((n, g) => n + (+g.box[k] || 0), 0);
      const off = ['pts', 'reb', 'ast'].filter((k) => sum(k) !== s[k]);
      if (lines.length !== s.gp || off.length) {
        ctx.notes[pid] = `${p.name}: his box lines add up to ${lines.length} games, ${sum('pts')} pts, ${sum('reb')} reb, ${sum('ast')} ast; ${p.college}'s season page says ${s.gp}, ${s.pts}, ${s.reb}, ${s.ast}. Kept the college's totals.`;
      } else delete ctx.notes[pid];
    }
  }
  ctx.needs[college] = needs;
  if (!needs.length) delete ctx.needs[college];
  ctx.log.push(`${college}: ${gr.games.length} game${gr.games.length === 1 ? '' : 's'} checked` + (newLines.size ? ', box scores added' : ''));
  return { changed };
}

/**
 * One cron run. opts: { at, fetchPage, budgetMs, force, dry, pauseMs }.
 * Returns a small summary (also saved on the status doc).
 */
export async function syncTracker(opts = {}) {
  const at = opts.at || new Date();
  const nowMs = at.getTime();
  const started = Date.now();
  const stMeta = await fsGetMeta(SYNC_PATH);   // throws if Firestore can't be read: try next run
  const st = stMeta ? stMeta.doc : {};
  if (!opts.force && st.next_check_at && Date.parse(st.next_check_at) > nowMs) return { ok: true, skipped: 'nothing_due', next_check_at: st.next_check_at };
  if (st.lease_until && Date.parse(st.lease_until) > nowMs) return { ok: true, skipped: 'busy' };
  const lease = { lease_until: new Date(nowMs + LEASE_MS).toISOString() };
  const claim = stMeta
    ? await fsPatchVerified(SYNC_PATH, lease, 1, { ifUpdateTime: stMeta.updateTime })
    : await fsCreate('scouting_meta', { site: SITE_TAG, ...lease }, SYNC_PATH.split('/')[1]).then((r) => ({ ok: !!(r && !r.error) }));
  if (!claim.ok) return { ok: true, skipped: 'busy' };

  const status = { lease_until: '' };
  let summary;
  try {
    const dm = await fsGetMeta(TRACKER_PATH);
    let data, updateTime = '', seeded = false;
    if (dm && typeof dm.doc.json === 'string') {
      data = JSON.parse(dm.doc.json);          // a broken copy throws: never overwrite it
      updateTime = dm.updateTime;
    } else { data = bundledTracker(); seeded = true; }
    const before = JSON.parse(JSON.stringify(data));
    const tries = parseJson(st.tries_json, {});
    let statsDue = parseJson(st.stats_due_json, {});
    if (Array.isArray(statsDue)) statsDue = {};
    const ctx = {
      fetchPage: opts.fetchPage || fetchPage, deadline: started + (opts.budgetMs || BUDGET_MS), pauseMs: opts.pauseMs,
      today: easternParts(at).date, nowMs, tries, statsDue, log: [], changes: [],
      needs: parseJson(st.needs_json, {}), notes: parseJson(st.notes_json, {}), hosts: parseJson(st.hosts_json, {}),
    };
    const plan = planRun(data, tries, statsDue, nowMs);
    let changed = false, left = 0, i = 0;
    const startBy = started + Math.max(1000, (opts.budgetMs || BUDGET_MS) - 25000);
    const worker = async () => {
      while (i < plan.groups.length) {
        const gr = plan.groups[i++];
        if (Date.now() > startBy) { left++; continue; }
        try { const r = await syncCollege(data, gr, ctx); changed = changed || r.changed; }
        catch (e) { ctx.log.push(`${gr.url}: failed (${String(e && e.message || e).slice(0, 120)})`); gr.games.forEach((x) => { const t = tries[x.key] || { n: 0 }; tries[x.key] = { last: at.toISOString(), n: t.n + 1 }; }); }
      }
    };
    await Promise.all(Array.from({ length: Math.min(POOL, plan.groups.length) }, worker));
    for (const p of Object.values(data)) if (Array.isArray(p.games)) p.games.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

    let saved = false, error = '';
    if ((changed || seeded) && !opts.dry) {
      const why = unsafeChange(before, data);
      if (why) error = 'refused:' + why;
      else {
        const fields = { site: SITE_TAG, json: JSON.stringify(data), players: Object.keys(data).length, updated_at: at.toISOString(), updated_by: seeded && !changed ? 'seed' : 'sync' };
        const w = updateTime
          ? await fsPatchVerified(TRACKER_PATH, fields, 3, { ifUpdateTime: updateTime })
          : await fsCreate('scouting_meta', fields, TRACKER_PATH.split('/')[1]).then((r) => ({ ok: !!(r && !r.error), status: r && r.error ? r.error.code : 200 }));
        if (w.ok) saved = true; else error = 'save_conflict_' + (w.status || '');
      }
    }
    // Once a day, see whether the colleges we skip (Presto pages behind a bot check) answer the
    // server at all, so we know whether reading them is worth building. One page each, nothing saved.
    if (!opts.dry && !error && Date.now() < startBy && (!st.probe_at || nowMs - Date.parse(st.probe_at) > 20 * HOUR)) {
      const urls = [...new Set(Object.values(data).filter((p) => p && !supported(p) && p.schedule_url).map((p) => p.schedule_url))];
      for (const u of urls.slice(0, 4)) {
        if (Date.now() > ctx.deadline - 20000) break;
        let pg = null;
        try { pg = await ctx.fetchPage(u); } catch (e) { pg = { status: 0, text: '' }; }
        try { ctx.hosts[new URL(u).host] = { at: at.toISOString(), status: pg.status, bytes: (pg.text || '').length, probe: true }; } catch { /* bad url */ }
      }
      status.probe_at = at.toISOString();
    }
    summary = { ok: !error, colleges: plan.groups.length - left, left, changed, saved, dry: !!opts.dry, added: ctx.changes.length, error, not_supported: plan.notSupported };
    // Next look: right away if colleges were left for lack of time, 20 minutes after a failed save,
    // else the soonest game or retry (30 minutes for a stats page still owed), never more than 6 hours out.
    let next;
    if (left || error) next = nowMs + (left ? 0 : 20 * MIN);
    else {
      const replan = planRun(data, tries, statsDue, nowMs + 1000);
      next = Math.min(replan.next, nowMs + 6 * HOUR);
      if (replan.groups.length) next = Math.min(next, nowMs + 30 * MIN);
    }
    const stamp = at.toISOString().slice(5, 16).replace('T', ' ');
    const oldLog = parseJson(st.log_json, []);
    const lines = [`${stamp} UTC ${opts.dry ? 'DRY ' : ''}${summary.colleges} colleges, ${summary.added} box lines${saved ? ', saved' : ''}${error ? ', ' + error : ''}${left ? `, ${left} left for next run` : ''}`]
      .concat(ctx.log.map((l) => '   ' + l));
    Object.assign(status, {
      last_run_at: at.toISOString(), last_result: JSON.stringify(summary), last_error: error,
      log_json: JSON.stringify(lines.concat(oldLog).slice(0, 120)),
      hosts_json: JSON.stringify(ctx.hosts),
    });
    if (opts.dry) status.dry_json = JSON.stringify({ at: at.toISOString(), changes: ctx.changes, needs: ctx.needs, notes: ctx.notes, log: ctx.log });
    else {
      Object.assign(status, {
        next_check_at: new Date(Math.max(next, nowMs + 60000)).toISOString(),
        tries_json: JSON.stringify(error ? parseJson(st.tries_json, {}) : tries),
        // After a failed save nothing it worked out was kept, so none of it is recorded either.
        stats_due_json: error ? (st.stats_due_json || '{}') : JSON.stringify(statsDue),
        needs_json: JSON.stringify(ctx.needs), notes_json: JSON.stringify(ctx.notes),
        changes_json: JSON.stringify((error ? [] : ctx.changes).concat(parseJson(st.changes_json, [])).slice(0, 80)),
      });
      if (saved) status.saved_at = at.toISOString();
    }
  } catch (e) {
    summary = { ok: false, error: 'run_failed', detail: String(e && e.message || e).slice(0, 200) };
    status.last_error = summary.detail;
    status.last_run_at = at.toISOString();
  } finally {
    await fsPatchVerified(SYNC_PATH, status, 3).catch(() => null);
  }
  return summary;
}
