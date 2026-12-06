// A game finished on the Attitude Board, matched to the site schedule by game day and opponent
// (Adam, 12/5/26: scores and the record come "From the Attitude Board"). /api/scores sends the
// board's finals as { "2026-12-04": { opp, us, them } }; applyLive in index.jsx uses this, and a
// score typed on the phone page (/scores) still wins over it. Tournaments (multi) never match.
const oppKey = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
export function boardResult(finals, g) {
  if (!finals || !g || g.multi || !g.iso) return null;
  const f = finals[String(g.iso).slice(0, 10)];
  if (!f || !Number.isFinite(f.us) || !Number.isFinite(f.them)) return null;
  const a = oppKey(f.opp), b = oppKey(g.opp);
  return a && b && (a === b || a.startsWith(b) || b.startsWith(a)) ? { us: f.us, them: f.them } : null;
}
