// The Attitude Board's pictures, drawn on the server for the postgame email (Adam, 12/24/26: "i wish the
// email would have better graphics like the pics do when I download them off the site and not just
// basic text"). These are the board's "Download for Gregg" four: the box score, the 10 Pack, Rate 3 and
// the Attitude Board with every player.
//
// Nothing is re-drawn or re-counted here. The board's own code runs as it is (board/*.js, copied from the
// attitude-board repo by sync.sh): it is loaded into a sandbox with a stand-in page and its practice
// database (?demo=1, so it never reaches Firebase), handed the game exactly as the board saved it, and
// asked for the same data and the same drawing it uses for Save picture. Only the canvas is real
// (@napi-rs/canvas, with the board's three fonts from fonts/).
//
// Everything here is an extra to the email: api/box-email.js catches whatever goes wrong and sends the
// email without pictures.
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createCanvas, GlobalFonts, loadImage } from '@napi-rs/canvas';

const DIR = join(process.cwd(), 'api', '_abart');     // bundled with the function (vercel.json includeFiles)
const FILES = ['config.js', 'fakedb.js', 'app.js', 'exportart.js', 'box.js'];
// [file, the family the board asks for, its weight]. Each file is registered WITH its weight: several
// files given one family name and no weight all draw as the last one registered (the first version of
// this drew every number ExtraBold). The board also asks for Barlow Condensed 900 and Barlow 500, which
// are not here: those draw as the nearest weight (800, and Regular).
const FONTS = [['Anton-Regular.ttf', 'Anton', 400], ['BarlowCondensed-500.woff2', 'Barlow Condensed', 500], ['BarlowCondensed-600.ttf', 'Barlow Condensed', 600],
  ['BarlowCondensed-700.ttf', 'Barlow Condensed', 700], ['BarlowCondensed-800.ttf', 'Barlow Condensed', 800], ['Barlow-Regular.ttf', 'Barlow', 400], ['Barlow-SemiBold.ttf', 'Barlow', 600]];
let fontsDone = false;
/* Every font or no pictures: a picture drawn with a font missing has blank or wrong text, and the
   email's tables are better than that. */
function fonts() {
  if (fontsDone) return;
  for (const [f, family, weight] of FONTS) {
    const key = GlobalFonts.registerFromPath(join(DIR, 'fonts', f), family, { weight });
    if (!key) throw new Error('font not loaded: ' + f);
  }
  for (const fam of ['Anton', 'Barlow Condensed', 'Barlow']) if (!GlobalFonts.has(fam)) throw new Error('font family missing: ' + fam);
  fontsDone = true;
}

/* a forgiving page element: remembers what is assigned to it, does nothing */
function fakeEl(tag, id) {
  const set = new Set();
  const el = {
    id: id || '', tagName: String(tag || 'div').toUpperCase(), hidden: false, disabled: false, checked: false, innerHTML: '', textContent: '', value: '', className: '',
    title: '', src: '', href: '', download: '', files: [], children: [], dataset: {}, style: { setProperty() {}, removeProperty() {} }, clientWidth: 320, clientHeight: 200, attrs: {},
    classList: { add: (...c) => c.forEach((x) => set.add(x)), remove: (...c) => c.forEach((x) => set.delete(x)), toggle: (c, f) => { const on = f === undefined ? !set.has(c) : !!f; if (on) set.add(c); else set.delete(c); return on; }, contains: (c) => set.has(c) },
    addEventListener() {}, removeEventListener() {}, dispatchEvent() { return true; }, appendChild(c) { el.children.push(c); return c; }, prepend() {}, append() {}, after() {}, before() {}, remove() {},
    insertBefore(c) { return c; }, replaceChildren() {}, click() {}, focus() {}, blur() {}, select() {}, scrollIntoView() {}, closest() { return null; }, contains() { return false; },
    setAttribute(k, v) { el.attrs[k] = String(v); }, getAttribute(k) { return k in el.attrs ? el.attrs[k] : null; }, removeAttribute(k) { delete el.attrs[k]; },
    querySelector() { return fakeEl('div'); }, querySelectorAll() { return []; }, getBoundingClientRect() { return { left: 0, top: 0, width: 500, height: 470, right: 500, bottom: 470 }; },
  };
  return el;
}

