// Offline tests for the District 1 playoff picture: the ratings reader (api/_district.js), the
// nightly save (api/district-sync.js), the public read (api/district.js) and the page's logic
// (src/shared/playoffLogic.js). The CSV here is made up in District 1's export format.
// Run: npm test   (or: node tests/district.test.mjs)
import assert from 'node:assert/strict';
import * as fake from './_fake.js';
import { D1, DISTRICT_PATH, parseCsv, schoolName, tableFromCsv, tableProblem, ourRow, withHistory, seasonHistory, publicView, seasonYearOf, csvUrl } from '../api/_district.js';
import { run as syncRun } from '../api/district-sync.js';
import { run as districtRun } from '../api/district.js';
const districtApi = (req, res, at = AT) => districtRun(req, res, at);
import { ordinal, dayLabel, seedStatus, spotsFrom, movement, inLeague } from '../src/shared/playoffLogic.js';

fake.install();
let pass = 0, fail = 0;
function test(name, fn) {
  return Promise.resolve().then(() => { fake.reset(); return fn(); }).then(() => fake.assertClean()).then(
    () => { pass++; console.log('  ✓', name); },
    (e) => { fail++; console.log('  ✗', name, '\n       ', String(e && e.stack || e).split('\n').slice(0, 8).join('\n        ')); });
}
function mockRes() {
  const r = { statusCode: 200, body: null, headers: {} };
  r.status = (c) => { r.statusCode = c; return r; };
  r.json = (j) => { r.body = j; return r; };
  r.setHeader = (k, v) => { r.headers[k.toLowerCase()] = v; return r; };
  return r;
}

// 40 District One 6A teams, Lower Merion second, plus the rows the real file also carries:
// other classes, and other districts' teams listed as opponents (rating 0).
const HEAD = '"School","Sport","Class","Wins","Losses","Ties","Rank","District"';
const line = (school, cls, w, l, rank, district = 'PIAA District One') => `"${school}","Boys Basketball","${cls}","${w}","${l}","0","${rank}","${district}"`;
function csv({ lm = ['5', '0', '14.69'], count = 40, extra = [] } = {}) {
  const rows = [line('HOLY GHOST PREP', 'AAAAA', 17, 2, '13.08'), line('CB WEST ', 'AAAAAA', 4, 0, '14.917'), line('LOWER MERION ', 'AAAAAA', lm[0], lm[1], lm[2])];
  for (let i = 3; i <= count; i++) rows.push(line(`TEAM NUMBER ${i}`, 'AAAAAA', 4, 2, (14 - i * 0.25).toFixed(3)));
  rows.push(line('Roman Catholic High School', 'AAAAAA', 1, 1, '0', '12'));
  rows.push(line('LaSalle College High School', 'AAAAAA', 1, 1, '0', 'Other'));
  return [HEAD, ...rows, ...extra].join('\n') + '\n';
}
const AT = new Date('2026-12-19T09:10:00Z');
const cron = { headers: { authorization: 'Bearer cron-secret' }, query: {} };
const sync = (text, at = AT, status = 200) => { const res = mockRes(); return syncRun(cron, res, at, { fetchCsv: async () => ({ status, text }) }).then(() => res); };
const stored = () => fake.doc(DISTRICT_PATH);

