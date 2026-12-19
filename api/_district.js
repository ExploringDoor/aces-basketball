// PIAA District 1 playoff picture (aceshoops.com/playoffs). Adam, 12/18/26, picked "Playoff
// picture: where the Aces sit in the District 1 rankings and what they need to get in".
//
// District 1 publishes its own power ratings for every team (the numbers that seed the district
// tournament) and offers them as a CSV export. api/district-sync.js reads that file once a night
// and saves the Class 6A table in Firestore; api/district.js serves it to the page. This file is
// the pure part: the season's rules, the CSV reader, and the checks a table must pass to be saved.
import { SITE_TAG } from './_site.js';

export const DISTRICT_PATH = `scouting_meta/${SITE_TAG}_district`;

// The 2026-27 season, from District 1's "General Information" and "Basketball Handbook" pages
// (read 12/18/26). District 1 names a season by the year it ends. UPDATE EVERY SEASON: the number
// of teams, qualifiers and the dates change, and the sync refuses to run for any other year.
//   "6A - 40 D1 Teams / 24 D1 Playoff Qualifiers / 10 PIAA Qualifiers"
//   24 teams in rounds "1st Rd, 2nd Rd, Quarterfinals" = seeds 1 to 8 skip the first round.
//   Handbook: the higher seed hosts every game before the semifinals.
export const D1 = {
  year: 2027,
  cls: 'AAAAAA',
  label: 'Class 6A',
  school: 'LOWER MERION',
  field: 40, qualify: 24, byes: 8, state: 10,
  seedMeeting: '2027-02-07',
  rounds: [
    { name: 'First round', date: '2027-02-12' },
    { name: 'Second round', date: '2027-02-16' },
    { name: 'Quarterfinals', date: '2027-02-19' },
    { name: 'Semifinals', date: '2027-02-23' },
    { name: 'Final', date: '' },
  ],
  source: 'https://www.piaad1.org/sports/winter-sports/basketball-b/scores-and-rankings/?year=2027',
};
export const csvUrl = (year = D1.year) =>
  `https://www.piaad1.org/sports/winter-sports/basketball-b/scores-and-rankings/export?type=teams&year=${year}&sport=BoysBasketball`;

/** The year District 1 calls the season a date falls in: August to July, named for the spring. */
export function seasonYearOf(isoDate) {
  const y = Number(String(isoDate).slice(0, 4)), m = Number(String(isoDate).slice(5, 7));
  return m >= 8 ? y + 1 : y;
}

// ── CSV ─────────────────────────────────────────────────────────────────
/** RFC 4180 rows: quoted fields, doubled quotes, commas and line breaks inside quotes. */
export function parseCsv(text) {
  const s = String(text || '').replace(/^\uFEFF/, '');
  const rows = [];
  let row = [], cell = '', quoted = false, any = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
      else cell += c;
      continue;
    }
    if (c === '"') { quoted = true; any = true; }
    else if (c === ',') { row.push(cell); cell = ''; any = true; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      if (any || cell) { row.push(cell); rows.push(row); }
      row = []; cell = ''; any = false;
    } else { cell += c; any = true; }
  }
  if (any || cell) { row.push(cell); rows.push(row); }
  return rows;
}

