// pages/ScoutingPage.jsx
// Coach tool (not in the menu): open /scouting, enter YOUR OWN password once
// (Grugan47!: the admin hands them out from this page), and the board shows
// every GAME on the schedule, in schedule order, with who is scouting it (Adam, 11/14: two
// games against one team can have different scouts). Share picture makes a PNG of the whole
// board to text the staff. Open a game to fill in its report: overview, personnel, offense, defense, special
// situations, keys to win, matchups, film links. Print makes the one-page
// handout for players. Saves go to /api/scouting (Firestore, staff only).
import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { Spade, allGames, roster, teamLogos } from "../shared";
import { playerTags, pctOf, foulList, reportFromFilm } from "../../api/_scoutmail.js";
import { DEFAULT_STAFF, STATUSES, STATUS_LABEL, SECTIONS, PERSONNEL_FIELDS, LIMITS, gamesFrom, emptyReport, completeness, printHtml } from "../../api/_scouting.js";

// Game night (12/23/26): the halftime report and who to foul, read live off the Attitude Board.
const GameNight = lazy(() => import("./GameNight.jsx"));

const KEY_STORE = "aces-scouting-key"; // this coach's own password, remembered on this phone
const readLS = (k) => { try { return localStorage.getItem(k) || ""; } catch { return ""; } };
const writeLS = (k, v) => { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch { /* ignore */ } };
const NY = "America/New_York";
const ha = (g) => (g.home || g.neutral ? "vs" : "@");
const NO_ASSIGN = { scout: "", helper: "", status: "not_started" };
const dayLabel = (g) => (g && g.iso ? new Date(g.iso).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: NY }) : (g && g.date) || "");

const SANS = "'Source Sans 3',sans-serif";
const OSW = "'Oswald',sans-serif";
const label = { fontFamily: OSW, fontSize: 10, letterSpacing: 2, textTransform: "uppercase", color: "rgba(255,255,255,0.45)" };
const input = { width: "100%", boxSizing: "border-box", background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.14)", borderRadius: 10, color: "#fff", padding: "10px 12px", fontFamily: SANS, fontSize: 15, outline: "none" };
const select = { ...input, appearance: "none", WebkitAppearance: "none", cursor: "pointer" };
const btn = (primary, small) => ({ fontFamily: OSW, fontSize: small ? 11 : 13, letterSpacing: 2, textTransform: "uppercase", padding: small ? "8px 12px" : "12px 18px", borderRadius: 9, cursor: "pointer", border: primary ? "none" : "1px solid rgba(255,255,255,0.18)", color: primary ? "#1a0010" : "#fff", background: primary ? "linear-gradient(135deg, #c9a44a, #b3873a)" : "rgba(255,255,255,0.05)", fontWeight: 600, whiteSpace: "nowrap" });
const card = { background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.08)", borderRadius: 14, padding: 14 };
const STATUS_COLOR = { not_started: "rgba(255,255,255,0.35)", in_progress: "#fbbf24", ready: "#4ade80" };
const ERR = { owner_code_short: "Your password opens everything, so make it at least 10 characters.", too_many_tries: "Too many wrong passwords from this connection. Wait 15 minutes and try again.", wrong_passcode: "That password didn't work.", not_configured: "Scouting isn't switched on yet.", stale: "Someone saved this report after you opened it.", save_failed: "Couldn't save. Try again in a moment.", bad_opp: "That opponent isn't on the schedule.", admin_only: "Only the admin can change the staff list.", already_there: "That coach is already on the list.", bad_code: "A password needs 4 to 24 characters.", code_taken: "Another coach already has that password.", staff_full: "The staff list is full." };

async function api(key, user, body, query = "") {
  const r = await fetch(`/api/scouting${query}`, { method: body ? "POST" : "GET", headers: { "Content-Type": "application/json", "x-scouting-key": key }, body: body ? JSON.stringify(body) : undefined });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(d.error || `http_${r.status}`); e.data = d; throw e; }
  return d;
}

function Logo({ opp, size = 36 }) {
  const src = teamLogos[opp];
  return (
    <span style={{ width: size, height: size, borderRadius: 10, background: "#fff", display: "inline-flex", alignItems: "center", justifyContent: "center", overflow: "hidden", flexShrink: 0 }}>
      {src ? <img src={src} alt="" style={{ width: size - 6, height: size - 6, objectFit: "contain" }} /> : <span style={{ fontFamily: OSW, fontSize: 12, color: "#840036", fontWeight: 700 }}>{opp.slice(0, 2).toUpperCase()}</span>}
    </span>
  );
}

// Season previews (Adam, 12/7: "season previews of each central league team on city of basketball love
// ... a link to each article along with a preview you generate"). We write them (scouting_meta previews);
// coaches read them here and at the top of that team's reports. A team City of Basketball Love hasn't
// previewed has no link, and its preview comes from our own numbers.
const prevDate = (iso) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || "");
  return m ? new Date(+m[1], +m[2] - 1, +m[3]).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "";
};
const prevSource = (p) => (p.url ? ["City of Basketball Love", prevDate(p.date)].filter(Boolean).join(" · ") : "Our notes · no City of Basketball Love preview yet");
function PreviewBody({ p }) {
  const muted = { fontFamily: SANS, fontSize: 13, color: "rgba(255,255,255,0.5)", lineHeight: 1.5 };
  const paras = String(p.text || "").split(/\n\s*\n/).map((t) => t.trim()).filter(Boolean);
  return (
    <div style={{ display: "grid", gap: 10 }}>
      {p.headline && <div style={{ fontFamily: SANS, fontSize: 16, fontWeight: 600, color: "#fff", lineHeight: 1.45 }}>{p.headline}</div>}
      {paras.map((t, i) => <p key={i} style={{ fontFamily: SANS, fontSize: 14.5, color: "rgba(255,255,255,0.8)", lineHeight: 1.6, margin: 0 }}>{t}</p>)}
      {p.players.length > 0 && (
        <div>
          <div style={label}>Players to know</div>
          <div style={{ display: "grid", gap: 7, marginTop: 7 }}>
            {p.players.map((x, i) => (
              <div key={i} style={{ fontFamily: SANS, fontSize: 14, lineHeight: 1.5, color: "rgba(255,255,255,0.75)" }}>
                <span style={{ color: "var(--gold)", fontWeight: 600 }}>{x.name}</span>{x.note ? <span>{". "}{x.note}</span> : null}
              </div>
            ))}
          </div>
        </div>
      )}
      {p.vsUs && <div style={{ ...muted, color: "rgba(255,255,255,0.65)" }}>{p.vsUs}</div>}
      {p.url ? (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center" }}>
          <a href={p.url} target="_blank" rel="noopener noreferrer" style={{ ...btn(true, true), display: "inline-block", textDecoration: "none" }}>Read the article</a>
          <span style={muted}>{[p.title, p.author, prevDate(p.date)].filter(Boolean).join(" · ")}</span>
        </div>
      ) : <div style={muted}>City of Basketball Love hasn't previewed this team. This preview is from last season's Hudl games and the 2025-26 All-Central teams.</div>}
    </div>
  );
}
function Previews({ previews, games, initial }) {
  const [openSlug, setOpenSlug] = useState(initial || "");
  // the team we play next first, then the rest of the league by their next game, us last
  const next = {};
  for (const g of games) if (!g.past && next[g.slug] == null) next[g.slug] = g;
  const at = (slug) => (next[slug] ? next[slug].t : Infinity);
  const list = Object.entries(previews).sort(([a, pa], [b, pb]) => (Number(pa.us) - Number(pb.us)) || (at(a) - at(b)) || pa.opp.localeCompare(pb.opp));
  return (
    <div className="sc-cols" style={{ display: "grid", gap: 0 }}>
      {list.map(([slug, p]) => {
        const isOpen = openSlug === slug;
        return (
          <div key={slug} style={{ borderTop: "1px solid rgba(255,255,255,0.08)", padding: "10px 0" }}>
            <button aria-expanded={isOpen} onClick={() => setOpenSlug(isOpen ? "" : slug)} style={{ display: "flex", gap: 12, alignItems: "center", width: "100%", background: "none", border: 0, padding: 0, color: "#fff", cursor: "pointer", textAlign: "left" }}>
              <Logo opp={p.opp} size={34} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontFamily: OSW, fontSize: 17, textTransform: "uppercase", letterSpacing: 1 }}>{p.opp}{p.us ? <span style={{ color: "rgba(255,255,255,0.45)" }}> · us</span> : null}</div>
                <div style={{ ...label, marginTop: 2, color: p.url ? "rgba(255,255,255,0.5)" : "rgba(255,255,255,0.38)" }}>{prevSource(p)}{next[slug] ? ` · we play them ${dayLabel(next[slug])}` : ""}</div>
              </div>
              <span style={{ fontFamily: OSW, fontSize: 22, color: "var(--gold)", width: 20, textAlign: "center" }}>{isOpen ? "−" : "+"}</span>
            </button>
            {isOpen && <div style={{ marginTop: 12 }}><PreviewBody p={p} /></div>}
          </div>
        );
      })}
    </div>
  );
}

