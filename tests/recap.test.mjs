// Offline tests for the recap drafts: the facts and text handling (api/_recap.js), the writer's
// request (api/_recapwrite.js, with a stand in client), the draft step that runs after the box
// score email (api/_recapstep.js), the recap page's API (api/recap.js), the public feed
// (api/news.js) and the News merge (src/shared/newsMerge.js). Nothing leaves the process.
// Run: npm test   (or: node tests/recap.test.mjs)
import assert from 'node:assert/strict';
import * as fake from './_fake.js';
import * as R from '../api/_recap.js';
import { recapStep, recapEmail, recapRecipients, RECAP_TRIES } from '../api/_recapstep.js';
import { writeRecap, recapPrompt, RECAP_MODEL, SYSTEM } from '../api/_recapwrite.js';
import recapApi, { RECAP_MISS_LIMIT } from '../api/recap.js';
import newsApi from '../api/news.js';
import { mergeNews } from '../src/shared/newsMerge.js';
import { SITE_TAG } from '../api/_site.js';

fake.install();
let pass = 0, fail = 0;
function test(name, fn) {
  return Promise.resolve().then(() => { fake.reset(); return fn(); }).then(() => fake.assertClean()).then(
    () => { pass++; console.log('  ✓', name); },
    (e) => { fail++; console.log('  ✗', name, '\n       ', String(e && e.stack || e).split('\n').slice(0, 7).join('\n        ')); });
}
function mockRes() {
  const r = { statusCode: 200, body: null, headers: {} };
  r.status = (c) => { r.statusCode = c; return r; };
  r.json = (j) => { r.body = j; return r; };
  r.setHeader = (k, v) => { r.headers[k.toLowerCase()] = v; return r; };
  r.end = (b) => { if (typeof b === 'string') { try { r.body = JSON.parse(b); } catch { r.body = b; } } return r; };
  return r;
}

// ── a small game ─────────────────────────────────────────────────────────
const GID = 'gameUD1217', TEAM = 'team1';
const GAME = { id: GID, status: 'final', type: 'game', opponent: 'Upper Darby', us: 12, them: 8, date: '2026-12-17', finalAt: 1797550000000 };
const PLAYERS = [{ id: 'p24', name: 'Kyle Parrish', num: '24' }, { id: 'p5', name: 'Nile Ingram', num: '5' }];
const sh = (pid, shot, made, period, ts) => ({ kind: 'shot', side: 'us', pid, shot, made, period, ts });
const opp = (onum, shot, made, period, ts) => ({ kind: 'shot', side: 'them', onum, shot, made, period, ts });
const LINEUP = [
  sh('p24', '3', true, 1, 1), sh('p24', '2', true, 2, 2), sh('p24', 'ft', true, 3, 3), sh('p24', '2', false, 3, 4),
  sh('p5', '2', true, 3, 5), sh('p5', '2', true, 4, 6), sh('p5', '2', true, 4, 6.5), sh('p5', '3', false, 4, 7),
  { kind: 'stat', side: 'us', pid: 'p5', stat: 'ast', period: 1, ts: 8 }, { kind: 'stat', side: 'us', pid: 'p24', stat: 'reb', period: 2, ts: 9 },
  opp('3', '2', true, 1, 10), opp('3', '2', true, 2, 11), opp('11', '2', true, 3, 12), opp('11', '2', true, 4, 13),
];
// us 3+2+1+2+2+2 = 12 ; them 2+2+2+2 = 8 ; periods us 3,2,3,4 ; them 2,2,2,2
const SCHED = [
  { opp: 'Upper Darby', iso: '2026-12-17T17:15:00-05:00', home: false, neutral: false, conf: true, venue: 'Upper Darby HS', time: '5:15 PM' },
  { opp: 'Garnet Valley', iso: '2026-12-22T19:00:00-05:00', home: false, neutral: false, conf: true, venue: 'Garnet Valley HS', time: '7:00 PM' },
];
const TOURN = [{ name: 'Cactus Jam', days: ['2026-12-29', '2026-12-30'], venue: 'Phoenix, AZ' }];
const FINALS = { '2026-12-04': { opp: 'Chester', us: 63, them: 52 }, '2026-12-17': { opp: 'Upper Darby', us: 12, them: 8 }, '2026-12-30': { opp: 'Later', us: 1, them: 9 } };
const KEY = `${GAME.finalAt}:12-8`;
const BOXMARK = `scouting_meta/${SITE_TAG}_boxmail`;
const AT = new Date('2026-12-18T00:30:00Z');
const DRAFT = { headline: 'Parrish leads Aces past Upper Darby', body: ['Kyle Parrish scored six points and Lower Merion beat Upper Darby 12-8 on Thursday night in a Central League game.', 'Nile Ingram added four points for the Aces, who are 2-0.'], model: 'test-model' };
const seedBox = (state = 'sent', key = KEY) => fake.seed(BOXMARK, { site: SITE_TAG, sent: { [GID]: { key, state, at: 1, tries: 1 } } });
const recaps = () => R.recapsOf(fake.doc(R.RECAPS_PATH));
function deps(over = {}) {
  const calls = { write: 0, facts: '' };
  const d = {
    recapConfigured: () => true,
    abAll: async (_t, path) => (path === 'players' ? PLAYERS : path.endsWith('/lineup') ? LINEUP : []),
    abDoc: async () => null,
    attitudeFinals: async () => FINALS,
    loadAcesSchedule: async () => ({ games: SCHED, tournaments: TOURN }),
    writeRecap: async ({ facts, examples }) => { calls.write++; calls.facts = facts; calls.examples = examples; return DRAFT; },
    ...over,
  };
  return { d, calls };
}
const step = (d, at = AT, games = [GAME]) => recapStep({ team: TEAM, games, at, deps: d });
const post = (body) => { const res = mockRes(); return recapApi({ method: 'POST', headers: { 'x-real-ip': '203.0.113.9' }, body, query: {} }, res).then(() => res); };
const K = () => R.recapToken(GID);

