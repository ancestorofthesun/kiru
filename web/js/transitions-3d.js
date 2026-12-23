/* ================= 3D / shape / motion-graphic transitions: ONE compositor for Beat Sync and the Timeline (app.py: tr3_graph, same numbers) */
const TR3 = { cube: ['3D Cube', '\u25e7', 'the two shots are sides of a turning box'], flip: ['3D Flip', '\u21c4', 'the picture flips over like a card'],
  squeeze: ['Squeeze', '\u21e5', 'the old shot is squeezed away to a line'], radial: ['Radial Wipe', '\u25d4', 'a clock hand sweeps the next shot in'],
  star: ['Star Wipe', '\u2605', 'the next shot opens through a growing star'], diamond: ['Diamond Wipe', '\u25c6', 'the next shot opens through a growing diamond'],
  mgspark: ['Sparkle Burst', '\u2728', 'sparkles burst out from the centre over the cut'], mgstar: ['Star Wipe (giant star)', '\u2b50', 'a giant star grows, covers the screen, and shrinks away on the next shot'],
  mgleak: ['Light Leak', '\u2600', 'a warm glow sweeps across while the shots dissolve'],
  mslam: ['Panel Slam', '\u2b07', 'the next shot drops in from the top and lands hard'], mlines: ['Speed Lines', '\u2733', 'a burst of white action lines flashes over the cut'],
  mimpact: ['Impact Frame', '\u25d1', 'two frames of black / white negative, then two in hard black / white'],
  xpin: ['Pinwheel', '\u2738', 'six blades sweep round and bring the next shot in'], xblinds: ['Blinds', '\u2630', 'horizontal slats open on the next shot'],
  xslices: ['Diagonal slices', '\u2215', 'diagonal bands slide across, one after another'], xmosaic: ['Mosaic dissolve', '\u25a6', 'the next shot appears block by block'],
  xtorn: ['Torn wipe', '\u2307', 'a ragged, glitchy edge wipes up from the bottom'], xink: ['Ink blot', '\u25cf', 'white ink blots spread over the shot, then the next one shows through them'],
  xsplit: ['Split open', '\u21d5', 'the old shot splits: the top half flies up, the bottom half down'], xbox: ['Card zoom', '\u25a3', 'the next shot arrives as a small white-edged card and grows to fill the frame'],
  xred: ['Colour flash', '\u25a0', 'a flat flash of colour on the beat (pick the colour)'], xneg: ['Negative flash', '\u25d1', 'negative frames around the cut with a white frame on the beat'],
  xhalf: ['Halftone flash', '\u2237', 'white halftone dots grow over the cut and dissolve off the next shot'], xbloom: ['Bloom fade', '\u2600', 'fades through a white glow with rays from the top'],
  xrgb: ['RGB split', '\u2261', 'the colours tear apart sideways around the cut'], xliquid: ['Liquid glitch', '\u223f', 'the old shot melts sideways in waves, a white frame, then the next one'],
  xshatter: ['Glass shatter', '\u2736', 'a white flash, then the old shot breaks into glass shards that fly out over the next one'],
  xtwirl: ['Twirl', '\u058e', 'the picture twists into a whirlpool and the next one untwists out of it'],
  xswing: ['3D Swing', '\u21bb', 'the frame swings over around its middle line and the next one swings in'],
  xthru: ['Zoom through', '\u25ce', 'the camera flies forward into a window in the old shot that holds the next one'],
  xwin: ['Window / Shape wipe', '\u25a2', 'your own picture: the next shot shows through its hole and the camera flies through - or grows inside its shape (heart, circle, any PNG)'] };
