/* ---------- Transform / Ken Burns */
/* ================================================================ Universal Motion Controls
   One "Animation" box for ANY element: a Timeline clip or text, a Beat Sync cut's own picture, its overlays, a text / picture layer.
   el.mo = { in: { act, dur (s), ease, delay (s) }, out: { ... } }.  Nothing is drawn by hand: moSeries() turns it into per-frame
   shift / scale / turn / opacity, and from there it becomes ordinary keyframes (Timeline, layers) or keyframe lists the renderer
   interpolates (Beat Sync cuts and their overlays). Your own keyframes are left alone: the animation rides on top of them. */
/* the Animations library: [key, name, group]. Groups become the sections of the menu. */
const MO_IN = [['none', 'None', ''],
  ['fade', 'Fade in', 'Basic'], ['slide-up', 'Slide in \u2191 up', 'Basic'], ['slide-down', 'Slide in \u2193 down', 'Basic'], ['slide-left', 'Slide in \u2190 left', 'Basic'], ['slide-right', 'Slide in \u2192 right', 'Basic'],
  ['scale-up', 'Scale up (grows in)', 'Basic'], ['scale-down', 'Scale down (lands from large)', 'Basic'], ['rotate', 'Rotate in', 'Basic'], ['rise', 'Rise (up and fade)', 'Basic'], ['zoomin', 'Zoom in (from big)', 'Basic'],
  ['pop', 'Pop (overshoot)', 'Bouncy'], ['bouncein', 'Elastic', 'Bouncy'], ['drop', 'Drop and bounce', 'Bouncy'], ['swing', 'Swing in', 'Bouncy'],
  ['stretch', 'Stretch and squash (up)', 'Squash &amp; stretch'], ['stretchd', 'Stretch and squash (down)', 'Squash &amp; stretch'], ['jellyin', 'Jelly land', 'Squash &amp; stretch'],
  ['flip', 'Flip in', 'Turns'], ['spin', 'Spin in', 'Turns'], ['twist', 'Twist in', 'Turns'], ['shake', 'Shake in', 'Turns']];
const MO_OUT = [['none', 'None', ''],
  ['fade', 'Fade out', 'Basic'], ['slide-up', 'Slide out \u2191 up', 'Basic'], ['slide-down', 'Slide out \u2193 down', 'Basic'], ['slide-left', 'Slide out \u2190 left', 'Basic'], ['slide-right', 'Slide out \u2192 right', 'Basic'],
  ['scale-down', 'Scale down (shrinks away)', 'Basic'], ['scale-up', 'Scale up (grows out)', 'Basic'], ['rotate', 'Rotate out', 'Basic'], ['rise', 'Rise (up and fade)', 'Basic'], ['zoomin', 'Zoom out (to big)', 'Basic'],
  ['pop', 'Pop (swell, then gone)', 'Bouncy'], ['drop', 'Fall away', 'Bouncy'],
  ['stretch', 'Squash and launch (up)', 'Squash &amp; stretch'], ['stretchd', 'Squash and launch (down)', 'Squash &amp; stretch'],
  ['flip', 'Flip out', 'Turns'], ['spin', 'Spin out', 'Turns'], ['twist', 'Twist out', 'Turns'], ['shake', 'Shake out', 'Turns']];
/* one click: an In, a Loop and an Out that go together */
const MO_COMBOS = [['Pop & float', { in: 'pop', loop: ['float', 45, 0.8], out: 'pop' }], ['Drop & jelly', { in: 'drop', loop: ['jelly', 40, 1.2], out: 'drop' }],
  ['Stretch slam', { in: 'stretch', loop: ['none'], out: 'stretch' }], ['Flip & sway', { in: 'flip', loop: ['sway', 40, 0.7], out: 'flip' }],
  ['Spin pop', { in: 'spin', loop: ['heartbeat', 45, 1], out: 'spin' }], ['Rise & breathe', { in: 'rise', loop: ['pulse', 35, 0.5], out: 'rise' }],
  ['Elastic & bounce', { in: 'bouncein', loop: ['bounce', 45, 1], out: 'pop' }], ['Swing & pendulum', { in: 'swing', loop: ['swing', 35, 0.6], out: 'drop' }]];
const MO0 = () => ({ in: { act: 'none', dur: 0.5, ease: 'punch', delay: 0 }, out: { act: 'none', dur: 0.5, ease: 'punch', delay: 0 }, loop: { act: 'none', amt: 50, spd: 1 },
  cam: { act: 'none', amt: 50, ease: 'smooth', bt: 0, bamt: 50, k: [] } });
/* Camera (per cut / clip): a move over the whole shot, plus zooms / shakes on the beats inside it - no cutting. The picture is never
   smaller than the frame (it zooms in enough to cover any turn or pan), so no black edges. */
var MO_CAM = [['none', 'None', ''], ['push', 'Push in', 'Moves'], ['pull', 'Pull out', 'Moves'], ['driftl', 'Drift left', 'Moves'], ['driftr', 'Drift right', 'Moves'],
  ['rise', 'Rise', 'Moves'], ['sink', 'Sink', 'Moves'], ['tilt', 'Tilt (slow turn)', 'Moves'], ['pushtilt', 'Push + tilt', 'Moves'], ['dutch', 'Dutch angle (held)', 'Moves'], ['handheld', 'Handheld', 'Alive'], ['breathe', 'Breathing zoom', 'Alive']];
const camOn = c => !!c && ((c.act && c.act !== 'none') || (c.bt > 0 && Array.isArray(c.k) && c.k.length));
function moCamApply(c, N, FW, FH, dx, dy, sc, rot) {
  const a = clamp(+c.amt || 0, 0, 100) / 100, E = MO_E[c.ease] || MO_E.smooth, TAU = Math.PI * 2, cover = th => { const C = Math.abs(Math.cos(th)), Sn = Math.abs(Math.sin(th)); return Math.max(C + Sn * FH / FW, C + Sn * FW / FH); };
  for (let k = 0; k < N; k++) {
    const u = N > 1 ? k / (N - 1) : 0, e = E(u); let z = 1, x = 0, y = 0, r = 0;
    switch (c.act) {
      case 'push': z = 1 + 0.35 * a * e; break;
      case 'pull': z = 1 + 0.35 * a * (1 - e); break;
      case 'driftl': case 'driftr': { z = 1 + 0.16 * a; const span = (z - 1) * FW / 2 * 0.95; x = (c.act === 'driftl' ? 1 : -1) * span * (1 - 2 * e); break; }
      case 'rise': case 'sink': { z = 1 + 0.16 * a; const span = (z - 1) * FH / 2 * 0.95; y = (c.act === 'rise' ? 1 : -1) * span * (1 - 2 * e); break; }
      case 'tilt': r = (2 * e - 1) * 6 * a; break;
      case 'pushtilt': z = 1 + 0.3 * a * e; r = e * 7 * a; break;
      case 'dutch': r = 9 * a; break;
      case 'handheld': { const t = k / FPS; x = a * 0.012 * FW * (Math.sin(t * 1.7) + 0.5 * Math.sin(t * 3.9 + 1)); y = a * 0.012 * FH * (Math.sin(t * 1.3 + 2) + 0.5 * Math.sin(t * 4.3)); r = a * 1.1 * Math.sin(t * 1.1 + 0.4);
        z = 1 + a * 0.05; break; }
      case 'breathe': z = 1 + 0.06 * a * (0.5 - 0.5 * Math.cos(TAU * k / FPS / 4)); break;
      case 'vel': { const f = feelCurve('flow', 'io', clamp(+c.flow || 0, 0, 100), u), Z = 0.1 + 0.3 * a;          // fast - slow - fast
        if (c.vs === 'in') { z = 1 + Z * f; r = (f - 0.5) * 3 * a; }
        else if (c.vs === 'out') { z = 1 + Z * (1 - f); r = (0.5 - f) * 3 * a; }
        else if (c.vs === 'spin') { z = 1 + Z * f; r = (1 - f) * 20 * a; }
        else { z = 1 + Z * 0.7; const span = (z - 1) * FW / 2 * 0.95; x = (c.vs === 'panl' ? 1 : -1) * span * (1 - 2 * f); }
        break; }
    }
    if (c.bt > 0 && Array.isArray(c.k)) {                // beat zooms / shakes inside the shot
      const ba = clamp(+c.bamt || 0, 0, 100) / 100; let kb = -1; for (const b of c.k) { if (b <= k) kb = b; else break; }
      if (kb >= 0) { const d = (k - kb) / FPS, ev = Math.exp(-d / 0.09);
        if (c.bt === 1 || c.bt === 3) z *= 1 + 0.16 * ba * ev;
        if (c.bt === 2 || c.bt === 3) { const h = fxh(17, kb, 0), j = fxh(17, kb, 1); x += ba * 0.03 * FW * ev * Math.sin(d * 70 + h * 6); y += ba * 0.03 * FH * ev * Math.cos(d * 63 + j * 6); r += ba * 2.5 * ev * Math.sin(d * 55); z *= 1 + ba * 0.07 * ev; } }
    }
    z *= cover(r * Math.PI / 180);
    // shifts larger than what the zoom covers would show the edge: keep them inside
    const mx = (z - 1) * FW / 2, my = (z - 1) * FH / 2; x = clamp(x, -mx, mx); y = clamp(y, -my, my);
    dx[k] += x; dy[k] += y; sc[k] *= z; rot[k] += r;
  }
}
/* Loop: a move that keeps going for as long as the element is on screen (amt 0-100 = how far, spd = cycles per second) */
const MO_LOOP = [['none', 'None', ''], ['alive', 'Alive (never quite still)', 'Gentle'], ['float', 'Float (up and down)', 'Gentle'], ['wiggle', 'Drift (figure eight)', 'Gentle'], ['pulse', 'Pulse (breathes)', 'Gentle'], ['sway', 'Sway (rocks)', 'Gentle'],
  ['bob', 'Hop', 'Bouncy'], ['bounce', 'Bounce (squashes on landing)', 'Bouncy'], ['jelly', 'Jelly (squash and stretch)', 'Bouncy'], ['heartbeat', 'Heartbeat', 'Bouncy'], ['beat', 'Beat pump (on the beat)', 'Bouncy'],
  ['bbounce', 'Beat bounce (squash on every beat)', 'To the beat'], ['blean', 'Beat lean (rocks on every beat)', 'To the beat'], ['bhop', 'Beat hop (lands on every beat)', 'To the beat'],
  ['swing', 'Pendulum', 'Moves'], ['wobble', 'Wobble', 'Moves'], ['spin', 'Spin', 'Moves'], ['shake', 'Shake', 'Moves'], ['jitter', 'Jitter (glitchy jumps)', 'Moves']];
