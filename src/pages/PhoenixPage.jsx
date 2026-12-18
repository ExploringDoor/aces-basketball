// pages/PhoenixPage.jsx
// Team trip page (not in the menu, kept out of Google): aceshoops.com/phoenix. Players AND parents
// open it with ONE shared family code (Adam, 12/18/26: "Both. Shared code."), which this phone then
// remembers. Everything on it (flights, hotel, games, day by day, packing, rules, contacts) comes
// from /api/trip, never from this file: the site's code is public on GitHub.
import { useEffect, useMemo, useState } from "react";
import { Spade } from "../shared";

const CODE_STORE = "aces-trip-code";
const PACK_STORE = "aces-trip-packed";
const readLS = (k) => { try { return localStorage.getItem(k) || ""; } catch { return ""; } };
const writeLS = (k, v) => { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch { /* ignore */ } };

const SANS = "'Source Sans 3',sans-serif";
const OSW = "'Oswald',sans-serif";
const GOLD = "var(--gold)";
const MAROON = "#840036";
const label = { fontFamily: OSW, fontSize: 11, letterSpacing: 2, textTransform: "uppercase", color: "rgba(255,255,255,0.5)" };
const input = { width: "100%", boxSizing: "border-box", background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.14)", borderRadius: 10, color: "#fff", padding: "12px 14px", fontFamily: SANS, fontSize: 17, outline: "none" };
const btn = (primary, small) => ({ fontFamily: OSW, fontSize: small ? 12 : 14, letterSpacing: 2, textTransform: "uppercase", padding: small ? "8px 12px" : "13px 18px", borderRadius: 9, cursor: "pointer", border: primary ? "none" : "1px solid rgba(255,255,255,0.18)", background: primary ? MAROON : "transparent", color: "#fff", textDecoration: "none", display: "inline-block" });
const card = { background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.09)", borderRadius: 14, padding: "14px 16px" };
const body = { fontFamily: SANS, fontSize: 16, lineHeight: 1.55, color: "rgba(255,255,255,0.86)" };
const small = { fontFamily: SANS, fontSize: 14, lineHeight: 1.5, color: "rgba(255,255,255,0.58)" };

const ERR = { wrong_code: "That code didn't work. Check the text or email from the coaches.", too_many_tries: "Too many wrong codes from this connection. Wait 15 minutes and try again.", not_ready: "The trip page isn't set up yet. Check back soon.", not_configured: "The trip page isn't set up yet. Check back soon." };

async function load(code) {
  const r = await fetch("/api/trip", { headers: { "x-trip-code": code } });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || `http_${r.status}`);
  return d;
}

const telOf = (p) => { const d = String(p || "").replace(/[^\d+]/g, ""); return /^\+?\d{7,15}$/.test(d) ? d : ""; };
const mapUrl = (q) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
const dayName = (ymd) => (ymd ? new Date(`${ymd}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" }) : "");
const shortDay = (ymd) => (ymd ? new Date(`${ymd}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }) : "");
const todayAz = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Phoenix" });
const stamp = (iso) => (iso ? new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }) + " ET" : "");

function Section({ id, title, children }) {
  return (
    <section id={`trip-${id}`} style={{ marginTop: 30, scrollMarginTop: 90 }}>
      <div style={{ fontFamily: OSW, fontSize: 22, letterSpacing: 1, textTransform: "uppercase", color: "#fff", marginBottom: 12, display: "flex", alignItems: "center", gap: 8 }}>
        <Spade size={13} color={MAROON} /> {title}
      </div>
      {children}
    </section>
  );
}
const MapLink = ({ q }) => (q ? <a href={mapUrl(q)} target="_blank" rel="noopener noreferrer" style={{ ...small, color: GOLD, textDecoration: "none", whiteSpace: "nowrap" }}>Map</a> : null);
const Tel = ({ phone }) => { const t = telOf(phone); return t ? <a href={`tel:${t}`} style={{ color: GOLD, textDecoration: "none", fontFamily: SANS, fontSize: 16 }}>{phone}</a> : phone ? <span style={body}>{phone}</span> : null; };

