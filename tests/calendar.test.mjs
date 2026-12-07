// Offline tests for the Varsity games calendar (scripts/games-calendar.mjs): the .ics feed
// people subscribe to from /games-calendar. Zero network.
// Run: npm test   (or: node tests/calendar.test.mjs)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readSchedule, buildGamesIcs, scheduleJson } from '../scripts/games-calendar.mjs';

let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); pass++; console.log('  ✓', name); } catch (e) { fail++; console.log('  ✗', name, '\n       ', String(e && e.message || e)); }
}
const unfold = (ics) => ics.replace(/\r\n /g, '');
const events = (ics) => unfold(ics).split('BEGIN:VEVENT').slice(1);
const field = (ev, k) => (ev.match(new RegExp(`\\r\\n${k}(;[^:\\r\\n]*)?:([^\\r\\n]*)`)) || [])[2] || '';

const SRC = readFileSync(new URL('../src/shared/index.jsx', import.meta.url), 'utf8');

test('reads every game from the real site schedule', () => {
  const games = readSchedule(SRC);
  const listed = (SRC.slice(SRC.indexOf('export const schedule = ['), SRC.indexOf('// ─── Live season helpers')).match(/\{ date: "/g) || []).length;
  assert.ok(games.length > 10, `only ${games.length} games`);
  assert.equal(games.length, listed);
  for (const g of games) assert.ok(g.opp && g.iso, JSON.stringify(g));
});

test('one event per game, unique ids, CRLF lines, none over 75 bytes', () => {
  const games = readSchedule(SRC);
  const { ics, events: n } = buildGamesIcs(games, new Date('2026-12-06T00:00:00Z'));
  assert.equal(n, games.length);
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n') && ics.endsWith('END:VCALENDAR\r\n'));
  assert.ok(!/[^\r]\n/.test(ics), 'bare LF found');
  for (const line of ics.split('\r\n')) assert.ok(Buffer.byteLength(line) <= 75, `long line: ${line}`);
  const uids = events(ics).map((e) => field(e, 'UID'));
  assert.equal(new Set(uids).size, uids.length);
  assert.match(ics, /X-WR-CALNAME:LM Aces Varsity Games/);
});

test('times are UTC from the Eastern tip off; home and away titles; home address', () => {
  const games = [
    { opp: 'Conestoga', home: true, iso: '2026-12-08T19:00:00-05:00', venue: 'Kobe Bryant Gymnasium', conf: true },
    { opp: 'Haverford', home: false, iso: '2026-12-15T18:00:00-05:00', venue: 'Haverford HS', conf: true },
    { opp: 'University (WA)', home: false, neutral: true, iso: '2026-12-28T09:00:00-07:00', venue: 'Scottsdale Christian Academy', tag: 'Cactus Jam · 9:00 AM Arizona time' },
  ];
  const ev = events(buildGamesIcs(games).ics);
  assert.equal(field(ev[0], 'DTSTART'), '20261209T000000Z');
  assert.equal(field(ev[0], 'DTEND'), '20261209T013000Z');
  assert.equal(field(ev[0], 'SUMMARY'), 'Aces vs Conestoga');
  assert.match(field(ev[0], 'LOCATION'), /Lower Merion High School\\, 315 E Montgomery Ave/);
  assert.match(field(ev[0], 'DESCRIPTION'), /Central League game/);
  assert.equal(field(ev[1], 'SUMMARY'), 'Aces at Haverford');
  assert.equal(field(ev[1], 'LOCATION'), 'Haverford High School\\, Havertown\\, PA');
  assert.equal(field(ev[2], 'DTSTART'), '20261228T160000Z');
  assert.equal(field(ev[2], 'SUMMARY'), 'Aces vs University (WA)');
});

test('a tournament with games still to be set is all day across its dates', () => {
  const ev = events(buildGamesIcs([{ date: 'Dec 29–30', opp: 'Cactus Jam', multi: true, iso: '2026-12-29T10:30:00-07:00', venue: 'Phoenix, AZ' }]).ics);
  assert.match(ev[0], /DTSTART;VALUE=DATE:20261229/);
  assert.match(ev[0], /DTEND;VALUE=DATE:20261231/);
  assert.equal(field(ev[0], 'SUMMARY'), 'Aces at Cactus Jam');
});

test('a played game shows the result in its title; commas and semicolons are escaped', () => {
  const ev = events(buildGamesIcs([{ opp: 'Chester, PA; test', home: true, iso: '2026-12-04T19:00:00-05:00', result: { us: 63, them: 52 } }]).ics);
  assert.equal(field(ev[0], 'SUMMARY'), 'Aces vs Chester\\, PA\\; test (W 63-52)');
});

test('the uid stays the same when the time moves (phones update the event, no duplicate)', () => {
  const a = events(buildGamesIcs([{ opp: 'Radnor', home: true, iso: '2027-01-09T13:30:00-05:00' }]).ics)[0];
  const b = events(buildGamesIcs([{ opp: 'Radnor', home: true, iso: '2027-01-09T19:00:00-05:00' }]).ics)[0];
  assert.equal(field(a, 'UID'), field(b, 'UID'));
});

test('the games list for the coach Playbook: every game with the Scouting game ids, tournaments left out', () => {
  const j = scheduleJson(readSchedule(SRC));
  assert.ok(j.games.length > 10);
  for (const g of j.games) { assert.match(g.key, /^[a-z0-9-]+-\d{8}$/); assert.ok(g.key.startsWith(g.slug + '-')); assert.ok(g.opp && g.iso); }
  assert.ok(!j.games.some((g) => /cactus jam/i.test(g.opp)), 'no tournament rows');
  const two = j.games.filter((g) => g.slug === 'garnet-valley');
  assert.deepEqual(two.map((g) => [g.meeting, g.meetings]), two.map((_, i) => [i + 1, two.length]));
  assert.deepEqual(Object.keys(j.games[0]).sort(), ['conf', 'date', 'home', 'iso', 'key', 'meeting', 'meetings', 'neutral', 'opp', 'slug', 'time', 'venue']);
});

console.log(`\ncalendar: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
