// What Adam owes the boosters from the LM Aces Free Throw Fundraiser (12/17, Adam: "keep track of
// how much total I am going to have to send to Phil ... with all totals correct (fees taken out)").
//
// Every fundraiser payment went through Stripe, so the totals come from Stripe itself, to the cent:
//   charged   what donors paid by card (including any card fee they chose to cover)
//   fee       Stripe's actual fee on each charge (Stripe keeps it even when it refunds)
//   refunded  money given back to donors
//   disputes  money Stripe took back for a card dispute, plus its dispute fee (a negative number)
//   net       charged - fee - refunded + disputes = what belongs to the boosters
// `sent` is a list kept by hand of what Adam has already sent; owed = net - what was sent.
//
// Which payments: every PaymentIntent Stripe has with metadata site 'aces' + kind 'donation' (every
// Aces donation checkout has set that since 11/4; the first fundraiser payment was 11/6), PLUS the
// PaymentIntent on every paid pledge (Stripe's search can lag a minute behind). Counted once each.
// So a second payment on the same pledge, a payment whose pledge record lost its PaymentIntent, or a
// payment the webhook never recorded is still counted, and listed for a look.
// ⚠ The metadata has no event id: when a NEXT fundraiser starts, scope the search by date.
//   Scoping it down lowers the payment count, which the handler refuses (count may never drop):
//   reset `payments` in shootathon/_payout_aces by hand at the same time.
//
// Anything that can't be read exactly (a charge or fee not expanded, a currency other than USD,
// fewer payments than last time) throws, so a short or wrong total is never written.

import { SHOOTATHON } from './_shootathon.js';
import { ownsRecord } from './_site.js';

export const PAYOUT_PATH = 'shootathon/_payout_aces';
export const SEARCH_QUERY = "metadata['site']:'aces' AND metadata['kind']:'donation'";

// The pledges that took money through Stripe: this fundraiser's Aces pledges with a PaymentIntent and
// a payment, whatever their status now (refunded or removed later still went through Stripe).
export function moneyPledges(pledges) {
  return (pledges || []).filter((p) => p && ownsRecord(p) && p.event_id === SHOOTATHON.eventId
    && p.stripe_payment_intent && (p.paid_at || (p.amount_paid_cents || 0) > 0));
}
// Paid online through Stripe but the record has no PaymentIntent: the search should still find the
// money; listed so someone looks.
export function paidWithoutPI(pledges) {
  return (pledges || []).filter((p) => p && ownsRecord(p) && p.event_id === SHOOTATHON.eventId && !p.offline
    && p.status === 'paid' && (p.payment_provider || 'stripe') === 'stripe' && !p.stripe_payment_intent).map((p) => p.id);
}

// One PaymentIntent (as Stripe returns it, latest_charge.balance_transaction expanded) -> numbers.
// Throws on anything that isn't exact.
export function readPI(pi) {
  if (!pi || !pi.id) throw new Error('stripe_bad_payment');
  if (pi.status !== 'succeeded') return { id: pi.id, ok: false, status: pi.status || '', pledge_id: (pi.metadata && pi.metadata.pledge_id) || '' };
  const ch = pi.latest_charge;
  if (!ch || typeof ch !== 'object') throw new Error('stripe_charge_not_expanded_' + pi.id);
  const bt = ch.balance_transaction;
  if (!bt || typeof bt !== 'object') throw new Error('stripe_fee_not_ready_' + pi.id);
  if (String(ch.currency || pi.currency || '').toLowerCase() !== 'usd' || String(bt.currency || '').toLowerCase() !== 'usd') throw new Error('stripe_not_usd_' + pi.id);
  const n = (v) => (Number.isInteger(v) && v >= 0 ? v : (() => { throw new Error('stripe_bad_number_' + pi.id); })());
  return { id: pi.id, ok: true, charged: n(ch.amount_captured), refunded: n(ch.amount_refunded), fee: n(bt.fee), disputed: !!ch.disputed, pledge_id: (pi.metadata && pi.metadata.pledge_id) || '' };
}

