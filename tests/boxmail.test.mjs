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
for (const k of ['BOX_EMAIL_ALSO', 'SCOUT_EMAIL_ALSO', 'GAMEDAY_EMAIL_ALSO', 'COLLEGE_EMAIL_ALSO', 'MAIL_NEVER']) delete process.env[k];
const { boxFromBoard, buildBoxEmail, oppNamesFrom, boxMin, tenPackFromBoard, oppKey, boardOppNames } = await import('../api/_boxmail.js');
const { run, ready, boxRecipients, postgameRecipients, scoreOf, staffGame, SETTLE_MS, PENDING_MS } = await import('../api/box-email.js');
const { dropNever, neverSet } = await import('../api/_email.js');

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
    pictures: async () => [],            // no pictures: the email is the tables (the picture email has its own tests below)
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

// ---------------------------------------------------------------- 12/23/26: the postgame email to the coaches
// us: p1 12 points (four 3s), p2 10 (five 2s), p3 0 for 4; 9 of 13, 69%. them: #5 two 2s and two free
// throws (6), #11 a 3, one basket with no number; 4 of 6, 67%.
const rep = (n, f) => Array.from({ length: n }, f);
const PACK_LINEUP = [
  ...rep(4, () => shot('us', 'p1', '3', true)), ...rep(5, () => shot('us', 'p2', '2', true)), ...rep(4, () => shot('us', 'p3', '2', false)),
  shot('us', 'p1', 'ft', true), shot('us', 'p1', 'ft', false),
  shot('them', '5', '2', true), shot('them', '5', '2', true), shot('them', '5', 'ft', true), shot('them', '5', 'ft', true), shot('them', '11', '3', true),
  { kind: 'shot', side: 'them', shot: '2', made: true, period: 1, ts: ts++ }, shot('them', '11', '2', false), shot('them', '5', '2', false),
  stat('us', 'p1', 'ast'), stat('us', 'p2', 'ast'), stat('them', '5', 'ast'), stat('them', '5', 'ast'),
  stat('us', 'p3', 'to'), stat('them', '5', 'to'), stat('them', '11', 'to'), stat('them', '5', 'dreb'), stat('them', '5', 'dreb'),
];
const PACK_GAME = { id: 'g9', status: 'final', type: 'game', opponent: 'Radnor', date: '2026-12-20', loc: 'home', us: 23, them: 11, source: 'live', finalAt: 5000,
  totals: { p3: { dreb: 2, defl: 3, chgTaken: 1 }, p2: { oreb: 1, chgTaken: 1 } } };
const packOf = (game = PACK_GAME, team = { name: 'Lower Merion Aces' }, lineup = PACK_LINEUP) => {
  const box = boxFromBoard({ game, lineup, events: [], players: PLAYERS });
  return { box, pack: tenPackFromBoard({ game, lineup, events: [], team, box }) };
};

test('10 Pack: each war, the goals, and the count', () => {
  const { pack } = packOf();
  const by = Object.fromEntries(pack.items.map((i) => [i.label, [i.us ?? null, i.them ?? null, i.res]]));
  assert.deepEqual(Object.keys(by), ['Assist War', 'Board War', 'Turnover War', '3 Balls', 'FT War', 'FG%', 'Daily Double', 'Energy', 'Charges', 'Double Figures']);
  assert.deepEqual(by['Assist War'], ['2', '2', 'tie']);
  assert.deepEqual(by['Board War'], ['3', '2', 'win'], 'our rebounds come from the hustle totals, like the box score');
  assert.deepEqual(by['Turnover War'], ['1', '2', 'win'], 'fewer wins');
  assert.deepEqual(by['3 Balls'], ['4', '1', 'win']);
  assert.deepEqual(by['FT War'], ['1', '2', 'loss'], 'made free throws');
  assert.deepEqual(by['FG%'], ['69%', '67%', 'win']);
  assert.equal(by['Daily Double'][2], null, 'none picked for this game: not counted');
  assert.deepEqual(by.Energy, ['8', '', 'loss'], '8 hustle plays against the goal of 70');
  assert.deepEqual(by.Charges, ['2', '', 'win'], 'two charges is the goal');
  assert.deepEqual(by['Double Figures'], ['2', '', 'loss'], 'two players in double figures, the goal is three');
  assert.equal(pack.won, 5); assert.equal(pack.n, 9, 'the tie is counted as played, not as a win');
  assert.equal(packOf({ ...PACK_GAME, us: 0, them: 0 }, undefined, []).pack, null, 'nothing shot: no card');
});

test('10 Pack: energy uses the game goal, then the team goal, and the team\'s play weights', () => {
  const it = (g, t) => packOf(g, t).pack.items.find((i) => i.k === 'energy');
  assert.equal(it({ ...PACK_GAME, goal: 8 }).res, 'win'); assert.equal(it({ ...PACK_GAME, goal: 8 }).goal, '8+');
  assert.equal(it(PACK_GAME, { goal: 9 }).goal, '9+');
  assert.equal(it(PACK_GAME, { statPts: { chgTaken: 3, defl: 2 } }).us, '15', '2 charges at 3 and 3 deflections at 2, plus 3 rebounds');
});

