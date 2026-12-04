// Offline tests for the shared wrong-password lock (audit 12/3/26): every shared password (the admin
// key, the check-in key, the scores key, aid codes) and every coach password counts against ONE lock
// per connection (IPv6: per /64) and one per coach name, held in Firestore so every server copy sees it.
// Run: npm test   (or: node tests/security.test.mjs)
import assert from 'node:assert/strict';
import * as fake from './_fake.js';
import registrations from '../api/registrations.js';
import checkin from '../api/checkin.js';
import scouting from '../api/scouting.js';
import { missKey, guessName } from '../api/_staffauth.js';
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
  r.end = (b) => { if (typeof b === 'string') { try { r.body = JSON.parse(b); } catch { r.body = b; } } return r; };
  return r;
}
async function call(handler, o) { const res = mockRes(); await handler(Object.assign({ method: 'GET', headers: {}, query: {}, body: {} }, o), res); return res; }

console.log('\nshared wrong-password lock');
await test('admin key: ten wrong guesses on one endpoint lock the connection, even for the right key', async () => {
  fake.reset();
  const ip = '198.51.100.20';
  for (let i = 0; i < 10; i++) assert.equal((await call(registrations, { headers: { 'x-admin-key': 'guess' + i, 'x-real-ip': ip } })).statusCode, 401);
  assert.equal((await call(registrations, { headers: { 'x-admin-key': process.env.ADMIN_PASSWORD, 'x-real-ip': ip } })).statusCode, 401);
  assert.equal((await call(registrations, { headers: { 'x-admin-key': process.env.ADMIN_PASSWORD, 'x-real-ip': '198.51.100.21' } })).statusCode, 200);
});
await test('the lock is shared: guesses on the check-in page lock the admin key elsewhere too', async () => {
  fake.reset();
  const ip = '198.51.100.30';
  for (let i = 0; i < 10; i++) await call(checkin, { headers: { 'x-checkin-key': 'door' + i, 'x-real-ip': ip }, query: { session: 's1' } });
  assert.equal((await call(registrations, { headers: { 'x-admin-key': process.env.ADMIN_PASSWORD, 'x-real-ip': ip } })).statusCode, 401);
});
await test('IPv6: every address in one /64 is one connection', async () => {
  fake.reset();
  for (let i = 0; i < 10; i++) await call(registrations, { headers: { 'x-admin-key': 'g' + i, 'x-real-ip': `2601:41:c300:5a0::${(i + 1).toString(16)}` } });
  assert.equal((await call(registrations, { headers: { 'x-admin-key': process.env.ADMIN_PASSWORD, 'x-real-ip': '2601:41:c300:5a0:dead:beef:1:2' } })).statusCode, 401);
  assert.equal(missKey({ headers: { 'x-real-ip': '2601:41:c300:5a0::1' } }), '2601:41:c300:5a0::/64');
});
await test('per coach: 30 guesses at one coach from 30 different connections lock that coach, not the others', async () => {
  fake.reset();
  fake.seed('scouting_meta/aces_staff', { site: SITE_TAG, staff: [{ name: 'Adam', code: 'Adam482155!' }, { name: 'Gallman', code: 'Gallman330721!' }] });
  const as = (key, ip) => call(scouting, { method: 'POST', url: '/api/scouting', headers: { 'x-scouting-key': key, 'x-real-ip': ip }, body: { action: 'check' } });
  for (let i = 0; i < 30; i++) await as('Adam' + (100000 + i) + '!', '203.0.113.' + (i + 1));
  assert.equal((await as('Adam482155!', '192.0.2.200')).statusCode, 429);
  assert.equal((await as('Gallman330721!', '192.0.2.200')).statusCode, 200);
  assert.equal(guessName('Adam482155!'), 'adam');
});
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
