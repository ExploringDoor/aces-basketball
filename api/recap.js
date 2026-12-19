// Vercel Serverless Function: /api/recap   (the recap draft page, /recap.html, talks to this)
// Read one recap draft, change its words, post it to News, take it down, or throw it away.
//
// Who may: whoever holds the link from the "Recap draft" email. The link carries the game id and
// a code made from it with the site's secret (recapToken in api/_recap.js); it opens that one
// recap and nothing else. Wrong codes are counted per network and locked out after RECAP_MISS_LIMIT.
//
//   POST { id, k, action, headline?, body? }         action: read | save | post | unpost | drop | restore
//   (GET ?id=&k= also reads; the page uses POST so the code is never part of an address it requests)
//        save   keep the words as a draft            post     put it on the News page
//        unpost take it off News (back to a draft)   drop     throw the draft away
//        restore bring a thrown away draft back
// Every write is conditional on the copy it read, so a change never lands on top of another one.
import { fbAdminConfigured, fsGetMeta, fsPatchVerified, fsCreate } from './_firestore.js';
import { hit, peek } from './_ratelimit.js';
import { missKey } from './_staffauth.js';
import { ID_RE, RECAPS_PATH, recapsOf, tokenOk, cleanRecap, recapOk } from './_recap.js';
import { setRecap } from './_recapstep.js';

export const RECAP_MISS_LIMIT = 20;
export const RECAP_MISS_WINDOW = 15 * 60000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const json = (res, code, body) => { res.statusCode = code; res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store'); res.end(JSON.stringify(body)); };
const view = (r) => ({
  id: r.id, date: r.date || '', opp: r.opp || '', us: r.us, them: r.them, state: r.state,
  headline: r.headline || '', body: Array.isArray(r.body) ? r.body : [],
  drafted_at: r.drafted_at || '', posted_at: r.posted_at || '', edited: !!r.edited, rev: Number(r.rev) || 0,
});
const READABLE = new Set(['draft', 'posted', 'dropped']);
// A recap being written again (or whose rewrite failed) still has the earlier words: show those as a draft.
const asSeen = (r) => (r && READABLE.has(r.state) ? r : r && (r.state === 'drafting' || r.state === 'failed') && recapOk(r) ? { ...r, state: 'draft', edited: r.state === 'failed' ? true : !!r.edited } : null);

export default async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'POST') return json(res, 405, { error: 'method' });
  if (!fbAdminConfigured()) return json(res, 503, { error: 'not_configured' });
  const src = req.method === 'GET' ? (req.query || {}) : (req.body && typeof req.body === 'object' ? req.body : {});
  const id = String(src.id || ''), k = String(src.k || '');
  if (!ID_RE.test(id) || !k) return json(res, 401, { error: 'bad_link' });
  // The right code always gets in (it can't be guessed, so a lockout would only let someone on the
  // same Wi-Fi lock the coach out). Wrong codes are counted and slowed down.
  if (!tokenOk(id, k)) {
    const who = missKey(req) || 'local';
    const before = await peek('recapmiss-ip', who, RECAP_MISS_LIMIT, RECAP_MISS_WINDOW).catch(() => null);
    if (before && before.over) return json(res, 429, { error: 'too_many_tries' });
    await hit('recapmiss-ip', who, RECAP_MISS_LIMIT, RECAP_MISS_WINDOW).catch(() => null);
    await sleep(400);
    return json(res, 401, { error: 'bad_link' });
  }

  if (req.method === 'GET') {
    let meta;
    try { meta = await fsGetMeta(RECAPS_PATH); } catch { return json(res, 502, { error: 'unavailable' }); }
    const raw = meta ? recapsOf(meta.doc)[id] : null;
    const r = asSeen(raw);
    if (!r) return json(res, 404, { error: raw && (raw.state === 'drafting' || raw.state === 'failed') ? 'not_written_yet' : 'no_recap' });
    return json(res, 200, { recap: view(r) });
  }

  const action = String(src.action || '');
  if (action === 'read') {
    let meta;
    try { meta = await fsGetMeta(RECAPS_PATH); } catch { return json(res, 502, { error: 'unavailable' }); }
    const raw = meta ? recapsOf(meta.doc)[id] : null;
    const r = asSeen(raw);
    if (!r) return json(res, 404, { error: raw && (raw.state === 'drafting' || raw.state === 'failed') ? 'not_written_yet' : 'no_recap' });
    return json(res, 200, { recap: view(r) });
  }
  if (!['save', 'post', 'unpost', 'drop', 'restore'].includes(action)) return json(res, 400, { error: 'bad_action' });
  const words = action === 'save' || action === 'post' ? cleanRecap({ headline: src.headline, body: src.body }) : null;
  if (words && !recapOk(words)) return json(res, 400, { error: 'too_short' });
  const now = new Date().toISOString();
  let refused = '';
  const d = { fsGetMeta, fsPatchVerified, fsCreate };
  let next;
  try {
    next = await setRecap(d, id, (curIn) => {
      let cur = curIn;
      if (cur && cur.state === 'drafting') { refused = 'being_rewritten'; return null; }
      const seen = asSeen(cur);
      if (!seen) { refused = 'no_recap'; return null; }
      // the page sends the revision it showed; anything newer since then (a rewrite, another phone) wins
      if (src.rev != null && Number(src.rev) !== (Number(cur.rev) || 0)) { refused = 'changed'; return null; }
      cur = seen;
      if (action === 'save') {
        const changed = words.headline !== cur.headline || JSON.stringify(words.body) !== JSON.stringify(cur.body);
        return { ...cur, ...words, edited: cur.edited || changed, edited_at: changed ? now : cur.edited_at || '' };
      }
      if (action === 'post') {
        const changed = words.headline !== cur.headline || JSON.stringify(words.body) !== JSON.stringify(cur.body);
        return { ...cur, ...words, state: 'posted', posted_at: cur.posted_at || now, edited: cur.edited || changed, edited_at: changed ? now : cur.edited_at || '' };
      }
      if (action === 'unpost') { if (cur.state !== 'posted') { refused = 'not_posted'; return null; } return { ...cur, state: 'draft', posted_at: '' }; }
      if (action === 'drop') { if (cur.state === 'posted') { refused = 'take_it_down_first'; return null; } return { ...cur, state: 'dropped' }; }
      if (cur.state !== 'dropped') { refused = 'not_dropped'; return null; }
      return { ...cur, state: 'draft' };
    });
  } catch { return json(res, 502, { error: 'unavailable' }); }
  if (!next) return json(res, refused ? 409 : 502, { error: refused || 'save_failed' });
  return json(res, 200, { ok: true, recap: view(next) });
}
