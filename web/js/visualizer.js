/* ---- Audio Visualizer: the song's spectrum (worked out by the engine, one row per frame), drawn over the edit */
S.vis = { on: false, style: 'bars', color: '#ffffff', y: 82, size: 22, op: 90 };
const VIS = { key: '', req: '', b: null, w: null, frames: 0, NB: 48, NW: 96 };
const visFrames = () => S.sections.length ? S.sections[S.sections.length - 1].f1 : 0;
const visKey = () => S.song && S.an && visFrames() > 1 ? [S.song.id, (+S.a).toFixed(3), visFrames()].join('|') : '';
function visLoad() { const k = visKey(); if (!k || VIS.key === k || VIS.req === k) return; VIS.req = k;
  fetch(`/api/song/${S.song.id}/spectrum?start=${S.a}&frames=${visFrames()}`).then(r => r.ok ? r.json() : null).then(j => { if (!j || VIS.req !== k) { if (VIS.req === k) VIS.req = ''; return; }
    const dec = s => Uint8Array.from(atob(s), c => c.charCodeAt(0)); VIS.b = dec(j.b); VIS.w = dec(j.w); VIS.frames = j.frames; VIS.NB = j.bands; VIS.NW = j.wave; VIS.key = k; }).catch(() => { VIS.req = ''; }); }
function drawVis(g) {
  const V = S.vis; if (!V || !V.on) return; visLoad(); if (VIS.key !== visKey() || g < 0 || g >= VIS.frames) return;
  const k = W / OW, hm = V.size / 100 * OH, NB = VIS.NB, NW = VIS.NW, B = VIS.b.subarray(g * NB, g * NB + NB), Wv = VIS.w.subarray(g * NW, g * NW + NW);
  sctx.save(); sctx.setTransform(k, 0, 0, k, 0, 0); sctx.globalAlpha = V.op / 100; sctx.fillStyle = sctx.strokeStyle = V.color; sctx.lineCap = 'butt';
  if (V.style === 'circle') { const cx = OW / 2, cy = V.y / 100 * OH, r0 = hm * 0.45, n = NB * 2; sctx.lineWidth = Math.max(2, Math.round(2 * Math.PI * r0 / n * 0.6)); sctx.beginPath();
    for (let j = 0; j < n; j++) { const b = B[j < NB ? j : n - 1 - j], a = -Math.PI / 2 + 2 * Math.PI * j / n, r1 = r0 + Math.max(2, b / 255 * hm * 0.55); sctx.moveTo(cx + r0 * Math.cos(a), cy + r0 * Math.sin(a)); sctx.lineTo(cx + r1 * Math.cos(a), cy + r1 * Math.sin(a)); } sctx.stroke(); }
  else { const w = Math.round(OW * 0.8 / 2) * 2, h = Math.ceil((hm + 8) / 2) * 2, x0 = Math.round(OW / 2 - w / 2), y0 = Math.round(V.y / 100 * OH - h / 2);
    if (V.style === 'wave') { sctx.lineWidth = Math.max(2, Math.round(OH / 270)); sctx.lineJoin = 'round'; sctx.beginPath(); for (let i = 0; i < NW; i++) { const x = x0 + w * i / (NW - 1), y = y0 + h / 2 + (Wv[i] / 255 - 0.5) * hm; i ? sctx.lineTo(x, y) : sctx.moveTo(x, y); } sctx.stroke(); }
    else { const p = w / NB; for (let i = 0; i < NB; i++) { const bh = Math.max(2, B[i] / 255 * hm); sctx.fillRect(x0 + i * p + p * 0.16, y0 + h - 4 - bh, p * 0.68, bh); } } }
  sctx.restore();
}
function visPaint() { const V = S.vis || (S.vis = { on: false, style: 'bars', color: '#ffffff', y: 82, size: 22, op: 90 }); $('#vis-on').checked = !!V.on; $('#vis-rows').classList.toggle('off', !V.on);
  $('#vis-style').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.s === V.style)); if (document.activeElement !== $('#vis-color')) $('#vis-color').value = V.color;
  for (const [id, key, unit] of [['vis-y', 'y', '%'], ['vis-size', 'size', '%'], ['vis-op', 'op', '%']]) { if (document.activeElement !== $('#' + id)) $('#' + id).value = V[key]; $('#' + id + '-v').textContent = V[key] + unit; } }
