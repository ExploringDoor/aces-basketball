/* PDF pictures of a game and a season (Adam, 11/28: picked looks 3 and 6 for the box score and 4 and 10
   for the attitude board out of ten of each, "make that an option when I want to export as pdf directly
   after a game in scorer app"). Each look is drawn on a canvas, then put on a PDF page.
   No ctx.filter and no ctx.letterSpacing (iPhone Safari): spacing is drawn a letter at a time, one color
   logos come from source-in. Nothing here reads the app's state: box.js hands it a plain data object. */
(function () {
  const F = { c: "'Barlow Condensed','Arial Narrow',sans-serif", s: "Barlow,Arial,sans-serif", a: "Anton,Impact,sans-serif" };
  const fnt = (w, px, fam) => `${w} ${px}px ${fam}`;
  const MAROON = "#850037", GOLD = "#C9A44A", INK = "#1D1A1B", CHAR = "#2B2326";
  const MEDAL = ["#C9A44A", "#A9ABAE", "#B07A45"];

  /* ---------- drawing ---------- */
  function spW(x, s, sp) { return x.measureText(s).width + sp * Math.max(0, [...s].length - 1); }
  function T(x, s, X, Y, o) {
    s = String(s == null ? "" : s);
    if (!s) return 0;
    x.save();
    let f = o.f;
    x.font = f;
    const sp = o.sp || 0;
    if (o.max) {
      let px = +f.match(/([\d.]+)px/)[1];
      while (spW(x, s, sp) > o.max && px > 8) { px -= 1; f = f.replace(/[\d.]+px/, px + "px"); x.font = f; }
    }
    const w = spW(x, s, sp);
    const sx = o.a === "center" ? X - w / 2 : o.a === "right" ? X - w : X;
    x.textAlign = "left";
    x.textBaseline = o.b || "alphabetic";
    x.fillStyle = o.c || "#000";
    if (!sp) x.fillText(s, sx, Y);
    else { let cx = sx; for (const ch of s) { x.fillText(ch, cx, Y); cx += x.measureText(ch).width + sp; } }
    x.restore();
    return w;
  }
  function fitPx(x, texts, w, px, fam, maxW, sp) {
    x.save();
    let p = px;
    for (; p > 10; p--) { x.font = fnt(w, p, fam); if (texts.every((t) => spW(x, String(t), sp || 0) <= maxW)) break; }
    x.restore();
    return p;
  }
  function trim(im) {
    if (!im) return null;
    const w = im.naturalWidth || im.width, h = im.naturalHeight || im.height;
    if (!w || !h) return null;
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    const x = c.getContext("2d");
    x.drawImage(im, 0, 0);
    let d = null;
    try { d = x.getImageData(0, 0, w, h).data; } catch (e) { d = null; }
    if (!d) return c;
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let y = 0; y < h; y++) for (let i = 0; i < w; i++) if (d[(y * w + i) * 4 + 3] > 10) { if (i < x0) x0 = i; if (i > x1) x1 = i; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (x1 < 0) return c;
    const o = document.createElement("canvas");
    o.width = x1 - x0 + 1; o.height = y1 - y0 + 1;
    o.getContext("2d").drawImage(c, -x0, -y0);
    return o;
  }
  function tint(src, color) {
    const c = document.createElement("canvas");
    c.width = src.width; c.height = src.height;
    const x = c.getContext("2d");
    x.drawImage(src, 0, 0);
    x.globalCompositeOperation = "source-in";
    x.fillStyle = color;
    x.fillRect(0, 0, c.width, c.height);
    return c;
  }
  function pic(x, src, X, Y, o) {
    if (!src) return { w: 0, h: 0 };
    const r = src.width / src.height;
    let w, h;
    if (o.w) { w = o.w; h = o.w / r; } else { h = o.h; w = o.h * r; }
    const px = o.cx != null ? o.cx - w / 2 : o.rx != null ? o.rx - w : X;
    x.save();
    if (o.a != null) x.globalAlpha = o.a;
    x.drawImage(src, px, Y, w, h);
    x.restore();
    return { w, h, x: px };
  }
  function grain(x, W, H, amt) {
    const n = document.createElement("canvas");
    n.width = n.height = 180;
    const g = n.getContext("2d"), id = g.createImageData(180, 180);
    let a = 7;
    const r = () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    for (let i = 0; i < id.data.length; i += 4) { const v = r() * 255; id.data[i] = id.data[i + 1] = id.data[i + 2] = v; id.data[i + 3] = 255 * amt * r(); }
    g.putImageData(id, 0, 0);
    x.save(); x.fillStyle = x.createPattern(n, "repeat"); x.fillRect(0, 0, W, H); x.restore();
  }
  function rect(x, c, X, Y, w, h) { x.fillStyle = c; x.fillRect(X, Y, w, h); }
  function poly(x, c, pts) { x.fillStyle = c; x.beginPath(); pts.forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b))); x.closePath(); x.fill(); }
  function badge(x, cx, cy, r, letter, o) {
    x.save(); x.beginPath(); x.arc(cx, cy, r, 0, Math.PI * 2); x.fillStyle = o.fill; x.fill(); x.restore();
    T(x, letter, cx, cy + r * 0.04, { f: fnt(400, Math.round(r * 1.05), F.a), c: o.c, a: "center", b: "middle" });
  }

  /* ---------- numbers ---------- */
  const sp = (m, a) => (m || 0) + "-" + (a || 0);
  const fPM = (n) => (n == null ? "" : n > 0 ? "+" + n : n < 0 ? "−" + Math.abs(n) : "0");
  const pct = (m, a) => (a ? ((100 * m) / a).toFixed(1) + "%" : "");
  const fA = (a) => (a == null ? "" : a >= 1 ? a.toFixed(3) : a.toFixed(3).replace(/^0/, ""));
  const MON = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
  function dateL(iso) { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || ""); return m ? `${MON[+m[2] - 1]} ${+m[3]}, ${m[1]}` : ""; }
  const kindL = (D) => (D.type === "scrimmage" ? "SCRIMMAGE" : D.type === "practice" ? "PRACTICE" : "");
  const locL = (D) => (D.loc === "away" ? "AT " : "VS ") + String(D.opp || "").toUpperCase();
  const facts = (D, sep) => (D.factsList || []).filter(Boolean).join(sep);

  /* =================== the attitude board: 4 Podium =================== */
  // the big number is what the board is ranked by: plays, or plays a minute on the per minute board
  const main = (D, r) => (D.byMin && r.apm != null ? { v: fA(r.apm), u: "PER MIN" } : { v: String(r.sum), u: r.sum === 1 ? "PLAY" : "PLAYS" });
  const second = (D, r) => (D.byMin ? r.sum + (r.sum === 1 ? " PLAY" : " PLAYS") : D.anyMin && r.apm != null ? fA(r.apm) + " PER MIN" : D.isGame ? "" : r.games + (r.games === 1 ? " GAME" : " GAMES"));
  function cols(D, o) {
    const c = [{ k: "rank", l: "", w: o.rank }, { k: "player", l: "PLAYER", w: 0, al: "left" }].concat(D.isGame ? [] : [{ k: "gp", l: "GP", w: o.gp }]);
    D.defs.forEach((d) => c.push({ k: "s:" + d.key, l: d.abbr, w: o.stat }));
    c.push({ k: "tot", l: "TOT", w: o.tot });
    if (o.apm && D.anyMin) c.push({ k: "apm", l: "PER MIN", w: o.apm });
    c[1].w = o.w - c.reduce((a, b) => a + b.w, 0);
    let cx = o.x;
    c.forEach((col) => { col.x = cx; cx += col.w; });
    return c;
  }
  function val(r, k) {
    if (k === "gp") return r.games;
    if (k === "tot") return r.sum;
    if (k === "apm") return fA(r.apm);
    if (k.slice(0, 2) === "s:") return (r.t || {})[k.slice(2)] || 0;
    return "";
  }
  function podium(x, W, H, D, A) {
    rect(x, "#FBFAF7", 0, 0, W, H);
    rect(x, MAROON, 0, 0, W, 190);
    poly(x, "rgba(0,0,0,.15)", [[W * 0.55, 0], [W, 0], [W, 190], [W * 0.45, 190]]);
    rect(x, GOLD, 0, 190, W, 6);
    pic(x, A.logo, 0, 14, { rx: W - 40, h: 232 });
    T(x, D.word + " BOARD", 48, 104, { f: fnt(900, 86, F.c), c: "#fff", max: 690 });
    T(x, facts(D, "  ·  "), 51, 152, { f: fnt(700, 26, F.c), c: GOLD, sp: 3, max: 680 });
    T(x, D.leadLabel, 66, 248, { f: fnt(800, 24, F.c), c: MAROON, sp: 5 });
    const base = 684, bw = 300, gap = 24, x0 = (W - (bw * 3 + gap * 2)) / 2;
    [[1, x0, 392], [0, x0 + bw + gap, 440], [2, x0 + 2 * (bw + gap), 362]].forEach(([i, bx, h]) => {
      const r = D.rows[i];
      if (!r) return;
      const top = base - h, cx = bx + bw / 2;
      rect(x, i === 0 ? MAROON : CHAR, bx, top, bw, h);
      rect(x, MEDAL[i], bx, top, bw, 10);
      rect(x, MEDAL[i], bx + 16, top + 26, 46, 46);
      T(x, r.rank, bx + 39, top + 50, { f: fnt(400, 30, F.a), c: i === 0 ? MAROON : "#fff", a: "center", b: "middle" });
      if (r.num !== "") T(x, "#" + r.num, bx + bw - 18, top + 58, { f: fnt(700, 26, F.c), c: "rgba(255,255,255,.7)", a: "right" });
      T(x, r.first, cx, top + 118, { f: fnt(600, 30, F.c), c: "rgba(255,255,255,.88)", a: "center", max: bw - 30 });
      T(x, (r.last || r.first).toUpperCase(), cx, top + 164, { f: fnt(900, 46, F.c), c: "#fff", a: "center", max: bw - 30 });
      const best = D.defs.map((d) => [d.abbr, (r.t || {})[d.key] || 0]).filter((v) => v[1] > 0).sort((a, b) => b[1] - a[1]).slice(0, 3);
      T(x, best.map(([a, v]) => v + " " + a).join("   "), cx, top + 204, { f: fnt(700, 21, F.c), c: i === 0 ? GOLD : "rgba(255,255,255,.62)", sp: 1, a: "center", max: bw - 30 });
      const m = main(D, r), s2 = second(D, r);
      T(x, m.v, cx, base - 56, { f: fnt(400, 80, F.a), c: i === 0 ? GOLD : "#fff", a: "center" });
      T(x, [m.u, s2].filter(Boolean).join("  ·  "), cx, base - 22, { f: fnt(700, 20, F.c), c: "rgba(255,255,255,.75)", sp: 2, a: "center", max: bw - 24 });
    });
    rect(x, INK, 40, base, W - 80, 5);
    const rest = D.rows.slice(3);
    if (A.logo) pic(x, A.t(A.logo, MAROON), 0, 760, { cx: W / 2, w: 660, a: 0.05 });
    if (!rest.length) { T(x, D.note, 44, H - 20, { f: fnt(500, 18, F.s), c: "#7A7068", max: W - 88 }); return; }
    const C = cols(D, { x: 44, w: W - 88, rank: 48, gp: 44, stat: 52, tot: 66, apm: 74 });
    const top = 712, headH = 38, n = rest.length, rowH = Math.max(18, Math.min(46, Math.floor((H - 54 - top - headH) / n)));
    const np = fitPx(x, rest.map((r) => r.name), 700, 25, F.c, C[1].w - 52);
    C.forEach((c) => { if (c.l) T(x, c.l, c.al === "left" ? c.x : c.x + c.w / 2, top + headH / 2 + 1, { f: fnt(800, 20, F.c), c: "#7A7068", sp: 1.5, a: c.al === "left" ? "left" : "center", b: "middle", max: c.w - 4 }); });
    rect(x, INK, 44, top + headH - 2, W - 88, 2);
    rest.forEach((r, i) => {
      const ry = top + headH + i * rowH, mid = ry + rowH / 2;
      if (i % 2) rect(x, "rgba(0,0,0,.03)", 44, ry, W - 88, rowH);
      C.forEach((c) => {
        if (c.k === "rank") { if (r.rank != null) T(x, r.rank, c.x + c.w / 2, mid + 1, { f: fnt(800, 23, F.c), c: MAROON, a: "center", b: "middle" }); return; }
        if (c.k === "player") {
          if (r.num !== "") T(x, "#" + r.num, c.x + 6, mid + 1, { f: fnt(700, 18, F.c), c: "#9A8F84", b: "middle" });
          T(x, r.name, c.x + 46, mid + 1, { f: fnt(700, np, F.c), c: INK, b: "middle" });
          return;
        }
        const v = val(r, c.k);
        const st = c.k === "tot" ? [fnt(900, 27, F.c), MAROON] : c.k === "apm" ? [fnt(700, 22, F.c), "#2B2628"] : [fnt(600, 24, F.c), v === 0 ? "#D6CFC6" : "#2B2628"];
        T(x, v, c.x + c.w / 2, mid + 1, { f: st[0], c: st[1], a: "center", b: "middle" });
      });
    });
    T(x, D.note, 44, H - 20, { f: fnt(500, 18, F.s), c: "#7A7068", max: 620 });
    T(x, D.team.toUpperCase(), W - 44, H - 20, { f: fnt(800, 19, F.c), c: MAROON, sp: 3, a: "right", max: 380 });
  }

  /* =================== the attitude board: 10 Breakdown =================== */
  // four groups, colors checked for color blindness; every bar segment big enough carries its number
  const GROUPS = [
    { keys: ["oreb", "dreb", "reb"], c: "#A3194F" },
    { keys: ["defl", "stl", "blk"], c: "#C08A1E" },
    { keys: ["chgAtt", "chgTaken"], c: "#2F6FB0" },
    { keys: null, c: "#4E9150" }
  ];
  const groupOf = (key) => GROUPS.find((g) => g.keys && g.keys.includes(key)) || GROUPS[3];
  function breakdown(x, W, H, D, A) {
    rect(x, "#F6F1E7", 0, 0, W, H);
    grain(x, W, H, 0.03);
    rect(x, MAROON, 0, 0, 22, H);
    pic(x, A.mark, 0, 40, { rx: W - 48, h: 150 });
    T(x, "WHERE THE", 66, 98, { f: fnt(800, 38, F.c), c: "#7A7068", sp: 4 });
    T(x, D.word + " COMES FROM", 62, 168, { f: fnt(900, 78, F.c), c: MAROON, max: W - 330 });
    T(x, facts(D, "  ·  "), 66, 210, { f: fnt(700, 24, F.c), c: INK, sp: 2.5, max: W - 330 });
    // the legend names what each color holds, from the stats this team tracks
    const used = GROUPS.map((g) => D.defs.filter((d) => groupOf(d.key) === g).map((d) => d.label.toUpperCase())).map((ls, i) => ({ g: GROUPS[i], label: i === 0 && ls.length ? "REBOUNDS" : i === 2 && ls.length ? "CHARGES" : ls.join(", ") })).filter((u) => u.label);
    let lx = 66;
    used.forEach((u) => { rect(x, u.g.c, lx, 248, 26, 26); lx += 34 + T(x, u.label, lx + 34, 268, { f: fnt(700, 19, F.c), c: INK, sp: 1, max: 300 }) + 26; });
    const rows = D.rows.filter((r) => r.sum > 0).sort((a, b) => b.sum - a.sum), y0 = 312;
    const rh = Math.max(18, Math.min(64, Math.floor((H - 70 - y0) / Math.max(1, rows.length)))), mx = Math.max(1, ...rows.map((r) => r.sum));
    const nx = 66, bx = 330, bwMax = W - bx - 110;
    const np = fitPx(x, rows.map((r) => r.name), 800, 27, F.c, bx - nx - 14);
    rows.forEach((r, i) => {
      const mid = y0 + i * rh + rh / 2;
      T(x, r.name, nx, mid + 1, { f: fnt(800, np, F.c), c: INK, b: "middle" });
      const parts = GROUPS.map((g) => ({ g, v: 0 }));
      Object.entries(r.t || {}).forEach(([k, v]) => { parts[GROUPS.indexOf(groupOf(k))].v += v * ((D.defs.find((d) => d.key === k) || {}).pts || 1); });
      const bh = Math.min(34, rh - 14);
      let cx = bx;
      parts.forEach((p) => {
        if (!p.v) return;
        const w = (bwMax * p.v) / mx;
        rect(x, p.g.c, cx, mid - bh / 2, Math.max(2, w - 2), bh);
        if (w > 36 && bh >= 18) T(x, p.v, cx + (w - 2) / 2, mid + 1, { f: fnt(700, Math.min(19, bh - 4), F.c), c: "#fff", a: "center", b: "middle" });
        cx += w;
      });
      T(x, r.sum, cx + 12, mid + 2, { f: fnt(400, Math.min(32, rh - 8), F.a), c: INK, b: "middle" });
    });
    T(x, D.note, 66, H - 32, { f: fnt(500, 19, F.s), c: "#6D655D", max: 640 });
    T(x, D.team.toUpperCase(), W - 48, H - 32, { f: fnt(800, 20, F.c), c: MAROON, sp: 3, a: "right", max: 300 });
  }

  /* =================== the box score: shared table =================== */
  const BOX = { min: "MIN", pts: "PTS", fg: "FG", fg2: "2PT", fg3: "3PT", ft: "FT", reb: "REB", ast: "AST", stl: "STL", blk: "BLK", fb: "FB", to: "TO", pf: "PF", pm: "+/−", att: "ATT" };
  function bv(t, k, r) {
    t = t || {};
    if (k === "fg") return sp(t.fgm, t.fga);
    if (k === "fg2") return sp((t.fgm || 0) - (t.fg3m || 0), (t.fga || 0) - (t.fg3a || 0));
    if (k === "fg3") return sp(t.fg3m, t.fg3a);
    if (k === "ft") return sp(t.ftm, t.fta);
    if (k === "pm") return r && r.pm != null ? fPM(r.pm) : "";
    if (k === "min") return r && r.minTxt != null ? r.minTxt : "";
    if (k === "att") return r && r.att != null ? r.att : "";
    return t[k] == null ? 0 : t[k];
  }
  const quiet = (v) => v === 0 || v === "0-0";
  function mkCols(keys, widths, X, W) {
    const C = [{ k: "name", l: "", w: 0 }].concat(keys.map((k) => ({ k, l: BOX[k], w: widths[k] || widths.d })));
    C[0].w = W - C.slice(1).reduce((a, c) => a + c.w, 0);
    let cx = X;
    C.forEach((c) => { c.x = cx; cx += c.w; });
    return C;
  }
  function groups(D) {
    return D.starters === 5 ? [["STARTERS", D.rows.filter((r) => r.starter)], ["BENCH", D.rows.filter((r) => !r.starter)]] : [[null, D.rows]];
  }
  function boxTable(x, D, C, o) {
    let y = o.y;
    if (o.head.first) T(x, o.head.first, C[0].x + (o.padL || 0), y + o.headH / 2 + 1, { f: o.head.f, c: o.head.c, sp: o.head.sp || 0, b: "middle" });
    C.slice(1).forEach((c) => T(x, c.l, c.x + c.w / 2, y + o.headH / 2 + 1, { f: o.head.f, c: o.head.c, sp: o.head.sp || 0, a: "center", b: "middle", max: c.w - 2 }));
    y += o.headH;
    rect(x, o.head.line, o.x, y - (o.head.lw || 2), o.w, o.head.lw || 2);
    const np = fitPx(x, D.rows.map((r) => r.name), o.name.w, o.name.px, F.c, C[0].w - (o.name.indent || 0) - 8);
    let i = 0;
    (o.flat ? [[null, D.rows]] : groups(D)).forEach(([lab, rows]) => {
      if (lab && o.groupH) {
        if (o.group.bg) rect(x, o.group.bg, o.x, y, o.w, o.groupH);
        T(x, lab, C[0].x + (o.padL || 0), y + o.groupH / 2 + 1, { f: o.group.f, c: o.group.c, sp: o.group.sp || 0, b: "middle" });
        y += o.groupH;
      }
      rows.forEach((r) => {
        const mid = y + o.rowH / 2;
        if (o.zebra && i % 2) rect(x, o.zebra, o.x, y, o.w, o.rowH);
        if (o.line) rect(x, o.line, o.x, y + o.rowH - 1, o.w, 1);
        if (o.num && r.num !== "") T(x, o.num.fmt ? o.num.fmt(r.num) : "#" + r.num, C[0].x + (o.padL || 0), mid + 1, { f: o.num.f, c: o.num.c, b: "middle" });
        T(x, r.name, C[0].x + (o.padL || 0) + (o.name.indent || 0), mid + 1, { f: fnt(o.name.w, np, F.c), c: o.name.c, b: "middle" });
        C.slice(1).forEach((c) => {
          const v = bv(r.t, c.k, r);
          const st = c.k === "pts" ? o.pts : c.k === "att" ? o.att : o.cell;
          const col = c.k === "pm" && o.pmc ? (r.pm > 0 ? o.pmc[0] : r.pm < 0 ? o.pmc[1] : o.zero) : quiet(v) ? o.zero : st.c;
          T(x, v, c.x + c.w / 2, mid + 1, { f: st.f, c: col, a: "center", b: "middle" });
        });
        y += o.rowH; i++;
      });
    });
    const tot = (label, t, h, st, att, opp) => {
      if (st.bg) rect(x, st.bg, o.x, y, o.w, h);
      if (st.top) rect(x, st.top, o.x, y, o.w, st.tw || 2);
      T(x, label, C[0].x + (o.padL || 0), y + h / 2 + 1, { f: st.lf || st.f, c: st.lc || st.c, sp: st.sp || 0, b: "middle", max: C[0].w - 10 });
      C.slice(1).forEach((c) => {
        if (c.k === "pm" || c.k === "min" || (opp && c.k === "fb")) return;   // no floor burns kept for the other team
        if (c.k === "att") { if (att != null) T(x, att, c.x + c.w / 2, y + h / 2 + 1, { f: st.f, c: st.c, a: "center", b: "middle" }); return; }
        T(x, bv(t, c.k), c.x + c.w / 2, y + h / 2 + 1, { f: st.f, c: st.c, a: "center", b: "middle" });
      });
      y += h;
    };
    if (o.team) tot(o.team.label || "TEAM", D.usTot, o.team.h, o.team, D.teamAtt);
    if (o.pct) {
      const pc = { fg2: pct(D.usTot.fgm - D.usTot.fg3m, D.usTot.fga - D.usTot.fg3a), fg3: pct(D.usTot.fg3m, D.usTot.fg3a), ft: pct(D.usTot.ftm, D.usTot.fta) };
      C.forEach((c) => { if (pc[c.k]) T(x, pc[c.k], c.x + c.w / 2, y + o.pct.h / 2, { f: o.pct.f, c: o.pct.c, a: "center", b: "middle" }); });
      y += o.pct.h;
    }
    if (o.opp) tot(o.opp.label || String(D.opp).toUpperCase(), D.themTot, o.opp.h, o.opp, null, true);
    return y;
  }
  function qGrid(x, D, X, Y, o) {
    const Q = Object.keys(D.quarters || {}).map(Number).sort((a, b) => a - b).map((p) => ({ l: p <= 4 ? String(p) : p === 5 ? "OT" : "OT" + (p - 4), us: D.quarters[p].us, them: D.quarters[p].them }));
    Q.forEach((q, i) => T(x, q.l, X + o.lw + i * o.cw + o.cw / 2, Y, { f: o.hf, c: o.hc, a: "center", b: "middle" }));
    T(x, "T", X + o.lw + Q.length * o.cw + o.cw / 2, Y, { f: o.hf, c: o.hc, a: "center", b: "middle" });
    [["us", D.us], ["them", D.them]].forEach(([k, tt], j) => {
      const yy = Y + (j + 1) * o.rh;
      Q.forEach((q, i) => T(x, q[k], X + o.lw + i * o.cw + o.cw / 2, yy, { f: o.vf, c: o.vc, a: "center", b: "middle" }));
      T(x, tt, X + o.lw + Q.length * o.cw + o.cw / 2, yy, { f: o.tf, c: o.tc, a: "center", b: "middle" });
    });
  }
  // Adam, 12/7: no floor burns and no attitude number in the box score; 2 point shots instead of FG;
  // minutes played first when they were kept
  const ALL = (D) => (D.anyMin ? ["min"] : []).concat(["pts", "fg2", "fg3", "ft", "reb", "ast", "stl", "blk", "to", "pf", "pm"]);

  /* =================== the box score: 3 Clean =================== */
  function clean(x, W, H, D, A) {
    rect(x, "#FFFFFF", 0, 0, W, H);
    rect(x, MAROON, 0, 0, W, 12);
    const won = D.us >= D.them;
    pic(x, A.logo, 44, 52, { h: 86 });
    T(x, D.school, 168, 108, { f: fnt(800, 40, F.c), c: INK, max: 360 });
    T(x, D.us, 596, 118, { f: fnt(400, 78, F.a), c: won ? INK : "#9A9396", a: "right" });
    badge(x, 92, 206, 40, String(D.opp || "?")[0].toUpperCase(), { fill: CHAR, c: "#fff" });
    T(x, D.opp, 168, 222, { f: fnt(800, 40, F.c), c: won ? "#6E676A" : INK, max: 360 });
    T(x, D.them, 596, 232, { f: fnt(400, 78, F.a), c: won ? "#9A9396" : INK, a: "right" });
    poly(x, MAROON, won ? [[618, 86], [618, 106], [604, 96]] : [[618, 200], [618, 220], [604, 210]]);
    rect(x, "#E6E1E3", 650, 46, 2, 210);
    qGrid(x, D, 680, 68, { cw: 64, rh: 70, lw: 0, hf: fnt(700, 20, F.c), hc: "#8A8386", vf: fnt(600, 30, F.c), vc: "#3C3537", tf: fnt(900, 32, F.c), tc: MAROON });
    rect(x, "#E6E1E3", 0, 274, W, 1);
    T(x, ["FINAL", kindL(D), dateL(D.date), locL(D)].filter(Boolean).join("   ·   "), 44, 312, { f: fnt(700, 20, F.c), c: MAROON, sp: 2, max: W - 88 });
    T(x, D.school.toUpperCase(), 44, 384, { f: fnt(900, 30, F.c), c: INK, sp: 1, max: W - 200 });
    pic(x, A.mark, 0, 350, { rx: W - 44, h: 44 });
    const C = mkCols(ALL(D), { d: 54, min: 58, pts: 60, fg2: 70, fg3: 66, ft: 66, pm: 60 }, 44, W - 88);
    const n = D.rows.length, rowH = Math.max(30, Math.min(56, Math.floor((H - 404 - 38 - 72 - 48 - 24 - 220) / Math.max(1, n))));
    const end = boxTable(x, D, C, {
      x: 44, w: W - 88, y: 404, headH: 38, rowH, groupH: 36,
      head: { f: fnt(700, 19, F.c), c: "#8A8386", sp: 1, line: "#E6E1E3", lw: 1 },
      group: { f: fnt(800, 17, F.c), c: MAROON, sp: 3, bg: "#F7F3F4" }, padL: 8,
      line: "#EFEBEC",
      num: { f: fnt(600, 18, F.c), c: "#9A9396", fmt: (v) => v },
      name: { w: 700, px: 27, c: INK, indent: 38 },
      cell: { f: fnt(500, 25, F.c), c: "#3C3537" }, zero: "#C9C3C5", pts: { f: fnt(800, 27, F.c), c: INK }, att: { f: fnt(700, 24, F.c), c: MAROON },
      team: { h: 48, f: fnt(800, 24, F.c), c: INK, lf: fnt(800, 20, F.c), sp: 2, top: INK, tw: 1 },
      pct: { h: 24, f: fnt(500, 17, F.c), c: "#8A8386" }
    });
    T(x, String(D.opp).toUpperCase(), 44, end + 54, { f: fnt(900, 30, F.c), c: INK, sp: 1, max: W - 88 });
    let y2 = end + 70;
    const oppLine = (label, t, bold) => {
      if (bold) rect(x, "#F7F3F4", 44, y2, W - 88, 40);
      T(x, label, C[0].x + 8, y2 + 21, { f: fnt(bold ? 800 : 700, bold ? 20 : 22, F.c), c: INK, sp: bold ? 2 : 0, b: "middle", max: C[0].w - 12 });
      C.slice(1).forEach((c) => { if (c.k !== "pm" && c.k !== "min" && c.k !== "att" && c.k !== "fb") T(x, bv(t, c.k), c.x + c.w / 2, y2 + 21, { f: fnt(bold ? 700 : 500, 23, F.c), c: "#3C3537", a: "center", b: "middle" }); });
      y2 += 40;
    };
    const named = (D.oppRows || []).slice(0, Math.max(0, Math.floor((H - 90 - y2) / 40) - 1));
    named.forEach((r) => oppLine(r.label, r.t, false));
    oppLine("TEAM", D.themTot, true);
    // no room for their players under a long bench of ours is not the same as no numbers kept (12/24/26:
    // the picture said their numbers weren't kept in a game where they were)
    if (!named.length) T(x, (D.oppRows || []).length ? "Their players are in the full box score on the board." : "Their players' numbers weren't kept, so their box is the team line.", 44, Math.min(H - 24, y2 + 40), { f: fnt(500, 18, F.s), c: "#8A8386", max: W - 88 });
  }

  /* =================== the season box score (Adam, 12/11: "a save button as a really nice pic with logo
     stuff like box score for each game"). The game's Clean look, for the season: logo, record, the leaders,
     every player, the team line. The cells come already written (per game or totals, as the screen shows
     them). D: { school, factsList, record, cols: [[k, label]], rows: [{ num, name, c: { k: text } }],
     team: { k: text }, leaders: [{ l, v, name }], note } =================== */
  function seasonbox(x, W, H, D, A) {
    rect(x, "#FFFFFF", 0, 0, W, H);
    rect(x, MAROON, 0, 0, W, 12);
    const L = 44, R = W - 44;
    const lg = pic(x, A.logo, L, 40, { h: 112 });
    const tx = L + (lg.w ? lg.w + 28 : 0), rx = D.record ? R - 250 : R;
    T(x, D.school, tx, 98, { f: fnt(800, 46, F.c), c: INK, max: rx - tx - 20 });
    T(x, "SEASON BOX SCORE", tx + 2, 140, { f: fnt(800, 26, F.c), c: MAROON, sp: 4, max: rx - tx - 20 });
    if (D.record) {
      T(x, "RECORD", R, 62, { f: fnt(700, 19, F.c), c: "#8A8386", sp: 3, a: "right" });
      T(x, D.record, R, 142, { f: fnt(400, 84, F.a), c: INK, a: "right", max: 240 });
    }
    rect(x, "#E6E1E3", 0, 176, W, 1);
    T(x, facts(D, "   ·   "), L, 214, { f: fnt(700, 20, F.c), c: MAROON, sp: 2, max: R - L });
    // the leaders, a tile each
    let top = 240;
    const ld = (D.leaders || []).filter(Boolean);
    if (ld.length) {
      const gap = 14, tw = (R - L - gap * (ld.length - 1)) / ld.length, th = 112;
      ld.forEach((d, i) => {
        const bx = L + i * (tw + gap);
        rect(x, "#F7F3F4", bx, top, tw, th);
        rect(x, MAROON, bx, top, 5, th);
        T(x, d.l, bx + 20, top + 30, { f: fnt(800, 17, F.c), c: "#8A8386", sp: 2, max: tw - 30 });
        T(x, d.v, bx + 20, top + 78, { f: fnt(400, 44, F.a), c: MAROON, max: tw - 30 });
        T(x, d.name, bx + 20, top + 101, { f: fnt(700, 20, F.c), c: INK, max: tw - 30 });
      });
      top += th + 26;
    }
    // the table
    const cols = D.cols || [], rows = D.rows || [];
    const cw = cols.map(([k]) => (k === "pts" ? 64 : k === "fg2" || k === "fg3" || k === "ft" ? 84 : k === "fgp" || k === "fg3p" || k === "ftp" ? 74 : 56));
    let nameW = R - L - cw.reduce((a, b) => a + b, 0);
    if (nameW < 220) { const s = (R - L - 220) / cw.reduce((a, b) => a + b, 0); cw.forEach((w, i) => (cw[i] = Math.floor(w * s))); nameW = R - L - cw.reduce((a, b) => a + b, 0); }
    const cx = [];
    let xx = L + nameW;
    cw.forEach((w) => { cx.push(xx + w / 2); xx += w; });
    const headH = 40, teamH = 50, pctH = D.pct ? 28 : 0, footH = 74;
    const rowH = Math.max(30, Math.min(70, Math.floor((H - footH - top - headH - teamH - pctH) / Math.max(1, rows.length))));
    const hf = (c) => ({ f: fnt(700, 19, F.c), c, sp: 1, a: "center", b: "middle" });
    T(x, "PLAYER", L + 8, top + headH / 2 + 1, Object.assign(hf("#8A8386"), { a: "left" }));
    cols.forEach(([k, l], i) => T(x, l, cx[i], top + headH / 2 + 1, Object.assign(hf(k === "pts" ? MAROON : "#8A8386"), { max: cw[i] - 4 })));
    let y = top + headH;
    rect(x, "#E6E1E3", L, y - 1, R - L, 1);
    const nameX = L + 52;
    const np = fitPx(x, rows.map((r) => r.name), 700, Math.min(28, Math.round(rowH * 0.52)), F.c, nameW - 60);
    const vf = Math.min(28, Math.round(rowH * 0.46));
    const quietV = (v) => v === "" || v == null || /^0(\.0)?%?$/.test(v) || /^0(\.0)?-0(\.0)?$/.test(v);
    rows.forEach((r, i) => {
      const mid = y + rowH / 2;
      if (i % 2 === 1) rect(x, "#FAF7F8", L, y, R - L, rowH);
      rect(x, "#EFEBEC", L, y + rowH - 1, R - L, 1);
      if (r.num !== "" && r.num != null) T(x, "#" + r.num, L + 8, mid + 1, { f: fnt(600, Math.min(19, vf - 3), F.c), c: "#9A9396", b: "middle" });
      T(x, r.name, nameX, mid + 1, { f: fnt(700, np, F.c), c: INK, b: "middle", max: nameW - 60 });
      cols.forEach(([k], j) => {
        const v = (r.c || {})[k];
        T(x, v == null ? "" : v, cx[j], mid + 1, { f: fnt(k === "pts" ? 800 : 500, k === "pts" ? vf + 2 : vf, F.c), c: quietV(v) ? "#C9C3C5" : k === "pts" ? INK : "#3C3537", a: "center", b: "middle", max: cw[j] - 4 });
      });
      y += rowH;
    });
    rect(x, INK, L, y, R - L, 2);
    T(x, "TEAM", L + 8, y + teamH / 2 + 2, { f: fnt(800, 21, F.c), c: INK, sp: 2, b: "middle" });
    cols.forEach(([k], j) => { const v = (D.team || {})[k]; if (v != null && v !== "") T(x, v, cx[j], y + teamH / 2 + 2, { f: fnt(800, vf, F.c), c: k === "pts" ? MAROON : INK, a: "center", b: "middle", max: cw[j] - 4 }); });
    // the team's shooting percentages under its made-tried (totals)
    if (D.pct) cols.forEach(([k], j) => { if (D.pct[k]) T(x, D.pct[k], cx[j], y + teamH + pctH / 2 - 2, { f: fnt(600, 19, F.c), c: "#8A8386", a: "center", b: "middle", max: cw[j] - 4 }); });
    T(x, D.note || "", L, H - 30, { f: fnt(500, 18, F.s), c: "#8A8386", max: R - L - 200 });
    pic(x, A.mark, 0, H - 72, { rx: R, h: 44 });
  }

  /* =================== the box score: 6 Shot Chart =================== */
  function court(x, X, Y, W, shots, o) {
    const s = W / 500, H = 470 * s, P = (a, b) => [X + a * s, Y + b * s];
    rect(x, o.floor, X, Y, W, H);
    rect(x, o.paint, X + 190 * s, Y, 120 * s, 190 * s);
    x.save();
    x.strokeStyle = o.line; x.lineWidth = 2.5;
    x.strokeRect(X + 190 * s, Y, 120 * s, 190 * s);
    x.beginPath(); x.arc(...P(250, 190), 60 * s, 0, Math.PI); x.stroke();
    x.beginPath(); x.moveTo(...P(52.5, 0)); x.lineTo(...P(52.5, 52.5)); x.arc(...P(250, 52.5), 197.5 * s, Math.PI, 0, true); x.lineTo(...P(447.5, 0)); x.stroke();
    x.beginPath(); x.arc(...P(250, 470), 60 * s, Math.PI, 0); x.stroke();
    x.beginPath(); x.moveTo(...P(220, 40)); x.lineTo(...P(280, 40)); x.stroke();
    x.beginPath(); x.arc(...P(250, 52.5), 7.5 * s, 0, Math.PI * 2); x.stroke();
    x.strokeRect(X, Y, W, H);
    shots.forEach((l) => {
      const [cx, cy] = P(l.x * 10, l.y * 10);
      if (l.made) { x.beginPath(); x.arc(cx, cy, 11, 0, Math.PI * 2); x.fillStyle = MAROON; x.fill(); x.lineWidth = 2; x.strokeStyle = "#fff"; x.stroke(); }
      else { const d = 7.7; x.lineWidth = 3.2; x.strokeStyle = "#8E8577"; x.beginPath(); x.moveTo(cx - d, cy - d); x.lineTo(cx + d, cy + d); x.moveTo(cx + d, cy - d); x.lineTo(cx - d, cy + d); x.stroke(); }
    });
    x.restore();
    return H;
  }
  function shotchart(x, W, H, D, A) {
    rect(x, "#F6F1E7", 0, 0, W, H);
    rect(x, MAROON, 0, 0, W, 150);
    const lg = pic(x, A.logo, 30, 14, { h: 122 });
    const tx = Math.max(190, 30 + lg.w + 24);
    T(x, String(D.short).toUpperCase() + " " + D.us, tx, 92, { f: fnt(400, 66, F.a), c: "#fff", max: W - tx - 260 });
    T(x, String(D.opp).toUpperCase() + " " + D.them, tx + 4, 128, { f: fnt(700, 26, F.c), c: "rgba(255,255,255,.75)", sp: 2, max: W - tx - 260 });
    T(x, "FINAL", W - 44, 70, { f: fnt(900, 30, F.c), c: GOLD, sp: 4, a: "right" });
    T(x, [kindL(D), dateL(D.date)].filter(Boolean).join("  ·  "), W - 44, 104, { f: fnt(700, 20, F.c), c: "#fff", sp: 2, a: "right" });
    rect(x, GOLD, 0, 150, W, 5);
    T(x, "OUR SHOTS", 44, 200, { f: fnt(800, 22, F.c), c: MAROON, sp: 4 });
    const ch = court(x, 44, 220, 560, D.shots || [], { floor: "#E9DCC3", paint: "rgba(133,0,55,.14)", line: "#7A6A55" });
    const ky = 220 + ch + 34;
    x.beginPath(); x.arc(56, ky - 7, 10, 0, Math.PI * 2); x.fillStyle = MAROON; x.fill();
    T(x, "MADE", 74, ky, { f: fnt(700, 18, F.c), c: INK, sp: 2 });
    x.save(); x.strokeStyle = "#8E8577"; x.lineWidth = 3.2; x.beginPath(); x.moveTo(146, ky - 14); x.lineTo(160, ky); x.moveTo(160, ky - 14); x.lineTo(146, ky); x.stroke(); x.restore();
    T(x, "MISSED", 170, ky, { f: fnt(700, 18, F.c), c: INK, sp: 2 });
    const zx = 640;
    T(x, "BY ZONE", zx, 200, { f: fnt(800, 22, F.c), c: MAROON, sp: 4 });
    let zy = 236;
    (D.zones || []).slice(0, 7).forEach((z) => {
      T(x, String(z.zone).toUpperCase(), zx, zy + 20, { f: fnt(700, 20, F.c), c: INK, sp: 1, max: 300 });
      T(x, z.m + "-" + z.a, W - 44, zy + 20, { f: fnt(800, 24, F.c), c: INK, a: "right" });
      rect(x, "rgba(0,0,0,.08)", zx, zy + 32, W - 44 - zx, 8);
      rect(x, MAROON, zx, zy + 32, Math.max(3, ((W - 44 - zx) * z.m) / Math.max(1, z.a)), 8);
      zy += 62;
    });
    const t = D.usTot;
    [["2PT", pct(t.fgm - t.fg3m, t.fga - t.fg3a), sp(t.fgm - t.fg3m, t.fga - t.fg3a)], ["3PT", pct(t.fg3m, t.fg3a), sp(t.fg3m, t.fg3a)], ["FT", pct(t.ftm, t.fta), sp(t.ftm, t.fta)]].forEach(([l, p, s], i) => {
      const bx = zx + i * 128;
      T(x, p || "0.0%", bx, zy + 60, { f: fnt(400, 40, F.a), c: INK, max: 122 });
      T(x, l + "  " + s, bx, zy + 88, { f: fnt(700, 18, F.c), c: "#6D655D", sp: 1, max: 122 });
    });
    const C = mkCols((D.anyMin ? ["min"] : []).concat(["pts", "fg2", "fg3", "ft", "reb", "ast", "stl", "to", "pm"]), { d: 60, min: 60, fg2: 72, fg3: 68, ft: 68, pm: 62 }, 44, W - 88);
    const top = 812, rowH = Math.max(22, Math.min(40, Math.floor((H - 40 - top - 36 - 84) / Math.max(1, D.rows.length))));
    boxTable(x, D, C, {
      x: 44, w: W - 88, y: top, headH: 36, rowH, flat: true, padL: 4,
      head: { f: fnt(800, 19, F.c), c: MAROON, sp: 1, line: MAROON, lw: 2, first: "PLAYER" },
      zebra: "rgba(133,0,55,.045)",
      name: { w: 700, px: 25, c: INK },
      cell: { f: fnt(600, 23, F.c), c: "#2B2628" }, zero: "#CFC6BA", pts: { f: fnt(900, 26, F.c), c: MAROON }, att: { f: fnt(800, 23, F.c), c: "#A47E22" },
      pmc: ["#1F7A45", "#B03A2E"],
      team: { h: 42, f: fnt(800, 23, F.c), c: INK, top: MAROON, tw: 2, sp: 2 },
      opp: { h: 42, f: fnt(700, 22, F.c), c: "#6D655D", bg: "rgba(0,0,0,.05)", sp: 2 }
    });
    T(x, "Free throws aren't on the court.", 44, H - 26, { f: fnt(500, 18, F.s), c: "#6D655D" });
  }

  /* =================== 10 Pack: the staff's whiteboard, cleaned up (Adam, 11/30) =================== */
  function pill(x, X, Y, w, h, o) {
    const r = h / 2;
    x.save();
    x.beginPath();
    x.moveTo(X + r, Y); x.lineTo(X + w - r, Y); x.arc(X + w - r, Y + r, r, -Math.PI / 2, Math.PI / 2); x.lineTo(X + r, Y + h); x.arc(X + r, Y + r, r, Math.PI / 2, Math.PI * 1.5);
    x.closePath();
    if (o.fill) { x.fillStyle = o.fill; x.fill(); }
    if (o.stroke) { x.lineWidth = 2.5; x.strokeStyle = o.stroke; if (o.dash) x.setLineDash([7, 6]); x.stroke(); }
    x.restore();
  }
  function tenpack(x, W, H, D, A) {
    rect(x, "#FFFFFF", 0, 0, W, H);
    rect(x, MAROON, 0, 0, W, 230);
    const lg = pic(x, A.logo, 44, 36, { h: 158 });
    const tx = Math.max(220, 44 + lg.w + 32);
    T(x, "10 PACK", tx, 134, { f: fnt(400, 104, F.a), c: "#fff", max: W - tx - 250 });
    T(x, [D.live ? "SO FAR" : "FINAL", kindL(D), dateL(D.date), locL(D)].filter(Boolean).join("  ·  "), tx + 2, 186, { f: fnt(700, 24, F.c), c: GOLD, sp: 2, max: W - tx - 250 });
    T(x, String(D.won), W - 132, 176, { f: fnt(400, 150, F.a), c: GOLD, a: "right" });
    T(x, "OF " + D.n, W - 44, 118, { f: fnt(800, 36, F.c), c: "#fff", sp: 1, a: "right" });
    T(x, D.live ? "SO FAR" : "WON", W - 44, 158, { f: fnt(800, 26, F.c), c: "rgba(255,255,255,.72)", sp: 2, a: "right" });
    rect(x, GOLD, 0, 230, W, 6);
    const won = D.us >= D.them;
    T(x, String(D.short).toUpperCase() + " " + D.us, 44, 312, { f: fnt(400, 54, F.a), c: won ? INK : "#9A9396", max: W / 2 - 60 });
    T(x, String(D.opp).toUpperCase() + " " + D.them, W - 44, 312, { f: fnt(400, 54, F.a), c: won ? "#9A9396" : INK, a: "right", max: W / 2 - 60 });
    const UX = W - 330, OX = W - 140, top = 400, n = D.items.length, rowH = Math.min(108, Math.floor((H - top - 100) / Math.max(1, n)));
    const hd = { f: fnt(700, 22, F.c), c: "#8A8386", sp: 2, a: "center", max: 170 };
    T(x, String(D.short).toUpperCase(), UX, top - 16, hd);
    T(x, String(D.opp).toUpperCase(), OX, top - 16, hd);
    D.items.forEach((it, i) => {
      const y0 = top + i * rowH, cy = y0 + rowH / 2;
      rect(x, "#ECE7E9", 44, y0, W - 88, 2);
      const win = it.res === "win", loss = it.res === "loss";
      pill(x, 44, cy - 26, 132, 52, win ? { fill: MAROON } : { stroke: "#B9B2B5", dash: !loss });
      T(x, win ? "WIN" : loss ? "LOSS" : it.res === "check" ? "CHECK" : "TIE", 110, cy + 1, { f: fnt(800, 26, F.c), c: win ? "#fff" : "#8A8386", sp: 2, a: "center", b: "middle" });
      // Daily Double: who they were under the name, the number to hold them under in our column
      T(x, it.label.toUpperCase(), 210, it.sub ? cy - 12 : cy + 2, { f: fnt(800, 44, F.c), c: INK, b: "middle", max: UX - 90 - 210 });
      if (it.sub) T(x, it.sub, 212, cy + 28, { f: fnt(600, 21, F.s), c: "#8A8386", b: "middle", max: UX - 90 - 212 });
      if (it.limit) T(x, it.limit.toUpperCase(), UX, cy + 2, { f: fnt(700, 24, F.c), c: "#9A9396", sp: 2, a: "center", b: "middle" });
      else T(x, it.us, UX, cy + 4, { f: fnt(400, 58, F.a), c: win ? INK : "#A49DA0", a: "center", b: "middle" });
      if (it.goal) T(x, "GOAL " + it.goal, OX, cy + 2, { f: fnt(700, 24, F.c), c: "#9A9396", sp: 2, a: "center", b: "middle" });
      else T(x, it.them, OX, cy + 4, { f: fnt(400, 58, F.a), c: loss ? INK : "#A49DA0", a: "center", b: "middle" });
    });
    rect(x, "#ECE7E9", 44, top + n * rowH, W - 88, 2);
    T(x, "Energy, Charges and Double Figures are ours only. Energy is the hustle plays total, the same number as the Attitude Board.", 44, H - 44, { f: fnt(500, 20, F.s), c: "#8A8386", max: W - 88 });
  }

  /* =================== Rate 3 (Adam, 12/7): rebounds, our assists, turnovers, our energy and the 3 war for
     the whole game, one card each, printable (white page, the maroon band on top) =================== */
  function rate3(x, W, H, D, A) {
    rect(x, "#FFFFFF", 0, 0, W, H);
    rect(x, MAROON, 0, 0, W, 236);
    const lg = pic(x, A.logo, 44, 38, { h: 160 });
    const tx = Math.max(220, 44 + lg.w + 32);
    const won = D.us >= D.them;
    T(x, "RATE 3", tx, 136, { f: fnt(400, 106, F.a), c: "#fff", max: W - tx - 330 });
    T(x, [D.live ? "SO FAR" : "FINAL", kindL(D), dateL(D.date), locL(D)].filter(Boolean).join("  ·  "), tx + 2, 188, { f: fnt(700, 24, F.c), c: GOLD, sp: 2, max: W - tx - 60 });
    T(x, String(D.short).toUpperCase() + " " + D.us, W - 44, 96, { f: fnt(400, 50, F.a), c: won ? "#fff" : "rgba(255,255,255,.55)", a: "right", max: 300 });
    T(x, String(D.opp).toUpperCase() + " " + D.them, W - 44, 152, { f: fnt(400, 50, F.a), c: won ? "rgba(255,255,255,.55)" : "#fff", a: "right", max: 300 });
    rect(x, GOLD, 0, 236, W, 6);
    const top = 276, gap = 16, foot = 64, n = D.items.length;
    const ch = Math.floor((H - top - foot - gap * (n - 1)) / n);
    const UX = 640, OX = 900, MID = (UX + OX) / 2, LIGHT = "#B5AEB1";
    D.items.forEach((it, i) => {
      const y = top + i * (ch + gap), duel = it.them != null, win = it.res === "win", loss = it.res === "loss";
      roundRect(x, 44, y, W - 88, ch, 18, "#F6F2F3");
      rect(x, win ? MAROON : "#D9D2D5", 44, y + 18, 8, ch - 36);
      // left: the name, what it is, the verdict
      T(x, it.label.toUpperCase(), 84, y + 66, { f: fnt(800, 50, F.c), c: INK, sp: 1, max: UX - 150 - 84 });
      T(x, duel ? (it.fewer ? "OURS VS THEIRS · FEWER WINS" : "OURS VS THEIRS") : it.goal ? "OURS · GOAL " + it.goal : "OURS", 86, y + 100, { f: fnt(700, 20, F.c), c: "#8A8386", sp: 2, max: UX - 150 - 86 });
      const word = duel
        ? (it.res === "tie" ? "EVEN" : it.fewer ? (win ? it.by + " FEWER" : it.by + " MORE") : (win ? "WON BY " + it.by : "LOST BY " + it.by))
        : it.goal ? (win ? "GOAL HIT" : it.by + " SHORT") : "TOTAL";
      // ours only with no goal set (assists): just the number, no verdict
      if (word !== "TOTAL") {
        const pw = Math.max(150, 40 + word.length * 15), ph = 46, py = y + ch - ph - 22;
        pill(x, 84, py, pw, ph, win ? { fill: MAROON } : { stroke: "#B9B2B5", dash: !loss });
        T(x, word, 84 + pw / 2, py + ph / 2 + 1, { f: fnt(800, 24, F.c), c: win ? "#fff" : "#6D655D", sp: 2, a: "center", b: "middle" });
      }
      // right: the numbers
      const hy = y + 40, ny = y + ch / 2 + 8, sy = y + ch - 30;
      const hd = { f: fnt(700, 22, F.c), c: "#8A8386", sp: 2, a: "center", max: 230 };
      T(x, String(D.short).toUpperCase(), UX, hy, hd);
      const usC = duel ? (win ? MAROON : loss ? LIGHT : INK) : win ? MAROON : INK;
      T(x, it.us, UX, ny, { f: fnt(400, 100, F.a), c: usC, a: "center", b: "middle" });
      if (it.usSub) T(x, it.usSub, UX, sy, { f: fnt(600, 21, F.s), c: "#8A8386", a: "center", b: "middle", max: 240 });
      if (duel) {
        T(x, "VS", MID, ny, { f: fnt(800, 24, F.c), c: LIGHT, sp: 2, a: "center", b: "middle" });
        T(x, String(D.opp).toUpperCase(), OX, hy, hd);
        T(x, it.them, OX, ny, { f: fnt(400, 100, F.a), c: win ? LIGHT : INK, a: "center", b: "middle" });
        if (it.themSub) T(x, it.themSub, OX, sy, { f: fnt(600, 21, F.s), c: "#8A8386", a: "center", b: "middle", max: 240 });
      } else if (it.goal) {
        T(x, "OF", MID, ny, { f: fnt(800, 24, F.c), c: LIGHT, sp: 2, a: "center", b: "middle" });
        T(x, "GOAL", OX, hy, hd);
        T(x, it.goal, OX, ny, { f: fnt(400, 100, F.a), c: LIGHT, a: "center", b: "middle" });
      }
    });
    T(x, "The whole game, the same numbers as the box score. Energy is the hustle plays total, the same number as the Attitude Board.", 44, H - 30, { f: fnt(500, 19, F.s), c: "#8A8386", max: W - 88 });
  }

  /* =================== one picture, and a PDF of pictures =================== */
  /* =================== the attitude board: every player (Adam, 12/4: "an attitude board pic that i can
     send which has every player on it with some graphics on it every game") =================== */
  function circleImg(x, img, cx, cy, r) {
    x.save(); x.beginPath(); x.arc(cx, cy, r, 0, Math.PI * 2); x.closePath(); x.clip();
    const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height, s = Math.max((2 * r) / w, (2 * r) / h);
    x.drawImage(img, cx - (w * s) / 2, cy - (h * s) / 2 - (h * s - 2 * r) * 0.12, w * s, h * s);   // a touch high: faces sit in the top of a headshot
    x.restore();
  }
  function roundRect(x, X, Y, w, h, r, fill) {
    x.beginPath(); x.moveTo(X + r, Y); x.arcTo(X + w, Y, X + w, Y + h, r); x.arcTo(X + w, Y + h, X, Y + h, r);
    x.arcTo(X, Y + h, X, Y, r); x.arcTo(X, Y, X + w, Y, r); x.closePath(); x.fillStyle = fill; x.fill();
  }
  const mmss = (m) => { const s = Math.round((m || 0) * 60); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); };
  /* the board itself as a picture (Adam, 12/4: "should show full stats with the .532 as well"): every
     player who got in, a row each, every stat column, the total, minutes and attitude per minute, ranked
     the way the board ranks them, the team line under them */
  function everyone(x, W, H, D, A) {
    const bg = x.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, "#3A0019"); bg.addColorStop(0.45, "#1E0910"); bg.addColorStop(1, "#0E0709");
    x.fillStyle = bg; x.fillRect(0, 0, W, H);
    poly(x, "rgba(201,164,74,.07)", [[W * 0.62, 0], [W * 0.8, 0], [W * 0.5, H], [W * 0.32, H]]);
    grain(x, W, H, 0.05);
    const L = 40, R = W - 40, dim = "rgba(255,255,255,.55)";
    // header: logo, title, facts on the left; team energy against the goal on the right
    const lh = A.logo ? pic(x, A.logo, L, 34, { h: 136 }) : { w: 0 };
    const ex = R - 280, tx = L + (lh.w ? lh.w + 26 : 0);
    T(x, D.word + " BOARD", tx, 104, { f: fnt(900, 84, F.c), c: "#fff", max: ex - 30 - tx });
    T(x, facts(D, "  ·  "), tx + 2, 150, { f: fnt(700, 27, F.c), c: GOLD, sp: 3, max: ex - 30 - tx });
    const en = D.energy || 0, goal = D.goal || 0;
    T(x, "TEAM ENERGY", ex, 62, { f: fnt(800, 21, F.c), c: GOLD, sp: 4 });
    if (goal) T(x, en >= goal ? "GOAL HIT" : (goal - en) + " SHORT", R, 62, { f: fnt(800, 21, F.c), c: en >= goal ? "#7EE3A0" : "rgba(255,255,255,.7)", sp: 2, a: "right" });
    const ew = T(x, String(en), ex, 132, { f: fnt(400, 62, F.a), c: "#fff" });
    T(x, goal ? "/ " + goal + " GOAL" : "PLAYS", ex + ew + 12, 130, { f: fnt(800, 28, F.c), c: "rgba(255,255,255,.6)", sp: 1 });
    if (goal) {
      roundRect(x, ex, 150, R - ex, 18, 9, "rgba(255,255,255,.10)");
      const g2 = x.createLinearGradient(ex, 0, R, 0);
      g2.addColorStop(0, "#A3194F"); g2.addColorStop(1, GOLD);
      roundRect(x, ex, 150, Math.max(18, (R - ex) * Math.min(1, en / goal)), 18, 9, g2);
    }
    rect(x, GOLD, L, 196, R - L, 3);
    // footer first, so the table knows how much room it has
    const defs = D.defs || [], perMin = !!D.anyMin;
    const keyItems = defs.filter((d) => d.abbr !== d.label).map((d) => d.abbr + " " + d.label.toLowerCase()).concat(perMin ? ["ATT/MIN total per minute played"] : []);
    x.save(); x.font = fnt(500, 18, F.s);
    const keyLines = [""];
    keyItems.forEach((it) => { const cur = keyLines[keyLines.length - 1], next = cur ? cur + "  ·  " + it : it; if (cur && x.measureText(next).width > R - L) keyLines.push(it); else keyLines[keyLines.length - 1] = next; });
    x.restore();
    const foot = [];
    if (D.dnp && D.dnp.length) foot.push(["DID NOT PLAY: " + D.dnp.join(", ").toUpperCase(), { f: fnt(700, 22, F.c), c: dim, sp: 1, max: R - L }]);
    keyLines.filter(Boolean).forEach((k) => foot.push([k, { f: fnt(500, 18, F.s), c: "rgba(255,255,255,.5)", max: R - L }]));
    foot.push([D.note || "", { f: fnt(500, 18, F.s), c: "rgba(255,255,255,.5)", max: R - L - 320 }]);
    const footTop = H - 22 - (foot.length - 1) * 28;
    foot.forEach(([s, o], i) => T(x, s, L, footTop + i * 28, o));
    T(x, (D.team || "").toUpperCase(), R, H - 22, { f: fnt(800, 20, F.c), c: GOLD, sp: 3, a: "right", max: 300 });
    // the table: columns
    const rows = D.rows || [], n = rows.length, nRows = n + 1;
    const top = 262, bottom = footTop - 40;
    const rh = Math.max(54, Math.min(104, Math.floor((bottom - top) / nRows)));
    const rankW = 46, pd = Math.min(rh - 10, 84), nameX = L + rankW + pd + 16, nameW = 214;
    const tail = [["TOT", 66]].concat(perMin ? [["MIN", 80], ["ATT/MIN", 108]] : []);
    const tailW = tail.reduce((t, c) => t + c[1], 0), statX = nameX + nameW;
    const sw = Math.min(70, (R - statX - tailW) / Math.max(1, defs.length));
    const cols = defs.map((d, i) => ({ k: d.key, h: d.abbr, cx: statX + sw * i + sw / 2, w: sw }));
    let cx0 = statX + sw * defs.length;
    const tcol = {};
    tail.forEach(([h, w]) => { tcol[h] = { cx: cx0 + w / 2, x: cx0, w }; cx0 += w; });
    const hf = { f: fnt(700, 19, F.c), c: dim, sp: 1, a: "center" };
    T(x, "PLAYER", nameX, 240, Object.assign({}, hf, { a: "left" }));
    cols.forEach((c) => T(x, c.h, c.cx, 240, Object.assign({}, hf, { max: c.w - 4 })));
    tail.forEach(([h]) => T(x, h, tcol[h].cx, 240, Object.assign({}, hf, { c: h === "ATT/MIN" || h === "TOT" ? GOLD : dim, max: tcol[h].w - 4 })));
    rect(x, "rgba(255,255,255,.18)", L, 252, R - L, 2);
    // the rows
    const numF = Math.min(34, Math.round(rh * 0.42)), bigF = Math.min(44, Math.round(rh * 0.52));
    const np = fitPx(x, rows.map((r) => (r.last || r.first).toUpperCase()), 900, Math.min(40, Math.round(rh * 0.42)), F.c, nameW - 10);
    const maxApm = Math.max(0.0001, ...rows.map((r) => r.apm || 0));
    rows.forEach((r, i) => {
      const y = top + i * rh, mid = y + rh / 2, zero = !r.sum, ranked = !zero && r.rank != null, med = ranked && r.rank <= 3;   // the season board leaves low minute players unranked
      if (med) { roundRect(x, L, y + 2, R - L, rh - 4, 12, "rgba(201,164,74,.11)"); rect(x, MEDAL[r.rank - 1], L, y + 10, 4, rh - 20); }
      else if (i % 2 === 0) roundRect(x, L, y + 2, R - L, rh - 4, 12, "rgba(255,255,255,.04)");
      if (ranked) badge(x, L + rankW / 2 + 2, mid, Math.min(19, Math.round(rh * 0.27)), String(r.rank), { fill: med ? MEDAL[r.rank - 1] : "#5A0F2E", c: med ? INK : "#fff" });
      const pcx = L + rankW + pd / 2, pr = pd / 2 - 3;
      x.beginPath(); x.arc(pcx, mid, pr + 3, 0, Math.PI * 2); x.fillStyle = med ? MEDAL[r.rank - 1] : "rgba(255,255,255,.22)"; x.fill();
      if (r.img) circleImg(x, r.img, pcx, mid, pr);
      else { x.beginPath(); x.arc(pcx, mid, pr, 0, Math.PI * 2); x.fillStyle = MAROON; x.fill(); T(x, (r.first[0] || "") + ((r.last || "")[0] || ""), pcx, mid + 2, { f: fnt(800, Math.round(pr * 0.8), F.c), c: "#fff", a: "center", b: "middle" }); }
      const small = Math.min(21, Math.round(rh * 0.25));
      const w1 = T(x, (r.num !== "" ? "#" + r.num + "  " : "") + (r.last ? r.first.toUpperCase() : ""), nameX, mid - rh * 0.1, { f: fnt(800, small, F.c), c: GOLD, sp: 2, max: nameW - 10 });
      if (r.rank === 1 && !zero && w1 < nameW - 90) T(x, D.leadTag || "WINNER", nameX + w1 + 12, mid - rh * 0.1, { f: fnt(900, Math.round(small * 0.8), F.c), c: "#7EE3A0", sp: 2 });
      T(x, (r.last || r.first).toUpperCase(), nameX, mid + rh * 0.3, { f: fnt(900, np, F.c), c: "#fff", max: nameW - 10 });
      cols.forEach((c) => { const v = (r.t || {})[c.k] || 0; if (v) T(x, String(v), c.cx, mid + 2, { f: fnt(800, numF, F.c), c: "#fff", a: "center", b: "middle", max: c.w - 4 }); });
      const tc = tcol.TOT;
      T(x, String(r.sum), tc.cx, mid + 3, { f: fnt(400, bigF, F.a), c: zero ? "rgba(255,255,255,.4)" : r.rank === 1 ? GOLD : "#fff", a: "center", b: "middle" });
      if (perMin) {
        T(x, r.min > 0 ? mmss(r.min) : "", tcol.MIN.cx, mid + 2, { f: fnt(700, Math.min(28, Math.round(rh * 0.34)), F.c), c: "rgba(255,255,255,.8)", a: "center", b: "middle" });
        const ac = tcol["ATT/MIN"], bw = ac.w - 12, bh = Math.round(rh * 0.56);
        if (r.apm != null) roundRect(x, ac.x + 6, mid - bh / 2, bw, bh, 8, "rgba(255,255,255,.07)");
        if (r.apm > 0) {
          const g3 = x.createLinearGradient(ac.x + 6, 0, ac.x + 6 + bw, 0);
          g3.addColorStop(0, "rgba(163,25,79,.85)"); g3.addColorStop(1, "rgba(201,164,74,.85)");
          roundRect(x, ac.x + 6, mid - bh / 2, Math.max(bh * 0.4, (bw * r.apm) / maxApm), bh, 8, g3);
        }
        if (r.apm != null) T(x, fA(r.apm), ac.cx, mid + 2, { f: fnt(800, numF, F.c), c: zero ? "rgba(255,255,255,.4)" : "#fff", a: "center", b: "middle", max: ac.w - 8 });
      }
    });
    // the team line
    const ty = top + n * rh, tm = ty + rh / 2;
    rect(x, GOLD, L, ty + 2, R - L, 2);
    T(x, "TEAM", nameX, tm + rh * 0.18, { f: fnt(900, np, F.c), c: GOLD, sp: 2 });
    const tt = D.teamTot || {};
    cols.forEach((c) => { const v = (tt.t || {})[c.k] || 0; if (v) T(x, String(v), c.cx, tm + 4, { f: fnt(800, numF, F.c), c: GOLD, a: "center", b: "middle", max: c.w - 4 }); });
    T(x, String(tt.sum != null ? tt.sum : en), tcol.TOT.cx, tm + 5, { f: fnt(400, bigF, F.a), c: GOLD, a: "center", b: "middle" });
    if (perMin) {
      if (tt.min > 0) T(x, mmss(tt.min), tcol.MIN.cx, tm + 4, { f: fnt(700, Math.min(28, Math.round(rh * 0.34)), F.c), c: GOLD, a: "center", b: "middle", max: tcol.MIN.w - 4 });
      if (tt.apm != null) T(x, fA(tt.apm), tcol["ATT/MIN"].cx, tm + 4, { f: fnt(800, numF, F.c), c: GOLD, a: "center", b: "middle" });
    }
  }

  const LOOKS = { podium, breakdown, clean, shotchart, tenpack, rate3, everyone, seasonbox };
  function render(look, D, assets) {
    const c = document.createElement("canvas");
    c.width = 1080; c.height = 1350;
    const x = c.getContext("2d");
    const cache = new Map();
    const A = {
      logo: trim(assets && assets.logo), mark: trim(assets && assets.mark),
      t: (src, color) => { if (!src) return null; const k = (src === A.logo ? "l" : "m") + color; if (!cache.has(k)) cache.set(k, tint(src, color)); return cache.get(k); }
    };
    LOOKS[look](x, c.width, c.height, D, A);
    return c;
  }
  /* A PDF with one picture per page: the JPEG goes in as it is (DCTDecode), the page is 8.5 inches wide
     and as tall as the picture needs. pages: [{ bytes: Uint8Array (a JPEG), w, h }] */
  function pdf(pages) {
    const enc = new TextEncoder(), parts = [], off = [];
    let len = 0;
    const put = (v) => { const b = typeof v === "string" ? enc.encode(v) : v; parts.push(b); len += b.length; };
    const obj = (n, body) => { off[n] = len; put(n + " 0 obj\n"); body(); put("\nendobj\n"); };
    put("%PDF-1.4\n%âãÏÓ\n");
    obj(1, () => put("<< /Type /Catalog /Pages 2 0 R >>"));
    obj(2, () => put(`<< /Type /Pages /Kids [${pages.map((_, i) => (3 + i * 3) + " 0 R").join(" ")}] /Count ${pages.length} >>`));
    pages.forEach((p, i) => {
      const pg = 3 + i * 3, im = pg + 1, ct = pg + 2;
      const PW = 612, PH = Math.round((612 * p.h * 100) / p.w) / 100;
      obj(pg, () => put(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PW} ${PH}] /Resources << /XObject << /Im${i} ${im} 0 R >> >> /Contents ${ct} 0 R >>`));
      obj(im, () => { put(`<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.bytes.length} >>\nstream\n`); put(p.bytes); put("\nendstream"); });
      const cs = `q ${PW} 0 0 ${PH} 0 0 cm /Im${i} Do Q`;
      obj(ct, () => put(`<< /Length ${cs.length} >>\nstream\n${cs}\nendstream`));
    });
    const total = 3 + pages.length * 3, xref = len;
    let tab = `xref\n0 ${total}\n0000000000 65535 f \n`;
    for (let n = 1; n < total; n++) tab += String(off[n]).padStart(10, "0") + " 00000 n \n";
    put(tab);
    put(`trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    return new Blob(parts, { type: "application/pdf" });
  }

  window.ExportArt = { render, pdf, dateL, kindL, locL };
})();
