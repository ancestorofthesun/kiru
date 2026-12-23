/* ---- Colour grading, part 2: RGB Curves and HSL Secondary (one colour range changed on its own), for the Timeline and Beat Sync.
   Both live in the clip's / cut's grade: gr.cv = { m, r, g, b: [[x, y], ...] (0..1, with both ends) }, gr.hsl = { c, range, soft, h, s, l }.
   They become one 3D LUT (33 points a side), worked out the same way here and in app.py (grade_lut): monotone cubic curves, then
   the HSL change weighted by how close a pixel's hue is to the picked colour. Beat Sync's LUT also carries Lift / Gamma / Gain. */
const GR_CH = [['m', 'RGB'], ['r', 'Red'], ['g', 'Green'], ['b', 'Blue']];
const grCvOn = cv => !!cv && GR_CH.some(([k]) => Array.isArray(cv[k]) && cv[k].length >= 2 && cv[k].some(p => Math.abs(p[0] - p[1]) > 1e-4));
const grHslOn = h => !!h && h.on !== false && (Math.abs(+h.h || 0) > 0.01 || Math.abs(+h.s || 0) > 0.01 || Math.abs(+h.l || 0) > 0.01);
function grCurveFn(pts) {                 // Fritsch-Carlson monotone cubic through the points (= app.py _mono_curve)
  const P = (pts || []).map(p => [clamp(+p[0], 0, 1), clamp(+p[1], 0, 1)]).sort((a, b) => a[0] - b[0]).filter((p, i, A) => !i || p[0] - A[i - 1][0] > 1e-4);
  if (P.length < 2) return x => x;
  const n = P.length, x = P.map(p => p[0]), y = P.map(p => p[1]), d = [], m = new Array(n).fill(0);
  for (let i = 0; i < n - 1; i++) d.push((y[i + 1] - y[i]) / (x[i + 1] - x[i]));
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i++) { if (Math.abs(d[i]) < 1e-12) { m[i] = m[i + 1] = 0; continue; } const a = m[i] / d[i], b = m[i + 1] / d[i], s = a * a + b * b; if (s > 9) { const t = 3 / Math.sqrt(s); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i]; } }
  return v => {
    if (v <= x[0]) return y[0]; if (v >= x[n - 1]) return y[n - 1];
    let i = 0; while (i < n - 2 && v > x[i + 1]) i++;
    const h = x[i + 1] - x[i], t = (v - x[i]) / h, t2 = t * t, t3 = t2 * t;
    return clamp((2 * t3 - 3 * t2 + 1) * y[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * y[i + 1] + (t3 - t2) * h * m[i + 1], 0, 1);
  };
}
function grRgb2hsl(r, g, b) { const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn; if (d < 1e-9) return [0, 0, l];
  const s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn); let h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; return [h * 60, s, l]; }