$('#vis-on').onchange = e => { pushUndo(); S.vis.on = e.target.checked; if (S.vis.on && S.vis.style === 'circle' && S.vis.y > 70) S.vis.y = 50; visPaint(); };
$('#vis-style').onclick = e => { const b = e.target.closest('button'); if (!b) return; pushUndo(); S.vis.style = b.dataset.s; S.vis.on = true; S.vis.y = b.dataset.s === 'circle' ? 50 : S.vis.y === 50 ? 82 : S.vis.y; visPaint(); };
$('#vis-color').oninput = e => { S.vis.color = e.target.value; };
for (const [id, key] of [['vis-y', 'y'], ['vis-size', 'size'], ['vis-op', 'op']]) $('#' + id).oninput = e => { S.vis[key] = +e.target.value; visPaint(); };
setInterval(() => { try { visPaint(); } catch (e) {} }, 700); visPaint();

const SLAM_FRAMES = 11, SLAM_LIGHT = 0.62, SLAM_RGB = [1, 0.6, 0.3];             // Slam (= the render's numbers in beat_thumps)
function slamAt(out, d, G, heavy, pw) {      // d = frames since the hit, G = its frame in the edit
  if (d < 0 || d >= SLAM_FRAMES) return; const p = (heavy ? 1 : SLAM_LIGHT) * pw, e = Math.exp(-d / 3.1);
  out.z += 0.17 * p * e; out.sx += 0.012 * p * Math.cos(d * 2.5) * e; out.sy += 0.012 * p * Math.cos(d * 2.1 + 0.9) * e;
  out.rot += (Math.floor(G / 7) % 2 ? 1 : -1) * 2.1 * p * e * Math.cos(d * 0.55);
  if (d < 3) { out.rgb = Math.max(out.rgb, 0.011 * p * SLAM_RGB[d]); const a = Math.min(0.18, 0.08 * p * THUMP_BLUR_W[d]); if (a >= THUMP_LEVELS[0] * 0.75) out.mb = Math.max(out.mb, nearest(THUMP_LEVELS, a)); }
  if (heavy && d < 2) out.flash = Math.max(out.flash, Math.round(Math.min(1, [0.5, 0.22][d] * pw) * 100) / 100);
}
let slamCv = null;
function rgbSplit(ctx, cv, dx) {             // red to the left, blue to the right (= rgbashift rh=-dx bh=dx)
  const w = cv.width, h = cv.height; dx = Math.max(1, Math.round(dx)); if (!slamCv) slamCv = [0, 1].map(() => document.createElement('canvas'));
  for (const c of slamCv) if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  const [A, B] = slamCv, a = A.getContext('2d'), b = B.getContext('2d'); a.globalCompositeOperation = 'copy'; a.drawImage(cv, 0, 0);
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.filter = 'none'; ctx.globalCompositeOperation = 'source-over'; ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, h);
  for (const [col, o] of [['#ff0000', -dx], ['#00ff00', 0], ['#0000ff', dx]]) {
    b.globalCompositeOperation = 'copy'; b.drawImage(A, 0, 0); b.globalCompositeOperation = 'multiply'; b.fillStyle = col; b.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'lighter'; ctx.drawImage(B, o, 0); if (o) ctx.drawImage(B, o < 0 ? w - 1 : 0, 0, 1, h, o < 0 ? w + o : 0, 0, Math.abs(o), h); }
  ctx.restore();
}
function thumpAt(g) {
  const out = { z: 1, flash: 0, dark: 0, mb: 0, sx: 0, sy: 0, spark: null, rot: 0, rgb: 0 };
  if (!S.pulse.on) return out;
  const I = S.pulse.intensity / 100, FLK = [0.85, 0.55, 0.25], FAD = { '-2': 0.25, '-1': 0.6, '0': 0.9, '1': 0.6, '2': 0.3, '3': 0.1 };
  for (const s of S.sections) {
    const f = g - s.clipF0; if (f < 0 || f >= s.L) continue;             // a beat only acts while its cut is on screen
    for (const b of s.beatsK) {
      const d = f - b.k, st = (b.str == null ? 100 : b.str) / 100;
      if (st <= 0 || b.k <= -PULSE_FRAMES || b.k >= s.L) continue;
      if (b.kind === 'flicker') { if (d >= 0 && d < 3) out.flash = Math.max(out.flash, Math.round(Math.min(1, FLK[d] * st * I) * 100) / 100); continue; }
      if (b.kind === 'fade') { const a = FAD[String(d)]; if (a) out.dark = Math.max(out.dark, Math.round(Math.min(1, a * st * I) * 100) / 100); continue; }
      if (b.kind === 'spark') { if (d >= 0 && d < SPARK_N) (out.spark = out.spark || []).push(d); continue; }
      if (b.kind === 'slam') { slamAt(out, d, s.clipF0 + b.k, b.h, I * st); continue; }
      if (b.kind === 'shake') { if (d >= 0 && d < SHAKE_FRAMES) { out.z += 0.05 * I * st; out.sx += 0.018 * I * st * Math.sin(d * 2.9) * (1 - d / SHAKE_FRAMES); out.sy += 0.014 * I * st * Math.cos(d * 3.7) * (1 - d / SHAKE_FRAMES); } continue; }
      if (d < 0 || d >= PULSE_FRAMES) continue;
      const big = b.h && S.pulse.heavy;
      out.z += (big ? HEAVY_ZOOM : PULSE_ZOOM) * I * st * Math.pow(1 - d / PULSE_FRAMES, 2);
      if (big && d < FLASH_FRAMES) out.flash = Math.max(out.flash, Math.min(1, 0.85 * I));
      if (S.pulse.mblur && d < THUMP_BLUR_W.length && I > 0) {
        const a = THUMP_BLUR_K * ((big ? HEAVY_ZOOM : PULSE_ZOOM) / PULSE_ZOOM) * st * I * (S.pulse.mblurAmt / 100) * THUMP_BLUR_W[d];
        if (a >= THUMP_LEVELS[0] * 0.75) out.mb = Math.max(out.mb, nearest(THUMP_LEVELS, a));
      }
    }
  }
  return out;
}
function applyThumps(g) {
  const th = thumpAt(g);
  let mb = th.mb; if (mb > 0 && S.fxLite) { fxSkipped = true; mb = 0; }
  if (th.z > 1 + 1e-6 || mb > 0) {
    withTmp(() => sctx.drawImage(stage, 0, 0), tmpC);
    sctx.setTransform(1, 0, 0, 1, 0, 0); sctx.fillStyle = '#000'; sctx.fillRect(0, 0, W, H);
    const K = mb > 0 ? 8 : 1;
    for (let j = 0; j < K; j++) {
      const zz = K > 1 ? th.z / (1 - mb * j / (K - 1)) : th.z;
      sctx.save(); sctx.globalAlpha = 1 / (j + 1); sctx.translate(W / 2 - th.sx * W * zz, H / 2 - th.sy * H * zz); sctx.scale(zz, zz); if (th.rot) sctx.rotate(th.rot * Math.PI / 180); sctx.drawImage(tmpC, -W / 2, -H / 2, W, H); sctx.restore();
    }
    sctx.globalAlpha = 1;
  }
  if (th.rgb > 0) rgbSplit(sctx, stage, th.rgb * W);
  sctx.setTransform(1, 0, 0, 1, 0, 0);
  if (th.spark) for (const d of th.spark) {                    // Sparkle Burst (the same dots as the render's spark_dots)
    const q = (d + 1) / SPARK_N, m = Math.min(W, H);
    for (const [cnt, sp, turn] of SPARK_RINGS) { const r = m * 0.48 * sp * (1 - Math.pow(1 - q, 2)), rad = Math.max(1.5, m * 0.016 * (1 - q) + 1.5), al = Math.pow(1 - q, 1.2);
      for (let i = 0; i < cnt; i++) { const a = 2 * Math.PI * i / cnt + turn, x = W / 2 + r * Math.cos(a), y = H / 2 + r * Math.sin(a);
        sctx.fillStyle = `rgba(214,244,255,${al * 0.28})`; sctx.beginPath(); sctx.arc(x, y, rad * 2.4, 0, 6.2832); sctx.fill();
        sctx.fillStyle = `rgba(255,255,255,${al})`; sctx.beginPath(); sctx.arc(x, y, rad, 0, 6.2832); sctx.fill(); } }
  }
  if (th.dark) { sctx.fillStyle = `rgba(0,0,0,${th.dark})`; sctx.fillRect(0, 0, W, H); }
  if (th.flash) { sctx.fillStyle = `rgba(255,255,255,${th.flash})`; sctx.fillRect(0, 0, W, H); }
}

