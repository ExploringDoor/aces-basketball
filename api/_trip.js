// Team trip page (Adam, 12/18/26: "Phoenix Trip page that parents and players can access",
// "Both. Shared code."): pure helpers shared by /api/trip and the page, unit tested.
//
// The trip lives in Firestore, never in this repo (the repo is public on GitHub):
//   scouting_meta/aces_trip_phoenix   { site, code_salt, code_hash, json, updated_at }
// json = the trip below as a JSON string (a string keeps every list in the order it was written).
// code_hash = sha256(code_salt + "|" + normTripCode(code)). The family code itself is stored nowhere.
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

export const TRIP_PATH = 'scouting_meta/aces_trip_phoenix';

/** What families type: case, spaces and dashes don't matter ("Saguaro 1234" = "saguaro-1234"). */
export const normTripCode = (c) => String(c || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 40);
export const tripCodeHash = (salt, code) => createHash('sha256').update(String(salt || '') + '|' + normTripCode(code)).digest('hex');
/** Constant time: a wrong code leaks nothing by timing. */
export function tripCodeMatches(doc, code) {
  const n = normTripCode(code);
  if (!doc || !n || typeof doc.code_hash !== 'string' || doc.code_hash.length !== 64) return false;
  const a = Buffer.from(tripCodeHash(doc.code_salt, n), 'hex'), b = Buffer.from(doc.code_hash, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}

const str = (v, n) => (typeof v === 'string' || typeof v === 'number' ? String(v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, n) : '');
const arr = (v, n) => (Array.isArray(v) ? v.slice(0, n) : []);
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const ymd = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : '');
/** Digits for a tel: link, '' when it isn't a phone number. */
export const telOf = (p) => { const d = String(p || '').replace(/[^\d+]/g, ''); return /^\+?\d{7,15}$/.test(d) ? d : ''; };
const keep = (o) => Object.values(o).some((x) => (Array.isArray(x) ? x.length : !!x));
/** Only plain https links (a watch link, a forecast page); anything else, javascript: included, is dropped. */
export const httpsUrl = (v) => { const s = str(v, 300); return /^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(\/[^\s"'<>\\]*)?$/i.test(s) ? s : ''; };
/** A plain email address for a mailto: link, '' otherwise. */
export const emailOf = (v) => { const s = str(v, 80); return /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(s) ? s : ''; };
const num = (v, lo, hi) => { if (v === '' || v === null || v === undefined) return null; const n = Number(v); return Number.isFinite(n) && n >= lo && n <= hi ? n : null; };

// ── Trip photos (Adam, 12/23/26: "make a spot on the password protected parents page for these pics").
// The pictures are never in this repo and never on a public link. Each one is two Firestore docs,
//   scouting_meta/aces_trip_photo_<id>_t  { site, type, b64 }   small, for the grid
//   scouting_meta/aces_trip_photo_<id>_f  { site, type, b64 }   big, for the full screen viewer
// plus one row in the trip json: photos[{ id, date, caption, w, h }], newest first.
// /api/trip gives the page each picture's link with a signature made from the family code's hash,
// so only a phone that opened the page with the code gets working links. A link runs to the end of
// the next day (UTC) and dies at once when the family code changes. /api/trip-photo checks it.
export const PHOTO_ID = /^[A-Za-z0-9_-]{8,40}$/;
export const PHOTO_SIZES = ['t', 'f'];
export const photoPath = (id, size) => `scouting_meta/aces_trip_photo_${id}_${size}`;
const DAY_S = 86400;
/** The same expiry all day, so the links (and the phone's cached pictures) stay put through a visit. */
export const photoExp = (nowMs = Date.now()) => (Math.floor(nowMs / 1000 / DAY_S) + 2) * DAY_S;
export const photoSig = (codeHash, id, size, exp) => createHmac('sha256', 'aces-trip-photo|' + codeHash).update(`${id}|${size}|${exp}`).digest('base64url').slice(0, 32);
export const photoUrl = (codeHash, id, size, exp) => `/api/trip-photo?id=${id}&s=${size}&e=${exp}&g=${photoSig(codeHash, id, size, exp)}`;
/** Constant time. False for a bad id or size, an expired or too far out date, or a changed code. */
export function photoSigOk(doc, id, size, exp, sig, nowMs = Date.now()) {
  if (!doc || typeof doc.code_hash !== 'string' || doc.code_hash.length !== 64) return false;
  if (!PHOTO_ID.test(String(id || '')) || !PHOTO_SIZES.includes(size)) return false;
  if (!/^\d{1,12}$/.test(String(exp || ''))) return false;
  const e = Number(exp), now = Math.floor(nowMs / 1000);
  if (e < now || e > now + 3 * DAY_S) return false;
  const want = Buffer.from(photoSig(doc.code_hash, id, size, e)), got = Buffer.from(String(sig || '').slice(0, 64));
  return want.length === got.length && timingSafeEqual(want, got);
}
/** The trip as /api/trip sends it: every photo row carries its two signed links. */
export function withPhotoLinks(trip, doc, nowMs = Date.now()) {
  const exp = photoExp(nowMs), h = doc && doc.code_hash;
  if (typeof h !== 'string' || h.length !== 64) return { ...trip, photos: [] };
  return { ...trip, photos: trip.photos.map((p) => ({ ...p, thumb: photoUrl(h, p.id, 't', exp), full: photoUrl(h, p.id, 'f', exp) })) };
}

/** Everything the page can show. Unknown fields are dropped, every string is capped, empty rows go. */
export function cleanTrip(raw) {
  const t = obj(raw);
  const hotel = obj(t.hotel);
  const wx = obj(t.weather);
  const br = obj(t.bracket);
  return {
    title: str(t.title, 60) || 'Phoenix Trip',
    dates: str(t.dates, 80),
    intro: str(t.intro, 800),
    updates: arr(t.updates, 20).map((u) => ({ at: str(obj(u).at, 40), text: str(obj(u).text, 500) })).filter((u) => u.text),
    flights: arr(t.flights, 6).map((f) => { f = obj(f); return { label: str(f.label, 40), date: ymd(f.date), airline: str(f.airline, 40), number: str(f.number, 20), depart: str(f.depart, 100), arrive: str(f.arrive, 100), meet: str(f.meet, 300) }; }).filter(keep),
    hotel: { name: str(hotel.name, 100), address: str(hotel.address, 200), phone: str(hotel.phone, 30), note: str(hotel.note, 500) },
    games: arr(t.games, 10).map((g) => { g = obj(g); return { date: ymd(g.date), time: str(g.time, 20), title: str(g.title, 30), opp: str(g.opp, 60), where: str(g.where, 120), address: str(g.address, 200), uniform: str(g.uniform, 40), note: str(g.note, 400), result: str(g.result, 40), watch: httpsUrl(g.watch), watch_label: str(g.watch_label, 40) }; }).filter((g) => g.opp || g.date),
    days: arr(t.days, 12).map((d) => { d = obj(d); return { date: ymd(d.date), title: str(d.title, 80), items: arr(d.items, 25).map((i) => { i = obj(i); return { time: str(i.time, 20), text: str(i.text, 240), where: str(i.where, 160), note: str(i.note, 300) }; }).filter((i) => i.text) }; }).filter((d) => d.date || d.items.length),
    pack_notes: arr(t.pack_notes, 6).map((i) => { i = obj(i); return { title: str(i.title, 60), text: str(i.text, 1000), link: httpsUrl(i.link), link_label: str(i.link_label, 60) }; }).filter((i) => i.text),
    packing: arr(t.packing, 10).map((p) => { p = obj(p); return { group: str(p.group, 40), items: arr(p.items, 50).map((x) => str(x, 120)).filter(Boolean) }; }).filter((p) => p.items.length),
    rules: arr(t.rules, 25).map((x) => str(x, 400)).filter(Boolean),
    contacts: arr(t.contacts, 12).map((c) => { c = obj(c); return { name: str(c.name, 60), role: str(c.role, 60), phone: str(c.phone, 30), email: emailOf(c.email) }; }).filter((c) => c.name),
    photos: arr(t.photos, 400).map((p) => { p = obj(p); const id = String(p.id || ''); return { id: PHOTO_ID.test(id) ? id : '', date: ymd(p.date), caption: str(p.caption, 200), w: num(p.w, 1, 20000), h: num(p.h, 1, 20000) }; }).filter((p) => p.id),
    info: arr(t.info, 15).map((i) => { i = obj(i); return { title: str(i.title, 80), text: str(i.text, 1500) }; }).filter((i) => i.title && i.text),
    // the Weather box: a live forecast for lat/lon (the page asks Open-Meteo itself), a note, a forecast page
    weather: { place: str(wx.place, 40), lat: num(wx.lat, -90, 90), lon: num(wx.lon, -180, 180), note: str(wx.note, 600), link: httpsUrl(wx.link) },
    // the tournament's games in order; "top" is the home team (the bracket's own rule)
    bracket: {
      title: str(br.title, 80), note: str(br.note, 400),
      // the tournament's own website (12/20, Phil: link the Cactus Jam site)
      link: httpsUrl(br.link), link_label: str(br.link_label, 60),
      games: arr(br.games, 24).map((g) => { g = obj(g); return { n: str(g.n, 6), date: ymd(g.date), time: str(g.time, 20), top: str(g.top, 60), bottom: str(g.bottom, 60), label: str(g.label, 40), top_score: str(g.top_score, 4), bottom_score: str(g.bottom_score, 4) }; }).filter((g) => g.top || g.bottom),
    },
  };
}

/** The stored trip, cleaned. A missing or broken json field is an empty trip, never an error. */
export function tripOf(doc) {
  let raw = {};
  try { raw = doc && typeof doc.json === 'string' ? JSON.parse(doc.json) : {}; } catch { raw = {}; }
  return cleanTrip(raw);
}
