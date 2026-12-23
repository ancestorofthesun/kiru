/* ================================================================ steps 3-5 */
const STEPS = ['structure', 'clips', 'velocity', 'pulse', 'trans', 'overlays', 'polish', 'render'];
const TRANS_NAME = Object.fromEntries(TRANS.map(t => [t[0], t[1]]));
for (const b of CAM_BASE) TRANS_NAME[b + 'p'] = TRANS_NAME[b] + ' \u00b7 Punch';
for (const b of SHAPE_BASE) { TRANS_NAME[b + 'p'] = TRANS_NAME[b] + ' \u00b7 Punch'; TRANS_NAME[b + 'z'] = TRANS_NAME[b] + ' \u00b7 Zoom'; TRANS_NAME[b + 'pz'] = TRANS_NAME[b] + ' \u00b7 Punch + Zoom'; }
const PRATES = [['1/4', '\u00bc beat', '4 pulses per beat'], ['1/2', '\u00bd beat', '2 pulses per beat'], ['1', 'Every beat', '1 pulse per beat'],
  ['h2', 'Hold 2', 'pulse every 2 beats'], ['h3', 'Hold 3', 'pulse every 3 beats'], ['h4', 'Hold 4', 'pulse every 4 beats'],
  ['heavy', 'Heavy only', 'strong beats only'], ['off', 'No pulse', 'nothing in this section']];
const PRATE_NAME = Object.fromEntries(PRATES.map(r => [r[0], r[1]]));
function renderActive() {
  ({ structure: renderStructure, clips: renderClipsPanel, velocity: renderVelPanel, overlays: renderOverlaysPanel, pulse: renderPulsePanel, trans: renderTransPanel, polish: renderPolishPanel, render: renderRenderPanel }[S.phase] || (() => {}))();
}
/* shared section list for steps 2-5; `info(m, i)` gives the right-hand label */
function pillsHTML(info) {
  return usedMacros().map(i => { const m = S.macros[i];
    return `<div class="mpill${i === S.msel ? ' sel' : ''}" data-i="${i}"><span class="sw" style="background:${m.color}"></span>` +
      `<span class="nm">${esc(macroName(i))}</span>${info(m, i)}</div>`; }).join('');
}
function selectStepMacro(i, zoom) {
  S.msel = clamp(i, 0, S.macros.length - 1);
  const list = secsOfMacro(S.macros[S.msel].id);
  if (list.length) {
    if (!list.some(s => s.key === S.selCut)) S.selCut = list[0].key;
    if (zoom) { const a = list[0].start, b = list[list.length - 1].end, pad = (b - a) * 0.04; setView(a - pad, b - a + 2 * pad); }
    if (!S.playing && zoom) seek(list[0].start);
  }
  renderActive();
}
['pu-macros', 'tr-macros'].forEach(id => $('#' + id).addEventListener('click', e => { const p = e.target.closest('.mpill'); if (p) selectStepMacro(+p.dataset.i, true); }));
document.querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', () => setPhase(b.dataset.go)));
function playRange(a, b) { pause(); S.t = clamp(a, timeLo(), S.b); playSecEnd = Math.min(b, S.b); play(); }
function playMacro() { const l = secsOfMacro(S.macros[S.msel].id); if (l.length) playRange(l[0].start, l[l.length - 1].end); }

