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
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { createCanvas, GlobalFonts, loadImage } from '@napi-rs/canvas';

const DIR = join(process.cwd(), 'api', '_abart');     // bundled with the function (vercel.json includeFiles)
const FILES = ['config.js', 'fakedb.js', 'app.js', 'exportart.js', 'box.js'];
// file -> [family the board asks for, weight]. Where the board asks for a weight that isn't here
// (Barlow Condensed 900 and 500, Barlow 500) the nearest one is used.
const FONTS = [['Anton-Regular.ttf', 'Anton'], ['BarlowCondensed-600.ttf', 'Barlow Condensed'], ['BarlowCondensed-700.ttf', 'Barlow Condensed'],
  ['BarlowCondensed-800.ttf', 'Barlow Condensed'], ['Barlow-Regular.ttf', 'Barlow'], ['Barlow-SemiBold.ttf', 'Barlow']];
let fontsDone = false;
function fonts() {
  if (fontsDone) return;
  const have = new Set(readdirSync(join(DIR, 'fonts')));
  for (const [f, fam] of FONTS) if (have.has(f)) GlobalFonts.registerFromPath(join(DIR, 'fonts', f), fam);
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

const dataUrlImage = async (src) => {
  const m = /^data:image\/(png|jpe?g|webp|gif);base64,([A-Za-z0-9+/=]+)$/.exec(String(src || ''));
  if (!m) return null;
  try { return await loadImage(Buffer.from(m[2], 'base64')); } catch (e) { return null; }
};

/**
 * The four pictures for one finished game. team: the board's team doc; players, lineup, events: the docs
 * as the board saved them (each with its id); game: the game doc; oppNames: { jersey: name } when known.
 * -> [{ key, label, width, height, jpeg: Buffer }]  (a picture the board has nothing for is left out)
 */
export async function gamePictures({ team, players, game, lineup, events, oppNames = {}, quality = 88 }) {
  const { run, ctx, S } = loadBoard();
  ctx.__in = { team: team || {}, players: players || [], game, lineup: lineup || [], events: events || [], opp: oppNames || {} };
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
  const [logo, mark] = await Promise.all([dataUrlImage(S.team && S.team.logo), dataUrlImage(S.team && S.team.mark)]);
  const render = run('ExportArt.render');
  const out = [];
  for (const [look, data, key, label] of D) {
    if (look === 'everyone') for (const r of data.rows || []) if (r.photo && !r.img) r.img = await dataUrlImage(r.photo);
    const cv = render(look, data, { logo, mark });
    out.push({ key, label, width: cv.width, height: cv.height, jpeg: cv.toBuffer('image/jpeg', quality) });
  }
  return out;
}
