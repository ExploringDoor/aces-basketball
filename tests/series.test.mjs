// Offline tests for the series history shown with the next game (src/shared/series.js) and the
// five seasons of results added from the Hudl history (src/shared/hudlGames.js).
// Run: npm test   (or: node tests/series.test.mjs)
import assert from 'node:assert/strict';
import { normTeam, seriesFrom, seriesLines } from '../src/shared/series.js';
import { hudlGames } from '../src/shared/hudlGames.js';
import { programSeasons } from '../src/shared/programHistory.js';

let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); pass++; console.log('  ✓', name); }
  catch (e) { fail++; console.log('  ✗', name, '\n       ', String(e && e.message || e)); }
}
const g = (y, m, d, opp, lm, them, season) => ({ y, m, d, opp, lm, them, season });
const GAMES = [
  g(2024, 1, 9, 'Garnet Valley', 60, 50, '2023-24'),
  g(2025, 1, 14, 'Garnet Valley', 55, 48, '2024-25'),
  g(2026, 2, 5, 'Garnet Valley', 46, 66, '2025-26'),
  g(2026, 1, 13, 'Radnor', 69, 47, '2025-26'),
  g(2025, 12, 20, 'Radnor', 61, 40, '2025-26'),
  g(2022, 1, 22, 'William Allen', 79, 69, '2021-22'),
];

console.log('\nseries history');
test('record, current run and last meeting', () => {
  const s = seriesFrom(GAMES, 'Garnet Valley');
  assert.deepEqual([s.games, s.wins, s.losses, s.run, s.firstSeason], [3, 2, 1, { won: false, n: 1 }, '2023-24']);
  assert.deepEqual(seriesLines(s, 'Garnet Valley', 1990), {
    head: 'Series since 1990', record: 'Aces lead 2-1', run: 'Lost the last meeting', last: 'Last meeting: L 46-66, Feb 5, 2026',
  });
  const r = seriesLines(seriesFrom(GAMES, 'Radnor'), 'Radnor', 1990);
  assert.deepEqual([r.record, r.run, r.last], ['Aces lead 2-0', 'Won all 2', 'Last meeting: W 69-47, Jan 13, 2026']);
});
test('one meeting has no run line; never met is null; behind and tied read right', () => {
  const one = seriesLines(seriesFrom(GAMES, 'William Allen'), 'William Allen', 1990);
  assert.deepEqual([one.record, one.run], ['Aces lead 1-0', '']);
  assert.equal(seriesFrom(GAMES, 'University (WA)'), null);
  assert.equal(seriesLines(null, 'X', 1990), null);
  const behind = [g(2025, 12, 5, 'Coatesville', 62, 76, 'a'), g(2024, 12, 6, 'Coatesville', 50, 60, 'a'), g(2023, 12, 8, 'Coatesville', 70, 61, 'a')];
  const b = seriesLines(seriesFrom(behind, 'Coatesville'), 'Coatesville', 1990);
  assert.deepEqual([b.record, b.run], ['Coatesville leads 2-1', 'Lost the last 2']);
  const tied = seriesLines(seriesFrom(behind.slice(1), 'Coatesville'), 'Coatesville', 0);
  assert.deepEqual([tied.head, tied.record], ['Series', 'Series tied 1-1']);
});
test('names are matched the way old schedules spelled them; a game is counted once', () => {
  assert.equal(normTeam('Springfield (Delco)'), 'Springfield');
  assert.equal(normTeam('Radnor Senior HS'), 'Radnor');
  assert.equal(normTeam('Haverford High School'), 'Haverford');
  assert.equal(normTeam('Haverford School'), 'Haverford School');
  assert.equal(normTeam('Coatesville Area'), 'Coatesville');
  assert.equal(normTeam('Coatesville Area Senior High School'), 'Coatesville');
  const twice = GAMES.concat([g(2026, 1, 13, 'Radnor', 69, 47, '2025-26')]);
  assert.equal(seriesFrom(twice, 'radnor').games, 2);
  assert.equal(seriesFrom(GAMES.concat([g(2026, 3, 1, 'Radnor', 50, 50, 'x'), g(2026, 3, 2, 'Radnor', null, null, 'x')]), 'Radnor').games, 2, 'no result, no game');
});
test('the Hudl seasons match the program sheet (2021-22 is one game short, the state semifinal)', () => {
  const sheet = Object.fromEntries(programSeasons.map((r) => [r[0], r[1]]));
  for (const [season, games] of Object.entries(hudlGames)) {
    const w = games.filter((x) => x[7] === 'W').length, l = games.length - w;
    const want = season === '2021-22' ? '27-3' : sheet[season];
    assert.equal(`${w}-${l}`, want, season);
    for (const x of games) {
      assert.equal(x.length, 8, season);
      assert.ok(x[5] !== x[6] && (x[5] > x[6]) === (x[7] === 'W'), `${season} ${x[3]}`);
      assert.ok(x[0] >= 1 && x[0] <= 12 && x[1] >= 1 && x[1] <= 31, `${season} date`);
    }
  }
  assert.deepEqual(Object.keys(hudlGames).sort(), ['2020-21', '2021-22', '2022-23', '2023-24', '2024-25']);
  assert.equal(sheet['2021-22'], '27-4');
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
