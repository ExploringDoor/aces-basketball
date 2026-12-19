// Series history against one opponent: the all time record in the site's results, the current
// run, and the last meeting. Shown with the next game on the home page and the schedule (Adam,
// 12/18/26: pick "3", "Aces lead Garnet Valley 31-9, won the last 4").
// Plain JavaScript, no JSX: the tests import this file.

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// Old schedules spell schools several ways ("Radnor Senior HS", "Springfield (Delco)").
export const normTeam = (s) => String(s || "")
  .replace(/\s*\((delco)\)|\s+delco$/i, "")
  .replace(/\s+(senior\s+)?(hs|high( scho?o?l)?)$/i, "")
  .replace(/\s+area$/i, "")
  .trim();

const stamp = (g) => g.y * 10000 + g.m * 100 + g.d;

/**
 * games: [{ y, m, d, opp (normalized), lm, them, w, season }], any order.
 * Returns null when the two have never met in the results, else
 * { games, wins, losses, run: { won, n }, last, firstSeason }.
 */
export function seriesFrom(games, name) {
  const key = normTeam(name).toLowerCase();
  if (!key) return null;
  const seen = new Set();
  const mine = (Array.isArray(games) ? games : [])
    .filter((g) => g && String(g.opp || "").toLowerCase() === key && Number.isFinite(g.lm) && Number.isFinite(g.them) && g.lm !== g.them)
    .filter((g) => { const k = stamp(g); if (seen.has(k)) return false; seen.add(k); return true; })   // one game a day, whatever the source
    .sort((a, b) => stamp(b) - stamp(a));
  if (!mine.length) return null;
  const wins = mine.filter((g) => g.lm > g.them).length;
  const won = mine[0].lm > mine[0].them;
  let n = 0;
  for (const g of mine) { if ((g.lm > g.them) === won) n++; else break; }
  const seasons = mine.map((g) => g.season).filter(Boolean).sort();
  return { games: mine.length, wins, losses: mine.length - wins, run: { won, n }, last: mine[0], firstSeason: seasons[0] || "" };
}

/** The lines to show. `since` = the first year the site's results go back to (e.g. 1990). */
export function seriesLines(s, oppName, since) {
  if (!s) return null;
  const record = s.wins === s.losses ? `Series tied ${s.wins}-${s.losses}`
    : s.wins > s.losses ? `Aces lead ${s.wins}-${s.losses}` : `${oppName} leads ${s.losses}-${s.wins}`;
  const run = s.games < 2 ? "" : s.run.n === 1
    ? `${s.run.won ? "Won" : "Lost"} the last meeting`
    : s.run.n === s.games ? `${s.run.won ? "Won" : "Lost"} all ${s.games}` : `${s.run.won ? "Won" : "Lost"} the last ${s.run.n}`;
  const g = s.last;
  const last = `Last meeting: ${g.lm > g.them ? "W" : "L"} ${g.lm}-${g.them}, ${MON[g.m - 1]} ${g.d}, ${g.y}`;
  return { head: since ? `Series since ${since}` : "Series", record, run, last };
}
