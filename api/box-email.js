// Vercel Serverless Function: /api/box-email   (cron every minute in season, see vercel.json)
// The box score, emailed to Adam as soon as a game is finalized on the Attitude Board (Adam, 12/11/26:
// "can you email me the box score immediately after the game is finalized").
//
// How: every minute this asks the board for games finalized in the last day (the server reads the board
// as a viewer, see api/_attitude.js). A game nobody has touched for SETTLE_MS (by the server's clock: the
// later of its Finalize and its last write) and that hasn't been sent in this version gets its box score
// built with the board's own math (api/_boxmail.js) and emailed. The short wait lets plays from a phone
// that had no signal at the buzzer land first. A version is the Finalize time plus the score, so a
// Reopen and Finalize again, or late plays that move the score, send the corrected box once more,
// marked Updated. Real games and scrimmages; not practices. Only the Aces team.
//
// Who gets it (Adam, 12/23/26: the postgame email "to all coaches"): Adam (BOX_EMAIL_TO, else the same
// address the scouting email uses) and the coaches (BOX_EMAIL_ALSO, else the scouting email's coaches:
// SCOUT_EMAIL_ALSO, GAMEDAY_EMAIL_ALSO, COLLEGE_EMAIL_ALSO; BOX_EMAIL_ALSO=none turns the coaches off).
// The coaches are sent a game ONCE PER SCORE, and only a real game from today or yesterday (staffGame):
//  - an old game reopened to fix a stat, or a test game with a few taps, is Adam's only;
//  - a Reopen and End game that leaves the score alone is Adam's only (the staff has that box);
//  - when a run died holding a game, the run that takes it over sends to Adam only: the staff may
//    already have it, and one missed copy is better than the same email to six coaches twice.
// The score the staff was sent is kept on the marker (staffScore), written BEFORE the sends for the same
// reason. Test sends and the Hudl check are Adam only. Nobody in MAIL_NEVER is ever sent any of it.
// Addresses live only in Vercel env (this repo is public).
//
// Sent marker: scouting_meta/<site>_boxmail { sent: { <gameId>: { key, state, at, tries, next, sentKey } } }
// in the site's own Firestore. A run claims a game (state pending) with a precondition before sending, so
// two runs can't both send; a pending claim older than PENDING_MS (the run died) is retried. A failed
// send backs off (1, 2, 5, 15, 30 minutes) and gives up after MAX_TRIES; every marker write is
// conditional, never a blind overwrite of the other games' entries.
//
// Auth: Vercel cron sends `Authorization: Bearer <CRON_SECRET>`. An admin (x-admin-key) may call
// GET ?preview=1 (&game=<board game id>, else the newest final) to see the email without sending, or
// ?send=1&game=<id> to send it to Adam only. Neither marks the game as sent.
// A one-off cron entry can say ?test=<board game id>&on=<today YYYY-MM-DD, Eastern> to send that game's
// email to Adam right away with [TEST] on the subject (honored only on that date; never marks it sent).
import { sendMail, emailConfigured, ADMIN_EMAIL, dropNever, neverSet } from './_email.js';
import { keyGate } from './_staffauth.js';
import { fsGet, fsGetMeta, fsPatchVerified, fsCreate } from './_firestore.js';
import { SITE_TAG } from './_site.js';
import { abConfigured, abDoc, abAll, abFinalizedSince, ACES_AB_TEAM } from './_attitude.js';
import { boxFromBoard, attFromBoard, tenPackFromBoard, buildBoxEmail, oppNamesFrom, oppKey, boardOppNames } from './_boxmail.js';
import { siteUrl } from './_emailart.js';
import { easternParts } from './_college.js';
import { hudlStep, MAIL_PATH as HUDL_MAIL_PATH } from './_hudlcheck.js';

