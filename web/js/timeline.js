/* =====================================================================================
   TIMELINE MODE (Premiere-style): project bin, program monitor, Effect Controls with
   keyframes, a 3 video + 2 audio track timeline, and an FFmpeg render of the sequence.
   The preview maths here (fit, anchor, crop, keyframe interpolation) is the same as app.py.
   ===================================================================================== */
const TL = {
  media: [], mediaById: {}, clips: [], seq: 0, sel: null, tool: 'select', snap: true,
  t: 0, playing: false, t0: 0, p0: 0, orient: 'landscape', markers: [], beats: [],
  tracks: { V1: {}, V2: {}, V3: {}, A1: {}, A2: {} },
  view: { pps: 60, x0: 0 }, undo: [], redo: [], drag: null, dirtyTL: true, looping: false, actx: null, hoverX: null,
};
const TL_ROWS = ['V3', 'V2', 'V1', 'A1', 'A2'], TL_HDR = 96, TL_RULER = 28;      // top to bottom; tracks can be added / removed (right-click a track header)
let TL_LAY = [1, 1];                                  // Workspace layout: how tall video / audio rows are against each other
const TL_RH = new Proxy({}, { get: (_, tr) => String(tr)[0] === 'V' ? 54 * TL_LAY[0] : 50 * TL_LAY[1] }), TL_GAP = 8, TL_MAXV = 40, TL_MAXA = 12;
const tlVRows = () => TL_ROWS.filter(r => r[0] === 'V'), tlARows = () => TL_ROWS.filter(r => r[0] === 'A');       // V: top first. A: A1 first
/* Solo: with a soloed audio track, every other audio track and the sound of the video clips go quiet (the pictures stay).
   With a soloed video track, the other video tracks are hidden (and silent). Mute / hide (the eye, the speaker) still work on top. */
const tlTrk = tr => TL.tracks[tr] || {};
const tlSoloAny = kind => TL_ROWS.some(r => r[0] === kind && tlTrk(r).solo);
const tlHidden = tr => !!tlTrk(tr).off || (tlSoloAny('V') && !tlTrk(tr).solo);                                                  // a video track's pictures
const tlMutedA = tr => tr[0] === 'V' ? (tlSoloAny('A') || (tlSoloAny('V') && !tlTrk(tr).solo)) : (!!tlTrk(tr).off || (tlSoloAny('A') && !tlTrk(tr).solo));   // a track's sound
const tlDim = tr => tr[0] === 'V' ? tlHidden(tr) : tlMutedA(tr);
function tlSetRows(nv, na) { TL_ROWS.length = 0; for (let i = nv; i >= 1; i--) TL_ROWS.push('V' + i); for (let i = 1; i <= na; i++) TL_ROWS.push('A' + i); }
const TL_ANCH = { tl: [0, 0], tc: [.5, 0], tr: [1, 0], ml: [0, .5], mc: [.5, .5], mr: [1, .5], bl: [0, 1], bc: [.5, 1], br: [1, 1] };
const TL_BLENDS = [['normal', 'Normal', 'source-over'], ['screen', 'Screen', 'screen'], ['multiply', 'Multiply', 'multiply'], ['overlay', 'Overlay', 'overlay'],
  ['darken', 'Darken', 'darken'], ['lighten', 'Lighten', 'lighten'], ['dodge', 'Color Dodge', 'color-dodge'], ['burn', 'Color Burn', 'color-burn'],
  ['hardlight', 'Hard Light', 'hard-light'], ['softlight', 'Soft Light', 'soft-light'], ['difference', 'Difference', 'difference'],
  ['exclusion', 'Exclusion', 'exclusion'], ['add', 'Add', 'lighter']];
