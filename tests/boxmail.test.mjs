// Offline tests: the box score email after Finalize (api/_boxmail.js, api/box-email.js). Zero network.
// Made up players and plays only (this repo is public). The numbers were also checked against the
// Attitude Board's own box score code on every real final game (12/11/26: 7 of 7 matched exactly).
import assert from 'node:assert/strict';
import { test } from 'node:test';

process.env.CRON_SECRET = 'test-cron-secret';
process.env.ADMIN_EMAIL = 'adam@example.com';
process.env.AB_SITE_EMAIL = 'server@example.test';
process.env.AB_SITE_PASSWORD = 'not-a-real-password';
for (const k of ['BOX_EMAIL_TO', 'SCOUT_EMAIL_TO', 'GAMEDAY_EMAIL_TO', 'COLLEGE_EMAIL_TO']) delete process.env[k];
const { boxFromBoard, buildBoxEmail, oppNamesFrom, boxMin } = await import('../api/_boxmail.js');
const { run, ready, boxRecipients, SETTLE_MS, PENDING_MS } = await import('../api/box-email.js');

let ts = 1000;
const shot = (side, who, kind, made, period = 1) => ({ kind: 'shot', side, ...(side === 'us' ? { pid: who } : { onum: who }), shot: kind, made, period, ts: ts++ });
const stat = (side, who, s, period = 1) => ({ kind: 'stat', side, ...(side === 'us' ? { pid: who } : { onum: who }), stat: s, period, ts: ts++ });
const sub = (pid, on) => ({ kind: 'sub', side: 'us', pid, on, ts: ts++, period: 1 });
const PLAYERS = [
  { id: 'p1', name: 'Alex <b>Able', num: '3', active: true }, { id: 'p2', name: 'Ben Baker', num: '12', active: true },
  { id: 'p3', name: 'Cal Cole', num: '20', active: true }, { id: 'p4', name: 'Dan Dorn', num: '22', active: true },
  { id: 'p5', name: 'Eli East', num: '30', active: true }, { id: 'p6', name: 'Fin Ford', num: '41', active: true },
  { id: 'p7', name: 'Gus Gray', num: '44', active: true },   // never plays: no row
];
const LINEUP = [
  sub('p1', true), sub('p2', true), sub('p3', true), sub('p4', true), sub('p5', true),
  shot('us', 'p1', '3', true), shot('them', '5', '2', true), shot('us', 'p2', '2', false), stat('us', 'p1', 'ast'),
  shot('us', 'p2', 'ft', true), shot('us', 'p2', 'ft', false), stat('them', '5', 'to'),
  sub('p5', false), sub('p6', true),
  shot('us', 'p6', '2', true, 2), shot('them', '11', '3', true, 2), stat('us', 'p6', 'to', 2),
  shot('us', null, '2', true, 3),                                  // a basket with no name: the Team row
];
const GAME = { id: 'g1', status: 'final', type: 'game', opponent: 'Haverford', date: '2026-12-15', loc: 'away', us: 8, them: 5, source: 'live', finalAt: 5000,
  pfouls: { p1: 2, p4: 1 }, ofouls: { 5: 3, unk: 1 }, minutes: { p1: 20.4, p2: 18, p3: 16, p4: 16, p5: 8.25, p6: 0.3 }, totals: { p3: { oreb: 9 } } };
const EVENTS = [{ pid: 'p3', stat: 'oreb', ts: 1 }, { pid: 'p3', stat: 'dreb', ts: 2 }, { pid: 'p4', stat: 'stl', ts: 3 }, { pid: 'p1', stat: 'defl', ts: 4 }];

