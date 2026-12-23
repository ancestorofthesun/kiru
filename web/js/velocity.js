/* ---- Velocity: the footage races between beats and slams into slow motion on the hit, locked to the song's beats.
   It is written as the cut's speed graph (a point on every frame), so the preview, the export and Send to Timeline all
   follow it; the slow stretches get optical-flow frames in the export. Hold V = slow motion where you hold it. */
const VEL_STYLES = [['off', 'Off', 'No velocity'], ['slam', 'Slam', 'Slow on the hit, then races into the next beat (the classic velocity edit)'],
  ['stop', 'Hit stop', 'Hangs on the hit almost frozen, then catches up fast'], ['rush', 'Rush in', 'Fast on the hit, slows into the next beat'],
  ['wave', 'Wave', 'Slow on every beat, fast in between: a smooth pulse']];
const VEL_SHAPE = { slam: q => q * q, stop: q => q < 0.35 ? 0 : Math.pow((q - 0.35) / 0.65, 1.4), rush: q => (1 - q) * (1 - q), wave: q => Math.pow(Math.sin(Math.PI * q), 2) };
const VEL0 = () => ({ style: 'off', depth: 0.4, every: 1, hold: 0.25, nudge: 0 });
const velOf = rec => { const g = S.vel || VEL0(), o = rec && rec.vel; return o ? { ...g, ...o } : g; };       // a cut's own Velocity overrides the edit's
const HOLD_EASE = 0.14;                                  // seconds a Hold V eases in and out
function holdFactor(t) {                                 // the Hold V slow-down on song time t (1 = none)
  let lf = 0;
  for (const h of S.vholds || []) { const a = h.t0, b = h.t1; if (t < a - HOLD_EASE || t > b + HOLD_EASE) continue;
    const w = t < a ? 1 - (a - t) / HOLD_EASE : t > b ? 1 - (t - b) / HOLD_EASE : 1, e = w * w * (3 - 2 * w); lf = Math.min(lf, Math.log2(h.v) * e); }
  return Math.pow(2, lf);
}
function velCurve(s, rec, base) {                        // -> a speed graph for this cut (or null): Velocity and / or Hold V
  const V = velOf(rec), L = Math.round(s.L), man = rec.curve && rec.curve.on, sh = !man && V.style !== 'off' && VEL_SHAPE[V.style];
  const k0 = Math.max(0, s.f0 - s.clipF0), k1 = Math.min(L, s.f1 - s.clipF0);          // the cut itself, without the halves of its transitions: those play at the clip's own speed
  const tAt = k => S.a + (s.clipF0 + k + 0.5) / FPS, hasHold = (S.vholds || []).some(h => h.t1 + HOLD_EASE > tAt(k0) && h.t0 - HOLD_EASE < tAt(k1 - 1));
  if ((!sh && !hasHold) || L < 2 || k1 - k0 < 3) return null;
  const v = new Array(L).fill(base);
  if (sh) velValues(v, velBeats(s, V, k0, k1), sh, V.depth, base, clamp(V.nudge | 0, -6, 6));
  else if (man) for (let k = 0; k < L; k++) v[k] = curveSpeed(rec.curve, (k + 0.5) / L);
  if (hasHold) for (let k = k0; k < k1; k++) v[k] = clamp(v[k] * holdFactor(tAt(k)), 0.1, 10);
  return velNodes(v);
}
function velBeats(s, V, k0, k1) {                        // the moments that get slow: the cut, and the beats inside it (frames of the clip)
  const P = [k0], bt = (S.an && S.an.beats) || [], ev = V.every == null ? 1 : V.every | 0;
  if (ev > 0) bt.forEach((b, i) => { if (i % ev) return; const k = (b[0] - S.a) * FPS - s.clipF0; if (k > k0 + 3 && k < k1 - 3) P.push(k); });
  P.push(k1); return P;
}
function velValues(v, P, sh, depth, base, nudge) {      // fill the cut's frames: the shape between the hits in P; it uses the same footage as the plain speed would
  const a = P[0], z = P[P.length - 1], A = 1 + depth * 4;       // fastest : slowest = 2^A (2x .. 32x)
  let sum = 0, n = 0;
  for (let k = Math.round(a); k < z; k++) { const x = k + 0.5 - (nudge || 0);
    let q; if (x < a) q = 0.985; else if (x >= z) q = 0; else { let i = 0; while (i < P.length - 2 && x >= P[i + 1]) i++; q = clamp((x - P[i]) / Math.max(1, P[i + 1] - P[i]), 0, 1); }
    v[k] = Math.pow(2, A * (sh(q) - 1)); sum += v[k]; n++; }
  const c = base * n / Math.max(1e-6, sum);
  for (let k = Math.round(a); k < z; k++) v[k] = clamp(v[k] * c, 0.1, 10);
  return v;
}
function velNodes(v) {                                   // per-frame speeds -> speed graph keyframes (one per frame, or every few)
  const L = v.length, step = Math.max(1, Math.ceil(L / 150)), U = [0], VV = [v[0]];
  for (let k = 0; k < L; k += step) { U.push((k + 0.5) / L); VV.push(v[k]); }
  U.push(1); VV.push(v[L - 1]);
  return { v: VV.map(x => Math.round(x * 1000) / 1000), u: U, ease: false, vel: true };
}
/* what the slow parts are made of: real frames / new frames (optical flow) / mixed frames */
const slowQ = () => S.smoothSlow === false ? 'step' : S.slowMode === 'blend' ? 'blend' : 'flow';
const SLOWQ_NOTE = { step: 'Only frames that are really in your clip. Always clean, a little choppier. Best for anime.', flow: 'Kiru draws the frames in between, so it glides. Where the motion is too wild to do that cleanly, it keeps the real frame.', blend: 'Soft and dreamy: you see a bit of both frames.' };
function slowQPaint() { const q = slowQ(); $('#slow-q').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === q)); $('#slow-qnote').textContent = SLOWQ_NOTE[q];
  $('#smooth-slow').checked = S.smoothSlow !== false; $('#slow-mode').value = S.slowMode || 'flow'; }
