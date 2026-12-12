// Beats are the song's own numbers: 97 = video 0, 120 = the drums (EVENT).
const sb = n => bt(n - 120);
const BOX = { x0: 250, x1: 1740, y0: 120, y1: 920 };          // the chart on the 1920x1080 stage
const R = 9;
const CARS = AUTO.cars, N = CARS.length;
const hpX = h => lerp(BOX.x0, BOX.x1, (h - AUTO.xlim[0]) / (AUTO.xlim[1] - AUTO.xlim[0]));
const mpgY = m => lerp(BOX.y1, BOX.y0, (m - AUTO.ylim[0]) / (AUTO.ylim[1] - AUTO.ylim[0]));
const mpgX = m => lerp(BOX.x0, BOX.x1, (m - 7) / 42);
const yrX = y => lerp(BOX.x0, BOX.x1, (y - 69.3) / 13.4);

// ---------------------------------------------------------------- where every dot is, in each chart
const FIRST = CARS.findIndex(c => c[0] === 132);              // a car on its own, in open space
const fx = hpX(CARS[FIRST][0]), fy = mpgY(CARS[FIRST][1]);
const scatter = CARS.map(c => [hpX(c[0]), mpgY(c[1])]);
const order = CARS.map((_, i) => i).sort((a, b) => key(a) - key(b));
function key(i) {
  if (i === FIRST) return -1;
  const d = Math.hypot(scatter[i][0] - fx, scatter[i][1] - fy);
  return d < 250 ? d : 250 + (d - 250) * (0.35 + 1.1 * hash(i, 3));   // the first few, strictly nearest first: they are in frame
}
const EARLY = [0, 1, 2, 3, 3.5, 4, 4.5, 5, 5.25, 5.5, 5.75];
// the first dots also keep their distance, so each pop reads on its own
const lead = [];
for (const i of order) {
  if (lead.length === EARLY.length) break;
  if (lead.every(j => Math.hypot(scatter[i][0] - scatter[j][0], scatter[i][1] - scatter[j][1]) > 62)) lead.push(i);
}
order.splice(0, N, ...lead, ...order.filter(i => !lead.includes(i)));
const popAt = new Array(N);
order.forEach((i, k) => {
  const b = k < EARLY.length ? EARLY[k] : 6 + 4.8 * Math.pow((k - EARLY.length + 1) / (N - EARLY.length), 0.5);
  popAt[i] = k === 0 ? -0.07 : sb(97 + b) - LEAD;
  if (k < EARLY.length) cue('pop', Math.max(0, sb(97 + b)), { i: k });
});
cue('data', sb(103), { span: sb(108) - sb(103) });

const hist = new Array(N), stack = {};
CARS.map((c, i) => i).sort((a, b) => CARS[a][1] - CARS[b][1] || a - b).forEach(i => {
  const bin = Math.floor(CARS[i][1]), k = stack[bin] = (stack[bin] || 0) + 1;
  hist[i] = [mpgX(bin + 0.5), BOX.y1 - 13 - (k - 1) * 23];
});
const years = CARS.map((c, i) => [yrX(c[2]) + (hash(i, 9) - 0.5) * 50, mpgY(c[1])]);
const MEANS = [];
for (let y = 70; y <= 82; y++) {
  const v = CARS.filter(c => c[2] === y).map(c => c[1]);
  MEANS.push([yrX(y), mpgY(v.reduce((a, b) => a + b, 0) / v.length)]);
}

