// Offline tests: the timeout board inside Game night (api/_timeoutboard.js). Zero network.
// Made up players and plays only (this repo is public).
import assert from 'node:assert/strict';
import { test } from 'node:test';

process.env.AB_SITE_EMAIL = 'server@example.test';
process.env.AB_SITE_PASSWORD = 'not-a-real-password';
const { timeoutBoard, timeoutsLeft, TO_FULL, TO_SHORT, LATE_MARGIN } = await import('../api/_timeoutboard.js');
const { nightReport } = await import('../api/_gamenight.js');
const { nightPayload, _resetForTests } = await import('../api/_nightload.js');

const T0 = Date.parse('2026-12-28T17:00:00Z');
let ts = T0 - 600e3;
const shot = (side, who, kind, made, period = 1) => ({ id: 'l' + ts, kind: 'shot', side, ...(side === 'us' ? (who ? { pid: who } : {}) : (who ? { onum: who } : {})), shot: kind, made, period, ts: ts++ });
const stat = (side, who, s, period = 1) => ({ id: 'l' + ts, kind: 'stat', side, ...(side === 'us' ? { pid: who } : (who ? { onum: who } : {})), stat: s, period, ts: ts++ });
const foul = (side, who, period = 1) => ({ id: 'l' + ts, kind: 'foul', side, ...(side === 'us' ? { pid: who } : (who ? { onum: who } : {})), period, ts: ts++ });
const sub = (pid, on) => ({ id: 'l' + ts, kind: 'sub', side: 'us', pid, on, ts: ts++, period: 1 });
const timeout = (side, period = 1) => ({ id: 'l' + ts, kind: 'timeout', side, len: 60, period, ts: ts++ });
const hustle = (pid, s, period = 1) => ({ id: 'e' + ts, pid, stat: s, period, ts: ts++ });
const many = (n, f) => Array.from({ length: n }, f);
const PLAYERS = [
  { id: 'p1', name: 'Alex Able', num: '3', active: true }, { id: 'p2', name: 'Ben Baker', num: '12', active: true },
  { id: 'p3', name: 'Cal Cole', num: '20', active: true }, { id: 'p4', name: 'Dan Dorn', num: '22', active: true },
  { id: 'p5', name: 'Eli East', num: '30', active: true }, { id: 'p6', name: 'Gus Gray', num: '44', active: true },
];
const fr = (num, name, pts, ftm, fta) => [num, name, pts, 10, 20, 2, 6, ftm, fta, 2, 8, 5, 3, 1, 6, 8, 4, 4, {}];
const FILM = { slug: 'test-high', team: 'Test High', games: [{}, {}, {}, {}], players: [fr('5', 'Tom Top', 72, 20, 24), fr('11', 'Sam Shaky', 40, 4, 12)],
  deep: { rot: [['5', 'Tom Top', [80, 80, 80, 90], 4, 4, 4], ['11', 'Sam Shaky', [70, 70, 70, 80], 4, 4, 4]] } };
const TEAM = { goal: 68, name: 'Aces' };
const pts = (docs, side) => docs.filter((l) => l.kind === 'shot' && l.side === side && l.made).reduce((a, l) => a + (l.shot === '3' ? 3 : l.shot === 'ft' ? 1 : 2), 0);

// first quarter, then a timeout, then they go on a run in the second
const Q1 = [sub('p1', true), sub('p2', true), sub('p3', true), sub('p4', true), sub('p5', true),
  ...many(5, () => shot('us', 'p1', '2', true)), ...many(4, () => shot('them', '5', '2', true)), foul('us', 'p4'), foul('us', 'p4')];
const BREAK = [timeout('them', 2)];
const Q2 = [shot('us', 'p2', '2', true, 2), ...many(3, () => shot('them', '5', '3', true, 2)), shot('them', null, '2', true, 2),
  ...many(5, () => stat('them', null, 'oreb', 2)), ...many(5, () => shot('them', null, '2', false, 2)), ...many(2, () => stat('us', 'p2', 'to', 2)), sub('p5', false), sub('p6', true)];
const HUSTLE = [...many(6, () => hustle('p3', 'dreb')), ...many(4, () => hustle('p4', 'defl', 2))];
const gameOf = (docs, period, extra = {}) => ({ id: 'g1', status: 'live', type: 'game', opponent: 'Test High', date: '2026-12-28', period, goal: 68, source: 'live', arrow: 'us',
  us: pts(docs, 'us'), them: pts(docs, 'them'), pfouls: { p4: 2 }, ofouls: {}, oncourt: { p1: true, p2: true, p3: true, p4: true, p5: false, p6: true }, tf: { us: { q1: 2, q2: 1 }, them: { q2: 4 } }, ...extra });
