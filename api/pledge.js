// Vercel Serverless Function — /api/pledge   (public, same-origin)
// The supporter-facing side of the Free Throw Fundraiser. No admin auth.
//
//   GET  /api/pledge              → full fundraiser snapshot (org/team/player goals + raised + recent)
//   GET  /api/pledge?info=<id>    → a SAFE summary of one PLEDGE for the after-event pay page
//   GET  /api/pledge?pay=<id>     → mint a FRESH hosted checkout for an invoiced pledge and 302 to it
//   POST /api/pledge              → a ONE-TIME donation (kind:flat) is paid now: returns {url} to a
//                                    hosted checkout. A per-made-throw PLEDGE (kind:per_shot) is just
//                                    recorded (no charge) and billed after the event via a pay-link.
//
// Donations roll up: a gift to a player counts toward that player, their team, and the org.
// The per-shot charge is always recomputed server-side from the stored pledge × admin-entered makes.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SITE_TAG, STATEMENT_SUFFIX } from './_site.js';
import { fbConfigured, fbAdminConfigured, fsGet, fsCreate, fsQuery, fsQueryStrict, fsPatch, fsPatchVerified } from './_firestore.js';
import { SHOOTATHON, LIMITS, intOrNull, normalizePledge, pledgeDescription, computePledgeCents, coverFeeCents } from './_shootathon.js';
import { sendMail, buildPledgeEmail, emailConfigured } from './_email.js';
import { clientIp, emailKey, firstBlocked, HOUR, DAY } from './_ratelimit.js';
import { verifyPayment, finalizeDonationPaid } from './_finalize.js';

const PROVIDER = (process.env.PAYMENT_PROVIDER || '').toLowerCase();
function stripeReady() { return !!process.env.STRIPE_SECRET_KEY; }
function squareReady() { return !!(process.env.SQUARE_ACCESS_TOKEN && process.env.SQUARE_LOCATION_ID); }
function providerReady() {
  if (PROVIDER === 'stripe') return stripeReady();
  if (PROVIDER === 'square') return squareReady();
  return false;
}
function baseUrl(req) {
  if (process.env.SITE_URL) return String(process.env.SITE_URL).replace(/\/+$/, '');
  const proto = (req.headers['x-forwarded-proto'] || 'https').split(',')[0];
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  return `${proto}://${host}`;
}
function safeId(id) { return /^[A-Za-z0-9_-]{1,128}$/.test(String(id || '')); }
function redirect(res, url) { res.statusCode = 302; res.setHeader('Location', url); res.setHeader('Cache-Control', 'no-store'); return res.end(); }

async function loadEvent() { return (await fsGet(`shootathon/${SHOOTATHON.eventId}`)) || null; }
function findTeam(event, slug) { return ((event && event.teams) || []).find((t) => t.slug === slug) || null; }
function findPlayer(event, slug) { return ((event && event.players) || []).find((p) => p.slug === slug) || null; }
function makesFor(event, slug) { const p = findPlayer(event, slug); return p ? (p.makes || 0) : 0; }
export function targetName(event, type, slug) {
  if (type === 'team') { const t = findTeam(event, slug); return t ? t.name : 'a team'; }
  if (type === 'player') { const p = findPlayer(event, slug); return p ? p.name : 'a player'; }
  return 'the whole program';
}
function firstNameLastInitial(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'A supporter';
  const first = parts[0].slice(0, 24);   // the wall shows a first name, never one endless run of text
  return parts.length === 1 ? first : `${first} ${parts[parts.length - 1][0].toUpperCase()}.`;
}
// Normalize legacy records (player_slug) onto the target_type/target_slug model used everywhere now.
export function targetOf(p) {
  if (p.target_type) return { type: p.target_type, slug: p.target_slug || '' };
  if (p.player_slug && p.player_slug !== 'general') return { type: 'player', slug: p.player_slug };
  return { type: 'org', slug: '' };
}

