// Sends ONE donor's pay link without the admin page (12/13). Someone with direct database access
// (Adam's own Firebase login on his Mac, never a password typed anywhere) marks a pledge
// send_paylink_now: true; this every-minute cron sends that pledge's pay link the normal way
// (sendOnePayLink = the admin "Send just this pay link" code) and clears the mark. Donors can't set
// it: pledges are admin only in firestore.rules. Nothing marked = two small queries.
// send_reminder_now works the same way for a pledge already sent and still unpaid (12/17).
// shootathon/_payout_aces refresh_now: true updates the booster payout totals once (12/17).
import { fsQuery, fsPatch, fsGetMeta, fsPatchVerified } from './_firestore.js';
import { runPayout } from './booster-payout.js';
import { PAYOUT_PATH } from './_payout.js';
import { sendOnePayLink, sendOneReminder } from './shootathon.js';

function ctEq(a, b) {
  a = String(a); b = String(b);
  let d = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) d |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return d === 0;
}
const isCron = (req) => { const c = process.env.CRON_SECRET || ''; return !!c && ctEq(req.headers['authorization'] || '', `Bearer ${c}`); };

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!isCron(req)) return res.status(401).json({ error: 'unauthorized' });
  let marked = [];
  try { marked = await fsQuery('pledges', 'send_paylink_now', 'EQUAL', true); } catch (e) { return res.status(200).json({ ok: false }); }
  const out = [];
  for (const p of marked.slice(0, 5)) {
    // Clear the mark first so a slow send can never go out twice.
    await fsPatch(`pledges/${p.id}`, { send_paylink_now: false });
    try {
      const r = await sendOnePayLink(p.id);
      out.push({ id: p.id, status: r.status, emailed: (r.body && r.body.emailed) || 0 });
    } catch (e) { out.push({ id: p.id, error: true }); }
  }
  // Reminders (12/17): a pledge marked send_reminder_now gets the pay link email again, worded as a
  // reminder, only while it is still unpaid ('invoiced'). Cleared first by a claim inside sendOneReminder.
  let rem = [];
  try { rem = await fsQuery('pledges', 'send_reminder_now', 'EQUAL', true); } catch (e) { rem = []; }
  const reminded = [];
  for (const p of rem.slice(0, 5)) {
    try {   // sendOneReminder claims (clears the mark) itself, with a precondition, before it sends
      const r = await sendOneReminder(p.id);
      reminded.push({ id: p.id, status: r.status, ok: !!(r.body && r.body.ok), skipped: (r.body && r.body.skipped) || undefined, error: (r.body && r.body.error) || undefined });
    } catch (e) { reminded.push({ id: p.id, error: true }); }
  }
  // Booster payout totals, only when asked (12/17): someone with database access marks
  // shootathon/_payout_aces refresh_now: true. Claimed first so it runs once.
  let payout;
  try {
    const m = await fsGetMeta(PAYOUT_PATH);
    if (m && m.doc && m.doc.refresh_now === true) {
      const c = await fsPatchVerified(PAYOUT_PATH, { refresh_now: false, refresh_claimed_at: new Date().toISOString() }, 2, { ifUpdateTime: m.updateTime });
      if (c.ok) payout = (await runPayout()).body;
    }
  } catch (e) { payout = { ok: false }; }
  return res.status(200).json({ ok: true, sent: out, reminded, payout });
}