test('10 Pack: the Daily Double, Stop #5, the typed total, and baskets with no number', () => {
  const dd = (d, lineup) => { const { pack } = packOf({ ...PACK_GAME, dd: d }, undefined, lineup); return { ...pack.items.find((i) => i.k === 'dd'), open: pack.open, n: pack.n }; };
  let x = dd({ nums: ['5', '11'], max: 20 });
  assert.equal(x.label, 'Daily Double'); assert.equal(x.them, '9', '#5 has 6 and #11 has 3'); assert.equal(x.limit, 'Under 20');
  assert.equal(x.res, 'check', 'under the number, but one of their baskets has no number'); assert.equal(x.open, 1); assert.equal(x.n, 9, 'a check is not counted');
  assert.equal(dd({ nums: ['5', '11'], max: 20, held: true }).res, 'win', "the coach's call");
  assert.equal(dd({ nums: ['5', '11'], max: 9 }).res, 'loss', 'at the number is a loss, numbers or not');
  x = dd({ nums: ['5'], max: 7 });
  assert.equal(x.label, 'Stop #5'); assert.equal(x.them, '6');
  assert.equal(dd({ nums: ['5', '11', '20'], max: 30 }).label, 'Tricky Triple');
  x = dd({ nums: [], pts: 31, max: 25, size: 3 });
  assert.equal(x.label, 'Tricky Triple'); assert.equal(x.them, '31'); assert.equal(x.res, 'loss'); assert.equal(x.open, 0, 'typed by a coach: nothing to check');
  const numbered = PACK_LINEUP.filter((l) => !(l.kind === 'shot' && l.side === 'them' && !l.onum));
  x = dd({ nums: ['5'], max: 7 }, numbered);
  assert.equal(x.res, 'win', 'every basket has a number'); assert.equal(x.n, 10);
  assert.equal(dd({ nums: [], max: 20 }).res, null, 'no numbers and no typed total is no Daily Double');
});