// ── Hosted checkout for a donation (mints at call-time; supports either provider) ──
// A pay link tapped a second time used to leave the first Stripe checkout open for 24 hours, so a
// donor with two tabs could pay twice (audit 12/3). Before making a new checkout, look at the old
// one: already paid -> 'paid' (record it, no new checkout); still open -> expire it. Best effort:
// anything unreadable -> 'unknown' and the caller carries on as before.
export async function settlePreviousCheckout(sessionId) {
  if (!sessionId || !process.env.STRIPE_SECRET_KEY) return 'none';
  const hdr = { Authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}` };
  try {
    const r = await fetch(`https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(sessionId)}`, { headers: hdr });
    const d = await r.json();
    if (!r.ok) return 'unknown';
    if (d.payment_status === 'paid') return 'paid';
    if (d.status === 'open') {
      const x = await fetch(`https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(sessionId)}/expire`, { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/x-www-form-urlencoded' }, hdr) });
      return x.ok ? 'expired' : 'unknown';
    }
    return 'closed';
  } catch (e) { return 'unknown'; }
}

async function createDonationCheckout({ pledgeId, amountCents, label, donorEmail, base }) {
  const name = ('Free Throw Fundraiser donation' + (label ? ' — ' + label : '')).slice(0, 240);
  if (PROVIDER === 'square') {
    const ENV = (process.env.SQUARE_ENVIRONMENT || 'sandbox').toLowerCase();
    const API = ENV === 'production' ? 'https://connect.squareup.com' : 'https://connect.squareupsandbox.com';
    const r = await fetch(`${API}/v2/online-checkout/payment-links`, {
      method: 'POST',
      headers: { 'Square-Version': '2024-10-17', Authorization: `Bearer ${process.env.SQUARE_ACCESS_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        idempotency_key: ('don_' + pledgeId + '_' + Date.now()).slice(0, 45),
        quick_pay: { name, price_money: { amount: amountCents, currency: 'USD' }, location_id: process.env.SQUARE_LOCATION_ID },
        checkout_options: { redirect_url: `${base}/donate-success.html?pledge=${pledgeId}`, ask_for_shipping_address: false },
        pre_populated_data: { buyer_email: donorEmail },
      }),
    });
    const d = await r.json();
    const link = d && d.payment_link;
    if (!r.ok || !link || !link.url) throw new Error('square: ' + ((d.errors && d.errors[0] && (d.errors[0].detail || d.errors[0].code)) || ('http ' + r.status)));
    return { url: link.url, patch: { square_link_id: link.id || '', square_order_id: link.order_id || '', payment_provider: 'square', site: SITE_TAG } };
  }
  const params = new URLSearchParams();
  params.set('mode', 'payment');
  params.set('success_url', `${base}/donate-success.html?pledge=${pledgeId}`);
  params.set('cancel_url', `${base}/donate.html`);
  params.set('customer_email', donorEmail);
  params.set('client_reference_id', pledgeId);
  params.set('metadata[kind]', 'donation');
  params.set('metadata[pledge_id]', pledgeId);
  params.set('metadata[site]', SITE_TAG);
  params.set('payment_intent_data[metadata][site]', SITE_TAG);
  params.set('payment_intent_data[metadata][kind]', 'donation');
  params.set('payment_intent_data[metadata][pledge_id]', pledgeId);
  params.set('payment_intent_data[statement_descriptor_suffix]', STATEMENT_SUFFIX);
  params.set('line_items[0][quantity]', '1');
  params.set('line_items[0][price_data][currency]', 'usd');
  params.set('line_items[0][price_data][unit_amount]', String(amountCents));
  params.set('line_items[0][price_data][product_data][name]', name);
  const r = await fetch('https://api.stripe.com/v1/checkout/sessions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params.toString(),
  });
  const d = await r.json();
  if (!r.ok || !d.url) throw new Error('stripe: ' + ((d.error && d.error.message) || ('http ' + r.status)));
  return { url: d.url, patch: { stripe_session_id: d.id, stripe_payment_intent: d.payment_intent || '', payment_provider: 'stripe', site: SITE_TAG } };
}

const estMakesOf = (event) => { const n = intOrNull(event && event.est_makes); return n != null && n > 0 && n <= LIMITS.maxMakes ? n : SHOOTATHON.estMakes; };

