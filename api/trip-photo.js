// Vercel Serverless Function: /api/trip-photo   (GET, the Phoenix trip page's pictures)
// ?id=<photo id>&s=t|f&e=<expiry>&g=<signature>  ->  the picture
// The links come only from /api/trip, which answers only the family code (see _trip.js: the
// signature is made from the code's hash, so a changed code kills every old link at once).
// 403 bad_link | 404 not_found | 429 too_many_tries | 503 not_configured
// Bad links count against their own lock (60 in 15 minutes per connection), never the family or
// coach one. Pictures are cached on the phone only (private), never on Vercel's shared cache.
import { fbAdminConfigured, fsGet } from './_firestore.js';
import { hit, peek } from './_ratelimit.js';
import { missKey } from './_staffauth.js';
import { TRIP_PATH, PHOTO_ID, PHOTO_SIZES, photoPath, photoSigOk } from './_trip.js';

export const PHOTO_MISS_LIMIT = 60;
export const PHOTO_MISS_WINDOW = 15 * 60000;
const TYPES = ['image/jpeg', 'image/webp', 'image/png'];
const one = (v) => String(Array.isArray(v) ? v[0] : v == null ? '' : v);
const fail = (res, code, error) => { res.statusCode = code; res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store'); res.end(JSON.stringify({ error })); };

export default async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return fail(res, 405, 'method');
  if (!fbAdminConfigured()) return fail(res, 503, 'not_configured');
  const q = req.query || {};
  const id = one(q.id), size = one(q.s), exp = one(q.e), sig = one(q.g);
  if (!PHOTO_ID.test(id) || !PHOTO_SIZES.includes(size)) return fail(res, 403, 'bad_link');
  const who = missKey(req) || 'local';
  const before = await peek('tripphoto-ip', who, PHOTO_MISS_LIMIT, PHOTO_MISS_WINDOW).catch(() => null);
  if (before && before.over) return fail(res, 429, 'too_many_tries');
  let trip;
  try { trip = await fsGet(TRIP_PATH); } catch { return fail(res, 502, 'unavailable'); }
  if (!photoSigOk(trip, id, size, exp, sig)) {
    await hit('tripphoto-ip', who, PHOTO_MISS_LIMIT, PHOTO_MISS_WINDOW).catch(() => null);
    return fail(res, 403, 'bad_link');
  }
  let pic;
  try { pic = await fsGet(photoPath(id, size)); } catch { return fail(res, 502, 'unavailable'); }
  if (!pic || typeof pic.b64 !== 'string' || !pic.b64) return fail(res, 404, 'not_found');
  const buf = Buffer.from(pic.b64, 'base64');
  res.statusCode = 200;
  res.setHeader('Content-Type', TYPES.includes(pic.type) ? pic.type : 'image/jpeg');
  res.setHeader('Content-Length', String(buf.length));
  res.setHeader('Cache-Control', 'private, max-age=86400');
  res.setHeader('X-Robots-Tag', 'noindex');
  res.end(req.method === 'HEAD' ? undefined : buf);
}
