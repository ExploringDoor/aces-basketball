// Vercel Serverless Function: /api/scouting
// Opponent scouting for the coaching staff: who is scouting whom, and the
// report on each opponent, edited from the hidden /scouting page.
//
// Storage: Firestore, through the same server login as registrations
// (api/_firestore.js). Reports are not public: an opponent's tendencies in a
// public Blob would be readable by anyone with the link.
//   scouting_meta/aces_staff          { site, names: [...] }
//   scouting_meta/aces_assignments    { site, map: { [game]: { scout, helper, status } } }
//   scouting_reports/aces_<game>      { site, opp, <sections>, personnel, keys, matchups, links, updated_at, updated_by }
//   scouting_meta/aces_previews       { site, teams: { [team]: { opp, title, url, headline, text, players, vsUs, ... } } }
//                                     season previews (Adam, 12/7), written by us, read only here
// <game> is one game, "conestoga-20261208" (gameKey in _scouting.js). Adam, 11/14: two games
// against the same team can have different scouts, so everything is per game.
//
// Auth (api/_staffauth.js): header x-scouting-key = a coach's OWN code (from
// the staff list) or ADMIN_PASSWORD. Every save is stamped with the coach the code belongs to;
// the admin password is "Admin" and is the only one that manages the staff
// list and hands out codes. Adam, 11/6: "each coach to have their own
// password", replacing the shared scores passcode here.
//
// GET  ?opp=<game>  -> { report, preview }        one game's report, and that team's season preview
// GET  ?night=1[&game=<board game id>][&scope=half][&full=1]  -> game night (api/_nightload.js)
// GET               -> { me, staff, assignments, reports: { [slug]: { updated_at, updated_by, pct } }, previews, boxes }
//                      staff carries codes only for the admin; signins (coach sign in log) only for
//                      the admin password or Adam's own
// POST { action: "check" }                                 -> { ok, me }
//      { action: "staff_add", name } | { action: "staff_code", name } | { action: "staff_set", name, code }
//      | { action: "staff_remove", name }                                                       admin only
//      { action: "assign", slug: <game>, scout, helper, status }
//      { action: "save", slug: <game>, opp, expect, report }   expect = updated_at the editor loaded;
//                                                       a newer save answers 409 stale
import { fbAdminConfigured, fsGet, fsPatch, fsList } from './_firestore.js';
import { SITE_TAG } from './_site.js';
import { LIMITS, normCode, codeKey, validCode, cleanAssignment, cleanReport, completeness, clip, isGameKey, SECTIONS, cleanStaffList, cleanPreviews, teamOfGame } from './_scouting.js';
// The staff list and the per-coach sign-in live in _staffauth.js, shared with
// /api/practice so one password opens both coach tools.
import { resolveAuth, newCode, saveStaff, staffFor, seesSignIns, loadSignIns, isOwner, OWNER_CODE_MIN } from './_staffauth.js';
import { nightPayload } from './_nightload.js';
import { createHash } from 'node:crypto';

const ASSIGN = `scouting_meta/${SITE_TAG}_assignments`;
const reportPath = (slug) => `scouting_reports/${SITE_TAG}_${slug}`;
const PREVIEWS = `scouting_meta/${SITE_TAG}_previews`;
// a missing or unreadable previews doc never breaks the board
async function loadPreviews() {
  try { const d = await fsGet(PREVIEWS); return cleanPreviews(d && d.teams); } catch { return {}; }
}
// Opponent box scores from our Hudl films (Adam, 12/11): written by the Hudl pull, read only here.
const BOXES = `scouting_meta/${SITE_TAG}_boxscores`;
async function loadBoxes() {
  try {
    const d = await fsGet(BOXES);
    if (!d || typeof d.json !== 'string' || d.json.length > 950000) return null;
    const j = JSON.parse(d.json);
    return j && Array.isArray(j.teams) ? { pulled: String(j.pulled || ''), updated_at: String(d.updated_at || ''), teams: j.teams.slice(0, 40), us: j.us && typeof j.us === 'object' ? j.us : null, usTeam: j.usTeam && typeof j.usTeam === 'object' && Array.isArray(j.usTeam.players) ? j.usTeam : null } : null;
  } catch { return null; }
}
const SLUG_RE = /^[a-z0-9-]{1,80}$/; // a game id, "conestoga-20261208"

