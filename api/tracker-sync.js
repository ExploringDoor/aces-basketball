// Vercel Serverless Function: /api/tracker-sync   (cron once a night, 4 AM Eastern, November to April)
// Keeps the Central League Alumni Tracker (aceshoops.com/tracker, the home page "Aces in College"
// strip, the Monday "Aces in College" email) up to date by itself: after each game it reads the
// college's schedule, box score and season stats pages and fills in the result and his box line.
// Replaced the morning job on Adam's Mac 12/18/26 (Adam: "why is it asking me every morning", "3.").
// The work is in api/_trackersync.js. Adam, 12/18/26: "I dont want the website server to check every
// 20 minutes... Just do it once a night". 09:00 UTC = 4 AM Eastern (5 AM in daylight time): late
// games are posted by then, and it's before the Monday 7 AM email.
//
// Auth: Vercel cron only (Authorization: Bearer CRON_SECRET). A one-off cron entry may add
// ?force=1 (run even if nothing is due yet) and/or ?dry=1 (work it all out, save nothing but a
// report on the status doc).
import { fbAdminConfigured } from './_firestore.js';
import { syncTracker } from './_trackersync.js';

function ctEq(a, b) {
  a = String(a || ''); b = String(b || '');
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
const isCron = (req) => { const c = process.env.CRON_SECRET || ''; return !!c && ctEq(req.headers['authorization'] || '', `Bearer ${c}`); };

export default function handler(req, res) { return run(req, res, new Date()); }

// `deps` lets the tests swap the page fetcher and the time budget.
export async function run(req, res, at, deps = {}) {
  res.setHeader('Cache-Control', 'no-store');
  if (!isCron(req)) return res.status(401).json({ error: 'unauthorized' });
  if (!fbAdminConfigured()) return res.status(503).json({ error: 'not_configured' });
  const q = req.query || {};
  try {
    const r = await syncTracker({
      at, force: String(q.force || '') === '1', dry: String(q.dry || '') === '1',
      fetchPage: deps.fetchPage, budgetMs: deps.budgetMs, pauseMs: deps.pauseMs,
    });
    return res.status(200).json(r);
  } catch (e) {
    return res.status(200).json({ ok: false, error: 'status_unreadable' });
  }
}
