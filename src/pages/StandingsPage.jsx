// pages/StandingsPage.jsx
// The Central League table. Tap a team for its pop-up: record splits, next game, every result and
// the rest of its schedule (Adam, 12/9/26: "if you click on the team you can see their schedule /
// results as well ... make it look super nice"). Lower Merion's games come from this site's own
// schedule; everyone else's from /api/cl-games (Beyond the Arc, the same source as the table).
// The open team is in the address (/standings?team=garnet-valley), so a link opens it and the
// phone's Back button closes it.
// Defense and Offense tabs (Adam, 12/15/26): points allowed and points scored a game for all 12
// teams, from the same games (src/shared/leaguePoints.js). /standings?view=defense opens one.
import { useState, useEffect } from "react";
import { createPortal } from "react-dom";
import { FadeIn, Spade, standings, scheduleSeason, teamLogos, centralLeagueTeams, allGames } from "../shared";
import { pointsTable } from "../shared/leaguePoints";

const OSW = "'Oswald',sans-serif";
const SANS = "'Source Sans 3',sans-serif";
const GREEN = "#4ade80", RED = "#f87171";
const MONS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const pct = (w, l) => (w + l === 0 ? 0 : w / (w + l));
const slug = (n) => n.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const teamFromUrl = () => {
  if (typeof window === "undefined") return null;
  const s = new URLSearchParams(window.location.search).get("team") || "";
  const t = standings.find((x) => slug(x.team) === s);
  return t ? t.team : null;
};
const VIEWS = [["standings", "Standings"], ["defense", "Defense"], ["offense", "Offense"]];
const viewFromUrl = () => {
  const v = typeof window === "undefined" ? "" : new URLSearchParams(window.location.search).get("view");
  return v === "defense" || v === "offense" ? v : "standings";
};
const pageUrl = (view, team) => {
  const q = [view !== "standings" && `view=${view}`, team && `team=${slug(team)}`].filter(Boolean).join("&");
  return window.location.pathname + (q ? `?${q}` : "");
};
const isLeagueTeam = (n) => standings.some((t) => t.team === n);
const dayParts = (iso) => {
  const [y, m, d] = iso.split("-").map(Number);
  return { mon: MONS[m - 1], day: d, wd: DAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()] };
};
const ordinal = (n) => n + (n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th");
const initials = (n) => {
  const w = n.replace(/\(.*?\)/g, "").trim().split(/\s+/).filter(Boolean);
  return (w.length > 1 ? w[0][0] + w[1][0] : (w[0] || "?").slice(0, 2)).toUpperCase();
};

// One team's games, the same shape whatever the source:
// { date, time, opp, home, neutral, final, us, them, league, loc }
function gamesFor(team, feed) {
  if (team === "Lower Merion") {
    return allGames.filter((g) => g.iso && !g.exhibition && !(g.multi && g.result)).map((g) => ({
      date: g.iso.slice(0, 10), time: g.time || "", opp: g.opp, home: !!g.home && !g.neutral, neutral: !!g.neutral,
      final: !!g.result, us: g.result ? g.result.us : null, them: g.result ? g.result.them : null,
      league: !!g.conf, loc: g.neutral || g.multi ? g.venue || "" : "", event: !!g.multi,
    })).sort((a, b) => a.date.localeCompare(b.date));
  }
  return (feed || []).filter((g) => g.away === team || g.home === team).map((g) => {
    const home = g.home === team;
    const homeName = (g.home || "").toLowerCase().split(" ")[0];
    const neutral = !!g.loc && !!homeName && !g.loc.toLowerCase().includes(homeName);
    return {
      date: g.date, time: g.time || "", opp: home ? g.away : g.home, home: home && !neutral, neutral,
      final: g.final, us: home ? g.hs : g.as, them: home ? g.as : g.hs, league: g.league, loc: neutral ? g.loc : "",
    };
  });
}

function Crest({ name, size, ring }) {
  const src = teamLogos[name];
  const box = { width: size, height: size, borderRadius: "50%", flexShrink: 0, boxSizing: "border-box", display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden" };
  if (src) return (
    <div style={{ ...box, background: "#fff", border: ring || "2px solid rgba(201,164,74,0.35)" }}>
      <img src={src} alt="" style={{ width: "86%", height: "86%", objectFit: "contain" }} />
    </div>
  );
  return (
    <div style={{ ...box, background: "rgba(255,255,255,0.07)", border: "1px solid rgba(255,255,255,0.16)", fontFamily: OSW, fontWeight: 600, fontSize: size * 0.34, letterSpacing: 0.5, color: "rgba(255,255,255,0.7)" }}>
      {initials(name)}
    </div>
  );
}

function DateBlock({ iso }) {
  const p = dayParts(iso);
  return (
    <div style={{ width: 44, flexShrink: 0, textAlign: "center", lineHeight: 1 }}>
      <div style={{ fontFamily: OSW, fontSize: 10.5, letterSpacing: 1.5, color: "var(--gold)", textTransform: "uppercase" }}>{p.mon}</div>
      <div style={{ fontFamily: OSW, fontSize: 24, fontWeight: 700, color: "#fff", margin: "3px 0 2px" }}>{p.day}</div>
      <div style={{ fontFamily: OSW, fontSize: 10, letterSpacing: 1.2, color: "rgba(255,255,255,0.45)", textTransform: "uppercase" }}>{p.wd}</div>
    </div>
  );
}

const Pill = ({ children, gold }) => (
  <span style={{ display: "inline-block", fontFamily: OSW, fontSize: 9.5, letterSpacing: 1.4, textTransform: "uppercase", padding: "3px 7px", borderRadius: 4, whiteSpace: "nowrap",
    color: gold ? "#1a0010" : "rgba(255,255,255,0.6)", background: gold ? "var(--gold)" : "rgba(255,255,255,0.07)" }}>{children}</span>
);

const where = (g) => (g.event ? "" : g.neutral ? "vs" : g.home ? "vs" : "at");   // a tournament block has no single opponent

function GameRow({ g, onTeam }) {
  const clickable = isLeagueTeam(g.opp) && onTeam;
  const won = g.final && g.us > g.them;
  const Tag = clickable ? "button" : "div";
  return (
    <Tag onClick={clickable ? () => onTeam(g.opp) : undefined} className={clickable ? "st-game st-tap" : "st-game"} style={{
      display: "flex", alignItems: "center", gap: "clamp(8px,2.2vw,12px)", width: "100%", textAlign: "left", font: "inherit", color: "inherit",
      background: "none", border: "none", borderBottom: "1px solid rgba(255,255,255,0.06)", padding: "12px 6px", cursor: clickable ? "pointer" : "default", borderRadius: 0,
    }}>
      <DateBlock iso={g.date} />
      <Crest name={g.opp} size={40} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontFamily: SANS, fontWeight: 700, fontSize: 16, lineHeight: 1.18, color: "#fff", overflowWrap: "break-word" }}>
          <span style={{ fontFamily: OSW, fontWeight: 400, fontSize: 12, color: "rgba(255,255,255,0.45)", textTransform: "uppercase", letterSpacing: 1, marginRight: 5 }}>{where(g)}</span>{g.opp}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 5, flexWrap: "wrap" }}>
          {g.league ? <Pill gold>League</Pill> : <Pill>Non-league</Pill>}
          {g.loc && <span style={{ fontFamily: SANS, fontSize: 12, lineHeight: 1.3, color: "rgba(255,255,255,0.45)" }}>{g.loc}</span>}
        </div>
      </div>
      {g.final ? (
        <div style={{ display: "flex", alignItems: "center", gap: 7, flexShrink: 0 }}>
          <span style={{ width: 24, height: 24, borderRadius: 6, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: OSW, fontWeight: 700, fontSize: 12.5,
            color: "#0a0a0a", background: won ? GREEN : RED }}>{won ? "W" : "L"}</span>
          <span style={{ fontFamily: OSW, fontSize: 18, fontWeight: 600, color: won ? "#fff" : "rgba(255,255,255,0.7)", textAlign: "right" }}>{g.us}-{g.them}</span>
        </div>
      ) : (
        <div style={{ flexShrink: 0, textAlign: "right" }}>
          <div style={{ fontFamily: OSW, fontSize: 16, color: "#fff", whiteSpace: "nowrap" }}>{g.time || "TBA"}</div>
          <div style={{ fontFamily: OSW, fontSize: 10, letterSpacing: 1.4, color: "rgba(255,255,255,0.4)", textTransform: "uppercase", marginTop: 3 }}>{g.neutral ? "Neutral" : g.home ? "Home" : "Away"}</div>
        </div>
      )}
      {clickable && <span aria-hidden="true" className="st-chev" style={{ fontFamily: OSW, fontSize: 18, color: "rgba(255,255,255,0.25)", marginLeft: -2 }}>›</span>}
    </Tag>
  );
}

