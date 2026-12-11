// Central League Game Day email: every game a Central League team plays today, built the morning
// of. Adam, 12/10/26: "I want an email with the central league games for the day. Gameday email.
// Make it look nice. Sent to all coaches."
//
// Pure helpers (no network), used by api/gameday-email.js and tests/gameday.test.mjs. The games
// and the table both come from Beyond the Arc's feed (api/_btafeed.js), the same source as
// /standings and the team pop-ups, so the email always agrees with the site. The email itself
// never names the source (Adam, 12/10/26).
import { seasonGames, seasonOf, standingsFromFeed, CL_TEAMS } from './_standings.js';
import { esc } from './_college.js';
import { isoOf } from './_btafeed.js';

// Team look (kept in step with centralLeagueTeams in src/shared/index.jsx, which is JSX the API
// can't import). Logos are the small email copies in public/email-logos/.
export const TEAM_INFO = {
  'Lower Merion': { mascot: 'Aces', color: '#840036' },
  'Conestoga': { mascot: 'Pioneers', color: '#003366' },
  'Garnet Valley': { mascot: 'Jaguars', color: '#8B0000' },
  'Harriton': { mascot: 'Rams', color: '#1E4D2B' },
  'Haverford': { mascot: 'Fords', color: '#CC0000' },
  'Marple Newtown': { mascot: 'Tigers', color: '#FF6600' },
  'Penncrest': { mascot: 'Lions', color: '#003087' },
  'Radnor': { mascot: 'Raptors', color: '#006400' },
  'Ridley': { mascot: 'Green Raiders', color: '#006633' },
  'Springfield': { mascot: 'Cougars', color: '#0033A0' },
  'Strath Haven': { mascot: 'Panthers', color: '#800020' },
  'Upper Darby': { mascot: 'Royals', color: '#4B0082' },
};
const EXTRA_LOGOS = ['Chester', 'Coatesville', 'William Allen'];
const slug = (n) => String(n).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const hasLogo = (n) => !!TEAM_INFO[n] || EXTRA_LOGOS.includes(n);
const HOME_GYM = { 'Lower Merion': 'Kobe Bryant Gymnasium' };
const ACES = 'Lower Merion';

const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DOW = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const asDate = (s) => new Date(s + 'T12:00:00Z');
export const longDay = (s) => { const d = asDate(s); return `${DOW[d.getUTCDay()]}, ${MON[d.getUTCMonth()]} ${d.getUTCDate()}`; };
const shortDay = (s) => { const d = asDate(s); return `${DOW[d.getUTCDay()].slice(0, 3)} ${MON[d.getUTCMonth()].slice(0, 3)} ${d.getUTCDate()}`; };
// "7:00 PM" -> 1140 minutes; TBA or junk -> null
export function tipMinutes(t) {
  const m = /^(\d{1,2}):(\d{2})\s*([AP])M$/i.exec(String(t || '').trim());
  if (!m) return null;
  return ((Number(m[1]) % 12) + (m[3].toUpperCase() === 'P' ? 12 : 0)) * 60 + Number(m[2]);
}
const shortTime = (t) => (tipMinutes(t) == null ? 'Time TBA' : String(t).trim().replace(':00 ', ' '));
const pct = (w, l) => (w + l ? w / (w + l) : 0);
const rec = (r) => (r ? `${r.confW}-${r.confL} league, ${r.w}-${r.l} overall` : '');
const initials = (n) => String(n).split(/\s+/).filter((w) => /^[A-Za-z]/.test(w)).slice(0, 2).map((w) => w[0].toUpperCase()).join('') || '?';

// The table in the order /standings shows it: league pct, league wins, Lower Merion first among
// teams tied on that (Adam, 12/10/26), then name.
export function sortedTable(table) {
  const lmFirst = (t) => (t.team === ACES ? 1 : 0);
  return CL_TEAMS.map((team) => ({ team, ...table[team] })).sort((a, b) =>
    pct(b.confW, b.confL) - pct(a.confW, a.confL) || b.confW - a.confW || lmFirst(b) - lmFirst(a) || a.team.localeCompare(b.team));
}

