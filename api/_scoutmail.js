// The game day SCOUTING email (Adam, 12/11/26: "game day you send a complete detailed email against
// the team we are playing with all stats and great info"). Pure builders, no network: the handler is
// api/scout-email.js. Everything comes from the opponent box score doc the Hudl pull writes
// (scouting_meta/<site>_boxscores, see api/scouting.js): team.sum, team.players, team.games, us.
// Player row = [num, name, pts, fgm, fga, 3pm, 3pa, ftm, fta, oreb, dreb, ast, stl, blk, to, pf, gp, gs, extra].
// Team row   = [pts, fgm, fga, 3pm, 3pa, ftm, fta, oreb, dreb, ast, stl, blk, to, pf].
export const pctOf = (m, a) => (a ? Math.round((100 * m) / a) : 0);
const per = (n, g) => (g ? (n / g).toFixed(1) : '0.0');
const f1 = (v) => (Math.round(v * 10) / 10).toFixed(1);
const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Short scouting notes worked out from one player's numbers (also used on the Scouting board). */
export function playerTags(r, x) {
  const gp = r[16] || 1, fga = r[4], tpa = r[6], fta = r[8], out = [];
  if (!x || !x.z || !x.k) return out;
  if (x.usg >= 28 && fga >= 10) out.push('Their go to scorer');
  if (tpa >= 6 && pctOf(r[5], tpa) >= 35) out.push('Shooter, close out hard');
  else if (fga >= 8 && tpa / fga >= 0.5) out.push('Mostly shoots threes');
  if (fga >= 8 && (x.z.rim[1] + x.z.paint[1]) / fga >= 0.55) out.push('Lives at the rim');
  if (fga >= 8 && x.k.pullup[1] / fga >= 0.45) out.push('Shoots off the dribble');
  if (fta >= 6 && pctOf(r[7], fta) < 55) out.push('Poor foul shooter');
  if (fta >= 6 && pctOf(r[7], fta) >= 80) out.push('Do not foul him');
  if ((r[9] + r[10]) / gp >= 7) out.push('Big on the glass');
  if (r[11] / gp >= 4) out.push('Passer');
  if (r[12] / gp >= 2) out.push('Active hands');
  if (r[14] / gp >= 3) out.push('Turns it over');
  return out.slice(0, 4);
}

/**
 * Who to foul late and who never to foul: their late-game players (on the floor for a third of the
 * 4th quarter, or out there at the horn) by free throw shooting, this season plus last (5+ tries).
 * -> { foul: [...], never: [...] } rows { num, name, m, a, pct, now: 'm-a', last: 'm-a' | '' }.
 */
export function foulList(team) {
  const d = team && team.deep;
  if (!d || !Array.isArray(d.rot)) return { foul: [], never: [] };
  const rows = [];
  for (const r of d.rot) {
    if (!((r[2] && r[2][3] >= 33) || r[3] > 0)) continue;
    const p = (team.players || []).find((q) => q[0] === r[0] && q[1] === r[1]);
    if (!p) continue;
    const ly = p[18] && p[18].ly;
    const m = p[7] + (ly ? ly[6] : 0), a = p[8] + (ly ? ly[7] : 0);
    if (a < 5) continue;
    rows.push({ num: p[0], name: p[1], m, a, pct: pctOf(m, a), now: `${p[7]}-${p[8]}`, last: ly && ly[7] ? `${ly[6]}-${ly[7]}` : '' });
  }
  return { foul: rows.filter((x) => x.pct < 62).sort((x, y) => x.pct - y.pct).slice(0, 4), never: rows.filter((x) => x.pct >= 75).sort((x, y) => y.pct - x.pct).slice(0, 4) };
}

