/* ================================================================ Fix the cut-out: say on any frame what stays and what goes (a click takes the
   whole thing under it, the brush takes exactly what you paint); Kiru then follows it through the shot, forwards and backwards. */
const CUTFIX = { e: null, f: 0, n: 1, fps: 30, img: null, m: null, tool: 'keep', br: 34, size: 1, undo: [], last: null, seq: 0, view: 'dim', busy: 0, draw: null, changed: false, job: null };
const cfxC = (k, w, h) => { const c = CUTFIX['c' + k] || (CUTFIX['c' + k] = document.createElement('canvas')); if (w && (c.width !== w || c.height !== h)) { c.width = w; c.height = h; } return c; };
function cutFixDom() {
  let d = $('#cutfix'); if (d) return d;
  d = document.createElement('div'); d.id = 'cutfix'; d.className = 'overlay hidden';
  d.innerHTML = `<div class="modal cutfix" role="dialog" aria-labelledby="cfx-t"><div class="row"><b id="cfx-t" style="font-size:17px">Fix the cut-out</b><span class="sub nm" id="cfx-name"></span><span class="spacer"></span><button class="btn sm" id="cfx-x" aria-label="Close">&#10005;</button></div>
    <div class="cf-main"><div><div class="cf-view"><canvas id="cfx-cv" width="960" height="540"></canvas><div class="cf-busy hidden" id="cfx-busy"></div></div>
      <div class="cf-time" style="margin-top:8px"><button class="btn sm" id="cfx-prev" title="One frame back (Left arrow; Shift = 10)">&#9664;</button><div class="cf-bar"><input type="range" id="cfx-time" min="0" max="1" step="1" value="0" title="Move through the clip"><span id="cfx-dia"></span></div><button class="btn sm" id="cfx-next" title="One frame on (Right arrow; Shift = 10)">&#9654;</button><span class="sub" id="cfx-tc" style="min-width:104px;text-align:right"></span></div></div>
    <div class="cf-side"><div class="cf-tools" id="cfx-tools"><button data-t="keep"><b>&#65291; Keep</b><span>click a thing</span></button><button data-t="drop"><b>&minus; Remove</b><span>click a thing</span></button><button data-t="bkeep"><b>&#9998; Paint back</b><span>brush</span></button><button data-t="bdrop"><b>&#9003; Rub out</b><span>brush</span></button></div>
      <div id="cfx-szrow"><div class="sub">The last click took</div><div class="seg mini" id="cfx-sz"><button data-z="0">A part</button><button data-z="1">More</button><button data-z="2">All of it</button></div><div class="sub" style="margin-top:4px">Shift + click: add to that pick, or take a bit out of it.</div></div>
      <div class="srow" id="cfx-brrow"><span class="sl">Brush</span><input type="range" id="cfx-br" min="4" max="200" step="1"><span class="val" id="cfx-brv"></span></div>
      <div class="row wrap" style="gap:6px"><button class="btn sm" id="cfx-undo" title="Ctrl + Z">Undo</button><button class="btn sm" id="cfx-none" title="Remove everything on this frame, then click only what should stay">Start empty</button><button class="btn sm" id="cfx-all" title="Keep everything on this frame, then remove what should go">Keep all</button></div>
      <div class="row" style="gap:8px"><span class="sub">Show</span><div class="seg mini" id="cfx-view"><button data-w="dim">Marked</button><button data-w="cut">Cut out</button><button data-w="img">Clip</button></div></div>
      <div class="sub" id="cfx-note"></div>
      <div class="bgr-bar hidden" id="cfx-bar"><i></i></div><div class="sub" id="cfx-st"></div>
      <button class="btn primary" id="cfx-go">Follow it through the clip</button>
      <div class="row wrap" style="gap:6px"><button class="btn sm" id="cfx-del" title="This frame goes back to what Kiru follows by itself">Forget this frame</button><button class="btn sm" id="cfx-auto" title="Forget every marked frame of this clip">Back to automatic</button></div></div></div></div>`;
  document.body.appendChild(d); const F = CUTFIX, cv = $('#cfx-cv');
  $('#cfx-x').onclick = () => cutFixClose();
  $('#cfx-tools').onclick = e => { const b = e.target.closest('button'); if (b) { F.tool = b.dataset.t; cutFixPaint(); } };
  $('#cfx-view').onclick = e => { const b = e.target.closest('button'); if (b) { F.view = b.dataset.w; cutFixPaint(); } };
  $('#cfx-br').oninput = e => { F.br = +e.target.value; cutFixPaint(); };
  $('#cfx-sz').onclick = e => { const b = e.target.closest('button'); if (!b || !F.last) return; F.size = +b.dataset.z; cutFixTake(); };
  $('#cfx-undo').onclick = cutFixUndo;
  $('#cfx-none').onclick = () => cutFixFlood(0); $('#cfx-all').onclick = () => cutFixFlood(1);
  let tm = 0; $('#cfx-time').oninput = e => { F.f = +e.target.value; cutFixTc(); clearTimeout(tm); tm = setTimeout(() => cutFixLoad(F.f), 90); };
  const go = k => { const v = clamp(F.f + k, 0, F.n - 1); if (v !== F.f) { $('#cfx-time').value = v; cutFixLoad(v); } };
  $('#cfx-prev').onclick = e => go(e.shiftKey ? -10 : -1); $('#cfx-next').onclick = e => go(e.shiftKey ? 10 : 1);
  $('#cfx-dia').onclick = e => { const i = e.target.closest('[data-f]'); if (i) { $('#cfx-time').value = i.dataset.f; cutFixLoad(+i.dataset.f); } };
  $('#cfx-go').onclick = cutFixGo;
  $('#cfx-del').onclick = () => { const L = cutMarks(F.e).filter(m => cutFixFr(m) !== F.f); cutSetMarks(F.e, L); F.changed = false; autosaveSoon(); cutFixRun(); };
  $('#cfx-auto').onclick = () => { if (!cutMarks(F.e).length) return; cutSetMarks(F.e, []); F.changed = false; autosaveSoon(); cutFixRun(); };
  const pos = e => { const r = cv.getBoundingClientRect(); return [clamp((e.clientX - r.left) / r.width, 0, 1), clamp((e.clientY - r.top) / r.height, 0, 1)]; };
  cv.oncontextmenu = e => e.preventDefault();
  cv.onpointerdown = e => { if (!F.m || F.busy) return; const other = e.button === 2 || e.altKey, brush = F.tool[0] === 'b', keep = (F.tool === 'keep' || F.tool === 'bkeep') !== other, p = pos(e);
    if (!brush) { if (e.shiftKey && F.last) { const L = F.last.th[Math.min(F.size, F.last.th.length - 1)], a = L.getContext('2d').getImageData(Math.floor(p[0] * (L.width - 1)), Math.floor(p[1] * (L.height - 1)), 1, 1).data[3] > 127; cutFixClick(p, F.last.keep, [...F.last.pts, [p[0], p[1], a ? 0 : 1]]); } else cutFixClick(p, keep); return; }
    cutFixSnap(); F.last = null; F.draw = { keep, p }; try { cv.setPointerCapture(e.pointerId); } catch (x) {} cutFixStroke(p, p, keep); };
  cv.onpointermove = e => { const p = pos(e); F.cur = p; if (F.draw) { cutFixStroke(F.draw.p, p, F.draw.keep); F.draw.p = p; } else if (F.tool[0] === 'b') cutFixPaint(true); };
  cv.onpointerup = cv.onpointercancel = () => { if (F.draw) { F.draw = null; cutFixPaint(); } }; cv.onpointerleave = () => { F.cur = null; if (!F.draw) cutFixPaint(true); };
  cv.addEventListener('wheel', e => { if (F.tool[0] !== 'b') return; e.preventDefault(); F.br = clamp(Math.round(F.br * (e.deltaY < 0 ? 1.12 : 0.89)), 4, 200); cutFixPaint(); }, { passive: false });
  window.addEventListener('keydown', e => { if (d.classList.contains('hidden')) return; if (isTyping(e.target)) return; const k = e.key.toLowerCase(); e.stopImmediatePropagation();
    if (k === 'escape') { e.preventDefault(); cutFixClose(); } else if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); cutFixUndo(); }
    else if (k === 'arrowleft' || k === 'arrowright') { e.preventDefault(); go((k === 'arrowleft' ? -1 : 1) * (e.shiftKey ? 10 : 1)); } else if (k === '[' || k === ']') { F.br = clamp(F.br + (k === '[' ? -6 : 6), 4, 200); cutFixPaint(); }
    else if (e.ctrlKey || e.metaKey) e.preventDefault(); }, true);
  return d;
}
const cutFixFr = m => Math.round(m.t * CUTFIX.fps);
const cutFixTc = () => { const F = CUTFIX; $('#cfx-tc').textContent = `${(F.f / F.fps).toFixed(2)} s · ${F.f + 1}/${F.n}`; };
function cutFixOpen(e, t, b) { if (!e || !e.id || !ready(e)) { toast('Give this cut a clip first.', 'bad'); return; } try { pause(); } catch (x) {} try { if (TL.playing) tlPause(); } catch (x) {}
  const d = cutFixDom(), F = CUTFIX; Object.assign(F, { e, b: b || BGR0(), undo: [], last: null, changed: false, m: null, img: null, tool: F.tool || 'keep' }); d.classList.remove('hidden'); $('#cfx-name').textContent = e.name;
  bgrEnsure(e, F.b); cutFixLoad(0, Math.max(0, t || 0)); }
