/* ---- Beat Sync: Effect Controls of the selected cut. Position X / Y, Scale and Rotation of the cut's own picture, each with a
   stopwatch: off = one value for the whole cut; on = keyframes (set the playhead, change the value: a keyframe is made or moved).
   Stored in rec.mo.p (still value) and rec.mo.kf ({x, y, s, r}: [[local frame, value], ...]); moSeries() turns them into the
   same per-frame shift / scale / turn the preview draws and the renderer gets (as for Record Motion and Animate in / out).
   x / y are parts of the frame (so they survive a change of orientation), shown in pixels. */
const BSEC_P = [['x', 'Position X', 'px'], ['y', 'Position Y', 'px'], ['s', 'Scale', '%'], ['r', 'Rotation', '°']];
const BSEC_D = { x: 0, y: 0, s: 100, r: 0 };
const BSEC_LIM = { x: [-2, 2], y: [-2, 2], s: [5, 800], r: [-1080, 1080] };
function bsecSec() { const s = selSec(); return s && recOf(s) ? s : null; }
function bsecMo(rec, make) { if (!rec.mo && make) rec.mo = MO0(); const mo = rec.mo; if (!mo) return null; if (make) { mo.p = mo.p || { ...BSEC_D }; mo.kf = mo.kf || {}; } return mo; }
function bsecK(s) { return clamp(Math.floor((S.t - S.a) * FPS + 1e-6) - s.clipF0, 0, Math.max(0, Math.round(s.L) - 1)); }
function bsecKeys(mo, p) { return mo && mo.kf && Array.isArray(mo.kf[p]) && mo.kf[p].length ? mo.kf[p] : null; }
function bsecVal(mo, p, k) {
  const ks = bsecKeys(mo, p); if (!ks) return mo && mo.p && mo.p[p] != null ? +mo.p[p] : BSEC_D[p];
  if (k <= ks[0][0]) return +ks[0][1]; const L = ks[ks.length - 1]; if (k >= L[0]) return +L[1];
  for (let i = 0; i < ks.length - 1; i++) { const [a, va] = ks[i], [b, vb] = ks[i + 1]; if (k >= a && k <= b) { let q = b > a ? (k - a) / (b - a) : 0;
    const fe = mo.kfe && mo.kfe[p] && feelParse(mo.kfe[p][a]); if (fe) q = feelCurve(fe[0], fe[1], fe[2], q); return va + (vb - va) * q; } }
  return +L[1];
}
function bsecOn(mo) { return !!mo && ((mo.p && BSEC_P.some(([p]) => Math.abs((+mo.p[p] || 0) - BSEC_D[p]) > 1e-6)) || (mo.kf && BSEC_P.some(([p]) => bsecKeys(mo, p)))); }
/* the user's own transform, added to the Animation series (called from moSeries) */
function bsecApply(mo, N, FW, FH, dx, dy, sc, rot) {
  if (!bsecOn(mo)) return;
  for (let k = 0; k < N; k++) { dx[k] += bsecVal(mo, 'x', k) * FW; dy[k] += bsecVal(mo, 'y', k) * FH; sc[k] *= Math.max(0.0005, bsecVal(mo, 's', k) / 100); rot[k] += bsecVal(mo, 'r', k); }
}
/* set a property at local frame k: a keyframe when it is animated, else the still value */
function bsecSet(rec, p, v, k) {
  const mo = bsecMo(rec, true), [lo, hi] = BSEC_LIM[p]; v = clamp(+v, lo, hi); v = Math.round(v * (p === 'x' || p === 'y' ? 10000 : 100)) / (p === 'x' || p === 'y' ? 10000 : 100);
  const ks = bsecKeys(mo, p);
  if (ks) { const i = ks.findIndex(e => e[0] === k); if (i >= 0) ks[i][1] = v; else { ks.push([k, v]); ks.sort((a, b) => a[0] - b[0]); } }
  else mo.p[p] = v;
}
function bsecChanged(s, paint = true) { MOS.delete(recOf(s)); autosaveSoon(); if (paint) { bsecPaint(); paintCutRow(s); } if (!S.playing) peekCutKeep(s); }
function bsecSeekK(s, k) { if (S.playing) pause(); seek(S.a + (s.clipF0 + k + 0.5) / FPS); bsecPaint(); }
function bsecFmt(p, v) { return p === 'x' ? Math.round(v * OW) : p === 'y' ? Math.round(v * OH) : p === 's' ? Math.round(v * 10) / 10 : Math.round(v * 10) / 10; }
function bsecFrom(p, n) { return p === 'x' ? n / OW : p === 'y' ? n / OH : n; }
function bsecPaint() {
  const box = $('#bsec-box'); if (!box) return;
  const s = bsecSec(), rec = s && recOf(s), mo = rec && rec.mo, k = s ? bsecK(s) : 0, N = s ? Math.max(1, Math.round(s.L)) : 1;
  box.classList.toggle('dis', !s || !readyOf(s));
  $('#bsec-tag').classList.toggle('hidden', !bsecOn(mo));
  if (typeof bsecPaintFeel === 'function') bsecPaintFeel();
  $('#bsec-at').textContent = s ? `frame ${k + 1} of ${N} · ${(k / FPS).toFixed(2)}s into the cut` : '';
  for (const [p] of BSEC_P) {
    const row = box.querySelector(`.bsec-row[data-p="${p}"]`), ks = bsecKeys(mo, p), v = bsecVal(mo, p, k);
    row.querySelector('.bsec-sw').classList.toggle('on', !!ks);
    const num = row.querySelector('.bsec-num'), rg = row.querySelector('input[type=range]');
    if (document.activeElement !== num) num.value = bsecFmt(p, v);
    if (document.activeElement !== rg) rg.value = bsecFmt(p, v);
    const at = ks && ks.some(e => e[0] === k);
    row.querySelector('.bsec-key').classList.toggle('on', !!at);
    row.querySelector('.bsec-key').disabled = row.querySelector('.bsec-prev').disabled = row.querySelector('.bsec-next').disabled = !ks;
    const lane = row.querySelector('.bsec-lane');
    lane.innerHTML = (ks || []).map(e => `<i class="bsec-dia${e[0] === k ? ' on' : ''}" data-k="${e[0]}" style="left:${(e[0] / Math.max(1, N - 1)) * 100}%" title="Keyframe at frame ${e[0] + 1}"></i>`).join('')
      + `<b class="bsec-ph" style="left:${(k / Math.max(1, N - 1)) * 100}%"></b>`;
  }
}
const BSEC_HTML = `<details class="adv" id="bsec-box" open><summary>Effect Controls &middot; keyframes <span class="tagc hidden" id="bsec-tag">on</span></summary>
  <div class="advbody"><div class="sub">The cut's own picture. Click the <b>stopwatch</b> to animate a value: then move the playhead and change it, and a keyframe is made there. Drag the picture in the preview to move it, <b>Ctrl + wheel</b> to scale it.</div>
  <div class="sub" id="bsec-at"></div>
  ${BSEC_P.map(([p, n, u]) => `<div class="bsec-row" data-p="${p}"><button class="bsec-sw" title="Stopwatch: animate ${n} with keyframes (click again to stop and keep one value)"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 8v5l3 2M9 2h6M12 4a9 9 0 1 0 0 18 9 9 0 0 0 0-18z"/></svg></button>
    <span class="sl">${n}</span><input type="range" min="${p === 'x' ? -OW : p === 'y' ? -OH : p === 's' ? 5 : -180}" max="${p === 'x' ? OW : p === 'y' ? OH : p === 's' ? 400 : 180}" step="${p === 's' ? 0.5 : 1}">
    <input type="number" class="bsec-num" step="${p === 's' ? 0.5 : 1}" title="${n} (${u})"><span class="bsec-u">${u}</span>
    <button class="bsec-prev" title="Go to the previous keyframe">&#9664;</button><button class="bsec-key" title="Add / remove a keyframe here">&#9670;</button><button class="bsec-next" title="Go to the next keyframe">&#9654;</button>
    <div class="bsec-lane" title="Keyframes of this cut (click one to go to it)"></div></div>`).join('')}
  <div class="feelbox hidden" id="bsec-feel"><div class="lbl" style="margin:6px 0 4px">Motion feel <span class="r sub">how the keyframed moves travel</span></div>
    <div class="feel-grid" data-feel-grid></div>
    <div class="srow"><span class="sl">Slow part</span><div class="seg mini" data-feel-dir><button data-d="in" title="Starts slow and speeds up into the next keyframe">Start</button><button data-d="out" title="Leaves fast and lands softly">End</button><button data-d="io" title="Slow at both ends">Both</button></div></div>
    <div class="srow" data-feel-amtrow><span class="sl" data-feel-amtl>Amount</span><input type="range" data-feel-amt min="0" max="100" step="1"><span class="val" data-feel-amtv></span></div>
    <div class="srow"><span class="sl">Changes</span><div class="seg mini" id="bsec-feel-scope"><button data-v="all" class="on">Every move</button><button data-v="here">Move at playhead</button></div></div></div>
  <div class="row"><button class="link" id="bsec-reset">&#8634; reset position, scale &amp; rotation</button></div></div></details>`;
