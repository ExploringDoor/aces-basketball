// Home page strip: "Aces in College". Lower Merion grads' box lines from the latest night
// any of them played (within the last week), plus who plays tonight. Reads the same file as
// the Alumni Tracker (public/data/cl-alumni.json), which is updated every morning. Hides itself
// when there's nothing recent to show (off season).
import { useEffect, useState } from "react";
import { Avatar } from "./index";
import { findReunions, reunionOpponents, gameBadges } from "./trackerLogic";

const OSW = "'Oswald',sans-serif";
const SANS = "'Source Sans 3',sans-serif";
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const easternToday = () => {
  try { return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date()); }
  catch { return new Date().toISOString().slice(0, 10); }
};
const asDate = (s) => new Date(s + "T12:00:00Z");
const addDays = (s, n) => { const d = asDate(s); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const dayLabel = (s) => { const d = asDate(s); return `${DOW[d.getUTCDay()]}, ${MON[d.getUTCMonth()]} ${d.getUTCDate()}`; };
const yy = (p) => (p.grad ? ` ’${String(p.grad).slice(-2)}` : "");
const siteWord = (s) => (s === "A" ? "at" : "vs");
const safeUrl = (u) => (typeof u === "string" && u.startsWith("https://") ? u : "");
const tipMinutes = (t) => {
  const m = /(\d{1,2})(?::(\d{2}))?\s*([AP])\.?M/i.exec(String(t || ""));
  if (!m) return 24 * 60;
  return ((Number(m[1]) % 12) + (m[3].toUpperCase() === "P" ? 12 : 0)) * 60 + Number(m[2] || 0);
};

export default function AcesInCollege({ goTo }) {
  const [players, setPlayers] = useState(null);
  useEffect(() => {
    let live = true;
    fetch("/data/cl-alumni.json", { cache: "no-cache" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (live && d) setPlayers(Object.values(d).filter(Boolean)); })
      .catch(() => {});
    return () => { live = false; };
  }, []);
  if (!players || !players.length) return null;

  const reunions = findReunions(players);
  const lm = players.filter((p) => p.hs === "Lower Merion");
  const lastName = (p) => p.name.split(" ").slice(-1)[0];
  const tagsFor = (p, g) => {
    const k = `${g.date}|${g.opp}`;
    const out = [...(gameBadges(p).get(k) || [])];
    const foes = reunionOpponents(p, reunions).get(k);
    if (foes && foes.length) out.push("vs " + foes.map(lastName).join(" and "));
    return out;
  };
  const today = easternToday();
  const weekAgo = addDays(today, -7);
  const played = [];
  const tonight = [];
  for (const p of lm) {
    for (const g of Array.isArray(p.games) ? p.games : []) {
      if (g.result && g.box && !g.box.dnp && g.date < today && g.date >= weekAgo) played.push({ p, g });
      if (!g.result && g.date === today) tonight.push({ p, g });
    }
  }
  const lastDay = played.map((x) => x.g.date).sort().pop();
  const lines = played.filter((x) => x.g.date === lastDay).sort((a, b) => (b.g.box.pts || 0) - (a.g.box.pts || 0));
  tonight.sort((a, b) => tipMinutes(a.g.time) - tipMinutes(b.g.time));
  if (!lines.length && !tonight.length) return null;

  const when = lastDay === addDays(today, -1) ? "Last night" : lastDay ? dayLabel(lastDay) : "";

  return (
    <section style={{ background: "linear-gradient(180deg,#0d0008,#0a0005)", borderTop: "1px solid rgba(201,164,74,0.22)", padding: "26px 5% 28px" }}>
      <div style={{ maxWidth: 1100, margin: "0 auto" }}>
        <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 12, flexWrap: "wrap", marginBottom: 14 }}>
          <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
            <span style={{ fontFamily: OSW, fontSize: 18, fontWeight: 700, letterSpacing: 2, color: "#fff", textTransform: "uppercase" }}>Aces in College</span>
            {lines.length > 0 && <span style={{ fontFamily: OSW, fontSize: 12, letterSpacing: 2.5, color: "var(--gold)", textTransform: "uppercase" }}>{when}</span>}
          </div>
          <button onClick={() => goTo && goTo("tracker")} style={{ fontFamily: OSW, fontSize: 11, letterSpacing: 2, textTransform: "uppercase", color: "var(--gold)", background: "transparent", border: "1px solid rgba(201,164,74,0.4)", borderRadius: 8, padding: "8px 14px", cursor: "pointer" }}>
            Alumni Tracker ›
          </button>
        </div>

        {lines.length > 0 && (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 250px), 1fr))", gap: 10 }}>
            {lines.map(({ p, g }) => {
              const b = g.box;
              const link = safeUrl(g.url);
              const Tag = link ? "a" : "div";
              const win = g.result[0] === "W";
              return (
                <Tag key={p.name + g.date} {...(link ? { href: link, target: "_blank", rel: "noopener noreferrer", title: "Open the official box score" } : {})}
                  style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, padding: "12px 14px", borderRadius: 12, background: "rgba(132,0,54,0.18)", border: "1px solid rgba(201,164,74,0.22)", textDecoration: "none", color: "inherit", minWidth: 0 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                    {p.photo && <Avatar name={p.name} photo={p.photo} size={42} highlight />}
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontFamily: SANS, fontSize: 15, fontWeight: 700, color: "#fff", lineHeight: 1.25 }}>{p.name}<span style={{ fontWeight: 400, color: "rgba(255,255,255,0.45)", fontSize: 13 }}>{yy(p)}</span></div>
                      <div style={{ fontFamily: SANS, fontSize: 13, color: "rgba(255,255,255,0.7)", lineHeight: 1.35 }}>
                        {p.college} <span style={{ color: win ? "#4ade80" : "#f87171", fontWeight: 600 }}>{g.result}</span> {siteWord(g.site)} {g.opp}
                      </div>
                      {tagsFor(p, g).length > 0 && (
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 5, marginTop: 5 }}>
                          {tagsFor(p, g).map((t) => <span key={t} style={{ fontFamily: OSW, fontSize: 10, letterSpacing: 1.2, textTransform: "uppercase", color: "var(--gold)", border: "1px solid rgba(201,164,74,0.45)", borderRadius: 999, padding: "1px 7px" }}>{t}</span>)}
                        </div>
                      )}
                    </div>
                  </div>
                  <div style={{ textAlign: "right", fontFamily: OSW, lineHeight: 1.1, flexShrink: 0 }}>
                    <div style={{ fontSize: 24, fontWeight: 700, color: "#fff" }}>{b.pts ?? 0}<span style={{ fontSize: 10, letterSpacing: 1, color: "rgba(255,255,255,0.5)", marginLeft: 3 }}>PTS</span></div>
                    <div style={{ fontSize: 11.5, letterSpacing: 0.5, color: "rgba(255,255,255,0.55)" }}>{b.reb ?? 0} REB · {b.ast ?? 0} AST</div>
                  </div>
                </Tag>
              );
            })}
          </div>
        )}

        {tonight.length > 0 && (
          <div style={{ fontFamily: SANS, fontSize: 14, color: "rgba(255,255,255,0.7)", lineHeight: 1.6, marginTop: lines.length ? 12 : 0 }}>
            <span style={{ fontFamily: OSW, fontSize: 12, letterSpacing: 2.5, color: "var(--gold)", textTransform: "uppercase", marginRight: 8 }}>Tonight</span>
            {tonight.map(({ p, g }, i) => (
              <span key={p.name + g.opp}>
                {i > 0 && <span style={{ color: "rgba(255,255,255,0.3)" }}> · </span>}
                <strong style={{ color: "#fff" }}>{p.name}</strong>, {p.college} {siteWord(g.site)} {g.opp}{g.time && g.time !== "TBA" ? `, ${g.time}` : ""}
                {tagsFor(p, g).filter((t) => t.startsWith("vs ")).map((t) => <span key={t} style={{ color: "var(--gold)" }}> (reunion {t})</span>)}
              </span>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
