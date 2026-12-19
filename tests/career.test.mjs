// Offline tests for the live win totals (src/shared/careerRecord.js): Coach Downer's career wins
// and the program's all-time wins count this season's games as they are played.
// Run: npm test   (or: node tests/career.test.mjs)
import assert from 'node:assert/strict';
import { sheetRecord, liveRecord, nextMilestone, pctText } from '../src/shared/careerRecord.js';
import { programSeasons, programTotals } from '../src/shared/programHistory.js';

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

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
