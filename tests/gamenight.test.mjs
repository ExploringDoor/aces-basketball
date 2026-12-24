// Offline tests: game night for the coaches (api/_gamenight.js, api/_nightload.js): the halftime report,
// who to foul, and the loader that must not re-read a whole game on every refresh. Zero network.
// Made up players and plays only (this repo is public).
import assert from 'node:assert/strict';
import { test } from 'node:test';

process.env.AB_SITE_EMAIL = 'server@example.test';
process.env.AB_SITE_PASSWORD = 'not-a-real-password';
const { pickGame, gameList, nightReport, advice, bonus, filmTeam, teamKey } = await import('../api/_gamenight.js');
const { nightPayload, _resetForTests, finalVersion, HOLD_MS, FULL_EVERY_MS, MISMATCH_GAP_MS, QUIET_MS, QUIET_TOP_MS, MAX_FULL_PER_HOUR } = await import('../api/_nightload.js');

const T0 = Date.parse('2026-12-28T17:00:00Z');
let ts = T0 - 60e3;   // every made up play happens in the minute before T0
const shot = (side, who, kind, made, period = 1) => ({ id: 'l' + ts, kind: 'shot', side, ...(side === 'us' ? (who ? { pid: who } : {}) : (who ? { onum: who } : {})), shot: kind, made, period, ts: ts++ });
const stat = (side, who, s, period = 1) => ({ id: 'l' + ts, kind: 'stat', side, ...(side === 'us' ? { pid: who } : (who ? { onum: who } : {})), stat: s, period, ts: ts++ });
const foul = (side, who, period = 1) => ({ id: 'l' + ts, kind: 'foul', side, ...(side === 'us' ? { pid: who } : (who ? { onum: who } : {})), period, ts: ts++ });
const sub = (pid, on) => ({ id: 'l' + ts, kind: 'sub', side: 'us', pid, on, ts: ts++, period: 1 });
const hustle = (pid, s, period = 1) => ({ id: 'e' + ts, pid, stat: s, period, ts: ts++ });
const many = (n, f) => Array.from({ length: n }, f);
const PLAYERS = [
  { id: 'p1', name: 'Alex Able', num: '3', active: true }, { id: 'p2', name: 'Ben Baker', num: '12', active: true },
  { id: 'p3', name: 'Cal Cole', num: '20', active: true }, { id: 'p4', name: 'Dan Dorn', num: '22', active: true },
  { id: 'p5', name: 'Eli East', num: '30', active: true }, { id: 'p6', name: 'Gus Gray', num: '44', active: true },
];
// film rows: [num, name, pts, fgm, fga, 3m, 3a, ftm, fta, oreb, dreb, ast, stl, blk, to, pf, gp, starts, extra]
const fr = (num, name, pts, ftm, fta, gp = 4, ly = null) => [num, name, pts, 10, 20, 2, 6, ftm, fta, 2, 8, 5, 3, 1, 6, 8, gp, gp, ly ? { ly } : {}];
const FILM = { slug: 'test-high', team: 'Test High', games: [{}, {}, {}, {}],
  players: [fr('5', 'Tom Top', 72, 20, 24), fr('11', 'Sam Shaky', 40, 4, 12), fr('23', 'Rex Rare', 12, 1, 2), fr('4', 'Lee Late', 30, 3, 4, 4, [10, 80, 30, 60, 5, 15, 9, 20, 30, 10, 5, 12])],
  // rot rows: [num, name, [share of each quarter played], finishes, gp, starts]
  deep: { rot: [['5', 'Tom Top', [80, 80, 80, 90], 4, 4, 4], ['11', 'Sam Shaky', [70, 70, 70, 80], 4, 4, 4], ['23', 'Rex Rare', [10, 10, 10, 0], 0, 4, 0], ['4', 'Lee Late', [50, 50, 50, 60], 3, 4, 4]] } };
const US_FILM = { slug: 'lower-merion', team: 'Us', self: true, games: [{}], players: [fr('3', 'Alex Able', 50, 18, 20), fr('12', 'Ben Baker', 30, 5, 12), fr('20', 'Cal Cole', 10, 1, 2)] };
const BOXES = { teams: [FILM], usTeam: US_FILM };
const TEAM = { goal: 68, name: 'Aces' };

