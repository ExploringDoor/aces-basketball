// Offline tests for the boosters payout tracker (api/_payout.js + api/booster-payout.js): the money
// math against Stripe's own numbers, which pledges count, and that nothing is written short.
// Run: node tests/payout.test.mjs

import assert from 'node:assert/strict';
import * as fake from './_fake.js';
import { computePayout, moneyPledges, stripeCharge, sentTotal } from '../api/_payout.js';
import handler from '../api/booster-payout.js';

fake.install();
let pass = 0, fail = 0;
async function test(name, fn) {
  try { await fn(); pass++; console.log('  ✓', name); } catch (e) { fail++; console.log('  ✗', name, '\n       ', String(e && e.message || e)); }
}
function mockRes() { const r = { statusCode: 200, body: null, headers: {} }; r.status = (c) => { r.statusCode = c; return r; }; r.json = (j) => { r.body = j; return r; }; r.setHeader = (k, v) => { r.headers[k] = v; return r; }; return r; }

const P = (id, o = {}) => Object.assign({ id, site: 'aces', event_id: 'fall-2026', stripe_payment_intent: 'pi_' + id, paid_at: '2026-12-13T20:00:00Z', status: 'paid', amount_cents: 0 }, o);
const S = (o = {}) => Object.assign({ status: 'succeeded', charged: 0, refunded: 0, fee: 0, disputed: false }, o);

console.log('\nboosters payout');
await test('net = charged - Stripe fees - refunds, from Stripe numbers', async () => {
  const pledges = [
    P('a', { amount_cents: 5000, amount_paid_cents: 5000 }),                                   // $50 gift
    P('b', { amount_cents: 5181, amount_paid_cents: 5181, cover_fee: true, fee_cents: 181 }),  // donor covered the fee
    P('c', { amount_cents: 1000, amount_paid_cents: 1000, amount_refunded_cents: 1000, status: 'refunded' }),
  ];
  const stripe = { pi_a: S({ charged: 5000, fee: 175 }), pi_b: S({ charged: 5181, fee: 180 }), pi_c: S({ charged: 1000, refunded: 1000, fee: 59 }) };
  const t = await computePayout(pledges, async (pi) => stripe[pi]);
  assert.equal(t.charged_cents, 11181); assert.equal(t.fee_cents, 414); assert.equal(t.refunded_cents, 1000);
  assert.equal(t.net_cents, 11181 - 414 - 1000); assert.equal(t.payments, 3); assert.equal(t.donor_covered_cents, 181);
  assert.deepEqual(t.mismatched, []); assert.deepEqual(t.fee_waiting, []); assert.deepEqual(t.disputed, []);
});
await test('only this fundraiser\'s Aces pledges that took money count', () => {
  const list = moneyPledges([
    P('ok'), P('downer', { site: 'downer' }), P('nosite', { site: undefined }), P('old', { event_id: 'spring-2026' }),
    P('unpaid', { paid_at: '', amount_paid_cents: 0, status: 'invoiced' }), P('nopi', { stripe_payment_intent: '' }),
    P('removed_after_paid', { status: 'removed', amount_paid_cents: 500 }),
  ]);
  assert.deepEqual(list.map((p) => p.id), ['ok', 'removed_after_paid']);
});
await test('a Stripe read that fails throws (no short total is ever written)', async () => {
  await assert.rejects(computePayout([P('a', { amount_paid_cents: 100 })], async () => { throw new Error('stripe_500'); }), /stripe_500/);
});
await test('our amount vs Stripe differences and unsettled fees are listed, Stripe wins', async () => {
  const t = await computePayout([P('a', { amount_paid_cents: 5000 }), P('b', { amount_paid_cents: 900, amount_refunded_cents: 0 }), P('c', { amount_paid_cents: 700 })],
    async (pi) => ({ pi_a: S({ charged: 5100, fee: 178 }), pi_b: S({ charged: 900, refunded: 900, fee: 56 }), pi_c: S({ charged: 700, fee: null }) })[pi]);
  assert.equal(t.charged_cents, 6700); assert.equal(t.refunded_cents, 900); assert.equal(t.fee_cents, 234);
  assert.deepEqual(t.mismatched.map((m) => m.id + ':' + m.why).sort(), ['a:amount', 'b:refund']);
  assert.deepEqual(t.fee_waiting, ['c']);
});
await test('a payment Stripe says did not succeed is left out and flagged', async () => {
  const t = await computePayout([P('a', { amount_paid_cents: 5000 })], async () => S({ status: 'canceled' }));
  assert.equal(t.charged_cents, 0); assert.equal(t.payments, 0); assert.equal(t.mismatched[0].why, 'stripe_canceled');
});
await test('stripeCharge reads charged, refunded and the fee from the expanded charge', async () => {
  let url = '';
  const f = async (u) => { url = u; return { ok: true, json: async () => ({ status: 'succeeded', latest_charge: { amount_captured: 5181, amount_refunded: 0, disputed: false, balance_transaction: { fee: 180 } } }) }; };
  assert.deepEqual(await stripeCharge('pi_x', 'sk', f), { status: 'succeeded', charged: 5181, refunded: 0, fee: 180, disputed: false });
  assert.match(url, /payment_intents\/pi_x\?expand\[\]=latest_charge\.balance_transaction/);
  await assert.rejects(stripeCharge('pi_x', 'sk', async () => ({ ok: false, status: 429 })), /stripe_429/);
});
await test('sent total adds up the hand kept list', () => {
  assert.equal(sentTotal({ sent: [{ cents: 1000000, date: '2026-12-18' }, { cents: 250 }] }), 1000250);
  assert.equal(sentTotal(null), 0); assert.equal(sentTotal({}), 0);
});
await test('the endpoint refuses anyone without the cron secret or admin key', async () => {
  fake.reset();
  const res = mockRes(); await handler({ method: 'GET', headers: {}, query: {} }, res);
  assert.equal(res.statusCode, 401);
  const res2 = mockRes(); await handler({ method: 'GET', headers: { authorization: 'Bearer wrong' }, query: {} }, res2);
  assert.equal(res2.statusCode, 401);
});
await test('a failed run keeps the last good totals and the sent list', async () => {
  fake.reset();
  fake.seed('shootathon/_payout_aces', { net_cents: 123, owed_cents: 123, sent: [{ cents: 50, date: '2026-12-18' }] });
  fake.seed('pledges/a', P('a', { amount_paid_cents: 5000 }));
  fake.state.opts.fail.stripe = 500;
  const res = mockRes(); await handler({ method: 'GET', headers: { authorization: 'Bearer ' + process.env.CRON_SECRET }, query: {} }, res);
  fake.state.opts.fail.stripe = 0;
  assert.equal(res.body.ok, false);
  const d = fake.doc('shootathon/_payout_aces');
  assert.equal(d.net_cents, 123); assert.equal(d.sent.length, 1); assert.match(d.last_error, /stripe_500/);
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
