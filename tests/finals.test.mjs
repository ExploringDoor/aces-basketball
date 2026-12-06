// Offline tests: final scores from the Attitude Board reach the public site (api/_attitude.js
// attitudeFinals, src/shared/liveFinals.js boardResult). Zero network: fetch is faked.
// Run: npm test   (or: node tests/finals.test.mjs)
import assert from 'node:assert/strict';

process.env.AB_SITE_EMAIL = 'server@example.test';
process.env.AB_SITE_PASSWORD = 'not-a-real-password';
const { attitudeFinals, _resetForTests } = await import('../api/_attitude.js');
const { boardResult } = await import('../src/shared/liveFinals.js');

let pass = 0, fail = 0;
async function test(name, fn) {
  try { await fn(); pass++; console.log('  ✓', name); } catch (e) { fail++; console.log('  ✗', name, '\n       ', String(e && e.stack || e).split('\n').slice(0, 3).join('\n       ')); }
}
const S = (v) => ({ stringValue: v }), I = (v) => ({ integerValue: String(v) });
const game = (id, f) => ({ name: `projects/attitude-board/databases/(default)/documents/teams/T1/games/${id}`, fields: f });

function fakeBoard(docs, calls) {
  globalThis.fetch = async (url, opts = {}) => {
    const u = String(url), m = opts.method || 'GET';
    calls.push(m + ' ' + u.replace(/\?.*$/, ''));
    const ok = (j) => ({ ok: true, status: 200, json: async () => j });
    if (u.includes('identitytoolkit')) return ok({ idToken: 'tok', expiresIn: '3600', localId: 'serverUid' });
    if (u.includes('/passes?documentId=')) return ok({});
    if (u.includes('/viewers/serverUid') && m === 'PATCH') {
      const body = JSON.parse(opts.body);
      assert.deepEqual(Object.keys(body.fields).sort(), ['at', 'pass'], 'viewer doc carries only pass + at (the board rules)');
      return ok({});
    }
    if (u.includes('/games?')) {
      assert.match(u, /mask\.fieldPaths=us/, 'reads only the fields it needs');
      return ok({ documents: docs });
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };
}

await test('only finished real games of this season come out, keyed by day', async () => {
  _resetForTests();
  const calls = [];
  fakeBoard([
    game('a', { status: S('final'), type: S('game'), date: S('2026-12-04'), opponent: S('Chester'), us: I(63), them: I(52) }),
    game('b', { status: S('final'), type: S('scrimmage'), date: S('2026-11-28'), opponent: S('Reading'), us: I(40), them: I(50) }),
    game('c', { status: S('live'), type: S('game'), date: S('2026-12-08'), opponent: S('Conestoga'), us: I(0), them: I(0) }),
    game('d', { status: S('upcoming'), type: S('game'), date: S('2026-12-10'), opponent: S('Ridley') }),
    game('e', { status: S('final'), type: S('game'), date: S('2026-01-28'), opponent: S('Conestoga'), us: I(55), them: I(61) }),
    game('f', { status: S('final'), date: S('2026-12-15'), opponent: S('Haverford'), us: I(70), them: I(60) }),
  ], calls);
  const f = await attitudeFinals('T1');
  assert.deepEqual(f, { '2026-12-04': { opp: 'Chester', us: 63, them: 52 }, '2026-12-15': { opp: 'Haverford', us: 70, them: 60 } });
  assert.ok(calls.some((c) => c.startsWith('PATCH') && c.includes('/viewers/serverUid')), 'registers as a viewer with its pass');
});

await test('read at most once a minute (second call is the memo)', async () => {
  const calls = [];
  fakeBoard([], calls);
  const f = await attitudeFinals('T1');
  assert.equal(calls.length, 0);
  assert.ok(f['2026-12-04']);
});

await test('no board login configured -> null, no network', async () => {
  _resetForTests();
  const keep = process.env.AB_SITE_PASSWORD;
  delete process.env.AB_SITE_PASSWORD;
  const calls = [];
  fakeBoard([], calls);
  assert.equal(await attitudeFinals('T1'), null);
  assert.equal(calls.length, 0);
  process.env.AB_SITE_PASSWORD = keep;
});

await test('a board error throws (the scores endpoint catches it and still answers)', async () => {
  _resetForTests();
  globalThis.fetch = async () => ({ ok: false, status: 500, json: async () => ({}) });
  await assert.rejects(() => attitudeFinals('T1'));
});

await test('boardResult matches the schedule game by day and opponent', () => {
  const finals = { '2026-12-04': { opp: 'Chester', us: 63, them: 52 }, '2026-12-28': { opp: 'University', us: 50, them: 49 } };
  assert.deepEqual(boardResult(finals, { opp: 'Chester', iso: '2026-12-04T19:00:00-05:00' }), { us: 63, them: 52 });
  assert.deepEqual(boardResult(finals, { opp: 'University (WA)', iso: '2026-12-28T09:00:00-07:00' }), { us: 50, them: 49 });
  assert.equal(boardResult(finals, { opp: 'Conestoga', iso: '2026-12-04T19:00:00-05:00' }), null, 'same day, other team');
  assert.equal(boardResult(finals, { opp: 'Chester', iso: '2026-12-05T19:00:00-05:00' }), null, 'other day');
  assert.equal(boardResult(finals, { opp: 'Cactus Jam', multi: true, iso: '2026-12-04T19:00:00-05:00' }), null, 'tournaments never match');
  assert.equal(boardResult(null, { opp: 'Chester', iso: '2026-12-04T19:00:00-05:00' }), null);
});

console.log(`\nfinals: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