// a first half we are losing on the glass and at the arc, then a better third quarter
const HALF = [
  sub('p1', true), sub('p2', true), sub('p3', true), sub('p4', true), sub('p5', true),
  ...many(4, () => shot('us', 'p1', '2', true)), ...many(2, () => shot('us', 'p1', '2', false)),          // p1: 8 points, 4-6: hot
  ...many(5, () => shot('us', 'p2', '3', false)), shot('us', 'p2', '3', true),                             // p2: 1-6: cold
  shot('us', 'p3', 'ft', true), shot('us', 'p3', 'ft', false),
  ...many(8, () => stat('us', 'p2', 'to')),
  ...many(5, () => shot('them', '5', '3', true)), ...many(3, () => shot('them', '5', '3', false)),         // #5: 15 points on threes
  ...many(3, () => shot('them', null, '2', true)), ...many(9, () => shot('them', null, '2', false)),
  shot('them', '11', 'ft', false), shot('them', '11', 'ft', false), shot('them', null, 'ft', true),
  ...many(7, () => stat('them', null, 'oreb')), ...many(3, () => stat('them', null, 'to')),
  foul('us', 'p4'), foul('us', 'p4'), foul('us', 'p4', 2), foul('them', '5'), foul('them', null),
];
const Q3 = [...many(3, () => shot('us', 'p3', '2', true, 3)), shot('them', '5', '2', true, 3), foul('us', 'p4', 3), foul('them', '5', 3)];
const HUSTLE = [...many(6, () => hustle('p3', 'dreb')), ...many(10, () => hustle('p4', 'defl')), ...many(4, () => hustle('p4', 'defl', 3))];
const usPts = (docs) => docs.filter((l) => l.kind === 'shot' && l.side === 'us' && l.made).reduce((a, l) => a + (l.shot === '3' ? 3 : l.shot === 'ft' ? 1 : 2), 0);
const themPts = (docs) => docs.filter((l) => l.kind === 'shot' && l.side === 'them' && l.made).reduce((a, l) => a + (l.shot === '3' ? 3 : l.shot === 'ft' ? 1 : 2), 0);
const liveGame = (docs, period, extra = {}) => ({ id: 'g1', status: 'live', type: 'game', opponent: 'Test High (WA)', date: '2026-12-28', time: '9:00 AM', loc: 'away', period, goal: 68, source: 'live',
  us: usPts(docs), them: themPts(docs), pfouls: { p4: docs.filter((l) => l.kind === 'foul' && l.pid === 'p4').length }, ofouls: { 5: docs.filter((l) => l.kind === 'foul' && l.onum === '5').length, unk: 1 },
  tf: { us: { q1: 2, q2: 1, q3: 1 }, them: { q1: 2, q3: 1 } }, ...extra });

test('which game opens: tonight live, never a stray live game on another date, else the newest final', () => {
  const games = [
    { id: 'old', date: '2026-12-22', status: 'final', type: 'game', finalAt: 5 }, { id: 'stray', date: '2027-01-03', status: 'live', type: 'game' },
    { id: 'today', date: '2026-12-28', status: 'upcoming', type: 'game' }, { id: 'prac', date: '2026-12-28', status: 'live', type: 'practice' },
  ];
  assert.equal(pickGame(games, '2026-12-28').id, 'today');
  assert.equal(pickGame(games.map((g) => (g.id === 'today' ? { ...g, status: 'live' } : g)), '2026-12-28').id, 'today');
  assert.equal(pickGame(games, '2026-12-29').id, 'old', 'no game today: the last final, not the stray live one');
  assert.equal(pickGame(games.concat({ id: 'late', date: '2026-12-28', status: 'live', type: 'game' }), '2026-12-29').id, 'late', 'a late game still live after midnight');
  // a tournament: last night's game was never finalized, tonight's hasn't started. Tonight wins.
  const trip = [{ id: 'mon', date: '2026-12-28', status: 'live', type: 'game' }, { id: 'tue', date: '2026-12-29', status: 'upcoming', type: 'game' }];
  assert.equal(pickGame(trip, '2026-12-29').id, 'tue');
  assert.equal(pickGame(trip.map((g) => (g.id === 'tue' ? { ...g, status: 'final' } : g)), '2026-12-29').id, 'tue', 'and after it ends, still tonight\'s');
  assert.equal(pickGame(games, '2026-12-28', 'old').id, 'old');
  assert.equal(pickGame(games, '2026-12-28', 'nope'), null);
  assert.equal(pickGame([], '2026-12-28'), null);
  assert.deepEqual(gameList(games, '2026-12-28', '2026-08-01').map((g) => g.id), ['today', 'old'], 'the picker: today and finals, no practices, no stray future game');
});

