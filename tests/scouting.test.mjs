// Opponent scouting: the pure template logic and the /api/scouting handler
// against the in-memory Firestore fake. Zero network.
// Run: npm test   (or: node tests/scouting.test.mjs)
import assert from 'node:assert/strict';
import * as fake from './_fake.js';
import { opponentsFrom, gamesFrom, gameKey, isGameKey, cleanReport, cleanStaffList, cleanAssignments, completeness, slugOf, printHtml, codeFor, validCode, codeKey, SECTIONS, LIMITS } from '../api/_scouting.js';
import handler from '../api/scouting.js';

fake.install();

let pass = 0, fail = 0;
function test(name, fn) {
  return Promise.resolve().then(fn).then(() => fake.assertClean()).then(
    () => { pass++; console.log('  ✓', name); },
    (e) => { fail++; console.log('  ✗', name, '\n       ', String(e && e.message || e).split('\n').join('\n       ')); }
  );
}
async function call({ method = 'POST', body, query = '', key = 'admin-pass' } = {}) {
  const req = { method, url: `/api/scouting${query}`, headers: { 'x-scouting-key': key }, body };
  const out = { status: 0, headers: {}, body: null };
  const res = { set statusCode(c) { out.status = c; }, get statusCode() { return out.status; }, setHeader(k, v) { out.headers[k] = v; }, end(b) { out.body = JSON.parse(b); } };
  await handler(req, res);
  return out;
}

const games = [
  { date: 'Dec 4', opp: 'Chester', home: true, time: '7:00 PM', iso: '2026-12-04T19:00:00-05:00', result: null },
  { date: 'Dec 8', opp: 'Conestoga', home: true, time: '7:00 PM', iso: '2026-12-08T19:00:00-05:00', conf: true, result: null },
  { date: 'Dec 26–31', opp: 'Cactus Jam', multi: true, iso: '2026-12-26T12:00:00-05:00' },
  { date: 'Jan 22', opp: 'Conestoga', home: false, time: '7:00 PM', iso: '2027-01-22T19:00:00-05:00', conf: true, result: null },
  { date: 'Nov 20', opp: 'Scrimmage U', exhibition: true, iso: '2026-11-20T18:00:00-05:00' },
];

await test('opponents come from the schedule, once each, tournaments and scrimmages left out', () => {
  const now = new Date('2026-12-09T12:00:00-05:00').getTime();
  const o = opponentsFrom(games, now);
  assert.deepEqual(o.map((x) => x.opp), ['Conestoga', 'Chester']);
  const c = o[0];
  assert.equal(c.slug, 'conestoga');
  assert.equal(c.games.length, 2);
  assert.equal(c.next.date, 'Jan 22');
  assert.equal(c.conf, true);
  assert.equal(o[1].next, null);
});

await test('every game is its own row, in schedule order, with game 1 of 2', () => {
  const now = new Date('2026-12-09T12:00:00-05:00').getTime();
  const g = gamesFrom(games, now);
  assert.deepEqual(g.map((x) => x.key), ['chester-20261204', 'conestoga-20261208', 'conestoga-20270122']);
  assert.deepEqual(g.map((x) => [x.meeting, x.meetings]), [[1, 1], [1, 2], [2, 2]]);
  assert.deepEqual(g.map((x) => x.past), [true, true, false]);
  // A late game keeps its Philadelphia date, not the next UTC day.
  assert.equal(gameKey({ opp: "St. Joe's Prep", iso: '2027-01-05T22:30:00-05:00' }), 'st-joe-s-prep-20270105');
  assert.equal(isGameKey('conestoga-20261208', 'Conestoga'), true);
  assert.equal(isGameKey('conestoga', 'Conestoga'), false);
  assert.equal(isGameKey('ridley-20261208', 'Conestoga'), false);
});