// Opponent box scores from our Hudl films (Adam, 12/11): their side only, every game we have on them.
// Row = [num, name, pts, fgm, fga, 3pm, 3pa, ftm, fta, oreb, dreb, ast, stl, blk, to, pf, (start | gp, gs)].
const BX_COLS = ["PTS", "FG", "3PT", "FT", "REB", "AST", "STL", "BLK", "TO", "PF"];
const bxCells = (r) => [r[2], `${r[3]}-${r[4]}`, `${r[5]}-${r[6]}`, `${r[7]}-${r[8]}`, r[9] + r[10], r[11], r[12], r[13], r[14], r[15]];
const BX_SORT = [(r) => r[2], (r) => r[3], (r) => r[5], (r) => r[7], (r) => r[9] + r[10], (r) => r[11], (r) => r[12], (r) => r[13], (r) => r[14], (r) => r[15]];
function BoxTable({ rows: rawRows, team, season, onPick }) {
  const [sort, setSort] = useState(-1);   // column to sort by (most first); -1 = the order it came in
  const rows = sort < 0 ? rawRows : [...rawRows].sort((x, y) => (sort === 100 ? (y[16] ? y[2] / y[16] : 0) - (x[16] ? x[2] / x[16] : 0) : BX_SORT[sort](y) - BX_SORT[sort](x)));
  const sth = (i) => ({ cursor: "pointer", color: sort === i ? "var(--gold)" : "rgba(255,255,255,0.5)", textDecoration: sort === i ? "underline" : "none" });
  const th = { fontFamily: OSW, fontSize: 10.5, letterSpacing: 1, color: "rgba(255,255,255,0.5)", padding: "7px 7px", textAlign: "right", fontWeight: 500, whiteSpace: "nowrap" };
  const td = { fontFamily: SANS, fontSize: 13.5, color: "rgba(255,255,255,0.85)", padding: "7px 7px", textAlign: "right", whiteSpace: "nowrap", borderTop: "1px solid rgba(255,255,255,0.07)", fontVariantNumeric: "tabular-nums" };
  const first = { position: "sticky", left: 0, background: "#15000b", textAlign: "left", zIndex: 1 };
  return (
    <div style={{ overflowX: "auto", WebkitOverflowScrolling: "touch", border: "1px solid rgba(255,255,255,0.08)", borderRadius: 8 }}>
      <table style={{ borderCollapse: "collapse", width: "100%", minWidth: season ? 640 : 560 }}>
        <thead><tr><th style={{ ...th, ...first }}>Player</th>{season && <th style={th}>GP</th>}{season && <th style={{ ...th, ...sth(100) }} onClick={() => setSort(sort === 100 ? -1 : 100)}>PPG</th>}{BX_COLS.map((c, i) => <th key={c} style={{ ...th, ...sth(i) }} onClick={() => setSort(sort === i ? -1 : i)}>{c}</th>)}</tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              <td style={{ ...td, ...first, padding: 0 }}><button onClick={() => onPick && onPick(r)} style={{ background: "none", border: 0, color: "inherit", font: "inherit", padding: "7px 7px", cursor: "pointer", textAlign: "left", width: "100%", whiteSpace: "nowrap" }}><span style={{ color: "var(--gold)", fontFamily: OSW, display: "inline-block", minWidth: 24 }}>{r[0]}</span><span style={{ borderBottom: "1px dotted rgba(255,255,255,0.35)" }}>{r[1]}</span>{!season && r[16] ? <span style={{ color: "rgba(255,255,255,0.4)" }}> *</span> : null}</button></td>
              {season && <td style={td}>{r[16]}</td>}{season && <td style={td}>{r[16] ? (r[2] / r[16]).toFixed(1) : ""}</td>}
              {bxCells(r).map((v, j) => <td key={j} style={td}>{v}</td>)}
            </tr>
          ))}
          {team && <tr><td style={{ ...td, ...first, fontFamily: OSW, color: "var(--gold)", letterSpacing: 1 }}>TEAM</td>{bxCells(team).map((v, j) => <td key={j} style={{ ...td, color: "var(--gold)", fontWeight: 600 }}>{v}</td>)}</tr>}
        </tbody>
      </table>
    </div>
  );
}
// One opponent player's profile (Adam, 12/11: "click on a player ... pop up with his profile with the games").
const per = (n, g) => (g ? (n / g).toFixed(1) : "0.0");
function ShotCourt({ z }) {
  const tot = Object.values(z).reduce((t, v) => t + v[1], 0) || 1;
  const fill = (k) => { const sh = z[k][1] / tot; return z[k][1] ? `rgba(201,164,74,${(0.12 + Math.min(sh, 0.5) * 1.5).toFixed(2)})` : "rgba(255,255,255,0.03)"; };
  const line = "rgba(255,255,255,0.28)";
  const T = ({ x, y, k, name }) => (
    <g>
      <text x={x} y={y} textAnchor="middle" style={{ fontFamily: OSW, fontSize: 15, fontWeight: 700, fill: z[k][1] ? "#fff" : "rgba(255,255,255,0.3)" }}>{z[k][0]}-{z[k][1]}</text>
      <text x={x} y={y + 12} textAnchor="middle" style={{ fontFamily: OSW, fontSize: 7.5, letterSpacing: 1, fill: "rgba(255,255,255,0.55)" }}>{name}</text>
    </g>
  );
  return (
    <svg viewBox="0 0 300 232" style={{ width: "100%", display: "block", borderRadius: 10, background: "#12000a" }} role="img" aria-label="Shots by area of the floor">
      <rect x="0" y="70" width="95" height="162" fill={fill("wing3")} /><rect x="205" y="70" width="95" height="162" fill={fill("wing3")} />
      <rect x="95" y="70" width="110" height="162" fill={fill("top3")} />
      <rect x="0" y="0" width="30" height="70" fill={fill("corner3")} /><rect x="270" y="0" width="30" height="70" fill={fill("corner3")} />
      <path d="M30,0 L30,70 A130,130 0 0 0 270,70 L270,0 Z" fill="#12000a" /><path d="M30,0 L30,70 A130,130 0 0 0 270,70 L270,0 Z" fill={fill("mid")} stroke={line} strokeWidth="1.5" />
      <rect x="108" y="0" width="84" height="112" fill="#12000a" /><rect x="108" y="0" width="84" height="112" fill={fill("paint")} stroke={line} strokeWidth="1.5" />
      <circle cx="150" cy="24" r="27" fill="#12000a" /><circle cx="150" cy="24" r="27" fill={fill("rim")} stroke={line} strokeWidth="1.5" />
      <line x1="95" y1="140" x2="95" y2="232" stroke={line} strokeWidth="1" strokeDasharray="3 4" /><line x1="205" y1="140" x2="205" y2="232" stroke={line} strokeWidth="1" strokeDasharray="3 4" />
      <line x1="0" y1="70" x2="30" y2="70" stroke={line} strokeWidth="1" strokeDasharray="3 4" /><line x1="270" y1="70" x2="300" y2="70" stroke={line} strokeWidth="1" strokeDasharray="3 4" />
      <T x={150} y={24} k="rim" name="RIM" /><T x={150} y={80} k="paint" name="PAINT" /><T x={150} y={134} k="mid" name="MID RANGE" />
      <T x={150} y={192} k="top3" name="TOP 3" /><T x={48} y={170} k="wing3" name="WING 3s" /><T x={252} y={170} k="wing3" name="WING 3s" />
      <text x="15" y="30" textAnchor="middle" style={{ fontFamily: OSW, fontSize: 11, fontWeight: 700, fill: z.corner3[1] ? "#fff" : "rgba(255,255,255,0.3)" }}>{z.corner3[0]}-{z.corner3[1]}</text>
      <text x="285" y="30" textAnchor="middle" style={{ fontFamily: OSW, fontSize: 11, fontWeight: 700, fill: z.corner3[1] ? "#fff" : "rgba(255,255,255,0.3)" }}>{z.corner3[0]}-{z.corner3[1]}</text>
    </svg>
  );
}
function Meter({ name, m, a }) {
  const p = pctOf(m, a);
  return (
    <div style={{ display: "grid", gridTemplateColumns: "92px 1fr 62px", gap: 10, alignItems: "center" }}>
      <div style={{ ...label, fontSize: 11 }}>{name}</div>
      <div style={{ height: 10, borderRadius: 5, background: "rgba(255,255,255,0.08)", overflow: "hidden" }}><div style={{ width: `${a ? Math.max(p, 3) : 0}%`, height: "100%", borderRadius: 5, background: "linear-gradient(90deg,#a8843a,#e6c46a)" }} /></div>
      <div style={{ fontFamily: OSW, fontSize: 15, color: a ? "#fff" : "rgba(255,255,255,0.3)", textAlign: "right" }}>{m}-{a}</div>
    </div>
  );
}
function PlayerCard({ team, row, onClose }) {
  const x = row[18] || { z: { rim: [0, 0], paint: [0, 0], mid: [0, 0], corner3: [0, 0], wing3: [0, 0], top3: [0, 0] }, k: { layup: [0, 0], drive_layup: [0, 0], catch: [0, 0], pullup: [0, 0] }, usg: 0, ts: 0, astd: 0, defl: 0, chg: 0, offl: 0 };
  const gp = row[16] || 0, gs = row[17] || 0;
  const log = team.games.map((g) => ({ g, r: g.rows.find((q) => q[0] === row[0] && q[1] === row[1]) })).filter((e) => e.r);
  const maxPts = Math.max(1, ...log.map((e) => e.r[2]));
  const tags = playerTags(row, x);
  const big = [["PTS", per(row[2], gp)], ["REB", per(row[9] + row[10], gp)], ["AST", per(row[11], gp)], ["STL", per(row[12], gp)]];
  const chips = [["Usage", `${x.usg}%`], ["True shooting", `${x.ts}%`], ["Makes assisted", `${x.astd}%`], ["Turnovers a game", per(row[14], gp)], ["Fouls a game", per(row[15], gp)], ["Deflections", x.defl], ["Charges", x.chg]];
  const sec = { ...label, color: "var(--gold)", margin: "22px 0 10px" };
  const st = { fontFamily: OSW, fontSize: 9.5, letterSpacing: 1, color: "rgba(255,255,255,0.45)" };
  return (
    <div className="pc-wrap" onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 9999, background: "rgba(0,0,0,0.9)", overflowY: "auto", padding: "34px 14px", display: "flex", justifyContent: "center", alignItems: "flex-start" }}>
      <style>{`@keyframes pcIn{from{transform:translateY(14px)}to{transform:translateY(0)}}@media (max-width:520px){.pc-wrap{padding:18px 8px !important}}`}</style>
      <div className="pc-card" onClick={(e) => e.stopPropagation()} style={{ width: "100%", maxWidth: 560, background: "#14000b", border: "1px solid rgba(201,164,74,0.35)", borderRadius: 18, overflow: "hidden", boxShadow: "0 40px 90px rgba(0,0,0,0.7)", animation: "pcIn .25s ease", position: "relative" }}>
        <button onClick={onClose} aria-label="Close" style={{ position: "absolute", top: 12, right: 12, zIndex: 2, width: 36, height: 36, borderRadius: "50%", background: "rgba(0,0,0,0.45)", border: "1px solid rgba(255,255,255,0.25)", color: "#fff", fontSize: 16, cursor: "pointer" }}>✕</button>
        <div style={{ background: "linear-gradient(135deg,#8a0038 0%,#4a0020 55%,#1c000d 100%)", padding: "26px 20px 22px", position: "relative", overflow: "hidden" }}>
          <div style={{ position: "absolute", right: -8, bottom: -46, fontFamily: OSW, fontWeight: 700, fontSize: 200, lineHeight: 1, color: "rgba(255,255,255,0.07)", pointerEvents: "none" }}>{row[0]}</div>
          <div style={{ display: "flex", gap: 16, alignItems: "center", position: "relative" }}>
            <div style={{ width: 84, height: 84, borderRadius: 18, background: "rgba(0,0,0,0.35)", border: "2px solid rgba(201,164,74,0.7)", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: OSW, fontWeight: 700, fontSize: 44, color: "var(--gold)", flexShrink: 0 }}>{row[0] || "?"}</div>
            <div style={{ minWidth: 0, paddingRight: 34 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}><Logo opp={team.team} size={22} /><span style={{ ...label, color: "rgba(255,255,255,0.75)" }}>{team.team}</span></div>
              <div style={{ fontFamily: OSW, fontWeight: 700, fontSize: 30, lineHeight: 1.05, color: "#fff", marginTop: 6, textTransform: "uppercase" }}>{row[1]}</div>
              <div style={{ ...label, marginTop: 6, color: "rgba(255,255,255,0.6)" }}>{gp} game{gp === 1 ? "" : "s"} on Hudl · {gs} start{gs === 1 ? "" : "s"}</div>
            </div>
          </div>
        </div>
        <div className="pc-body" style={{ padding: "18px 18px 24px" }}>
          <div className="pc-left">
          <div className="pc-g pc-a">
          <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 8 }}>
            {big.map(([k, v]) => (
              <div key={k} style={{ background: "rgba(201,164,74,0.08)", border: "1px solid rgba(201,164,74,0.22)", borderRadius: 12, padding: "12px 4px", textAlign: "center" }}>
                <div style={{ fontFamily: OSW, fontWeight: 700, fontSize: 26, color: "var(--gold)", lineHeight: 1 }}>{v}</div>
                <div style={{ ...st, marginTop: 6 }}>{k} / GAME</div>
              </div>
            ))}
          </div>
          {tags.length > 0 && <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 14 }}>{tags.map((t) => <span key={t} style={{ fontFamily: OSW, fontSize: 12, letterSpacing: 1, textTransform: "uppercase", padding: "6px 11px", borderRadius: 999, background: "rgba(132,0,54,0.35)", border: "1px solid rgba(255,255,255,0.18)", color: "#fff" }}>{t}</span>)}</div>}

          {x.ly && (
            <div style={{ marginTop: 16, border: "1px solid rgba(255,255,255,0.12)", borderRadius: 12, padding: "12px 12px 10px", background: "rgba(255,255,255,0.03)" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
                <div style={{ ...label, color: "#fff" }}>Last season</div>
                <div style={st}>{x.ly[0]} GAMES ON HUDL, 2025-26</div>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 6, marginTop: 10, textAlign: "center" }}>
                {[["PTS", per(x.ly[1], x.ly[0])], ["REB", per(x.ly[8], x.ly[0])], ["AST", per(x.ly[9], x.ly[0])], ["STL", per(x.ly[10], x.ly[0])]].map(([k, v]) => <div key={k}><div style={{ fontFamily: OSW, fontWeight: 700, fontSize: 20, color: "#fff" }}>{v}</div><div style={st}>{k} / GAME</div></div>)}
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 6, marginTop: 10, textAlign: "center", borderTop: "1px solid rgba(255,255,255,0.07)", paddingTop: 9 }}>
                {[["FG", `${x.ly[2]}-${x.ly[3]}`], ["3PT", `${x.ly[4]}-${x.ly[5]}`], ["FT", `${x.ly[6]}-${x.ly[7]}`]].map(([k, v]) => <div key={k}><div style={{ fontFamily: SANS, fontSize: 14, color: "rgba(255,255,255,0.85)" }}>{v}</div><div style={st}>{k}</div></div>)}
              </div>
            </div>
          )}
          </div>
          <div className="pc-g pc-b">
          <div style={sec}>Shooting</div>
          <div style={{ display: "grid", gap: 9 }}>
            <Meter name="Field goals" m={row[3]} a={row[4]} /><Meter name="3 pointers" m={row[5]} a={row[6]} /><Meter name="Free throws" m={row[7]} a={row[8]} />
          </div>
          </div>
          <div className="pc-g pc-d">
          <div style={sec}>How he gets his shots</div>
          <div style={{ display: "grid", gap: 9 }}>
            <Meter name="Layups" m={x.k.layup[0]} a={x.k.layup[1]} /><Meter name="Drives" m={x.k.drive_layup[0]} a={x.k.drive_layup[1]} /><Meter name="Catch + shoot" m={x.k.catch[0]} a={x.k.catch[1]} /><Meter name="Off the dribble" m={x.k.pullup[0]} a={x.k.pullup[1]} />
          </div>
          </div>
          <div className="pc-g pc-e">
          <div style={sec}>More</div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(104px, 1fr))", gap: 8 }}>
            {chips.map(([k, v]) => <div key={k} style={{ border: "1px solid rgba(255,255,255,0.1)", borderRadius: 10, padding: "9px 10px" }}><div style={{ fontFamily: OSW, fontSize: 18, color: "#fff" }}>{v}</div><div style={{ ...st, marginTop: 3 }}>{k.toUpperCase()}</div></div>)}
          </div>
          </div>
          </div>
          <div className="pc-right">
          <div className="pc-g pc-c">
          <div style={sec}>Where he shoots</div>
          <ShotCourt z={x.z} />
          <div style={{ fontFamily: SANS, fontSize: 12, color: "rgba(255,255,255,0.4)", marginTop: 6 }}>Made and tried from each area. Brighter means more of his shots. Corner and wing numbers count both sides.</div>
          </div>
          <div className="pc-g pc-f">
          <div style={sec}>Game by game</div>
          <div style={{ display: "grid", gap: 10 }}>
            {log.map(({ g, r }, i) => (
              <div key={i} style={{ border: "1px solid rgba(255,255,255,0.1)", borderRadius: 12, padding: "12px 12px 10px", background: "rgba(255,255,255,0.02)" }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 10, alignItems: "baseline" }}>
                  <div style={{ fontFamily: OSW, fontSize: 15, letterSpacing: 0.5, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}><span style={{ color: "rgba(255,255,255,0.5)" }}>{g.d}</span> vs {g.opp || "Opponent"}{r[16] ? <span style={{ color: "rgba(255,255,255,0.4)" }}> · started</span> : null}</div>
                  <div style={{ fontFamily: OSW, fontSize: 14, flexShrink: 0, color: g.sf > g.sa ? "#4ade80" : "#f87171" }}>{g.sf > g.sa ? "W" : "L"} {g.sf}-{g.sa}</div>
                </div>
                {g.ev ? <a href={hudlLink(g.ev)} target="_blank" rel="noopener noreferrer" style={{ fontFamily: OSW, fontSize: 11, letterSpacing: 1.2, textTransform: "uppercase", color: "var(--gold)", display: "inline-block", marginTop: 6 }}>Watch this game on Hudl</a> : null}
                <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 8 }}>
                  <div style={{ fontFamily: OSW, fontWeight: 700, fontSize: 26, color: "var(--gold)", minWidth: 34 }}>{r[2]}</div>
                  <div style={{ flex: 1, height: 8, borderRadius: 4, background: "rgba(255,255,255,0.08)", overflow: "hidden" }}><div style={{ width: `${(100 * r[2]) / maxPts}%`, height: "100%", background: "linear-gradient(90deg,#840036,#c9a44a)" }} /></div>
                  <div style={st}>POINTS</div>
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 4, marginTop: 10, textAlign: "center" }}>
                  {[["FG", `${r[3]}-${r[4]}`], ["3PT", `${r[5]}-${r[6]}`], ["FT", `${r[7]}-${r[8]}`], ["REB", r[9] + r[10]], ["AST", r[11]], ["STL", r[12]], ["TO", r[14]]].map(([k, v]) => <div key={k}><div style={{ fontFamily: SANS, fontSize: 14, color: "#fff", fontVariantNumeric: "tabular-nums" }}>{v}</div><div style={st}>{k}</div></div>)}
                </div>
              </div>
            ))}
          </div>
          <div style={{ fontFamily: SANS, fontSize: 12, color: "rgba(255,255,255,0.4)", marginTop: 14 }}>From the films on our Hudl this season. With only a few games, read the notes as a starting point.</div>
          </div>
          </div>
        </div>
      </div>
    </div>
  );
}
// The whole team at a glance (from publish_boxes.py `sum`): what the film says, scoring both ways,
// where their shots come from and where they give them up, the fives they play most.
// Team row = [pts, fgm, fga, 3pm, 3pa, ftm, fta, oreb, dreb, ast, stl, blk, to, pf].
function Keys({ keys }) {
  if (!keys || !keys.length) return null;
  return (
    <div style={{ display: "grid", gap: 7 }}>
      {keys.map((k, i) => (
        <div key={i} style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
          <span style={{ width: 22, height: 22, borderRadius: "50%", background: "var(--gold)", color: "#3d0619", fontFamily: OSW, fontWeight: 700, fontSize: 13, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, marginTop: 1 }}>{i + 1}</span>
          <span style={{ fontFamily: SANS, fontSize: 14.5, color: "rgba(255,255,255,0.9)", lineHeight: 1.45 }}>{k}</span>
        </div>
      ))}
    </div>
  );
}
// Us vs them (Adam, 12/11): our Hudl numbers (real games, no scrimmages) next to theirs, the better
// side in gold, then the matchups that matter: what they do best against what we give up.
function UsVsThem({ t, us }) {
  const m = t.sum;
  if (!m || !us || !us.for || !us.for.length || !m.for.length) return null;
  const A = { n: us.n || 1, f: us.for, a: us.ag, pace: us.pace }, B = { n: m.n || 1, f: m.for, a: m.ag, pace: m.pace };
  const pg = (v, n) => v / n;
  const row = (name, x, y, opts = {}) => ({ name, x, y, ...opts });
  const pctRow = (name, mi, ai) => row(name, pctOf(A.f[mi], A.f[ai]), pctOf(B.f[mi], B.f[ai]), { pct: true, subX: `${A.f[mi]}-${A.f[ai]}`, subY: `${B.f[mi]}-${B.f[ai]}` });
  const rows = [
    row("Points a game", pg(A.f[0], A.n), pg(B.f[0], B.n)), row("Points allowed", pg(A.a[0], A.n), pg(B.a[0], B.n), { low: true }),
    pctRow("Field goal %", 1, 2), pctRow("3 point %", 3, 4), row("3s made a game", pg(A.f[3], A.n), pg(B.f[3], B.n)), pctRow("Free throw %", 5, 6),
    row("Free throws tried a game", pg(A.f[6], A.n), pg(B.f[6], B.n)), row("Rebounds a game", pg(A.f[7] + A.f[8], A.n), pg(B.f[7] + B.f[8], B.n)), row("Off. rebounds a game", pg(A.f[7], A.n), pg(B.f[7], B.n)),
    row("Assists a game", pg(A.f[9], A.n), pg(B.f[9], B.n)), row("Steals a game", pg(A.f[10], A.n), pg(B.f[10], B.n)), row("Turnovers a game", pg(A.f[12], A.n), pg(B.f[12], B.n), { low: true }),
    row("Turnovers forced a game", pg(A.a[12], A.n), pg(B.a[12], B.n)), row("Possessions a game", A.pace, B.pace, { none: true }),
  ];
  const fmt = (r, v) => (r.pct ? `${v}%` : (Math.round(v * 10) / 10).toFixed(1));
  const edge = (r) => (r.none || Math.abs(r.x - r.y) < (r.pct ? 1 : 0.05) ? 0 : ((r.x > r.y) !== !!r.low ? 1 : -1));
  const ours = rows.filter((r) => edge(r) === 1).length, theirs = rows.filter((r) => edge(r) === -1).length;
  const f1 = (v) => (Math.round(v * 10) / 10).toFixed(1);
  const match = [
    [`Their threes`, `They make ${f1(pg(B.f[3], B.n))} a game (${B.f[3]}-${B.f[4]}).`, `We give up ${f1(pg(A.a[3], A.n))} a game (${A.a[3]}-${A.a[4]}).`],
    [`Their offensive glass`, `They get ${f1(pg(B.f[7], B.n))} offensive rebounds a game.`, `We give up ${f1(pg(A.a[7], A.n))} a game.`],
    [`Their pressure`, `They force ${f1(pg(B.a[12], B.n))} turnovers a game.`, `We turn it over ${f1(pg(A.f[12], A.n))} times a game.`],
    [`Their free throws`, `They shoot ${f1(pg(B.f[6], B.n))} a game.`, `We commit ${f1(pg(A.f[13], A.n))} fouls a game.`],
    [`Our offensive glass`, `We get ${f1(pg(A.f[7], A.n))} offensive rebounds a game.`, `They give up ${f1(pg(B.a[7], B.n))} a game.`],
    [`Our pressure`, `We force ${f1(pg(A.a[12], A.n))} turnovers a game.`, `They turn it over ${f1(pg(B.f[12], B.n))} times a game.`],
  ];
  const st = { fontFamily: OSW, fontSize: 9.5, letterSpacing: 1, color: "rgba(255,255,255,0.45)" };
  const val = (r, v, sub, win) => (
    <div style={{ textAlign: "center", padding: "7px 2px", borderRadius: 8, background: win ? "rgba(201,164,74,0.16)" : "transparent", border: `1px solid ${win ? "rgba(201,164,74,0.55)" : "transparent"}` }}>
      <div style={{ fontFamily: OSW, fontWeight: 700, fontSize: 17, color: win ? "var(--gold)" : "rgba(255,255,255,0.75)", lineHeight: 1.1 }}>{fmt(r, v)}</div>
      {sub ? <div style={{ fontFamily: SANS, fontSize: 10.5, color: "rgba(255,255,255,0.45)", marginTop: 2 }}>{sub}</div> : null}
    </div>
  );
  return (
    <div style={{ border: "1px solid rgba(201,164,74,0.35)", borderRadius: 14, padding: 14, background: "rgba(255,255,255,0.025)" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
        <div style={{ ...label, color: "var(--gold)" }}>Us vs them</div>
        <div style={{ fontFamily: SANS, fontSize: 12, color: "rgba(255,255,255,0.5)" }}>Aces {us.n} game{us.n === 1 ? "" : "s"} · {t.team} {m.n}</div>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr auto 1fr", gap: 10, alignItems: "center", margin: "12px 0 6px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, justifyContent: "center" }}><Logo opp="Lower Merion" size={30} /><span style={{ fontFamily: OSW, fontSize: 15, textTransform: "uppercase" }}>Aces</span></div>
        <div style={{ fontFamily: OSW, fontWeight: 700, fontSize: 22, whiteSpace: "nowrap" }}><span style={{ color: ours >= theirs ? "var(--gold)" : "#fff" }}>{ours}</span><span style={{ color: "rgba(255,255,255,0.35)", margin: "0 8px", fontSize: 13, fontWeight: 500, letterSpacing: 1 }}>EDGES</span><span style={{ color: theirs > ours ? "var(--gold)" : "#fff" }}>{theirs}</span></div>
        <div style={{ display: "flex", alignItems: "center", gap: 8, justifyContent: "center" }}><span style={{ fontFamily: OSW, fontSize: 15, textTransform: "uppercase", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.team}</span><Logo opp={t.team} size={30} /></div>
      </div>
      {rows.map((r) => (
        <div key={r.name} style={{ display: "grid", gridTemplateColumns: "78px 1fr 78px", gap: 6, alignItems: "center", borderTop: "1px solid rgba(255,255,255,0.06)", padding: "3px 0" }}>
          {val(r, r.x, r.subX, edge(r) === 1)}
          <div style={{ ...st, fontSize: 10.5, textAlign: "center", color: "rgba(255,255,255,0.6)" }}>{r.name.toUpperCase()}</div>
          {val(r, r.y, r.subY, edge(r) === -1)}
        </div>
      ))}
      <div style={{ ...label, margin: "16px 0 8px" }}>Matchups to watch</div>
      <div style={{ display: "grid", gap: 8 }}>
        {match.map(([h, x, y]) => (
          <div key={h} style={{ borderLeft: "3px solid var(--gold)", paddingLeft: 10 }}>
            <div style={{ fontFamily: OSW, fontSize: 13, letterSpacing: 1, textTransform: "uppercase", color: "#fff" }}>{h}</div>
            <div style={{ fontFamily: SANS, fontSize: 13.5, color: "rgba(255,255,255,0.75)", lineHeight: 1.45, marginTop: 2 }}>{x} {y}</div>
          </div>
        ))}
      </div>
      <div style={{ fontFamily: SANS, fontSize: 12, color: "rgba(255,255,255,0.4)", marginTop: 12 }}>Both sides from Hudl film. Ours are real games only, no scrimmages. Gold marks the better number.</div>
    </div>
  );
}
// Last season's games against us, both box scores (Adam, 12/11: "last time we played").
function LastTime({ t }) {
  const [open, setOpen] = useState(-1);
  if (!Array.isArray(t.last) || !t.last.length) return null;
  return (
    <div style={{ border: "1px solid rgba(255,255,255,0.09)", borderRadius: 14, padding: 14, background: "rgba(255,255,255,0.025)" }}>
      <div style={label}>Last season against us</div>
      {t.last.map((x, i) => {
        const won = x.lm > x.them, isOpen = open === i;
        return (
          <div key={i} style={{ borderTop: i ? "1px solid rgba(255,255,255,0.07)" : 0, marginTop: i ? 8 : 6, paddingTop: i ? 8 : 0 }}>
            <button aria-expanded={isOpen} onClick={() => setOpen(isOpen ? -1 : i)} style={{ display: "flex", gap: 10, alignItems: "center", width: "100%", background: "none", border: 0, padding: 0, color: "#fff", cursor: "pointer", textAlign: "left" }}>
              <span style={{ fontFamily: OSW, fontWeight: 700, fontSize: 20, color: won ? "#4ade80" : "#f87171", width: 22 }}>{won ? "W" : "L"}</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontFamily: OSW, fontSize: 17 }}>Aces {x.lm}, {t.team} {x.them}</div>
                <div style={{ fontFamily: SANS, fontSize: 12.5, color: "rgba(255,255,255,0.5)", marginTop: 2 }}>{x.d}{x.post ? " · playoffs" : ""} · their leaders: {x.rows.slice(0, 2).map((r) => `${r[1].split(" ").slice(-1)[0]} ${r[2]}`).join(", ")}</div>
              </div>
              <span style={{ fontFamily: OSW, fontSize: 22, color: "var(--gold)", width: 18, textAlign: "center" }}>{isOpen ? "−" : "+"}</span>
            </button>
            {isOpen && (
              <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 8, marginTop: 10 }}>
                <div style={label}>{t.team}</div><BoxTable rows={x.rows} team={x.team} />
                {x.us && x.us.length > 0 && <><div style={label}>Aces</div><BoxTable rows={x.us} team={x.usTeam} /></>}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
// How a team plays its game (Adam, 12/11: quarters, on and off, rotation, late and close, runs, foul
// trouble, first shot out of a break, assisted or on his own). From publish_boxes.py `deep`.
function HowTheyPlay({ t }) {
  const d = t.deep;
  if (!d) return <div style={{ fontFamily: SANS, fontSize: 14, color: "rgba(255,255,255,0.5)" }}>Nothing more on film yet.</div>;
  const they = t.self ? "We" : "They", their = t.self ? "Our" : "Their";
  const box = { border: "1px solid rgba(255,255,255,0.09)", borderRadius: 14, padding: 14, background: "rgba(255,255,255,0.025)" };
  const st = { fontFamily: OSW, fontSize: 9.5, letterSpacing: 1, color: "rgba(255,255,255,0.45)" };
  const sub = { fontFamily: SANS, fontSize: 12.5, color: "rgba(255,255,255,0.5)", lineHeight: 1.45, margin: "4px 0 10px" };
  const nm = (r) => <span style={{ fontFamily: SANS, fontSize: 13.5, color: "rgba(255,255,255,0.88)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", display: "block" }}><b style={{ color: "var(--gold)", fontFamily: OSW, display: "inline-block", minWidth: 24 }}>{r[0]}</b>{r[1]}</span>;
  const shortNm = (r) => { const w = String(r[1]).split(" "); return nm([r[0], w.length > 1 ? `${w[0][0]}. ${w.slice(1).join(" ")}` : r[1]]); };
  const diff = (v) => <span style={{ color: v > 0 ? "#4ade80" : v < 0 ? "#f87171" : "rgba(255,255,255,0.6)" }}>{v > 0 ? "+" : ""}{v}</span>;
  const line = (i) => ({ borderTop: i ? "1px solid rgba(255,255,255,0.06)" : 0, padding: "8px 0" });
  const margins = d.qf.map((v, i) => Math.round((v - d.qa[i]) * 10) / 10);
  const bestQ = margins.indexOf(Math.max(...margins)), worstQ = margins.indexOf(Math.min(...margins));
  const qMax = Math.max(1, ...d.qf, ...d.qa);
  const heat = (v) => ({ textAlign: "center", fontFamily: OSW, fontSize: 13.5, padding: "7px 0", borderRadius: 6, background: `rgba(201,164,74,${(v / 100 * 0.55).toFixed(2)})`, color: v >= 15 ? "#fff" : "rgba(255,255,255,0.35)" });
  const Q = ["1st", "2nd", "3rd", "4th"];
  const fl = foulList(t);
  return (
    <div className="sc-cols sc-span" style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 12 }}>
      <div style={box}>
        <div style={label}>Quarter by quarter</div>
        <div style={sub}>Average points scored and allowed. {their} best quarter is the {Q[bestQ]} ({margins[bestQ] > 0 ? "+" : ""}{margins[bestQ].toFixed(1)}){worstQ !== bestQ ? `, ${their.toLowerCase()} worst is the ${Q[worstQ]} (${margins[worstQ] > 0 ? "+" : ""}${margins[worstQ].toFixed(1)}).` : "."}</div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 8 }}>
          {Q.map((q, i) => (
            <div key={q} style={{ borderRadius: 10, padding: "10px 8px", border: `1px solid ${i === bestQ ? "rgba(74,222,128,0.5)" : i === worstQ && worstQ !== bestQ ? "rgba(248,113,113,0.5)" : "rgba(255,255,255,0.1)"}` }}>
              <div style={{ ...st, textAlign: "center" }}>{q.toUpperCase()}</div>
              <div style={{ display: "flex", gap: 5, alignItems: "flex-end", justifyContent: "center", height: 54, margin: "8px 0 6px" }}>
                <div style={{ width: 16, height: `${(100 * d.qf[i]) / qMax}%`, background: "var(--gold)", borderRadius: "3px 3px 0 0" }} />
                <div style={{ width: 16, height: `${(100 * d.qa[i]) / qMax}%`, background: "rgba(255,255,255,0.3)", borderRadius: "3px 3px 0 0" }} />
              </div>
              <div style={{ fontFamily: OSW, fontSize: 15, textAlign: "center" }}><span style={{ color: "var(--gold)" }}>{d.qf[i].toFixed(1)}</span><span style={{ color: "rgba(255,255,255,0.35)" }}> · </span><span style={{ color: "rgba(255,255,255,0.65)" }}>{d.qa[i].toFixed(1)}</span></div>
              <div style={{ fontFamily: OSW, fontSize: 12, textAlign: "center", marginTop: 3 }}>{diff(margins[i])}</div>
            </div>
          ))}
        </div>
      </div>

      {d.rot && d.rot.length > 0 && (
        <div style={box}>
          <div style={label}>Who plays when</div>
          <div style={sub}>How much of each quarter he is on the floor. The last column is how many games he was out there at the final horn.</div>
          <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) repeat(4, 36px) 50px", gap: 4, alignItems: "center" }}>
            <div />{Q.map((q) => <div key={q} style={{ ...st, textAlign: "center" }}>{q.toUpperCase()}</div>)}<div style={{ ...st, textAlign: "center" }}>CLOSED</div>
            {d.rot.map((r, i) => [
              <div key={`n${i}`} style={{ minWidth: 0 }}>{shortNm(r)}</div>,
              ...r[2].map((v, j) => <div key={`q${i}${j}`} style={heat(v)}>{v}%</div>),
              <div key={`c${i}`} style={{ fontFamily: OSW, fontSize: 13.5, textAlign: "center", color: r[3] ? "#fff" : "rgba(255,255,255,0.35)" }}>{r[3]} of {r[4]}</div>,
            ])}
          </div>
        </div>
      )}

      {d.onoff && d.onoff.length > 0 && (
        <div style={box}>
          <div style={label}>On the floor and off it</div>
          <div style={sub}>The score while he is playing, then the score while he sits.</div>
          <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) 96px 96px", gap: 6, alignItems: "center" }}>
            <div /><div style={{ ...st, textAlign: "right", color: "var(--gold)" }}>ON</div><div style={{ ...st, textAlign: "right" }}>OFF</div>
            {d.onoff.map((r, i) => [
              <div key={`n${i}`} style={{ minWidth: 0, ...line(i) }}>{nm(r)}</div>,
              <div key={`a${i}`} style={{ fontFamily: OSW, fontSize: 14.5, textAlign: "right", ...line(i) }}>{r[2]}-{r[3]} <span style={{ fontSize: 12.5 }}>{diff(r[2] - r[3])}</span></div>,
              <div key={`b${i}`} style={{ fontFamily: OSW, fontSize: 14.5, textAlign: "right", color: "rgba(255,255,255,0.6)", ...line(i) }}>{r[4]}-{r[5]} <span style={{ fontSize: 12.5 }}>{diff(r[4] - r[5])}</span></div>,
            ])}
          </div>
        </div>
      )}

      {d.run && (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
          <div style={{ ...box, borderColor: "rgba(74,222,128,0.35)" }}>
            <div style={st}>{their.toUpperCase()} BEST RUN</div>
            <div style={{ fontFamily: OSW, fontWeight: 700, fontSize: 30, color: "#4ade80", lineHeight: 1.1, marginTop: 6 }}>{d.run.for[0]}-0</div>
            <div style={{ fontFamily: SANS, fontSize: 12.5, color: "rgba(255,255,255,0.6)", marginTop: 4 }}>{Q[Math.min(d.run.for[1], 4) - 1] || "Overtime"} quarter vs {d.run.for[2] || "opponent"}</div>
          </div>
          <div style={{ ...box, borderColor: "rgba(248,113,113,0.35)" }}>
            <div style={st}>WORST RUN AGAINST</div>
            <div style={{ fontFamily: OSW, fontWeight: 700, fontSize: 30, color: "#f87171", lineHeight: 1.1, marginTop: 6 }}>0-{d.run.ag[0]}</div>
            <div style={{ fontFamily: SANS, fontSize: 12.5, color: "rgba(255,255,255,0.6)", marginTop: 4 }}>{Q[Math.min(d.run.ag[1], 4) - 1] || "Overtime"} quarter vs {d.run.ag[2] || "opponent"}</div>
          </div>
        </div>
      )}

      <div style={box}>
        <div style={label}>Late and close</div>
        <div style={sub}>The second half of the 4th quarter and overtime, with the score within 6. {d.clutchGames ? `${d.clutchGames} game${d.clutchGames === 1 ? "" : "s"} got there.` : "No game on film has gotten there yet."}</div>
        {d.clutch && d.clutch.length > 0 && (
          <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) 44px 54px 54px 40px", gap: 6, alignItems: "center" }}>
            <div />{["PTS", "FG", "FT", "TO"].map((h) => <div key={h} style={{ ...st, textAlign: "right" }}>{h}</div>)}
            {d.clutch.map((r, i) => [
              <div key={`n${i}`} style={{ minWidth: 0, ...line(i) }}>{shortNm(r)}</div>,
              <div key={`p${i}`} style={{ fontFamily: OSW, fontSize: 15, textAlign: "right", color: "var(--gold)", ...line(i) }}>{r[2]}</div>,
              <div key={`f${i}`} style={{ fontFamily: SANS, fontSize: 13.5, textAlign: "right", ...line(i) }}>{r[3]}-{r[4]}</div>,
              <div key={`t${i}`} style={{ fontFamily: SANS, fontSize: 13.5, textAlign: "right", ...line(i) }}>{r[5]}-{r[6]}</div>,
              <div key={`o${i}`} style={{ fontFamily: SANS, fontSize: 13.5, textAlign: "right", ...line(i) }}>{r[7]}</div>,
            ])}
          </div>
        )}
      </div>

      {(fl.foul.length > 0 || fl.never.length > 0) && (
        <div style={{ ...box, borderColor: "rgba(201,164,74,0.35)" }}>
          <div style={{ ...label, color: "var(--gold)" }}>Who to foul late</div>
          <div style={sub}>{their} late-game players by free throws, this season and last together.</div>
          {[["Foul him", fl.foul, "#4ade80"], ["Do not foul", fl.never, "#f87171"]].filter(([, list]) => list.length).map(([title, list, col]) => (
            <div key={title} style={{ marginTop: 6 }}>
              <div style={{ fontFamily: OSW, fontSize: 12, letterSpacing: 1.5, textTransform: "uppercase", color: col, marginBottom: 2 }}>{title}</div>
              {list.map((x, i) => (
                <div key={i} style={{ display: "flex", justifyContent: "space-between", gap: 10, alignItems: "center", ...line(i) }}>
                  <div style={{ minWidth: 0 }}>{nm([x.num, x.name])}<span style={{ fontFamily: SANS, fontSize: 12, color: "rgba(255,255,255,0.5)" }}>{x.now} this year{x.last ? `, ${x.last} last year` : ""}</span></div>
                  <div style={{ fontFamily: OSW, fontWeight: 700, fontSize: 20, color: col, flexShrink: 0 }}>{x.pct}%</div>
                </div>
              ))}
            </div>
          ))}
        </div>
      )}

      {d.first && d.first.length > 0 && (
        <div style={box}>
          <div style={label}>First shot out of a break</div>
          <div style={sub}>Who takes {their.toLowerCase()} first shot after a timeout or to open a quarter. Made-tried.</div>
          {d.first.map((r, i) => <div key={i} style={{ display: "flex", justifyContent: "space-between", gap: 10, alignItems: "center", ...line(i) }}><div style={{ minWidth: 0 }}>{nm(r)}</div><div style={{ fontFamily: OSW, fontSize: 15, flexShrink: 0 }}>{r[2]}-{r[3]}</div></div>)}
        </div>
      )}

      {d.fouls && d.fouls.length > 0 && (
        <div style={box}>
          <div style={label}>Foul trouble</div>
          <div style={sub}>Who picks up fouls, and who had 2 by halftime.</div>
          {d.fouls.map((r, i) => (
            <div key={i} style={{ display: "flex", justifyContent: "space-between", gap: 10, alignItems: "center", ...line(i) }}>
              <div style={{ minWidth: 0 }}>{nm(r)}<span style={{ fontFamily: SANS, fontSize: 12, color: "rgba(255,255,255,0.5)" }}>{r[3] ? `2 by halftime in ${r[3]} of ${r[4]} game${r[4] === 1 ? "" : "s"}` : "No early trouble yet"}{r[5] ? ` · fouled out ${r[5]}` : ""}</span></div>
              <div style={{ textAlign: "right", flexShrink: 0 }}><div style={{ fontFamily: OSW, fontSize: 17, color: r[2] >= 3 ? "#f87171" : "#fff" }}>{r[2].toFixed(1)}</div><div style={st}>A GAME</div></div>
            </div>
          ))}
        </div>
      )}

      {d.ast && d.ast.length > 0 && (
        <div style={box}>
          <div style={label}>Makes his own shot or needs a pass</div>
          <div style={sub}>How many of his made baskets came off an assist.</div>
          <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) 84px 84px", gap: 6, alignItems: "center" }}>
            <div /><div style={{ ...st, textAlign: "right" }}>2s ASSISTED</div><div style={{ ...st, textAlign: "right" }}>3s ASSISTED</div>
            {d.ast.map((r, i) => [
              <div key={`n${i}`} style={{ minWidth: 0, ...line(i) }}>{nm(r)}</div>,
              <div key={`a${i}`} style={{ fontFamily: SANS, fontSize: 13.5, textAlign: "right", color: r[3] ? "#fff" : "rgba(255,255,255,0.3)", ...line(i) }}>{r[3] ? `${r[2]} of ${r[3]}` : "none"}</div>,
              <div key={`b${i}`} style={{ fontFamily: SANS, fontSize: 13.5, textAlign: "right", color: r[5] ? "#fff" : "rgba(255,255,255,0.3)", ...line(i) }}>{r[5] ? `${r[4]} of ${r[5]}` : "none"}</div>,
            ])}
          </div>
        </div>
      )}
    </div>
  );
}
function TeamProfile({ t, us, part }) {
  const play = part === "play";
  const [side, setSide] = useState("for");
  const m = t.sum;
  if (!m) return null;
  const n = m.n || 1, f = m.for, a = m.ag;
  const st = { fontFamily: OSW, fontSize: 9.5, letterSpacing: 1, color: "rgba(255,255,255,0.45)" };
  const tiles = [["POINTS A GAME", per(f[0], n)], ["POINTS ALLOWED", per(a[0], n)], ["POSSESSIONS", m.pace ? Math.round(m.pace) : ""]];
  const cmp = [["Field goals", `${f[1]}-${f[2]}`, `${a[1]}-${a[2]}`], ["3 pointers", `${f[3]}-${f[4]}`, `${a[3]}-${a[4]}`], ["Free throws", `${f[5]}-${f[6]}`, `${a[5]}-${a[6]}`],
    ["Rebounds a game", per(f[7] + f[8], n), per(a[7] + a[8], n)], ["Off. rebounds", per(f[7], n), per(a[7], n)], ["Assists a game", per(f[9], n), per(a[9], n)], ["Steals a game", per(f[10], n), per(a[10], n)], ["Turnovers a game", per(f[12], n), per(a[12], n)]];
  const seg = (on) => ({ fontFamily: OSW, fontSize: 11.5, letterSpacing: 1.2, textTransform: "uppercase", padding: "7px 12px", borderRadius: 999, cursor: "pointer", border: `1px solid ${on ? "rgba(201,164,74,0.7)" : "rgba(255,255,255,0.14)"}`, background: on ? "rgba(201,164,74,0.16)" : "transparent", color: on ? "var(--gold)" : "rgba(255,255,255,0.65)" });
  const box = { border: "1px solid rgba(255,255,255,0.09)", borderRadius: 14, padding: 14, background: "rgba(255,255,255,0.025)" };
  return (
    <div className="sc-cols" style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 12 }}>
      {!play && m.keys && m.keys.length > 0 && (
        <div className="sc-span" style={{ ...box, borderColor: "rgba(201,164,74,0.35)", background: "linear-gradient(160deg,rgba(132,0,54,0.32),rgba(20,0,11,0.6))" }}>
          <div style={{ ...label, color: "var(--gold)", marginBottom: 10 }}>What the film says</div>
          <Keys keys={m.keys} />
        </div>
      )}
      {!play && !t.self && <UsVsThem t={t} us={us} />}
      {play && <HowTheyPlay t={t} />}
      {!play && <LastTime t={t} />}
      <div style={{ display: play ? "none" : "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8 }}>
        {tiles.map(([k, v]) => <div key={k} style={{ background: "rgba(201,164,74,0.08)", border: "1px solid rgba(201,164,74,0.22)", borderRadius: 12, padding: "12px 4px", textAlign: "center" }}><div style={{ fontFamily: OSW, fontWeight: 700, fontSize: 26, color: "var(--gold)", lineHeight: 1 }}>{v}</div><div style={{ ...st, marginTop: 6 }}>{k}</div></div>)}
      </div>
      <div style={{ ...box, display: play ? "none" : "block" }}>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 76px 76px", gap: 6, alignItems: "center" }}>
          <div style={label}>Team numbers</div><div style={{ ...st, textAlign: "right", color: "var(--gold)" }}>THEM</div><div style={{ ...st, textAlign: "right" }}>OPPONENTS</div>
          {cmp.map(([k, x, y]) => [
            <div key={k} style={{ fontFamily: SANS, fontSize: 13.5, color: "rgba(255,255,255,0.7)", borderTop: "1px solid rgba(255,255,255,0.06)", paddingTop: 7 }}>{k}</div>,
            <div key={k + "x"} style={{ fontFamily: OSW, fontSize: 15.5, color: "#fff", textAlign: "right", borderTop: "1px solid rgba(255,255,255,0.06)", paddingTop: 7 }}>{x}</div>,
            <div key={k + "y"} style={{ fontFamily: OSW, fontSize: 15.5, color: "rgba(255,255,255,0.55)", textAlign: "right", borderTop: "1px solid rgba(255,255,255,0.06)", paddingTop: 7 }}>{y}</div>,
          ])}
        </div>
      </div>
      <div style={{ ...box, display: play ? "none" : "block" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
          <div style={label}>Shot map</div>
          <div style={{ display: "flex", gap: 6 }}><button style={seg(side === "for")} onClick={() => setSide("for")}>{t.self ? "Our shots" : "Their shots"}</button><button style={seg(side === "ag")} onClick={() => setSide("ag")}>{t.self ? "Shots we give up" : "Shots they give up"}</button></div>
        </div>
        <ShotCourt z={side === "for" ? m.zf : m.za} />
      </div>
      {play && m.lineups && m.lineups.length > 0 && (
        <div style={box}>
          <div style={{ ...label, marginBottom: 4 }}>{t.self ? "Fives we play most" : "Fives they play most"}</div>
          {m.lineups.map((l, i) => (
            <div key={i} style={{ display: "flex", gap: 10, alignItems: "center", padding: "9px 0", borderTop: i ? "1px solid rgba(255,255,255,0.06)" : 0 }}>
              <div style={{ flex: 1, minWidth: 0, fontFamily: SANS, fontSize: 13.5, color: "rgba(255,255,255,0.85)", lineHeight: 1.4 }}>{l.p.map((x) => { const w = x.split(" "); return w.length > 1 ? `${w[0][0]}. ${w.slice(1).join(" ")}` : x; }).join(", ")}</div>
              <div style={{ textAlign: "right", flexShrink: 0 }}>
                <div style={{ fontFamily: OSW, fontSize: 16, color: l.pf >= l.pa ? "#4ade80" : "#f87171" }}>{l.pf}-{l.pa}</div>
                <div style={st}>{l.poss} POSSESSIONS</div>
              </div>
            </div>
          ))}
        </div>
      )}
      {play && m.pairs && m.pairs.length > 0 && (
        <div style={box}>
          <div style={{ ...label, marginBottom: 4 }}>Who finds who</div>
          {m.pairs.map(([x, y, c], i) => <div key={i} style={{ fontFamily: SANS, fontSize: 13.5, color: "rgba(255,255,255,0.85)", padding: "7px 0", borderTop: i ? "1px solid rgba(255,255,255,0.06)" : 0 }}><b style={{ color: "var(--gold)", fontFamily: OSW, fontSize: 16, marginRight: 8 }}>{c}</b>{x} to {y}</div>)}
        </div>
      )}
    </div>
  );
}
// One page to print for the locker room or the bus: everything the film says about one opponent.
// Opens in its own window and prints (same way the coach's report prints). Light page, black ink.
function sheetCourt(z, title) {
  const tot = Object.values(z).reduce((t, v) => t + v[1], 0) || 1;
  const fill = (k) => (z[k][1] ? `rgba(132,0,54,${(0.08 + Math.min(z[k][1] / tot, 0.5) * 1.1).toFixed(2)})` : "#fff");
  const T = (x, y, k, name, fs = 16) => `<text x="${x}" y="${y}" text-anchor="middle" font-size="${fs}" font-weight="700" fill="#111">${z[k][0]}-${z[k][1]}</text>${name ? `<text x="${x}" y="${y + 10}" text-anchor="middle" font-size="8" letter-spacing="1" fill="#444">${name}</text>` : ""}`;
  const arc = "M30,0 L30,70 A130,130 0 0 0 270,70 L270,0 Z";
  return `<div class="court"><div class="ct">${title}</div><svg viewBox="0 0 300 232" xmlns="http://www.w3.org/2000/svg" font-family="Arial,Helvetica,sans-serif">
<rect x="0" y="0" width="300" height="232" fill="#fff"/><rect x="0" y="70" width="95" height="162" fill="${fill("wing3")}"/><rect x="205" y="70" width="95" height="162" fill="${fill("wing3")}"/><rect x="95" y="70" width="110" height="162" fill="${fill("top3")}"/>
<rect x="0" y="0" width="30" height="70" fill="${fill("corner3")}"/><rect x="270" y="0" width="30" height="70" fill="${fill("corner3")}"/>
<path d="${arc}" fill="#fff"/><path d="${arc}" fill="${fill("mid")}" stroke="#333" stroke-width="1.2"/>
<rect x="108" y="0" width="84" height="112" fill="#fff"/><rect x="108" y="0" width="84" height="112" fill="${fill("paint")}" stroke="#333" stroke-width="1.2"/>
<circle cx="150" cy="24" r="27" fill="#fff"/><circle cx="150" cy="24" r="27" fill="${fill("rim")}" stroke="#333" stroke-width="1.2"/>
<rect x="0.6" y="0.6" width="298.8" height="230.8" fill="none" stroke="#333" stroke-width="1.2"/>
${T(150, 24, "rim", "RIM")}${T(150, 80, "paint", "PAINT")}${T(150, 134, "mid", "MID RANGE")}${T(150, 192, "top3", "TOP 3")}${T(48, 170, "wing3", "WING 3s")}${T(252, 170, "wing3", "WING 3s")}${T(15, 30, "corner3", "", 10.5)}${T(285, 30, "corner3", "", 10.5)}
</svg></div>`;
}
function sheetHtml(t, game, coachKeys) {
  const esc = (v) => String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const m = t.sum || { n: t.games.length, for: [], ag: [], keys: [], lineups: [], pairs: [], zf: null, za: null, pace: 0 };
  const n = m.n || 1, f = m.for, a = m.ag;
  const wins = t.games.filter((g) => g.sf > g.sa).length;
  const when = game ? `${dayLabel(game)} · ${game.time} · ${game.home ? "Kobe Bryant Gymnasium" : (game.venue || "Away")}` : "";
  const li = (arr) => arr.map((k) => `<li>${esc(k)}</li>`).join("");
  const cmp = f.length ? [["Points a game", per(f[0], n), per(a[0], n)], ["Field goals", `${f[1]}-${f[2]}`, `${a[1]}-${a[2]}`], ["3 pointers", `${f[3]}-${f[4]}`, `${a[3]}-${a[4]}`], ["Free throws", `${f[5]}-${f[6]}`, `${a[5]}-${a[6]}`],
    ["Rebounds a game", per(f[7] + f[8], n), per(a[7] + a[8], n)], ["Off. rebounds a game", per(f[7], n), per(a[7], n)], ["Assists a game", per(f[9], n), per(a[9], n)], ["Steals a game", per(f[10], n), per(a[10], n)], ["Turnovers a game", per(f[12], n), per(a[12], n)]] : [];
  const players = t.players.slice(0, 11).map((r) => {
    const gp = r[16] || 1, x = r[18];
    return `<tr><td class="n">${esc(r[0])}</td><td><b>${esc(r[1])}</b></td><td>${r[16]}</td><td><b>${per(r[2], gp)}</b></td><td>${r[3]}-${r[4]}</td><td>${r[5]}-${r[6]}</td><td>${r[7]}-${r[8]}</td><td>${per(r[9] + r[10], gp)}</td><td>${per(r[11], gp)}</td><td>${per(r[12], gp)}</td><td>${per(r[14], gp)}</td><td class="nt">${x ? esc(playerTags(r, x).join(". ")) : ""}</td></tr>`;
  }).join("");
  const short = (x) => { const w = x.split(" "); return w.length > 1 ? `${w[0][0]}. ${w.slice(1).join(" ")}` : x; };
  const fives = (m.lineups || []).map((l) => `<tr><td>${esc(l.p.map(short).join(", "))}</td><td class="r"><b>${l.pf}-${l.pa}</b></td><td class="r">${l.poss} poss.</td></tr>`).join("");
  const pairs = (m.pairs || []).map(([x, y, c]) => `<tr><td>${esc(x)} to ${esc(y)}</td><td class="r"><b>${c}</b> assists</td></tr>`).join("");
  const games = t.games.map((g) => `<tr><td>${esc(g.d)}</td><td>${esc(g.opp || "Opponent")}</td><td class="r"><b>${g.sf > g.sa ? "W" : "L"} ${g.sf}-${g.sa}</b></td></tr>`).join("");
  return `<!doctype html><html><head><meta charset="utf-8"><title>Scout sheet: ${esc(t.team)}</title>
<style>@page{size:letter;margin:0.4in}*{box-sizing:border-box}body{font-family:Arial,Helvetica,sans-serif;color:#111;margin:18px;font-size:11.5px;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.top{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:3px solid #840036;padding-bottom:6px}h1{font-size:23px;margin:0}h1 span{color:#840036}.when{color:#444;font-size:12px;margin-top:3px}.tag{font-size:10px;letter-spacing:.12em;text-transform:uppercase;color:#555;text-align:right}
h2{font-size:10.5px;letter-spacing:.14em;text-transform:uppercase;color:#840036;border-bottom:1.5px solid #c9a44a;padding-bottom:3px;margin:12px 0 5px}
ol{margin:0;padding-left:18px}li{margin:2px 0;font-size:12.5px}table{width:100%;border-collapse:collapse}th{font-size:9px;letter-spacing:.08em;text-transform:uppercase;color:#555;text-align:center;padding:3px 4px;border-bottom:1px solid #999}td{padding:3.5px 4px;border-bottom:1px solid #ddd;text-align:center}td:nth-child(2),th:nth-child(2){text-align:left}.n{font-weight:700;color:#840036}.nt{text-align:left;font-size:10.5px;color:#333}.r{text-align:right;white-space:nowrap}
.cols{display:grid;grid-template-columns:1fr 1fr;gap:16px}.cols3{display:grid;grid-template-columns:1.25fr 1fr 1fr;gap:16px}.plain td{text-align:left}.plain td.r{text-align:right;white-space:nowrap}.plain td:first-child{text-align:left}
.court{text-align:center}.court svg{width:100%;max-width:215px}.ct{font-size:9px;letter-spacing:.1em;text-transform:uppercase;color:#555;margin-bottom:3px}.courts{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.foot{margin-top:10px;font-size:9.5px;color:#666}.keys2{background:#f7f1f3;border-left:4px solid #840036;padding:6px 10px}
@media print{body{margin:0}}</style></head><body>
<div class="top"><div><h1>Lower Merion <span>${game ? (game.home || game.neutral ? "vs" : "at") : "vs"} ${esc(t.team)}</span></h1><div class="when">${esc(when)}</div></div><div class="tag">Film scout sheet<br>${m.n} game${m.n === 1 ? "" : "s"} on Hudl · ${wins}-${t.games.length - wins}</div></div>
${m.keys && m.keys.length ? `<h2>What the film says</h2><div class="keys2"><ol>${li(m.keys)}</ol></div>` : ""}
${coachKeys && coachKeys.length ? `<h2>Our keys to the game</h2><ol>${li(coachKeys)}</ol>` : ""}
<h2>Their players</h2><table><tr><th>#</th><th>Player</th><th>GP</th><th>PPG</th><th>FG</th><th>3PT</th><th>FT</th><th>REB</th><th>AST</th><th>STL</th><th>TO</th><th style="text-align:left">Notes</th></tr>${players}</table>
<div class="cols" style="margin-top:2px"><div><h2>Team numbers</h2><table class="plain"><tr><th style="text-align:left"></th><th style="text-align:right">Them</th><th style="text-align:right">Opponents</th></tr>${cmp.map(([k, x, y]) => `<tr><td>${k}</td><td class="r"><b>${x}</b></td><td class="r">${y}</td></tr>`).join("")}</table></div>
<div><h2>Shot maps, made-tried</h2><div class="courts">${m.zf ? sheetCourt(m.zf, "Their shots") : ""}${m.za ? sheetCourt(m.za, "Shots they give up") : ""}</div></div></div>
<div class="cols3">${fives ? `<div><h2>Fives they play most</h2><table class="plain">${fives}</table></div>` : "<div></div>"}${pairs ? `<div><h2>Who finds who</h2><table class="plain">${pairs}</table></div>` : "<div></div>"}<div><h2>Games on film</h2><table class="plain">${games}</table></div></div>
<div class="foot">From the films on our Hudl this season. Shooting is made-tried. Rebounds, assists, steals and turnovers are per game. Coaches only.</div>
<script>window.onload=function(){setTimeout(function(){window.print()},250)}</script></body></html>`;
}
// The film of one game on Hudl (opens for a coach who is signed in to Hudl).
const hudlLink = (ev) => { try { return `https://app.hudl.com/watch/team/93005/analyze?v=${encodeURIComponent(btoa(`Video${ev}`))}&team=93005`; } catch { return ""; } };
// The best players across every opponent we have film on. A player needs 2 games unless his team has only 1.
const LEAD = [["Points", (r) => r[2]], ["Rebounds", (r) => r[9] + r[10]], ["Assists", (r) => r[11]], ["Steals", (r) => r[12]], ["3s made", (r) => r[5]]];
function Leaders({ boxes, onPick }) {
  const [cat, setCat] = useState(0);
  const all = [];
  for (const t of boxes.teams) for (const r of t.players) if (r[16] >= 2 || (t.games.length === 1 && r[16] === 1)) all.push({ t, r, v: LEAD[cat][1](r) / (r[16] || 1) });
  const top = all.sort((a, b) => b.v - a.v).slice(0, 12);
  const max = top.length ? top[0].v || 1 : 1;
  const chipS = (on) => ({ fontFamily: OSW, fontSize: 12, letterSpacing: 1.2, textTransform: "uppercase", padding: "7px 12px", borderRadius: 999, cursor: "pointer", border: `1px solid ${on ? "rgba(201,164,74,0.7)" : "rgba(255,255,255,0.14)"}`, background: on ? "rgba(201,164,74,0.16)" : "transparent", color: on ? "var(--gold)" : "rgba(255,255,255,0.65)" });
  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 10 }}>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>{LEAD.map(([n], i) => <button key={n} style={chipS(cat === i)} onClick={() => setCat(i)}>{n}</button>)}</div>
      <div className="sc-lead" style={{ border: "1px solid rgba(255,255,255,0.09)", borderRadius: 14, overflow: "hidden" }}>
        {top.map(({ t, r, v }, i) => (
          <button key={t.slug + r[0] + r[1]} onClick={() => onPick(t.slug, r)} style={{ display: "flex", gap: 10, alignItems: "center", width: "100%", background: i % 2 ? "rgba(255,255,255,0.02)" : "none", border: 0, borderTop: i ? "1px solid rgba(255,255,255,0.06)" : 0, padding: "10px 12px", color: "#fff", cursor: "pointer", textAlign: "left" }}>
            <span style={{ fontFamily: OSW, fontSize: 14, color: "rgba(255,255,255,0.45)", width: 18, textAlign: "right" }}>{i + 1}</span>
            <Logo opp={t.team} size={30} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontFamily: OSW, fontSize: 15.5, textTransform: "uppercase", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}><span style={{ color: "var(--gold)", marginRight: 6 }}>{r[0]}</span>{r[1]}</div>
              <div style={{ height: 5, borderRadius: 3, background: "rgba(255,255,255,0.08)", marginTop: 5, overflow: "hidden" }}><div style={{ width: `${(100 * v) / max}%`, height: "100%", background: "linear-gradient(90deg,#840036,#c9a44a)" }} /></div>
              <div style={{ fontFamily: SANS, fontSize: 11.5, color: "rgba(255,255,255,0.45)", marginTop: 4 }}>{t.team} · {r[16]} game{r[16] === 1 ? "" : "s"}</div>
            </div>
            <div style={{ fontFamily: OSW, fontWeight: 700, fontSize: 22, color: "var(--gold)", minWidth: 44, textAlign: "right" }}>{v.toFixed(1)}</div>
          </button>
        ))}
      </div>
      <div style={{ fontFamily: SANS, fontSize: 12, color: "rgba(255,255,255,0.4)" }}>Per game, from the films on our Hudl. Tap a player for his profile.</div>
    </div>
  );
}
// A Central League team we have no film on yet this season (Adam, 12/11: "just say 0 games"): what we
// do have, last season's games against us and their top scorers last year.
function NoFilmYet({ t }) {
  const box = { border: "1px solid rgba(255,255,255,0.09)", borderRadius: 14, padding: 14, background: "rgba(255,255,255,0.025)" };
  const st = { fontFamily: OSW, fontSize: 9.5, letterSpacing: 1, color: "rgba(255,255,255,0.45)" };
  return (
    <div className="sc-cols" style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 12 }}>
      <div className="sc-span" style={{ ...box, borderColor: "rgba(201,164,74,0.35)" }}>
        <div style={{ fontFamily: OSW, fontSize: 18, textTransform: "uppercase", letterSpacing: 0.5 }}>0 games on film yet</div>
        <div style={{ fontFamily: SANS, fontSize: 13.5, color: "rgba(255,255,255,0.65)", marginTop: 6, lineHeight: 1.5 }}>We don't have a {t.team} game from this season on Hudl yet. New films are pulled Sunday and Wednesday nights, and this page fills in by itself when one comes in.</div>
      </div>
      <LastTime t={t} />
      {Array.isArray(t.lastLeaders) && t.lastLeaders.length > 0 && (
        <div style={box}>
          <div style={label}>Their top scorers last season</div>
          <div style={{ fontFamily: SANS, fontSize: 12.5, color: "rgba(255,255,255,0.5)", lineHeight: 1.45, margin: "4px 0 8px" }}>From {t.lastGames} of their 2025-26 games on our Hudl. Seniors from last year have graduated.</div>
          {t.lastLeaders.map(([num, name, gp, ppg], i) => (
            <div key={i} style={{ display: "flex", gap: 10, alignItems: "center", padding: "8px 0", borderTop: i ? "1px solid rgba(255,255,255,0.06)" : 0 }}>
              <span style={{ fontFamily: OSW, fontSize: 15, color: "var(--gold)", minWidth: 26 }}>{num}</span>
              <span style={{ flex: 1, minWidth: 0, fontFamily: SANS, fontSize: 14, color: "rgba(255,255,255,0.88)" }}>{name}</span>
              <span style={{ textAlign: "right" }}><span style={{ fontFamily: OSW, fontSize: 17, color: "#fff" }}>{Number(ppg).toFixed(1)}</span><span style={{ ...st, marginLeft: 6 }}>PPG · {gp} GP</span></span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
function BoxScores({ boxes, initial, onSheet, onPicture, initialPick }) {
  const [pick, setPick] = useState(initialPick || null);
  const [slug, setSlug] = useState(initial || (boxes.teams[0] ? boxes.teams[0].slug : ""));
  const [part, setPart] = useState(initialPick ? "players" : "overview");
  const teamList = boxes.usTeam ? [...boxes.teams, boxes.usTeam] : boxes.teams;
  const t = teamList.find((x) => x.slug === slug) || teamList[0];
  if (!t) return null;
  const PARTS = [["overview", "Overview"], ["players", "Players"], ["play", t.self ? "How we play" : "How they play"], ["games", "Games"]];
  const tabS = (on) => ({ fontFamily: OSW, fontSize: 12.5, letterSpacing: 1.2, textTransform: "uppercase", padding: "10px 4px", borderRadius: 10, cursor: "pointer", border: `1px solid ${on ? "rgba(201,164,74,0.7)" : "rgba(255,255,255,0.12)"}`, background: on ? "rgba(201,164,74,0.16)" : "rgba(255,255,255,0.02)", color: on ? "var(--gold)" : "rgba(255,255,255,0.7)" });
  const wins = t.games.filter((g) => g.sf > g.sa).length;
  const hasFilm = t.games.length > 0 || !!t.self;
  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 12 }}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(96px, 1fr))", gap: 8 }}>
        {teamList.map((x) => {
          const on = x.slug === t.slug;
          return (
            <button key={x.slug} onClick={() => setSlug(x.slug)} style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 6, padding: "10px 6px 9px", borderRadius: 12, cursor: "pointer", background: on ? "rgba(201,164,74,0.14)" : "rgba(255,255,255,0.03)", border: `1px solid ${on ? "rgba(201,164,74,0.7)" : "rgba(255,255,255,0.1)"}`, color: on ? "var(--gold)" : "#fff" }}>
              <Logo opp={x.team} size={38} />
              <span style={{ fontFamily: OSW, fontSize: 12, letterSpacing: 0.8, textTransform: "uppercase", textAlign: "center", lineHeight: 1.15 }}>{x.team}</span>
              <span style={{ fontFamily: SANS, fontSize: 11, color: "rgba(255,255,255,0.5)" }}>{x.self ? "Self scout" : `${x.games.length} game${x.games.length === 1 ? "" : "s"}`}</span>
            </button>
          );
        })}
      </div>
      <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
        <Logo opp={t.team} size={40} />
        <div>
          <div style={{ fontFamily: OSW, fontSize: 20, textTransform: "uppercase", letterSpacing: 1 }}>{t.team}</div>
          <div style={label}>{t.games.length ? `${t.games.length} game${t.games.length === 1 ? "" : "s"} on Hudl · ${wins}-${t.games.length - wins} in them` : "No film yet this season"}</div>
        </div>
        {onSheet && !t.self && t.games.length > 0 && (
          <div style={{ marginLeft: "auto", display: "flex", gap: 6, flexWrap: "wrap", justifyContent: "flex-end" }}>
            {onPicture && <button style={btn(true, true)} onClick={() => onPicture(t)}>Save as picture</button>}
            <button style={btn(false, true)} onClick={() => onSheet(t)}>Print</button>
          </div>
        )}
      </div>
      {!t.games.length && !t.self && <NoFilmYet t={t} />}
      {(t.games.length > 0 || t.self) && <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 6 }}>
        {PARTS.map(([k, n]) => <button key={k} style={tabS(part === k)} onClick={() => setPart(k)}>{n}</button>)}
      </div>}
      {(t.games.length > 0 || t.self) && (part === "overview" || part === "play") && <TeamProfile key={t.slug + part} t={t} us={boxes.us} part={part} />}
      {hasFilm && part === "players" && <div style={label}>Top scorers · tap for a profile</div>}
      <div className="sc-top" style={{ display: hasFilm && part === "players" ? "grid" : "none", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 8 }}>
        {t.players.slice(0, 5).map((r, i) => (
          <button key={i} onClick={() => setPick(r)} style={{ textAlign: "left", cursor: "pointer", borderRadius: 14, padding: "12px 10px 11px", border: "1px solid rgba(201,164,74,0.3)", background: "linear-gradient(160deg,rgba(132,0,54,0.45),rgba(20,0,11,0.9))", color: "#fff", minWidth: 0 }}>
            <div style={{ fontFamily: OSW, fontWeight: 700, fontSize: 26, color: "var(--gold)", lineHeight: 1 }}>#{r[0]}</div>
            <div style={{ fontFamily: OSW, fontSize: 14, textTransform: "uppercase", marginTop: 6, lineHeight: 1.15, overflow: "hidden", textOverflow: "ellipsis" }}>{r[1]}</div>
            <div style={{ fontFamily: SANS, fontSize: 12.5, color: "rgba(255,255,255,0.7)", marginTop: 6 }}><b style={{ color: "#fff" }}>{per(r[2], r[16])}</b> pts a game</div>
          </button>
        ))}
      </div>
      {hasFilm && part === "players" && <div style={label}>Totals for those games · tap a name</div>}
      {hasFilm && part === "players" && <BoxTable rows={t.players} season onPick={setPick} />}
      {pick && <PlayerCard team={t} row={pick} onClose={() => setPick(null)} />}
      {hasFilm && part === "games" && <div className="sc-cols" style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 12 }}>{t.games.map((g, i) => (
        <div key={i} style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 6, marginTop: 6 }}>
          <div style={{ fontFamily: OSW, fontSize: 16, letterSpacing: 0.5 }}>{g.d}: {t.team} {g.sf}, {g.opp || "Opponent"} {g.sa} <span style={{ color: g.sf > g.sa ? "#4ade80" : "#f87171" }}>{g.sf > g.sa ? "W" : "L"}</span></div>
          <div style={{ fontFamily: SANS, fontSize: 12, color: "rgba(255,255,255,0.45)" }}>Film: {g.title}{g.full ? "" : " · not fully tagged, numbers are short"}{g.ev ? <> · <a href={hudlLink(g.ev)} target="_blank" rel="noopener noreferrer" style={{ color: "var(--gold)" }}>Watch on Hudl</a></> : null}</div>
          <BoxTable rows={g.rows} team={g.team} onPick={(r) => setPick(t.players.find((q) => q[0] === r[0] && q[1] === r[1]) || null)} />
        </div>
      ))}</div>}
      {hasFilm && <div style={{ fontFamily: SANS, fontSize: 12, color: "rgba(255,255,255,0.4)" }}>* = starter. From the films on our Hudl. Updated {whenText(boxes.updated_at)}.</div>}
    </div>
  );
}

