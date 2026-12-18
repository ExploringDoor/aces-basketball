// What Adam owes the boosters from the LM Aces Free Throw Fundraiser (12/17, Adam: "keep track of
// how much total I am going to have to send to Phil ... with all totals correct (fees taken out)").
//
// Every fundraiser payment went through Stripe. For each one we ask Stripe itself what was really
// charged, refunded and kept as the card fee, so the totals match the Stripe account to the cent:
//   charged   what donors paid by card (including any card fee they chose to cover)
//   fee       Stripe's actual fees on those charges (Stripe keeps the fee even when it refunds)
//   refunded  money given back to donors
//   net       charged - fee - refunded = what belongs to the boosters
// `sent` is a list kept by hand of what Adam has already sent; owed = net - what was sent.

import { SHOOTATHON } from './_shootathon.js';
import { ownsRecord } from './_site.js';

export const PAYOUT_PATH = 'shootathon/_payout_aces';

// The pledges that took money: this fundraiser's Aces pledges with a Stripe payment, whatever their
// status now (a paid gift later refunded or removed still went through Stripe and still had a fee).
export function moneyPledges(pledges) {
  return (pledges || []).filter((p) => p && ownsRecord(p) && p.event_id === SHOOTATHON.eventId
    && p.stripe_payment_intent && (p.paid_at || (p.amount_paid_cents || 0) > 0));
}

// One payment as Stripe sees it.
export async function stripeCharge(pi, key, fetchImpl = fetch) {
  const r = await fetchImpl(`https://api.stripe.com/v1/payment_intents/${encodeURIComponent(pi)}?expand[]=latest_charge.balance_transaction`,
    { headers: { Authorization: `Bearer ${key}` } });
  if (!r.ok) throw new Error('stripe_' + r.status);
  const d = await r.json();
  const ch = (d && typeof d.latest_charge === 'object' && d.latest_charge) || {};
  const bt = (typeof ch.balance_transaction === 'object' && ch.balance_transaction) || null;
  return {
    status: d.status || '',
    charged: ch.amount_captured || 0,
    refunded: ch.amount_refunded || 0,
    fee: bt ? (bt.fee || 0) : null,   // null = Stripe has not settled the fee yet
    disputed: !!ch.disputed,
  };
}

async function mapLimit(items, n, fn) {
  const out = new Array(items.length);
  let i = 0;
  const run = async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); } };
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, run));
  return out;
}

// The totals. getCharge(pi) -> stripeCharge's shape. Throws if any payment can't be read, so a
// Stripe hiccup never writes a total that is short.
export async function computePayout(pledges, getCharge, concurrency = 8) {
  const list = moneyPledges(pledges);
  const rows = await mapLimit(list, concurrency, async (p) => ({ p, s: await getCharge(p.stripe_payment_intent) }));
  let charged = 0, fee = 0, refunded = 0, covered = 0, payments = 0;
  const waiting = [], disputed = [], mismatched = [];
  for (const { p, s } of rows) {
    if (s.status !== 'succeeded' || !s.charged) { mismatched.push({ id: p.id, why: 'stripe_' + (s.status || 'no_charge') }); continue; }
    payments++;
    charged += s.charged;
    refunded += s.refunded;
    if (s.fee == null) waiting.push(p.id); else fee += s.fee;
    if (s.disputed) disputed.push({ id: p.id, cents: s.charged });
    if (p.cover_fee && p.fee_cents) covered += p.fee_cents;
    const paidHere = p.amount_paid_cents || p.amount_cents || 0;
    if (paidHere !== s.charged) mismatched.push({ id: p.id, why: 'amount', ours: paidHere, stripe: s.charged });
    if ((p.amount_refunded_cents || 0) !== s.refunded) mismatched.push({ id: p.id, why: 'refund', ours: p.amount_refunded_cents || 0, stripe: s.refunded });
  }
  return {
    charged_cents: charged, fee_cents: fee, refunded_cents: refunded, net_cents: charged - fee - refunded,
    payments, donor_covered_cents: covered, fee_waiting: waiting, disputed, mismatched,
  };
}

export const sentTotal = (doc) => ((doc && Array.isArray(doc.sent)) ? doc.sent : []).reduce((a, x) => a + (parseInt(x && x.cents, 10) || 0), 0);
