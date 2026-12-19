// A game finished on the Attitude Board, matched to the site schedule by game day and opponent
// (Adam, 12/5/26: scores and the record come "From the Attitude Board"). /api/scores sends the
// board's finals as { "2026-12-04": { opp, us, them } }; applyLive in index.jsx uses this, and a
// score typed on the phone page (/scores) still wins over it. Tournaments (multi) never match.
const oppKey = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
const dayOf = (g) => String((g && g.iso) || "").slice(0, 10);
export function boardResult(finals, g) {
  if (!finals || !g || g.multi || !g.iso) return null;
  const f = finals[String(g.iso).slice(0, 10)];
  if (!f || !Number.isFinite(f.us) || !Number.isFinite(f.them)) return null;
  const a = oppKey(f.opp), b = oppKey(g.opp);
  return a && b && (a === b || a.startsWith(b) || b.startsWith(a)) ? { us: f.us, them: f.them } : null;
}

// Board finals that have no schedule row of their own but still count in the record: the days of
// a tournament whose opponents weren't known when the schedule was written (a `multi` row lists
// them in `days`), and the postseason (any game day after the last scheduled game). Everything
// else without a row is left out, so a game that moved to another day is never counted twice.
// Returns [{ date, opp, us, them }] oldest first.
export function extraFinals(finals, games) {
  const list = Array.isArray(games) ? games : [];
  const single = list.filter((g) => g && !g.multi && g.iso);
  const rowDays = new Set(single.map(dayOf));
  const tourneyDays = new Set(list.filter((g) => g && g.multi).flatMap((g) => (Array.isArray(g.days) ? g.days : [])));
  const lastDay = single.map(dayOf).sort().pop() || "";
  const out = [];
  for (const [date, f] of Object.entries(finals || {})) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || rowDays.has(date)) continue;
    if (!tourneyDays.has(date) && !(lastDay && date > lastDay)) continue;
    if (!f || !Number.isFinite(f.us) || !Number.isFinite(f.them) || f.us === f.them) continue;
    out.push({ date, opp: String(f.opp || ""), us: f.us, them: f.them });
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}
