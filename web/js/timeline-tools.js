/* =====================================================================================
   TIMELINE: Tap to Sync (A1 plays, Space drops markers), beats -> markers, Auto Reframe, Proxy toggle
   ===================================================================================== */
TL.tap = null;
function tlTapStart(mode) {
  mode = mode === 'cut' ? 'cut' : 'sync';
  if (mode === 'sync' && !tlTrackClips('A1').length) { tlMsg('Put a song (or a video with sound) on A1 first.'); return; }
  if (mode === 'cut' && !TL.clips.some(c => tlIsV(c.track) && !c.text && !c.adj)) { tlMsg('Tap to Cut cuts the video clips on the timeline: put some on first.'); return; }
  if (TL.playing) tlPause();
  tlPush(); TL.tap = { n: 0, mode };
  const b = $(mode === 'cut' ? '#tl-tapcut' : '#tl-tap'); b.classList.add('on'); b.innerHTML = '&#9632; Stop (Esc)';
  tlPlay(); tlMsg(mode === 'cut' ? 'Tap to Cut: press Space wherever a new shot should start. Esc (or the button) stops.' : 'Tapping: press Space on every beat you hear. Esc (or the button) stops.');
}
function tlTapHit() {
  const f = tlFrame();
  if (TL.tap.mode === 'cut') {                          // every video clip under the playhead (and its own sound) is cut in two there
    let n = 0;
    for (const c of TL.clips.slice()) {
      if (!tlIsV(c.track) || c.text || c.adj || !(f > c.start && f < c.start + c.dur) || (TL.tracks[c.track] || {}).lock) continue;
      const pr = tlPartner(c), [L, R] = tlSplitAt(c, f); if (L === R) continue;
      TL.clips = TL.clips.filter(x => x !== c).concat([L, R]); n++;
      if (pr && f > pr.start && f < pr.start + pr.dur) { const [PL, PR] = tlSplitAt(pr, f); TL.clips = TL.clips.filter(x => x !== pr).concat([PL, PR]); L.pair = PL.id; PL.pair = L.id; R.pair = PR.id; PR.pair = R.id; }
    }
    if (!TL.markers.includes(f)) { TL.markers.push(f); TL.markers.sort((a, b) => a - b); }
    if (n) TL.tap.n++; TL.dirtyTL = true; tlMsg(`Tap to Cut: ${TL.tap.n} cut${TL.tap.n === 1 ? '' : 's'}…`); return;
  }
  if (!TL.markers.includes(f)) { TL.markers.push(f); TL.markers.sort((a, b) => a - b); } TL.tap.n++; TL.dirtyTL = true; tlMsg(`Tapping: ${TL.tap.n} marker${TL.tap.n > 1 ? 's' : ''}…`);
}
function tlTapDone() {
  const n = TL.tap ? TL.tap.n : 0, cut = TL.tap && TL.tap.mode === 'cut'; TL.tap = null;
  $('#tl-tap').classList.remove('on'); $('#tl-tap').innerHTML = '&#9673; Tap to Sync'; $('#tl-tapcut').classList.remove('on'); $('#tl-tapcut').innerHTML = '&#9986; Tap to Cut';
  if (cut) { tlChanged(); TLW.cur = null; tlWatch(); tlMsg(`${n} cut${n === 1 ? '' : 's'} tapped in: every new piece can get its own clip, effects and transition. One Ctrl+Z undoes them all.`); }
  else tlMsg(`${n} marker${n === 1 ? '' : 's'} tapped. Clips snap to them; Clear markers removes them. Thumps on markers makes the clips punch on them.`);
}
function tlTapStop() { if (TL.playing) tlPause(); else if (TL.tap) tlTapDone(); }
$('#tl-tap').onclick = () => TL.tap ? tlTapStop() : tlTapStart('sync');
$('#tl-tapcut').onclick = () => TL.tap ? tlTapStop() : tlTapStart('cut');
/* Beat thumps: on every marker, each video clip there punches in (fast attack, eased release), as ordinary Scale keyframes */
$('#tl-thumps').onclick = e => {
  if (!TL.markers.length) { tlMsg('No markers yet: tap them with Tap to Sync, or press Beat markers first.'); toast('No markers yet: use <b>Tap to Sync</b> or <b>Beat markers</b> first, then Thumps on markers.', 'bad'); return; }
  const amt = e.shiftKey ? 0.16 : 0.08, rel = e.shiftKey ? 9 : 7; let n = 0;
  tlPush();
  for (const c of TL.clips) {
    if (!tlIsV(c.track) || c.text || c.adj || (TL.tracks[c.track] || {}).lock || !tlMediaOf(c)) continue;
    for (const f of TL.markers) { const k = f - c.start; if (k < 0 || k >= c.dur - 1) continue;
      const k1 = Math.min(c.dur - 1, k + rel), a0 = Math.max(0, k - 1); tlScaleKeys(c, a0, k1, (q, kk) => kk < k ? 1 : 1 + amt * Math.pow(1 - (kk - k) / Math.max(1, k1 - k), 2)); n++; }
  }
  if (!n) { TL.undo.pop(); tlMsg('No video clip sits under the markers.'); return; }
  tlChanged(); toast(`<b>${n}</b> beat thump${n === 1 ? '' : 's'} added (Scale keyframes, ${Math.round(amt * 100)}% punch). Ctrl+Z takes them off.`, 'ok');
};
/* Slam: what a scripted edit does on a beat. One Adjustment Layer over everything (zoom, tilt, jolt as keyframes; zoom blur and colour split only
   on the hit frames) and one white layer whose opacity jumps on every 4th hit. Both are ordinary layers: nothing below them is touched. */