console.log('\ndistrict 1 playoff picture: reading the ratings');
await test('the export: District One teams of one class, in rating order, names cleaned up', () => {
  const t = tableFromCsv(csv());
  assert.equal(t.length, 40);
  assert.deepEqual(t[0], { seed: 1, school: 'CB West', w: 4, l: 0, t: 0, rating: 14.917 });
  assert.deepEqual(t[1], { seed: 2, school: 'Lower Merion', w: 5, l: 0, t: 0, rating: 14.69 });
  assert.ok(!t.some((x) => /Roman|Lasalle|Holy Ghost/i.test(x.school)), 'no other districts, no other classes');
  assert.deepEqual(ourRow(t).seed, 2);
  assert.equal(tableProblem(t), '');
});
await test('school names and odd CSV: quotes, commas, doubled quotes, a missing column', () => {
  assert.equal(schoolName('SPRINGFIELD (DELCO)'), 'Springfield (Delco)');
  assert.equal(schoolName('  WC HENDERSON '), 'WC Henderson');
  assert.equal(schoolName('SPRING-FORD'), 'Spring-Ford');
  assert.equal(schoolName('HARRY S. TRUMAN'), 'Harry S. Truman');
  assert.deepEqual(parseCsv('a,"b,1","say ""hi"""\r\n"two\nlines",x,\n'), [['a', 'b,1', 'say "hi"'], ['two\nlines', 'x', '']]);
  assert.deepEqual(tableFromCsv('"School","Class"\n"LOWER MERION","AAAAAA"\n'), [], 'not the file we expect');
  assert.deepEqual(tableFromCsv('<html>Access denied</html>'), []);
});
await test('ties keep District 1\'s own order', () => {
  const t = tableFromCsv([HEAD, line('B SCHOOL', 'AAAAAA', 3, 1, '10.5'), line('A SCHOOL', 'AAAAAA', 3, 1, '10.5'), line('C SCHOOL', 'AAAAAA', 4, 0, '12')].join('\n'));
  assert.deepEqual(t.map((x) => x.school), ['C School', 'B School', 'A School']);
});
await test('a table has to make sense before it is saved', () => {
  assert.equal(tableProblem(tableFromCsv(csv({ count: 12 }))), 'team_count_12');
  assert.equal(tableProblem(tableFromCsv(csv()).filter((t) => t.school !== 'Lower Merion')), 'we_are_missing');
  const zero = tableFromCsv(csv()).map((t) => ({ ...t, w: 0, l: 0 }));
  assert.equal(tableProblem(zero), 'no_games_yet');
  const good = tableFromCsv(csv());
  assert.equal(tableProblem(tableFromCsv(csv({ count: 35 })), good), 'team_count_35', 'the field is 40: one more or fewer at most');
  assert.equal(tableProblem(tableFromCsv(csv({ count: 39 })), good), 'fewer_teams');
  assert.equal(tableProblem(tableFromCsv(csv({ count: 39 }))), '');
  assert.equal(tableProblem(tableFromCsv(csv({ count: 41 })), good), '');
  assert.equal(tableProblem([...good.slice(0, 39), null]), 'bad_row');
  assert.equal(tableProblem(good.map((t, i) => (i === 3 ? { ...t, rating: NaN } : t))), 'bad_number');
  assert.equal(tableProblem([...good.slice(0, 39), { ...good[5], seed: 40 }]), 'duplicate_school');
});
await test('seasons: District 1 names a season for the spring; the address asks for that year', () => {
  assert.equal(seasonYearOf('2026-12-19'), 2027);
  assert.equal(seasonYearOf('2027-02-07'), 2027);
  assert.equal(seasonYearOf('2027-11-30'), 2028);
  assert.match(csvUrl(), /type=teams&year=2027&sport=BoysBasketball$/);
});