const BGR_HTML = `<div class="bgr-box" data-bgr="{pf}">
  <div class="bigrow vrow"><label class="switch"><input type="checkbox" id="{pf}-bgr-on"><span></span></label><span><b>Remove background</b> &mdash; finds the person / subject on this PC (pictures and GIFs: any subject, drawn ones too)</span></div>
  <div class="sub" id="{pf}-bgr-st"></div>
<div class="row wrap" style="gap:8px"><button class="btn sm" data-cutfix="{pf}" title="Click or brush on any frame to say what stays and what goes. Kiru follows it through the clip.">&#9986; Fix the cut-out&hellip;</button><span class="sub" data-cutn="{pf}"></span></div>
  <div class="bgr-bar hidden" id="{pf}-bgr-bar" title="How far Kiru is through this clip"><i></i></div>
  <div class="srow" title="What to look for. Kiru finds the subject once per shot and then follows it, so arms and legs stay on. If it picks the wrong thing or misses a part, press Fix the cut-out."><span class="sl">Find</span><select class="seqsel" id="{pf}-bgr-model" style="flex:1;min-width:0"><option value="auto">Auto (person or anything)</option><option value="people">People (fast)</option><option value="any">Any subject (anime, objects)</option></select></div>
  <div class="srow"><span class="sl">Background</span><select class="seqsel" id="{pf}-bgr-bg" style="flex:1;min-width:0"><option value="transparent">Transparent</option><option value="color">Solid colour</option><option value="black">Black</option><option value="white">White</option><option value="bin">Image / video from the bin</option></select></div>
  <div class="srow hidden" id="{pf}-bgr-colrow"><span class="sl">Colour</span><input type="color" id="{pf}-bgr-color" value="#00b140" title="The colour that replaces the removed background, in the preview and in the exported video"><span class="val" id="{pf}-bgr-color-v"></span></div>
  <div class="bgr-warn hidden" id="{pf}-bgr-warn"></div>
  <div class="srow hidden" id="{pf}-bgr-cliprow"><span class="sl">From the bin</span><select class="seqsel" id="{pf}-bgr-clip" style="flex:1;min-width:0"></select></div>
  <div class="srow"><span class="sl">Feather</span><input type="range" id="{pf}-bgr-feather" min="0" max="50" step="1"><span class="val" id="{pf}-bgr-feather-v"></span></div>
  <div class="srow"><span class="sl">Expand / Contract</span><input type="range" id="{pf}-bgr-expand" min="-20" max="20" step="1"><span class="val" id="{pf}-bgr-expand-v"></span></div>
  <div class="srow"><span class="sl">Threshold</span><input type="range" id="{pf}-bgr-thresh" min="0" max="100" step="1"><span class="val" id="{pf}-bgr-thresh-v"></span></div>
  <div class="srow"><span class="sl">Edge clean</span><input type="range" id="{pf}-bgr-clean" min="0" max="10" step="1"><span class="val" id="{pf}-bgr-clean-v"></span></div>
  <label class="chk"><input type="checkbox" id="{pf}-bgr-mask"> Preview mask (white = kept, black = removed)</label>
</div>`;
const bgrBoxHTML = pf => BGR_HTML.replace(/\{pf\}/g, pf);
const TL_KCOL = { adj: '#3f8f86', video: '#5562c9', photo: '#8a6fd8', gif: '#c9824f', audio: '#23967c', text: '#b8559a' };
const tlW = () => (ASPECTS[TL.orient] || ASPECTS.landscape)[0], tlH = () => (ASPECTS[TL.orient] || ASPECTS.landscape)[1];
const tlActive = () => document.body.classList.contains('tl');
const tlSeqEnd = () => TL.clips.reduce((m, c) => Math.max(m, c.start + c.dur), 0);          // frames
const tlTC = f => { f = Math.max(0, Math.round(f)); const fr = f % FPS, s = Math.floor(f / FPS); return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60, fr].map(v => String(v).padStart(2, '0')).join(':'); };
const tlFrame = () => Math.floor(TL.t * FPS + 1e-6);
const tlIsV = tr => tr[0] === 'V';
const TL_ADJM = { kind: 'adj', name: 'Adjustment Layer', status: 'ready', audio: false, dur: 0, get w() { return tlW(); }, get h() { return tlH(); } };
const tlMediaOf = c => c.text ? tlTextMedia(c) : c.adj ? TL_ADJM : TL.mediaById[c.mid];
function tlMsg(t) { $('#tl-fx-clip').textContent = t; }