$('#slow-q').onclick = e => { const b = e.target.closest('button'); if (!b) return; pushUndo(); S.smoothSlow = b.dataset.v !== 'step'; if (b.dataset.v !== 'step') S.slowMode = b.dataset.v; recalcClips(); slowQPaint(); };
/* ---------- Velocity panel */
$('#vel-style').innerHTML = VEL_STYLES.map(([k, n, d]) => `<button data-v="${k}" title="${d}">${n}</button>`).join('');
const velTgt = () => { const s = selSec(), rec = s && recOf(s); return { s, rec, own: !!(rec && rec.vel) }; };
function velSet(patch, scope) {
  const { s, rec, own } = velTgt(); if (!rec) return; pushUndo();
  if ((scope || (own ? 'cut' : 'all')) === 'cut') rec.vel = { ...(rec.vel || {}), ...patch }; else { S.vel = { ...(S.vel || VEL0()), ...patch }; }
  recalcClips(); paintCutCard(); paintCutRow(s); renderVelPanel(); if ($('#speed-play').checked || S.phase === 'velocity') playCut(s); else peekCut(s);
}

/* Camera velocity: fast - slow - fast camera move on every cut (whole edit or this cut), with motion blur; a flash on the cuts */
const VCAM0 = () => ({ style: 'off', amt: 60, flow: 80, blur: true });
const vcamOf = rec => Object.assign(VCAM0(), (S.vel || {}).cam || {}, (rec && rec.vel && rec.vel.cam) || {});
function vcamMo(s, rc) {                 // the cut's Animation with the camera velocity added (null = nothing moves)
  const v = vcamOf(rc), base = rc && moOn(rc.mo) ? rc.mo : null;
  if (v.style === 'off' || (base && camOn(base.cam))) return base;            // a cut's own Camera wins
  const i = S.sections.indexOf(s), st = v.style === 'alt' ? ['in', 'out', 'panl', 'in', 'panr', 'out'][((i % 6) + 6) % 6] : v.style === 'pan' ? (i % 2 ? 'panr' : 'panl') : v.style;
  const cam = { act: 'vel', amt: v.amt, ease: 'smooth', bt: 0, bamt: 0, k: [], vs: st, flow: v.flow };
  const key = JSON.stringify([cam, v.blur, base]); rc = rc || s; rc._vcam = rc._vcam && rc._vcam.key === key ? rc._vcam : { key, mo: Object.assign(MO0(), base || {}, { cam, blur: v.blur !== false || !!(base && base.blur) }) };
  return rc._vcam.mo;
}
function vcamPaint() {
  const { rec } = velTgt(), v = vcamOf(rec), g = (S.vel || {}).cam || {};
  $('#vcam-style').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === v.style));
  $('#vcam-blur').checked = v.blur !== false; $('#vcam-flash').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === (g.flash || 'none')));
  for (const k of ['amt', 'flow']) { const el = $('#vcam-' + k); if (document.activeElement !== el) el.value = v[k]; $('#vcam-' + k + '-v').textContent = v[k] + '%'; }
  $('#vcam-tag').classList.toggle('hidden', v.style === 'off' && !(g.flash && g.flash !== 'none'));
}
function vcamSet(patch, all) { const { rec } = velTgt(); velSet({ cam: Object.assign({}, all ? ((S.vel || {}).cam || {}) : vcamOf(rec), patch) }, all ? 'all' : undefined); vcamPaint(); }
$('#vcam-style').onclick = e => { const b = e.target.closest('button'); if (b) vcamSet({ style: b.dataset.v }); };
$('#vcam-blur').addEventListener('change', e => vcamSet({ blur: e.target.checked }));
$('#vcam-flash').onclick = e => { const b = e.target.closest('button'); if (b) vcamSet({ flash: b.dataset.v }, true); };
for (const k of ['amt', 'flow']) $('#vcam-' + k).addEventListener('change', e => vcamSet({ [k]: +e.target.value }));
for (const k of ['amt', 'flow']) $('#vcam-' + k).addEventListener('input', e => { $('#vcam-' + k + '-v').textContent = e.target.value + '%'; });
/* the flash on the cuts (preview; the render draws the same boxes) */
var VCAM_FLASH = [[0, 0.9], [1, 0.55], [2, 0.25]];
function drawCutFlash(g) {
  const fl = ((S.vel || {}).cam || {}).flash; if (!fl || fl === 'none') return;
  for (const s of S.sections) { const d = g - s.f0; if (s.f0 > 0 && d >= 0 && d < VCAM_FLASH.length) { sctx.save(); sctx.setTransform(1, 0, 0, 1, 0, 0); sctx.globalAlpha = 1;
    sctx.fillStyle = fl === 'black' ? `rgba(0,0,0,${VCAM_FLASH[d][1]})` : `rgba(255,255,255,${VCAM_FLASH[d][1]})`; sctx.fillRect(0, 0, W, H); sctx.restore(); return; } }
}
$('#vel-style').onclick = e => { const b = e.target.closest('button'); if (b) velSet({ style: b.dataset.v }); };
$('#vel-every').onclick = e => { const b = e.target.closest('button'); if (b) velSet({ every: +b.dataset.v }); };
$('#vel-depth').addEventListener('change', e => velSet({ depth: +e.target.value }));
$('#vel-depth').addEventListener('input', e => { $('#vel-depth-v').textContent = Math.round(+e.target.value * 100) + '%'; });
$('#vel-hold').addEventListener('change', e => { pushUndo(); S.vel = { ...(S.vel || VEL0()), hold: +e.target.value }; velPaint(); });
$('#vel-hold').addEventListener('input', e => { $('#vel-hold-v').textContent = (+e.target.value).toFixed(2) + 'x'; });
$('#vel-scope').onclick = e => { const b = e.target.closest('button'), { s, rec } = velTgt(); if (!b || !rec) return; pushUndo();
  if (b.dataset.sc === 'cut') rec.vel = rec.vel || { ...velOf(rec) }; else delete rec.vel; recalcClips(); paintCutCard(); paintCutRow(s); renderVelPanel(); };
