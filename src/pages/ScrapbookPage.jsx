// pages/ScrapbookPage.jsx
// The biggest games from 1990-91 to 2017-18 with the Inquirer's clippings.
// Data: src/shared/scrapbook.js, pictures: public/scrapbook/.
import { useState, useEffect } from "react";
import { createPortal } from "react-dom";
import { FadeIn, Spade } from "../shared";
import { scrapbook } from "../shared/scrapbook";
import { programSeasons } from "../shared/programHistory";

const OSW = "'Oswald',sans-serif";
const SANS = "'Source Sans 3',sans-serif";
const SERIF = "Georgia,'Times New Roman',serif";
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

const longDate = (d) => { const [y, m, day] = d.split("-").map(Number); return `${MONTHS[m - 1]} ${day}, ${y}`; };
const vsOrAt = (opp) => (opp.startsWith("at ") ? opp : `vs ${opp}`);
const record = Object.fromEntries(programSeasons.map(r => [r[0], r[1]]));

// Group the games by season, oldest first.
const seasons = [];
for (const g of scrapbook) {
  const last = seasons[seasons.length - 1];
  if (last && last.season === g.season) last.games.push(g);
  else seasons.push({ season: g.season, games: [g] });
}

function Viewer({ game, onClose }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    const was = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", onKey); document.body.style.overflow = was; };
  }, [onClose]);
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={`Clipping: ${vsOrAt(game.opp)}, ${longDate(game.d)}`} onClick={onClose}
      style={{ position: "fixed", inset: 0, zIndex: 99999, background: "rgba(0,0,0,0.94)", overflowY: "auto", WebkitOverflowScrolling: "touch", padding: "64px 12px 40px" }}>
      <button onClick={onClose} aria-label="Close" autoFocus style={{ position: "fixed", top: 12, right: 12, width: 42, height: 42, borderRadius: "50%", border: "1px solid rgba(255,255,255,0.25)", background: "rgba(0,0,0,0.7)", color: "#fff", fontSize: 18, cursor: "pointer", zIndex: 2 }}>✕</button>
      <div onClick={e => e.stopPropagation()} style={{ maxWidth: 900, margin: "0 auto" }}>
        <div style={{ fontFamily: OSW, fontSize: 13, letterSpacing: 2, color: "var(--gold)", textTransform: "uppercase", marginBottom: 10, paddingRight: 48 }}>{longDate(game.d)} · {vsOrAt(game.opp)} · <span style={{ whiteSpace: "nowrap" }}>{game.r}</span></div>
        <div style={{ background: "#f4f1ea", borderRadius: 8, padding: 8 }}>
          <img src={`/scrapbook/${game.img}`} alt={`Philadelphia Inquirer clipping, ${longDate(game.d)}`} style={{ display: "block", width: "100%", height: "auto" }} />
        </div>
        {game.clip && <a href={game.clip} target="_blank" rel="noopener noreferrer" style={{ display: "inline-block", marginTop: 14, fontFamily: SANS, fontSize: 14, color: "var(--gold)" }}>Open it on newspapers.com ›</a>}
      </div>
    </div>,
    document.body
  );
}

function Game({ g, onOpen }) {
  const win = g.r.startsWith("W");
  return (
    <article className={g.img ? "sb-game sb-has-img" : "sb-game"} style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.08)", borderRadius: 14, padding: "18px 18px 20px", marginTop: 12 }}>
      <div className="sb-text">
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "baseline", gap: "4px 12px" }}>
          <div style={{ fontFamily: OSW, fontSize: 12, letterSpacing: 1.6, color: "rgba(255,255,255,0.5)", textTransform: "uppercase" }}>{longDate(g.d)}</div>
          <div style={{ fontFamily: OSW, fontSize: 12, letterSpacing: 1.2, color: win ? "var(--gold)" : "rgba(255,255,255,0.55)" }}>{g.r}</div>
        </div>
        <h3 style={{ fontFamily: OSW, fontSize: 21, fontWeight: 600, letterSpacing: 0.6, color: "#fff", textTransform: "uppercase", margin: "6px 0 0", lineHeight: 1.2 }}>{vsOrAt(g.opp)}</h3>
        {g.head && <p style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 18, color: "#f1e6c8", lineHeight: 1.35, margin: "10px 0 0" }}>&ldquo;{g.head}&rdquo;</p>}
        <p style={{ fontFamily: SANS, fontSize: 15, color: "rgba(255,255,255,0.72)", lineHeight: 1.6, margin: "10px 0 0" }}>{g.what}</p>
        {g.clip && <a href={g.clip} target="_blank" rel="noopener noreferrer" style={{ display: "inline-block", marginTop: 12, fontFamily: SANS, fontSize: 14, color: "var(--gold)", textDecoration: "none" }}>Read the clipping on newspapers.com ›</a>}
      </div>
      {g.img && (
        <button className="sb-img" onClick={() => onOpen(g)} aria-label={`Open the clipping from ${longDate(g.d)}`}
          style={{ display: "block", width: "100%", padding: 8, border: 0, borderRadius: 8, background: "#f4f1ea", cursor: "zoom-in" }}>
          <img src={`/scrapbook/${g.img}`} alt={`Philadelphia Inquirer clipping, ${longDate(g.d)}`} loading="lazy" style={{ display: "block", width: "100%", height: "auto" }} />
        </button>
      )}
    </article>
  );
}

const css = `
.sb-img { margin-top: 16px; }
@media (min-width: 820px) {
  .sb-has-img { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.1fr); gap: 26px; align-items: start; }
  .sb-has-img .sb-img { margin-top: 0; }
  .sb-has-img .sb-img img { max-height: 640px; object-fit: contain; }
}
`;

export default function ScrapbookPage() {
  const [open, setOpen] = useState(null);
  return (
    <section id="scrapbook" style={{ background: "linear-gradient(180deg, #0a0a0a, #0d000a)", padding: "120px 5% 100px", minHeight: "100vh", position: "relative", overflow: "hidden", isolation: "isolate" }}>
      <style>{css}</style>
      <div className="ghost-word" style={{ top: 110, transform: "none" }}>CLIPPINGS</div>
      <div style={{ maxWidth: 1000, margin: "0 auto" }}>
        <FadeIn>
          <div className="section-label"><Spade size={14} color="#840036" /> In the Paper</div>
          <h2 className="section-title">Scrap<span style={{ color: "var(--gold)" }}>book</span></h2>
          <div className="divider" />
          <p style={{ fontFamily: SANS, fontSize: 16, color: "rgba(255,255,255,0.7)", lineHeight: 1.65, maxWidth: 680, margin: "18px 0 0" }}>
            The biggest Aces games from 1990-91 to 2017-18, as the Philadelphia Inquirer covered them. Tap a clipping to read it.
          </p>
        </FadeIn>

        {seasons.map(s => (
          <div key={s.season} style={{ marginTop: 40 }}>
            <h2 style={{ fontFamily: OSW, fontSize: 14, letterSpacing: 4, color: "var(--gold)", textTransform: "uppercase", margin: 0, fontWeight: 500 }}>
              {s.season}{record[s.season] ? <span style={{ color: "rgba(255,255,255,0.45)" }}> · {record[s.season]}</span> : null}
            </h2>
            {s.games.map(g => <Game key={g.d} g={g} onOpen={setOpen} />)}
          </div>
        ))}
      </div>
      {open && <Viewer game={open} onClose={() => setOpen(null)} />}
    </section>
  );
}