/* ------------------------------------------------------------- Step 3: pulse */
$('#prate').innerHTML = PRATES.map(([k, a, b]) => `<button data-r="${k}"><span class="a">${a}</span><span class="b">${b}</span></button>`).join('');
/* pulse points: the beat grid at the section's pulse rate (manual cut edits never touch this) */
/* the auto thumps for a section's pulse rate (ids are stable so edits stick) */
function pulseRaw(m) {
  const B = S.an.beats, idx = beatsOf(m), r = m.prate || '1', out = [];
  if (r === 'off') return out;
  if (r === '1/4' || r === '1/2' || r === '1') {
    const n = r === '1/4' ? 4 : r === '1/2' ? 2 : 1;
    for (const i of idx) { const t = B[i][0], nt = nextBeatT(i);
      for (let j = 0; j < n; j++) { const tt = t + j * (nt - t) / n; if (tt < m.end - 0.02) out.push({ pid: `b${i}.${j}`, t: tt, h: j === 0 && B[i][2] }); } }
  } else if (/^h\d$/.test(r)) { const k = +r.slice(1); idx.forEach((i, n) => { if (n % k === 0) out.push({ pid: 'b' + i, t: B[i][0], h: B[i][2] }); }); }
  else if (r === 'heavy') { for (const i of idx) if (B[i][2]) out.push({ pid: 'b' + i, t: B[i][0], h: true }); }
  return out;
}
/* final thumps = auto grid - removed + moved + added (manual edits win, per section) */
function pulsePoints(m) {
  const E = m.pedits || emptyEdits();
  let pts = pulseRaw(m).filter(p => !E.removed.includes(p.pid)).map(p => (p.pid in E.moved ? { ...p, t: E.moved[p.pid], moved: true } : p));
  pts = pts.concat(E.added.map(a => ({ pid: a.id, t: a.t, h: !!a.h, added: true })));
  const st = E.style || {};
  for (const p of pts) { const o = st[p.pid]; p.kind = o && o.kind || S.pulse.style || 'zoom'; p.str = o && o.str != null ? o.str : 100; p.styled = !!o; }
  return pts.filter(p => p.t >= m.start - 1e-6 && p.t < m.end).sort((a, b) => a.t - b.t);
}
function pulseGhosts(m) { const E = m.pedits; return E && E.removed.length ? pulseRaw(m).filter(p => E.removed.includes(p.pid)) : []; }
const pEditCount = m => { const E = m.pedits; return E ? Object.keys(E.moved).length + E.removed.length + E.added.length + Object.keys(E.style || {}).length : 0; };
function pushPulseUndo() { histCheck(); }
function pulseUndo() { histUndo(); }
let thumpSeq = 0;
function thumpTime(m, t, shift) {        // snap to the quarter-beat grid, or to video frames with Shift
  const v = shift ? S.a + Math.round((t - S.a) * FPS) / FPS : snapGrid(t);
  return clamp(v, m.start, m.end - 1 / FPS);
}
function afterThumpEdit(t) {
  recalc(); renderPulsePanel();
  if (t != null && $('#pu-autoplay').checked) playRange(t - 0.5, t + 0.6);
}
$('#prate').onclick = e => {
  const b = e.target.closest('button'), m = S.macros[S.msel]; if (!b) return;
  if ((m.prate || '1') === b.dataset.r && !pEditCount(m)) return;
  pushPulseUndo(); m.prate = b.dataset.r; m.pedits = emptyEdits(); recalc(); renderPulsePanel();   // new rate = fresh auto grid
};
$('#prate-all').onclick = () => {
  const r = S.macros[S.msel].prate || '1'; pushPulseUndo();
  S.macros.forEach(m => { m.prate = r; m.pedits = emptyEdits(); }); recalc(); renderPulsePanel();
};
$('#pu-reset').onclick = () => { const m = S.macros[S.msel]; if (!m || !pEditCount(m)) return; pushPulseUndo(); m.pedits = emptyEdits(); recalc(); renderPulsePanel(); };
$('#pu-undo').onclick = pulseUndo;

