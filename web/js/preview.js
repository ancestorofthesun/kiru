/* --------------------------------------------------- Step 6: preview & render */
for (const k of ['song', 'clips']) $('#ga-' + k).addEventListener('input', e => {
  S.audio[k] = +e.target.value; $(`#ga-${k}-v`).textContent = S.audio[k] + '%'; gaMutePaint();
  if (S.phase === 'render') renderRenderPanel();
});
$('#rd-play').onclick = () => { pause(); S.t = timeLo(); play(); };
$('#rd-render').onclick = () => $('#btn-render').click();
/* the level of the clips' own sound: the Clips slider, or 0 while Mute clips is on */
function gaClipsLv() { return S.audio.mute ? 0 : (S.audio.clips == null ? 100 : S.audio.clips); }
function gaMutePaint() { const on = !!S.audio.mute; for (const id of ['btn-mclips', 'ga-mclips']) { const b = $('#' + id); if (b) b.classList.toggle('on', on); }
  const r = $('#ga-clips'); if (r) { r.disabled = on; $('#ga-clips-v').textContent = on ? 'muted' : S.audio.clips + '%'; } }
function gaMuteToggle() { S.audio.mute = !S.audio.mute; gaMutePaint(); if (S.phase === 'render') renderRenderPanel(); try { autosaveSoon(); } catch (e) {}
  toast(S.audio.mute ? '<b>Clips muted.</b> Only the song plays, in the preview and in the export. Click again to bring the clips back.' : 'Clip sound back on.', 'ok'); }
$('#btn-mclips').onclick = gaMuteToggle; $('#ga-mclips').onclick = gaMuteToggle;
function audioSummary() {
  let snd = 0, muted = 0;
  for (const s of S.sections) {
    const r = readyOf(s); if (!r) continue;
    for (const sl of slotsOf(S.sections.indexOf(s))) { if (sl.e.audio === false) continue; sl.gain > 0 ? snd++ : muted++; }
  }
  return `song ${S.audio.song}% \u00b7 clips ${S.audio.mute ? 'muted' : S.audio.clips + '%'}` + (gaClipsLv() > 0 ? ` \u00b7 ${snd} clip sound${snd === 1 ? '' : 's'} in the mix` + (muted ? `, ${muted} muted` : '') : ' (clip sound off)');
}
function renderRenderPanel() {
  paintExport();
  if (S.phase !== 'render' || !S.an) return;
  const used = usedMacros(), missing = used.filter(i => secsOfMacro(S.macros[i].id).some(s => !readyOf(s)));
  const isT = s => s.tout > 0 || s.ttype === 'glitch' || s.ttype === 'punch' || s.ttype === 'zsync' || !!CAM_TYPES[s.ttype] || (s.tflash && s.ttype);
  const slides = S.sections.filter(isT).length, pulses = S.sections.reduce((a, s) => a + s.beatsK.length, 0);
  const tcount = {}; S.sections.forEach(s => { if (isT(s)) { const k = s.ttype === 'none' || (OVERLAP[s.ttype] && !s.tout) ? 'none' : s.ttype; tcount[k] = (tcount[k] || 0) + 1; } });
  const nflash = S.sections.filter(s => s.tflash && s.ttype).length;
  const vel = S.sections.filter(s => readyOf(s) && (s.speed !== 1 || s.sync)), maxv = vel.reduce((a, s) => Math.max(a, s.speed), 0);
  const fast = vel.filter(s => s.speed > 16).length, nsync = vel.filter(s => s.sync).length;
  const row = (ok, title, txt) => `<div class="chk-row ${ok === true ? 'ok' : ok === false ? 'bad' : 'info'}"><span class="ic">${ok === true ? '✓' : ok === false ? '✕' : '•'}</span><div><b>${title}</b><div class="sub">${txt}</div></div></div>`;
  $('#rd-checks').innerHTML =
    row(true, 'Structure', `${S.macros.length} section${S.macros.length === 1 ? '' : 's'} · ${S.sections.length} cut${S.sections.length === 1 ? '' : 's'} · ${fmt2(S.b - S.a)} long`) +
    row(!missing.length, 'Clips', missing.length ? `${S.sections.filter(s => !readyOf(s)).length} cuts still need a video, in: ` + missing.map(i => esc(macroName(i))).join(', ') : `All ${S.sections.length} cuts have a video`) +
    row(null, 'Layout', ((n, d) => n + d ? [n ? `${n} triptych cut${n > 1 ? 's' : ''} (3 videos side by side)` : '', d ? `${d} duo cut${d > 1 ? 's' : ''} (2 side by side)` : '', `${S.sections.length - n - d} single`].filter(Boolean).join(' \u00b7 ') : `All ${S.sections.length} cuts use a single video`)(
      S.sections.filter(s => isTri(recOf(s)) && recOf(s).layout === 'tri').length, S.sections.filter(s => isTri(recOf(s)) && recOf(s).layout === 'duo').length)) +
    row(null, 'Overlays', S.govs.length ? `${S.govs.length} layer${S.govs.length > 1 ? 's' : ''} on top of the whole video (${S.govs.filter(o => o.t).length} text, ${S.govs.filter(o => !o.t).length} picture)` : 'None') +
    row(null, 'Pulse', S.pulse.on ? `${pulses} pulses · intensity ${S.pulse.intensity}% · heavy ${S.pulse.heavy ? 'on' : 'off'}` + (S.pulse.mblur ? ` · motion blur ${S.pulse.mblurAmt}%` : '') : 'Off') +
    row(null, 'Transitions', slides ? Object.entries(tcount).filter(([k]) => k !== 'none').map(([k, v]) => `${v} \u00d7 ${TRANS_NAME[k]}`).concat(nflash ? [`${nflash} with \u2737 Flash`] : []).join(' \u00b7 ') +
      ` \u00b7 speed ${(S.tlen / FPS).toFixed(2)}s` + (S.blur && Object.keys(tcount).some(k => SLIDE_T[k] || MOTION_T[k]) ? ' \u00b7 motion blur on' : '') : 'All hard cuts') +
    row(null, 'Intro', introActive() ? `Intro Sequence ${fmt(introFrames() / FPS)} · ${introCuts().length} cuts · ${introReady().length} clip${introReady().length > 1 ? 's' : ''} · whole video ${fmt(introFrames() / FPS + S.b - S.a)}` : S.intro.on ? 'Intro Sequence is on but has no clips (or no music before the selection), so it is skipped' : 'Off') +
    row(null, 'Polish', polishSummary()) +
    row(null, 'Audio', audioSummary()) +
    row(fast ? false : null, 'Speed', vel.length ? `${vel.length} cuts not at 1x` + (nsync ? ` (${nsync} synced to their cut)` : '') + ` · fastest ${maxv.toFixed(2)}x` + (fast ? ` · ${fast} above 16x: the preview can’t play that fast (the render is exact)` : '') : 'Off');
  $('#rd-render').disabled = missing.length > 0;
  $('#rd-note').textContent = S.sections.length > 20 ? `Big edit (${S.sections.length} cuts): it renders in parts of about 20 cuts and joins them losslessly — same result, less memory.` : '';
}


