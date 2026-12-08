// pages/AlumniTrackerPage.jsx
// Central League grads on this season's men's college rosters: who plays this week,
// the latest box scores, season stats and each player's full schedule.
//
// Data: public/data/cl-alumni.json (one record per player, keyed by id). It is fetched at
// runtime, so a daily update only changes that file. Every box line, result and link
// comes from the college's official athletics site.
import { useEffect, useMemo, useState } from "react";
import { Spade, teamLogos, Avatar } from "../shared";
import { findReunions, reunionOpponents, gameBadges, honorsOf } from "../shared/trackerLogic";
import TrackerTipForm from "../shared/TrackerTipForm";

const OSW = "'Oswald',sans-serif";
const SANS = "'Source Sans 3',sans-serif";
const WIN = "#4ade80";
const LOSS = "#f87171";
const MUTED = "rgba(255,255,255,0.5)";
const LINE = "1px solid rgba(255,255,255,0.07)";

const DATA_URL = "/data/cl-alumni.json";

// ── small helpers ─────────────────────────────────────────
const gamesOf = (p) => (Array.isArray(p.games) ? p.games : []);
const easternToday = () => {
  try { return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date()); }
  catch { return new Date().toISOString().slice(0, 10); }
};
const asDate = (s) => new Date(s + "T12:00:00Z");
const addDays = (s, n) => { const d = asDate(s); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const shortDay = (s) => { const d = asDate(s); return `${MON[d.getUTCMonth()]} ${d.getUTCDate()}`; };
const longDay = (s) => { const d = asDate(s); return `${DOW[d.getUTCDay()]} ${MON[d.getUTCMonth()]} ${d.getUTCDate()}`; };
// "7:30 PM" -> minutes after midnight, for ordering games on the same day. TBA/unknown sorts last.
const tipMinutes = (t) => {
  const m = /(\d{1,2})(?::(\d{2}))?\s*([AP])\.?M/i.exec(String(t || ""));
  if (!m) return /noon/i.test(String(t || "")) ? 720 : 24 * 60;
  return ((Number(m[1]) % 12) + (m[3].toUpperCase() === "P" ? 12 : 0)) * 60 + Number(m[2] || 0);
};
const siteWord = (s) => (s === "A" ? "at" : "vs");
const safeUrl = (u) => (typeof u === "string" && u.startsWith("https://") ? u : "");
const yy = (p) => (p.grad ? `’${String(p.grad).slice(-2)}` : "");
const schoolTag = (p) => `${p.hs}${p.grad ? " " + yy(p) : ""}`;
const label = (p) => `${p.name} (${schoolTag(p)})`;
const avg = (total, gp) => (gp ? Math.round((Number(total) / gp) * 10) / 10 : 0);
const one = (v) => v.toFixed(1);
const isLM = (p) => p.hs === "Lower Merion";
const resultColor = (r) => (r && r[0] === "W" ? WIN : r && r[0] === "L" ? LOSS : "rgba(255,255,255,0.7)");

function Logo({ hs, size = 34 }) {
  const src = teamLogos[hs];
  return (
    <div style={{ width: size, height: size, borderRadius: "50%", background: "#fff", border: "2px solid rgba(201,164,74,0.35)", flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden" }}>
      {src && <img src={src} alt={hs} style={{ width: "86%", height: "86%", objectFit: "contain" }} />}
    </div>
  );
}

// His photo when we have one (Lower Merion grads), otherwise his high school's logo.
function Face({ p, size = 34 }) {
  if (p && p.photo) return <Avatar name={p.name} photo={p.photo} size={size} highlight />;
  return <Logo hs={p && p.hs} size={size} />;
}

// Little gold tags: highlights ("Double-double") and reunions ("vs Ben Robinson").
function Tags({ items, style }) {
  if (!items || !items.length) return null;
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 5, marginTop: 5, ...style }}>
      {items.map((t) => (
        <span key={t} style={{ fontFamily: OSW, fontSize: 10.5, letterSpacing: 1.2, textTransform: "uppercase", color: "var(--gold)", border: "1px solid rgba(201,164,74,0.45)", background: "rgba(201,164,74,0.08)", borderRadius: 999, padding: "2px 8px", lineHeight: 1.4, whiteSpace: "nowrap" }}>{t}</span>
      ))}
    </div>
  );
}
const lastName = (p) => p.name.split(" ").slice(-1)[0];