// What the email says for `date` (YYYY-MM-DD, Eastern). null when no Central League team plays.
// acesGames: the Aces' own schedule (/aces-games.json, built from the site's Schedule page). Its
// time and gym win for the Aces' game, and a game only it has is added (12/10/26: the Dec 15
// Haverford game was 6:00 PM on the site and 7:00 PM in the league feed).
export function gamedayFor(rows, date, acesGames = []) {
  const season = seasonOf(date);
  const all = seasonGames(rows, season);
  const today = all.filter((g) => g.date === date);
  const mine = (Array.isArray(acesGames) ? acesGames : []).filter((a) =>
    a && typeof a.iso === 'string' && a.iso.slice(0, 10) === date && typeof a.opp === 'string' && tipMinutes(a.time) != null);
  for (const a of mine.slice(0, 1)) {
    const venue = String(a.venue || '').slice(0, 80);
    const g = today.find((x) => x.away === ACES || x.home === ACES);
    if (g) { g.time = a.time; if (venue) g.venue = venue; if (a.neutral) g.neutral = true; }
    else {
      today.push({ date, time: a.time, away: a.home ? a.opp : ACES, home: a.home ? ACES : a.opp, as: null, hs: null,
        final: false, league: !!a.conf && CL_TEAMS.includes(a.opp), loc: venue, venue, neutral: !!a.neutral });
    }
  }
  if (!today.length) return null;
  // the table going into today: every final before today
  const before = (Array.isArray(rows) ? rows : []).filter((r) => r && (isoOf(r.Date) || '9999') < date);
  const table = standingsFromFeed(before, season);
  const unbeaten = (n) => table[n] && table[n].confL === 0 && table[n].confW > 0;
  const games = today.map((g) => ({
    ...g,
    aces: g.away === ACES || g.home === ACES,
    tag: g.league && unbeaten(g.away) && unbeaten(g.home) ? 'Both unbeaten in the league' : '',
  })).sort((a, b) =>
    Number(b.aces) - Number(a.aces) || Number(b.league) - Number(a.league) ||
    (tipMinutes(a.time) ?? 9999) - (tipMinutes(b.time) ?? 9999) || a.home.localeCompare(b.home));
  const played = Object.values(table).some((r) => r.w + r.l > 0);
  return {
    date, season, games, table, played,
    standings: sortedTable(table),
    asOf: (all.filter((g) => g.final && g.date < date).pop() || {}).date || null,
  };
}

// ---- the email ----------------------------------------------------------------------------
const MAROON = '#840036', GOLD = '#c9a44a', INK = '#1a1a1a', MUTED = '#6b6b6b', LINE = '#ece7e3';
const FONT = "font-family:'Helvetica Neue',Helvetica,Arial,sans-serif";
const HEAVY = "font-family:'Arial Black','Helvetica Neue',Arial,sans-serif;font-weight:900";

function crest(site, name, size, { ring = '#ffffff' } = {}) {
  const inner = Math.round(size * 0.78);
  const box = `width:${size}px;height:${size}px;border-radius:50%;background:${ring};text-align:center;vertical-align:middle;line-height:${size}px`;
  if (hasLogo(name)) {
    return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate"><tr><td style="${box};border:1px solid #e6e0dc"><img src="${esc(site)}/email-logos/${slug(name)}.png" width="${inner}" height="${inner}" alt="${esc(name)}" style="display:inline-block;vertical-align:middle;width:${inner}px;height:${inner}px;border:0"></td></tr></table>`;
  }
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate"><tr><td style="${box};background:#efebe8;border:1px solid #e6e0dc;color:#55504c;${FONT};font-weight:700;font-size:${Math.round(size * 0.34)}px">${esc(initials(name))}</td></tr></table>`;
}

function placeLine(g) {
  if (g.venue) return g.venue;   // the Aces' own schedule
  if (HOME_GYM[g.home] && (!g.loc || g.loc === g.home)) return HOME_GYM[g.home];
  if (!g.loc || g.loc === g.home) return TEAM_INFO[g.home] ? `${g.home} HS` : g.home;
  return g.loc;   // a neutral site
}

