/* =====================================================================================
   BACKGROUND REMOVAL (shared by Beat Sync + Timeline): the cached RVM matte as the alpha, refined like the render
   (Expand / Edge clean are baked into the matte file by OpenCV; Threshold + Feather are done here = lut + gblur).
   ===================================================================================== */
const BGR0 = () => ({ on: false, bg: 'transparent', color: '#00b140', bgClip: null, feather: 2, expand: 0, thresh: 0, clean: 0, mask: false, model: 'auto' });
const MATTE = {};                       // clip id + refinement -> {status, pct, url, provider, error}
const bgrKey = b => `e${b.expand | 0}c${b.clean | 0}${({ people: 'p', any: 's' })[b.model] || 'a'}`;
/* what the user marked by hand in the Fix window: [{t: seconds in the clip, m: PNG (opaque = stays)}], kept with the clip in the bin and on the Timeline */
const cutHolders = id => [...S.bin, ...((typeof TL !== 'undefined' && TL.media) || [])].filter(x => x && x.id === id);
const cutMarks = e => { if (!e) return []; if (e.marks && e.marks.length) return e.marks; const h = cutHolders(e.id).find(x => x.marks && x.marks.length); return h ? h.marks : []; };
const CUTSIG = {};                      // clip id -> the marks the engine has now
function cutSetMarks(e, marks) { const L = marks.slice().sort((a, b) => a.t - b.t); for (const x of new Set([e, ...cutHolders(e.id)])) { if (L.length) x.marks = L; else delete x.marks; } cutForget(e.id); }
function cutForget(id) { delete CUTSIG[id]; for (const k in MATTE) if (k.startsWith(id + ':')) { MATTE[k].dead = true; delete MATTE[k]; } }
async function cutPush(e) { const L = cutMarks(e), key = JSON.stringify(L.map(m => [m.t, m.m.length, m.m.slice(-60)])); if (CUTSIG[e.id] === key) return;
  const r = await fetch(`/api/clip/${e.id}/marks`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ marks: L }) }); if (r.ok) CUTSIG[e.id] = key; }