// Coach sign ins (Adam only: the API sends the log to the admin password or Adam's own). One row per
// coach with their last sign in, then the most recent sign ins. A sign in = first use of a coach tool
// (Scouting, Practice plans, Team Playbook) in 20 minutes.
const whenText = (iso) => {
  const d = new Date(iso);
  if (isNaN(d)) return "";
  return d.toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
};
function SignIns({ log, staff }) {
  const [all, setAll] = useState(false);
  const month = Date.now() - 30 * 864e5;
  const names = [...new Set([...staff, ...log.map((e) => e.name)])];
  const rows = names.map((name) => {
    const mine = log.filter((e) => e.name === name);
    return { name, last: mine[0], count: mine.filter((e) => Date.parse(e.at) >= month).length };
  }).sort((a, b) => (b.last ? Date.parse(b.last.at) : 0) - (a.last ? Date.parse(a.last.at) : 0));
  const recent = all ? log : log.slice(0, 25);
  const muted = { fontFamily: SANS, fontSize: 13, color: "rgba(255,255,255,0.5)" };
  return (
    <div style={card}>
      <div style={label}>Coach sign ins</div>
      <div style={{ ...muted, margin: "4px 0 10px" }}>Only you can see this. Each line is a coach opening Scouting, Practice plans or the Team Playbook coach page with their password.</div>
      <div style={{ display: "grid", gap: 6 }}>
        {rows.map((r) => (
          <div key={r.name} style={{ display: "grid", gridTemplateColumns: "minmax(70px, 0.7fr) 1.6fr auto", gap: 8, alignItems: "baseline", borderBottom: "1px solid rgba(255,255,255,0.06)", paddingBottom: 6 }}>
            <span style={{ fontFamily: SANS, fontSize: 15, color: "#fff" }}>{r.name}</span>
            <span style={{ fontFamily: SANS, fontSize: 13, color: r.last ? "rgba(255,255,255,0.75)" : "rgba(255,255,255,0.35)" }}>{r.last ? `${whenText(r.last.at)} · ${r.last.page}${r.last.device ? ` · ${r.last.device}` : ""}` : "Not yet"}</span>
            <span style={{ ...muted, whiteSpace: "nowrap" }}>{r.count} in 30 days</span>
          </div>
        ))}
      </div>
      {log.length > 0 && <>
        <div style={{ ...label, marginTop: 16 }}>Most recent</div>
        <div style={{ display: "grid", gap: 4, marginTop: 6 }}>
          {recent.map((e, i) => <div key={i} style={{ fontFamily: SANS, fontSize: 13, color: "rgba(255,255,255,0.7)" }}><span style={{ color: "#fff" }}>{e.name}</span> · {whenText(e.at)} · {e.page}{e.device ? ` · ${e.device}` : ""}</div>)}
        </div>
        {log.length > 25 && <button style={{ ...btn(false, true), marginTop: 10 }} onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${log.length}`}</button>}
      </>}
    </div>
  );
}

function Board({ keyCode, user, onOpen, onAuthFail, onKeyChange, onNight }) {
  const games = useMemo(() => gamesFrom(allGames), []);
  const [data, setData] = useState(null);
  const [err, setErr] = useState("");
  const [mine, setMine] = useState(false);
  const [hidePlayed, setHidePlayed] = useState(true);
  const [tab, setTab] = useState("games");
  const [openKey, setOpenKey] = useState("");
  const [teamSlug, setTeamSlug] = useState("");
  const [prevSlug, setPrevSlug] = useState("");
  const [teamView, setTeamView] = useState("team");
  const [leadPick, setLeadPick] = useState(null);
  const [find, setFind] = useState("");
  const [newName, setNewName] = useState("");
  const [setting, setSetting] = useState({});
  const [pic, setPic] = useState(null);
  const load = async () => { try { setData(await api(keyCode, user)); setErr(""); } catch (e) { if (e.message === "wrong_passcode") onAuthFail(); setErr(ERR[e.message] || "Couldn't load the board. Check your connection."); } };
  useEffect(() => { load(); }, []); // eslint-disable-line
  const staffRows = (data && data.staff) || DEFAULT_STAFF.map((name) => ({ name }));
  const staff = staffRows.map((c) => c.name);
  const isAdmin = !!(data && data.me && data.me.role === "admin");
  const asg = (key) => (data && data.assignments && data.assignments[key]) || NO_ASSIGN;
  const assign = async (key, patch) => {
    const next = { ...asg(key), ...patch };
    setData((d) => ({ ...d, assignments: { ...(d ? d.assignments : {}), [key]: next } }));
    try { const r = await api(keyCode, user, { action: "assign", slug: key, ...next }); setData((d) => ({ ...d, assignments: r.assignments })); }
    catch (e) { setErr(ERR[e.message] || "Couldn't save that."); load(); }
  };
  const staffAction = async (body) => {
    try {
      const r = await api(keyCode, user, body);
      setData((d) => ({ ...d, staff: r.staff }));
      // Changed your OWN password: keep this phone signed in with the new one.
      if ((body.action === "staff_set" || body.action === "staff_code") && body.name === user) {
        const mine = (r.staff || []).find((c) => c.name === user);
        if (mine && mine.code && onKeyChange) onKeyChange(mine.code);
      }
      setErr(""); return true;
    }
    catch (e) { setErr(ERR[e.message] || "Couldn't save the staff list."); return false; }
  };
  const shareText = () => staffRows.filter((c) => c.code).map((c) => `${c.name}: ${c.code}`).join("\n");
  const copyCodes = async () => { try { await navigator.clipboard.writeText(`Aces scouting, aceshoops.com/scouting\n${shareText()}`); setErr(""); } catch { setErr("Couldn't copy. Select the list and copy it by hand."); } };
  const rows = games.filter((g) => (!hidePlayed || !g.past) && (!mine || [asg(g.key)].some((a) => a.scout === user || a.helper === user)));
  const counts = {};
  for (const g of games) { const a = asg(g.key); if (a.scout) counts[a.scout] = (counts[a.scout] || 0) + 1; }
  const makePic = async () => {
    setErr("");
    try { setPic(await boardPicture(rows, asg, { mine: mine ? user : "", hidePlayed })); }
    catch { setErr("Couldn't make the picture. Try again."); }
  };
  const nextGame = games.find((g) => !g.past) || null;
  const nextKey = (nextGame || {}).key;
  const boxTeams = (data && data.boxes && data.boxes.teams) || [];
  // "Tumwater" on the schedule is the film's "Tumwater (WA)": the state in brackets doesn't matter
  const tk = (x) => String(x || "").toLowerCase().replace(/\([^)]*\)/g, " ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  const boxFor = (g) => boxTeams.find((t) => t.slug === g.slug || t.team.toLowerCase() === String(g.opp).toLowerCase()) || boxTeams.find((t) => tk(t.team) === tk(g.opp));
  const prevFor = (g) => (data && data.previews && data.previews[g.slug] ? g.slug : "");
  const openReport = (g) => onOpen(g, games.filter((x) => x.slug === g.slug && x.key !== g.key && data && data.reports && data.reports[x.key]));
  // The scout sheet for one team: the next game against them (or the last one) heads the page, and the
  // coaches' own keys from that game's report ride along when there are any.
  const sheetParts = async (t) => {
    const vs = games.filter((g) => g.slug === t.slug || String(g.opp).toLowerCase() === t.team.toLowerCase() || tk(g.opp) === tk(t.team));
    const game = vs.find((g) => !g.past) || vs[vs.length - 1] || null;
    let keys = [];
    try { if (game && data && data.reports && data.reports[game.key]) { const d = await api(keyCode, user, null, `?opp=${encodeURIComponent(game.key)}`); keys = ((d.report && d.report.keys) || []).filter(Boolean); } } catch { /* the sheet goes without them */ }
    return { game, keys };
  };
  const printSheet = async (t) => {
    const w = window.open("", "_blank");
    if (!w) { setErr("Allow pop-ups to print the scout sheet."); return; }
    const { game, keys } = await sheetParts(t);
    w.document.open(); w.document.write(sheetHtml(t, game, keys)); w.document.close();
  };
  const pictureSheet = async (t) => {
    setErr("");
    try { const { game, keys } = await sheetParts(t); setPic(await sheetPicture(t, game, keys)); }
    catch { setErr("Couldn't make the picture. Try again."); }
  };
  const goTeam = (slug) => { setTeamSlug(slug); setLeadPick(null); setTeamView("team"); setTab("teams"); };
  const goPrev = (slug) => { setPrevSlug(slug); setTab("previews"); };
  const TABS = [["games", "Games"], ["teams", "Teams"], ["previews", "Previews"], ["staff", "Staff"]];
  const chip = (on) => ({ fontFamily: OSW, fontSize: 12, letterSpacing: 1.5, textTransform: "uppercase", padding: "8px 14px", borderRadius: 999, cursor: "pointer", border: `1px solid ${on ? "rgba(201,164,74,0.7)" : "rgba(255,255,255,0.14)"}`, background: on ? "rgba(201,164,74,0.16)" : "transparent", color: on ? "var(--gold)" : "rgba(255,255,255,0.65)" });
  const statusChip = (st) => ({ fontFamily: OSW, fontSize: 10.5, letterSpacing: 1.2, textTransform: "uppercase", padding: "4px 9px", borderRadius: 999, color: STATUS_COLOR[st], border: `1px solid ${STATUS_COLOR[st]}`, whiteSpace: "nowrap", opacity: 0.95 });
  const na = nextGame ? asg(nextGame.key) : NO_ASSIGN;
  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 16 }}>
      <style>{`@media (max-width: 600px) { .sc-ctl { grid-template-columns: 1fr 1fr 1fr !important; } .sc-ctl > button { grid-column: 1 / -1; } .sc-ctl select { padding: 10px 8px !important; font-size: 14px !important; } .sc-hero-btns { grid-template-columns: 1fr !important; } }`}</style>

      {nextGame && (
        <div className="sc-hero" style={{ borderRadius: 18, overflow: "hidden", border: "1px solid rgba(201,164,74,0.4)", background: "linear-gradient(135deg,#8a0038 0%,#4a0020 55%,#1c000d 100%)", padding: "20px 18px 18px", position: "relative" }}>
          <div className="sc-hero-info">
          <div style={{ ...label, color: "var(--gold)", letterSpacing: 3 }}>Next game</div>
          <div style={{ display: "flex", gap: 14, alignItems: "center", marginTop: 10 }}>
            <Logo opp={nextGame.opp} size={64} />
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ fontFamily: OSW, fontWeight: 700, fontSize: 30, lineHeight: 1.05, textTransform: "uppercase", color: "#fff" }}><span style={{ color: "rgba(255,255,255,0.55)", marginRight: 8, fontWeight: 500 }}>{ha(nextGame)}</span>{nextGame.opp}</div>
              <div style={{ fontFamily: SANS, fontSize: 15, color: "rgba(255,255,255,0.8)", marginTop: 5 }}>{dayLabel(nextGame)} · {nextGame.time}</div>
            </div>
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", marginTop: 12 }}>
            <span style={{ ...statusChip(na.status), background: "rgba(0,0,0,0.3)" }}>{STATUS_LABEL[na.status]}</span>
            <span style={{ fontFamily: SANS, fontSize: 13.5, color: "rgba(255,255,255,0.75)" }}>{na.scout ? `Scout: ${na.scout}${na.helper ? `, with ${na.helper}` : ""}` : "No scout assigned yet"}</span>
          </div>
          </div>
          {boxFor(nextGame) && boxFor(nextGame).sum && boxFor(nextGame).sum.keys.length > 0 && (
            <div className="sc-hero-keys" style={{ marginTop: 14, padding: "12px 12px", borderRadius: 12, background: "rgba(0,0,0,0.28)", border: "1px solid rgba(255,255,255,0.1)" }}>
              <div style={{ ...label, color: "var(--gold)", marginBottom: 8 }}>What the film says · {boxFor(nextGame).sum.n} game{boxFor(nextGame).sum.n === 1 ? "" : "s"}</div>
              <Keys keys={boxFor(nextGame).sum.keys.slice(0, 3)} />
            </div>
          )}
          <div className="sc-hero-btns" style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 8, marginTop: 16 }}>
            <button style={{ ...btn(true), padding: "13px 12px" }} onClick={() => openReport(nextGame)}>Scouting report</button>
            {boxFor(nextGame) && <button style={{ ...btn(false), padding: "13px 12px", background: "rgba(0,0,0,0.3)", whiteSpace: "normal", lineHeight: 1.25 }} onClick={() => goTeam(boxFor(nextGame).slug)}>Players and box scores</button>}
            {prevFor(nextGame) && <button style={{ ...btn(false), padding: "13px 12px", background: "rgba(0,0,0,0.3)", whiteSpace: "normal", lineHeight: 1.25 }} onClick={() => goPrev(prevFor(nextGame))}>Season preview</button>}
            {boxFor(nextGame) && boxFor(nextGame).games.length > 0 && <button style={{ ...btn(false), padding: "13px 12px", background: "rgba(0,0,0,0.3)", whiteSpace: "normal", lineHeight: 1.25 }} onClick={() => printSheet(boxFor(nextGame))}>Print scout sheet</button>}
            {boxFor(nextGame) && boxFor(nextGame).games.length > 0 && <button style={{ ...btn(false), padding: "13px 12px", background: "rgba(0,0,0,0.3)", whiteSpace: "normal", lineHeight: 1.25 }} onClick={() => pictureSheet(boxFor(nextGame))}>Scout sheet as a picture</button>}

          </div>
        </div>
      )}

      <button onClick={onNight} style={{ ...card, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, textAlign: "left", cursor: "pointer", color: "#fff", borderColor: "rgba(201,164,74,0.45)", padding: "14px 16px" }}>
        <span style={{ minWidth: 0 }}>
          <span style={{ fontFamily: OSW, fontSize: 19, letterSpacing: 1, textTransform: "uppercase", display: "block" }}>Game night</span>
          <span style={{ fontFamily: SANS, fontSize: 13.5, color: "rgba(255,255,255,0.65)", display: "block", marginTop: 2 }}>The halftime report and who to foul, live from the Attitude Board.</span>
        </span>
        <span style={{ fontFamily: OSW, fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: "var(--gold)", whiteSpace: "nowrap" }}>Open ›</span>
      </button>

      <div role="tablist" style={{ display: "grid", gridTemplateColumns: `repeat(${TABS.length}, 1fr)`, borderBottom: "1px solid rgba(255,255,255,0.12)" }}>
        {TABS.map(([k, t]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} style={{ fontFamily: OSW, fontSize: 14, letterSpacing: 2, textTransform: "uppercase", padding: "13px 4px 11px", background: "none", border: 0, borderBottom: `3px solid ${tab === k ? "var(--gold)" : "transparent"}`, color: tab === k ? "var(--gold)" : "rgba(255,255,255,0.55)", cursor: "pointer", marginBottom: -1 }}>{t}</button>
        ))}
      </div>
      {err && <div style={{ fontFamily: SANS, fontSize: 13, color: "#f87171" }}>{err}</div>}

      {tab === "games" && (
        <div className="sc-games" style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 10 }}>
          <div className="sc-span" style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", justifyContent: "space-between" }}>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              <button style={chip(hidePlayed && !mine)} onClick={() => { setHidePlayed(true); setMine(false); }}>Upcoming</button>
              <button style={chip(!hidePlayed && !mine)} onClick={() => { setHidePlayed(false); setMine(false); }}>All games</button>
              <button style={chip(mine)} onClick={() => { setMine(true); setHidePlayed(false); }}>Mine</button>
            </div>
            <button style={btn(false, true)} onClick={makePic} disabled={!data}>Share picture</button>
          </div>
          {rows.map((g) => {
            const a = asg(g.key);
            const rep = data && data.reports && data.reports[g.key];
            const isOpen = openKey === g.key;
            const sub = [`${dayLabel(g)} · ${g.time}`, g.meetings > 1 ? `Game ${g.meeting} of ${g.meetings}` : "", g.conf ? "League" : ""].filter(Boolean).join(" · ");
            return (
              <div key={g.key} className={isOpen ? "sc-span" : undefined} style={{ borderRadius: 14, border: `1px solid ${g.key === nextKey ? "rgba(201,164,74,0.55)" : isOpen ? "rgba(255,255,255,0.22)" : "rgba(255,255,255,0.09)"}`, background: "rgba(255,255,255,0.025)", opacity: g.past && !isOpen ? 0.62 : 1 }}>
                <button aria-expanded={isOpen} onClick={() => setOpenKey(isOpen ? "" : g.key)} style={{ display: "flex", gap: 12, alignItems: "center", width: "100%", background: "none", border: 0, padding: "13px 14px", color: "#fff", cursor: "pointer", textAlign: "left" }}>
                  <Logo opp={g.opp} size={42} />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontFamily: OSW, fontSize: 18, textTransform: "uppercase", letterSpacing: 0.5, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}><span style={{ color: "rgba(255,255,255,0.5)", marginRight: 6 }}>{ha(g)}</span>{g.opp}{g.result ? <span style={{ marginLeft: 8, fontSize: 14, color: g.result.us > g.result.them ? "#4ade80" : "#f87171" }}>{g.result.us > g.result.them ? "W" : "L"} {g.result.us}-{g.result.them}</span> : null}</div>
                    <div style={{ fontFamily: SANS, fontSize: 12.5, color: "rgba(255,255,255,0.55)", marginTop: 3 }}>{sub}</div>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", marginTop: 7 }}>
                      <span style={statusChip(a.status)}>{STATUS_LABEL[a.status]}</span>
                      <span style={{ fontFamily: SANS, fontSize: 12.5, color: a.scout ? "rgba(255,255,255,0.75)" : "rgba(255,255,255,0.4)" }}>{a.scout ? `${a.scout}${a.helper ? ` + ${a.helper}` : ""}` : "No scout yet"}{rep && rep.updated_at ? ` · report ${rep.pct}%` : ""}</span>
                    </div>
                  </div>
                  <span style={{ fontFamily: OSW, fontSize: 22, color: "var(--gold)", width: 18, textAlign: "center", flexShrink: 0 }}>{isOpen ? "−" : "+"}</span>
                </button>
                {isOpen && (
                  <div style={{ padding: "2px 14px 14px", borderTop: "1px solid rgba(255,255,255,0.07)" }}>
                    <div className="sc-ctl" style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr auto", gap: 8, marginTop: 12, alignItems: "end" }}>
                      <label><div style={label}>Scout</div><select style={select} value={a.scout} onChange={(e) => assign(g.key, { scout: e.target.value })}><option value="">Unassigned</option>{staff.map((s) => <option key={s} value={s}>{s}</option>)}</select></label>
                      <label><div style={label}>Helper</div><select style={select} value={a.helper} onChange={(e) => assign(g.key, { helper: e.target.value })}><option value="">None</option>{staff.map((s) => <option key={s} value={s}>{s}</option>)}</select></label>
                      <label><div style={label}>Status</div><select style={select} value={a.status} onChange={(e) => assign(g.key, { status: e.target.value })}>{STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}</select></label>
                      <button style={{ ...btn(true), height: 44 }} onClick={() => openReport(g)}>{rep && rep.updated_at ? "Open report" : "Start report"}</button>
                    </div>
                    {(boxFor(g) || prevFor(g)) && (
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 10 }}>
                        {boxFor(g) && <button style={btn(false, true)} onClick={() => goTeam(boxFor(g).slug)}>Players and box scores</button>}
                        {prevFor(g) && <button style={btn(false, true)} onClick={() => goPrev(prevFor(g))}>Season preview</button>}
                      </div>
                    )}
                    {rep && rep.updated_at ? <div style={{ ...label, marginTop: 10 }}>Report last saved by {rep.updated_by}</div> : null}
                  </div>
                )}
              </div>
            );
          })}
          {!rows.length && <div className="sc-span" style={{ fontFamily: SANS, fontSize: 14, color: "rgba(255,255,255,0.5)", padding: "10px 2px" }}>{mine ? "Nothing assigned to you yet." : "No games to show."}</div>}
        </div>
      )}

      {tab === "teams" && (
        boxTeams.length > 0 ? (
          <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 8 }}>
            <div style={{ fontFamily: SANS, fontSize: 13, color: "rgba(255,255,255,0.5)", lineHeight: 1.5 }}>Every game we have on Hudl for each team this season. New films are added Sunday and Wednesday nights.</div>
            <input style={{ ...input, marginTop: 4 }} value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find a player by name or number" aria-label="Find a player" />
            {find.trim().length >= 1 && (() => {
              const qv = find.trim().toLowerCase();
              const hits = [];
              for (const t of (data.boxes.usTeam ? [...boxTeams, data.boxes.usTeam] : boxTeams)) for (const r of t.players) {
                if (/^\d+$/.test(qv) ? String(r[0]) === qv : String(r[1]).toLowerCase().includes(qv)) hits.push({ t, r });
              }
              return (
                <div style={{ border: "1px solid rgba(255,255,255,0.12)", borderRadius: 12, overflow: "hidden" }}>
                  {hits.slice(0, 10).map(({ t, r }, i) => (
                    <button key={t.slug + r[0] + r[1]} onClick={() => { setTeamSlug(t.slug); setLeadPick(r); setTeamView("team"); setFind(""); }} style={{ display: "flex", gap: 10, alignItems: "center", width: "100%", background: "none", border: 0, borderTop: i ? "1px solid rgba(255,255,255,0.06)" : 0, padding: "9px 12px", color: "#fff", cursor: "pointer", textAlign: "left" }}>
                      <Logo opp={t.team} size={28} />
                      <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontFamily: OSW, fontSize: 15, textTransform: "uppercase" }}><span style={{ color: "var(--gold)", marginRight: 6 }}>{r[0]}</span>{r[1]}</div><div style={{ fontFamily: SANS, fontSize: 11.5, color: "rgba(255,255,255,0.45)" }}>{t.team}</div></div>
                      <div style={{ fontFamily: OSW, fontSize: 15, color: "var(--gold)" }}>{r[16] ? (r[2] / r[16]).toFixed(1) : "0.0"} <span style={{ fontSize: 10, color: "rgba(255,255,255,0.45)" }}>PPG</span></div>
                    </button>
                  ))}
                  {!hits.length && <div style={{ fontFamily: SANS, fontSize: 13.5, color: "rgba(255,255,255,0.5)", padding: "10px 12px" }}>No player found. Try a last name or a jersey number.</div>}
                </div>
              );
            })()}
            <div style={{ display: "flex", gap: 6, margin: "4px 0 6px" }}>
              <button style={chip(teamView === "team")} onClick={() => setTeamView("team")}>By team</button>
              <button style={chip(teamView === "leaders")} onClick={() => setTeamView("leaders")}>Top players</button>
            </div>
            {teamView === "leaders"
              ? <Leaders boxes={data.boxes} onPick={(slug, r) => { setTeamSlug(slug); setLeadPick(r); setTeamView("team"); }} />
              : <BoxScores key={(teamSlug || "first") + (leadPick ? leadPick[0] + leadPick[1] : "")} boxes={data.boxes} initial={teamSlug} onSheet={printSheet} onPicture={pictureSheet} initialPick={leadPick} />}
          </div>
        ) : <div style={{ fontFamily: SANS, fontSize: 14, color: "rgba(255,255,255,0.5)" }}>{data ? "No opponent films yet." : "Loading…"}</div>
      )}

      {tab === "previews" && (
        data && data.previews && Object.keys(data.previews).length > 0 ? (
          <div>
            <div style={{ fontFamily: SANS, fontSize: 13, color: "rgba(255,255,255,0.5)", margin: "0 0 6px", lineHeight: 1.5 }}>Every Central League team: City of Basketball Love's preview article and our own short preview. Tap a team. Each one also shows at the top of that team's game reports.</div>
            <Previews key={prevSlug || "none"} previews={data.previews} games={games} initial={prevSlug} />
          </div>
        ) : <div style={{ fontFamily: SANS, fontSize: 14, color: "rgba(255,255,255,0.5)" }}>{data ? "No previews yet." : "Loading…"}</div>
      )}

      {tab === "staff" && (
        <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 14 }}>
          <div style={card}>
            <div style={label}>Games each coach is scouting</div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(120px, 1fr))", gap: 8, marginTop: 10 }}>
              {staff.map((s) => (
                <div key={s} style={{ border: `1px solid ${s === user ? "rgba(201,164,74,0.5)" : "rgba(255,255,255,0.1)"}`, borderRadius: 12, padding: "10px 12px" }}>
                  <div style={{ fontFamily: OSW, fontWeight: 700, fontSize: 24, color: s === user ? "var(--gold)" : "#fff", lineHeight: 1 }}>{counts[s] || 0}</div>
                  <div style={{ ...label, marginTop: 5, color: s === user ? "var(--gold)" : label.color }}>{s}{s === user ? " (you)" : ""}</div>
                </div>
              ))}
            </div>
          </div>
          {isAdmin && (
            <div style={card}>
              <div style={label}>Staff and passwords</div>
              <div style={{ fontFamily: SANS, fontSize: 13, color: "rgba(255,255,255,0.5)", margin: "4px 0 10px" }}>Each coach signs in with their own password. Hand these out one to one. New code makes a fresh one; you can also type one in and Set it.</div>
              <div style={{ display: "grid", gap: 8 }}>
                {staffRows.map((c) => (
                  <div key={c.name} style={{ display: "grid", gridTemplateColumns: "1fr 1fr auto auto auto", gap: 6, alignItems: "center" }}>
                    <span style={{ fontFamily: SANS, fontSize: 15, color: c.name === user ? "var(--gold)" : "#fff" }}>{c.name}</span>
                    <input style={{ ...input, padding: "7px 10px", fontFamily: OSW, letterSpacing: 1 }} value={setting[c.name] != null ? setting[c.name] : (c.code || "")} placeholder="no password yet" onChange={(e) => setSetting((p) => ({ ...p, [c.name]: e.target.value }))} />
                    <button style={btn(false, true)} disabled={setting[c.name] == null || setting[c.name] === c.code} onClick={async () => { if (await staffAction({ action: "staff_set", name: c.name, code: setting[c.name] })) setSetting((p) => { const n = { ...p }; delete n[c.name]; return n; }); }}>Set</button>
                    <button style={btn(false, true)} onClick={() => { if (window.confirm(`Give ${c.name} a new password? The old one stops working.`)) staffAction({ action: "staff_code", name: c.name }); }}>New</button>
                    <button style={btn(false, true)} onClick={() => { if (window.confirm(`Remove ${c.name} from the staff list?`)) staffAction({ action: "staff_remove", name: c.name }); }}>x</button>
                  </div>
                ))}
                <div style={{ display: "flex", gap: 6 }}>
                  <input style={input} value={newName} placeholder="Add a coach" maxLength={LIMITS.name} onChange={(e) => setNewName(e.target.value)} />
                  <button style={btn(true, true)} disabled={!newName.trim()} onClick={async () => { if (await staffAction({ action: "staff_add", name: newName.trim() })) setNewName(""); }}>Add</button>
                </div>
                <div><button style={btn(false, true)} onClick={copyCodes}>Copy the list to share</button></div>
              </div>
            </div>
          )}
          {data && Array.isArray(data.signins) && <SignIns log={data.signins} staff={staff} />}
        </div>
      )}
      {pic && <PictureSheet pic={pic} onClose={() => setPic(null)} />}
    </div>
  );
}

// ── Share picture ────────────────────────────────────────────────────────────
// The board as one PNG (what is on screen: every game, or just mine / upcoming), drawn on a
// canvas so a coach can text it to the staff from the phone's share sheet.
const loadImg = (src) => new Promise((res) => { if (!src) return res(null); const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src; setTimeout(() => res(null), 4000); });
async function boardPicture(rows, asg, { mine, hidePlayed }) {
  try { await Promise.all([document.fonts.load("600 30px Oswald"), document.fonts.load("400 26px 'Source Sans 3'")]); } catch { /* fall back to system fonts */ }
  const logos = {};
  await Promise.all([...new Set(rows.map((g) => g.opp))].map(async (o) => { logos[o] = await loadImg(teamLogos[o]); }));
  const spade = await loadImg("/LM_Logo.png");
  const W = 1080, PAD = 48, HEAD = 210, ROW = 76, FOOT = 70;
  const H = HEAD + Math.max(rows.length, 1) * ROW + 56 + FOOT;
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const x = c.getContext("2d");
  const F = (w, px, fam) => `${w} ${px}px ${fam === "s" ? "'Source Sans 3', Arial, sans-serif" : "Oswald, 'Arial Narrow', Arial, sans-serif"}`;
  const fit = (t, max) => { let s = String(t || ""); while (s.length > 1 && x.measureText(s).width > max) s = s.slice(0, -1); return s === String(t || "") ? s : s.slice(0, -1) + "…"; };
  x.fillStyle = "#12000a"; x.fillRect(0, 0, W, H);
  const gr = x.createLinearGradient(0, 0, W, 0); gr.addColorStop(0, "#840036"); gr.addColorStop(1, "#4a001e");
  x.fillStyle = gr; x.fillRect(0, 0, W, HEAD - 40);
  x.fillStyle = "#c9a44a"; x.fillRect(0, HEAD - 44, W, 4);
  let tx = PAD;
  if (spade) { const s = 104; x.drawImage(spade, PAD, 34, s * (spade.width / spade.height), s); tx = PAD + s * (spade.width / spade.height) + 22; }
  x.fillStyle = "#c9a44a"; x.font = F(600, 22); x.fillText("LOWER MERION ACES", tx, 66);
  x.fillStyle = "#fff"; x.font = F(700, 56); x.fillText("SCOUTING ASSIGNMENTS", tx, 124);
  const made = new Date().toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: NY });
  x.fillStyle = "rgba(255,255,255,0.75)"; x.font = F(400, 22, "s");
  x.fillText([mine ? `${mine}'s games` : "", hidePlayed ? "Upcoming games" : "", `As of ${made}`].filter(Boolean).join(" · "), tx, 154);
  // column heads
  const COL = { date: PAD, opp: PAD + 200, scout: PAD + 600, helper: PAD + 780, status: W - PAD };
  let y = HEAD + 6;
  x.font = F(600, 17); x.fillStyle = "rgba(255,255,255,0.5)";
  x.fillText("DATE", COL.date, y); x.fillText("GAME", COL.opp, y); x.fillText("SCOUT", COL.scout, y); x.fillText("HELPER", COL.helper, y);
  x.textAlign = "right"; x.fillText("STATUS", COL.status, y); x.textAlign = "left";
  y += 20;
  const SC = { not_started: "rgba(255,255,255,0.45)", in_progress: "#fbbf24", ready: "#4ade80" };
  rows.forEach((g, i) => {
    const a = asg(g.key), top = y + i * ROW, mid = top + ROW / 2;
    if (i % 2 === 0) { x.fillStyle = "rgba(255,255,255,0.045)"; x.fillRect(PAD - 16, top, W - 2 * PAD + 32, ROW); }
    x.globalAlpha = g.past ? 0.5 : 1;
    x.fillStyle = "#fff"; x.font = F(600, 24); x.fillText(new Date(g.iso).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: NY }).toUpperCase(), COL.date, mid - 2);
    x.fillStyle = "rgba(255,255,255,0.55)"; x.font = F(400, 18, "s"); x.fillText(g.time || "", COL.date, mid + 22);
    const L = logos[g.opp], ls = 46;
    x.fillStyle = "#fff"; x.beginPath(); x.roundRect ? x.roundRect(COL.opp, mid - ls / 2, ls, ls, 8) : x.rect(COL.opp, mid - ls / 2, ls, ls); x.fill();
    if (L) { const k = Math.min((ls - 8) / L.width, (ls - 8) / L.height); x.drawImage(L, COL.opp + (ls - L.width * k) / 2, mid - (L.height * k) / 2, L.width * k, L.height * k); }
    else { x.fillStyle = "#840036"; x.font = F(700, 18); x.textAlign = "center"; x.fillText(g.opp.slice(0, 2).toUpperCase(), COL.opp + ls / 2, mid + 7); x.textAlign = "left"; }
    const ox = COL.opp + ls + 14;
    x.fillStyle = "rgba(255,255,255,0.55)"; x.font = F(600, 24); x.fillText(ha(g), ox, mid - 2);
    const hw = x.measureText(ha(g) + " ").width;
    x.fillStyle = "#fff"; x.font = F(600, 24); x.fillText(fit(g.opp.toUpperCase(), COL.scout - ox - hw - 16), ox + hw, mid - 2);
    x.fillStyle = "rgba(255,255,255,0.55)"; x.font = F(400, 18, "s");
    x.fillText([g.meetings > 1 ? `Game ${g.meeting} of ${g.meetings}` : "", g.conf ? "League" : "", g.result ? `${g.result.us > g.result.them ? "W" : "L"} ${g.result.us}-${g.result.them}` : ""].filter(Boolean).join(" · "), ox, mid + 22);
    x.font = F(600, 26); x.fillStyle = a.scout ? "#c9a44a" : "rgba(255,255,255,0.35)"; x.fillText(fit(a.scout || "Open", 165), COL.scout, mid + 9);
    x.font = F(400, 24, "s"); x.fillStyle = a.helper ? "#fff" : "rgba(255,255,255,0.3)"; x.fillText(fit(a.helper || "None", 150), COL.helper, mid + 9);
    x.font = F(600, 19); x.fillStyle = SC[a.status] || SC.not_started; x.textAlign = "right"; x.fillText(STATUS_LABEL[a.status].toUpperCase(), COL.status, mid + 8); x.textAlign = "left";
    x.globalAlpha = 1;
  });
  if (!rows.length) { x.fillStyle = "rgba(255,255,255,0.5)"; x.font = F(400, 24, "s"); x.fillText("No games to show.", PAD, y + 44); }
  // who has how many
  const tally = {}; rows.forEach((g) => { const s = asg(g.key).scout; if (s) tally[s] = (tally[s] || 0) + 1; });
  const open = rows.filter((g) => !g.past && !asg(g.key).scout).length;
  x.fillStyle = "#c9a44a"; x.fillRect(0, H - FOOT, W, 2);
  x.fillStyle = "rgba(255,255,255,0.7)"; x.font = F(400, 21, "s");
  x.fillText(fit([Object.entries(tally).map(([n, k]) => `${n} ${k}`).join(" · "), open ? `${open} upcoming open` : ""].filter(Boolean).join("   |   ") || " ", W - 2 * PAD - 230), PAD, H - FOOT / 2 + 8);
  x.textAlign = "right"; x.fillStyle = "rgba(255,255,255,0.45)"; x.fillText("aceshoops.com/scouting", W - PAD, H - FOOT / 2 + 8); x.textAlign = "left";
  const blob = await new Promise((r) => c.toBlob(r, "image/png"));
  const day = new Date().toLocaleDateString("en-CA", { timeZone: NY });
  return { url: URL.createObjectURL(blob), file: new File([blob], `aces-scouting-${day}.png`, { type: "image/png" }) };
}

// The scout sheet as one tall PNG for the phone (Adam, 12/11: "a Save as picture version of the sheet
// that coaches can text to each other"). Drawn on a canvas like the board picture, dark like the board.
async function sheetPicture(t, game, coachKeys) {
  try { await Promise.all([document.fonts.load("600 30px Oswald"), document.fonts.load("400 26px 'Source Sans 3'")]); } catch { /* system fonts */ }
  const logo = await loadImg(teamLogos[t.team]);
  const m = t.sum || { n: t.games.length, for: [], ag: [], keys: [], zf: null };
  const n = m.n || 1, f = m.for || [], a = m.ag || [];
  const W = 1080, PAD = 48, MAXH = 5200;
  const c = document.createElement("canvas"); c.width = W; c.height = MAXH;
  const x = c.getContext("2d");
  const F = (w, px, fam) => `${w} ${px}px ${fam === "s" ? "'Source Sans 3', Arial, sans-serif" : "Oswald, 'Arial Narrow', Arial, sans-serif"}`;
  const fit = (txt, max) => { let v = String(txt || ""); while (v.length > 1 && x.measureText(v).width > max) v = v.slice(0, -1); return v === String(txt || "") ? v : v.slice(0, -1) + "…"; };
  const wrap = (txt, max) => { const out = []; let line = ""; for (const w of String(txt).split(/\s+/)) { const tryL = line ? `${line} ${w}` : w; if (x.measureText(tryL).width > max && line) { out.push(line); line = w; } else line = tryL; } if (line) out.push(line); return out; };
  const rr = (X, Y, w, h, r) => { x.beginPath(); if (x.roundRect) x.roundRect(X, Y, w, h, r); else x.rect(X, Y, w, h); };
  x.fillStyle = "#12000a"; x.fillRect(0, 0, W, MAXH);
  // header
  const HEAD = 230;
  const gr = x.createLinearGradient(0, 0, W, HEAD); gr.addColorStop(0, "#8a0038"); gr.addColorStop(1, "#3a0018");
  x.fillStyle = gr; x.fillRect(0, 0, W, HEAD);
  x.fillStyle = "#c9a44a"; x.fillRect(0, HEAD - 5, W, 5);
  const ls = 132;
  x.fillStyle = "#fff"; rr(PAD, 46, ls, ls, 20); x.fill();
  if (logo) { const k = Math.min((ls - 20) / logo.width, (ls - 20) / logo.height); x.drawImage(logo, PAD + (ls - logo.width * k) / 2, 46 + (ls - logo.height * k) / 2, logo.width * k, logo.height * k); }
  const tx = PAD + ls + 28;
  x.fillStyle = "#c9a44a"; x.font = F(600, 24); x.fillText(`LOWER MERION ${game ? (game.home || game.neutral ? "VS" : "AT") : "VS"}`, tx, 82);
  x.fillStyle = "#fff"; x.font = F(700, 68); x.fillText(fit(t.team.toUpperCase(), W - tx - PAD), tx, 148);
  x.fillStyle = "rgba(255,255,255,0.8)"; x.font = F(400, 26, "s");
  const wins = t.games.filter((g) => g.sf > g.sa).length;
  x.fillText(fit([game ? `${dayLabel(game)} · ${game.time}` : "", `${m.n} game${m.n === 1 ? "" : "s"} on film (${wins}-${t.games.length - wins})`].filter(Boolean).join("   |   "), W - tx - PAD), tx, 190);
  let y = HEAD + 54;
  const section = (title) => { x.fillStyle = "#c9a44a"; x.font = F(600, 24); x.fillText(title, PAD, y); x.fillStyle = "rgba(201,164,74,0.45)"; x.fillRect(PAD, y + 12, W - 2 * PAD, 2); y += 52; };
  const keyList = (keys) => {
    keys.forEach((k, i) => {
      x.font = F(400, 30, "s");
      const lines = wrap(k, W - 2 * PAD - 64);
      x.fillStyle = "#c9a44a"; x.beginPath(); x.arc(PAD + 20, y - 10, 20, 0, Math.PI * 2); x.fill();
      x.fillStyle = "#3d0619"; x.font = F(700, 24); x.textAlign = "center"; x.fillText(String(i + 1), PAD + 20, y - 1); x.textAlign = "left";
      x.fillStyle = "#fff"; x.font = F(400, 30, "s");
      lines.forEach((l, j) => x.fillText(l, PAD + 60, y + j * 38));
      y += lines.length * 38 + 16;
    });
    y += 22;
  };
  if (m.keys && m.keys.length) { section("WHAT THE FILM SAYS"); keyList(m.keys); }
  if (coachKeys && coachKeys.length) { section("OUR KEYS TO THE GAME"); keyList(coachKeys.slice(0, 6)); }
  // players
  section("THEIR PLAYERS");
  const C = { num: PAD, name: PAD + 74, ppg: 560, fg: 668, tp: 786, ft: 898, reb: 972, ast: W - PAD };
  x.font = F(600, 18); x.fillStyle = "rgba(255,255,255,0.5)"; x.textAlign = "right";
  [["PPG", C.ppg], ["FG", C.fg], ["3PT", C.tp], ["FT", C.ft], ["REB", C.reb], ["AST", C.ast]].forEach(([h, X]) => x.fillText(h, X, y - 14));
  x.textAlign = "left";
  t.players.slice(0, 9).forEach((r, i) => {
    const gp = r[16] || 1, tags = r[18] ? playerTags(r, r[18]) : [], ROW = tags.length ? 92 : 68;
    if (i % 2 === 0) { x.fillStyle = "rgba(255,255,255,0.045)"; x.fillRect(PAD - 16, y, W - 2 * PAD + 32, ROW); }
    const base = y + 44;
    x.fillStyle = "#c9a44a"; x.font = F(700, 34); x.fillText(String(r[0]), C.num, base);
    x.fillStyle = "#fff"; x.font = F(600, 30); x.fillText(fit(String(r[1]).toUpperCase(), C.ppg - 90 - C.name), C.name, base);
    if (tags.length) { x.fillStyle = "rgba(255,255,255,0.6)"; x.font = F(400, 21, "s"); x.fillText(fit(tags.join(" · "), W - PAD - C.name), C.name, base + 32); }
    x.textAlign = "right";
    x.fillStyle = "#c9a44a"; x.font = F(700, 32); x.fillText(per(r[2], gp), C.ppg, base);
    x.fillStyle = "#fff"; x.font = F(400, 26, "s");
    x.fillText(`${r[3]}-${r[4]}`, C.fg, base); x.fillText(`${r[5]}-${r[6]}`, C.tp, base); x.fillText(`${r[7]}-${r[8]}`, C.ft, base);
    x.fillText(per(r[9] + r[10], gp), C.reb, base); x.fillText(per(r[11], gp), C.ast, base);
    x.textAlign = "left";
    y += ROW;
  });
  y += 56;
  // team numbers + shot map
  if (f.length) {
    section("TEAM NUMBERS AND SHOT MAP");
    const top = y - 8, LW = 470;
    const cmp = [["Points a game", per(f[0], n), per(a[0], n)], ["Field goals", `${f[1]}-${f[2]}`, `${a[1]}-${a[2]}`], ["3 pointers", `${f[3]}-${f[4]}`, `${a[3]}-${a[4]}`], ["Free throws", `${f[5]}-${f[6]}`, `${a[5]}-${a[6]}`],
      ["Rebounds", per(f[7] + f[8], n), per(a[7] + a[8], n)], ["Off. rebounds", per(f[7], n), per(a[7], n)], ["Assists", per(f[9], n), per(a[9], n)], ["Steals", per(f[10], n), per(a[10], n)], ["Turnovers", per(f[12], n), per(a[12], n)]];
    x.font = F(600, 17); x.textAlign = "right"; x.fillStyle = "#c9a44a"; x.fillText("THEM", PAD + LW - 110, top); x.fillStyle = "rgba(255,255,255,0.5)"; x.fillText("OPP.", PAD + LW, top); x.textAlign = "left";
    cmp.forEach(([k, v1, v2], i) => {
      const yy = top + 40 + i * 40;
      x.fillStyle = "rgba(255,255,255,0.75)"; x.font = F(400, 24, "s"); x.fillText(k, PAD, yy);
      x.textAlign = "right"; x.fillStyle = "#fff"; x.font = F(600, 26); x.fillText(v1, PAD + LW - 110, yy); x.fillStyle = "rgba(255,255,255,0.55)"; x.fillText(v2, PAD + LW, yy); x.textAlign = "left";
    });
    if (m.zf) {
      const S = 1.6, ox = W - PAD - 300 * S, oy = top - 14, z = m.zf, tot = Object.values(z).reduce((s2, v) => s2 + v[1], 0) || 1;
      const fill = (k) => (z[k][1] ? `rgba(201,164,74,${(0.12 + Math.min(z[k][1] / tot, 0.5) * 1.5).toFixed(2)})` : "rgba(255,255,255,0.03)");
      const R = (X, Y, w, h, k) => { x.fillStyle = fill(k); x.fillRect(ox + X * S, oy + Y * S, w * S, h * S); };
      const arcPath = () => { x.beginPath(); x.moveTo(ox + 30 * S, oy); x.lineTo(ox + 30 * S, oy + 70 * S); x.arc(ox + 150 * S, oy + 20 * S, 130 * S, Math.atan2(50, -120), Math.atan2(50, 120), true); x.lineTo(ox + 270 * S, oy); x.closePath(); };
      x.fillStyle = "#1a0010"; x.fillRect(ox, oy, 300 * S, 232 * S);
      R(0, 70, 95, 162, "wing3"); R(205, 70, 95, 162, "wing3"); R(95, 70, 110, 162, "top3"); R(0, 0, 30, 70, "corner3"); R(270, 0, 30, 70, "corner3");
      x.strokeStyle = "rgba(255,255,255,0.3)"; x.lineWidth = 2;
      arcPath(); x.fillStyle = "#1a0010"; x.fill(); arcPath(); x.fillStyle = fill("mid"); x.fill(); x.stroke();
      x.fillStyle = "#1a0010"; x.fillRect(ox + 108 * S, oy, 84 * S, 112 * S); x.fillStyle = fill("paint"); x.fillRect(ox + 108 * S, oy, 84 * S, 112 * S); x.strokeRect(ox + 108 * S, oy, 84 * S, 112 * S);
      x.beginPath(); x.arc(ox + 150 * S, oy + 24 * S, 27 * S, 0, Math.PI * 2); x.fillStyle = "#1a0010"; x.fill(); x.beginPath(); x.arc(ox + 150 * S, oy + 24 * S, 27 * S, 0, Math.PI * 2); x.fillStyle = fill("rim"); x.fill(); x.stroke();
      const T = (X, Y, k, name, px = 24) => { x.textAlign = "center"; x.fillStyle = "#fff"; x.font = F(700, px); x.fillText(`${z[k][0]}-${z[k][1]}`, ox + X * S, oy + Y * S); if (name) { x.fillStyle = "rgba(255,255,255,0.55)"; x.font = F(500, 12); x.fillText(name, ox + X * S, oy + Y * S + 17); } x.textAlign = "left"; };
      T(150, 27, "rim", "RIM"); T(150, 80, "paint", "PAINT"); T(150, 134, "mid", "MID RANGE"); T(150, 192, "top3", "TOP 3"); T(48, 170, "wing3", "WING 3s"); T(252, 170, "wing3", "WING 3s"); T(15, 30, "corner3", "", 17); T(285, 30, "corner3", "", 17);
      x.fillStyle = "rgba(255,255,255,0.5)"; x.font = F(400, 19, "s"); x.textAlign = "center"; x.fillText("Their shots, made-tried", ox + 150 * S, oy + 232 * S + 28); x.textAlign = "left";
    }
    y = top + Math.max(40 + cmp.length * 40, 232 * 1.6 + 40) + 44;
  }
  // games on film
  section("GAMES ON FILM");
  t.games.slice(0, 8).forEach((g) => {
    x.fillStyle = "rgba(255,255,255,0.55)"; x.font = F(400, 25, "s"); x.fillText(String(g.d), PAD, y);
    x.fillStyle = "#fff"; x.fillText(fit(`vs ${g.opp || "Opponent"}`, 560), PAD + 150, y);
    x.textAlign = "right"; x.font = F(600, 27); x.fillStyle = g.sf > g.sa ? "#4ade80" : "#f87171"; x.fillText(`${g.sf > g.sa ? "W" : "L"} ${g.sf}-${g.sa}`, W - PAD, y); x.textAlign = "left";
    y += 42;
  });
  y += 24;
  x.fillStyle = "#c9a44a"; x.fillRect(0, y, W, 2);
  x.fillStyle = "rgba(255,255,255,0.5)"; x.font = F(400, 20, "s"); x.fillText("From our Hudl film. Shooting is made-tried, the rest is per game. Coaches only.", PAD, y + 40);
  const H = Math.min(y + 70, MAXH);
  const out = document.createElement("canvas"); out.width = W; out.height = H;
  out.getContext("2d").drawImage(c, 0, 0, W, H, 0, 0, W, H);
  const blob = await new Promise((r) => out.toBlob(r, "image/png"));
  return { url: URL.createObjectURL(blob), file: new File([blob], `aces-scout-${t.slug}.png`, { type: "image/png" }), title: `Scout sheet: ${t.team}`, alt: `Scout sheet for ${t.team}` };
}

function PictureSheet({ pic, onClose }) {
  const canShare = typeof navigator !== "undefined" && navigator.canShare && navigator.canShare({ files: [pic.file] });
  const [msg, setMsg] = useState("");
  useEffect(() => () => URL.revokeObjectURL(pic.url), [pic]);
  const share = async () => { try { await navigator.share({ files: [pic.file], title: pic.title || "Aces scouting assignments" }); } catch (e) { if (e && e.name !== "AbortError") setMsg("Couldn't open sharing. Save the picture instead."); } };
  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 9999, background: "rgba(0,0,0,0.85)", display: "flex", flexDirection: "column", alignItems: "center", padding: "16px 16px 24px", overflowY: "auto" }}>
      <div onClick={(e) => e.stopPropagation()} style={{ width: "100%", maxWidth: 560, display: "grid", gap: 12 }}>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", position: "sticky", top: 0, background: "rgba(0,0,0,0.85)", padding: "6px 0" }}>
          {canShare && <button style={btn(true)} onClick={share}>Share</button>}
          <a style={{ ...btn(!canShare), textDecoration: "none" }} href={pic.url} download={pic.file.name}>Save picture</a>
          <button style={{ ...btn(false), marginLeft: "auto" }} onClick={onClose}>Close</button>
        </div>
        {msg && <div style={{ fontFamily: SANS, fontSize: 13, color: "#f87171" }}>{msg}</div>}
        <div style={{ fontFamily: SANS, fontSize: 13, color: "rgba(255,255,255,0.6)" }}>{canShare ? "Share sends it by text, email or AirDrop. " : ""}You can also press and hold the picture to save or copy it.</div>
        <img src={pic.url} alt={pic.alt || "Scouting assignments"} style={{ width: "100%", height: "auto", borderRadius: 10, display: "block" }} />
      </div>
    </div>
  );
}