const json = (res, code, body) => { res.statusCode = code; res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store'); res.end(JSON.stringify(body)); };

async function loadAssignments() {
  const d = await fsGet(ASSIGN);
  const map = d && d.map && typeof d.map === 'object' ? d.map : {};
  const out = {};
  for (const [slug, a] of Object.entries(map)) if (SLUG_RE.test(slug)) out[slug] = cleanAssignment(a);
  return out;
}
const stripReport = (d) => {
  if (!d) return null;
  const r = cleanReport(d, d.opp);
  return { ...r, updated_at: d.updated_at || '', updated_by: d.updated_by || '' };
};

// Game night refreshes itself every 30 seconds during a game. Checking a coach's password costs
// several reads of this site's (free plan) database, so a password that just passed is remembered by
// this server copy for a minute, for the game night request only. A changed or removed password
// stops working there within that minute; everything else on this page checks every time.
const NIGHT_AUTH_MS = 60e3;
const nightOk = new Map();   // sha256(password) -> when it last passed
const keyHash = (k) => createHash('sha256').update('night|' + k).digest('hex');
export function _resetNightAuthForTests() { nightOk.clear(); }

export default async function handler(req, res) {
  if (!fbAdminConfigured()) return json(res, 503, { error: 'not_configured' });
  const rawKey = String((req.headers && req.headers['x-scouting-key']) || '');
  const isNight = req.method === 'GET' && new URL(req.url, 'http://x').searchParams.get('night') === '1';
  const remembered = isNight && rawKey && Date.now() - (nightOk.get(keyHash(rawKey)) || 0) < NIGHT_AUTH_MS;
  const auth = remembered ? { role: 'coach', name: '', staff: [] } : await resolveAuth(req);
  if (auth && auth.role === 'blocked') return json(res, 429, { error: 'too_many_tries' });
  if (!auth) return json(res, 401, { error: 'wrong_passcode' });
  if (isNight && rawKey && !remembered) { if (nightOk.size > 200) nightOk.clear(); nightOk.set(keyHash(rawKey), Date.now()); }

  if (req.method === 'GET') {
    const url = new URL(req.url, 'http://x');
    // Game night (12/23/26): tonight's game off the Attitude Board, the halftime report and who to foul
    if (isNight) {
      try {
        const out = await nightPayload({ wanted: url.searchParams.get('game') || '', scope: url.searchParams.get('scope') === 'half' ? 'half' : 'game', full: url.searchParams.get('full') === '1' });
        return json(res, out.code, out.body);
      } catch (e) {
        console.error('game night', String((e && e.message) || e).slice(0, 200));
        return json(res, 502, { error: 'board_unavailable' });
      }
    }
    const slug = url.searchParams.get('opp') || '';
    if (slug) {
      if (!SLUG_RE.test(slug)) return json(res, 400, { error: 'bad_opp' });
      const [d, previews, boxes] = await Promise.all([fsGet(reportPath(slug)), loadPreviews(), loadBoxes()]);
      const film = boxes ? (boxes.teams.find((t) => t && t.slug === teamOfGame(slug)) || null) : null;   // "Start from the film" in the editor
      return json(res, 200, { report: stripReport(d), preview: previews[teamOfGame(slug)] || null, film });
    }
    const [assignments, reports, previews, boxes] = await Promise.all([loadAssignments(), fsList('scouting_reports'), loadPreviews(), loadBoxes()]);
    const summary = {};
    for (const d of reports) {
      if (d.site !== SITE_TAG || typeof d.id !== 'string' || !d.id.startsWith(`${SITE_TAG}_`)) continue;
      summary[d.id.slice(SITE_TAG.length + 1)] = { updated_at: d.updated_at || '', updated_by: d.updated_by || '', pct: completeness(d) };
    }
    const out = { me: { name: auth.name, role: auth.role }, staff: staffFor(auth), assignments, reports: summary, previews, boxes };
    if (seesSignIns(auth.role, auth.name)) out.signins = await loadSignIns();   // Adam only
    return json(res, 200, out);
  }

  if (req.method !== 'POST') return json(res, 405, { error: 'method_not_allowed' });
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = null; } }
  if (!body || typeof body !== 'object') return json(res, 400, { error: 'bad_json' });
  const now = new Date().toISOString();
  const by = auth.name;

  if (body.action === 'check') return json(res, 200, { ok: true, me: { name: auth.name, role: auth.role } });

  if (['staff_add', 'staff_code', 'staff_set', 'staff_remove'].includes(body.action)) {
    if (auth.role !== 'admin') return json(res, 403, { error: 'admin_only' });
    const name = clip(body.name, LIMITS.name);
    if (!name) return json(res, 400, { error: 'no_name' });
    let list = auth.staff.slice();
    const i = list.findIndex((c) => c.name.toLowerCase() === name.toLowerCase());
    if (body.action === 'staff_add') {
      if (i >= 0) return json(res, 400, { error: 'already_there' });
      if (list.length >= LIMITS.staff) return json(res, 400, { error: 'staff_full' });
      list.push({ name, code: newCode(name) });
    } else if (i < 0) {
      return json(res, 404, { error: 'no_such_coach' });
    } else if (body.action === 'staff_code') {
      list[i] = { name: list[i].name, code: newCode(list[i].name) };
    } else if (body.action === 'staff_set') {
      const code = normCode(body.code);
      if (!validCode(code)) return json(res, 400, { error: 'bad_code' });
      if (isOwner(list[i].name) && code.length < OWNER_CODE_MIN) return json(res, 400, { error: 'owner_code_short' });
      if (list.some((c, j) => j !== i && codeKey(c.code) === codeKey(code))) return json(res, 400, { error: 'code_taken' });
      list[i] = { name: list[i].name, code };
    } else {
      list.splice(i, 1);
    }
    list = cleanStaffList(list);
    if (!(await saveStaff(list, by))) return json(res, 500, { error: 'save_failed' });
    return json(res, 200, { ok: true, staff: list });
  }

  if (body.action === 'assign') {
    const slug = String(body.slug || '');
    if (!SLUG_RE.test(slug)) return json(res, 400, { error: 'bad_opp' });
    const map = await loadAssignments();
    const next = cleanAssignment(body);
    if (next.scout || next.helper || next.status !== 'not_started') map[slug] = next; else delete map[slug];
    const r = await fsPatch(ASSIGN, { site: SITE_TAG, map, updated_at: now, updated_by: by });
    if (r && r.error) return json(res, 500, { error: 'save_failed' });
    return json(res, 200, { ok: true, assignments: map });
  }

  if (body.action === 'save') {
    const opp = clip(body.opp, LIMITS.opp);
    const slug = String(body.slug || '');
    if (!opp || !SLUG_RE.test(slug) || !isGameKey(slug, opp)) return json(res, 400, { error: 'bad_opp' });
    const current = await fsGet(reportPath(slug));
    const expect = typeof body.expect === 'string' ? body.expect : '';
    // Two coaches in one report: the second save would silently wipe the
    // first. Refuse it and hand back what is there now.
    if (current && (current.updated_at || '') !== expect) return json(res, 409, { error: 'stale', report: stripReport(current) });
    const report = cleanReport(body.report, opp);
    const fields = { site: SITE_TAG, ...report, updated_at: now, updated_by: by };
    const r = await fsPatch(reportPath(slug), fields);
    if (r && r.error) return json(res, 500, { error: 'save_failed' });
    return json(res, 200, { ok: true, report: { ...report, updated_at: now, updated_by: by } });
  }

  return json(res, 400, { error: 'unknown_action', sections: SECTIONS.map((s) => s.key) });
}
