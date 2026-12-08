// Aces in College: the weekly email about Lower Merion grads playing college basketball.
// Pure helpers (no network), used by api/college-weekly.js and tests/college.test.mjs.
//
// The data is the Alumni Tracker file, public/data/cl-alumni.json: one record per Central
// League grad, keyed by id, with games[] (date, opp, site H/A/N, then time OR result + url + box).
// The email only covers hs === "Lower Merion".
//
// The week: the last full Monday to Sunday before `today` (on a Monday, that's the 7 days that
// just ended), then the coming Monday to Sunday for "coming up".

import { findReunions, reunionOpponents, gameBadges, honorsOf } from '../src/shared/trackerLogic.js';

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[m]));
const asDate = (s) => new Date(s + 'T12:00:00Z');
export const addDays = (s, n) => { const d = asDate(s); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const shortDay = (s) => { const d = asDate(s); return `${DOW[d.getUTCDay()]} ${MON[d.getUTCMonth()]} ${d.getUTCDate()}`; };
const monthDay = (s) => { const d = asDate(s); return `${MON[d.getUTCMonth()]} ${d.getUTCDate()}`; };
const siteWord = (s) => (s === 'A' ? 'at' : 'vs');
const yy = (p) => (p.grad ? ` ’${String(p.grad).slice(-2)}` : '');
const one = (v) => (Math.round(v * 10) / 10).toFixed(1);
const safeUrl = (u) => (typeof u === 'string' && /^https:\/\/[^\s"<>]+$/.test(u) ? u : '');
const plural = (n, a, b) => `${n} ${n === 1 ? a : b}`;
const ptsWord = (n) => `${n ?? 0} ${Number(n) === 1 ? 'pt' : 'pts'}`;

// Eastern time parts for a moment: { date: 'YYYY-MM-DD', weekday: 0..6 (Sun=0), hour: 0..23 }.
export function easternParts(at = new Date()) {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short', hour: '2-digit', hourCycle: 'h23' });
  const o = {}; for (const p of f.formatToParts(at)) o[p.type] = p.value;
  return { date: `${o.year}-${o.month}-${o.day}`, weekday: DOW.indexOf(o.weekday), hour: Number(o.hour) };
}

// Last full Monday to Sunday before `today`, and the 7 days after it.
export function weekWindow(today) {
  const dow = asDate(today).getUTCDay();             // 0 = Sunday
  const back = dow === 0 ? 7 : dow;                    // days back to the most recent Sunday strictly before today
  const end = addDays(today, -back);
  return { start: addDays(end, -6), end, nextStart: addDays(end, 1), nextEnd: addDays(end, 7) };
}

const games = (p) => (Array.isArray(p.games) ? p.games : []);
const statBits = (b) => {
  const bits = [];
  if (b.min != null) bits.push(`${b.min} min`);
  if (b.fg) bits.push(`${b.fg} FG`);
  if (b.tp && b.tp !== '0-0') bits.push(`${b.tp} 3PT`);
  if (b.ft && b.ft !== '0-0') bits.push(`${b.ft} FT`);
  if (b.stl) bits.push(`${b.stl} stl`);
  if (b.blk) bits.push(`${b.blk} blk`);
  return bits.join(' · ');
};

// Everything the email says. Returns null when there's nothing to say (no Lower Merion grad
// played last week and none plays this week: the off season).
export function collegeWeekFor(allPlayers, today) {
  const w = weekWindow(today);
  const lm = (allPlayers || []).filter((p) => p && p.hs === 'Lower Merion');
  const reunions = findReunions((allPlayers || []).filter(Boolean));
  const lastName = (p) => p.name.split(' ').slice(-1)[0];
  const rows = lm.map((p) => {
    const badges = gameBadges(p);
    const foesMap = reunionOpponents(p, reunions);
    const foes = (g) => foesMap.get(`${g.date}|${g.opp}`) || [];
    const tags = (g) => [...(badges.get(`${g.date}|${g.opp}`) || []), ...(foes(g).length ? ['vs ' + foes(g).map(lastName).join(' and ')] : [])];
    const honors = honorsOf(p).filter((h) => h.date >= w.start && h.date <= w.end);
    const week = games(p).filter((g) => g.date >= w.start && g.date <= w.end);
    const next = games(p).filter((g) => g.date >= w.nextStart && g.date <= w.nextEnd && !g.result);
    const playedBoxes = week.filter((g) => g.box && !g.box.dnp).map((g) => g.box);
    const sum = (f) => playedBoxes.reduce((a, b) => a + (Number(b[f]) || 0), 0);
    const best = week.filter((g) => g.box && !g.box.dnp).sort((a, b) => (b.box.pts || 0) - (a.box.pts || 0))[0] || null;
    const gp = Number(p.gp) || 0;
    return {
      p, week, next, best, tags, foes, honors,
      played: playedBoxes.length,
      pts: sum('pts'), reb: sum('reb'), ast: sum('ast'),
      season: gp ? { gp, ppg: p.pts / gp, rpg: p.reb / gp, apg: p.ast / gp } : null,
    };
  });
  const anyWeek = rows.some((r) => r.week.length);
  const anyNext = rows.some((r) => r.next.length);
  if (!anyWeek && !anyNext) return null;
  rows.sort((a, b) => (b.week.length ? 1 : 0) - (a.week.length ? 1 : 0) || b.pts - a.pts || a.p.name.localeCompare(b.p.name));
  const top = rows.filter((r) => r.best).sort((a, b) => (b.best.box.pts || 0) - (a.best.box.pts || 0))[0] || null;
  const missing = rows.reduce((n, r) => n + r.week.filter((g) => !g.result || !g.box).length, 0);
  return {
    window: w,
    range: `${monthDay(w.start)} to ${monthDay(w.end)}`,
    rows,
    top,
    grads: rows.filter((r) => r.played).length,
    gamesPlayed: rows.reduce((n, r) => n + r.played, 0),
    missing,
  };
}

export function buildCollegeWeeklyEmail(d, siteUrl = 'https://www.aceshoops.com') {
  const site = String(siteUrl || 'https://www.aceshoops.com').replace(/\/+$/, '');
  const trackerUrl = `${site}/tracker`;
  const cell = 'padding:7px 0;border-top:1px solid #eee;vertical-align:top;font-size:14px;line-height:1.45';
  const resultColor = (r) => (r && r[0] === 'W' ? '#15803d' : r && r[0] === 'L' ? '#b91c1c' : '#555');

  const blocks = d.rows.map((r) => {
    const p = r.p;
    let gamesHtml = '';
    if (!r.week.length) {
      gamesHtml = `<tr><td colspan="2" style="${cell};color:#888">No games last week.</td></tr>`;
    } else {
      gamesHtml = r.week.map((g) => {
        const link = safeUrl(g.url);
        const res = g.result ? `<span style="color:${resultColor(g.result)};font-weight:700">${esc(g.result)}</span>` : '<span style="color:#888">result not posted yet</span>';
        const opp = `${siteWord(g.site)} ${esc(g.opp)}`;
        const left = `<div style="color:#777;font-size:12px">${esc(shortDay(g.date))}</div>${res} ${opp}${link ? ` <a href="${esc(link)}" style="color:#840036;font-size:12px">box score</a>` : ''}`;
        let right;
        if (!g.box) right = '<span style="color:#888">box score not in yet</span>';
        else if (g.box.dnp) right = '<span style="color:#888">did not play</span>';
        else right = `<strong>${ptsWord(g.box.pts)}</strong>, ${g.box.reb ?? 0} reb, ${g.box.ast ?? 0} ast<div style="color:#888;font-size:12px">${esc(statBits(g.box))}</div>`;
        const t = r.tags(g);
        const tagLine = t.length ? `<div style="margin-top:4px">${t.map((x) => `<span style="display:inline-block;font-size:11px;font-weight:700;letter-spacing:.5px;text-transform:uppercase;color:#8a6d1f;background:#fbf3dc;border:1px solid #ecd9a0;border-radius:10px;padding:1px 7px;margin:0 4px 2px 0">${esc(x)}</span>`).join('')}</div>` : '';
        return `<tr><td style="${cell};padding-right:10px">${left}${tagLine}</td><td style="${cell};text-align:right">${right}</td></tr>`;
      }).join('');
      if (r.played > 1) {
        gamesHtml += `<tr><td colspan="2" style="${cell};color:#555">Week: ${r.played} games, ${one(r.pts / r.played)} pts, ${one(r.reb / r.played)} reb, ${one(r.ast / r.played)} ast a game</td></tr>`;
      }
    }
    const season = r.season ? `Season: ${one(r.season.ppg)} PPG, ${one(r.season.rpg)} RPG, ${one(r.season.apg)} APG in ${plural(r.season.gp, 'game', 'games')}` : 'Season: hasn’t played yet';
    const next = r.next.length
      ? r.next.map((g) => {
        const f = r.foes(g);
        const reunion = f.length ? ` <span style="color:#8a6d1f;font-weight:700">Reunion: vs ${f.map((x) => `${esc(x.name)} (${esc(x.hs)}${esc(yy(x))})`).join(' and ')}</span>` : '';
        return `${esc(shortDay(g.date))} ${siteWord(g.site)} ${esc(g.opp)}${g.time && g.time !== 'TBA' ? `, ${esc(g.time)}` : ''}${reunion}`;
      }).join('<br>')
      : 'No games this week';
    const honorsHtml = r.honors.length ? `<div style="margin-top:8px;font-size:13px;color:#8a6d1f;font-weight:700">${r.honors.map((h) => esc(h.text)).join('<br>')}</div>` : '';
    const photo = p.photo && /^\/[\w\/.-]+$/.test(p.photo) ? `<img src="${esc(site + p.photo)}" width="48" height="48" alt="" style="width:48px;height:48px;border-radius:50%;object-fit:cover;vertical-align:middle;margin-right:12px;border:2px solid #c9a44a">` : '';
    return `
      <div style="margin:20px 0 0;padding:16px 0 0;border-top:3px solid #840036">
        <table style="border-collapse:collapse"><tr>${photo ? `<td style="vertical-align:middle;padding:0">${photo}</td>` : ''}<td style="vertical-align:middle;padding:0">
        <div style="font-size:17px;font-weight:700;color:#840036">${esc(p.name)}<span style="color:#999;font-weight:400">${esc(yy(p))}</span></div>
        <div style="color:#555;font-size:13px;margin-top:2px">${esc(p.college)} (${esc(p.division)})${p.cls ? ` · ${esc(p.cls)}` : ''}${p.num ? ` · #${esc(p.num)}` : ''}</div>
        </td></tr></table>
        ${honorsHtml}
        <table style="width:100%;border-collapse:collapse;margin-top:8px">${gamesHtml}</table>
        <div style="color:#777;font-size:12.5px;margin-top:6px">${esc(season)}</div>
        <div style="margin-top:10px;font-size:13px;line-height:1.6"><span style="font-weight:700;color:#222">Coming up:</span><br><span style="color:#444">${next}</span></div>
      </div>`;
  }).join('');

  const topLine = d.top
    ? `Top night: ${esc(d.top.p.name)}, ${d.top.best.box.pts} points ${siteWord(d.top.best.site)} ${esc(d.top.best.opp)} for ${esc(d.top.p.college)}.`
    : '';
  const intro = d.gamesPlayed
    ? `${plural(d.grads, 'Lower Merion grad', 'Lower Merion grads')} played ${plural(d.gamesPlayed, 'game', 'games')} last week (${esc(d.range)}). ${topLine}`
    : `No Lower Merion grad played last week (${esc(d.range)}). Here's who plays this week.`;
  const missingNote = d.missing ? `<p style="color:#999;font-size:12px;line-height:1.6;margin:14px 0 0">${plural(d.missing, 'game from last week doesn’t', 'games from last week don’t')} have a box score yet. The Alumni Tracker adds them each morning.</p>` : '';

  const inner = `
    <h2 style="margin:0 0 6px;font-size:21px">Aces in College: ${esc(d.range)}</h2>
    <p style="color:#555;line-height:1.6;margin:0">${intro}</p>
    ${blocks}
    ${missingNote}
    <p style="margin:22px 0 0;font-size:14px"><a href="${esc(trackerUrl)}" style="display:inline-block;background:#840036;color:#fff;text-decoration:none;font-weight:700;padding:11px 18px;border-radius:8px">See every Central League grad on the Alumni Tracker</a></p>
    <p style="color:#999;font-size:12px;line-height:1.6;margin:16px 0 0">Every stat comes from the college's official athletics site. Sent every Monday morning during the season.</p>`;
  const html = `
    <div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:0 auto;color:#222">
      <div style="background:#840036;color:#fff;padding:22px 24px;border-radius:12px 12px 0 0">
        <div style="font-weight:800;letter-spacing:3px;font-size:20px">LOWER MERION ACES</div>
        <div style="color:#f0d0d6;font-size:12px;letter-spacing:1px;margin-top:2px">ACES IN COLLEGE · WEEKLY</div>
      </div>
      <div style="border:1px solid #eee;border-top:none;padding:24px;border-radius:0 0 12px 12px">${inner}</div>
    </div>`;

  const subject = d.top
    ? `Aces in College, ${d.range}: ${d.top.p.name} ${ptsWord(d.top.best.box.pts)}`
    : `Aces in College, ${d.range}`;

  const text = [
    `Aces in College: ${d.range}`,
    '',
    intro.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&'),
    ...d.rows.flatMap((r) => [
      '',
      `${r.p.name}${yy(r.p)}, ${r.p.college} (${r.p.division})`,
      ...(r.week.length ? r.week.map((g) => `  ${shortDay(g.date)} ${g.result || 'result not posted'} ${siteWord(g.site)} ${g.opp}: ${!g.box ? 'box score not in yet' : g.box.dnp ? 'did not play' : `${ptsWord(g.box.pts)}, ${g.box.reb ?? 0} reb, ${g.box.ast ?? 0} ast`}`) : ['  No games last week.']),
      `  Coming up: ${r.next.length ? r.next.map((g) => `${shortDay(g.date)} ${siteWord(g.site)} ${g.opp}${g.time && g.time !== 'TBA' ? ` ${g.time}` : ''}`).join('; ') : 'no games this week'}`,
    ]),
    '',
    `Every Central League grad: ${trackerUrl}`,
  ].join('\n');

  return { subject, html, text };
}
