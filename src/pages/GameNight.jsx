// pages/GameNight.jsx
// Game night for the coaches (Adam, 12/23/26), opened from the Scouting board: tonight's game read
// off the Attitude Board, the halftime report (what to change, both teams' numbers, who is hot,
// foul trouble), who to foul late with tonight's free throws beside the film numbers, and the
// timeout board: one phone screen for the 30 to 60 seconds of a timeout.
// Read only. The numbers come from /api/scouting?night=1 (api/_nightload.js, api/_gamenight.js).
import { useEffect, useRef, useState } from "react";

const SANS = "'Source Sans 3',sans-serif";
const OSW = "'Oswald',sans-serif";
const GOLD = "var(--gold)";
const label = { fontFamily: OSW, fontSize: 10.5, letterSpacing: 2, textTransform: "uppercase", color: "rgba(255,255,255,0.5)" };
const card = { background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.09)", borderRadius: 14, padding: 14 };
const body = { fontFamily: SANS, fontSize: 15, lineHeight: 1.5, color: "rgba(255,255,255,0.86)" };
const small = { fontFamily: SANS, fontSize: 13, lineHeight: 1.45, color: "rgba(255,255,255,0.55)" };
const btn = (primary, sm) => ({ fontFamily: OSW, fontSize: sm ? 11 : 13, letterSpacing: 2, textTransform: "uppercase", padding: sm ? "8px 12px" : "12px 18px", borderRadius: 9, cursor: "pointer", border: primary ? "none" : "1px solid rgba(255,255,255,0.18)", background: primary ? "linear-gradient(135deg,#840036,#b8004d)" : "transparent", color: "#fff" });
const chip = (on) => ({ fontFamily: OSW, fontSize: 12.5, letterSpacing: 1.5, textTransform: "uppercase", padding: "9px 14px", borderRadius: 999, cursor: "pointer", border: `1px solid ${on ? "rgba(201,164,74,0.7)" : "rgba(255,255,255,0.14)"}`, background: on ? "rgba(201,164,74,0.16)" : "transparent", color: on ? GOLD : "rgba(255,255,255,0.7)" });
const ERR = { board_not_configured: "The Attitude Board isn't connected to the site yet.", board_unavailable: "Couldn't reach the Attitude Board. Try again in a moment.", board_busy: "Too many games opened in a short time. Wait a few minutes and try again.", too_many_tries: "Too many wrong passwords from this connection. Wait 15 minutes and try again." };
const POLL_MS = 30000;
const POLL_TIMEOUT_MS = 15000;     // the timeout board keeps closer to the game
const POLL_FOR_MS = 4 * 3600e3;   // a page left open stops refreshing itself after 4 hours
const periodName = (p) => (p <= 4 ? ["1st", "2nd", "3rd", "4th"][p - 1] + " quarter" : p === 5 ? "Overtime" : `Overtime ${p - 4}`);
const qName = (p) => (p <= 4 ? `Q${p}` : p === 5 ? "OT" : `OT${p - 4}`);
const shortDate = (ymd) => (ymd ? new Date(`${ymd}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }) : "");
const clock = (iso) => (iso ? new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", second: "2-digit" }) : "");

function Rows({ title, tone, sub, rows, render, empty }) {
  return (
    <div style={{ ...card, borderColor: tone || card.border.split(" ").pop() }}>
      <div style={{ ...label, color: tone || label.color }}>{title}</div>
      {sub && <div style={{ ...small, marginTop: 4 }}>{sub}</div>}
      <div style={{ marginTop: 6 }}>
        {rows.length ? rows.map((r, i) => <div key={i} style={{ borderTop: i ? "1px solid rgba(255,255,255,0.06)" : 0, padding: "9px 0" }}>{render(r, i)}</div>) : <div style={{ ...small, padding: "6px 0" }}>{empty}</div>}
      </div>
    </div>
  );
}
const Num = ({ n }) => <b style={{ fontFamily: OSW, color: GOLD, display: "inline-block", minWidth: 30 }}>{n ? `#${n}` : ""}</b>;

function FoulRow({ r, tone }) {
  const film = r.a ? `${r.m}-${r.a} on film${r.last ? ` (${r.now} this season, ${r.last} last)` : ""}` : "No tries on film";
  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) auto", gap: 10, alignItems: "center" }}>
      <div style={{ minWidth: 0 }}>
        <div style={{ ...body, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}><Num n={r.num} />{r.name || "No name"}</div>
        <div style={small}>{film}</div>
        {r.tonight && <div style={{ fontFamily: SANS, fontSize: 13.5, color: "#fff", marginTop: 2 }}>Tonight: <b>{r.tonight}</b></div>}
      </div>
      {r.a ? <div style={{ fontFamily: OSW, fontSize: 26, color: tone || "#fff", minWidth: 58, textAlign: "right" }}>{r.pct}%</div> : null}
    </div>
  );
}

// The seconds left in a timeout the scorer started on the board ("Their timeout · 0:42").
function TimeoutClock({ clock }) {
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 500); return () => clearInterval(t); }, []);
  const left = clock ? Math.ceil(clock.len - (Date.now() - clock.at) / 1000) : 0;
  if (!clock || left <= -15 || left > clock.len + 5) return null;
  return <>{clock.side === "us" ? "Our" : "Their"} timeout · {left > 0 ? `0:${String(left).padStart(2, "0")}` : "over"}</>;
}

