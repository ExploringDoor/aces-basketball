import { useState, useRef, useEffect, lazy, Suspense, Component } from "react";
import { Spade, schedule, teamLogos, loadLive, nextGame, sponsors } from "./shared";
import { routes, pathFor, idFromPath, fullTitle, isPrivate, SITE_ORIGIN, SITE_NAME, DEFAULT_DESCRIPTION } from "./routes";
import { NAVIGATE_EVENT } from "./shared/navigate";
import ShootathonPopup from "./shared/ShootathonPopup";


import HomePage          from "./pages/HomePage";

// Every page but Home is its own file, downloaded the first time it is opened (Adam, 12/18/26,
// pick "8": the site used to send every page's code, about 1.1 MB, on the first visit). goTo
// starts the download while the maroon sweep covers the screen, and the pages people open most
// are fetched quietly once the home page has settled.
// If a file is gone (a new version of the site went live while this tab was open), the page
// reloads once to pick up the new version.
function chunkFailed(err) {
  try {
    const k = "aces-chunk-reload", last = Number(sessionStorage.getItem(k) || 0);
    const offline = typeof navigator !== "undefined" && navigator.onLine === false;   // no signal in the gym: show Try again, don't reload
    if (!offline && Date.now() - last > 30000) { sessionStorage.setItem(k, String(Date.now())); window.location.reload(); return new Promise(() => {}); }
  } catch (e) { /* no session storage: fall through to the message */ }
  throw err;
}
const pg = (loader) => { const C = lazy(() => loader().catch(chunkFailed)); C.preload = () => loader().catch(() => {}); return C; };
const NewsPage = pg(() => import("./pages/NewsPage"));
const FallClinicsPage = pg(() => import("./pages/FallClinicsPage"));
const StandingsPage = pg(() => import("./pages/StandingsPage"));
const PlayoffPicturePage = pg(() => import("./pages/PlayoffPicturePage"));
const StorePage = pg(() => import("./pages/StorePage"));
const FlyerPage = pg(() => import("./pages/FlyerPage"));
const HistoryPage = pg(() => import("./pages/HistoryPage"));
const ThousandClubPage = pg(() => import("./pages/ThousandClubPage"));
const SchedulePage = pg(() => import("./pages/SchedulePage"));
const StoryPage = pg(() => import("./pages/StoryPage"));
const ChampionshipsPage = pg(() => import("./pages/ChampionshipsPage"));
const BannersPage = pg(() => import("./pages/BannersPage"));
const RivalryPage = pg(() => import("./pages/RivalryPage"));
const HeadToHeadPage = pg(() => import("./pages/HeadToHeadPage"));
const SeasonsPage = pg(() => import("./pages/SeasonsPage"));
const NextLevelPage = pg(() => import("./pages/NextLevelPage"));
const AlumniTrackerPage = pg(() => import("./pages/AlumniTrackerPage"));
const WhoWoreItPage = pg(() => import("./pages/WhoWoreItPage"));
const CentralLeaguePage = pg(() => import("./pages/CentralLeaguePage"));
const AlumniPage = pg(() => import("./pages/AlumniPage"));
const CoachingPage = pg(() => import("./pages/CoachingPage"));
const RosterPage = pg(() => import("./pages/RosterPage"));
const RecordBookPage = pg(() => import("./pages/RecordBookPage"));
const ScrapbookPage = pg(() => import("./pages/ScrapbookPage"));
const PhotosPage = pg(() => import("./pages/PhotosPage"));
const VideosPage = pg(() => import("./pages/VideosPage"));
const KobePage = pg(() => import("./pages/KobePage"));
const SocialPage = pg(() => import("./pages/SocialPage"));
const HallOfFamePage = pg(() => import("./pages/HallOfFamePage"));
const SupportPage = pg(() => import("./pages/SupportPage"));
const YouthProgramsPage = pg(() => import("./pages/YouthProgramsPage"));
const AcademicsPage = pg(() => import("./pages/AcademicsPage"));
const SponsorshipsPage = pg(() => import("./pages/SponsorshipsPage"));
const ScoresPage = pg(() => import("./pages/ScoresPage"));
const ScoutingPage = pg(() => import("./pages/ScoutingPage"));
const PracticePage = pg(() => import("./pages/PracticePage"));
const NewsletterPage = pg(() => import("./pages/NewsletterPage"));
const PhoenixPage = pg(() => import("./pages/PhoenixPage"));

const PAGES = {
  home: null, news: NewsPage, clinics: FallClinicsPage, store: StorePage, flyers: FlyerPage, standings: StandingsPage, playoffs: PlayoffPicturePage, history: HistoryPage, thousand: ThousandClubPage,
  schedule: SchedulePage, story: StoryPage, championships: ChampionshipsPage, banners: BannersPage, rivalry: RivalryPage, headtohead: HeadToHeadPage, seasons: SeasonsPage, scrapbook: ScrapbookPage, nextlevel: NextLevelPage, tracker: AlumniTrackerPage, numbers: WhoWoreItPage,
  league: CentralLeaguePage, alumni: AlumniPage, coaching: CoachingPage,
  roster: RosterPage, records: RecordBookPage, photos: PhotosPage,
  videos: VideosPage, kobe: KobePage, social: SocialPage,
  hof: HallOfFamePage, support: SupportPage,
  youth: YouthProgramsPage, academics: AcademicsPage, sponsors: SponsorshipsPage,
  scores: ScoresPage, // coach tool, not in the menu: post scores from a phone
  scouting: ScoutingPage, // coach tool, not in the menu: who scouts whom, and the opponent reports
  practice: PracticePage, // coach tool, not in the menu: practice plans built from the drill library
  newsletter: NewsletterPage, // admin tool, not in the menu: write and send the Aces Newsletter to the families
  phoenix: PhoenixPage, // team trip page, not in the menu: players and parents open it with one shared family code
};