function tlSlamKeys(marks, dur, o) {          // marks = local frames -> { scale, pos, rot, hit, big }
  const W = tlW(), H = tlH(), a = o.amt, R = tlRnd(o.seed || 41), sc = [], ps = [], ro = [], hit = [], big = [], base = 100 + 3.2 * a;      // (a little headroom, so the tilt never shows an edge)
  const at = new Map(); marks.forEach((k, i) => at.set(k, i)); let cur = null;
  for (let k = 0; k < dur; k++) {
    if (at.has(k)) { const i = at.get(k), hv = (i + (o.phase || 0)) % 4 === 0; cur = { k, p: hv ? 1 : 0.62, dir: i % 2 ? 1 : -1, x: R() * 2, y: R() * 2 }; hit.push([k, k + (hv ? 2 : 1)]); if (hv) big.push(k); }
    const d = cur ? k - cur.k : 99, e = cur ? Math.exp(-d / 3.1) * cur.p * a : 0, j = cur && d < 8 ? (1 - d / 8) * cur.p * a : 0;
    sc.push([k, Math.round((base + 15 * e) * 100) / 100]); ro.push([k, Math.round(cur ? cur.dir * 2.1 * e * Math.cos(d * 0.55) * 100 : 0) / 100]);
    ps.push([k, [Math.round((W / 2 + (j ? cur.x * W * 0.022 * j * Math.cos(d * 2.5) : 0)) * 10) / 10, Math.round((H / 2 + (j ? cur.y * H * 0.03 * j * Math.cos(d * 2.1) : 0)) * 10) / 10]]);
  }
  const thin = L => L.filter((e, i) => !i || i === L.length - 1 || JSON.stringify(e[1]) !== JSON.stringify(L[i - 1][1]) || JSON.stringify(e[1]) !== JSON.stringify(L[i + 1][1]));
  return { scale: thin(sc), pos: thin(ps), rot: thin(ro), hit, big };
}
function tlSlam(marks, o) {
  o = Object.assign({ amt: 1, flash: 0.8 }, o || {}); const end = Math.max(0, ...TL.clips.filter(c => tlIsV(c.track)).map(c => c.start + c.dur));
  marks = marks.filter(f => f >= 0 && f < end - 1); if (!marks.length) return 0;
  const top = need => { const V = tlVRows().slice().reverse(), used = V.filter(t => TL.clips.some(c => c.track === t)), i = used.length ? V.indexOf(used[used.length - 1]) + 1 : 0;
    if (!V[i]) { if (V.length >= TL_MAXV) return null; tlSetRows(V.length + 1, tlARows().length); } return tlVRows().slice().reverse()[i]; };
  const f0 = marks[0], dur = end - f0, t1 = top(); if (!t1) return -1;
  const K = tlSlamKeys(marks.map(f => f - f0), dur, o), c = { id: 'c' + (++TL.seq), mid: null, adj: true, track: t1, start: f0, dur, in: 0, speed: 1, p: tlDefaults(), kf: { scale: K.scale, pos: K.pos, rot: K.rot }, fx: [
    { t: 'rgb', on: true, a: Math.round(clamp(42 * o.amt, 0, 100)), s: 50, win: K.hit.slice(0, 96) }, { t: 'zblur', on: true, a: Math.round(clamp(46 * o.amt, 0, 100)), s: 50, win: K.hit.map(w => [w[0], w[0] + 1]).slice(0, 96) }], audioOnly: false };
  TL.clips.push(c); TL.sel = c.id;
  if (o.flash > 0 && K.big.length) tlFlashLayer(f0, dur, K.big, o.flash);
  tlChanged(); return marks.length;
}
/* a white picture over everything whose opacity jumps up on the given frames and is gone 4 frames later */
function tlFlashLayer(start, dur, hits, op, col) {
  const name = `flash-${(col || '#ffffff').slice(1)}.png`, place = m => {
    const V = tlVRows().slice().reverse(), free = t => !TL.clips.some(q => q.track === t && q.start < start + dur && q.start + q.dur > start); let last = -1; V.forEach((t, i) => { if (!free(t)) last = i; });
    let tr = V[last + 1]; if (!tr) { if (V.length >= TL_MAXV) return; tlSetRows(V.length + 1, tlARows().length); tr = tlVRows()[0]; }
    const c = tlNewClip(m, tr, start); c.dur = dur; tlFrameFit(c, 'stretch'); const op1 = [0]; hits.forEach(k => [1, 0.62, 0.3, 0.1].forEach((v, d) => { if (k + d < dur) op1[k + d] = Math.round(v * op * 100); }));
    c.p.opacity = 0; const ks = []; for (let k = 0; k < dur; k++) { const v = op1[k] || 0, a = op1[k - 1] || 0, b = op1[k + 1] || 0; if (v || a || b || !k || k === dur - 1) ks.push([k, v]); }
    c.kf.opacity = ks; TL.clips.push(c); tlChanged(); };
  const have = TL.media.find(m => m.name === name && m.status === 'ready'); if (have) { place(have); return; }
  const cv = document.createElement('canvas'); cv.width = 64; cv.height = 64; const x = cv.getContext('2d'); x.fillStyle = col || '#ffffff'; x.fillRect(0, 0, 64, 64);
  cv.toBlob(async b => { await tlImport([new File([b], name, { type: 'image/png' })]); const t0 = performance.now();
    const tick = () => { const m = TL.media.find(q => q.name === name); if (m && m.status === 'ready') place(m); else if (performance.now() - t0 < 60000) setTimeout(tick, 120); }; tick(); }, 'image/png');
}
$('#tl-slam').onclick = e => {
  if (!TL.markers.length) { tlMsg('No markers yet: tap them with Tap to Sync, or press Beat markers first.'); toast('No markers yet: use <b>Tap to Sync</b> or <b>Beat markers</b> first, then Slam on markers.', 'bad'); return; }
  tlPush(); const n = tlSlam(TL.markers.slice(), { amt: e.shiftKey ? 1.5 : 1 });
  if (n === -1) { TL.undo.pop(); toast('No free video track above the clips here (the track limit is reached).', 'bad'); return; }
  if (!n) { TL.undo.pop(); tlMsg('No video clip sits under the markers.'); return; }
  toast('<b>Slam</b> added: an Adjustment Layer and a flash layer on top. Trim, fade or delete them like any clip.', 'ok');
};
$('#tl-autobeats').onclick = async () => {
  const c = tlSelClip(); if (!c) return; const m = tlMediaOf(c), btn = $('#tl-autobeats');
  if (!(m.kind === 'audio' || m.audio)) { tlMsg('This clip has no sound.'); return; }
  btn.disabled = true; btn.textContent = '♫ Finding beats…';
  try {
    const r = await fetch(m.kind === 'audio' ? `/api/audio/${m.id}/beats` : `/api/clip/${m.id}/beats`, { method: 'POST' }), j = await r.json();
    if (!r.ok) throw new Error(j.error);
    const fr = j.beats.map(b => Math.round((c.start / FPS + (b - c.in) / c.speed) * FPS)).filter(f => f >= c.start && f < c.start + c.dur);
    tlPush(); TL.markers = [...new Set(TL.markers.concat(fr))].sort((a, b) => a - b);
    TL.beats = fr.map(f => f / FPS);
    tlMsg(`${fr.length} beat markers (${j.bpm} BPM) on the timeline.`);
  } catch (e) { tlMsg('Beat detection failed: ' + e.message); }
  btn.disabled = false; btn.innerHTML = '&#9835; Auto-detect beats &rarr; markers'; TL.dirtyTL = true;
};
$('#tl-reframe').onclick = async () => {
  const c = tlSelClip(); if (!c) return; const m = tlMediaOf(c), btn = $('#tl-reframe');
  btn.disabled = true; btn.textContent = '⤢ Finding the subject…';
  try {
    const r = await fetch('/api/tl/reframe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ clip: m.id, in: c.in, dur: c.dur, speed: c.speed }) });
    const j = await r.json(); if (!r.ok) throw new Error(j.error);
    const W = tlW(), H = tlH(), mw = m.w, mh = m.h, k0 = Math.min(W / mw, H / mh), S0 = Math.max(W / (mw * k0), H / (mh * k0)) * 100, wpx = mw * k0 * S0 / 100;
    tlPush();
    c.p.uniform = true; c.p.scale = Math.round(S0 * 10) / 10; delete c.kf.scale; delete c.kf.scaleW; delete c.kf.scaleH; c.p.anchor = 'mc';
    const lo = W - wpx / 2, hi = wpx / 2;
    c.kf.pos = j.points.map(([k, cx]) => [k, [Math.round(clamp(W / 2 - (cx - 0.5) * wpx, lo, hi) * 10) / 10, H / 2]]);
    if (c.kf.pos.length < 2) { c.p.pos = c.kf.pos.length ? c.kf.pos[0][1] : [W / 2, H / 2]; delete c.kf.pos; }
    tlChanged(); tlMsg(`Auto Reframe: ${j.points.length} Position X keyframes (${j.method}).`);
  } catch (e) { tlMsg('Auto Reframe failed: ' + e.message); }
  btn.disabled = false; btn.innerHTML = '&#10530; Auto Reframe';
};
TL.proxyLvl = TL.pres > 1 ? TL.pres : 2;
function tlProxyPaint() { const on = TL.pres > 1; for (const id of ['#tl-proxy', '#top-proxy']) { $(id).classList.toggle('on', on); $(id).textContent = on ? `Proxy: ON (${TL.pres === 2 ? '½' : '¼'})` : 'Proxy: OFF'; } }
$('#top-proxy').onclick = () => $('#tl-proxy').click();
$('#tl-proxy').onclick = () => { if (TL.pres > 1) { TL.proxyLvl = TL.pres; TL.pres = 1; } else TL.pres = TL.proxyLvl || 2;
  $('#tl-pres').value = String(TL.pres); try { localStorage.setItem('videoedit.tlpres', TL.pres); } catch (er) {} tlProxyPaint(); TL.dirtyTL = true; tlPaintBin(); };
$('#tl-pres').addEventListener('change', () => { if (TL.pres > 1) TL.proxyLvl = TL.pres; tlProxyPaint(); });
tlProxyPaint();
/* ---------------------------------------------------------------- toolbar, transport, keys */
function tlSetTool(t) { TL.tool = t; $('#tl-tools').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.t === t)); TL.dirtyTL = true; }
$('#tl-tools').onclick = e => { const b = e.target.closest('button'); if (b) tlSetTool(b.dataset.t); };
function tlToggleSnap() { TL.snap = !TL.snap; $('#tl-snap').classList.toggle('on', TL.snap); }
$('#tl-snap').onclick = tlToggleSnap;
function tlAddMarker() { tlPush(); const f = tlFrame(); if (!TL.markers.includes(f)) TL.markers.push(f); TL.markers.sort((a, b) => a - b); TL.dirtyTL = true; }
$('#tl-mark').onclick = tlAddMarker;
$('#tl-clearmk').onclick = () => { tlPush(); TL.markers = []; TL.beats = []; TL.dirtyTL = true; };
$('#tl-beats').onclick = async () => {
  let c = tlSelClip(); const isAud = x => x && (tlMediaOf(x).kind === 'audio' || x.audioOnly);
  if (!isAud(c)) c = tlTrackClips('A1').find(isAud) || tlTrackClips('A2').find(isAud);
  if (!c) { tlMsg('Put a song on A1 (or select an audio clip) first.'); return; }
  const m = tlMediaOf(c), btn = $('#tl-beats'); btn.disabled = true; btn.textContent = '♫ Finding beats…';
  try {
    const r = await fetch(`/api/audio/${m.id}/beats`, { method: 'POST' }), j = await r.json();
    if (!r.ok) throw new Error(j.error);
    TL.beats = j.beats.map(b => c.start / FPS + (b - c.in) / c.speed).filter(t => t >= c.start / FPS && t < (c.start + c.dur) / FPS);
    tlMsg(`${TL.beats.length} beat markers (${j.bpm} BPM) - clips now snap to them.`);
  } catch (e) { tlMsg('Beat detection failed: ' + e.message); }
  btn.disabled = false; btn.innerHTML = '&#9835; Beat markers'; TL.dirtyTL = true;
};
$('#tl-undo').onclick = tlUndo; $('#tl-redo').onclick = tlRedo;
$('#tl-zoom').addEventListener('input', e => tlSetZoom(4 * Math.pow(900 / 4, +e.target.value / 1000), tlXof(TL.t * FPS)));
$('#tl-fitseq').onclick = tlFit;
$('#tl-fullbtn').onclick = () => tlDo('full'); $('#tl-zen').onclick = () => tlDo('zen');
$('#tl-macrostop').onclick = () => macroStop(true); $('#tl-macrocancel').onclick = () => macroStop(false);
$('#tl-scrubq').onclick = () => { SET.scrubLow = !SET.scrubLow; setSave(); $('#tl-scrubq').classList.toggle('on', !!SET.scrubLow); toast(SET.scrubLow ? '<b>Fast scrub on.</b> A quarter of the resolution while you drag the playhead, full when you stop.' : 'Fast scrub off: the preview is always drawn in full.', 'ok'); };
$('#tl-play').onclick = tlPlay;
$('#tl-home').onclick = () => tlSeekF(0); $('#tl-end').onclick = () => tlSeekF(Math.max(0, tlSeqEnd() - 1));
$('#tl-prev').onclick = () => { if (TL.playing) tlPause(); tlSeekF(tlFrame() - 1); };
$('#tl-next').onclick = () => { if (TL.playing) tlPause(); tlSeekF(tlFrame() + 1); };
function tlSetOrient(o) {
  if (!ASPECTS[o] || o === TL.orient) return; tlPush();
  const W0 = tlW(), H0 = tlH(); TL.orient = o;
  const dx = (tlW() - W0) / 2, dy = (tlH() - H0) / 2;      // keep things centred in the new shape
  for (const c of TL.clips) { c.p.pos = [c.p.pos[0] + dx, c.p.pos[1] + dy]; if (c.kf.pos) c.kf.pos.forEach(e2 => { e2[1] = [e2[1][0] + dx, e2[1][1] + dy]; }); }
  tlPaintSeq(); tlChanged();
}
function tlPaintSeq() {
  $('#tl-seqinfo').textContent = `Sequence · ${tlW()}×${tlH()} · ${tlFps()} fps`;
  if (tlActive()) paintAspect(TL.orient);
}
/* ---- Timeline keyboard layout (Settings): Premiere or DaVinci keys, each action can be given another key */
const KEY_ACTS = [['select', 'Selection tool'], ['razor', 'Razor / Blade tool'], ['split', 'Split at the playhead'], ['snap', 'Snap on / off'], ['marker', 'Add a marker'], ['text', 'Add text'],
  ['markIn', 'Mark In'], ['markOut', 'Mark Out'], ['clearMarks', 'Clear In / Out'], ['freeze', 'Freeze Frame'], ['adj', 'Add an Adjustment Layer'], ['fit', 'Fit the timeline'], ['zoomIn', 'Zoom in'], ['zoomOut', 'Zoom out'],
  ['full', 'Full screen preview'], ['zen', 'Zen mode'], ['nextEdit', 'Go to the next cut'], ['prevEdit', 'Go to the previous cut'], ['selAtPlayhead', 'Select the clip under the playhead']];
