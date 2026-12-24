/* Box score, play by play log, follow up prompts and opponent stats.
   Loads after app.js and shares its globals.

   Where things live (nothing new in Firestore rules):
   - our hustle plays (rebounds, steals, blocks...) stay in games/{g}/events,
     so the Attitude board is still the source of truth for them;
   - everything else goes in games/{g}/lineup as small docs:
       {kind:"stat", side, stat:"ast"|"to"|"reb"|"oreb"|"dreb"|"stl"|"blk", pid?|onum?}
       {kind:"foul", side, pid?|onum?}   {kind:"timeout", side, len}   {kind:"period", period}
     next to the shots and subs that were already there.
   Edits are delete + recreate with the same ts (the rules allow no updates). */

const BOX_LABELS = { ast: "Assist", to: "Turnover", reb: "Rebound", oreb: "Off. rebound", dreb: "Def. rebound", stl: "Steal", blk: "Block" };
// Adam, 12/7: "For box score, get rid of floor burns and attitude #. Replace FGs with 2 point shots ... and
// then keep 3 PT like we have now." 2PT = two point shots made-attempted (free throws are their own column).
const BOX_COLS = [["min", "MIN"], ["pts", "PTS"], ["fg2", "2PT"], ["fg3", "3PT"], ["ft", "FT"], ["oreb", "OR"], ["dreb", "DR"], ["reb", "REB"], ["ast", "AST"], ["stl", "STL"], ["blk", "BLK"], ["to", "TO"], ["pf", "PF"], ["pm", "+/−"]];
const twoMade = (t) => (t.fgm || 0) - (t.fg3m || 0), twoAtt = (t) => (t.fga || 0) - (t.fg3a || 0);
/* floor burns in the box score (Adam, 11/28: "put floor burns into box score as well"): ours only, for a
   team that tracks them; the other team's lines never have the column */
const boxFb = () => !!hustleDef("fb");
const fbOk = ([k]) => k !== "fb" || boxFb();
const flowOn = () => S.game && S.game.flow !== false;
const usShort = () => (S.team && S.team.name ? S.team.name : "Us").replace(/^.*\s(\S+)$/, "$1");
const lineupCol = () => db.collection("teams/" + S.teamId + "/games/" + S.gameId + "/lineup");
const hustleDef = (key) => statDefs().find((d) => d.key === key);
/* hustle plays with their own button on the scorer (Adam, 11/28: deflections, then "floor burn as an
   option", then "make sure backtaps an option for scorer sheet"): ours only, each one only for a team
   that tracks it. One play reads singular. */
const SC_HUSTLE = [["defl", "Deflection"], ["fb", "Floor burn"], ["bt", "Backtap"]];
const scLabel = (stat) => BOX_LABELS[stat] || (SC_HUSTLE.find(([k]) => k === stat) || [])[1] || (hustleDef(stat) ? hustleDef(stat).label : stat);

/* When someone else is on the Hustle job, our rebounds, steals and blocks are theirs: the scorer's
   buttons write the very same Effort numbers, so a second phone tapping them counts every one twice.
   Other phones stop asking for them after shots and turnovers, and a direct tap asks first. */
function hustleCrew() {
  if (!S.game || myJob() === "hustle") return [];
  const devs = (S.gpriv && S.gpriv.crew && S.gpriv.crew.devices) || {};
  // "now" is the last time this phone heard from the server: with no signal the rest of the crew
  // hasn't left, we just can't hear them, so they don't drop off three minutes into a dead spot
  const asOf = S.crewHeardAt || Date.now();
  return Object.entries(devs)
    // 20 minutes, not the crew line's 3: a Hustle phone in a dead spot is still tapping our rebounds,
    // and if the scorer started taking them too, every one would count twice when it reconnects
    // (a phone that said it left the game screen, or turned its screen off, is "away" and owns nothing)
    .filter(([key, d]) => d && !crewIsMe(key, d) && !d.away && d.job === "hustle" && typeof d.at === "number" && asOf - d.at < 20 * 60000)
    .map(([, d]) => strOf(d.name, 30) || "Hustle crew");
}
const crewOwns = (stat) => !!hustleDef(stat) && hustleCrew().length > 0;
/* minutes since the quietest Hustle phone checked in, when that is long enough to mention */
function crewQuiet() {
  const devs = (S.gpriv && S.gpriv.crew && S.gpriv.crew.devices) || {}, asOf = S.crewHeardAt || Date.now();
  const ages = Object.entries(devs).filter(([key, d]) => d && !crewIsMe(key, d) && !d.away && d.job === "hustle" && typeof d.at === "number" && asOf - d.at < 20 * 60000).map(([, d]) => asOf - d.at);
  const m = ages.length ? Math.round(Math.min(...ages) / 60000) : 0;
  return m >= 3 ? ` (that phone has been quiet ${m} min: if nobody is on Hustle any more, pick the player)` : "";
}
const crewNames = () => { const n = hustleCrew(); return n.length > 1 ? n.slice(0, -1).join(", ") + " and " + n[n.length - 1] : n[0] || "The Hustle crew"; };
/* buttons only, same look as the player picker: for prompts that no longer need our players */
function chooseButtons(title, note, opts, cb) {
  const host = $("chooser");
  host.innerHTML = `<div class="ch-top"><b>${esc(title)}</b><button class="pk-x" id="ch-x">&times;</button></div>` +
    (note ? `<p class="ch-note">${esc(note)}</p>` : "") +
    opts.map(([lb, v, o]) => o && o.big
      ? `<button class="btn img-share" data-v="${esc(v)}">${esc(lb)}${o.sub ? `<span>${esc(o.sub)}</span>` : ""}</button>`
      : `<button class="ch-team" data-v="${esc(v)}">${esc(lb)}</button>`).join("");
  host.hidden = false;
  const opened = Date.now();   // ignore the second half of a double tap
  host.querySelectorAll("[data-v]").forEach((x) => x.onclick = () => { if (Date.now() - opened < 250) return; host.hidden = true; cb(x.dataset.v); });
  $("ch-x").onclick = () => { host.hidden = true; };
}
/* a direct tap on one of the crew's stats: say who has it and let them log it anyway */
function crewCheck(stat, go) {
  const stats = [].concat(stat);
  if (!stats.some(crewOwns)) { go(); return; }
  const what = { dreb: "rebounds", oreb: "rebounds", reb: "rebounds", stl: "steals", blk: "blocks", defl: "deflections", fb: "floor burns", bt: "backtaps" }[stats[0]] || "that stat";
  modal("Hustle crew has this", `<p style="margin:0">${esc(crewNames())} ${hustleCrew().length > 1 ? "are" : "is"} on Hustle tonight and ${hustleCrew().length > 1 ? "log" : "logs"} our ${what}. Logging it here too counts it twice.</p>`,
    [{ label: "Log it anyway", cb: () => { setTimeout(go, 0); } }]);
}
const whoLabel = (side, pid, onum) => side === "us" ? (pid ? (playerNum(pid) != null ? "#" + playerNum(pid) + " " : "") + shortName(playerName(pid)) : usShort()) : (S.game.opponent + (onum ? " " + oppTag(onum) : ""));

/* What one log doc adds to the game doc's counters: the score, team fouls (in the bucket of the
   period it happened in), personal fouls, their fouls by number, timeouts used. Recording, fixing,
   removing and undoing all go through this, so the counters can't drift away from the log.
   Hustle events add nothing here; the board counts those straight from the events. */
function docEffect(doc, src) {
  const e = {};
  if (!doc || src === "event") return e;
  const side = doc.side === "them" ? "them" : "us";
  if (doc.kind === "shot" && doc.made && SHOT_PTS[doc.shot]) e[side] = SHOT_PTS[doc.shot];
  if (doc.kind === "foul") {
    e["tf." + side + "." + foulKeyFor(doc.period || 1)] = 1;
    if (side === "us" && doc.pid) e["pfouls." + doc.pid] = 1;
    if (side === "them") e["ofouls." + (doc.onum || "unk")] = 1;
  }
  if (doc.kind === "timeout") e["to." + side + "." + (doc.len === 30 ? "short" : "full")] = 1;
  return e;
}
const pathVal = (o, path) => Number(path.split(".").reduce((a, k) => (a == null ? undefined : a[k]), o)) || 0;
/* one counter update for going from one effect to another. A counter never goes below 0: games
   scored before this model can have log rows whose counts were never added. */
function effectDeltas(before, after) {
  const u = {};
  new Set([...Object.keys(before || {}), ...Object.keys(after || {})]).forEach((k) => {
    let n = ((after || {})[k] || 0) - ((before || {})[k] || 0);
    if (n < 0) n = Math.max(n, -pathVal(S.game, k));
    if (n) u[k] = n;
  });
  return u;
}
/* this phone's Undo list follows the log: a removed doc leaves it, a fixed doc is swapped for its new copy */
function dropUndo(id) {
  const n = S.undoStack.length;
  S.undoStack = S.undoStack.filter((x) => x.ref.id !== id);
  if (S.undoStack.length !== n && typeof refreshLastEvent === "function") refreshLastEvent();
}
function swapUndo(id, ref, src, pid, side) {
  S.undoStack.forEach((x) => { if (x.ref.id === id) { x.ref = ref; x.src = src; if (pid !== undefined) x.pid = pid; if (side) x.side = side; } });
}
/* the assist hanging on a make goes when the make goes (newId: it follows the make to its fixed copy).
   Returns the writes, so they travel in the same package as the make. */
function linkedWrites(oldId, newId) {
  const w = [];
  S.lineup.filter((l) => l.link === oldId).forEach((l) => {
    w.push({ op: "del", path: lineupCol().doc(l.id).path });
    if (newId) {
      // the new copy is written by this phone, so it carries this phone's id (the rules check it)
      const ref = lineupCol().doc(), doc = { ...l, link: newId, by: S.user.uid };
      delete doc.id;
      w.push({ op: "set", path: ref.path, data: doc });
      swapUndo(l.id, ref, "lineup");
    } else dropUndo(l.id);
  });
  return w;
}

/* fouls, timeouts and period changes: a log doc per tap, removed on undo or on the minus button.
   fallback: the count to take off when the minus button finds no log row (games from before the log). */
function logGameEvent(kind, data, d, fallback) {
  const g = S.game;
  if (!g || !S.user) return Promise.resolve();
  if (d > 0) {
    const ref = lineupCol().doc();
    const doc = { kind, ts: Date.now(), by: S.user.uid, period: g.period || 1, ...data };
    Object.keys(doc).forEach((k) => doc[k] == null && delete doc[k]);
    const sent = commitPlay({ sets: [[ref, doc]], deltas: effectDeltas(null, docEffect(doc, "lineup")) });   // the foul/timeout and its counts, one package
    const label = kind === "foul" ? "Foul" : kind === "timeout" ? "Timeout " + data.len : kind;
    S.undoStack.push({ ref, src: "lineup", pid: data.pid || null, stat: { abbr: label, label }, side: data.side });
    $("lastevent-txt").innerHTML = `<b>${esc(whoLabel(data.side, data.pid, data.onum))}</b> · ${esc(label)}`;
    $("lastevent").hidden = false;
    return sent;
  }
  // the minus button: drop the newest matching log row, and its count from the period it was in
  const match = S.lineup.filter((l) => l.kind === kind && l.side === data.side && (data.pid ? l.pid === data.pid : data.onum !== undefined ? (l.onum || null) === (data.onum || null) : true) && (data.len ? l.len === data.len : true))
    .sort((a, b) => b.ts - a.ts)[0];
  if (match && match.id) {
    dropUndo(match.id);
    return commitPlay({ dels: [lineupCol().doc(match.id)], deltas: effectDeltas(docEffect(match, "lineup"), null) });
  }
  return fallback ? commitPlay({ deltas: effectDeltas(fallback, null) }) : Promise.resolve();
}
function setPeriod(n) {
  const g = S.game;
  if (!g || (g.period || 1) === n) return;
  benchWrite({ period: n });
  commitPlay({ sets: [[lineupCol().doc(), { kind: "period", period: n, ts: Date.now(), by: S.user.uid }]] });
}

/* one box stat. Our rebounds, steals and blocks are hustle plays when the team charts them. */
function recordBoxStat(side, stat, pid, onum, opts) {
  const g = S.game;
  if (!g || g.status === "final") return;
  if (side === "us" && pid && hustleDef(stat)) { recordStat(pid, hustleDef(stat), null, opts && opts.period); toast(`${shortName(playerName(pid))}: ${hustleDef(stat).label.toLowerCase()}`); return; }
  const ref = lineupCol().doc();
  const doc = { kind: "stat", side, stat, ts: Date.now(), by: S.user.uid, period: (opts && opts.period) || g.period || 1 };
  if (pid) doc.pid = pid;
  if (onum) doc.onum = String(onum);
  if (opts && opts.link) doc.link = opts.link;
  if (opts && opts.check) doc.check = true;
  commitPlay({ sets: [[ref, doc]] });
  const label = scLabel(stat);
  S.undoStack.push({ ref, src: "lineup", pid: pid || null, stat: { abbr: label, label }, side });
  const who = whoLabel(side, pid, onum);
  $("lastevent-txt").innerHTML = `<b>${esc(who)}</b> · ${esc(label)}`;
  $("lastevent").hidden = false;
  try { if (navigator.vibrate) navigator.vibrate(12); } catch {}
  toast(`${who}: ${label.toLowerCase()}`);
}

/* follow up prompts after a field goal: assist on a make, rebound on a miss */
function afterShot(side, k, made, pid, onum, ref) {
  if (!flowOn() || k === "ft" || myJob() === "hustle") return;
  const g = S.game, opp = g.opponent;
  if (side === "us" && made) {
    choosePlayer("Assist by", (p) => { if (p && p !== "__skip") recordBoxStat("us", "ast", p, null, { link: ref.id }); },
      { extras: [["No assist", "__skip"]], exclude: pid });
  } else if (side === "us" && crewOwns("oreb")) {
    chooseButtons("Who got the rebound?", crewNames() + (hustleCrew().length > 1 ? " log" : " logs") + " our rebounds" + crewQuiet() + ".",
      [[opp + " rebound", "them"], ["Ours, Hustle crew has it", ""]].concat(crewQuiet() ? [["Ours, pick the player", "pick"]] : []).concat([["Out of bounds, no rebound", ""]]),
      (v) => {
        if (v === "them") recordBoxStat("them", "dreb", null, null);
        else if (v === "pick") choosePlayer("Who got the rebound?", (p) => { if (p && p !== "__skip") recordBoxStat("us", "oreb", p); }, { extras: [["Cancel", "__skip"]] });
      });
  } else if (side === "us") {
    choosePlayer("Who got the rebound?", (p) => { if (p === "__them") recordBoxStat("them", "dreb", null, null); else if (p && p !== "__skip") recordBoxStat("us", "oreb", p); },
      { extras: [[opp + " rebound", "__them"], ["Out of bounds, no rebound", "__skip"]] });
  } else if (!made && crewOwns("dreb")) {
    chooseButtons("Who got the rebound?", crewNames() + (hustleCrew().length > 1 ? " log" : " logs") + " our rebounds" + crewQuiet() + ".",
      [[opp + " rebound", "them"], ["Ours, Hustle crew has it", ""]].concat(crewQuiet() ? [["Ours, pick the player", "pick"]] : []).concat([["Out of bounds, no rebound", ""]]),
      (v) => {
        if (v === "them") recordBoxStat("them", "oreb", null, null);
        else if (v === "pick") choosePlayer("Who got the rebound?", (p) => { if (p && p !== "__skip") recordBoxStat("us", "dreb", p); }, { extras: [["Cancel", "__skip"]] });
      });
  } else if (!made) {
    choosePlayer("Who got the rebound?", (p) => { if (p === "__them") recordBoxStat("them", "oreb", null, null); else if (p && p !== "__skip") recordBoxStat("us", "dreb", p); },
      { extras: [[opp + " rebound", "__them"], ["Out of bounds, no rebound", "__skip"]] });
  }
}

/* turnover, then the steal on the other side */
function turnover(side) {
  const g = S.game;
  if (!g || g.status === "final") return;
  if (side === "us") {
    choosePlayer("Turnover by", (p) => {
      if (p === "__skip") return;
      recordBoxStat("us", "to", p || null);
      if (flowOn()) chooseOppNum("Stolen by", (n) => { if (n) recordBoxStat("them", "stl", null, n); });
    }, { extras: [["Team turnover", ""], ["Cancel", "__skip"]] });
  } else {
    chooseOppNum(g.opponent + " turnover", (n) => {
      const on = /^\d{1,2}$/.test(String(n == null ? "" : n)) ? String(n) : null, ct = S.chargeTO;
      if (ct && ct.onum === on && Date.now() - ct.at < 60000 && !turnover.past) {
        S.chargeTO = null;
        modal("Already counted", `<p style="margin:0">The charge${on ? " on #" + esc(on) : ""} already gave ${esc(g.opponent)} this turnover. Add another one anyway?</p>`,
          [{ label: "Add another", cb: () => { setTimeout(() => { turnover.past = true; try { recordBoxStat("them", "to", null, n); } finally { turnover.past = false; } }, 0); } }]);
        return;
      }
      recordBoxStat("them", "to", null, n);
      if (flowOn() && !crewOwns("stl")) choosePlayer("Steal by", (p) => { if (p && p !== "__skip") recordBoxStat("us", "stl", p); }, { extras: [["No steal, dead ball", "__skip"]] });
      // the Hustle phone has gone quiet: still ask, Hustle's answer first so a steal it already has isn't logged twice
      else if (flowOn() && crewQuiet()) chooseButtons("Steal by?", crewNames() + (hustleCrew().length > 1 ? " log" : " logs") + " our steals" + crewQuiet() + ".",
        [["Hustle crew has it", ""], ["Ours, pick the player", "pick"], ["No steal, dead ball", ""]],
        (v) => { if (v === "pick") choosePlayer("Steal by", (p) => { if (p && p !== "__skip") recordBoxStat("us", "stl", p); }, { extras: [["Cancel", "__skip"]] }); });
    });
  }
}
/* rebound or assist straight from the bench score card */
function boxStatFromBench(side, k) {
  const g = S.game;
  if (side === "us") {
    if (k === "reb") crewCheck(["dreb", "oreb"], () => choosePlayer("Rebound by", (p) => {
      if (!p || p === "__skip") return;
      modal("Which end?", `<div class="row" style="gap:8px"><button class="btn" id="rb-o">Offensive</button><button class="btn" id="rb-d">Defensive</button></div>`, []);
      document.getElementById("rb-o").onclick = () => { $("modalmask").hidden = true; recordBoxStat("us", "oreb", p); };
      document.getElementById("rb-d").onclick = () => { $("modalmask").hidden = true; recordBoxStat("us", "dreb", p); };
    }, { extras: [["Cancel", "__skip"]] }));
    else choosePlayer("Assist by", (p) => { if (p && p !== "__skip") recordBoxStat("us", "ast", p); }, { extras: [["Cancel", "__skip"]] });
  } else {
    chooseOppNum(g.opponent + " " + (k === "reb" ? "rebound" : "assist"), (n) => recordBoxStat("them", k === "reb" ? "reb" : "ast", null, n));
  }
}

/* the player stat sheet gets an Assist and a Turnover button under the shots */
function renderSheetBox(pid) {
  let row = $("sheet-box");
  if (!row) { row = document.createElement("div"); row.id = "sheet-box"; row.className = "pk-shots pk-box"; $("sheet-shots").after(row); }
  row.hidden = myJob() === "hustle" || !S.game || S.game.status === "final";
  if (row.hidden) return;
  const t = boxTotals("us")[pid] || {};
  row.innerHTML = `<button data-bx="ast">Assist<small>${t.ast || ""}</small></button><button class="miss" data-bx="to">Turnover<small>${t.to || ""}</small></button>`;
  row.querySelectorAll("[data-bx]").forEach((b) => b.onclick = () => {
    if (!sheetTap()) return;
    const p = sheetPid;
    b.classList.add("hit");
    setTimeout(() => {
      closeSheet();
      if (b.dataset.bx === "to") { recordBoxStat("us", "to", p); if (flowOn()) chooseOppNum("Stolen by", (n) => { if (n) recordBoxStat("them", "stl", null, n); }); }
      else recordBoxStat("us", "ast", p);
    }, 140);
  });
}

/* ---------------- totals ---------------- */
function emptyLine() { return { min: 0, pts: 0, fgm: 0, fga: 0, fg3m: 0, fg3a: 0, ftm: 0, fta: 0, oreb: 0, dreb: 0, reb: 0, ast: 0, stl: 0, blk: 0, fb: 0, to: 0, pf: 0 }; }
/* {key: line} where key = our player id, "team", or their jersey number */
function lineupBox(side, docs, out) {
  out = out || {};
  const get = (k) => (out[k] = out[k] || emptyLine());
  docs.forEach((l) => {
    if (l.side !== side) return;
    const key = side === "us" ? (l.pid || "team") : (l.onum || "team");
    if (l.kind === "shot") {
      const t = get(key);
      if (l.shot === "ft") { t.fta++; if (l.made) { t.ftm++; t.pts++; } }
      else { t.fga++; if (l.shot === "3") t.fg3a++; if (l.made) { t.fgm++; if (l.shot === "3") { t.fg3m++; t.pts += 3; } else t.pts += 2; } }
    } else if (l.kind === "stat" && BOX_LABELS[l.stat]) get(key)[l.stat]++;
  });
  return out;
}
/* periods (a list, or null for the game): one quarter or half of the box (11/29). The hustle tally and
   the fouls then come from the plays in it, not the game's running counts. */