function bsecMount() {
  const tf = $('#tf-box'); if (!tf || $('#bsec-box')) return;
  tf.insertAdjacentHTML('beforebegin', BSEC_HTML);
  const box = $('#bsec-box');
  box.addEventListener('click', e => {
    const s = bsecSec(); if (!s) return; const rec = recOf(s), row = e.target.closest('.bsec-row'), p = row && row.dataset.p, k = bsecK(s);
    if (e.target.closest('#bsec-reset')) { pushUndo(); const mo = bsecMo(rec, true); mo.p = { ...BSEC_D }; mo.kf = {}; bsecChanged(s); return; }
    if (!p) return;
    const mo = bsecMo(rec, true), ks = bsecKeys(mo, p);
    if (e.target.closest('.bsec-sw')) { pushUndo(); if (ks) { mo.p[p] = bsecVal(mo, p, k); delete mo.kf[p]; } else mo.kf[p] = [[k, bsecVal(mo, p, k)]]; bsecChanged(s); return; }
    if (e.target.closest('.bsec-key') && ks) { pushUndo(); const i = ks.findIndex(x => x[0] === k); if (i >= 0) { const v = bsecVal(mo, p, k); ks.splice(i, 1); if (!ks.length) { delete mo.kf[p]; mo.p[p] = v; } } else bsecSet(rec, p, bsecVal(mo, p, k), k); bsecChanged(s); return; }
    if (e.target.closest('.bsec-prev') && ks) { const q = ks.filter(x => x[0] < k).pop(); if (q) bsecSeekK(s, q[0]); return; }
    if (e.target.closest('.bsec-next') && ks) { const q = ks.find(x => x[0] > k); if (q) bsecSeekK(s, q[0]); return; }
    const d = e.target.closest('.bsec-dia'); if (d) { bsecSeekK(s, +d.dataset.k); return; }
    const lane = e.target.closest('.bsec-lane'); if (lane) { const r = lane.getBoundingClientRect(); bsecSeekK(s, Math.round(clamp((e.clientX - r.left) / r.width, 0, 1) * (Math.max(1, Math.round(s.L)) - 1))); }
  });
  let pushed = false;
  box.addEventListener('pointerdown', e => { if (e.target.matches('input')) { pushUndo(); pushed = true; } });
  box.addEventListener('input', e => {
    const s = bsecSec(), row = e.target.closest('.bsec-row'); if (!s || !row || !e.target.matches('input')) return;
    if (!pushed) { pushUndo(); pushed = true; }
    const p = row.dataset.p, n = +e.target.value; if (!isFinite(n)) return;
    bsecSet(recOf(s), p, bsecFrom(p, n), bsecK(s)); bsecChanged(s, false);
    const other = e.target.type === 'range' ? row.querySelector('.bsec-num') : row.querySelector('input[type=range]'); other.value = n;
    const lane = row.querySelector('.bsec-lane'); if (bsecKeys(recOf(s).mo, p)) { bsecPaint(); } else if (lane) lane.title = '';
  });
  box.addEventListener('change', () => { pushed = false; const s = bsecSec(); if (s) { bsecPaint(); paintCutRow(s); } });
  box.addEventListener('keydown', e => e.stopPropagation());
}
/* preview: a picture that already fits its frame exactly is moved (Position) instead of panned; Ctrl + wheel below 100% scales it */
function bsecDragStart(h, ev) {
  const s = h.s, rec = recOf(s), k = bsecK(s); pushUndo();
  const mo = bsecMo(rec, true);
  S.mvDrag = { s, rec, k, x: h.x, y: h.y, x0: bsecVal(mo, 'x', k), y0: bsecVal(mo, 'y', k), moved: false };
  stage.setPointerCapture(ev.pointerId); ev.preventDefault();
}
stageOn('pointermove', ev => {
  const d = S.mvDrag; if (!d) return;
  const q = stage.getBoundingClientRect(), x = (ev.clientX - q.left) / q.width * OW, y = (ev.clientY - q.top) / q.height * OH;
  if (!d.moved && Math.hypot(x - d.x, y - d.y) < 3) return; d.moved = true; stage.classList.add('panning');
  let nx = d.x0 + (x - d.x) / OW, ny = d.y0 + (y - d.y) / OH;
  if (!ev.altKey) { if (Math.abs(nx) * OW < 8) nx = 0; if (Math.abs(ny) * OH < 8) ny = 0; }          // snaps to the centre (Alt: no snap)
  bsecSet(d.rec, 'x', nx, d.k); bsecSet(d.rec, 'y', ny, d.k); bsecChanged(d.s, false); bsecPaint();
}, true);
stageOn('pointerup', () => { const d = S.mvDrag; if (!d) return; S.mvDrag = null; stage.classList.remove('panning'); if (d.moved) { paintCutRow(d.s); bsecPaint(); } }, true);
stageOn('wheel', ev => {              // Ctrl + wheel: below 100% (or back up to it) = the cut's Scale; above it the Transform zoom takes over
  if (!ev.ctrlKey && !ev.metaKey) return; const h = panHit(ev); if (!h || h.k >= 0) return;
  const tf = h.tgt.tf || TF0(), z = tf.lock === false ? Math.min(tf.zx, tf.zy) : tf.zoom, mo = bsecMo(h.rec, false), k = bsecK(h.s), sc = bsecVal(mo, 's', k);
  if (!((z <= 100 && ev.deltaY > 0) || sc < 100 - 1e-6 || bsecKeys(mo, 's'))) return;
  ev.preventDefault(); ev.stopImmediatePropagation();
  if (!S.wheelUndo || performance.now() - S.wheelUndo > 800) pushUndo(); S.wheelUndo = performance.now();
  const step = ev.deltaY < 0 ? 1.05 : 1 / 1.05, nv = bsecKeys(mo, 's') ? sc * step : Math.min(100, sc * step);
  bsecSet(h.rec, 's', nv, k); bsecChanged(h.s, false); bsecPaint();
}, { capture: true, passive: false });
setInterval(() => { const b = $('#bsec-box'); if (b && b.open && b.offsetParent && S.phase === 'clips') bsecPaint(); }, 200);
bsecMount();
/* Beat Sync cut keyframes: the same Motion feel picker (mo.kfe[p][k] = 'feel:dir:amount' on the keyframe a move leaves) */
var BSEC_FEEL_SCOPE = 'all', bsecFeelPushed = false;
function bsecFeelMoves(mo, k, here) { const out = []; for (const [p] of BSEC_P) { const ks = bsecKeys(mo, p); if (!ks || ks.length < 2) continue;
  for (let i = 0; i < ks.length - 1; i++) { const a = ks[i][0], b = ks[i + 1][0]; if (!here || (k >= a && k < b) || (k === b && i === ks.length - 2)) out.push([p, a]); } } return out; }