/* the finished cut-out, or null while it is being made. Asking for one that was never started (a project that was just opened) starts it. */
function bgrUrl(e, b) {
  const st = e && e.id && MATTE[e.id + ':' + bgrKey(b)];
  if (!st && e && e.id && b && b.on && e.status !== 'missing' && matteWanted(e)) bgrEnsure(e, b);
  return st && st.status === 'ready' ? st.url : null;
}
function bgrStartAll() {               // after opening a project: every cut-out in it, so nothing has to be touched first
  for (const k in S.cut) { const r = S.cut[k]; if (!r) continue; const e = S.binById[r.b]; if (r.bgr && r.bgr.on) bgrUrl(e, r.bgr); for (const v of r.ovs || []) if (v && v.bgr && v.bgr.on) bgrUrl(S.binById[v.lid], v.bgr); }
  for (const o of S.govs || []) if (o && o.bgr && o.bgr.on) bgrUrl(S.binById[o.lid], o.bgr);
  for (const c of TL.clips) if (c.p && c.p.bgr && c.p.bgr.on) bgrUrl(tlMediaOf(c), c.p.bgr);
}
const BGR_BARE = { bs: () => true };     // per panel: is there really nothing behind the cut-out?
const BGR_RP = {};                      // who shows a matte's progress: one repaint function per panel (Beat Sync cut, Timeline clip, overlay)
/* does anything in the edit still want the background of this clip removed? (switched off, or its cut / layer deleted: no) */
function matteWanted(e) {
  const on = o => !!(o && o.on), mine = lid => lid != null && (S.binById[lid] || {}).id === e.id;
  for (const k in S.cut) { const r = S.cut[k]; if (!r) continue; if (on(r.bgr) || on(r.co)) { if (mine(r.b) || (r.panes || []).some(p => p && mine(p.b))) return true; } if ((r.ovs || []).some(v => v && on(v.bgr) && mine(v.lid)) || (r.cards || []).some(c => c && on(c.bgr) && mine(c.lid))) return true; }
  if ((S.govs || []).some(o => o && on(o.bgr) && mine(o.lid))) return true;
  return (CUTFIX.e && CUTFIX.e.id === e.id) || TL.clips.some(c => c.p && on(c.p.bgr) && (tlMediaOf(c) || {}).id === e.id);
}
function bgrEnsure(e, b) {              // start / follow the matte job for this clip + refinement; the real % comes from the tool every 0.4 s
  if (!e || !e.id) return;
  const key = e.id + ':' + bgrKey(b), st = MATTE[key];
  if (st && (st.status === 'ready' || st.polling)) return;
  const me = MATTE[key] = Object.assign(st || {}, { status: 'processing', pct: 0, polling: true });
  const go = async () => {
    if (me.dead) return;                 // (the marks changed: a newer round has taken over)
    try { await cutPush(e); } catch (x) {}
    if (me.dead) return;
    if (!matteWanted(e)) { delete MATTE[key]; fetch(`/api/clip/${e.id}/matte`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"stop":true}' }).catch(() => {}); return; }
    const r = await fetch(`/api/clip/${e.id}/matte`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ expand: b.expand, clean: b.clean, model: b.model || 'auto' }) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : { status: 'error', error: 'The tool isn’t responding.' };
    if (me.dead) return;
    if (r && !r.ok) j.status = 'error';
    Object.assign(me, j);
    if (j.status === 'processing') { setTimeout(go, 400); } else me.polling = false;
    for (const k in BGR_RP) { try { BGR_RP[k](); } catch (x) {} }
  };
  go();
}
function bgrPaint(pf, b, e) {
  const set = (id, v, lab) => { const el = $(`#${pf}-bgr-${id}`); if (!el) return; if (document.activeElement !== el) { if (el.type === 'checkbox') el.checked = !!v; else el.value = v; }
    const l = $(`#${pf}-bgr-${id}-v`); if (l && lab != null) l.textContent = lab; };
  set('on', b.on); set('bg', b.bg); set('model', b.model || 'auto'); set('feather', b.feather, b.feather + ' px'); set('expand', b.expand, (b.expand > 0 ? '+' : '') + b.expand + ' px');
  set('thresh', b.thresh, b.thresh); set('clean', b.clean, b.clean); set('mask', b.mask);
  const bins = S.bin.filter(x => ready(x) && x !== e);
  const cs = $(`#${pf}-bgr-clip`), keep = b.bgClip;
  cs.innerHTML = bins.length ? bins.map(x => `<option value="${x.lid}">${esc(x.name)}</option>`).join('') : '<option value="">(nothing else in the bin)</option>';
  if (keep && bins.some(x => x.lid === keep)) cs.value = keep;
  $(`#${pf}-bgr-cliprow`).classList.toggle('hidden', b.bg !== 'bin');
  set('color', b.color || '#00b140', (b.color || '#00b140').toUpperCase()); $(`#${pf}-bgr-colrow`).classList.toggle('hidden', b.bg !== 'color');
  { // Transparent + nothing behind it = black in the exported file (MP4 / WebM / ProRes 422 carry no transparency): say so, with one-click fixes
    const w = $(`#${pf}-bgr-warn`), bare = b.on && b.bg === 'transparent' && (BGR_BARE[pf] ? BGR_BARE[pf]() : true);
    w.classList.toggle('hidden', !bare);
    if (bare && !w.firstChild) w.innerHTML = `<b>This exports with a black background.</b> ${pf === 'tl' ? 'Nothing is on a track below this clip, and a video file cannot be see-through.' : 'Nothing is behind a cut, and a video file cannot be see-through.'}` +
      `<br><button class="btn sm" data-bgfix="color">Pick a colour</button><button class="btn sm" data-bgfix="white">White</button><button class="btn sm" data-bgfix="bin">Use a clip</button>`; }
  $(`[data-bgr="${pf}"]`).querySelectorAll('.srow, .chk').forEach(el => { if (el.id !== `${pf}-bgr-cliprow` || b.bg === 'bin') el.style.opacity = b.on ? '' : '.45'; });
  const st = e && e.id && MATTE[e.id + ':' + bgrKey(b)];
  $(`#${pf}-bgr-st`).textContent = !b.on ? '' : !st ? 'Starting…' : st.status === 'ready' ? `✓ Ready${st.used ? ' · ' + (st.used === 'marks' ? T('follows what you marked') : st.used === 'track' ? T('follows the subject') : st.used === 'people' ? T('found a person') : T('found the subject')) : ''}${st.provider ? ' · ' + st.provider : ''} · re-renders reuse it` :
    st.status === 'error' ? '⚠ ' + (st.error || 'Failed') : `${st.stage || 'Working'}… ${st.pct || 0}%${st.provider ? ' · ' + st.provider : ''} (once per clip)`;
  { const bar = $(`#${pf}-bgr-bar`), busy = b.on && (!st || st.status === 'processing'), pct = st ? st.pct || 0 : 0;
    if (bar) { bar.classList.toggle('hidden', !busy); bar.classList.toggle('ind', busy && pct < 1); bar.firstElementChild.style.width = pct + '%'; } }
  { const sl = $(`#${pf}-bgr-slow`) || (() => { const d = document.createElement('div'); d.id = `${pf}-bgr-slow`; d.className = 'ai-slow hidden';
      d.textContent = 'Cut-out on the CPU'; d.title = 'The graphics card could not be used for background removal on this PC, so it runs on the processor: slower, same result. Details: background_removal\\gpu_check.log. Start_Tool.bat --repair-gpu tries the GPU again.';
      $(`#${pf}-bgr-st`).after(d); return d; })();

    sl.classList.toggle('hidden', !(b.on && st && /slow/.test(st.provider || ''))); }
  if (pf === 'bs') { $('#fx-tag').classList.toggle('hidden', !(b.on || cutFxOn(recOf(selSec())) || lfxOn(recOf(selSec())))); }
  { const n = cutMarks(e).length, lb = $(`[data-cutn="${pf}"]`); if (lb) lb.textContent = n ? `${n} ${n === 1 ? T('marked frame') : T('marked frames')}` : ''; }
  if (b.on) bgrEnsure(e, b);
}
BGR_RP.bs = () => { const rec = recOf(selSec()); if (S.phase === 'clips' && rec && rec.bgr && rec.bgr.on && !isTri(rec)) bgrPaint('bs', rec.bgr, S.binById[rec.b]); };
BGR_RP.co = () => { const rec = recOf(selSec()); if (S.phase === 'clips' && rec && rec.co && rec.co.on) paintCo(rec); };
BGR_RP.ov = () => { const rec = recOf(selSec()); if (S.phase === 'clips' && rec && rec.ovs && rec.ovs.some(v => v.bgr && v.bgr.on)) ovBgrPaint(rec); };
BGR_BARE.tl = () => { const c = tlSelClip(); if (!c) return false; const n = +c.track.slice(1), a = c.start, b = c.start + c.dur;      // any picture on a lower track under this clip?
  return !TL.clips.some(o => o !== c && !o.text && tlIsV(o.track) && +o.track.slice(1) < n && o.start < b && o.start + o.dur > a); };
