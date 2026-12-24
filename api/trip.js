// Vercel Serverless Function: /api/trip
// The hidden /phoenix page: flights, hotel, games, day by day schedule, packing list, rules and
// contacts for the team trip, for players AND parents behind ONE shared family code (Adam, 12/18/26).
// Nothing about the trip is in this repo (it is public); it all comes from Firestore, see _trip.js.
//
// GET  header x-trip-code: <family code>  ->  { trip, updated_at }   (trip.photos[] carry signed /api/trip-photo links)
//      401 wrong_code | 429 too_many_tries | 404 not_ready (no trip saved yet) | 503 not_configured
//
// Wrong codes have their OWN lock, not the coach one: a whole team of families on one hotel or school
// network mistyping must never lock the coaches out of scouting. 25 misses in 15 minutes per
// connection (IPv6: per /64), counted in Firestore so every server copy sees it; a locked connection
// is refused even with the right code, and every miss waits 400 ms.
import { fbAdminConfigured, fsGet } from './_firestore.js';
import { hit, peek } from './_ratelimit.js';
import { missKey } from './_staffauth.js';
import { TRIP_PATH, normTripCode, tripCodeMatches, tripOf, withPhotoLinks } from './_trip.js';

export const TRIP_MISS_LIMIT = 25;
export const TRIP_MISS_WINDOW = 15 * 60000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const json = (res, code, body) => { res.statusCode = code; res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store'); res.end(JSON.stringify(body)); };

export default async function handler(req, res) {
  if (req.method !== 'GET') return json(res, 405, { error: 'method' });
  if (!fbAdminConfigured()) return json(res, 503, { error: 'not_configured' });
  const h = req.headers || {};
  const code = normTripCode(Array.isArray(h['x-trip-code']) ? h['x-trip-code'][0] : h['x-trip-code']);
  if (!code) return json(res, 401, { error: 'wrong_code' });
  const who = missKey(req) || 'local';
  const before = await peek('tripmiss-ip', who, TRIP_MISS_LIMIT, TRIP_MISS_WINDOW).catch(() => null);
  if (before && before.over) return json(res, 429, { error: 'too_many_tries' });
  let doc;
  try { doc = await fsGet(TRIP_PATH); } catch { return json(res, 502, { error: 'unavailable' }); }
  if (!doc || !doc.code_hash) return json(res, 404, { error: 'not_ready' });
  if (!tripCodeMatches(doc, code)) {
    await hit('tripmiss-ip', who, TRIP_MISS_LIMIT, TRIP_MISS_WINDOW).catch(() => null);
    await sleep(400);
    return json(res, 401, { error: 'wrong_code' });
  }
  // the trip photos come with signed links (see _trip.js): they work only for a phone that had the code
  return json(res, 200, { trip: withPhotoLinks(tripOf(doc), doc), updated_at: typeof doc.updated_at === 'string' ? doc.updated_at : '' });
}
