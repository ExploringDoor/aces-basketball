// Game night loader: reads tonight's game from the Attitude Board (as the server's viewer, see
// _attitude.js) and the film numbers from the Scouting board, and hands back the page's payload
// (api/_gamenight.js). Coaches only: /api/scouting?night=1 behind each coach's own password.
//
// ⚠ The board's database is on a free plan with a daily read limit that its own scoring app needs
// (and every request there also costs a few rule lookups). So this never re-reads a whole game on
// every refresh:
//   - a server copy keeps the plays it has read and asks only for plays newer than its newest one
//     (minus a few seconds, for phones whose clocks disagree),
//   - a LIVE game is re-read whole at most every FULL_EVERY_MS, when a coach taps Refresh (at most
//     once a minute), or when its score stops matching the board's (a play was undone or landed late),
//   - a live game with no play for QUIET_MS is "quiet": no timed whole re-reads, a top up only every
//     QUIET_TOP_MS, and the page is told to stop refreshing itself. A game somebody forgot to
//     finalize can sit open on a phone all night and cost next to nothing,
//   - a FINISHED game is read from the board once, ever: its plays are kept in this site's own
//     database (scouting_meta/<site>_nightplays_<game>) and re-read only when the board's game
//     document changes,
//   - whole reads are capped per hour per server copy, shared by everyone asking at once, and a
//     failed read is not retried for 30 seconds,
//   - the answer is held for HOLD_MS, so several coaches refreshing together cost one read,
//   - the game list, the roster, the team settings and the film are held for minutes.
import { abConfigured, abDoc, abAll, abNewer, ACES_AB_TEAM, FINALS_SINCE } from './_attitude.js';
import { fsGet, fsPatch } from './_firestore.js';
import { SITE_TAG } from './_site.js';
import { easternParts } from './_college.js';
import { pickGame, gameList, nightReport, filmTeam } from './_gamenight.js';
import { CHECK_PATH, checkOf } from './_hudlcheck.js';
import { timeoutBoard } from './_timeoutboard.js';

export const HOLD_MS = 12e3;              // one answer serves every coach for 12 seconds
export const FULL_EVERY_MS = 10 * 60e3;   // a live game is re-read whole every 10 minutes
export const FULL_GAP_MS = 60e3;          // and never more often than once a minute
export const MISMATCH_GAP_MS = 10 * 60e3; // a score that still doesn't match is not chased for 10 minutes
export const OVERLAP_MS = 15e3;
export const QUIET_MS = 20 * 60e3;        // no play for this long: the game is quiet
export const QUIET_TOP_MS = 5 * 60e3;     // a quiet game is topped up only this often
export const MAX_FULL_PER_HOUR = 30;
const LIST_MS = 15 * 60e3, LIST_GAP_MS = 60e3, SLOW_MS = 10 * 60e3, FILM_MS = 5 * 60e3, FAIL_MS = 30e3;
const BOXES = `scouting_meta/${SITE_TAG}_boxscores`;
const playsPath = (gid) => `scouting_meta/${SITE_TAG}_nightplays_${gid}`;
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

const realDeps = { abConfigured, abDoc, abAll, abNewer, fsGet, fsPatch };
const mem = { games: null, team: null, players: null, film: null, hudl: null, plays: new Map(), out: new Map(), flight: new Map(), fulls: [], listForcedAt: 0 };
export function _resetForTests() { mem.games = mem.team = mem.players = mem.film = mem.hudl = null; mem.plays.clear(); mem.out.clear(); mem.flight.clear(); mem.fulls = []; mem.listForcedAt = 0; }
export class BusyError extends Error {}

