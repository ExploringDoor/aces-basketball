// Offline tests for the Free Throw Fundraiser (free-throw fundraiser). Pure-logic checks for the
// authoritative amount computation + target validation + emails, then the REAL handlers run
// end-to-end against the in-memory Firestore / Stripe / SendGrid fakes: one-time donation paid
// NOW, per-throw pledge billed AFTER, and the org/team/player roll-up totals. Zero network.
// Run: npm test   (or: node tests/shootathon.test.mjs)

import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import * as fake from './_fake.js';
import { computePledgeCents, normalizePledge, pledgeDescription, coverFeeCents, LIMITS, SHOOTATHON } from '../api/_shootathon.js';
import { buildPledgeEmail, buildPayLinkEmail, buildDonationReceiptEmail } from '../api/_email.js';
import pledge, { _resetSnapshotCache } from '../api/pledge.js';
import shootathon from '../api/shootathon.js';
import webhook from '../api/webhook-stripe.js';
import paylinkQueue from '../api/paylink-queue.js';
import { SITE_TAG } from '../api/_site.js';
import { hit, clientIp, emailKey, HOUR } from '../api/_ratelimit.js';

fake.install();

let pass = 0, fail = 0;
function test(name, fn) {
  return Promise.resolve().then(fn).then(() => fake.assertClean()).then(
    () => { pass++; console.log('  ✓', name); },
    (e) => { fail++; console.log('  ✗', name, '\n       ', String(e && e.message || e).split('\n').join('\n       ')); }
  );
}
function group(title) { fake.reset(); console.log('\n' + title); }
function mockRes() {
  const r = { statusCode: 200, body: null, headers: {} };
  r.status = (c) => { r.statusCode = c; return r; };
  r.json = (j) => { r.body = j; return r; };
  r.setHeader = (k, v) => { r.headers[k] = v; return r; };
  r.end = () => r;
  return r;
}
function mockReq(o) { return Object.assign({ method: 'GET', headers: {}, query: {}, body: {} }, o); }
async function call(handler, o) { const res = mockRes(); await handler(mockReq(o), res); return res; }

const ADMIN = { 'x-admin-key': process.env.ADMIN_PASSWORD };
const EVENT_PATH = `shootathon/${SHOOTATHON.eventId}`;
function sign(raw, secret = process.env.STRIPE_WEBHOOK_SECRET, t = Math.floor(Date.now() / 1000)) {
  return `t=${t},v1=${createHmac('sha256', secret).update(`${t}.`).update(raw).digest('hex')}`;
}
function donationEvent(pledgeId, sessionId) {
  return JSON.stringify({ id: 'evt_' + pledgeId, object: 'event', type: 'checkout.session.completed', data: { object: { id: sessionId, object: 'checkout.session', client_reference_id: pledgeId, metadata: { kind: 'donation', pledge_id: pledgeId, site: SITE_TAG }, payment_status: 'paid' } } });
}
async function deliverWebhook(pledgeId, sessionId) {
  const raw = donationEvent(pledgeId, sessionId);
  return call(webhook, { method: 'POST', headers: { 'stripe-signature': sign(raw), 'content-type': 'application/json' }, body: raw });
}
function seedEvent(over = {}) {
  fake.seed(EVENT_PATH, Object.assign({
    title: 'LM Aces Free Throw Fundraiser', open: true, org_goal_cents: 3000000,
    teams: [{ slug: 'varsity', name: 'Varsity', goal_cents: 1000000 }, { slug: 'jv', name: 'JV', goal_cents: 1000000 }],
    players: [
      { slug: 'jimmy-d', name: 'Jimmy D', team: 'varsity', goal_cents: 100000, makes: 0 },
      { slug: 'sara-k', name: 'Sara K', team: 'jv', goal_cents: 100000, makes: 0 },
    ],
  }, over));
}
const okPer = { kind: 'per_shot', target_type: 'player', target_slug: 'jimmy-d', per_shot_cents: 50, cap_cents: 10000, donor_name: 'Pat Q', donor_email: 'pat@x.com' };
const okFlatPlayer = { kind: 'flat', target_type: 'player', target_slug: 'jimmy-d', flat_cents: 5000, donor_name: 'Dana R', donor_email: 'dana@x.com' };
const okFlatOrg = { kind: 'flat', target_type: 'org', flat_cents: 10000, donor_name: 'Sam D', donor_email: 'sam@x.com' };

// ════════════════════════════════════════════════════════════════════════
group('computePledgeCents — authoritative');
await test('per-throw = rate × makes', () => assert.equal(computePledgeCents({ kind: 'per_shot', per_shot_cents: 50 }, 84), 4200));
await test('cap limits the total', () => assert.equal(computePledgeCents({ kind: 'per_shot', per_shot_cents: 50, cap_cents: 2000 }, 84), 2000));
await test('flat = the gift', () => assert.equal(computePledgeCents({ kind: 'flat', flat_cents: 10000 }, null), 10000));
await test('makes clamped to maxMakes', () => assert.equal(computePledgeCents({ kind: 'per_shot', per_shot_cents: 100 }, 99999), 100 * LIMITS.maxMakes));
await test('per-throw rate clamped to the $10 ceiling', () => assert.equal(computePledgeCents({ kind: 'per_shot', per_shot_cents: 99999 }, 2), LIMITS.maxPerShotCents * 2));
await test('0 makes → $0', () => assert.equal(computePledgeCents({ kind: 'per_shot', per_shot_cents: 500 }, 0), 0));

group('normalizePledge — targets + validation');
await test('per-throw pledge on a player', () => { const r = normalizePledge(okPer); assert.ok(r.ok); assert.equal(r.pledge.target_type, 'player'); assert.equal(r.pledge.target_slug, 'jimmy-d'); });
await test('one-time gift to a player', () => { const r = normalizePledge(okFlatPlayer); assert.ok(r.ok); assert.equal(r.pledge.flat_cents, 5000); });
await test('one-time gift to the org', () => { const r = normalizePledge(okFlatOrg); assert.ok(r.ok); assert.equal(r.pledge.target_type, 'org'); });
await test('one-time gift to a team', () => { const r = normalizePledge({ kind: 'flat', target_type: 'team', target_slug: 'varsity', flat_cents: 5000, donor_name: 'A', donor_email: 'a@x.com' }); assert.ok(r.ok); assert.equal(r.pledge.target_type, 'team'); });
await test('per-throw to the org is rejected', () => assert.equal(normalizePledge({ ...okPer, target_type: 'org', target_slug: '' }).error, 'per_shot_needs_player'));
await test('honeypot rejects bots', () => assert.equal(normalizePledge({ ...okPer, company: 'Bot' }).error, 'spam'));
await test('bad email rejected', () => assert.equal(normalizePledge({ ...okPer, donor_email: 'nope' }).error, 'bad_email'));
await test('flat below minimum rejected', () => assert.equal(normalizePledge({ ...okFlatOrg, flat_cents: 100 }).error, 'bad_amount'));
await test('per-throw above $10 rejected', () => assert.equal(normalizePledge({ ...okPer, per_shot_cents: 2000 }).error, 'bad_per_shot'));
await test('malformed target slug rejected', () => assert.equal(normalizePledge({ ...okPer, target_slug: 'bad slug!' }).error, 'bad_target'));
await test('strips HTML from donor name', () => { const r = normalizePledge({ ...okPer, donor_name: 'Al<script>x' }); assert.ok(r.ok); assert.ok(!/[<>]/.test(r.pledge.donor_name)); });

