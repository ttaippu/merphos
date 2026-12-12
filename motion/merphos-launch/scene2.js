// 15 s to 60 s. Every number drawn here was produced by train.py; every screen is a capture of Merphos.
const T = { learn: sb(126), net: sb(134), rise: sb(140), drop: 1524 / 60, see: sb(152), train: sb(164), claude: sb(172), libs: sb(180), recap: sb(188), end: sb(196) };
window.EVENT = T.drop;
const WARM = '#f48771';
const COLORS = ['#4fc1ff', '#ce9178', '#b5cea8', '#dcdcaa', '#c586c0', '#4ec9b0', '#f48771', '#9cdcfe', '#569cd6', '#d7ba7d'];
const mix = (a, b, u) => {
  const p = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)), x = p(a), y = p(b);
  return `rgb(${x.map((v, i) => Math.round(lerp(v, y[i], u))).join(',')})`;
};
const screen = () => ctx.setTransform(1, 0, 0, 1, 0, 0);
const M = 1797;                                                // as many dots as there are digits

// ---------------------------------------------------------------- 3: a line learns, then bends
const CX_ = ML.curveX;
ML.curves = ML.curves.slice(0, 8);                             // stop before it starts memorising single cars
const LINE_AT = [126.5, 127.5, 128, 128.5, 129, 129.25, 129.5, 129.75, 130].map(sb);
const BEND_AT = k => sb(130) + (k / (ML.curves.length - 1)) * (sb(133.2) - sb(130));
const lineY = k => CX_.map(x => ML.line[k][0] + ML.line[k][1] * x);
function modelAt(t) {
  if (t < LINE_AT[8]) {
    let k = 0;
    while (k < 7 && t >= LINE_AT[k + 1] - LEAD) k++;
    if (t < LINE_AT[1] - LEAD) return lineY(0);
    const u = aeOut(prog(t, LINE_AT[k] - LEAD, Math.min(0.4, LINE_AT[k + 1] - LINE_AT[k])));
    const a = lineY(k - 1), b = lineY(k);
    return a.map((v, i) => lerp(v, b[i], u));
  }
  const f = clamp((t - BEND_AT(0)) / (BEND_AT(1) - BEND_AT(0)), 0, ML.curves.length - 1), k = Math.min(ML.curves.length - 2, Math.floor(f));
  const join = eOC(prog(t, LINE_AT[8], 0.2)), l = lineY(7);
  return CX_.map((_, i) => lerp(l[i], lerp(ML.curves[k][i], ML.curves[k + 1][i], f - k), join));
}
const readModel = (m, hp) => {
  const f = clamp((hp - CX_[0]) / (CX_[1] - CX_[0]), 0, CX_.length - 1.001), k = Math.floor(f);
  return lerp(m[k], m[k + 1], f - k);
};
const learnCam = t => ({ x: 960, y: 540, s: 1 + 0.008 * (t - T.learn), r: 0 });
function sLearn(t) {
  bg(PAL.page);
  const c = learnCam(t), m = modelAt(t);
  setCam(ctx, c);
  axes(t, T.learn, T.net, HP_X, MPG_Y, 'horsepower', 'miles per gallon');
  const gone = 1 - prog(t, T.net - 0.2, 0.18);
  const show = prog(t, LINE_AT[0], 0.5) * gone;
  ctx.save();
  ctx.beginPath(); ctx.rect(BOX.x0, BOX.y0, BOX.x1 - BOX.x0, BOX.y1 - BOX.y0); ctx.clip();
  // how wrong it is: the gap between each car and the model
  ctx.globalAlpha = 0.5 * show; ctx.strokeStyle = WARM; ctx.lineWidth = 2;
  ctx.beginPath();
  for (let i = 0; i < N; i += 2) { const p = scatter[i]; ctx.moveTo(p[0], p[1]); ctx.lineTo(p[0], mpgY(readModel(m, CARS[i][0]))); }
  ctx.stroke();
  ctx.restore();
  const c0 = appCam(T.learn), u = aeOut(prog(t, T.learn - LEAD, 0.55));
  screen();
  for (let i = 0; i < N; i++) {
    const a = toScreen(c0, landed[i]), b = toScreen(c, scatter[i]);
    push(lerp(a[0], b[0], u), lerp(a[1], b[1], u), lerp(AUTO.r * IMG.w * c0.s, 8, u));
  }
  flush(ctx, PAL.dot);
  setCam(ctx, c);
  ctx.save();
  ctx.beginPath(); ctx.rect(BOX.x0, BOX.y0, (BOX.x1 - BOX.x0) * aeOut(prog(t, LINE_AT[0] - LEAD, 0.5)), BOX.y1 - BOX.y0); ctx.clip();
  ctx.globalAlpha = gone; ctx.strokeStyle = PAL.ink; ctx.lineWidth = 9; ctx.lineJoin = 'round';
  ctx.beginPath(); m.forEach((v, i) => ctx[i ? 'lineTo' : 'moveTo'](hpX(CX_[i]), mpgY(v))); ctx.stroke();
  ctx.restore();
  screen();
  title(t, 'First, a guess.', 1020, 330, 96, LINE_AT[0], sb(129.6));
  title(t, 'Then it learns.', 1020, 330, 96, sb(129.75), T.net);
}
cue('land', T.learn); LINE_AT.slice(1).forEach((x, i) => cue('step', x, { i }));

