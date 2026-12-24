// The recap draft step. api/box-email.js calls recapStep() at the end of its every minute run,
// AFTER its own work and inside a try/catch (it loads this file on demand), so nothing here can
// hold up or break the box score email.
//
// For a real game (not a scrimmage) whose box score email has gone out, it:
//   1. claims the game in the recaps doc (a conditional write, so two runs can't both draft),
//   2. builds the same box score the email used and turns it into plain facts,
//   3. has Claude write a headline and a few paragraphs (api/_recapwrite.js),
//   4. saves that as a DRAFT and emails Adam a link to read, change and post it (/recap.html).
// One game per run. A failed try waits 5, 15, then 60 minutes and stops after RECAP_TRIES.
// A game Adam has posted, thrown away or already changed is never redrafted. If the score
// changes after a Reopen and the draft is untouched, it is written again and marked Updated.
// Dormant until ANTHROPIC_API_KEY is set (see _recapwrite.js).
import { fsGet, fsGetMeta, fsPatchVerified, fsCreate } from './_firestore.js';
import { SITE_TAG } from './_site.js';
import { abDoc, abAll, attitudeFinals } from './_attitude.js';
import { boxFromBoard, oppNamesFrom } from './_boxmail.js';
import { loadAcesSchedule, siteUrl } from './_emailart.js';
import { sendMail, emailConfigured, ADMIN_EMAIL, dropNever } from './_email.js';
import { RECAPS_PATH, ID_RE, recapsOf, recapFacts, recapToken, recapOk } from './_recap.js';

export const RECAP_TRIES = 4;
export const DRAFTING_MS = 6 * 60e3;             // a claim this old without a result: that run died
const BACKOFF_MS = [5 * 60e3, 15 * 60e3, 60 * 60e3];
const BOX_MARKER = `scouting_meta/${SITE_TAG}_boxmail`;
const EMAIL_RE = /^[^@\s,;<>]+@[^@\s,;<>]+\.[a-z]{2,}$/i;
const versionOf = (g) => `${Number(g.finalAt)}:${Number(g.us) || 0}-${Number(g.them) || 0}`;   // same as box-email.js

export function recapRecipients(env = process.env, adminEmail = ADMIN_EMAIL) {
  const split = (v) => String(v || '').split(/[,;\s]+/).map((x) => x.trim().toLowerCase()).filter((x) => EMAIL_RE.test(x));
  return dropNever([...new Set(split(env.RECAP_EMAIL_TO || env.BOX_EMAIL_TO || adminEmail))], env);
}

const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** The email Adam gets: the draft itself and one button. */
export function recapEmail({ recap, link, updated = false }) {
  const score = `Lower Merion ${recap.us}, ${recap.opp} ${recap.them}`;
  const subject = `${updated ? 'Updated recap draft' : 'Recap draft'}: ${score}`;
  const html = `<!doctype html><html><body style="margin:0;background:#f4f1ee;font-family:Arial,Helvetica,sans-serif;color:#1c1014">
<div style="max-width:620px;margin:0 auto;padding:22px 16px">
  <div style="font-size:12px;letter-spacing:2px;text-transform:uppercase;color:#840036;font-weight:bold">${updated ? 'Updated recap draft' : 'Recap draft'} &middot; ${esc(score)}</div>
  <p style="font-size:14px;line-height:1.5;color:#5b4a50;margin:10px 0 18px">Written from the box score. Nothing is on the site yet. Read it, change anything you like, then post it.</p>
  <div style="background:#ffffff;border:1px solid #e4dcd8;border-radius:10px;padding:20px 20px 8px">
    <h1 style="font-size:22px;line-height:1.25;margin:0 0 14px;color:#1c1014">${esc(recap.headline)}</h1>
    ${recap.body.map((p) => `<p style="font-size:16px;line-height:1.6;margin:0 0 14px">${esc(p)}</p>`).join('\n    ')}
  </div>
  <div style="text-align:center;margin:22px 0 10px">
    <a href="${esc(link)}" style="display:inline-block;background:#840036;color:#ffffff;text-decoration:none;font-weight:bold;font-size:17px;padding:15px 30px;border-radius:8px">Edit and post</a>
  </div>
  <p style="font-size:12px;line-height:1.5;color:#8a7a80;text-align:center;margin:0">This link opens only this recap. Don't forward it.</p>
</div></body></html>`;
  const text = `${subject}\n\nWritten from the box score. Nothing is on the site yet.\n\n${recap.headline}\n\n${recap.body.join('\n\n')}\n\nEdit and post: ${link}\n`;
  return { subject, html, text };
}