/* Tap to Sync: play the section, every Space press drops a thump at that moment */
function startTap() {
  const m = S.macros[S.msel]; if (!m || S.tap) return;
  const a = Math.max(S.a, m.start), b = Math.min(S.b, m.end);
  const from = $('#tap-from').value === 'playhead' && S.t >= a && S.t < b - 0.3 ? S.t : a;
  if (!S.pulse.on) { pulseOn.checked = true; syncPulseUI(); }      // you want to hear/see the thumps
  S.tap = { mid: m.id, from, until: b, taps: [], last: -1e9, started: false };
  $('#tap-list').innerHTML = ''; $('#tap-play').classList.add('hidden');
  playRange(from, b);                     // playback starts asynchronously; the main loop marks it started
  S.tap.asked = performance.now();
  renderTapUI(); $('#tap-go').blur();
}
function stopTap() {
  const T = S.tap; if (!T) return;
  S.tap = null; const end = Math.min(T.until, S.playing ? audio.currentTime : S.t);
  pause();
  const m = S.macros[macroIdx(T.mid)];
  if (m && T.taps.length) {
    pushPulseUndo();
    const E = m.pedits || (m.pedits = emptyEdits()), span = [T.from - 1e-6, Math.max(end, T.taps[T.taps.length - 1]) + 1e-6];
    const inSpan = t => t >= span[0] && t <= span[1];
    for (const p of pulseRaw(m)) { const t = p.pid in E.moved ? E.moved[p.pid] : p.t; if (inSpan(t) && !E.removed.includes(p.pid)) E.removed.push(p.pid); }
    E.added = E.added.filter(x => !inSpan(x.t));
    const B = S.an.beats;
    for (const t of T.taps) {
      const tt = S.a + Math.round((t - S.a) * FPS) / FPS, hb = B.find(x => Math.abs(x[0] - tt) < 0.07);
      E.added.push({ id: 'a' + (++thumpSeq), t: tt, h: !!(hb && hb[2]), tap: true });
    }
    T.applied = { n: T.taps.length, from: T.from, to: span[1] };
    recalc();
  }
  S.lastTap = T; renderPulsePanel(); renderTapUI();
}
function tapHit() {
  const T = S.tap; if (!T || !S.playing) return;
  const t = audio.currentTime;
  if (t < T.from || t >= T.until || t - T.last < 0.06) return;          // ignore double hits
  T.taps.push(t); T.last = t; T.flash = performance.now();
  const el = document.createElement('span'); el.textContent = fmt2(t); $('#tap-list').appendChild(el);
  $('#tap-count').textContent = `${T.taps.length} tap${T.taps.length > 1 ? 's' : ''}`;
}
function renderTapUI() {
  const rec = !!S.tap;
  $('#tapbox').classList.toggle('rec', rec);
  $('#tap-go').classList.toggle('hidden', rec); $('#tap-stop').classList.toggle('hidden', !rec);
  const L = S.lastTap && S.lastTap.applied && S.lastTap.mid === (S.macros[S.msel] || {}).id ? S.lastTap.applied : null;
  $('#tap-play').classList.toggle('hidden', rec || !L);
  if (!rec) $('#tap-count').textContent = L ? `${L.n} taps placed (${fmt2(L.from)} – ${fmt2(L.to)})` : '';
  const m = S.macros[S.msel], nt = m && m.pedits ? m.pedits.added.filter(a => a.tap).length : 0;
  $('#tap-nudge-row').classList.toggle('hidden', rec || !nt);
}
$('#tap-go').onclick = startTap;
$('#tap-stop').onclick = stopTap;
$('#tap-play').onclick = () => { const L = S.lastTap && S.lastTap.applied; if (L) playRange(L.from - 0.3, L.to + 0.3); };
$('#tap-nudge-row').addEventListener('click', e => {
  const b = e.target.closest('button[data-nudge]'), m = S.macros[S.msel]; if (!b || !m || !m.pedits) return;
  pushPulseUndo();
  for (const a of m.pedits.added) if (a.tap) a.t = clamp(a.t + (+b.dataset.nudge) / FPS, m.start, m.end - 1 / FPS);
  afterThumpEdit(null);
});
/* the big pulsing circle on the preview while recording */
function drawTapOverlay() {
  const R = S.tap; if (!R) return;
  const age = R.flash ? (performance.now() - R.flash) / 1000 : 9, hit = Math.max(0, 1 - age / 0.25);
  const cx = W - 92, cy = 92, r = 46 + 22 * hit;
  sctx.fillStyle = 'rgba(0,0,0,.55)'; sctx.fillRect(W - 300, 18, 282, 150);
  sctx.beginPath(); sctx.arc(cx, cy, r, 0, Math.PI * 2); sctx.fillStyle = `rgba(255,77,109,${0.45 + 0.55 * hit})`; sctx.fill();
  sctx.lineWidth = 3; sctx.strokeStyle = '#fff'; sctx.stroke(); sctx.lineWidth = 1;
  sctx.fillStyle = '#fff'; sctx.textAlign = 'center'; sctx.font = '700 30px Segoe UI, system-ui, sans-serif'; sctx.fillText(String(R.taps.length), cx, cy + 10);
  sctx.textAlign = 'left'; sctx.font = '700 17px Segoe UI, system-ui, sans-serif'; sctx.fillText('● REC', W - 286, 46);
  sctx.font = '15px Segoe UI, system-ui, sans-serif';
  sctx.fillText(T('Press SPACE'), W - 286, 76); sctx.fillText(T('on every beat'), W - 286, 98);
  sctx.fillText(T('Esc / Stop = done'), W - 286, 128);
}
$('#pu-play').onclick = playMacro;
function renderPulsePanel() {
  if (S.phase !== 'pulse' || !S.an) return;
  $('#pulse-state').textContent = S.pulse.on ? 'Pulse is ON' : 'Pulse is OFF';
  $('#pulse-global').classList.toggle('on', S.pulse.on);
  $('#pu-card').classList.toggle('dim', !S.pulse.on);
  const total = S.sections.reduce((a, s) => a + s.beatsK.length, 0);
  $('#pu-summary').textContent = S.pulse.on ? `${total} pulses in the edit` : 'off — turn it on above';
  $('#pu-macros').innerHTML = pillsHTML(m => `<span class="rt">${PRATE_NAME[m.prate || '1']}</span>` +
    `<span class="tm">${secsOfMacro(m.id).reduce((a, s) => a + s.beatsK.length, 0)} pulses</span>`);
  const m = S.macros[S.msel]; if (!m) return;
  const list = secsOfMacro(m.id), n = list.reduce((a, s) => a + s.beatsK.length, 0), nh = list.reduce((a, s) => a + s.beatsK.filter(b => b.h).length, 0);
  $('#pu-sw').style.background = m.color; $('#pu-name').textContent = macroName(S.msel);
  $('#pu-time').textContent = list.length ? `${fmt2(list[0].start)} – ${fmt2(list[list.length - 1].end)}` : '';
  $('#pu-stats').innerHTML = `<span><b>${n}</b> pulses</span><span><b>${nh}</b> on heavy beats${S.pulse.heavy ? '' : ' (Heavy is off)'}</span><span><b>${list.length}</b> cuts (not affected)</span>`;
  $('#prate').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.r === (m.prate || '1')));
  $('#pulse-style').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.k === (S.pulse.style || 'zoom')));
  renderTapUI();
  const E = m.pedits || emptyEdits(), ne = pEditCount(m);
  $('#pu-edits').innerHTML = ne ? `Your edits here: <b>${Object.keys(E.moved).length}</b> moved \u00b7 <b>${E.added.length}</b> added \u00b7 <b>${E.removed.length}</b> removed \u00b7 <b>${Object.keys(E.style || {}).length}</b> restyled` : 'Using the automatic grid (no manual edits in this section).';
  $('#pu-reset').disabled = !ne; $('#pu-undo').disabled = !HIST.undo.length;
}