/* ---------------------------------------------------------------- properties + keyframes */
function tlDefaults(m) {
  const p = { pos: [tlW() / 2, tlH() / 2], scale: 100, uniform: true, scaleW: 100, scaleH: 100, rot: 0, anchor: 'mc', opacity: 100, blend: 'normal',
    volume: 100, mute: false, fadeIn: 0, fadeOut: 0, chan: 'stereo', pan: 0, gain: 0, crop: { l: 0, r: 0, t: 0, b: 0 }, blur: 0, hue: 0, sat: 0, bri: 0 };
  if (m && m.alpha) p.bgr = Object.assign(BGR0(), { on: true, feather: 0 });      // a see-through GIF: its own transparency
  return p;
}
/* Channel Mode + Pan as four gains [LL, RL, LR, RR] (left out = LL*L + RL*R, right out = LR*L + RR*R): the same numbers as the render */
function tlChanMix(p) {
  let a = p.chan === 'mono' ? [0.5, 0.5, 0.5, 0.5] : p.chan === 'left' ? [1, 0, 1, 0] : p.chan === 'right' ? [0, 1, 0, 1] : [1, 0, 0, 1];
  const q = clamp((p.pan || 0) / 100, -1, 1);
  if (q < 0) { const x = (q + 1) * Math.PI / 2, c = Math.cos(x), s = Math.sin(x); a = [a[0] + c * a[2], a[1] + c * a[3], s * a[2], s * a[3]]; }
  else if (q > 0) { const x = q * Math.PI / 2, c = Math.cos(x), s = Math.sin(x); a = [c * a[0], c * a[1], a[2] + s * a[0], a[3] + s * a[1]]; }
  return a;
}
const TL_CHANS = [['stereo', 'Stereo'], ['mono', 'Mono'], ['left', 'Left Only'], ['right', 'Right Only']];
/* value of a property at clip-local frame k: linear between keyframes, held before the first / after the last */
function tlVal(c, prop, k) {
  const ks = c.kf[prop];
  if (!ks || !ks.length) return c.p[prop];
  if (k <= ks[0][0]) return ks[0][1];
  if (k >= ks[ks.length - 1][0]) return ks[ks.length - 1][1];
  for (let i = 0; i < ks.length - 1; i++) {
    const [k0, v0] = ks[i], [k1, v1] = ks[i + 1];
    if (k >= k0 && k <= k1) {
      const q = tlKfCurve(tlKfEase(c, prop, k0, k1), (k - k0) / (k1 - k0));
      return Array.isArray(v0) ? [v0[0] + (v1[0] - v0[0]) * q, v0[1] + (v1[1] - v0[1]) * q] : v0 + (v1 - v0) * q;
    }
  }
  return ks[ks.length - 1][1];
}
/* keyframe easing (c.ke[prop][frame] = 'in' | 'out' | 'io'): Ease Out = it leaves the keyframe slowly, Ease In = it arrives slowly,
   Ease In-Out = both. The stretch between two keyframes follows q^2, q(2-q) or the S curve 3q^2-2q^3 - the same maths as the render. */
/* Motion feel (= app.py feel_curve): one set of curves for every move, picked by feel. d: 'in' starts slow, 'out' ends slow, 'io' both;
   a 0..100 = how much overshoot / bounce / velocity. A keyframe can carry 'feel:dir:amount' - the move that LEAVES it follows that feel. */