// ── Build the public snapshot with rolled-up raised totals ─────────────────
export function buildSnapshot(event, pledges) {
  const teams = (event.teams || []).map((t) => ({ slug: t.slug, name: t.name, goal_cents: t.goal_cents || 0, raised_cents: 0, per_make_cents: 0, est_cents: 0, est_capped: false }));
  const teamBySlug = {}; teams.forEach((t) => { teamBySlug[t.slug] = t; });
  const players = (event.players || []).map((p) => ({ slug: p.slug, name: p.name, team: p.team || '', blurb: p.blurb || '', goal_cents: p.goal_cents || 0, raised_cents: 0, per_make_cents: 0, est_cents: 0, est_capped: false, makes: p.makes || 0 }));
  const playerBySlug = {}; players.forEach((p) => { playerBySlug[p.slug] = p; });
  // direct: gifts made to the whole program itself, not through a team or a player (the "Entire program"
  // box under Teams, Adam 11/30)
  let orgRaised = 0, supporters = 0, directRaised = 0, directGifts = 0, orgPerMake = 0, orgEst = 0, orgCapped = false;
  // what the per throw pledges come to if every player makes estMakes of 100: the real billing math
  // (caps and limits), so it is what donors would actually be charged at that number (Adam, 12/4)
  const estMakes = estMakesOf(event);
  const recent = [];
  for (const p of pledges) {
    if (p.status === 'canceled' || p.status === 'refunded' || p.status === 'removed') continue;
    // A one time gift whose card checkout was never finished isn't a gift: keep it off the supporter
    // list and count (audit 12/3: 6 closed checkouts showed as supporters, 4 of them twice).
    if (p.kind === 'flat' && p.status !== 'paid') continue;
    supporters++;
    const tg = targetOf(p);
    const paid = p.status === 'paid';
    // The thermometer reflects the DONATION value (net of any fee the donor chose to cover —
    // that extra just offsets Stripe, it isn't a bigger gift to the cause).
    const amt = paid ? Math.max(0, (p.amount_paid_cents || p.amount_cents || 0) - (p.fee_cents || 0)) : 0;
    // Per made free throw pledges aren't money yet (billed after the event), so they never touch the
    // thermometer. Until their pay links go out they show as "Plus $X pledged per made free throw"
    // on the player, their team and the program (Adam, 12/3).
    // After the event (Adam, 12/12): a player whose made throws are saved is counted at HIS real number,
    // not 66, and a pledge whose pay link is out but not paid yet keeps counting at its billed gift
    // (fee left out, like the thermometer), so totals never dip between Send pay links and payment.
    if (p.kind === 'per_shot' && (p.status === 'pledged' || p.status === 'invoiced') && tg.type === 'player') {
      const per = Math.min(Math.max(0, intOrNull(p.per_shot_cents) || 0), LIMITS.maxPerShotCents);
      const pl = playerBySlug[tg.slug];
      const real = pl && pl.makes > 0 ? pl.makes : 0;
      const n = real || estMakes;
      const est = p.status === 'invoiced'
        ? Math.max(0, (p.amount_cents || 0) - (p.fee_cents || 0))
        : computePledgeCents(p, n);
      // a donor's cap cut it short of per x makes: the page says "(capped)" so a small number doesn't look wrong
      const capped = per > 0 && est < per * n;
      if (per > 0 && pl) {
        pl.per_make_cents += per; pl.est_cents += est; orgPerMake += per; orgEst += est;
        if (capped) { pl.est_capped = true; orgCapped = true; }
        const tm = teamBySlug[pl.team]; if (tm) { tm.per_make_cents += per; tm.est_cents += est; if (capped) tm.est_capped = true; }
      }
    }
    if (amt > 0) {
      orgRaised += amt;
      if (tg.type === 'player') {
        const pl = playerBySlug[tg.slug]; if (pl) { pl.raised_cents += amt; const tm = teamBySlug[pl.team]; if (tm) tm.raised_cents += amt; }
      } else if (tg.type === 'team') {
        const tm = teamBySlug[tg.slug]; if (tm) tm.raised_cents += amt;
      } else if (tg.type === 'org') {
        directRaised += amt; directGifts++;
      }
    }
    recent.push({
      name: p.anonymous ? 'Anonymous' : firstNameLastInitial(p.donor_name),
      message: p.anonymous ? '' : (p.message || ''),
      backs: targetName(event, tg.type, tg.slug),
      target_type: tg.type, target_slug: tg.slug,
      kind: p.kind, paid,
      created: p.created || '',
    });
  }
  recent.sort((a, b) => String(b.created).localeCompare(String(a.created)));
  return {
    org: { goal_cents: event.org_goal_cents || 0, raised_cents: orgRaised, per_make_cents: orgPerMake, est_cents: orgEst, est_capped: orgCapped, direct_cents: directRaised, direct_gifts: directGifts },
    est_makes: estMakes,
    // made throws have been saved for at least one player: the page words the estimate as real makes
    scored: players.some((pl) => pl.makes > 0),
    teams, players,
    supporter_count: supporters,
    recent: recent.slice(0, 250),   // the whole list opens from the supporter count
  };
}