const moOpts = L => { let g = null, h = ''; for (const [k, n, gr] of L) { if (gr !== g) { if (g) h += '</optgroup>'; if (gr) h += `<optgroup label="${gr}">`; g = gr; } h += `<option value="${k}">${n}</option>`; } return h + (g ? '</optgroup>' : ''); };
const moLoopOn = mo => !!(mo && mo.loop && mo.loop.act && mo.loop.act !== 'none');
const moOn = mo => !!mo && !!(camOn(mo.cam) || (mo.in && mo.in.act && mo.in.act !== 'none') || (mo.out && mo.out.act && mo.out.act !== 'none') || moLoopOn(mo) ||
  (mo.hits && mo.hits.act && mo.hits.act !== 'none' && mo.hits.k && mo.hits.k.length) || (mo.raw && (mo.raw.in || mo.raw.out || mo.raw.rec)) || bsecOn(mo));
/* punch / glide = the camera moves' curves (camProg): fastest at the edge of the screen, a hard landing (punch) or a glide */
const MO_E = { smooth: q => q * q * (3 - 2 * q), snappy: q => 1 - Math.pow(1 - q, 4), bounce: q => 1 + 2.70158 * Math.pow(q - 1, 3) + 1.70158 * Math.pow(q - 1, 2),
  punch: q => 1 - Math.pow(1 - q, 3), glide: q => Math.sin(q * Math.PI / 2),
  whip: q => feelOut('whip', 60, q), overshoot: q => feelOut('overshoot', 55, q), elastic: q => feelOut('elastic', 45, q) };
/* Motion blur of an Animation: on by default for an in / out move (the box's checkbox), as before for everything else */
const moBlurOn = mo => !!mo && (mo.blur === true || (mo.blur !== false && !!((mo.in && mo.in.act && mo.in.act !== 'none') || (mo.out && mo.out.act && mo.out.act !== 'none'))));
const OV_MB_A = 0.7;
function ovMbK(M, w, h) {                            // = app.py ov_mb_k (from the per-frame series)
  let worst = 0; const n = M.dx.length;
  for (let k = 0; k < n; k++) { const a = Math.min(k, n - 1), b = Math.min(k + 1, n - 1), R = 0.5 * Math.hypot(w, h) * Math.max(M.sc[a], M.sc[b]);      // (the squash and stretch is left out: = app.py ov_mb_k)
    worst = Math.max(worst, Math.hypot(M.dx[b] - M.dx[a], M.dy[b] - M.dy[a]) + 0.5 * Math.hypot(w, h) * Math.abs(M.sc[b] - M.sc[a]) + Math.abs(M.rot[b] - M.rot[a]) * Math.PI / 180 * R); }
  return clamp(Math.ceil(worst * OV_MB_A / (Math.max(OW, OH) / 140)), 1, MB_KMAX);
}
const moAt = (A, q) => { const n = A.length - 1, k0 = clamp(Math.floor(q), 0, n), k1 = Math.min(n, k0 + 1), f = clamp(q - k0, 0, 1); return A[k0] + (A[k1] - A[k0]) * f; };
/* the per-frame series of an element, kept until something about it changes */
const MOS = new WeakMap();
function moSer(holder, mo, N, b) {
  const sig = JSON.stringify([mo, N, b, OW, OH]), hit = MOS.get(holder); if (hit && hit.sig === sig) return hit.S;
  const S_ = moSeries(mo, N, { in: b, out: b }, OW, OH); MOS.set(holder, { sig, S: S_ }); return S_;
}
/* the two phases in whole frames of an element N frames long: n = length, d = delay, a = first frame, nf / fs = its opacity ramp */
function moPhases(mo, N) {
  const ph = (p, inn) => { if (!p || !p.act || p.act === 'none') return null;
    const n = clamp(Math.round((+p.dur || 0.5) * FPS), 1, Math.max(1, N)), d = clamp(Math.round((+p.delay || 0) * FPS), 0, Math.max(0, N - 1));
    const o = { act: p.act, n, d, E: MO_E[p.ease] || MO_E.smooth, a: inn ? d : N - d - n };
    const FF = { rise: 1, zoomin: 0.6, twist: 0.6, spin: 0.3, pop: 0.3, shake: 0.25 }, ff = FF[p.act];
    const fl = p.act === 'fade' ? n : ff ? Math.max(1, Math.round(n * ff)) : inn ? (p.act === 'scale-down' ? Math.max(1, Math.round(n / 3)) : p.act === 'rotate' ? Math.max(1, Math.round(n / 2)) : 0)
                                          : (p.act === 'scale-up' ? n : p.act === 'rotate' ? Math.max(1, Math.round(n / 2)) : 0);
    if (fl) { o.nf = fl; o.fs = inn ? d : N - d - fl; }
    return o; };
  return { in: ph(mo.in, true), out: ph(mo.out, false) };
}
/* box = where the element sits without the animation: { in: {x0,y0,x1,y1} at its first frame, out: the same at its last } (frame px) */
function moSeries(mo, N, box, FW, FH) {
  const P = moPhases(mo, N), dx = new Array(N).fill(0), dy = new Array(N).fill(0), sc = new Array(N).fill(1), rot = new Array(N).fill(0), op = new Array(N).fill(1);
  const sx = new Array(N).fill(1), sy = new Array(N).fill(1);
  const apply = (k, p, r, inn, b, u) => {          // r = how far it still is from rest (in) / how far gone (out): 1 = fully away; u = the move's own clock, 0 -> 1 (in) / 1 -> 0 (out)
    const s = inn ? 1 : -1;
    if (moSpecial(p.act, k, u, inn, b, FW, FH, dx, dy, sc, rot, sx, sy)) return;
    if (p.act === 'slide-down') dy[k] += inn ? -r * b.y1 : r * (FH - b.y0);
    else if (p.act === 'slide-up') dy[k] += inn ? r * (FH - b.y0) : -r * b.y1;
    else if (p.act === 'slide-right') dx[k] += inn ? -r * b.x1 : r * (FW - b.x0);
    else if (p.act === 'slide-left') dx[k] += inn ? r * (FW - b.x0) : -r * b.x1;
    else if ((p.act === 'scale-up' && inn) || (p.act === 'scale-down' && !inn)) sc[k] *= Math.max(0.001, 1 - r);          // grows in / shrinks away
    else if (p.act === 'scale-up' || p.act === 'scale-down') sc[k] *= 1 + 0.8 * r;      // lands from large / grows out
    else if (p.act === 'rotate') rot[k] += -s * 180 * r;
  };
  for (let k = 0; k < N; k++) {
    const i = P.in, o = P.out;
    if (i) { if (k < i.d) { op[k] = 0; continue; } const ui = clamp((k - i.d) / i.n, 0, 1); apply(k, i, 1 - i.E(ui), true, box.in, ui); if (i.nf) op[k] *= clamp((k - i.fs) / i.nf, 0, 1); }
    if (o) { if (k >= N - o.d) { op[k] = 0; continue; } const q = clamp((k - o.a + 1) / o.n, 0, 1); if (q > 0) apply(k, o, 1 - o.E(1 - q), false, box.out, 1 - q); if (o.nf) op[k] *= 1 - clamp((k - o.fs) / o.nf, 0, 1); }
  }
  /* raw: a move that was MEASURED in a reference video, one value per frame (shift in parts of the frame, scale, degrees):
     "in" sits on the element's first frames, "out" on its last ones. This is how a Custom Transition carries the exact camera path. */
  if (mo.raw) for (const [ph, R] of [['in', mo.raw.in], ['out', mo.raw.out], ['rec', mo.raw.rec]]) { if (!R || !Array.isArray(R.dx)) continue; const m = R.dx.length;
    if (ph === 'rec') { for (let k = 0; k < N; k++) { const j = m === N || N < 2 ? Math.min(k, m - 1) : Math.round(k * (m - 1) / (N - 1));          // (a recording made for another length is stretched over this one)
      dx[k] += (+R.dx[j] || 0) * FW; dy[k] += (+(R.dy || [])[j] || 0) * FH; sc[k] *= clamp(+(R.sc || [])[j] || 1, 0.05, 8); rot[k] += +(R.rot || [])[j] || 0; } continue; }       // (rec = Record Motion: the whole cut, from its first frame)
    for (let j = 0; j < m; j++) { const k = ph === 'in' ? j : N - m + j; if (k < 0 || k >= N) continue;
      dx[k] += (+R.dx[j] || 0) * FW; dy[k] += (+(R.dy || [])[j] || 0) * FH; sc[k] *= clamp(+(R.sc || [])[j] || 1, 0.05, 8); rot[k] += +(R.rot || [])[j] || 0; } }
  if (moLoopOn(mo)) moLoopApply(mo.loop, N, FW, FH, dx, dy, sc, rot, mo.t0 || 0, sx, sy);
  bsecApply(mo, N, FW, FH, dx, dy, sc, rot);              // Effect Controls: the cut's own Position / Scale / Rotation (+ keyframes)
  for (let k = 0; k < N; k++) { sx[k] = Math.max(0.02, sx[k]); sy[k] = Math.max(0.02, sy[k]); }      // (never quite flat: = app.py mo_squash)
  if (mo.hits && mo.hits.act && mo.hits.act !== 'none' && Array.isArray(mo.hits.k) && mo.hits.k.length) moHitsApply(mo.hits, N, FW, FH, dx, dy, sc, rot, sx, sy);
  if (camOn(mo.cam)) moCamApply(mo.cam, N, FW, FH, dx, dy, sc, rot);
  if (mo.pivot === 'b') {                               // Pivot: Bottom - it squashes, scales and turns about its bottom edge (feet stay on the floor)
    const py = ((box.in.y1 - box.in.y0) || FH) / 2;
    for (let k = 0; k < N; k++) { const th = rot[k] * Math.PI / 180, z = sc[k] * sy[k] * py; dx[k] += Math.sin(th) * z; dy[k] += py - Math.cos(th) * z; } }
  return { dx, dy, sc, rot, op, P, sx, sy };
}
/* the library's own moves: their own curves (overshoot, bounces, squash and stretch); u = 0 (away) -> 1 (at rest) */
/* Squash hits: on each hit (tapped with B while it plays, or put on the beats) it squashes / stretches / hops / leans / punches
   and springs back. Bounciness: 0 = one firm hit that settles at once, 100 = a long wobbly rebound. Only the latest hit counts. */