// The Aces' game, big, at the top.
function featured(site, g, table) {
  const side = (n) => {
    const info = TEAM_INFO[n];
    return `<td width="40%" align="center" valign="top" style="padding:0 4px">
      ${crest(site, n, 76)}
      <div style="${HEAVY};color:#ffffff;font-size:17px;line-height:1.15;letter-spacing:.5px;text-transform:uppercase;margin-top:10px">${esc(n)}</div>
      ${info ? `<div style="${FONT};color:#f1d9a3;font-size:13px;margin-top:3px">${esc(info.mascot)}</div>` : ''}
      ${table[n] ? `<div style="${FONT};color:rgba(255,255,255,.72);font-size:12px;margin-top:4px">${esc(rec(table[n]))}</div>` : ''}
    </td>`;
  };
  return `
  <tr><td style="background:${MAROON};padding:22px 18px 22px">
    <div style="${FONT};color:${GOLD};font-size:11px;font-weight:700;letter-spacing:3px;text-align:center">THE ACES ${g.league ? 'IN LEAGUE PLAY' : 'TODAY'}</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:16px"><tr>
      ${side(g.away)}
      <td width="20%" align="center" valign="middle" style="padding:0 2px">
        <div style="${HEAVY};color:${GOLD};font-size:20px;letter-spacing:1px">${g.neutral ? 'VS' : 'AT'}</div>
      </td>
      ${side(g.home)}
    </tr></table>
    <table role="presentation" align="center" cellpadding="0" cellspacing="0" border="0" style="margin:18px auto 0"><tr>
      <td style="background:#ffffff;border-radius:999px;padding:9px 18px;${FONT};font-size:14px;font-weight:700;color:${MAROON};text-align:center">${esc(shortTime(g.time))}<span style="color:#b9a9ae;font-weight:400">&nbsp;&nbsp;|&nbsp;&nbsp;</span>${esc(placeLine(g))}</td>
    </tr></table>
  </td></tr>`;
}

// One game as two stacked team lines with the tip time on the right (a TV listings look).
function gameCard(site, g, table) {
  const line = (n, top) => {
    // record only (the mascot made the line wrap on a phone); a team outside the league gets its name alone
    const sub = table[n] ? `${table[n].confW}-${table[n].confL} league · ${table[n].w}-${table[n].l} overall` : '';
    return `<tr>
      <td width="46" valign="middle" style="padding:${top ? '0 0 8px' : '0'}">${crest(site, n, 38)}</td>
      <td valign="middle" style="padding:${top ? '0 0 8px 10px' : '0 0 0 10px'}">
        <div style="${FONT};font-size:15px;font-weight:700;color:${INK};line-height:1.25">${top ? '' : `<span style="color:${MUTED};font-weight:400;font-size:12px">${g.neutral ? 'vs' : 'at'}&nbsp;</span>`}${esc(n)}</div>
        ${sub ? `<div style="${FONT};font-size:12px;color:${MUTED};line-height:1.35;margin-top:1px">${esc(sub)}</div>` : ''}
      </td>
    </tr>`;
  };
  const chip = g.tag ? `<div style="margin-top:10px"><span style="display:inline-block;${FONT};font-size:10.5px;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:#7a5b12;background:#fbf2da;border:1px solid #edd9a2;border-radius:999px;padding:3px 10px">${esc(g.tag)}</span></div>` : '';
  return `
  <tr><td style="padding:0 18px 10px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid ${LINE};border-radius:12px;border-collapse:separate;background:#ffffff">
      <tr><td style="padding:14px 14px 12px;border-left:4px solid ${g.league ? MAROON : '#cfc6c0'};border-radius:12px 0 0 12px">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
          <td valign="middle"><table role="presentation" cellpadding="0" cellspacing="0" border="0">${line(g.away, true)}${line(g.home, false)}</table></td>
          <td width="58" align="right" valign="middle" style="padding-left:6px">
            <div style="${HEAVY};font-size:18px;color:${INK};white-space:nowrap">${esc(shortTime(g.time).replace(/ (AM|PM)$/, ''))}</div>
            <div style="${FONT};font-size:11px;color:${MUTED};letter-spacing:1px">${esc((shortTime(g.time).match(/(AM|PM)$/) || [''])[0])}</div>
          </td>
        </tr></table>
        <div style="${FONT};font-size:12px;color:${MUTED};margin-top:10px;padding-top:9px;border-top:1px dashed ${LINE}">${esc(placeLine(g))}</div>
        ${chip}
      </td></tr>
    </table>
  </td></tr>`;
}

function sectionHead(text, note) {
  return `<tr><td style="padding:24px 18px 12px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
      <td style="${FONT};font-size:12px;font-weight:700;letter-spacing:2.5px;color:${MAROON};text-transform:uppercase">${esc(text)}</td>
      ${note ? `<td align="right" style="${FONT};font-size:12px;color:${MUTED}">${esc(note)}</td>` : ''}
    </tr></table>
  </td></tr>`;
}

