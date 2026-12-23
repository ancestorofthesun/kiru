/* ================================================================ Motion tracking (Timeline)
   A video clip carries trackers: a square that follows something in the picture. c.trk = [{ id, name, fr (source fps), w, h (the square,
   media px), smp: { source frame index: [centre x, centre y, scale, turn (deg), ok] }, key: { index: 1 } (placed by hand), sm (smoothing 0..100), v }].
   Samples are tied to the SOURCE frames, so trimming, moving or retiming the clip never breaks them.
   Any other layer can follow one: c.follow = { tid, fi0 (source frame it was linked on), sc, rot }. Following writes the move into the
   layer's own Position / Scale / Rotation (on top of its keyframes, like the Animation box), so the preview and the export are the same. */
const MTK = { sel: null, job: null, drag: null }, MTKC = new WeakMap(), MTKS = new WeakMap();
let MTK_DEPTH = 0;
const mtkOwnOk = c => !!c && !c.text && !c.adj && !c.audioOnly && (tlMediaOf(c) || {}).kind === 'video';
const mtkFi = (A, T, j) => (A.in + tlSrcOff(A, j / FPS)) * T.fr;                  // A-local frame -> source frame index (fractional)
function mtkAll() { const out = []; for (const A of TL.clips) for (const T of (A.trk || [])) out.push({ A, T }); return out; }
function mtkFind(tid, near) {                         // the clip holding tracker tid (after a split both halves do: the one under `near`)
  const hits = mtkAll().filter(h => h.T.id === tid); if (!hits.length) return null; if (hits.length === 1 || !near) return hits[0];
  const ov = h => Math.max(0, Math.min(h.A.start + h.A.dur, near.start + near.dur) - Math.max(h.A.start, near.start));
  return hits.sort((a, b) => ov(b) - ov(a))[0];
}
function mtkSeries(T) {                               // sorted sample indices + (smoothed) values, cached per version
  const sig = T.v + '|' + (T.sm || 0), hit = MTKS.get(T); if (hit && hit.sig === sig) return hit;
  const idx = Object.keys(T.smp || {}).map(Number).sort((a, b) => a - b), raw = idx.map(i => T.smp[i]);
  let val = raw.map(r => r.slice(0, 4));
  const sg = (T.sm || 0) / 100 * 5;
  if (sg > 0.05 && idx.length > 2) { const R = Math.ceil(sg * 2.5);
    const L = idx.length - 1, at = m => m < 0 ? raw[0].map((v, d) => 2 * v - raw[Math.min(L, -m)][d]) : m > L ? raw[L].map((v, d) => 2 * v - raw[Math.max(0, 2 * L - m)][d]) : raw[m];   // (mirrored through the ends: no lag there)
    val = idx.map((i, n) => { if (T.key && T.key[i]) return raw[n].slice(0, 4); let w = 0; const a = [0, 0, 0, 0];
      for (let m = n - R; m <= n + R; m++) { const im = m < 0 ? 2 * idx[0] - idx[-m > L ? L : -m] : m > L ? 2 * idx[L] - idx[Math.max(0, 2 * L - m)] : idx[m]; if (Math.abs(im - i) > R) continue;
        const q = Math.exp(-((im - i) ** 2) / (2 * sg * sg)), r = at(m); w += q; for (let d = 0; d < 4; d++) a[d] += r[d] * q; }
      return a.map(v => v / w); }); }
  const e = { sig, idx, val, raw }; MTKS.set(T, e); return e;
}
function mtkAt(T, fi, raw) {                          // [x, y, scale, turn] at a (fractional) source frame: between samples it blends, outside it holds
  const S = mtkSeries(T), I = S.idx, V = raw ? S.raw : S.val; if (!I.length) return null;
  if (fi <= I[0]) return V[0].slice(0, 4); if (fi >= I[I.length - 1]) return V[I.length - 1].slice(0, 4);
  let lo = 0, hi = I.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (I[m] <= fi) lo = m; else hi = m; }
  const q = (fi - I[lo]) / Math.max(1e-9, I[hi] - I[lo]); return [0, 1, 2, 3].map(d => V[lo][d] + (V[hi][d] - V[lo][d]) * q);
}
function mtkCanvas(A, T, j) {                         // the tracked point on the frame (Timeline px) on A-local frame j: { x, y, k, th, kx, ky }
  const v = mtkAt(T, mtkFi(A, T, j)); if (!v) return null; const g = tlGeom(A, j), a = g.rot * Math.PI / 180;
  const X = (v[0] / g.mw - g.ax) * g.Wb, Y = (v[1] / g.mh - g.ay) * g.Hb, kx = g.Wb / g.mw, ky = g.Hb / g.mh;
  return { x: g.pos[0] + X * Math.cos(a) - Y * Math.sin(a), y: g.pos[1] + X * Math.sin(a) + Y * Math.cos(a), k: v[2] * Math.sqrt(kx * ky), th: v[3] + g.rot, kx, ky, s: v[2], r: v[3], g };
}
function mtkJof(A, T, fi) {                           // source frame index -> the A-local frame showing it (nearest)
  let lo = 0, hi = Math.max(0, A.dur - 1); if (mtkFi(A, T, lo) >= fi) return lo; if (mtkFi(A, T, hi) <= fi) return hi;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (mtkFi(A, T, m) <= fi) lo = m; else hi = m; }
  return Math.abs(mtkFi(A, T, lo) - fi) <= Math.abs(mtkFi(A, T, hi) - fi) ? lo : hi;
}
function mtkSimplify(arr, err) {                      // per-frame values -> the fewest straight-line keyframes that stay within err
  const n = arr.length; if (!n) return null; const out = [[0, arr[0]]]; let a = 0;
  while (a < n - 1) { let b = a + 1;
    for (let e = a + 2; e < n; e++) { let ok = true; for (let m = a + 1; m < e && ok; m++) { const q = (m - a) / (e - a); ok = err(arr[m], arr[a], arr[e], q); } if (ok) b = e; else break; }
    out.push([b, arr[b]]); a = b; }
  return out;
}
function mtkFollowBake(c, cc) {
  const F = c.follow, h = F && mtkFind(F.tid, c); if (!h || h.A === c || MTK_DEPTH > 3) return cc;
  const { A, T } = h; if (!mtkSeries(T).idx.length) return cc;
  const sig = JSON.stringify([F, cc.kf, cc.ke, cc.p.pos, cc.p.scale, cc.p.scaleW, cc.p.scaleH, cc.p.uniform, cc.p.rot, c.dur, c.start, A.start, A.in, A.speed, A.dur, tlCurveOn(A) ? A.curve : 0, A.kf, A.p, A.mo, T.id, T.v, T.sm, T.fr, tlW(), tlH(), (tlMediaOf(A) || {}).w]);
  const hit = MTKC.get(c); if (hit && hit.sig === sig) return hit.cc;
  MTK_DEPTH++;
  try {
    const N = Math.max(1, Math.round(c.dur)), jA = k => clamp(c.start + k - A.start, 0, Math.max(0, A.dur - 1));
    const P0 = mtkCanvas(A, T, mtkJof(A, T, F.fi0 != null ? F.fi0 : mtkFi(A, T, jA(0)))); if (!P0) return cc;
    const kf = { ...cc.kf }, ke = { ...(cc.ke || {}) }, pos = [], sc = [], rot = [], sps = c.text || c.p.uniform !== false ? ['scale'] : ['scaleW', 'scaleH'], scl = sps.map(() => []);
    for (let k = 0; k <= N; k++) {
      const P = mtkCanvas(A, T, jA(k)) || P0, ds = F.sc ? P.k / P0.k : 1, dt = F.rot ? P.th - P0.th : 0, a = dt * Math.PI / 180, B = tlVal(cc, 'pos', k);
      const vx = (B[0] - P0.x) * ds, vy = (B[1] - P0.y) * ds;
      pos.push([P.x + vx * Math.cos(a) - vy * Math.sin(a), P.y + vx * Math.sin(a) + vy * Math.cos(a)]);
      sps.forEach((sp, i) => scl[i].push(tlVal(cc, sp, k) * ds)); rot.push((tlVal(cc, 'rot', k) || 0) + dt);
    }
    const r3 = v => Math.round(v * 1000) / 1000;
    kf.pos = mtkSimplify(pos, (m, a, b, q) => Math.hypot(a[0] + (b[0] - a[0]) * q - m[0], a[1] + (b[1] - a[1]) * q - m[1]) < 0.2).map(([k, v]) => [k, [r3(v[0]), r3(v[1])]]); delete ke.pos;
    if (F.sc) sps.forEach((sp, i) => { kf[sp] = mtkSimplify(scl[i], (m, a, b, q) => Math.abs(a + (b - a) * q - m) < 0.03).map(([k, v]) => [k, r3(v)]); delete ke[sp]; });
    if (F.rot) { kf.rot = mtkSimplify(rot, (m, a, b, q) => Math.abs(a + (b - a) * q - m) < 0.03).map(([k, v]) => [k, r3(v)]); delete ke.rot; }
    const out = { ...cc, kf, ke, _baked: true, _trk: true }; MTKC.set(c, { sig, cc: out }); return out;
  } finally { MTK_DEPTH--; }
}
{ const moClip0 = moClip; moClip = function (c, FW, FH, holder) { const cc = moClip0(c, FW, FH, holder); return c && c.follow && !c._trk && !MO_RAW ? mtkFollowBake(c, cc) : cc; }; }
{ const mbAt0 = mbAt; mbAt = function (c, k) { return mbAt0(c && c.follow && !c._trk ? moClip(c) : c, k); }; }

/* ---- Effect Controls: Tracking */
$('#tl-s-motion').insertAdjacentHTML('afterend', `<details class="adv" id="tl-s-trk" open><summary>Tracking <span class="tagc hidden" id="tl-trk-tag"></span></summary><div class="advbody" style="display:flex;flex-direction:column;gap:8px">
  <div id="tl-trk-own" style="display:flex;flex-direction:column;gap:7px">
    <div class="lbl">Trackers on this clip</div>
    <div id="tl-trk-list" style="display:flex;flex-direction:column;gap:4px"></div>
    <div class="row wrap" style="gap:6px"><button class="btn sm" id="tl-trk-add" title="Put a tracking square on this clip. Drag it onto what you want to follow in the monitor (drag a corner to resize).">+ Add tracker</button></div>
    <div class="row wrap" style="gap:6px" id="tl-trk-acts"><button class="btn sm" id="tl-trk-back" title="Track from the playhead towards the start of the clip">&#9664; Track back</button><button class="btn sm primary" id="tl-trk-fwd" title="Track from the playhead to the end of the clip">Track &#9654;</button><button class="btn sm hidden" id="tl-trk-stop">Stop</button><span class="val" id="tl-trk-pct"></span></div>
    <div class="srow" id="tl-trk-smrow"><span class="sl" style="min-width:74px">Smoothing</span><input type="range" id="tl-trk-sm" min="0" max="100" step="1" title="Calms jitter in the tracked path (squares you placed by hand stay exactly where you put them)"><span class="val" id="tl-trk-sm-v"></span></div>
    <div class="tl-fxnote" id="tl-trk-note"></div>
  </div>
  <div id="tl-trk-fol" style="display:flex;flex-direction:column;gap:7px">
    <div class="lbl">Follow a tracker</div>
    <div class="srow"><span class="sl" style="min-width:74px">Tracker</span><select class="seqsel" id="tl-fol-src" style="flex:1;min-width:0" title="Pick a tracker from a clip below and this layer moves with it"></select></div>
    <div class="row wrap" style="gap:14px" id="tl-fol-opts"><label class="chk" title="Always on"><input type="checkbox" checked disabled> Position</label><label class="chk" title="Grows and shrinks with the tracked thing"><input type="checkbox" id="tl-fol-sc"> Scale</label><label class="chk" title="Turns with the tracked thing"><input type="checkbox" id="tl-fol-rot"> Rotation</label></div>
    <div class="tl-fxnote" id="tl-fol-note"></div>
  </div></div></details>`);
