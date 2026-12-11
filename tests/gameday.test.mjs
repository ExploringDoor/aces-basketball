// Offline tests: the Central League Game Day email (api/_gameday.js, api/gameday-email.js).
// Zero network. Run: npm test   (or: node tests/gameday.test.mjs)
import assert from 'node:assert/strict';

process.env.CRON_SECRET = 'test-cron-secret';
process.env.ADMIN_EMAIL = 'adam@example.com';
delete process.env.GAMEDAY_EMAIL_TO; delete process.env.COLLEGE_EMAIL_TO; delete process.env.GAMEDAY_EMAIL_ALSO;
process.env.COLLEGE_EMAIL_ALSO = 'Coach1@example.com, coach2@example.com; adam@example.com';
const { gamedayFor, buildGamedayEmail, tipMinutes, inlineLogos, finalsFor, buildFinalsEmail } = await import('../api/_gameday.js');
const { run, gamedayRecipients } = await import('../api/gameday-email.js');

let pass = 0, fail = 0;
async function test(name, fn) {
  try { await fn(); pass++; console.log('  ✓', name); } catch (e) { fail++; console.log('  ✗', name, '\n       ', String(e && e.stack || e).split('\n').slice(0, 3).join('\n       ')); }
}
const row = (Date, League, away, as, home, hs, Status = 'FINAL', Time = '7:00 PM', Location = '') => ({ Date, League, 'Away Team': away, 'Home Team': home, 'Away Score': String(as), 'Home Score': String(hs), Status, Time, Location: Location || home });
const up = (Date, League, away, home, Time = '7:00 PM', Location = '') => row(Date, League, away, '', home, '', 'Upcoming', Time, Location);
function fakeRes() {
  const r = { code: 0, body: null, headers: {} };
  r.setHeader = (k, v) => { r.headers[k] = v; };
  r.status = (c) => { r.code = c; return r; };
  r.json = (b) => { r.body = b; return r; };
  return r;
}

// The 12/8/26 league openers (as Beyond the Arc had them), then 12/10's slate.
const FEED = [
  row('12/4/26', 'NL', 'Chester', 52, 'Lower Merion', 63),
  row('12/8/26', 'CAL', 'Garnet Valley', 71, 'Upper Darby', 68),
  row('12/8/26', 'CAL', 'Haverford', 52, 'Ridley', 41),
  row('12/8/26', 'CAL', 'Springfield', 47, 'Strath Haven', 35),
  row('12/8/26', 'CAL', 'Radnor', 65, 'Marple Newtown', 42),
  row('12/8/26', 'CAL', 'Harriton', 59, 'Penncrest', 58),
  row('12/8/26', 'CAL', 'Conestoga', 50, 'Lower Merion', 55),
  up('12/10/26', 'CAL', 'Ridley', 'Lower Merion'),
  up('12/10/26', 'CAL', 'Haverford', 'Garnet Valley'),
  up('12/10/26', 'CAL', 'Upper Darby', 'Conestoga'),
  up('12/10/26', 'NL', 'Radnor', 'Friends Central', '4:00 PM'),
  up('12/10/26', 'NL', 'SCH Academy', 'Episcopal', '4:00 PM'),          // no Central League team: left out
  up('12/15/26', 'CAL', 'Lower Merion', 'Haverford', '6:00 PM'),
];

await test('tip times sort as times of day; TBA has none', () => {
  assert.equal(tipMinutes('7:00 PM'), 1140);
  assert.equal(tipMinutes('12:30 PM'), 750);
  assert.equal(tipMinutes('10:30 AM'), 630);
  assert.equal(tipMinutes('TBA'), null);
});

await test('a day with no Central League game has no email', () => {
  assert.equal(gamedayFor(FEED, '2026-12-11'), null);
});

await test("today's games: the Aces first, then league games, then non-league", () => {
  const d = gamedayFor(FEED, '2026-12-10');
  assert.deepEqual(d.games.map((g) => `${g.away}@${g.home}`), ['Ridley@Lower Merion', 'Upper Darby@Conestoga', 'Haverford@Garnet Valley', 'Radnor@Friends Central']);
  assert.ok(d.games[0].aces);
  assert.equal(d.games[3].league, false);
});

await test('two teams with no league losses get the "Both unbeaten" tag, nobody else', () => {
  const d = gamedayFor(FEED, '2026-12-10');
  assert.deepEqual(d.games.filter((g) => g.tag).map((g) => g.home), ['Garnet Valley']);
});