export const SETTLE_MS = 60e3;            // wait a minute after the game's last write for late plays
export const LOOK_MS = 24 * 3600e3;       // late plays can land for a day after Finalize (board rules)
export const PENDING_MS = 6 * 60e3;       // a claim this old without a result: that run died, try again.
                                          // Longer than the function's 300 s limit (the recap step runs in it),
                                          // so a slow run that is still alive is never taken over and sent twice.
export const MAX_TRIES = 5;
const BACKOFF_MS = [60e3, 120e3, 300e3, 900e3, 1800e3];
const MARKER = `scouting_meta/${SITE_TAG}_boxmail`;
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const EMAIL_RE = /^[^@\s,;<>]+@[^@\s,;<>]+\.[a-z]{2,}$/i;

const splitList = (v) => String(v || '').split(/[,;\s]+/).map((x) => x.trim().toLowerCase()).filter((x) => EMAIL_RE.test(x));
/** Adam only: test sends, the Hudl check, and a re-send of a box whose score didn't change. */
export function boxRecipients(env = process.env, adminEmail = ADMIN_EMAIL) {
  return dropNever([...new Set(splitList(env.BOX_EMAIL_TO || env.SCOUT_EMAIL_TO || env.GAMEDAY_EMAIL_TO || env.COLLEGE_EMAIL_TO || adminEmail))], env);
}
/** The postgame email: Adam first, then the coaches, no repeats. BOX_EMAIL_ALSO=none (or off) means no coaches. */
export function postgameRecipients(env = process.env, adminEmail = ADMIN_EMAIL) {
  const own = String(env.BOX_EMAIL_ALSO || '').trim();
  const coaches = /^(none|off|no)$/i.test(own) ? [] : splitList(own || env.SCOUT_EMAIL_ALSO || env.GAMEDAY_EMAIL_ALSO || env.COLLEGE_EMAIL_ALSO);
  return dropNever([...new Set(boxRecipients(env, adminEmail).concat(coaches))], env);
}
export const STAFF_MIN_POINTS = 30;
/** Is this a game to send the coaches: played today or yesterday (Eastern), and really played (the two
 *  teams scored 30 between them, so a test game with a few taps never reaches the staff). */
