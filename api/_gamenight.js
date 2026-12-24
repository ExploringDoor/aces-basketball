// Game night for the coaches (Adam, 12/23/26: picks 1 and 2 of the coach upgrade list): the halftime
// report and the live "who to foul" list on the Scouting board. Pure code, no network: api/_nightload.js
// reads the live game from the Attitude Board and the film numbers from the Scouting board.
//
// Everything here is read only. The box score math is the board's own (api/_boxmail.js boxFromBoard).
import { boxFromBoard, attFromBoard, cleanPlay, cleanHustle } from './_boxmail.js';
import { foulList, pctOf } from './_scoutmail.js';

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const YMD = /^\d{4}-\d{2}-\d{2}$/;
const clip = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u001f]/g, '').trim().slice(0, n);
const int = (v) => { const n = Number(v); return Number.isFinite(n) && n >= 0 && n <= 999 ? Math.floor(n) : 0; };
const ma = (m, a) => `${m}-${a}`;
export const periodName = (p) => (p <= 4 ? ['1st', '2nd', '3rd', '4th'][p - 1] + ' quarter' : p === 5 ? 'Overtime' : `Overtime ${p - 4}`);

/** "University (WA)" and "University High School" are the same team as the film's "University". */
export const teamKey = (name) => String(name || '').toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/&/g, ' and ').replace(/\b(high school|hs)\b/g, ' ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
/** The film team for tonight's opponent from the Scouting board's box score doc, or null. */
export function filmTeam(boxes, opponent) {
  const key = teamKey(opponent);
  if (!key || !boxes || !Array.isArray(boxes.teams)) return null;
  return boxes.teams.find((t) => t && (teamKey(t.slug) === key || teamKey(t.team) === key)) || null;
}

/**
 * Which board game the page opens on: the one asked for, else a game that is live today, else
 * today's game (not started or final), else a game still live from yesterday (a late one that ran
 * past midnight), else the newest final. Today always beats yesterday: on a tournament trip a game
 * nobody finalized last night must not hide tonight's. A game left "live" on any other date is
 * never picked (a test tap on a future game).
 */
export function pickGame(games, today, wanted = '') {
  const list = (games || []).filter((g) => g && ID_RE.test(String(g.id || '')) && YMD.test(String(g.date || '')) && g.type !== 'practice');
  if (wanted) return list.find((g) => g.id === wanted) || null;
  const d = new Date(`${today}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - 1);
  const yesterday = d.toISOString().slice(0, 10);
  const rank = (g) => (g.status === 'live' ? 0 : g.status === 'final' ? 2 : 1);
  const now = list.filter((g) => g.date === today).sort((a, b) => rank(a) - rank(b) || (Number(b.order) || 0) - (Number(a.order) || 0))[0];
  if (now) return now;
  const late = list.find((g) => g.status === 'live' && g.date === yesterday);
  if (late) return late;
  return list.filter((g) => g.status === 'final' && g.date <= today).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : (Number(b.finalAt) || 0) - (Number(a.finalAt) || 0)))[0] || null;
}

/** This season's games for the "look back" picker: finals and today, newest first. */
export function gameList(games, today, since) {
  return (games || []).filter((g) => g && ID_RE.test(String(g.id || '')) && YMD.test(String(g.date || '')) && g.type !== 'practice' && g.date >= since && (g.status === 'final' || g.date === today || (g.status === 'live' && g.date <= today)))
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)).slice(0, 40)
    .map((g) => ({ id: g.id, date: g.date, opp: clip(g.opponent, 60), status: g.status === 'final' ? 'final' : g.status === 'live' ? 'live' : 'upcoming', us: int(g.us), them: int(g.them), scrim: g.type === 'scrimmage' }));
}

// fouls from the plays themselves, for a report that stops at halftime (the game doc only has totals)
function foulsFromDocs(docs) {
  const us = {}, them = {};
  for (const l of docs) {
    if (l.kind !== 'foul') continue;
    if (l.side === 'us') { if (l.pid) us[l.pid] = (us[l.pid] || 0) + 1; }
    else { const k = l.onum || 'unk'; them[k] = (them[k] || 0) + 1; }
  }
  return { us, them };
}

/**
 * Team fouls in the period being played, how many are left to give, and what the next one costs.
 * Quarters (NFHS, the default): two shots on the 5th team foul of a quarter; overtime counts with
 * the 4th. Halves (a team setting): one and one on the 7th, two shots on the 10th.
 */
export function bonus(game, team) {
  const halves = !!team && team.foulRule === 'halves';
  const p = Math.max(1, int(game.period) || 1);
  const key = halves ? (p <= 2 ? 'h1' : 'h2') : `q${Math.min(p, 4)}`;
  const costOf = (n) => (halves ? (n >= 10 ? 'two shots' : n >= 7 ? 'one and one' : '') : n >= 5 ? 'two shots' : '');
  const first = halves ? 7 : 5;
  const row = (side) => { const n = int(game.tf && game.tf[side] && game.tf[side][key]); return { n, toGive: Math.max(0, first - 1 - n), next: costOf(n + 1), now: costOf(n) }; };
  return { rule: halves ? 'halves' : 'quarters', span: halves ? (p <= 2 ? '1st half' : '2nd half') : (p <= 4 ? periodName(p) : 'the 4th quarter and overtime'), us: row('us'), them: row('them') };
}

const pct = (m, a) => (a ? Math.round((100 * m) / a) : 0);
const twos = (t) => [t.fgm - t.fg3m, t.fga - t.fg3a];

/**
 * What to change, most pressing first (at most 3), and what is working (at most 2). `k` scales the
 * cut lines to how much has been played: 1 = a half.
 * Rows { t: title, d: the numbers behind it }.
 */
export function advice({ us, them, ours, theirs, energy, quarters, k = 1, themPts = 0 }) {
  const out = [], good = [];
  const add = (score, t, d) => { if (score > 0) out.push({ score, t, d }); };
  const k1 = Math.max(0.5, k);
  const winningTO = them.to - us.to >= 3;
  // their second chances
  const theirMiss = them.oreb + us.dreb;
  if (them.oreb >= 4 * k1 && theirMiss && them.oreb / theirMiss >= 0.3) add(40 + them.oreb * 3, 'Box out', `They have ${them.oreb} offensive rebounds, ${pct(them.oreb, theirMiss)}% of their misses.`);
  // our turnovers
  if ((us.to >= 7 * k1 && !winningTO) || us.to >= 10 * k1 || (us.to >= 4 && us.to - them.to >= 3)) add(38 + us.to * 3 + Math.max(0, us.to - them.to) * 2, 'Take care of the ball', `${us.to} turnovers${us.to > them.to ? `, ${us.to - them.to} more than them` : ''}.`);
  // one of theirs carrying them, and their threes. When it is the same story (one shooter), it is one line.
  const top = theirs.filter((p) => p.num).sort((a, b) => b.pts - a.pts)[0];
  const carrying = !!(top && themPts > 0 && top.pts >= Math.max(8 * k1, 0.35 * themPts));
  const threes = them.fg3m >= 4 * k1 && pct(them.fg3m, them.fg3a) >= 38;
  const shooter = theirs.filter((p) => p.fg3m >= 2).sort((a, b) => b.fg3m - a.fg3m)[0];
  const sameMan = carrying && threes && shooter && shooter.num === top.num && shooter.fg3m * 2 >= them.fg3m;
  if (carrying) add(30 + top.pts * 2 + (sameMan ? 10 : 0), `Slow down #${top.num}${top.name ? ` ${top.name}` : ''}`, `${top.pts} of their ${themPts} points.${sameMan ? ` He has ${top.fg3m} of their ${them.fg3m} threes, so find him at the line.` : ''}${top.ppg ? ` He averages ${top.ppg} on film.` : ''}${sameMan ? '' : ' Make someone else beat us.'}`);
  if (threes && !sameMan) add(36 + them.fg3m * 4, 'Get out to their shooters', `They are ${ma(them.fg3m, them.fg3a)} on threes.${shooter ? ` #${shooter.num}${shooter.name ? ` ${shooter.name}` : ''} has ${shooter.fg3m} of them.` : ''}`);
  // they live at the line
  if (them.fta >= 8 * k1) add(26 + them.fta * 2, 'Stop fouling', `They have shot ${them.fta} free throws (${ma(them.ftm, them.fta)}). We have ${us.pf} fouls.`);
  // they score inside
  const [t2m, t2a] = twos(them);
  if (t2a >= 12 * k1 && pct(t2m, t2a) >= 55) add(24 + pct(t2m, t2a) / 2, 'Protect the paint', `They are ${ma(t2m, t2a)} on twos (${pct(t2m, t2a)}%).`);
  // our foul trouble
  const trouble = ours.filter((p) => p.pf >= (k1 <= 1 ? 3 : 4));
  if (trouble.length) add(34 + trouble.length * 6, 'Watch the fouls', trouble.map((p) => `#${p.num} ${p.name} has ${p.pf}`).join(', ') + '.');
  // our shot selection
  const [u2m, u2a] = twos(us);
  if (us.fg3a >= 8 * k1 && pct(us.fg3m, us.fg3a) <= 25 && u2a >= 6 && pct(u2m, u2a) >= 45) add(28 + us.fg3a, 'Attack the rim', `We are ${ma(us.fg3m, us.fg3a)} on threes and ${ma(u2m, u2a)} on twos.`);
  // our offensive glass
  const ourMiss = us.oreb + them.dreb;
  if (ourMiss >= 12 * k1 && us.oreb / ourMiss < 0.2) add(18 + ourMiss / 2, 'Crash the glass', `${us.oreb} offensive rebounds on ${ourMiss} misses.`);
  // ball movement
  if (us.fgm >= 8 * k1 && us.ast / us.fgm < 0.4) add(16 + us.fgm, 'Move the ball', `${us.ast} assists on ${us.fgm} baskets.`);
  // not getting to the line
  if (us.fta <= 2 * k1 && us.fga >= 20 * k1) add(14, 'Get to the foul line', `Only ${us.fta} free throws so far.`);
  // energy
  if (energy && energy.goal && energy.pace && energy.pace < 0.85 * energy.goal) add(22 + (energy.goal - energy.pace) / 2, 'Bring the energy', `${energy.n} hustle points. That is a pace of ${energy.pace}. The goal is ${energy.goal}.`);
  // the quarter that got away
  const qs = Object.keys(quarters || {}).map(Number).sort((a, b) => a - b);
  const lastQ = qs[qs.length - 1];
  if (lastQ && quarters[lastQ].them - quarters[lastQ].us >= 6) add(12 + (quarters[lastQ].them - quarters[lastQ].us), `They won the ${periodName(lastQ).replace(' quarter', '')} ${quarters[lastQ].them}-${quarters[lastQ].us}`, 'Start the next one with a stop and a good shot.');

  if (them.to >= 8 * k1 && them.to - us.to >= 2) good.push({ score: 30 + them.to, t: 'Pressure is working', d: `They have ${them.to} turnovers.` });
  if (us.reb - them.reb >= 5) good.push({ score: 26 + (us.reb - them.reb), t: 'Winning the glass', d: `Rebounds ${us.reb}-${them.reb}.` });
  if (them.fga >= 15 * k1 && pct(them.fgm, them.fga) <= 35) good.push({ score: 24 + (40 - pct(them.fgm, them.fga)), t: 'Defense is holding', d: `They are ${ma(them.fgm, them.fga)} from the field (${pct(them.fgm, them.fga)}%).` });
  if (us.fgm >= 8 * k1 && us.ast / us.fgm >= 0.6) good.push({ score: 20 + us.ast, t: 'Sharing the ball', d: `${us.ast} assists on ${us.fgm} baskets.` });
  if (energy && energy.goal && energy.pace >= energy.goal) good.push({ score: 22, t: 'Energy is there', d: `${energy.n} hustle points, on pace for ${energy.pace}. The goal is ${energy.goal}.` });
  const hot = ours.filter((p) => p.tag === 'hot').sort((a, b) => b.pts - a.pts)[0];
  if (hot) good.push({ score: 18 + hot.pts, t: `#${hot.num} ${hot.name} has it going`, d: `${hot.pts} points on ${hot.fg} shooting. Keep finding him.` });
  const strip = (rows, n) => rows.sort((a, b) => b.score - a.score).slice(0, n).map(({ t, d }) => ({ t, d }));
  return { change: strip(out, 3), good: strip(good, 2) };
}

/**
 * The whole game night payload for one board game.
 *   game, lineup, events, players, team: what the board saves (see _boxmail.js boxFromBoard)
 *   film: the opponent's team from the Scouting board's box scores (or null), usFilm: our own team there
 *   scope: 'game' or 'half' (the first two quarters only)
 */
export function nightReport({ game, lineup, events, players, team, film = null, usFilm = null, scope = 'game' }) {
  const period = Math.max(1, Math.min(9, int(game.period) || 1));
  const status = game.status === 'final' ? 'final' : game.status === 'live' ? 'live' : 'upcoming';
  const canHalf = status === 'final' || period >= 3;
  const half = scope === 'half' && canHalf;
  const allDocs = (lineup || []).map(cleanPlay).filter(Boolean);
  const rawFoul = (lineup || []).filter((l) => l && l.kind === 'foul');
  const keep = (x) => !half || (Number(x.period) || 1) <= 2;
  const docsIn = (lineup || []).filter((l) => l && keep(l));
  const evIn = (events || []).filter((e) => e && keep(e));
  const g2 = half ? { ...game, ...(() => { const f = foulsFromDocs(rawFoul.filter(keep).map(cleanPlay).filter(Boolean)); return { pfouls: f.us, ofouls: f.them }; })(), minutes: null, noMins: true, totals: {} } : game;
  const box = boxFromBoard({ game: g2, lineup: docsIn, events: evIn, players });
  const att = attFromBoard({ game: g2, events: evIn, players, team: team || {} });
  // How much has been played, in quarters. The board has no game clock to read, so the quarter in
  // progress is measured by its plays against a normal quarter's (the ones already finished tonight,
  // or 65 in the first): at the halftime horn that comes out very close to 2.
  const perQ = {};
  for (const l of allDocs) if (l.kind !== 'sub' && l.kind !== 'period') perQ[l.period] = (perQ[l.period] || 0) + 1;
  const done = Object.keys(perQ).map(Number).filter((q) => q < Math.min(period, 4));
  const usual = done.length ? done.reduce((a, q) => a + perQ[q], 0) / done.length : 65;
  const inQ = Math.max(0.1, Math.min(1, (perQ[Math.min(period, 4)] || 0) / Math.max(20, usual)));
  const played = status === 'upcoming' ? 0 : half ? 2 : status === 'final' ? Math.min(period, 4) : Math.min(4, Math.min(period, 4) - 1 + inQ);
  // the cut lines scale with how much is played, in steps of a quarter: 0.5 = one quarter, 1 = a half, 2 = a game
  const k = Math.max(0.5, Math.round(played) / 2);

  const names = {};
  if (film && Array.isArray(film.players)) for (const r of film.players) { const n = String(r[0] || ''); if (/^[0-9]{1,2}$/.test(n) && r[1] && r[1] !== 'No name' && !(n in names)) names[n] = { name: clip(r[1], 40), ppg: r[16] ? Math.round((10 * r[2]) / r[16]) / 10 : 0, gp: int(r[16]), ftm: int(r[7]), fta: int(r[8]) }; }

  const ours = box.rows.filter((r) => r.key !== 'team' && (r.pm != null || Object.values(r.t).some((v) => v))).map((r) => {
    const t = r.t, cold = t.fga >= Math.max(4, 5 * k) && pct(t.fgm, t.fga) <= 25, hot = t.pts >= Math.max(8, 8 * k) && pct(t.fgm, t.fga) >= 45;
    return { num: clip(r.num, 3), name: clip(r.name, 40), pts: t.pts, fg: ma(t.fgm, t.fga), three: ma(t.fg3m, t.fg3a), ft: ma(t.ftm, t.fta), ftm: t.ftm, fta: t.fta, reb: t.reb, ast: t.ast, to: t.to, stl: t.stl, pf: t.pf, pm: r.pm == null ? null : r.pm, tag: hot ? 'hot' : cold ? 'cold' : '' };
  });
  const theirs = box.oppRows.filter((o) => o.onum && o.onum !== 'unk').map((o) => {
    const t = o.t, f = names[o.onum] || null;
    return { num: o.onum, name: f ? f.name : '', ppg: f ? f.ppg : 0, pts: t.pts, fg: ma(t.fgm, t.fga), fgm: t.fgm, fga: t.fga, fg3m: t.fg3m, fg3a: t.fg3a, ftm: t.ftm, fta: t.fta, pf: t.pf };
  }).filter((p) => p.pts || p.fga || p.fta || p.pf);
  const us = box.usTot, them = box.themTot;
  const numbered = theirs.reduce((a, p) => a + p.pts, 0);
  const goal = int(game.goal) || int(team && team.goal) || 0;
  const n = att.rows.reduce((a, r) => a + r.sum, 0);
  // hustle points against the game goal: a finished game is what it is, a half counts double, a live game is a pace
  const energy = { n, goal, pace: status === 'upcoming' ? 0 : half ? n * 2 : status === 'final' ? n : Math.round((n / played) * 4), played: Math.round(played * 10) / 10 };
  const quarters = Object.keys(box.quarters).map(Number).sort((a, b) => a - b).map((p) => ({ p, us: box.quarters[p].us, them: box.quarters[p].them }));
  const adv = status === 'upcoming' ? { change: [], good: [] } : advice({ us, them, ours, theirs, energy, quarters: box.quarters, k, themPts: them.pts });

  // who to foul: the film list, with tonight's line beside it
  const tonight = (num) => { const p = theirs.find((x) => x.num === String(num)); return p && p.fta ? ma(p.ftm, p.fta) : ''; };
  const fl = film ? foulList(film) : { foul: [], never: [] };
  const listed = new Set([...fl.foul, ...fl.never].map((r) => String(r.num)));
  const withNight = (r) => ({ num: String(r.num), name: clip(r.name, 40), m: r.m, a: r.a, pct: r.pct, now: r.now, last: r.last, tonight: tonight(r.num) });
  const rest = [];
  if (film && Array.isArray(film.players)) for (const r of film.players) {
    const num = String(r[0] || '');
    if (!/^[0-9]{1,2}$/.test(num) || listed.has(num) || rest.some((x) => x.num === num)) continue;
    const ly = r[18] && r[18].ly;
    const m = int(r[7]) + (ly ? int(ly[6]) : 0), a = int(r[8]) + (ly ? int(ly[7]) : 0);
    if (!a && !tonight(num)) continue;
    rest.push({ num, name: clip(r[1], 40), m, a, pct: pctOf(m, a), now: ma(int(r[7]), int(r[8])), last: ly && ly[7] ? ma(int(ly[6]), int(ly[7])) : '', tonight: tonight(num) });
  }
  for (const p of theirs) if (p.fta && !listed.has(p.num) && !rest.some((x) => x.num === p.num)) rest.push({ num: p.num, name: p.name, m: 0, a: 0, pct: 0, now: '', last: '', tonight: ma(p.ftm, p.fta) });
  rest.sort((x, y) => (y.a >= 5) - (x.a >= 5) || x.pct - y.pct);
  const unFt = box.oppRows.filter((o) => !o.onum || o.onum === 'unk').reduce((a, o) => [a[0] + o.t.ftm, a[1] + o.t.fta], [0, 0]);

  // our best foul shooters: tonight beside the season on film
  const season = {};
  if (usFilm && Array.isArray(usFilm.players)) for (const r of usFilm.players) { const num = String(r[0] || ''); if (num && !(num in season)) season[num] = { m: int(r[7]), a: int(r[8]) }; }
  const closers = ours.map((p) => { const s = season[p.num] || { m: 0, a: 0 }; const m = s.m + (status === 'final' ? 0 : p.ftm), a = s.a + (status === 'final' ? 0 : p.fta); return { num: p.num, name: p.name, m, a, pct: pctOf(m, a), tonight: p.fta ? ma(p.ftm, p.fta) : '' }; })
    .filter((p) => p.a >= 6).sort((x, y) => y.pct - x.pct || y.a - x.a).slice(0, 5);

  const pfUs = ours.filter((p) => p.pf >= 2).sort((a, b) => b.pf - a.pf).map((p) => ({ num: p.num, name: p.name, pf: p.pf }));
  const pfThem = Object.entries(g2.ofouls || {}).filter(([n2, c]) => n2 !== 'unk' && c >= 2).map(([n2, c]) => ({ num: n2, name: names[n2] ? names[n2].name : '', pf: int(c) })).sort((a, b) => b.pf - a.pf);
  const line = (t) => ({ pts: t.pts, fg: ma(t.fgm, t.fga), fgp: pct(t.fgm, t.fga), three: ma(t.fg3m, t.fg3a), ft: ma(t.ftm, t.fta), reb: t.reb, oreb: t.oreb, ast: t.ast, to: t.to, stl: t.stl, blk: t.blk, pf: t.pf });
  return {
    game: { id: clip(game.id, 64), opp: clip(game.opponent, 60), date: clip(game.date, 10), time: clip(game.time, 20), loc: clip(game.loc, 10), status, period, us: int(game.us), them: int(game.them), scrim: game.type === 'scrimmage' },
    scope: half ? 'half' : 'game', canHalf,
    quarters, team: { us: line(us), them: line(them) }, energy,
    ours, theirs, unnumbered: Math.max(0, them.pts - numbered), themPts: them.pts,
    fouls: { us: pfUs, them: pfThem, themUnknown: int(g2.ofouls && g2.ofouls.unk), bonus: status === 'live' && !half ? bonus(game, team) : null },
    change: adv.change, good: adv.good,
    foul: { film: !!(film && film.games && film.games.length), filmGames: film && film.games ? film.games.length : 0, team: film ? clip(film.team, 60) : '', foul: fl.foul.map(withNight), never: fl.never.map(withNight), rest: rest.slice(0, 12), unnumbered: unFt[1] ? ma(unFt[0], unFt[1]) : '', note: film ? clip(film.foulNote, 300) : '' },
    closers,
  };
}
export const _test = { foulsFromDocs, cleanHustle };