// One slow thing (the game list, the roster ...): held for `ms`, read once however many ask at the
// same moment, and not retried for FAIL_MS after it fails.
async function held(slot, ms, now, force, load) {
  const hit = mem[slot];
  if (hit && hit.flight) return hit.flight;
  if (hit && hit.err && now - hit.at < FAIL_MS) throw hit.err;
  if (hit && !hit.err && !force && now - hit.at < ms) return hit.v;
  const flight = (async () => {
    try { const v = await load(); mem[slot] = { at: now, v }; return v; }
    catch (e) { mem[slot] = { at: now, err: e }; throw e; }
  })();
  mem[slot] = { ...(hit || {}), flight };
  return flight;
}
const newest = (map) => { let t = 0; for (const x of map.values()) { const n = Number(x.ts) || 0; if (n > t) t = n; } return t; };
function fullAllowed(now) {
  mem.fulls = mem.fulls.filter((t) => now - t < 3600e3);
  return mem.fulls.length < MAX_FULL_PER_HOUR;
}
/** A finished game's version: a Reopen and Finalize, a changed score or any edit of its board document makes a new one. */
export const finalVersion = (g) => `${Number(g.finalAt) || 0}:${Number(g.us) || 0}-${Number(g.them) || 0}:${Number(g._ut) || 0}`;
const trimPlay = (l) => { const o = {}; for (const k of ['id', 'kind', 'side', 'pid', 'onum', 'shot', 'made', 'stat', 'on', 'period', 'ts', 'len']) if (l[k] !== undefined && l[k] !== null) o[k] = l[k]; return o; };
const trimEvent = (e) => ({ id: e.id, pid: e.pid, stat: e.stat, period: e.period, ts: e.ts });
function keep(gid, c) {
  mem.plays.set(gid, c);
  if (mem.plays.size > 12) { for (const [k, v] of mem.plays) if (k !== gid && !v.live) { mem.plays.delete(k); break; } }
  if (mem.plays.size > 16) mem.plays.delete(mem.plays.keys().next().value);
}
// one whole read of a game from the board, shared by everyone who asks while it runs
async function wholeRead(d, team, gid, now, extra) {
  const old = mem.plays.get(gid);
  if (old && old.flight) return old.flight;
  if (!fullAllowed(now)) throw new BusyError('too_many_whole_reads');
  mem.fulls.push(now);
  const flight = (async () => {
    try {
      const [lineup, events] = await Promise.all([d.abAll(team, `games/${gid}/lineup`), d.abAll(team, `games/${gid}/events`)]);
      const c = { lineup: new Map(lineup.map((x) => [x.id, x])), events: new Map(events.map((x) => [x.id, x])), fullAt: now, topAt: now, firstAt: old ? old.firstAt : now, mismatchAt: old ? old.mismatchAt || 0 : 0, ...extra };
      keep(gid, c);
      return c;
    } catch (e) {
      if (old) { delete old.flight; mem.plays.set(gid, old); } else mem.plays.delete(gid);
      throw e;
    }
  })();
  mem.plays.set(gid, { ...(old || { lineup: new Map(), events: new Map(), fullAt: 0, topAt: 0, firstAt: now }), flight });
  return flight;
}

/** A finished game's plays: memory, else this site's own copy, else the board (once), which is then copied here. */
async function finalPlays(d, team, game, now) {
  const v = finalVersion(game);
  const c = mem.plays.get(game.id);
  if (c && !c.flight && c.final && c.v === v) return c;
  if (c && c.flight) return c.flight;
  let saved = null;
  try { saved = await d.fsGet(playsPath(game.id)); } catch { saved = null; }
  if (saved && saved.v === v && typeof saved.json === 'string') {
    try {
      const j = JSON.parse(saved.json);
      const got = { lineup: new Map((j.lineup || []).map((x) => [x.id, x])), events: new Map((j.events || []).map((x) => [x.id, x])), fullAt: now, topAt: now, firstAt: now, final: true, live: false, v };
      keep(game.id, got);
      return got;
    } catch { /* a broken copy: read the board */ }
  }
  const fresh = await wholeRead(d, team, game.id, now, { final: true, live: false, v });
  const json = JSON.stringify({ lineup: [...fresh.lineup.values()].map(trimPlay), events: [...fresh.events.values()].map(trimEvent) });
  if (json.length < 900000) { try { await d.fsPatch(playsPath(game.id), { site: SITE_TAG, v, json, at: new Date(now).toISOString() }); } catch { /* the copy is only a saving; the page works without it */ } }
  return fresh;
}