test('team names: the state in brackets and "High School" do not matter', () => {
  assert.equal(teamKey('University (WA)'), 'university');
  assert.equal(teamKey('Seattle Prep'), 'seattle-prep');
  assert.equal(filmTeam(BOXES, 'Test High (WA)').slug, 'test-high');
  assert.equal(filmTeam(BOXES, 'test high'), FILM);
  assert.equal(filmTeam(BOXES, 'Nobody'), null);
  assert.equal(filmTeam(null, 'Test High'), null);
});

test('halftime report: quarters, both teams, hot and cold, their numbered scorers', () => {
  const r = nightReport({ game: liveGame(HALF, 2), lineup: HALF, events: HUSTLE.filter((e) => e.period <= 2), players: PLAYERS, team: TEAM, film: FILM, usFilm: US_FILM });
  assert.equal(r.game.status, 'live'); assert.equal(r.scope, 'game'); assert.equal(r.canHalf, false, 'still in the first half: nothing to split yet');
  assert.equal(r.team.us.pts, 12); assert.equal(r.team.them.pts, 22);
  assert.equal(r.team.us.three, '1-6'); assert.equal(r.team.them.three, '5-8'); assert.equal(r.team.them.oreb, 7); assert.equal(r.team.us.to, 8);
  const by = Object.fromEntries(r.ours.map((p) => [p.num, p]));
  assert.equal(by['3'].tag, 'hot'); assert.equal(by['12'].tag, 'cold'); assert.equal(by['22'].pf, 3);
  assert.deepEqual(r.theirs.map((p) => [p.num, p.name, p.pts, p.ppg]), [['5', 'Tom Top', 15, 18], ['11', 'Sam Shaky', 0, 10]]);
  assert.equal(r.unnumbered, 7, 'their points nobody put a number on'); assert.equal(r.themPts, 22);
  assert.equal(r.energy.n, 16); assert.equal(r.energy.goal, 68);
  assert.equal(r.energy.played, 1.1, 'one full quarter of plays and one play into the 2nd'); assert.equal(r.energy.pace, 58);
  assert.deepEqual(r.fouls.us, [{ num: '22', name: 'Dan Dorn', pf: 3 }]);
});

