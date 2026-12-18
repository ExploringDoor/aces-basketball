// Alumni Tracker logic shared by the tracker page, the home page strip and the Monday
// "Aces in College" email (api/_college.js imports this file too, so: plain JavaScript,
// no JSX, no browser-only APIs).
//
//  · findReunions(players): games where two of our tracked players' teams play EACH OTHER
//    (both schedules list the game on the same date, each against the other's college).
//  · gameBadges(player): highlight tags per game (Double-double, Season high, College debut, ...)
//  · honorsOf(player): official honors stored on the record (honors: [{date, text, url}])

// "York (PA)" / "York (Pa.)" / "York College of Pennsylvania" all become "york pa"; "Penn St." -> "penn state".
export function normTeam(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/\bpennsylvania\b/g, "pa")
    .replace(/[().,'’]/g, " ")
    .replace(/\bst\b/g, "state")
    .replace(/\b(university|college|of|the|at)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const gamesOf = (p) => (p && Array.isArray(p.games) ? p.games : []);

// One entry per game between two tracked teams, from the first team's point of view:
// { key, date, teamA, teamB, a: [{p, g}], b: [{p, g}] }. Teammates (Hicke and Mueller) share a side.
export function findReunions(players) {
  const list = (players || []).filter(Boolean);
  const byGame = new Map();
  for (const A of list) {
    for (const g of gamesOf(A)) {
      const opp = normTeam(g.opp);
      if (!opp) continue;
      for (const B of list) {
        if (B === A || normTeam(B.college) === normTeam(A.college) || normTeam(B.college) !== opp) continue;
        const h = gamesOf(B).find((x) => x.date === g.date && normTeam(x.opp) === normTeam(A.college));
        if (!h) continue;
        const teams = [A.college, B.college].sort((x, y) => normTeam(x).localeCompare(normTeam(y)));
        const key = `${g.date}|${normTeam(teams[0])}|${normTeam(teams[1])}`;
        if (!byGame.has(key)) byGame.set(key, { key, date: g.date, teamA: teams[0], teamB: teams[1], a: [], b: [] });
        const r = byGame.get(key);
        const side = normTeam(A.college) === normTeam(r.teamA) ? r.a : r.b;
        if (!side.some((x) => x.p === A)) side.push({ p: A, g });
      }
    }
  }
  return [...byGame.values()].sort((x, y) => x.date.localeCompare(y.date));
}

// For one player: the tracked players he faces in a given game ("date|opp" -> [players]).
export function reunionOpponents(player, reunions) {
  const out = new Map();
  for (const r of reunions || []) {
    const mine = r.a.find((x) => x.p === player) ? r.a : r.b.find((x) => x.p === player) ? r.b : null;
    if (!mine) continue;
    const theirs = mine === r.a ? r.b : r.a;
    const g = mine.find((x) => x.p === player).g;
    out.set(`${g.date}|${g.opp}`, theirs.map((x) => x.p));
  }
  return out;
}

const isFreshman = (p) => /^(fr|fy|1st|r-?fr)/i.test(String(p.cls || ""));

// "date|opp" -> ["Double-double", "Season high", ...] for games he played.
export function gameBadges(p) {
  const out = new Map();
  const played = gamesOf(p).filter((g) => g.box && !g.box.dnp && g.result);
  if (!played.length) return out;
  const n = (v) => Number(v) || 0;
  const maxPts = Math.max(...played.map((g) => n(g.box.pts)));
  const firstPlayed = played[0];
  const firstScored = played.find((g) => n(g.box.pts) > 0);
  for (const g of played) {
    const b = g.box;
    const tags = [];
    const tens = ["pts", "reb", "ast", "stl", "blk"].filter((k) => n(b[k]) >= 10).length;
    if (tens >= 3) tags.push("Triple-double");
    else if (tens === 2) tags.push("Double-double");
    if (played.length >= 3 && n(b.pts) >= 10 && n(b.pts) === maxPts) tags.push("Season high");
    if (isFreshman(p) && g === firstPlayed && n(b.min) > 0) tags.push("College debut");
    if (isFreshman(p) && g === firstScored) tags.push("First college points");
    if (tags.length) out.set(`${g.date}|${g.opp}`, tags);
  }
  return out;
}

export function honorsOf(p) {
  return (Array.isArray(p && p.honors) ? p.honors : [])
    .filter((h) => h && h.date && h.text)
    .sort((a, b) => b.date.localeCompare(a.date));
}

// The tracker data for the page and the home strip: the live copy the server keeps up to date
// (/api/tracker, see api/tracker-sync.js), or the copy that shipped with the site if the live one
// can't be reached.
export function fetchTracker() {
  const get = (u) => fetch(u, { cache: "no-cache" }).then((r) => (r.ok ? r.json() : Promise.reject(r.status)));
  return get("/api/tracker")
    .then((d) => (d && typeof d === "object" && !Array.isArray(d) && Object.keys(d).length ? d : Promise.reject("empty")))
    .catch(() => get("/data/cl-alumni.json"));
}
