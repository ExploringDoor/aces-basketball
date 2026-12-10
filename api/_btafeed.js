// Beyond the Arc's public results feed (beyondthearkbasketball.com/master-schedules reads it):
// [{Date "12/8/26", League "CAL"|"PCL"|"IA"|"NL", "Away Team", "Home Team", "Away Score",
// "Home Score", Status "FINAL"|"Upcoming", Location, Time}]. Fastest place Central League finals
// show up (12/8/26: all six by 8:48 PM). Used by /api/cl-finals (Adam's finals email) and
// /api/standings-sync (the league table on /standings).
export const FEED_URL = process.env.CL_FEED_URL ||
  'https://script.google.com/macros/s/AKfycbwUAsDqLhhFAwlGltZZQMfKUttXu8epBpL3cyp3HCS_wAl5bj_gqclkvXC7SQZXcRtQ/exec';

// "12/8/26" -> "2026-12-08" (null if it isn't a date)
export function isoOf(s) {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/.exec(String(s || '').trim());
  if (!m) return null;
  const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
  return `${y}-${String(m[1]).padStart(2, '0')}-${String(m[2]).padStart(2, '0')}`;
}

export async function loadFeed() {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 12000);
  try {
    const r = await fetch(FEED_URL, { headers: { accept: 'application/json' }, signal: ctl.signal, redirect: 'follow' });
    if (!r.ok) throw new Error('feed http ' + r.status);
    const j = await r.json();
    if (!Array.isArray(j)) throw new Error('feed not a list');
    return j;
  } finally { clearTimeout(t); }
}