const KEY_MORE = { full: 'f', zen: 'ctrl+shift+f', nextEdit: 'arrowdown', prevEdit: 'arrowup', selAtPlayhead: 'd' };
const KEY_LAYOUTS = {
  kiru: { select: 'v', razor: 'c', split: 'ctrl+k', snap: 's', marker: 'm', text: 't', markIn: 'i', markOut: 'o', clearMarks: 'x', freeze: 'shift+f', adj: 'shift+a', fit: '\\', zoomIn: '=', zoomOut: '-' },
  capcut: { select: 'a', razor: 'b', split: 'ctrl+b', snap: 'n', marker: 'm', text: 't', markIn: 'i', markOut: 'o', clearMarks: 'alt+x', freeze: 'shift+f', adj: 'shift+a', fit: 'shift+z', zoomIn: 'ctrl+=', zoomOut: 'ctrl+-' },
  fcp: { select: 'a', razor: 'b', split: 'ctrl+b', snap: 'n', marker: 'm', text: 't', markIn: 'i', markOut: 'o', clearMarks: 'alt+x', freeze: 'alt+f', adj: 'shift+a', fit: 'shift+z', zoomIn: 'ctrl+=', zoomOut: 'ctrl+-', selAtPlayhead: 'c' },
  premiere: { select: 'v', razor: 'c', split: 'ctrl+k', snap: 's', marker: 'm', text: 't', markIn: 'i', markOut: 'o', clearMarks: 'x', freeze: 'shift+f', adj: 'shift+a', fit: '\\', zoomIn: '=', zoomOut: '-' },
  davinci: { select: 'a', razor: 'b', split: 'ctrl+b', snap: 'n', marker: 'm', text: 't', markIn: 'i', markOut: 'o', clearMarks: 'alt+x', freeze: 'shift+r', adj: 'shift+a', fit: 'shift+z', zoomIn: 'ctrl+=', zoomOut: 'ctrl+-' } };
