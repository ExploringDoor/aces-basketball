// Offline tests for the team trip page lock (/api/trip, /phoenix): one shared family code, its own
// wrong-code lock (never the coach one), nothing about the code ever sent back.
// Run: npm test   (or: node tests/trip.test.mjs)
import assert from 'node:assert/strict';
import * as fake from './_fake.js';
import trip, { TRIP_MISS_LIMIT } from '../api/trip.js';
import tripPhoto, { PHOTO_MISS_LIMIT } from '../api/trip-photo.js';
import scouting from '../api/scouting.js';
import { TRIP_PATH, tripCodeHash, cleanTrip, telOf, normTripCode, tripCodeMatches, httpsUrl, emailOf, photoPath, photoSigOk, photoExp, photoUrl } from '../api/_trip.js';
import { SITE_TAG } from '../api/_site.js';

fake.install();
let pass = 0, fail = 0;
function test(name, fn) {
  return Promise.resolve().then(fn).then(() => fake.assertClean()).then(
    () => { pass++; console.log('  ✓', name); },
    (e) => { fail++; console.log('  ✗', name, '\n       ', String(e && e.message || e)); });
}
function mockRes() {
  const r = { statusCode: 200, body: null, headers: {} };
  r.status = (c) => { r.statusCode = c; return r; };
  r.json = (j) => { r.body = j; return r; };
  r.setHeader = (k, v) => { r.headers[k] = v; return r; };
  r.end = (b) => { if (typeof b === 'string') { try { r.body = JSON.parse(b); } catch { r.body = b; } } else if (Buffer.isBuffer(b)) r.raw = b; return r; };
  return r;
}
async function call(handler, o) { const res = mockRes(); await handler(Object.assign({ method: 'GET', headers: {}, query: {}, body: {} }, o), res); return res; }
const CODE = 'Cactus 4821';
const SALT = 'test-salt-1';
const TRIP = {
  title: 'Phoenix Trip', dates: 'December 26 to 30',
  hotel: { name: 'Test Hotel', address: '1 Test Rd, Phoenix AZ', phone: '(602) 555-0100', secret: 'dropped' },
  games: [{ date: '2026-12-27', time: '6:00 PM', opp: 'Test High', where: 'Test Gym', uniform: 'White' }],
  packing: [{ group: 'Basketball', items: ['Home and away uniforms', 'Practice gear'] }],
  contacts: [{ name: 'Coach Test', role: 'Head coach', phone: '610-555-0101' }],
  bogus: 'never shown',
};
const seed = (extra = {}) => fake.seed(TRIP_PATH, { site: SITE_TAG, code_salt: SALT, code_hash: tripCodeHash(SALT, CODE), json: JSON.stringify(TRIP), updated_at: '2026-12-18T20:00:00.000Z', ...extra });
const get = (code, ip = '203.0.113.5') => call(trip, { headers: Object.assign({ 'x-real-ip': ip }, code == null ? {} : { 'x-trip-code': code }) });