test('what to change: at most three, the worst first, with the numbers', () => {
  const r = nightReport({ game: liveGame(HALF, 2), lineup: HALF, events: HUSTLE.filter((e) => e.period <= 2), players: PLAYERS, team: TEAM, film: FILM, usFilm: US_FILM });
  assert.equal(r.change.length, 3);
  const titles = r.change.map((c) => c.t);
  assert.ok(titles.includes('Take care of the ball') && titles.includes('Box out') && titles.includes('Slow down #5 Tom Top'), titles.join(' | '));
  assert.match(r.change.find((c) => c.t === 'Box out').d, /7 offensive rebounds/);
  // one shooter doing it all is one line, not "slow him down" and "their threes" both
  assert.match(r.change.find((c) => c.t === 'Slow down #5 Tom Top').d, /15 of their 22 points\. He has 5 of their 5 threes.*averages 18 on film/);
  // threes from several shooters: its own line
  const spread = advice({ us: { pts: 24, fgm: 8, fga: 20, fg3m: 2, fg3a: 6, ftm: 6, fta: 8, oreb: 3, dreb: 10, reb: 13, ast: 5, to: 4, pf: 4 }, them: { pts: 24, fgm: 8, fga: 20, fg3m: 6, fg3a: 11, ftm: 2, fta: 2, oreb: 2, dreb: 9, reb: 11, ast: 5, to: 4, pf: 4 },
    ours: [], theirs: [{ num: '5', name: 'Tom Top', pts: 6, fg3m: 2 }, { num: '11', name: 'Sam Shaky', pts: 6, fg3m: 2 }], energy: { n: 0, goal: 0, pace: 0 }, quarters: {}, k: 1, themPts: 24 });
  assert.deepEqual(spread.change.map((c) => c.t), ['Get out to their shooters']);
  assert.match(spread.change[0].d, /6-11 on threes/);
  for (const c of r.change) assert.ok(!/[—–]/.test(c.t + c.d), 'no dashes');
  // nothing wrong: nothing to say
  const calm = advice({ us: { pts: 30, fgm: 12, fga: 24, fg3m: 3, fg3a: 8, ftm: 3, fta: 4, oreb: 4, dreb: 12, reb: 16, ast: 8, to: 3, pf: 4 }, them: { pts: 20, fgm: 8, fga: 26, fg3m: 1, fg3a: 7, ftm: 3, fta: 4, oreb: 2, dreb: 8, reb: 10, ast: 3, to: 9, pf: 5 }, ours: [], theirs: [], energy: { n: 40, goal: 68, pace: 80 }, quarters: { 1: { us: 16, them: 10 }, 2: { us: 14, them: 10 } }, k: 1, themPts: 20 });
  assert.deepEqual(calm.change, []);
  assert.equal(calm.good.length, 2); assert.equal(calm.good[0].t, 'Pressure is working');
});

test('first half only, after the game has moved on: fouls and energy stop at the half too', () => {
  const all = HALF.concat(Q3);
  const whole = nightReport({ game: liveGame(all, 3), lineup: all, events: HUSTLE, players: PLAYERS, team: TEAM, film: FILM, usFilm: US_FILM });
  const half = nightReport({ game: liveGame(all, 3), lineup: all, events: HUSTLE, players: PLAYERS, team: TEAM, film: FILM, usFilm: US_FILM, scope: 'half' });
  assert.equal(whole.canHalf, true); assert.equal(whole.scope, 'game'); assert.equal(half.scope, 'half');
  assert.equal(whole.team.us.pts, 18); assert.equal(half.team.us.pts, 12);
  assert.deepEqual(half.quarters.map((q) => q.p), [1]); assert.deepEqual(whole.quarters.map((q) => q.p), [1, 3]);
  assert.equal(whole.fouls.us[0].pf, 4); assert.equal(half.fouls.us[0].pf, 3, 'the half report counts fouls from the plays');
  assert.equal(half.energy.n, 16); assert.equal(half.energy.pace, 32, 'a half counts double'); assert.equal(whole.energy.n, 20);
  assert.equal(half.fouls.bonus, null); assert.ok(whole.fouls.bonus);
});

test('fouls to give: quarters by default (two shots on the 5th), halves when the team says so', () => {
  const g = { period: 4, tf: { us: { q4: 2 }, them: { q4: 6 } } };
  const b = bonus(g, {});
  assert.deepEqual([b.rule, b.us.n, b.us.toGive, b.us.next, b.us.now, b.them.toGive, b.them.now], ['quarters', 2, 2, '', '', 0, 'two shots']);
  assert.deepEqual([bonus({ period: 3, tf: { us: { q3: 4 } } }, {}).us.toGive, bonus({ period: 3, tf: { us: { q3: 4 } } }, {}).us.next], [0, 'two shots'], 'the 5th is two shots');
  assert.equal(bonus({ period: 5, tf: { us: { q4: 4 } } }, {}).us.toGive, 0, 'overtime carries the 4th quarter count');
  const h = bonus({ period: 2, tf: { us: { h1: 5 }, them: { h1: 7 } } }, { foulRule: 'halves' });
  assert.deepEqual([h.rule, h.us.toGive, h.us.next, h.them.now, h.them.next, h.span], ['halves', 1, '', 'one and one', 'one and one', '1st half']);
  assert.deepEqual([bonus({ period: 3, tf: { them: { h2: 9 } } }, { foulRule: 'halves' }).them.next, bonus({ period: 3, tf: { them: { h2: 10 } } }, { foulRule: 'halves' }).them.now], ['two shots', 'two shots']);
  assert.equal(bonus({ period: 1 }, {}).us.toGive, 4);
});

