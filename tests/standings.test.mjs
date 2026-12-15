// Offline tests: the Central League table worked out from Beyond the Arc's feed
// (api/_standings.js, api/standings-sync.js, the table encoding in api/scores.js). Zero network.
// Run: npm test   (or: node tests/standings.test.mjs)
import assert from 'node:assert/strict';

process.env.CRON_SECRET = 'test-cron-secret';
const { standingsFromFeed, seasonFinals, seasonOf, CL_TEAMS, LEAGUE_GAMES } = await import('../api/_standings.js');
const { encStandings, decStandings, autoStandingsAction } = await import('../api/scores.js');
const { run } = await import('../api/standings-sync.js');

let pass = 0, fail = 0;
async function test(name, fn) {
  try { await fn(); pass++; console.log('  ✓', name); } catch (e) { fail++; console.log('  ✗', name, '\n       ', String(e && e.stack || e).split('\n').slice(0, 3).join('\n       ')); }
}
const row = (Date, League, away, as, home, hs, Status = 'FINAL') => ({ Date, League, 'Away Team': away, 'Home Team': home, 'Away Score': String(as), 'Home Score': String(hs), Status, Time: '7:00 PM' });
function fakeRes() {
  const r = { code: 0, body: null, headers: {} };
  r.setHeader = (k, v) => { r.headers[k] = v; };
  r.status = (c) => { r.code = c; return r; };
  r.json = (b) => { r.body = b; return r; };
  return r;
}

// Every Central League team's final from 12/4 to 12/8/26, as Beyond the Arc had them (trailing
// spaces and all), plus rows that must NOT count.
const FEED = [
  row('12/4/26', 'NL', 'Constitution', 53, 'Upper Darby', 63),
  row('12/4/26', 'NL', 'Marple Newtown', 64, 'Collegium Charter', 46),
  row('12/4/26', 'NL', 'Penncrest', 47, 'Academy Park', 72),
  row('12/4/26', 'NL', 'Garnet Valley', 67, 'Penn Wood', 60),
  row('12/4/26', 'NL', 'North Penn', 61, 'Harriton', 72),
  row('12/4/26', 'NL', 'Chester', 52, 'Lower Merion', 63),
  row('12/5/26', 'NL', 'Overbrook', 36, 'Strath Haven', 59),
  row('12/5/26', 'NL', 'Conestoga', 54, 'Exeter', 47),
  row('12/5/26', 'NL', 'Rising Sun (MD)', 50, 'Marple Newtown', 64),
  row('12/5/26', 'NL', 'Friere Charter', 51, 'Ridley ', 80),
  row('12/7/26', 'NL', 'Jenkintown', 51, 'Penncrest', 63),
  row('12/7/26', 'NL', 'Strawberry Mansion', 41, 'Haverford', 73),
  row('12/8/26', 'CAL', 'Garnet Valley', 71, 'Upper Darby', 68),
  row('12/8/26', 'CAL', 'Haverford', 52, 'Ridley', 41),
  row('12/8/26', 'CAL', 'Springfield', 47, 'Strath Haven', 35),
  row('12/8/26', 'CAL', 'Radnor', 65, 'Marple Newtown', 42),
  row('12/8/26', 'CAL', 'Harriton', 59, 'Penncrest', 58),
  row('12/8/26', 'CAL', 'Conestoga', 50, 'Lower Merion', 55),
  // not counted:
  row('12/8/26', 'CAL', 'Conestoga', 50, 'Lower Merion', 55),                 // the same game listed twice
  row('12/10/26', 'CAL', 'Ridley', '', 'Lower Merion', '', 'Upcoming'),
  row('12/9/26', 'NL', 'Haverford School', 70, 'Episcopal', 60),              // a different Haverford
  row('2/20/26', 'CAL', 'Radnor', 60, 'Lower Merion', 50),                    // last season
  row('12/9/26', 'NL', 'Radnor', 'x', 'Upper Merion', 55),                    // not a score
];
const EXPECTED = {
  'Lower Merion': [1, 0, 2, 0, 'W2'], 'Conestoga': [0, 1, 1, 1, 'L1'], 'Garnet Valley': [1, 0, 2, 0, 'W2'],
  'Harriton': [1, 0, 2, 0, 'W2'], 'Haverford': [1, 0, 2, 0, 'W2'], 'Marple Newtown': [0, 1, 2, 1, 'L1'],
  'Penncrest': [0, 1, 1, 2, 'L1'], 'Radnor': [1, 0, 1, 0, 'W1'], 'Ridley': [0, 1, 1, 1, 'L1'],
  'Springfield': [1, 0, 1, 0, 'W1'], 'Strath Haven': [0, 1, 1, 1, 'L1'], 'Upper Darby': [0, 1, 1, 1, 'L1'],
};