for (const k of TRX) OVERLAP_X[k] = 1;
const MLINES_N = 72, mlFrac = v => v - Math.floor(v);
const TR3_MG = ['mgspark', 'mgstar', 'mgleak'], TR3_PERSP = 2.4, TR3_STAR_K = 0.5, TR3_SPARK = [[8, 0.55, 0.0, 0.030], [13, 0.85, 0.7, 0.022], [21, 1.15, 1.9, 0.016]];
const tr3Ease = q => { q = Math.max(0, Math.min(1, q)); return q < 0.5 ? 4 * q * q * q : 1 - 4 * Math.pow(1 - q, 3); };
/* Motion-graphic easing (Sparkle Burst, Star Wipe, Light Leak): 0 = even pace, 100 = slow start and end with a rush in the middle (app.py: tr3_q_expr) */
const tr3Q = (q, ez) => { const n = 1 + 4 * Math.max(0, Math.min(1, (ez || 0) / 100)); if (n < 1.001) return q; const k = Math.pow(2, n - 1); return q < 0.5 ? k * Math.pow(q, n) : 1 - k * Math.pow(1 - q, n); };
function tr3Faces(type, j, T, W, H) {
  const e = tr3Ease((j + 0.5) / T), w = W / 2, cx = W / 2, P = TR3_PERSP * W, out = [];
  if (type === 'cube') { const th = e * Math.PI / 2, c = Math.cos(th), s = Math.sin(th);
    out.push({ src: 'A', xl: cx - w * (c + s) * P / (P + 2 * w * s), xr: cx + w * (c - s), sl: P / (P + 2 * w * s), sr: 1, sh: 1 - j / (2 * T) });
    out.push({ src: 'B', xl: cx + w * (c - s), xr: cx + w * (c + s) * P / (P + 2 * w * c), sl: 1, sr: P / (P + 2 * w * c), sh: 1 - (T - 1 - j) / (2 * T) }); }
  else if (type === 'flip') { const first = e < 0.5, th = (first ? e : e - 1) * Math.PI, c = Math.cos(th), s = Math.sin(th);
    out.push({ src: first ? 'A' : 'B', xl: cx - w * c * P / (P + w * s), xr: cx + w * c * P / (P - w * s), sl: P / (P + w * s), sr: P / (P - w * s), sh: first ? 1 - j / T : 1 - (T - 1 - j) / T }); }
  else { out.push({ src: 'B', xl: 0, xr: W, sl: 1, sr: 1, sh: 1 }); out.push({ src: 'A', xl: cx - w * (1 - e), xr: cx + w * (1 - e), sl: 1, sr: 1, sh: 1 }); }
  return out.filter(f => f.xr - f.xl > 0.5);
}
function tr3Face(x, src, f, W, H) {            // one flat piece in perspective: thin upright strips (the same projection as FFmpeg's perspective filter)
  const sw = src.width, sh = src.height, cy = H / 2, span = f.xr - f.xl, dim = 1 - Math.max(0, Math.min(1, f.sh)), out = x;
  if (dim > 0.004) { const c = tr3Face.cv || (tr3Face.cv = document.createElement('canvas')); if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }      // turning away from the light: darker, not see-through
    x = c.getContext('2d'); x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = 'source-over'; x.clearRect(0, 0, W, H); }
  const done = () => { if (x !== out) { x.globalCompositeOperation = 'source-atop'; x.fillStyle = `rgba(0,0,0,${dim.toFixed(4)})`; x.fillRect(0, 0, W, H); out.drawImage(x.canvas, 0, 0); } };
  if (Math.abs(f.sl - 1) < 1e-6 && Math.abs(f.sr - 1) < 1e-6) { x.drawImage(src, 0, 0, sw, sh, f.xl, 0, span, H); done(); return; }
  const step = 2, x0 = Math.max(0, Math.floor(f.xl)), x1 = Math.min(W, Math.ceil(f.xr)), cl = v => Math.max(0, Math.min(1, v));
  for (let X = x0; X < x1; X += step) { const t0 = cl((X - f.xl) / span), t1 = cl((X + step - f.xl) / span), s0 = f.sl + (f.sr - f.sl) * t0, s1 = f.sl + (f.sr - f.sl) * t1;
    const u0 = f.sr * t0 / s0, u1 = f.sr * t1 / s1, hh = H * (s0 + s1) / 2; if (u1 - u0 <= 0) continue;
    x.drawImage(src, u0 * sw, 0, (u1 - u0) * sw, sh, X, cy - hh / 2, step, hh); }
  done();
}
function tr3StarPath(x, cx, cy, Ro) { x.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? Ro * TR3_STAR_K : Ro; x[i ? 'lineTo' : 'moveTo'](cx + r * Math.cos(a), cy + r * Math.sin(a)); } x.closePath(); }
const TR3L = new Map();
function tr3Layer(type, j, T, OW, OH, ez) {        // the glow of Sparkle Burst / Light Leak: computed small, pixel by pixel, with the formulas of the render
  const W = Math.max(2, (OW >> 3) * 2), H = Math.max(2, (OH >> 3) * 2), key = [type, j, T, W, H, ez || 0].join();
  let cv = TR3L.get(key); if (cv) return cv;
  cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d'), id = g.createImageData(W, H), d = id.data, q = tr3Q((j + 0.5) / T, ez);
  const gp = type === 'mlines' ? 1 : type === 'mgspark' ? 1.2 : 1.5, bp = type === 'mlines' ? 1 : type === 'mgspark' ? 1.9 : 3, PI = Math.PI;
  const mlP = Math.pow(1 - Math.abs(2 * q - 1), 0.7), mlH = Math.hypot(W / 2, H / 2), mlh = (i, a, b, c) => mlFrac(Math.sin(i * a + c) * b);
  const R2 = Math.hypot(W / 2, H / 2) * (1 - Math.pow(1 - q, 2)), I = Math.pow(Math.sin(PI * q), 0.8), F = 0.85 * Math.pow(1 - Math.abs(2 * q - 1), 2), lx = W * (-0.25 + 1.5 * q), ls = 0.82 * Math.sin(PI * q);
  for (let Y = 0, o = 0; Y < H; Y++) for (let X = 0; X < W; X++, o += 4) { let v;
    if (type === 'mgspark') { const r = Math.hypot(X - W / 2, Y - H / 2), th = Math.atan2(Y - H / 2, X - W / 2); let sum = 0;
      for (const [K, sp, ph, sg] of TR3_SPARK) { const dr = r - sp * R2, da = (((th + ph + PI / K + 2 * PI) % (2 * PI / K)) - PI / K) * r, e2 = (dr * dr + da * da) / (2 * sg * H * sg * H); if (e2 < 12) sum += Math.exp(-e2); }
      v = Math.min(1, I * sum + F * Math.exp(-r * r / (2 * 0.22 * H * 0.22 * H))); }
    else if (type === 'mlines') { const r = Math.hypot(X - W / 2, Y - H / 2), a = (Math.atan2(Y - H / 2, X - W / 2) + PI) / (2 * PI) * MLINES_N, i = Math.floor(a) + 7 * j, u = a - Math.floor(a);
      const r0 = mlH * (0.18 + 0.5 * mlh(i, 39.425, 24634.6345, 3)) * (1 - 0.6 * mlP);
      v = mlP * (mlh(i, 12.9898, 43758.5453, 1) > 0.45 ? 1 : 0) * (Math.abs(u - 0.5) < 0.5 * (0.25 + 0.5 * mlh(i, 78.233, 12345.678, 2)) ? 1 : 0) * Math.max(0, Math.min(1, (r - r0) / (0.08 * mlH))); }
    else v = Math.min(1, ls * Math.exp(-((X - lx) * (X - lx) / (2 * 0.0676 * W * W) + (Y - 0.42 * H) * (Y - 0.42 * H) / (2 * 0.5625 * H * H))));
    v = Math.floor(v * 255) / 255; d[o] = v * 255; d[o + 1] = 255 * Math.pow(v, gp); d[o + 2] = 255 * Math.pow(v, bp); d[o + 3] = 255; }
  g.putImageData(id, 0, 0); if (TR3L.size > 40) TR3L.clear(); TR3L.set(key, cv); return cv;
}
/* ---- the Transitions library (app.py: trx_mask_expr / trx_graph, the same sums) */
const TRX_INK = [[0.22, 0.30, 0.30], [0.70, 0.22, 0.26], [0.48, 0.62, 0.34], [0.12, 0.80, 0.24], [0.86, 0.70, 0.28], [0.40, 0.12, 0.20], [0.62, 0.95, 0.22]], TRX_RED = '#e8102a', TRX_BANDS = 16;
const trxHash = (i, a, b, c) => mlFrac(Math.sin(i * (a || 12.9898) + (c == null ? 1 : c)) * (b || 43758.5453));
const fmod = (a, b) => a - b * Math.floor(a / b);              // (FFmpeg's mod() of a negative number: like this)
function trxMaskVal(type, X, Y, W, H, n, T) {
  const Nh = Math.floor(T / 2), q = (n + 0.5) / T, e = tr3Ease(q), PI = Math.PI;
  switch (type) {
    case 'xpin': return mlFrac(fmod(Math.atan2(Y - H / 2, X - W / 2) + PI / 2 + 4 * PI, 2 * PI) / (2 * PI) * 6) < 1.02 * e ? 1 : 0;
    case 'xblinds': return Math.abs(fmod(Y, H / 10) / (H / 10) - 0.5) < 0.52 * e ? 1 : 0;
    case 'xslices': { const i = Math.max(0, Math.min(7, Math.floor((X / W - Y / H + 1) / 2 * 8))), sv = (X / W + Y / H) / 2, s2 = i % 2 ? 1 - sv : sv;
      return s2 < 1.02 * Math.max(0, Math.min(1, 1.35 * e - 0.05 * i)) ? 1 : 0; }
    case 'xmosaic': { const bs = W / 16; return trxHash(Math.floor(X / bs) + 97 * Math.floor(Y / bs)) < 1.02 * e ? 1 : 0; }
    case 'xtorn': { const x = X / W; return Y / H > 1.12 - 1.3 * e + 0.04 * Math.sin(x * 23 + 1) + 0.025 * Math.sin(x * 71 + 2) + 0.03 * (trxHash(Math.floor(x * 90), 12.9898, 43758.5453, 3) - 0.5) ? 1 : 0; }
    case 'xink': { let f = Infinity; for (const [cx, cy, r] of TRX_INK) f = Math.min(f, Math.hypot(X / W - cx, (Y / H - cy) * H / W) / r);
      const nz = 1 + 0.18 * Math.sin(X / W * 19 + Y / H * 13) + 0.12 * Math.sin(X / W * 41 - Y / H * 29 + 1), t = n < Nh ? (n + 0.5) / Nh : (n - Nh + 0.5) / (T - Nh);
      return Math.min(1, (f * nz < 2.6 * tr3Ease(t) ? 1 : 0) + (t >= 0.96 ? 1 : 0)); }
    case 'xhalf': { const I = Math.max(0, Math.min(1, 1.3 * (1 - Math.abs(2 * q - 1)))), c = Math.max(4, Math.round(W / 40));
      return Math.hypot(fmod(X, c) - c / 2 + 0.5, fmod(Y, c) - c / 2 + 0.5) < I * 0.75 * c ? 1 : 0; }
    case 'xbloom': { const w = Math.pow(Math.sin(PI * q), 1.2), rays = Math.pow(0.5 + 0.5 * Math.cos(Math.atan2(X - W / 2, Y + 0.35 * H) * 14 + q * 3), 6);
      return Math.min(1, w * (0.85 + 0.6 * rays * (1 - Y / H))); }
    case 'xred': return Math.max(0, Math.min(1, 1.25 * (1 - Math.abs(q - 0.5) * 2)));
    case 'xliquid': return n === Nh ? 1 : n > Nh ? 1 - (n - Nh) / Math.max(1, T - Nh) : 0;
  }
  return 0;
}
const TRXM = new Map();
function trxMask(type, j, T, OW, OH) {                // white = show; small, scaled up by whoever draws it (like the render)
  const W = Math.max(2, (OW >> 3) * 2), H = Math.max(2, (OH >> 3) * 2), key = [type, j, T, W, H].join();
  let cv = TRXM.get(key); if (cv) return cv;
  cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d'), id = g.createImageData(W, H), d = id.data;
  for (let Y = 0, o = 0; Y < H; Y++) for (let X = 0; X < W; X++, o += 4) { const v = Math.max(0, Math.min(255, Math.floor(255 * trxMaskVal(type, X, Y, W, H, j, T))));
    d[o] = d[o + 1] = d[o + 2] = 255; d[o + 3] = v; }
  g.putImageData(id, 0, 0); if (TRXM.size > 80) TRXM.clear(); TRXM.set(key, cv); return cv;
}
const TRX_RINGS = 10;
function trxRingVal(k, X, Y, W, H) { const band = Math.hypot(W / 2, H / 2) / TRX_RINGS; return Math.max(0, Math.min(1, (0.75 * band - Math.abs(Math.hypot(X - W / 2, Y - H / 2) - (k + 0.5) * band)) / (0.25 * band))); }
function trxRing(k, OW, OH) { const W = Math.max(2, (OW >> 3) * 2), H = Math.max(2, (OH >> 3) * 2), key = ['ring', k, W, H].join(); let cv = TRXM.get(key); if (cv) return cv;
  cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d'), id = g.createImageData(W, H), d = id.data;
  for (let Y = 0, o = 0; Y < H; Y++) for (let X = 0; X < W; X++, o += 4) { d[o] = d[o + 1] = d[o + 2] = 255; d[o + 3] = Math.floor(255 * trxRingVal(k, X, Y, W, H)); }
  g.putImageData(id, 0, 0); TRXM.set(key, cv); return cv; }