/* -------------------------------------------------------- Step 4: transitions */
$('#tdef').innerHTML = TRANS.map(([t, label]) => `${trShelf(t)}<button data-t="${t}">${label}</button>`).join('');
const trCuts = $('#tr-cuts');
const pairKey = s => { const i = S.sections.indexOf(s), B = S.sections[i + 1]; return B ? s.key + '>' + B.key : null; };
const transLabel = (typ, fl) => (typ === 'none' && fl ? '✷ Flash cut' : TRANS_NAME[typ] + (fl ? ' + ✷ Flash' : ''));
function setTSpeed(frames) {
  S.tlen = clamp(Math.round(frames / 2) * 2, 2, 30); recalc(); renderTransPanel();
}
$('#tspeed').onclick = e => { const b = e.target.closest('button'); if (b) setTSpeed(TSPEEDS.find(x => x[0] === b.dataset.s)[2]); };
$('#tspeed-slider').addEventListener('input', e => setTSpeed(+e.target.value));
$('#mgease').addEventListener('pointerdown', () => pushUndo());
$('#tdef-col').addEventListener('input', e => { S.tcol = e.target.value; $('#tdef-col-v').textContent = S.tcol.toUpperCase(); autosaveSoon(); });
$('#tdef-col').addEventListener('change', () => { pushUndo(); renderTransPanel(); });
$('#mgease').addEventListener('input', e => { S.mgEase = +e.target.value; $('#mgease-v').textContent = S.mgEase + '%'; TR3L.clear(); autosaveSoon(); });
const canPunch = b => CAM_BASE.includes(b) || SHAPE_BASE.includes(b);
const withBase = (cur, b) => { const P = trParse(cur); return trJoin(b, P.punch && canPunch(b), P.zoom && SHAPE_BASE.includes(b)); };   // keeps Punch / Zoom when the new one has them
$('#tdef').onclick = e => {
  const b = e.target.closest('button'), m = S.macros[S.msel]; if (!b || !m) return;
  S.macroTrans[m.id] = withBase(S.macroTrans[m.id] || S.transDefault, b.dataset.t); recalc(); renderTransPanel();
};
for (const [id, mod] of [['#tdef-punch', 'p'], ['#tdef-zoom', 'z']]) $(id).onclick = () => { const m = S.macros[S.msel]; if (!m) return;
  const P = trParse(S.macroTrans[m.id] || S.transDefault); if (mod === 'p' ? !canPunch(P.base) : !P.shape) return;
  S.macroTrans[m.id] = trJoin(P.base, mod === 'p' ? !P.punch : P.punch, mod === 'z' ? !P.zoom : P.zoom); recalc(); renderTransPanel(); };