let board = null;
/** The board's code, loaded once per function instance. -> { run, ctx, S } */
export function loadBoard() {
  if (board) return board;
  fonts();
  const els = new Map();
  const getEl = (id) => { if (!els.has(id)) els.set(id, fakeEl('div', id)); return els.get(id); };
  const store = new Map();
  const localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k), clear: () => store.clear() };
  const never = (what) => () => { throw new Error('the pictures must never reach the real Firebase: ' + what); };
  const document = {
    getElementById: getEl, createElement: (tag) => (String(tag).toLowerCase() === 'canvas' ? createCanvas(1, 1) : fakeEl(tag)), createElementNS: (ns, tag) => fakeEl(tag),
    querySelectorAll: () => [], querySelector: () => null, addEventListener() {}, removeEventListener() {},
    body: fakeEl('body'), head: fakeEl('head'), documentElement: fakeEl('html'), activeElement: null, currentScript: null, title: '', visibilityState: 'hidden', fonts: { ready: Promise.resolve() },
  };
  const sandbox = {
    document, localStorage, sessionStorage: localStorage,
    location: { search: '?demo=1', pathname: '/', hostname: 'localhost', protocol: 'http:', origin: 'http://localhost', host: 'localhost', hash: '', href: 'http://localhost/?demo=1' },
    navigator: { onLine: true, vibrate: () => true, userAgent: 'aces-site' },
    firebase: { initializeApp() {}, auth: never('firebase.auth()'), firestore: Object.assign(never('firebase.firestore()'), { FieldValue: {} }) },
    fetch: () => new Promise(() => {}),                   // the demo seed never loads: the game is handed in below
    console, URL, URLSearchParams, Blob, TextEncoder, TextDecoder, structuredClone, queueMicrotask,
    setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {}, requestAnimationFrame: () => 0, cancelAnimationFrame() {},
    matchMedia: () => ({ matches: false, addEventListener() {}, addListener() {} }), alert() {}, confirm: () => false, prompt: () => null, print() {}, open: () => null,
    addEventListener() {}, removeEventListener() {}, scrollTo() {},
  };
  sandbox.window = sandbox; sandbox.self = sandbox;
  const ctx = vm.createContext(sandbox);
  for (const f of FILES) vm.runInContext(readFileSync(join(DIR, 'board', f), 'utf8'), ctx, { filename: 'board/' + f });
  const run = (code) => vm.runInContext(code, ctx);
  if (!run('DEMO_MODE')) throw new Error('the board did not start in practice mode');
  board = { run, ctx, S: run('S') };
  return board;
}

/* A picture's size from its first bytes (PNG, JPEG, GIF, WebP), or null. Read BEFORE decoding: a logo or
   a head shot is a few hundred pixels, but a file can be small on disk and 15,000 pixels a side, which
   decoded is most of a gigabyte and would take the whole function down with it. */
export function imageSize(b) {
  if (!Buffer.isBuffer(b) || b.length < 24) return null;
  if (b.readUInt32BE(0) === 0x89504e47 && b.toString('latin1', 12, 16) === 'IHDR') return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
  if (b.toString('latin1', 0, 3) === 'GIF') return { w: b.readUInt16LE(6), h: b.readUInt16LE(8) };
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP' && b.length >= 30) {
    const k = b.toString('latin1', 12, 16);
    if (k === 'VP8X') return { w: 1 + b.readUIntLE(24, 3), h: 1 + b.readUIntLE(27, 3) };
    if (k === 'VP8 ') return { w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff };
    if (k === 'VP8L') { const v = b.readUInt32LE(21); return { w: 1 + (v & 0x3fff), h: 1 + ((v >> 14) & 0x3fff) }; }
    return null;
  }
  if (b[0] === 0xff && b[1] === 0xd8) {
    for (let i = 2; i + 9 < b.length;) {
      if (b[i] !== 0xff) return null;
      const m = b[i + 1];
      if (m === 0xff) { i++; continue; }
      if ((m >= 0xd0 && m <= 0xd9) || m === 0x01) { i += 2; continue; }
      const len = b.readUInt16BE(i + 2);
      if (len < 2) return null;
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { w: b.readUInt16BE(i + 7), h: b.readUInt16BE(i + 5) };
      i += 2 + len;
    }
  }
  return null;
}
export const MAX_SIDE = 2000;                       // the board saves logos and head shots far smaller than this
const dataUrlImage = async (src) => {
  const m = /^data:image\/(png|jpe?g|webp|gif);base64,([A-Za-z0-9+/=]+)$/.exec(String(src || ''));
  if (!m) return null;                               // (an SVG logo is left out: the picture is drawn without it)
  try {
    const buf = Buffer.from(m[2], 'base64'), size = imageSize(buf);
    if (!size || !(size.w >= 1 && size.h >= 1 && size.w <= MAX_SIDE && size.h <= MAX_SIDE)) return null;
    return await loadImage(buf);
  } catch (e) { return null; }
};
// A name that every object already answers to ("toString", "constructor", "__proto__"...) can't be a
// player or a stat: as a key it reads as a function, and the board's sums turn into NaN.
const plainKey = (k) => typeof k === 'string' && !(k in Object.prototype);
const VM_MS = 12000;                                 // the board's own code, per step (a normal game takes well under a second)
const finiteAll = (v, depth = 0) => (typeof v === 'number' ? Number.isFinite(v) : !v || typeof v !== 'object' || depth > 6 || Object.values(v).every((x) => finiteAll(x, depth + 1)));

