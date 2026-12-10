// Vercel Serverless Function: /api/cl-games   (public GET)
// Every game this season for the 12 Central League teams, played and coming up, for the team
// pop-up on /standings (Adam, 12/9/26: "if you click on the team you can see their schedule /
// results as well"). Read from Beyond the Arc's feed (api/_btafeed.js), the same source the table
// (api/standings-sync.js) is worked out from, so a team's results always add up to its record.
//
// Cached at Vercel's edge for 5 minutes and served stale for up to a day while it refreshes, so the
// feed is asked at most a few times an hour and a slow or broken feed never slows the page.
// GET -> { season, games: [{ date "2026-12-08", time "7:00 PM", away, home, as, hs, final, league, loc }] }
import { loadFeed as realLoadFeed } from './_btafeed.js';
import { seasonGames, seasonOf } from './_standings.js';
import { easternParts } from './_college.js';

export default function handler(req, res) { return run(req, res, new Date()); }

export async function run(req, res, at, deps = {}) {
  const loadFeed = deps.loadFeed || realLoadFeed;
  if (req.method && req.method !== 'GET') { res.setHeader('Cache-Control', 'no-store'); return res.status(405).json({ error: 'method_not_allowed' }); }
  const season = process.env.STANDINGS_SEASON || seasonOf(easternParts(at).date);
  let rows;
  try { rows = await loadFeed(); } catch (e) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(502).json({ error: 'feed' });
  }
  const games = seasonGames(rows, season);
  if (!games.length) { res.setHeader('Cache-Control', 'no-store'); return res.status(502).json({ error: 'no_games' }); }
  res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=86400');
  return res.status(200).json({ season, games });
}
