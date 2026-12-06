// The live @acesbasketball Instagram feed (Adam, 12/5/26: "can't you just put the IG feed in there?",
// for his game preview and recap posts). Instagram's own profile embed: the profile header plus the
// newest posts, kept current by Instagram, so a new post shows on the site with nothing to edit here.
// Taps open the post on Instagram. The frame sizes itself from Instagram's MEASURE message.
import { useEffect, useRef, useState } from "react";

export default function InstagramFeed({ handle = "acesbasketball", minHeight = 420 }) {
  const ref = useRef(null);
  const [height, setHeight] = useState(minHeight);
  useEffect(() => {
    const onMessage = (e) => {
      let host = "";
      try { host = new URL(e.origin).hostname; } catch { return; }
      if (!/(^|\.)instagram\.com$/.test(host)) return;
      if (!ref.current || e.source !== ref.current.contentWindow) return;
      let d = e.data;
      if (typeof d === "string") { try { d = JSON.parse(d); } catch { return; } }
      const h = d && d.type === "MEASURE" && d.details && Number(d.details.height);
      if (h && h > 120 && h < 4000) setHeight(Math.ceil(h));
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);
  return (
    <iframe
      ref={ref}
      src={`https://www.instagram.com/${handle}/embed/`}
      title={`@${handle} on Instagram`}
      loading="lazy"
      scrolling="no"
      style={{ width: "100%", height, border: 0, borderRadius: 14, background: "#fff", display: "block" }}
    />
  );
}