test('who to foul: the film list with tonight beside it, everyone else, and our own shooters', () => {
  const r = nightReport({ game: liveGame(HALF, 2), lineup: HALF, events: [], players: PLAYERS, team: TEAM, film: FILM, usFilm: US_FILM });
  assert.equal(r.foul.film, true); assert.equal(r.foul.filmGames, 4);
  assert.deepEqual(r.foul.foul.map((x) => [x.num, x.name, x.m, x.a, x.pct, x.tonight]), [['11', 'Sam Shaky', 4, 12, 33, '0-2'], ['4', 'Lee Late', 12, 24, 50, '']], 'worst shooter first; last season counts');
  assert.deepEqual(r.foul.never.map((x) => [x.num, x.pct, x.tonight]), [['5', 83, '']]);
  assert.deepEqual(r.foul.rest.map((x) => x.num), ['23'], 'a bench player with tries on film, not in either list');
  assert.equal(r.foul.unnumbered, '1-1', 'free throws nobody put a number on');
  assert.equal(r.foul.note, ''); assert.equal(nightReport({ game: liveGame(HALF, 2), lineup: HALF, events: [], players: PLAYERS, team: TEAM, film: { ...FILM, foulNote: 'All 8 games: Top 17-21.' } }).foul.note, 'All 8 games: Top 17-21.');
  assert.deepEqual(r.closers.map((c) => [c.num, c.m, c.a, c.pct, c.tonight]), [['3', 18, 20, 90, ''], ['12', 5, 12, 42, '']], 'our shooters, tonight added to the film');
  // no film on them: tonight only
  const none = nightReport({ game: liveGame(HALF, 2), lineup: HALF, events: [], players: PLAYERS, team: TEAM, film: null, usFilm: null });
  assert.equal(none.foul.film, false); assert.deepEqual(none.foul.foul, []);
  assert.deepEqual(none.foul.rest.map((x) => [x.num, x.tonight]), [['11', '0-2']]);
  assert.equal(none.theirs[0].name, '');
});

test('before tip: no report, the film list is already there', () => {
  const r = nightReport({ game: { id: 'g1', status: 'upcoming', type: 'game', opponent: 'Test High', date: '2026-12-28', goal: 68 }, lineup: [], events: [], players: PLAYERS, team: TEAM, film: FILM, usFilm: US_FILM });
  assert.equal(r.game.status, 'upcoming'); assert.deepEqual(r.change, []); assert.deepEqual(r.ours, []);
  assert.equal(r.foul.foul[0].num, '11'); assert.equal(r.energy.pace, 0);
});

