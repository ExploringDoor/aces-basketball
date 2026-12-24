// Offline test: the Attitude Board's own pictures, drawn on the server for the postgame email
// (api/_abart/index.js runs the board's code, copied into api/_abart/board by api/_abart/sync.sh).
// Made up players and plays only (this repo is public). Zero network.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { createCanvas, loadImage } from '@napi-rs/canvas';
const { gamePictures, loadBoard } = await import('../api/_abart/index.js');

let ts = 1_800_000_000_000;
const shot = (side, who, kind, made, period = 1) => ({ id: 's' + ts, kind: 'shot', side, ...(side === 'us' ? { pid: who } : { onum: who }), shot: kind, made, period, ts: ts += 1000, by: 'u' });
const stat = (side, who, s, period = 1) => ({ id: 't' + ts, kind: 'stat', side, ...(side === 'us' ? { pid: who } : { onum: who }), stat: s, period, ts: ts += 1000, by: 'u' });
const sub = (pid, on) => ({ id: 'b' + ts, kind: 'sub', pid, on, period: 1, ts: ts += 1000, by: 'u', gc: 480 });
const rep = (n, f) => Array.from({ length: n }, f).flat();
const PLAYERS = [['p1', 'Alex Able', 3], ['p2', 'Ben Baker', 12], ['p3', 'Cal Cole', 20], ['p4', 'Dan Dorn', 22], ['p5', 'Eli East', 30], ['p6', 'Fin Ford', 41]].map(([id, name, num]) => ({ id, name, num, active: true }));
const LINEUP = [
  ...['p1', 'p2', 'p3', 'p4', 'p5'].map((p) => sub(p, true)),
  ...rep(6, () => [shot('us', 'p1', '3', true), shot('us', 'p2', '2', true), shot('them', '5', '2', true), shot('us', 'p3', '2', false), stat('us', 'p1', 'ast')]),
  ...rep(5, () => [shot('us', 'p2', 'ft', true), shot('them', '11', '3', true, 2), stat('them', '5', 'to', 2), shot('us', 'p4', '2', true, 3), stat('us', 'p3', 'to', 3)]),
  { id: 'per2', kind: 'period', period: 2, ts: ts += 1000, by: 'u' },
];
const EVENTS = rep(6, (_, i) => [{ id: 'e' + i + 'a', pid: 'p3', stat: 'dreb', ts: ts += 500, period: 1, by: 'u' }, { id: 'e' + i + 'b', pid: 'p4', stat: 'defl', ts: ts += 500, period: 2, by: 'u' }, { id: 'e' + i + 'c', pid: 'p1', stat: 'stl', ts: ts += 500, period: 3, by: 'u' }]);
const GAME = { id: 'g1', status: 'final', type: 'game', opponent: 'Haverford', date: '2026-12-15', loc: 'away', us: 45, them: 27, source: 'live', finalAt: ts, period: 4,
  minutes: { p1: 28, p2: 26, p3: 20, p4: 18, p5: 12 }, pfouls: { p1: 2 }, totals: {} };
const TEAM = { name: 'Lower Merion Aces', color: '#850037' };

const isJpeg = (b) => Buffer.isBuffer(b) && b[0] === 0xff && b[1] === 0xd8 && b[b.length - 2] === 0xff && b[b.length - 1] === 0xd9;
// how much of a picture is not one flat color: a blank or failed drawing is all one color
async function busy(jpeg) {
  const im = await loadImage(jpeg), c = createCanvas(108, 135), x = c.getContext('2d');
  x.drawImage(im, 0, 0, 108, 135);
  const d = x.getImageData(0, 0, 108, 135).data, seen = new Set();
  for (let i = 0; i < d.length; i += 4) seen.add((d[i] >> 4) + ',' + (d[i + 1] >> 4) + ',' + (d[i + 2] >> 4));
  return seen.size;
}

test('the board\'s four pictures for a finished game: box score, 10 Pack, Rate 3, Attitude Board', async () => {
  const pics = await gamePictures({ team: TEAM, players: PLAYERS, game: GAME, lineup: LINEUP, events: EVENTS, oppNames: { 5: 'Sam Stone' } });
  assert.deepEqual(pics.map((p) => [p.key, p.label, p.width, p.height]), [['box-score', 'Box score', 1080, 1350], ['10-pack', '10 Pack', 1080, 1350], ['rate-3', 'Rate 3', 1080, 1350], ['attitude-board', 'Attitude Board', 1080, 1350]]);
  for (const p of pics) {
    assert.ok(isJpeg(p.jpeg), p.key + ' is a JPEG');
    assert.ok(p.jpeg.length > 40e3 && p.jpeg.length < 1.5e6, p.key + ' is a real picture, and small enough to ride in an email: ' + p.jpeg.length);
    assert.ok(await busy(p.jpeg) >= 12, p.key + ' is drawn, not blank');
  }
  assert.ok(new Set(pics.map((p) => p.jpeg.length)).size > 1, 'they are different pictures');
});

test('the numbers on the pictures are the board\'s own: its data for this game', async () => {
  await gamePictures({ team: TEAM, players: PLAYERS, game: GAME, lineup: LINEUP, events: EVENTS });
  const { run } = loadBoard();
  const B = JSON.parse(run('JSON.stringify(gameBoxData())')), T = JSON.parse(run('JSON.stringify(tenPackData())')), A = JSON.parse(run('JSON.stringify(gameTeamData())'));
  assert.equal(B.us, 45); assert.equal(B.them, 27); assert.equal(B.usTot.pts, 45, 'the log adds up to the score'); assert.equal(B.themTot.pts, 27);
  assert.deepEqual(B.rows.slice(0, 2).map((r) => [r.name, r.t.pts]), [['Alex Able', 18], ['Ben Baker', 17]]);
  assert.equal(T.items.find((i) => i.k === 'ast').res, 'win'); assert.ok(T.n >= 8);
  assert.equal(A.energy, 18, 'six rebounds, six deflections, six steals'); assert.equal(A.rows.length, 5, 'the five who played');
});

test('no logo, no photos, no hustle plays, an opponent nobody numbered: still pictures', async () => {
  const lineup = LINEUP.map((l) => (l.side === 'them' ? { ...l, onum: undefined } : l));
  const pics = await gamePictures({ team: { name: 'Lower Merion Aces' }, players: PLAYERS, game: { ...GAME, id: 'g2' }, lineup, events: [] });
  assert.deepEqual(pics.map((p) => p.key), ['box-score', '10-pack', 'rate-3', 'attitude-board'], 'the board still lists everyone who played, with their minutes');
  for (const p of pics) assert.ok(isJpeg(p.jpeg));
});

test('a game with nothing in it gives no pictures (and the email goes as the tables)', async () => {
  const pics = await gamePictures({ team: TEAM, players: PLAYERS, game: { ...GAME, id: 'g3', us: 0, them: 0, minutes: {} }, lineup: [], events: [] });
  assert.deepEqual(pics.map((p) => p.key), []);
});

test('the board code here is the copy sync.sh made, and it never reaches Firebase', () => {
  const v = readFileSync(new URL('../api/_abart/board/VERSION', import.meta.url), 'utf8').trim();
  assert.match(v, /^[0-9a-f]{7,} /, 'VERSION says which board commit this is: ' + v);
  const { run } = loadBoard();
  assert.equal(run('DEMO_MODE'), true, 'practice mode: its database is in memory');
  assert.throws(() => run('firebase.firestore()'), /never reach the real Firebase/);
});