function standingsTable(site, d) {
  const th = `${FONT};font-size:10px;font-weight:700;letter-spacing:1px;color:${MUTED};text-transform:uppercase;padding:0 4px 8px;border-bottom:2px solid ${INK}`;
  const rows = d.standings.map((t, i) => {
    const lm = t.team === ACES;
    const td = `${FONT};font-size:13.5px;color:${INK};padding:8px 4px;border-bottom:1px solid ${LINE}${lm ? `;background:#fbf0f3;font-weight:700` : ''}`;
    const streak = t.streak ? `<span style="color:${t.streak[0] === 'W' ? '#15803d' : '#b91c1c'};font-weight:700">${esc(t.streak)}</span>` : '';
    return `<tr>
      <td style="${td};color:${MUTED};width:18px">${i + 1}</td>
      <td width="22" style="${td};padding-right:2px"><img src="${esc(site)}/email-logos/${slug(t.team)}.png" width="20" height="20" alt="" style="display:block;width:20px;height:20px;border:0"></td>
      <td style="${td};white-space:nowrap">${esc(t.team)}</td>
      <td align="center" style="${td}">${t.confW}-${t.confL}</td>
      <td align="center" style="${td};color:${lm ? INK : MUTED}">${t.w}-${t.l}</td>
      <td align="center" style="${td}">${streak}</td>
    </tr>`;
  }).join('');
  return `<tr><td style="padding:0 18px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse">
      <tr><th align="left" style="${th}">#</th><th align="left" colspan="2" style="${th}">Team</th><th style="${th}">League</th><th style="${th}">Overall</th><th style="${th}">Strk</th></tr>
      ${rows}
    </table>
  </td></tr>`;
}

export function buildGamedayEmail(d, siteUrl = 'https://www.aceshoops.com') {
  const site = String(siteUrl || 'https://www.aceshoops.com').replace(/\/+$/, '');
  const aces = d.games.find((g) => g.aces);
  const league = d.games.filter((g) => !g.aces && g.league);
  const other = d.games.filter((g) => !g.aces && !g.league);
  const nLeague = d.games.filter((g) => g.league).length;
  const late = d.games.every((g) => (tipMinutes(g.time) ?? 1140) >= 17 * 60);
  const when = late ? 'tonight' : 'today';
  const countLine = nLeague
    ? `${nLeague} league ${nLeague === 1 ? 'game' : 'games'} ${when}${d.games.length > nLeague ? `, plus ${d.games.length - nLeague} more` : ''}`
    : `${d.games.length} ${d.games.length === 1 ? 'game' : 'games'} ${when}`;

  const vsWord = aces ? (aces.neutral ? `vs ${aces.home === ACES ? aces.away : aces.home}` : aces.home === ACES ? `host ${aces.away}` : `at ${aces.home}`) : '';
  const subject = aces
    ? `Central League Game Day, ${shortDay(d.date)}: Aces ${vsWord}${tipMinutes(aces.time) != null ? ` at ${shortTime(aces.time)}` : ''}`
    : `Central League Game Day, ${shortDay(d.date)}: ${countLine}`;

  const header = `
  <tr><td style="background:#14000a;padding:26px 22px 22px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
      <td valign="middle">
        <div style="${FONT};color:${GOLD};font-size:11px;font-weight:700;letter-spacing:3px">CENTRAL LEAGUE</div>
        <div style="${HEAVY};color:#ffffff;font-size:36px;line-height:1;letter-spacing:1px;margin-top:6px">GAME DAY</div>
        <div style="${FONT};color:#e9dfe2;font-size:14px;margin-top:10px">${esc(longDay(d.date))}</div>
        <div style="${FONT};color:#a8939a;font-size:12.5px;margin-top:2px">${esc(countLine.charAt(0).toUpperCase() + countLine.slice(1))}</div>
      </td>
      <td width="74" align="right" valign="middle"><img src="${esc(site)}/email-logos/lower-merion.png" width="70" height="70" alt="Lower Merion Aces" style="width:70px;height:70px;border:0"></td>
    </tr></table>
  </td></tr>
  <tr><td style="background:${GOLD};height:4px;line-height:4px;font-size:0">&nbsp;</td></tr>`;

  const body = [
    aces ? featured(site, aces, d.table) : '',
    league.length ? sectionHead(aces ? 'Around the league' : 'League games', `${league.length} ${league.length === 1 ? 'game' : 'games'}`) + league.map((g) => gameCard(site, g, d.table)).join('') : '',
    other.length ? sectionHead(aces || league.length ? 'Also today' : `Today's games`, 'Non-league') + other.map((g) => gameCard(site, g, d.table)).join('') : '',
    d.played ? sectionHead('The standings', d.asOf ? `Through ${shortDay(d.asOf)}` : '') + standingsTable(site, d) : '',
    `<tr><td align="center" style="padding:24px 18px 6px">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td style="background:${MAROON};border-radius:10px">
        <a href="${esc(site)}/standings" style="display:inline-block;padding:13px 22px;${FONT};font-size:14px;font-weight:700;color:#ffffff;text-decoration:none">See the live standings</a>
      </td></tr></table>
    </td></tr>`,
    `<tr><td style="padding:14px 22px 24px;${FONT};font-size:11.5px;line-height:1.6;color:#9a918c;text-align:center">Sent the morning of every day a Central League team plays.</td></tr>`,
  ].join('');

  const html = `<div style="margin:0;padding:18px 8px;background:#f1edea">
  <table role="presentation" align="center" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;margin:0 auto;background:#ffffff;border-radius:16px;overflow:hidden;border-collapse:separate">
    ${header}
    ${body}
  </table>
</div>`;

  const teamText = (n) => `${n}${d.table[n] ? ` (${rec(d.table[n])})` : ''}`;
  const gameText = (g) => `${shortTime(g.time)}: ${teamText(g.away)} ${g.neutral ? 'vs' : 'at'} ${teamText(g.home)}, ${placeLine(g)}${g.tag ? `. ${g.tag}` : ''}`;
  const text = [
    `CENTRAL LEAGUE GAME DAY: ${longDay(d.date)}`,
    countLine.charAt(0).toUpperCase() + countLine.slice(1),
    ...(aces ? ['', 'THE ACES', gameText(aces)] : []),
    ...(league.length ? ['', aces ? 'AROUND THE LEAGUE' : 'LEAGUE GAMES', ...league.map(gameText)] : []),
    ...(other.length ? ['', aces || league.length ? 'ALSO TODAY (NON-LEAGUE)' : "TODAY'S GAMES (NON-LEAGUE)", ...other.map(gameText)] : []),
    ...(d.played ? ['', `STANDINGS${d.asOf ? ` THROUGH ${shortDay(d.asOf).toUpperCase()}` : ''}`, ...d.standings.map((t, i) => `${i + 1}. ${t.team} ${t.confW}-${t.confL} (${t.w}-${t.l})${t.streak ? ` ${t.streak}` : ''}`)] : []),
    '',
    `Live standings and every team's schedule: ${site}/standings`,
  ].join('\n');

  return { subject, html, text };
}