function bsecPaintFeel() {
  const fb = $('#bsec-feel'); if (!fb) return; const s = bsecSec(), mo = s && recOf(s).mo, mv = mo ? bsecFeelMoves(mo, bsecK(s), false) : [];
  fb.classList.toggle('hidden', !mv.length); if (!mv.length) return;
  const here = bsecFeelMoves(mo, bsecK(s), true)[0] || mv[0], fe = mo.kfe && mo.kfe[here[0]] && feelParse(mo.kfe[here[0]][here[1]]);
  if (document.activeElement !== fb.querySelector('[data-feel-amt]')) fb._feel = fe ? { f: fe[0], d: fe[1], a: fe[2] } : { f: 'linear', d: 'io', a: 50 };
  feelPickerPaint(fb);
}
feelPickerInit($('#bsec-feel'), (F, what) => {
  const s = bsecSec(); if (!s) return; const mo = recOf(s).mo, mv = mo ? bsecFeelMoves(mo, bsecK(s), BSEC_FEEL_SCOPE === 'here') : []; if (!mv.length) return;
  if (what !== 'a' || !bsecFeelPushed) { pushUndo(); bsecFeelPushed = what === 'a'; }
  mo.kfe = mo.kfe || {}; const code = `${F.f}:${F.d}:${Math.round(F.a)}`;
  for (const [p, a] of mv) { mo.kfe[p] = { ...(mo.kfe[p] || {}) }; mo.kfe[p][a] = code; }
  bsecChanged(s);
});
$('#bsec-feel').querySelector('[data-feel-amt]').addEventListener('change', () => { bsecFeelPushed = false; });
$('#bsec-feel-scope').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; BSEC_FEEL_SCOPE = b.dataset.v; $('#bsec-feel-scope').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); });
/* ---- Copy / paste between Beat Sync and the Timeline (also between two Kiru windows, through Kiru's shared clipboard file).
   Beat Sync Ctrl+C: the cut (its clip, start in the clip, speed, effects, colour, motion, cut-out) + what its media is.
   Timeline Ctrl+C: the clip, as before. Ctrl+V takes whatever was copied last, in either editor, and translates it:
     Beat Sync cut -> Timeline clip: as long as the cut, same start / speed / mute / volume, Fill & Crop = scaled to cover, the cut's
       effects as their Timeline twins, Looks, colour grade, background removal, Animation in / out, and its Effect Controls
       Position / Scale / Rotation (+ keyframes) as Timeline keyframes
     Timeline clip -> Beat Sync cut (the selected one): the same in reverse (the Timeline's own Position / Scale / Rotation keyframes
       become the cut's Effect Controls keyframes) */