/** A starting scouting report from the film: { personnel, keys, overview } for the report editor. */
export function reportFromFilm(team) {
  const m = team.sum || {}, n = m.n || team.games.length || 1, d = team.deep;
  const personnel = team.players.slice(0, 14).map((r) => {
    const gp = r[16] || 1, tags = playerTags(r, r[18]);
    return { num: String(r[0] || '').slice(0, 3), name: String(r[1] || '').slice(0, 40), pos: '', ht: '', yr: '', role: r[17] >= Math.max(1, gp / 2) ? 'Starter' : 'Bench', hand: '',
      notes: `${per(r[2], gp)} ppg in ${r[16]} game${r[16] === 1 ? '' : 's'}. FG ${r[3]}-${r[4]}, 3PT ${r[5]}-${r[6]}, FT ${r[7]}-${r[8]}.${tags.length ? ` ${tags.join('. ')}.` : ''}`.slice(0, 300), guard: '' };
  });
  const lines = [];
  const wins = team.games.filter((g) => g.sf > g.sa).length;
  lines.push(`From ${n} game${n === 1 ? '' : 's'} on film (${wins}-${team.games.length - wins}).`);
  if (m.for && m.for.length) lines.push(`They score ${per(m.for[0], n)} a game and allow ${per(m.ag[0], n)}. About ${Math.round(m.pace || 0)} possessions a game.`);
  if (d && d.qf) { const mg = d.qf.map((v, i) => v - d.qa[i]); const Q = ['1st', '2nd', '3rd', '4th']; lines.push(`Best quarter: the ${Q[mg.indexOf(Math.max(...mg))]}. Worst: the ${Q[mg.indexOf(Math.min(...mg))]}.`); }
  const fl = foulList(team);
  if (fl.foul.length) lines.push(`Late in games, foul: ${fl.foul.map((x) => `#${x.num} ${x.name} (${x.m}-${x.a})`).join(', ')}.`);
  if (fl.never.length) lines.push(`Do not foul: ${fl.never.map((x) => `#${x.num} ${x.name} (${x.m}-${x.a})`).join(', ')}.`);
  return { personnel, keys: (m.keys || []).map((k) => String(k).slice(0, 160)), overview: lines.join('\n') };
}

/** Us vs them rows: { name, us, them, usSub, themSub, edge: 1 us | -1 them | 0 }. */
export function compareRows(us, sum) {
  if (!us || !sum || !Array.isArray(us.for) || !us.for.length || !Array.isArray(sum.for) || !sum.for.length) return [];
  const A = { n: us.n || 1, f: us.for, a: us.ag }, B = { n: sum.n || 1, f: sum.for, a: sum.ag };
  const num = (name, x, y, low) => ({ name, x, y, us: f1(x), them: f1(y), low });
  const pc = (name, mi, ai) => ({ name, x: pctOf(A.f[mi], A.f[ai]), y: pctOf(B.f[mi], B.f[ai]), us: `${pctOf(A.f[mi], A.f[ai])}%`, them: `${pctOf(B.f[mi], B.f[ai])}%`, usSub: `${A.f[mi]}-${A.f[ai]}`, themSub: `${B.f[mi]}-${B.f[ai]}`, pct: true });
  const rows = [
    num('Points a game', A.f[0] / A.n, B.f[0] / B.n), num('Points allowed', A.a[0] / A.n, B.a[0] / B.n, true),
    pc('Field goal %', 1, 2), pc('3 point %', 3, 4), num('3s made a game', A.f[3] / A.n, B.f[3] / B.n), pc('Free throw %', 5, 6),
    num('Free throws tried a game', A.f[6] / A.n, B.f[6] / B.n), num('Rebounds a game', (A.f[7] + A.f[8]) / A.n, (B.f[7] + B.f[8]) / B.n), num('Off. rebounds a game', A.f[7] / A.n, B.f[7] / B.n),
    num('Assists a game', A.f[9] / A.n, B.f[9] / B.n), num('Steals a game', A.f[10] / A.n, B.f[10] / B.n), num('Turnovers a game', A.f[12] / A.n, B.f[12] / B.n, true),
    num('Turnovers forced a game', A.a[12] / A.n, B.a[12] / B.n),
  ];
  for (const r of rows) r.edge = Math.abs(r.x - r.y) < (r.pct ? 1 : 0.05) ? 0 : ((r.x > r.y) !== !!r.low ? 1 : -1);
  return rows;
}
export function matchupNotes(us, sum) {
  if (!us || !sum || !Array.isArray(us.for) || !us.for.length || !Array.isArray(sum.for) || !sum.for.length) return [];
  const A = { n: us.n || 1, f: us.for, a: us.ag }, B = { n: sum.n || 1, f: sum.for, a: sum.ag };
  return [
    ['Their threes', `They make ${f1(B.f[3] / B.n)} a game (${B.f[3]}-${B.f[4]}). We give up ${f1(A.a[3] / A.n)} a game (${A.a[3]}-${A.a[4]}).`],
    ['Their offensive glass', `They get ${f1(B.f[7] / B.n)} offensive rebounds a game. We give up ${f1(A.a[7] / A.n)} a game.`],
    ['Their pressure', `They force ${f1(B.a[12] / B.n)} turnovers a game. We turn it over ${f1(A.f[12] / A.n)} times a game.`],
    ['Their free throws', `They shoot ${f1(B.f[6] / B.n)} a game. We commit ${f1(A.f[13] / A.n)} fouls a game.`],
    ['Our offensive glass', `We get ${f1(A.f[7] / A.n)} offensive rebounds a game. They give up ${f1(B.a[7] / B.n)} a game.`],
    ['Our pressure', `We force ${f1(A.a[12] / A.n)} turnovers a game. They turn it over ${f1(B.f[12] / B.n)} times a game.`],
  ];
}

const ZONES = [['rim', 'At the rim'], ['paint', 'Paint'], ['mid', 'Mid range'], ['corner3', 'Corner 3s'], ['wing3', 'Wing 3s'], ['top3', 'Top 3s']];

/** { subject, html, text } for one game. game = a row of aces-games.json, team = one box score team. */
export function buildScoutEmail({ game, team, us, coachKeys = [], site = 'https://www.aceshoops.com' }) {
  const m = team.sum || { n: team.games.length, keys: [], for: [], ag: [], lineups: [], pairs: [] };
  const n = m.n || 1, f = m.for || [], a = m.ag || [];
  const where = game.home || game.neutral ? 'vs' : 'at';
  const wins = team.games.filter((g) => g.sf > g.sa).length;
  const whenParts = [game.date, game.time, game.home ? 'Kobe Bryant Gymnasium' : game.venue].filter(Boolean);
  const when = whenParts.join(', ');
  const subject = `Scouting report: ${team.team}, ${game.date}${game.time ? ` ${game.time}` : ''}`;
  const M = '#6e1423', G = '#c9a44a';
  const h2 = (t) => `<tr><td style="padding:22px 24px 8px"><div style="font:700 12px Arial,Helvetica,sans-serif;letter-spacing:2px;text-transform:uppercase;color:${M};border-bottom:2px solid ${G};padding-bottom:5px">${esc(t)}</div></td></tr>`;
  const block = (inner) => `<tr><td style="padding:0 24px">${inner}</td></tr>`;
  const ol = (arr) => `<ol style="margin:4px 0 0;padding-left:22px;font:15px/1.5 Arial,Helvetica,sans-serif;color:#111">${arr.map((k) => `<li style="margin:3px 0">${esc(k)}</li>`).join('')}</ol>`;
  const th = (t, al = 'center') => `<th style="font:700 10px Arial,Helvetica,sans-serif;letter-spacing:1px;text-transform:uppercase;color:#666;text-align:${al};padding:5px 4px;border-bottom:1px solid #999">${t}</th>`;
  const td = (t, al = 'center', extra = '') => `<td style="font:13px Arial,Helvetica,sans-serif;color:#111;text-align:${al};padding:6px 4px;border-bottom:1px solid #e5e5e5;white-space:nowrap;${extra}">${t}</td>`;

  const cmp = compareRows(us, m);
  const ours = cmp.filter((r) => r.edge === 1).length, theirs = cmp.filter((r) => r.edge === -1).length;
  const win = `background:#f6ecd2;font-weight:700;`;
  const cmpHtml = cmp.length ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr>${th('Aces')}${th('')}${th(esc(team.team))}</tr>${cmp.map((r) =>
    `<tr>${td(`${r.us}${r.usSub ? `<div style="font-size:11px;color:#777;font-weight:400">${r.usSub}</div>` : ''}`, 'center', r.edge === 1 ? win : '')}${td(esc(r.name), 'center', 'color:#555;font-size:12px;white-space:normal;')}${td(`${r.them}${r.themSub ? `<div style="font-size:11px;color:#777;font-weight:400">${r.themSub}</div>` : ''}`, 'center', r.edge === -1 ? win : '')}</tr>`).join('')}</table>
<div style="font:12px Arial,Helvetica,sans-serif;color:#666;margin-top:6px">Edges: Aces ${ours}, ${esc(team.team)} ${theirs}. The shaded number is the better one. Aces numbers are our ${us.n} real game${us.n === 1 ? '' : 's'} on film, no scrimmages.</div>` : '';

  // Two narrow tables, so the email reads on a phone without zooming: scoring and shooting (with the
  // notes under each name), then rebounds and the rest.
  const shortNm = (nm) => { const w = String(nm || '').trim().split(/\s+/); return w.length > 1 ? `${w[0][0]}. ${w.slice(1).join(' ')}` : w[0] || ''; };
  const top12 = team.players.slice(0, 12);
  const players = top12.map((r) => {
    const gp = r[16] || 1, x = r[18] || null, tags = playerTags(r, x), ly = x && x.ly;
    const notes = [tags.join('. '), ly && ly[0] >= 5 ? `Last season: ${per(ly[1], ly[0])} points a game in ${ly[0]} games` : ''].filter(Boolean).join('. ');
    return `<tr>${td(`<b style="color:${M}">${esc(r[0])}</b> <b>${esc(r[1])}</b>${notes ? `<div style="font-size:11.5px;color:#555;margin-top:2px;white-space:normal">${esc(notes)}</div>` : ''}`, 'left', 'white-space:normal;')}${td(r[16])}${td(`<b>${per(r[2], gp)}</b>`)}${td(`${r[3]}-${r[4]}`)}${td(`${r[5]}-${r[6]}`)}${td(`${r[7]}-${r[8]}`)}</tr>`;
  }).join('');
  const players2 = top12.map((r) => {
    const gp = r[16] || 1;
    return `<tr>${td(`<b style="color:${M}">${esc(r[0])}</b> ${esc(shortNm(r[1]))}`, 'left', 'white-space:normal;')}${td(per(r[9] + r[10], gp))}${td(per(r[9], gp))}${td(per(r[11], gp))}${td(per(r[12], gp))}${td(per(r[14], gp))}</tr>`;
  }).join('');
  const zoneTable = m.zf ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr>${th('Area', 'left')}${th('Their shots')}${th('Shots they give up')}</tr>${ZONES.map(([k, name]) =>
    `<tr>${td(name, 'left')}${td(`<b>${m.zf[k][0]}-${m.zf[k][1]}</b>`)}${td(m.za ? `${m.za[k][0]}-${m.za[k][1]}` : '')}</tr>`).join('')}</table>` : '';
  const teamNums = f.length ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr>${th('', 'left')}${th('Them')}${th('Their opponents')}</tr>${[
    ['Points a game', per(f[0], n), per(a[0], n)], ['Field goals', `${f[1]}-${f[2]}`, `${a[1]}-${a[2]}`], ['3 pointers', `${f[3]}-${f[4]}`, `${a[3]}-${a[4]}`], ['Free throws', `${f[5]}-${f[6]}`, `${a[5]}-${a[6]}`],
    ['Rebounds a game', per(f[7] + f[8], n), per(a[7] + a[8], n)], ['Assists a game', per(f[9], n), per(a[9], n)], ['Steals a game', per(f[10], n), per(a[10], n)], ['Turnovers a game', per(f[12], n), per(a[12], n)],
    ['Possessions a game', m.pace ? Math.round(m.pace) : '', ''],
  ].map(([k, x, y]) => `<tr>${td(k, 'left')}${td(`<b>${x}</b>`)}${td(y)}</tr>`).join('')}</table>` : '';
  const short = (x) => { const w = String(x).split(' '); return w.length > 1 ? `${w[0][0]}. ${w.slice(1).join(' ')}` : x; };
  const fives = (m.lineups || []).map((l) => `<tr>${td(esc(l.p.map(short).join(', ')), 'left', 'white-space:normal;')}${td(`<b>${l.pf}-${l.pa}</b>`, 'right', 'white-space:nowrap;')}${td(`${l.poss} poss.`, 'right', 'white-space:nowrap;color:#666;')}</tr>`).join('');
  const pairs = (m.pairs || []).map(([x, y, c]) => `<tr>${td(`${esc(x)} to ${esc(y)}`, 'left', 'white-space:normal;')}${td(`<b>${c}</b> assists`, 'right', 'white-space:nowrap;')}</tr>`).join('');
  const games = team.games.map((g) => `<tr>${td(esc(g.d), 'left', 'color:#666;white-space:nowrap;')}${td(`vs ${esc(g.opp || 'Opponent')}`, 'left', 'white-space:normal;')}${td(`<b style="color:${g.sf > g.sa ? '#1a7f37' : '#b42318'}">${g.sf > g.sa ? 'W' : 'L'} ${g.sf}-${g.sa}</b>`, 'right', 'white-space:nowrap;')}</tr>`).join('');
  // How they play their game (team.deep): quarters, who plays when, on and off, late and close, fouls, first shots
  const d = team.deep || null;
  const Q = ['1st', '2nd', '3rd', '4th'];
  const sgn = (v) => `<span style="color:${v > 0 ? '#1a7f37' : v < 0 ? '#b42318' : '#555'}">${v > 0 ? '+' : ''}${v}</span>`;
  const who = (r) => `<b style="color:${M}">${esc(r[0])}</b> ${esc(r[1])}`;
  let deepHtml = '';
  if (d) {
    const mg = d.qf.map((v, i) => Math.round((v - d.qa[i]) * 10) / 10);
    deepHtml += h2('Quarter by quarter') + block(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr>${th('', 'left')}${Q.map((q) => th(q)).join('')}</tr>
<tr>${td('They score', 'left')}${d.qf.map((v) => td(`<b>${v.toFixed(1)}</b>`)).join('')}</tr><tr>${td('They allow', 'left')}${d.qa.map((v) => td(v.toFixed(1))).join('')}</tr><tr>${td('Margin', 'left')}${mg.map((v) => td(`<b>${sgn(v)}</b>`)).join('')}</tr></table>`);
    if (d.rot && d.rot.length) deepHtml += h2('Who plays when') + block(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr>${th('Player', 'left')}${Q.map((q) => th(q)).join('')}${th('Closed')}</tr>${d.rot.slice(0, 9).map((r) =>
      `<tr>${td(who(r), 'left')}${r[2].map((v) => td(`${v}%`, 'center', `background:rgba(201,164,74,${(v / 100 * 0.6).toFixed(2)});`)).join('')}${td(`${r[3]} of ${r[4]}`)}</tr>`).join('')}</table><div style="font:12px Arial,Helvetica,sans-serif;color:#666;margin-top:6px">Share of each quarter he is on the floor. Closed = games he was out there at the final horn.</div>`);
    if (d.onoff && d.onoff.length) deepHtml += h2('On the floor and off it') + block(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr>${th('Player', 'left')}${th('Score with him on', 'right')}${th('Score with him off', 'right')}</tr>${d.onoff.map((r) =>
      `<tr>${td(who(r), 'left')}${td(`<b>${r[2]}-${r[3]}</b> ${sgn(r[2] - r[3])}`, 'right')}${td(`${r[4]}-${r[5]} ${sgn(r[4] - r[5])}`, 'right')}</tr>`).join('')}</table>`);
    const bits = [];
    if (d.run) bits.push(`<b>Runs.</b> Their best: ${d.run.for[0]}-0 in the ${Q[Math.min(d.run.for[1], 4) - 1]} quarter vs ${esc(d.run.for[2] || 'an opponent')}. Worst against them: ${d.run.ag[0]}-0 in the ${Q[Math.min(d.run.ag[1], 4) - 1]} quarter vs ${esc(d.run.ag[2] || 'an opponent')}.`);
    if (d.first && d.first.length) bits.push(`<b>First shot out of a timeout or to open a quarter.</b> ${d.first.slice(0, 4).map((r) => `#${esc(r[0])} ${esc(r[1])} ${r[2]}-${r[3]}`).join(', ')}.`);
    if (d.fouls && d.fouls.length) bits.push(`<b>Foul trouble.</b> ${d.fouls.slice(0, 4).map((r) => `#${esc(r[0])} ${esc(r[1])}: ${r[2].toFixed(1)} a game${r[3] ? `, 2 by halftime in ${r[3]} of ${r[4]}` : ''}`).join('. ')}.`);
    if (d.clutch && d.clutch.length) bits.push(`<b>Late and close</b> (second half of the 4th, within 6, ${d.clutchGames} game${d.clutchGames === 1 ? '' : 's'}). ${d.clutch.slice(0, 4).map((r) => `#${esc(r[0])} ${esc(r[1])}: ${r[2]} points, ${r[3]}-${r[4]} shooting, ${r[5]}-${r[6]} at the line`).join('. ')}.`);
    const fl = foulList(team);
    if (fl.foul.length) bits.push(`<b>Who to foul late.</b> ${fl.foul.map((x) => `#${esc(x.num)} ${esc(x.name)}: ${x.pct}% (${x.m}-${x.a})`).join(', ')}.`);
    if (fl.never.length) bits.push(`<b>Do not foul.</b> ${fl.never.map((x) => `#${esc(x.num)} ${esc(x.name)}: ${x.pct}% (${x.m}-${x.a})`).join(', ')}.`);
    if (d.ast && d.ast.length) { const own = d.ast.filter((r) => r[3] + r[5] >= 5 && (r[2] + r[4]) / (r[3] + r[5]) <= 0.25).map((r) => `#${esc(r[0])} ${esc(r[1])}`); if (own.length) bits.push(`<b>Make their own shots</b> (few of their baskets are assisted): ${own.slice(0, 4).join(', ')}.`); }
    if (bits.length) deepHtml += h2('More from the film') + block(bits.map((b) => `<div style="font:14px/1.5 Arial,Helvetica,sans-serif;color:#222;margin:7px 0">${b}</div>`).join(''));
  }
  const lastHtml = Array.isArray(team.last) && team.last.length ? h2('Last season against us') + block(team.last.map((x) => {
    const top = (x.rows || []).slice(0, 3).map((r) => `#${esc(r[0])} ${esc(r[1])} ${r[2]}`).join(', ');
    const ours = (x.us || []).slice(0, 3).map((r) => `${esc(r[1])} ${r[2]}`).join(', ');
    return `<div style="margin:8px 0;font:14px/1.5 Arial,Helvetica,sans-serif;color:#222"><b>${esc(x.d)}${x.post ? ' (playoffs)' : ''}: Aces ${x.lm}, ${esc(team.team)} ${x.them}</b> <b style="color:${x.lm > x.them ? '#1a7f37' : '#b42318'}">${x.lm > x.them ? 'W' : 'L'}</b>${top ? `<div style="font-size:12.5px;color:#555">Their leaders: ${top}.${ours ? ` Ours: ${ours}.` : ''}</div>` : ''}</div>`;
  }).join('')) : '';
  const notes = matchupNotes(us, m);
  const tbl = (rows) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse">${rows}</table>`;

  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head><body style="margin:0;background:#ececec"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#ececec"><tr><td align="center" style="padding:18px 8px">
<table role="presentation" width="680" cellpadding="0" cellspacing="0" style="width:100%;max-width:680px;background:#ffffff;border-radius:10px;overflow:hidden">
<tr><td style="background:${M};padding:22px 24px;border-bottom:5px solid ${G}">
<div style="font:700 12px Arial,Helvetica,sans-serif;letter-spacing:3px;text-transform:uppercase;color:${G}">Game day scouting report</div>
<div style="font:700 26px/1.2 Arial,Helvetica,sans-serif;color:#ffffff;margin-top:6px">Lower Merion ${where} ${esc(team.team)}</div>
<div style="font:15px Arial,Helvetica,sans-serif;color:#ffffff;margin-top:6px">${esc(when)}</div>
<div style="font:13px Arial,Helvetica,sans-serif;color:#d9d9d9;margin-top:4px">${m.n} game${m.n === 1 ? '' : 's'} of theirs on film, ${wins}-${team.games.length - wins} in them</div></td></tr>
${m.keys && m.keys.length ? h2('What the film says') + block(ol(m.keys)) : ''}
${coachKeys.length ? h2('Our keys to the game') + block(ol(coachKeys)) : ''}
${cmpHtml ? h2('Us vs them') + block(cmpHtml) : ''}
${notes.length ? h2('Matchups to watch') + block(notes.map(([h, t]) => `<div style="border-left:3px solid ${G};padding-left:10px;margin:8px 0"><div style="font:700 12px Arial,Helvetica,sans-serif;letter-spacing:1px;text-transform:uppercase;color:#111">${esc(h)}</div><div style="font:14px/1.45 Arial,Helvetica,sans-serif;color:#333">${esc(t)}</div></div>`).join('')) : ''}
${h2('Their players')}${block(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr>${th('Player', 'left')}${th('GP')}${th('PPG')}${th('FG')}${th('3PT')}${th('FT')}</tr>${players}</table><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin-top:14px"><tr>${th('Per game', 'left')}${th('REB')}${th('OREB')}${th('AST')}${th('STL')}${th('TO')}</tr>${players2}</table><div style="font:12px Arial,Helvetica,sans-serif;color:#666;margin-top:6px">Shooting is made-tried over all their games on film. Rebounds, assists, steals and turnovers are per game.</div>`)}
${teamNums ? h2('Their team numbers') + block(teamNums) : ''}
${zoneTable ? h2('Where the shots come from, made-tried') + block(zoneTable) : ''}
${fives ? h2('Fives they play most') + block(tbl(fives) + '<div style="font:12px Arial,Helvetica,sans-serif;color:#666;margin-top:6px">The score is with that group on the floor.</div>') : ''}
${pairs ? h2('Who finds who') + block(tbl(pairs)) : ''}
${deepHtml}
${lastHtml}
${h2('Their games on film')}${block(tbl(games))}
<tr><td style="padding:22px 24px 24px"><div style="font:13px/1.5 Arial,Helvetica,sans-serif;color:#555;border-top:1px solid #ddd;padding-top:14px">Player profiles, shot maps and every box score are on the Scouting board: <a href="${esc(site)}/scouting" style="color:${M};font-weight:700">${esc(site.replace(/^https?:\/\//, ''))}/scouting</a> (your coach password). For the coaching staff only.</div></td></tr>
</table></td></tr></table></body></html>`;

  const text = [
    `GAME DAY SCOUTING REPORT: Lower Merion ${where} ${team.team}`, when, `${m.n} of their games on film (${wins}-${team.games.length - wins})`, '',
    ...(m.keys && m.keys.length ? ['WHAT THE FILM SAYS', ...m.keys.map((k, i) => `${i + 1}. ${k}`), ''] : []),
    ...(coachKeys.length ? ['OUR KEYS TO THE GAME', ...coachKeys.map((k, i) => `${i + 1}. ${k}`), ''] : []),
    ...(cmp.length ? ['US VS THEM (Aces / them)', ...cmp.map((r) => `${r.name}: ${r.us} / ${r.them}`), ''] : []),
    ...(notes.length ? ['MATCHUPS TO WATCH', ...notes.map(([h, t]) => `${h}: ${t}`), ''] : []),
    'THEIR PLAYERS', ...team.players.slice(0, 12).map((r) => `#${r[0]} ${r[1]}: ${per(r[2], r[16] || 1)} ppg, FG ${r[3]}-${r[4]}, 3PT ${r[5]}-${r[6]}, FT ${r[7]}-${r[8]}${playerTags(r, r[18]).length ? `. ${playerTags(r, r[18]).join('. ')}` : ''}`), '',
    'THEIR GAMES ON FILM', ...team.games.map((g) => `${g.d} vs ${g.opp || 'Opponent'}: ${g.sf > g.sa ? 'W' : 'L'} ${g.sf}-${g.sa}`), '',
    `More on the Scouting board: ${site}/scouting (coach password). For the coaching staff only.`,
  ].join('\n');
  return { subject, html, text };
}
