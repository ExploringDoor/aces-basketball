// Offline tests for the weekly "Aces in College" email (api/_college.js + api/college-weekly.js).
// Zero network: SendGrid is a stub that records what would have been sent.
// Run: npm test   (or: node tests/college.test.mjs)
import assert from 'node:assert/strict';

process.env.SENDGRID_API_KEY = 'SG.test';
process.env.MAIL_FROM = 'noreply@example.test';
process.env.ADMIN_EMAIL = 'adam@example.test';
process.env.CRON_SECRET = 'cron-test-secret';
process.env.SITE_URL = 'https://www.aceshoops.com';
delete process.env.COLLEGE_EMAIL_TO;
delete process.env.COLLEGE_EMAIL_ALSO;

const sent = [];
globalThis.fetch = async (url, opts) => {
  if (String(url).startsWith('https://api.sendgrid.com/')) { sent.push(JSON.parse(opts.body)); return { ok: true, status: 202, json: async () => ({}) }; }
  throw new Error('unexpected network call: ' + url);
};

const { weekWindow, collegeWeekFor, buildCollegeWeeklyEmail, easternParts } = await import('../api/_college.js');
const { run } = await import('../api/college-weekly.js');

let pass = 0, fail = 0;
async function test(name, fn) {
  try { await fn(); pass++; console.log('  ✓', name); }
  catch (e) { fail++; console.log('  ✗', name, '\n       ', String(e && e.message || e)); }
}
const mockRes = () => { const r = { statusCode: 200, body: null, headers: {} }; r.status = (c) => { r.statusCode = c; return r; }; r.json = (j) => { r.body = j; return r; }; r.setHeader = (k, v) => { r.headers[k] = v; }; return r; };
const cronReq = (query = {}) => ({ headers: { authorization: 'Bearer cron-test-secret' }, query, socket: { remoteAddress: '1.2.3.4' } });

const P = (over) => Object.assign({ name: 'Test Player', hs: 'Lower Merion', grad: 2024, college: 'Somewhere', division: 'D3', cls: 'So.', num: '5', gp: 0, pts: 0, reb: 0, ast: 0, games: [] }, over);
const fixture = [
  P({ name: 'Ace One', college: 'Alpha', gp: 3, pts: 45, reb: 9, ast: 6, games: [
    { date: '2026-12-01', opp: 'Beta', site: 'H', result: 'W 70-60', url: 'https://x.test/box/1', box: { min: 30, pts: 20, reb: 4, ast: 3, fg: '8-12', tp: '2-4', ft: '2-2' } },
    { date: '2026-12-05', opp: 'Gamma', site: 'A', result: 'L 60-65', url: 'https://x.test/box/2', box: { min: 28, pts: 12, reb: 2, ast: 1, fg: '5-11', tp: '0-3', ft: '2-2' } },
    { date: '2026-12-09', opp: 'Delta', site: 'A', time: '7:00 PM' },
  ] }),
  P({ name: 'Ace Two', college: 'Omega', gp: 1, pts: 2, reb: 1, ast: 0, games: [
    { date: '2026-12-02', opp: 'Zeta', site: 'N', result: 'W 80-50', url: 'https://x.test/box/3', box: { dnp: true } },
    { date: '2026-12-06', opp: 'Eta', site: 'H', result: 'W 66-55', url: 'https://x.test/box/4' },
  ] }),
  P({ name: 'Not Ours', hs: 'Radnor', games: [{ date: '2026-12-03', opp: 'Theta', site: 'H', result: 'W 90-10', url: 'https://x.test/box/5', box: { pts: 40, reb: 1, ast: 1 } }] }),
];

await test('week window: a Monday covers the 7 days that just ended, then this week', () => {
  assert.deepEqual(weekWindow('2026-12-07'), { start: '2026-11-30', end: '2026-12-06', nextStart: '2026-12-07', nextEnd: '2026-12-13' });
  assert.deepEqual(weekWindow('2026-12-08'), { start: '2026-11-30', end: '2026-12-06', nextStart: '2026-12-07', nextEnd: '2026-12-13' });
  assert.equal(weekWindow('2026-12-13').end, '2026-12-06');   // a Sunday still points at the week before
});

await test('eastern time: 12:00 UTC on a Monday in December is 7 AM Eastern; 11:00 UTC in March (daylight time) is too', () => {
  assert.deepEqual(easternParts(new Date('2026-12-14T12:00:00Z')), { date: '2026-12-14', weekday: 1, hour: 7 });
  assert.equal(easternParts(new Date('2026-12-14T11:00:00Z')).hour, 6);
  assert.equal(easternParts(new Date('2027-03-15T11:00:00Z')).hour, 7);
});