// ---------------------------------------------------------------- the loader
function board(game, lineup, events) {
  const calls = { all: [], newer: [], doc: [], site: [] };
  const state = { game, lineup: lineup.slice(), events: events.slice(), fail: '' };
  const saved = new Map();
  const deps = {
    abConfigured: () => true,
    abAll: async (team, path) => { calls.all.push(path); if (state.fail && path.includes(state.fail)) throw new Error('ab_list_500'); return path === 'games' ? [state.game, { id: 'stray', date: '2027-01-03', status: 'live', type: 'game', opponent: 'Later' }] : path === 'players' ? PLAYERS : path.endsWith('/lineup') ? state.lineup.slice() : path.endsWith('/events') ? state.events.slice() : []; },
    abDoc: async (team, path) => { calls.doc.push(path); return path === '' ? TEAM : path === `games/${state.game.id}` ? state.game : null; },
    abNewer: async (team, parent, coll, field, after) => { calls.newer.push(`${coll}>${after}`); return state[coll].filter((x) => x.ts > after); },
    fsGet: async (path) => { calls.site.push('get ' + path.split('/').pop()); return path.includes('_nightplays_') ? (saved.get(path) || null) : path.endsWith('_hudlcheck') ? { json: JSON.stringify({ games: { '2026-12-28': { date: '2026-12-28', game: 'g1', full: true, final: '12-22', hudlFinal: '12-22', players: [{ num: '3', name: 'Alex Able', diffs: [{ stat: 'Points', ours: 8, hudl: 10 }] }], team: [], scoring: [], v: 'v1' } } }) } : { json: JSON.stringify(BOXES) }; },
    fsPatch: async (path, fields) => { calls.site.push('patch ' + path.split('/').pop()); saved.set(path, fields); return {}; },
  };
  const wholes = () => calls.all.filter((p) => p.endsWith('/lineup')).length;
  return { deps, calls, state, saved, wholes };
}
const at = (ms) => new Date(T0 + ms);
const finalGame = (extra = {}) => ({ ...liveGame(HALF, 4), status: 'final', finalAt: T0 - 1000, _ut: 111, ...extra });

test('loader: reads a live game whole once, then only what is new', async () => {
  _resetForTests();
  const b = board(liveGame(HALF, 2), HALF, HUSTLE.filter((e) => e.period <= 2));
  const a = await nightPayload({ at: at(0), deps: b.deps });
  assert.equal(a.code, 200); assert.equal(a.body.game.id, 'g1'); assert.equal(a.body.team.us.pts, 12);
  assert.equal(a.body.hudl, null, 'a live game has no Hudl check yet'); assert.equal(a.body.quiet, false);
  assert.equal(a.body.foul.team, 'Test High', 'the film team is found under the board name "Test High (WA)"');
  assert.deepEqual(b.calls.all.filter((p) => p.includes('/')), ['games/g1/lineup', 'games/g1/events']);
  // inside the hold: nothing is read at all
  const before = JSON.stringify(b.calls);
  await nightPayload({ at: at(HOLD_MS - 1000), deps: b.deps });
  assert.equal(JSON.stringify(b.calls), before);
  // a new basket: only the top up query runs
  const made = shot('us', 'p1', '2', true, 2); made.ts = T0 + 5000;
  b.state.lineup.push(made); b.state.game = { ...b.state.game, us: 14 };
  const c = await nightPayload({ at: at(HOLD_MS + 1000), deps: b.deps });
  assert.equal(c.body.team.us.pts, 14); assert.equal(c.body.game.us, 14);
  assert.equal(b.wholes(), 1, 'no second whole read'); assert.equal(b.calls.newer.length, 2);
  assert.ok(!b.calls.site.some((x) => x.includes('nightplays')), 'a live game is never copied to the site');
});

test('loader: five coaches opening at the same moment cost one whole read', async () => {
  _resetForTests();
  const b = board(liveGame(HALF, 2), HALF, []);
  const rs = await Promise.all([1, 2, 3, 4, 5].map(() => nightPayload({ at: at(0), deps: b.deps })));
  assert.ok(rs.every((r) => r.code === 200 && r.body.team.us.pts === 12));
  assert.equal(b.wholes(), 1); assert.equal(b.calls.all.filter((p) => p === 'games').length, 1);
  // two views (whole game and first half) at once share the plays too
  _resetForTests();
  const b2 = board(liveGame(HALF.concat(Q3), 3), HALF.concat(Q3), []);
  await Promise.all([nightPayload({ at: at(0), deps: b2.deps }), nightPayload({ at: at(0), scope: 'half', deps: b2.deps })]);
  assert.equal(b2.wholes(), 1);
});