$('#tdef-flash').onclick = () => { const m = S.macros[S.msel]; if (!m) return; S.macroFlash[m.id] = !S.macroFlash[m.id]; recalc(); renderTransPanel(); };
$('#tdef-all').onclick = () => {
  const m0 = S.macros[S.msel], t = S.macroTrans[m0.id] || S.transDefault, f = !!S.macroFlash[m0.id];
  S.macros.forEach(m => { S.macroTrans[m.id] = t; S.macroFlash[m.id] = f; }); recalc(); renderTransPanel();
};
$('#tr-clear').onclick = () => {
  for (const s of secsOfMacro(S.macros[S.msel].id)) { const k = pairKey(s); if (k) { delete S.trans[k]; delete S.tflash[k]; } }
  recalc(); renderTransPanel();
};
trCuts.addEventListener('input', e => { const el = e.target.closest('[data-tcol]'), row = el && el.closest('.trow'); if (!row) return;
  const s = S.sections.find(x => x.key === row.dataset.key), k = s && pairKey(s); if (!k) return;
  S.topt = S.topt || {}; S.topt[k] = { ...(S.topt[k] || {}), col: el.value }; el.nextElementSibling.textContent = 'own colour'; autosaveSoon(); });
trCuts.addEventListener('change', e => { if (e.target.closest('[data-tcol]')) pushUndo(); });
trCuts.addEventListener('click', e => {
  if (e.target.closest('[data-tcol]')) return;
  const row = e.target.closest('.trow'); if (!row) return;
  const s = S.sections.find(x => x.key === row.dataset.key); if (!s) return;
  const k = pairKey(s);
  const tb = e.target.closest('button[data-t]');
  if (tb && k) { S.topt = S.topt || {};
    if (tb.dataset.t === 'msmear') { S.trans[k] = 'bflash'; S.topt[k] = { ...TOPT_SMEAR }; }
    else { S.trans[k] = withBase(s.ttype, tb.dataset.t); if (S.topt[k] && (S.topt[k].smear || S.topt[k].cname)) delete S.topt[k]; }
    recalc(); renderTransPanel(); return; }
  const mb = e.target.closest('.modbtn');
  if (mb && k) { const P = trParse(s.ttype), mod = mb.dataset.mod; S.trans[k] = trJoin(P.base, mod === 'p' ? !P.punch : P.punch, mod === 'z' ? !P.zoom : P.zoom); recalc(); renderTransPanel(); return; }
  if (e.target.closest('.flashbtn') && k) { S.tflash[k] = !s.tflash; recalc(); renderTransPanel(); return; }
  if (e.target.closest('.tr-def') && k) { delete S.trans[k]; delete S.tflash[k]; recalc(); renderTransPanel(); return; }
  if (e.target.closest('.tr-prev')) { previewTransition(s); return; }
  S.selCut = s.key; renderTransPanel(); previewTransition(s, true);
});
function previewTransition(s, still) {
  const mid = s.end, half = Math.max(s.tout, S.tlen) / 2 / FPS;
  if (still) { pause(); seek(s.tout ? mid - 0.5 / FPS : s.end - 0.5 / FPS); ensureTimeVisible(mid); return; }
  playRange(mid - half - 0.6, mid + half + 0.6);
}
function renderTransPanel() {
  if (S.phase !== 'trans' || !S.an) return;
  $('#tfeel').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.f === S.feel));
  const has = s => s.tout > 0 || s.ttype === 'glitch' || s.ttype === 'punch' || s.ttype === 'zsync' || !!CAM_TYPES[s.ttype] || (s.tflash && s.ttype);
  const ownT = s => { const k = pairKey(s); return k && (k in S.trans || k in S.tflash); };
  const nT = S.sections.filter(has).length, custom = S.sections.filter(ownT).length;
  $('#tr-summary').textContent = `${nT} transition${nT === 1 ? '' : 's'} · ${custom} custom`;
  const sp = TSPEEDS.find(x => x[2] === S.tlen);
  $('#tspeed').querySelectorAll('button').forEach(b => b.classList.toggle('on', !!sp && b.dataset.s === sp[0]));
  $('#tspeed-slider').value = S.tlen;
  if (document.activeElement !== $('#mgease')) $('#mgease').value = S.mgEase || 0; $('#mgease-v').textContent = (S.mgEase || 0) + '%';
  $('#tspeed-val').textContent = `${(S.tlen / FPS).toFixed(2)}s · ${S.tlen} frames` + (sp ? ` · ${sp[1]}` : '');
  $('#tr-macros').innerHTML = pillsHTML(m => `<span class="rt">${transLabel(S.macroTrans[m.id] || S.transDefault, !!S.macroFlash[m.id])}</span>` +
    `<span class="tm">${secsOfMacro(m.id).filter(ownT).length} custom</span>`);
  const m = S.macros[S.msel]; if (!m) return;
  const list = secsOfMacro(m.id), def = S.macroTrans[m.id] || S.transDefault, defF = !!S.macroFlash[m.id];
  if (!list.some(s => s.key === S.selCut) && list.length) S.selCut = list[0].key;
  $('#tr-sw').style.background = m.color; $('#tr-name').textContent = macroName(S.msel);
  $('#tr-time').textContent = list.length ? `${fmt2(list[0].start)} – ${fmt2(list[list.length - 1].end)}` : '';
  const DP = trParse(def);
  $('#tdef').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.t === DP.base));
  $('#tdef-flash').classList.toggle('on', defF); $('#tdef-flash .fs').textContent = defF ? 'ON' : 'OFF';
  $('#tdef-punch').classList.toggle('hidden', !canPunch(DP.base)); $('#tdef-punch').classList.toggle('on', DP.punch); $('#tdef-punch .fs').textContent = DP.punch ? 'ON' : 'OFF';
  winOptsPaint('tdef', S.twin, DP.base === 'xwin'); $('#tdef-colrow').classList.toggle('hidden', DP.base !== 'xred'); if (document.activeElement !== $('#tdef-col')) $('#tdef-col').value = S.tcol || TRX_RED; $('#tdef-col-v').textContent = (S.tcol || TRX_RED).toUpperCase();
  $('#tdef-zoom').classList.toggle('hidden', !DP.shape); $('#tdef-zoom').classList.toggle('on', DP.zoom); $('#tdef-zoom .fs').textContent = DP.zoom ? 'ON' : 'OFF';
  $('#tr-note').textContent = 'Camera moves (Zoom in / out, Slides, Spin, Vignette) cut hard ON the beat: the old shot speeds into the move and the new one comes out of it, motion-blurred, with mirrored edges so there is never black. + Punch makes them slam instead of glide. Shapes open the next shot through a circle, star or diamond; + Punch snaps them open, + Zoom pushes through. + Flash stacks a white flash on top of any transition. The last cut’s transition leads into the next section.';
  $('#blur-on').checked = S.blur;
  $('#tr-count').textContent = `${list.length} cuts`;
  trCuts.innerHTML = list.map(s => {
    const i = S.sections.indexOf(s), B = S.sections[i + 1], k = pairKey(s), own = ownT(s);
    const into = !B ? 'end of the video' : B.mid !== s.mid ? `into ${esc(macroName(macroIdx(B.mid)))}` : `into cut ${B.cutNo}`;
    const typ = B ? s.ttype || 'none' : null, sel = s.key === S.selCut;
    const short = typ && OVERLAP[typ] && !s.tout ? ' <span class="warn">(cut too short for this)</span>' : '';
    return `<div class="trow${sel ? ' sel' : ''}" data-key="${s.key}"><div class="top"><span class="n">Cut ${s.cutNo}</span>` +
      `<span class="t">${fmt2(s.end)}</span><span class="d">${into}</span>` +
      (B ? `<span class="tv${typ !== 'none' || s.tflash ? ' on' : ''}">${transLabel(typ, s.tflash)}${short}</span><span class="tag${own ? ' custom' : ''}">${own ? 'custom' : 'default'}</span>` : '<span class="tv">—</span>') +
      `</div>` + (sel && B ? `<div class="seg tseg mini">${TRANS.map(([t, l]) => `${trShelf(t)}<button data-t="${t}" class="${t === trParse(typ).base && !(t === 'bflash' && toptOf(s).smear) && !((S.topt || {})[pairKey(s)] || {}).cname ? 'on' : ''}">${l}</button>`).join('')}<button data-t="msmear" class="${typ === 'bflash' && toptOf(s).smear ? 'on' : ''}" title="The outgoing clip streaks sideways into its own mirror image and the next clip comes out of the streaks">&#8651; Mirror smear</button></div>` +
      (canPunch(trParse(typ).base) ? `<button class="flashbtn modbtn mini${trParse(typ).punch ? ' on' : ''}" data-mod="p"><span class="fi">&#10036;</span><span><b>+ Punch</b> <span class="fs">${trParse(typ).punch ? 'ON' : 'OFF'}</span></span><span class="sub2">slam into the beat instead of gliding</span></button>` : '') +
      (trParse(typ).shape ? `<button class="flashbtn modbtn mini${trParse(typ).zoom ? ' on' : ''}" data-mod="z"><span class="fi">&#8853;</span><span><b>+ Zoom</b> <span class="fs">${trParse(typ).zoom ? 'ON' : 'OFF'}</span></span><span class="sub2">the old shot pushes in while the shape opens</span></button>` : '') +
      `<button class="flashbtn mini${s.tflash ? ' on' : ''}"><span class="fi">✷</span><span><b>+ Flash</b> on top <span class="fs">${s.tflash ? 'ON' : 'OFF'}</span></span><span class="sub2">stack a white flash on this cut’s transition</span></button>` +
      (trParse(typ).base === 'xred' ? `<div class="srow" title="This cut's flash colour"><span class="sl">Flash colour</span><input type="color" data-tcol value="${trColOf(s)}"><span class="val">${toptOf(s).col ? 'own colour' : 'the edit\u2019s colour'}</span></div>` : '') +
      `<div class="row"><button class="btn sm tr-prev">&#9654; Preview this transition</button>${own ? '<button class="link tr-def">&#8634; use section default</button>' : ''}</div>` : '') + '</div>';
  }).join('');
}

$('#blur-on').addEventListener('change', e => { S.blur = e.target.checked; autosaveSoon(); });
$('#tfeel').onclick = e => { const b = e.target.closest('button'); if (!b) return; S.feel = b.dataset.f; renderTransPanel(); autosaveSoon(); };

