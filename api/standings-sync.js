// Vercel Serverless Function: /api/standings-sync   (cron every 15 minutes, see vercel.json)
// Keeps the Central League table on /standings up to date by itself. Adam, 12/9/26: "make it
// update automatically after each game".
//
// Each run reads Beyond the Arc's results feed (api/_btafeed.js), works out every team's league
// record, overall record and streak (api/_standings.js), and saves the table through the scores
// store (api/scores.js syncAutoStandings) only when a new final changed it.
// Runs November through March, every 15 minutes from 11 AM to about 2 AM Eastern (games tip from
// 9 AM holiday tournaments to 7:30 PM, and finals show up on the feed within about two hours).
//
// Auth: Vercel cron (Authorization: Bearer CRON_SECRET). An admin (x-admin-key) may GET ?preview=1
// to see the table the feed gives right now, without saving it.
import { keyGate } from './_staffauth.js';
import { easternParts } from './_college.js';
import { loadFeed as realLoadFeed } from './_btafeed.js';
import { standingsFromFeed, seasonOf } from './_standings.js';
import { syncAutoStandings } from './scores.js';

function ctEq(a, b) {
  a = String(a || ''); b = String(b || '');
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
const isCron = (req) => { const c = process.env.CRON_SECRET || ''; return !!c && ctEq(req.headers['authorization'] || '', `Bearer ${c}`); };
const isAdmin = (req) => keyGate(req, req.headers['x-admin-key'], [process.env.ADMIN_PASSWORD]);

export default function handler(req, res) { return run(req, res, new Date()); }

// `deps` lets the tests swap the feed and the store.
export async function run(req, res, at, deps = {}) {
  const loadFeed = deps.loadFeed || realLoadFeed;
  const save = deps.save || syncAutoStandings;
  res.setHeader('Cache-Control', 'no-store');
  const cron = isCron(req);
  const admin = !cron && await isAdmin(req);
  if (!cron && !admin) return res.status(401).json({ error: 'unauthorized' });
  const preview = admin && String((req.query || {}).preview || '') === '1';
  if (!cron && !preview) return res.status(400).json({ error: 'preview_only' });

  const season = process.env.STANDINGS_SEASON || seasonOf(easternParts(at).date);
  let rows;
  try { rows = await loadFeed(); } catch (e) { return res.status(200).json({ ok: false, error: 'feed', detail: String(e && e.message || e) }); }
  const table = standingsFromFeed(rows, season);
  const played = Object.values(table).reduce((n, r) => n + r.w + r.l, 0);
  if (preview) return res.status(200).json({ ok: true, season, played, standings: table });
  // an empty or broken feed must never wipe a table that has games in it
  if (!played) return res.status(200).json({ ok: true, season, skipped: 'no_games' });
  try {
    const r = await save(table);
    return res.status(200).json({ ok: true, season, played, changed: !!r.changed, ...(r.held ? { held: r.held } : {}) });
  } catch (e) {
    return res.status(200).json({ ok: false, error: 'save_failed' });
  }
}