test('loader: an undone play (the score stops matching) makes it read the game again', async () => {
  _resetForTests();
  const b = board(liveGame(HALF, 2), HALF, []);
  await nightPayload({ at: at(0), deps: b.deps });
  // the scorer undoes a made basket: the play is deleted and the board's score drops
  const gone = b.state.lineup.findIndex((l) => l.kind === 'shot' && l.side === 'us' && l.made);
  b.state.lineup.splice(gone, 1); b.state.game = { ...b.state.game, us: 10 };
  const soon = await nightPayload({ at: at(30e3), deps: b.deps });
  assert.equal(soon.body.team.us.pts, 12, 'inside a minute of the last whole read it waits');
  assert.equal(soon.body.game.us, 10, 'the score shown is the board\'s own');
  const later = await nightPayload({ at: at(90e3), deps: b.deps });
  assert.equal(later.body.team.us.pts, 10); assert.equal(b.wholes(), 2);
  // a board score that never matches gets one more try, then is left alone
  b.state.game = { ...b.state.game, us: 99 };
  for (let i = 0; i < 8; i++) await nightPayload({ at: at(200e3 + i * 30e3), deps: b.deps });
  assert.equal(b.wholes(), 3, `no whole read on every refresh; the next is ${MISMATCH_GAP_MS / 60e3} minutes away`);
});

test('loader: a whole re-read every ten minutes while plays keep coming, Refresh at most once a minute', async () => {
  _resetForTests();
  const b = board(liveGame(HALF, 2), HALF, []);
  await nightPayload({ at: at(0), deps: b.deps });
  await nightPayload({ at: at(20e3), full: true, deps: b.deps });
  assert.equal(b.wholes(), 1, 'Refresh inside a minute tops up only');
  await nightPayload({ at: at(70e3), full: true, deps: b.deps });
  assert.equal(b.wholes(), 2);
  await nightPayload({ at: at(70e3 + FULL_EVERY_MS + 1000), deps: b.deps });
  assert.equal(b.wholes(), 3);
});

test('loader: a game nobody finalized goes quiet: no timed whole reads, a top up every 5 minutes, the page told to stop', async () => {
  _resetForTests();
  const b = board(liveGame(HALF, 4), HALF, []);
  await nightPayload({ at: at(0), deps: b.deps });
  // a phone left open on it all night, asking every 30 seconds for 8 hours
  let quietSeen = 0;
  for (let t = QUIET_MS + 60e3; t < 8 * 3600e3; t += 30e3) { const r = await nightPayload({ at: at(t), deps: b.deps }); if (r.body.quiet) quietSeen++; }
  assert.ok(quietSeen > 900, 'the page is told it is quiet');
  assert.equal(b.wholes(), 1, 'no timed whole re-read once it is quiet');
  const tops = b.calls.newer.length / 2;
  assert.ok(tops <= Math.ceil((8 * 3600e3) / QUIET_TOP_MS) + 40, `top ups: ${tops}`);
  // a play lands: it wakes up
  const made = shot('us', 'p1', '2', true, 4); made.ts = T0 + 8 * 3600e3;
  b.state.lineup.push(made); b.state.game = { ...b.state.game, us: 14 };
  await nightPayload({ at: at(8 * 3600e3 + QUIET_TOP_MS), deps: b.deps });
  const woke = await nightPayload({ at: at(8 * 3600e3 + QUIET_TOP_MS + HOLD_MS + 1000), deps: b.deps });
  assert.equal(woke.body.quiet, false); assert.equal(woke.body.team.us.pts, 14);
});

