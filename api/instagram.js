// Vercel Serverless Function: /api/instagram
// The newest @acesbasketball posts, so the site can show each one in Instagram's own full post
// embed: the whole picture (not a square crop) and the whole caption. Adam, 12/5/26: "the pics are
// cut off, anyway to make them not cut off and also show full captions?"
//
// Instagram's public profile embed page (the same one the old grid showed) lists the newest posts;
// this reads their short codes from it. No login, no token, no Instagram account change. If
// Instagram ever stops answering, the response is { posts: [] } and the page falls back to the
// profile grid (src/shared/InstagramFeed.jsx).
//
// GET -> { posts: [{ code, path }], counts: { posts, followers }, at }   path is "p" or "reel"
// Cache: a visitor never sees a list more than about 15 minutes old. (Until 12/16/26 the first visitor
// after a quiet spell got the old saved list, up to a day old; Adam: "why doesn't the IG page update".)
const HANDLE = 'acesbasketball';
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15';
const FRESH_MS = 4 * 60e3;           // ask Instagram at most every 4 minutes per server
const MAX_POSTS = 12;

/** The posts listed on a profile embed page, newest first. */
export function parseProfileEmbed(html) {
  const t = String(html || '').replace(/\\"/g, '"');
  const out = [];
  const seen = new Set();
  const re = /"__typename":"(Graph\w+)","id":"\d+","shortcode":"([A-Za-z0-9_-]{5,20})","is_video":(true|false)/g;
  let m;
  while ((m = re.exec(t)) && out.length < MAX_POSTS) {
    const code = m[2];
    if (seen.has(code)) continue;
    seen.add(code);
    out.push({ code, path: m[3] === 'true' || m[1] === 'GraphVideo' ? 'reel' : 'p' });
  }
  return out;
}

/** The account's live post and follower counts from the same page, or null for one it does not give. */
export function parseCounts(html) {
  const t = String(html || '').replace(/\\"/g, '"');
  const num = (re) => { const m = re.exec(t); return m ? Number(m[1]) : null; };
  return {
    posts: num(/"posts_count":(\d+)/) ?? num(/"edge_owner_to_timeline_media":\{"count":(\d+)/),
    followers: num(/"followers_count":(\d+)/) ?? num(/"edge_followed_by":\{"count":(\d+)/),
  };
}

const CACHE_OK = 'public, s-maxage=300, stale-while-revalidate=300';

let memo = null;   // { at, posts, counts }

export default async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'method_not_allowed' });
  try {
    if (!memo || Date.now() - memo.at > FRESH_MS) {
      const r = await fetch(`https://www.instagram.com/${HANDLE}/embed/`, {
        headers: { 'User-Agent': UA, 'Accept-Language': 'en-US,en;q=0.9', Accept: 'text/html' },
        signal: AbortSignal.timeout(6000),
      });
      if (!r.ok) throw new Error('ig_' + r.status);
      const html = await r.text();
      const posts = parseProfileEmbed(html);
      if (!posts.length) throw new Error('ig_no_posts');
      memo = { at: Date.now(), posts, counts: parseCounts(html) };
    }
    res.setHeader('Cache-Control', CACHE_OK);
    return res.status(200).json({ posts: memo.posts, counts: memo.counts, at: memo.at });
  } catch (e) {
    if (memo) {   // keep showing the last good list
      res.setHeader('Cache-Control', 'public, s-maxage=120');
      return res.status(200).json({ posts: memo.posts, counts: memo.counts, at: memo.at, stale: true });
    }
    res.setHeader('Cache-Control', 'public, s-maxage=120');
    return res.status(200).json({ posts: [], error: 'unavailable' });
  }
}

export function _resetForTests() { memo = null; }