await test('a report is clipped to the template and nothing else gets through', () => {
  const r = cleanReport({
    overview: '<b>Fast</b> team ' + 'x'.repeat(5000),
    bogus: 'no',
    personnel: [
      { num: '23', name: 'J. Smith', pos: 'G', ht: "6'2", yr: 'Sr', role: 'Starter', hand: 'l', notes: 'Goes right', guard: 'Force left' },
      { num: '', name: '' },
      ...Array.from({ length: 30 }, (_, i) => ({ num: String(i), name: 'P' + i })),
    ],
    keys: ['Rebound', '', 'Run', 'a', 'b', 'c', 'd', 'e', 'f', 'g'],
    matchups: [{ ours: 'Player One', theirs: 'J. Smith', note: 'Deny' }, { ours: '', theirs: '' }],
    links: ['https://hudl.com/x', 'javascript:alert(1)', 'not a link'],
  }, 'Conestoga');
  assert.equal(r.opp, 'Conestoga');
  assert.equal(r.bogus, undefined);
  assert.equal(r.overview.length, LIMITS.section);
  assert.ok(!r.overview.includes('<'));
  assert.equal(r.personnel.length, LIMITS.personnel);
  assert.equal(r.personnel[0].hand, 'L');
  assert.deepEqual(r.keys, ['Rebound', 'Run', 'a', 'b', 'c', 'd', 'e', 'f']);
  assert.equal(r.matchups.length, 1);
  assert.deepEqual(r.links, ['https://hudl.com/x']);
  for (const s of SECTIONS) assert.equal(typeof r[s.key], 'string');
});

await test('staff and assignments are tidy', () => {
  const st = cleanStaffList([{ name: 'Matt', code: 'Matt23!' }, { name: ' matt ', code: 'x' }, { name: 'Eric', code: 'matt 23!' }, { name: '' }, 42, 'Sam Chalal', { name: 'Bad', code: 'ab' }]);
  assert.deepEqual(st, [{ name: 'Matt', code: 'Matt23!' }, { name: 'Eric', code: '' }, { name: 'Sam Chalal', code: '' }, { name: 'Bad', code: '' }]);
  assert.equal(codeFor('Sam Chalal', '47'), 'Sam47!');
  assert.equal(codeFor('grugan', 'x'), 'Grugan7!');
  assert.ok(validCode('Downer88!') && !validCode('abc') && !validCode('a<b>cd'));
  assert.equal(codeKey('MATT 23!'), 'matt23!');
  const a = cleanAssignments({ conestoga: { scout: 'Matt', helper: 'Sam Chalal', status: 'in_progress' }, nope: { scout: 'X' }, chester: { status: 'weird' } }, ['conestoga', 'chester']);
  assert.deepEqual(a, { conestoga: { scout: 'Matt', helper: 'Sam Chalal', status: 'in_progress' } });
  assert.equal(slugOf("St. Joe's Prep"), 'st-joe-s-prep');
});

await test('completeness and the printable page', () => {
  assert.equal(completeness(null), 0);
  const r = cleanReport({ overview: 'a', offense: 'b', defense: 'c', special: 'd', plan: 'e', keys: ['1', '2', '3'], personnel: Array.from({ length: 5 }, (_, i) => ({ num: String(i + 1), name: 'P' + i })) }, 'Chester');
  assert.equal(completeness(r), 100);
  const html = printHtml(r, 'Chester', { date: 'Dec 4', time: '7:00 PM', home: true });
  assert.ok(html.includes('vs Chester'));
  assert.ok(html.includes('Keys to the game'));
  assert.ok(!html.includes('<b>a</b>'));
  // Nothing a player should not see: the overview and defense sections stay off the handout.
  assert.ok(!html.includes('>b<') && !html.includes('>c<'));
});