test('email: the 10 Pack section, escaped, and absent when there is no card', () => {
  const g = { ...PACK_GAME, opponent: 'Rad<nor', dd: { nums: ['5'], max: 7 } };
  const { box, pack } = packOf(g);
  const e = buildBoxEmail({ team: { name: 'Lower Merion Aces' }, game: g, box, pack, oppNames: { 5: 'Sam <i>Stone' } });
  assert.match(e.html, /10 Pack: 5 of 9/); assert.match(e.html, /Assist War/); assert.match(e.html, /Stop #5/);
  assert.match(e.html, /#5 S\. &lt;i&gt;Stone, under 7/, "their player's name is escaped");
  assert.ok(!e.html.includes('<i>Stone') && !e.html.includes('Rad<nor'), 'nothing from the data lands as HTML');
  assert.match(e.html, /1 of their baskets has no number/);
  assert.match(e.text, /10 PACK: 5 of 9\nTie: Assist War, 2 to 2\nWin: Board War, 3 to 2/);
  assert.match(e.text, /Check: Stop #5 \(#5 S\. <i>Stone, under 7\), they had 6/, 'the plain text part is plain text');
  assert.ok(e.html.indexOf('10 Pack: 5 of 9') < e.html.indexOf('Points and shooting'), 'above the box score');
  const none = buildBoxEmail({ team: { name: 'Lower Merion Aces' }, game: g, box });
  assert.ok(!none.html.includes('10 Pack') && !none.text.includes('10 PACK'));
  for (const bad of ['undefined', 'NaN', '—']) assert.ok(!e.html.includes(bad) && !e.text.includes(bad), bad);
});

test('who gets the postgame email: Adam, then the coaches; the never list always wins', () => {
  assert.deepEqual(postgameRecipients({}, 'adam@example.com'), ['adam@example.com'], 'no coach list set: Adam only');
  assert.deepEqual(postgameRecipients({ COLLEGE_EMAIL_ALSO: 'c1@example.com, c2@example.com' }, 'adam@example.com'), ['adam@example.com', 'c1@example.com', 'c2@example.com']);
  assert.deepEqual(postgameRecipients({ BOX_EMAIL_ALSO: 'only@example.com', COLLEGE_EMAIL_ALSO: 'c1@example.com' }, 'adam@example.com'), ['adam@example.com', 'only@example.com'], 'its own list wins');
  assert.deepEqual(postgameRecipients({ BOX_EMAIL_ALSO: 'Adam@Example.com, c1@example.com' }, 'adam@example.com'), ['adam@example.com', 'c1@example.com'], 'no repeats');
  const env = { COLLEGE_EMAIL_ALSO: 'c1@example.com, gone@aol.com, G.One.43@gmail.com, c2@example.com', MAIL_NEVER: 'gone@aol.com, gone43@gmail.com' };
  assert.deepEqual(postgameRecipients(env, 'adam@example.com'), ['adam@example.com', 'c1@example.com', 'c2@example.com'], 'both of his addresses are dropped, dots or not');
  assert.deepEqual(boxRecipients({ BOX_EMAIL_TO: 'gone@aol.com, a@example.com', MAIL_NEVER: 'GONE@aol.com' }, 'x@example.com'), ['a@example.com']);
  assert.deepEqual(dropNever(['a@example.com', 'b+tag@gmail.com', 'b@googlemail.com'], { MAIL_NEVER: 'b@gmail.com' }), ['a@example.com']);
  assert.deepEqual(dropNever(['a@example.com'], {}), ['a@example.com']);
  assert.equal(neverSet({ MAIL_NEVER: ' , not-an-address ,' }).size, 0);
  assert.equal(scoreOf('123:70-54'), '70-54'); assert.equal(scoreOf(''), '');
});

test('the other coach emails drop the never list too', async () => {
  const { scoutRecipients } = await import('../api/scout-email.js');
  const { gamedayRecipients } = await import('../api/gameday-email.js');
  const { collegeRecipients } = await import('../api/college-weekly.js');
  const env = { COLLEGE_EMAIL_ALSO: 'c1@example.com, gone@aol.com', MAIL_NEVER: 'gone@aol.com' };
  assert.deepEqual(scoutRecipients(env, 'adam@example.com'), ['adam@example.com', 'c1@example.com']);
  assert.deepEqual(gamedayRecipients(env, 'adam@example.com'), ['adam@example.com', 'c1@example.com']);
  assert.deepEqual(collegeRecipients(env, 'adam@example.com'), ['adam@example.com', 'c1@example.com']);
});

// A real game night for the staff tests: Monday 12/28/26, the game ends at 11:30 PM Eastern.
const NIGHT = Date.parse('2026-12-29T04:30:00Z');
const REAL = { ...GAME, date: '2026-12-28', us: 61, them: 50 };
const withEnv = async (env, fn) => { for (const [k, v] of Object.entries(env)) process.env[k] = v; try { await fn(); } finally { for (const k of Object.keys(env)) delete process.env[k]; } };
const STAFF = { COLLEGE_EMAIL_ALSO: 'c1@example.com, gone@aol.com, c2@example.com', MAIL_NEVER: 'gone@aol.com' };
const ALL = ['adam@example.com', 'c1@example.com', 'c2@example.com'];

test('staffGame: today or yesterday Eastern, and a game that was really played', () => {
  const at = new Date(NIGHT + 90e3);                                   // 11:31 PM Eastern on the 28th
  assert.equal(staffGame(REAL, at), true);
  assert.equal(staffGame({ ...REAL, date: '2026-12-27' }, at), true, 'yesterday: a late game, or one ended the next morning');
  assert.equal(staffGame({ ...REAL, date: '2026-12-26' }, at), false, 'older: a game reopened to fix a stat');
  assert.equal(staffGame({ ...REAL, date: '2026-12-29' }, at), false, 'a future date is not tonight');
  assert.equal(staffGame({ ...REAL, us: 4, them: 2 }, at), false, 'a test game with a few taps');
  assert.equal(staffGame({ ...REAL, us: 18, them: 12 }, at), true);
  assert.equal(staffGame({ ...REAL, date: '2026-12-28' }, new Date(NIGHT + 2 * 3600e3)), true, 'after midnight Eastern it is yesterday');
  assert.equal(staffGame({ ...REAL, date: undefined }, at), false);
});

test('cron: the coaches get a game once per score; the same score again is Adam only', async () => {
  await withEnv(STAFF, async () => {
    let fin = NIGHT, score = { us: 61, them: 50 };
    const w = world({ finals: () => [{ ...REAL, ...score, finalAt: fin }] });
    const to = () => w.st.mails.map((m) => m.to);
    let res = fakeRes(); await run(cronReq, res, new Date(fin + 90e3), w.deps);
    assert.deepEqual(to(), ALL, 'the staff, one copy each, never the address on the never list');
    assert.equal(res.body.out[0].delivered, 3); assert.equal(res.body.out[0].of, 3); assert.equal(res.body.out[0].staff, true);
    assert.equal(w.st.marker.sent.g1.staffScore, '61-50');
    assert.match(w.st.mails[1].html, /10 Pack: \d+ of \d+/, 'the 10 Pack is in it');
    res = fakeRes(); await run(cronReq, res, new Date(fin + 150e3), w.deps);
    assert.equal(w.st.mails.length, 3, 'nothing more the next minute');
    fin += 600e3;                                                           // reopened and ended again, same score
    res = fakeRes(); await run(cronReq, res, new Date(fin + 90e3), w.deps);
    assert.deepEqual(to().slice(3), ['adam@example.com'], 'the same score again: Adam only');
    assert.match(w.st.mails[3].subject, /^Updated box score/);
    fin += 600e3; score = { us: 63, them: 50 };                             // a late basket moved the score
    res = fakeRes(); await run(cronReq, res, new Date(fin + 90e3), w.deps);
    assert.deepEqual(to().slice(4), ALL, 'a new score: everyone gets the corrected box');
    fin += 600e3; score = { us: 61, them: 50 };                             // and it was taken off again: 61-50 is a score they were sent, but not the one they hold now
    res = fakeRes(); await run(cronReq, res, new Date(fin + 90e3), w.deps);
    assert.deepEqual(to().slice(7), ALL, 'back to the first score: the staff is told, so the box they hold is the right one');
    fin += 600e3;
    res = fakeRes(); await run(cronReq, res, new Date(fin + 90e3), w.deps);
    assert.deepEqual(to().slice(10), ['adam@example.com'], 'and that score once only');
  });
});

test('cron: an old game ended again, and a test game, never reach the coaches', async () => {
  await withEnv(STAFF, async () => {
    for (const g of [{ ...REAL, date: '2026-12-01' }, { ...REAL, us: 4, them: 2 }, { ...REAL, type: 'scrimmage', us: 6, them: 0 }]) {
      const w = world({ finals: () => [{ ...g, finalAt: NIGHT }] });
      const res = fakeRes(); await run(cronReq, res, new Date(NIGHT + 90e3), w.deps);
      assert.deepEqual(w.st.mails.map((m) => m.to), ['adam@example.com'], JSON.stringify([g.date, g.us, g.them]));
      assert.equal(res.body.out[0].staff, false); assert.equal(w.st.marker.sent.g1.staffScore, '');
    }
  });
});

test('cron: a run that dies after reaching the staff is taken over for Adam only, never a second copy to the coaches', async () => {
  await withEnv(STAFF, async () => {
    const w = world({ finals: () => [{ ...REAL, finalAt: NIGHT }] });
    // the sends go out, then every write of "sent" is lost: the claim stays pending
    const patch = w.deps.fsPatchVerified; let claims = 0;
    w.deps.fsPatchVerified = async (p, fields, n, opts) => (fields.sent.g1.state === 'pending' ? (claims++, patch(p, fields, n, opts)) : { ok: false, status: 500 });
    let res = fakeRes(); await run(cronReq, res, new Date(NIGHT + 90e3), w.deps);
    assert.deepEqual(w.st.mails.map((m) => m.to), ALL);
    assert.equal(w.st.marker.sent.g1.state, 'pending'); assert.equal(w.st.marker.sent.g1.staffScore, '61-50', 'the claim already says the staff has this score');
    res = fakeRes(); await run(cronReq, res, new Date(NIGHT + 90e3 + 60e3), w.deps);
    assert.equal(w.st.mails.length, 3, 'a minute later the claim is still fresh: nothing');
    w.deps.fsPatchVerified = patch;
    res = fakeRes(); await run(cronReq, res, new Date(NIGHT + 90e3 + PENDING_MS + 1e3), w.deps);
    assert.deepEqual(w.st.mails.map((m) => m.to).slice(3), ['adam@example.com'], 'the takeover: Adam only');
    assert.equal(w.st.marker.sent.g1.state, 'sent');
    res = fakeRes(); await run(cronReq, res, new Date(NIGHT + 90e3 + PENDING_MS + 61e3), w.deps);
    assert.equal(w.st.mails.length, 4, 'and that is the end of it');
  });
});

test('cron: a send that reaches nobody is tried again for the whole staff, once', async () => {
  await withEnv(STAFF, async () => {
    const w = world({ finals: () => [{ ...REAL, finalAt: NIGHT }] });
    let ok = false; w.deps.sendMail = async (m) => { w.st.mails.push(m); return ok; };
    let res = fakeRes(); await run(cronReq, res, new Date(NIGHT + 90e3), w.deps);
    assert.equal(w.st.marker.sent.g1.state, 'failed'); assert.equal(w.st.marker.sent.g1.staffScore, '', 'nobody got it: the staff is still owed it');
    assert.equal(w.st.mails.length, 3, 'one try each, no pointless second try when the service is down');
    ok = true; w.st.mails.length = 0;
    res = fakeRes(); await run(cronReq, res, new Date(NIGHT + 90e3 + 61e3), w.deps);
    assert.deepEqual(w.st.mails.map((m) => m.to), ALL);
    res = fakeRes(); await run(cronReq, res, new Date(NIGHT + 90e3 + 125e3), w.deps);
    assert.equal(w.st.mails.length, 3);
  });
});

test('cron: an address the mail service turns down gets one more try; the others are never sent twice', async () => {
  await withEnv({ BOX_EMAIL_ALSO: 'c1@example.com, c2@example.com' }, async () => {
    const w = world({ finals: () => [{ ...REAL, finalAt: NIGHT }] });
    let c1 = 0; w.deps.sendMail = async (m) => { w.st.mails.push(m); return m.to !== 'c1@example.com' || ++c1 > 1; };
    let res = fakeRes(); await run(cronReq, res, new Date(NIGHT + 90e3), w.deps);
    assert.deepEqual(w.st.mails.map((m) => m.to), ['adam@example.com', 'c1@example.com', 'c2@example.com', 'c1@example.com'], 'c1 again, after the others');
    assert.equal(res.body.out[0].delivered, 3); assert.equal(w.st.marker.sent.g1.state, 'sent');
    // turned down both times: the game is still done (the others have it), and it is logged, not sent round again
    const w2 = world({ finals: () => [{ ...REAL, finalAt: NIGHT }] });
    w2.deps.sendMail = async (m) => { w2.st.mails.push(m); return m.to !== 'c1@example.com'; };
    res = fakeRes(); await run(cronReq, res, new Date(NIGHT + 90e3), w2.deps);
    assert.equal(w2.st.mails.length, 4); assert.equal(res.body.out[0].delivered, 2); assert.equal(res.body.out[0].of, 3);
    assert.equal(w2.st.marker.sent.g1.state, 'sent');
    res = fakeRes(); await run(cronReq, res, new Date(NIGHT + 150e3), w2.deps);
    assert.equal(w2.st.mails.length, 4);
  });
});

test('Adam only, whatever the staff list says: a test send, an admin send, and the Hudl check', async () => {
  await withEnv({ ...STAFF, ADMIN_PASSWORD: 'admin-pw-for-tests', BOX_EMAIL_TO: 'gone@aol.com, adam@example.com' }, async () => {
    const w = world({ finals: () => [{ ...REAL, finalAt: NIGHT }] });
    let hudlTo = null;
    w.deps.hudlStep = async ({ deps }) => { hudlTo = deps.recipients(); return null; };
    const day = new Date(NIGHT).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
    let res = fakeRes(); await run({ headers: { authorization: 'Bearer test-cron-secret' }, query: { test: 'g1', on: day } }, res, new Date(NIGHT), w.deps);
    assert.deepEqual(w.st.mails.map((m) => m.to), ['adam@example.com'], 'the one-off test send: not the coaches, and not the never list even when it sits in BOX_EMAIL_TO');
    assert.match(w.st.mails[0].subject, /^\[TEST\]/); assert.equal(w.st.marker, null);
    res = fakeRes(); await run({ headers: { 'x-admin-key': 'admin-pw-for-tests' }, query: { send: '1', game: 'g1' } }, res, new Date(NIGHT), w.deps);
    assert.deepEqual(w.st.mails.map((m) => m.to), ['adam@example.com', 'adam@example.com'], 'the admin send');
    res = fakeRes(); await run(cronReq, res, new Date(NIGHT + 90e3), w.deps);
    assert.deepEqual(hudlTo, ['adam@example.com'], 'the Hudl check is handed the Adam only list');
    assert.deepEqual(w.st.mails.map((m) => m.to).slice(2), ALL, 'while the real box score that same minute went to the staff');
  });
});

test('the 10 Pack can never stop the box score: if it throws, the email goes without it', async () => {
  await withEnv(STAFF, async () => {
    const w = world({ finals: () => [{ ...REAL, finalAt: NIGHT }] });
    w.deps.tenPack = () => { throw new Error('boom'); };
    let res = fakeRes(); await run(cronReq, res, new Date(NIGHT + 90e3), w.deps);
    assert.equal(w.st.mails.length, 3); assert.ok(!w.st.mails[0].html.includes('10 Pack'));
    assert.match(w.st.mails[0].subject, /^Box score: Aces 61, Haverford 50/);
    // a card the email can't draw: same
    const w2 = world({ finals: () => [{ ...REAL, finalAt: NIGHT }] });
    w2.deps.tenPack = () => ({ won: 1, n: 1, items: [{ k: 'dd', label: 'Daily Double', res: 'win' }] });   // a Daily Double row with no numbers on it
    res = fakeRes(); await run(cronReq, res, new Date(NIGHT + 90e3), w2.deps);
    assert.equal(w2.st.mails.length, 3); assert.ok(!w2.st.mails[0].html.includes('10 Pack'));
  });
});

test('BOX_EMAIL_ALSO: its own list, or none to switch the coaches off', () => {
  assert.deepEqual(postgameRecipients({ BOX_EMAIL_ALSO: 'none', COLLEGE_EMAIL_ALSO: 'c1@example.com' }, 'adam@example.com'), ['adam@example.com']);
  assert.deepEqual(postgameRecipients({ BOX_EMAIL_ALSO: ' OFF ', COLLEGE_EMAIL_ALSO: 'c1@example.com' }, 'adam@example.com'), ['adam@example.com']);
  assert.deepEqual(postgameRecipients({ BOX_EMAIL_ALSO: '', COLLEGE_EMAIL_ALSO: 'c1@example.com' }, 'adam@example.com'), ['adam@example.com', 'c1@example.com'], 'empty means not set: the scouting list');
});

test('the never list reads addresses however they were typed', () => {
  const has = (v, a = 'gone@aol.com') => dropNever([a, 'keep@example.com'], { MAIL_NEVER: v }).length === 1;
  for (const v of ['gone@aol.com', ' GONE@AOL.COM ', '<gone@aol.com>', '"gone@aol.com"', 'Gone Person <gone@aol.com>', 'mailto:gone@aol.com', 'gone@aol.com.', 'x@example.org|gone@aol.com', 'x@example.org\ngone@aol.com', 'gone@aol.com;x@example.org']) assert.ok(has(v), v);
  assert.ok(has('g.one43@gmail.com', 'gone43@gmail.com')); assert.ok(has('gone43@gmail.com', 'G.One43+hoops@googlemail.com'));
  assert.ok(!has('gone@aol.co'), 'a different address is a different address');
  assert.ok(!has('one@aol.com'), 'no partial matches');
  assert.equal(neverSet({}).size, 0); assert.equal(neverSet({ MAIL_NEVER: 'nobody here' }).size, 0);
});

test('a play written with "__proto__" as its player or stat changes nothing but that play', () => {
  const bad = [
    { kind: 'shot', side: 'us', pid: '__proto__', shot: '3', made: true, period: 1, ts: 1 }, { kind: 'stat', side: 'us', pid: 'constructor', stat: 'ast', period: 1, ts: 2 },
    shot('us', 'p1', '2', true), shot('them', '5', '2', true),
  ];
  const game = { ...GAME, us: 5, them: 2, totals: JSON.parse('{"__proto__":{"oreb":5},"p3":{"dreb":2}}') };
  const box = boxFromBoard({ game, lineup: bad, events: [{ pid: '__proto__', stat: 'oreb', ts: 1 }, { pid: 'p3', stat: '__proto__', ts: 2 }], players: PLAYERS });
  const pack = tenPackFromBoard({ game, lineup: bad, events: [], team: {}, box });
  assert.equal({}.pts, undefined); assert.equal({}.fga, undefined); assert.equal({}.oreb, undefined, 'nothing landed on Object.prototype');
  assert.equal(box.usTot.pts, 5, 'the basket with no real player counts for the team'); assert.equal(box.rows.find((r) => r.key === 'team').t.pts, 3);
  assert.ok(pack && pack.items.every((i) => !/NaN|undefined/.test(JSON.stringify(i))));
  const e = buildBoxEmail({ team: {}, game, box, pack });
  assert.ok(!/NaN|undefined/.test(e.html));
});

// ---------------------------------------------------------------- 12/24/26: the board's pictures in the email
const JPEG = (n) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(n, 7)]);
const FOUR = () => [{ key: 'box-score', label: 'Box score', jpeg: JPEG(5000) }, { key: '10-pack', label: '10 Pack', jpeg: JPEG(4000) },
  { key: 'rate-3', label: 'Rate 3', jpeg: JPEG(3000) }, { key: 'attitude-board', label: 'Attitude Board', jpeg: JPEG(6000) }];

test('with pictures the email is pictures only: four inline, in order, no header block and no tables', async () => {
  await withEnv(STAFF, async () => {
    const w = world({ finals: () => [{ ...REAL, finalAt: NIGHT }] });
    let asked = null;
    w.deps.pictures = async (args) => { asked = args; return FOUR(); };
    const res = fakeRes(); await run(cronReq, res, new Date(NIGHT + 90e3), w.deps);
    assert.equal(w.st.mails.length, 3); assert.equal(res.body.out[0].pictures, 4);
    const m = w.st.mails[1];
    assert.deepEqual(m.attachments.map((a) => [a.content_id, a.filename, a.type, a.disposition]), [['pic-box-score', 'box-score.jpg', 'image/jpeg', 'inline'], ['pic-10-pack', '10-pack.jpg', 'image/jpeg', 'inline'],
      ['pic-rate-3', 'rate-3.jpg', 'image/jpeg', 'inline'], ['pic-attitude-board', 'attitude-board.jpg', 'image/jpeg', 'inline']]);
    assert.equal(Buffer.from(m.attachments[0].content, 'base64').length, 5004, 'the picture itself, base64');
    const at = ['cid:pic-box-score', 'cid:pic-10-pack', 'cid:pic-rate-3', 'cid:pic-attitude-board'].map((c) => m.html.indexOf(c));
    assert.ok(at.every((i) => i > 0) && at.join() === at.slice().sort((a, b) => a - b).join(), 'each picture once, in the order the board lists them');
    // Adam, 12/24/26, asked whether to keep tables under the pictures: "pictures only"
    for (const gone of ['10 Pack:', 'By quarter', 'Points and shooting', 'Rebounds and the rest', 'player by player', 'Leading scorers:</', '<th ']) assert.ok(!m.html.includes(gone), 'no ' + gone);
    assert.equal((m.html.match(/<img /g) || []).length, 4);
    const seen = m.html.replace(/<div style="display:none[^>]*>[^<]*<\/div>/, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    assert.equal(seen, 'From the Attitude Board. Press and hold a picture to save or share it.', 'the only words on the page are the one line under the pictures');
    assert.match(m.html, /<div style="display:none[^>]*>Aces 61, Haverford 50\. Final/, 'the line an inbox shows under the subject is there, unseen');
    assert.ok(m.html.indexOf('display:none') < at[0]);
    assert.equal((m.html.match(/<table/g) || []).length, (m.html.match(/<\/table>/g) || []).length); assert.equal((m.html.match(/<tr/g) || []).length, (m.html.match(/<\/tr>/g) || []).length); assert.equal((m.html.match(/<td/g) || []).length, (m.html.match(/<\/td>/g) || []).length);
    assert.match(m.html, /Aces 61, Haverford 50/, 'the score is still the headline');
    assert.match(m.text, /10 PACK: \d+ of \d+/, 'and the plain text part still has every number');
    assert.match(m.subject, /^Box score: Aces 61, Haverford 50/);
    assert.equal(asked.game.id, 'g1'); assert.equal(asked.players.length, PLAYERS.length); assert.ok(asked.lineup.length && asked.events.length, 'the board is handed the game as it was saved');
    assert.deepEqual(w.st.mails.map((x) => x.attachments.length), [4, 4, 4], 'every copy carries them');
  });
});

test('pictures can never stop the box score: none, a throw, junk or too big all send the tables', async () => {
  for (const [why, pictures] of [
    ['none', async () => []], ['a throw', async () => { throw new Error('no canvas on this machine'); }], ['not a list', async () => 'nope'],
    ['junk', async () => [{ key: 'box-score', label: 'x', jpeg: 'not a buffer' }, { key: '../etc', label: 'y', jpeg: JPEG(5000) }, null]],
    ['too big', async () => [{ key: 'box-score', label: 'Box score', jpeg: JPEG(7e6) }]],
  ]) {
    const w = world({ finals: () => [{ ...REAL, finalAt: NIGHT }] });
    w.deps.pictures = pictures;
    const res = fakeRes(); await run(cronReq, res, new Date(NIGHT + 90e3), w.deps);
    assert.equal(w.st.mails.length, 1, why); assert.equal(res.body.out[0].pictures, 0, why);
    assert.ok(w.st.mails[0].html.includes('Points and shooting') && !w.st.mails[0].html.includes('cid:'), why + ': the tables, and no picture that isn\'t there');
    assert.ok(!(w.st.mails[0].attachments || []).length, why);
  }
});

test('a picture id from anywhere but the board never reaches the page', () => {
  const box = boxFromBoard({ game: GAME, lineup: LINEUP, events: EVENTS, players: PLAYERS });
  const e = buildBoxEmail({ team: {}, game: GAME, box, pics: [{ cid: 'pic-ok', label: 'A <b>label' }, { cid: 'x" onerror="alert(1)', label: 'bad' }, null, { label: 'no id' }] });
  assert.equal((e.html.match(/<img /g) || []).length, 1); assert.match(e.html, /cid:pic-ok/); assert.match(e.html, /alt="A &lt;b&gt;label"/);
  assert.ok(!e.html.includes('onerror'));
});

test('the admin preview shows the pictures in the page, and a test send carries them', async () => {
  await withEnv({ ADMIN_PASSWORD: 'admin-pw-for-tests' }, async () => {
    const w = world({ finals: () => [{ ...REAL, finalAt: NIGHT }] });
    w.deps.pictures = async () => FOUR();
    let res = fakeRes(); await run({ headers: { 'x-admin-key': 'admin-pw-for-tests' }, query: { preview: '1', game: 'g1' } }, res, new Date(NIGHT), w.deps);
    assert.equal(res.body.pictures, 4); assert.ok(res.body.html.includes('data:image/jpeg;base64,') && !res.body.html.includes('cid:'));
    res = fakeRes(); await run({ headers: { 'x-admin-key': 'admin-pw-for-tests' }, query: { send: '1', game: 'g1' } }, res, new Date(NIGHT), w.deps);
    assert.equal(w.st.mails.length, 1); assert.equal(w.st.mails[0].attachments.length, 4); assert.match(w.st.mails[0].html, /cid:pic-box-score/);
  });
});

test('the real picture step runs end to end from the cron: the board\'s own four pictures on the email', async () => {
  await withEnv(STAFF, async () => {
    const w = world({ finals: () => [{ ...REAL, finalAt: NIGHT }] });
    delete w.deps.pictures;                                  // nothing injected: api/_abart draws them
    const res = fakeRes(); await run(cronReq, res, new Date(NIGHT + 90e3), w.deps);
    assert.equal(res.body.out[0].pictures, 4);
    const m = w.st.mails[0];
    assert.deepEqual(m.attachments.map((a) => a.content_id), ['pic-box-score', 'pic-10-pack', 'pic-rate-3', 'pic-attitude-board']);
    for (const a of m.attachments) { const b = Buffer.from(a.content, 'base64'); assert.ok(b[0] === 0xff && b[1] === 0xd8 && b.length > 40e3, a.filename + ' is a real JPEG'); }
    for (const a of m.attachments) assert.ok(m.html.includes('cid:' + a.content_id));
  });
});

test('the mail service turns the picture email down for everyone: the tables go in the same run', async () => {
  await withEnv(STAFF, async () => {
    const w = world({ finals: () => [{ ...REAL, finalAt: NIGHT }] });
    w.deps.pictures = async () => FOUR();
    w.deps.sendMail = async (m) => { w.st.mails.push(m); return !(m.attachments || []).length; };   // anything with pictures is refused
    const res = fakeRes(); await run(cronReq, res, new Date(NIGHT + 90e3), w.deps);
    assert.equal(w.st.mails.length, 6, 'three refused with pictures, then three with the tables');
    assert.ok(w.st.mails.slice(3).every((m) => !(m.attachments || []).length && m.html.includes('Points and shooting') && !m.html.includes('cid:')));
    assert.deepEqual(w.st.mails.slice(3).map((m) => m.to), ALL);
    assert.equal(res.body.out[0].delivered, 3); assert.equal(res.body.out[0].pictures, 0); assert.equal(w.st.marker.sent.g1.state, 'sent');
    const again = fakeRes(); await run(cronReq, again, new Date(NIGHT + 150e3), w.deps);
    assert.equal(w.st.mails.length, 6, 'and it is done');
  });
});

test('a picture step that never finishes is given up on, and the tables go', async () => {
  const w = world({ finals: () => [{ ...REAL, finalAt: NIGHT }] });
  w.deps.pictures = () => new Promise(() => {});              // hangs for ever
  w.deps.picMs = 40;
  const res = fakeRes(); await run(cronReq, res, new Date(NIGHT + 90e3), w.deps);
  assert.equal(w.st.mails.length, 1); assert.equal(res.body.out[0].pictures, 0);
  assert.ok(w.st.mails[0].html.includes('Points and shooting') && !w.st.mails[0].html.includes('cid:'));
});

test('pictures only: an updated box says so in one line above the pictures, and a name with a $ in it is just a name', () => {
  const box = boxFromBoard({ game: GAME, lineup: LINEUP, events: EVENTS, players: PLAYERS });
  const pics = [{ cid: 'pic-box-score', label: 'Box score' }, { cid: 'pic-10-pack', label: '10 Pack' }];
  const e = buildBoxEmail({ team: {}, game: { ...GAME, opponent: "St. $& <Joe's> $1" }, box, pics, updated: true });
  assert.match(e.html, /Updated: the game was reopened and ended again\. These are the corrected pictures\./);
  assert.ok(e.html.indexOf('Updated: the game') < e.html.indexOf('cid:pic-box-score'));
  assert.match(e.html, /Aces 8, St\. \$&amp; &lt;Joe's&gt; \$1 5\./, 'the opponent name lands as text, once, where it belongs');
  assert.equal((e.html.match(/<body /g) || []).length, 1); assert.ok(!e.html.includes("<Joe's>"));
  assert.match(e.subject, /^Updated box score: /);
  const first = buildBoxEmail({ team: {}, game: GAME, box, pics });
  assert.ok(!first.html.includes('Updated:'));
  for (const h of [e.html, first.html]) for (const t of ['table', 'tr', 'td', 'div']) assert.equal((h.match(new RegExp('<' + t + '[ >]', 'g')) || []).length, (h.match(new RegExp('</' + t + '>', 'g')) || []).length, t + ' tags balance');
});

test('their names come from the board\'s own roster for that opponent, then from our film', async () => {
  assert.equal(oppKey('University (WA)'), 'university-wa'); assert.equal(oppKey("St. Joseph's & Mary"), 'st-joseph-s-and-mary'); assert.equal(oppKey(''), 'opponent');
  assert.deepEqual(boardOppNames({ name: 'X', players: { 5: ' Sam Stone ', 11: 'Lee Long', abc: 'no', 123: 'no', 7: 9, 8: '  ' }, at: 1 }), { 5: 'Sam Stone', 11: 'Lee Long' });
  assert.deepEqual(boardOppNames(null), {}); assert.deepEqual(boardOppNames({ players: ['a'] }), {});
  const w = world({ finals: () => [{ ...REAL, finalAt: NIGHT }] });
  const base = w.deps.abDoc; const asked = [];
  w.deps.abDoc = async (t, path) => { asked.push(path); return path === 'opponents/haverford' ? { name: 'Haverford', players: { 5: 'Board Name', 11: 'Typed Byamanager' }, at: 1 } : base(t, path); };
  w.deps.fsGet = async () => ({ json: JSON.stringify({ teams: [{ slug: 'haverford', team: 'Haverford', players: [['5', 'Film Name', 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 4], ['30', 'Only Onfilm', 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2]] }] }) });
  let got = null;
  w.deps.pictures = async (args) => { got = args.oppNames; return []; };
  const res = fakeRes(); await run(cronReq, res, new Date(NIGHT + 90e3), w.deps);
  assert.ok(asked.includes('opponents/haverford'));
  assert.deepEqual(got, { 5: 'Board Name', 11: 'Typed Byamanager', 30: 'Only Onfilm' }, 'the board wins a number both have; film fills the rest');
  assert.match(w.st.mails[0].html, /B\. Name/, 'and the tables email uses them too');
  // the board refusing the read (or having no roster) is not a problem: film names only
  const w2 = world({ finals: () => [{ ...REAL, finalAt: NIGHT }] });
  const base2 = w2.deps.abDoc;
  w2.deps.abDoc = async (t, path) => { if (path.startsWith('opponents/')) throw new Error('ab_doc_403'); return base2(t, path); };
  const res2 = fakeRes(); await run(cronReq, res2, new Date(NIGHT + 90e3), w2.deps);
  assert.equal(w2.st.mails.length, 1); assert.equal(res2.body.sent, 1);
});