// ---- the night's final scores ---------------------------------------------------------------
// Adam, 12/10/26: "Send me an email that looks really nice with all the final scores from Central
// league tonight". Same look as Game Day; records and the table are AFTER the night's games.

// Every game a Central League team played on `date`, with the table after them. null: no games.
export function finalsFor(rows, date, acesGames = []) {
  const season = seasonOf(date);
  const today = seasonGames(rows, season).filter((g) => g.date === date);
  if (!today.length) return null;
  const mine = (Array.isArray(acesGames) ? acesGames : []).find((a) => a && typeof a.iso === 'string' && a.iso.slice(0, 10) === date);
  const upTo = (Array.isArray(rows) ? rows : []).filter((r) => r && (isoOf(r.Date) || '9999') <= date);
  const table = standingsFromFeed(upTo, season);
  const games = today.map((g) => {
    const aces = g.away === ACES || g.home === ACES;
    const venue = aces && mine ? String(mine.venue || '').slice(0, 80) : '';
    const winner = g.final ? (g.as > g.hs ? g.away : g.home) : null;
    const w = winner && table[winner];
    // a league winner with no league losses after two or more league games
    const tag = g.league && w && w.confL === 0 && w.confW >= 2 ? `${winner} stays unbeaten` : '';
    return { ...g, ...(venue ? { venue } : {}), aces, winner, tag };
  }).sort((a, b) =>
    Number(b.aces) - Number(a.aces) || Number(b.league) - Number(a.league) || Number(b.final) - Number(a.final) ||
    (tipMinutes(a.time) ?? 9999) - (tipMinutes(b.time) ?? 9999) || a.home.localeCompare(b.home));
  return { date, season, games, table, standings: sortedTable(table), allFinal: games.every((g) => g.final) };
}

const LOSER = '#a39a95';