function grHsl2rgb(h, s, l) { h = ((h % 360) + 360) % 360 / 360; if (s < 1e-9) return [l, l, l]; const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const f = t => { t = (t + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 0.5 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; }; return [f(h + 1 / 3), f(h), f(h - 1 / 3)]; }
function grHslFn(H) {
  if (!grHslOn(H)) return null; const rgb = kpRgb(H.c || '#ff0000') || [255, 0, 0], h0 = grRgb2hsl(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255)[0];
  const R = clamp(+H.range || 25, 1, 180), SO = clamp(H.soft == null ? 25 : +H.soft, 0, 180), dh = clamp(+H.h || 0, -180, 180), ds = clamp(+H.s || 0, -100, 100) / 100, dl = clamp(+H.l || 0, -100, 100) / 100;
  return (r, g, b) => {
    const [h, s, l] = grRgb2hsl(r, g, b); let dd = Math.abs(h - h0); dd = Math.min(dd, 360 - dd);
    let w = dd <= R ? 1 : SO > 0 && dd < R + SO ? 1 - (dd - R) / SO : 0; if (w <= 0) return [r, g, b];
    w = w * w * (3 - 2 * w) * clamp((s - 0.04) / 0.16, 0, 1); if (w <= 0) return [r, g, b];
    const s2 = clamp(s * (1 + ds * w), 0, 1), l2 = clamp(l + dl * w * (dl > 0 ? 1 - l : l), 0, 1);
    return grHsl2rgb(h + dh * w, s2, l2);
  };
}
/* the grade as one LUT (null = nothing to do here). lgg: Lift / Gamma / Gain go in too (Beat Sync); the Timeline does them as a filter */
const GR_LUTS = new Map();
function grLut(gr, lgg) {
  if (!gr) return null;
  const file = gr.lut && TL.luts[gr.lut], cvOn = grCvOn(gr.cv), hsOn = grHslOn(gr.hsl), adj = gr.adj || {}, adjOn = Object.values(adj).some(v => Math.abs(+v || 0) > 0.01), auto = gr.auto || {}, autoOn = Object.values(auto.gain || []).some(v => Math.abs(+v - 1) > 0.001) || Object.values(auto.lift || []).some(v => Math.abs(+v) > 0.001), a = lgg && gr.w ? gradeArrays(gr.w) : null;
  const lggOn = !!a && (a.lift.some(v => v) || a.gamma.some(v => v !== 1) || a.gain.some(v => v !== 1));
  if (!cvOn && !hsOn && !lggOn && !adjOn && !autoOn) return file || null;
  const sig = JSON.stringify([gr.cv, gr.hsl, adj, auto, lggOn ? a : 0, gr.lut || '']); let hit = GR_LUTS.get(sig); if (hit) return hit;
  const N = 33, n1 = N - 1, T = new Float32Array(N * N * N * 3), cm = grCurveFn(cvOn ? gr.cv.m : null), cr = grCurveFn(cvOn ? gr.cv.r : null), cg = grCurveFn(cvOn ? gr.cv.g : null), cb = grCurveFn(cvOn ? gr.cv.b : null), hf = hsOn ? grHslFn(gr.hsl) : null;
  const sample = (L, r, g, b) => { const M = L.size, m1 = M - 1, D = L.data, X = r * m1, Y = g * m1, Z = b * m1, x0 = Math.min(m1 - 1, X | 0), y0 = Math.min(m1 - 1, Y | 0), z0 = Math.min(m1 - 1, Z | 0), fx = X - x0, fy = Y - y0, fz = Z - z0, o = [0, 0, 0];
    for (let ch = 0; ch < 3; ch++) { const at = (i, j, k) => D[((k * M + j) * M + i) * 3 + ch];
      const c00 = at(x0, y0, z0) * (1 - fx) + at(x0 + 1, y0, z0) * fx, c10 = at(x0, y0 + 1, z0) * (1 - fx) + at(x0 + 1, y0 + 1, z0) * fx, c01 = at(x0, y0, z0 + 1) * (1 - fx) + at(x0 + 1, y0, z0 + 1) * fx, c11 = at(x0, y0 + 1, z0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1, z0 + 1) * fx;
      o[ch] = (c00 * (1 - fy) + c10 * fy) * (1 - fz) + (c01 * (1 - fy) + c11 * fy) * fz; } return o; };
  for (let bi = 0; bi < N; bi++) for (let gi = 0; gi < N; gi++) for (let ri = 0; ri < N; ri++) {
    let r = ri / n1, g = gi / n1, b = bi / n1;
    if (lggOn) { const f = (v, i) => Math.pow(clamp(a.lift[i] + v * (a.gain[i] - a.lift[i]), 0, 1), 1 / a.gamma[i]); r = f(r, 0); g = f(g, 1); b = f(b, 2); }
    if (autoOn) { const ag = auto.gain || [1, 1, 1], al = auto.lift || [0, 0, 0]; r = clamp(r * ag[0] + al[0], 0, 1); g = clamp(g * ag[1] + al[1], 0, 1); b = clamp(b * ag[2] + al[2], 0, 1); }
    if (adjOn) { const t = (+adj.temp || 0) / 100, n = (+adj.tint || 0) / 100;
      r *= 1 + .12 * t + .05 * n; g *= 1 - .10 * n; b *= 1 - .12 * t + .05 * n;
      const y = .2126 * r + .7152 * g + .0722 * b, sat = 1 + (+adj.sat || 0) / 100; r = y + (r - y) * sat; g = y + (g - y) * sat; b = y + (b - y) * sat;
      const ev = 2 ** ((+adj.exposure || 0) / 100); r *= ev; g *= ev; b *= ev;
      const co = 1 + (+adj.contrast || 0) / 100; r = (r - .5) * co + .5; g = (g - .5) * co + .5; b = (b - .5) * co + .5;
      const yy = .2126 * r + .7152 * g + .0722 * b, sh = (+adj.shadows || 0) / 100 * .15 * clamp(1 - 2 * yy, 0, 1) ** 2, hi = (+adj.highlights || 0) / 100 * .15 * clamp(2 * yy - 1, 0, 1) ** 2,
        br = (+adj.brilliance || 0) / 100 * .12 * (.5 - yy) * 4 * yy * (1 - yy), bl = (+adj.blacks || 0) / 100 * .10 * (1 - yy), wh = (+adj.whites || 0) / 100 * .10 * yy, lift = sh + hi + br + bl + wh;
      r = clamp(r + lift, 0, 1); g = clamp(g + lift, 0, 1); b = clamp(b + lift, 0, 1);
    }
    if (cvOn) { r = cr(cm(r)); g = cg(cm(g)); b = cb(cm(b)); }
    if (hf) [r, g, b] = hf(r, g, b);
    if (file) [r, g, b] = sample(file, clamp(r, 0, 1), clamp(g, 0, 1), clamp(b, 0, 1));
    const o = ((bi * N + gi) * N + ri) * 3; T[o] = r; T[o + 1] = g; T[o + 2] = b;
  }
  hit = { size: N, data: T, name: 'grade' }; if (GR_LUTS.size > 40) GR_LUTS.clear(); GR_LUTS.set(sig, hit); return hit;
}
/* ---- the panel (curves editor + HSL secondary; Beat Sync also gets the three wheels) */
const GR_CV0 = () => ({ m: [[0, 0], [1, 1]], r: [[0, 0], [1, 1]], g: [[0, 0], [1, 1]], b: [[0, 0], [1, 1]] });
const GR_HSL0 = () => ({ on: true, c: '#e8402a', range: 25, soft: 25, h: 0, s: 0, l: 0 });
function grHTML(pf, wheels) {
  return (wheels ? `<div class="tl-wheels gr-wheels">${['lift', 'gamma', 'gain'].map(w => `<div class="tl-wheel"><b>${{ lift: 'Shadows', gamma: 'Midtones', gain: 'Highlights' }[w]}</b><span>${{ lift: 'Lift', gamma: 'Gamma', gain: 'Gain' }[w]}</span>
    <canvas data-grw="${w}" width="192" height="192"></canvas><input type="range" data-grwl="${w}" min="-100" max="100" step="1" title="Brightness of this range"></div>`).join('')}</div>
    <div class="sub">Drag a wheel's dot to tint that range; the slider under it brightens / darkens it. Double-click a wheel to reset it.</div>` : '') +
  (pf === 'tl' ? `<div class="gr-sec"><div class="row"><b>Adjustments</b><span class="spacer"></span><button class="link" data-grrs="adj">&#8634; reset</button></div>
    ${[['temp','Temperature'],['tint','Tint'],['sat','Saturation'],['exposure','Exposure'],['contrast','Contrast'],['highlights','Highlights'],['shadows','Shadows'],['whites','Whites'],['blacks','Blacks'],['brilliance','Brilliance']].map(([k,n]) => `<div class="srow"><span class="sl">${n}</span><input type="range" data-gadj="${k}" min="-100" max="100" step="1"><span class="val" data-gadj-v="${k}">0</span></div>`).join('')}</div>` : '') +
  `<div class="gr-sec"><div class="row"><b>RGB Curves</b><span class="tagc hidden" data-grt="cv">on</span><span class="spacer"></span><div class="seg mini" data-grch>${GR_CH.map(([k, n]) => `<button data-c="${k}">${n}</button>`).join('')}</div></div>
    <canvas class="gr-cv" data-grcv width="300" height="220" title="Click to add a point, drag to move it, double-click a point to remove it"></canvas>
    <div class="row"><span class="sub">Click to add a point, drag it, double-click to remove. Pull the middle up = brighter, an S shape = more contrast.</span><span class="spacer"></span><button class="link" data-grrs="cv">&#8634; reset curves</button></div></div>
  <div class="gr-sec"><div class="row"><b>HSL Secondary</b><span class="tagc hidden" data-grt="hsl">on</span><span class="spacer"></span><button class="link" data-grrs="hsl">&#8634; reset</button></div>
    <div class="sub">Pick one colour (the red of a car, a blue sky) and change only that: its hue, how strong it is and how light.</div>
    <div class="srow"><span class="sl">Colour</span><input type="color" data-grh="c"><button class="btn sm" data-grpick title="Pick the colour from the preview">&#9673; Pick from the screen</button></div>
    ${[['range', 'Range', 1, 90, '°'], ['soft', 'Softness', 0, 90, '°'], ['h', 'Hue', -180, 180, '°'], ['s', 'Saturation', -100, 100, ''], ['l', 'Luminance', -100, 100, '']]
      .map(([k, n, lo, hi, u]) => `<div class="srow"><span class="sl">${n}</span><input type="range" data-grh="${k}" min="${lo}" max="${hi}" step="1"><span class="val" data-grhv="${k}" data-u="${u}"></span></div>`).join('')}</div>`;
}
/* one set of listeners per panel: get() -> { gr (made if needed), before(), changed() } */
function grWire(root, get) {
  const st = { ch: 'm', drag: null };
  const G = () => get(true);
  const cvEl = () => root.querySelector('[data-grcv]');
  const xy = (e, cv) => { const r = cv.getBoundingClientRect(); return [clamp((e.clientX - r.left) / r.width, 0, 1), clamp(1 - (e.clientY - r.top) / r.height, 0, 1)]; };
  root.addEventListener('click', e => {
    const b = e.target.closest('[data-grch] [data-c]'); if (b) { st.ch = b.dataset.c; grPaint(root, get(false), st); return; }
    const rs = e.target.closest('[data-grrs]'); if (rs) { const o = G(); if (!o) return; o.before(); if (rs.dataset.grrs === 'cv') delete o.gr.cv; else if (rs.dataset.grrs === 'hsl') delete o.gr.hsl; else delete o.gr.adj; o.changed(); grPaint(root, get(false), st); return; }
    if (e.target.closest('[data-grpick]')) {
      if (!window.EyeDropper) { toast('This window has no screen colour picker: use the colour box instead.', 'bad'); return; }
      new window.EyeDropper().open().then(r => { const o = G(); if (!o) return; o.before(); o.gr.hsl = Object.assign(GR_HSL0(), o.gr.hsl || {}, { c: r.sRGBHex }); o.changed(); grPaint(root, get(false), st); }).catch(() => {});
    }
  });
  root.addEventListener('pointerdown', e => {
    const cv = e.target.closest('[data-grcv]'), wh = e.target.closest('[data-grw]');
    if (wh) { const o = G(); if (!o) return; o.before(); st.drag = { wheel: wh.dataset.grw, cv: wh }; wh.setPointerCapture(e.pointerId); grWheelMove(e, o, st); return; }
    if (e.target.matches('input[type=range]')) { const o = G(); if (o) o.before(); return; }
    if (!cv || e.button) return; const o = G(); if (!o) return;
    o.before(); o.gr.cv = o.gr.cv || GR_CV0(); const pts = o.gr.cv[st.ch], [x, y] = xy(e, cv);
    let i = pts.findIndex(p => Math.hypot((p[0] - x) * 300, (p[1] - y) * 220) < 10);
    if (i < 0) { if (pts.length >= 12) return; pts.push([x, y]); pts.sort((a, b) => a[0] - b[0]); i = pts.findIndex(p => p[0] === x); }
    st.drag = { i, x0: pts[i][0] }; cv.setPointerCapture(e.pointerId); o.changed(); grPaint(root, get(false), st);
  });
  root.addEventListener('pointermove', e => {
    if (!st.drag) return; const o = G(); if (!o) return;
    if (st.drag.wheel) { grWheelMove(e, o, st); return; }
    const cv = cvEl(), pts = o.gr.cv[st.ch], [x, y] = xy(e, cv), i = st.drag.i, last = pts.length - 1;
    const lo = i === 0 ? 0 : pts[i - 1][0] + 0.01, hi = i === last ? 1 : pts[i + 1][0] - 0.01;
    pts[i] = [i === 0 ? Math.min(x, hi) : i === last ? Math.max(x, lo) : clamp(x, lo, hi), y].map(v => Math.round(v * 1000) / 1000);
    o.changed(true); grPaint(root, get(false), st);
  });
  root.addEventListener('pointerup', () => { if (st.drag) { st.drag = null; const o = get(false); if (o) o.changed(); } });
  root.addEventListener('dblclick', e => {
    const wh = e.target.closest('[data-grw]'); if (wh) { const o = G(); if (!o) return; o.before(); o.gr.w = o.gr.w || GRW0(); Object.assign(o.gr.w[wh.dataset.grw], { x: 0, y: 0, l: 0 }); o.changed(); grPaint(root, get(false), st); return; }
    const cv = e.target.closest('[data-grcv]'); if (!cv) return; const o = G(); if (!o || !o.gr.cv) return; const pts = o.gr.cv[st.ch], [x, y] = xy(e, cv);
    const i = pts.findIndex(p => Math.hypot((p[0] - x) * 300, (p[1] - y) * 220) < 10); if (i <= 0 || i >= pts.length - 1) return;
    o.before(); pts.splice(i, 1); o.changed(); grPaint(root, get(false), st);
  });
  root.addEventListener('input', e => {
    const el = e.target, o = G(); if (!o) return;
    if (el.dataset.gadj) { o.gr.adj = o.gr.adj || {}; o.gr.adj[el.dataset.gadj] = +el.value; o.changed(true); grPaint(root, get(false), st); return; }
    if (el.dataset.grwl) { o.gr.w = o.gr.w || GRW0(); o.gr.w[el.dataset.grwl].l = +el.value; o.changed(true); grPaint(root, get(false), st); return; }
    const k = el.dataset.grh; if (!k) return;
    o.gr.hsl = Object.assign(GR_HSL0(), o.gr.hsl || {}); o.gr.hsl[k] = k === 'c' ? el.value : +el.value; o.changed(true); grPaint(root, get(false), st, true);
  });
  root.addEventListener('change', e => { if (e.target.dataset.grh || e.target.dataset.grwl) { const o = get(false); if (o) o.changed(); } });
  root._grSt = st;
}
function grWheelMove(e, o, st) {
  const d = st.drag, r = d.cv.getBoundingClientRect(), x = ((e.clientX - r.left) / r.width * 192 - 96) / 88, y = -((e.clientY - r.top) / r.height * 192 - 96) / 88, a = Math.hypot(x, y), k = a > 1 ? 1 / a : 1;
  o.gr.w = o.gr.w || GRW0(); const p = o.gr.w[d.wheel]; p.x = Math.round(x * k * 1000) / 1000; p.y = Math.round(y * k * 1000) / 1000; o.changed(true); grPaint(d.cv.closest('[data-grroot]'), { gr: o.gr }, st);
}
function grPaint(root, o, st, keepHsl) {
  if (!root) return; st = st || root._grSt || { ch: 'm' }; const gr = (o && o.gr) || {};
  root.querySelectorAll('[data-gadj]').forEach(el => { const v = (gr.adj || {})[el.dataset.gadj] || 0; if (document.activeElement !== el) el.value = v; const out = root.querySelector(`[data-gadj-v="${el.dataset.gadj}"]`); if (out) out.textContent = `${v > 0 ? '+' : ''}${v}`; });
  root.querySelectorAll('[data-grw]').forEach(cv => { const p = (gr.w || GRW0())[cv.dataset.grw], x = cv.getContext('2d'), R = 88, C = 96; x.clearRect(0, 0, 192, 192);
    for (let a = 0; a < 360; a += 2) { x.beginPath(); x.moveTo(C, C); x.arc(C, C, R, (a - 1.5) * Math.PI / 180, (a + 1.5) * Math.PI / 180); x.closePath(); x.fillStyle = `hsl(${a},70%,50%)`; x.fill(); }
    const gg = x.createRadialGradient(C, C, 0, C, C, R); gg.addColorStop(0, 'rgba(40,40,44,1)'); gg.addColorStop(1, 'rgba(40,40,44,0)'); x.fillStyle = gg; x.beginPath(); x.arc(C, C, R, 0, 7); x.fill();
    x.fillStyle = '#fff'; x.strokeStyle = '#000'; x.lineWidth = 2; x.beginPath(); x.arc(C + p.x * R, C - p.y * R, 7, 0, 7); x.fill(); x.stroke();
    const sl = root.querySelector(`[data-grwl="${cv.dataset.grw}"]`); if (sl && document.activeElement !== sl) sl.value = p.l; });
  root.querySelectorAll('[data-grch] [data-c]').forEach(b => b.classList.toggle('on', b.dataset.c === st.ch));
  const cv = root.querySelector('[data-grcv]');
  if (cv) { const x = cv.getContext('2d'), W = cv.width, H = cv.height, col = { m: '#e8e8ee', r: '#ff5a5a', g: '#5ad16a', b: '#5aa0ff' };
    x.clearRect(0, 0, W, H); x.fillStyle = 'rgba(0,0,0,.25)'; x.fillRect(0, 0, W, H); x.strokeStyle = 'rgba(255,255,255,.08)'; x.lineWidth = 1;
    for (let i = 1; i < 4; i++) { x.beginPath(); x.moveTo(W * i / 4, 0); x.lineTo(W * i / 4, H); x.moveTo(0, H * i / 4); x.lineTo(W, H * i / 4); x.stroke(); }
    x.strokeStyle = 'rgba(255,255,255,.18)'; x.setLineDash([4, 4]); x.beginPath(); x.moveTo(0, H); x.lineTo(W, 0); x.stroke(); x.setLineDash([]);
    const cvs = gr.cv || GR_CV0();
    for (const [k] of GR_CH) { if (k === st.ch) continue; const f = grCurveFn(cvs[k]); if (!grCvOn({ [k]: cvs[k] })) continue; x.strokeStyle = col[k] + '55'; x.beginPath(); for (let i = 0; i <= W; i += 2) { const yv = f(i / W); i ? x.lineTo(i, H - yv * H) : x.moveTo(i, H - yv * H); } x.stroke(); }
    const f = grCurveFn(cvs[st.ch]); x.strokeStyle = col[st.ch]; x.lineWidth = 2; x.beginPath(); for (let i = 0; i <= W; i += 2) { const yv = f(i / W); i ? x.lineTo(i, H - yv * H) : x.moveTo(i, H - yv * H); } x.stroke();
    for (const p of cvs[st.ch]) { x.fillStyle = '#fff'; x.strokeStyle = '#000'; x.lineWidth = 1.5; x.beginPath(); x.arc(p[0] * W, H - p[1] * H, 5, 0, 7); x.fill(); x.stroke(); } }
  const H0 = Object.assign(GR_HSL0(), gr.hsl || {});
  root.querySelectorAll('[data-grh]').forEach(el => { if (document.activeElement === el && keepHsl) return; el.value = H0[el.dataset.grh]; });
  root.querySelectorAll('[data-grhv]').forEach(el => { const k = el.dataset.grhv, v = H0[k]; el.textContent = (k === 's' || k === 'l' || k === 'h') && v > 0 ? '+' + v + el.dataset.u : v + el.dataset.u; });
  const t1 = root.querySelector('[data-grt="cv"]'), t2 = root.querySelector('[data-grt="hsl"]'); if (t1) t1.classList.toggle('hidden', !grCvOn(gr.cv)); if (t2) t2.classList.toggle('hidden', !grHslOn(gr.hsl));
}
/* ---- Timeline: curves + HSL under the wheels of Color */
(function () {
  const box = $('#tl-s-color .advbody'); if (!box) return;
  const div = document.createElement('div'); div.className = 'gr-root'; div.dataset.grroot = 'tl'; div.innerHTML = grHTML('tl', false);
  const lutRow = $('#tl-lut-btn').closest('.row'); box.insertBefore(div, lutRow);
  grWire(div, make => { const c = tlSelClip(); if (!c) return null; const gr = make ? tlGrade(c) : c.p.grade || {};
    return { gr, before: () => { if (!grWire.pushedTl) { tlPush(); grWire.pushedTl = true; setTimeout(() => { grWire.pushedTl = false; }, 400); } },
      changed: live => { if (c.p.grade) Object.assign(c.p.grade, gradeArrays(c.p.grade.w || GRW0())); TL.dirtyTL = true; $('#tl-col-tag').classList.toggle('hidden', !tlGradeOn(c.p.grade)); } }; });
  const paint0 = tlPaintColor;
  tlPaintColor = function (c) { paint0(c); grPaint(div, { gr: (c && c.p.grade) || {} }); };          // eslint-disable-line no-func-assign
})();
/* ---- Beat Sync: a Colour section in the cut panel (wheels, curves, HSL) */
function bsGradeOn(rec) { const gr = rec && rec.grade; return !!gr && (grCvOn(gr.cv) || grHslOn(gr.hsl) || (gr.w && ['lift', 'gamma', 'gain'].some(k => gr.w[k].x || gr.w[k].y || gr.w[k].l))); }
(function () {
  const fxb = $('#fx-box'); if (!fxb) return;
  fxb.insertAdjacentHTML('beforebegin', `<details class="adv" id="bsgr-box"><summary>&#127912; Colour <span class="tagc hidden" id="bsgr-tag">on</span></summary><div class="advbody gr-root" data-grroot="bs">${grHTML('bs', true)}<div class="row"><button class="link" id="bsgr-reset">&#8634; reset all colour</button></div></div></details>`);
  const root = $('#bsgr-box .advbody');
  const get = make => { const s = selSec(), rec = s && recOf(s); if (!rec) return null; if (make && !rec.grade) rec.grade = { w: GRW0(), lut: null };
    return { gr: rec.grade || {}, before: () => { if (!get.p) { pushUndo(); get.p = true; setTimeout(() => { get.p = false; }, 400); } },
      changed: () => { if (rec.grade) Object.assign(rec.grade, gradeArrays(rec.grade.w || GRW0())); $('#bsgr-tag').classList.toggle('hidden', !bsGradeOn(rec)); autosaveSoon(); if (!S.playing) peekCutKeep(s); } }; };
  grWire(root, get);
  $('#bsgr-reset').onclick = () => { const s = selSec(), rec = s && recOf(s); if (!rec || !rec.grade) return; pushUndo(); delete rec.grade; grPaint(root, { gr: {} }); $('#bsgr-tag').classList.add('hidden'); autosaveSoon(); };
  const paint0 = paintCutCard;
  paintCutCard = function () { paint0(); const s = selSec(), rec = s && recOf(s); grPaint(root, { gr: (rec && rec.grade) || {} }); $('#bsgr-tag').classList.toggle('hidden', !bsGradeOn(rec)); };   // eslint-disable-line no-func-assign
})();
function bsGradeApply(cv, gr) { const L = grLut(gr, true); if (!L) return; const out = lutCanvas(cv, L, ''); const x = cv.getContext('2d'); x.save(); x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.filter = 'none'; x.globalCompositeOperation = 'copy'; x.drawImage(out, 0, 0, cv.width, cv.height); x.restore(); }