/** A live game's plays, read whole or topped up. -> { c, full, quiet } */
async function livePlays(d, team, gid, now, force) {
  let c = mem.plays.get(gid);
  if (c && c.flight) return { c: await c.flight, full: true, quiet: false };
  if (!c || c.final) return { c: await wholeRead(d, team, gid, now, { final: false, live: true }), full: true, quiet: false };
  const last = Math.max(newest(c.lineup), newest(c.events)) || c.firstAt;
  const quiet = now - last > QUIET_MS;
  const due = force ? now - c.fullAt > FULL_GAP_MS : !quiet && now - c.fullAt > FULL_EVERY_MS;
  if (due && fullAllowed(now)) return { c: await wholeRead(d, team, gid, now, { final: false, live: true }), full: true, quiet };
  if (now - c.topAt >= (quiet && !force ? QUIET_TOP_MS : HOLD_MS)) {
    c.topAt = now;                      // set first: a second request in the same moment doesn't top up too
    const [nl, ne] = await Promise.all([
      d.abNewer(team, `games/${gid}`, 'lineup', 'ts', newest(c.lineup) - OVERLAP_MS),
      d.abNewer(team, `games/${gid}`, 'events', 'ts', newest(c.events) - OVERLAP_MS),
    ]);
    for (const x of nl) c.lineup.set(x.id, x);
    for (const x of ne) c.events.set(x.id, x);
  }
  return { c, full: false, quiet };
}

/**
 * -> { code, body }. body: { ok, at, games, ...nightReport, hudl, quiet } or { error }.
 *   wanted: a board game id ('' = tonight's), scope: 'game' | 'half', full: a coach tapped Refresh
 */
export async function nightPayload({ wanted = '', scope = 'game', full = false, at = new Date(), deps = {} }) {
  const d = { ...realDeps, ...deps };
  if (!d.abConfigured()) return { code: 503, body: { error: 'board_not_configured' } };
  if (wanted && !ID_RE.test(wanted)) return { code: 400, body: { error: 'bad_game' } };
  const now = at.getTime();
  const sc = scope === 'half' ? 'half' : 'game';
  const key = `${wanted}|${sc}`;
  const hit = mem.out.get(key);
  if (hit && now - hit.at < HOLD_MS) return { code: 200, body: hit.body };
  // everyone asking for the same thing at the same moment shares one piece of work
  const going = mem.flight.get(key);
  if (going) return going;
  const work = build({ d, wanted, sc, full, at, now, key }).finally(() => mem.flight.delete(key));
  mem.flight.set(key, work);
  return work;
}