const MO_HITS = [['none', 'None'], ['squash', 'Squash (down, springs back)'], ['stretch', 'Stretch (up, springs back)'], ['hop', 'Hop (jumps, squashes on landing)'], ['lean', 'Lean (rocks to the other side each hit)'], ['punch', 'Punch (bigger, springs back)']];
function moHitsApply(H, N, FW, FH, dx, dy, sc, rot, sx, sy) {
  const ks = H.k.map(v => Math.round(+v)).filter(v => v >= 0 && v < N).sort((a, b) => a - b); if (!ks.length) return;
  const A = clamp(+H.amt || 0, 0, 100) / 100, b = clamp(H.bnc == null ? 50 : +H.bnc, 0, 100) / 100, d = 16 - 12 * b, w = 2 * Math.PI * (2 + 3 * b);
  const sp = t => Math.exp(-d * t) * Math.cos(w * t);
  let j = -1;
  for (let k = 0; k < N; k++) { while (j + 1 < ks.length && ks[j + 1] <= k) j++; if (j < 0) continue;
    const t = (k - ks[j]) / FPS, v = sp(t);
    switch (H.act) {
      case 'squash': { const q = A * 0.32 * v; sy[k] *= 1 - q; sx[k] *= 1 + q * 0.6; break; }
      case 'stretch': { const q = A * 0.32 * v; sy[k] *= 1 + q; sx[k] *= 1 - q * 0.45; break; }
      case 'punch': sc[k] *= 1 + A * 0.22 * v; break;
      case 'hop': { const T = 0.32; if (t < T) { dy[k] -= A * 0.09 * FH * Math.sin(Math.PI * t / T); const st = A * 0.18 * Math.sin(Math.PI * t / T); sy[k] *= 1 + st; sx[k] *= 1 - st * 0.4; }
        else { const q = A * 0.3 * sp(t - T); sy[k] *= 1 - q; sx[k] *= 1 + q * 0.6; } break; }
      case 'lean': { const dir = j % 2 ? -1 : 1, prev = j === 0 ? 0 : -dir; rot[k] += A * 12 * (dir + (prev - dir) * v); const q = A * 0.1 * Math.max(0, v); sx[k] *= 1 + q; sy[k] *= 1 - q; break; }
    } }
}
const MO_ARM = { base: null, arg: null };              // the Animation box last touched: B taps go to it
const MO_OWN = new Set(['pop', 'bouncein', 'zoomin', 'rise', 'drop', 'swing', 'flip', 'spin', 'twist', 'shake', 'jellyin', 'stretch', 'stretchd']);     // (these move with their own curve: no Easing choice)
const backOut = u => 1 + 2.70158 * Math.pow(u - 1, 3) + 1.70158 * Math.pow(u - 1, 2);
const bounceOut = u => { const n = 7.5625, d = 2.75; if (u < 1 / d) return n * u * u; if (u < 2 / d) { u -= 1.5 / d; return n * u * u + 0.75; } if (u < 2.5 / d) { u -= 2.25 / d; return n * u * u + 0.9375; } u -= 2.625 / d; return n * u * u + 0.984375; };
const elasticOut = u => u <= 0 ? 0 : u >= 1 ? 1 : 1 - Math.cos(u * Math.PI * 4.5) * Math.exp(-6 * u);
function moSpecial(act, k, u, inn, b, FW, FH, dx, dy, sc, rot, sx, sy) {
  u = clamp(u, 0, 1); const E3 = v => 1 - Math.pow(1 - clamp(v, 0, 1), 3);
  switch (act) {
    case 'pop': sc[k] *= Math.max(0.001, backOut(u)); return true;
    case 'bouncein': sc[k] *= Math.max(0.001, elasticOut(u)); return true;
    case 'zoomin': sc[k] *= 1 + 1.5 * (1 - E3(u)); return true;
    case 'rise': dy[k] += (1 - E3(u)) * 0.12 * FH * (inn ? 1 : -1); return true;
    case 'drop': if (inn) { const h = 1 - bounceOut(u); dy[k] -= h * b.y1; const sq = h < 0.04 && u > 0.3 ? 0.2 * (1 - u) * (1 - h / 0.04) : 0; sx[k] *= 1 + sq; sy[k] *= 1 - sq; }
      else { const v = 1 - u; dy[k] += v * v * (FH - b.y0 + 40); rot[k] += v * v * 25; } return true;
    case 'swing': rot[k] += 38 * (1 - u) * Math.cos(u * Math.PI * 3); dy[k] -= (1 - E3(u)) * 0.06 * FH; return true;
    case 'flip': sx[k] *= Math.max(0.001, inn ? E3(u) : u * u * (3 - 2 * u)); sc[k] *= 0.9 + 0.1 * u; return true;
    case 'spin': rot[k] += -360 * (1 - E3(u)) * (inn ? 1 : -1); sc[k] *= Math.max(0.001, E3(u)); return true;
    case 'twist': rot[k] += -90 * (1 - E3(u)) * (inn ? 1 : -1); sc[k] *= 1 - 0.6 * (1 - E3(u)); return true;
    case 'shake': { const A = 0.03 * FW * (1 - u); dx[k] += A * Math.sin(u * Math.PI * 9); rot[k] += 4 * (1 - u) * Math.sin(u * Math.PI * 7); return true; }
    case 'jellyin': { sc[k] *= Math.max(0.001, E3(u * 1.6)); const j = 0.35 * Math.exp(-4 * u) * Math.sin(u * Math.PI * 5); sx[k] *= 1 + j; sy[k] *= 1 - j; return true; }
    case 'stretch': case 'stretchd': { const dir = act === 'stretch' ? 1 : -1;      // travels stretched along the move, lands with a squash that springs back
      if (inn) { const t1 = clamp(u / 0.65, 0, 1), r1 = 1 - E3(t1); dy[k] += dir * r1 * (dir > 0 ? FH - b.y0 : b.y1);
        if (u < 0.65) { const st = 0.55 * Math.sin(Math.PI * t1 * 0.9) * (1 - t1 * 0.6); sy[k] *= 1 + st; sx[k] *= 1 / (1 + st * 0.6); }
        else { const t2 = (u - 0.65) / 0.35, q = 0.3 * Math.sin(Math.PI * t2) * (1 - t2 * 0.5) * (t2 < 0.5 ? 1 : -0.5); sx[k] *= 1 + q; sy[k] *= 1 - q; } }
      else { const v = 1 - u, t1 = clamp(v / 0.35, 0, 1);                          // a squash, then it launches away stretched
        if (v < 0.35) { const q = 0.28 * Math.sin(Math.PI * t1 * 0.5); sx[k] *= 1 + q; sy[k] *= 1 - q; }
        else { const t2 = (v - 0.35) / 0.65, e = t2 * t2 * t2; dy[k] -= dir * e * (dir > 0 ? b.y1 + 40 : FH - b.y0 + 40); const st = 0.6 * Math.sin(Math.PI * Math.min(1, t2 * 1.2)); sy[k] *= 1 + st; sx[k] *= 1 / (1 + st * 0.6); } }
      return true; }
  }
  return false;
}
function moLoopApply(L, N, FW, FH, dx, dy, sc, rot, t0, sx, sy) {
  sx = sx || new Array(N).fill(1); sy = sy || new Array(N).fill(1);
  const a = clamp(+L.amt || 0, 0, 100) / 100, f = clamp(+L.spd || 1, 0.1, 6), A = a * 0.06 * FH, TAU = 2 * Math.PI;
  const bpm = (S && S.an && S.an.bpm) || 120, beatF = FPS * 60 / bpm;                  // (Beat pump: the song's beat; double speed = twice a beat)
  for (let k = 0; k < N; k++) { const t = (k + t0) / FPS, w = TAU * f * t;
    switch (L.act) {
      case 'float': dy[k] -= A * Math.sin(w); break;
      case 'alive': dx[k] += A * 0.55 * (Math.sin(w * 0.71) + 0.5 * Math.sin(w * 1.93 + 1)); dy[k] += A * 0.45 * (Math.sin(w * 0.89 + 2) + 0.5 * Math.sin(w * 2.31));
        rot[k] += a * 1.6 * Math.sin(w * 0.57 + 0.5); sc[k] *= 1 + a * 0.03 * Math.sin(w * 0.43 + 1); break;
      case 'wiggle': dx[k] += A * 1.2 * Math.sin(w); dy[k] += A * 0.6 * Math.sin(2 * w); break;
      case 'bob': dy[k] -= A * 1.4 * Math.abs(Math.sin(w / 2)); break;
      case 'pulse': sc[k] *= 1 + a * 0.16 * (0.5 - 0.5 * Math.cos(w)); break;
      case 'beat': { const q = (((k + t0) * f) % beatF) / beatF; sc[k] *= 1 + a * 0.22 * Math.exp(-7 * q); break; }
      case 'sway': rot[k] += a * 14 * Math.sin(w); break;
      case 'swing': rot[k] += a * 28 * Math.sin(w); dx[k] += A * 0.5 * Math.sin(w); break;
      case 'spin': rot[k] += 360 * f * t * (a > 0 ? 1 : 0) * (L.rev ? -1 : 1); break;
      case 'shake': { const kk = Math.floor((k + t0) * f / 1.5), A2 = a * 0.018 * FW; dx[k] += A2 * (2 * fxh(11, kk, 0) - 1); dy[k] += A2 * (2 * fxh(11, kk, 1) - 1); rot[k] += a * 3 * (2 * fxh(11, kk, 2) - 1); break; }
      case 'bbounce': case 'blean': case 'bhop': {                                     // on the song's beat (Speed 1 = every beat, 2 = twice a beat)
        const bp = (k + t0) * f / beatF, n = Math.floor(bp), q = bp - n;
        if (L.act === 'bbounce') { const v = 1 - a * 0.22 * Math.exp(-10 * q) + a * 0.12 * Math.exp(-Math.pow((q - 0.28) / 0.12, 2)); sy[k] *= v; sx[k] *= 1 / Math.pow(v, 0.6); }
        else if (L.act === 'blean') { const d = n % 2 ? 1 : -1, e = 1 - Math.pow(1 - Math.min(1, q * 2.2), 3); rot[k] += a * 9 * d * (2 * e - 1); const sq = a * 0.08 * Math.exp(-9 * q); sx[k] *= 1 + sq; sy[k] *= 1 - sq; }
        else { const h = 4 * q * (1 - q), sq = a * 0.25 * Math.exp(-12 * q); dy[k] -= A * 1.6 * h; sx[k] *= 1 + sq; sy[k] *= 1 - sq; }
        break; }
      case 'jelly': { const j = a * 0.14 * Math.sin(w); sx[k] *= 1 + j; sy[k] *= 1 - j; break; }
      case 'bounce': { const ph = (((k + t0) / FPS * f) % 1 + 1) % 1, h = 4 * ph * (1 - ph); dy[k] -= A * 1.4 * h;
        const g = Math.max(0, 1 - h * 6), q = a * 0.22 * g * g; sx[k] *= 1 + q; sy[k] *= 1 - q; dy[k] += q * 0.5 * 0; break; }
      case 'heartbeat': { const ph = (((k + t0) / FPS * f) % 1 + 1) % 1, P_ = v => Math.exp(-Math.pow((ph - v) / 0.05, 2)); sc[k] *= 1 + a * 0.16 * (P_(0.1) + 0.7 * P_(0.3)); break; }
      case 'wobble': { const j = a * 0.08 * Math.sin(w * 1.3); rot[k] += a * 7 * Math.sin(w); sx[k] *= 1 + j; sy[k] *= 1 - j; break; }
      case 'jitter': { const kk = Math.floor((k + t0) * f / 3); if (fxh(13, kk, 0) < 0.35) { const A2 = a * 0.05 * FW; dx[k] += A2 * (2 * fxh(13, kk, 1) - 1); dy[k] += A2 * 0.5 * (2 * fxh(13, kk, 2) - 1); sc[k] *= 1 + a * 0.12 * fxh(13, kk, 3); } break; }
    } }
}
/* for the renderer of a Beat Sync cut / overlay: keyframe lists + the opacity ramps + the frames it is visible on */
function moPlan(mo, N, box, FW, FH) {
  if (!moOn(mo) || N < 2) return null;
  const S_ = moSeries(mo, N, box, FW, FH), P = S_.P, r3 = v => Math.round(v * 1000) / 1000, ks = (arr, d) => { const k = tlKeysFrom(arr.map(r3)); return k || (Math.abs(arr[0] - d) > 1e-6 ? [[0, r3(arr[0])]] : null); };
  return { blur: moBlurOn(mo), dx: ks(S_.dx, 0), dy: ks(S_.dy, 0), sc: ks(S_.sc, 1), rot: ks(S_.rot, 0), sx: ks(S_.sx, 1), sy: ks(S_.sy, 1), fi: P.in && P.in.nf ? [P.in.fs, P.in.nf] : null, fo: P.out && P.out.nf ? [P.out.fs, P.out.nf] : null,
    vis: [P.in ? P.in.d : 0, P.out ? N - P.out.d - 1 : N - 1] };
}
/* keyframe-capable elements (Timeline clips, text, layers): the same series written into Position / Scale / Rotation / Opacity keyframes */
const MOC = new WeakMap(); let MO_RAW = false;
const moBBox = q => { const xs = q.map(p => p[0]), ys = q.map(p => p[1]); return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) }; };
function moClip(c, FW, FH, holder) {
  if (MO_RAW || !c || c._baked || !moOn(c.mo)) return c;
  FW = FW || tlW(); FH = FH || tlH(); holder = holder || c;
  const sig = JSON.stringify([c.mo, c.kf, c.ke, c.p.pos, c.p.scale, c.p.scaleW, c.p.scaleH, c.p.uniform, c.p.rot, c.p.opacity, c.p.anchor, c.p.crop, c.dur, FW, FH, c.text ? c.text.size + ':' + c.text.text.length : c.mid]);
  const hit = MOC.get(holder); if (hit && hit.sig === sig) return hit.cc;
  const N = Math.max(1, Math.round(c.dur)); let box;
  MO_RAW = true; try { box = { in: moBBox(tlQuad(c, 0)), out: moBBox(tlQuad(c, N - 1)) }; } catch (e) { box = { in: { x0: 0, y0: 0, x1: FW, y1: FH }, out: { x0: 0, y0: 0, x1: FW, y1: FH } }; } finally { MO_RAW = false; }
  const S_ = moSeries(c.mo, N, box, FW, FH), kf = { ...c.kf }, ke = { ...(c.ke || {}) }, r2 = v => Math.round(v * 100) / 100;
  const bake = (prop, f, eq) => { const arr = []; for (let k = 0; k < N; k++) arr.push(f(tlVal(c, prop, k), k)); kf[prop] = tlKeysFrom(arr, eq) || [[0, arr[0]]]; delete ke[prop]; };
  if (S_.dx.some(v => v) || S_.dy.some(v => v)) bake('pos', (v, k) => [r2(v[0] + S_.dx[k]), r2(v[1] + S_.dy[k])], (a, b) => Math.abs(a[0] - b[0]) < 0.02 && Math.abs(a[1] - b[1]) < 0.02);
  const sq = !c.text && (S_.sx.some(v => Math.abs(v - 1) > 1e-4) || S_.sy.some(v => Math.abs(v - 1) > 1e-4));
  let pp = c.p;
  if (sq) { const uni = c.p.uniform !== false; pp = { ...c.p, uniform: false };       // squash and stretch: the clip's width and height apart
    if (uni) { kf.scaleW = kf.scale ? JSON.parse(JSON.stringify(kf.scale)) : null; kf.scaleH = kf.scale ? JSON.parse(JSON.stringify(kf.scale)) : null; if (!kf.scaleW) { delete kf.scaleW; delete kf.scaleH; } pp.scaleW = pp.scaleH = c.p.scale; delete kf.scale; }
    const cu = { ...c, p: pp, kf: { ...kf } };
    for (const [prop, A] of [['scaleW', S_.sx], ['scaleH', S_.sy]]) { const arr = []; for (let k = 0; k < N; k++) arr.push(r2(tlVal(cu, prop, k) * S_.sc[k] * A[k])); kf[prop] = tlKeysFrom(arr) || [[0, arr[0]]]; delete ke[prop]; } }
  else if (S_.sc.some(v => v !== 1)) for (const prop of (c.text || c.p.uniform !== false ? ['scale'] : ['scaleW', 'scaleH'])) bake(prop, (v, k) => r2(v * S_.sc[k]));
  if (S_.rot.some(v => v)) bake('rot', (v, k) => r2((v || 0) + S_.rot[k]));
  if (S_.op.some(v => v !== 1)) bake('opacity', (v, k) => r2((v == null ? 100 : v) * S_.op[k]));
  const cc = { ...c, p: pp, kf, ke, _baked: true };
  MOC.set(holder, { sig, cc }); return cc;
}
/* ---- the box itself (same markup wherever it sits) + one set of listeners for all of them */
const MO_HTML = `<div class="mo-box" data-mo="{pf}"><div class="lbl" style="margin:0 0 4px">Combos <span class="r sub">in + loop + out in one click</span></div><div class="mo-combos" title="One click: an In, a Loop and an Out that go together">${MO_COMBOS.map(([n], i) => `<button data-mk="combo" data-c="${i}">${n}</button>`).join('')}</div>` + [['in', 'Animate in', MO_IN, 'Delay'], ['out', 'Animate out', MO_OUT, 'Ends early by']].map(([ph, title, acts, dl]) =>
  `<div class="mo-ph" data-ph="${ph}"><div class="srow"><span class="sl"><b>${title}</b></span><select class="seqsel" data-mk="act" style="flex:1;min-width:0" title="What the element does when it ${ph === 'in' ? 'appears' : 'leaves'}">${moOpts(acts)}</select></div>
   <div class="mo-more"><div class="srow"><span class="sl">Duration</span><input type="range" data-mk="dur" min="0.1" max="3" step="0.05" title="How long the move takes"><span class="val" data-mv="dur"></span></div>
   <div class="srow"><span class="sl">Easing</span><div class="seg mini" data-mk="ease" style="flex-wrap:wrap"><button data-e="punch" title="Slams in at full speed and stops hard (like the Punch transitions)">Punch</button><button data-e="glide" title="Comes in fast and glides to a stop">Glide</button><button data-e="smooth" title="Eases in and out">Smooth</button><button data-e="snappy" title="Fast start, soft landing">Snappy</button><button data-e="bounce" title="Overshoots a little and settles">Bounce</button><button data-e="whip" title="Whips in at full speed and brakes hard at the end (velocity)">Whip</button><button data-e="overshoot" title="Flies past where it lands and springs back">Overshoot</button><button data-e="elastic" title="Wobbles a few times before it settles, like a spring">Elastic</button></div></div>
   <div class="srow"><span class="sl">${dl}</span><input type="range" data-mk="delay" min="0" max="5" step="0.05" title="${ph === 'in' ? 'How long to wait before it starts (it stays hidden until then)' : 'Finish this long before the element ends'}"><span class="val" data-mv="delay"></span></div></div></div>`).join('') +
  `<div class="mo-ph" data-ph="loop"><div class="srow"><span class="sl"><b>Loop</b></span><select class="seqsel" data-mk="act" style="flex:1;min-width:0" title="A move that keeps going the whole time it is on screen (stacks with Animate in / out)">${moOpts(MO_LOOP)}</select></div>
   <div class="mo-more"><div class="srow"><span class="sl">Amount</span><input type="range" data-mk="amt" min="0" max="100" step="1" title="How far it moves"><span class="val" data-mv="amt"></span></div>
   <div class="srow"><span class="sl">Speed</span><input type="range" data-mk="spd" min="0.1" max="4" step="0.05" title="Cycles per second (Beat pump: 1 = every beat, 2 = twice a beat)"><span class="val" data-mv="spd"></span></div></div></div>` +
  `<div class="mo-ph" data-ph="cam"><div class="srow"><span class="sl"><b>Camera</b></span><select class="seqsel" data-mk="act" style="flex:1;min-width:0" title="A camera move over the whole shot (it never shows an edge)">${moOpts(MO_CAM)}</select></div>
   <div class="srow"><span class="sl">Amount</span><input type="range" data-mk="amt" min="0" max="100" step="1"><span class="val" data-mv="amt"></span></div>
   <div class="srow"><span class="sl">Feel</span><div class="seg mini" data-mk="ease" style="flex-wrap:wrap"><button data-e="smooth">Smooth</button><button data-e="glide">Glide</button><button data-e="snappy">Snappy</button><button data-e="whip">Whip</button><button data-e="punch">Punch</button></div></div>
   <div class="srow"><span class="sl">On the beat</span><select class="seqsel" data-mk="bt" style="flex:1;min-width:0" title="Zoom punches / shakes on the beats inside the shot, without cutting"><option value="0">Nothing</option><option value="1">Zoom punch</option><option value="2">Shake</option><option value="3">Zoom + shake</option></select></div>
   <div class="srow" data-cam-b><span class="sl">Beat strength</span><input type="range" data-mk="bamt" min="0" max="100" step="1"><span class="val" data-mv="bamt"></span></div>
   <div class="sub" data-mv="ck"></div></div>` +
  `<div class="mo-ph" data-ph="hits"><div class="srow"><span class="sl"><b>Squash hits</b></span><select class="seqsel" data-mk="act" style="flex:1;min-width:0" title="What it does on each hit">${MO_HITS.map(([k, n]) => `<option value="${k}">${n}</option>`).join('')}</select></div>
   <div class="mo-more"><div class="srow"><span class="sl">Strength</span><input type="range" data-mk="amt" min="0" max="100" step="1"><span class="val" data-mv="amt"></span></div>
   <div class="srow" title="0 = one firm hit that settles at once; 100 = a long, wobbly rebound"><span class="sl">Bounciness</span><input type="range" data-mk="bnc" min="0" max="100" step="1"><span class="val" data-mv="bnc"></span></div>
   <div class="row wrap" style="gap:6px"><button class="btn sm" data-mk="hbeat" data-v="1" title="A hit on every beat of the song">On every beat</button><button class="btn sm" data-mk="hbeat" data-v="2" title="A hit on every 2nd beat">Every 2nd beat</button><button class="link" data-mk="hclear">clear</button></div>
   <div class="sub"><span data-mv="hn"></span> Or press play and tap <kbd>B</kbd> where you want them.</div></div></div>` +
  `<div class="srow" title="The point it squashes, scales and turns about. Bottom keeps a character's feet on the floor."><span class="sl">Pivot</span><div class="seg mini" data-mk="pivot"><button data-pv="c">Centre</button><button data-pv="b">Bottom</button></div></div>` +
  `<div class="row" style="gap:14px"><label class="chk" title="Smears the element along its move, like a camera shutter (you see it in the preview and the export)"><input type="checkbox" data-mk="blur"> Motion blur</label><button class="link" data-mk="play">&#9654; Play it</button><button class="link" data-mk="reset">&#8634; no animation</button></div></div>`;