await test('the admin password and each coach code sign in; anything else is refused', async () => {
  let r = await call({ body: { action: 'check' }, key: 'nope' });
  assert.equal(r.status, 401);
  r = await call({ body: { action: 'check' } });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.me, { name: 'Admin', role: 'admin' });
  // First admin visit bootstraps the staff with Name-digits-bang codes.
  r = await call({ method: 'GET' });
  assert.deepEqual(r.body.staff.map((c) => c.name), ['Matt', 'Eric', 'Gallman', 'Grugan', 'Downer', 'Adam']);
  for (const c of r.body.staff) assert.match(c.code, new RegExp(`^${c.name}\\d{6}!$`));
  const matt = r.body.staff[0].code;
  // Matt signs in with his own code, typed sloppily, and is Matt. Coaches never see codes.
  r = await call({ body: { action: 'check' }, key: ` ${matt.toLowerCase()} ` });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.me, { name: 'Matt', role: 'coach' });
  r = await call({ method: 'GET', key: matt });
  assert.equal(r.body.staff[0].code, undefined);
  assert.equal(r.body.me.name, 'Matt');
});

await test('admin manages the staff: add, new code, set a code, remove; coaches cannot', async () => {
  let r = await call({ method: 'GET' });
  const matt = r.body.staff[0].code;
  r = await call({ body: { action: 'staff_add', name: 'Sam Chalal' }, key: matt });
  assert.equal(r.status, 403);
  r = await call({ body: { action: 'staff_add', name: 'Sam Chalal' } });
  assert.equal(r.status, 200);
  const sam = r.body.staff.find((c) => c.name === 'Sam Chalal');
  assert.match(sam.code, /^Sam\d{6}!$/);
  r = await call({ body: { action: 'staff_add', name: 'sam chalal' } });
  assert.equal(r.status, 400);
  r = await call({ body: { action: 'staff_set', name: 'Sam Chalal', code: 'Sam2026!' } });
  assert.equal(r.status, 200);
  r = await call({ body: { action: 'check' }, key: 'sam2026!' });
  assert.equal(r.body.me.name, 'Sam Chalal');
  r = await call({ body: { action: 'staff_set', name: 'Eric', code: 'SAM2026!' } });
  assert.equal(r.body.error, 'code_taken');
  r = await call({ body: { action: 'staff_code', name: 'Eric' } });
  const eric = r.body.staff.find((c) => c.name === 'Eric').code;
  assert.match(eric, /^Eric\d{6}!$/);
  r = await call({ body: { action: 'staff_remove', name: 'Sam Chalal' } });
  assert.equal(r.status, 200);
  r = await call({ body: { action: 'check' }, key: 'Sam2026!' });
  assert.equal(r.status, 401);
  // Assignments: a coach can assign and the row saves.
  r = await call({ body: { action: 'assign', slug: 'conestoga-20261208', scout: 'Matt', helper: 'Eric', status: 'in_progress' }, key: eric });
  assert.equal(r.status, 200);
  r = await call({ body: { action: 'assign', slug: 'bad slug!', scout: 'Matt' } });
  assert.equal(r.status, 400);
  r = await call({ method: 'GET', key: matt });
  assert.deepEqual(r.body.assignments, { 'conestoga-20261208': { scout: 'Matt', helper: 'Eric', status: 'in_progress' } });
  r = await call({ body: { action: 'assign', slug: 'conestoga-20261208', scout: '', helper: '', status: 'not_started' } });
  assert.deepEqual(r.body.assignments, {});
});