/**
 * The four pictures for one finished game. team: the board's team doc; players, lineup, events: the docs
 * as the board saved them (each with its id); game: the game doc; oppNames: { jersey: name } when known.
 * -> [{ key, label, width, height, jpeg: Buffer }]  (a picture the board has nothing for is left out)
 */
export async function gamePictures({ team, players, game, lineup, events, oppNames = {}, quality = 88 }) {
  const { ctx, S } = loadBoard();
  const run = (code) => vm.runInContext(code, ctx, { timeout: VM_MS });
  // only plays and totals with real player and stat names go in
  const okPlay = (d) => d && typeof d === 'object' && (d.pid == null || plainKey(String(d.pid))) && (d.stat == null || plainKey(String(d.stat)));
  const totals = {};
  for (const [pid, t] of Object.entries((game && game.totals && typeof game.totals === 'object' && game.totals) || {})) {
    if (plainKey(pid) && t && typeof t === 'object') totals[pid] = Object.fromEntries(Object.entries(t).filter(([k, v]) => plainKey(k) && typeof v === 'number' && Number.isFinite(v)));
  }
  ctx.__in = { team: team || {}, players: (players || []).filter((p) => p && plainKey(String(p.id))), game: { ...game, totals },
    lineup: (lineup || []).filter(okPlay), events: (events || []).filter(okPlay), opp: oppNames || {} };
  // the game goes in through the board's own cleaners, exactly as a phone would hold it
  run(`(function () {
    const I = __in;
    S.user = { uid: "aces-site" }; S.role = "coach"; S.share = false; S.teamId = "t"; S.gameId = String(I.game.id);
    S.team = cleanTeam(I.team);
    S.players = I.players.map((p) => cleanPlayer(String(p.id), p)).filter(Boolean);
    S.game = cleanGame(String(I.game.id), I.game); S.games = [S.game];
    S.lineup = I.lineup.map((d) => cleanLineup(String(d.id), d)).filter(Boolean).sort((a, b) => a.ts - b.ts);
    S.events = I.events.map((d) => cleanEvent(String(d.id), d)).filter(Boolean).sort((a, b) => a.ts - b.ts);
    S.undoStack = []; S.boardPeriod = 0; S.gpriv = { notes: {}, crew: { devices: {} } };
    S.oppRoster = cleanOppPlayers(Object.fromEntries(Object.entries(I.opp).map(([n, name]) => [n, name])));
  })()`);
  const D = run(`(function () {
    const g = S.game, out = [];
    const B = gameBoxData(), TP = tenPackData(), R3 = rate3Data(), Team = gameTeamData();
    // a game nobody shot in has no box score to picture (a row of zeros is not one)
    if (!B || !B.rows.length || !(B.usTot.fga + B.usTot.fta + B.themTot.fga + B.themTot.fta)) return out;
    out.push(["clean", B, "box-score", "Box score"]);
    if (TP) out.push(["tenpack", TP, "10-pack", "10 Pack"]);
    if (R3) out.push(["rate3", R3, "rate-3", "Rate 3"]);
    if (Team && Team.rows.length) out.push(["everyone", Team, "attitude-board", "Attitude Board"]);
    return out;
  })()`);
  // a number that isn't a number anywhere in what is about to be drawn: no pictures (the tables go instead)
  for (const [look, data] of D) if (!finiteAll(look === 'clean' ? [data.usTot, data.themTot, data.rows.map((r) => r.t), data.teamAtt] : look === 'everyone' ? [data.energy, data.teamTot, data.rows.map((r) => [r.sum, r.t])] : data)) throw new Error('not a number in the ' + look + ' picture');
  const [logo, mark] = await Promise.all([dataUrlImage(S.team && S.team.logo), dataUrlImage(S.team && S.team.mark)]);
  const out = [];
  for (const [look, data, key, label] of D) {
    if (look === 'everyone') for (const r of data.rows || []) if (r.photo && !r.img) r.img = await dataUrlImage(r.photo);
    ctx.__draw = { look, data, assets: { logo, mark } };
    const cv = run('ExportArt.render(__draw.look, __draw.data, __draw.assets)');
    out.push({ key, label, width: cv.width, height: cv.height, jpeg: cv.toBuffer('image/jpeg', quality) });
  }
  ctx.__draw = null; ctx.__in = null;
  return out;
}