/* ------------------------------------------------------------------ pulse */
const pulseOn = $('#pulse-on'), pulseInt = $('#pulse-int'), pulseHeavy = $('#pulse-heavy'), pulseMb = $('#pulse-mblur'), pulseMbAmt = $('#pulse-mblur-amt');
function pulseToUI() {            // state -> the Pulse controls (after a template, a restored project...)
  pulseOn.checked = !!S.pulse.on; pulseInt.value = S.pulse.intensity; pulseHeavy.checked = !!S.pulse.heavy; pulseMb.checked = !!S.pulse.mblur; pulseMbAmt.value = S.pulse.mblurAmt; syncPulseUI();
}
function syncPulseUI() {
  S.pulse.on = pulseOn.checked; S.pulse.intensity = +pulseInt.value; S.pulse.heavy = pulseHeavy.checked;
  S.pulse.mblur = pulseMb.checked; S.pulse.mblurAmt = +pulseMbAmt.value;
  pulseHeavy.disabled = !S.pulse.on; pulseInt.disabled = !S.pulse.on; pulseMb.disabled = !S.pulse.on; pulseMbAmt.disabled = !S.pulse.on || !S.pulse.mblur;
  $('#pulse-val').textContent = S.pulse.intensity + '%';
  $('#pulse-mblur-val').textContent = S.pulse.mblurAmt + '%';
  const ind = $('#pulse-ind'); ind.textContent = 'Pulse ' + (S.pulse.on ? `on \u00b7 ${S.pulse.intensity}%` + (S.pulse.heavy ? ' \u00b7 heavy' : '') + (S.pulse.mblur ? ' \u00b7 blur' : '') : 'off');
  ind.classList.toggle('on', S.pulse.on);
  if (typeof renderPulsePanel === 'function' && S.phase === 'pulse') renderPulsePanel();
}
[pulseOn, pulseInt, pulseHeavy, pulseMb, pulseMbAmt].forEach(el => el.addEventListener('input', syncPulseUI));
syncPulseUI();
function pulseAt(s, g, noBeats) {
  const f = g - s.clipF0, I = S.pulse.intensity / 100;
  let z = 1, flash = 0, mb = 0, dark = 0;
  const sm = x => x * x * (3 - 2 * x);
  if (s.slowOut && s.zOut && f >= s.L - s.tout) z += SLOWMO_ZOOM * sm((f - (s.L - s.tout)) / s.tout);
  if (s.slowIn && s.zIn && f < s.tin) z += SLOWMO_ZOOM * (1 - sm(f / s.tin));
  const si = S.sections.indexOf(s), prev = S.sections[si - 1];
  const sm2 = x => x * x * (3 - 2 * x);
  if (s.ttype === 'punch' && si < S.sections.length - 1) {       // Zoom Punch: 100% -> 110% into the hard cut (eased, one motion)
    const tp = Math.max(2, Math.min(punchLen(S.tlen), s.L - 1)), A0 = s.L - tp;
    if (f >= A0) z += PUNCH_ZOOM * sm2((f - A0 + 1) / tp);
  }
  if (prev && prev.ttype === 'punch') { const hh = Math.max(2, Math.min(punchLen(S.tlen), s.L - 1)); if (f >= 0 && f < hh) z += PUNCH_ZOOM * (1 - sm2(f / hh)); }
  if (s.ttype === 'zsync' && si < S.sections.length - 1) {       // Zoom Punch Sync: deep zoom into the beat...
    const tp = Math.max(2, Math.min(S.tlen, s.L - 1)), A0 = s.L - tp;
    if (f >= A0) { const x = (f - A0 + 1) / tp, xp = (f - A0) / tp; z += ZSYNC_ZOOM * x * x * x;
      const a = Math.min(0.18, 0.35 * ZSYNC_ZOOM * (x * x * x - xp * xp * xp)); if (S.blur && a >= THUMP_LEVELS[0] * 0.75) mb = Math.max(mb, nearest(THUMP_LEVELS, a)); }
  }
  if (prev && prev.ttype === 'zsync') {                            // ...and the next clip snaps back out of it
    const hh = Math.max(2, Math.min(S.tlen, s.L - 1));
    if (f >= 0 && f < hh) { z += ZSYNC_ZOOM * Math.pow(1 - f / hh, 3);
      const a = Math.min(0.18, 0.35 * ZSYNC_ZOOM * (Math.pow(1 - f / hh, 3) - Math.pow(1 - (f + 1) / hh, 3))); if (S.blur && a >= THUMP_LEVELS[0] * 0.75) mb = Math.max(mb, nearest(THUMP_LEVELS, a)); }
  }
  if (!S.pulse.on || noBeats) return { z, flash, mb, dark };
  const FLK = [0.85, 0.55, 0.25], FAD = { '-2': 0.25, '-1': 0.6, '0': 0.9, '1': 0.6, '2': 0.3, '3': 0.1 };
  for (const b of s.beatsK) {
    const d = f - b.k, st = (b.str == null ? 100 : b.str) / 100;
    if (st <= 0) continue;
    if (b.kind === 'flicker') { if (d >= 0 && d < 3 && f >= 0 && f < s.L) flash = Math.max(flash, Math.round(Math.min(1, FLK[d] * st * I) * 100) / 100); continue; }
    if (b.kind === 'fade') { const a = FAD[String(d)]; if (a && f >= 0 && f < s.L) dark = Math.max(dark, Math.round(Math.min(1, a * st * I) * 100) / 100); continue; }
    if (b.kind === 'shake' || b.kind === 'spark' || b.kind === 'slam') continue;                      // (drawn on the finished frame: thumpAt)
    if (d < 0 || d >= PULSE_FRAMES) continue;
    const big = b.h && S.pulse.heavy;
    z += (big ? HEAVY_ZOOM : PULSE_ZOOM) * I * st * Math.pow(1 - d / PULSE_FRAMES, 2);
    if (big && d < FLASH_FRAMES) flash = Math.min(1, 0.85 * I);
    if (S.pulse.mblur && d < THUMP_BLUR_W.length && I > 0) {       // zoom blur (same levels as the render)
      const a = THUMP_BLUR_K * ((big ? HEAVY_ZOOM : PULSE_ZOOM) / PULSE_ZOOM) * st * I * (S.pulse.mblurAmt / 100) * THUMP_BLUR_W[d];
      if (a >= THUMP_LEVELS[0] * 0.75) mb = Math.max(mb, nearest(THUMP_LEVELS, a));
    }
  }
  return { z, flash, mb, dark };
}

