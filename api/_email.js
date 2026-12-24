// Shared SendGrid sender (fetch-based, no SDK) — mirrors the STS/Plumlee pattern.
// Used for Aces's OWN branded emails: the registration receipt, refund receipt, and the
// day-before reminder. (Stripe's own customer emails are deliberately OFF — this IS the receipt.)
//
// Env: SENDGRID_API_KEY, MAIL_FROM (a domain-authenticated sender, e.g. noreply@aces-basketball.vercel.app),
//      MAIL_FROM_NAME (optional), ADMIN_EMAIL (optional: BCC'd a copy of clinic and store receipts; gets
//      the nightly Free Throw Fundraiser summary instead of a copy of every donation email),
//      MAIL_REPLY_TO (optional — where "reply to this email" actually goes; defaults to aceshoops@gmail.com).

import { priceBreakdown, sessionLabels } from './_clinic.js';
import { SHOOTATHON, dollars, pledgeDescription } from './_shootathon.js';

function fmtDate(iso) {
  if (!iso) return '';
  try { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'America/New_York' }); } catch (e) { return ''; }
}
// Plain-text fallback for the HTML body: strip tags AND decode the entities we use, so a
// text-only client never sees "&ndash;" or "&#127936;" literally.
function htmlToText(html) {
  const ents = { '&nbsp;': ' ', '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&ndash;': '–', '&mdash;': '—', '&middot;': '·', '&times;': '×', '&hellip;': '…' };
  return String(html || '')
    .replace(/<(head|style)[^>]*>[\s\S]*?<\/\1>/gi, '')   // a full page's head/style is not text
    .replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|tr|h[1-6]|li)>/gi, '\n').replace(/<[^>]+>/g, ' ')
    .replace(/&#(\d+);/g, (m, n) => { try { return String.fromCodePoint(parseInt(n, 10)); } catch (e) { return ''; } })
    .replace(/&[a-z]+;/gi, (m) => (m in ents ? ents[m] : ''))
    .replace(/[ \t]+/g, ' ').replace(/\n\s*\n\s*\n+/g, '\n\n').trim();
}

const SG_KEY = process.env.SENDGRID_API_KEY || '';
const MAIL_FROM = process.env.MAIL_FROM || '';
const MAIL_FROM_NAME = process.env.MAIL_FROM_NAME || 'Lower Merion Aces Basketball';
const MAIL_REPLY_TO = process.env.MAIL_REPLY_TO || 'aceshoops@gmail.com';
export const ADMIN_EMAIL = process.env.ADMIN_EMAIL || '';

export function emailConfigured() { return !!(SG_KEY && MAIL_FROM); }

// Addresses that must never get a staff or list email, whatever a list says (Adam, 12/23/26, about a
// coach who is off the staff: "make sure ... gets no more emails from us"). MAIL_NEVER in Vercel, comma
// separated; the addresses live only there (this repo is public). Every coach and staff list goes through
// dropNever. It is NOT applied to a person's own receipts: someone on it who makes a gift or signs a
// player up still gets the email about that.
const normAddr = (a) => {
  const v = String(a || '').trim().toLowerCase(), at = v.lastIndexOf('@');
  if (at < 1) return v;
  let local = v.slice(0, at); const dom = v.slice(at + 1);
  if (dom === 'gmail.com' || dom === 'googlemail.com') local = local.replace(/\+.*$/, '').replace(/\./g, '');   // Gmail ignores dots and +tags
  return local + '@' + (dom === 'googlemail.com' ? 'gmail.com' : dom);
};
// However it was typed: "a@b.com, c@d.com", "Name <a@b.com>", quoted, mailto:, one a line. An entry that
// is not an address can only be a typing slip, so the addresses are pulled out rather than split on commas.
export function neverSet(env = process.env) {
  const found = String((env && env.MAIL_NEVER) || '').match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g) || [];
  return new Set(found.map(normAddr));
}
export function dropNever(list, env = process.env) {
  const n = neverSet(env);
  return n.size ? (list || []).filter((a) => !n.has(normAddr(a))) : (list || []);
}

