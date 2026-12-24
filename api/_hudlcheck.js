// Hudl's box score against ours (Adam, 12/23/26, pick 7 of the coach upgrade list: "After Hudl tags a
// game, the board compares it with our box score and emails you only the differences").
//
// The comparing happens on Adam's Mac right after each Hudl pull (hudl-scout/2026-27/hudl_check.py,
// which uses this site's own box score code for our side) and lands in Firestore:
//   scouting_meta/<site>_hudlcheck   { site, updated_at, json }   json = { pulled, games: { <YYYY-MM-DD>: row } }
// This file cleans that for the coach page (Game night, a finished game) and sends Adam ONE email per
// game when something differs, again only when what differs has changed, and a short "now matches"
// note when an earlier difference is gone. Nothing here changes the board or Hudl.
//
// Sent marker: scouting_meta/<site>_hudlmail { site, sent: { <date>: { v, state, at, tries, n, toldN, seen } } }.
// A run claims a game with a precondition before sending, so two runs can't both send. The email is
// built BEFORE the claim, so nothing can fail between claiming and sending but the send itself. A
// claim that is still pending long after (that run died right around the send) is marked "unsure"
// and NOT sent again: one missed email is better than the same one twice, and the page still shows it.
// `seen` remembers the last few versions that went out, so differences that flip A, B, A send A once.
import { SITE_TAG } from './_site.js';

export const CHECK_PATH = `scouting_meta/${SITE_TAG}_hudlcheck`;
export const MAIL_PATH = `scouting_meta/${SITE_TAG}_hudlmail`;
export const HUDL_EVERY_MIN = 10;         // the every-minute cron looks once every 10 minutes
export const HUDL_PENDING_MS = 6 * 60e3;  // a claim this old without a result: that run died
export const HUDL_MAX_TRIES = 4;
const YMD = /^\d{4}-\d{2}-\d{2}$/;
const clip = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);
const val = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : clip(v, 12));
const arr = (v, n) => (Array.isArray(v) ? v.slice(0, n) : []);
const diffsOf = (list) => arr(list, 12).map((x) => ({ stat: clip(x && x.stat, 20), ours: val(x && x.ours), hudl: val(x && x.hudl) })).filter((x) => x.stat);

/** One game's check, trimmed to what the page and the email use. null when it isn't a row. */
export function cleanRow(r) {
  if (!r || typeof r !== 'object' || !YMD.test(String(r.date || ''))) return null;
  const players = arr(r.players, 30).map((p) => ({ num: clip(p && p.num, 3), name: clip(p && p.name, 40), diffs: diffsOf(p && p.diffs) })).filter((p) => p.diffs.length);
  const scoring = arr(r.scoring, 12).map((s) => ({ q: Math.max(1, Math.min(9, Number(s && s.q) || 1)), score: clip(s && s.score, 9), ours: clip(s && s.ours, 60), hudl: clip(s && s.hudl, 60), film: clip(s && s.film, 9) })).filter((s) => s.ours || s.hudl);
  return { date: r.date, opp: clip(r.opp, 60), game: clip(r.game, 64), final: clip(r.final, 9), hudlFinal: clip(r.hudlFinal, 9), full: r.full === true, players, team: diffsOf(r.team), scoring,
    more: Math.max(0, Math.min(999, Number(r.more) || 0)), n: players.reduce((a, p) => a + p.diffs.length, 0), email: r.email === true, v: clip(r.v, 32) };
}
/** The stored doc -> { pulled, games: { date: row } }. A missing or broken doc is an empty check. */
export function checkOf(doc) {
  let j = null;
  try { j = doc && typeof doc.json === 'string' && doc.json.length < 950000 ? JSON.parse(doc.json) : null; } catch { j = null; }
  const games = {};
  if (j && j.games && typeof j.games === 'object') for (const [d, r] of Object.entries(j.games).slice(0, 80)) { const row = cleanRow({ ...r, date: d }); if (row) games[d] = row; }
  return { pulled: clip(j && j.pulled, 40), games };
}

const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const qName = (q) => (q <= 4 ? ['1st', '2nd', '3rd', '4th'][q - 1] + ' quarter' : q === 5 ? 'Overtime' : `Overtime ${q - 4}`);
const longDate = (iso) => { const d = new Date(`${iso}T12:00:00Z`); return Number.isNaN(d.getTime()) ? String(iso || '') : d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }); };
const SCORING = new Set(['Points', 'Field goals', 'Threes', 'Free throws']);
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

