// pages/PhoenixPage.jsx
// Team trip page (not in the menu, kept out of Google): aceshoops.com/phoenix. Players AND parents
// open it with ONE shared family code (Adam, 12/18/26: "Both. Shared code."), which this phone then
// remembers. Everything on it (flights, hotel, games, day by day, packing, rules, contacts) comes
// from /api/trip, never from this file: the site's code is public on GitHub. The page opens on four
// boxes (Packing list, Weather, Itinerary, Coach contacts), Kevin Grugan's layout from 12/19/26.
// Trip photos (Adam, 12/23/26) sit under the boxes; the pictures come through signed /api/trip-photo links.
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Spade } from "../shared";

const CODE_STORE = "aces-trip-code";
const PACK_STORE = "aces-trip-packed";
const WX_STORE = "aces-trip-wx";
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

// Kevin Grugan's layout (12/19/26): the page opens on four boxes, each opens its details.
// The open box lives in the address (#packing), so the phone's Back button goes back to the boxes.
const VIEWS = ["packing", "weather", "itinerary", "coaches", "photos"];
const viewFromHash = () => { const h = (window.location.hash || "").replace(/^#/, "").toLowerCase(); return VIEWS.includes(h) ? h : ""; };

// Open-Meteo daily weather codes in plain words
const sky = (c) => (c === 0 ? "Sunny" : c === 1 ? "Mostly sunny" : c === 2 ? "Partly cloudy" : c === 3 ? "Cloudy" : c === 45 || c === 48 ? "Fog" : c >= 51 && c <= 57 ? "Drizzle" : c >= 61 && c <= 67 ? "Rain" : c >= 71 && c <= 77 ? "Snow" : c >= 80 && c <= 82 ? "Showers" : c >= 85 && c <= 86 ? "Snow showers" : c >= 95 ? "Thunderstorms" : "");

/** 16 days of daily forecast for the trip's spot, straight from Open-Meteo (free, no key), kept an hour on this phone. */
function useForecast(wx) {
  const [fc, setFc] = useState(null);
  const key = wx && wx.lat != null && wx.lon != null ? `${wx.lat},${wx.lon}` : "";
  useEffect(() => {
    if (!key) return undefined;
    try { const c = JSON.parse(sessionStorage.getItem(WX_STORE) || "null"); if (c && c.key === key && Date.now() - c.t < 3600000 && c.fc) { setFc(c.fc); return undefined; } } catch { /* ignore */ }
    let live = true;
    const u = `https://api.open-meteo.com/v1/forecast?latitude=${wx.lat}&longitude=${wx.lon}&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&temperature_unit=fahrenheit&timezone=America%2FPhoenix&forecast_days=16`;
    fetch(u).then((r) => (r.ok ? r.json() : Promise.reject(new Error("wx")))).then((d) => {
      const D = (d && d.daily) || {}, days = {};
      (D.time || []).forEach((t, i) => {
        const hi = (D.temperature_2m_max || [])[i], lo = (D.temperature_2m_min || [])[i], rain = (D.precipitation_probability_max || [])[i];
        if (typeof hi === "number" && typeof lo === "number") days[t] = { hi: Math.round(hi), lo: Math.round(lo), rain: typeof rain === "number" ? rain : null, sky: sky((D.weather_code || [])[i]) };
      });
      const out = { days };
      if (live) setFc(out);
      try { sessionStorage.setItem(WX_STORE, JSON.stringify({ key, t: Date.now(), fc: out })); } catch { /* ignore */ }
    }).catch(() => { if (live) setFc({ days: {}, error: true }); });
    return () => { live = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return fc;
}

const packKeys = (groups) => groups.flatMap((g) => g.items.map((i) => `${g.group}|${i}`));
const packedCount = (groups) => { let d = {}; try { d = JSON.parse(readLS(PACK_STORE) || "{}") || {}; } catch { d = {}; } return packKeys(groups).filter((k) => d[k]).length; };

function Box({ title, sub, onOpen }) {
  return (
    <button onClick={onOpen} style={{ ...card, textAlign: "left", cursor: "pointer", minHeight: 132, display: "flex", flexDirection: "column", gap: 8, color: "#fff", padding: "16px 15px" }}>
      <span style={{ fontFamily: OSW, fontSize: 21, letterSpacing: 1, textTransform: "uppercase", lineHeight: 1.1 }}>{title}</span>
      <span style={{ ...small, color: "rgba(255,255,255,0.68)", flex: 1 }}>{sub}</span>
      <span style={{ fontFamily: OSW, fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: GOLD }}>Open ›</span>
    </button>
  );
}

function Sub({ title, children }) {
  return (
    <div style={{ marginTop: 26 }}>
      <div style={{ ...label, color: "rgba(255,255,255,0.62)", fontSize: 12, marginBottom: 10 }}>{title}</div>
      {children}
    </div>
  );
}

function GameCard({ g, today }) {
  const now = g.date === today;
  return (
    <div style={{ ...card, borderColor: now ? "rgba(212,175,55,0.6)" : "rgba(132,0,54,0.75)", background: "rgba(132,0,54,0.16)" }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
        <span style={{ ...label, color: GOLD }}>{[g.title || "Game", g.time].filter(Boolean).join(" · ")}</span>
        {g.uniform && <span style={{ ...label, color: "#fff", border: "1px solid rgba(255,255,255,0.3)", borderRadius: 6, padding: "1px 7px" }}>Wear {g.uniform}</span>}
      </div>
      <div style={{ fontFamily: OSW, fontSize: 22, color: "#fff", marginTop: 6, lineHeight: 1.15 }}>vs {g.opp || "TBA"}</div>
      {(g.where || g.address) && <div style={{ display: "flex", gap: 12, alignItems: "baseline", marginTop: 4 }}><span style={body}>{g.where || g.address}</span><MapLink q={g.address || g.where} /></div>}
      {g.note && <div style={{ ...small, marginTop: 6, whiteSpace: "pre-line" }}>{g.note}</div>}
      {g.watch && <a href={g.watch} target="_blank" rel="noopener noreferrer" style={{ ...small, color: GOLD, textDecoration: "none", display: "inline-block", marginTop: 8 }}>{g.watch_label || "Watch live"} ›</a>}
      {g.result && <div style={{ fontFamily: OSW, fontSize: 16, letterSpacing: 1, color: GOLD, marginTop: 8 }}>{g.result}</div>}
    </div>
  );
}

// a day where nothing has a time (Sunday's "team preparations") doesn't need the time column
const timed = (d) => d.items.some((i) => i.time);

function Itinerary({ trip, today }) {
  const hotel = trip.hotel || {};
  const dates = [...new Set([...trip.days.map((d) => d.date), ...trip.games.map((g) => g.date)].filter(Boolean))].sort();
  const undated = trip.days.filter((d) => !d.date);
  const b = trip.bracket || { games: [] };
  const bDates = [...new Set(b.games.map((g) => g.date))];
  return (
    <div>
      <div style={{ display: "grid", gap: 12 }}>
        {[...dates.map((date) => trip.days.find((d) => d.date === date) || { date, title: "", items: [] }), ...undated].map((d, i) => {
          const games = d.date ? trip.games.filter((g) => g.date === d.date) : [];
          const now = d.date && d.date === today;
          return (
            <div key={i} style={{ ...card, borderColor: now ? "rgba(212,175,55,0.55)" : "rgba(255,255,255,0.09)" }}>
              <div style={{ fontFamily: OSW, fontSize: 17, letterSpacing: 1, textTransform: "uppercase", color: now ? GOLD : "#fff" }}>{now ? "Today · " : ""}{dayName(d.date)}</div>
              {d.title && <div style={{ ...small, marginTop: 2 }}>{d.title}</div>}
              {games.length > 0 && <div style={{ display: "grid", gap: 10, marginTop: 10 }}>{games.map((g, j) => <GameCard key={j} g={g} today={today} />)}</div>}
              {d.items.length > 0 && (
                <div style={{ marginTop: 6 }}>
                  {d.items.map((it, j) => (
                    <div key={j} style={{ display: "grid", gridTemplateColumns: timed(d) ? "72px 1fr" : "1fr", gap: 10, padding: "9px 0", borderTop: j || games.length ? "1px solid rgba(255,255,255,0.06)" : "none" }}>
                      {timed(d) && <span style={{ fontFamily: OSW, fontSize: 14, color: GOLD, paddingTop: 2 }}>{it.time}</span>}
                      <span>
                        <span style={body}>{it.text}</span>
                        {it.where && <span style={{ ...small, display: "flex", gap: 10 }}>{it.where}<MapLink q={it.where} /></span>}
                        {it.note && <span style={{ ...small, display: "block" }}>{it.note}</span>}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {(hotel.name || hotel.address) && (
        <Sub title="Hotel">
          <div style={card}>
            {hotel.name && <div style={{ fontFamily: OSW, fontSize: 20, color: "#fff" }}>{hotel.name}</div>}
            {hotel.address && <div style={{ display: "flex", gap: 12, alignItems: "baseline", marginTop: 4 }}><span style={body}>{hotel.address}</span><MapLink q={hotel.address} /></div>}
            {hotel.phone && <div style={{ marginTop: 6 }}><Tel phone={hotel.phone} /></div>}
            {hotel.note && <div style={{ ...small, marginTop: 8, whiteSpace: "pre-line" }}>{hotel.note}</div>}
          </div>
        </Sub>
      )}

      {trip.flights.length > 0 && (
        <Sub title="Flights">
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
                {f.meet && <div style={{ ...small, marginTop: 8 }}>{f.meet}</div>}
              </div>
            ))}
          </div>
        </Sub>
      )}

      {b.games.length > 0 && (
        <Sub title={b.title || "The bracket"}>
          {b.note && <div style={{ ...small, marginBottom: 10 }}>{b.note}</div>}
          {b.link && <a href={b.link} target="_blank" rel="noopener noreferrer" style={{ ...small, color: GOLD, fontWeight: 700, textDecoration: "none", display: "inline-block", marginBottom: 12 }}>{b.link_label || "Tournament website"} ›</a>}
          <div style={{ display: "grid", gap: 12 }}>
            {bDates.map((date) => (
              <div key={date || "x"} style={card}>
                {date && <div style={{ ...label, color: "rgba(255,255,255,0.7)", marginBottom: 2 }}>{dayName(date)}</div>}
                {b.games.filter((g) => g.date === date).map((g, i) => {
                  const ours = /lower merion/i.test(`${g.top} ${g.bottom}`);
                  return (
                    <div key={i} style={{ display: "grid", gridTemplateColumns: "72px 1fr", gap: 10, padding: "9px 0", borderTop: i ? "1px solid rgba(255,255,255,0.06)" : "none" }}>
                      <span style={{ fontFamily: OSW, fontSize: 13, color: GOLD, paddingTop: 2, lineHeight: 1.3 }}>{g.n ? `Game ${g.n}` : ""}<br /><span style={{ color: "rgba(255,255,255,0.55)" }}>{g.time}</span></span>
                      <span style={{ borderLeft: ours ? `3px solid ${GOLD}` : "3px solid transparent", paddingLeft: 9 }}>
                        {g.label && <span style={{ ...label, color: GOLD, display: "block" }}>{g.label}</span>}
                        {[[g.top, g.top_score], [g.bottom, g.bottom_score]].map(([team, sc], k) => (
                          <span key={k} style={{ ...body, display: "flex", justifyContent: "space-between", gap: 10, color: /lower merion/i.test(team) ? "#fff" : body.color, fontWeight: /lower merion/i.test(team) ? 700 : 400 }}>
                            <span>{team || "TBA"}</span>{sc && <span style={{ fontFamily: OSW }}>{sc}</span>}
                          </span>
                        ))}
                      </span>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </Sub>
      )}
    </div>
  );
}

function Weather({ wx, dates, fc, today }) {
  return (
    <div>
      {wx.lat != null && wx.lon != null && (
        <div style={card}>
          {!fc && <div style={small}>Loading the forecast…</div>}
          {fc && fc.error && <div style={small}>The forecast didn't load. Check your connection and try again.</div>}
          {fc && !fc.error && dates.map((d, i) => {
            const w = fc.days[d], now = d === today;
            return (
              <div key={d} style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: 10, alignItems: "center", padding: "10px 0", borderTop: i ? "1px solid rgba(255,255,255,0.06)" : "none" }}>
                <span>
                  <span style={{ fontFamily: OSW, fontSize: 15, letterSpacing: 1, textTransform: "uppercase", color: now ? GOLD : "#fff" }}>{now ? "Today" : shortDay(d)}</span>
                  <span style={{ ...small, display: "block" }}>{w ? [w.sky, w.rain != null && w.rain >= 10 ? `${w.rain}% chance of rain` : ""].filter(Boolean).join(", ") : "Forecast shows up about two weeks out"}</span>
                </span>
                {w && <span style={{ textAlign: "right", whiteSpace: "nowrap" }}><span style={{ fontFamily: OSW, fontSize: 24, color: "#fff" }}>{w.hi}°</span><span style={{ fontFamily: OSW, fontSize: 18, color: "rgba(255,255,255,0.5)" }}> / {w.lo}°</span></span>}
              </div>
            );
          })}
        </div>
      )}
      {wx.note && <div style={{ ...body, marginTop: 14, whiteSpace: "pre-line" }}>{wx.note}</div>}
      {wx.link && <a href={wx.link} target="_blank" rel="noopener noreferrer" style={{ ...btn(false, true), marginTop: 14 }}>The full 10 day forecast ›</a>}
      {wx.lat != null && <div style={{ ...small, fontSize: 12, marginTop: 14 }}>High and low for each day{wx.place ? ` in ${wx.place}` : ""}. Forecast from Open-Meteo.</div>}
    </div>
  );
}

function Coaches({ contacts }) {
  return (
    <div style={card}>
      {contacts.map((c, i) => {
        const t = telOf(c.phone);
        return (
          <div key={i} style={{ padding: "12px 0", borderTop: i ? "1px solid rgba(255,255,255,0.06)" : "none" }}>
            <div style={{ fontFamily: OSW, fontSize: 19, color: "#fff" }}>{c.name}</div>
            {c.role && <div style={small}>{c.role}</div>}
            {(c.phone || c.email) && (
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", marginTop: 8 }}>
                {t ? <><a href={`tel:${t}`} style={btn(true, true)}>Call {c.phone}</a><a href={`sms:${t}`} style={btn(false, true)}>Text</a></> : c.phone ? <span style={body}>{c.phone}</span> : null}
                {c.email && <a href={`mailto:${c.email}`} style={{ ...btn(t ? false : true, true), textTransform: "none", letterSpacing: 0.5 }}>Email {c.email}</a>}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

// ── Trip photos (Adam, 12/23/26). Links come from /api/trip already signed; only those are shown.
const okPic = (u) => typeof u === "string" && u.startsWith("/api/trip-photo?");
const tripPics = (trip) => (trip.photos || []).filter((p) => okPic(p.thumb) && okPic(p.full));

/** Full screen, one picture at a time: arrows, swipe, Escape, and the phone's Back button close it. */
function PhotoViewer({ pics, start, onClose }) {
  const [i, setI] = useState(start);
  const touch = useRef(null);
  const n = pics.length, p = pics[i];
  const go = (d) => setI((x) => (x + d + n) % n);
  useEffect(() => {
    // the viewer is its own history step, so Back closes it instead of leaving the photos
    const st = window.history.state;
    if (!(st && st.tripPhoto)) window.history.pushState({ tripView: "photos", tripPhoto: 1 }, "", "#photos");
    const onPop = () => onClose();
    const onKey = (e) => { if (e.key === "Escape") window.history.back(); else if (e.key === "ArrowRight") go(1); else if (e.key === "ArrowLeft") go(-1); };
    window.addEventListener("popstate", onPop);
    window.addEventListener("keydown", onKey);
    const was = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("popstate", onPop); window.removeEventListener("keydown", onKey); document.body.style.overflow = was; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // the next and previous pictures load in the background, so swiping is instant
  useEffect(() => { [1, -1].forEach((d) => { if (n > 1) { const im = new Image(); im.src = pics[(i + d + n) % n].full; } }); }, [i]); // eslint-disable-line react-hooks/exhaustive-deps
  const close = () => window.history.back();
  const arrow = (side) => ({ position: "absolute", top: "50%", [side]: 6, transform: "translateY(-50%)", width: 44, height: 64, border: "none", borderRadius: 10, background: "rgba(0,0,0,0.35)", color: "#fff", fontSize: 30, cursor: "pointer" });
  if (!p) return null;
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label="Trip photo"
      onTouchStart={(e) => { const t = e.touches[0]; touch.current = { x: t.clientX, y: t.clientY }; }}
      onTouchEnd={(e) => { const s0 = touch.current; touch.current = null; if (!s0) return; const t = e.changedTouches[0]; const dx = t.clientX - s0.x, dy = t.clientY - s0.y; if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) go(dx < 0 ? 1 : -1); }}
      style={{ position: "fixed", inset: 0, zIndex: 99999, background: "#000", display: "flex", flexDirection: "column" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "max(12px, env(safe-area-inset-top)) 14px 10px", gap: 12 }}>
        <span style={{ ...small, color: "rgba(255,255,255,0.7)" }}>{i + 1} of {n}{p.date ? ` · ${shortDay(p.date)}` : ""}</span>
        <button onClick={close} aria-label="Close" autoFocus style={{ width: 42, height: 42, borderRadius: "50%", border: "1px solid rgba(255,255,255,0.25)", background: "rgba(255,255,255,0.08)", color: "#fff", fontSize: 22, cursor: "pointer", flex: "0 0 auto" }}>×</button>
      </div>
      <div style={{ position: "relative", flex: 1, minHeight: 0, display: "flex", alignItems: "center", justifyContent: "center" }}>
        <img key={p.id} src={p.full} alt={p.caption || "Trip photo"} style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain", display: "block" }} />
        {n > 1 && <button onClick={() => go(-1)} aria-label="Previous photo" style={arrow("left")}>‹</button>}
        {n > 1 && <button onClick={() => go(1)} aria-label="Next photo" style={arrow("right")}>›</button>}
      </div>
      <div style={{ padding: "10px 16px max(14px, env(safe-area-inset-bottom))", minHeight: 22 }}>
        {p.caption && <div style={{ ...body, color: "#fff", textAlign: "center" }}>{p.caption}</div>}
      </div>
    </div>,
    document.body
  );
}

/** Every trip photo, newest day first, three across. Square crops lean up (30%) so heads stay in. */
function Photos({ pics }) {
  const [at, setAt] = useState(-1);
  if (!pics.length) return <div style={small}>Photos from the trip will show up here. Check back during the trip.</div>;
  const days = [];
  pics.forEach((p, idx) => { const last = days[days.length - 1]; if (last && last.date === p.date) last.items.push({ p, idx }); else days.push({ date: p.date, items: [{ p, idx }] }); });
  return (
    <div>
      <div style={{ ...small, marginBottom: 6 }}>{pics.length} {pics.length === 1 ? "photo" : "photos"}. Tap one to see it big. To save one, open it, then press and hold.</div>
      {days.map((d, k) => (
        <div key={`${d.date}-${k}`} style={{ marginTop: 18 }}>
          {d.date && <div style={{ ...label, color: GOLD, marginBottom: 8 }}>{dayName(d.date)}</div>}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 4 }}>
            {d.items.map(({ p, idx }) => (
              <button key={p.id} onClick={() => setAt(idx)} aria-label={p.caption || "Open photo"} style={{ padding: 0, border: "none", background: "rgba(255,255,255,0.05)", aspectRatio: "1 / 1", overflow: "hidden", borderRadius: 4, cursor: "pointer" }}>
                <img src={p.thumb} alt={p.caption || "Trip photo"} loading="lazy" decoding="async" style={{ width: "100%", height: "100%", objectFit: "cover", objectPosition: "50% 30%", display: "block" }} />
              </button>
            ))}
          </div>
        </div>
      ))}
      {at >= 0 && <PhotoViewer pics={pics} start={at} onClose={() => setAt(-1)} />}
    </div>
  );
}

/** The photo box under the four boxes: the newest pictures, then Open. */
function PhotoBox({ pics, onOpen }) {
  const peek = pics.slice(0, 4);
  return (
    <button onClick={onOpen} style={{ ...card, width: "100%", textAlign: "left", cursor: "pointer", color: "#fff", marginTop: 12, padding: "16px 15px", display: "block" }}>
      <span style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 10 }}>
        <span style={{ fontFamily: OSW, fontSize: 21, letterSpacing: 1, textTransform: "uppercase", lineHeight: 1.1 }}>Trip photos</span>
        <span style={{ fontFamily: OSW, fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: GOLD, whiteSpace: "nowrap" }}>Open ›</span>
      </span>
      {peek.length > 0 ? (
        <>
          <span style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 4, marginTop: 12 }}>
            {peek.map((p) => <img key={p.id} src={p.thumb} alt="" loading="lazy" decoding="async" style={{ width: "100%", aspectRatio: "1 / 1", objectFit: "cover", objectPosition: "50% 30%", display: "block", borderRadius: 4 }} />)}
          </span>
          <span style={{ ...small, color: "rgba(255,255,255,0.68)", display: "block", marginTop: 10 }}>{pics.length} {pics.length === 1 ? "photo" : "photos"} from the trip</span>
        </>
      ) : (
        <span style={{ ...small, color: "rgba(255,255,255,0.68)", display: "block", marginTop: 8 }}>Photos from the trip will show up here.</span>
      )}
    </button>
  );
}

function Trip({ trip, updatedAt, onForget }) {
  const today = todayAz();
  const [open, setOpen] = useState(-1);
  const [view, setView] = useState(viewFromHash);
  // phone Back, Forward or a typed #weather: follow the address
  useEffect(() => {
    const on = () => setView(viewFromHash());
    window.addEventListener("popstate", on);
    window.addEventListener("hashchange", on);
    return () => { window.removeEventListener("popstate", on); window.removeEventListener("hashchange", on); };
  }, []);
  useEffect(() => { window.scrollTo(0, 0); }, [view]);
  // a box opened from the boxes is its own history step (marked), so Back returns to the boxes
  const openView = (id) => { window.history.pushState({ tripView: id }, "", `#${id}`); setView(id); };
  const back = () => {
    const st = window.history.state;
    if (st && st.tripView && st.tripView === viewFromHash()) { window.history.back(); return; }
    // opened straight from a link: there is no boxes step behind it, so swap the address in place
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
    setView("");
  };
  const wx = trip.weather || {};
  const fc = useForecast(wx);
  const dates = useMemo(() => [...new Set([...trip.days.map((d) => d.date), ...trip.games.map((g) => g.date)].filter(Boolean))].sort(), [trip]);
  const pics = useMemo(() => tripPics(trip), [trip]);

  const TITLES = { packing: "Packing list", weather: "Weather", itinerary: "Itinerary", coaches: "Coach contacts", photos: "Trip photos" };
  if (view) {
    return (
      <div>
        <button onClick={back} style={{ ...btn(false, true), marginTop: 6 }}>‹ All trip info</button>
        <div style={{ fontFamily: OSW, fontSize: 30, letterSpacing: 1, textTransform: "uppercase", color: "#fff", margin: "18px 0 14px", display: "flex", alignItems: "center", gap: 10 }}>
          <Spade size={14} color={MAROON} /> {TITLES[view]}
        </div>
        {view === "packing" && (
          <div>
            {trip.pack_notes.length > 0 && (
              <div style={{ display: "grid", gap: 12, marginBottom: 18 }}>
                {trip.pack_notes.map((x, i) => (
                  <div key={i} style={{ ...card, borderColor: "rgba(212,175,55,0.35)" }}>
                    {x.title && <div style={{ ...label, color: GOLD, marginBottom: 6 }}>{x.title}</div>}
                    <div style={{ ...body, whiteSpace: "pre-line" }}>{x.text}</div>
                    {x.link && <a href={x.link} target="_blank" rel="noopener noreferrer" style={{ ...small, color: GOLD, fontWeight: 700, textDecoration: "none", display: "inline-block", marginTop: 10 }}>{x.link_label || "Open the link"} ›</a>}
                  </div>
                ))}
              </div>
            )}
            {trip.packing.length > 0 ? <Packing groups={trip.packing} /> : <div style={small}>The packing list is on the way.</div>}
          </div>
        )}
        {view === "weather" && <Weather wx={wx} dates={dates} fc={fc} today={today} />}
        {view === "itinerary" && <Itinerary trip={trip} today={today} />}
        {view === "coaches" && (trip.contacts.length > 0 ? <Coaches contacts={trip.contacts} /> : <div style={small}>Coach numbers are on the way.</div>)}
        {view === "photos" && <Photos pics={pics} />}
        <button onClick={back} style={{ ...btn(false, true), marginTop: 28 }}>‹ All trip info</button>
      </div>
    );
  }

  // what each box says before you open it
  const total = packKeys(trip.packing).length, packed = packedCount(trip.packing);
  const first = dates[0], last = dates[dates.length - 1];
  const gameToday = trip.games.find((g) => g.date === today);
  const nextGame = trip.games.filter((g) => g.date && g.date > today).sort((a, b) => (a.date < b.date ? -1 : 1))[0];
  const itinSub = gameToday ? `Today: ${gameToday.time ? `${gameToday.time} ` : ""}vs ${gameToday.opp || "TBA"}`
    : first && today < first ? `${shortDay(first)} to ${shortDay(last)}. Flights, hotel and games.`
    : nextGame ? `Next game: ${shortDay(nextGame.date)} vs ${nextGame.opp || "TBA"}`
    : "Flights, hotel and every day of the trip";
  const wxDay = dates.includes(today) ? today : first && today < first ? first : "";
  const w = fc && fc.days && wxDay ? fc.days[wxDay] : null;
  const wxSub = w ? `${wxDay === today ? "Today" : shortDay(wxDay)}: ${w.hi}° / ${w.lo}°${w.sky ? `, ${w.sky.toLowerCase()}` : ""}` : "The forecast for every day of the trip";
  const nc = trip.contacts.length;
  return (
    <div>
      {trip.dates && <div style={{ fontFamily: OSW, fontSize: 18, letterSpacing: 1, color: GOLD, marginTop: 4 }}>{trip.dates}</div>}
      <div style={{ ...small, marginTop: 6 }}>Phoenix is 2 hours behind home. Times on this page are Arizona time unless they say otherwise.</div>
      {/* the tournament's website up top too (12/20, Phil via Adam: "top of page") */}
      {trip.bracket && trip.bracket.link && (
        <a href={trip.bracket.link} target="_blank" rel="noopener noreferrer" style={{ ...card, marginTop: 16, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, textDecoration: "none", borderColor: "rgba(212,175,55,0.45)" }}>
          <span style={{ ...body, color: GOLD, fontWeight: 700 }}>{trip.bracket.link_label || "Tournament website"}</span>
          <span style={{ fontFamily: OSW, fontSize: 20, color: GOLD }}>›</span>
        </a>
      )}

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

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginTop: 20 }}>
        <Box title="Packing list" sub={total ? (packed ? `${packed} of ${total} packed` : `${total} things to bring. Check them off as you pack.`) : "Coming soon"} onOpen={() => openView("packing")} />
        <Box title="Weather" sub={wxSub} onOpen={() => openView("weather")} />
        <Box title="Itinerary" sub={itinSub} onOpen={() => openView("itinerary")} />
        <Box title="Coach contacts" sub={nc ? `${nc} coaches. Tap to call or text.` : "Coming soon"} onOpen={() => openView("coaches")} />
      </div>
      <PhotoBox pics={pics} onOpen={() => openView("photos")} />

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