async function build({ d, wanted, sc, full, at, now, key }) {
  const team = ACES_AB_TEAM, today = easternParts(at).date;
  // Refresh, or a game that isn't in the list, reads the list again, at most once a minute
  const fresh = (full || wanted) && now - mem.listForcedAt > LIST_GAP_MS;
  let games = await held('games', LIST_MS, now, full && fresh, () => d.abAll(team, 'games'));
  if (full && fresh) mem.listForcedAt = now;
  let pick = pickGame(games, today, wanted);
  if (!pick && wanted && fresh) {            // a game added since the list was read
    mem.listForcedAt = now;
    games = await held('games', LIST_MS, now, true, () => d.abAll(team, 'games'));
    pick = pickGame(games, today, wanted);
  }
  const list = gameList(games, today, FINALS_SINCE);
  if (!pick) return { code: 200, body: { ok: true, at: at.toISOString(), games: list, game: null } };

  const [game, teamDoc, players, boxes] = await Promise.all([
    pick.status === 'final' ? pick : d.abDoc(team, `games/${pick.id}`).then((g) => g || pick),
    held('team', SLOW_MS, now, false, async () => { const t = (await d.abDoc(team, '')) || {}; return { goal: t.goal, foulRule: t.foulRule, statDefs: t.statDefs, statPts: t.statPts, name: t.name }; }),
    // names only: if the board ever stops letting the server read players, fall back to the family roster
    held('players', SLOW_MS, now, false, () => d.abAll(team, 'players').catch(async () => {
      const r = await d.abDoc(team, 'public/roster').catch(() => null);
      return r && r.players && typeof r.players === 'object' ? Object.entries(r.players).map(([id, p]) => ({ id, ...(p || {}) })) : [];
    })),
    held('film', FILM_MS, now, false, () => d.fsGet(BOXES).then((x) => (x && typeof x.json === 'string' && x.json.length < 950000 ? JSON.parse(x.json) : null)).catch(() => null)),
  ]);
  const live = game.status === 'live';
  const film = filmTeam(boxes, game.opponent), usFilm = boxes && boxes.usTeam && typeof boxes.usTeam === 'object' ? boxes.usTeam : null;
  const report = (c, scope) => nightReport({ game, lineup: [...c.lineup.values()], events: [...c.events.values()], players, team: teamDoc, film, usFilm, scope });
  let rep, quiet = false, timeout = null;
  // the timeout board rides along with the whole-game view of a game that has started
  const board = (c) => { try { return timeoutBoard({ game, lineup: [...c.lineup.values()], events: [...c.events.values()], players, team: teamDoc, rep: sc === 'game' ? rep : report(c, 'game'), nowMs: now }); } catch (e) { console.error('timeout board', String((e && e.message) || e).slice(0, 160)); return null; } };
  try {
    if (game.status === 'upcoming') {
      rep = nightReport({ game, lineup: [], events: [], players, team: teamDoc, film, usFilm, scope: 'game' });
    } else if (!live) {
      const fc = await finalPlays(d, team, game, now);
      rep = report(fc, sc);
      timeout = board(fc);
    } else {
      let got = await livePlays(d, team, game.id, now, full);
      quiet = got.quiet;
      // Our count and the board's disagree: a play was undone, or one landed late. Read it all again,
      // once; a score that still doesn't match after a whole read is left alone for a while.
      const off = (c) => { const w = nightReport({ game, lineup: [...c.lineup.values()], events: [], players, team: teamDoc, scope: 'game' }); return w.team.us.pts !== w.game.us || w.team.them.pts !== w.game.them; };
      if (off(got.c)) {
        if (!got.full && now - got.c.fullAt > FULL_GAP_MS && now - (got.c.mismatchAt || 0) > MISMATCH_GAP_MS && fullAllowed(now)) {
          got = { ...got, c: await wholeRead(d, team, game.id, now, { final: false, live: true }), full: true };
        }
        if (got.full && off(got.c)) got.c.mismatchAt = now;
      }
      rep = report(got.c, sc);
      timeout = board(got.c);
    }
  } catch (e) {
    if (e instanceof BusyError) return { code: 429, body: { error: 'board_busy' } };
    throw e;
  }
  // a finished game: Hudl's box score against ours, when the Hudl pull has checked it (api/_hudlcheck.js)
  let hudl = null;
  if (game.status === 'final') {
    const check = await held('hudl', FILM_MS, now, false, () => d.fsGet(CHECK_PATH).then(checkOf).catch(() => ({ games: {} })));
    const row = check.games[game.date];
    if (row && (!row.game || row.game === game.id)) hudl = { full: row.full, n: row.n, players: row.players, team: row.team, scoring: row.scoring, more: row.more, hudlFinal: row.hudlFinal };
  }
  const body = { ok: true, at: at.toISOString(), games: list, ...rep, hudl, quiet, timeout };
  mem.out.set(key, { at: now, body });
  if (mem.out.size > 40) mem.out.delete(mem.out.keys().next().value);
  return { code: 200, body };
}