function cutEnsureAll(id) {                          // every place that shows this clip cut out gets the new cut-out
  const go = (e, b) => { if (e && e.id === id && b && b.on) bgrEnsure(e, Object.assign(BGR0(), b)); };
  for (const k in S.cut) { const r = S.cut[k]; if (!r) continue; go(S.binById[r.b], r.bgr); if (r.co && r.co.on && r.bgr) go(S.binById[r.b], { ...r.bgr, on: true }); (r.ovs || []).forEach(v => v && go(S.binById[v.lid], v.bgr)); }
  TL.clips.forEach(c => c.p && c.p.bgr && c.p.bgr.on && go(tlMediaOf(c), c.p.bgr)); }
function cutFixClose() { const F = CUTFIX, e = F.e; if (F.changed) cutFixStore(); F.e = null; F.seq++; $('#cutfix').classList.add('hidden'); if (e) cutEnsureAll(e.id); try { if (!S.playing && selSec()) S.t = S.t + 0; TL.dirtyTL = true; } catch (x) {} for (const k in BGR_RP) { try { BGR_RP[k](); } catch (x) {} } }
const cutFixImg = u => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = u; });
function cutFixBusy(t) { const el = $('#cfx-busy'); el.textContent = t || ''; el.classList.toggle('hidden', !t); }
async function cutFixLoad(f, t) {                    // a frame: its picture, and what stays on it (the user's own mark, else what Kiru follows)
  const F = CUTFIX, e = F.e; if (!e) return; if (F.changed) cutFixStore(); const my = ++F.seq; cutFixBusy(T('loading…'));
  try {
    const tt = t != null ? t : f / F.fps + 0.001, r = await fetch(`/api/clip/${e.id}/cutframe?t=${tt.toFixed(4)}`), j = await r.json(); if (my !== F.seq) return; if (!r.ok) throw new Error(j.error || 'failed');
    const im = await cutFixImg(j.img); if (my !== F.seq) return; Object.assign(F, { f: j.f, n: j.n, fps: j.fps, img: im, undo: [], last: null, changed: false });
    const own = cutMarks(e).find(m => cutFixFr(m) === j.f), src = own ? own.m : j.mask, c = cfxC('m', j.w, j.h), g = c.getContext('2d', { willReadFrequently: true }); g.globalCompositeOperation = 'source-over'; g.clearRect(0, 0, j.w, j.h);
    if (src) { const mi = await cutFixImg(src); if (my !== F.seq) return; g.drawImage(mi, 0, 0, j.w, j.h); if (!own) cutFixAlpha(g, j.w, j.h); }
    F.m = c; F.has = !!src; F.own = !!own; const cv = $('#cfx-cv'); if (cv.width !== j.w || cv.height !== j.h) { cv.width = j.w; cv.height = j.h; }
    const tm = $('#cfx-time'); tm.max = Math.max(0, j.n - 1); tm.value = j.f; cutFixBusy(''); cutFixPaint();
  } catch (x) { if (my === F.seq) { cutFixBusy(''); toast(esc(x.message || 'That frame could not be read.'), 'bad'); } }
}
function cutFixAlpha(g, w, h) { const d = g.getImageData(0, 0, w, h), a = d.data; for (let i = 0; i < a.length; i += 4) { a[i + 3] = a[i]; a[i] = a[i + 1] = a[i + 2] = 255; } g.putImageData(d, 0, 0); }
function cutFixSnap() { const F = CUTFIX, c = document.createElement('canvas'); c.width = F.m.width; c.height = F.m.height; c.getContext('2d').drawImage(F.m, 0, 0); F.undo.push(c); if (F.undo.length > 40) F.undo.shift(); }
function cutFixSetM(c) { const g = CUTFIX.m.getContext('2d'); g.globalCompositeOperation = 'copy'; g.drawImage(c, 0, 0); g.globalCompositeOperation = 'source-over'; }
function cutFixUndo() { const F = CUTFIX, c = F.undo.pop(); if (!c) return; cutFixSetM(c); F.last = null; F.changed = F.undo.length > 0 || F.changed; cutFixPaint(); }
function cutFixFlood(v) { const F = CUTFIX; if (!F.m) return; cutFixSnap(); const g = F.m.getContext('2d'); g.clearRect(0, 0, F.m.width, F.m.height); if (v) { g.fillStyle = '#fff'; g.fillRect(0, 0, F.m.width, F.m.height); } F.has = true; F.last = null; F.changed = true; cutFixPaint(); }
function cutFixStroke(a, b, keep) { const F = CUTFIX, g = F.m.getContext('2d'), w = F.m.width, h = F.m.height; g.save(); g.globalCompositeOperation = keep ? 'source-over' : 'destination-out'; g.strokeStyle = g.fillStyle = '#fff'; g.lineCap = g.lineJoin = 'round'; g.lineWidth = F.br;
  g.beginPath(); g.moveTo(a[0] * w, a[1] * h); g.lineTo(b[0] * w + 0.01, b[1] * h); g.stroke(); g.restore(); F.has = true; F.changed = true; cutFixPaint(true); }