function boxTotals(side, list, periods) {
  const inP = (l) => !periods || periods.includes(l.period || 1);
  const docs = (list || S.lineup).filter(inP);
  const out = lineupBox(side, docs);
  const get = (k) => (out[k] = out[k] || emptyLine());
  if (side === "us") {
    const hustle = periods ? eventTotals(periods) : mergedTotals(S.game);
    Object.entries(hustle).forEach(([pid, t]) => ["oreb", "dreb", "stl", "blk", "fb"].forEach((k) => { if (t[k]) get(pid)[k] += t[k]; }));
    if (periods) docs.forEach((l) => { if (l.kind === "foul" && l.side === "us") get(l.pid || "team").pf++; });
    else Object.entries(S.game.pfouls || {}).forEach(([pid, n]) => { if (n) get(pid).pf = n; });
  } else if (periods) {
    docs.forEach((l) => { if (l.kind === "foul" && l.side === "them") get(l.onum && l.onum !== "unk" ? l.onum : "team").pf++; });
  } else {
    Object.entries(S.game.ofouls || {}).forEach(([n, c]) => { if (c) get(n === "unk" ? "team" : n).pf = c; });
  }
  Object.values(out).forEach((t) => (t.reb = t.oreb + t.dreb + t.reb));
  return out;
}
function sumLines(lines) {
  const s = emptyLine();
  lines.forEach((t) => Object.keys(s).forEach((k) => (s[k] += t[k] || 0)));
  return s;
}
// whole minutes, but a player who got in for under half a minute shows his seconds, never a 0 (Adam 12/4:
// "Owen did get in but only for like 16 seconds")
const boxMin = (m) => (m == null ? "" : m > 0 && m < 0.5 ? "0:" + String(Math.round(m * 60)).padStart(2, "0") : Math.round(m));

/* ---------------- plays: which play a shot came out of ----------------
   Optional tag on a field goal doc (`play`, a string). The scorer arms a play before the
   shot; it applies to the next field goal we take and then clears. The list of plays lives
   on the team doc (`plays`, one name per entry, edited under Settings), plus anything typed
   in the picker, which is appended to that list. */
const RECENT_PLAYS_KEY = "ab_recent_plays";
function teamPlays() { return (Array.isArray(S.team && S.team.plays) ? S.team.plays : []).map((x) => String(x).trim()).filter(Boolean); }
function recentPlays() { try { return (JSON.parse(lsGet(RECENT_PLAYS_KEY) || "[]") || []).filter((x) => typeof x === "string"); } catch { return []; } }
function noteRecentPlay(name) { const r = [name].concat(recentPlays().filter((x) => x !== name)).slice(0, 8); lsSet(RECENT_PLAYS_KEY, JSON.stringify(r)); }
async function addTeamPlay(name) {
  name = String(name || "").trim().slice(0, 40);
  if (!name) return "";
  const have = teamPlays();
  if (!have.some((x) => x.toLowerCase() === name.toLowerCase())) {
    await db.doc("teams/" + S.teamId).update({ plays: have.concat([name]) }).catch(() => toast("Couldn't save the play name"));
    if (S.team) S.team.plays = have.concat([name]);
  }
  return have.find((x) => x.toLowerCase() === name.toLowerCase()) || name;
}
/* picker: recent first, then the team list, then a box to add one. cb(name) with "" for none. */
function pickPlay(cb, opts) {
  opts = opts || {};
  const recent = recentPlays(), all = teamPlays();
  const list = recent.filter((x) => all.includes(x)).concat(all.filter((x) => !recent.includes(x)));
  const chip = (n) => `<button class="pl-chip${opts.current === n ? " on" : ""}" data-play="${esc(n)}">${esc(n)}</button>`;
  const body =
    (list.length ? `<div class="pl-chips">${list.map(chip).join("")}</div>` : `<p class="muted" style="margin:0 0 8px">No plays listed yet. Type the first one below, or list them under Settings.</p>`) +
    `<div class="row" style="gap:6px;margin-top:10px"><input id="pl-new" placeholder="Add a play, e.g. Horns Flare" maxlength="40" style="flex:1"><button class="btn sm" id="pl-add">Add</button></div>` +
    (opts.allowNone ? `<button class="btn plain sm" id="pl-none" style="margin-top:10px">${esc(opts.noneLabel || "No play")}</button>` : "");
  modal(opts.title || "Which play?", body, []);
  const done = () => { $("modalmask").hidden = true; };
  const box = $("modalbody");
  box.querySelectorAll("[data-play]").forEach((b) => b.onclick = () => { done(); cb(b.dataset.play); });
  const add = async () => { const n = await addTeamPlay($("pl-new").value); if (!n) return; done(); cb(n); };
  $("pl-add").onclick = add;
  $("pl-new").onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); add(); } };
  if ($("pl-none")) $("pl-none").onclick = () => { done(); cb(""); };
}
function armPlay(name) { S.armedPlay = name || null; if (S.gtab === "scorer") renderScorer(); if (S.gtab === "bench" && $("btn-playtag")) $("btn-playtag").textContent = playTagLabel(); }
const playTagLabel = () => (S.armedPlay ? "Next shot: " + S.armedPlay : "Tag the play");
function playTagButton() { pickPlay((n) => armPlay(n), { title: "Play on this possession", allowNone: true, noneLabel: "Clear, no play", current: S.armedPlay || "" }); }
/* per play: field goals only, our side. Untagged shots make the last row. */
function playSummary(docs) {
  const by = {};
  docs.forEach((l) => {
    if (l.kind !== "shot" || l.side !== "us" || l.shot === "ft") return;
    const k = l.play || "";
    const r = (by[k] = by[k] || { play: k, att: 0, made: 0, pts: 0, a3: 0, m3: 0 });
    r.att++;
    if (l.shot === "3") r.a3++;
    if (l.made) { r.made++; r.pts += SHOT_PTS[l.shot] || 0; if (l.shot === "3") r.m3++; }
  });
  const rows = Object.values(by).filter((r) => r.play).sort((a, b) => b.pts - a.pts || b.att - a.att || a.play.localeCompare(b.play));
  if (by[""]) rows.push({ ...by[""], play: "Untagged" });
  return rows;
}
function playsTableHtml(docs, opts) {
  opts = opts || {};
  const rows = playSummary(docs);
  if (!rows.some((r) => r.play !== "Untagged")) return "";
  const ppa = (r) => (r.att ? (r.pts / r.att).toFixed(2) : "");
  const cls = opts.print ? "rp-table" : "board boxtable";
  const head = `<thead><tr><th class="l">Play</th><th>FG</th><th>FG%</th><th>3PT</th><th>PTS</th><th>Per shot</th></tr></thead>`;
  const body = rows.map((r) => `<tr${r.play === "Untagged" ? ' class="untag"' : ""}><td class="${opts.print ? "l" : "nm"}">${esc(r.play)}</td><td>${r.made}-${r.att}</td><td>${pct(r.made, r.att)}</td><td>${r.m3}-${r.a3}</td><td class="${opts.print ? "b" : "tot"}">${r.pts}</td><td>${ppa(r)}</td></tr>`).join("");
  const table = `<table class="${cls}">${head}<tbody>${body}</tbody></table>`;
  if (opts.print) return `<h2 class="rp-h2">Plays</h2>${table}`;
  return `<div class="cs-lab" style="color:var(--ink-3);margin:14px 0 6px">${esc(opts.title || "Plays")}</div><div class="tablewrap boxwrap">${table}</div>` +
    `<p class="muted" style="margin:6px 0 0">Field goals tagged with the play they came out of. Per shot is points divided by attempts. ${opts.season ? "Every game this season." : "Tag the play on the Scorer tab before the shot, or on the Log tab after."}</p>`;
}

/* ---------------- box score card (Board tab, and the family share view) ---------------- */
/* the box score's numbers, for the card, the picture and the PDF */
function boxParts(f) {
  const g = S.game, ps = filterPeriods(f || 0);
  const ours = boxTotals("us", null, ps), theirs = boxTotals("them", null, ps);
  const pmp = plusMinus(S.lineup, ps).players;
  // everyone with a number in this game gets a row, a player made inactive since included,
  // so the rows always add up to TOTAL
  const anyStat = (t) => !!t && Object.values(t).some((v) => v);
  const seen = new Set(activePlayers().map((p) => p.id));
  const players = activePlayers().concat(Object.keys(ours).filter((k) => k !== "team" && !seen.has(k))
    .map((k) => S.players.find((p) => p.id === k) || { id: k, name: "Removed player", num: "" })).sort(byNumber);
  const espn = (nm) => { const w = String(nm || "").trim().split(/\s+/); return w.length > 1 ? w[0][0] + ". " + w.slice(1).join(" ") : w[0] || ""; };
  const rows = players.map((p) => ({ key: p.id, disp: esc(espn(p.name)) + (p.num !== "" && p.num != null ? ` <span class="jno">#${esc(p.num)}</span>` : ""), plain: (p.num !== "" && p.num != null ? "#" + p.num + " " : "") + shortName(p.name), name: (p.num !== "" && p.num != null ? `<span class="jno">#${esc(p.num)}</span> ` : "") + esc(shortName(p.name)), t: ours[p.id] || emptyLine(), min: ps ? null : displayMinutes(g, p.id), pm: pmp[p.id] }))
    // on the floor with no points scored either way is +/- 0, not blank
    .map((r) => (r.pm == null && r.min > 0 ? Object.assign(r, { pm: 0 }) : r))
    .filter((r) => anyStat(r.t) || r.min || (!ps && g.oncourt && g.oncourt[r.key]) || (ps && r.pm != null))
    .sort((a, b) => b.t.pts - a.t.pts || b.t.reb - a.t.reb || 0);
  if (anyStat(ours.team)) rows.push({ key: "team", plain: "Team", name: "Team", t: ours.team, min: null, pm: null });
  const usTot = sumLines(Object.values(ours)), themTot = sumLines(Object.values(theirs));
  const oppRows = Object.entries(theirs).filter(([k]) => k !== "team").map(([n, t]) => ({ onum: n, disp: (oppLast(n) ? esc(oppLast(n)) + " " : "") + `<span class="jno">#${esc(n)}</span>`, plain: oppTag(n), name: `<span class="jno">#${esc(n)}</span>` + (oppLast(n) ? " " + esc(oppLast(n)) : ""), t })).sort((a, b) => b.t.pts - a.t.pts);
  if (anyStat(theirs.team)) oppRows.push({ plain: "No number", name: "No number", t: theirs.team });
  return { ours, theirs, rows, usTot, themTot, oppRows };
}
function renderBox() {
  const host = $("boxcard");
  const g = S.game;
  const f = S.boardPeriod || 0, ps = filterPeriods(f);
  const { ours, theirs, rows, usTot, themTot, oppRows } = boxParts(f);
  const any = Object.keys(ours).length || Object.keys(theirs).length || g.us || g.them || ps;
  host.hidden = !any;
  if (!any) return;
  const cell = (t, k) => k === "fg2" ? `${twoMade(t)}-${twoAtt(t)}` : k === "fg" ? `${t.fgm}-${t.fga}` : k === "fg3" ? `${t.fg3m}-${t.fg3a}` : k === "ft" ? `${t.ftm}-${t.fta}` : (t[k] || (k === "pts" ? 0 : ""));
  const head = (cols) => `<thead><tr><th class="l">Player</th>${cols.map(([k, lb]) => `<th>${lb}</th>`).join("")}</tr></thead>`;
  // MIN typed by hand right here too (the Board tab opens on the box score now)
  const minTd = (r) => r.key && r.key !== "team" && !S.share ? `<td class="min-edit" data-minpid="${esc(r.key)}">${boxMin(r.min) || "–"}</td>` : `<td>${boxMin(r.min)}</td>`;
  // tap a name: that player's game in a pop-up (Adam, 11/28)
  const nmTd = (r) => r.key && r.key !== "team" ? `<td class="nm bx-tap" data-boxp="${esc(r.key)}">${r.disp || r.name}</td>` : r.onum ? `<td class="nm bx-tap" data-boxo="${esc(r.onum)}">${r.disp || r.name}</td>` : `<td class="nm">${r.disp || r.name}</td>`;
  const line = (r, cols) => `<tr>${nmTd(r)}` + cols.map(([k]) => k === "min" ? minTd(r) : k === "pm" ? `<td class="${pmCls(r.pm || 0)}">${r.pm == null ? "" : fmtPM(r.pm)}</td>` : `<td class="${k === "pts" ? "tot" : ""}">${cell(r.t, k)}</td>`).join("") + `</tr>`;
  const foot = (name, t, cols) => `<tr><td class="nm">${esc(name.toUpperCase())}</td>` + cols.map(([k]) => (k === "min" || k === "pm") ? "<td></td>" : `<td>${cell(t, k)}</td>`).join("") + `</tr>`;
  const oppCols = BOX_COLS.filter(([k]) => k !== "min" && k !== "pm" && k !== "fb");
  const shotPct = (t) => `2PT ${pct(twoMade(t), twoAtt(t)) || "–"} · 3PT ${pct(t.fg3m, t.fg3a) || "–"} · FT ${pct(t.ftm, t.fta) || "–"}`;
  // Like an NBA box on a phone (Adam, 11/28, an ESPN screenshot: "this is how ours should be"): the main
  // stats fit the screen, All Stats adds the rest, starters then bench, names stay put when it scrolls
  const MAIN = [["min", "MIN"], ["pts", "PTS"], ["fg2", "2PT"], ["fg3", "3PT"], ["reb", "REB"], ["ast", "AST"], ["to", "TO"], ["pf", "PF"]];
  // a game with minutes switched off (nobody kept them) has no MIN column anywhere: screen, PDF, CSV
  const noMin = minsOff(g) || !!ps, boxCols = BOX_COLS.filter(([k]) => !(noMin && k === "min")).filter(fbOk);
  const ucols = (S.boxAll !== false ? BOX_COLS : MAIN).filter(([k]) => !(noMin && k === "min")).filter(fbOk), ocols = ucols.filter(([k]) => k !== "min" && k !== "pm" && k !== "fb");
  const ghead = (label, cols) => `<tr class="bx-gh"><th class="l">${esc(label)}</th>${cols.map(([, lb]) => `<th>${lb}</th>`).join("")}</tr>`;
  const starters = startersOf(S.lineup);
  const st = starters.size === 5 ? rows.filter((r) => starters.has(r.key)) : [];
  const bn = starters.size === 5 ? rows.filter((r) => !starters.has(r.key)) : rows;
  const usTable = `<div class="tablewrap boxwrap"><table class="board boxtable espn"><tbody>` +
    (st.length ? ghead("Starters", ucols) + st.map((r) => line(r, ucols)).join("") + (bn.length ? ghead("Bench", ucols) : "") : ghead("Players", ucols)) +
    bn.map((r) => line(r, ucols)).join("") + `</tbody><tfoot>${foot("Team", usTot, ucols)}</tfoot></table></div>`;
  const themTable = oppRows.length ? `<div class="tablewrap boxwrap"><table class="board boxtable espn"><tbody>${ghead("Players", ocols)}${oppRows.map((r) => line(r, ocols)).join("")}</tbody><tfoot>${foot("Team", themTot, ocols)}</tfoot></table></div>` : "";
  const teamHead = (name, sw) => `<div class="bx-team"><b>${esc(name)}</b>${sw ? `<label class="bx-all">All Stats<input type="checkbox" id="bx-all"${S.boxAll !== false ? " checked" : ""}><i></i></label>` : ""}</div>`;
  host.innerHTML =
    `<div class="row" style="align-items:flex-start;flex-wrap:wrap;gap:6px"><h2 style="flex:1">Box score</h2><button class="btn sm" id="btn-boxpic">Save picture</button><button class="btn sm" id="btn-boxexport">Save as PDF</button><button class="btn plain sm" id="btn-boxpdf">Print / PDF</button><button class="btn plain sm" id="btn-boxcsv">Export CSV</button>` +
    (S.share ? "" : `<button class="btn plain sm" id="btn-boxpb" title="A CSV the team playbook's stats import reads without any column matching">For the playbook</button>`) + `</div>` +
    `<div class="boxsum"><div><b>${esc(usShort())}</b> ${ps ? usTot.pts : g.us || 0}<span>${shotPct(usTot)}</span></div><div><b>${esc(g.opponent)}</b> ${ps ? themTot.pts : g.them || 0}<span>${shotPct(themTot)}</span></div></div>` +
    (ps ? `<p class="muted bx-pernote"><span class="bx-per">${esc(periodLabel(f))}</span> Only the points, shots and plays in it. Plus/minus counts its points while each player was on the floor.</p>` : "") +
    quarterTableHtml(S.lineup, usShort(), g.opponent) +
    teamHead(S.team.name, true) + usTable +
    (themTable ? teamHead(g.opponent, false) + themTable : "") +
    playsTableHtml(ps ? S.lineup.filter((l) => ps.includes(l.period || 1)) : S.lineup) +
    `<p class="muted" style="margin:8px 0 0">Rebounds, steals and blocks come from the hustle tally. Assists and turnovers from the Bench tab or a player's sheet. Fix anything on the Log tab.</p>`;
  host.querySelectorAll("[data-minpid]").forEach((td) => td.addEventListener("click", () => editMinutes(td.dataset.minpid)));
  if ($("bx-all")) $("bx-all").onchange = (e) => { S.boxAll = !!e.target.checked; renderBox(); };
  host.querySelectorAll("[data-boxp]").forEach((td) => td.addEventListener("click", () => openBoxPlayer("us", td.dataset.boxp, ours[td.dataset.boxp])));
  host.querySelectorAll("[data-boxo]").forEach((td) => td.addEventListener("click", () => openBoxPlayer("them", td.dataset.boxo, theirs[td.dataset.boxo])));
  $("btn-boxpdf").onclick = () => printBoxScore({ rows, oppRows, usTot, themTot, cols: boxCols, oppCols, cell });
  // Save picture: the same four looks as Save as PDF (Adam, 11/28), as pictures
  $("btn-boxpic").onclick = () => pdfMenu("game", "png");
  $("btn-boxexport").onclick = () => pdfMenu("game");
  if ($("btn-boxpb")) $("btn-boxpb").onclick = () => {
    // exactly the headers the playbook's Hudl import auto-maps; our players only, full names, jersey numbers
    const out = [["PLAYER", "#", "MIN", "PTS", "FGM", "FGA", "3PM", "3PA", "FTM", "FTA", "OREB", "DREB", "REB", "AST", "STL", "BLK", "TO", "PF"]];
    rows.filter((r) => r.key !== "team").forEach((r) => { const t = r.t; out.push([playerName(r.key), playerNum(r.key) ?? "", boxMin(r.min), t.pts, t.fgm, t.fga, t.fg3m, t.fg3a, t.ftm, t.fta, t.oreb, t.dreb, t.reb, t.ast, t.stl, t.blk, t.to, t.pf]); });
    downloadCsv(`${S.team.name} vs ${g.opponent} ${g.date || ""} playbook`, out);
    toast("In the playbook: Stats, Import from Hudl, drop this file");
  };
  $("btn-boxcsv").onclick = () => {
    const cols = boxCols.map(([, lb]) => lb);
    const out = [["Team", "Player", ...cols]];
    rows.forEach((r) => out.push([S.team.name, r.plain, ...boxCols.map(([k]) => k === "min" ? boxMin(r.min) : k === "pm" ? (r.pm == null ? "" : r.pm) : cell(r.t, k))]));
    out.push([S.team.name, "TOTAL", ...boxCols.map(([k]) => (k === "min" || k === "pm") ? "" : cell(usTot, k))]);
    oppRows.forEach((r) => out.push([g.opponent, r.plain, ...boxCols.map(([k]) => (k === "min" || k === "pm" || k === "fb") ? "" : cell(r.t, k))]));
    out.push([g.opponent, "TOTAL", ...boxCols.map(([k]) => (k === "min" || k === "pm" || k === "fb") ? "" : cell(themTot, k))]);
    downloadCsv(`${S.team.name} vs ${g.opponent} ${g.date || ""} box score`, out);
  };
}

/* ---------------- 10 Pack (Adam, 11/30, a photo of the staff's whiteboard after Reading: "make me 10 pack
   after every game ... clean it up", and no Energy, since the board can't rate theirs). The staff's list of
   wars, each one a win or a loss, and how many we won. The whole game, from the same totals as the box
   score. Charges and Double Figures are ours only, so each has a goal instead of their number. Daily
   Double: "2 players who we say is their best players and they must be below a certain #", picked per game
   (game.dd = { nums, max }), their points from their baskets with those numbers. It opens full screen right
   after Finalize, and from the scorer's menu at any time ("this should be available immediately after the
   game"). ---------------- */