function SectionHead({ title, right }) {
  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, margin: "28px 0 6px", flexWrap: "wrap" }}>
      <h3 style={{ fontFamily: OSW, fontSize: 13, letterSpacing: 3, color: "var(--gold)", textTransform: "uppercase", margin: 0 }}>{title}</h3>
      {right}
    </div>
  );
}

function TeamSheet({ team, place, feed, feedState, onClose, onTeam }) {
  const info = centralLeagueTeams.find((t) => t.name === team) || { name: team, mascot: "", color: "#840036", initials: initials(team) };
  const row = standings.find((t) => t.team === team);
  const [showAll, setShowAll] = useState(false);
  useEffect(() => { setShowAll(false); }, [team]);
  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", onKey); document.body.style.overflow = prev; };
  }, [onClose]);

  const isLM = team === "Lower Merion";
  const games = gamesFor(team, feed);
  const played = games.filter((g) => g.final);
  const results = [...played].reverse();
  const upcoming = games.filter((g) => !g.final);
  const next = upcoming[0];
  const later = upcoming.slice(1);
  const rec = (list) => { const w = list.filter((g) => g.us > g.them).length; return `${w}-${list.length - w}`; };
  const last5 = played.slice(-5).map((g) => g.us > g.them);
  const loading = !isLM && feedState === "loading";
  const failed = !isLM && feedState === "error";
  const streak = row && row.streak && row.streak !== "—" ? row.streak : "";
  const tiles = [
    ["League", row ? `${row.confW}-${row.confL}` : ""],
    ["Overall", row ? `${row.w}-${row.l}` : ""],
    ["Home", played.length ? rec(played.filter((g) => g.home)) : "0-0"],
    ["Away", played.length ? rec(played.filter((g) => !g.home)) : "0-0"],
    ["Streak", streak || "None"],
  ];
  const LIMIT = 6;
  const shownLater = showAll ? later : later.slice(0, LIMIT);

  return createPortal(
    <div onClick={onClose} role="dialog" aria-modal="true" aria-label={`${team} schedule and results`} style={{
      position: "fixed", inset: 0, zIndex: 99990, background: "rgba(0,0,0,0.86)", overflowY: "auto", WebkitOverflowScrolling: "touch",
      padding: "clamp(10px,4vw,40px) clamp(8px,3vw,20px) 40px", display: "flex", alignItems: "flex-start", justifyContent: "center",
    }}>
      <style>{`
        @keyframes stSheetIn { from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: none; } }
        .st-sheet { animation: stSheetIn .22s ease-out both; }
        @media (prefers-reduced-motion: reduce) { .st-sheet { animation: none; } }
        .st-tap:hover { background: rgba(255,255,255,0.035) !important; }
        .st-tap:focus-visible { outline: 2px solid var(--gold); outline-offset: -2px; }
        @media (max-width: 480px) { .st-chev { display: none; } }
      `}</style>
      <div className="st-sheet" onClick={(e) => e.stopPropagation()} style={{
        width: "100%", maxWidth: 720, borderRadius: 18, overflow: "hidden", background: "#0d0008",
        border: "1px solid rgba(201,164,74,0.3)", boxShadow: "0 40px 90px rgba(0,0,0,0.7)", color: "#fff", position: "relative",
      }}>
        {/* Team band: their color, their crest, big initials behind */}
        <div style={{
          position: "relative", overflow: "hidden", padding: "clamp(22px,5vw,34px) clamp(18px,5vw,34px) clamp(20px,4vw,28px)",
          background: `repeating-linear-gradient(135deg, rgba(255,255,255,0.045) 0 2px, transparent 2px 14px), linear-gradient(135deg, ${info.color} 0%, ${info.color}d9 38%, #12000a 100%)`,
        }}>
          <div aria-hidden="true" style={{ position: "absolute", right: -10, bottom: -38, fontFamily: OSW, fontWeight: 700, fontSize: 190, lineHeight: 1, color: "rgba(255,255,255,0.07)", letterSpacing: -4, pointerEvents: "none" }}>{info.initials}</div>
          <button onClick={onClose} aria-label="Close" autoFocus style={{ position: "absolute", top: 14, right: 14, zIndex: 2, background: "rgba(0,0,0,0.45)", border: "1px solid rgba(255,255,255,0.3)", color: "#fff", borderRadius: "50%", width: 40, height: 40, fontSize: 16, cursor: "pointer" }}>✕</button>
          <div style={{ position: "relative", display: "flex", alignItems: "center", gap: "clamp(14px,4vw,24px)", paddingRight: 36 }}>
            <Crest name={team} size={104} ring="4px solid rgba(255,255,255,0.35)" />
            <div style={{ minWidth: 0 }}>
              <div style={{ fontFamily: OSW, fontSize: 11, letterSpacing: 3, color: "rgba(255,255,255,0.75)", textTransform: "uppercase" }}>{scheduleSeason}</div>
              <div style={{ fontFamily: OSW, fontWeight: 700, fontSize: "clamp(28px,7vw,44px)", lineHeight: 1.02, marginTop: 4, textShadow: "0 2px 12px rgba(0,0,0,0.35)" }}>{team}</div>
              {info.mascot && <div style={{ fontFamily: OSW, fontSize: "clamp(15px,3.6vw,19px)", letterSpacing: 2, color: "rgba(255,255,255,0.85)", textTransform: "uppercase", marginTop: 2 }}>{info.mascot}</div>}
              <div style={{ fontFamily: SANS, fontSize: 13.5, fontWeight: 600, color: "rgba(255,255,255,0.9)", marginTop: 8, lineHeight: 1.3 }}>{place}</div>
            </div>
          </div>
        </div>

        <div style={{ padding: "18px clamp(14px,4.5vw,30px) clamp(22px,4vw,30px)" }}>
          {/* Record tiles */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(5, minmax(0,1fr))", gap: 6 }}>
            {tiles.map(([k, v]) => (
              <div key={k} style={{ background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.08)", borderRadius: 10, padding: "10px 4px", textAlign: "center" }}>
                <div style={{ fontFamily: OSW, fontSize: 9.5, letterSpacing: 1.5, color: "rgba(255,255,255,0.45)", textTransform: "uppercase" }}>{k}</div>
                <div style={{ fontFamily: OSW, fontSize: "clamp(18px,4.6vw,24px)", fontWeight: 700, marginTop: 3, color: k === "Streak" && streak ? (streak[0] === "W" ? GREEN : RED) : k === "League" ? "var(--gold)" : "#fff" }}>{v}</div>
              </div>
            ))}
          </div>

          {/* Next game */}
          {next && (
            <>
              <SectionHead title="Next game" />
              <div onClick={isLeagueTeam(next.opp) ? () => onTeam(next.opp) : undefined} className={isLeagueTeam(next.opp) ? "st-tap" : ""} style={{
                display: "flex", alignItems: "center", gap: 14, padding: "14px 16px", borderRadius: 12, cursor: isLeagueTeam(next.opp) ? "pointer" : "default",
                background: "linear-gradient(120deg, rgba(132,0,54,0.35), rgba(255,255,255,0.03))", border: "1px solid rgba(201,164,74,0.35)",
              }}>
                <Crest name={next.opp} size={60} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontFamily: OSW, fontSize: 12, letterSpacing: 1.5, color: "var(--gold)", textTransform: "uppercase" }}>
                    {(() => { const p = dayParts(next.date); return `${p.wd}, ${p.mon} ${p.day}`; })()}{next.time ? ` · ${next.time}` : ""}
                  </div>
                  <div style={{ fontFamily: OSW, fontSize: "clamp(20px,5vw,26px)", fontWeight: 600, marginTop: 3, lineHeight: 1.1, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                    <span style={{ fontSize: "0.6em", color: "rgba(255,255,255,0.5)", marginRight: 6 }}>{where(next).toUpperCase()}</span>{next.opp}
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 6, flexWrap: "wrap" }}>
                    {next.league ? <Pill gold>League</Pill> : <Pill>Non-league</Pill>}
                    <span style={{ fontFamily: SANS, fontSize: 12.5, color: "rgba(255,255,255,0.55)" }}>{next.neutral ? next.loc || "Neutral site" : next.home ? "Home" : "Away"}</span>
                  </div>
                </div>
              </div>
            </>
          )}

          {/* Results */}
          <SectionHead title="Results" right={last5.length > 0 && (
            <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
              <span style={{ fontFamily: OSW, fontSize: 10, letterSpacing: 1.4, color: "rgba(255,255,255,0.4)", textTransform: "uppercase", marginRight: 4 }}>Last {last5.length}</span>
              {last5.map((w, i) => <span key={i} title={w ? "Win" : "Loss"} style={{ width: 18, height: 18, borderRadius: 4, background: w ? GREEN : RED, color: "#0a0a0a", fontFamily: OSW, fontSize: 10, fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center" }}>{w ? "W" : "L"}</span>)}
            </div>
          )} />
          {loading && <p style={{ fontFamily: SANS, fontSize: 14, color: "rgba(255,255,255,0.5)", margin: "10px 0" }}>Loading the schedule…</p>}
          {failed && <p style={{ fontFamily: SANS, fontSize: 14, color: "rgba(255,255,255,0.5)", margin: "10px 0" }}>The schedule didn't load. Check your connection and tap the team again.</p>}
          {!loading && !failed && !results.length && <p style={{ fontFamily: SANS, fontSize: 14, color: "rgba(255,255,255,0.5)", margin: "10px 0" }}>No games played yet.</p>}
          {results.map((g) => <GameRow key={g.date + g.opp} g={g} onTeam={onTeam} />)}

          {/* The rest of the schedule */}
          {later.length > 0 && (
            <>
              <SectionHead title="Coming up" right={<span style={{ fontFamily: SANS, fontSize: 12.5, color: "rgba(255,255,255,0.4)" }}>{upcoming.length} games left</span>} />
              {shownLater.map((g) => <GameRow key={g.date + g.opp} g={g} onTeam={onTeam} />)}
              {later.length > LIMIT && (
                <button onClick={() => setShowAll((v) => !v)} style={{ marginTop: 12, width: "100%", padding: "12px", borderRadius: 10, cursor: "pointer", fontFamily: OSW, fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: "var(--gold)", background: "rgba(201,164,74,0.08)", border: "1px solid rgba(201,164,74,0.35)" }}>
                  {showAll ? "Show fewer" : `Show all ${later.length} games`}
                </button>
              )}
            </>
          )}

          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, marginTop: 22, flexWrap: "wrap" }}>
            <span style={{ fontFamily: SANS, fontSize: 12, color: "rgba(255,255,255,0.38)" }}>
              Updated after every game.
            </span>
            {isLM && <a href="/schedule" onClick={onClose} style={{ fontFamily: OSW, fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: "var(--gold)", textDecoration: "none" }}>Full Aces schedule ›</a>}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}

// The Defense / Offense table. Same rows as the standings: logo, gold for Lower Merion, tap for the team.
function PointsTable({ view, feed, feedState, onTeam, onRetry }) {
  const [leagueOnly, setLeagueOnly] = useState(false);
  const defense = view === "defense";
  const rows = pointsTable(standings.map((t) => t.team), (team) => gamesFor(team, feed), view, leagueOnly);
  const cols = "22px minmax(0,1fr) 28px 42px 58px";
  const num = { textAlign: "center", fontFamily: OSW };
  return (
    <>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px 16px", flexWrap: "wrap", margin: "18px 0 12px" }}>
        <p style={{ fontFamily: SANS, fontSize: 15, color: "rgba(255,255,255,0.7)", margin: 0 }}>
          {defense ? "Points allowed a game, fewest first." : "Points scored a game, most first."}
        </p>
        <div role="group" aria-label="Which games count" style={{ display: "flex", gap: 6 }}>
          {[[false, "All games"], [true, "League only"]].map(([v, label]) => (
            <button key={label} className="st-opt" aria-pressed={leagueOnly === v} onClick={() => setLeagueOnly(v)} style={{
              minHeight: 40, padding: "0 14px", borderRadius: 8, cursor: "pointer", fontFamily: SANS, fontSize: 14, fontWeight: 600,
              color: leagueOnly === v ? "#fff" : "rgba(255,255,255,0.6)",
              background: leagueOnly === v ? "rgba(201,164,74,0.2)" : "transparent",
              border: `1px solid ${leagueOnly === v ? "var(--gold)" : "rgba(255,255,255,0.16)"}`,
            }}>{label}</button>
          ))}
        </div>
      </div>
      <div style={{ borderRadius: 12, overflow: "hidden", border: "1px solid rgba(255,255,255,0.06)" }}>
        <div style={{ display: "grid", gridTemplateColumns: cols, gap: 6, padding: "12px 16px", background: "rgba(132,0,54,0.4)", fontFamily: OSW, fontSize: 10, letterSpacing: 1.4, color: "var(--gold)", textTransform: "uppercase", alignItems: "center" }}>
          <div>#</div><div>Team</div>
          <div style={{ textAlign: "center" }}>GP</div>
          <div style={{ textAlign: "center" }}>Total</div>
          <div style={{ textAlign: "center" }}>Per game</div>
        </div>
        {feedState !== "ok" ? (
          <div style={{ padding: "26px 16px", fontFamily: SANS, fontSize: 15, color: "rgba(255,255,255,0.65)" }}>
            {feedState === "loading" ? "Loading the scores…" : (
              <>The scores didn't load. <button className="st-opt" onClick={onRetry} style={{ font: "inherit", fontWeight: 700, color: "var(--gold)", background: "none", border: "none", padding: "8px 4px", cursor: "pointer", textDecoration: "underline" }}>Try again</button></>
            )}
          </div>
        ) : rows.map((r, i) => {
          const isLM = r.team === "Lower Merion";
          const logo = teamLogos[r.team];
          return (
            <button key={r.team} className="st-row" onClick={() => onTeam(r.team)} aria-label={`${r.team}: ${r.gp ? `${r.avg.toFixed(1)} points ${defense ? "allowed" : "scored"} a game` : "no games yet"}. Schedule and results`} style={{
              display: "grid", gridTemplateColumns: cols, gap: 6, alignItems: "center", width: "100%",
              font: "inherit", color: "inherit", textAlign: "left", cursor: "pointer", margin: 0, padding: "8px 16px",
              background: isLM ? "rgba(132,0,54,0.18)" : i % 2 === 0 ? "rgba(255,255,255,0.02)" : "transparent",
              border: "none", borderLeft: isLM ? "3px solid var(--gold)" : "3px solid transparent", borderBottom: "1px solid rgba(255,255,255,0.04)",
            }}>
              <div style={{ fontFamily: OSW, fontSize: 13, color: r.rank === 1 ? "var(--gold)" : "rgba(255,255,255,0.35)", fontWeight: r.rank === 1 ? 700 : 400 }}>{r.rank || ""}</div>
              <div style={{ display: "flex", alignItems: "center", gap: 11, minWidth: 0 }}>
                {logo && (
                  <div style={{ width: "clamp(40px, 7vw, 56px)", height: "clamp(40px, 7vw, 56px)", borderRadius: "50%", background: "#fff", border: "2px solid rgba(201,164,74,0.35)", flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden" }}>
                    <img src={logo} alt="" style={{ width: "90%", height: "90%", objectFit: "contain" }} />
                  </div>
                )}
                <span style={{ fontFamily: SANS, fontSize: 14, lineHeight: 1.2, fontWeight: isLM ? 700 : 500, color: isLM ? "var(--gold)" : "rgba(255,255,255,0.85)" }}>{r.team}</span>
              </div>
              <div style={{ ...num, fontSize: 14, color: "rgba(255,255,255,0.55)" }}>{r.gp}</div>
              <div style={{ ...num, fontSize: 14, color: "rgba(255,255,255,0.55)" }}>{r.pts}</div>
              <div style={{ ...num, fontSize: 20, fontWeight: 600, color: isLM ? "var(--gold)" : "#fff" }}>{r.gp ? r.avg.toFixed(1) : ""}</div>
            </button>
          );
        })}
      </div>
      <div style={{ fontFamily: SANS, fontSize: 12, color: "rgba(255,255,255,0.35)", marginTop: 14 }}>
        GP = games played · {leagueOnly ? "Central League games only" : "Every game this season"} · Updated after every game.
      </div>
    </>
  );
}

export default function StandingsPage() {
  const [view, setView] = useState(viewFromUrl);
  const [sel, setSel] = useState(teamFromUrl);
  const [feed, setFeed] = useState(null);
  const [feedState, setFeedState] = useState("loading");

  // Everyone's games, fetched once when the page opens so a tap shows them right away.
  const [tries, setTries] = useState(0);
  useEffect(() => {
    let alive = true;
    setFeedState("loading");
    fetch("/api/cl-games")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("http " + r.status))))
      .then((j) => { if (alive) { setFeed(Array.isArray(j.games) ? j.games : []); setFeedState("ok"); } })
      .catch(() => { if (alive) setFeedState("error"); });
    return () => { alive = false; };
  }, [tries]);
  // Back and forward buttons open and close the pop-up.
  useEffect(() => {
    const onPop = () => { setSel(teamFromUrl()); setView(viewFromUrl()); };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const openTeam = (team) => {
    const url = pageUrl(view, team);
    if (sel) window.history.replaceState(window.history.state, "", url);   // switching teams inside the pop-up
    else window.history.pushState({ acesTeamSheet: true }, "", url);
    setSel(team);
  };
  const closeTeam = () => {
    if (window.history.state && window.history.state.acesTeamSheet) window.history.back();
    else { window.history.replaceState(null, "", pageUrl(view)); setSel(null); }
  };
  const pickView = (v) => { window.history.replaceState(window.history.state, "", pageUrl(v)); setView(v); };

  // Computed every render: live scores and the league table can change while the page is open.
  // Sort by league win pct, then league wins; teams tied on that list Lower Merion first (Adam,
  // 12/10/26: "Put LM at top"), then by name. GB vs first place.
  const lmFirst = (t) => (t.team === "Lower Merion" ? 1 : 0);
  const sorted = [...standings].sort((a, b) =>
    pct(b.confW, b.confL) - pct(a.confW, a.confL) || b.confW - a.confW || lmFirst(b) - lmFirst(a) || a.team.localeCompare(b.team)
  );
  const leader = sorted[0];
  const gamesBack = (t) => {
    const gb = ((leader.confW - t.confW) + (t.confL - leader.confL)) / 2;
    return gb <= 0 ? "—" : gb % 1 === 0 ? String(gb) : gb.toFixed(1);
  };
  const preseason = standings.every(t => t.w + t.l + t.confW + t.confL === 0);
  const placeOf = (team) => {
    const t = standings.find((x) => x.team === team);
    if (!t || preseason) return "Central League";
    const same = (x) => pct(x.confW, x.confL) === pct(t.confW, t.confL) && x.confW === t.confW;
    const better = standings.filter((x) => !same(x) && (pct(x.confW, x.confL) > pct(t.confW, t.confL) || (pct(x.confW, x.confL) === pct(t.confW, t.confL) && x.confW > t.confW))).length;
    const tied = standings.filter(same).length > 1;
    return `${tied ? "Tied for " : ""}${ordinal(better + 1)} in the Central League`;
  };

  return (
    <section id="standings" style={{ background: "linear-gradient(180deg, #0a0a0a, #0d000a)", padding: "120px 5% 100px", minHeight: "100vh" , position: "relative", overflow: "hidden", isolation: "isolate" }}>
      <style>{`
        .st-row { transition: background .15s ease; }
        .st-row:hover { background: rgba(201,164,74,0.10) !important; }
        .st-row:focus-visible { outline: 2px solid var(--gold); outline-offset: -2px; }
        .st-opt:focus-visible { outline: 2px solid var(--gold); outline-offset: 2px; }
      `}</style>
      {sel && <TeamSheet team={sel} place={placeOf(sel)} feed={feed} feedState={feedState} onClose={closeTeam} onTeam={openTeam} />}
      <div className="ghost-word" style={{ top: 110, transform: "none" }}>THE RACE</div>
      {/* mini-hero photo band */}
      <div style={{ position: "absolute", top: 0, left: 0, right: 0, height: 380, zIndex: -1, backgroundImage: "linear-gradient(180deg, rgba(74,0,30,0.42) 0%, rgba(10,0,5,0.72) 52%, rgba(10,0,5,1) 96%), url('/ig/defense.jpg')", backgroundSize: "cover", backgroundPosition: "center 28%", pointerEvents: "none" }} />
      <div style={{ maxWidth: 860, margin: "0 auto" }}>
        <FadeIn>
          <div className="section-label"><Spade size={14} color="#840036" /> {scheduleSeason} Central League</div>
          <h2 className="section-title">League<br /><span style={{ color: "var(--gold)" }}>Standings</span></h2>
          <div className="divider" />
          {preseason ? (
            <p style={{ fontFamily: SANS, fontSize: 14, color: "rgba(255,255,255,0.5)", marginTop: 18, lineHeight: 1.7, maxWidth: 620 }}>
              The {scheduleSeason} season tips off December 4. Standings update here after every game, all season long.
            </p>
          ) : (
            <p style={{ fontFamily: SANS, fontSize: 15, color: "rgba(255,255,255,0.6)", marginTop: 18, lineHeight: 1.7, maxWidth: 620 }}>
              Tap any team for its results and the rest of its schedule.
            </p>
          )}
        </FadeIn>

        <FadeIn delay={0.12}>
          {!preseason && (
            <div role="group" aria-label="Choose a table" style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0,1fr))", gap: 4, padding: 4, marginTop: 26, borderRadius: 12, background: "rgba(0,0,0,0.45)", border: "1px solid rgba(201,164,74,0.3)" }}>
              {VIEWS.map(([v, label]) => (
                <button key={v} className="st-opt" aria-pressed={view === v} onClick={() => pickView(v)} style={{
                  minHeight: 46, border: "none", borderRadius: 9, cursor: "pointer", fontFamily: OSW, fontSize: 15, letterSpacing: 1, fontWeight: view === v ? 600 : 400,
                  color: view === v ? "#1a0010" : "rgba(255,255,255,0.75)", background: view === v ? "var(--gold)" : "transparent",
                }}>{label}</button>
              ))}
            </div>
          )}
          {!preseason && view !== "standings" ? (
            <PointsTable view={view} feed={feed} feedState={feedState} onTeam={openTeam} onRetry={() => setTries((n) => n + 1)} />
          ) : (<>
          <div style={{ marginTop: preseason ? 28 : 14, borderRadius: 12, overflow: "hidden", border: "1px solid rgba(255,255,255,0.06)" }}>
            {/* Header */}
            <div style={{ display: "grid", gridTemplateColumns: "34px 1fr 64px 64px 46px 52px", gap: 6, padding: "12px 16px", background: "rgba(132,0,54,0.4)", fontFamily: OSW, fontSize: 10, letterSpacing: 2, color: "var(--gold)", textTransform: "uppercase", alignItems: "center" }}>
              <div>#</div><div>Team</div>
              <div style={{ textAlign: "center" }}>League</div>
              <div style={{ textAlign: "center" }}>Overall</div>
              <div style={{ textAlign: "center" }}>GB</div>
              <div style={{ textAlign: "center" }}>Strk</div>
            </div>
            {sorted.map((t, i) => {
              const isLM = t.team === "Lower Merion";
              const logo = teamLogos[t.team];
              return (
                <button key={t.team} className="st-row" onClick={() => openTeam(t.team)} aria-label={`${t.team}: schedule and results`} style={{
                  display: "grid", gridTemplateColumns: "34px 1fr 64px 64px 46px 52px", gap: 6, alignItems: "center", width: "100%",
                  font: "inherit", color: "inherit", textAlign: "left", cursor: "pointer", margin: 0,
                  padding: "8px 16px",
                  background: isLM ? "rgba(132,0,54,0.18)" : i % 2 === 0 ? "rgba(255,255,255,0.02)" : "transparent",
                  border: "none",
                  borderLeft: isLM ? "3px solid var(--gold)" : "3px solid transparent",
                  borderBottom: "1px solid rgba(255,255,255,0.04)",
                }}>
                  <div style={{ fontFamily: OSW, fontSize: 13, color: i < 1 ? "var(--gold)" : "rgba(255,255,255,0.35)", fontWeight: i < 1 ? 700 : 400 }}>{i + 1}</div>
                  <div style={{ display: "flex", alignItems: "center", gap: 11, minWidth: 0 }}>
                    {logo && (
                      <div style={{ width: "clamp(40px, 7vw, 56px)", height: "clamp(40px, 7vw, 56px)", borderRadius: "50%", background: "#fff", border: "2px solid rgba(201,164,74,0.35)", flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden" }}>
                        <img src={logo} alt="" style={{ width: "90%", height: "90%", objectFit: "contain" }} />
                      </div>
                    )}
                    <span style={{ fontFamily: SANS, fontSize: 14, fontWeight: isLM ? 700 : 500, color: isLM ? "var(--gold)" : "rgba(255,255,255,0.85)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{t.team}</span>
                  </div>
                  <div style={{ textAlign: "center", fontFamily: OSW, fontSize: 14, color: "rgba(255,255,255,0.85)" }}>{t.confW}-{t.confL}</div>
                  <div style={{ textAlign: "center", fontFamily: OSW, fontSize: 14, color: "rgba(255,255,255,0.55)" }}>{t.w}-{t.l}</div>
                  <div style={{ textAlign: "center", fontFamily: OSW, fontSize: 13, color: "rgba(255,255,255,0.45)" }}>{gamesBack(t)}</div>
                  <div style={{ textAlign: "center", fontFamily: OSW, fontSize: 13, color: t.streak.startsWith("W") ? GREEN : t.streak.startsWith("L") ? RED : "rgba(255,255,255,0.35)" }}>{t.streak}</div>
                </button>
              );
            })}
          </div>
          <div style={{ fontFamily: SANS, fontSize: 12, color: "rgba(255,255,255,0.35)", marginTop: 14 }}>
            League = Central League play · GB = games back · Updated after every game.
          </div>
          {!preseason && (
            <a href="/playoffs" className="st-opt" style={{ display: "block", marginTop: 18, padding: "13px 16px", borderRadius: 10, textAlign: "center", textDecoration: "none", fontFamily: OSW, fontSize: 14, letterSpacing: 1, textTransform: "uppercase", color: "var(--gold)", border: "1px solid rgba(201,164,74,0.4)", background: "rgba(0,0,0,0.35)" }}>
              District 1 playoff picture
            </a>
          )}
          </>)}
        </FadeIn>
      </div>
    </section>
  );
}