function Personnel({ rows, onChange }) {
  const set = (i, k, v) => onChange(rows.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  const blank = () => Object.fromEntries(PERSONNEL_FIELDS.map((f) => [f.key, ""]));
  const cell = { ...input, padding: "7px 8px", fontSize: 14, borderRadius: 7 };
  return (
    <div style={{ overflowX: "auto", WebkitOverflowScrolling: "touch", margin: "0 -14px", padding: "0 14px" }}>
      <table style={{ borderCollapse: "separate", borderSpacing: 4, minWidth: 940 }}>
        <thead><tr>{PERSONNEL_FIELDS.map((f) => <th key={f.key} style={{ ...label, textAlign: "left", padding: "0 4px", width: f.width }}>{f.label}</th>)}<th /></tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {PERSONNEL_FIELDS.map((f) => (
                <td key={f.key} style={{ width: f.width }}>
                  {f.key === "hand" ? (
                    <select style={{ ...cell, appearance: "none" }} value={r.hand || ""} onChange={(e) => set(i, "hand", e.target.value)}><option value="">?</option><option value="R">R</option><option value="L">L</option></select>
                  ) : f.key === "role" ? (
                    <select style={{ ...cell, appearance: "none" }} value={r.role || ""} onChange={(e) => set(i, "role", e.target.value)}><option value="">?</option><option>Starter</option><option>Rotation</option><option>Bench</option><option>Injured</option></select>
                  ) : (
                    <input style={{ ...cell, width: f.width }} value={r[f.key] || ""} maxLength={f.size} placeholder={f.key === "notes" ? "Shooter, drives right, posts up" : f.key === "guard" ? "Go under, force left, no help" : ""} onChange={(e) => set(i, f.key, e.target.value)} />
                  )}
                </td>
              ))}
              <td><button style={btn(false, true)} onClick={() => onChange(rows.filter((_, j) => j !== i))} title="Remove">x</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length < LIMITS.personnel && <button style={{ ...btn(false, true), marginTop: 6 }} onClick={() => onChange([...rows, blank()])}>Add player</button>}
    </div>
  );
}

