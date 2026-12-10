// Vercel Serverless Function: /api/scores
// Live game scores + Central League standings, posted by coaches from a phone
// (the hidden /scores page) instead of editing the site code.
//
// Storage: the "aces-scores" Vercel Blob store (BLOB_READ_WRITE_TOKEN is set
// by Vercel when the store is linked). Every save is its own NEW, never-changed
// file whose NAME carries the change, e.g.
//   scores/ev/1764892800000-ab12~set~2026-12-04T19.00.00-05.00~61~55
// Reading = list the files and apply them in time order. Nothing is ever
// overwritten, so two coaches saving at once can't lose each other's score.
// ⚠ Tested 11/4/26: overwriting one shared file is NOT safe on Blob (reads lag
// the write and ifMatch let concurrent saves through), so don't go back to that.
// Listing can lag a save by a few seconds; the saver's own response includes
// its change, and the public GET is cached ~10s anyway.
// GET  -> { games: { [iso]: { us, them, at } }, standings: { [team]: { confW, confL, w, l } }, updated,
//          finals: { [day]: { opp, us, them } } }   finals = games finished on the Attitude Board (_attitude.js)
// POST (header x-scores-key = SCORES_PASSCODE or ADMIN_PASSWORD)
//   { action: "check" }                        verify the passcode
//   { action: "set", iso, us, them }           save a final score
//   { action: "clear", iso }                   remove a score
//   { action: "standings", rows: { team: {...} } }   replace the league table
// The table also fills itself in: /api/standings-sync (cron) works it out from Beyond the Arc's
// results and saves it here as an "auto" standings change, only when a new final changes it.
// A table a coach saves by hand stays up until the next result changes the auto one.
import { put, list } from "@vercel/blob";
import { keyGate } from './_staffauth.js';
import { attitudeFinals } from './_attitude.js';
import { CL_TEAMS } from './_standings.js';

const PREFIX = process.env.SCORES_PREFIX || "scores/live-"; // tests use their own prefix
const TEAMS = CL_TEAMS;   // the stored table is encoded by index: never reorder
const STREAK = /^[WL]\d{1,2}$/;

