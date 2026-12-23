/* =================================================================== Beat Sync flow: Record Motion, Scratch, Copy Motion,
   Tap to Beat, Audio Visualizer */
const SHAKE_FRAMES = 10, SPARK_N = 12, SPARK_RINGS = [[10, 0.55, 0.0], [14, 0.85, 0.7], [18, 1.15, 1.9]];
const flowSec = () => { const s = selSec(); return s && recOf(s) ? s : null; };
const flowT0 = s => S.a + s.f0 / FPS, flowT1 = s => S.a + s.f1 / FPS, flowN = s => Math.max(1, Math.round(s.L));
const flowK = s => clamp(Math.round((S.t - S.a) * FPS - s.clipF0), 0, flowN(s) - 1);
const RM = { on: false, key: null, cur: null, drag: null, scr: null }, SCR = { on: false, tm: 0 };
let MO_CLIP = null;
function moRecOf(s, make) { const rec = recOf(s), N = flowN(s); if (!rec) return null;
  let R = rec.mo && rec.mo.raw && rec.mo.raw.rec;
  if ((!R || R.dx.length !== N) && make) { rec.mo = rec.mo || {}; rec.mo.raw = rec.mo.raw || {};
    R = rec.mo.raw.rec = R && R.dx.length ? moResample(R, N) : { dx: new Array(N).fill(0), dy: new Array(N).fill(0), sc: new Array(N).fill(1), rot: new Array(N).fill(0) }; }
  return R || null; }
function moResample(R, N) { const o = {}, m = R.dx.length; for (const ch of ['dx', 'dy', 'sc', 'rot']) { const a = R[ch] || []; o[ch] = Array.from({ length: N }, (_, i) => { const p = m > 1 ? i / Math.max(1, N - 1) * (m - 1) : 0, i0 = Math.floor(p), f = p - i0, v0 = +a[i0] || (ch === 'sc' ? 1 : 0), v1 = a[Math.min(m - 1, i0 + 1)]; return Math.round((v0 + ((v1 == null ? v0 : +v1) - v0) * f) * 10000) / 10000; }); } o.n = N; return o; }
function flowPaint() {
  const s = flowSec(), rec = s && recOf(s), R = rec && rec.mo && rec.mo.raw && rec.mo.raw.rec, has = !!(R && R.dx.length);
  $('#cl-flow').classList.toggle('hidden', !s);
  $('#mo-tag').classList.toggle('hidden', !has); $('#mo-ease').disabled = $('#mo-clear').disabled = !has; $('#mo-blur').disabled = !(rec && moOn(rec.mo));
  $('#mo-blur').classList.toggle('on', !!(rec && rec.mo && rec.mo.blur)); $('#mo-scratch').classList.toggle('on', SCR.on);
  $('#mo-copy').disabled = !(rec && moOn(rec.mo)); $('#mo-paste').disabled = !MO_CLIP;
  const lab = RM.on ? 'Pause recording' : has ? 'Record Motion (resume)' : 'Record Motion';
  $('#mo-rec-lab').textContent = lab; $('#btn-recmo-lab').textContent = RM.on ? 'Pause' : 'Record Motion';
  for (const b of [$('#mo-rec'), $('#btn-recmo')]) b.classList.toggle('rec', RM.on);
  document.querySelectorAll('#tapfx [data-tap]').forEach(b => b.classList.toggle('on', TAPFX.kind === b.dataset.tap));
  $('#tapfx-note').textContent = TAPFX.kind ? `tapping: ${TAPFX.n} placed` : '';
}
function moNote(t) { $('#mo-note').textContent = t || ''; }
/* ---- Record Motion: the cut plays; what you do to its picture in the preview is written down frame by frame */
function moRecToggle() {
  if (RM.on) return moRecStop('Paused. Adjust, then press R again: recording goes on from where the playhead stands.');
  const s = flowSec(); if (!s) { toast('Select a cut that has a clip first.', 'bad'); return; }
  if (SCR.on) return scratchRecStart(s);
  pushUndo(); const N = flowN(s), had = !!(recOf(s).mo && recOf(s).mo.raw && recOf(s).mo.raw.rec), R = moRecOf(s, true);
  const inCut = S.t >= flowT0(s) - 1e-3 && S.t < flowT1(s) - 2 / FPS, k0 = had && inCut ? flowK(s) : 0;
  RM.on = true; RM.key = s.key; RM.cur = { dx: R.dx[k0], dy: R.dy[k0], sc: R.sc[k0], rot: R.rot[k0] }; RM.drag = null; RM.last = k0; if (!had) R.n = 0;
  playRange(k0 > 0 ? S.t : flowT0(s), flowT1(s) - 0.5 / FPS); RM.t0 = performance.now();
  moNote('Recording: drag = move, mouse wheel = scale, Shift + drag = turn.'); flowPaint(); requestAnimationFrame(moRecTick);
}
function moRecTick() {
  if (!RM.on) return; const s = S.sections.find(x => x.key === RM.key), R = s && moRecOf(s, false);
  if (!s || !R) return moRecStop('');
  const N = R.dx.length, k = flowK(s);
  const put = j => { R.dx[j] = RM.cur.dx; R.dy[j] = RM.cur.dy; R.sc[j] = RM.cur.sc; R.rot[j] = RM.cur.rot; };
  if (k >= RM.last) { for (let j = RM.last; j <= k; j++) put(j); RM.last = k;
    if (k + 1 >= (R.n || 0)) { R.n = k + 1; for (let j = k + 1; j < N; j++) put(j); } }      // (past the last recorded frame the picture stays where you hold it; frames recorded earlier are only replaced as the playhead passes them)
  if (!S.playing && performance.now() - RM.t0 > 700) return moRecStop(k >= N - 3 ? 'Recorded to the end of the cut.' : 'Paused. Press R again to go on from here.');
  requestAnimationFrame(moRecTick);
}
function moRecStop(note) { RM.on = false; RM.drag = null; if (S.playing) pause(); moNote(note); flowPaint(); }
stageOn('pointerdown', ev => { if (!RM.on) return; ev.preventDefault(); ev.stopImmediatePropagation(); stage.setPointerCapture(ev.pointerId);
  RM.drag = { x: ev.clientX, y: ev.clientY, c: { ...RM.cur }, turn: ev.shiftKey || ev.button === 2 }; }, true);