function trxShards(W, H) {                            // = app.py trx_shards / trx_shard_move
  const key = W + 'x' + H; if (trxShards[key]) return trxShards[key];
  const nx = 4, ny = 3, cw = W / nx, ch = H / ny, V = {}, out = [];
  for (let i = 0; i <= nx; i++) for (let j = 0; j <= ny; j++) { let x = i * cw, y = j * ch;
    if (i > 0 && i < nx) x += (trxHash(i * 7 + j * 13, 12.9898, 43758.5453, 4) - 0.5) * 0.5 * cw;
    if (j > 0 && j < ny) y += (trxHash(i * 11 + j * 5, 12.9898, 43758.5453, 5) - 0.5) * 0.5 * ch;
    V[i + ',' + j] = [Math.floor(x + 0.5), Math.floor(y + 0.5)]; }
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const a = V[i + ',' + j], b = V[(i + 1) + ',' + j], c = V[(i + 1) + ',' + (j + 1)], d = V[i + ',' + (j + 1)];
    if ((i + j) % 2 === 0) out.push([a, b, c], [a, c, d]); else out.push([a, b, d], [b, c, d]); }
  const res = out.map((tri, k) => { const xs = tri.map(p => p[0]), ys = tri.map(p => p[1]), x0 = Math.min(...xs), y0 = Math.min(...ys), x1 = Math.max(...xs), y1 = Math.max(...ys);
    const gx = (xs[0] + xs[1] + xs[2]) / 3, gy = (ys[0] + ys[1] + ys[2]) / 3, dx = gx - W / 2, dy = gy - H / 2, L = Math.hypot(dx, dy) || 1, sp = 0.6 + 0.6 * trxHash(k, 12.9898, 43758.5453, 2);
    return { tri, x0, y0, w: Math.max(2, x1 - x0), h: Math.max(2, y1 - y0), rot: (trxHash(k, 12.9898, 43758.5453, 3) - 0.5) * 180, ex: dx / L * sp * 0.8 * W, ey: dy / L * sp * 0.8 * W }; });
  trxShards[key] = res; return res;
}
function trxScratch(k, W, H) { const c = trxScratch[k] || (trxScratch[k] = document.createElement('canvas')); if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
  const g = c.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; g.filter = 'none'; g.clearRect(0, 0, W, H); return g; }
function trxThrough(x, top, m, W, H) {                // top drawn where the mask is white
  const g = trxScratch('t', W, H); g.drawImage(top, 0, 0, W, H); g.globalCompositeOperation = 'destination-in'; g.imageSmoothingEnabled = true; g.drawImage(m, 0, 0, W, H); x.drawImage(g.canvas, 0, 0); }