export function staffGame(game, at) {
  const today = easternParts(at).date;
  const yest = new Date(Date.parse(today + 'T12:00:00Z') - 86400e3).toISOString().slice(0, 10);
  const d = String((game && game.date) || '');
  if (d !== today && d !== yest) return false;
  return (Number(game.us) || 0) + (Number(game.them) || 0) >= STAFF_MIN_POINTS;
}
/** The score part of a version ("<finalAt>:<us>-<them>"). */
export const scoreOf = (key) => String(key || '').split(':')[1] || '';
function ctEq(a, b) {
  a = String(a || ''); b = String(b || '');
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
const isCron = (req) => { const c = process.env.CRON_SECRET || ''; return !!c && ctEq(req.headers['authorization'] || '', `Bearer ${c}`); };
const isAdmin = (req) => keyGate(req, req.headers['x-admin-key'], [process.env.ADMIN_PASSWORD]);

/** Is this board game ready to send? (final, a game or scrimmage, quiet long enough, recent enough) */
export function ready(g, nowMs) {
  if (!g || g.status !== 'final' || !ID_RE.test(String(g.id || ''))) return false;
  if (g.type === 'practice') return false;
  const f = Number(g.finalAt);
  if (!Number.isFinite(f) || f <= 0) return false;
  if (nowMs - f > LOOK_MS) return false;
  const lastWrite = Math.max(f, Number(g._ut) || 0);       // server time of the game doc's last write
  return nowMs - lastWrite >= SETTLE_MS;
}
/** The version of a finalized game: its Finalize plus the score. */
export const versionOf = (g) => `${Number(g.finalAt)}:${Number(g.us) || 0}-${Number(g.them) || 0}`;

// Create the marker doc only if it isn't there yet (two first runs can't both claim).
async function fsCreateMarker(fields) {
  const r = await fsCreate('scouting_meta', fields, MARKER.split('/')[1]);
  return { ok: !!(r && !r.error) };
}
async function fsCreateHudlMarker(fields) {
  const r = await fsCreate('scouting_meta', fields, HUDL_MAIL_PATH.split('/')[1]);
  return { ok: !!(r && !r.error) };
}
// The board's own pictures (api/_abart/index.js). Loaded only when an email is being built, and inside
// the try in buildFor: the drawing library is a native add-on, and if it ever fails to load the box score
// must still go out (as the tables).
async function gamePicturesReal(args) { return (await import('./_abart/index.js')).gamePictures(args); }
const realDeps = { abDoc, abAll, abFinalizedSince, fsGet, fsGetMeta, fsPatchVerified, fsCreateMarker, fsCreateHudlMarker, sendMail, emailConfigured, tenPack: tenPackFromBoard, pictures: gamePicturesReal };
const PIC_MAX_BYTES = 6e6;   // all the pictures of one email together (they are about 0.7 MB)
const PIC_MS = 30e3;         // the picture step gets this long (it takes about a second), then the email goes as the tables

/** Change one game's entry with a read, then a conditional write; up to 3 tries. fn(cur) -> new entry, or null to leave it. */
async function setEntry(d, gid, fn) {
  for (let i = 0; i < 3; i++) {
    let meta;
    try { meta = await d.fsGetMeta(MARKER); } catch (e) { continue; }
    if (!meta) return false;
    const map = (meta.doc && meta.doc.sent && typeof meta.doc.sent === 'object') ? meta.doc.sent : {};
    const next = fn(map[gid]);
    if (!next) return false;
    const r = await d.fsPatchVerified(MARKER, { site: SITE_TAG, sent: { ...map, [gid]: next } }, 1, { ifUpdateTime: meta.updateTime });
    if (r.ok) return true;
  }
  return false;
}

/** Read one game and everything its box score needs, and build the email. */
async function buildFor(team, game, d, updated) {
  // names only: if the board ever stops letting the server read players, fall back to the family roster
  const players = await d.abAll(team, 'players').catch(async () => {
    const r = await d.abDoc(team, 'public/roster').catch(() => null);
    return r && r.players && typeof r.players === 'object' ? Object.entries(r.players).map(([id, p]) => ({ id, ...(p || {}) })) : [];
  });
  const [lineup, events, teamDoc, boxes, oppDoc] = await Promise.all([
    d.abAll(team, `games/${game.id}/lineup`), d.abAll(team, `games/${game.id}/events`), d.abDoc(team, ''),
    d.fsGet(`scouting_meta/${SITE_TAG}_boxscores`).then((x) => (x && typeof x.json === 'string' ? JSON.parse(x.json) : null)).catch(() => null),
    // the roster the board itself shows for this opponent (typed by a manager, or loaded by the Hudl pull)
    d.abDoc(team, `opponents/${oppKey(game.opponent)}`).catch(() => null),
  ]);
  const box = boxFromBoard({ game, lineup, events, players });
  const att = attFromBoard({ game, events, players, team: teamDoc || {} });
  // the 10 Pack is an extra: if it can't be worked out the box score still goes
  let pack = null;
  try { pack = d.tenPack({ game, lineup, events, team: teamDoc || {}, box }); } catch (e) { console.error('box-email 10 pack', String((e && e.message) || e).slice(0, 160)); }
  // their names: the board's own roster first (the pictures then match what the board shows), our film
  // names for any number the board has none for
  const fromBoard = boardOppNames(oppDoc);
  const oppNames = { ...oppNamesFrom(boxes, game.opponent), ...fromBoard };
  const oppCount = { board: Object.keys(fromBoard).length, all: Object.keys(oppNames).length };
  const args = { team: teamDoc || {}, game, box, att, oppNames, updated, site: siteUrl() };
  // The board's pictures: an extra, like the 10 Pack. Whatever goes wrong, the email goes as the tables.
  let attachments = [], pics = [];
  let clock = null;
  try {
    const late = new Promise((_, no) => { clock = setTimeout(() => no(new Error('the pictures took too long')), d.picMs || PIC_MS); });
    const made = (await Promise.race([d.pictures({ team: teamDoc || {}, players, game, lineup, events, oppNames }), late])) || [];
    const ok = made.filter((x) => x && Buffer.isBuffer(x.jpeg) && x.jpeg.length > 1000 && /^[a-z0-9-]{1,30}$/.test(String(x.key || '')));
    if (ok.length && ok.reduce((n, x) => n + x.jpeg.length, 0) <= PIC_MAX_BYTES) {
      pics = ok.map((x) => ({ cid: 'pic-' + x.key, label: x.label }));
      attachments = ok.map((x) => ({ content: x.jpeg.toString('base64'), filename: x.key + '.jpg', type: 'image/jpeg', disposition: 'inline', content_id: 'pic-' + x.key }));
    }
  } catch (e) { console.error('box-email pictures', String((e && e.message) || e).slice(0, 200)); pics = []; attachments = []; }
  finally { clearTimeout(clock); }
  // the tables email: what goes when there are no pictures, and what is tried next if the mail service
  // turns the picture email down for everyone
  let plain = null;
  try { plain = { ...buildBoxEmail({ ...args, pack }), attachments: [], pictures: 0 }; } catch (e) {
    console.error('box-email 10 pack section', String((e && e.message) || e).slice(0, 160));
    try { plain = { ...buildBoxEmail(args), attachments: [], pictures: 0 }; } catch (e2) { if (!pics.length) throw e2; }   // the box score without the 10 Pack rather than no email
  }
  if (pics.length) {
    try { return { ...buildBoxEmail({ ...args, pack, pics }), attachments, pictures: pics.length, plain, oppCount }; } catch (e) { console.error('box-email picture email', String((e && e.message) || e).slice(0, 160)); }
  }
  if (!plain) throw new Error('no email could be built');
  return { ...plain, oppCount };
}

// The recap draft for the News page (api/_recapstep.js), after the box score work is done. It is
// loaded on demand and wrapped: whatever happens in it, the box score email is already out.
async function recapAfter(team, games, at, deps) {
  try {
    const step = deps.recapStep || (await import('./_recapstep.js')).recapStep;
    const r = await step({ team, games, at, deps: deps.recapDeps || {} });
    if (r && !r.skipped) console.log('recap', JSON.stringify(r));
    return r && !r.skipped ? r : null;
  } catch (e) {
    console.error('recap step', String((e && e.message) || e).slice(0, 200));
    return null;
  }
}

// The Hudl check email (api/_hudlcheck.js, 12/23/26): when the Hudl pull on Adam's Mac has found
// differences between Hudl's box score and ours, he gets one email per game. Looked at once every
// 10 minutes; wrapped, so whatever happens in it the box score work above is untouched.
async function hudlAfter(at, d, deps) {
  try {
    const r = await (deps.hudlStep || hudlStep)({ at, force: deps.hudlForce === true,
      deps: { fsGet: d.fsGet, fsGetMeta: d.fsGetMeta, fsPatchVerified: d.fsPatchVerified, fsCreateMarker: d.fsCreateHudlMarker, sendMail: d.sendMail, emailConfigured: d.emailConfigured, recipients: boxRecipients, site: siteUrl } });
    if (r && r.sent) console.log('hudl-check', JSON.stringify(r));
    return r && r.sent ? r : null;
  } catch (e) {
    console.error('hudl check step', String((e && e.message) || e).slice(0, 200));
    return null;
  }
}

export default function handler(req, res) { return run(req, res, new Date()); }

export async function run(req, res, at, deps = {}) {
  const d = { ...realDeps, ...deps };
  res.setHeader('Cache-Control', 'no-store');
  const cron = isCron(req);
  const admin = !cron && await isAdmin(req);
  if (!cron && !admin) return res.status(401).json({ error: 'unauthorized' });
  if (!(deps.abConfigured || abConfigured)()) return res.status(200).json({ ok: true, sent: false, skipped: 'board_not_configured' });
  const team = ACES_AB_TEAM, now = at.getTime(), q = req.query || {};
  const testRun = cron && !!q.test;
  if (testRun && (String(q.on || '') !== easternParts(at).date || !ID_RE.test(String(q.test)))) return res.status(200).json({ ok: true, sent: false, skipped: 'test_is_another_day' });

  if (admin || testRun) {
    const preview = admin && String(q.preview || '') === '1', send = testRun || String(q.send || '') === '1';
    if (testRun) q.game = String(q.test);
    if (!preview && !send) return res.status(400).json({ error: 'say preview=1 or send=1' });
    let game = null;
    if (q.game) {
      if (!ID_RE.test(String(q.game))) return res.status(400).json({ error: 'bad_game' });
      game = await d.abDoc(team, `games/${q.game}`);
    } else {
      game = (await d.abFinalizedSince(team, now - 30 * 86400e3))[0] || null;
    }
    if (!game || game.status !== 'final') return res.status(404).json({ error: 'no_final_game' });
    const email = await buildFor(team, game, d, false);
    if (preview) {
      // a preview has no attachments to point at: the pictures go into the page itself
      const html = email.attachments.reduce((h, a) => h.split('cid:' + a.content_id).join('data:' + a.type + ';base64,' + a.content), email.html);
      return res.status(200).json({ ok: true, preview: true, game: game.id, pictures: email.pictures, subject: email.subject, html, text: email.text });
    }
    const to = boxRecipients();
    if (!d.emailConfigured() || !to.length) return res.status(200).json({ ok: true, sent: false, skipped: 'email_not_configured' });
    let delivered = 0;
    for (const addr of to) if (await d.sendMail({ to: addr, subject: '[TEST] ' + email.subject, html: email.html, text: email.text, attachments: email.attachments })) delivered++;
    console.log('box-email test', JSON.stringify({ game: game.id, delivered, of: to.length, pictures: email.pictures, opp_names: email.oppCount, staff_list: postgameRecipients().length, never: neverSet().size }));
    return res.status(delivered ? 200 : 502).json(delivered ? { ok: true, sent: true, test: true, game: game.id, delivered } : { error: 'send_failed' });
  }

  // cron: anything finalized in the last day whose current version hasn't gone out
  const games = (await d.abFinalizedSince(team, now - LOOK_MS)).filter((g) => ready(g, now));
  if (!games.length) { const hudl = await hudlAfter(at, d, deps); return res.status(200).json({ ok: true, sent: 0, ...(hudl ? { hudl } : {}) }); }
  const toMe = boxRecipients(), toStaff = postgameRecipients();
  if (!d.emailConfigured() || !toMe.length) return res.status(200).json({ ok: true, sent: 0, skipped: 'email_not_configured' });
  let sent = 0;
  const out = [];
  for (const game of games.slice().reverse()) {          // oldest first
    const key = versionOf(game);
    let meta;
    try { meta = await d.fsGetMeta(MARKER); } catch (e) { out.push({ game: game.id, skipped: 'marker_unreadable' }); continue; }
    const map = (meta && meta.doc && meta.doc.sent && typeof meta.doc.sent === 'object') ? meta.doc.sent : {};
    const e0 = map[game.id] && typeof map[game.id] === 'object' ? map[game.id] : null;
    const same = !!e0 && e0.key === key;
    if (same && e0.state === 'sent') continue;
    if (same && e0.state === 'pending' && now - Number(e0.at) < PENDING_MS) continue;          // another run is on it
    if (same && e0.state === 'failed' && (Number(e0.tries) >= MAX_TRIES || now < Number(e0.next))) continue;
    if (same && e0.state === 'pending' && Number(e0.tries) >= MAX_TRIES) continue;
    const tries = (same ? Number(e0.tries) || 0 : 0) + 1;
    const sentKey = (e0 && e0.sentKey) || '';
    const updated = !!sentKey && sentKey !== key;
    // The coaches: once per score, a real game from today or yesterday, and never from a run that is
    // taking over a claim another run died holding (that run may have reached them already).
    const score = scoreOf(key), staffHad = (e0 && typeof e0.staffScore === 'string' && e0.staffScore) || '';
    const takeover = same && e0.state === 'pending';
    const forStaff = staffGame(game, at) && !takeover && staffHad !== score;
    const to = forStaff ? toStaff : toMe;
    // claim first, conditionally: only the run whose write lands sends. The claim already says the staff
    // is being sent this score, so no later run sends it to them again whatever happens to this one.
    const entry = { key, state: 'pending', at: now, tries, next: 0, sentKey, staffScore: forStaff ? score : staffHad };
    const claim = meta
      ? await d.fsPatchVerified(MARKER, { site: SITE_TAG, sent: { ...map, [game.id]: entry } }, 1, { ifUpdateTime: meta.updateTime })
      : await d.fsCreateMarker({ site: SITE_TAG, sent: { [game.id]: entry } });
    if (!claim.ok) { out.push({ game: game.id, skipped: 'claim_lost' }); continue; }
    let email = null, why = '';
    try { email = await buildFor(team, game, d, updated); } catch (e) { why = String((e && e.message) || e).slice(0, 120); }
    let delivered = 0, pictures = email ? email.pictures : 0;
    if (email) {
      const pass = async (em) => {
        const missed = []; let n = 0;
        const mail = (addr) => d.sendMail({ to: addr, subject: em.subject, html: em.html, text: em.text, attachments: em.attachments });
        for (const addr of to) { if (await mail(addr)) n++; else missed.push(addr); }
        // one more try for an address the mail service turned down while others went through (a retry of
        // the whole game would send those others a second copy)
        if (n) for (const addr of missed) if (await mail(addr)) n++;
        return n;
      };
      delivered = await pass(email);
      // nobody got the picture email: the tables, right now, rather than the same refusal five times over
      if (!delivered && email.pictures && email.plain) {
        console.error('box-email pictures refused', JSON.stringify({ game: game.id }));
        delivered = await pass(email.plain); pictures = 0;
      }
    }
    const done = delivered
      ? { ...entry, state: 'sent', sentKey: key }
      // nobody got it: the staff is still owed this score on the next try
      : { ...entry, state: 'failed', staffScore: staffHad, next: now + BACKOFF_MS[Math.min(tries, BACKOFF_MS.length) - 1], err: email ? 'send_failed' : 'build_failed: ' + why };
    const saved = await setEntry(d, game.id, (cur) => (cur && cur.key === key && cur.at === now ? done : null));
    if (!saved) console.error('box-email marker', JSON.stringify({ game: game.id, wanted: done.state }));
    if (!delivered) {
      if (tries >= MAX_TRIES) console.error('box-email gave up', JSON.stringify({ game: game.id, err: done.err }));
      out.push({ game: game.id, error: done.err, tries });
      continue;
    }
    sent++;
    if (delivered < to.length) console.error('box-email short', JSON.stringify({ game: game.id, delivered, of: to.length }));
    out.push({ game: game.id, opp: String(game.opponent || '').slice(0, 40), updated, staff: forStaff, pictures, opp_names: email ? email.oppCount : null, delivered, of: to.length });
  }
  console.log('box-email', JSON.stringify({ at: at.toISOString(), candidates: games.length, sent, never: neverSet().size, out }));
  // the Hudl step first: it takes a moment, the recap can take minutes (and the function has a time limit)
  const hudl = await hudlAfter(at, d, deps);
  const recap = await recapAfter(team, games, at, deps);
  return res.status(200).json({ ok: true, sent, out, ...(recap ? { recap } : {}), ...(hudl ? { hudl } : {}) });
}