/** The public thermometer numbers, reused by the newsletter (api/newsletter.js).
 *  null while the event is closed, so the newsletter leaves the section out. */
export async function fundraiserSnapshot() {
  const event = await loadEvent();
  if (!event || !event.open) return null;
  let pledges;
  try { pledges = await fsQueryStrict('pledges', 'event_id', 'EQUAL', SHOOTATHON.eventId); } catch (e) { return null; }
  const snap = buildSnapshot(event, pledges);
  const makes = (event.players || []).reduce((n, p) => n + (parseInt(p.makes, 10) || 0), 0);
  return { title: event.title || SHOOTATHON.title, goal_cents: snap.org.goal_cents, raised_cents: snap.org.raised_cents, makes, supporter_count: snap.supporter_count };
}

// ── GET ────────────────────────────────────────────────────────────────────
// Last good public snapshot seen by this warm server instance (fallback when Firestore can't be read).
let LAST_GOOD = null;
// Last resort when Firestore can't be read and this instance has nothing: the totals as of 12/8 4:58 PM
// (no donor names), so the page shows the fundraiser instead of "One moment". Marked stale.
let FALLBACK = null;
try { FALLBACK = JSON.parse(readFileSync(join(process.cwd(), 'api', '_pledge_fallback.json'), 'utf8')); } catch (e) { FALLBACK = null; }
export function _resetSnapshotCache() { LAST_GOOD = null; }   // tests: each test starts with a fresh server