const trColOf = s => (s && toptOf(s).col) || S.tcol || TRX_RED;     // a Colour flash: the cut's own colour, else the edit's
function trxComposite(x, type, j, T, A, B, W, H, OW, OH, col) {
  if (type === 'xwin') { winComposite(x, col && col.bb ? col : winSpec(col), j, T, A, B, W, H, OW, OH); return; }
  const Nh = Math.floor(T / 2), k = W / OW, e = tr3Ease((j + 0.5) / T), q = (j + 0.5) / T;
  if (['xpin', 'xblinds', 'xslices', 'xmosaic', 'xtorn'].includes(type)) { x.drawImage(A, 0, 0, W, H); trxThrough(x, B, trxMask(type, j, T, OW, OH), W, H); return; }
  if (type === 'xink') { const g = trxScratch('w', W, H); g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
    x.drawImage(j < Nh ? A : g.canvas, 0, 0, W, H); trxThrough(x, j < Nh ? g.canvas : B, trxMask(type, j, T, OW, OH), W, H); return; }
  if (type === 'xhalf' || type === 'xbloom' || type === 'xred' || type === 'xliquid') {
    if (type === 'xbloom') { x.drawImage(A, 0, 0, W, H); x.globalAlpha = j / T; x.drawImage(B, 0, 0, W, H); x.globalAlpha = 1; }
    else if (type === 'xliquid' && j < Nh) { x.drawImage(A, 0, 0, W, H); const amp = 0.06 * OW * Math.pow((j + 1) / Nh, 2);
      for (let b = 0; b < TRX_BANDS; b++) { const y0 = Math.round(b * OH / TRX_BANDS), y1 = Math.round((b + 1) * OH / TRX_BANDS), dx = Math.floor(amp * Math.sin(b * 1.7 + j * 2.3));
        x.drawImage(A, 0, y0 / OH * A.height, A.width, (y1 - y0) / OH * A.height, dx * k, y0 * k, W, (y1 - y0) * k); } }
    else x.drawImage(j < Nh ? A : B, 0, 0, W, H);
    const g = trxScratch('c', W, H); g.fillStyle = type === 'xred' ? (col || TRX_RED) : '#fff'; g.fillRect(0, 0, W, H); g.globalCompositeOperation = 'destination-in'; g.imageSmoothingEnabled = true;
    g.drawImage(trxMask(type, j, T, OW, OH), 0, 0, W, H); x.drawImage(g.canvas, 0, 0); return; }
  if (type === 'xneg') { const neg = (j >= Nh - 2 && j < Nh) || j === Nh + 1;
    if (j === Nh) { x.fillStyle = '#fff'; x.fillRect(0, 0, W, H); return; }
    x.filter = neg ? 'invert(1)' : 'none'; x.drawImage(j < Nh ? A : B, 0, 0, W, H); x.filter = 'none'; return; }
  if (type === 'xrgb') { const src = j < Nh ? A : B, sft = Math.round(0.035 * OW * Math.pow(Math.max(0, Math.min(1, 1.3 * (1 - Math.abs(2 * q - 1)))), 2)) * k;
    if (sft < 0.5 * k) { x.drawImage(src, 0, 0, W, H); return; }
    const g = trxScratch('r', W, H); g.drawImage(src, 0, 0, W, H); const im = g.getImageData(0, 0, W, H), d = im.data, o = new Uint8ClampedArray(d), S_ = Math.round(sft);
    for (let y = 0; y < H; y++) { const r0 = y * W * 4; for (let xx = 0; xx < W; xx++) { const i = r0 + xx * 4, xr = Math.max(0, Math.min(W - 1, xx - S_)), xb = Math.max(0, Math.min(W - 1, xx + S_));
      d[i] = o[r0 + xr * 4]; d[i + 2] = o[r0 + xb * 4 + 2]; } }
    g.putImageData(im, 0, 0); x.drawImage(g.canvas, 0, 0); return; }
  if (type === 'xsplit') { const h1 = Math.floor(OH / 2), dy = Math.floor(e * h1);
    x.drawImage(B, 0, 0, W, H);
    x.drawImage(A, 0, 0, A.width, A.height * h1 / OH, 0, -dy * k, W, h1 * k);
    x.drawImage(A, 0, A.height * h1 / OH, A.width, A.height * (OH - h1) / OH, 0, (h1 + dy) * k, W, (OH - h1) * k); return; }
  if (type === 'xshatter') { x.drawImage(j < Nh ? A : B, 0, 0, W, H);
    if (j === Nh - 1) { x.fillStyle = 'rgba(255,255,255,0.6)'; x.fillRect(0, 0, W, H); }
    if (j >= Nh) { const pl = Math.max(0, Math.min(1, (j - Nh + 1) / Math.max(1, T - Nh))), P = Math.pow(pl, 1.5), P2 = pl * pl;
      for (const sh of trxShards(OW, OH)) { const D = Math.ceil(Math.hypot(sh.w, sh.h) / 2) * 2 + 2;
        const cx = Math.floor(sh.x0 + sh.w / 2 - D / 2 + sh.ex * P) + D / 2, cy = Math.floor(sh.y0 + sh.h / 2 - D / 2 + sh.ey * P + 0.35 * OH * P2) + D / 2;
        x.save(); x.translate(cx * k, cy * k); x.rotate(sh.rot * pl * Math.PI / 180); x.translate(-(sh.x0 + sh.w / 2) * k, -(sh.y0 + sh.h / 2) * k);
        x.beginPath(); sh.tri.forEach((p, i) => x[i ? 'lineTo' : 'moveTo'](p[0] * k, p[1] * k)); x.closePath(); x.clip(); x.drawImage(A, 0, 0, W, H); x.restore(); } }
    return; }
  if (type === 'xtwirl') { const src = j < Nh ? A : B, pp = j < Nh ? (j + 0.5) / Nh : 1 - (j - Nh + 0.5) / Math.max(1, T - Nh), amp = 200 * pp * pp;
    x.drawImage(src, 0, 0, W, H);
    for (let r = 0; r < TRX_RINGS; r++) { const wk = Math.pow(1 - (r + 0.5) / TRX_RINGS, 1.5), g = trxScratch('tw', W, H);
      g.translate(W / 2, H / 2); g.rotate(amp * wk * Math.PI / 180); g.drawImage(src, -W / 2, -H / 2, W, H); g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalCompositeOperation = 'destination-in'; g.imageSmoothingEnabled = true; g.drawImage(trxRing(r, OW, OH), 0, 0, W, H); x.drawImage(g.canvas, 0, 0); }
    return; }
  if (type === 'xswing') { const first = e < 0.5, th = (first ? e : e - 1) * Math.PI, c = Math.cos(th), sn = Math.sin(th), P = TR3_PERSP * OW, h2 = OH / 2;
    const st = P / (P + h2 * sn), sb = P / (P - h2 * sn), yt = OH / 2 - h2 * c * st, yb = Math.max(OH / 2 + h2 * c * sb, yt + 2), src = first ? A : B, dim = 1 - Math.max(0, Math.min(1, first ? 1 - j / T : 1 - (T - 1 - j) / T));
    const g = trxScratch('sw', W, H), span = yb - yt, step = 2, sw_ = src.width, sh_ = src.height;
    for (let Y = Math.max(0, Math.floor(yt)); Y < Math.min(OH, Math.ceil(yb)); Y += step) { const t0 = Math.max(0, Math.min(1, (Y - yt) / span)), t1 = Math.max(0, Math.min(1, (Y + step - yt) / span));
      const s0 = st + (sb - st) * t0, s1 = st + (sb - st) * t1, u0 = sb * t0 / s0, u1 = sb * t1 / s1, ww = OW * (s0 + s1) / 2; if (u1 - u0 <= 0) continue;
      g.drawImage(src, 0, u0 * sh_, sw_, (u1 - u0) * sh_, (OW / 2 - ww / 2) * k, Y * k, ww * k, step * k + 1); }      // (+1: no seams between the strips)
    if (dim > 0.004) { g.globalCompositeOperation = 'source-atop'; g.fillStyle = `rgba(0,0,0,${dim.toFixed(4)})`; g.fillRect(0, 0, W, H); }
    x.drawImage(g.canvas, 0, 0); return; }
  if (type === 'xthru') { const z = Math.pow(4, e), b = Math.max(2, Math.round(OW * 0.006)), aw = Math.trunc(OW * z / 2) * 2, ah = Math.trunc(OH * z / 2) * 2;
    x.drawImage(A, Math.floor((OW - aw) / 2) * k, Math.floor((OH - ah) / 2) * k, aw * k, ah * k);
    const sc = 0.25 * z, cw = Math.max(2, Math.trunc((OW + 2 * b) * sc / 2) * 2), ch = Math.max(2, Math.trunc((OH + 2 * b) * sc / 2) * 2), x0 = Math.floor((OW - cw) / 2), y0 = Math.floor((OH - ch) / 2), kx = cw / (OW + 2 * b), ky = ch / (OH + 2 * b);
    x.fillStyle = '#fff'; x.fillRect(x0 * k, y0 * k, cw * k, ch * k); x.drawImage(B, (x0 + b * kx) * k, (y0 + b * ky) * k, OW * kx * k, OH * ky * k); return; }
  if (type === 'xbox') { const b = Math.max(2, Math.round(OW * 0.008)), sc = 0.15 + 0.85 * e, cw = Math.max(2, Math.trunc((OW + 2 * b) * sc / 2) * 2), ch = Math.max(2, Math.trunc((OH + 2 * b) * sc / 2) * 2);
    const x0 = Math.floor((OW - cw) / 2), y0 = Math.floor((OH - ch) / 2), kx = cw / (OW + 2 * b), ky = ch / (OH + 2 * b);
    x.drawImage(A, 0, 0, W, H); x.fillStyle = '#fff'; x.fillRect(x0 * k, y0 * k, cw * k, ch * k);
    x.drawImage(B, (x0 + b * kx) * k, (y0 + b * ky) * k, OW * kx * k, OH * ky * k); return; }
  x.drawImage(j < Nh ? A : B, 0, 0, W, H);
}
/* draws frame j of T of the transition onto x: A and B are canvases of the two pictures (W x H); OW x OH is the size of the finished video */
function tr3Composite(x, type, j, T, A, B, W, H, OW, OH, ez, pe, col) {
  j = Math.max(0, Math.min(T - 1, Math.floor(j)));
  if (OVERLAP_X[type]) { x.save(); x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = 'source-over'; x.filter = 'none'; trxComposite(x, type, j, T, A, B, W, H, OW, OH, col); x.restore(); return; } const cx = W / 2, cy = H / 2, hyp = Math.hypot(cx, cy), q = TR3_MG.includes(type) ? tr3Q((j + 0.5) / T, ez) : (j + 0.5) / T, N = Math.floor(T / 2);
  x.save(); x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = 'source-over'; x.filter = 'none';
  if (type === 'cube' || type === 'flip' || type === 'squeeze') { for (const f of tr3Faces(type, j, T, W, H)) tr3Face(x, f.src === 'A' ? A : B, f, W, H); }
  else if (type === 'radial' || type === 'star' || type === 'diamond' || type === 'circle') { const p = pe ? punchEase(q) : tr3Ease(q);
    x.drawImage(A, 0, 0, W, H); x.beginPath();
    if (type === 'circle') x.arc(cx, cy, p * hyp * 1.03, 0, Math.PI * 2);
    else if (type === 'radial') { x.moveTo(cx, cy); x.arc(cx, cy, hyp * 1.2, -Math.PI / 2, -Math.PI / 2 + 2 * Math.PI * Math.min(1, 1.02 * p)); x.closePath(); }
    else if (type === 'diamond') { const rx = cx * 2 * 1.03 * p, ry = cy * 2 * 1.03 * p; x.moveTo(cx - rx, cy); x.lineTo(cx, cy - ry); x.lineTo(cx + rx, cy); x.lineTo(cx, cy + ry); x.closePath(); }
    else tr3StarPath(x, cx, cy, p * hyp * 1.03 / TR3_STAR_K);
    x.clip(); x.drawImage(B, 0, 0, W, H); }
  else if (type === 'mslam') { const Q = (j + 0.5) / T, y = Q < 0.7 ? -(1 - Math.pow(Q / 0.7, 3)) : -0.035 * Math.sin(Math.PI * (Q - 0.7) / 0.3) * (1 - (Q - 0.7) / 0.3);
    x.drawImage(A, 0, 0, W, H); x.drawImage(B, 0, Math.round(y * H), W, H); }
  else if (type === 'mimpact') { const neg = j >= Math.max(0, N - 2) && j < N, bw = neg || (j >= N && j < Math.min(T, N + 2));
    x.filter = bw ? 'grayscale(1) contrast(2.6)' + (neg ? ' invert(1)' : '') : 'none'; x.drawImage(j < N ? A : B, 0, 0, W, H); x.filter = 'none'; }
  else if (type === 'mgstar') { x.drawImage(j < N ? A : B, 0, 0, W, H); const p = Math.pow(Math.min(1, 1.1 * (1 - Math.abs(2 * q - 1))), 1.6);
    if (p > 0) { tr3StarPath(x, cx, cy, p * hyp * 1.03 / TR3_STAR_K); x.fillStyle = '#fff'; x.fill(); } }
  else {            // the glow lights the two pictures only (not what is on the tracks under them): built aside, then laid on
    const sc = k => { const c = tr3Composite[k] || (tr3Composite[k] = document.createElement('canvas')); if (c.width !== W || c.height !== H) { c.width = W; c.height = H; } const g = c.getContext('2d');
      g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; g.clearRect(0, 0, W, H); return g; }, g = sc('s1'), m = sc('s2');
    if (type === 'mgspark' || type === 'mlines') g.drawImage(j < N ? A : B, 0, 0, W, H); else { g.drawImage(A, 0, 0, W, H); g.globalAlpha = j / T; g.drawImage(B, 0, 0, W, H); g.globalAlpha = 1; }
    m.drawImage(g.canvas, 0, 0); m.globalCompositeOperation = 'source-in'; m.imageSmoothingEnabled = true; m.drawImage(tr3Layer(type, j, T, OW, OH, ez), 0, 0, W, H);   // the glow, cut to the shape of the pictures
    g.globalCompositeOperation = 'screen'; g.drawImage(m.canvas, 0, 0); x.drawImage(g.canvas, 0, 0); }
  x.restore();
}
const SLOW_T = { slowmo: 1, slowin: 1, slowout: 1 };          // both clips slow down through the cut; who zooms: both / only the outgoing (in) / only the incoming (out)
const OVERLAP = { slowmo: 1, slowin: 1, slowout: 1, circle: 1, pixel: 1, fade: 1, dip: 1, flashw: 1, bflash: 1, wipel: 1, wiper: 1,
  cube: 1, flip: 1, squeeze: 1, radial: 1, star: 1, diamond: 1, mgspark: 1, mgstar: 1, mgleak: 1, mslam: 1, mlines: 1, mimpact: 1 };   // types that blend two clips