const moBoxHTML = pf => MO_HTML.replace(/\{pf\}/g, pf);
const MO_REG = {};                       // 'tl' | 'cut' | 'ov' | 'go' -> { get(arg), before(), changed(el, arg), play(el, arg, ph) }
let moEdit = false;
function moPaint(pf, mo) {
  const box = document.querySelector(`[data-mo="${pf}"]`); if (!box) return; mo = Object.assign(MO0(), mo || {});
  for (const ph of ['in', 'out']) { const p = Object.assign(MO0()[ph], mo[ph] || {}), el = box.querySelector(`[data-ph="${ph}"]`), set = (k, v) => { const i = el.querySelector(`[data-mk="${k}"]`); if (document.activeElement !== i) i.value = v; };
    set('act', p.act); set('dur', p.dur); set('delay', p.delay);
    el.querySelector('[data-mv="dur"]').textContent = (+p.dur).toFixed(2) + ' s'; el.querySelector('[data-mv="delay"]').textContent = (+p.delay).toFixed(2) + ' s';
    el.querySelectorAll('[data-e]').forEach(b => b.classList.toggle('on', b.dataset.e === p.ease));
    el.querySelector('.mo-more').classList.toggle('hidden', p.act === 'none');
    { const er = el.querySelector('[data-mk="ease"]'); if (er) er.closest('.srow').classList.toggle('hidden', MO_OWN.has(p.act)); } }
  { const el = box.querySelector('[data-ph="loop"]'); if (el) { const p = Object.assign(MO0().loop, mo.loop || {}), set = (k, v) => { const i = el.querySelector(`[data-mk="${k}"]`); if (document.activeElement !== i) i.value = v; };
    set('act', p.act); set('amt', p.amt); set('spd', p.spd);
    el.querySelector('[data-mv="amt"]').textContent = p.amt + '%'; el.querySelector('[data-mv="spd"]').textContent = p.act === 'beat' ? '×' + (+p.spd).toFixed(2) : (+p.spd).toFixed(2) + '/s';
    el.querySelector('.mo-more').classList.toggle('hidden', p.act === 'none'); } }
  box.querySelectorAll('[data-pv]').forEach(b => b.classList.toggle('on', b.dataset.pv === (mo.pivot || 'c')));
  { const el = box.querySelector('[data-ph="cam"]'); if (el) { const c = Object.assign(MO0().cam, mo.cam || {}), set = (k, v) => { const i = el.querySelector(`[data-mk="${k}"]`); if (i && document.activeElement !== i) i.value = v; };
    set('act', c.act); set('amt', c.amt); set('bt', c.bt); set('bamt', c.bamt); el.querySelector('[data-mv="amt"]').textContent = c.amt + '%'; el.querySelector('[data-mv="bamt"]').textContent = c.bamt + '%';
    el.querySelectorAll('[data-e]').forEach(b => b.classList.toggle('on', b.dataset.e === c.ease)); el.querySelector('[data-cam-b]').classList.toggle('hidden', !(c.bt > 0));
    el.querySelector('[data-mv="ck"]').textContent = c.bt > 0 ? (c.k && c.k.length ? `${c.k.length} beat${c.k.length > 1 ? 's' : ''} in this shot.` : 'No beats in this shot (Timeline: add markers with M).') : ''; } }
  { const el = box.querySelector('[data-ph="hits"]'); if (el) { const h = Object.assign({ act: 'none', amt: 60, bnc: 50, k: [] }, mo.hits || {}), set = (k, v) => { const i = el.querySelector(`[data-mk="${k}"]`); if (i && document.activeElement !== i) i.value = v; };
    set('act', h.act); set('amt', h.amt); set('bnc', h.bnc); el.querySelector('[data-mv="amt"]').textContent = h.amt + '%'; el.querySelector('[data-mv="bnc"]').textContent = h.bnc + '%';
    el.querySelector('[data-mv="hn"]').textContent = h.k.length ? `${h.k.length} hit${h.k.length > 1 ? 's' : ''}.` : 'No hits yet.';
    el.querySelector('.mo-more').classList.toggle('hidden', h.act === 'none'); const [bs] = box.dataset.mo.split(':'); el.querySelectorAll('[data-mk="hbeat"]').forEach(b => b.classList.toggle('hidden', !(MO_REG[bs] && MO_REG[bs].beats))); } }
  const bl = box.querySelector('[data-mk="blur"]'); if (bl) bl.checked = mo.blur !== false;
}
function moEvent(ev) {
  const box = ev.target.closest && ev.target.closest('.mo-box'); if (!box) return;
  const [base, arg] = box.dataset.mo.split(':'), reg = MO_REG[base]; if (!reg) return;
  MO_ARM.base = base; MO_ARM.arg = arg;
  const t = ev.target.closest('[data-pv],[data-mk],[data-e]'); if (!t) return;
  if (t.closest('[data-ph="hits"]')) { const el1 = reg.get(arg); if (!el1) return; const k1 = t.dataset.mk;
    if (ev.type === 'click' && (k1 === 'hbeat' || k1 === 'hclear')) { reg.before && reg.before(); if (!el1.mo) el1.mo = MO0(); const h = el1.mo.hits = Object.assign({ act: 'squash', amt: 60, bnc: 50, k: [] }, el1.mo.hits || {});
      if (h.act === 'none') h.act = 'squash';
      if (k1 === 'hclear') h.k = []; else { const B = reg.beats ? reg.beats(el1, arg) : null; if (!B) return; h.k = B.filter((v, i) => i % (+t.dataset.v) === 0); }
      moPaint(box.dataset.mo, el1.mo); reg.changed(el1, arg); if (reg.play && k1 !== 'hclear') reg.play(el1, arg, 'loop'); return; }
    if (ev.type === 'click' || !['act', 'amt', 'bnc'].includes(k1)) return;
    if (!moEdit) { reg.before && reg.before(); moEdit = true; } if (ev.type === 'change') moEdit = false;
    if (!el1.mo) el1.mo = MO0(); el1.mo.hits = Object.assign({ act: 'none', amt: 60, bnc: 50, k: [] }, el1.mo.hits || {}); el1.mo.hits[k1] = k1 === 'act' ? t.value : +t.value;
    moPaint(box.dataset.mo, el1.mo); reg.changed(el1, arg); return; }
  if (t.dataset.pv) { if (ev.type !== 'click') return; const el0 = reg.get(box.dataset.mo.split(':')[1]); if (!el0) return; reg.before && reg.before(); if (!el0.mo) el0.mo = MO0(); el0.mo.pivot = t.dataset.pv;
    moPaint(box.dataset.mo, el0.mo); reg.changed(el0, box.dataset.mo.split(':')[1]); return; }
  const el = reg.get(arg); if (!el) return;
  const phEl = t.closest('[data-ph]'), ph = phEl && phEl.dataset.ph, key = t.dataset.e ? 'ease' : t.dataset.mk;
  if (key === 'blur') { if (ev.type !== 'change') return; reg.before && reg.before(); if (!el.mo) el.mo = MO0(); el.mo.blur = t.checked; moPaint(box.dataset.mo, el.mo); reg.changed(el, arg); return; }
  if (ev.type === 'click') {
    if (key === 'combo') { const C = MO_COMBOS[+t.dataset.c][1]; reg.before && reg.before(); const mo = el.mo || MO0(), keep = (ph) => Object.assign(MO0()[ph], mo[ph] || {});
      el.mo = Object.assign({}, mo, { in: Object.assign(keep('in'), { act: C.in }), out: Object.assign(keep('out'), { act: C.out }),
        loop: C.loop[0] === 'none' ? Object.assign(keep('loop'), { act: 'none' }) : Object.assign(keep('loop'), { act: C.loop[0], amt: C.loop[1], spd: C.loop[2] }) });
      moPaint(box.dataset.mo, el.mo); reg.changed(el, arg); if (reg.play) reg.play(el, arg, 'in'); return; }
    if (key === 'play') { if (reg.play) reg.play(el, arg, 'in'); return; }
    if (key === 'reset') { if (!moOn(el.mo)) return; reg.before && reg.before(); delete el.mo; moPaint(box.dataset.mo, null); reg.changed(el, arg); return; }
    if (!t.dataset.e) return;
    reg.before && reg.before(); if (!el.mo) el.mo = MO0(); el.mo[ph].ease = t.dataset.e;
  } else {
    if (!ph || key === 'ease' || key === 'play' || key === 'reset') return;
    if (!moEdit) { reg.before && reg.before(); moEdit = true; } if (ev.type === 'change') moEdit = false;
    if (!el.mo) el.mo = MO0();
    if (!el.mo[ph]) el.mo[ph] = MO0()[ph];
    el.mo[ph][key] = key === 'act' ? t.value : +t.value;
    if (ph === 'cam' && key === 'bt' && el.mo.cam.bt > 0) { const R_ = MO_REG[box.dataset.mo.split(':')[0]]; el.mo.cam.k = R_ && R_.beats ? R_.beats(el, arg) : []; }
  }
  moPaint(box.dataset.mo, el.mo); reg.changed(el, arg);
  if (ev.type !== 'input' || key === 'act') { if (reg.play && moOn(el.mo)) reg.play(el, arg, ph); }
}
for (const ty of ['input', 'change', 'click']) document.addEventListener(ty, moEvent);
const TF0 = () => ({ zoom: 100, x: 0, y: 0, kb: false, dir: 'in', amt: 20, lock: true, zx: 100, zy: 100, ox: 0, oy: 0 });
/* the thing the Transform panel edits: the cut, or (Triptych / Duo) the selected pane */
const tfTarget = rec => !rec ? null : isTri(rec) ? rec.panes[clamp(S.selPane | 0, 0, rec.panes.length - 1)] : rec;
const tfRec = () => { const rec = tfTarget(recOf(selSec())); if (rec && !rec.tf) rec.tf = TF0(); if (rec && rec.tf.lock == null) Object.assign(rec.tf, { lock: true, zx: rec.tf.zoom, zy: rec.tf.zoom }); return rec; };
const tfZ = tf => tf.lock === false ? [tf.zx || 100, tf.zy || 100] : [tf.zoom, tf.zoom];
const TF_MIN = 20, tfOn = tf => !!tf && (tfZ(tf).some(z => z !== 100) || tf.kb);
function paintTransform(rec, e) {
  const cut = recOf(selSec()), multi = isTri(cut);
  if (multi && rec === cut) { rec = tfTarget(cut); e = rec && S.binById[rec.b]; }
  $('#tf-who').textContent = multi ? '\u00b7 ' + paneNames(cut)[clamp(S.selPane | 0, 0, cut.panes.length - 1)] + ' pane' : '';
  $('#tf-box').classList.toggle('off', multi && !(rec && rec.b));
  if (!rec) return;
  const tf = Object.assign(TF0(), rec.tf || {}), lock = tf.lock !== false;
  $('#tf-lock').checked = lock;
  $('#tf-zoom-row').classList.toggle('hidden', !lock); $('#tf-zx-row').classList.toggle('hidden', lock); $('#tf-zy-row').classList.toggle('hidden', lock);
  for (const [k, u] of [['zoom', '%'], ['zx', '%'], ['zy', '%'], ['x', ''], ['y', ''], ['amt', '%']]) {
    const el = $('#tf-' + k); if (document.activeElement !== el) el.value = tf[k]; $(`#tf-${k}-v`).textContent = tf[k] + u;
  }
  $('#tf-kb').checked = !!tf.kb; $('#tf-x').disabled = $('#tf-y').disabled = !tfOn(tf);
  $('#tf-dir').querySelectorAll('button').forEach(b => { b.classList.toggle('on', b.dataset.d === tf.dir); b.disabled = !tf.kb; });
  $('#tf-amt').disabled = !tf.kb; $('#tf-tag').classList.toggle('hidden', !tfOn(tf));
  if (e && e.kind === 'photo' && !rec.tfSeen) { $('#tf-box').open = true; rec.tfSeen = true; }
  if (multi) paintTriTags(cut);
}
/* the little "zoomed" marker on the pane thumbnails, without rebuilding them mid-drag */
function paintTriTags(rec) {
  const NM = paneNames(rec);
  triEl.querySelectorAll('.pane').forEach(el => { const pp = rec.panes[+el.dataset.k], t = el.querySelector('.ptag');
    if (pp && t) t.innerHTML = NM[+el.dataset.k].toUpperCase() + (pp.mirror ? ' &middot; &#8644;' : '') + (tfOn(pp.tf) ? ' &middot; &#8853;' : ''); });
}
$('#tf-lock').addEventListener('change', ev => {
  const rec = tfRec(), s = selSec(); if (!rec) return; const tf = rec.tf;
  if (ev.target.checked) { tf.lock = true; tf.zoom = Math.max(tf.zx, tf.zy); } else { tf.lock = false; tf.zx = tf.zy = tf.zoom; }
  paintTransform(rec, S.binById[rec.b]); peekCut(s);
});
for (const k of ['zoom', 'zx', 'zy', 'x', 'y', 'amt']) $('#tf-' + k).addEventListener('input', ev => {
  const rec = tfRec(), s = selSec(); if (!rec) return; rec.tf[k] = +ev.target.value; paintTransform(rec, S.binById[rec.b]); paintCutRow(s); peekCut(s);
});
$('#tf-kb').addEventListener('change', ev => { const rec = tfRec(), s = selSec(); if (!rec) return; rec.tf.kb = ev.target.checked; paintTransform(rec, S.binById[rec.b]); if (rec.tf.kb && $('#speed-play').checked) playCut(s); });
$('#tf-dir').onclick = ev => { const b = ev.target.closest('button'), rec = tfRec(); if (!b || !rec) return; rec.tf.dir = b.dataset.d; paintTransform(rec, S.binById[rec.b]); if ($('#speed-play').checked) playCut(selSec()); };
$('#tf-reset').onclick = () => { const rec = tfRec(); if (!rec) return; rec.tf = TF0(); paintTransform(rec, S.binById[rec.b]); paintCutRow(selSec()); peekCut(selSec()); };
$('#sync-cut').addEventListener('change', e => {
  const s = selSec(), rec = spdT(); if (!rec) return;
  rec.sync = e.target.checked; recalcClips(); paintCutCard(); paintCutRow(s);
  if ($('#speed-play').checked) playCut(s);
});
$('#fill').onclick = e => {
  const f = e.target.dataset.f, rec = recOf(selSec()); if (!f || !rec) return;
  rec.fill = f; S.lastFill = f; paintCutCard();
};
$('#btn-clear').onclick = () => { const s = selSec(); if (s) { delete S.cut[s.key]; refreshClipUI(); } };
$('#btn-playcut').onclick = () => { const s = selSec(); if (s) playCut(s); };
$('#cut-prev').onclick = () => stepCut(-1);
$('#cut-next').onclick = () => stepCut(1);
$('#btn-back').onclick = () => setPhase('structure');
$('#cl-macros').addEventListener('click', e => { const p = e.target.closest('.mpill'); if (p) selectClipMacro(+p.dataset.i, true); });

