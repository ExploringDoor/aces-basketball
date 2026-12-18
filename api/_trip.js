// Team trip page (Adam, 12/18/26: "Phoenix Trip page that parents and players can access",
// "Both. Shared code."): pure helpers shared by /api/trip and the page, unit tested.
//
// The trip lives in Firestore, never in this repo (the repo is public on GitHub):
//   scouting_meta/aces_trip_phoenix   { site, code_salt, code_hash, json, updated_at }
// json = the trip below as a JSON string (a string keeps every list in the order it was written).
// code_hash = sha256(code_salt + "|" + normTripCode(code)). The family code itself is stored nowhere.
import { createHash, timingSafeEqual } from 'node:crypto';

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

/** Everything the page can show. Unknown fields are dropped, every string is capped, empty rows go. */
export function cleanTrip(raw) {
  const t = obj(raw);
  const hotel = obj(t.hotel);
  return {
    title: str(t.title, 60) || 'Phoenix Trip',
    dates: str(t.dates, 80),
    intro: str(t.intro, 800),
    updates: arr(t.updates, 20).map((u) => ({ at: str(obj(u).at, 40), text: str(obj(u).text, 500) })).filter((u) => u.text),
    flights: arr(t.flights, 6).map((f) => { f = obj(f); return { label: str(f.label, 40), date: ymd(f.date), airline: str(f.airline, 40), number: str(f.number, 20), depart: str(f.depart, 100), arrive: str(f.arrive, 100), meet: str(f.meet, 300) }; }).filter(keep),
    hotel: { name: str(hotel.name, 100), address: str(hotel.address, 200), phone: str(hotel.phone, 30), note: str(hotel.note, 500) },
    games: arr(t.games, 10).map((g) => { g = obj(g); return { date: ymd(g.date), time: str(g.time, 20), opp: str(g.opp, 60), where: str(g.where, 120), address: str(g.address, 200), uniform: str(g.uniform, 40), note: str(g.note, 300), result: str(g.result, 40) }; }).filter((g) => g.opp || g.date),
    days: arr(t.days, 12).map((d) => { d = obj(d); return { date: ymd(d.date), title: str(d.title, 80), items: arr(d.items, 25).map((i) => { i = obj(i); return { time: str(i.time, 20), text: str(i.text, 240), where: str(i.where, 160), note: str(i.note, 300) }; }).filter((i) => i.text) }; }).filter((d) => d.date || d.items.length),
    packing: arr(t.packing, 10).map((p) => { p = obj(p); return { group: str(p.group, 40), items: arr(p.items, 50).map((x) => str(x, 120)).filter(Boolean) }; }).filter((p) => p.items.length),
    rules: arr(t.rules, 25).map((x) => str(x, 400)).filter(Boolean),
    contacts: arr(t.contacts, 12).map((c) => { c = obj(c); return { name: str(c.name, 60), role: str(c.role, 60), phone: str(c.phone, 30) }; }).filter((c) => c.name),
    info: arr(t.info, 15).map((i) => { i = obj(i); return { title: str(i.title, 80), text: str(i.text, 1500) }; }).filter((i) => i.title && i.text),
  };
}

/** The stored trip, cleaned. A missing or broken json field is an empty trip, never an error. */
export function tripOf(doc) {
  let raw = {};
  try { raw = doc && typeof doc.json === 'string' ? JSON.parse(doc.json) : {}; } catch { raw = {}; }
  return cleanTrip(raw);
}
