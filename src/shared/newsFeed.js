// The News list: the stories written into the site (news in shared/index.jsx) plus the game
// recaps Adam has posted from his recap draft emails (/api/news, see api/_recap.js).
import { useEffect, useState } from "react";
import { news } from "./index.jsx";
import { mergeNews } from "./newsMerge.js";

let cache = null, pending = null;
function loadPosted() {
  if (cache) return Promise.resolve(cache);
  if (!pending) {
    pending = fetch("/api/news", { cache: "no-cache" })
      .then((r) => (r.ok ? r.json() : { posts: [] }))
      .then((j) => { cache = Array.isArray(j && j.posts) ? j.posts : []; return cache; })
      .catch(() => { pending = null; return []; });
  }
  return pending;
}

/** The merged list; starts with the built in stories and adds posted recaps when they arrive. */
export function useNews() {
  const [posted, setPosted] = useState(cache || []);
  useEffect(() => {
    let live = true;
    loadPosted().then((p) => { if (live) setPosted(p); });
    return () => { live = false; };
  }, []);
  return mergeNews(news, posted);
}