// The timeout board (api/_timeoutboard.js): everything for a timeout on one phone screen. It takes
// over the page; the report and the other views are one tap back.
function TimeoutBoard({ t, g, live, top }) {
  const ref = useRef(null);
  useEffect(() => { if (ref.current) ref.current.scrollIntoView({ block: "start" }); }, []);
  const S = t.stretch, B = t.bonus, TO = t.timeouts;
  const tone = S.us > S.them ? "rgba(74,222,128,0.45)" : S.us < S.them ? "rgba(248,113,113,0.5)" : "rgba(255,255,255,0.12)";
  const toneText = S.us > S.them ? "#4ade80" : S.us < S.them ? "#f87171" : "rgba(255,255,255,0.55)";
  const said = [
    S.run ? `${S.run.side === "us" ? "We" : "They"} scored the last ${S.run.pts}.` : "",
    S.theirs ? `#${S.theirs.num}${S.theirs.name ? ` ${S.theirs.name}` : ""} has ${S.theirs.pts} of their ${S.them}.` : "",
    S.ours && (!S.theirs || S.us >= S.them) ? `#${S.ours.num} ${S.ours.name} has ${S.ours.pts} of our ${S.us}.` : "",
  ].filter(Boolean).slice(0, 2).join(" ");
  const state = t.margin > 0 ? `Up ${t.margin}` : t.margin < 0 ? `Down ${-t.margin}` : "Tied";
  const box = { ...card, padding: "7px 12px" };
  const foulBox = (title, b, good) => (
    <div style={{ ...box, borderColor: b.now ? (good ? "rgba(74,222,128,0.45)" : "rgba(248,113,113,0.5)") : box.border.split(" ").pop() }}>
      <div style={{ ...label, color: b.now ? (good ? "#4ade80" : "#f87171") : label.color }}>{title}</div>
      <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}><span style={{ fontFamily: OSW, fontSize: 24, lineHeight: 1.1, color: "#fff" }}>{b.n}</span>
      <span style={{ ...small, color: "rgba(255,255,255,0.78)" }}>{b.now ? (good ? `We shoot ${b.now}` : `They shoot ${b.now}`) : b.next ? `Next: ${b.next}` : `${b.toGive} to give`}</span></div>
    </div>
  );
  const grid = "30px minmax(0,1fr) 34px 38px 48px 36px";
  const hd = { fontFamily: OSW, fontSize: 9, letterSpacing: 1, textTransform: "uppercase", color: "rgba(255,255,255,0.45)", textAlign: "center" };
  const cell = { fontFamily: OSW, fontSize: 16, textAlign: "center", color: "#fff" };
  return (
    <div ref={ref} style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr)", gap: 6, scrollMarginTop: 82 }}>
      {top}
      <div style={{ borderRadius: 16, border: "1px solid rgba(201,164,74,0.45)", background: "linear-gradient(135deg,#8a0038 0%,#4a0020 55%,#1c000d 100%)", padding: "9px 14px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
          <span style={{ ...label, color: GOLD, letterSpacing: 3, fontSize: 13 }}>Timeout</span>
          <span style={{ fontFamily: OSW, fontSize: 12, letterSpacing: 1.5, textTransform: "uppercase", padding: "4px 10px", borderRadius: 999, whiteSpace: "nowrap", background: live && t.clock ? "#dc2626" : "rgba(0,0,0,0.35)", color: "#fff", border: live && t.clock ? "none" : "1px solid rgba(255,255,255,0.2)" }}>
            {live && t.clock ? <TimeoutClock clock={t.clock} /> : live ? periodName(t.period) : "Final"}
          </span>
        </div>
        <div style={{ display: "flex", alignItems: "baseline", gap: 10, marginTop: 4 }}>
          <span style={{ fontFamily: OSW, fontSize: 40, lineHeight: 1, color: "#fff" }}>{t.us}</span>
          <span style={{ fontFamily: OSW, fontSize: 13, letterSpacing: 2, color: "rgba(255,255,255,0.65)" }}>ACES</span>
          <span style={{ flex: 1 }} />
          <span style={{ fontFamily: OSW, fontSize: 13, letterSpacing: 2, color: "rgba(255,255,255,0.65)", textTransform: "uppercase", minWidth: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{g.opp}</span>
          <span style={{ fontFamily: OSW, fontSize: 40, lineHeight: 1, color: "rgba(255,255,255,0.85)" }}>{t.them}</span>
        </div>
        <div style={{ fontFamily: SANS, fontSize: 14, color: "rgba(255,255,255,0.8)", marginTop: 2 }}>{live ? `${periodName(t.period)} · ` : ""}{state}{t.arrow ? ` · arrow is ${t.arrow === "us" ? "ours" : "theirs"}` : ""}</div>
      </div>

      <div style={{ ...box, borderColor: tone }}>
        <div style={{ ...label, color: toneText }}>{S.label}</div>
        <div style={{ fontFamily: OSW, fontSize: 23, lineHeight: 1.15, color: "#fff", marginTop: 1 }}>Aces {S.us} <span style={{ color: "rgba(255,255,255,0.4)" }}>·</span> Them {S.them}</div>
        {said && <div style={{ ...small, fontSize: 13.5, color: "rgba(255,255,255,0.78)", marginTop: 2 }}>{said}</div>}
      </div>

      {(t.doThis || t.keep) && (
        <div style={{ ...box, borderColor: t.doThis ? "rgba(201,164,74,0.55)" : "rgba(74,222,128,0.35)", background: t.doThis ? "rgba(201,164,74,0.08)" : box.background }}>
          <div style={{ ...label, color: t.doThis ? GOLD : "#4ade80" }}>{t.doThis ? `Do this · ${t.doThis.span.toLowerCase()}` : "Keep doing this"}</div>
          <div style={{ fontFamily: OSW, fontSize: 20, letterSpacing: 0.5, textTransform: "uppercase", color: "#fff", marginTop: 1 }}>{(t.doThis || t.keep).t}</div>
          <div style={{ ...small, fontSize: 13.5, color: "rgba(255,255,255,0.78)", marginTop: 2 }}>{(t.doThis || t.keep).d}</div>
        </div>
      )}

      {B && <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>{foulBox(`Our fouls · ${B.rule === "quarters" ? "quarter" : "half"}`, B.us, false)}{foulBox(`Their fouls · ${B.rule === "quarters" ? "quarter" : "half"}`, B.them, true)}</div>}

      <div style={{ ...box, padding: "6px 12px" }}>
        {TO.used > 0
          ? <div style={{ ...body, fontSize: 14 }}><span style={{ ...label, marginRight: 8 }}>Timeouts left</span><b style={{ color: "#fff" }}>Us</b> {TO.us.full} full, {TO.us.short} short <span style={{ color: "rgba(255,255,255,0.35)" }}>·</span> <b style={{ color: "#fff" }}>Them</b> {TO.them.full} full, {TO.them.short} short</div>
          : <div style={{ ...small, fontSize: 13 }}><span style={{ ...label, marginRight: 8 }}>Timeouts left</span>None tapped on the board tonight.</div>}
      </div>

      <div style={box}>
        <div style={{ display: "grid", gridTemplateColumns: grid, gap: 4, alignItems: "end" }}>
          <span style={{ ...label, gridColumn: "1 / 3" }}>On the floor</span><span style={hd}>Pts</span><span style={hd}>Fouls</span><span style={hd}>Energy</span><span style={hd}>+/-</span>
        </div>
        {t.floor.length ? t.floor.map((p) => (
          <div key={p.num + p.name} style={{ display: "grid", gridTemplateColumns: grid, gap: 4, alignItems: "center", padding: "3px 0", borderTop: "1px solid rgba(255,255,255,0.07)" }}>
            <span style={{ fontFamily: OSW, color: GOLD }}>{p.num ? `#${p.num}` : ""}</span>
            <span style={{ ...body, fontSize: 15, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{p.name}</span>
            <span style={cell}>{p.pts}</span>
            <span style={{ ...cell, color: p.pf >= 3 ? "#f87171" : "#fff" }}>{p.pf}</span>
            <span style={cell}>{p.energy}</span>
            <span style={{ ...cell, color: p.pm > 0 ? "#4ade80" : p.pm < 0 ? "#f87171" : "rgba(255,255,255,0.7)" }}>{p.pm > 0 ? `+${p.pm}` : p.pm}</span>
          </div>
        )) : <div style={{ ...small, padding: "6px 0" }}>The five on the floor show here when subs are entered on the board.</div>}
        {t.hot && <div style={{ ...small, fontSize: 13.5, color: "rgba(255,255,255,0.78)", marginTop: 6 }}><b style={{ color: "#fff" }}>Their hot hand:</b> #{t.hot.num}{t.hot.name ? ` ${t.hot.name}` : ""}, {t.hot.pts} points{t.hot.threes ? `, ${t.hot.threes} three${t.hot.threes === 1 ? "" : "s"}` : ""}.</div>}
        {t.late && <div style={{ ...small, fontSize: 13.5, color: "rgba(255,255,255,0.78)", marginTop: 4 }}>
          {t.late.foul.length > 0 && <span><b style={{ color: "#4ade80" }}>Foul:</b> {t.late.foul.map((r) => `#${r.num} ${r.name} ${r.pct}%`).join(", ")}. </span>}
          {t.late.never.length > 0 && <span><b style={{ color: "#f87171" }}>Not:</b> {t.late.never.map((r) => `#${r.num} ${r.name} ${r.pct}%`).join(", ")}.</span>}
        </div>}
      </div>
      {!live && <div style={small}>This is the board as the game ended. During a live game it follows the game.</div>}
    </div>
  );
}

// Hudl's box score against ours for a finished game (api/_hudlcheck.js). Scoring first.
const SCORING = ["Points", "Field goals", "Threes", "Free throws"];
const hudlQ = (q) => (q <= 4 ? ["1st", "2nd", "3rd", "4th"][q - 1] + " quarter" : q === 5 ? "Overtime" : `Overtime ${q - 4}`);
function HudlCheck({ h }) {
  if (!h.full) return <div style={card}><div style={body}>Hudl hasn't finished tagging this game yet. The check runs again after the next Hudl pull.</div></div>;
  if (!h.n && !h.scoring.length) return <div style={{ ...card, borderColor: "rgba(74,222,128,0.35)" }}><div style={body}>Hudl's box score matches ours on every player.</div></div>;
  const part = (keep) => h.players.map((p) => ({ ...p, diffs: p.diffs.filter((d) => SCORING.includes(d.stat) === keep) })).filter((p) => p.diffs.length);
  const table = (rows) => rows.map((p, i) => (
    <div key={p.num + i} style={{ borderTop: i ? "1px solid rgba(255,255,255,0.06)" : 0, padding: "9px 0" }}>
      <div style={{ ...body, fontWeight: 600 }}><Num n={p.num} />{p.name}</div>
      {p.diffs.map((d) => <div key={d.stat} style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) 84px 84px", gap: 6, ...small, marginTop: 3 }}><span>{d.stat}</span><span style={{ color: "#fff", textAlign: "right" }}>Ours {d.ours}</span><span style={{ textAlign: "right" }}>Hudl {d.hudl}</span></div>)}
    </div>
  ));
  const sc = part(true), other = part(false);
  return (
    <>
      <div style={small}>Everything that differs between our box score and Hudl's. Nothing is changed on the board or on Hudl.</div>
      {(h.scoring.length > 0 || sc.length > 0) && (
        <div style={{ ...card, borderColor: "rgba(201,164,74,0.5)", background: "rgba(201,164,74,0.07)" }}>
          <div style={{ ...label, color: GOLD }}>Scoring</div>
          {h.scoring.map((s, i) => (
            <div key={i} style={{ padding: "9px 0", borderTop: i ? "1px solid rgba(255,255,255,0.08)" : 0 }}>
              <div style={{ ...small, color: GOLD }}>{hudlQ(s.q)} · score {s.score}{s.film ? ` · film time ${s.film}` : ""}</div>
              <div style={{ ...body, color: "#fff" }}>{s.ours ? `We have ${s.ours}.` : "We have nothing there."} {s.hudl ? `Hudl has ${s.hudl}.` : "Hudl has nothing there."}</div>
            </div>
          ))}
          {h.more > 0 && <div style={small}>And {h.more} more baskets in a different order or to a different player.</div>}
          {sc.length > 0 && <div style={{ marginTop: h.scoring.length ? 8 : 0, borderTop: h.scoring.length ? "1px solid rgba(255,255,255,0.1)" : 0 }}>{table(sc)}</div>}
        </div>
      )}
      {other.length > 0 && <div style={card}><div style={label}>Other stats</div>{table(other)}</div>}
      {h.team.length > 0 && <div style={card}><div style={label}>Team totals</div>{h.team.map((d) => <div key={d.stat} style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) 84px 84px", gap: 6, ...small, marginTop: 6 }}><span>{d.stat}</span><span style={{ color: "#fff", textAlign: "right" }}>Ours {d.ours}</span><span style={{ textAlign: "right" }}>Hudl {d.hudl}</span></div>)}</div>}
    </>
  );
}

export default function GameNight({ keyCode, Logo, onBack, onAuthFail }) {
  const [data, setData] = useState(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [gameId, setGameId] = useState("");
  const [scope, setScope] = useState("game");
  const [view, setView] = useState("report");
  const want = useRef({ gameId: "", scope: "game" });
  want.current = { gameId, scope };

  const load = async (full) => {
    const { gameId: g, scope: s } = want.current;
    setBusy(true);
    try {
      const r = await fetch(`/api/scouting?night=1${g ? `&game=${encodeURIComponent(g)}` : ""}${s === "half" ? "&scope=half" : ""}${full ? "&full=1" : ""}`, { headers: { "x-scouting-key": keyCode } });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { if (d.error === "wrong_passcode" && onAuthFail) onAuthFail(); throw new Error(d.error || `http_${r.status}`); }
      // an answer for a game or view the coach has already left is dropped
      if (want.current.gameId === g && want.current.scope === s) { setData(d); setErr(""); }
    } catch (e) { setErr(ERR[e.message] || "Couldn't load the game. Check your connection."); }
    finally { setBusy(false); }
  };
  useEffect(() => { load(false); }, [gameId, scope]); // eslint-disable-line react-hooks/exhaustive-deps
  // A live game refreshes itself while this page is on screen. It stops when the game is final, when
  // the board has had no play for 20 minutes (the server says "quiet": a game nobody finalized), and
  // after 4 hours on this page. The board is on a free database plan, so idle refreshing matters.
  const live = !!(data && data.game && data.game.status === "live");
  const quiet = !!(data && data.quiet);
  const opened = useRef(Date.now());
  const [tired, setTired] = useState(false);
  const auto = live && !quiet && !tired;
  useEffect(() => {
    if (!auto) return undefined;
    const tick = () => {
      if (Date.now() - opened.current > POLL_FOR_MS) { setTired(true); return; }
      if (document.visibilityState === "visible") load(false);
    };
    const t = setInterval(tick, view === "timeout" ? POLL_TIMEOUT_MS : POLL_MS);
    document.addEventListener("visibilitychange", tick);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", tick); };
  }, [auto, view]); // eslint-disable-line react-hooks/exhaustive-deps

  const g = data && data.game;
  const pick = (id) => { setScope("game"); setGameId(id); if (view === "hudl" || view === "timeout") setView("report"); };
  const head = (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
      <button style={btn(false, true)} onClick={onBack}>‹ Scouting board</button>
      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        {data && data.at && <span style={small}>Updated {clock(data.at)}</span>}
        <button style={btn(false, true)} onClick={() => { opened.current = Date.now(); setTired(false); load(true); }} disabled={busy}>{busy ? "Loading…" : "Refresh"}</button>
      </div>
    </div>
  );
  if (!data) return <div style={{ display: "grid", gap: 14 }}>{head}<div style={small}>{err || "Loading the game…"}</div></div>;

  const games = data.games || [];
  const picker = games.length > 0 && (
    <label style={{ display: "block" }}>
      <div style={label}>Game</div>
      <select value={g ? g.id : ""} onChange={(e) => pick(e.target.value)} style={{ width: "100%", boxSizing: "border-box", marginTop: 4, background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.14)", borderRadius: 10, color: "#fff", padding: "10px 12px", fontFamily: SANS, fontSize: 15, appearance: "none", WebkitAppearance: "none" }}>
        {g && !games.some((x) => x.id === g.id) && <option value={g.id}>{shortDate(g.date)} · {g.opp}</option>}
        {games.map((x) => <option key={x.id} value={x.id}>{shortDate(x.date)} · {x.opp}{x.scrim ? " (scrimmage)" : ""}{x.status === "final" ? ` · ${x.us}-${x.them}` : x.status === "live" ? " · live" : " · not started"}</option>)}
      </select>
    </label>
  );
  if (!g) return <div style={{ display: "grid", gap: 14 }}>{head}{err && <div style={{ ...small, color: "#f87171" }}>{err}</div>}<div style={card}><div style={body}>No game on the Attitude Board yet. Once tonight's game is started there, it shows up here.</div></div>{picker}</div>;

  const up = g.status === "upcoming", fin = g.status === "final";
  const T = data.team, B = data.fouls && data.fouls.bonus, F = data.foul;
  const state = up ? "Not started" : fin ? (data.scope === "half" ? "First half" : "Final") : data.scope === "half" ? "First half" : periodName(g.period);
  const reportName = up ? "Report" : data.scope === "half" || (!fin && g.period <= 2) ? "Halftime report" : fin ? "Game report" : "Report so far";
  const statRows = up ? [] : [["Field goals", `${T.us.fg} (${T.us.fgp}%)`, `${T.them.fg} (${T.them.fgp}%)`], ["Threes", T.us.three, T.them.three], ["Free throws", T.us.ft, T.them.ft], ["Rebounds", `${T.us.reb} (${T.us.oreb} off.)`, `${T.them.reb} (${T.them.oreb} off.)`], ["Assists", T.us.ast, T.them.ast], ["Turnovers", T.us.to, T.them.to], ["Steals", T.us.stl, T.them.stl], ["Fouls", T.us.pf, T.them.pf]];
  const E = data.energy;
  // b.now = what a foul costs already, b.next = what the next one will cost ("two shots", "one and one" or "")
  const bonusLine = (b, who, they) => (b.now ? `${who} ${b.n} team fouls: ${they} ${b.now} on every foul now.` : b.next ? `${who} ${b.n} team fouls: the next one is ${b.next}.` : `${who} ${b.n} team foul${b.n === 1 ? "" : "s"}: ${b.toGive} to give.`);

  if (view === "timeout" && data.timeout) {
    const top = (
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
        <button style={btn(false, true)} onClick={() => { setScope("game"); setView("report"); }}>‹ Game night</button>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          {data.at && <span style={{ ...small, fontSize: 12 }}>{clock(data.at)}</span>}
          <button style={btn(false, true)} onClick={() => { opened.current = Date.now(); setTired(false); load(true); }} disabled={busy}>{busy ? "…" : "Refresh"}</button>
        </div>
      </div>
    );
    return (
      <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr)", gap: 8 }}>
        <TimeoutBoard t={data.timeout} g={g} live={live} top={top} />
        {err && <div style={{ ...small, color: "#f87171" }}>{err}</div>}
        {live && quiet && <div style={small}>No plays on the board for 20 minutes, so this stopped updating itself. Tap Refresh to check again.</div>}
      </div>
    );
  }

  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr)", gap: 14 }}>
      {head}
      {err && <div style={{ ...small, color: "#f87171" }}>{err}</div>}

      <div style={{ borderRadius: 18, border: "1px solid rgba(201,164,74,0.4)", background: "linear-gradient(135deg,#8a0038 0%,#4a0020 55%,#1c000d 100%)", padding: "18px 16px 16px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
          <span style={{ ...label, color: GOLD, letterSpacing: 3 }}>Game night{g.scrim ? " · scrimmage" : ""}</span>
          <span style={{ fontFamily: OSW, fontSize: 11.5, letterSpacing: 1.5, textTransform: "uppercase", padding: "4px 10px", borderRadius: 999, background: live ? "#dc2626" : "rgba(0,0,0,0.35)", color: "#fff", border: live ? "none" : "1px solid rgba(255,255,255,0.2)" }}>{live ? `Live · ${state}` : state}</span>
        </div>
        <div style={{ display: "flex", gap: 12, alignItems: "center", marginTop: 12 }}>
          {Logo && <Logo opp={g.opp} size={54} />}
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontFamily: OSW, fontWeight: 700, fontSize: 24, lineHeight: 1.1, textTransform: "uppercase", color: "#fff" }}>{g.loc === "home" ? "vs" : "@"} {g.opp}</div>
            <div style={{ fontFamily: SANS, fontSize: 14, color: "rgba(255,255,255,0.75)", marginTop: 3 }}>{shortDate(g.date)}{g.time ? ` · ${g.time}` : ""}</div>
          </div>
        </div>
        {!up && (
          <>
            <div style={{ display: "flex", alignItems: "baseline", gap: 14, marginTop: 14 }}>
              <span style={{ fontFamily: OSW, fontSize: 46, lineHeight: 1, color: "#fff" }}>{data.scope === "half" ? T.us.pts : g.us}</span>
              <span style={{ fontFamily: OSW, fontSize: 14, letterSpacing: 2, color: "rgba(255,255,255,0.6)" }}>ACES</span>
              <span style={{ flex: 1 }} />
              <span style={{ fontFamily: OSW, fontSize: 14, letterSpacing: 2, color: "rgba(255,255,255,0.6)" }}>THEM</span>
              <span style={{ fontFamily: OSW, fontSize: 46, lineHeight: 1, color: "rgba(255,255,255,0.85)" }}>{data.scope === "half" ? T.them.pts : g.them}</span>
            </div>
            {data.quarters.length > 0 && (
              <div style={{ display: "grid", gridTemplateColumns: `58px repeat(${data.quarters.length}, 1fr)`, gap: 2, marginTop: 12, fontFamily: SANS, fontSize: 14, textAlign: "center" }}>
                <span />{data.quarters.map((q) => <span key={q.p} style={{ ...label, fontSize: 10 }}>{qName(q.p)}</span>)}
                <span style={{ ...label, textAlign: "left", color: "rgba(255,255,255,0.75)" }}>Aces</span>{data.quarters.map((q) => <span key={q.p} style={{ color: "#fff", fontWeight: q.us > q.them ? 700 : 400 }}>{q.us}</span>)}
                <span style={{ ...label, textAlign: "left", color: "rgba(255,255,255,0.75)" }}>Them</span>{data.quarters.map((q) => <span key={q.p} style={{ color: "rgba(255,255,255,0.85)", fontWeight: q.them > q.us ? 700 : 400 }}>{q.them}</span>)}
              </div>
            )}
          </>
        )}
        {up && <div style={{ ...body, marginTop: 12, color: "rgba(255,255,255,0.8)" }}>This game hasn't started on the Attitude Board. The who to foul list from film is ready below.</div>}
      </div>

      {picker}

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {data.timeout && <button style={{ ...chip(false), borderColor: "rgba(220,38,38,0.8)", color: "#fff", background: "rgba(220,38,38,0.25)" }} onClick={() => { setScope("game"); setView("timeout"); }}>Timeout</button>}
        <button style={chip(view === "report")} onClick={() => setView("report")}>{reportName}</button>
        <button style={chip(view === "foul")} onClick={() => setView("foul")}>Who to foul</button>
        {data.hudl && <button style={chip(view === "hudl")} onClick={() => setView("hudl")}>Hudl check{data.hudl.full && data.hudl.n + data.hudl.scoring.length > 0 ? ` · ${data.hudl.n}` : ""}</button>}
        {data.canHalf && view === "report" && <span style={{ flex: 1 }} />}
        {data.canHalf && view === "report" && <button style={chip(data.scope === "half")} onClick={() => setScope("half")}>1st half</button>}
        {data.canHalf && view === "report" && <button style={chip(data.scope === "game")} onClick={() => setScope("game")}>Whole game</button>}
      </div>

      {view === "report" && up && <div style={card}><div style={body}>The report fills in once the game starts on the Attitude Board.</div></div>}
      {view === "report" && !up && (
        <>
          <div style={{ ...card, borderColor: "rgba(201,164,74,0.5)", background: "rgba(201,164,74,0.07)" }}>
            <div style={{ ...label, color: GOLD }}>{fin && data.scope !== "half" ? "What hurt us" : "Change these"}</div>
            {data.change.length ? data.change.map((c, i) => (
              <div key={i} style={{ display: "grid", gridTemplateColumns: "26px minmax(0,1fr)", gap: 8, padding: "10px 0", borderTop: i ? "1px solid rgba(255,255,255,0.08)" : 0 }}>
                <span style={{ fontFamily: OSW, fontSize: 20, color: GOLD }}>{i + 1}</span>
                <div><div style={{ fontFamily: OSW, fontSize: 18, letterSpacing: 0.5, textTransform: "uppercase", color: "#fff" }}>{c.t}</div><div style={{ ...body, marginTop: 2 }}>{c.d}</div></div>
              </div>
            )) : <div style={{ ...body, marginTop: 6 }}>Nothing jumps out in the numbers. Keep doing what's working.</div>}
          </div>

          {data.good.length > 0 && (
            <div style={{ ...card, borderColor: "rgba(74,222,128,0.35)" }}>
              <div style={{ ...label, color: "#4ade80" }}>Working</div>
              {data.good.map((c, i) => <div key={i} style={{ padding: "8px 0", borderTop: i ? "1px solid rgba(255,255,255,0.06)" : 0 }}><div style={{ ...body, fontWeight: 700, color: "#fff" }}>{c.t}</div><div style={body}>{c.d}</div></div>)}
            </div>
          )}

          <div style={card}>
            <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1.1fr) 1fr 1fr", gap: 4, alignItems: "center" }}>
              <span style={label}>Team numbers</span><span style={{ ...label, textAlign: "center", color: "rgba(255,255,255,0.75)" }}>Aces</span><span style={{ ...label, textAlign: "center", color: "rgba(255,255,255,0.75)" }}>Them</span>
              {statRows.map(([name, a, b]) => [
                <span key={name} style={{ ...small, color: "rgba(255,255,255,0.7)", padding: "7px 0", borderTop: "1px solid rgba(255,255,255,0.06)" }}>{name}</span>,
                <span key={name + "a"} style={{ ...body, textAlign: "center", color: "#fff", padding: "7px 0", borderTop: "1px solid rgba(255,255,255,0.06)" }}>{a}</span>,
                <span key={name + "b"} style={{ ...body, textAlign: "center", padding: "7px 0", borderTop: "1px solid rgba(255,255,255,0.06)" }}>{b}</span>,
              ])}
            </div>
            {E && E.goal > 0 && (
              <div style={{ marginTop: 12, paddingTop: 12, borderTop: "1px solid rgba(255,255,255,0.1)" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
                  <span style={label}>Energy</span>
                  <span style={{ ...body, color: "#fff" }}><b style={{ fontFamily: OSW, fontSize: 20 }}>{E.n}</b> hustle points{fin && data.scope !== "half" ? "" : ` · on pace for ${E.pace}`} · goal {E.goal}</span>
                </div>
                <div style={{ height: 8, borderRadius: 999, background: "rgba(255,255,255,0.1)", marginTop: 6, overflow: "hidden" }}><div style={{ width: `${Math.min(100, Math.round((100 * E.pace) / E.goal))}%`, height: "100%", background: E.pace >= E.goal ? "#4ade80" : GOLD }} /></div>
              </div>
            )}
          </div>

          <Rows title="Our players" rows={data.ours} empty="No stats yet." render={(p) => (
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "baseline" }}>
                <span style={{ ...body, fontWeight: 600, minWidth: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}><Num n={p.num} />{p.name}{p.tag && <span style={{ fontFamily: OSW, fontSize: 10.5, letterSpacing: 1.2, textTransform: "uppercase", marginLeft: 8, padding: "2px 8px", borderRadius: 999, color: p.tag === "hot" ? "#4ade80" : "#93c5fd", border: `1px solid ${p.tag === "hot" ? "#4ade80" : "#93c5fd"}` }}>{p.tag}</span>}</span>
                <span style={{ fontFamily: OSW, fontSize: 20, color: "#fff" }}>{p.pts}</span>
              </div>
              <div style={small}>FG {p.fg} · 3PT {p.three} · FT {p.ft} · {p.reb} reb · {p.ast} ast · {p.to} to{p.pf ? <span style={{ color: p.pf >= 3 ? "#f87171" : "inherit" }}> · {p.pf} foul{p.pf === 1 ? "" : "s"}</span> : null}{p.pm != null ? ` · ${p.pm > 0 ? "+" : ""}${p.pm}` : ""}</div>
            </div>
          )} />

          <Rows title="Their players" rows={data.theirs} sub={data.unnumbered > 0 ? `${data.unnumbered} of their ${data.themPts} points have no number on the board. When the scorer taps the shooter's number, more shows up here.` : ""} empty="No numbered shots for them yet." render={(p) => (
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "baseline" }}>
                <span style={{ ...body, fontWeight: 600, minWidth: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}><Num n={p.num} />{p.name || "No name on film"}</span>
                <span style={{ fontFamily: OSW, fontSize: 20, color: "#fff" }}>{p.pts}</span>
              </div>
              <div style={small}>FG {p.fg} · 3PT {p.fg3m}-{p.fg3a} · FT {p.ftm}-{p.fta}{p.pf ? ` · ${p.pf} foul${p.pf === 1 ? "" : "s"}` : ""}{p.ppg ? ` · averages ${p.ppg} on film` : ""}</div>
            </div>
          )} />

          {(data.fouls.us.length > 0 || data.fouls.them.length > 0 || B) && (
            <div style={card}>
              <div style={label}>Fouls</div>
              {B && <div style={{ ...body, marginTop: 6 }}>{bonusLine(B.us, "We have", "they shoot")} {bonusLine(B.them, "They have", "we shoot")}</div>}
              {data.fouls.us.length > 0 && <div style={{ ...body, marginTop: 6 }}><b style={{ color: "#fff" }}>Ours:</b> {data.fouls.us.map((p) => `#${p.num} ${p.name} ${p.pf}`).join(", ")}</div>}
              {data.fouls.them.length > 0 && <div style={{ ...body, marginTop: 6 }}><b style={{ color: "#fff" }}>Theirs:</b> {data.fouls.them.map((p) => `#${p.num}${p.name ? ` ${p.name}` : ""} ${p.pf}`).join(", ")}</div>}
              {data.fouls.themUnknown > 0 && <div style={{ ...small, marginTop: 6 }}>{data.fouls.themUnknown} of their fouls have no number on the board.</div>}
            </div>
          )}
        </>
      )}

      {view === "foul" && (
        <>
          {B && <div style={{ ...card, borderColor: "rgba(201,164,74,0.5)", background: "rgba(201,164,74,0.07)" }}><div style={{ ...label, color: GOLD }}>Team fouls · {B.span}</div><div style={{ ...body, marginTop: 6, color: "#fff" }}>{bonusLine(B.us, "We have", "they shoot")}</div><div style={{ ...body, marginTop: 2 }}>{bonusLine(B.them, "They have", "we shoot")}</div></div>}
          {!F.film && <div style={card}><div style={body}>No film on {g.opp} on the Scouting board, so there are no season numbers. Their free throws tonight show below when the scorer taps the shooter's number.</div></div>}
          {F.film && <div style={small}>Free throws from {F.filmGames} game{F.filmGames === 1 ? "" : "s"} on film this season, plus last season where we have it. Tonight's tries show when the scorer taps the shooter's number.</div>}
          {F.note && <div style={{ ...card, padding: "10px 14px" }}><div style={{ ...body, fontSize: 14 }}>{F.note}</div></div>}
          {F.foul.length > 0 && <Rows title="Foul him" tone="#4ade80" rows={F.foul} render={(r) => <FoulRow r={r} tone="#4ade80" />} />}
          {F.never.length > 0 && <Rows title="Do not foul" tone="#f87171" rows={F.never} render={(r) => <FoulRow r={r} tone="#f87171" />} />}
          {F.film && !F.foul.length && !F.never.length && <div style={card}><div style={body}>Nobody stands out either way on film yet (5 or more tries needed).</div></div>}
          {F.rest.length > 0 && <Rows title="Everyone else" rows={F.rest} render={(r) => <FoulRow r={r} />} />}
          {F.unnumbered && <div style={small}>Tonight they are also {F.unnumbered} on free throws nobody put a number on.</div>}
          {data.closers.length > 0 && <Rows title="Our best foul shooters" sub={`Who should have the ball late. From our film this season${fin ? "" : ", with tonight added"}.`} rows={data.closers} render={(r) => (
            <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) auto", gap: 10, alignItems: "center" }}>
              <div style={{ minWidth: 0 }}><div style={{ ...body, fontWeight: 600 }}><Num n={r.num} />{r.name}</div><div style={small}>{r.m}-{r.a}{r.tonight ? ` · tonight ${r.tonight}` : ""}</div></div>
              <div style={{ fontFamily: OSW, fontSize: 24, color: "#fff" }}>{r.pct}%</div>
            </div>
          )} />}
        </>
      )}

      {view === "hudl" && data.hudl && <HudlCheck h={data.hudl} />}

      {auto && <div style={small}>This page updates itself every 30 seconds while the game is live. It only reads the game; nothing here changes the Attitude Board. A play that was fixed on the board can take up to 10 minutes to show here; Refresh gets it sooner.</div>}
      {live && quiet && <div style={small}>No plays on the board for 20 minutes, so this page stopped updating itself. If the game is over, it still needs to be finalized on the Attitude Board. Tap Refresh to check again.</div>}
      {live && !quiet && tired && <div style={small}>This page has been open a long time, so it stopped updating itself. Tap Refresh to start again.</div>}
    </div>
  );
}
