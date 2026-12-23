/* ================================================================ Effects Library (Timeline)
   Each clip keeps a list c.fx = [{ t, on, a (intensity 0-100), s (speed 0-100) }]. The preview below and tl_fx_source /
   tl_fx_shake / tl_fx_pulse in the renderer use the same numbers. Applied in TL_FXORDER, on the clip's own picture. */
const FXI = d => `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
/* ================================================================ Effects Library, second wave (= app.py FX2_*: same numbers, same order)
   Geometry (tlFx2Geo) runs before the clip's matte is kept, so a cut-out's edge moves with it; the rest (tlFx2Post) after. Random
   choices come from fxh(seed, frame, slot), the same integer hash as app.py; grain, dust and ray textures come from /api/fxtex. */
const FX2_GEO = ['kaleido', 'mtile', 'swirl', 'bulge', 'wave', 'slice', 'stretch', 'drip'];
const FX2_LOOKS = ['duotone', 'keepcol', 'hkbw', 'noir', 'coldfade', 'bluemono', 'warmfilm', 'tealorange', 'bleach', 'neon', 'pastel', 'night', 'thresh'];
const FX2_POST = ['depix', 'defocus', 'dirblur', 'rgbsmear', ...FX2_LOOKS, 'glowedge', 'streak', 'rays', 'flicker', 'expo', 'invflash', 'strobe', 'blocks', 'squares', 'halftone', 'grain', 'dust', 'scan'];
const FX2_ALL = [...FX2_GEO, ...FX2_POST];
const FX2_MODES = { kaleido: [['4', '4-way'], ['v', 'Top half']], stretch: [['h', 'Sideways'], ['v', 'Down']], bulge: [['bulge', 'Bulge'], ['pinch', 'Pinch']], thresh: [['pos', 'Normal'], ['neg', 'Negative']],
  rays: [['spin', 'Spin'], ['top', 'From the top']], blocks: [['neg', 'Negative'], ['white', 'White'], ['bleach', 'Bleach']], halftone: [['bw', 'Black & white'], ['color', 'Colour']] };
const FX2_COLS = { duotone: ['#0d0221', '#ff3b6b'], keepcol: ['#e0203a'], glowedge: ['#ff2050'], streak: ['#6fb8ff'], rays: ['#ffffff'], strobe: ['#ffffff'], squares: ['#ffffff'] };
const FX2_COLNAMES = { duotone: ['Shadows', 'Highlights'], keepcol: ['Keep'], glowedge: ['Glow'], streak: ['Streak'], rays: ['Light'], strobe: ['Flash'], squares: ['Squares'] };
function fxh(s, k, i) { let h = (Math.imul(s | 0, 374761393) + Math.imul(k | 0, 668265263) + Math.imul(i | 0, 2246822519)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 3266489917) >>> 0; h = (h ^ (h >>> 16)) >>> 0; return h / 4294967296; }
const fx2Hit = (f, k, hold = 2, base = 0.04, span = 0.6) => { const kk = Math.floor(k / hold); return [fxh(f.seed, kk, 0) < base + span * f.s, kk]; };
const fx2Hex = c => /^#?[0-9a-f]{6}$/i.test(c || '') ? [0, 2, 4].map(i => parseInt(String(c).replace('#', '').slice(i, i + 2), 16)) : [255, 255, 255];
const fx2Defaults = t => FX2_ALL.includes(t) ? { sp: 50, seed: 1 + Math.floor(Math.random() * 99999), ...(FX2_MODES[t] ? { m: FX2_MODES[t][0][0] } : {}), ...(FX2_COLS[t] ? { col: FX2_COLS[t][0] } : {}), ...(FX2_COLS[t] && FX2_COLS[t][1] ? { col2: FX2_COLS[t][1] } : {}) } : {};
const FX2C = [0, 1, 2, 3].map(() => document.createElement('canvas')), FX2TEX = {};
function fx2Cv(i, w, h) { const cv = FX2C[i]; if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; } const x = cv.getContext('2d', { willReadFrequently: true }); x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = 'source-over'; x.filter = 'none'; x.imageSmoothingEnabled = true; x.clearRect(0, 0, w, h); return x; }
function fx2Tex(kind, q) { const key = kind + (q || ''); let im = FX2TEX[key]; if (!im) { im = FX2TEX[key] = new Image(); im.onload = () => { TL.dirtyTL = true; S && (S.dirty = true); }; im.src = '/api/fxtex/' + kind + (q || ''); } return im.complete && im.naturalWidth ? im : null; }
const fx2Snap = (A, w, h) => { const t = fx2Cv(0, w, h); t.drawImage(A, 0, 0); return FX2C[0]; };     // a copy of the picture so far
const fx2Fresh = A => { const x = A.getContext('2d'); x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = 'source-over'; x.filter = 'none'; x.imageSmoothingEnabled = true; return x; };
function fx2Warp(kind, X, Y, mw, mh, a, s, m) {            // = app.py fx2_warp (one point)
  const cx = mw / 2, cy = mh / 2, R = (0.15 + 0.85 * s) * 0.5 * Math.hypot(mw, mh), dx = X - cx, dy = Y - cy, r = Math.hypot(dx, dy), q = Math.min(1, r / R);
  if (kind === 'swirl') { const th = a * 2.5 * Math.PI * (1 - q) ** 2, c = Math.cos(th), sn = Math.sin(th); return [cx + dx * c - dy * sn, cy + dx * sn + dy * c]; }
  const p = m !== 'pinch' ? 1 + a * 0.9 : 1 - a * 0.6, f = r < R ? Math.pow(Math.max(q, 1e-9), p - 1) : 1; return [cx + dx * f, cy + dy * f];
}
const FX2MAPS = new Map();
function fx2Remap(A, w, h, mw, mh, r, kind, f) {
  const sig = [kind, w, h, mw, mh, f.a.toFixed(3), f.s.toFixed(3), f.m].join('|'); let M = FX2MAPS.get(sig);
  if (!M) { M = new Float32Array(w * h * 2); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const [sx, sy] = fx2Warp(kind, (x + 0.5) / r, (y + 0.5) / r, mw, mh, f.a, f.s, f.m); const i = (y * w + x) * 2; M[i] = sx * r - 0.5; M[i + 1] = sy * r - 0.5; }
    if (FX2MAPS.size > 6) FX2MAPS.clear(); FX2MAPS.set(sig, M); }
  const x = fx2Fresh(A), src = x.getImageData(0, 0, w, h), S0 = src.data, out = x.createImageData(w, h), O = out.data;
  for (let p = 0, i = 0; p < w * h; p++, i += 4) { const sx = Math.min(w - 1.001, Math.max(0, M[p * 2])), sy = Math.min(h - 1.001, Math.max(0, M[p * 2 + 1])), x0 = sx | 0, y0 = sy | 0, fx = sx - x0, fy = sy - y0, a0 = (y0 * w + x0) * 4, a1 = a0 + 4, b0 = a0 + w * 4, b1 = b0 + 4;
    for (let q = 0; q < 4; q++) O[i + q] = (S0[a0 + q] * (1 - fx) + S0[a1 + q] * fx) * (1 - fy) + (S0[b0 + q] * (1 - fx) + S0[b1 + q] * fx) * fy; }
  x.putImageData(out, 0, 0);
}
const fx2WaveRow = (y, k, mh, amp, f1, s) => { const t = y / mh; return amp * (0.65 * Math.sin(2 * Math.PI * (t * f1 + k * (0.02 + 0.2 * s))) + 0.35 * Math.sin(2 * Math.PI * (t * f1 * 2.3 - k * (0.03 + 0.25 * s)) + 1.3)); };
function tlFx2Geo(c, k, A, w, h, mw, mh, r) {
  for (const key of FX2_GEO) { const f = tlFx(c, key); if (!f || (key !== 'kaleido' && !(f.a > 0))) continue;
    const T = fx2Snap(A, w, h), x = fx2Fresh(A);
    if (key === 'kaleido') { x.clearRect(0, 0, w, h); const hw = Math.max(1, Math.floor(mw / 2)) * r, hh = Math.max(1, Math.floor(mh / 2)) * r;
      if (f.m === 'v') { x.drawImage(T, 0, 0, w, hh, 0, 0, w, h / 2); x.save(); x.translate(0, h); x.scale(1, -1); x.drawImage(T, 0, 0, w, hh, 0, 0, w, h / 2); x.restore(); }
      else for (const [fh, fv] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { x.save(); x.translate(fh ? w : 0, fv ? h : 0); x.scale(fh ? -1 : 1, fv ? -1 : 1); x.drawImage(T, 0, 0, hw, hh, 0, 0, w / 2, h / 2); x.restore(); } }
    else if (key === 'mtile') { x.clearRect(0, 0, w, h); const n = f.a < 0.34 ? 2 : f.a < 0.67 ? 3 : 4, tw = Math.ceil(mw / n) * r, th = Math.ceil(mh / n) * r;
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { x.save(); x.translate(i * tw + (i % 2 ? tw : 0), j * th + (j % 2 ? th : 0)); x.scale(i % 2 ? -1 : 1, j % 2 ? -1 : 1); x.drawImage(T, 0, 0, tw, th); x.restore(); } }
    else if (key === 'swirl' || key === 'bulge') fx2Remap(A, w, h, mw, mh, r, key, f);
    else if (key === 'wave') { const amp = Math.min(120, f.a * 0.08 * mw), f1 = 2 + 6 * f.sp, src = T.getContext('2d').getImageData(0, 0, w, h).data, out = x.createImageData(w, h), O = out.data;
      for (let y = 0; y < h; y++) { const my = Math.min(mh - 1, Math.floor((y + 0.5) / r)), d = Math.max(-127, Math.min(127, Math.round(fx2WaveRow(my, k, mh, amp, f1, f.s)))) * r;
        for (let X = 0; X < w; X++) { const sx = Math.min(w - 1, Math.max(0, Math.round(X + d))), i = (y * w + X) * 4, j = (y * w + sx) * 4; O[i] = src[j]; O[i + 1] = src[j + 1]; O[i + 2] = src[j + 2]; O[i + 3] = src[j + 3]; } }
      x.putImageData(out, 0, 0); }
    else if (key === 'slice') { const n = 1 + Math.round(f.sp * 5), [on, kk] = fx2Hit(f, k); if (!on) continue;
      for (let j = 0; j < n; j++) { const hs = Math.max(2, Math.round((0.03 + 0.14 * fxh(f.seed, 0, 30 + j)) * mh)), y = Math.round(fxh(f.seed, kk, 10 + j) * (mh - hs)), dx = Math.round((fxh(f.seed, kk, 50 + j) * 2 - 1) * f.a * 0.3 * mw);
        for (const ox of [dx, dx - mw, dx + mw]) x.drawImage(T, 0, y * r, w, hs * r, ox * r, y * r, w, hs * r); } }
    else { const vert = key === 'drip' || f.m === 'v', [on, kk] = fx2Hit(f, k); if (!on) continue; let n, sz, ln;
      if (key === 'drip') { n = 4 + Math.round(f.sp * 12); sz = [...Array(n)].map((_, j) => Math.max(2, Math.round((0.004 + 0.02 * fxh(f.seed, 0, 110 + j)) * mw))); ln = [...Array(n)].map((_, j) => Math.max(4, Math.round((0.15 + 0.7 * f.a * fxh(f.seed, 0, 150 + j)) * mh))); }
      else { n = 1 + Math.round(f.sp * 2); sz = [...Array(n)].map((_, j) => Math.max(2, Math.round((0.04 + 0.25 * f.a) * (vert ? mw : mh) * (0.5 + fxh(f.seed, 0, 70 + j))))); ln = sz.map(() => vert ? mh : mw); }
      x.imageSmoothingEnabled = false;
      for (let j = 0; j < n; j++) { let x0, y0;
        if (vert) { x0 = Math.round(fxh(f.seed, kk, 130 + j) * (mw - sz[j])); y0 = Math.round(fxh(f.seed, kk, 140 + j) * mh * (key === 'drip' ? 0.8 : 0.85)); x.drawImage(T, x0 * r, Math.floor(y0 * r), sz[j] * r, 1, x0 * r, y0 * r, sz[j] * r, ln[j] * r); }
        else { y0 = Math.round(fxh(f.seed, kk, 80 + j) * (mh - sz[j])); x0 = Math.round((0.15 + 0.7 * fxh(f.seed, kk, 90 + j)) * mw); x.drawImage(T, Math.floor(x0 * r), y0 * r, 1, sz[j] * r, x0 * r, y0 * r, ln[j] * r, sz[j] * r); } }
      x.imageSmoothingEnabled = true; }
  }
}
function fx2DepixLevels(f, mw, mh, D) {            // = app.py fx2_depix_levels
  const B0 = Math.max(4, (8 + 56 * f.a) * mh / 1080), out = [];
  for (let k = 0; k < D; k++) { const b = B0 * (1 - k / D) ** 2; if (b < 1.5) break; const q = B0 * 0.72 ** Math.round(Math.log(b / B0) / Math.log(0.72)), nw = Math.max(1, Math.trunc(mw / q)), nh = Math.max(1, Math.trunc(mh / q)), sig = Math.round(f.a * 0.01 * mh * (q / B0) * 4) / 4;
    const L = out[out.length - 1]; if (L && L[2] === nw && L[3] === nh && L[4] === sig) L[1] = k; else out.push([k, k, nw, nh, sig]); }
  return out;
}
const FX2LUT = new Map();
function fx2LookFn(key, f) {                          // = app.py fx2_look_fn (one colour at a time)
  const a = f.a, c1 = fx2Hex(f.col || (FX2_COLS[key] || ['#ffffff'])[0]).map(v => v / 255), c2 = fx2Hex(f.col2 || ((FX2_COLS[key] || [])[1] || '#ffffff')).map(v => v / 255);
  const cl = v => Math.min(1, Math.max(0, v)), sst = (e0, e1, v) => { const t = cl((v - e0) / (e1 - e0)); return t * t * (3 - 2 * t); };
  const hueOf = (r, g, b) => { const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn; if (d < 1e-6) return [0, 0, d]; let h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; if (h < 0) h += 6; return [h / 6, mx > 1e-6 ? d / mx : 0, d]; };
  const hueW = (r, g, b, hk, width) => { const [h, S, d] = hueOf(r, g, b); if (d <= 1e-6) return 0; let dist = Math.abs(h - hk); dist = Math.min(dist, 1 - dist); return cl(1 - (dist - width) / (width * 0.6 + 0.02)) * sst(0.08, 0.25, S); };
  const hk = hueOf(c1[0], c1[1], c1[2])[0];
  return (r, g, b) => { const L = 0.2126 * r + 0.7152 * g + 0.0722 * b; let o;
    if (key === 'duotone') o = [0, 1, 2].map(i => c1[i] + (c2[i] - c1[i]) * L);
    else if (key === 'keepcol') { const w = hueW(r, g, b, hk, 0.03 + 0.15 * f.s); o = [r, g, b].map(v => L + (v - L) * w); }
    else if (key === 'hkbw') { const v = Math.pow(cl((L - 0.08) / 0.8), 0.75); o = [v, v, v]; }
    else if (key === 'noir') { const v = sst(0.18, 0.75, L); o = [v, v, v]; }
    else if (key === 'coldfade') { o = [r, g, b].map(v => 0.12 + (L + (v - L) * 0.45) * 0.82); o = [o[0] * 0.92, o[1] * 0.98, o[2] * 1.08 + 0.03]; }
    else if (key === 'bluemono') { const base = [0.02 + 0.73 * L, 0.04 + 0.84 * L, 0.12 + 0.88 * L], w = hueW(r, g, b, 0, 0.06); o = [base[0] + (r - base[0]) * w, base[1] + (g - base[1]) * w, base[2] + (b - base[2]) * w]; }
    else if (key === 'warmfilm') { const sep = [L * 1.07 + 0.05, L * 0.95 + 0.02, L * 0.78]; o = [r, g, b].map((v, i) => 0.04 + (sep[i] * 0.65 + v * 0.35) * 0.94); }
    else if (key === 'tealorange') { const t = [L, 0.35 + 0.25 * L, 0.4 - 0.15 * L]; o = [r, g, b].map((v, i) => v + (t[i] - 0.5) * 0.35); const Lo = 0.2126 * o[0] + 0.7152 * o[1] + 0.0722 * o[2]; o = o.map(v => Lo + (v - Lo) * 1.15); }
    else if (key === 'bleach') { const ov = [r, g, b].map(v => v < 0.5 ? 2 * v * L : 1 - 2 * (1 - v) * (1 - L)); o = [r, g, b].map((v, i) => v + (ov[i] - v) * 0.7); const Lo = 0.2126 * o[0] + 0.7152 * o[1] + 0.0722 * o[2]; o = o.map(v => Lo + (v - Lo) * 0.5); }
    else if (key === 'neon') { const t = [0.6 + (0.1 - 0.6) * L, 0.05 + 0.9 * L, 0.7 + 0.3 * L]; o = [r, g, b].map((v, i) => v * 0.4 + t[i] * (0.15 + 0.85 * L) * 0.75); }
    else if (key === 'pastel') { o = [r, g, b].map(v => 0.25 + (L + (v - L) * 0.85) * 0.7); o[0] *= 1.03; }
    else if (key === 'night') o = [L * 0.35 + r * 0.06, L * 0.5 + g * 0.06, L * 0.85 + b * 0.06];
    else if (key === 'thresh') { const t = 0.25 + 0.5 * f.s; let v = sst(t - 0.02, t + 0.02, L); if (f.m === 'neg') v = 1 - v; o = [v, v, v]; }
    else o = [r, g, b];
    return [cl(r + (cl(o[0]) - r) * a), cl(g + (cl(o[1]) - g) * a), cl(b + (cl(o[2]) - b) * a)]; };
}
function fx2Lut(key, f) { const sig = JSON.stringify([key, +f.a.toFixed(4), +f.s.toFixed(4), f.m, f.col, f.col2]); let L = FX2LUT.get(sig); if (L) return L;
  const N = 33, n1 = N - 1, T = new Float32Array(N * N * N * 3), fn = fx2LookFn(key, f);
  for (let bi = 0; bi < N; bi++) for (let gi = 0; gi < N; gi++) for (let ri = 0; ri < N; ri++) { const o = fn(ri / n1, gi / n1, bi / n1), i = ((bi * N + gi) * N + ri) * 3; T[i] = +o[0].toFixed(6); T[i + 1] = +o[1].toFixed(6); T[i + 2] = +o[2].toFixed(6); }
  L = { size: N, data: T }; if (FX2LUT.size > 40) FX2LUT.clear(); FX2LUT.set(sig, L); return L; }
function fx2ApplyLut(A, w, h, lut) { const x = fx2Fresh(A), id = x.getImageData(0, 0, w, h), d = id.data, N = lut.size, T = lut.data, n1 = N - 1;
  for (let i = 0; i < d.length; i += 4) { const r = d[i] / 255 * n1, g = d[i + 1] / 255 * n1, b = d[i + 2] / 255 * n1, r0 = Math.min(n1 - 1, r | 0), g0 = Math.min(n1 - 1, g | 0), b0 = Math.min(n1 - 1, b | 0), fr = r - r0, fg = g - g0, fb = b - b0;
    for (let ch = 0; ch < 3; ch++) { const at = (ri, gi, bi) => T[((bi * N + gi) * N + ri) * 3 + ch];
      const c00 = at(r0, g0, b0) * (1 - fr) + at(r0 + 1, g0, b0) * fr, c10 = at(r0, g0 + 1, b0) * (1 - fr) + at(r0 + 1, g0 + 1, b0) * fr, c01 = at(r0, g0, b0 + 1) * (1 - fr) + at(r0 + 1, g0, b0 + 1) * fr, c11 = at(r0, g0 + 1, b0 + 1) * (1 - fr) + at(r0 + 1, g0 + 1, b0 + 1) * fr;
      d[i + ch] = ((c00 * (1 - fg) + c10 * fg) * (1 - fb) + (c01 * (1 - fg) + c11 * fg) * fb) * 255; } }
  x.putImageData(id, 0, 0); }
const FX2_HTC = { sig: '' };
function tlFx2Post(c, k, A, w, h, mw, mh, r) {
  for (const key of FX2_POST) { const f = tlFx(c, key); if (!f || !(f.a > 0)) continue;
    if (FX2_LOOKS.includes(key)) { fx2ApplyLut(A, w, h, fx2Lut(key, f)); continue; }
    const T = fx2Snap(A, w, h), x = fx2Fresh(A);
    if (key === 'depix') { const D = Math.max(2, Math.round((0.2 + 1.8 * f.s) * FPS)), lv = fx2DepixLevels(f, mw, mh, D).find(q => k >= q[0] && k <= q[1]); if (!lv) continue;
      const s = fx2Cv(1, lv[2], lv[3]); s.imageSmoothingQuality = 'high'; s.drawImage(T, 0, 0, lv[2], lv[3]);
      x.clearRect(0, 0, w, h); x.imageSmoothingEnabled = false; if (lv[4] > 0.05) x.filter = `blur(${(lv[4] * r).toFixed(2)}px)`; x.drawImage(FX2C[1], 0, 0, w, h); x.filter = 'none'; x.imageSmoothingEnabled = true; }
    else if (key === 'defocus') { const s0 = f.a * 0.025 * mh, P = Math.round(6 + (1 - f.s) * 30), sg = f.s > 0.01 ? s0 * Math.exp(-5 * (k % P) / P) : s0;
      if (sg * r > 0.05) { x.clearRect(0, 0, w, h); x.filter = `blur(${(sg * r).toFixed(2)}px)`; x.drawImage(T, 0, 0); x.filter = 'none'; } }
    else if (key === 'dirblur') { const K = 9, Lp = f.a * 0.06 * mw, th = f.sp * Math.PI, P = Math.ceil(Lp / 2) + 2, pw = w + 2 * P * r, ph = h + 2 * P * r, p = fx2Cv(1, Math.ceil(pw), Math.ceil(ph)), E = P * r;
      p.drawImage(T, E, E); p.drawImage(T, 0, 0, 1, h, 0, E, E, h); p.drawImage(T, w - 1, 0, 1, h, E + w, E, E + 1, h); p.drawImage(FX2C[1], 0, E, pw, 1, 0, 0, pw, E); p.drawImage(FX2C[1], 0, E + h - 1, pw, 1, 0, E + h, pw, E + 1);
      x.clearRect(0, 0, w, h); for (let i = 0; i < K; i++) { const ox = Math.round((i / (K - 1) - 0.5) * Lp * Math.cos(th)), oy = Math.round((i / (K - 1) - 0.5) * Lp * Math.sin(th)); x.globalAlpha = 1 / (i + 1); x.drawImage(FX2C[1], (P - ox) * r, (P - oy) * r, w, h, 0, 0, w, h); } x.globalAlpha = 1; }
    else if (key === 'rgbsmear') { const d = Math.max(1, Math.round(f.a * 0.02 * mw)) * r, sg = Math.max(0.5, f.a * 0.012 * mw) * r, s = fx2Cv(1, w, h);
      for (const [col, dx] of [['#ff0000', -d], ['#00ff00', 0], ['#0000ff', d]]) { const t = fx2Cv(2, w, h); t.drawImage(T, 0, 0); t.globalCompositeOperation = 'multiply'; t.fillStyle = col; t.fillRect(0, 0, w, h); t.globalCompositeOperation = 'destination-in'; t.drawImage(T, 0, 0); s.globalCompositeOperation = 'lighter'; s.drawImage(FX2C[2], dx, 0); }
      x.clearRect(0, 0, w, h); x.drawImage(FX2C[1], 0, 0); x.globalAlpha = 0.5; x.filter = tlBlurFilter(sg, 0.01); x.drawImage(FX2C[1], 0, 0); x.filter = 'none'; x.globalAlpha = 1; }
    else if (key === 'glowedge' || key === 'streak') { const WW = 480, WH = Math.max(2, Math.round(WW * mh / mw / 2) * 2), s = fx2Cv(1, WW, WH); s.imageSmoothingQuality = 'high'; s.drawImage(T, 0, 0, WW, WH);
      const id = s.getImageData(0, 0, WW, WH), d = id.data, Y = new Float32Array(WW * WH); for (let i = 0, j = 0; i < d.length; i += 4, j++) Y[j] = Math.round(0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]);
      const V = new Uint8ClampedArray(WW * WH), at = (X, Yy) => Y[Math.min(WH - 1, Math.max(0, Yy)) * WW + Math.min(WW - 1, Math.max(0, X))];
      if (key === 'glowedge') for (let yy = 0; yy < WH; yy++) for (let X = 0; X < WW; X++) { const gx = -at(X - 1, yy - 1) - 2 * at(X - 1, yy) - at(X - 1, yy + 1) + at(X + 1, yy - 1) + 2 * at(X + 1, yy) + at(X + 1, yy + 1), gy = -at(X - 1, yy - 1) - 2 * at(X, yy - 1) - at(X + 1, yy - 1) + at(X - 1, yy + 1) + 2 * at(X, yy + 1) + at(X + 1, yy + 1); V[yy * WW + X] = Math.sqrt(gx * gx + gy * gy) * 2; }
      else for (let j = 0; j < Y.length; j++) { const t = Math.min(1, Math.max(0, (Y[j] - 153) / 102)); V[j] = Math.round(t * t * 255); }
      for (let i = 0, j = 0; i < d.length; i += 4, j++) { d[i] = d[i + 1] = d[i + 2] = V[j]; d[i + 3] = 255; } s.putImageData(id, 0, 0);
      const b = fx2Cv(2, WW, WH); b.filter = key === 'glowedge' ? `blur(${(1 + f.s * 6).toFixed(2)}px)` : tlBlurFilter(WW * (0.04 + 0.2 * f.s), 1); b.drawImage(FX2C[1], 0, 0); b.filter = 'none';
      const [cr, cg, cb] = fx2Hex(f.col || FX2_COLS[key][0]), gain = (key === 'glowedge' ? 1.6 : 2.2) * f.a, bd = b.getImageData(0, 0, WW, WH), q = bd.data;
      for (let i = 0; i < q.length; i += 4) { const v = q[i]; q[i] = v * cr / 255 * gain; q[i + 1] = v * cg / 255 * gain; q[i + 2] = v * cb / 255 * gain; q[i + 3] = 255; } b.putImageData(bd, 0, 0);
      x.globalCompositeOperation = 'lighter'; x.drawImage(FX2C[2], 0, 0, w, h); x.globalCompositeOperation = 'source-over'; }
    else if (key === 'rays') { const n = 4 + Math.round(f.sp * 12), im = fx2Tex('rays', '?n=' + n); if (!im) continue; const t = k / FPS, D = Math.ceil(Math.hypot(mw, mh) / 2) * 2;
      let ang, ox, oy, Dsz; if (f.m === 'top') { ang = 0.18 * Math.sin(t * (0.6 + 3 * f.s)); Dsz = Math.ceil(D * 1.6 / 2) * 2; ox = Math.floor((mw - Dsz) / 2); oy = -Math.floor(Dsz / 2) - Math.floor(mh / 10); }
      else { ang = t * (0.2 + 2.8 * f.s); Dsz = D; ox = Math.floor((mw - D) / 2); oy = Math.floor((mh - D) / 2); }
      const S2 = Math.max(2, Math.floor(Dsz / 2)) * r, s = fx2Cv(1, Math.round(S2), Math.round(S2));       // (turned at half size, like the export) s.translate(S2 / 2, S2 / 2); s.rotate(ang); s.drawImage(im, -S2 / 2, -S2 / 2, S2, S2); s.setTransform(1, 0, 0, 1, 0, 0);
      s.globalCompositeOperation = 'multiply'; s.fillStyle = f.col || '#ffffff'; s.fillRect(0, 0, S2, S2); s.globalCompositeOperation = 'destination-in'; s.save(); s.translate(S2 / 2, S2 / 2); s.rotate(ang); s.drawImage(im, -S2 / 2, -S2 / 2, S2, S2); s.restore();
      x.globalAlpha = Math.min(1, f.a); x.drawImage(FX2C[1], ox * r, oy * r, Dsz * r, Dsz * r); x.globalAlpha = 1; }
    else if (key === 'flicker' || key === 'expo') { const P = Math.round(4 + (1 - f.s) * 26), b = key === 'flicker' ? (fxh(f.seed, k, 0) < 0.08 + 0.6 * f.s ? 1 - f.a * 0.85 : 1) : 1 + f.a * 1.2 * Math.exp(-6 * (k % P) / P);
      if (Math.abs(b - 1) > 1e-4) { x.clearRect(0, 0, w, h); x.filter = `brightness(${b.toFixed(4)})`; x.drawImage(T, 0, 0); x.filter = 'none'; } }
    else if (key === 'invflash') { if (!fx2Hit(f, k, 2, 0.05, 0.5)[0]) continue; const s = fx2Cv(1, w, h); s.drawImage(T, 0, 0); s.globalCompositeOperation = 'difference'; s.fillStyle = '#fff'; s.fillRect(0, 0, w, h); s.globalCompositeOperation = 'destination-in'; s.drawImage(T, 0, 0);
      x.globalAlpha = Math.min(1, f.a); x.drawImage(FX2C[1], 0, 0); x.globalAlpha = 1; }
    else if (key === 'strobe') { const P = Math.round(2 + (1 - f.s) * 14); if (k % P) continue; x.globalAlpha = Math.min(1, f.a); x.fillStyle = f.col || '#ffffff'; x.fillRect(0, 0, w, h); x.globalAlpha = 1; }
    else if (key === 'blocks') { const n = 1 + Math.round(f.sp * 3), [on, kk] = fx2Hit(f, k, 3, 0.06, 0.5); if (!on) continue;
      const s = fx2Cv(1, w, h), md = f.m || 'neg';
      if (md === 'white') { s.fillStyle = '#fff'; s.fillRect(0, 0, w, h); }
      else if (md === 'neg') { s.drawImage(T, 0, 0); s.globalCompositeOperation = 'difference'; s.fillStyle = '#fff'; s.fillRect(0, 0, w, h); s.globalCompositeOperation = 'source-over'; }
      else { s.drawImage(T, 0, 0); const id = s.getImageData(0, 0, w, h), d = id.data; for (let i = 0; i < d.length; i += 4) { const v = Math.floor(Math.min(255, Math.round(0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2])) / 2 + 128); d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255; } s.putImageData(id, 0, 0); }
      for (let j = 0; j < n; j++) { const bw = Math.round((0.15 + 0.45 * fxh(f.seed, kk, 160 + j)) * mw), bh = Math.round((0.08 + 0.3 * fxh(f.seed, kk, 170 + j)) * mh), bx = Math.round(fxh(f.seed, kk, 180 + j) * (mw - bw)), by = Math.round(fxh(f.seed, kk, 190 + j) * (mh - bh));
        x.drawImage(FX2C[1], bx * r, by * r, bw * r, bh * r, bx * r, by * r, bw * r, bh * r); } }
    else if (key === 'squares') { const n = 2 + Math.round(f.sp * 10), [on, kk] = fx2Hit(f, k, 2, 0.1, 0.6); if (!on) continue; x.globalAlpha = Math.min(1, f.a); x.fillStyle = f.col || '#ffffff';
      for (let j = 0; j < n; j++) { if (!(fxh(f.seed, kk, 210 + j) < 0.75)) continue; const sz = Math.max(2, Math.round((0.01 + 0.035 * fxh(f.seed, 0, 200 + j)) * mw)); x.fillRect(Math.round(fxh(f.seed, kk, 220 + j) * (mw - sz)) * r, Math.round(fxh(f.seed, kk, 230 + j) * (mh - sz)) * r, sz * r, sz * r); } x.globalAlpha = 1; }
    else if (key === 'halftone') { const cell = Math.max(3, (3 + 21 * f.s) * mh / 1080), col = f.m === 'color', id = x.getImageData(0, 0, w, h), d = id.data, a = f.a, cc = cell * r;
      for (let y = 0; y < h; y++) for (let X = 0; X < w; X++) { const u = (X + 0.5 + y + 0.5) / 1.41421356 / cc, v = (X - y) / 1.41421356 / cc, fu = u - Math.floor(u) - 0.5, fv = v - Math.floor(v) - 0.5, P = Math.round(Math.min(1, Math.max(0, 1 - 1.5707963 * (fu * fu + fv * fv) / 0.5)) * 255), i = (y * w + X) * 4;
        const L = Math.round(0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]);
        for (let q = 0; q < 3; q++) { const A0 = col ? d[i + q] : L, ink = Math.min(255, Math.max(0, (A0 - P) * 6 + 128)); d[i + q] = d[i + q] * (1 - a) + ink * a; } }
      x.putImageData(id, 0, 0); }
    else if (key === 'grain') { const im = fx2Tex('grain'); if (!im) continue; const g = 1 + 2 * f.s, Tt = Math.max(16, Math.round(256 * g)), ox = Math.floor(fxh(f.seed, k, 1) * Tt), oy = Math.floor(fxh(f.seed, k, 2) * Tt), tp = Tt * r;
      x.globalCompositeOperation = 'overlay'; x.globalAlpha = Math.min(1, f.a * 0.6);
      for (let yy = -oy * r; yy < h; yy += tp) for (let xx = -ox * r; xx < w; xx += tp) x.drawImage(im, xx, yy, tp, tp);
      x.globalAlpha = 1; x.globalCompositeOperation = 'source-over'; }
    else if (key === 'dust') { const im = fx2Tex('dust'); if (!im || !(fxh(f.seed, k, 4) < 0.3 + 0.7 * f.s)) continue; const j = Math.min(7, Math.floor(fxh(f.seed, k, 3) * 8));
      x.globalAlpha = Math.min(1, f.a); x.drawImage(im, 0, j * 540, 960, 540, 0, 0, w, h); x.globalAlpha = 1; }
    else if (key === 'scan') { const per = Math.max(2, Math.round((2 + 10 * f.s) * mh / 1080)), th = Math.max(1, Math.round(per * 0.45)), oy = f.sp > 0.01 ? Math.floor(k * f.sp * per * 0.5) % per : 0;
      x.globalAlpha = Math.min(1, f.a); x.fillStyle = '#000'; for (let y = oy - per; y < mh; y += per) { const y0 = Math.max(0, y), y1 = Math.min(mh, y + th); if (y1 > y0) x.fillRect(0, y0 * r, w, (y1 - y0) * r); } x.globalAlpha = 1; }
  }
}
const TL_FXDEF = {
  slice: ['Slice Shift', 'bands of the picture jump sideways (glitch frames)', ['Amount', 'Frequency', 'Slices'], FXI('<path d="M3 6h12M9 12h12M3 18h10"/><path d="M15 6h6M3 12h4M15 18h6" stroke-dasharray="1 2"/>')],
  stretch: ['Pixel Stretch', 'one line of pixels smeared across a band', ['Amount', 'Frequency', 'Bands'], FXI('<path d="M4 8h4v8H4zM8 10h12M8 14h12"/>')],
  drip: ['Pixel Drip', 'pixels run down in streaks', ['Length', 'Frequency', 'Drips'], FXI('<path d="M6 4v9M11 4v14M16 4v6M20 4v11"/>')],
  wave: ['Wave Smear', 'a liquid sideways warp that moves', ['Amount', 'Speed', 'Waves'], FXI('<path d="M3 8c3-3 6 3 9 0s6 3 9 0M3 16c3-3 6 3 9 0s6 3 9 0"/>')],
  blocks: ['Block Glitch', 'rectangles flash negative, white or bleached', ['Intensity', 'Frequency', 'Blocks'], FXI('<rect x="3" y="4" width="10" height="7"/><rect x="11" y="13" width="10" height="7" fill="currentColor"/>')],
  squares: ['Glitch Squares', 'small squares flicker in', ['Opacity', 'Frequency', 'Squares'], FXI('<rect x="4" y="5" width="3" height="3"/><rect x="14" y="4" width="4" height="4"/><rect x="9" y="12" width="3" height="3"/><rect x="16" y="15" width="4" height="4"/><rect x="5" y="17" width="2" height="2"/>')],
  rgbsmear: ['RGB Smear', 'colour channels pulled apart and smeared', ['Amount'], FXI('<path d="M3 9h14M5 12h14M7 15h14"/>')],
  flicker: ['Flicker', 'random frames go dark', ['Darkness', 'Frequency'], FXI('<path d="M13 3L5 13h6l-1 8 8-10h-6z"/>')],
  strobe: ['Strobe', 'a flash every few frames', ['Opacity', 'Speed'], FXI('<circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>')],
  invflash: ['Invert Flash', 'random frames turn negative', ['Intensity', 'Frequency'], FXI('<circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 010 16z" fill="currentColor"/>')],
  expo: ['Exposure Pump', 'brightness kicks and settles, again and again', ['Intensity', 'Speed'], FXI('<path d="M3 18l4-10 3 6 3-9 3 7 2-4 3 10"/>')],
  streak: ['Light Streak', 'an anamorphic flare from the bright parts', ['Intensity', 'Length'], FXI('<path d="M2 12h20"/><circle cx="12" cy="12" r="2.5"/>')],
  rays: ['Light Rays', 'spinning spokes of light, or beams from the top', ['Intensity', 'Speed', 'Rays'], FXI('<path d="M12 12L4 4M12 12l8-8M12 12L4 20M12 12l8 8M12 12V2M12 12v10"/>')],
  glowedge: ['Glow Edges', 'the outlines glow in a colour', ['Intensity', 'Glow size'], FXI('<path d="M7 18c-2-6 1-12 5-13s6 6 5 13" /><path d="M5 20c-3-8 1-16 7-17s9 8 7 17" stroke-dasharray="2 2"/>')],
  scan: ['Scanlines', 'dark TV lines (Roll moves them)', ['Opacity', 'Spacing', 'Roll'], FXI('<path d="M3 6h18M3 10h18M3 14h18M3 18h18"/>')],
  halftone: ['Halftone', 'printed dots, sized by brightness', ['Mix', 'Dot size'], FXI('<circle cx="6" cy="6" r="2.5"/><circle cx="14" cy="6" r="1.8"/><circle cx="10" cy="12" r="2.2"/><circle cx="18" cy="12" r="1.2"/><circle cx="6" cy="18" r="1.4"/><circle cx="14" cy="18" r="2.5"/>')],
  grain: ['Film Grain', 'moving film noise', ['Amount', 'Size'], FXI('<path d="M5 6h.01M9 9h.01M14 5h.01M18 8h.01M7 13h.01M12 12h.01M17 14h.01M5 18h.01M10 17h.01M15 19h.01M19 18h.01" stroke-width="2.6"/>')],
  dust: ['Dust &amp; Scratches', 'old-film specks, hairs and scratches', ['Opacity', 'Frequency'], FXI('<path d="M8 3v18M16 3l-1 18"/><circle cx="12" cy="8" r="1"/><circle cx="5" cy="15" r="1"/><circle cx="19" cy="11" r="1"/>')],
  swirl: ['Swirl', 'twists the middle of the picture round', ['Amount', 'Size'], FXI('<path d="M12 12a2 2 0 102 2 4 4 0 10-4-4 6 6 0 116 6"/>')],
  bulge: ['Bulge / Pinch', 'magnifies or pinches the middle', ['Amount', 'Size'], FXI('<circle cx="12" cy="12" r="8"/><path d="M8 8c2 2 6 2 8 0M8 16c2-2 6-2 8 0"/>')],
  kaleido: ['Kaleidoscope', 'the picture mirrored four ways (or top to bottom)', [], FXI('<path d="M12 3v18M3 12h18"/><path d="M7 7l3 3M17 7l-3 3M7 17l3-3M17 17l-3-3"/>')],
  mtile: ['Mirror Tile', 'the picture tiled 2-4 times, mirrored', ['Tiles'], FXI('<rect x="3" y="3" width="8" height="8"/><rect x="13" y="3" width="8" height="8"/><rect x="3" y="13" width="8" height="8"/><rect x="13" y="13" width="8" height="8"/><path d="M12 3v18M3 12h18" stroke-dasharray="1 2"/>')],
  depix: ['Depixelate', 'starts as big blocks and blur, resolves to sharp', ['Block size', 'Duration'], FXI('<rect x="3" y="3" width="9" height="9"/><rect x="14" y="3" width="3" height="3"/><rect x="18" y="3" width="3" height="3"/><path d="M14 14h7v7h-7z"/>')],
  defocus: ['Defocus', 'lens blur; Pulse makes it hit and clear again', ['Amount', 'Pulse'], FXI('<circle cx="12" cy="12" r="7" stroke-dasharray="2 2"/><circle cx="12" cy="12" r="3"/>')],
  dirblur: ['Directional Blur', 'a motion smear at an angle', ['Length', '', 'Angle'], FXI('<path d="M4 16L16 4M8 20L20 8M3 11L11 3"/>')],
  duotone: ['Duotone', 'two colours, shadows to highlights', ['Intensity'], FXI('<circle cx="9" cy="10" r="6"/><circle cx="15" cy="14" r="6"/>')],
  keepcol: ['Keep One Colour', 'everything grey except one colour', ['Intensity', 'Range'], FXI('<circle cx="9" cy="10" r="6"/><circle cx="15" cy="14" r="6"/>')],
  hkbw: ['High-key B&amp;W', 'bright, clean black and white', ['Intensity'], FXI('<circle cx="9" cy="10" r="6"/><circle cx="15" cy="14" r="6"/>')],
  noir: ['Noir', 'hard, crushed black and white', ['Intensity'], FXI('<circle cx="9" cy="10" r="6"/><circle cx="15" cy="14" r="6"/>')],
  coldfade: ['Cold Fade', 'washed out, blue, lifted blacks', ['Intensity'], FXI('<circle cx="9" cy="10" r="6"/><circle cx="15" cy="14" r="6"/>')],
  bluemono: ['Blue Mono', 'blue monochrome, reds kept', ['Intensity'], FXI('<circle cx="9" cy="10" r="6"/><circle cx="15" cy="14" r="6"/>')],
  warmfilm: ['Warm Film', 'sepia film warmth', ['Intensity'], FXI('<circle cx="9" cy="10" r="6"/><circle cx="15" cy="14" r="6"/>')],
  tealorange: ['Teal &amp; Orange', 'the blockbuster look', ['Intensity'], FXI('<circle cx="9" cy="10" r="6"/><circle cx="15" cy="14" r="6"/>')],
  bleach: ['Bleach Bypass', 'silvery, contrasty, low colour', ['Intensity'], FXI('<circle cx="9" cy="10" r="6"/><circle cx="15" cy="14" r="6"/>')],
  neon: ['Neon Split', 'magenta shadows, cyan highlights', ['Intensity'], FXI('<circle cx="9" cy="10" r="6"/><circle cx="15" cy="14" r="6"/>')],
  pastel: ['Pastel Dream', 'soft, light, low contrast', ['Intensity'], FXI('<circle cx="9" cy="10" r="6"/><circle cx="15" cy="14" r="6"/>')],
  night: ['Night', 'dark moonlit blue', ['Intensity'], FXI('<circle cx="9" cy="10" r="6"/><circle cx="15" cy="14" r="6"/>')],
  thresh: ['Threshold', 'hard black and white (or negative)', ['Intensity', 'Level'], FXI('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M12 5v14" /><path d="M12 5h9v14h-9z" fill="currentColor"/>')],
  posterize: ['Posterize Time', 'hold sampled frames at a lower frame rate without changing clip speed', [], FXI('<path d="M4 5h16v14H4zM8 5v14M16 5v14M4 10h16M4 14h16"/>')],
  mosaic: ['Mosaic / Pixelate', 'reduce image detail into adjustable blocks while retaining transparency', ['Intensity'], FXI('<rect x="3" y="3" width="8" height="8"/><rect x="13" y="3" width="8" height="8"/><rect x="3" y="13" width="8" height="8"/><rect x="13" y="13" width="8" height="8"/>')],
  glitch: ['Glitch', 'digital RGB bursts', ['Intensity', 'Speed'], FXI('<path d="M4 7h9M11 12h9M4 17h7M15 7h5M4 12h4M14 17h6"/>')],
  vhs: ['VHS', 'tape colours, scanlines, grain', ['Intensity'], FXI('<rect x="3" y="6" width="18" height="12" rx="2.5"/><circle cx="8.5" cy="12" r="2"/><circle cx="15.5" cy="12" r="2"/>')],
  shake: ['Shake', 'handheld camera shake', ['Intensity', 'Speed'], FXI('<rect x="7" y="7" width="10" height="10" rx="2"/><path d="M3 9v6M21 9v6M9 3h6M9 21h6"/>')],
  pulse: ['Pulse', 'a zoom punch that repeats', ['Intensity', 'Speed'], FXI('<circle cx="12" cy="12" r="3"/><circle cx="12" cy="12" r="8" stroke-dasharray="3 3"/>')],
  leak: ['Light Leak', 'warm glow drifting in and out', ['Intensity', 'Speed'], FXI('<circle cx="7" cy="7" r="3"/><path d="M12 5l8-1M11 10l9 3M8 12l4 8M5 12l-1 8"/>')],
  zblur: ['Zoom Blur', 'radial speed blur', ['Intensity'], FXI('<circle cx="12" cy="12" r="2.5"/><path d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M18.4 5.6l-2.8 2.8M8.4 15.6l-2.8 2.8"/>')],
  rgb: ['RGB Split', 'chromatic colour fringes', ['Intensity'], FXI('<circle cx="9" cy="10" r="5"/><circle cx="15" cy="10" r="5"/><circle cx="12" cy="15" r="5"/>')],
  bars: ['Cinematic Bars', 'letterbox top and bottom', ['Size'], FXI('<rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M3 8.5h18M3 15.5h18"/>')],
  mirror: ['Flip Horizontal', 'flip left to right', [], FXI('<path d="M12 3v18M8 7l-4 5 4 5zM16 7l4 5-4 5z"/>')],
  flipv: ['Flip Vertical', 'upside down', [], FXI('<path d="M3 12h18M7 8l5-4 5 4zM7 16l5 4 5-4z"/>')],
  kmirror: ['Mirror', 'the left half reflected', [], FXI('<path d="M12 3v18" stroke-dasharray="2 3"/><path d="M9 7H5v10h4M15 7h4v10h-4"/>')],
  sharp: ['Sharpen', 'crisper edges and detail', ['Intensity'], FXI('<path d="M12 3l8 16H4z"/><path d="M12 9v5"/>')],
  chroma: ['Chromatic Aberration', 'lens colour fringes from the centre', ['Intensity'], FXI('<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="3.5"/><path d="M2 12h3M19 12h3"/>')],
  bloom: ['Bloom / Glow', 'bright parts glow softly', ['Intensity'], FXI('<circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"/>')],
  vig: ['Vignette', 'dark corners', ['Intensity'], FXI('<rect x="3" y="5" width="18" height="14" rx="3"/><ellipse cx="12" cy="12" rx="5.5" ry="4"/>')],
  wiggle: ['Wiggle', 'rocks left and right', ['Intensity', 'Speed'], FXI('<path d="M3 12c2-6 4-6 6 0s4 6 6 0 4-6 6 0"/>')],
  gkey: ['Green Screen', 'removes one colour (chroma key)', ['Threshold', 'Softness', 'Spill Suppression'], FXI('<rect x="3" y="5" width="18" height="14" rx="2.5"/><circle cx="12" cy="10.5" r="2.4"/><path d="M7.5 19c.6-3 2.4-4.5 4.5-4.5s3.900 1.500 4.500 4.500"/>')],
  mblur: ['Motion Blur', 'smears the clip while its keyframes move it', ['Intensity'], FXI('<rect x="11" y="7" width="10" height="10" rx="2"/><path d="M3 9h5M2 12h6M3 15h5"/>')],
};
const TL_FXORDER = ['mirror', 'flipv', 'gkey', 'kmirror', 'mosaic', 'zblur', 'sharp', 'rgb', 'chroma', 'glitch', 'vhs', 'bloom', 'leak', 'vig', 'bars', 'mblur', 'shake', 'pulse', 'wiggle', 'posterize', ...FX2_ALL];
const TL_FXSRC = ['mirror', 'flipv', 'gkey', 'kmirror', 'mosaic', 'zblur', 'sharp', 'rgb', 'chroma', 'glitch', 'vhs', 'bloom', 'leak', 'vig', 'bars', ...FX2_ALL];
let TLFX_K = null;                       // the frame being drawn, while a layer's effects are on
function tlFx(c, t) { const L = c.fx; if (!L || !L.length) return null; const e = L.find(x => x.t === t && x.on !== false); if (!e) return null;
  if (e.win && TLFX_K != null && t !== 'mblur' && !e.win.some(w => TLFX_K >= w[0] && TLFX_K <= w[1])) return null;       // (only on some frames)
  if (t === 'posterize') return { fps: clamp(Math.round(+e.fps || 12), 1, FPS) };
  if (t === 'mosaic') return { a: clamp(+e.a || 0, 0, 100) / 100, block: clamp(+e.block || 12, 2, 96) };
  if (FX2_ALL.includes(t)) { const ms = FX2_MODES[t]; return { a: clamp(+e.a || 0, 0, 100) / 100, s: clamp(+e.s || 0, 0, 100) / 100, sp: clamp(e.sp == null ? 50 : +e.sp, 0, 100) / 100, seed: Math.round(clamp(+e.seed || 1, 0, 1e9)),
    m: ms ? (ms.some(q => q[0] === e.m) ? e.m : ms[0][0]) : undefined, col: /^#[0-9a-f]{6}$/i.test(e.col || '') ? e.col : undefined, col2: /^#[0-9a-f]{6}$/i.test(e.col2 || '') ? e.col2 : undefined }; }
  return e.win ? { a: clamp(+e.a || 0, 0, 100) / 100, s: clamp(+e.s || 0, 0, 100) / 100, win: e.win } : { a: clamp(+e.a || 0, 0, 100) / 100, s: clamp(+e.s || 0, 0, 100) / 100 }; }
const tlFxOk = c => !!c && !c.text && !c.audioOnly && tlMediaOf(c) && tlMediaOf(c).kind !== 'audio';
function tlFxAdd(c, t) {
  if (!tlFxOk(c)) { toast('Effects go on video clips, pictures, GIFs and Adjustment Layers.', 'bad'); return false; }
  if (c.adj && t === 'gkey') { toast('Green Screen goes on the clip that has the green background, not on an Adjustment Layer.', 'bad'); return false; }
  tlPush(); c.fx = c.fx || []; const e = c.fx.find(x => x.t === t);
  if (e) { e.on = true; delete e.win; } else c.fx.push(t === 'gkey' ? { t, on: true, a: 50, s: 25, sp: 50, col: '#00ff00' } : t === 'posterize' ? { t, on: true, fps: 12 } : t === 'mosaic' ? { t, on: true, a: 100, block: 12 } : { t, on: true, a: t === 'bars' ? 65 : FX2_LOOKS.includes(t) ? 100 : 50, s: t === 'defocus' ? 0 : 50, ...fx2Defaults(t) });
  TL.sel = c.id; tlRTab('ec'); tlChanged(); toast(`<b>${TL_FXDEF[t][0]}</b> added. Its sliders are in Effect Controls.`, 'ok'); return true;
}
function tlRTab(t) { $('#tl-rtabs').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.t === t));
  $('#tl-fxbody').classList.toggle('hidden', t !== 'ec'); $('#tl-libbody').classList.toggle('hidden', t !== 'lib'); $('#tl-fx-clip').classList.toggle('hidden', t !== 'ec');
  $('#tl-voicebody').classList.toggle('hidden', t !== 'voice'); TL.rtab = t; if (typeof vxSync === 'function') vxSync(); }
$('#tl-rtabs').onclick = e => { const b = e.target.closest('button'); if (b) tlRTab(b.dataset.t); };
function tlPaintLib() { const c = tlSelClip(); $('#tl-fxlib').querySelectorAll('.fxchip').forEach(b => b.classList.toggle('has', !!(c && (c.fx || []).some(e => e.t === b.dataset.fx && e.on !== false)))); }
/* ---- the library: effects, one-click motion (they write ordinary keyframes), transitions for a cut, text styles, graphics, sounds ---- */
const E_ = {                       // easing curves used by the presets
  outCubic: q => 1 - Math.pow(1 - q, 3), inCubic: q => q * q * q, inOut: q => 0.5 - 0.5 * Math.cos(Math.PI * q), outExpo: q => q >= 1 ? 1 : 1 - Math.pow(2, -10 * q),
  outBack: q => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(q - 1, 3) + c1 * Math.pow(q - 1, 2); }, inBack: q => { const c1 = 1.70158, c3 = c1 + 1; return c3 * q * q * q - c1 * q * q; },
  spring: q => q >= 1 ? 1 : 1 - Math.exp(-6.5 * q) * Math.cos(2 * Math.PI * 1.7 * q),
  outBounce: q => { const n = 7.5625, d = 2.75; if (q < 1 / d) return n * q * q; if (q < 2 / d) return n * (q -= 1.5 / d) * q + 0.75; if (q < 2.5 / d) return n * (q -= 2.25 / d) * q + 0.9375; return n * (q -= 2.625 / d) * q + 0.984375; } };
/* write keyframes for one property over local frames [k0, k1]: fn(q 0..1, k) -> value. Keys already outside that span stay. */
function tlKeys(c, prop, k0, k1, fn, step) {
  k0 = clamp(Math.round(k0), 0, c.dur - 1); k1 = clamp(Math.round(k1), k0, c.dur - 1); step = step || 1;
  const keep = (c.kf[prop] || []).filter(e => e[0] < k0 || e[0] > k1), out = [];
  for (let k = k0; k <= k1; k += step) out.push([k, fn((k - k0) / Math.max(1, k1 - k0), k)]);
  if (out[out.length - 1][0] !== k1) out.push([k1, fn(1, k1)]);
  c.kf[prop] = keep.concat(out).sort((a, b) => a[0] - b[0]);
}
const tlBaseV = (c, prop, k) => JSON.parse(JSON.stringify(tlVal(c, prop, k)));
function tlScaleKeys(c, k0, k1, mul, step) { for (const pr of [...new Set(tlScaleProps(c))]) { const b = tlAnimated(c, pr) ? null : c.p[pr]; tlKeys(c, pr, k0, k1, (q, k) => Math.round((b == null ? tlVal(c, pr, k) : b) * mul(q, k) * 100) / 100, step); } }
function tlPosKeys(c, k0, k1, off, step) { const b = tlAnimated(c, 'pos') ? null : c.p.pos.slice(); tlKeys(c, 'pos', k0, k1, (q, k) => { const p0 = b || tlVal(c, 'pos', k), o = off(q, k); return [Math.round((p0[0] + o[0]) * 10) / 10, Math.round((p0[1] + o[1]) * 10) / 10]; }, step); }
function tlNumKeys(c, prop, k0, k1, fn, step) { const b = tlAnimated(c, prop) ? null : c.p[prop]; tlKeys(c, prop, k0, k1, (q, k) => Math.round(fn(q, b == null ? tlVal(c, prop, k) : b, k) * 100) / 100, step); }
const tlHere = c => { const f = tlFrame(); return f >= c.start && f < c.start + c.dur - 2 ? f - c.start : 0; };
const tlRnd = seed => () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296 - 0.5; };
function tlFxEnsure(c, t, a, win) {      // win = [first, last] local frame: the effect is only for that stretch (a transition's motion blur)
  if (!tlFxOk(c)) return; c.fx = c.fx || []; const e = c.fx.find(x => x.t === t); const w = win ? [[Math.max(0, Math.round(win[0])), Math.max(0, Math.round(win[1]))]] : null;
  if (e) { const wasOn = e.on !== false; e.on = true; e.a = Math.max(e.a, a); if (!w) delete e.win; else if (e.win) e.win = tlWinMerge(e.win.concat(w)); else if (!wasOn) e.win = w; }
  else c.fx.push(w ? { t, on: true, a, s: 50, win: w } : { t, on: true, a, s: 50 });
}
function tlWinMerge(ws) { const a = ws.filter(w => w[1] >= w[0]).sort((p, q) => p[0] - q[0]), o = []; for (const w of a) { const l = o[o.length - 1]; if (l && w[0] <= l[1] + 1) l[1] = Math.max(l[1], w[1]); else o.push([w[0], w[1]]); } return o.slice(0, 96); }
function tlWinIn(f, k) { return !f.win || f.win.some(w => k >= w[0] - 1 && k <= w[1] + 1); }
/* [name, hint, icon path, what it does(c)]  -  every one only writes keyframes / adds an effect, so it can be edited or removed afterwards */
const TL_PRESETS = {
  /* Modern YT */
  punch: ['Punch-In', 'snaps to 115% and settles back', 'M12 5v14M5 12h14', c => { const k = tlHere(c); tlScaleKeys(c, k, k + 14, (q, kk) => kk - k <= 4 ? 1 + 0.15 * E_.outCubic((kk - k) / 4) : 1.15 - 0.15 * E_.outCubic((kk - k - 4) / 10)); }],
  szoom: ['Smooth Zoom', '100% to 120% across the clip', 'M4 20l6-6M14 4h6v6M20 4l-8 8', c => tlScaleKeys(c, 0, c.dur - 1, q => 1 + 0.2 * E_.inOut(q), Math.max(1, Math.ceil(c.dur / 40)))],
  whipl: ['Whip Pan (from right)', 'flies in with heavy motion blur', 'M20 12H6M10 7l-5 5 5 5', c => { const W = tlW(); tlPosKeys(c, 0, 9, q => [W * 0.9 * (1 - E_.outExpo(q)), 0]); tlFxEnsure(c, 'mblur', 100, [0, 9]); }],
  whipr: ['Whip Pan (from left)', 'flies in with heavy motion blur', 'M4 12h14M14 7l5 5-5 5', c => { const W = tlW(); tlPosKeys(c, 0, 9, q => [-W * 0.9 * (1 - E_.outExpo(q)), 0]); tlFxEnsure(c, 'mblur', 100, [0, 9]); }],
  sshake: ['Screen Shake', 'a hard jolt that dies away', 'M7 7h10v10H7zM3 9v6M21 9v6', c => { const k = tlHere(c), R = tlRnd(c.start * 31 + k + 7), A = tlW() * 0.022, n = 14;
    tlPosKeys(c, k, k + n, (q, kk) => kk === k || kk === k + n ? [0, 0] : [R() * 2 * A * (1 - q), R() * 2 * A * (1 - q)]); tlScaleKeys(c, k, k + n, q => 1 + 0.07 * Math.sin(Math.PI * Math.min(1, q * 1.15))); }],
  poptext: ['Pop-Up Text', 'springs up with a bounce, thick outline', 'M5 6h14M12 6v13M8 19h8', c => { if (!c.text) return 'text';
    c.text.ol = { on: true, w: Math.max(8, Math.round(c.text.size * 0.12)), color: '#000000', pos: 'outside' }; c.anim.in = { type: 'none', dur: 0.4 }; tlTxDirty(c);
    tlScaleKeys(c, 0, 20, q => Math.max(0.02, E_.spring(q))); tlNumKeys(c, 'opacity', 0, 3, (q, b) => b * q); }],
  /* Motion */
  kenburns: ['Ken Burns', 'a slow push-in that drifts', 'M4 6h16v12H4zM9 10h6v4H9z', c => { const st = Math.max(1, Math.ceil(c.dur / 30)); tlScaleKeys(c, 0, c.dur - 1, q => 1.08 + 0.14 * q, st); tlPosKeys(c, 0, c.dur - 1, q => [tlW() * 0.03 * (0.5 - q), tlH() * 0.02 * (0.5 - q)], st); }],
  kenout: ['Ken Burns (pull out)', 'starts close and eases back', 'M4 6h16v12H4zM7 9h10v6H7z', c => { const st = Math.max(1, Math.ceil(c.dur / 30)); tlScaleKeys(c, 0, c.dur - 1, q => 1.22 - 0.14 * q, st); }],
  camshake: ['Camera Shake', 'handheld shake for the whole clip', 'M7 7h10v10H7zM3 9v6M21 9v6M9 3h6M9 21h6', c => { if (!tlFxOk(c)) return 'video'; tlFxEnsure(c, 'shake', 35); }],
  /* Animate in */
  popin: ['Pop In', 'springs in from nothing', 'M12 12m-3 0a3 3 0 106 0 3 3 0 10-6 0M12 3v3M12 18v3M3 12h3M18 12h3', c => { tlScaleKeys(c, 0, 18, q => Math.max(0.02, E_.spring(q))); tlNumKeys(c, 'opacity', 0, 3, (q, b) => b * q); }],
  slidel: ['Slide In (from left)', 'overshoots and settles', 'M4 12h13M13 7l5 5-5 5', c => tlPosKeys(c, 0, 14, q => [-tlW() * 0.7 * (1 - E_.outBack(q)), 0])],
  slider: ['Slide In (from right)', 'overshoots and settles', 'M20 12H7M11 7l-5 5 5 5', c => tlPosKeys(c, 0, 14, q => [tlW() * 0.7 * (1 - E_.outBack(q)), 0])],
  slideu: ['Slide In (from below)', 'overshoots and settles', 'M12 20V7M7 11l5-5 5 5', c => tlPosKeys(c, 0, 14, q => [0, tlH() * 0.7 * (1 - E_.outBack(q))])],
  dropin: ['Drop In', 'falls from the top and bounces', 'M12 4v13M7 13l5 5 5-5M5 21h14', c => tlPosKeys(c, 0, 22, q => [0, -tlH() * 0.9 * (1 - E_.outBounce(q))])],
  spinin: ['Spin In', 'twirls in while it grows', 'M20 12a8 8 0 11-3-6.2M20 4v5h-5', c => { tlNumKeys(c, 'rot', 0, 14, (q, b) => b - 200 * (1 - E_.outCubic(q))); tlScaleKeys(c, 0, 14, q => Math.max(0.02, E_.outBack(q))); }],
  zoomin: ['Zoom In', 'lands from large, fading in', 'M4 4h6M4 4v6M20 20h-6M20 20v-6M9 9l6 6', c => { tlScaleKeys(c, 0, 10, q => 1.7 - 0.7 * E_.outCubic(q)); tlNumKeys(c, 'opacity', 0, 6, (q, b) => b * q); }],
  fadein: ['Fade In', 'half a second', 'M4 12a8 8 0 0116 0', c => tlNumKeys(c, 'opacity', 0, 14, (q, b) => b * q)],
  /* Animate out */
  popout: ['Pop Out', 'shrinks away with a little wind-up', 'M8 8l8 8M16 8l-8 8', c => { const e = c.dur - 1; tlScaleKeys(c, e - 9, e, q => Math.max(0.02, 1 - E_.inBack(q))); }],
  slideoutl: ['Slide Out (to left)', 'accelerates off screen', 'M20 12H7M11 7l-5 5 5 5', c => { const e = c.dur - 1; tlPosKeys(c, e - 10, e, q => [-tlW() * 1.1 * E_.inCubic(q), 0]); }],
  slideoutr: ['Slide Out (to right)', 'accelerates off screen', 'M4 12h13M13 7l5 5-5 5', c => { const e = c.dur - 1; tlPosKeys(c, e - 10, e, q => [tlW() * 1.1 * E_.inCubic(q), 0]); }],
  fadeout: ['Fade Out', 'half a second', 'M4 12a8 8 0 0016 0', c => { const e = c.dur - 1; tlNumKeys(c, 'opacity', e - 14, e, (q, b) => b * (1 - q)); }],
  /* Loops */
  float: ['Float', 'bobs gently up and down', 'M3 14c3-4 6-4 9 0s6 4 9 0', c => tlPosKeys(c, 0, c.dur - 1, (q, k) => [0, tlH() * 0.012 * Math.sin(2 * Math.PI * k / 60)], Math.max(3, Math.ceil(c.dur / 160)))],
  swing: ['Swing', 'sways like a hanging sign', 'M12 3v5M6 8h12l-2 11H8z', c => tlNumKeys(c, 'rot', 0, c.dur - 1, (q, b, k) => b + 6 * Math.sin(2 * Math.PI * k / 48) * Math.exp(-k / 150), Math.max(3, Math.ceil(c.dur / 160)))],
  beat: ['Heartbeat', 'a small pulse every second', 'M3 12h4l2-5 4 10 2-5h6', c => tlScaleKeys(c, 0, c.dur - 1, (q, k) => 1 + 0.06 * Math.exp(-5 * (k % 30) / 30), Math.max(2, Math.ceil(c.dur / 200)))],
};
/* transitions: dropped on a clip, they shape the CUT AT ITS START (the clip before it on the same track + this one). Keyframes on both. */
function tlPrev(c) { return TL.clips.find(x => x.track === c.track && x.id !== c.id && Math.abs(x.start + x.dur - c.start) <= 1 && !x.audioOnly) || null; }
const TL_TRANSI = {
  tzoom: ['Zoom Punch', 'punches in, cuts, settles', 'M12 5v14M5 12h14M4 4l3 3M20 20l-3-3', (A, B, n) => { if (A) { const e = A.dur - 1; tlScaleKeys(A, e - n, e, q => 1 + 0.4 * E_.inCubic(q)); tlFxEnsure(A, 'mblur', 70, [A.dur - 1 - 2 * n, A.dur - 1]); } tlScaleKeys(B, 0, n, q => 1.4 - 0.4 * E_.outCubic(q)); tlFxEnsure(B, 'mblur', 70, [0, 2 * n]); }],
  twhipl: ['Whip Left', 'both shots whip to the left', 'M20 12H6M10 7l-5 5 5 5', (A, B, n) => tlWhip(A, B, n, -1, 0)],
  twhipr: ['Whip Right', 'both shots whip to the right', 'M4 12h14M14 7l5 5-5 5', (A, B, n) => tlWhip(A, B, n, 1, 0)],
  twhipu: ['Whip Up', 'both shots whip upwards', 'M12 20V6M7 10l5-5 5 5', (A, B, n) => tlWhip(A, B, n, 0, -1)],
  twhipd: ['Whip Down', 'both shots whip downwards', 'M12 4v14M7 14l5 5 5-5', (A, B, n) => tlWhip(A, B, n, 0, 1)],
  tspin: ['Spin', 'twists out and untwists in', 'M20 12a8 8 0 11-3-6.2M20 4v5h-5', (A, B, n) => { if (A) { const e = A.dur - 1; tlNumKeys(A, 'rot', e - n, e, (q, b) => b + 40 * E_.inCubic(q)); tlScaleKeys(A, e - n, e, q => 1 + 0.7 * E_.inCubic(q)); tlFxEnsure(A, 'mblur', 60, [A.dur - 1 - 2 * n, A.dur - 1]); }
    tlNumKeys(B, 'rot', 0, n, (q, b) => b - 40 * (1 - E_.outCubic(q))); tlScaleKeys(B, 0, n, q => 1.7 - 0.7 * E_.outCubic(q)); tlFxEnsure(B, 'mblur', 60, [0, 2 * n]); }],
  tdip: ['Dip to Black', 'fades out, fades in', 'M4 6h16v12H4z', (A, B, n) => { if (A) { const e = A.dur - 1; tlNumKeys(A, 'opacity', e - n, e, (q, b) => b * (1 - q)); } tlNumKeys(B, 'opacity', 0, n, (q, b) => b * q); }],
  tshake: ['Shake Cut', 'the cut lands with a jolt', 'M7 7h10v10H7zM3 9v6M21 9v6', (A, B, n) => { const R = tlRnd(B.start * 17 + 3), W = tlW() * 0.03;
    if (A) { const e = A.dur - 1; tlPosKeys(A, e - n, e, q => [R() * 2 * W * q, R() * 2 * W * q]); tlScaleKeys(A, e - n, e, q => 1 + 0.08 * q); }
    tlPosKeys(B, 0, n + 4, (q, k) => k === n + 4 ? [0, 0] : [R() * 2 * W * (1 - q), R() * 2 * W * (1 - q)]); tlScaleKeys(B, 0, n + 4, q => 1.08 - 0.08 * q); }],
  tzout: ['Zoom Out', 'falls away, the next lands from close', 'M4 4h6v6M20 20h-6v-6M10 4L4 10M14 20l6-6', (A, B, n) => { if (A) { const e = A.dur - 1; tlScaleKeys(A, e - n, e, q => 1 - 0.35 * E_.inCubic(q)); tlNumKeys(A, 'opacity', e - n, e, (q, b) => b * (1 - E_.inCubic(q))); }
    tlScaleKeys(B, 0, n, q => 1.5 - 0.5 * E_.outCubic(q)); tlFxEnsure(B, 'mblur', 60, [0, 2 * n]); }],
};
function tlWhip(A, B, n, dx, dy) {        // 125% so no edge shows, an eased shove the same way on both sides of the cut, heavy motion blur
  const W = tlW() * 0.12 * dx, H = tlH() * 0.12 * dy;
  if (A) { const e = A.dur - 1; tlScaleKeys(A, e - 2 * n, e, q => 1 + 0.25 * Math.min(1, q * 2)); tlPosKeys(A, e - n, e, q => [W * E_.inCubic(q), H * E_.inCubic(q)]); tlFxEnsure(A, 'mblur', 100, [A.dur - 1 - 2 * n, A.dur - 1]); }
  tlScaleKeys(B, 0, 2 * n, q => 1.25 - 0.25 * Math.max(0, q * 2 - 1)); tlPosKeys(B, 0, n, q => [-W * (1 - E_.outCubic(q)), -H * (1 - E_.outCubic(q))]); tlFxEnsure(B, 'mblur', 100, [0, 2 * n]);
}
const TL_SFXI = [['whoosh', 'Whoosh'], ['whoosh_fast', 'Fast whoosh'], ['swipe', 'Swipe'], ['pop', 'Pop'], ['click', 'Click'], ['ding', 'Ding'], ['boom', 'Boom / impact'], ['riser', 'Riser'], ['glitch', 'Glitch zap'], ['camera', 'Camera shutter']];
/* text styles + graphics seen in long-form videos: they make a new layer at the playhead, already animated */
const TL_TEXTI = {
  nametag: ['Name Tag', 'bold name with a thick outline, pops in', { text: 'NAME HERE', y: 0.8, size: 0.105, color: '#ffffff', ol: 0.13, pre: 'popin' }],
  subtitle: ['Subtitle', 'yellow caption at the bottom', { text: 'Your subtitle goes here', y: 0.9, size: 0.05, color: '#ffe14a', ol: 0.12, pre: 'fadein', font: 'Arial' }],
  bigstat: ['Big Number', 'a huge stat that lands hard', { text: '61%', y: 0.42, size: 0.3, color: '#ff3b30', ol: 0.05, pre: 'zoomin' }],
  label: ['Label', 'a small pointer label, slides in', { text: 'My label', y: 0.2, size: 0.07, color: '#ffe14a', ol: 0.14, pre: 'slideu' }],
  title3d: ['Glow Title', 'white title with a soft glow', { text: 'YOUR TITLE', y: 0.5, size: 0.12, color: '#ffffff', glow: true, pre: 'popin' }],
};
const TL_GFX = {                   // drawn here, added to the bin as PNGs (so they are ordinary picture clips you can keyframe)
  arrow: ['Arrow', g => { g.lineWidth = 46; g.beginPath(); g.moveTo(70, 256); g.lineTo(380, 256); g.stroke(); g.beginPath(); g.moveTo(300, 150); g.lineTo(442, 256); g.lineTo(300, 362); g.stroke(); }],
  carrow: ['Curved Arrow', g => { g.lineWidth = 40; g.beginPath(); g.moveTo(80, 120); g.bezierCurveTo(150, 380, 300, 420, 410, 330); g.stroke(); g.beginPath(); g.moveTo(330, 250); g.lineTo(425, 322); g.lineTo(330, 420); g.stroke(); }],
  ring: ['Circle Highlight', g => { g.lineWidth = 30; g.beginPath(); g.ellipse(256, 256, 200, 150, -0.08, 0.3, Math.PI * 2 + 0.75); g.stroke(); }, '#ff3b30'],
  underline: ['Underline', g => { g.lineWidth = 30; g.beginPath(); g.moveTo(50, 250); g.bezierCurveTo(170, 215, 330, 290, 462, 240); g.stroke(); g.beginPath(); g.moveTo(110, 300); g.bezierCurveTo(220, 280, 320, 320, 420, 292); g.stroke(); }, '#ffe14a'],
  pin: ['Location Pin', g => { g.lineWidth = 30; g.beginPath(); g.moveTo(256, 470); g.bezierCurveTo(120, 300, 110, 240, 110, 200); g.arc(256, 200, 146, Math.PI, 0); g.bezierCurveTo(402, 240, 392, 300, 256, 470); g.closePath(); g.fill(); g.stroke(); g.globalCompositeOperation = 'destination-out'; g.beginPath(); g.arc(256, 200, 56, 0, 7); g.fill(); g.globalCompositeOperation = 'source-over'; }, '#ff3b30'],
  badge: ['Notification Badge', g => { g.beginPath(); g.arc(256, 256, 190, 0, 7); g.fill(); g.fillStyle = '#fff'; g.font = '900 250px Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('1', 256, 270); }, '#ff3b30'],
  burst: ['Star Burst', g => { g.beginPath(); for (let i = 0; i < 24; i++) { const a = i / 24 * Math.PI * 2, r = i % 2 ? 150 : 236; g[i ? 'lineTo' : 'moveTo'](256 + r * Math.cos(a), 256 + r * Math.sin(a)); } g.closePath(); g.fill(); }, '#ffe14a'],
};
const TR3_ICON = { cube: 'M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8', flip: 'M12 3v18M9 7L4 9v6l5 2zM15 7l5 2v6l-5 2z', squeeze: 'M4 6v12M20 6v12M7 12h3M14 12h3M9 10l2 2-2 2M15 10l-2 2 2 2',
  radial: 'M12 12V4a8 8 0 11-8 8z', star: 'M12 3l2.600 5.600 6.100.700-4.500 4.200 1.200 6L12 16.500 6.600 19.500l1.200-6L3.300 9.300l6.100-.700z', diamond: 'M12 3l8 9-8 9-8-9z',
  mgspark: 'M12 3v5M12 16v5M3 12h5M16 12h5M6 6l3 3M15 15l3 3M18 6l-3 3M9 15l-3 3', mgstar: 'M12 2l3 6.500 7 .800-5.200 4.800 1.400 7L12 17.500 5.800 21.100l1.400-7L2 9.300l7-.800z', mgleak: 'M7 8a3 3 0 100 .100M11 6l9-2M12 9l8 3M10 12l5 8', mslam: 'M4 20h16M12 3v11M7 10l5 5 5-5', mlines: 'M12 12L3 4M12 12l9-8M12 12L2 13M12 12l10 1M12 12L6 21M12 12l6 9M12 12V2', mimpact: 'M3 5h18v14H3zM12 5v14M12 5h9v14h-9z' };
/* Manga Motion: presets made for still panels */
function tlSpeedLines(c) {            // a picture of white speed lines (made here, once per frame size) laid over the clip, jittering every 2 frames
  const W = tlW(), H = tlH(), S_ = Math.ceil(Math.hypot(W, H) * 1.05), cv = document.createElement('canvas'); cv.width = cv.height = S_; const x = cv.getContext('2d'), R = tlRnd(77), n = 110;
  x.translate(S_ / 2, S_ / 2); x.fillStyle = '#fff';
  for (let i = 0; i < n; i++) { const a = (i + R()) / n * Math.PI * 2, w = (0.004 + 0.012 * Math.abs(R())) * Math.PI, r0 = Math.min(W, H) * (0.30 + 0.22 * Math.abs(R())), r1 = S_ / 2;
    x.beginPath(); x.moveTo(Math.cos(a) * r0, Math.sin(a) * r0); x.lineTo(Math.cos(a - w) * r1, Math.sin(a - w) * r1); x.lineTo(Math.cos(a + w) * r1, Math.sin(a + w) * r1); x.closePath(); x.fill(); }
  const name = `speed-lines-${W}x${H}.png`, s = c.start, D = c.dur, base = c.track;
  const place = m => { tlPush(); const V = tlVRows().slice().reverse(), i = V.indexOf(base); let tr = V.slice(i + 1).find(t => !TL.clips.some(q => q.track === t && q.start < s + D && q.start + q.dur > s));
    if (!tr) { tlSetRows(V.length + 1, TL_ROWS.filter(t => !tlIsV(t)).length); tr = tlVRows()[0]; }
    tlDropMedia(m.lid, tr, s); const o = TL.clips[TL.clips.length - 1]; o.start = s; o.dur = D; o.track = tr; tlFrameFit(o, 'fill'); const sc = o.p.scale; o.p.opacity = 88;
    o.kf.rot = []; o.kf.scale = []; for (let k = 0; k < D; k += 2) { const a = Math.round(R() * 180), z = sc * (1 + 0.05 * Math.abs(R())); o.kf.rot.push([k, a], [Math.min(D - 1, k + 1), a]); o.kf.scale.push([k, z], [Math.min(D - 1, k + 1), z]); }
    tlChanged(); toast('<b>Speed lines</b> are a layer of their own above the clip: move, fade or delete them like any picture.', 'ok'); };
  const have = TL.media.find(m => m.name === name && m.status === 'ready'); if (have) { place(have); return; }
  cv.toBlob(async b => { await tlImport([new File([b], name, { type: 'image/png' })]); const t0 = performance.now();
    const tick = () => { const m = TL.media.find(q => q.name === name); if (m && m.status === 'ready') place(m); else if (performance.now() - t0 < 60000) setTimeout(tick, 150); }; tick(); }, 'image/png');
}
function tlImpactFrame(c) {           // two very short Adjustment Layers at the playhead: a white-hot black-and-white frame, then a dark one; the panel punches in
  const k = tlHere(c), f = c.start + k, mk = (st, d, bri) => { tlSeekF(st); tlAddAdj(); const a = TL.clips[TL.clips.length - 1]; a.start = st; a.dur = d; a.p.sat = -100; a.p.bri = bri; return a; };
  const keepSel = TL.sel, back = tlFrame(); mk(f, 2, 60); mk(f + 2, 3, -45); tlSeekF(back); TL.sel = keepSel;
  tlScaleKeys(c, k, k + 8, (q, kk) => kk - k <= 2 ? 1 + 0.12 * (kk - k) / 2 : 1.12 - 0.12 * E_.outCubic((kk - k - 2) / 6));
}
Object.assign(TL_PRESETS, {
  mdrift: ['Constant Drift', 'a slow push-in and pan for the whole clip', 'M4 18l7-7 4 4 5-9M15 6h5v5', c => { const W = tlW(), H = tlH(), st = Math.max(1, Math.ceil(c.dur / 30));
    tlScaleKeys(c, 0, c.dur - 1, q => 1.05 + 0.11 * q, st); tlPosKeys(c, 0, c.dur - 1, q => [W * 0.03 * (q - 0.5), -H * 0.02 * (q - 0.5)], st); }],
  mimpact: ['Impact Frame', 'a black-and-white flash and a punch at the playhead', 'M13 2L4 14h7l-1 8 9-12h-7z', c => { tlImpactFrame(c); }],
  mspeed: ['Speed Lines', 'animated manga speed lines over the clip', 'M12 12L3 4M12 12l9-8M12 12L2 13M12 12l10 1M12 12l-7 9M12 12l7 9', c => { tlSpeedLines(c); }],
  mshake: ['Panel Shake', 'a violent shake of the whole panel', 'M6 6h12v12H6zM2 8v8M22 8v8M8 2h8M8 22h8', c => { const k = tlHere(c), R = tlRnd(c.start * 17 + k + 3), A = tlW() * 0.05, n = 20;
    tlPosKeys(c, k, k + n, (q, kk) => kk === k || kk === k + n ? [0, 0] : [R() * 2 * A * (1 - q * 0.8), R() * 2 * A * (1 - q * 0.8)]);
    tlScaleKeys(c, k, k + n, q => 1.10 - 0.10 * Math.max(0, q - 0.8) / 0.2); tlNumKeys(c, 'rot', k, k + n, (q, b, kk) => kk === k || kk === k + n ? b : b + R() * 3 * (1 - q)); }],
});
const TL_LIBG = [
  ['Manga Motion', 'for manga panels and stills', [['pre', 'mdrift'], ['pre', 'mimpact'], ['pre', 'mspeed'], ['pre', 'mshake']]],
  ['Modern YT', 'one click, editable keyframes', [['pre', 'punch'], ['pre', 'szoom'], ['pre', 'whipl'], ['pre', 'whipr'], ['pre', 'sshake'], ['pre', 'poptext']]],
  ['Transitions', 'drop on a clip: plays over the cut at its start. Length, + Punch and + Zoom are in Effect Controls', TL_TR_LIST.filter(k => !TR3_MG.includes(k) && !TR_MANGA.includes(k)).map(k => ['tr3', k]).concat(['tdip', 'tshake'].map(k => ['tr', k]))],
  ['Manga Transitions', 'drop on a clip: plays over the cut at its start', TR_MANGA.map(k => ['tr3', k])],
  ['Motion Graphics', 'drop on a clip: plays over the cut at its start', TR3_MG.map(k => ['tr3', k])],
  ['Animate In', 'for any picture, PNG, text or clip', ['popin', 'slidel', 'slider', 'slideu', 'dropin', 'spinin', 'zoomin', 'fadein'].map(k => ['pre', k])],
  ['Animate Out', '', ['popout', 'slideoutl', 'slideoutr', 'fadeout'].map(k => ['pre', k])],
  ['Loops', 'run for the whole clip', ['float', 'swing', 'beat'].map(k => ['pre', k])],
  ['Motion', '', [['pre', 'kenburns'], ['pre', 'kenout'], ['pre', 'camshake'], ['fx', 'shake'], ['fx', 'wiggle'], ['fx', 'pulse'], ['fx', 'mblur']]],
  ['Glitch', 'drag onto a clip or an Adjustment Layer (that layer then glitches everything under it)', ['glitch', 'slice', 'stretch', 'drip', 'wave', 'blocks', 'squares', 'rgbsmear', 'rgb'].map(k => ['fx', k])],
  ['Flicker & Light', '', ['flicker', 'strobe', 'invflash', 'expo', 'streak', 'rays', 'glowedge', 'leak', 'bloom'].map(k => ['fx', k])],
  ['Texture', '', ['scan', 'halftone', 'grain', 'dust', 'mosaic', 'vhs'].map(k => ['fx', k])],
  ['Lens', '', ['swirl', 'bulge', 'kaleido', 'mtile', 'depix', 'defocus', 'dirblur', 'zblur', 'chroma'].map(k => ['fx', k])],
  ['Looks', 'one-click colour looks; Intensity mixes them in', FX2_LOOKS.map(k => ['fx', k])],
  ['Visuals', '', ['gkey', 'sharp', 'vig', 'bars', 'mirror', 'flipv', 'kmirror'].map(k => ['fx', k])],
  ['Temporal', 'sample and hold video frames without changing clip speed', [['fx', 'posterize']]],
  ['Text Styles', 'a new text layer at the playhead', Object.keys(TL_TEXTI).map(k => ['tx', k])],
  ['Graphics', 'arrows and marks, added as PNG layers', Object.keys(TL_GFX).map(k => ['gfx', k])],
  ['Sound FX', 'double-click, or drag onto A1 / A2', TL_SFXI.map(([k]) => ['sfx', k])],
];
const tlLibInfo = (kind, k) => kind === 'fx' ? [TL_FXDEF[k][0], TL_FXDEF[k][1], TL_FXDEF[k][3]] : kind === 'pre' ? [TL_PRESETS[k][0], TL_PRESETS[k][1], FXI(`<path d="${TL_PRESETS[k][2]}"/>`)]
  : kind === 'tr3' ? [tlTrName(k), tlTrDesc(k), TR3_ICON[k] ? FXI(`<path d="${TR3_ICON[k]}"/>`) : `<span class="ic" style="display:inline-flex;align-items:center;justify-content:center;font-size:16px">${(TRANS_NAME[k] || '?').split(' ')[0]}</span>`]
  : kind === 'tr' ? [TL_TRANSI[k][0], TL_TRANSI[k][1], FXI(`<path d="${TL_TRANSI[k][2]}"/>`)] : kind === 'tx' ? [TL_TEXTI[k][0], TL_TEXTI[k][1], FXI('<path d="M5 6h14M12 6v13M9 19h6"/>')]
  : kind === 'gfx' ? [TL_GFX[k][0], 'PNG graphic', FXI('<path d="M4 12h13M13 7l5 5-5 5"/>')] : [TL_SFXI.find(e => e[0] === k)[1], 'sound effect', FXI('<path d="M4 10v4h4l5 4V6L8 10zM16 9a4 4 0 010 6M18.5 6.5a8 8 0 010 11"/>')];
$('#tl-fxlib').innerHTML = `<input class="fxsearch" id="tl-libq" placeholder="Search effects, motion, transitions, sounds&hellip;" spellcheck="false">` + TL_LIBG.map(([name, note, items]) =>
  `<div class="fxgrp" data-g="${name}"><div class="fxgrp-h"><b>${name}</b><span>${note}</span></div><div class="fxgrid">` + items.map(([kind, k]) => { const [n, d, ic] = tlLibInfo(kind, k);
    return `<div class="fxchip" draggable="true" data-lib="${kind}:${k}"${kind === 'fx' ? ` data-fx="${k}"` : ''} title="${kind === 'sfx' ? 'Double-click to add at the playhead, or drag onto an audio track' : kind === 'tx' || kind === 'gfx' ? 'Double-click to add at the playhead' : 'Drag onto a clip, or double-click to apply to the selected clip'}"><span class="fi">${ic}</span><b>${n}</b><span>${d}</span></div>`; }).join('') + `</div></div>`).join('');
/* ---- My Presets: "Save as Preset" in Effect Controls -> a shelf at the top of the library (kept on this PC) */
const TLUP = { list: (() => { try { const a = JSON.parse(localStorage.getItem('kiru.tlPresets') || '[]'); return Array.isArray(a) ? a.filter(p => p && p.id && p.name && p.attr) : []; } catch (e) { return []; } })() };
function tlUpSave() { try { localStorage.setItem('kiru.tlPresets', JSON.stringify(TLUP.list)); } catch (e) {} if (typeof setSave === 'function') setSave(); }
function tlPaintMyPre() {
  let g = $('#tl-mypre'); if (!g) { g = document.createElement('div'); g.className = 'fxgrp'; g.id = 'tl-mypre'; g.dataset.g = 'My Presets'; $('#tl-libq').insertAdjacentElement('afterend', g); }
  g.innerHTML = `<div class="fxgrp-h"><b>My Presets</b><span>${TLUP.list.length ? 'saved with "Save as Preset" in Effect Controls' : ''}</span></div>` + (TLUP.list.length ? '<div class="fxgrid">' + TLUP.list.map(p =>
    `<div class="fxchip mypre" draggable="true" data-lib="my:${p.id}" title="Drag onto a clip, or double-click to apply to the selected clip">${FXI('<path d="M12 4l2.300 4.900 5.200.700-3.800 3.700.900 5.300L12 16l-4.600 2.600.900-5.300-3.800-3.700 5.200-.700z"/>')}<b>${esc(p.name)}</b><span>${esc(p.sum || 'preset')}</span><button class="mypre-x" data-mydel="${p.id}" title="Delete this preset">&#10005;</button></div>`).join('') + '</div>'
    : '<div class="tl-fxnote">Nothing here yet. Set a clip up the way you like (effects, colour, animation), then press <b>&#9733; Save as Preset</b> at the top of Effect Controls.</div>');
}
function tlPresetSave(c, name) {
  const a = { p: JSON.parse(JSON.stringify(c.p)), kf: c.kf, ke: c.ke || {}, fx: c.fx || [], mo: c.mo || null, mg: c.mg || null, anim: c.anim || null, dur: c.dur };
  delete a.p.bgr; const W = tlW(), H = tlH();
  a.xf = !!(c.kf.pos || c.kf.scale || c.kf.rot || c.kf.scaleW || c.kf.scaleH || Math.abs(c.p.pos[0] - W / 2) > 0.5 || Math.abs(c.p.pos[1] - H / 2) > 0.5 || c.p.scale !== 100 || c.p.rot || !c.p.uniform);
  a.W = W; a.H = H;
  const n = (c.fx || []).filter(e => e.on !== false).length, col = c.p.hue || c.p.sat || c.p.bri || c.p.grade, kfs = Object.keys(c.kf).length;
  const sum = [n ? n + (n === 1 ? ' effect' : ' effects') : '', col ? 'colour' : '', c.p.blur ? 'blur' : '', kfs ? 'keyframes' : '', (c.mg || c.mo) ? 'animation' : ''].filter(Boolean).join(' · ') || 'look';
  name = name.trim().slice(0, 40); const old = TLUP.list.find(p => p.name.toLowerCase() === name.toLowerCase());
  const pre = { id: old ? old.id : 'p' + Date.now().toString(36), name, sum, adj: !!c.adj, attr: JSON.stringify(a) };
  if (old) TLUP.list[TLUP.list.indexOf(old)] = pre; else TLUP.list.push(pre);
  tlUpSave(); tlPaintMyPre(); return pre;
}
function tlPresetApply(c, id) {
  const pre = TLUP.list.find(p => p.id === id); if (!pre) return false;
  const m = tlMediaOf(c) || {}; if (!c || c.audioOnly || m.kind === 'audio') { toast('A preset goes on a video clip, a picture, a text layer or an Adjustment Layer.', 'bad'); return false; }
  const a = JSON.parse(pre.attr), keepP = ['volume', 'fadeIn', 'fadeOut', 'mute', 'chan', 'pan', 'gain'].concat(a.xf && !c.adj ? [] : ['pos', 'scale', 'scaleW', 'scaleH', 'uniform', 'rot', 'anchor']);
  for (const k of keepP) if (c.p[k] !== undefined) a.p[k] = JSON.parse(JSON.stringify(c.p[k])); else delete a.p[k];
  if (!a.xf || c.adj) for (const k of ['pos', 'scale', 'scaleW', 'scaleH', 'rot']) { delete a.kf[k]; if (a.ke) delete a.ke[k]; }
  if (c.adj) { a.fx = (a.fx || []).filter(e => e.t !== 'gkey'); a.mo = null; a.mg = null; for (const k of Object.keys(a.kf)) if (!['opacity', 'pos', 'scale', 'rot'].includes(k)) delete a.kf[k]; }
  a.speed = c.speed; a.curve = c.curve || null;
  const old = TLCB.attr; TLCB.attr = JSON.stringify(a); tlPasteAttr(c, true); TLCB.attr = old;
  toast(`Preset <b>${esc(pre.name)}</b> applied. Ctrl+Z undoes it.`, 'ok'); return true;
}
$('#tl-tr-type').onchange = e => { const c = tlSelClip(); if (c && c.tr) { tlPush(); const P = trParse(c.tr.t), b = e.target.value; c.tr.t = (CAM_BASE.includes(b) || SHAPE_BASE.includes(b)) ? trJoin(b, P.punch, P.zoom && SHAPE_BASE.includes(b)) : b; tlChanged(); } };
for (const [id, mod] of [['#tl-tr-p', 'p'], ['#tl-tr-z', 'z']]) $(id).onchange = e => { const c = tlSelClip(); if (!c || !c.tr) return; const P = trParse(c.tr.t); if (!P.cam && !P.shape) return;
  tlPush(); c.tr.t = trJoin(P.base, mod === 'p' ? e.target.checked : P.punch, mod === 'z' ? e.target.checked : P.zoom); tlChanged(); };
$('#tl-tr-n').addEventListener('pointerdown', () => tlPush());
$('#tl-tr-e').addEventListener('pointerdown', () => tlPush());
$('#tl-tr-c').addEventListener('click', () => tlPush());
$('#tl-tr-c').addEventListener('input', e => { const c = tlSelClip(); if (c && c.tr) { c.tr.col = e.target.value; $('#tl-tr-cv').textContent = c.tr.col.toUpperCase(); TL.dirtyTL = true; } });