async function cutFixClick(p, keep, more) { const F = CUTFIX, my = F.seq; F.busy = 1; cutFixBusy(T('looking at what you clicked…'));
  try { const r = await fetch(`/api/clip/${F.e.id}/cutclick`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ f: F.f, drop: !keep, pts: more || [[p[0], p[1], 1]] }) }), j = await r.json(); if (my !== F.seq) return; if (!r.ok) throw new Error(j.error || 'failed');
    if (!j.masks.length) { toast('Nothing to take there. Use the brush for this spot.', 'bad'); return; }
    const im = await Promise.all(j.masks.map(cutFixImg)); if (my !== F.seq) return; const w = F.m.width, h = F.m.height;
    if (more) { const u = F.undo.pop(); if (u) cutFixSetM(u); }          // (the same pick, better)
    F.last = { keep, pts: more || [[p[0], p[1], 1]], base: null, th: im.map(x => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.drawImage(x, 0, 0, w, h); cutFixAlpha(g, w, h); return c; }) };
    cutFixSnap(); F.last.base = F.undo[F.undo.length - 1]; F.size = clamp(j.at | 0, 0, F.last.th.length - 1); F.has = true; cutFixTake();
  } catch (x) { if (my === F.seq) toast(esc(x.message), 'bad'); } finally { F.busy = 0; if (my === F.seq) cutFixBusy(''); } }
