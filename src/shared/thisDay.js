// ─── THIS DAY IN ACES HISTORY ───────────────────────────────────────────────
// Dated moments for the home page card. Title games come straight from
// titleStories (only the ones with an exact game date); add other moments below.
//  · m/d/y → month, day, year   · text → one line   · storyId → opens that story
import { titleStories } from "./titleStories";
import { seasonGames } from "./seasons";

// Stories whose `sortKey` day is confirmed by the reporting (not estimated).
const INEXACT = new Set(["title-2018-league", "title-2009-league"]);

const fromStories = titleStories.filter(s => !INEXACT.has(s.id)).map(s => {
  const k = String(s.sortKey);
  return { m: Number(k.slice(4, 6)), d: Number(k.slice(6, 8)), y: Number(k.slice(0, 4)), text: s.excerpt, label: s.category, storyId: s.id };
});

const moments = [
  { m: 12, d: 16, y: 2010, label: "Bryant Gymnasium", text: "Lower Merion dedicates its gym to Kobe Bryant, his No. 33 hanging above the doors." },
  { m: 12, d: 9,  y: 2023, label: "Hall of Fame", text: "The 1996 state championship team is inducted into the Lower Merion Basketball Hall of Fame." },
  // From Phil Mellet's '98 research in the Philadelphia Inquirer archive.
  { m: 2,  d: 19, y: 1991, label: "1,000 points", text: "Alex Goodman reaches 1,000 career points in a 65-60 win at Radnor." },
  { m: 12, d: 22, y: 1993, label: "Kobe Bryant", text: "Sophomore Kobe Bryant posts a triple double, 26 points, 17 rebounds and 10 assists, as the Aces beat Haverford 85-72." },
  { m: 12, d: 20, y: 1994, label: "Kobe Bryant", text: "Kobe Bryant passes 1,000 career points with a career high 38 in a 63-58 win over Marple Newtown that puts the Aces alone in first." },
  { m: 1,  d: 14, y: 1995, label: "Kobe Bryant", text: "Kobe Bryant goes the length of the floor for the winner in overtime at Coatesville, 78-77. Coatesville's Richard Hamilton, a future NBA champion, scores 21." },
  { m: 12, d: 12, y: 1995, label: "Record night", text: "The Aces score 96 points against Haverford, the most in any game found from 1990 to 2018." },
  { m: 12, d: 22, y: 1995, label: "Kobe Bryant", text: "Kobe Bryant passes 2,000 career points against St. Anthony of Jersey City." },
  { m: 1,  d: 25, y: 1996, label: "Kobe Bryant", text: "Kobe Bryant scores 50 against Marple Newtown on 22 of 28 shooting, with 13 rebounds and 6 assists, in a 95-64 win." },
  { m: 1,  d: 30, y: 1996, label: "Kobe Bryant", text: "Kobe Bryant becomes Southeastern Pennsylvania's career scoring leader with a three early in the fourth quarter of an 82-66 win over Radnor." },
  { m: 2,  d: 21, y: 1996, label: "Kobe Bryant", text: "Kobe Bryant scores 50 again, this time in the district playoffs, as the Aces beat Academy Park 95-68." },
  { m: 2,  d: 9,  y: 2001, label: "1,000 points", text: "Mike Venafra passes 1,000 career points as the Aces beat Conestoga 59-51 to finish 17-1 in the Central League." },
  { m: 12, d: 18, y: 2001, label: "Four overtimes", text: "The Aces outlast Ridley 79-75 in four overtimes, the longest game found from 1990 to 2018. Jared Lewis scores 29." },
  { m: 12, d: 21, y: 2002, label: "1,000 points", text: "Jared Lewis scores the 1,000th point of his career in a 66-51 win over Upper Darby." },
  { m: 12, d: 17, y: 2011, label: "Coach Downer", text: "Gregg Downer wins his 400th game, 67-48 over McDonogh of Maryland." },
];

// Playoff wins and wins over Chester from the game results (1990-91 on).
const storyDays = new Set([...fromStories, ...moments].map(e => `${e.y}-${e.m}-${e.d}`));
const fromGames = Object.entries(seasonGames).flatMap(([season, games]) => games
  .filter(([m, d, y, opp, note, lm, , r]) => r === "W" && lm != null && (/State|District|Central League|Classic/.test(note) || /^Chester/.test(opp)) && !storyDays.has(`${y}-${m}-${d}`))
  .map(([m, d, y, opp, note, lm, them]) => ({ m, d, y, label: `${season} season`, text: `Aces ${lm}, ${opp} ${them}${note ? ` in the ${note.replace(/^State Playoffs/, "state playoffs").replace(/^State /, "state ")}` : ""}.` })));

export const acesHistory = [...fromStories, ...moments, ...fromGames];

const MONTHS = ["January","February","March","April","May","June","July","August","September","October","November","December"];
export const historyDate = (e) => `${MONTHS[e.m - 1]} ${e.d}, ${e.y}`;

// Returns { today: [...] } when something happened on this date, otherwise
// { next: [...] } with the soonest anniversary still to come this year (wrapping into next).
export function historyFor(now = new Date()) {
  const m = now.getMonth() + 1, d = now.getDate();
  const today = acesHistory.filter(e => e.m === m && e.d === d).sort((a, b) => b.y - a.y);
  if (today.length) return { today };
  const key = (e) => { const k = e.m * 100 + e.d; return k > m * 100 + d ? k : k + 1300; };
  const sorted = [...acesHistory].sort((a, b) => key(a) - key(b) || b.y - a.y);
  const first = sorted[0];
  return { next: sorted.filter(e => e.m === first.m && e.d === first.d) };
}