var FEELS = ['linear', 'smooth', 'glide', 'snappy', 'whip', 'overshoot', 'elastic', 'bounce', 'flow'];
function feelParse(v) { if (typeof v !== 'string') return null; const p = v.split(':'); if (p.length !== 3 || !FEELS.includes(p[0]) || !['in', 'out', 'io'].includes(p[1])) return null; return [p[0], p[1], clamp(+p[2] || 0, 0, 100)]; }
function feelOut(f, a, q) {
  if (f === 'smooth') return q * (2 - q);
  if (f === 'glide') return Math.sin(q * Math.PI / 2);
  if (f === 'snappy') { const u = 1 - q; return 1 - u * u * u * u; }
  if (f === 'whip') { const k = 5 + 5 * a / 100; return (1 - Math.exp(-k * q)) / (1 - Math.exp(-k)); }
  if (f === 'overshoot') { const k = 0.6 + 3.4 * a / 100, u = q - 1; return 1 + (k + 1) * u * u * u + k * u * u; }
  if (f === 'elastic') { const n = 1.5 + 3 * a / 100, d = 7 - 3 * a / 100; return 1 - Math.exp(-d * q) * Math.cos(n * Math.PI * q) * (1 - q); }
  if (f === 'bounce') { const n1 = 7.5625, d1 = 2.75;
    if (q < 1 / d1) return n1 * q * q; if (q < 2 / d1) { const b = q - 1.5 / d1; return n1 * b * b + 0.75; } if (q < 2.5 / d1) { const b = q - 2.25 / d1; return n1 * b * b + 0.9375; }
    const b = q - 2.625 / d1; return n1 * b * b + 0.984375; }
  return q;
}
function feelCurve(f, d, a, q) {
  if (f === 'linear') return q;
  if (f === 'flow') { const k = 0.5 + 0.45 * a / 100; return q + k * Math.sin(2 * Math.PI * q) / (2 * Math.PI); }
  if (f === 'smooth' && d === 'io') return q * q * (3 - 2 * q);
  if (d === 'out') return feelOut(f, a, q);
  if (d === 'in') return 1 - feelOut(f, a, 1 - q);
  return q < 0.5 ? 0.5 - 0.5 * feelOut(f, a, 1 - 2 * q) : 0.5 + 0.5 * feelOut(f, a, 2 * q - 1);
}
function tlKfEase(c, prop, k0, k1) { const ke0 = (c.ke && c.ke[prop]) || {}, fe = feelParse(ke0[k0]); if (fe) return fe; const ke = ke0, o = ke[k0] === 'out' || ke[k0] === 'io', i = ke[k1] === 'in' || ke[k1] === 'io'; return o && i ? 'io' : o ? 'out' : i ? 'in' : 'lin'; }
const tlKfCurve = (m, q) => Array.isArray(m) ? feelCurve(m[0], m[1], m[2], q) : m === 'io' ? q * q * (3 - 2 * q) : m === 'out' ? q * q : m === 'in' ? q * (2 - q) : q;
function tlKfMenu(c, prop, x, y) {
  const k = tlLocal(c), ks = c.kf[prop] || []; if (!ks.some(e => e[0] === k)) { tlMsg('Put the playhead on a keyframe first (use the arrows next to the diamond), then right-click the diamond.'); return; }
  const cur = ((c.ke || {})[prop] || {})[k] || 'lin', set = m => { tlPush(); c.ke = c.ke || {}; c.ke[prop] = { ...(c.ke[prop] || {}) }; if (m === 'lin') delete c.ke[prop][k]; else c.ke[prop][k] = m; tlChanged(); };
  kMenu(x, y, [['lin', 'Linear'], ['in', 'Ease In'], ['out', 'Ease Out'], ['io', 'Ease In-Out']].map(([m, label]) => ({ label, on: cur === m, run: () => set(m) }))
    .concat([{ label: 'Motion feel (Whip, Overshoot, Flow…)', run: () => { const d = $('#tl-s-feel'); d.open = true; d.scrollIntoView({ block: 'nearest' }); } }]));
}
const tlLocal = c => clamp(tlFrame() - c.start, 0, c.dur - 1);
const tlAnimated = (c, prop) => !!(c.kf[prop] && c.kf[prop].length);
/* set a value: keyframed -> a keyframe at the playhead (made or updated), otherwise the clip's fixed value */
function tlSet(c, prop, v) {
  if (tlAnimated(c, prop)) {
    const k = tlLocal(c), ks = c.kf[prop], i = ks.findIndex(e => e[0] === k);
    if (i >= 0) ks[i][1] = v; else { ks.push([k, v]); ks.sort((a, b) => a[0] - b[0]); }
  } else c.p[prop] = v;
}
function tlStopwatch(c, prop) {
  if (tlAnimated(c, prop)) { c.p[prop] = tlVal(c, prop, tlLocal(c)); delete c.kf[prop]; }   // off: keep the value you see now
  else { c.kf[prop] = [[tlLocal(c), JSON.parse(JSON.stringify(c.p[prop]))]]; }
}
const tlScaleProps = c => c.p.uniform ? ['scale', 'scale'] : ['scaleW', 'scaleH'];
/* everything the monitor + the render need for one clip at local frame k */
function tlGeom(c, k) {
  c = moClip(c);                                   // (the Animation box: its keyframes ride on top of the clip's own)
  const m = tlMediaOf(c), W = tlW(), H = tlH(), mw = m.w || W, mh = m.h || H, k0 = Math.min(W / mw, H / mh);
  const [sp1, sp2] = tlScaleProps(c), sW = tlVal(c, sp1, k), sH = tlVal(c, sp2, k);
  const pos = tlVal(c, 'pos', k), [ax, ay] = TL_ANCH[c.p.anchor] || [.5, .5]; let rot = tlVal(c, 'rot', k);
  const fwg = tlFx(c, 'wiggle'); if (fwg && fwg.a > 0) rot += fwg.a * 8 * Math.sin(2 * Math.PI * (0.5 + fwg.s * 5.5) * (k / FPS));
  const cr = c.p.crop, px0 = Math.round(mw * cr.l / 100), px1 = mw - Math.round(mw * cr.r / 100), py0 = Math.round(mh * cr.t / 100), py1 = mh - Math.round(mh * cr.b / 100);
  const fsh = tlFx(c, 'shake'), fpu = tlFx(c, 'pulse'), T = k / FPS; let pm = 1, P = pos;
  if (fsh && fsh.a > 0) { const amp = fsh.a * 40, hz = 2 + fsh.s * 14, w2 = 2 * Math.PI;
    P = [pos[0] + amp * (0.6 * Math.sin(w2 * hz * T) + 0.4 * Math.sin(w2 * hz * 1.7 * T + 1.3)), pos[1] + amp * (0.6 * Math.cos(w2 * hz * 1.3 * T + 0.7) + 0.4 * Math.cos(w2 * hz * 2.1 * T))]; }
  if (fpu && fpu.a > 0) { const per = 1.2 - fpu.s; pm = 1 + fpu.a * 0.20 * Math.exp(-6 * (T % per) / per); }
  return { mw, mh, Wb: mw * k0 * sW / 100 * pm, Hb: mh * k0 * sH / 100 * pm, pos: P, rot, ax, ay, x0: px0 / mw, x1: Math.max(px0 + 2, px1) / mw, y0: py0 / mh, y1: Math.max(py0 + 2, py1) / mh,
    sx: px0, sy: py0, sw: Math.max(2, px1 - px0), sh: Math.max(2, py1 - py0), op: tlVal(c, 'opacity', k) };
}
/* ---- Motion blur, sampled (= app.py parse_mb / mb_segments / subframe_warp): while a layer moves, every frame is the
   average of K copies placed at moments spread over `a` of a frame. K follows how far its fastest corner travels per frame. */
