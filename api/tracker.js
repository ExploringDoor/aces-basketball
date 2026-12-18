// Vercel Serverless Function: /api/tracker   (public, GET)
// The Central League Alumni Tracker data for aceshoops.com/tracker and the home page "Aces in
// College" strip: the live copy the server keeps up to date (api/tracker-sync.js), else the copy
// bundled with the deploy (public/data/cl-alumni.json). Same public data the old static file had.
// Cached at the edge for 5 minutes, so a busy day costs a handful of Firestore reads.
import { loadTracker } from './_tracker.js';

export default async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.setHeader('Allow', 'GET'); return res.status(405).json({ error: 'method_not_allowed' }); }
  let t;
  try { t = await loadTracker(); }
  catch (e) { res.setHeader('Cache-Control', 'no-store'); return res.status(503).json({ error: 'unavailable' }); }
  res.setHeader('Cache-Control', t.source === 'live'
    ? 'public, max-age=60, s-maxage=300, stale-while-revalidate=86400'
    : 'public, max-age=60, s-maxage=60');
  res.setHeader('X-Tracker-Source', t.source);
  return res.status(200).json(t.data);
}