const KEY_FIXED = ['ctrl+z', 'ctrl+shift+z', 'ctrl+y', 'ctrl+c', 'ctrl+x', 'ctrl+v', 'ctrl+d', 'ctrl+s', 'ctrl+o', ' ', 'delete', 'backspace', 'shift+delete', 'shift+backspace', 'escape', 'arrowleft', 'arrowright', 'home', 'end', 'j', 'k', 'l', 'f1', 'enter', 'tab'];
const keyLayout = () => KEY_LAYOUTS[SET.keyLayout] ? SET.keyLayout : 'kiru';
const keyOf = act => { const o = (SET.keys || {})[keyLayout()] || {}, L = KEY_LAYOUTS[keyLayout()]; return act in o ? o[act] : act in L ? L[act] : KEY_MORE[act] || ''; };
function keyCombo(e) { let k = (e.key || '').toLowerCase(); k = { '+': '=', '_': '-', '|': '\\' }[k] || k; if (['control', 'shift', 'alt', 'meta'].includes(k)) return '';
  return ((e.ctrlKey || e.metaKey) ? 'ctrl+' : '') + (e.altKey ? 'alt+' : '') + (e.shiftKey ? 'shift+' : '') + k; }
const keyLabel = act => (keyOf(act) || '').split('+').map(p => p === 'ctrl' ? 'Ctrl' : p === 'alt' ? 'Alt' : p === 'shift' ? 'Shift' : p === ' ' ? 'Space' : p.length === 1 ? p.toUpperCase() : p[0].toUpperCase() + p.slice(1)).join('+').replace(/\+$/, '++').replace('=', '+');
const keyAct = e => { const cb = keyCombo(e); if (!cb) return null; const hit = KEY_ACTS.find(a => keyOf(a[0]) === cb); return hit ? hit[0] : null; };
const TL_ACT = {
  select: () => tlSetTool('select'), razor: () => tlSetTool('razor'), snap: () => tlToggleSnap(), marker: () => tlAddMarker(), text: () => tlAddText(), fit: () => tlFit(),
  zoomIn: () => tlSetZoom(TL.view.pps * 1.3, tlXof(TL.t * FPS)), zoomOut: () => tlSetZoom(TL.view.pps / 1.3, tlXof(TL.t * FPS)),
  freeze: () => { const f = tlFrame(), s = tlSelClip(), c = s && f >= s.start && f < s.start + s.dur && !s.audioOnly ? s : tlVRows().slice().reverse().map(tr => TL.clips.find(x => x.track === tr && f >= x.start && f < x.start + x.dur && (tlMediaOf(x) || {}).kind === 'video')).find(Boolean);
    if (c) tlFreeze(c); else toast('Put the playhead on a video clip first.', 'bad'); },
  adj: () => tlAddAdj(),
  split: () => { const f = tlFrame(), c = tlSelClip();
    const list = c && f > c.start && f < c.start + c.dur ? [c] : TL.clips.filter(x => f > x.start && f < x.start + x.dur);
    if (list.length) { tlPush(); let out = TL.clips.filter(x => !list.includes(x)); for (const x of list) out = out.concat(tlSplitAt(x, f)); TL.clips = out; tlChanged(); } },
  markIn: () => { tlPush(); const f = tlFrame(); TL.markIn = f; if (TL.markOut != null && TL.markOut <= f) TL.markOut = null; TL.dirtyTL = true; toast(`In mark at ${tlTC(f)}`, 'ok'); },
  markOut: () => { tlPush(); const f = tlFrame(); TL.markOut = f + 1; if (TL.markIn != null && TL.markIn >= f + 1) TL.markIn = null; TL.dirtyTL = true; toast(`Out mark at ${tlTC(f + 1)}`, 'ok'); },
  clearMarks: () => { if (TL.markIn != null || TL.markOut != null) { TL.markIn = TL.markOut = null; TL.dirtyTL = true; toast('In / Out marks cleared.', 'ok'); } },
};
/* every action a key can start has a name: the keys call tlDo(name), so a macro can record the names and play them back */
Object.assign(TL_ACT, {
  play: () => tlPlay(), undo: () => tlUndo(), redo: () => tlRedo(), copy: () => tlClipKey('c'), cut: () => tlClipKey('x'), paste: () => tlClipKey('v'), duplicate: () => tlClipKey('d'),
  back1: () => { if (TL.playing) tlPause(); tlSeekF(tlFrame() - 1); }, fwd1: () => { if (TL.playing) tlPause(); tlSeekF(tlFrame() + 1); },
  back5: () => { if (TL.playing) tlPause(); tlSeekF(tlFrame() - 5); }, fwd5: () => { if (TL.playing) tlPause(); tlSeekF(tlFrame() + 5); },
  home: () => tlSeekF(0), end: () => tlSeekF(Math.max(0, tlSeqEnd() - 1)),
  liftDel: () => { const c = tlSelClip(); if (c) { tlPush(); TL.clips = TL.clips.filter(x => x !== c); TL.sel = null; tlChanged(); } },
  rippleDel: () => { const c = tlSelClip(); if (c) tlRippleDelete(c); },
  full: () => tlViewMode(document.body.classList.contains('tl-full') ? null : 'full'), zen: () => tlViewMode(document.body.classList.contains('tl-zen') ? null : 'zen'),
  selAtPlayhead: () => { const f = tlFrame(), c = TL_ROWS.map(tr => TL.clips.find(x => x.track === tr && f >= x.start && f < x.start + x.dur)).find(Boolean); if (c) { TL.sel = c.id; tlChanged(); } },
  nextEdit: () => { const f = tlFrame(), pts = [...new Set(TL.clips.flatMap(c => [c.start, c.start + c.dur]))].filter(p => p > f).sort((a, b) => a - b); if (pts.length) tlSeekF(pts[0]); },
  prevEdit: () => { const f = tlFrame(), pts = [...new Set(TL.clips.flatMap(c => [c.start, c.start + c.dur]))].filter(p => p < f).sort((a, b) => b - a); if (pts.length) tlSeekF(pts[0]); },
});
const ACT_NAMES = { play: 'Play / pause', undo: 'Undo', redo: 'Redo', copy: 'Copy', cut: 'Cut', paste: 'Paste', duplicate: 'Duplicate', back1: 'Back 1 frame', fwd1: 'Forward 1 frame', back5: 'Back 5 frames', fwd5: 'Forward 5 frames',
  home: 'Go to start', end: 'Go to end', liftDel: 'Lift delete (leave the gap)', rippleDel: 'Ripple delete (close the gap)' };