const preloadPage = (id) => { const C = PAGES[id]; if (C && typeof C.preload === "function") C.preload(); };
const PageLoading = () => <div aria-busy="true" style={{ minHeight: "100vh" }} />;
class PageBoundary extends Component {
  constructor(props) { super(props); this.state = { failed: false }; }
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <section style={{ minHeight: "70vh", padding: "140px 6% 80px", textAlign: "center", fontFamily: "'Source Sans 3',sans-serif", color: "rgba(255,255,255,0.75)" }}>
        <p style={{ fontSize: 16, marginBottom: 18 }}>This page didn't load.</p>
        <button onClick={() => window.location.reload()} style={{ fontFamily: "'Oswald',sans-serif", fontSize: 13, letterSpacing: 2, textTransform: "uppercase", color: "var(--gold)", background: "transparent", border: "1px solid rgba(201,164,74,0.5)", borderRadius: 8, padding: "12px 24px", cursor: "pointer" }}>Try again</button>
      </section>
    );
  }
}

// Menu ids that open a standalone page instead of an in-app page.
const EXTERNAL = { shootathon: "/donate.html", playbook: "/playbook.html", attitude: "/attitude/" };

const NAV = [
  { id:"home", label:"Home" },
  { id:"news", label:"News" },
  { label:"Season", children:[
    { id:"roster",    label:"Roster" },
    { id:"schedule",  label:"Schedule" },
    { id:"standings", label:"Standings" },
    { id:"playoffs",  label:"Playoff Picture" },
    { id:"records",   label:"Record Book" },
    { id:"story",     label:"Story of the Season" },
  ]},
  { label:"History", children:[
    { id:"history",       label:"Program History" },
    { id:"championships", label:"Championships" },
    { id:"banners",       label:"The Rafters" },
    { id:"seasons",       label:"Every Season" },
    { id:"scrapbook",     label:"Scrapbook" },
    { id:"rivalry",       label:"Aces vs. Chester" },
    { id:"headtohead",    label:"Head to Head" },
    { id:"league",        label:"Central League" },
  ]},
  { label:"People", children:[
    { id:"thousand", label:"1,000 Club" },
    { id:"alumni",   label:"Alumni" },
    { id:"nextlevel", label:"Next Level" },
    { id:"tracker",   label:"Alumni Tracker" },
    { id:"numbers",   label:"Who Wore It" },
    { id:"coaching", label:"Coaching Staff" },
    { id:"hof",      label:"Hall of Fame" },
  ]},
  // Programs tab hidden for now (pages still exist — re-enable by uncommenting this block)
  // { label:"Programs", children:[
  //   { id:"youth",     label:"Youth Programs" },
  //   { id:"academics", label:"Academics" },
  //   { id:"sponsors",  label:"Sponsorships" },
  // ]},
  { id:"kobe", label:"Kobe" },
  { label:"More", children:[
    { id:"clinics", label:"Clinics" },
    { id:"photos", label:"Photos" },
    { id:"videos", label:"Videos" },
    { id:"social",   label:"Follow Us" },
    { id:"shootathon", label:"Free Throw Fundraiser" },
    { id:"playbook", label:"Team Playbook" },
    { id:"scouting", label:"Coach Scouting" },
    { id:"support",  label:"Support the Aces" },
    { id:"sponsors", label:"Sponsors" },
    { id:"store",    label:"Team Store", badge:"Soon" },
  ]},
];

function spawnParticles(x, y) {
  for (let i = 0; i < 10; i++) {
    const p = document.createElement('div');
    const angle = Math.random() * Math.PI * 2;
    const dist = 15 + Math.random() * 40;
    p.style.cssText = `position:fixed;border-radius:50%;pointer-events:none;z-index:9999;left:${x}px;top:${y}px;width:${2+Math.random()*3}px;height:${2+Math.random()*3}px;background:${Math.random()>0.5?'#c9a44a':'rgba(220,80,80,0.9)'};--tx:${Math.cos(angle)*dist}px;--ty:${Math.sin(angle)*dist-10}px;animation:navburst 0.6s ease-out ${Math.random()*0.08}s forwards`;
    document.body.appendChild(p);
    setTimeout(() => p.remove(), 700);
  }
}

