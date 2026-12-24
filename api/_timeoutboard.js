// The timeout board (Adam, 12/23/26: "a timeout board, whenever there is a timeout, we can see all
// different stats"): one phone screen for the 30 to 60 seconds of a timeout, inside Game night.
// Pure code, no network. Everything comes from what the Attitude Board already saves; nothing is
// written anywhere.
//   - the stretch: the score since the last timeout the scorer logged; when no timeout has been
//     logged tonight (the managers often don't tap them), the quarter being played
//   - do this: the biggest thing in this quarter's numbers, else in the whole game's
//   - fouls to give, timeouts left, the arrow
//   - our five on the floor: points, fouls, energy (hustle points) and plus/minus
//     (Adam: no rest clock; energy and plus/minus instead)
//   - their hot hand, and late in a close game who to foul
import { boxFromBoard, attFromBoard, cleanPlay, cleanHustle } from './_boxmail.js';
import { advice, bonus, periodName } from './_gamenight.js';

const int = (v) => { const n = Number(v); return Number.isFinite(n) && n >= 0 && n <= 999 ? Math.floor(n) : 0; };
const clip = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u001f]/g, '').trim().slice(0, n);
const PTS = { 2: 2, 3: 3, ft: 1 };
export const TO_FULL = 3, TO_SHORT = 2;      // NFHS: three 60s and two 30s a game, one more 60 in overtime
export const LATE_MARGIN = 8;                // "late and close": the 4th quarter or overtime within this many

/** Timeouts left for both sides, from the board's own count of the ones used. */
export function timeoutsLeft(game) {
  const full = TO_FULL + (int(game.period) >= 5 ? 1 : 0);
  const side = (s) => { const u = (game.to && game.to[s]) || {}; return { full: Math.max(0, full - int(u.full)), short: Math.max(0, TO_SHORT - int(u.short)) }; };
  const used = ['us', 'them'].reduce((a, s) => a + int(game.to && game.to[s] && game.to[s].full) + int(game.to && game.to[s] && game.to[s].short), 0);
  return { us: side('us'), them: side('them'), used };
}

/**
 * -> the timeout board for a game that has started.
 *   rep: this game's nightReport (scope 'game'), for the whole-game advice, their scorers and the foul lists
 */
