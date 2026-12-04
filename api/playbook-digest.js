// Vercel Cron: /api/playbook-digest   (Sunday night, see vercel.json)
// Emails the coach the week in the playbook: who studied, what's due, questions waiting.
// Auth: Vercel cron sends `Authorization: Bearer <CRON_SECRET>`; an admin may also hit it with
// x-admin-key (the Settings tab's "Send me this week's email now" uses the playbook action instead).
import { sendDigest } from './playbook.js';
import { keyGate } from './_staffauth.js';

function ctEq(a, b) {
  a = String(a || ''); b = String(b || '');
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
async function authed(req) {
  const cron = process.env.CRON_SECRET || '';
  const auth = String(req.headers['authorization'] || '');
  if (cron && ctEq(auth, `Bearer ${cron}`)) return true;   // the Vercel cron
  // a person with the admin key (or a wrong cron header): the shared wrong-password lock
  return keyGate(req, req.headers['x-admin-key'] || auth, [process.env.ADMIN_PASSWORD]);
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!(await authed(req))) return res.status(401).json({ error: 'unauthorized' });
  try {
    const r = await sendDigest();
    return res.status(r.ok ? 200 : 502).json(r);
  } catch (e) {
    return res.status(500).json({ error: 'server_error' });
  }
}
