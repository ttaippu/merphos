const FORMATS = { horizontal: [1920, 1080], vertical: [1080, 1920], square: [1080, 1080], portrait: [1080, 1350] };
const FORMAT = new URLSearchParams(location.search).get('format') || CONFIG.video.format;
const [W, H] = FORMATS[FORMAT] || FORMATS.horizontal;
const CX = W / 2, CY = H / 2, U = Math.min(W, H) / 1080, VERT = H > W, TAU = Math.PI * 2;
const FPS = CONFIG.video.fps, END = CONFIG.video.end;
const BPM = CONFIG.song.bpm, B = 60 / BPM, EVENT = CONFIG.song.event;
const LEAD = 1 / FPS;
const PAL = CONFIG.brand.palette;
const bt = k => EVENT + k * B;
const beatOf = t => (t - EVENT) / B;

const cv = document.getElementById('cv');
cv.width = W;
cv.height = H;
const ctx = cv.getContext('2d');
window.SIZE = [W, H];
window.END = END;
window.FPS = FPS;
window.EVENT = EVENT;

const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
const lerp = (a, b, u) => a + (b - a) * u;
const prog = (t, a, d) => (d <= 0 ? (t >= a ? 1 : 0) : clamp((t - a) / d));
const eOC = u => 1 - Math.pow(1 - u, 3);
const eOQ = u => 1 - Math.pow(1 - u, 4);
const eIC = u => u * u * u;
const eIOS = u => 0.5 - 0.5 * Math.cos(Math.PI * u);
const eOE = u => (u >= 1 ? 1 : 1 - Math.pow(2, -10 * u));
function cubicBezier(x1, y1, x2, y2) {
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
  const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  const sx = s => ((ax * s + bx) * s + cx) * s;
  const sy = s => ((ay * s + by) * s + cy) * s;
  return u => {
    if (u <= 0) return 0;
    if (u >= 1) return 1;
    let lo = 0, hi = 1, s = u;
    for (let k = 0; k < 40; k++) {
      const v = sx(s);
      if (Math.abs(v - u) < 1e-6) break;
      if (v < u) lo = s;
      else hi = s;
      s = (lo + hi) / 2;
    }
    return sy(s);
  };
}
const aeIO = cubicBezier(0.7, 0, 0.2, 1);
const aeOut = cubicBezier(0.16, 1, 0.3, 1);
const land = cubicBezier(0.12, 0.9, 0.18, 1);
const lift = cubicBezier(0.6, 0, 0.9, 0.5);
const dolly = cubicBezier(0.33, 0, 0.67, 1);
function hash(a, b) {
  let h = Math.imul((a * 374761393 + b * 668265263) | 0, 1274126177);
  h = (h ^ (h >>> 13)) >>> 0;
  h = Math.imul(h, 1103515245) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  return (h % 100000) / 100000;
}
function typeN(t, t0, step, n) {
  if (t < t0) return 0;
  return Math.min(n, Math.floor((t - t0) / step) + 1);
}
function blink(t, per) {
  return Math.floor(t / per) % 2 === 0;
}
function onBeat(list, t) {
  let i = -1;
  for (let k = 0; k < list.length; k++) if (t >= list[k][0] - LEAD) i = k;
  return i;
}

const FONTS = CONFIG.brand.fonts;
const font = (role, size, weight) => `${weight || 400} ${size}px "${FONTS[role].family}"`;
const F = {
  display: (s, w = 600) => font('display', s, w),
  mono: (s, w = 400) => font('mono', s, w),
};
async function loadFonts() {
  for (const role of Object.values(FONTS)) {
    for (const [url, weight, style] of role.files) {
      const f = new FontFace(role.family, `url(${url})`, { weight, style: style || 'normal' });
      await f.load();
      document.fonts.add(f);
    }
  }
  return [...document.fonts].filter(f => f.status === 'loaded').map(f => `${f.family} ${f.weight}`);
}
const MEAS = document.createElement('canvas').getContext('2d');
function tw(str, f, spacing = 0) {
  MEAS.font = f;
  MEAS.letterSpacing = `${spacing}px`;
  return MEAS.measureText(str).width;
}
function txt(g, str, x, y, f, color, o = {}) {
  g.font = f;
  g.letterSpacing = `${o.spacing || 0}px`;
  g.textAlign = o.align || 'left';
  g.textBaseline = 'alphabetic';
  g.fillStyle = color;
  g.fillText(str, x, y);
}
function bg(color) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, W, H);
}

function loadImage(url) {
  return new Promise((res, rej) => {
    const im = new Image();
    im.onload = () => res(im);
    im.onerror = () => rej(new Error('image ' + url));
    im.src = url;
  });
}
function tinted(im, color, w, h) {
  const c = document.createElement('canvas');
  c.width = Math.ceil(w);
  c.height = Math.ceil(h);
  const g = c.getContext('2d');
  g.drawImage(im, 0, 0, c.width, c.height);
  g.globalCompositeOperation = 'source-in';
  g.fillStyle = color;
  g.fillRect(0, 0, c.width, c.height);
  return c;
}

