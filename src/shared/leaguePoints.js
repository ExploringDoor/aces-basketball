// Points scored and points allowed a game for the 12 Central League teams: the Defense and Offense
// tabs on /standings (Adam, 12/15/26: "Track central league defense on aces site and offensive
// points"). Worked out from each team's finals, so it updates by itself after every game.
export const LEAGUE_GAMES = 16;   // the regular season; a league playoff game never counts as league (same as api/_standings.js)

// teams:   ["Lower Merion", ...]
// gamesOf: team -> its games oldest first, { final, us, them, league }
// view:    "defense" (fewest allowed first) | "offense" (most scored first)
// Returns [{ team, gp, pts, avg, rank }]. Teams even on average share a rank, Lower Merion listed
// first among them; a team with no games yet goes last with no rank.
export function pointsTable(teams, gamesOf, view, leagueOnly) {
  const defense = view === "defense";
  const rows = teams.map((team) => {
    let list = gamesOf(team).filter((g) => g.final && Number.isFinite(g.us) && Number.isFinite(g.them));
    if (leagueOnly) list = list.filter((g) => g.league).slice(0, LEAGUE_GAMES);
    const pts = list.reduce((n, g) => n + (defense ? g.them : g.us), 0);
    return { team, gp: list.length, pts, avg: list.length ? pts / list.length : null };
  });
  const lm = (r) => (r.team === "Lower Merion" ? 0 : 1);
  rows.sort((a, b) => {
    if (!a.gp || !b.gp) return (a.gp ? 0 : 1) - (b.gp ? 0 : 1) || a.team.localeCompare(b.team);
    return (defense ? a.avg - b.avg : b.avg - a.avg) || lm(a) - lm(b) || a.team.localeCompare(b.team);
  });
  rows.forEach((r, i) => { r.rank = !r.gp ? null : i && rows[i - 1].avg === r.avg ? rows[i - 1].rank : i + 1; });
  return rows;
}