test('box score: lines, team row, opponents, quarters, starters, +/-', () => {
  const b = boxFromBoard({ game: GAME, lineup: LINEUP, events: EVENTS, players: PLAYERS });
  const r = Object.fromEntries(b.rows.map((x) => [x.key, x]));
  assert.deepEqual(b.rows.map((x) => x.key), ['p1', 'p6', 'p2', 'p3', 'p4', 'p5', 'team']);   // points, then rebounds; number order for ties
  assert.equal(r.p1.t.pts, 3); assert.equal(r.p1.t.fg3m, 1); assert.equal(r.p1.t.ast, 1); assert.equal(r.p1.t.pf, 2);
  assert.equal(r.p2.t.pts, 1); assert.equal(r.p2.t.fga, 1); assert.equal(r.p2.t.ftm, 1); assert.equal(r.p2.t.fta, 2);
  assert.equal(r.p3.t.oreb, 1, 'hustle events win over the saved totals'); assert.equal(r.p3.t.reb, 2);
  assert.equal(r.p4.t.stl, 1); assert.equal(r.p4.t.pf, 1);
  assert.equal(r.team.t.pts, 2);
  assert.ok(!r.p7, 'a player who never played has no row');
  assert.equal(b.usTot.pts, 8); assert.equal(b.themTot.pts, 5);
  assert.deepEqual(b.oppRows.map((o) => o.onum), ['11', '5', '']);
  assert.equal(b.oppRows[1].t.pf, 3); assert.equal(b.oppRows[1].t.to, 1); assert.equal(b.oppRows[2].t.pf, 1);
  assert.deepEqual(b.quarters, { 1: { us: 4, them: 2 }, 2: { us: 2, them: 3 }, 3: { us: 2, them: 0 } });
  assert.equal(b.starters, 5); assert.equal(r.p1.starter, true); assert.equal(r.p6.starter, false);
  assert.equal(r.p1.pm, 3, 'on for everything: +3 -2 +1 +2 -3 +2'); assert.equal(r.p5.pm, 2, 'subbed out after +3 -2 +1'); assert.equal(r.p6.pm, 1);
  assert.equal(r.p1.min, 20.4); assert.equal(boxMin(0.3), '0:18'); assert.equal(boxMin(20.4), '20');
});

test('minutes off for a game: no MIN column', () => {
  const b = boxFromBoard({ game: { ...GAME, noMins: true }, lineup: LINEUP, events: EVENTS, players: PLAYERS });
  assert.equal(b.anyMin, false);
  const e = buildBoxEmail({ team: { name: 'Lower Merion Aces' }, game: GAME, box: b });
  assert.ok(!e.html.includes('>MIN<'));
});

test('email: subject, escaping, opponent names, scrimmage and updated wording', () => {
  const b = boxFromBoard({ game: GAME, lineup: LINEUP, events: EVENTS, players: PLAYERS });
  const e = buildBoxEmail({ team: { name: 'Lower Merion Aces' }, game: GAME, box: b, oppNames: { 5: 'Zed Zane' } });
  assert.equal(e.subject, 'Box score: Aces 8, Haverford 5 (W)');
  assert.ok(!e.html.includes('<b>Able'), 'names are escaped'); assert.ok(e.html.includes('Alex &lt;b&gt;Able'));
  assert.ok(e.html.includes('Z. Zane') && e.html.includes('names come from our Hudl film'));
  assert.ok(e.html.includes('Starters') && e.html.includes('Bench') && e.html.includes('By quarter'));
  assert.ok(e.text.includes('BOX SCORE: Aces 8, Haverford 5'));
  const s = buildBoxEmail({ team: {}, game: { ...GAME, type: 'scrimmage', us: 5, them: 8 }, box: b, updated: true });
  assert.equal(s.subject, 'Updated box score: Aces 5, Haverford 8 (scrimmage)');
  assert.ok(s.html.includes('finalized again') && s.html.includes('do not count'));
});

test('opponent names from our Hudl box doc: the number he played the most games in', () => {
  const boxes = { teams: [{ slug: 'haverford', team: 'Haverford', players: [['5', 'Yul York', 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1], ['5', 'Zed Zane', 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2]] }] };
  assert.deepEqual(oppNamesFrom(boxes, 'Haverford'), { 5: 'Zed Zane' });
  assert.deepEqual(oppNamesFrom(boxes, 'Ridley'), {});
});

test('ready: final, quiet for a minute by the server clock, within a day, not a practice', () => {
  const now = 100_000_000;
  assert.equal(ready({ id: 'g1', status: 'final', finalAt: now - SETTLE_MS - 1 }, now), true);
  assert.equal(ready({ id: 'g1', status: 'final', finalAt: now - 30e3 }, now), false, 'too fresh: late plays may still land');
  assert.equal(ready({ id: 'g1', status: 'final', finalAt: now - 300e3, _ut: now - 20e3 }, now), false, 'a late play just landed: wait');
  assert.equal(ready({ id: 'g1', status: 'final', finalAt: now - 7 * 3600e3 }, now), true, 'a game that ended after midnight is still sent in the morning');
  assert.equal(ready({ id: 'g1', status: 'final', finalAt: now - 25 * 3600e3 }, now), false, 'too old');
  assert.equal(ready({ id: 'g1', status: 'live', finalAt: now - 120e3 }, now), false);
  assert.equal(ready({ id: 'g1', status: 'final', type: 'practice', finalAt: now - 120e3 }, now), false);
  assert.equal(ready({ id: '../x', status: 'final', finalAt: now - 120e3 }, now), false);
});

