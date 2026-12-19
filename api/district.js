// Vercel Serverless Function: /api/district   (public, GET)
// The District 1 Class 6A power ratings for aceshoops.com/playoffs: the table saved by the nightly
// read (api/district-sync.js) plus this season's rules and dates. Public numbers from District 1;
// nothing else from the document is sent. Cached at the edge for 10 minutes.
import { fbAdminConfigured, fsGet } from './_firestore.js';
import { easternParts } from './_college.js';
import { DISTRICT_PATH, publicView } from './_district.js';

export default function handler(req, res) { return run(req, res, new Date()); }

// `at` is the moment to act as of (the tests pass one).
export async function run(req, res, at) {
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.setHeader('Allow', 'GET'); return res.status(405).json({ error: 'method_not_allowed' }); }
  if (!fbAdminConfigured()) { res.setHeader('Cache-Control', 'no-store'); return res.status(503).json({ error: 'not_configured' }); }
  let doc;
  try { doc = await fsGet(DISTRICT_PATH); }
  catch (e) { res.setHeader('Cache-Control', 'no-store'); return res.status(503).json({ error: 'unavailable' }); }
  let view = null;
  try { view = publicView(doc, easternParts(at).date); } catch (e) { view = null; }   // a broken saved table is "nothing to show", never a crash
  if (!view) { res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=120'); return res.status(404).json({ error: 'not_ready' }); }
  res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=600, stale-while-revalidate=86400');
  return res.status(200).json(view);
}
