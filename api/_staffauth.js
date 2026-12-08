// Who is calling a coach tool. One staff list, one password per coach, shared
// by /api/scouting and /api/practice so a coach signs in the same way on both
// hidden pages (and the phone remembers one password, localStorage
// aces-scouting-key, for both).
//
//   scouting_meta/aces_staff   { site, staff: [{ name, code }], updated_at, updated_by }
//
// Header x-scouting-key = a coach's OWN code (from the staff list) or
// ADMIN_PASSWORD. The header name is historical: it stays so coaches'
// remembered passwords keep working. The staff list is read on every call so
// a removed code stops working at once.
import { randomInt } from 'node:crypto';
import { fsGet, fsPatch } from './_firestore.js';
import { clientIp, hit, peek } from './_ratelimit.js';
import { SITE_TAG } from './_site.js';
import { DEFAULT_STAFF, cleanStaffList, normCode, codeKey, codeFor } from './_scouting.js';

export const STAFF_PATH = `scouting_meta/${SITE_TAG}_staff`;

/** Constant-time string compare so a password check leaks nothing by timing. */
export function ctEq(a, b) {
  a = String(a || ''); b = String(b || '');
  if (!a || a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
/** Grugan47!: the coach's first name, two or three digits, a bang. */
// Six digits (Grugan447218!) since the 12/3 audit: still easy to read out, 900,000 guesses per
// coach behind the shared wrong-password lock below (10 misses per 15 minutes per connection).
export const newCode = (name) => codeFor(name, String(randomInt(100000, 999999)));
// Adam's password opens everything (every coach's password, player codes, the Free Throw Fundraiser
// admin), so a typed-in one for him must be at least this long. Audit 12/3: his was 7 characters.
export const OWNER_CODE_MIN = 10;

// Wrong-password throttle, per IP. Review 11/6: the code shape and the coach names are visible in
// the public bundle, so without this a loop could try every code in a minute. Audit 12/3: the old
// memory-only counter lived in one server copy and was checked before the miss was recorded, so a
// burst of parallel guesses all got through. Now every miss is also counted in Firestore
// (ratelimits/authmiss-ip_*, shared by every server copy), the lock is checked before AND after a
// guess, and a locked-out IP is refused even when the guess is right. Ten misses in fifteen minutes
// locks that IP for the rest of the window; every miss also waits 400 ms so a loop crawls.
export const MISS_LIMIT = 10;
export const MISS_WINDOW = 15 * 60000;
// Per coach, across every connection: guesses that start with a coach's first name (every staff
// password is Name + digits + "!") are capped too, so rotating addresses or a proxy pool doesn't
// buy unlimited tries at one coach (Adam's opens everything). A real coach never misses 30 times.
export const NAME_MISS_LIMIT = 30;
export const NAME_MISS_WINDOW = 6 * 60 * 60000;
const misses = new Map();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** The connection a miss is counted against. IPv6: the /64 block (one home or phone gets a whole
 *  /64, so counting single addresses would let one attacker rotate through billions). */
export function missKey(req) {
  const ip = clientIp(req);
  if (!ip.includes(':')) return ip;
  const full = ip.includes('::') ? (() => { const [a, b] = ip.split('::'); const l = a ? a.split(':') : [], r = b ? b.split(':') : []; return l.concat(Array(Math.max(0, 8 - l.length - r.length)).fill('0'), r); })() : ip.split(':');
  return full.slice(0, 4).map((h) => (h || '0').toLowerCase().replace(/^0+(?=.)/, '')).join(':') + '::/64';
}
/** "adam" from "Adam4821!": the coach a guess is aimed at. '' when it doesn't look like one. */
export const guessName = (key) => { const m = /^[A-Za-z]{2,24}/.exec(String(key || '').trim()); return m ? m[0].toLowerCase() : ''; };
export function throttled(req) {
  const m = misses.get(missKey(req) || 'local');
  return !!(m && m.count >= MISS_LIMIT && Date.now() - m.first < MISS_WINDOW);
}
/** Is this caller (or the coach this key is aimed at) locked out? Memory first (free), then the shared counts. */
export async function lockedOut(req, key) {
  if (throttled(req)) return true;
  const name = guessName(key);
  const [ip, nm] = await Promise.all([
    peek('authmiss-ip', missKey(req), MISS_LIMIT, MISS_WINDOW).catch(() => null),
    name ? peek('authmiss-name', name, NAME_MISS_LIMIT, NAME_MISS_WINDOW).catch(() => null) : null,
  ]);
  return !!((ip && ip.over) || (nm && nm.over));
}
export async function noteMiss(req, key) {
  const ip = missKey(req) || 'local', now = Date.now();
  const m = misses.get(ip);
  if (!m || now - m.first >= MISS_WINDOW) misses.set(ip, { first: now, count: 1 }); else m.count++;
  if (misses.size > 5000) misses.clear();
  const name = guessName(key);
  await Promise.all([
    hit('authmiss-ip', missKey(req), MISS_LIMIT, MISS_WINDOW).catch(() => null),
    name ? hit('authmiss-name', name, NAME_MISS_LIMIT, NAME_MISS_WINDOW).catch(() => null) : null,
  ]);
  await sleep(400);
}
export const isAdminKey = (k) => ctEq(k, process.env.ADMIN_PASSWORD);
/** Any shared password header (ADMIN_PASSWORD, CHECKIN_PASSWORD, SCORES_PASSCODE) through the SAME
 *  lock as the coach passwords (audit 12/3: 15 endpoints checked the admin key with no limit, so the
 *  coach lock could be stepped around by guessing there). True when `key` matches one of `secrets`.
 *  An empty key is just "not signed in": not counted. */
export async function keyGate(req, key, secrets) {
  key = String(key || '');
  if (!key) return false;
  if (await lockedOut(req, key)) return false;
  if ((secrets || []).some((s) => s && ctEq(key, s))) return true;
  await noteMiss(req, key);
  return false;
}

/** The staff list, bootstrapped from DEFAULT_STAFF with fresh codes the first
 *  time anyone asks, so Adam's first admin visit already has codes to hand out. */
export async function loadStaff() {
  const d = await fsGet(STAFF_PATH);
  // Only a MISSING document bootstraps. An admin who removes everyone to rebuild the list must
  // not have the six defaults come back on the next request.
  if (d && Array.isArray(d.staff)) return cleanStaffList(d.staff);
  const fresh = cleanStaffList(DEFAULT_STAFF.map((name) => ({ name, code: newCode(name) })));
  await fsPatch(STAFF_PATH, { site: SITE_TAG, staff: fresh, updated_at: new Date().toISOString(), updated_by: 'setup' });
  return fresh;
}
export async function saveStaff(list, by) {
  const r = await fsPatch(STAFF_PATH, { site: SITE_TAG, staff: list, updated_at: new Date().toISOString(), updated_by: by });
  return !(r && r.error);
}

// Coach sign ins (Adam, 11/25): every coach tool call carries the coach's password, so "signed in"
// = the first call from that coach on that tool in 20 minutes. Newest first, last 400 kept.
//   scouting_meta/aces_staff_signins   { site, log: [{ name, page, device, at }] }
// Only the admin password (and Adam's own staff password) can read it.
export const SIGNINS_PATH = `scouting_meta/${SITE_TAG}_staff_signins`;
const SIGNIN_GAP = 20 * 60000;
const noted = new Map();
const pageOf = (req) => {
  const u = String((req && req.url) || '');
  return u.includes('/api/practice') ? 'Practice plans' : u.includes('/api/playbook') ? 'Team Playbook' : u.includes('/api/scouting') ? 'Scouting' : u.includes('/api/shootathon') ? 'Free Throw Fundraiser admin' : 'Coach tools';
};
const deviceOf = (req) => {
  const ua = String((req && req.headers && req.headers['user-agent']) || '');
  return /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /CrOS/.test(ua) ? 'Chromebook' : /Macintosh/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows PC' : 'Other';
};
export async function noteSignIn(req, name) {
  try {
    const page = pageOf(req), key = `${String(name).toLowerCase()}|${page}`, now = Date.now();
    if (now - (noted.get(key) || 0) < SIGNIN_GAP) return;
    noted.set(key, now);
    if (noted.size > 500) noted.clear();
    const d = await fsGet(SIGNINS_PATH);
    const log = Array.isArray(d && d.log) ? d.log.filter((e) => e && e.name && e.at) : [];
    const prev = log.find((e) => e.name === name && e.page === page);
    if (prev && now - Date.parse(prev.at) < SIGNIN_GAP) return;   // another server copy already noted it
    log.unshift({ name, page, device: deviceOf(req), at: new Date(now).toISOString() });
    await fsPatch(SIGNINS_PATH, { site: SITE_TAG, log: log.slice(0, 400) });
  } catch { /* a missed note must never stop a coach from signing in */ }
}
/* Adam's own staff password is the admin everywhere (Adam, 11/27: "why wouldn't Adam be admin?"). The
   ADMIN_PASSWORD env var still works too; nobody needs to know it. */
export const isOwner = (name) => String(name || '').trim().toLowerCase() === 'adam';
export const seesSignIns = (role, name) => role === 'admin' || isOwner(name);
export async function loadSignIns() {
  const d = await fsGet(SIGNINS_PATH).catch(() => null);
  return Array.isArray(d && d.log) ? d.log.filter((e) => e && e.name && e.at).map((e) => ({ name: String(e.name), page: String(e.page || ''), device: String(e.device || ''), at: String(e.at) })) : [];
}

/** Who is calling: the admin, a coach by their own code, or null for nobody.
 *  { role: 'admin' | 'coach', name, staff } */
export async function resolveAuth(req) {
  const k = String((req.headers && req.headers['x-scouting-key']) || '');
  if (await lockedOut(req, k)) return { role: 'blocked' };
  if (isAdminKey(k)) return { role: 'admin', name: 'Admin', staff: await loadStaff() };
  const code = normCode(k);
  if (!code) { if (k) await noteMiss(req, k); return null; }
  const staff = await loadStaff();
  const found = staff.find((c) => c.code && ctEq(codeKey(c.code), codeKey(code)));
  if (found) {
    if (await lockedOut(req, k)) return { role: 'blocked' };   // misses landed while we looked: a burst, not a coach
    await noteSignIn(req, found.name);
    return { role: isOwner(found.name) ? 'admin' : 'coach', name: found.name, staff };
  }
  await noteMiss(req, k);
  return null;
}

/** What a caller may see of the staff list: names always, codes only for the admin. */
export const staffFor = (auth) => auth.staff.map((c) => (auth.role === 'admin' ? { name: c.name, code: c.code } : { name: c.name }));

/** A coach's own staff code used somewhere other than scouting (the Team Playbook coach page).
 *  Returns the coach's name, or '' (counting the miss against the same per-IP throttle). */
export async function staffCodeName(req, key) {
  if (await lockedOut(req, key)) return '';
  const code = normCode(key);
  if (!code) { if (key) await noteMiss(req, key); return ''; }
  // 12/8/26: during a database outage this used to fall back to an EMPTY staff list, so a right
  // passcode looked wrong AND was counted as a miss (enough of those lock the coach out). If the
  // list can't be read, say so; never count it against the coach.
  const staff = await loadStaff().catch(() => null);
  if (!staff) throw new Error('staff_unavailable');
  const found = staff.find((c) => c.code && ctEq(codeKey(c.code), codeKey(code)));
  if (found) {
    if (await lockedOut(req, key)) return '';
    await noteSignIn(req, found.name);
    return found.name;
  }
  await noteMiss(req, key);
  return '';
}