test('recipients: Adam only', () => {
  assert.deepEqual(boxRecipients({}, 'adam@example.com'), ['adam@example.com']);
  assert.deepEqual(boxRecipients({ BOX_EMAIL_TO: 'a@example.com; b@example.com', GAMEDAY_EMAIL_ALSO: 'coach@example.com' }, 'x@example.com'), ['a@example.com', 'b@example.com']);
});

// ---- the cron and admin paths, against a fake board and a fake marker doc
const fakeRes = () => { const r = { code: 0, body: null }; r.setHeader = () => {}; r.status = (c) => { r.code = c; return r; }; r.json = (b) => { r.body = b; return r; }; return r; };
const cronReq = { headers: { authorization: 'Bearer test-cron-secret' }, query: {} };
function world({ finals, sendOk = true, claimOk = true }) {
  const st = { marker: null, ut: 0, mails: [] };
  return { st, deps: {
    abConfigured: () => true,
    abFinalizedSince: async (_t, since) => finals().filter((g) => g.finalAt >= since),
    abDoc: async (_t, path) => (path === '' ? { name: 'Lower Merion Aces' } : finals().find((g) => path === 'games/' + g.id) || null),
    abAll: async (_t, path) => (path === 'players' ? PLAYERS : path.endsWith('/lineup') ? LINEUP : path.endsWith('/events') ? EVENTS : []),
    fsGet: async () => null,
    fsGetMeta: async () => (st.marker ? { doc: JSON.parse(JSON.stringify(st.marker)), updateTime: 't' + st.ut } : null),
    fsPatchVerified: async (_p, fields, _n, opts = {}) => {
      if (!claimOk) return { ok: false, status: 400 };
      if (!opts.ifUpdateTime) throw new Error('every marker write must be conditional');
      if (!st.marker || opts.ifUpdateTime !== 't' + st.ut) return { ok: false, status: 400 };
      st.marker = JSON.parse(JSON.stringify(fields)); st.ut++; return { ok: true };
    },
    fsCreateMarker: async (fields) => {
      if (!claimOk || st.marker) return { ok: false };
      st.marker = JSON.parse(JSON.stringify(fields)); st.ut++; return { ok: true };
    },
    emailConfigured: () => true,
    sendMail: async (m) => { st.mails.push(m); return sendOk; },
  } };
}

test('cron: sends once per Finalize, waits for late plays, sends again (Updated) after a re-Finalize', async () => {
  let fin = 1_000_000_000;
  const w = world({ finals: () => [{ ...GAME, finalAt: fin }] });
  let res = fakeRes(); await run(cronReq, res, new Date(fin + 30e3), w.deps);
  assert.equal(res.body.sent, 0, 'not yet: 30 seconds after Finalize'); assert.equal(w.st.mails.length, 0);
  res = fakeRes(); await run(cronReq, res, new Date(fin + 90e3), w.deps);
  assert.equal(res.body.sent, 1); assert.equal(w.st.mails.length, 1);
  assert.equal(w.st.mails[0].to, 'adam@example.com'); assert.match(w.st.mails[0].subject, /^Box score: Aces 8, Haverford 5/);
  assert.equal(w.st.marker.sent.g1.state, 'sent');
  res = fakeRes(); await run(cronReq, res, new Date(fin + 150e3), w.deps);
  assert.equal(w.st.mails.length, 1, 'the next minute does not send it again');
  fin += 600e3;                                                            // reopened and finalized again
  res = fakeRes(); await run(cronReq, res, new Date(fin + 90e3), w.deps);
  assert.equal(w.st.mails.length, 2); assert.match(w.st.mails[1].subject, /^Updated box score/);
});