/* --------------------------------------------- preview: sound of the clips */
let actx = null, songGain = null;
function startAudioGraph() {          // needs a click first (browser rule), so it starts on the first Play
  if (actx) { if (actx.state === 'suspended') actx.resume().catch(() => {}); return; }
  try {
    actx = new (window.AudioContext || window.webkitAudioContext)();
    songGain = actx.createGain(); actx.createMediaElementSource(audio).connect(songGain).connect(masterOut(actx)); audio.volume = 1; audApplyOut();
    for (const p of pool) attachGain(p);
  } catch (_) { actx = null; songGain = null; }
}
function attachGain(p) {
  try { p.gain = actx.createGain(); p.gain.gain.value = 0; actx.createMediaElementSource(p.v).connect(p.gain).connect(masterOut(actx)); p.v.muted = false; }
  catch (_) { p.gain = null; }
}
const poolMax = () => S.perf === 'high' ? 20 : S.fxLite ? 6 : 10;

/* --------------------------------------------- preview: pooled players */
let stage = $('#stage');
let W = stage.width, H = stage.height, OW = 1920, OH = 1080;    // preview size / output size
let fxSkipped = false;
/* GPU-friendly stage: opaque (no alpha blending with the page); High-Performance also asks for a
   low-latency "desynchronized" canvas. Context options are fixed at creation, so switching modes
   swaps in a fresh canvas element. */