stageOn('pointermove', ev => { if (RM.on) { ev.stopImmediatePropagation(); const d = RM.drag; if (!d) return; const r = stage.getBoundingClientRect();
    if (d.turn) RM.cur.rot = Math.round((d.c.rot + (ev.clientX - d.x) * 0.35) * 100) / 100;
    else { RM.cur.dx = Math.round((d.c.dx + (ev.clientX - d.x) / r.width) * 10000) / 10000; RM.cur.dy = Math.round((d.c.dy + (ev.clientY - d.y) / r.height) * 10000) / 10000; } return; }
  if (SCR.on) scratchMove(ev); }, true);
stageOn('pointerup', ev => { if (!RM.on) return; ev.stopImmediatePropagation(); RM.drag = null; }, true);
stageOn('wheel', ev => { if (!RM.on) return; ev.preventDefault(); ev.stopImmediatePropagation(); RM.cur.sc = Math.round(clamp(RM.cur.sc * Math.exp(-ev.deltaY * 0.0015), 0.2, 5) * 1000) / 1000; }, { capture: true, passive: false });
function moEase() { const s = flowSec(), R = s && moRecOf(s, false); if (!R) return; pushUndo(); const N = R.dx.length, E = q => q * q * (3 - 2 * q);
  for (const ch of ['dx', 'dy', 'sc', 'rot']) { const a = R[ch], sm = a.map((_, i) => { let t = 0, c = 0; for (let j = -2; j <= 2; j++) if (a[i + j] != null) { t += a[i + j]; c++; } return t / c; });
    R[ch] = sm.map((_, i) => { const p = E(i / Math.max(1, N - 1)) * (N - 1), i0 = Math.floor(p), f = p - i0; return Math.round((sm[i0] + (sm[Math.min(N - 1, i0 + 1)] - sm[i0]) * f) * 10000) / 10000; }); }
  recOf(s).mo.eased = true; moNote('Ease In / Out applied: the move starts and ends gently, jitters smoothed.'); flowPaint(); }
