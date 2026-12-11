// pages/RosterPage.jsx
import { useState } from "react";
import { FadeIn, Spade, PlayerModal, roster, rosterSeason } from "../shared";
import { rosterStats, rosterStatsThrough } from "../shared/rosterStats";

const NumberBadge = ({ number, initials, photo, size = 64, highlight }) => (
  photo
    ? <div style={{ width: size, height: size, borderRadius: "50%", overflow: "hidden", flexShrink: 0, border: "2px solid rgba(201,164,74,0.4)" }}><img src={photo} alt="" style={{ width: "100%", height: "100%", objectFit: "cover", objectPosition: "center 20%" }} /></div>
    : <div style={{ width: size, height: size, borderRadius: "50%", flexShrink: 0, background: "linear-gradient(135deg, #8a0038, #360017)", border: "2px solid rgba(201,164,74,0.4)", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "'Oswald',sans-serif", fontWeight: 700, fontSize: Math.round(size * (number ? 0.42 : 0.32)), color: "var(--gold)" }}>{number || initials}</div>
);

// Fields we don't have yet stay off the card instead of showing a stray "#" or "·".
const join = (...xs) => xs.filter(Boolean).join(" · ");
const initialsOf = (name) => String(name || "").split(/\s+/).filter(Boolean).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
// ─── Past varsity stats (see shared/rosterStats.js) ───────────
const GRADE_NUM = { Freshman: 9, Sophomore: 10, Junior: 11, Senior: 12 };
const CLASS_ABBR = { 9: "Fr", 10: "So", 11: "Jr", 12: "Sr" };
const endYear = (season) => Number(String(season).slice(0, 4)) + 1;
// His class in an earlier season, worked back from this season's grade.
const classIn = (grade, season) => {
  const now = GRADE_NUM[grade];
  return now ? CLASS_ABBR[now - (endYear(rosterSeason) - endYear(season))] || "" : "";
};
const avg = (n, g) => (g ? (n / g).toFixed(1) : "0.0");
const pct = (m, a) => (a ? (100 * m / a).toFixed(1) : "");
const shortDate = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
const sum = (rows) => rows.reduce((t, r) => { Object.keys(r).forEach((k) => { if (typeof r[k] === "number") t[k] = (t[k] || 0) + r[k]; }); return t; }, {});

const lbl = { fontFamily: "'Oswald',sans-serif", fontSize: 10, letterSpacing: 2, color: "rgba(255,255,255,0.35)", textTransform: "uppercase" };
const HIGHS = [["pts", "Points"], ["reb", "Rebounds"], ["ast", "Assists"], ["tpm", "3-pointers"]];

