// Vercel Serverless Function — /api/booster-payout   (hourly cron, see vercel.json)
// Keeps the running total of what Adam owes the boosters from the LM Aces Free Throw Fundraiser
// (see _payout.js for the math). Writes it to shootathon/_payout_aces: the computed fields only, so
// the hand kept `sent` list (what Adam has already sent Phil) is never touched. A run that can't read
// every payment from Stripe keeps the last good totals and records the error instead.
//
// Auth: Vercel cron sends `Authorization: Bearer <CRON_SECRET>`; an admin may also call it with the
// x-admin-key header. The reply is totals only, never donor details.

import { fsGet, fsPatchVerified, fsQueryStrict } from './_firestore.js';
import { SHOOTATHON } from './_shootathon.js';
import { keyGate } from './_staffauth.js';
import { PAYOUT_PATH, computePayout, stripeCharge, sentTotal } from './_payout.js';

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
  const key = process.env.STRIPE_SECRET_KEY || '';
  if (!key) return res.status(503).json({ error: 'stripe_not_configured' });
  const now = new Date().toISOString();
  let totals;
  try {
    const pledges = await fsQueryStrict('pledges', 'event_id', 'EQUAL', SHOOTATHON.eventId);
    totals = await computePayout(pledges, (pi) => stripeCharge(pi, key));
  } catch (e) {
    await fsPatchVerified(PAYOUT_PATH, { last_error: String((e && e.message) || e).slice(0, 200), last_try_at: now });
    return res.status(200).json({ ok: false, error: 'not_updated' });
  }
  let doc = null;
  try { doc = await fsGet(PAYOUT_PATH); } catch (e) { doc = null; }
  const sent = sentTotal(doc);
  const fields = Object.assign({}, totals, { sent_total_cents: sent, owed_cents: totals.net_cents - sent, computed_at: now, last_try_at: now, last_error: '' });
  const w = await fsPatchVerified(PAYOUT_PATH, fields);
  if (!w.ok) return res.status(200).json({ ok: false, error: 'save_failed' });
  return res.status(200).json({ ok: true, charged_cents: totals.charged_cents, fee_cents: totals.fee_cents, refunded_cents: totals.refunded_cents, net_cents: totals.net_cents, owed_cents: fields.owed_cents, payments: totals.payments });
}