/* whole-section buttons (explicit, never automatic) */
$('#apply-video').onclick = () => {
  const s = selSec(), rec = recOf(s); if (!rec) return;
  for (const x of secsOfMacro(s.mid)) if (x !== s) S.cut[x.key] = { b: rec.b, fill: rec.fill, speed: rec.speed, sync: rec.sync, start: null,
    layout: rec.layout || 'single', panes: rec.panes ? rec.panes.map(pp => ({ ...pp, tf: pp.tf ? { ...pp.tf } : undefined })) : undefined,
    paneSets: rec.paneSets ? Object.fromEntries(Object.entries(rec.paneSets).map(([k, v]) => [k, v.map(pp => ({ ...pp, tf: pp.tf ? { ...pp.tf } : undefined }))])) : undefined,
    triFit: rec.triFit, triW: rec.triW ? rec.triW.slice() : undefined, duoFit: rec.duoFit, duoW: rec.duoW,
    tf: rec.tf ? { ...rec.tf } : undefined, vol: rec.vol, mute: rec.mute };
  rec.start = null; refreshClipUI();
};
$('#apply-speed').onclick = () => {
  const s = selSec(), rec = recOf(s); if (!rec) return;
  for (const x of secsOfMacro(s.mid)) { const r = S.cut[x.key]; if (r) { r.speed = rec.speed; r.sync = rec.sync; } }
  refreshClipUI();
};
$('#clear-section').onclick = () => { const s = selSec(); if (!s) return; for (const x of secsOfMacro(s.mid)) delete S.cut[x.key]; refreshClipUI(); };
$('#sec-base').addEventListener('input', e => {
  const s = selSec(); if (!s) return;
  S.mbase[s.mid] = +e.target.value; $('#sec-base-val').textContent = fmt2(+e.target.value);
  recalcClips(); paintCutCard(); renderCutRows();
});