function CareerStats({ name, grade }) {
  const [mode, setMode] = useState("tot");
  const data = rosterStats[name];
  const box = { borderTop: "1px solid rgba(255,255,255,0.07)", paddingTop: 18, marginTop: 18 };
  if (!data?.seasons?.length) {
    return (
      <div style={box}>
        <div style={{ ...lbl, marginBottom: 8 }}>Varsity Stats</div>
        <div style={{ fontFamily: "'Source Sans 3',sans-serif", fontSize: 14, color: "rgba(255,255,255,0.6)", lineHeight: 1.6 }}>No varsity stats on file before this season.</div>
      </div>
    );
  }
  const seasons = data.seasons;
  const career = sum(seasons);
  const tot = mode === "tot";
  // Seasons run across (most players have one to three), stats run down, so it fits a phone.
  const statRows = [["gp", "GP"], ["pts", "PTS"], ["reb", "REB"], ["ast", "AST"], ["stl", "STL"], ["blk", "BLK"], ["fg", tot ? "FG" : "FG%"], ["tp", tot ? "3PT" : "3P%"], ["ft", tot ? "FT" : "FT%"]];
  const columns = seasons.length > 1 ? [...seasons, { ...career, season: "Career" }] : seasons;
  const cell = (r, k) => {
    if (k === "gp") return r.gp;
    if (k === "fg") return tot ? `${r.fgm}-${r.fga}` : pct(r.fgm, r.fga);
    if (k === "tp") return tot ? `${r.tpm}-${r.tpa}` : pct(r.tpm, r.tpa);
    if (k === "ft") return tot ? `${r.ftm}-${r.fta}` : pct(r.ftm, r.fta);
    return tot ? r[k] : avg(r[k], r.gp);
  };
  const th = { ...lbl, fontSize: 10.5, letterSpacing: 0.5, color: "rgba(255,255,255,0.55)", padding: "9px 6px 7px", textAlign: "right", fontWeight: 500, whiteSpace: "nowrap", verticalAlign: "bottom" };
  const td = { fontFamily: "'Source Sans 3',sans-serif", fontSize: 13.5, color: "rgba(255,255,255,0.82)", padding: "8px 6px", textAlign: "right", whiteSpace: "nowrap", borderTop: "1px solid rgba(255,255,255,0.06)", fontVariantNumeric: "tabular-nums" };
  const rowLbl = { ...td, ...lbl, fontSize: 10.5, letterSpacing: 1, color: "rgba(255,255,255,0.5)", textAlign: "left", paddingLeft: 10 };
  const isCareer = (c) => c.season === "Career";
  const tiles = [["Games", career.gp], ["Points", career.pts], ["Rebounds", career.reb], ["Assists", career.ast]];
  const highs = HIGHS.map(([k, label]) => [label, data.highs?.[k]]).filter(([, h]) => h && h.v >= 2);
  const btn = (on) => ({ fontFamily: "'Oswald',sans-serif", fontSize: 11, letterSpacing: 1.5, textTransform: "uppercase", padding: "6px 12px", borderRadius: 16, cursor: "pointer", border: `1px solid ${on ? "rgba(201,164,74,0.6)" : "rgba(255,255,255,0.15)"}`, background: on ? "rgba(201,164,74,0.14)" : "transparent", color: on ? "var(--gold)" : "rgba(255,255,255,0.6)" });

  return (
    <div style={box}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, marginBottom: 12, flexWrap: "wrap" }}>
        <div style={lbl}>Varsity Stats</div>
        <div style={{ display: "flex", gap: 6 }}>
          <button type="button" style={btn(tot)} onClick={() => setMode("tot")}>Totals</button>
          <button type="button" style={btn(!tot)} onClick={() => setMode("avg")}>Per game</button>
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 8, marginBottom: 14 }}>
        {tiles.map(([t, v]) => (
          <div key={t} style={{ background: "rgba(201,164,74,0.07)", border: "1px solid rgba(201,164,74,0.18)", borderRadius: 10, padding: "10px 6px", textAlign: "center" }}>
            <div style={{ fontFamily: "'Oswald',sans-serif", fontSize: 22, fontWeight: 700, color: "var(--gold)", lineHeight: 1.1 }}>{tot || t === "Games" ? v : avg(v, career.gp)}</div>
            <div style={{ ...lbl, fontSize: 8.5, letterSpacing: 1.2, marginTop: 4 }}>{t === "Games" ? t : tot ? `Career ${t}` : `${t} / game`}</div>
          </div>
        ))}
      </div>

      <div style={{ border: "1px solid rgba(255,255,255,0.07)", borderRadius: 10, overflow: "hidden" }}>
        <table style={{ borderCollapse: "collapse", width: "100%" }}>
          <thead>
            <tr>
              <th style={{ ...th, textAlign: "left" }} />
              {columns.map((c) => (
                <th key={c.season} style={{ ...th, color: isCareer(c) ? "var(--gold)" : th.color }}>
                  {c.season}
                  {!isCareer(c) && classIn(grade, c.season) && <div style={{ fontFamily: "'Source Sans 3',sans-serif", fontSize: 11, letterSpacing: 0, textTransform: "none", color: "rgba(255,255,255,0.35)", marginTop: 2 }}>{classIn(grade, c.season)}</div>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {statRows.map(([k, label]) => (
              <tr key={k}>
                <td style={rowLbl}>{label}</td>
                {columns.map((c) => <td key={c.season} style={{ ...td, ...(isCareer(c) ? { color: "var(--gold)", fontWeight: 600, background: "rgba(201,164,74,0.05)" } : null) }}>{cell(c, k)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {highs.length > 0 && (
        <div style={{ marginTop: 16 }}>
          <div style={{ ...lbl, marginBottom: 8 }}>Varsity Career Highs</div>
          {highs.map(([label, h]) => (
            <div key={label} style={{ display: "flex", alignItems: "baseline", gap: 10, padding: "6px 0", borderTop: "1px solid rgba(255,255,255,0.05)" }}>
              <span style={{ fontFamily: "'Oswald',sans-serif", fontSize: 18, fontWeight: 700, color: "var(--gold)", minWidth: 28, textAlign: "right" }}>{h.v}</span>
              <span style={{ fontFamily: "'Source Sans 3',sans-serif", fontSize: 13.5, color: "rgba(255,255,255,0.75)" }}>{label} <span style={{ color: "rgba(255,255,255,0.45)" }}>vs {h.opp}, {shortDate(h.date)}</span></span>
            </div>
          ))}
        </div>
      )}
      <div style={{ fontFamily: "'Source Sans 3',sans-serif", fontSize: 11.5, color: "rgba(255,255,255,0.35)", marginTop: 12 }}>Varsity games only, through the {rosterStatsThrough} season.</div>
    </div>
  );
}

const toPerson = (p) => ({
  name: p.name,
  photo: p.photo,
  eyebrow: join(p.number ? `#${p.number}` : "", p.pos) || `${rosterSeason} Varsity`,
  tags: [p.grade].filter(Boolean),
  rows: [
    { label: "Position", value: p.pos },
    { label: "Height", value: p.height },
  ].filter((r) => r.value),
  body: p.bio || "",
  extra: <CareerStats name={p.name} grade={p.grade} />,
});

export default function RosterPage() {
  const [selected, setSelected] = useState(null);

  return (
    <section id="roster" style={{ background: "#0a0005", padding: "120px 5% 100px", minHeight: "100vh" , position: "relative", overflow: "hidden" }}>
      <div className="ghost-word" style={{ top: 110, transform: "none", left: "auto", right: "-2%" }}>ROSTER</div>
      <PlayerModal person={selected} onClose={() => setSelected(null)} />
      <div style={{ maxWidth: 1000, margin: "0 auto" }}>
        <FadeIn>
          <div className="section-label"><Spade size={14} color="#840036" /> {rosterSeason} Varsity</div>
          <h2 className="section-title">The<br /><span style={{ color: "var(--gold)" }}>Roster</span></h2>
          <div className="divider" />
          <p style={{ fontFamily: "'Source Sans 3',sans-serif", fontSize: 15, color: "rgba(255,255,255,0.55)", marginTop: 20, lineHeight: 1.8, maxWidth: 640 }}>
            Meet the {rosterSeason} Lower Merion Aces. Tap any player for his profile and past varsity stats.
          </p>
        </FadeIn>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(230px, 1fr))", gap: 14, marginTop: 44 }}>
          {roster.map((p, i) => (
            <FadeIn key={i} delay={Math.min(i, 10) * 0.04}>
              <div onClick={() => setSelected(toPerson(p))} style={{
                display: "flex", alignItems: "center", gap: 14,
                background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.07)",
                borderRadius: 12, padding: "16px 18px", cursor: "pointer", transition: "all 0.2s ease",
              }}
                onMouseEnter={e => { e.currentTarget.style.transform = "translateY(-2px)"; e.currentTarget.style.borderColor = "rgba(132,0,54,0.5)"; e.currentTarget.style.boxShadow = "0 10px 28px rgba(0,0,0,0.4)"; }}
                onMouseLeave={e => { e.currentTarget.style.transform = "none"; e.currentTarget.style.borderColor = "rgba(255,255,255,0.07)"; e.currentTarget.style.boxShadow = "none"; }}>
                <NumberBadge number={p.number} initials={initialsOf(p.name)} photo={p.photo} size={58} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontFamily: "'Oswald',sans-serif", fontSize: 16, fontWeight: 500, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{p.name}</div>
                  <div style={{ fontFamily: "'Source Sans 3',sans-serif", fontSize: 12, color: "var(--gold)", marginTop: 2 }}>{join(p.number ? `#${p.number}` : "", p.pos) || "Varsity"}</div>
                  {join(p.grade, p.height) && <div style={{ fontFamily: "'Source Sans 3',sans-serif", fontSize: 11, color: "rgba(255,255,255,0.4)", marginTop: 2 }}>{join(p.grade, p.height)}</div>}
                </div>
                <span style={{ color: "rgba(255,255,255,0.25)", fontSize: 18, flexShrink: 0 }}>›</span>
              </div>
            </FadeIn>
          ))}
        </div>
      </div>
    </section>
  );
}
