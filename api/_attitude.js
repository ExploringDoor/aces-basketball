// The Attitude Board for a signed-in player (Adam, 11/28/26: "players can view it as long as they are
// signed in, I don't want any links to be sent out to public at all").
//
// The board (its own Firebase project, attitude-board) lets in whoever holds a PASS: a doc under
// teams/{team}/passes that only this server can write, good for hours. This server signs in to the
// board as its own Firebase Auth user (AB_SITE_EMAIL / AB_SITE_PASSWORD, never a person's login); the
// board's team doc names that user's uid as siteUid, which is what its rules check. Nobody gets a
// standing link: a player taps the Hustle board tab, the playbook asks for a pass, the frame opens
// /attitude/?pass=<team>.<pass>.
//
// Which team: the coach board's Attitude Board setting still holds the team's old share id (per player
// group), and the board's shareLinks/{id} says which team it is. The share link itself stays off.

import { randomBytes } from 'node:crypto';
import { fromFirestore } from './_firestore.js';

const AB_PROJECT = 'attitude-board';
// the board's public web key (it ships in every copy of the board's own page)
const AB_KEY = process.env.AB_API_KEY || 'AIzaSyByFoV5SJTRVeyk_3mvMGpJIY5uPqGhXvU';
const AB_DOCS = `https://firestore.googleapis.com/v1/projects/${AB_PROJECT}/databases/(default)/documents`;
const PASS_MS = 12 * 3600e3;          // a pass is good for 12 hours
const REUSE_MS = 3 * 3600e3;          // hand out the same pass while it has 3+ hours left

export const abConfigured = () => !!(process.env.AB_SITE_EMAIL && process.env.AB_SITE_PASSWORD);

let tok = null, tokExp = 0, signing = null, myUid = '';
async function abToken() {
  if (tok && Date.now() < tokExp) return tok;
  if (signing) return signing;
  signing = (async () => {
    const r = await globalThis.fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${AB_KEY}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: process.env.AB_SITE_EMAIL, password: process.env.AB_SITE_PASSWORD, returnSecureToken: true }),
    });
    if (!r.ok) throw new Error('ab_signin_' + r.status);
    const j = await r.json();
    tok = j.idToken; tokExp = Date.now() + (Number(j.expiresIn || 3600) - 120) * 1000; myUid = j.localId || '';
    return tok;
  })();
  try { return await signing; } finally { signing = null; }
}

const teamMemo = new Map();   // share id -> { team, at }
async function teamOf(shareId) {
  const hit = teamMemo.get(shareId);
  if (hit && Date.now() - hit.at < 3600e3) return hit.team;
  const r = await globalThis.fetch(`${AB_DOCS}/shareLinks/${encodeURIComponent(shareId)}`, { headers: { Authorization: 'Bearer ' + (await abToken()) } });
  if (!r.ok) return '';
  const j = await r.json();
  const team = (j.fields && j.fields.teamId && j.fields.teamId.stringValue) || '';
  if (/^[A-Za-z0-9_-]{1,64}$/.test(team)) { teamMemo.set(shareId, { team, at: Date.now() }); return team; }
  return '';
}

