import { useEffect, useRef, useState } from "react";

/* Shoot-a-Thon pop-up (Adam, 11/28/26: "When you go to the website, I want there to be a pop-up that
   shows that we are doing the Shoot-a-Thon and that they can donate now").
   - Shows on the public pages of the main site, a moment after it opens. Coach tools never get it.
   - Closed (X, Not now, the dark area, Esc) or Donate tapped: it stays away until tomorrow, so a
     parent checking the schedule every day sees it once a day, not on every visit.
   - Turns itself off after the event day. No network calls: the date lives here.
   - Light on the phone: no blur, no fades; the card slides up a few pixels and that's it. */
const EVENT = { y: 2026, m: 11, d: 13 };              // Sunday, December 13, 2026 (month is 0 based)
const LAST_SHOW = new Date(2026, 11, 14, 0, 0, 0);     // from the day after, never
const KEY = "aces_sat_popup_seen";
const QUIET_MS = 20 * 60 * 60 * 1000;                  // "until tomorrow"
let shownThisLoad = false;                             // no storage (private browsing): once per visit

function seenRecently() {
  try { const t = +localStorage.getItem(KEY) || 0; return Date.now() - t < QUIET_MS; } catch (e) { return shownThisLoad; }
}
function markSeen() {
  shownThisLoad = true;
  try { localStorage.setItem(KEY, String(Date.now())); } catch (e) { /* private browsing */ }
}
function daysLabel() {
  const n = new Date();
  const days = Math.round((Date.UTC(EVENT.y, EVENT.m, EVENT.d) - Date.UTC(n.getFullYear(), n.getMonth(), n.getDate())) / 86400000);
  if (days > 1) return `${days} days to go`;
  if (days === 1) return "Tomorrow";
  return "Today";
}