function mtkName(A, T) { const m = tlMediaOf(A) || {}; return `${T.name} \u00b7 ${A.track} ${m.name || ''}`; }
function mtkSpan(T) { const I = mtkSeries(T).idx; return I.length > 1 ? [I[0], I[I.length - 1]] : null; }
function tlPaintTrk(c) {
  const sec = $('#tl-s-trk'), vis = !!c && !c.audioOnly && (tlMediaOf(c) || {}).kind !== 'audio'; sec.classList.toggle('hidden', !vis); if (!vis) return;
  const own = mtkOwnOk(c), L = c.trk || []; $('#tl-trk-own').classList.toggle('hidden', !own);
  if (own) {
    if (MTK.sel && !L.some(T => T.id === MTK.sel)) MTK.sel = null; if (!MTK.sel && L.length) MTK.sel = L[0].id;
    const sig = JSON.stringify([c.id, L.map(T => [T.id, T.name, T.v]), MTK.sel, !!MTK.job]), box = $('#tl-trk-list');
    if (box.dataset.sig !== sig) { box.dataset.sig = sig;
      box.innerHTML = L.map(T => { const sp = mtkSpan(T), n = Object.keys(T.smp || {}).length;
        return `<div class="row" data-tk="${T.id}" style="gap:6px;align-items:center;padding:4px 6px;border-radius:8px;cursor:pointer;${T.id === MTK.sel ? 'background:rgba(255,216,77,.14);outline:1px solid rgba(255,216,77,.55)' : 'background:rgba(255,255,255,.04)'}">
          <span style="width:9px;height:9px;border-radius:2px;border:2px solid ${T.id === MTK.sel ? '#ffd84d' : '#ffffff88'}"></span>
          <input type="text" data-tkname="${T.id}" value="${esc(T.name)}" spellcheck="false" style="flex:1;min-width:0;padding:3px 6px;background:transparent;border:1px solid transparent;border-radius:6px;color:inherit;font:inherit" onfocus="this.style.borderColor='rgba(255,255,255,.25)'" onblur="this.style.borderColor='transparent'" title="Click to rename">
          <span class="val" style="white-space:nowrap">${sp ? `${n} frames` : 'not tracked'}</span>
          <button class="link" data-tkdel="${T.id}" title="Delete this tracker">&#10005;</button></div>`; }).join('') || '<div class="tl-fxnote">No trackers yet.</div>'; }
    const T = L.find(t => t.id === MTK.sel), busy = !!MTK.job;
    $('#tl-trk-acts').classList.toggle('hidden', !T); $('#tl-trk-smrow').classList.toggle('hidden', !T);
    $('#tl-trk-fwd').classList.toggle('hidden', busy); $('#tl-trk-back').classList.toggle('hidden', busy); $('#tl-trk-stop').classList.toggle('hidden', !busy);
    $('#tl-trk-pct').textContent = busy ? `tracking\u2026 ${MTK.job.pct || 0}%` : '';
    if (T) { if (document.activeElement !== $('#tl-trk-sm')) $('#tl-trk-sm').value = T.sm || 0; $('#tl-trk-sm-v').textContent = (T.sm || 0) + '%'; }
    $('#tl-trk-note').textContent = !L.length ? 'Add a tracker, drag its square onto what should be followed (a hand, a face, a sign), then press Track \u25b6.'
      : T && !mtkSpan(T) ? 'Put the playhead on a frame where it is easy to see, drag the square onto it in the monitor, then press Track \u25b6 (and \u25c0 Track back for the part before).'
      : 'If the square slips: stop, put the playhead where it went wrong, drag it back on target and track again from there. Then pick this tracker in the layer above (Follow a tracker).';
  }
  const opts = mtkAll().filter(h => h.A !== c), sel = $('#tl-fol-src'), cur = c.follow && c.follow.tid;
  const osig = JSON.stringify([opts.map(h => [h.T.id, mtkName(h.A, h.T)]), cur]);
  if (sel.dataset.sig !== osig) { sel.dataset.sig = osig; const seen = new Set();
    sel.innerHTML = '<option value="">None</option>' + opts.filter(h => !seen.has(h.T.id) && seen.add(h.T.id)).map(h => `<option value="${h.T.id}">${esc(mtkName(h.A, h.T))}</option>`).join(''); }
  if (document.activeElement !== sel) sel.value = cur && opts.some(h => h.T.id === cur) ? cur : '';
  $('#tl-trk-fol').classList.toggle('hidden', !opts.length && !cur);
  $('#tl-fol-opts').classList.toggle('hidden', !cur); $('#tl-fol-sc').checked = !!(c.follow && c.follow.sc); $('#tl-fol-rot').checked = !!(c.follow && c.follow.rot);
  const h = cur && mtkFind(cur, c);
  $('#tl-fol-note').textContent = !cur ? 'Pick a tracker and this layer rides along with it, from where it is now. Its own Position / Scale / Rotation (and keyframes) still work, as an offset.'
    : !h ? 'That tracker is gone.' : !mtkSpan(h.T) ? 'That tracker has not been tracked yet.' : 'Following. Move the layer as usual to change where it sits relative to the tracked point.';
  $('#tl-trk-tag').textContent = cur ? 'following' : L.length ? L.length + '' : ''; $('#tl-trk-tag').classList.toggle('hidden', !cur && !L.length);
}
async function mtkFps(A) { const m = tlMediaOf(A); try { const j = await (await fetch('/api/mtrack/fps/' + m.id)).json(); return +j.fps || 30; } catch (e) { return 30; } }
$('#tl-trk-add').onclick = async () => {
  const A = tlSelClip(); if (!mtkOwnOk(A)) return; const fr = await mtkFps(A), m = tlMediaOf(A), mw = m.w || tlW(), mh = m.h || tlH();
  if (TL.playing) tlPause(); tlPush(); A.trk = A.trk || [];
  const j = clamp(tlFrame() - A.start, 0, A.dur - 1); if (tlFrame() < A.start || tlFrame() >= A.start + A.dur) tlSeekF(A.start + j);
  const sz = Math.round(Math.min(mw, mh) * 0.14), T = { id: 'k' + (++TL.seq) + Math.random().toString(36).slice(2, 5), name: 'Track ' + (mtkAll().length + 1), fr, w: sz, h: sz, smp: {}, key: {}, sm: 20, v: 1 };
  const fi = Math.round(mtkFi(A, T, j)); T.smp[fi] = [mw / 2, mh / 2, 1, 0, 1]; T.key[fi] = 1;
  A.trk.push(T); MTK.sel = T.id; tlChanged(); tlMsg(`${T.name}: drag the square onto what should be followed, then press Track \u25b6.`);
};
$('#tl-trk-list').addEventListener('click', e => { const c = tlSelClip(); if (!c) return; const d = e.target.closest('[data-tkdel]');
  if (d) { tlPush(); c.trk = (c.trk || []).filter(T => T.id !== d.dataset.tkdel); if (!c.trk.length) delete c.trk; tlChanged(); return; }
  const r = e.target.closest('[data-tk]'); if (r && !e.target.matches('input')) { MTK.sel = r.dataset.tk; TL.dirtyTL = true; tlPaintFx(); } });
$('#tl-trk-list').addEventListener('change', e => { const c = tlSelClip(), id = e.target.dataset.tkname; if (!c || !id) return; const T = (c.trk || []).find(t => t.id === id); if (!T) return;
  tlPush(); T.name = e.target.value.trim().slice(0, 40) || T.name; T.v++; tlChanged(); });
$('#tl-trk-list').addEventListener('focusin', e => { const id = e.target.dataset && e.target.dataset.tkname; if (id && MTK.sel !== id) { MTK.sel = id; TL.dirtyTL = true; } });
$('#tl-trk-sm').addEventListener('pointerdown', () => tlPush());
$('#tl-trk-sm').addEventListener('input', e => { const c = tlSelClip(), T = c && (c.trk || []).find(t => t.id === MTK.sel); if (!T) return; T.sm = clamp(+e.target.value, 0, 100); $('#tl-trk-sm-v').textContent = T.sm + '%'; TL.dirtyTL = true; });
$('#tl-fol-src').addEventListener('change', e => { const c = tlSelClip(); if (!c) return; tlPush(); const tid = e.target.value;
  if (!tid) delete c.follow; else { const h = mtkFind(tid, c); const j = h ? clamp(tlFrame() - h.A.start, 0, h.A.dur - 1) : 0;
    c.follow = { tid, fi0: h ? mtkFi(h.A, h.T, j) : 0, sc: !!(c.follow && c.follow.sc), rot: !!(c.follow && c.follow.rot) }; }
  tlChanged(); });
for (const [id, k] of [['#tl-fol-sc', 'sc'], ['#tl-fol-rot', 'rot']]) $(id).addEventListener('change', e => { const c = tlSelClip(); if (!c || !c.follow) return; tlPush(); c.follow = { ...c.follow, [k]: e.target.checked }; tlChanged(); });
/* ---- tracking itself: the server follows the square frame by frame; the playhead rides along as the samples come in */
async function mtkRun(way) {
  const A = tlSelClip(), T = A && (A.trk || []).find(t => t.id === MTK.sel); if (!T || MTK.job) return; const m = tlMediaOf(A);
  if (TL.playing) tlPause();
  const j = clamp(tlFrame() - A.start, 0, A.dur - 1), iref = Math.round(mtkFi(A, T, j)), v = mtkAt(T, iref, true); if (!v) return;
  const a = mtkFi(A, T, 0), b = mtkFi(A, T, Math.max(0, A.dur - 1)), lo = Math.max(0, Math.floor(Math.min(a, b))), hi = Math.ceil(Math.max(a, b));
  if ((way === 'fwd' && iref >= hi) || (way === 'back' && iref <= lo)) { tlMsg(way === 'fwd' ? 'The playhead is at the end of the clip: nothing left to track forwards.' : 'The playhead is at the start of the clip: nothing to track backwards.'); return; }
  tlPush(); T.smp[iref] = [v[0], v[1], v[2], v[3], 1];
  let jid; try { const r = await fetch('/api/mtrack', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ clip: m.id, fps: T.fr, iref, lo, hi, way, mw: m.w, mh: m.h, box: [v[0], v[1], T.w, T.h, v[2], v[3]] }) });
    const jj = await r.json(); if (!r.ok || !jj.job) throw new Error(jj.error || 'Tracking failed to start.'); jid = jj.job; } catch (e) { toast(e.message, 'err'); return; }
  MTK.job = { jid, A, T, pct: 0, way, iref }; tlPaintFx();
  const step = async () => { const J = MTK.job; if (!J || J.jid !== jid) return; let st;
    try { st = await (await fetch('/api/mtrack/' + jid)).json(); } catch (e) { setTimeout(step, 400); return; }
    for (const [i, s_] of Object.entries(st.smp || {})) { const n = +i; if (way === 'fwd' ? n > iref : n < iref) { T.smp[n] = s_; if (T.key) delete T.key[n]; } }
    T.v++; J.pct = st.pct; if (st.last != null && TL.clips.includes(A)) tlSeekF(A.start + mtkJof(A, T, st.last)); TL.dirtyTL = true; tlPaintFx();
    if (st.status === 'processing') { setTimeout(step, 120); return; }
    MTK.job = null; const lost = Object.values(st.smp || {}).filter(s_ => !s_[4]).length; tlChanged();
    if (st.status === 'error') toast('Tracking stopped: ' + (st.error || 'something went wrong'), 'err');
    else tlMsg(`${T.name}: ${Object.keys(st.smp || {}).length} frames tracked${lost ? ` (lost it on ${lost} - fix the square there and track again)` : ''}.`); };
  setTimeout(step, 150);
}
$('#tl-trk-fwd').onclick = () => mtkRun('fwd'); $('#tl-trk-back').onclick = () => mtkRun('back');
$('#tl-trk-stop').onclick = () => { if (MTK.job) fetch('/api/mtrack/' + MTK.job.jid + '/stop', { method: 'POST' }); };
/* ---- the squares in the monitor (the selected clip's trackers): the active one has handles; drag it to move, a corner to resize */
function mtkBox(A, T, j) { const P = mtkCanvas(A, T, j); if (!P) return null; const a = P.th * Math.PI / 180, hw = T.w / 2 * P.s * P.kx, hh = T.h / 2 * P.s * P.ky;
  return { P, q: [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].map(([u, v]) => [P.x + u * Math.cos(a) - v * Math.sin(a), P.y + u * Math.sin(a) + v * Math.cos(a)]) }; }