test('cron: late plays that move the score send an Updated box once they settle', async () => {
  const fin = 1_500_000_000;
  let game = { ...GAME, finalAt: fin, _ut: fin };
  const w = world({ finals: () => [game] });
  let res = fakeRes(); await run(cronReq, res, new Date(fin + 90e3), w.deps);
  assert.equal(w.st.mails.length, 1);
  game = { ...game, us: 10, _ut: fin + 600e3 };                           // a phone's last basket lands 10 minutes later
  res = fakeRes(); await run(cronReq, res, new Date(fin + 630e3), w.deps);
  assert.equal(w.st.mails.length, 1, 'waits a minute after the late play');
  res = fakeRes(); await run(cronReq, res, new Date(fin + 700e3), w.deps);
  assert.equal(w.st.mails.length, 2); assert.match(w.st.mails[1].subject, /^Updated box score: Aces 10/);
});

test('cron: two runs at once with no marker yet send one email', async () => {
  const fin = 1_700_000_000;
  const w = world({ finals: () => [{ ...GAME, finalAt: fin }] });
  const [a, b] = [fakeRes(), fakeRes()];
  await Promise.all([run(cronReq, a, new Date(fin + 90e3), w.deps), run(cronReq, b, new Date(fin + 90e3), w.deps)]);
  assert.equal(w.st.mails.length, 1);
});

test('cron: a failed send backs off and gives up after 5 tries, and never touches other games', async () => {
  const fin = 2_000_000_000;
  const other = { key: 'x', state: 'sent', at: 1, tries: 1, next: 0, sentKey: 'x' };
  const w = world({ finals: () => [{ ...GAME, finalAt: fin }], sendOk: false });
  w.st.marker = { site: 'aces', sent: { gOld: other } }; w.st.ut = 1;
  let t = fin + 90e3;
  let res = fakeRes(); await run(cronReq, res, new Date(t), w.deps);
  assert.equal(w.st.marker.sent.g1.state, 'failed'); assert.equal(w.st.marker.sent.g1.tries, 1); assert.deepEqual(w.st.marker.sent.gOld, other);
  res = fakeRes(); await run(cronReq, res, new Date(t + 30e3), w.deps);
  assert.equal(w.st.mails.length, 1, 'waits out the backoff');
  for (const wait of [60e3, 120e3, 300e3, 900e3]) { t += wait + 1; res = fakeRes(); await run(cronReq, res, new Date(t), w.deps); }
  assert.equal(w.st.mails.length, 5); assert.equal(w.st.marker.sent.g1.tries, 5);
  t += 4 * 3600e3; res = fakeRes(); await run(cronReq, res, new Date(t), w.deps);
  assert.equal(w.st.mails.length, 5, 'gave up after 5'); assert.deepEqual(w.st.marker.sent.gOld, other);
});

test('cron: a claim whose run died is tried again after a few minutes; a lost claim sends nothing', async () => {
  const fin = 2_100_000_000;
  const w = world({ finals: () => [{ ...GAME, finalAt: fin }] });
  w.st.marker = { site: 'aces', sent: { g1: { key: `${fin}:8-5`, state: 'pending', at: fin + 70e3, tries: 1, next: 0, sentKey: '' } } }; w.st.ut = 1;
  let res = fakeRes(); await run(cronReq, res, new Date(fin + 120e3), w.deps);
  assert.equal(w.st.mails.length, 0, 'still fresh: another run may be sending');
  res = fakeRes(); await run(cronReq, res, new Date(fin + 70e3 + 181e3), w.deps);
  assert.equal(w.st.mails.length, 0, 'a run can last 300 s (the recap step runs in it): 3 minutes is not dead yet');
  res = fakeRes(); await run(cronReq, res, new Date(fin + 70e3 + PENDING_MS + 1e3), w.deps);
  assert.equal(w.st.mails.length, 1); assert.equal(w.st.marker.sent.g1.state, 'sent');
  assert.ok(PENDING_MS > 300e3, 'longer than the function limit');
  const l = world({ finals: () => [{ ...GAME, finalAt: fin }], claimOk: false });
  res = fakeRes(); await run(cronReq, res, new Date(fin + 90e3), l.deps);
  assert.equal(l.st.mails.length, 0);
});