const KEEP_UPPER = new Set(['CB', 'WC', 'II', 'III', 'IV']);   // Central Bucks, West Chester
/** "CB WEST " → "CB West", "SPRINGFIELD (DELCO)" → "Springfield (Delco)", "SPRING-FORD" → "Spring-Ford". */
export function schoolName(raw) {
  return String(raw || '').replace(/\s+/g, ' ').trim()
    .replace(/[A-Za-z][A-Za-z']*/g, (w) => (KEEP_UPPER.has(w.toUpperCase()) ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1).toLowerCase()));
}
const key = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();
const whole = (v) => { const t = String(v == null ? '' : v).trim(); return /^\d{1,3}$/.test(t) ? Number(t) : null; };

/**
 * District 1's teams export → one class's District 1 teams in seed order (highest rating first;
 * ties keep the order District 1 listed them). Returns [] when the file isn't what we expect.
 * Each team: { seed, school, w, l, t, rating }.
 */
export function tableFromCsv(text, cls = D1.cls) {
  const rows = parseCsv(text);
  if (!rows.length) return [];
  const head = rows[0].map((h) => String(h).trim().toLowerCase());
  const col = (name) => head.indexOf(name);
  const iS = col('school'), iC = col('class'), iW = col('wins'), iL = col('losses'), iT = col('ties'), iR = col('rank'), iD = col('district');
  if ([iS, iC, iW, iL, iR, iD].some((i) => i < 0)) return [];
  const out = [];
  rows.slice(1).forEach((r, order) => {
    if (String(r[iC] || '').trim() !== cls) return;
    if (!/district one/i.test(String(r[iD] || ''))) return;   // other districts' teams are listed as opponents
    const w = whole(r[iW]), l = whole(r[iL]), t = iT < 0 ? 0 : (whole(r[iT]) ?? 0);
    const rt = String(r[iR] == null ? '' : r[iR]).trim();
    if (w == null || l == null || !/^\d{1,3}(\.\d+)?$/.test(rt)) return;
    const school = schoolName(r[iS]);
    if (!school) return;
    out.push({ school, w, l, t, rating: Number(rt), order });
  });
  out.sort((a, b) => b.rating - a.rating || a.order - b.order);
  return out.map(({ order, ...t }, i) => ({ seed: i + 1, ...t }));
}

export const ourRow = (teams, school = D1.school) => (teams || []).find((t) => key(t.school) === key(school)) || null;

/**
 * Is this table safe to show? '' when it is, else the reason. A short or broken download must
 * never replace a good table: the right number of teams, us among them, real numbers, games played.
 */
export function tableProblem(teams, prev = null) {
  // District 1 sets the qualifiers for a field of D1.field teams: one more or fewer is a school
  // changing class, anything else is a cut off or wrong file.
  if (!Array.isArray(teams) || Math.abs(teams.length - D1.field) > 1) return 'team_count_' + (Array.isArray(teams) ? teams.length : 0);
  if (teams.some((t) => !t || typeof t !== 'object' || typeof t.school !== 'string' || !t.school)) return 'bad_row';
  if (!ourRow(teams)) return 'we_are_missing';
  if (new Set(teams.map((t) => key(t.school))).size !== teams.length) return 'duplicate_school';
  for (const t of teams) {
    if (![t.w, t.l, t.t, t.rating, t.seed].every((n) => Number.isFinite(n) && n >= 0)) return 'bad_number';
    if (t.w + t.l + t.t > 40 || t.rating > 40) return 'bad_number';
  }
  if (teams.filter((t) => t.w + t.l + t.t > 0).length < 10) return 'no_games_yet';
  if (prev && Array.isArray(prev) && teams.length < prev.length) return 'fewer_teams';
  return '';
}

const goodDay = (d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d);
/** History lines of one season only, each field checked (a new season never inherits the last one's). */
export function seasonHistory(history, year = D1.year) {
  return (Array.isArray(history) ? history : [])
    .filter((h) => h && goodDay(h.d) && seasonYearOf(h.d) === year && [h.seed, h.rating, h.w, h.l].every((n) => Number.isFinite(n) && n >= 0))
    .map((h) => ({ d: h.d, seed: h.seed, rating: h.rating, w: h.w, l: h.l }));
}

/** The history line for one day (our seed, rating and record), newest last, one per date, capped. */
export function withHistory(history, date, row, cap = 150) {
  const list = seasonHistory(history, seasonYearOf(date)).filter((h) => h.d !== date);
  if (row) list.push({ d: date, seed: row.seed, rating: row.rating, w: row.w, l: row.l });
  list.sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0));
  return list.slice(-cap);
}

const parseJson = (s, dflt) => { try { const v = JSON.parse(String(s || '')); return v == null ? dflt : v; } catch { return dflt; } };

/**
 * What the page gets: the table, our row, this season's rules and dates. null = nothing to show
 * (no table yet, a broken one, or a table from a season other than the one `today` is in).
 */
export function publicView(doc, today = '') {
  const snap = parseJson(doc && doc.json, null);
  if (!snap || typeof snap !== 'object' || !Array.isArray(snap.teams) || snap.year !== D1.year || tableProblem(snap.teams)) return null;
  if (today && seasonYearOf(today) !== D1.year) return null;
  const history = seasonHistory(parseJson(doc.history_json, []));
  const asof = typeof snap.asof === 'string' && Number.isFinite(Date.parse(snap.asof)) ? snap.asof : '';
  return {
    year: D1.year, label: D1.label, asof,
    teams: snap.teams.map((t) => ({ seed: t.seed, school: t.school, w: t.w, l: t.l, t: t.t, rating: t.rating })),
    us: schoolName(D1.school),
    rules: { field: D1.field, qualify: D1.qualify, byes: D1.byes, state: D1.state },
    seedMeeting: D1.seedMeeting, rounds: D1.rounds, source: D1.source,
    history: history.slice(-60),
  };
}