await test("the table is the one going into the day (a final from today doesn't count) with LM first among ties", () => {
  const withToday = FEED.concat(row('12/10/26', 'CAL', 'Ridley', 40, 'Lower Merion', 60));
  const d = gamedayFor(withToday, '2026-12-10');
  assert.deepEqual(d.table['Lower Merion'], { confW: 1, confL: 0, w: 2, l: 0, streak: 'W2' });
  assert.equal(d.standings[0].team, 'Lower Merion');
  assert.deepEqual(d.standings.slice(1, 6).map((t) => t.team), ['Garnet Valley', 'Harriton', 'Haverford', 'Radnor', 'Springfield']);
  assert.equal(d.asOf, '2026-12-08');
});

await test('the email: subject, every game, gym name, logos, and the standings', () => {
  const e = buildGamedayEmail(gamedayFor(FEED, '2026-12-10'), 'https://www.aceshoops.com');
  assert.equal(e.subject, 'Central League Game Day, Thu Dec 10: Aces host Ridley at 7 PM');
  for (const t of ['Ridley', 'Upper Darby', 'Conestoga', 'Haverford', 'Garnet Valley', 'Friends Central', 'Kobe Bryant Gymnasium', 'Both unbeaten in the league', 'Also today', 'The standings', 'Thursday, December 10']) assert.ok(e.html.includes(t), t);
  assert.ok(e.html.includes('https://www.aceshoops.com/email-logos/ridley.png'));
  assert.ok(!e.html.includes('email-logos/friends-central.png'), 'a school without a logo gets its initials');
  assert.ok(e.html.includes('>FC<'));
  assert.ok(!e.html.includes('SCH Academy'));
  assert.ok(!/[–—]/.test(e.html + e.text + e.subject), 'no long dashes');
  assert.ok(!/beyond the arc|times can change/i.test(e.html + e.text), 'never names the source (Adam, 12/10/26)');
  assert.match(e.text, /7 PM: Ridley \(0-1 league, 0-1 overall\) at Lower Merion \(1-0 league, 2-0 overall\), Kobe Bryant Gymnasium/);
});

await test('an Aces road game and a day without the Aces read right', () => {
  const away = buildGamedayEmail(gamedayFor(FEED, '2026-12-15'));
  assert.equal(away.subject, 'Central League Game Day, Tue Dec 15: Aces at Haverford at 6 PM');
  assert.ok(away.html.includes('Haverford HS'));
  const noAces = buildGamedayEmail(gamedayFor([up('12/12/26', 'CAL', 'Radnor', 'Ridley', '2:00 PM')], '2026-12-12'));
  assert.equal(noAces.subject, 'Central League Game Day, Sat Dec 12: 1 league game today');
  assert.ok(!noAces.html.includes('THE ACES'));
  assert.ok(!noAces.html.includes('The standings'), 'no table before anyone has played');
});

await test("the Aces' own schedule wins for the Aces' game (time and gym), and adds a game the feed doesn't have", () => {
  const site = [
    { iso: '2026-12-15T18:00:00-05:00', opp: 'Haverford', time: '6:00 PM', home: false, neutral: false, conf: true, venue: 'Haverford HS' },
    { iso: '2026-12-28T09:00:00-07:00', opp: 'University (WA)', time: '11:00 AM', home: false, neutral: true, conf: false, venue: 'Scottsdale Christian Academy' },
  ];
  const d = gamedayFor(FEED, '2026-12-15', site);
  assert.equal(d.games[0].time, '6:00 PM');
  const e = buildGamedayEmail(d);
  assert.equal(e.subject, 'Central League Game Day, Tue Dec 15: Aces at Haverford at 6 PM');
  const trip = gamedayFor(FEED, '2026-12-28', site);
  assert.deepEqual([trip.games.length, trip.games[0].home, trip.games[0].league, trip.games[0].neutral], [1, 'University (WA)', false, true]);
  const t = buildGamedayEmail(trip);
  assert.equal(t.subject, 'Central League Game Day, Mon Dec 28: Aces vs University (WA) at 11 AM');
  assert.ok(t.html.includes('Scottsdale Christian Academy') && t.html.includes('>VS<'));
  assert.equal(gamedayFor(FEED, '2026-12-11', site), null, 'no game either place: no email');
});

await test('a day of only non-league games is titled "Today\'s games"', () => {
  const e = buildGamedayEmail(gamedayFor([up('12/12/26', 'NL', 'Avon Grove', 'Radnor', '12:30 PM')], '2026-12-12'));
  assert.ok(e.html.includes("Today's games") && !e.html.includes('Also today'));
});

