"use strict";
/* ?tab=xyz : this page is a browser tab on the engine of a Kiru window (its own auto-save).  ?nest=1 : a hidden helper page that reads a dropped .kiru project. */
const KQS = new URLSearchParams(location.search), KTAB = (KQS.get('tab') || '').replace(/[^a-z0-9]/gi, '').toLowerCase().slice(0, 16), KNEST = KQS.get('nest') === '1';
const AS_URL = '/api/autosave' + (KTAB ? '?slot=' + KTAB : '');
/* ?frame=1 : this page is one TAB of the Kiru window (the page around it has the tab bar and the window buttons) */
const KFRAME = KQS.get('frame') === '1' && parent !== window && (() => { try { return !!parent.KSHELL; } catch (e) { return false; } })();
const kShell = () => { try { return KFRAME ? parent.KSHELL.bridge(window) : null; } catch (e) { return null; } };
if (KFRAME) {
  document.documentElement.classList.add('framed');
  try { Object.defineProperty(window, 'pywebview', { configurable: true, get: () => { const b = kShell(); return b && b.api ? { api: b.api } : undefined; } }); } catch (e) {}
  window.addEventListener('keydown', e => { const b = kShell(); if (b && (e.ctrlKey || e.metaKey) && ['t', 'w', 'tab'].includes((e.key || '').toLowerCase()) && !e.altKey && b.key_(e)) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
}
(function () {          // settings kept in a file next to the program: put back whatever this window's own store has lost
  try { const ls = (window.KIRU_SETTINGS || {}).ls || {}; for (const k in ls) if (localStorage.getItem(k) == null && typeof ls[k] === 'string') localStorage.setItem(k, ls[k]); } catch (e) {}
})();
const BSQ = { on: (() => { try { return localStorage.getItem('kiru.bsq') === '1'; } catch (e) { return false; } })() };      // Beat Sync: the 1/4 preview
let ACC = '#6ef0d0', ACC_RGB = '110,240,208';      // the accent the canvases draw with (follows the theme)
const FPS = 30, PULSE_FRAMES = 7, FLASH_FRAMES = 2, PULSE_ZOOM = 0.07, HEAVY_ZOOM = 0.10;
const MIN_RANGE = 2.0;      // seconds
const EDGE_F = 3;           // cuts closer than this many frames to the selection edge are ignored
const BAND = 26;            // height of the section-name band on the detail waveform
// Macro Section colours: distinct mid-tones; none of them is the white cut marker, the red playhead or the mint UI accent
const MACRO_COLORS = ['#4ea8de', '#56c596', '#a084e8', '#ef7b9b', '#f0a35e', '#43c6c9', '#9fd356', '#d78bd8', '#7f9cf5', '#c9a77c'];
const CLIP_COLORS = ['#e0b44c','#5aa9e6','#e06a5c','#6fbf73','#b48ae6','#e68a4c','#4cc9c0','#d46aa8','#c9d65a','#8a9bd4'];
const LABELS = ['Song', 'Intro', 'Verse', 'Pre-Chorus', 'Build', 'Chorus', 'Drop', 'Break', 'Bridge', 'Outro', 'Section'];
const RATES = [['1/4', '¼ beat', '4 cuts per beat'], ['1/2', '½ beat', '2 cuts per beat'], ['1', 'Every beat', '1 cut per beat'],
               ['h2', 'Hold 2', 'cut every 2 beats'], ['h3', 'Hold 3', 'cut every 3 beats'], ['h4', 'Hold 4', 'cut every 4 beats'],
               ['heavy', 'Heavy only', 'strong beats only']];
const RATE_NAME = Object.fromEntries(RATES.map(r => [r[0], r[1]])); RATE_NAME.manual = 'Hand-placed';
const TRANS = [['none', '\u2298 Cut'],
               ['zoomin', '\u2295 Zoom in'], ['zoomout', '\u2296 Zoom out'], ['left', '\u2190 Slide left'], ['right', '\u2192 Slide right'], ['up', '\u2191 Slide up'], ['down', '\u2193 Slide down'],
               ['spin', '\u27f3 Spin'], ['vig', '\u25c9 Vignette'], ['punch', '\u2734 Zoom punch'], ['zsync', '\u26a1 Zoom punch sync'], ['glitch', '\u25a6 Glitch'],
               ['circle', '\u25ef Circle'], ['star', '\u2605 Star'], ['diamond', '\u25c6 Diamond'], ['radial', '\u25d4 Radial wipe'],
               ['fade', '\u25d0 Cross dissolve'], ['dip', '\u25cf Dip to black'], ['flashw', '\u25cb Flash white'], ['bflash', '\u2734 Blur flash'], ['wipel', '\u25c0 Soft wipe left'], ['wiper', '\u25b6 Soft wipe right'],
               ['pixel', '\u25a9 Pixelate'], ['slowmo', '\u25ce Slow-mo zoom'], ['slowin', '\u25ce Slow-mo zoom in'], ['slowout', '\u25ce Slow-mo zoom out'],
               ['cube', '\u25e7 3D Cube'], ['flip', '\u21c4 3D Flip'], ['squeeze', '\u21e5 Squeeze'],
               ['mgspark', '\u2728 Sparkle Burst'], ['mgstar', '\u2b50 Star Wipe (giant star)'], ['mgleak', '\u2600 Light Leak'],
               ['mslam', '\u2b07 Panel Slam'], ['mlines', '\u2733 Speed Lines'], ['mimpact', '\u25d1 Impact Frame'],
               ['xpin', '\u2738 Pinwheel'], ['xblinds', '\u2630 Blinds'], ['xslices', '\u2215 Diagonal slices'], ['xmosaic', '\u25a6 Mosaic dissolve'], ['xtorn', '\u2307 Torn wipe'], ['xink', '\u25cf Ink blot'],
               ['xsplit', '\u21d5 Split open'], ['xbox', '\u25a3 Card zoom'],
               ['xred', '\u25a0 Colour flash'], ['xneg', '\u25d1 Negative flash'], ['xhalf', '\u2237 Halftone flash'], ['xbloom', '\u2600 Bloom fade'], ['xrgb', '\u2261 RGB split'], ['xliquid', '\u223f Liquid glitch'],
               ['xshatter', '\u2736 Glass shatter'], ['xtwirl', '\u058e Twirl'], ['xswing', '\u21bb 3D Swing'], ['xthru', '\u25ce Zoom through'], ['xwin', '\u25a2 Window / Shape wipe (your picture)']];
const OVERLAP_X = {};
const TRX = ['xpin', 'xblinds', 'xslices', 'xmosaic', 'xtorn', 'xink', 'xsplit', 'xbox', 'xred', 'xneg', 'xhalf', 'xbloom', 'xrgb', 'xliquid', 'xshatter', 'xtwirl', 'xswing', 'xthru', 'xwin'];
const TR_MANGA = ['mslam', 'mlines', 'mimpact'];
const TR_SHELF = { zoomin: 'Camera moves \u00b7 hard cut on the beat', circle: 'Shapes', fade: 'Blends', cube: '3D', mgspark: 'Motion graphics', mslam: 'Manga transitions',
  xpin: 'Wipes &amp; reveals', xsplit: 'Moves', xred: 'Flashes &amp; glitches', xshatter: 'Breaks &amp; twists', xwin: 'Your own picture' };
const trShelf = t => TR_SHELF[t] ? `<span class="tshelf">${TR_SHELF[t]}</span>` : '';
/* Camera moves: a hard cut ON the beat; the old shot speeds into the move, the new one comes out of it (the way Zoom Punch Sync
   works), each frame motion-blurred from sub-frame positions. A trailing p = Punch (a cubic slam instead of a glide).
   Shapes take p (snappy reveal, the new shot lands) and z (Zoom: the old shot pushes in). Same numbers as app.py (cam_motion). */
const CAM_BASE = ['zoomin', 'zoomout', 'left', 'right', 'up', 'down', 'spin', 'vig'], SHAPE_BASE = ['circle', 'star', 'diamond'];
const CAM_TYPES = {}; for (const b of CAM_BASE) { CAM_TYPES[b] = 1; CAM_TYPES[b + 'p'] = 1; }
const CAM_SHUTTER = 0.6, CAM_KMAX = 12;
function trParse(t) {
  t = t || 'none';
  for (const b of [...CAM_BASE, ...SHAPE_BASE].sort((a, c) => c.length - a.length)) if (t.startsWith(b)) { const r = t.slice(b.length);
    if (r === '' || r === 'p' || (SHAPE_BASE.includes(b) && (r === 'z' || r === 'pz'))) return { base: b, punch: r.includes('p'), zoom: r.includes('z'), cam: CAM_BASE.includes(b), shape: SHAPE_BASE.includes(b) }; }
  return { base: t, punch: false, zoom: false, cam: false, shape: false };
}
const trJoin = (b, p, z) => b + (p ? 'p' : '') + (z ? 'z' : '');
const shapeMv = t => { const P = trParse(t); return P.shape && (P.punch || P.zoom); };
const punchEase = q => { q = Math.max(0, Math.min(1, q)); return q < 0.5 ? 16 * Math.pow(q, 5) : 1 - 16 * Math.pow(1 - q, 5); };
function camProg(punch, side, x) { x = Math.max(0, Math.min(1, x));
  if (punch) return side === 'out' ? x * x * x : Math.pow(1 - x, 3);
  return side === 'out' ? 1 - Math.cos(x * Math.PI / 2) : 1 - Math.sin(x * Math.PI / 2); }
function camVals(base, punch, zoom, side, x) {           // [scale, shift x (of W), shift y (of H), turn (rad, clockwise)]
  const o = side === 'out';
  if (SHAPE_BASE.includes(base)) { const [za, zb, pw] = punch && zoom ? [0.6, 0.8, 3] : zoom ? [0.5, 0.5, 2] : [0.12, 0.35, 3]; x = Math.max(0, Math.min(1, x));
    return [o ? 1 + za * Math.pow(x, pw) : 1 + zb * Math.pow(1 - x, pw), 0, 0, 0]; }
  const P = camProg(punch, side, x); let s = 1, tx = 0, ty = 0, r = 0;
  if (base === 'zoomin') { const A = punch ? 1 : 0.5; s = o ? 1 + A * P : 1 / (1 + A * P); }
  else if (base === 'zoomout') { const A = punch ? 1 : 0.5; s = o ? 1 / (1 + A * P) : 1 + A * P; }
  else if (['left', 'right', 'up', 'down'].includes(base)) { const D = punch ? 0.5 : 0.4, k = punch ? 0.12 : 0.04, sg = (base === 'left' || base === 'up' ? -1 : 1) * (o ? 1 : -1);
    if (base === 'left' || base === 'right') tx = sg * D * P; else ty = sg * D * P; s = 1 + k * P; }
  else if (base === 'spin') { const th = punch ? Math.PI / 2 : Math.PI / 3; s = 1 + (punch ? 0.3 : 0.2) * P; r = (o ? th : -th) * P; }
  else if (base === 'vig') s = 1 + (punch ? 0.35 : 0.15) * P;
  else if (base === 'zsync' || base === 'punch') s = 1 + (base === 'zsync' ? 1 : 0.1) * camProg(true, side, x);      // (Timeline: Zoom Punch Sync / Zoom Punch)
  return [s, tx, ty, r];
}
function camK(base, punch, zoom, side, n, W, H) {
  let worst = 0;
  for (let j = 0; j < n; j++) { const m0 = camVals(base, punch, zoom, side, j / n), m1 = camVals(base, punch, zoom, side, (j + 1) / n);
    for (const [cx, cy] of [[W / 2, H / 2], [-W / 2, H / 2]]) { const p = [m0, m1].map(([s, tx, ty, r]) => { const c = Math.cos(r), si = Math.sin(r); return [s * (c * cx - si * cy) + tx * W, s * (si * cx + c * cy) + ty * H]; });
      worst = Math.max(worst, Math.hypot(p[1][0] - p[0][0], p[1][1] - p[0][1])); } }
  return Math.max(1, Math.min(CAM_KMAX, Math.ceil(worst * CAM_SHUTTER / (Math.max(W, H) / 140))));
}
function camOffsets(side, K) {
  if (K <= 1) return [side === 'out' ? 1 : side === 'in' ? 0 : 0.5];
  return Array.from({ length: K }, (_, k) => side === 'out' ? 1 - CAM_SHUTTER * k / (K - 1) : side === 'in' ? CAM_SHUTTER * k / (K - 1) : 0.5 + CAM_SHUTTER * (k / (K - 1) - 0.5));
}
function camLens(L, T, cin, cout, tin, tout) {           // = app.py cam_lens
  let hh = cin ? Math.max(2, Math.min(T, L - 1)) : 0, tp = cout ? Math.max(2, Math.min(T, L - 1)) : 0; const room = L - tin - tout;
  if (hh + tp > room) { if (hh && tp) { hh = Math.floor(room / 2); tp = room - hh; } else if (hh) hh = room; else tp = room; }
  return [hh < 2 ? 0 : hh, tp < 2 ? 0 : tp];
}
function camAt(s, g) {                                   // the camera move on this frame of the cut, if any
  const si = S.sections.indexOf(s), prev = S.sections[si - 1], L = Math.round(s.L), f = Math.round(g - s.clipF0);
  const cin = prev && CAM_TYPES[prev.ttype] ? prev.ttype : null, cout = si < S.sections.length - 1 && CAM_TYPES[s.ttype] ? s.ttype : null;
  if (cin || cout) { const [hh, tp] = camLens(L, S.tlen, cin, cout, s.tin || 0, s.tout || 0);
    if (hh && f >= 0 && f < hh) return { typ: cin, side: 'in', n: hh, j: f };
    if (tp && f >= L - tp && f < L) return { typ: cout, side: 'out', n: tp, j: f - (L - tp) }; }
  if (s.tout > 0 && si < S.sections.length - 1 && shapeMv(s.ttype) && f >= L - s.tout && f < L) return { typ: s.ttype, side: 'out', n: s.tout, j: f - (L - s.tout), mid: true };
  if (s.tin > 0 && prev && shapeMv(prev.ttype) && f >= 0 && f < s.tin) return { typ: prev.ttype, side: 'in', n: s.tin, j: f, mid: true };
  return null;
}
const camCv = k => { const c = camCv[k] || (camCv[k] = document.createElement('canvas')); return c; };
function camDraw(src, cam) { camDrawTo(sctx, src, cam, W, H, OW, OH, S.blur, true); }
/* x: where to draw (W x H canvas px); FW x FH: the size of the video; opaque: on black (Beat Sync) or see-through (Timeline: added up, then laid on) */
function camDrawTo(X, src, cam, W, H, FW, FH, blur, opaque) {
  const P = trParse(cam.typ), side = cam.side; let K = blur ? camK(P.base, P.punch, P.zoom, side, cam.n, FW, FH) : 1;
  if (K > 1 && S.fxLite) { fxSkipped = true; K = 1; }
  const sctx = opaque ? X : mbAcc(W, H);
  const pad = ['left', 'right', 'up', 'down', 'spin'].includes(P.base) || (P.base === 'zoomin' && side === 'in') || (P.base === 'zoomout' && side === 'out');
  let pic = src, ox = W / 2, oy = H / 2;
  if (pad) { const t = camCv('tile'); if (t.width !== 3 * W || t.height !== 3 * H) { t.width = 3 * W; t.height = 3 * H; } const x = t.getContext('2d');
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { x.setTransform(a ? -1 : 1, 0, 0, b ? -1 : 1, (a + 1) * W + (a ? W : 0), (b + 1) * H + (b ? H : 0)); x.drawImage(src, 0, 0, W, H); }
    x.setTransform(1, 0, 0, 1, 0, 0); pic = t; ox = 1.5 * W; oy = 1.5 * H; }
  const offs = camOffsets(cam.mid ? 'mid' : side, K);
  sctx.save(); sctx.setTransform(1, 0, 0, 1, 0, 0); if (opaque) { sctx.fillStyle = '#000'; sctx.fillRect(0, 0, W, H); }
  offs.forEach((off, k) => { const [s, tx, ty, r] = camVals(P.base, P.punch, P.zoom, side, (cam.j + off) / cam.n);
    sctx.setTransform(1, 0, 0, 1, 0, 0); sctx.globalAlpha = opaque ? 1 / (k + 1) : 1 / K; if (!opaque) sctx.globalCompositeOperation = 'lighter';
    sctx.translate(W / 2 + tx * W, H / 2 + ty * H); sctx.scale(s, s); if (r) sctx.rotate(r);
    sctx.imageSmoothingQuality = 'high'; sctx.drawImage(pic, -ox, -oy); });
  sctx.globalCompositeOperation = 'source-over';
  sctx.globalAlpha = 1; sctx.setTransform(1, 0, 0, 1, 0, 0);
  if (P.base === 'vig') { const v = camProg(P.punch, side, (cam.j + (side === 'out' ? 1 : 0)) / cam.n), ang = v * Math.PI / 2;
    if (ang > 0.001) { const dm = Math.hypot(W / 2, H / 2), gr = sctx.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, dm);
      for (let q = 0; q <= 24; q++) { const d = q / 24, c = Math.cos(ang * d), f = c * c * c * c; gr.addColorStop(d, `rgba(0,0,0,${(1 - f).toFixed(4)})`); }
      if (!opaque) sctx.globalCompositeOperation = 'source-atop';
      sctx.fillStyle = gr; sctx.fillRect(0, 0, W, H); sctx.globalCompositeOperation = 'source-over'; } }
  sctx.restore();
  if (!opaque) { X.save(); X.setTransform(1, 0, 0, 1, 0, 0); X.globalAlpha = 1; X.globalCompositeOperation = 'source-over'; X.drawImage(sctx.canvas, 0, 0); X.restore(); }
}
