/* Attitude Board — app logic.
   Multi-team hustle-stat tracker: live bench tally, minutes clock,
   per-minute boards, TV reveal, IG graphic, printable bench sheet. */


/* offline shell: the service worker version follows this file's ?v= */
(function registerShell() {
  if (!("serviceWorker" in navigator)) return;
  if (window.AB_DEMO) return;
  if (location.protocol !== "https:" && location.hostname !== "localhost") return;
  const me = document.currentScript && document.currentScript.src;
  const v = (me && new URL(me).searchParams.get("v")) || "0";
  window.addEventListener("load", () => navigator.serviceWorker.register("sw.js?v=" + v).catch(() => {}));
})();

/* Served inside aceshoops.com/attitude (Vercel proxy): show the Aces site
   menu bar on top and hide every way to set up a new team. The Hoops Room site
   serves the same board at /attitude/ too, as the full product, so this is
   keyed to the Aces host as well as the path. */
const ON_ATTITUDE_PATH = /^\/attitude(\/|$)/.test(location.pathname);
const ACES_SITE = ON_ATTITUDE_PATH && /(^|\.)aceshoops\.com$|^aces-basketball/.test(location.hostname);
/* Other team sites that proxy the board at /attitude/: they get their own menu
   bar from the host site, and the coach still creates their own team here. */
const HOST_NAV = ON_ATTITUDE_PATH && /^spring-ford-basketball/.test(location.hostname) ? "/sf-nav.js?v=1" : "";
if (ACES_SITE || HOST_NAV) {
  if (ACES_SITE) document.documentElement.classList.add("aces-site");
  const nav = document.createElement("script");
  nav.src = ACES_SITE ? "/aces-nav.js?v=1" : HOST_NAV;
  document.head.appendChild(nav);
}

/* Aces: a bottom bar to the rest of aceshoops.com, like a real app (Adam, 11/28: "buttons on the
   bottom to go to different parts of aceshoops.com ... right now the only way to get out of
   attitude board is to swipe back"). The site's own menu skips itself in a home screen app, so
   this is the way out there. Hidden inside a game (full screen scorer, bench view, tally). */
const IN_APP = (() => { try { return window.matchMedia("(display-mode: standalone)").matches || !!navigator.standalone; } catch (e) { return false; } })();
// ONLY in the home screen app (Adam, 11/28): in Safari or Chrome the site's own menu stays
if (ACES_SITE && IN_APP) {
  const ic = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
  const I = {
    home: ic('<path d="M3 11 12 4l9 7"/><path d="M5 10v10h5v-6h4v6h5V10"/>'),
    sched: ic('<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>'),
    roster: ic('<circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><circle cx="17" cy="9" r="2.6"/><path d="M16 14.2c2.8.3 5 2.6 5 5.8"/>'),
    stats: ic('<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>'),
    more: ic('<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>')
  };
  // everything on the site, grouped like its menu (same list as aceshoops.com/aces-tabbar.js)
  const MORE = [
    ["", [["Home", "/"], ["News", "/news"], ["Kobe", "/kobe"]]],
    ["Season", [["Roster", "/roster"], ["Schedule", "/schedule"], ["Standings", "/standings"], ["Record Book", "/records"], ["Story of the Season", "/story"]]],
    ["History", [["Program History", "/history"], ["Championships", "/championships"], ["The Rafters", "/banners"], ["Every Season", "/seasons"],
      ["Aces vs. Chester", "/rivalry"], ["Head to Head", "/headtohead"], ["Central League", "/league"]]],
    ["People", [["1,000 Club", "/thousand"], ["Alumni", "/alumni"], ["Next Level", "/nextlevel"], ["Who Wore It", "/numbers"], ["Coaching Staff", "/coaching"], ["Hall of Fame", "/hof"]]],
    ["More", [["Attitude Board", "#games"], ["Free Throw Fundraiser", "/donate.html"], ["Team Playbook", "/playbook.html"], ["Clinics", "/clinics"], ["Photos", "/photos"], ["Videos", "/videos"],
      ["Follow Us", "/social"], ["Support the Aces", "/support"], ["Sponsors", "/sponsors"], ["Team Store", "/store"]]]
  ];
  const bar = document.createElement("nav");
  bar.className = "abbar";
  bar.setAttribute("aria-label", "Aces site");
  const link = (href, icon, label, on) => `<a href="${href}"${on ? ' class="on" aria-current="page"' : ""}>${icon}<span>${label}</span></a>`;
  bar.innerHTML = link("/", I.home, "Home") + link("/schedule", I.sched, "Schedule") + link("/roster", I.roster, "Roster") +
    link("#games", I.stats, "Stats", true) + `<button type="button" class="abbar-more">${I.more}<span>More</span></button>`;
  document.body.appendChild(bar);
  document.documentElement.classList.add("has-abbar");
  try { if (window.matchMedia("(display-mode: standalone)").matches || navigator.standalone) document.documentElement.classList.add("standalone"); } catch (e) {}
  bar.querySelector(".abbar-more").onclick = () => {
    const host = document.getElementById("chooser");
    host.innerHTML = `<div class="ch-top"><b>Aces</b><button class="pk-x" id="ch-x">&times;</button></div>` +
      MORE.map(([h, items]) => (h ? `<div class="abmore-h">${h}</div>` : "") + `<div class="abmore">${items.map(([lb, href]) => `<a href="${href}">${lb}</a>`).join("")}</div>`).join("");
    // the page under the list stays put while it's open (the shared overlay lock below)
    host.hidden = false; host.scrollTop = 0;
    document.getElementById("ch-x").onclick = () => { host.hidden = true; };
    host.querySelectorAll(".abmore a").forEach((a) => a.addEventListener("click", () => { host.hidden = true; }));
  };
}

/* While a pop-up or a full screen picker is open the page under it stays still (Adam, 11/28: scrolling
   on the court in a player's pop-up scrolled the page behind it). Watches each overlay's hidden flag,
   so every way of opening or closing one is covered; the page goes back to where it was. */
(() => {
  if (typeof MutationObserver === "undefined") return;
  const ids = ["modalmask", "chooser", "coachsheet", "benchview", "court", "reveal"];
  let pinned = false, keepY = 0, keepHash = "";
  const sync = () => {
    const open = ids.some((id) => { const e = document.getElementById(id); return e && !e.hidden && getComputedStyle(e).display !== "none"; });
    if (open && !pinned) {
      keepY = window.scrollY || 0;
      keepHash = location.hash;
      Object.assign(document.body.style, { position: "fixed", top: -keepY + "px", left: "0", right: "0" });
      pinned = true;
    } else if (!open && pinned) {
      Object.assign(document.body.style, { position: "", top: "", left: "", right: "" });
      pinned = false;
      // a button in the pop-up that opened another screen (a player's Full profile): that screen starts at its top
      window.scrollTo(0, location.hash === keepHash ? keepY : 0);
    }
  };
  window.abPageY = () => (pinned ? keepY : window.scrollY || 0);
  const mo = new MutationObserver(sync);
  const watch = () => ids.forEach((id) => { const e = document.getElementById(id); if (e) mo.observe(e, { attributes: true, attributeFilter: ["hidden", "class", "style"] }); });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", watch); else watch();
})();

/* Spring Ford calls the board "Rams Stats": a place to keep the stats and show the numbers
   at halftime. Same app and same data; only the words change on that host. */
const SF_HOST = ON_ATTITUDE_PATH && /^spring-ford-basketball/.test(location.hostname);
const BRAND = SF_HOST ? "Rams Stats" : "Attitude Board";
const HUS = SF_HOST ? "hustle" : "attitude";            // "attitude plays" reads "hustle plays" there
const HusCap = HUS[0].toUpperCase() + HUS.slice(1);
if (SF_HOST) {
  document.documentElement.classList.add("sf-site");
  document.title = BRAND;
  const set = (sel, html) => { const n = document.querySelector(sel); if (n) n.innerHTML = html; };
  set(".appbar .brand", "Rams<small>Stats</small>");
  set("#view-auth .hero .kick", "Spring Ford Rams");
  set("#view-auth .hero .logo", "Rams <span>Stats</span>");
  set("#view-auth .hero p", "Keep the score and every stat from the bench. Pick the numbers you want, and put them up at halftime and after the game.");
  set("#view-auth .heroboard",
    '<div class="hb-t">Halftime numbers · vs Central</div>' +
    '<div class="hb-row first"><span class="r"></span><span class="n">Threes</span><span class="v">5 of 12</span></div><div class="hb-bar" style="width:42%"></div>' +
    '<div class="hb-row"><span class="r"></span><span class="n">Free throws</span><span class="v">7 of 9</span></div><div class="hb-bar" style="width:78%"></div>' +
    '<div class="hb-row"><span class="r"></span><span class="n">Assists</span><span class="v">8</span></div><div class="hb-bar" style="width:62%"></div>');
  // Season tab: the season box score sits right under the record tiles
  const tiles = document.getElementById("season-tiles"), sbox = document.getElementById("sboxcard");
  if (tiles && sbox) tiles.after(sbox);
  const meta = document.querySelector('meta[name="apple-mobile-web-app-title"]');
  if (meta) meta.content = BRAND;
  // the few other static lines that say "attitude"
  document.querySelectorAll("#main p, #main h2, #main label").forEach((n) => {
    if (n.children.length || !/attitude/i.test(n.textContent)) return;
    n.textContent = n.textContent.replace(/Attitude Per Minute/g, "Hustle per minute").replace(/Attitude/g, "Hustle").replace(/attitude/g, "hustle");
  });
}

firebase.initializeApp(window.AB_FIREBASE_CONFIG);
/* ?demo=1: js/fakedb.js supplies an in-memory database and a fake coach; nothing is written anywhere */
const DEMO_MODE = !!window.AB_DEMO;
const auth = DEMO_MODE ? window.FakeAuth : firebase.auth();
const db = DEMO_MODE ? window.FakeDb : firebase.firestore();
/* local testing only: ?emu=1 on localhost points auth + Firestore at the Firebase emulators */
const EMU = /[?&]emu=1/.test(location.search) && /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
if (EMU) { try { auth.useEmulator("http://localhost:9099", { disableWarnings: true }); db.useEmulator("localhost", 8085); } catch (e) { console.warn("emulator", e); } }
else if (!DEMO_MODE) db.enablePersistence({ synchronizeTabs: true }).catch(() => {});

const FieldValue = DEMO_MODE ? window.FakeFieldValue : firebase.firestore.FieldValue;

const DEFAULT_STATS = [
  { key: "oreb", label: "Off. Rebounds", abbr: "OR" },
  { key: "dreb", label: "Def. Rebounds", abbr: "DR" },
  { key: "defl", label: "Deflections", abbr: "DEF" },
  { key: "stl", label: "Steals", abbr: "STL" },
  { key: "blk", label: "Blocks", abbr: "BLK" },
  { key: "chgAtt", label: "Charge Attempts", abbr: "CH A" },
  { key: "chgTaken", label: "Charges Taken", abbr: "CHG" },
  { key: "fb", label: "Floor Burns", abbr: "FB" },
  { key: "bt", label: "Backtaps", abbr: "BT" }
];

/* ---------------- state ---------------- */
const S = {
  oppRoster: {}, // their jersey number -> name, for this game's opponent (box.js watchOppRoster)
  user: null,
  profile: null, // users/{uid} doc data
  teamId: null,
  team: null,
  role: null, // 'coach' | 'scorer'
  players: [],
  games: [],
  gameId: null,
  game: null,
  events: [], // events of open game
  lineup: [], // sub + clock log of open game
  share: false, // read-only view opened from a share link
  playerId: null,
  playerFrom: "roster", // view to return to from a profile
  gtab: "tally",
  boardPeriod: 0, // 0 = whole game, "1H"/"2H", or a period number
  scope: { season: null, type: "game" }, // Season page + profiles; season null = auto
  undoStack: [],
  seasonMode: "apm",
  unsub: { team: null, players: null, games: null, game: null, events: null, lineup: null, gpriv: null },
  gpriv: { notes: {}, crew: {} }, // members-only notes and crew for the open game
  clockTimer: null
};

/* ---------------- tiny dom helpers ---------------- */
const $ = (id) => document.getElementById(id);
const el = (tag, cls, html) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (html !== undefined) n.innerHTML = html;
  return n;
};
const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
function toast(msg) {
  const t = $("toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(t._h);
  t._h = setTimeout(() => t.classList.remove("show"), 2200);
}
/* ---------------- cleaning what comes back from the database ----------------
   Any member can write any value into a game, and much of the markup drops ids and counts
   straight into HTML, so every document is cleaned on the way in. A value that is not the
   shape we expect becomes a safe default instead of reaching the screen. */
const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;
const PROTO_KEYS = ["__proto__", "constructor", "prototype"];
const isSafeKey = (v) => typeof v === "string" && SAFE_ID.test(v) && !PROTO_KEYS.includes(v);
const safeId = (v) => (isSafeKey(v) ? v : null);
const numOr = (v, d) => (typeof v === "number" && isFinite(v) ? v : d);
const num0 = (v) => numOr(v, 0);
const oneOf = (v, list, d) => (list.includes(v) ? v : d);
const strOf = (v, n) => (typeof v === "string" ? v.slice(0, n || 200) : "");
function numMap(m) {
  const o = {};
  if (m && typeof m === "object" && !Array.isArray(m)) Object.keys(m).forEach((k) => { if (isSafeKey(k) && typeof m[k] === "number" && isFinite(m[k])) o[k] = m[k]; });
  return o;
}
function nestMap(m, inner) {
  const o = {};
  if (m && typeof m === "object" && !Array.isArray(m)) Object.keys(m).forEach((k) => { if (isSafeKey(k)) o[k] = inner(m[k]); });
  return o;
}
const IMG_B64 = /^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/;
const IMG_SVG = /^data:image\/svg\+xml;utf8,[^"'<>\s\\]+$/;
const safeImg = (v) => (typeof v === "string" && (IMG_B64.test(v) || IMG_SVG.test(v)) ? v : null);
/* The big numbers screen (Halftime numbers): which cards a team shows and its goals. On the team
   doc as nums: { cards: {key: "b" | "g" | "bg" | ""}, ast, to }. b = at a break (a quarter, a
   half, overtime), g = the whole game. A team that never saved any gets the three the screen
   started with and no goals. */
const NUM_CARDS = [
  ["three", "Three War", "Made 3s, ours against theirs"],
  ["ft", "Free Throw War", "Made free throws, ours against theirs"],
  ["astto", "Assists and Turnovers", "Our assists and our turnovers, against your goals"],
  ["reb", "Rebound War", "Our rebounds against theirs"],
  // Adam 12/4 (halftime, the staff whiteboard): "ONLY our assists" and the Daily Double at the half
  ["astus", "Our Assists", "Our assists only, against your assist goal"],
  ["dd", "Daily Double", "Their 2 (or 3) best players' points, against the number to hold them under"],
  ["ast", "Assist War", "Our assists against theirs"],
  ["to", "Turnover War", "Our turnovers against theirs"],
  ["fg", "Shooting", "Field goal percentage, both teams"],
  ["pts", "Points", "Points scored in that stretch"],
  ["hustle", "Energy", "Team hustle plays (the Attitude Board total) against the game goal"],
  ["fouls", "Fouls", "Team fouls, ours and theirs"]
];
const NUM_DEFAULT = { three: "bg", ft: "bg", astto: "bg" };
function cleanNums(n) {
  const src = n && typeof n === "object" ? n : null;
  const from = src && src.cards && typeof src.cards === "object" ? src.cards : NUM_DEFAULT;
  const cards = {};
  NUM_CARDS.forEach(([k]) => { const v = from[k]; cards[k] = v === "b" || v === "g" || v === "bg" ? v : ""; });
  const goal = (v) => { const x = numOr(v, null); return x != null && x >= 1 && x <= 199 ? Math.round(x) : null; };
  return { cards, ast: src ? goal(src.ast) : null, to: src ? goal(src.to) : null };
}
/* play weights: {statKey: 2..10}. Their own field, not inside statDefs, so a phone still on an older
   version that saves the stat list can't wipe them, and a stat taken off the list keeps its weight
   (old games keep their numbers). */
function cleanPts(m) {
  const out = {};
  if (m && typeof m === "object" && !Array.isArray(m)) Object.keys(m).forEach((k) => { const n = Number(m[k]); if (safeId(k) && Number.isInteger(n) && n >= 2 && n <= 10) out[k] = n; });
  return out;
}
function cleanTeam(d) {
  const t = { ...(d || {}) };
  t.name = strOf(t.name, 80) || "Team";
  t.color = /^#[0-9a-fA-F]{6}$/.test(t.color || "") ? t.color : "#7A1E2B";
  ["logo", "mark"].forEach((k) => { const s = safeImg(t[k]); if (s) t[k] = s; else delete t[k]; });
  if (Array.isArray(t.statDefs)) t.statDefs = t.statDefs.filter((s) => s && safeId(s.key)).map((s) => ({ key: s.key, label: strOf(s.label, 40) || s.key, abbr: strOf(s.abbr, 6) || s.key }));
  t.statPts = cleanPts(t.statPts);
  t.chargeQ = t.chargeQ === true;   // their foul pad shows a Charge button (box.js afterCharge)
  t.plays = Array.isArray(t.plays) ? t.plays.filter((p) => typeof p === "string").map((p) => p.slice(0, 40)) : [];
  t.standards = numMap(t.standards);
  t.nums = cleanNums(t.nums);
  t.goal = numOr(t.goal, undefined);
  t.shareNames = t.shareNames === "full" ? "full" : "short";
  t.foulRule = t.foulRule === "halves" ? "halves" : "quarters";
  t.minsBy = t.minsBy === "board" ? "board" : "clock";   // board = the scorer reads the scoreboard clock at each sub
  t.qMin = [6, 7, 8, 10, 12].includes(t.qMin) ? t.qMin : 8;
  delete t.joinCode; // lives in teams/{t}/private/settings now
  return t;
}
function cleanPlayer(id, d) {
  if (!safeId(id) || !d) return null;
  const p = { id, name: strOf(d.name, 80) || "Player", active: d.active !== false };
  const n = d.num == null ? "" : String(d.num);
  p.num = /^[0-9A-Za-z]{0,3}$/.test(n) ? n : "";
  if (d.photo) p.photo = d.photo; // vetted by playerPhoto() at every use
  p.targets = numMap(d.targets);
  return p;
}
function cleanGame(id, d) {
  if (!safeId(id) || !d) return null;
  const g = { ...d, id };
  ["us", "them", "goal", "order", "period"].forEach((k) => { if (k in g) { const v = numOr(g[k], null); if (v == null) delete g[k]; else g[k] = v; } });
  g.status = oneOf(g.status, ["live", "final", "upcoming"], "live");   // upcoming = on the schedule, not started
  g.type = oneOf(g.type, ["game", "scrimmage", "practice"], "game");
  g.loc = oneOf(g.loc, ["home", "away", "neutral"], undefined);
  g.arrow = oneOf(g.arrow, ["us", "them"], undefined);
  g.opponent = strOf(g.opponent, 80) || "Opponent";
  g.tag = strOf(g.tag, 60); g.label = strOf(g.label, 80);
  g.date = /^\d{4}-\d{2}-\d{2}$/.test(g.date || "") ? g.date : undefined;
  g.season = /^\d{4}-\d{2}$/.test(g.season || "") ? g.season : undefined;
  g.pfouls = numMap(g.pfouls); g.ofouls = numMap(g.ofouls);
  g.tf = nestMap(g.tf, numMap); g.to = nestMap(g.to, numMap);
  g.minAcc = numMap(g.minAcc); g.minutes = numMap(g.minutes);
  const ms = {}; Object.keys(g.minSnap || {}).forEach((k) => { if (isSafeKey(k)) ms[k] = true; }); g.minSnap = ms;
  g.finalAt = num0(g.finalAt);
  g.totals = nestMap(g.totals, numMap);
  const oc = {}; Object.keys(g.oncourt || {}).forEach((k) => { if (isSafeKey(k) && g.oncourt[k] === true) oc[k] = true; }); g.oncourt = oc;
  const c = g.clock || {}; g.clock = { running: c.running === true, since: num0(c.since), elapsed: num0(c.elapsed), lastSettle: num0(c.lastSettle) };
  g.tot = g.tot && typeof g.tot === "object" ? { side: oneOf(g.tot.side, ["us", "them"], "us"), len: numOr(g.tot.len, 60), at: num0(g.tot.at) } : null;
  g.toTimes = Array.isArray(g.toTimes) ? g.toTimes.filter((x) => typeof x === "number") : [];
  g.dd = cleanDD(g.dd);
  delete g.note; delete g.htNote; delete g.devices; // private now: teams/{t}/games/{g}/private/*
  return g;
}
/* Daily Double (10 Pack): their one or two best players by jersey number and the number to hold them under;
   three is a Tricky Triple (Adam, 11/30) */
function cleanDD(d) {
  if (!d || typeof d !== "object") return null;
  const nums = Array.isArray(d.nums) ? [...new Set(d.nums.map(String).filter((n) => /^\d{1,2}$/.test(n)))].slice(0, 3) : [];
  const max = numOr(d.max, null), pts = numOr(d.pts, null);
  // their points typed in (Adam, 12/1, the Reading game: "goal was 25 they got 31", no numbers tapped), so
  // no jersey numbers are needed; size says whether it was their 2 or their 3
  const typed = pts != null && pts >= 0 && pts <= 300;
  if ((!nums.length && !typed) || max == null || max < 1 || max > 200) return null;
  const out = { nums, max: Math.round(max) };
  if (typed) { out.pts = Math.round(pts); if (!nums.length) out.size = d.size === 3 ? 3 : 2; }
  // the coach's call (Adam, 12/10, Ridley: "10 pack doesn't give us the WIN for stopping 24 from scoring 15"): some of
  // their baskets have no number, but the coach saw it and says they were held under
  if (d.held === true) out.held = true;
  return out;
}
function cleanEvent(id, d) {
  if (!d || !safeId(d.pid) || !safeId(d.stat)) return null;
  return { id: safeId(id) || "", pid: d.pid, stat: d.stat, ts: num0(d.ts), period: numOr(d.period, 1), by: strOf(d.by, 64) };
}
const LINEUP_KINDS = ["sub", "clock", "shot", "stat", "foul", "timeout", "period"];
function cleanLineup(id, d) {
  if (!d || !LINEUP_KINDS.includes(d.kind) || !safeId(id)) return null;
  const l = { id, kind: d.kind, ts: num0(d.ts), by: strOf(d.by, 64), period: numOr(d.period, 1) };
  if (d.pid != null) { if (!safeId(d.pid)) return null; l.pid = d.pid; }
  if (d.onum != null) { const o = String(d.onum); if (/^\d{1,2}$/.test(o)) l.onum = o; }
  if (d.side != null) l.side = oneOf(d.side, ["us", "them"], "us");
  if (d.kind === "shot") { l.shot = oneOf(d.shot, ["2", "3", "ft"], null); if (!l.shot) return null; l.made = d.made === true; }
  if (d.kind === "stat") { if (!safeId(d.stat)) return null; l.stat = d.stat; }
  if (d.kind === "sub") { l.on = d.on === true; if (typeof d.gc === "number" && isFinite(d.gc)) l.gc = Math.max(0, Math.min(3600, Math.round(d.gc))); }
  if (d.kind === "clock") l.running = d.running === true;
  if (d.kind === "timeout") l.len = d.len === 30 ? 30 : 60;
  ["x", "y"].forEach((k) => { if (typeof d[k] === "number" && isFinite(d[k])) l[k] = Math.max(0, Math.min(k === "x" ? 50 : 47, d[k])); });
  if (typeof d.play === "string") l.play = d.play.slice(0, 40);
  if (d.check === true) l.check = true;
  if (safeId(d.link)) l.link = d.link;   // an assist points at the make it came from
  if (typeof d.len === "number" && d.kind !== "timeout") l.len = d.len;
  return l;
}
const cleanAll = (qs, fn) => qs.docs.map((d) => fn(d.id, d.data())).filter(Boolean);

const memLS = window.AB_DEMO_LS || null; // demo mode keeps its "local storage" in memory, never the real app's
function lsGet(k) { if (memLS) return memLS[k] == null ? null : memLS[k]; try { return localStorage.getItem(k); } catch { return null; } }
function lsSet(k, v) { if (memLS) { memLS[k] = v; return; } try { localStorage.setItem(k, v); } catch {} }

/* ---------------- formatting ---------------- */
const fmtMin = (m) => (m == null ? "—" : (Math.round(m * 100) / 100).toFixed(2));
const fmtApm = (a) => (a == null ? "—" : a.toFixed(3));
function firstLast(name) { return String(name || "").trim(); }
function shortName(name) {
  const p = firstLast(name).split(/\s+/);
  return p.length > 1 ? p[0] + " " + p[p.length - 1][0] + "." : p[0];
}

/* ================================================================
   AUTH + BOOT
================================================================ */
const SHARE_ID = new URLSearchParams(location.search).get("s");
/* a player's pass from the Team Playbook (Adam, 11/28: "players can view it as long as they are signed
   in, I don't want any links to be sent out to public at all"): ?pass=<team>.<pass>, good for hours */
const PASS = (() => { const m = /^([A-Za-z0-9_-]{1,64})\.([a-z0-9]{20,40})$/.exec(new URLSearchParams(location.search).get("pass") || ""); return m ? { tid: m[1], id: m[2] } : null; })();
let joining = false; // suppresses the auth listener while create/join flows are mid-flight
auth.onAuthStateChanged(async (user) => {
  S.user = user;
  if (!user) {
    if (SHARE_ID || PASS) { auth.signInAnonymously().catch(() => showAuth()); return; }
    showAuth();
    return;
  }
  if (joining) return;
  // someone already on the team (a coach or a manager signed in on this phone) gets their own full board
  let onTeam = false;
  if (PASS) { const pr = await db.doc("users/" + user.uid).get().catch(() => null); onTeam = !!(pr && pr.exists && (pr.data().teams || {})[PASS.tid]); }
  if (PASS && onTeam) lsSet("ab_team", PASS.tid);
  if (PASS && !onTeam) {
    const ok = await db.doc("teams/" + PASS.tid + "/viewers/" + user.uid).set({ pass: PASS.id, at: Date.now() }).then(() => true, () => false);
    if (ok) { S.sharePass = true; openTeam(PASS.tid, true); return; }
    showAuth();
    toast("Open the board again from the Team Playbook");
    return;
  }
  if (SHARE_ID) {
    const snap = /^[a-z0-9]{8,40}$/.test(SHARE_ID) ? await db.doc("shareLinks/" + SHARE_ID).get().catch(() => null) : null;
    if (snap && snap.exists) {
      const tid = snap.data().teamId;
      // register this visitor against the link; when the coach replaces the link this stops working
      const ok = await db.doc("teams/" + tid + "/viewers/" + user.uid).set({ sid: SHARE_ID, at: Date.now() }).then(() => true, () => false);
      if (ok) { openTeam(tid, true); return; }
    }
    showAuth();
    toast("That link isn't active any more");
    return;
  }
  const pref = await db.doc("users/" + user.uid).get().catch(() => null);
  S.profile = pref && pref.exists ? pref.data() : null;
  const teams = S.profile && S.profile.teams ? Object.keys(S.profile.teams) : [];
  if (!teams.length) { showAuth(); return; }
  let tid = lsGet("ab_team");
  if (!tid || !teams.includes(tid)) {
    // a login with more than one team opens the host's own team first (Spring Ford site, Aces site)
    const want = SF_HOST ? /spring ford/i : ACES_SITE ? /aces/i : null;
    tid = (want && teams.find((t) => want.test((S.profile.teams[t] && S.profile.teams[t].name) || ""))) || teams[0];
  }
  openTeam(tid);
});

function showAuth() {
  cleanupTeam();
  $("appbar").hidden = true;
  showView("auth");
  authGo("choice");
}

function authGo(which) {
  if (ACES_SITE && which === "create") which = "signin";
  ["choice", "signin", "create", "join"].forEach((k) => ($("auth-" + k).hidden = k !== which));
}
document.querySelectorAll("[data-authgo]").forEach((a) =>
  a.addEventListener("click", () => authGo(a.dataset.authgo))
);
$("btn-show-signin").onclick = () => authGo("signin");
$("btn-show-create").onclick = () => authGo("create");
$("btn-show-join").onclick = () => authGo("join");

$("btn-signin").onclick = async () => {
  $("si-err").textContent = "";
  const before = auth.currentUser && auth.currentUser.uid;
  try {
    const cred = await auth.signInWithEmailAndPassword($("si-email").value.trim(), $("si-pass").value);
    // already signed in as this coach (no team open yet): the auth listener won't fire again, so start over
    if (cred && cred.user && cred.user.uid === before) location.reload();
  } catch (e) { $("si-err").textContent = friendlyAuthErr(e); }
};
$("si-forgot").onclick = async (e) => {
  e.preventDefault();
  const email = $("si-email").value.trim();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { $("si-err").textContent = "Type your email above first, then tap this again."; return; }
  if (typeof auth.sendPasswordResetEmail !== "function") { $("si-err").textContent = "Not in the demo."; return; }
  try {
    await auth.sendPasswordResetEmail(email);
    $("si-err").textContent = "";
    toast("Check your email for a link to set a new password");
  } catch (err) {
    // same answer either way, so this box can't be used to find out who has an account
    if (err && /invalid-email/.test(err.code || "")) $("si-err").textContent = "That email doesn't look right.";
    else toast("Check your email for a link to set a new password");
  }
};

$("btn-create").onclick = async () => {
  const errEl = $("cr-err");
  errEl.textContent = "";
  const teamName = $("cr-team").value.trim();
  const email = $("cr-email").value.trim();
  const pass = $("cr-pass").value;
  if (!teamName) { errEl.textContent = "Give your team a name."; return; }
  $("btn-create").disabled = true;
  joining = true;
  try {
    let cred;
    if (auth.currentUser && !auth.currentUser.isAnonymous && auth.currentUser.email === email) {
      cred = { user: auth.currentUser };
    } else {
      cred = await auth.createUserWithEmailAndPassword(email, pass);
    }
    await createTeam(cred.user, teamName);
  } catch (e) {
    if (e && e.code === "auth/email-already-in-use") {
      try {
        const cred = await auth.signInWithEmailAndPassword(email, pass);
        await createTeam(cred.user, teamName);
      } catch (e2) { errEl.textContent = friendlyAuthErr(e2); }
    } else errEl.textContent = friendlyAuthErr(e);
  }
  joining = false;
  $("btn-create").disabled = false;
};

function genCode() {
  const A = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let c = "";
  for (let i = 0; i < 6; i++) c += A[Math.floor(Math.random() * A.length)];
  return c;
}

async function createTeam(user, teamName) {
  const tRef = db.collection("teams").doc();
  const code = genCode();
  const batch = db.batch();
  batch.set(tRef, {
    name: teamName,
    color: "#7A1E2B",
    statDefs: DEFAULT_STATS,
    ownerUid: user.uid,
    created: Date.now()
  });
  batch.set(tRef.collection("members").doc(user.uid), { role: "coach", name: "Coach" });
  batch.set(tRef.collection("private").doc("settings"), { joinCode: code });
  batch.set(db.doc("joinCodes/" + code), { teamId: tRef.id });
  batch.set(db.doc("users/" + user.uid), { teams: { [tRef.id]: { role: "coach", name: teamName } } }, { merge: true });
  await batch.commit();
  const pref = await db.doc("users/" + user.uid).get().catch(() => null);
  if (pref && pref.exists) S.profile = pref.data();
  lsSet("ab_team", tRef.id);
  openTeam(tRef.id);
}

$("btn-join").onclick = async () => {
  const errEl = $("jn-err");
  errEl.textContent = "";
  const code = $("jn-code").value.trim().toUpperCase();
  const name = $("jn-name").value.trim();
  if (!code || !name) { errEl.textContent = "Code and name, both."; return; }
  $("btn-join").disabled = true;
  joining = true;
  try {
    if (!auth.currentUser) await auth.signInAnonymously();
    const uid = auth.currentUser.uid;
    const codeSnap = await db.doc("joinCodes/" + code).get();
    if (!codeSnap.exists) throw new Error("That code doesn't match any team.");
    const tid = codeSnap.data().teamId;
    // already on this team (a coach trying the Join box on their own team): just open it, never demote
    const mine = await db.doc("teams/" + tid + "/members/" + uid).get().catch(() => null);
    if (mine && mine.exists) { lsSet("ab_team", tid); openTeam(tid); toast("You're already on this team"); return; }
    await db.doc("teams/" + tid + "/members/" + uid).set({ role: "scorer", name, code });
    const tSnap = await db.doc("teams/" + tid).get();
    await db.doc("users/" + uid).set(
      { teams: { [tid]: { role: "scorer", name: tSnap.exists ? tSnap.data().name : "Team" } } },
      { merge: true }
    );
    lsSet("ab_team", tid);
    openTeam(tid);
  } catch (e) {
    errEl.textContent = e.message || "Couldn't join. Check the code with your coach.";
  } finally {
    joining = false;
    $("btn-join").disabled = false;
  }
};

/* sign out: never throw away taps that haven't reached the team yet (a scorer with no signal),
   and wipe this phone's saved copy of the team so the next person on a shared phone can't see it */
$("ab-signout").onclick = async () => {
  const pending = typeof db.waitForPendingWrites === "function"
    ? await Promise.race([db.waitForPendingWrites().then(() => false, () => false), new Promise((r) => setTimeout(() => r(true), 1500))])
    : false;
  const out = async () => {
    await auth.signOut().catch(() => {});
    if (!DEMO_MODE && typeof db.terminate === "function") {
      try { await db.terminate(); await db.clearPersistence(); } catch {}
      location.reload();
    }
  };
  // plays the server turned down (kept), and plays from a closed session still being looked up
  const kept = keptAll().length, checking = pkgList(JOURNAL_KEY).filter((p) => p.sess !== SESSION).length;
  if (!pending && !kept && !checking) { out(); return; }
  modal("Not sent yet",
    (pending ? `<p style="margin:0">Some taps on this phone haven't reached the team yet, most likely no signal. Signing out now loses them.</p>` :
      kept ? `<p style="margin:0">${kept} play${kept === 1 ? " is" : "s are"} waiting on this phone because the team didn't take ${kept === 1 ? "it" : "them"} yet (usually a game finalized before ${kept === 1 ? "it" : "they"} got there). If you sign out, join again on this phone with the team code so ${kept === 1 ? "it" : "they"} can still go in.</p>` :
      `<p style="margin:0">${checking} play${checking === 1 ? " from earlier is" : "s from earlier are"} still being checked with the team. Stay signed in a minute, then sign out.</p>`) +
    `<p class="muted" style="margin:8px 0 0">Stay signed in until you have signal, then sign out.</p>`,
    [{ label: "Sign out anyway", cb: () => { out(); } }]);
};

function friendlyAuthErr(e) {
  const c = (e && e.code) || "";
  if (c.includes("invalid-credential") || c.includes("wrong-password") || c.includes("user-not-found"))
    return "Email or password doesn't match.";
  if (c.includes("weak-password")) return "Password needs 8+ characters.";
  if (c.includes("invalid-email")) return "That email doesn't look right.";
  if (c.includes("email-already-in-use")) return "That email already has an account. Sign in instead.";
  return (e && e.message) || "Something went wrong.";
}

/* ================================================================
   TEAM OPEN / LIVE SUBSCRIPTIONS
================================================================ */
function cleanupTeam() {
  clearInterval(hbTimer);
  Object.keys(S.unsub).forEach((k) => { if (S.unsub[k]) { S.unsub[k](); S.unsub[k] = null; } });
  if (S.clockTimer) { clearInterval(S.clockTimer); S.clockTimer = null; }
  S.teamId = S.team = S.role = S.gameId = S.game = null;
  S.namesDenied = false;
  S.players = []; S.games = []; S.upcoming = []; S.upAll = false; S.events = []; S.undoStack = []; S.lineup = []; S.lineupFor = null; S.eventsFor = null;
  S.playersLoaded = false; S.gpriv = { notes: {}, crew: {} };
  if (typeof resetOppRoster === "function") resetOppRoster();
}

function openTeam(tid, share) {
  cleanupTeam();
  S.teamId = tid;
  S.share = !!share;
  if (!share) lsSet("ab_team", tid);
  $("appbar").hidden = false;
  document.body.classList.toggle("shareview", !!share);

  S.unsub.team = db.doc("teams/" + tid).onSnapshot(
    (snap) => {
      if (!snap.exists) { showAuth(); return; }
      S.team = cleanTeam(snap.data());
      if (S.share && S.playersFull !== wantFull(tid)) subscribePlayers(tid);
      if (S.share && !S.sharePass && !S.team.shareOn) { shareClosed(); return; }
      S.role = S.share ? "viewer"
        : (S.profile && S.profile.teams && S.profile.teams[tid] && S.profile.teams[tid].role) || "scorer";
      if (!S.share && S.team.ownerUid === S.user.uid) S.role = "coach";
      if (S.role === "coach") migratePrivate(snap.data());
      syncPublicRoster();
      applyTeamChrome();
      renderCurrent();
    },
    () => (S.share ? shareClosed() : showAuth())
  );

  subscribePlayers(tid);

  S.unsub.games = db.collection("teams/" + tid + "/games").orderBy("order", "desc").onSnapshot((qs) => {
    // Scheduled games that haven't started live apart, so no total, record or season list ever counts them.
    const all = cleanAll(qs, cleanGame);
    S.games = all.filter((g) => g.status !== "upcoming");
    S.upcoming = all.filter((g) => g.status === "upcoming").sort((a, b) => (a.order || 0) - (b.order || 0));
    renderCurrent();
    renderKeptList();
    // the server just said where every game stands: plays this phone kept can go in now if a game reopened,
    // and packages a closed session never heard back about get looked up
    if (!S.share) {
      const kept = new Set(keptAll().filter((p) => p.team === tid).map((p) => p.gid));
      S.games.filter((g) => kept.has(g.id) && g.status !== "final").forEach((g) => resendKept(g.id, true));
      reconcileJournal();
    }
  });

  const h = location.hash.replace("#", "");
  nav(h && h !== "game" ? h : "games");
}

/* Members read the players collection. Families read teams/{t}/public/roster, a copy with
   first name and last initial and no photos, unless the coach chose full names. The rules
   enforce the same split, so short names are not just cosmetic. */
/* a passOnly team's only viewers are signed-in players with a pass, so they get full names (11/29) */
const fullNames = (t) => !!t && (t.shareNames === "full" || t.passOnly === true);
const wantFull = (tid) => !S.share || (!S.namesDenied && !!S.team && S.teamId === tid && fullNames(S.team));
function subscribePlayers(tid) {
  if (S.unsub.players) S.unsub.players();
  const full = wantFull(tid);
  S.playersFull = full;
  if (full) {
    S.unsub.players = db.collection("teams/" + tid + "/players").orderBy("name").onSnapshot((qs) => {
      S.players = cleanAll(qs, cleanPlayer);
      S.playersLoaded = true;
      syncPublicRoster();
      renderCurrent();
    }, () => { if (S.share) { S.namesDenied = true; subscribePlayers(tid); } }); // refused: the short names copy
  } else {
    S.unsub.players = db.doc("teams/" + tid + "/public/roster").onSnapshot((snap) => {
      const ps = (snap.exists && snap.data().players) || {};
      S.players = Object.keys(ps).filter((id) => ps[id] && typeof ps[id] === "object").map((id) => cleanPlayer(id, { name: ps[id].name, num: ps[id].num, active: ps[id].active }))
        .filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));
      renderCurrent();
    }, () => {});
  }
}
let pubRosterSent = null;
function publicRosterOf(players) {
  const o = {};
  players.forEach((p) => (o[p.id] = { name: shortName(p.name), num: p.num || "", active: p.active !== false }));
  return { players: o };
}
/* coach and managers both keep the roster, so whoever's app sees a change keeps the family copy
   in step with it, writing only when it changed */
const canEditRoster = () => !S.share && (S.role === "coach" || S.role === "scorer");
async function syncPublicRoster() {
  if (!canEditRoster() || !S.playersLoaded || !S.team || !S.team.shareOn || !S.teamId) return;
  const want = JSON.stringify(publicRosterOf(S.players));
  if (pubRosterSent === S.teamId + want) return;
  pubRosterSent = S.teamId + want;
  db.doc("teams/" + S.teamId + "/public/roster").set(JSON.parse(want)).catch(() => { pubRosterSent = null; });
}

/* the team colour lifted until it reads on the near black screens (TV reveal, bench view, scorer):
   navy, black or dark green stay themselves on white, but get lighter as text on dark */
function litColor(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || "");
  if (!m) return "#E86B6B";
  const rgb = [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16) / 255);
  // to HSL, then raise the lightness only, so navy stays blue and maroon stays red
  const mx = Math.max(...rgb), mn = Math.min(...rgb), d = mx - mn;
  let h = 0, l = (mx + mn) / 2;
  const sat = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  if (d) { const [r, g, b] = rgb; h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60; if (h < 0) h += 360; }
  const toRgb = (L) => {
    const c = (1 - Math.abs(2 * L - 1)) * sat, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m0 = L - c / 2;
    const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
    return [r + m0, g + m0, b + m0];
  };
  const lin = (c) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  const ratio = (v) => (0.2126 * lin(v[0]) + 0.7152 * lin(v[1]) + 0.0722 * lin(v[2]) + 0.05) / (0.0049 + 0.05); // vs #0B0E12
  let L = l, out = rgb;
  while (ratio(out) < 3.2 && L < 0.92) { L = Math.min(0.92, L + 0.03); out = toRgb(L); } // big text: 3:1 reads
  return "#" + out.map((c) => Math.round(Math.max(0, Math.min(1, c)) * 255).toString(16).padStart(2, "0")).join("");
}
function applyTeamChrome() {
  document.documentElement.style.setProperty("--team", S.team.color || "#7A1E2B");
  document.documentElement.style.setProperty("--team-rv", S.team.color || "#7A1E2B");
  document.documentElement.style.setProperty("--team-lit", litColor(S.team.color || "#7A1E2B"));
  $("ab-teamname").textContent = S.team.name;
  document.title = S.team.name + (SF_HOST ? " · " : " — ") + BRAND;
  document.querySelectorAll("[data-coach]").forEach((n) => { n.hidden = S.role !== "coach"; });
  document.querySelectorAll("[data-member]").forEach((n) => { n.hidden = !canEditRoster(); });
  const bar = $("ab-logo");
  bar.hidden = !S.team.logo;
  if (S.team.logo && bar.src !== S.team.logo) bar.src = S.team.logo;
  document.querySelectorAll("[data-teamlogo]").forEach((img) => {
    img.hidden = !S.team.logo;
    if (S.team.logo && img.src !== S.team.logo) img.src = S.team.logo;
  });
  setAppIcons();
  if (typeof showSheetButtons === "function") showSheetButtons();   // js/reports.js: the Player sheet buttons
  // read-only view: no editing anywhere, no internal notes
  document.querySelectorAll("[data-coach]").forEach((n) => { if (S.share) n.hidden = true; });
  $("ab-signout").hidden = S.share;
  document.querySelector('[data-nav="settings"]').hidden = S.share || S.role !== "coach";
}
function shareClosed() {
  cleanupTeam();
  document.body.classList.remove("shareview");
  $("appbar").hidden = true;
  showView("auth");
  authGo("choice");
  toast("This team's link is turned off");
}

/* ---------------- team logos ---------------- */
const LOGO_MAX = 256;            // longest side we store
const LOGO_BUDGET = 95 * 1024;   // keep the team doc well under Firestore's 1MB

function loadImg(src) {
  return new Promise((res) => {
    if (!src) return res(null);
    const i = new Image();
    i.onload = () => res(i);
    i.onerror = () => res(null);
    i.src = src;
  });
}
/* square canvas, image centred, transparent padding */
function squareCanvas(img, size) {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const x = c.getContext("2d");
  const s = Math.min(size / img.width, size / img.height);
  const w = img.width * s, h = img.height * s;
  x.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
  return c;
}
async function fileToLogo(file) {
  if (!/^image\//.test(file.type)) throw new Error("That file isn't an image.");
  const raw = await new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result);
    r.onerror = () => rej(new Error("Couldn't read that file."));
    r.readAsDataURL(file);
  });
  const img = await loadImg(raw);
  if (!img) throw new Error("Couldn't open that image.");
  for (const size of [LOGO_MAX, 208, 176, 144]) {
    const url = squareCanvas(img, size).toDataURL("image/png");
    if (url.length <= LOGO_BUDGET) return url;
  }
  throw new Error("That image is too detailed to store. Try a simpler PNG.");
}
/* player photos: square centre crop, small JPEG, stored on the player doc (no file hosting on the Spark plan) */
const PHOTO_BUDGET = 22 * 1024;
function coverCanvas(img, size) {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const x = c.getContext("2d");
  const s = Math.max(size / img.width, size / img.height);
  const w = img.width * s, h = img.height * s;
  x.drawImage(img, (size - w) / 2, (size - h) / 2 * 0.6, w, h); // bias toward the top: faces sit high in portraits
  return c;
}
async function fileToPhoto(file) {
  if (!/^image\//.test(file.type)) throw new Error("That file isn't an image.");
  const raw = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(new Error("Couldn't read that file.")); r.readAsDataURL(file); });
  const img = await loadImg(raw);
  if (!img) throw new Error("Couldn't open that image.");
  for (const size of [176, 144, 120, 96]) {
    for (const q of [0.82, 0.7, 0.6]) {
      const url = coverCanvas(img, size).toDataURL("image/jpeg", q);
      if (url.length <= PHOTO_BUDGET) return url;
    }
  }
  throw new Error("Couldn't shrink that photo enough. Try a tighter crop.");
}
const playerPhoto = (p) => (p && typeof p.photo === "string" && (IMG_B64.test(p.photo) || (typeof DEMO_MODE !== "undefined" && DEMO_MODE && /^https:\/\/randomuser\.me\/api\/portraits\/(men|women)\/\d{1,3}\.jpg$/.test(p.photo))) ? p.photo : "");
function avatarHtml(p, cls) {
  const ph = playerPhoto(p);
  return ph ? `<img class="${cls}" src="${ph}" alt="">` : "";
}
async function setLogo(field, file) {
  const err = $("logo-err");
  err.textContent = "";
  try {
    const url = await fileToLogo(file);
    await db.doc("teams/" + S.teamId).update({ [field]: url });
    toast(field === "logo" ? "Logo saved" : "Wordmark saved");
  } catch (e) {
    err.textContent = e.message || "Couldn't save that image.";
  }
}
/* browser tab + home screen icons, logo on the team colour */
async function setAppIcons() {
  const logo = S.team && (S.team.logo || S.team.mark);
  if (!logo || setAppIcons._src === logo) return;
  setAppIcons._src = logo;
  const img = await loadImg(logo);
  if (!img) return;
  const paint = (size, pad, radius) => {
    const c = document.createElement("canvas");
    c.width = c.height = size;
    const x = c.getContext("2d");
    x.fillStyle = (S.team && S.team.color) || "#7A1E2B";
    const r = radius;
    x.beginPath();
    x.moveTo(r, 0); x.arcTo(size, 0, size, size, r); x.arcTo(size, size, 0, size, r);
    x.arcTo(0, size, 0, 0, r); x.arcTo(0, 0, size, 0, r); x.closePath(); x.fill();
    const inner = size - pad * 2;
    const s = Math.min(inner / img.width, inner / img.height);
    const w = img.width * s, h = img.height * s;
    x.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
    return c.toDataURL("image/png");
  };
  const put = (rel, href, sizes) => {
    let link = document.querySelector(`link[rel="${rel}"]`);
    if (!link) { link = document.createElement("link"); link.rel = rel; document.head.appendChild(link); }
    if (sizes) link.sizes = sizes;
    link.href = href;
  };
  put("icon", paint(64, 6, 12));
  put("apple-touch-icon", paint(180, 16, 36), "180x180");
}

function statDefs() { return (S.team && S.team.statDefs && S.team.statDefs.length ? S.team.statDefs : DEFAULT_STATS); }
/* What one play of a stat counts toward a TOTAL. A coach can make a play count extra (Settings,
   Stats tracked; the Aces count a charge taken 3 and a charge attempt 2). The count of one stat
   never changes ("CHG 2" is two charges); every total of plays adds up playPts. A stat that is not
   on the list any more counts 1. */
function playPts(key) {
  const m = S.team && S.team.statPts;
  return m && Object.prototype.hasOwnProperty.call(m, key) && m[key] > 1 ? m[key] : 1;   // own keys only: a stat called "toString" is still 1
}
const ptsOf = (t) => Object.keys(t || {}).reduce((n, k) => n + (t[k] || 0) * playPts(k), 0);            // {stat: count} to a total
const defPts = (defs, t) => defs.reduce((a, sd) => a + ((t && t[sd.key]) || 0) * playPts(sd.key), 0);    // same, only the stats on the board
const evPts = (evs) => (evs || []).reduce((n, e) => n + playPts(e.stat), 0);                               // a list of plays to a total
function ptsNote() {
  const m = (S.team && S.team.statPts) || {}, defs = statDefs();
  const w = Object.keys(m).filter((k) => playPts(k) > 1).map((k) => {
    const d = defs.find((x) => x.key === k);
    if (d) return { i: defs.indexOf(d), t: d.label + " count " + playPts(k) };
    const old = DEFAULT_STATS.find((x) => x.key === k);   // taken off the list: still counts in old games
    return { i: 99, t: (old ? old.label : k) + " (not on the board) count " + playPts(k) };
  }).sort((a, b) => a.i - b.i).map((x) => x.t);
  return w.length ? "In the totals, " + w.join(" and ") + "." : "";
}
function activePlayers() { return S.players.filter((p) => p.active !== false); }
function playerName(pid) { const p = S.players.find((x) => x.id === pid); return p ? p.name : "?"; }
function playerNum(pid) { const p = S.players.find((x) => x.id === pid); return p && p.num !== "" && p.num != null ? p.num : null; }
function byNumber(a, b) {
  const an = parseInt(a.num, 10), bn = parseInt(b.num, 10);
  if (isFinite(an) && isFinite(bn)) return an - bn;
  if (isFinite(an)) return -1;
  if (isFinite(bn)) return 1;
  return a.name.localeCompare(b.name);
}
function nmCell(pid, name, extra) {
  const num = playerNum(pid);
  return `<td class="nm nm-link" data-pp="${pid}">${num != null ? `<span class="jno">#${esc(num)}</span> ` : ""}${esc(name)}${extra || ""}</td>`;
}
function wireProfileLinks(root) {
  root.querySelectorAll(".nm-link").forEach((td) =>
    td.addEventListener("click", () => openPlayer(td.dataset.pp))
  );
}

const PERIODS = [[1, "Q1"], [2, "Q2"], [3, "Q3"], [4, "Q4"], [5, "OT"]];
function periodLabel(f) {
  if (f === "1H") return "1st half";
  if (f === "2H") return "2nd half";
  if (typeof f === "number" && f > 5) return "OT" + (f - 4);
  return (PERIODS.find(([k]) => k === f) || [0, "Q?"])[1];
}
/* board filter value -> list of periods (null = whole game) */
function filterPeriods(f) {
  if (!f) return null;
  if (f === "1H") return [1, 2];
  if (f === "2H") return [3, 4];
  return [f];
}

/* ---------------- seasons, dates, results ---------------- */
function defaultSeason(d) {
  d = d || new Date();
  const start = d.getMonth() >= 6 ? d.getFullYear() : d.getFullYear() - 1; // July starts a season
  return start + "-" + String((start + 1) % 100).padStart(2, "0");
}
function seasonOf(g) {
  if (g.season) return g.season;
  const m = /(\d{4}-\d{2})/.exec(g.label || "");
  if (m) return m[1];
  if (g.date) return defaultSeason(new Date(g.date + "T12:00:00"));
  return defaultSeason(new Date(g.order || Date.now()));
}
const TYPES = [["game", "Games"], ["scrimmage", "Scrimmages"], ["practice", "Practices"]];
const gtype = (g) => g.type || "game";
/* scrimmages and practices never count: not in the record, the season numbers, the season box score or
   a player's season (Adam 12/3: "make a note somehow that the games that happened were scrimmage") */
const kindWord = (g) => (gtype(g) === "game" ? null : gtype(g) === "practice" ? "Practice" : "Scrimmage");
const NOCOUNT = "Doesn't count in the record, the season stats or the season box score";
function kindCount(games) {
  const n = (k) => games.filter((g) => gtype(g) === k).length;
  const nS = n("scrimmage"), nP = n("practice");
  return [nS ? nS + (nS === 1 ? " scrimmage" : " scrimmages") : null, nP ? nP + (nP === 1 ? " practice" : " practices") : null].filter(Boolean).join(" and ");
}
function resultOf(g) {
  if (g.us == null || g.them == null || g.us === "" || g.them === "") return null;
  const u = +g.us, t = +g.them;
  return u > t ? "W" : u < t ? "L" : "T";
}
function resultText(g) {
  const r = resultOf(g);
  return r ? `${r} ${g.us}-${g.them}` : "";
}
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function fmtDate(iso, withYear) {
  if (!iso) return "";
  const d = new Date(iso + "T12:00:00");
  if (isNaN(d)) return "";
  return MONTHS[d.getMonth()] + " " + d.getDate() + (withYear ? ", " + d.getFullYear() : "");
}
function todayIso() {
  const d = new Date();
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}
function oppLine(g) {
  const pre = g.loc === "away" ? "@ " : g.loc === "home" ? "vs " : "";
  return pre + g.opponent;
}
function gameTeamSum(g) {
  let n = 0;
  if (g.totals) Object.values(g.totals).forEach((m) => (n += ptsOf(m)));
  return n;
}

/* ---------------- scope (season / career / type) ---------------- */
function seasonsAvailable() {
  return [...new Set([defaultSeason()].concat(S.games.map(seasonOf)))].sort().reverse();   // this season always listed, first
}
function activeSeason() {
  const list = seasonsAvailable();
  const s = S.scope.season;
  if (s === "career" || (s && list.includes(s))) return s;
  // this season (Adam, 11/28: last season's numbers belong under its own chip, not on top)
  return defaultSeason();
}
function scopedGames(opts) {
  const season = activeSeason();
  const type = (opts && opts.type) || S.scope.type;
  return S.games.filter((g) =>
    (season === "career" || seasonOf(g) === season) && (type === "all" || gtype(g) === type)
  );
}
function renderScopeChips(host, rerender) {
  host.innerHTML = "";
  const seasons = seasonsAvailable();
  const cur = activeSeason();
  const mk = (label, on, fn) => {
    const c = el("button", "chip" + (on ? " on" : ""), esc(label));
    c.onclick = () => { fn(); rerender(); };
    host.appendChild(c);
  };
  if (seasons.length) {
    host.appendChild(el("span", "chiplab", "Season"));
    seasons.forEach((s) => mk(s, cur === s, () => (S.scope.season = s)));
    if (seasons.length > 1) mk("Career", cur === "career", () => (S.scope.season = "career"));
  }
  const inSeason = S.games.filter((g) => cur === "career" || seasonOf(g) === cur);
  // Games is always there and always the default, even before the first real game: a season of only
  // scrimmages used to switch the page to Scrimmages, so the scrimmage numbers read like the season
  const types = [...new Set(["game"].concat(inSeason.map(gtype)))];
  if (S.scope.type !== "all" && !types.includes(S.scope.type)) S.scope.type = "game";
  if (types.length > 1) {
    host.appendChild(el("span", "chiplab chipgap", "Show"));
    TYPES.filter(([k]) => types.includes(k)).forEach(([k, lb]) => mk(lb, S.scope.type === k, () => (S.scope.type = k)));
    mk("All", S.scope.type === "all", () => (S.scope.type = "all"));
  }
  renderScopeNote($(host.id + "-note"), inSeason);
}
/* "games", or "scrimmages" / "practices" when that's all the page is showing */
const scopeUnit = (n) => { const t = S.scope.type, w = t === "scrimmage" ? "scrimmage" : t === "practice" ? "practice" : "game"; return n === 1 ? w : w + "s"; };
/* one line under the chips saying what is and isn't counted */
function renderScopeNote(note, inSeason) {
  if (!note) return;
  const extra = inSeason.filter((g) => gtype(g) !== "game");
  const played = inSeason.filter((g) => gtype(g) === "game").length;
  const what = kindCount(extra);
  const t = S.scope.type;
  note.hidden = !extra.length;
  if (!extra.length) return;
  note.innerHTML = t === "game"
    ? `<b>Games only.</b> The ${esc(what)} don't count here.` + (played ? "" : " No games played yet.")
    : t === "all"
      ? `<b>Games and ${esc(what)} together.</b> Only games count for real.`
      : `<b>${esc(t === "practice" ? "Practices" : "Scrimmages")} only.</b> ${esc(NOCOUNT)}.`;
}

/* ---------------- CSV ---------------- */
function csvCell(v) {
  let s = String(v ?? "");
  if (/^[=+\-@\t\r]/.test(s) && !/^-\d+(\.\d+)?$/.test(s)) s = "'" + s;
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
function downloadCsv(name, rows) {
  const csv = rows.map((r) => r.map(csvCell).join(",")).join("\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  a.download = name.replace(/[^\w.-]+/g, "-").toLowerCase() + ".csv";
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  toast("CSV saved");
}

/* rows qualify for a per-minute ranking with at least this share of the top minutes */
const QUALIFY_SHARE = 0.2;

/* rows from a game's totals cache (finalized/imported games) */
function cachedRows(g) {
  const defs = statDefs();
  return Object.keys(g.totals || {}).map((pid) => {
    const t = g.totals[pid];
    const sum = defPts(defs, t);
    const min = (g.minutes || {})[pid];
    return { pid, t, sum, min, apm: min > 0 ? sum / min : null };
  });
}
/* who won a finalized game's board */
function winnerOf(g) {
  if (g.status !== "final" || !g.totals) return null;
  const rows = cachedRows(g).filter((r) => r.sum > 0);
  if (!rows.length) return null;
  const anyMin = rows.some((r) => r.min != null);
  rows.sort((a, b) => (anyMin ? ((b.apm ?? -1) - (a.apm ?? -1)) || b.sum - a.sum : b.sum - a.sum));
  return rows[0];
}

/* ================================================================
   NAV / VIEWS
================================================================ */
const VIEWS = ["auth", "games", "game", "player", "season", "roster", "settings"];
function showView(v) {
  VIEWS.forEach((k) => ($("view-" + k).hidden = k !== v));
  document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("on", t.dataset.nav === v));
  $("lastevent").hidden = !(v === "game" && S.gtab === "tally" && S.undoStack.length > 0);
}
/* off the game screen: stop listening to it, stop telling the crew this phone is on it, and drop
   this phone's Undo list (it belongs to that game) */
function leaveGame() {
  crewAway();
  ["events", "game", "lineup", "gpriv"].forEach((k) => { if (S.unsub[k]) { S.unsub[k](); S.unsub[k] = null; } });
  resetOppRoster();
  setTimeout(keepAwake, 0);
  clearInterval(hbTimer); hbTimer = null;
  if (S.clockTimer) { clearInterval(S.clockTimer); S.clockTimer = null; }
  if (!$("benchview").hidden) closeBenchView();
  if (!$("coachsheet").hidden) closeCoachSheet();
  ["chooser", "court"].forEach((id) => { if ($(id)) $(id).hidden = true; });
  S.game = null; S.gameId = null; S.events = []; S.lineup = []; S.lineupFor = null; S.eventsFor = null; S.undoStack = []; S.gpriv = { notes: {}, crew: {} };
  $("lastevent").hidden = true;
  document.body.classList.remove("gamemode");
  renderNetPill();
}
function nav(v) {
  if (v.startsWith("game/")) { openGame(v.slice(5)); return; }
  if (!VIEWS.includes(v) || v === "player") v = "games";
  const was = VIEWS.find((k) => !$("view-" + k).hidden);
  location.hash = v;
  if (v !== "game" && S.gameId) leaveGame();
  if (v === "settings") { setDirty.team = false; setDirty.std = false; } // a fresh visit shows what's saved
  showView(v);
  renderCurrent();
  if (was !== v) window.scrollTo(0, 0);   // another tab starts at its top
}
window.addEventListener("hashchange", () => {
  const h = location.hash.replace("#", "");
  if (h && h !== "game" && h !== "player") nav(h);
});
document.querySelectorAll("[data-nav]").forEach((t) => t.addEventListener("click", () => nav(t.dataset.nav)));

function renderCurrent() {
  if (!S.team) return;
  const v = VIEWS.find((k) => !$("view-" + k).hidden);
  if (v === "games") renderGames();
  else if (v === "game") renderGame();
  else if (v === "player") renderPlayer();
  else if (v === "season") renderSeason();
  else if (v === "roster") renderRoster();
  else if (v === "settings") renderSettings();
}

/* ================================================================
   GAMES LIST
================================================================ */
function renderLastGame(games) {
  games = games || S.games;
  const host = $("lastgame");
  const g = games.find((x) => x.status === "final" && x.totals && gtype(x) === "game");
  host.hidden = !g;
  if (!g) return;
  const w = winnerOf(g);
  const tot = gameTeamSum(g);
  const res = resultOf(g);
  const prev = games.filter((x) => x.status === "final" && x.totals && gtype(x) === "game" && x !== g).slice(0, 5);
  const avg = prev.length ? prev.reduce((a, x) => a + gameTeamSum(x), 0) / prev.length : null;
  host.innerHTML =
    (S.team.logo ? `<img class="lg-logo" src="${S.team.logo}" alt="">` : "") +
    `<div class="lg-main"><div class="lg-kick">Last time out</div>` +
    `<div class="lg-opp">${esc(oppLine(g))}${res ? ` <span class="result r${res}">${esc(resultText(g))}</span>` : ""}</div>` +
    `<div class="lg-sub">${esc([fmtDate(g.date, true), w ? "Board winner " + shortName(playerName(w.pid)) + (w.apm != null ? " " + fmtApm(w.apm) : "") : null].filter(Boolean).join(" · "))}</div></div>` +
    `<div class="lg-num"><b>${tot}</b><span>plays${g.goal > 0 ? ` · goal ${g.goal}` : avg != null ? ` · avg ${avg.toFixed(0)}` : ""}</span></div>`;
  host.onclick = () => openGame(g.id);
}

function renderUpcoming() {
  const host = $("upcoming");
  if (!host) return;
  const ups = S.share ? [] : (S.upcoming || []);
  host.hidden = !ups.length;
  if (!ups.length) { host.innerHTML = ""; return; }
  const shown = S.upAll ? ups : ups.slice(0, 3);
  host.innerHTML = `<div class="seasonhead"><span>Coming up</span><b>${ups.length}</b></div>` +
    shown.map((g) => `<div class="gamerow uprow" data-up="${esc(g.id)}"><div class="grow"><div class="opp">${esc(oppLine(g))}</div>` +
      `<div class="sub">${esc([fmtDate(g.date), g.time, g.tag, ddLine(g)].filter(Boolean).join(" · "))}</div></div>` +
      `<span class="pill final">Start</span></div>`).join("") +
    (ups.length > 3 ? `<button class="btn plain sm block" id="up-more" style="margin:6px 0">${S.upAll ? "Show fewer" : "Show all " + ups.length}</button>` : "");
  host.querySelectorAll("[data-up]").forEach((r) => { r.onclick = () => askStartUpcoming(r.dataset.up); });
  const more = $("up-more");
  if (more) more.onclick = () => { S.upAll = !S.upAll; renderUpcoming(); };
}
/* "Stop #5, under 15" / "Daily Double: #5 and #12, under 25" for a game that has one set, else "" */
function ddLine(g) {
  if (!g || !g.dd) return "";
  return ddName(g) + (g.dd.nums.length === 1 ? "" : ": " + ddNames(g, (n) => "#" + n)) + ", under " + g.dd.max;
}
function askStartUpcoming(id) {
  const g = (S.upcoming || []).find((x) => x.id === id);
  if (!g) return;
  const acts = [{ label: "Start game", cb: () => { startUpcoming(g); } }];
  // the Daily Double can be set days ahead (Adam, 12/23): the same two boxes the scorer's menu opens
  if (!SF_HOST) acts.unshift({ label: g.dd ? "Change the Daily Double" : "Set the Daily Double", cls: "plain", cb: () => { openDailyDouble(g); return false; } });
  if (S.role === "coach") acts.unshift({ label: "Take off the schedule", cls: "plain danger", cb: () => {
    db.doc("teams/" + S.teamId + "/games/" + g.id).delete().then(() => toast("Taken off the schedule")).catch(() => toast("Couldn't save, check signal"));
  } });
  modal("Start this game?", `<p style="margin:0"><b>${esc(oppLine(g))}</b><br>${esc([fmtDate(g.date, true), g.time].filter(Boolean).join(" · "))}</p>` +
    (ddLine(g) ? `<p style="margin:8px 0 0"><b>${esc(ddLine(g))}</b></p>` : "") +
    `<p class="muted" style="margin:10px 0 0">Starting it makes it the live game, so everyone keeping stats can open it.</p>`, acts);
}
// A scheduled game becomes the live game. Any member can do this (the rules let members update a game
// that isn't final), so the managers can start it when the coach isn't on the board.
function startUpcoming(g) {
  const twin = S.games.find((x) => x.status !== "final" && x.date === g.date && (x.opponent || "").trim().toLowerCase() === (g.opponent || "").trim().toLowerCase());
  if (twin) { openGame(twin.id); return; }
  db.doc("teams/" + S.teamId + "/games/" + g.id).update({
    status: "live", source: "live", label: "",
    // only the status: a scheduled game has no minutes or clock yet, and a phone that tapped Start
    // with no signal (after someone else already started it) must not wipe them when it reconnects
    order: Date.parse((g.date || todayIso()) + "T12:00:00") + (Date.now() % 86400000) / 1000
  }).catch(() => toast("Couldn't start the game, check signal"));
  openGame(g.id);
}
/* the tag under a game, unless it only repeats "Scrimmage" or "Practice" shown next to it */
function tagLine(g) {
  const t = g.tag || (g.label && !/imported/.test(g.label) ? g.label : null);
  return t && gtype(g) !== "game" && String(t).trim().toLowerCase() === gtype(g) ? null : t;
}
/* the Games page shows one season at a time: this season unless another is picked (Adam, 11/28:
   last season's games "should be somewhere else"). Chips for every season with games. */
function gamesSeason() {
  const cur = defaultSeason();
  const have = [...new Set(S.games.map(seasonOf))];
  return S.gamesSeason && (S.gamesSeason === cur || have.includes(S.gamesSeason)) ? S.gamesSeason : cur;
}
function renderGames() {
  const cur = defaultSeason(), sel = gamesSeason();
  const seasons = [...new Set([cur].concat(S.games.map(seasonOf)))].sort().reverse();
  const chips = $("games-seasons");
  chips.innerHTML = "";
  chips.hidden = seasons.length < 2;
  seasons.forEach((ss) => {
    const c = el("button", "chip" + (ss === sel ? " on" : ""), esc(ss) + (ss === cur ? " <span>this season</span>" : ""));
    c.onclick = () => { S.gamesSeason = ss; renderGames(); };
    chips.appendChild(c);
  });
  // a game still going is always listed, whichever season is picked (reviewer: a live game vanished
  // after someone looked at last season's chip)
  const shown = S.games.filter((g) => seasonOf(g) === sel || g.status !== "final");
  renderLastGame(shown.filter((g) => seasonOf(g) === sel));
  if (sel === cur) renderUpcoming(); else { $("upcoming").hidden = true; }
  const list = $("gamelist");
  list.innerHTML = "";
  const ups = !S.share && sel === cur && (S.upcoming || []).length > 0;
  $("games-empty").hidden = S.games.length > 0 || ups;
  const none = $("games-none-season");
  none.hidden = !(S.games.length > 0 && !shown.length);
  none.textContent = sel === cur ? `No ${cur} games played yet.` + (seasons.length > 1 ? ` Last season is under ${seasons.find((x) => x !== cur)} above.` : "") : "";
  list.hidden = !shown.length;
  // each season: its games, then the scrimmages and practices under their own heading, since they don't count
  [...new Set(shown.map(seasonOf))].forEach((season) => {
    const games = S.games.filter((x) => seasonOf(x) === season && gtype(x) === "game");
    const w = games.filter((x) => resultOf(x) === "W").length;
    const l = games.filter((x) => resultOf(x) === "L").length;
    list.appendChild(el("div", "seasonhead",
      `<span>${esc(season)}</span>${w + l ? `<b>${w}-${l}</b>` : ""}`));
    const inS = shown.filter((g) => seasonOf(g) === season);
    inS.filter((g) => gtype(g) === "game").forEach((g) => gameRow(g, true));
    const extra = inS.filter((g) => gtype(g) !== "game");
    if (!extra.length) return;
    const one = extra.every((g) => gtype(g) === gtype(extra[0]));
    const lb = one ? (gtype(extra[0]) === "practice" ? "Practices" : "Scrimmages") : "Scrimmages and practices";
    list.appendChild(el("div", "kindhead", `<span>${lb}</span><i>Don't count in the record or the season stats</i>`));
    extra.forEach((g) => gameRow(g, one));
  });
  function gameRow(g, sameKind) {
    const r = el("div", "gamerow");
    const status = g.status === "final" ? (g.source === "import" ? "import" : "final") : "live";
    const win = winnerOf(g);
    const tot = gameTeamSum(g);
    const goalHit = g.goal > 0 && g.status === "final" ? tot >= g.goal : null;
    const sub = [
      fmtDate(g.date),
      sameKind ? null : kindWord(g), // the heading above already says it
      tagLine(g),
      win ? "Board: " + shortName(playerName(win.pid)) : null,
      goalHit === true ? "Goal hit" : goalHit === false ? "Goal missed" : null,
      g.hasNote && !S.share ? "Note" : null
    ].filter(Boolean).join(" · ");
    const res = resultOf(g);
    r.innerHTML =
      `<div class="grow"><div class="opp">${esc(oppLine(g))}</div>` +
      `<div class="sub">${esc(sub)}</div></div>` +
      (res ? `<span class="result r${res}">${esc(resultText(g))}</span>` : "") +
      (status === "live" ? `<span class="pill live">live</span>` : "") +
      `<div class="tot">${tot || ""}</div>`;
    r.onclick = () => openGame(g.id);
    list.appendChild(r);
  }
}

function gameFormHtml(g) {
  g = g || {};
  const opt = (v, cur, label) => `<option value="${v}"${cur === v ? " selected" : ""}>${label}</option>`;
  return `
    <div class="field"><label>Opponent or session</label><input id="m-opp" value="${esc(g.opponent || "")}" placeholder="Radnor"></div>
    <div class="row" style="gap:10px">
      <div class="field grow"><label>Date</label><input type="date" id="m-date" value="${esc(g.date || (g.id ? "" : todayIso()))}"></div>
      <div class="field grow"><label>Where</label><select id="m-loc">
        ${opt("home", g.loc || "home", "Home")}${opt("away", g.loc, "Away")}${opt("neutral", g.loc, "Neutral")}
      </select></div>
    </div>
    <div class="row" style="gap:10px">
      <div class="field grow"><label>Type</label><select id="m-type">
        ${opt("game", gtype(g), "Game")}${opt("scrimmage", gtype(g), "Scrimmage")}${opt("practice", gtype(g), "Practice")}
      </select></div>
      <div class="field grow"><label>Team goal</label><input id="m-goal" inputmode="numeric" value="${esc(g.goal != null ? g.goal : (S.team.goal || ""))}" placeholder="Plays"></div>
    </div>
    <div class="field"><label>Tag (optional)</label><input id="m-tag" value="${esc(g.tag || "")}" placeholder="Holiday tourney, playoffs"></div>`;
}
function readGameForm(editing) {
  const date = $("m-date").value || (editing ? "" : todayIso());
  const goal = parseInt($("m-goal").value, 10);
  return {
    opponent: $("m-opp").value.trim(),
    date,
    season: date ? defaultSeason(new Date(date + "T12:00:00")) : "",
    loc: $("m-loc").value,
    type: $("m-type").value,
    goal: isFinite(goal) && goal > 0 ? goal : null,
    tag: $("m-tag").value.trim()
  };
}

let justCreated = null; // the game this phone just started: {id, core, at, retried}
function startGame(f) {
  // the id is made on the phone, so the game opens right away even with no signal
  const ref = db.collection("teams/" + S.teamId + "/games").doc();
  const core = { ...f, label: "", status: "live", source: "live", order: Date.parse(f.date + "T12:00:00") + (Date.now() % 86400000) / 1000 };
  ref.set({
    ...core,
    minutes: {},
    minAcc: {},
    oncourt: {},
    clock: { running: false, since: 0, elapsed: 0, lastSettle: 0 }
  }).catch(() => toast("Couldn't save the game, check signal"));
  justCreated = { id: ref.id, core, at: Date.now(), retried: false };
  openGame(ref.id);
}
$("btn-newgame").onclick = () => {
  modal("New game", gameFormHtml(null), [{ label: "Start game", cb: () => {
    const f = readGameForm();
    if (!f.opponent) { toast("Type the opponent"); return false; }
    // two live games against the same team on the same day split the crew: half score in one, half in the other
    const twin = S.games.find((x) => x.status !== "final" && x.date === f.date && (x.opponent || "").trim().toLowerCase() === f.opponent.toLowerCase());
    const sched = !twin && (S.upcoming || []).find((x) => x.date === f.date && (x.opponent || "").trim().toLowerCase() === f.opponent.toLowerCase());
    if (sched) { startUpcoming(sched); return; }
    if (!twin) { startGame(f); return; }
    setTimeout(() => modal("That game is already started",
      `<p style="margin:0">There is already a live game against <b>${esc(twin.opponent)}</b> on ${esc(fmtDate(f.date))}. Everyone should score in the same one.</p>`,
      [{ label: "Start another", cls: "plain", cb: () => { startGame(f); } },
       { label: "Open that game", cb: () => { openGame(twin.id); } }]), 0);
  } }]);
};

$("btn-editgame").onclick = () => {
  const g = S.game;
  if (!g) return;
  const shown = { us: g.us ?? null, them: g.them ?? null }; // what the dialog opened with
  modal("Edit game", gameFormHtml(g) + `
    <div class="field"><label>Final score</label>
      <div class="row" style="gap:8px;flex-wrap:nowrap">
        <input id="m-us" inputmode="numeric" value="${esc(g.us ?? "")}" placeholder="Us" style="text-align:center">
        <span style="font-weight:800">to</span>
        <input id="m-them" inputmode="numeric" value="${esc(g.them ?? "")}" placeholder="Them" style="text-align:center">
      </div>
    </div>
    <div class="m-danger"><button type="button" class="btn plain sm danger" id="m-delgame">Delete this game</button></div>`, [{ label: "Save", cb: () => {
    const f = readGameForm(true);
    if (!f.opponent) { toast("Type the opponent"); return false; }
    const u = { opponent: f.opponent, loc: f.loc, type: f.type, tag: f.tag };
    u.goal = f.goal == null ? FieldValue.delete() : f.goal;
    if (f.date && f.date !== g.date) {
      u.date = f.date; u.season = f.season;
      u.order = Date.parse(f.date + "T12:00:00") + (Date.now() % 86400000) / 1000;
    }
    // the score: only what the coach changed, and as a change, so a basket another phone adds
    // while this dialog is open isn't rolled back
    ["us", "them"].forEach((side) => {
      const v = parseInt($("m-" + side).value, 10), was = shown[side];
      if (!isFinite(v)) { if (was != null) u[side] = FieldValue.delete(); return; }
      if (v === was) return;
      u[side] = typeof was === "number" ? inc(v - was) : v;
    });
    db.doc("teams/" + S.teamId + "/games/" + g.id).update(u).catch(() => toast("Couldn't save, check signal"));
    toast("Game saved");
  } }]);
  $("m-delgame").onclick = () => confirmDeleteGame(g);
};

/* ---------------- delete a game (coach) ----------------
   Every play, shot, sub, note and the game itself. Needs signal: the list of what to delete comes
   from the server, so nothing is left behind. */
function confirmDeleteGame(g) {
  const when = g.date ? " on " + fmtDate(g.date) : "";
  modal("Delete this game?",
    `<p style="margin:0"><b>${esc(oppLine(g))}${esc(when)}</b>${resultText(g) ? " · " + esc(resultText(g)) : ""}</p>` +
    `<p style="margin:10px 0 0">This removes the score, every play, shot, foul and note for this game, on every phone. It can't be undone.</p>` +
    `<p class="muted" style="margin:8px 0 0">Want a copy first? Settings, Download backup. A backup can put it back later.</p>`,
    [{ label: "Delete game", cls: "danger", wait: true, cb: async () => {
      const ok = await deleteGame(g.id);
      if (!ok) return false;
      toast("Game deleted");
      nav("games");
    } }]);
}
async function gameSubDocs(gid) {
  const base = "teams/" + S.teamId + "/games/" + gid;
  const SRV = DEMO_MODE ? undefined : { source: "server" };
  const cols = ["events", "lineup", "private", "pkgs"];
  const snaps = await Promise.all(cols.map((c) => db.collection(base + "/" + c).get(SRV)));
  return snaps.flatMap((qs, i) => qs.docs.map((d) => db.doc(base + "/" + cols[i] + "/" + d.id)));
}
async function commitInChunks(ops) {
  for (let i = 0; i < ops.length; i += 400) {
    const b = db.batch();
    ops.slice(i, i + 400).forEach((f) => f(b));
    await b.commit();
  }
}
async function deleteGame(gid) {
  if (!DEMO_MODE && !navigator.onLine) { toast("Deleting a game needs signal"); return false; }
  try {
    const refs = await gameSubDocs(gid);
    await commitInChunks(refs.map((r) => (b) => b.delete(r)));
    await db.doc("teams/" + S.teamId + "/games/" + gid).delete();
  } catch (e) {
    toast("Couldn't delete it, check signal and try again");
    return false;
  }
  delete lineupCache[gid]; delete liveEvCache[gid];
  return true;
}

/* ================================================================
   GAME VIEW (tally / minutes / board)
================================================================ */
function openGame(gid, back) {
  let routed = false;
  const same = back && S.gameId === gid;
  S.gameId = gid;
  S.gamesSeason = null;   // back on Games: this season again, not a season picked earlier
  S.undoStack = [];
  if (!same) S.boardPeriod = 0;   // back from a player's page: the same quarter as before
  location.hash = "game";
  showView("game");
  if (!back) window.scrollTo(0, 0);
  if (S.unsub.game) S.unsub.game();
  if (S.unsub.events) S.unsub.events();
  S.unsub.game = db.doc("teams/" + S.teamId + "/games/" + gid).onSnapshot((snap) => {
    if (!snap.exists) {
      // A game this phone started seconds ago can be reported "not there" when the answer to
      // "does it exist?" crosses the save on the wire. Say it once more (core fields only, merged,
      // so nothing a manager already did is touched) rather than bounce the coach back to Games
      // with a game that everyone else can see and they can't.
      const jc = justCreated && justCreated.id === gid ? justCreated : null;
      if (jc && !jc.retried && Date.now() - jc.at < 20000) {
        jc.retried = true;
        db.doc("teams/" + S.teamId + "/games/" + gid).set(jc.core, { merge: true }).catch(() => {});
        return;
      }
      if (jc) toast("That game didn't save. Look in Games before you start it again.");
      S.game = null;   // it's gone: leaving it must not write its crew doc back
      nav("games"); return;
    }
    S.game = cleanGame(snap.id, snap.data());
    if (!S.game) { nav("games"); return; }
    // a finished game opens on its box score, not a locked scorer (only on the first look, so a game
    // finalized while someone is on it doesn't throw them off their screen)
    if (!routed) { routed = true; if (S.game.status === "final" && S.gtab !== "board") setGtab("board"); }
    watchOppRoster();
    renderGame();
    // the server says this game is open: plays this phone kept while it was final go in now
    // an open game: plays this phone kept while it was final can go in now (resendKept asks the server)
    if (S.game.status !== "final") resendKept(S.game.id, true);
  });
  S.unsub.events = db
    .collection("teams/" + S.teamId + "/games/" + gid + "/events")
    .orderBy("ts")
    .onSnapshot((qs) => {
      S.events = cleanAll(qs, cleanEvent);
      S.eventsFor = gid;   // this game's hustle plays are in (js/reports.js waits for them before the pregame checklist)
      if (!(qs.metadata && qs.metadata.fromCache)) healTotals();
      renderGame();
    });
  if (S.unsub.gpriv) S.unsub.gpriv();
  S.gpriv = { notes: {}, crew: {} };
  S.crewHeardAt = 0;
  if (!S.share) {
    S.unsub.gpriv = db.collection("teams/" + S.teamId + "/games/" + gid + "/private").onSnapshot((qs) => {
      const o = { notes: {}, crew: {} };
      qs.docs.forEach((d) => { if (d.id === "notes" || d.id === "crew") o[d.id] = d.data() || {}; });
      S.gpriv = o;
      if (!(qs.metadata && qs.metadata.fromCache)) {
        S.crewHeardAt = Date.now();
        // the crew still shows plays held on this phone that are gone (sent, or expired): say 0
        const me = o.crew && o.crew.devices && o.crew.devices[deviceId()];
        if (me && me.unsent > 0 && !keptFor(gid).length) unsentChanged(S.teamId, gid);
      }
      renderGame();
    }, () => {});
  }
  if (S.unsub.lineup) S.unsub.lineup();
  S.lineup = []; S.lineupFor = null;
  S.unsub.lineup = db
    .collection("teams/" + S.teamId + "/games/" + gid + "/lineup")
    .orderBy("ts")
    .onSnapshot((qs) => {
      S.lineup = cleanAll(qs, cleanLineup);
      S.lineupFor = gid;   // this game's log is in
      renderGame();
    }, () => {});
  setGtab(S.game && S.game.status === "final" ? "board" : (lsGet("ab_gtab") || "scorer"));
  setTimeout(() => {
    if (S.game && S.game.id === gid && S.game.status !== "final") {
      // a phone that was on Hustle last week shouldn't quietly be "on Hustle" tonight
      const asked = lsGet("ab_job_game") === gid;
      if (!DEMO_MODE && !S.share && !asked && lsGet("ab_job")) chooseJob(true); else chooseJob(false);
      lsSet("ab_job_game", gid);
      applyJob(); startHeartbeat(); keepAwake();
    }
  }, 900);
}
$("btn-backgames").onclick = () => nav("games");

document.querySelectorAll("[data-gtab]").forEach((b) => b.addEventListener("click", () => setGtab(b.dataset.gtab)));
function setGtab(t) {
  if (S.share) t = "board"; // families get the board, not the tally screen
  S.gtab = t;
  if (!S.share && t !== "board") lsSet("ab_gtab", t); // each phone reopens on its own job
  document.querySelectorAll(".subtab").forEach((b) => b.classList.toggle("on", b.dataset.gtab === t));
  ["scorer", "tally", "bench", "log", "minutes", "board"].forEach((k) => ($("gtab-" + k).hidden = k !== t));
  if (typeof setGameMode === "function") setGameMode();
  renderGame();
}

function eventTotals(periods) {
  // {pid:{stat:count}} from live events, optionally limited to a list of periods
  const t = {};
  S.events.forEach((e) => {
    if (periods && !periods.includes(e.period || 1)) return;
    t[e.pid] = t[e.pid] || {};
    t[e.pid][e.stat] = (t[e.pid][e.stat] || 0) + 1;
  });
  return t;
}
/* A finished game's season numbers come from the totals saved at Finalize. Plays a phone sent late
   (it had no signal at the final buzzer) land after that, so when the coach opens the game and the
   server's plays don't match the saved totals, the totals are brought up to date. */
const normTotals = (t) => JSON.stringify(Object.keys(t || {}).sort().map((pid) => [pid, Object.keys(t[pid] || {}).sort().map((k) => [k, t[pid][k]])]));
function healTotals() {
  const g = S.game;
  if (!g || S.share || S.role !== "coach" || g.status !== "final" || g.source !== "live" || !S.events.length) return;
  const fresh = eventTotals();
  if (normTotals(fresh) !== normTotals(g.totals)) gref().update({ totals: fresh }).catch(() => {});
}
/* Late hustle plays usually land after the coach has left the game screen, so for a day after Finalize
   the coach's phone also checks recent finals every few minutes from anywhere in the app and brings their
   saved totals (Season, the Games list board winner, the Last game card) up to date. */
const healAt = {};
async function healRecentFinals() {
  if (DEMO_MODE || S.share || S.role !== "coach" || !S.teamId) return;
  const now = Date.now();
  const closedAt = (g) => g.finalAt + 86400000 + 600000;   // late plays can't land after this
  for (const g of S.games || []) {
    if (g.status !== "final" || g.source !== "live" || !g.finalAt || g.id === S.gameId) continue;
    if (typeof g.healedAt === "number" && g.healedAt > closedAt(g)) continue;   // done for this Finalize
    if (now - g.finalAt > 30 * 86400000) continue;                               // older games: left as they are
    if (now - (healAt[g.id] || 0) < 180000) continue;
    healAt[g.id] = now;
    const qs = await db.collection("teams/" + S.teamId + "/games/" + g.id + "/events").get({ source: "server" }).catch(() => null);
    if (!qs) continue;
    const t = {};
    cleanAll(qs, cleanEvent).forEach((e) => { t[e.pid] = t[e.pid] || {}; t[e.pid][e.stat] = (t[e.pid][e.stat] || 0) + 1; });
    const u = {};
    if (normTotals(t) !== normTotals(g.totals)) u.totals = t;
    if (now > closedAt(g)) u.healedAt = now;
    if (Object.keys(u).length) db.doc("teams/" + S.teamId + "/games/" + g.id).update(u).catch(() => {});
  }
}
function mergedTotals(g) {
  // imported/finalized cache merged under live events (events win for live games)
  const base = JSON.parse(JSON.stringify(g.totals || {}));
  if (g.source !== "import") {
    const live = eventTotals();
    Object.keys(live).forEach((pid) => (base[pid] = live[pid]));
    if (S.events.length) return live; // live game: events are the truth
  }
  return base;
}
/* Minutes switched off for one game (Adam, 11/28: "clear the minutes on both, no idea how you could have
   got minutes if we didn't keep track"). With subs tapped but no clock readings the scoreboard
   minutes are only an estimate (each quarter shared out by when the subs were tapped), so the coach
   can say this game kept none: no MIN in the box score, nothing toward season minutes, none saved at
   Finalize, no Units table. Subs still count for who was on the floor and plus/minus. Minutes typed
   by hand still show. */
const minsOff = (g) => !!(g && g.noMins === true);
function trackedMinutes(g, pid) {
  if (minsOff(g)) return 0;
  if (g && S.game && g.id === S.game.id && boardMinsOn()) return ((openBoardSecs(g)[pid]) || 0) / 60;
  let sec = (g.minAcc && g.minAcc[pid]) || 0;
  const c = g.clock || {};
  if (c.running && g.oncourt && g.oncourt[pid] && c.lastSettle) sec += (Date.now() - c.lastSettle) / 1000;
  return sec / 60;
}
function displayMinutes(g, pid) {
  if (g.minutes && g.minutes[pid] != null) return g.minutes[pid];
  const t = trackedMinutes(g, pid);
  return t > 0.005 ? t : null;
}

/* ---- minutes from the SCOREBOARD clock (Adam, 11/28: when a player subs, "ask them what the time says on
   the clock and then we can keep track"). Team setting minsBy "board". Every sub carries gc, the seconds left
   on the scoreboard in that quarter. A player's minutes = the game clock that ran while he was on: from the
   reading when he went in (or the start of the quarter) to the reading when he came out (or the end of the
   quarter). A sub with no reading ("Didn't see the clock") is placed between the readings around it by the
   time it was tapped. Worked out from the lineup log alone, so every phone gets the same answer. */
const qSecs = () => ((S.team && S.team.qMin) || 8) * 60;
const otSecs = () => (((S.team && S.team.qMin) || 8) >= 10 ? 300 : 240);
const fmtGc = (v) => Math.floor(v / 60) + ":" + String(Math.floor(v % 60)).padStart(2, "0");
function boardMinsOn(docs) {
  return !!(S.team && S.team.minsBy === "board") || (docs || S.lineup || []).some((l) => l && l.kind === "sub" && typeof l.gc === "number");
}
/* on-floor stretches with the game seconds that ran in each: [{start, end, unit, secs, p}] */
function boardIntervals(docs, opt) {
  opt = opt || {};
  const qSec = opt.qSec || 480, otSec = opt.otSec || 240;
  const L = (p) => (p >= 5 ? otSec : qSec);
  const log = (docs || []).filter((d) => d && (d.kind === "period" || (d.kind === "sub" && d.pid)) && typeof d.ts === "number").slice().sort((a, b) => a.ts - b.ts);
  // stretches of one quarter, split where the quarter changes
  const segs = [];
  let cur = null;
  log.forEach((d) => {
    if (d.kind === "period") {
      const p = d.period || 1;
      if (cur && cur.p === p) return;
      cur = { p, start: d.ts, docs: [] }; segs.push(cur); return;
    }
    if (!cur) { cur = { p: d.period || 1, start: d.ts, docs: [] }; segs.push(cur); }
    cur.docs.push(d);
  });
  // a quarter tapped by mistake and straight back (no subs in it) doesn't split the real one
  for (let again = true; again;) {
    again = false;
    for (let i = 1; i < segs.length - 1; i++) {
      if (!segs[i].docs.length && segs[i - 1].p === segs[i + 1].p) { segs[i - 1].docs.push(...segs[i + 1].docs); segs.splice(i, 2); again = true; break; }
    }
  }
  const out = [];
  const on = new Set();
  const now = opt.now || Date.now();
  segs.forEach((sg, i) => {
    const len = L(sg.p);
    const last = i === segs.length - 1;
    const ended = !last || !!opt.final;
    const endTs = !last ? segs[i + 1].start : Math.max(sg.start, opt.endTs || now);
    const clamp = (v) => Math.max(0, Math.min(len, v));
    const anchors = [{ ts: sg.start, gc: len }];
    sg.docs.forEach((d) => { if (typeof d.gc === "number") anchors.push({ ts: d.ts, gc: clamp(d.gc) }); });
    const lastGc = anchors[anchors.length - 1].gc;
    if (ended) anchors.push({ ts: endTs, gc: 0 });
    const gcAt = (d) => {
      if (typeof d.gc === "number") return clamp(d.gc);
      let prev = anchors[0], next = null;
      anchors.forEach((a) => { if (a.ts <= d.ts) prev = a; else if (!next) next = a; });
      return next && next.ts > prev.ts ? prev.gc + ((next.gc - prev.gc) * (d.ts - prev.ts)) / (next.ts - prev.ts) : prev.gc;
    };
    let at = { ts: sg.start, gc: len };
    const close = (to) => {
      if (on.size) out.push({ start: at.ts, end: to.ts, unit: [...on].sort(), secs: Math.max(0, at.gc - to.gc), p: sg.p });
      at = to;
    };
    sg.docs.forEach((d) => {
      close({ ts: d.ts, gc: gcAt(d) });
      if (d.on) on.add(d.pid); else on.delete(d.pid);
    });
    close(ended ? { ts: endTs, gc: 0 } : { ts: now, gc: lastGc });
  });
  return out;
}
function boardSecs(docs, opt) {
  const secs = {};
  boardIntervals(docs, opt).forEach((iv) => iv.unit.forEach((pid) => (secs[pid] = (secs[pid] || 0) + iv.secs)));
  return secs;
}
let minsEndNow = false;   // Finalize: the last quarter is over, so the five on the floor get it to 0:00
let bmCache = { docs: null, key: "", secs: {} };
function openBoardSecs(g) {
  const docs = S.lineup || [];
  const final = g.status === "final" || minsEndNow;
  const key = [g.id, docs.length, final, qSecs()].join("|");
  if (bmCache.docs !== docs || bmCache.key !== key) bmCache = { docs, key, secs: boardSecs(docs, { qSec: qSecs(), otSec: otSecs(), final, endTs: g.finalAt || 0 }) };
  return bmCache.secs;
}
/* the scoreboard clock typed as digits: 5 3 2 is 5:32, 4 5 is 0:45 */
function parseGameClock(ds, len) {
  ds = String(ds || "").replace(/\D/g, "").slice(0, 4);
  if (!ds) return null;
  const sec = +ds.slice(-2), min = +(ds.slice(0, -2) || 0);
  if (sec >= 60) return null;
  const v = min * 60 + sec;
  return v <= len ? v : null;
}
const typedClock = (ds) => (ds ? (ds.slice(0, -2) || "0") + ":" + ds.slice(-2).padStart(2, "0") : "");
const subName = (pid) => { const n = playerNum(pid); return n != null && n !== "" ? "#" + n : shortName(playerName(pid)); };
function subTitle(changes) {
  const ins = Object.keys(changes).filter((k) => changes[k]).map(subName), outs = Object.keys(changes).filter((k) => !changes[k]).map(subName);
  return [ins.length ? ins.join(", ") + " in" : "", outs.length ? outs.join(", ") + " out" : ""].filter(Boolean).join(", ") || "Sub";
}
/* the last reading this quarter, if it was in the last 3 minutes: subs at one dead ball share a clock */
function recentReading() {
  const g = S.game, p = (g && g.period) || 1, now = Date.now();
  const l = (S.lineup || []).filter((x) => x.kind === "sub" && typeof x.gc === "number" && (x.period || 1) === p && now - x.ts < 180000).sort((a, b) => b.ts - a.ts)[0];
  return l ? l.gc : null;
}
/* asks what the scoreboard says; cb(seconds) or cb(null) for "Didn't see the clock"; the X cancels the sub */
function askGameClock(title, cb) {
  const g = S.game, host = $("chooser");
  if (!g) return;
  const p = g.period || 1, len = p >= 5 ? otSecs() : qSecs(), pl = periodLabel(p);
  const same = recentReading();
  const opened = Date.now();   // the tap that opened this can't land on a key
  let ds = "";
  const done = (v) => { host.hidden = true; cb(v); };
  const draw = () => {
    const v = parseGameClock(ds, len);
    host.innerHTML = `<div class="ch-top"><b>${esc(title)}</b><button class="pk-x" id="ch-x">&times;</button></div>` +
      `<p class="ch-note">What does the scoreboard clock say? ${esc(pl)}</p>` +
      `<div class="gc-show${ds && v == null ? " bad" : ""}${ds ? "" : " empty"}">${ds ? esc(typedClock(ds)) : "m:ss"}</div>` +
      (same != null ? `<button class="ch-team gc-same" data-gc="${same}">Same as the last sub &middot; ${fmtGc(same)}</button>` : "") +
      `<div class="gc-pad">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<button data-k="${n}">${n}</button>`).join("")}` +
        `<button data-k="del" aria-label="Delete">&#9003;</button><button data-k="0">0</button><button data-k="ok" class="ok" ${v == null ? "disabled" : ""}>OK</button></div>` +
      `<div class="gc-quick"><button class="ch-team" data-gc="${len}">Start of ${esc(pl)} &middot; ${fmtGc(len)}</button><button class="ch-team" data-gc="0">End of ${esc(pl)} &middot; 0:00</button></div>` +
      `<button class="ch-team gc-skip" data-gc="">Didn't see the clock</button>`;
    host.hidden = false;
    host.querySelectorAll("[data-k]").forEach((b) => b.onclick = () => {
      if (Date.now() - opened < 250) return;
      const k = b.dataset.k;
      if (k === "ok") { const val = parseGameClock(ds, len); if (val != null) done(val); return; }
      if (k === "del") ds = ds.slice(0, -1); else if (ds.length < 4) ds += k;
      draw();
    });
    host.querySelectorAll("[data-gc]").forEach((b) => b.onclick = () => { if (Date.now() - opened < 250) return; done(b.dataset.gc === "" ? null : +b.dataset.gc); });
    $("ch-x").onclick = () => { host.hidden = true; };   // cancels: the sub isn't recorded
  };
  draw();
}
/* every sub goes through here: board minutes ask the clock first */
function subClock(changes, go) {
  if (!boardMinsOn()) { go(undefined); return; }
  const g = S.game;
  // before the game's first play the starting five go on at the full quarter, no question
  const noPlays = !(S.lineup || []).some((l) => ["shot", "stat", "foul", "timeout"].includes(l.kind)) && !(S.events || []).length;
  if ((g.period || 1) === 1 && noPlays) { go(qSecs()); return; }
  askGameClock(subTitle(changes), (v) => go(v == null ? null : v));
}

/* live team total for the open game (events win over the cache while live) */
function openGameTeamSum() {
  const g = S.game;
  if (g.status !== "final" && S.events.length) return evPts(S.events);
  return gameTeamSum(g);
}

function renderGoalBar() {
  const g = S.game;
  const host = $("g-goal");
  if (!(g.goal > 0)) { host.hidden = true; return; }
  const n = openGameTeamSum();
  const hit = n >= g.goal;
  const pct = Math.min(100, Math.round((100 * n) / g.goal));
  host.hidden = false;
  host.className = "goalbar" + (hit ? " hit" : "");
  host.innerHTML =
    `<div class="gb-lab"><span>Team goal</span><b>${n} / ${g.goal}</b>${hit ? '<em>Goal hit</em>' : `<i>${g.goal - n} to go</i>`}</div>` +
    `<div class="gb-track"><div class="gb-fill" style="width:${pct}%"></div></div>`;
}

function renderGame() {
  if (!S.game) return;
  const g = S.game;
  $("g-opp").textContent = oppLine(g);
  $("g-sub").textContent = [
    fmtDate(g.date, true),
    tagLine(g),
    seasonOf(g)
  ].filter(Boolean).join(" · ");
  const kw = kindWord(g), gk = $("g-kind");
  gk.hidden = !kw;
  if (kw) gk.innerHTML = `<b>${esc(kw)}</b><span>${esc(NOCOUNT)}</span>`;
  const res = resultOf(g);
  const rEl = $("g-result");
  rEl.hidden = !res;
  if (res) { rEl.textContent = resultText(g); rEl.className = "result r" + res; }
  const status = g.status === "final" ? (g.source === "import" ? "imported" : "final") : "live";
  const pill = $("g-status");
  pill.textContent = status;
  pill.className = "pill " + (status === "imported" ? "import" : status);
  // End game is for everyone keeping the book (Adam, 12/23: "let managers end it", games kept being left
  // open); Reopen is the coach's, so a manager sees no button on a finished game
  $("btn-finalize").textContent = g.status === "final" ? "Reopen" : "End game";
  $("btn-finalize").hidden = !!S.share || (S.role !== "coach" && (g.status === "final" || !managersEndGames()));
  renderGoalBar();
  renderJobBar();
  renderUnsentBar();

  if (S.gtab === "tally") renderTally();
  else if (S.gtab === "bench") renderBench();
  else if (S.gtab === "log") renderLog();
  else if (S.gtab === "scorer") renderScorer();
  else if (S.gtab === "minutes") renderMinutes();
  else renderBoard();
  $("lastevent").hidden = !(S.gtab === "tally" && S.undoStack.length > 0 && g.status !== "final");
  renderBenchView();
  renderCoachSheet();
}

/* ---------------- tally ---------------- */
function tallyTile(p, totals, locked) {
  const t = totals[p.id] || {};
  const sum = ptsOf(t);
  const on = S.game.oncourt && S.game.oncourt[p.id];
  const d = el("button", "ptile" + (on ? " oncourt" : ""));
  d.innerHTML =
    `<span class="num">${p.num != null && p.num !== "" ? esc(p.num) : ""}</span>` + avatarHtml(p, "ptile-pic") +
    `<div class="nm">${esc(p.name)}</div>` +
    `<div class="tot">${HusCap}<b>${sum}</b>${foulBadge(pFouls(S.game, p.id))}</div>`;
  if (locked) d.disabled = true;
  d.onclick = () => openStatSheet(p);
  return d;
}

function renderTally() {
  const host = $("gtab-tally");
  host.innerHTML = "";
  const totals = eventTotals();
  const locked = S.game.status === "final";
  const players = activePlayers().slice().sort(byNumber);
  if (!players.length) {
    host.innerHTML = `<p class="muted">No players yet. Coach adds them on the Roster tab.</p>`;
    return;
  }
  if (!locked) {
    const cur = S.game.period || 1;
    const chips = el("div", "chiprow");
    chips.appendChild(el("span", "chiplab", "Period"));
    PERIODS.forEach(([n, lb]) => {
      const c = el("button", "chip" + (cur === n ? " on" : ""), lb);
      c.onclick = () => setPeriod(n);
      chips.appendChild(c);
    });
    host.appendChild(chips);
  }
  const onFloor = players.filter((p) => S.game.oncourt && S.game.oncourt[p.id]);
  const bench = players.filter((p) => !(S.game.oncourt && S.game.oncourt[p.id]));
  if (onFloor.length) {
    host.appendChild(el("div", "grouplab", `On the floor <span>${onFloor.length}</span>`));
    const g1 = el("div", "ptiles floorgrid");
    onFloor.forEach((p) => g1.appendChild(tallyTile(p, totals, locked)));
    host.appendChild(g1);
    host.appendChild(el("div", "grouplab", "Bench"));
  }
  const g2 = el("div", "ptiles");
  bench.forEach((p) => g2.appendChild(tallyTile(p, totals, locked)));
  host.appendChild(g2);
  if (sheetPid != null && !$("sheetmask").hidden) refreshSheet();
}

let sheetPid = null;
let sheetBusy = false; // blocks a double tap while the chosen stat flashes
function openStatSheet(p) {
  sheetPid = p.id;
  sheetBusy = false;
  refreshSheet();
  $("sheetmask").hidden = false;
  document.body.classList.add("noscroll");
}
function closeSheet() {
  $("sheetmask").hidden = true;
  sheetPid = null;
  sheetBusy = false;
  document.body.classList.remove("noscroll");
}
/* one record per tap: a fast double tap on the sheet's shot, assist, turnover or foul buttons counts once */
function sheetTap() { const n = Date.now(); if (n - (sheetTap.at || 0) < 450) return false; sheetTap.at = n; return true; }
function refreshSheet() {
  if (sheetPid == null || sheetBusy) return;
  const totals = eventTotals()[sheetPid] || {};
  const sum = ptsOf(totals);
  const num = playerNum(sheetPid);
  $("sheet-num").textContent = num != null ? num : "";
  $("sheet-num").hidden = num == null;
  $("sheet-name").textContent = playerName(sheetPid);
  const nf = S.game ? pFouls(S.game, sheetPid) : 0;
  $("sheet-sub").textContent = HusCap + " " + sum + " · " + nf + (nf === 1 ? " foul" : " fouls") + (S.game && S.game.period ? " · " + periodLabel(S.game.period) : "");
  $("sheet-foul").onclick = () => { if (!sheetTap()) return; const pid = sheetPid; closeSheet(); addPlayerFoul(pid, 1); };
  const defs = statDefs();
  const grid = $("sheet-stats");
  const cols = defs.length <= 4 ? 2 : defs.length <= 9 ? 3 : 4;
  grid.style.setProperty("--cols", cols);
  grid.style.setProperty("--rows", Math.ceil(defs.length / cols));
  grid.innerHTML = "";
  defs.forEach((sd) => {
    const b = el("button", "pk-stat");
    b.innerHTML =
      `<span class="pk-ct">${totals[sd.key] || ""}</span>` +
      `<span class="pk-ab">${esc(sd.abbr)}</span><span class="pk-lb">${esc(sd.label)}</span>`;
    b.onclick = () => recordStat(sheetPid, sd, b);
    grid.appendChild(b);
  });
  const myShots = shooting(shotLog().filter((l) => l.side === "us" && l.pid === sheetPid));
  if (myShots.fga || myShots.fta) $("sheet-sub").textContent += " · " + myShots.pts + " pts";
  const shotSet = shotLocOn()
    ? [["fg", 1, "Made shot"], ["fg", 0, "Missed shot"], ["ft", 1, "Made FT"], ["ft", 0, "Miss FT"]]
    : [["2", 1, "Made 2"], ["3", 1, "Made 3"], ["ft", 1, "Made FT"], ["2", 0, "Miss 2"], ["3", 0, "Miss 3"], ["ft", 0, "Miss FT"]];
  $("sheet-shots").className = "pk-shots" + (shotLocOn() ? " four" : "");
  $("sheet-shots").hidden = myJob() === "hustle";
  $("sheet-shots").innerHTML = shotSet.map(([k, m, lb]) => `<button class="${m ? "" : "miss"}" data-k="${k}" data-m="${m}">${lb}</button>`).join("");
  $("sheet-shots").querySelectorAll("button").forEach((b) => b.onclick = () => {
    if (!sheetTap()) return;
    const pid = sheetPid, made = b.dataset.m === "1";
    b.classList.add("hit");
    setTimeout(() => {
      closeSheet();
      if (b.dataset.k === "fg") locatedShot("us", made, pid);
      else recordShot("us", b.dataset.k, made, pid);
    }, 160);
  });
  if (typeof renderSheetBox === "function") renderSheetBox(sheetPid);
  const on = S.game && S.game.oncourt && S.game.oncourt[sheetPid];
  const fb = $("sheet-floor");
  fb.textContent = on ? "Sub out" : "Sub in";
  fb.classList.toggle("on", !!on);
  fb.onclick = () => { toggleCourt(sheetPid); closeSheet(); };
}
$("btn-sheetclose").onclick = closeSheet;
$("btn-benchview").onclick = () => openBenchView();
$("btn-sheetx").onclick = closeSheet;
window.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("sheetmask").hidden) closeSheet(); });

async function recordStat(pid, sd, btn, period) {
  if (sheetBusy) return;
  const ref = db.collection("teams/" + S.teamId + "/games/" + S.gameId + "/events").doc();
  S.undoStack.push({ ref, src: "event", pid, stat: sd });
  heartbeatSoon();
  // local echo happens via onSnapshot latency compensation
  commitPlay({ sets: [[ref, { pid, stat: sd.key, ts: Date.now(), by: S.user.uid, period: period || (S.game && S.game.period) || 1 }]] });
  try { if (navigator.vibrate) navigator.vibrate(15); } catch {}
  $("lastevent-txt").innerHTML = `<b>${esc(shortName(playerName(pid)))}</b> · ${esc(sd.label)}`;
  $("lastevent").hidden = false;
  if (btn) {
    sheetBusy = true;
    btn.classList.add("hit");
    const ct = btn.querySelector(".pk-ct");
    if (ct) ct.textContent = "+1";
    setTimeout(closeSheet, 260);
  } else refreshSheet();
}
$("btn-undo").onclick = () => undoLast();

/* ---------------- minutes ---------------- */
function clockElapsed(g) {
  const c = g.clock || {};
  let e = c.elapsed || 0;
  if (c.running && c.since) e += (Date.now() - c.since) / 1000;
  return e;
}
function settleUpdates(g) {
  // returns updates that bank on-court seconds up to now
  const now = Date.now();
  const c = g.clock || {};
  const u = {};
  if (c.running && c.lastSettle) {
    const dt = (now - c.lastSettle) / 1000;
    Object.keys(g.oncourt || {}).forEach((pid) => {
      if (g.oncourt[pid]) u["minAcc." + pid] = ((g.minAcc && g.minAcc[pid]) || 0) + dt;
    });
  }
  u["clock.lastSettle"] = now;
  return u;
}

function renderMinutes() {
  const g = S.game;
  const c = g.clock || {};
  const e = clockElapsed(g);
  const mm = String(Math.floor(e / 60)).padStart(2, "0");
  const ss = String(Math.floor(e % 60)).padStart(2, "0");
  $("clock-time").textContent = mm + ":" + ss;
  $("clock-state").textContent = c.running ? "Running" : "Stopped";
  $("btn-clock").textContent = c.running ? "Pause" : "Start";
  const board = boardMinsOn() && !c.running;
  $("btn-clock").hidden = board;
  if (board) { $("clock-time").textContent = "Scoreboard"; $("clock-state").textContent = "Clock read at each sub"; }
  const off = minsOff(g);
  if ($("btn-minsoff")) {
    $("btn-minsoff").hidden = S.role !== "coach" || !!S.share || g.status === "final";
    $("btn-minsoff").textContent = off ? "Count minutes for this game" : "We didn't keep minutes this game";
    $("btn-minsoff").onclick = () => benchWrite({ noMins: !off });
  }
  if (off) { $("btn-clock").hidden = true; $("clock-time").textContent = "No minutes"; $("clock-state").textContent = "Off for this game"; }
  if ($("min-help")) $("min-help").textContent = off
    ? "Minutes are off for this game: no minutes in the box score, the season numbers or when it's finalized. Tap a player to sub in or out; subs still show who was on the floor."
    : board
    ? "Minutes come from the scoreboard clock: every sub asks what it says. Tap a player to sub in or out."
    : "Tap a player to sub in or out. Minutes only run while the clock is on. If someone else charts minutes on paper, skip this and type them on the Board tab.";
  const onN = Object.values(g.oncourt || {}).filter(Boolean).length;
  const cnt = $("oncourt-count");
  cnt.textContent = onN + " on court";
  cnt.classList.toggle("badn", onN !== 5 && c.running);

  const tiles = $("min-tiles");
  tiles.innerHTML = "";
  activePlayers().slice().sort(byNumber).forEach((p) => {
    const on = g.oncourt && g.oncourt[p.id];
    const d = el("button", "ptile" + (on ? " oncourt" : ""));
    d.innerHTML =
      `<span class="num">${p.num != null && p.num !== "" ? esc(p.num) : ""}</span>` +
      `<div class="nm">${esc(p.name)}</div>` +
      (off ? "" : `<div class="mintile-min">${fmtGc(Math.round(trackedMinutes(g, p.id) * 60))} min</div>`);
    d.onclick = () => toggleCourt(p.id);
    tiles.appendChild(d);
  });

  if (!S.clockTimer && c.running) S.clockTimer = setInterval(() => { if (S.gtab === "minutes") renderMinutes(); }, 1000);
  if (S.clockTimer && !c.running) { clearInterval(S.clockTimer); S.clockTimer = null; }
}

/* ---------------- no tap is ever thrown away ----------------
   Every play goes up as ONE package: the play, anything that rides with it (the assist hanging on
   a make, the old copy a fix replaces) and the score, foul and timeout counters it moves. The server
   takes all of it or none of it, so the score can never move without its play.
   Each package is written in this phone's notebook (ab_journal) until the server confirms it. The
   server turns a package down only when it arrives too late (more than a day after the coach tapped
   Finalize, or a play stamped after Finalize) or this phone was taken off the team. Then it moves to
   the kept list (ab_kept): the game screen and the Games list say so on this phone and on the coach's,
   and it goes up by itself as soon as the server will take it (the coach taps Reopen). A package
   still in the notebook when the app was closed is checked against the server the next time the app
   opens, so a phone that was shut off with no signal can't lose plays either. */
const JOURNAL_KEY = "ab_journal", KEPT_KEY = "ab_kept", PKG_DAYS = 7;
const SESSION = "s" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const newPkgId = () => "k" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
function gameOfPath(p) { const m = /^teams\/([^/]+)\/games\/([^/]+)$/.exec(p || ""); return m ? { team: m[1], game: m[2] } : null; }
function pkgList(key) {
  try {
    const v = JSON.parse(lsGet(key) || "[]");
    const fresh = Date.now() - PKG_DAYS * 86400000;
    return Array.isArray(v) ? v.filter((x) => x && x.id && typeof x.game === "string" && Array.isArray(x.writes) && (x.at || 0) > fresh) : [];
  } catch { return []; }
}
function pkgListSet(key, list) { lsSet(key, JSON.stringify(list)); }
function journalAdd(p) { const l = pkgList(JOURNAL_KEY); l.push(p); pkgListSet(JOURNAL_KEY, l.slice(-3000)); }
function journalDrop(id) { const l = pkgList(JOURNAL_KEY); const k = l.filter((x) => x.id !== id); if (k.length !== l.length) pkgListSet(JOURNAL_KEY, k); }
function keptAll() { return pkgList(KEPT_KEY); }
function keptFor(gid, tid) { tid = tid || S.teamId; return keptAll().filter((x) => x.gid === gid && x.team === tid); }
function keepPkg(p) {
  if (DEMO_MODE) return;
  const l = keptAll();
  if (l.some((x) => x.id === p.id)) return;
  l.push(p);
  pkgListSet(KEPT_KEY, l);
  unsentChanged(p.team, p.gid);
}
function dropKept(id) { pkgListSet(KEPT_KEY, keptAll().filter((x) => x.id !== id)); }
function cleanDeltas(d) { const o = {}; Object.entries(d || {}).forEach(([k, n]) => { if (typeof n === "number" && isFinite(n) && n) o[k] = n; }); return o; }
const deniedErr = (e) => /permission/i.test(String((e && (e.code || e.message)) || ""));

/* one package, all or nothing, with its receipt (games/{g}/pkgs/{id}, create-only in the rules): the
   receipt is there exactly when the package landed, and a second copy of a package is refused whole */
function sendPkg(p) {
  const b = db.batch();
  p.writes.forEach((w) => { const r = db.doc(w.path); if (w.op === "set") b.set(r, w.data); else b.delete(r); });
  const u = {};
  Object.entries(p.deltas || {}).forEach(([k, n]) => (u[k] = inc(n)));
  if (Object.keys(u).length) b.update(db.doc(p.game), u);
  if (!DEMO_MODE) b.set(db.doc(p.game + "/pkgs/" + p.id), { by: S.user.uid, at: p.at });
  return b.commit();
}
/* did the server get this package? true = yes, false = no, null = can't ask right now (no signal) */
async function pkgLanded(p) {
  try { return (await db.doc(p.game + "/pkgs/" + p.id).get({ source: "server" })).exists; }
  catch { return null; }
}
/* what the manager sees the moment the server says no */
function toastKept() {
  toast(S.game && S.game.status === "final"
    ? "The game is final. This play is kept on this phone and goes in when the coach taps Reopen."
    : "That play didn't reach the team. It's kept on this phone and will try again.");
}
/* A removal or fix whose play is already gone (another phone removed or changed it first) is refused by
   the rules so the score can't move twice. If no package still held on this phone would bring that play
   back, it is simply out of date: drop it. true = superseded, false = not, null = can't ask. */
async function pkgSuperseded(p) {
  const dels = p.writes.filter((w) => w.op === "del").map((w) => w.path);
  if (!dels.length) return false;
  const held = new Set();
  [...pkgList(JOURNAL_KEY), ...keptAll()].forEach((q) => { if (q.id !== p.id) q.writes.forEach((w) => { if (w.op === "set") held.add(w.path); }); });
  try {
    for (const path of dels) {
      if (held.has(path)) continue;
      if (!(await db.doc(path).get({ source: "server" })).exists) return true;
    }
    return false;
  } catch { return null; }
}
async function refused(p, e, live) {
  if (e && /invalid-argument/.test(String(e.code || ""))) { journalDrop(p.id); console.warn("play not saved", e); if (live) toast("That play couldn't be saved. Tap it again."); return; }
  const landed = await pkgLanded(p);
  if (landed === false && (await pkgSuperseded(p)) === true) {
    journalDrop(p.id); dropKept(p.id);
    if (live) toast("That play was already changed on another phone");
    unsentChanged(p.team, p.gid);
    return;
  }
  // keep it BEFORE it leaves the notebook, so a page closed during the lookup can't lose it
  if (landed !== true) keepPkg(p);  // not there, or we can't ask right now: keep it (looked up again before resending)
  journalDrop(p.id);
  if (landed !== true && live) toastKept();
}
/* every play, fix, undo and score change goes through here */
function commitPlay(spec) {
  if (!S.gameId || !S.user) return Promise.resolve();
  const writes = [];
  (spec.sets || []).forEach(([ref, data]) => writes.push({ op: "set", path: ref.path, data }));
  (spec.dels || []).forEach((ref) => writes.push({ op: "del", path: ref.path }));
  (spec.writes || []).forEach((w) => writes.push(w));
  const deltas = cleanDeltas(spec.deltas);
  if (!writes.length && !Object.keys(deltas).length) return Promise.resolve();
  const game = gref().path, at = gameOfPath(game);
  const pkg = { id: newPkgId(), sess: SESSION, at: Date.now(), game, team: at.team, gid: at.game, writes, deltas };
  if (!DEMO_MODE) journalAdd(pkg);
  return sendPkg(pkg).then(() => journalDrop(pkg.id), (e) => refused(pkg, e, true));
}

/* The app opened with packages a closed session never heard back about. Once the save queue it left
   behind has had its answers, look each one up: there = done, not there = kept. Runs on every games
   list update and every few seconds while any are waiting (it returns at once when there are none). */
let reconciling = false, reconciledAt = 0;
async function reconcileJournal() {
  if (DEMO_MODE || reconciling || !S.user || S.share || typeof db.waitForPendingWrites !== "function") return;
  if (Date.now() - reconciledAt < 15000) return;
  // another session's package, at least a minute old (a second tab of the app still sending its own
  // gets that minute; a receipt makes a later double check harmless anyway)
  const closed = (x) => x.sess !== SESSION && Date.now() - (x.at || 0) > 60000;
  if (!pkgList(JOURNAL_KEY).some(closed)) return;
  reconciling = true;
  reconciledAt = Date.now();
  try {
    // never hang on this (a second open tab can leave it unanswered): skip the round, try again soon
    const settled = await Promise.race([db.waitForPendingWrites().then(() => true, () => true), new Promise((r) => setTimeout(() => r(false), 5000))]);
    if (!settled) return;
    for (const p of pkgList(JOURNAL_KEY).filter(closed)) {
      const landed = await pkgLanded(p);
      if (landed === null) continue;   // no signal to ask with: next time
      journalDrop(p.id);
      if (!landed) keepPkg(p);
    }
  } finally { reconciling = false; reconciledAt = Date.now(); }
}

/* Send this game's kept packages if the server will take them now: the game is open again, or it's
   final but still inside its day and every play was tapped before Finalize. The game's status is read
   from the server itself, never from this phone's saved copy. Packages go in the order they were tapped
   (an Undo always after its play), each keeps its receipt id so it can never land twice, and each is
   taken off the kept list only once the server confirms it isn't there yet. */
const resendAt = {};
async function resendKept(gid, soon) {
  if (DEMO_MODE || S.share || !S.user || !gid || !S.teamId) return;
  if (!keptFor(gid).length) return;
  if (Date.now() - (resendAt[gid] || 0) < (soon ? 5000 : 45000)) return;
  resendAt[gid] = Date.now();
  let g;
  try {
    const snap = await db.doc("teams/" + S.teamId + "/games/" + gid).get({ source: "server" });
    if (!snap.exists) return;
    g = snap.data() || {};
  } catch { return; }   // no signal: try again later
  const fin = typeof g.finalAt === "number" ? g.finalAt : 0;
  const finalSig = g.status === "final" ? "final:" + fin : "";
  let mine = keptFor(gid).sort((a, b) => (a.at || 0) - (b.at || 0));
  if (g.status === "final") {
    // already refused at this very Finalize: wait for the coach's Reopen (or a new Finalize)
    mine = mine.filter((p) => p.finalSig !== finalSig);
    const late = mine.length && fin > 0 && Date.now() < fin + 86400000 - 600000 &&
      mine.every((p) => (p.at || 0) <= fin + 240000 && p.writes.every((w) => w.op !== "set" || (w.data && typeof w.data.ts === "number" && w.data.ts <= fin + 240000)));
    if (!late) return;
  }
  const sends = [];
  for (const p of mine) {
    const landed = await pkgLanded(p);
    if (landed === null) break;                              // lost signal: stop here, keep the order
    if (!keptAll().some((x) => x.id === p.id)) continue;    // another run already took this one
    if (!landed) {
      const gone = await pkgSuperseded(p);
      if (gone === null) break;
      if (gone) { dropKept(p.id); continue; }               // its play was already changed on another phone
    }
    dropKept(p.id);
    if (landed) continue;
    // this phone writes the copy now, so it carries this phone's id (the rules check it)
    const q = { ...p, sess: SESSION, finalSig, writes: p.writes.map((w) => (w.op === "set" ? { ...w, data: { ...w.data, by: S.user.uid } } : w)) };
    journalAdd(q);
    sends.push(sendPkg(q).then(() => { journalDrop(q.id); return true; }, (e) => refused(q, e, false).then(() => false)));
  }
  if (!sends.length) { unsentChanged(S.teamId, gid); return; }
  const ok = (await Promise.all(sends)).filter(Boolean).length;
  const left = keptFor(gid).length;
  if (ok) toast(`Sent ${ok} play${ok === 1 ? "" : "s"} that ${ok === 1 ? "was" : "were"} waiting on this phone` + (left ? `. ${left} still waiting` : ""));
  unsentChanged(S.teamId, gid);
}
/* while anything is waiting on this phone, keep trying in the background */
function keptTick() {
  if (DEMO_MODE || S.share || !S.user || !S.teamId) return;
  healRecentFinals();
  reconcileJournal();
  new Set(keptAll().filter((p) => p.team === S.teamId).map((p) => p.gid)).forEach((gid) => resendKept(gid));
}

/* tell the crew (the coach's phone) how many packages this phone is holding for that game. The crew
   doc is members-only and stays writable after a game is finalized. */
function unsentChanged(tid, gid) {
  if (!DEMO_MODE && !S.share && S.user && tid && gid) {
    const n = keptFor(gid, tid).length;
    db.doc("teams/" + tid + "/games/" + gid + "/private/crew")
      .set({ devices: { [deviceId()]: { unsent: n, unsentAt: Date.now(), uid: S.user.uid, ...(myName ? { name: strOf(myName, 30) } : {}) } } }, { merge: true })
      .catch(() => {});
  }
  if (S.gameId === gid) renderUnsentBar();
  renderKeptList();
}
function renderUnsentBar() {
  const host = $("unsentbar");
  if (!host) return;
  const g = S.game;
  if (!g || S.share) { host.hidden = true; return; }
  const mine = keptFor(g.id).length;
  const others = holdingPhones();
  const lines = [];
  if (mine) lines.push(g.status === "final"
    ? `<b>${mine} play${mine === 1 ? "" : "s"} on this phone didn't reach the team.</b> The game was finalized before ${mine === 1 ? "it" : "they"} got there. ${mine === 1 ? "It's" : "They're"} safe here. Ask the coach to tap Reopen and ${mine === 1 ? "it goes" : "they go"} in by ${mine === 1 ? "itself" : "themselves"}. Don't sign out.`
    : `<b>${mine} play${mine === 1 ? " is" : "s are"} waiting on this phone.</b> ${mine === 1 ? "It goes" : "They go"} up as soon as the server takes ${mine === 1 ? "it" : "them"}. Don't sign out.`);
  others.forEach((o) => lines.push(`<b>${esc(o.name)}'s phone is holding ${o.n} play${o.n === 1 ? "" : "s"}</b> that didn't reach the team.` +
    (g.status === "final" && S.role === "coach" ? " Tap Reopen: they come in the next time that phone has the app open with signal. Then Finalize again." : " They go in when that phone has the app open with signal.")));
  host.hidden = !lines.length;
  host.innerHTML = lines.map((l) => `<p>${l}</p>`).join("");
  renderNetPill();
}
/* other phones that told the crew they are holding plays for this game (entries older than two days
   are from a phone that has since lost or cleared them) */
function holdingPhones() {
  return Object.entries((S.gpriv.crew && S.gpriv.crew.devices) || {})
    .filter(([key, d]) => d && !crewIsMe(key, d) && typeof d.unsent === "number" && d.unsent > 0 && !(typeof d.unsentAt === "number" && Date.now() - d.unsentAt > 2 * 86400000))
    .map(([, d]) => ({ name: strOf(d.name, 30) || "A manager", n: Math.min(999, Math.floor(d.unsent)) }));
}
/* "not reaching the team": a one-line strip pinned to the top of the screen, so it never pushes the
   scoring buttons around mid-play. The kept-play notices above change rarely and stay in the page. */
function renderNetPill() {
  const host = $("netpill");
  if (!host) return;
  const on = !!pendingSince && !S.share && !!S.game && S.game.status !== "final";
  host.hidden = !on;
  if (on) host.textContent = "Offline: plays saved on this phone" + (Date.now() - pendingSince > 90000 ? " (" + Math.round((Date.now() - pendingSince) / 60000) + " min)" : "");
}
/* Games list: plays this phone is holding for any game, so nobody has to open the right game to find out */
function renderKeptList() {
  const host = $("keptlist");
  if (!host) return;
  if (S.share || DEMO_MODE || !S.teamId) { host.hidden = true; return; }
  const by = {};
  keptAll().filter((p) => p.team === S.teamId).forEach((p) => (by[p.gid] = (by[p.gid] || 0) + 1));
  const rows = Object.entries(by).map(([gid, n]) => {
    const g = (S.games || []).find((x) => x.id === gid);
    return `<p><b>${n} play${n === 1 ? "" : "s"} on this phone for ${esc(g ? oppLine(g) : "a game")} didn't reach the team.</b> ${g && g.status === "final" ? "Ask the coach to open that game and tap Reopen; they go in by themselves." : "They go in by themselves when this phone has signal."} Don't sign out.</p>`;
  });
  host.hidden = !rows.length;
  host.innerHTML = rows.join("");
}

/* every sub and clock change is logged so five-man units can be rebuilt later */
function logLineup(data) {
  if (!S.gameId) return;
  heartbeatSoon();
  commitPlay({ sets: [[db.collection("teams/" + S.teamId + "/games/" + S.gameId + "/lineup").doc(), { ...data, ts: Date.now(), by: S.user.uid }]] });
}

$("btn-clock").onclick = async () => {
  const g = S.game;
  const ref = db.doc("teams/" + S.teamId + "/games/" + g.id);
  const c = g.clock || {};
  const u = settleUpdates(g);
  const running = !c.running;
  if (c.running) {
    u["clock.running"] = false;
    u["clock.elapsed"] = clockElapsed(g);
    u["clock.since"] = 0;
  } else {
    u["clock.running"] = true;
    u["clock.since"] = Date.now();
  }
  logLineup({ kind: "clock", running, period: g.period || 1 });
  await ref.update(u).catch(() => toast("Couldn't reach the clock"));
};

async function toggleCourt(pid, gc) {
  const g = S.game;
  if (!g) return;
  if (gc === undefined && boardMinsOn()) { subClock({ [pid]: !(g.oncourt && g.oncourt[pid]) }, (v) => toggleCourt(pid, v === undefined ? null : v)); return; }
  const ref = db.doc("teams/" + S.teamId + "/games/" + g.id);
  const u = settleUpdates(g);
  const on = !(g.oncourt && g.oncourt[pid]);
  u["oncourt." + pid] = on;
  logLineup({ kind: "sub", pid, on, period: g.period || 1, ...(typeof gc === "number" ? { gc } : {}) });
  await ref.update(u).catch(() => toast("Couldn't update"));
}

/* ---------------- units (who was on the floor together) ---------------- */
/* Rebuilds on-floor intervals from the sub and clock log, then attributes
   each charted play to the unit that was out there when it happened. */
function unitsFrom(lineupDocs, statEvents, opts) {
  if (minsOff(S.game)) return [];   // its minutes column and per-minute numbers would be made up
  const board = boardMinsOn(lineupDocs);
  const log = board ? [] : lineupDocs.slice().sort((a, b) => a.ts - b.ts);
  const onFloor = new Set();
  let running = false, since = 0;
  const intervals = board ? boardIntervals(lineupDocs, { qSec: qSecs(), otSec: otSecs(), final: !!((opts && opts.ended) || (S.game && S.game.status === "final")), endTs: (S.game && S.game.finalAt) || 0 }) : [];
  const close = (ts) => {
    if (running && since && ts > since && onFloor.size) {
      intervals.push({ start: since, end: ts, unit: [...onFloor].sort() });
    }
  };
  log.forEach((e) => {
    if (e.kind === "clock") {
      close(e.ts);
      running = !!e.running;
      since = e.ts;
    } else if (e.kind === "sub") {
      close(e.ts);
      if (e.on) onFloor.add(e.pid); else onFloor.delete(e.pid);
      since = e.ts;
    }
  });
  if (!board) close(Date.now());
  const units = {};
  intervals.forEach((iv) => {
    const key = iv.unit.join("|");
    const u = (units[key] = units[key] || { pids: iv.unit, secs: 0, plays: 0, stints: 0 });
    u.secs += iv.secs != null ? iv.secs : (iv.end - iv.start) / 1000;
    u.stints++;
    statEvents.forEach((ev) => { if (ev.ts >= iv.start && ev.ts < iv.end) u.plays += playPts(ev.stat); });
  });
  return Object.values(units)
    .map((u) => ({ ...u, min: u.secs / 60, apm: u.secs > 0 ? u.plays / (u.secs / 60) : null }))
    .filter((u) => u.secs >= 45) // drops the split-second groups created mid substitution
    .sort((a, b) => (b.apm ?? -1) - (a.apm ?? -1));
}
function unitLabel(pids) {
  return pids.map((pid) => {
    const n = playerNum(pid);
    return n != null ? "#" + n : shortName(playerName(pid));
  }).join("  ");
}

/* ---------------- board ---------------- */
function boardRows(g) {
  const totals = mergedTotals(g);
  const defs = statDefs();
  const rows = [];
  const pids = new Set([...Object.keys(totals), ...activePlayers().map((p) => p.id)]);
  pids.forEach((pid) => {
    const t = totals[pid] || {};
    const sum = defPts(defs, t);
    const min = displayMinutes(g, pid);
    const apm = min && min > 0 ? sum / min : null;
    rows.push({ pid, name: playerName(pid), t, sum, min, apm });
  });
  const anyMin = rows.some((r) => r.min != null);
  rows.sort((a, b) => {
    if (anyMin) {
      const av = a.apm ?? -1, bv = b.apm ?? -1;
      if (bv !== av) return bv - av;
    }
    return b.sum - a.sum || a.name.localeCompare(b.name);
  });
  return { rows, anyMin, defs };
}

function renderBoard() {
  const g = S.game;
  const tbl = $("boardtable");

  // note field (don't clobber while typing)
  const noteEl = $("game-note");
  if (document.activeElement !== noteEl) noteEl.value = strOf(S.gpriv.notes.note, 2000);
  noteEl.onchange = () => {
    const v = noteEl.value.trim();
    db.doc("teams/" + S.teamId + "/games/" + g.id + "/private/notes").set({ note: v }, { merge: true }).catch(() => {});
    gref().update({ hasNote: !!v }).catch(() => {});
  };

  // Box score (an NBA style box: points, shooting, rebounds...) or the Attitude Board. Adam, 11/28:
  // "for box score, i want to see the actual box score with stats, not the attitude board".
  const bm = S.boardMode === "att" ? "att" : "box";
  const gb = $("gtab-board");
  gb.classList.toggle("bm-box", bm === "box"); gb.classList.toggle("bm-att", bm === "att");
  document.querySelectorAll("#board-mode [data-bm]").forEach((b) => {
    b.classList.toggle("on", b.dataset.bm === bm);
    if (b.dataset.bm === "att") b.textContent = SF_HOST ? "Hustle board" : "Attitude Board";
    b.onclick = () => { S.boardMode = b.dataset.bm; renderBoard(); };
  });
  renderPeriodChips(bm);
  if (bm === "box") {
    renderTenPack();
    renderBox();
    renderFlowCard();
    renderChartCard();
    $("box-empty").hidden = !$("boxcard").hidden;
    return;
  }

  { const pn = $("board-pts"), t = ptsNote(); if (pn) { pn.textContent = t; pn.hidden = !t; } }

  if (S.boardPeriod && S.events.length) {
    renderQuarterBoard(S.boardPeriod);
    ["zeroclub", "unitscard", "standards", "lineupcard"].forEach((id) => ($(id).hidden = true));
    return;
  }

  const { rows, anyMin, defs } = boardRows(g);
  renderZeroClub(rows);
  renderStandards(rows);
  renderBox();
  renderChartCard();
  renderUnits();
  renderLineups();
  const maxV = Math.max(0.0001, ...rows.map((r) => (anyMin ? (r.apm ?? 0) : r.sum)));
  let h = "<thead><tr><th></th><th class='l'>Player</th>";
  defs.forEach((sd) => (h += `<th title="${esc(sd.label)}">${esc(sd.abbr)}</th>`));
  h += "<th>Tot</th><th>Min</th><th>Att/Min</th></tr></thead><tbody>";
  const tt = {}; let tSum = 0, tSumM = 0, tMin = 0;
  rows.forEach((r, i) => {
    const ranked = r.sum > 0 || r.min;
    const top1 = i === 0 && r.sum > 0;
    h += `<tr${top1 ? ' class="top1"' : ""}>`;
    h += `<td class="rk">${ranked ? `<span class="rkbox${i < 3 && r.sum > 0 ? " m" + (i + 1) : ""}">${i + 1}</span>` : ""}</td>`;
    h += nmCell(r.pid, r.name, top1 ? '<span class="winlab">WINNER</span>' : "");
    defs.forEach((sd) => {
      const v = r.t[sd.key] || 0;
      tt[sd.key] = (tt[sd.key] || 0) + v;
      h += `<td>${v || ""}</td>`;
    });
    tSum += r.sum; tMin += r.min || 0; if (r.min > 0) tSumM += r.sum;
    const p = Math.round(100 * ((anyMin ? (r.apm ?? 0) : r.sum) / maxV));
    h += `<td class="tot">${r.sum || ""}</td>`;
    h += `<td class="min-edit" data-minpid="${r.pid}">${fmtMin(r.min)}</td>`;
    h += `<td class="apm" style="--p:${p}%">${fmtApm(r.apm)}</td></tr>`;
  });
  h += "</tbody><tfoot><tr><td></td><td>TEAM</td>";
  defs.forEach((sd) => (h += `<td>${tt[sd.key] || ""}</td>`));
  h += `<td>${tSum}</td><td>${anyMin ? fmtMin(tMin) : "—"}</td><td>${anyMin && tMin > 0 ? fmtApm(tSumM / tMin) : "—"}</td></tr></tfoot>`;
  tbl.innerHTML = h;
  tbl.querySelectorAll("[data-minpid]").forEach((td) =>
    td.addEventListener("click", () => editMinutes(td.dataset.minpid))
  );
  wireProfileLinks(tbl);
}

/* players who logged minutes (or are on the floor now) with nothing charted */
function renderZeroClub(rows) {
  const host = $("zeroclub");
  const g = S.game;
  const zeros = rows.filter((r) => r.sum === 0 && ((r.min && r.min > 0) || (g.status !== "final" && g.oncourt && g.oncourt[r.pid])));
  host.hidden = !zeros.length;
  if (!zeros.length) return;
  host.innerHTML =
    `<h2>Zero club</h2><p class="muted" style="margin:-4px 0 10px">Played minutes, nothing charted yet.</p>` +
    `<div class="zc-list">` + zeros.map((r) =>
      `<span class="zc nm-link" data-pp="${r.pid}">${playerNum(r.pid) != null ? "#" + esc(playerNum(r.pid)) + " " : ""}${esc(r.name)}` +
      `<i>${r.min ? fmtMin(r.min) + " min" : "on the floor"}</i></span>`).join("") + `</div>`;
  wireProfileLinks(host);
}

/* team standards: what the program expects every night, and a grade */
function teamStandards() { return (S.team && S.team.standards) || {}; }
function gradeFor(pct) {
  return pct >= 90 ? "A" : pct >= 80 ? "B" : pct >= 70 ? "C" : pct >= 60 ? "D" : "F";
}
function standardsFor(g, rows) {
  const st = teamStandards();
  const defs = statDefs().filter((sd) => st[sd.key] > 0);
  if (!defs.length) return null;
  const totals = {};
  rows.forEach((r) => defs.forEach((sd) => (totals[sd.key] = (totals[sd.key] || 0) + (r.t[sd.key] || 0))));
  const lines = defs.map((sd) => ({ sd, got: totals[sd.key] || 0, want: st[sd.key] }));
  const met = lines.filter((l) => l.got >= l.want).length;
  return { lines, met, total: lines.length, grade: gradeFor((100 * met) / lines.length) };
}
function renderStandards(rows) {
  const host = $("standards");
  const s = standardsFor(S.game, rows);
  host.hidden = !s || S.share;
  if (!s || S.share) return;
  host.innerHTML =
    `<div class="row" style="align-items:flex-start"><h2 style="flex:1">Team standards</h2>` +
    `<div class="grade g${s.grade}"><b>${s.grade}</b><span>${s.met} of ${s.total}</span></div></div>` +
    `<div class="stdgrid">` + s.lines.map((l) => {
      const pct = Math.min(100, Math.round((100 * l.got) / l.want));
      const ok = l.got >= l.want;
      return `<div class="std${ok ? " ok" : ""}">` +
        `<div class="std-t"><span>${esc(l.sd.label)}</span><b>${l.got}<i> / ${l.want}</i></b></div>` +
        `<div class="std-track"><div class="std-fill" style="width:${pct}%"></div></div></div>`;
    }).join("") + `</div>`;
}

/* five-man units for this game */
function renderUnits() {
  const host = $("unitscard");
  const upm = plusMinus(S.lineup).units;
  const units = unitsFrom(S.lineup, S.events);
  host.hidden = !units.length;
  if (!units.length) return;
  const top = units.slice(0, 8);
  const max = Math.max(...top.map((u) => u.apm || 0), 0.0001);
  host.innerHTML =
    `<h2>Units on the floor</h2>` +
    `<p class="muted" style="margin:-4px 0 10px">${HusCap} produced by each group, from the sub log. Needs the minutes clock running.</p>` +
    `<div class="tablewrap" style="box-shadow:none"><table class="board"><thead><tr>` +
    `<th class='l'>On the floor</th><th>Stints</th><th>Min</th><th>Plays</th><th>+/−</th><th>Att/Min</th></tr></thead><tbody>` +
    top.map((u) => `<tr><td class="nm">${esc(unitLabel(u.pids))}</td><td>${u.stints}</td>` +
      `<td>${fmtMin(u.min)}</td><td class="tot">${u.plays}</td><td class="${pmCls(upm[u.pids.join("|")] || 0)}">${fmtPM(upm[u.pids.join("|")] || 0)}</td>` +
      `<td class="apm" style="--p:${Math.round(100 * (u.apm || 0) / max)}%">${fmtApm(u.apm)}</td></tr>`).join("") +
    `</tbody></table></div>`;
}

/* one period or half: totals only, ranked by plays */
/* One period choice for the whole Board tab (Adam, 11/29: "box score and attitude, should be able to
   break that down by quarters / halves as well"). The box score, the shot chart and the Attitude Board
   all follow S.boardPeriod: 0 = the game, "1H" / "2H", or a period number. On the Attitude Board each
   chip also shows that stretch's attitude points. */
function boardPerOpts() {
  const ot = [...new Set(S.events.concat(S.lineup).map((x) => x.period || 1).filter((p) => p >= 5))].sort((a, b) => a - b);
  return [[0, "Game"], [1, "Q1"], [2, "Q2"], ["1H", "1st half"], [3, "Q3"], [4, "Q4"], ["2H", "2nd half"]].concat(ot.map((p) => [p, periodLabel(p)]));
}
const inBoardPer = (l, f) => { const ps = filterPeriods(f); return !ps || ps.includes(l.period || 1); };
function setBoardPeriod(v) { S.boardPeriod = v; renderBoard(); }
const perVal = (s) => (/^\d+$/.test(String(s)) ? +s : String(s));
function renderPeriodChips(bm) {
  const filt = $("board-filter");
  const has = S.events.length > 0 || S.lineup.some((l) => l.kind === "shot" || l.kind === "stat" || l.kind === "foul");
  filt.hidden = !has;
  filt.innerHTML = "";
  if (!has) { S.boardPeriod = 0; return; }
  const opts = boardPerOpts();
  if (!opts.some(([v]) => v === S.boardPeriod)) S.boardPeriod = 0;
  let per = null;
  if (bm === "att" && S.events.length) { per = {}; S.events.forEach((e) => { const p = e.period || 1; per[p] = (per[p] || 0) + playPts(e.stat); }); }
  opts.forEach(([v, lb]) => {
    const n = per ? (v === 0 ? evPts(S.events) : filterPeriods(v).reduce((a, p) => a + (per[p] || 0), 0)) : null;
    const c = el("button", "chip" + (S.boardPeriod === v ? " on" : ""), esc(lb) + (n != null ? ` <span>${n}</span>` : ""));
    c.onclick = () => setBoardPeriod(v);
    filt.appendChild(c);
  });
}
function periodRows(filter) {
  const defs = statDefs();
  const totals = eventTotals(filterPeriods(filter));
  return Object.keys(totals).map((pid) => {
    const t = totals[pid];
    const sum = defPts(defs, t);
    return { pid, t, sum, name: playerName(pid), min: null, apm: null };
  }).sort((a, b) => b.sum - a.sum || a.name.localeCompare(b.name));
}
function renderQuarterBoard(period) {
  const defs = statDefs();
  const rows = periodRows(period);
  const tbl = $("boardtable");
  const maxV = Math.max(1, ...rows.map((r) => r.sum));
  let h = `<thead><tr><th></th><th class='l'>Player · ${periodLabel(period)}</th>`;
  defs.forEach((sd) => (h += `<th title="${esc(sd.label)}">${esc(sd.abbr)}</th>`));
  h += "<th>Tot</th></tr></thead><tbody>";
  const tt = {}; let tSum = 0;
  rows.forEach((r, i) => {
    h += `<tr><td class="rk"><span class="rkbox${i < 3 ? " m" + (i + 1) : ""}">${i + 1}</span></td>`;
    h += nmCell(r.pid, r.name);
    defs.forEach((sd) => {
      const v = r.t[sd.key] || 0;
      tt[sd.key] = (tt[sd.key] || 0) + v;
      h += `<td>${v || ""}</td>`;
    });
    tSum += r.sum;
    h += `<td class="tot apm" style="--p:${Math.round(100 * r.sum / maxV)}%">${r.sum}</td></tr>`;
  });
  if (!rows.length) h += `<tr><td colspan="${defs.length + 3}" style="text-align:left;padding:14px">Nothing charted in ${periodLabel(period)} yet.</td></tr>`;
  h += "</tbody><tfoot><tr><td></td><td>TEAM</td>";
  defs.forEach((sd) => (h += `<td>${tt[sd.key] || ""}</td>`));
  h += `<td>${tSum}</td></tr></tfoot>`;
  tbl.innerHTML = h;
  wireProfileLinks(tbl);
}

function editMinutes(pid) {
  const cur = displayMinutes(S.game, pid);
  modal(
    "Minutes — " + esc(playerName(pid)),
    `<div class="field"><label>Minutes played</label><input id="m-min" inputmode="decimal" value="${cur != null ? fmtMin(cur) : ""}" placeholder="e.g. 18.5"></div>`,
    [{ label: "Save", cb: async () => {
      const v = parseFloat($("m-min").value.replace(",", "."));
      const u = {};
      u["minutes." + pid] = isFinite(v) && v >= 0 ? Math.round(v * 100) / 100 : FieldValue.delete();
      await db.doc("teams/" + S.teamId + "/games/" + S.gameId).update(u);
    } }]
  );
}

// Managers end games on the Aces' board (Adam asked for it, 12/23). The Spring Ford copy keeps it with the
// coach until that staff asks: it is their program's call, not ours.
const managersEndGames = () => !SF_HOST;
let finalizeOk = false; // set by the confirm dialog for the one click it sends
$("btn-finalize").onclick = async () => {
  const g = S.game;
  const ref = db.doc("teams/" + S.teamId + "/games/" + g.id);
  if (S.share || (S.role !== "coach" && !managersEndGames())) return;
  if (g.status === "final") {
    if (S.role !== "coach") { toast("Only a coach can reopen a game"); return; }
    // minutes that finalize copied from the tracker go back to the tracker, so it keeps counting;
    // minutes the coach typed in stay
    const u = { status: "live", minSnap: FieldValue.delete() };
    Object.keys(g.minSnap || {}).forEach((pid) => { u["minutes." + pid] = FieldValue.delete(); });
    ref.update(u).catch(() => toast("Couldn't reopen, check signal"));
    toast("Reopened");
    return;
  }
  if (!finalizeOk) {
    // a manager's phone that has gone quiet may still be holding the last plays (no signal)
    const devs = (S.gpriv.crew && S.gpriv.crew.devices) || {}, now = Date.now();
    const lastTs = Math.max(0, ...S.events.map((e) => e.ts || 0), ...S.lineup.map((l) => l.ts || 0));
    const tapped = (uid) => !!uid && (S.events.some((e) => e.by === uid) || S.lineup.some((l) => l.by === uid));
    const quiet = Object.entries(devs)
      .filter(([key, d]) => d && !crewIsMe(key, d) && !d.away && typeof d.at === "number" && now - d.at > 100000 && now - d.at < 4 * 3600000 &&
        // a Hustle/Scoring phone in a dead spot may have every play still on it, so it counts even with none here yet
        (d.job !== "bench" || (d.at < lastTs - 60000 && tapped(d.uid))))
      .map(([, d]) => `${esc(strOf(d.name, 30) || "A manager")}${Object.prototype.hasOwnProperty.call(JOBS, d.job) ? " (" + JOBS[d.job].label + ")" : ""}, ${Math.max(2, Math.round((now - d.at) / 60000))} min ago`);
    const holding = holdingPhones().map((o) => `${esc(o.name)} (${o.n})`);
    const warn = (quiet.length ? `<p class="fz-warn"><b>Not heard from lately:</b> ${quiet.join("; ")}. If that phone lost signal, its last plays haven't reached the team yet, so this score can be short. They still count when it gets signal back, even after you finalize, but it's best to wait for it.</p>` : "") +
      (holding.length ? `<p class="fz-warn"><b>Holding plays that haven't reached the team:</b> ${holding.join("; ")}.</p>` : "");
    // not the 4th quarter yet: say so, in case it was tapped by mistake during the game
    const early = (g.period || 1) < 4 ? `<p class="fz-warn"><b>The board is still on ${esc(periodLabel(g.period || 1))}.</b> Only end it when the game is over.</p>` : "";
    modal("End this game?",
      `<p style="margin:0">It locks the game at <b>${esc(usShort())} ${g.us || 0}, ${esc(g.opponent)} ${g.them || 0}</b>. Nobody can add or fix plays after this. Plays a phone tapped before now still count if that phone was out of signal and sends them later.</p>` + early + warn +
      `<p class="muted" style="margin:8px 0 0">Tapped it by mistake during a game? Cancel. ${S.role === "coach" ? "You can also Reopen a game that was ended." : "Once it is ended, only a coach can reopen it."}</p>`,
      [{ label: "End game", cb: () => { finalizeOk = true; setTimeout(() => { try { $("btn-finalize").click(); } finally { finalizeOk = false; } }, 0); } }]);
    return;
  }
  minsEndNow = true;
  let rows;
  try { rows = boardRows(g).rows; } finally { minsEndNow = false; }
  const totals = {}, minutes = {}, minSnap = {};
  rows.forEach((r) => {
    if (Object.keys(r.t).length) totals[r.pid] = r.t;
    if (r.min != null) {
      minutes[r.pid] = Math.round(r.min * 100) / 100;
      if (!g.minutes || g.minutes[r.pid] == null) minSnap[r.pid] = true;
    }
  });
  const u = { status: "final", totals, minutes, minSnap, finalAt: Date.now() };
  if (g.clock && g.clock.running) {
    Object.assign(u, settleUpdates(g));
    u["clock.running"] = false;
    u["clock.elapsed"] = clockElapsed(g);
    logLineup({ kind: "clock", running: false, period: g.period || 1 }); // close the last stint
  }
  ref.update(u).catch(() => toast("Couldn't end the game, check signal"));
  toast("Game ended");
  // the staff's 10 Pack, right away (Adam, 11/30: "this should be available immediately after the game")
  if (!SF_HOST && tenPack()) openTenPack();
};

/* ---------------- recap for the group chat ---------------- */
$("btn-recap").onclick = async () => {
  const g = S.game;
  const defs = statDefs();
  const { rows } = boardRows(g);
  const played = rows.filter((r) => r.sum > 0);
  if (!played.length) { toast("Nothing on the board yet"); return; }
  const tot = sumRows(defs, rows.filter((r) => r.sum > 0 || (r.min && r.min > 0))); // same TEAM figure as the board and the PDF
  const lines = [];
  lines.push(`${S.team.name} ${SF_HOST ? BRAND : "attitude board"}`);
  lines.push([oppLine(g), resultText(g), fmtDate(g.date)].filter(Boolean).join(" · "));
  lines.push("");
  played.slice(0, 5).forEach((r, i) => {
    const bits = defs.filter((sd) => r.t[sd.key]).map((sd) => r.t[sd.key] + " " + sd.abbr).join(", ");
    lines.push(`${i + 1}. ${r.name}${r.apm != null ? "  " + fmtApm(r.apm) : "  " + r.sum}${bits ? "  (" + bits + ")" : ""}`);
  });
  lines.push("");
  const tfa = (side) => Object.values((g.tf || {})[side] || {}).reduce((a, b) => a + b, 0);
  if (tfa("us") || tfa("them")) lines.push(`Fouls: us ${tfa("us")}, them ${tfa("them")}.`);
  const rs = shotLog().filter((l) => l.side === "us");
  if (rs.length) {
    const byP = {};
    rs.filter((l) => l.made && l.pid).forEach((l) => (byP[l.pid] = (byP[l.pid] || 0) + SHOT_PTS[l.shot]));
    const lead = Object.entries(byP).sort((a, b) => b[1] - a[1])[0];
    lines.push(`Shooting: ${splitLine(shooting(rs))}${lead ? ". " + shortName(playerName(lead[0])) + " led with " + lead[1] : ""}.`);
  }
  lines.push(`Team: ${tot.sum} ${HUS} plays${tot.min > 0 ? ", " + fmtApm(tot.sumM / tot.min) + " per minute" : ""}`);
  if (g.goal > 0) lines.push(tot.sum >= g.goal ? `Goal of ${g.goal} hit.` : `Goal of ${g.goal} missed by ${g.goal - tot.sum}.`);
  if (ptsNote()) lines.push(ptsNote());
  const st = standardsFor(g, rows);
  if (st) {
    const missed = st.lines.filter((l) => l.got < l.want).map((l) => `${l.sd.label} ${l.got}/${l.want}`);
    lines.push(`Standards: ${st.met} of ${st.total} met, grade ${st.grade}${missed.length ? ". Short on " + missed.join(", ") : ""}.`);
  }
  if (S.events.length) {
    const per = {};
    S.events.forEach((e) => { const p = e.period || 1; per[p] = (per[p] || 0) + playPts(e.stat); });
    const best = Object.keys(per).sort((a, b) => per[b] - per[a])[0];
    const worst = Object.keys(per).sort((a, b) => per[a] - per[b])[0];
    if (best && worst && best !== worst) lines.push(`Best period ${periodLabel(+best)} (${per[best]}), quietest ${periodLabel(+worst)} (${per[worst]}).`);
  }
  const text = lines.join("\n");
  try {
    await navigator.clipboard.writeText(text);
    toast("Recap copied");
  } catch {
    modal("Recap", `<textarea id="m-recap" rows="12" style="width:100%;font-family:var(--font-b);font-size:13px;border:1.5px solid var(--line);border-radius:8px;padding:10px">${esc(text)}</textarea>
      <p class="muted" style="margin:6px 0 0">Copy this into your group chat.</p>`, []);
    setTimeout(() => { const t = $("m-recap"); if (t) { t.focus(); t.select(); } }, 60);
  }
};

/* ---------------- CSV (one game) ---------------- */
$("btn-gamecsv").onclick = () => {
  const g = S.game;
  const defs = statDefs();
  const filtered = S.boardPeriod && S.events.length;
  const rows = filtered ? periodRows(S.boardPeriod) : boardRows(g).rows;
  const out = [["Rank", "Number", "Player", ...defs.map((sd) => sd.label), "Total", "Minutes", HusCap + " per minute"]];
  rows.forEach((r, i) => out.push([
    i + 1, playerNum(r.pid) ?? "", r.name, ...defs.map((sd) => r.t[sd.key] || 0), r.sum,
    r.min != null ? fmtMin(r.min) : "", r.apm != null ? fmtApm(r.apm) : ""
  ]));
  if (ptsNote()) out.push([ptsNote()]);
  downloadCsv(`${S.team.name} ${g.date || ""} ${g.opponent}${filtered ? " " + periodLabel(S.boardPeriod) : ""}`, out);
};

/* ---------------- reveal ---------------- */
let rvRows = [], rvIdx = 0;
$("btn-reveal").onclick = () => {
  const filtered = S.boardPeriod && S.events.length;
  const rows = filtered ? periodRows(S.boardPeriod) : boardRows(S.game).rows;
  rvRows = rows.filter((r) => r.sum > 0);
  if (!rvRows.length) { toast("Nothing on the board yet"); return; }
  rvIdx = rvRows.length; // reveal from the bottom up
  const rvl = $("rv-logo");
  rvl.hidden = !S.team.logo;
  if (S.team.logo) rvl.src = S.team.logo;
  $("rv-head").textContent = (S.team.name || "") + " " + BRAND;
  $("rv-sub").textContent = oppLine(S.game) + (filtered ? " · " + periodLabel(S.boardPeriod) : S.game.date ? " · " + fmtDate(S.game.date) : "");
  $("reveal").classList.remove("winner");
  $("rv-stage").innerHTML = `<div class="rv-name" style="color:#3A424B">Ready.</div>`;
  $("reveal").hidden = false;
};
function revealStep() {
  if (rvIdx <= 0) { closeReveal(); return; }
  rvIdx--;
  const r = rvRows[rvIdx];
  const defs = statDefs();
  const line = defs.filter((sd) => r.t[sd.key]).map((sd) => r.t[sd.key] + " " + sd.abbr).join(" · ");
  const isWinner = rvIdx === 0;
  $("reveal").classList.toggle("winner", isWinner);
  let below = "";
  const revealed = rvRows.slice(rvIdx + 1);
  if (revealed.length) {
    below = `<div class="rv-list" style="--rows2:${Math.ceil(revealed.length / 2)};--rows3:${Math.ceil(revealed.length / 3)}">` + revealed.map((x, j) =>
      `<div class="rv-listrow"><span class="r">${rvIdx + 2 + j}</span><span class="n">${esc(x.name)}</span>` +
      `<span class="v">${x.apm != null ? fmtApm(x.apm) : x.sum}</span></div>`).join("") + `</div>`;
  }
  $("rv-stage").innerHTML =
    `<div class="rv-rank">${isWinner ? "BOARD WINNER" : "#" + (rvIdx + 1)}</div>` +
    `<div class="rv-name">${esc(r.name)}</div>` +
    `<div class="rv-apm">${r.apm != null ? fmtApm(r.apm) : r.sum}<small> ${r.apm != null ? "ATT / MIN" : "TOTAL"}</small></div>` +
    `<div class="rv-line">${esc(line)}${r.min != null ? " · " + fmtMin(r.min) + " min" : ""}</div>` + below;
  $("rv-hint").textContent = isWinner ? "Tap to close" : "Tap or press space for next";
  fitReveal();
}
/* a long board has to fit the TV: step down (2 columns, smaller name, tighter rows, 3 columns,
   smallest) until nothing spills off the screen */
const RV_FITS = ["fit1", "fit2", "fit3", "fit4", "fit5"];
function fitReveal() {
  const rv = $("reveal"), st = $("rv-stage");
  if (rv.hidden) return;
  rv.classList.remove(...RV_FITS);
  rv.classList.add("rv-measure"); // the zoom-in animations would make it look bigger than it is
  const over = () => st.scrollHeight > st.clientHeight + 2 || rv.scrollHeight > rv.clientHeight + 2 || st.scrollWidth > st.clientWidth + 2;
  for (const c of RV_FITS) { if (!over()) break; rv.classList.add(c); }
  rv.classList.remove("rv-measure");
}
window.addEventListener("resize", () => { if (!$("reveal").hidden) fitReveal(); });
/* "Reveal 1st half on TV" filters the board for the show; when the show ends the board goes back to
   what it was, so nobody opens the Board after the game and finds first half numbers and no box score */
let revealRestore;
function closeReveal() {
  $("reveal").hidden = true;
  if (revealRestore !== undefined) { S.boardPeriod = revealRestore; revealRestore = undefined; if (S.game) renderBoard(); }
}
$("reveal").addEventListener("click", revealStep);
window.addEventListener("keydown", (e) => {
  if ($("reveal").hidden) return;
  if (e.key === " " || e.key === "Enter" || e.key === "ArrowRight") { e.preventDefault(); revealStep(); }
  if (e.key === "Escape") closeReveal();
});

/* ---------------- IG graphic ---------------- */
$("btn-ig").onclick = async () => {
  await (document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve());
  const { rows } = boardRows(S.game);
  const top = rows.filter((r) => r.sum > 0).slice(0, 5);
  if (!top.length) { toast("Nothing on the board yet"); return; }
  const cv = $("igcanvas"), x = cv.getContext("2d");
  const W = 1080, H = 1350;
  const team = S.team.color || "#7A1E2B";
  const [igLogo, igMark] = await Promise.all([loadImg(S.team.logo), loadImg(S.team.mark)]);
  // ground
  const bg = x.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, "#101419"); bg.addColorStop(.5, "#0A0D11"); bg.addColorStop(1, "#101419");
  x.fillStyle = bg; x.fillRect(0, 0, W, H);
  // slanted top ribbon
  x.save();
  x.fillStyle = team;
  x.beginPath(); x.moveTo(0, 0); x.lineTo(W, 0); x.lineTo(W, 26); x.lineTo(0, 54); x.closePath(); x.fill();
  x.restore();
  // wordmark as a large, quiet watermark, kept fully inside the frame
  if (igMark) {
    const ms = 520 / Math.max(igMark.width, igMark.height);
    const mw = igMark.width * ms, mh = igMark.height * ms;
    x.save();
    x.globalAlpha = 0.07;
    x.drawImage(igMark, W - mw - 70, H - mh - 150, mw, mh);
    x.restore();
  }
  x.textAlign = "left";
  x.fillStyle = "#7B848D"; x.font = "700 30px 'Barlow Condensed'";
  x.save(); x.translate(72, 132);
  x.fillText((S.team.name || "").toUpperCase(), 0, 0); x.restore();
  if (igLogo) {
    const lw = 150, ls = lw / Math.max(igLogo.width, igLogo.height);
    x.drawImage(igLogo, W - lw - 66, 96, igLogo.width * ls, igLogo.height * ls);
  }
  x.font = "italic 900 118px 'Barlow Condensed'";
  const [w1, w2] = BRAND.toUpperCase().split(" ");
  const wA = x.measureText(w1 + " ").width;
  x.fillStyle = "#FFFFFF"; x.fillText(w1, 66, 248);
  x.fillStyle = team; x.fillText(w2, 66 + wA, 248);
  // opponent chip
  x.fillStyle = "#1B2129";
  roundRect(x, 70, 284, 940, 62, 8); x.fill();
  x.fillStyle = "#C7CDD4"; x.font = "700 38px 'Barlow Condensed'";
  const igSub = [resultText(S.game), S.game.date ? fmtDate(S.game.date, true) : null].filter(Boolean).join("  ·  ");
  x.fillText((S.game.loc === "away" ? "AT " : "VS ") + S.game.opponent.toUpperCase() + (igSub ? "  ·  " + igSub.toUpperCase() : ""), 92, 328);
  const maxApm = Math.max(...top.map((r) => r.apm ?? r.sum));
  let y = 470;
  top.forEach((r, i) => {
    const v = r.apm ?? r.sum;
    // rank block (slanted)
    x.save();
    x.transform(1, 0, -0.18, 1, 0, 0);
    x.fillStyle = i === 0 ? team : "#232A32";
    x.fillRect(70 + y * 0.18, y - 64, 86, 86);
    x.restore();
    x.fillStyle = "#FFFFFF"; x.font = "italic 900 56px 'Barlow Condensed'";
    x.textAlign = "center";
    x.fillText(String(i + 1), 113 + 8, y - 4);
    x.textAlign = "left";
    // name + value
    x.fillStyle = i === 0 ? "#FFFFFF" : "#E4E8EC";
    x.font = (i === 0 ? "italic 900 62px" : "700 56px") + " 'Barlow Condensed'";
    x.fillText(r.name.toUpperCase(), 196, y - 8);
    x.textAlign = "right";
    x.fillStyle = i === 0 ? "#FFD666" : "#FFFFFF";
    x.font = "800 56px 'Barlow Condensed'";
    x.fillText(r.apm != null ? fmtApm(r.apm) : String(r.sum), W - 76, y - 8);
    x.textAlign = "left";
    // bar
    const bw = 120 + (W - 320) * (maxApm ? v / maxApm : 0);
    const grad = x.createLinearGradient(196, 0, 196 + bw, 0);
    grad.addColorStop(0, team); grad.addColorStop(1, "#2A323B");
    x.fillStyle = i === 0 ? team : grad;
    roundRect(x, 196, y + 8, bw, 10, 5); x.fill();
    y += 152;
  });
  x.fillStyle = "#5B646D"; x.font = "700 28px 'Barlow Condensed'";
  x.fillText(rows.some((r) => r.min != null) ? HUS.toUpperCase() + " PER MINUTE" : HUS.toUpperCase() + " TOTAL", 196, y - 30);
  // bottom strip
  x.fillStyle = team;
  x.beginPath(); x.moveTo(0, H - 24); x.lineTo(W, H - 52); x.lineTo(W, H); x.lineTo(0, H); x.closePath(); x.fill();
  x.fillStyle = "#8A939C"; x.font = "700 30px 'Barlow Condensed'";
  x.textAlign = "right";
  x.fillText("HUSTLE WINS GAMES", W - 76, H - 70);
  x.textAlign = "left";
  // shown full screen with a Share button (Adam, 11/28: it said "image saved" and he had no idea where;
  // it should "bring up an option to like text it out or save it")
  shareImage(cv.toDataURL("image/png"), (SF_HOST ? "rams-stats-" : "attitude-board-") + S.game.opponent.replace(/\W+/g, "-").toLowerCase() + ".png", "IG graphic");
};
/* A picture to send or keep: full screen, with a Share button that opens the phone's share sheet
   (Messages, Instagram, Save Image...). Its own tap, so it works even when drawing the picture took
   a moment. Where files can't be shared: press and hold the picture, or Download. */
function dataUrlFile(url, name) {
  const bin = atob(url.split(",")[1]), arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return new File([arr], name, { type: "image/png" });
}
function shareImage(url, name, title) {
  let file = null;
  try { file = dataUrlFile(url, name); } catch (e) { file = null; }
  const can = !!(file && navigator.canShare && navigator.canShare({ files: [file] }));
  const host = $("chooser");
  host.innerHTML = `<div class="ch-top"><b>${esc(title)}</b><button class="pk-x" id="ch-x">&times;</button></div>` +
    (can ? `<button class="btn img-share" id="img-share">Share or save<span>Messages, Instagram, Save Image</span></button>`
         : `<p class="ch-note">Press and hold the picture, then Save to Photos or Share.</p>`) +
    `<img class="img-prev" src="${url}" alt="${esc(title)}">` +
    `<a class="ch-team" href="${url}" download="${esc(name)}" style="display:flex;align-items:center;justify-content:center;text-decoration:none">Download</a>`;
  host.hidden = false;
  $("ch-x").onclick = () => { host.hidden = true; };
  if (can) $("img-share").onclick = () => { navigator.share({ files: [file], title }).catch(() => {}); };
}
function roundRect(x, px, py, w, h, r) {
  x.beginPath();
  x.moveTo(px + r, py);
  x.arcTo(px + w, py, px + w, py + h, r);
  x.arcTo(px + w, py + h, px, py + h, r);
  x.arcTo(px, py + h, px, py, r);
  x.arcTo(px, py, px + w, py, r);
  x.closePath();
}

/* ---------------- print bench sheet ---------------- */
$("btn-print").onclick = () => {
  const ps = $("printsheet");
  const g = S.game;
  const roster = activePlayers();
  let rows = roster.map((p) =>
    `<tr><td class="psnm">${esc(shortName(p.name))}</td><td></td><td></td><td></td><td></td><td></td></tr>`
  ).join("");
  const psLogo = S.team.mark || S.team.logo;
  ps.innerHTML =
    (psLogo ? `<img class="ps-logo" src="${psLogo}" alt="">` : "") +
    `<h1>${esc(S.team.name)} ${BRAND}</h1>` +
    `<div class="ps-sub">${esc(oppLine(g))} &nbsp;·&nbsp; Date: ${g.date ? esc(fmtDate(g.date, true)) : "______________"}</div>` +
    `<table><thead><tr><th class='l'>Player</th><th>Fouls</th><th>B.T.</th><th>F.B.</th><th>Charges</th><th>Notes</th></tr></thead>` +
    `<tbody>${rows}</tbody></table>` +
    `<div class="ps-foot">` +
    `<div class="ps-tobox">TIMEOUTS &nbsp; 30 &nbsp; 30 &nbsp; FULL &nbsp; FULL &nbsp; FULL</div>` +
    `<div class="ps-tobox">OPP FOULS &nbsp; 1 &nbsp; 2 &nbsp; 3 &nbsp; 4 &nbsp; 5 &nbsp; 6 &nbsp; 7 &nbsp; 8 &nbsp; 9 &nbsp; 10</div>` +
    `</div>`;
  startPrint();
};


/* ================================================================
   PRINTABLE REPORTS (browser print dialog, save as PDF)
================================================================ */
function reportHead(title, sub, right) {
  const logo = S.team.logo || S.team.mark;
  return `<div class="rp-head">` +
    (logo ? `<img class="rp-logo" src="${logo}" alt="">` : "") +
    `<div class="rp-title"><h1>${esc(title)}</h1><div class="rp-sub">${esc(sub)}</div></div>` +
    (right ? `<div class="rp-big"><b>${esc(String(right.n))}</b><span>${esc(right.l)}</span></div>` : "") +
    `</div>`;
}
function reportStrip(items) {
  return `<div class="rp-strip">` + items.filter(Boolean).map((i) =>
    `<div><b>${esc(String(i.n))}</b><span>${esc(i.l)}</span></div>`).join("") + `</div>`;
}
function statTable(defs, rows, opts) {
  const o = opts || {};
  let h = `<table class="rp-table"><thead><tr><th class="l">${esc(o.firstCol || "Player")}</th>` +
    (o.gp ? "<th>GP</th>" : "") +
    defs.map((sd) => `<th>${esc(sd.abbr)}</th>`).join("") +
    `<th>Tot</th><th>Min</th><th>Att/Min</th></tr></thead><tbody>`;
  rows.forEach((r) => {
    h += `<tr><td class="l">${r.rank ? `<i>${r.rank}</i> ` : ""}${playerNum(r.pid) != null ? "#" + esc(playerNum(r.pid)) + " " : ""}${esc(r.name)}${r.tag ? ` <em>${esc(r.tag)}</em>` : ""}</td>` +
      (o.gp ? `<td>${r.games || ""}</td>` : "") +
      defs.map((sd) => `<td>${r.t[sd.key] || ""}</td>`).join("") +
      `<td class="b">${r.sum || ""}</td><td>${r.min != null && r.min > 0 ? fmtMin(r.min) : ""}</td>` +
      `<td class="b">${r.apm != null ? fmtApm(r.apm) : ""}</td></tr>`;
  });
  if (o.total) {
    h += `<tr class="rp-foot"><td class="l">TEAM</td>` + (o.gp ? "<td></td>" : "") +
      defs.map((sd) => `<td>${o.total.t[sd.key] || ""}</td>`).join("") +
      `<td class="b">${o.total.sum}</td><td>${o.total.min > 0 ? fmtMin(o.total.min) : ""}</td>` +
      `<td class="b">${o.total.min > 0 ? fmtApm((o.total.sumM ?? o.total.sum) / o.total.min) : ""}</td></tr>`;
  }
  return h + `</tbody></table>`;
}
function sumRows(defs, rows) {
  const t = {};
  let sum = 0, sumM = 0, min = 0;
  rows.forEach((r) => {
    let n = 0;
    defs.forEach((sd) => { const v = r.t[sd.key] || 0; if (v) { t[sd.key] = (t[sd.key] || 0) + v; n += v * playPts(sd.key); } });
    sum += n;
    // per minute uses only plays that have minutes behind them (season rows carry their own sumM)
    sumM += r.sumM != null ? r.sumM : r.min > 0 ? n : 0;
    min += r.min || 0;
  });
  return { t, sum, sumM, min };
}
/* On an iPad print() returns at once and the print preview is drawn afterwards: the page has to stay
   in print mode until the person is back (afterprint, or their next tap), or the iPad prints the whole
   app screen instead of the sheet (Adam, 11/28: "comes up like a minute later and it's still all
   messed up"). */
function startPrint() {
  document.body.classList.add("printing");
  let left = false;
  const done = () => {
    if (left) return;
    left = true;
    document.body.classList.remove("printing");
    window.removeEventListener("afterprint", done);
    document.removeEventListener("pointerdown", done, true);
  };
  window.addEventListener("afterprint", done);
  setTimeout(() => document.addEventListener("pointerdown", done, true), 1500);
  setTimeout(done, 5 * 60 * 1000);
  window.print();
}
function printNow(html) {
  // real <img>, not a CSS background: browsers drop backgrounds unless the
  // reader ticks "Background graphics", but images always print
  const wm = S.team.mark || S.team.logo;
  $("printsheet").innerHTML =
    (wm ? `<img class="rp-wm" src="${wm}" alt="">` : "") +
    `<div class="rp-body">` + html +
    `<div class="rp-footer">${esc(S.team.name)} · ${BRAND} · printed ${esc(fmtDate(todayIso(), true))}</div>` +
    `</div>`;
  startPrint();
}

/* one game, every stat */
$("btn-report").onclick = () => {
  const g = S.game;
  const defs = statDefs();
  const { rows } = boardRows(g);
  const played = rows.filter((r) => r.sum > 0 || (r.min && r.min > 0));
  played.forEach((r, i) => (r.rank = i + 1));
  const tot = sumRows(defs, played);
  const win = winnerOf(g) || played[0];
  let html = reportHead(
    S.team.name + " " + BRAND,
    [oppLine(g), resultText(g), fmtDate(g.date, true), seasonOf(g), gtype(g) !== "game" ? (gtype(g) === "practice" ? "Practice" : "Scrimmage") : null, g.tag]
      .filter(Boolean).join("  ·  "),
    { n: tot.sum, l: HUS + " plays" }
  );
  html += reportStrip([
    { n: tot.min > 0 ? fmtApm(tot.sumM / tot.min) : "n/a", l: "Team att/min" },
    win ? { n: shortName(win.name || playerName(win.pid)), l: "Board winner" } : null,
    g.goal > 0 ? { n: `${tot.sum} / ${g.goal}`, l: tot.sum >= g.goal ? "Goal hit" : "Goal missed" } : null,
    { n: played.length, l: "Players charted" }
  ]);
  html += statTable(defs, played, { total: tot });

  // quarter splits when the game has a play by play
  if (S.events.length) {
    const per = {};
    S.events.forEach((e) => {
      const p = e.period || 1;
      per[p] = per[p] || { t: {}, sum: 0, by: {} };
      per[p].t[e.stat] = (per[p].t[e.stat] || 0) + 1;
      per[p].sum += playPts(e.stat);
      per[p].by[e.pid] = (per[p].by[e.pid] || 0) + playPts(e.stat);
    });
    const keys = Object.keys(per).map(Number).sort((a, b) => a - b);
    if (keys.length) {
      html += `<h2 class="rp-h2">By period</h2><table class="rp-table"><thead><tr><th class="l">Period</th>` +
        defs.map((sd) => `<th>${esc(sd.abbr)}</th>`).join("") + `<th>Tot</th><th class="l">Most plays</th></tr></thead><tbody>`;
      keys.forEach((k) => {
        const p = per[k];
        const topPid = Object.keys(p.by).sort((a, b) => p.by[b] - p.by[a])[0];
        html += `<tr><td class="l">${esc(periodLabel(k))}</td>` +
          defs.map((sd) => `<td>${p.t[sd.key] || ""}</td>`).join("") +
          `<td class="b">${p.sum}</td><td class="l">${esc(shortName(playerName(topPid)))} (${p.by[topPid]})</td></tr>`;
      });
      html += `</tbody></table>`;
    }
  }

  const st = standardsFor(g, rows);
  if (st) {
    html += `<h2 class="rp-h2">Team standards, grade ${st.grade} (${st.met} of ${st.total})</h2>` +
      `<table class="rp-table"><thead><tr><th class="l">Standard</th>` +
      st.lines.map((l) => `<th>${esc(l.sd.abbr)}</th>`).join("") + `</tr></thead><tbody>` +
      `<tr><td class="l">Target</td>` + st.lines.map((l) => `<td>${l.want}</td>`).join("") + `</tr>` +
      `<tr><td class="l">Actual</td>` + st.lines.map((l) => `<td class="b">${l.got}</td>`).join("") + `</tr>` +
      `<tr><td class="l">Met</td>` + st.lines.map((l) => `<td>${l.got >= l.want ? "yes" : "no"}</td>`).join("") + `</tr>` +
      `</tbody></table>`;
  }

  const units = unitsFrom(S.lineup, S.events);
  if (units.length) {
    html += `<h2 class="rp-h2">Units on the floor</h2><table class="rp-table"><thead><tr>` +
      `<th class="l">On the floor</th><th>Stints</th><th>Min</th><th>Plays</th><th>+/−</th><th>Att/Min</th></tr></thead><tbody>` +
      units.slice(0, 10).map((u) => `<tr><td class="l">${esc(unitLabel(u.pids))}</td><td>${u.stints}</td>` +
        `<td>${fmtMin(u.min)}</td><td class="b">${u.plays}</td><td>${fmtPM(plusMinus(S.lineup).units[u.pids.join("|")] || 0)}</td><td class="b">${fmtApm(u.apm)}</td></tr>`).join("") +
      `</tbody></table>`;
  }

  const zeros = rows.filter((r) => r.sum === 0 && r.min > 0);
  if (zeros.length) {
    html += `<p class="rp-note"><b>Zero club:</b> ` +
      zeros.map((r) => esc(r.name) + " (" + fmtMin(r.min) + " min)").join(", ") + `</p>`;
  }
  const tfs = (side) => (g.tf || {})[side] || {};
  const rpShots = shotLog();
  if (rpShots.length) {
    const ours = rpShots.filter((l) => l.side === "us"), byP = {};
    ours.forEach((l) => { const k = l.pid || "team"; (byP[k] = byP[k] || []).push(l); });
    const rws = Object.entries(byP).map(([pid, l]) => ({ pid, s: shooting(l) })).sort((a, b) => b.s.pts - a.s.pts);
    const ts = shooting(ours), os = shooting(rpShots.filter((l) => l.side === "them"));
    const c = (m, a) => `<td>${m}-${a}</td>`;
    html += `<h2 class="rp-h2">Box score</h2><table class="rp-table"><thead><tr><th class="l">Player</th><th>PTS</th><th>FG</th><th>3PT</th><th>FT</th><th>FG%</th><th>+/−</th></tr></thead><tbody>` +
      rws.map((r) => `<tr><td class="l">${r.pid === "team" ? "Team, no name" : esc(playerName(r.pid))}</td><td class="b">${r.s.pts}</td>${c(r.s.fgm, r.s.fga)}${c(r.s.fg3m, r.s.fg3a)}${c(r.s.ftm, r.s.fta)}<td>${pct(r.s.fgm, r.s.fga)}</td><td>${r.pid === "team" ? "" : fmtPM(plusMinus(S.lineup).players[r.pid] ?? null)}</td></tr>`).join("") +
      `<tr class="rp-foot"><td class="l">${esc(S.team.name)}</td><td class="b">${ts.pts}</td>${c(ts.fgm, ts.fga)}${c(ts.fg3m, ts.fg3a)}${c(ts.ftm, ts.fta)}<td>${pct(ts.fgm, ts.fga)}</td></tr>` +
      `<tr><td class="l">${esc(g.opponent)}</td><td class="b">${os.pts}</td>${c(os.fgm, os.fga)}${c(os.fg3m, os.fg3a)}${c(os.ftm, os.fta)}<td>${pct(os.fgm, os.fga)}</td></tr></tbody></table>`;
  }
  const pf = Object.entries(g.pfouls || {}).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
  if (pf.length || teamFoulsTotal(g, "us") || teamFoulsTotal(g, "them")) {
    const tl = (side) => teamFoulsTotal(g, side);
    const tou = (side) => { const u = (g.to || {})[side] || {}; return (u.full || 0) + (u.short || 0); };
    html += `<p class="rp-note"><b>Fouls:</b> us ${tl("us")} (${teamFoulsFirstHalf(g, "us")} + ${tl("us") - teamFoulsFirstHalf(g, "us")}), them ${tl("them")} (${teamFoulsFirstHalf(g, "them")} + ${tl("them") - teamFoulsFirstHalf(g, "them")}). ` +
      `<b>Timeouts used:</b> us ${tou("us")}, them ${tou("them")}.` +
      (pf.length ? ` <b>Personal fouls:</b> ` + pf.map(([pid, n]) => esc(shortName(playerName(pid))) + " " + n + (n >= NF.foulOut ? " (out)" : "")).join(", ") : "") + `</p>`;
  }
  const rpNote = !S.share && g.id === S.gameId ? strOf(S.gpriv.notes.note, 2000) : "";
  if (ptsNote()) html += `<p class="rp-note">${esc(ptsNote())}</p>`;
  if (rpNote) html += `<p class="rp-note"><b>Coach note:</b> ${esc(rpNote)}</p>`;
  printNow(html);
};

/* whole season, every stat */
$("btn-seasonreport").onclick = async () => {
  const defs = statDefs();
  const games = scopedGames();
  const agg = await seasonData(games);
  const rows = Object.keys(agg).map((pid) => {
    const a = agg[pid];
    return { pid, name: playerName(pid), ...a, apm: apmOf(a) };
  });
  const { perMin } = rankRows(rows, S.seasonMode);
  let rank = 0;
  rows.forEach((r) => { if (r.qual) { r.rank = ++rank; } else r.tag = "low min"; });
  const tot = sumRows(defs, rows);
  const finals = games.filter((g) => g.status === "final" && g.totals);
  const withRes = games.filter((g) => g.status === "final" && resultOf(g)); // a game still being played isn't a W or an L yet
  const nW = withRes.filter((g) => resultOf(g) === "W").length;
  const nL = withRes.filter((g) => resultOf(g) === "L").length;
  const goalGames = finals.filter((g) => g.goal > 0);
  const goalsHit = goalGames.filter((g) => gameTeamSum(g) >= g.goal).length;

  let html = reportHead(
    S.team.name + " " + BRAND,
    "Season report  ·  " + (activeSeason() === "career" ? "every season" : activeSeason()) +
      "  ·  " + games.length + " games",
    { n: tot.sum, l: HUS + " plays" }
  );
  html += reportStrip([
    withRes.length ? { n: `${nW}-${nL}`, l: "Record" } : null,
    { n: finals.length ? (finals.reduce((a, g) => a + gameTeamSum(g), 0) / finals.length).toFixed(1) : "n/a", l: "Plays per game" },
    { n: tot.min > 0 ? fmtApm(tot.sumM / tot.min) : "n/a", l: "Team att/min" },
    goalGames.length ? { n: `${goalsHit}/${goalGames.length}`, l: "Goals hit" } : null
  ]);
  html += statTable(defs, rows, { gp: true, total: tot });

  // game by game
  html += `<h2 class="rp-h2">Game by game</h2><table class="rp-table"><thead><tr>` +
    `<th class="l">Date</th><th class="l">Opponent</th><th>Result</th><th>Plays</th><th>Goal</th><th class="l">Board winner</th></tr></thead><tbody>`;
  games.slice().sort((a, b) => (a.order || 0) - (b.order || 0)).forEach((g) => {
    const w = winnerOf(g);
    const plays = gameTeamSum(g);
    html += `<tr><td class="l">${esc(fmtDate(g.date, true))}</td><td class="l">${esc(oppLine(g))}</td>` +
      `<td>${esc(resultText(g))}</td><td class="b">${plays || ""}</td>` +
      `<td>${g.goal > 0 ? (plays >= g.goal ? "hit" : plays + "/" + g.goal) : ""}</td>` +
      `<td class="l">${w ? esc(shortName(playerName(w.pid))) : ""}</td></tr>`;
  });
  html += `</tbody></table>`;

  // records
  const recs = [];
  let teamRec = null;
  const best = {};
  finals.forEach((g) => {
    let gTeam = 0;
    cachedRows(g).forEach((r) => {
      gTeam += r.sum;
      defs.forEach((sd) => {
        const v = r.t[sd.key] || 0;
        if (v > 0 && (!best[sd.key] || v > best[sd.key].v)) best[sd.key] = { v, pid: r.pid, g };
      });
      if (!best.__plays || r.sum > best.__plays.v) best.__plays = { v: r.sum, pid: r.pid, g };
    });
    if (gTeam > 0 && (!teamRec || gTeam > teamRec.v)) teamRec = { v: gTeam, g };
  });
  if (teamRec) recs.push(["Team " + HUS + " plays", "Everyone", teamRec.v, teamRec.g]);
  if (best.__plays) recs.push([HusCap + " plays", shortName(playerName(best.__plays.pid)), best.__plays.v, best.__plays.g]);
  defs.forEach((sd) => { const b = best[sd.key]; if (b) recs.push([sd.label, shortName(playerName(b.pid)), b.v, b.g]); });
  if (recs.length) {
    html += `<h2 class="rp-h2">Record book, best single games</h2><table class="rp-table"><thead><tr>` +
      `<th class="l">Category</th><th class="l">Player</th><th>Best</th><th class="l">Game</th></tr></thead><tbody>` +
      recs.map(([label, who, v, g]) =>
        `<tr><td class="l">${esc(label)}</td><td class="l">${esc(who)}</td><td class="b">${v}</td>` +
        `<td class="l">${esc(oppLine(g))}${g.date ? ", " + esc(fmtDate(g.date, true)) : ""}</td></tr>`).join("") +
      `</tbody></table>`;
  }
  if (perMin && rows.some((r) => !r.qual)) {
    html += `<p class="rp-note">Ranked players have at least a fifth of the team's top minutes. Others are listed as low min.</p>`;
  }
  if (ptsNote()) html += `<p class="rp-note">${esc(ptsNote())}</p>`;
  printNow(html);
};

/* ================================================================
   SEASON
================================================================ */
/* a live game's events for the season views: the open game straight from memory, any other live
   game cached for 30 seconds, so a busy bench doesn't re-download every game on every tap */
const liveEvCache = {};
async function liveEventsOf(g) {
  if (g.id === S.gameId && S.events.length) return S.events;
  const c = liveEvCache[g.id];
  if (c && Date.now() - c.at < 30000) return c.rows;
  const qs = await db.collection("teams/" + S.teamId + "/games/" + g.id + "/events").get().catch(() => null);
  const rows = qs ? cleanAll(qs, cleanEvent) : c ? c.rows : [];
  liveEvCache[g.id] = { at: Date.now(), rows };
  return rows;
}
/* minutes for one player in one game: the coach's number, else the live tracker for a game still going */
const gameMinutes = (g, pid) => (g.status === "final" ? (g.minutes || {})[pid] : displayMinutes(g, pid)) || 0;
/* attitude per minute counts only plays from games that have minutes for that player */
const apmOf = (a) => (a && a.min > 0 ? (a.sumM || 0) / a.min : null);
async function seasonData(games) {
  // finalized/imported games carry totals; live games aggregate on the fly
  const defs = statDefs();
  const agg = {}; // pid -> {t:{}, sum, sumM (plays in games with minutes), min, games}
  const bump = (pid, t, min) => {
    const a = (agg[pid] = agg[pid] || { t: {}, sum: 0, sumM: 0, min: 0, games: 0 });
    let any = false, n = 0;
    defs.forEach((sd) => {
      const v = (t && t[sd.key]) || 0;
      if (v) { a.t[sd.key] = (a.t[sd.key] || 0) + v; n += v * playPts(sd.key); any = true; }
    });
    a.sum += n;
    if (min > 0) { a.min += min; a.sumM += n; any = true; }
    if (any) a.games++;
  };
  const evs = await Promise.all(games.map((g) => (g.status === "live" ? liveEventsOf(g) : null)));
  games.forEach((g, i) => {
    if (g.totals && g.status === "final") {
      const pids = new Set([...Object.keys(g.totals || {}), ...Object.keys(g.minutes || {})]);
      pids.forEach((pid) => bump(pid, g.totals[pid], gameMinutes(g, pid)));
    } else if (g.status === "live") {
      const t = {};
      (evs[i] || []).forEach((e) => { t[e.pid] = t[e.pid] || {}; t[e.pid][e.stat] = (t[e.pid][e.stat] || 0) + 1; });
      const pids = new Set([...Object.keys(t), ...Object.keys(g.minutes || {}), ...Object.keys(g.minAcc || {})]);
      pids.forEach((pid) => bump(pid, t[pid], gameMinutes(g, pid)));
    }
  });
  return agg;
}

/* per-minute ranking with a minutes qualifier; unqualified rows follow the ranked ones */
function rankRows(rows, mode) {
  const anyMin = rows.some((r) => r.min > 0);
  const topMin = Math.max(0, ...rows.map((r) => r.min || 0));
  const perMin = mode === "apm" && anyMin;
  rows.forEach((r) => (r.qual = !perMin || (r.min || 0) >= QUALIFY_SHARE * topMin));
  rows.sort((a, b) => {
    if (perMin) {
      if (a.qual !== b.qual) return a.qual ? -1 : 1;
      const av = a.apm ?? -1, bv = b.apm ?? -1;
      if (bv !== av) return bv - av;
    }
    return b.sum - a.sum || a.name.localeCompare(b.name);
  });
  return { anyMin, topMin, perMin };
}

function niceMax(v) {
  const step = v > 200 ? 50 : v > 100 ? 20 : v > 40 ? 10 : 5;
  return Math.max(step, Math.ceil(v / step) * step);
}

function scopeLabel() {
  const s = activeSeason();
  return s === "career" ? "career" : s;
}

/* team attitude plays per game, oldest to newest, win/loss encoded */
function renderTrend(games, avg) {
  const card = $("trendcard");
  const list = games.filter((g) => g.status === "final" && g.totals).sort((a, b) => (a.order || 0) - (b.order || 0));
  card.hidden = list.length < 2;
  if (card.hidden) return;
  const host = $("trend");
  const vals = list.map(gameTeamSum);
  const anyRes = list.some((g) => resultOf(g));
  const n = list.length;
  const padL = 34, padR = 52, padT = 12, padB = anyRes ? 26 : 10;
  const W = Math.max(host.clientWidth || 600, padL + padR + n * 20);
  const H = 200;
  const plotW = W - padL - padR, plotH = H - padT - padB;
  const step = plotW / n;
  const bw = Math.max(6, Math.min(24, step - 2));
  const vmax = niceMax(Math.max(...vals, avg || 0));
  const base = padT + plotH;
  const Y = (v) => base - (plotH * v) / vmax;
  let svg = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Team ${HUS} plays by game">`;
  [0, vmax / 2, vmax].forEach((t) => {
    svg += `<line x1="${padL}" x2="${W - padR}" y1="${Y(t).toFixed(1)}" y2="${Y(t).toFixed(1)}" class="tr-grid"></line>`;
    svg += `<text x="${padL - 6}" y="${(Y(t) + 4).toFixed(1)}" class="tr-axis" text-anchor="end">${Math.round(t)}</text>`;
  });
  list.forEach((g, i) => {
    const v = vals[i];
    const x = padL + i * step + (step - bw) / 2;
    const y = Y(v);
    const h = base - y;
    const r = Math.min(4, bw / 2, h);
    const res = resultOf(g);
    const cls = !anyRes || res === "W" ? "tr-w" : res === "L" ? "tr-l" : "tr-n";
    if (h > 0.5) {
      svg += `<path d="M${x.toFixed(1)},${base} V${(y + r).toFixed(1)} Q${x.toFixed(1)},${y.toFixed(1)} ${(x + r).toFixed(1)},${y.toFixed(1)} ` +
        `H${(x + bw - r).toFixed(1)} Q${(x + bw).toFixed(1)},${y.toFixed(1)} ${(x + bw).toFixed(1)},${(y + r).toFixed(1)} V${base} Z" class="${cls}"></path>`;
    }
    if (anyRes) svg += `<text x="${(x + bw / 2).toFixed(1)}" y="${H - 8}" class="tr-wl" text-anchor="middle">${res || "–"}</text>`;
    svg += `<rect x="${(padL + i * step).toFixed(1)}" y="0" width="${step.toFixed(1)}" height="${H}" class="tr-hit" data-i="${i}"></rect>`;
  });
  if (avg != null) {
    svg += `<line x1="${padL}" x2="${W - padR}" y1="${Y(avg).toFixed(1)}" y2="${Y(avg).toFixed(1)}" class="tr-avg"></line>`;
    svg += `<text x="${W - padR + 6}" y="${(Y(avg) + 4).toFixed(1)}" class="tr-avglab">AVG ${Math.round(avg)}</text>`;
  }
  svg += `</svg>`;
  host.innerHTML = svg;
  $("trend-cap").textContent = `${n} games, oldest to newest.` + (anyRes ? " Wins in team color, losses in gray." : "");

  const tip = $("charttip");
  host.querySelectorAll(".tr-hit").forEach((hit) => {
    const g = list[+hit.dataset.i];
    const v = vals[+hit.dataset.i];
    const mins = Object.values(g.minutes || {}).reduce((a, b) => a + b, 0);
    const html =
      `<b>${esc(oppLine(g))}</b>` +
      `<span>${esc([fmtDate(g.date, true), resultText(g)].filter(Boolean).join(" · "))}</span>` +
      `<span>${v} ${HUS} plays${mins > 0 ? " · " + fmtApm(v / mins) + " per min" : ""}</span>`;
    hit.addEventListener("mouseenter", () => { tip.innerHTML = html; tip.hidden = false; });
    hit.addEventListener("mousemove", (e) => {
      const tw = tip.offsetWidth || 180;
      tip.style.left = Math.min(window.innerWidth - tw - 8, e.clientX + 14) + "px";
      tip.style.top = e.clientY - 12 - (tip.offsetHeight || 50) + "px";
    });
    hit.addEventListener("mouseleave", () => (tip.hidden = true));
    hit.addEventListener("click", () => { tip.hidden = true; openGame(g.id); });
  });
}

/* attitude plays against the final margin, one dot per game */
function renderMargin(games) {
  const card = $("margincard");
  const list = games.filter((g) => g.status === "final" && g.totals && resultOf(g));
  card.hidden = list.length < 4;
  if (card.hidden) return;
  const pts = list.map((g) => ({ g, x: (+g.us) - (+g.them), y: gameTeamSum(g) }));
  const host = $("margin");
  const W = Math.max(host.clientWidth || 600, 320), H = 220;
  const padL = 36, padR = 16, padT = 14, padB = 30;
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  const xmax = Math.max(5, ...xs.map(Math.abs));
  const ymax = niceMax(Math.max(...ys)), ymin = Math.max(0, Math.floor(Math.min(...ys) / 10) * 10 - 10);
  const X = (v) => padL + ((v + xmax) / (2 * xmax)) * (W - padL - padR);
  const Y = (v) => padT + (H - padT - padB) * (1 - (v - ymin) / (ymax - ymin || 1));
  // least squares line
  const n = pts.length, mx = xs.reduce((a, b) => a + b, 0) / n, my = ys.reduce((a, b) => a + b, 0) / n;
  const sxy = pts.reduce((a, p) => a + (p.x - mx) * (p.y - my), 0), sxx = xs.reduce((a, x) => a + (x - mx) * (x - mx), 0);
  const slope = sxx ? sxy / sxx : 0, icpt = my - slope * mx;
  const syy = ys.reduce((a, y) => a + (y - my) * (y - my), 0);
  const r = sxx && syy ? sxy / Math.sqrt(sxx * syy) : 0;
  let svg = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${HusCap} plays against margin">`;
  [ymin, (ymin + ymax) / 2, ymax].forEach((t) => {
    svg += `<line x1="${padL}" x2="${W - padR}" y1="${Y(t).toFixed(1)}" y2="${Y(t).toFixed(1)}" class="tr-grid"></line>`;
    svg += `<text x="${padL - 6}" y="${(Y(t) + 4).toFixed(1)}" class="tr-axis" text-anchor="end">${Math.round(t)}</text>`;
  });
  svg += `<line x1="${X(0).toFixed(1)}" x2="${X(0).toFixed(1)}" y1="${padT}" y2="${H - padB}" class="tr-avg"></line>`;
  [-xmax, 0, xmax].forEach((t) => svg += `<text x="${X(t).toFixed(1)}" y="${H - 10}" class="tr-axis" text-anchor="middle">${t > 0 ? "+" : ""}${Math.round(t)}</text>`);
  svg += `<line x1="${X(-xmax).toFixed(1)}" y1="${Y(icpt - slope * xmax).toFixed(1)}" x2="${X(xmax).toFixed(1)}" y2="${Y(icpt + slope * xmax).toFixed(1)}" class="mg-fit"></line>`;
  pts.forEach((p, i) => {
    const cls = resultOf(p.g) === "W" ? "tr-w" : resultOf(p.g) === "L" ? "tr-l" : "tr-n";
    svg += `<circle cx="${X(p.x).toFixed(1)}" cy="${Y(p.y).toFixed(1)}" r="6" class="mg-dot ${cls}" data-i="${i}"></circle>`;
  });
  svg += `<text x="${W - padR}" y="${H - 10}" class="tr-axis" text-anchor="end">margin</text></svg>`;
  host.innerHTML = svg;
  const big = pts.filter((p) => p.x >= 10), close = pts.filter((p) => Math.abs(p.x) < 10), bad = pts.filter((p) => p.x <= -10);
  const avg = (a) => (a.length ? (a.reduce((s, p) => s + p.y, 0) / a.length).toFixed(1) : null);
  const bits = [];
  if (big.length) bits.push(`${avg(big)} plays in wins by 10 or more (${big.length})`);
  if (close.length) bits.push(`${avg(close)} in games inside 10 (${close.length})`);
  if (bad.length) bits.push(`${avg(bad)} in losses by 10 or more (${bad.length})`);
  const strength = Math.abs(r) >= 0.5 ? "a strong" : Math.abs(r) >= 0.25 ? "a modest" : "little";
  $("margin-cap").textContent = `${strength} link between hustle and margin (r = ${r.toFixed(2)}). ` + bits.join(", ") + ".";
  const tip = $("charttip");
  host.querySelectorAll(".mg-dot").forEach((d) => {
    const p = pts[+d.dataset.i];
    d.addEventListener("mouseenter", () => { tip.innerHTML = `<b>${esc(oppLine(p.g))}</b><span>${esc(resultText(p.g))}${p.g.date ? " · " + esc(fmtDate(p.g.date)) : ""}</span><span>${p.y} ${HUS} plays</span>`; tip.hidden = false; });
    d.addEventListener("mousemove", (e) => { tip.style.left = Math.min(window.innerWidth - 200, e.clientX + 14) + "px"; tip.style.top = (e.clientY - 60) + "px"; });
    d.addEventListener("mouseleave", () => (tip.hidden = true));
    d.addEventListener("click", () => { tip.hidden = true; openGame(p.g.id); });
  });
}

/* team attitude in wins vs losses, overall and per stat */
function renderWinLoss(games) {
  const card = $("wlcard");
  const fin = games.filter((g) => g.status === "final" && g.totals && ["W", "L"].includes(resultOf(g)));
  const w = fin.filter((g) => resultOf(g) === "W");
  const l = fin.filter((g) => resultOf(g) === "L");
  card.hidden = !(w.length && l.length);
  if (card.hidden) return;
  const defs = statDefs();
  const avg = (arr, fn) => arr.reduce((a, g) => a + fn(g), 0) / arr.length;
  const statSum = (key) => (g) => Object.values(g.totals).reduce((a, t) => a + (t[key] || 0), 0);
  const wAvg = avg(w, gameTeamSum), lAvg = avg(l, gameTeamSum);
  const top = Math.max(wAvg, lAvg) || 1;
  const d = wAvg - lAvg;
  const stats = defs.map((sd) => {
    const wv = avg(w, statSum(sd.key)), lv = avg(l, statSum(sd.key));
    return { sd, wv, lv, d: wv - lv };
  }).filter((s) => s.wv || s.lv).sort((a, b) => b.d - a.d);
  const lead = stats[0];
  const sign = (x) => (x >= 0 ? "+" : "−") + Math.abs(x).toFixed(1);
  $("wl-body").innerHTML =
    `<p class="wl-head">${d >= 0
      ? `<b>${sign(d)}</b> ${HUS} plays per game when you win.`
      : `<b>${Math.abs(d).toFixed(1)} fewer</b> ${HUS} plays per game in wins than losses.`}</p>` +
    `<div class="wl-bars">` +
      `<div class="wl-row"><span class="wl-k">Wins <i>${w.length}</i></span><div class="wl-track"><div class="wl-fill tr-w" style="width:${(100 * wAvg / top).toFixed(1)}%"></div></div><b>${wAvg.toFixed(1)}</b></div>` +
      `<div class="wl-row"><span class="wl-k">Losses <i>${l.length}</i></span><div class="wl-track"><div class="wl-fill tr-l" style="width:${(100 * lAvg / top).toFixed(1)}%"></div></div><b>${lAvg.toFixed(1)}</b></div>` +
    `</div>` +
    (lead && lead.d > 0 ? `<p class="muted" style="margin:10px 0 6px">Biggest gap: <b>${esc(lead.sd.label)}</b>, ${sign(lead.d)} per game in wins.</p>` : "") +
    `<div class="tablewrap" style="box-shadow:none"><table class="board wl-table"><thead><tr><th>Per game</th><th>Wins</th><th>Losses</th><th>Gap</th></tr></thead><tbody>` +
    stats.map((s) => `<tr><td class="nm">${esc(s.sd.label)}</td><td>${s.wv.toFixed(1)}</td><td>${s.lv.toFixed(1)}</td>` +
      `<td class="${s.d > 0 ? "gap-up" : s.d < 0 ? "gap-down" : ""}">${sign(s.d)}</td></tr>`).join("") +
    `</tbody></table></div>`;
}

let seasonRenderSeq = 0;
async function renderSeason() {
  const seq = ++seasonRenderSeq;
  renderScopeChips($("season-scope"), renderSeason);
  const defs = statDefs();
  const games = scopedGames();
  const agg = await seasonData(games);
  if (seq !== seasonRenderSeq) return; // a newer render started while events loaded
  const rows = Object.keys(agg).map((pid) => {
    const a = agg[pid];
    return { pid, name: playerName(pid), ...a, apm: apmOf(a) };
  });
  const mode = S.seasonMode;
  const { anyMin, topMin, perMin } = rankRows(rows, mode);

  // board wins (hard hat count)
  const wins = {};
  games.forEach((g) => { const w = winnerOf(g); if (w) wins[w.pid] = (wins[w.pid] || 0) + 1; });
  const winLeader = Object.keys(wins).sort((a, b) => wins[b] - wins[a])[0];

  const finals = games.filter((g) => g.status === "final" && g.totals);
  const perGame = finals.length ? finals.reduce((a, g) => a + gameTeamSum(g), 0) / finals.length : null;
  const withRes = games.filter((g) => g.status === "final" && resultOf(g)); // a game still being played isn't a W or an L yet
  const nW = withRes.filter((g) => resultOf(g) === "W").length;
  const nL = withRes.filter((g) => resultOf(g) === "L").length;
  const nT = withRes.length - nW - nL;
  const goalGames = finals.filter((g) => g.goal > 0);
  const goalsHit = goalGames.filter((g) => gameTeamSum(g) >= g.goal).length;
  const teamSum = rows.reduce((a, r) => a + r.sum, 0);
  const teamMin = rows.reduce((a, r) => a + (r.min || 0), 0);
  const leader = rows.find((r) => r.qual && r.sum > 0);

  const tl = $("season-tiles");
  tl.innerHTML = "";
  // Spring Ford: plain team numbers from the final scores, nothing per minute
  const ptsFor = withRes.reduce((a, g) => a + (Number(g.us) || 0), 0), ptsAg = withRes.reduce((a, g) => a + (Number(g.them) || 0), 0);
  const avgOf = (v) => (withRes.length ? (v / withRes.length).toFixed(1) : "—");
  const margin = withRes.length ? (ptsFor - ptsAg) / withRes.length : null;
  (SF_HOST ? [
    withRes.length ? { n: `${nW}-${nL}${nT ? "-" + nT : ""}`, l: "Record" } : { n: games.length, l: "Games" },
    { n: avgOf(ptsFor), l: "Points per game" },
    { n: avgOf(ptsAg), l: "Points allowed" },
    { n: margin == null ? "—" : (margin > 0 ? "+" : "") + margin.toFixed(1), l: "Average margin" },
    ...[["home", "At home"], ["away", "On the road"]].map(([loc, l]) => {
      const gs = withRes.filter((g) => g.loc === loc);
      return { n: gs.length ? `${gs.filter((g) => resultOf(g) === "W").length}-${gs.filter((g) => resultOf(g) === "L").length}` : "—", l };
    })
  ] : [
    withRes.length
      ? { n: `${nW}-${nL}${nT ? "-" + nT : ""}`, l: `${S.scope.type === "scrimmage" ? "Scrimmage record" : "Record"} (${games.length} ${scopeUnit(games.length)})` }
      : { n: games.length, l: scopeUnit(2).replace(/^./, (c) => c.toUpperCase()) },
    { n: perGame != null ? perGame.toFixed(1) : "—", l: "Plays per game" },
    { n: anyMin && teamMin > 0 ? fmtApm(rows.reduce((a, r) => a + (r.sumM != null ? r.sumM : r.min > 0 ? r.sum : 0), 0) / teamMin) : "—", l: "Team att/min" },
    { n: leader ? shortName(leader.name) : "—", l: perMin ? "Leader (per min)" : "Leader (total)" },
    { n: winLeader ? shortName(playerName(winLeader)) : "—", l: winLeader ? "Board wins (" + wins[winLeader] + ")" : "Board wins" },
    goalGames.length ? { n: `${goalsHit}/${goalGames.length}`, l: "Goals hit" } : null
  ]).filter(Boolean).forEach((t) => {
    tl.appendChild(el("div", "tile", `<div class="n">${esc(String(t.n))}</div><div class="l">${esc(t.l)}</div>`));
  });

  renderTrend(games, perGame);
  renderSeasonShots(games);
  renderSeasonBox(games);
  if (typeof renderSeasonReports === "function") renderSeasonReports(games);   // js/reports.js: 10 Pack, by quarter, clutch, assists, fouls
  renderWinLoss(games);
  renderMargin(games);

  // category leaders
  const lg = $("leaders");
  lg.innerHTML = "";
  defs.forEach((sd) => {
    const top = Object.keys(agg)
      .map((pid) => ({ pid, v: agg[pid].t[sd.key] || 0 }))
      .filter((x) => x.v > 0)
      .sort((a, b) => b.v - a.v).slice(0, 3);
    if (!top.length) return;
    const card = el("div", "leadcard");
    card.innerHTML = `<div class="lc-t">${esc(sd.label)}</div>` + top.map((x, i) =>
      `<div class="lc-row${i === 0 ? " first" : ""}"><span class="r">${i + 1}</span><span class="n nm-link" data-pp="${x.pid}">${esc(shortName(playerName(x.pid)))}</span><span class="v">${x.v}</span></div>`
    ).join("");
    lg.appendChild(card);
  });
  wireProfileLinks(lg);

  // record book: best single games in scope
  const rb = $("recordbook");
  rb.innerHTML = "";
  const recs = {};
  let teamRec = null;
  finals.forEach((g) => {
    let gTeam = 0;
    cachedRows(g).forEach((r) => {
      gTeam += r.sum;
      defs.forEach((sd) => {
        const v = r.t[sd.key] || 0;
        if (v > 0 && (!recs[sd.key] || v > recs[sd.key].v)) recs[sd.key] = { v, pid: r.pid, g };
      });
      if (!recs.__plays || r.sum > recs.__plays.v) recs.__plays = { v: r.sum, pid: r.pid, g };
    });
    if (gTeam > 0 && (!teamRec || gTeam > teamRec.v)) teamRec = { v: gTeam, g };
  });
  const recRows = [];
  if (teamRec) recRows.push({ label: "Team " + HUS + " plays", who: "Everyone", v: teamRec.v, g: teamRec.g });
  if (recs.__plays) recRows.push({ label: HusCap + " plays", who: shortName(playerName(recs.__plays.pid)), v: recs.__plays.v, g: recs.__plays.g, pid: recs.__plays.pid });
  defs.forEach((sd) => {
    const r = recs[sd.key];
    if (r) recRows.push({ label: sd.label, who: shortName(playerName(r.pid)), v: r.v, g: r.g, pid: r.pid });
  });
  recRows.forEach((r) => {
    rb.appendChild(el("div", "recrow",
      `<span class="rec-l">${esc(r.label)}</span>` +
      `<span class="rec-w${r.pid ? " nm-link" : ""}"${r.pid ? ` data-pp="${r.pid}"` : ""}>${esc(r.who)}</span>` +
      `<span class="rec-v">${r.v}</span>` +
      `<span class="rec-o">${esc(oppLine(r.g))}${r.g.date ? "<br>" + esc(fmtDate(r.g.date, true)) : ""}</span>`));
  });
  $("recordbook-card").hidden = !recRows.length;
  $("rb-cap").textContent = activeSeason() === "career"
    ? "Best single games across every season, updated automatically."
    : `Best single games of ${scopeLabel()}, updated automatically.`;
  wireProfileLinks(rb);

  // the board
  const tbl = $("seasontable");
  const maxV = Math.max(0.0001, ...rows.filter((r) => r.qual).map((r) => (perMin ? (r.apm ?? 0) : r.sum)));
  let h = "<thead><tr><th></th><th class='l'>Player</th><th>GP</th>";
  defs.forEach((sd) => (h += `<th title="${esc(sd.label)}">${esc(sd.abbr)}</th>`));
  h += "<th>Tot</th><th>Min</th><th>Att/Min</th></tr></thead><tbody>";
  let rank = 0;
  rows.forEach((r) => {
    if (r.qual) rank++;
    h += `<tr${r.qual ? "" : ' class="unq"'}><td class="rk">${r.qual ? `<span class="rkbox${rank <= 3 ? " m" + rank : ""}">${rank}</span>` : ""}</td>`;
    h += nmCell(r.pid, r.name, r.qual ? "" : '<span class="lowmin">Low min</span>');
    h += `<td>${r.games}</td>`;
    defs.forEach((sd) => (h += `<td>${r.t[sd.key] || ""}</td>`));
    const p = r.qual ? Math.round(100 * ((perMin ? (r.apm ?? 0) : r.sum) / maxV)) : 0;
    h += `<td class="tot">${r.sum}</td><td>${r.min > 0 ? fmtMin(r.min) : "—"}</td><td class="apm" style="--p:${p}%">${fmtApm(r.apm)}</td></tr>`;
  });
  h += "</tbody>";
  tbl.innerHTML = h;
  wireProfileLinks(tbl);
  const cut = Math.ceil(QUALIFY_SHARE * topMin);
  $("season-foot").textContent = perMin && rows.some((r) => !r.qual)
    ? `Per-minute ranks need at least ${cut} minutes (a fifth of the most minutes played). Players under that are listed after the ranked ones. Tap a player for their profile.`
    : "Tap a player for their profile and game log.";
  if (ptsNote()) $("season-foot").textContent += " " + ptsNote();
  S.seasonCsv = { rows, defs, games: games.length, record: withRes.length ? `${nW}-${nL}${nT ? "-" + nT : ""}` : "", perMin };
}

$("btn-seasoncsv").onclick = () => {
  const c = S.seasonCsv;
  if (!c) return;
  const out = [["Rank", "Number", "Player", "Games", ...c.defs.map((sd) => sd.label), "Total", "Minutes", HusCap + " per minute", "Qualified"]];
  let rank = 0;
  c.rows.forEach((r) => {
    if (r.qual) rank++;
    out.push([r.qual ? rank : "", playerNum(r.pid) ?? "", r.name, r.games, ...c.defs.map((sd) => r.t[sd.key] || 0), r.sum,
      r.min > 0 ? fmtMin(r.min) : "", r.apm != null ? fmtApm(r.apm) : "", r.qual ? "yes" : "no"]);
  });
  if (ptsNote()) out.push([ptsNote()]);
  downloadCsv(`${S.team.name} ${HUS} ${scopeLabel()}`, out);
};

$("sb-mode-apm").onclick = () => { S.seasonMode = "apm"; $("sb-mode-apm").classList.add("on"); $("sb-mode-tot").classList.remove("on"); renderSeason(); };
$("sb-mode-tot").onclick = () => { S.seasonMode = "tot"; $("sb-mode-tot").classList.add("on"); $("sb-mode-apm").classList.remove("on"); renderSeason(); };

/* ================================================================
   PLAYER PROFILE
================================================================ */
/* A player's page opens at its top (Adam, 11/29: "it opens up with their name at the top of the screen
   and you have to scroll up to see it"); Back goes to the same spot on the screen it came from. */
function openPlayer(pid) {
  const cur = VIEWS.find((k) => !$("view-" + k).hidden);
  if (cur && cur !== "player") { S.playerFrom = cur; S.playerFromY = window.abPageY ? window.abPageY() : window.scrollY || 0; }
  S.playerId = pid;
  location.hash = "player";
  showView("player");
  renderPlayer();
  window.scrollTo(0, 0);
}
$("btn-backplayer").onclick = () => {
  const y = S.playerFromY || 0;
  S.playerFromY = 0;
  if (S.playerFrom === "game" && S.gameId) openGame(S.gameId, true);
  else nav(VIEWS.includes(S.playerFrom) && S.playerFrom !== "player" && S.playerFrom !== "auth" ? S.playerFrom : "roster");
  if (y) setTimeout(() => window.scrollTo(0, y), 60);
};
$("btn-editplayer").onclick = () => {
  const p = S.players.find((x) => x.id === S.playerId);
  if (p) editPlayer(p);
};
$("btn-targets").onclick = () => {
  const p = S.players.find((x) => x.id === S.playerId);
  if (!p) return;
  const t = p.targets || {};
  modal("Targets for " + esc(p.name),
    `<p class="muted" style="margin:0 0 10px">How many of each, per game. Leave a box blank to skip it.</p>` +
    `<div class="stdedit">` + statDefs().map((sd) =>
      `<label class="stdrow"><span>${esc(sd.label)}</span>` +
      `<input data-tgt="${esc(sd.key)}" inputmode="numeric" value="${t[sd.key] || ""}" placeholder="—"></label>`).join("") +
    `</div>`,
    [{ label: "Save", cb: async () => {
      const out = {};
      document.querySelectorAll("[data-tgt]").forEach((inp) => {
        const v = parseInt(inp.value, 10);
        if (isFinite(v) && v > 0) out[inp.dataset.tgt] = v;
      });
      await db.collection("teams/" + S.teamId + "/players").doc(p.id).update({ targets: out });
      toast("Targets saved");
    } }]);
};

async function playerGameLog(pid, games) {
  const log = [];
  for (const g of games) {
    let t = null;
    const min = g.status === "final" ? (g.minutes || {})[pid] : displayMinutes(g, pid) ?? undefined;
    if (g.totals && g.status === "final") t = g.totals[pid];
    else if (g.status === "live") {
      const tt = {};
      (await liveEventsOf(g)).forEach((e) => { if (e.pid === pid) tt[e.stat] = (tt[e.stat] || 0) + 1; });
      t = Object.keys(tt).length ? tt : null;
    }
    if (t || min != null) log.push({ g, t: t || {}, min });
  }
  return log;
}

let playerRenderSeq = 0;
async function renderPlayer() {
  const seq = ++playerRenderSeq;
  const p = S.players.find((x) => x.id === S.playerId);
  if (!p) { if (S.players.length) nav("roster"); return; }
  const num = p.num !== "" && p.num != null ? p.num : null;
  $("playerhead").innerHTML =
    (playerPhoto(p) ? `<img class="pphoto-big" src="${playerPhoto(p)}" alt="">` :
      num != null || !S.team.logo ? `<span class="pnum">${num != null ? esc(num) : ""}</span>`
      : `<img class="pghost" src="${S.team.logo}" alt="">`) +
    `<div class="pname">${esc(p.name)}</div>` +
    `<div class="pmeta">${[num != null ? "#" + num : null, p.active === false ? "Inactive" : null].filter(Boolean).map(esc).join(" · ") || "&nbsp;"}</div>`;
  renderScopeChips($("player-scope"), renderPlayer);
  const defs = statDefs();
  const pid = p.id;
  const games = scopedGames();
  const [log, agg] = await Promise.all([playerGameLog(pid, games), seasonData(games)]);
  if (seq !== playerRenderSeq || S.playerId !== pid) return; // navigated away mid-fetch
  const sumOf = (r) => defPts(defs, r.t);
  let sum = 0, sumM = 0, min = 0;
  log.forEach((r) => { const n = sumOf(r); sum += n; if (r.min > 0) { sumM += n; min += r.min; } });
  const apm = min > 0 ? sumM / min : null;
  const boardWins = games.reduce((a, g) => { const w = winnerOf(g); return a + (w && w.pid === pid ? 1 : 0); }, 0);

  // where this player ranks on the team, using the same qualifier as the season board
  const teamRows = Object.keys(agg).map((id) => ({
    pid: id, name: playerName(id), ...agg[id], apm: apmOf(agg[id])
  }));
  const { perMin } = rankRows(teamRows, "apm");
  const qualified = teamRows.filter((r) => r.qual);
  const me = teamRows.find((r) => r.pid === pid);
  const rank = me && me.qual ? qualified.indexOf(me) + 1 : null;
  const teamSum = teamRows.reduce((a, r) => a + (r.sumM || 0), 0);
  const teamMin = teamRows.reduce((a, r) => a + (r.min || 0), 0);
  const teamApm = teamMin > 0 ? teamSum / teamMin : null;
  const vsTeam = apm != null && teamApm ? Math.round(100 * (apm / teamApm - 1)) : null;

  const tiles = $("playertiles");
  tiles.innerHTML = "";
  [
    { n: log.length, l: "Games" },
    { n: sum, l: HusCap + " plays" },
    { n: apm != null ? fmtApm(apm) : "—", l: "Att/Min" },
    perMin ? { n: rank ? `#${rank} of ${qualified.length}` : "Low min", l: "Team rank" } : null,
    vsTeam != null ? { n: (vsTeam >= 0 ? "+" : "−") + Math.abs(vsTeam) + "%", l: "Vs team rate" } : null,
    { n: boardWins, l: "Board wins" }
  ].filter(Boolean).forEach((t) => tiles.appendChild(el("div", "tile", `<div class="n">${esc(String(t.n))}</div><div class="l">${esc(t.l)}</div>`)));

  // wins vs losses for this player
  const split = (res) => {
    const rs = log.filter((r) => resultOf(r.g) === res);
    const s = rs.reduce((a, r) => a + sumOf(r), 0);
    const m = rs.reduce((a, r) => a + (r.min || 0), 0);
    return { n: rs.length, s, m, rate: m > 0 ? s / m : null, per: rs.length ? s / rs.length : null };
  };
  const sw = split("W"), sl = split("L");
  const showSplit = sw.n > 0 && sl.n > 0;
  $("psplit").hidden = !showSplit;
  if (showSplit) {
    const useRate = sw.rate != null && sl.rate != null;
    const wv = useRate ? sw.rate : sw.per, lv = useRate ? sl.rate : sl.per;
    const top = Math.max(wv, lv) || 1;
    const fmtV = (v) => (useRate ? fmtApm(v) : v.toFixed(1));
    $("psplit-body").innerHTML =
      `<div class="wl-bars">` +
      `<div class="wl-row"><span class="wl-k">Wins <i>${sw.n}</i></span><div class="wl-track"><div class="wl-fill tr-w" style="width:${(100 * wv / top).toFixed(1)}%"></div></div><b>${fmtV(wv)}</b></div>` +
      `<div class="wl-row"><span class="wl-k">Losses <i>${sl.n}</i></span><div class="wl-track"><div class="wl-fill tr-l" style="width:${(100 * lv / top).toFixed(1)}%"></div></div><b>${fmtV(lv)}</b></div>` +
      `</div><p class="muted" style="margin:8px 0 0">${useRate ? HusCap + " per minute" : HusCap + " plays per game"} in wins and in losses.</p>`;
  }

  // sparkline: per-game APM (or plays when no minutes), oldest to newest
  const chron = log.slice().sort((a, b) => (a.g.order || 0) - (b.g.order || 0));
  const vals = chron.map((r) => {
    const s = sumOf(r);
    return r.min > 0 ? s / r.min : s;
  });
  const sparkOn = vals.length >= 2;
  $("sparkcard").hidden = !sparkOn;
  if (sparkOn) {
    const sp = $("spark");
    const W = Math.max(240, Math.round(sp.clientWidth || 320)), H = 88, pad = 7;
    sp.setAttribute("viewBox", `0 0 ${W} ${H}`);
    sp.removeAttribute("preserveAspectRatio");
    const vmax = Math.max(...vals, 0.0001), vmin = Math.min(...vals, 0);
    const X = (i) => pad + (W - 2 * pad) * (i / (vals.length - 1));
    const Y = (v) => H - pad - (H - 2 * pad) * ((v - vmin) / (vmax - vmin || 1));
    const pts = vals.map((v, i) => `${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join(" ");
    const area = `${pad},${H - pad} ` + pts + ` ${(W - pad).toFixed(1)},${H - pad}`;
    const best = vals.indexOf(Math.max(...vals));
    $("spark").innerHTML =
      `<polygon points="${area}" class="sp-area"></polygon>` +
      `<polyline points="${pts}" class="sp-line"></polyline>` +
      vals.map((v, i) => `<circle cx="${X(i).toFixed(1)}" cy="${Y(v).toFixed(1)}" r="${i === best ? 4 : 2.4}" class="sp-dot${i === best ? " best" : ""}"></circle>`).join("");
    const bestGame = chron[best];
    $("spark-cap").textContent =
      (min > 0 ? HusCap + " per minute" : HusCap + " plays") + " by game, oldest to newest. Best: " +
      (bestGame.min > 0 ? fmtApm(vals[best]) : vals[best]) + " " + oppLine(bestGame.g) +
      (bestGame.g.date ? ", " + fmtDate(bestGame.g.date, true) : "") + ".";
  }

  // per game targets
  const targets = p.targets || {};
  const tKeys = defs.filter((sd) => targets[sd.key] > 0);
  $("targetscard").hidden = !(tKeys.length || (S.role === "coach" && !S.share));
  if (tKeys.length) {
    $("targets-body").innerHTML = tKeys.map((sd) => {
      const want = targets[sd.key];
      const got = log.reduce((a, r) => a + (r.t[sd.key] || 0), 0);
      const avg = log.length ? got / log.length : 0;
      const met = log.filter((r) => (r.t[sd.key] || 0) >= want).length;
      const pct = Math.min(100, Math.round((100 * avg) / want));
      const ok = avg >= want;
      return `<div class="std${ok ? " ok" : ""}">` +
        `<div class="std-t"><span>${esc(sd.label)}</span><b>${avg.toFixed(1)}<i> / ${want} a game</i></b></div>` +
        `<div class="std-track"><div class="std-fill" style="width:${pct}%"></div></div>` +
        `<div class="std-sub">Hit it in ${met} of ${log.length} games</div></div>`;
    }).join("");
  } else {
    $("targets-body").innerHTML = `<p class="muted" style="margin:0">No targets set for ${esc(p.name)} yet.</p>`;
  }

  // game highs in scope
  const highs = {};
  log.forEach((r) => {
    defs.forEach((sd) => {
      const v = r.t[sd.key] || 0;
      if (v > 0 && (!highs[sd.key] || v > highs[sd.key].v)) highs[sd.key] = { v, g: r.g };
    });
  });
  const hEl = $("highs");
  hEl.innerHTML = "";
  let anyHigh = false;
  defs.forEach((sd) => {
    const h2 = highs[sd.key];
    if (!h2) return;
    anyHigh = true;
    hEl.appendChild(el("div", "recrow",
      `<span class="rec-l">${esc(sd.label)}</span><span class="rec-v">${h2.v}</span>` +
      `<span class="rec-o">${esc(oppLine(h2.g))}${h2.g.date ? "<br>" + esc(fmtDate(h2.g.date, true)) : ""}</span>`));
  });
  $("highscard").hidden = !anyHigh;

  // streaks, computed oldest to newest
  const chronAll = log.slice().sort((a, b) => (a.g.order || 0) - (b.g.order || 0));
  const streakOf = (test) => {
    let cur = 0, best = 0;
    chronAll.forEach((r) => { if (test(r)) { cur++; best = Math.max(best, cur); } else cur = 0; });
    return { cur, best };
  };
  const sk = [];
  const wins = streakOf((r) => { const w = winnerOf(r.g); return w && w.pid === pid; });
  if (wins.best) sk.push({ l: "Board wins in a row", cur: wins.cur, best: wins.best });
  const three = streakOf((r) => sumOf(r) >= 3);
  if (three.best) sk.push({ l: "Games with 3+ plays", cur: three.cur, best: three.best });
  defs.forEach((sd) => {
    const s = streakOf((r) => (r.t[sd.key] || 0) > 0);
    const one = sd.label.toLowerCase().replace(/s$/, "");
    if (s.best >= 3) sk.push({ l: "Games with " + (/^[aeiou]/.test(one) ? "an " : "a ") + one, cur: s.cur, best: s.best });
  });
  tKeys.forEach((sd) => {
    const s = streakOf((r) => (r.t[sd.key] || 0) >= targets[sd.key]);
    if (s.best) sk.push({ l: sd.label + " target hit", cur: s.cur, best: s.best });
  });
  $("streakcard").hidden = !sk.length;
  $("streaks").innerHTML = sk.slice(0, 6).map((s) =>
    `<div class="streak${s.cur > 0 && s.cur === s.best ? " hot" : ""}"><b>${s.cur}</b><span>${esc(s.l)}</span><i>best ${s.best}</i></div>`).join("");
  $("highscard").querySelector("h2").textContent = activeSeason() === "career" ? "Career game highs" : "Game highs " + activeSeason();

  // game log, newest first
  const tbl = $("playerlog");
  const maxApm = Math.max(0.0001, ...log.map((r) => (r.min > 0 ? sumOf(r) / r.min : 0)));
  let h = "<thead><tr><th class=\"l\">Game</th><th>Result</th>";
  defs.forEach((sd) => (h += `<th title="${esc(sd.label)}">${esc(sd.abbr)}</th>`));
  h += "<th>Tot</th><th>Min</th><th>Att/Min</th></tr></thead><tbody>";
  log.forEach((r) => {
    const s = sumOf(r);
    const gapm = r.min > 0 ? s / r.min : null;
    const pct = Math.round(100 * ((gapm ?? 0) / maxApm));
    const res = resultOf(r.g);
    const won = (() => { const w = winnerOf(r.g); return w && w.pid === pid; })();
    h += `<tr class="loglink" data-gid="${r.g.id}"><td class="nm"><span class="logdate">${esc(fmtDate(r.g.date))}</span>${esc(oppLine(r.g))}${won ? '<span class="winlab">BOARD</span>' : ""}</td>`;
    h += `<td>${res ? `<span class="result sm r${res}">${esc(resultText(r.g))}</span>` : ""}</td>`;
    defs.forEach((sd) => (h += `<td>${r.t[sd.key] || ""}</td>`));
    h += `<td class="tot">${s || ""}</td><td>${fmtMin(r.min)}</td><td class="apm" style="--p:${pct}%">${fmtApm(gapm)}</td></tr>`;
  });
  if (!log.length) h += `<tr><td colspan="${defs.length + 5}" style="text-align:left;padding:14px">No games in this view.</td></tr>`;
  h += "</tbody>";
  tbl.innerHTML = h;
  tbl.querySelectorAll(".loglink").forEach((tr) => tr.addEventListener("click", () => openGame(tr.dataset.gid)));
  renderPlayerShots(pid, games);
}

/* ================================================================
   ROSTER
================================================================ */
function renderRoster() {
  const list = $("rosterlist");
  list.innerHTML = "";
  if (!S.players.length) list.innerHTML = `<p class="muted">No players yet.</p>`;
  // this season's roster only (Adam, 11/28); players no longer on the team stay behind a button,
  // their old games and season numbers untouched
  const past = S.players.filter((p) => p.active === false);
  S.players.filter((p) => p.active !== false || S.showPast).sort(byNumber).forEach((p) => {
    const r = el("div", "listrow" + (p.active === false ? " inactive" : ""));
    r.style.cursor = "pointer";
    const num = p.num != null && p.num !== "" ? p.num : null;
    r.innerHTML =
      `<span class="rosternum">${num != null ? esc(num) : "–"}</span>` + avatarHtml(p, "rosterpic") +
      `<div class="grow"><div class="nm">${esc(p.name)}</div></div>`;
    r.onclick = () => openPlayer(p.id);
    if (canEditRoster()) {
      const b = el("button", "btn plain sm", "Edit");
      b.onclick = (ev) => { ev.stopPropagation(); editPlayer(p); };
      r.appendChild(b);
    }
    list.appendChild(r);
  });
  if (past.length) {
    const b = el("button", "btn plain sm", S.showPast ? "Hide past players" : `Past players (${past.length})`);
    b.style.marginTop = "10px";
    b.onclick = () => { S.showPast = !S.showPast; renderRoster(); };
    list.appendChild(b);
  }
}
$("btn-addplayer").onclick = () => editPlayer(null);

/* paste a whole roster: one player per line, number anywhere on the line */
function parseRosterLines(text) {
  return text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((line) => {
    let num = "";
    let name = line.replace(/[,\t;|]+/g, " ");
    const m = name.match(/(?:^|\s)#?(\d{1,2})(?=\s|$)/);
    if (m) { num = m[1]; name = (name.slice(0, m.index) + " " + name.slice(m.index + m[0].length)).trim(); }
    name = name.replace(/\s+/g, " ").replace(/^#/, "").trim();
    return name ? { name, num } : null;
  }).filter(Boolean);
}
/* Headshots: every player on one screen, tap one, take a photo or pick one, done. The photo is
   shrunk on the phone (fileToPhoto) and saved on the player, so it shows in the scorer's court row,
   every player picker, the tally tiles and the profile. Managers can do this too. */
function openHeadshots() {
  const host = $("chooser");
  const ps = activePlayers().slice().sort(byNumber);
  const have = ps.filter((p) => playerPhoto(p)).length;
  host.innerHTML = `<div class="ch-top"><b>Headshots</b><button class="pk-x" id="ch-x">&times;</button></div>` +
    `<p class="ch-note">Tap a player, then take a photo or pick one. Shoulders up, face in the middle, good light. ${have} of ${ps.length} done.</p>` +
    `<div class="ch-grid five-pick hs">${ps.map((p) => chTile(p, true, playerPhoto(p) ? " done" : "")).join("")}</div>` +
    `<input type="file" accept="image/*" id="hs-file" hidden>`;
  host.hidden = false;
  let cur = null;
  host.querySelectorAll("[data-pid]").forEach((b) => b.onclick = () => { cur = b.dataset.pid; const f = $("hs-file"); f.value = ""; f.click(); });
  $("hs-file").onchange = async (e) => {
    const f = e.target.files && e.target.files[0];
    if (!f || !cur) return;
    try {
      const photo = await fileToPhoto(f);
      const p = S.players.find((x) => x.id === cur);
      if (p) p.photo = photo;   // show it now; the save goes up with the next signal
      db.doc("teams/" + S.teamId + "/players/" + cur).update({ photo }).catch(() => toast("Couldn't save that photo"));
      toast("Saved " + shortName(playerName(cur)) + "'s headshot");
      openHeadshots();
    } catch (err) { toast((err && err.message) || "Couldn't use that photo"); }
  };
  $("ch-x").onclick = () => { host.hidden = true; renderCurrent(); };
}
$("btn-headshots").onclick = openHeadshots;
$("btn-pasteroster").onclick = () => {
  modal("Paste roster",
    `<p class="muted" style="margin:0 0 8px">One player per line. A jersey number anywhere on the line is picked up, so "23 Jordan Blake", "Jordan Blake 23" and "Jordan Blake, #23" all work. Names already on the roster are skipped.</p>
     <textarea id="m-roster" rows="10" placeholder="4 Finn Pulsifer\n24 Kyle Parrish\n13 Will Yard" style="width:100%;border:1.5px solid var(--line);border-radius:8px;padding:10px;font-family:var(--font-b);font-size:14px"></textarea>`,
    [{ label: "Add players", cb: async () => {
      const rows = parseRosterLines($("m-roster").value);
      if (!rows.length) return false;
      const have = new Set(S.players.map((p) => p.name.toLowerCase()));
      const batch = db.batch();
      let added = 0;
      rows.forEach((r) => {
        if (have.has(r.name.toLowerCase())) return;
        have.add(r.name.toLowerCase());
        batch.set(db.collection("teams/" + S.teamId + "/players").doc(), { name: r.name.slice(0, 60), num: String(r.num || "").slice(0, 3), active: true });
        added++;
      });
      if (added) await batch.commit();
      toast(added ? added + " players added" : "Everyone was already on the roster");
    } }]);
  setTimeout(() => { const t = $("m-roster"); if (t) t.focus(); }, 60);
};

$("btn-bulknum").onclick = () => {
  const ps = S.players.slice().sort(byNumber);
  modal(
    "Edit numbers",
    ps.map((p) =>
      `<div class="row" style="margin-bottom:8px">
        <div class="grow" style="font-family:var(--font-d);font-weight:700;font-size:17px;text-transform:uppercase">${esc(p.name)}</div>
        <input data-bn="${p.id}" inputmode="numeric" maxlength="3" value="${esc(p.num ?? "")}" style="width:74px;padding:9px;border:1.5px solid var(--line);border-radius:8px;text-align:center;font-family:var(--font-d);font-weight:700;font-size:17px">
      </div>`).join(""),
    [{ label: "Save", cb: async () => {
      const updates = [];
      document.querySelectorAll("[data-bn]").forEach((inp) => {
        const p = S.players.find((x) => x.id === inp.dataset.bn);
        const v = inp.value.trim().slice(0, 3);
        if (p && String(p.num ?? "") !== v) updates.push(db.collection("teams/" + S.teamId + "/players").doc(p.id).update({ num: v }));
      });
      await Promise.all(updates);
      toast(updates.length + " numbers saved");
    } }]
  );
};

function editPlayer(p) {
  modal(
    p ? "Edit player" : "Add player",
    `<div class="field"><label>Name</label><input id="m-nm" maxlength="60" value="${esc(p ? p.name : "")}"></div>
     <div class="field"><label>Number</label><input id="m-num" inputmode="numeric" maxlength="3" value="${esc(p && p.num != null ? p.num : "")}"></div>
     ${p ? `<div class="field"><label>Status</label><select id="m-active"><option value="1"${p.active !== false ? " selected" : ""}>Active</option><option value="0"${p.active === false ? " selected" : ""}>Inactive</option></select></div>` : ""}
     <div class="field"><label>Photo</label><div class="pphoto-row"><span class="pphoto-wrap" id="m-photo-wrap">${playerPhoto(p) ? `<img class="pphoto" id="m-photo" src="${playerPhoto(p)}" alt="">` : `<span class="pphoto none" id="m-photo">No photo</span>`}</span>
       <label class="btn plain sm" style="cursor:pointer">Choose photo<input type="file" accept="image/*" id="m-photofile" hidden></label>
       <button class="btn plain sm" type="button" id="m-photo-rm"${playerPhoto(p) ? "" : " hidden"}>Remove</button></div>
       <div class="muted" style="font-size:12px;margin-top:4px">Shows on the scorer's player tiles and the roster. A phone snapshot is fine; it's shrunk to a small square.</div><div class="err" id="m-photo-err"></div></div>`,
    [{ label: "Save", cb: async () => {
      const name = $("m-nm").value.trim().slice(0, 60);
      if (!name) return false;
      const data = {
        name,
        num: $("m-num").value.trim().slice(0, 3),
        active: p ? $("m-active").value === "1" : true
      };
      if (editPhoto === "") { if (p) data.photo = FieldValue.delete(); }
      else if (editPhoto) data.photo = editPhoto;
      const coll = db.collection("teams/" + S.teamId + "/players");
      if (p) await coll.doc(p.id).update(data);
      else { if (data.photo && data.photo.__fv) delete data.photo; await coll.add(data); }
    } }]
  );
  editPhoto = undefined;
  $("m-photofile").onchange = async (e) => {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    $("m-photo-err").textContent = "";
    try {
      editPhoto = await fileToPhoto(f);
      $("m-photo-wrap").innerHTML = `<img class="pphoto" id="m-photo" src="${editPhoto}" alt="">`;
      $("m-photo-rm").hidden = false;
    } catch (err) { $("m-photo-err").textContent = err.message || "Couldn't use that photo."; }
  };
  $("m-photo-rm").onclick = () => { editPhoto = ""; $("m-photo-wrap").innerHTML = `<span class="pphoto none" id="m-photo">No photo</span>`; $("m-photo-rm").hidden = true; };
}
let editPhoto; // undefined = unchanged, "" = remove, data URI = new

/* ================================================================
   SETTINGS
================================================================ */
/* typing in Settings isn't wiped out when another phone changes the team (a scorer adding a play
   name, say): the team fields and the standards refill only until the coach starts editing them */
const setDirty = { team: false, std: false, nums: false };
["set-teamname", "set-color", "set-foulrule", "set-minsby", "set-qmin", "set-goal", "set-plays"].forEach((id) => { if ($(id)) $(id).addEventListener("input", () => (setDirty.team = true)); });
if ($("stdinputs")) $("stdinputs").addEventListener("input", () => (setDirty.std = true));
if ($("numscard")) { $("numscard").addEventListener("input", () => (setDirty.nums = true)); $("numscard").addEventListener("change", () => (setDirty.nums = true)); }
function renderSettings() {
  if (S.role !== "coach") { nav("games"); return; }
  currentJoinCode().then((c) => ($("set-code").textContent = c || "—"));
  if (!setDirty.team) {
    $("set-teamname").value = S.team.name || "";
    $("set-color").value = S.team.color || "#7A1E2B";
    $("set-foulrule").value = S.team.foulRule === "halves" ? "halves" : "quarters";
    $("set-minsby").value = S.team.minsBy === "board" ? "board" : "clock";
    $("set-qmin").value = String(S.team.qMin || 8);
    $("set-goal").value = S.team.goal || "";
    $("set-plays").value = (Array.isArray(S.team.plays) ? S.team.plays : []).join("\n");
  }
  renderTeamList();
  // share link: none at all for a team whose players come in from their own sign in (passOnly)
  const passOnly = S.team.passOnly === true;
  $("share-on").closest(".row").hidden = passOnly;
  if ($("share-passnote")) $("share-passnote").hidden = !passOnly;
  if ($("share-about")) $("share-about").hidden = passOnly;
  if (passOnly) { $("share-box").hidden = true; }
  $("share-on").checked = !!S.team.shareOn;
  if (!passOnly) $("share-box").hidden = !S.team.shareOn;
  if (S.team.shareOn && S.team.shareId) $("share-url").value = shareUrl(S.team.shareId);
  $("share-names").value = S.team.shareNames === "full" ? "full" : "short";

  // standards
  const st = teamStandards();
  if (!setDirty.std) $("stdinputs").innerHTML = statDefs().map((sd) =>
    `<label class="stdrow"><span>${esc(sd.label)}</span>` +
    `<input data-std="${esc(sd.key)}" inputmode="numeric" value="${st[sd.key] || ""}" placeholder="—"></label>`
  ).join("");

  // halftime and game numbers
  if (!setDirty.nums) {
    const nm = S.team.nums || cleanNums(null);
    $("numsedit").innerHTML = `<div class="numrow head"><span></span><b>At a break</b><b>Whole game</b></div>` +
      NUM_CARDS.map(([k, name, desc]) =>
        `<div class="numrow"><span><b>${esc(name)}</b><i>${esc(desc)}</i></span>` +
        `<label><input type="checkbox" data-numb="${k}"${(nm.cards[k] || "").includes("b") ? " checked" : ""} aria-label="${esc(name)} at a break"></label>` +
        `<label><input type="checkbox" data-numg="${k}"${(nm.cards[k] || "").includes("g") ? " checked" : ""} aria-label="${esc(name)} for the whole game"></label></div>`).join("");
    $("nums-ast").value = nm.ast || "";
    $("nums-to").value = nm.to || "";
  }

  [["logo", "prev-logo"], ["mark", "prev-mark"]].forEach(([field, id]) => {
    const box = $(id);
    box.innerHTML = S.team[field]
      ? `<img src="${S.team[field]}" alt="">`
      : `<span>None</span>`;
    box.classList.toggle("empty", !S.team[field]);
  });
  const lastFinals = S.games.filter((g) => g.status === "final" && g.totals && gtype(g) === "game");
  const lastSeason = lastFinals.length ? seasonOf(lastFinals[0]) : null;
  const ls = lastFinals.filter((g) => seasonOf(g) === lastSeason);
  $("set-goal-hint").textContent = ls.length
    ? `${lastSeason} averaged ${(ls.reduce((a, g) => a + gameTeamSum(g), 0) / ls.length).toFixed(1)} per game. New games start with this goal; change it per game in Edit game.`
    : "New games start with this goal. Change it per game in Edit game.";

  const sd = $("statdefs");
  sd.innerHTML = "";
  statDefs().forEach((s, i) => {
    const r = el("div", "listrow");
    r.innerHTML = `<div class="grow"><div class="nm">${esc(s.label)}</div><div class="meta">${esc(s.abbr)}${playPts(s.key) > 1 ? " · counts " + playPts(s.key) + " in the totals" : ""}</div></div>`;
    const be = el("button", "btn plain sm", "Edit"); be.onclick = () => editStat(i);
    const bd = el("button", "btn danger sm", "Remove"); bd.onclick = () => removeStat(i);
    r.appendChild(be); r.appendChild(bd);
    sd.appendChild(r);
  });

  const ml = $("memberlist");
  ml.innerHTML = "";
  db.collection("teams/" + S.teamId + "/members").get().then((qs) => {
    ml.innerHTML = "";
    qs.docs.forEach((d) => {
      const m = d.data();
      const r = el("div", "listrow");
      r.innerHTML = `<div class="grow"><div class="nm">${esc(m.name || d.id)}</div><div class="meta">${esc(m.role)}</div></div>`;
      if (d.id !== S.user.uid) {
        const b = el("button", "btn danger sm", "Remove");
        b.onclick = () => modal("Remove " + esc(m.name || "this person") + "?",
          `<p style="margin:0">Their phone stops working for this team right away, even in the middle of a game, and the join code changes.</p>` +
          `<p class="muted" style="margin:8px 0 0">Everyone else stays in. Give the new code only to people who still need to join.</p>`,
          [{ label: "Remove", cls: "danger", cb: async () => {
            await db.doc("teams/" + S.teamId + "/members/" + d.id).delete();
            // the person still knows the old code, so a removal also changes it
            await rotateJoinCode(true).catch(() => {});
            toast("Removed. The join code changed, so give the new one to anyone still scoring.");
            renderSettings();
          } }]);
        r.appendChild(b);
      }
      ml.appendChild(r);
    });
  });
}

$("btn-saveteam").onclick = () => {
  const goal = parseInt($("set-goal").value, 10);
  setDirty.team = false;
  db.doc("teams/" + S.teamId).update({
    name: $("set-teamname").value.trim() || S.team.name,
    color: $("set-color").value,
    goal: isFinite(goal) && goal > 0 ? goal : FieldValue.delete(),
    foulRule: $("set-foulrule").value === "halves" ? "halves" : "quarters",
    minsBy: $("set-minsby").value === "board" ? "board" : "clock",
    qMin: [6, 7, 8, 10, 12].includes(+$("set-qmin").value) ? +$("set-qmin").value : 8,
    plays: [...new Set($("set-plays").value.split("\n").map((x) => x.trim().slice(0, 40)).filter(Boolean))].slice(0, 80)
  }).catch(() => toast("Couldn't save, check signal"));
  toast("Saved");
};

/* ---------------- share link ---------------- */
function shareUrl(id) { return location.origin + location.pathname + "?s=" + id; }
async function makeShareLink() {
  const keep = S.team.shareId && S.team.shareId.length >= 12;
  const id = keep ? S.team.shareId : genShareId();
  const batch = db.batch();
  // the link doc can't be rewritten (rules), so an existing link is simply switched back on
  if (!keep || !(await db.doc("shareLinks/" + id).get().catch(() => ({ exists: false }))).exists) batch.set(db.doc("shareLinks/" + id), { teamId: S.teamId });
  batch.set(db.doc("teams/" + S.teamId + "/public/roster"), publicRosterOf(S.players));
  batch.update(db.doc("teams/" + S.teamId), { shareId: id, shareOn: true });
  await batch.commit();
  return id;
}
function genShareId() {
  const A = "abcdefghijkmnopqrstuvwxyz23456789";
  let s = "";
  for (let i = 0; i < 16; i++) s += A[Math.floor(Math.random() * A.length)];
  return s;
}
$("share-on").addEventListener("change", async (e) => {
  try {
    if (e.target.checked) { await makeShareLink(); toast("Share link is live"); }
    else { await db.doc("teams/" + S.teamId).update({ shareOn: false }); toast("Sharing turned off"); }
  } catch (err) { toast("Couldn't change sharing"); e.target.checked = !e.target.checked; }
});
$("btn-newshare").onclick = () => {
  modal("New link", `<p>The old link stops working straight away. Anyone still using it will need the new one.</p>`,
    [{ label: "Replace link", cb: async () => {
      const old = S.team.shareId;
      const id = genShareId();
      const batch = db.batch();
      if (old) batch.delete(db.doc("shareLinks/" + old));
      batch.set(db.doc("shareLinks/" + id), { teamId: S.teamId });
      batch.update(db.doc("teams/" + S.teamId), { shareId: id, shareOn: true });
      await batch.commit();
      toast("New link created");
    } }]);
};
$("btn-copyshare").onclick = async () => {
  const url = $("share-url").value;
  try { await navigator.clipboard.writeText(url); toast("Link copied"); }
  catch { $("share-url").select(); toast("Press copy"); }
};
$("share-names").addEventListener("change", (e) =>
  db.doc("teams/" + S.teamId).update({ shareNames: e.target.value }).then(() => toast("Saved")));

/* ---------------- team standards ---------------- */
$("btn-savestd").onclick = async () => {
  const st = {};
  document.querySelectorAll("[data-std]").forEach((inp) => {
    const v = parseInt(inp.value, 10);
    if (isFinite(v) && v > 0) st[inp.dataset.std] = v;
  });
  setDirty.std = false;
  db.doc("teams/" + S.teamId).update({ standards: st }).catch(() => toast("Couldn't save, check signal"));
  toast("Standards saved");
};

/* ---------------- halftime and game numbers ---------------- */
$("btn-savenums").onclick = () => {
  const cards = {};
  NUM_CARDS.forEach(([k]) => {
    const b = document.querySelector(`[data-numb="${k}"]`), g = document.querySelector(`[data-numg="${k}"]`);
    cards[k] = (b && b.checked ? "b" : "") + (g && g.checked ? "g" : "");
  });
  const goal = (id) => { const v = parseInt($(id).value, 10); return isFinite(v) && v >= 1 && v <= 199 ? v : null; };
  setDirty.nums = false;
  db.doc("teams/" + S.teamId).update({ nums: { cards, ast: goal("nums-ast"), to: goal("nums-to") } }).catch(() => toast("Couldn't save, check signal"));
  toast("Numbers saved");
};

/* ---------------- your teams ---------------- */
function renderTeamList() {
  const host = $("teamlist");
  if (!host) return;
  const teams = { ...((S.profile && S.profile.teams) || {}) };
  if (S.teamId && !teams[S.teamId]) teams[S.teamId] = { role: S.role, name: S.team.name };
  host.innerHTML = Object.keys(teams).map((tid) => {
    const t = teams[tid];
    const on = tid === S.teamId;
    return `<div class="listrow"><div class="grow"><div class="nm">${esc(on ? S.team.name : t.name || "Team")}</div><div class="meta">${esc(t.role || "")}${on ? " · open now" : ""}</div></div>` +
      (on ? "" : `<button class="btn plain sm" data-switch="${tid}">Open</button>`) + `</div>`;
  }).join("");
  host.querySelectorAll("[data-switch]").forEach((b) => b.addEventListener("click", () => { nav("games"); openTeam(b.dataset.switch); }));
}
$("btn-addteam").onclick = () => {
  if (ACES_SITE) return;
  modal("Add a team", `<div class="field"><label>Team name</label><input id="m-team" placeholder="Lower Merion JV"></div>`,
    [{ label: "Create", cb: async () => {
      const name = $("m-team").value.trim();
      if (!name) return false;
      await createTeam(auth.currentUser, name);
      const pref = await db.doc("users/" + auth.currentUser.uid).get();
      S.profile = pref.exists ? pref.data() : S.profile;
    } }]);
};

/* ---------------- backup ---------------- */
/* everything on the team, straight from the server (never this phone's saved copy) */
async function collectBackup() {
  const base = "teams/" + S.teamId;
  const out = { exported: new Date().toISOString(), teamId: S.teamId, team: { ...S.team }, players: [], games: [] };
  delete out.team.logo; delete out.team.mark;
  const SRV = DEMO_MODE ? undefined : { source: "server" };
  (await db.collection(base + "/players").get(SRV)).docs.forEach((d) => out.players.push({ id: d.id, ...d.data() }));
  const gs = await db.collection(base + "/games").get(SRV);
  out.games = await Promise.all(gs.docs.map(async (g) => {
    const [ev, lu, pv] = await Promise.all(["events", "lineup", "private"].map((c) => db.collection(base + "/games/" + g.id + "/" + c).get(SRV)));
    return { id: g.id, ...g.data(), events: ev.docs.map((d) => ({ id: d.id, ...d.data() })), lineup: lu.docs.map((d) => ({ id: d.id, ...d.data() })),
      private: Object.fromEntries(pv.docs.map((d) => [d.id, d.data()])) };
  }));
  return out;
}
$("btn-backup").onclick = async () => {
  toast("Gathering everything");
  let out;
  // all or nothing: a backup that quietly missed games is worse than no backup
  try { out = await collectBackup(); } catch (e) { toast("Backup needs signal. Nothing was saved, try again on wifi"); return; }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify(out, null, 1)], { type: "application/json" }));
  a.download = (S.team.name + " " + (SF_HOST ? "stats" : "attitude") + " backup " + todayIso()).replace(/[^\w.-]+/g, "-").toLowerCase() + ".json";
  document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  toast(`Backup saved: ${out.players.length} players, ${out.games.length} games`);
};

/* ---------------- restore from a backup (coach) ----------------
   Two choices, shown with counts before anything is written:
   - put back only what's missing (games and players not on the team now); nothing here changes
   - also roll the games that are here back to the backup (their plays are replaced)
   Games made after the backup are never touched. Team settings, logos and the join code aren't
   in a backup and aren't changed. Every doc is cleaned the same way the app cleans what it reads,
   and plays are re-signed by this coach (the rules only accept your own writes). */
const dropUndef = (o) => { Object.keys(o).forEach((k) => o[k] === undefined && delete o[k]); return o; };
function parseBackup(raw) {
  const d = typeof raw === "string" ? JSON.parse(raw) : raw;
  if (!d || !Array.isArray(d.games) || !Array.isArray(d.players)) throw new Error("That isn't a " + BRAND + " backup file.");
  const players = d.players.map((p) => p && cleanPlayer(p.id, p)).filter(Boolean);
  const games = d.games.map((g) => {
    const doc = g && cleanGame(g.id, g);
    if (!doc) return null;
    const notes = {};
    const priv = g.private && typeof g.private === "object" ? g.private : {};
    const pn = priv.notes && typeof priv.notes === "object" ? priv.notes : {};
    const note = strOf(pn.note != null ? pn.note : g.note, 2000), ht = strOf(pn.htNote != null ? pn.htNote : g.htNote, 2000);
    if (note) notes.note = note;
    if (ht) notes.htNote = ht;
    delete doc.events; delete doc.lineup; delete doc.private; delete doc.id;
    doc.hasNote = !!note;
    return {
      id: g.id, doc: dropUndef(doc), notes,
      events: (Array.isArray(g.events) ? g.events : []).map((e) => e && cleanEvent(e.id, e)).filter((e) => e && safeId(e.id)),
      lineup: (Array.isArray(g.lineup) ? g.lineup : []).map((l) => l && cleanLineup(l.id, l)).filter(Boolean)
    };
  }).filter(Boolean);
  return { exported: typeof d.exported === "string" ? d.exported : "", teamId: d.teamId, teamName: strOf(d.team && d.team.name, 80), players, games };
}
async function restorePlan(bk) {
  const base = "teams/" + S.teamId;
  const SRV = DEMO_MODE ? undefined : { source: "server" };
  const [gs, ps] = await Promise.all([db.collection(base + "/games").get(SRV), db.collection(base + "/players").get(SRV)]);
  const haveG = new Set(gs.docs.map((d) => d.id)), haveP = new Set(ps.docs.map((d) => d.id));
  return {
    missingGames: bk.games.filter((g) => !haveG.has(g.id)), hereGames: bk.games.filter((g) => haveG.has(g.id)),
    missingPlayers: bk.players.filter((p) => !haveP.has(p.id)), herePlayers: bk.players.filter((p) => haveP.has(p.id))
  };
}
async function applyRestore(bk, plan, rollBack) {
  const base = "teams/" + S.teamId, uid = S.user.uid;
  const games = rollBack ? plan.missingGames.concat(plan.hereGames) : plan.missingGames;
  const players = rollBack ? plan.missingPlayers.concat(plan.herePlayers) : plan.missingPlayers;
  // rolling back: clear the current plays of those games first so nothing from after the backup lingers
  if (rollBack) for (const g of plan.hereGames) await commitInChunks((await gameSubDocs(g.id)).map((r) => (b) => b.delete(r)));
  const ops = [];
  players.forEach((p) => { const { id, ...rest } = p; ops.push((b) => b.set(db.doc(base + "/players/" + id), dropUndef(rest))); });
  games.forEach((g) => ops.push((b) => b.set(db.doc(base + "/games/" + g.id), g.doc)));
  await commitInChunks(ops); // games first: their plays go in after
  const sub = [];
  games.forEach((g) => {
    const gb = base + "/games/" + g.id;
    g.events.forEach((e) => sub.push((b) => b.set(db.doc(gb + "/events/" + e.id), { pid: e.pid, stat: e.stat, ts: e.ts, period: e.period, by: uid })));
    g.lineup.forEach((l) => { const { id, ...rest } = l; sub.push((b) => b.set(db.doc(gb + "/lineup/" + id), { ...dropUndef(rest), by: uid })); });
    if (Object.keys(g.notes).length) sub.push((b) => b.set(db.doc(gb + "/private/notes"), g.notes));
  });
  await commitInChunks(sub);
  games.forEach((g) => { delete lineupCache[g.id]; delete liveEvCache[g.id]; });
  return { games: games.length, players: players.length };
}
$("btn-restore").onclick = () => { $("restorefile").value = ""; $("restorefile").click(); };
$("restorefile").addEventListener("change", async (ev) => {
  const f = ev.target.files && ev.target.files[0];
  if (!f) return;
  let bk;
  try { bk = parseBackup(await f.text()); } catch (e) { toast(e.message && /backup/.test(e.message) ? e.message : "Couldn't read that file"); return; }
  openRestore(bk);
});
async function openRestore(bk) {
  if (S.role !== "coach") return;
  if (!DEMO_MODE && !navigator.onLine) { toast("Restoring needs signal"); return; }
  let plan;
  try { plan = await restorePlan(bk); } catch (e) { toast("Restoring needs signal"); return; }
  const n = (k, one, many) => k + " " + (k === 1 ? one : many);
  const when = bk.exported ? new Date(bk.exported) : null;
  const other = bk.teamId && bk.teamId !== S.teamId;
  const names = plan.missingGames.slice(0, 4).map((g) => esc(oppLine(g.doc)) + (g.doc.date ? " " + esc(fmtDate(g.doc.date)) : "")).join(", ") + (plan.missingGames.length > 4 ? ", and more" : "");
  modal("Restore from a backup",
    `<p style="margin:0">Backup${bk.teamName ? " of <b>" + esc(bk.teamName) + "</b>" : ""}${when && !isNaN(when) ? " from " + esc(when.toLocaleDateString()) : ""}: ${n(bk.games.length, "game", "games")}, ${n(bk.players.length, "player", "players")}.</p>` +
    (other ? `<p class="rs-warn">This file is from a different team. Restoring copies its games and players into <b>${esc(S.team.name)}</b>.</p>` : "") +
    `<label class="rs-opt"><input type="radio" name="rs-mode" value="missing" checked><div><b>Put back what's missing</b>` +
      `<span>${n(plan.missingGames.length, "game", "games")} and ${n(plan.missingPlayers.length, "player", "players")} that aren't on the team now${names ? ": " + names : ""}. Nothing that's here now changes.</span></div></label>` +
    `<label class="rs-opt"><input type="radio" name="rs-mode" value="all"><div><b>Also roll back the games that are here</b>` +
      `<span>${n(plan.hereGames.length, "game", "games")} go back to exactly how they were in the backup. Plays added to them since are lost. Games made after the backup stay.</span></div></label>` +
    `<p class="muted" style="margin:10px 0 0">Team settings, logos and the join code aren't changed.</p>`,
    [{ label: "Restore", wait: true, cb: async () => {
      const roll = (document.querySelector('input[name="rs-mode"]:checked') || {}).value === "all";
      if (!roll && !plan.missingGames.length && !plan.missingPlayers.length) { toast("Nothing is missing. Everything in the backup is here"); return; }
      toast("Restoring");
      try {
        const r = await applyRestore(bk, plan, roll);
        toast(`Restored ${n(r.games, "game", "games")} and ${n(r.players, "player", "players")}`);
      } catch (e) {
        toast("Restore stopped part way, check signal and run it again");
        return false;
      }
    } }]);
}

/* ---------------- connection ---------------- */
function setNet() {
  const d = $("netdot");
  const off = !navigator.onLine || !!pendingSince;
  d.classList.toggle("off", off);
  d.title = off ? "Not reaching the team. Plays are saved on this phone and send when you reconnect." : "Connected";
}
/* Gym wifi can say "connected" with no internet behind it. So instead of trusting the phone, watch
   the saves themselves: anything this phone saved that the server hasn't confirmed after a few
   seconds means the plays are waiting here, and the game screen says so. */
let pendingSince = 0;
function checkPending() {
  if (DEMO_MODE || typeof db.waitForPendingWrites !== "function" || !S.user || S.share) return;
  let done = false;
  db.waitForPendingWrites().then(() => {
    done = true;
    if (pendingSince) { pendingSince = 0; setNet(); renderNetPill(); }
  }, () => { done = true; });
  setTimeout(() => { if (!done && !pendingSince) { pendingSince = Date.now(); setNet(); renderNetPill(); } else if (!done) renderNetPill(); }, 8000);
}
setInterval(() => { checkPending(); keptTick(); }, 5000);
window.addEventListener("online", () => { setNet(); toast("Back online. Saved plays are sending."); setTimeout(reconcileJournal, 4000); });
window.addEventListener("offline", () => { setNet(); toast("Offline. Plays save on this phone and send later."); });
setNet();

$("up-logo").addEventListener("change", (e) => { if (e.target.files[0]) setLogo("logo", e.target.files[0]); e.target.value = ""; });
$("up-mark").addEventListener("change", (e) => { if (e.target.files[0]) setLogo("mark", e.target.files[0]); e.target.value = ""; });
$("rm-logo").onclick = () => db.doc("teams/" + S.teamId).update({ logo: FieldValue.delete() }).then(() => toast("Logo removed"));
$("rm-mark").onclick = () => db.doc("teams/" + S.teamId).update({ mark: FieldValue.delete() }).then(() => toast("Wordmark removed"));

/* the join code lives in a coach-only document, never on the team doc families can read */
const privRef = () => db.doc("teams/" + S.teamId + "/private/settings");
async function currentJoinCode() {
  const s = await privRef().get().catch(() => null);
  return s && s.exists ? s.data().joinCode || null : null;
}
async function rotateJoinCode(quiet) {
  const old = await currentJoinCode();
  const fresh = genCode();
  const batch = db.batch();
  if (old) batch.delete(db.doc("joinCodes/" + old));
  batch.set(db.doc("joinCodes/" + fresh), { teamId: S.teamId });
  batch.set(privRef(), { joinCode: fresh }, { merge: true });
  await batch.commit();
  $("set-code").textContent = fresh;
  if (!quiet) toast("New code: " + fresh);
  return fresh;
}
$("btn-rotatecode").onclick = () => modal("Change the join code?",
  `<p style="margin:0">The old code stops working. People who already joined stay in.</p>`,
  [{ label: "Change it", cb: () => rotateJoinCode(false).catch(() => toast("Couldn't change the code")) }]);

/* one time move for teams created before the private settings doc existed */
let migratedFor = null;
async function migratePrivate(raw) {
  if (!raw || migratedFor === S.teamId) return;
  migratedFor = S.teamId;
  if (raw.joinCode) {
    const have = await currentJoinCode();
    const batch = db.batch();
    if (!have) batch.set(privRef(), { joinCode: raw.joinCode }, { merge: true });
    batch.update(db.doc("teams/" + S.teamId), { joinCode: FieldValue.delete() });
    batch.commit().catch(() => (migratedFor = null));
  }
}

/* "Counts as" for a stat: 1 (the usual) up to 10. Only the totals use it; the stat's own count doesn't change. */
const ptsField = (v) => `<div class="field"><label>Counts in the totals as</label><select id="m-sp">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => `<option value="${n}"${n === (v || 1) ? " selected" : ""}>${n} ${n === 1 ? "play" : "plays"}</option>`).join("")}</select></div>`;
/* one weight, by field path, so two devices saving different stats can't undo each other */
function ptsWrite(key, v) { const n = parseInt(v, 10); return { ["statPts." + key]: n >= 2 && n <= 10 ? n : FieldValue.delete() }; }
function withPts(map, key, v) { const n = parseInt(v, 10), out = { ...(map || {}) }; delete out[key]; if (n >= 2 && n <= 10) out[key] = n; return out; }
function editStat(i) {
  const defs = statDefs().slice();
  const s = defs[i];
  modal(
    "Edit stat",
    `<div class="field"><label>Name</label><input id="m-sl" value="${esc(s.label)}"></div>
     <div class="field"><label>Short label</label><input id="m-sa" value="${esc(s.abbr)}" maxlength="5"></div>
     ${ptsField(playPts(s.key))}`,
    [{ label: "Save", cb: async () => {
      defs[i] = { ...s, label: $("m-sl").value.trim() || s.label, abbr: ($("m-sa").value.trim() || s.abbr).toUpperCase() };
      await db.doc("teams/" + S.teamId).update(Object.assign({ statDefs: defs }, ptsWrite(s.key, $("m-sp").value)));
    } }]
  );
}
function removeStat(i) {
  const defs = statDefs().slice();
  const s = defs[i];
  modal(
    "Remove stat",
    `<p>Remove <b>${esc(s.label)}</b> from the board? Old games keep their numbers; the column just stops showing.</p>`,
    [{ label: "Remove", cb: async () => {
      defs.splice(i, 1);
      await db.doc("teams/" + S.teamId).update({ statDefs: defs });
    } }]
  );
}
$("btn-addstat").onclick = () => {
  modal(
    "Add stat",
    `<div class="field"><label>Name</label><input id="m-sl" placeholder="Box outs"></div>
     <div class="field"><label>Short label</label><input id="m-sa" placeholder="BOX" maxlength="5"></div>
     ${ptsField(1)}`,
    [{ label: "Add", cb: async () => {
      const label = $("m-sl").value.trim();
      if (!label) return false;
      const key = "c_" + label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 20);
      const defs = statDefs().slice();
      if (defs.some((d) => d.key === key)) { toast("That stat already exists"); return false; }
      defs.push({ key, label, abbr: ($("m-sa").value.trim() || label.slice(0, 3)).toUpperCase() });
      // added back after a Remove: it kept its weight; leaving the picker at 1 keeps it (old games keep their numbers)
      const keep = $("m-sp").value === "1" && playPts(key) > 1;
      await db.doc("teams/" + S.teamId).update(Object.assign({ statDefs: defs }, keep ? {} : ptsWrite(key, $("m-sp").value)));
    } }]
  );
};

/* ---------------- import ---------------- */
let importData = null;
$("importfile").addEventListener("change", async (e) => {
  $("import-err").textContent = "";
  $("import-preview").hidden = true;
  const f = e.target.files[0];
  if (!f) return;
  try {
    const j = JSON.parse(await f.text());
    if (!j.games || !Array.isArray(j.games)) throw new Error("Not a season export.");
    importData = j;
    const names = new Set();
    j.games.forEach((g) => g.players.forEach((p) => names.add(p.name)));
    $("import-summary").textContent =
      `${j.team || "Season"} ${j.season || ""}: ${j.games.length} games, ${names.size} players.`;
    $("import-preview").hidden = false;
  } catch (err) {
    $("import-err").textContent = "Couldn't read that file. " + err.message;
  }
});

/* short stable id from text (FNV-1a, two rounds for 64 bits) */
function importKey(str) {
  let h1 = 0x811c9dc5, h2 = 0x01000193;
  for (let i = 0; i < str.length; i++) { const c = str.charCodeAt(i); h1 = Math.imul(h1 ^ c, 16777619) >>> 0; h2 = Math.imul(h2 ^ c, 2246822519) >>> 0; }
  return h1.toString(36) + h2.toString(36);
}
$("btn-doimport").onclick = async () => {
  if (!importData) return;
  $("btn-doimport").disabled = true;
  try {
    const keyMap = importData.statOrder || DEFAULT_STATS.map((s) => s.key);
    // ensure players exist
    const byName = {};
    S.players.forEach((p) => (byName[p.name] = p.id));
    const names = new Set();
    importData.games.forEach((g) => g.players.forEach((p) => names.add(p.name)));
    for (const nm of names) {
      if (!byName[nm]) {
        const ref = await db.collection("teams/" + S.teamId + "/players").add({ name: nm, num: "", active: true });
        byName[nm] = ref.id;
      }
    }
    // games
    const baseOrder = Date.parse("2025-11-01") || Date.now();
    let done = 0, again = 0;
    for (const g of importData.games) {
      const totals = {}, minutes = {};
      g.players.forEach((p) => {
        const pid = byName[p.name];
        const t = {};
        keyMap.forEach((k) => { if (p.stats && p.stats[k]) t[k] = p.stats[k]; });
        if (Object.keys(t).length) totals[pid] = t;
        if (p.minutes != null) minutes[pid] = p.minutes;
      });
      // the same game in the same file always lands on the same id, so importing twice (or retrying
      // after a dropped connection) updates those games instead of doubling the season
      const season = importData.season || (g.date ? defaultSeason(new Date(g.date + "T12:00:00")) : defaultSeason());
      const gid = "imp_" + importKey([season, g.date || "", g.opponent || "", g.sheet || "", g.order || done + 1].join("|"));
      if (S.games.some((x) => x.id === gid)) again++;
      const us = Number(g.us), them = Number(g.them);
      await db.doc("teams/" + S.teamId + "/games/" + gid).set({
        opponent: g.opponent || g.sheet,
        label: "",
        season,
        type: "game",
        ...(g.date ? { date: g.date } : {}),
        ...(g.loc ? { loc: g.loc } : {}),
        ...(g.us != null && g.them != null && isFinite(us) && isFinite(them) ? { us, them } : {}),
        ...(g.tag ? { tag: g.tag } : {}),
        status: "final",
        source: "import",
        order: g.date ? Date.parse(g.date + "T12:00:00") : baseOrder + (g.order || done + 1) * 86400000,
        totals, minutes
      });
      done++;
    }
    toast("Imported " + done + " games" + (again ? ", " + again + " were already here and got updated" : ""));
    importData = null;
    $("import-preview").hidden = true;
    $("importfile").value = "";
  } catch (err) {
    $("import-err").textContent = "Import stopped: " + err.message;
  }
  $("btn-doimport").disabled = false;
};

/* ================================================================
   MODAL
================================================================ */
function modal(title, bodyHtml, actions) {
  const mask = $("modalmask"), box = $("modalbody");
  box.innerHTML = `<h3>${title}</h3>` + bodyHtml + `<div class="row" style="margin-top:16px;justify-content:flex-end"></div>`;
  const rowEl = box.lastElementChild; // the action row (a ".row:last-child" query could grab a row inside the form)
  const cancel = el("button", "btn plain", "Cancel");
  cancel.onclick = () => (mask.hidden = true);
  rowEl.appendChild(cancel);
  (actions || []).forEach((a) => {
    const b = el("button", "btn" + (a.cls ? " " + a.cls : ""), a.label);
    b.onclick = async () => {
      if (b.disabled) return;
      b.disabled = true;
      try {
        const p = Promise.resolve().then(a.cb);
        // with no signal a write waits on the server forever; the phone already has it, so move on.
        // Long jobs that need the server (delete, restore) say wait:true and keep the dialog until done.
        if (a.wait) b.textContent = "Working…";
        const r = await Promise.race([p, new Promise((res) => setTimeout(() => res("__slow"), a.wait ? 600000 : 2500))]);
        if (a.wait) b.textContent = a.label;
        if (r === "__slow") { p.catch((e) => toast(e.message || "Couldn't save")); toast("Saved on this phone. It syncs when you have signal"); mask.hidden = true; }
        else if (r !== false) mask.hidden = true;
      } catch (e) { toast(e.message || "Something went wrong"); }
      b.disabled = false;
    };
    rowEl.appendChild(b);
  });
  mask.hidden = false;
  const firstInput = box.querySelector("input");
  if (firstInput) setTimeout(() => firstInput.focus(), 50);
}
$("modalmask").addEventListener("click", (e) => { if (e.target === $("modalmask")) $("modalmask").hidden = true; });

/* ================================================================
   BENCH: score, fouls, timeouts, possession arrow (NFHS defaults)
   Everything lives on the game doc and uses increments, so two
   phones can work the same game at once without clobbering.
================================================================ */
const NF = { bonus: 7, double: 10, foulOut: 5, full: 3, short: 2 };
/* Team foul rules. NFHS (and PIAA) since 2023-24: team fouls reset every quarter, the 5th
   team foul in a quarter is 2 shots, no 1 and 1, and overtime counts with the 4th quarter.
   A team can switch to the older halves rule in Settings (1 and 1 at 7, 2 shots at 10). */
const quarterRule = () => !S.team || S.team.foulRule !== "halves";
const bonusAt = () => (quarterRule() ? 5 : NF.bonus);
const foulKeyFor = (period) => (quarterRule() ? "q" + Math.min(4, Math.max(1, period || 1)) : (period || 1) <= 2 ? "h1" : "h2");
function teamFoulsTotal(g, side) { const m = (g.tf || {})[side] || {}; return Object.values(m).reduce((a, b) => a + (b || 0), 0); }
function teamFoulsFirstHalf(g, side) { const m = (g.tf || {})[side] || {}; return (m.q1 || 0) + (m.q2 || 0) + (m.h1 || 0); }
const fullTOs = (g) => NF.full + ((g && (g.period || 1) >= 5) ? 1 : 0); // NFHS: one more 60 in overtime
const inc = (n) => FieldValue.increment(n);
const gref = () => db.doc("teams/" + S.teamId + "/games/" + S.gameId);
const halfKey = (g) => foulKeyFor(g.period || 1);
const halfLabel = (g) => {
  const p = g.period || 1;
  if (quarterRule()) return p >= 5 ? "Q4 and OT" : periodLabel(p);
  return p <= 2 ? "1st half" : p >= 5 ? "OT" : "2nd half";
};
function teamFouls(g, side) { return (((g.tf || {})[side] || {})[halfKey(g)]) || 0; }
function bonusFor(n) {
  if (quarterRule()) return n >= 5 ? "2 shots" : "";
  return n >= NF.double ? "2 shots" : n >= bonusAt() ? "1 and 1" : "";
}
// what the NEXT foul on a side costs, which is what the bench needs to know ("" while fouls are still free)
const nextFoul = (n) => bonusFor((n || 0) + 1);
const foulSpan = () => (quarterRule() ? "this quarter" : "this half");
function tosLeft(g, side) {
  const u = (g.to || {})[side] || {};
  return { full: Math.max(0, fullTOs(g) - (u.full || 0)), short: Math.max(0, NF.short - (u.short || 0)) };
}
function pFouls(g, pid) { return ((g.pfouls || {})[pid]) || 0; }
function foulBadge(n) {
  if (!n) return "";
  return `<span class="pf pf${Math.min(n, 5)}">${n >= NF.foulOut ? "OUT" : "F" + n}</span>`;
}
function benchWrite(u) {
  if (!S.gameId) return Promise.resolve();
  return gref().update(u).catch((e) => { if (!(deniedErr(e) && S.game && S.game.status === "final")) toast("Couldn't save, check signal"); });
}

async function addPlayerFoul(pid, d) {
  const g = S.game;
  if (d < 0 && pFouls(g, pid) <= 0) return;
  logGameEvent("foul", { side: "us", pid }, d, { ["pfouls." + pid]: 1, ["tf.us." + halfKey(g)]: 1 });
  try { if (navigator.vibrate) navigator.vibrate(d > 0 ? [20, 40, 20] : 10); } catch {}
  if (d > 0) {
    const n = pFouls(g, pid) + 1;
    toast(`Foul on ${shortName(playerName(pid))}, ${n >= NF.foulOut ? "fouled out" : n + (n === 1 ? " foul" : " fouls")}`);
  }
}
async function addOppFoul(num, d) {
  const g = S.game;
  const key = /^\d{1,2}$/.test(String(num)) ? String(num) : "unk";
  if (d < 0 && (((g.ofouls || {})[key]) || 0) <= 0) return;
  logGameEvent("foul", { side: "them", onum: key === "unk" ? null : key }, d, { ["ofouls." + key]: 1, ["tf.them." + halfKey(g)]: 1 });
}
function useTimeout(side, kind, d) {
  const g = S.game;
  const used = (((g.to || {})[side] || {})[kind]) || 0;
  if (d < 0 && used <= 0) return;
  if (d > 0 && used >= (kind === "full" ? fullTOs(g) : NF.short)) { toast("None left"); return; }
  const u = {};
  logGameEvent("timeout", { side, len: kind === "full" ? 60 : 30 }, d, { ["to." + side + "." + kind]: 1 });
  if (d > 0) {
    const at = Date.now();
    u.tot = { side, len: kind === "full" ? 60 : 30, at };
    u.toTimes = FieldValue.arrayUnion(at);
    setTimeout(() => openCoachSheet("timeout"), 150);
  }
  else u.tot = FieldValue.delete();
  benchWrite(u);
}

let oppNumDraft = ""; // survives the re-render every live update causes
function shotBtns(side) {
  const set = shotLocOn()
    ? [["fg", 1, "Made shot"], ["ft", 1, "Made FT"], ["fg", 0, "Missed shot"], ["ft", 0, "Miss FT"], ["to", 0, "Turnover"], ["reb", 0, "Rebound"]]
    : [["2", 1, "Made 2"], ["3", 1, "Made 3"], ["ft", 1, "Made FT"], ["2", 0, "Miss 2"], ["3", 0, "Miss 3"], ["ft", 0, "Miss FT"], ["to", 0, "Turnover"], ["reb", 0, "Rebound"], ["ast", 0, "Assist"]];
  return `<div class="shotgrid${shotLocOn() ? " two" : ""}">` + set
    .map(([k, m, lb]) => `<button class="${m ? "" : "miss"}" data-shot="${side}" data-k="${k}" data-m="${m}">${lb}</button>`).join("") + `</div>`;
}
function renderBench() {
  const g = S.game;
  const host = $("gtab-bench");
  const locked = g.status === "final";
  const usN = (S.team.name || "Us").replace(/^.*\s(\S+)$/, "$1");
  const ourTF = teamFouls(g, "us"), theirTF = teamFouls(g, "them");
  const ourTO = tosLeft(g, "us"), theirTO = tosLeft(g, "them");
  const cur = g.period || 1;
  const dots = (n, max) => Array.from({ length: max }, (_, i) => `<i class="${i < n ? "on" : ""}"></i>`).join("");
  const players = activePlayers().slice().sort((a, b) => {
    const oa = g.oncourt && g.oncourt[a.id] ? 0 : 1, ob = g.oncourt && g.oncourt[b.id] ? 0 : 1;
    return oa - ob || byNumber(a, b);
  });
  const opp = Object.entries(g.ofouls || {}).filter(([, n]) => n > 0)
    .sort((a, b) => (a[0] === "unk") - (b[0] === "unk") || (+a[0]) - (+b[0]));

  // a live update re-renders this card: keep the typing spot in their-number box
  const a0 = document.activeElement, keepOpp = a0 && a0.id === "opp-num" ? [a0.selectionStart, a0.selectionEnd] : null;
  host.innerHTML =
    `<p class="muted twodev">Two phones? One stays on Tally for hustle plays, the other runs this tab. Both update live.</p>` +
    `<div class="bsheets" data-sec="sheets"><button class="btn bvbtn" id="btn-bv2">Big bench view</button>` +
    `<button class="btn ghost bvbtn" id="btn-tosheet">Timeout screen</button>` +
    `<button class="btn ghost bvbtn" id="btn-htsheet">Halftime sheet</button>` +
    `<button class="btn ghost bvbtn" id="btn-wars">Halftime numbers</button>` +
    `<button class="btn ghost bvbtn" id="btn-opproster">Their roster</button></div>` +

    `<div class="bcard" data-sec="score"><div class="bhead">Score</div>` +
    `<div class="bscore"><div class="bs-side"><span>${esc(usN)}</span><b>${g.us || 0}</b>` +
      `<div class="bs-btns">${shotBtns("us")}<button class="minus fix" data-sc="us" data-n="1">Fix +1</button><button class="minus fix" data-sc="us" data-n="-1">Fix −1</button></div></div>` +
    `<div class="bs-mid">${esc(periodLabel(cur))}</div>` +
    `<div class="bs-side"><span>${esc(g.opponent)}</span><b>${g.them || 0}</b>` +
      `<div class="bs-btns">${shotBtns("them")}<button class="minus fix" data-sc="them" data-n="1">Fix +1</button><button class="minus fix" data-sc="them" data-n="-1">Fix −1</button></div></div></div>` +
    runBanner(g, "brun") +
    `<div class="bsplit"><div><span>${esc(usN)}</span>${splitLine(shooting(shotLog().filter((l) => l.side === "us")))}</div>` +
    `<div><span>${esc(g.opponent)}</span>${splitLine(shooting(shotLog().filter((l) => l.side === "them")))}</div></div>` +
    `<div class="row" style="gap:8px;margin-top:10px"><button class="btn plain sm" id="btn-undoshot">Undo last entry</button>` +
    `<button class="btn plain sm" id="btn-shotloc">Shot locations: ${shotLocOn() ? "on" : "off"}</button>` +
    `<button class="btn plain sm" id="btn-oppnums">Their numbers: ${oppNumsOn() ? "on" : "off"}</button>` +
    `<button class="btn plain sm" id="btn-flow">Follow up prompts: ${flowOn() ? "on" : "off"}</button>` +
    `<button class="btn plain sm${S.armedPlay ? " on" : ""}" id="btn-playtag">${esc(typeof playTagLabel === "function" ? playTagLabel() : "Tag the play")}</button></div>` +
    oppScorerChips(null, "oppscorers") +
    `<div class="chiprow" style="margin:12px 0 0">${PERIODS.map(([n, lb]) => `<button class="chip${cur === n ? " on" : ""}" data-per="${n}">${lb}</button>`).join("")}</div></div>` +

    `<div class="bcard" data-sec="tfouls"><div class="bhead">Team fouls · ${halfLabel(g)}</div><div class="btf">` +
    `<div class="${ourTF >= bonusAt() ? "hot" : ""}"><span>${esc(usN)}</span><b>${ourTF}</b><em>${nextFoul(ourTF) ? "Next foul: " + nextFoul(ourTF) : "&nbsp;"}</em></div>` +
    `<div class="${theirTF >= bonusAt() ? "good" : ""}"><span>${esc(g.opponent)}</span><b>${theirTF}</b><em>${nextFoul(theirTF) ? "Next foul: " + nextFoul(theirTF) : "&nbsp;"}</em></div>` +
    `</div></div>` +

    `<div class="bcard" data-sec="timeouts"><div class="bhead">Timeouts left</div><div class="bto">` +
    [["us", usN, ourTO], ["them", g.opponent, theirTO]].map(([side, nm, left]) =>
      `<div><span>${esc(nm)}</span><div class="todots"><label>60</label>${dots(left.full, fullTOs(g))}<label>30</label>${dots(left.short, NF.short)}</div>` +
      `<div class="bs-btns"><button data-to="${side}" data-k="full" data-d="1">Use 60</button><button data-to="${side}" data-k="short" data-d="1">Use 30</button>` +
      `<button class="minus" data-to="${side}" data-k="full" data-d="-1">Undo 60</button><button class="minus" data-to="${side}" data-k="short" data-d="-1">Undo 30</button></div></div>`).join("") +
    `</div></div>` +

    `<div class="bcard" data-sec="arrow"><div class="bhead">Possession arrow</div>` +
    `<button class="arrowbtn ${g.arrow === "them" ? "them" : g.arrow === "us" ? "us" : ""}" id="btn-arrow">` +
    (g.arrow ? (g.arrow === "us" ? `<b>&larr;</b> ${esc(usN)}` : `${esc(g.opponent)} <b>&rarr;</b>`) : "Set the arrow") + `</button>` +
    `<p class="muted" style="margin:6px 0 0">Tap to flip after every held ball.</p></div>` +

    `<div class="bcard" data-sec="ourfouls"><div class="bhead">Our fouls</div><div class="pfgrid">` +
    players.map((p) => {
      const n = pFouls(g, p.id);
      const on = g.oncourt && g.oncourt[p.id];
      return `<div class="pfrow${on ? " on" : ""} n${Math.min(n, 5)}">` +
        `<span class="pfn">${p.num !== "" && p.num != null ? "#" + esc(p.num) + " " : ""}${esc(shortName(p.name))}</span>` +
        `<b>${n >= NF.foulOut ? "OUT" : n}</b>` +
        `<button class="minus" data-pf="${p.id}" data-d="-1">−</button><button data-pf="${p.id}" data-d="1">+ Foul</button></div>`;
    }).join("") + `</div></div>` +

    `<div class="bcard" data-sec="theirfouls"><div class="bhead">Their fouls</div>` +
    `<div class="oppadd"><input id="opp-num" inputmode="numeric" maxlength="2" placeholder="#" value="${esc(oppNumDraft)}"><button class="btn sm" id="btn-oppfoul">Add foul</button>` +
    `<button class="btn plain sm" id="btn-oppunk">Unknown #</button></div>` +
    `<div class="oppgrid">` + (opp.length ? opp.map(([num, n]) =>
      `<div class="oppchip n${Math.min(n, 5)}"><span>${num === "unk" ? "No #" : "#" + esc(num)}</span><b>${n >= NF.foulOut ? "OUT" : n}</b>` +
      `<button class="minus" data-of="${num}" data-d="-1">−</button><button data-of="${num}" data-d="1">+</button></div>`).join("")
      : `<p class="muted" style="margin:0">Type their jersey number and tap Add foul.</p>`) + `</div></div>`;

  host.querySelectorAll("button").forEach((b) => { if (locked && !b.classList.contains("bvbtn")) b.disabled = true; });
  const secs = (JOBS[myJob()] || JOBS.all).secs;
  if (secs) host.querySelectorAll("[data-sec]").forEach((el) => {
    const s = el.dataset.sec;
    el.hidden = !(secs.includes(s) || (s === "score" && secs.includes("scoreread")));
  });
  host.classList.toggle("readscore", !!secs && !secs.includes("score"));
  host.querySelector(".twodev").hidden = !!secs;
  $("btn-bv2").onclick = openBenchView;
  $("btn-tosheet").onclick = () => openCoachSheet("timeout");
  $("btn-htsheet").onclick = () => openCoachSheet("half");
  $("btn-wars").onclick = openWars;
  $("btn-opproster").onclick = openOppRoster;
  host.querySelectorAll("[data-sc]").forEach((b) => b.onclick = () => {
    const side = b.dataset.sc, n = +b.dataset.n;
    if (n < 0 && !(g[side] > 0)) return;
    commitPlay({ deltas: { [side]: n } });
  });
  host.querySelectorAll("[data-shot]").forEach((b) => b.onclick = () => {
    const side = b.dataset.shot, k = b.dataset.k, made = b.dataset.m === "1";
    if (k === "to") { turnover(side); return; }
    if (k === "reb" || k === "ast") { boxStatFromBench(side, k); return; }
    if (k === "fg") { locatedShot(side, made, null); return; }
    if (side === "us") choosePlayer(shotLabel(k, made), (pid, o) => recordShot("us", k, made, pid, null, null, o)); // keeps the "check later" flag
    else chooseOppNum(shotLabel(k, made), (n) => recordShot("them", k, made, null, null, n));
  });
  $("btn-undoshot").onclick = () => undoLast();
  $("btn-shotloc").onclick = () => benchWrite({ shotLoc: !shotLocOn() });
  $("btn-oppnums").onclick = () => benchWrite({ oppNums: !oppNumsOn() });
  $("btn-flow").onclick = () => benchWrite({ flow: !flowOn() });
  if ($("btn-playtag")) $("btn-playtag").onclick = () => playTagButton();
  host.querySelectorAll("[data-per]").forEach((b) => b.onclick = () => setPeriod(+b.dataset.per));
  host.querySelectorAll("[data-to]").forEach((b) => b.onclick = () => useTimeout(b.dataset.to, b.dataset.k, +b.dataset.d));
  $("btn-arrow").onclick = () => benchWrite({ arrow: g.arrow === "us" ? "them" : "us" });
  host.querySelectorAll("[data-pf]").forEach((b) => b.onclick = () => addPlayerFoul(b.dataset.pf, +b.dataset.d));
  host.querySelectorAll("[data-of]").forEach((b) => b.onclick = () => addOppFoul(b.dataset.of, +b.dataset.d));
  $("opp-num").oninput = (e) => (oppNumDraft = e.target.value.trim());
  $("opp-num").onfocus = (e) => { if (!keepOpp) e.target.select(); };
  if (keepOpp) { const n = $("opp-num"); n.focus({ preventScroll: true }); try { n.setSelectionRange(keepOpp[0], keepOpp[1]); } catch {} }
  $("btn-oppfoul").onclick = () => {
    const v = $("opp-num").value.trim();
    oppNumDraft = v;
    if (!/^\d{1,2}$/.test(v)) { toast("Type their number first"); return; }
    addOppFoul(v, 1);
  };
  $("btn-oppunk").onclick = () => addOppFoul("unk", 1);
}

/* ---------------- big bench view (head coach tablet) ---------------- */
let bvTimer = null;
function openBenchView() {
  $("benchview").hidden = false;
  document.body.classList.add("noscroll");
  renderBenchView();
  clearInterval(bvTimer);
  bvTimer = setInterval(renderBenchClock, 250);
  try { document.documentElement.requestFullscreen && document.documentElement.requestFullscreen().catch(() => {}); } catch {}
}
function closeBenchView() {
  $("benchview").hidden = true;
  document.body.classList.remove("noscroll");
  clearInterval(bvTimer);
  try { if (document.fullscreenElement) document.exitFullscreen(); } catch {}
}
function renderBenchClock() {
  const g = S.game, el = $("bv-to");
  if (!g || !el) return;
  const t = g.tot;
  const left = t ? Math.ceil(t.len - (Date.now() - t.at) / 1000) : 0;
  if (!t || left <= -3) { el.hidden = true; return; }
  el.hidden = false;
  el.className = "bv-to" + (left <= 10 ? " late" : "");
  el.innerHTML = `<span>${t.side === "us" ? "Our" : "Their"} timeout</span><b>${left > 0 ? left : "BREAK"}</b>`;
}
function renderBenchView() {
  const g = S.game, host = $("benchview");
  if (!g || host.hidden) return;
  const usN = (S.team.name || "Us").replace(/^.*\s(\S+)$/, "$1");
  const ourTF = teamFouls(g, "us"), theirTF = teamFouls(g, "them");
  const ourTO = tosLeft(g, "us"), theirTO = tosLeft(g, "them");
  const onFloor = activePlayers().filter((p) => g.oncourt && g.oncourt[p.id]).sort(byNumber);
  const trouble = activePlayers().filter((p) => !(g.oncourt && g.oncourt[p.id]) && pFouls(g, p.id) >= 2).sort((a, b) => pFouls(g, b.id) - pFouls(g, a.id));
  const oppHot = Object.entries(g.ofouls || {}).filter(([k, n]) => k !== "unk" && n >= 2).sort((a, b) => b[1] - a[1]);
  const plays = g.status !== "final" && S.events.length ? evPts(S.events) : gameTeamSum(g);
  const pcard = (p, bench) => {
    const n = pFouls(g, p.id);
    return `<div class="bv-p n${Math.min(n, 5)}${bench ? " bench" : ""}"><span>${p.num !== "" && p.num != null ? "#" + esc(p.num) : ""}</span>` +
      `<em>${esc(shortName(p.name))}</em><b>${n >= NF.foulOut ? "OUT" : n}</b></div>`;
  };
  const lateBtn = `<button class="bv-late${bvLate ? " on" : ""}" id="bv-late">${bvLate ? "Full view" : "Late game"}</button>`;
  if (bvLate) {
    host.innerHTML = `<button class="bv-x" id="bv-x" aria-label="Close">&times;</button><div class="bv-to" id="bv-to" hidden></div>` +
      lateBtn + lateGameHtml(g);
    $("bv-x").onclick = closeBenchView;
    $("bv-late").onclick = () => { bvLate = false; renderBenchView(); };
    loadSeasonFT();
    renderBenchClock();
    return;
  }
  const usShot = shooting(shotLog().filter((l) => l.side === "us")), themShot = shooting(shotLog().filter((l) => l.side === "them"));
  host.innerHTML =
    `<button class="bv-x" id="bv-x" aria-label="Close">&times;</button>` +
    `<div class="bv-to" id="bv-to" hidden></div>` + lateBtn +
    `<div class="bv-score">` +
      `<div class="bv-team">${S.team.logo ? `<img src="${S.team.logo}" alt="">` : ""}<span>${esc(usN)}</span><b>${g.us || 0}</b></div>` +
      `<div class="bv-mid"><span>${esc(periodLabel(g.period || 1))}</span>` +
        `<div class="bv-arrow ${g.arrow || ""}">${g.arrow === "us" ? "&larr; ARROW" : g.arrow === "them" ? "ARROW &rarr;" : "ARROW ?"}</div></div>` +
      `<div class="bv-team"><span>${esc(g.opponent)}</span><b>${g.them || 0}</b></div>` +
    `</div>` +
    runBanner(g, "bv-run") +
    oppScorerChips(null, "bv-oppsc") +
    ((usShot.fga + usShot.fta + themShot.fga + themShot.fta) ? `<div class="bv-shoot"><div>${splitLine(usShot)}</div><div>${splitLine(themShot)}</div></div>` : "") +
    `<div class="bv-row">` +
      `<div class="bv-box${ourTF >= bonusAt() ? " warn" : ""}"><span>Our fouls</span><b>${ourTF}</b><em>${nextFoul(ourTF) ? "NEXT FOUL: " + nextFoul(ourTF).toUpperCase() : halfLabel(g)}</em></div>` +
      `<div class="bv-box tos"><span>Timeouts</span><div><b>${ourTO.full}<small>×60</small> ${ourTO.short}<small>×30</small></b><em>${esc(usN)}</em></div>` +
        `<div><b>${theirTO.full}<small>×60</small> ${theirTO.short}<small>×30</small></b><em>${esc(g.opponent)}</em></div></div>` +
      `<div class="bv-box${theirTF >= bonusAt() ? " good" : ""}"><span>Their fouls</span><b>${theirTF}</b><em>${nextFoul(theirTF) ? "NEXT FOUL: " + nextFoul(theirTF).toUpperCase() : halfLabel(g)}</em></div>` +
    `</div>` +
    `<div class="bv-lab">On the floor</div>` +
    `<div class="bv-players">${onFloor.length ? onFloor.map((p) => pcard(p)).join("") : `<p class="bv-none">Sub players in on the Minutes tab to see the five here.</p>`}</div>` +
    (trouble.length ? `<div class="bv-lab">Bench, 2+ fouls</div><div class="bv-players">${trouble.map((p) => pcard(p, true)).join("")}</div>` : "") +
    `<div class="bv-foot">` +
      (oppHot.length ? `<div><span>Their foul trouble</span><b>${oppHot.map(([k, n]) => `#${esc(k)}<i>${n >= NF.foulOut ? "OUT" : n}</i>`).join("  ")}</b></div>` : "") +
      `<div><span>${HusCap} plays</span><b>${plays}${g.goal > 0 ? `<i>/ ${g.goal}</i>` : ""}</b></div>` +
      `<div class="bv-go"><button id="bv-to-open">Timeout screen</button><button id="bv-ht-open">Halftime sheet</button><button id="bv-wars">Halftime numbers</button></div>` +
    `</div>`;
  $("bv-x").onclick = closeBenchView;
  $("bv-to-open").onclick = () => openCoachSheet("timeout");
  $("bv-late").onclick = () => { bvLate = true; renderBenchView(); };
  $("bv-ht-open").onclick = () => openCoachSheet("half");
  $("bv-wars").onclick = openWars;
  renderBenchClock();
}
window.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("benchview").hidden) closeBenchView(); });

/* ================================================================
   TIMEOUT SCREEN and HALFTIME SHEET
================================================================ */
let csMode = null; // "timeout" | "half"
function openCoachSheet(mode) {
  csMode = mode;
  $("coachsheet").hidden = false;
  document.body.classList.add("noscroll");
  renderCoachSheet();
}
function closeCoachSheet() {
  if (htSaveT && $("cs-note") && $("cs-note").onchange) $("cs-note").onchange(); // don't lose the last words typed
  csMode = null;
  $("coachsheet").hidden = true;
  if ($("benchview").hidden) document.body.classList.remove("noscroll");
}
window.addEventListener("keydown", (e) => { if (e.key === "Escape" && csMode) closeCoachSheet(); });
setInterval(() => { if (csMode === "timeout") renderCsClock(); }, 250);

function renderCsClock() {
  const el = $("cs-clock"), g = S.game;
  if (!el || !g) return;
  const t = g.tot;
  const left = t ? Math.ceil(t.len - (Date.now() - t.at) / 1000) : null;
  if (left == null || left <= -3) { el.innerHTML = `<span>Timeout</span><b>&nbsp;</b>`; el.className = "cs-clock idle"; return; }
  el.className = "cs-clock" + (left <= 10 ? " late" : "");
  el.innerHTML = `<span>${t.side === "us" ? "Our" : "Their"} timeout</span><b>${left > 0 ? left : "BREAK"}</b>`;
}

function minutesNow(g, pid) {
  const m = displayMinutes(g, pid);
  return m != null ? fmtMin(m).replace(/\.00$/, "") : "";
}
function playsBy(events) {
  const by = {};
  events.forEach((e) => (by[e.pid] = (by[e.pid] || 0) + playPts(e.stat)));
  return Object.entries(by).sort((a, b) => b[1] - a[1]);
}

let htSaveT = null;
function renderCoachSheet() {
  if (!csMode || !S.game) return;
  if (csMode === "wars") { renderWars(); return; }
  if (csMode === "tenpack") { renderTenPackSheet(); return; }
  const g = S.game, host = $("coachsheet");
  const usN = (S.team.name || "Us").replace(/^.*\s(\S+)$/, "$1");
  const us = g.us || 0, them = g.them || 0, margin = us - them;
  const ourTF = teamFouls(g, "us"), theirTF = teamFouls(g, "them");
  const ourTO = tosLeft(g, "us"), theirTO = tosLeft(g, "them");
  const pfT = (pid) => pFouls(g, pid);
  const head = (title) =>
    `<button class="bv-x" id="cs-x" aria-label="Close">&times;</button>` +
    `<div class="cs-top">${S.team.logo ? `<img src="${S.team.logo}" alt="">` : ""}` +
    `<div class="cs-title"><span>${esc(title)}</span><b>${esc(usN)} ${us} <i>·</i> ${esc(g.opponent)} ${them}</b>` +
    `<em>${margin > 0 ? "Up " + margin : margin < 0 ? "Down " + (-margin) : "Tied"} · ${esc(periodLabel(g.period || 1))}</em></div>`;
  const foulBoxes =
    `<div class="cs-box${ourTF >= bonusAt() ? " warn" : ""}"><span>Our fouls ${foulSpan()}</span><b>${ourTF}</b>` +
      `<em>${nextFoul(ourTF) ? "Next foul: " + nextFoul(ourTF) : (bonusAt() - 1 - ourTF) + " to give before the bonus"}</em></div>` +
    `<div class="cs-box${theirTF >= bonusAt() ? " good" : ""}"><span>Their fouls ${foulSpan()}</span><b>${theirTF}</b>` +
      `<em>${nextFoul(theirTF) ? "Next foul: we shoot " + nextFoul(theirTF) : "We shoot on their " + bonusAt() + "th"}</em></div>`;
  const oppHot = Object.entries(g.ofouls || {}).filter(([k, n]) => k !== "unk" && n >= 2).sort((a, b) => b[1] - a[1]);
  const oppLine = oppHot.length ? oppHot.map(([k, n]) => `<span class="cs-chip n${Math.min(n, 5)}">#${esc(k)} <b>${n >= NF.foulOut ? "OUT" : n}</b></span>`).join("") : `<span class="muted">Nobody past 1 yet.</span>`;

  let body = "";
  if (csMode === "timeout") {
    // window = since the timeout before this one (or the whole game so far)
    // from the log, so a timeout that was undone or removed doesn't count; opened later from the
    // button (no timeout going), the window runs from the last timeout up to now
    const times = S.lineup.filter((l) => l.kind === "timeout").map((l) => l.ts).sort((a, b) => a - b);
    const cur = g.tot && Date.now() - g.tot.at < 120000 ? g.tot.at : Date.now();
    const prev = times.filter((t) => t < cur - 1000).pop() || 0;
    const since = S.events.filter((e) => e.ts > prev);
    const top = playsBy(since).slice(0, 3);
    const onFloor = activePlayers().filter((p) => g.oncourt && g.oncourt[p.id]).sort(byNumber);
    const evBy = {};
    S.events.forEach((e) => (evBy[e.pid] = (evBy[e.pid] || 0) + playPts(e.stat)));
    const trouble = activePlayers().filter((p) => !(g.oncourt && g.oncourt[p.id]) && pfT(p.id) >= 2).sort((a, b) => pfT(b.id) - pfT(a.id));
    const pmNow = plusMinus(S.lineup).players;
    const prow = (p) => `<div class="cs-p n${Math.min(pfT(p.id), 5)}"><span>${p.num !== "" && p.num != null ? "#" + esc(p.num) : ""}</span>` +
      `<em>${esc(shortName(p.name))}</em><div><b>${pfT(p.id) >= NF.foulOut ? "OUT" : pfT(p.id)}</b><small>fouls</small></div>` +
      `<div><b>${evBy[p.id] || 0}</b><small>plays</small></div><div><b class="${pmCls(pmNow[p.id] || 0)}">${fmtPM(pmNow[p.id] ?? null) || "-"}</b><small>+/−</small></div>` +
      `<div><b>${minutesNow(g, p.id) || "-"}</b><small>min</small></div></div>`;
    body =
      head("Timeout") + `<div class="cs-clock" id="cs-clock"></div></div>` +
      `<div class="cs-row">` +
        `<div class="cs-box big"><span>${prev ? "Since last timeout" : HusCap + " so far"}</span><b>${evPts(since)}</b>` +
          `<em>${top.length ? top.map(([pid, n]) => esc(shortName(playerName(pid))) + " " + n).join(" · ") : "No plays charted yet"}</em></div>` +
        foulBoxes +
        `<div class="cs-box"><span>Timeouts left</span><b class="sm">${ourTO.full}<small>×60</small> ${ourTO.short}<small>×30</small></b><em>them ${theirTO.full}×60 ${theirTO.short}×30 · arrow ${g.arrow === "us" ? "ours" : g.arrow === "them" ? "theirs" : "not set"}</em></div>` +
      `</div>` +
      runBanner(g, "cs-run") +
      (oppScorers().length ? `<div class="cs-lab">Their scorers</div>` + oppScorerChips(null, "cs-oppsc") : "") +
      (shotLog().some((l) => l.x != null) ? `<div class="cs-charts"><div><span>${esc(usN)}</span>${courtSvg(shotLog().filter((l) => l.side === "us"), "dark")}<em>${esc(zoneRead(shotLog().filter((l) => l.side === "us")))}</em></div>` +
        `<div><span>${esc(g.opponent)}</span>${courtSvg(shotLog().filter((l) => l.side === "them"), "dark")}<em>${esc(zoneRead(shotLog().filter((l) => l.side === "them")))}</em></div></div>` : "") +
      `<div class="cs-shoot"><div><span>${esc(usN)}</span>${splitLine(shooting(shotLog().filter((l) => l.side === "us")))}</div>` +
      `<div><span>${esc(g.opponent)}</span>${splitLine(shooting(shotLog().filter((l) => l.side === "them")))}</div></div>` +
      `<div class="cs-lab">On the floor</div>` +
      `<div class="cs-plist">${onFloor.length ? onFloor.map(prow).join("") : `<p class="muted">Sub players in on the Minutes tab to see the five here.</p>`}</div>` +
      (trouble.length ? `<div class="cs-lab">Bench in foul trouble</div><div class="cs-plist">${trouble.map(prow).join("")}</div>` : "") +
      `<div class="cs-lab">Their foul trouble</div><div class="cs-chips">${oppLine}</div>`;
  } else {
    const defs = statDefs();
    const h1 = S.events.filter((e) => (e.period || 1) <= 2);
    const q1 = evPts(h1.filter((e) => (e.period || 1) === 1)), q2 = evPts(h1) - q1;
    const tot = {};
    h1.forEach((e) => (tot[e.stat] = (tot[e.stat] || 0) + 1));
    const st = teamStandards();
    const stLines = defs.filter((sd) => st[sd.key] > 0).map((sd) => {
      const pace = Math.ceil(st[sd.key] / 2), got = tot[sd.key] || 0;
      return `<div class="cs-std${got >= pace ? " ok" : ""}"><span>${esc(sd.label)}</span><b>${got}<i> / ${pace}</i></b><em>${got >= pace ? "On pace" : (pace - got) + " behind"}</em></div>`;
    }).join("");
    const top = playsBy(h1).slice(0, 5);
    const zeros = activePlayers().filter((p) => { const m = displayMinutes(g, p.id); return m && m > 0 && !h1.some((e) => e.pid === p.id); });
    const units = unitsFrom(S.lineup.filter((l) => (l.period || 1) <= 2), h1, { ended: (g.period || 1) > 2 });
    const fouled = activePlayers().filter((p) => pfT(p.id) >= 2).sort((a, b) => pfT(b.id) - pfT(a.id));
    const tf1 = (side) => teamFoulsFirstHalf(g, side);
    body =
      head("Halftime") + `</div>` +
      `<div class="cs-row">` +
        `<div class="cs-box big"><span>First half ${HUS}</span><b>${evPts(h1)}</b><em>Q1 ${q1} · Q2 ${q2}${g.goal > 0 ? " · half pace " + Math.ceil(g.goal / 2) : ""}</em></div>` +
        `<div class="cs-box"><span>Fouls 1st half</span><b class="sm">${tf1("us")} <small>us</small> ${tf1("them")} <small>them</small></b><em>Team fouls reset now</em></div>` +
        `<div class="cs-box"><span>Timeouts left</span><b class="sm">${ourTO.full}<small>×60</small> ${ourTO.short}<small>×30</small></b><em>them ${theirTO.full}×60 ${theirTO.short}×30</em></div>` +
      `</div>` +
      (() => {
        const h1s = shotLog(S.lineup.filter((l) => (l.period || 1) <= 2));
        if (!h1s.length) return "";
        const us1 = shooting(h1s.filter((l) => l.side === "us")), th1 = shooting(h1s.filter((l) => l.side === "them"));
        const byP = {};
        h1s.filter((l) => l.side === "us" && l.made && l.pid).forEach((l) => (byP[l.pid] = (byP[l.pid] || 0) + SHOT_PTS[l.shot]));
        const sc = Object.entries(byP).sort((a, b) => b[1] - a[1]).slice(0, 3);
        return `<div class="cs-lab">First half shooting</div><div class="cs-shoot"><div><span>${esc(usN)}</span>${splitLine(us1)}</div><div><span>${esc(g.opponent)}</span>${splitLine(th1)}</div></div>` +
          (sc.length ? `<div class="cs-chips" style="margin-top:8px">${sc.map(([pid, n]) => `<span class="cs-chip">${esc(shortName(playerName(pid)))} <b>${n}</b></span>`).join("")}</div>` : "");
      })() +
      (stLines ? `<div class="cs-lab">Standards, half pace</div><div class="cs-stds">${stLines}</div>` : "") +
      `<div class="cs-cols"><div>` +
        `<div class="cs-lab">First half board</div><div class="cs-list">` +
        (top.length ? top.map(([pid, n], i) => `<div><i>${i + 1}</i><em>${esc(shortName(playerName(pid)))}</em><b>${n}</b></div>`).join("") : `<p class="muted">Nothing charted yet.</p>`) + `</div>` +
        (zeros.length ? `<div class="cs-lab">Played, nothing charted</div><div class="cs-chips">${zeros.map((p) => `<span class="cs-chip">${esc(shortName(p.name))}</span>`).join("")}</div>` : "") +
      `</div><div>` +
        `<div class="cs-lab">Foul trouble</div><div class="cs-chips">${fouled.length ? fouled.map((p) => `<span class="cs-chip n${Math.min(pfT(p.id), 5)}">${esc(shortName(p.name))} <b>${pfT(p.id)}</b></span>`).join("") : `<span class="muted">Nobody at 2.</span>`}</div>` +
        `<div class="cs-lab">Their foul trouble</div><div class="cs-chips">${oppLine}</div>` +
        (() => {
          const h1loc = shotLog(S.lineup.filter((l) => (l.period || 1) <= 2)).filter((l) => l.x != null);
          if (!h1loc.length) return "";
          const th = h1loc.filter((l) => l.side === "them"), ou = h1loc.filter((l) => l.side === "us");
          return (oppScorers(S.lineup.filter((l) => (l.period || 1) <= 2)).length ? `<div class="cs-lab">Their first half scorers</div>` + oppScorerChips(S.lineup.filter((l) => (l.period || 1) <= 2), "cs-oppsc") : "") +
            `<div class="cs-lab">First half shot charts</div><div class="cs-charts"><div><span>${esc(usN)}</span>${courtSvg(ou, "dark")}<em>${esc(zoneRead(ou))}</em></div>` +
            `<div><span>${esc(g.opponent)}</span>${courtSvg(th, "dark")}<em>${esc(zoneRead(th))}</em></div></div>`;
        })() +
        (units.length ? `<div class="cs-lab">Best unit</div><div class="cs-unit"><em>${esc(unitLabel(units[0].pids))}</em><b>${units[0].plays} plays in ${fmtMin(units[0].min)} min · ${fmtPM(plusMinus(S.lineup.filter((l) => (l.period || 1) <= 2)).units[units[0].pids.join("|")] || 0)}</b></div>` +
          (units.length > 1 ? `<div class="cs-lab">Quietest unit</div><div class="cs-unit low"><em>${esc(unitLabel(units[units.length - 1].pids))}</em><b>${units[units.length - 1].plays} plays in ${fmtMin(units[units.length - 1].min)} min</b></div>` : "") : "") +
      `</div></div>` +
      `<div class="cs-lab">Locker room notes</div>` +
      `<textarea id="cs-note" rows="3" placeholder="Three things to say at half.">${esc(strOf(S.gpriv.notes.htNote, 2000))}</textarea>` +
      `<div class="cs-actions"><button class="btn" id="cs-wars">Big halftime numbers</button> <button class="btn ghost" id="cs-reveal">Reveal 1st half on TV</button></div>`;
  }
  const a0 = document.activeElement;
  const keepNote = a0 && a0.id === "cs-note" ? a0.value : null;
  const keepSel = keepNote != null ? [a0.selectionStart, a0.selectionEnd] : null;
  host.innerHTML = body;
  $("cs-x").onclick = closeCoachSheet;
  if (csMode === "timeout") renderCsClock();
  const note = $("cs-note");
  if (note) {
    if (keepNote != null) { note.value = keepNote; note.focus({ preventScroll: true }); try { note.setSelectionRange(keepSel[0], keepSel[1]); } catch {} }
    // saved as you type (a live update can swap the box out before it ever blurs)
    const save = () => { if (S.gameId) db.doc("teams/" + S.teamId + "/games/" + S.gameId + "/private/notes").set({ htNote: note.value.trim() }, { merge: true }).catch(() => {}); };
    note.oninput = () => { clearTimeout(htSaveT); htSaveT = setTimeout(save, 600); };
    note.onchange = () => { clearTimeout(htSaveT); save(); };
    $("cs-reveal").onclick = () => {
      closeCoachSheet();
      const was = S.boardPeriod;
      S.boardPeriod = "1H";
      $("btn-reveal").click();
      if ($("reveal").hidden) S.boardPeriod = was; // nothing to show: no filter left behind
      else revealRestore = was;
    };
    $("cs-wars").onclick = () => { warScope = "1H"; csMode = "wars"; renderCoachSheet(); };
  }
}

/* ================================================================
   SHOTS, BOX SCORE, RUNS, LATE GAME
   Shots ride the per-game lineup log (kind "shot"), next to subs and
   clock changes, so the order of every basket is kept for run math.
================================================================ */
const SHOT_PTS = { "2": 2, "3": 3, ft: 1 };
const shotLabel = (k, made) => (made ? "Made " : "Missed ") + (k === "ft" ? "free throw" : k);
function shotLog(list) { return (list || S.lineup).filter((l) => l.kind === "shot"); }
function shooting(list) {
  const s = { fg2m: 0, fg2a: 0, fg3m: 0, fg3a: 0, ftm: 0, fta: 0, pts: 0 };
  list.forEach((l) => {
    const k = l.shot === "3" ? "fg3" : l.shot === "2" ? "fg2" : "ft";
    s[k + "a"]++;
    if (l.made) { s[k + "m"]++; s.pts += SHOT_PTS[l.shot] || 0; }
  });
  s.fgm = s.fg2m + s.fg3m; s.fga = s.fg2a + s.fg3a;
  return s;
}
const pct = (m, a) => (a ? Math.round((100 * m) / a) + "%" : "");
function splitLine(s) {
  return `FG ${s.fgm}-${s.fga}${s.fga ? " " + pct(s.fgm, s.fga) : ""} · 3PT ${s.fg3m}-${s.fg3a} · FT ${s.ftm}-${s.fta}`;
}

async function recordShot(side, k, made, pid, loc, onum, opts) {
  const g = S.game;
  if (!g || g.status === "final") return;
  const pts = made ? SHOT_PTS[k] : 0;
  const ref = db.collection("teams/" + S.teamId + "/games/" + S.gameId + "/lineup").doc();
  const doc = { kind: "shot", side, shot: k, made: !!made, ts: Date.now(), by: S.user.uid, period: g.period || 1 };
  if (pid) doc.pid = pid;
  if (loc) { doc.x = loc.x; doc.y = loc.y; }
  if (onum) doc.onum = String(onum);
  if (opts && opts.check) doc.check = true;   // nobody saw who: flagged, fixed from the log later
  const tagged = side === "us" && k !== "ft" && typeof S.armedPlay === "string" && S.armedPlay;   // the play the scorer armed, see box.js
  if (tagged) doc.play = S.armedPlay;
  commitPlay({ sets: [[ref, doc]], deltas: effectDeltas(null, docEffect(doc, "lineup")) });   // the shot and its points, one package
  if (tagged) { if (typeof noteRecentPlay === "function") noteRecentPlay(doc.play); S.armedPlay = null; }
  const label = shotLabel(k, made);
  S.undoStack.push({ ref, src: "lineup", pid: pid || null, stat: { abbr: label, label }, side });
  const who = side === "us" ? (pid ? shortName(playerName(pid)) : "Team") : g.opponent + (onum ? " #" + onum : "");
  $("lastevent-txt").innerHTML = `<b>${esc(who)}</b> · ${esc(label)}`;
  try { if (navigator.vibrate) navigator.vibrate(made ? 18 : 8); } catch {}
  toast(`${who}: ${label.toLowerCase()}`);
  if (tagged && S.gtab === "scorer" && typeof renderScorer === "function") renderScorer();
  if (tagged && $("btn-playtag")) $("btn-playtag").textContent = playTagLabel();
  if (typeof afterShot === "function") afterShot(side, k, made, pid, onum, ref);
}
/* Undo takes back this phone's newest tap. It works from the log doc itself, so a tap that was
   already fixed or removed (on the Log tab, or by another phone) is never taken off twice. */
function undoLast() {
  const last = S.undoStack.pop();
  if (!last) { toast("Nothing to undo"); return; }
  if (!S.game || S.game.status === "final") { S.undoStack.push(last); toast("This game is final. Reopen it to change it"); return; }
  // the play, the assist hanging on it and the points it gave, taken back together
  const takeBack = (u) => {
    const src = u.src === "event" ? "event" : "lineup";
    const doc = (src === "event" ? S.events : S.lineup).find((x) => x.id === u.ref.id);
    if (!doc) return false;
    commitPlay({ dels: [u.ref], writes: src === "lineup" && doc.kind === "shot" ? linkedWrites(doc.id) : [], deltas: effectDeltas(docEffect(doc, src), null) });
    return true;
  };
  const gone = !takeBack(last);
  const also = last.with ? takeBack(last.with) : false;   // a charge: their turnover goes with it (box.js afterCharge)
  if (gone && !also) { toast("That one was already removed"); refreshLastEvent(); return; }
  const who = last.pid ? shortName(playerName(last.pid)) : last.side === "them" ? S.game.opponent : "Team";
  toast("Removed " + who + " " + last.stat.abbr + (also ? " and their turnover" : ""));
  refreshLastEvent();
  refreshSheet();
}
function refreshLastEvent() {
  if (S.undoStack.length) {
    const prev = S.undoStack[S.undoStack.length - 1];
    const pw = prev.pid ? shortName(playerName(prev.pid)) : prev.side === "them" ? S.game.opponent : "Team";
    $("lastevent-txt").innerHTML = `<b>${esc(pw)}</b> · ${esc(prev.stat.label)}`;
  } else $("lastevent").hidden = true;
}

/* big player chooser for shots entered from the Bench tab */
/* one player in a picker: head shot (or their number), number, name. The number is the first <span>. */
function chTile(p, big, extra) {
  const ph = playerPhoto(p), num = p.num !== "" && p.num != null ? String(p.num) : "";
  const pic = ph ? `<i class="ch-pic" style="background-image:url(${ph})"></i>` : `<i class="ch-pic none">${esc(num || p.name.trim().split(/\s+/).map((w) => w[0] || "").join("").slice(0, 2).toUpperCase())}</i>`;
  return `<button class="ch-p${big ? " big" : ""}${extra || ""}" data-pid="${p.id}">${pic}<span>${esc(num)}</span><em class="ch-nm">${esc(shortName(p.name))}</em></button>`;
}
function choosePlayer(title, cb, opts) {
  opts = opts || {};
  const g = S.game, host = $("chooser");
  const all = activePlayers().slice().sort(byNumber);
  const ps = (opts.pool || all).filter((p) => p.id !== opts.exclude);
  const onCourt = (p) => g && g.oncourt && g.oncourt[p.id];
  const on = opts.pool ? [] : ps.filter(onCourt);
  // Adam, 11/28: "no need to fill screen with players NOT on the court". With a full five marked on,
  // only the five show, big; "Someone else" opens everyone (a sub the app hasn't caught up with).
  // opts.all = everyone from the start (subbing, fixing an older play). Fewer than five marked on:
  // the bench is listed too, as before.
  const fiveOnly = !opts.pool && !opts.all && all.filter(onCourt).length === 5;
  const rest = opts.pool ? ps : fiveOnly ? [] : ps.filter((p) => !onCourt(p));
  let extras = opts.extras || [["Didn't see who, check later", "__check"], ["Team, no name", ""]];
  if (fiveOnly && !extras.some(([, v]) => v === "__more")) {
    const last = extras.length && extras[extras.length - 1][1] === "__skip" && extras[extras.length - 1][0] === "Cancel";
    extras = last ? extras.slice(0, -1).concat([["Someone else", "__more"]], extras.slice(-1)) : extras.concat([["Someone else", "__more"]]);
  }
  host.innerHTML =
    `<div class="ch-top"><b>${esc(title)}</b><button class="pk-x" id="ch-x">&times;</button></div>` +
    (on.length ? `<div class="ch-lab">On the court</div><div class="ch-grid five${fiveOnly ? " huge" : ""}">${on.map((p) => chTile(p, true)).join("")}</div>` : "") +
    (rest.length ? `<div class="ch-lab">${opts.poolLabel || (on.length ? "Bench" : "Players")}</div><div class="ch-grid">${rest.map((p) => chTile(p)).join("")}</div>` : "") +
    `<div class="ch-extras">${extras.map(([lb, v]) => `<button class="ch-team${v === "__check" ? " check" : ""}" data-pid="${esc(v)}">${esc(lb)}</button>`).join("")}</div>`;
  host.classList.toggle("huge", fiveOnly);   // the five fill the screen; the other buttons sit small in one row
  host.hidden = false;
  // the second half of a double tap lands on whatever opened under the finger: ignore it
  const opened = Date.now();
  host.querySelectorAll("[data-pid]").forEach((x) => x.onclick = () => {
    if (Date.now() - opened < 250) return;
    const v = x.dataset.pid || null;
    if (v === "__more") { choosePlayer(title, cb, { ...opts, all: true }); return; }   // same question, everyone listed
    host.hidden = true;
    cb(v === "__check" ? null : v, { check: v === "__check" });
  });
  $("ch-x").onclick = () => { host.hidden = true; if (opts.onCancel) opts.onCancel(); };
}

/* current unanswered run and how long since each side scored */
function runInfo(list) {
  const made = shotLog(list).filter((l) => l.made).sort((a, b) => a.ts - b.ts);
  if (!made.length) return null;
  const last = made[made.length - 1];
  let pts = 0, i = made.length - 1;
  while (i >= 0 && made[i].side === last.side) { pts += SHOT_PTS[made[i].shot] || 0; i--; }
  const lastOf = (side) => { const x = made.filter((l) => l.side === side).pop(); return x ? x.ts : null; };
  return { side: last.side, pts, usAt: lastOf("us"), themAt: lastOf("them") };
}
function ago(ts) {
  if (!ts) return "";
  const s = Math.max(0, Math.round((Date.now() - ts) / 1000));
  return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
}
function runBanner(g, cls) {
  const r = runInfo();
  if (!r) return "";
  const usN = (S.team.name || "Us").replace(/^.*\s(\S+)$/, "$1");
  const bits = [];
  if (r.pts >= 5) bits.push(`<b class="${r.side === "us" ? "up" : "down"}">${esc(r.side === "us" ? usN : g.opponent)} on a ${r.pts}-0 run</b>`);
  if (r.usAt && Date.now() - r.usAt > 60000 && g.status !== "final") bits.push(`Our last basket ${ago(r.usAt)} ago`);
  if (!r.usAt) bits.push("We haven't scored yet");
  return bits.length ? `<div class="${cls}">${bits.join(" · ")}</div>` : "";
}

/* season free throw percentages, for late game shooter picks */
const seasonFT = { key: null, by: {} , loading: false };
async function loadSeasonFT() {
  const season = seasonOf(S.game);
  const key = S.teamId + "|" + season + "|" + (gtype(S.game) === "game" ? "game" : "any");
  if (seasonFT.key === key || seasonFT.loading) return;
  seasonFT.loading = true;
  const by = {};
  const real = gtype(S.game) === "game"; // a real game leans on real games only, not scrimmage free throws
  const games = S.games.filter((x) => seasonOf(x) === season && x.id !== S.gameId && (!real || gtype(x) === "game"));
  for (const x of games) {
    const qs = await db.collection("teams/" + S.teamId + "/games/" + x.id + "/lineup").where("kind", "==", "shot").get().catch(() => null);
    if (!qs) continue;
    cleanAll(qs, cleanLineup).forEach((l) => {
      if (l.side !== "us" || l.shot !== "ft" || !l.pid) return;
      const o = (by[l.pid] = by[l.pid] || { m: 0, a: 0 });
      o.a++; if (l.made) o.m++;
    });
  }
  seasonFT.key = key; seasonFT.by = by; seasonFT.loading = false;
  renderBenchView();
}
function ftFor(pid) {
  const tonight = shooting(shotLog().filter((l) => l.side === "us" && l.pid === pid && l.shot === "ft"));
  const s = seasonFT.by[pid] || { m: 0, a: 0 };
  const m = s.m + tonight.ftm, a = s.a + tonight.fta;
  return { m, a, p: a ? m / a : null };
}

/* box score card on the board */
/* renderBox lives in js/box.js (full box score for both teams) */

/* late game view inside the big bench view */
let bvLate = false;
function lateGameHtml(g) {
  const usN = (S.team.name || "Us").replace(/^.*\s(\S+)$/, "$1");
  const m = (g.us || 0) - (g.them || 0);
  const poss = m === 0 ? "Tied" : Math.abs(m) <= 3 ? "1 possession" : Math.ceil(Math.abs(m) / 3) + " possessions";
  const ourTF = teamFouls(g, "us"), theirTF = teamFouls(g, "them");
  const ourTO = tosLeft(g, "us"), theirTO = tosLeft(g, "them");
  const give = bonusAt() - 1 - ourTF;
  const onFloor = activePlayers().filter((p) => g.oncourt && g.oncourt[p.id]);
  const pool = (onFloor.length ? onFloor : activePlayers()).map((p) => ({ p, ft: ftFor(p.id), f: pFouls(g, p.id) }))
    .sort((a, b) => (b.ft.p ?? -1) - (a.ft.p ?? -1) || b.ft.a - a.ft.a);
  return `<div class="lg-wrap">` +
    `<div class="lg-margin ${m > 0 ? "up" : m < 0 ? "down" : ""}"><b>${m > 0 ? "UP " + m : m < 0 ? "DOWN " + -m : "TIED"}</b><span>${poss} · ${esc(usN)} ${g.us || 0}, ${esc(g.opponent)} ${g.them || 0} · ${esc(periodLabel(g.period || 1))}</span></div>` +
    runBanner(g, "lg-run") +
    `<div class="bv-row">` +
      `<div class="bv-box${give <= 0 ? " warn" : ""}"><span>Fouls to give</span><b>${Math.max(0, give)}</b><em>${give <= 0 ? "Next foul: " + nextFoul(ourTF) : "before they shoot"}</em></div>` +
      `<div class="bv-box tos"><span>Timeouts</span><div><b>${ourTO.full}<small>×60</small> ${ourTO.short}<small>×30</small></b><em>${esc(usN)}</em></div>` +
        `<div><b>${theirTO.full}<small>×60</small> ${theirTO.short}<small>×30</small></b><em>${esc(g.opponent)}</em></div></div>` +
      `<div class="bv-box${theirTF + 1 >= bonusAt() ? " good" : ""}"><span>Their fouls</span><b>${theirTF}</b><em>${nextFoul(theirTF) ? "Next foul: we shoot " + nextFoul(theirTF) : "We shoot on their " + bonusAt() + "th"}</em></div>` +
    `</div>` +
    `<div class="bv-lab">Free throw shooters ${onFloor.length ? "on the floor" : "on the roster"}</div>` +
    `<div class="lg-ft">${pool.slice(0, onFloor.length ? 5 : 6).map(({ p, ft, f }, i) =>
      `<div class="${i === 0 && ft.p != null ? "best" : ""}"><span>${p.num !== "" && p.num != null ? "#" + esc(p.num) : ""}</span><em>${esc(shortName(p.name))}</em>` +
      (ft.p != null ? `<b>${Math.round(ft.p * 100)}%</b>` : `<b class="none">No attempts</b>`) + `<i>${[ft.a ? ft.m + "-" + ft.a : "", f ? f + (f === 1 ? " foul" : " fouls") : ""].filter(Boolean).join(" · ")}</i></div>`).join("")}</div>` +
    `<div class="bv-lab">Arrow</div><div class="lg-arrow">${g.arrow === "us" ? "&larr; Ours" : g.arrow === "them" ? "Theirs &rarr;" : "Not set"}</div>` +
    `</div>`;
}

/* ================================================================
   SHOT LOCATIONS and PLUS/MINUS
   Court in feet: 50 wide, 47 deep, baseline at y = 0, rim at
   (25, 5.25). NFHS three: 19'9" arc, straight to the baseline
   below the rim line.
================================================================ */
const RIM = { x: 25, y: 5.25 }, ARC = 19.75;
function isThree(x, y) {
  return y <= RIM.y ? Math.abs(x - RIM.x) >= ARC : Math.hypot(x - RIM.x, y - RIM.y) >= ARC;
}
function zoneOf(l) {
  if (l.x == null) return null;
  const { x, y } = l;
  const ang = Math.atan2(y - RIM.y, x - RIM.x) * 180 / Math.PI; // 0 = right baseline side, 90 = straight out
  if (l.shot === "3") {
    if (y <= 14) return x < 25 ? "Left corner 3" : "Right corner 3";
    if (ang >= 60 && ang <= 120) return "Top 3";
    return x < 25 ? "Left wing 3" : "Right wing 3";
  }
  if (Math.abs(x - 25) <= 6 && y <= 19) return "Paint";
  if (ang > 120 || (y <= RIM.y && x < 25)) return "Mid left";
  if (ang < 60 || (y <= RIM.y && x >= 25)) return "Mid right";
  return "Mid top";
}
const ZONES = ["Paint", "Mid left", "Mid top", "Mid right", "Left corner 3", "Left wing 3", "Top 3", "Right wing 3", "Right corner 3"];
function zoneStats(shots) {
  const z = {};
  shots.forEach((l) => {
    const k = zoneOf(l);
    if (!k) return;
    const o = (z[k] = z[k] || { m: 0, a: 0 });
    o.a++; if (l.made) o.m++;
  });
  return ZONES.filter((k) => z[k]).map((k) => ({ zone: k, ...z[k] }));
}
function zoneTable(shots) {
  const zs = zoneStats(shots);
  if (!zs.length) return `<p class="muted" style="margin:6px 0 0">No located shots yet.</p>`;
  return `<div class="zones">` + zs.map((z) =>
    `<div class="zrow"><span>${esc(z.zone)}</span><b>${z.m}-${z.a}</b><i>${pct(z.m, z.a)}</i>` +
    `<div class="ztrack"><div style="width:${z.a ? Math.round(100 * z.m / z.a) : 0}%"></div></div></div>`).join("") + `</div>`;
}
/* hottest and coldest zones with at least 3 tries, for timeouts */
function zoneRead(shots) {
  const zs = zoneStats(shots).filter((z) => z.a >= 3);
  if (!zs.length) return "";
  const hot = zs.slice().sort((a, b) => b.m / b.a - a.m / a.a)[0];
  const cold = zs.slice().sort((a, b) => a.m / a.a - b.m / b.a)[0];
  return hot === cold ? `${hot.zone} ${hot.m}-${hot.a}` : `Hot: ${hot.zone} ${hot.m}-${hot.a} · Cold: ${cold.zone} ${cold.m}-${cold.a}`;
}

function courtLines() {
  return `<rect x="0" y="0" width="500" height="470" class="ct-floor"></rect>` +
    `<rect x="190" y="0" width="120" height="190" class="ct-paint"></rect>` +
    `<path d="M190 190 A60 60 0 0 0 310 190" class="ct-line"></path>` +
    `<path d="M52.5 0 L52.5 52.5 A197.5 197.5 0 0 0 447.5 52.5 L447.5 0" class="ct-line"></path>` +
    `<path d="M190 470 A60 60 0 0 1 310 470" class="ct-line"></path>` +
    `<line x1="220" y1="40" x2="280" y2="40" class="ct-line"></line>` +
    `<circle cx="250" cy="52.5" r="7.5" class="ct-rim"></circle>` +
    `<rect x="0" y="0" width="500" height="470" class="ct-edge"></rect>`;
}
function courtSvg(shots, cls) {
  const dots = shots.filter((l) => l.x != null).map((l) => {
    const cx = (l.x * 10).toFixed(1), cy = (l.y * 10).toFixed(1);
    return l.made ? `<circle cx="${cx}" cy="${cy}" r="10" class="sc-made"></circle>`
      : `<circle cx="${cx}" cy="${cy}" r="8.5" class="sc-miss"></circle>`;
  }).join("");
  return `<svg viewBox="0 0 500 470" class="court ${cls || ""}" role="img" aria-label="Shot chart">${courtLines()}${dots}</svg>`;
}
const courtLegend = `<div class="ct-legend"><span><i class="lm"></i>Made</span><span><i class="lx"></i>Missed</span></div>`;

/* ZONES (Adam, 11/29: a zone chart "as an option to view for coaches / players"). The same court, each
   zone shaded by its field goal %, darker = better, with the % and makes/tries written in it. The
   zones are zoneOf()'s nine, drawn as shapes: rays from the rim at 60 and 120 degrees, the arc, the
   paint, and 14 feet up for the corners. */
let zoneSvgN = 0;
const ZONE_AT = { "Paint": [250, 118, 1], "Mid left": [120, 100, 1], "Mid right": [380, 100, 1], "Mid top": [250, 214, 0.86],
  "Left corner 3": [26, 74, 0.68], "Right corner 3": [474, 74, 0.68], "Left wing 3": [62, 268, 0.9], "Right wing 3": [438, 268, 0.9], "Top 3": [250, 356, 1] };
function zoneCourtSvg(shots, cls) {
  const st = {};
  zoneStats(shots).forEach((z) => (st[z.zone] = z));
  const id = "zc" + (++zoneSvgN);
  const ARC_IN = "M52.5 0 L52.5 52.5 A197.5 197.5 0 0 0 447.5 52.5 L447.5 0 Z";
  const sec = { L: "M250 52.5 L-250 918.5 L-1000 918.5 L-1000 -1000 L250 -1000 Z", R: "M250 52.5 L750 918.5 L1500 918.5 L1500 -1000 L250 -1000 Z", T: "M250 52.5 L-250 918.5 L750 918.5 Z",
    L3: "M199.5 140 L-250 918.5 L-1000 918.5 L-1000 140 Z", R3: "M300.5 140 L750 918.5 L1500 918.5 L1500 140 Z", T3: "M199.5 140 L-250 918.5 L750 918.5 L300.5 140 Z",
    LC: "M0 0 H250 V140 H0 Z", RC: "M250 0 H500 V140 H250 Z", P: "M190 0 H310 V190 H190 Z" };
  const parts = [["Mid left", "L", "i"], ["Mid right", "R", "i"], ["Mid top", "T", "i"], ["Left wing 3", "L3", "o"], ["Right wing 3", "R3", "o"], ["Top 3", "T3", "o"],
    ["Left corner 3", "LC", "o"], ["Right corner 3", "RC", "o"], ["Paint", "P", ""]];
  const op = (z) => 0.12 + 0.78 * (z.m / z.a);
  const fills = parts.map(([k, d, clip]) => st[k] ? `<path d="${sec[d]}"${clip ? ` clip-path="url(#${id}${clip})"` : ""} class="zc-fill" fill-opacity="${op(st[k]).toFixed(2)}"></path>` : "").join("");
  const labels = parts.map(([k]) => {
    const z = st[k];
    if (!z) return "";
    const [x, y, f] = ZONE_AT[k];
    const c = op(z) >= 0.5 ? "zc-t on" : "zc-t";
    return `<text x="${x}" y="${y}" class="${c}" font-size="${Math.round(34 * f)}">${Math.round(100 * z.m / z.a)}%</text>` +
      `<text x="${x}" y="${y + Math.round(26 * f)}" class="${c} zc-ma" font-size="${Math.round(22 * f)}">${z.m}/${z.a}</text>`;
  }).join("");
  return `<svg viewBox="0 0 500 470" class="court zcourt ${cls || ""}" role="img" aria-label="Shooting by zone">` +
    `<defs><clipPath id="${id}i"><path clip-rule="evenodd" d="${ARC_IN} ${sec.P}"></path></clipPath>` +
    `<clipPath id="${id}o"><path clip-rule="evenodd" d="M0 0 H500 V470 H0 Z ${ARC_IN}"></path></clipPath></defs>` +
    `<rect x="0" y="0" width="500" height="470" class="ct-floor"></rect>${fills}` +
    `<path d="M190 156.4 L9 470 M310 156.4 L491 470 M0 140 H73 M427 140 H500" class="zc-edge"></path>` +
    courtLines().replace(/<rect[^>]*class="ct-floor"><\/rect>|<rect[^>]*class="ct-paint"><\/rect>/g, "") + labels + `</svg>`;
}
const zoneLegend = `<div class="ct-legend zc-legend"><span>Cold</span><i class="zc-scale"></i><span>Hot</span><span class="zc-note">Shaded by field goal %</span></div>`;
/* one switch for every shot chart on the board, remembered on this phone */
let chartView = lsGet("ab_chartview") === "zones" ? "zones" : "dots";
const chartViewToggle = () => `<div class="toggle cv-toggle"><button data-cv="dots" class="${chartView === "dots" ? "on" : ""}">Shots</button><button data-cv="zones" class="${chartView === "zones" ? "on" : ""}">Zones</button></div>`;
function wireChartView(host, redraw) {
  host.querySelectorAll("[data-cv]").forEach((b) => b.onclick = () => { chartView = b.dataset.cv === "zones" ? "zones" : "dots"; lsSet("ab_chartview", chartView); redraw(); });
}
const chartPic = (shots) => chartView === "zones" ? zoneCourtSvg(shots) + zoneLegend : courtSvg(shots) + courtLegend;

/* full-screen court for placing a shot */
function openCourt(title, side, cb) {
  const host = $("court");
  const prior = shotLog().filter((l) => l.side === side && l.x != null);
  host.innerHTML =
    `<div class="ch-top"><b>${esc(title)}</b><button class="pk-x" id="ct-x">&times;</button></div>` +
    `<p class="ct-hint">Tap where the shot was taken. The arc decides 2 or 3.</p>` +
    `<div class="ct-wrap">${courtSvg(prior, "dark tap")}</div>`;
  host.hidden = false;
  document.body.classList.add("noscroll");
  const svg = host.querySelector("svg");
  let tapped = false; // one shot per court: a double tap doesn't record it twice
  svg.addEventListener("click", (e) => {
    if (tapped) return;
    tapped = true;
    const r = svg.getBoundingClientRect();
    const x = Math.max(0, Math.min(50, ((e.clientX - r.left) / r.width) * 50));
    const y = Math.max(0, Math.min(47, ((e.clientY - r.top) / r.height) * 47));
    const dot = document.createElementNS("http://www.w3.org/2000/svg", "circle");
    dot.setAttribute("cx", x * 10); dot.setAttribute("cy", y * 10); dot.setAttribute("r", 14); dot.setAttribute("class", "sc-tap");
    svg.appendChild(dot);
    setTimeout(() => { host.hidden = true; if ($("benchview").hidden && !csMode) document.body.classList.remove("noscroll"); cb(+x.toFixed(1), +y.toFixed(1)); }, 160);
  });
  $("ct-x").onclick = () => { host.hidden = true; if ($("benchview").hidden && !csMode) document.body.classList.remove("noscroll"); };
}
const shotLocOn = () => S.game && S.game.shotLoc !== false;
/* a located field goal: court first, then (for us) the player */
function locatedShot(side, made, pid, opts) {
  openCourt(made ? "Made shot" : "Missed shot", side, (x, y) => {
    const k = isThree(x, y) ? "3" : "2";
    const go = (p, o) => recordShot(side, k, made, p, { x, y }, null, o || opts);
    if (side === "us" && !pid && !(opts && (opts.check || opts.team))) choosePlayer(shotLabel(k, made), go); // "Team, no name" was already picked: don't ask again
    else if (side === "them") chooseOppNum(shotLabel(k, made), (n) => recordShot("them", k, made, null, { x, y }, n));
    else go(pid || null);
  });
}

/* plus/minus from the ordered sub + shot log */
function plusMinus(docs, periods) {
  const log = docs.slice().sort((a, b) => a.ts - b.ts);
  const on = new Set(), players = {}, units = {};
  log.forEach((e) => {
    if (e.kind === "sub") { if (e.on) on.add(e.pid); else on.delete(e.pid); return; }
    if (e.kind !== "shot" || !e.made || !on.size) return;
    if (periods && !periods.includes(e.period || 1)) return; // who's on still comes from every sub before it
    const v = (SHOT_PTS[e.shot] || 0) * (e.side === "us" ? 1 : -1);
    on.forEach((pid) => (players[pid] = (players[pid] || 0) + v));
    const k = [...on].sort().join("|");
    units[k] = (units[k] || 0) + v;
  });
  return { players, units };
}
const fmtPM = (n) => (n == null ? "" : n > 0 ? "+" + n : n < 0 ? "−" + -n : "0");
const pmCls = (n) => (n > 0 ? "pm-up" : n < 0 ? "pm-down" : "");

/* every game's log, for season and profile charts (finished games cached) */
const lineupCache = {}, lineupFlying = {};
async function lineupsFor(games) {
  const out = {};
  await Promise.all(games.map(async (g) => {
    if (g.id === S.gameId && S.lineup.length) { out[g.id] = S.lineup; return; }
    // a final game's log only changes after a Reopen, and finalizing again stamps a new finalAt
    // (or a late play from a phone that had no signal at the buzzer, which moves the score)
    const sig = g.status === "final" ? "final:" + (g.finalAt || 0) + ":" + (g.us || 0) + "-" + (g.them || 0) : "live";
    const c = lineupCache[g.id];
    const ttl = sig === "live" ? 30000 : Date.now() < (g.finalAt || 0) + 86400000 + 600000 ? 600000 : Infinity;
    if (c && c.sig === sig && Date.now() - c.at < ttl) { out[g.id] = c.docs; return; }
    // The Season page draws several cards at once and each one asks for the logs. One read of a game
    // serves all of them (12/23/26: three cards asking at the same moment used to read each game three times).
    const key = S.teamId + "|" + g.id + "|" + sig;
    if (!lineupFlying[key]) {
      lineupFlying[key] = db.collection("teams/" + S.teamId + "/games/" + g.id + "/lineup").orderBy("ts").get().catch(() => null).then((qs) => {
        delete lineupFlying[key];
        if (!qs && !c) return [];   // the read failed and there is nothing older: empty this once, asked again next time (never kept)
        const docs = qs ? cleanAll(qs, cleanLineup) : c.docs;
        lineupCache[g.id] = { sig, at: Date.now(), docs };
        return docs;
      });
    }
    out[g.id] = await lineupFlying[key];
  }));
  return out;
}

/* board: shot chart card */
let chartSide = "us";
/* the game, one quarter or one half (Adam, 11/28: "should be able to make it see everything in 1st q,
   2nd q, 1st half, 3 q, 4 q, 2nd half"); since 11/29 the same choice as the box score and the board */
function renderChartCard() {
  const host = $("chartcard");
  const shots = shotLog().filter((l) => l.x != null);
  host.hidden = !shots.length;
  if (!shots.length) return;
  const g = S.game;
  const opts = boardPerOpts(), cur = opts.find(([v]) => v === S.boardPeriod) || opts[0];
  const mine = shots.filter((l) => l.side === chartSide && inBoardPer(l, cur[0]));
  const made = mine.filter((l) => l.made).length, threes = mine.filter((l) => l.shot === "3"), m3 = threes.filter((l) => l.made).length;
  const line = mine.length ? `FG ${made}-${mine.length} (${pct(made, mine.length)})` + (threes.length ? ` · 3PT ${m3}-${threes.length} (${pct(m3, threes.length)})` : "") : "";
  host.innerHTML =
    `<div class="row" style="align-items:flex-start"><h2 style="flex:1">Shot chart</h2><div class="toggle">` +
    `<button data-cs="us" class="${chartSide === "us" ? "on" : ""}">${esc((S.team.name || "Us").replace(/^.*\s(\S+)$/, "$1"))}</button>` +
    `<button data-cs="them" class="${chartSide === "them" ? "on" : ""}">${esc(g.opponent)}</button></div></div>` +
    `<div class="chiprow chart-per">` + opts.map(([v, lb]) => `<button class="chip${v === cur[0] ? " on" : ""}" data-cper="${v}">${esc(lb)}</button>`).join("") + `</div>` +
    `<div class="row cv-row"><p class="muted" style="margin:0;flex:1">${esc(line)}</p>${chartViewToggle()}</div>` +
    `<div class="chartgrid"><div>${chartPic(mine)}</div><div>${mine.length ? zoneTable(mine) : `<p class="muted" style="margin:6px 0 0">No shots in ${esc(cur[1] === "Game" ? "this game" : cur[1])}.</p>`}</div></div>`;
  host.querySelectorAll("[data-cs]").forEach((b) => b.onclick = () => { chartSide = b.dataset.cs; renderChartCard(); });
  host.querySelectorAll("[data-cper]").forEach((b) => b.onclick = () => setBoardPeriod(perVal(b.dataset.cper)));
  wireChartView(host, renderChartCard);
}

/* GAME FLOW (Adam, 11/29: a run graph "as an option to view for coaches / players"). The margin after
   every made shot. Each quarter gets the same width; inside a quarter a basket sits by the time it was
   tapped (the quarter runs from its first tap, or the scorer's "next quarter" tap, to the next one). */
const FLOW_KINDS = { shot: 1, stat: 1, foul: 1, timeout: 1, period: 1 };
function flowData(docs) {
  const log = (docs || []).filter((l) => FLOW_KINDS[l.kind] && typeof l.ts === "number").slice().sort((a, b) => a.ts - b.ts);
  const made = log.filter((l) => l.kind === "shot" && l.made && SHOT_PTS[l.shot] && (l.side === "us" || l.side === "them"));
  if (!made.length) return null;
  const perOf = (l) => Math.max(1, Math.round(Number(l.period) || 1));
  const nP = Math.max(...log.map(perOf));
  const win = [];
  for (let p = 1; p <= nP; p++) {
    const mark = log.find((l) => l.kind === "period" && perOf(l) === p);
    const plays = log.filter((l) => l.kind !== "period" && perOf(l) === p);
    const start = mark ? mark.ts : plays.length ? plays[0].ts : null;
    win.push({ p, start, last: plays.length ? plays[plays.length - 1].ts : start });
  }
  win.forEach((w, i) => { const nx = win[i + 1]; w.end = nx && nx.start != null ? nx.start : w.last; });
  const xOf = (l) => {
    const w = win[perOf(l) - 1];
    const span = w.end - w.start;
    const f = w.start == null || !(span > 0) ? 0.5 : Math.min(1, Math.max(0, (l.ts - w.start) / span));
    return (perOf(l) - 1 + f) / nP;
  };
  let us = 0, them = 0, prevLead = 0, leadChanges = 0, ties = 0, run = { side: null, pts: 0 };
  const best = { us: { pts: 0, p: 0 }, them: { pts: 0, p: 0 } }, big = { us: { m: 0, p: 0 }, them: { m: 0, p: 0 } };
  const steps = [{ x: 0, m: 0, us: 0, them: 0, p: 1 }];
  made.forEach((l) => {
    const v = SHOT_PTS[l.shot];
    if (l.side === "us") us += v; else them += v;
    const m = us - them, p = perOf(l);
    steps.push({ x: Math.max(steps[steps.length - 1].x, xOf(l)), m, us, them, p, side: l.side });
    if (run.side === l.side) run.pts += v; else run = { side: l.side, pts: v };
    if (run.pts > best[l.side].pts) best[l.side] = { pts: run.pts, p };
    if (m > big.us.m) big.us = { m, p };
    if (-m > big.them.m) big.them = { m: -m, p };
    // every basket moves the margin, so a 0 here is a new tie; a lead change is + to - or - to +,
    // a tie in between still counts once (prevLead is the last team that led)
    const lead = Math.sign(m);
    if (lead === 0 && prevLead !== 0) ties++;
    if (lead !== 0) { if (prevLead !== 0 && lead !== prevLead) leadChanges++; prevLead = lead; }
  });
  return { steps, nP, us, them, leadChanges, ties, best, big };
}
function renderFlowCard() {
  const host = $("flowcard");
  if (!host) return;
  const g = S.game, F = flowData(S.lineup);
  host.hidden = !F || !g;
  if (host.hidden) return;
  const usN = (S.team.name || "Us").replace(/^.*\s(\S+)$/, "$1"), them = g.opponent || "Them";
  const M = Math.max(5, F.big.us.m, F.big.them.m), H = 100, mid = H / 2, sy = (m) => (mid - (m / M) * (mid - 6)).toFixed(2);
  let d = `M0 ${sy(0)}`;
  F.steps.slice(1).forEach((st) => { d += ` H${(st.x * 1000).toFixed(1)} V${sy(st.m)}`; });
  d += " H1000";
  const area = d + ` V${sy(0)} H0 Z`;
  const quarters = Array.from({ length: F.nP }, (_, i) => i);
  const live = g.status !== "final";
  const fmtLead = (m) => m > 0 ? `${esc(usN)} by ${m}` : m < 0 ? `${esc(them)} by ${-m}` : "Tied";
  const scoreLine = (st) => `${esc(usN)} ${st.us}, ${esc(them)} ${st.them}`;
  const last = F.steps[F.steps.length - 1];
  const restText = `${live ? "Now" : "Final"}: ${scoreLine(last)}`;
  const tile = (lab, val, sub) => `<div><span>${lab}</span><b>${val}</b>${sub ? `<em>${sub}</em>` : ""}</div>`;
  host.innerHTML =
    `<h2>Game flow</h2><p class="muted" style="margin:-4px 0 10px">The score margin after every basket. Above the line, ${esc(usN)} lead.</p>` +
    `<div class="fl-read" aria-live="polite">${restText}</div>` +
    `<div class="fl-wrap"><div class="fl-y"><b>+${M}</b><b>Tied</b><b>&minus;${M}</b></div>` +
      `<div class="fl-plot"><svg viewBox="0 0 1000 ${H}" preserveAspectRatio="none" role="img" aria-label="Game flow: ${esc(restText)}">` +
        `<defs><clipPath id="fl-up"><rect x="0" y="0" width="1000" height="${sy(0)}"></rect></clipPath><clipPath id="fl-dn"><rect x="0" y="${sy(0)}" width="1000" height="${H}"></rect></clipPath></defs>` +
        quarters.slice(1).map((i) => `<line x1="${(i * 1000 / F.nP).toFixed(1)}" x2="${(i * 1000 / F.nP).toFixed(1)}" y1="0" y2="${H}" class="fl-q"></line>`).join("") +
        `<line x1="0" x2="1000" y1="${sy(0)}" y2="${sy(0)}" class="fl-zero"></line>` +
        `<path d="${area}" class="fl-a-up" clip-path="url(#fl-up)"></path><path d="${area}" class="fl-a-dn" clip-path="url(#fl-dn)"></path>` +
        `<path d="${d}" class="fl-l-up" clip-path="url(#fl-up)"></path><path d="${d}" class="fl-l-dn" clip-path="url(#fl-dn)"></path>` +
      `</svg><span class="fl-name up">${esc(usN)}</span><span class="fl-name dn">${esc(them)}</span><i class="fl-guide" hidden></i></div></div>` +
    `<div class="fl-x">${quarters.map((i) => `<span style="left:${((i + 0.5) * 100 / F.nP).toFixed(2)}%">${esc(periodLabel(i + 1))}</span>`).join("")}</div>` +
    `<div class="fl-tiles">` +
      tile("Biggest lead", F.big.us.m ? `+${F.big.us.m}` : "None", F.big.us.m ? esc(usN) + " in " + esc(periodLabel(F.big.us.p)) : "") +
      tile(`${esc(them)} biggest lead`, F.big.them.m ? `+${F.big.them.m}` : "None", F.big.them.m ? "in " + esc(periodLabel(F.big.them.p)) : "never led") +
      tile("Best run", F.best.us.pts ? `${F.best.us.pts}-0` : "None", F.best.us.pts ? esc(usN) + " in " + esc(periodLabel(F.best.us.p)) : "") +
      tile(`${esc(them)} best run`, F.best.them.pts ? `${F.best.them.pts}-0` : "None", F.best.them.pts ? "in " + esc(periodLabel(F.best.them.p)) : "") +
      tile("Lead changes", F.leadChanges, "") + tile("Times tied", F.ties, "") +
    `</div>`;
  // touch or hover: the score at that point
  const plot = host.querySelector(".fl-plot"), read = host.querySelector(".fl-read"), guide = host.querySelector(".fl-guide");
  const at = (e) => {
    const r = plot.getBoundingClientRect();
    const f = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    let st = F.steps[0];
    F.steps.forEach((x) => { if (x.x <= f) st = x; });
    const p = Math.min(F.nP, Math.floor(f * F.nP) + 1);
    read.innerHTML = `<b>${esc(periodLabel(p))}</b> · ${scoreLine(st)} · ${fmtLead(st.m)}`;
    guide.hidden = false; guide.style.left = (f * 100).toFixed(2) + "%";
  };
  const rest = () => { read.textContent = restText; guide.hidden = true; };
  plot.onpointerdown = at; plot.onpointermove = (e) => { if (e.pointerType === "mouse" || e.buttons) at(e); };
  plot.onpointerleave = rest; plot.onpointerup = (e) => { if (e.pointerType !== "mouse") setTimeout(rest, 1800); };
}

/* profile: season shot chart + plus/minus */
async function renderPlayerShots(pid, games) {
  const card = $("pshotcard");
  const logs = await lineupsFor(games);
  if (S.playerId !== pid) return;
  let pm = 0, pmGames = 0;
  const shots = [];
  Object.values(logs).forEach((docs) => {
    const r = plusMinus(docs).players;
    if (r[pid] != null) { pm += r[pid]; pmGames++; }
    docs.forEach((l) => { if (l.kind === "shot" && l.side === "us" && l.pid === pid) shots.push(l); });
  });
  const s = shooting(shots);
  const located = shots.filter((l) => l.x != null);
  card.hidden = !(shots.length || pmGames);
  if (card.hidden) return;
  const host = $("pshot");
  const draw = () => {
    host.innerHTML =
      `<div class="pstrip">` +
        (pmGames ? `<div><b class="${pmCls(pm)}">${fmtPM(pm)}</b><span>Plus/minus · ${pmGames} ${pmGames === 1 ? "game" : "games"}</span></div>` : "") +
        (shots.length ? `<div><b>${s.pts}</b><span>Points</span></div><div><b>${s.fgm}-${s.fga}</b><span>FG ${pct(s.fgm, s.fga)}</span></div>` +
          `<div><b>${s.fg3m}-${s.fg3a}</b><span>3PT ${pct(s.fg3m, s.fg3a)}</span></div><div><b>${s.ftm}-${s.fta}</b><span>FT ${pct(s.ftm, s.fta)}</span></div>` : "") +
      `</div>` +
      (located.length ? `<div class="row cv-row"><div style="flex:1"></div>${chartViewToggle()}</div>` +
        `<div class="chartgrid"><div>${chartPic(located)}</div><div>${zoneTable(located)}</div></div>` : "");
    wireChartView(host, draw);
  };
  draw();
}

/* season: shot charts + plus/minus leaderboard */
let seasonChartSide = "us";
async function renderSeasonShots(games) {
  const logs = await lineupsFor(games);
  const pm = {}, pmG = {};
  const shots = [];
  Object.values(logs).forEach((docs) => {
    const r = plusMinus(docs).players;
    Object.entries(r).forEach(([pid, v]) => { pm[pid] = (pm[pid] || 0) + v; pmG[pid] = (pmG[pid] || 0) + 1; });
    docs.forEach((l) => { if (l.kind === "shot" && l.x != null) shots.push(l); });
  });
  const sc = $("sshotcard");
  sc.hidden = !shots.length;
  if (shots.length) {
    const draw = () => {
      const mine = shots.filter((l) => l.side === seasonChartSide);
      sc.innerHTML =
        `<div class="row" style="align-items:flex-start"><h2 style="flex:1">Season shot chart</h2><div class="toggle">` +
        `<button data-ss="us" class="${seasonChartSide === "us" ? "on" : ""}">Us</button><button data-ss="them" class="${seasonChartSide === "them" ? "on" : ""}">Opponents</button></div></div>` +
        `<div class="row cv-row"><div style="flex:1"></div>${chartViewToggle()}</div>` +
        `<div class="chartgrid"><div>${chartPic(mine)}</div><div>${zoneTable(mine)}</div></div>`;
      sc.querySelectorAll("[data-ss]").forEach((b) => b.onclick = () => { seasonChartSide = b.dataset.ss; draw(); });
      wireChartView(sc, draw);
    };
    draw();
  }
  const pc = $("pmcard");
  const rows = Object.keys(pm).map((pid) => ({ pid, v: pm[pid], g: pmG[pid] })).sort((a, b) => b.v - a.v);
  pc.hidden = !rows.length;
  if (rows.length) {
    pc.innerHTML = `<h2>Plus/minus</h2><p class="muted" style="margin:-4px 0 10px">Score difference while each player was on the floor, from the sub log.</p>` +
      `<div class="pmlist">` + rows.map((r) =>
        `<div class="nm-link" data-pp="${r.pid}"><em>${playerNum(r.pid) != null ? "#" + esc(playerNum(r.pid)) + " " : ""}${esc(playerName(r.pid))}</em>` +
        `<b class="${pmCls(r.v)}">${fmtPM(r.v)}</b><i>${r.g} ${r.g === 1 ? "game" : "games"}</i></div>`).join("") + `</div>`;
    wireProfileLinks(pc);
  }
}

/* ================================================================
   JOBS (three-device mode) and OPPONENT SCORING BY NUMBER
================================================================ */
const JOBS = {
  hustle: { label: "Hustle", desc: "Tap hustle plays and subs. The full-screen picker, nothing else.", tabs: ["tally", "minutes", "board"], secs: [] },
  scoring: { label: "Scoring", desc: "The scorer screen: shots, assists, rebounds, turnovers, score and fouls for both teams, two taps each.", tabs: ["scorer", "log", "bench", "board"], secs: ["score", "tfouls", "ourfouls", "theirfouls"] },
  bench: { label: "Bench", desc: "Head coach screen: big view, timeouts, arrow, timeout and halftime sheets.", tabs: ["bench", "log", "minutes", "board"], secs: ["sheets", "tfouls", "timeouts", "arrow", "scoreread"] },
  all: { label: "Everything", desc: "Every control on one phone.", tabs: ["scorer", "tally", "bench", "log", "minutes", "board"], secs: null }
};
const myJob = () => (S.share ? "all" : lsGet("ab_job") || "all");
function chooseJob(force) {
  if (S.share) return;
  if (!force && lsGet("ab_job")) return;
  modal("What's your job tonight?",
    `<div class="jobpick">` + Object.entries(JOBS).map(([k, j]) =>
      `<button class="jobbtn${myJob() === k && lsGet("ab_job") ? " on" : ""}" data-job="${k}"><b>${j.label}</b><span>${esc(j.desc)}</span></button>`).join("") +
    `</div><p class="muted" style="margin:10px 0 0">Each phone keeps its own job. Change it anytime from the bar under the score.</p>`, []);
  document.querySelectorAll("[data-job]").forEach((b) => b.onclick = () => {
    lsSet("ab_job", b.dataset.job);
    $("modalmask").hidden = true;
    applyJob();
    heartbeat();
  });
}
function applyJob() {
  const job = JOBS[myJob()] || JOBS.all;
  document.querySelectorAll(".subtab").forEach((b) => (b.hidden = !job.tabs.includes(b.dataset.gtab)));
  if (!job.tabs.includes(S.gtab)) setGtab(job.tabs[0]);
  else renderGame();
}

/* who is working this game, refreshed every minute while it's live */
let hbTimer = null;
let myName = null;
/* one id per phone/browser, so two devices signed in with the same account (the coach's login on
   the hustle iPad and on the scoring phone) are two people on the crew line, not one */
function deviceId() {
  let d = lsGet("ab_dev");
  if (!d) { d = "d" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4); lsSet("ab_dev", d); }
  return d;
}
const crewIsMe = (key, d) => key === deviceId() || (!(d && d.uid) && S.user && key === S.user.uid); // second half: entries written before device ids
let hbAt = 0; // when this phone last told the crew it is here
async function heartbeat() {
  const g = S.game;
  if (!g || S.share || g.status === "final" || !S.user) return;
  if (typeof document !== "undefined" && document.visibilityState === "hidden") return; // a phone in a pocket is not working the game
  hbAt = Date.now();
  if (myName == null) {
    const m = await db.doc("teams/" + S.teamId + "/members/" + S.user.uid).get().catch(() => null);
    myName = (m && m.exists && m.data().name) || (S.user.email ? S.user.email.split("@")[0] : "Scorer");
    if (/@/.test(myName)) myName = myName.split("@")[0];
  }
  db.doc("teams/" + S.teamId + "/games/" + S.gameId + "/private/crew").set({ devices: { [deviceId()]: { job: myJob(), name: strOf(myName, 30), at: Date.now(), uid: S.user.uid, away: false } } }, { merge: true }).catch(() => {});
}
/* this phone left the game screen: it isn't tapping, so the crew shouldn't wait on it (a Hustle phone
   stops owning our rebounds at once). Opening the game again clears it (heartbeat). */
function crewAway() {
  if (!S.game || !S.gameId || S.share || !S.user || DEMO_MODE || S.game.status === "final") return;
  db.doc("teams/" + S.teamId + "/games/" + S.gameId + "/private/crew").set({ devices: { [deviceId()]: { away: true, uid: S.user.uid } } }, { merge: true }).catch(() => {});
}
/* the crew line goes stale after 3 minutes, so a phone that is being used says so more often than
   the one minute timer: on every tap that records something (at most every 20 seconds) and the
   moment its screen comes back on */
function heartbeatSoon() { if (S.game && S.game.status !== "final" && Date.now() - hbAt > 20000) heartbeat(); }
if (typeof document !== "undefined" && document.addEventListener) document.addEventListener("visibilitychange", () => {
  // (a screen that turns off is NOT "away": a Hustle phone between plays keeps our rebounds; only
  // leaving the game screen gives them up, see leaveGame)
  if (document.visibilityState === "visible") { if (S.game && !S.share && S.game.status !== "final") heartbeat(); keepAwake(); }
});

/* a new version shipped while the app was open (Adam, 12/11: "its still showing the old pic"): a phone
   keeps the board in memory for days, so each time it comes back to the screen (and every 10 minutes
   while it's up) it asks the server which version is current. Newer: it reloads right away, unless a live
   game is on the scorer screen, a box is being typed in or a menu is open; then a bar says to tap when
   ready, so nothing is pulled out from under the scorer. */
const APP_SRC = (() => { const sc = document.querySelector('script[src*="js/app.js"]'); return sc ? new URL(sc.getAttribute("src"), location.href) : null; })();
const RUNNING_V = APP_SRC ? APP_SRC.searchParams.get("v") || "" : "";
let verAt = 0;
async function checkVersion() {
  if (DEMO_MODE || !RUNNING_V || !APP_SRC || document.visibilityState !== "visible" || Date.now() - verAt < 60000) return;
  verAt = Date.now();
  try {
    const r = await fetch(new URL("../index.html", APP_SRC).href, { cache: "no-store" });
    if (!r.ok) return;
    const m = /js\/app\.js\?v=(\d+)/.exec(await r.text());
    if (!m || Number(m[1]) <= Number(RUNNING_V)) return;
    const live = S.game && !S.share && S.game.status !== "final" && !$("view-game").hidden;
    const busy = live || document.querySelector("input:focus, textarea:focus, select:focus") || ($("chooser") && !$("chooser").hidden) || ($("modalmask") && !$("modalmask").hidden);
    if (!busy) { location.reload(); return; }
    if ($("updbar")) return;
    const bar = el("button", "updbar", "New version ready. Tap to update");
    bar.id = "updbar";
    bar.onclick = () => location.reload();
    document.body.appendChild(bar);
  } catch (e) { /* offline: try again next time */ }
}
if (typeof document !== "undefined" && document.addEventListener) {
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") checkVersion(); });
  setInterval(checkVersion, 10 * 60 * 1000);
}

/* keep the screen on while a live game is open, so a manager's phone doesn't lock between plays.
   Not every browser has it; where it's missing nothing changes. */
let wakeLock = null;
async function keepAwake() {
  try {
    const live = S.game && !S.share && S.game.status !== "final" && !$("view-game").hidden;
    if (!live) { if (wakeLock) { const w = wakeLock; wakeLock = null; await w.release(); } return; }
    if (wakeLock || !navigator.wakeLock || document.visibilityState !== "visible") return;
    wakeLock = await navigator.wakeLock.request("screen");
    wakeLock.addEventListener("release", () => { wakeLock = null; });
  } catch (e) { wakeLock = null; }
}
function startHeartbeat() {
  clearInterval(hbTimer);
  heartbeat();
  hbTimer = setInterval(heartbeat, 60000);
}
function renderJobBar() {
  const host = $("jobbar");
  const g = S.game;
  if (!g || S.share || g.status === "final") { host.hidden = true; return; }
  host.hidden = false;
  const live = Object.entries((S.gpriv.crew && S.gpriv.crew.devices) || {}).filter(([, d]) => d && !d.away && typeof d.at === "number" && Date.now() - d.at < 3 * 60000);
  const covered = (k) => live.filter(([, d]) => d.job === k || d.job === "all");
  host.innerHTML =
    `<button class="jb-me" id="jb-me">Your job: <b>${esc((JOBS[myJob()] || JOBS.all).label)}</b> · change</button>` +
    `<div class="jb-crew">` + ["hustle", "scoring", "bench"].map((k) => {
      const who = covered(k).map(([key, d]) => (crewIsMe(key, d) ? "you" : d.name));
      if (!who.length && k === "hustle") {
        // a Hustle phone in a dead spot still owns our rebounds for 20 minutes (box.js hustleCrew): say it's quiet, not gone
        const q = Object.entries((S.gpriv.crew && S.gpriv.crew.devices) || {}).filter(([key, d]) => d && !crewIsMe(key, d) && !d.away && d.job === "hustle" && typeof d.at === "number" && Date.now() - d.at < 20 * 60000);
        if (q.length) return `<span class="quiet">Hustle: ${esc(q.map(([, d]) => strOf(d.name, 30) || "?").join(", "))}, quiet ${Math.max(3, Math.round((Date.now() - Math.max(...q.map(([, d]) => d.at))) / 60000))} min</span>`;
      }
      return `<span class="${who.length ? "ok" : "open"}">${JOBS[k].label}: ${who.length ? esc(who.join(", ")) : "nobody"}</span>`;
    }).join("") + `</div>`;
  $("jb-me").onclick = () => chooseJob(true);
}

/* opponent number pad after one of their shots */
function oppKnownNums() {
  const g = S.game;
  const nums = new Set(Object.keys(g.ofouls || {}).filter((k) => k !== "unk"));
  shotLog().forEach((l) => { if (l.side === "them" && l.onum) nums.add(l.onum); });
  return [...nums].sort((a, b) => +a - +b);
}
const oppNumsOn = () => S.game && S.game.oppNums !== false;
function chooseOppNum(title, cb, opts) {
  opts = opts || {};
  // their foul can be a charge: the pad's Charge button, tapped before the number (box.js afterCharge)
  if (!oppNumsOn()) { if (opts.charge) chooseButtons(title, "", [["Foul", "f"], ["Charge (offensive foul)", "c"]], (v) => cb(null, { charge: v === "c" })); else cb(null); return; }
  const host = $("chooser");
  let charge = false;
  // numbers seen this game plus everyone on their saved roster, each with a last name when we have one
  // the Daily Double pair first: the 10 Pack adds up their points, so their baskets need a number
  const dd = (S.game.dd && S.game.dd.nums) || [];
  const known = [...new Set([...oppKnownNums(), ...Object.keys(S.oppRoster || {})])].filter((n) => !dd.includes(n)).sort((a, b) => +a - +b || a.localeCompare(b));
  const numBtn = (n) => `<button class="ch-p big" data-on="${esc(n)}"><span>${esc(n)}</span>${oppLast(n) ? `<em class="ch-on">${esc(oppLast(n))}</em>` : ""}</button>`;
  host.innerHTML =
    `<div class="ch-top"><b>${esc(title)}</b><button class="pk-x" id="ch-x">&times;</button></div>` +
    (opts.charge ? `<button class="ch-charge" id="ch-chg" aria-pressed="false"><b>Charge</b><span>Tap first if it was a charge, then their number</span></button>` : "") +
    (dd.length ? `<div class="ch-lab">${esc(ddName(S.game))}</div><div class="ch-grid nums dd">${dd.map(numBtn).join("")}</div>` : "") +
    `<div class="ch-lab">${dd.length ? "Everyone else" : "Their number"}</div>` +
    (known.length ? `<div class="ch-grid nums">${known.map(numBtn).join("")}</div>` : "") +
    `<div class="ch-lab">${known.length ? "Someone new" : "Type it"}</div>` +
    `<div class="ch-pad"><input id="ch-num" inputmode="numeric" maxlength="2" placeholder="#"><button class="btn" id="ch-ok">Save</button></div>` +
    `<button class="ch-team" data-on="">Didn't see the number</button>`;
  host.hidden = false;
  const done = (v) => { host.hidden = true; cb(v || null, { charge }); };
  host.querySelectorAll("[data-on]").forEach((b) => b.onclick = () => done(b.dataset.on));
  if (opts.charge) $("ch-chg").onclick = () => {
    charge = !charge;
    const b = $("ch-chg");
    b.classList.toggle("on", charge); b.setAttribute("aria-pressed", charge ? "true" : "false");
    b.querySelector("span").textContent = charge ? "Charge: now tap their number" : "Tap first if it was a charge, then their number";
  };
  $("ch-ok").onclick = () => {
    const v = $("ch-num").value.trim();
    if (!/^\d{1,2}$/.test(v)) { toast("Type their jersey number"); return; }
    done(v);
  };
  $("ch-x").onclick = () => { host.hidden = true; };   // X cancels: nothing is recorded
  if (!known.length && !dd.length) setTimeout(() => $("ch-num").focus(), 60);
}
/* their scorers: number -> {pts, fgm, fga, ...} */
function oppScorers(list) {
  const by = {};
  shotLog(list).filter((l) => l.side === "them" && l.onum).forEach((l) => (by[l.onum] = by[l.onum] || []).push(l));
  return Object.entries(by).map(([n, l]) => ({ n, s: shooting(l) })).sort((a, b) => b.s.pts - a.s.pts);
}
function oppScorerChips(list, cls) {
  const rows = oppScorers(list).filter((r) => r.s.pts > 0);
  if (!rows.length) return "";
  const fouls = (S.game && S.game.ofouls) || {};
  return `<div class="${cls}">` + rows.slice(0, 6).map((r) =>
    `<span><b>${esc(oppTag(r.n))}</b> ${r.s.pts} ${r.s.pts === 1 ? "pt" : "pts"}${r.s.fg3m ? ` · ${r.s.fg3m} three${r.s.fg3m > 1 ? "s" : ""}` : ""}${fouls[r.n] ? ` · ${fouls[r.n]} ${fouls[r.n] === 1 ? "foul" : "fouls"}` : ""}</span>`).join("") + `</div>`;
}
