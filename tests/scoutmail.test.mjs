// Offline tests: the game day scouting email (api/_scoutmail.js, api/scout-email.js). Zero network.
import assert from 'node:assert/strict';
import { test } from 'node:test';

process.env.CRON_SECRET = 'test-cron-secret';
process.env.ADMIN_EMAIL = 'adam@example.com';
delete process.env.SCOUT_EMAIL_TO; delete process.env.GAMEDAY_EMAIL_TO; delete process.env.COLLEGE_EMAIL_TO; delete process.env.SCOUT_EMAIL_ALSO;
process.env.COLLEGE_EMAIL_ALSO = 'coach1@example.com';
const { buildScoutEmail, compareRows, playerTags } = await import('../api/_scoutmail.js');
const { run, scoutRecipients, gameOn, teamFor } = await import('../api/scout-email.js');

const z = { rim: [5, 7], paint: [1, 2], mid: [1, 3], corner3: [0, 1], wing3: [2, 6], top3: [0, 1] };
const x = { z, k: { layup: [4, 6], drive_layup: [0, 0], catch: [2, 6], pullup: [2, 8] }, usg: 31, ts: 55, astd: 30, defl: 3, chg: 0, offl: 0, ly: [18, 249, 91, 201, 28, 72, 39, 56, 65, 86, 48, 60] };
const TEAM = {
  slug: 'haverford', team: 'Haverford',
  players: [['5', 'Sam <b>Shooter', 40, 14, 20, 4, 9, 8, 14, 3, 9, 6, 5, 1, 7, 4, 2, 2, x], ['12', 'Role Guy', 6, 3, 10, 0, 3, 0, 0, 1, 2, 3, 1, 0, 1, 2, 2, 0, null]],
  games: [{ d: '12/10/26', opp: 'Garnet Valley', sf: 51, sa: 55, title: 't', rows: [], team: [] }, { d: '12/8/26', opp: 'Ridley', sf: 52, sa: 41, title: 't', rows: [], team: [] }],
  sum: { n: 2, pace: 60, keys: ['Making their threes: 16-43. Close out.'], for: [103, 40, 90, 10, 30, 13, 20, 20, 40, 18, 16, 4, 30, 33], ag: [96, 35, 95, 9, 33, 17, 25, 18, 36, 14, 18, 3, 28, 30], zf: z, za: z, lineups: [{ p: ['Sam Shooter', 'Role Guy', 'A B', 'C D', 'E F'], poss: 20, pf: 22, pa: 15 }], pairs: [['Role Guy', 'Sam Shooter', 3]] },
};
const US = { n: 3, pace: 55, for: [170, 66, 154, 12, 53, 26, 40, 35, 56, 35, 30, 13, 32, 48], ag: [127, 47, 144, 12, 45, 21, 33, 41, 54, 26, 18, 3, 47, 42] };
const GAME = { key: 'haverford-20261215', slug: 'haverford', opp: 'Haverford', iso: '2026-12-15T18:00:00-05:00', date: 'Dec 15', time: '6:00 PM', home: false, neutral: false, venue: 'Haverford HS' };
const fakeRes = () => { const r = { code: 0, body: null }; r.setHeader = () => {}; r.status = (c) => { r.code = c; return r; }; r.json = (b) => { r.body = b; return r; }; return r; };
const cronReq = { headers: { authorization: 'Bearer test-cron-secret' }, query: {} };
const deps = (sent) => ({ loadAcesGames: async () => [GAME], emailConfigured: () => true, sendMail: async (m) => { sent.push(m); return true; },
  fsGet: async (p) => (p.includes('boxscores') ? { json: JSON.stringify({ teams: [TEAM], us: US }) } : { keys: ['Box out', ''] }) });