console.log('\ntrip page lock');
await test('no code: 401, and nothing is read', async () => {
  fake.reset(); seed();
  const r = await get(null);
  assert.equal(r.statusCode, 401); assert.equal(r.body.error, 'wrong_code');
});
await test('no trip saved yet: not_ready', async () => {
  fake.reset();
  const r = await get(CODE);
  assert.equal(r.statusCode, 404); assert.equal(r.body.error, 'not_ready');
});
await test('the right code opens it, typed any way (case, spaces, dashes)', async () => {
  fake.reset(); seed();
  for (const c of [CODE, 'cactus4821', 'CACTUS-4821', ' cactus 4821 ']) {
    const r = await get(c);
    assert.equal(r.statusCode, 200, c);
    assert.equal(r.body.trip.hotel.name, 'Test Hotel');
    assert.equal(r.body.trip.games[0].opp, 'Test High');
    assert.equal(r.headers['Cache-Control'], 'no-store');
  }
});
await test('the answer carries the trip only: no code hash, no salt, no unknown fields', async () => {
  fake.reset(); seed();
  const r = await get(CODE);
  const s = JSON.stringify(r.body);
  assert.ok(!s.includes(SALT) && !s.includes(tripCodeHash(SALT, CODE)) && !s.includes('code_'));
  assert.ok(!s.includes('never shown') && !s.includes('dropped'));
});
await test('a wrong code: 401', async () => {
  fake.reset(); seed();
  const r = await get('cactus4822');
  assert.equal(r.statusCode, 401); assert.equal(r.body.error, 'wrong_code');
});
await test(`${TRIP_MISS_LIMIT} wrong codes lock that connection, even for the right code; others are fine`, async () => {
  fake.reset(); seed();
  const ip = '198.51.100.77';
  for (let i = 0; i < TRIP_MISS_LIMIT; i++) assert.equal((await get('guess' + i, ip)).statusCode, 401);
  const locked = await get(CODE, ip);
  assert.equal(locked.statusCode, 429); assert.equal(locked.body.error, 'too_many_tries');
  assert.equal((await get(CODE, '198.51.100.78')).statusCode, 200);
});
await test('families mistyping the trip code never lock the coaches out of scouting', async () => {
  fake.reset(); seed();
  fake.seed('scouting_meta/aces_staff', { site: SITE_TAG, staff: [{ name: 'Adam', code: 'Adam482155!' }] });
  const ip = '198.51.100.90';
  for (let i = 0; i < TRIP_MISS_LIMIT; i++) await get('nope' + i, ip);
  const r = await call(scouting, { method: 'POST', url: '/api/scouting', headers: { 'x-scouting-key': 'Adam482155!', 'x-real-ip': ip }, body: { action: 'check' } });
  assert.equal(r.statusCode, 200);
});
await test('a broken trip document shows an empty trip, not an error', async () => {
  fake.reset(); seed({ json: '{not json' });
  const r = await get(CODE);
  assert.equal(r.statusCode, 200); assert.equal(r.body.trip.title, 'Phoenix Trip'); assert.deepEqual(r.body.trip.games, []);
});
await test('only GET', async () => {
  fake.reset(); seed();
  assert.equal((await call(trip, { method: 'POST', headers: { 'x-trip-code': CODE } })).statusCode, 405);
});

console.log('\ntrip helpers');
await test('cleanTrip caps strings, drops empty rows and bad dates', async () => {
  const t = cleanTrip({ title: 'x'.repeat(200), games: [{ opp: '' }, { date: '12/27', opp: 'A' }], days: [{ date: '2026-12-26', items: [{ text: '' }, { time: '9:00 AM', text: 'Bus' }] }], rules: ['', 'Be on time'], contacts: [{ phone: '1' }] });
  assert.equal(t.title.length, 60);
  assert.deepEqual(t.games.map((g) => [g.date, g.opp]), [['', 'A']]);
  assert.deepEqual(t.days[0].items.map((i) => i.text), ['Bus']);
  assert.deepEqual(t.rules, ['Be on time']);
  assert.equal(t.contacts.length, 0);
});
await test('telOf and normTripCode', async () => {
  assert.equal(telOf('(610) 555-0101'), '6105550101');
  assert.equal(telOf('call the desk'), '');
  assert.equal(normTripCode(' Cactus-48 21 '), 'cactus4821');
  assert.equal(tripCodeMatches({ code_salt: SALT, code_hash: 'short' }, CODE), false);
  assert.equal(tripCodeMatches(null, CODE), false);
});
await test('the four boxes: links are https only, emails plain, weather spot in range', async () => {
  for (const bad of ['javascript:alert(1)', 'http://weather.com/x', 'https://', 'https://x.com/a b', 'https://evil.com/"><script>', 'data:text/html,hi']) assert.equal(httpsUrl(bad), '', bad);
  assert.equal(httpsUrl('https://www.ballertv.com/organizations/global-sports-and-events'), 'https://www.ballertv.com/organizations/global-sports-and-events');
  assert.equal(emailOf('downerg@lmsd.org'), 'downerg@lmsd.org');
  for (const bad of ['javascript:x@y.com', 'a@b', 'a b@c.org', 'x@y.org?cc=z@w.org']) assert.equal(emailOf(bad), '', bad);
  const t = cleanTrip({
    games: [{ opp: 'U', watch: 'javascript:alert(1)', watch_label: 'Watch' }, { opp: 'V', watch: 'https://www.ballertv.com/o' }],
    contacts: [{ name: 'Coach', email: 'coach@school.org', phone: '610-555-0101' }, { name: 'Bad', email: 'nope' }],
    weather: { lat: '33.43', lon: -111.94, link: 'http://x.com', note: 'Cool at night' },
    pack_notes: [{ title: 'ID', text: 'REAL ID' }, { title: 'Empty' }],
    bracket: { title: 'Cactus', games: [{ n: '1', date: '2026-12-28', time: '9:00 AM', top: 'University (WA)', bottom: 'Lower Merion (PA)', label: 'x'.repeat(90) }, { n: '2' }] },
  });
  assert.deepEqual(t.games.map((g) => g.watch), ['', 'https://www.ballertv.com/o']);
  assert.deepEqual(t.contacts.map((c) => c.email), ['coach@school.org', '']);
  assert.deepEqual([t.weather.lat, t.weather.lon, t.weather.link, t.weather.note], [33.43, -111.94, '', 'Cool at night']);
  assert.deepEqual(cleanTrip({ weather: { lat: 200, lon: 'east' } }).weather, { place: '', lat: null, lon: null, note: '', link: '' });
  assert.deepEqual(t.pack_notes, [{ title: 'ID', text: 'REAL ID', link: '', link_label: '' }]);
  // a packing note can carry one https link (12/20, Kevin: make the ConfirmID link clickable)
  const pn = cleanTrip({ pack_notes: [{ text: 'Pay first', link: 'https://www.tsa.gov/confirmid', link_label: 'Pay the $45 ConfirmID fee at tsa.gov' }, { text: 'x', link: 'javascript:alert(1)' }] }).pack_notes;
  assert.deepEqual(pn.map((n) => n.link), ['https://www.tsa.gov/confirmid', '']);
  assert.equal(pn[0].link_label, 'Pay the $45 ConfirmID fee at tsa.gov');
  assert.equal(t.bracket.games.length, 1); assert.equal(t.bracket.games[0].label.length, 40);
  // the bracket box can carry the tournament's website (12/20, Phil)
  const bl = cleanTrip({ bracket: { title: 'C', link: 'https://globalsande.com/cactus-jam/', link_label: 'Cactus Jam website', games: [{ top: 'A' }] } }).bracket;
  assert.deepEqual([bl.link, bl.link_label], ['https://globalsande.com/cactus-jam/', 'Cactus Jam website']);
  assert.equal(cleanTrip({ bracket: { link: 'javascript:alert(1)' } }).bracket.link, '');
  assert.equal(t.bracket.link, '');
  const empty = cleanTrip({});
  assert.deepEqual([empty.pack_notes, empty.bracket.games, empty.weather.lat], [[], [], null]);
});