group('emails');
await test('pledge email names the player + nothing charged yet', () => { const { subject, html } = buildPledgeEmail({ kind: 'per_shot', per_shot_cents: 50, cap_cents: 10000 }, 'Jimmy D'); assert.match(subject, /pledge/i); assert.match(html, /Jimmy D/); assert.match(html, /Nothing has been charged yet/i); assert.match(html, /free throw/i); });
await test('pay-link email shows total + button', () => { const { html } = buildPayLinkEmail({ kind: 'per_shot', per_shot_cents: 50, amount_cents: 4200 }, 'Jimmy D', 'https://dba.test/donate-pay.html?p=abc', 84); assert.match(html, /\$42\.00/); assert.match(html, /donate-pay\.html\?p=abc/); assert.match(html, /84/); });
await test('pay-link email: the math adds up (limit + covered card fee), no long dash in the subject (12/12, 12/13)', () => {
  const { html, subject } = buildPayLinkEmail({ kind: 'per_shot', per_shot_cents: 100, cap_cents: 5000, cover_fee: true, amount_cents: 5181, fee_cents: 181, donor_name: 'Pat Smith' }, 'Colin Beck', 'https://dba.test/donate-pay.html?p=abc', 66);
  assert.match(html, /66 made &times; \$1\.00 a throw/);
  assert.match(html, /\$66\.00/);
  assert.match(html, /Your limit/);
  assert.match(html, /Card fee you chose to cover/);
  assert.match(html, /Pay \$51\.81/);
  assert.match(html, /Hi Pat,/);
  assert.equal(subject, 'Colin Beck made 66 free throws. Your total is $51.81');
  assert.ok(!/[\u2014\u2013]/.test(subject + html));
  const plain = buildPayLinkEmail({ kind: 'per_shot', per_shot_cents: 100, amount_cents: 7200, donor_name: 'The Smith Family' }, 'Colin Beck', 'https://dba.test/x', 72);
  assert.ok(!/card fee/i.test(plain.html), 'no fee line when the donor did not cover it');
  assert.ok(!/Your limit/.test(plain.html), 'no limit line when the limit was not reached');
  assert.match(plain.html, /Hello,/); assert.doesNotMatch(plain.html, /Hi The/);
});
await test('donor emails say LIGHT so phone dark mode does not repaint them (12/13)', () => {
  const { html } = buildPayLinkEmail({ kind: 'per_shot', per_shot_cents: 100, amount_cents: 6600 }, 'Gabriel Neill', 'https://dba.test/x', 66);
  assert.match(html, /<meta name="color-scheme" content="light only">/);
  assert.match(html, /bgcolor="#840036"/);
  assert.match(html, /linear-gradient\(#840036,#840036\)/);
});
await test('pay-link email: our own words, none of the old event names', () => {
  const { html, subject } = buildPayLinkEmail({ kind: 'per_shot', per_shot_cents: 100, amount_cents: 6600 }, 'Gabriel Neill', 'https://dba.test/x', 66);
  assert.ok(!/thon|challenge|giving ?zone|complete your/i.test(subject + html));
  assert.match(html, /LM Aces Free Throw Fundraiser/);
});
await test('receipt email: amount + neutral booster footer (no tax claim)', () => { const { html } = buildDonationReceiptEmail({ id: 'p1', amount_paid_cents: 5000, paid_via: 'Stripe', card_last4: '4242' }); assert.match(html, /\$50\.00/); assert.match(html, /remitted in full/i); assert.doesNotMatch(html, /tax-deductible/i); assert.doesNotMatch(html, /501\(c\)\(3\)/); });
await test('description reads naturally', () => { assert.equal(pledgeDescription({ kind: 'per_shot', per_shot_cents: 50, cap_cents: 10000 }), '$0.50 per made free throw (up to $100.00)'); assert.equal(pledgeDescription({ kind: 'flat', flat_cents: 10000 }), '$100.00 one-time donation'); });

// ════════════════════════════════════════════════════════════════════════
group('public GET — snapshot with goals + roll-up');
await test('no event → {open:false}', async () => { const r = await call(pledge, {}); assert.equal(r.body.open, false); });
await test('open event → org/team/player goals, 0 raised', async () => {
  fake.reset(); seedEvent();
  const r = await call(pledge, {});
  assert.equal(r.body.open, true);
  assert.equal(r.body.org.goal_cents, 3000000);
  assert.equal(r.body.teams.length, 2);
  assert.equal(r.body.players.find((p) => p.slug === 'jimmy-d').goal_cents, 100000);
  assert.equal(r.body.org.raised_cents, 0);
  assert.ok(!JSON.stringify(r.body).includes('@'), 'no donor emails leak');
});

group('one-time donation → paid NOW → rolls up to player + team + org');
await test('flat gift to a player: checkout now, webhook finalizes, totals roll up', async () => {
  fake.reset(); seedEvent();
  const r = await call(pledge, { method: 'POST', body: { ...okFlatPlayer } });
  assert.equal(r.statusCode, 200); assert.equal(r.body.pay, true); assert.ok(r.body.url); assert.ok(r.body.id);
  const d = fake.doc('pledges/' + r.body.id);
  assert.equal(d.status, 'pending'); assert.equal(d.amount_cents, 5000); assert.equal(d.target_type, 'player');
  const sessionId = d.stripe_session_id;
  assert.equal(fake.stripe.session(sessionId).amount_total, 5000);
  fake.stripe.pay(sessionId, { last4: '4242' });
  const wh = await deliverWebhook(r.body.id, sessionId);
  assert.equal(wh.body.donation_finalized, true);
  assert.equal(fake.doc('pledges/' + r.body.id).status, 'paid');
  assert.ok(fake.mailsTo('dana@x.com').some((m) => /Donation received/i.test(m.subject)), 'receipt emailed');
  // roll-up: $50 shows on Jimmy ($1k), Varsity ($10k), and the org ($30k)
  const snap = (await call(pledge, {})).body;
  assert.equal(snap.players.find((p) => p.slug === 'jimmy-d').raised_cents, 5000);
  assert.equal(snap.teams.find((t) => t.slug === 'varsity').raised_cents, 5000);
  assert.equal(snap.teams.find((t) => t.slug === 'jv').raised_cents, 0);
  assert.equal(snap.org.raised_cents, 5000);
  assert.equal(snap.org.direct_cents, 0, "a player's gift isn't in the Entire program box");
});
await test('flat gift to the org: counts for the org only', async () => {
  fake.reset(); seedEvent();
  const id = (await call(pledge, { method: 'POST', body: { ...okFlatOrg } })).body.id;
  fake.stripe.pay(fake.doc('pledges/' + id).stripe_session_id);
  await deliverWebhook(id, fake.doc('pledges/' + id).stripe_session_id);
  const snap = (await call(pledge, {})).body;
  assert.equal(snap.org.raised_cents, 10000);
  assert.equal(snap.teams.find((t) => t.slug === 'varsity').raised_cents, 0);
  assert.equal(snap.org.direct_cents, 10000, 'the Entire program box under Teams');
  assert.equal(snap.org.direct_gifts, 1);
});
await test('unknown player rejected; unknown team rejected', async () => {
  fake.reset(); seedEvent();
  assert.equal((await call(pledge, { method: 'POST', body: { ...okFlatPlayer, target_slug: 'nobody' } })).body.error, 'unknown_player');
  assert.equal((await call(pledge, { method: 'POST', body: { kind: 'flat', target_type: 'team', target_slug: 'ghost', flat_cents: 5000, donor_name: 'A', donor_email: 'a@x.com' } })).body.error, 'unknown_team');
});
await test('closed event → 503', async () => { fake.reset(); seedEvent({ open: false }); assert.equal((await call(pledge, { method: 'POST', body: { ...okFlatOrg } })).statusCode, 503); });

group('per-throw pledge → billed AFTER the event');
await test('pledge now (no charge) → makes → pay-link → pay → paid → rolls up', async () => {
  fake.reset(); seedEvent();
  const pr = await call(pledge, { method: 'POST', body: { ...okPer } });
  assert.equal(pr.body.pledged, true);
  const id = pr.body.id;
  assert.equal(fake.doc('pledges/' + id).status, 'pledged');
  assert.ok(fake.mailsTo('pat@x.com').some((m) => /pledge/i.test(m.subject)), 'pledge email');
  // before the event: nothing raised yet, but the per make line shows on the player, the team and the program
  let pre = (await call(pledge, {})).body;
  const perMake = fake.doc('pledges/' + id).per_shot_cents;
  assert.ok(perMake > 0);
  assert.equal(pre.players.find((p) => p.slug === 'jimmy-d').raised_cents, 0);
  assert.equal(pre.players.find((p) => p.slug === 'jimmy-d').per_make_cents, perMake);
  assert.equal(pre.teams.find((t) => t.slug === 'varsity').per_make_cents, perMake);
  assert.equal(pre.teams.find((t) => t.slug === 'jv').per_make_cents, 0);
  assert.equal(pre.org.per_make_cents, perMake);
  // enter makes + send links
  await call(shootathon, { method: 'POST', headers: ADMIN, body: { action: 'set_makes', makes: { 'jimmy-d': 84 } } });
  const sl = await call(shootathon, { method: 'POST', headers: ADMIN, body: { action: 'send_links' } });
  assert.equal(sl.body.invoiced, 1); assert.equal(sl.body.emailed, 1);
  assert.equal(fake.doc('pledges/' + id).amount_cents, 4200);
  pre = (await call(pledge, {})).body;
  // link out, not paid yet: still counted (at the billed gift) so totals don't dip before people pay (12/12)
  assert.equal(pre.org.raised_cents, 0, 'not paid yet: not raised');
  assert.equal(pre.org.per_make_cents, perMake);
  assert.equal(pre.org.est_cents, 4200);
  assert.equal(pre.players.find((p) => p.slug === 'jimmy-d').est_cents, 4200);
  assert.equal(pre.teams.find((t) => t.slug === 'varsity').est_cents, 4200);
  // donor pays
  await call(pledge, { query: { pay: id } });
  const sessionId = fake.doc('pledges/' + id).stripe_session_id;
  fake.stripe.pay(sessionId);
  await deliverWebhook(id, sessionId);
  assert.equal(fake.doc('pledges/' + id).status, 'paid');
  const snap = (await call(pledge, {})).body;
  assert.equal(snap.org.raised_cents, 4200);
  assert.equal(snap.players.find((p) => p.slug === 'jimmy-d').raised_cents, 4200);
  assert.equal(snap.org.est_cents, 0, 'paid: moves from the pledge line into raised, never counted twice');
  assert.equal(snap.org.per_make_cents, 0);
});
await test('made throws saved: estimate uses each player\'s REAL makes, others stay at 66 (12/12)', async () => {
  fake.reset(); seedEvent();
  await call(pledge, { method: 'POST', body: { ...okPer, cap_cents: 0 } });                                             // jimmy-d $0.50/make
  await call(pledge, { method: 'POST', body: { ...okPer, donor_email: 'sara@x.com', target_slug: 'sara-k', per_shot_cents: 25, cap_cents: 0 } }); // sara-k $0.25/make
  let s = (await call(pledge, {})).body;
  assert.equal(s.scored, false);
  assert.equal(s.players.find((p) => p.slug === 'jimmy-d').est_cents, 3300);
  await call(shootathon, { method: 'POST', headers: ADMIN, body: { action: 'set_makes', makes: { 'jimmy-d': 90 } } });
  s = (await call(pledge, {})).body;
  assert.equal(s.scored, true);
  assert.equal(s.players.find((p) => p.slug === 'jimmy-d').est_cents, 4500, '90 real makes x $0.50');
  assert.equal(s.players.find((p) => p.slug === 'sara-k').est_cents, 1650, 'no makes saved yet: still 66');
  assert.equal(s.org.est_cents, 4500 + 1650);
  assert.equal(s.org.raised_cents, 0);
});
await test('player with 0 makes saved → the pledge WAITS (stays pledged), billed once makes are saved', async () => {
  fake.reset(); seedEvent();
  const id = (await call(pledge, { method: 'POST', body: { ...okPer } })).body.id;
  const sl = await call(shootathon, { method: 'POST', headers: ADMIN, body: { action: 'send_links' } });
  assert.equal(sl.body.waiting, 1); assert.equal(sl.body.zero, 0); assert.equal(sl.body.invoiced, 0);
  assert.equal(fake.doc('pledges/' + id).status, 'pledged');
  await call(shootathon, { method: 'POST', headers: ADMIN, body: { action: 'set_makes', makes: { 'jimmy-d': 40 } } });
  const sl2 = await call(shootathon, { method: 'POST', headers: ADMIN, body: { action: 'send_links' } });
  assert.equal(sl2.body.invoiced, 1); assert.equal(sl2.body.waiting, 0);
  assert.equal(fake.doc('pledges/' + id).status, 'invoiced');
});

group('who can run the Free Throw Fundraiser admin (audit 12/3)');
await test("Adam's own coach password opens it; another coach's does not; guesses lock the connection", async () => {
  fake.reset(); seedEvent();
  fake.seed('scouting_meta/aces_staff', { site: SITE_TAG, staff: [{ name: 'Adam', code: 'Adam4821!' }, { name: 'Gallman', code: 'Gallman3307!' }] });
  const as = (key, ip) => call(shootathon, { method: 'POST', url: '/api/shootathon', headers: { 'x-admin-key': key, 'x-real-ip': ip }, body: { action: 'config' } });
  assert.equal((await as('Adam4821!', '192.0.2.10')).statusCode, 200);
  assert.equal((await as('Gallman3307!', '192.0.2.10')).statusCode, 401);
  for (let i = 0; i < 10; i++) await as('Adam' + (1000 + i) + '!', '192.0.2.99');
  assert.equal((await as('Adam4821!', '192.0.2.99')).statusCode, 401);
});

group('the 66 of 100 estimate (Adam 12/4)');
await test('per throw pledges show what they come to at 66 of 100, caps included, on the player, team and program', async () => {
  fake.reset(); seedEvent();
  await call(pledge, { method: 'POST', body: { ...okPer } });                                                    // $0.50, cap $100: $33
  await call(pledge, { method: 'POST', body: { ...okPer, donor_email: 'cap@x.com', per_shot_cents: 100, cap_cents: 2000 } });   // $1, cap $20: $20
  await call(pledge, { method: 'POST', body: { ...okPer, donor_email: 'sara@x.com', target_slug: 'sara-k', per_shot_cents: 25, cap_cents: 0 } }); // $0.25: $16.50
  const s = (await call(pledge, {})).body;
  assert.equal(s.est_makes, 66);
  assert.equal(s.players.find((p) => p.slug === 'jimmy-d').est_cents, 3300 + 2000);
  assert.equal(s.players.find((p) => p.slug === 'sara-k').est_cents, 1650);
  assert.equal(s.teams.find((t) => t.slug === 'varsity').est_cents, 5300);
  assert.equal(s.teams.find((t) => t.slug === 'jv').est_cents, 1650);
  assert.equal(s.org.est_cents, 6950);
  assert.equal(s.org.raised_cents, 0, 'an estimate never counts as raised');
  // a donor's cap cut it short: flagged so the page can say "(capped)" (Chris Mamo, 12/4: $0.25 a make, $5 cap)
  assert.equal(s.players.find((p) => p.slug === 'jimmy-d').est_capped, true);
  assert.equal(s.players.find((p) => p.slug === 'sara-k').est_capped, false);
  assert.equal(s.teams.find((t) => t.slug === 'varsity').est_capped, true);
  assert.equal(s.teams.find((t) => t.slug === 'jv').est_capped, false);
  assert.equal(s.org.est_capped, true);
  // the event can change the number
  const ev = fake.doc(EVENT_PATH); ev.est_makes = 80; fake.seed(EVENT_PATH, ev);
  const s2 = (await call(pledge, {})).body;
  assert.equal(s2.est_makes, 80); assert.equal(s2.players.find((p) => p.slug === 'sara-k').est_cents, 2000);
});

group('event day safety (audit 12/3)');
await test('set_makes only touches the players sent: a second helper cannot zero the first one\'s team', async () => {
  fake.reset(); seedEvent();
  await call(shootathon, { method: 'POST', headers: ADMIN, body: { action: 'set_makes', makes: { 'jimmy-d': 61 } } });
  await call(shootathon, { method: 'POST', headers: ADMIN, body: { action: 'set_makes', makes: { 'sara-k': 33 } } });
  const ev = fake.doc(EVENT_PATH);
  assert.equal(ev.players.find((p) => p.slug === 'jimmy-d').makes, 61);
  assert.equal(ev.players.find((p) => p.slug === 'sara-k').makes, 33);
});
await test('set_event from a stale setup screen keeps saved makes and blurbs', async () => {
  fake.reset(); seedEvent({ players: [{ slug: 'jimmy-d', name: 'Jimmy D', team: 'varsity', goal_cents: 100000, makes: 61, blurb: 'Go Aces' }] });
  await call(shootathon, { method: 'POST', headers: ADMIN, body: { action: 'set_event', players: [{ slug: 'jimmy-d', name: 'Jimmy D', team: 'varsity', goal_cents: 100000, makes: 0 }] } });
  const p = fake.doc(EVENT_PATH).players[0];
  assert.equal(p.makes, 61); assert.equal(p.blurb, 'Go Aces');
});
await test('a makes typo over the max is refused, not cut to 150 and billed', async () => {
  fake.reset(); seedEvent();
  const r = await call(shootathon, { method: 'POST', headers: ADMIN, body: { action: 'set_makes', makes: { 'jimmy-d': 500 } } });
  assert.equal(r.statusCode, 400); assert.equal(r.body.error, 'too_many_makes'); assert.equal(r.body.name, 'Jimmy D');
  assert.equal(fake.doc(EVENT_PATH).players.find((p) => p.slug === 'jimmy-d').makes, 0);
});
await test('makes fixed after links went out: the link charges the corrected total, the old checkout is closed', async () => {
  fake.reset(); seedEvent();
  const id = (await call(pledge, { method: 'POST', body: { ...okPer } })).body.id;   // $0.50 per make
  await call(shootathon, { method: 'POST', headers: ADMIN, body: { action: 'set_makes', makes: { 'jimmy-d': 100 } } });
  await call(shootathon, { method: 'POST', headers: ADMIN, body: { action: 'send_links' } });
  assert.equal(fake.doc('pledges/' + id).amount_cents, 5000);
  await call(pledge, { method: 'GET', query: { pay: id } });                          // donor opens the $50 checkout
  const oldSid = fake.doc('pledges/' + id).stripe_session_id;
  const r = await call(shootathon, { method: 'POST', headers: ADMIN, body: { action: 'set_makes', makes: { 'jimmy-d': 10 } } });
  assert.equal(r.body.relinked, 1);
  assert.equal(fake.doc('pledges/' + id).amount_cents, 500);
  assert.equal(fake.stripe.session(oldSid).status, 'expired');
  const rs = await call(shootathon, { method: 'POST', headers: ADMIN, body: { action: 'resend', id } });
  assert.equal(rs.statusCode, 200);
  await call(pledge, { method: 'GET', query: { pay: id } });
  const sid = fake.doc('pledges/' + id).stripe_session_id;
  assert.notEqual(sid, oldSid); assert.equal(fake.stripe.session(sid).amount_total, 500);
});
await test('resend recomputes the total from the makes saved now', async () => {
  fake.reset(); seedEvent();
  const id = (await call(pledge, { method: 'POST', body: { ...okPer } })).body.id;
  await call(shootathon, { method: 'POST', headers: ADMIN, body: { action: 'set_makes', makes: { 'jimmy-d': 100 } } });
  await call(shootathon, { method: 'POST', headers: ADMIN, body: { action: 'send_links' } });
  const ev = fake.doc(EVENT_PATH); ev.players.find((p) => p.slug === 'jimmy-d').makes = 20;
  fake.seed(EVENT_PATH, ev);                                                           // makes changed some other way
  await call(shootathon, { method: 'POST', headers: ADMIN, body: { action: 'resend', id } });
  assert.equal(fake.doc('pledges/' + id).amount_cents, 1000);
});
await test('tapping the pay link twice closes the first checkout; a paid first checkout is recorded, no second one', async () => {
  fake.reset(); seedEvent();
  const id = (await call(pledge, { method: 'POST', body: { ...okPer } })).body.id;
  await call(shootathon, { method: 'POST', headers: ADMIN, body: { action: 'set_makes', makes: { 'jimmy-d': 10 } } });
  await call(shootathon, { method: 'POST', headers: ADMIN, body: { action: 'send_links' } });
  await call(pledge, { method: 'GET', query: { pay: id } });
  const s1 = fake.doc('pledges/' + id).stripe_session_id;
  await call(pledge, { method: 'GET', query: { pay: id } });
  const s2 = fake.doc('pledges/' + id).stripe_session_id;
  assert.notEqual(s1, s2); assert.equal(fake.stripe.session(s1).status, 'expired');
  fake.stripe.pay(s2);
  const before = fake.state.stripe.sessions.size;
  const r = await call(pledge, { method: 'GET', query: { pay: id } });                // webhook not here yet
  assert.equal(fake.state.stripe.sessions.size, before);
  assert.match(String(r.headers.Location || r.headers.location || ''), /already=1/);
  assert.equal(fake.doc('pledges/' + id).status, 'paid');
});
await test('webhook: Stripe unreachable while confirming → 503 so Stripe retries; then it lands', async () => {
  fake.reset(); seedEvent();
  const r = await call(pledge, { method: 'POST', body: { ...okFlatPlayer } });
  const id = r.body.id || fake.docs('pledges')[0].id;
  const sid = fake.doc('pledges/' + id).stripe_session_id;
  fake.stripe.pay(sid);
  fake.state.stripe.failSessions.add(sid);
  const w1 = await deliverWebhook(id, sid);
  assert.equal(w1.statusCode, 503); assert.equal(fake.doc('pledges/' + id).status, 'pending');
  fake.state.stripe.failSessions.delete(sid);
  const w2 = await deliverWebhook(id, sid);
  assert.equal(w2.statusCode, 200); assert.equal(fake.doc('pledges/' + id).status, 'paid');
});
await test('an unfinished one time checkout is not on the supporter wall or count', async () => {
  fake.reset(); seedEvent();
  await call(pledge, { method: 'POST', body: { ...okFlatPlayer } });                        // never paid
  const snap = (await call(pledge, { method: 'GET' })).body;
  assert.equal(snap.supporter_count, 0); assert.equal(snap.recent.length, 0);
});
await test('cancel never turns a refunded gift into canceled', async () => {
  fake.reset(); seedEvent();
  fake.seed('pledges/rf1', { event_id: SHOOTATHON.eventId, site: SITE_TAG, kind: 'flat', status: 'refunded', flat_cents: 1000, amount_cents: 1000, donor_name: 'A B', donor_email: 'a@b.co', target_type: 'org', target_slug: '' });
  const r = await call(shootathon, { method: 'POST', headers: ADMIN, body: { action: 'cancel', id: 'rf1' } });
  assert.equal(r.statusCode, 400); assert.equal(fake.doc('pledges/rf1').status, 'refunded');
});

group('admin — auth + config');
await test('missing key → 401', async () => assert.equal((await call(shootathon, { method: 'POST', body: { action: 'config' } })).statusCode, 401));
await test('config returns teams, players, totals', async () => {
  fake.reset(); seedEvent();
  const r = await call(shootathon, { method: 'POST', headers: ADMIN, body: { action: 'config' } });
  assert.equal(r.body.event.teams.length, 2);
  assert.equal(r.body.event.org_goal_cents, 3000000);
  assert.equal(r.body.event.players.find((p) => p.slug === 'jimmy-d').team, 'varsity');
});
await test('set_event creates teams + players with goals; makes preserved on edit', async () => {
  fake.reset();
  await call(shootathon, { method: 'POST', headers: ADMIN, body: { action: 'set_event', title: 'LM Aces Free Throw Fundraiser', open: true, org_goal_cents: 3000000, teams: [{ name: 'Varsity', goal_cents: 1000000 }], players: [{ name: 'Jimmy D', team: 'varsity', goal_cents: 100000 }] } });
  let ev = fake.doc(EVENT_PATH);
  assert.equal(ev.teams[0].slug, 'varsity');
  assert.equal(ev.players[0].goal_cents, 100000);
  await call(shootathon, { method: 'POST', headers: ADMIN, body: { action: 'set_makes', makes: { 'jimmy-d': 50 } } });
  // re-save the roster (e.g. renamed) → makes should survive
  await call(shootathon, { method: 'POST', headers: ADMIN, body: { action: 'set_event', players: [{ slug: 'jimmy-d', name: 'Jimmy Dee', team: 'varsity' }] } });
  assert.equal(fake.doc(EVENT_PATH).players[0].makes, 50);
});

group('cover-the-fee + event story');
await test('coverFeeCents grosses up so the club nets the gift', () => {
  const fee = coverFeeCents(5000); // $50 gift
  assert.ok(fee > 150 && fee < 220, 'fee ~ $1.81 for a $50 gift, got ' + fee);
  const charged = 5000 + fee;
  assert.ok((charged - fee) === 5000, 'net to club = the gift');
});
await test('normalizePledge captures cover_fee', () => { assert.equal(normalizePledge({ ...okFlatOrg, cover_fee: true }).pledge.cover_fee, true); assert.equal(normalizePledge(okFlatOrg).pledge.cover_fee, false); });
await test('flat gift with cover_fee charges base+fee; thermometer shows the base (net)', async () => {
  fake.reset(); seedEvent();
  const r = await call(pledge, { method: 'POST', body: { ...okFlatPlayer, cover_fee: true } }); // $50 to Jimmy
  const d = fake.doc('pledges/' + r.body.id);
  const fee = coverFeeCents(5000);
  assert.equal(d.fee_cents, fee);
  assert.equal(d.amount_cents, 5000 + fee);
  assert.equal(fake.stripe.session(d.stripe_session_id).amount_total, 5000 + fee);
  fake.stripe.pay(d.stripe_session_id);
  await deliverWebhook(r.body.id, d.stripe_session_id);
  const snap = (await call(pledge, {})).body;
  assert.equal(snap.players.find((p) => p.slug === 'jimmy-d').raised_cents, 5000); // net of the covered fee
  assert.equal(snap.org.raised_cents, 5000);
});
await test('set_event stores event date + about; snapshot returns them', async () => {
  fake.reset(); seedEvent(); _resetSnapshotCache();
  await call(shootathon, { method: 'POST', headers: ADMIN, body: { action: 'set_event', event_date: '2026-12-15', about: 'Every athlete shoots 100 free throws.' } });
  const cfg = await call(shootathon, { method: 'POST', headers: ADMIN, body: { action: 'config' } });
  assert.equal(cfg.body.event.event_date, '2026-12-15');
  const snap = (await call(pledge, {})).body;
  assert.equal(snap.event_date, '2026-12-15');
  assert.match(snap.about, /100 free throws/);
});
await test('set_event rejects a malformed event date (stored blank)', async () => {
  fake.reset(); seedEvent();
  await call(shootathon, { method: 'POST', headers: ADMIN, body: { action: 'set_event', event_date: 'not-a-date' } });
  assert.equal(fake.doc(EVENT_PATH).event_date, '');
});

group('admin refund of a paid donation');
async function paidOrgGift() {
  fake.reset(); seedEvent();
  const id = (await call(pledge, { method: 'POST', body: { ...okFlatOrg } })).body.id;
  const sid = fake.doc('pledges/' + id).stripe_session_id;
  fake.stripe.pay(sid, { last4: '4242' });
  await deliverWebhook(id, sid);
  assert.equal(fake.doc('pledges/' + id).status, 'paid');
  return { id, sid };
}
await test('refund: money back in full, off the totals and the wall, donor emailed', async () => {
  const { id } = await paidOrgGift();
  const r = await call(shootathon, { method: 'POST', headers: ADMIN, body: { action: 'refund', id } });
  assert.equal(r.statusCode, 200); assert.equal(r.body.refunded_cents, 10000);
  assert.equal(fake.state.stripe.refunds.length, 1); assert.equal(fake.state.stripe.refunds[0].amount, 10000);
  const d = fake.doc('pledges/' + id);
  assert.equal(d.status, 'refunded'); assert.equal(d.amount_refunded_cents, 10000);
  const snap = (await call(pledge, {})).body;
  assert.equal(snap.org.raised_cents, 0); assert.equal(snap.supporter_count, 0);
  assert.ok(fake.mailsTo('sam@x.com').some((m) => /refunded/i.test(m.subject)), 'refund email sent');
  const cfg = (await call(shootathon, { method: 'POST', headers: ADMIN, body: { action: 'config' } })).body;
  assert.equal(cfg.totals.raised_cents, 0); assert.equal(cfg.totals.refunded_cents, 10000); assert.equal(cfg.totals.pledges, 0);
});
await test('refund: a second click is refused, Stripe is called once', async () => {
  const { id } = await paidOrgGift();
  await call(shootathon, { method: 'POST', headers: ADMIN, body: { action: 'refund', id } });
  const again = await call(shootathon, { method: 'POST', headers: ADMIN, body: { action: 'refund', id } });
  assert.equal(again.statusCode, 400); assert.equal(again.body.error, 'already_refunded');
  assert.equal(fake.state.stripe.refunds.length, 1);
});
await test('refund: a late webhook replay does not flip it back to paid', async () => {
  const { id, sid } = await paidOrgGift();
  await call(shootathon, { method: 'POST', headers: ADMIN, body: { action: 'refund', id } });
  const wh = await deliverWebhook(id, sid);
  assert.equal(wh.statusCode, 200);
  assert.equal(fake.doc('pledges/' + id).status, 'refunded');
  assert.equal((await call(pledge, {})).body.org.raised_cents, 0);
});
await test('refund: an unpaid pledge cannot be refunded', async () => {
  fake.reset(); seedEvent();
  const id = (await call(pledge, { method: 'POST', body: { ...okPer } })).body.id;
  const r = await call(shootathon, { method: 'POST', headers: ADMIN, body: { action: 'refund', id } });
  assert.equal(r.statusCode, 400); assert.equal(r.body.error, 'not_paid');
  assert.equal(fake.state.stripe.refunds.length, 0);
});
await test('refund: needs the admin passcode', async () => {
  const { id } = await paidOrgGift();
  assert.equal((await call(shootathon, { method: 'POST', body: { action: 'refund', id } })).statusCode, 401);
  assert.equal(fake.state.stripe.refunds.length, 0);
});

group('admin: cash/check gifts, edit, remove, restore, mark paid, receipt');
const adm = (body) => call(shootathon, { method: 'POST', headers: ADMIN, body });
await test('cash gift counts toward player, team and org; receipt optional', async () => {
  fake.reset(); seedEvent();
  const r = await adm({ action: 'add_offline', donor_name: 'Grandma Jo', donor_email: 'jo@x.com', target_type: 'player', target_slug: 'jimmy-d', amount_cents: 2000, method: 'check', check_no: '1042', send_receipt: true });
  assert.equal(r.statusCode, 200); assert.ok(r.body.id); assert.equal(r.body.emailed, true);
  const d = fake.doc('pledges/' + r.body.id);
  assert.equal(d.status, 'paid'); assert.equal(d.offline, true); assert.equal(d.paid_via, 'Check'); assert.equal(d.check_no, '1042');
  const snap = (await call(pledge, {})).body;
  assert.equal(snap.players.find((p) => p.slug === 'jimmy-d').raised_cents, 2000);
  assert.equal(snap.teams.find((t) => t.slug === 'varsity').raised_cents, 2000);
  assert.equal(snap.org.raised_cents, 2000);
  assert.ok(fake.mailsTo('jo@x.com').some((m) => /Donation received/i.test(m.subject)));
});
await test('cash gift needs a name and a real amount; email is optional', async () => {
  fake.reset(); seedEvent();
  assert.equal((await adm({ action: 'add_offline', donor_name: '', amount_cents: 2000 })).body.error, 'missing_name');
  assert.equal((await adm({ action: 'add_offline', donor_name: 'A', amount_cents: 0 })).body.error, 'bad_amount');
  assert.equal((await adm({ action: 'add_offline', donor_name: 'A', amount_cents: 2000, target_type: 'player', target_slug: 'nobody' })).body.error, 'unknown_player');
  assert.equal((await adm({ action: 'add_offline', donor_name: 'A', amount_cents: 2000 })).statusCode, 200);
});
await test('edit fixes donor info and moves a gift to another player; card amount stays put', async () => {
  const { id } = await paidOrgGift();
  const r = await adm({ action: 'edit', id, donor_name: 'Sam Davis', donor_email: 'SAMD@x.com', anonymous: true, target_type: 'player', target_slug: 'sara-k', amount_cents: 1 });
  assert.equal(r.statusCode, 200);
  const d = fake.doc('pledges/' + id);
  assert.equal(d.donor_name, 'Sam Davis'); assert.equal(d.donor_email, 'samd@x.com'); assert.equal(d.anonymous, true);
  assert.equal(d.target_slug, 'sara-k'); assert.equal(d.amount_paid_cents, 10000);
  const snap = (await call(pledge, {})).body;
  assert.equal(snap.players.find((p) => p.slug === 'sara-k').raised_cents, 10000);
  assert.equal(snap.teams.find((t) => t.slug === 'jv').raised_cents, 10000);
});
await test('edit can change a cash gift amount and method', async () => {
  fake.reset(); seedEvent();
  const id = (await adm({ action: 'add_offline', donor_name: 'A', amount_cents: 2000 })).body.id;
  await adm({ action: 'edit', id, amount_cents: 2500, method: 'venmo' });
  const d = fake.doc('pledges/' + id); assert.equal(d.amount_paid_cents, 2500); assert.equal(d.paid_via, 'Venmo');
});
await test('remove hides an unpaid pledge everywhere; restore brings it back', async () => {
  fake.reset(); seedEvent();
  const id = (await call(pledge, { method: 'POST', body: { ...okPer } })).body.id;
  assert.equal((await call(pledge, {})).body.supporter_count, 1);
  assert.equal((await adm({ action: 'remove', id })).statusCode, 200);
  assert.equal(fake.doc('pledges/' + id).status, 'removed');
  assert.equal((await call(pledge, {})).body.supporter_count, 0);
  assert.equal((await adm({ action: 'config' })).body.totals.pledges, 0);
  assert.equal((await adm({ action: 'restore', id })).statusCode, 200);
  assert.equal(fake.doc('pledges/' + id).status, 'pledged');
});
await test('remove refuses card money and payments in flight', async () => {
  const { id } = await paidOrgGift();
  assert.equal((await adm({ action: 'remove', id })).body.error, 'paid_by_card');
  fake.reset(); seedEvent();
  const pend = (await call(pledge, { method: 'POST', body: { ...okFlatOrg } })).body.id;
  assert.equal((await adm({ action: 'remove', id: pend })).body.error, 'payment_in_flight');
});
await test('remove takes an abandoned checkout older than a day', async () => {
  fake.reset(); seedEvent();
  const pend = (await call(pledge, { method: 'POST', body: { ...okFlatOrg } })).body.id;
  fake.seed('pledges/' + pend, Object.assign({}, fake.doc('pledges/' + pend), { created: new Date(Date.now() - 2 * 864e5).toISOString() }));
  assert.equal((await adm({ action: 'remove', id: pend })).statusCode, 200);
  assert.equal(fake.doc('pledges/' + pend).status, 'removed');
});
await test('mark paid settles a per-throw pledge by check at the made-throw total', async () => {
  fake.reset(); seedEvent({ players: [{ slug: 'jimmy-d', name: 'Jimmy D', team: 'varsity', goal_cents: 100000, makes: 84 }] });
  const id = (await call(pledge, { method: 'POST', body: { ...okPer } })).body.id;
  const r = await adm({ action: 'mark_paid', id, method: 'check' });
  assert.equal(r.statusCode, 200);
  const d = fake.doc('pledges/' + id); assert.equal(d.status, 'paid'); assert.equal(d.amount_paid_cents, 4200); assert.equal(d.paid_via, 'Check');
  assert.equal((await call(pledge, {})).body.org.raised_cents, 4200);
});
await test('receipt re-sends for a paid gift only', async () => {
  const { id } = await paidOrgGift();
  const before = fake.mailsTo('sam@x.com').length;
  assert.equal((await adm({ action: 'receipt', id })).statusCode, 200);
  assert.equal(fake.mailsTo('sam@x.com').length, before + 1);
  fake.reset(); seedEvent();
  const open = (await call(pledge, { method: 'POST', body: { ...okPer } })).body.id;
  assert.equal((await adm({ action: 'receipt', id: open })).body.error, 'not_paid');
});

// ════════════════════════════════════════════════════════════════════════
group('abuse limits — per caller and per inbox (api/_ratelimit.js)');
const fromIp = (ip, body) => call(pledge, { method: 'POST', headers: { 'x-real-ip': ip }, body });
await test('a family pledging for three players from one home is not blocked, and each gets its email', async () => {
  fake.reset(); seedEvent();
  for (const slug of ['jimmy-d', 'sara-k', 'jimmy-d']) assert.equal((await fromIp('203.0.113.7', { ...okPer, target_slug: slug })).statusCode, 200);
  assert.equal(fake.mailsTo('pat@x.com').length, 3);
});
await test('one inbox gets at most 12 pledges a day; +tags and Gmail dots are the same inbox', async () => {
  fake.reset(); seedEvent();
  for (let i = 0; i < 12; i++) assert.equal((await fromIp('203.0.113.' + i, { ...okPer, donor_email: 'vic.tim+' + i + '@gmail.com' })).statusCode, 200);
  const r = await fromIp('203.0.113.99', { ...okPer, donor_email: 'victim@gmail.com' });
  assert.equal(r.statusCode, 429); assert.equal(r.body.error, 'too_many');
  assert.equal(fake.docs('pledges').length, 12, 'the blocked pledge was never written');
  assert.equal(fake.mails().length, 12, 'and never emailed');
});
await test('one caller gets at most 30 an hour, whatever addresses they type', async () => {
  fake.reset(); seedEvent();
  for (let i = 0; i < 30; i++) assert.equal((await fromIp('198.51.100.4', { ...okPer, donor_email: 'p' + i + '@x.com' })).statusCode, 200);
  assert.equal((await fromIp('198.51.100.4', { ...okPer, donor_email: 'new@x.com' })).statusCode, 429);
  assert.equal((await fromIp('198.51.100.5', { ...okPer, donor_email: 'new@x.com' })).statusCode, 200, 'a different caller is unaffected');
});
await test('the caller address comes from the platform header, not a forwarded-for the caller could pad', () => {
  assert.equal(clientIp({ headers: { 'x-real-ip': '203.0.113.7', 'x-forwarded-for': '1.2.3.4, 203.0.113.7' } }), '203.0.113.7');
  assert.equal(clientIp({ headers: { 'x-forwarded-for': '1.2.3.4, 203.0.113.7' } }), '203.0.113.7');
  assert.equal(clientIp({ headers: { 'cf-connecting-ip': '1.2.3.4' } }), '');
  assert.equal(clientIp({ headers: {} }), '');
  assert.equal(emailKey(' Vic.Tim+spam@GMail.com '), 'victim@gmail.com');
  assert.equal(emailKey('a.b+c@x.com'), 'a.b@x.com');
});
await test('a burst of parallel requests on one key cannot all slip through', async () => {
  fake.reset();
  const out = await Promise.all(Array.from({ length: 25 }, () => hit('t-burst', 'k', 5, HOUR)));
  assert.ok(out.filter((r) => r.ok).length <= 5);
});
await test('if the database is down the limiter still counts in memory and never throws', async () => {
  fake.reset(); fake.state.opts.fail.firestore = 503;
  for (let i = 0; i < 3; i++) assert.equal((await hit('t-mem', 'k', 3, HOUR)).ok, true);
  assert.equal((await hit('t-mem', 'k', 3, HOUR)).ok, false);
  fake.reset();
});

group('supporter wall text');
await test('links, control characters and line breaks never reach the wall', () => {
  const r = normalizePledge({ ...okPer, donor_name: 'Al\u0000 ‮B', message: 'Go team!\n\nvisit http://spam.example/x now www.bad.example' });
  assert.ok(r.ok); assert.equal(r.pledge.donor_name, 'Al B'); assert.equal(r.pledge.message, 'Go team! visit now');
});
await test('a name that is only a link is refused', () => assert.equal(normalizePledge({ ...okPer, donor_name: 'https://spam.example' }).error, 'missing_name'));
await test('one endless word as a name is cut short on the wall', async () => {
  fake.reset(); seedEvent();
  await fromIp('203.0.113.7', { ...okPer, donor_name: 'x'.repeat(120) });
  assert.equal((await call(pledge, {})).body.recent[0].name.length, 24);
});

// ════════════════════════════════════════════════════════════════════════
group('reminders for unpaid pay links (12/17)');
const CRON = { authorization: 'Bearer ' + process.env.CRON_SECRET };
async function invoicedPledge(makes = 10) {
  fake.reset(); seedEvent();
  const id = (await call(pledge, { method: 'POST', body: { ...okPer } })).body.id;   // $0.50 a make
  await call(shootathon, { method: 'POST', headers: ADMIN, body: { action: 'set_makes', makes: { 'jimmy-d': makes } } });
  await call(shootathon, { method: 'POST', headers: ADMIN, body: { action: 'send_links' } });
  return id;
}
await test('reminder email: says Reminder, same total and pay link', () => {
  const { html, subject } = buildPayLinkEmail({ kind: 'per_shot', per_shot_cents: 100, amount_cents: 6600, donor_name: 'Pat Smith' }, 'Gabriel Neill', 'https://dba.test/donate-pay.html?p=abc', 66, { reminder: true });
  assert.equal(subject, 'Reminder: Gabriel Neill made 66 free throws. Your total is $66.00');
  assert.match(html, /FREE THROW FUNDRAISER REMINDER/); assert.match(html, /friendly reminder/); assert.match(html, /already paid/);
  assert.match(html, /Pay \$66\.00/); assert.match(html, /donate-pay\.html\?p=abc/); assert.match(html, /Hi Pat,/);
  assert.doesNotMatch(html + subject, /[–—]/);
  const first = buildPayLinkEmail({ kind: 'per_shot', per_shot_cents: 100, amount_cents: 6600 }, 'Gabriel Neill', 'https://dba.test/x', 66);
  assert.doesNotMatch(first.subject + first.html, /Reminder|REMINDER|friendly reminder/);
});
await test('second reminder (12/20): subject says Second reminder and the fundraiser is wrapping up this week', () => {
  const pl = { kind: 'per_shot', per_shot_cents: 100, amount_cents: 6600, donor_name: 'Pat Smith', reminder_count: 1 };
  const two = buildPayLinkEmail(pl, 'Gabriel Neill', 'https://dba.test/donate-pay.html?p=abc', 66, { reminder: true });
  assert.equal(two.subject, 'Second reminder: Gabriel Neill made 66 free throws. Your total is $66.00');
  assert.match(two.html, /still open\. We(&#39;|')re wrapping up the fundraiser this week\. Here is how Gabriel/);
  assert.match(two.html, /Pay \$66\.00/); assert.match(two.html, /already paid/); assert.doesNotMatch(two.html + two.subject, /[–—]/);
  // stored as a string by the REST layer: same result
  assert.equal(buildPayLinkEmail(Object.assign({}, pl, { reminder_count: '1' }), 'Gabriel Neill', 'https://dba.test/x', 66, { reminder: true }).subject.slice(0, 16), 'Second reminder:');
  // first reminder unchanged, and a first pay link email never says wrapping up even with a count
  const one = buildPayLinkEmail(Object.assign({}, pl, { reminder_count: 0 }), 'Gabriel Neill', 'https://dba.test/x', 66, { reminder: true });
  assert.ok(one.subject.startsWith('Reminder: ')); assert.doesNotMatch(one.html, /wrapping up/);
  const pay = buildPayLinkEmail(pl, 'Gabriel Neill', 'https://dba.test/x', 66);
  assert.doesNotMatch(pay.subject + pay.html, /Reminder|reminder|wrapping up/);
});
await test('a marked unpaid pledge gets one reminder, the mark is cleared, the amount is untouched', async () => {
  const id = await invoicedPledge(10);
  const amt = fake.doc('pledges/' + id).amount_cents;
  const sentAt = fake.doc('pledges/' + id).paylink_email_at;
  const before = fake.mailsTo('pat@x.com').length;
  fake.seed('pledges/' + id, Object.assign(fake.doc('pledges/' + id), { send_reminder_now: true }));
  const r = await call(paylinkQueue, { method: 'GET', headers: CRON });
  assert.equal(r.statusCode, 200); assert.equal(r.body.reminded.length, 1); assert.equal(r.body.reminded[0].ok, true);
  const m = fake.mailsTo('pat@x.com').slice(before);
  assert.equal(m.length, 1); assert.match(m[0].subject, /^Reminder: Jimmy D made 10 free throws\. Your total is \$5\.00$/);
  const d = fake.doc('pledges/' + id);
  assert.equal(d.send_reminder_now, false); assert.equal(d.status, 'invoiced'); assert.equal(d.amount_cents, amt);
  assert.ok(d.reminder_email_at); assert.equal(d.reminder_email_sent, true); assert.equal(d.reminder_count, 1);
  assert.equal(d.paylink_email_at, sentAt, 'the first pay link time is kept');
  // nothing marked: the queue sends nothing more
  const r2 = await call(paylinkQueue, { method: 'GET', headers: CRON });
  assert.equal(r2.body.reminded.length, 0); assert.equal(fake.mailsTo('pat@x.com').length, before + 1);
});
await test('marked twice the same day: still only one reminder', async () => {
  const id = await invoicedPledge(10);
  const before = fake.mailsTo('pat@x.com').length;
  fake.seed('pledges/' + id, Object.assign(fake.doc('pledges/' + id), { send_reminder_now: true }));
  await call(paylinkQueue, { method: 'GET', headers: CRON });
  fake.seed('pledges/' + id, Object.assign(fake.doc('pledges/' + id), { send_reminder_now: true }));
  const r = await call(paylinkQueue, { method: 'GET', headers: CRON });
  assert.equal(r.body.reminded[0].skipped, 'recent_reminder');
  assert.equal(fake.mailsTo('pat@x.com').length, before + 1);
  assert.equal(fake.doc('pledges/' + id).send_reminder_now, false);
});
await test('a pledge that got paid (or was never sent) is never reminded', async () => {
  const id = await invoicedPledge(10);
  fake.seed('pledges/' + id, Object.assign(fake.doc('pledges/' + id), { status: 'paid', send_reminder_now: true }));
  const before = fake.mailsTo('pat@x.com').length;
  const r = await call(paylinkQueue, { method: 'GET', headers: CRON });
  assert.equal(r.body.reminded[0].error, 'not_invoiced');
  assert.equal(fake.mailsTo('pat@x.com').length, before);
  assert.equal(fake.doc('pledges/' + id).status, 'paid'); assert.equal(fake.doc('pledges/' + id).send_reminder_now, false);
});
await test('the queue without the cron secret does nothing', async () => {
  const id = await invoicedPledge(10);
  fake.seed('pledges/' + id, Object.assign(fake.doc('pledges/' + id), { send_reminder_now: true }));
  const before = fake.mailsTo('pat@x.com').length;
  const r = await call(paylinkQueue, { method: 'GET', headers: {} });
  assert.equal(r.statusCode, 401); assert.equal(fake.mailsTo('pat@x.com').length, before);
});
await test('the reminder pay link still opens a checkout for the right amount', async () => {
  const id = await invoicedPledge(10);
  fake.seed('pledges/' + id, Object.assign(fake.doc('pledges/' + id), { send_reminder_now: true }));
  await call(paylinkQueue, { method: 'GET', headers: CRON });
  await call(pledge, { method: 'GET', query: { pay: id } });
  assert.equal(fake.stripe.session(fake.doc('pledges/' + id).stripe_session_id).amount_total, 500);
});

await test('two queue runs at the same moment send the reminder once', async () => {
  const id = await invoicedPledge(10);
  const before = fake.mailsTo('pat@x.com').length;
  fake.seed('pledges/' + id, Object.assign(fake.doc('pledges/' + id), { send_reminder_now: true }));
  await Promise.all([call(paylinkQueue, { method: 'GET', headers: CRON }), call(paylinkQueue, { method: 'GET', headers: CRON }), call(paylinkQueue, { method: 'GET', headers: CRON })]);
  assert.equal(fake.mailsTo('pat@x.com').length, before + 1);
  assert.equal(fake.doc('pledges/' + id).reminder_count, 1); assert.equal(fake.doc('pledges/' + id).send_reminder_now, false);
});
await test('a marked pledge from another site or another fundraiser is never reminded', async () => {
  for (const over of [{ site: 'downer' }, { site: undefined }, { event_id: 'spring-2027' }, { kind: 'flat' }]) {
    const id = await invoicedPledge(10);
    const d = Object.assign(fake.doc('pledges/' + id), over, { send_reminder_now: true });
    if ('site' in over && over.site === undefined) delete d.site;
    fake.seed('pledges/' + id, d);
    const before = fake.mailsTo('pat@x.com').length;
    const r = await call(paylinkQueue, { method: 'GET', headers: CRON });
    assert.equal(r.body.reminded[0].error, 'not_this_fundraiser', JSON.stringify(over));
    assert.equal(fake.mailsTo('pat@x.com').length, before); assert.equal(fake.doc('pledges/' + id).send_reminder_now, false);
  }
});
await test('a reminder that failed to send can be tried again right away', async () => {
  const id = await invoicedPledge(10);
  const before = fake.mailsTo('pat@x.com').length;
  fake.seed('pledges/' + id, Object.assign(fake.doc('pledges/' + id), { send_reminder_now: true }));
  fake.state.opts.fail.sendgrid = 500;
  await call(paylinkQueue, { method: 'GET', headers: CRON });
  fake.state.opts.fail.sendgrid = 0;
  assert.equal(fake.doc('pledges/' + id).reminder_email_sent, false); assert.equal(fake.doc('pledges/' + id).reminder_count, 0);
  fake.seed('pledges/' + id, Object.assign(fake.doc('pledges/' + id), { send_reminder_now: true }));
  const r = await call(paylinkQueue, { method: 'GET', headers: CRON });
  assert.equal(r.body.reminded[0].ok, true); assert.equal(r.body.reminded[0].skipped, undefined);
  assert.equal(fake.mailsTo('pat@x.com').length - before, 1); assert.equal(fake.doc('pledges/' + id).reminder_count, 1);
});
await test('if the database refuses writes, nothing is sent', async () => {
  const id = await invoicedPledge(10);
  const before = fake.mailsTo('pat@x.com').length;
  fake.seed('pledges/' + id, Object.assign(fake.doc('pledges/' + id), { send_reminder_now: true }));
  fake.state.opts.fail.firestore = 503;
  await call(paylinkQueue, { method: 'GET', headers: CRON });
  await call(paylinkQueue, { method: 'GET', headers: CRON });
  fake.state.opts.fail.firestore = 0;
  assert.equal(fake.mailsTo('pat@x.com').length, before);
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