const actName = a => ACT_NAMES[a] || (KEY_ACTS.find(k => k[0] === a) || [0, a])[1];
const MACRO = { rec: null };
function tlDo(a) { if (!TL_ACT[a]) return; if (MACRO.rec && a !== 'undo' && a !== 'redo') { MACRO.rec.push(a); macroPaintRec(); } TL_ACT[a](); }
const macroOfKey = e => { if (MACRO.rec) return null; const cb = keyCombo(e); return cb ? (SET.macros || []).find(m => m.key === cb && (m.steps || []).length) || null : null; };
function macroRun(m) { const was = MACRO.rec; MACRO.rec = null; let n = 0; for (const a of m.steps) { if (TL_ACT[a] && a !== 'play') { TL_ACT[a](); n++; } } MACRO.rec = was; toast(`Macro <b>${esc(m.name)}</b>: ${n} step${n === 1 ? '' : 's'}.`, 'ok'); }
function macroPaintRec() { const el = $('#tl-macrorec'); el.classList.toggle('hidden', !MACRO.rec); if (MACRO.rec) $('#tl-macrorec-n').textContent = MACRO.rec.length + (MACRO.rec.length === 1 ? ' step' : ' steps'); }
function macroStart() { MACRO.rec = []; setClose(); if (!tlActive()) setAppMode('timeline'); macroPaintRec(); toast('<b>Recording a macro.</b> Do the steps with their keys (split, delete, move by frames, markers&hellip;). Click <b>Stop</b> when done.', 'ok'); }
function macroStop(keep) { const steps = MACRO.rec || []; MACRO.rec = null; macroPaintRec(); if (!keep) return;
  if (!steps.length) { toast('Nothing was recorded: a macro records the things you do <b>with keys</b> in the Timeline.', 'bad'); return; }
  SET.macros = SET.macros || []; SET.macros.push({ name: 'Macro ' + (SET.macros.length + 1), key: '', steps }); setSave(); setOpen(); SETK.waitM = SET.macros.length - 1; setPaint();
  const box = $('#set-macros'); if (box) box.scrollIntoView({ block: 'center' }); }
/* Full Screen preview (F) and Zen mode: only the Program monitor is left; Esc brings everything back */
function tlViewMode(mode) {
  document.body.classList.toggle('tl-full', mode === 'full'); document.body.classList.toggle('tl-zen', mode === 'zen');
  try { const b = kShell(); if (b && b.full) b.full(!!mode); } catch (e) {}
  $('#tl-zen').classList.toggle('on', mode === 'zen'); $('#tl-fullbtn').classList.toggle('on', mode === 'full');
  if (mode) toast(mode === 'zen' ? '<b>Zen mode.</b> Only the preview and Play are left. <b>Esc</b> brings everything back.' : '<b>Full screen preview.</b> <b>Esc</b> or <b>F</b> brings the panels back.', 'ok');
  TL.dirtyTL = true; requestAnimationFrame(() => { TL.dirtyTL = true; });
}
function tlViewExit() { if (!document.body.classList.contains('tl-full') && !document.body.classList.contains('tl-zen')) return false; tlViewMode(null); return true; }
function keysPaint() {            // the keys shown on the Timeline's own buttons follow the layout
  const set = (sel, act, tip) => { const b = $(sel); if (!b) return; const kb = b.querySelector('kbd'); if (kb) kb.textContent = keyLabel(act); if (tip) b.title = tip.replace('%', keyLabel(act)); };
  set('#tl-tools [data-t=select]', 'select', 'Selection tool (%): move clips, drag edges to trim'); set('#tl-tools [data-t=razor]', 'razor', 'Razor tool (%): click a clip to cut it');
  set('#tl-addtext', 'text', 'Add a text layer at the playhead (%)');
  set('#tl-snap', 'snap', "Snap (%). ON: clips and trims snap to the playhead, to the edges and the middle of other clips, to your markers and beat markers; a picture you drag in the Program monitor snaps to the centre of the frame. OFF: everything moves freely.");
  set('#tl-addadj', 'adj', 'Add an Adjustment Layer at the playhead (%): its effects, colour and blur change everything on the tracks below it');
}
window.addEventListener('keydown', e => {
  if (!tlActive()) return;
  if (!$('#settings').classList.contains('hidden')) return;
  if (!$('#help').classList.contains('hidden') || !$('#overlay').classList.contains('hidden') || !$('#q-modal').classList.contains('hidden') || !$('#qa-modal').classList.contains('hidden')) return;
  const ae = document.activeElement, k = e.key.toLowerCase(), C = e.ctrlKey || e.metaKey;
  const typing = ae && (ae.tagName === 'TEXTAREA' || ae.tagName === 'SELECT' || (ae.tagName === 'INPUT' && /^(text|number|search)$/i.test(ae.type)));
  if (typing || e.key === 'F1') return;
  if (TL.tap) {                                       // Tap to Sync: Space = a marker on the beat, Esc = stop
    if (e.code === 'Space') { e.preventDefault(); if (ae && ae.blur) ae.blur(); if (!e.repeat) tlTapHit(); return; }
    if (e.key === 'Escape') { e.preventDefault(); tlTapStop(); return; }
  }
  if (e.key === 'Escape' && tlViewExit()) { e.preventDefault(); return; }
  { const mc = macroOfKey(e); if (mc) { e.preventDefault(); if (!e.repeat) macroRun(mc); return; } }
  if (e.code === 'Space') { e.preventDefault(); if (ae && ae.blur) ae.blur(); if (!e.repeat) tlDo('play'); return; }      // one tap = one play / pause, however long the key is held
  if (C && k === 'z') { e.preventDefault(); tlDo(e.shiftKey ? 'redo' : 'undo'); return; }
  if (C && k === 'y') { e.preventDefault(); tlDo('redo'); return; }
  if (C && !e.shiftKey && (k === 'c' || k === 'x' || k === 'v' || k === 'd')) { e.preventDefault(); tlDo({ c: 'copy', x: 'cut', v: 'paste', d: 'duplicate' }[k]); return; }
  { const act = keyAct(e); if (act) { e.preventDefault(); if (!e.repeat || act === 'zoomIn' || act === 'zoomOut') tlDo(act); return; } }
  { const cb = keyCombo(e); if (cb === '\\' || cb === 'shift+z') { e.preventDefault(); tlDo('fit'); return; } }          // Zoom to Fit: both keys, in every layout (unless you gave one of them to something else)
  if (C || e.altKey) return;
  if (k.startsWith('arrow') && ae && ae.tagName === 'INPUT') return;
  if (k === 'arrowleft' || k === 'arrowright') { e.preventDefault(); tlDo((k === 'arrowleft' ? 'back' : 'fwd') + (e.shiftKey ? '5' : '1')); return; }
  if (k === 'home') { tlDo('home'); return; } if (k === 'end') { tlDo('end'); return; }
  if (k === 'delete' || k === 'backspace') { if (tlSelClip()) { e.preventDefault(); tlDo(e.shiftKey ? 'rippleDel' : 'liftDel'); } return; }          // Shift+Delete: Ripple Delete (closes the gap). Delete / Backspace: Lift (leaves the gap)
  if (k === 'k') { if (TL.playing) tlPause(); return; } if (k === 'l') { if (!TL.playing) tlPlay(); return; } if (k === 'j') { if (TL.playing) tlPause(); tlSeekF(Math.max(0, tlFrame() - (e.shiftKey ? 5 : 1) * FPS)); return; }
  if (k === 'escape') { TL.sel = null; tlChanged(); return; }
}, true);