function setCam(g, c) {
  const a = c.s * Math.cos(c.r || 0), b = c.s * Math.sin(c.r || 0);
  g.setTransform(a, b, -b, a, CX - a * c.x + b * c.y, CY - b * c.x - a * c.y);
}
function zoomTo(p, c, u) {
  const s = Math.exp(lerp(Math.log(p.s), Math.log(c.s), u));
  return { x: c.x - ((c.x - p.x) * p.s * (1 - u)) / s, y: c.y - ((c.y - p.y) * p.s * (1 - u)) / s, s, r: lerp(p.r || 0, c.r || 0, u) };
}
function camAt(keys, t) {
  let c = { r: 0, ...keys[0] };
  for (let i = 1; i < keys.length; i++) {
    const k = keys[i];
    if (t < k.t) break;
    c = zoomTo(c, { r: 0, ...k }, (k.ease || aeOut)(prog(t, k.t, k.d ?? 0.3)));
  }
  return c;
}
function drift(c, t, t0, o) {
  const d = Math.max(0, t - t0);
  return { ...c, x: c.x + (o.x || 0) * d, y: c.y + (o.y || 0) * d, s: c.s * (1 + (o.s || 0) * d), r: (c.r || 0) + (o.r || 0) * d };
}
function punch(t, amount = 0.03, decay = 12) {
  const k = Math.floor(beatOf(t) + 1e-9);
  const dt = t - bt(k);
  return dt < 0 ? 1 : 1 + amount * Math.exp(-dt * decay);
}

let BUF = [];
function push(x, y, r) {
  if (r > 0.04) BUF.push(x, y, r);
}
function flush(g, color) {
  g.fillStyle = color;
  g.beginPath();
  for (let k = 0; k < BUF.length; k += 3) {
    const x = BUF[k], y = BUF[k + 1], r = BUF[k + 2];
    g.moveTo(x + r, y);
    g.arc(x, y, r, 0, TAU);
  }
  g.fill();
  BUF = [];
}
function renderText(text, f, px) {
  const pad = Math.ceil(px * 0.3);
  const w = Math.ceil(tw(text, f) + pad * 2), h = Math.ceil(px * 1.5 + pad * 2);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true });
  const base = Math.round(pad + px * 1.1);
  txt(g, text, pad, base, f, '#fff');
  return { c, g, w, h, pad, base };
}
function sampleCanvas(T, step, mode = 'half', thr = 0.34) {
  const d = T.g.getImageData(0, 0, T.w, T.h).data, pts = [], q = step / 4;
  for (let y = step / 2; y < T.h; y += step) {
    for (let x = step / 2; x < T.w; x += step) {
      let s = 0;
      for (let a = 0; a < 4; a++) {
        for (let b = 0; b < 4; b++) {
          const ix = Math.floor(x - step / 2 + q * (b + 0.5)), iy = Math.floor(y - step / 2 + q * (a + 0.5));
          if (ix >= 0 && iy >= 0 && ix < T.w && iy < T.h) s += d[(iy * T.w + ix) * 4 + 3];
        }
      }
      const cov = s / (16 * 255);
      if (mode === 'matrix') {
        if (cov > thr) pts.push({ x: x - T.pad, y: y - T.base, r: step * 0.42 });
      } else if (cov > 0.05) pts.push({ x: x - T.pad, y: y - T.base, r: Math.min(step * 0.6 * Math.sqrt(cov), step * 0.6) });
    }
  }
  return pts;
}
function pairPoints(A, Bp) {
  const key = p => p.y * 1000 + p.x;
  const a = [...A].sort((p, q) => key(p) - key(q)), b = [...Bp].sort((p, q) => key(p) - key(q));
  const n = Math.max(a.length, b.length);
  const out = [];
  for (let i = 0; i < n; i++) {
    const pa = a[Math.floor((i * a.length) / n)], pb = b[Math.floor((i * b.length) / n)];
    out.push([pa, pb]);
  }
  return out;
}

const CUES = [];
function cue(kind, t, extra) {
  CUES.push({ kind, t: Math.round(t * 1e5) / 1e5, ...(extra || {}) });
}
window.timeline = () => ({ bpm: BPM, event: EVENT, end: END, size: [W, H], cues: CUES.slice().sort((a, b) => a.t - b.t) });

const SHUTTER = 0.4 / 60;
const ACC = document.createElement('canvas');
ACC.width = W;
ACC.height = H;
const actx = ACC.getContext('2d');
function installFrame(drawAt, subsAt) {
  window.frame = async t => {
    const n = subsAt ? subsAt(t) : 6;
    const pick = t + SHUTTER / 2;
    for (let i = 0; i < n; i++) {
      const tt = t + (n > 1 ? (i / n) * SHUTTER : 0);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      ctx.filter = 'none';
      drawAt(tt, pick);
      actx.globalAlpha = 1 / (i + 1);
      actx.drawImage(cv, 0, 0);
    }
    actx.globalAlpha = 1;
    return ACC.toDataURL('image/png');
  };
}
