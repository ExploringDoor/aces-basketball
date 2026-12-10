// The Central League table worked out from Beyond the Arc's results feed (api/_btafeed.js).
// Adam, 12/9/26: "make it update automatically after each game".
//
// League record = Central League games (feed League "CAL" between two of the 12 teams), at most the
// 16 a team plays in the regular season, so a league playoff game labeled CAL never counts.
// Overall record = every final the team played this season (league, non-league, holiday
// tournaments, district and state playoffs). Streak = the run of wins or losses up to the last game.
// Scrimmages aren't in the feed.
import { isoOf } from './_btafeed.js';

// Same order as api/scores.js TEAMS (the stored table is encoded by index).
export const CL_TEAMS = ['Lower Merion', 'Conestoga', 'Garnet Valley', 'Harriton', 'Haverford', 'Marple Newtown', 'Penncrest', 'Radnor', 'Ridley', 'Springfield', 'Strath Haven', 'Upper Darby'];
export const LEAGUE_GAMES = 16;

// "2026-27" for any date from August 2026 through July 2027 (ISO date in, Eastern)
export function seasonOf(isoDate) {
  const y = Number(isoDate.slice(0, 4)), m = Number(isoDate.slice(5, 7));
  const start = m >= 8 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}
const inSeason = (date, season) => !!date && seasonOf(date) === season;
const score = (s) => (/^\d{1,3}$/.test(String(s == null ? '' : s).trim()) ? Number(s) : null);
const name = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();

// The season's finals involving a Central League team, oldest first, each game once.
export function seasonFinals(rows, season) {
  const seen = new Set(), out = [];
  (Array.isArray(rows) ? rows : []).forEach((r, i) => {
    if (!r || String(r.Status).trim().toUpperCase() !== 'FINAL') return;
    const date = isoOf(r.Date);
    if (!inSeason(date, season)) return;
    const away = name(r['Away Team']), home = name(r['Home Team']);
    const as = score(r['Away Score']), hs = score(r['Home Score']);
    if (!away || !home || away === home || as == null || hs == null || as === hs) return;
    if (!CL_TEAMS.includes(away) && !CL_TEAMS.includes(home)) return;
    const key = [date, ...[away, home].sort()].join('|');
    if (seen.has(key)) return;
    seen.add(key);
    const league = String(r.League || '').trim().toUpperCase() === 'CAL' && CL_TEAMS.includes(away) && CL_TEAMS.includes(home);
    out.push({ date, away, home, as, hs, league, i });
  });
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.i - b.i);
}

// { team: { confW, confL, w, l, streak } } for all 12 teams ("" streak before a team's first game)
export function standingsFromFeed(rows, season) {
  const t = Object.fromEntries(CL_TEAMS.map((n) => [n, { confW: 0, confL: 0, w: 0, l: 0, res: [] }]));
  for (const g of seasonFinals(rows, season)) {
    for (const [team, won] of [[g.away, g.as > g.hs], [g.home, g.hs > g.as]]) {
      const r = t[team];
      if (!r) continue;
      if (won) r.w++; else r.l++;
      r.res.push(won ? 'W' : 'L');
      if (g.league && r.confW + r.confL < LEAGUE_GAMES) { if (won) r.confW++; else r.confL++; }
    }
  }
  const out = {};
  for (const [team, r] of Object.entries(t)) {
    let n = 0;
    const last = r.res[r.res.length - 1];
    for (let i = r.res.length - 1; i >= 0 && r.res[i] === last; i--) n++;
    out[team] = { confW: r.confW, confL: r.confL, w: r.w, l: r.l, streak: last ? last + n : '' };
  }
  return out;
}
