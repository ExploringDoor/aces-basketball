// Career and all-time win totals that count THIS season's games as they are played, so the
// numbers on the home page and the history page go up by themselves after every win (Adam,
// 12/18/26: pick "9", the Downer win total was typed in by hand and stuck at last season's 734).
//
// The finished seasons come from the program's own record sheet (programHistory.js). The season
// being played is NOT on that sheet until it ends, so it is added from the site's live results
// (computeRecord() in shared/index.jsx). `skipSeason` is the season being played: if the sheet
// is regenerated with that season on it before the schedule rolls over, it is not counted twice.
// Plain JavaScript, no JSX: the tests import this file.
import { programSeasons } from "./programHistory.js";

const split = (rec) => { const m = /^(\d+)-(\d+)/.exec(String(rec || "")); return m ? [Number(m[1]), Number(m[2])] : [0, 0]; };

/** Wins and losses on the program sheet: every season, or one coach's, leaving out `skipSeason`. */
export function sheetRecord({ coach = "", skipSeason = "" } = {}, rows = programSeasons) {
  let w = 0, l = 0, seasons = 0;
  for (const r of rows) {
    if (!Array.isArray(r) || r[0] === skipSeason) continue;
    if (coach && r[9] !== coach) continue;
    const [a, b] = split(r[1]);
    w += a; l += b; seasons++;
  }
  return { w, l, seasons };
}

/** The sheet's total plus the season being played ({ w, l } from the site's own results). */
export function liveRecord(opts, season, rows = programSeasons) {
  const base = sheetRecord(opts, rows);
  const n = (v) => (Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
  return { w: base.w + n(season && season.w), l: base.l + n(season && season.l) };
}

/** The next round number to chase: 734 → 750, 750 → 800 (step 50). */
export const nextMilestone = (n, step = 50) => (Math.floor(n / step) + 1) * step;

/** ".722" from wins and losses. */
export const pctText = (w, l) => (w + l ? (w / (w + l)).toFixed(3).replace(/^0/, "") : ".000");
