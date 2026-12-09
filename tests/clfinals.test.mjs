// Offline tests: Central League finals texted to Adam (api/cl-finals.js). Zero network.
// Run: npm test   (or: node tests/clfinals.test.mjs)
import assert from 'node:assert/strict';

process.env.CRON_SECRET = 'test-cron-secret';
const { isoOf, leagueFinals, lineOf, textsFor, gameKey, run } = await import('../api/cl-finals.js');

let pass = 0, fail = 0;
async function test(name, fn) {
  try { await fn(); pass++; console.log('  ✓', name); } catch (e) { fail++; console.log('  ✗', name, '\n       ', String(e && e.stack || e).split('\n').slice(0, 3).join('\n       ')); }
}
const row = (Date, League, away, as, home, hs, Status = 'FINAL') => ({ Date, League, 'Away Team': away, 'Home Team': home, 'Away Score': as, 'Home Score': hs, Status, Time: '7:00 PM' });
function fakeRes() {
  const r = { code: 0, body: null, headers: {} };
  r.setHeader = (k, v) => { r.headers[k] = v; };
  r.status = (c) => { r.code = c; return r; };
  r.json = (b) => { r.body = b; return r; };
  return r;
}

await test('feed dates: 12/8/26 and 1/5/2027 become ISO, junk is null', () => {
  assert.equal(isoOf('12/8/26'), '2026-12-08');
  assert.equal(isoOf('1/5/2027'), '2027-01-05');
  assert.equal(isoOf('TBA'), null);
});

await test('only Central League FINALs from today or yesterday, with real scores', () => {
  const rows = [
    row('12/8/26', 'CAL', 'Haverford', '52', 'Ridley', '41'),
    row('12/7/26', 'CAL', 'Radnor', '65', 'Marple Newtown', '42'),
    row('12/6/26', 'CAL', 'Harriton', '59', 'Penncrest', '58'),          // two days ago: not texted
    row('12/8/26', 'PCL', 'Roman Catholic', '64', 'Conwell Egan', '56'),  // other league
    row('12/8/26', 'CAL', 'Springfield', '', 'Strath Haven', '', 'Upcoming'),
    row('12/8/26', 'CAL', 'Conestoga', 'x', 'Lower Merion', '55'),        // not a score
  ];
  const f = leagueFinals(rows, '2026-12-08');
  assert.deepEqual(f.map((g) => g.away), ['Haverford', 'Radnor']);
});

await test('the winner comes first, home or away', () => {
  assert.equal(lineOf({ away: 'Haverford', as: 52, home: 'Ridley', hs: 41 }), 'Haverford 52, Ridley 41');
  assert.equal(lineOf({ away: 'Conestoga', as: 50, home: 'Lower Merion', hs: 55 }), 'Lower Merion 55, Conestoga 50');
});

await test('one game one text; a busy night is split so no text runs past 150 characters', () => {
  const one = textsFor([{ away: 'Haverford', as: 52, home: 'Ridley', hs: 41 }]);
  assert.equal(one.length, 1);
  assert.equal(one[0].subject, 'Central League final');
  const six = [['Garnet Valley', 71, 'Upper Darby', 68], ['Haverford', 52, 'Ridley', 41], ['Springfield', 47, 'Strath Haven', 35],
    ['Radnor', 65, 'Marple Newtown', 42], ['Harriton', 59, 'Penncrest', 58], ['Conestoga', 50, 'Lower Merion', 55]]
    .map(([away, as, home, hs]) => ({ away, as, home, hs }));
  const t = textsFor(six);
  assert.ok(t.length >= 2, 'split');
  assert.ok(t.every((x) => x.text.length <= 150));
  assert.equal(t.flatMap((x) => x.games).length, 6, 'every game in exactly one text');
  assert.equal(t[0].subject, 'Central League finals');
});

await test('game keys are file safe and stable', () => {
  assert.equal(gameKey('2026-12-08', 'Marple Newtown', "St. Joe's"), '2026-12-08_marple-newtown_at_st-joe-s');
});

await test('strangers get 401; the cron does nothing in the middle of the night', async () => {
  const r1 = fakeRes();
  await run({ headers: {}, query: {} }, r1, new Date('2026-12-09T02:00:00Z'));
  assert.equal(r1.code, 401);
  const r2 = fakeRes();
  await run({ headers: { authorization: 'Bearer test-cron-secret' }, query: {} }, r2, new Date('2026-12-09T09:00:00Z'));   // 4 AM Eastern
  assert.equal(r2.body.skipped, 'quiet hours');
});

await test('no phone set: the cron sends nothing', async () => {
  delete process.env.CL_TEXT_TO;
  const r = fakeRes();
  await run({ headers: { authorization: 'Bearer test-cron-secret' }, query: {} }, r, new Date('2026-12-09T01:00:00Z'));   // 8 PM Eastern
  assert.equal(r.body.skipped, 'not configured');
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
