// Offline tests: Hudl's box score against ours (api/_hudlcheck.js) and its email step inside the
// box score cron. Zero network. Made up players only (this repo is public).
import assert from 'node:assert/strict';
import { test } from 'node:test';

process.env.CRON_SECRET = 'test-cron-secret';
process.env.ADMIN_EMAIL = 'adam@example.com';
process.env.AB_SITE_EMAIL = 'server@example.test';
process.env.AB_SITE_PASSWORD = 'not-a-real-password';
for (const k of ['BOX_EMAIL_TO', 'SCOUT_EMAIL_TO', 'GAMEDAY_EMAIL_TO', 'COLLEGE_EMAIL_TO']) delete process.env[k];
const { cleanRow, checkOf, buildHudlEmail, hintLine, hudlStep, CHECK_PATH, MAIL_PATH, HUDL_MAX_TRIES, HUDL_PENDING_MS } = await import('../api/_hudlcheck.js');
const { run } = await import('../api/box-email.js');

const ROW = { date: '2026-12-22', opp: 'Test High', game: 'g1', event: 'e1', final: '70-54', hudlFinal: '70-54', full: true, email: true, v: 'v1', more: 0,
  players: [{ num: '24', name: 'Alex <b>Able', diffs: [{ stat: 'Points', ours: 30, hudl: 28 }, { stat: 'Field goals', ours: '10-19', hudl: '9-18' }, { stat: 'Rebounds', ours: 3, hudl: 5 }] }, { num: '23', name: 'Ben Baker', diffs: [{ stat: 'Points', ours: 11, hudl: 13 }] }, { num: '9', name: 'Nobody', diffs: [] }],
  team: [{ stat: 'Rebounds', ours: 32, hudl: 34 }],
  scoring: [{ q: 3, score: '33-29', ours: '#24 Alex Able, 2 points', hudl: '#23 Ben Baker, 2 points', film: '56:46' }] };
const CLEAN = { ...ROW, date: '2026-12-28', opp: 'Clean High', players: [], team: [], scoring: [], v: 'c1' };
const docOf = (games) => ({ json: JSON.stringify({ pulled: '2026-12-24T02:00:00Z', games }) });

// a tiny Firestore: docs with update times, conditional writes
function store(initial = {}) {
  const docs = new Map(Object.entries(initial).map(([k, v]) => [k, { doc: v, ut: 't0' }]));
  let n = 0;
  const mail = [];
  const s = {
    docs, mail, sendOk: true, lose: false,
    fsGet: async (p) => (docs.has(p) ? docs.get(p).doc : null),
    fsGetMeta: async (p) => { s.metaReads = (s.metaReads || 0) + 1; if (s.fsGetMetaFail > 0) { s.fsGetMetaFail--; throw new Error('firestore_read_failed_503'); } return docs.has(p) ? { doc: docs.get(p).doc, updateTime: docs.get(p).ut } : null; },
    fsGetMetaFail: 0, patchFail: 0, withUt: true,
    fsPatchVerified: async (p, fields, tries, opts) => { if (s.lose) return { ok: false, status: 400 }; if (s.patchFail > 0) { s.patchFail--; return { ok: false, status: 503 }; } const cur = docs.get(p); if (opts && opts.ifUpdateTime && (!cur || cur.ut !== opts.ifUpdateTime)) return { ok: false, status: 400 }; const ut = 't' + ++n; docs.set(p, { doc: { ...(cur ? cur.doc : {}), ...fields }, ut }); return { ok: true, data: s.withUt ? { updateTime: ut } : {} }; },
    fsCreateMarker: async (fields) => { if (docs.has(MAIL_PATH)) return { ok: false }; docs.set(MAIL_PATH, { doc: fields, ut: 't' + ++n }); return { ok: true }; },
    sendMail: async (m) => { if (!s.sendOk) return false; mail.push(m); return true; },
    emailConfigured: () => true, recipients: () => ['adam@example.com'],
  };
  return s;
}
const AT = new Date('2026-12-24T03:10:00Z');           // a minute the step looks on
const later = (min) => new Date(AT.getTime() + min * 60e3);
const sentOf = (s) => (s.docs.get(MAIL_PATH) || { doc: {} }).doc.sent || {};

