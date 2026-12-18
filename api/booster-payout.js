// Vercel Serverless Function — /api/booster-payout. NOT on a schedule (Adam 12/17: "no need to have a live
// tracker, just update when I ask"): it runs when someone marks shootathon/_payout_aces refresh_now: true
// (api/paylink-queue.js picks that up within a minute), or when an admin calls this endpoint.
// Keeps the running total of what Adam owes the boosters from the LM Aces Free Throw Fundraiser
// (see _payout.js for the math). Writes it to shootathon/_payout_aces: the computed fields only, so
// the hand kept `sent` list (what Adam has already sent Phil) is never touched.
//
// It writes NOTHING new unless every number is sure: the payout doc must read cleanly (so `sent` is
// known), every `sent` entry must be whole cents, every payment must read from Stripe, and the count
// of payments may never drop below the last run's (a refunded payment still counts as a payment).
// Otherwise it keeps the last good totals and records last_error.
//
// Auth: Vercel cron sends `Authorization: Bearer <CRON_SECRET>`; an admin may also call it with the
// x-admin-key header. The reply is totals only, never donor details.

import { fsGetMeta, fsPatchVerified, fsQueryStrict } from './_firestore.js';
import { SHOOTATHON } from './_shootathon.js';
import { keyGate } from './_staffauth.js';
import { PAYOUT_PATH, computePayout, stripeSource, sentTotal } from './_payout.js';

function ctEq(a, b) {
  a = String(a || ''); b = String(b || '');
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
const isCron = (req) => { const c = process.env.CRON_SECRET || ''; return !!c && ctEq(req.headers['authorization'] || '', `Bearer ${c}`); };
const isAdmin = (req) => keyGate(req, req.headers['x-admin-key'], [process.env.ADMIN_PASSWORD]);

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!isCron(req) && !(await isAdmin(req))) return res.status(401).json({ error: 'unauthorized' });
  const r = await runPayout();
  return res.status(r.status).json(r.body);
}

// One update of the totals. Returns { status, body } (body = totals only, never donor details).
export async function runPayout() {
  const key = process.env.STRIPE_SECRET_KEY || '';
  if (!key) return { status: 503, body: { error: 'stripe_not_configured' } };
  const now = new Date().toISOString();
  const stop = async (why) => {
    try { await fsPatchVerified(PAYOUT_PATH, { last_error: String(why).slice(0, 200), last_try_at: now }); } catch (e) { /* nothing more to do */ }
    return { status: 200, body: { ok: false, error: 'not_updated' } };
  };

  // 1) What is there now (the `sent` list and last run's count). A failed read stops everything.
  let prev = null;
  try { const m = await fsGetMeta(PAYOUT_PATH); prev = m ? m.doc : null; } catch (e) { return stop('payout_doc_read_failed'); }
  let sent;
  try { sent = sentTotal(prev); } catch (e) { return stop(e.message); }

  // 2) The totals, all from Stripe.
  let totals;
  try {
    const pledges = await fsQueryStrict('pledges', 'event_id', 'EQUAL', SHOOTATHON.eventId);
    totals = await computePayout(pledges, stripeSource(key));
  } catch (e) { return stop((e && e.message) || e); }
  const prevCount = prev && Number.isInteger(prev.payments) ? prev.payments : 0;
  if (totals.payments < prevCount) return stop(`fewer_payments_than_last_run_${totals.payments}_${prevCount}`);

  // 3) Save the computed fields only.
  const fields = Object.assign({}, totals, { sent_total_cents: sent, owed_cents: totals.net_cents - sent, computed_at: now, last_try_at: now, last_error: '' });
  const w = await fsPatchVerified(PAYOUT_PATH, fields);
  if (!w.ok) return { status: 200, body: { ok: false, error: 'save_failed' } };
  return { status: 200, body: { ok: true, charged_cents: totals.charged_cents, fee_cents: totals.fee_cents, refunded_cents: totals.refunded_cents, net_cents: totals.net_cents, owed_cents: fields.owed_cents, payments: totals.payments, notes: totals.notes.length } };
}