/* ------------------------------------------------------------- cut Effects (same maths as the render's cut_fx_chain) */
const FXD = () => ({ bright: { on: false, hz: 2, amt: 10 }, shake: { on: false, amt: 10, hz: 8 }, glitch: { on: false, dur: 0.3, amt: 10 },
  zblur: { on: false, amt: 100 }, leak: { on: false, amt: 60, period: 3 },
  censor: { on: false, mode: 'blur', x: Math.round(OW * 0.35), y: Math.round(OH * 0.3), w: Math.round(OW * 0.3), h: Math.round(OH * 0.3), blur: 20, track: null } });
const FX_UNIT = { 'bright:hz': ' Hz', 'bright:amt': '%', 'shake:amt': ' px', 'shake:hz': ' Hz', 'glitch:dur': ' s', 'glitch:amt': ' px', 'zblur:amt': '%',
  'leak:amt': '%', 'leak:period': ' s', 'censor:x': '', 'censor:y': '', 'censor:w': '', 'censor:h': '', 'censor:blur': '' };
function cutFxOn(rec) {
  const f = rec && rec.fx; if (!f) return null;
  return Object.keys(f).some(k => f[k] && f[k].on) ? Object.fromEntries(Object.entries(f).filter(([, v]) => v && v.on)) : null;
}
function censorBox(cz, k) {
  const tr = cz.track && cz.track.boxes;
  if (!tr || !tr.length) return [cz.x, cz.y, cz.w, cz.h];
  const b = tr[clamp(k, 0, tr.length - 1)], cx = b[0] + b[2] / 2, cy = b[1] + b[3] / 2;
  return [cx - cz.w / 2, cy - cz.h / 2, cz.w, cz.h];
}
function cutZBlur(s, kf, zb) {
  let a = 0;
  for (const b of s.beatsK) {
    const d = kf - b.k, st = (b.str == null ? 100 : b.str) / 100; if (st <= 0 || d < 0 || d >= THUMP_BLUR_W.length) continue;
    const big = b.h && S.pulse.heavy;
    a = Math.max(a, THUMP_BLUR_K * ((big ? HEAVY_ZOOM : PULSE_ZOOM) / PULSE_ZOOM) * st * (zb.amt / 100) * THUMP_BLUR_W[d]);
  }
  return a >= THUMP_LEVELS[0] * 0.75 ? nearest(THUMP_LEVELS, a) : 0;
}
let leakImg = null, leakKey = '';
function leakPic() {
  const key = OW + 'x' + OH;
  if (leakKey !== key) { leakKey = key; leakImg = new Image(); leakImg.src = `/api/leak?w=${OW}&h=${OH}`; }
  return leakImg.complete && leakImg.naturalWidth ? leakImg : null;
}
function applyCutFx(cv, s, kf, fx) {
  const x = cv.getContext('2d'), k = W / OW, u = kf / FPS;
  x.setTransform(1, 0, 0, 1, 0, 0);
  const copy = () => { const t = fxT1.getContext('2d'); t.setTransform(1, 0, 0, 1, 0, 0); t.clearRect(0, 0, W, H); t.drawImage(cv, 0, 0); };
  const cz = fx.censor;
  if (cz) {
    const [bx, by, bw, bh] = censorBox(cz, kf).map(v => Math.round(v));
    if (cz.mode === 'black') { x.fillStyle = '#000'; x.fillRect(bx * k, by * k, bw * k, bh * k); }
    else if (S.fxLite) { fxSkipped = true; x.fillStyle = 'rgba(0,0,0,.55)'; x.fillRect(bx * k, by * k, bw * k, bh * k); }
    else { copy(); x.save(); x.beginPath(); x.rect(bx * k, by * k, bw * k, bh * k); x.clip(); x.filter = `blur(${(cz.blur * k).toFixed(2)}px)`; x.drawImage(fxT1, 0, 0); x.restore(); x.filter = 'none'; }
  }
  const b = fx.bright;
  if (b && b.amt > 0) {                         // eq brightness: adds the same amount to R, G and B
    const d = Math.round(b.amt / 100 * Math.sin(2 * Math.PI * u * b.hz) * 298);
    if (d > 0) { x.globalCompositeOperation = 'lighter'; x.fillStyle = `rgb(${d},${d},${d})`; x.fillRect(0, 0, W, H); }
    else if (d < 0) {                           // subtract: invert, add, invert back
      x.globalCompositeOperation = 'difference'; x.fillStyle = '#fff'; x.fillRect(0, 0, W, H);
      x.globalCompositeOperation = 'lighter'; x.fillStyle = `rgb(${-d},${-d},${-d})`; x.fillRect(0, 0, W, H);
      x.globalCompositeOperation = 'difference'; x.fillStyle = '#fff'; x.fillRect(0, 0, W, H);
    }
    x.globalCompositeOperation = 'source-over';
  }
  const sh = fx.shake;
  if (sh) {
    const m = Math.ceil(sh.amt / 2) * 2, hz = sh.hz;
    const ox = Math.floor(m + m * (0.6 * Math.sin(2 * Math.PI * hz * u) + 0.4 * Math.sin(2 * Math.PI * hz * 1.7 * u + 1.3)));
    const oy = Math.floor(m + m * (0.6 * Math.cos(2 * Math.PI * hz * 1.3 * u + 0.7) + 0.4 * Math.cos(2 * Math.PI * hz * 2.1 * u)));
    copy(); x.fillStyle = '#000'; x.fillRect(0, 0, W, H);
    x.drawImage(fxT1, ox * k, oy * k, (OW - 2 * m) * k, (OH - 2 * m) * k, 0, 0, W, H);
  }
  const gl = fx.glitch;
  if (gl) {
    const a = s.tin / 2, e = a + Math.max(1, Math.round(gl.dur * FPS));
    if (kf >= a && kf < e) {
      const A = gl.amt, A2 = Math.max(1, Math.floor(A / 2)), even = kf % 2 === 0;
      const [rh, bh, gv] = even ? [-A, A, 0] : [A2, -A2, Math.max(1, Math.floor(A2 / 2))];
      copy();
      const chan = (c, col) => { const t = c.getContext('2d'); t.setTransform(1, 0, 0, 1, 0, 0); t.globalCompositeOperation = 'source-over'; t.drawImage(fxT1, 0, 0);
        t.globalCompositeOperation = 'multiply'; t.fillStyle = col; t.fillRect(0, 0, W, H); t.globalCompositeOperation = 'source-over'; };
      chan(fxR, '#f00'); chan(fxG, '#0f0'); chan(fxB, '#00f');
      x.fillStyle = '#000'; x.fillRect(0, 0, W, H); x.globalCompositeOperation = 'lighter';
      x.drawImage(fxR, rh * k, 0); x.drawImage(fxG, 0, gv * k); x.drawImage(fxB, bh * k, 0);
      x.globalCompositeOperation = 'source-over';
    }
  }
  const lk = fx.leak;
  if (lk) { const img = leakPic(), al = lk.amt / 100 * (0.5 - 0.5 * Math.cos(2 * Math.PI * u / lk.period));
    if (img && al > 0) { x.globalAlpha = al; x.drawImage(img, 0, 0, W, H); x.globalAlpha = 1; } }
}
/* the censor box on the preview while you edit it (Clips step, selected cut) */
function drawCensorBox() {
  const s = selSec(), rec = s && recOf(s), cz = rec && rec.fx && rec.fx.censor;
  if (S.phase !== 'clips' || !cz || !cz.on || !$('#fx-box').open || !(S.t >= s.start - 0.02 && S.t < s.end + 0.02)) return;
  const k = W / OW, kf = Math.floor((S.t - S.a) * FPS + 1e-6) - s.clipF0, [bx, by, bw, bh] = censorBox(cz, kf);
  sctx.setTransform(1, 0, 0, 1, 0, 0); sctx.strokeStyle = '#ff5a5a'; sctx.lineWidth = 2; sctx.setLineDash([6, 4]);
  sctx.strokeRect(bx * k, by * k, bw * k, bh * k); sctx.setLineDash([]);
}
/* --- the Effects panel */
function fxRec() { const rec = recOf(selSec()); if (!rec) return null; if (!rec.fx) rec.fx = FXD(); for (const [k, v] of Object.entries(FXD())) if (!rec.fx[k]) rec.fx[k] = v; return rec; }
/* Looks: the Timeline's picture effects on a Beat Sync cut. rec.lfx = [{t, on, a, s}] exactly like a Timeline clip's list. */
const BS_LFX = ['sharp', 'vhs', 'rgb', 'chroma', 'bloom', 'vig', 'bars', 'mirror', 'flipv', 'kmirror', 'kaleido', 'mtile', 'swirl', 'bulge', 'dirblur', 'rgbsmear', 'glowedge', 'streak', 'halftone',
  'slice', 'stretch', 'drip', 'wave', 'blocks', 'squares', 'flicker', 'strobe', 'invflash', 'expo', 'rays', 'scan', 'grain', 'dust', 'depix', 'defocus',
  'duotone', 'keepcol', 'hkbw', 'noir', 'coldfade', 'bluemono', 'warmfilm', 'tealorange', 'bleach', 'neon', 'pastel', 'night', 'thresh'];