const TEN_PACK = [
  { k: "ast", label: "Assist War", v: (t) => t.ast },
  { k: "reb", label: "Board War", v: (t) => t.reb },
  { k: "to", label: "Turnover War", v: (t) => t.to, fewer: true },
  { k: "fg3m", label: "3 Balls", v: (t) => t.fg3m },
  { k: "ftm", label: "FT War", v: (t) => t.ftm },
  { k: "fg", label: "FG%", v: (t) => (t.fga ? Math.round((100 * t.fgm) / t.fga) : 0), pct: true },
  { k: "dd", label: "Daily Double" },
  // Energy (Adam, 11/30: "add energy number to the 10 pack, 70 is the number we are trying to get each
  // game"): the hustle plays total, weighted like the Attitude Board, against the game's goal, else the
  // team goal from Settings, else 70
  { k: "energy", label: "Energy" },
  // Adam, 12/7: "change charge goal to 2. If we get 2 charges it's a WIN"
  { k: "chg", label: "Charges", goal: 2 },
  { k: "dbl", label: "Double Figures", goal: 3 }
];
/* their points by the Daily Double numbers, and how many of their baskets have no number at all */
function ddPoints(g, docs) {
  // typed in by a coach (their numbers weren't tapped): that's the total, nothing to check
  if (g.dd && g.dd.pts != null) return { pts: g.dd.pts, by: {}, open: 0, typed: true };
  const nums = (g.dd && g.dd.nums) || [], by = {};
  let pts = 0, open = 0;
  (docs || S.lineup).forEach((l) => {
    if (l.kind !== "shot" || l.side !== "them" || !l.made) return;
    if (!l.onum) { open++; return; }
    if (!nums.includes(l.onum)) return;
    const v = SHOT_PTS[l.shot] || 0;
    pts += v; by[l.onum] = (by[l.onum] || 0) + v;
  });
  return { pts, by, open };
}
/* "#4", "#4 and #11", "#4, #11 and #23" */
const andList = (xs) => (xs.length < 3 ? xs.join(" and ") : xs.slice(0, -1).join(", ") + " and " + xs[xs.length - 1]);
const ddSize = (g) => (g.dd.nums.length || g.dd.size || 2);
const ddNames = (g, tag) => (g.dd.nums.length ? andList(g.dd.nums.map(tag || oppTag)) : "Their top " + ddSize(g));
/* two of their players is a Daily Double, three a Tricky Triple, ONE is "Stop #5" (Adam, 12/8, the
   Conestoga game: "NO DAILY DOUBLE TONIGHT. #5 below 15 points is the goal") */
const ddName = (g) => (!(g && g.dd) ? "Daily Double" : ddSize(g) === 3 ? "Tricky Triple" : g.dd.nums.length === 1 ? "Stop #" + g.dd.nums[0] : "Daily Double");
function tenPack() {
  const g = S.game;
  if (!g) return null;
  const P = boxParts(), u = P.usTot, th = P.themTot;
  if (!(u.fga + u.fta + th.fga + th.fta)) return null;
  return tenPackCore(g, u, th, P.rows.filter((r) => r.key !== "team").map((r) => r.t.pts), mergedTotals(g), S.lineup);
}
/* The same ten rows for ANY game, from its own log and the totals saved with it (the season 10 Pack,
   12/23/26). The whole-game box the way boxTotals builds it: shots, assists and turnovers from the log,
   rebounds from the hustle tally on top. */
function tenPackFor(g, docs) {
  if (!g || !docs) return null;
  const ours = lineupBox("us", docs), theirs = lineupBox("them", docs);
  const get = (k) => (ours[k] = ours[k] || emptyLine());
  const hustle = g.id === S.gameId && S.events.length ? eventTotals() : g.totals || {};
  Object.entries(hustle).forEach(([pid, t]) => ["oreb", "dreb", "stl", "blk", "fb"].forEach((k) => { if (t && t[k]) get(pid)[k] += t[k]; }));
  [ours, theirs].forEach((o) => Object.values(o).forEach((t) => (t.reb = t.oreb + t.dreb + t.reb)));
  const u = sumLines(Object.values(ours)), th = sumLines(Object.values(theirs));
  if (!(u.fga + u.fta + th.fga + th.fta)) return null;
  return tenPackCore(g, u, th, Object.entries(ours).filter(([k]) => k !== "team").map(([, t]) => t.pts), hustle, docs);
}
/* u, th: the two team lines. pts: our players' points. hustle: {pid: {stat: count}}. docs: the game's log. */
function tenPackCore(g, u, th, pts, hustle, docs) {
  const tots = Object.values(hustle || {});
  const ours = {
    chg: tots.reduce((n, t) => n + ((t && t.chgTaken) || 0), 0),
    dbl: pts.filter((v) => v >= 10).length,
    energy: tots.reduce((n, t) => n + ptsOf(t), 0)
  };
  const energyGoal = g.goal > 0 ? g.goal : S.team && S.team.goal > 0 ? S.team.goal : 70;
  let open = 0;
  const items = TEN_PACK.map((d) => {
    if (d.k === "dd") {
      // not picked for this game: on the card for whoever can pick it, never counted
      if (!g.dd) return { k: "dd", label: d.label, res: null };
      const r = ddPoints(g, docs);
      open = r.open;
      // over the number is a loss for sure; under it is only a win when every one of their baskets has a number,
      // or when the coach says they were held under (dd.held, the coach's call, 12/10)
      const held = !!(r.open && g.dd.held && r.pts < g.dd.max);
      return { k: "dd", label: ddName(g), sub: ddNames(g) + ", under " + g.dd.max + (held ? ". Coach's call" : ""), limit: "Under " + g.dd.max, us: "", them: String(r.pts), by: r.by,
        held, res: r.pts >= g.dd.max ? "loss" : r.open && !held ? "check" : "win" };
    }
    const goal = d.k === "energy" ? energyGoal : d.goal;
    if (goal) {
      const us = ours[d.k];
      return { k: d.k, label: d.label, us: String(us), them: "", goal: goal + "+", res: us >= goal ? "win" : "loss" };
    }
    // FG% is decided on the whole numbers the card shows, so 48% and 48% is a tie, not a win
    const a = d.v(u), b = d.v(th), diff = d.fewer ? b - a : a - b;
    return { k: d.k, label: d.label, us: a + (d.pct ? "%" : ""), them: b + (d.pct ? "%" : ""), res: diff > 0 ? "win" : diff < 0 ? "loss" : "tie" };
  });
  const scored = items.filter((i) => i.res && i.res !== "check");
  const ddItem = items.find((i) => i.k === "dd");
  return { items, won: scored.filter((i) => i.res === "win").length, n: scored.length, open: g.dd ? open : 0, held: !!(ddItem && ddItem.held) };
}
function tenPackData() {
  const g = S.game, T = tenPack();
  if (!T) return null;
  return Object.assign({ team: S.team.name, school: schoolName(), short: usShort(), opp: g.opponent || "Opponent", us: g.us || 0, them: g.them || 0,
    date: g.date, type: g.type, loc: g.loc, live: g.status !== "final" }, T, { items: T.items.filter((i) => i.res) });
}
/* Rate 3 (Adam, 12/7: "Rebounds ours vs theirs, Assists just ours total, Turnovers ours vs theirs, Energy #
   just ours, 3 war ours vs theirs. Like we do at halftime but this is end of game one and make graphic look
   nice"): the whole game, from the same totals as the box score and the 10 Pack, as a picture or a PDF page
   in Save picture / Save as PDF. Assists count against the team's assist goal when one is set (Settings,
   Halftime numbers); Energy against the game's goal, else the team's, else 70, like the 10 Pack. */
function rate3Data() {
  const g = S.game;
  if (!g) return null;
  const P = boxParts(), u = P.usTot, th = P.themTot;
  if (!(u.fga + u.fta + th.fga + th.fta)) return null;
  const energy = Object.values(mergedTotals(g)).reduce((n, t) => n + ptsOf(t), 0);
  const energyGoal = g.goal > 0 ? g.goal : S.team && S.team.goal > 0 ? S.team.goal : 70;
  const astGoal = ((S.team && S.team.nums) || {}).ast || null;
  const of = (m, a) => `${m} of ${a}` + (a ? ` · ${Math.round((100 * m) / a)}%` : "");
  const duel = (k, label, us, them, usSub, themSub, fewer) => {
    const d = fewer ? them - us : us - them;
    return { k, label, us, them, usSub, themSub, fewer: !!fewer, by: Math.abs(d), res: d > 0 ? "win" : d < 0 ? "loss" : "tie" };
  };
  const solo = (k, label, us, goal, usSub) => ({ k, label, us, goal: goal || null, usSub, res: goal ? (us >= goal ? "win" : "loss") : null, by: goal ? Math.max(0, goal - us) : 0 });
  const items = [
    duel("reb", "Rebounds", u.reb, th.reb, `${u.oreb} off · ${u.dreb} def`, `${th.oreb} off · ${th.dreb} def`),
    solo("ast", "Assists", u.ast, astGoal, ""),
    duel("to", "Turnovers", u.to, th.to, "", "", true),
    solo("energy", SF_HOST ? "Hustle plays" : "Energy", energy, energyGoal, "hustle plays"),
    duel("three", "3 War", u.fg3m, th.fg3m, of(u.fg3m, u.fg3a), of(th.fg3m, th.fg3a))
  ];
  return { team: S.team.name, school: schoolName(), short: usShort(), opp: g.opponent || "Opponent", us: g.us || 0, them: g.them || 0,
    date: g.date, type: g.type, loc: g.loc, live: g.status !== "final", items };
}
/* a coach any time; a scorer until the game is final (the rules say the same) */
const ddCanEdit = () => !S.share && !!S.game && (S.role === "coach" || S.game.status !== "final");
const TP_WORD = { win: "Win", loss: "Loss", tie: "Tie", check: "Check" };
function tenPackTable(T) {
  const g = S.game, edit = ddCanEdit();
  const rows = T.items.filter((it) => it.res || edit).map((it) => {
    if (!it.res) return `<tr class="tp-unset"><td></td><td class="l">${esc(it.label)}<small>Their 2 best players, under a number</small></td>` +
      `<td colspan="2"><button class="btn plain sm" data-ddset="1">Pick them</button></td></tr>`;
    const sub = it.sub ? `<small>${esc(it.sub)}${edit ? ` <button class="tp-edit" data-ddset="1">Change</button>` : ""}</small>` : "";
    return `<tr class="tp-${it.res}"><td><span class="tp-res">${TP_WORD[it.res]}</span></td><td class="l">${esc(it.label)}${sub}</td>` +
      `<td class="tp-us">${it.limit ? `<em>${esc(it.limit)}</em>` : esc(it.us)}</td><td class="tp-them">${it.goal ? `<em>Goal ${esc(it.goal)}</em>` : esc(it.them)}</td></tr>`;
  }).join("");
  const notes = [`Energy, Charges and Double Figures are ours only. Energy is the hustle plays total, the same number as the Attitude Board.`];
  // a coach who saw it can call it (12/10, Ridley: #24 had 7 with 8 of their baskets unnumbered)
  const call = S.role === "coach" && !S.share && g.dd, who = g.dd && g.dd.nums.length === 1 ? "him" : "them";
  if (T.open && T.held) notes.push(`Coach's call: ${ddName(g)} counts as a win. ${T.open} of their ${T.open === 1 ? "baskets has" : "baskets have"} no number.` +
    (call ? ` <button class="tp-edit" data-ddheld="0">Undo the call</button>` : ""));
  else if (T.open && T.items.some((i) => i.k === "dd" && i.res === "check")) notes.push(`${T.open} of their ${T.open === 1 ? "baskets has" : "baskets have"} no number, so ${ddName(g)} can't count as a win yet. Add the numbers on the Log tab` +
    (call ? `, or if you saw it:</p><p class="tp-call"><button class="btn sm" data-ddheld="1">We held ${who} under ${g.dd.max}. Count the win</button>` : "."));
  return { table: `<table class="tp"><thead><tr><th></th><th class="l"></th><th>${esc(usShort())}</th><th>${esc(g.opponent || "Them")}</th></tr></thead><tbody>${rows}</tbody></table>`, notes };
}
function saveTenPackPic() {
  const g = S.game, D = tenPackData();
  if (D) makePics(["tenpack"], D, fileName(`${S.team.name} vs ${g.opponent || "opponent"} ${g.date || ""} 10 Pack`, ".png"), "10 Pack");
}
function renderTenPack() {
  const host = $("tenpack");
  if (!host) return;
  const g = S.game, T = SF_HOST || S.boardPeriod ? null : tenPack();
  host.hidden = !T;
  if (!T) return;
  const live = g.status !== "final", P = tenPackTable(T);
  host.innerHTML =
    `<div class="tp-head"><div><h2>10 Pack</h2><p class="muted">${live ? "So far" : "Final"}: ${esc(usShort())} ${g.us || 0}, ${esc(g.opponent || "Them")} ${g.them || 0}</p></div>` +
      `<div class="tp-tally"><b>${T.won}</b><span>of ${T.n}<br>${live ? "so far" : "won"}</span></div></div>` +
    P.table +
    `<div class="tp-foot"><p class="muted">${P.notes.join(" ")}</p><button class="btn sm" id="btn-tppic">Save picture</button></div>`;
  $("btn-tppic").onclick = saveTenPackPic;
  host.querySelectorAll("[data-ddset]").forEach((b) => (b.onclick = openDailyDouble));
  host.querySelectorAll("[data-ddheld]").forEach((b) => (b.onclick = () => setDDHeld(b.dataset.ddheld === "1")));
}
/* the coach's call on the stop row: they saw it, count the win even though some baskets have no number */
function setDDHeld(on) {
  const g = S.game;
  if (!g || !g.dd || S.role !== "coach" || S.share) return;
  gref().update({ "dd.held": on ? true : FieldValue.delete() })
    .then(() => toast(on ? ddName(g) + " counts as a win" : "Call undone")).catch(() => toast("Couldn't save, check signal"));
}
/* full screen, in the coach sheet (mode "tenpack"), so it redraws live with every tap */
function openTenPack() { openCoachSheet("tenpack"); }
function renderTenPackSheet() {
  const g = S.game, host = $("coachsheet"), T = tenPack(), live = g.status !== "final";
  const P = T ? tenPackTable(T) : null;
  host.innerHTML =
    `<button class="bv-x" id="cs-x" aria-label="Close">&times;</button>` +
    `<div class="wr-screen tp-screen"><div class="wr-head">${S.team.logo ? `<img src="${S.team.logo}" alt="">` : ""}` +
      `<div class="cs-title"><span>10 Pack${live ? ", so far" : ""}</span><b>${esc(usShort())} ${g.us || 0} <i>·</i> ${esc(g.opponent || "Them")} ${g.them || 0}</b></div>` +
      (T ? `<div class="tp-tally"><b>${T.won}</b><span>of ${T.n}<br>${live ? "so far" : "won"}</span></div>` : "") + `</div>` +
    (T ? P.table + `<p class="wr-note">${P.notes.join(" ")}</p>` : `<p class="wr-note">Nothing logged for this game yet. The 10 Pack fills in from the Scorer.</p>`) +
    `<div class="wr-foot">${T ? `<button class="btn" id="tp-pic">Save picture</button>` : ""}<button class="btn" id="tp-close">Close</button></div></div>`;
  $("cs-x").onclick = closeCoachSheet;
  $("tp-close").onclick = closeCoachSheet;
  if ($("tp-pic")) $("tp-pic").onclick = saveTenPackPic;
  host.querySelectorAll("[data-ddset]").forEach((b) => (b.onclick = openDailyDouble));
  host.querySelectorAll("[data-ddheld]").forEach((b) => (b.onclick = () => setDDHeld(b.dataset.ddheld === "1")));
}
/* Who to hold down, and the number to hold them under; saved on the game, so every phone has it.
   Adam, 12/23: "make it easier to enter just 1 player and their score we need to hold them under":
   two boxes and Save. Type the player's number, type the number to hold him under. A 2nd number makes
   it a Daily Double, a 3rd a Tricky Triple. It also opens for a game that hasn't started (the Coming
   up list), so the coach can set it before tip. */
function openDailyDouble(g0) {
  // buttons call this with a click event; Coming up calls it with that game
  const up = g0 && typeof g0 === "object" && g0.id && g0.status === "upcoming" ? g0 : null;
  const g = up || S.game;
  if (!g || S.share || (!up && !ddCanEdit())) return;
  const ref = up ? db.doc("teams/" + S.teamId + "/games/" + g.id) : gref();
  const cur = g.dd || { nums: [], max: "" };
  let size = cur.size || 2;
  const BOXES = ["dd-n1", "dd-n2", "dd-n3"];
  // the numbers typed in the three boxes, in order, each once
  const typed = () => [...new Set(BOXES.map((id) => String($(id).value || "").trim()).filter((v) => /^\d{1,2}$/.test(v)))];
  // their numbers already tapped tonight and their roster: one tap fills a box (nothing known before the game)
  const known = () => (up ? [] : [...new Set([...oppKnownNums(), ...Object.keys(S.oppRoster || {})])]).sort((a, b) => +a - +b || a.localeCompare(b));
  const nameOf = (pick, pts) => (pick.length === 1 ? "Stop #" + pick[0] : (pick.length || (pts != null ? size : 0)) === 3 ? "Tricky Triple" : "Daily Double");
  modal("Daily Double",
    `<p class="muted" style="margin:0 0 8px">Type the number of ${esc(g.opponent)}'s player to stop and the points to hold him under. That's all it needs.</p>` +
    `<div class="dd-quick">` +
      `<label class="dd-f"><span>Their player</span><input id="dd-n1" class="dd-big" inputmode="numeric" maxlength="2" placeholder="#" aria-label="Their player's jersey number"></label>` +
      `<label class="dd-f"><span id="dd-underlab">Hold him under</span><input id="dd-max" class="dd-big" inputmode="numeric" maxlength="3" placeholder="pts" aria-label="Points to hold them under"></label>` +
    `</div>` +
    `<div class="dd-sum" id="dd-lab"></div>` +
    `<div class="dd-lab">More than one? Add them</div>` +
    `<div class="dd-more">` +
      `<label class="dd-f"><span>2nd player</span><input id="dd-n2" class="dd-max" inputmode="numeric" maxlength="2" placeholder="#" aria-label="A second player's jersey number"></label>` +
      `<label class="dd-f"><span>3rd player</span><input id="dd-n3" class="dd-max" inputmode="numeric" maxlength="2" placeholder="#" aria-label="A third player's jersey number"></label>` +
    `</div>` +
    `<div class="dd-grid" id="dd-grid" style="margin-top:8px"></div>` +
    // typed points (Adam, 12/1, the Reading game had no numbers tapped: "goal was 25 they got 31")
    `<details class="dd-typed"${cur.pts != null ? " open" : ""}><summary>Their numbers weren't tapped? Type their points</summary>` +
      `<div id="dd-sizebox"><div class="dd-lab">How many of their players</div><div class="dd-grid dd-sizes">` +
        `<button class="dd-n" data-dds="2"><b>2</b><span>Daily Double</span></button><button class="dd-n" data-dds="3"><b>3</b><span>Tricky Triple</span></button></div></div>` +
      `<div class="dd-lab">Their points</div><input id="dd-pts" class="dd-max" inputmode="numeric" maxlength="3" aria-label="Points they scored">` +
      `<p class="muted dd-hint">Leave it blank and the scorer adds it up from their numbers.</p>` +
    `</details>`,
    [{ label: "Save", cb: () => {
      const pick = typed();
      const max = parseInt($("dd-max").value, 10), pt = String($("dd-pts").value || "").trim();
      if (BOXES.some((id) => { const v = String($(id).value || "").trim(); return v && !/^\d{1,2}$/.test(v); })) { toast("A jersey number is 1 or 2 digits"); return false; }
      if (pt && !/^\d{1,3}$/.test(pt)) { toast("Type their points, or leave it blank"); return false; }
      const pts = pt ? parseInt(pt, 10) : null;
      if (!pick.length && pts == null) { toast("Type their player's number"); return false; }
      if (!(max >= 1 && max <= 200)) { toast("Type the number to hold him under"); return false; }
      const dd = { nums: pick.slice(0, 3), max };
      if (pts != null) { dd.pts = pts; if (!pick.length) dd.size = size; }
      const name = nameOf(pick, pts);
      return ref.update({ dd }).then(() => toast(name + " set: under " + max)).catch(() => toast("Couldn't save, check signal"));
    } }].concat(g.dd ? [{ label: "Clear", cls: "ghost", cb: () => ref.update({ dd: FieldValue.delete() }).then(() => toast(ddName(g) + " cleared")).catch(() => toast("Couldn't save, check signal")) }] : []));
  // what is saved now goes into the boxes
  BOXES.forEach((id, i) => { $(id).value = cur.nums[i] || ""; });
  $("dd-max").value = cur.max ? String(cur.max) : "";
  $("dd-pts").value = cur.pts != null ? String(cur.pts) : "";
  const draw = () => {
    const pick = typed(), max = parseInt($("dd-max").value, 10);
    const who = (n) => "#" + n + (!up && oppLast(n) ? " " + oppLast(n) : "");
    $("dd-underlab").textContent = pick.length > 1 ? "Hold them under" : "Hold him under";
    $("dd-lab").textContent = !pick.length ? "" : (pick.length === 1 ? "Stop " + who(pick[0]) : nameOf(pick, null) + ": " + andList(pick.map(who))) + (max >= 1 && max <= 200 ? ", under " + max : "");
    const nums = known();
    $("dd-grid").hidden = !nums.length;
    $("dd-grid").innerHTML = nums.map((n) => `<button class="dd-n${pick.includes(n) ? " on" : ""}" data-ddn="${esc(n)}" aria-pressed="${pick.includes(n)}"><b>${esc(n)}</b>${oppLast(n) ? `<span>${esc(oppLast(n))}</span>` : ""}</button>`).join("");
    $("dd-grid").querySelectorAll("[data-ddn]").forEach((b) => (b.onclick = () => toggle(b.dataset.ddn)));
    // no numbers typed: their points need to know whether it's their 2 or their 3
    $("dd-sizebox").hidden = !!pick.length;
    $("dd-sizebox").querySelectorAll("[data-dds]").forEach((b) => {
      const on = +b.dataset.dds === size;
      b.classList.toggle("on", on); b.setAttribute("aria-pressed", on);
      b.onclick = () => { size = +b.dataset.dds; draw(); };
    });
  };
  // a tap on one of their numbers: off if it's in a box, else into the first empty box
  const toggle = (n) => {
    const pick = typed();
    if (pick.includes(n)) { const rest = pick.filter((x) => x !== n); BOXES.forEach((id, i) => { $(id).value = rest[i] || ""; }); }
    else if (pick.length >= 3) { toast("Three at the most. Clear a box to change one"); return; }
    else { BOXES.forEach((id, i) => { $(id).value = pick.concat(n)[i] || ""; }); }
    draw();
  };
  BOXES.concat("dd-max").forEach((id) => { $(id).oninput = draw; });
  draw();
}