await test('seasons run August to July', () => {
  assert.equal(seasonOf('2026-12-09'), '2026-27');
  assert.equal(seasonOf('2027-03-14'), '2026-27');
  assert.equal(seasonOf('2027-08-01'), '2027-28');
});

await test('the 12/9/26 table: league, overall and streak for all 12 teams', () => {
  const t = standingsFromFeed(FEED, '2026-27');
  assert.deepEqual(Object.keys(t), CL_TEAMS);
  for (const [team, [cw, cl, w, l, st]] of Object.entries(EXPECTED)) {
    assert.deepEqual(t[team], { confW: cw, confL: cl, w, l, streak: st }, team);
  }
});

await test('a duplicated row, another school, last season, an upcoming game and a junk score never count', () => {
  const f = seasonFinals(FEED, '2026-27');
  assert.equal(f.length, 18);
  assert.ok(!f.some((g) => g.away === 'Haverford School' || g.home === 'Upper Merion'));
});

await test('streaks follow the order games were played; no games = no streak', () => {
  const t = standingsFromFeed([
    row('12/4/26', 'NL', 'Radnor', 50, 'Episcopal', 60),
    row('12/6/26', 'NL', 'Radnor', 61, 'Malvern', 60),
    row('12/5/26', 'NL', 'Radnor', 70, 'Hill', 60),
  ], '2026-27');
  assert.equal(t.Radnor.streak, 'W2');
  assert.deepEqual([t.Radnor.w, t.Radnor.l, t.Radnor.confW], [2, 1, 0]);
  assert.equal(t['Lower Merion'].streak, '');
});

await test(`league record stops at ${LEAGUE_GAMES} (a league playoff game labeled CAL counts only overall)`, () => {
  const rows = [];
  for (let i = 1; i <= LEAGUE_GAMES + 1; i++) rows.push(row(`1/${i}/27`, 'CAL', 'Lower Merion', 60, 'Radnor', 50));
  const t = standingsFromFeed(rows, '2026-27');
  assert.deepEqual([t['Lower Merion'].confW, t['Lower Merion'].w], [LEAGUE_GAMES, LEAGUE_GAMES + 1]);
  assert.deepEqual([t.Radnor.confL, t.Radnor.l], [LEAGUE_GAMES, LEAGUE_GAMES + 1]);
});

await test('a CAL row against a team outside the league is not a league game', () => {
  const t = standingsFromFeed([row('12/8/26', 'CAL', 'Upper Merion', 40, 'Radnor', 50)], '2026-27');
  assert.deepEqual([t.Radnor.confW, t.Radnor.w], [0, 1]);
});

await test('the stored table keeps the streak, and an old table without streaks still reads', () => {
  const t = standingsFromFeed(FEED, '2026-27');
  const back = decStandings(encStandings(t));
  assert.deepEqual(back, t);
  assert.deepEqual(decStandings('1.2.0.3.1'), { Conestoga: { confW: 2, confL: 0, w: 3, l: 1 } });
  assert.equal(decStandings(encStandings({ Radnor: { confW: 0, confL: 0, w: 0, l: 0, streak: '' } })).Radnor.streak, undefined);
});

await test('the cron saves only a changed table, and never one with fewer games', () => {
  const t = standingsFromFeed(FEED, '2026-27');
  assert.equal(autoStandingsAction(undefined, t), 'save');
  assert.equal(autoStandingsAction(t, JSON.parse(JSON.stringify(t))), 'same');
  const more = standingsFromFeed(FEED.concat(row('12/10/26', 'CAL', 'Ridley', 40, 'Lower Merion', 60)), '2026-27');
  assert.equal(autoStandingsAction(t, more), 'save');
  assert.equal(autoStandingsAction(more, t), 'fewer_games');
  const fixed = JSON.parse(JSON.stringify(t));
  Object.assign(fixed.Radnor, { confW: 0, confL: 1, w: 0, l: 1, streak: 'L1' });   // a score corrected the other way
  assert.equal(autoStandingsAction(t, fixed), 'save');
});

await test('strangers get 401; the cron saves the table it worked out', async () => {
  const r1 = fakeRes();
  await run({ headers: {}, query: {} }, r1, new Date('2026-12-10T01:00:00Z'), { loadFeed: async () => FEED, save: async () => { throw new Error('no'); } });
  assert.equal(r1.code, 401);
  let saved = null;
  const r2 = fakeRes();
  await run({ headers: { authorization: 'Bearer test-cron-secret' }, query: {} }, r2, new Date('2026-12-10T01:00:00Z'),
    { loadFeed: async () => FEED, save: async (t) => { saved = t; return { changed: true }; } });
  assert.equal(r2.body.changed, true, JSON.stringify(r2.body));
  assert.equal(r2.body.season, '2026-27');
  assert.equal(r2.body.played, 24);   // team results: 18 games, 6 of them between two league teams
  assert.deepEqual(saved['Lower Merion'], { confW: 1, confL: 0, w: 2, l: 0, streak: 'W2' });
});