function mtkDrawMon(x, s, f) {
  const A = tlSelClip(); if (!mtkOwnOk(A) || !(A.trk || []).length || $('#tl-s-trk').classList.contains('hidden') || f < A.start || f >= A.start + A.dur) return;
  const j = f - A.start; x.setTransform(s, 0, 0, s, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = 'source-over'; x.filter = 'none';
  for (const T of A.trk) { const on = T.id === MTK.sel, B = mtkBox(A, T, j); if (!B) continue;
    if (on) { const I = mtkSeries(T).idx; if (I.length > 2) { x.fillStyle = 'rgba(255,216,77,.55)';           // the path, a second either side
      for (let d = -30; d <= 30; d += 2) { if (!d) continue; const jj = j + d; if (jj < 0 || jj >= A.dur) continue; const P = mtkCanvas(A, T, jj); if (P) { x.beginPath(); x.arc(P.x, P.y, 2 / s, 0, 7); x.fill(); } } } }
    const lost = (() => { const sm = T.smp[Math.round(mtkFi(A, T, j))]; return sm && !sm[4]; })();
    x.strokeStyle = on ? (lost ? '#ff6b6b' : '#ffd84d') : 'rgba(255,255,255,.55)'; x.lineWidth = (on ? 2 : 1.2) / s; x.beginPath(); B.q.forEach((p, i) => i ? x.lineTo(p[0], p[1]) : x.moveTo(p[0], p[1])); x.closePath(); x.stroke();
    const r = 6 / s; x.beginPath(); x.moveTo(B.P.x - r, B.P.y); x.lineTo(B.P.x + r, B.P.y); x.moveTo(B.P.x, B.P.y - r); x.lineTo(B.P.x, B.P.y + r); x.stroke();
    if (on) { x.fillStyle = '#ffd84d'; for (const p of B.q) x.fillRect(p[0] - 4 / s, p[1] - 4 / s, 8 / s, 8 / s); }
    x.font = `${12 / s}px sans-serif`; x.fillStyle = x.strokeStyle; x.fillText(T.name + (lost ? ' (lost)' : ''), B.q[0][0], B.q[0][1] - 5 / s); }
}
tlWrap.addEventListener('pointerdown', e => {
  if (e.button !== 0 || e.target !== tlCv || MTK.job) return; const A = tlSelClip(), T = A && mtkOwnOk(A) && (A.trk || []).find(t => t.id === MTK.sel), f = tlFrame();
  if (!T || $('#tl-s-trk').classList.contains('hidden') || f < A.start || f >= A.start + A.dur) return;
  const j = f - A.start, B = mtkBox(A, T, j); if (!B) return;
  const r = tlCv.getBoundingClientRect(), px = (e.clientX - r.left) / r.width * tlW(), py = (e.clientY - r.top) / r.height * tlH(), tol = 10 * tlW() / r.width;
  const corner = B.q.findIndex(p => Math.hypot(p[0] - px, p[1] - py) < tol);
  let ins = false; for (let i = 0, k = 3; i < 4; k = i++) if ((B.q[i][1] > py) !== (B.q[k][1] > py) && px < (B.q[k][0] - B.q[i][0]) * (py - B.q[i][1]) / (B.q[k][1] - B.q[i][1]) + B.q[i][0]) ins = !ins;
  if (corner < 0 && !ins) return;
  e.stopPropagation(); e.preventDefault(); if (TL.playing) tlPause(); tlPush(); tlCv.setPointerCapture(e.pointerId);
  const fi = Math.round(mtkFi(A, T, j)), v = mtkAt(T, fi, true);
  MTK.drag = { A, T, j, fi, v0: v.slice(), px, py, corner, w0: T.w, h0: T.h, P: B.P };
}, true);
tlWrap.addEventListener('pointermove', e => { const d = MTK.drag; if (!d) return; e.stopPropagation();
  const r = tlCv.getBoundingClientRect(), px = (e.clientX - r.left) / r.width * tlW(), py = (e.clientY - r.top) / r.height * tlH();
  const a = -d.P.th * Math.PI / 180, dx = px - d.px, dy = py - d.py, ux = dx * Math.cos(a) - dy * Math.sin(a), uy = dx * Math.sin(a) + dy * Math.cos(a);  // into the square's own axes
  const g = d.P.g, ga = -g.rot * Math.PI / 180, mx = (dx * Math.cos(ga) - dy * Math.sin(ga)) / d.P.kx, my = (dx * Math.sin(ga) + dy * Math.cos(ga)) / d.P.ky;   // into media px
  if (d.corner >= 0) { const sx = d.corner === 0 || d.corner === 3 ? -1 : 1, sy = d.corner < 2 ? -1 : 1;
    d.T.w = Math.max(12, d.w0 + 2 * sx * ux / (d.P.s * d.P.kx)); d.T.h = Math.max(12, d.h0 + 2 * sy * uy / (d.P.s * d.P.ky)); }
  else { d.T.smp[d.fi] = [d.v0[0] + mx, d.v0[1] + my, d.v0[2], d.v0[3], 1]; d.T.key = d.T.key || {}; d.T.key[d.fi] = 1; }
  d.T.v++; TL.dirtyTL = true; }, true);
tlWrap.addEventListener('pointerup', e => { if (!MTK.drag) return; MTK.drag = null; e.stopPropagation(); tlChanged(); }, true);
/* the Animations library on a Timeline clip / text (c.mo: in, out, loop, Squash hits, pivot) */
$('#tl-s-mg').insertAdjacentHTML('beforebegin', `<details class="adv" id="tl-s-mo" open><summary>&#127916; Animations library <span class="sub">in &middot; out &middot; loop &middot; squash hits</span> <span class="tagc hidden" id="tl-mo-tag">on</span></summary><div class="advbody">${moBoxHTML('tl')}</div></details>`);
function tlPaintMoLib(c) { const sec = $('#tl-s-mo'), ok = !!c && !c.audioOnly && !c.adj && (tlMediaOf(c) || {}).kind !== 'audio'; sec.classList.toggle('hidden', !ok); if (!ok) return;
  moPaint('tl', c.mo); $('#tl-mo-tag').classList.toggle('hidden', !moOn(c.mo)); }
MO_REG.tl = { get: () => tlSelClip() || null, before: () => tlPush(), changed: c => { TL.dirtyTL = true; $('#tl-mo-tag').classList.toggle('hidden', !moOn(c.mo)); tlAutosave && tlAutosave(); },
  local: c => tlFrame() - c.start,
  beats: c => { const L = [...new Set([...(TL.markers || []), ...(TL.beats || []).map(b => Math.round(b * FPS))])].sort((a, b) => a - b); return L.map(f => f - c.start).filter(v => v >= 0 && v < c.dur); },
  play: (c) => { tlSeek(c.start / FPS); if (!TL.playing) tlPlay(); } };
function tlPaintMg(c) {
  const sec = $('#tl-s-mg'), ok = !!c && !c.audioOnly && (tlMediaOf(c) || {}).kind !== 'audio'; sec.classList.toggle('hidden', !ok); if (!ok) return;
  const mg = c.mg || {}; let any = false;
  for (const sd of ['in', 'out']) { const o = mg[sd] || { t: 'none', n: 14, e: 'auto', d: 0 }; any = any || o.t !== 'none';
    for (const [id, v] of [['t', o.t], ['n', o.n || 14], ['e', o.e || 'auto'], ['d', o.d || 0]]) { const el = $(`#tl-mg-${sd}-${id}`); if (document.activeElement !== el) el.value = v; }
    $(`#tl-mg-${sd}-n-v`).textContent = o.t === 'none' ? '–' : (o.n / FPS).toFixed(2) + 's'; $(`#tl-mg-${sd}-d-v`).textContent = o.t === 'none' ? '–' : ((o.d || 0) / FPS).toFixed(2) + 's';
    $(`#tl-mg-${sd}-n`).disabled = $(`#tl-mg-${sd}-e`).disabled = $(`#tl-mg-${sd}-d`).disabled = o.t === 'none'; }
  $('#tl-mg-tag').classList.toggle('hidden', !any); $('#tl-mg-blur').checked = mg.blur !== false; $('#tl-mg-blur').disabled = !any;
}
$('#tl-mg-blur').addEventListener('change', e => { const c = tlSelClip(); if (!c) return; tlPush(); c.mg = c.mg || {}; c.mg.blur = e.target.checked; TL.dirtyTL = true; tlPaintFx(); });
$('#tl-s-mg').addEventListener('input', e => { const c = tlSelClip(), m = /^tl-mg-(in|out)-(t|n|e|d)$/.exec(e.target.id || ''); if (!c || !m) return;
  if (!TL.mgEdit) { tlPush(); TL.mgEdit = true; } const sd = m[1], o = (c.mg && c.mg[sd]) || { t: 'none', n: 14, e: 'auto', d: 0 }, t = m[2] === 't' ? e.target.value : o.t;
  tlMgSet(c, sd, t, m[2] === 'n' ? +e.target.value : (m[2] === 't' ? 0 : o.n), m[2] === 'e' ? e.target.value : o.e, m[2] === 'd' ? +e.target.value : o.d); TL.dirtyTL = true; tlPaintMg(c); if (m[2] !== 'n' && m[2] !== 'd') tlPaintFx(); });
$('#tl-s-mg').addEventListener('change', () => { TL.mgEdit = false; tlPaintFx(); tlAutosave && tlAutosave(); });

/* ---- right-click menus (a clip on the timeline, or the picture in the Program monitor) ---- */
function kMenu(x, y, items) {
  kMenuClose(); const el = document.createElement('div'); el.className = 'kmenu'; el.id = 'kmenu';
  items = items.filter((it, i) => !(it === '-' && (i === 0 || items[i - 1] === '-')));
  el.innerHTML = items.map((it, i) => it === '-' ? '<div class="km-sep"></div>' : it.head ? `<div class="km-head">${it.head}</div>` : it.html ? `<div class="km-row" data-row="${i}">${it.html}</div>` : `<button data-i="${i}"${it.dis ? ' disabled' : ''}><span class="km-ic">${it.ic || ''}</span><span>${it.label}</span>${it.on ? '<span class="km-chk">&#10003;</span>' : it.key ? `<span class="km-key">${it.key}</span>` : ''}</button>`).join('');
  document.body.appendChild(el); const r = el.getBoundingClientRect();
  el.style.left = Math.max(6, Math.min(x, innerWidth - r.width - 8)) + 'px'; el.style.top = Math.max(6, Math.min(y, innerHeight - r.height - 8)) + 'px';
  el.querySelectorAll('.km-row').forEach(row => { const it = items[+row.dataset.row]; if (it.init) it.init(row); });
  el.addEventListener('click', e => { const b = e.target.closest('button[data-i]'); if (!b || b.disabled) return; const it = items[+b.dataset.i]; kMenuClose(); it.run(); });
  el.addEventListener('contextmenu', e => e.preventDefault());
}
function kMenuClose() { const el = document.getElementById('kmenu'); if (el) el.remove(); }
addEventListener('pointerdown', e => { if (!e.target.closest('#kmenu')) kMenuClose(); }, true);
addEventListener('keydown', e => { if (e.key === 'Escape') kMenuClose(); }, true); addEventListener('blur', kMenuClose); addEventListener('wheel', e => { if (!(e.target.closest && e.target.closest('#kmenu'))) kMenuClose(); }, { passive: true });
function tlFxToggle(c, t) { c.fx = c.fx || []; const e = c.fx.find(x => x.t === t); if (e && e.on !== false) c.fx = c.fx.filter(x => x !== e); else if (e) e.on = true; else c.fx.push({ t, on: true, a: 50, s: 50, ...fx2Defaults(t) }); }
function tlFrameFit(c, mode) {            // Fit: whole picture visible. Fill: no empty space. Stretch: squeezed to the frame exactly.
  const m = tlMediaOf(c), W = tlW(), H = tlH(), mw = m.w || W, mh = m.h || H, k0 = Math.min(W / mw, H / mh);
  for (const pr of ['pos', 'scale', 'scaleW', 'scaleH', 'rot']) delete c.kf[pr];
  c.p.pos = [W / 2, H / 2]; c.p.rot = 0; c.p.anchor = 'mc'; c.p.uniform = mode !== 'stretch';
  if (mode === 'fit') c.p.scale = 100; else if (mode === 'fill') c.p.scale = Math.round(Math.max(W / (mw * k0), H / (mh * k0)) * 10000) / 100;
  else { c.p.scaleW = Math.round(W / (mw * k0) * 10000) / 100; c.p.scaleH = Math.round(H / (mh * k0) * 10000) / 100; }
}
/* Link / Unlink: a video clip and its sound. Linked = they move together. */
function tlPartner(c) { return c && c.pair ? TL.clips.find(x => x.id === c.pair) || null : null; }
function tlLinkState(c) {            // 'embedded' (sound still inside the video clip) | 'linked' | 'unlinked' | null (nothing to link)
  const m = tlMediaOf(c) || {}; const pt = tlPartner(c);
  if (pt) return c.lk && c.lk === pt.lk ? 'linked' : 'unlinked';
  return m.kind === 'video' && m.audio && !c.audioOnly && !c.p.mute ? 'embedded' : null;
}
function tlSetLink(c, on) { const pt = tlPartner(c); if (!pt) return; tlPush(); if (on) c.lk = pt.lk = 'k' + (++TL.seq); else { delete c.lk; delete pt.lk; } tlChanged();
  toast(on ? 'Linked: the picture and its sound move together again.' : 'Unlinked: the picture and its sound now move separately.', 'ok'); }
function tlDetachAudio(c, linked) {
  const m = tlMediaOf(c); if (!m || m.kind !== 'video' || !m.audio || c.audioOnly) { toast('This clip has no sound of its own to detach.', 'bad'); return false; }
  if (c.p.mute) { toast('Its sound is already detached / muted.', 'bad'); return false; }
  const free = t => !TL.clips.some(x => x.track === t && x.start < c.start + c.dur && x.start + x.dur > c.start), tr = ['A1', 'A2'].find(free);
  if (!tr) { toast('A1 and A2 are both busy under this clip. Clear some room on an audio track first.', 'bad'); return false; }
  tlPush(); const a = tlNewClip(m, tr, c.start); Object.assign(a, { dur: c.dur, in: c.in, speed: c.speed, audioOnly: true }); a.p.volume = c.p.volume; a.p.fadeIn = c.p.fadeIn; a.p.fadeOut = c.p.fadeOut;
  if (c.kf.volume) { a.kf.volume = JSON.parse(JSON.stringify(c.kf.volume)); delete c.kf.volume; } if (c.curve) a.curve = JSON.parse(JSON.stringify(c.curve));
  c.p.mute = true; a.pair = c.id; c.pair = a.id; if (linked) { c.lk = a.lk = 'k' + (++TL.seq); }
  TL.clips.push(a); tlChanged(); toast(linked ? `Sound is now its own clip on <b>${tr}</b>, still <b>linked</b>: move one and the other follows. Right-click > Unlink to move them separately.` : `Sound detached to <b>${tr}</b>. The video clip is muted; move, trim or delete the audio clip on its own.`, 'ok'); return true;
}
function tlClipMenu(c, x, y) {
  if (!c) return; if (TL.sel !== c.id) { TL.sel = c.id; tlChanged(); }
  const m = tlMediaOf(c) || {}, vis = !c.audioOnly && m.kind !== 'audio', pic = vis && !c.text, has = t => !!tlFx(c, t), I = d => FXI(`<path d="${d}"/>`), ls = tlLinkState(c);
  const act = fn => () => { tlPush(); fn(); tlChanged(); };
  const sp = k => () => { tlPush(); const s0 = c.speed; tlSetSpeed(clamp(Math.round(c.speed * k * 100) / 100, 0.1, 5)); tlChanged(); toast(c.speed === s0 ? 'The speed could not change (no room, or no more footage).' : `Speed ${Math.round(c.speed * 100)}%: the clip is now ${(c.dur / FPS).toFixed(2)}s long.`, c.speed === s0 ? 'bad' : 'ok'); };
  const snd = !c.adj && (m.audio || m.kind === 'audio') && !c.p.mute, aOnly = !!c.audioOnly || m.kind === 'audio';
  const audio = !snd ? [] : [{ head: 'Audio' },
    ...TL_CHANS.map(o => ({ label: o[1], ic: I(o[0] === 'stereo' ? 'M4 9v6h3l4 3V6L7 9zM15 9c1.500 1 1.500 5 0 6M18 6c3.500 3 3.500 9 0 12' : o[0] === 'mono' ? 'M6 9v6h3l4 3V6L9 9zM17 9v6' : o[0] === 'left' ? 'M4 9v6h3l4 3V6L7 9zM20 12h-6M17 9l-3 3 3 3' : 'M13 9v6h3l4 3V6l-4 3zM4 12h6M7 9l3 3-3 3'),
      on: (c.p.chan || 'stereo') === o[0], run: act(() => { c.p.chan = o[0]; }) })),
    { html: `<span class="km-ic">${I('M4 12h16M12 7v10M7 9l-3 3 3 3M17 9l3 3-3 3')}</span><span>Pan</span><input type="range" min="-100" max="100" step="1" value="${Math.round(c.p.pan || 0)}"><b class="km-val"></b>`,
      init: row => { const sl = row.querySelector('input'), lab = row.querySelector('.km-val'), show = () => { const v = Math.round(c.p.pan || 0); lab.textContent = v === 0 ? 'centre' : v < 0 ? 'L ' + (-v) : 'R ' + v; }; show(); let pushed = false;
        sl.addEventListener('input', () => { if (!pushed) { tlPush(); pushed = true; } c.p.pan = Math.abs(+sl.value) <= 3 ? 0 : +sl.value; show(); TL.dirtyTL = true; });
        sl.addEventListener('change', () => { pushed = false; tlChanged(); }); sl.addEventListener('dblclick', () => { tlPush(); c.p.pan = 0; sl.value = 0; show(); tlChanged(); }); } },
    { label: 'Normalize to &minus;14 LUFS', ic: I('M4 18h16M7 18V9M12 18V5M17 18v-7'), on: !!c.p.gain, run: () => { tlRTab('ec'); $('#tl-s-audio').open = true; tlNormalize(c); } }, '-'];
  kMenu(x, y, [
    ...(aOnly ? audio : []),
    { label: 'Fit to Screen', ic: I('M4 7h16v10H4zM8 10h8v4H8z'), dis: !pic, run: act(() => tlFrameFit(c, 'fit')) },
    { label: 'Fill Screen', ic: I('M4 7h16v10H4zM2 5h20v14H2z'), dis: !pic, run: act(() => tlFrameFit(c, 'fill')) },
    { label: 'Stretch to Screen', ic: I('M4 7h16v10H4zM7 12h10M7 12l2-2M7 12l2 2M17 12l-2-2M17 12l-2 2'), dis: !pic, run: act(() => tlFrameFit(c, 'stretch')) }, '-',
    { label: 'Flip Horizontal', ic: I('M12 3v18M8 7l-4 5 4 5zM16 7l4 5-4 5z'), dis: !pic, on: has('mirror'), run: act(() => tlFxToggle(c, 'mirror')) },
    { label: 'Flip Vertical', ic: I('M3 12h18M7 8l5-4 5 4zM7 16l5 4 5-4z'), dis: !pic, on: has('flipv'), run: act(() => tlFxToggle(c, 'flipv')) },
    { label: 'Mirror', ic: I('M12 3v18M9 7H5v10h4M15 7h4v10h-4'), dis: !pic, on: has('kmirror'), run: act(() => tlFxToggle(c, 'kmirror')) },
    { label: 'Reset Transform', ic: I('M4 12a8 8 0 108-8M4 4v5h5'), dis: !vis, run: act(() => { for (const pr of ['pos', 'scale', 'scaleW', 'scaleH', 'rot']) delete c.kf[pr]; Object.assign(c.p, { pos: [tlW() / 2, tlH() / 2], scale: 100, scaleW: 100, scaleH: 100, uniform: true, rot: 0, anchor: 'mc' });
      if (c.fx) c.fx = c.fx.filter(e => !['mirror', 'flipv', 'kmirror'].includes(e.t)); if (c.mg) delete c.mg; }) }, '-',
    { label: 'Speed Up (1.5x)', ic: I('M4 6l8 6-8 6zM12 6l8 6-8 6z'), dis: !!c.text || m.kind === 'photo', run: sp(1.5) },
    { label: 'Slow Down (0.5x)', ic: I('M20 6l-8 6 8 6zM12 6l-8 6 8 6z'), dis: !!c.text || m.kind === 'photo', run: sp(0.5) }, '-',
    ...(aOnly ? [] : audio),
    { label: 'Detach Audio', ic: I('M4 10v4h4l5 4V6L8 10zM17 9l4 6M21 9l-4 6'), dis: !(m.kind === 'video' && m.audio && !c.audioOnly && !c.p.mute), run: () => tlDetachAudio(c) },
    { label: 'Link', ic: I('M9 15l6-6M10 6l1-1a4 4 0 016 6l-1 1M14 18l-1 1a4 4 0 01-6-6l1-1'), dis: ls !== 'unlinked', run: () => tlSetLink(c, true) },
    { label: 'Unlink', ic: I('M10 6l1-1a4 4 0 016 6l-1 1M14 18l-1 1a4 4 0 01-6-6l1-1M4 4l16 16'), dis: !(ls === 'linked' || ls === 'embedded'), run: () => { if (ls === 'embedded') tlDetachAudio(c, false); else tlSetLink(c, false); } }, '-',
    { label: 'Freeze Frame (5 s still here)', ic: I('M6 5v14M10 5v14M15 7h4v10h-4z'), key: keyLabel('freeze'), dis: !(m.kind === 'video' && !c.audioOnly && tlFrame() >= c.start && tlFrame() < c.start + c.dur), run: () => tlFreeze(c) },
    { label: 'Save Frame as PNG', ic: I('M4 5h16v14H4zM8 5l1-2h6l1 2M12 9a3 3 0 100 6 3 3 0 000-6'), dis: !(m.kind === 'video' && !c.audioOnly && tlFrame() >= c.start && tlFrame() < c.start + c.dur), run: () => tlSaveClipSnapshot(c, tlFrame()) },
    { label: 'Punch-In here', ic: I('M12 5v14M5 12h14'), dis: !vis, run: () => tlLibApply(c, 'pre:punch') },
    { label: 'Split at playhead', ic: I('M12 3v18M6 8l-3 4 3 4M18 8l3 4-3 4'), key: keyLabel('split'), dis: !(tlFrame() > c.start && tlFrame() < c.start + c.dur), run: () => { tlPush(); tlRazor(c, tlFrame()); tlChanged(); } },
    { label: 'Delete', ic: I('M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13'), key: 'Del', run: act(() => { TL.clips = TL.clips.filter(x => x.id !== c.id); TL.sel = null; }) },
    { label: 'Ripple Delete (close the gap)', ic: I('M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13M3 12h3M18 12h3'), key: 'Shift+Del', run: () => tlRippleDelete(c) }, '-',
    { label: 'Copy', ic: I('M8 8h11v11H8zM5 16V5h11'), key: 'Ctrl+C', run: () => tlClipKey('c') },
    { label: 'Paste at playhead', ic: I('M9 4h6v3H9zM6 6h12v14H6z'), key: 'Ctrl+V', run: () => tlClipKey('v') },
    { label: 'Duplicate', ic: I('M8 8h11v11H8zM5 16V5h11M13 11v5M10.5 13.5h5'), key: 'Ctrl+D', run: () => tlClipKey('d') }, '-',
    { label: 'Copy Attributes', ic: I('M6 4h9l3 3v13H6zM9 12h6M9 16h6'), run: () => tlCopyAttr(c) },
    { label: 'Paste Attributes', ic: I('M6 4h9l3 3v13H6zM9 13l2 2 4-4'), dis: !TLCB.attr, run: () => tlPasteAttr(c) },
  ].filter(it => it === '-' || it.head || it.html || !((aOnly || c.adj) && it.dis && /Screen|Flip|Mirror|Transform|Detach|Punch|^Link|^Unlink|Speed|Slow/.test(it.label))));
}
/* ---- clipboard: Ctrl+C / Ctrl+X / Ctrl+V / Ctrl+D, Ripple Delete (Shift+Del), Copy / Paste Attributes */
const TLCB = { clip: null, attr: null };
function tlFreeTrack(kind, s, e, prefer) {          // a track of that kind with nothing between s and e: the preferred one, else the lowest, else a new one
  const rows = (kind === 'V' ? tlVRows().slice().reverse() : tlARows()), free = tr => !TL.clips.some(c => c.track === tr && c.start < e && c.start + c.dur > s);
  if (prefer && rows.includes(prefer) && free(prefer)) return prefer;
  const hit = rows.find(free); if (hit) return hit;
  const n = rows.length; if (n >= (kind === 'V' ? TL_MAXV : TL_MAXA)) return null;
  tlSetRows(tlVRows().length + (kind === 'V' ? 1 : 0), tlARows().length + (kind === 'A' ? 1 : 0)); return kind + (n + 1);
}
function tlPlaceCopy(js, start, prefer) {
  const n = JSON.parse(js), tr = tlFreeTrack(n.track[0], start, start + n.dur, prefer || n.track); if (!tr) { toast('No free track for the copy (the track limit is reached).', 'bad'); return null; }
  n.id = 'c' + (++TL.seq); n.start = Math.max(0, start); n.track = tr; delete n.pair; TL.clips.push(n); TL.sel = n.id; return n;
}
function tlRippleDelete(c) {            // delete + close the gap: everything after it on its track moves left, and so do the linked partners of what moves (sound stays with its picture)
  tlPush(); const pr = tlPartner(c), gone = [c].concat(pr && pr.start === c.start && pr.dur === c.dur ? [pr] : []);
  TL.clips = TL.clips.filter(x => !gone.includes(x));
  const M = new Set(), add = (track, from) => { for (const x of TL.clips) if (x.track === track && x.start >= from && !M.has(x)) { M.add(x); const p = tlPartner(x); if (p && !M.has(p)) add(p.track, p.start); } };
  for (const g of gone) add(g.track, g.start + g.dur);
  let shift = c.dur;                                    // as far as every track lets it: a moved clip never runs into one that stays
  for (const tr of new Set([...M].map(x => x.track))) { const mv = [...M].filter(x => x.track === tr), lo = Math.min(...mv.map(x => x.start));
    const stay = TL.clips.filter(x => x.track === tr && !M.has(x) && x.start < lo + c.dur).reduce((m, x) => Math.max(m, x.start + x.dur), 0); shift = Math.min(shift, lo - stay); }
  shift = Math.max(0, shift); for (const x of M) x.start -= shift;
  TL.sel = null; tlChanged();
  toast(!M.size || shift === c.dur ? 'Ripple delete: the clip is gone and the gap is closed. Ctrl+Z undoes it.'
    : shift > 0 ? `Ripple delete: the gap closed by ${(shift / FPS).toFixed(2)} s, as far as it can without the linked sound and picture running into other clips.` : 'Clip deleted. The gap could not close without pulling linked sound and picture out of sync with other clips.', shift === c.dur || !M.size ? 'ok' : 'bad');
}
/* the copied clip also goes into Kiru's shared clipboard (a small file next to Kiru) together with what its media is, so it can be
   pasted into another project, or into a second Kiru window: there the media is added to the Project bin (found again by its path). */
const tlMediaDesc = m => m ? { name: m.name, kind: m.kind, size: m.size || 0, path: m.path || '', dur: m.dur, w: m.w, h: m.h, audio: !!m.audio, id: m.id || null, url: m.url || '', thumb: m.thumb || null, image: m.image || null, peakRate: m.peakRate || 0 } : null;
function kiruClipSend(o) { try { fetch('/api/clipboard', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...o, at: Date.now() }) }).catch(() => {}); } catch (e) {} }
async function kiruClipGet() { try { return await fetch('/api/clipboard').then(r => r.json()); } catch (e) { return {}; } }
async function tlPasteShared() {            // Ctrl+V on the Timeline
  const sh = await kiruClipGet(); let js = TLCB.clip, md = TLCB.media;
  if (sh && sh.kind === 'tl' && sh.clip && (!js || (sh.at || 0) > (TLCB.at || 0))) { js = sh.clip; md = sh.media || null; }
  if (!js) { toast('Nothing copied yet: select a clip and press Ctrl+C.', 'bad'); return; }
  const n = JSON.parse(js); let added = null;
  if (n.mid && md && !(TL.mediaById[n.mid] && TL.mediaById[n.mid].name === md.name)) {          // its media is not in this project: use the same file if it is here already, else add it
    let m = TL.media.find(x => x.name === md.name && (!md.size || !x.size || x.size === md.size) && x.kind === md.kind);
    if (!m) { let ok = false;
      try { const ck = await fetch('/api/project/check', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(md.kind === 'audio' ? { audios: [md.id].filter(Boolean) } : { clips: [md.id].filter(Boolean) }) }).then(r => r.json());
        ok = !!md.id && (md.kind === 'audio' ? ck.audios && ck.audios[md.id] : ck.clips && ck.clips[md.id] && ck.clips[md.id].status === 'ready'); } catch (e) {}
      m = Object.assign({}, md, { lid: 'm' + (++TL.seq), status: ok ? 'ready' : 'missing' });
      if (ok) { if (m.kind === 'photo') { m.img = new Image(); m.img.src = m.image || m.url; } if (m.thumb) { m.thumbImg = new Image(); m.thumbImg.src = m.thumb; m.thumbImg.onload = () => { TL.dirtyTL = true; }; }
        if (m.kind === 'audio' && !m.peaks) m.peaks = []; }
      else { m.id = null; m.url = ''; m.thumb = null; m.image = null; }
      TL.media.push(m); TL.mediaById[m.lid] = m; added = m; tlPaintBin(); }
    n.mid = m.lid;
  } else if (n.mid && !TL.mediaById[n.mid]) { toast('That clip belongs to another project and its media is not known here.', 'bad'); return; }
  tlPush(); if (tlPlaceCopy(JSON.stringify(n), tlFrame())) tlChanged();
  if (added) { toast(`Pasted from another project: <b>${esc(added.name)}</b> was added to the Project bin` + (added.status === 'missing' ? ' (looking for the file\u2026).' : '.'), 'ok'); if (added.status === 'missing') missAuto(); }
}
function tlClipKey(k) {
  const c = tlSelClip();
  if (k === 'v') { tlPasteShared(); return; }
  if (k === 'c' || k === 'x') { if (!c) { toast('Click a clip first.', 'bad'); return; } TLCB.clip = JSON.stringify(c); TLCB.media = tlMediaDesc(tlMediaOf(c)); TLCB.at = Date.now();
    kiruClipSend({ kind: 'tl', clip: TLCB.clip, media: c.mid ? TLCB.media : null });
    if (k === 'x') { tlPush(); TL.clips = TL.clips.filter(x => x !== c); TL.sel = null; tlChanged(); } toast(k === 'x' ? 'Clip cut. Ctrl+V pastes it at the playhead.' : 'Clip copied. Ctrl+V pastes it at the playhead.', 'ok'); return; }
  if (k === 'v') { if (!TLCB.clip) { toast('Nothing copied yet: select a clip and press Ctrl+C.', 'bad'); return; } tlPush(); if (tlPlaceCopy(TLCB.clip, tlFrame())) tlChanged(); return; }
  if (k === 'd') { if (!c) { toast('Click a clip first, then Ctrl+D duplicates it.', 'bad'); return; } tlPush(); if (tlPlaceCopy(JSON.stringify(c), c.start + c.dur, c.track)) { tlChanged(); toast('Duplicated right after the clip.', 'ok'); } }
}
/* Copy / Paste Attributes: the look and the motion of a clip, without its media */
function tlCopyAttr(c) { TLCB.attr = JSON.stringify({ p: c.p, kf: c.kf, ke: c.ke || {}, fx: c.fx || [], speed: c.speed, curve: c.curve || null, mo: c.mo || null, anim: c.anim || null, dur: c.dur });
  toast('Attributes copied: effects, colour, speed, keyframes, animation. Right-click another clip &gt; Paste Attributes.', 'ok'); }