// The Aces' result, big, at the top.
function featuredFinal(site, g, table, fresh) {
  const won = g.final && g.winner === ACES;
  const side = (n) => `<td width="40%" align="center" valign="top" style="padding:0 4px">
      ${crest(site, n, 72)}
      <div style="${HEAVY};color:#ffffff;font-size:16px;line-height:1.15;letter-spacing:.5px;text-transform:uppercase;margin-top:10px">${esc(n)}</div>
      ${table[n] ? `<div style="${FONT};color:rgba(255,255,255,.72);font-size:12px;margin-top:4px">${esc(rec(table[n]))}</div>` : ''}
    </td>`;
  // the scores get their own row so they line up even when one name takes two lines
  const pts = (n, p) => `<td width="40%" align="center" valign="bottom" style="padding:12px 4px 0;${HEAVY};font-size:46px;line-height:1;color:${g.final && g.winner === n ? GOLD : 'rgba(255,255,255,.55)'}">${g.final ? p : '&nbsp;'}</td>`;
  const kicker = !g.final ? 'THE ACES' : won ? 'ACES WIN' : 'ACES FALL';
  return `
  <tr><td style="background:${MAROON};padding:22px 18px 22px">
    ${fresh ? `<div style="text-align:center;margin-bottom:10px"><span style="display:inline-block;${FONT};font-size:10.5px;font-weight:700;letter-spacing:1.5px;color:${MAROON};background:${GOLD};border-radius:999px;padding:3px 11px">JUST IN</span></div>` : ''}
    <div style="${FONT};color:${GOLD};font-size:11px;font-weight:700;letter-spacing:3px;text-align:center">${kicker}${g.league ? ' IN LEAGUE PLAY' : ''}</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:16px"><tr>
      ${side(g.away)}
      <td width="20%" align="center" valign="middle" style="padding:0 2px">
        <div style="${HEAVY};color:${GOLD};font-size:18px;letter-spacing:1px">${g.neutral ? 'VS' : 'AT'}</div>
      </td>
      ${side(g.home)}
    </tr><tr>
      ${pts(g.away, g.as)}<td width="20%"></td>${pts(g.home, g.hs)}
    </tr></table>
    <table role="presentation" align="center" cellpadding="0" cellspacing="0" border="0" style="margin:18px auto 0"><tr>
      <td style="background:#ffffff;border-radius:999px;padding:9px 18px;${FONT};font-size:14px;font-weight:700;color:${MAROON};text-align:center">${g.final ? 'Final' : 'Score not in yet'}<span style="color:#b9a9ae;font-weight:400">&nbsp;&nbsp;|&nbsp;&nbsp;</span>${esc(placeLine(g))}</td>
    </tr></table>
  </td></tr>`;
}

// One final: two team lines, the score on the right, the winner in bold.
function finalCard(site, g, table, fresh) {
  const line = (n, pts, top) => {
    const win = g.final && g.winner === n;
    const sub = table[n] ? `${table[n].confW}-${table[n].confL} league · ${table[n].w}-${table[n].l} overall` : '';
    const pad = top ? '0 0 9px' : '0';
    return `<tr>
      <td width="46" valign="middle" style="padding:${pad}">${crest(site, n, 38)}</td>
      <td valign="middle" style="padding:${top ? '0 0 9px 10px' : '0 0 0 10px'}">
        <div style="${FONT};font-size:15px;font-weight:${win || !g.final ? 700 : 400};color:${win || !g.final ? INK : '#5f5853'};line-height:1.25">${top ? '' : `<span style="color:${MUTED};font-weight:400;font-size:12px">${g.neutral ? 'vs' : 'at'}&nbsp;</span>`}${esc(n)}</div>
        ${sub ? `<div style="${FONT};font-size:12px;color:${MUTED};line-height:1.35;margin-top:1px">${esc(sub)}</div>` : ''}
      </td>
      <td width="52" align="right" valign="middle" style="padding:${pad};${HEAVY};font-size:24px;line-height:1;color:${win ? INK : LOSER};white-space:nowrap">${g.final ? pts : ''}</td>
    </tr>`;
  };
  const chip = g.tag ? `<div style="margin-top:10px"><span style="display:inline-block;${FONT};font-size:10.5px;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:#7a5b12;background:#fbf2da;border:1px solid #edd9a2;border-radius:999px;padding:3px 10px">${esc(g.tag)}</span></div>` : '';
  const status = g.final
    ? `<span style="color:${INK};font-weight:700;letter-spacing:1px">FINAL</span>${fresh ? `&nbsp;&nbsp;<span style="display:inline-block;font-size:10px;font-weight:700;letter-spacing:1px;color:${MAROON};background:#fbf2da;border:1px solid #edd9a2;border-radius:999px;padding:1px 8px">JUST IN</span>` : ''}`
    : `<span style="color:#b45309;font-weight:700">Score not in yet</span>`;
  return `
  <tr><td style="padding:0 18px 10px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid ${LINE};border-radius:12px;border-collapse:separate;background:#ffffff">
      <tr><td style="padding:14px 14px 12px;border-left:4px solid ${g.league ? MAROON : '#cfc6c0'};border-radius:12px 0 0 12px">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${line(g.away, g.as, true)}${line(g.home, g.hs, false)}</table>
        <div style="${FONT};font-size:12px;color:${MUTED};margin-top:10px;padding-top:9px;border-top:1px dashed ${LINE}">${status}&nbsp;&nbsp;·&nbsp;&nbsp;${esc(placeLine(g))}</div>
        ${chip}
      </td></tr>
    </table>
  </td></tr>`;
}