console.log('\ndistrict 1 playoff picture: the nightly save');
await test('first run saves the table and starts the history', async () => {
  const r = await sync(csv());
  assert.deepEqual(r.body, { ok: true, teams: 40, seed: 2, rating: 14.69 });
  const d = stored();
  const snap = JSON.parse(d.json);
  assert.equal(snap.year, 2027); assert.equal(snap.teams.length, 40); assert.equal(snap.asof, AT.toISOString());
  assert.deepEqual(JSON.parse(d.history_json), [{ d: '2026-12-19', seed: 2, rating: 14.69, w: 5, l: 0 }]);
  assert.equal(d.last_error, '');
});
await test('the next night adds a day; a second run the same day replaces that day', async () => {
  await sync(csv());
  await sync(csv({ lm: ['6', '0', '15.2'] }), new Date('2026-12-20T09:10:00Z'));
  await sync(csv({ lm: ['6', '0', '15.3'] }), new Date('2026-12-20T15:00:00Z'));
  const h = JSON.parse(stored().history_json);
  assert.deepEqual(h.map((x) => [x.d, x.seed, x.rating]), [['2026-12-19', 2, 14.69], ['2026-12-20', 1, 15.3]]);
  assert.equal(JSON.parse(stored().json).teams[0].school, 'Lower Merion');
});
await test('a blocked, broken or short download keeps the last good table', async () => {
  await sync(csv());
  const before = stored().json;
  for (const [text, status, why] of [['<html>Just a moment</html>', 200, 'team_count_0'], ['', 403, 'http_403'], [csv({ count: 20 }), 200, 'team_count_20'], [csv({ count: 36 }), 200, 'team_count_36'], [csv({ count: 39 }), 200, 'fewer_teams']]) {
    const r = await sync(text, new Date('2026-12-20T09:10:00Z'), status);
    assert.deepEqual(r.body, { ok: false, error: why });
    assert.equal(stored().json, before);
    assert.equal(stored().last_error, why);
  }
  const res = mockRes();
  await syncRun(cron, res, new Date('2026-12-20T09:10:00Z'), { fetchCsv: async () => { throw new Error('timeout'); } });
  assert.equal(res.body.error, 'fetch_failed');
  assert.equal(stored().json, before);
});
await test('cron secret only; next season\'s ratings never run under this season\'s rules', async () => {
  const no = mockRes();
  await syncRun({ headers: {}, query: {} }, no, AT, { fetchCsv: async () => ({ status: 200, text: csv() }) });
  assert.equal(no.statusCode, 401);
  assert.equal(stored(), null);
  let asked = 0;
  const later = mockRes();
  await syncRun(cron, later, new Date('2027-12-05T09:10:00Z'), { fetchCsv: async () => { asked++; return { status: 200, text: csv() }; } });
  assert.equal(later.body.skipped, 'season_rules_out_of_date');
  assert.equal(asked, 0);
});

