// Offline tests for the boosters payout tracker (api/_payout.js + api/booster-payout.js): the money
// math against Stripe's own numbers, which payments count, and that nothing short is ever written.
// Run: node tests/payout.test.mjs

import assert from 'node:assert/strict';
import * as fake from './_fake.js';
import { computePayout, moneyPledges, readPI, stripeSource, sentTotal, SEARCH_QUERY } from '../api/_payout.js';
import handler from '../api/booster-payout.js';
import paylinkQueue from '../api/paylink-queue.js';

fake.install();
let pass = 0, fail = 0;
async function test(name, fn) {
  try { await fn(); pass++; console.log('  ✓', name); } catch (e) { fail++; console.log('  ✗', name, '\n       ', String(e && e.stack || e).split('\n').slice(0, 3).join('\n       ')); }
}
function mockRes() { const r = { statusCode: 200, body: null, headers: {} }; r.status = (c) => { r.statusCode = c; return r; }; r.json = (j) => { r.body = j; return r; }; r.setHeader = (k, v) => { r.headers[k] = v; return r; }; return r; }

const P = (id, o = {}) => Object.assign({ id, site: 'aces', event_id: 'fall-2026', stripe_payment_intent: 'pi_' + id, paid_at: '2026-12-13T20:00:00Z', status: 'paid', amount_cents: 0, payment_provider: 'stripe' }, o);
// A PaymentIntent the way Stripe returns it with latest_charge.balance_transaction expanded.
const PI = (id, charged, fee, o = {}) => ({ id, status: 'succeeded', currency: 'usd', metadata: { site: 'aces', kind: 'donation', pledge_id: o.pledge || id.replace(/^pi_/, '') },
  latest_charge: { amount_captured: charged, amount_refunded: o.refunded || 0, disputed: !!o.disputed, currency: 'usd', balance_transaction: o.bt === null ? 'txn_123' : { fee, currency: o.btcur || 'usd' } } });
const src = (list, extra = {}) => ({ search: async () => list, get: async (pi) => { const x = (extra.get || {})[pi]; if (!x) throw new Error('stripe_404'); return x; }, disputeNet: async (pi) => (extra.disputes || {})[pi] || 0 });