async function handleGet(req, res) {
  const q = req.query || {};
  // Database login not set up on this deployment yet: say "coming soon" instead of crashing.
  if (!(fbConfigured() && fbAdminConfigured())) {
    res.setHeader('Cache-Control', 'no-store');
    if (q.pay) return redirect(res, `${baseUrl(req)}/donate.html?e=unavailable`);
    return res.status(200).json({ open: false, ready: false, title: SHOOTATHON.title });
  }

  if (q.pay) {
    const id = String(q.pay);
    const base = baseUrl(req);
    if (!safeId(id)) return redirect(res, `${base}/donate.html?e=badlink`);
    if (!providerReady()) return redirect(res, `${base}/donate.html?e=unavailable`);
    let pledge;
    try { pledge = await fsGet(`pledges/${id}`); } catch (e) { return redirect(res, `${base}/donate.html?e=payfail`); }
    if (!pledge) return redirect(res, `${base}/donate.html?e=notfound`);
    if (pledge.status === 'paid') return redirect(res, `${base}/donate-success.html?pledge=${id}&already=1`);
    if (pledge.status !== 'invoiced') return redirect(res, `${base}/donate.html?e=notready`);
    const amount = pledge.amount_cents || 0;
    if (amount <= 0) return redirect(res, `${base}/donate.html?e=notready`);
    try {
      if (PROVIDER !== 'square' && pledge.stripe_session_id) {
        const prev = await settlePreviousCheckout(pledge.stripe_session_id);
        if (prev === 'paid') {
          // They already paid on the earlier checkout; the webhook may just be a moment behind.
          try { const v = await verifyPayment(pledge); if (v.paid) await finalizeDonationPaid(id, pledge, v.patch); } catch (e) { /* the webhook will record it */ }
          return redirect(res, `${base}/donate-success.html?pledge=${id}&already=1`);
        }
      }
      const event = await loadEvent();
      const tg = targetOf(pledge);
      const out = await createDonationCheckout({ pledgeId: id, amountCents: amount, label: targetName(event, tg.type, tg.slug), donorEmail: pledge.donor_email, base });
      try { await fsPatch(`pledges/${id}`, Object.assign({ pay_opened_at: new Date().toISOString() }, out.patch || {})); } catch (e) { /* webhook still matches on metadata */ }
      return redirect(res, out.url);
    } catch (e) {
      return redirect(res, `${base}/donate.html?e=payfail`);
    }
  }

  if (q.info) {
    res.setHeader('Cache-Control', 'no-store');
    const id = String(q.info);
    if (!safeId(id)) return res.status(400).json({ error: 'bad_id' });
    const pledge = await fsGet(`pledges/${id}`);
    if (!pledge) return res.status(404).json({ error: 'not_found' });
    const event = await loadEvent();
    const tg = targetOf(pledge);
    return res.status(200).json({
      status: pledge.status, kind: pledge.kind,
      target_type: tg.type, target_slug: tg.slug, target_name: targetName(event, tg.type, tg.slug),
      amount_cents: pledge.amount_cents || 0, per_shot_cents: pledge.per_shot_cents || 0,
      cap_cents: pledge.cap_cents || 0, fee_cents: pledge.fee_cents || 0,   // so the pay page can show the same math as the email (12/13)
      makes: tg.type === 'player' ? makesFor(event, tg.slug) : null,
      description: pledgeDescription(pledge),
      donor_first: (String(pledge.donor_name || '').trim().split(/\s+/)[0]) || '',
    });
  }

  // default → full fundraiser snapshot.
  // 12/8/26: every view read the event + every pledge (~160 reads), and a busy day blew the free
  // Firestore plan's 50,000 reads/day (429 → page fell back to "Coming soon"). Vercel's CDN now keeps
  // one copy for 60 s and serves it while it refreshes in the background, so views no longer each
  // hit Firestore. A failed read answers 503 (never cached) instead of crashing.
  // A read that fails (quota, outage) must never show "$0 raised" or "Coming soon": answer with
  // the last good snapshot this server instance saw (marked stale), or 503 so the page retries.
  const busy = () => {
    res.setHeader('Cache-Control', 'no-store');
    if (LAST_GOOD && Date.now() - LAST_GOOD.at < 6 * 3600 * 1000) return res.status(200).json(Object.assign({}, LAST_GOOD.body, { stale: true }));
    if (FALLBACK && FALLBACK.open) return res.status(200).json(Object.assign({}, FALLBACK, { stale: true, ready: providerReady() }));
    return res.status(503).json({ error: 'busy' });
  };
  let event;
  try { event = await loadEvent(); } catch (e) { return busy(); }
  if (!event || !event.open) {
    res.setHeader('Cache-Control', 'public, max-age=15, s-maxage=60, stale-while-revalidate=600');
    return res.status(200).json({ open: false, ready: providerReady(), title: (event && event.title) || SHOOTATHON.title });
  }
  let pledges;
  try { pledges = await fsQueryStrict('pledges', 'event_id', 'EQUAL', SHOOTATHON.eventId); } catch (e) { return busy(); }
  // An open fundraiser that already has gifts never really has zero pledges: an empty answer is a
  // throttled read (seen 12/8 during a quota hit), so don't show or remember "$0 raised".
  if (!pledges.length && LAST_GOOD && (LAST_GOOD.body.supporter_count || 0) > 0) return busy();
  if (!pledges.length && Number(event.raised_floor_cents || 0) > 0) return busy();
  const snap = buildSnapshot(event, pledges);
  const body = Object.assign({ open: true, ready: providerReady(), title: event.title || SHOOTATHON.title, blurb: event.blurb || '', event_date: event.event_date || '', about: event.about || '', match_text: event.match_text || '', booster_name: SHOOTATHON.boosterName, booster_ein: SHOOTATHON.boosterEin }, snap);
  if (pledges.length) LAST_GOOD = { at: Date.now(), body };
  else { res.setHeader('Cache-Control', 'no-store'); return res.status(200).json(body); }
  res.setHeader('Cache-Control', 'public, max-age=15, s-maxage=60, stale-while-revalidate=600');
  return res.status(200).json(body);
}