console.log('\ndistrict 1 playoff picture: the page');
await test('/api/district: the table, our school, the rules and dates, nothing else', async () => {
  const empty = mockRes();
  await districtApi({ method: 'GET', headers: {}, query: {} }, empty);
  assert.equal(empty.statusCode, 404);
  await sync(csv());
  const r = mockRes();
  await districtApi({ method: 'GET', headers: {}, query: {} }, r);
  assert.equal(r.statusCode, 200);
  assert.deepEqual(Object.keys(r.body).sort(), ['asof', 'history', 'label', 'rounds', 'rules', 'seedMeeting', 'source', 'teams', 'us', 'year']);
  assert.equal(r.body.us, 'Lower Merion');
  assert.deepEqual(r.body.rules, { field: 40, qualify: 24, byes: 8, state: 10 });
  assert.equal(r.body.teams.length, 40);
  assert.match(r.headers['cache-control'], /s-maxage=600/);
  const post = mockRes();
  await districtApi({ method: 'POST', headers: {}, query: {} }, post);
  assert.equal(post.statusCode, 405);
});
await test('a saved table that is broken or from another season is not shown', () => {
  assert.equal(publicView(null), null);
  assert.equal(publicView({ json: '{not json' }), null);
  const teams = tableFromCsv(csv());
  assert.equal(publicView({ json: JSON.stringify({ year: 2026, teams }) }), null);
  assert.equal(publicView({ json: JSON.stringify({ year: 2027, teams: teams.slice(0, 5) }) }), null);
  assert.equal(publicView({ json: JSON.stringify({ year: 2027, teams }), history_json: 'x' }).history.length, 0);
  assert.equal(publicView({ json: JSON.stringify({ year: 2027, teams: [...teams.slice(0, 39), null] }) }), null, 'a null row is not a crash');
  assert.equal(publicView({ json: 'null' }), null);
  assert.equal(publicView({ json: JSON.stringify({ year: 2027, teams, asof: 'yesterday-ish' }) }).asof, '', 'a date that is not a date is dropped');
  assert.ok(publicView({ json: JSON.stringify({ year: 2027, teams }) }, '2027-02-20'));
  assert.equal(publicView({ json: JSON.stringify({ year: 2027, teams }) }, '2027-12-05'), null, 'next season never shows this season\'s table');
  const mixed = [{ d: '2026-02-28', seed: 9, rating: 10, w: 15, l: 7 }, { d: '2026-12-19', seed: 2, rating: 14.69, w: 5, l: 0 }, { d: '2026-12-20', seed: 'x' }, null];
  assert.deepEqual(publicView({ json: JSON.stringify({ year: 2027, teams }), history_json: JSON.stringify(mixed) }).history, [{ d: '2026-12-19', seed: 2, rating: 14.69, w: 5, l: 0 }]);
});
await test('what a seed means: bye, home game, in, out (24 of 40, 8 byes)', () => {
  const rules = { field: D1.field, qualify: D1.qualify, byes: D1.byes, state: D1.state };
  const s2 = seedStatus(2, rules, D1.rounds);
  assert.equal(s2.tone, 'bye');
  assert.equal(s2.detail, 'The top 8 seeds skip the first round and host a second round game on Tue, Feb 16.');
  assert.equal(seedStatus(8, rules, D1.rounds).tone, 'bye');
  const s9 = seedStatus(9, rules, D1.rounds);
  assert.deepEqual([s9.tone, s9.detail], ['home', 'Seeds 9 to 16 host a first round game on Fri, Feb 12.']);
  assert.equal(seedStatus(16, rules, D1.rounds).tone, 'home');
  const s17 = seedStatus(17, rules, D1.rounds);
  assert.deepEqual([s17.tone, s17.detail], ['in', 'Seeds 17 to 24 open on the road on Fri, Feb 12.']);
  assert.equal(seedStatus(24, rules, D1.rounds).tone, 'in');
  assert.deepEqual(seedStatus(25, rules, D1.rounds), { tone: 'out', headline: '1 spot outside the field', detail: 'The top 24 of 40 teams make the District 1 playoffs.' });
  assert.equal(seedStatus(30, rules, D1.rounds).headline, '6 spots outside the field');
  assert.deepEqual(spotsFrom(2, rules), { bye: 6, field: 22 });
  assert.deepEqual(spotsFrom(26, rules), { bye: -18, field: -2 });
});
await test('movement, dates, ordinals, Central League names', () => {
  const h = [{ d: '2026-12-17', seed: 4 }, { d: '2026-12-18', seed: 2 }, { d: '2026-12-19', seed: 2 }];
  assert.deepEqual(movement(h, 2), { dir: 'up', from: 4, date: '2026-12-17' });
  assert.deepEqual(movement([{ d: '2026-12-18', seed: 2 }, { d: '2026-12-19', seed: 5 }], 5), { dir: 'down', from: 2, date: '2026-12-18' });
  assert.equal(movement([{ d: '2026-12-19', seed: 2 }], 2), null);
  assert.equal(movement(null, 2), null);
  assert.equal(dayLabel('2027-02-07'), 'Sun, Feb 7');
  assert.equal(dayLabel('2027-02-12'), 'Fri, Feb 12');
  assert.equal(dayLabel('2026-12-19', true), 'Dec 19');
  assert.equal(dayLabel(''), '');
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22, 40].map(ordinal), ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '40th']);
  const league = ['Lower Merion', 'Springfield', 'Upper Darby'];
  assert.equal(inLeague('Springfield (Delco)', league), true);
  assert.equal(inLeague('Upper Darby', league), true);
  assert.equal(inLeague('Springfield Twp.(M)', league), false);
  assert.equal(inLeague('CB West', league), false);
});
await test('a new season never inherits last season\'s history', () => {
  const last = [{ d: '2027-02-27', seed: 9, rating: 10.5, w: 15, l: 7 }, { d: '2027-02-28', seed: 9, rating: 10.5, w: 15, l: 7 }];
  const h = withHistory(last, '2027-12-04', { seed: 3, rating: 12, w: 1, l: 0 });
  assert.deepEqual(h, [{ d: '2027-12-04', seed: 3, rating: 12, w: 1, l: 0 }]);
  assert.equal(movement(h, 3), null);
  assert.equal(seasonHistory(last, 2027).length, 2);
  assert.equal(seasonHistory(last, 2028).length, 0);
});
await test('history keeps one line a day and stays short', () => {
  let h = [];
  for (let i = 1; i <= 9; i++) h = withHistory(h, `2026-12-0${i}`, { seed: i, rating: 10, w: i, l: 0 }, 5);
  assert.deepEqual(h.map((x) => x.d), ['2026-12-05', '2026-12-06', '2026-12-07', '2026-12-08', '2026-12-09']);
  assert.equal(withHistory(h, '2026-12-09', { seed: 1, rating: 11, w: 9, l: 0 }, 5).slice(-1)[0].seed, 1);
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