await test('names from the feed are escaped', () => {
  const e = buildGamedayEmail(gamedayFor([up('12/12/26', 'NL', '<b>Evil</b> & Co', 'Radnor', '1:00 PM', '<img src=x>')], '2026-12-12'));
  assert.ok(!e.html.includes('<b>Evil') && !e.html.includes('<img src=x>'));
  assert.ok(e.html.includes('&lt;b&gt;Evil&lt;/b&gt; &amp; Co'));
});

await test('inline logos: each website logo becomes a cid: picture, listed once', () => {
  const r = inlineLogos('<img src="https://www.aceshoops.com/email-logos/ridley.png"><img src="https://www.aceshoops.com/email-logos/ridley.png"><img src="https://evil.example/email-logos/x.png">', 'https://www.aceshoops.com/');
  assert.equal(r.html, '<img src="cid:logo-ridley"><img src="cid:logo-ridley"><img src="https://evil.example/email-logos/x.png">');
  assert.deepEqual(r.slugs, ['ridley']);
});

await test('recipients: Adam plus the coaches, once each; a test goes to Adam only', () => {
  assert.deepEqual(gamedayRecipients(process.env), ['adam@example.com', 'coach1@example.com', 'coach2@example.com']);
  assert.deepEqual(gamedayRecipients(process.env, undefined, { test: true }), ['adam@example.com']);
  assert.deepEqual(gamedayRecipients({ ...process.env, GAMEDAY_EMAIL_ALSO: 'other@example.com' }), ['adam@example.com', 'other@example.com']);
});

const cron = { headers: { authorization: 'Bearer test-cron-secret' }, query: {} };
const at8 = new Date('2026-12-10T13:00:00Z');   // 8 AM Eastern (EST)
await test('strangers get 401; the cron only sends at 8 AM Eastern', async () => {
  const r1 = fakeRes();
  await run({ headers: {}, query: {} }, r1, at8, { loadFeed: async () => FEED });
  assert.equal(r1.code, 401);
  const r2 = fakeRes();
  await run(cron, r2, new Date('2026-12-10T12:00:00Z'), { loadFeed: async () => { throw new Error('should not load'); } });
  assert.equal(r2.body.skipped, 'not_send_hour');
});

await test('8 AM on a game day: one copy to Adam and each coach; no games or a broken feed sends nothing', async () => {
  const sent = [];
  const deps = { loadFeed: async () => FEED, loadAcesGames: async () => [], sendMail: async (m) => { sent.push(m); return true; }, emailConfigured: () => true };
  const r = fakeRes();
  await run(cron, r, at8, deps);
  assert.equal(r.body.sent, true, JSON.stringify(r.body));
  assert.deepEqual(sent.map((m) => m.to), ['adam@example.com', 'coach1@example.com', 'coach2@example.com']);
  assert.ok(sent.every((m) => m.subject.startsWith('Central League Game Day') && m.html && m.text));
  // the logos ride inside the email: every picture is a cid: with a matching inline attachment
  const m0 = sent[0];
  assert.ok(!m0.html.includes('/email-logos/'), 'no logo loads from the website');
  const cids = [...new Set([...m0.html.matchAll(/src="cid:([a-z0-9-]+)"/g)].map((x) => x[1]))].sort();
  assert.deepEqual(m0.attachments.map((a) => a.content_id).sort(), cids);
  assert.ok(cids.includes('logo-ridley') && cids.includes('logo-lower-merion'));
  assert.ok(m0.attachments.every((a) => a.disposition === 'inline' && a.type === 'image/png' && a.content.length > 100));
  sent.length = 0;
  const r2 = fakeRes();
  await run(cron, r2, new Date('2026-12-11T13:00:00Z'), deps);
  assert.equal(r2.body.skipped, 'no_games');
  const r3 = fakeRes();
  await run(cron, r3, at8, { ...deps, loadFeed: async () => { throw new Error('feed http 500'); } });
  assert.equal(r3.code, 502);
  assert.equal(sent.length, 0);
});

await test('a one-off ?now=<today> sends to everyone right away; any other day it does nothing', async () => {
  const sent = [];
  const deps = { loadFeed: async () => FEED, loadAcesGames: async () => [], sendMail: async (m) => { sent.push(m.to); return true; }, emailConfigured: () => true };
  const noon = new Date('2026-12-10T17:25:00Z');
  const r = fakeRes();
  await run({ ...cron, query: { now: '2026-12-10' } }, r, noon, deps);
  assert.equal(r.body.sent, true, JSON.stringify(r.body));
  assert.equal(r.body.test, false);
  assert.deepEqual(sent, ['adam@example.com', 'coach1@example.com', 'coach2@example.com']);
  const r2 = fakeRes();
  await run({ ...cron, query: { now: '2026-12-10' } }, r2, new Date('2027-12-10T17:25:00Z'), deps);
  assert.equal(r2.body.skipped, 'now_is_another_day');
  const r3 = fakeRes();
  await run({ headers: {}, query: { now: '2026-12-10' } }, r3, noon, deps);
  assert.equal(r3.code, 401, 'only the cron can do it');
  assert.equal(sent.length, 3);
});