await test('report: save, read back, summary on the board, and a stale save is refused', async () => {
  const staff = (await call({ method: 'GET' })).body.staff;
  const code = (n) => staff.find((c) => c.name === n).code;
  let r = await call({ body: { action: 'save', slug: 'conestoga-20261208', opp: 'Conestoga', expect: '', report: { overview: 'Fast', keys: ['Rebound'], personnel: [{ num: '3', name: 'A' }] } }, key: code('Eric') });
  assert.equal(r.status, 200);
  const first = r.body.report.updated_at;
  assert.equal(r.body.report.updated_by, 'Eric');
  r = await call({ method: 'GET', query: '?opp=conestoga-20261208' });
  assert.equal(r.body.report.overview, 'Fast');
  assert.equal(r.body.report.personnel[0].name, 'A');
  r = await call({ method: 'GET' });
  assert.equal(r.body.reports['conestoga-20261208'].updated_by, 'Eric');
  assert.ok(r.body.reports['conestoga-20261208'].pct > 0);
  // Matt loaded the old version and saves over Eric's newer one: refused with the current copy.
  r = await call({ body: { action: 'save', slug: 'conestoga-20261208', opp: 'Conestoga', expect: 'something-old', report: { overview: 'Slow' } }, key: code('Matt') });
  assert.equal(r.status, 409);
  assert.equal(r.body.error, 'stale');
  assert.equal(r.body.report.overview, 'Fast');
  // With the right expect it goes through.
  r = await call({ body: { action: 'save', slug: 'conestoga-20261208', opp: 'Conestoga', expect: first, report: { overview: 'Slow' } }, key: code('Matt') });
  assert.equal(r.status, 200);
  r = await call({ method: 'GET', query: '?opp=conestoga-20261208' });
  assert.equal(r.body.report.overview, 'Slow');
  assert.equal(r.body.report.updated_by, 'Matt');
  // Slug and opponent must agree, and a slug has to be a slug.
  r = await call({ body: { action: 'save', slug: 'conestoga-20261208', opp: 'Ridley', expect: '', report: {} } });
  assert.equal(r.status, 400);
  r = await call({ body: { action: 'save', slug: 'conestoga', opp: 'Conestoga', expect: '', report: {} } });
  assert.equal(r.status, 400);
  r = await call({ method: 'GET', query: '?opp=../admins' });
  assert.equal(r.status, 400);
});

const fromIp = (ip) => (key) => {
  const req = { method: 'POST', url: '/api/scouting', headers: { 'x-scouting-key': key, 'x-real-ip': ip }, body: { action: 'check' } };
  const out = { status: 0, body: null };
  const res = { set statusCode(c) { out.status = c; }, get statusCode() { return out.status; }, setHeader() {}, end(b) { out.body = JSON.parse(b); } };
  return handler(req, res).then(() => out);
};
await test('wrong passwords from one connection are slowed, then locked out, even for the right password', async () => {
  const from = fromIp('203.0.113.9');
  for (let i = 0; i < 10; i++) assert.equal((await from(`Guess${1000 + i}!`)).status, 401);
  const r = await from(process.env.ADMIN_PASSWORD);
  assert.equal(r.status, 429);
  assert.equal(r.body.error, 'too_many_tries');
});
await test('a burst of parallel guesses is counted in the shared store, so the lock holds after it', async () => {
  const from = fromIp('198.51.100.77');
  const burst = await Promise.all(Array.from({ length: 25 }, (_, i) => from(`Adam${2000 + i}!`)));
  assert.ok(burst.every((r) => r.status === 401 || r.status === 429));
  const docs = fake.docs('ratelimits').filter((d) => d.id.startsWith('authmiss-ip_'));
  assert.ok(docs.some((d) => d.count >= 10), 'misses reach the shared counter');
  const r = await from(process.env.ADMIN_PASSWORD);
  assert.equal(r.status, 429);
});

await test('coach sign ins: noted once per 20 minutes per tool, readable by the admin and Adam only', async () => {
  let r = await call({ method: 'GET' });
  const code = (n) => r.body.staff.find((c) => c.name === n).code;
  const gallman = code('Gallman'), adam = code('Adam'), downer = code('Downer');
  const before = (fake.doc('scouting_meta/aces_staff_signins') || { log: [] }).log.length;
  const req = { method: 'POST', url: '/api/scouting', headers: { 'x-scouting-key': gallman, 'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)' }, body: { action: 'check' } };
  const res = { statusCode: 0, setHeader() {}, end() {} };
  await handler(req, res); await handler(req, res);
  const log = fake.doc('scouting_meta/aces_staff_signins').log;
  assert.equal(log.length, before + 1);
  assert.deepEqual({ name: log[0].name, page: log[0].page, device: log[0].device }, { name: 'Gallman', page: 'Scouting', device: 'iPhone' });
  // A coach never gets the log; the admin password and Adam's own password do.
  r = await call({ method: 'GET', key: downer });
  assert.equal(r.body.signins, undefined);
  r = await call({ method: 'GET', key: gallman });
  assert.equal(r.body.signins, undefined);
  r = await call({ method: 'GET', key: adam });
  assert.ok(Array.isArray(r.body.signins) && r.body.signins.some((e) => e.name === 'Gallman'));
  r = await call({ method: 'GET' });
  assert.ok(Array.isArray(r.body.signins));
});

