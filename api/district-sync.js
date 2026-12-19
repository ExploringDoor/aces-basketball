// Vercel Serverless Function: /api/district-sync   (cron once a night, December to February)
// Reads PIAA District 1's own power ratings (their CSV export, one small file) and saves the
// Class 6A table for aceshoops.com/playoffs. Once a night is plenty: ratings only move when
// games are played (Adam, 12/18/26: "I dont want the website server to check every 20 minutes").
// 09:10 UTC = 4:10 AM Eastern.
//
// A table is saved only when it passes tableProblem() (right number of teams, Lower Merion in
// it, real numbers): a failed or half finished download keeps the last good table.
//
// Auth: Vercel cron only (Authorization: Bearer CRON_SECRET).
import { fbAdminConfigured, fsGetMeta, fsPatchVerified, fsCreate } from './_firestore.js';
import { SITE_TAG } from './_site.js';
import { easternParts } from './_college.js';
import { D1, DISTRICT_PATH, csvUrl, seasonYearOf, tableFromCsv, tableProblem, ourRow, withHistory } from './_district.js';

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
async function fetchCsv(url) {
  const r = await fetch(url, { headers: { 'user-agent': UA, accept: 'text/csv,*/*;q=0.8' }, redirect: 'follow', signal: AbortSignal.timeout(20000) });
  return { status: r.status, text: await r.text() };
}

function ctEq(a, b) {
  a = String(a || ''); b = String(b || '');
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
const isCron = (req) => { const c = process.env.CRON_SECRET || ''; return !!c && ctEq(req.headers['authorization'] || '', `Bearer ${c}`); };
const parse = (s, dflt) => { try { const v = JSON.parse(String(s || '')); return v == null ? dflt : v; } catch { return dflt; } };

export default function handler(req, res) { return run(req, res, new Date()); }

// `deps.fetchCsv` lets the tests hand in a file.
export async function run(req, res, at, deps = {}) {
  res.setHeader('Cache-Control', 'no-store');
  if (!isCron(req)) return res.status(401).json({ error: 'unauthorized' });
  if (!fbAdminConfigured()) return res.status(503).json({ error: 'not_configured' });
  const today = easternParts(at).date;
  // This season's rules only: next season's ratings must never show under this season's cut lines.
  if (seasonYearOf(today) !== D1.year) return res.status(200).json({ ok: true, skipped: 'season_rules_out_of_date' });

  let meta;
  try { meta = await fsGetMeta(DISTRICT_PATH); } catch (e) { return res.status(200).json({ ok: false, error: 'store_unreadable' }); }
  const old = meta ? meta.doc : null;
  const oldSnap = old ? parse(old.json, null) : null;
  const note = async (fields) => {
    if (meta) return fsPatchVerified(DISTRICT_PATH, fields, 3);
    return fsCreate('scouting_meta', { site: SITE_TAG, ...fields }, DISTRICT_PATH.split('/')[1]).then((r) => ({ ok: !!(r && !r.error) }));
  };
  const fail = async (error) => { await note({ checked_at: at.toISOString(), last_error: error }).catch(() => null); return res.status(200).json({ ok: false, error }); };

  let page;
  try { page = await (deps.fetchCsv || fetchCsv)(csvUrl()); } catch (e) { return fail('fetch_failed'); }
  if (!page || page.status !== 200) return fail('http_' + (page ? page.status : 0));
  const teams = tableFromCsv(page.text);
  const why = tableProblem(teams, oldSnap && oldSnap.year === D1.year ? oldSnap.teams : null);
  if (why) return fail(why);

  const snap = { year: D1.year, cls: D1.cls, asof: at.toISOString(), teams };
  const history = withHistory(parse(old && old.history_json, []), today, ourRow(teams));
  const fields = { json: JSON.stringify(snap), history_json: JSON.stringify(history), updated_at: at.toISOString(), checked_at: at.toISOString(), last_error: '' };
  const w = await note(fields);
  if (!w.ok) return res.status(200).json({ ok: false, error: 'save_failed' });
  const us = ourRow(teams);
  return res.status(200).json({ ok: true, teams: teams.length, seed: us.seed, rating: us.rating });
}