BGR_RP.tl = () => { TL.dirtyTL = true; const c = tlSelClip(); if (tlActive() && c && c.p && c.p.bgr && c.p.bgr.on) bgrPaint('tl', c.p.bgr, tlMediaOf(c)); };
function bgrWire(pf, get, changed) {
  const box = $(`[data-bgr="${pf}"]`);
  box.addEventListener('click', ev => { const fx = ev.target.closest('[data-bgfix]'), t = fx && get(); if (!t) return;
    t.b.bg = fx.dataset.bgfix; if (t.b.bg === 'bin' && !t.b.bgClip) t.b.bgClip = $(`#${pf}-bgr-clip`).value || null;
    changed(t.b, t, 'change'); if (t.b.bg === 'color') $(`#${pf}-bgr-color`).click(); });
  const upd = ev => { const t = get(); if (!t) return; const b = t.b, el = ev.target, k = el.id.replace(`${pf}-bgr-`, '');
    if (k === 'on' || k === 'mask') b[k] = el.checked; else if (k === 'model') b.model = el.value; else if (k === 'color') { b.color = el.value; b.bg = 'color'; } else if (k === 'bg' || k === 'clip') { if (k === 'bg') b.bg = el.value; else b.bgClip = el.value || null; if (b.bg === 'bin' && !b.bgClip) b.bgClip = $(`#${pf}-bgr-clip`).value || null; }
    else b[k] = +el.value;
    if (k !== 'on' && k !== 'mask') b.on = true;
    changed(b, t, ev.type); };
  box.addEventListener('input', upd); box.addEventListener('change', e => { if (e.target.tagName === 'SELECT' || e.target.type === 'checkbox') upd(e); });
}
bgrWire('bs', () => { const s = selSec(), rec = recOf(s); if (!rec) return null; if (!rec.bgr) rec.bgr = BGR0(); return { b: rec.bgr, rec, s }; },
  (b, t, ty) => { if (ty === 'input' && (t.b === b) && document.activeElement && /expand|clean/.test(document.activeElement.id)) {} bgrPaint('bs', b, S.binById[t.rec.b]); paintCutRow(t.s); if (!S.playing) peekCutKeep(t.s); });