/* ---------------------------------------------------------------- render */
/* for the render: every transition gets its frames as two short clips of their own (tail of the outgoing clip, head of the incoming one) */
function tlTrPieces(clips) {
  const ws = clips.map(c => tlTrOf(c, clips)).filter(Boolean); if (!ws.length) return clips;
  const body = new Map(), out = [], cut = (c, f) => { const [L, R] = tlSplitAt(c, f); L.p.fadeOut = 0; R.p.fadeIn = 0; delete L.xfo; delete R.xfi; return [L, R]; };
  const inTr = new Set(ws.flatMap(w => [w.A.id, w.B.id])), bake = c => { const q = JSON.parse(JSON.stringify(moClip(c))); q._baked = true; delete q.tr; return q; };
  for (const c of clips) if (!inTr.has(c.id)) out.push(c); else body.set(c.id, bake(c));
  ws.forEach((w, k) => { const key = 't' + k, tag = { k: key, t: w.t, h1: w.h1, h2: w.h2, ez: w.ez, col: w.t === 'xwin' ? winPlan(w.col) : w.col };
    let A = body.get(w.A.id), B = body.get(w.B.id); if (!A || !B) return;
    const [a1, a2] = cut(A, w.B.start - w.h1), [b1, b2] = cut(B, w.B.start + w.h2);
    a2.trp = { ...tag, side: 'a' }; b1.trp = { ...tag, side: 'b' }; out.push(a2, b1);
    body.set(w.A.id, a1 === a2 ? null : a1); body.set(w.B.id, b1 === b2 ? null : b2); });
  for (const c of body.values()) if (c && !c.trp) out.push(c);
  return out;
}
function tlPlan(clips) {
  clips = tlTrPieces(clips || TL.clips);
  return { orient: TL.orient, fps: tlFps(), export: { ...S.exp }, tracks: Object.fromEntries(TL_ROWS.map(tr => [tr, { off: tlDim(tr), duck: !!(TL.tracks[tr] || {}).duck }])),
    clips: clips.filter(c => (tlMediaOf(c) || {}).status === 'ready').map(c => { const m = tlMediaOf(c); c = moClip(c);
      if (c.p.bgr && c.p.bgr.on && !bgrUrl(m, c.p.bgr)) throw new Error(`Background removal for ${m.name} isn't ready yet. Wait for it to finish (Effect Controls shows the progress).`);
      if (c.text) return Object.assign(tlTextPlan(c), { mb: mbOf(c) });
      if (c.adj) return { atr: c.tr && tlTrCam(c.tr.t) && c.dur >= 4 ? { t: c.tr.t, h1: Math.floor(c.dur / 2) } : null, track: c.track, kind: 'adj', media: null, start: c.start, dur: c.dur, in: 0, speed: 1, p: { ...c.p, crop: { ...c.p.crop }, bgr: null }, kf: Object.fromEntries(Object.entries(c.kf).filter(([k]) => ['opacity', 'pos', 'scale', 'rot'].includes(k))), ke: c.ke || {}, fx: c.fx || [] };
      const pB = c.p.bgr && c.p.bgr.on ? { ...c.p.bgr, bgClip: c.p.bgr.bg === 'bin' && TL.mediaById[c.p.bgr.bgClip] ? TL.mediaById[c.p.bgr.bgClip].id : null } : null;
      return { mb: mbOf(c), track: c.track, media: m.id, kind: m.kind === 'audio' ? 'audio' : 'clip', start: c.start, dur: c.dur, in: c.in, speed: c.speed, trp: c.trp || null,
        p: { ...c.p, crop: { ...c.p.crop }, ...(pB ? { bgr: pB } : {}), ...(tlIsV(c.track) && tlMutedA(c.track) ? { mute: true } : {}) }, kf: c.kf, ke: c.ke || {}, fx: c.fx || [], flow: c.flow !== false, curve: tlCurveOn(c) ? { on: true, v: c.curve.v, u: curveU(c.curve), ease: c.curve.ease !== false } : null }; }) };
}
function tlRangeClips() {            // the clips between the In and Out marks, moved to start at 0
  const a = TL.markIn != null ? TL.markIn : 0, b = TL.markOut != null ? TL.markOut : tlSeqEnd(); let list = JSON.parse(JSON.stringify(TL.clips));
  const cut = f => { let out = []; for (const c of list) out = out.concat(f > c.start && f < c.start + c.dur ? tlSplitAt(c, f) : [c]); list = out; };
  cut(a); cut(b); return list.filter(c => c.start >= a && c.start + c.dur <= b).map(c => { c.start -= a; return c; });
}
const tlExportClips = () => (TL.markIn != null || TL.markOut != null) && $('#tx-range').checked ? tlRangeClips() : TL.clips;
async function tlRender() {
  if (!tlExportClips().some(c => (tlMediaOf(c) || {}).status === 'ready')) { toast('<b>Nothing to export.</b> The timeline is empty: drag a clip from the Project bin onto a track first.', 'bad'); tlMsg('The timeline is empty.'); return; }
  if (TL.playing) tlPause();
  if (!(await diskOk(tlSeqEnd() / FPS))) return;
  await fontsReady();
  ov.classList.remove('hidden'); ovState('rendering'); $('#ov-eta').textContent = ''; poll.eta = null;
  $('#ov-title').textContent = 'Exporting the timeline'; $('#ov-fill').style.width = '0%'; $('#ov-pct').textContent = '0%';
  $('#ov-meta').textContent = 'starting…'; $('#ov-note').textContent = '';
  const r = await fetch('/api/tl/render', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(tlPlan(tlExportClips())) });
  const j = await r.json();
  if (!r.ok) { $('#ov-title').textContent = 'Can’t export'; $('#ov-note').textContent = j.error; ovState('error'); return; }
  job = j.id; poll();
}
/* ---- export dialog: the same formats, sizes and presets as Beat Sync (shared S.exp) */
function tlExportPaint() {
  const E = S.exp, ow = Math.floor(tlW() * E.scale / 2) * 2, oh = Math.floor(tlH() * E.scale / 2) * 2, T = tlSeqEnd();
  $('#tx-sub').textContent = `${ow}×${oh} · 30 fps · ${tlTC(T)} long`;
  $('#tx-fmt').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.f === E.fmt));
  $('#tx-q').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.q === E.q));
  $('#tx-scale').querySelectorAll('button').forEach(b => b.classList.toggle('on', Math.abs(+b.dataset.s - E.scale) < 0.01));
  $('#tx-presets').querySelectorAll('button').forEach((b, i) => { const P = EX_PRESETS[i][1]; b.classList.toggle('on', P.o === TL.orient && P.fmt === E.fmt && P.q === E.q && Math.abs(P.scale - E.scale) < 0.01); });
  $('#tl-render').textContent = `Export ${({ h264: 'MP4', hevc: 'HEVC', prores: 'ProRes', webm: 'WebM' })[E.fmt]}`;
  const rng = TL.markIn != null || TL.markOut != null; $('#tx-range-l').classList.toggle('hidden', !rng);
  if (rng) $('#tx-range-t').textContent = `Only between the In and Out marks (${tlTC(TL.markIn != null ? TL.markIn : 0)} – ${tlTC(TL.markOut != null ? TL.markOut : tlSeqEnd())})`;
}
function tlExportOpen() {
  if (!TL.clips.length) { tlMsg('The timeline is empty.'); toast('The timeline is empty. Drag media from the Project bin onto a track first.', 'bad'); return; }
  if (TL.playing) tlPause();
  if (!$('#tx-presets').children.length) $('#tx-presets').innerHTML = EX_PRESETS.map(([n], i) => `<button data-i="${i}">${n}</button>`).join('');
  tlExportPaint(); $('#tl-export').classList.remove('hidden');
}
const tlExportClose = () => $('#tl-export').classList.add('hidden');
$('#tx-cancel').onclick = tlExportClose;
$('#tl-export').addEventListener('click', e => { if (e.target.id === 'tl-export') tlExportClose(); });
window.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#tl-export').classList.contains('hidden')) { e.preventDefault(); e.stopImmediatePropagation(); tlExportClose(); } }, true);
$('#tx-presets').onclick = e => { const b = e.target.closest('button'); if (!b) return; const P = EX_PRESETS[+b.dataset.i][1]; Object.assign(S.exp, { fmt: P.fmt, q: P.q, scale: P.scale }); tlSetOrient(P.o); tlExportPaint(); };
$('#tx-fmt').onclick = e => { const b = e.target.closest('button'); if (b) { S.exp.fmt = b.dataset.f; tlExportPaint(); } };
$('#tx-q').onclick = e => { const b = e.target.closest('button'); if (b) { S.exp.q = b.dataset.q; tlExportPaint(); } };
$('#tx-scale').onclick = e => { const b = e.target.closest('button'); if (b) { S.exp.scale = +b.dataset.s; tlExportPaint(); } };
$('#tl-render').onclick = () => { tlExportClose(); tlRender(); };