function cutFixTake() { const F = CUTFIX, L = F.last; if (!L) return; cutFixSetM(L.base); const g = F.m.getContext('2d'); g.save(); g.globalCompositeOperation = L.keep ? 'source-over' : 'destination-out'; g.drawImage(L.th[Math.min(F.size, L.th.length - 1)], 0, 0); g.restore(); F.changed = true; cutFixPaint(); }
function cutFixStore() {                             // the mark of this frame, small, with the clip
  const F = CUTFIX; if (!F.e || !F.m || !F.changed) return; const k = Math.min(1, 720 / Math.max(F.m.width, F.m.height)), c = document.createElement('canvas'); c.width = Math.round(F.m.width * k); c.height = Math.round(F.m.height * k); const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(F.m, 0, 0, c.width, c.height);
  const m = { t: Math.round((F.f + 0.0) / F.fps * 1e5) / 1e5, m: c.toDataURL('image/png') }; cutSetMarks(F.e, [...cutMarks(F.e).filter(x => cutFixFr(x) !== F.f), m]); F.changed = false; F.own = true; autosaveSoon(); }
function cutFixGo() { const F = CUTFIX; if (!F.e) return; cutFixStore(); cutFixRun(); }
function cutFixRun() { const F = CUTFIX, e = F.e; if (!e) return; cutForget(e.id); bgrEnsure(e, F.b); cutEnsureAll(e.id); F.wait = true; cutFixPaint(); }
BGR_RP.fix = () => { const F = CUTFIX; if (!F.e) return; const st = MATTE[F.e.id + ':' + bgrKey(F.b)]; if (st && st.status === 'ready' && (F.wait || (!F.has && !F.changed))) { F.wait = false; if (!F.changed) cutFixLoad(F.f); } cutFixPaint(); };
function cutFixPaint(quick) {
  const F = CUTFIX; if (!F.e || !F.img || !F.m) return; const cv = $('#cfx-cv'), w = cv.width, h = cv.height, x = cv.getContext('2d'); x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = 'source-over';
  const cutc = () => { const c = cfxC('t', w, h), g = c.getContext('2d'); g.globalCompositeOperation = 'copy'; g.drawImage(F.img, 0, 0, w, h); g.globalCompositeOperation = 'destination-in'; g.drawImage(F.m, 0, 0, w, h); g.globalCompositeOperation = 'source-over'; return c; };
  if (F.view === 'img') x.drawImage(F.img, 0, 0, w, h);
  else if (F.view === 'cut') { const q = Math.max(8, Math.round(w / 60)), p = cfxC('p', q * 2, q * 2), g = p.getContext('2d'); g.fillStyle = '#3a3b46'; g.fillRect(0, 0, q * 2, q * 2); g.fillStyle = '#4b4d5a'; g.fillRect(0, 0, q, q); g.fillRect(q, q, q, q); x.fillStyle = x.createPattern(p, 'repeat'); x.fillRect(0, 0, w, h); x.drawImage(cutc(), 0, 0); }
  else { x.drawImage(F.img, 0, 0, w, h); x.fillStyle = 'rgba(120,8,40,.62)'; x.fillRect(0, 0, w, h); x.drawImage(cutc(), 0, 0); }
  if (F.tool[0] === 'b' && F.cur) { x.lineWidth = Math.max(1, w / 700); x.strokeStyle = '#fff'; x.beginPath(); x.arc(F.cur[0] * w, F.cur[1] * h, F.br / 2, 0, 7); x.stroke(); x.strokeStyle = '#000'; x.beginPath(); x.arc(F.cur[0] * w, F.cur[1] * h, F.br / 2 + x.lineWidth, 0, 7); x.stroke(); }
  if (quick) return;
  $('#cfx-tools').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.t === F.tool)); $('#cfx-view').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.w === F.view));
  $('#cfx-szrow').classList.toggle('hidden', F.tool[0] === 'b' || !F.last); if (F.last) $('#cfx-sz').querySelectorAll('button').forEach(b => { b.classList.toggle('on', +b.dataset.z === F.size); b.disabled = +b.dataset.z >= F.last.th.length; });
  $('#cfx-brrow').classList.toggle('hidden', F.tool[0] !== 'b'); $('#cfx-br').value = F.br; $('#cfx-brv').textContent = F.br + ' px'; $('#cfx-undo').disabled = !F.undo.length;
  const L = cutMarks(F.e), st = MATTE[F.e.id + ':' + bgrKey(F.b)], busy = !st || st.status === 'processing'; cutFixTc();
  $('#cfx-dia').innerHTML = L.map(m => `<i data-f="${cutFixFr(m)}" style="left:${(cutFixFr(m) / Math.max(1, F.n - 1) * 100).toFixed(2)}%" title="${T('marked frame')}"></i>`).join('');
  $('#cfx-del').disabled = !F.own; $('#cfx-auto').disabled = !L.length;
  $('#cfx-note').textContent = F.changed ? T('Changed. Press Follow it through the clip to use it on the other frames.') : !F.has ? T('Nothing is cut out here yet: click what should stay.') : F.own ? T('You marked this frame.') : T('Red goes, the rest stays. Click a missing part to keep it, or switch to Remove.');
  $('#cfx-st').textContent = busy ? `${T((st && st.stage) || 'Working')}… ${(st && st.pct) || 0}%` : st.status === 'error' ? '⚠ ' + (st.error || 'Failed') : '✓ ' + T('Ready') + (st.provider ? ' · ' + st.provider : '');
  { const b = $('#cfx-bar'); b.classList.toggle('hidden', !busy); b.classList.toggle('ind', busy && !(st && st.pct >= 1)); b.firstElementChild.style.width = ((st && st.pct) || 0) + '%'; } }