await test('only Lower Merion grads; best week first; DNP and a missing box score are called out', () => {
  const d = collegeWeekFor(fixture, '2026-12-07');
  assert.deepEqual(d.rows.map((r) => r.p.name), ['Ace One', 'Ace Two']);
  assert.equal(d.gamesPlayed, 2);
  assert.equal(d.grads, 1);
  assert.equal(d.missing, 1);
  assert.equal(d.top.p.name, 'Ace One');
  const e = buildCollegeWeeklyEmail(d, 'https://www.aceshoops.com/');
  assert.match(e.subject, /^Aces in College, Nov 30 to Dec 6: Ace One 20 pts$/);
  assert.match(e.html, /did not play/);
  assert.match(e.html, /box score not in yet/);
  assert.match(e.html, /Wed Dec 9 at Delta, 7:00 PM/);
  assert.match(e.html, /href="https:\/\/www\.aceshoops\.com\/tracker"/);
  assert.doesNotMatch(e.html, /Not Ours/);
  assert.doesNotMatch(e.html + e.subject, /—/);   // no long dashes in Adam's copy
});

await test('off season (no games last week or this week) sends nothing', () => {
  assert.equal(collegeWeekFor(fixture, '2027-06-07'), null);
});

await test('names and links from the data are escaped / only https links are used', () => {
  const evil = [P({ name: 'A <b>bad</b> "name"', games: [{ date: '2026-12-01', opp: 'X<script>', site: 'H', result: 'W 1-0', url: 'javascript:alert(1)', box: { pts: 1 } }] })];
  const e = buildCollegeWeeklyEmail(collegeWeekFor(evil, '2026-12-07'));
  assert.doesNotMatch(e.html, /<b>bad<\/b>|<script>|javascript:/);
});

await test('no key → 401, nothing sent', async () => {
  const res = mockRes();
  await run({ headers: {}, query: {}, socket: { remoteAddress: '1.2.3.4' } }, res, new Date('2026-12-14T12:00:00Z'));
  assert.equal(res.statusCode, 401);
  assert.equal(sent.length, 0);
});

await test('cron at 6 AM Eastern (11:00 UTC in December) skips; nothing sent', async () => {
  const res = mockRes();
  await run(cronReq(), res, new Date('2026-12-14T11:00:00Z'));
  assert.equal(res.body.skipped, 'not_monday_7am_eastern');
  assert.equal(sent.length, 0);
});

await test('cron on a Tuesday skips', async () => {
  const res = mockRes();
  await run(cronReq(), res, new Date('2026-12-15T12:00:00Z'));
  assert.equal(res.body.skipped, 'not_monday_7am_eastern');
  assert.equal(sent.length, 0);
});

await test('cron Monday 7 AM Eastern sends ONE email, only to ADMIN_EMAIL, from the real tracker file', async () => {
  const res = mockRes();
  await run(cronReq(), res, new Date('2026-12-14T12:00:00Z'));
  assert.equal(res.statusCode, 200, JSON.stringify(res.body));
  assert.equal(res.body.sent, true);
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0].personalizations, [{ to: [{ email: 'adam@example.test' }] }]);
  assert.match(sent[0].subject, /^Aces in College, Dec 7 to Dec 13/);
});

await test('the coaches in COLLEGE_EMAIL_ALSO each get their own copy on the real Monday send', async () => {
  process.env.COLLEGE_EMAIL_ALSO = 'Coach.One@example.test, coach2@example.test;adam@example.test, not-an-email, coach2@example.test';
  try {
    const before = sent.length;
    const res = mockRes();
    await run(cronReq(), res, new Date('2026-12-14T12:00:00Z'));
    assert.equal(res.body.sent, true, JSON.stringify(res.body));
    assert.equal(res.body.recipients, 3);
    assert.equal(res.body.delivered, 3);
    const tos = sent.slice(before).map((m) => m.personalizations.map((p) => p.to.map((x) => x.email)).flat());
    assert.deepEqual(tos, [['adam@example.test'], ['coach.one@example.test'], ['coach2@example.test']], 'one email each, Adam first, no repeats');
    // a test run still only goes to Adam
    const b2 = sent.length;
    const r2 = mockRes();
    await run(cronReq({ asof: '2026-12-07T12:00:00Z' }), r2, new Date('2026-12-08T21:00:00Z'));
    assert.equal(r2.body.recipients, 1);
    assert.deepEqual(sent.slice(b2).map((m) => m.personalizations[0].to[0].email), ['adam@example.test']);
  } finally { delete process.env.COLLEGE_EMAIL_ALSO; }
});

await test('a test cron with ?asof= acts as of that Monday 7 AM and marks the email [TEST]', async () => {
  const before = sent.length;
  const res = mockRes();
  await run(cronReq({ asof: '2026-12-07T12:00:00Z' }), res, new Date('2026-12-08T21:00:00Z'));
  assert.equal(res.body.sent, true, JSON.stringify(res.body));
  assert.equal(res.body.test, true);
  assert.equal(sent.length, before + 1);
  assert.match(sent[sent.length - 1].subject, /^\[TEST\] Aces in College, Nov 30 to Dec 6/);
});