const passMemo = new Map();   // team -> { id, exp }
async function passFor(team) {
  const hit = passMemo.get(team);
  if (hit && hit.exp - Date.now() > REUSE_MS) return hit;
  const id = randomBytes(18).toString('hex').slice(0, 24);
  const now = Date.now(), exp = now + PASS_MS;
  const r = await globalThis.fetch(`${AB_DOCS}/teams/${encodeURIComponent(team)}/passes?documentId=${id}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (await abToken()) },
    body: JSON.stringify({ fields: { exp: { integerValue: String(exp) }, at: { integerValue: String(now) } } }),
  });
  if (!r.ok) throw new Error('ab_pass_' + r.status);
  const p = { id, exp };
  passMemo.set(team, p);
  return p;
}

// The frame address for one signed-in player, or '' when this group has no board.
export async function attitudeUrl(shareId) {
  if (!abConfigured() || !/^[a-z0-9]{12,32}$/.test(String(shareId || ''))) return '';
  const team = await teamOf(shareId);
  if (!team) return '';
  const p = await passFor(team);
  return `/attitude/?pass=${team}.${p.id}`;
}

// Final scores for the public site (Adam, 12/5/26: scores and the record should come "From the Attitude
// Board"). Real games only, not scrimmages or practices, keyed by game day: { "2026-12-04": { opp, us, them } }.
// The server reads them as a viewer with its own pass, the same way a signed-in player sees the board;
// the board never lists viewers. Final scores go to the public site; the full box score of a finalized
// game goes only to Adam by email (api/box-email.js, 12/11/26).
export const ACES_AB_TEAM = process.env.AB_TEAM_ID || 'Za34hXbZy822sz0zz6A5';
export const FINALS_SINCE = '2026-08-01';      // this season's games only
const FINALS_MS = 60e3;                        // read the board at most once a minute per server
let finMemo = null, viewerPass = '';
export async function attitudeFinals(team = ACES_AB_TEAM, since = FINALS_SINCE) {
  if (!abConfigured() || !/^[A-Za-z0-9_-]{1,64}$/.test(team)) return null;
  if (finMemo && finMemo.team === team && Date.now() - finMemo.at < FINALS_MS) return finMemo.finals;
  const auth = await viewerAuth(team);
  const mask = ['status', 'type', 'date', 'opponent', 'us', 'them'].map((f) => 'mask.fieldPaths=' + f).join('&');
  const finals = {};
  let pageToken = '';
  for (let page = 0; page < 5; page++) {
    const r = await globalThis.fetch(`${AB_DOCS}/teams/${encodeURIComponent(team)}/games?pageSize=300&${mask}` + (pageToken ? '&pageToken=' + encodeURIComponent(pageToken) : ''), { headers: auth });
    if (!r.ok) throw new Error('ab_games_' + r.status);
    const j = await r.json();
    for (const d of j.documents || []) {
      const f = d.fields || {};
      const str = (k) => (f[k] && typeof f[k].stringValue === 'string' ? f[k].stringValue : '');
      const num = (k) => { const v = f[k] && (f[k].integerValue ?? f[k].doubleValue); const n = Number(v); return Number.isInteger(n) && n >= 0 && n <= 250 ? n : null; };
      const date = str('date'), type = str('type') || 'game', us = num('us'), them = num('them');
      if (str('status') !== 'final' || type !== 'game' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date < since) continue;
      if (us === null || them === null || (us === 0 && them === 0)) continue;
      if (!finals[date]) finals[date] = { opp: str('opponent').slice(0, 60), us, them };
    }
    pageToken = j.nextPageToken || '';
    if (!pageToken) break;
  }
  finMemo = { team, at: Date.now(), finals };
  return finals;
}

// The server's own pass, registered as this team's viewer: what the board rules let it read
// (team doc, players when passOnly, games, their events and lineup). Returns the auth header.
async function viewerAuth(team, force = false) {
  const auth = { Authorization: 'Bearer ' + (await abToken()) };
  if (force) { viewerPass = ''; passMemo.delete(team); }
  const p = await passFor(team);
  if (viewerPass !== team + '.' + p.id) {
    const r = await globalThis.fetch(`${AB_DOCS}/teams/${encodeURIComponent(team)}/viewers/${encodeURIComponent(myUid)}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json', ...auth },
      body: JSON.stringify({ fields: { pass: { stringValue: p.id }, at: { integerValue: String(Date.now()) } } }),
    });
    if (!r.ok) throw new Error('ab_viewer_' + r.status);
    viewerPass = team + '.' + p.id;
  }
  return auth;
}
// One request as the team's viewer. A 403 usually means another server copy put its own pass on the
// shared viewer doc and that pass ran out: register again once and retry.
// Re-registering is limited to once every few minutes per server copy, so a 403 that isn't about the
// pass (the board's rules refusing something) can't mint a new pass on every request.
let lastForce = 0;
async function viewerFetch(team, url, opts = {}) {
  let r = await globalThis.fetch(url, { ...opts, headers: { ...(opts.headers || {}), ...(await viewerAuth(team)) } });
  if (r.status === 403 && Date.now() - lastForce > 5 * 60e3) {
    lastForce = Date.now();
    r = await globalThis.fetch(url, { ...opts, headers: { ...(opts.headers || {}), ...(await viewerAuth(team, true)) } });
  }
  return r;
}
const decode = (d) => ({ id: String(d.name || '').split('/').pop(), ...fromFirestore(d.fields || {}), _ut: Date.parse(d.updateTime || '') || 0 });
const safeTeam = (team) => /^[A-Za-z0-9_-]{1,64}$/.test(String(team || ''));
const safeId = (id) => /^[A-Za-z0-9_-]{1,64}$/.test(String(id || ''));