test('cron: the players list failing does not stop the email', async () => {
  const fin = 2_200_000_000;
  const w = world({ finals: () => [{ ...GAME, finalAt: fin }] });
  const base = w.deps.abAll;
  w.deps.abAll = async (t, path) => { if (path === 'players') throw new Error('ab_list_403'); return base(t, path); };
  const res = fakeRes(); await run(cronReq, res, new Date(fin + 90e3), w.deps);
  assert.equal(res.body.sent, 1);
});

test('admin: preview and a [TEST] send to Adam, neither marks the game; no key is refused', async () => {
  const fin = 3_000_000_000;
  const w = world({ finals: () => [{ ...GAME, finalAt: fin }] });
  process.env.ADMIN_PASSWORD = 'admin-pw-for-tests';
  const adm = (query) => ({ headers: { 'x-admin-key': 'admin-pw-for-tests' }, query });
  let res = fakeRes(); await run(adm({ preview: '1', game: 'g1' }), res, new Date(fin + 5e3), w.deps);
  assert.equal(res.code, 200); assert.ok(res.body.html.includes('Haverford'));
  res = fakeRes(); await run(adm({ send: '1', game: 'g1' }), res, new Date(fin + 5e3), w.deps);
  assert.equal(res.body.sent, true); assert.match(w.st.mails[0].subject, /^\[TEST\] /); assert.equal(w.st.marker, null);
  res = fakeRes(); await run(adm({ preview: '1', game: '../x' }), res, new Date(fin), w.deps);
  assert.equal(res.code, 400);
  res = fakeRes(); await run({ headers: {}, query: {} }, res, new Date(fin), w.deps);
  assert.equal(res.code, 401);
});

test('one-off cron test entry: sends that game to Adam with [TEST], only on its own day, never marks it', async () => {
  const fin = 4_000_000_000;
  const w = world({ finals: () => [{ ...GAME, finalAt: fin }] });
  let res = fakeRes(); await run({ headers: cronReq.headers, query: { test: 'g1', on: '2026-12-11' } }, res, new Date('2026-12-12T02:00:00Z'), w.deps);
  assert.equal(res.body.sent, true); assert.match(w.st.mails[0].subject, /^\[TEST\] Box score/); assert.equal(w.st.marker, null);
  res = fakeRes(); await run({ headers: cronReq.headers, query: { test: 'g1', on: '2026-12-11' } }, res, new Date('2026-12-13T02:00:00Z'), w.deps);
  assert.equal(res.body.skipped, 'test_is_another_day'); assert.equal(w.st.mails.length, 1);
});

const { attFromBoard } = await import('../api/_boxmail.js');
test('Attitude Board: weighted totals, the board order, the scoring note, and it shows in the email', () => {
  const team = { name: 'Lower Merion Aces', statDefs: [{ key: 'defl', label: 'Deflections', abbr: 'DEF' }, { key: 'chgTaken', label: 'Charges Taken', abbr: 'CHG' }], statPts: { chgTaken: 3, bogus: 99 } };
  const events = [{ pid: 'p1', stat: 'defl' }, { pid: 'p1', stat: 'defl' }, { pid: 'p2', stat: 'chgTaken' }, { pid: 'p3', stat: 'defl' }];
  const a = attFromBoard({ game: { ...GAME, minutes: { p1: 10, p2: 5, p3: 20 } }, events, players: PLAYERS, team });
  assert.deepEqual(a.rows.slice(0, 3).map((r) => [r.pid, r.sum]), [['p2', 3], ['p1', 2], ['p3', 1]], 'sorted by attitude per minute: 0.6, 0.2, 0.05');
  assert.equal(a.note, 'In the totals, Charges Taken count 3.');
  const b = boxFromBoard({ game: GAME, lineup: LINEUP, events: EVENTS, players: PLAYERS });
  const e = buildBoxEmail({ team, game: GAME, box: b, att: a });
  assert.ok(e.html.includes('Attitude Board') && e.html.includes('WINNER') && e.html.includes('Att/Min') && e.html.includes('Charges Taken count 3'));
  assert.ok(e.text.includes('ATTITUDE BOARD') && e.text.includes('1. #12 Ben Baker: 3'));
  const none = attFromBoard({ game: { ...GAME, minutes: {} }, events: [], players: PLAYERS, team: {} });
  assert.equal(none.defs.length, 9, 'no stat list on the team: the board defaults');
});
