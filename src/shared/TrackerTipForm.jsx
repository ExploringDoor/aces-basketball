// "Play in college? Tell us": the form at the bottom of the Alumni Tracker. A player, parent
// or coach tells us about a Central League grad on a college roster we don't have yet.
// Posts to /api/contact (topic "Alumni Tracker"), which emails the Aces inbox with Reply-To
// set to the sender. We check the college's official roster before adding anyone.
import { useState } from "react";

const OSW = "'Oswald',sans-serif";
const SANS = "'Source Sans 3',sans-serif";
const field = { width: "100%", boxSizing: "border-box", background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.16)", borderRadius: 10, color: "#fff", padding: "12px 14px", fontFamily: SANS, fontSize: 16, outline: "none" };
const label = { display: "block", fontFamily: OSW, fontSize: 11, letterSpacing: 2, textTransform: "uppercase", color: "rgba(255,255,255,0.55)", marginBottom: 6, textAlign: "left" };
export const CENTRAL_LEAGUE = ["Conestoga", "Garnet Valley", "Harriton", "Haverford", "Lower Merion", "Marple Newtown", "Penncrest", "Radnor", "Ridley", "Springfield", "Strath Haven", "Upper Darby"];
const THIS_YEAR = new Date().getFullYear();

export default function TrackerTipForm({ id }) {
  const [f, setF] = useState({ player: "", hs: "", classYear: "", college: "", name: "", email: "", message: "", hp: "" });
  const [state, setState] = useState("idle"); // idle, busy, done
  const [err, setErr] = useState("");
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    const y = Number(f.classYear);
    if (f.player.trim().length < 2) return setErr("Please add the player's name.");
    if (!f.hs) return setErr("Please pick his high school.");
    if (!(y >= 2015 && y <= THIS_YEAR + 1)) return setErr("Please add the year he graduated, like 2025.");
    if (f.college.trim().length < 2) return setErr("Please add the college he plays for.");
    if (f.name.trim().length < 2) return setErr("Please add your name.");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())) return setErr("Please add an email address we can reach you at.");
    setState("busy"); setErr("");
    try {
      const r = await fetch("/api/contact", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...f, topic: "Alumni Tracker" }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || "failed");
      setState("done");
    } catch (x) {
      setState("idle");
      setErr(x.message === "slow_down" ? "Too many messages. Give it a few minutes." : "That didn't go through. Check your connection and try again.");
    }
  };

  return (
    <div id={id} style={{ padding: "clamp(24px,5vw,40px)", borderRadius: 16, background: "linear-gradient(135deg, rgba(132,0,54,0.22), rgba(0,0,0,0.35))", border: "1px solid rgba(201,164,74,0.3)", textAlign: "center", scrollMarginTop: 90 }}>
      <div style={{ fontFamily: OSW, fontSize: 11, letterSpacing: 3, color: "var(--gold)", textTransform: "uppercase" }}>Central League grads</div>
      <div style={{ fontFamily: OSW, fontSize: "clamp(22px,4vw,30px)", fontWeight: 700, textTransform: "uppercase", margin: "6px 0 10px", color: "#fff" }}>Play in college? Tell us</div>
      <p style={{ fontFamily: SANS, fontSize: 15, color: "rgba(255,255,255,0.6)", lineHeight: 1.7, maxWidth: 560, margin: "0 auto 24px" }}>
        Know a Central League grad on a college roster who isn't on the tracker? Players, parents and coaches can tell us here. We check his college's roster, then add him.
      </p>
      {state === "done" ? (
        <div role="status" style={{ fontFamily: SANS, fontSize: 16, color: "#fff", lineHeight: 1.7, padding: "10px 0" }}>
          <div style={{ fontFamily: OSW, fontSize: 22, textTransform: "uppercase", letterSpacing: 1, color: "var(--gold)", marginBottom: 6 }}>Thanks, {f.name.trim().split(" ")[0]}!</div>
          We'll check {f.player.trim()} on {f.college.trim()}'s roster and add him to the tracker.
        </div>
      ) : (
        <form onSubmit={submit} noValidate style={{ display: "grid", gap: 14, maxWidth: 560, margin: "0 auto" }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(200px,1fr))", gap: 14 }}>
            <label><span style={label}>Player's name</span><input style={field} maxLength={80} value={f.player} onChange={set("player")} /></label>
            <label><span style={label}>College he plays for</span><input style={field} maxLength={120} placeholder="Like Ursinus" value={f.college} onChange={set("college")} /></label>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(200px,1fr))", gap: 14 }}>
            <label><span style={label}>High school</span>
              <select style={{ ...field, appearance: "auto" }} value={f.hs} onChange={set("hs")}>
                <option value="" style={{ color: "#000" }}>Pick one</option>
                {CENTRAL_LEAGUE.map((s) => <option key={s} value={s} style={{ color: "#000" }}>{s}</option>)}
              </select>
            </label>
            <label><span style={label}>Class of</span><input style={field} inputMode="numeric" placeholder="2025" maxLength={4} value={f.classYear} onChange={set("classYear")} /></label>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(200px,1fr))", gap: 14 }}>
            <label><span style={label}>Your name</span><input style={field} autoComplete="name" maxLength={80} value={f.name} onChange={set("name")} /></label>
            <label><span style={label}>Your email</span><input style={field} type="email" autoComplete="email" maxLength={160} value={f.email} onChange={set("email")} /></label>
          </div>
          <label><span style={label}>Anything else (optional)</span><textarea style={{ ...field, minHeight: 90, resize: "vertical" }} maxLength={2000} placeholder="His number, a link to the roster, a prep year..." value={f.message} onChange={set("message")} /></label>
          <div style={{ position: "absolute", left: -9999, top: -9999, width: 1, height: 1, overflow: "hidden" }} aria-hidden="true">
            <label>Website<input type="text" tabIndex={-1} autoComplete="off" value={f.hp} onChange={set("hp")} /></label>
          </div>
          {err && <div role="alert" style={{ fontFamily: SANS, fontSize: 14, color: "#f87171" }}>{err}</div>}
          <button type="submit" disabled={state === "busy"} style={{ justifySelf: "center", fontFamily: OSW, fontSize: 13, letterSpacing: 2, textTransform: "uppercase", padding: "13px 40px", borderRadius: 8, cursor: "pointer", border: "none", color: "#1a0010", background: "linear-gradient(135deg, #c9a44a, #b3873a)", fontWeight: 600, opacity: state === "busy" ? 0.7 : 1 }}>
            {state === "busy" ? "Sending" : "Send"}
          </button>
        </form>
      )}
    </div>
  );
}