/* ---------------- play by play log ---------------- */
function logRows() {
  const rows = [];
  S.lineup.forEach((l) => { if (["shot", "stat", "foul", "timeout", "sub", "period"].includes(l.kind)) rows.push({ src: "lineup", d: l }); });
  S.events.forEach((e) => rows.push({ src: "event", d: e }));
  rows.sort((a, b) => a.d.ts - b.d.ts);
  let us = 0, them = 0;
  rows.forEach((r) => {
    const d = r.d;
    if (d.kind === "shot" && d.made) { if (d.side === "us") us += SHOT_PTS[d.shot] || 0; else them += SHOT_PTS[d.shot] || 0; }
    r.us = us; r.them = them;
  });
  return rows;
}
function logText(r) { const o = logText0(r); if (r.d && r.d.check) { o.who = "Who? check later"; o.cls = (o.cls || "") + " check"; } return o; }
function logText0(r) {
  const d = r.d, g = S.game;
  if (r.src === "event") { const def = hustleDef(d.stat); return { who: whoLabel("us", d.pid), what: def ? def.label : d.stat, cls: "hustle" }; }
  if (d.kind === "shot") return { who: whoLabel(d.side, d.pid, d.onum), what: shotLabel(d.shot, d.made) + (d.x != null ? " · " + zoneOf(d) : "") + (d.play ? " · " + d.play : ""), cls: d.made ? "made" : "miss" };
  // a flagged deflection or floor burn (no name yet) is a lineup doc until it's named: show it as "Deflection", not "defl"
  if (d.kind === "stat") return { who: whoLabel(d.side, d.pid, d.onum), what: scLabel(d.stat), cls: d.stat === "to" ? "bad" : "" };
  if (d.kind === "foul") return { who: whoLabel(d.side, d.pid, d.onum), what: "Foul", cls: "bad" };
  if (d.kind === "timeout") return { who: d.side === "us" ? usShort() : g.opponent, what: "Timeout, " + d.len, cls: "to" };
  if (d.kind === "sub") return { who: whoLabel("us", d.pid), what: (d.on ? "Checks in" : "Checks out") + (typeof d.gc === "number" ? " at " + fmtGc(d.gc) : ""), cls: "sub" };
  if (d.kind === "period") return { who: "", what: "Start of " + periodLabel(d.period), cls: "period" };
  return { who: "", what: d.kind, cls: "" };
}
function renderLog() {
  const host = $("gtab-log");
  const g = S.game;
  const rows = logRows().reverse();
  const locked = g.status === "final";
  host.innerHTML =
    `<div class="row" style="margin-bottom:10px"><p class="muted" style="margin:0;flex:1">Every tap, newest first, with the score after it. Tap a row to change who, make or miss, or remove it.</p>` +
    (locked ? "" : `<button class="btn plain sm" id="btn-logundo">Undo last</button>`) + `</div>` +
    (rows.length ? `<div class="plog">` + rows.map((r) => {
      const t = logText(r);
      return `<button class="plog-row ${t.cls}" data-log="${r.src}:${r.d.id || ""}" ${locked ? "disabled" : ""}>` +
        `<span class="plog-per">${esc(periodLabel(r.d.period || 1))}</span><span class="plog-who">${esc(t.who)}</span><span class="plog-what">${esc(t.what)}</span>` +
        `<span class="plog-score ${r.d.kind === "shot" && r.d.made ? (r.d.side === "us" ? "up" : "down") : ""}">${r.us}-${r.them}</span></button>`;
    }).join("") + `</div>` : `<p class="muted">Nothing logged yet. Shots, stats, fouls and timeouts show up here as they're tapped.</p>`);
  if (!locked) $("btn-logundo").onclick = () => undoLast();
  host.querySelectorAll("[data-log]").forEach((b) => b.onclick = () => {
    const [src, id] = b.dataset.log.split(":");
    const r = logRows().find((x) => x.src === src && x.d.id === id);
    if (r) editLogRow(r);
  });
}
/* Recreate a lineup or event doc with changes, keeping its timestamp and place in the log, and move
   the counters by the difference. Nothing waits on the server, so a fix works with no signal. */
const eventsCol = () => db.collection("teams/" + S.teamId + "/games/" + S.gameId + "/events");
const logCol = (src) => (src === "event" ? eventsCol() : lineupCol());
function replaceLogDoc(r, changes) {
  if (!S.game || S.game.status === "final" || !S.user) return Promise.resolve();
  const old = r.d;
  let src = r.src === "event" ? "event" : "lineup";
  let doc = { ...old, ...changes, by: S.user.uid };
  delete doc.id;
  Object.keys(doc).forEach((k) => doc[k] == null && delete doc[k]);
  // a flagged rebound, steal or block named later is a hustle play: it moves to the Attitude board
  if (src === "lineup" && old.kind === "stat" && doc.side !== "them" && doc.pid && hustleDef(doc.stat)) {
    doc = { pid: doc.pid, stat: hustleDef(doc.stat).key, ts: old.ts, by: S.user.uid, period: old.period || 1 };
    src = "event";
  }
  // one of our Hustle plays (a rebound, steal, block) that was theirs: it leaves the Attitude board for their box score
  if (src === "event" && changes.side === "them") {
    doc = { kind: "stat", side: "them", stat: old.stat, ts: old.ts, by: S.user.uid, period: old.period || 1 };
    if (changes.onum) doc.onum = String(changes.onum);
    src = "lineup";
  }
  const ref = logCol(src).doc();
  swapUndo(old.id, ref, src, doc.pid || null, src === "event" ? "us" : doc.side);
  // the assist on a make follows it to its fixed copy; a make given to the other team leaves our assist behind
  const linked = r.src !== "event" && old.kind === "shot" ? linkedWrites(old.id, doc.made && doc.side === old.side ? ref.id : null) : [];
  // new copy, old copy out, the assist moved along, the score by the difference: one package
  return commitPlay({ sets: [[ref, doc]], dels: [logCol(r.src).doc(old.id)], writes: linked, deltas: effectDeltas(docEffect(old, r.src), docEffect(doc, src)) });
}
function deleteLogDoc(r) {
  if (!S.game || S.game.status === "final") return Promise.resolve();
  const old = r.d;
  dropUndo(old.id);
  const linked = r.src !== "event" && old.kind === "shot" ? linkedWrites(old.id) : [];
  return commitPlay({ dels: [logCol(r.src).doc(old.id)], writes: linked, deltas: effectDeltas(docEffect(old, r.src), null) });
}
function editLogRow(r) {
  const d = r.d, t = logText(r);
  const isShot = d.kind === "shot", hasWho = r.src === "event" || (d.kind !== "timeout" && d.kind !== "period");
  const toThem = r.src === "event" || d.side !== "them";
  const body = `<p style="margin:0 0 6px"><b>${esc(t.who)}</b> · ${esc(t.what)} · ${esc(periodLabel(d.period || 1))}</p>` +
    `<div class="row" style="gap:8px;flex-wrap:wrap">` +
    (isShot ? `<button class="btn sm" id="lg-flip">${d.made ? "Make it a miss" : "Make it a make"}</button>` +
      (d.shot !== "ft" ? `<button class="btn sm" id="lg-type">${d.shot === "3" ? "It was a 2" : "It was a 3"}</button>` : "") : "") +
    (hasWho && (d.side === "us" || r.src === "event") ? `<button class="btn sm${d.check ? " primary" : ""}" id="lg-who">${d.check ? "Name the player" : "Change player"}</button>` : "") +
    (hasWho && d.side === "them" ? `<button class="btn sm" id="lg-num">Change number</button>` : "") +
    (d.kind === "sub" && boardMinsOn() ? `<button class="btn sm" id="lg-gc">${typeof d.gc === "number" ? "Clock " + fmtGc(d.gc) + ": change" : "Add the clock"}</button>` : "") +
    (isShot && d.side === "us" && d.shot !== "ft" ? `<button class="btn sm" id="lg-play">${d.play ? "Play: " + esc(d.play) : "Tag the play"}</button>` : "") +
    (canSwitchSide(r) ? `<button class="btn sm" id="lg-side">Switch to ${esc(toThem ? S.game.opponent : usShort())}</button>` : "") +
    `<button class="btn sm danger" id="lg-del">Remove</button></div>`;
  modal("Fix this entry", body, []);
  const done = () => { $("modalmask").hidden = true; };
  const q = (id) => document.getElementById(id);
  // one fix per open dialog: a second tap can't recreate the same doc twice
  let used = false;
  const once = (fn) => (...a) => { if (used) return; used = true; fn(...a); };
  if (q("lg-flip")) q("lg-flip").onclick = once(() => { replaceLogDoc(r, { made: !d.made }); done(); toast("Changed"); });
  if (q("lg-type")) q("lg-type").onclick = once(() => { replaceLogDoc(r, { shot: d.shot === "3" ? "2" : "3" }); done(); toast("Changed"); });
  if (q("lg-who")) q("lg-who").onclick = () => { done(); choosePlayer(d.check ? "Who was it? This one was flagged" : "Who was it?", once((p) => { if (p && p !== "__skip") { replaceLogDoc(r, { pid: p, check: null }); toast(d.check ? "Named. Flag cleared" : "Changed"); } else used = false; }), { all: true, extras: [["Cancel", "__skip"]] }); };
  if (q("lg-num")) q("lg-num").onclick = () => { done(); chooseOppNum("Their number", once((n) => { replaceLogDoc(r, { onum: n || null }); toast("Changed"); })); };
  if (q("lg-play")) q("lg-play").onclick = () => { done(); pickPlay(once((n) => { if (n) noteRecentPlay(n); replaceLogDoc(r, { play: n || null }); toast(n ? "Tagged " + n : "Play cleared"); }), { title: "Which play was this?", allowNone: true, noneLabel: "No play", current: d.play || "" }); };
  if (q("lg-gc")) q("lg-gc").onclick = () => { done(); askGameClock("Clock for this sub", once((v) => { if (v != null) { replaceLogDoc(r, { gc: v }); toast("Clock " + fmtGc(v)); } else used = false; })); };
  if (q("lg-side")) q("lg-side").onclick = () => {
    done();
    const g = S.game, moved = () => toast("Moved to " + (toThem ? g.opponent : usShort()));
    if (d.kind === "timeout") { if (!used) { used = true; replaceLogDoc(r, { side: toThem ? "them" : "us" }); moved(); } return; }
    // ours to theirs: their number (or "Didn't see the number"); the player, the play tag and any flag stay behind
    if (toThem) { chooseOppNum("Switch to " + g.opponent, once((n) => { replaceLogDoc(r, { side: "them", onum: n || null, pid: null, check: null, link: null, play: null }); moved(); })); return; }
    // theirs to ours: who, the five first, same choices as tapping it in
    const team = d.kind === "stat" && d.stat === "to";
    choosePlayer("Switch to " + usShort() + ": who was it?", once((p, o) => {
      const check = !!(o && o.check);
      if (p === "__skip" || (!p && !check && !team)) { used = false; return; }
      replaceLogDoc(r, { side: "us", pid: p || null, onum: null, check: check || null, link: null });
      moved();
    }), { extras: team ? [["Team turnover", ""], ["Cancel", "__skip"]] : [["Didn't see who, check later", "__check"], ["Cancel", "__skip"]] });
  };
  q("lg-del").onclick = once(() => { deleteLogDoc(r); done(); toast("Removed"); });
}
/* A play logged for the wrong team (Adam, 11/28: "change a turnover or a play to the other team").
   Shots, fouls, timeouts and the stats both box scores have. Deflections, floor burns, charges and
   the rest are ours only. */
const SWITCH_STATS = ["oreb", "dreb", "reb", "stl", "blk", "ast", "to"];
function canSwitchSide(r) {
  const d = r.d;
  if (!d) return false;
  if (r.src === "event") return SWITCH_STATS.includes(d.stat);
  return d.kind === "shot" || d.kind === "foul" || d.kind === "timeout" || (d.kind === "stat" && SWITCH_STATS.includes(d.stat));
}


/* ---------------- phase two: quarters, lineups, season ---------------- */
/* score by period for both sides, from the shot log */
function periodScores(docs) {
  const per = {};
  docs.forEach((l) => {
    if (l.kind !== "shot" || !l.made) return;
    const p = l.period || 1;
    per[p] = per[p] || { us: 0, them: 0 };
    per[p][l.side] += SHOT_PTS[l.shot] || 0;
  });
  return per;
}
function quarterTableHtml(docs, usName, oppName) {
  const per = periodScores(docs);
  const ks = Object.keys(per).map(Number).sort((a, b) => a - b);
  if (!ks.length) return "";
  const tot = (side) => ks.reduce((a, k) => a + per[k][side], 0);
  const lead = (side) => ks.map((k) => `<td class="${per[k][side] > per[k][side === "us" ? "them" : "us"] ? "qwin" : ""}">${per[k][side]}</td>`).join("");
  return `<div class="tablewrap boxwrap" style="margin-bottom:10px"><table class="board boxtable qtable"><thead><tr><th class="l">By quarter</th>${ks.map((k) => `<th>${esc(periodLabel(k))}</th>`).join("")}<th>Final</th></tr></thead>` +
    `<tbody><tr><td class="nm">${esc(usName)}</td>${lead("us")}<td class="tot">${tot("us")}</td></tr><tr><td class="nm">${esc(oppName)}</td>${lead("them")}<td class="tot">${tot("them")}</td></tr></tbody></table></div>`;
}

/* points for and against while each five was out there (sub log + shot log) */
function unitScoring(docs) {
  const log = docs.slice().sort((a, b) => a.ts - b.ts);
  const on = new Set(), units = {};
  log.forEach((e) => {
    if (e.kind === "sub") { if (e.on) on.add(e.pid); else on.delete(e.pid); return; }
    if (e.kind !== "shot" || !e.made || !on.size) return;
    const k = [...on].sort().join("|");
    const u = (units[k] = units[k] || { pids: [...on].sort(), pf: 0, pa: 0 });
    if (e.side === "us") u.pf += SHOT_PTS[e.shot] || 0; else u.pa += SHOT_PTS[e.shot] || 0;
  });
  return units;
}
function renderLineups() {
  const host = $("lineupcard");
  if (!host) return;
  const mins = {};
  unitsFrom(S.lineup, S.events).forEach((u) => (mins[u.pids.join("|")] = u));
  const sc = unitScoring(S.lineup);
  const keys = new Set([...Object.keys(sc), ...Object.keys(mins)]);
  const rows = [...keys].map((k) => {
    const u = sc[k] || { pids: k.split("|"), pf: 0, pa: 0 };
    const m = mins[k];
    return { pids: u.pids, pf: u.pf, pa: u.pa, pm: u.pf - u.pa, min: m ? m.min : null, stints: m ? m.stints : null };
  }).filter((r) => r.pids.length >= 2 && (r.pf || r.pa || (r.min || 0) >= 1))
    .sort((a, b) => (b.min || 0) - (a.min || 0) || b.pm - a.pm);
  host.hidden = !rows.length;
  if (!rows.length) return;
  host.innerHTML =
    `<h2>Lineups</h2><p class="muted" style="margin:-4px 0 10px">Score while each group was on the floor. Needs subs tapped on the Tally or Minutes tab.</p>` +
    `<div class="tablewrap boxwrap"><table class="board boxtable"><thead><tr><th class="l">On the floor</th><th>Min</th><th>For</th><th>Against</th><th>+/−</th><th>Stints</th></tr></thead><tbody>` +
    rows.slice(0, 10).map((r) => `<tr><td class="nm" style="white-space:normal;max-width:none">${esc(unitLabel(r.pids))}</td><td>${r.min != null ? Math.round(r.min) : ""}</td><td>${r.pf}</td><td>${r.pa}</td>` +
      `<td class="${pmCls(r.pm)}"><b>${fmtPM(r.pm)}</b></td><td>${r.stints || ""}</td></tr>`).join("") + `</tbody></table></div>`;
}

