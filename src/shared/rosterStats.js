// Past varsity stats for players on the current roster, keyed by their name in `roster`.
// Built from the program's tagged Hudl box scores (every varsity game, 2018-19 through 2025-26).
// Season row keys: gp games, gs starts, pts, reb, ast, stl, blk, fgm/fga, tpm/tpa (threes), ftm/fta.
// highs: best single game per stat { v, opp, date }. Players new to varsity have no entry.
export const rosterStatsThrough = "2025-26";
export const rosterStats = {
  "Kyle Parrish": {
    seasons: [
      { season: "2023-24", gp: 2, gs: 0, pts: 0, reb: 1, ast: 1, stl: 1, blk: 0, fgm: 0, fga: 1, tpm: 0, tpa: 1, ftm: 0, fta: 0 },
      { season: "2024-25", gp: 29, gs: 3, pts: 89, reb: 36, ast: 36, stl: 34, blk: 4, fgm: 35, fga: 85, tpm: 10, tpa: 39, ftm: 9, fta: 20 },
      { season: "2025-26", gp: 24, gs: 23, pts: 310, reb: 72, ast: 119, stl: 51, blk: 2, fgm: 115, fga: 267, tpm: 29, tpa: 100, ftm: 51, fta: 72 },
    ],
    highs: { ast: { v: 10, opp: "State College", date: "2025-12-30" }, pts: { v: 22, opp: "Marple Newtown", date: "2026-01-03" }, reb: { v: 7, opp: "State College", date: "2025-12-30" }, tpm: { v: 3, opp: "Pennsbury", date: "2026-02-13" } },
  },
  "Will Yard": {
    seasons: [
      { season: "2024-25", gp: 27, gs: 1, pts: 54, reb: 33, ast: 17, stl: 9, blk: 2, fgm: 16, fga: 42, tpm: 10, tpa: 30, ftm: 12, fta: 16 },
      { season: "2025-26", gp: 24, gs: 21, pts: 168, reb: 86, ast: 40, stl: 28, blk: 10, fgm: 62, fga: 118, tpm: 36, tpa: 76, ftm: 8, fta: 12 },
    ],
    highs: { ast: { v: 4, opp: "Liberty", date: "2026-01-24" }, pts: { v: 14, opp: "State College", date: "2025-12-30" }, reb: { v: 8, opp: "Upper Darby", date: "2026-02-03" }, tpm: { v: 4, opp: "State College", date: "2025-12-30" } },
  },
  "Nick Dragut": {
    seasons: [
      { season: "2024-25", gp: 14, gs: 0, pts: 22, reb: 20, ast: 4, stl: 0, blk: 1, fgm: 9, fga: 17, tpm: 1, tpa: 3, ftm: 3, fta: 5 },
      { season: "2025-26", gp: 16, gs: 10, pts: 72, reb: 46, ast: 18, stl: 4, blk: 7, fgm: 31, fga: 45, tpm: 2, tpa: 3, ftm: 8, fta: 12 },
    ],
    highs: { ast: { v: 3, opp: "Northampton", date: "2026-01-10" }, pts: { v: 19, opp: "Conestoga", date: "2026-01-29" }, reb: { v: 7, opp: "Conestoga", date: "2026-01-29" }, tpm: { v: 1, opp: "Conestoga", date: "2026-01-29" } },
  },
  "Nile Ingram": {
    seasons: [
      { season: "2025-26", gp: 24, gs: 24, pts: 286, reb: 83, ast: 33, stl: 33, blk: 7, fgm: 94, fga: 252, tpm: 54, tpa: 154, ftm: 44, fta: 73 },
    ],
    highs: { ast: { v: 5, opp: "Saint Joseph's Catholic Academy", date: "2025-12-29" }, pts: { v: 22, opp: "Coatesville", date: "2025-12-05" }, reb: { v: 8, opp: "Garnet Valley", date: "2026-01-23" }, tpm: { v: 5, opp: "State College", date: "2025-12-30" } },
  },
  "Colin Beck": {
    seasons: [
      { season: "2024-25", gp: 10, gs: 0, pts: 8, reb: 11, ast: 3, stl: 1, blk: 1, fgm: 2, fga: 7, tpm: 0, tpa: 4, ftm: 4, fta: 4 },
      { season: "2025-26", gp: 20, gs: 5, pts: 28, reb: 22, ast: 13, stl: 8, blk: 3, fgm: 10, fga: 21, tpm: 4, tpa: 9, ftm: 4, fta: 5 },
    ],
    highs: { ast: { v: 2, opp: "Springfield", date: "2026-01-21" }, pts: { v: 6, opp: "Northampton", date: "2026-01-10" }, reb: { v: 5, opp: "Ridley", date: "2025-01-30" }, tpm: { v: 2, opp: "Northampton", date: "2026-01-10" } },
  },
  "Charlie Kocudak": {
    seasons: [
      { season: "2025-26", gp: 5, gs: 4, pts: 14, reb: 9, ast: 7, stl: 0, blk: 1, fgm: 6, fga: 8, tpm: 0, tpa: 0, ftm: 2, fta: 4 },
    ],
    highs: { ast: { v: 4, opp: "Downingtown West", date: "2025-12-06" }, pts: { v: 4, opp: "Conestoga", date: "2025-12-11" }, reb: { v: 3, opp: "Downingtown West", date: "2025-12-06" } },
  },
  "Adam Abdulmalik": {
    seasons: [
      { season: "2025-26", gp: 11, gs: 0, pts: 7, reb: 6, ast: 0, stl: 1, blk: 1, fgm: 3, fga: 5, tpm: 0, tpa: 0, ftm: 1, fta: 2 },
    ],
    highs: { pts: { v: 3, opp: "Strath Haven", date: "2026-01-06" }, reb: { v: 2, opp: "Harriton", date: "2026-01-15" } },
  },
  "Chris Mamo": {
    seasons: [
      { season: "2025-26", gp: 8, gs: 0, pts: 4, reb: 2, ast: 0, stl: 2, blk: 3, fgm: 2, fga: 5, tpm: 0, tpa: 3, ftm: 0, fta: 0 },
    ],
    highs: { pts: { v: 2, opp: "Harriton", date: "2026-01-15" }, reb: { v: 2, opp: "Saint Joseph's Catholic Academy", date: "2025-12-29" } },
  },
};