export function timeoutBoard({ game, lineup, events, players, team, rep, nowMs = Date.now() }) {
  const live = game.status === 'live';
  const period = Math.max(1, Math.min(9, int(game.period) || 1));
  const docs = (lineup || []).map(cleanPlay).filter(Boolean).sort((a, b) => a.ts - b.ts);
  const hus = (events || []).map(cleanHustle).filter(Boolean);
  const made = docs.filter((l) => l.kind === 'shot' && l.made);
  const us = int(game.us), them = int(game.them);

  // the stretch: since the last timeout on the board, else this quarter
  const tot = live && game.tot && typeof game.tot === 'object' && Number(game.tot.at) > 0 ? { side: game.tot.side === 'them' ? 'them' : 'us', len: Math.max(20, Math.min(120, int(game.tot.len) || 60)), at: Number(game.tot.at) } : null;
  const clock = tot && nowMs - tot.at < (tot.len + 20) * 1000 ? tot : null;
  const cur = clock ? clock.at : live ? nowMs : Infinity;
  const prev = docs.filter((l) => l.kind === 'timeout' && l.ts < cur - 1000).map((l) => l.ts).pop() || 0;
  const inStretch = prev ? (l) => l.ts > prev : (l) => l.period === period;
  const sm = made.filter(inStretch);
  const sum = (side) => sm.filter((l) => l.side === side).reduce((a, l) => a + PTS[l.shot], 0);
  const names = Object.fromEntries((rep.theirs || []).map((p) => [p.num, p.name]));
  const pname = Object.fromEntries((players || []).map((p) => [p.id, { num: p.num == null ? '' : String(p.num).slice(0, 3), name: clip(p.name, 40) }]));
  const top = (side) => {
    const by = {};
    for (const l of sm) if (l.side === side) { const k = side === 'us' ? l.pid : l.onum; if (k && k !== 'unk') by[k] = (by[k] || 0) + PTS[l.shot]; }
    const [k, n] = Object.entries(by).sort((a, b) => b[1] - a[1])[0] || [];
    if (!k || n < 4) return null;
    return side === 'us' ? { num: (pname[k] || {}).num || '', name: (pname[k] || {}).name || '', pts: n } : { num: k, name: names[k] || '', pts: n };
  };
  // the run going on right now: the points one side has scored since the other last did
  let run = null;
  if (made.length) {
    const side = made[made.length - 1].side;
    let pts = 0;
    for (let i = made.length - 1; i >= 0 && made[i].side === side; i--) pts += PTS[made[i].shot];
    if (pts >= 5) run = { side, pts };
  }
  const stretch = { since: prev ? 'timeout' : 'quarter', label: prev ? 'Since the last timeout' : periodName(period) + (live ? ' so far' : ''), us: sum('us'), them: sum('them'), run, theirs: top('them'), ours: top('us') };

  // do this: this quarter's numbers first (they are what a timeout can fix), else the whole game's
  const qDocs = (lineup || []).filter((l) => l && (Number(l.period) || 1) === period);
  const qFouls = { us: {}, them: {} };
  for (const l of docs) if (l.kind === 'foul' && l.period === period) { if (l.side === 'us') { if (l.pid) qFouls.us[l.pid] = (qFouls.us[l.pid] || 0) + 1; } else { const k = l.onum || 'unk'; qFouls.them[k] = (qFouls.them[k] || 0) + 1; } }
  const qBox = boxFromBoard({ game: { ...game, pfouls: qFouls.us, ofouls: qFouls.them, minutes: null, noMins: true, totals: {} }, lineup: qDocs, events: (events || []).filter((e) => e && (Number(e.period) || 1) === period), players });
  const qTheirs = qBox.oppRows.filter((o) => o.onum && o.onum !== 'unk').map((o) => ({ num: o.onum, name: names[o.onum] || '', pts: o.t.pts, fg3m: o.t.fg3m, ppg: 0 }));
  const qAdv = advice({ us: qBox.usTot, them: qBox.themTot, ours: [], theirs: qTheirs, energy: null, quarters: {}, k: 0.5, themPts: qBox.themTot.pts });
  const doThis = qAdv.change[0] ? { ...qAdv.change[0], span: 'This quarter' } : rep.change && rep.change[0] ? { ...rep.change[0], span: 'Tonight' } : null;
  const keep = !doThis && rep.good && rep.good[0] ? rep.good[0] : null;

  // our five on the floor
  const box = boxFromBoard({ game, lineup, events, players });
  const att = attFromBoard({ game, events: hus, players, team: team || {} });
  const energy = Object.fromEntries(att.rows.map((r) => [r.pid, r.sum]));
  const on = game.oncourt && typeof game.oncourt === 'object' ? Object.keys(game.oncourt).filter((k) => game.oncourt[k] === true) : [];
  const rowOf = Object.fromEntries(box.rows.map((r) => [r.key, r]));
  const floor = on.map((pid) => {
    const r = rowOf[pid], p = pname[pid] || { num: '', name: '' };
    return { num: p.num, name: p.name, pts: r ? r.t.pts : 0, pf: int(game.pfouls && game.pfouls[pid]), energy: int(energy[pid]), pm: r && r.pm != null ? r.pm : 0 };
  }).filter((p) => p.name).sort((a, b) => (parseInt(a.num, 10) || 0) - (parseInt(b.num, 10) || 0)).slice(0, 5);

  const scorer = (rep.theirs || []).filter((p) => p.pts >= 8).sort((a, b) => b.pts - a.pts)[0];
  const hot = scorer ? { num: scorer.num, name: scorer.name, pts: scorer.pts, threes: scorer.fg3m } : null;
  const close = live && period >= 4 && Math.abs(us - them) <= LATE_MARGIN;
  const F = rep.foul || { foul: [], never: [] };
  const late = close && (F.foul.length || F.never.length) ? { foul: F.foul.slice(0, 2).map((r) => ({ num: r.num, name: r.name, pct: r.pct })), never: F.never.slice(0, 2).map((r) => ({ num: r.num, name: r.name, pct: r.pct })) } : null;

  return {
    clock, period, us, them, margin: us - them, arrow: game.arrow === 'us' || game.arrow === 'them' ? game.arrow : '',
    stretch, doThis, keep, bonus: live ? bonus(game, team) : null, timeouts: timeoutsLeft(game), floor, hot, late,
  };
}