const MB_KMAX = 12, MBC = new WeakMap();
function mbOf(c) {                                   // { a: shutter 0..1, win: [[first, last frame]...] | null = all } or null
  const N = Math.max(1, Math.round(c.dur)); let a = 0, all = false; const win = [];
  const f = !c.text && Array.isArray(c.fx) ? tlFx(c, 'mblur') : null;
  if (f && f.a > 0) { a = Math.max(a, Math.min(1, f.a)); if (f.win) win.push(...f.win.map(w => [w[0], w[1]])); else all = true; }
  const mg = c.mg; if (mg && mg.blur !== false) for (const [sd, n0] of [['in', mg._in], ['out', mg._out]]) if (n0 && mg[sd] && mg[sd].t && mg[sd].t !== 'none') {   // Animation in / out (the Timeline's): its frames
    win.push(sd === 'in' ? [0, n0] : [N - 1 - n0, N]); a = Math.max(a, 0.7); }
  if (c.mo && moOn(c.mo) && moBlurOn(c.mo)) { const P = moPhases(c.mo, N);
    if (P.in) win.push([P.in.a, P.in.a + P.in.n]); if (P.out) win.push([P.out.a, P.out.a + P.out.n]); if (!P.in && !P.out) all = true; a = Math.max(a, 0.7); }
  return a > 0.01 ? { a, win: all ? null : win } : null;
}
function mbBox(c, k) {                               // where the layer is on frame k: [x, y, w, h, turn (deg)] (= app.py _box)
  if (c.text || c.pic) { const e = tlTxEnt(c), m = txaMotion(c.anim, k / FPS, c.dur / FPS, c.text ? c.text.size : 100), S_ = tlVal(c, 'scale', k) / 100 * m[2], p = tlVal(c, 'pos', k);
    return [p[0] + m[0], p[1] + m[1], e.cv.width * S_, e.cv.height * S_, tlVal(c, 'rot', k) + m[3]]; }
  const md = tlMediaOf(c) || {}, W = tlW(), H = tlH(), mw = md.w || W, mh = md.h || H, k0 = Math.min(W / mw, H / mh), [sp1, sp2] = tlScaleProps(c), cr = c.p.crop, p = tlVal(c, 'pos', k);
  const cw = Math.max(2, mw - Math.round(mw * cr.r / 100) - Math.round(mw * cr.l / 100)) / mw, chh = Math.max(2, mh - Math.round(mh * cr.b / 100) - Math.round(mh * cr.t / 100)) / mh;
  return [p[0], p[1], mw * k0 * tlVal(c, sp1, k) / 100 * cw, mh * k0 * tlVal(c, sp2, k) / 100 * chh, tlVal(c, 'rot', k)];
}
function mbSegs(c, mb) {                             // per-frame sample counts, as runs (= app.py mb_segments)
  const N = Math.max(1, Math.round(c.dur)), sig = JSON.stringify([mb, c.kf, c.p, c.dur, c.anim, c.mo, c.text && c.text.size, tlW(), tlH()]), hit = MBC.get(c);
  if (hit && hit.sig === sig) return hit.K;
  const ref = Math.max(tlW(), tlH()), disp = [];
  for (let k = 0; k <= N; k++) { const b0 = mbBox(c, k), b1 = mbBox(c, k + 1), R = 0.5 * Math.hypot(Math.max(b0[2], b1[2]), Math.max(b0[3], b1[3]));
    disp.push(Math.hypot(b1[0] - b0[0], b1[1] - b0[1]) + 0.5 * Math.hypot(b1[2] - b0[2], b1[3] - b0[3]) + Math.abs(b1[4] - b0[4]) * Math.PI / 180 * R); }
  const inwin = k => !mb.win || mb.win.some(([w0, w1]) => w0 - 1 <= k && k <= w1 + 1), ks = disp.map((d, k) => inwin(k) ? clamp(Math.ceil(Math.max(d, k ? disp[k - 1] : 0) * mb.a / (ref / 140)), 1, MB_KMAX) : 1);
  const K = ks.slice(); let i = 0;                    // a moving run uses its biggest K throughout
  while (i < K.length) { if (K[i] > 1) { let j = i, mx = 1; while (j < K.length && ks[j] > 1) { mx = Math.max(mx, ks[j]); j++; } for (let q = i; q < j; q++) K[q] = mx; i = j; } else i++; }
  MBC.set(c, { sig, K }); return K;
}
function mbAt(c, k) { const mb = mbOf(c); if (!mb) return null; const K = mbSegs(c, mb)[Math.round(k)] || 1; return K > 1 ? { K, a: mb.a } : null; }
const mbAcc = (() => { let cv = null; return (w, h) => { if (!cv) cv = document.createElement('canvas'); if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  const g = cv.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.filter = 'none'; g.globalCompositeOperation = 'source-over'; g.clearRect(0, 0, w, h); return g; }; })();
let MB_IN = false;
/* draw(ctx, k) K times at sub-frame moments into a clear buffer (added up with 'lighter' = averaged premultiplied), then lay it on x */
function mbDraw(x, c, k, draw) {
  const m = !MB_IN && mbAt(c, k); if (!m || !x.canvas) return false;
  const g = mbAcc(x.canvas.width, x.canvas.height); MB_IN = true;
  try { for (let j = 0; j < m.K; j++) { const kk = Math.max(0, k + m.a * (j / (m.K - 1) - 0.5)); draw(g, kk, 1 / m.K); } } finally { MB_IN = false; }
  x.save(); x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.filter = 'none'; x.globalCompositeOperation = tlBlendOp(c.p.blend); x.drawImage(g.canvas, 0, 0); x.restore();
  return true;
}
/* the clip's box corners (frame px) for hit tests / the outline in the monitor */
function tlQuad(c, k) {
  if (c.text) return tlTxQuad(c, k);
  const g = tlGeom(c, k), a = g.rot * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a);
  return [[g.x0, g.y0], [g.x1, g.y0], [g.x1, g.y1], [g.x0, g.y1]].map(([u, v]) => {
    const X = (u - g.ax) * g.Wb, Y = (v - g.ay) * g.Hb; return [g.pos[0] + X * ca - Y * sa, g.pos[1] + X * sa + Y * ca]; });
}

