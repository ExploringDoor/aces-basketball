// pages/PlayoffPicturePage.jsx
// The playoff picture: where the Aces sit in PIAA District 1's own power ratings (the numbers
// that seed the district tournament), who is around them, and where the lines are (Adam,
// 12/18/26: "Playoff picture. Where the Aces sit in the District 1 rankings and what they need
// to get in").
//
// Data: /api/district, the Class 6A table the server reads from District 1 once a night
// (api/district-sync.js), with this season's rules and dates. Nothing here is typed in by hand.
import { useEffect, useState } from "react";
import { FadeIn, Spade, scheduleSeason, centralLeagueTeams } from "../shared";
import { ordinal, dayLabel, seedStatus, spotsFrom, movement, inLeague } from "../shared/playoffLogic";

const OSW = "'Oswald',sans-serif";
const SANS = "'Source Sans 3',sans-serif";
const GREEN = "#4ade80", RED = "#f87171";
const LEAGUE = centralLeagueTeams.map((t) => t.name);
const COLS = "26px 1fr 44px 58px";   // narrow side columns so every school name fits on a phone

const easternToday = () => {
  try { return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date()); }
  catch { return new Date().toISOString().slice(0, 10); }
};
const record = (t) => `${t.w}-${t.l}${t.t ? `-${t.t}` : ""}`;
const spots = (n) => `${n} ${n === 1 ? "spot" : "spots"}`;

function Line({ label, color }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "7px 16px", background: "rgba(0,0,0,0.5)" }}>
      <span style={{ flex: 1, height: 2, background: color, opacity: 0.75 }} />
      <span style={{ fontFamily: OSW, fontSize: 10.5, letterSpacing: 1.6, textTransform: "uppercase", color, whiteSpace: "nowrap" }}>{label}</span>
      <span style={{ flex: 1, height: 2, background: color, opacity: 0.75 }} />
    </div>
  );
}