function moBlur() { const s = flowSec(), rec = s && recOf(s); if (!rec || !moOn(rec.mo)) return; pushUndo(); rec.mo.blur = !rec.mo.blur; moNote(rec.mo.blur ? 'Motion Blur on (you see it in the export).' : 'Motion Blur off.'); flowPaint(); }
function moClear() { const s = flowSec(), rec = s && recOf(s); if (!rec || !rec.mo || !rec.mo.raw) return; pushUndo(); delete rec.mo.raw.rec; delete rec.mo.eased; if (!moOn(rec.mo)) delete rec.mo.blur; moNote('Recorded motion removed.'); flowPaint(); }
function moCopy() { const s = flowSec(), rec = s && recOf(s); if (!rec || !moOn(rec.mo)) { toast('This cut has no motion to copy. Record one, or set Animate in / out.', 'bad'); return; }
  MO_CLIP = JSON.stringify(rec.mo); toast('<b>Motion copied</b>: keyframes, easing and Motion Blur. Right-click another cut &rarr; Paste Motion.', 'ok'); flowPaint(); }
function moPaste() { const s = flowSec(), rec = s && recOf(s); if (!rec || !MO_CLIP) return; pushUndo(); const mo = JSON.parse(MO_CLIP);
  if (mo.raw && mo.raw.rec) mo.raw.rec = moResample(mo.raw.rec, flowN(s)); rec.mo = mo; toast('<b>Motion pasted</b> onto this cut (fitted to its length).', 'ok'); flowPaint(); }
function flowMenu(e) { if (RM.on) { e.preventDefault(); return; } const s = flowSec(); if (!s) return; e.preventDefault(); const rec = recOf(s);
  kMenu(e.clientX, e.clientY, [{ label: 'Copy Motion', dis: !moOn(rec.mo), run: moCopy }, { label: 'Paste Motion', dis: !MO_CLIP, run: moPaste }, '-',
    { label: RM.on ? 'Pause recording' : 'Record Motion', run: moRecToggle }, { label: 'Clear recorded motion', dis: !(rec.mo && rec.mo.raw && rec.mo.raw.rec), run: moClear }]); }
stageOn('contextmenu', flowMenu); $('#cl-card').addEventListener('contextmenu', e => { if (!e.target.closest('input,select,textarea')) flowMenu(e); });
/* ---- Scratch: the mouse is the record. Left / right over the preview scrubs the cut, the song follows in short bursts */
function scratchSet(on) { SCR.on = on; if (on) { try { startAudioGraph(); } catch (e) {} moNote('Scratch is on: move the mouse left / right over the preview. Record (R) captures it as this cut\'s speed graph.'); } else moNote(''); flowPaint(); }
function scratchMove(ev) { const s = flowSec(); if (!s || !ev.movementX) return; const r = stage.getBoundingClientRect();
  if (S.playing && !RM.scr) pause();
  S.t = clamp(S.t + ev.movementX / r.width * 2.4, flowT0(s), flowT1(s) - 1 / FPS);
  try { audio.currentTime = S.t; if (audio.paused) audio.play().catch(() => {}); clearTimeout(SCR.tm); SCR.tm = setTimeout(() => { if (!S.playing) audio.pause(); }, 90); } catch (e) {} }
function scratchRecStart(s) { pushUndo(); if (S.playing) pause(); S.t = flowT0(s); RM.scr = { key: s.key, t0: performance.now(), pos: [S.t], N: flowN(s) };
  for (const b of [$('#mo-rec'), $('#btn-recmo')]) b.classList.add('rec'); moNote('Recording the scratch: move the mouse over the preview for the length of the cut.'); requestAnimationFrame(scratchRecTick); }