// ---------------------------------------------------------------- axes and titles
const T_AX = sb(108), T_H = sb(112), T_Y = sb(115.5), T_HIT = sb(120), T_OUT = sb(122);
// a chart's frame: grid lines grow from the corner, numbers follow; all of it leaves as it came
function axes(t, t0, t1, xs, ys, xName, yName) {
  const on = u => aeOut(u);
  const gone = 1 - prog(t, t1 - LEAD, 0.28);
  if (t < t0 - LEAD || gone <= 0) return;
  const P = (i, d = 0.5) => on(prog(t, t0 - LEAD + i * 0.035, d));
  ctx.save();
  ctx.globalAlpha = gone;
  ctx.lineWidth = 2;
  ctx.strokeStyle = PAL.grid;
  ctx.beginPath();
  xs.forEach(([x], i) => { const u = P(i); ctx.moveTo(x, BOX.y1); ctx.lineTo(x, lerp(BOX.y1, BOX.y0, u)); });
  ys.forEach(([y], i) => { const u = P(i); ctx.moveTo(BOX.x0, y); ctx.lineTo(lerp(BOX.x0, BOX.x1, u), y); });
  ctx.stroke();
  ctx.strokeStyle = PAL.edge;
  ctx.lineWidth = 3;
  const u = P(0, 0.6);
  ctx.beginPath();
  ctx.moveTo(BOX.x0, lerp(BOX.y1, BOX.y0, ys.length ? u : 0)); ctx.lineTo(BOX.x0, BOX.y1); ctx.lineTo(lerp(BOX.x0, BOX.x1, u), BOX.y1);
  ctx.stroke();
  const label = (s, x, y, i, align, f = F.display(27, 500), c = PAL.muted) => {
    ctx.globalAlpha = gone * prog(t, t0 + 0.1 + i * 0.035, 0.2);
    txt(ctx, s, x, y, f, c, { align });
  };
  xs.forEach(([x, s], i) => label(s, x, BOX.y1 + 42, i, 'center'));
  ys.forEach(([y, s], i) => label(s, BOX.x0 - 20, y + 9, i, 'right'));
  label(xName, (BOX.x0 + BOX.x1) / 2, BOX.y1 + 92, 4, 'center', F.display(31, 500), '#d4d4d4');
  if (yName) {
    ctx.translate(BOX.x0 - 92, (BOX.y0 + BOX.y1) / 2);
    ctx.rotate(-Math.PI / 2);
    label(yName, 0, 0, 4, 'center', F.display(31, 500), '#d4d4d4');
  }
  ctx.restore();
}
// words rise from a mask line and lift out
function title(t, str, x, y, size, t0, t1, align = 'left') {
  const f = F.display(size, 600), words = str.split(' '), tr = -size * 0.025;
  let cx = align === 'center' ? x - tw(str, f, tr) / 2 : x;
  words.forEach((w, i) => {
    const s = t0 - LEAD + i * 0.06;
    const u = land(prog(t, s, 0.55)), v = lift(prog(t, t1 - 0.26, 0.24));
    if (u > 0 && v < 1) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(cx - 20, y - size * 0.92, tw(w, f, tr) + 40, size * 1.22);
      ctx.clip();
      txt(ctx, w, cx, y + size * 1.15 * (1 - u) - size * 1.2 * v, f, PAL.ink, { spacing: tr });
      ctx.restore();
    }
    cx += tw(w + ' ', f, tr);
  });
}