document.addEventListener('click', ev => { const b = ev.target.closest('[data-cutfix]'); if (!b) return; ev.preventDefault(); ev.stopPropagation(); const w = b.dataset.cutfix;
  if (w === 'tl') { const c = tlSelClip(), m = c && tlMediaOf(c); if (!m) return; if (!c.p.bgr) c.p.bgr = BGR0(); if (!c.p.bgr.on) { c.p.bgr.on = true; bgrPaint('tl', c.p.bgr, m); TL.dirtyTL = true; }
    const k = clamp(Math.round(TL.t * FPS) - c.start, 0, c.dur - 1), O = c.curve && c.curve.on && typeof curveOffsetAt === 'function' ? null : k / FPS * (c.speed || 1); return cutFixOpen(m, (c.in || 0) + (O == null ? k / FPS : O), c.p.bgr); }
  const s = selSec(), rec = recOf(s); if (!rec) return;
  if (w.startsWith('ov:')) { const v = rec.ovs[+w.slice(3)], e = v && S.binById[v.lid]; if (!e) return; const g = Math.round((S.t - S.a) * FPS) - s.clipF0 - ovAt(v), dur = e.dur || 1; return cutFixOpen(e, ((Math.max(0, g) / FPS * (+v.sp || 1) + (+v.ss || 0)) % dur + dur) % dur, Object.assign(BGR0(), v.bgr)); }
  const e = S.binById[rec.b]; if (!e) { toast('Give this cut a clip first.', 'bad'); return; } if (!rec.bgr) rec.bgr = BGR0(); if (w === 'bs' && !rec.bgr.on) { pushUndo(); rec.bgr.on = true; bgrPaint('bs', rec.bgr, e); paintCutRow(s); }
  let t0 = s.clipStart || 0; try { const r = readyOf(s); t0 = videoTime(s, clamp(S.t, s.start, s.end - 0.02), r, e, r.c.start, s, r.c.speed || 1); } catch (x) {} cutFixOpen(e, t0, Object.assign(BGR0(), rec.bgr)); }, true);