test('a check row is trimmed: bad dates, empty players and odd values go', () => {
  assert.equal(cleanRow({ ...ROW, date: 'Tuesday' }), null); assert.equal(cleanRow(null), null);
  const r = cleanRow({ ...ROW, opp: 'x'.repeat(200), players: ROW.players.concat({ num: '1', name: 'Odd', diffs: [{ stat: 'Points', ours: { a: 1 }, hudl: Infinity }] }) });
  assert.equal(r.opp.length, 60); assert.equal(r.n, 5, 'differences counted here, not trusted from the file');
  assert.deepEqual(r.players.map((p) => p.num), ['24', '23', '1']);
  assert.deepEqual(checkOf({ json: '{broken' }), { pulled: '', games: {} });
  assert.deepEqual(Object.keys(checkOf(docOf({ '2026-12-22': ROW, nope: ROW })).games), ['2026-12-22']);
});

test('the email: scoring first with the basket in question, names escaped, no dashes', () => {
  const e = buildHudlEmail(cleanRow(ROW));
  assert.equal(e.subject, 'Hudl check: Test High, 3 scoring differences and 1 other');
  assert.match(e.text, /3rd quarter, score 33-29: we have #24 Alex Able, 2 points\. Hudl has #23 Ben Baker, 2 points\. Film time 56:46\./);
  assert.ok(e.html.includes('Alex &lt;b&gt;Able') && !e.html.includes('Alex <b>Able'));
  assert.ok(e.html.indexOf('Scoring') < e.html.indexOf('Other stats'));
  assert.ok(!/[—–]/.test(e.subject + e.text));
  assert.equal(hintLine({ q: 5, score: '60-60', ours: '', hudl: '#3 Cal Cole, 3 points', film: '1:02:03' }), 'Overtime, score 60-60: Hudl has #3 Cal Cole, 3 points. We have nothing there. Film time 1:02:03.');
  assert.equal(buildHudlEmail(cleanRow({ ...ROW, players: [{ num: '4', name: 'Dan', diffs: [{ stat: 'Steals', ours: 1, hudl: 0 }] }], scoring: [], team: [] })).subject, 'Hudl check: Test High, 1 difference');
  assert.equal(buildHudlEmail(cleanRow({ ...ROW, players: [], team: [] })).subject, 'Hudl check: Test High, 1 basket credited differently', 'same totals, one basket to a different player');
  const ok = buildHudlEmail(cleanRow(CLEAN), { matches: true });
  assert.equal(ok.subject, 'Hudl check: Clean High now matches our box score');
});

test('one email per game, and only on the minutes it looks', async () => {
  const s = store({ [CHECK_PATH]: docOf({ '2026-12-22': ROW }) });
  assert.deepEqual(await hudlStep({ at: later(1), deps: s }), { skipped: 'not_this_minute' });
  assert.equal(s.mail.length, 0);
  const r = await hudlStep({ at: AT, deps: s });
  assert.equal(r.sent, 1); assert.equal(s.mail.length, 1); assert.equal(s.mail[0].to, 'adam@example.com');
  assert.equal(sentOf(s)['2026-12-22'].state, 'sent');
  for (const m of [10, 20, 30]) await hudlStep({ at: later(m), deps: s });
  assert.equal(s.mail.length, 1, 'the same check never goes out twice');
});

test('a clean game says nothing; a game not flagged for email says nothing', async () => {
  const s = store({ [CHECK_PATH]: docOf({ '2026-12-28': CLEAN, '2026-12-04': { ...ROW, date: '2026-12-04', email: false }, '2026-12-10': { ...ROW, date: '2026-12-10', full: false } }) });
  const r = await hudlStep({ at: AT, deps: s });
  assert.equal(r.sent, 0); assert.equal(s.mail.length, 0);
  assert.equal(s.docs.has(MAIL_PATH), false, 'nothing claimed either');
});

test('what differs changes: an Updated email. It all goes away: one "now matches" note', async () => {
  const s = store({ [CHECK_PATH]: docOf({ '2026-12-22': ROW }) });
  await hudlStep({ at: AT, deps: s });
  s.docs.set(CHECK_PATH, { doc: docOf({ '2026-12-22': { ...ROW, v: 'v2', players: ROW.players.slice(1), scoring: [] } }), ut: 'x' });
  await hudlStep({ at: later(10), deps: s });
  assert.equal(s.mail.length, 2); assert.match(s.mail[1].subject, /^Updated Hudl check: Test High, 1 scoring difference$/);
  s.docs.set(CHECK_PATH, { doc: docOf({ '2026-12-22': { ...ROW, v: 'v3', players: [], team: [], scoring: [] } }), ut: 'y' });
  await hudlStep({ at: later(20), deps: s });
  assert.equal(s.mail.length, 3); assert.equal(s.mail[2].subject, 'Hudl check: Test High now matches our box score');
  await hudlStep({ at: later(30), deps: s });
  s.docs.set(CHECK_PATH, { doc: docOf({ '2026-12-22': { ...ROW, v: 'v4', players: [], team: [], scoring: [] } }), ut: 'z' });
  await hudlStep({ at: later(40), deps: s });
  assert.equal(s.mail.length, 3, 'clean and already told: nothing more');
});

test('two runs at once: only the one whose claim lands sends', async () => {
  const s = store({ [CHECK_PATH]: docOf({ '2026-12-22': ROW }) });
  s.lose = true;                                   // the conditional write loses to another run
  s.docs.set(MAIL_PATH, { doc: { sent: {} }, ut: 'm0' });
  const r = await hudlStep({ at: AT, deps: s });
  assert.equal(r.sent, 0); assert.equal(s.mail.length, 0); assert.equal(r.out[0].skipped, 'claim_lost');
  // a claim that is still fresh belongs to another run
  const p = store({ [CHECK_PATH]: docOf({ '2026-12-22': ROW }), [MAIL_PATH]: { sent: { '2026-12-22': { v: 'v1', state: 'pending', at: AT.getTime() - 1000, tries: 1 } } } });
  await hudlStep({ at: AT, deps: p });
  assert.equal(p.mail.length, 0);
  // an old one: that run died around the send and may have sent. Marked unsure, never sent again.
  const r2 = await hudlStep({ at: new Date(AT.getTime() + HUDL_PENDING_MS + 4 * 60e3), deps: p });
  assert.equal(p.mail.length, 0); assert.equal(r2.out[0].skipped, 'unsure'); assert.equal(sentOf(p)['2026-12-22'].state, 'unsure');
  await hudlStep({ at: new Date(AT.getTime() + 40 * 60e3), deps: p });
  assert.equal(p.mail.length, 0);
  // but new differences for that game still go out
  p.docs.set(CHECK_PATH, { doc: docOf({ '2026-12-22': { ...ROW, v: 'v9' } }), ut: 'q' });
  await hudlStep({ at: new Date(AT.getTime() + 50 * 60e3), deps: p });
  assert.equal(p.mail.length, 1);
});

test('the email went out but recording it hit a database blip: still exactly one email', async () => {
  // the write that records "sent" fails twice, and the read in between fails once
  const s = store({ [CHECK_PATH]: docOf({ '2026-12-22': ROW }) });
  s.docs.set(MAIL_PATH, { doc: { sent: {} }, ut: 'm0' });
  const realSend = s.sendMail;
  s.sendMail = async (m) => { const ok = await realSend(m); s.patchFail = 2; s.fsGetMetaFail = 1; return ok; };
  await hudlStep({ at: AT, deps: s });
  assert.equal(s.mail.length, 1); assert.equal(sentOf(s)['2026-12-22'].state, 'sent', 'the retries got it recorded');
  for (const m of [10, 20, 30]) await hudlStep({ at: later(m), deps: s });
  assert.equal(s.mail.length, 1);
  // recording never lands at all (every write fails): the claim stays pending, then unsure. Never a second email.
  const t = store({ [CHECK_PATH]: docOf({ '2026-12-22': ROW }) });
  t.docs.set(MAIL_PATH, { doc: { sent: {} }, ut: 'm0' });
  const send2 = t.sendMail;
  t.sendMail = async (m) => { const ok = await send2(m); t.patchFail = 99; return ok; };
  await hudlStep({ at: AT, deps: t });
  assert.equal(t.mail.length, 1); assert.equal(sentOf(t)['2026-12-22'].state, 'pending');
  t.patchFail = 0; t.sendMail = send2;
  for (const m of [10, 20, 30, 40]) await hudlStep({ at: later(m), deps: t });
  assert.equal(t.mail.length, 1); assert.equal(sentOf(t)['2026-12-22'].state, 'unsure');
});

test('differences that flip back (A, B, A) send A once; the marker is read once a run', async () => {
  const s = store({ [CHECK_PATH]: docOf({ '2026-12-22': ROW }) });
  await hudlStep({ at: AT, deps: s });
  s.docs.set(CHECK_PATH, { doc: docOf({ '2026-12-22': { ...ROW, v: 'v2', players: ROW.players.slice(1) } }), ut: 'x' });
  await hudlStep({ at: later(10), deps: s });
  s.docs.set(CHECK_PATH, { doc: docOf({ '2026-12-22': ROW }) , ut: 'y' });
  await hudlStep({ at: later(20), deps: s });
  assert.equal(s.mail.length, 2, 'v1, v2, and v1 again is not a third email');
  // five games to send (three a run): one marker read, not one per game
  const games = {};
  for (const d of ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-03']) games[d] = { ...ROW, date: d };
  const m = store({ [CHECK_PATH]: docOf(games), [MAIL_PATH]: { sent: {} } });
  await hudlStep({ at: AT, deps: m });
  assert.equal(m.mail.length, 3); assert.equal(m.metaReads, 1);
  // a database that doesn't hand back the write time still works (it reads the marker again)
  const o = store({ [CHECK_PATH]: docOf(games), [MAIL_PATH]: { sent: {} } });
  o.withUt = false;
  await hudlStep({ at: AT, deps: o });
  assert.equal(o.mail.length, 3); assert.deepEqual(Object.values(sentOf(o)).map((e) => e.state), ['sent', 'sent', 'sent']);
});

test('a failed send is tried again, then given up on', async () => {
  const s = store({ [CHECK_PATH]: docOf({ '2026-12-22': ROW }) });
  s.sendOk = false;
  for (let i = 0; i < HUDL_MAX_TRIES + 3; i++) await hudlStep({ at: later(i * 10), deps: s });
  assert.equal(sentOf(s)['2026-12-22'].state, 'failed'); assert.equal(sentOf(s)['2026-12-22'].tries, HUDL_MAX_TRIES);
  s.sendOk = true;
  await hudlStep({ at: later(200), deps: s });
  assert.equal(s.mail.length, 0, 'given up: no surprise email days later');
  // one that fails once and then works
  const t = store({ [CHECK_PATH]: docOf({ '2026-12-22': ROW }) });
  t.sendOk = false; await hudlStep({ at: AT, deps: t });
  t.sendOk = true; await hudlStep({ at: later(10), deps: t });
  assert.equal(t.mail.length, 1); assert.equal(sentOf(t)['2026-12-22'].state, 'sent');
});

test('at most three emails a run, oldest game first', async () => {
  const games = {};
  for (const d of ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-03']) games[d] = { ...ROW, date: d, opp: 'Opp ' + d.slice(5) };
  const s = store({ [CHECK_PATH]: docOf(games) });
  assert.equal((await hudlStep({ at: AT, deps: s })).sent, 3);
  assert.deepEqual(s.mail.map((m) => m.subject.slice(12, 21)), ['Opp 12-28', 'Opp 12-29', 'Opp 12-30']);
  assert.equal((await hudlStep({ at: later(10), deps: s })).sent, 2);
  assert.equal(s.mail.length, 5);
});

// ---------------------------------------------------------------- inside the box score cron
function mockRes() { const r = { statusCode: 200, body: null, headers: {} }; r.status = (c) => { r.statusCode = c; return r; }; r.json = (j) => { r.body = j; return r; }; r.setHeader = (k, v) => { r.headers[k] = v; return r; }; return r; }
const cron = { method: 'GET', headers: { authorization: 'Bearer test-cron-secret' }, query: {} };

test('the box score cron runs the Hudl step, and a crash in it changes nothing', async () => {
  const s = store({ [CHECK_PATH]: docOf({ '2026-12-22': ROW }) });
  const deps = { abConfigured: () => true, abFinalizedSince: async () => [], abDoc: async () => null, abAll: async () => [], fsGet: s.fsGet, fsGetMeta: s.fsGetMeta, fsPatchVerified: s.fsPatchVerified, fsCreateMarker: async () => ({ ok: true }), fsCreateHudlMarker: s.fsCreateMarker, sendMail: s.sendMail, emailConfigured: () => true };
  const res = mockRes();
  await run(cron, res, AT, deps);
  assert.equal(res.statusCode, 200); assert.equal(res.body.sent, 0); assert.equal(res.body.hudl.sent, 1);
  assert.equal(s.mail.length, 1); assert.equal(s.mail[0].to, 'adam@example.com'); assert.match(s.mail[0].subject, /^Hudl check: Test High/);
  // off the 10 minute mark: not even a read
  let reads = 0;
  const res2 = mockRes();
  await run(cron, res2, later(3), { ...deps, fsGet: async (p) => { reads++; return s.fsGet(p); } });
  assert.equal(reads, 0); assert.equal(res2.body.hudl, undefined);
  // the step blowing up
  const res3 = mockRes();
  await run(cron, res3, later(10), { ...deps, hudlStep: async () => { throw new Error('boom'); } });
  assert.equal(res3.statusCode, 200); assert.deepEqual(res3.body, { ok: true, sent: 0 });
});