test('loader: a finished game is read from the board once, ever; later it comes from the site\'s own copy', async () => {
  _resetForTests();
  const f = board(finalGame(), HALF, []);
  const r1 = await nightPayload({ at: at(0), scope: 'half', deps: f.deps });
  assert.equal(r1.body.scope, 'half'); assert.equal(r1.body.game.status, 'final'); assert.equal(r1.body.quiet, false);
  assert.equal(r1.body.hudl.n, 1, 'a finished game carries the Hudl check for its date'); assert.equal(r1.body.hudl.players[0].diffs[0].hudl, 10);
  for (let i = 1; i < 5; i++) await nightPayload({ at: at(i * 60e3), full: i === 3, deps: f.deps });
  assert.equal(f.wholes(), 1, 'looking again, even with Refresh, reads nothing more'); assert.equal(f.calls.newer.length, 0);
  assert.ok(!f.calls.doc.includes('games/g1'), 'a final game comes from the list');
  assert.equal(f.saved.size, 1); assert.equal([...f.saved.values()][0].v, finalVersion(f.state.game));
  // another server copy (nothing in memory): the site's copy, not the board
  _resetForTests();
  const r2 = await nightPayload({ at: at(10 * 60e3), deps: f.deps });
  assert.equal(r2.body.team.us.pts, 12); assert.equal(f.wholes(), 1);
  // the game was reopened or fixed (its board document changed): read once more, and the copy is replaced
  _resetForTests();
  f.state.game = { ...f.state.game, _ut: 222 };
  await nightPayload({ at: at(30 * 60e3), deps: f.deps });
  assert.equal(f.wholes(), 2); assert.equal([...f.saved.values()][0].v, finalVersion(f.state.game));
});

test('loader: a game that was live on this page and is now final is read once more, so the report is the final one', async () => {
  _resetForTests();
  const b = board(liveGame(HALF, 2), HALF, []);
  await nightPayload({ at: at(0), deps: b.deps });
  // the phone locks; the game goes on and is finalized
  const all = HALF.concat(Q3);
  b.state.lineup = all.slice(); b.state.game = finalGame({ us: usPts(all), them: themPts(all) });
  const r = await nightPayload({ at: at(40 * 60e3), full: true, deps: b.deps });
  assert.equal(r.body.game.status, 'final'); assert.equal(r.body.team.us.pts, 18); assert.equal(b.wholes(), 2);
});

test('loader: a failed read is not hammered, and whole reads are capped', async () => {
  _resetForTests();
  const b = board(liveGame(HALF, 2), HALF, []);
  b.state.fail = 'games';
  await assert.rejects(nightPayload({ at: at(0), deps: b.deps }));
  await assert.rejects(nightPayload({ at: at(5e3), deps: b.deps }));
  assert.equal(b.calls.all.filter((p) => p === 'games').length, 1, 'the second ask inside 30 seconds did not read');
  b.state.fail = '';
  assert.equal((await nightPayload({ at: at(40e3), deps: b.deps })).code, 200);
  // looking back through a long list of old games on one server copy stops at the cap
  _resetForTests();
  const many = Array.from({ length: MAX_FULL_PER_HOUR + 2 }, (_, i) => finalGame({ id: 'old' + i, date: '2026-12-0' + (1 + (i % 9)) }));
  const g = board(many[0], HALF, []);
  const all0 = g.deps.abAll;
  g.deps.abAll = async (team, path) => (path === 'games' ? many : all0(team, path));
  let last = null;
  for (let i = 0; i < many.length; i++) last = await nightPayload({ wanted: 'old' + i, at: at(i * 1000), deps: g.deps });
  assert.equal(last.code, 429); assert.equal(last.body.error, 'board_busy');
  assert.equal(g.wholes(), MAX_FULL_PER_HOUR);
});

test('loader: no game, a bad id, the board not set up', async () => {
  _resetForTests();
  const b = board({ id: 'g1', date: '2026-11-01', status: 'upcoming', type: 'game', opponent: 'X' }, [], []);
  b.deps.abAll = async (team, path) => (path === 'games' ? [] : []);
  const none = await nightPayload({ at: at(0), deps: b.deps });
  assert.equal(none.code, 200); assert.equal(none.body.game, null);
  assert.equal((await nightPayload({ wanted: '../x', at: at(0), deps: b.deps })).code, 400);
  assert.equal((await nightPayload({ at: at(0), deps: { ...b.deps, abConfigured: () => false } })).code, 503);
  // an id that isn't on the board: the list is read again once, not on every ask
  _resetForTests();
  let lists = 0;
  const d2 = { ...b.deps, abAll: async (team, path) => { if (path === 'games') lists++; return []; } };
  for (let i = 0; i < 5; i++) await nightPayload({ wanted: 'nosuchgame', at: at(i * 13e3), deps: d2 });
  assert.ok(lists <= 2, `lists read: ${lists}`);
});