const boardOf = (docs, period, extra = {}, ev = HUSTLE, nowMs = T0) => {
  const game = gameOf(docs, period, extra);
  const rep = nightReport({ game, lineup: docs, events: ev, players: PLAYERS, team: TEAM, film: FILM });
  return timeoutBoard({ game, lineup: docs, events: ev, players: PLAYERS, team: TEAM, rep, nowMs });
};

test('the stretch: since the last timeout on the board, with the run and who did it', () => {
  const all = Q1.concat(BREAK, Q2);
  const b = boardOf(all, 2);
  assert.equal(b.us, 12); assert.equal(b.them, 19); assert.equal(b.margin, -7); assert.equal(b.arrow, 'us');
  assert.deepEqual([b.stretch.since, b.stretch.label, b.stretch.us, b.stretch.them], ['timeout', 'Since the last timeout', 2, 11]);
  assert.deepEqual(b.stretch.run, { side: 'them', pts: 11 }, 'they have scored the last 11');
  assert.deepEqual(b.stretch.theirs, { num: '5', name: 'Tom Top', pts: 9 });
  assert.equal(b.stretch.ours, null, 'nobody of ours has 4 in the stretch');
});

test('no timeout logged tonight (the managers often don\'t tap them): the quarter being played', () => {
  const all = Q1.concat(Q2);
  const b = boardOf(all, 2);
  assert.deepEqual([b.stretch.since, b.stretch.label, b.stretch.us, b.stretch.them], ['quarter', '2nd quarter so far', 2, 11]);
  assert.equal(b.timeouts.used, 0);
  const q1 = boardOf(Q1, 1);
  assert.deepEqual([q1.stretch.label, q1.stretch.us, q1.stretch.them, q1.stretch.run], ['1st quarter so far', 10, 8, { side: 'them', pts: 8 }]);
  assert.deepEqual(q1.stretch.ours, { num: '3', name: 'Alex Able', pts: 10 });
});

test('do this: this quarter\'s numbers first, then the whole game, then what is working', () => {
  const b = boardOf(Q1.concat(BREAK, Q2), 2);
  assert.equal(b.doThis.span, 'This quarter'); assert.equal(b.doThis.t, 'Slow down #5 Tom Top');
  assert.match(b.doThis.d, /9 of their 11 points\. He has 3 of their 3 threes/, 'this quarter\'s numbers, not the whole game\'s');
  // a clean quarter after a rough first half: the whole game's line
  const rough = [...many(9, () => stat('us', 'p2', 'to', 1)), ...many(4, () => shot('us', 'p1', '2', true, 1)), ...many(3, () => shot('them', '5', '2', true, 1)), shot('us', 'p1', '2', true, 2)];
  const w = boardOf(rough, 2);
  assert.equal(w.doThis.span, 'Tonight'); assert.equal(w.doThis.t, 'Take care of the ball');
  // nothing wrong anywhere: no "do this", the best thing going instead
  const fine = [...many(6, () => shot('us', 'p1', '2', true, 1)), ...many(6, () => stat('us', 'p2', 'ast', 1)), shot('them', '5', '2', true, 1), ...many(14, () => shot('them', '5', '2', false, 1))];
  const f = boardOf(fine, 1);
  assert.equal(f.doThis, null); assert.ok(f.keep && f.keep.t);
});

test('our five on the floor: points, fouls, energy and plus/minus; no rest clock', () => {
  const b = boardOf(Q1.concat(BREAK, Q2), 2);
  assert.deepEqual(b.floor.map((p) => p.num), ['3', '12', '20', '22', '44'], 'the five on the floor now, by number (p5 came out)');
  const by = Object.fromEntries(b.floor.map((p) => [p.num, p]));
  assert.deepEqual([by['3'].pts, by['22'].pf, by['20'].energy, by['22'].energy], [10, 2, 6, 4]);
  assert.equal(by['3'].pm, -7, 'on for everything'); assert.equal(by['44'].pm, 0, 'came in after the last basket');
  assert.deepEqual(Object.keys(b.floor[0]).sort(), ['energy', 'name', 'num', 'pf', 'pm', 'pts']);
  assert.deepEqual(boardOf(Q1, 1, { oncourt: null }).floor, [], 'nobody subbed in on the board: no five to show');
});

