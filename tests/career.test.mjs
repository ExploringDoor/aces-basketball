// Offline tests for the live win totals (src/shared/careerRecord.js): Coach Downer's career wins
// and the program's all-time wins count this season's games as they are played.
// Run: npm test   (or: node tests/career.test.mjs)
import assert from 'node:assert/strict';
import { sheetRecord, liveRecord, nextMilestone, pctText } from '../src/shared/careerRecord.js';
import { programSeasons, programTotals } from '../src/shared/programHistory.js';
import { extraFinals } from '../src/shared/liveFinals.js';
import { readFileSync } from 'node:fs';

let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); pass++; console.log('  ✓', name); }
  catch (e) { fail++; console.log('  ✗', name, '\n       ', String(e && e.message || e)); }
}
const ROWS = [
  ['1988-89', '10-12', '', '', '', 0, 0, '', '', 'Michael Manning'],
  ['1990-91', '9-15', '', '', '', 0, 0, '', '', 'Gregg Downer'],
  ['1991-92', '20-5', '', '', '', 0, 0, '', '', 'Gregg Downer'],
];

console.log('\ncareer and all time wins');
test('the sheet: 734-282 for Coach Downer through 2025-26, and it matches the sheet\'s own totals', () => {
  assert.deepEqual(sheetRecord({ coach: 'Gregg Downer' }), { w: 734, l: 282, seasons: 36 });
  const all = sheetRecord();
  assert.deepEqual([all.w, all.l, all.seasons], [programTotals.wins, programTotals.losses, programTotals.seasons]);
});
test('this season\'s wins and losses are added on top', () => {
  assert.deepEqual(liveRecord({ coach: 'Gregg Downer', skipSeason: '2026-27' }, { w: 5, l: 0 }), { w: 739, l: 282 });
  assert.deepEqual(liveRecord({ skipSeason: '2026-27' }, { w: 5, l: 1 }), { w: programTotals.wins + 5, l: programTotals.losses + 1 });
  assert.deepEqual(liveRecord({ coach: 'Gregg Downer' }, null), { w: 734, l: 282 });
  assert.deepEqual(liveRecord({ coach: 'Gregg Downer' }, { w: NaN, l: -3 }), { w: 734, l: 282 });
});
test('a season already on the sheet is never counted twice', () => {
  const rows = ROWS.concat([['2026-27', '22-6', '', '', '', 0, 0, '', '', 'Gregg Downer']]);
  assert.deepEqual(liveRecord({ coach: 'Gregg Downer', skipSeason: '2026-27' }, { w: 22, l: 6 }, rows), { w: 51, l: 26 });
  assert.deepEqual(sheetRecord({ coach: 'Gregg Downer' }, rows), { w: 51, l: 26, seasons: 3 });
  assert.deepEqual(sheetRecord({ coach: 'Michael Manning' }, ROWS), { w: 10, l: 12, seasons: 1 });
});
test('the next milestone and the percentage text', () => {
  assert.equal(nextMilestone(734), 750);
  assert.equal(nextMilestone(749), 750);
  assert.equal(nextMilestone(750), 800);
  assert.equal(nextMilestone(1623), 1650);
  assert.equal(pctText(734, 282), '.722');
  assert.equal(pctText(0, 0), '.000');
});
test('every Downer season on the sheet has a record', () => {
  const mine = programSeasons.filter((r) => r[9] === 'Gregg Downer');
  assert.ok(mine.length >= 36);
  for (const r of mine) assert.match(r[1], /^\d+-\d+$/, r[0]);
});

const GAMES = [
  { opp: 'Garnet Valley', iso: '2026-12-22T19:00:00-05:00' },
  { opp: 'University (WA)', iso: '2026-12-28T09:00:00-07:00', neutral: true },
  { opp: 'Cactus Jam', iso: '2026-12-29T10:30:00-07:00', multi: true, days: ['2026-12-29', '2026-12-30'] },
  { opp: 'Coatesville', iso: '2027-01-03T14:00:00-05:00' },
  { opp: 'Garnet Valley', iso: '2027-02-02T19:00:00-05:00' },
];
test('tournament days and the postseason count once they are final on the board', () => {
  const finals = {
    '2026-12-22': { opp: 'Garnet Valley', us: 60, them: 50 },      // has its own row: not an extra
    '2026-12-29': { opp: 'Colony', us: 70, them: 61 },             // a Cactus Jam day
    '2026-12-30': { opp: 'Sheridan', us: 55, them: 58 },           // a Cactus Jam day
    '2027-01-20': { opp: 'Somebody', us: 50, them: 40 },           // mid season, no row: a moved game, left out
    '2027-02-12': { opp: 'Neshaminy', us: 66, them: 60 },          // after the last scheduled game: playoffs
    '2027-02-16': { opp: 'Abington', us: 40, them: 40 },           // not a real final
    'someday': { opp: 'X', us: 1, them: 0 },
  };
  assert.deepEqual(extraFinals(finals, GAMES), [
    { date: '2026-12-29', opp: 'Colony', us: 70, them: 61 },
    { date: '2026-12-30', opp: 'Sheridan', us: 55, them: 58 },
    { date: '2027-02-12', opp: 'Neshaminy', us: 66, them: 60 },
  ]);
  assert.deepEqual(extraFinals(null, GAMES), []);
  assert.deepEqual(extraFinals(finals, null), []);
});
test('once a tournament game gets its own row it is no longer an extra (never counted twice)', () => {
  const games = GAMES.concat([{ opp: 'Colony', iso: '2026-12-29T10:30:00-07:00', neutral: true }]);
  const out = extraFinals({ '2026-12-29': { opp: 'Colony', us: 70, them: 61 }, '2026-12-30': { opp: 'Sheridan', us: 55, them: 58 } }, games);
  assert.deepEqual(out.map((x) => x.date), ['2026-12-30']);
});
test('the schedule season is the one right after the sheet\'s last season, and the tournament row lists its days', () => {
  const src = readFileSync(new URL('../src/shared/index.jsx', import.meta.url), 'utf8');
  const season = /export const scheduleSeason = "(\d{4})-(\d{2})"/.exec(src);
  assert.ok(season, 'scheduleSeason');
  const last = programSeasons[programSeasons.length - 1][0];
  const next = `${Number(last.slice(0, 4)) + 1}-${String(Number(last.slice(5)) + 1).padStart(2, '0')}`;
  assert.ok([last, next].includes(`${season[1]}-${season[2]}`), `sheet ends ${last}, schedule is ${season[1]}-${season[2]}: add the finished season to the program sheet first`);
  for (const row of src.match(/\{[^{}]*multi: true[^{}]*\}/g) || []) assert.match(row, /days: \["\d{4}-\d{2}-\d{2}"/, 'a tournament row needs days: [...] so its games count');
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