const MEL = new Map();
function matteEl(url, who) {          // who: a second player of the same matte (an overlay showing the clip the cut itself uses) gets its own element, or the two would fight over the time
  const key = who ? url + '|' + who : url; let v = MEL.get(key);
  if (!v) { v = document.createElement('video'); v.muted = true; v.playsInline = true; v.preload = 'auto';
    const repaint = () => { if (typeof TL !== 'undefined') TL.dirtyTL = true; };
    v.addEventListener('loadeddata', repaint); v.addEventListener('seeked', repaint); v.addEventListener('error', repaint); v.src = url; MEL.set(key, v); }
  return v;
}
function syncMatte(mv, t, playing, sourceRate = 1) {
  if (playing) {
    // The matte is the same source-time stream as the clip. Advancing it at
    // 1x while the clip follows a speed graph makes its mask trail or race.
    const rate = clamp(+sourceRate || 1, 0.07, 15);
    if (Math.abs(mv.playbackRate - rate) > 0.005) mv.playbackRate = rate;
    if (mv.paused) { mv.currentTime = t; mv.play().catch(() => {}); }
    else if (Math.abs(mv.currentTime - t) > 0.12) mv.currentTime = t;
  } else {
    if (!mv.paused) mv.pause();
    if (Math.abs(mv.playbackRate - 1) > 0.005) mv.playbackRate = 1;
    if (!mv.seeking && Math.abs(mv.currentTime - t) > 0.01) mv.currentTime = t;
  }
}
const BGRC = { f: document.createElement('canvas'), m: document.createElement('canvas'), m2: document.createElement('canvas'), o: document.createElement('canvas') };
function bgrCompose(w, h, draw, src, mv, b, k, bgDraw) {
  for (const c of Object.values(BGRC)) if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  const mc = BGRC.m.getContext('2d', { willReadFrequently: true });
  mc.setTransform(1, 0, 0, 1, 0, 0); mc.clearRect(0, 0, w, h); draw(mc, mv);
  const id = mc.getImageData(0, 0, w, h), d = id.data, t = (b.thresh || 0) / 100 * 0.98;
  for (let i = 0; i < d.length; i += 4) { let a = d[i]; if (t > 0.001) a = Math.max(0, Math.min(255, (a - t * 255) / (1 - t))); d[i + 3] = a; d[i] = d[i + 1] = d[i + 2] = 255; }
  mc.putImageData(id, 0, 0);
  let mask = BGRC.m;
  if (b.feather >= 0.3) { const c2 = BGRC.m2.getContext('2d'); c2.setTransform(1, 0, 0, 1, 0, 0); c2.clearRect(0, 0, w, h);
    c2.filter = `blur(${(b.feather / 2 * k).toFixed(2)}px)`; c2.drawImage(BGRC.m, 0, 0); c2.filter = 'none'; mask = BGRC.m2; }
  const oc = BGRC.o.getContext('2d'); oc.setTransform(1, 0, 0, 1, 0, 0); oc.globalCompositeOperation = 'source-over';
  if (b.mask) { oc.fillStyle = '#000'; oc.fillRect(0, 0, w, h); oc.drawImage(mask, 0, 0); return BGRC.o; }
  const fc = BGRC.f.getContext('2d'); fc.setTransform(1, 0, 0, 1, 0, 0); fc.globalCompositeOperation = 'source-over'; fc.clearRect(0, 0, w, h); draw(fc, src);
  fc.globalCompositeOperation = 'destination-in'; fc.drawImage(mask, 0, 0); fc.globalCompositeOperation = 'source-over';
  oc.clearRect(0, 0, w, h); if (bgDraw) bgDraw(oc); oc.drawImage(BGRC.f, 0, 0);
  return BGRC.o;
}
function drawFitCtx(cx, v, fill, x, y, w, h, off) {
  const vw = v.videoWidth || v.naturalWidth || v.width, vh = v.videoHeight || v.naturalHeight || v.height; let dw = w, dh = h;
  if (fill !== 'stretch') { const k = fill === 'crop' ? Math.max(w / vw, h / vh) : Math.min(w / vw, h / vh); dw = vw * k; dh = vh * k; }
  const sx = off ? off[0] / 100 * Math.abs(dw - w) / 2 : 0, sy = off ? off[1] / 100 * Math.abs(dh - h) / 2 : 0;
  cx.save(); cx.beginPath(); cx.rect(x, y, w, h); cx.clip(); cx.drawImage(v, x + (w - dw) / 2 + sx, y + (h - dh) / 2 + sy, dw, dh); cx.restore();
}
function bgFill(cx, b, w, h, binEl, transparentAs) {
  const mode = b.bg === 'transparent' ? transparentAs : b.bg;
  if (mode === 'black' || mode === 'white' || mode === 'color') { cx.fillStyle = mode === 'black' ? '#000' : mode === 'white' ? '#fff' : b.color || '#000'; cx.fillRect(0, 0, w, h); return; }
  if (mode === 'bin' && binEl) drawFitCtx(cx, binEl, 'crop', 0, 0, w, h);
  else if (mode === 'bin') { cx.fillStyle = '#000'; cx.fillRect(0, 0, w, h); }
}
function bsBgDraw(cx, b, w, h) { const e = b.bgClip && S.binById[b.bgClip]; bgFill(cx, b, w, h, e && (e.kind === 'photo' ? (e.full && e.full.complete && e.full.naturalWidth ? e.full : null) : (e.img && e.img.complete && e.img.naturalWidth ? e.img : null)), 'black'); }
function tlBgDraw(cx, b, w, h) { const m = b.bgClip && TL.mediaById[b.bgClip]; bgFill(cx, b, w, h, m && (m.img && m.img.complete && m.img.naturalWidth ? m.img : m.thumbImg && m.thumbImg.complete ? m.thumbImg : null), null); }
bgrWire('tl', () => { const c = tlSelClip(); if (!c || c.text) return null; if (!c.p.bgr) c.p.bgr = BGR0(); return { b: c.p.bgr, c }; },
  (b, t) => { bgrPaint('tl', b, tlMediaOf(t.c)); TL.dirtyTL = true; });