function tlPasteAttr(c, quiet) {
  if (!TLCB.attr) return; tlPush(); const a = JSON.parse(TLCB.attr), m = tlMediaOf(c) || {}, vis = !c.audioOnly && m.kind !== 'audio';
  const keep = { bgr: c.p.bgr, mute: c.p.mute };
  if (vis && !c.text) { Object.assign(c.p, a.p, c.text ? {} : { bgr: keep.bgr }); c.fx = JSON.parse(JSON.stringify(a.fx)); }
  else if (c.text) { for (const k of ['pos', 'scale', 'rot', 'opacity', 'blend']) if (a.p[k] != null) c.p[k] = a.p[k]; }
  else { for (const k of ['volume', 'fadeIn', 'fadeOut', 'mute']) if (a.p[k] != null) c.p[k] = a.p[k]; }
  c.kf = {}; c.ke = {}; const sc = c.dur / Math.max(1, a.dur);          // keyframes keep their place along the clip, whatever its length
  for (const pr in a.kf) { if (!vis && pr !== 'volume') continue; c.kf[pr] = a.kf[pr].map(([k, v]) => [Math.min(c.dur - 1, Math.round(k * sc)), v]).filter((e, i, A) => !i || e[0] > A[i - 1][0]);
    if (a.ke[pr]) c.ke[pr] = Object.fromEntries(Object.entries(a.ke[pr]).map(([k, v]) => [Math.min(c.dur - 1, Math.round(k * sc)), v])); }
  if (vis && a.mo) c.mo = a.mo; else delete c.mo;
  if (c.text && a.anim) c.anim = a.anim;
  if (!c.text && m.kind !== 'photo') { if (a.curve && a.curve.on) c.curve = a.curve; else delete c.curve; if (a.speed !== c.speed) tlSetSpeed(clamp(a.speed, 0.1, 5)); }
  tlChanged(); if (!quiet) toast('Attributes pasted onto this clip. Ctrl+Z undoes it.', 'ok');
}
/* tracks: add / delete. Video tracks are numbered from the bottom (V1), so adding one in the middle renumbers the ones above it. */
function tlTrackInsert(kind, at) {            // at = the number the new track gets (existing tracks with that number or higher move up one)
  const n = (kind === 'V' ? tlVRows() : tlARows()).length; if (n >= (kind === 'V' ? TL_MAXV : TL_MAXA)) { toast(`That is the most ${kind === 'V' ? 'video' : 'audio'} tracks Kiru handles (${kind === 'V' ? TL_MAXV : TL_MAXA}).`, 'bad'); return false; }
  tlPush(); const ren = t => t[0] === kind && +t.slice(1) >= at ? kind + (+t.slice(1) + 1) : t;
  for (const c of TL.clips) c.track = ren(c.track);
  TL.tracks = Object.fromEntries(Object.entries(TL.tracks).map(([t, v]) => [ren(t), v]));
  tlSetRows(tlVRows().length + (kind === 'V' ? 1 : 0), tlARows().length + (kind === 'A' ? 1 : 0)); tlChanged(); tlAutosave();
  toast(`${kind === 'V' ? 'Video' : 'Audio'} track <b>${kind}${at}</b> added.`, 'ok'); return true;
}
function tlTrackDelete(tr) {
  const kind = tr[0], n = (kind === 'V' ? tlVRows() : tlARows()).length, cl = TL.clips.filter(c => c.track === tr);
  if (n <= 1) { toast(`A timeline needs at least one ${kind === 'V' ? 'video' : 'audio'} track.`, 'bad'); return false; }
  if (cl.length && !confirm(`Delete track ${tr}?\n\nIt has ${cl.length} clip${cl.length === 1 ? '' : 's'} on it. They are removed from the timeline (your files stay in the Project bin). Ctrl+Z brings them back.`)) return false;
  tlPush(); const at = +tr.slice(1), ren = t => t[0] === kind && +t.slice(1) > at ? kind + (+t.slice(1) - 1) : t;
  TL.clips = TL.clips.filter(c => c.track !== tr); for (const c of TL.clips) c.track = ren(c.track);
  if (TL.sel && !TL.clips.some(c => c.id === TL.sel)) TL.sel = null;
  TL.tracks = Object.fromEntries(Object.entries(TL.tracks).filter(([t]) => t !== tr).map(([t, v]) => [ren(t), v]));
  tlSetRows(tlVRows().length - (kind === 'V' ? 1 : 0), tlARows().length - (kind === 'A' ? 1 : 0)); tlChanged(); tlAutosave();
  toast(`Track <b>${tr}</b> deleted${cl.length ? ` with its ${cl.length} clip${cl.length === 1 ? '' : 's'}` : ''}.`, 'ok'); return true;
}
function tlTrackMenu(tr, x, y) {
  const I = d => FXI(`<path d="${d}"/>`), v = tlIsV(tr), at = +tr.slice(1), off = !!(TL.tracks[tr] || {}).off;
  kMenu(x, y, [
    { label: 'Add Video Track Above', ic: I('M4 15h16v5H4zM12 11V3M8 7l4-4 4 4'), run: () => tlTrackInsert('V', v ? at + 1 : tlVRows().length + 1) },
    { label: 'Add Video Track Below', ic: I('M4 4h16v5H4zM12 13v8M8 17l4 4 4-4'), run: () => tlTrackInsert('V', v ? at : 1) },
    { label: 'Add Audio Track', ic: I('M4 10v4h4l5 4V6L8 10zM17 9v6M20 12h-6'), run: () => tlTrackInsert('A', v ? tlARows().length + 1 : at + 1) }, '-',
    { label: tlTrk(tr).solo ? 'Solo Off' : `Solo ${tr}`, ic: I('M5 14a7 7 0 0114 0M5 14v4h3v-5M19 14v4h-3v-5'), on: !!tlTrk(tr).solo, run: () => { tlPush(); TL.tracks[tr] = { ...tlTrk(tr), solo: !tlTrk(tr).solo }; tlChanged(); } },
    { label: off ? (v ? 'Show Track' : 'Unmute Track') : (v ? 'Hide Track' : 'Mute Track'), ic: I(v ? 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 100 6 3 3 0 000-6z' : 'M4 10v4h4l5 4V6L8 10z'), run: () => { tlPush(); TL.tracks[tr] = { ...(TL.tracks[tr] || {}), off: !off }; tlChanged(); } },
    ...(v ? [] : [{ label: 'Auto-Duck to Video Audio', ic: I('M3 10v4h3l4 3V7L6 10zM14 9c2 1 2 5 0 6M17 6c4 3 4 9 0 12'), on: !!(TL.tracks[tr] || {}).duck,
      run: () => { tlPush(); TL.tracks[tr] = { ...(TL.tracks[tr] || {}), duck: !(TL.tracks[tr] || {}).duck }; tlChanged();
        tlMsg((TL.tracks[tr] || {}).duck ? `Auto-duck is on for ${tr}: while a video clip has sound, ${tr} drops by about 15 dB and comes back up when the video is quiet.` : `Auto-duck is off for ${tr}.`); } }]),
    { label: `Select All Clips on ${tr}`, ic: I('M4 6h16M4 12h16M4 18h16'), dis: !TL.clips.some(c => c.track === tr), run: () => { const c = tlTrackClips(tr)[0]; if (c) { TL.sel = c.id; tlChanged(); } } }, '-',
    { label: `Delete Track ${tr}`, ic: I('M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13'), dis: (v ? tlVRows() : tlARows()).length <= 1, run: () => tlTrackDelete(tr) },
  ]);
}
tlT.addEventListener('contextmenu', e => { e.preventDefault(); const r = tlT.getBoundingClientRect(), X = e.clientX - r.left, Y = e.clientY - r.top;
  if (X < TL_HDR) { const tr = tlRowAt(Y); if (tr) tlTrackMenu(tr, e.clientX, e.clientY); return; }
  const c = tlClipAt(X, Y); if (c) tlClipMenu(c, e.clientX, e.clientY); else { const tr = tlRowAt(Y); if (tr) tlTrackMenu(tr, e.clientX, e.clientY); } });
tlCv.addEventListener('contextmenu', e => { e.preventDefault();
  const r = tlCv.getBoundingClientRect(), fx = (e.clientX - r.left) / r.width * tlW(), fy = (e.clientY - r.top) / r.height * tlH(), f = tlFrame();
  const inside = c => { const q = tlQuad(c, f - c.start); let ins = false; for (let i = 0, j = 3; i < 4; j = i++) if ((q[i][1] > fy) !== (q[j][1] > fy) && fx < (q[j][0] - q[i][0]) * (fy - q[i][1]) / (q[j][1] - q[i][1]) + q[i][0]) ins = !ins; return ins; };
  const act = TL.clips.filter(c => tlIsV(c.track) && !tlHidden(c.track) && f >= c.start && f < c.start + c.dur).sort((a, b) => TL_ROWS.indexOf(a.track) - TL_ROWS.indexOf(b.track));
  const sel = tlSelClip(), c = (sel && act.includes(sel) && inside(sel)) ? sel : (act.find(inside) || (sel && act.includes(sel) ? sel : act[0]));
  if (c) tlClipMenu(c, e.clientX, e.clientY); else toast('Nothing is on screen at the playhead to right-click.', 'bad'); });
/* Active effects, in Effect Controls */
$('#tl-fx-on').insertAdjacentHTML('beforeend', `<details class="adv" id="tl-s-afx" open><summary>Effects <span class="tagc hidden" id="tl-afx-n"></span></summary><div class="advbody" id="tl-afx"></div></details>`);
$('#tl-s-afx').insertAdjacentHTML('beforebegin', `<details class="adv hidden" id="tl-frame-export"><summary>Transparent Frame Export</summary><div class="advbody"><div class="sub">Save the frame under the playhead as a full-resolution PNG. Existing clip alpha and background-removal matte are preserved.</div><label class="chk" style="margin:8px 0"><input type="checkbox" id="tl-frame-add"> Add the PNG as a separate image clip at the playhead</label><button class="btn sm primary" id="tl-frame-go">Export Frame as PNG…</button></div></details>`);
function tlPaintAfx(c) {
  tlPaintMg(c); tlPaintMoLib(c); tlPaintTrk(c); tlPaintLib(); const box = $('#tl-afx'), sec = $('#tl-s-afx'), ok = tlFxOk(c), m = c && tlMediaOf(c); sec.classList.toggle('hidden', !ok); $('#tl-frame-export').classList.toggle('hidden', !c || c.audioOnly || !m || m.kind !== 'video'); if (!ok) return;
  const L = c.fx || [], n = L.filter(e => e.on !== false).length; $('#tl-afx-n').textContent = n; $('#tl-afx-n').classList.toggle('hidden', !n);
  if (box.contains(document.activeElement) && document.activeElement.type === 'range' && box.dataset.sig === c.id + ':' + L.map(e => e.t).join()) {   // mid-drag: just the numbers
    L.forEach((e, i) => box.querySelectorAll(`[data-fv^="${i}:"]`).forEach(v => { v.textContent = Math.round(e[v.dataset.fv.split(':')[1]]) + '%'; })); return; }
  box.dataset.sig = c.id + ':' + L.map(e => e.t).join();
  box.innerHTML = L.length ? L.map((e, i) => { const d = TL_FXDEF[e.t]; if (!d) return '';
    return `<div class="fxact${e.on === false ? ' off' : ''}"><div class="fxact-h"><label class="switch"><input type="checkbox" data-fon="${i}"${e.on !== false ? ' checked' : ''}><span></span></label>${d[0]}<button class="x" data-fdel="${i}" title="Remove this effect">&#10005;</button></div>` +
      (e.t === 'gkey' ? `<div class="srow"><span class="sl" style="min-width:74px">Colour</span><input type="color" data-fcol="${i}" value="${/^#[0-9a-f]{6}$/i.test(e.col || '') ? e.col : '#00ff00'}" title="The colour that is removed"><button class="btn sm${TL.pickKey && TL.pickKey.id === c.id ? ' primary' : ''}" data-fpick="${i}" title="Then click the background in the picture: that colour is removed">&#128167; Eyedropper</button></div>` : '') +
      (e.t === 'posterize' ? `<div class="sub" style="margin:7px 0 5px">Samples per second · playback speed and clip length stay the same</div><div class="seg" style="flex-wrap:wrap">${[8,10,12,15,20].map(v => `<button class="btn sm${(+e.fps || 12) === v ? ' primary' : ''}" data-fps-preset="${i}:${v}">${v} FPS</button>`).join('')}</div><div class="srow"><span class="sl" style="min-width:74px">Custom FPS</span><input type="range" min="1" max="30" step="1" value="${clamp(+e.fps || 12, 1, 30)}" data-fps="${i}"><span class="val" data-fps-val="${i}">${clamp(+e.fps || 12, 1, 30)} FPS</span></div>` : '') +
      (e.t === 'mosaic' ? `<div class="srow"><span class="sl" style="min-width:74px">Block size</span><input type="range" min="2" max="96" step="1" value="${clamp(+e.block || 12, 2, 96)}" data-fblock="${i}"><span class="val" data-fblock-val="${i}">${clamp(+e.block || 12, 2, 96)} px</span></div>` : '') +
      (FX2_MODES[e.t] ? `<div class="srow"><span class="sl" style="min-width:74px">Style</span><div class="seg mini">${FX2_MODES[e.t].map(([v, n]) => `<button class="btn sm${(e.m || FX2_MODES[e.t][0][0]) === v ? ' primary' : ''}" data-fmode="${i}:${v}">${n}</button>`).join('')}</div></div>` : '') +
      (FX2_COLS[e.t] ? `<div class="srow"><span class="sl" style="min-width:74px">Colour</span>${FX2_COLS[e.t].map((dc, q) => `<label class="sub" style="display:inline-flex;align-items:center;gap:5px;margin-right:10px">${FX2_COLNAMES[e.t][q]} <input type="color" data-fcol${q ? '2' : ''}="${i}" value="${/^#[0-9a-f]{6}$/i.test(e[q ? 'col2' : 'col'] || '') ? e[q ? 'col2' : 'col'] : dc}"></label>`).join('')}</div>` : '') +
      d[2].map((lab, j) => { const key = ['a', 's', 'sp'][j]; if (!lab) return ''; if (e[key] == null) e[key] = key === 'sp' ? 50 : 0; return `<div class="srow"><span class="sl" style="min-width:74px"${key === 'sp' ? ' title="Takes the green (or blue) glow of the screen off the edges, skin and hair of what is left. 0 = off."' : ''}>${lab}</span><input type="range" min="0" max="100" step="1" value="${Math.round(e[key])}" data-fk="${i}:${key}"><span class="val" data-fv="${i}:${key}">${Math.round(e[key])}%</span></div>`; }).join('') + '</div>'; }).join('')
    : `<div class="tl-fxnote">No effects on this clip yet. Open the <b>Effects</b> tab and drag one onto the clip.</div><button class="btn sm" id="tl-afx-open">Open the Effects Library</button>`;
}
$('#tl-afx').addEventListener('input', e => { const c = tlSelClip(), k = e.target.dataset.fk;
  if (c && e.target.dataset.fps != null) { if (!TL.fxEdit) { tlPush(); TL.fxEdit = true; } const i = +e.target.dataset.fps, fps = clamp(Math.round(+e.target.value || 12), 1, FPS); c.fx[i].fps = fps; const v = $('#tl-afx').querySelector(`[data-fps-val="${i}"]`); if (v) v.textContent = fps + ' FPS'; $('#tl-afx').querySelectorAll(`[data-fps-preset^="${i}:"]`).forEach(b => b.classList.toggle('primary', +b.dataset.fpsPreset.split(':')[1] === fps)); TL.dirtyTL = true; return; }
  if (c && e.target.dataset.fblock != null) { if (!TL.fxEdit) { tlPush(); TL.fxEdit = true; } const i = +e.target.dataset.fblock, block = clamp(Math.round(+e.target.value || 12), 2, 96); c.fx[i].block = block; const v = $('#tl-afx').querySelector(`[data-fblock-val="${i}"]`); if (v) v.textContent = block + ' px'; TL.dirtyTL = true; return; }
  if (c && e.target.dataset.fcol != null) { if (!TL.fxEdit) { tlPush(); TL.fxEdit = true; } c.fx[+e.target.dataset.fcol].col = e.target.value; TL.dirtyTL = true; return; }
  if (c && e.target.dataset.fcol2 != null) { if (!TL.fxEdit) { tlPush(); TL.fxEdit = true; } c.fx[+e.target.dataset.fcol2].col2 = e.target.value; TL.dirtyTL = true; return; }
  if (!c || !k) return; const [i, key] = k.split(':'); if (!TL.fxEdit) { tlPush(); TL.fxEdit = true; } c.fx[+i][key] = +e.target.value; TL.dirtyTL = true; tlPaintAfx(c); });
$('#tl-afx').addEventListener('change', e => { TL.fxEdit = false; const c = tlSelClip(); if (!c) return;
  if (e.target.dataset.fps != null || e.target.dataset.fblock != null) { tlChanged(); return; }
  if (e.target.dataset.fon != null) { tlPush(); c.fx[+e.target.dataset.fon].on = e.target.checked; $('#tl-afx').dataset.sig = ''; tlChanged(); } });
$('#tl-afx').addEventListener('click', e => { const c = tlSelClip(); if (e.target.id === 'tl-afx-open') { tlRTab('lib'); return; }
  if (e.target.id === 'tl-frame-go') { tlExportFrame(); return; }
  { const mb = e.target.closest('[data-fmode]'); if (mb && c) { const [i, v] = mb.dataset.fmode.split(':'); tlPush(); c.fx[+i].m = v; $('#tl-afx').dataset.sig = ''; tlChanged(); return; } }
  const preset = e.target.closest('[data-fps-preset]'); if (preset && c) { const [i, fps] = preset.dataset.fpsPreset.split(':').map(Number); tlPush(); c.fx[i].fps = fps; $('#tl-afx').dataset.sig = ''; tlChanged(); return; }
  { const pk = e.target.closest('[data-fpick]'); if (pk && c) { TL.pickKey = TL.pickKey ? null : { id: c.id, i: +pk.dataset.fpick }; tlCv.classList.toggle('picking', !!TL.pickKey); $('#tl-afx').dataset.sig = ''; tlPaintAfx(c);
      if (TL.pickKey) toast('Click the colour to remove (the green background) in the picture.', 'ok'); return; } } const d = e.target.closest('[data-fdel]'); if (!c || !d) return; tlPush(); c.fx.splice(+d.dataset.fdel, 1); tlChanged(); });
async function tlSaveFramePng(blob, filename) {
  const api = window.pywebview && window.pywebview.api;
  if (api && api.save_frame_png) {
    const bytes = new Uint8Array(await blob.arrayBuffer()); let binary = ''; const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
    const path = await api.save_frame_png(btoa(binary), filename); if (!path) throw new DOMException('Save cancelled', 'AbortError'); return path;
  }
  if (typeof window.showSaveFilePicker === 'function') {
    const handle = await window.showSaveFilePicker({ suggestedName: filename, types: [{ description: 'PNG image', accept: { 'image/png': ['.png'] } }] });
    const writer = await handle.createWritable(); await writer.write(blob); await writer.close(); return handle.name;
  }
  const url = URL.createObjectURL(blob), a = document.createElement('a'); a.href = url; a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(url), 30000); return filename;
}
async function tlCaptureFramePng(c, frame) {
  const m = tlMediaOf(c);
  if (!m || m.kind !== 'video' || c.audioOnly || frame < c.start || frame >= c.start + c.dur) throw new Error('Put the playhead on a frame inside a video clip.');
  const k = frame - c.start, p = tlFx(c, 'posterize');
  const sample = p ? Math.floor(k * p.fps / FPS) : k;
  const sampleLocal = p ? sample * FPS / p.fps : k;
  const effectFrame = p ? Math.floor(sample * FPS / p.fps) : k;
  const t = clamp(tlSrcTime(c, (c.start + sampleLocal) / FPS + 0.5 / FPS), 0, Math.max(0, m.dur - 0.5 / FPS));
  const r = await fetch(`/api/clip/${encodeURIComponent(m.id)}/frame.png`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ t, bgr: c.p.bgr || null }) });
  if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.error || 'Kiru could not extract that frame.'); }
  let blob = await r.blob(); if (blob.type !== 'image/png') throw new Error('The frame export did not return a PNG.');
  blob = await tlSnapshotWithPreviewLook(c, effectFrame, blob);
  return { blob, media: m, filename: `${((m.name || 'frame').replace(/\.[^.]+$/, '').replace(/[^a-z0-9._-]+/gi, '_').slice(0, 60) || 'frame')}_frame_${frame}.png` };
}
async function tlSnapshotWithPreviewLook(c, frame, blob) {
  const fx = (c.fx || []).some(e => e && e.on !== false && TL_FXSRC.includes(e.t));
  const p = c.p || {}, grade = p.grade,
    hasLook = fx || !!grade || !!p.hue || !!p.sat || !!p.bri;
  // An untouched clip keeps the source PNG byte-for-byte; canvas decode/encode
  // is only needed when Kiru has a preview look to reproduce.
  if (!hasLook) return blob;
  const image = await createImageBitmap(blob);
  try {
    let src = image;
    if (fx) src = tlFxSource(c, frame, src, true);
    const gr = grade, lut = gr && grLut(gr, false);
    let colF = (p.hue ? `hue-rotate(${p.hue}deg) ` : '') + (p.sat ? `saturate(${100 + p.sat}%) ` : '') +
      (p.bri ? `brightness(${100 + p.bri}%) ` : '') + (gr ? tlGradeFilter(c) + ' ' : '');
    if (lut) { src = lutCanvas(src, lut, colF.trim(), true); colF = ''; }
    const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
    const ctx = canvas.getContext('2d'); ctx.imageSmoothingQuality = 'high'; ctx.filter = colF.trim() || 'none';
    ctx.drawImage(src, 0, 0, canvas.width, canvas.height); ctx.filter = 'none';
    const result = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    if (!result) throw new Error('Kiru could not encode the processed frame as a PNG.');
    return result;
  } finally { image.close(); }
}
async function tlSaveClipSnapshot(c, frame, add = false, button = null) {
  if (!c) { toast('Put the playhead on a video clip to save a frame as PNG.', 'bad'); return; }
  if (TL.playing) tlPause();
  const busy = button || $('#tl-snapshot'); if (busy) busy.disabled = true;
  try {
    const { blob, filename } = await tlCaptureFramePng(c, frame);
    const saved = await tlSaveFramePng(blob, filename);
    if (add) {
      const before = new Set(TL.media), file = new File([blob], filename, { type: 'image/png' }); if (typeof saved === 'string' && /[\\/]/.test(saved)) file.localPath = saved; await tlImport([file]);
      const image = TL.media.find(x => !before.has(x) && x.kind === 'photo' && x.status === 'ready');
      if (!image) throw new Error(`Saved ${filename}, but Kiru could not import it for the timeline.`);
      const duration = 5 * FPS, track = tlFreeTrack('V', frame, frame + duration);
      if (!track) throw new Error(`Saved ${filename}, but there is no free video track at the playhead.`);
      const placed = tlDropMedia(image.lid, track, frame); if (placed) toast(`Saved <b>${esc(filename)}</b> and added it as a separate image clip on ${track}.`, 'ok');
    } else toast(`Saved transparent frame PNG: <b>${esc(String(saved).split(/[\\/]/).pop())}</b>.`, 'ok');
  } catch (e) { if (e.name !== 'AbortError') toast('Frame export failed: ' + esc(e.message || String(e)), 'bad'); }
  finally { if (busy) busy.disabled = false; }
}
async function tlExportFrame() {
  const c = tlSelClip(), frame = tlFrame();
  if (!c || !tlMediaOf(c) || tlMediaOf(c).kind !== 'video' || c.audioOnly || frame < c.start || frame >= c.start + c.dur) { toast('Select a video clip and put the playhead on a frame inside it.', 'bad'); return; }
  return tlSaveClipSnapshot(c, frame, $('#tl-frame-add').checked, $('#tl-frame-go'));
}
function tlSnapshotTarget(frame) {
  const valid = c => { const m = tlMediaOf(c); return !!(m && m.kind === 'video' && !c.audioOnly && frame >= c.start && frame < c.start + c.dur); };
  const selected = tlSelClip(); if (selected && valid(selected)) return selected;
  return TL.clips.filter(valid).sort((a, b) => (+String(b.track).slice(1) || 0) - (+String(a.track).slice(1) || 0)).at(0) || null;
}
$('#tl-frame-go').addEventListener('click', tlExportFrame);
$('#tl-snapshot').addEventListener('click', () => tlSaveClipSnapshot(tlSnapshotTarget(tlFrame()), tlFrame()));
/* the picture effects on the preview (same order + numbers as tl_fx_source) */
const tlFxC = [0, 1, 2].map(() => document.createElement('canvas'));
let tlNoise = null, tlLeak = {}, tlMosaic = null;
function tlFxSource(c, k, src, fullResolution = false) { TLFX_K = k; try { return tlFxSource0(c, k, src, fullResolution); } finally { TLFX_K = null; } }
function tlFxSource0(c, k, src, fullResolution) {
  if (!c.fx || !c.fx.length || !TL_FXSRC.some(t => tlFx(c, t))) return src;
  const sw0 = src.videoWidth || src.naturalWidth || src.width, sh0 = src.videoHeight || src.naturalHeight || src.height; if (!sw0 || !sh0) return src;
  const m = c._m || tlMediaOf(c), w = Math.min(fullResolution ? sw0 : 960, sw0), h = Math.max(2, Math.round(w * sh0 / sw0)), mw = m.w || sw0, mh = m.h || sh0, r = w / mw;
  for (const cv of tlFxC) if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  let A = tlFxC[0], B = tlFxC[1]; const tmp = tlFxC[2], tx = tmp.getContext('2d');
  const fresh = cv => { const x = cv.getContext('2d'); x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = 'source-over'; x.filter = 'none'; x.clearRect(0, 0, w, h); return x; };
  const flip = () => { [A, B] = [B, A]; return fresh(A); };           // A = the new target, B = the picture so far
  let x = fresh(A);
  const fH = tlFx(c, 'mirror'), fV = tlFx(c, 'flipv');
  if (fH || fV) { x.translate(fH ? w : 0, fV ? h : 0); x.scale(fH ? -1 : 1, fV ? -1 : 1); }
  x.drawImage(src, 0, 0, w, h); x.setTransform(1, 0, 0, 1, 0, 0);
  { const gk = !c.adj && tlFx(c, 'gkey');          // Green Screen: the same distance + ramp as FFmpeg's colorkey
    if (gk) { const e0 = c.fx.find(q => q.t === 'gkey'), col = /^#[0-9a-f]{6}$/i.test(e0.col || '') ? e0.col : '#00ff00', kr = parseInt(col.slice(1, 3), 16), kg = parseInt(col.slice(3, 5), 16), kb = parseInt(col.slice(5, 7), 16);
      const sim = 0.02 + gk.a * 0.58, bl = gk.s * 0.40, id = x.getImageData(0, 0, w, h), d = id.data, n3 = 255 * 255 * 3;
      for (let i = 0; i < d.length; i += 4) { const dr = d[i] - kr, dg = d[i + 1] - kg, db = d[i + 2] - kb, diff = Math.sqrt((dr * dr + dg * dg + db * db) / n3);
        const al = bl > 0.0001 ? Math.max(0, Math.min(1, (diff - sim) / bl)) : diff > sim ? 1 : 0; if (al < 1) d[i + 3] = d[i + 3] * al; }
      const sp = (e0.sp || 0) / 100;          // Spill Suppression: the same sum as FFmpeg's despill (mix 0.5)
      if (sp > 0 && Math.max(kg, kb) > kr) { const G = kg >= kb ? 1 : 2, O = kg >= kb ? 2 : 1;
        for (let i = 0; i < d.length; i += 4) { const sm = d[i + G] - (d[i] + d[i + O]) / 2; if (sm > 0) d[i + G] = Math.max(0, Math.trunc(d[i + G] - sm * sp)); } }
      x.putImageData(id, 0, 0); } }
  if (tlFx(c, 'kmirror')) { x = flip(); const hw = Math.max(1, Math.floor(mw / 2)) * r;       // Mirror: the left half reflected onto the right
    x.drawImage(B, 0, 0, hw, h, 0, 0, w / 2, h); x.translate(w, 0); x.scale(-1, 1); x.drawImage(B, 0, 0, hw, h, 0, 0, w / 2, h); x.setTransform(1, 0, 0, 1, 0, 0); }
  if (FX2_GEO.some(t => tlFx(c, t))) { tlFx2Geo(c, k, A, w, h, mw, mh, r); x = A.getContext('2d'); x.setTransform(1, 0, 0, 1, 0, 0); }
  let f;
  // Keep the post-key alpha as the authoritative matte. Pixel/color stylizers
  // may resample or composite RGB, but must not change its soft edges.
  const ad = A.getContext('2d').getImageData(0, 0, w, h).data, preservedAlpha = new Uint8ClampedArray(ad.length / 4);
  for (let i = 0, j = 0; i < ad.length; i += 4, j++) preservedAlpha[j] = ad[i + 3];
  f = tlFx(c, 'mosaic');
  if (f && f.a > 0) { const blockPx = Math.max(1, f.block * r), bw = Math.max(1, Math.ceil(w / blockPx)), bh = Math.max(1, Math.ceil(h / blockPx));
    if (!tlMosaic) tlMosaic = document.createElement('canvas');
    if (tlMosaic.width !== bw || tlMosaic.height !== bh) { tlMosaic.width = bw; tlMosaic.height = bh; }
    const mc = tlMosaic.getContext('2d'); mc.setTransform(1, 0, 0, 1, 0, 0); mc.globalAlpha = 1; mc.globalCompositeOperation = 'source-over'; mc.clearRect(0, 0, bw, bh); mc.imageSmoothingEnabled = true;
    let hw = w, hh = h, hs = A;                       // halved step by step, so every block is the average of its pixels (as in the export), not one of them
    while (hw / 2 >= bw && hh / 2 >= bh) { const nw = Math.max(bw, Math.round(hw / 2)), nh = Math.max(bh, Math.round(hh / 2)); tx.setTransform(1, 0, 0, 1, 0, 0); tx.globalAlpha = 1; tx.globalCompositeOperation = 'copy'; tx.imageSmoothingEnabled = true; tx.drawImage(hs, 0, 0, hw, hh, 0, 0, nw, nh); hs = tmp; hw = nw; hh = nh; }
    mc.drawImage(hs, 0, 0, hw, hh, 0, 0, bw, bh);
    const px = tmp.getContext('2d'); px.setTransform(1, 0, 0, 1, 0, 0); px.globalAlpha = 1; px.globalCompositeOperation = 'source-over'; px.clearRect(0, 0, w, h); px.imageSmoothingEnabled = false; px.drawImage(tlMosaic, 0, 0, w, h);
    const pix = px.getImageData(0, 0, w, h), src = A.getContext('2d').getImageData(0, 0, w, h), d = src.data, p = pix.data, amount = f.a;
    for (let i = 0; i < d.length; i += 4) for (let q = 0; q < 4; q++) d[i + q] = Math.round(d[i + q] * (1 - amount) + p[i + q] * amount);
    x = flip(); x.putImageData(src, 0, 0);
  }
  f = tlFx(c, 'zblur');
  if (f && f.a > 0) { x = flip(); x.drawImage(B, 0, 0); [3 / 7, 2 / 9, 1 / 10].forEach((al, j) => { const kz = 1 + f.a * 0.08 * (j + 1) / 3; x.globalAlpha = al; x.drawImage(B, (w - w * kz) / 2, (h - h * kz) / 2, w * kz, h * kz); }); x.globalAlpha = 1; }
  const shift = (rd, bd, gv) => { x = flip();
    for (const [col, dx, dy] of [['#ff0000', rd, 0], ['#00ff00', 0, gv], ['#0000ff', bd, 0]]) {
      tx.setTransform(1, 0, 0, 1, 0, 0); tx.globalCompositeOperation = 'source-over'; tx.clearRect(0, 0, w, h); tx.drawImage(B, 0, 0);
      tx.globalCompositeOperation = 'multiply'; tx.fillStyle = col; tx.fillRect(0, 0, w, h); tx.globalCompositeOperation = 'destination-in'; tx.drawImage(B, 0, 0);
      x.globalCompositeOperation = 'lighter'; x.drawImage(tmp, dx * r, dy * r); }
    x.globalCompositeOperation = 'source-over'; };
  f = tlFx(c, 'sharp');
  if (f && f.a > 0) { x = flip(); x.drawImage(B, 0, 0); const K = Math.max(1, Math.round(30 * f.a)), im = x.getImageData(0, 0, w, h), d = im.data, o = new Uint8ClampedArray(d), W4 = w * 4;   // = app.py: 3x3 unsharp kernel / 20
    for (let y = 1; y < h - 1; y++) for (let X = 1; X < w - 1; X++) { const i = y * W4 + X * 4; for (let q = 0; q < 3; q++) o[i + q] = ((20 + 4 * K) * d[i + q] - K * (d[i + q - 4] + d[i + q + 4] + d[i + q - W4] + d[i + q + W4])) / 20; }
    im.data.set(o); x.putImageData(im, 0, 0); }
  f = tlFx(c, 'rgb');
  if (f && f.a > 0) { const a = Math.max(1, Math.round(f.a * 0.02 * mw)); shift(-a, a, 0); }
  f = tlFx(c, 'chroma');
  if (f && f.a > 0) { const e = f.a * 0.012; x = flip();                 // red + green magnified a touch more than blue, from the centre
    for (const [col, kz] of [['#ff0000', 1 + 2 * e], ['#00ff00', 1 + e], ['#0000ff', 1]]) {
      tx.setTransform(1, 0, 0, 1, 0, 0); tx.globalCompositeOperation = 'source-over'; tx.clearRect(0, 0, w, h); tx.drawImage(B, 0, 0);
      tx.globalCompositeOperation = 'multiply'; tx.fillStyle = col; tx.fillRect(0, 0, w, h); tx.globalCompositeOperation = 'destination-in'; tx.drawImage(B, 0, 0);
      x.globalCompositeOperation = 'lighter'; x.drawImage(tmp, (w - w * kz) / 2, (h - h * kz) / 2, w * kz, h * kz); }
    x.globalCompositeOperation = 'source-over'; }
  f = tlFx(c, 'glitch');
  if (f && f.a > 0) { const a = Math.max(2, Math.round(f.a * 0.03 * mw)), a2 = Math.max(1, a >> 1), P = Math.max(8, Math.round(60 - f.s * 50));
    if (k % P < 4) { if (k % 2 === 0) shift(-a, a, 0); else shift(a2, -a2, Math.max(1, a2 >> 1)); } }
  f = tlFx(c, 'vhs');
  if (f && f.a > 0) { shift(-Math.max(1, Math.round(f.a * 0.006 * mw)), Math.max(1, Math.round(f.a * 0.006 * mw)), 0);
    x = flip(); x.filter = `saturate(${100 - 30 * f.a}%)`; x.drawImage(B, 0, 0); x.filter = 'none';
    if (!tlNoise) { tlNoise = document.createElement('canvas'); tlNoise.width = tlNoise.height = 256; const nx = tlNoise.getContext('2d'), d = nx.createImageData(256, 256);
      for (let i = 0; i < d.data.length; i += 4) { const v = Math.random() * 255; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 255; } nx.putImageData(d, 0, 0); }
    x.globalAlpha = 0.16 * f.a; x.globalCompositeOperation = 'overlay'; const ox = Math.random() * 256, oy = Math.random() * 256;
    for (let yy = -oy; yy < h; yy += 256) for (let xx = -ox; xx < w; xx += 256) x.drawImage(tlNoise, xx, yy);
    x.globalCompositeOperation = 'source-atop'; x.globalAlpha = 0.32 * f.a; x.fillStyle = '#000';
    const per = Math.max(2, Math.round(mh / 270)), th = Math.max(1, per >> 2); for (let yy = 0; yy < mh; yy += per) x.fillRect(0, yy * r, w, th * r);
    x.globalAlpha = 1; x.globalCompositeOperation = 'source-over'; }
  f = tlFx(c, 'bloom');
  if (f && f.a > 0) { x = flip(); x.drawImage(B, 0, 0); x.globalCompositeOperation = 'screen'; x.globalAlpha = 0.8 * f.a; x.filter = `blur(${(0.02 * w).toFixed(2)}px)`; x.drawImage(B, 0, 0);
    x.filter = 'none'; x.globalAlpha = 1; x.globalCompositeOperation = 'destination-in'; x.drawImage(B, 0, 0); x.globalCompositeOperation = 'source-over'; }
  f = tlFx(c, 'leak');
  if (f && f.a > 0) { const lh = Math.max(2, Math.round(480 * mh / mw / 2) * 2), key = '480x' + lh; let im = tlLeak[key];
    if (!im) { im = tlLeak[key] = new Image(); im.onload = () => { TL.dirtyTL = true; }; im.src = `/api/leak?w=480&h=${lh}`; }
    if (im.complete && im.naturalWidth) { const per = 6 - f.s * 5; x.globalAlpha = clamp(f.a * (0.5 - 0.5 * Math.cos(2 * Math.PI * (k / FPS) / per)), 0, 1); x.globalCompositeOperation = 'source-atop'; x.drawImage(im, 0, 0, w, h); x.globalAlpha = 1; x.globalCompositeOperation = 'source-over'; } }
  if (FX2_POST.some(t => tlFx(c, t))) { tlFx2Post(c, k, A, w, h, mw, mh, r); x = A.getContext('2d'); x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = 'source-over'; x.filter = 'none'; }
  f = tlFx(c, 'vig');
  if (f && f.a > 0) { x.save(); x.globalCompositeOperation = 'source-atop'; x.translate(w / 2, h / 2); x.scale(w / 2, h / 2);
    const gr = x.createRadialGradient(0, 0, 0, 0, 0, 1.41421); for (let i = 0; i <= 16; i++) gr.addColorStop(i / 16, `rgba(0,0,0,${(f.a * Math.pow(i / 16, 2.2)).toFixed(4)})`);
    x.fillStyle = gr; x.fillRect(-1, -1, 2, 2); x.restore(); }
  f = tlFx(c, 'bars');
  if (f && f.a > 0) { const bh = Math.max(1, Math.round(f.a * 0.18 * mh)) * r; x.fillStyle = '#000'; x.fillRect(0, 0, w, bh); x.fillRect(0, h - bh, w, bh); }
  if (preservedAlpha) { const out = A.getContext('2d').getImageData(0, 0, w, h), d = out.data; for (let i = 0, j = 0; i < d.length; i += 4, j++) d[i + 3] = preservedAlpha[j]; A.getContext('2d').putImageData(out, 0, 0); }
  return A;
}
/* --- Beat Sync: the selected cut's own picture */
$('#fx-box').insertAdjacentHTML('afterend', `<details class="adv" id="mo-cut-box"><summary>&#127916; Animation &middot; in / out <span class="tagc hidden" id="mo-cut-tag">on</span></summary><div class="advbody"><div class="sub">How this cut's picture arrives and leaves: slide, scale, fade or rotate, over black. Its overlays have their own Animation box.</div>${moBoxHTML('cut')}</div></details>`);
MO_REG.cut = { get: () => recOf(selSec()) || null, before: () => pushUndo(),
  local: () => { const s = selSec(); return s ? Math.round((S.t - S.a) * FPS - s.clipF0) : null; }, beats: () => { const s = selSec(); return s ? bsBeatsLocal(s.clipF0, Math.round(s.L)) : []; }, changed: rec => { $('#mo-cut-tag').classList.toggle('hidden', !moOn(rec.mo)); paintCutRow(selSec()); }, play: (rec, arg, ph) => moPlayCut(rec.mo, ph) };
/* --- Beat Sync: a text / picture layer (Overlays step) */
$('#go-anim').insertAdjacentHTML('afterend', `<div class="lbl">Animation &middot; in / out <span class="r sub">slide, scale, fade, rotate</span></div>${moBoxHTML('go')}`);
MO_REG.go = { get: () => goSel() || null, before: () => pushUndo(), changed: () => {},
  local: o => Math.round((S.t - S.a) * FPS - o.f0), beats: o => bsBeatsLocal(o.f0, o.f1 - o.f0), 
  play: (o, arg, ph) => { const P = moPhases(o.mo || MO0(), o.f1 - o.f0), p = ph === 'loop' ? null : P[ph] || P.in || P.out;
    if (!p) { if (moLoopOn(o.mo)) playRange(Math.max(S.a, S.a + o.f0 / FPS - 0.1), Math.min(S.b, S.a + o.f1 / FPS + 0.1)); return; } const a = S.a + (o.f0 + p.a) / FPS; playRange(Math.max(S.a, a - 0.3), Math.min(S.b, a + p.n / FPS + 0.5)); } };