// ── POST ─────────────────────────────────────────────────────────────────
async function handlePost(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!(fbConfigured() && fbAdminConfigured())) return res.status(503).json({ error: 'not_configured' });
  const event = await loadEvent();
  if (!event || !event.open) return res.status(503).json({ error: 'closed' });

  const norm = normalizePledge(req.body || {});
  if (!norm.ok) return res.status(400).json({ error: norm.error });
  const pledge = norm.pledge;

  // Validate the target exists in the live event.
  if (pledge.target_type === 'player' && !findPlayer(event, pledge.target_slug)) return res.status(400).json({ error: 'unknown_player' });
  if (pledge.target_type === 'team' && !findTeam(event, pledge.target_slug)) return res.status(400).json({ error: 'unknown_team' });

  const ip = clientIp(req);
  const now = new Date().toISOString();

  // Every accepted POST writes a pledge (which shows on the public supporter wall) and a
  // per-throw pledge also emails the address given, so cap both the caller and the inbox.
  // Generous on purpose: a family sponsoring several players, or a gym full of families on
  // one wifi on event day, stays well under these.
  const over = await firstBlocked([
    ['pledge-ip', ip, 30, HOUR],
    ['pledge-email', emailKey(pledge.donor_email), 12, DAY],
  ]);
  if (over) { res.setHeader('Retry-After', String(over.retryAfterSec)); return res.status(429).json({ error: 'too_many' }); }

  // ── ONE-TIME DONATION → pay now ──
  if (pledge.kind === 'flat') {
    if (!providerReady()) return res.status(503).json({ error: 'not_configured' });
    const base = pledge.flat_cents;
    const fee = pledge.cover_fee ? coverFeeCents(base) : 0;   // authoritative — never trust the browser
    const amount = base + fee;
    const created = await fsCreate('pledges', Object.assign({}, pledge, {
      site: SITE_TAG,
      status: 'pending', amount_cents: amount, fee_cents: fee, amount_paid_cents: 0, created: now, pledge_ip: ip,
    }));
    const id = created && created.name ? String(created.name).split('/').pop() : null;
    if (!id) return res.status(500).json({ error: 'save_failed' });
    try {
      const out = await createDonationCheckout({ pledgeId: id, amountCents: amount, label: targetName(event, pledge.target_type, pledge.target_slug), donorEmail: pledge.donor_email, base: baseUrl(req) });
      const w = await fsPatchVerified(`pledges/${id}`, Object.assign({ checkout_url: out.url }, out.patch || {}));
      if (!w.ok) { await fsPatch(`pledges/${id}`, { status: 'error', error_detail: 'link_persist_failed' }); return res.status(503).json({ error: 'checkout_unavailable' }); }
      return res.status(200).json({ pay: true, url: out.url, id });
    } catch (e) {
      await fsPatch(`pledges/${id}`, { status: 'error', error_detail: String(e.message || e).slice(0, 300) });
      return res.status(502).json({ error: 'checkout_failed' });
    }
  }

  // ── PER-MADE-THROW PLEDGE → record now, bill after the event ──
  const created = await fsCreate('pledges', Object.assign({}, pledge, {
    site: SITE_TAG,
    status: 'pledged', amount_cents: 0, amount_paid_cents: 0, created: now, pledge_ip: ip,
  }));
  const id = created && created.name ? String(created.name).split('/').pop() : null;
  if (!id) return res.status(500).json({ error: 'save_failed' });
  if (emailConfigured() && pledge.donor_email) {
    try {
      const { subject, html } = buildPledgeEmail(Object.assign({ id }, pledge), targetName(event, pledge.target_type, pledge.target_slug));
      const ok = await sendMail({ to: pledge.donor_email, subject, html });   // no copy to the admin: the nightly summary covers it (api/donation-digest.js)
      await fsPatch(`pledges/${id}`, { pledge_email_sent: !!ok, pledge_email_at: now });
    } catch (e) { /* best-effort */ }
  }
  return res.status(200).json({ pledged: true, id });
}

export default async function handler(req, res) {
  if (req.method === 'GET') return handleGet(req, res);
  if (req.method === 'POST') return handlePost(req, res);
  res.setHeader('Cache-Control', 'no-store');
  return res.status(405).json({ error: 'method_not_allowed' });
}
