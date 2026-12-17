// The newest @acesbasketball posts, each in Instagram's own full post embed: the whole picture (no
// square crop) and the whole caption (Adam, 12/5/26: "the pics are cut off, anyway to make them not
// cut off and also show full captions?"). /api/instagram says which posts are newest; if it has
// nothing (Instagram not answering), this falls back to the profile grid (InstagramFeed).
// Each frame sizes itself from Instagram's MEASURE message. Nothing autoplays.
import { useEffect, useRef, useState } from "react";
import InstagramFeed from "./InstagramFeed";

// One read is shared by everything on the page and kept for 5 minutes, so a page left open (or the
// site saved to a phone's home screen) asks again when someone comes back to it.
const KEEP_MS = 5 * 60e3;
let last = null;   // { at, promise }
function loadInstagram() {
  if (!last || Date.now() - last.at > KEEP_MS) {
    last = {
      at: Date.now(),
      promise: fetch("/api/instagram")
        .then((r) => (r.ok ? r.json() : {}))
        .then((j) => ({
          posts: (Array.isArray(j && j.posts) ? j.posts : []).filter((p) => p && /^[A-Za-z0-9_-]{5,20}$/.test(p.code) && (p.path === "p" || p.path === "reel")),
          counts: (j && j.counts) || {},
        }))
        .catch(() => ({ posts: [], counts: {} })),
    };
  }
  return last.promise;
}

/** The newest posts + live counts. null until the first answer; a later empty answer keeps the old one. */
export function useInstagram() {
  const [data, setData] = useState(null);
  useEffect(() => {
    let on = true;
    const load = () => loadInstagram().then((d) => {
      if (on) setData((was) => (was && was.posts.length && !d.posts.length ? was : d));
    });
    const back = () => { if (document.visibilityState === "visible") load(); };
    load();
    document.addEventListener("visibilitychange", back);
    window.addEventListener("pageshow", back);
    return () => { on = false; document.removeEventListener("visibilitychange", back); window.removeEventListener("pageshow", back); };
  }, []);
  return data;
}

function PostEmbed({ code, path }) {
  const ref = useRef(null);
  const [height, setHeight] = useState(620);
  useEffect(() => {
    const onMessage = (e) => {
      let host = "";
      try { host = new URL(e.origin).hostname; } catch { return; }
      if (!/(^|\.)instagram\.com$/.test(host)) return;
      if (!ref.current || e.source !== ref.current.contentWindow) return;
      let d = e.data;
      if (typeof d === "string") { try { d = JSON.parse(d); } catch { return; } }
      const h = d && d.type === "MEASURE" && d.details && Number(d.details.height);
      if (h && h > 200 && h < 5000) setHeight(Math.ceil(h));
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);
  return (
    <iframe
      ref={ref}
      src={`https://www.instagram.com/${path}/${code}/embed/captioned/`}
      title="Aces post on Instagram"
      loading="lazy"
      scrolling="no"
      style={{ width: "100%", height, border: 0, borderRadius: 14, background: "#fff", display: "block" }}
    />
  );
}

export default function InstagramPosts({ handle = "acesbasketball", count = 6 }) {
  const data = useInstagram();
  const posts = data && data.posts;
  if (posts === null) return <div style={{ minHeight: 320 }} />;
  if (!posts.length) return <div style={{ maxWidth: 760, margin: "0 auto" }}><InstagramFeed handle={handle} /></div>;
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 320px), 1fr))", gap: 16, alignItems: "start" }}>
      {posts.slice(0, count).map((p) => (
        <div key={p.code} style={{ width: "100%", maxWidth: 540, margin: "0 auto" }}>
          <PostEmbed code={p.code} path={p.path} />
        </div>
      ))}
    </div>
  );
}