const lfxOn = rec => { const L = rec && rec.lfx ? rec.lfx.filter(e => e && e.on !== false && BS_LFX.includes(e.t)) : []; return L.length ? L : null; };
const bsLfxShelves = () => [['Glitch', ['slice', 'stretch', 'drip', 'wave', 'blocks', 'squares', 'rgbsmear', 'rgb']], ['Flicker &amp; Light', ['flicker', 'strobe', 'invflash', 'expo', 'streak', 'rays', 'glowedge', 'bloom']],
  ['Texture', ['scan', 'halftone', 'grain', 'dust', 'vhs']], ['Lens', ['swirl', 'bulge', 'kaleido', 'mtile', 'depix', 'defocus', 'dirblur', 'chroma']], ['Looks', FX2_LOOKS], ['Picture', ['sharp', 'vig', 'bars', 'mirror', 'flipv', 'kmirror']]];       // (built when needed: FX2_LOOKS comes later in the page)
function paintLfx(rec) {
  const box = $('#lfx-chips'), rows = $('#lfx-rows'), L = (rec && rec.lfx) || [];
  if (!box.firstChild) box.innerHTML = bsLfxShelves().map(([g, ks]) => `<div class="lfx-g">${g}</div>` + ks.filter(t => BS_LFX.includes(t)).map(t => `<button class="chipb" data-lfx="${t}" title="${esc(TL_FXDEF[t][1])}">${TL_FXDEF[t][3]}<span>${TL_FXDEF[t][0]}</span></button>`).join('')).join('');
  $('#lfx-all').classList.toggle('hidden', !L.some(e => e.on !== false));
  box.querySelectorAll('button').forEach(b => b.classList.toggle('on', L.some(e => e.t === b.dataset.lfx && e.on !== false)));
  const act = L.filter(e => e.on !== false && TL_FXDEF[e.t] && (TL_FXDEF[e.t][2].length || FX2_MODES[e.t] || FX2_COLS[e.t])), sig = act.map(e => e.t).join();
  if (rows.dataset.sig !== sig || !rows.contains(document.activeElement)) { rows.dataset.sig = sig;
    rows.innerHTML = act.map(e => { const d = TL_FXDEF[e.t], many = d[2].filter(Boolean).length > 1 || FX2_MODES[e.t] || FX2_COLS[e.t];
      return (many ? `<div class="lbl" style="margin:8px 0 2px">${d[0]}</div>` : '') +
        (FX2_MODES[e.t] ? `<div class="srow"><span class="sl">Style</span><div class="seg mini">${FX2_MODES[e.t].map(([v, n]) => `<button class="btn sm${(e.m || FX2_MODES[e.t][0][0]) === v ? ' primary' : ''}" data-lfm="${e.t}:${v}">${n}</button>`).join('')}</div></div>` : '') +
        (FX2_COLS[e.t] ? `<div class="srow"><span class="sl">Colour</span>${FX2_COLS[e.t].map((dc, q) => `<label class="sub" style="display:inline-flex;align-items:center;gap:5px;margin-right:10px">${FX2_COLNAMES[e.t][q]} <input type="color" data-lfc="${e.t}:${q ? 'col2' : 'col'}" value="${/^#[0-9a-f]{6}$/i.test(e[q ? 'col2' : 'col'] || '') ? e[q ? 'col2' : 'col'] : dc}"></label>`).join('')}</div>` : '') +
        d[2].map((lab, j) => { const key = ['a', 's', 'sp'][j]; if (!lab) return ''; const v = Math.round(e[key] == null ? (key === 'sp' ? 50 : 0) : e[key]);
          return `<div class="srow"><span class="sl">${many ? lab : d[0]}</span><input type="range" min="0" max="100" step="1" value="${v}" data-lfk="${e.t}:${key}"><span class="val" data-lfv="${e.t}:${key}">${v}%</span></div>`; }).join(''); }).join(''); }
  else act.forEach(e => ['a', 's', 'sp'].forEach(key => { const v = rows.querySelector(`[data-lfv="${e.t}:${key}"]`); if (v) v.textContent = Math.round(e[key] || 0) + '%'; }));
}
function bsLfx(cv, lf, kf) {          // on the preview: the Timeline's own effect code, run on the finished cut picture
  const out = tlFxSource({ fx: lf, _m: { w: OW, h: OH } }, kf, cv); if (out === cv) return;
  const x = cv.getContext('2d'); x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.filter = 'none'; x.globalCompositeOperation = 'copy'; x.drawImage(out, 0, 0, cv.width, cv.height); x.globalCompositeOperation = 'source-over';
}
function paintFx(rec) {
  const f = Object.assign(FXD(), rec && rec.fx || {}), on = Object.keys(f).filter(k => f[k].on), nl = (lfxOn(rec) || []).length;
  paintLfx(rec); moPaint('cut', rec && rec.mo); $('#mo-cut-tag').classList.toggle('hidden', !moOn(rec && rec.mo));
  $('#fx-tag').textContent = on.length + nl ? (on.length + nl) + ' on' : ''; $('#fx-tag').classList.toggle('hidden', !(on.length + nl));
  $('#fx-list').querySelectorAll('.fxi').forEach(el => { if (f[el.dataset.fx]) el.classList.toggle('off', !f[el.dataset.fx].on); });
  $('#fx-list').querySelectorAll('[data-fxon]').forEach(el => { el.checked = !!f[el.dataset.fxon].on; });
  for (const el of $('#fx-list').querySelectorAll('[data-fk]')) {
    const [a, b] = el.dataset.fk.split(':'), v = f[a][b];
    if (a === 'censor') { el.max = b === 'x' || b === 'w' ? OW : b === 'y' || b === 'h' ? OH : el.max; }
    if (document.activeElement !== el) el.value = v;
    const lab = $('#fx-list').querySelector(`[data-fv="${a}:${b}"]`); if (lab) lab.textContent = (+v).toFixed(b === 'dur' || b === 'hz' || b === 'period' ? (b === 'dur' ? 2 : 1) : 0) + FX_UNIT[a + ':' + b];
  }
  const cz = f.censor;
  $('#cz-mode').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.m === cz.mode));
  $('#cz-blur-row').classList.toggle('hidden', cz.mode === 'black');
  const s = selSec(), tr = cz.track;
  $('#cz-untrack').classList.toggle('hidden', !tr);
  $('#cz-note').textContent = tr ? (tr.boxes.length !== (s && s.L) || tr.sig !== trackSig(s) ? '⚠ the cut changed since tracking — track again' : `following an object (${tr.tracker || 'OpenCV'}, ${tr.boxes.length} frames${tr.lost ? `, lost on ${tr.lost}` : ''})`) : '';
}
$('#lfx-chips').addEventListener('click', e => { const b = e.target.closest('[data-lfx]'), s = selSec(), rec = recOf(s); if (!b || !rec) return;
  rec.lfx = rec.lfx || []; const i = rec.lfx.findIndex(x => x.t === b.dataset.lfx);
  if (i >= 0) rec.lfx.splice(i, 1); else rec.lfx.push({ t: b.dataset.lfx, on: true, a: FX2_LOOKS.includes(b.dataset.lfx) ? 100 : 50, s: 50, ...fx2Defaults(b.dataset.lfx) });
  paintFx(rec); paintCutRow(s); if (!S.playing) peekCutKeep(s); });