export default function ShootathonPopup({ blocked }) {
  const [open, setOpen] = useState(false);
  const cardRef = useRef(null);
  const keepY = useRef(0);

  // decide once, a moment after the site opens, with the photo already loaded so it never pops in blank
  useEffect(() => {
    if (blocked || new Date() >= LAST_SHOW || seenRecently()) return;
    let done = false;
    const go = () => { if (done) return; done = true; if (!seenRecently() && document.visibilityState !== "hidden") { setOpen(true); shownThisLoad = true; } };
    const img = new Image();
    img.onload = img.onerror = () => setTimeout(go, 400);
    img.src = "/shootathon-popup.jpg";
    const t = setTimeout(go, 2500);
    return () => { done = true; clearTimeout(t); };
    // only on the first page the visitor lands on
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // a coach tool opened (or the menu took over): close without counting it as seen
  useEffect(() => { if (blocked && open) setOpen(false); }, [blocked, open]);

  // while it's up: the page under it holds still, Esc closes, focus sits in the card
  useEffect(() => {
    if (!open) return;
    const b = document.body.style;
    keepY.current = window.scrollY || 0;
    Object.assign(b, { position: "fixed", top: -keepY.current + "px", left: "0", right: "0" });
    const prev = document.activeElement;
    if (cardRef.current) cardRef.current.focus({ preventScroll: true });
    const onKey = (e) => { if (e.key === "Escape") close(); };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      Object.assign(b, { position: "", top: "", left: "", right: "" });
      window.scrollTo(0, keepY.current);
      if (prev && prev.focus) { try { prev.focus({ preventScroll: true }); } catch (e) { /* gone */ } }
    };
  }, [open]);

  const close = () => { markSeen(); setOpen(false); };
  if (!open) return null;

  return (
    <div className="satp-mask" onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
      <style>{CSS}</style>
      <div className="satp-card" role="dialog" aria-modal="true" aria-labelledby="satp-title" tabIndex={-1} ref={cardRef}>
        <div className="satp-photo">
          <img className="satp-bg" src="/shootathon-popup.jpg" alt="The Aces huddled at center court in the Kobe Bryant Gymnasium" />
          <img className="satp-logo" src="/LM_Logo.png" alt="Lower Merion" />
          <button type="button" className="satp-x" aria-label="Close" onClick={close}>&times;</button>
          <div className="satp-over">
            <span className="satp-chip">{daysLabel()}</span>
            <h2 id="satp-title">Shoot-a-Thon</h2>
            <p className="satp-when">Sunday, Dec 13 &middot; 1 to 3 PM<br />Kobe Bryant Gymnasium</p>
          </div>
        </div>
        <div className="satp-body">
          <p className="satp-lead">Every Aces player on Varsity, JV and Freshman is shooting free throws to raise money for the program. Sponsor a player for each free throw he makes, or give once today.</p>
          <div className="satp-ways">
            <div><b>Per free throw</b><span>$0.25 to $10 a make, paid after the event</span></div>
            <div><b>One time gift</b><span>Any amount, to a player, a team or the program</span></div>
          </div>
          <a className="satp-go" href="/donate.html" onClick={markSeen}>Donate now</a>
          <a className="satp-alt" href="/donate.html#players" onClick={markSeen}>Find a player to sponsor</a>
          <button type="button" className="satp-later" onClick={close}>Not now</button>
        </div>
      </div>
    </div>
  );
}

const CSS = `
.satp-mask{position:fixed;inset:0;z-index:2500;background:rgba(5,0,3,.78);display:flex;align-items:center;justify-content:center;
  padding:calc(16px + env(safe-area-inset-top,0px)) 16px calc(16px + env(safe-area-inset-bottom,0px));overflow-y:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch}
.satp-card{position:relative;width:100%;max-width:420px;margin:auto;background:#12070c;border:1px solid rgba(201,164,74,.45);border-radius:20px;overflow:hidden;
  box-shadow:0 24px 70px rgba(0,0,0,.6);outline:none;animation:satpIn .28s cubic-bezier(.2,.8,.2,1)}
@keyframes satpIn{from{transform:translateY(16px)}to{transform:none}}
.satp-photo{position:relative;aspect-ratio:900/694;background:#2a0a16}
.satp-bg{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block}
.satp-photo:after{content:"";position:absolute;inset:0;background:linear-gradient(180deg,rgba(10,0,5,.35) 0%,rgba(10,0,5,0) 28%,rgba(10,0,5,.15) 50%,rgba(18,7,12,.92) 86%,#12070c 100%)}
.satp-logo{position:absolute;z-index:2;left:14px;top:12px;width:96px;height:auto;filter:drop-shadow(0 3px 10px rgba(0,0,0,.65))}
.satp-x{position:absolute;z-index:3;right:10px;top:10px;width:44px;height:44px;border-radius:50%;border:1px solid rgba(255,255,255,.35);background:rgba(10,0,5,.6);
  color:#fff;font-size:28px;line-height:1;cursor:pointer;display:flex;align-items:center;justify-content:center;padding:0 0 3px}
.satp-over{position:absolute;z-index:2;left:20px;right:20px;bottom:10px}
.satp-chip{display:inline-block;background:#c9a44a;color:#1a0d00;font-family:'Oswald',sans-serif;font-weight:700;font-size:12px;letter-spacing:2px;text-transform:uppercase;padding:5px 10px;border-radius:999px}
.satp-over h2{font-family:'Anton','Oswald',sans-serif;font-weight:400;font-size:clamp(44px,13vw,58px);line-height:.95;letter-spacing:1px;text-transform:uppercase;white-space:nowrap;color:#fff;margin:8px 0 6px;text-shadow:0 3px 18px rgba(0,0,0,.6)}
.satp-when{font-family:'Oswald',sans-serif;font-size:15px;letter-spacing:1px;text-transform:uppercase;color:#f1dfb0;line-height:1.35}
.satp-body{padding:14px 20px 18px}
.satp-lead{font-family:'Source Sans 3',sans-serif;font-size:16px;line-height:1.5;color:rgba(255,255,255,.86)}
.satp-ways{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:14px 0 16px}
.satp-ways div{background:rgba(132,0,54,.28);border:1px solid rgba(132,0,54,.7);border-radius:12px;padding:10px 12px}
.satp-ways b{display:block;font-family:'Oswald',sans-serif;font-weight:600;font-size:13px;letter-spacing:1.5px;text-transform:uppercase;color:#c9a44a}
.satp-ways span{display:block;font-family:'Source Sans 3',sans-serif;font-size:13.5px;line-height:1.35;color:rgba(255,255,255,.75);margin-top:3px}
.satp-go,.satp-alt{display:flex;align-items:center;justify-content:center;min-height:54px;border-radius:14px;text-decoration:none;font-family:'Oswald',sans-serif;font-weight:700;letter-spacing:2px;text-transform:uppercase}
.satp-go{background:#c9a44a;color:#1a0d00;font-size:19px;box-shadow:0 8px 22px rgba(201,164,74,.25)}
.satp-go:active,.satp-alt:active{transform:scale(.98)}
.satp-alt{margin-top:10px;border:1.5px solid rgba(255,255,255,.4);color:#fff;font-size:15px;min-height:50px}
.satp-later{display:block;margin:12px auto 0;background:none;border:0;color:rgba(255,255,255,.55);font-family:'Source Sans 3',sans-serif;font-size:15px;padding:8px 14px;cursor:pointer}
@media (hover:hover){.satp-go:hover{background:#d6b45d}.satp-alt:hover{border-color:#c9a44a;color:#c9a44a}.satp-later:hover{color:#fff}}
@media (max-width:360px){.satp-ways{grid-template-columns:1fr}.satp-logo{width:80px}}
@media print{.satp-mask{display:none}}
`;