const recapLink = (id) => `${siteUrl()}/recap.html?id=${encodeURIComponent(id)}&k=${recapToken(id)}`;
const realDeps = { fsGet, fsGetMeta, fsPatchVerified, fsCreate, abDoc, abAll, attitudeFinals, loadAcesSchedule, sendMail, emailConfigured };

/** Change one recap with a read, then a conditional write; up to 3 tries. fn(cur, all) -> the new recap, or null to leave it. */
export async function setRecap(d, id, fn) {
  for (let i = 0; i < 3; i++) {
    let meta;
    try { meta = await d.fsGetMeta(RECAPS_PATH); } catch (e) { continue; }
    const all = meta ? recapsOf(meta.doc) : {};
    const cur = all[id];
    const out = fn(cur, all);
    if (!out) return null;
    const next = { ...out, rev: (Number(cur && cur.rev) || 0) + 1 };   // every change gets a new revision
    const fields = { site: SITE_TAG, json: JSON.stringify({ ...all, [id]: next }), updated_at: new Date().toISOString() };
    const w = meta
      ? await d.fsPatchVerified(RECAPS_PATH, fields, 1, { ifUpdateTime: meta.updateTime })
      : await d.fsCreate('scouting_meta', fields, RECAPS_PATH.split('/')[1]).then((r) => ({ ok: !!(r && !r.error) }));
    if (w.ok) return next;
  }
  return null;
}

/**
 * games: the finalized games box-email is looking at (board game docs). at: now.
 * deps.writeRecap is the writer (tests hand one in; the real one is loaded on demand).
 * Returns a small summary for the log.
 */