console.log('\nrecap drafts: facts and text');
await test('the facts the writer gets: result, where, periods, record, lines, next game', () => {
  const box = { rows: [{ key: 'p24', name: 'Kyle Parrish', num: '24', starter: true, t: { pts: 22, fgm: 8, fga: 13, fg3m: 3, fg3a: 5, ftm: 3, fta: 4, reb: 5, ast: 6, stl: 2, blk: 0 } }, { key: 'team', name: 'Team', num: '', t: { reb: 3 } }],
    usTot: { fgm: 28, fga: 55, fg3m: 8, fg3a: 20, ftm: 11, fta: 15, reb: 30, ast: 16, stl: 9 },
    oppRows: [{ onum: '3', t: { pts: 14 } }, { onum: '', t: { pts: 2 } }], quarters: { 1: { us: 18, them: 10 }, 2: { us: 20, them: 12 }, 3: { us: 22, them: 14 }, 4: { us: 15, them: 14 } } };
  const f = R.recapFacts({ game: { ...GAME, us: 75, them: 50 }, box, oppNames: { 3: 'Case Davis' }, sched: SCHED, finals: { ...FINALS, '2026-12-17': { us: 75, them: 50 } } });
  assert.match(f, /^Result: Lower Merion 75, Upper Darby 50 \(Aces win\)\./);
  assert.match(f, /Date: Thursday, December 17, 2026\./);
  assert.match(f, /Where: away, Upper Darby HS\.\nThis was a Central League game\./);
  assert.match(f, /Score by period \(Lower Merion-Upper Darby\): Q1 18-10, Q2 20-12, Q3 22-14, Q4 15-14\.\nHalftime: Lower Merion 38, Upper Darby 22\./);
  assert.match(f, /Aces record after this game: 2-0 \(1-0 in the Central League\)\./);
  assert.match(f, /#24 Kyle Parrish: 22 points \(8-13 FG, 3-5 3PT, 3-4 FT\), 5 rebounds, 6 assists, 2 steals \(started\)/);
  assert.ok(!/Team:/.test(f), 'the team rebounds row is not a player');
  assert.match(f, /Upper Darby leading scorers:\n  Case Davis: 14 points/);
  assert.match(f, /Next game: Tuesday, December 22, 2026, at Garnet Valley\./, 'no tip time: a far away game is listed in Eastern time');
});
await test('period scores that do not add up to the final are left out, never guessed', () => {
  const box = { rows: [], quarters: { 1: { us: 18, them: 10 }, 2: { us: 20, them: 12 }, 3: { us: 22, them: 14 }, 4: { us: 10, them: 14 } } };
  assert.ok(!/Score by period|Halftime/.test(R.recapFacts({ game: { ...GAME, us: 75, them: 50 }, box })));
  assert.ok(!/Score by period/.test(R.recapFacts({ game: { ...GAME, us: 40, them: 22 }, box: { rows: [], quarters: { 1: { us: 18, them: 10 }, 3: { us: 22, them: 12 } } } })));
  const lost = R.recapFacts({ game: { ...GAME, us: 40, them: 60 }, box: { rows: [] } });
  assert.match(lost, /\(Aces loss\)/);
});
await test('reading the writer\'s answer and cleaning what gets saved', () => {
  const d = R.parseDraft('## "Aces roll past Upper Darby"\n\nFirst paragraph\nwraps here.\n\n\nSecond paragraph.\n');
  assert.deepEqual(d, { headline: 'Aces roll past Upper Darby', body: ['First paragraph wraps here.', 'Second paragraph.'] });
  assert.equal(R.parseDraft('Headline: Big win\n\nBody.').headline, 'Big win');
  const c = R.cleanRecap({ headline: '  A\u0007 headline \n second line ', body: 'One.\n\nTwo\twith  spaces.\n\n\n' });
  assert.deepEqual(c, { headline: 'A headline second line', body: ['One.', 'Two with spaces.'] });
  assert.equal(R.cleanRecap({ headline: 'x'.repeat(300), body: ['y'] }).headline.length, 140);
  assert.equal(R.recapOk({ headline: 'Hi there', body: ['short'] }), false);
  assert.equal(R.recapOk(DRAFT), true);
});
await test('the link code opens one recap only', () => {
  const k = R.recapToken(GID);
  assert.equal(k.length, 40);
  assert.equal(R.tokenOk(GID, k), true);
  assert.equal(R.tokenOk('otherGame', k), false);
  assert.equal(R.tokenOk(GID, k.slice(0, 39) + (k[39] === 'a' ? 'b' : 'a')), false);
  assert.equal(R.tokenOk(GID, ''), false);
  assert.equal(R.recapToken(GID, ''), '', 'no secret, no code');
  assert.equal(R.recapToken('bad id!'), '');
});

console.log('\nrecap drafts: the writer');
await test('the request: model, fallback, effort, facts and the coach\'s posted recaps', async () => {
  let seen = null;
  const client = { beta: { messages: { create: async (req) => { seen = req; return { stop_reason: 'end_turn', model: 'claude-opus-5-5', content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: 'Aces win — again\n\nLower Merion won 75–50 — its fifth straight. ' + 'More words here to be long enough for a real paragraph of a recap.' }] }; } } } };
  const out = await writeRecap({ facts: 'Result: Lower Merion 75, Upper Darby 50 (Aces win).', examples: [DRAFT] }, client);
  assert.equal(seen.model, RECAP_MODEL); assert.equal(RECAP_MODEL, 'claude-opus-5-5');
  assert.deepEqual(seen.betas, ['server-side-fallback-2026-07-01']); assert.equal(seen.fallbacks, 'default');
  assert.deepEqual(seen.output_config, { effort: 'medium' });
  assert.equal(seen.system, SYSTEM);
  assert.equal('thinking' in seen, false, 'thinking is always on for this model: nothing to send');
  assert.match(seen.messages[0].content, /<game_facts>\nResult: Lower Merion 75, Upper Darby 50/);
  assert.match(seen.messages[0].content, /<posted_recap>\nParrish leads Aces past Upper Darby/);
  assert.equal(out.headline, 'Aces win, again');
  assert.match(out.body[0], /^Lower Merion won 75-50, its fifth straight\./, 'no long dashes; a score keeps its hyphen');
  assert.ok(!/posted_recap/.test(recapPrompt('facts', [])));
});
await test('a refusal, a cut off answer or the wrong shape is a failure, not a draft', async () => {
  const reply = (stop_reason, text) => ({ beta: { messages: { create: async () => ({ stop_reason, content: [{ type: 'text', text }] }) } } });
  await assert.rejects(() => writeRecap({ facts: 'x' }, reply('refusal', '')), /writer_declined/);
  await assert.rejects(() => writeRecap({ facts: 'x' }, reply('max_tokens', 'Head\n\nBody')), /writer_cut_off/);
  await assert.rejects(() => writeRecap({ facts: 'x' }, reply('end_turn', 'Just one short line')), /writer_wrong_shape/);
});