// Returns true if SendGrid accepted the message, false otherwise. Never throws —
// a failed confirmation email must not fail the payment confirmation.
// attachments: optional SendGrid attachments, e.g. inline pictures
// [{ content: base64, filename, type: 'image/png', disposition: 'inline', content_id }] (cid: in the HTML)
export async function sendMail({ to, subject, html, text, bcc, replyTo, replyName, attachments, headers }) {
  if (!emailConfigured() || !to) return false;
  const personalization = { to: [{ email: to }] };
  const bccList = [].concat(bcc || []).filter(Boolean).filter((e) => e !== to);
  if (bccList.length) personalization.bcc = bccList.map((e) => ({ email: e }));
  try {
    const r = await fetch('https://api.sendgrid.com/v3/mail/send', {
      method: 'POST',
      headers: { Authorization: `Bearer ${SG_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        personalizations: [personalization],
        from: { email: MAIL_FROM, name: MAIL_FROM_NAME },
        reply_to: replyTo ? { email: replyTo, name: replyName || replyTo } : { email: MAIL_REPLY_TO, name: MAIL_FROM_NAME },
        subject: subject || 'Lower Merion Aces Basketball',
        content: [
          { type: 'text/plain', value: text || htmlToText(html) },
          ...(html ? [{ type: 'text/html', value: html }] : []),
        ],
        // No SendGrid link or open tracking: links go straight to our site, never through a
        // tracking address first (Adam, 12/13: "it shouldn't have to go to Google first").
        tracking_settings: { click_tracking: { enable: false, enable_text: false }, open_tracking: { enable: false } },
        ...(Array.isArray(attachments) && attachments.length ? { attachments } : {}),
        // e.g. References, so a night's score emails group into one thread
        ...(headers && typeof headers === 'object' && Object.keys(headers).length ? { headers } : {}),
      }),
    });
    return r.ok;
  } catch (e) {
    return false;
  }
}

// Branded "you're registered" confirmation for a paid clinic registration.
export function buildConfirmationEmail(reg) {
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[m]));
  const money = (c) => '$' + ((c || 0) / 100).toFixed(2);
  const b = priceBreakdown(reg);
  const title = esc(reg.clinic_title || 'Lower Merion Aces Fall Clinics');
  const regId = esc(reg.id || '');
  const dateStr = esc(fmtDate(reg.paid_at || reg.created));
  const parent = esc(reg.parent_name || '');
  const players = (reg.players || []).map((p) => esc(`${p.first} ${p.last}`.trim())).filter(Boolean);
  const labels = sessionLabels(reg).map(esc);
  const sessionsHtml = reg.all_six
    ? 'All 6 Sundays' + (labels.length ? '<br><span style="color:#888;font-size:13px">' + labels.join(' &middot; ') + '</span>' : '')
    : (labels.length ? labels.join('<br>') : ((parseInt(reg.session_count, 10) || 0) + ' session(s)'));
  const last4 = esc(reg.card_last4 || '');
  const via = esc(reg.paid_via || 'Card');
  const signer = esc(reg.waiver_name || '');
  const signedAt = esc(fmtDate(reg.waiver_at));
  const baseLabel = b.all_six ? ('All 6 sessions' + (b.player_count > 1 ? ' &times; ' + b.player_count : '')) : (b.session_count + ' session' + (b.session_count > 1 ? 's' : '') + (b.player_count > 1 ? ' &times; ' + b.player_count + ' players' : ''));

  const row = (k, v, opts) => `<tr><td style="padding:9px 14px;color:#777;border-top:1px solid #eee;vertical-align:top;white-space:nowrap">${k}</td><td style="padding:9px 14px;border-top:1px solid #eee;text-align:right${opts && opts.strong ? ';font-weight:700' : ''}">${v}</td></tr>`;

  const subject = `You're registered — ${reg.clinic_title || 'Lower Merion Aces Fall Clinics'}`;
  const html = `
    <div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:0 auto;color:#222">
      <div style="background:#840036;color:#fff;padding:22px 24px;border-radius:12px 12px 0 0">
        <div style="font-weight:800;letter-spacing:3px;font-size:20px">LOWER MERION ACES</div>
        <div style="color:#f0d0d6;font-size:12px;letter-spacing:1px;margin-top:2px">REGISTRATION RECEIPT</div>
      </div>
      <div style="border:1px solid #eee;border-top:none;padding:24px;border-radius:0 0 12px 12px">
        <h2 style="margin:0 0 6px">You're registered! &#127936;</h2>
        <p style="color:#555;line-height:1.6;margin:0 0 18px">Thanks for registering for the <strong>${title}</strong>. Keep this receipt for your records.</p>

        <table style="width:100%;border-collapse:collapse;border:1px solid #eee;border-radius:8px;overflow:hidden;font-size:14px">
          <tr><td style="padding:9px 14px;color:#777;white-space:nowrap">Receipt #</td><td style="padding:9px 14px;text-align:right;font-family:monospace">${regId}</td></tr>
          ${dateStr ? row('Date', dateStr) : ''}
          ${parent ? row('Registrant', parent) : ''}
          ${row('Player(s)', players.length ? players.join('<br>') : '&mdash;')}
          ${row('Sessions', sessionsHtml)}
        </table>

        <table style="width:100%;border-collapse:collapse;border:1px solid #eee;border-radius:8px;overflow:hidden;font-size:14px;margin-top:14px">
          ${row(baseLabel, money(b.base_cents))}
          ${row('Processing', money(b.fee_cents))}
          ${row('Total paid', money(reg.amount_cents), { strong: true })}
          ${last4 ? row('Paid with', 'Card ending ' + last4 + ' (via ' + via + ')') : row('Paid with', via)}
        </table>

        <p style="color:#555;line-height:1.6;font-size:13px;margin:16px 0 0">
          <strong>Waiver &amp; refund policy:</strong> Agreed${signer ? ' &mdash; signed by ' + signer : ''}${signedAt ? ' on ' + signedAt : ''}.
          Injury or withdrawal: credit toward a future Aces clinic. If the Aces cancel a session: credit or refund for that session. The card-processing fee is non-refundable.
          Full policy: <a href="https://www.aceshoops.com/policies.html#refunds" style="color:#840036">aceshoops.com/policies</a>.
        </p>

        <hr style="border:none;border-top:1px solid #eee;margin:18px 0">
        <p style="color:#555;line-height:1.6;margin:0 0 8px"><strong>Location:</strong> Kobe Bryant Gymnasium, Lower Merion HS, 315 E. Montgomery Ave, Ardmore, PA 19003.<br><strong>Parking:</strong> the lot right by the gymnasium.<br><strong>Time:</strong> Sundays, 11:00 AM &ndash; 12:15 PM. Please arrive about 10 minutes early and check in with our staff at the gym door.<br><strong>Pick-up:</strong> players are released to a parent or the authorized pickup person on this registration.<br><strong>Bring:</strong> sneakers, athletic clothes, and a water bottle. Basketballs provided.<br><strong>Cancellations:</strong> if weather or a gym closure ever forces us to cancel a Sunday, we'll email you right away and that session is credited or refunded.</p>
        <p style="color:#999;font-size:12px;line-height:1.6;margin:14px 0 0">This email is your receipt. Payments are collected by Always Competing Sports LLC on behalf of the clinic's organizing booster club and remitted to them. Questions? Reply to this email or contact aceshoops@gmail.com.</p>
      </div>
    </div>`;
  return { subject, html };
}

// Branded Team Store order receipt — emailed to the customer (Stripe collected the email).
export function buildStoreReceiptEmail(order) {
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[m]));
  const money = (c) => '$' + ((c || 0) / 100).toFixed(2);
  const oid = esc(order.id || '');
  const dateStr = esc(fmtDate(order.paid_at || order.created));
  const items = Array.isArray(order.items) ? order.items : [];
  const rowsHtml = items.map((it) =>
    `<tr><td style="padding:9px 14px;border-top:1px solid #eee">${esc(it.name)} <span style="color:#888">&mdash; ${esc(it.color)}, ${esc(it.size)}${(it.qty || 1) > 1 ? ' &times;' + (it.qty) : ''}</span></td><td style="padding:9px 14px;border-top:1px solid #eee;text-align:right;white-space:nowrap">${money(it.line_cents)}</td></tr>`
  ).join('');
  const last4 = esc(order.card_last4 || '');
  const via = esc(order.paid_via || 'Card');

  const subject = `Your Aces Team Store order — ${money(order.amount_cents)}`;
  const html = `
    <div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:0 auto;color:#222">
      <div style="background:#840036;color:#fff;padding:22px 24px;border-radius:12px 12px 0 0">
        <div style="font-weight:800;letter-spacing:3px;font-size:20px">LOWER MERION ACES</div>
        <div style="color:#f0d0d6;font-size:12px;letter-spacing:1px;margin-top:2px">TEAM STORE ORDER</div>
      </div>
      <div style="border:1px solid #eee;border-top:none;padding:24px;border-radius:0 0 12px 12px">
        <h2 style="margin:0 0 6px">Order received! &#127936;</h2>
        <p style="color:#555;line-height:1.6;margin:0 0 18px">Thanks for repping the Aces. We'll confirm the pickup details by email${order.customer_phone ? ' or text' : ''} shortly. Keep this receipt for your records.</p>

        <table style="width:100%;border-collapse:collapse;border:1px solid #eee;border-radius:8px;overflow:hidden;font-size:14px">
          <tr><td style="padding:9px 14px;color:#777;white-space:nowrap">Order #</td><td style="padding:9px 14px;text-align:right;font-family:monospace">${oid}</td></tr>
          ${dateStr ? `<tr><td style="padding:9px 14px;color:#777;border-top:1px solid #eee">Date</td><td style="padding:9px 14px;border-top:1px solid #eee;text-align:right">${dateStr}</td></tr>` : ''}
        </table>

        <table style="width:100%;border-collapse:collapse;border:1px solid #eee;border-radius:8px;overflow:hidden;font-size:14px;margin-top:14px">
          ${rowsHtml}
          <tr><td style="padding:10px 14px;border-top:2px solid #840036;font-weight:700">Total paid</td><td style="padding:10px 14px;border-top:2px solid #840036;text-align:right;font-weight:700">${money(order.amount_cents)}</td></tr>
          ${last4 ? `<tr><td style="padding:9px 14px;color:#777;border-top:1px solid #eee">Paid with</td><td style="padding:9px 14px;border-top:1px solid #eee;text-align:right">Card ending ${last4} (via ${via})</td></tr>` : ''}
        </table>

        <p style="color:#555;line-height:1.6;font-size:13px;margin:16px 0 0"><strong>Pickup:</strong> ${esc(order.fulfillment || 'We will confirm pickup by email.')}</p>
        <p style="color:#999;font-size:12px;line-height:1.6;margin:14px 0 0">This email is your receipt. Payments are collected by Always Competing Sports LLC on behalf of the Lower Merion basketball booster club. Questions? Reply to this email or contact aceshoops@gmail.com.</p>
      </div>
    </div>`;
  return { subject, html };
}

// Branded refund receipt — emailed to the parent when a refund is issued.
// refundedNowCents = amount refunded in THIS action; fullyRefunded flags a full refund.
export function buildRefundEmail(reg, refundedNowCents, fullyRefunded) {
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[m]));
  const money = (c) => '$' + ((c || 0) / 100).toFixed(2);
  const title = esc(reg.clinic_title || 'Lower Merion Aces Fall Clinics');
  const regId = esc(reg.id || '');
  const players = (reg.players || []).map((p) => esc(`${p.first} ${p.last}`.trim())).filter(Boolean);
  const via = esc(reg.paid_via || 'card');
  const last4 = esc(reg.card_last4 || '');
  const totalRefunded = reg.amount_refunded_cents || refundedNowCents || 0;
  const paidTotal = reg.amount_cents || 0;

  const row = (k, v, opts) => `<tr><td style="padding:9px 14px;color:#777;border-top:1px solid #eee;vertical-align:top;white-space:nowrap">${k}</td><td style="padding:9px 14px;border-top:1px solid #eee;text-align:right${opts && opts.strong ? ';font-weight:700' : ''}">${v}</td></tr>`;

  const subject = `Refund processed — ${reg.clinic_title || 'Lower Merion Aces Fall Clinics'}`;
  const html = `
    <div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:0 auto;color:#222">
      <div style="background:#840036;color:#fff;padding:22px 24px;border-radius:12px 12px 0 0">
        <div style="font-weight:800;letter-spacing:3px;font-size:20px">LOWER MERION ACES</div>
        <div style="color:#f0d0d6;font-size:12px;letter-spacing:1px;margin-top:2px">REFUND RECEIPT</div>
      </div>
      <div style="border:1px solid #eee;border-top:none;padding:24px;border-radius:0 0 12px 12px">
        <h2 style="margin:0 0 6px">Your refund has been processed</h2>
        <p style="color:#555;line-height:1.6;margin:0 0 18px">We've refunded your payment for the <strong>${title}</strong>. It should appear on your original payment method within <strong>5&ndash;10 business days</strong>.</p>

        <table style="width:100%;border-collapse:collapse;border:1px solid #eee;border-radius:8px;overflow:hidden;font-size:14px">
          <tr><td style="padding:9px 14px;color:#777;white-space:nowrap">Receipt #</td><td style="padding:9px 14px;text-align:right;font-family:monospace">${regId}</td></tr>
          ${row('Player(s)', players.length ? players.join('<br>') : '&mdash;')}
          ${row('Refund amount', money(refundedNowCents), { strong: true })}
          ${last4 ? row('Refunded to', 'Card ending ' + last4 + ' (your original payment method)') : row('Refunded to', 'Your original payment method')}
          ${!fullyRefunded ? row('Note', 'Partial refund &mdash; ' + money(totalRefunded) + ' of ' + money(paidTotal) + ' refunded to date') : (totalRefunded < paidTotal ? row('Note', 'The ' + money(paidTotal - totalRefunded) + ' card-processing fee is non-refundable per our <a href="https://www.aceshoops.com/policies.html#refunds" style="color:#840036">refund policy</a>') : '')}
        </table>

        <p style="color:#999;font-size:12px;line-height:1.6;margin:16px 0 0">Payments are collected by Always Competing Sports LLC on behalf of the clinic's organizing booster club and remitted to them. Questions about your refund? Reply to this email or contact aceshoops@gmail.com.</p>
      </div>
    </div>`;
  return { subject, html };
}