function scratchRecTick() { const Q = RM.scr; if (!Q) return; const n = Math.floor((performance.now() - Q.t0) / 1000 * FPS);
  while (Q.pos.length <= Math.min(n, Q.N)) Q.pos.push(S.t);
  if (n < Q.N) return requestAnimationFrame(scratchRecTick);
  RM.scr = null; const s = S.sections.find(x => x.key === Q.key), rec = s && recOf(s); for (const b of [$('#mo-rec'), $('#btn-recmo')]) b.classList.remove('rec');
  if (!rec) return; const SEG = 12, v = [];
  for (let j = 0; j < SEG; j++) { const a = Math.round(j * Q.N / SEG), b = Math.max(a + 1, Math.round((j + 1) * Q.N / SEG)); let d = 0; for (let i = a; i < b && i + 1 < Q.pos.length; i++) d += Math.abs(Q.pos[i + 1] - Q.pos[i]);
    v.push(Math.round(clamp(d / ((b - a) / FPS), 0.1, 10) * 100) / 100); }
  rec.curve = { on: true, v, ease: true }; try { recalc(); } catch (e) {} S.t = flowT0(s);
  moNote('Scratch recorded as this cut\'s speed graph (12 points; pulling backwards becomes a near stop, because a speed graph only runs forwards).'); toast('<b>Scratch recorded.</b> It is this cut\'s speed graph now: see Speed in the cut card. Ctrl+Z undoes it.', 'ok'); flowPaint(); }
/* ---- Tap to Beat for effects: the cut plays, Space drops the chosen effect on that exact frame */
const TAPFX = { kind: null, n: 0, t0: 0 };
function tapFxStart(kind) { if (TAPFX.kind === kind) return tapFxStop(); const s = flowSec(); if (!s) { toast('Select a cut first.', 'bad'); return; }
  pushPulseUndo(); if (!S.pulse.on) { for (const m of S.macros) m.prate = 'off'; S.pulse.on = true; }          // (Pulse was off: only what you tap thumps, not every beat)
  TAPFX.kind = kind; TAPFX.n = 0; TAPFX.t0 = performance.now(); playRange(Math.max(S.a, flowT0(s) - 0.6), S.b); flowPaint();          // (it plays on past the cut until you stop it: a short cut would be over before the second tap)
  const tick = () => { if (!TAPFX.kind) return; if (!S.playing && performance.now() - TAPFX.t0 > 800) return tapFxStop(); requestAnimationFrame(tick); }; requestAnimationFrame(tick); }
function tapFxStop() { const n = TAPFX.n, k = TAPFX.kind; TAPFX.kind = null; if (S.playing) pause(); flowPaint(); if (k) toast(n ? `<b>${n}</b> ${{ spark: 'Sparkle Burst', zoom: 'Zoom Punch', shake: 'Screen Shake', slam: 'Slam' }[k]}${n === 1 ? '' : 's'} placed. They are thump diamonds in the Pulse step, where you can move or delete each one.` : 'Tap to Beat stopped: nothing was placed.', 'ok'); }
function tapFxHit() { const t = S.a + Math.round((S.t - S.a) * FPS) / FPS, m = S.macros[macroAt(t)]; if (!m) return;
  const E = m.pedits || (m.pedits = emptyEdits()), id = 'a' + (++thumpSeq); E.added.push({ id, t, h: false, tap: true }); (E.style = E.style || {})[id] = { kind: TAPFX.kind, str: 100 }; recalc(); TAPFX.n++; flowPaint(); }
window.addEventListener('keydown', e => {
  const ae = document.activeElement, typing = ae && (ae.tagName === 'TEXTAREA' || (ae.tagName === 'INPUT' && /^(text|number|search)$/i.test(ae.type)));
  if (typing || document.body.classList.contains('alt')) return;
  if (TAPFX.kind) { if (e.code === 'Space') { e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat) tapFxHit(); return; } if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); tapFxStop(); return; } }
  if ((e.key === 'r' || e.key === 'R') && !e.ctrlKey && !e.metaKey && !e.altKey && S.an && !document.querySelector('.overlay:not(.hidden)')) { e.preventDefault(); if (!e.repeat) moRecToggle(); }
}, true);
$('#mo-rec').onclick = $('#btn-recmo').onclick = moRecToggle; $('#mo-ease').onclick = moEase; $('#mo-blur').onclick = moBlur; $('#mo-clear').onclick = moClear;
$('#mo-copy').onclick = moCopy; $('#mo-paste').onclick = moPaste; $('#mo-scratch').onclick = () => scratchSet(!SCR.on);
$('#tapfx').addEventListener('click', e => { const b = e.target.closest('[data-tap]'); if (b) tapFxStart(b.dataset.tap); });
setInterval(() => { try { flowPaint(); } catch (e) {} }, 500);