// ---------------------------------------------------------------- 4: a neural network, its real weights and signals
const LX = [470, 740, 1010, 1280, 1520];
const NODE = ML.sizes.map((n, l) => Array.from({ length: n }, (_, i) => [LX[l], 600 + (i - (n - 1) / 2) * (l === 0 ? 150 : 66)]));
const FLAT = NODE.flatMap((a, l) => a.map((p, i) => ({ p, l, i })));
const SIGNAL = [136, 137, 138, 139];
function sNet(t) {
  const dark = eIOS(prog(t, T.rise, sb(143) - T.rise));
  bg(mix(PAL.page, PAL.stage, dark));
  const c = { x: 960, y: 540, s: (1 + 0.012 * (t - T.net)), r: 0 };
  setCam(ctx, c);
  const suck = k => eIC(prog(t, T.rise + 0.5 * hash(k, 21), 0.95));
  const at = (l, i) => { const p = NODE[l][i], u = suck(l * 20 + i); return [lerp(p[0], 960, u), lerp(p[1], 540, u), u]; };
  let beat = -1;
  SIGNAL.forEach((b, i) => { if (t >= sb(b) - LEAD) beat = i; });
  const act = ML.acts[Math.max(0, beat)], run = beat < 0 ? 0 : (t - sb(SIGNAL[beat]) + LEAD) / (B * 0.92) * 4;   // how many layers the signal has crossed
  ctx.lineCap = 'round';
  for (let l = 0; l < 4; l++) {
    const grow = aeIO(prog(t, sb(134.9) + l * B * 0.26, 0.36)), fade = 1 - prog(t, T.rise + 0.3, 0.8);
    if (grow <= 0 || fade <= 0) continue;
    const lit = beat >= 0 ? clamp(1 - Math.abs(run - l - 0.5) / 1.1) : 0;
    ML.weights[l].forEach((row, j) => row.forEach((w, i) => {
      const a = at(l, i), b = at(l + 1, j), k = Math.min(1, Math.abs(w) * 1.5);
      if (k < 0.06) return;
      ctx.globalAlpha = fade * (0.1 + 0.36 * k) * (1 + 1.1 * lit);
      ctx.strokeStyle = w > 0 ? PAL.dot : WARM; ctx.lineWidth = 0.8 + 3 * k;
      ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(lerp(a[0], b[0], grow), lerp(a[1], b[1], grow)); ctx.stroke();
      const f = run - l;
      if (beat >= 0 && f > 0 && f < 1 && k > 0.2) push(lerp(a[0], b[0], f), lerp(a[1], b[1], f), 2.4 + 3 * k);
    }));
  }
  ctx.globalAlpha = 1 - prog(t, T.rise, 0.3);
  flush(ctx, '#ffffff');
  ctx.globalAlpha = 1;
  // the 392 cars gather into neurons
  const arrive = i => aeIO(prog(t, T.net - LEAD + (i % 37) / 37 * 0.16, 0.5));
  if (t < T.net + 0.75) {
    const c0 = learnCam(T.net);
    for (let i = 0; i < N; i++) {
      const u = arrive(i), p = FLAT[i % FLAT.length].p, a = toScreen(c0, scatter[i]);
      push(lerp(a[0], p[0], u), lerp(a[1], p[1], u), lerp(8, 11, u));
    }
    flush(ctx, PAL.dot);
  }
  const born = aeOut(prog(t, T.net + 0.5, 0.3));
  if (born > 0) FLAT.forEach(({ l, i }) => {
    const p = at(l, i), v = Math.min(1, Math.abs(act[l][i]));
    const hit = beat >= 0 ? Math.exp(-Math.max(0, run - l) * 0.5) * (run >= l ? 1 : 0) * (l === 4 ? 1 : v) : 0;
    ctx.globalAlpha = born;
    ctx.fillStyle = mix('#2b6f96', '#ffffff', hit);
    ctx.beginPath(); ctx.arc(p[0], p[1], (l === 4 ? 30 : 20) * (1 + 0.28 * hit) * (1 - 0.6 * p[2]), 0, TAU); ctx.fill();
  });
  const lab = prog(t, sb(135.5), 0.25) * (1 - prog(t, T.rise - 0.1, 0.2));
  ctx.globalAlpha = lab;
  ['horsepower', 'weight', 'engine size', 'year'].forEach((s, i) => txt(ctx, s, 420, NODE[0][i][1] + 10, F.display(32, 500), '#d4d4d4', { align: 'right' }));
  txt(ctx, 'mpg', 1575, 582, F.display(32, 500), '#d4d4d4');
  if (beat >= 0) txt(ctx, (run >= 4 ? act[4][0] : beat ? ML.acts[beat - 1][4][0] : 0).toFixed(1), 1575, 650, F.display(64, 600), run >= 4 || beat ? PAL.ink : 'rgba(0,0,0,0)');
  ctx.globalAlpha = 1;
  screen();
  title(t, 'Layer by layer.', 960, 150, 104, sb(134.5), T.rise, 'center');
  // the riser: everything falls into one point
  if (t > T.rise) {
    for (let i = 0; i < 1500; i++) {
      const t0 = T.rise + (sb(143.35) - T.rise - 0.75) * Math.pow(hash(i, 31), 0.62), f = prog(t, t0, 0.75);
      if (f <= 0 || f >= 1) continue;
      const a = hash(i, 32) * TAU + 0.9 * f, d = 1250 * (1 - eIC(f));
      push(960 + Math.cos(a) * d, 540 + Math.sin(a) * d * 0.8, lerp(6, 3, f));
    }
    flush(ctx, PAL.dot);
    const full = eIOS(prog(t, T.rise + 0.8, sb(143.3) - T.rise - 0.8)), breath = aeIO(prog(t, sb(143.3), T.drop - sb(143.3)));
    ctx.fillStyle = mix(PAL.dot, '#ffffff', breath);
    ctx.beginPath(); ctx.arc(960, 540, lerp(92 * full, 9, breath), 0, TAU); ctx.fill();
  }
}
cue('gather', T.net); SIGNAL.forEach((b, i) => cue('signal', sb(b), { i }));