console.log('\nrecap drafts: after the box score email');
await test('drafts once the box score has gone out, saves a draft, emails the link', async () => {
  seedBox();
  const { d, calls } = deps();
  const r = await step(d);
  assert.deepEqual(r, { game: GID, drafted: true, updated: false, delivered: 1 });
  assert.equal(calls.write, 1);
  assert.match(calls.facts, /Result: Lower Merion 12, Upper Darby 8 \(Aces win\)\./);
  assert.match(calls.facts, /Score by period \(Lower Merion-Upper Darby\): Q1 3-2, Q2 2-2, Q3 3-2, Q4 4-2\./);
  assert.match(calls.facts, /#24 Kyle Parrish: 6 points \(2-3 FG, 1-1 3PT, 1-1 FT\), 1 rebound \(started\)|#24 Kyle Parrish: 6 points \(2-3 FG, 1-1 3PT, 1-1 FT\), 1 rebound$/m);
  const rec = recaps()[GID];
  assert.deepEqual([rec.state, rec.headline, rec.opp, rec.us, rec.them, rec.date, rec.key, rec.edited], ['draft', DRAFT.headline, 'Upper Darby', 12, 8, '2026-12-17', KEY, false]);
  assert.ok(rec.emailed_at);
  const [m] = fake.mails();
  assert.equal(fake.mails().length, 1);
  assert.deepEqual(m.to, ['admin@test.local']);
  assert.equal(m.subject, 'Recap draft: Lower Merion 12, Upper Darby 8');
  const html = m.content.find((c) => c.type === 'text/html').value;
  assert.ok(html.includes(`/recap.html?id=${GID}&amp;k=${K()}`));
  assert.ok(html.includes('Parrish leads Aces past Upper Darby'));
  // nothing public yet
  const news = mockRes();
  await newsApi({ method: 'GET', headers: {}, query: {} }, news);
  assert.deepEqual(news.body, { posts: [] });
});
await test('a second run does nothing; no key, a scrimmage or an unsent box score do nothing', async () => {
  seedBox();
  const a = deps();
  await step(a.d);
  const again = await step(a.d, new Date(AT.getTime() + 60000));
  assert.deepEqual(again, { skipped: 'nothing_to_draft' });
  assert.equal(a.calls.write, 1); assert.equal(fake.mails().length, 1);
  fake.reset(); seedBox();
  const off = deps({ recapConfigured: () => false });
  assert.deepEqual(await step(off.d), { skipped: 'writer_not_configured' });
  assert.equal(fake.doc(R.RECAPS_PATH), null);
  const scrim = deps();
  assert.deepEqual(await step(scrim.d, AT, [{ ...GAME, type: 'scrimmage' }]), { skipped: 'no_games' });
  fake.reset(); seedBox('pending');
  const wait = deps();
  assert.deepEqual(await step(wait.d), { skipped: 'nothing_to_draft' });
  fake.reset(); seedBox('sent', 'older:1-1');
  assert.deepEqual(await step(deps().d), { skipped: 'nothing_to_draft' }, 'the box score for THIS score has not gone out');
});
await test('a failed try waits 5, 15, 60 minutes and stops after four', async () => {
  seedBox();
  const bad = deps({ writeRecap: async () => { throw new Error('writer_declined'); } });
  const r1 = await step(bad.d);
  assert.deepEqual(r1, { game: GID, error: 'writer_declined', tries: 1 });
  assert.equal(recaps()[GID].state, 'failed');
  const min = (n) => new Date(AT.getTime() + n * 60000);
  assert.deepEqual(await step(bad.d, min(4)), { skipped: 'nothing_to_draft' });
  assert.equal((await step(bad.d, min(6))).tries, 2);
  assert.deepEqual(await step(bad.d, min(15)), { skipped: 'nothing_to_draft' });
  assert.equal((await step(bad.d, min(22))).tries, 3);
  assert.equal((await step(bad.d, min(90))).tries, 4);
  assert.equal(RECAP_TRIES, 4);
  assert.deepEqual(await step(bad.d, min(600)), { skipped: 'nothing_to_draft' }, 'gave up');
  assert.equal(fake.mails().length, 0);
  // and a good try after a bad one works
  fake.reset(); seedBox();
  let n = 0;
  const flaky = deps({ writeRecap: async () => { if (!n++) throw new Error('timeout'); return DRAFT; } });
  await step(flaky.d);
  assert.equal((await step(flaky.d, min(6))).drafted, true);
});
await test('another run already writing: this one stays out; a dead claim is picked up', async () => {
  seedBox();
  fake.seed(R.RECAPS_PATH, { site: SITE_TAG, json: JSON.stringify({ [GID]: { id: GID, key: KEY, state: 'drafting', at: AT.getTime() - 60000, tries: 1 } }) });
  const a = deps();
  assert.deepEqual(await step(a.d), { skipped: 'nothing_to_draft' });
  const later = await step(a.d, new Date(AT.getTime() + 7 * 60000));
  assert.equal(later.drafted, true);
  assert.equal(recaps()[GID].tries, 2);
});
await test('posted, thrown away or already changed recaps are never rewritten; an untouched one is, after a new score', async () => {
  for (const [state, edited] of [['posted', false], ['dropped', false], ['draft', true]]) {
    fake.reset(); seedBox('sent', `${GAME.finalAt}:14-8`);
    fake.seed(R.RECAPS_PATH, { site: SITE_TAG, json: JSON.stringify({ [GID]: { ...DRAFT, id: GID, key: KEY, state, edited, date: '2026-12-17', opp: 'Upper Darby', us: 12, them: 8 } }) });
    const a = deps();
    assert.deepEqual(await step(a.d, AT, [{ ...GAME, us: 14 }]), { skipped: 'nothing_to_draft' }, state);
    assert.equal(a.calls.write, 0);
  }
  fake.reset(); seedBox('sent', `${GAME.finalAt}:14-8`);
  fake.seed(R.RECAPS_PATH, { site: SITE_TAG, json: JSON.stringify({ [GID]: { ...DRAFT, id: GID, key: KEY, state: 'draft', edited: false, date: '2026-12-17', opp: 'Upper Darby', us: 12, them: 8, emailed_at: 'x' } }) });
  const b = deps();
  const r = await step(b.d, AT, [{ ...GAME, us: 14 }]);
  assert.deepEqual([r.drafted, r.updated], [true, true]);
  assert.equal(fake.mails()[0].subject, 'Updated recap draft: Lower Merion 14, Upper Darby 8');
});
await test('the email failed: the draft is kept and the email is tried again', async () => {
  seedBox();
  fake.state.opts.fail.sendgrid = 500;
  const a = deps();
  const r = await step(a.d);
  assert.deepEqual([r.drafted, r.delivered], [true, 0]);
  assert.equal(recaps()[GID].state, 'draft'); assert.equal(recaps()[GID].emailed_at, undefined);
  fake.state.opts.fail.sendgrid = 0;
  assert.deepEqual(await step(a.d, new Date(AT.getTime() + 60000)), { skipped: 'nothing_to_draft' }, 'not yet: 2 minutes apart');
  const again = await step(a.d, new Date(AT.getTime() + 3 * 60000));
  assert.deepEqual(again, { game: GID, emailed: true, retry: true });
  assert.equal(a.calls.write, 1, 'the words are not written twice');
  assert.ok(recaps()[GID].emailed_at);
  assert.deepEqual(recapRecipients({ RECAP_EMAIL_TO: 'a@b.co, c@d.co' }), ['a@b.co', 'c@d.co']);
});

console.log('\nrecap drafts: the page and the News feed');
await test('read, change, post, take down, throw away, bring back', async () => {
  seedBox(); await step(deps().d);
  const read = await post({ id: GID, k: K(), action: 'read' });
  assert.equal(read.statusCode, 200);
  assert.deepEqual([read.body.recap.state, read.body.recap.headline, read.body.recap.us], ['draft', DRAFT.headline, 12]);
  assert.equal('key' in read.body.recap, false); assert.equal('model' in read.body.recap, false);
  const saved = await post({ id: GID, k: K(), action: 'save', headline: 'Aces handle Upper Darby', body: DRAFT.body.join('\n\n') });
  assert.deepEqual([saved.statusCode, saved.body.recap.headline, saved.body.recap.edited, saved.body.recap.state], [200, 'Aces handle Upper Darby', true, 'draft']);
  const posted = await post({ id: GID, k: K(), action: 'post', headline: 'Aces handle Upper Darby', body: DRAFT.body.join('\n\n') });
  assert.equal(posted.body.recap.state, 'posted'); assert.ok(posted.body.recap.posted_at);
  const news = mockRes();
  await newsApi({ method: 'GET', headers: {}, query: {} }, news);
  assert.equal(news.body.posts.length, 1);
  assert.deepEqual(news.body.posts[0], { id: 'recap-2026-12-17-upper-darby', date: 'December 17, 2026', sortKey: 20261217, category: 'Game Recap', title: 'Aces handle Upper Darby',
    excerpt: 'Kyle Parrish scored six points and Lower Merion beat Upper Darby 12-8 on Thursday night in a Central League game.', body: DRAFT.body, score: { us: 12, them: 8, opp: 'Upper Darby' } });
  assert.match(news.headers['cache-control'], /s-maxage=60, stale-while-revalidate=30/);
  assert.equal((await post({ id: GID, k: K(), action: 'drop' })).body.error, 'take_it_down_first');
  assert.equal((await post({ id: GID, k: K(), action: 'unpost' })).body.recap.state, 'draft');
  const empty = mockRes();
  await newsApi({ method: 'GET', headers: {}, query: {} }, empty);
  assert.deepEqual(empty.body.posts, []);
  assert.equal((await post({ id: GID, k: K(), action: 'drop' })).body.recap.state, 'dropped');
  assert.equal((await post({ id: GID, k: K(), action: 'restore' })).body.recap.state, 'draft');
  assert.equal((await post({ id: GID, k: K(), action: 'save', headline: 'Hi', body: 'short' })).body.error, 'too_short');
  assert.equal((await post({ id: GID, k: K(), action: 'publish' })).statusCode, 400);
});
await test('a wrong code opens nothing, and too many lock that network out', async () => {
  seedBox(); await step(deps().d);
  const wrong = await post({ id: GID, k: 'x'.repeat(40), action: 'read' });
  assert.deepEqual([wrong.statusCode, wrong.body.error], [401, 'bad_link']);
  assert.equal((await post({ id: 'someOtherGame', k: K(), action: 'read' })).statusCode, 401, 'a code is for one game');
  assert.equal((await post({ id: GID, action: 'read' })).statusCode, 401);
  for (let i = 0; i < RECAP_MISS_LIMIT; i++) await post({ id: GID, k: 'y'.repeat(40), action: 'post', headline: 'Hacked headline', body: 'z'.repeat(100) });
  const lockedOut = await post({ id: GID, k: 'q'.repeat(40), action: 'read' });
  assert.equal(lockedOut.statusCode, 429, 'more wrong codes from that network are refused');
  const coach = await post({ id: GID, k: K(), action: 'read' });
  assert.equal(coach.statusCode, 200, 'the right code always gets in, whoever else is on the Wi-Fi');
  assert.equal(recaps()[GID].state, 'draft'); assert.equal(recaps()[GID].headline, DRAFT.headline);
  const res = mockRes();
  await recapApi({ method: 'POST', headers: { 'x-real-ip': '198.51.100.7' }, body: { id: GID, k: 'q'.repeat(40), action: 'read' }, query: {} }, res);
  assert.equal(res.statusCode, 401, 'another network is not locked out, just wrong');
  const del = mockRes();
  await recapApi({ method: 'DELETE', headers: {}, body: {}, query: {} }, del);
  assert.equal(del.statusCode, 405);
});
await test('the News merge: newest posted recap leads, built in stories follow', () => {
  const builtIn = [{ id: 'title-2025', sortKey: 20250215, featured: true, title: 'Title', body: ['x'] }, { id: 'welcome', sortKey: 20240901, title: 'Welcome', body: ['x'] }];
  assert.deepEqual(mergeNews(builtIn, []).map((p) => [p.id, !!p.featured]), [['title-2025', true], ['welcome', false]]);
  const posted = [{ id: 'recap-a', sortKey: 20261204, title: 'A', body: ['x'] }, { id: 'recap-b', sortKey: 20261217, title: 'B', body: ['x'] }, { id: 'broken' }];
  assert.deepEqual(mergeNews(builtIn, posted).map((p) => [p.id, !!p.featured]), [['recap-b', true], ['recap-a', false], ['title-2025', false], ['welcome', false]]);
  assert.deepEqual(mergeNews(builtIn, null).length, 2);
});
await test('the email and the feed never carry a draft\'s code or other games', () => {
  const e = recapEmail({ recap: { ...DRAFT, us: 12, them: 8, opp: 'Upper <b>Darby</b>' }, link: 'https://x.test/recap.html?id=a&k=b' });
  assert.ok(e.html.includes('Upper &lt;b&gt;Darby&lt;/b&gt;'));
  assert.ok(e.text.includes('Edit and post: https://x.test/recap.html?id=a&k=b'));
  const items = R.postedNews({ a: { ...DRAFT, state: 'draft', date: '2026-12-17', opp: 'X', us: 1, them: 0 }, b: { ...DRAFT, state: 'dropped', date: '2026-12-10', opp: 'Y' }, c: { state: 'posted' } });
  assert.deepEqual(items, []);
});

console.log('\nrecap drafts: second review fixes');
await test('next game: a tournament day comes first when it is sooner; the record counts this season only', () => {
  const box = { rows: [] };
  const dec28 = R.recapFacts({ game: { ...GAME, date: '2026-12-28' }, box, sched: SCHED.concat([{ opp: 'Coatesville', iso: '2027-01-03T14:00:00-05:00', neutral: true, venue: 'West Chester University' }]), tournaments: TOURN });
  assert.match(dec28, /Next game: Tuesday, December 29, 2026, in the Cactus Jam tournament \(Phoenix, AZ\)\.\n?/);
  assert.ok(!/opponent/i.test(dec28.split('Next game')[1]), 'no claim about the opponent');
  const dec29 = R.recapFacts({ game: { ...GAME, date: '2026-12-29' }, box, sched: SCHED, tournaments: TOURN });
  assert.match(dec29, /Next game: Wednesday, December 30, 2026, in the Cactus Jam tournament/);
  const dec30 = R.recapFacts({ game: { ...GAME, date: '2026-12-30' }, box, sched: [{ opp: 'Coatesville', iso: '2027-01-03T14:00:00-05:00', neutral: true, venue: 'West Chester University' }], tournaments: TOURN });
  assert.match(dec30, /Next game: Sunday, January 3, 2027, vs Coatesville \(West Chester University\)\./);
  const old = { '2026-02-20': { us: 50, them: 40 }, '2026-12-04': { us: 63, them: 52 }, '2026-12-17': { us: 12, them: 8 } };
  assert.deepEqual(R.recordThrough(old, '2026-12-17', SCHED), { w: 2, l: 0, lw: 1, ll: 0 }, 'last February is another season');
  assert.equal(R.seasonStart('2027-01-03'), '2026-08-01');
});
await test('unknown players and jerseys are left out; a box with no names is retried, not written up', async () => {
  const box = { rows: [{ key: 'x', name: 'Removed player', num: '', t: { pts: 4 } }, { key: 'p', name: 'Kyle Parrish', num: '24', t: { pts: 9, fgm: 3, fga: 5, fg3m: 1, fg3a: 2, ftm: 2, fta: 2 } }],
    usTot: { fgm: 3, fga: 5, fg3m: 1, fg3a: 2, ftm: 2, fta: 2, reb: 0, ast: 0, stl: 0 }, oppRows: [{ onum: 'unk', t: { pts: 6 } }, { onum: '3', t: { pts: 5 } }] };
  const f = R.recapFacts({ game: GAME, box });
  assert.ok(!/Removed player/.test(f)); assert.ok(!/#unk/.test(f)); assert.match(f, /  #3: 5 points/);
  assert.match(f, /Aces team totals: 3-5 FG, 1-2 3PT, 2-2 FT\./, 'stats nobody kept are not "0 rebounds"');
  seedBox();
  const a = deps({ abAll: async (_t, path) => (path === 'players' ? [] : path.endsWith('/lineup') ? LINEUP : []) });
  const r = await step(a.d);
  assert.deepEqual([r.error, r.tries], ['no_player_names', 1]);
  assert.equal(a.calls.write, 0, 'the paid writer is not called');
});
await test('the first email can\'t go out twice: the next run waits two minutes before resending', async () => {
  seedBox();
  const a = deps();
  await step(a.d);
  const doc = fake.doc(R.RECAPS_PATH);
  const r = R.recapsOf(doc)[GID];
  // a run that read the doc between "draft saved" and "emailed" sees mail_at and waits
  fake.seed(R.RECAPS_PATH, { site: SITE_TAG, json: JSON.stringify({ [GID]: { ...r, emailed_at: undefined } }) });
  assert.deepEqual(await step(a.d, new Date(AT.getTime() + 40000)), { skipped: 'nothing_to_draft' });
  assert.equal(fake.mails().length, 1);
});
await test('while a new draft is written the old words stay readable; a page that is out of date can\'t save over newer words', async () => {
  seedBox();
  await step(deps().d);
  const first = await post({ id: GID, k: K(), action: 'read' });
  const rev = first.body.recap.rev;
  assert.ok(rev > 0);
  // the score changes after a Reopen: a redraft starts, and its writer fails
  fake.state.docs.delete(BOXMARK); seedBox('sent', `${GAME.finalAt}:14-8`);
  const bad = deps({ writeRecap: async () => { throw new Error('writer_declined'); } });
  await step(bad.d, AT, [{ ...GAME, us: 14 }]);
  assert.equal(recaps()[GID].state, 'failed');
  const during = await post({ id: GID, k: K(), action: 'read' });
  assert.deepEqual([during.statusCode, during.body.recap.state, during.body.recap.headline], [200, 'draft', DRAFT.headline]);
  const stale = await post({ id: GID, k: K(), action: 'post', rev, headline: 'Old words', body: DRAFT.body.join('\n\n') });
  assert.deepEqual([stale.statusCode, stale.body.error], [409, 'changed']);
  const fresh = await post({ id: GID, k: K(), action: 'post', rev: during.body.recap.rev, headline: 'Aces beat Upper Darby', body: DRAFT.body.join('\n\n') });
  assert.equal(fresh.body.recap.state, 'posted');
  const later = deps();
  assert.deepEqual(await step(later.d, new Date(AT.getTime() + 3600e3), [{ ...GAME, us: 14 }]), { skipped: 'nothing_to_draft' }, 'posted: never rewritten');
});

await test('third round: a rewrite keeps counting revisions; nothing can be saved while it is being written', async () => {
  seedBox();
  await step(deps().d);
  const v1 = (await post({ id: GID, k: K(), action: 'read' })).body.recap.rev;
  fake.state.docs.delete(BOXMARK); seedBox('sent', `${GAME.finalAt}:14-8`);
  // a rewrite that is still being written
  let release;
  const gate = new Promise((r) => { release = r; });
  let saw = null;
  const slow = deps({ writeRecap: async () => { saw = await post({ id: GID, k: K(), action: 'save', rev: (await post({ id: GID, k: K(), action: 'read' })).body.recap.rev, headline: 'Old words kept', body: DRAFT.body.join('\n\n') }); await gate; return { ...DRAFT, headline: 'Aces beat Upper Darby 14-8' }; } });
  const p = step(slow.d, AT, [{ ...GAME, us: 14 }]);
  await new Promise((r) => setTimeout(r, 30));
  release();
  const r = await p;
  assert.deepEqual([saw.statusCode, saw.body.error], [409, 'being_rewritten']);
  assert.equal(r.drafted, true);
  const now = recaps()[GID];
  assert.equal(now.headline, 'Aces beat Upper Darby 14-8');
  assert.ok(now.rev > v1 + 1, 'revisions keep going up across a rewrite');
  const stale = await post({ id: GID, k: K(), action: 'post', rev: v1, headline: 'Old words', body: DRAFT.body.join('\n\n') });
  assert.deepEqual([stale.statusCode, stale.body.error], [409, 'changed']);
});
await test('third round: the resend clock starts when the draft is saved, even after a slow writer', async () => {
  seedBox();
  const realNow = Date.now;
  let clock = AT.getTime();
  Date.now = () => clock;
  try {
    const slow = deps({ writeRecap: async () => { clock += 150e3; return DRAFT; } });   // the writer took 2.5 minutes
    await step(slow.d);
    assert.equal(recaps()[GID].mail_at, AT.getTime() + 150e3);
  } finally { Date.now = realNow; }
  const doc = recaps()[GID];
  fake.seed(R.RECAPS_PATH, { site: SITE_TAG, json: JSON.stringify({ [GID]: { ...doc, emailed_at: undefined } }) });
  assert.deepEqual(await step(deps().d, new Date(AT.getTime() + 180e3)), { skipped: 'nothing_to_draft' }, '30 s after saving: not a resend yet');
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