export async function recapStep({ team, games, at, deps = {} }) {
  const d = { ...realDeps, ...deps };
  const now = at.getTime();
  const t0 = Date.now();   // the writer can take minutes: mail_at is when the draft is saved, on the run's clock
  const configured = deps.recapConfigured ? deps.recapConfigured() : !!process.env.ANTHROPIC_API_KEY;
  if (!configured) return { skipped: 'writer_not_configured' };
  const real = (games || []).filter((g) => g && g.status === 'final' && (g.type || 'game') === 'game' && ID_RE.test(String(g.id || '')) && Number(g.us) !== Number(g.them));
  if (!real.length) return { skipped: 'no_games' };
  let box, meta;
  try { [box, meta] = await Promise.all([d.fsGet(BOX_MARKER), d.fsGetMeta(RECAPS_PATH)]); } catch (e) { return { skipped: 'store_unreadable' }; }
  const sent = box && box.sent && typeof box.sent === 'object' ? box.sent : {};
  const all = meta ? recapsOf(meta.doc) : {};

  // A draft that was saved but whose email didn't go out: send the email again (up to 4 tries, 2 minutes apart).
  for (const g of real.slice().reverse()) {
    const cur = all[g.id];
    if (!cur || cur.state !== 'draft' || cur.emailed_at || cur.edited || !recapOk(cur) || Number(cur.mail_tries) >= 4 || now - (Number(cur.mail_at) || 0) < 2 * 60e3) continue;
    const to = recapRecipients();
    if (!d.emailConfigured() || !to.length) break;
    const claimed = await setRecap(d, g.id, (c2) => (c2 && c2.state === 'draft' && !c2.emailed_at && (Number(c2.mail_at) || 0) === (Number(cur.mail_at) || 0)
      ? { ...c2, mail_tries: (Number(c2.mail_tries) || 0) + 1, mail_at: now } : null));
    if (!claimed) return { game: g.id, skipped: 'mail_claim_lost' };
    const email = recapEmail({ recap: claimed, link: recapLink(g.id), updated: false });
    let delivered = 0;
    for (const addr of to) if (await d.sendMail({ to: addr, subject: email.subject, html: email.html, text: email.text })) delivered++;
    if (delivered) await setRecap(d, g.id, (c2) => (c2 && c2.state === 'draft' ? { ...c2, emailed_at: at.toISOString() } : null));
    return { game: g.id, emailed: delivered > 0, retry: true };
  }

  // the oldest game that needs a draft
  let game = null, tries = 0, prior = null;
  for (const g of real.slice().reverse()) {
    const key = versionOf(g), b = sent[g.id];
    if (!b || b.state !== 'sent' || b.key !== key) continue;             // its box score hasn't gone out yet
    const cur = all[g.id] && typeof all[g.id] === 'object' ? all[g.id] : null;
    const same = !!cur && cur.key === key;
    if (cur && (cur.state === 'posted' || cur.state === 'dropped')) continue;
    if (cur && cur.state === 'draft' && (same || cur.edited)) continue;
    if (cur && cur.state === 'drafting' && now - Number(cur.at) < DRAFTING_MS) continue;
    if (same && (cur.state === 'failed' || cur.state === 'drafting') && Number(cur.tries) >= RECAP_TRIES) continue;
    if (same && cur.state === 'failed' && now < Number(cur.next)) continue;
    game = g; prior = cur; tries = (same ? Number(cur.tries) || 0 : 0) + 1;
    break;
  }
  if (!game) return { skipped: 'nothing_to_draft' };

  const key = versionOf(game);
  const base = {
    id: game.id, date: String(game.date || '').slice(0, 10), opp: String(game.opponent || '').slice(0, 60),
    us: Number(game.us) || 0, them: Number(game.them) || 0, key,
    // a draft that was there before a Reopen stays readable while the new one is written
    headline: (prior && prior.headline) || '', body: (prior && Array.isArray(prior.body) && prior.body) || [],
  };
  const claim = { ...base, state: 'drafting', at: now, tries, rev: (Number(prior && prior.rev) || 0) + 1 };
  const fields = { site: SITE_TAG, json: JSON.stringify({ ...all, [game.id]: claim }), updated_at: at.toISOString() };
  const c = meta
    ? await d.fsPatchVerified(RECAPS_PATH, fields, 1, { ifUpdateTime: meta.updateTime })
    : await d.fsCreate('scouting_meta', fields, RECAPS_PATH.split('/')[1]).then((r) => ({ ok: !!(r && !r.error) }));
  if (!c.ok) return { game: game.id, skipped: 'claim_lost' };
  const mine = (cur) => !!cur && cur.state === 'drafting' && cur.at === now && cur.key === key;

  let draft = null, why = '';
  try {
    const players = await d.abAll(team, 'players').catch(async () => {
      const r = await d.abDoc(team, 'public/roster').catch(() => null);
      return r && r.players && typeof r.players === 'object' ? Object.entries(r.players).map(([id, p]) => ({ id, ...(p || {}) })) : [];
    });
    const [lineup, events, boxes, sched, finals] = await Promise.all([
      d.abAll(team, `games/${game.id}/lineup`), d.abAll(team, `games/${game.id}/events`),
      d.fsGet(`scouting_meta/${SITE_TAG}_boxscores`).then((x) => (x && typeof x.json === 'string' ? JSON.parse(x.json) : null)).catch(() => null),
      d.loadAcesSchedule().catch(() => ({ games: [], tournaments: [] })), d.attitudeFinals(team).catch(() => ({})),
    ]);
    const box = boxFromBoard({ game, lineup, events, players });
    // Without player names the recap would have no one in it: try again later instead.
    if (!(box.rows || []).some((r) => r && r.key !== 'team' && r.name && r.name !== 'Removed player')) throw new Error('no_player_names');
    const facts = recapFacts({ game, box, oppNames: oppNamesFrom(boxes, game.opponent), sched: (sched && sched.games) || [], tournaments: (sched && sched.tournaments) || [], finals: finals || {} });
    const examples = Object.values(all).filter((r) => r && r.state === 'posted' && recapOk(r)).sort((a, b) => (String(a.date) < String(b.date) ? 1 : -1)).slice(0, 2);
    const writeRecap = deps.writeRecap || (await import('./_recapwrite.js')).writeRecap;
    draft = await writeRecap({ facts, examples });
    if (!recapOk(draft)) { draft = null; why = 'writer_wrong_shape'; }
  } catch (e) { why = String((e && e.message) || e).slice(0, 140); }

  if (!draft) {
    const failed = { ...claim, state: 'failed', err: why || 'unknown', next: now + BACKOFF_MS[Math.min(tries, BACKOFF_MS.length) - 1] };
    await setRecap(d, game.id, (cur) => (mine(cur) ? failed : null));
    if (tries >= RECAP_TRIES) console.error('recap gave up', JSON.stringify({ game: game.id, err: failed.err }));
    return { game: game.id, error: failed.err, tries };
  }

  const updated = !!(prior && prior.headline);
  const saved = await setRecap(d, game.id, (cur) => (mine(cur)
    ? { ...base, state: 'draft', headline: draft.headline, body: draft.body, model: draft.model || '', drafted_at: at.toISOString(), tries, edited: false, mail_at: now + (Date.now() - t0), mail_tries: 0 }
    : null));
  if (!saved) return { game: game.id, skipped: 'lost_after_writing' };

  const to = recapRecipients();
  let delivered = 0;
  if (d.emailConfigured() && to.length) {
    const email = recapEmail({ recap: saved, link: recapLink(game.id), updated });
    for (const addr of to) if (await d.sendMail({ to: addr, subject: email.subject, html: email.html, text: email.text })) delivered++;
  }
  await setRecap(d, game.id, (cur) => (cur && cur.state === 'draft' && cur.key === key
    ? (delivered ? { ...cur, emailed_at: at.toISOString() } : { ...cur, mail_tries: 1 }) : null));
  return { game: game.id, drafted: true, updated, delivered };
}