console.log('\nboosters payout');
await test('net = charged - Stripe fees - refunds, from Stripe numbers', async () => {
  const pledges = [P('a', { amount_paid_cents: 5000 }), P('b', { amount_paid_cents: 5181, cover_fee: true, fee_cents: 181 }), P('c', { amount_paid_cents: 1000, amount_refunded_cents: 1000, status: 'refunded' })];
  const t = await computePayout(pledges, src([PI('pi_a', 5000, 175), PI('pi_b', 5181, 180), PI('pi_c', 1000, 59, { refunded: 1000 })]));
  assert.equal(t.charged_cents, 11181); assert.equal(t.fee_cents, 414); assert.equal(t.refunded_cents, 1000); assert.equal(t.disputes_cents, 0);
  assert.equal(t.net_cents, 11181 - 414 - 1000); assert.equal(t.payments, 3); assert.equal(t.donor_covered_cents, 181);
  assert.deepEqual(t.notes, []);
});
await test('a paid pledge Stripe search has not caught up on yet is fetched by itself', async () => {
  const t = await computePayout([P('a', { amount_paid_cents: 5000 }), P('new', { amount_paid_cents: 2000 })], src([PI('pi_a', 5000, 175)], { get: { pi_new: PI('pi_new', 2000, 88) } }));
  assert.equal(t.charged_cents, 7000); assert.equal(t.fee_cents, 263); assert.equal(t.payments, 2);
});
await test('money Stripe has but no pledge points to still counts, and is listed', async () => {
  // a second payment on the same pledge (two tabs), and a payment whose pledge record lost its PaymentIntent
  const pledges = [P('a', { amount_paid_cents: 5000 }), P('b', { amount_paid_cents: 3000, stripe_payment_intent: '' })];
  const t = await computePayout(pledges, src([PI('pi_a', 5000, 175), PI('pi_a2', 5000, 175, { pledge: 'a' }), PI('pi_b', 3000, 117)]));
  assert.equal(t.charged_cents, 13000); assert.equal(t.payments, 3);
  const why = t.notes.map((n) => n.why).sort();
  assert.deepEqual(why, ['paid_without_payment_intent', 'stripe_payment_not_on_pledge', 'stripe_payment_not_on_pledge']);
});
await test('the same PaymentIntent is never counted twice', async () => {
  const t = await computePayout([P('a', { amount_paid_cents: 5000 }), P('a_copy', { stripe_payment_intent: 'pi_a', amount_paid_cents: 5000 })], src([PI('pi_a', 5000, 175), PI('pi_a', 5000, 175)]));
  assert.equal(t.charged_cents, 5000); assert.equal(t.payments, 1);
});
await test('a dispute takes its amount and fee out of the net', async () => {
  const t = await computePayout([P('a', { amount_paid_cents: 5000 }), P('d', { amount_paid_cents: 2000 })], src([PI('pi_a', 5000, 175), PI('pi_d', 2000, 88, { disputed: true })], { disputes: { pi_d: -3500 } }));
  assert.equal(t.disputes_cents, -3500); assert.equal(t.net_cents, 7000 - 263 - 3500); assert.equal(t.disputed[0].pi, 'pi_d');
});
await test('unfinished checkouts (not succeeded) are not money', async () => {
  const open = { id: 'pi_x', status: 'requires_payment_method', metadata: { pledge_id: 'x' } };
  const t = await computePayout([P('a', { amount_paid_cents: 5000 })], src([PI('pi_a', 5000, 175), open]));
  assert.equal(t.payments, 1); assert.equal(t.charged_cents, 5000);
});
await test('anything not exact throws: charge or fee not expanded, not USD, bad numbers, nothing found, a failed read', async () => {
  const base = [P('a', { amount_paid_cents: 5000 })];
  await assert.rejects(computePayout(base, src([{ ...PI('pi_a', 5000, 175), latest_charge: 'ch_1' }])), /charge_not_expanded/);
  await assert.rejects(computePayout(base, src([PI('pi_a', 5000, 175, { bt: null })])), /fee_not_ready/);
  await assert.rejects(computePayout(base, src([PI('pi_a', 5000, 175, { btcur: 'cad' })])), /not_usd/);
  await assert.rejects(computePayout(base, src([PI('pi_a', 5000, 17.5)])), /bad_number/);
  await assert.rejects(computePayout([], src([])), /no_payments_found/);
  await assert.rejects(computePayout(base, { search: async () => { throw new Error('stripe_500'); } }), /stripe_500/);
  await assert.rejects(computePayout([P('a'), P('b')], src([PI('pi_a', 5000, 175)])), /stripe_404/);   // b's payment can't be read
});
await test('only this fundraiser\'s Aces pledges that took money count', () => {
  const list = moneyPledges([P('ok'), P('downer', { site: 'downer' }), P('nosite', { site: undefined }), P('old', { event_id: 'spring-2026' }),
    P('unpaid', { paid_at: '', amount_paid_cents: 0, status: 'invoiced' }), P('nopi', { stripe_payment_intent: '' }), P('removed_after_paid', { status: 'removed', amount_paid_cents: 500 })]);
  assert.deepEqual(list.map((p) => p.id), ['ok', 'removed_after_paid']);
});
await test('the real Stripe calls: search query, paging, expand, disputes', async () => {
  const urls = [];
  const pages = [{ data: [PI('pi_1', 100, 33)], has_more: true, next_page: 'pg2' }, { data: [PI('pi_2', 200, 36)], has_more: false }];
  const f = async (u) => { urls.push(u); if (u.includes('/search')) return { ok: true, json: async () => pages.shift() };
    if (u.includes('/disputes')) return { ok: true, json: async () => ({ data: [{ balance_transactions: [{ net: -2000 }, { net: -1500 }] }] }) };
    return { ok: false, status: 404 }; };
  const s = stripeSource('sk_test', f);
  assert.equal((await s.search()).length, 2);
  assert.ok(urls[0].includes(new URLSearchParams({ query: SEARCH_QUERY }).toString()));
  assert.ok(urls[0].includes('expand%5B%5D=data.latest_charge.balance_transaction')); assert.ok(urls[1].includes('page=pg2'));
  assert.equal(await s.disputeNet('pi_1'), -3500);
  await assert.rejects(s.get('pi_9'), /stripe_404/);
});
await test('sent list: whole cents only, anything else is refused', () => {
  assert.equal(sentTotal({ sent: [{ cents: 1000000, date: '2026-12-18' }, { cents: 250 }] }), 1000250);
  assert.equal(sentTotal(null), 0); assert.equal(sentTotal({}), 0);
  for (const bad of [{ sent: [{ cents: '$1,000.00' }] }, { sent: [{ amount: 5000 }] }, { sent: [{ cents: 12.5 }] }, { sent: [{ cents: 0 }] }, { sent: 'x' }]) assert.throws(() => sentTotal(bad));
});
await test('the endpoint refuses anyone without the cron secret or admin key', async () => {
  fake.reset();
  const res = mockRes(); await handler({ method: 'GET', headers: {}, query: {} }, res); assert.equal(res.statusCode, 401);
  const res2 = mockRes(); await handler({ method: 'GET', headers: { authorization: 'Bearer wrong' }, query: {} }, res2); assert.equal(res2.statusCode, 401);
});
const CRON = { authorization: 'Bearer ' + process.env.CRON_SECRET };
await test('a failed Stripe read keeps the last good totals and the sent list', async () => {
  fake.reset();
  fake.seed('shootathon/_payout_aces', { net_cents: 123, owed_cents: 73, payments: 1, sent: [{ cents: 50, date: '2026-12-18' }] });
  fake.seed('pledges/a', P('a', { amount_paid_cents: 5000 }));
  fake.state.opts.fail.stripe = 500;
  const res = mockRes(); await handler({ method: 'GET', headers: CRON, query: {} }, res);
  fake.state.opts.fail.stripe = 0;
  assert.equal(res.body.ok, false);
  const d = fake.doc('shootathon/_payout_aces');
  assert.equal(d.net_cents, 123); assert.equal(d.owed_cents, 73); assert.equal(d.sent.length, 1); assert.match(d.last_error, /stripe_500/);
});
await test('a bad sent entry stops the run instead of overstating what is owed', async () => {
  fake.reset();
  fake.seed('shootathon/_payout_aces', { net_cents: 123, owed_cents: 0, payments: 1, sent: [{ cents: '$1,000' }] });
  const res = mockRes(); await handler({ method: 'GET', headers: CRON, query: {} }, res);
  assert.equal(res.body.ok, false); assert.equal(fake.doc('shootathon/_payout_aces').owed_cents, 0); assert.match(fake.doc('shootathon/_payout_aces').last_error, /sent_entry_bad_cents/);
});
await test('if the payout doc cannot be read, nothing is written', async () => {
  fake.reset();
  fake.seed('shootathon/_payout_aces', { net_cents: 9825, owed_cents: 0, payments: 3, sent: [{ cents: 9825 }] });
  fake.state.opts.fail.firestore = 503;
  const res = mockRes(); await handler({ method: 'GET', headers: CRON, query: {} }, res);
  fake.state.opts.fail.firestore = 0;
  assert.equal(res.body.ok, false); assert.equal(fake.doc('shootathon/_payout_aces').owed_cents, 0);
});

