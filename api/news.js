// Vercel Serverless Function: /api/news   (public, GET)
// The game recaps Adam has posted (api/recap.js), in the shape the News page reads. Drafts and
// thrown away recaps are never sent. Cached at the edge for two minutes, so a post shows up fast
// and a busy night costs a handful of reads.
import { fbAdminConfigured, fsGet } from './_firestore.js';
import { RECAPS_PATH, recapsOf, postedNews } from './_recap.js';

export default async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.setHeader('Allow', 'GET'); return res.status(405).json({ error: 'method_not_allowed' }); }
  if (!fbAdminConfigured()) { res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=60'); return res.status(200).json({ posts: [] }); }
  let doc;
  try { doc = await fsGet(RECAPS_PATH); }
  catch (e) { res.setHeader('Cache-Control', 'no-store'); return res.status(503).json({ error: 'unavailable' }); }
  let posts = [];
  try { posts = postedNews(recapsOf(doc)); } catch (e) { posts = []; }
  res.setHeader('Cache-Control', 'public, max-age=30, s-maxage=120, stale-while-revalidate=86400');
  return res.status(200).json({ posts });
}