function Card({ title, note, children, id }) {
  return (
    <div id={id} className="trk-card" style={{ background: "rgba(255,255,255,0.025)", border: "1px solid rgba(255,255,255,0.08)", borderRadius: 14, padding: "20px 18px", minWidth: 0 }}>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 10, flexWrap: "wrap", marginBottom: 12 }}>
        <h3 style={{ fontFamily: OSW, fontSize: 15, letterSpacing: 3, color: "var(--gold)", textTransform: "uppercase", margin: 0 }}>{title}</h3>
        {note && <span style={{ fontFamily: SANS, fontSize: 12.5, color: "rgba(255,255,255,0.4)" }}>{note}</span>}
      </div>
      {children}
    </div>
  );
}

const Empty = ({ children }) => (
  <div style={{ fontFamily: SANS, fontSize: 14, color: MUTED, padding: "10px 0" }}>{children}</div>
);

// ── page ──────────────────────────────────────────────────
export default function AlumniTrackerPage() {
  const [players, setPlayers] = useState(null);
  const [failed, setFailed] = useState(false);
  const [hs, setHs] = useState("");
  const [sortKey, setSortKey] = useState("ppg");
  const [pick, setPick] = useState("");

  useEffect(() => {
    let live = true;
    fetch(DATA_URL, { cache: "no-cache" })
      .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then((d) => {
        if (!live) return;
        const list = Object.entries(d || {}).map(([id, p]) => {
          const gp = Number(p.gp) || 0;
          return { ...p, id, gp, ppg: avg(p.pts, gp), rpg: avg(p.reb, gp), apg: avg(p.ast, gp) };
        });
        setPlayers(list);
      })
      .catch(() => live && setFailed(true));
    return () => { live = false; };
  }, []);

  const today = easternToday();
  const weekEnd = addDays(today, 7);

  const view = useMemo(() => {
    if (!players) return null;
    const upcoming = [];
    const latest = [];
    for (const p of players) {
      for (const g of gamesOf(p)) {
        if (!g.result && g.date >= today && g.date < weekEnd) upcoming.push({ p, g });
        if (g.box && !g.box.dnp) latest.push({ p, g });
      }
    }
    upcoming.sort((a, b) => a.g.date.localeCompare(b.g.date) || tipMinutes(a.g.time) - tipMinutes(b.g.time) || a.p.name.localeCompare(b.p.name));
    // Teammates (Hicke and Mueller at Princeton) share one row per game.
    const games = [];
    const byGame = new Map();
    for (const u of upcoming) {
      const key = u.p.college + "|" + u.g.date + "|" + u.g.opp;
      if (byGame.has(key)) byGame.get(key).ps.push(u.p);
      else { const row = { key, g: u.g, ps: [u.p] }; byGame.set(key, row); games.push(row); }
    }
    latest.sort((a, b) => b.g.date.localeCompare(a.g.date) || (b.g.box.pts || 0) - (a.g.box.pts || 0));
    const top = players.filter((p) => p.gp).sort((a, b) => b.ppg - a.ppg)[0] || null;
    const schools = [...new Set(players.map((p) => p.hs))].sort();
    const asof = players.map((p) => p.stats_asof || "").sort().pop();
    const reunions = findReunions(players);
    const badges = new Map(players.map((p) => [p.id, gameBadges(p)]));
    const meets = new Map(players.map((p) => [p.id, reunionOpponents(p, reunions)]));
    return { upcoming: games, thisWeek: games.length, latest: latest.slice(0, 12), top, schools, asof, reunions, badges, meets };
  }, [players, today, weekEnd]);

  const byName = useMemo(() => (players ? [...players].sort((a, b) => a.name.localeCompare(b.name)) : []), [players]);
  const current = (players || []).find((p) => p.id === pick) || byName[0] || null;
  // Tags for one player's game: highlights first, then who he faces from our list.
  const tagsFor = (p, g) => {
    if (!view) return [];
    const k = `${g.date}|${g.opp}`;
    const out = [...((view.badges.get(p.id) || new Map()).get(k) || [])];
    const foes = (view.meets.get(p.id) || new Map()).get(k);
    if (foes && foes.length) out.push("vs " + foes.map(lastName).join(" and "));
    return out;
  };

  const tableRows = useMemo(() => {
    if (!players) return [];
    return players
      .filter((p) => !hs || p.hs === hs)
      .sort((a, b) => (b.gp ? 1 : 0) - (a.gp ? 1 : 0) || b[sortKey] - a[sortKey] || b.ppg - a.ppg || a.name.localeCompare(b.name));
  }, [players, hs, sortKey]);

  const openPlayer = (id) => {
    setPick(id);
    requestAnimationFrame(() => {
      const el = document.getElementById("tracker-schedule");
      if (el) window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 96, behavior: "smooth" });
    });
  };

  return (
    <section id="tracker" style={{ background: "linear-gradient(180deg, #0a0a0a, #0d000a)", padding: "120px 5% 100px", minHeight: "100vh", position: "relative", overflow: "hidden", isolation: "isolate" }}>
      <style>{`
        .trk-row { cursor: pointer; transition: background 0.15s; }
        .trk-row:hover { background: rgba(132,0,54,0.22) !important; }
        .trk-row:focus-visible, .trk-chip:focus-visible, .trk-th:focus-visible { outline: 2px solid var(--gold); outline-offset: -2px; }
        .trk-link { color: inherit; text-decoration: underline; text-decoration-color: rgba(255,255,255,0.25); text-underline-offset: 3px; }
        .trk-link:hover { text-decoration-color: currentColor; }
        .trk-box:hover .trk-who { text-decoration: underline; text-decoration-color: rgba(201,164,74,0.6); text-underline-offset: 3px; }
        .trk-sched td, .trk-sched th { padding: 9px 7px; border-bottom: 1px solid rgba(255,255,255,0.06); white-space: nowrap; text-align: center; }
        .trk-sched td:nth-child(-n+2), .trk-sched th:nth-child(-n+2) { text-align: left; }
        .trk-chips { scrollbar-width: none; }
        .trk-chips::-webkit-scrollbar { display: none; }
        @media (max-width: 640px) { .trk-hide-sm { display: none !important; } .trk-sched td, .trk-sched th { padding: 8px 4px; } .trk-sched { font-size: 13.5px !important; } .trk-card { padding: 16px 12px !important; } .trk-grid { grid-template-columns: minmax(0,1fr) repeat(4, 38px) !important; } }
      `}</style>
      <div className="ghost-word" style={{ top: 110, transform: "none", left: "auto", right: "-2%" }}>COLLEGE</div>
      <div style={{ maxWidth: 1100, margin: "0 auto" }}>
        <div className="section-label"><Spade size={14} color="#840036" /> Central League in College</div>
        <h2 className="section-title">Alumni<br /><span style={{ color: "var(--gold)" }}>Tracker</span></h2>
        <div className="divider" />
        <p style={{ fontFamily: SANS, fontSize: 16, color: "rgba(255,255,255,0.62)", lineHeight: 1.7, maxWidth: 680, margin: "18px 0 0" }}>
          Central League grads on 2026-27 men's college rosters. Box scores are added the morning after every game, straight from each college's official site.
        </p>

        {failed && <div style={{ marginTop: 36 }}><Empty>The tracker didn't load. Refresh the page to try again.</Empty></div>}
        {!failed && !view && <div style={{ marginTop: 36 }}><Empty>Loading the tracker...</Empty></div>}

        {view && (
          <>
            {/* Three numbers */}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 10, marginTop: 34 }}>
              {[
                { big: String(players.length), small: "players tracked" },
                { big: String(view.thisWeek), small: view.thisWeek === 1 ? "game in the next 7 days" : "games in the next 7 days" },
                view.top && { big: one(view.top.ppg), small: `top scorer (PPG): ${label(view.top)}`, onClick: () => openPlayer(view.top.id) },
              ].filter(Boolean).map((s) => (
                <div key={s.small} onClick={s.onClick} role={s.onClick ? "button" : undefined} tabIndex={s.onClick ? 0 : undefined}
                  onKeyDown={s.onClick ? (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); s.onClick(); } } : undefined}
                  className={s.onClick ? "trk-row" : undefined}
                  style={{ borderTop: "3px solid var(--gold)", background: "rgba(132,0,54,0.16)", borderRadius: "0 0 12px 12px", padding: "12px clamp(10px, 2.5vw, 16px) 14px", minWidth: 0 }}>
                  <div style={{ fontFamily: OSW, fontWeight: 700, fontSize: "clamp(28px, 7vw, 40px)", lineHeight: 1, color: "#fff", fontVariantNumeric: "tabular-nums" }}>{s.big}</div>
                  <div style={{ fontFamily: SANS, fontSize: "clamp(12px, 3.2vw, 13.5px)", color: "rgba(255,255,255,0.6)", marginTop: 7, lineHeight: 1.35 }}>{s.small}</div>
                </div>
              ))}
            </div>

            {/* This week + latest box scores */}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 430px), 1fr))", gap: 14, marginTop: 22 }}>
              <Card title="Coming up this week">
                {view.upcoming.length === 0 && <Empty>No games in the next 7 days.</Empty>}
                {view.upcoming.map(({ key, g, ps }) => { const p = ps[0]; return (
                  <div key={key} className="trk-row" role="button" tabIndex={0}
                    onClick={() => openPlayer(p.id)} onKeyDown={(e) => { if (e.key === "Enter") openPlayer(p.id); }}
                    style={{ display: "grid", gridTemplateColumns: "74px minmax(0,1fr)", gap: 10, alignItems: "center", padding: "10px 6px", borderBottom: LINE, borderLeft: ps.some(isLM) ? "3px solid var(--gold)" : "3px solid transparent" }}>
                    <div style={{ fontFamily: OSW, fontSize: 12.5, letterSpacing: 1, color: "var(--gold)", textTransform: "uppercase", lineHeight: 1.25 }}>
                      {g.date === today ? "Today" : g.date === addDays(today, 1) ? "Tomorrow" : longDay(g.date)}
                      {g.time && <div style={{ color: "rgba(255,255,255,0.45)", letterSpacing: 0.5 }}>{g.time}</div>}
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                      <Face p={p} size={32} />
                      <div style={{ minWidth: 0 }}>
                        {ps.map((q) => (
                          <div key={q.id} style={{ fontFamily: SANS, fontSize: 15, fontWeight: 700, color: isLM(q) ? "var(--gold)" : "#fff", lineHeight: 1.3 }}>{q.name} <span style={{ fontWeight: 400, color: MUTED, fontSize: 13 }}>({schoolTag(q)})</span></div>
                        ))}
                        <div style={{ fontFamily: SANS, fontSize: 13.5, color: "rgba(255,255,255,0.7)", lineHeight: 1.35 }}>{p.college} {siteWord(g.site)} {g.opp}</div>
                        <Tags items={tagsFor(p, g).filter((t) => t.startsWith("vs ")).map((t) => "Reunion " + t)} />
                      </div>
                    </div>
                  </div>
                ); })}
              </Card>

              <Card title="Latest box scores" note="Tap one for the official box score">
                {view.latest.length === 0 && <Empty>Box scores show up after each player's next game.</Empty>}
                {view.latest.map(({ p, g }) => {
                  const b = g.box;
                  const link = safeUrl(g.url);
                  const Tag = link ? "a" : "div";
                  return (
                    <Tag key={p.id + g.date + g.opp} className={link ? "trk-row trk-box" : undefined}
                      {...(link ? { href: link, target: "_blank", rel: "noopener noreferrer" } : {})}
                      style={{ display: "grid", gridTemplateColumns: "54px minmax(0,1fr) auto", gap: 10, alignItems: "center", padding: "10px 6px", borderBottom: LINE, textDecoration: "none", color: "inherit", borderLeft: isLM(p) ? "3px solid var(--gold)" : "3px solid transparent" }}>
                      <div style={{ fontFamily: OSW, fontSize: 12.5, letterSpacing: 1, color: "rgba(255,255,255,0.5)", textTransform: "uppercase" }}>{shortDay(g.date)}</div>
                      <div style={{ minWidth: 0 }}>
                        <div className="trk-who" style={{ fontFamily: SANS, fontSize: 15, fontWeight: 700, color: isLM(p) ? "var(--gold)" : "#fff", lineHeight: 1.3, display: "flex", alignItems: "center", gap: 8 }}>
                          {p.photo && <Face p={p} size={30} />}
                          <span>{p.name} <span style={{ fontWeight: 400, color: MUTED, fontSize: 13 }}>({schoolTag(p)})</span></span>
                        </div>
                        <div style={{ fontFamily: SANS, fontSize: 13.5, color: "rgba(255,255,255,0.7)", lineHeight: 1.35 }}>
                          {p.college} <span style={{ color: resultColor(g.result), fontWeight: 600 }}>{g.result}</span> {siteWord(g.site)} {g.opp}
                        </div>
                        <Tags items={tagsFor(p, g)} />
                      </div>
                      <div style={{ textAlign: "right", fontFamily: OSW, lineHeight: 1.15, fontVariantNumeric: "tabular-nums" }}>
                        <div style={{ fontSize: 22, fontWeight: 700, color: "#fff" }}>{b.pts ?? 0}<span style={{ fontSize: 11, letterSpacing: 1, color: MUTED, marginLeft: 3 }}>PTS</span></div>
                        <div style={{ fontSize: 12, letterSpacing: 0.5, color: "rgba(255,255,255,0.55)" }}>{b.reb ?? 0} REB · {b.ast ?? 0} AST</div>
                      </div>
                    </Tag>
                  );
                })}
              </Card>
            </div>

            {/* Central League reunions: two of our grads on the same floor */}
            {view.reunions.length > 0 && (() => {
              const next = view.reunions.filter((r) => r.date >= today && !r.a[0].g.result);
              const past = view.reunions.filter((r) => r.a[0].g.result).reverse();
              const side = (list) => list.map(({ p }) => (
                <span key={p.id} style={{ whiteSpace: "nowrap" }}><strong style={{ color: isLM(p) ? "var(--gold)" : "#fff" }}>{p.name}</strong> <span style={{ color: MUTED, fontSize: 12.5 }}>({schoolTag(p)})</span></span>
              ));
              const line = (x) => { const b = x.g.box; return !b ? "" : b.dnp ? "DNP" : `${b.pts ?? 0} pts`; };
              const row = (r, done) => {
                const res = r.a[0].g.result || "";
                const m = /^([WL]) (\d+)-(\d+)(.*)$/.exec(res);
                const winner = m ? (m[1] === "W" ? r.teamA : r.teamB) : "";
                const score = m ? (m[1] === "W" ? `${m[2]}-${m[3]}` : `${m[3]}-${m[2]}`) + m[4] : "";
                return (
                  <div key={r.key} style={{ display: "grid", gridTemplateColumns: "74px minmax(0,1fr)", gap: 10, padding: "10px 6px", borderBottom: LINE, borderLeft: [...r.a, ...r.b].some((x) => isLM(x.p)) ? "3px solid var(--gold)" : "3px solid transparent" }}>
                    <div style={{ fontFamily: OSW, fontSize: 12.5, letterSpacing: 1, color: done ? "rgba(255,255,255,0.5)" : "var(--gold)", textTransform: "uppercase", lineHeight: 1.25 }}>
                      {r.date === today ? "Today" : longDay(r.date)}
                      {!done && r.a[0].g.time && <div style={{ color: "rgba(255,255,255,0.45)", letterSpacing: 0.5 }}>{r.a[0].g.time}</div>}
                    </div>
                    <div style={{ minWidth: 0, fontFamily: SANS, fontSize: 14, color: "rgba(255,255,255,0.75)", lineHeight: 1.45 }}>
                      <div style={{ fontFamily: OSW, fontSize: 15, fontWeight: 600, color: "#fff", letterSpacing: 0.5 }}>{r.teamA} <span style={{ color: MUTED, fontWeight: 400 }}>vs</span> {r.teamB}</div>
                      <div>{side(r.a)} <span style={{ color: MUTED }}>vs</span> {side(r.b)}</div>
                      {done && m && (
                        <div style={{ fontSize: 13, color: "rgba(255,255,255,0.6)" }}>
                          <span style={{ color: WIN, fontWeight: 600 }}>{winner} won {score}</span>
                          {" · "}{[...r.a, ...r.b].map((x) => `${lastName(x.p)} ${line(x)}`).filter((t) => !t.endsWith(" ")).join(", ")}
                        </div>
                      )}
                    </div>
                  </div>
                );
              };
              return (
                <div style={{ marginTop: 22 }}>
                  <Card title="Central League reunions" note="When two of our grads share the floor">
                    {next.length === 0 && <Empty>No more reunions on the schedule this season.</Empty>}
                    {next.slice(0, 8).map((r) => row(r, false))}
                    {next.length > 8 && <div style={{ fontFamily: SANS, fontSize: 12.5, color: "rgba(255,255,255,0.4)", padding: "8px 6px 0" }}>{next.length - 8} more later this season. Each one shows on the player's schedule below.</div>}
                    {past.length > 0 && (
                      <>
                        <div style={{ fontFamily: OSW, fontSize: 11, letterSpacing: 2.5, color: "var(--gold)", textTransform: "uppercase", padding: "16px 6px 4px" }}>Already played</div>
                        {past.map((r) => row(r, true))}
                      </>
                    )}
                  </Card>
                </div>
              );
            })()}

            {/* Season stats */}
            <div style={{ marginTop: 22 }}>
              <Card title="Season stats" note={view.asof ? `Through ${shortDay(view.asof)}` : undefined}>
                <div className="trk-chips" style={{ display: "flex", flexWrap: "nowrap", overflowX: "auto", gap: 8, marginBottom: 14, paddingBottom: 2 }}>
                  {["", ...view.schools].map((s) => {
                    const on = hs === s;
                    return (
                      <button key={s || "all"} className="trk-chip" onClick={() => setHs(s)} aria-pressed={on}
                        style={{ display: "flex", alignItems: "center", gap: 7, flexShrink: 0, whiteSpace: "nowrap", padding: s ? "5px 12px 5px 5px" : "8px 14px", borderRadius: 999, cursor: "pointer", fontFamily: OSW, fontSize: 12.5, letterSpacing: 1.5, textTransform: "uppercase",
                          background: on ? "var(--gold)" : "rgba(255,255,255,0.04)", color: on ? "#1a0009" : "rgba(255,255,255,0.75)", border: on ? "1px solid var(--gold)" : "1px solid rgba(255,255,255,0.14)" }}>
                        {s && <Logo hs={s} size={24} />}{s || "All schools"}
                      </button>
                    );
                  })}
                </div>
                <div className="trk-grid" style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) repeat(4, 46px)", gap: 4, padding: "10px 6px", background: "rgba(132,0,54,0.4)", borderRadius: "8px 8px 0 0", fontFamily: OSW, fontSize: 11, letterSpacing: 2, color: "var(--gold)", textTransform: "uppercase", alignItems: "center" }}>
                  <div style={{ paddingLeft: 4 }}>Player</div>
                  {[["gp", "GP"], ["ppg", "PPG"], ["rpg", "RPG"], ["apg", "APG"]].map(([k, t]) => (
                    <div key={k} className="trk-th" role="button" tabIndex={0} title={`Sort by ${t}`}
                      onClick={() => setSortKey(k)} onKeyDown={(e) => { if (e.key === "Enter") setSortKey(k); }}
                      style={{ textAlign: "center", cursor: "pointer", color: sortKey === k ? "#fff" : "var(--gold)", textDecoration: sortKey === k ? "underline" : "none", textUnderlineOffset: 4 }}>{t}</div>
                  ))}
                </div>
                {tableRows.map((p, i) => (
                  <div key={p.id} role="button" tabIndex={0} title="See his full schedule"
                    onClick={() => openPlayer(p.id)} onKeyDown={(e) => { if (e.key === "Enter") openPlayer(p.id); }}
                    className="trk-row trk-grid" style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) repeat(4, 46px)", gap: 4, alignItems: "center", padding: "9px 6px",
                      background: isLM(p) ? "rgba(132,0,54,0.16)" : i % 2 ? "transparent" : "rgba(255,255,255,0.02)",
                      borderLeft: isLM(p) ? "3px solid var(--gold)" : "3px solid transparent", borderBottom: "1px solid rgba(255,255,255,0.05)" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                      {p.photo ? <Face p={p} size={34} /> : <span className="trk-hide-sm"><Logo hs={p.hs} size={34} /></span>}
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontFamily: SANS, fontSize: 15, fontWeight: 700, color: isLM(p) ? "var(--gold)" : "#fff", lineHeight: 1.25 }}>{p.name}</div>
                        <div style={{ fontFamily: SANS, fontSize: 12.5, color: MUTED, lineHeight: 1.3 }}>({schoolTag(p)})</div>
                        <div style={{ fontFamily: SANS, fontSize: 13, color: "rgba(255,255,255,0.68)", lineHeight: 1.3 }}>{p.college} ({p.division})</div>
                      </div>
                    </div>
                    {[String(p.gp), p.gp ? one(p.ppg) : "", p.gp ? one(p.rpg) : "", p.gp ? one(p.apg) : ""].map((v, j) => (
                      <div key={j} style={{ textAlign: "center", fontFamily: OSW, fontSize: 15, fontVariantNumeric: "tabular-nums", color: j === 0 ? "rgba(255,255,255,0.55)" : sortKey === ["gp", "ppg", "rpg", "apg"][j] ? "#fff" : "rgba(255,255,255,0.8)", fontWeight: sortKey === ["gp", "ppg", "rpg", "apg"][j] ? 700 : 400 }}>{v}</div>
                    ))}
                  </div>
                ))}
                <div style={{ fontFamily: SANS, fontSize: 12.5, color: "rgba(255,255,255,0.4)", marginTop: 12 }}>
                  Tap a player for his full schedule. Tap a column to sort.
                </div>
              </Card>
            </div>

            {/* Player schedule */}
            {current && (
              <div style={{ marginTop: 22 }}>
                <Card id="tracker-schedule" title="Player schedule">
                  <select value={current.id} onChange={(e) => setPick(e.target.value)} aria-label="Pick a player"
                    style={{ width: "100%", maxWidth: 520, padding: "11px 12px", borderRadius: 10, background: "#14060c", color: "#fff", border: "1px solid rgba(201,164,74,0.45)", fontFamily: SANS, fontSize: 16 }}>
                    {byName.map((p) => <option key={p.id} value={p.id}>{label(p)}, {p.college}</option>)}
                  </select>

                  <div style={{ display: "flex", alignItems: "center", gap: 14, marginTop: 18, flexWrap: "wrap" }}>
                    <Face p={current} size={58} />
                    <div style={{ minWidth: 0, flex: "1 1 220px" }}>
                      <div style={{ fontFamily: OSW, fontSize: 24, fontWeight: 700, color: isLM(current) ? "var(--gold)" : "#fff", letterSpacing: 0.5, lineHeight: 1.15 }}>{current.name}</div>
                      <div style={{ fontFamily: SANS, fontSize: 14, color: "rgba(255,255,255,0.7)", marginTop: 3 }}>
                        {current.college} ({current.division}) · {current.cls}{current.num ? ` · #${current.num}` : ""} · <span style={{ whiteSpace: "nowrap" }}>{schoolTag(current)}</span>
                      </div>
                      <div style={{ fontFamily: SANS, fontSize: 14, color: "rgba(255,255,255,0.55)", marginTop: 2 }}>
                        {current.gp ? `${one(current.ppg)} PPG · ${one(current.rpg)} RPG · ${one(current.apg)} APG in ${current.gp} ${current.gp === 1 ? "game" : "games"}` : "Hasn't played yet this season"}
                      </div>
                      {honorsOf(current).length > 0 && (
                        <div style={{ fontFamily: SANS, fontSize: 13.5, color: "var(--gold)", marginTop: 4 }}>
                          {honorsOf(current).map((h) => (
                            <div key={h.date + h.text}>{safeUrl(h.url) ? <a href={h.url} target="_blank" rel="noopener noreferrer" style={{ color: "inherit" }}>{h.text}</a> : h.text}, {shortDay(h.date)}</div>
                          ))}
                        </div>
                      )}
                    </div>
                    <div style={{ display: "flex", gap: 14, fontFamily: OSW, fontSize: 12, letterSpacing: 1.5, textTransform: "uppercase" }}>
                      {safeUrl(current.schedule_url) && <a href={current.schedule_url} target="_blank" rel="noopener noreferrer" style={{ color: "var(--gold)", textDecoration: "none" }}>Official schedule ›</a>}
                      {safeUrl(current.stats_url) && <a href={current.stats_url} target="_blank" rel="noopener noreferrer" style={{ color: "var(--gold)", textDecoration: "none" }}>Team stats ›</a>}
                    </div>
                  </div>

                  <div style={{ overflowX: "auto", marginTop: 14 }}>
                    <table className="trk-sched" style={{ width: "100%", borderCollapse: "collapse", fontFamily: SANS, fontSize: 14, color: "rgba(255,255,255,0.85)", fontVariantNumeric: "tabular-nums" }}>
                      <thead>
                        <tr style={{ fontFamily: OSW, fontSize: 11, letterSpacing: 2, color: "var(--gold)", textTransform: "uppercase", background: "rgba(132,0,54,0.4)" }}>
                          <th>Game</th><th>Result</th><th>Min</th><th>Pts</th><th>Reb</th><th>Ast</th><th className="trk-hide-sm">FG</th><th className="trk-hide-sm">3PT</th>
                        </tr>
                      </thead>
                      <tbody>
                        {gamesOf(current).map((g, i, all) => {
                          const b = g.box || null;
                          const link = safeUrl(g.url);
                          const firstUpcoming = !g.result && (i === 0 || all[i - 1].result);
                          const stats = b ? (b.dnp ? ["DNP", "", "", "", "", ""] : [b.min, b.pts, b.reb, b.ast, b.fg, b.tp].map((v) => (v == null ? "" : String(v)))) : ["", "", "", "", "", ""];
                          const opp = `${siteWord(g.site)} ${g.opp}`;
                          return [
                            firstUpcoming && (
                              <tr key={"up" + i}><td colSpan={8} style={{ fontFamily: OSW, fontSize: 11, letterSpacing: 2.5, color: "var(--gold)", textTransform: "uppercase", paddingTop: 16, borderBottom: "1px solid rgba(201,164,74,0.3)" }}>Still to play</td></tr>
                            ),
                            <tr key={g.date + g.opp} style={{ color: g.result ? undefined : "rgba(255,255,255,0.55)" }}>
                              <td style={{ whiteSpace: "normal", width: "100%", lineHeight: 1.3 }}>
                                <div style={{ fontFamily: OSW, fontSize: 11.5, letterSpacing: 1, color: "rgba(255,255,255,0.45)", textTransform: "uppercase" }}>{shortDay(g.date)}</div>
                                {link ? <a className="trk-link" href={link} target="_blank" rel="noopener noreferrer">{opp}</a> : opp}
                                <Tags items={tagsFor(current, g)} style={{ marginTop: 4 }} />
                              </td>
                              <td style={{ fontWeight: g.result ? 700 : 400, color: g.result ? resultColor(g.result) : undefined }}>
                                {g.result ? (link ? <a className="trk-link" href={link} target="_blank" rel="noopener noreferrer" title="Open the official box score">{g.result}</a> : g.result) : (g.time || "")}
                              </td>
                              {stats.map((v, j) => (
                                <td key={j} className={j >= 4 ? "trk-hide-sm" : undefined} style={{ color: v === "DNP" ? "rgba(255,255,255,0.4)" : j === 1 ? "#fff" : undefined, fontWeight: j === 1 ? 700 : 400, fontSize: v === "DNP" ? 12 : undefined }}>{v}</td>
                              ))}
                            </tr>,
                          ];
                        })}
                      </tbody>
                    </table>
                  </div>
                  <div style={{ fontFamily: SANS, fontSize: 12.5, color: "rgba(255,255,255,0.4)", marginTop: 12 }}>
                    Tap an opponent or score to open that game's official box score.
                  </div>
                </Card>
              </div>
            )}

          </>
        )}
        <div style={{ marginTop: 40 }}><TrackerTipForm id="tracker-tell-us" /></div>
      </div>
    </section>
  );
}