export default function PlayoffPicturePage() {
  const [data, setData] = useState(null);
  const [state, setState] = useState("loading");   // loading | ready | empty | failed
  const [tries, setTries] = useState(0);

  useEffect(() => {
    let live = true;
    setState("loading");
    fetch("/api/district", { cache: "no-cache" })
      .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then((d) => {
        if (!live) return;
        if (d && Array.isArray(d.teams) && d.teams.length) { setData(d); setState("ready"); }
        else setState("empty");
      })
      .catch((e) => { if (live) setState(e === 404 ? "empty" : "failed"); });
    return () => { live = false; };
  }, [tries]);

  const us = data ? data.teams.find((t) => t.school === data.us) : null;
  const rules = data ? data.rules : null;
  const status = us ? seedStatus(us.seed, rules, data.rounds) : null;
  const gap = us ? spotsFrom(us.seed, rules) : null;
  const move = us ? movement(data.history, us.seed) : null;
  const seedsSet = data ? easternToday() > data.seedMeeting : false;
  const early = us ? us.w + us.l + us.t < 10 : false;
  const updated = (() => {
    try { return data && data.asof ? dayLabel(new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(data.asof)), true) : ""; }
    catch { return ""; }
  })();
  // District 1 names a season for the spring: 2027 is the 2026-27 season.
  const season = data && data.year ? `${data.year - 1}-${String(data.year).slice(-2)}` : scheduleSeason;
  const toneColor = status ? (status.tone === "out" ? RED : status.tone === "in" ? "rgba(255,255,255,0.9)" : GREEN) : "#fff";

  return (
    <section id="playoffs" style={{ background: "linear-gradient(180deg, #0a0a0a, #0d000a)", padding: "120px 5% 100px", minHeight: "100vh", position: "relative", overflow: "hidden", isolation: "isolate" }}>
      <style>{`.pp-link:focus-visible, .pp-btn:focus-visible { outline: 2px solid var(--gold); outline-offset: 2px; }`}</style>
      <div className="ghost-word" style={{ top: 110, transform: "none" }}>FEBRUARY</div>
      {/* mini-hero photo band */}
      <div style={{ position: "absolute", top: 0, left: 0, right: 0, height: 380, zIndex: -1, backgroundImage: "linear-gradient(180deg, rgba(74,0,30,0.42) 0%, rgba(10,0,5,0.72) 52%, rgba(10,0,5,1) 96%), url('/Lower_Merion_ACES_Bball_vs_Penncrest_02-10-2025-327.jpg')", backgroundSize: "cover", backgroundPosition: "center 28%", pointerEvents: "none" }} />
      <div style={{ maxWidth: 860, margin: "0 auto" }}>
        <FadeIn>
          <div className="section-label"><Spade size={14} color="#840036" /> {season} District 1 {data ? data.label : "Class 6A"}</div>
          <h2 className="section-title">Playoff<br /><span style={{ color: "var(--gold)" }}>Picture</span></h2>
          <div className="divider" />
          <p style={{ fontFamily: SANS, fontSize: 15, color: "rgba(255,255,255,0.6)", marginTop: 18, lineHeight: 1.7, maxWidth: 620 }}>
            District 1 seeds its tournament with a power rating for every team. This is where the Aces stand in it.
          </p>
        </FadeIn>

        {state === "loading" && (
          <p style={{ fontFamily: SANS, fontSize: 14, color: "rgba(255,255,255,0.45)", marginTop: 34 }}>Loading the ratings…</p>
        )}
        {state === "empty" && (
          <div style={{ marginTop: 30, padding: "22px 20px", borderRadius: 12, border: "1px solid rgba(255,255,255,0.08)", background: "rgba(255,255,255,0.02)", fontFamily: SANS, fontSize: 15, color: "rgba(255,255,255,0.7)", lineHeight: 1.6 }}>
            The District 1 ratings will show here once they are posted for this season.
          </div>
        )}
        {state === "failed" && (
          <div style={{ marginTop: 30, padding: "22px 20px", borderRadius: 12, border: "1px solid rgba(255,255,255,0.08)", background: "rgba(255,255,255,0.02)", fontFamily: SANS, fontSize: 15, color: "rgba(255,255,255,0.7)", lineHeight: 1.6 }}>
            The ratings didn't load.{" "}
            <button className="pp-btn" onClick={() => setTries((n) => n + 1)} style={{ font: "inherit", color: "var(--gold)", background: "none", border: "none", padding: 0, cursor: "pointer", textDecoration: "underline" }}>Try again</button>
          </div>
        )}

        {state === "ready" && us && (
          <>
            {/* Where the Aces stand */}
            <FadeIn delay={0.1}>
              <div style={{ marginTop: 30, borderRadius: 14, padding: "24px 22px 22px", background: "linear-gradient(135deg, rgba(132,0,54,0.30), rgba(0,0,0,0.55))", border: "1px solid rgba(201,164,74,0.4)" }}>
                <div style={{ display: "flex", alignItems: "flex-end", gap: 16, flexWrap: "wrap" }}>
                  <div style={{ fontFamily: OSW, fontWeight: 700, fontSize: "clamp(64px, 17vw, 96px)", lineHeight: 1, color: "var(--gold)" }}>{ordinal(us.seed)}</div>
                  <div style={{ paddingBottom: 12 }}>
                    <div style={{ fontFamily: OSW, fontSize: 17, letterSpacing: 1, textTransform: "uppercase", color: "#fff" }}>of {data.teams.length} in {data.label}</div>
                    <div style={{ fontFamily: SANS, fontSize: 14, color: "rgba(255,255,255,0.6)", marginTop: 3 }}>
                      Lower Merion · {record(us)} · rating {us.rating.toFixed(3)}
                    </div>
                  </div>
                </div>
                {move && (
                  <div style={{ fontFamily: SANS, fontSize: 13, color: move.dir === "up" ? GREEN : RED, marginTop: 12 }}>
                    {move.dir === "up" ? "Up" : "Down"} from {ordinal(move.from)} on {dayLabel(move.date, true)}
                  </div>
                )}
                <div style={{ marginTop: 18, paddingTop: 16, borderTop: "1px solid rgba(255,255,255,0.1)" }}>
                  <div style={{ fontFamily: OSW, fontSize: 11, letterSpacing: 2, textTransform: "uppercase", color: "rgba(255,255,255,0.45)" }}>
                    {seedsSet ? "Where the seeds landed" : "If the playoffs started today"}
                  </div>
                  <div style={{ fontFamily: OSW, fontSize: 24, fontWeight: 600, color: toneColor, marginTop: 5, lineHeight: 1.15 }}>{status.headline}</div>
                  <div style={{ fontFamily: SANS, fontSize: 14.5, color: "rgba(255,255,255,0.72)", marginTop: 6, lineHeight: 1.55 }}>{status.detail}</div>
                  <div style={{ fontFamily: SANS, fontSize: 13.5, color: "rgba(255,255,255,0.55)", marginTop: 10, lineHeight: 1.6 }}>
                    {gap.field >= 0
                      ? <>{gap.field === 0 ? "The last team in." : `${spots(gap.field)} above the playoff line.`}{" "}</>
                      : <>{spots(-gap.field)} below the playoff line.{" "}</>}
                    {gap.bye > 0 && `${spots(gap.bye)} above the bye line.`}
                    {gap.bye === 0 && "The last team with a bye."}
                    {gap.bye < 0 && gap.field >= 0 && `${spots(-gap.bye)} below the bye line.`}
                  </div>
                </div>
              </div>
            </FadeIn>

            {/* The rules in three numbers */}
            <FadeIn delay={0.14}>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0,1fr))", gap: 10, marginTop: 14 }}>
                {[
                  { n: `${rules.qualify}`, l: `of ${rules.field} make the district playoffs` },
                  { n: `${rules.byes}`, l: "skip the first round" },
                  { n: `${rules.state}`, l: "go on to the state tournament" },
                ].map((s) => (
                  <div key={s.l} style={{ borderRadius: 12, padding: "14px 10px 13px", textAlign: "center", background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.07)" }}>
                    <div style={{ fontFamily: OSW, fontSize: 30, fontWeight: 700, color: "var(--gold)", lineHeight: 1 }}>{s.n}</div>
                    <div style={{ fontFamily: SANS, fontSize: 12, color: "rgba(255,255,255,0.6)", marginTop: 6, lineHeight: 1.35 }}>{s.l}</div>
                  </div>
                ))}
              </div>
              {early && !seedsSet && (
                <p style={{ fontFamily: SANS, fontSize: 13, color: "rgba(255,255,255,0.45)", marginTop: 12, lineHeight: 1.6 }}>
                  It's early. Ratings swing a lot until every team has played more games.
                </p>
              )}
            </FadeIn>

            {/* The full table */}
            <FadeIn delay={0.18}>
              <div style={{ marginTop: 26, borderRadius: 12, overflow: "hidden", border: "1px solid rgba(255,255,255,0.06)" }}>
                <div style={{ display: "grid", gridTemplateColumns: COLS, gap: 6, padding: "12px 16px", background: "rgba(132,0,54,0.4)", fontFamily: OSW, fontSize: 10, letterSpacing: 2, color: "var(--gold)", textTransform: "uppercase", alignItems: "center" }}>
                  <div>#</div><div>School</div>
                  <div style={{ textAlign: "center" }}>W-L</div>
                  <div style={{ textAlign: "right" }}>Rating</div>
                </div>
                {data.teams.map((t, i) => {
                  const isLM = t.school === data.us;
                  const league = inLeague(t.school, LEAGUE);
                  const out = t.seed > rules.qualify;
                  return (
                    <div key={t.school}>
                      <div style={{
                        display: "grid", gridTemplateColumns: COLS, gap: 6, alignItems: "center", padding: "11px 16px",
                        background: isLM ? "rgba(132,0,54,0.26)" : i % 2 === 0 ? "rgba(255,255,255,0.02)" : "transparent",
                        borderLeft: isLM ? "3px solid var(--gold)" : "3px solid transparent",
                        borderBottom: "1px solid rgba(255,255,255,0.04)",
                        opacity: out && !isLM ? 0.62 : 1,
                      }}>
                        <div style={{ fontFamily: OSW, fontSize: 14, color: isLM ? "var(--gold)" : "rgba(255,255,255,0.45)", fontWeight: isLM ? 700 : 400 }}>{t.seed}</div>
                        <div style={{ minWidth: 0, display: "flex", alignItems: "center", gap: 8 }}>
                          <span style={{ fontFamily: SANS, fontSize: 14.5, fontWeight: isLM ? 700 : 500, color: isLM ? "var(--gold)" : "rgba(255,255,255,0.88)", lineHeight: 1.25 }}>{t.school}</span>
                          {league && !isLM && <span title="Central League" style={{ flexShrink: 0, fontFamily: OSW, fontSize: 9, letterSpacing: 1, padding: "2px 5px", borderRadius: 4, color: "rgba(255,255,255,0.75)", border: "1px solid rgba(255,255,255,0.22)" }}>CL</span>}
                        </div>
                        <div style={{ textAlign: "center", fontFamily: OSW, fontSize: 14, color: "rgba(255,255,255,0.8)" }}>{record(t)}</div>
                        <div style={{ textAlign: "right", fontFamily: OSW, fontSize: 14, color: isLM ? "var(--gold)" : "rgba(255,255,255,0.6)" }}>{t.rating.toFixed(3)}</div>
                      </div>
                      {t.seed === rules.byes && <Line label={`Bye line · top ${rules.byes} skip the first round`} color="#c9a44a" />}
                      {t.seed === rules.qualify && <Line label={`Playoff line · top ${rules.qualify} get in`} color={RED} />}
                    </div>
                  );
                })}
              </div>
              <div style={{ fontFamily: SANS, fontSize: 12, color: "rgba(255,255,255,0.4)", marginTop: 12, lineHeight: 1.6 }}>
                CL = Central League team. Ratings are District 1's own{updated ? `, read ${updated}` : ""}, and are not final until the seeds are set on {dayLabel(data.seedMeeting)}.
              </div>
            </FadeIn>

            {/* Dates */}
            <FadeIn delay={0.2}>
              <h3 style={{ fontFamily: OSW, fontSize: 20, fontWeight: 600, letterSpacing: 1, textTransform: "uppercase", color: "#fff", margin: "40px 0 12px" }}>Key dates</h3>
              <div style={{ borderRadius: 12, overflow: "hidden", border: "1px solid rgba(255,255,255,0.06)" }}>
                {[{ name: "Seeds are set", date: data.seedMeeting }, ...data.rounds].map((r, i) => (
                  <div key={r.name} style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "12px 16px", background: i % 2 === 0 ? "rgba(255,255,255,0.02)" : "transparent", borderBottom: "1px solid rgba(255,255,255,0.04)" }}>
                    <span style={{ fontFamily: SANS, fontSize: 14.5, color: "rgba(255,255,255,0.85)" }}>{r.name}</span>
                    <span style={{ fontFamily: OSW, fontSize: 14, color: r.date ? "var(--gold)" : "rgba(255,255,255,0.4)", whiteSpace: "nowrap" }}>{r.date ? dayLabel(r.date) : "To be announced"}</span>
                  </div>
                ))}
              </div>
              <p style={{ fontFamily: SANS, fontSize: 12.5, color: "rgba(255,255,255,0.4)", marginTop: 10, lineHeight: 1.6 }}>
                The higher seed hosts every game before the semifinals.
              </p>
            </FadeIn>

            {/* How the rating works */}
            <FadeIn delay={0.22}>
              <h3 style={{ fontFamily: OSW, fontSize: 20, fontWeight: 600, letterSpacing: 1, textTransform: "uppercase", color: "#fff", margin: "40px 0 12px" }}>How the rating works</h3>
              <div style={{ borderRadius: 12, padding: "18px 20px", border: "1px solid rgba(255,255,255,0.06)", background: "rgba(255,255,255,0.02)", fontFamily: SANS, fontSize: 14.5, color: "rgba(255,255,255,0.75)", lineHeight: 1.65 }}>
                <ul style={{ margin: 0, paddingLeft: 20 }}>
                  <li>5 points for every win.</li>
                  <li>Points for a tough schedule: the winning percentage of every opponent, times 5.</li>
                  <li>A bonus for each team you beat: its winning percentage, times 12.</li>
                </ul>
                <p style={{ margin: "12px 0 0" }}>
                  Add it up and divide by games played. So the Aces' rating can move on a night they don't play: it climbs when teams they have beaten keep winning.
                </p>
                <p style={{ margin: "12px 0 0" }}>
                  <a className="pp-link" href={data.source} target="_blank" rel="noopener noreferrer" style={{ color: "var(--gold)" }}>See the official ratings on the District 1 site</a>
                </p>
              </div>
            </FadeIn>
          </>
        )}
        {state === "ready" && !us && (
          <div style={{ marginTop: 30, fontFamily: SANS, fontSize: 15, color: "rgba(255,255,255,0.7)" }}>The District 1 ratings will show here once they are posted for this season.</div>
        )}
      </div>
    </section>
  );
}