const PERF_KEY = 'videoedit.perf';
try { S.perf = localStorage.getItem(PERF_KEY) === 'high' ? 'high' : 'standard'; } catch (_) {}
let sctx = stage.getContext('2d', { alpha: false, desynchronized: S.perf === 'high' });
function stageOn(ev, fn, opt) { (stageOn.L = stageOn.L || []).push([ev, fn, opt]); stage.addEventListener(ev, fn, opt); }
function rebuildStage() {
  const c = stage.cloneNode(false); stage.replaceWith(c); stage = c;
  for (const [ev, fn, opt] of stageOn.L || []) stage.addEventListener(ev, fn, opt);          // (a cloned canvas has no listeners: dragging on the preview must keep working)
  sctx = stage.getContext('2d', { alpha: false, desynchronized: S.perf === 'high' });
}
const pool = [];
let claims = new Map();
/* clip time with Slow-mo windows (mirrors time_map/clip_offset in the renderer) */
function clipMap(s, sp) {
  const L = s.L / FPS, t1 = s.slowIn ? s.tin / FPS : 0, t2 = s.slowOut ? L - s.tout / FPS : L + 3600;
  return { t1, t2, a1: s.slowIn ? sp * SLOWMO_RATE : sp, b: sp, a3: s.slowOut ? sp * SLOWMO_RATE : sp };
}
function clipOffset(m, tau) {
  if (tau < m.t1) return m.a1 * tau;
  if (tau < m.t2) return m.a1 * m.t1 + m.b * (tau - m.t1);
  return m.a1 * m.t1 + m.b * (m.t2 - m.t1) + m.a3 * (tau - m.t2);
}
function clipRate(m, tau) { return tau < m.t1 ? m.a1 : tau < m.t2 ? m.b : m.a3; }
/* Speed Graph: 4 nodes at 0, 1/3, 2/3, 1 of the cut, interpolated in log space; per-frame table (= renderer) */
const curveU = cv => cv.u && cv.u.length === cv.v.length ? cv.u : cv.v.map((_, i) => i / (cv.v.length - 1));
function curveSpeed(cv, u) {
  u = clamp(u, 0, 1); const U = curveU(cv); let seg = 0; while (seg < cv.v.length - 2 && u >= U[seg + 1]) seg++;
  const x = clamp((u - U[seg]) / Math.max(1e-9, U[seg + 1] - U[seg]), 0, 1), w = cv.ease ? x * x * (3 - 2 * x) : x;
  const a = Math.log2(cv.v[seg]), b = Math.log2(cv.v[seg + 1]); return Math.pow(2, a + (b - a) * w);
}
function curveTable(cv, L) {
  const r = [], O = [0];
  for (let k = 0; k < L; k++) { const x = curveSpeed(cv, (k + 0.5) / L); r.push(x); O.push(O[k] + x / FPS); }
  return { r, O };
}
function offsetS(s, sp, tau) {          // seconds of source used after tau seconds on screen
  if (!s.curve) return clipOffset(clipMap(s, sp), tau);
  const { r, O } = s.ctab, k = tau * FPS;
  if (k <= 0) return tau * r[0];
  const i = Math.min(r.length - 1, Math.floor(k)); return O[i] + (k - i) * r[i] / FPS;
}
function rateS(s, sp, tau) {
  if (!s.curve) return clipRate(clipMap(s, sp), tau);
  const r = s.ctab.r; return r[clamp(Math.floor(tau * FPS), 0, r.length - 1)];
}
/* ---- Optical flow in the preview: a slowed cut gets the same in-between frames the export makes (built in the
   background by /api/flow, into the cache the export reads), played one frame per frame of the cut */