for (const b of SHAPE_BASE) for (const x of ['p', 'z', 'pz']) OVERLAP[b + x] = 1;
Object.assign(OVERLAP, OVERLAP_X);
const PUNCH_ZOOM = 0.10, ZSYNC_ZOOM = 1.0;
const punchLen = T => clamp(Math.round(4 + (T - 4) * 0.4), 4, 8);      // 4-8 frames, follows Fast / Normal / Slow
const MOTION_T = {};                 // (spin / zoom are camera moves now: camDraw)
const TSPEEDS = [['fast', 'Fast', 4], ['normal', 'Normal', 8], ['slow', 'Slow', 14]];   // frames at 30 fps
const flashFrames = T => { const h = Math.max(1, Math.floor(T / 4)), o = []; for (let d = -h; d <= h; d++) o.push([d, Math.round((1 - 0.3 * Math.abs(d) / h) * 100) / 100]); return o; };
const glitchHalf = T => Math.max(2, Math.floor(T / 2));
const SLIDE_T = {};
const SLOWMO_RATE = 0.4, SLOWMO_ZOOM = 0.30;
/* same curves + numbers as the renderer (ease-in-out cubic, blur = movement in that frame) */
/* transition feel: the power of the ease-in-out (3 = smooth, 5 = snappy, 7 = punchy) - app.py's ease() is the same */
const EASE_FEEL = { smooth: 3, snappy: 5, punchy: 7 };
const ease = q => { q = clamp(q, 0, 1); const n = EASE_FEEL[S.feel] || 3, k = Math.pow(2, n - 1); return q < 0.5 ? k * Math.pow(q, n) : 1 - k * Math.pow(1 - q, n); };
const SLIDE_SIG_K = 0.22, SLIDE_SIG_MAX = 110, MOTION_SIG_K = 60, MOTION_SIG_MAX = 30;
const slideSig = (T, j, span) => Math.min(SLIDE_SIG_MAX, SLIDE_SIG_K * span * (ease((j + 1) / T) - ease(j / T)));
const motionSig = (T, j) => Math.min(MOTION_SIG_MAX, MOTION_SIG_K * (ease((j + 1) / T) - ease(j / T)));
const THUMP_BLUR_K = 0.06, THUMP_BLUR_W = [1, 0.45, 0.2], THUMP_LEVELS = [0.012, 0.02, 0.03, 0.042, 0.056, 0.072, 0.09, 0.11, 0.14, 0.18];
const INTRO_SIG = 50, INTRO_LEVELS = [1.5, 2.5, 4, 6, 9, 13, 18, 24, 31, 40, 50, 62, 76];
const nearest = (lv, v) => lv.reduce((a, b) => Math.abs(b - v) < Math.abs(a - v) ? b : a);
const PANE_GAP = 6, PANE_NAMES = ['Left', 'Centre', 'Right'], DUO_NAMES = ['Left', 'Right'], SPLIT_NAMES = ['Top', 'Bottom'];
const twoPane = rec => !!rec && (rec.layout === 'duo' || rec.layout === 'split');
const paneNames = rec => rec && rec.layout === 'split' ? SPLIT_NAMES : rec && rec.layout === 'duo' ? DUO_NAMES : PANE_NAMES;
const mainPane = rec => twoPane(rec) ? 0 : 1;          // the pane that drives start / speed
/* pane widths (px at 1920) + gap: equal thirds with gaps / sides stretch to meet the middle / 3 x 640 */
function triGeom(rec) {
  if (rec && rec.layout === 'split') {         // Split (9:16): top share 20-80 %, full width, no gap
    const a = Math.round(OH * (rec.splitH || 50) / 100 / 2) * 2;
    return { w: [OW, OW], h: [a, OH - a], gap: 0, vert: true };
  }
  if (rec && rec.layout === 'duo') {           // Duo: left share 20-80 %, with or without the thin gap
    const gap = (rec.duoFit || 'all') === 'gaps' ? PANE_GAP : 0, a = Math.round((OW - gap) * (rec.duoW || 50) / 100 / 2) * 2;
    return { w: [a, OW - gap - a], gap };
  }
  const fit = rec && rec.triFit || 'all';
  if (fit === 'custom') {
    const p = rec.triW || [33.3, 33.4, 33.3], a = Math.round(OW * p[0] / 100 / 2) * 2, b = Math.round(OW * p[1] / 100 / 2) * 2;
    return { w: [a, b, OW - a - b], gap: 0 };
  }
  if (fit === 'all') { const a = Math.round(OW / 3 / 2) * 2; return { w: [a, OW - 2 * a, a], gap: 0 }; }
  const c = fit === 'sides' && rec.panes[1].b && S.binById[rec.panes[1].b];
  if (c && c.w && c.h) {
    const cw = clamp(Math.round(OH * c.w / c.h / 4) * 4, Math.round(OW * 0.1875 / 4) * 4, Math.round(OW * 0.8125 / 4) * 4), side = Math.floor((OW - cw) / 2);
    return { w: [side, cw, OW - cw - side], gap: 0 };
  }
  const pw = Math.floor(Math.floor((OW - 2 * PANE_GAP) / 3) / 2) * 2;
  return { w: [pw, OW - 2 * PANE_GAP - 2 * pw, pw], gap: PANE_GAP };
}
const TITLE_FONTS = [['impact', 'Impact', '400', 'Impact, "Arial Black", sans-serif'], ['arialblack', 'Arial Black', '900', '"Arial Black", Arial, sans-serif'],
  ['arialbold', 'Arial Bold', '700', 'Arial, sans-serif'], ['georgia', 'Georgia', '700', 'Georgia, serif'],
  ['verdana', 'Verdana', '700', 'Verdana, sans-serif'], ['segoeblack', 'Segoe Black', '900', '"Segoe UI Black", "Segoe UI", sans-serif'],
  ['segoesemi', 'Segoe Semibold', '600', '"Segoe UI Semibold", "Segoe UI", Arial, sans-serif']];