/* ---------------------------------------------------------------- undo */
const tlSnap = () => JSON.stringify({ clips: TL.clips, markers: TL.markers, sel: TL.sel, tracks: TL.tracks, nv: tlVRows().length, na: tlARows().length });
const undoMax = () => { try { return clamp(Math.round(+SET.undo) || 80, 10, 100); } catch (e) { return 80; } };       // Settings > Undo history
function tlPush() { TL.undo.push(tlSnap()); while (TL.undo.length > undoMax()) TL.undo.shift(); TL.redo = []; tlPaintUndo(); }
function tlRestore(s) { const o = JSON.parse(s); TL.clips = o.clips; TL.markers = o.markers; TL.sel = o.sel; TL.tracks = o.tracks; tlSetRows(o.nv || 3, o.na || 2); tlChanged(); }
function tlUndo() { if (!TL.undo.length) return; TL.redo.push(tlSnap()); tlRestore(TL.undo.pop()); tlPaintUndo(); }
function tlRedo() { if (!TL.redo.length) return; TL.undo.push(tlSnap()); tlRestore(TL.redo.pop()); tlPaintUndo(); }
function tlPaintUndo() { $('#tl-undo').disabled = !TL.undo.length; $('#tl-redo').disabled = !TL.redo.length; }
function tlChanged() { tlXfadeFix(); TL.dirtyTL = true; tlPaintFx(); tlPaintBin(); }
const tlSelClip = () => TL.clips.find(c => c.id === TL.sel) || null;