$('#lfx-rows').addEventListener('input', e => { const s = selSec(), rec = recOf(s); if (!rec) return;
  if (e.target.dataset.lfc) { const [t, ck] = e.target.dataset.lfc.split(':'), x = (rec.lfx || []).find(v => v.t === t); if (x) { x[ck] = e.target.value; if (!S.playing) peekCutKeep(s); } return; }
  const k = e.target.dataset.lfk; if (!k) return; const [t, key] = k.split(':'), x = (rec.lfx || []).find(v => v.t === t); if (!x) return; x[key || 'a'] = +e.target.value; paintLfx(rec); });
$('#lfx-all').addEventListener('click', () => { const s0 = selSec(), rec0 = recOf(s0); if (!rec0 || !rec0.lfx) return; pushUndo(); let n = 0;
  for (const s of S.sections) { const r = recOf(s); if (!r || r === rec0) continue; r.lfx = rec0.lfx.map(e => ({ ...JSON.parse(JSON.stringify(e)), ...(FX2_ALL.includes(e.t) ? { seed: 1 + Math.floor(Math.random() * 99999) } : {}) })); n++; }
  S.sections.forEach(s => paintCutRow(s)); toast(`These effects are now on <b>${n + 1}</b> cuts.`, 'ok'); });
$('#lfx-rows').addEventListener('click', e => { const b = e.target.closest('[data-lfm]'), s = selSec(), rec = recOf(s); if (!b || !rec) return;
  const [t, v] = b.dataset.lfm.split(':'), x = (rec.lfx || []).find(q => q.t === t); if (!x) return; x.m = v; $('#lfx-rows').dataset.sig = ''; paintLfx(rec); if (!S.playing) peekCutKeep(s); });