/* ---- toasts, tooltips, and the placeholder bar of projects that were made from a template (Templates were removed) ---- */
function toast(msg, kind) {
  const t = $('#toast'); t.innerHTML = msg; t.className = 'toast show ' + (kind || '');
  const read = clamp(1500 + t.textContent.length * 55, kind === 'bad' ? 7000 : 4200, 16000);          // long messages stay long enough to read; click to dismiss
  clearTimeout(toast.tm); toast.tm = setTimeout(() => t.classList.remove('show'), read);
}
$('#toast').addEventListener('click', () => $('#toast').classList.remove('show'));
/* buttons that had no tooltip */
for (const [q, tip] of [['#fill-empty', 'Puts a clip from the bin on every cut that has none, spread evenly (Ctrl+Z undoes it)'], ['#btn-continue', 'Go on to step 2: put your clips on the cuts'],
  ['#pk-whole', 'Use the whole song as the range'], ['#pk-go', 'Find the beats of the part between Start and End'], ['#pk-cancel', 'Close without changing the range'],
  ['#steps [data-step=structure]', 'Step 1 · Structure: sections of the song and where the cuts fall'], ['#steps [data-step=clips]', 'Step 2 · Clips: a video for every cut, its speed, layout and effects'],
  ['#steps [data-step=velocity]', 'Step 3 · Velocity: footage races between beats and slams into slow motion on the hit; Hold V'],
  ['#steps [data-step=pulse]', 'Step 4 · Pulse: the thumps on the beat'], ['#steps [data-step=trans]', 'Step 5 · Transitions between the cuts'],
  ['#steps [data-step=polish]', 'Step 6 · Polish: text and picture layers, title, watermark, intro, Look'], ['#steps [data-step=render]', 'Step 7 · Export: check, pick a format, render'],
  ['#ovl-add', 'Float the chosen bin clip over this cut'], ['#tl-queue', 'Add this sequence to the Export Queue'], ['#go-add-text', 'Add a text layer at the playhead']]) {
  const el = document.querySelector(q); if (el && !el.title) el.title = tip; }
