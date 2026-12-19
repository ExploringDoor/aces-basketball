// Playoff picture logic for /playoffs (the District 1 power ratings page). Plain JavaScript, no
// JSX and nothing browser only: the tests import this file.
//
//  · seedStatus(seed, rules, rounds): what a seed would mean if the playoffs started today
//  · movement(history, seed): the last time our seed was different ("up from 4th on Dec 17")
//  · spotsFrom(seed, rules): how far we are from the bye line and the playoff line

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function ordinal(n) {
  const v = Math.abs(n) % 100;
  const s = v >= 11 && v <= 13 ? "th" : ["th", "st", "nd", "rd"][v % 10] || "th";
  return `${n}${s}`;
}

/** "2027-02-12" → "Fri, Feb 12"; with short: "Feb 12". "" for a missing date. */
export function dayLabel(iso, short = false) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ""));
  if (!m) return "";
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], 12));
  const md = `${MON[d.getUTCMonth()]} ${d.getUTCDate()}`;
  return short ? md : `${DOW[d.getUTCDay()]}, ${md}`;
}

const roundDate = (rounds, i) => dayLabel(rounds && rounds[i] && rounds[i].date);
const on = (label) => (label ? ` on ${label}` : "");

/**
 * What a seed would mean today. rules = { field, qualify, byes, state }.
 * tone: "bye" (skips the first round), "home" (hosts a first round game), "in" (in, on the
 * road), "out" (outside the field).
 */
export function seedStatus(seed, rules, rounds) {
  const { field, qualify, byes } = rules;
  const hosts = byes + (qualify - byes) / 2;   // 24 teams, 8 byes: seeds 9 to 16 host seeds 17 to 24
  if (seed <= byes) {
    return { tone: "bye", headline: "First round bye", detail: `The top ${byes} seeds skip the first round and host a second round game${on(roundDate(rounds, 1))}.` };
  }
  if (seed <= hosts) {
    return { tone: "home", headline: "Home game in the first round", detail: `Seeds ${byes + 1} to ${hosts} host a first round game${on(roundDate(rounds, 0))}.` };
  }
  if (seed <= qualify) {
    return { tone: "in", headline: "In the field", detail: `Seeds ${hosts + 1} to ${qualify} open on the road${on(roundDate(rounds, 0))}.` };
  }
  const back = seed - qualify;
  return { tone: "out", headline: `${back} ${back === 1 ? "spot" : "spots"} outside the field`, detail: `The top ${qualify} of ${field} teams make the District 1 playoffs.` };
}

/** Spots above (positive) or below (negative) the bye line and the playoff line. */
export function spotsFrom(seed, rules) {
  return { bye: rules.byes - seed, field: rules.qualify - seed };
}

/**
 * The most recent earlier day our seed was different from today's.
 * history = [{ d, seed }] oldest first. Returns { dir: "up" | "down", from, date } or null.
 */
export function movement(history, seed) {
  const list = Array.isArray(history) ? history : [];
  for (let i = list.length - 2; i >= 0; i--) {
    const h = list[i];
    if (h && Number.isFinite(h.seed) && h.seed !== seed) return { dir: seed < h.seed ? "up" : "down", from: h.seed, date: h.d };
  }
  return null;
}

/** A school on the Central League list ("Springfield (Delco)" is the league's "Springfield"). */
export function inLeague(school, leagueNames) {
  const base = String(school || "").replace(/\s*\(.*\)\s*$/, "").trim();
  return leagueNames.includes(base);
}
