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
// the board never lists viewers, and only the final score of each game leaves it.
export const ACES_AB_TEAM = process.env.AB_TEAM_ID || 'Za34hXbZy822sz0zz6A5';
export const FINALS_SINCE = '2026-08-01';      // this season's games only
const FINALS_MS = 60e3;                        // read the board at most once a minute per server
let finMemo = null, viewerPass = '';
export async function attitudeFinals(team = ACES_AB_TEAM, since = FINALS_SINCE) {
  if (!abConfigured() || !/^[A-Za-z0-9_-]{1,64}$/.test(team)) return null;
  if (finMemo && finMemo.team === team && Date.now() - finMemo.at < FINALS_MS) return finMemo.finals;
  const auth = { Authorization: 'Bearer ' + (await abToken()) };
  const p = await passFor(team);
  if (viewerPass !== team + '.' + p.id) {
    const r = await globalThis.fetch(`${AB_DOCS}/teams/${encodeURIComponent(team)}/viewers/${encodeURIComponent(myUid)}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json', ...auth },
      body: JSON.stringify({ fields: { pass: { stringValue: p.id }, at: { integerValue: String(Date.now()) } } }),
    });
    if (!r.ok) throw new Error('ab_viewer_' + r.status);
    viewerPass = team + '.' + p.id;
  }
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

export function _resetForTests() { tok = null; tokExp = 0; signing = null; myUid = ''; teamMemo.clear(); passMemo.clear(); finMemo = null; viewerPass = ''; }