/* ---------------------------------------------------------------- loop */
function tlLoop() {
  if (!tlActive()) { TL.looping = false; tlEls.forEach(r => r.el.pause()); return; }
  TL.looping = true;
  try {
    if (TL.playing) {
      TL.t = TL.t0 + (performance.now() - TL.p0) / 1000;
      const pv = TL.prv;                                   // a preset preview: play the animation once, then go back
      if (pv && tlFrame() >= pv.end) { tlPause(); tlSeekF(pv.back); }
      if (tlFrame() >= tlSeqEnd()) { TL.t = Math.max(0, tlSeqEnd() - 1) / FPS; tlPause(); }
      const PX = tlXof(TL.t * FPS), w = tlArea.clientWidth;          // page along while playing
      if (PX > w - 40) { TL.view.x0 = clamp(TL.t - 40 / TL.view.pps, 0, tlScrollMax() + 1e9); }
      TL.dirtyTL = true;
      if ((TL.fxTick = (TL.fxTick || 0) + 1) % 6 === 0) tlPaintFx();
    }
    tlSync(); tlDrawMonitor();
    if (TL.dirtyTL) { tlDrawTimeline(); TL.dirtyTL = false; }
  } catch (err) { console.error(err); }
  requestAnimationFrame(tlLoop);
}
window.addEventListener('resize', () => { TL.dirtyTL = true; });
tlPaintBin(); tlPaintFx(); tlPaintUndo();
/* ---------------------------------------------------------------- speed graph editor (Time Remapping) */
const tlCg = $('#tl-cg'), tlCgx = tlCg.getContext('2d'); let tlCgDrag = null;
const tlCgClip = () => { const c = tlSelClip(); if (!c || c.text || c.audioOnly || tlMediaOf(c).kind === 'photo' || tlMediaOf(c).kind === 'audio') return null; if (!c.curve) c.curve = { on: false, v: [1, 1, 1, 1], ease: true }; return c; };
function tlCgGeom() { const w = tlCg.clientWidth || 300, h = tlCg.clientHeight || 132, pl = 34, pr = 14, pt = 12, pb = 18;
  return { w, h, pl, pr, pt, pb, Xu: u => pl + u * (w - pl - pr), Y: v => pt + (CG_HI - Math.log2(v)) / (CG_HI - CG_LO) * (h - pt - pb), V: y => Math.pow(2, CG_HI - (y - pt) / (h - pt - pb) * (CG_HI - CG_LO)) }; }
