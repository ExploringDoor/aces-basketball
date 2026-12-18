// Offline tests for the Alumni Tracker's server update (api/tracker-sync.js, api/_trackersync.js,
// api/_tracker.js) and its public read (api/tracker.js). College pages are small made up copies
// of the two Sidearm page styles; nothing leaves the process.
// Run: npm test   (or: node tests/tracker.test.mjs)
import assert from 'node:assert/strict';
import * as fake from './_fake.js';
import * as T from '../api/_tracker.js';
import { syncTracker, planRun, readyAt, tipoffMs } from '../api/_trackersync.js';
import { run as syncRun } from '../api/tracker-sync.js';
import trackerApi from '../api/tracker.js';

fake.install();
let pass = 0, fail = 0;
function test(name, fn) {
  return Promise.resolve().then(() => { fake.reset(); return fn(); }).then(() => fake.assertClean()).then(
    () => { pass++; console.log('  ✓', name); },
    (e) => { fail++; console.log('  ✗', name, '\n       ', String(e && e.stack || e).split("\n").slice(0, 12).join('\n        ')); });
}
function mockRes() {
  const r = { statusCode: 200, body: null, headers: {} };
  r.status = (c) => { r.statusCode = c; return r; };
  r.json = (j) => { r.body = j; return r; };
  r.setHeader = (k, v) => { r.headers[k.toLowerCase()] = v; return r; };
  return r;
}

