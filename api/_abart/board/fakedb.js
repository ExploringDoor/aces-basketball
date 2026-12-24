/* Demo mode (?demo=1): the whole app runs against an in-memory copy of Firestore and a fake
   signed-in coach, seeded from demo/westbrook.json (the public Westbrook Hawks team) plus a
   live game built from the first half of the Lincoln game. Nothing is written anywhere.
   Loads before app.js; app.js swaps auth/db/FieldValue for these when window.AB_DEMO is set. */
(function () {
  if (!/[?&]demo=1/.test(location.search)) return;
  window.AB_DEMO = true;
  // inside another site at /attitude/ (Hoops Room), "home" is that site
  const HOME = /^\/attitude(\/|$)/.test(location.pathname) ? "/" : "https://hoopsroom.com/";
  window.AB_DEMO_LS = { ab_team: "demo", ab_job: "all", ab_gtab: "scorer" };
  const store = new Map();           // doc path -> plain data
  const listeners = new Set();       // {kind, path, cb, q}
  const clone = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));
  const newId = () => Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6);
  const parent = (p) => p.slice(0, p.lastIndexOf("/"));
  const isFv = (v) => v && typeof v === "object" && v.__fv;
  function setPath(o, k, v) {
    const parts = k.split("."); let cur = o;
    for (let i = 0; i < parts.length - 1; i++) { if (!cur[parts[i]] || typeof cur[parts[i]] !== "object") cur[parts[i]] = {}; cur = cur[parts[i]]; }
    const last = parts[parts.length - 1];
    if (isFv(v)) {
      if (v.__fv === "inc") cur[last] = (cur[last] || 0) + v.n;
      else if (v.__fv === "au") { const a = Array.isArray(cur[last]) ? cur[last] : []; v.v.forEach((x) => { if (!a.some((y) => JSON.stringify(y) === JSON.stringify(x))) a.push(clone(x)); }); cur[last] = a; }
      else if (v.__fv === "del") delete cur[last];
    } else cur[last] = clone(v);
  }
  function deepMerge(dst, src) { Object.entries(src).forEach(([k, v]) => { if (isFv(v)) setPath(dst, k, v); else if (v && typeof v === "object" && !Array.isArray(v) && dst[k] && typeof dst[k] === "object" && !Array.isArray(dst[k])) deepMerge(dst[k], v); else dst[k] = clone(v); }); }
  function stripFv(data) { const o = {}; Object.entries(data).forEach(([k, v]) => { if (isFv(v)) setPath(o, k, v); else o[k] = clone(v); }); return o; }
  function notify(path) {
    const col = parent(path);
    queueMicrotask(() => listeners.forEach((l) => { try { if (l.kind === "doc" && l.path === path) l.cb(docSnap(path)); else if (l.kind === "col" && l.path === col) l.cb(querySnap(l.q)); } catch (e) { console.error(e); } }));
  }
  const docSnap = (path) => ({ id: path.split("/").pop(), exists: store.has(path), data: () => clone(store.get(path)), ref: docRef(path) });
  function querySnap(q) {
    let rows = [];
    store.forEach((data, p) => { if (parent(p) === q.path) rows.push({ p, data }); });
    q.filters.forEach((f) => { rows = rows.filter((r) => { const v = r.data[f.field]; return f.op === "==" ? v === f.val : f.op === "!=" ? v !== f.val : f.op === ">=" ? v >= f.val : f.op === "<=" ? v <= f.val : f.op === ">" ? v > f.val : f.op === "<" ? v < f.val : f.op === "in" ? (f.val || []).includes(v) : true; }); });
    q.order.forEach((o) => rows.sort((a, b) => { const x = a.data[o.field], y = b.data[o.field]; if (x === y) return 0; if (x === undefined) return 1; if (y === undefined) return -1; return (x < y ? -1 : 1) * (o.dir === "desc" ? -1 : 1); }));
    if (q.lim) rows = rows.slice(0, q.lim);
    const docs = rows.map((r) => docSnap(r.p));
    return { docs, empty: !docs.length, size: docs.length, forEach: (f) => docs.forEach(f) };
  }
  function docRef(path) {
    return {
      id: path.split("/").pop(), path,
      get: () => Promise.resolve(docSnap(path)),
      set: (data, opts) => { if (opts && opts.merge && store.has(path)) { const cur = store.get(path); deepMerge(cur, data); } else store.set(path, stripFv(data)); notify(path); return Promise.resolve(); },
      update: (obj) => { if (!store.has(path)) return Promise.reject(new Error("No document to update: " + path)); const cur = store.get(path); Object.entries(obj).forEach(([k, v]) => setPath(cur, k, v)); notify(path); return Promise.resolve(); },
      delete: () => { store.delete(path); notify(path); return Promise.resolve(); },
      onSnapshot: (cb, err) => { const l = { kind: "doc", path, cb }; listeners.add(l); queueMicrotask(() => cb(docSnap(path))); return () => listeners.delete(l); },
      collection: (sub) => colRef(path + "/" + sub)
    };
  }
  function colRef(path, q) {
    q = q || { path, filters: [], order: [], lim: 0 };
    const self = {
      path,
      doc: (id) => docRef(path + "/" + (id || newId())),
      add: (data) => { const r = docRef(path + "/" + newId()); return r.set(data).then(() => r); },
      get: () => Promise.resolve(querySnap(q)),
      onSnapshot: (cb, err) => { const l = { kind: "col", path, cb, q }; listeners.add(l); queueMicrotask(() => cb(querySnap(q))); return () => listeners.delete(l); },
      where: (field, op, val) => colRef(path, { ...q, filters: q.filters.concat([{ field, op, val }]) }),
      orderBy: (field, dir) => colRef(path, { ...q, order: q.order.concat([{ field, dir: dir || "asc" }]) }),
      limit: (n) => colRef(path, { ...q, lim: n })
    };
    return self;
  }
  window.FakeDb = {
    collection: (p) => colRef(p), doc: (p) => docRef(p),
    batch: () => { const ops = []; const b = { set: (r, d, o) => (ops.push(() => r.set(d, o)), b), update: (r, d) => (ops.push(() => r.update(d)), b), delete: (r) => (ops.push(() => r.delete()), b), commit: async () => { for (const f of ops) await f(); } }; return b; },
    enablePersistence: () => Promise.resolve(), useEmulator: () => {}
  };
  window.FakeFieldValue = { increment: (n) => ({ __fv: "inc", n }), arrayUnion: (...v) => ({ __fv: "au", v }), delete: () => ({ __fv: "del" }), serverTimestamp: () => Date.now() };
  const user = { uid: "demo-coach", email: "coach@westbrook.demo", isAnonymous: false };
  let readyResolve; const ready = new Promise((r) => (readyResolve = r));
  window.FakeAuth = {
    currentUser: user,
    onAuthStateChanged: (cb) => { ready.then(() => cb(user)); return () => {}; },
    signInAnonymously: async () => ({ user }), signInWithEmailAndPassword: async () => ({ user }), createUserWithEmailAndPassword: async () => ({ user }),
    signOut: async () => { location.href = HOME; }, useEmulator: () => {}
  };

  /* ---- seed ---- */
  const T = "teams/demo";
  function put(path, data) { store.set(path, clone(data)); }
  fetch("demo/westbrook.json").then((r) => r.json()).then((d) => {
    const team = { ...d.team }; delete team.id; delete team.shareOn; delete team.shareId;
    team.ownerUid = user.uid; delete team.joinCode; team.name = "Westbrook Hawks";
    const PLAYS = ["Horns Flare", "Floppy", "Zipper", "Spain PNR", "Drag Screen", "Box Up"];
    team.plays = PLAYS;
    // tag most of our field goals with the play they came out of, so the Plays table has something to show
    const tagShots = (lineup) => { let i = 0; lineup.forEach((l) => { if (l.kind === "shot" && l.side === "us" && l.shot !== "ft") { i++; if (i % 4 !== 0) l.play = PLAYS[(i * 7 + (l.period || 1)) % PLAYS.length]; } }); };
    d.games.forEach((g) => tagShots(g.lineup || []));
    put(T, team);
    put(`${T}/members/${user.uid}`, { role: "coach", name: "Coach" });
    put(`${T}/private/settings`, { joinCode: "DEMO42" });
    put(`users/${user.uid}`, { teams: { demo: { role: "coach", name: team.name } } });
    const avatar = (name, i) => { const ini = name.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase(); const hues = ["#166534", "#1d3b72", "#7a1e2b", "#5b4a1a", "#2a5d6b"]; return "data:image/svg+xml;utf8," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><rect width="96" height="96" fill="${hues[i % hues.length]}"/><circle cx="48" cy="38" r="17" fill="#f3e4c4"/><path d="M16 96c4-22 18-32 32-32s28 10 32 32z" fill="#f3e4c4"/><text x="48" y="90" text-anchor="middle" font-family="Barlow Condensed,Arial Narrow,sans-serif" font-weight="800" font-size="18" fill="#fff">${ini}</text></svg>`); };
    // mock head shots for the demo roster (randomuser.me portraits are free for mockups); a real team uploads its own
    const HEADS = [32, 45, 61, 75, 12, 88, 23, 50, 67];
    d.players.forEach((p, i) => { const { id, ...rest } = p; rest.photo = "https://randomuser.me/api/portraits/men/" + HEADS[i % HEADS.length] + ".jpg"; put(`${T}/players/${id}`, rest); });
    d.games.forEach((g) => {
      const { id, events, lineup, note, htNote, ...doc } = g;
      put(`${T}/games/${id}`, { ...doc, hasNote: !!note });
      if (note || htNote) put(`${T}/games/${id}/private/notes`, { note: note || "", htNote: htNote || "" });
      events.forEach((e) => { const { id: eid, ...rest } = e; put(`${T}/games/${id}/events/${eid}`, rest); });
      lineup.forEach((l) => { const { id: lid, ...rest } = l; put(`${T}/games/${id}/lineup/${lid}`, rest); });
    });
    // a live game at the start of the third quarter, built from the first half of the Lincoln game
    const src = d.games.find((g) => /lincoln/i.test(g.opponent)) || d.games[0];
    const half = (x) => (x.period || 1) <= 2;
    const ev = src.events.filter(half), ln = src.lineup.filter(half);
    const maxTs = Math.max(...ev.concat(ln).map((x) => x.ts)), shift = Date.now() - 2 * 60000 - maxTs;
    const gid = "live-ridgeview";
    let us = 0, them = 0; const pf = {}, of = {}, tf = { us: {}, them: {} }, to = { us: { full: 0, short: 0 }, them: { full: 0, short: 0 } }, oncourt = {}, minAcc = {};
    ln.forEach((l) => {
      if (l.kind === "shot" && l.made) { const p = l.shot === "3" ? 3 : l.shot === "2" ? 2 : 1; if (l.side === "us") us += p; else them += p; }
      if (l.kind === "foul") { if (l.side === "us" && l.pid) pf[l.pid] = (pf[l.pid] || 0) + 1; if (l.side === "them") of[l.onum || "unk"] = (of[l.onum || "unk"] || 0) + 1; { const q = "q" + Math.min(4, l.period || 1); tf[l.side][q] = (tf[l.side][q] || 0) + 1; } }
      if (l.kind === "timeout") to[l.side][l.len === 60 ? "full" : "short"]++;
      if (l.kind === "sub") { if (l.on) oncourt[l.pid] = true; else delete oncourt[l.pid]; }
    });
    Object.keys(oncourt).forEach((pid) => (minAcc[pid] = 16 * 60));
    const today = new Date(); const date = today.toISOString().slice(0, 10);
    put(`${T}/games/${gid}`, { opponent: "Ridgeview", date, season: src.season || "2026-27", loc: "home", type: "game", goal: 40, tag: "", label: "", status: "live", source: "live",
      order: Date.parse(date + "T12:00:00") + 5, minutes: {}, minAcc, oncourt, clock: { running: false, since: 0, elapsed: 2 * 19 * 60, lastSettle: Date.now() },
      us, them, period: 3, pfouls: pf, ofouls: of, tf, to, shotLoc: true, oppNums: true, flow: true });
    ev.forEach((e) => { const { id: eid, ...rest } = e; put(`${T}/games/${gid}/events/${eid}`, { ...rest, ts: rest.ts + shift }); });
    ln.forEach((l) => { const { id: lid, ...rest } = l; put(`${T}/games/${gid}/lineup/${lid}`, { ...rest, ts: rest.ts + shift }); });
    readyResolve();
    // land the visitor in the live game, on the scoring tab
    const land = () => { if (typeof window.openGame === "function" && typeof S !== "undefined" && S.teamId === "demo" && S.games && S.games.length) { window.openGame(gid); setTimeout(() => { const m = document.getElementById("modalmask"); if (m) m.hidden = true; }, 300); } else setTimeout(land, 150); };
    setTimeout(land, 400);
  }).catch((e) => { console.error("demo seed", e); readyResolve(); });

  /* ---- banner ---- */
  document.addEventListener("DOMContentLoaded", () => {
    const b = document.createElement("div");
    b.id = "demobar";
    b.innerHTML = `<div class="in"><b>Demo</b><span>Westbrook Hawks vs Ridgeview, start of the 3rd. You're the scorer: tap a stat, then the player. Nothing is saved, reload to reset.</span><a href="${HOME}">Back to Hoops Room</a></div>`;
    document.body.prepend(b);
    const st = document.createElement("style");
    st.textContent = `#demobar{background:#111114;color:#fff;font:600 13.5px/1.3 Barlow,system-ui,sans-serif}#demobar .in{max-width:1180px;margin:0 auto;padding:9px 16px;display:flex;align-items:center;gap:12px;flex-wrap:wrap}#demobar b{background:#e8712a;color:#111;padding:2px 8px;border-radius:6px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;font-size:12px}#demobar span{color:#c9c9d2;flex:1;min-width:200px}#demobar a{color:#fff;border:1px solid #3a3a44;border-radius:8px;padding:5px 10px;text-decoration:none;white-space:nowrap}`;
    document.head.appendChild(st);
  });
})();