const TITLE_SWATCHES = ['#ffd34d', '#ffffff', '#ff4d6d', '#4dd2ff', '#9dff6a', '#c77dff', '#ff9a3c'];
const $ = (s, el = document) => el.querySelector(s);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmt = t => { t = Math.max(0, t || 0); const m = Math.floor(t / 60); return m + ':' + (t - m * 60).toFixed(1).padStart(4, '0'); };
const fmt2 = t => { t = Math.max(0, t || 0); const m = Math.floor(t / 60); return m + ':' + (t - m * 60).toFixed(2).padStart(5, '0'); };
function parseTime(s) {
  s = String(s).trim(); if (!s) return NaN;
  const p = s.split(':');
  if (p.length === 1) return +p[0];
  if (p.length === 2) return (+p[0]) * 60 + (+p[1]);
  return NaN;
}

const S = {
  song: null,               // upload: {id,name,url,duration,peaks,peakRate}
  an: null,                 // analysis: {a0,b0,bpm,beats,macros}
  macros: [], msel: 0,      // editable Macro Sections + which one is selected
  undo: [],
  a: 0, b: 0,               // selection inside the analyzed range
  t: 0, playing: false,
  sections: [],             // the actual cuts -> render units
  phase: 'structure',       // 'structure' | 'clips' | 'pulse' | 'trans' | 'render'
  sel: 0, hoverSec: -1, hoverCut: null,
  cut: {},                 // cut key -> {b: bin id, fill, speed, sync, start} - every cut has its own video
  mbase: {},               // macro id -> where auto starts begin in the clip
  selCut: null,
  bin: [], binById: {},
  trans: {}, macroTrans: {}, transDefault: 'none',
  topt: {},                     // per-cut settings of a measured Blur flash
  tflash: {}, macroFlash: {},   // Flash modifier: per-cut override / per-section default
  tlen: 4,                      // transition length in frames (Fast = 0.13 s)
  tcol: '#e8102a',              // Colour flash: the edit's colour (a cut can have its own in S.topt)
  mgEase: 0,                    // motion-graphic transitions: 0 = even pace ... 100 = strong ease in / out
  feel: 'snappy',               // transition easing: smooth | snappy | punchy
  tap: null,                    // Tap to Sync recording
  pulse: { on: false, intensity: 100, heavy: false, mblur: false, mblurAmt: 100, style: 'zoom' },
  selPane: 0,              // triptych: which pane the bin fills
  audio: { song: 100, clips: 100, fin: 0, fout: 0.25, xf: 30 },   // master levels (%), song fade in / out (s), clip sound fade at hard cuts (ms)
  markers: [],                         // audio markers (song time, s): M adds one at the playhead
  scaffold: null,                      // template project: { name, locked, tpl, opts } while the edit is a scaffold of placeholders
  exp: { fmt: 'h264', q: 'high', scale: 1 },   // export format / quality / size
  intro: { on: false, lids: [], rate: '1', blur: 100, fade: 2.0, afade: 2.5, beats: null, key: '', loading: false, err: '',
           src: 'clips', cut: 0, off: 0, len: 3, ustart: null, udur: 2.0 },   // src: extra clips | part of the edit
  perf: 'standard', fxLite: false,     // device profile: 'high' preloads more players; fxLite hides blur / glow in the preview
  orient: 'landscape',                 // 16:9 or 9:16 output
  smoothSlow: true,                    // make in-between frames below 1x in the render
  slowMode: 'flow',                    // ...with optical flow (or 'blend': frame blending)
  vel: null, vholds: [],               // Velocity for the whole edit (cuts may have their own: rec.vel) + the Hold V slow-downs
  polish: { intro: { on: false, dur: 2.5, amt: 100 },
            title: { on: false, text: '', size: 120, color: '#ffd34d', font: 'impact', pos: 'center', start: 0.3, dur: 3.5, glow: 100, glowColor: '',
                     outline: { on: false, w: 4, color: '#000000' }, shadow: { on: false, x: 8, y: 8, blur: 12, color: '#000000', op: 70 } },
            wm: { on: false, text: '', size: 30, opacity: 55, pos: 'bc', dx: 0, dy: 0, font: 'segoesemi', color: '#ffffff',
                  outline: { on: false, w: 2, color: '#000000' }, shadow: { on: true, x: 2, y: 2, blur: 0, color: '#000000', op: 55 },
                  glow: { amt: 0, color: '#ffffff' } },
            ov: { on: false, lid: null, size: 30, opacity: 100, pos: 'tr', dx: 0, dy: 0, start: 0, dur: 0 },
            look: { on: false, contrast: 100, bright: 0, sat: 100, temp: 0, tint: 0, vig: 0 } },
  blur: true,              // whip blur on slides
  pundo: [],               // undo for the Pulse step
  view: { t0: 0, t1: 1 }, viewFull: true,
  lastFill: 'crop',
};
const audio = $('#audio');
let macroSeq = 0, ibi = 0.5;