function ctEq(a, b) {
  a = String(a || ""); b = String(b || "");
  if (!a || a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
const authed = (req) => keyGate(req, req.headers["x-scores-key"], [process.env.SCORES_PASSCODE, process.env.ADMIN_PASSWORD]);
const configured = () => !!process.env.BLOB_READ_WRITE_TOKEN;

const EV = () => `${PREFIX}ev/`;
const isoToName = (iso) => iso.replace(/:/g, ".");
const nameToIso = (n) => n.replace(/\./g, ":");
// "0.1.0.2.0.W2_1.0.1.1.1.L1": team index, league W, league L, W, L, then the streak when there is one
export const encStandings = (rows) => TEAMS.map((t, i) => {
  const r = rows[t];
  if (!r) return "";
  return `${i}.${r.confW}.${r.confL}.${r.w}.${r.l}` + (STREAK.test(String(r.streak || "")) ? `.${r.streak}` : "");
}).filter(Boolean).join("_") || "none";
export const decStandings = (s) => {
  const out = {};
  if (s === "none") return out;
  for (const part of s.split("_")) {
    const bits = part.split(".");
    const [i, a, b, c, d] = bits.slice(0, 5).map(Number);
    if (!TEAMS[i]) continue;
    out[TEAMS[i]] = { confW: a, confL: b, w: c, l: d };
    if (STREAK.test(bits[5] || "")) out[TEAMS[i]].streak = bits[5];
  }
  return out;
};

// One change -> one file name (and back).
const eventName = (ev) => {
  const stamp = `${ev.t}-${Math.random().toString(36).slice(2, 8)}`;
  if (ev.type === "set") return `${EV()}${stamp}~set~${isoToName(ev.iso)}~${ev.us}~${ev.them}`;
  if (ev.type === "clear") return `${EV()}${stamp}~clear~${isoToName(ev.iso)}`;
  return `${EV()}${stamp}~standings~${encStandings(ev.rows)}${ev.auto ? "~auto" : ""}`;
};
const parseEvent = (pathname) => {
  const name = pathname.slice(EV().length);
  const [stamp, type, ...rest] = name.split("~");
  const t = Number(stamp.split("-")[0]);
  if (!Number.isFinite(t)) return null;
  if (type === "set") return { t, stamp, type, iso: nameToIso(rest[0]), us: Number(rest[1]), them: Number(rest[2]) };
  if (type === "clear") return { t, stamp, type, iso: nameToIso(rest[0]) };
  if (type === "standings") return { t, stamp, type, rows: decStandings(rest[0] || "none"), auto: rest[1] === "auto" };
  return null;
};

async function events() {
  const out = [];
  let cursor;
  do {
    const r = await list({ prefix: EV(), cursor, limit: 1000 });
    for (const b of r.blobs) { const e = parseEvent(b.pathname); if (e) out.push(e); }
    cursor = r.hasMore ? r.cursor : undefined;
  } while (cursor);
  return out;
}

function reduce(evs) {
  const d = { games: {}, standings: {}, updated: null };
  evs.sort((a, b) => a.t - b.t || a.stamp.localeCompare(b.stamp));
  for (const e of evs) {
    if (e.type === "set") d.games[e.iso] = { us: e.us, them: e.them, at: new Date(e.t).toISOString() };
    else if (e.type === "clear") delete d.games[e.iso];
    else if (e.type === "standings") { d.standings = e.rows; if (e.auto) d.autoStandings = e.rows; }
    d.updated = new Date(e.t).toISOString();
  }
  return d;
}

const readCurrent = async () => ({ data: reduce(await events()) });

// The cron's table: saved only when it differs from the last one the cron saved (so a coach's
// hand edit isn't wiped every 15 minutes, only by the next real result).
// It never saves a table where a team has FEWER games than the last one (a feed that lost rows
// mustn't wipe records); a fixed score (W and L swapped) has the same count and goes through.
export function autoStandingsAction(last, rows) {
  if (last && encStandings(last) === encStandings(rows)) return "same";
  if (last && TEAMS.some((t) => last[t] && rows[t] && rows[t].w + rows[t].l < last[t].w + last[t].l)) return "fewer_games";
  return "save";
}
export async function syncAutoStandings(rows) {
  const d = reduce(await events());
  const act = autoStandingsAction(d.autoStandings, rows);
  if (act === "same") return { changed: false };
  if (act === "fewer_games") return { changed: false, held: act };
  const out = await save({ type: "standings", rows, auto: true });
  return { changed: true, standings: out.standings };
}

// Save one change. The reply includes it even if the listing hasn't caught up yet.
async function save(ev) {
  ev.t = Date.now();
  const pathname = eventName(ev);
  await put(pathname, JSON.stringify(ev), { access: "public", addRandomSuffix: false, contentType: "application/json" });
  const evs = await events();
  const mine = parseEvent(pathname);
  if (!evs.some((e) => e.stamp === mine.stamp)) evs.push(mine);
  return reduce(evs);
}

const int = (v) => { const n = Number(v); return Number.isInteger(n) && n >= 0 && n <= 250 ? n : null; };
const validIso = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(s) && s.length <= 40;

export default async function handler(req, res) {
  if (!configured()) return res.status(503).json({ error: "not_configured" });

  if (req.method === "GET") {
    try {
      const { data } = await readCurrent();
      // final scores straight from the Attitude Board (scrimmages left out); a score typed on the
      // phone page still wins. Never let the board slow the page down or break it.
      let finals = {};
      try {
        finals = (await Promise.race([attitudeFinals(), new Promise((r) => setTimeout(() => r(null), 4000))])) || {};
      } catch { finals = {}; }
      res.setHeader("Cache-Control", "public, s-maxage=10, stale-while-revalidate=30");
      const { autoStandings, ...pub } = data;
      return res.status(200).json({ ...pub, finals });
    } catch (e) {
      res.setHeader("Cache-Control", "no-store");
      return res.status(502).json({ error: "read_failed" });
    }
  }

  if (req.method !== "POST") return res.status(405).json({ error: "method_not_allowed" });
  res.setHeader("Cache-Control", "no-store");
  if (!(await authed(req))) { return res.status(401).json({ error: "wrong_passcode" }); }

  const b = (req.body && typeof req.body === "object") ? req.body : {};
  try {
    if (b.action === "check") return res.status(200).json({ ok: true });
    let out;
    if (b.action === "set") {
      const us = int(b.us), them = int(b.them);
      if (!validIso(b.iso) || us == null || them == null) return res.status(400).json({ error: "bad_score" });
      if (us === them) return res.status(400).json({ error: "tie_not_allowed" });
      out = await save({ type: "set", iso: b.iso, us, them });
    } else if (b.action === "clear") {
      if (!validIso(b.iso)) return res.status(400).json({ error: "bad_game" });
      out = await save({ type: "clear", iso: b.iso });
    } else if (b.action === "standings") {
      const rows = b.rows && typeof b.rows === "object" ? b.rows : {};
      const next = {};
      for (const t of TEAMS) {
        const r = rows[t]; if (!r) continue;
        const v = { confW: int(r.confW), confL: int(r.confL), w: int(r.w), l: int(r.l) };
        if (Object.values(v).some((x) => x == null)) return res.status(400).json({ error: "bad_standings", team: t });
        if (STREAK.test(String(r.streak || ""))) v.streak = r.streak;
        next[t] = v;
      }
      out = await save({ type: "standings", rows: next });
    }
    if (out) { const { autoStandings, ...pub } = out; return res.status(200).json(pub); }
    return res.status(400).json({ error: "unknown_action" });
  } catch (e) {
    if (process.env.SCORES_DEBUG) console.error("scores save failed:", e && e.name, e && e.message);
    return res.status(502).json({ error: "save_failed" });
  }
}