/** One sentence for a basket the two box scores disagree on. */
export function hintLine(s) {
  const where = `${qName(s.q)}, score ${s.score}`;
  if (s.ours && s.hudl) return `${where}: we have ${s.ours}. Hudl has ${s.hudl}.${s.film ? ` Film time ${s.film}.` : ''}`;
  if (s.ours) return `${where}: we have ${s.ours}. Hudl has nothing there.`;
  return `${where}: Hudl has ${s.hudl}. We have nothing there.${s.film ? ` Film time ${s.film}.` : ''}`;
}

/** { subject, html, text } for one game's differences. matches = an earlier difference is gone now. */
export function buildHudlEmail(row, { site = 'https://www.aceshoops.com', updated = false, matches = false } = {}) {
  const M = '#6e1423', G = '#c9a44a';
  const opp = row.opp || 'Opponent';
  const scoringPlayers = row.players.map((p) => ({ ...p, diffs: p.diffs.filter((d) => SCORING.has(d.stat)) })).filter((p) => p.diffs.length);
  const otherPlayers = row.players.map((p) => ({ ...p, diffs: p.diffs.filter((d) => !SCORING.has(d.stat)) })).filter((p) => p.diffs.length);
  const nScore = scoringPlayers.reduce((a, p) => a + p.diffs.length, 0), nOther = otherPlayers.reduce((a, p) => a + p.diffs.length, 0);
  const what = nScore ? `${plural(nScore, 'scoring difference')}${nOther ? ` and ${nOther} other${nOther === 1 ? '' : 's'}` : ''}`
    : nOther ? plural(nOther, 'difference')
    : `${plural(row.scoring.length + row.more, 'basket')} credited differently`;       // same totals, a different order or scorer
  const subject = matches ? `Hudl check: ${opp} now matches our box score` : `${updated ? 'Updated Hudl check' : 'Hudl check'}: ${opp}, ${what}`;
  const h2 = (t) => `<tr><td style="padding:20px 18px 8px"><div style="font:700 12px Arial,Helvetica,sans-serif;letter-spacing:2px;text-transform:uppercase;color:${M};border-bottom:2px solid ${G};padding-bottom:5px">${esc(t)}</div></td></tr>`;
  const block = (inner) => `<tr><td style="padding:0 18px">${inner}</td></tr>`;
  const p = (t, extra = '') => `<p style="font:15px/1.5 Arial,Helvetica,sans-serif;color:#111;margin:8px 0;${extra}">${t}</p>`;
  const th = (t, al = 'center') => `<th style="font:700 10px Arial,Helvetica,sans-serif;letter-spacing:.5px;text-transform:uppercase;color:#666;text-align:${al};padding:6px 4px;border-bottom:1px solid #999">${t}</th>`;
  const td = (t, al = 'center', extra = '') => `<td style="font:14px Arial,Helvetica,sans-serif;color:#111;text-align:${al};padding:6px 4px;border-bottom:1px solid #e5e5e5;${extra}">${t}</td>`;
  const table = (players) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr>${th('Player', 'left')}${th('Stat', 'left')}${th('Ours')}${th('Hudl')}</tr>${players.map((pl) => pl.diffs.map((d, i) =>
    `<tr>${td(i ? '' : `<b style="color:${M}">${esc(pl.num)}</b> ${esc(pl.name)}`, 'left')}${td(esc(d.stat), 'left')}${td(`<b>${esc(d.ours)}</b>`)}${td(esc(d.hudl))}</tr>`).join('')).join('')}</table>`;
  const textTable = (players) => players.map((pl) => `#${pl.num} ${pl.name}: ${pl.diffs.map((d) => `${d.stat} ours ${d.ours}, Hudl ${d.hudl}`).join('; ')}`);
  let inner = '', text = [];
  if (matches) {
    inner = block(p(`Hudl's box score for ${esc(opp)} (${esc(longDate(row.date))}) now matches ours on every player.`));
    text = [`Hudl's box score for ${opp} (${longDate(row.date)}) now matches ours on every player.`];
  } else {
    inner += block(p(`Hudl finished tagging the ${esc(opp)} game (${esc(longDate(row.date))}, Aces ${esc(row.final.replace('-', ', ' + opp + ' '))}). Here is everything that differs from our box score. Nothing was changed on the board or on Hudl.`));
    text.push(`Hudl finished tagging the ${opp} game (${longDate(row.date)}, Aces ${row.final.replace('-', ', ' + opp + ' ')}). Here is everything that differs from our box score. Nothing was changed on the board or on Hudl.`, '');
    if (row.scoring.length || scoringPlayers.length) {
      inner += h2('Scoring');
      if (row.scoring.length) inner += block(row.scoring.map((s) => p(esc(hintLine(s)))).join('') + (row.more ? p(`And ${row.more} more baskets in a different order or to a different player.`, 'color:#555') : ''));
      if (scoringPlayers.length) inner += block(table(scoringPlayers));
      text.push('SCORING', ...row.scoring.map(hintLine), ...textTable(scoringPlayers), '');
    }
    if (otherPlayers.length) { inner += h2('Other stats') + block(table(otherPlayers)); text.push('OTHER STATS', ...textTable(otherPlayers), ''); }
    if (row.team.length) {
      inner += h2('Team totals') + block(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr>${th('Stat', 'left')}${th('Ours')}${th('Hudl')}</tr>${row.team.map((d) => `<tr>${td(esc(d.stat), 'left')}${td(`<b>${esc(d.ours)}</b>`)}${td(esc(d.hudl))}</tr>`).join('')}</table>`);
      text.push('TEAM TOTALS', ...row.team.map((d) => `${d.stat}: ours ${d.ours}, Hudl ${d.hudl}`), '');
    }
    inner += block(p(`If Hudl is right about one, tell me which and I'll fix it on the board. This is also on the Scouting board under Game night: pick the game, then Hudl check.`, 'color:#555;font-size:13px;margin-top:16px'));
    text.push(`This is also on the Scouting board under Game night: ${site}/scouting`);
  }
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head><body style="margin:0;background:#ececec"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#ececec"><tr><td align="center" style="padding:14px 8px">
<table role="presentation" width="640" cellpadding="0" cellspacing="0" style="width:100%;max-width:640px;background:#ffffff;border-radius:10px;overflow:hidden">
<tr><td style="background:${M};padding:20px 18px;border-bottom:5px solid ${G}">
<div style="font:700 12px Arial,Helvetica,sans-serif;letter-spacing:3px;text-transform:uppercase;color:${G}">${matches ? 'Hudl check' : updated ? 'Updated Hudl check' : 'Hudl check'}</div>
<div style="font:700 24px Arial,Helvetica,sans-serif;color:#ffffff;margin-top:6px">Aces vs ${esc(opp)}</div>
<div style="font:14px Arial,Helvetica,sans-serif;color:#e8d9dd;margin-top:4px">${esc(longDate(row.date))} · our box score against Hudl's</div></td></tr>
<tr><td style="padding-top:8px"></td></tr>${inner}
<tr><td style="padding:22px 18px 20px"><div style="font:12px Arial,Helvetica,sans-serif;color:#888">Sent to you only. Lower Merion Aces coaches' tools.</div></td></tr>
</table></td></tr></table></body></html>`;
  return { subject, html, text: text.join('\n') };
}

/**
 * The cron step: email what is new. deps: fsGet, fsGetMeta, fsPatchVerified, fsCreateMarker, sendMail,
 * emailConfigured, recipients(). -> { sent, out } (never throws past its caller's try).
 */
export async function hudlStep({ at, deps, force = false, max = 3 }) {
  const d = deps, now = at.getTime();
  if (!force && at.getUTCMinutes() % HUDL_EVERY_MIN !== 0) return { skipped: 'not_this_minute' };
  const check = checkOf(await d.fsGet(CHECK_PATH));
  const rows = Object.values(check.games).filter((r) => r.email && r.full && r.v).sort((a, b) => (a.date < b.date ? -1 : 1));
  if (!rows.length) return { sent: 0, out: [] };
  const to = d.recipients();
  if (!d.emailConfigured() || !to.length) return { sent: 0, skipped: 'email_not_configured' };
  // the marker is read once; every write below is conditional on the copy this run holds
  let meta = await d.fsGetMeta(MAIL_PATH);
  let map = meta && meta.doc && meta.doc.sent && typeof meta.doc.sent === 'object' ? { ...meta.doc.sent } : {};
  let ut = meta ? meta.updateTime : '';
  const reread = async () => {
    try { meta = await d.fsGetMeta(MAIL_PATH); } catch { return false; }
    if (!meta) return false;
    map = meta.doc && meta.doc.sent && typeof meta.doc.sent === 'object' ? { ...meta.doc.sent } : {};
    ut = meta.updateTime;
    return true;
  };
  // write one game's entry; true only when it landed on the copy we hold
  const put = async (date, entry) => {
    const next = { ...map, [date]: entry };
    const r = ut ? await d.fsPatchVerified(MAIL_PATH, { site: SITE_TAG, sent: next }, 1, { ifUpdateTime: ut }) : await d.fsCreateMarker({ site: SITE_TAG, sent: next });
    if (!r || !r.ok) return false;
    map = next;
    const fresh = r.data && typeof r.data.updateTime === 'string' ? r.data.updateTime : '';
    if (fresh) ut = fresh; else await reread();
    return true;
  };
  let sent = 0;
  const out = [];
  for (const row of rows) {
    if (sent >= max) break;
    const e0 = map[row.date] && typeof map[row.date] === 'object' ? map[row.date] : null;
    const seen = e0 && Array.isArray(e0.seen) ? e0.seen.filter((x) => typeof x === 'string').slice(-8) : [];
    const same = !!e0 && e0.v === row.v;
    if (same && (e0.state === 'sent' || e0.state === 'unsure')) continue;
    if (seen.includes(row.v)) continue;                      // these exact differences already went out once
    if (same && e0.state === 'pending') {
      if (now - Number(e0.at) < HUDL_PENDING_MS) continue;   // another run is on it
      // That run died around the send. It may have gone out: don't send again.
      console.error('hudl-check unsure', JSON.stringify({ date: row.date, v: row.v }));
      await put(row.date, { ...e0, state: 'unsure' });
      out.push({ date: row.date, skipped: 'unsure' });
      continue;
    }
    if (same && Number(e0.tries) >= HUDL_MAX_TRIES) continue;
    const differs = row.n > 0 || row.scoring.length > 0;
    const toldBefore = !!e0 && Number(e0.toldN) > 0;         // an email about differences went out for this game
    if (!differs && !toldBefore) continue;                   // a clean game nobody was told about: nothing to say
    let email;
    try { email = buildHudlEmail(row, { site: d.site ? d.site() : undefined, updated: toldBefore && differs, matches: !differs }); }
    catch (e) { console.error('hudl-check build', String((e && e.message) || e).slice(0, 160)); out.push({ date: row.date, skipped: 'build_failed' }); continue; }
    const tries = (same ? Number(e0.tries) || 0 : 0) + 1;
    const entry = { v: row.v, state: 'pending', at: now, tries, n: row.n, toldN: e0 ? Number(e0.toldN) || 0 : 0, seen };
    if (!(await put(row.date, entry))) { out.push({ date: row.date, skipped: 'claim_lost' }); await reread(); continue; }
    let delivered = 0;
    for (const addr of to) { try { if (await d.sendMail({ to: addr, subject: email.subject, html: email.html, text: email.text })) delivered++; } catch { /* counted as not delivered */ } }
    const done = delivered ? { ...entry, state: 'sent', toldN: differs ? row.n + row.scoring.length : 0, seen: seen.concat(row.v).slice(-8) } : { ...entry, state: 'failed' };
    // Record the result. If the write doesn't land, read the marker again and retry while the claim is
    // still ours. If it never lands, the claim stays pending and later becomes "unsure": never a resend.
    let saved = false;
    for (let i = 0; i < 4 && !saved; i++) {
      try { saved = await put(row.date, done); } catch { saved = false; }
      if (!saved) { if (!(await reread())) continue; const cur = map[row.date]; if (!cur || cur.at !== now || cur.v !== row.v) break; }
    }
    if (!saved) console.error('hudl-check marker', JSON.stringify({ date: row.date, wanted: done.state }));
    if (delivered) sent++;
    out.push({ date: row.date, opp: row.opp, n: row.n, delivered, matches: !differs });
  }
  return { sent, out };
}