/* everything off at once (Ctrl+Z brings it back) */
$('#vel-clear').onclick = () => { pushUndo(); S.vel = null; S.vholds = []; for (const k in S.cut) if (S.cut[k] && S.cut[k].vel) delete S.cut[k].vel; recalcClips(); paintCutCard(); renderVelPanel(); toast('All velocity is off: every clip plays at its own speed again.', 'ok'); };
$('#vel-holds').onclick = e => { const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.go != null) { const h = S.vholds[+b.dataset.go]; if (h) playRange(Math.max(S.a, h.t0 - 0.6), Math.min(S.b, h.t1 + 0.6)); return; }
  if (b.dataset.rm == null) return; pushUndo(); if (b.dataset.rm === 'all') S.vholds = []; else S.vholds.splice(+b.dataset.rm, 1); recalcClips(); paintCutCard(); renderVelPanel(); };
const VHOLD = { on: false, snap: true };
try { VHOLD.on = localStorage.getItem('kiru.holdV') === '1'; VHOLD.snap = localStorage.getItem('kiru.holdSnap') !== '0'; } catch (e) {}
$('#vh-on').addEventListener('change', e => { VHOLD.on = e.target.checked; try { localStorage.setItem('kiru.holdV', VHOLD.on ? '1' : '0'); } catch (x) {} velPaint(); });
$('#vh-snap').addEventListener('change', e => { VHOLD.snap = e.target.checked; try { localStorage.setItem('kiru.holdSnap', VHOLD.snap ? '1' : '0'); } catch (x) {} });
$('#vel-nudge').addEventListener('input', e => { $('#vel-nudge-v').textContent = velNudgeTxt(+e.target.value); });
$('#vel-nudge').addEventListener('change', e => velSet({ nudge: +e.target.value }));
const velNudgeTxt = n => n === 0 ? T('on the beat') : (n > 0 ? '+' : '\u2212') + Math.abs(n) + ' ' + T('frames');
const velAny = () => (S.vel && ((S.vel.style && S.vel.style !== 'off') || (S.vel.cam && ((S.vel.cam.style || 'off') !== 'off' || (S.vel.cam.flash || 'none') !== 'none')))) || (S.vholds || []).length > 0 || S.sections.some(x => { const r = recOf(x); return r && r.vel && ((r.vel.style || 'off') !== 'off' || ((r.vel.cam || {}).style || 'off') !== 'off'); });
/* the speed of the selected cut over the song's beats */
function velGraph() {
  const cv = $('#vel-graph'), s = selSec(); if (!cv || S.phase !== 'velocity' || !cv.clientWidth) return;
  const x = cv.getContext('2d'), dpr = Math.min(2, devicePixelRatio || 1), w = cv.clientWidth, h = cv.clientHeight; if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
  x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, w, h); if (!s) return;
  const L = Math.max(1, Math.round(s.L)), X = k => 42 + k / L * (w - 50), LO = Math.log2(0.1), HI = Math.log2(10), Y = v => 8 + (HI - Math.log2(clamp(v, 0.1, 10))) / (HI - LO) * (h - 16);
  x.font = '11px ui-monospace, Consolas, monospace'; x.textAlign = 'right'; x.textBaseline = 'middle';
  for (const g of [0.25, 1, 4]) { x.strokeStyle = g === 1 ? 'rgba(160,165,180,.55)' : 'rgba(160,165,180,.18)'; x.beginPath(); x.moveTo(42, Y(g)); x.lineTo(w - 8, Y(g)); x.stroke(); x.fillStyle = 'rgba(160,165,180,.9)'; x.fillText(g + 'x', 34, Y(g)); }
  const k0 = s.f0 - s.clipF0, k1 = s.f1 - s.clipF0;
  x.fillStyle = 'rgba(160,165,180,.10)'; if (k0 > 0) x.fillRect(X(0), 4, X(k0) - X(0), h - 8); if (k1 < L) x.fillRect(X(k1), 4, X(L) - X(k1), h - 8);      // (its transitions)
  const bt = (S.an && S.an.beats) || []; for (const b of bt) { const k = (b[0] - S.a) * FPS - s.clipF0; if (k < 0 || k > L) continue; x.fillStyle = b[2] ? 'rgba(255,209,102,.95)' : 'rgba(255,209,102,.5)'; x.fillRect(X(k) - 0.75, 4, b[2] ? 2 : 1.5, h - 8); }
  const at = k => s.curve && s.ctab ? s.ctab.r[clamp(Math.floor(k), 0, s.ctab.r.length - 1)] : s.speed || 1;
  x.strokeStyle = ACC; x.lineWidth = 2.5; x.lineJoin = 'round'; x.beginPath(); for (let k = 0; k < L; k++) { const px = X(k + 0.5), py = Y(at(k)); k ? x.lineTo(px, py) : x.moveTo(px, py); } x.stroke(); x.lineWidth = 1;
  const kp = (S.t - S.a) * FPS - s.clipF0; if (kp >= 0 && kp <= L) { x.fillStyle = '#ff4d6d'; x.fillRect(X(kp) - 0.75, 0, 1.5, h); }
}
function renderVelPanel() {
  if (S.phase !== 'velocity') return; const s = selSec();
  $('#vel-who').textContent = s ? `cut ${S.sections.indexOf(s) + 1} of ${S.sections.length} selected` : '';
  const own = S.sections.filter(x => { const r = recOf(x); return r && r.vel; }).length, nh = (S.vholds || []).length, any = velAny();
  $('#vel-summary').textContent = any ? '' : 'off'; $('#vel-offbar').classList.toggle('on', any); $('#vel-clear').disabled = !any;
  $('#vel-offtxt').textContent = !any ? 'No velocity in this edit.' : [(S.vel && S.vel.style && S.vel.style !== 'off') ? (VEL_STYLES.find(x => x[0] === S.vel.style) || ['', 'on'])[1] + ' on the whole edit' : '',
    own ? `${own} cut${own > 1 ? 's' : ''} with their own` : '', nh ? `${nh} slow-down${nh > 1 ? 's' : ''} by hand` : '', vcamOf(null).style !== 'off' ? 'camera velocity' : ''].filter(Boolean).join(', ') || 'Velocity is on.';
  velPaint(); vcamPaint(); slowQPaint(); velGraph();
}
function velPaint() {
  const { s, rec, own } = velTgt(), V = velOf(rec), man = rec && rec.curve && rec.curve.on, off = V.style === 'off';
  $('#vel-scope').querySelectorAll('button').forEach(b => b.classList.toggle('on', (b.dataset.sc === 'cut') === own));
  $('#vel-style').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === V.style));
  $('#vel-every').querySelectorAll('button').forEach(b => b.classList.toggle('on', +b.dataset.v === (V.every == null ? 1 : V.every)));
  const dp = $('#vel-depth'); if (document.activeElement !== dp) dp.value = V.depth; $('#vel-depth-v').textContent = Math.round(V.depth * 100) + '%';
  const nd = $('#vel-nudge'); if (document.activeElement !== nd) nd.value = V.nudge || 0; $('#vel-nudge-v').textContent = velNudgeTxt(V.nudge || 0);
  const hd = $('#vel-hold'), hv = (S.vel || VEL0()).hold || 0.25; if (document.activeElement !== hd) hd.value = hv; $('#vel-hold-v').textContent = hv.toFixed(2) + 'x';
  $('#vel-tune').classList.toggle('hidden', off || man); $('#vel-tag').classList.toggle('hidden', off);
  $('#vh-on').checked = VHOLD.on; $('#vh-snap').checked = VHOLD.snap; $('#vh-box').classList.toggle('hidden', !VHOLD.on);
  const H = S.vholds || []; $('#vel-holds').innerHTML = H.map((h, i) => `<span class="vh-it"><button data-go="${i}" title="${esc(T('Play it'))}">${fmt2(h.t0 - S.a)} \u2013 ${fmt2(h.t1 - S.a)} s</button><button data-rm="${i}" title="${esc(T('Remove'))}" aria-label="${esc(T('Remove'))}">&#10005;</button></span>`).join('') + (H.length > 1 ? `<button class="btn sm" data-rm="all">${esc(T('Remove all'))}</button>` : '');
  let lo = 0, hi = 0; if (s && s.ctab && !off) { const r = s.ctab.r.slice(Math.max(0, s.f0 - s.clipF0), s.f1 - s.clipF0); lo = Math.min(...r); hi = Math.max(...r); }
  $('#vel-note').textContent = man ? 'This cut has its own Speed graph switched on, so Velocity leaves it alone (switch the graph off to use Velocity here).'
    : off ? 'Pick a style. "Whole edit" puts it on every cut; "This cut" only here.' : lo ? `${lo.toFixed(2)}x \u2013 ${hi.toFixed(1)}x` : 'Put a clip on this cut to see it.';
}
/* ---------- Squash hits: tap B while it plays -> a hit on the Animation box you last touched */
addEventListener('keydown', e => {
  if ((e.key !== 'b' && e.key !== 'B') || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
  if (['img', 'voice', 'mstudio'].some(c => document.body.classList.contains(c))) return;
  if (isTyping(e.target)) return;
  const reg = MO_ARM.base && MO_REG[MO_ARM.base]; if (!reg || !reg.local) { toast('Open an <b>Animation</b> box first (pick a Squash hit style), then press play and tap <b>B</b>.', 'bad'); return; }
  const el = reg.get(MO_ARM.arg), k = el && reg.local(el, MO_ARM.arg); if (k == null || k < 0) { toast('The playhead is not on this element right now.', 'bad'); return; }
  e.preventDefault(); reg.before && reg.before(); if (!el.mo) el.mo = MO0(); const h = el.mo.hits = Object.assign({ act: 'squash', amt: 60, bnc: 50, k: [] }, el.mo.hits || {});
  if (h.act === 'none') h.act = 'squash'; h.k = [...new Set([...h.k, Math.round(k)])].sort((a, b) => a - b);
  document.querySelectorAll(`[data-mo="${MO_ARM.base}${MO_ARM.arg != null && MO_ARM.arg !== '' && MO_ARM.arg !== 'undefined' ? ':' + MO_ARM.arg : ''}"]`).forEach(b => moPaint(b.dataset.mo, el.mo)); reg.changed(el, MO_ARM.arg);
}, true);
/* ---------- Hold V: slow motion where you hold it, live */
const HOLDV = { i: -1 };
addEventListener('keydown', e => {
  if (e.key !== 'v' && e.key !== 'V' || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
  if (['tl', 'img', 'voice', 'mstudio'].some(c => document.body.classList.contains(c))) return;       // Beat Sync only (the Timeline has its own: Velocity in the clip's speed)
  if (isTyping(e.target)) return;
  if (['pup', 'ani'].some(c => document.body.classList.contains(c))) return;
  if (!VHOLD.on) { if (S.phase === 'velocity') toast('Switch on <b>Slow it by hand</b> first, then hold V while it plays.', 'bad'); return; }
  if (!S.playing || !S.sections.length) { toast('Press play, then hold <b>V</b> where you want slow motion.', 'bad'); return; }
  e.preventDefault(); pushUndo(); S.vholds = S.vholds || []; S.vholds.push({ t0: S.t, t1: S.t + 1 / FPS, v: (S.vel || VEL0()).hold || 0.25 }); HOLDV.i = S.vholds.length - 1;
  let at = 0; const tick = () => { if (HOLDV.i < 0) return; const h = S.vholds[HOLDV.i], now = performance.now();       // (worked out a few times a second: every frame made the preview stutter)
    if (h && now - at > 140) { at = now; h.t1 = Math.max(h.t0 + 1 / FPS, S.t + 0.14); recalcClips(); } requestAnimationFrame(tick); }; requestAnimationFrame(tick);
}, true);
addEventListener('keyup', e => {
  if ((e.key !== 'v' && e.key !== 'V') || HOLDV.i < 0) return;
  const h = S.vholds[HOLDV.i]; HOLDV.i = -1; if (!h) return; h.t1 = Math.max(h.t0 + 1 / FPS, S.t);
  if (VHOLD.snap) {                                      // both ends onto the song: the start on a beat, the end on a beat or halfway to the next
    const B = ((S.an && S.an.beats) || []).map(b => b[0]), near = (L, t) => L.reduce((a, x) => Math.abs(x - t) < Math.abs(a - t) ? x : a, L[0]);
    if (B.length > 1) { const G = B.flatMap((b, i) => i < B.length - 1 ? [b, (b + B[i + 1]) / 2] : [b]); h.t0 = near(B, h.t0); const aft = G.filter(x => x > h.t0 + 0.05); if (aft.length) h.t1 = near(aft, Math.max(h.t1, h.t0 + 0.05)); } }
  if (h.t1 - h.t0 < 0.06) h.t1 = h.t0 + 0.06;
  recalcClips(); if (S.phase === 'clips') { paintCutCard(); } renderVelPanel();
  toast(`<b>Slow motion</b> from ${fmt2(h.t0 - S.a)} to ${fmt2(h.t1 - S.a)}s. Play it back to see it; Ctrl+Z takes it away.`, 'ok');
}, true);
$('#speed-presets').onclick = e => { const b = e.target.closest('button'); if (b) setSpeed(+b.dataset.v, true); };
/* ---------- Speed Graph editor */
const CG_LO = Math.log2(0.1), CG_HI = Math.log2(10);
const CG_PRESETS = { flat: [1, 1, 1, 1], hero: [1.5, 0.35, 0.35, 1.5], bullet: [3, 0.3, 0.3, 3], flashin: [0.5, 0.8, 1.6, 4], flashout: [4, 1.6, 0.8, 0.5] };
const cg = $('#cg'), cgx = cg.getContext('2d');
let cgDrag = null;
const cgRec = () => { const rec = spdT(); if (rec && !rec.curve) rec.curve = { on: false, v: [1, 1, 1, 1], ease: true }; return rec; };
function cgGeom() { const w = cg.clientWidth || 300, h = cg.clientHeight || 132, pl = 34, pr = 14, pt = 12, pb = 18;
  return { w, h, X: i => pl + i / 3 * (w - pl - pr), Xu: u => pl + u * (w - pl - pr), Y: v => pt + (CG_HI - Math.log2(v)) / (CG_HI - CG_LO) * (h - pt - pb),
           V: y => Math.pow(2, CG_HI - (y - pt) / (h - pt - pb) * (CG_HI - CG_LO)), pl, pr, pt, pb }; }
function paintGraph() {
  const s = selSec(), rec0 = s && recOf(s); if (!rec0 || S.phase !== 'clips') return;
  const V = spdView(s, rec0), rec = V.follow ? rec0 : V.tgt;
  const cv = rec.curve || { on: false, v: [1, 1, 1, 1], ease: true }, on = !!cv.on;
  $('#cg-tag').classList.toggle('hidden', !on);
  if (on && !$('#cg-box').open && !rec.cgSeen) { $('#cg-box').open = true; rec.cgSeen = true; }
  $('#graphbox').classList.toggle('off', !on); $('#cg-on').checked = on; $('#cg-ease').checked = cv.ease !== false;
  const [w, h] = sizeCanvas(cg, cgx), G = cgGeom();
  cgx.clearRect(0, 0, w, h);
  cgx.font = '11px ui-monospace, Consolas, monospace'; cgx.textAlign = 'right'; cgx.textBaseline = 'middle';
  for (const g of [0.25, 0.5, 1, 2, 4, 8]) {
    const y = G.Y(g); cgx.strokeStyle = g === 1 ? '#5a5c64' : '#26272c'; cgx.lineWidth = 1; cgx.beginPath(); cgx.moveTo(G.pl, y); cgx.lineTo(w - G.pr, y); cgx.stroke();
    cgx.fillStyle = '#85837d'; cgx.fillText(g + 'x', G.pl - 4, y);
  }
  const cvd = { v: cv.v, u: cv.u, ease: cv.ease !== false }, CU = curveU(cv), last = cv.v.length - 1;
  cgx.strokeStyle = on ? ACC : '#85837d'; cgx.lineWidth = 2.5; cgx.beginPath();
  for (let i = 0; i <= 120; i++) { const u = i / 120, x = G.Xu(u), y = G.Y(curveSpeed(cvd, u)); i ? cgx.lineTo(x, y) : cgx.moveTo(x, y); }
  cgx.stroke();
  if (!on && V.curve && V.curve.vel) {               // Velocity / Hold V: its curve, drawn for you (the dots stay yours)
    cgx.strokeStyle = '#ffd166'; cgx.lineWidth = 2.5; cgx.setLineDash([6, 4]); cgx.beginPath();
    for (let i = 0; i <= 240; i++) { const u = i / 240, x = G.Xu(u), y = G.Y(curveSpeed(V.curve, u)); i ? cgx.lineTo(x, y) : cgx.moveTo(x, y); }
    cgx.stroke(); cgx.setLineDash([]); }
  // playhead while the cut plays
  if (s && S.t >= s.start && S.t < s.end) { const u = ((S.t - S.a) * FPS - s.clipF0) / s.L; cgx.strokeStyle = '#ff4d4d'; cgx.lineWidth = 1.5; cgx.beginPath(); cgx.moveTo(G.Xu(clamp(u, 0, 1)), G.pt - 6); cgx.lineTo(G.Xu(clamp(u, 0, 1)), h - G.pb + 4); cgx.stroke(); }
  cv.v.forEach((v, i) => {
    const x = G.Xu(CU[i]), y = G.Y(v);
    cgx.fillStyle = on ? ACC : '#6b6a66'; cgx.strokeStyle = '#0e0f12'; cgx.lineWidth = 2;
    cgx.beginPath(); cgx.arc(x, y, cgDrag && cgDrag.i === i ? 8 : 6.5, 0, Math.PI * 2); cgx.fill(); cgx.stroke();
    cgx.fillStyle = '#f1efea'; cgx.textAlign = i === 0 ? 'left' : i === last ? 'right' : 'center'; cgx.textBaseline = 'bottom';
    cgx.fillText(fmtSpeed(v), x + (i === 0 ? 8 : i === last ? -8 : 0), y < 26 ? y + 24 : y - 9);
  });
  cgx.textBaseline = 'alphabetic'; cgx.textAlign = 'center'; cgx.fillStyle = '#6b6a66';
  cgx.fillText(T('start'), G.Xu(0) + 14, h - 4); cgx.fillText(T('end'), G.Xu(1) - 12, h - 4);
  $('#cg-avg').textContent = (on || (V.curve && V.curve.vel)) && V.ctab ? (on ? '' : 'velocity ') + 'avg ' + fmtSpeed(V.speed) : '';
  const e = V.e;
  const cgNeed = on && V.ctab && e && e.dur ? V.clipStart + V.ctab.O[s.L] - e.dur : 0;
  $('#cg-note').classList.toggle('warnc', cgNeed > 0.05);
  $('#cg-note').textContent = cgNeed > 0.05 ? `⚠ This ramp needs ${V.ctab.O[s.L].toFixed(2)}s of video but the clip has only ${Math.max(0, e.dur - V.clipStart).toFixed(2)}s left from here, so the end freezes on the last frame. Lower the fast keyframes or move “Start in clip” earlier.`
    : on && V.ctab && e ? `Uses ${V.ctab.O[s.L].toFixed(2)}s of the clip (${fmt2(V.clipStart)} → ${fmt2(V.clipStart + V.ctab.O[s.L])}) across this ${(s.L / FPS).toFixed(2)}s cut. Play the cut to see the ramp hit the beat.`
    : 'Switch on (or drag a dot) to ramp the speed inside this cut: slow then fast, fast-slow-fast, anything.';
}
function cgCommit(play, live) {
  const s = selSec(); recalcClips();
  if (live) { paintGraph(); paintCutRow(s); peekCut(s); return; }     // mid-drag: don't reflow the card under the mouse
  paintCutCard(); paintCutRow(s);
  if (play && $('#speed-play').checked) playCut(s); else peekCut(s);
}
const CG_MAX = 8;
function cgHit(e) {            // -> { i: nearest keyframe, on: the pointer is on its dot, u, v }
  const rec = cgRec(), r = cg.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, G = cgGeom(), U = curveU(rec.curve);
  let best = 0; for (let i = 1; i < U.length; i++) if (Math.abs(G.Xu(U[i]) - x) < Math.abs(G.Xu(U[best]) - x)) best = i;
  return { i: best, on: Math.hypot(G.Xu(U[best]) - x, G.Y(rec.curve.v[best]) - y) < 14, u: clamp((x - G.pl) / (G.w - G.pl - G.pr), 0, 1), v: G.V(y), G };
}
cg.addEventListener('pointerdown', e => {
  const rec = cgRec(); if (!rec || e.button) return;
  const h = cgHit(e);
  cgDrag = { i: h.i, moved: false }; cg.setPointerCapture(e.pointerId); rec.curve.on = true; rec.sync = false;
  cgCommit(false, true);                     // the value only changes once you drag (a double-click adds a keyframe instead)
});
cg.addEventListener('pointermove', e => {
  if (!cgDrag) return; const rec = cgRec(), h = cgHit(e), i = cgDrag.i, n = rec.curve.v.length;
  let v = h.v; if (Math.abs(Math.log2(v)) < 0.08) v = 1;          // sticks to 1x
  rec.curve.v[i] = clamp(Math.round(v * 100) / 100, 0.1, 10); cgDrag.moved = true;
  if (i > 0 && i < n - 1 && !e.shiftKey) { const U = rec.curve.u = curveU(rec.curve).slice(); U[i] = clamp(Math.round(h.u * 200) / 200, U[i - 1] + 0.04, U[i + 1] - 0.04); }   // inner keyframes also move in time (Shift = speed only)
  cgCommit(false, true);
});
const cgEnd = () => { if (cgDrag) { cgDrag = null; cgCommit(true); } };
cg.addEventListener('pointerup', cgEnd); cg.addEventListener('pointercancel', cgEnd); cg.addEventListener('lostpointercapture', cgEnd);
cg.addEventListener('dblclick', e => {
  const rec = cgRec(); if (!rec) return; const h = cgHit(e), cv = rec.curve;
  if (h.on) cv.v[h.i] = 1;                                         // on a dot: back to 1x
  else if (cv.v.length < CG_MAX) {                                 // on the line: a new keyframe there
    const U = cv.u = curveU(cv).slice(); let k = 0; while (k < U.length - 1 && U[k + 1] < h.u) k++;
    if (h.u - U[k] < 0.04 || U[k + 1] - h.u < 0.04) return;
    const v = Math.round(curveSpeed({ v: cv.v, u: U, ease: cv.ease !== false }, h.u) * 100) / 100;
    U.splice(k + 1, 0, Math.round(h.u * 200) / 200); cv.v.splice(k + 1, 0, v); cv.on = true; rec.sync = false;
  } else { toast(`A speed graph can have up to ${CG_MAX} keyframes.`, 'bad'); return; }
  cgCommit(true);
});
cg.addEventListener('contextmenu', e => {                          // right-click a dot: remove that keyframe
  e.preventDefault(); const rec = cgRec(); if (!rec) return; const h = cgHit(e), cv = rec.curve;
  if (!h.on || h.i === 0 || h.i === cv.v.length - 1 || cv.v.length <= 2) return;
  cv.u = curveU(cv).slice(); cv.u.splice(h.i, 1); cv.v.splice(h.i, 1); cgCommit(true);
});
$('#cg-on').addEventListener('change', e => { const rec = cgRec(); if (!rec) return; rec.curve.on = e.target.checked; if (rec.curve.on) rec.sync = false; cgCommit(true); });
$('#cg-ease').addEventListener('change', e => { const rec = cgRec(); if (!rec) return; rec.curve.ease = e.target.checked; cgCommit(true); });
$('#cg-presets').onclick = e => { const b = e.target.closest('button'), rec = cgRec(); if (!b || !rec) return; rec.curve.v = CG_PRESETS[b.dataset.p].slice(); delete rec.curve.u; rec.curve.on = b.dataset.p !== 'flat' || rec.curve.on; rec.sync = false; cgCommit(true); };