/* the cut list = navigation; click a row to edit that cut */
clCuts.addEventListener('click', e => { const row = e.target.closest('.crow3'); if (row && !manyClick(row.dataset.key, e)) { manyClear(); selectCutKey(row.dataset.key, true); } });

function selectClipMacro(i, zoom) {
  S.msel = clamp(i, 0, S.macros.length - 1);
  const list = secsOfMacro(S.macros[S.msel].id);
  if (list.length) {
    if (!list.some(s => s.key === S.selCut)) S.selCut = list[0].key;
    if (zoom) { const a = list[0].start, b = list[list.length - 1].end, pad = (b - a) * 0.04; setView(a - pad, b - a + 2 * pad); }
    if (!S.playing) seek(selSec().start);
  }
  renderClipsPanel();
}
function selectCutKey(key, doSeek) {
  const s = S.sections.find(x => x.key === key); if (!s) return;
  if (S.selCut !== key) { const r = recOf(s); S.selPane = isTri(r) ? Math.max(0, r.panes.findIndex(p => !p.b)) : 0; if (isTri(r) && r.panes.every(p => p.b)) S.selPane = mainPane(r); }
  S.selCut = key; S.msel = macroIdx(s.mid);
  if (doSeek) seek(s.start);
  ensureTimeVisible((s.start + s.end) / 2);
  renderActive(); markSelectedRow(true);
}
function stepCut(d) {
  const i = S.sections.findIndex(s => s.key === S.selCut);
  const j = clamp((i < 0 ? 0 : i) + d, 0, S.sections.length - 1);
  if (S.sections[j]) selectCutKey(S.sections[j].key, true);
}
/* several cuts at once: Ctrl + click picks one more, Shift + click everything up to there, Ctrl + A all of them. Paste, Paste Attributes and
   Remove video then work on all of them, as one step of Undo. */