function scaffoldRebase() { S.scaffold = null; scaffoldPaint(); }      // (old projects made from a template: they are plain projects now)
function scaffoldPaint() {
  const sc = S.scaffold, on = !!sc; document.body.classList.toggle('scaffold', on); document.body.classList.toggle('sc-locked', on && sc.locked);
  $('#sc-bar').classList.toggle('hidden', !on); if (!on) return;
  const n = S.sections.length, done = S.sections.filter(s => hasVideo(s)).length, tx = S.govs.filter(g => g.ph && g.t && g.t.text === g.ref).length, ovn = S.sections.reduce((a, s) => a + (((S.cut[s.key] || {}).ovs || []).filter(v => v.ph && !v.lid).length), 0);
  $('#sc-name').textContent = sc.name;
  $('#sc-prog').textContent = `${done} / ${n} placeholders filled` + (tx ? ` · ${tx} text layer${tx === 1 ? '' : 's'} still say what the reference said` : '') + (ovn ? ` · ${ovn} cut-out spot${ovn === 1 ? '' : 's'} to fill (Clips > Floating layers)` : '') + (S.song && S.song.silent ? ' · no music yet (Load song)' : '');
  $('#sc-fill').style.width = (n ? done / n * 100 : 0) + '%';
  $('#sc-lock').innerHTML = sc.locked ? '&#128275; Unlock Timing' : '&#128274; Lock Timing again';
  $('#sc-lock').title = sc.locked ? 'Locked: the cut points, speeds and where each text sits follow the template. Thumps and transitions are always yours to change. Unlock to change the rest.' : 'Lock the timing, effects and text placement again';
}
$('#sc-lock').onclick = () => { if (!S.scaffold) return; S.scaffold.locked = !S.scaffold.locked; scaffoldPaint(); renderActive(); toast(S.scaffold.locked ? 'Template timing, effects and text placement are locked again.' : 'Unlocked: Structure, Pulse, Transitions, the speed controls and the text layers are yours to change.', 'ok'); };
$('#sc-totl').onclick = () => { if (!S.sections.some(s => hasVideo(s))) { toast('Drop a video onto at least one placeholder first.', 'bad'); return; } bsSendToTimeline(); };
$('#sc-exit').onclick = () => { if (!confirm('Leave template mode?\n\nYour edit stays exactly as it is; it just becomes a normal, fully editable project.')) return; S.scaffold = null; S.govs.forEach(g => { g.ph = false; }); scaffoldPaint(); renderActive(); };
const scLocked = () => !!(S.scaffold && S.scaffold.locked);
setInterval(() => { if (S.scaffold && !document.body.classList.contains('alt')) scaffoldPaint(); }, 700);