function ListEditor({ items, onChange, placeholder, max, numbered }) {
  const set = (i, v) => onChange(items.map((x, j) => (j === i ? v : x)));
  return (
    <div style={{ display: "grid", gap: 6 }}>
      {items.map((k, i) => (
        <div key={i} style={{ display: "flex", gap: 6, alignItems: "center" }}>
          {numbered && <span style={{ ...label, width: 18 }}>{i + 1}.</span>}
          <input style={input} value={k} maxLength={LIMITS.key} placeholder={placeholder} onChange={(e) => set(i, e.target.value)} />
          <button style={btn(false, true)} onClick={() => onChange(items.filter((_, j) => j !== i))}>x</button>
        </div>
      ))}
      {items.length < max && <div><button style={btn(false, true)} onClick={() => onChange([...items, ""])}>Add</button></div>}
    </div>
  );
}

function Report({ keyCode, user, game, earlier, onBack, onAuthFail }) {
  const opp = game; // a game: { key, opp, iso, time, home, venue, meeting, meetings }
  const [report, setReport] = useState(null);
  const [expect, setExpect] = useState("");
  const [meta, setMeta] = useState(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [stale, setStale] = useState(null);
  const [preview, setPreview] = useState(null);
  const [showPv, setShowPv] = useState(true);
  const [film, setFilm] = useState(null);
  // One tap start from the film: their players with numbers and tendencies, the film keys, a short
  // overview. Only fills what is empty or missing, never writes over what a coach typed.
  const fillFromFilm = () => {
    if (!film) return;
    const f = reportFromFilm(film);
    setReport((r) => {
      const have = new Set((r.personnel || []).map((p) => `${p.num}|${String(p.name).toLowerCase()}`));
      const add = f.personnel.filter((p) => !have.has(`${p.num}|${p.name.toLowerCase()}`));
      const keys = [...(r.keys || [])];
      for (const k of f.keys) if (!keys.includes(k) && keys.length < LIMITS.keys) keys.push(k);
      return { ...r, personnel: [...(r.personnel || []), ...add].slice(0, LIMITS.personnel), keys, overview: r.overview && r.overview.trim() ? r.overview : f.overview };
    });
    setDirty(true); setMsg("Filled in from the film. Edit anything, then Save.");
  };
  const load = async () => {
    try {
      const d = await api(keyCode, user, null, `?opp=${encodeURIComponent(game.key)}`);
      const r = d.report || emptyReport(opp.opp);
      setPreview(d.preview || null); setFilm(d.film || null);
      setReport(r); setExpect(d.report ? d.report.updated_at : ""); setMeta(d.report ? { at: d.report.updated_at, by: d.report.updated_by } : null); setDirty(false); setStale(null);
    } catch (e) { if (e.message === "wrong_passcode") onAuthFail(); setMsg(ERR[e.message] || "Couldn't load the report."); }
  };
  useEffect(() => { load(); }, [game.key]); // eslint-disable-line
  // A second game against the same team starts empty; one tap copies an earlier game's report in.
  const copyFrom = async (g) => {
    try {
      const d = await api(keyCode, user, null, `?opp=${encodeURIComponent(g.key)}`);
      if (!d.report) return;
      const { updated_at, updated_by, ...body } = d.report; // eslint-disable-line no-unused-vars
      setReport({ ...emptyReport(game.opp), ...body }); setDirty(true); setMsg(`Copied from the ${dayLabel(g)} report. Save to keep it.`);
    } catch (e) { setMsg(ERR[e.message] || "Couldn't load that report."); }
  };
  useEffect(() => {
    if (!dirty) return undefined;
    const warn = (e) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  const edit = (k, v) => { setReport((r) => ({ ...r, [k]: v })); setDirty(true); setMsg(""); };
  const save = async () => {
    setBusy(true); setMsg("");
    try {
      const d = await api(keyCode, user, { action: "save", slug: game.key, opp: game.opp, expect, report });
      setReport(d.report); setExpect(d.report.updated_at); setMeta({ at: d.report.updated_at, by: d.report.updated_by }); setDirty(false); setMsg("Saved.");
    } catch (e) {
      if (e.message === "wrong_passcode") onAuthFail();
      if (e.message === "stale") setStale(e.data && e.data.report);
      setMsg(ERR[e.message] || "Couldn't save. Check your connection.");
    }
    setBusy(false);
  };
  const print = () => {
    const w = window.open("", "_blank");
    if (!w) { setMsg("Allow pop-ups to print."); return; }
    w.document.open(); w.document.write(printHtml(report, game.opp, game)); w.document.close();
  };
  if (!report) return <div style={{ fontFamily: SANS, color: "rgba(255,255,255,0.5)" }}>{msg || "Loading…"}</div>;
  const pct = completeness(report);
  const textarea = { ...input, minHeight: 120, lineHeight: 1.5, resize: "vertical", fontFamily: SANS };
  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 16 }}>
      <style>{`@media (max-width: 600px) { .sc-mu { grid-template-columns: 1fr 1fr auto !important; } .sc-mu input { grid-column: 1 / 3; grid-row: 2; } }`}</style>
      <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
        <button style={btn(false, true)} onClick={() => { if (!dirty || window.confirm("Leave without saving?")) onBack(); }}>Back</button>
        <Logo opp={opp.opp} size={44} />
        <div style={{ flex: 1, minWidth: 160 }}>
          <div style={{ fontFamily: OSW, fontSize: 22, textTransform: "uppercase", letterSpacing: 1 }}><span style={{ color: "rgba(255,255,255,0.5)", marginRight: 6 }}>{ha(game)}</span>{game.opp}</div>
          <div style={label}>{dayLabel(game)} · {game.time}{game.meetings > 1 ? ` · Game ${game.meeting} of ${game.meetings}` : ""}{game.result ? ` · ${game.result.us}-${game.result.them}` : ""}</div>
        </div>
        <div style={{ textAlign: "right" }}>
          <div style={{ fontFamily: OSW, fontSize: 13, letterSpacing: 1.5, color: "var(--gold)" }}>{pct}% complete</div>
          {meta ? <div style={label}>{meta.by} · {new Date(meta.at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: NY })}</div> : <div style={label}>New report</div>}
        </div>
      </div>

      {!meta && !dirty && earlier && earlier.length > 0 && (
        <div style={{ ...card, borderColor: "rgba(201,164,74,0.45)", display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <div style={{ fontFamily: SANS, fontSize: 14, color: "rgba(255,255,255,0.8)", flex: 1, minWidth: 200 }}>There's already a report on {game.opp} from another game. Start from it?</div>
          {earlier.map((g) => <button key={g.key} style={btn(true, true)} onClick={() => copyFrom(g)}>Use the {dayLabel(g)} report</button>)}
        </div>
      )}

      {film && (
        <div style={{ ...card, borderColor: "rgba(201,164,74,0.45)", display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <div style={{ fontFamily: SANS, fontSize: 14, color: "rgba(255,255,255,0.8)", flex: 1, minWidth: 200, lineHeight: 1.45 }}>We have {film.games.length} game{film.games.length === 1 ? "" : "s"} of {game.opp} on film. Fill in their players, tendencies and the film keys, then edit. Nothing you typed is replaced.</div>
          <button style={btn(true, true)} onClick={fillFromFilm}>Start from the film</button>
        </div>
      )}

      {preview && (
        <div style={{ ...card, borderColor: "rgba(201,164,74,0.35)" }}>
          <button aria-expanded={showPv} onClick={() => setShowPv(!showPv)} style={{ display: "flex", width: "100%", alignItems: "center", gap: 10, background: "none", border: 0, padding: 0, color: "#fff", cursor: "pointer", textAlign: "left" }}>
            <div style={{ flex: 1 }}>
              <div style={{ ...label, color: "var(--gold)" }}>Season preview</div>
              <div style={{ ...label, marginTop: 2 }}>{prevSource(preview)}</div>
            </div>
            <span style={{ fontFamily: OSW, fontSize: 22, color: "var(--gold)" }}>{showPv ? "−" : "+"}</span>
          </button>
          {showPv && <div style={{ marginTop: 12 }}><PreviewBody p={preview} /></div>}
        </div>
      )}

      {stale && (
        <div style={{ ...card, borderColor: "#f87171" }}>
          <div style={{ fontFamily: SANS, fontSize: 14, color: "#fff" }}>{stale.updated_by} saved this report after you opened it. Reload to see their version (your changes here will be lost), or copy what you wrote first.</div>
          <div style={{ marginTop: 8 }}><button style={btn(true, true)} onClick={load}>Reload their version</button></div>
        </div>
      )}

      <div style={card}>
        <div style={label}>Their personnel</div>
        <div style={{ fontFamily: SANS, fontSize: 13, color: "rgba(255,255,255,0.5)", margin: "4px 0 10px" }}>Starters first. Tendencies are what he does; how we guard him is what we do about it. This table goes on the players' handout.</div>
        <Personnel rows={report.personnel} onChange={(v) => edit("personnel", v)} />
      </div>

      {SECTIONS.map((s) => (
        <div key={s.key} style={card}>
          <div style={label}>{s.label}</div>
          <div style={{ fontFamily: SANS, fontSize: 13, color: "rgba(255,255,255,0.5)", margin: "4px 0 10px" }}>{s.hint}</div>
          <textarea style={textarea} value={report[s.key]} maxLength={LIMITS.section} onChange={(e) => edit(s.key, e.target.value)} />
        </div>
      ))}

      <div style={card}>
        <div style={label}>Keys to the game</div>
        <div style={{ fontFamily: SANS, fontSize: 13, color: "rgba(255,255,255,0.5)", margin: "4px 0 10px" }}>Three to five. These lead the players' handout.</div>
        <ListEditor items={report.keys} onChange={(v) => edit("keys", v)} placeholder="Keep #23 off the glass" max={LIMITS.keys} numbered />
      </div>

      <div style={card}>
        <div style={label}>Matchups</div>
        <div style={{ display: "grid", gap: 6, marginTop: 10 }}>
          {report.matchups.map((m, i) => (
            <div key={i} className="sc-mu" style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1.4fr auto", gap: 6 }}>
              <select style={select} value={m.ours} onChange={(e) => edit("matchups", report.matchups.map((x, j) => (j === i ? { ...x, ours: e.target.value } : x)))}><option value="">Aces</option>{roster.map((p) => { const v = p.number ? `#${p.number} ${p.name}` : p.name; return <option key={p.name} value={v}>{v}</option>; })}</select>
              <select style={select} value={m.theirs} onChange={(e) => edit("matchups", report.matchups.map((x, j) => (j === i ? { ...x, theirs: e.target.value } : x)))}><option value="">Them</option>{report.personnel.filter((p) => p.name).map((p) => <option key={p.num + p.name} value={`#${p.num} ${p.name}`}>#{p.num} {p.name}</option>)}</select>
              <input style={input} value={m.note} maxLength={LIMITS.key} placeholder="Note" onChange={(e) => edit("matchups", report.matchups.map((x, j) => (j === i ? { ...x, note: e.target.value } : x)))} />
              <button style={btn(false, true)} onClick={() => edit("matchups", report.matchups.filter((_, j) => j !== i))}>x</button>
            </div>
          ))}
          {report.matchups.length < LIMITS.matchups && <div><button style={btn(false, true)} onClick={() => edit("matchups", [...report.matchups, { ours: "", theirs: "", note: "" }])}>Add matchup</button></div>}
        </div>
      </div>

      <div style={card}>
        <div style={label}>Film and links</div>
        <div style={{ marginTop: 10 }}><ListEditor items={report.links} onChange={(v) => edit("links", v)} placeholder="https://hudl.com/..." max={LIMITS.links} /></div>
        {report.links.filter((l) => /^https?:\/\//.test(l)).length > 0 && <div style={{ marginTop: 8, display: "flex", flexWrap: "wrap", gap: 8 }}>{report.links.filter((l) => /^https?:\/\//.test(l)).map((l, i) => <a key={i} href={l} target="_blank" rel="noreferrer" style={{ ...btn(false, true), textDecoration: "none" }}>Open link {i + 1}</a>)}</div>}
      </div>

      <div style={{ position: "sticky", bottom: 0, background: "rgba(10,0,5,0.92)", backdropFilter: "blur(6px)", padding: "12px 0", display: "flex", gap: 10, alignItems: "center", borderTop: "1px solid rgba(255,255,255,0.08)" }}>
        <button style={{ ...btn(true), opacity: busy || !dirty ? 0.6 : 1 }} disabled={busy || !dirty} onClick={save}>{busy ? "Saving…" : dirty ? "Save report" : "Saved"}</button>
        <button style={btn(false)} onClick={print}>Print handout</button>
        <span style={{ fontFamily: SANS, fontSize: 13, color: msg === "Saved." ? "var(--gold)" : "#f87171" }}>{msg}</span>
      </div>
    </div>
  );
}

// Phone first; on a computer (Adam, 12/11: "this should be spread out more on a computer") the page
// widens and the long single column becomes two.
const DESK_CSS = `
.sc-top > :nth-child(n+4){display:none}
.pc-body{display:flex;flex-direction:column}
.pc-left,.pc-right{display:contents}
.pc-a{order:1}.pc-b{order:2}.pc-c{order:3}.pc-d{order:4}.pc-e{order:5}.pc-f{order:6}
@media (min-width: 980px){
  .sc-page{max-width:1240px !important}
  .sc-page-report{max-width:1000px !important}
  .sc-hero{display:grid !important;grid-template-columns:minmax(0,1.05fr) minmax(0,1fr);column-gap:28px;align-items:start;padding:24px 26px 22px !important}
  .sc-hero-keys{grid-column:2;grid-row:1;margin-top:0 !important}
  .sc-hero-btns{grid-column:1 / -1;grid-template-columns:repeat(auto-fit,minmax(170px,1fr)) !important}
  .sc-games{grid-template-columns:repeat(2,minmax(0,1fr)) !important;align-items:start}
  .sc-games > .sc-span{grid-column:1 / -1}
  .sc-cols{display:block !important;column-count:2;column-gap:16px}
  .sc-cols > *{break-inside:avoid;margin-bottom:12px}
  .sc-cols > .sc-span{column-span:all}
  .sc-lead{column-count:2;column-gap:0}
  .sc-lead > button{break-inside:avoid}
  .sc-top{grid-template-columns:repeat(5,minmax(0,1fr)) !important}
  .sc-top > :nth-child(n+4){display:block}
  .pc-card{max-width:1000px !important}
  .pc-body{display:grid !important;grid-template-columns:minmax(0,1fr) minmax(0,1fr);column-gap:28px;align-items:start}
  .pc-left,.pc-right{display:block}
}`;

export default function ScoutingPage() {
  const [keyCode, setKeyCode] = useState(() => readLS(KEY_STORE));
  const [me, setMe] = useState(null);
  const [entry, setEntry] = useState("");
  const [err, setErr] = useState("");
  const [open, setOpen] = useState(null);
  // Game night is its own step in the phone's history (#night), so Back returns to the board
  const [night, setNight] = useState(() => typeof window !== "undefined" && window.location.hash === "#night");
  useEffect(() => {
    const on = () => setNight(window.location.hash === "#night");
    window.addEventListener("popstate", on); window.addEventListener("hashchange", on);
    return () => { window.removeEventListener("popstate", on); window.removeEventListener("hashchange", on); };
  }, []);
  const openNight = () => { window.history.pushState({ night: 1 }, "", "#night"); setNight(true); window.scrollTo(0, 0); };
  const closeNight = () => { if (window.history.state && window.history.state.night) window.history.back(); else { window.history.replaceState(null, "", window.location.pathname + window.location.search); setNight(false); } };
  // A remembered password is checked on load, so a coach whose password was
  // changed is asked for the new one instead of seeing errors on every save.
  useEffect(() => {
    if (!keyCode) { setMe(null); return; }
    api(keyCode, "", { action: "check" }).then((d) => setMe(d.me)).catch((e) => { if (e.message === "wrong_passcode") { writeLS(KEY_STORE, ""); setKeyCode(""); } });
  }, [keyCode]);
  const signOut = () => { writeLS(KEY_STORE, ""); setKeyCode(""); setMe(null); setOpen(null); };
  const unlock = async (e) => {
    e.preventDefault(); setErr("");
    try { const d = await api(entry.trim(), "", { action: "check" }); writeLS(KEY_STORE, entry.trim()); setKeyCode(entry.trim()); setMe(d.me); }
    catch (x) { setErr(ERR[x.message] || "Couldn't reach the site. Check your connection."); }
  };
  const user = me ? me.name : "";
  return (
    <section id="scouting" style={{ background: "#0a0005", padding: me ? "84px 5% 120px" : "110px 5% 120px", minHeight: "100vh" }}>
      <style>{DESK_CSS}</style>
      <div className={open ? "sc-page sc-page-report" : "sc-page"} style={{ maxWidth: 760, margin: "0 auto" }}>
        <div className="section-label"><Spade size={14} color="#840036" /> Coach Tools</div>
        {me ? <h2 className="section-title" style={{ fontSize: "clamp(28px,6vw,40px)", marginBottom: 0 }}>Opponent <span style={{ color: "var(--gold)" }}>Scouting</span></h2>
          : <><h2 className="section-title" style={{ fontSize: "clamp(40px,9vw,64px)" }}>Opponent<br /><span style={{ color: "var(--gold)" }}>Scouting</span></h2><div className="divider" /></>}
        {!keyCode ? (
          <form onSubmit={unlock} style={{ marginTop: 26, display: "grid", gap: 12, maxWidth: 420 }}>
            <p style={{ fontFamily: SANS, fontSize: 14.5, color: "rgba(255,255,255,0.6)", lineHeight: 1.6, margin: 0 }}>Enter your scouting password. This phone will remember it.</p>
            <input style={input} type="password" autoComplete="current-password" value={entry} onChange={(e) => setEntry(e.target.value)} placeholder="Password" />
            <button style={btn(true)} type="submit">Unlock</button>
            {err && <div style={{ fontFamily: SANS, fontSize: 13, color: "#f87171" }}>{err}</div>}
          </form>
        ) : !me ? (
          <div style={{ marginTop: 26, fontFamily: SANS, color: "rgba(255,255,255,0.5)" }}>Checking your password…</div>
        ) : (
          <div style={{ marginTop: 10 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, marginBottom: 14, flexWrap: "wrap" }}>
              <span style={{ ...label, color: "rgba(255,255,255,0.6)" }}>Signed in as <span style={{ color: "var(--gold)" }}>{user}</span></span>
              <button style={btn(false, true)} onClick={signOut}>Sign out</button>
            </div>
            {night ? <Suspense fallback={<div style={{ fontFamily: SANS, color: "rgba(255,255,255,0.5)" }}>Loading…</div>}><GameNight keyCode={keyCode} Logo={Logo} onBack={closeNight} onAuthFail={signOut} /></Suspense>
              : open ? <Report keyCode={keyCode} user={user} game={open.game} earlier={open.earlier} onBack={() => setOpen(null)} onAuthFail={signOut} /> : <Board keyCode={keyCode} user={user} onNight={openNight} onKeyChange={(k) => { writeLS(KEY_STORE, k); setKeyCode(k); }} onOpen={(game, earlier) => setOpen({ game, earlier })} onAuthFail={signOut} />}
          </div>
        )}
      </div>
    </section>
  );
}