// ── Dropdown ──────────────────────────────────────────────
const Dropdown = ({ item, page, goTo, onTabHover, onTabLeave, btnRef }) => {
  const [open, setOpen] = useState(false);
  const isActive = item.children.some(c => c.id === page);

  return (
    <div style={{ position:"relative" }}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}>
      <button
        ref={btnRef}
        onMouseEnter={() => onTabHover && onTabHover()}
        onMouseLeave={() => onTabLeave && onTabLeave()}
        style={{
          position:"relative", background:"none", border:"none",
          color: isActive ? "var(--gold)" : "rgba(255,255,255,0.32)",
          fontFamily:"'Oswald',sans-serif", fontSize:12,
          letterSpacing: isActive ? "2.8px" : "2px",
          padding:"0 24px", height:82, textTransform:"uppercase", cursor:"pointer",
          display:"flex", alignItems:"center", gap:6,
          transition:"color 0.25s, letter-spacing 0.25s",
          textShadow: isActive ? "0 0 18px rgba(201,164,74,0.7)" : "none",
          overflow:"hidden",
        }}>
        {/* Red sweep bg */}
        <span style={{
          position:"absolute", inset:0,
          background:"radial-gradient(ellipse at 50% 50%,rgba(200,0,60,0.8) 0%,rgba(132,0,54,0.5) 40%,transparent 70%)",
          opacity: open || isActive ? 1 : 0,
          transform: open || isActive ? "translateY(0)" : "translateY(100%)",
          transition:"opacity 0.3s ease, transform 0.35s cubic-bezier(0.22,1,0.36,1)",
          pointerEvents:"none",
        }} />
        <span style={{ position:"relative", zIndex:1, transition:"letter-spacing 0.25s, transform 0.25s", letterSpacing: open || isActive ? "2.8px" : "2px", transform: open || isActive ? "translateY(-1px)" : "none" }}>
          {item.label}
        </span>
        <span style={{ position:"relative", zIndex:1, fontSize:7, opacity: open ? 1 : 0.4, transform: open ? "rotate(180deg)" : "none", transition:"transform 0.3s cubic-bezier(0.34,1.56,0.64,1), opacity 0.3s" }}>▼</span>
      </button>

      {/* Dropdown panel */}
      {open && (
        <div style={{
          position:"absolute", top:"100%", left:"50%",
          transform:"translateX(-50%)",
          paddingTop:6,
          zIndex:2000, minWidth:180,
        }}>
          {/* Invisible bridge fills the gap so hover stays active */}
          <div style={{ position:"absolute", top:0, left:0, right:0, height:6 }} />
          <div style={{
            background:"rgba(8,0,4,0.97)", border:"1px solid rgba(132,0,54,0.5)",
            borderRadius:10, padding:"8px 0",
            boxShadow:"0 16px 50px rgba(0,0,0,0.7), 0 0 30px rgba(132,0,54,0.15)",
          }}>
          <div style={{ position:"absolute", top:1, left:"50%", width:10, height:10, background:"rgba(8,0,4,0.97)", borderLeft:"1px solid rgba(132,0,54,0.5)", borderTop:"1px solid rgba(132,0,54,0.5)", transform:"translateX(-50%) rotate(45deg)" }} />
          {item.children.map(child => (
            <a key={child.id} {...linkTo(goTo, child.id)} style={{
              display:"flex", alignItems:"center", gap:8, width:"100%", boxSizing:"border-box", background:"none", border:"none", textDecoration:"none",
              color: page===child.id ? "var(--gold)" : "rgba(255,255,255,0.6)",
              fontFamily:"'Oswald',sans-serif", fontSize:12, letterSpacing:"1.5px",
              padding:"10px 20px", textAlign:"left", textTransform:"uppercase",
              cursor:"pointer", transition:"all 0.18s ease",
            }}
              onMouseEnter={e => { e.currentTarget.style.color="var(--gold)"; e.currentTarget.style.paddingLeft="26px"; e.currentTarget.style.background="rgba(132,0,54,0.2)"; }}
              onMouseLeave={e => { e.currentTarget.style.color=page===child.id?"var(--gold)":"rgba(255,255,255,0.6)"; e.currentTarget.style.paddingLeft="20px"; e.currentTarget.style.background="none"; }}>
              {child.label}
              {child.badge && <span style={{ fontSize:8, letterSpacing:1, padding:"2px 6px", borderRadius:10, background:"rgba(201,164,74,0.18)", border:"1px solid rgba(201,164,74,0.4)", color:"var(--gold)" }}>{child.badge}</span>}
            </a>
          ))}
          </div>
        </div>
      )}
    </div>
  );
};