/** One doc under teams/{team} ('' = the team doc itself), decoded, or null when missing. */
export async function abDoc(team, path = '') {
  if (!abConfigured() || !safeTeam(team) || (path && !/^[A-Za-z0-9_/-]{1,200}$/.test(path))) return null;
  const r = await viewerFetch(team, `${AB_DOCS}/teams/${encodeURIComponent(team)}${path ? '/' + path : ''}`);
  if (r.status === 404) return null;
  if (!r.ok) throw new Error('ab_doc_' + r.status);
  return decode(await r.json());
}
/** Every doc of a collection under teams/{team}, decoded (paged, up to 3,000). */
export async function abAll(team, path) {
  if (!abConfigured() || !safeTeam(team) || !/^[A-Za-z0-9_/-]{1,200}$/.test(path)) return [];
  const out = [];
  let pageToken = '';
  for (let page = 0; page < 10; page++) {
    const r = await viewerFetch(team, `${AB_DOCS}/teams/${encodeURIComponent(team)}/${path}?pageSize=300` + (pageToken ? '&pageToken=' + encodeURIComponent(pageToken) : ''));
    if (!r.ok) throw new Error('ab_list_' + r.status);
    const j = await r.json();
    for (const d of j.documents || []) out.push(decode(d));
    pageToken = j.nextPageToken || '';
    if (!pageToken) break;
  }
  return out;
}
/** Games finalized at or after `sinceMs` (finalAt is the coach's phone clock at Finalize), newest first. */
export async function abFinalizedSince(team, sinceMs) {
  if (!abConfigured() || !safeTeam(team)) return [];
  const r = await viewerFetch(team, `${AB_DOCS}/teams/${encodeURIComponent(team)}:runQuery`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ structuredQuery: {
      from: [{ collectionId: 'games' }],
      where: { fieldFilter: { field: { fieldPath: 'finalAt' }, op: 'GREATER_THAN_OR_EQUAL', value: { integerValue: String(Math.floor(sinceMs)) } } },
      orderBy: [{ field: { fieldPath: 'finalAt' }, direction: 'DESCENDING' }],
      limit: 20,
    } }),
  });
  if (!r.ok) throw new Error('ab_query_' + r.status);
  const rows = await r.json();
  return (Array.isArray(rows) ? rows : []).filter((x) => x && x.document).map((x) => decode(x.document)).filter((g) => safeId(g.id));
}

/**
 * Docs of one collection under teams/{team}/{parent} whose number field is greater than `after`,
 * oldest first (up to 500). The game night page uses it to read only the plays that are new since
 * its last look: the board is on a free database plan with a daily read limit, so a page that
 * re-read every play on every refresh could use the limit up during a game.
 */
export async function abNewer(team, parent, coll, field, after) {
  if (!abConfigured() || !safeTeam(team) || !/^[A-Za-z0-9_/-]{1,200}$/.test(parent) || !/^[A-Za-z0-9_]{1,40}$/.test(coll) || !/^[A-Za-z0-9_]{1,40}$/.test(field)) return [];
  const r = await viewerFetch(team, `${AB_DOCS}/teams/${encodeURIComponent(team)}/${parent}:runQuery`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ structuredQuery: {
      from: [{ collectionId: coll }],
      where: { fieldFilter: { field: { fieldPath: field }, op: 'GREATER_THAN', value: { integerValue: String(Math.max(0, Math.floor(Number(after) || 0))) } } },
      orderBy: [{ field: { fieldPath: field }, direction: 'ASCENDING' }],
      limit: 500,
    } }),
  });
  if (!r.ok) throw new Error('ab_newer_' + r.status);
  const rows = await r.json();
  return (Array.isArray(rows) ? rows : []).filter((x) => x && x.document).map((x) => decode(x.document)).filter((g) => safeId(g.id));
}

export function _resetForTests() { lastForce = 0; tok = null; tokExp = 0; signing = null; myUid = ''; teamMemo.clear(); passMemo.clear(); finMemo = null; viewerPass = ''; }