await test('?asof= from someone without the cron secret does nothing', async () => {
  const before = sent.length;
  const res = mockRes();
  await run({ headers: {}, query: { asof: '2026-12-07T12:00:00Z' }, socket: { remoteAddress: '1.2.3.4' } }, res, new Date('2026-12-08T21:00:00Z'));
  assert.equal(res.statusCode, 401);
  assert.equal(sent.length, before);
});

const { findReunions, gameBadges, normTeam } = await import('../src/shared/trackerLogic.js');

await test('reunions: two tracked teams on the same date, each listing the other; teammates share a side', () => {
  const g = (date, opp, extra = {}) => Object.assign({ date, opp, site: 'H' }, extra);
  const ps = [
    P({ name: 'A One', hs: 'Conestoga', college: 'Wilkes', games: [g('2027-01-20', 'Scranton', { time: '8:00 PM' }), g('2027-01-22', 'Drew')] }),
    P({ name: 'B Two', hs: 'Radnor', college: 'Scranton', games: [g('2027-01-20', 'Wilkes'), g('2027-01-22', 'Catholic')] }),
    P({ name: 'C Three', hs: 'Radnor', college: 'Scranton', games: [g('2027-01-20', 'Wilkes')] }),
    P({ name: 'D Four', hs: 'Ridley', college: 'Drew', games: [g('2027-01-23', 'Wilkes')] }),   // dates don't line up: no reunion
  ];
  const r = findReunions(ps);
  assert.equal(r.length, 1);
  assert.equal(r[0].date, '2027-01-20');
  const names = [r[0].a, r[0].b].map((side) => side.map((x) => x.p.name).sort().join('+')).sort();
  assert.deepEqual(names, ['A One', 'B Two+C Three']);
  assert.equal(normTeam('York (PA)'), normTeam('York (Pa.)'));
  assert.equal(normTeam('Penn St. Brandywine'), normTeam('Penn State Brandywine'));
});

await test('highlights: double-double, season high (3+ games, 10+ pts), freshman debut and first points', () => {
  const box = (pts, reb, ast, min = 20) => ({ min, pts, reb, ast, stl: 0, blk: 0, fg: '0-0', tp: '0-0', ft: '0-0' });
  const p = P({ cls: 'Fr.', games: [
    { date: '2026-11-01', opp: 'A', site: 'H', result: 'W 1-0', url: 'https://x', box: { dnp: true } },
    { date: '2026-11-03', opp: 'B', site: 'H', result: 'W 1-0', url: 'https://x', box: box(0, 2, 1) },
    { date: '2026-11-05', opp: 'C', site: 'H', result: 'W 1-0', url: 'https://x', box: box(4, 1, 0) },
    { date: '2026-11-07', opp: 'D', site: 'H', result: 'W 1-0', url: 'https://x', box: box(14, 11, 2) },
  ] });
  const b = gameBadges(p);
  assert.deepEqual(b.get('2026-11-03|B'), ['College debut']);
  assert.deepEqual(b.get('2026-11-05|C'), ['First college points']);
  assert.deepEqual(b.get('2026-11-07|D'), ['Double-double', 'Season high']);
  assert.equal(b.has('2026-11-01|A'), false);
});

await test('the email shows a reunion in Coming up and tags on last week\'s games', () => {
  const ps = [
    P({ name: 'Ace One', college: 'Wilkes', gp: 3, pts: 45, reb: 30, ast: 3, games: [
      { date: '2026-11-25', opp: 'X', site: 'H', result: 'W 1-0', url: 'https://x.test/1', box: { min: 30, pts: 10, reb: 10, ast: 1 } },
      { date: '2026-11-28', opp: 'Y', site: 'H', result: 'W 1-0', url: 'https://x.test/2', box: { min: 30, pts: 12, reb: 10, ast: 1 } },
      { date: '2026-12-01', opp: 'Z', site: 'H', result: 'W 1-0', url: 'https://x.test/3', box: { min: 30, pts: 23, reb: 10, ast: 1 } },
      { date: '2026-12-09', opp: 'Scranton', site: 'A', time: '7:00 PM' },
    ] }),
    P({ name: 'Rival Guy', hs: 'Radnor', college: 'Scranton', games: [{ date: '2026-12-09', opp: 'Wilkes', site: 'H', time: '7:00 PM' }] }),
  ];
  const e = buildCollegeWeeklyEmail(collegeWeekFor(ps, '2026-12-07'));
  assert.match(e.html, /Reunion: vs Rival Guy \(Radnor/);
  assert.match(e.html, /Double-double/);
  assert.match(e.html, /Season high/);
});

console.log(`college: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