// ---------------------------------------------------------------- 5: THE DROP. That network's loss landscape
const { nx: GX, ny: GY, z: GZ } = ML.surf, G_N = GX * GY;
function project(u, v, h, t) {                                  // u, v in 0..1, h in 0..1
  const yaw = -0.55 + 0.085 * (t - T.drop), x = (u - 0.5) * 17, z = (v - 0.5) * 13, y = h * 4.6 - 1.3;
  const X = x * Math.cos(yaw) - z * Math.sin(yaw), Z = x * Math.sin(yaw) + z * Math.cos(yaw);
  const pt = 0.6, Y2 = y * Math.cos(pt) - Z * Math.sin(pt) * -1, D = 19 - 0.35 * (t - T.drop) + Z * Math.cos(pt) - y * Math.sin(pt) * 1;
  const k = 1480 / D;
  return [960 + X * k, 705 - Y2 * k, k / 82];
}
const SHADE = [0, 1, 2, 3, 4, 5, 6, 7].map(i => (i < 3 ? mix('#ffffff', '#4fc1ff', i / 3) : mix('#4fc1ff', '#17486a', (i - 3) / 4.5)));
const ORDER_BY_SHADE = SHADE.map((_, s) => Array.from({ length: G_N }, (_, i) => i).filter(i => Math.min(7, Math.floor(GZ[i] * 8)) === s));
function sDrop(t) {
  bg(PAL.stage);
  for (let s = 7; s >= 0; s--) {
    for (const i of ORDER_BY_SHADE[s]) {
      const p = project((i % GX) / (GX - 1), Math.floor(i / GX) / (GY - 1), GZ[i], t);
      const u = t < T.drop + 1.2 ? eOE(prog(t, T.drop - LEAD + 0.07 * hash(i, 41), 0.75)) : 1;
      push(lerp(960, p[0], u), lerp(540, p[1], u), 3.5 * p[2] * lerp(1.7, 1, u));
    }
    flush(ctx, SHADE[s]);
  }
  // training: a point walks downhill
  const P = ML.path, f = eIOS(prog(t, sb(147), sb(151.3) - sb(147))) * (P.length - 1), on = prog(t, sb(146.75), 0.25);
  if (on > 0) {
    const pt = k => { const a = P[Math.floor(k)], b = P[Math.min(P.length - 1, Math.floor(k) + 1)], w = k % 1; return project(lerp(a[0], b[0], w), lerp(a[1], b[1], w), lerp(a[2], b[2], w) + 0.025, t); };
    ctx.strokeStyle = WARM; ctx.lineWidth = 8; ctx.lineJoin = ctx.lineCap = 'round';
    ctx.beginPath(); for (let k = 0; k < f; k++) { const q = pt(k); ctx[k ? 'lineTo' : 'moveTo'](q[0], q[1]); } const q = pt(f); ctx.lineTo(q[0], q[1]); ctx.stroke();
    ctx.fillStyle = WARM; ctx.beginPath(); ctx.arc(q[0], q[1], 22 * eOC(on), 0, TAU); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(q[0], q[1], 10 * eOC(on), 0, TAU); ctx.fill();
  }
  title(t, 'Deep learning.', 960, 190, 168, T.drop, sb(147.75), 'center');
  title(t, 'Every step, a little less wrong.', 960, 165, 100, sb(147.75), T.see, 'center');
}
// even steps along the walk, however slowly the training itself crept at the end
{
  const P = ML.path, d = [0];
  for (let i = 1; i < P.length; i++) d.push(d[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
  ML.path = Array.from({ length: 120 }, (_, q) => { const x = (q / 119) * d[d.length - 1]; let i = 1; while (i < d.length - 1 && d[i] < x) i++; const u = (x - d[i - 1]) / (d[i] - d[i - 1] || 1); return P[i].map((v, c) => lerp(P[i - 1][c], v, clamp(u))); });
}
cue('drop', T.drop);

// ---------------------------------------------------------------- 6: it learns to see
const IMG8 = i => { const a = new Array(64); for (let k = 0; k < 64; k++) a[k] = parseInt(ML.digits.img[i * 64 + k], 17) / 16; return a; };
const LABEL = i => +ML.digits.y[i];
const PICK = [13, 8, 5, 7].map((i, k) => [152, 153, 154, 154.75][k]).map((b, k) => [sb(b), [3, 8, 5, 7][k]]).map(([x, d], k) => [x, [...ML.digits.y].findIndex((c, i) => +c === d && i > 20 + k)]);
const COLS = 60, ROWS = 30, PITCH = 1000, HOME = [29, 14];      // the big digit sits in the middle of the wall
const slot = new Array(M);                                       // digit -> place on the wall
{ const last = PICK[3][1], place = HOME[1] * COLS + HOME[0]; for (let i = 0; i < M; i++) slot[i] = i === last ? place : i === place ? last : i; }
const wallPos = i => [((slot[i] % COLS) - HOME[0]) * PITCH, (Math.floor(slot[i] / COLS) - HOME[1]) * PITCH];
const DIG = { x: 560, y: 560, pitch: 106 };
let SPRITE = [];
function makeSprites() {
  for (let i = 0; i < M; i++) {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.beginPath();
    IMG8(i).forEach((v, k) => { if (v > 0.05) { const x = (k % 8) * 8 + 4, y = Math.floor(k / 8) * 8 + 4, r = 4.4 * Math.sqrt(v); g.moveTo(x + r, y); g.arc(x, y, r, 0, TAU); } });
    g.fill(); SPRITE.push(c);
  }
}
const T_WALL = sb(155.5), T_DOT = sb(158), T_MAP = sb(158.5);
const wallEnd = { x: (COLS / 2 - 0.5 - HOME[0]) * PITCH, y: (ROWS / 2 - 0.5 - HOME[1]) * PITCH, s: 1920 / (COLS * PITCH), r: 0 };
const wallCam = t => zoomTo({ x: CX - DIG.x, y: CY - DIG.y, s: 1, r: 0 }, wallEnd, aeIO(prog(t, T_WALL - 0.1, sb(157.9) - T_WALL)));
const mapPos = i => [1215 + ML.digits.t[i * 2] * 590, 545 + ML.digits.t[i * 2 + 1] * 465];
const CENTRE = COLORS.map((_, d) => {
  const p = []; for (let i = 0; i < M; i++) if (LABEL(i) === d) p.push(mapPos(i));
  const med = k => p.map(q => q[k]).sort((a, b) => a - b)[p.length >> 1];
  return [med(0), med(1)];
});
function sSee(t) {
  bg(PAL.stage);
  if (t < T_DOT + 0.3) {
    const c = wallCam(t);
    setCam(ctx, c);
    let k = 0; PICK.forEach(([x], i) => { if (t >= x - LEAD) k = i; });
    const now = IMG8(PICK[k][1]), was = k ? IMG8(PICK[k - 1][1]) : null, u = aeOut(prog(t, PICK[k][0] - LEAD, 0.26));
    const grow = eIOS(prog(t, T_WALL - 0.1, 0.4));
    const dot = (x, y, v, q = 1) => push(x, y, q * 55 * Math.sqrt(Math.max(0, v)));
    if (c.s > 0.16) {
      for (let j = 0; j < 64; j++) {
        const x = ((j % 8) - 3.5) * DIG.pitch, y = (Math.floor(j / 8) - 3.5) * DIG.pitch;
        dot(x, y, was ? lerp(was[j], now[j], u) : now[j] * prog(t, T.see + 0.12, 0.2));
      }
      if (t > T_WALL - 0.1) for (let i = 0; i < M; i++) {
        if (i === PICK[3][1]) continue;
        const w = wallPos(i), sx = CX + (w[0] - c.x) * c.s, sy = CY + (w[1] - c.y) * c.s, e = 520 * c.s;
        if (sx < -e || sx > W + e || sy < -e || sy > H + e) continue;
        IMG8(i).forEach((v, j) => dot(w[0] + ((j % 8) - 3.5) * DIG.pitch, w[1] + (Math.floor(j / 8) - 3.5) * DIG.pitch, v, grow));
      }
      flush(ctx, '#f4f4f4');
    } else {
      ctx.globalAlpha = 1 - prog(t, T_DOT - 0.05, 0.25);
      for (let i = 0; i < M; i++) { const w = wallPos(i); ctx.drawImage(SPRITE[i], w[0] - 424, w[1] - 424, 848, 848); }
      ctx.globalAlpha = 1;
    }
    screen();
    // the landscape pours into the first digit
    const f = aeOut(prog(t, T.see - LEAD, 0.34));
    if (f < 1) {
      for (let i = 0; i < G_N; i += 3) {
        const p = project((i % GX) / (GX - 1), Math.floor(i / GX) / (GY - 1), GZ[i], T.see), j = i % 64, v = now[j];
        const x = DIG.x + ((j % 8) - 3.5) * DIG.pitch, y = DIG.y + (Math.floor(j / 8) - 3.5) * DIG.pitch;
        if (v > 0.1) push(lerp(p[0], x, f), lerp(p[1], y, f), lerp(3.5, 16 * v, f));
      }
      ctx.globalAlpha = 1 - f * f; flush(ctx, '#bfe6ff'); ctx.globalAlpha = 1;
    }
  }
  if (t > T_DOT - 0.05) {
    const c = wallCam(T_DOT), z = 1 + 0.012 * (t - T_DOT), by = COLORS.map(() => []);
    const born = eOC(prog(t, T_DOT - 0.05, 0.25));
    for (let i = 0; i < M; i++) by[LABEL(i)].push(i);
    screen();
    by.forEach((list, d) => {
      let uu = 0;
      for (const i of list) {
        const a = toScreen(c, wallPos(i)), b = mapPos(i), u = aeIO(prog(t, T_MAP - LEAD + 0.45 * hash(i, 51), 0.85));
        uu += u;
        const x = lerp(a[0], b[0], u), y = lerp(a[1], b[1], u);
        push(CX + (x - CX) * z, CY + (y - CY) * z, born * lerp(5, 6.6, u));
      }
      flush(ctx, mix('#f4f4f4', COLORS[d], clamp((uu / list.length) * 1.3 - 0.3)));
    });
    CENTRE.forEach((p, d) => {
      const u = land(prog(t, sb(160.5) + d * 0.04, 0.4));
      if (u <= 0) return;
      const x = CX + (p[0] - CX) * z, y = CY + (p[1] - CY) * z, s = 74;
      ctx.globalAlpha = clamp(u * 1.5);
      ctx.lineJoin = 'round'; ctx.lineWidth = 16; ctx.strokeStyle = PAL.stage; ctx.font = F.display(s, 600); ctx.letterSpacing = '0px'; ctx.textAlign = 'center';
      ctx.strokeText(String(d), x, y + 26 + 18 * (1 - u));
      txt(ctx, String(d), x, y + 26 + 18 * (1 - u), F.display(s, 600), '#ffffff', { align: 'center' });
      ctx.globalAlpha = 1;
    });
  }
  title(t, 'Teach it', 1120, 520, 128, sb(152.25), sb(155.45)); title(t, 'to see.', 1120, 660, 128, sb(152.5), sb(155.45));
  title(t, 'Nobody told it', 90, 500, 78, sb(160), T.train + 9); title(t, 'which is which.', 90, 592, 78, sb(160.25), T.train + 9);
}
PICK.forEach(([x], i) => cue('roll', x, { i })); cue('air', T_WALL); cue('gather', T_MAP);

// ---------------------------------------------------------------- the Merphos window, any screen, any framing
const UI = {};
async function loadUI() {
  const names = ['trained', 'error', 'thinking'];
  for (let i = 0; i <= 48; i++) names.push(`type${String(i).padStart(2, '0')}`);
  for (let i = 0; i <= 40; i++) names.push(`reply${String(i).padStart(2, '0')}`);
  await Promise.all(names.map(async n => { UI[n] = await loadImage(`assets/ui/${n}.jpg`); }));
  makeSprites();
}
function windowAt(cam, draw) {
  bg(PAL.stage);
  setCam(ctx, cam);
  const top = -WIN.bar, r = 11;
  ctx.save();
  ctx.beginPath(); ctx.roundRect(0, top, WIN.w, WIN.h + WIN.bar, r); ctx.clip();
  ctx.fillStyle = PAL.page; ctx.fillRect(0, top, WIN.w, WIN.h + WIN.bar);
  draw();
  ctx.fillStyle = '#2b2b2c'; ctx.fillRect(0, top, WIN.w, WIN.bar);
  ['#ff5f57', '#febc2e', '#28c840'].forEach((k, i) => { ctx.fillStyle = k; ctx.beginPath(); ctx.arc(19 + i * 20, top + 15, 6, 0, TAU); ctx.fill(); });
  txt(ctx, 'Merphos', WIN.w / 2, top + 20, '600 13px system-ui', '#c8c8c8', { align: 'center' });
  ctx.restore();
  ctx.strokeStyle = '#4a4a4c'; ctx.lineWidth = 1; ctx.beginPath(); ctx.roundRect(0.5, top + 0.5, WIN.w - 1, WIN.h + WIN.bar - 1, r); ctx.stroke();
}
const shot = im => ctx.drawImage(im, 0, 0, WIN.w, WIN.h);

// ---------------------------------------------------------------- 7: the same thing, in Merphos
const TYPE_END = sb(167.5), T_RUN = sb(168), SCROLL = 122, PLOT = { x: 80, y: 197.69, w: 572, h: 351.5 };
function sTrain(t) {
  const k = Math.min(48, Math.floor(prog(t, T.train - LEAD, TYPE_END - T.train) * 48));
  const cam = drift({ x: 500, y: lerp(248, 276, aeIO(prog(t, T_RUN - LEAD, 0.4))), s: 1.93, r: 0 }, t, T.train, { s: 0.011 });
  windowAt(cam, () => {
    const u = aeIO(prog(t, T_RUN - LEAD, 0.4));
    if (u <= 0) return shot(UI['type' + String(k).padStart(2, '0')]);
    if (u < 1) {
      ctx.save(); ctx.beginPath(); ctx.rect(0, 36, WIN.w, WIN.h); ctx.clip(); ctx.translate(0, -SCROLL * u); shot(UI.type48); ctx.restore();
      ctx.save(); ctx.beginPath(); ctx.rect(0, 0, WIN.w, 36); ctx.clip(); shot(UI.type48); ctx.restore();
      return;
    }
    shot(UI.trained);
    const w = lerp(0, PLOT.w, dolly(prog(t, T_RUN + 0.4, sb(171.6) - T_RUN - 0.4)));
    ctx.fillStyle = PAL.page; ctx.fillRect(PLOT.x + w, PLOT.y - 4, PLOT.w - w + 6, PLOT.h + 8);
  });
  screen();
  title(t, 'PyTorch,', 1310, 790, 84, sb(165), T.claude + 9); title(t, 'already loaded.', 1310, 884, 84, sb(165.5), T.claude + 9);
}
for (let i = 0; i < 24; i++) cue('key', T.train + (i / 24) * (TYPE_END - T.train), { pan: -0.2 + 0.4 * hash(i, 61) });
cue('tick', T_RUN);

// ---------------------------------------------------------------- 8: and AI next to it
const T_ASK = sb(174), REPLY0 = sb(175), REPLY1 = sb(179.4), ASK = { x: 117, y: 123.5 };
function sClaude(t) {
  const near = { x: 368, y: 180, s: 2.6, r: 0 }, wide = { x: 535, y: 256, s: 1.88, r: 0 };
  const c0 = zoomTo(near, wide, aeIO(prog(t, T_ASK - LEAD, 0.6))), cam = { ...c0, s: c0.s * (1 + 0.010 * (t - T.claude)) };
  windowAt(cam, () => {
    if (t < T_ASK) return shot(UI.error);
    const open = aeOut(prog(t, T_ASK - LEAD, 0.4));                // the panel slides in
    const im = t < REPLY0 ? UI.thinking : UI['reply' + String(Math.min(40, Math.floor(prog(t, REPLY0, REPLY1 - REPLY0) * 40))).padStart(2, '0')];
    if (open >= 1) return shot(im);
    shot(UI.error);
    const x = 610 + 430 * (1 - open);
    ctx.save(); ctx.beginPath(); ctx.rect(x, 36, WIN.w, WIN.h); ctx.clip(); ctx.translate(430 * (1 - open), 0); shot(im); ctx.restore();
  });
  // the pointer goes to Ask Claude and clicks
  const u = aeIO(prog(t, sb(172.75), sb(173.85) - sb(172.75))), out = prog(t, T_ASK + 0.15, 0.2);
  if (out < 1 && t > sb(172.5)) {
    const press = 1 - 0.16 * Math.sin(Math.PI * prog(t, T_ASK - 0.07, 0.16));
    ctx.save();
    ctx.globalAlpha = prog(t, sb(172.5), 0.15) * (1 - out);
    ctx.translate(lerp(470, ASK.x, u), lerp(300, ASK.y, u)); ctx.scale(0.95 * press, 0.95 * press);
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, 17); ctx.lineTo(4, 13.4); ctx.lineTo(6.7, 19.6); ctx.lineTo(9.3, 18.5); ctx.lineTo(6.7, 12.5); ctx.lineTo(12, 12.2); ctx.closePath();
    ctx.fillStyle = '#111'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.fill(); ctx.stroke();
    ctx.restore();
  }
  screen();
  title(t, 'Stuck? Ask Claude.', 120, 800, 124, sb(172.25), sb(174.2));
  title(t, 'AI that reads your code', 110, 720, 66, sb(175), T.libs + 9); title(t, 'and explains the fix.', 110, 800, 66, sb(175.5), T.libs + 9);
}
cue('cut', T.claude); cue('click', T_ASK); cue('air', T_ASK + 0.1);

// ---------------------------------------------------------------- 9: what is inside
const LIBS = ['NumPy', 'pandas', 'Matplotlib', 'seaborn', 'SciPy', 'statsmodels', 'scikit-learn', 'PyTorch'];
function sLibs(t) {
  bg(PAL.stage);
  const z = 1 + 0.01 * (t - T.libs);
  setCam(ctx, { x: 960, y: 540, s: z, r: 0 });
  const size = 310, f = F.display(size, 600), tr = -size * 0.035, x = 130, y = 640;
  const k = Math.min(7, Math.floor((t - T.libs + LEAD) / B + 1e-6)), u = aeOut(prog(t, T.libs + k * B - LEAD, 0.26));
  txt(ctx, 'Already inside', x + 10, 330, F.display(62, 500), PAL.muted);
  ctx.save();
  ctx.beginPath(); ctx.rect(0, y - size * 0.86, W, size * 1.14); ctx.clip();
  if (k) txt(ctx, LIBS[k - 1], x, y - size * 1.15 * u, f, PAL.dot, { spacing: tr });
  txt(ctx, LIBS[k], x, y + (k ? size * 1.15 * (1 - u) : 0), f, PAL.dot, { spacing: tr });
  ctx.restore();
  let cx = x + 10;
  LIBS.forEach((s, i) => {
    const g = F.display(35, 500), v = land(prog(t, T.libs + i * B - LEAD, 0.35));
    ctx.globalAlpha = v;
    txt(ctx, s, cx, 800 + 14 * (1 - v), g, i === k ? PAL.ink : PAL.muted);
    cx += tw(s, g) + 47;
  });
  ctx.globalAlpha = 1;
}
LIBS.forEach((_, i) => cue('roll', T.libs + i * B, { i }));

// ---------------------------------------------------------------- 10: the whole story in eight beats, then the mark
// the Merphos logo: the same dots as packaging/make_icon.py
const LOGO = [
  'ooooo                   ooooo',
  ' ooooo                 ooooo',
  '  ooooo               ooooo',
  '   ooooo             ooooo',
  '    ooooo           ooooo',
  'o    ooooo         ooooo    o',
  'oo    ooooo       ooooo    oo',
  'ooo    ooooo     ooooo    ooo',
  'oooo    ooooo   ooooo    oooo',
  'ooooo    ooooo ooooo    ooooo',
  'oooooo    ooooooooo    oooooo',
  'ooooooo    ooooooo    ooooooo',
  'oooooo      ooooo      oooooo',
  'ooooo        ooo        ooooo',
  'oooo          o          oooo',
  'ooo                       ooo',
  'oo                         oo',
  'o                           o',
];
const LOGO_S = 1.3, LOGO_AT = [960, 385];
const LOGO_PTS = LOGO.flatMap((row, y) => [...row].flatMap((c, x) => (c === 'o' ? [[LOGO_AT[0] + (x - 14) * 17.1 * LOGO_S, LOGO_AT[1] + (y - 8.5) * 16.12 * LOGO_S]] : [])));
const lift80 = p => [960 + (p[0] - 960) * 0.82, 450 + (p[1] - 540) * 0.82];
const byX = a => a.map((p, i) => [p, i]).sort((p, q) => p[0][0] - q[0][0]).map(p => p[0]);
const form = (a, r) => { const s = byX(a); return Array.from({ length: M }, (_, i) => { const p = s[Math.floor((i * s.length) / M)]; return [p[0], p[1], p[2] || r]; }); };
const seven = IMG8(PICK[0][1]), bigDigit = seven.map((v, j) => [960 + ((j % 8) - 3.5) * 98, 450 + (Math.floor(j / 8) - 3.5) * 98, 50 * Math.sqrt(v)]).filter(p => p[2] > 11);
const netPts = FLAT.flatMap(({ p }) => Array.from({ length: 19 }, (_, q) => { const r = q ? (q < 7 ? 10 : 20) : 0, a = (q * TAU) / (q < 7 ? 6 : 12); return [960 + (p[0] - 995) * 0.85 + r * Math.cos(a), 440 + (p[1] - 600) * 0.85 + r * Math.sin(a)]; }));
const surfPts = Array.from({ length: M }, (_, i) => Math.floor((i * G_N) / M)).map(i => { const p = project((i % GX) / (GX - 1), Math.floor(i / GX) / (GY - 1), GZ[i], T.drop + 2); return [960 + (p[0] - 960) * 0.8, 440 + (p[1] - 660) * 0.72]; });
const FORMS = [form(scatter.map(lift80), 8), form(hist.map(lift80), 9), form(years.map(lift80), 8), form(netPts, 5), form(bigDigit, 15), form(surfPts, 5.5), form(Array.from({ length: M }, (_, i) => [mapPos(i)[0] - 255, (mapPos(i)[1] - 540) * 0.84 + 440]), 6), form(surfPts.map(p => [960 + (p[0] - 960) * 0.02, 385 + (p[1] - 450) * 0.02]), 5)];
const MARK = form(LOGO_PTS, 6 * LOGO_S);
function dotsAt(t, i) {
  const k = clamp(Math.floor((t - T.recap + LEAD) / B + 1e-6), 0, 7), d = 0.34, t0 = T.recap + k * B - LEAD + 0.07 * hash(i, 71);
  const b = FORMS[k][i], a = k ? FORMS[k - 1][i] : [960, 450, 5], u = (k === 7 ? eIC(prog(t, t0, 0.42)) : aeOut(prog(t, t0, d)));
  return [lerp(a[0], b[0], u), lerp(a[1], b[1], u), lerp(a[2], b[2], u)];
}
function sRecap(t) {
  bg(PAL.stage);
  const z = 1 + 0.02 * ((t - T.recap) % B);
  setCam(ctx, { x: 960, y: 540, s: z, r: 0 });
  for (let i = 0; i < M; i++) { const p = dotsAt(t, i); push(p[0], p[1], p[2]); }
  flush(ctx, PAL.dot);
  screen();
  title(t, 'From one dot', 960, 1000, 100, T.recap, sb(191.9), 'center');
  title(t, 'to deep learning.', 960, 1000, 100, sb(192), T.end, 'center');
}
for (let k = 0; k < 8; k++) cue('snap', T.recap + k * B, { i: k });
function sEnd(t) {
  bg(PAL.stage);
  const hold = prog(t, T.end, END - T.end);
  setCam(ctx, { x: 960, y: 540, s: 1 + 0.075 * hold, r: 0 });
  const white = prog(t, sb(196.6), 0.6);
  for (let i = 0; i < M; i++) {
    const a = dotsAt(T.end - LEAD, i), b = MARK[i], u = eOE(prog(t, T.end - LEAD + 0.14 * hash(i, 81), 0.9));
    push(lerp(a[0], b[0], u), lerp(a[1], b[1], u), lerp(a[2], b[2], u));
  }
  flush(ctx, mix(PAL.dot, '#ffffff', white));
  title(t, 'Merphos', 960, 740, 150, sb(198.5), END + 9, 'center');
  title(t, 'Machine learning, minus the noise.', 960, 850, 56, sb(200.5), END + 9, 'center');
}
cue('land', T.end); cue('tick', sb(198.5)); cue('tick', sb(200.5));

// ----------------------------------------------------------------
const SHOTS = [[0, sCharts], [T_HIT, sApp], [T.learn, sLearn], [T.net, sNet], [T.drop, sDrop], [T.see, sSee], [T.train, sTrain], [T.claude, sClaude], [T.libs, sLibs], [T.recap, sRecap], [T.end, sEnd]];
window.CUTS = [0, T_AX, T_H, T_H + B / 2, T_Y, T_Y + B / 2, T_HIT, T_OUT, sb(122.75), ...Object.values(T), ...LINE_AT, ...SIGNAL.map(sb), T.net + 0.5, ...PICK.map(p => p[0]), T_WALL, T_DOT, T_MAP, sb(160.5), T_RUN, T_ASK, ...LIBS.map((_, i) => T.libs + i * B), ...LIBS.map((_, i) => T.recap + i * B), sb(198.5)];
const near = (t, a, d) => t >= a - 0.02 && t < a + d;
installFrame((tt, pick) => { let f = sCharts; for (const [a, s] of SHOTS) if (pick >= a - 1e-6) f = s; f(tt); }, t =>
  near(t, T_HIT, 0.25) || near(t, T.learn, 0.25) || near(t, T.drop, 0.2) || near(t, T.see, 0.25) ? 16
    : near(t, T.train, T.recap - T.train) ? 4 : t > 6.2 ? 8 : 6);