console.log('\ntrip photos');
const PIC = Buffer.from('\xff\xd8\xff\xe0 fake jpeg bytes', 'latin1');
const PHOTOS = [{ id: 'Pic1aaaaBBBB', date: '2026-12-27', caption: 'Team at the hotel' }, { id: 'Pic2ccccDDDD', date: '2026-12-26', caption: '' }];
const seedPics = (extra = {}) => {
  fake.seed(TRIP_PATH, { site: SITE_TAG, code_salt: SALT, code_hash: tripCodeHash(SALT, CODE), json: JSON.stringify({ ...TRIP, photos: [...PHOTOS, { id: 'bad id!', date: '2026-12-26' }] }), updated_at: '2026-12-23T20:00:00.000Z', ...extra });
  for (const p of PHOTOS) for (const s of ['t', 'f']) fake.seed(photoPath(p.id, s), { site: SITE_TAG, type: 'image/jpeg', b64: PIC.toString('base64') });
};
const linkOf = (u) => { const q = new URL('https://x' + u).searchParams; return { id: q.get('id'), s: q.get('s'), e: q.get('e'), g: q.get('g') }; };
const pic = (query, ip = '203.0.113.9', method = 'GET') => call(tripPhoto, { method, query, headers: { 'x-real-ip': ip } });
await test('the trip answer carries each photo with two signed links; bad ids are dropped', async () => {
  fake.reset(); seedPics();
  const r = await get(CODE);
  assert.equal(r.statusCode, 200);
  assert.deepEqual(r.body.trip.photos.map((p) => p.id), ['Pic1aaaaBBBB', 'Pic2ccccDDDD']);
  for (const p of r.body.trip.photos) { assert.ok(p.thumb.startsWith('/api/trip-photo?id=' + p.id + '&s=t&')); assert.ok(p.full.startsWith('/api/trip-photo?id=' + p.id + '&s=f&')); }
  const s = JSON.stringify(r.body);
  assert.ok(!s.includes(tripCodeHash(SALT, CODE)) && !s.includes(SALT));
});
await test('a signed link gets the picture, cached on the phone only', async () => {
  fake.reset(); seedPics();
  const ph = (await get(CODE)).body.trip.photos[0];
  for (const u of [ph.thumb, ph.full]) {
    const r = await pic(linkOf(u));
    assert.equal(r.statusCode, 200);
    assert.equal(r.headers['Content-Type'], 'image/jpeg');
    assert.equal(r.headers['Cache-Control'], 'private, max-age=86400');
    assert.ok(r.raw && r.raw.equals(PIC));
  }
});
await test('no link, a made up link, a swapped size or photo, or a changed code: 403', async () => {
  fake.reset(); seedPics();
  const ph = (await get(CODE)).body.trip.photos;
  const a = linkOf(ph[0].thumb), b = linkOf(ph[1].thumb);
  for (const q of [{}, { ...a, g: '' }, { ...a, g: a.g.slice(0, -1) + (a.g.endsWith('A') ? 'B' : 'A') }, { ...a, s: 'f' }, { ...a, id: b.id }, { ...a, e: String(Number(a.e) + 86400) }, { ...a, s: 'x' }, { ...a, id: '../admins/x' }]) {
    const r = await pic(q);
    assert.equal(r.statusCode, 403, JSON.stringify(q)); assert.equal(r.body.error, 'bad_link'); assert.ok(!r.raw);
  }
  // a new family code kills every old link at once
  fake.seed(TRIP_PATH, { ...fake.doc(TRIP_PATH), code_hash: tripCodeHash(SALT, 'Mesa 1111') });
  assert.equal((await pic(a)).statusCode, 403);
});
await test('links expire: good until the end of the next day (UTC), never earlier than a day', async () => {
  const h = tripCodeHash(SALT, CODE), doc = { code_hash: h };
  const made = Date.parse('2026-12-27T23:59:00Z'), exp = photoExp(made);
  const q = linkOf(photoUrl(h, 'Pic1aaaaBBBB', 'f', exp));
  assert.equal(photoSigOk(doc, q.id, q.s, q.e, q.g, made), true);
  assert.equal(photoSigOk(doc, q.id, q.s, q.e, q.g, made + 24 * 3600e3), true);
  assert.equal(photoSigOk(doc, q.id, q.s, q.e, q.g, Date.parse('2026-12-29T00:00:01Z')), false);
  assert.equal(photoSigOk(doc, q.id, q.s, '1e10', q.g, made), false);
  assert.equal(photoSigOk({ code_hash: 'short' }, q.id, q.s, q.e, q.g, made), false);
});
await test('a deleted photo: 404', async () => {
  fake.reset(); seedPics();
  const ph = (await get(CODE)).body.trip.photos[1];
  fake.state.docs.delete(photoPath(ph.id, 'f'));
  const r = await pic(linkOf(ph.full));
  assert.equal(r.statusCode, 404);
  assert.equal((await pic(linkOf(ph.thumb))).statusCode, 200);
});
await test(`${PHOTO_MISS_LIMIT} bad links lock that connection's photos only, never the family code`, async () => {
  fake.reset(); seedPics();
  const ip = '198.51.100.120';
  const good = linkOf((await get(CODE, ip)).body.trip.photos[0].thumb);
  for (let i = 0; i < PHOTO_MISS_LIMIT; i++) assert.equal((await pic({ ...good, g: 'x' + i }, ip)).statusCode, 403);
  const locked = await pic(good, ip);
  assert.equal(locked.statusCode, 429); assert.equal(locked.body.error, 'too_many_tries');
  assert.equal((await pic(good, '198.51.100.121')).statusCode, 200);
  assert.equal((await get(CODE, ip)).statusCode, 200);
});
await test('photo rows: ids checked, captions capped, dates kept only when real', async () => {
  const t = cleanTrip({ photos: [{ id: 'ok_ID-12345', caption: 'c'.repeat(300), date: '2026-12-28', w: 1600, h: 1200 }, { id: 'short' }, { id: '<script>xx</script>' }, 'nope', { id: 'okID12345678', date: 'Monday', w: -4 }] });
  assert.deepEqual(t.photos.map((p) => p.id), ['ok_ID-12345', 'okID12345678']);
  assert.equal(t.photos[0].caption.length, 200);
  assert.deepEqual([t.photos[0].w, t.photos[0].h, t.photos[1].date, t.photos[1].w], [1600, 1200, '', null]);
  assert.deepEqual(cleanTrip({}).photos, []);
});
await test('photos: only GET and HEAD', async () => {
  fake.reset(); seedPics();
  const ph = (await get(CODE)).body.trip.photos[0];
  assert.equal((await pic(linkOf(ph.thumb), undefined, 'POST')).statusCode, 405);
  const h = await pic(linkOf(ph.thumb), undefined, 'HEAD');
  assert.equal(h.statusCode, 200); assert.ok(!h.raw);
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