test('email has every section and escapes names', () => {
  const e = buildScoutEmail({ game: GAME, team: TEAM, us: US, coachKeys: ['Box out'] });
  assert.match(e.subject, /Haverford/);
  for (const s of ['What the film says', 'Our keys to the game', 'Us vs them', 'Matchups to watch', 'Their players', 'Their team numbers', 'Fives they play most', 'Who finds who', 'Their games on film', 'Lower Merion at Haverford'])
    assert.ok(e.html.includes(s), s);
  assert.ok(!e.html.includes('<b>Shooter'), 'name is escaped');
  assert.ok(e.html.includes('Last season: 13.8 points a game in 18 games'));
  assert.ok(e.text.includes('WHAT THE FILM SAYS'));
});
test('compare rows mark the better side, fewer is better for turnovers and points allowed', () => {
  const rows = compareRows(US, TEAM.sum);
  const by = Object.fromEntries(rows.map((r) => [r.name, r]));
  assert.equal(by['Points allowed'].edge, 1);       // 42.3 vs 48.0
  assert.equal(by['Turnovers a game'].edge, 1);     // 10.7 vs 15.0
  assert.equal(by['3 point %'].edge, -1);           // 23% vs 33%
  assert.deepEqual(compareRows(null, TEAM.sum), []);
});
test('player tags need the extra numbers', () => {
  assert.deepEqual(playerTags(TEAM.players[1], null), []);
  assert.ok(playerTags(TEAM.players[0], x).includes('Their go to scorer'));
});
test('recipients: Adam plus the coaches, test sends to Adam only', () => {
  assert.deepEqual(scoutRecipients({}, 'adam@example.com'), ['adam@example.com']);
  assert.deepEqual(scoutRecipients({ COLLEGE_EMAIL_ALSO: 'c9@example.com' }, 'adam@example.com'), ['adam@example.com', 'c9@example.com']);
  assert.deepEqual(scoutRecipients({ SCOUT_EMAIL_ALSO: 'c1@example.com, adam@example.com' }, 'adam@example.com'), ['adam@example.com', 'c1@example.com']);
  assert.deepEqual(scoutRecipients({ SCOUT_EMAIL_ALSO: 'c1@example.com' }, 'adam@example.com', { test: true }), ['adam@example.com']);
});
test('game and team lookups', () => {
  assert.equal(gameOn([GAME], '2026-12-15'), GAME);
  assert.equal(gameOn([GAME], '2026-12-16'), null);
  assert.equal(teamFor([TEAM], GAME), TEAM);
  assert.equal(teamFor([TEAM], { slug: 'x', opp: 'Nobody' }), null);
});
test('cron: sends at 8 AM Eastern on a game day, with the coaches own keys', async () => {
  const sent = []; const res = fakeRes();
  await run(cronReq, res, new Date('2026-12-15T13:00:00Z'), deps(sent));
  assert.equal(res.body.sent, true); assert.deepEqual(sent.map((m) => m.to), ['adam@example.com', 'coach1@example.com']);
  assert.ok(sent[0].html.includes('Box out'));
});
test('one-off test entry: Adam only, any hour, only on its own day', async () => {
  let sent = [], res = fakeRes();
  await run({ headers: cronReq.headers, query: { test: '2026-12-15', on: '2026-12-11' } }, res, new Date('2026-12-12T00:50:00Z'), deps(sent));
  assert.equal(res.body.sent, true); assert.deepEqual(sent.map((m) => m.to), ['adam@example.com']); assert.match(sent[0].subject, /^\[TEST\] /);
  sent = []; res = fakeRes();
  await run({ headers: cronReq.headers, query: { test: '2026-12-15', on: '2026-12-11' } }, res, new Date('2026-12-13T00:50:00Z'), deps(sent));
  assert.equal(res.body.skipped, 'test_is_another_day'); assert.equal(sent.length, 0);
});
test('cron: quiet at other hours, on days with no game, and with no film', async () => {
  let sent = [], res = fakeRes();
  await run(cronReq, res, new Date('2026-12-15T12:00:00Z'), deps(sent));
  assert.equal(res.body.skipped, 'not_send_hour');
  res = fakeRes(); await run(cronReq, res, new Date('2026-12-16T13:00:00Z'), deps(sent));
  assert.equal(res.body.skipped, 'no_game');
  res = fakeRes(); await run(cronReq, res, new Date('2026-12-15T13:00:00Z'), { ...deps(sent), fsGet: async () => ({ json: JSON.stringify({ teams: [] }) }) });
  assert.equal(res.body.skipped, 'no_film'); assert.equal(sent.length, 0);
});
test('no key: refused', async () => {
  const res = fakeRes(); await run({ headers: {}, query: {} }, res, new Date('2026-12-15T13:00:00Z'), deps([]));
  assert.equal(res.code, 401);
});

const { foulList, reportFromFilm } = await import('../api/_scoutmail.js');
test('who to foul late and the report starter', () => {
  const t = { ...TEAM, deep: { qf: [16, 10, 15, 16], qa: [9, 10, 12, 14], rot: [['5', 'Sam <b>Shooter', [80, 70, 60, 90], 2, 2, 2], ['12', 'Role Guy', [20, 30, 40, 10], 0, 2, 0]] } };
  assert.deepEqual(foulList(t), { foul: [], never: [] });        // 47-70 over two seasons is 67%: neither list
  const cold = { ...t, players: [[...TEAM.players[0].slice(0, 7), 2, 14, ...TEAM.players[0].slice(9, 18), { ...x, ly: null }], TEAM.players[1]] };
  const fl = foulList(cold);                                     // 2-14 this year, no last year
  assert.equal(fl.foul.length, 1); assert.equal(fl.foul[0].num, '5'); assert.equal(fl.never.length, 0);
  assert.deepEqual(foulList(TEAM), { foul: [], never: [] });     // no rotation data yet
  const r = reportFromFilm(t);
  assert.equal(r.personnel.length, 2); assert.equal(r.personnel[0].role, 'Starter');
  assert.ok(r.personnel[0].notes.includes('ppg') && r.personnel[0].notes.length <= 300);
  assert.deepEqual(r.keys, TEAM.sum.keys);
  assert.ok(r.overview.includes('Best quarter'));
});
test('email lists last season against us', () => {
  const t = { ...TEAM, last: [{ d: 'Jan 31, 2026', lm: 60, them: 47, rows: [['12', 'Jamie H', 15]], us: [['24', 'Kyle Parrish', 15]] }] };
  const e = buildScoutEmail({ game: GAME, team: t, us: US });
  assert.ok(e.html.includes('Last season against us') && e.html.includes('Aces 60, Haverford 47'));
});