$('#fx-list').addEventListener('input', e => {
  if (e.target.dataset.lfk) return;
  const rec = fxRec(), s = selSec(); if (!rec) return;
  const el = e.target;
  if (el.dataset.fxon) rec.fx[el.dataset.fxon].on = el.checked;
  else if (el.dataset.fk) { const [a, b] = el.dataset.fk.split(':'); rec.fx[a][b] = +el.value; if (!rec.fx[a].on) rec.fx[a].on = true; }
  else return;
  paintFx(rec); paintCutRow(s); if (!S.playing) peekCutKeep(s);
});
$('#cz-mode').onclick = e => { const b = e.target.closest('button'), rec = fxRec(); if (!b || !rec) return; rec.fx.censor.mode = b.dataset.m; rec.fx.censor.on = true; paintFx(rec); peekCutKeep(selSec()); };
$('#cz-untrack').onclick = () => { const rec = fxRec(); if (!rec) return; rec.fx.censor.track = null; paintFx(rec); peekCutKeep(selSec()); };
$('#fx-box').addEventListener('toggle', () => { if ($('#fx-box').open) paintFx(recOf(selSec())); });
/* keep the playhead where it is if it's already inside the cut (so you see the effect where you are) */
function peekCutKeep(s) { if (!s) return; if (S.t >= s.start && S.t < s.end) { pause(); return; } peekCut(s); }

