// Shared by the Central League emails (api/gameday-email.js, api/cl-finals.js): team logos ride
// inside the email as inline pictures, and the Aces' own schedule fills in the Aces' game.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { inlineLogos } from './_gameday.js';

export const siteUrl = () => String(process.env.SITE_URL || 'https://www.aceshoops.com').replace(/\/+$/, '');

// The logo files for the inline pictures: the copies bundled with the function (vercel.json
// includeFiles), else the ones the site serves. A logo that can't be read stays a web link.
export async function logoAttachments(slugs, site) {
  const out = [];
  for (const slug of slugs) {
    let buf = null;
    try { buf = readFileSync(join(process.cwd(), 'public', 'email-logos', `${slug}.png`)); } catch (e) {
      try { const r = await fetch(`${site}/email-logos/${slug}.png`); if (r.ok) buf = Buffer.from(await r.arrayBuffer()); } catch (e2) { /* stays a link */ }
    }
    if (buf && buf.length) out.push({ content: buf.toString('base64'), filename: `${slug}.png`, type: 'image/png', disposition: 'inline', content_id: `logo-${slug}` });
  }
  return out;
}

// The email's html with every logo it could attach as a cid: picture (the rest go back to web links).
export async function attachLogos(html, site, attach = logoAttachments) {
  const { html: inlined, slugs } = inlineLogos(html, site);
  const attachments = await attach(slugs, site);
  const have = new Set(attachments.map((a) => a.content_id));
  return {
    html: inlined.replace(/cid:logo-([a-z0-9-]+)/g, (m, slug) => (have.has(`logo-${slug}`) ? m : `${site}/email-logos/${slug}.png`)),
    attachments,
  };
}

/** The whole published schedule: { games, tournaments } (each empty when it can't be read). */
export async function loadAcesSchedule() {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 6000);
  try {
    const r = await fetch(`${siteUrl()}/aces-games.json`, { headers: { accept: 'application/json' }, signal: ctl.signal });
    if (!r.ok) return { games: [], tournaments: [] };
    const j = await r.json();
    return { games: Array.isArray(j && j.games) ? j.games : [], tournaments: Array.isArray(j && j.tournaments) ? j.tournaments : [] };
  } catch (e) { return { games: [], tournaments: [] }; } finally { clearTimeout(t); }
}

// The Aces' own schedule as the site publishes it (built from the Schedule page at deploy). Its
// time and gym win over the league feed for the Aces' game. Missing or slow: the feed alone.
export async function loadAcesGames() {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 6000);
  try {
    const r = await fetch(`${siteUrl()}/aces-games.json`, { headers: { accept: 'application/json' }, signal: ctl.signal });
    if (!r.ok) return [];
    const j = await r.json();
    return Array.isArray(j && j.games) ? j.games : [];
  } catch (e) { return []; } finally { clearTimeout(t); }
}