const bsMediaDesc = e => e ? { name: e.name, kind: e.kind || 'video', size: e.size || 0, path: e.path || '', dur: e.dur || 0, w: e.w || 0, h: e.h || 0, audio: !!e.audio, id: e.id || null,
  url: e.url || '', thumb: e.thumb || null, image: e.src || null, peakRate: 0 } : null;
const XC_FX_TL2BS = { shake: (f, a, s) => { f.shake = { on: true, amt: Math.round(a / 100 * 40), hz: Math.round(2 + s / 100 * 14) }; },
  leak: (f, a, s) => { f.leak = { on: true, amt: a, period: Math.round((6 - s / 100 * 5) * 10) / 10 }; }, glitch: f => { f.glitch = { on: true }; },
  zblur: (f, a) => { f.zblur = { on: true, amt: Math.round(a * 3) }; } };
/* Beat Sync cut record (+ its length in frames) -> a Timeline clip (mid = placeholder, filled in when the media is found) */
function xcBsToTl(rec, md, L) {
  const W = tlW(), H = tlH(), m = { ...md, w: md.w || W, h: md.h || H }, k0 = Math.min(W / m.w, H / m.h);
  const c = { id: 'c0', mid: '__xc', track: 'V1', start: 0, dur: Math.max(2, Math.round(L || (m.kind === 'photo' ? 5 * FPS : (m.dur || 2) * FPS))), in: Math.max(0, +rec.start || 0),
    speed: clamp(+rec.speed || 1, 0.1, 5), p: tlDefaults(m), kf: {}, audioOnly: false };
  const cover = Math.max(W / (m.w * k0), H / (m.h * k0)) * 100;
  if ((rec.fill || 'crop') === 'crop') c.p.scale = Math.round(cover * 100) / 100;
  else if (rec.fill === 'stretch') { c.p.uniform = false; c.p.scaleW = Math.round(W / (m.w * k0) * 10000) / 100; c.p.scaleH = Math.round(H / (m.h * k0) * 10000) / 100; }
  if (rec.mute) c.p.mute = true; if (rec.vol != null) c.p.volume = clamp(+rec.vol, 0, 200);
  const miss = new Set(), fx = bsFxToTl(rec, miss); if (rec.mirror) fx.unshift({ t: 'mirror', on: true, a: 100, s: 50 }); if (fx.length) c.fx = fx;
  if (rec.bgr && rec.bgr.on) c.p.bgr = { ...rec.bgr, bg: rec.bgr.bg === 'bin' ? 'black' : rec.bgr.bg, bgClip: null };
  if (rec.grade) c.p.grade = JSON.parse(JSON.stringify(rec.grade));
  if (rec.curve && rec.curve.on) c.curve = JSON.parse(JSON.stringify(rec.curve));
  const mo = rec.mo ? JSON.parse(JSON.stringify(rec.mo)) : null;
  if (mo && bsecOn(mo)) {                               // Effect Controls -> keyframes on top of the clip's own place / size
    const base = { pos: c.p.pos.slice(), scale: c.p.scale, rot: c.p.rot || 0 }, r2 = v => Math.round(v * 100) / 100;
    const keysOf = p => bsecKeys(mo, p) ? bsecKeys(mo, p).map(e => e[0]) : [];
    const frames = [...new Set([...keysOf('x'), ...keysOf('y')])].sort((a, b) => a - b);
    const at = (p, k) => bsecVal(mo, p, k);
    if (frames.length) c.kf.pos = frames.map(k => [k, [r2(base.pos[0] + at('x', k) * W), r2(base.pos[1] + at('y', k) * H)]]);
    else c.p.pos = [r2(base.pos[0] + at('x', 0) * W), r2(base.pos[1] + at('y', 0) * H)];
    const sk = keysOf('s'); if (sk.length) c.kf.scale = sk.map(k => [k, r2(base.scale * at('s', k) / 100)]); else c.p.scale = r2(base.scale * at('s', 0) / 100);
    if (c.p.uniform === false) { c.p.scaleW = r2(c.p.scaleW * at('s', 0) / 100); c.p.scaleH = r2(c.p.scaleH * at('s', 0) / 100); }
    const rk = keysOf('r'); if (rk.length) c.kf.rot = rk.map(k => [k, r2(base.rot + at('r', k))]); else c.p.rot = r2(base.rot + at('r', 0));
    delete mo.p; delete mo.kf;
  }
  if (mo && moOn(mo)) c.mo = mo;
  return { clip: c, miss: [...miss] };
}
/* Timeline clip -> a Beat Sync cut record (b = placeholder, filled in when the media is in the bin) */
function xcTlToBs(c, md) {
  const W = tlW(), H = tlH(), m = { ...md, w: md.w || W, h: md.h || H }, k0 = Math.min(W / m.w, H / m.h), cover = Math.max(W / (m.w * k0), H / (m.h * k0)) * 100;
  const p = c.p || tlDefaults(m), sc0 = p.uniform === false ? Math.min(p.scaleW, p.scaleH) : p.scale;
  const fill = p.uniform === false && Math.abs(p.scaleW - p.scaleH) > 1 ? 'stretch' : sc0 >= (100 + cover) / 2 - 0.5 ? 'crop' : 'fit';
  const ref = fill === 'crop' ? cover : 100;
  const rec = { b: '__xc', fill, speed: clamp(+c.speed || 1, SPEED_MIN, SPEED_MAX), sync: false, start: Math.max(0, Math.round((+c.in || 0) * 100) / 100), layout: 'single' };
  if (p.mute) rec.mute = true; if (p.volume != null && p.volume !== 100) rec.vol = clamp(Math.round(p.volume), 0, 200);
  if (p.bgr && p.bgr.on) rec.bgr = { ...p.bgr, bg: p.bgr.bg === 'bin' ? 'black' : p.bgr.bg, bgClip: null };
  if (p.grade) rec.grade = JSON.parse(JSON.stringify(p.grade));
  if (c.curve && c.curve.on) rec.curve = JSON.parse(JSON.stringify(c.curve));
  const fx = {}, lfx = [];
  for (const e of c.fx || []) { if (e.on === false) continue; if (XC_FX_TL2BS[e.t]) XC_FX_TL2BS[e.t](fx, +e.a || 50, +e.s || 50); else if (e.t === 'mirror') rec.mirror = true; else if (BS_LFX.includes(e.t)) lfx.push({ t: e.t, on: true, a: e.a, s: e.s, sp: e.sp, seed: e.seed, m: e.m, col: e.col, col2: e.col2 }); }
  if (Object.keys(fx).length) rec.fx = fx; if (lfx.length) rec.lfx = lfx;
  const mo = c.mo && moOn(c.mo) ? JSON.parse(JSON.stringify(c.mo)) : (typeof tlMgToMo === 'function' ? tlMgToMo(c) : null) || MO0();
  mo.p = { x: 0, y: 0, s: 100, r: 0 }; mo.kf = {};
  const r4 = v => Math.round(v * 10000) / 10000, r2 = v => Math.round(v * 100) / 100;
  const pos0 = p.pos || [W / 2, H / 2];
  const posK = c.kf && c.kf.pos, scK = c.kf && (c.kf.scale || c.kf.scaleW), rotK = c.kf && c.kf.rot;
  if (posK && posK.length) { mo.kf.x = posK.map(([k, v]) => [k, r4((v[0] - W / 2) / W)]); mo.kf.y = posK.map(([k, v]) => [k, r4((v[1] - H / 2) / H)]); }
  else { mo.p.x = r4((pos0[0] - W / 2) / W); mo.p.y = r4((pos0[1] - H / 2) / H); }
  if (scK && scK.length) mo.kf.s = scK.map(([k, v]) => [k, r2(v / ref * 100)]); else mo.p.s = r2(sc0 / ref * 100);
  if (rotK && rotK.length) mo.kf.r = rotK.map(([k, v]) => [k, r2(v)]); else mo.p.r = r2(p.rot || 0);
  if (moOn(mo)) rec.mo = mo;
  return rec;
}
async function xcBinAdopt(md) {           // the media of a pasted clip, as a Beat Sync bin entry (the same file if it is here already)
  if (!md) return null;
  let e = S.bin.find(x => (md.id && x.id === md.id) || (x.name === md.name && (!md.size || !x.size || x.size === md.size) && (x.kind || 'video') === (md.kind || 'video')));
  if (e && ready(e)) return e;
  if (!md.id) return null;
  const info = await fetch('/api/clip/' + md.id).then(q => q.ok ? q.json() : null).catch(() => null); if (!info || !info.id || info.status !== 'ready') return null;
  e = { lid: 'c' + (++binSeq), name: md.name, color: CLIP_COLORS[(binSeq - 1) % CLIP_COLORS.length], size: md.size || 0 }; binHydrate(e, info);
  S.bin.push(e); S.binById[e.lid] = e; renderBin(); return e;
}
/* Beat Sync side: Ctrl+C also tells the shared clipboard; Ctrl+V uses the newest copy, whichever editor it came from */
const bsClipKey0 = bsClipKey;
bsClipKey = function (k) {                // eslint-disable-line no-func-assign
  if (S.phase !== 'clips') return bsClipKey0(k);
  if (k === 'a' && manyList().length > 1) { manyAct('a'); return true; }
  if (k === 'c') { const r = bsClipKey0(k); const s = selSec(), rec = recOf(s); if (r && rec) { BSCLIP.at = Date.now(); BSCLIP.L = Math.max(2, Math.round(s.L || (s.f1 - s.f0)));
    kiruClipSend({ kind: 'bs', rec: BSCLIP.cut, tr: BSCLIP.tr || null, L: Math.max(2, Math.round(s.L || (s.f1 - s.f0))), media: bsMediaDesc(S.binById[rec.b]) }); } return r; }
  if (k !== 'v') return bsClipKey0(k);
  xcBsPaste(); return true;
};
async function xcBsPaste() {
  if (S.phase === 'clips' && manyList().length > 1 && BSCLIP.cut) return manyAct('v');
  const s = selSec(); if (!s) { toast('Click a cut first, then paste onto it.', 'bad'); return; }
  const sh = await kiruClipGet().catch(() => ({})) || {};
  const cand = [['bs', BSCLIP.at || 0], ['tl', TLCB.at || 0], ['sh', sh && (sh.kind === 'bs' || sh.kind === 'tl') && sh.at ? sh.at : 0]].sort((a, b) => b[1] - a[1])[0];
  if (!cand[1]) { if (BSCLIP.cut) bsClipKey0('v'); else toast('Nothing copied yet: select a cut (or a Timeline clip) and press Ctrl+C.', 'bad'); return; }
  if (cand[0] === 'bs' || (cand[0] === 'sh' && sh.kind === 'bs' && sh.rec === BSCLIP.cut)) { bsClipKey0('v'); return; }
  let rec, md;
  if (cand[0] === 'sh' && sh.kind === 'bs') { rec = JSON.parse(sh.rec); md = sh.media; }
  else { const js = cand[0] === 'tl' ? TLCB.clip : sh.clip, tm = cand[0] === 'tl' ? TLCB.media : sh.media; if (!js) return;
    const c = JSON.parse(js); if (c.text || c.adj || c.audioOnly) { toast('That Timeline clip is a text, an Adjustment Layer or a sound: only pictures and videos can go on a Beat Sync cut.', 'bad'); return; }
    md = tm || (cand[0] === 'tl' ? tlMediaDesc(TL.mediaById[c.mid]) : null); if (!md || md.kind === 'audio') { toast('That clip has no picture to put on a cut.', 'bad'); return; }
    rec = xcTlToBs(c, md); }
  const e = await xcBinAdopt(md); if (!e) { toast(`Could not find <b>${esc((md && md.name) || 'the clip')}</b> here. Add it to the bin first, then paste again.`, 'bad'); return; }
  pushUndo(); rec.b = e.lid; delete rec.cgSeen; S.cut[s.key] = rec;
  if (cand[0] === 'sh' && sh.tr) { const pk = pairKey(s); if (pk && sh.tr.t) S.trans[pk] = sh.tr.t; }
  rebuild(); recalcClips(); refreshClipUI(); renderBin(); paintCutCard();
  toast(`Pasted onto cut ${s.cutNo || ''}` + (cand[0] === 'tl' || (cand[0] === 'sh' && sh.kind === 'tl') ? ' from the Timeline: its clip, start, speed, effects, colour and Position / Scale / Rotation (as Effect Controls keyframes).' : '.'), 'ok');
}
/* Timeline side: a copied Beat Sync cut pastes as a clip at the playhead */
const tlPasteShared0 = tlPasteShared;
tlPasteShared = async function () {      // eslint-disable-line no-func-assign
  const sh = await kiruClipGet().catch(() => ({})) || {};
  const local = BSCLIP.at && BSCLIP.cut ? { at: BSCLIP.at, rec: BSCLIP.cut, media: (() => { try { return bsMediaDesc(S.binById[JSON.parse(BSCLIP.cut).b]); } catch (e) { return null; } })(), L: null } : null;
  const shBs = sh && sh.kind === 'bs' && sh.rec ? sh : null;
  const best = [local, shBs].filter(Boolean).sort((a, b) => (b.at || 0) - (a.at || 0))[0];
  const tlAt = Math.max(TLCB.at || 0, sh && sh.kind === 'tl' ? sh.at || 0 : 0);
  if (!best || (best.at || 0) <= tlAt) return tlPasteShared0();
  const rec = JSON.parse(best.rec), md = best.media; if (!md) { toast('That cut has no clip on it.', 'bad'); return; }
  const L = best.L || BSCLIP.L || null;
  const { clip, miss } = xcBsToTl(rec, md, L);
  const saved = { clip: TLCB.clip, media: TLCB.media, at: TLCB.at };
  TLCB.clip = JSON.stringify(clip); TLCB.media = md; TLCB.at = Date.now();          // (newer than anything in the shared file: the original paste takes it)
  try { await tlPasteShared0(); } finally { TLCB.clip = saved.clip; TLCB.media = saved.media; TLCB.at = saved.at; }
  toast('Pasted the Beat Sync cut as a clip at the playhead (its effects, colour and motion came along)' + (miss.length ? '. No Timeline twin for: ' + miss.join(', ') : '') + '.', 'ok');
};
/* ---- right-click a cut (the strip under the preview, or the list of cuts): Copy, Paste, Split, Delete */
function bsCutMenu(s, x, y, tAt) {
  if (!s) return; if (S.selCut !== s.key) selectCutKey(s.key, false);
  const rec = recOf(s), m = S.macros[macroIdx(s.mid)], first = s.gid === 'start';
  const inside = tAt != null && tAt > s.start + 2 / FPS && tAt < s.end - 2 / FPS, tSplit = inside ? tAt : (S.t > s.start + 2 / FPS && S.t < s.end - 2 / FPS ? S.t : (s.start + s.end) / 2);
  if (manyList().length > 1 && MANY.has(s.key)) return kMenu(x, y, [
    { label: T('Make them like this one'), dis: !rec, run: () => manyAct('like') }, { label: T('Paste'), dis: !BSCLIP.cut, run: () => manyAct('v') },
    { label: 'Paste Attributes (transition, effects, motion, speed: keeps this cut\u2019s clip)', dis: !BSCLIP.cut, run: () => manyAct('a') }, { label: T('Remove videos'), run: () => manyAct('del') }, '-', { label: T('Clear'), run: manyClear }]);
  kMenu(x, y, [
    { label: 'Copy (clip, transition, effects)', dis: !rec, run: () => bsClipKey('c') },
    { label: 'Paste', dis: !(BSCLIP.cut || TLCB.clip), run: () => xcBsPaste() },
    { label: 'Paste Attributes (transition, effects, motion, speed: keeps this cut\u2019s clip)', dis: !BSCLIP.cut || !rec, run: () => bsClipKey0('a') },
    { label: 'Duplicate onto the next cut', dis: !rec, run: () => bsClipKey0('d') }, '-',
    { label: 'Split here', dis: !m || s.end - s.start < 6 / FPS, run: () => { addCut(m, Math.round(tSplit * FPS) / FPS); toast('Cut split in two. Each half can get its own clip.', 'ok'); } },
    { label: first ? 'Delete cut (the first cut of a section stays: removes its video)' : 'Delete cut (joins the previous one)', run: () => {
      if (first) { if (!rec) return; pushUndo(); delete S.cut[s.key]; recalcClips(); refreshClipUI(); renderBin(); toast('Video removed from the first cut.', 'ok'); return; }
      removeCut(m, s.gid); toast('Cut deleted: the cut before it now runs on. Ctrl+Z brings it back.', 'ok'); } },
    { label: 'Remove video', dis: !rec, run: () => { pushUndo(); delete S.cut[s.key]; recalcClips(); refreshClipUI(); renderBin(); } },
  ]);
}
det.addEventListener('contextmenu', e => {
  if (!S.an || S.phase !== 'clips') return; e.preventDefault();
  const r = det.getBoundingClientRect(), t = dGeom().T(e.clientX - r.left), s = S.sections.find(x => t >= x.start && t < x.end);
  if (s) bsCutMenu(s, e.clientX, e.clientY, t);
});
clCuts.addEventListener('contextmenu', e => { const row = e.target.closest('[data-key]'); if (!row) return; e.preventDefault(); const s = S.sections.find(x => x.key === row.dataset.key); if (s) bsCutMenu(s, e.clientX, e.clientY, null); });
/* ---- Beat Sync overlays as layers: an overlay can carry on over the next cuts (v.span = how many), it then keeps playing where it
   was (a video / GIF does not restart at the cut), sits on every cut below it (so it moves with their transitions), has its own
   sound (v.vol, 0 = silent) and its own effects (v.fx, the Timeline's: Glitch, VHS, RGB split...).
   One list for the preview and the render: ovEffList(s) = this cut's own layers + the ones carried on from earlier cuts. */