await test("Adam's own password is the admin: sees every coach's password and runs the staff list; other coaches don't", async () => {
  let r = await call({ method: 'GET' });
  const code = (n) => r.body.staff.find((c) => c.name === n).code;
  const adam = code('Adam'), gallman = code('Gallman');
  r = await call({ method: 'GET', key: adam });
  assert.equal(r.body.me.role, 'admin');
  assert.equal(r.body.me.name, 'Adam');
  assert.ok(r.body.staff.every((c) => typeof c.code === 'string' && c.code.length > 0));
  r = await call({ method: 'POST', key: adam, body: { action: 'staff_add', name: 'Blakey' } });
  assert.equal(r.status, 200);
  r = await call({ method: 'GET', key: gallman });
  assert.equal(r.body.me.role, 'coach');
  assert.ok(r.body.staff.every((c) => !('code' in c)));
  r = await call({ method: 'POST', key: gallman, body: { action: 'staff_add', name: 'Nope' } });
  assert.equal(r.status, 403);
});

await test("Adam's password opens everything, so a typed-in one must be 10+ characters; a new one is 6 digits", async () => {
  let r = await call({ method: 'GET' });
  assert.equal((await call({ body: { action: 'staff_set', name: 'Adam', code: 'Adam12!' } })).body.error, 'owner_code_short');
  r = await call({ body: { action: 'staff_set', name: 'Adam', code: 'AcesWin2026!' } });
  assert.equal(r.status, 200);
  r = await call({ body: { action: 'staff_code', name: 'Adam' } });
  assert.match(r.body.staff.find((c) => c.name === 'Adam').code, /^Adam\d{6}!$/);
});
await test('season previews: cleaned, on the board, and the right team on each game report; none is fine', async () => {
  let r = await call({ method: 'GET' });
  assert.deepEqual(r.body.previews, {}, 'no previews doc yet: an empty list, the board still loads');
  fake.seed('scouting_meta/aces_previews', { site: 'aces', teams: {
    'garnet-valley': { opp: 'Garnet Valley', url: 'https://www.cityofbasketballlove.com/news_article/show/1370089', title: 'Prepping', date: '2026-11-14',
      headline: 'All five back', text: 'One.\n\nTwo <script>', players: [{ name: '#21 Grayson Golek', note: 'MVP' }, { note: 'no name' }], vsUs: 'L 60-69' },
    'harriton': { opp: 'Harriton', url: 'javascript:alert(1)', text: 'From Hudl' },
    '../bad': { opp: 'Bad' },
    'lower-merion': { opp: 'Lower Merion', us: true, url: 'https://www.cityofbasketballlove.com/news_article/show/1370259' }
  } });
  r = await call({ method: 'GET' });
  assert.deepEqual(Object.keys(r.body.previews).sort(), ['garnet-valley', 'harriton', 'lower-merion']);
  const gv = r.body.previews['garnet-valley'];
  assert.equal(gv.text, 'One.\n\nTwo script', 'no tags');
  assert.deepEqual(gv.players, [{ name: '#21 Grayson Golek', note: 'MVP' }], 'a player with no name is dropped');
  assert.equal(r.body.previews.harriton.url, '', 'only https links');
  assert.equal(r.body.previews['lower-merion'].us, true);
  r = await call({ method: 'GET', query: '?opp=garnet-valley-20261215' });
  assert.equal(r.body.preview.opp, 'Garnet Valley');
  assert.equal(r.body.preview.vsUs, 'L 60-69');
  r = await call({ method: 'GET', query: '?opp=chester-20261204' });
  assert.equal(r.body.preview, null, 'a team with no preview');
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