/* ------------------------------------------------------------------ status */
function setPill(id, ok, label) {
  const el = $('#' + id); el.textContent = label + (ok ? ' ✓' : ' ✗');
  el.className = 'pill ' + (ok ? 'ok' : 'bad');
}
fetch('/api/status').then(r => r.json()).then(s => {
  setPill('p-ffmpeg', !!(s.ffmpeg && s.ffprobe), 'ffmpeg'); setPill('p-librosa', s.librosa, 'librosa');
  if (s.ffmpeg && s.text === false) $('#po-notext').classList.remove('hidden');
}).catch(() => {});

/* ------------------------------------------------------ file types (by MIME, else by extension: Windows often gives MKV/HEVC no MIME) */
const VID_RE = /\.(mp4|m4v|mov|qt|mkv|webm|avi|wmv|asf|flv|f4v|3gp|3g2|mts|m2ts|ts|mpe?g|m2v|vob|mxf|ogv|dv|hevc|h265|265|h264|264|y4m)$/i;
const AUD_RE = /\.(mp3|wav|m4a|aac|flac|ogg|oga|opus|wma|aif|aiff|aifc|mka|ac3|eac3|dts|amr|caf|ape|wv|mp2)$/i;
const IMG_RE = /\.(jpe?g|jfif|png|gif|webp|bmp|tiff?|avif|heic|heif)$/i;
const isAudioFile = f => /^audio\//.test(f.type) || AUD_RE.test(f.name);
const isVideoFile = f => (/^video\//.test(f.type) || VID_RE.test(f.name)) && !isAudioFile(f);
/* ------------------------------------------------------ song upload */
const songbar = $('#songbar');
$('#btn-song').onclick = () => $('#file-song').click();
$('#wave-empty').onclick = () => $('#file-song').click();
$('#file-song').onchange = e => { if (e.target.files[0]) loadSong(e.target.files[0]); e.target.value = ''; };
songbar.addEventListener('dragover', e => { e.preventDefault(); songbar.classList.add('drag'); });
songbar.addEventListener('dragleave', () => songbar.classList.remove('drag'));
songbar.addEventListener('drop', e => {
  e.preventDefault(); songbar.classList.remove('drag');
  const f = [...e.dataTransfer.files].find(isAudioFile) || [...e.dataTransfer.files].find(isVideoFile);   // a video works too: its sound is used
  if (f) loadSong(f);
});

async function songLevel(id) {          // how loud is this song? Until that is known it plays quietly, so nobody gets a fright
  monTrim = 0.35; volApply(); const j = await fetch(`/api/song/${id}/loud`).then(r => r.json()).catch(() => ({})); if (S.song && S.song.id === id) { monTrim = songTrim(j.lufs); volApply(); }
}
async function loadSong(file) {
  pause(); closeWelcome();
  $('#wave-empty').innerHTML = '<div class="spin"></div>&nbsp;Loading song&hellip;';
  const fd = new FormData(); fd.append('file', file);
  try {
    const r = await fetch('/api/song', { method: 'POST', body: fd });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || 'Upload failed');
    S.song = j; j.size = file.size || 0; ovCache = null;
    audio.src = j.url; monTrim = 1; songLevel(j.id);
    $('#song-name').textContent = j.name; $('#song-name').title = j.name;
    $('#song-bpm').textContent = '';
    $('#song-chip').classList.remove('hidden');
    openPicker(true);
  } catch (e) {
    alert('Could not load song:\n' + e.message);
  } finally { $('#wave-empty').innerHTML = 'Drop a song here, or&nbsp;<u>click to choose one</u>'; }
}

/* ---------------------------------------------- range picker (pre-analysis) */
const PK = { a: 0, b: 0, t: 0, drag: null, fresh: true };
const pkWave = $('#pk-wave'), pkCtx = pkWave.getContext('2d');
function openPicker(fresh) {
  PK.fresh = fresh || !S.an;
  PK.a = S.an && !fresh ? S.an.a0 : 0; PK.b = S.an && !fresh ? S.an.b0 : S.song.duration;
  const rs = fresh && recalledSel();                        // same song as before: start from your last range
  if (rs) { PK.a = rs.a0; PK.b = Math.min(rs.b0, S.song.duration); }
  PK.t = PK.a; PK.prev = null; $('#pk-restore').classList.add('hidden');
  $('#pk-cancel').classList.toggle('hidden', PK.fresh);
  $('#pk-busy').classList.add('hidden'); $('#pk-go').disabled = false;
  pkSync(); $('#picker').classList.remove('hidden');
}
$('#btn-range').onclick = () => { if (S.song) { pause(); openPicker(false); } };
function pkSync() {
  $('#pk-a').value = fmt2(PK.a); $('#pk-b').value = fmt2(PK.b);
  $('#pk-a').classList.remove('bad'); $('#pk-b').classList.remove('bad');
  $('#pk-len').textContent = 'Length ' + fmt2(PK.b - PK.a);
}
function pkInput(which) {
  const el = $('#pk-' + which), v = parseTime(el.value), D = S.song.duration;
  if (isNaN(v)) { el.classList.add('bad'); return; }
  if (which === 'a') PK.a = clamp(v, 0, PK.b - MIN_RANGE); else PK.b = clamp(v, PK.a + MIN_RANGE, D);
  pkSync();
}
['a', 'b'].forEach(w => { const el = $('#pk-' + w);
  el.addEventListener('change', () => pkInput(w));
  el.addEventListener('keydown', e => { if (e.key === 'Enter') { pkInput(w); el.blur(); } }); });
