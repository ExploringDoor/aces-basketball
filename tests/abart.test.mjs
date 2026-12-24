// Offline test: the Attitude Board's own pictures, drawn on the server for the postgame email
// (api/_abart/index.js runs the board's code, copied into api/_abart/board by api/_abart/sync.sh).
// Made up players and plays only (this repo is public). Zero network.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { createCanvas, loadImage } from '@napi-rs/canvas';
const { gamePictures, loadBoard, imageSize, MAX_SIDE } = await import('../api/_abart/index.js');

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

// ---- from the cold review of the first version
const png = (w, h, color) => { const c = createCanvas(w, h), x = c.getContext('2d'); x.fillStyle = color; x.fillRect(0, 0, w, h); x.fillStyle = '#fff'; x.fillRect(w / 4, h / 4, w / 2, h / 2); return c.toBuffer('image/png'); };
const dataUrl = (buf, type = 'png') => `data:image/${type};base64,` + buf.toString('base64');
const same = (a, b) => a.length === b.length && a.every((p, i) => p.key === b[i].key && p.jpeg.equals(b[i].jpeg));

test('each font weight the board asks for draws as its own weight', () => {
  loadBoard();
  const x = createCanvas(10, 10).getContext('2d');
  const w = (font) => { x.font = font; return x.measureText('Lower Merion Aces 0123456789').width; };
  const cond = [500, 600, 700, 800].map((t) => w(`${t} 100px 'Barlow Condensed'`));
  assert.ok(cond[0] < cond[1] && cond[1] < cond[2] && cond[2] < cond[3], 'Barlow Condensed 500 < 600 < 700 < 800: ' + cond.map((v) => v.toFixed(0)).join(' '));
  assert.ok(w("400 100px Barlow") < w("600 100px Barlow"), 'Barlow Regular and SemiBold are two faces');
  assert.notEqual(w("400 100px Anton"), w("400 100px Barlow"), 'Anton is its own face');
  // the glyphs the pictures use beyond plain letters and digits are in the fonts (no blank boxes on a server with no system fonts)
  for (const fam of ["'Barlow Condensed'", 'Barlow', 'Anton']) for (const ch of ['−', '·', '%', '#', '+', '/']) assert.ok(w(`600 100px ${fam}`.replace('600 100px Anton', '400 100px Anton')) > 0 && (() => { x.font = `600 40px ${fam}`; return x.measureText(ch).width > 4; })(), fam + ' has ' + JSON.stringify(ch));
});

test('a logo and head shots are drawn into the pictures', async () => {
  const bare = await gamePictures({ team: TEAM, players: PLAYERS, game: GAME, lineup: LINEUP, events: EVENTS });
  const logo = dataUrl(png(300, 300, '#00aa55'));
  const withArt = await gamePictures({ team: { ...TEAM, logo }, players: PLAYERS.map((p) => ({ ...p, photo: dataUrl(png(200, 200, '#2244ff')) })), game: GAME, lineup: LINEUP, events: EVENTS });
  assert.equal(withArt.length, 4);
  for (const k of ['box-score', '10-pack', 'rate-3', 'attitude-board']) assert.ok(!withArt.find((p) => p.key === k).jpeg.equals(bare.find((p) => p.key === k).jpeg), k + ' changes when the team has a logo');
  const noPhoto = await gamePictures({ team: { ...TEAM, logo }, players: PLAYERS, game: GAME, lineup: LINEUP, events: EVENTS });
  assert.ok(!withArt[3].jpeg.equals(noPhoto[3].jpeg), 'the head shots are on the Attitude Board picture');
});

test('one game after another: the second is exactly what it is on its own', async () => {
  const other = { ...GAME, id: 'gB', opponent: 'Radnor', us: 12, them: 4, minutes: { p1: 5 } };
  const otherLog = [...['p1', 'p2', 'p3', 'p4', 'p5'].map((p) => sub(p, true)), ...rep(4, () => [shot('us', 'p5', '3', true), shot('them', '9', '2', false)]), shot('them', '9', '2', true), shot('them', '9', '2', true)];
  const alone = await gamePictures({ team: TEAM, players: PLAYERS, game: other, lineup: otherLog, events: [] });
  await gamePictures({ team: { ...TEAM, logo: dataUrl(png(300, 300, '#00aa55')) }, players: PLAYERS, game: GAME, lineup: LINEUP, events: EVENTS, oppNames: { 5: 'Sam Stone' } });
  const after = await gamePictures({ team: TEAM, players: PLAYERS, game: other, lineup: otherLog, events: [] });
  assert.ok(same(alone, after), 'nothing of the game before it is left on the pictures');
});