// opts.live: the score alert (api/cl-finals.js): the same subject all night so the mail app keeps the
// night in one thread, and opts.fresh ([{away, home}]) marks the games that just posted (Adam, 12/10:
// "do it in the format how you did it with the final email ... then just keep adding to it as they come in").
export function buildFinalsEmail(d, siteUrl = 'https://www.aceshoops.com', opts = {}) {
  const site = String(siteUrl || 'https://www.aceshoops.com').replace(/\/+$/, '');
  const low = (x) => String(x || '').toLowerCase();
  const freshList = Array.isArray(opts.fresh) ? opts.fresh : [];
  const isFresh = (g) => g.final && freshList.some((f) => f && low(f.away) === low(g.away) && low(f.home) === low(g.home));
  const lineOf = (g) => `${g.winner === g.away ? g.away : g.home} ${Math.max(g.as, g.hs)}, ${g.winner === g.away ? g.home : g.away} ${Math.min(g.as, g.hs)}`;
  const justIn = d.games.filter(isFresh);
  const aces = d.games.find((g) => g.aces);
  const league = d.games.filter((g) => !g.aces && g.league);
  const other = d.games.filter((g) => !g.aces && !g.league);
  const nLeague = d.games.filter((g) => g.league).length;
  const nFinal = d.games.filter((g) => g.final).length;
  const dow = longDay(d.date).split(',')[0];
  const countLine = (nLeague
    ? `${nLeague} league ${nLeague === 1 ? 'game' : 'games'}${d.games.length > nLeague ? `, plus ${d.games.length - nLeague} more` : ''}`
    : `${d.games.length} ${d.games.length === 1 ? 'game' : 'games'}`) + (nFinal < d.games.length ? `, ${nFinal} final so far` : '');

  const other1 = aces ? (aces.home === ACES ? aces.away : aces.home) : '';
  const acesLine = !aces ? '' : !aces.final ? `Aces ${aces.neutral ? 'vs' : aces.home === ACES ? 'vs' : 'at'} ${other1}`
    : aces.winner === ACES ? `Aces beat ${other1} ${Math.max(aces.as, aces.hs)}-${Math.min(aces.as, aces.hs)}`
    : `Aces fall to ${other1} ${Math.max(aces.as, aces.hs)}-${Math.min(aces.as, aces.hs)}`;
  const subject = opts.live ? `Central League Final Scores, ${shortDay(d.date)}` : `Central League Final Scores, ${shortDay(d.date)}: ${acesLine || countLine}`;

  const header = `
  <tr><td style="background:#14000a;padding:26px 22px 22px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
      <td valign="middle">
        <div style="${FONT};color:${GOLD};font-size:11px;font-weight:700;letter-spacing:3px">CENTRAL LEAGUE</div>
        <div style="${HEAVY};color:#ffffff;font-size:34px;line-height:1;letter-spacing:1px;margin-top:6px">FINAL SCORES</div>
        <div style="${FONT};color:#e9dfe2;font-size:14px;margin-top:10px">${esc(longDay(d.date))}</div>
        <div style="${FONT};color:#a8939a;font-size:12.5px;margin-top:2px">${esc(countLine.charAt(0).toUpperCase() + countLine.slice(1))}</div>
      </td>
      <td width="74" align="right" valign="middle"><img src="${esc(site)}/email-logos/lower-merion.png" width="70" height="70" alt="Lower Merion Aces" style="width:70px;height:70px;border:0"></td>
    </tr></table>
  </td></tr>
  <tr><td style="background:${GOLD};height:4px;line-height:4px;font-size:0">&nbsp;</td></tr>` +
  (justIn.length ? `
  <tr><td style="background:#fbf2da;padding:12px 22px;border-bottom:1px solid #edd9a2;${FONT};font-size:14px;color:#5a4410"><span style="font-weight:700;letter-spacing:1.5px;font-size:11px;color:${MAROON}">JUST IN</span>&nbsp;&nbsp;${justIn.map((g) => `<b style="color:${INK}">${esc(lineOf(g))}</b>`).join('<br>')}</td></tr>` : '');

  const body = [
    aces ? featuredFinal(site, aces, d.table, isFresh(aces)) : '',
    league.length ? sectionHead(aces ? 'Around the league' : 'League games', `${league.length} ${league.length === 1 ? 'game' : 'games'}`) + league.map((g) => finalCard(site, g, d.table, isFresh(g))).join('') : '',
    other.length ? sectionHead(aces || league.length ? 'Also played' : 'The games', 'Non-league') + other.map((g) => finalCard(site, g, d.table, isFresh(g))).join('') : '',
    sectionHead('The standings', `After ${dow}`) + standingsTable(site, d),
    `<tr><td align="center" style="padding:24px 18px 6px">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td style="background:${MAROON};border-radius:10px">
        <a href="${esc(site)}/standings" style="display:inline-block;padding:13px 22px;${FONT};font-size:14px;font-weight:700;color:#ffffff;text-decoration:none">See the live standings</a>
      </td></tr></table>
    </td></tr>`,
    `<tr><td style="padding:14px 22px 24px;${FONT};font-size:11.5px;line-height:1.6;color:#9a918c;text-align:center">${opts.live ? 'A new copy comes each time another score posts. The newest one has them all.' : `Central League final scores, ${esc(longDay(d.date))}.`}</td></tr>`,
  ].join('');

  const html = `<div style="margin:0;padding:18px 8px;background:#f1edea">
  <table role="presentation" align="center" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;margin:0 auto;background:#ffffff;border-radius:16px;overflow:hidden;border-collapse:separate">
    ${header}
    ${body}
  </table>
</div>`;

  const teamText = (n) => `${n}${d.table[n] ? ` (${rec(d.table[n])})` : ''}`;
  const gameText = (g) => g.final
    ? `${g.winner === g.away ? teamText(g.away) : teamText(g.home)} ${Math.max(g.as, g.hs)}, ${g.winner === g.away ? teamText(g.home) : teamText(g.away)} ${Math.min(g.as, g.hs)}. ${placeLine(g)}${g.tag ? `. ${g.tag}` : ''}`
    : `${teamText(g.away)} ${g.neutral ? 'vs' : 'at'} ${teamText(g.home)}: score not in yet`;
  const text = [
    `CENTRAL LEAGUE FINAL SCORES: ${longDay(d.date)}`,
    countLine.charAt(0).toUpperCase() + countLine.slice(1),
    ...(justIn.length ? ['', `JUST IN: ${justIn.map(lineOf).join('; ')}`] : []),
    ...(aces ? ['', 'THE ACES', gameText(aces)] : []),
    ...(league.length ? ['', aces ? 'AROUND THE LEAGUE' : 'LEAGUE GAMES', ...league.map(gameText)] : []),
    ...(other.length ? ['', 'NON-LEAGUE', ...other.map(gameText)] : []),
    '', `STANDINGS AFTER ${dow.toUpperCase()}`, ...d.standings.map((t, i) => `${i + 1}. ${t.team} ${t.confW}-${t.confL} (${t.w}-${t.l})${t.streak ? ` ${t.streak}` : ''}`),
    '',
    `Live standings and every team's schedule: ${site}/standings`,
  ].join('\n');

  return { subject, html, text };
}

// The logos ride inside the email as inline pictures (cid:) instead of loading from the website:
// on 12/10/26 the first send showed no logos for Adam (mail apps that don't load outside pictures).
// Swaps each "<site>/email-logos/<slug>.png" for "cid:logo-<slug>" and lists the slugs used.
export function inlineLogos(html, siteUrl = 'https://www.aceshoops.com') {
  const site = String(siteUrl || 'https://www.aceshoops.com').replace(/\/+$/, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const slugs = new Set();
  const out = String(html).replace(new RegExp(`${site}/email-logos/([a-z0-9-]+)\\.png`, 'g'), (m, s) => { slugs.add(s); return `cid:logo-${s}`; });
  return { html: out, slugs: [...slugs] };
}