await test('no hourly schedule: vercel.json has no booster-payout cron', async () => {
  const v = JSON.parse((await import('node:fs')).readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
  assert.ok(!v.crons.some((c) => c.path === '/api/booster-payout'));
});
await test('the minute queue leaves the payout alone unless asked', async () => {
  fake.reset();
  fake.seed('shootathon/_payout_aces', { net_cents: 123, payments: 1, refresh_now: false });
  const res = mockRes(); await paylinkQueue({ method: 'GET', headers: CRON, query: {} }, res);
  assert.equal(res.body.payout, undefined);
  assert.equal(fake.calls({ host: 'api.stripe.com' }).length, 0);
  const d = fake.doc('shootathon/_payout_aces'); assert.equal(d.net_cents, 123); assert.equal(d.last_error, undefined);
});
await test('asked once (refresh_now), the queue runs it once and clears the ask', async () => {
  fake.reset();
  fake.seed('shootathon/_payout_aces', { net_cents: 123, payments: 1, refresh_now: true, sent: [{ cents: 50 }] });
  fake.seed('pledges/a', P('a', { amount_paid_cents: 5000 }));
  const res = mockRes(); await paylinkQueue({ method: 'GET', headers: CRON, query: {} }, res);
  assert.ok(res.body.payout);                                   // it ran (the fake Stripe has no search, so it stops safely)
  const d = fake.doc('shootathon/_payout_aces');
  assert.equal(d.refresh_now, false); assert.ok(d.refresh_claimed_at); assert.ok(d.last_error);
  assert.equal(d.net_cents, 123); assert.equal(d.sent.length, 1);  // last good totals + sent kept
  const before = fake.calls({ host: 'api.stripe.com' }).length;
  await paylinkQueue({ method: 'GET', headers: CRON, query: {} }, mockRes());
  assert.equal(fake.calls({ host: 'api.stripe.com' }).length, before, 'not run again');
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