test('a long bench and a full opponent box still draw', async () => {
  const many = Array.from({ length: 14 }, (_, i) => ({ id: 'q' + i, name: 'Player Number' + i, num: i + 1, active: true }));
  const log = [...many.slice(0, 5).map((p) => sub(p.id, true)), ...many.flatMap((p) => [shot('us', p.id, '2', true), shot('us', p.id, 'ft', false)]), ...Array.from({ length: 9 }, (_, i) => shot('them', String(i + 1), '2', true))];
  const g = { ...GAME, id: 'gC', us: 28, them: 18, minutes: Object.fromEntries(many.map((p) => [p.id, 8])) };
  const pics = await gamePictures({ team: TEAM, players: many, game: g, lineup: log, events: [] });
  assert.deepEqual(pics.map((p) => p.key), ['box-score', '10-pack', 'rate-3', 'attitude-board']);
});

test('picture sizes are read from the first bytes, and anything huge is never decoded', async () => {
  const c = createCanvas(40, 30); c.getContext('2d').fillRect(0, 0, 40, 30);
  assert.deepEqual(imageSize(c.toBuffer('image/png')), { w: 40, h: 30 });
  assert.deepEqual(imageSize(c.toBuffer('image/jpeg', 80)), { w: 40, h: 30 });
  assert.deepEqual(imageSize(c.toBuffer('image/webp', 80)), { w: 40, h: 30 });
  assert.deepEqual(imageSize(Buffer.concat([Buffer.from('GIF89a'), Buffer.from([40, 0, 30, 0]), Buffer.alloc(20)])), { w: 40, h: 30 });
  assert.equal(imageSize(Buffer.from('not a picture at all, just words')), null); assert.equal(imageSize(Buffer.alloc(4)), null);
  // a small file that says it is 15,000 pixels a side (it would be most of a gigabyte decoded): a PNG header and nothing else
  const huge = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]), Buffer.from('IHDR'), Buffer.from([0, 0, 0x3a, 0x98, 0, 0, 0x3a, 0x98, 8, 3, 0, 0, 0]), Buffer.alloc(20)]);
  assert.deepEqual(imageSize(huge), { w: 15000, h: 15000 }); assert.ok(15000 > MAX_SIDE);
  const before = process.memoryUsage().rss;
  const real = png(MAX_SIDE + 400, MAX_SIDE + 400, '#123456');                         // a real one just over the line
  const pics = await gamePictures({ team: { ...TEAM, logo: dataUrl(huge) }, players: PLAYERS.map((p) => ({ ...p, photo: dataUrl(real) })), game: GAME, lineup: LINEUP, events: EVENTS });
  const plainPics = await gamePictures({ team: TEAM, players: PLAYERS, game: GAME, lineup: LINEUP, events: EVENTS });
  assert.ok(same(pics, plainPics), 'drawn as if the team had no logo and no head shots');
  assert.ok(process.memoryUsage().rss - before < 300e6, 'and nothing big was ever decoded');
});

test('a play or a total named like something every object has ("toString") is left out, and nothing reads NaN', async () => {
  const events = EVENTS.concat([{ id: 'x1', pid: 'p1', stat: 'toString', ts: ts += 1, period: 1, by: 'u' }, { id: 'x2', pid: 'constructor', stat: 'dreb', ts: ts += 1, period: 1, by: 'u' }]);
  const game = { ...GAME, totals: JSON.parse('{"p1":{"toString":3,"valueOf":2},"__proto__":{"dreb":9},"hasOwnProperty":{"dreb":1}}') };
  const pics = await gamePictures({ team: TEAM, players: PLAYERS, game, lineup: LINEUP, events });
  assert.equal(pics.length, 4);
  const { run } = loadBoard();
  const T = JSON.parse(run('JSON.stringify(tenPackData())')), R = JSON.parse(run('JSON.stringify(rate3Data())'));
  assert.equal(T.items.find((i) => i.k === 'energy').us, '18', 'the same 18 as without them'); assert.equal(R.items.find((i) => i.k === 'energy').us, 18);
  assert.equal({}.dreb, undefined);
});