/* season box score: totals and per game across the scoped games */
let sboxMode = "tot";   // Totals first (Adam calls it the "season totals box score")
let sboxSeq = 0;
async function renderSeasonBox(games) {
  const host = $("sboxcard");
  if (!host) return;
  const seq = ++sboxSeq;
  const [logs, hustle, evs] = await Promise.all([
    lineupsFor(games),
    seasonData(games), // reb/stl/blk and minutes per player, from the hustle side
    Promise.all(games.map((g) => (g.status === "live" ? liveEventsOf(g) : null)))
  ]);
  if (seq !== sboxSeq) return; // a newer render started while the logs loaded
  const tot = {}, gp = {}, pf = {};
  const bump = (pid) => (tot[pid] = tot[pid] || emptyLine());
  games.forEach((g, gi) => {
    const docs = logs[g.id] || [];
    const box = lineupBox("us", docs);
    const played = new Set();
    Object.entries(box).forEach(([pid, t]) => {
      if (pid === "team") return;
      const a = bump(pid);
      // rebounds, steals and blocks are here only when the team doesn't chart them as hustle plays,
      // so adding them never counts a play twice
      ["pts", "fgm", "fga", "fg3m", "fg3a", "ftm", "fta", "ast", "to", "oreb", "dreb", "reb", "stl", "blk"].forEach((k) => (a[k] += t[k] || 0));
      if (Object.values(t).some((v) => v)) played.add(pid);
    });
    Object.entries(g.pfouls || {}).forEach(([pid, n]) => { if (n) { pf[pid] = (pf[pid] || 0) + n; played.add(pid); } });
    [...Object.keys(g.minutes || {}), ...Object.keys(g.minAcc || {})].forEach((pid) => { if (gameMinutes(g, pid) > 0) played.add(pid); });
    // a game where a player only had hustle plays still counts as a game played
    if (g.status === "final" && g.totals) Object.entries(g.totals).forEach(([pid, t]) => { if (Object.values(t || {}).some((v) => v)) played.add(pid); });
    else (evs[gi] || []).forEach((e) => played.add(e.pid));
    played.forEach((pid) => (gp[pid] = (gp[pid] || 0) + 1));
  });
  Object.entries(hustle).forEach(([pid, a]) => {
    const t = bump(pid);
    t.oreb += a.t.oreb || 0; t.dreb += a.t.dreb || 0; t.stl += a.t.stl || 0; t.blk += a.t.blk || 0; t.fb += a.t.fb || 0;
    t.min = a.min || 0;
  });
  Object.keys(tot).forEach((pid) => { tot[pid].reb = tot[pid].oreb + tot[pid].dreb + tot[pid].reb; tot[pid].pf = pf[pid] || 0; });
  const rows = Object.keys(tot).filter((pid) => playerName(pid) && (gp[pid] || 0) > 0 && (tot[pid].pts || tot[pid].fga || tot[pid].reb || tot[pid].ast || tot[pid].stl || tot[pid].blk || tot[pid].to))
    .map((pid) => ({ pid, name: playerName(pid), num: playerNum(pid), t: tot[pid], gp: gp[pid] || 0 }))
    .sort((a, b) => b.t.pts / Math.max(1, b.gp) - a.t.pts / Math.max(1, a.gp));
  host.hidden = !rows.length;
  if (!rows.length) return;
  const avg = sboxMode === "avg";
  const per = (v, g) => (g ? (v / g).toFixed(1) : "");
  // shots made-tried right after the points, as in the game box (Adam, 12/11: "I want it like 3-10", then
  // "it still showing the percents"): Totals 18-40, Per game 6.0-13.3, the team's percentages under the
  // team line in both
  const cols = [["gp", "GP"], ["min", "MIN"], ["pts", "PTS"], ["fg2", "2PT"], ["fg3", "3PT"], ["ft", "FT"], ["reb", "REB"], ["ast", "AST"], ["stl", "STL"], ["blk", "BLK"], ["fb", "FB"], ["to", "TO"], ["pf", "PF"]].filter(fbOk);
  const ma = (m, a, g) => (avg ? `${per(m, g)}-${per(a, g)}` : `${m}-${a}`);
  const cell = (r, k) => {
    const t = r.t;
    if (k === "gp") return r.gp;
    if (k === "fg2") return ma(twoMade(t), twoAtt(t), r.gp);
    if (k === "fg3") return ma(t.fg3m, t.fg3a, r.gp);
    if (k === "ft") return ma(t.ftm, t.fta, r.gp);
    if (k === "fgp") return pct(t.fgm, t.fga);
    if (k === "fg3p") return pct(t.fg3m, t.fg3a);
    if (k === "ftp") return pct(t.ftm, t.fta);
    if (k === "min") return t.min ? (avg ? per(t.min, r.gp) : Math.round(t.min)) : "";
    return avg ? per(t[k] || 0, r.gp) : (t[k] || 0);
  };
  const team = sumLines(rows.map((r) => r.t));
  const teamGp = games.filter((g) => (logs[g.id] || []).some((l) => l.kind === "shot")).length;
  const teamRow = { t: team, gp: teamGp };
  const teamPct = { fg2: pct(twoMade(team), twoAtt(team)), fg3: pct(team.fg3m, team.fg3a), ft: pct(team.ftm, team.fta) };
  // Save picture (Adam, 12/11: "a save button as a really nice pic with logo stuff like box score for each
  // game"): the table as it shows now, per game or totals, no floor burns (as in the game's box score)
  const picCols = cols.filter(([k]) => k !== "fb");
  const withRes = games.filter((g) => g.status === "final" && resultOf(g));
  const nW = withRes.filter((g) => resultOf(g) === "W").length, nL = withRes.filter((g) => resultOf(g) === "L").length, nT = withRes.length - nW - nL;
  const enough = avg ? Math.ceil(Math.max(...rows.map((r) => r.gp)) / 2) : 0;   // a per game leader played at least half the games
  const lead = (k, l) => {
    let best = null;
    rows.forEach((r) => { if (r.gp < enough) return; const v = avg ? (r.t[k] || 0) / Math.max(1, r.gp) : r.t[k] || 0; if (v > 0 && (!best || v > best.v)) best = { v, r }; });
    return best ? { l: l + (avg ? " PER GAME" : ""), v: avg ? best.v.toFixed(1) : String(best.v), name: best.r.name } : null;
  };
  const scope = scopeLabel() === "career" ? "CAREER" : scopeLabel() + " SEASON";
  const picData = {
    school: schoolName() || S.team.name,
    factsList: [scope + (S.scope && S.scope.type === "scrimmage" ? " SCRIMMAGES" : ""), games.length + (games.length === 1 ? " GAME" : " GAMES"), avg ? "PER GAME" : "TOTALS"],
    record: withRes.length ? `${nW}-${nL}${nT ? "-" + nT : ""}` : "",
    cols: picCols,
    rows: rows.map((r) => ({ num: r.num != null ? r.num : "", name: r.name, c: Object.fromEntries(picCols.map(([k]) => [k, String(cell(r, k))])) })),
    team: Object.fromEntries(picCols.map(([k]) => [k, k === "gp" ? String(teamGp) : k === "min" ? "" : String(cell(teamRow, k))])),
    pct: teamPct,
    leaders: [lead("pts", "POINTS"), lead("reb", "REBOUNDS"), lead("ast", "ASSISTS"), lead("stl", "STEALS")],
    note: avg ? "Per game: each player's totals divided by the games he played." : "Season totals."
  };
  host.innerHTML =
    `<div class="row" style="align-items:flex-start;flex-wrap:wrap;gap:6px"><h2 style="flex:1">Season box score</h2><div class="toggle"><button data-sbm="tot" class="${avg ? "" : "on"}">Totals</button><button data-sbm="avg" class="${avg ? "on" : ""}">Per game</button></div><button class="btn sm" id="btn-sboxpic">Save picture</button><button class="btn plain sm" id="btn-sboxcsv">Export CSV</button></div>` +
    `<div class="tablewrap boxwrap"><table class="board boxtable"><thead><tr><th class="l">Player</th>${cols.map(([, lb]) => `<th>${lb}</th>`).join("")}</tr></thead><tbody>` +
    rows.map((r) => `<tr><td class="nm nm-link" data-pp="${r.pid}">${r.num != null && r.num !== "" ? `<span class="jno">#${esc(r.num)}</span> ` : ""}${esc(shortName(r.name))}</td>${cols.map(([k]) => `<td class="${k === "pts" ? "tot" : ""}">${cell(r, k)}</td>`).join("")}</tr>`).join("") +
    `</tbody><tfoot><tr><td>TEAM</td>${cols.map(([k]) => `<td>${k === "gp" ? teamGp : k === "min" ? "" : cell(teamRow, k)}</td>`).join("")}</tr>` +
    `<tr class="sbox-pct"><td></td>${cols.map(([k]) => `<td>${teamPct[k] || ""}</td>`).join("")}</tr></tfoot></table></div>` +
    `<p class="muted" style="margin:8px 0 0">${SF_HOST ? "Every stat from the scorekeeper." : "Points, assists and turnovers from the scorekeeper. Rebounds, steals and blocks from the hustle tally."} Per game divides by games the player appeared in.</p>` +
    playsTableHtml(games.flatMap((g) => logs[g.id] || []), { title: "Plays this season", season: true });
  host.querySelectorAll("[data-sbm]").forEach((b) => b.onclick = () => { sboxMode = b.dataset.sbm; renderSeasonBox(games); });
  wireProfileLinks(host);
  $("btn-sboxpic").onclick = () => makePics(["seasonbox"], picData, fileName(`${S.team.name} season box score ${scopeLabel()} ${avg ? "per game" : "totals"}`, ".png"), "Season box score");
  $("btn-sboxcsv").onclick = () => {
    const out = [["Player", "GP", "MIN", "PTS", "FGM", "FGA", "3PM", "3PA", "FTM", "FTA", "OREB", "DREB", "REB", "AST", "STL", "BLK", "TO", "PF"]];
    rows.forEach((r) => out.push([r.name, r.gp, Math.round(r.t.min || 0), r.t.pts, r.t.fgm, r.t.fga, r.t.fg3m, r.t.fg3a, r.t.ftm, r.t.fta, r.t.oreb, r.t.dreb, r.t.reb, r.t.ast, r.t.stl, r.t.blk, r.t.to, r.t.pf]));
    downloadCsv(`${S.team.name} season box score`, out);
  };
}


/* ---------------- printable box score (browser print dialog, save as PDF) ---------------- */
/* The starting five: the first five players subbed on (the scorer's "Set the starting five"). */
function startersOf(docs) {
  const on = new Set();
  docs.filter((l) => l.kind === "sub").sort((a, b) => a.ts - b.ts).some((l) => { if (l.on && l.pid) on.add(l.pid); return on.size >= 5; });
  return on;
}
/* One player's game from the box score, in a pop-up (Adam, 11/28: "click on a player's name ... show
   me that player's stats from that game in like a little pop-up window"). Points, rebounds, assists
   big; shooting with percentages; the rest of the line; our player's hustle plays and shot chart. */
function openBoxPlayer(side, key, t) {
  const g = S.game;
  t = t || emptyLine();
  const us = side === "us";
  const p = us ? S.players.find((x) => x.id === key) : null;
  const num = us ? playerNum(key) : key;
  const name = us ? (p ? p.name : "Removed player") : (oppLast(key) ? oppLast(key) : g.opponent);
  const shots = shotLog().filter((l) => l.side === side && (us ? l.pid === key : String(l.onum || "") === String(key)));
  const fgPct = (m, a) => (a ? Math.round((100 * m) / a) + "%" : "");
  const tile = (lb, v, sub) => `<div class="bxp-t"><span>${lb}</span><b>${v}</b>${sub ? `<em>${sub}</em>` : ""}</div>`;
  let html = `<div class="bxp">` +
    `<div class="bxp-head">${us && p ? avatarHtml(p, "bxp-pic") : `<i class="bxp-pic none">${esc(num != null ? "#" + num : "")}</i>`}` +
      `<div><div class="bxp-nm">${num != null && num !== "" ? `<span>#${esc(num)}</span> ` : ""}${esc(name)}</div>` +
      `<div class="bxp-sub">${esc(us ? usShort() + " · " + oppLine(g) : g.opponent + " · vs " + usShort())}${g.date ? " · " + esc(fmtDate(g.date)) : ""}</div></div></div>` +
    `<div class="bxp-big">${tile("Points", t.pts)}${tile("Rebounds", t.reb, `${t.oreb} off · ${t.dreb} def`)}${tile("Assists", t.ast)}</div>` +
    `<div class="bxp-row">${tile("2PT", `${twoMade(t)}-${twoAtt(t)}`, fgPct(twoMade(t), twoAtt(t)))}${tile("3PT", `${t.fg3m}-${t.fg3a}`, fgPct(t.fg3m, t.fg3a))}${tile("FT", `${t.ftm}-${t.fta}`, fgPct(t.ftm, t.fta))}</div>` +
    `<div class="bxp-row six">${tile("STL", t.stl)}${tile("BLK", t.blk)}${tile("TO", t.to)}${tile("PF", t.pf)}`;
  if (us) {
    const min = displayMinutes(g, key), pm0 = plusMinus(S.lineup).players[key], pm = pm0 == null && min > 0 ? 0 : pm0;
    html += tile("MIN", min != null && min > 0 ? fmtGc(Math.round(min * 60)) : "–") + tile("+/−", pm == null ? "–" : fmtPM(pm));   // down to the second
  }
  html += `</div>`;
  if (us) {
    const evs = S.events.filter((e) => e.pid === key);
    if (evs.length) {
      const by = {};
      evs.forEach((e) => (by[e.stat] = (by[e.stat] || 0) + 1));
      const parts = statDefs().filter((d) => by[d.key]).map((d) => `${by[d.key]} ${esc(d.label)}`);
      html += `<div class="bxp-hus"><b>${evPts(evs)}</b> ${esc(HusCap)} plays<span>${parts.join(" · ")}</span></div>`;
    }
  }
  if (shots.some((l) => l.x != null)) html += `<div class="bxp-court">${courtSvg(shots)}<em>${esc(zoneRead(shots))}</em></div>`;
  html += `</div>`;
  modal(us ? "Game stats" : esc(g.opponent) + " player", html, us && p && !S.share ? [{ label: "Full profile", cb: () => { openPlayer(key); } }] : []);
}
function printBoxScore(b) {
  const g = S.game;
  const usN = S.team.name, oppN = g.opponent;
  const score = `${g.us || 0}–${g.them || 0}`;
  let html = reportHead(usN + " box score", [oppLine(g), resultText(g), fmtDate(g.date, true), seasonOf(g), kindWord(g) ? kindWord(g) + ", doesn't count" : null].filter(Boolean).join("  ·  "), { n: score, l: g.status === "final" ? "final" : "so far" });
  const p = (m, a) => pct(m, a) || "–";
  html += reportStrip([
    { n: p(twoMade(b.usTot), twoAtt(b.usTot)), l: "2PT%" }, { n: p(b.usTot.fg3m, b.usTot.fg3a), l: "3PT%" }, { n: p(b.usTot.ftm, b.usTot.fta), l: "FT%" },
    { n: b.usTot.reb, l: "Rebounds" }, { n: b.usTot.ast, l: "Assists" }, { n: b.usTot.to, l: "Turnovers" }
  ]);
  const q = quarterTableHtml(S.lineup, usShort(), oppN).replace(/class="board boxtable qtable"/, 'class="rp-table"').replace(/<div class="tablewrap boxwrap"[^>]*>|<\/div>$/g, "");
  if (q) html += q;
  const head = (cols) => `<thead><tr><th class="l">Player</th>${cols.map(([, lb]) => `<th>${lb}</th>`).join("")}</tr></thead>`;
  const line = (r, cols) => `<tr><td class="l">${r.name}</td>` + cols.map(([k]) => k === "min" ? `<td>${boxMin(r.min)}</td>` : k === "pm" ? `<td>${r.pm == null ? "" : fmtPM(r.pm)}</td>` : `<td class="${k === "pts" ? "b" : ""}">${b.cell(r.t, k)}</td>`).join("") + `</tr>`;
  const foot = (name, t, cols) => `<tr class="rp-foot"><td class="l">${esc(name)}</td>` + cols.map(([k]) => (k === "min" || k === "pm") ? "<td></td>" : `<td>${b.cell(t, k)}</td>`).join("") + `</tr>`;
  html += `<h2 class="rp-h2">${esc(usN)}</h2><table class="rp-table">${head(b.cols)}<tbody>${b.rows.map((r) => line(r, b.cols)).join("")}${foot("TEAM", b.usTot, b.cols)}</tbody></table>`;
  if (b.oppRows.length) html += `<h2 class="rp-h2">${esc(oppN)}</h2><table class="rp-table">${head(b.oppCols)}<tbody>${b.oppRows.map((r) => line(r, b.oppCols)).join("")}${foot("TEAM", b.themTot, b.oppCols)}</tbody></table>`;
  const sc = unitScoring(S.lineup);
  const lu = Object.values(sc).filter((u) => u.pf || u.pa).sort((a, b2) => (b2.pf - b2.pa) - (a.pf - a.pa)).slice(0, 8);
  if (lu.length) html += `<h2 class="rp-h2">Lineups</h2><table class="rp-table"><thead><tr><th class="l">On the floor</th><th>For</th><th>Against</th><th>+/−</th></tr></thead><tbody>` +
    lu.map((u) => `<tr><td class="l">${esc(unitLabel(u.pids))}</td><td>${u.pf}</td><td>${u.pa}</td><td class="b">${fmtPM(u.pf - u.pa)}</td></tr>`).join("") + `</tbody></table>`;
  html += playsTableHtml(S.lineup, { print: true });
  const tfs = (side) => (g.tf || {})[side] || {};
  const tou = (side) => { const u = (g.to || {})[side] || {}; return (u.full || 0) + (u.short || 0); };
  html += `<p class="rp-note"><b>Team fouls:</b> ${esc(usShort())} ${teamFoulsTotal(g, "us")}, ${esc(oppN)} ${teamFoulsTotal(g, "them")}. <b>Timeouts used:</b> ${esc(usShort())} ${tou("us")}, ${esc(oppN)} ${tou("them")}.</p>`;
  const bxNote = !S.share && g.id === S.gameId ? strOf(S.gpriv.notes.note, 2000) : "";
  if (bxNote) html += `<p class="rp-note"><b>Coach note:</b> ${esc(bxNote)}</p>`;
  printNow(html);
}

/* ================================================================
   SCORER: one screen for keeping the book. Stat first, then the player.
   Left: shots for the side you're recording. Middle: scoreboard (tap a team
   to record for them), period, clock, the live play by play. Right: rebounds,
   assist, steal, block, turnover, foul, sub. Everything records through the
   same functions the Bench tab and the stat sheet use.
================================================================ */
let scSide = "us", scTimer = null;
const scMode = () => lsGet("ab_scmode") || "full"; // full = feed in the middle, buttons = scoreboard strip and big buttons only
const scPct = (m, a) => (a ? Math.round((100 * m) / a) + "%" : "–");
/* The possession arrow sits where the clock was (Adam, 11/28: "Replace the arrow where the 0:00 is. I won't be
   clocking time"). Our team is on the left of the top bar and theirs on the right, so the arrow points at
   whoever gets the next held ball. First tap asks who; after that one tap flips it. The minutes clock is
   still on the Minutes tab. Same g.arrow the Bench tab and the bench view use. */
function arrowFace(g) {
  return g.arrow === "us" ? `<b>&larr;</b><span>Arrow</span>` : g.arrow === "them" ? `<span>Arrow</span><b>&rarr;</b>` : `<span>Arrow</span><b>?</b>`;
}
function tapArrow() {
  const g = S.game;
  if (!g || g.status === "final") return;
  const usN = usShort(), oppN = g.opponent;
  const set = (v) => { benchWrite({ arrow: v }); toast(v === "us" ? "Arrow: " + usN + " get the next held ball" : "Arrow: " + oppN + " get the next held ball"); };
  if (g.arrow !== "us" && g.arrow !== "them") {
    chooseButtons("Possession arrow", "Who gets the next held ball?", [["\u2190 " + usN, "us"], [oppN + " \u2192", "them"]], (v) => { if (v === "us" || v === "them") set(v); });
    return;
  }
  set(g.arrow === "us" ? "them" : "us");
}
function renderScorer() {
  const host = $("gtab-scorer");
  const g = S.game;
  if (!host || !g) return;
  const locked = g.status === "final";
  const dis = locked ? "disabled" : "";
  const usN = usShort(), oppN = g.opponent;
  const them = scSide === "them";
  const shots = shotLocOn()
    ? [["fg", 1, "Made", "shot"], ["fg", 0, "Missed", "shot"], ["ft", 1, "Made", "free throw"], ["ft", 0, "Missed", "free throw"]]
    : [["2", 1, "Made", "2"], ["3", 1, "Made", "3"], ["ft", 1, "Made", "free throw"], ["2", 0, "Missed", "2"], ["3", 0, "Missed", "3"], ["ft", 0, "Missed", "free throw"]];
  // Deflection, Floor burn and Backtap (Adam, 11/28): ours only, each for a team that tracks it, after Foul.
  // Timeout on both sides (Adam, 11/28: ours was only on the Bench page); ours sits just before Sub.
  const extra = them ? [] : SC_HUSTLE.filter(([k]) => hustleDef(k));
  const stats = [["dreb", "Def", "rebound"], ["oreb", "Off", "rebound"], ["ast", "Assist", ""], ["to", "Turnover", ""], ["stl", "Steal", ""], ["blk", "Block", ""], ["foul", "Foul", ""]]
    .concat(extra.map(([k, a]) => [k, a, ""]))
    .concat(them ? [["timeout", "Timeout", ""]] : [["timeout", "Timeout", ""], ["sub", "Sub", "in or out"]]);
  // a short last row: its last button (Sub, or their Timeout) widens to fill it. Four across on an iPad
  // or laptop, the stats starting a fresh row; three across on a phone, where four shot buttons (court
  // on) leave the first stat in the second spot of a row.
  const wideLeft = stats.length % 4, phoneLeft = (stats.length + (shotLocOn() ? 1 : 0)) % 3;
  // plays only (subs show on the court row; Undo never takes back a sub, so they'd only confuse it)
  const feed = logRows().filter((r) => !(r.d && (r.d.kind === "sub" || r.d.kind === "period" || r.d.kind === "clock"))).reverse().slice(0, 3);
  const top = S.undoStack[S.undoStack.length - 1];
  const undoLb = top ? "Undo " + (top.pid ? firstName(playerName(top.pid)) : top.side === "them" ? oppN : "Team") + " " + top.stat.abbr + (top.with ? " + TO" : "") : "Undo";
  const flagged = logRows().filter((r) => r.d && r.d.check).reverse();
  const cur = g.period || 1;
  const perLb = (PERIODS.find(([n]) => n === cur) || [0, "Q" + cur])[1];
  // our five on the court, with head shots: tap one to sub, tap + to put someone in
  const on = activePlayers().filter((p) => g.oncourt && g.oncourt[p.id]).sort(byNumber);
  const slots = on.concat(Array(Math.max(0, 5 - on.length)).fill(null));
  const tile = (p) => {
    if (!p) return `<button class="gm-p empty" data-court="" ${dis}><i class="gm-pic none">+</i><span class="gm-nm">Add</span></button>`;
    const ph = playerPhoto(p), num = p.num !== "" && p.num != null ? String(p.num) : "";
    return `<button class="gm-p" data-court="${p.id}" ${dis}>` +
      (ph ? `<i class="gm-pic" style="background-image:url(${ph})"></i>` : `<i class="gm-pic none">${esc(num || initialsOf(p.name))}</i>`) +
      (ph && num ? `<span class="gm-num">${esc(num)}</span>` : "") +
      `<span class="gm-nm">${esc(firstName(p.name))}</span></button>`;
  };
  // Before the tip (js/reports.js): a live game with nothing tapped yet shows the manager's checklist
  // where the stat buttons go. The top bar and the court stay, so the five, the quarter and the menu work.
  const pre = !locked && typeof pregameNeeded === "function" && pregameNeeded(g);   // (a phone that somehow has no reports.js still scores)
  const courtNote = on.length > 5 ? `${on.length} on the court: tap one to take them out` : on.length === 5 ? "Tap a player to sub" : on.length ? "Tap + to put a player in" : "";
  host.innerHTML =
    `<div class="gm ${them ? "them" : "us"}">` +
      `<header class="gm-top">` +
        `<button class="gm-icon" id="gm-back" aria-label="Back to games">&#8249;</button>` +
        `<button class="gm-team us${them ? "" : " on"}" data-scside="us"><span>${esc(usN)}</span><b>${g.us || 0}</b></button>` +
        `<div class="gm-mid"><button class="gm-per" id="gm-per" ${dis}>${esc(perLb)}</button><button class="gm-arrow ${g.arrow === "us" || g.arrow === "them" ? g.arrow : "unset"}" id="sc-arrow" ${dis} aria-label="${g.arrow === "us" ? "Possession arrow: " + esc(usN) + ". Tap to flip" : g.arrow === "them" ? "Possession arrow: " + esc(oppN) + ". Tap to flip" : "Set the possession arrow"}">${arrowFace(g)}</button></div>` +
        `<button class="gm-team them${them ? " on" : ""}" data-scside="them"><b>${g.them || 0}</b><span>${esc(oppN)}</span></button>` +
        `<button class="gm-icon" id="gm-menu" aria-label="More">&#8943;</button>` +
      `</header>` +
      `<div class="gm-rec">Recording for <b>${esc(them ? oppN : usN)}</b> &middot; fouls ${teamFouls(g, "us")}&ndash;${teamFouls(g, "them")}${locked ? " &middot; final" : ""}</div>` +
      `<section class="gm-court${them ? " dim" : ""}">` +
        `<div class="gm-h"><span>On the court</span>${courtNote ? `<em>${courtNote}</em>` : ""}</div>` +
        (on.length ? `<div class="gm-five">${slots.map(tile).join("")}</div>`
          : `<button class="gm-setfive" id="gm-setfive" ${dis}>Set the starting five</button>`) +
      `</section>` +
      (pre ? pregameHtml(g) :
      (S.armedPlay && !them ? `<button class="gm-armed" id="sc-playx">Next shot: ${esc(S.armedPlay)} &times;</button>` : "") +
      `<section class="gm-acts${shotLocOn() ? "" : " six"} w${wideLeft} p${phoneLeft}">` +
        shots.map(([k, m, a, b]) => `<button class="gm-btn ${m ? "make" : "miss"}" data-scshot="${k}" data-m="${m}" ${dis}><b>${a}</b><span>${b}</span></button>`).join("") +
        stats.map(([k, a, b]) => `<button class="gm-btn stat${k === "foul" || k === "to" ? " bad" : ""}" data-scstat="${k}" ${dis}><b>${a}</b>${b ? `<span>${b}</span>` : ""}</button>`).join("") +
      `</section>` +
      `<section class="gm-feed">` +
        `<div class="gm-rows">` + (feed.length ? feed.map((r) => { const t = logText(r); return `<button class="sc-row ${t.cls}" data-sclog="${r.src}:${r.d.id || ""}" ${dis}><span class="w">${esc(r.d && r.d.side === "them" && r.d.onum ? "#" + r.d.onum + " " + oppN : t.who)}</span><span class="x">${esc(t.what)}</span><span class="s">${r.us}-${r.them}</span></button>`; }).join("")
          : `<div class="sc-empty">Every tap shows up here with the score after it. Tap a row to fix it.</div>`) + `</div>` +
        `<div class="gm-fbtns">${flagged.length ? `<button class="gm-check" id="sc-check">Needs a name &middot; ${flagged.length}</button>` : ""}<button class="gm-undo" id="sc-undo" ${dis || (top ? "" : "disabled")}>${esc(undoLb)}</button></div>` +
      `</section>`) +
    `</div>`;
  host.querySelectorAll("[data-scside]").forEach((b) => b.onclick = () => { scSide = b.dataset.scside; renderScorer(); });
  $("gm-back").onclick = () => nav("games");
  $("gm-menu").onclick = scorerMenu;
  $("gm-per").onclick = () => chooseButtons("Quarter", "", PERIODS.map(([n, lb]) => [lb + (n === cur ? " (now)" : ""), String(n)]), (v) => { if (v) setPeriod(+v); });
  $("sc-arrow").onclick = tapArrow;
  if (pre) wirePregame(host); else $("sc-undo").onclick = () => undoLast();
  if ($("sc-playx")) $("sc-playx").onclick = () => armPlay("");
  if ($("sc-check")) $("sc-check").onclick = () => editLogRow(flagged[0]);
  if ($("gm-setfive")) $("gm-setfive").onclick = pickFive;
  host.querySelectorAll("[data-court]").forEach((b) => b.onclick = () => (b.dataset.court ? subOut(b.dataset.court) : putIn()));
  host.querySelectorAll("[data-sclog]").forEach((b) => b.onclick = () => { const [src, id] = b.dataset.sclog.split(":"); const r = logRows().find((x) => x.src === src && x.d.id === id); if (r) editLogRow(r); });
  host.querySelectorAll("[data-scshot]").forEach((b) => b.onclick = () => scorerShot(b.dataset.scshot, b.dataset.m === "1"));
  host.querySelectorAll("[data-scstat]").forEach((b) => b.onclick = () => scorerStat(b.dataset.scstat));
  setGameMode();
  clearInterval(scTimer);
}
/* the scorer screen fills the whole screen like an app: no site menu, no page around it */
function setGameMode() {
  document.body.classList.toggle("gamemode", S.gtab === "scorer" && !!S.game && !$("view-game").hidden);
}
const firstName = (n) => String(n || "").trim().split(/\s+/)[0] || "";
const initialsOf = (n) => String(n || "").trim().split(/\s+/).map((w) => w[0] || "").join("").slice(0, 2).toUpperCase();
/* everything that isn't a stat button, one tap away */
function scorerMenu() {
  const g = S.game, them = scSide === "them";
  const ddLabel = g.dd ? ddName(g) + ": " + (g.dd.nums.length === 1 ? "" : ddNames(g, (n) => "#" + n) + ", ") + "under " + g.dd.max : "Daily Double: who to hold under what";
  const items = (SF_HOST ? [] : [["10 Pack", "sc-tenpack"]].concat(ddCanEdit() ? [[ddLabel, "sc-dd"]] : []))
    .concat([["Halftime numbers", "sc-wars"], ["Their roster", "sc-opproster"]])
    .concat(them ? [] : [[playTagLabel(), "sc-play"]])
    .concat([["Save as PDF", "sc-pdf"], ["Box score", "go-board"], [SF_HOST ? "Hustle board" : "Attitude Board", "go-att"], ["Full log", "go-log"], ["Bench tools", "go-bench"], ["Minutes", "go-minutes"], ["My job: " + ((JOBS[myJob()] || JOBS.all).label), "go-job"]]);
  // End game is the FIRST button, in its own colour, for whoever is keeping the book (Adam, 12/23: managers
  // end it now). The list is longer than a phone screen, and at the bottom nobody would find it. It asks
  // "End this game?" before anything happens.
  const end = !S.share && g.status !== "final" && (S.role === "coach" || managersEndGames()) ? `<button class="btn block gm-end" id="sc-end">End game</button>` : "";
  modal(esc(usShort()) + " vs " + esc(g.opponent), `<div class="gm-menu">${end}${items.map(([lb, id]) => `<button class="btn plain block" id="${id}">${esc(lb)}</button>`).join("")}</div>`, []);
  const close = () => { $("modalmask").hidden = true; };
  const on = (id, fn) => { const b = document.getElementById(id); if (b) b.onclick = () => { close(); fn(); }; };
  on("sc-tenpack", openTenPack);
  on("sc-dd", openDailyDouble);
  on("sc-wars", openWars);
  on("sc-opproster", openOppRoster);
  on("sc-play", playTagButton);
  ["log", "bench", "minutes"].forEach((t) => on("go-" + t, () => setGtab(t)));
  on("go-board", () => { S.boardMode = "box"; setGtab("board"); });
  on("go-att", () => { S.boardMode = "att"; setGtab("board"); });
  on("go-job", () => chooseJob(true));
  on("sc-end", () => $("btn-finalize").click());
  on("sc-pdf", () => pdfMenu("game"));
}
/* subs from the scorer screen: one update for everyone who moves, a sub log row each */
function setCourt(changes, gc) {
  const g = S.game;
  if (!g || g.status === "final" || !Object.keys(changes).length) return;
  // board minutes: what the scoreboard clock says first (app.js subClock), then the sub
  if (gc === undefined && boardMinsOn()) { subClock(changes, (v) => setCourt(changes, v === undefined ? null : v)); return; }
  const u = settleUpdates(g);
  Object.entries(changes).forEach(([pid, on]) => { u["oncourt." + pid] = !!on; logLineup({ kind: "sub", pid, on: !!on, period: g.period || 1, ...(typeof gc === "number" ? { gc } : {}) }); });
  gref().update(u).catch(() => toast("Couldn't update"));
}
function subOut(pid) {
  const g = S.game;
  const bench = activePlayers().filter((p) => !(g.oncourt && g.oncourt[p.id])).sort(byNumber);
  const num = playerNum(pid);
  choosePlayer("In for " + (num != null ? "#" + num + " " : "") + shortName(playerName(pid)), (inPid) => {
    if (inPid === "__skip") return;
    if (inPid === "__out" || !inPid) { setCourt({ [pid]: false }); return; }
    setCourt({ [pid]: false, [inPid]: true });
  }, { pool: bench, poolLabel: "Bench", extras: [["Just take them out", "__out"], ["Cancel", "__skip"]] });
}
function putIn() {
  const g = S.game;
  const bench = activePlayers().filter((p) => !(g.oncourt && g.oncourt[p.id])).sort(byNumber);
  choosePlayer("Who's going in?", (pid) => { if (pid && pid !== "__skip") setCourt({ [pid]: true }); }, { pool: bench, poolLabel: "Bench", extras: [["Cancel", "__skip"]] });
}
/* the starting five: tap five, then Done */
function pickFive() {
  const host = $("chooser"), g = S.game;
  const ps = activePlayers().slice().sort(byNumber);
  const picked = new Set(ps.filter((p) => g.oncourt && g.oncourt[p.id]).map((p) => p.id));
  const draw = () => {
    host.innerHTML = `<div class="ch-top"><b>Starting five</b><button class="pk-x" id="ch-x">&times;</button></div>` +
      `<p class="ch-note">Tap the five who start. They go at the top of every player list so they're one tap away.</p>` +
      `<div class="ch-grid five-pick">${ps.map((p) => chTile(p, true, picked.has(p.id) ? " sel" : "")).join("")}</div>` +
      `<button class="ch-team ch-done" id="ch-done" ${picked.size ? "" : "disabled"}>Done${picked.size ? " · " + picked.size + " on the court" : ""}</button>`;
    host.hidden = false;
    host.querySelectorAll("[data-pid]").forEach((b) => b.onclick = () => { const id = b.dataset.pid; if (picked.has(id)) picked.delete(id); else picked.add(id); draw(); });
    $("ch-x").onclick = () => { host.hidden = true; };
    $("ch-done").onclick = () => {
      host.hidden = true;
      const cur = S.game;   // the game as it is now (another phone may have subbed meanwhile)
      if (!cur) return;
      const ch = {};
      ps.forEach((p) => { const now = !!(cur.oncourt && cur.oncourt[p.id]); if (picked.has(p.id) !== now) ch[p.id] = picked.has(p.id); });
      setCourt(ch);
    };
  };
  draw();
}
/* stat first, then the player (or their number), then the court when locations are on */
function scorerShot(k, made) {
  const g = S.game, side = scSide, label = k === "fg" ? (made ? "Made shot" : "Missed shot") : shotLabel(k, made);
  if (side === "us") {
    // only the five, big (choosePlayer's default with a five on); Someone else lists everyone
    choosePlayer(label + ", who?", (pid, o) => {
      if (pid === "__skip") return;
      if (k === "fg") locatedShot("us", made, pid || null, { ...(o || {}), team: !pid });
      else recordShot("us", k, made, pid || null, null, null, o);
    }, { extras: [["Didn't see who, check later", "__check"], ["Team, no name", ""], ["Cancel", "__skip"]] });
  } else {
    if (k === "fg") { locatedShot("them", made, null); return; } // court, then the number
    chooseOppNum(label, (n) => recordShot("them", k, made, null, null, n));
  }
}
/* a foul on us when nobody saw the number: team foul now, name it from the log later */
function teamFoulCheck() {
  logGameEvent("foul", { side: "us", check: true }, 1);
  toast("Team foul, flagged: name the player from the log");
}
/* a timeout from the scorer console, either team: 60 or 30 */
function scTimeout(side) {
  const g = S.game;
  modal(esc(side === "them" ? g.opponent : usShort()) + " timeout", `<div class="row" style="gap:8px"><button class="btn" id="ot-60">60 second</button><button class="btn" id="ot-30">30 second</button></div>`, []);
  document.getElementById("ot-60").onclick = () => { $("modalmask").hidden = true; useTimeout(side, "full", 1); };
  document.getElementById("ot-30").onclick = () => { $("modalmask").hidden = true; useTimeout(side, "short", 1); };
}
function scorerStat(k) {
  const g = S.game, side = scSide;
  if (k === "to") { turnover(side); return; }
  if (k === "timeout") { scTimeout(side); return; }
  if (side === "us" && ["dreb", "oreb", "stl", "blk", "defl", "fb", "bt"].includes(k) && crewOwns(k) && !scorerStat.past) {
    crewCheck(k, () => { scorerStat.past = true; try { scorerStat(k); } finally { scorerStat.past = false; } });
    return;
  }
  if (side === "us") {
    const titles = { dreb: "Defensive rebound, who?", oreb: "Offensive rebound, who?", ast: "Assist by", stl: "Steal by", blk: "Block by", defl: "Deflection by", fb: "Floor burn by", bt: "Backtap by", foul: "Foul on", sub: "Sub in or out" };
    choosePlayer(titles[k] || k, (pid, o) => {
      if (pid === "__skip") return;
      const check = !!(o && o.check);
      if (!pid && !check) return;
      if (k === "sub") { if (pid) toggleCourt(pid); return; }
      if (k === "foul") { if (pid) addPlayerFoul(pid, 1); else teamFoulCheck(); return; }
      recordBoxStat("us", k, pid, null, { check });
    }, { all: k === "sub", extras: k === "sub" ? [["Cancel", "__skip"]] : [["Didn't see who, check later", "__check"], ["Cancel", "__skip"]] });
  } else {
    const titles = { dreb: g.opponent + " defensive rebound", oreb: g.opponent + " offensive rebound", ast: g.opponent + " assist", stl: g.opponent + " steal", blk: g.opponent + " block", foul: g.opponent + " foul" };
    chooseOppNum(titles[k] || k, (n, o) => { if (k === "foul") { addOppFoul(n || "unk", 1); if (o && o.charge) afterCharge(n); } else recordBoxStat("them", k, null, n); },
      k === "foul" ? { charge: chargeOn() } : undefined);
  }
}
/* A charge (Adam, 11/27-28: "charge should be turnover ... for whoever did the charge", then "it
   can't ask for a charge every time there is a foul"). Their foul's number pad has a Charge button;
   a normal foul is the same taps as always. Charge + their number = their foul (recorded by the
   pad's caller) + their turnover on that number + who drew it: a Charges Taken play for our player.
   - nobody on Hustle: "Charge taken by" (our five, Someone else, Didn't see who)
   - a live Hustle phone logs who took it: no question, so a charge is never counted twice
   - that Hustle phone gone quiet: "Hustle crew has it" or pick our player
   Only for teams that turned it on (team.chargeQ). */
function chargeOn() { return !!(S.team && S.team.chargeQ && hustleDef("chgTaken")); }
function afterCharge(n) {
  const g = S.game;
  if (!g || g.status === "final" || !chargeOn()) return;
  const period = g.period || 1;   // the foul's quarter, even if the question is answered after the horn
  const onum = /^\d{1,2}$/.test(String(n == null ? "" : n)) ? String(n) : null;
  // their turnover, unless the scorer already put one on that number a moment ago (tapped Turnover first)
  const dup = S.lineup.some((l) => l.kind === "stat" && l.side === "them" && l.stat === "to" && (l.onum || null) === onum && Date.now() - (l.ts || 0) < 60000);
  let toEntry = null;
  if (dup) toast("Their turnover was already in");
  else {
    recordBoxStat("them", "to", null, onum, { period });
    toEntry = S.undoStack[S.undoStack.length - 1] || null;
    S.chargeTO = { onum, at: Date.now() };   // a Turnover tap on the same number right after asks first (box.js turnover)
  }
  const take = (p) => {
    if (!p || p === "__skip") return;
    recordBoxStat("us", "chgTaken", p, null, { period });
    // one Undo takes back the charge and its turnover together
    const st = S.undoStack;
    if (toEntry && st.length >= 2 && st[st.length - 2] === toEntry) { const chg = st.pop(); st.pop(); st.push(Object.assign({}, chg, { with: toEntry })); refreshLastEvent(); }
  };
  const pick = () => choosePlayer("Charge taken by", take, { extras: [["Didn't see who", "__skip"]] });
  if (myJob() === "hustle" || !crewOwns("chgTaken")) { pick(); return; }
  if (!crewQuiet()) { toast("Charge: their turnover is in. " + crewNames() + " logs who took it"); return; }
  chooseButtons("Who took the charge?", crewNames() + (hustleCrew().length > 1 ? " log" : " logs") + " our charges" + crewQuiet() + ".",
    [["Hustle crew has it", ""], ["Pick our player", "pick"]], (v) => { if (v === "pick") pick(); });
}

/* ================================================================
   HALFTIME NUMBERS: the three numbers the staff puts on the board at the
   half, full screen and huge. Three War (made 3s, ours vs theirs), Free
   Throw War (made free throws, ours vs theirs), Assists and Turnovers.
   It is a mode of the coach sheet overlay ("wars"), so it redraws live
   on every tap from the scorer.
================================================================ */
let warScope = "1H"; // "Q1".."Q4" | "1H" | "2H" | "OT" | "G"
let warRows = 6;     // names listed under each side; fewer when more cards share the screen
function openWars() {
  const g = S.game, p = (g && g.period) || 1;
  // at the half the scorer may already have moved to the 3rd quarter: until a 3rd quarter play is in,
  // it still opens on the 1st half
  const q3 = S.lineup.some((l) => (l.period || 1) === 3 && ["shot", "stat", "foul"].includes(l.kind)) || S.events.some((e) => (e.period || 1) === 3);
  warScope = g && g.status !== "final" && (p <= 2 || (p === 3 && !q3)) ? "1H" : "G";
  openCoachSheet("wars");
}
/* same halves as the Board tab: 1st = Q1 and Q2, 2nd = Q3 and Q4, overtime on its own */
function warIn(p) {
  p = p || 1;
  if (warScope === "G") return true;
  if (warScope === "1H") return p <= 2;
  if (warScope === "2H") return p === 3 || p === 4;
  if (warScope === "OT") return p >= 5;
  return p === +warScope.slice(1); // "Q3"
}
function warDocs() { return S.lineup.filter((l) => warIn(l.period)); }
function warEvents() { return S.events.filter((e) => warIn(e.period)); }
/* a per game goal cut down to the stretch on screen; no goals in overtime */
function warGoal(perGame) {
  if (!perGame || warScope === "OT") return null;
  return warScope === "G" ? perGame : Math.ceil(perGame / (warScope[0] === "Q" ? 4 : 2));
}
const warSpan = () => (warScope === "G" ? "a game" : warScope[0] === "Q" ? "a quarter" : "a half");
function warShots(docs, side, shot) {
  const by = {};
  let m = 0, a = 0;
  docs.forEach((l) => {
    if (l.kind !== "shot" || l.side !== side || l.shot !== shot) return;
    a++; if (l.made) m++;
    const k = side === "us" ? (l.pid || "") : (l.onum || "");
    const r = (by[k] = by[k] || { k, m: 0, a: 0 });
    r.a++; if (l.made) r.m++;
  });
  return { m, a, rows: Object.values(by).sort((x, y) => y.m - x.m || y.a - x.a) };
}
function warStat(docs, side, stat) {
  const stats = [].concat(stat);
  const by = {};
  let n = 0;
  docs.forEach((l) => {
    if (l.kind !== "stat" || l.side !== side || !stats.includes(l.stat)) return;
    n++;
    const k = side === "us" ? (l.pid || "") : (l.onum || "");
    by[k] = (by[k] || 0) + 1;
  });
  return { n, rows: Object.entries(by).map(([k, c]) => ({ k, c })).sort((a, b) => b.c - a.c) };
}
function warName(side, k) {
  if (side !== "us") return k ? oppTag(k) : "No number";
  if (!k) return "Not named";
  const p = S.players.find((x) => x.id === k);
  if (!p) return "Removed player";
  return (p.num !== "" && p.num != null ? "#" + p.num + " " : "") + shortName(p.name);
}
const warPct = (m, a) => (a ? Math.round((100 * m) / a) + "%" : "–");
function warVerdict(d, unit) {
  if (!d) return `<div class="wr-verdict">Even</div>`;
  return `<div class="wr-verdict ${d > 0 ? "up" : "down"}">${d > 0 ? "Up" : "Down"} ${Math.abs(d)}${unit ? ` <small>${esc(unit(Math.abs(d)))}</small>` : ""}</div>`;
}
/* where fewer is better (turnovers, fouls): d = theirs minus ours */
function warFewer(d) {
  if (!d) return `<div class="wr-verdict">Even</div>`;
  return `<div class="wr-verdict ${d > 0 ? "up" : "down"}">${Math.abs(d)} ${d > 0 ? "fewer" : "more"} <small>than them</small></div>`;
}
const warList = (rows, none) => rows.length
  ? rows.slice(0, warRows).map(([name, val]) => `<p><em>${esc(name)}</em><b>${esc(String(val))}</b></p>`).join("")
  : `<p class="none">${esc(none || "None yet")}</p>`;
/* two big numbers side by side, a verdict, and who did it */
function warDuel(title, a, b, verdict, cls) {
  return `<section class="wr-card"><h2>${esc(title)}</h2>` +
    `<div class="wr-nums${cls ? " " + cls : ""}">` +
      `<div class="us"><span>${esc(a.label)}</span><b>${esc(String(a.n))}</b><em${a.subCls ? ` class="${a.subCls}"` : ""}>${esc(a.sub || "")}</em></div>` +
      `<i>${esc(a.mid || "vs")}</i>` +
      `<div class="${b.ours ? "us" : "them"}"><span>${esc(b.label)}</span><b>${esc(String(b.n))}</b><em${b.subCls ? ` class="${b.subCls}"` : ""}>${esc(b.sub || "")}</em></div>` +
    `</div>` + verdict +
    `<div class="wr-who"><div><span>${esc(a.whoLabel || a.label)}</span>${warList(a.rows || [], a.none)}</div><div><span>${esc(b.whoLabel || b.label)}</span>${warList(b.rows || [], b.none)}</div></div>` +
    (a.foot ? `<div class="wr-opp">${a.foot}</div>` : "") +
  `</section>`;
}
function warShotCard(title, docs, shot, usN, oppN) {
  const us = warShots(docs, "us", shot), th = warShots(docs, "them", shot);
  const unit = shot === "3" ? (n) => "· " + (n * 3) + " points" : (n) => "· " + n + (n === 1 ? " point" : " points");
  const side = (s, r, label) => ({ label, n: r.m, sub: `${r.m} of ${r.a} · ${warPct(r.m, r.a)}`, rows: r.rows.map((x) => [warName(s, x.k), `${x.m} of ${x.a}`]), none: "None tried" });
  return warDuel(title, side("us", us, usN), side("them", th, oppN), warVerdict(us.m - th.m, unit));
}
function warAstCard(docs, usN, oppN) {
  const ast = warStat(docs, "us", "ast"), to = warStat(docs, "us", "to");
  const oAst = warStat(docs, "them", "ast"), oTo = warStat(docs, "them", "to");
  const nums = (S.team && S.team.nums) || {};
  const astBar = warGoal(nums.ast), toBar = warGoal(nums.to), span = warSpan();
  const ratio = (a, t) => (t ? (a / t).toFixed(1) : a ? a + ".0" : "0.0");
  const d = ast.n - to.n;
  // a turnover with no player on it is a team turnover (5 seconds, shot clock), not a missing name
  const rows = (r, blank) => r.rows.map((x) => [x.k ? warName("us", x.k) : blank, x.c]);
  return warDuel("Assists and Turnovers",
    { label: "Assists", mid: "to", n: ast.n, rows: rows(ast, "Not named"),
      sub: astBar ? `Goal ${astBar} ${span}${ast.n >= astBar ? ", hit it" : ""}` : warScope === "OT" ? "in overtime" : "", subCls: astBar && ast.n >= astBar ? "ok" : "",
      foot: `<span>${esc(oppN)}</span> ${oAst.n} assists · ${oTo.n} turnovers · ${ratio(oAst.n, oTo.n)} per turnover` },
    { label: "Turnovers", ours: true, n: to.n, rows: rows(to, "Team"),
      sub: toBar ? `${toBar} or fewer ${span}${to.n > toBar ? ", over" : ""}` : warScope === "OT" ? "in overtime" : "", subCls: toBar ? (to.n > toBar ? "bad" : "ok") : "" },
    `<div class="wr-verdict ${d > 0 ? "up" : d < 0 ? "down" : ""}">${ratio(ast.n, to.n)} <small>assists per turnover</small></div>`);
}
/* one big number and who did it (Our Assists, Daily Double): same look as a duel, one column */
function warSolo(title, a, verdict) {
  return `<section class="wr-card"><h2>${esc(title)}</h2>` +
    `<div class="wr-nums solo"><div class="${a.them ? "them" : "us"}"><span>${esc(a.label)}</span><b>${esc(String(a.n))}</b><em${a.subCls ? ` class="${a.subCls}"` : ""}>${esc(a.sub || "")}</em></div></div>` +
    verdict +
    `<div class="wr-who solo"><div><span>${esc(a.whoLabel || "")}</span>${warList(a.rows || [], a.none)}</div></div>` +
    (a.foot ? `<div class="wr-opp">${a.foot}</div>` : "") +
  `</section>`;
}
/* our assists only (Adam 12/4: "ONLY our assists"), against the assist goal cut to the stretch on screen */
function warAstUsCard(docs) {
  const r = warStat(docs, "us", "ast"), goal = warGoal(((S.team && S.team.nums) || {}).ast), span = warSpan();
  const verdict = goal
    ? `<div class="wr-verdict ${r.n >= goal ? "up" : ""}">${r.n >= goal ? "Goal hit" : `${goal - r.n} <small>to the goal</small>`}</div>`
    : `<div class="wr-verdict">${r.rows.length} <small>${r.rows.length === 1 ? "player" : "players"} with an assist</small></div>`;
  return warSolo("Our Assists", { label: usShort(), n: r.n, whoLabel: "Who",
    sub: goal ? `Goal ${goal} ${span}` : warScope === "OT" ? "in overtime" : "", subCls: goal && r.n >= goal ? "ok" : "",
    rows: r.rows.map((x) => [x.k ? warName("us", x.k) : "Not named", x.c]), none: "None yet" }, verdict);
}
/* the Daily Double at a break: their picked players' points so far this game against the number (it's a
   whole game number, so it never shrinks to the half) */
function warDdCard() {
  const g = S.game;
  if (!g.dd) return warSolo("Daily Double", { label: "Not picked", n: "–", sub: "", rows: [], none: "Pick their best players from the scorer's menu" }, "");
  const r = ddPoints(g), max = g.dd.max, nums = g.dd.nums || [];
  const by = nums.map((n) => [oppTag(n) || "#" + n, r.by[n] || 0]).concat(Object.entries(r.by).filter(([n]) => !nums.includes(n)).map(([n, v]) => [oppTag(n), v]));
  const over = r.pts >= max;
  const verdict = `<div class="wr-verdict ${over ? "down" : "up"}">${over ? `Over <small>the number</small>` : `${max - r.pts} <small>under the number</small>`}</div>`;
  const foot = r.typed ? "Typed in by a coach" : r.open ? `${r.open} of their ${r.open === 1 ? "baskets has" : "baskets have"} no number yet. Add it on the Log tab so it counts.` : "";
  return warSolo(ddName(g), { label: ddNames(g, (n) => "#" + n), n: r.pts, them: true, sub: `Hold ${nums.length === 1 ? "him" : "them"} under ${max} this game`,
    subCls: over ? "bad" : "ok", whoLabel: "Their points", rows: r.typed ? [] : by, none: r.typed ? "" : "None yet", foot: esc(foot) }, verdict);
}
/* our rebounds are hustle plays when the team charts them, box stats when it doesn't: count both */
function warRebCard(docs, evs, usN, oppN) {
  const ours = { o: 0, d: 0, by: {} };
  evs.forEach((e) => { if (e.stat === "oreb" || e.stat === "dreb") { ours[e.stat === "oreb" ? "o" : "d"]++; ours.by[e.pid] = (ours.by[e.pid] || 0) + 1; } });
  docs.forEach((l) => { if (l.kind === "stat" && l.side === "us" && ["oreb", "dreb", "reb"].includes(l.stat)) { ours[l.stat === "oreb" ? "o" : "d"]++; ours.by[l.pid || ""] = (ours.by[l.pid || ""] || 0) + 1; } });
  const thO = warStat(docs, "them", "oreb"), thAll = warStat(docs, "them", ["oreb", "dreb", "reb"]);
  const usT = ours.o + ours.d;
  return warDuel("Rebound War",
    { label: usN, n: usT, sub: `${ours.o} off · ${ours.d} def`, rows: Object.entries(ours.by).sort((a, b) => b[1] - a[1]).map(([k, c]) => [k ? warName("us", k) : "Team", c]) },
    { label: oppN, n: thAll.n, sub: `${thO.n} off · ${thAll.n - thO.n} def`, rows: thAll.rows.map((x) => [warName("them", x.k), x.c]) },
    warVerdict(usT - thAll.n));
}
/* assists, ours against theirs (Adam, 11/27: halftime = rebounds, assists, turnovers, each ours vs theirs) */
function warAstWarCard(docs, usN, oppN) {
  const us = warStat(docs, "us", "ast"), th = warStat(docs, "them", "ast");
  return warDuel("Assist War",
    { label: usN, n: us.n, sub: "ours", rows: us.rows.map((x) => [x.k ? warName("us", x.k) : "Not named", x.c]) },
    { label: oppN, n: th.n, sub: "theirs", rows: th.rows.map((x) => [warName("them", x.k), x.c]) },
    warVerdict(us.n - th.n));
}
function warToCard(docs, usN, oppN) {
  const us = warStat(docs, "us", "to"), th = warStat(docs, "them", "to");
  return warDuel("Turnover War",
    { label: usN, n: us.n, sub: "ours", rows: us.rows.map((x) => [x.k ? warName("us", x.k) : "Team", x.c]) },
    { label: oppN, n: th.n, sub: "theirs", rows: th.rows.map((x) => [warName("them", x.k), x.c]) },
    warFewer(th.n - us.n));
}
function warFgCard(docs, usN, oppN) {
  const side = (s, label) => {
    const two = warShots(docs, s, "2"), three = warShots(docs, s, "3"), by = {};
    [...two.rows, ...three.rows].forEach((r) => { const x = (by[r.k] = by[r.k] || { k: r.k, m: 0, a: 0 }); x.m += r.m; x.a += r.a; });
    const m = two.m + three.m, a = two.a + three.a;
    return { m, a, label, n: warPct(m, a), sub: `${m} of ${a}`, none: "No shots", rows: Object.values(by).sort((x, y) => y.m - x.m || y.a - x.a).map((x) => [warName(s, x.k), `${x.m} of ${x.a}`]) };
  };
  const us = side("us", usN), th = side("them", oppN);
  const d = us.a && th.a ? Math.round((100 * us.m) / us.a) - Math.round((100 * th.m) / th.a) : 0;
  return warDuel("Shooting", us, th, warVerdict(d, (n) => (n === 1 ? "point of FG%" : "points of FG%")), "pct");
}
function warPtsCard(docs, usN, oppN) {
  const side = (s, label) => {
    const by = {};
    let n = 0;
    docs.forEach((l) => { if (l.kind === "shot" && l.side === s && l.made) { const v = SHOT_PTS[l.shot] || 0; n += v; const k = s === "us" ? (l.pid || "") : (l.onum || ""); by[k] = (by[k] || 0) + v; } });
    return { label, n, sub: "points", none: "No points", rows: Object.entries(by).sort((a, b) => b[1] - a[1]).map(([k, v]) => [warName(s, k), v]) };
  };
  const us = side("us", usN), th = side("them", oppN);
  return warDuel("Points", us, th, warVerdict(us.n - th.n));
}
function warHustleCard(evs) {
  const g = S.game, defs = statDefs(), byP = {}, byS = {};
  evs.forEach((e) => { byP[e.pid] = (byP[e.pid] || 0) + playPts(e.stat); byS[e.stat] = (byS[e.stat] || 0) + 1; });   // players: weighted total; by play: plain counts
  const n = evPts(evs);
  const goal = warGoal(g.goal || (S.team && S.team.goal));
  const top = Object.entries(byS).sort((a, b) => b[1] - a[1])[0];
  const topDef = top && defs.find((d) => d.key === top[0]);
  return warDuel(SF_HOST ? "Hustle plays" : "Energy",
    { label: "Team plays", mid: goal ? "of" : "·", n, whoLabel: "Players", foot: ptsNote() ? esc(ptsNote()) : "",
      sub: goal ? (n >= goal ? "Goal hit" : `${goal - n} to go`) : "", subCls: goal && n >= goal ? "ok" : "",
      rows: Object.entries(byP).sort((a, b) => b[1] - a[1]).map(([k, c]) => [warName("us", k), c]) },
    { label: goal ? "Goal" : "Most", ours: true, n: goal || (top ? top[1] : 0), whoLabel: "By play",
      sub: goal ? warSpan() : topDef ? topDef.label : "",
      rows: defs.filter((d) => byS[d.key]).sort((a, b) => byS[b.key] - byS[a.key]).map((d) => [d.label, byS[d.key]]) },
    goal ? `<div class="wr-verdict ${n >= goal ? "up" : ""}">${Math.round((100 * n) / goal)}% <small>of the goal</small></div>`
         : `<div class="wr-verdict">${Object.keys(byP).length} <small>${Object.keys(byP).length === 1 ? "player" : "players"} on the board</small></div>`);
}
function warFoulCard(docs, usN, oppN) {
  const side = (s, label) => {
    const by = {};
    let n = 0;
    docs.forEach((l) => { if (l.kind === "foul" && l.side === s) { n++; const k = s === "us" ? (l.pid || "") : (l.onum || ""); by[k] = (by[k] || 0) + 1; } });
    return { label, n, sub: "team fouls", none: "None", rows: Object.entries(by).sort((a, b) => b[1] - a[1]).map(([k, c]) => [warName(s, k), c]) };
  };
  const us = side("us", usN), th = side("them", oppN);
  return warDuel("Fouls", us, th, warFewer(th.n - us.n));
}
const WAR_TITLES = { "1H": "Halftime numbers", "2H": "2nd half numbers", OT: "Overtime numbers", G: "Game numbers", Q1: "1st quarter numbers", Q2: "2nd quarter numbers", Q3: "3rd quarter numbers", Q4: "4th quarter numbers" };
function renderWars() {
  const g = S.game, host = $("coachsheet");
  if (!g || !host) return;
  const usN = usShort(), oppN = g.opponent || "Them";
  const hasOT = (g.period || 1) >= 5 || S.lineup.some((l) => (l.period || 1) >= 5);
  if (warScope === "OT" && !hasOT) warScope = "G";
  const docs = warDocs(), evs = warEvents();
  const scopes = [["Q1", "Q1"], ["Q2", "Q2"], ["1H", "1st half"], ["Q3", "Q3"], ["Q4", "Q4"], ["2H", "2nd half"]].concat(hasOT ? [["OT", "Overtime"]] : [], [["G", "Whole game"]]);
  // the coach picks which numbers show at a break (quarters, halves, overtime) and which for the whole game
  const want = warScope === "G" ? "g" : "b";
  const picked = ((S.team && S.team.nums && S.team.nums.cards) || {});
  const keys = NUM_CARDS.map(([k]) => k).filter((k) => (picked[k] || "").includes(want));
  warRows = keys.length <= 3 ? 6 : keys.length === 4 ? 3 : 2; // with 5 or more the names only show on phones
  const build = {
    three: () => warShotCard("Three War", docs, "3", usN, oppN),
    ft: () => warShotCard("Free Throw War", docs, "ft", usN, oppN),
    astto: () => warAstCard(docs, usN, oppN),
    reb: () => warRebCard(docs, evs, usN, oppN),
    astus: () => warAstUsCard(docs),
    dd: () => warDdCard(),
    ast: () => warAstWarCard(docs, usN, oppN),
    to: () => warToCard(docs, usN, oppN),
    fg: () => warFgCard(docs, usN, oppN),
    pts: () => warPtsCard(docs, usN, oppN),
    hustle: () => warHustleCard(evs),
    fouls: () => warFoulCard(docs, usN, oppN)
  };
  const any = docs.some((l) => l.kind === "shot" || l.kind === "stat" || l.kind === "foul") || evs.length > 0;
  const where = warScope === "G" ? "this game" : warScope === "OT" ? "overtime" : warScope[0] === "Q" ? "this quarter" : "this half";
  host.innerHTML =
    `<button class="bv-x" id="cs-x" aria-label="Close">&times;</button>` +
    `<div class="wr-screen"><div class="wr-head">${S.team.logo ? `<img src="${S.team.logo}" alt="">` : ""}` +
      `<div class="cs-title"><span>${WAR_TITLES[warScope] || "Game numbers"}</span>` +
      `<b>${esc(usN)} ${g.us || 0} <i>·</i> ${esc(oppN)} ${g.them || 0}</b></div>` +
      `<div class="wr-scope">${scopes.map(([k, lb]) => `<button class="${warScope === k ? "on" : ""}" data-wscope="${k}">${lb}</button>`).join("")}</div>` +
    `</div>` +
    (keys.length
      ? `<div class="wr-grid${keys.length > 4 ? " many" : ""}${keys.length > 6 ? " lots" : ""}" data-n="${keys.length}">${keys.map((k) => build[k]()).join("")}</div>`
      : `<p class="wr-note">No numbers are picked for ${want === "g" ? "the whole game" : "breaks"}. A coach can choose them in Settings, under Halftime and game numbers.</p>`) +
    (any || !keys.length ? "" : `<p class="wr-note">Nothing logged for ${where} yet. These numbers fill in from the Scorer and Hustle screens, for both teams.</p>`) +
    `<div class="wr-foot"><button class="btn ghost" id="wr-half">Full halftime sheet</button>${SF_HOST ? "" : `<button class="btn ghost" id="wr-tp">10 Pack</button>`}<button class="btn" id="wr-close">Close</button></div></div>`;
  $("cs-x").onclick = closeCoachSheet;
  $("wr-close").onclick = closeCoachSheet;
  $("wr-half").onclick = () => { csMode = "half"; renderCoachSheet(); };
  if ($("wr-tp")) $("wr-tp").onclick = () => { csMode = "tenpack"; renderCoachSheet(); };
  host.querySelectorAll("[data-wscope]").forEach((b) => b.onclick = () => { warScope = b.dataset.wscope; renderWars(); });
  // on a phone the row of views scrolls sideways: keep the one that's showing in sight
  const sc = host.querySelector(".wr-scope"), on = sc && sc.querySelector(".on");
  if (sc && on && sc.scrollWidth > sc.clientWidth) sc.scrollLeft = Math.max(0, on.offsetLeft - sc.offsetLeft - (sc.clientWidth - on.offsetWidth) / 2);
}

/* ================================================================
   THEIR ROSTER: names for the other team's jersey numbers, kept per
   opponent at teams/{t}/opponents/{key} so it's already there the next
   time you play them. Pasted from MaxPreps or typed, one player per line.
   Family share links never read it (other schools' kids), so they keep
   showing numbers only.
================================================================ */
const oppKey = (name) => String(name || "").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "opponent";
let oppSubKey = null;
function cleanOppPlayers(p) {
  const out = {};
  if (p && typeof p === "object") Object.entries(p).forEach(([n, nm]) => {
    if (/^\d{1,2}$/.test(n) && typeof nm === "string" && nm.trim()) out[n] = nm.trim().slice(0, 40);
  });
  return out;
}
/* follow the roster for this game's opponent (called on every game snapshot; only re-listens when
   the team or the opponent's name changes) */
function watchOppRoster() {
  const g = S.game;
  const key = g && !S.share && S.teamId ? S.teamId + "/" + oppKey(g.opponent) : null;
  if (key === oppSubKey) return;
  if (S.unsub.opp) { S.unsub.opp(); S.unsub.opp = null; }
  oppSubKey = key;
  S.oppRoster = {};
  if (!key) return;
  S.unsub.opp = db.doc("teams/" + S.teamId + "/opponents/" + oppKey(g.opponent)).onSnapshot((snap) => {
    S.oppRoster = cleanOppPlayers(snap.exists && snap.data() ? snap.data().players : null);
    renderGame();
  }, () => {});
}
function resetOppRoster() {
  if (S.unsub.opp) { S.unsub.opp(); S.unsub.opp = null; }
  oppSubKey = null;
  S.oppRoster = {};
}
const NAME_SUFFIX = /^(jr|sr|ii|iii|iv)\.?$/i;
/* "Jordan Smith Jr." -> "Smith": what a bench says out loud */
function oppLast(n) {
  const full = n && S.oppRoster && S.oppRoster[String(n)];
  if (!full) return "";
  const parts = full.split(/\s+/).filter(Boolean);
  while (parts.length > 1 && NAME_SUFFIX.test(parts[parts.length - 1])) parts.pop();
  return parts[parts.length - 1] || "";
}
const oppTag = (n) => (n ? "#" + n + (oppLast(n) ? " " + oppLast(n) : "") : "");

/* Reads a pasted roster. Two shapes both work:
   - one player per line: "4 Jordan Smith", "Jordan Smith #4", "Smith, Jordan 4", "4. Jordan Smith";
   - a table copied from MaxPreps, which arrives as SEVERAL lines per player:
       "2"  /  "Jordan Smith"  /  "Claimed profile"  /  "So.  SG  6'1\"  175 lbs"
     so a line that is only a number waits for the name on the next line (and the other way round).
   Grade, position, height, weight and site labels are dropped. */
const OPP_HARD = /^(player|name|no|num|number|grade|gr|class|yr|year|position|pos|height|ht|weight|wt|lbs?|kg|claimed|profile|freshman|sophomore|junior|senior|fr|jr|sr|pg|sg|sf|pf|ath)$/i;
const OPP_SOFT = /^(so|g|f|c|wing|post|guard|forward|center)$/i; // a class or position, but also real surnames (So, Post, Wing, Guard)
function oppLineParts(raw) {
  let line = String(raw || "").replace(/[\t;|]+/g, " ").trim();
  let num = null;
  const m = line.match(/(?:^|\s)#?(\d{1,2})[.)]?(?=\s|$)/);
  if (m) { num = m[1]; line = (line.slice(0, m.index) + " " + line.slice(m.index + m[0].length)).trim(); }
  const words = [];
  let swap = false;
  for (const tok of line.split(/\s+/)) {
    const comma = /,$/.test(tok);
    const w = tok.replace(/^["'(#]+|["'),.]+$/g, "");
    if (!w) continue;
    const parts = w.split("/");
    // never part of a name: numbers, dashes, labels, class years, "PG/SG"
    const hard = /\d/.test(w) || !/[a-z]/i.test(w) || OPP_HARD.test(w) || (parts.length > 1 && parts.every((x) => OPP_HARD.test(x) || OPP_SOFT.test(x)));
    // could be a class or position, could be a surname: only a surname when it follows a first name
    const soft = !hard && OPP_SOFT.test(w);
    if (hard || (soft && (words.length === 0 || words.length >= 2))) {
      if (words.length) break;   // the name is over: what follows is grade, position, height, weight
      continue;                  // junk before any name (a header cell, a stray label)
    }
    words.push(w);
    if (comma && words.length === 1) swap = true; // "Smith, Jordan"
  }
  if (swap && words.length >= 2) words.push(words.shift());
  return { num, name: words.join(" ").slice(0, 40) };
}
function parseOppRoster(text) {
  const players = {};
  let skipped = 0, waitNum = null, waitName = null;
  String(text || "").split(/\r?\n/).forEach((raw) => {
    if (!raw.trim()) return;
    const { num, name } = oppLineParts(raw);
    if (num != null && name) { if (waitNum != null) skipped++; if (waitName) skipped++; waitNum = waitName = null; players[num] = name; }
    else if (num != null) {
      if (waitName) { players[num] = waitName; waitName = null; }
      else { if (waitNum != null) skipped++; waitNum = num; }
    } else if (name) {
      if (waitNum != null) { players[waitNum] = name; waitNum = null; }
      else { if (waitName) skipped++; waitName = name; }
    }
    // a line with neither (grade/position/height row, "Claimed profile", the header) is just dropped
  });
  if (waitNum != null) skipped++;
  if (waitName) skipped++;
  return { players, skipped };
}
function openOppRoster() {
  const g = S.game;
  if (!g || S.share) return;
  const cur = S.oppRoster || {};
  const lines = Object.keys(cur).sort((a, b) => +a - +b || a.localeCompare(b)).map((n) => n + " " + cur[n]).join("\n");
  modal(esc(g.opponent) + " roster",
    `<p class="muted" style="margin:0 0 8px">One player per line with the jersey number, like "4 Jordan Smith". Copying the roster table from MaxPreps works too: grade, position, height and weight are dropped. Check the count under the box before you save. Saved for every game against ${esc(g.opponent)}.</p>` +
    `<textarea id="m-opproster" rows="12" placeholder="4 Jordan Smith\n11 Chris Allen\n23 Malik Brown" style="width:100%;border:1.5px solid var(--line);border-radius:8px;padding:10px;font-family:var(--font-b);font-size:15px"></textarea>` +
    `<p class="muted" id="m-oppcount" style="margin:6px 0 0"></p>`,
    [{ label: "Save roster", cb: async () => {
      const r = parseOppRoster($("m-opproster").value);
      const n = Object.keys(r.players).length;
      if (n > 60) { toast("That's more than 60 players. Paste one team at a time."); return false; }
      await db.doc("teams/" + S.teamId + "/opponents/" + oppKey(g.opponent)).set({ name: strOf(g.opponent, 80), players: r.players, at: Date.now() });
      toast(n ? `${n} ${n === 1 ? "player" : "players"} saved` + (r.skipped ? `, ${r.skipped} ${r.skipped === 1 ? "entry" : "entries"} without a number or a name skipped` : "") : "Their roster is cleared");
    } }]);
  const ta = $("m-opproster");
  ta.value = lines;
  const count = () => {
    const r = parseOppRoster(ta.value), n = Object.keys(r.players).length;
    const shown = Object.keys(r.players).sort((a, b) => +a - +b || a.localeCompare(b)).map((k) => "#" + k + " " + r.players[k]);
    $("m-oppcount").textContent = (n ? `${n} ${n === 1 ? "player" : "players"}` : "No players yet") + (r.skipped ? ` · ${r.skipped} ${r.skipped === 1 ? "entry has" : "entries have"} no number or no name and will be skipped` : "");
    $("m-oppcount").textContent += n ? ". Read as: " + shown.join(", ") : "";
  };
  ta.oninput = count;
  count();
  setTimeout(() => ta.focus(), 60);
}


/* ---------------- Save as PDF (Adam, 11/28: "make that an option when I want to export as pdf directly
   after a game in scorer app"): the box score Clean and with the shot chart, the attitude board as a
   podium and as where it comes from, for one game; the last two for the season too. Drawn by
   js/exportart.js, one page each, or all of a game's in one PDF. ---------------- */
const schoolName = () => { const n = String((S.team && S.team.name) || "").trim(); return n.replace(/\s+\S+$/, "") || n; };
const ourShots = () => S.lineup.filter((l) => l.kind === "shot" && l.side === "us" && l.shot !== "ft" && l.x != null);
function playerBits(pid, name) {
  const p = String(name || "").trim().split(/\s+/);
  return { num: playerNum(pid) ?? "", name, first: p[0] || "", last: p.slice(1).join(" "), short: shortName(name) };
}
function gameFacts(g) {
  const r = resultOf(g);
  return [(g.loc === "away" ? "AT " : "VS ") + String(g.opponent || "").toUpperCase(), ExportArt.dateL(g.date), (r ? r + " " : "") + (g.us || 0) + "-" + (g.them || 0)];
}
function gameBoxData() {
  const g = S.game, P = boxParts(), st = startersOf(S.lineup);
  const hus = {}, all = {};
  S.events.forEach((e) => { (hus[e.pid] = hus[e.pid] || {})[e.stat] = (hus[e.pid][e.stat] || 0) + 1; all[e.stat] = (all[e.stat] || 0) + 1; });
  // a player whose only plays were hustle plays (a charge taken, a floor burn) still gets a row, for his ATT
  const pm = plusMinus(S.lineup).players;
  const keys = P.rows.filter((r) => r.key !== "team").map((r) => r.key).concat(Object.keys(hus).filter((pid) => !P.rows.some((r) => r.key === pid)));
  // minutes played (Adam, 12/7: "add in box score minutes played"), the same whole minutes as the Board tab
  const rows = keys.map((pid) => { const r = P.rows.find((x) => x.key === pid) || { key: pid, t: emptyLine(), pm: pm[pid], min: displayMinutes(g, pid) }; return Object.assign(playerBits(pid, playerName(pid)), { key: pid, t: r.t, pm: r.pm, min: r.min, minTxt: minsOff(g) ? "" : boxMin(r.min), starter: st.has(pid), att: ptsOf(hus[pid] || {}) }); })
    .sort((a, b) => b.t.pts - a.t.pts || b.t.reb - a.t.reb || b.att - a.att);
  return {
    team: S.team.name, school: schoolName(), short: usShort(), opp: g.opponent || "Opponent", us: g.us || 0, them: g.them || 0, fb: boxFb(),
    date: g.date, type: g.type, loc: g.loc, word: HUS.toUpperCase(),
    rows, anyMin: !minsOff(g) && rows.some((r) => r.min > 0), starters: st.size === 5 ? 5 : 0, usTot: P.usTot, themTot: P.themTot,
    oppRows: P.oppRows.filter((r) => r.onum).map((r) => ({ label: r.plain, t: r.t })),
    quarters: periodScores(S.lineup), teamAtt: ptsOf(all), shots: ourShots(), zones: zoneStats(ourShots())
  };
}
function attDefs() { return statDefs().map((d) => ({ key: d.key, label: d.label, abbr: d.abbr, pts: playPts(d.key) })); }
function gameAttData() {
  const g = S.game;
  const list = boardRows(g).rows.filter((r) => r.sum > 0).sort((a, b) => b.sum - a.sum || a.name.localeCompare(b.name));
  const anyMin = !minsOff(g) && list.some((r) => r.min > 0);
  return {
    team: S.team.name, word: HUS.toUpperCase(), leadLabel: "GAME LEADERS", isGame: true, factsList: gameFacts(g), defs: attDefs(), note: ptsNote(), anyMin,
    // a tie shares the place: two players on 16 are both 1st
    rows: list.map((r) => Object.assign(playerBits(r.pid, r.name), { rank: 1 + list.filter((o) => o.sum > r.sum).length, games: 1, t: r.t, sum: r.sum, min: r.min, apm: anyMin ? r.apm : null, qual: true }))
  };
}
/* every player who got in, for the "every player" picture (Adam, 12/4): the board as the app shows it,
   every stat, the total, minutes and attitude per minute, ranked by per minute when minutes were kept
   (by the total when not), the team line, the energy against the goal and who didn't play */
function gameTeamData() {
  const g = S.game, A = gameAttData(), B = boardRows(g), st = startersOf(S.lineup);
  const perMin = !minsOff(g) && B.rows.some((r) => r.min > 0);
  const played = B.rows.filter((r) => r.sum > 0 || r.min > 0 || st.has(r.pid) || (g.oncourt && g.oncourt[r.pid]) || S.lineup.some((l) => l.kind === "sub" && l.on && l.pid === r.pid));
  const ids = new Set(played.map((r) => r.pid));
  const key = (r) => (perMin ? (r.apm != null ? r.apm : -1) : r.sum);
  const list = played.slice().sort((a, b) => key(b) - key(a) || b.sum - a.sum || (b.min || 0) - (a.min || 0) || a.name.localeCompare(b.name));
  const photoOf = (pid) => playerPhoto(S.players.find((x) => x.id === pid));
  const rows = list.map((r) => Object.assign(playerBits(r.pid, r.name), { rank: 1 + list.filter((o) => key(o) > key(r)).length, t: r.t, sum: r.sum,
    min: perMin ? r.min || 0 : null, apm: perMin ? (r.min > 0 ? r.apm : null) : null, photo: photoOf(r.pid) }));
  const dnp = activePlayers().filter((p) => !ids.has(p.id)).sort(byNumber).map((p) => playerBits(p.id, p.name).last || p.name);
  // the team line, as the board's footer adds it: every player's plays, minutes, per minute over the minutes played
  const tt = {};
  B.rows.forEach((r) => Object.entries(r.t || {}).forEach(([k, v]) => { tt[k] = (tt[k] || 0) + (v || 0); }));
  const tSum = B.rows.reduce((n, r) => n + r.sum, 0), tMin = B.rows.reduce((n, r) => n + (r.min > 0 ? r.min : 0), 0), tSumM = B.rows.reduce((n, r) => n + (r.min > 0 ? r.sum : 0), 0);
  const teamTot = { t: tt, sum: tSum, min: perMin ? tMin : null, apm: perMin && tMin > 0 ? tSumM / tMin : null };
  // the goal only when one was set (this game's, or the team's): a picture parents see doesn't make one up
  return Object.assign({}, A, { rows, dnp, anyMin: perMin, teamTot, energy: tSum, goal: g.goal > 0 ? g.goal : S.team && S.team.goal > 0 ? S.team.goal : 0 });
}
function seasonAttData() {
  const c = S.seasonCsv;
  if (!c) return null;
  let rank = 0;
  const label = scopeLabel() === "career" ? "CAREER" : scopeLabel() + " SEASON";
  return {
    team: S.team.name, word: HUS.toUpperCase(), leadLabel: scopeLabel() === "career" ? "CAREER LEADERS" : "SEASON LEADERS", defs: attDefs(), note: ptsNote(),
    factsList: [label + (S.scope && S.scope.type === "scrimmage" ? " SCRIMMAGES" : ""), c.games ? c.games + (c.games === 1 ? " GAME" : " GAMES") : "", c.record || ""],
    anyMin: !!c.perMin, byMin: !!c.perMin,
    rows: c.rows.filter((r) => r.sum > 0 || r.games > 0).map((r) => { if (r.qual) rank++; return Object.assign(playerBits(r.pid, r.name), { pid: r.pid, rank: r.qual ? rank : null, games: r.games, t: r.t, sum: r.sum, min: r.min, apm: r.apm, qual: r.qual }); })
  };
}
/* the season board as the every player picture: the same rows as the podium, with headshots and the team line */
function seasonTeamData(D) {
  const photoOf = (pid) => playerPhoto(S.players.find((x) => x.id === pid));
  const rows = D.rows.map((r) => Object.assign({}, r, { photo: photoOf(r.pid) }));
  const tt = {};
  rows.forEach((r) => Object.entries(r.t || {}).forEach(([k, v]) => { tt[k] = (tt[k] || 0) + (v || 0); }));
  const tSum = rows.reduce((n, r) => n + r.sum, 0), tMin = rows.reduce((n, r) => n + (r.min > 0 ? r.min : 0), 0), tSumM = rows.reduce((n, r) => n + (r.min > 0 ? r.sum : 0), 0);
  return Object.assign({}, D, { rows, dnp: [], energy: tSum, goal: 0, leadTag: "LEADER",
    teamTot: { t: tt, sum: tSum, min: D.anyMin ? tMin : null, apm: D.anyMin && tMin > 0 ? tSumM / tMin : null } });
}
const fileName = (s, ext) => s.replace(/[^\w\s-]+/g, "").trim().replace(/\s+/g, " ") + (ext || ".pdf");
/* each look drawn on its own canvas: [look, data] pairs, or plain looks that all take D */
async function drawLooks(looks, D) {
  if (document.fonts && document.fonts.load) {
    const want = ["900 40px 'Barlow Condensed'", "800 40px 'Barlow Condensed'", "700 40px 'Barlow Condensed'", "600 40px 'Barlow Condensed'", "500 40px 'Barlow Condensed'", "500 20px Barlow", "400 40px Anton"];
    await Promise.race([Promise.all(want.map((f) => document.fonts.load(f).catch(() => null))), new Promise((r) => setTimeout(r, 4000))]);
  }
  const [logo, mark] = await Promise.all([loadImg(S.team.logo), loadImg(S.team.mark)]);
  const pairs = looks.map((l) => (Array.isArray(l) ? l : [l, D]));
  // the every player picture draws headshots: load them first (canvas drawing can't wait). A photo from
  // the web (the demo's) loads in CORS mode or not at all, so it can never stop the picture from saving
  const head = (src) => new Promise((res) => { const i = new Image(); if (!/^data:/.test(src)) i.crossOrigin = "anonymous"; i.onload = () => res(i); i.onerror = () => res(null); i.src = src; });
  await Promise.all(pairs.filter(([look]) => look === "everyone").flatMap(([, data]) => (data.rows || []).map(async (r) => { if (r.photo && !r.img) r.img = await head(r.photo); })));
  return pairs.map(([look, data]) => ExportArt.render(look, data, { logo, mark }));
}
async function makePdf(looks, D, name, title) {
  toast("Making the PDF");
  const cvs = await drawLooks(looks, D), pages = [];
  for (const cv of cvs) {
    const blob = await new Promise((r) => cv.toBlob(r, "image/jpeg", 0.92));
    pages.push({ bytes: new Uint8Array(await blob.arrayBuffer()), w: cv.width, h: cv.height });
  }
  shareFiles([new File([ExportArt.pdf(pages)], name, { type: "application/pdf" })], cvs[0].toDataURL("image/jpeg", 0.8), title, "pdf", cvs.length);
}
/* the same looks as pictures (PNG), one file each */
async function makePics(looks, D, name, title) {
  toast(looks.length > 1 ? "Making the pictures" : "Making the picture");
  const cvs = await drawLooks(looks, D);
  const files = await Promise.all(cvs.map((cv, i) => new Promise((r) => cv.toBlob(r, "image/png"))
    .then((b) => new File([b], cvs.length > 1 ? name.replace(/\.png$/, " " + (i + 1) + ".png") : name, { type: "image/png" }))));
  shareFiles(files, cvs[0].toDataURL("image/jpeg", 0.8), title, "png", files.length);
}
/* the PDF or pictures are made: their own tap shares them (the share sheet needs a fresh tap after the drawing) */
function shareFiles(files, preview, title, kind, n, o) {
  o = o || {};
  const can = !!(navigator.canShare && navigator.canShare({ files }));
  const urls = files.map((f) => URL.createObjectURL(f));
  const pdf = kind === "pdf", many = files.length > 1;
  const host = $("chooser");
  const link = (u, f, label) => `<a class="ch-team" href="${u}" download="${esc(f.name)}" target="_blank" rel="noopener" style="display:flex;align-items:center;justify-content:center;text-decoration:none">${label}</a>`;
  host.innerHTML = `<div class="ch-top"><b>${esc(title)}</b><button class="pk-x" id="ch-x">&times;</button></div>` +
    (can ? `<button class="btn img-share" id="pdf-share">${pdf ? "Share or save the PDF<span>Messages, Mail, Files, Print</span>" : `Share or save the ${many ? "pictures" : "picture"}<span>Messages, Instagram, Save Image</span>`}</button>` : "") +
    (o.all && many ? `<button class="btn img-share" id="dl-all">Download all ${files.length}<span>${can ? "On an iPhone, Share above, then Save Images" : "One file each, named for what it is"}</span></button>` : "") +
    (n > 1 ? `<p class="ch-note">${n} ${pdf ? "pages" : "pictures"}. This is the first.</p>` : "") +
    `<img class="img-prev" src="${preview}" alt="${esc(title)}">` +
    (pdf ? link(urls[0], files[0], can ? "Open the PDF" : "Download the PDF")
      : files.map((f, i) => link(urls[i], f, many ? "Download " + ((o.labels && o.labels[i]) || "picture " + (i + 1)) : "Download")).join(""));
  host.hidden = false;
  $("ch-x").onclick = () => { host.hidden = true; setTimeout(() => urls.forEach((u) => URL.revokeObjectURL(u)), 60000); };
  if (can) $("pdf-share").onclick = () => { navigator.share({ files, title }).catch(() => {}); };
  // one tap, every file: a click on each download link, a moment apart (browsers drop a burst)
  if ($("dl-all")) $("dl-all").onclick = () => files.forEach((f, i) => setTimeout(() => {
    const a = document.createElement("a");
    a.href = urls[i]; a.download = f.name; a.rel = "noopener";
    document.body.appendChild(a); a.click(); a.remove();
  }, i * 450));
}
/* Download for Gregg (Adam, 12/7: "I want to be able to click download for Gregg after I click on save
   picture ... Box score, 10 pack pic, Rate3 pic, Attitude board every player pic"): Coach Downer's set
   after every game, one tap, each file named for what it is. list = [[look, data, name, label]] */
async function makeGregg(list, base) {
  toast("Making Gregg's pictures");
  const cvs = await drawLooks(list.map(([look, data]) => [look, data]));
  const files = await Promise.all(cvs.map((cv, i) => new Promise((r) => cv.toBlob(r, "image/png"))
    .then((b) => new File([b], fileName(base + list[i][2], ".png"), { type: "image/png" }))));
  shareFiles(files, cvs[0].toDataURL("image/jpeg", 0.8), "For Gregg", "png", files.length,
    { all: true, labels: list.map((x) => x[3]) });
}
function pdfMenu(which, as) {
  const pics = as === "png", make = pics ? makePics : makePdf, ext = pics ? ".png" : ".pdf", head = pics ? "Save picture" : "Save as PDF";
  if (which === "season") {
    const D = seasonAttData();
    if (!D || !D.rows.length) { toast("Nothing on the season board yet"); return; }
    const Team = seasonTeamData(D);
    const base = `${S.team.name} ${HUS} board ${scopeLabel()}`;
    // every player, as after a game (Adam, 12/11: "same with season attitude board")
    const pick = (k) => [k, k === "everyone" ? Team : D];
    const nm = (k) => (k === "everyone" ? " every player" : k === "breakdown" ? " breakdown" : "");
    chooseButtons(head, "The season board as you see it now: " + (D.byMin ? "per minute." : "totals."), [
      ["Every player", "everyone"], ["Podium", "podium"], ["Where it comes from", "breakdown"], [pics ? "All three" : "All three, one PDF", "all"]
    ], (v) => {
      if (v === "all") make(["everyone", "podium", "breakdown"].map(pick), null, fileName(base, ext), HusCap + " board");
      else if (v) make([pick(v)], null, fileName(base + nm(v), ext), HusCap + " board");
    });
    return;
  }
  const g = S.game;
  if (!g) return;
  const B = gameBoxData(), Att = gameAttData(), TP = SF_HOST ? null : tenPackData(), R3 = SF_HOST ? null : rate3Data(), Team = gameTeamData();
  const base = `${S.team.name} vs ${g.opponent || "opponent"} ${g.date || ""}`;
  const opts = [["Box score", "clean"]].concat(B.shots.length ? [["Box score with the shot chart", "shotchart"]] : [])
    .concat(TP ? [["10 Pack", "tenpack"]] : [])
    .concat(R3 ? [["Rate 3", "rate3"]] : [])
    .concat(Team.rows.length ? [[HusCap + " board: every player", "everyone"]] : [])
    .concat(Att.rows.length ? [[HusCap + " board: podium", "podium"], [HusCap + " board: where it comes from", "breakdown"]] : [])
    .concat([[pics ? "All of them" : "All of them, one PDF", "all"]]);
  const title = pics ? "Game pictures" : "Game PDF";
  // Gregg's four, first in the picture menu (not on Spring Ford): box score, 10 Pack, Rate 3, every player
  const gregg = pics && !SF_HOST ? [["clean", B, " box score", "box score"]]
    .concat(TP ? [["tenpack", TP, " 10 Pack", "10 Pack"]] : [])
    .concat(R3 ? [["rate3", R3, " Rate 3", "Rate 3"]] : [])
    .concat(Team.rows.length ? [["everyone", Team, " " + HUS + " board every player", "every player"]] : []) : [];
  if (gregg.length) opts.unshift(["Download for Gregg", "gregg", { big: true, sub: gregg.map((x) => x[3][0].toUpperCase() + x[3].slice(1)).join(", ") }]);
  const dataFor = (k) => (k === "clean" || k === "shotchart" ? B : k === "tenpack" ? TP : k === "rate3" ? R3 : k === "everyone" ? Team : Att);
  const nameFor = (k) => (k === "clean" ? " box score" : k === "shotchart" ? " shot chart" : k === "tenpack" ? " 10 Pack" : k === "rate3" ? " Rate 3" : " " + HUS + (k === "breakdown" ? " breakdown" : k === "everyone" ? " board every player" : " board"));
  chooseButtons(head, g.status === "final" ? "" : "The game isn't final yet: this is the score so far.", opts, (v) => {
    if (!v) return;
    if (v === "gregg") makeGregg(gregg, base);
    else if (v === "all") make(opts.filter(([, k]) => k !== "all" && k !== "gregg").map(([, k]) => [k, dataFor(k)]), null, fileName(base + " game", ext), title);
    else make([v], dataFor(v), fileName(base + nameFor(v), ext), title);
  });
}
if ($("btn-seasonpdf")) $("btn-seasonpdf").onclick = () => pdfMenu("season");
if ($("btn-seasonpic")) $("btn-seasonpic").onclick = () => pdfMenu("season", "png");