const FLOWP = new Map();
function flowWant(s) {                 // -> { clip, times, mode, sig }: what this cut's clip shows on each of its frames (null = it plays at one speed, nothing to prepare)
  const r = readyOf(s); if (!r || r.tri || !r.e || !r.e.id || (r.e.kind && r.e.kind !== 'video' && r.e.kind !== 'gif')) return null;
  const sp = r.c.speed || 1, rec = recOf(s), slowed = s.curve ? Math.min(...s.curve.v) < 0.99 : sp < 0.99, cutOut = !!(rec && ((rec.bgr && rec.bgr.on) || (rec.co && rec.co.on)));
  let mode = cutOut || r.e.kind === 'gif' || !slowed ? 'step' : slowQ(); if (!s.curve && mode === 'step') return null;       // (one steady speed: the player does that by itself)
  const L = Math.round(s.L), D = r.e.dur || 0; if (L < 2 || D < 0.2) return null;
  const cs = D > 0.1 ? ((r.c.start % D) + D) % D : r.c.start, times = [];
  for (let k = 0; k < L; k++) times.push(cs + offsetS(s, sp, k / FPS));
  if (!s.curve && times[L - 1] >= D - 0.02) return null;                     // (one steady speed and it has to loop: the player does that)
  return { clip: r.e.id, times, mode, sig: r.e.id + '|' + times.map(x => x.toFixed(4)).join(',') };
}
const FLOWPG = Math.random().toString(36).slice(2, 10); let flowTurn = 0;
const flowGet = (w, mode) => { const st = w && FLOWP.get(mode + '|' + w.sig); return st && st.status === 'ready' ? { url: st.url, dur: w.times.length / FPS, mode } : null; };
function flowMark() {
  if (typeof HOLDV !== 'undefined' && HOLDV.i >= 0) { for (const s of S.sections) { s.flow = null; s.flowReq = null; s.flowSig = null; } return; }           // (while V is down)
  let changed = false;
  for (const s of S.sections) { const w = flowWant(s), sig = w ? w.mode + '|' + w.sig : null; if (sig !== s.flowSig && sig) changed = true; s.flowSig = sig; s.flowReq = w; s.flow = flowGet(w, w && w.mode) || flowGet(w, 'step'); }
  if (changed) flowTurn++;
  if (FLOWP.size > 600) { const keep = new Set(S.sections.flatMap(s => s.flowReq ? [s.flowReq.mode + '|' + s.flowReq.sig, 'step|' + s.flowReq.sig] : [])); for (const k of [...FLOWP.keys()]) if (!keep.has(k)) FLOWP.delete(k); }
  clearTimeout(flowMark.tm); flowMark.tm = setTimeout(flowTick, 350);
}
async function flowTick() {              // the quick copy of every cut first (real frames, so it plays smoothly at once), then the new frames; the cut you look at before the others
  let pending = false; const turn = flowTurn, sel = selSec(), L = S.sections.filter(s => s.flowReq).sort((a, b) => (b === sel) - (a === sel));
  for (const pass of ['step', 'best']) for (const s of L) { const w = s.flowReq; if (!w || turn !== flowTurn) continue; const mode = pass === 'step' ? 'step' : w.mode; if (pass === 'best' && mode === 'step') continue;
    const key = mode + '|' + w.sig, st = FLOWP.get(key); if (st && st.status !== 'processing') continue;
    try { const j = await (await fetch('/api/flow', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ clip: w.clip, times: w.times, mode, page: FLOWPG, turn }) })).json();
      FLOWP.set(key, j); if (j.status === 'processing') pending = true;
      if (j.status === 'ready' && s.flowReq === w) s.flow = flowGet(w, w.mode) || flowGet(w, 'step');
    } catch (e) { pending = true; } }
  if (pending && turn === flowTurn) { clearTimeout(flowMark.tm); flowMark.tm = setTimeout(flowTick, 500); }
}
function videoTime(s, t, r, e, start, ts, sp) {          // ts / sp: the pane's own timing (else the cut's)
  e = e || r.e;
  if (e.flow) return clamp((t - S.a) - s.clipF0 / FPS, 0, Math.max(0, e.dur - 1 / FPS));      // optical-flow frames: one per frame of the cut

  let vt = (start != null ? start : r.c.start) + offsetS(ts || s, sp || r.c.speed || 1, (t - S.a) - s.clipF0 / FPS);
  if (e.dur > 0.1) vt = ((vt % e.dur) + e.dur) % e.dur;
  return vt;
}
function sectionIndexAt(t) {
  const i = secAtFrame(Math.floor((t - S.a) * FPS + 1e-6));
  return i < 0 ? (t < S.a ? 0 : S.sections.length - 1) : i;
}
function activeAt(t) {
  const g = (t - S.a) * FPS, i = sectionIndexAt(t), secs = S.sections;
  for (const j of [i - 1, i]) {
    const s = secs[j]; if (!s || !s.tout) continue;
    if (g >= s.f1 - s.tout / 2 && g < s.f1 + s.tout / 2)
      return { idx: [j, j + 1], p: (g - (s.f1 - s.tout / 2)) / s.tout, type: s.ttype, T: s.tout, j: Math.floor(g - (s.f1 - s.tout / 2) + 1e-6) };
  }
  return { idx: [i] };
}
const plainSlot = (i, s, r) => ({ key: String(i), k: -1, e: r.e, start: r.c.start, ts: s, speed: r.c.speed || 1, gain: (recOf(s) || {}).mute ? 0 : ((recOf(s) || {}).vol == null ? 1 : recOf(s).vol / 100) });
const flowOnScreen = s => pool.some(p => { if (p.url !== s.flow.url) return false; if (vok(p.v)) p.seen = p.url; return p.seen === p.url; });
/* every video a cut shows: one, or one per triptych pane */
function slotsOf(i) {
  const s = S.sections[i], r = s && readyOf(s); if (!r) return [];
  return r.tri ? r.tri.map((pp, k) => pp && { key: i + ':' + k, k, e: pp.e, start: pp.start, gain: pp.mute ? 0 : pp.vol / 100, ts: pp.ts, speed: pp.speed }).filter(Boolean)
               : s.flow && !flowOnScreen(s) ? [plainSlot(i, s, r), { ...plainSlot(i, s, r), key: i + ':flow', k: -9, e: { ...r.e, url: s.flow.url, dur: s.flow.dur, flow: true, audio: false }, start: 0, speed: 1, gain: 0 }]      // still loading: the ordinary clip meanwhile
               : [{ key: String(i), k: -1, e: s.flow ? { ...r.e, url: s.flow.url, dur: s.flow.dur, flow: true } : r.e, start: s.flow ? 0 : r.c.start, ts: s, speed: s.flow ? 1 : r.c.speed || 1, gain: (recOf(s) || {}).mute ? 0 : ((recOf(s) || {}).vol == null ? 1 : recOf(s).vol / 100) }];
}
function claimPlayers(wanted) {
  const used = new Set(), out = new Map(), now = performance.now();
  for (const i of wanted) for (const sl of slotsOf(i)) {
    const s = S.sections[i], owner = s.key + ':' + sl.k;
    const url = sl.e.url, free = p => !used.has(p);
    let p = pool.find(p => free(p) && p.owner === owner && p.url === url)
         || pool.filter(p => free(p) && p.url === url).sort((x, y) => x.last - y.last)[0];
    if (!p && pool.length < poolMax()) {
      const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.preload = 'auto';
      $('#pv-pool').appendChild(v); p = { v, url: null, owner: null, last: 0 }; pool.push(p);
    }
    if (!p) p = pool.filter(free).sort((x, y) => x.last - y.last)[0];
    if (!p) continue;
    if (p.url !== url) { p.url = url; p.v.src = url; p.since = now; }
    else if (p.v.readyState < 1 && now - (p.since || 0) > (p.v.error ? 1500 : 10000)) { p.since = now; if (p.v.error && sl.e.flow) { for (const [k, st] of [...FLOWP]) if (st.url === url) FLOWP.delete(k); flowMark(); } p.v.src = url; p.v.load(); }        // a video that failed to load or got stuck is asked for again
    p.owner = owner; p.last = now; used.add(p); out.set(sl.key, { p, i, e: sl.e, start: sl.start, gain: sl.gain, ts: sl.ts || s, speed: sl.speed || 1 });
  }
  for (const p of pool) if (!used.has(p) && !p.v.paused) p.v.pause();
  return out;
}
function syncVideos(t, playing) {
  if (!S.sections.length) return;
  const A0 = activeAt(t), act = A0.idx, wanted = [...act], hp = S.perf === 'high';
  if (playing || hp) {        // High-Performance also keeps neighbours loaded while paused / scrubbing
    const ahead = hp ? 6 : 3;
    for (let j = act[act.length - 1] + 1; j < S.sections.length && wanted.length < act.length + ahead; j++) {
      const s = S.sections[j]; if (s.start - s.tin / 2 / FPS > t + (hp ? 3 : 1.2)) break; wanted.push(j);
    }
    if (hp && act[0] > 0) wanted.push(act[0] - 1);
  }
  claims = claimPlayers(wanted);
  const fade = j => A0.idx.length < 2 ? 1 : j === A0.idx[0] ? 1 - A0.p : A0.p;   // sound crossfades through a transition
  if (songGain) songGain.gain.value = S.audio.song / 100 * (S.audio.fin > 0 ? clamp((S.t - S.a) / S.audio.fin, 0, 1) : 1) * (S.audio.fout > 0 ? clamp((S.b - S.t) / S.audio.fout, 0, 1) : 1);
  for (const [, cl] of claims) {
    if (actx && !cl.p.gain) attachGain(cl.p);
    if (cl.p.gain) cl.p.gain.gain.value = playing && act.includes(cl.i) && cl.e.audio !== false ? cl.gain * (gaClipsLv() / 100) * fade(cl.i) : 0;
    const { p, i, e, start } = cl, s = S.sections[i], v = p.v, r = readyOf(s);
    if (v.readyState < 1) continue;
    const rate = cl.e.flow ? 1 : clamp(rateS(cl.ts, cl.speed, (t - S.a) - s.clipF0 / FPS), 0.0625, 16);
    if (Math.abs(v.playbackRate - rate) > (cl.ts && cl.ts.curve ? 0.09 * rate : 1e-3)) v.playbackRate = rate;            // (a speed graph: in small steps, or the player stutters)
    if (act.includes(i)) {
      const target = videoTime(s, t, r, e, start, cl.ts, cl.speed), diff = Math.abs(v.currentTime - target);
      if (playing) {
        if (v.paused) v.play().catch(() => {});
        if (diff > 0.2 * Math.max(1, rate) && diff < e.dur - 0.2) v.currentTime = target;
      } else {
        // paused: show exactly what the render puts on this frame (sampled at the frame's start, like FFmpeg)
        const tq = S.a + Math.floor((t - S.a) * FPS + 1e-6) / FPS, tg = videoTime(s, tq, r, e, start, cl.ts, cl.speed) + 0.0015;
        if (!v.paused) v.pause();
        if (Math.abs(v.currentTime - tg) > 0.003 && !v.seeking) v.currentTime = tg;
      }
    } else {
      if (!v.paused) v.pause();
      const target = videoTime(s, s.start - s.tin / 2 / FPS, r, e, start, cl.ts, cl.speed);
      if (Math.abs(v.currentTime - target) > 0.1 && !v.seeking) v.currentTime = target;
    }
  }
}
const vok = v => v && v.readyState >= 2 && v.videoWidth;
/* What a player shows right now. While it jumps to another frame there is nothing to draw for a moment: then its last picture stays up. */
function vpic(p) {
  const v = p.v;
  if (vok(v)) {
    const now = performance.now();
    if (!v.seeking && (p.kUrl !== p.url || (v.paused ? p.kT !== v.currentTime : now - p.kAt > 250))) {
      const k = Math.min(1, 960 / v.videoWidth), c = p.kCv || (p.kCv = document.createElement('canvas')), w = Math.max(2, Math.round(v.videoWidth * k)), h = Math.max(2, Math.round(v.videoHeight * k));
      if (c.width !== w || c.height !== h) { c.width = w; c.height = h; c.videoWidth = v.videoWidth; c.videoHeight = v.videoHeight; }
      try { const g = c.getContext('2d'); g.clearRect(0, 0, w, h); g.drawImage(v, 0, 0, w, h); p.kUrl = p.url; p.kT = v.currentTime; p.kAt = now; } catch (e) {}
    }
    return v;
  }
  return p.kCv && p.kUrl === p.url ? p.kCv : null;
}
/* one video into a box, with its fill mode (and mirrored for triptych side panes) */
/* off = [x, y] in -100..100: where the picture sits in the room it has (Crop: the part hanging over; Fit: inside its bars). = fill_filter's off */
const tfOff = tf => tf && (tf.ox || tf.oy) ? [tf.ox || 0, tf.oy || 0] : null;
let FREEPIC = false;      // a moving cut: its picture is drawn whole (not trimmed to the frame first), so a move or zoom shows the rest of it
function drawFit(v, fill, x, y, w, h, mirror, off) {
  const vw = v.videoWidth, vh = v.videoHeight; let dw = w, dh = h;
  if (fill !== 'stretch') { const k = fill === 'crop' ? Math.max(w / vw, h / vh) : Math.min(w / vw, h / vh); dw = vw * k; dh = vh * k; }
  sctx.save(); if (!FREEPIC) { sctx.beginPath(); sctx.rect(x, y, w, h); sctx.clip(); }
  sctx.translate(x + w / 2 + (off ? off[0] / 100 * Math.abs(dw - w) / 2 : 0), y + h / 2 + (off ? off[1] / 100 * Math.abs(dh - h) / 2 : 0)); if (mirror) sctx.scale(-1, 1);
  sctx.drawImage(v, -dw / 2, -dh / 2, dw, dh); sctx.restore();
}
/* the cut's picture, centred on (0,0): one video, or the 3 triptych panes (636 px + 6 px gaps, like the render) */
function drawLayout(i, r, g) {
  if (!r.tri) { const cl = claims.get(String(i)); const pic = cl && vpic(cl.p); if (!pic) return;
    const rec = recOf(S.sections[i]), url = !COFULL && rec && rec.bgr && rec.bgr.on && bgrUrl(r.e, rec.bgr);
    if (url) {                                 // background removal (the cached matte, same frame)
      const mv = matteEl(url); { const sf = S.sections[i], ta = (S.t - S.a) - sf.clipF0 / FPS, fl = !!cl.e.flow; let mt = cl.p.v.currentTime;
        if (fl) { mt = r.c.start + offsetS(sf, r.c.speed || 1, Math.floor(clamp(cl.p.v.currentTime, 0, 1e6) * FPS + 0.02) / FPS); const D = r.e.dur || 0; if (D > 0.1) mt = ((mt % D) + D) % D; }
        syncMatte(mv, mt, S.playing, fl ? rateS(sf, r.c.speed || 1, ta) : cl.p.v.playbackRate); }
      if (mv.readyState >= 2) {
        const out = bgrCompose(W, H, (cx, el) => drawFitCtx(cx, el, r.c.fill, 0, 0, W, H, tfOff(rec.tf)), pic, mv, rec.bgr, W / OW, cx => bsBgDraw(cx, rec.bgr, W, H));
        sctx.drawImage(out, -W / 2, -H / 2, W, H); return;
      }
    }
    drawFit(pic, r.c.fill, -W / 2, -H / 2, W, H, false, tfOff(rec && rec.tf)); return; }
  const geo = triGeom(recOf(S.sections[i]));
  if (geo.vert) {                              // Split: top pane + bottom pane, full width (like the render's vstack)
    const k = H / OH, s = S.sections[i]; let y = -H / 2;
    r.tri.forEach((pp, j) => {
      const ph = geo.h[j] * k, cl = pp && claims.get(i + ':' + j);
      if (cl && vpic(cl.p)) {
        sctx.save(); sctx.beginPath(); sctx.rect(-W / 2, y, W, ph); sctx.clip();
        if (tfOn(pp.tf)) { sctx.translate(0, y + ph / 2); tfBox(pp.tf, W, ph, s, g); drawFit(vpic(cl.p), pp.fill, -W / 2, -ph / 2, W, ph, pp.mirror, tfOff(pp.tf)); }
        else drawFit(vpic(cl.p), pp.fill, -W / 2, y, W, ph, pp.mirror, tfOff(pp.tf));
        sctx.restore();
      }
      y += ph;
    });
    return;
  }
  const k = W / OW;
  let x = -W / 2;
  const s = S.sections[i];
  r.tri.forEach((pp, j) => {
    const pw = geo.w[j] * k, cl = pp && claims.get(i + ':' + j);
    if (cl && vpic(cl.p)) {
      if (tfOn(pp.tf)) {                       // zoom / pan inside this pane only (clipped to it)
        sctx.save(); sctx.beginPath(); sctx.rect(x, -H / 2, pw, H); sctx.clip();
        sctx.translate(x + pw / 2, 0); tfBox(pp.tf, pw, H, s, g); drawFit(vpic(cl.p), pp.fill, -pw / 2, -H / 2, pw, H, pp.mirror, tfOff(pp.tf));
        sctx.restore();
      } else drawFit(vpic(cl.p), pp.fill, x, -H / 2, pw, H, pp.mirror, tfOff(pp.tf));
    }
    x += pw + geo.gap * k;
  });
}
/* Transform / Ken Burns: same maths as the renderer's zoompan (zoom about the pan point) */
function tfBox(tf, w, h, s, g) {          // same zoompan maths, in a w x h box centred on the origin
  const [zxp, zyp] = tfZ(tf), zm = Math.min(zxp, zyp) / 100;
  let z0 = zm, z1 = zm;
  if (tf.kb) { if (tf.dir === 'in') z1 = z0 * (1 + tf.amt / 100); else z0 = z0 * (1 + tf.amt / 100); }
  const q = clamp((g - s.clipF0) / Math.max(1, s.L - 1), 0, 1), k = (z0 + (z1 - z0) * q) / zm, px = tf.x / 100, py = tf.y / 100;
  const zx = zxp / 100 * k, zy = zyp / 100 * k;
  sctx.scale(zx, zy); sctx.translate(-(w - w / zx) * px / 2, -(h - h / zy) * py / 2);
}
function applyTransform(s, g) {
  const rec = recOf(s) || {}, tf = rec.tf; if (!tfOn(tf) || isTri(rec)) return;
  const [zxp, zyp] = tfZ(tf), zm = Math.min(zxp, zyp) / 100;        // uniform part + (lock off) extra stretch on one axis
  let z0 = zm, z1 = zm;
  if (tf.kb) { if (tf.dir === 'in') z1 = z0 * (1 + tf.amt / 100); else z0 = z0 * (1 + tf.amt / 100); }
  const q = clamp((g - s.clipF0) / Math.max(1, s.L - 1), 0, 1), k = (z0 + (z1 - z0) * q) / zm, px = tf.x / 100, py = tf.y / 100;
  const zx = zxp / 100 * k, zy = zyp / 100 * k;
  sctx.scale(zx, zy); sctx.translate(-(W - W / zx) * px / 2, -(H - H / zy) * py / 2);
}