function tlPaintGraph() {
  const c = tlSelClip(), box = $('#tl-graphbox'); const ok = !!(c && !c.text && !c.audioOnly && tlMediaOf(c).kind !== 'photo' && tlMediaOf(c).kind !== 'audio'); box.classList.toggle('hidden', !ok); if (!ok) return;
  const cv = c.curve || { on: false, v: [1, 1, 1, 1], ease: true }, on = !!cv.on, U = curveU(cv), last = cv.v.length - 1;
  box.classList.toggle('off', !on); $('#tl-cg-on').checked = on; $('#tl-cg-ease').checked = cv.ease !== false; $('#tl-flow').checked = c.flow !== false;
  $('#tl-speed').disabled = on; $('#tl-speed-n').disabled = on; $('#tl-speed-pre').classList.toggle('hidden', on);
  if (!$('#tl-s-time').open) return;
  const [w, h] = sizeCanvas(tlCg, tlCgx), G = tlCgGeom(), x = tlCgx; x.clearRect(0, 0, w, h);
  x.font = '11px ui-monospace, Consolas, monospace'; x.textAlign = 'right'; x.textBaseline = 'middle';
  for (const g of [0.25, 0.5, 1, 2, 4, 8]) { const y = G.Y(g); x.strokeStyle = g === 1 ? '#5a5c64' : '#26272c'; x.lineWidth = 1; x.beginPath(); x.moveTo(G.pl, y); x.lineTo(w - G.pr, y); x.stroke(); x.fillStyle = '#85837d'; x.fillText(g + 'x', G.pl - 4, y); }
  const cvd = { v: cv.v, u: U, ease: cv.ease !== false };
  x.strokeStyle = on ? ACC : '#85837d'; x.lineWidth = 2.5; x.beginPath(); for (let i = 0; i <= 120; i++) { const u = i / 120, X = G.Xu(u), Y = G.Y(curveSpeed(cvd, u)); i ? x.lineTo(X, Y) : x.moveTo(X, Y); } x.stroke();
  const f = tlFrame(); if (f >= c.start && f < c.start + c.dur) { const X = G.Xu((f - c.start) / c.dur); x.strokeStyle = '#ff4d4d'; x.lineWidth = 1.5; x.beginPath(); x.moveTo(X, G.pt - 6); x.lineTo(X, h - G.pb + 4); x.stroke(); }
  if (cv.v.length <= 16) cv.v.forEach((v, i) => { const X = G.Xu(U[i]), Y = G.Y(v); x.fillStyle = on ? ACC : '#6b6a66'; x.strokeStyle = '#0e0f12'; x.lineWidth = 2; x.beginPath(); x.arc(X, Y, tlCgDrag && tlCgDrag.i === i ? 8 : 6.5, 0, Math.PI * 2); x.fill(); x.stroke();
    x.fillStyle = '#f1efea'; x.textAlign = i === 0 ? 'left' : i === last ? 'right' : 'center'; x.textBaseline = 'bottom'; x.fillText(fmtSpeed(v), X + (i === 0 ? 8 : i === last ? -8 : 0), Y < 26 ? Y + 24 : Y - 9); });
  const m = tlMediaOf(c), used = on ? tlCtab(c).O[c.dur] : c.dur * c.speed / FPS, need = m.kind === 'video' && m.dur ? c.in + used - m.dur : 0;
  $('#tl-cg-avg').textContent = on ? 'avg ' + fmtSpeed(used / (c.dur / FPS)) : '';
  $('#tl-cg-note').classList.toggle('warnc', on && need > 0.05);
  $('#tl-cg-note').textContent = !on ? 'Switch it on (or drag a dot) to ramp the speed inside this clip. The clip keeps its length on the timeline.'
    : need > 0.05 ? `⚠ This ramp needs ${used.toFixed(2)}s of video but the file has only ${Math.max(0, m.dur - c.in).toFixed(2)}s left from its in-point: the end freezes on the last frame.`
    : `Uses ${used.toFixed(2)}s of the file across this ${(c.dur / FPS).toFixed(2)}s clip. A speed-graph clip plays without its own sound.`;
}
function tlCgHit(e) { const c = tlCgClip(), r = tlCg.getBoundingClientRect(), X = e.clientX - r.left, Y = e.clientY - r.top, G = tlCgGeom(), U = curveU(c.curve);
  let best = 0; for (let i = 1; i < U.length; i++) if (Math.abs(G.Xu(U[i]) - X) < Math.abs(G.Xu(U[best]) - X)) best = i;
  return { i: best, on: Math.hypot(G.Xu(U[best]) - X, G.Y(c.curve.v[best]) - Y) < 14, u: clamp((X - G.pl) / (G.w - G.pl - G.pr), 0, 1), v: G.V(Y) }; }
const tlCgDone = () => { TL.dirtyTL = true; tlPaintFx(); };
tlCg.addEventListener('pointerdown', e => { const c = tlCgClip(); if (!c || e.button) return; tlPush(); const h = tlCgHit(e); tlCgDrag = { i: h.i }; tlCg.setPointerCapture(e.pointerId); c.curve.on = true; tlCgDone(); });
tlCg.addEventListener('pointermove', e => { if (!tlCgDrag) return; const c = tlCgClip(); if (!c) return; const h = tlCgHit(e), i = tlCgDrag.i, n = c.curve.v.length; let v = h.v; if (Math.abs(Math.log2(v)) < 0.08) v = 1;
  c.curve.v[i] = clamp(Math.round(v * 100) / 100, 0.1, 10);
  if (i > 0 && i < n - 1 && !e.shiftKey) { const U = c.curve.u = curveU(c.curve).slice(); U[i] = clamp(Math.round(h.u * 200) / 200, U[i - 1] + 0.04, U[i + 1] - 0.04); }
  TL.dirtyTL = true; tlPaintGraph(); });
const tlCgEnd = () => { if (tlCgDrag) { tlCgDrag = null; tlCgDone(); } };
tlCg.addEventListener('pointerup', tlCgEnd); tlCg.addEventListener('pointercancel', tlCgEnd); tlCg.addEventListener('lostpointercapture', tlCgEnd);
tlCg.addEventListener('dblclick', e => { const c = tlCgClip(); if (!c) return; const h = tlCgHit(e), cv = c.curve; tlPush();
  if (h.on) cv.v[h.i] = 1;
  else if (cv.v.length < CG_MAX) { const U = cv.u = curveU(cv).slice(); let k = 0; while (k < U.length - 1 && U[k + 1] < h.u) k++; if (h.u - U[k] < 0.04 || U[k + 1] - h.u < 0.04) return;
    const v = Math.round(curveSpeed({ v: cv.v, u: U, ease: cv.ease !== false }, h.u) * 100) / 100; U.splice(k + 1, 0, Math.round(h.u * 200) / 200); cv.v.splice(k + 1, 0, v); cv.on = true; }
  else { toast(`A speed graph can have up to ${CG_MAX} keyframes.`, 'bad'); return; }
  tlCgDone(); });
tlCg.addEventListener('contextmenu', e => { e.preventDefault(); const c = tlCgClip(); if (!c) return; const h = tlCgHit(e), cv = c.curve; if (!h.on || h.i === 0 || h.i === cv.v.length - 1 || cv.v.length <= 2) return; tlPush(); cv.u = curveU(cv).slice(); cv.u.splice(h.i, 1); cv.v.splice(h.i, 1); tlCgDone(); });
$('#tl-cg-on').addEventListener('change', e => { const c = tlCgClip(); if (!c) return; tlPush(); c.curve.on = e.target.checked; tlCgDone(); });
$('#tl-cg-ease').addEventListener('change', e => { const c = tlCgClip(); if (!c) return; tlPush(); c.curve.ease = e.target.checked; tlCgDone(); });
$('#tl-vel-style').innerHTML = VEL_STYLES.filter(x => x[0] !== 'off').map(([k, n]) => `<option value="${k}">${n}</option>`).join('');
$('#tl-vel-go').onclick = () => { const c = tlCgClip(); if (!c) return;
  const ev = +$('#tl-vel-every').value || 1, mk = TL.markers.filter((f, i) => i % ev === 0).map(f => f - c.start).filter(k => k > 2 && k < c.dur - 2);
  if (!mk.length) { toast('No beat markers under this clip. Add them with <b>Beat markers</b> (from the music) or <b>Tap to Sync</b>, then Apply again.', 'bad'); return; }
  tlPush(); const v = velValues(new Array(Math.max(2, c.dur)).fill(1), [0, ...mk, c.dur], VEL_SHAPE[$('#tl-vel-style').value], +$('#tl-vel-depth').value, c.speed || 1), n = velNodes(v);
  c.curve = { on: true, v: n.v, u: n.u, ease: false }; tlCgDone();
  toast(`<b>Velocity</b> on this clip: ${mk.length} beat${mk.length > 1 ? 's' : ''}. Play it, or drag the curve.`, 'ok'); };
$('#tl-flow').addEventListener('change', e => { const c = tlCgClip(); if (!c) return; tlPush(); c.flow = e.target.checked; TL.dirtyTL = true; });
$('#tl-cg-presets').onclick = e => { const b = e.target.closest('button'), c = tlCgClip(); if (!b || !c) return; tlPush(); c.curve.v = CG_PRESETS[b.dataset.p].slice(); delete c.curve.u; c.curve.on = b.dataset.p !== 'flat' || c.curve.on; tlCgDone(); };
$('#tl-s-time').addEventListener('toggle', () => tlPaintGraph());