test('timeouts left, the clock of a timeout in progress, fouls to give', () => {
  assert.deepEqual(timeoutsLeft({ period: 2, to: { us: { full: 1, short: 1 }, them: { full: 3, short: 2 } } }), { us: { full: TO_FULL - 1, short: TO_SHORT - 1 }, them: { full: 0, short: 0 }, used: 7 });
  assert.equal(timeoutsLeft({ period: 5 }).us.full, TO_FULL + 1, 'one more full timeout in overtime');
  const b = boardOf(Q1.concat(BREAK, Q2), 2, { tot: { side: 'them', len: 60, at: T0 - 15e3 } });
  assert.deepEqual(b.clock, { side: 'them', len: 60, at: T0 - 15e3 });
  assert.equal(boardOf(Q1, 1, { tot: { side: 'us', len: 60, at: T0 - 300e3 } }).clock, null, 'a timeout from five minutes ago is over');
  assert.deepEqual([b.bonus.us.n, b.bonus.us.toGive, b.bonus.them.n, b.bonus.them.next], [1, 3, 4, 'two shots']);
  // while a timeout is running, the stretch runs up to the timeout before it
  const running = timeout('us', 2); running.ts += 5000;     // called five seconds after the last play
  const two = Q1.concat(BREAK, Q2, [running]);
  const now = boardOf(two, 2, { tot: { side: 'us', len: 60, at: running.ts } }, HUSTLE, running.ts + 10e3);
  assert.equal(now.clock.side, 'us');
  assert.deepEqual([now.stretch.since, now.stretch.us, now.stretch.them], ['timeout', 2, 11]);
});

test(`who to foul shows only late and close (4th quarter or overtime, within ${LATE_MARGIN})`, () => {
  const all = Q1.concat(BREAK, Q2);
  assert.equal(boardOf(all, 2).late, null, 'not in the 2nd quarter');
  const late = boardOf(all, 4);
  assert.deepEqual(late.late, { foul: [{ num: '11', name: 'Sam Shaky', pct: 33 }], never: [{ num: '5', name: 'Tom Top', pct: 83 }] });
  assert.equal(boardOf(all, 4, { us: 40, them: 60 }).late, null, 'not in a 20 point game');
  assert.deepEqual(late.hot, { num: '5', name: 'Tom Top', pts: 17, threes: 3 });
});

test('a finished game: the last quarter, no clock, no fouls to give', () => {
  const b = boardOf(Q1.concat(Q2), 2, { status: 'final', tot: { side: 'us', len: 60, at: T0 - 5e3 } });
  assert.equal(b.clock, null); assert.equal(b.bonus, null); assert.equal(b.late, null);
  assert.equal(b.stretch.label, '2nd quarter');
});

test('the loader sends the timeout board with a game that has started, never with one that has not', async () => {
  const mk = (game, lineup) => ({
    abConfigured: () => true,
    abAll: async (team, path) => (path === 'games' ? [game] : path === 'players' ? PLAYERS : path.endsWith('/lineup') ? lineup : path.endsWith('/events') ? HUSTLE : []),
    abDoc: async (team, path) => (path === '' ? TEAM : path === `games/${game.id}` ? game : null),
    abNewer: async () => [], fsGet: async (path) => (path.endsWith('_boxscores') ? { json: JSON.stringify({ teams: [FILM] }) } : null), fsPatch: async () => ({}),
  });
  const all = Q1.concat(BREAK, Q2);
  _resetForTests();
  const live = await nightPayload({ at: new Date(T0), deps: mk(gameOf(all, 2), all) });
  assert.equal(live.body.timeout.stretch.them, 11); assert.equal(live.body.timeout.floor.length, 5);
  _resetForTests();
  const half = await nightPayload({ at: new Date(T0), scope: 'half', deps: mk(gameOf(all, 3), all) });
  assert.equal(half.body.scope, 'half'); assert.equal(half.body.timeout.us, 12, 'the timeout board is always the whole game');
  _resetForTests();
  const up = await nightPayload({ at: new Date(T0), deps: mk({ ...gameOf([], 1), status: 'upcoming', us: null, them: null }, []) });
  assert.equal(up.body.timeout, null);
});