// ── Addresses ─────────────────────────────────────────────
// Own-property check: "constructor" or "__proto__" in an address is not a page.
const isPage = (id) => typeof id === "string" && Object.prototype.hasOwnProperty.call(PAGES, id);
// Which page the address bar points at ("notfound" for anything unknown).
function pageFromLocation() {
  const id = idFromPath(window.location.pathname);
  return isPage(id) ? id : "notfound";
}
function initialPage() {
  const legacy = (window.location.hash || "").replace(/^#\/?/, "").toLowerCase();
  if (legacy && isPage(legacy)) {
    window.history.replaceState(null, "", pathFor(legacy) + window.location.search);
    return legacy;
  }
  const id = pageFromLocation();
  // Tidy the address: "/News/" -> "/news", "/home" -> "/".
  if (id !== "notfound" && window.location.pathname !== pathFor(id)) {
    window.history.replaceState(null, "", pathFor(id) + window.location.search + window.location.hash);
  }
  return id;
}
// Props for a menu or footer link: a real link (open in a new tab works, and
// Google can follow it) that switches pages in place on a normal click.
const linkTo = (goTo, id, after) => ({
  href: EXTERNAL[id] || pathFor(id),
  onClick: (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault(); goTo(id); if (after) after(e);
  },
});

function NotFound({ goTo }) {
  return (
    <section style={{ padding: "140px 5% 120px", minHeight: "60vh", textAlign: "center" }}>
      <div style={{ fontFamily: "'Oswald',sans-serif", fontSize: 12, letterSpacing: 4, color: "var(--gold)", textTransform: "uppercase" }}>404</div>
      <h1 style={{ fontFamily: "'Oswald',sans-serif", fontSize: "clamp(32px,6vw,56px)", textTransform: "uppercase", margin: "10px 0 14px" }}>Page Not Found</h1>
      <p style={{ fontFamily: "'Source Sans 3',sans-serif", fontSize: 16, color: "rgba(255,255,255,0.6)", maxWidth: 480, margin: "0 auto 28px", lineHeight: 1.7 }}>That page isn't here. It may have moved when the site got new addresses.</p>
      <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
        {[["home", "Home"], ["schedule", "Schedule"], ["news", "News"], ["history", "History"]].map(([id, label]) => (
          <a key={id} {...linkTo(goTo, id)} style={{ fontFamily: "'Oswald',sans-serif", fontSize: 13, letterSpacing: 2, textTransform: "uppercase", color: "#fff", textDecoration: "none", background: "rgba(132,0,54,0.5)", border: "1px solid rgba(201,164,74,0.5)", borderRadius: 8, padding: "11px 20px" }}>{label}</a>
        ))}
      </div>
    </section>
  );
}

// ── App ───────────────────────────────────────────────────
export default function App() {
  // Each page has a real address (aceshoops.com/schedule). Old links in the
  // /#schedule style still work: they are switched to the new address on load.
  const [page, setPage] = useState(initialPage);
  const pageRef = useRef(page); pageRef.current = page;
  const [mobileOpen, setMobileOpen] = useState(false);
  const tabsRef = useRef(null);
  const gliderRef = useRef(null);
  // Store refs for each nav button
  const btnRefs = useRef({});

  const [sweep, setSweep] = useState(0);
  const [scrolled, setScrolled] = useState(false);

  // Live scores posted from a phone: load them, refresh when the tab comes
  // back into view, and re-render every page when they change.
  const [, setLiveTick] = useState(0);
  useEffect(() => {
    const bump = () => setLiveTick((t) => t + 1);
    const refresh = () => { if (document.visibilityState === "visible") loadLive(); };
    window.addEventListener("aces-live", bump);
    document.addEventListener("visibilitychange", refresh);
    loadLive(true);
    return () => { window.removeEventListener("aces-live", bump); document.removeEventListener("visibilitychange", refresh); };
  }, []);
  // Back and forward buttons.
  useEffect(() => {
    const onPop = () => {
      const next = pageFromLocation();
      // Back inside the same page (the team pop-up on /standings): that page handles it; don't jump to the top.
      if (next === pageRef.current) return;
      clearTimeout(navTimer.current); setPage(next); setMobileOpen(false); window.scrollTo(0, 0);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  // Old-style links (href="#flyers") clicked inside the site.
  useEffect(() => {
    const onHash = () => {
      const h = (window.location.hash || "").replace(/^#\/?/, "").toLowerCase();
      if (h && isPage(h)) { clearTimeout(navTimer.current); window.history.replaceState(null, "", pathFor(h)); setPage(h); window.scrollTo(0, 0); }
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  // navigate("id") from any component, and plain <a href="/schedule"> links,
  // switch pages without reloading the site.
  const goToRef = useRef(null);
  const navTimer = useRef(0); // the page switch waiting behind the sweep animation
  useEffect(() => {
    const onNav = (e) => { if (e.detail) goToRef.current(e.detail); };
    const onClick = (e) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = e.target && e.target.closest ? e.target.closest("a[href]") : null;
      if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download")) return;
      const url = new URL(a.getAttribute("href"), window.location.href);
      if (url.origin !== window.location.origin || /\.[a-z0-9]+$/i.test(url.pathname)) return;
      let id;
      if (url.pathname === window.location.pathname && url.hash) {
        id = url.hash.slice(1).toLowerCase();       // "#rivalry" style link
        if (!isPage(id)) return;                     // a real in-page anchor: let the browser scroll
      } else {
        id = idFromPath(url.pathname);
        if (!isPage(id)) return;
      }
      if (EXTERNAL[id]) return;
      e.preventDefault();
      goToRef.current(id);
    };
    window.addEventListener(NAVIGATE_EVENT, onNav);
    document.addEventListener("click", onClick);
    return () => { window.removeEventListener(NAVIGATE_EVENT, onNav); document.removeEventListener("click", onClick); };
  }, []);

  // Title, description and canonical address for the page on screen, then
  // count the page view (Google Analytics skips coach and admin tools).
  useEffect(() => {
    const known = isPage(page);
    document.title = known ? fullTitle(page) : `Page Not Found | ${SITE_NAME}`;
    const desc = document.querySelector('meta[name="description"]');
    if (desc) desc.setAttribute("content", (known && routes[page] && routes[page].description) || DEFAULT_DESCRIPTION);
    const canon = document.querySelector('link[rel="canonical"]');
    if (canon) canon.setAttribute("href", SITE_ORIGIN + (known ? pathFor(page) : "/"));
    // Coach and admin tools switch Google Analytics off while they are on screen.
    if (known && typeof window.acesTrack === "function") window.acesTrack(pathFor(page), document.title, isPrivate(page));
  }, [page]);

  // Once things are quiet, fetch the pages people open most so they are instant.
  useEffect(() => {
    const warm = () => ["schedule", "roster", "standings", "news"].forEach(preloadPage);
    const idle = window.requestIdleCallback ? window.requestIdleCallback(warm, { timeout: 6000 }) : setTimeout(warm, 3500);
    return () => { if (window.cancelIdleCallback && window.requestIdleCallback) window.cancelIdleCallback(idle); else clearTimeout(idle); };
  }, []);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 130);
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const goTo = (id) => {
    setMobileOpen(false);
    // Menu items that are their own pages outside the app (the payment pages).
    if (Object.prototype.hasOwnProperty.call(EXTERNAL, id)) { window.location.href = EXTERNAL[id]; return; }
    if (!isPage(id)) id = "home";
    if (id === page) { window.scrollTo(0, 0); return; }
    preloadPage(id);   // its file downloads while the sweep plays
    // Maroon sweep covers the screen, page swaps underneath, sweep exits.
    setSweep(s => s + 1);
    clearTimeout(navTimer.current);
    navTimer.current = setTimeout(() => {
      // New history entry, so the phone's Back button returns to the last page.
      if (window.location.pathname !== pathFor(id)) window.history.pushState(null, "", pathFor(id));
      setPage(id); window.scrollTo(0, 0);
    }, 310);
  };
  goToRef.current = goTo;

  const PageComponent = PAGES[page];
  // Nav chip: the next game still ahead (falls back to the opener).
  const NEXT_GAME = nextGame() || schedule[0]?.games[0];

  const moveGlider = (el, instant) => {
    if (!el || !gliderRef.current || !tabsRef.current) return;
    const cr = tabsRef.current.getBoundingClientRect();
    const tr = el.getBoundingClientRect();
    const left = tr.left - cr.left;
    const width = tr.width;
    if (instant) {
      gliderRef.current.style.transition = "none";
      gliderRef.current.style.left = left + "px";
      gliderRef.current.style.width = width + "px";
      requestAnimationFrame(() => {
        if (gliderRef.current) gliderRef.current.style.transition = "";
      });
    } else {
      gliderRef.current.style.left = left + "px";
      gliderRef.current.style.width = width + "px";
    }
  };

  const getActiveKey = (p) => {
    for (const item of NAV) {
      if (item.id === p) return item.id;
      if (item.children && item.children.some(c => c.id === p)) return item.label;
    }
    return "home";
  };

  const snapToActive = () => {
    const key = getActiveKey(page);
    const activeBtn = btnRefs.current[key];
    if (activeBtn) moveGlider(activeBtn);
  };

  useEffect(() => {
    // Always land at the top of a freshly opened page (mobile menu included).
    window.scrollTo(0, 0);
    setTimeout(() => {
      const key = getActiveKey(page);
      const activeBtn = btnRefs.current[key];
      if (activeBtn) moveGlider(activeBtn, true);
    }, 50);
  }, [page]);

  return (
    <>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Playfair+Display:ital,wght@0,700;1,400&family=Oswald:wght@400;500;600;700;900&family=Source+Sans+3:wght@400;600&display=swap');
        *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
        :root { --maroon: #840036; --gold: #c9a44a; }
        body { background: #0a0005; color: #fff; }
        ::-webkit-scrollbar { width: 5px; }
        ::-webkit-scrollbar-track { background: #0a0005; }
        ::-webkit-scrollbar-thumb { background: var(--maroon); border-radius: 3px; }
        table { border-collapse: collapse; }
        a, button { cursor: pointer; }
        /* shared section header hooks (used across all pages) */
        .section-label { display:flex; align-items:center; gap:10px; font-family:'Oswald',sans-serif; font-size:12px; font-weight:600; letter-spacing:4px; text-transform:uppercase; color:var(--gold); margin-bottom:16px; }
        .section-title { font-family:'Oswald',sans-serif; font-weight:700; font-size:clamp(34px,6vw,58px); line-height:1.03; letter-spacing:1px; text-transform:uppercase; color:#fff; margin:0; }
        .divider { width:64px; height:3px; margin-top:22px; background:linear-gradient(90deg,var(--gold),transparent); border-radius:2px; }
        @keyframes navburst {
          0% { opacity:1; transform:translate(0,0) scale(1); }
          100% { opacity:0; transform:translate(var(--tx),var(--ty)) scale(0); }
        }
        @keyframes navscan {
          0% { left:-60%; } 100% { left:160%; }
        }
        @keyframes heroFadeIn { from { opacity: 0; } to { opacity: 0.72; } }
        @keyframes heroKen { from { transform: scale(1.0); } to { transform: scale(1.1); } }
        @keyframes marquee { from { transform: translateX(0); } to { transform: translateX(-50%); } }
        .marquee-track { display: flex; width: max-content; animation: marquee 30s linear infinite; }
        .marquee-track:hover { animation-play-state: paused; }
        .ghost-word {
          position: absolute; top: 50%; left: -2%; transform: translateY(-50%);
          font-family: 'Anton', sans-serif; font-size: clamp(140px, 24vw, 300px);
          line-height: 1; letter-spacing: 4px; white-space: nowrap;
          color: transparent; -webkit-text-stroke: 1.5px rgba(201,164,74,0.07);
          pointer-events: none; user-select: none; z-index: 0;
        }
        @keyframes goldShimmer { 0% { background-position: 200% center; } 100% { background-position: -200% center; } }
        .section-title span {
          background: linear-gradient(100deg, #b3873a 15%, #c9a44a 35%, #f7e7b3 50%, #c9a44a 65%, #b3873a 85%);
          background-size: 200% auto;
          -webkit-background-clip: text; background-clip: text;
          -webkit-text-fill-color: transparent;
          animation: goldShimmer 7s linear infinite;
        }
        @keyframes pageSweep {
          0% { transform: translateX(-101%); }
          42% { transform: translateX(0); }
          58% { transform: translateX(0); }
          100% { transform: translateX(101%); }
        }
        .page-sweep {
          position: fixed; inset: 0; z-index: 3000; pointer-events: none;
          background: linear-gradient(105deg, #4a001e, #840036 50%, #2a0011);
          display: flex; align-items: center; justify-content: center;
          animation: pageSweep 0.72s cubic-bezier(0.65,0,0.35,1) forwards;
        }
        .news-asym { display: grid; grid-template-columns: 1.55fr 1fr; gap: 16px; }
        .news-asym > *:first-child { grid-row: span 2; }
        .h100 { height: 100%; }
        .mosaic { display: grid; grid-template-columns: repeat(4, 1fr); grid-auto-rows: 160px; gap: 10px; }
        .mosaic > div:first-child { grid-column: span 2; grid-row: span 2; }
        @media (max-width: 760px) {
          .news-asym { grid-template-columns: 1fr; }
          .news-asym > *:first-child { grid-row: auto; }
          .mosaic { grid-template-columns: repeat(2, 1fr); grid-auto-rows: 130px; }
        }
        @media (prefers-reduced-motion: reduce) {
          .marquee-track { animation: none; }
          .section-title span { animation: none; }
          .page-sweep { display: none; }
        }
        @media (prefers-reduced-motion: reduce) {
          .hero-photo { animation: heroFadeIn 1.2s ease both !important; }
        }
        .desktop-nav { display: flex !important; align-items: center; }
        .hamburger { display: none !important; }
        /* Compact nav on scroll */
        nav.topnav { transition: height 0.28s ease, box-shadow 0.28s ease; }
        nav.topnav.compact { height: calc(60px + env(safe-area-inset-top, 0px)) !important; box-shadow: 0 8px 32px rgba(0,0,0,0.65) !important; }
        /* the home screen app: no rubber band at the top or bottom showing the page past the bars */
        html, body { overscroll-behavior-y: none; }
        nav.topnav.compact .desktop-nav button, nav.topnav.compact .desktop-nav > div > button { height: 60px !important; }
        .nav-logo-img { transition: height 0.28s ease; }
        nav.topnav.compact .nav-logo-img { height: 44px !important; }
        nav.topnav.compact .nav-sub { display: none; }
        .next-chip { opacity: 0; pointer-events: none; transform: translateY(-8px); transition: opacity 0.3s ease, transform 0.3s ease; }
        nav.topnav.compact .next-chip { opacity: 1; pointer-events: auto; transform: none; }
        @media (max-width: 1080px) { .next-chip { display: none !important; } }
        @media (max-width: 768px) {
          .desktop-nav { display: none !important; }
          .hamburger { display: block !important; }
        }
      `}</style>

      <nav className={`topnav${scrolled ? " compact" : ""}`} style={{
        position:"fixed", top:0, left:0, right:0, zIndex:1000,
        display:"flex", alignItems:"center", height:"calc(82px + env(safe-area-inset-top, 0px))", padding:"0 40px", paddingTop:"env(safe-area-inset-top, 0px)",
        background:"rgba(8,0,4,0.99)",
        borderBottom:"1px solid rgba(132,0,54,0.4)",
        boxShadow:"0 4px 40px rgba(0,0,0,0.5)",
      }}>
        {/* Scan line */}
        <div style={{ position:"absolute", top:0, left:"-60%", width:"50%", height:1, background:"linear-gradient(90deg,transparent,rgba(201,164,74,0.4),transparent)", animation:"navscan 5s ease-in-out infinite", pointerEvents:"none" }} />

        {/* Logo */}
        <button onClick={() => goTo("home")} style={{ background:"none", border:"none", display:"flex", alignItems:"center", gap:10, marginRight:32, flexShrink:0 }}>
          <img src="/LM_Logo.png" alt="LM" className="nav-logo-img" style={{ height:70, width:"auto", filter:"drop-shadow(0 0 6px rgba(132,0,54,0.6))" }}
            onMouseEnter={e => e.currentTarget.style.filter="drop-shadow(0 0 12px rgba(132,0,54,0.9))"}
            onMouseLeave={e => e.currentTarget.style.filter="drop-shadow(0 0 6px rgba(132,0,54,0.6))"} />
          <div style={{ textAlign:"left" }}>
            <div style={{ fontFamily:"'Oswald',sans-serif", fontSize:20, fontWeight:700, letterSpacing:5, color:"#fff", lineHeight:1 }}>ACES</div>
            <div className="nav-sub" style={{ fontFamily:"'Source Sans 3',sans-serif", fontSize:10, letterSpacing:3, color:"rgba(255,255,255,0.35)", textTransform:"uppercase" }}>Lower Merion</div>
          </div>
        </button>

        {/* Desktop nav */}
        <div className="desktop-nav" ref={tabsRef}
          style={{ position:"relative" }}
          onMouseLeave={snapToActive}>

          {/* Glider */}
          <div ref={gliderRef} style={{
            position:"absolute", bottom:-1, height:3, borderRadius:"3px 3px 0 0",
            background:"linear-gradient(90deg,transparent,var(--gold),transparent)",
            boxShadow:"0 0 10px rgba(201,164,74,1),0 0 25px rgba(201,164,74,0.8),0 0 50px rgba(201,164,74,0.5)",
            transition:"left 0.25s cubic-bezier(0.34,1.2,0.64,1), width 0.25s cubic-bezier(0.34,1.2,0.64,1)",
            pointerEvents:"none", left:0, width:0,
          }} />

          {NAV.map((item, i) => {
            const isActive = item.id ? page === item.id : item.children?.some(c => c.id === page);

            if (item.children) {
              return (
                <Dropdown key={i} item={item} page={page} goTo={goTo}
                  btnRef={el => { if (el) btnRefs.current[item.label] = el; }}
                  onTabHover={() => moveGlider(btnRefs.current[item.label])}
                  onTabLeave={snapToActive}
                />
              );
            }

            return (
              <button key={item.id}
                ref={el => { if (el) btnRefs.current[item.id] = el; }}
                onClick={(e) => {
                  goTo(item.id);
                  const r = e.currentTarget.getBoundingClientRect();
                  spawnParticles(r.left + r.width / 2, r.bottom);
                }}
                onMouseEnter={(e) => moveGlider(e.currentTarget)}
                onMouseLeave={snapToActive}
                style={{
                  position:"relative", background:"none", border:"none",
                  color: isActive ? "var(--gold)" : "rgba(255,255,255,0.32)",
                  fontFamily:"'Oswald',sans-serif", fontSize:12,
                  letterSpacing: isActive ? "2.8px" : "2px",
                  padding:"0 24px", height:82, textTransform:"uppercase", cursor:"pointer",
                  transition:"color 0.25s, letter-spacing 0.25s",
                  textShadow: isActive ? "0 0 18px rgba(201,164,74,0.7)" : "none",
                  overflow:"hidden",
                }}>
                <span style={{
                  position:"absolute", inset:0,
                  background:"radial-gradient(ellipse at 50% 50%,rgba(200,0,60,0.8) 0%,rgba(132,0,54,0.5) 40%,transparent 70%)",
                  opacity: isActive ? 1 : 0,
                  transform: isActive ? "translateY(0)" : "translateY(100%)",
                  transition:"opacity 0.3s ease, transform 0.35s cubic-bezier(0.22,1,0.36,1)",
                  pointerEvents:"none",
                }} />
                <span style={{ position:"relative", zIndex:1 }}>{item.label}</span>
              </button>
            );
          })}
        </div>

        {/* Next-game chip (appears in compact nav) */}
        {NEXT_GAME && (
          <button className="next-chip" onClick={() => goTo("schedule")} style={{
            marginLeft:"auto", display:"flex", alignItems:"center", gap:10,
            background:"rgba(132,0,54,0.3)", border:"1px solid rgba(201,164,74,0.35)",
            borderRadius:24, padding:"6px 14px 6px 7px", cursor:"pointer",
          }}>
            <span style={{ width:30, height:30, borderRadius:"50%", background:"#fff", display:"flex", alignItems:"center", justifyContent:"center", overflow:"hidden", flexShrink:0 }}>
              <img src={teamLogos[NEXT_GAME.opp] || "/Bulldog.png"} alt="" style={{ width:"84%", height:"84%", objectFit:"contain" }} />
            </span>
            <span style={{ textAlign:"left" }}>
              <span style={{ display:"block", fontFamily:"'Oswald',sans-serif", fontSize:9, letterSpacing:2, color:"rgba(201,164,74,0.9)", textTransform:"uppercase", lineHeight:1.2 }}>Next Game</span>
              <span style={{ display:"block", fontFamily:"'Oswald',sans-serif", fontSize:12, letterSpacing:1, color:"#fff", textTransform:"uppercase", lineHeight:1.2, whiteSpace:"nowrap" }}>
                {NEXT_GAME.date} · {NEXT_GAME.home || NEXT_GAME.neutral ? "vs" : "@"} {NEXT_GAME.opp} · {NEXT_GAME.time}
              </span>
            </span>
          </button>
        )}

        {/* Hamburger */}
        <button className="hamburger" onClick={() => setMobileOpen(!mobileOpen)}
          style={{ background:"none", border:"none", color:"#fff", fontSize:24, cursor:"pointer", padding:"0 4px", marginLeft:"auto" }}>
          {mobileOpen ? "✕" : "☰"}
        </button>
      </nav>

      {/* Mobile menu */}
      {mobileOpen && (
        <div style={{ position:"fixed", top:"calc(82px + env(safe-area-inset-top, 0px))", left:0, right:0, zIndex:999, background:"rgba(8,0,4,0.98)", borderBottom:"1px solid rgba(132,0,54,0.3)", padding:"8px 0", maxHeight:"80vh", overflowY:"auto" }}>
          {NAV.map((item, i) =>
            item.children
              ? <div key={i}>
                  <div style={{ padding:"10px 5% 4px", fontFamily:"'Oswald',sans-serif", fontSize:10, letterSpacing:3, color:"var(--gold)", textTransform:"uppercase" }}>{item.label}</div>
                  {item.children.map(child => (
                    <a key={child.id} {...linkTo(goTo, child.id)} style={{ display:"block", width:"100%", boxSizing:"border-box", textDecoration:"none", background:page===child.id?"rgba(132,0,54,0.2)":"none", border:"none", color:page===child.id?"var(--gold)":"rgba(255,255,255,0.65)", padding:"12px 8%", textAlign:"left", fontFamily:"'Oswald',sans-serif", fontSize:14, letterSpacing:2, textTransform:"uppercase", cursor:"pointer" }}>
                      {child.label}
                    </a>
                  ))}
                </div>
              : <a key={item.id} {...linkTo(goTo, item.id)} style={{ display:"block", width:"100%", boxSizing:"border-box", textDecoration:"none", background:page===item.id?"rgba(132,0,54,0.2)":"none", border:"none", color:page===item.id?"var(--gold)":"rgba(255,255,255,0.7)", padding:"13px 5%", textAlign:"left", fontFamily:"'Oswald',sans-serif", fontSize:14, letterSpacing:2, textTransform:"uppercase", cursor:"pointer" }}>
                  {item.label}
                </a>
          )}
        </div>
      )}

      {/* Free Throw Fundraiser pop-up: public pages only, once a day, off after the event (shared/ShootathonPopup.jsx) */}
      <ShootathonPopup blocked={!isPage(page) || isPrivate(page)} />

      {/* Page transition sweep */}
      {sweep > 0 && (
        <div key={sweep} className="page-sweep" onAnimationEnd={() => setSweep(0)}>
          <img src="/Bulldog.png" alt="" style={{ height: 110, width: "auto", filter: "drop-shadow(0 0 24px rgba(0,0,0,0.5))" }} />
        </div>
      )}

      {/* Film grain over the whole page (very subtle) */}
      <div style={{ position:"fixed", inset:0, zIndex:900, pointerEvents:"none", opacity:0.5, backgroundImage:"url(\"data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='g'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='4' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23g)' opacity='0.05'/%3E%3C/svg%3E\")" }} />

      {/* Page content */}
      <div style={{ paddingTop:"calc(82px + env(safe-area-inset-top, 0px))", minHeight:"100vh", background:"#0a0005" }}>
        {page === "home" ? <HomePage goTo={goTo} /> : PageComponent ? <PageBoundary key={page}><Suspense fallback={<PageLoading />}><PageComponent /></Suspense></PageBoundary> : <NotFound goTo={goTo} />}
        <footer style={{ background:"#050003", borderTop:"1px solid rgba(132,0,54,0.28)", marginTop:40 }}>
          <div style={{ maxWidth:1100, margin:"0 auto", padding:"18px 5% 16px", display:"flex", flexWrap:"wrap", alignItems:"center", justifyContent:"space-between", gap:"10px 24px" }}>
            <div style={{ display:"flex", alignItems:"center", gap:10 }}>
              <img src="/Bulldog.png" alt="" style={{ height:30, width:"auto" }} />
              <div style={{ fontFamily:"'Oswald',sans-serif", fontSize:13, fontWeight:700, letterSpacing:3 }}>ACES <span style={{ fontWeight:400, fontSize:10, letterSpacing:2, color:"rgba(255,255,255,0.4)" }}>LOWER MERION BASKETBALL</span></div>
            </div>
            <div style={{ display:"flex", flexWrap:"wrap", gap:"4px 16px" }}>
              {[["schedule","Schedule"],["roster","Roster"],["news","News"],["store","Store"],["support","Support"],["sponsors","Sponsors"]].map(([id, label]) => (
                <a key={id} {...linkTo(goTo, id)} style={{ background:"none", border:"none", padding:"4px 0", fontFamily:"'Source Sans 3',sans-serif", fontSize:12.5, color:"rgba(255,255,255,0.55)", cursor:"pointer", textDecoration:"none" }}
                  onMouseEnter={e => e.currentTarget.style.color = "var(--gold)"}
                  onMouseLeave={e => e.currentTarget.style.color = "rgba(255,255,255,0.55)"}>
                  {label}
                </a>
              ))}
            </div>
          </div>
          {sponsors.length > 0 && (
            <div style={{ maxWidth:1100, margin:"0 auto", padding:"12px 5%", borderTop:"1px solid rgba(255,255,255,0.06)", display:"flex", flexWrap:"wrap", alignItems:"center", gap:"10px 16px" }}>
              <button onClick={() => goTo("sponsors")} style={{ background:"none", border:"none", padding:0, cursor:"pointer", fontFamily:"'Oswald',sans-serif", fontSize:10, letterSpacing:2.5, color:"rgba(255,255,255,0.45)", textTransform:"uppercase" }}>Proudly supported by</button>
              {sponsors.map(sp => (
                <a key={sp.name} href={sp.url} target="_blank" rel="noopener noreferrer" title={`${sp.name} ${sp.place}`} style={{ display:"flex", alignItems:"center", background:"#fff", borderRadius:10, padding:"5px 8px" }}>
                  <img src={sp.logo} alt={`${sp.name} ${sp.place}`} style={{ height:56, width:"auto", display:"block" }} />
                </a>
              ))}
            </div>
          )}
          <div style={{ maxWidth:1100, margin:"0 auto", padding:"10px 5% 14px", borderTop:"1px solid rgba(255,255,255,0.06)", display:"flex", flexWrap:"wrap", gap:"6px 16px", alignItems:"center", justifyContent:"space-between" }}>
            <div style={{ fontFamily:"'Source Sans 3',sans-serif", fontSize:10.5, color:"rgba(255,255,255,0.3)" }}>© {new Date().getFullYear()} Lower Merion Aces Basketball · Ardmore, PA · <a href="/policies.html#privacy" style={{ color:"rgba(255,255,255,0.45)", textDecoration:"none" }}>Privacy</a> · <a href="/policies.html#cookies" style={{ color:"rgba(255,255,255,0.45)", textDecoration:"none" }}>Cookies</a></div>
            <div style={{ fontFamily:"'Oswald',sans-serif", fontSize:9.5, letterSpacing:2, color:"rgba(255,255,255,0.3)", textTransform:"uppercase" }}>Designed by <a href="https://mainline-webdesign.com/" target="_blank" rel="noopener noreferrer" style={{ color:"var(--gold)", textDecoration:"none" }}>Main Line Web Design</a></div>
          </div>
        </footer>
      </div>
    </>
  );
}