const MANY = new Set();
function manyClear() { if (!MANY.size) return; MANY.clear(); manyPaint(); }
function manyClick(key, e) {
  if (S.phase !== 'clips' || !(e.ctrlKey || e.metaKey || e.shiftKey)) return false; const L = S.sections.map(s => s.key), i = L.indexOf(key); if (i < 0) return false;
  if (!MANY.size && S.selCut) MANY.add(S.selCut);
  if (e.shiftKey) { const a = Math.max(0, L.indexOf(S.selCut)); for (let k = Math.min(a, i); k <= Math.max(a, i); k++) MANY.add(L[k]); }
  else if (MANY.has(key) && key !== S.selCut) MANY.delete(key); else MANY.add(key);
  if (MANY.size < 2) MANY.clear(); manyPaint(); return true;
}
function manyAll() { if (S.phase !== 'clips' || S.sections.length < 2) return false; MANY.clear(); S.sections.forEach(s => MANY.add(s.key)); manyPaint(); return true; }
const manyList = () => S.sections.filter(s => MANY.has(s.key));
function manyPaint() { const b = $('#many-bar'), n = manyList().length; b.classList.toggle('hidden', n < 2); clCuts.querySelectorAll('.crow3').forEach(r => r.classList.toggle('many', MANY.has(r.dataset.key)));
  if (n >= 2) b.innerHTML = `<b>${n} ${T('cuts picked')}</b><button class="btn sm" data-many="like" title="${T('Effects, motion, speed, zoom, cards and overlays of the cut you are editing, for all the picked cuts. Each one keeps its own clip.')}">${T('Make them like this one')}</button><button class="btn sm" data-many="v" title="Ctrl + V">${T('Paste')}</button><button class="btn sm" data-many="del">${T('Remove videos')}</button><button class="link" data-many="x">${T('Clear')}</button>`; }
function manyRun(label, fn) {                        // one change on every picked cut = one step back
  const L = manyList(), keep = S.selCut, t = S.t; pushUndo(); const busy = HIST.busy; HIST.busy = true; let n = 0; try { for (const s of L) if (fn(S.sections.find(x => x.key === s.key) || s) !== false) n++; } finally { HIST.busy = busy; }
  S.selCut = S.sections.some(x => x.key === keep) ? keep : S.selCut; S.t = t; recalcClips(); refreshClipUI(); renderBin(); manyPaint(); histCheck(); autosaveSoon(); toast(label.replace('{n}', n), 'ok'); }
function manyAct(a) {
  const src = selSec(), rec = recOf(src);
  if (a === 'x') return manyClear();
  if (a === 'del') return manyRun(T('Video removed from {n} cuts. Ctrl+Z brings them back.'), s => { if (!recOf(s)) return false; delete S.cut[s.key]; });
  if (a === 'like' || a === 'a') { const txt = a === 'like' ? rec && JSON.stringify(rec) : BSCLIP.cut; if (!txt) { toast(a === 'like' ? 'Give this cut a clip first.' : 'Nothing copied yet: select a cut and press Ctrl+C.', 'bad'); return; }
    return manyRun(T('Done on {n} cuts. Each kept its own clip.'), s => { const own = recOf(s); if (!own || (a === 'like' && s.key === src.key)) return false; const c = JSON.parse(txt); delete c.cgSeen; if (c.fx && c.fx.censor) delete c.fx.censor.track; for (const k of ['b', 'start', 'tri', 'layout', 'panes', 'paneSets', 'duo', 'split']) { if (k in own) c[k] = own[k]; else delete c[k]; } S.cut[s.key] = c; }); }
  if (a === 'v') { if (!BSCLIP.cut) { toast('Nothing copied yet: select a cut and press Ctrl+C.', 'bad'); return; } return manyRun(T('Pasted onto {n} cuts.'), s => { const c = JSON.parse(BSCLIP.cut); c.start = null; delete c.cgSeen; if (c.fx && c.fx.censor) delete c.fx.censor.track; S.cut[s.key] = c; }); }
}
document.addEventListener('click', e => { const b = e.target.closest && e.target.closest('[data-many]'); if (b) manyAct(b.dataset.many); });
/* clicks on the waveforms: select the cut under the mouse */
function selectCutAt(t) {
  const s = S.sections[sectionIndexAt(t)]; if (!s) return;
  S.msel = macroIdx(s.mid); S.selCut = s.key; seek(s.start); renderActive(); markSelectedRow(true);
}

const speedClass = v => v > 16 ? 'v-red' : (v > 4 || v < 0.25) ? 'v-orange' : 'v-ok';
const fmtSpeed = v => (v >= 10 ? v.toFixed(1) : v.toFixed(2)) + 'x';

function rowHTML(s) {
  const r = readyOf(s), rec = recOf(s), e = rec && S.binById[rec.b];
  const th = e && e.thumb ? `<span class="th" style="background-image:url('${e.thumb}')"></span>` : `<span class="th empty">${e ? '…' : 'empty'}</span>`;
  const sp = r ? `<span class="mult ${s.speed === 1 && !s.sync ? 'off' : speedClass(s.speed)}">${fmtSpeed(s.speed)}${s.sync ? ' sync' : ''}</span>` : '';
  return `<div class="crow3" data-key="${s.key}"><span class="n">Cut ${s.cutNo}</span>${th}` +
    `<span class="nm2">${e ? esc(e.name) : S.scaffold ? `<i class="ph">Drop video here (${((s.f1 - s.f0) / FPS).toFixed(1)}s)</i>` : '<i>no video</i>'}<br><span class="t">${fmt2(s.start)} · ${((s.f1 - s.f0) / FPS).toFixed(2)}s</span></span>` +
    `${cutFxOn(rec) ? `<span class="tag">&#10024; ${Object.keys(cutFxOn(rec)).length}</span>` : ''}${rec && rec.ovs && rec.ovs.length ? `<span class="tag">&#10697; ${rec.ovs.length}</span>` : ''}${isTri(rec) ? `<span class="tag tri">${rec.layout === 'split' ? '&#11026;' : rec.layout === 'duo' ? '&#9707;' : '&#9637;'} ${recLids(rec).length}/${rec.panes.length}</span>` : ''}${rec && !isTri(rec) && rec.mute ? '<span class="tag mute">&#128263; muted</span>' : rec && !isTri(rec) && rec.vol != null && rec.vol !== 100 ? `<span class="tag">&#128266; ${rec.vol}%</span>` : ''}${s.override ? '<span class="tag custom">custom start</span>' : ''}${sp}</div>`;
}
function paintCutRow(s) {
  const row = s && clCuts.querySelector(`.crow3[data-key="${CSS.escape(s.key)}"]`);
  if (row) { row.outerHTML = rowHTML(s); markSelectedRow(); }
}
function renderCutRows() {
  const m = S.macros[S.msel]; if (!m) return;
  const list = secsOfMacro(m.id);
  clCuts.innerHTML = list.map(rowHTML).join('');
  const filled = list.filter(s => readyOf(s)).length;
  $('#cl-cutcount').textContent = `${filled} / ${list.length} have a video`;
  markSelectedRow();
}
function markSelectedRow(scroll) {
  const ps = S.sections[sectionIndexAt(S.t)], playKey = ps && ps.key;
  for (const row of clCuts.children) {
    row.classList.toggle('sel', row.dataset.key === S.selCut); row.classList.toggle('many', MANY.has(row.dataset.key));
    row.classList.toggle('play', S.playing && row.dataset.key === playKey);
    if (scroll && row.dataset.key === S.selCut) {           // scroll only inside the list...
      const top = row.offsetTop - clCuts.offsetTop, bot = top + row.offsetHeight;
      if (top < clCuts.scrollTop) clCuts.scrollTop = top;
      else if (bot > clCuts.scrollTop + clCuts.clientHeight) clCuts.scrollTop = bot - clCuts.clientHeight;
    }
  }
  if (scroll) {                                               // ...and keep the "Selected cut" card in view
    const sc = $('#cl-scroll'), card = $('#cl-card');
    if (card.offsetTop - sc.offsetTop < sc.scrollTop) sc.scrollTop = card.offsetTop - sc.offsetTop - 8;
  }
}