// ── Free Throw Fundraiser donation emails ────────────────────────────────────────────
// Shared helpers for the three donation emails below.
function donEsc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[m])); }
// A whole page that tells mail apps it is a LIGHT email (12/13: Adam's iPhone Mail in dark mode
// repainted the maroon bar dark, "LOWER MERION ACES" vanished and the 66 went pink). The meta +
// :root color-scheme stop Apple Mail's repaint; bgcolor + a same-color gradient keep the maroon bar
// and white page in apps that still darken backgrounds (Gmail's phone apps leave background images alone).
const MAROON_BG = 'background-color:#840036;background-image:linear-gradient(#840036,#840036)';
function donShell(kicker, inner) {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light only">
<style>:root{color-scheme:light only;supported-color-schemes:light only}</style></head>
<body style="margin:0;padding:0;background-color:#ffffff">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="background-color:#ffffff;background-image:linear-gradient(#ffffff,#ffffff)"><tr><td style="padding:12px">
    <div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:0 auto;color:#222222">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="#840036" style="${MAROON_BG};color:#ffffff;padding:22px 24px;border-radius:12px 12px 0 0">
        <div style="font-weight:800;letter-spacing:3px;font-size:20px;color:#ffffff">LOWER MERION ACES</div>
        <div style="color:#f0d0d6;font-size:12px;letter-spacing:1px;margin-top:2px">${kicker}</div>
      </td></tr></table>
      <div style="border:1px solid #eeeeee;border-top:none;padding:24px;border-radius:0 0 12px 12px;background-color:#ffffff">${inner}</div>
    </div>
  </td></tr></table>
</body></html>`;
}
// Neutral footer. The tax-deductibility / 501(c)(3) claim is intentionally OMITTED until Adam
// confirms the booster club's charitable status + that it issues donor acknowledgments; it can
// be added back here (and on the donate pages) once confirmed.
function donTaxFooter(paid) {
  const booster = donEsc(SHOOTATHON.boosterName);
  const line = paid ? 'This email is your record of the donation.' : '';
  return `<p style="color:#999;font-size:12px;line-height:1.6;margin:16px 0 0">Your gift supports <strong>${booster}</strong> through the LM Aces Free Throw Fundraiser. Payments are collected by Always Competing Sports LLC on its behalf and remitted in full. ${line} Questions? Reply to this email or contact aceshoops@gmail.com.</p>`;
}
const donRow = (k, v, strong) => `<tr><td style="padding:9px 14px;color:#777;border-top:1px solid #eee;vertical-align:top;white-space:nowrap">${k}</td><td style="padding:9px 14px;border-top:1px solid #eee;text-align:right${strong ? ';font-weight:700' : ''}">${v}</td></tr>`;

// 1) Sent the moment someone makes a per-made-throw PLEDGE (no card yet). `targetName` is the
// player they're sponsoring. Sets expectations for the pay-link after the event.
export function buildPledgeEmail(pledge, targetName) {
  const who = donEsc(targetName || 'your player');
  const desc = donEsc(pledgeDescription(pledge));
  const inner = `
    <h2 style="margin:0 0 6px">Thanks for your pledge! &#127936;</h2>
    <p style="color:#555;line-height:1.6;margin:0 0 16px">You've pledged <strong>${desc}</strong> to sponsor <strong>${who}</strong> for the ${donEsc(SHOOTATHON.title)}. After the Free Throw Fundraiser we'll count every made free throw, then email you a secure link for your exact total — you only pay for throws actually made. <strong>Nothing has been charged yet.</strong></p>
    <table style="width:100%;border-collapse:collapse;border:1px solid #eee;border-radius:8px;overflow:hidden;font-size:14px">
      <tr><td style="padding:9px 14px;color:#777;white-space:nowrap">Your pledge</td><td style="padding:9px 14px;text-align:right">${desc}</td></tr>
      ${donRow('Sponsoring', who)}
    </table>
    ${donTaxFooter(false)}`;
  return { subject: 'Your Free Throw Fundraiser pledge is in. Thank you!', html: donShell('PLEDGE CONFIRMATION', inner) };
}

// 2) Sent after makes are counted: the exact total + a button to pay. `link` is a durable URL
// on our site that mints a fresh checkout session at click-time (so it never expires). Only
// per-made-throw pledges reach here (one-time donations are paid at donation time).
// Rewritten from scratch 12/13 in our own words and layout (Adam: nothing like the GivingZone email
// donors got in past years). A results card: his made throws, the math, one button.
export function buildPayLinkEmail(pledge, targetName, link, makes, opts = {}) {
  const reminder = !!(opts && opts.reminder);
  // Reminders already sent to this pledge (12/20, Adam): the 2nd one says "Second reminder" and that
  // the fundraiser is wrapping up this week.
  const prior = reminder ? Math.max(0, parseInt(pledge.reminder_count, 10) || 0) : 0;
  const made = parseInt(makes, 10) || 0;
  const amount = dollars(pledge.amount_cents);
  // The donor chose to cover the card fee: show it as its own line so the total adds up (12/12)
  const feeC = Math.max(0, parseInt(pledge.fee_cents, 10) || 0);
  const giftC = Math.max(0, (pledge.amount_cents || 0) - feeC);
  const perC = Math.max(0, parseInt(pledge.per_shot_cents, 10) || 0);
  const rawC = perC * made;
  const capC = Math.max(0, parseInt(pledge.cap_cents, 10) || 0);
  const capped = capC > 0 && giftC < rawC;
  const player = String(targetName || '').trim();
  const who = donEsc(player || 'your player');
  const first = donEsc(player.split(/\s+/)[0] || 'your player');
  // First name only ("Hi Michael,", "Hi Mom,"); two people stay whole ("Hi Mom and Dad,");
  // "The Simons" would read "Hi The Simons," so those get "Hello,".
  const dn = String(pledge.donor_name || '').trim();
  const nm = /\s(and|&)\s/i.test(dn) ? dn : dn.split(/\s+/)[0];
  const hi = (!dn || /^the\s/i.test(dn)) ? 'Hello,' : `Hi ${donEsc(nm.charAt(0).toUpperCase() + nm.slice(1))},`;
  const href = donEsc(link);
  const cell = 'padding:10px 0;border-bottom:1px solid #ece6e8';
  const line = (k, v, strong) => `<tr><td style="${cell};color:#555">${k}</td><td style="${cell};text-align:right;white-space:nowrap${strong ? ';font-weight:700;color:#222' : ''}">${v}</td></tr>`;
  const inner = `
    <p style="margin:0 0 14px;font-size:15px">${hi}</p>
    ${reminder
    ? `<p style="color:#444;line-height:1.6;margin:0 0 18px;font-size:15px">Just a friendly reminder: your pledge for <strong>${who}</strong> in the LM Aces Free Throw Fundraiser on Sunday, December 13 is still open.${prior >= 1 ? ' We\'re wrapping up the fundraiser this week.' : ''} Here is how ${first} did at the line and what your pledge comes to. If you have already paid, thank you, and you can ignore this email.</p>`
    : `<p style="color:#444;line-height:1.6;margin:0 0 18px;font-size:15px">Thank you for sponsoring <strong>${who}</strong> in the LM Aces Free Throw Fundraiser on Sunday, December 13. Here is how ${first} did at the line and what your pledge comes to.</p>`}
    <table role="presentation" style="width:100%;border-collapse:separate;border-spacing:0;margin:0 0 20px">
      <tr>
        <td bgcolor="#f7f1f3" style="width:50%;background-color:#f7f1f3;background-image:linear-gradient(#f7f1f3,#f7f1f3);border-radius:10px 0 0 10px;padding:18px 10px;text-align:center">
          <div style="font-size:40px;font-weight:800;color:#840036;line-height:1">${made}</div>
          <div style="font-size:12px;color:#777;letter-spacing:1px;margin-top:6px">FREE THROWS MADE</div>
        </td>
        <td bgcolor="#f7f1f3" style="width:50%;background-color:#f7f1f3;background-image:linear-gradient(#f7f1f3,#f7f1f3);border-left:2px solid #ffffff;border-radius:0 10px 10px 0;padding:18px 10px;text-align:center">
          <div style="font-size:34px;font-weight:800;color:#222;line-height:1.15">${amount}</div>
          <div style="font-size:12px;color:#777;letter-spacing:1px;margin-top:6px">YOUR TOTAL</div>
        </td>
      </tr>
    </table>
    <div style="font-size:12px;color:#777;letter-spacing:1px;margin:0 0 2px">HOW WE GOT YOUR TOTAL</div>
    <table role="presentation" style="width:100%;border-collapse:collapse;font-size:14px;margin:0 0 22px">
      ${line(`${made} made &times; ${dollars(perC)} a throw`, dollars(rawC))}
      ${capped ? line('Your limit', dollars(capC)) : ''}
      ${feeC ? line('Card fee you chose to cover', dollars(feeC)) : ''}
      ${line('Total', amount, true)}
    </table>
    <div style="text-align:center;margin:0 0 12px"><a href="${href}" style="display:inline-block;${MAROON_BG};color:#ffffff;text-decoration:none;font-weight:700;font-size:16px;padding:14px 40px;border-radius:8px">Pay ${amount}</a></div>
    <p style="color:#888;font-size:12px;line-height:1.6;text-align:center;margin:0">Paying takes about a minute on a secure card page. Nothing is charged until you pay.<br>If the button does not open, copy this address into your browser:<br><span style="color:#840036;word-break:break-all">${href}</span></p>
    ${donTaxFooter(false)}`;
  const subject = `${player || 'Your player'} made ${made} free throws. Your total is ${amount}`;
  return reminder
    ? { subject: `${prior === 1 ? 'Second reminder' : 'Reminder'}: ${subject}`, html: donShell('FREE THROW FUNDRAISER REMINDER', inner) }
    : { subject, html: donShell('FREE THROW FUNDRAISER RESULTS', inner) };
}

// 3) Sent once the donation is PAID — the donor's receipt.
export function buildDonationReceiptEmail(pledge) {
  const amount = dollars(pledge.amount_paid_cents || pledge.amount_cents);
  const id = donEsc(pledge.id || '');
  const last4 = donEsc(pledge.card_last4 || '');
  const via = donEsc(pledge.paid_via || 'Card');
  const date = donEsc(fmtDate(pledge.paid_at || pledge.created));
  const inner = `
    <h2 style="margin:0 0 6px">Thank you for your donation! &#127936;</h2>
    <p style="color:#555;line-height:1.6;margin:0 0 18px">Your Free Throw Fundraiser donation has been received. Thank you for supporting the Lower Merion Boys Basketball team.</p>
    <table style="width:100%;border-collapse:collapse;border:1px solid #eee;border-radius:8px;overflow:hidden;font-size:14px">
      <tr><td style="padding:9px 14px;color:#777;white-space:nowrap">Receipt #</td><td style="padding:9px 14px;text-align:right;font-family:monospace">${id}</td></tr>
      ${date ? donRow('Date', date) : ''}
      ${donRow('Donation', amount, true)}
      ${last4 ? donRow('Paid with', 'Card ending ' + last4 + ' (via ' + via + ')') : donRow('Paid with', via)}
    </table>
    ${donTaxFooter(true)}`;
  return { subject: `Donation received. Thank you! (${amount})`, html: donShell('DONATION RECEIPT', inner) };
}

// Sent when the admin refunds a Free Throw Fundraiser donation from /shootathon.html.
export function buildDonationRefundEmail(pledge, refundedCents) {
  const amount = dollars(refundedCents);
  const id = donEsc(pledge.id || '');
  const last4 = donEsc(pledge.card_last4 || '');
  const inner = `
    <h2 style="margin:0 0 6px">Your donation has been refunded</h2>
    <p style="color:#555;line-height:1.6;margin:0 0 18px">We've refunded your Free Throw Fundraiser donation. It should appear on your original payment method within <strong>5&ndash;10 business days</strong>.</p>
    <table style="width:100%;border-collapse:collapse;border:1px solid #eee;border-radius:8px;overflow:hidden;font-size:14px">
      <tr><td style="padding:9px 14px;color:#777;white-space:nowrap">Receipt #</td><td style="padding:9px 14px;text-align:right;font-family:monospace">${id}</td></tr>
      ${donRow('Refunded', amount, true)}
      ${last4 ? donRow('To', 'Card ending ' + last4) : ''}
    </table>
    <p style="color:#777;font-size:13px;line-height:1.6;margin:18px 0 0">Questions? Just reply to this email.</p>`;
  return { subject: `Donation refunded (${amount})`, html: donShell('REFUND RECEIPT', inner) };
}

// The ONE nightly Free Throw Fundraiser email to the admin (api/donation-digest.js), in place of a copy of
// every donor's email. `d` comes from digestFor(). Amounts are the gifts themselves (a card fee a
// donor chose to cover is left out), the same numbers the thermometers on the donate page show.
// Built for a phone: two columns (who and what on the left, the amount on the right), totals first
// so a very long night can't push them past Gmail's clipping point, long lists cut off.
const usd = (c) => { const v = (c || 0) / 100; return '$' + v.toLocaleString('en-US', { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 }); };
const DIGEST_LIST_MAX = 60;
export function buildDonationDigestEmail(d) {
  const when = d.window_label;   // "today" or "since Tuesday"
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const pct = (a, b) => (b > 0 ? Math.round((100 * a) / b) + '%' : '');
  const head = (t) => `<tr><td colspan="2" style="padding:18px 0 6px;font-weight:700;font-size:15px;color:#840036">${t}</td></tr>`;
  const row = (main, sub, amt, strong) => `<tr><td style="padding:8px 10px 8px 0;border-top:1px solid #eee;vertical-align:top;word-break:break-word">${main}${sub ? `<div style="color:#888;font-size:12px;margin-top:2px">${sub}</div>` : ''}</td><td style="padding:8px 0 8px 8px;border-top:1px solid #eee;text-align:right;white-space:nowrap;vertical-align:top${strong ? ';font-weight:700' : ''}">${amt}</td></tr>`;
  const who = (x) => donEsc(x.donor_name || 'Someone') + (x.anonymous ? ' <span style="color:#999">(shows as Anonymous)</span>' : '');
  const list = (items, draw) => {
    const shown = items.slice(0, DIGEST_LIST_MAX).map(draw).join('');
    const more = items.length - DIGEST_LIST_MAX;
    return shown + (more > 0 ? row(`<span style="color:#888">and ${more} more on the Free Throw Fundraiser admin page</span>`, '', '') : '');
  };

  let totals = '';
  d.teams.forEach((t) => { totals += row(donEsc(t.name), t.goal_cents ? 'goal ' + usd(t.goal_cents) : '', usd(t.raised_cents) + (t.goal_cents ? ` <span style="color:#999;font-weight:400">${pct(t.raised_cents, t.goal_cents)}</span>` : '')); });
  if (d.program_cents > 0) totals += row('Whole program', 'gifts to the program, not one team', usd(d.program_cents));
  if (d.unteamed_cents > 0) totals += row('Players not on a team', '', usd(d.unteamed_cents));

  let lists = '';
  if (d.gifts.length) {
    lists += head(`Came in ${when}`) + list(d.gifts, (g) => row(who(g), donEsc(g.supports) + ' &middot; ' + donEsc(g.how), usd(g.cents)));
    lists += row('<strong>Total</strong>', '', usd(d.gift_cents), true);
  }
  if (d.pledges.length) lists += head(`New per throw pledges ${when}`) + list(d.pledges, (p) => row(who(p), donEsc(p.detail), donEsc(p.rate)));
  if (d.refunds.length) lists += head(`Refunded ${when}`) + list(d.refunds, (r) => row(who(r), donEsc(r.supports), usd(r.cents)));

  const notes = [];
  if (d.adjust_cents) notes.push(`The total also ${d.adjust_cents > 0 ? 'went up' : 'went down'} ${usd(Math.abs(d.adjust_cents))} from changes to earlier gifts (edited, removed or put back on the admin page).`);
  if (d.open_pledges) {
    notes.push(d.open_with_makes
      ? `${plural(d.open_pledges, 'per throw pledge is', 'per throw pledges are')} not billed yet. At the made throws entered so far that comes to about ${usd(d.open_projected_cents)}.`
      : `${plural(d.open_pledges, 'per throw pledge', 'per throw pledges')} for ${plural(d.open_players, 'player', 'players')}, billed after the event.`);
  }
  if (d.invoiced) notes.push(`${plural(d.invoiced, 'pay link', 'pay links')} sent and not paid yet (${usd(d.invoiced_cents)} due).`);

  const headline = d.gift_cents > 0 ? `${usd(d.gift_cents)} raised ${when}`
    : d.pledges.length ? `${plural(d.pledges.length, 'new pledge', 'new pledges')} ${when}`
    : d.refunds.length ? `${plural(d.refunds.length, 'refund', 'refunds')} ${when}`
    : `Total changed ${when}`;
  const inner = `
    <h2 style="margin:0 0 6px">${donEsc(headline)}</h2>
    <p style="color:#555;line-height:1.6;margin:0">${donEsc(d.date_label)}. Total raised so far: <strong>${usd(d.raised_cents)}</strong>${d.goal_cents ? ` of the ${usd(d.goal_cents)} goal (${pct(d.raised_cents, d.goal_cents)})` : ''}, from ${plural(d.donors, 'donor', 'donors')}.</p>
    <table style="width:100%;border-collapse:collapse;font-size:14px">${totals ? head('By team') + totals : ''}</table>
    ${notes.length ? `<p style="color:#555;font-size:13px;line-height:1.6;margin:14px 0 0">${notes.map(donEsc).join('<br>')}</p>` : ''}
    <table style="width:100%;border-collapse:collapse;font-size:14px">${lists}</table>
    ${d.fee_cents > 0 ? `<p style="color:#999;font-size:12px;line-height:1.6;margin:12px 0 0">Donors also covered ${usd(d.fee_cents)} in card fees ${donEsc(when)}, not counted above.</p>` : ''}
    <p style="color:#999;font-size:12px;line-height:1.6;margin:16px 0 0">One summary a night, only on nights something changed. Every donation is on the Free Throw Fundraiser admin page.</p>`;
  const subject = d.gift_cents > 0 ? `Free Throw Fundraiser: ${usd(d.gift_cents)} raised ${when}, ${usd(d.raised_cents)} total`
    : `Free Throw Fundraiser: ${headline}, ${usd(d.raised_cents)} raised so far`;
  return { subject, html: donShell('FREE THROW FUNDRAISER DAILY SUMMARY', inner) };
}

// Branded "see you tomorrow" reminder for ONE clinic session (sent by api/remind.js
// the day before). `session` is an entry from SESSIONS in _clinic.js.
export function buildReminderEmail(reg, session) {
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[m]));
  const when = esc(session && session.label ? session.label.replace(/^Session \d+ — /, '') : 'tomorrow');
  const players = (reg.players || []).map((p) => esc(`${p.first} ${p.last}`.trim())).filter(Boolean);
  const who = players.length ? players.join(' & ') : 'your player';
  const cell = (k, v, top) => `<tr><td style="padding:9px 14px;color:#777;white-space:nowrap${top ? ';border-top:1px solid #eee' : ''}">${k}</td><td style="padding:9px 14px;text-align:right${top ? ';border-top:1px solid #eee' : ''}">${v}</td></tr>`;

  const subject = `Reminder: clinic tomorrow — ${when}, 11:00 AM`;
  const html = `
    <div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:0 auto;color:#222">
      <div style="background:#840036;color:#fff;padding:22px 24px;border-radius:12px 12px 0 0">
        <div style="font-weight:800;letter-spacing:3px;font-size:20px">LOWER MERION ACES</div>
        <div style="color:#f0d0d6;font-size:12px;letter-spacing:1px;margin-top:2px">SESSION REMINDER</div>
      </div>
      <div style="border:1px solid #eee;border-top:none;padding:24px;border-radius:0 0 12px 12px">
        <h2 style="margin:0 0 6px">See you tomorrow! &#127936;</h2>
        <p style="color:#555;line-height:1.6;margin:0 0 18px">Quick reminder that <strong>${who}</strong> ${players.length > 1 ? 'are' : 'is'} signed up for the Fall Clinic on <strong>${when}</strong>.</p>
        <table style="width:100%;border-collapse:collapse;border:1px solid #eee;border-radius:8px;overflow:hidden;font-size:14px">
          ${cell('When', when + ' &middot; 11:00 AM &ndash; 12:15 PM', false)}
          ${cell('Where', 'Kobe Bryant Gymnasium, Lower Merion HS<br><span style="color:#777">315 E. Montgomery Ave, Ardmore, PA 19003</span>', true)}
          ${cell('Parking', 'The lot right by the gymnasium', true)}
          ${cell('Bring', 'Sneakers, athletic clothes, and a water bottle', true)}
        </table>
        <p style="color:#555;line-height:1.6;font-size:13px;margin:16px 0 0">Please arrive about 10 minutes early and check in with our staff at the gym door. Players are released to a parent or your authorized pickup person. Can't make it? Just reply to this email or contact aceshoops@gmail.com.</p>
        <p style="color:#999;font-size:12px;line-height:1.6;margin:14px 0 0">Lower Merion Aces Basketball &middot; Fall Clinics 2026</p>
      </div>
    </div>`;
  return { subject, html };
}

// Session notice / cancellation for ONE Sunday, sent to every registered family via sendBulk.
// The greeting uses the SendGrid substitution tag -parent- (each family's first name).
export function buildNoticeEmail(session, opts) {
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[m]));
  const o = opts || {};
  const cancel = !!o.cancel;
  const when = session && session.label ? session.label.replace(/^Session \d+ — /, '') : '';
  const subject = String(o.subject || '').trim().slice(0, 200) || (cancel ? `Clinic cancelled — ${when}` : `Fall Clinics update — ${when}`);
  const message = String(o.message || '').trim();
  const body = esc(message).replace(/\r?\n/g, '<br>');
  const html = `
    <div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:0 auto;color:#222">
      <div style="background:#840036;color:#fff;padding:22px 24px;border-radius:12px 12px 0 0">
        <div style="font-weight:800;letter-spacing:3px;font-size:20px">LOWER MERION ACES</div>
        <div style="color:#f0d0d6;font-size:12px;letter-spacing:1px;margin-top:2px">${cancel ? 'SESSION CANCELLED' : 'CLINIC UPDATE'}</div>
      </div>
      <div style="border:1px solid #eee;border-top:none;padding:24px;border-radius:0 0 12px 12px">
        ${cancel ? `<div style="background:#fdecec;border:1px solid #f3b4b4;color:#840036;border-radius:8px;padding:10px 14px;font-weight:700;margin:0 0 16px">The ${esc(when)} clinic is cancelled</div>` : ''}
        <p style="color:#222;line-height:1.6;margin:0 0 12px">Hi -parent-,</p>
        <p style="color:#333;line-height:1.7;margin:0 0 16px">${body}</p>
        <p style="color:#999;font-size:12px;line-height:1.6;margin:18px 0 0">Questions? Reply to this email or contact aceshoops@gmail.com. &middot; <a href="https://www.aceshoops.com/policies.html#refunds" style="color:#999">Refund &amp; cancellation policy</a><br>Lower Merion Aces Basketball &middot; Fall Clinics 2026</p>
      </div>
    </div>`;
  const text = `Hi -parent-,\n\n${cancel ? `The ${when} clinic is cancelled.\n\n` : ''}${message}\n\nQuestions? Reply to this email or contact aceshoops@gmail.com.\nLower Merion Aces Basketball · Fall Clinics 2026`;
  return { subject, html, text };
}

// Send ONE message to many families in a single SendGrid call (500 per call), with a per-family
// greeting via substitution. Used for session notices so a whole roster is one request, not one
// request per family (which would risk the function's time limit).
export async function sendBulk({ recipients, subject, html, text, bcc }) {
  const list = (recipients || []).filter((r) => r && r.email);
  if (!emailConfigured()) return { sent: 0, failed: list.length, error: 'email_not_configured' };
  const clean = (n) => String(n || 'there').replace(/[<>&"]/g, '').slice(0, 60);
  const extra = [].concat(bcc || []).filter(Boolean).filter((e) => !list.some((r) => r.email === e)).map((e) => ({ email: e, name: 'Parent' }));
  const all = list.concat(extra);
  let sent = 0, failed = 0, error = '';
  for (let i = 0; i < all.length; i += 500) {
    const chunk = all.slice(i, i + 500);
    try {
      const r = await fetch('https://api.sendgrid.com/v3/mail/send', {
        method: 'POST',
        headers: { Authorization: `Bearer ${SG_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          personalizations: chunk.map((p) => ({ to: [{ email: p.email }], substitutions: { '-parent-': clean(p.name) } })),
          from: { email: MAIL_FROM, name: MAIL_FROM_NAME },
          reply_to: { email: MAIL_REPLY_TO, name: MAIL_FROM_NAME },
          subject: subject || 'Lower Merion Aces Basketball',
          content: [
            { type: 'text/plain', value: text || htmlToText(html) },
            ...(html ? [{ type: 'text/html', value: html }] : []),
          ],
        }),
      });
      if (r.ok) sent += chunk.length; else { failed += chunk.length; error = 'sendgrid http ' + r.status; }
    } catch (e) { failed += chunk.length; error = String((e && e.message) || e); }
  }
  return { sent, failed, error };
}
