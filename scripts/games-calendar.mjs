// The Varsity games calendar: one .ics file of games only (no practices) that anyone can
// subscribe to on an iPhone, Google Calendar or Outlook. Adam, 12/5/26: "make a calendar of
// our games only for me to give someone to follow on their calendar iphone, so they can
// click it and follow it auto".
//
// Built from the same `schedule` the site's Schedule page uses (src/shared/index.jsx), at
// build time (vite.config.js), so a schedule change on the site reaches every subscribed
// phone on the next deploy. The share page is public/games-calendar.html.
//
// index.jsx is JSX and cannot be imported in Node, so readSchedule() lifts the
// `export const schedule = [ ... ];` block out of the file text. That block is plain data
// (strings, numbers, booleans, null), so it is evaluated on its own.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gamesFrom } from '../api/_scouting.js';

export const ICS_FILE = 'aces-varsity-games.ics';
export const CAL_NAME = 'LM Aces Varsity Games';
const GAME_MINUTES = 90;
const HOME_ADDRESS = 'Kobe Bryant Gymnasium, Lower Merion High School, 315 E Montgomery Ave, Ardmore, PA 19003';
// Away gyms: the school's town, so a tap on the location finds the right place in Maps.
const TOWN = {
  'Haverford HS': 'Haverford High School, Havertown, PA',
  'Upper Darby HS': 'Upper Darby High School, Drexel Hill, PA',
  'Garnet Valley HS': 'Garnet Valley High School, Glen Mills, PA',
  'Harriton HS': 'Harriton High School, Rosemont, PA',
  'William Allen HS': 'William Allen High School, Allentown, PA',
  'Marple Newtown HS': 'Marple Newtown High School, Newtown Square, PA',
  'Conestoga HS': 'Conestoga High School, Berwyn, PA',
  'Ridley HS': 'Ridley High School, Folsom, PA',
  'Penncrest HS · Kaufman Gym': 'Penncrest High School (Kaufman Gym), Media, PA',
  'West Chester University': 'West Chester University, West Chester, PA',
  'Scottsdale Christian Academy': 'Scottsdale Christian Academy, Phoenix, AZ',
};

export function readSchedule(srcText) {
  const start = srcText.indexOf('export const schedule = [');
  if (start < 0) throw new Error('games-calendar: no `export const schedule = [` in index.jsx');
  const open = srcText.indexOf('[', start);
  let depth = 0, end = -1, quote = null;
  for (let i = open; i < srcText.length; i++) {
    const c = srcText[i];
    if (quote) { if (c === '\\') i++; else if (c === quote) quote = null; continue; }
    if (c === '"' || c === "'" || c === '`') { quote = c; continue; }
    if (c === '/' && srcText[i + 1] === '/') { i = srcText.indexOf('\n', i); if (i < 0) break; continue; }
    if (c === '[') depth++;
    else if (c === ']') { depth--; if (depth === 0) { end = i; break; } }
  }
  if (end < 0) throw new Error('games-calendar: could not find the end of the schedule array');
  const literal = srcText.slice(open, end + 1);
  const months = Function(`"use strict"; return (${literal});`)();
  if (!Array.isArray(months)) throw new Error('games-calendar: schedule is not an array');
  return months.flatMap((m) => (m.games || []).map((g) => ({ ...g, month: m.month })));
}