/* ---------------------------------------------------------------- project bin */
function tlKindOf(file) {
  if (isAudioFile(file)) return 'audio';
  return 'clip';
}
async function tlImport(files, onReady) {
  const q = [...files], one = async f => {
    const kind = tlKindOf(f), old = TL.media.find(x => x.status === 'missing' && x.name === f.name);      // a project asking for this file again
    const lid = old ? old.lid : 'm' + (++TL.seq);
    const m = old || { lid, name: f.name, kind: kind === 'audio' ? 'audio' : 'video', dur: 0, w: 0, h: 0, audio: kind === 'audio' };
    m.status = 'processing'; m.size = f.size || m.size || 0; if (f.localPath) m.path = f.localPath;
    if (!old) { TL.media.push(m); TL.mediaById[lid] = m; } tlPaintBin();
    const fd = new FormData(); fd.append('tier', DEV.tier); fdFile(fd, f);
    const ab = m._ab = new AbortController(), gone = () => !TL.media.includes(m);
    try {
      if (kind === 'audio') {
        fd.append('lo', '1');
        const r = await fetch('/api/audio', { method: 'POST', body: fd, signal: ab.signal }), j = await r.json();
        if (!r.ok) throw new Error(j.error);
        Object.assign(m, { id: j.id, url: j.url, dur: j.duration, peaks: j.peaks, peakRate: j.peakRate, status: 'ready' }); delete m.pkHi; delete m.pkHiReq; if (j.path) m.path = j.path;
      } else {
        const r = await fetch('/api/clip', { method: 'POST', body: fd, signal: ab.signal }); let j = await r.json();
        if (!r.ok) throw new Error(j.error);
        m._pid = j.id;
        while (j.status === 'processing' && !gone()) { m.ppct = j.pct; tlPaintBin(); await new Promise(res => setTimeout(res, 400)); j = await fetch('/api/clip/' + j.id).then(x => x.json()); }
        if (gone()) { if (j.status === 'processing') clipCancel(j.id); return; }               // removed while it was converting: that work is stopped
        if (j.status !== 'ready') throw new Error(j.error || 'could not be read');
        Object.assign(m, { id: j.id, url: j.url, dur: j.duration, w: j.width, h: j.height, audio: !!j.audio, kind: j.kind || 'video', thumb: j.thumb, image: j.image, status: 'ready', alpha: !!j.alpha }); if (j.path) m.path = j.path;
        if (m.kind === 'photo') { m.img = new Image(); m.img.src = m.image || m.url; }
        if (m.thumb) { m.thumbImg = new Image(); m.thumbImg.src = m.thumb; m.thumbImg.onload = () => { TL.dirtyTL = true; }; }
      }
    } catch (e) { if (gone()) return; m.status = old ? 'missing' : 'error'; m.err = e.message; if (old) toast(`<b>${esc(m.name)}</b> could not be read: ${esc(e.message)}`, 'bad'); }
    m._ab = null; tlPaintBin(); TL.dirtyTL = true; if (m.status === 'ready') tlFreezeRemakeAll();
    if (onReady && m.status === 'ready') onReady(m);
  };
  // photos are quick: a few at a time. Videos go one after the other, each may need a preview copy.
  let lane = Promise.resolve(); const next = async () => { while (q.length) { const f = q.shift(); if (/^image\//.test(f.type || '') && !/gif/.test(f.type)) await one(f); else await (lane = lane.then(() => one(f))); } };
  await Promise.all(Array.from({ length: DEV.tier === 'low' ? 1 : 3 }, next));
}
function tlPaintBin() {
  const el = $('#tl-binlist'), n = TL.media.length;
  $('#tl-bin-n').textContent = n + (n === 1 ? ' item' : ' items');
  if (!n) { el._h = ''; el.innerHTML = '<div class="tl-bin-empty"><b>Import media</b><br>Drop videos, music, pictures or GIFs here, or click <b>Import</b>.<br>Then drag them onto the timeline.</div>'; return; }
  const col = { video: '#7fb8ff', photo: '#c7a0ff', gif: '#ffc27a', audio: '#7be0a8' };
  const h = TL.media.map(m => `<div class="tl-mi${m.status === 'missing' ? ' missing' : ''}" draggable="${m.status === 'ready'}" data-lid="${m.lid}" title="${m.status === 'missing' ? 'This file is missing: click to find it' : 'Drag onto a track, or double-click to add at the playhead'}">` +
    `<div class="th" style="${m.thumb ? `background-image:url(${m.thumb})` : ''}">${m.kind === 'audio' ? '&#9835;' : ''}</div>` +
    `<div style="flex:1;min-width:0"><div class="nm">${esc(m.name)}</div><div class="meta"><span class="ty" style="background:${col[m.kind]}">${m.kind.toUpperCase()}</span>` +
    `${m.status === 'ready' ? (m.kind === 'photo' ? `${m.w}×${m.h}` : fmt2(m.dur)) + (m.kind === 'video' && !m.audio ? ' · no sound' : '') + tlScrubNote(m) : m.status === 'error' ? 'error: ' + esc(m.err || '') : m.status === 'missing' ? '<b style="color:#ff5d6c">file missing &middot; click to find it</b>' : m.ppct ? `making preview ${m.ppct}%` : 'loading…'}</div></div>` +
    `<button class="x" data-del="${m.lid}" title="Remove from the project">&#10005;</button></div>`).join('');
  if (h !== el._h || !el.firstChild) { el.innerHTML = h; el._h = h; }
}
$('#tl-import').onclick = () => $('#tl-file').click();