// ── page builders ────────────────────────────────────────────────────────
const PAD = `<!-- ${'x'.repeat(3200)} -->`;
const MONTH = ['', 'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const SHORT = ['', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** games: [{ date, time, opp, site, res ('W, 92-66' | 'Final' | ''), wl, box }] */
function classicSchedulePage(games) {
  const li = games.map((g) => {
    const [y, m, d] = g.date.split('-').map(Number);
    const side = { H: 'home', A: 'away', N: 'neutral' }[g.site || 'H'];
    const state = g.wl ? `${g.wl} sidearm-schedule-game-completed` : ' sidearm-schedule-game-upcoming';
    const box = g.box ? `<ul class="noprint"><li class="sidearm-schedule-game-links-boxscore"><a href="${g.box}" aria-label="Box score of Men's Basketball vs ${g.opp} on ${MONTH[m]} ${d}, ${y} at ${g.time || '7:00 PM'}">Box Score</a></li></ul>` : '';
    return `<li class="sidearm-schedule-game sidearm-schedule-${side}-game upcoming-game ${state}" data-game-id="1">
      <div class="sidearm-schedule-game-opponent-date flex-item-1"><span>${SHORT[m]} ${d} (Sat)</span><span>${g.time || '7:00 PM'}</span></div>
      <div class="sidearm-schedule-game-opponent-name"><a href="https://opp.test/">${g.opp}</a></div>
      <div class="sidearm-schedule-game-result text-italic"><span></span><span>${g.res || ''}</span></div>
      <div class="sidearm-schedule-game-links">${box}</div></li>`;
  }).join('\n');
  return `<html><body><ul>${li}</ul>${PAD}</body></html>`;
}
const row = (num, name, l) => `<tr><td class="hide-on-medium-down">${num}</td><td><a href="/roster/x">${name}</a></td><td>*</td>
  <td data-label="MIN">${l.min}</td><td data-label="FG">${l.fg}</td><td data-label="3PT">${l.tp}</td><td data-label="FT">${l.ft}</td>
  <td data-label="ORB-DRB">0-0</td><td data-label="REB">${l.reb}</td><td data-label="PF">1</td><td data-label="A">${l.ast}</td>
  <td data-label="TO">0</td><td data-label="BLK">${l.blk}</td><td data-label="STL">${l.stl}</td><td data-label="PTS">${l.pts}</td></tr>`;
const L = (o = {}) => ({ min: 20, fg: '3-6', tp: '1-2', ft: '0-0', reb: 3, ast: 2, stl: 1, blk: 0, pts: 7, ...o });
const bench = (n, start = 30) => Array.from({ length: n }, (_, i) => [String(start + i), `Player${i}, Some`, L({ pts: i })]);
/** teams: [{ name, score, halves: [a, b, ot...], rows: [[num, 'Last, First', line]] }] */
function classicBoxPage(teams, { perHalf = false } = {}) {
  const nper = teams[0].halves.length;
  const head = ['Team', ...Array.from({ length: nper }, (_, i) => (i < 2 ? String(i + 1) : i === 2 ? 'OT' : `${i - 1}OT`)), 'Total F', 'Records'];
  const period = `<table><caption>Team Score By Half</caption><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr>` +
    teams.map((t, i) => `<tr><td>${i ? 'Winner ' : ''}${t.name}</td>${t.halves.map((x) => `<td>${x}</td>`).join('')}<td>${t.score}</td><td>1-1</td></tr>`).join('') + '</table>';
  const table = (t, score) => `<table><caption>${t.name} ${score}</caption><thead><tr><th>##</th><th>Player</th><th>GS</th><th>MIN</th><th>FG</th><th>3PT</th><th>FT</th><th>ORB-DRB</th><th>REB</th><th>PF</th><th>A</th><th>TO</th><th>BLK</th><th>STL</th><th>PTS</th></tr></thead><tbody>` +
    t.rows.map((r) => row(...r)).join('') + `<tr><td></td><td>Totals</td><td data-label="PTS">${score}</td></tr></tbody></table>`;
  const halves = perHalf ? teams.map((t) => table({ ...t, rows: t.rows.map(([n, nm]) => [n, nm, L({ pts: 99 })]) }, t.halves[0])).join('') : '';
  return `<html><body>${period}${teams.map((t) => table(t, t.score)).join('')}${halves}${PAD}</body></html>`;
}
function classicStatsPage(rows) {
  const tr = (r) => `<tr><td>${r.num}</td><td class="text-no-wrap"><a role="button" data-player-id="1">${r.name}</a></td>
    <td data-label="GP">${r.gp}</td><td data-label="GS">${r.gs}</td><td data-label="MIN">${r.min}</td><td data-label="MIN/G">1</td>
    <td data-label="FGM">${r.fgm}</td><td data-label="FGA">${r.fga}</td><td data-label="FG%">.5</td><td data-label="3PT">${r.tpm}</td><td data-label="3PTA">${r.tpa}</td>
    <td data-label="FT">${r.ftm}</td><td data-label="FTA">${r.fta}</td><td data-label="PTS">${r.pts}</td><td data-label="REB">${r.reb}</td>
    <td data-label="AST">${r.ast}</td><td data-label="STL">${r.stl}</td><td data-label="BLK">${r.blk}</td></tr>`;
  return `<html><body><table><caption>Overall Individual Statistics</caption>${rows.map(tr).join('')}</table>${PAD}</body></html>`;
}
// Nuxt pages carry their data as a flat "devalue" array where every value is an index.
function devalue(root) {
  const arr = [];
  const enc = (v) => {
    const i = arr.length; arr.push(null);
    if (Array.isArray(v)) arr[i] = v.map(enc);
    else if (v && typeof v === 'object') { const o = {}; for (const [k, x] of Object.entries(v)) o[k] = enc(x); arr[i] = o; }
    else arr[i] = v;
    return i;
  };
  enc(root);
  return `<html><body><script type="application/json" id="__NUXT_DATA__" data-ssr="true">${JSON.stringify(arr)}</script>${PAD}</body></html>`;
}
const STATS = (o) => ({ gp: 8, gs: 8, min: 229, pts: 85, reb: 21, ast: 30, stl: 9, blk: 1, fgm: 32, fga: 66, tpm: 6, tpa: 23, ftm: 15, fta: 25, ...o });

// ── a small tracker ──────────────────────────────────────────────────────
const SCR = 'https://scr.test/sports/mens-basketball/schedule';
const PSU = 'https://psu.test/sports/mbkb/2026-27/schedule';
const SCR_STATS = 'https://scr.test/sports/mens-basketball/stats/2026-27';
const BOX1 = 'https://scr.test/sports/mens-basketball/stats/2026-27/kings/boxscore/6884';
const done1 = { date: '2026-11-07', opp: 'Widener', site: 'A', result: 'W 70-60', box: L(), url: 'https://scr.test/b/1' };
function tracker() {
  return {
    'ben-robinson': {
      name: 'Ben Robinson', hs: 'Lower Merion', college: 'Scranton', division: 'D3', cls: 'Sr.', num: '10',
      schedule_url: SCR, stats_url: SCR_STATS, stats_asof: '2026-12-10', ...STATS({ gp: 7, pts: 69 }), grad: 2023, photo: '/players/thumbs/x.jpg',
      games: [done1, { date: '2026-12-13', opp: "King's", site: 'H', time: '3:00 PM' }, { date: '2026-12-20', opp: 'Drew', site: 'A', time: '7:00 PM' }],
    },
    'austin-mccaughan': {
      name: 'Austin McCaughan', hs: 'Radnor', college: 'Penn State Brandywine', division: 'USCAA', cls: 'Fr.', num: '21',
      schedule_url: 'https://psu.test/sports/mbkb/2026-27/schedule', stats_url: 'https://psu.test/sports/mbkb/2026-27/teams/x', stats_asof: '2026-12-08',
      ...STATS({ gp: 0, gs: 0, min: 0, pts: 0, reb: 0, ast: 0, stl: 0, blk: 0, fgm: 0, fga: 0, tpm: 0, tpa: 0, ftm: 0, fta: 0 }), grad: 2026,
      games: [{ date: '2026-12-09', opp: 'Ursinus', site: 'H', time: '7:00 PM' }],
    },
  };
}
const AT = new Date('2026-12-14T15:00:00Z');   // 10 AM Eastern the next day
const seedTracker = (data = tracker()) => fake.seed(T.TRACKER_PATH, { site: 'aces', json: JSON.stringify(data), updated_at: '2026-12-13T00:00:00Z' });
const stored = () => JSON.parse(fake.doc(T.TRACKER_PATH).json);
const status = () => fake.doc(T.SYNC_PATH);
const st0 = status;
function pages(map) {
  const calls = [];
  const fetchPage = async (url) => { calls.push(url); const v = typeof map[url] === 'function' ? map[url]() : map[url]; return v == null ? { status: 404, text: '' } : (typeof v === 'string' ? { status: 200, text: v } : v); };
  return { fetchPage, calls };
}
const scrSchedule = (extra = []) => classicSchedulePage([
  { date: '2026-11-07', opp: 'Widener', site: 'A', res: 'W, 70-60', wl: 'W', box: '/b/1' },
  { date: '2026-12-13', opp: "King's College", site: 'H', time: '3:00 PM', res: 'W, 92-66', wl: 'W', box: '/sports/mens-basketball/stats/2026-27/kings/boxscore/6884' },
  ...extra,
  { date: '2026-12-20', opp: 'Drew', site: 'A' },
]);
const robinson = L({ min: 29, fg: '6-9', tp: '1-3', ft: '3-5', reb: 3, ast: 6, stl: 0, blk: 0, pts: 16 });
const kingsBox = (me = [['10', 'Robinson, Ben', robinson]]) => classicBoxPage([
  { name: "King's (PA)", score: 66, halves: [31, 35], rows: bench(9, 1) },
  { name: 'Scranton', score: 92, halves: [45, 47], rows: [...me, ...bench(8)] },
], { perHalf: true });
const go = (o = {}) => syncTracker({ at: AT, pauseMs: 0, budgetMs: 60000, ...o });

console.log('\nalumni tracker: reading college pages');
await test('classic schedule: date, side, result, box link, other teams\' games, "Final"', () => {
  const html = classicSchedulePage([
    { date: '2026-12-13', opp: "King's College", site: 'H', res: 'W, 92-66', wl: 'W', box: '/sports/mens-basketball/stats/2026-27/kings/boxscore/6884' },
    { date: '2027-01-09', opp: 'Sarah Lawrence v Regis (MA)', site: 'N', res: '' },
    { date: '2027-01-10', opp: 'Hood', site: 'A', res: 'Final', wl: 'L', box: '/sports/mens-basketball/stats/2026-27/hood/boxscore/7' },
    { date: '2027-01-12', opp: 'Drew', site: 'A' },
  ]);
  const s = T.parseSchedule(html, SCR, 2026);
  assert.equal(s.kind, 'classic');
  const [a, b, c, d] = s.rows;
  assert.deepEqual([a.date, a.site, a.wl, a.a, a.b, a.box], ['2026-12-13', 'H', 'W', 92, 66, BOX1]);
  assert.equal(b.other, true);
  assert.deepEqual([c.date, c.wl, c.a, c.box], ['2027-01-10', 'L', null, 'https://scr.test/sports/mens-basketball/stats/2026-27/hood/boxscore/7']);
  assert.deepEqual([d.wl, d.box, d.time], ['', '', '7:00 PM']);
});
await test('results: our score first, OT, double OT, winner listed first', () => {
  assert.deepEqual(T.parseResultText('L, 85-87 (3 OT)'), { wl: 'L', a: 85, b: 87, ot: 3 });
  assert.equal(T.resultString('L', 74, 73, 1), 'L 73-74 OT');
  assert.equal(T.resultString('W', 66, 92, 0), 'W 92-66');
  assert.equal(T.resultString('W', 81, 76, 2), 'W 81-76 2OT');
  assert.equal(T.resultString('W', 70, 70, 0), '');
});
await test('classic box: the full game table, not the per half copies; OT from the score table', () => {
  const html = classicBoxPage([
    { name: "King's (PA)", score: 70, halves: [31, 30, 9], rows: bench(6, 1) },
    { name: 'Scranton', score: 75, halves: [35, 26, 14], rows: [['10', 'Robinson, Ben', robinson], ...bench(6)] },
  ], { perHalf: true });
  const b = T.parseBox(html);
  assert.equal(b.kind, 'classic'); assert.equal(b.periods, 3); assert.equal(b.teams.length, 2);
  const team = T.ourTeam(b, 75, { name: 'Ben Robinson', num: '10' });
  assert.equal(team.name, 'Scranton');
  assert.deepEqual(T.findPlayer(team.rows, { name: 'Ben Robinson', num: '10' }).row.line, robinson);
});
await test('finding him: same last names, jersey numbers, suffixes, nicknames', () => {
  const rows = [{ name: 'Robinson, Jayden', num: '23' }, { name: 'Robinson, Ben', num: '10' }, { name: 'Pendergrass III, Teddy', num: '10' }, { name: 'SEIDMAN,GOOGIE', num: '2' }];
  assert.equal(T.findPlayer(rows, { name: 'Ben Robinson', num: '10' }).row.name, 'Robinson, Ben');
  assert.equal(T.findPlayer(rows, { name: 'Jayden Robinson', num: '' }).row.name, 'Robinson, Jayden');
  assert.equal(T.findPlayer(rows, { name: 'Teddy Pendergrass III', num: '10' }).row.num, '10');
  assert.equal(T.findPlayer(rows, { name: 'Googie Seidman', num: '2' }).row.num, '2');
  assert.equal(T.findPlayer([{ name: 'Robinson, Marcus', num: '10' }], { name: 'Ben Robinson', num: '10' }).why, 'unsure', 'his number on a Marcus is not him');
  assert.equal(T.findPlayer(rows, { name: 'Sam Brown', num: '11' }).why, 'not_listed');
});
await test('Nuxt pages: schedule, box score (tenant team, OT), season stats (overall, not conference)', () => {
  const sched = devalue({ data: { games: [
    { id: 21882, date: '2026-12-12T13:00:00', time: '1:00 PM', location_indicator: 'A', opponent: { title: 'LIU' }, game_state_display: 'GAMECOMPLETE',
      result: { status: 'L', team_score: '83', opponent_score: '84', boxscore: { url: '/sports/mens-basketball/stats/2026-27/liu/boxscore/21882' } } },
    { id: 21890, date: '2026-12-20T14:00:00', time: '2 PM', location_indicator: 'H', opponent: { title: 'Drexel' }, result: null },
  ] } });
  const s = T.parseSchedule(sched, 'https://pu.test/sports/mens-basketball/schedule', 2026);
  assert.equal(s.kind, 'nuxt');
  const liu = s.rows.find((r) => r.opp === 'LIU');
  assert.deepEqual([liu.date, liu.site, liu.wl, liu.a, liu.b, liu.box], ['2026-12-12', 'A', 'L', 83, 84, 'https://pu.test/sports/mens-basketball/stats/2026-27/liu/boxscore/21882']);
  assert.equal(s.rows.find((r) => r.opp === 'Drexel').wl, '');
  const st = (o) => ({ minutesPlayed: '38', totalFieldGoalsMade: '11', totalFieldGoalsAttempted: '17', threePointFieldGoalsMade: '2', threePointFieldGoalsAttempted: '5', freeThrowsMade: '10', freeThrowsAttempted: '13', totalRebounds: '8', assists: '3', steals: '0', blockedShots: '0', totalPointsScored: '34', ...o });
  const box = devalue({ teams: [
    { name: 'LIU', isTenantTeam: false, scoreSummary: { score: '84', periodSummaries: [{}, {}, {}] }, players: [{ name: 'Hicke, Sam', uniform: '33', gamePlayed: '1', stats: st() }] },
    { name: 'Princeton', isTenantTeam: true, scoreSummary: { score: '83', periodSummaries: [{}, {}, {}] }, players: [{ name: 'Hicke, Jackson', uniform: '33', gamePlayed: '1', stats: st() }, { name: 'Mueller, Cooper', uniform: '66', gamePlayed: '0', stats: st({ minutesPlayed: '0' }) }] },
  ] });
  const b = T.parseBox(box);
  assert.equal(b.kind, 'nuxt'); assert.equal(b.periods, 3);
  const team = T.ourTeam(b, null, { name: 'Jackson Hicke', num: '33' });
  assert.equal(team.name, 'Princeton');
  assert.deepEqual(T.findPlayer(team.rows, { name: 'Jackson Hicke', num: '33' }).row.line, { min: 38, fg: '11-17', tp: '2-5', ft: '10-13', reb: 8, ast: 3, stl: 0, blk: 0, pts: 34 });
  assert.equal(T.findPlayer(team.rows, { name: 'Cooper Mueller', num: '66' }).row.played, false);
  const stats = devalue({ overall: [{ playerName: 'Hicke, Jackson', playerUniform: '33', gamesPlayed: '13', gamesStarted: '13', minutesPlayed: '400', points: '250', rebounds: '60', assists: '30', steals: '9', blocks: '4', fieldGoals: '90', fieldGoalsAttempted: '180', threePointFieldGoals: '20', threePointFieldGoalsAttempted: '60', freeThrows: '50', freeThrowsAttempted: '60' }],
    conference: [{ playerName: 'Hicke, Jackson', playerUniform: '33', gamesPlayed: '2', gamesStarted: '2', minutesPlayed: '70', points: '40', rebounds: '9', assists: '5', steals: '1', blocks: '0', fieldGoals: '15', fieldGoalsAttempted: '30', threePointFieldGoals: '3', threePointFieldGoalsAttempted: '9', freeThrows: '7', freeThrowsAttempted: '8' }] });
  assert.deepEqual(T.seasonLine(stats, { name: 'Jackson Hicke', num: '33' }), { gp: 13, gs: 13, min: 400, pts: 250, reb: 60, ast: 30, stl: 9, blk: 4, fgm: 90, fga: 180, tpm: 20, tpa: 60, ftm: 50, fta: 60 });
});
await test('classic season stats: overall table (most games) wins over the conference table', () => {
  const html = classicStatsPage([{ num: '10', name: 'Robinson, Ben', ...STATS() }, { num: '10', name: 'Robinson, Ben', ...STATS({ gp: 4, pts: 50 }) }, { num: '3', name: 'Carr, Brendan', ...STATS({ gp: 9 }) }]);
  assert.deepEqual(T.seasonLine(html, { name: 'Ben Robinson', num: '10' }), STATS());
});
await test('the save guard: fills are fine, anything else is refused', () => {
  const a = tracker(), b = JSON.parse(JSON.stringify(a));
  b['ben-robinson'].games[1] = { date: '2026-12-13', opp: "King's", site: 'H', result: 'W 92-66', box: robinson, url: BOX1 };
  b['ben-robinson'].pts = 85;
  assert.equal(T.unsafeChange(a, b), '');
  const c = JSON.parse(JSON.stringify(a)); c['ben-robinson'].games[0].box.pts = 30;
  assert.match(T.unsafeChange(a, c), /finished_game_changed/);
  const d = JSON.parse(JSON.stringify(a)); d['ben-robinson'].games.pop();
  assert.match(T.unsafeChange(a, d), /games_dropped/);
  const e = JSON.parse(JSON.stringify(a)); delete e['austin-mccaughan'];
  assert.match(T.unsafeChange(a, e), /players_changed/);
  const f = JSON.parse(JSON.stringify(a)); f['ben-robinson'].photo = '';
  assert.match(T.unsafeChange(a, f), /field_changed/);
  const g = JSON.parse(JSON.stringify(a)); g['ben-robinson'].games.push({ date: '2026-12-22', opp: 'Consolation Game', site: 'N', time: '1:00 PM' });
  const h = JSON.parse(JSON.stringify(g)); h['ben-robinson'].games.pop();
  assert.equal(T.unsafeChange(g, h), '', 'an unplayed placeholder may go');
});
await test('timing: tip off + 3 hours; TBA waits for the next day', () => {
  assert.equal(new Date(readyAt({ date: '2026-12-13', time: '3:00 PM' })).toISOString(), '2026-12-13T23:00:00.000Z');
  assert.equal(new Date(readyAt({ date: '2026-12-13', time: 'TBA' })).toISOString(), '2026-12-14T06:00:00.000Z');
  assert.equal(tipoffMs('2026-12-13', 'Noon'), Date.parse('2026-12-13T17:00:00Z'));
});

console.log('\nalumni tracker: the server update');
await test('fills a finished game, refreshes his season line, saves, plans the next look', async () => {
  seedTracker();
  const { fetchPage, calls } = pages({ [SCR]: scrSchedule(), [BOX1]: kingsBox(), [SCR_STATS]: classicStatsPage([{ num: '10', name: 'Robinson, Ben', ...STATS() }]) });
  const r = await go({ fetchPage });
  assert.equal(r.ok, true); assert.equal(r.saved, true); assert.equal(r.added, 1);
  assert.deepEqual(calls, [SCR, BOX1, SCR_STATS, PSU], 'one schedule, one box, one stats page, then the once a day look at the Presto college');
  assert.deepEqual(JSON.parse(st0().hosts_json)['psu.test'].probe, true);
  const p = stored()['ben-robinson'];
  assert.deepEqual(p.games[1], { date: '2026-12-13', opp: "King's", site: 'H', result: 'W 92-66', box: robinson, url: BOX1 });
  assert.deepEqual(p.games[0], done1);
  assert.equal(p.pts, 85); assert.equal(p.gp, 8); assert.equal(p.stats_asof, '2026-12-14'); assert.equal(p.photo, '/players/thumbs/x.jpg');
  const st = status();
  assert.equal(st.lease_until, '');
  assert.match(JSON.parse(st.changes_json)[0].text, /^Ben Robinson \(Scranton\) W 92-66 vs King's: 16 pts, 3 reb, 6 ast$/);
  assert.ok(Date.parse(st.next_check_at) > AT.getTime());
  assert.deepEqual(r.not_supported, ['Penn State Brandywine']);
});
await test('two of our players at one college: one box score fills both', async () => {
  const d = tracker();
  d['carr-brendan'] = { ...JSON.parse(JSON.stringify(d['ben-robinson'])), name: 'Brendan Carr', num: '3', photo: undefined };
  delete d['carr-brendan'].photo;
  seedTracker(d);
  const carr = L({ fg: '9-15', tp: '2-5', ft: '2-2', pts: 22, reb: 9 });
  const r = await go(pages({ [SCR]: scrSchedule(), [BOX1]: kingsBox([['10', 'Robinson, Ben', robinson], ['3', 'Carr, Brendan', carr]]),
    [SCR_STATS]: classicStatsPage([{ num: '10', name: 'Robinson, Ben', ...STATS() }, { num: '3', name: 'Carr, Brendan', ...STATS({ fgm: 48, fga: 90, tpm: 9, tpa: 25, pts: 120 }) }]) }));
  assert.equal(r.added, 2);
  assert.deepEqual(stored()['carr-brendan'].games[1].box, carr);
  assert.deepEqual(stored()['ben-robinson'].games[1].box, robinson);
  assert.equal(stored()['carr-brendan'].pts, 120);
});
await test('a second run with nothing due reads the status doc and stops', async () => {
  seedTracker();
  const P = { [SCR]: scrSchedule(), [BOX1]: kingsBox(), [SCR_STATS]: classicStatsPage([{ num: '10', name: 'Robinson, Ben', ...STATS() }]) };
  await go(pages(P));
  const before = fake.state.log.length;
  const { fetchPage, calls } = pages(P);
  const r = await go({ fetchPage, at: new Date(AT.getTime() + 20 * 60000) });
  assert.equal(r.skipped, 'nothing_due');
  assert.equal(calls.length, 0);
  assert.equal(fake.state.log.length - before, 1, 'one Firestore read');
});
await test('a player not in his team\'s box score did not play; no stats page for that', async () => {
  seedTracker();
  fake.seed(T.SYNC_PATH, { site: 'aces', probe_at: AT.toISOString() });
  const { fetchPage, calls } = pages({ [SCR]: scrSchedule(), [BOX1]: kingsBox([]) });
  await go({ fetchPage });
  assert.deepEqual(stored()['ben-robinson'].games[1].box, { dnp: true });
  assert.deepEqual(calls, [SCR, BOX1], 'no stats page, and the Presto look already done today');
});
await test('schedule says only "Final": the score comes from the box score, ours first', async () => {
  seedTracker();
  const html = classicSchedulePage([
    { date: '2026-12-13', opp: "King's College", site: 'H', res: 'Final', wl: 'L', box: '/sports/mens-basketball/stats/2026-27/kings/boxscore/6884' },
  ]);
  const box = classicBoxPage([{ name: "King's (PA)", score: 80, halves: [40, 40], rows: bench(6, 1) }, { name: 'Scranton', score: 77, halves: [37, 40], rows: [['10', 'Robinson, Ben', robinson], ...bench(6)] }]);
  await go(pages({ [SCR]: html, [BOX1]: box, [SCR_STATS]: classicStatsPage([{ num: '10', name: 'Robinson, Ben', ...STATS() }]) }));
  assert.equal(stored()['ben-robinson'].games[1].result, 'L 77-80');
});
await test('a blocked college page changes nothing and waits 30 minutes before trying again', async () => {
  seedTracker();
  const P = { [SCR]: { status: 403, text: 'Forbidden' } };
  const r = await go(pages(P));
  assert.equal(r.saved, false);
  assert.deepEqual(stored(), tracker());
  const again = pages(P);
  await go({ fetchPage: again.fetchPage, force: true, at: new Date(AT.getTime() + 10 * 60000) });
  assert.equal(again.calls.length, 0, 'too soon');
  const later = pages(P);
  await go({ fetchPage: later.fetchPage, force: true, at: new Date(AT.getTime() + 31 * 60000) });
  assert.deepEqual(later.calls, [SCR]);
});
await test('a hand edit made while it ran is never written over', async () => {
  seedTracker();
  const P = {
    [SCR]: () => { const d = tracker(); d['ben-robinson'].cls = 'Gr.'; seedTracker(d); return scrSchedule(); },
    [BOX1]: kingsBox(), [SCR_STATS]: classicStatsPage([{ num: '10', name: 'Robinson, Ben', ...STATS() }]),
  };
  const r = await go(pages(P));
  assert.match(r.error, /save_conflict/);
  assert.equal(stored()['ben-robinson'].cls, 'Gr.');
  assert.equal(stored()['ben-robinson'].games[1].result, undefined);
  assert.ok(Date.parse(status().next_check_at) <= AT.getTime() + 21 * 60000, 'tries again soon');
});
await test('two runs at once: the second sees the lease and stops', async () => {
  seedTracker();
  fake.seed(T.SYNC_PATH, { site: 'aces', lease_until: new Date(AT.getTime() + 60000).toISOString() });
  const { fetchPage, calls } = pages({});
  const r = await go({ fetchPage, force: true });
  assert.equal(r.skipped, 'busy'); assert.equal(calls.length, 0);
});
await test('first run ever: starts from the copy bundled with the site', async () => {
  const { fetchPage } = pages({});
  const r = await go({ fetchPage, budgetMs: 1000 });
  assert.equal(r.saved, true);
  assert.deepEqual(stored(), T.bundledTracker());
  assert.equal(fake.doc(T.TRACKER_PATH).updated_by === 'seed' || fake.doc(T.TRACKER_PATH).updated_by === 'sync', true);
});
await test('a game moved to another date follows the schedule', async () => {
  seedTracker();
  const html = classicSchedulePage([
    { date: '2026-12-12', opp: "King's College", site: 'H', res: 'W, 92-66', wl: 'W', box: '/sports/mens-basketball/stats/2026-27/kings/boxscore/6884' },
    { date: '2026-12-20', opp: 'Drew', site: 'A' },
  ]);
  await go(pages({ [SCR]: html, [BOX1]: kingsBox(), [SCR_STATS]: classicStatsPage([{ num: '10', name: 'Robinson, Ben', ...STATS() }]) }));
  const g = stored()['ben-robinson'].games;
  assert.deepEqual(g.map((x) => x.date), ['2026-11-07', '2026-12-12', '2026-12-20']);
  assert.equal(g[1].result, 'W 92-66');
});
await test('two tournament placeholders, one game played: it gets the real game, the other goes', async () => {
  const d = tracker();
  d['ben-robinson'].games.splice(1, 1, { date: '2026-12-13', opp: 'Consolation Game', site: 'N', time: '1:00 PM' }, { date: '2026-12-13', opp: 'Championship Game', site: 'N', time: '3:00 PM' });
  seedTracker(d);
  const html = classicSchedulePage([{ date: '2026-12-13', opp: "King's College", site: 'N', res: 'W, 92-66', wl: 'W', box: '/sports/mens-basketball/stats/2026-27/kings/boxscore/6884' }]);
  const r = await go(pages({ [SCR]: html, [BOX1]: kingsBox(), [SCR_STATS]: classicStatsPage([{ num: '10', name: 'Robinson, Ben', ...STATS() }]) }));
  assert.equal(r.saved, true, r.error);
  const g = stored()['ben-robinson'].games.filter((x) => x.date === '2026-12-13');
  assert.equal(g.length, 1);
  assert.deepEqual([g[0].opp, g[0].result], ["King's College", 'W 92-66']);
});
await test('dry run: works it out, saves only a report', async () => {
  seedTracker();
  await go({ ...pages({ [SCR]: scrSchedule(), [BOX1]: kingsBox(), [SCR_STATS]: classicStatsPage([{ num: '10', name: 'Robinson, Ben', ...STATS() }]) }), dry: true });
  assert.deepEqual(stored(), tracker());
  const dry = JSON.parse(status().dry_json);
  assert.equal(dry.changes.length, 1);
  assert.equal(status().next_check_at, undefined, 'a dry run never delays the real one');
});
await test('the cron endpoint: cron secret only', async () => {
  const res = mockRes();
  await syncRun({ headers: {}, query: {} }, res, AT);
  assert.equal(res.statusCode, 401);
  seedTracker();
  const ok = mockRes();
  await syncRun({ headers: { authorization: 'Bearer cron-secret' }, query: {} }, ok, AT, { ...pages({}), budgetMs: 1000 });
  assert.equal(ok.statusCode, 200); assert.equal(ok.body.ok, true);
});
await test('/api/tracker: the live copy, cached at the edge; the bundled copy if there is none', async () => {
  seedTracker();
  const a = mockRes();
  await trackerApi({ method: 'GET', headers: {}, query: {} }, a);
  assert.deepEqual(a.body, tracker());
  assert.equal(a.headers['x-tracker-source'], 'live');
  assert.match(a.headers['cache-control'], /s-maxage=300/);
  fake.reset();
  const b = mockRes();
  await trackerApi({ method: 'GET', headers: {}, query: {} }, b);
  assert.equal(b.headers['x-tracker-source'], 'bundled');
  assert.deepEqual(b.body, T.bundledTracker());
  const c = mockRes();
  await trackerApi({ method: 'POST', headers: {}, query: {} }, c);
  assert.equal(c.statusCode, 405);
});
await test('review: a teammate with his last name is never taken for him (and he is not marked DNP)', async () => {
  seedTracker();
  const marcus = L({ fg: '12-20', tp: '3-6', ft: '4-4', pts: 31 });
  const r = await go(pages({ [SCR]: scrSchedule(), [BOX1]: kingsBox([['3', 'Robinson, Marcus', marcus]]), [SCR_STATS]: classicStatsPage([{ num: '3', name: 'Robinson, Marcus', ...STATS({ pts: 190 }) }]) }));
  const g = stored()['ben-robinson'].games[1];
  assert.equal(g.result, 'W 92-66'); assert.equal(g.url, BOX1);
  assert.equal(g.box, undefined, 'no line saved');
  assert.equal(stored()['ben-robinson'].pts, 69, 'his totals untouched');
  assert.match(JSON.stringify(JSON.parse(status().needs_json)), /could not find him/);
  assert.equal(r.added, 0);
  assert.equal(T.findPlayer([{ name: 'Robinson, Marcus', num: '3' }], { name: 'Ben Robinson', num: '10' }).why, 'unsure');
  assert.equal(T.findPlayer([{ name: 'Van Horn, Luke', num: '4' }], { name: 'Luke Van Horn', num: '' }).row.num, '4');
  assert.equal(T.seasonLine(classicStatsPage([{ num: '3', name: 'Robinson, Marcus', ...STATS() }]), { name: 'Ben Robinson', num: '10' }), null);
});
await test('review: a hand added player without totals never blocks saves', async () => {
  const d = tracker();
  d['new-guy'] = { name: 'New Guy', hs: 'Radnor', college: 'Nowhere', schedule_url: 'https://psu.test/sports/mbkb/2026-27/schedule', games: [] };
  seedTracker(d);
  const r = await go(pages({ [SCR]: scrSchedule(), [BOX1]: kingsBox(), [SCR_STATS]: classicStatsPage([{ num: '10', name: 'Robinson, Ben', ...STATS() }]) }));
  assert.equal(r.saved, true, r.error);
});
await test('review: the Monday email will not use the bundled copy when Firestore fails', async () => {
  seedTracker();
  fake.state.opts.fail.firestore = 500;
  await assert.rejects(() => T.loadTracker({ strict: true }));
  const soft = await T.loadTracker();
  assert.equal(soft.source, 'bundled');
  const { loadPlayers } = await import('../api/college-weekly.js');
  await assert.rejects(() => loadPlayers(1));
  fake.state.opts.fail.firestore = 0;
  assert.equal((await loadPlayers(1)).length, 2);
});
await test('review: a result already there is kept; only missing parts are filled', async () => {
  const d = tracker();
  d['ben-robinson'].games[1] = { date: '2026-12-13', opp: "King's", site: 'H', result: 'W 92-65' };
  seedTracker(d);
  await go(pages({ [SCR]: scrSchedule(), [BOX1]: kingsBox(), [SCR_STATS]: classicStatsPage([{ num: '10', name: 'Robinson, Ben', ...STATS() }]) }));
  const g = stored()['ben-robinson'].games[1];
  assert.equal(g.result, 'W 92-65'); assert.equal(g.url, BOX1); assert.deepEqual(g.box, robinson);
});
await test('review: a season page that lags is read again, not saved early', async () => {
  seedTracker();
  const lag = classicStatsPage([{ num: '10', name: 'Robinson, Ben', ...STATS({ gp: 1, pts: 7 }) }]);
  await go(pages({ [SCR]: scrSchedule(), [BOX1]: kingsBox(), [SCR_STATS]: lag }));
  assert.equal(stored()['ben-robinson'].pts, 69, 'old totals kept');
  assert.deepEqual(JSON.parse(status().stats_due_json), { 'ben-robinson': 1 });
  const { fetchPage, calls } = pages({ [SCR]: scrSchedule(), [SCR_STATS]: classicStatsPage([{ num: '10', name: 'Robinson, Ben', ...STATS() }]) });
  await go({ fetchPage, at: new Date(AT.getTime() + 31 * 60000) });
  assert.ok(calls.includes(SCR_STATS));
  assert.equal(stored()['ben-robinson'].pts, 85);
  assert.deepEqual(JSON.parse(status().stats_due_json), {});
});
await test('review: a missing score never becomes 0; a line that does not add up is left out', () => {
  const html = devalue({ g: [{ id: 1, date: '2026-12-12T13:00:00', location_indicator: 'A', opponent: { title: 'LIU' }, result: { status: 'L', team_score: '', opponent_score: '83', boxscore: null } }] });
  const r = T.parseSchedule(html, 'https://pu.test/x', 2026).rows[0];
  assert.equal(r.a, null);
  assert.equal(T.resultString(r.wl, r.a, r.b, 0), '');
  assert.equal(T.lineLooksRight(robinson), true);
  assert.equal(T.lineLooksRight({ ...robinson, pts: 17 }), false);
  assert.equal(T.lineLooksRight({ ...robinson, min: 3412 }), false);
  assert.equal(T.lineLooksRight({ dnp: true }), true);
});
await test('review: Nuxt pages skip other sports\' games; a dry run report stays small', async () => {
  const html = devalue({ g: [
    { id: 1, date: '2026-12-12T13:00:00', sport: { shortname: 'wbball' }, location_indicator: 'H', opponent: { title: 'LIU' }, result: { status: 'W', team_score: '70', opponent_score: '60' } },
    { id: 2, date: '2026-12-12T15:00:00', sport: { shortname: 'mbball' }, location_indicator: 'A', opponent: { title: 'LIU' }, result: { status: 'L', team_score: '83', opponent_score: '84' } },
    { id: 3, date: '2026-12-15T15:00:00', sport: { shortname: 'mbball' }, location_indicator: 'H', opponent: { title: 'Yale' }, result: null },
    { id: 4, date: '2026-12-18T15:00:00', sport: { shortname: 'mbasketball' }, location_indicator: 'H', opponent: { title: 'Penn' }, result: null },
  ] });
  const rows = T.parseSchedule(html, 'https://pu.test/x', 2026).rows;
  assert.deepEqual(rows.map((r) => r.opp), ['LIU', 'Yale'], 'the sport most rows have');
  assert.equal(rows[0].a, 83);
  const one = devalue({ g: [{ id: 9, date: '2026-12-12T15:00:00', sport: { shortname: 'mbasketball' }, location_indicator: 'A', opponent: { title: 'LIU' }, result: null }] });
  assert.equal(T.parseSchedule(one, 'https://pu.test/x', 2026).rows.length, 1, 'an unusual sport name alone is kept');
  seedTracker();
  await go({ ...pages({ [SCR]: scrSchedule(), [BOX1]: kingsBox(), [SCR_STATS]: classicStatsPage([{ num: '10', name: 'Robinson, Ben', ...STATS() }]) }), dry: true });
  assert.ok(status().dry_json.length < 5000);
});
await test('review: opponent initials ("TCNJ") match the full name; an unlike lone row on the other side is not ours', async () => {
  assert.equal(T.oppAcronym('TCNJ', 'The College of New Jersey'), true);
  const d = tracker();
  d['ben-robinson'].games[1].opp = 'Drew';
  seedTracker(d);
  const html = classicSchedulePage([{ date: '2026-12-13', opp: "King's College", site: 'A', res: 'W, 92-66', wl: 'W', box: '/sports/mens-basketball/stats/2026-27/kings/boxscore/6884' }]);
  const { fetchPage, calls } = pages({ [SCR]: html });
  await go({ fetchPage });
  assert.deepEqual(calls.filter((u) => u.includes('scr.test')), [SCR]);
  assert.equal(stored()['ben-robinson'].games[1].result, undefined);
});
await test('review 2: an OT result saved before the box score was up still gets its OT', async () => {
  seedTracker();
  const sched = devalue({ g: [{ id: 6884, date: '2026-12-13T15:00:00', time: '3:00 PM', sport: { shortname: 'mbball' }, location_indicator: 'H', opponent: { title: "King's College" },
    result: { status: 'L', team_score: '83', opponent_score: '84', boxscore: { url: '/sports/mens-basketball/stats/2026-27/kings/boxscore/6884' } } }] });
  const stx = (o) => ({ minutesPlayed: '29', totalFieldGoalsMade: '6', totalFieldGoalsAttempted: '9', threePointFieldGoalsMade: '1', threePointFieldGoalsAttempted: '3', freeThrowsMade: '3', freeThrowsAttempted: '5', totalRebounds: '3', assists: '6', steals: '0', blockedShots: '0', totalPointsScored: '16', ...o });
  const box = devalue({ t: [
    { name: "King's", isTenantTeam: false, scoreSummary: { score: '84', periodSummaries: [{}, {}, {}] }, players: [{ name: 'Other, Guy', uniform: '1', gamePlayed: '1', stats: stx() }] },
    { name: 'Scranton', isTenantTeam: true, scoreSummary: { score: '83', periodSummaries: [{}, {}, {}] }, players: [{ name: 'Robinson, Ben', uniform: '10', gamePlayed: '1', stats: stx() }] },
  ] });
  await go(pages({ [SCR]: sched, [BOX1]: { status: 503, text: '' } }));
  let g = stored()['ben-robinson'].games[1];
  assert.deepEqual([g.result, g.url, g.box, g.time], ['L 83-84', BOX1, undefined, '3:00 PM']);
  await go({ ...pages({ [SCR]: sched, [BOX1]: box, [SCR_STATS]: classicStatsPage([{ num: '10', name: 'Robinson, Ben', ...STATS() }]) }), at: new Date(AT.getTime() + 31 * 60000) });
  g = stored()['ben-robinson'].games[1];
  assert.deepEqual([g.result, g.box && g.box.pts, g.time], ['L 83-84 OT', 16, undefined]);
});
await test('review 2: "1,050" minutes is 1050; season lines that go down or don\'t add up are not saved', async () => {
  const html = classicStatsPage([{ num: '10', name: 'Robinson, Ben', ...STATS(), min: '1,050' }]);
  assert.equal(T.seasonLine(html, { name: 'Ben Robinson', num: '10' }).min, 1050);
  seedTracker();
  const down = classicStatsPage([{ num: '10', name: 'Robinson, Ben', ...STATS({ gp: 9, pts: 60, fgm: 22 }) }]);
  await go(pages({ [SCR]: scrSchedule(), [BOX1]: kingsBox(), [SCR_STATS]: down }));
  assert.equal(stored()['ben-robinson'].pts, 69);
  assert.match(status().notes_json, /went down/);
});
await test('review 2: a stats page owed with the schedule blocked still counts its tries, and gives up', async () => {
  seedTracker();
  fake.seed(T.SYNC_PATH, { site: 'aces', probe_at: AT.toISOString(), stats_due_json: JSON.stringify({ 'ben-robinson': 7 }) });
  const d = tracker(); d['ben-robinson'].games[1] = { date: '2026-12-13', opp: "King's", site: 'H', result: 'W 92-66', box: robinson, url: BOX1 };
  seedTracker(d);
  const { fetchPage, calls } = pages({ [SCR_STATS]: { status: 403, text: '' } });
  await go({ fetchPage, force: true });
  assert.deepEqual(calls, [SCR_STATS], 'straight to the stats page');
  assert.deepEqual(JSON.parse(status().stats_due_json), { 'ben-robinson': 8 });
  await go({ fetchPage, force: true, at: new Date(AT.getTime() + 31 * 60000) });
  assert.deepEqual(JSON.parse(status().stats_due_json), {}, 'gave up after 8');
});
await test('review 2: one game that day on his side under another name is his; a moved game moves', async () => {
  const d = tracker(); d['ben-robinson'].games[1].opp = 'WashU';
  seedTracker(d);
  const html = classicSchedulePage([{ date: '2026-12-13', opp: 'Washington University in St. Louis', site: 'H', res: 'W, 92-66', wl: 'W', box: '/sports/mens-basketball/stats/2026-27/kings/boxscore/6884' }, { date: '2026-12-20', opp: 'Drew', site: 'A' }]);
  await go(pages({ [SCR]: html, [BOX1]: kingsBox(), [SCR_STATS]: classicStatsPage([{ num: '10', name: 'Robinson, Ben', ...STATS() }]) }));
  const g = stored()['ben-robinson'].games[1];
  assert.deepEqual([g.opp, g.result], ['Washington University in St. Louis', 'W 92-66']);
  fake.reset();
  seedTracker();
  const moved = classicSchedulePage([{ date: '2026-12-13', opp: 'Hood', site: 'H', res: 'W, 70-60', wl: 'W', box: '/sports/mens-basketball/stats/2026-27/hood/boxscore/1' }, { date: '2026-12-15', opp: "King's College", site: 'H' }, { date: '2026-12-20', opp: 'Drew', site: 'A' }]);
  await go(pages({ [SCR]: moved }));
  const gm = stored()['ben-robinson'].games;
  assert.deepEqual(gm.map((x) => `${x.date} ${x.opp}`), ['2026-11-07 Widener', "2026-12-15 King's", '2026-12-20 Drew']);
});
await test('planRun: only Sidearm colleges, only games that are over, retries spaced out', () => {
  const d = tracker();
  const p = planRun(d, {}, new Set(), AT.getTime());
  assert.equal(p.groups.length, 1);
  assert.deepEqual(p.groups[0].games.map((g) => g.key), ["ben-robinson|2026-12-13|King's"]);
  assert.deepEqual(p.notSupported, ['Penn State Brandywine']);
  const q = planRun(d, { "ben-robinson|2026-12-13|King's": { last: AT.toISOString(), n: 1 } }, new Set(), AT.getTime() + 60000);
  assert.equal(q.groups.length, 0);
  assert.equal(q.next, AT.getTime() + 30 * 60000);
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