$('#pk-whole').onclick = () => {                 // undoable: "Back to my range" brings the old one back
  if (PK.a > 0.01 || PK.b < S.song.duration - 0.01) { PK.prev = { a: PK.a, b: PK.b }; $('#pk-restore').classList.remove('hidden'); }
  PK.a = 0; PK.b = S.song.duration; pkSync();
};
/* the picker's own playhead: Play starts from it, Pause leaves it exactly where the music stopped */
function pkPause() { if (!audio.paused) { PK.t = audio.currentTime; audio.pause(); } }
function pkToggle() {
  if (!audio.paused) { pkPause(); return; }
  if (PK.t >= S.song.duration - 0.05) PK.t = PK.a;
  audio.currentTime = PK.t; audio.play().catch(() => {});
}
function pkSeek(t) { PK.t = clamp(t, 0, S.song.duration); if (!audio.paused) audio.currentTime = PK.t; }
function pkMark(which) {
  const t = Math.round((audio.paused ? PK.t : audio.currentTime) * 100) / 100, D = S.song.duration;
  if (which === 'a') { if (t > PK.b - MIN_RANGE) PK.b = D; PK.a = clamp(t, 0, PK.b - MIN_RANGE); }
  else { if (t < PK.a + MIN_RANGE) PK.a = 0; PK.b = clamp(t, PK.a + MIN_RANGE, D); }
  pkSync();
}
$('#pk-play').onclick = pkToggle;
$('#pk-tostart').onclick = () => pkSeek(PK.a);
$('#pk-mka').onclick = () => pkMark('a'); $('#pk-mkb').onclick = () => pkMark('b');
document.addEventListener('keydown', e => {
  if ($('#picker').classList.contains('hidden') || !S.song || isTyping(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
  const k = e.key.toLowerCase();
  if (e.code === 'Space') { e.preventDefault(); pkToggle(); }
  else if (k === 'i') { e.preventDefault(); pkMark('a'); } else if (k === 'o') { e.preventDefault(); pkMark('b'); }
  else if (k === 'home') { e.preventDefault(); pkSeek(PK.a); }
  else if (k === 'arrowleft' || k === 'arrowright') { e.preventDefault(); pkSeek((audio.paused ? PK.t : audio.currentTime) + (k === 'arrowright' ? 1 : -1) * (e.shiftKey ? 5 : 1)); }
});
$('#pk-cancel').onclick = () => { pkPause(); $('#picker').classList.add('hidden'); };
$('#pk-restore').onclick = () => { if (PK.prev) { PK.a = PK.prev.a; PK.b = PK.prev.b; PK.prev = null; $('#pk-restore').classList.add('hidden'); pkSync(); } };
$('#pk-go').onclick = () => {
  if (S.an && Object.keys(S.cut).length && !confirm('Analyzing again rebuilds all sections and cuts. Your clips stay in the bin, but they are taken off the cuts. Continue?')) return;
  analyzeRange();
};
function pkX(e) { const r = pkWave.getBoundingClientRect(); return clamp((e.clientX - r.left) / r.width, 0, 1) * S.song.duration; }
pkWave.addEventListener('pointerdown', e => {
  const t = pkX(e), D = S.song.duration, w = pkWave.clientWidth, px = Math.abs(t - PK.a) / D * w, qx = Math.abs(t - PK.b) / D * w;
  PK.drag = px < 14 && px <= qx ? 'a' : qx < 14 ? 'b' : 't';          // on a handle: trim. Anywhere else: move the playhead
  pkWave.setPointerCapture(e.pointerId); pkMove(e);
});
pkWave.addEventListener('pointermove', e => { if (PK.drag) pkMove(e); });
pkWave.addEventListener('pointerup', () => PK.drag = null);
function pkMove(e) {
  const t = pkX(e);
  if (PK.drag === 't') { pkSeek(t); return; }
  if (PK.drag === 'a') PK.a = clamp(t, 0, PK.b - MIN_RANGE); else PK.b = clamp(t, PK.a + MIN_RANGE, S.song.duration);
  pkSync();
}
function drawPicker() {
  if ($('#picker').classList.contains('hidden') || !S.song) return;
  const [w, h] = sizeCanvas(pkWave, pkCtx), D = S.song.duration, P = S.song.peaks, R = S.song.peakRate, X = t => t / D * w;
  pkCtx.clearRect(0, 0, w, h);
  const mid = (h - 20) / 2, amp = mid - 8;
  for (let x = 0; x < w; x += 2) {
    const i0 = Math.floor(x / w * D * R), i1 = Math.max(i0 + 1, Math.floor((x + 2) / w * D * R));
    let m = 0; for (let i = i0; i < i1 && i < P.length; i++) if (P[i] > m) m = P[i];
    const t = x / w * D; pkCtx.fillStyle = t >= PK.a && t <= PK.b ? '#e8e5de' : '#45464b';
    const hh = Math.max(1, m / 99 * amp); pkCtx.fillRect(x, mid - hh, 1.5, hh * 2);
  }
  pkCtx.fillStyle = 'rgba(8,8,10,.6)'; pkCtx.fillRect(0, 0, X(PK.a), h); pkCtx.fillRect(X(PK.b), 0, w - X(PK.b), h);
  for (const [t, lab] of [[PK.a, 'START'], [PK.b, 'END']]) {
    const x = X(t); pkCtx.fillStyle = ACC; pkCtx.fillRect(x - 1.5, 0, 3, h - 20);
    pkCtx.fillRect(x - 8, mid - 18, 16, 36);
    pkCtx.font = '700 12px Segoe UI, system-ui, sans-serif'; pkCtx.textAlign = lab === 'START' ? 'left' : 'right';
    pkCtx.fillText(lab, lab === 'START' ? x + 10 : x - 10, 16);
  }
  // time ruler
  pkCtx.fillStyle = '#85837d'; pkCtx.font = '12px Consolas, monospace'; pkCtx.textAlign = 'left';
  const step = niceStep(D, w);
  for (let t = 0; t <= D; t += step) { const x = X(t); pkCtx.fillRect(x, h - 6, 1, 6); pkCtx.fillText(fmt(t), x + 3, h - 6); }
  const playing = !audio.paused; if (playing) PK.t = audio.currentTime;
  { const x = X(PK.t); pkCtx.fillStyle = '#ff4d6d'; pkCtx.fillRect(x - 1, 0, 2, h); pkCtx.beginPath(); pkCtx.moveTo(x - 6, 0); pkCtx.lineTo(x + 6, 0); pkCtx.lineTo(x, 9); pkCtx.fill(); }
  if (PK.wasPlaying !== playing) { PK.wasPlaying = playing; $('#pk-play').innerHTML = playing ? '&#10074;&#10074; Pause' : '&#9654; Play'; }
  { const tc = fmt2(PK.t); if (PK.tcs !== tc) { PK.tcs = tc; $('#pk-tc').firstChild.textContent = tc; } }
}

function songAnalyzed(j) {
  const scKeep = S.scaffold && S.scaffold.tpl && S.song && !S.song.silent ? { cut: S.sections.map(s => S.cut[s.key] ? JSON.parse(JSON.stringify(S.cut[s.key])) : null), texts: S.govs.filter(g => g.tpl).map(g => g.t.text) } : null;
  S.an = j;
  const d = j.beats.length > 1 ? j.beats.slice(1).map((b, i) => b[0] - j.beats[i][0]).sort((x, y) => x - y) : [0.5];
  ibi = d[d.length >> 1] || 0.5;
  // the whole range is ONE section: you cut it yourself (Split at playhead makes sections when you want them)
  const jm = j.macros && j.macros.length ? j.macros : [{ start: j.a0, end: j.b0, energy: 1 }];
  S.macros = [{ id: ++macroSeq, start: jm[0].start, end: jm[jm.length - 1].end, label: 'Song', energy: Math.max(...jm.map(m => +m.energy || 0), 0) || 1,
    rate: '1', prate: '1', edits: emptyEdits(), pedits: emptyEdits() }];
  recolor();
  S.msel = 0; S.undo = []; S.pundo = []; S.cut = {}; S.mbase = {}; S.trans = {}; S.macroTrans = {}; S.transDefault = 'none'; S.tflash = {}; S.macroFlash = {};
  S.a = j.a0; S.b = j.b0;
  const rs = recalledSel();                                 // your trimmed selection inside this range comes back too
  if (rs && Math.abs(rs.a0 - j.a0) < 0.05 && Math.abs(rs.b0 - j.b0) < 0.05 && rs.b - rs.a >= MIN_RANGE) { S.a = rs.a; S.b = rs.b; }
  S.t = S.a; S.view = { t0: S.a, t1: S.b }; S.viewFull = true; ovCache = null;
  $('#song-bpm').textContent = (j.bpm ? Math.round(j.bpm) + ' BPM' : 'no beat') + ' · ' + j.beats.length + ' beats';
  $('#wave-info').classList.remove('hidden'); $('#wave-empty').classList.add('hidden');
  $('#picker').classList.add('hidden'); $('#restore').classList.add('hidden'); PROJ.busy = false;
  setPhase('structure');
  rebuild(true);
  if (scKeep) scaffoldRebase(scKeep);          // a template project just got its real song
}
async function analyzeRange() {
  audio.pause();
  $('#pk-go').disabled = true; $('#pk-busy').classList.remove('hidden');
  try {
    const r = await fetch(`/api/song/${S.song.id}/analyze`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ start: PK.a, end: PK.b }) });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || 'Analysis failed');
    songAnalyzed(j);
  } catch (e) {
    alert('Could not analyze:\n' + e.message);
  } finally { $('#pk-go').disabled = false; $('#pk-busy').classList.add('hidden'); }
}