const OV_FX = [['glitch', 'Glitch'], ['vhs', 'VHS'], ['rgb', 'RGB split'], ['chroma', 'Chromatic'], ['bloom', 'Glow'], ['vig', 'Vignette'], ['zblur', 'Zoom blur'], ['mirror', 'Mirror']];
function ovMoPart(mo, first, last) {               // a layer over several cuts: it animates in on its first cut, out on its last
  if (!mo || (first && last)) return mo;
  const m = JSON.parse(JSON.stringify(mo)); if (!first && m.in) m.in = { ...m.in, act: 'none' }; if (!last && m.out) m.out = { ...m.out, act: 'none' };
  if (m.raw) { if (!first) delete m.raw.in; if (!last) delete m.raw.out; delete m.raw.rec; }
  return moOn(m) ? m : null;
}
const OVMOS = new WeakMap();
function ovMoShift(mo, a, tail) {                 // a layer that comes in later / leaves earlier: its in and out move with it (seconds)
  if (!mo || (!a && !tail)) return mo; const sig = a + '|' + tail + '|' + JSON.stringify(mo), hit = OVMOS.get(mo); if (hit && hit.sig === sig) return hit.m;
  const m = JSON.parse(JSON.stringify(mo)); if (m.in && a) m.in = { ...m.in, delay: (+m.in.delay || 0) + a }; if (m.out && tail) m.out = { ...m.out, delay: (+m.out.delay || 0) + tail };
  OVMOS.set(mo, { sig, m }); return m;
}
function ovEffList(s) {
  const i = S.sections.indexOf(s), rec = recOf(s), out = [], N = Math.max(1, Math.round(s.L));
  for (let d = 30; d >= 1; d--) {                   // carried on from earlier cuts (oldest first: they sit under this cut's own ones)
    const p = S.sections[i - d], pr = p && recOf(p); if (!pr || !pr.ovs) continue;
    pr.ovs.forEach((v, j) => { const sp = Math.max(0, v.span | 0); if (sp < d) return;
      const t0 = Math.round(s.clipF0 - p.clipF0), w = ovWin(v, t0, N); if (!w) return;
      const last = sp === d || (ovStay(v) > 0 && w[1] < N), first = ovAt(v) > t0;
      out.push(Object.assign({}, v, { _key: p.key + ':' + j, _t0: t0, _from: p.key, fade: 0, _win: w[0] || w[1] < N ? w : null, mo: ovMoShift(ovMoPart(v.mo, first, last), first ? w[0] / FPS : 0, last ? (N - w[1]) / FPS : 0) })); });
  }
  ((rec && rec.ovs) || []).forEach((v, j) => { const sp = Math.max(0, v.span | 0), w = ovWin(v, 0, N); if (!w) return; const last = !sp || (ovStay(v) > 0 && w[1] < N);
    out.push(Object.assign({}, v, { _key: s.key + ':' + j, _win: w[0] || w[1] < N ? w : null, mo: ovMoShift(last ? v.mo : ovMoPart(v.mo, true, false), w[0] / FPS, last ? (N - w[1]) / FPS : 0) })); });
  return out;
}
/* preview: the cut is drawn with its effective list (its own layers stay editable, the carried-on ones are drawn only) */
const drawOverlays0 = drawOverlays;
drawOverlays = function (s, g) {                    // eslint-disable-line no-func-assign
  const rec = recOf(s); if (!rec) return;
  const eff = ovEffList(s); if (!eff.length) return;
  const own = rec.ovs; rec.ovs = eff;
  try { drawOverlays0(s, g); } finally { rec.ovs = own; }
};
setInterval(() => { const now = performance.now(); for (const r of ovEls.values()) if (!r.el.paused && now - (r.used || 0) > 300) r.el.pause(); }, 300);
/* the plan: every overlay sound as its own lane (from the cut the layer starts on to the last cut it covers) */
function ovSoundPlan() {
  const out = [];
  S.sections.forEach((s, i) => { const rec = recOf(s); if (!rec || !rec.ovs) return;
    rec.ovs.forEach(v => { const e = S.binById[v.lid]; if (!ready(e) || !e.audio || !(v.vol > 0) || e.kind === 'photo') return;
      const last = S.sections[Math.min(S.sections.length - 1, i + Math.max(0, v.span | 0))];
      const fA = Math.max(Math.round(s.f0), Math.round(s.clipF0) + ovAt(v)), fB = Math.min(Math.round(last.f1), ovStay(v) ? Math.round(s.clipF0) + ovAt(v) + ovStay(v) : 1e9); if (fB - fA < 2) return;
      out.push({ clip: e.id, f: fA, n: fB - fA, sp: +v.sp || 1, ss: Math.max(0, (+v.ss || 0) + (fA - s.clipF0 - ovAt(v)) / FPS * (+v.sp || 1)), vol: clamp(+v.vol, 0, 200) * gaClipsLv() / 100 }); });
  });
  return out;
}
/* the panel: three more controls on every overlay row */
const paintOverlays0 = paintOverlays;
paintOverlays = function (rec, live) {              // eslint-disable-line no-func-assign
  paintOverlays0(rec, live); if (live || !rec || !rec.ovs) return;
  const s = selSec(), i = S.sections.indexOf(s), left = Math.max(0, S.sections.length - 1 - i);
  rec.ovs.forEach((v, j) => {
    const row = $('#ovl-list').querySelector(`.ovr[data-j="${j}"]`), e = S.binById[v.lid]; if (!row || !e) return;
    const fx = (v.fx || []).filter(x => x.on !== false).map(x => x.t);
    row.querySelector('.ovmo').insertAdjacentHTML('beforebegin', ovMoreHTML(v, j, e, s));
    row.insertAdjacentHTML('beforeend', `<div class="ovlay">
      <div class="srow"><span class="sl">Carry on over</span><input type="number" min="0" max="${Math.min(30, left)}" step="1" value="${v.span | 0}" data-ospan="${j}" title="This layer stays on screen over this many of the next cuts (it keeps playing, it moves with their transitions)"><span class="sub">next cut${(v.span | 0) === 1 ? '' : 's'}${left ? '' : ' (this is the last cut)'}</span></div>
      ${e.audio && e.kind !== 'photo' ? `<div class="srow"><span class="sl">&#128266; Sound</span><input type="range" min="0" max="200" step="1" value="${v.vol | 0}" data-ovol="${j}" title="The layer's own sound (0 = silent)"><span class="val" data-ovolv="${j}">${(v.vol | 0) ? (v.vol | 0) + '%' : 'off'}</span></div>` : ''}
      <div class="ovfx"><span class="sl">Effects</span>${OV_FX.map(([t, n]) => `<button class="chip${fx.includes(t) ? ' on' : ''}" data-ofx="${j}:${t}" title="${n} on this layer only">${n}</button>`).join('')}</div></div>`);
  });
};
$('#ovl-list').addEventListener('input', e => {
  const el = e.target, rec = recOf(selSec()); if (!rec || !rec.ovs) return;
  if (el.dataset.ospan != null) { const v = rec.ovs[+el.dataset.ospan]; pushUndo(); v.span = clamp(Math.round(+el.value || 0), 0, 30); if (!v.span) delete v.span; autosaveSoon(); paintCutRow(selSec()); e.stopPropagation(); return; }
  if (el.dataset.ovol != null) { const v = rec.ovs[+el.dataset.ovol]; if (!ovVolPushed) { pushUndo(); ovVolPushed = true; } v.vol = clamp(Math.round(+el.value), 0, 200); if (!v.vol) delete v.vol;
    const lab = $('#ovl-list').querySelector(`[data-ovolv="${el.dataset.ovol}"]`); if (lab) lab.textContent = v.vol ? v.vol + '%' : 'off'; autosaveSoon(); e.stopPropagation(); }
}, true);
let ovVolPushed = false;
$('#ovl-list').addEventListener('change', e => { if (e.target.dataset.ovol != null || e.target.dataset.ospan != null) { ovVolPushed = false; e.stopPropagation(); paintOverlays(recOf(selSec())); } }, true);
$('#ovl-list').addEventListener('click', e => {
  const b = e.target.closest('[data-ofx]'); if (!b) return; e.stopPropagation();
  const rec = recOf(selSec()); if (!rec || !rec.ovs) return; const [j, t] = b.dataset.ofx.split(':'), v = rec.ovs[+j]; if (!v) return;
  pushUndo(); v.fx = (v.fx || []).filter(x => x.t !== t); if (!b.classList.contains('on')) v.fx.push({ t, on: true, a: t === 'vhs' ? 60 : 50, s: 50 }); if (!v.fx.length) delete v.fx;
  autosaveSoon(); paintOverlays(rec); paintCutRow(selSec());
}, true);

/* the preview stays where it is while a layer is being set up; it only jumps when the picked layer would not be on screen there */
function ovPeek(force) { const s = selSec(), rec = s && recOf(s), v = rec && rec.ovs && rec.ovs[S.ovSel | 0]; if (!s) return; pause();
  const a = v ? S.a + (s.clipF0 + ovAt(v)) / FPS : s.start, b = v && ovStay(v) ? a + ovStay(v) / FPS : s.end, din = v && v.mo && v.mo.in && v.mo.in.act !== 'none' ? +v.mo.in.dur || 0 : 0;
  if (!force && S.t >= Math.max(a, s.start) + Math.min(din, 0.3) && S.t < Math.min(b, s.end) - 1 / FPS) return;
  seek(Math.max(s.start, Math.min(Math.min(b, s.end) - 1.5 / FPS, Math.max(a, s.start) + Math.max(0.12, din + 0.05)))); }