/* the selected-cut card */
function paintCutCard() {
  const s = selSec(); if (!s) return;
  const mi = macroIdx(s.mid), m = S.macros[mi], rec = recOf(s), e = rec && S.binById[rec.b], ok = !!readyOf(s), tri = isTri(rec);
  const len = (s.f1 - s.f0) / FPS, onScreen = s.L / FPS;
  $('#cl-sw').style.background = m.color;
  $('#cl-name').textContent = `Cut ${s.cutNo} of ${s.cutsInMacro} · ${macroName(mi)}`;
  $('#cl-time').textContent = `${fmt2(s.start)} – ${fmt2(s.end)} · ${len.toFixed(2)}s`;
  $('#cl-extra').innerHTML = s.beatsK.length ? `${s.beatsK.length} pulse${s.beatsK.length > 1 ? 's' : ''}` : '';
  $('#drop-title').textContent = S.scaffold ? `Drop video here (${((s.f1 - s.f0) / FPS).toFixed(1)}s)` : `Drop a video for cut ${s.cutNo}`;
  paintTri(s, rec);
  $('#drop-empty').classList.toggle('hidden', !!(rec && rec.b));
  const busy = e && (e.status === 'uploading' || e.status === 'processing');
  $('#drop-busy').classList.toggle('hidden', !busy);
  if (busy) $('#drop-busy span').textContent = e.status === 'uploading' ? `Uploading ${e.pct || 0}%` : 'Converting for preview…';
  $('#drop-err').classList.toggle('hidden', !(e && e.status === 'error'));
  if (e && e.status === 'error') $('#drop-err').textContent = e.error || 'Upload failed';
  $('#drop-name').classList.toggle('hidden', !ok || tri);
  $('#ctl').classList.toggle('off', !ok);
  ivid.classList.toggle('hidden', !ok || tri);
  $('#cut-prev').disabled = S.sections[0] === s; $('#cut-next').disabled = S.sections[S.sections.length - 1] === s;
  $('#apply-video').disabled = $('#apply-speed').disabled = !(rec && (rec.b || tri));
  if (!ok) { ivid.pause(); ivid.dataset.src = ''; return; }
  paintAudio(rec, e, tri);
  const V = spdView(s, rec), D = (V.e && V.e.dur) || e.dur, used = onScreen * V.speed;
  $('#drop-name').textContent = `${e.name} · ${D.toFixed(1)}s`;
  const startMax = Math.max(0.01, D - 0.05);
  const cs = $('#cut-start'); cs.max = startMax.toFixed(2); if (!insScrub) cs.value = s.clipStart;
  $('#cut-start-val').textContent = fmt2(s.clipStart);
  $('#cut-start-note').innerHTML = s.override ? '<span class="tagc">custom start</span>' : 'auto (spread through the clip)';
  $('#cut-start-auto').classList.toggle('hidden', !s.override);
  const lock = V.sync || !!V.curve;                              // the speed comes from Sync / the graph
  const sp = $('#speed'); if (document.activeElement !== sp) sp.value = Math.log2(clamp(V.speed, SPEED_MIN, SPEED_MAX));
  sp.disabled = lock;
  $('#speed-presets').querySelectorAll('button').forEach(b => { b.disabled = lock; b.classList.toggle('on', !lock && Math.abs(+b.dataset.v - V.speed) < 1e-6); });
  $('#speed-val').className = 'mult big ' + (V.speed === 1 && !lock ? 'off' : speedClass(V.speed));
  $('#speed-val').textContent = V.curve ? 'graph' : fmtSpeed(V.speed) + (V.sync ? ' (synced)' : '');
  velPaint(); paintGraph(); paintTransform(rec, e); paintOverlays(rec); paintFx(rec); paintCard(rec); paintCo(rec);
  $('#fx-list .fxi[data-fx="bgr"]').classList.toggle('hidden', tri); if (!tri) bgrPaint('bs', rec.bgr || BGR0(), e);
  $('#sync-cut').checked = V.sync;
  const endT = V.clipStart + used;
  let note = V.curve ? '' : `Plays ${used.toFixed(2)}s of the clip (${fmt2(V.clipStart)} → ${fmt2(Math.min(endT, D))}) in this ${onScreen.toFixed(2)}s cut.`;
  if (V.sync) note = `Synced: the rest of the clip (${(D - V.clipStart).toFixed(2)}s) fills the cut exactly.` + (V.speed > 16 ? ' Too fast for the preview — the render is still exact.' : '');
  else if (endT > D + 0.01) note += ` That runs ${(endT - D).toFixed(2)}s past the end of the clip, so it loops back to the start.`;
  $('#speed-note').textContent = note;
  $('#fill').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.f === (rec.fill || 'crop')));
  ivid.className = 'f-' + (rec.fill || 'crop') + (tri ? ' hidden' : '');
  if (tri) { ivid.pause(); return; }
  if (ivid.dataset.src !== e.url) { ivid.dataset.src = e.url; ivid.src = e.url; }
}

function paintAudio(rec, e, tri) {
  const box = $('#audiobox'), vol = rec.vol == null ? 100 : rec.vol;
  const tag = tri ? 'per pane' : e.audio === false ? 'no sound' : rec.mute ? 'muted' : vol !== 100 ? vol + '%' : '';
  $('#aud-tag').textContent = tag; $('#aud-tag').classList.toggle('hidden', !tag);
  $('#aud-row').classList.toggle('hidden', tri || e.audio === false);
  box.classList.toggle('muted', !!rec.mute);
  $('#aud-note').textContent = tri ? 'set per pane, under each pane above' : e.audio === false ? 'this video has no sound' : rec.mute ? 'muted' : '';
  $('#aud-mute').checked = !!rec.mute; $('#aud-vol').disabled = !!rec.mute;
  if (document.activeElement !== $('#aud-vol')) $('#aud-vol').value = vol;
  $('#aud-vol-v').textContent = vol + '%';
}
function renderClipsPanel() {
  if (S.phase !== 'clips' || !S.an) return;
  recalcClips();
  const used = usedMacros(), filledCuts = S.sections.filter(s => readyOf(s)).length;
  $('#cl-summary').textContent = `${filledCuts} / ${S.sections.length} cuts have a video`;
  $('#cl-macros').innerHTML = used.map(i => {
    const m = S.macros[i], list = secsOfMacro(m.id), f = list.filter(s => readyOf(s)).length;
    const first = list.map(recOf).find(r => r && S.binById[r.b] && S.binById[r.b].thumb);
    const thumb = first ? `<span class="th" style="background-image:url('${S.binById[first.b].thumb}')"></span>` : '<span class="th empty">no video</span>';
    return `<div class="mpill${i === S.msel ? ' sel' : ''}" data-i="${i}"><span class="sw" style="background:${m.color}"></span>` +
      `<span class="nm">${esc(macroName(i))}</span>${thumb}<span class="tm">${f}/${list.length} cuts</span></div>`;
  }).join('');
  if (!used.includes(S.msel) && used.length) S.msel = used[0];
  const m = S.macros[S.msel]; if (!m) return;
  const list = secsOfMacro(m.id);
  if (!list.some(s => s.key === S.selCut) && list.length) S.selCut = list[0].key;
  $('#cl-secname').textContent = macroName(S.msel) + ` (${list.length} cuts)`;
  const sb = $('#sec-base'), sbase = S.mbase[m.id] || 0;
  const durs = list.map(s => { const r = recOf(s), e = r && S.binById[r.b]; return e && e.dur ? e.dur : 0; });
  sb.max = Math.max(0.01, Math.max(0, ...durs) - 0.1).toFixed(2); sb.value = sbase; $('#sec-base-val').textContent = fmt2(sbase);
  paintCutCard();
  renderCutRows();
  renderBin();
}
/* the drop-zone video loops the selected cut's window at its speed */
function loopInspector() {
  if (S.phase !== 'clips' || insScrub) return;
  const s = selSec(), r = s && readyOf(s);
  if (r && r.tri) { if (!ivid.paused) ivid.pause(); return; }
  if (!r || ivid.readyState < 1 || ivid.dataset.src !== r.e.url) return;
  if (S.playing) { if (!ivid.paused) ivid.pause(); return; }
  const sp = r.c.speed || 1, rate = clamp(sp, 0.0625, 16);
  if (Math.abs(ivid.playbackRate - rate) > 1e-3) ivid.playbackRate = rate;
  const st = r.c.start, end = Math.min(st + Math.max(0.3, s.L / FPS * sp), r.e.dur - 0.05);
  if (ivid.currentTime >= end || ivid.currentTime < st - 0.1 || ivid.ended) {
    ivid.currentTime = st; if (ivid.paused) ivid.play().catch(() => {});
  } else if (ivid.paused && !ivid.seeking) ivid.play().catch(() => {});
}
function refreshClipUI() { renderActive(); updateRenderBtn(); if (S.phase === 'polish') renderPolishPanel(); }
function updateRenderBtn() {
  const btn = $('#btn-render');
  $('#g-totl').classList.toggle('hidden', document.body.classList.contains('alt') || !S.an || !S.sections.length);
  if (document.body.classList.contains('tl')) { btn.disabled = false; btn.title = 'Export the timeline'; return; }
  if (!S.an || !S.sections.length || S.phase === 'structure') { btn.disabled = true; btn.title = 'Finish the structure and add clips first'; return; }
  const missing = S.sections.filter(s => !readyOf(s)).length;
  btn.disabled = missing > 0;
  btn.title = missing ? `${missing} cut${missing > 1 ? 's' : ''} still need a video` : '';
}