const pad = (n) => String(n).padStart(2, '0');
const utcStamp = (d) => `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;
const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
// RFC 5545 text: escape backslash, semicolon, comma and newlines
const esc = (s) => String(s == null ? '' : s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
// fold lines longer than 75 octets (continuation lines start with one space)
function fold(line) {
  const bytes = Buffer.from(line, 'utf8');
  if (bytes.length <= 75) return line;
  const out = [];
  let cur = '', curLen = 0, limit = 75;
  for (const ch of line) {
    const n = Buffer.byteLength(ch, 'utf8');
    if (curLen + n > limit) { out.push(cur); cur = ' '; curLen = 1; limit = 75; }
    cur += ch; curLen += n;
  }
  out.push(cur);
  return out.join('\r\n');
}

function where(g) {
  if (g.home) return HOME_ADDRESS;
  return TOWN[g.venue] || g.venue || '';
}

function titleFor(g) {
  const base = g.multi ? `Aces at ${g.opp}` : g.home || g.neutral ? `Aces vs ${g.opp}` : `Aces at ${g.opp}`;
  const scrim = g.exhibition ? ' (scrimmage)' : '';
  const r = g.result && Number.isFinite(g.result.us) && Number.isFinite(g.result.them)
    ? ` (${g.result.us > g.result.them ? 'W' : g.result.us < g.result.them ? 'L' : 'T'} ${g.result.us}-${g.result.them})` : '';
  return base + scrim + r;
}

function describe(g) {
  const lines = [];
  if (g.conf) lines.push('Central League game.');
  if (g.neutral && !g.multi) lines.push('Neutral site.');
  if (g.tag) lines.push(String(g.tag).replace(/\s*·\s*/g, '. ') + (/[.!?]$/.test(g.tag) ? '' : '.'));
  if (g.multi) lines.push('Two games. Opponents and times are set by our results.');
  lines.push('Lower Merion Aces Varsity Basketball.');
  return lines.join('\n');
}

/** The .ics text for every game on the schedule. `now` only stamps DTSTAMP. */
export function buildGamesIcs(games, now = new Date()) {
  const stamp = utcStamp(now);
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Lower Merion Aces Basketball//Games//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    `X-WR-CALNAME:${esc(CAL_NAME)}`, 'X-WR-TIMEZONE:America/New_York',
    `X-WR-CALDESC:${esc('Every Lower Merion Aces varsity basketball game. Updates by itself when a game moves.')}`,
    'REFRESH-INTERVAL;VALUE=DURATION:PT6H', 'X-PUBLISHED-TTL:PT6H'];
  const seen = new Set();
  let n = 0;
  for (const g of games) {
    if (!g || !g.opp || !g.iso) continue;
    const start = new Date(g.iso);
    if (Number.isNaN(start.getTime())) continue;
    let uid = `aces-varsity-${g.iso.slice(0, 10)}-${slug(g.opp)}@aceshoops.com`;
    while (seen.has(uid)) uid = uid.replace('@', 'x@');
    seen.add(uid);
    L.push('BEGIN:VEVENT', `UID:${uid}`, `DTSTAMP:${stamp}`);
    if (g.multi) {
      // a tournament with games still to be set: all day, from the first day through the last
      const day = g.iso.slice(0, 10).replace(/-/g, '');
      const days = (String(g.date).match(/(\d+)\D+(\d+)\s*$/) || []);
      const span = days.length ? Math.max(1, +days[2] - +days[1] + 1) : 1;
      const endD = new Date(Date.UTC(+day.slice(0, 4), +day.slice(4, 6) - 1, +day.slice(6, 8) + span));
      L.push(`DTSTART;VALUE=DATE:${day}`, `DTEND;VALUE=DATE:${endD.getUTCFullYear()}${pad(endD.getUTCMonth() + 1)}${pad(endD.getUTCDate())}`, 'TRANSP:TRANSPARENT');
    } else {
      L.push(`DTSTART:${utcStamp(start)}`, `DTEND:${utcStamp(new Date(start.getTime() + GAME_MINUTES * 60000))}`);
    }
    L.push(`SUMMARY:${esc(titleFor(g))}`);
    const loc = where(g);
    if (loc) L.push(`LOCATION:${esc(loc)}`);
    L.push(`DESCRIPTION:${esc(describe(g))}`, 'END:VEVENT');
    n++;
  }
  L.push('END:VCALENDAR');
  return { ics: L.map(fold).join('\r\n') + '\r\n', events: n };
}

// The games list for the coach Playbook's Scouting tab (Adam, 12/7: "a list of all of the teams that we
// play and that you could easily click on it and see the season preview along with the scouting
// report"). The playbook is a static page outside the React site, so it reads this file. Same game
// ids as Scouting ("ridley-20261210"); the schedule is public on the site already.
export const GAMES_JSON = 'aces-games.json';
export function scheduleJson(games) {
  // Tournaments (`multi` rows) are not games of their own here, but the recap drafts need to know the
  // team plays on those days (api/_recap.js nextGameAfter).
  const tournaments = (games || []).filter((g) => g && g.multi && Array.isArray(g.days) && g.days.length)
    .map((g) => ({ name: String(g.opp || ''), days: g.days.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)), venue: String(g.venue || '') }));
  return { tournaments, games: gamesFrom(games, 0).map(({ key, slug, opp, iso, date, time, home, neutral, conf, venue, meeting, meetings }) => ({ key, slug, opp, iso, date, time, home, neutral, conf, venue, meeting, meetings })) };
}

/** Build step: read the schedule from the site source and write dist/<ICS_FILE> and dist/<GAMES_JSON>. */
export function writeGamesCalendar(root, distDir) {
  const games = readSchedule(readFileSync(join(root, 'src', 'shared', 'index.jsx'), 'utf8'));
  const { ics, events } = buildGamesIcs(games);
  writeFileSync(join(distDir, ICS_FILE), ics);
  writeFileSync(join(distDir, GAMES_JSON), JSON.stringify(scheduleJson(games)));
  return { events };
}