await test('an empty or broken feed saves nothing', async () => {
  let calls = 0;
  const save = async () => { calls++; return { changed: true }; };
  const cron = { headers: { authorization: 'Bearer test-cron-secret' }, query: {} };
  const r1 = fakeRes();
  await run(cron, r1, new Date('2026-12-10T01:00:00Z'), { loadFeed: async () => [], save });
  assert.equal(r1.body.skipped, 'no_games');
  const r2 = fakeRes();
  await run(cron, r2, new Date('2026-12-10T01:00:00Z'), { loadFeed: async () => { throw new Error('feed http 500'); }, save });
  assert.equal(r2.body.ok, false);
  assert.equal(calls, 0);
});

const games = await import('../api/cl-games.js');
await test('/api/cl-games: every game this season, played and coming up, cached at the edge', async () => {
  const r = fakeRes();
  await games.run({ method: 'GET' }, r, new Date('2026-12-10T01:00:00Z'), { loadFeed: async () => FEED });
  assert.equal(r.code, 200);
  assert.match(r.headers['Cache-Control'], /s-maxage=300/);
  assert.equal(r.body.season, '2026-27');
  assert.equal(r.body.games.length, 19, '18 finals + the Ridley game coming up');
  const up = r.body.games.find((g) => !g.final);
  assert.deepEqual([up.away, up.home, up.as, up.hs, up.league], ['Ridley', 'Lower Merion', null, null, true]);
  const r2 = fakeRes();
  await games.run({ method: 'GET' }, r2, new Date('2026-12-10T01:00:00Z'), { loadFeed: async () => { throw new Error('down'); } });
  assert.equal(r2.code, 502);
  assert.equal(r2.headers['Cache-Control'], 'no-store', 'a broken feed is never cached');
});

await test('a game listed upcoming and then final counts once, as the final', () => {
  const g = standingsFromFeed([row('12/10/26', 'CAL', 'Ridley', '', 'Lower Merion', '', 'Upcoming'), row('12/10/26', 'CAL', 'Ridley', 40, 'Lower Merion', 60)], '2026-27');
  assert.deepEqual([g['Lower Merion'].confW, g['Lower Merion'].w, g.Ridley.confL], [1, 1, 1]);
});

// The Defense and Offense tabs (Adam, 12/15/26)
const { pointsTable } = await import('../src/shared/leaguePoints.js');
const finalsOf = (rows) => (team) => seasonFinals(rows, '2026-27').filter((g) => g.away === team || g.home === team)
  .map((g) => ({ final: true, us: g.home === team ? g.hs : g.as, them: g.home === team ? g.as : g.hs, league: g.league }));

await test('defense: points allowed a game, fewest first; offense: points scored, most first', () => {
  const d = pointsTable(CL_TEAMS, finalsOf(FEED), 'defense', false), o = pointsTable(CL_TEAMS, finalsOf(FEED), 'offense', false);
  assert.equal(d.length, 12); assert.equal(o.length, 12);
  assert.deepEqual(d[0], { team: 'Springfield', gp: 1, pts: 35, avg: 35, rank: 1 });
  const lm = (t) => t.find((r) => r.team === 'Lower Merion');
  assert.deepEqual([lm(d).gp, lm(d).pts, lm(d).avg], [2, 102, 51]);   // 52 + 50 allowed
  assert.deepEqual([lm(o).pts, lm(o).avg], [118, 59]);                  // 63 + 55 scored
  assert.deepEqual(o.slice(0, 1).map((r) => [r.team, r.avg]), [['Garnet Valley', 69]]);
  for (let i = 1; i < 12; i++) { assert.ok(d[i].avg >= d[i - 1].avg); assert.ok(o[i].avg <= o[i - 1].avg); }
});

await test('league only leaves out non-league games', () => {
  const lm = pointsTable(CL_TEAMS, finalsOf(FEED), 'defense', true).find((r) => r.team === 'Lower Merion');
  assert.deepEqual([lm.gp, lm.pts], [1, 50]);
});

await test('even averages share a rank with Lower Merion first; a team with no games goes last, unranked', () => {
  const g = { 'Conestoga': [[50, 40]], 'Lower Merion': [[60, 40]], 'Radnor': [[70, 45]], 'Ridley': [] };
  const t = pointsTable(Object.keys(g), (n) => g[n].map(([us, them]) => ({ final: true, us, them, league: true })), 'defense', false);
  assert.deepEqual(t.map((r) => [r.team, r.rank]), [['Lower Merion', 1], ['Conestoga', 1], ['Radnor', 3], ['Ridley', null]]);
});

await test('a game still to play never counts', () => {
  const t = pointsTable(['Radnor'], () => [{ final: false, us: null, them: null, league: true }, { final: true, us: 50, them: 48, league: true }], 'offense', false);
  assert.deepEqual([t[0].gp, t[0].avg], [1, 50]);
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