function Packing({ groups }) {
  const [done, setDone] = useState(() => { try { return JSON.parse(readLS(PACK_STORE) || "{}") || {}; } catch { return {}; } });
  const keyOf = (g, i) => `${g.group}|${i}`;
  const all = groups.flatMap((g) => g.items.map((i) => keyOf(g, i)));
  const n = all.filter((k) => done[k]).length;
  const flip = (k) => { const d = { ...done }; if (d[k]) delete d[k]; else d[k] = 1; setDone(d); writeLS(PACK_STORE, JSON.stringify(d)); };
  const clear = () => { setDone({}); writeLS(PACK_STORE, ""); };
  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10, gap: 10 }}>
        <span style={small}>{n} of {all.length} packed. Your checks stay on this phone.</span>
        {n > 0 && <button style={btn(false, true)} onClick={clear}>Clear</button>}
      </div>
      <div style={{ display: "grid", gap: 12 }}>
        {groups.map((g) => (
          <div key={g.group} style={card}>
            {g.group && <div style={{ ...label, color: GOLD, marginBottom: 6 }}>{g.group}</div>}
            {g.items.map((i) => {
              const k = keyOf(g, i), on = !!done[k];
              return (
                <label key={k} style={{ display: "flex", gap: 12, alignItems: "center", padding: "9px 0", borderTop: "1px solid rgba(255,255,255,0.06)", cursor: "pointer" }}>
                  <input type="checkbox" checked={on} onChange={() => flip(k)} style={{ width: 22, height: 22, accentColor: MAROON, flex: "0 0 auto" }} />
                  <span style={{ ...body, textDecoration: on ? "line-through" : "none", color: on ? "rgba(255,255,255,0.4)" : body.color }}>{i}</span>
                </label>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

function Trip({ trip, updatedAt, onForget }) {
  const today = todayAz();
  const [open, setOpen] = useState(-1);
  const hotel = trip.hotel || {};
  const hasHotel = !!(hotel.name || hotel.address);
  const parts = useMemo(() => [
    ["flights", "Flights", trip.flights.length], ["hotel", "Hotel", hasHotel], ["games", "Games", trip.games.length],
    ["days", "Day by day", trip.days.length], ["packing", "Packing", trip.packing.length], ["rules", "Team rules", trip.rules.length],
    ["contacts", "Who to call", trip.contacts.length], ["info", "Good to know", trip.info.length],
  ].filter((p) => p[2]), [trip, hasHotel]);
  const jump = (id) => { const el = document.getElementById(`trip-${id}`); if (el) el.scrollIntoView({ behavior: "smooth", block: "start" }); };
  const empty = !parts.length && !trip.intro && !trip.updates.length;
  return (
    <div>
      {trip.dates && <div style={{ fontFamily: OSW, fontSize: 18, letterSpacing: 1, color: GOLD, marginTop: 4 }}>{trip.dates}</div>}
      <div style={{ ...small, marginTop: 6 }}>Phoenix is 2 hours behind home. Times on this page are Arizona time unless they say otherwise.</div>

      {trip.updates.length > 0 && (
        <div style={{ ...card, marginTop: 18, borderColor: "rgba(212,175,55,0.45)", background: "rgba(212,175,55,0.07)" }}>
          <div style={{ ...label, color: GOLD }}>Latest update{trip.updates[0].at ? ` · ${trip.updates[0].at}` : ""}</div>
          <div style={{ ...body, marginTop: 4 }}>{trip.updates[0].text}</div>
          {trip.updates.length > 1 && (
            <details style={{ marginTop: 8 }}>
              <summary style={{ ...small, cursor: "pointer" }}>Earlier updates</summary>
              {trip.updates.slice(1).map((u, i) => <div key={i} style={{ ...small, marginTop: 6 }}>{u.at && <b style={{ color: "rgba(255,255,255,0.75)" }}>{u.at}: </b>}{u.text}</div>)}
            </details>
          )}
        </div>
      )}

      {trip.intro && <p style={{ ...body, marginTop: 18, whiteSpace: "pre-line" }}>{trip.intro}</p>}

      {empty && <div style={{ ...card, marginTop: 20 }}><div style={body}>Trip details are on the way. Flights, the hotel, the games and the packing list will all be posted here.</div></div>}

      {parts.length > 1 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 20 }}>
          {parts.map(([id, name]) => <button key={id} onClick={() => jump(id)} style={{ ...btn(false, true), fontSize: 11, padding: "7px 11px" }}>{name}</button>)}
        </div>
      )}

      {trip.flights.length > 0 && (
        <Section id="flights" title="Flights">
          <div style={{ display: "grid", gap: 12 }}>
            {trip.flights.map((f, i) => (
              <div key={i} style={card}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
                  <span style={{ ...label, color: GOLD }}>{f.label || "Flight"}</span>
                  {f.date && <span style={label}>{shortDay(f.date)}</span>}
                </div>
                {(f.airline || f.number) && <div style={{ fontFamily: OSW, fontSize: 20, color: "#fff", marginTop: 6 }}>{[f.airline, f.number].filter(Boolean).join(" ")}</div>}
                {f.depart && <div style={{ ...body, marginTop: 4 }}><span style={{ color: "rgba(255,255,255,0.5)" }}>Leaves </span>{f.depart}</div>}
                {f.arrive && <div style={body}><span style={{ color: "rgba(255,255,255,0.5)" }}>Lands </span>{f.arrive}</div>}
                {f.meet && <div style={{ ...body, marginTop: 8, padding: "8px 10px", borderRadius: 9, background: "rgba(132,0,54,0.22)" }}>{f.meet}</div>}
              </div>
            ))}
          </div>
        </Section>
      )}

      {hasHotel && (
        <Section id="hotel" title="Hotel">
          <div style={card}>
            {hotel.name && <div style={{ fontFamily: OSW, fontSize: 20, color: "#fff" }}>{hotel.name}</div>}
            {hotel.address && <div style={{ display: "flex", gap: 12, alignItems: "baseline", marginTop: 4 }}><span style={body}>{hotel.address}</span><MapLink q={hotel.address} /></div>}
            {hotel.phone && <div style={{ marginTop: 6 }}><Tel phone={hotel.phone} /></div>}
            {hotel.note && <div style={{ ...small, marginTop: 8, whiteSpace: "pre-line" }}>{hotel.note}</div>}
          </div>
        </Section>
      )}

      {trip.games.length > 0 && (
        <Section id="games" title="Games">
          <div style={{ display: "grid", gap: 12 }}>
            {trip.games.map((g, i) => (
              <div key={i} style={{ ...card, borderColor: g.date === today ? "rgba(212,175,55,0.55)" : "rgba(255,255,255,0.09)" }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
                  <span style={{ ...label, color: g.date === today ? GOLD : label.color }}>{g.date === today ? "Today" : shortDay(g.date)}{g.time ? ` · ${g.time}` : ""}</span>
                  {g.uniform && <span style={{ ...label, color: "#fff", border: "1px solid rgba(255,255,255,0.25)", borderRadius: 6, padding: "1px 7px" }}>{g.uniform}</span>}
                </div>
                <div style={{ fontFamily: OSW, fontSize: 22, color: "#fff", marginTop: 6 }}>vs {g.opp || "TBA"}</div>
                {(g.where || g.address) && <div style={{ display: "flex", gap: 12, alignItems: "baseline", marginTop: 2 }}><span style={body}>{g.where || g.address}</span><MapLink q={g.address || g.where} /></div>}
                {g.note && <div style={{ ...small, marginTop: 6 }}>{g.note}</div>}
                {g.result && <div style={{ fontFamily: OSW, fontSize: 16, letterSpacing: 1, color: GOLD, marginTop: 8 }}>{g.result}</div>}
              </div>
            ))}
          </div>
        </Section>
      )}

      {trip.days.length > 0 && (
        <Section id="days" title="Day by day">
          <div style={{ display: "grid", gap: 12 }}>
            {trip.days.map((d, i) => (
              <div key={i} style={{ ...card, borderColor: d.date === today ? "rgba(212,175,55,0.55)" : "rgba(255,255,255,0.09)" }}>
                <div style={{ ...label, color: d.date === today ? GOLD : "rgba(255,255,255,0.7)" }}>{d.date === today ? `Today · ${dayName(d.date)}` : dayName(d.date)}{d.title ? ` · ${d.title}` : ""}</div>
                <div style={{ marginTop: 6 }}>
                  {d.items.map((it, j) => (
                    <div key={j} style={{ display: "grid", gridTemplateColumns: "76px 1fr", gap: 10, padding: "8px 0", borderTop: j ? "1px solid rgba(255,255,255,0.06)" : "none" }}>
                      <span style={{ fontFamily: OSW, fontSize: 14, color: GOLD, paddingTop: 2 }}>{it.time}</span>
                      <span>
                        <span style={body}>{it.text}</span>
                        {it.where && <span style={{ ...small, display: "flex", gap: 10 }}>{it.where}<MapLink q={it.where} /></span>}
                        {it.note && <span style={{ ...small, display: "block" }}>{it.note}</span>}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </Section>
      )}

      {trip.packing.length > 0 && <Section id="packing" title="Packing list"><Packing groups={trip.packing} /></Section>}

      {trip.rules.length > 0 && (
        <Section id="rules" title="Team rules">
          <div style={card}>
            {trip.rules.map((r, i) => (
              <div key={i} style={{ display: "grid", gridTemplateColumns: "22px 1fr", gap: 8, padding: "8px 0", borderTop: i ? "1px solid rgba(255,255,255,0.06)" : "none" }}>
                <span style={{ fontFamily: OSW, color: GOLD }}>{i + 1}</span><span style={body}>{r}</span>
              </div>
            ))}
          </div>
        </Section>
      )}

      {trip.contacts.length > 0 && (
        <Section id="contacts" title="Who to call">
          <div style={card}>
            {trip.contacts.map((c, i) => (
              <div key={i} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, padding: "10px 0", borderTop: i ? "1px solid rgba(255,255,255,0.06)" : "none", flexWrap: "wrap" }}>
                <span><span style={{ ...body, color: "#fff" }}>{c.name}</span>{c.role && <span style={{ ...small, display: "block" }}>{c.role}</span>}</span>
                <Tel phone={c.phone} />
              </div>
            ))}
          </div>
        </Section>
      )}

      {trip.info.length > 0 && (
        <Section id="info" title="Good to know">
          <div style={{ display: "grid", gap: 8 }}>
            {trip.info.map((x, i) => (
              <div key={i} style={{ ...card, padding: 0 }}>
                <button onClick={() => setOpen(open === i ? -1 : i)} style={{ width: "100%", textAlign: "left", background: "none", border: "none", color: "#fff", padding: "14px 16px", cursor: "pointer", display: "flex", justifyContent: "space-between", gap: 10, fontFamily: SANS, fontSize: 16, fontWeight: 600 }}>
                  {x.title}<span style={{ color: GOLD }}>{open === i ? "−" : "+"}</span>
                </button>
                {open === i && <div style={{ ...body, padding: "0 16px 14px", whiteSpace: "pre-line" }}>{x.text}</div>}
              </div>
            ))}
          </div>
        </Section>
      )}

      <div style={{ ...small, marginTop: 34, display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap", alignItems: "center" }}>
        <span>{updatedAt ? `Updated ${stamp(updatedAt)}` : ""}</span>
        <button onClick={onForget} style={{ ...btn(false, true), fontSize: 10 }}>Forget the code on this phone</button>
      </div>
    </div>
  );
}

export default function PhoenixPage() {
  const [code, setCode] = useState(() => readLS(CODE_STORE));
  const [data, setData] = useState(null);
  const [entry, setEntry] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  // a remembered code is checked on every visit, so the latest trip info shows and a changed code asks again
  useEffect(() => {
    if (!code) { setData(null); return; }
    load(code).then((d) => { setData(d); setErr(""); }).catch((e) => {
      if (e.message === "wrong_code") { writeLS(CODE_STORE, ""); setCode(""); }
      setErr(ERR[e.message] || "Couldn't load the trip. Check your connection and try again.");
    });
  }, [code]);
  const unlock = async (e) => {
    e.preventDefault();
    const c = entry.trim();
    if (!c) return;
    setErr(""); setBusy(true);
    try { const d = await load(c); writeLS(CODE_STORE, c); setCode(c); setData(d); }
    catch (x) { setErr(ERR[x.message] || "Couldn't reach the site. Check your connection."); }
    finally { setBusy(false); }
  };
  const forget = () => { writeLS(CODE_STORE, ""); setCode(""); setData(null); setEntry(""); };
  return (
    <section id="phoenix" style={{ background: "#0a0005", padding: "110px 5% 90px", minHeight: "100vh" }}>
      <div style={{ maxWidth: 680, margin: "0 auto" }}>
        <div className="section-label"><Spade size={14} color={MAROON} /> Team Trip</div>
        <h2 className="section-title" style={{ fontSize: "clamp(40px,10vw,64px)" }}>{data && data.trip && data.trip.title && data.trip.title !== "Phoenix Trip" ? data.trip.title : <>Phoenix<br /><span style={{ color: GOLD }}>Trip</span></>}</h2>
        <div className="divider" />
        {!code ? (
          <form onSubmit={unlock} style={{ marginTop: 24, display: "grid", gap: 12, maxWidth: 420 }}>
            <p style={{ ...body, margin: 0, color: "rgba(255,255,255,0.65)" }}>For Aces players and families. Enter the trip code from the coaches. This phone will remember it.</p>
            <input style={input} type="text" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="off" value={entry} onChange={(e) => setEntry(e.target.value)} placeholder="Trip code" aria-label="Trip code" />
            <button style={btn(true)} type="submit" disabled={busy}>{busy ? "Checking…" : "Open the trip page"}</button>
            {err && <div style={{ fontFamily: SANS, fontSize: 14, color: "#f87171" }}>{err}</div>}
          </form>
        ) : !data ? (
          <div style={{ marginTop: 24, ...small }}>{err || "Loading the trip…"}{err && <div style={{ marginTop: 12 }}><button style={btn(false, true)} onClick={forget}>Enter the code again</button></div>}</div>
        ) : (
          <Trip trip={data.trip} updatedAt={data.updated_at} onForget={forget} />
        )}
      </div>
    </section>
  );
}