// ---------------------------------------------------------------- 1: dots become charts
const MPG_Y = [10, 15, 20, 25, 30, 35, 40, 45].map(m => [mpgY(m), String(m)]);
const HP_X = [50, 75, 100, 125, 150, 175, 200, 225].map(h => [hpX(h), String(h)]);
const MPG_X = [10, 15, 20, 25, 30, 35, 40, 45].map(m => [mpgX(m), String(m)]);
const YR_X = Array.from({ length: 13 }, (_, i) => [yrX(70 + i), `'${70 + i}`]);
const CAM0 = { x: fx + 52, y: fy + 34, s: 5.2, r: 0 }, CAM1 = { x: 960, y: 540, s: 1, r: 0 };
const pull = cubicBezier(0.3, 0.16, 0.4, 1);
function chartCam(t) {
  const c = zoomTo(CAM0, CAM1, pull(prog(t, 0, sb(107.75))));
  return { ...c, s: c.s * (1 + 0.0065 * t) };
}
const toScreen = (c, p) => [CX + (p[0] - c.x) * c.s, CY + (p[1] - c.y) * c.s];
function chartPos(i, t) {
  const m = CARS[i][1], y = CARS[i][2];
  const a = aeIO(prog(t, T_H - LEAD + ((m - 9) / 38) * B * 1.1, 0.72));
  const b = aeIO(prog(t, T_Y - LEAD + ((y - 70) / 12) * B * 0.9, 0.72));
  const h = hist[i], s = scatter[i], q = years[i];
  const x = lerp(s[0], h[0], a), yy = lerp(s[1], h[1], a);
  return [lerp(x, q[0], b), lerp(yy, q[1], b)];
}
function sCharts(t) {
  bg(PAL.page);
  const c = chartCam(t);
  setCam(ctx, c);
  axes(t, T_AX, T_H, HP_X, MPG_Y, 'horsepower', 'miles per gallon');
  axes(t, T_H + B / 2, T_Y, MPG_X, [], 'miles per gallon', '');
  axes(t, T_Y + B / 2, T_HIT + 9, YR_X, MPG_Y, 'model year', 'miles per gallon');
  const big = R * lerp(1.8, 1, pull(prog(t, 0, sb(107.75))));
  for (let i = 0; i < N; i++) {
    const u = prog(t, popAt[i], 0.2);
    if (u <= 0) continue;
    const p = chartPos(i, t);
    push(p[0], p[1], big * eOC(u));
  }
  flush(ctx, PAL.dot);
  // the early dots leave a ring as they pop
  for (let k = 0; k < EARLY.length; k++) {
    const i = order[k], u = prog(t, popAt[i], 0.5);
    if (u <= 0 || u >= 1) continue;
    ctx.globalAlpha = 0.7 * (1 - u);
    ctx.strokeStyle = PAL.dot;
    ctx.lineWidth = 1.6 * (1 - u);
    ctx.beginPath();
    ctx.arc(scatter[i][0], scatter[i][1], big * (1 + 1.3 * eOC(u)), 0, TAU);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  // yearly average, one stroke through the melody
  const L = prog(t, sb(117), sb(119.25) - sb(117)) * (MEANS.length - 1);
  if (L > 0) {
    ctx.strokeStyle = PAL.ink;
    ctx.lineWidth = 7;
    ctx.lineJoin = ctx.lineCap = 'round';
    ctx.beginPath();
    MEANS.forEach((p, k) => {
      if (k === 0) ctx.moveTo(...p);
      else if (k <= L) ctx.lineTo(...p);
      else if (k - 1 < L) ctx.lineTo(lerp(MEANS[k - 1][0], p[0], L - k + 1), lerp(MEANS[k - 1][1], p[1], L - k + 1));
    });
    ctx.stroke();
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const d = toScreen(c, [fx, fy]), z = big * c.s;
  title(t, 'One dot is one car.', d[0] + z + 44, d[1] + 32, 92, sb(98), sb(105));
  title(t, '392 cars.', d[0] + z + 44, d[1] + 32, 92, T_AX, T_H);
  title(t, 'How far they go.', 1050, 330, 92, sb(112), T_Y);
  title(t, 'And how that changed.', 330, 222, 78, sb(115.5), T_HIT + 9);
}
cue('tick', T_AX); cue('tick', T_H); cue('tick', T_Y);

// ---------------------------------------------------------------- 2: the plot was in Merphos all along
let APP = null, EMPTY = null;
const WIN = { w: 1040, h: 560, bar: 30 };                     // app pixels; the page starts at y = 0
const IMG = { x: 80, y: 98.14, w: 563, h: 371 };              // the plot's place on the real page
const appPos = c => [
  IMG.x + IMG.w * lerp(AUTO.x0, AUTO.x1, (c[0] - AUTO.xlim[0]) / (AUTO.xlim[1] - AUTO.xlim[0])),
  IMG.y + IMG.h * lerp(AUTO.y0, AUTO.y1, (c[1] - AUTO.ylim[0]) / (AUTO.ylim[1] - AUTO.ylim[0])),
];
const landed = CARS.map(appPos);
const CLOSE = { x: 398, y: 262, s: 2.48, r: 0 }, WIDE = { x: 520, y: 190, s: 1.34, r: 0 };
function appCam(t) {
  const c = zoomTo(CLOSE, WIDE, aeIO(prog(t, T_OUT - 0.36, 0.58)));
  return { ...c, s: c.s * (1 + 0.011 * (t - T_HIT)) };
}
function sApp(t) {
  const open = aeOut(prog(t, T_HIT - LEAD, 0.45));
  bg(PAL.page);
  const c = appCam(t);
  if (t > T_OUT - 0.37) bg(PAL.stage);
  setCam(ctx, c);
  // the window opens outward from the plot
  ctx.save();
  if (open < 1) {
    ctx.beginPath();
    ctx.rect(lerp(IMG.x + 50, -40, open), lerp(IMG.y + 10, -60, open), lerp(IMG.w - 50, WIN.w + 80, open), lerp(IMG.h - 50, WIN.h + 120, open));
    ctx.clip();
  }
  const top = -WIN.bar, r = 11;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = 60; ctx.shadowOffsetY = 24;
  ctx.fillStyle = PAL.page;
  ctx.beginPath(); ctx.roundRect(0, top, WIN.w, WIN.h + WIN.bar, r); ctx.fill();
  ctx.restore();
  ctx.save();
  ctx.beginPath(); ctx.roundRect(0, top, WIN.w, WIN.h + WIN.bar, r); ctx.clip();
  ctx.drawImage(t < T_HIT + 0.7 ? EMPTY : APP, 0, 0, WIN.w, WIN.h);
  ctx.fillStyle = '#2b2b2c'; ctx.fillRect(0, top, WIN.w, WIN.bar);
  ['#ff5f57', '#febc2e', '#28c840'].forEach((k, i) => { ctx.fillStyle = k; ctx.beginPath(); ctx.arc(19 + i * 20, top + 15, 6, 0, TAU); ctx.fill(); });
  txt(ctx, 'Merphos', WIN.w / 2, top + 20, '600 13px system-ui', '#c8c8c8', { align: 'center' });
  ctx.restore();
  ctx.strokeStyle = '#4a4a4c'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.roundRect(0.5, top + 0.5, WIN.w - 1, WIN.h + WIN.bar - 1, r); ctx.stroke();
  ctx.restore();

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const c0 = chartCam(T_HIT);
  const fly = aeOut(prog(t, T_HIT - LEAD, 0.62));
  const r0 = R * c0.s, r1 = AUTO.r * IMG.w * c.s;
  for (let i = 0; i < N; i++) {
    const a = toScreen(c0, years[i]), b = toScreen(c, landed[i]);
    push(lerp(a[0], b[0], fly), lerp(a[1], b[1], fly), lerp(r0, r1, fly));
  }
  flush(ctx, PAL.dot);
  title(t, 'One line.', 470, 176, 104, T_OUT, sb(125.7));
  title(t, 'No imports.', 930, 176, 104, sb(122.75), sb(125.7));
}
cue('land', T_HIT); cue('air', T_OUT - 0.1); cue('tick', T_OUT); cue('tick', sb(122.75));

window.init = async () => {
  const fonts = await loadFonts();
  await loadUI();
  [APP, EMPTY] = await Promise.all(['assets/app.png', 'assets/app-empty.png'].map(loadImage));
  return { format: FORMAT, size: [W, H], end: END, bpm: BPM, event: EVENT, fonts, dots: N, cues: CUES.length };
};