async function stripeGet(path, key, fetchImpl) {
  const r = await fetchImpl('https://api.stripe.com' + path, { headers: { Authorization: `Bearer ${key}` } });
  if (!r.ok) throw new Error('stripe_' + r.status);
  return r.json();
}
// The real Stripe calls, for the handler. Tests pass their own.
export function stripeSource(key, fetchImpl = fetch) {
  return {
    async search() {
      const out = [];
      let page = '';
      for (let i = 0; i < 60; i++) {
        const qs = new URLSearchParams({ query: SEARCH_QUERY, limit: '100' });
        qs.append('expand[]', 'data.latest_charge.balance_transaction');
        if (page) qs.set('page', page);
        const d = await stripeGet('/v1/payment_intents/search?' + qs.toString(), key, fetchImpl);
        if (!d || !Array.isArray(d.data)) throw new Error('stripe_search_bad_body');
        out.push(...d.data);
        if (!d.has_more) return out;
        page = d.next_page || '';
        if (!page) throw new Error('stripe_search_no_next_page');
      }
      throw new Error('stripe_search_too_many_pages');
    },
    get: (pi) => stripeGet(`/v1/payment_intents/${encodeURIComponent(pi)}?expand[]=latest_charge.balance_transaction`, key, fetchImpl),
    // What a dispute moved in the balance: the amount taken back plus the dispute fee (negative),
    // and money returned if it was won (positive). balance_transactions always comes inline (not expandable).
    async disputeNet(pi) {
      const d = await stripeGet(`/v1/disputes?payment_intent=${encodeURIComponent(pi)}&limit=100`, key, fetchImpl);
      if (!d || !Array.isArray(d.data)) throw new Error('stripe_disputes_bad_body');
      let net = 0;
      for (const dp of d.data) for (const bt of (dp.balance_transactions || [])) {
        if (!bt || typeof bt !== 'object' || !Number.isInteger(bt.net)) throw new Error('stripe_dispute_not_expanded');
        net += bt.net;
      }
      return net;
    },
  };
}

async function mapLimit(items, n, fn) {
  const out = new Array(items.length);
  let i = 0;
  const run = async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); } };
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, run));
  return out;
}

// The totals. src = { search(), get(pi), disputeNet(pi) } (see stripeSource). Throws rather than
// return anything short.
export async function computePayout(pledges, src, concurrency = 6) {
  const mine = moneyPledges(pledges);
  const byPI = new Map();
  for (const raw of await src.search()) { const r = readPI(raw); byPI.set(r.id, r); }
  const missing = [...new Set(mine.map((p) => p.stripe_payment_intent))].filter((pi) => !byPI.has(pi));
  for (const r of await mapLimit(missing, concurrency, async (pi) => readPI(await src.get(pi)))) byPI.set(r.id, r);

  let charged = 0, fee = 0, refunded = 0, disputes = 0, payments = 0;
  const disputed = [], notes = [];
  const ok = [...byPI.values()].filter((r) => r.ok && r.charged > 0);
  for (const r of ok) { payments++; charged += r.charged; refunded += r.refunded; fee += r.fee; }
  for (const r of ok.filter((x) => x.disputed)) { const d = await src.disputeNet(r.id); disputes += d; disputed.push({ pi: r.id, pledge: r.pledge_id, cents: d }); }
  if (!payments) throw new Error('no_payments_found');

  // Things worth a look (all already counted correctly above).
  const pledgeByPI = new Map(mine.map((p) => [p.stripe_payment_intent, p]));
  for (const p of mine) {
    const r = byPI.get(p.stripe_payment_intent);
    if (!r || !r.ok) { notes.push({ pledge: p.id, why: 'pledge_paid_but_stripe_' + ((r && r.status) || 'missing') }); continue; }
    const ours = p.amount_paid_cents || p.amount_cents || 0;
    if (ours !== r.charged) notes.push({ pledge: p.id, why: 'amount', ours, stripe: r.charged });
    if ((p.amount_refunded_cents || 0) !== r.refunded) notes.push({ pledge: p.id, why: 'refund', ours: p.amount_refunded_cents || 0, stripe: r.refunded });
  }
  for (const r of ok) if (!pledgeByPI.has(r.id)) notes.push({ pledge: r.pledge_id, pi: r.id, why: 'stripe_payment_not_on_pledge', stripe: r.charged });
  for (const id of paidWithoutPI(pledges)) notes.push({ pledge: id, why: 'paid_without_payment_intent' });
  const covered = mine.filter((p) => p.cover_fee && p.fee_cents && p.status !== 'refunded').reduce((a, p) => a + p.fee_cents, 0);

  return {
    charged_cents: charged, fee_cents: fee, refunded_cents: refunded, disputes_cents: disputes,
    net_cents: charged - fee - refunded + disputes, payments, donor_covered_cents: covered, disputed, notes,
  };
}

// What Adam has sent so far. Each entry needs whole cents as a positive integer; anything else is
// refused (a typed "$1,000" must never quietly count as 0).
export function sentTotal(doc) {
  const list = (doc && doc.sent) == null ? [] : doc.sent;
  if (!Array.isArray(list)) throw new Error('sent_not_a_list');
  let t = 0;
  for (const x of list) {
    const c = x && x.cents;
    if (!Number.isInteger(c) || c <= 0) throw new Error('sent_entry_bad_cents');
    t += c;
  }
  return t;
}