// 12/10/26 night: the final scores email (Adam only)
const NIGHT = FEED.filter((r) => r.Date !== '12/10/26').concat([
  row('12/10/26', 'CAL', 'Ridley', 40, 'Lower Merion', 60),
  row('12/10/26', 'CAL', 'Haverford', 51, 'Garnet Valley', 55),
  up('12/10/26', 'CAL', 'Upper Darby', 'Conestoga'),
  row('12/10/26', 'NL', 'Radnor', 48, 'Friends Central', 50, 'FINAL', '4:00 PM'),
]);

await test('finals: the Aces first, records and table AFTER the night, unbeaten winners tagged', () => {
  const d = finalsFor(NIGHT, '2026-12-10');
  assert.deepEqual(d.games.map((g) => `${g.away}@${g.home}`), ['Ridley@Lower Merion', 'Haverford@Garnet Valley', 'Upper Darby@Conestoga', 'Radnor@Friends Central']);
  assert.equal(d.games[0].winner, 'Lower Merion');
  assert.equal(d.games[2].winner, null);
  assert.deepEqual(d.table['Lower Merion'], { confW: 2, confL: 0, w: 3, l: 0, streak: 'W3' });
  assert.deepEqual(d.games.filter((g) => g.tag).map((g) => g.tag), ['Lower Merion stays unbeaten', 'Garnet Valley stays unbeaten']);
  assert.equal(d.allFinal, false);
  assert.equal(finalsFor(NIGHT, '2026-12-11'), null);
});

await test('finals email: subject, scores, a game not in yet, the table after the night', () => {
  const e = buildFinalsEmail(finalsFor(NIGHT, '2026-12-10'), 'https://www.aceshoops.com');
  assert.equal(e.subject, 'Central League Final Scores, Thu Dec 10: Aces beat Ridley 60-40');
  for (const t of ['FINAL SCORES', 'ACES WIN IN LEAGUE PLAY', 'Kobe Bryant Gymnasium', 'Around the league', 'Also played', 'Score not in yet', '3 league games, plus 1 more, 3 final so far', 'After Thursday', 'Garnet Valley stays unbeaten']) assert.ok(e.html.includes(t), t);
  assert.ok(e.text.includes('Lower Merion (2-0 league, 3-0 overall) 60, Ridley (0-2 league, 0-2 overall) 40'), e.text);
  assert.ok(!/beyond the arc/i.test(e.html + e.text));
  assert.ok(!/[–—]/.test(e.html + e.text), 'no long dashes');
  const loss = buildFinalsEmail(finalsFor(NIGHT.map((r) => (r['Away Team'] === 'Ridley' && r.Date === '12/10/26' ? { ...r, 'Away Score': '61' } : r)), '2026-12-10'));
  assert.equal(loss.subject, 'Central League Final Scores, Thu Dec 10: Aces fall to Ridley 61-60');
});

await test('a one-off ?finals=<today> sends the final scores to Adam only; any other day it does nothing', async () => {
  const sent = [];
  const deps = { loadFeed: async () => NIGHT, loadAcesGames: async () => [], sendMail: async (m) => { sent.push(m); return true; }, emailConfigured: () => true };
  const night = new Date('2026-12-11T01:50:00Z');   // 8:50 PM Eastern, Dec 10
  const r = fakeRes();
  await run({ ...cron, query: { finals: '2026-12-10' } }, r, night, deps);
  assert.equal(r.body.sent, true, JSON.stringify(r.body));
  assert.equal(r.body.finals, true);
  assert.deepEqual(sent.map((m) => m.to), ['adam@example.com']);
  assert.ok(sent[0].subject.startsWith('Central League Final Scores'));
  assert.ok(sent[0].attachments.length > 3 && !sent[0].html.includes('/email-logos/'));
  const r2 = fakeRes();
  await run({ ...cron, query: { finals: '2026-12-10' } }, r2, new Date('2026-12-12T01:50:00Z'), deps);
  assert.equal(r2.body.skipped, 'finals_is_another_day');
  const r3 = fakeRes();
  await run({ headers: {}, query: { finals: '2026-12-10' } }, r3, night, deps);
  assert.equal(r3.code, 401);
  assert.equal(sent.length, 1);
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
