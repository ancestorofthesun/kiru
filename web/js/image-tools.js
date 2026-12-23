/* ---------------------------------------------------------------- Mark Object (GrabCut) + Manual Cut-out (polygon) */
/* ---- Pen tool: a path of anchor points; each can carry two handles (hi = coming in, ho = going out) that bend the line (cubic bezier).
   Closing it makes a selection (so every selection feature works on it: cut out, mask the layer, area effects). */
const imPenSeg = (c, a, b) => { const o = a.ho || a, i = b.hi || b; c.bezierCurveTo(o.x, o.y, i.x, i.y, b.x, b.y); };
function imPenPath(c, P, closed) { if (!P.length) return; c.moveTo(P[0].x, P[0].y); for (let i = 1; i < P.length; i++) imPenSeg(c, P[i - 1], P[i]); if (closed && P.length > 1) { imPenSeg(c, P[P.length - 1], P[0]); c.closePath(); } }
function imPenFlat(P) {            // the closed curve as a fine polygon (for the selection's outline)
  const out = [];
  for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length], o = a.ho || a, h = b.hi || b, n = (a.ho || b.hi) ? 24 : 1;
    for (let k = 0; k < n; k++) { const t = k / n, u = 1 - t; out.push({ x: u * u * u * a.x + 3 * u * u * t * o.x + 3 * u * t * t * h.x + t * t * t * b.x, y: u * u * u * a.y + 3 * u * u * t * o.y + 3 * u * t * t * h.y + t * t * t * b.y }); } }
  return out;
}
function imPenHit(p) {             // what is under the mouse: a handle knob, an anchor point, or nothing
  const P = IM.pen ? IM.pen.pts : [], near = (q, r) => q && Math.hypot((q.x - p.x) * IM.view.z, (q.y - p.y) * IM.view.z) < r;
  for (let i = P.length - 1; i >= 0; i--) { if (near(P[i].ho, 8)) return { i, part: 'ho' }; if (near(P[i].hi, 8)) return { i, part: 'hi' }; }
  for (let i = P.length - 1; i >= 0; i--) if (near(P[i], 9)) return { i, part: 'pt' };
  return null;
}
function imPenClose() {
  const pen = IM.pen; if (!pen) return; const P = pen.pts; IM.pen = null;
  if (P.length < 2 || (P.length === 2 && !P.some(q => q.hi || q.ho))) { imMsg('A path needs at least 3 points (or 2 points with a curve).'); imPaintOpts(); return; }
  imSelShape(c => imPenPath(c, P, true), pen.mode, imPenFlat(P));
  IM.penLast = { pts: JSON.parse(JSON.stringify(P)), mode: pen.mode }; IM.markCut = null; imPaintOpts();
  imMsg(`Path closed (${P.length} points) and selected. Cut out to new layer, Mask the layer, or use any area effect on it. "Edit the path again" brings the points back.`);
}
function imPenAgain() { if (!IM.penLast) return; IM.pen = { pts: JSON.parse(JSON.stringify(IM.penLast.pts)), mode: IM.penLast.mode, edit: true }; imDeselect(); imPaintOpts(); imMsg('The path is open for editing again: drag a point or a handle, then press Enter to close it.'); }
function imPolyClose() {
  const P = IM.poly ? IM.poly.pts.filter((q, i, a) => !i || Math.hypot(q.x - a[i - 1].x, q.y - a[i - 1].y) * IM.view.z > 2) : [];
  const mode = IM.poly ? IM.poly.mode : 'replace'; IM.poly = null;
  if (P.length < 3) { imMsg('A shape needs at least 3 points.'); imPaintOpts(); return; }
  imSelShape(c => P.forEach((q, i) => i ? c.lineTo(q.x, q.y) : c.moveTo(q.x, q.y)), mode, P);
  IM.markCut = null; imPaintOpts();
  imMsg(`Shape closed (${P.length} points) and selected. Cut out to new layer, Mask the layer, or use any area effect on it.`);
}
async function imMarkObject(pts) {
  const L = imPickImageLayer(); if (!L) return imMsg('Open a photo first: Mark Object works on an image layer.');
  const Mi = imMatrix(L).inverse(), w2 = L.cv.width / 2, h2 = L.cv.height / 2;
  const poly = pts.map(q => { const r = Mi.transformPoint(new DOMPoint(q.x, q.y)); return [Math.round((r.x + w2) * 10) / 10, Math.round((r.y + h2) * 10) / 10]; });
  const blob = await new Promise(r => L.cv.toBlob(r, 'image/png'));
  const fd = new FormData(); fd.append('file', blob, 'layer.png'); fd.append('poly', JSON.stringify(poly));
  fd.append('outline', $('#im-ol-on').checked ? $('#im-ol-px').value : '0');
  imBusy('Snapping to the object…');
  try {
    const r = await fetch('/api/img/grabcut', { method: 'POST', body: fd }), j = await r.json();
    if (!r.ok) throw new Error(j.error || 'failed');
    const load = src => new Promise((res, rej) => { const i = new Image(); i.onload = () => { const c = imCanvas(i.naturalWidth, i.naturalHeight); c.getContext('2d').drawImage(i, 0, 0); res(c); }; i.onerror = rej; i.src = src; });
    const mask = await load(j.mask), cut = await load(j.cutout);
    const m = imSelMask(), c = m.getContext('2d'); c.setTransform(imMatrix(L)); c.drawImage(mask, -mask.width / 2, -mask.height / 2);
    imSelSet(m, null);
    IM.markCut = { layer: L.id, cv: L.cv, cut, ol: +j.outline || 0, sel: IM.sel };
    imMsg('Object found and selected. ✂ Cut out to new layer, or use Blur / Mosaic / colour / censor on it.');
  } catch (e) { imMsg('Mark Object failed: ' + e.message, true); }
  finally { imBusy(null); }
}
/* ---------------------------------------------------------------- Refine Edge: green / red scribbles + box -> GrabCut seeded with the subject mask */
const imRefMode = () => IM.refMode || 'fg';
function imRefState() {                    // the scribbles belong to one image layer's pixels; a new picture starts fresh
  const L = imPickImageLayer(); if (!L) return null;
  if (!IM.ref || IM.ref.layer !== L.id || IM.ref.cv !== L.cv) IM.ref = { layer: L.id, cv: L.cv, strokes: [], box: null, busy: false, again: false };
  IM.ref.size = IM.refSize || 24;
  return IM.ref;
}
function imRefToLayer(L, q) { const r = imMatrix(L).inverse().transformPoint(new DOMPoint(q.x, q.y)); return [Math.round((r.x + L.cv.width / 2) * 10) / 10, Math.round((r.y + L.cv.height / 2) * 10) / 10]; }
function imRefToScr(L, q) { const r = imMatrix(L).transformPoint(new DOMPoint(q[0] - L.cv.width / 2, q[1] - L.cv.height / 2)); return imToScr(r.x, r.y); }
function imRefAdd(d) {
  const R = IM.ref, L = R && IM.layers.find(x => x.id === R.layer); if (!L) return;
  if (d.kind === 'rbox') {
    if (!d.p1 || Math.abs(d.p1.x - d.p0.x) * IM.view.z < 6 || Math.abs(d.p1.y - d.p0.y) * IM.view.z < 6) return imMsg('Drag a box around the whole subject.');
    const P = [d.p0, { x: d.p1.x, y: d.p0.y }, d.p1, { x: d.p0.x, y: d.p1.y }].map(q => imRefToLayer(L, q));
    const xs = P.map(q => q[0]), ys = P.map(q => q[1]);
    R.box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    R.hist = (R.hist || []).concat('box');
  } else {
    const sc = imLayerScale(L) || 1;
    R.strokes.push({ kind: d.rk, r: Math.max(1, Math.round(d.r / sc * 10) / 10), pts: d.pts.map(q => imRefToLayer(L, q)) });
    R.hist = (R.hist || []).concat('s');
  }
  imPaintOpts(); imRefRun();
}
function imRefUndo() {
  const R = IM.ref; if (!R) return;
  const h = (R.hist || []).pop();
  if (h === 'box') R.box = null; else R.strokes.pop();
  imPaintOpts();
  if (R.strokes.length || R.box) imRefRun(); else { imDeselect(); IM.markCut = null; imMsg('All scribbles removed.'); }
}
function imRefClear() { if (!IM.ref) return; IM.ref.strokes = []; IM.ref.box = null; IM.ref.hist = []; imDeselect(); IM.markCut = null; imPaintOpts(); imMsg('Scribbles cleared.'); }
async function imRefRun() {
  const R = IM.ref; if (!R) return;
  if (R.busy) { R.again = true; return; }                  // one at a time; the latest scribbles win
  const L = IM.layers.find(x => x.id === R.layer); if (!L || L.cv !== R.cv) return;
  R.busy = true; R.again = false;
  if (!R.blob) R.blob = await new Promise(r => L.cv.toBlob(r, 'image/png'));
  const fd = new FormData(); fd.append('file', R.blob, 'layer.png'); fd.append('strokes', JSON.stringify(R.strokes)); fd.append('box', JSON.stringify(R.box));
  fd.append('outline', $('#im-ol-on').checked ? $('#im-ol-px').value : '0');
  const sent = R.strokes.length + (R.box ? 1 : 0);
  imBusy(R.first ? 'Snapping to the edges…' : 'Refining… (the first time also finds the subject, ~10 s)');
  try {
    const r = await fetch('/api/img/refine', { method: 'POST', body: fd }), j = await r.json();
    if (!r.ok) throw new Error(j.error || 'failed');
    const load = src => new Promise((res, rej) => { const i = new Image(); i.onload = () => { const c = imCanvas(i.naturalWidth, i.naturalHeight); c.getContext('2d').drawImage(i, 0, 0); res(c); }; i.onerror = rej; i.src = src; });
    const mask = await load(j.mask), cut = await load(j.cutout);
    if (IM.ref !== R) return;
    const m = imSelMask(), c = m.getContext('2d'); c.setTransform(imMatrix(L)); c.drawImage(mask, -mask.width / 2, -mask.height / 2);
    imSelSet(m, null);
    IM.markCut = { layer: L.id, cv: L.cv, cut, ol: +j.outline || 0, sel: IM.sel };
    R.first = true;
    imMsg(`Refined with ${sent} mark${sent === 1 ? '' : 's'}. Keep scribbling (green = keep, red / Alt = remove), then ✂ Cut out to new layer.`);
  } catch (e) { imMsg('Refine failed: ' + e.message, true); }
  finally { R.busy = false; imBusy(null); if (R.again && IM.ref === R) imRefRun(); }
}
function imDrawRefine(x, d) {
  const R = IM.ref, L = IM.layers.find(q => q.id === R.layer); if (!L) return;
  const sc = (imLayerScale(L) || 1) * IM.view.z;
  x.save(); x.lineCap = x.lineJoin = 'round';
  const line = (pts, w, col) => { x.lineWidth = Math.max(2, w); x.strokeStyle = col; x.fillStyle = col; x.beginPath();
    pts.forEach((q, i) => i ? x.lineTo(q.x, q.y) : x.moveTo(q.x, q.y)); if (pts.length === 1) { x.arc(pts[0].x, pts[0].y, Math.max(1, w / 2), 0, 7); x.fill(); } else x.stroke(); };
  const col = k => k === 'bg' ? 'rgba(255,60,60,.55)' : 'rgba(60,230,110,.55)';
  for (const st of R.strokes) line(st.pts.map(q => imRefToScr(L, q)), st.r * 2 * sc, col(st.kind));
  if (R.box) { const P = [[R.box[0], R.box[1]], [R.box[2], R.box[1]], [R.box[2], R.box[3]], [R.box[0], R.box[3]]].map(q => imRefToScr(L, q));
    x.setLineDash([7, 5]); x.lineWidth = 2; x.strokeStyle = '#ffd23f'; x.beginPath(); P.forEach((q, i) => i ? x.lineTo(q.x, q.y) : x.moveTo(q.x, q.y)); x.closePath(); x.stroke(); x.setLineDash([]); }
  if (d && d.kind === 'rstroke') line(d.pts.map(q => imToScr(q.x, q.y)), d.r * 2 * IM.view.z, col(d.rk));
  if (d && d.kind === 'rbox' && d.p1) { const a = imToScr(d.p0.x, d.p0.y), b = imToScr(d.p1.x, d.p1.y); x.setLineDash([7, 5]); x.lineWidth = 2; x.strokeStyle = '#ffd23f';
    x.strokeRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y)); x.setLineDash([]); }
  if (IM.mouse && !d) { const s2 = imToScr(IM.mouse.x, IM.mouse.y); if (imRefMode() !== 'box') { x.lineWidth = 1.5; x.strokeStyle = imRefMode() === 'bg' ? '#ff6b6b' : '#5fe08a';
    x.beginPath(); x.arc(s2.x, s2.y, (IM.refSize || 24) / 2, 0, 7); x.stroke(); } }
  x.restore();
}
$('#im-refine-go').onclick = () => { if (!imPickImageLayer()) return imMsg('Open a photo first.'); imSetTool('refine'); imMsg('Refine Edge: scribble green over what to keep (a missed arm, hair), red over what to remove. It snaps to the edges after every stroke.'); };
/* a white 1-3 px sticker edge around a cut-out (same look as the automatic cut-out) */
function imOutline(cv, px) {
  if (!px) return cv;
  const out = imCanvas(cv.width, cv.height), o = out.getContext('2d'), sil = imCanvas(cv.width, cv.height), sx = sil.getContext('2d');
  sx.drawImage(cv, 0, 0); sx.globalCompositeOperation = 'source-in'; sx.fillStyle = '#fff'; sx.fillRect(0, 0, cv.width, cv.height);
  for (let a = 0; a < 16; a++) o.drawImage(sil, Math.cos(a * Math.PI / 8) * px, Math.sin(a * Math.PI / 8) * px);
  o.drawImage(sil, 0, 0); o.drawImage(cv, 0, 0); return out;
}
function imCutSel() {
  if (!IM.sel) return imMsg('Mark or trace something first.');
  const L = IM.markCut && IM.markCut.sel === IM.sel ? IM.layers.find(x => x.id === IM.markCut.layer) : imPickImageLayer();
  if (!L) return imMsg('Pick the image layer to cut from.');
  imPush();
  let cv;
  if (IM.markCut && IM.markCut.sel === IM.sel && IM.markCut.cv === L.cv) cv = IM.markCut.cut;     // (GrabCut's own cut-out, outline included)
  else { const m = imLayerMask(L); cv = imClone(L.cv); const c = cv.getContext('2d'); c.globalCompositeOperation = 'destination-in'; c.drawImage(m, 0, 0);
    if ($('#im-ol-on').checked) cv = imOutline(cv, +$('#im-ol-px').value); }
  const N = { ...L, id: 'L' + (++IM.seq), name: L.name + ' (cut-out)', cv, type: 'image' };
  delete N.t; delete N.sh;
  imAdd(N, L.id); L.visible = false; imChanged(); imFlash(N);
  imMsg('Cut-out on its own layer (the original is hidden below it).');
}
function imMaskLayer() {
  const L = imLayer(); if (!L || !IM.sel) return imMsg('Trace a shape first, then Mask the layer keeps only what is inside it.');
  imPush(); imPixelLayer(L);
  const m = imLayerMask(L), out = imClone(L.cv), c = out.getContext('2d'); c.globalCompositeOperation = 'destination-in'; c.drawImage(m, 0, 0);
  L.cv = out; imChanged(); imMsg('Masked: everything outside the shape is now transparent.');
}

/* ---------------------------------------------------------------- text editing on the canvas */
function imStartText(L, fresh) {
  imEndText(true);
  IM.editing = L.id; IM.act = L.id; IM.editFresh = !!fresh;
  imTa.value = L.t.text; imTa.classList.remove('hidden'); imPlaceTa(); imPanel();
  const fo = () => { if (IM.editing !== L.id) return; imTa.focus(); imTa.setSelectionRange(imTa.value.length, imTa.value.length); };
  fo(); setTimeout(fo, 0);                  // (straight away, so the first letters typed aren't lost)
}
function imPlaceTa() {
  const L = IM.layers.find(x => x.id === IM.editing); if (!L) return;
  const C = imCorners(L), p = L.tP || 0, a = imToScr(C.pts[0].x, C.pts[0].y), b = imToScr(C.pts[2].x, C.pts[2].y);
  const z = IM.view.z * imLayerScale(L), fs = Math.max(6, L.t.size * z);
  Object.assign(imTa.style, { left: Math.min(a.x, b.x) + p * z + 'px', top: Math.min(a.y, b.y) + p * z + 'px',
    width: Math.max(40, Math.abs(b.x - a.x) - 2 * p * z + fs) + 'px', height: Math.max(fs * 1.3, Math.abs(b.y - a.y) - 2 * p * z + 4) + 'px',
    font: `${L.t.italic ? 'italic ' : ''}${L.t.bold ? 700 : 400} ${fs}px "${L.t.font}"`, lineHeight: L.t.lh * fs + 'px', textAlign: L.t.align });
}
function imEndText(silent) {
  if (!IM.editing) return;
  const L = IM.layers.find(x => x.id === IM.editing); IM.editing = null; imTa.classList.add('hidden'); imTa.blur();
  if (L && !L.t.text.trim()) { IM.layers = IM.layers.filter(x => x !== L); if (IM.act === L.id) IM.act = IM.layers.length ? IM.layers[IM.layers.length - 1].id : null; }
  if (!silent) imChanged();
}
imTa.addEventListener('input', () => {
  const L = IM.layers.find(x => x.id === IM.editing); if (!L) return;
  L.t.text = imTa.value; imRefresh(L); imChanged(false);
  if (document.activeElement !== $('#im-t-text')) $('#im-t-text').value = L.t.text;
});
imTa.addEventListener('keydown', e => {
  if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) { e.preventDefault(); imEndText(); }
});

/* ---------------------------------------------------------------- pointer: tools + free transform */
function imHit(p) {                    // topmost visible layer with a pixel under p
  for (let i = IM.layers.length - 1; i >= 0; i--) {
    const L = IM.layers[i]; if (!L.visible) continue;
    const q = imMatrix(L).inverse().transformPoint(new DOMPoint(p.x, p.y)), x = Math.floor(q.x + L.cv.width / 2), y = Math.floor(q.y + L.cv.height / 2);
    if (x < 0 || y < 0 || x >= L.cv.width || y >= L.cv.height) continue;
    if (L.type !== 'image') return L;
    if (L.cv.getContext('2d', { willReadFrequently: true }).getImageData(x, y, 1, 1).data[3] > 12) return L;
  }
  return null;
}
function imHandleAt(L, sx, sy) {        // which part of the transform box is under the mouse (screen px)
  const C = imCorners(L);
  for (const hd of C.hs) { const s = imToScr(hd.p.x, hd.p.y); if (Math.abs(s.x - sx) <= 8 && Math.abs(s.y - sy) <= 8) return { kind: 'handle', u: hd.u, v: hd.v }; }
  const P = C.pts.map(p => imToScr(p.x, p.y));
  let inside = false;
  for (let i = 0, j = 3; i < 4; j = i++) if ((P[i].y > sy) !== (P[j].y > sy) && sx < (P[j].x - P[i].x) * (sy - P[i].y) / (P[j].y - P[i].y) + P[i].x) inside = !inside;
  if (inside) return { kind: 'move' };
  for (const p of P) if (Math.hypot(p.x - sx, p.y - sy) < 30) return { kind: 'rotate' };
  return null;
}
const imCursor = h => !h ? '' : h.kind === 'move' ? 'move' : h.kind === 'rotate' ? 'alias' : (h.u && h.v) ? ((h.u === h.v) ? 'nwse-resize' : 'nesw-resize') : h.u ? 'ew-resize' : 'ns-resize';
imView.addEventListener('pointerdown', e => {
  if (!IM.doc) return;
  if (IM.editing && e.target === imTa) return;
  const r = imView.getBoundingClientRect(), sx = e.clientX - r.left, sy = e.clientY - r.top, p = imToDoc(e.clientX, e.clientY);
  imView.setPointerCapture(e.pointerId);
  if (e.button === 1 || IM.space || IM.tool === 'hand') { IM.drag = { kind: 'pan', sx, sy, ox: IM.view.ox, oy: IM.view.oy }; imView.classList.add('panning'); return; }
  if (e.button !== 0) return;
  if (IM.editing) { imEndText(); if (IM.tool === 'text') return; }
  const mode = e.shiftKey ? 'add' : e.altKey ? 'sub' : 'replace';
  if ((e.ctrlKey || e.metaKey) && IM.tool !== 'move' && IM.tool !== 'text') {          // Ctrl+click with any tool: pick the layer under the pointer
    const hit = imHit(p); if (hit && hit.id !== IM.act) { IM.act = hit.id; IM.prev = null; imPanel(); imMsg(`Layer selected: ${hit.name}`); } return; }
  if (IM.tool === 'rect' || IM.tool === 'ell') { IM.drag = { kind: IM.tool, p0: p, p1: null, mode }; return; }
  if (IM.tool === 'lasso') { IM.drag = { kind: 'lasso', pts: [p], mode }; return; }
  if (IM.tool === 'mark') { IM.drag = { kind: 'mark', pts: [p], mode }; return; }
  if (IM.tool === 'sep') { IM.drag = { kind: 'sep', pts: [p], keep: e.altKey }; return; }
  if (IM.tool === 'refine') {
    const R = imRefState(); if (!R) return imMsg('Open a photo first: Refine Edge works on an image layer.');
    const rk = e.altKey ? 'bg' : imRefMode();
    IM.drag = rk === 'box' ? { kind: 'rbox', p0: p, p1: null } : { kind: 'rstroke', rk, pts: [p], r: R.size / 2 / IM.view.z };
    return;
  }
  if (IM.tool === 'pen') {                                       // Pen: click = corner, click-drag = curve; drag a point / handle to adjust
    if (!IM.pen) IM.pen = { pts: [], mode };
    const P = IM.pen.pts, hit = imPenHit(p);
    if (hit && hit.part === 'pt' && hit.i === 0 && P.length >= 2 && !IM.pen.edit) { imPenClose(); return; }
    if (hit) { IM.drag = { kind: 'pen', i: hit.i, part: hit.part, p0: p, o: JSON.parse(JSON.stringify(P[hit.i])), alt: e.altKey }; return; }
    if (IM.pen.edit) return;
    P.push({ x: p.x, y: p.y, hi: null, ho: null }); IM.drag = { kind: 'pen', i: P.length - 1, part: 'new', p0: p };
    imPaintOpts(); return;
  }
  if (IM.tool === 'poly') {                                      // click point by point; first point / double-click closes
    if (!IM.poly) IM.poly = { pts: [], mode };
    const P = IM.poly.pts, f = P[0];
    if (P.length >= 3 && Math.hypot((f.x - p.x) * IM.view.z, (f.y - p.y) * IM.view.z) < 10) { imPolyClose(); return; }
    if (!P.length || Math.hypot((P[P.length - 1].x - p.x) * IM.view.z, (P[P.length - 1].y - p.y) * IM.view.z) > 2) P.push(p);
    imPaintOpts(); return;
  }
  if (IM.tool === 'shape') { IM.drag = { kind: 'shape', p0: p, p1: null }; return; }
  if (IM.tool === 'text') {
    e.preventDefault();                       // keep the focus for the text box
    const hit = imHit(p);
    if (hit && hit.type === 'text') { imStartText(hit); return; }
    imPush();
    const L = imAdd(imNewLayer('text', { t: imTextDefaults(), x: p.x, y: p.y }));
    imRefresh(L);                                   // place it so the text starts at the click
    const ax = L.cv.width / 2 - L.tP, ay = L.cv.height / 2 - L.tP - L.t.size * 0.1;
    L.x = p.x + ax; L.y = p.y + ay - L.t.size * 0.7;
    imStartText(L, true); return;
  }
  // move tool: handles of the active layer first, otherwise pick the layer under the mouse
  let L = imLayer(), h = L && L.visible && IM.showBox ? imHandleAt(L, sx, sy) : null, hit = null;
  if (!h || h.kind === 'move') {
    // click a layer to pick it; inside the active box, layers below it don't steal the click
    hit = imHit(p); const above = hit && L && IM.layers.indexOf(hit) > IM.layers.indexOf(L);
    if (hit && hit.id !== IM.act && (!h || above)) { IM.act = hit.id; IM.prev = null; imPanel(); L = hit; h = { kind: 'move' }; }
    else if (hit && !h) h = { kind: 'move' };
  }
  if (!h && !hit && IM.act) { IM.act = null; IM.prev = null; imPanel(); return; }          // empty space: nothing is selected any more, the box is gone
  if (!L || !h) return;
  imPush();
  IM.drag = { kind: h.kind, h, L, L0: { ...L }, p0: p, alt: e.altKey, shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey };
});
imView.addEventListener('pointermove', e => {
  const r = imView.getBoundingClientRect(), sx = e.clientX - r.left, sy = e.clientY - r.top, p = imToDoc(e.clientX, e.clientY), d = IM.drag;
  IM.mouse = p;
  if (!d) {
    const L = imLayer();
    imView.style.cursor = IM.tool === 'move' && L && IM.doc && !IM.space ? imCursor(imHandleAt(L, sx, sy)) : '';
    if (IM.doc) $('#im-docsize').textContent = `${IM.doc.w}×${IM.doc.h}  ·  ${Math.round(p.x)}, ${Math.round(p.y)}`;
    return;
  }
  if (d.kind === 'pan') { IM.view.ox = d.ox + sx - d.sx; IM.view.oy = d.oy + sy - d.sy; IM.view.fitted = false; return; }
  if (d.kind === 'rect' || d.kind === 'ell' || d.kind === 'shape') {
    let q = p;
    if (e.shiftKey) { const s = Math.max(Math.abs(p.x - d.p0.x), Math.abs(p.y - d.p0.y)); q = { x: d.p0.x + Math.sign(p.x - d.p0.x || 1) * s, y: d.p0.y + Math.sign(p.y - d.p0.y || 1) * s }; }
    d.p1 = q; return;
  }
  if (d.kind === 'pen') { const q = IM.pen && IM.pen.pts[d.i]; if (!q) return;
    if (d.part === 'new') { if (Math.hypot((p.x - d.p0.x) * IM.view.z, (p.y - d.p0.y) * IM.view.z) > 3) { q.ho = { x: p.x, y: p.y }; q.hi = { x: 2 * q.x - p.x, y: 2 * q.y - p.y }; } }
    else if (d.part === 'pt') { const dx = p.x - d.p0.x, dy = p.y - d.p0.y; q.x = d.o.x + dx; q.y = d.o.y + dy; for (const k of ['hi', 'ho']) if (d.o[k]) q[k] = { x: d.o[k].x + dx, y: d.o[k].y + dy }; }
    else { q[d.part] = { x: p.x, y: p.y }; const ot = d.part === 'ho' ? 'hi' : 'ho'; if (!(d.alt || e.altKey) && q[ot]) { const len = Math.hypot(d.o[ot].x - d.o.x, d.o[ot].y - d.o.y), a = Math.atan2(q.y - p.y, q.x - p.x); q[ot] = { x: q.x + Math.cos(a) * len, y: q.y + Math.sin(a) * len }; } }   // (Alt = move this handle alone: a sharp turn)
    return; }
  if (d.kind === 'rbox') { d.p1 = p; return; }
  if (d.kind === 'rstroke') { const l = d.pts[d.pts.length - 1]; if (Math.hypot(l.x - p.x, l.y - p.y) * IM.view.z > 2) d.pts.push(p); return; }
  if (d.kind === 'lasso' || d.kind === 'mark' || d.kind === 'sep') { const l = d.pts[d.pts.length - 1]; if (Math.hypot(l.x - p.x, l.y - p.y) * IM.view.z > 2) d.pts.push(p); return; }
  imTransformDrag(d, p, e);
  imChanged(false); imPaintTf();
});
imView.addEventListener('pointerup', e => {
  const d = IM.drag; IM.drag = null; imView.classList.remove('panning');
  if (!d) return;
  if (d.kind === 'pen') { imPaintOpts(); return; }
  if (d.kind === 'rect') {
    if (!d.p1 || Math.abs(d.p1.x - d.p0.x) * IM.view.z < 3) { if (d.mode === 'replace') imDeselect(); return; }
    const x0 = Math.min(d.p0.x, d.p1.x), y0 = Math.min(d.p0.y, d.p1.y), w = Math.abs(d.p1.x - d.p0.x), h = Math.abs(d.p1.y - d.p0.y);
    imSelShape(c => c.rect(x0, y0, w, h), d.mode, [{ x: x0, y: y0 }, { x: x0 + w, y: y0 }, { x: x0 + w, y: y0 + h }, { x: x0, y: y0 + h }]);
  } else if (d.kind === 'ell') {
    if (!d.p1 || Math.abs(d.p1.x - d.p0.x) * IM.view.z < 3 || Math.abs(d.p1.y - d.p0.y) * IM.view.z < 3) { if (d.mode === 'replace') imDeselect(); return; }
    const cx = (d.p0.x + d.p1.x) / 2, cy = (d.p0.y + d.p1.y) / 2, rx = Math.abs(d.p1.x - d.p0.x) / 2, ry = Math.abs(d.p1.y - d.p0.y) / 2, poly = [];
    for (let i = 0; i < 72; i++) poly.push({ x: cx + rx * Math.cos(i / 72 * Math.PI * 2), y: cy + ry * Math.sin(i / 72 * Math.PI * 2) });
    imSelShape(c => c.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2), d.mode, poly);
  } else if (d.kind === 'lasso') {
    if (d.pts.length < 3) { if (d.mode === 'replace') imDeselect(); return; }
    imSelShape(c => d.pts.forEach((q, i) => i ? c.lineTo(q.x, q.y) : c.moveTo(q.x, q.y)), d.mode, d.pts);
  } else if (d.kind === 'rstroke' || d.kind === 'rbox') {
    imRefAdd(d);
  } else if (d.kind === 'sep') { imSeparate(d.pts, d.keep);
  } else if (d.kind === 'mark') {
    if (d.pts.length < 5) { imMsg('Draw a loop all the way round the object.'); return; }
    imMarkObject(d.pts);
  } else if (d.kind === 'shape') {
    if (!d.p1 || Math.abs(d.p1.x - d.p0.x) < 2 || Math.abs(d.p1.y - d.p0.y) < 2) return;
    const w = Math.abs(d.p1.x - d.p0.x), h = Math.abs(d.p1.y - d.p0.y), S0 = IM.shapeDef;
    imPush();
    const L = imNewLayer('shape', { sh: { ...JSON.parse(JSON.stringify(S0)), kind: IM.shapeKind, w, h }, x: (d.p0.x + d.p1.x) / 2, y: (d.p0.y + d.p1.y) / 2, name: IM.shapeKind === 'ellipse' ? 'Ellipse' : 'Rectangle' });
    imRefresh(L); imAdd(L); imSetTool('move');
  } else imPanel();
});
imView.addEventListener('dblclick', e => {
  if (IM.doc && IM.tool === 'poly' && IM.poly && IM.poly.pts.length >= 3) { imPolyClose(); return; }
  if (IM.doc && IM.tool === 'pen' && IM.pen && IM.pen.pts.length >= 3) { if (!IM.pen.edit) IM.pen.pts.pop(); imPenClose(); return; }      // (the double-click's second click added a point: drop it)
  if (!IM.doc || IM.tool !== 'move') return;
  const hit = imHit(imToDoc(e.clientX, e.clientY)); if (hit && hit.type === 'text') imStartText(hit);
  else if (hit && hit.ph) { IM.phT = hit.id; $('#im-ph-file').click(); }
});
function imTransformDrag(d, p, e) {
  const L = d.L, L0 = d.L0;
  if (d.kind === 'move') {
    let dx = p.x - d.p0.x, dy = p.y - d.p0.y;
    if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
    L.x = L0.x + dx; L.y = L0.y + dy; return;
  }
  if (d.kind === 'rotate') {
    const a0 = Math.atan2(d.p0.y - L0.y, d.p0.x - L0.x), a1 = Math.atan2(p.y - L0.y, p.x - L0.x);
    let r = L0.rot + deg(a1 - a0); if (e.shiftKey) r = Math.round(r / 15) * 15;
    L.rot = ((r + 540) % 360) - 180; return;
  }
  const { u, v } = d.h, w = L0.cv.width / 2, h = L0.cv.height / 2;
  if ((e.ctrlKey || e.metaKey) && (!u || !v)) {          // skew: Ctrl + a side handle; the opposite side stays put
    const B = new DOMMatrix().translate(L0.x, L0.y).rotate(L0.rot), q = B.inverse().transformPoint(new DOMPoint(p.x, p.y));
    const hw = L0.sx * w, hh = L0.sy * h;
    if (v) { const bx = -L0.kx * v * hh, cx = (q.x + bx) / 2; L.kx = clamp((q.x - cx) / (v * hh), -3, 3); const c = B.transformPoint(new DOMPoint(cx, 0)); L.x = c.x; L.y = c.y; }
    else { const by = -L0.ky * u * hw, cy = (q.y + by) / 2; L.ky = clamp((q.y - cy) / (u * hw), -3, 3); const c = B.transformPoint(new DOMPoint(0, cy)); L.x = c.x; L.y = c.y; }
    return;
  }
  // scale: in the layer's (rotated + skewed) frame; anchor = opposite handle (Alt: the centre)
  const A = new DOMMatrix().translate(L0.x, L0.y).rotate(L0.rot).multiply(new DOMMatrix([1, L0.ky, L0.kx, 1, 0, 0]));
  const q = A.inverse().transformPoint(new DOMPoint(p.x, p.y)), hw = L0.sx * w, hh = L0.sy * h;
  const hx = u * hw, hy = v * hh, ax = e.altKey ? 0 : -hx, ay = e.altKey ? 0 : -hy;
  let nx = u ? q.x : hx, ny = v ? q.y : hy;
  if (u && v && !e.shiftKey) {                             // corners keep the proportions (Shift = free)
    const dx = hx - ax, dy = hy - ay, k = ((q.x - ax) * dx + (q.y - ay) * dy) / (dx * dx + dy * dy || 1);
    nx = ax + dx * k; ny = ay + dy * k;
  }
  const span = (n, a, s) => (n - a) / (e.altKey ? s : 2 * s);
  if (u) { const nhw = span(nx, ax, u); L.sx = (Math.abs(nhw) < 0.5 / w ? Math.sign(nhw || 1) * 0.5 / w : nhw) / w * (e.altKey ? 1 : 1); }
  if (v) { const nhh = span(ny, ay, v); L.sy = (Math.abs(nhh) < 0.5 / h ? Math.sign(nhh || 1) * 0.5 / h : nhh) / h; }
  const cx = e.altKey ? 0 : (u ? (nx + ax) / 2 : 0), cy = e.altKey ? 0 : (v ? (ny + ay) / 2 : 0);
  const c = A.transformPoint(new DOMPoint(cx, cy)); L.x = c.x; L.y = c.y;
}
imView.addEventListener('wheel', e => {
  if (!IM.doc) return; e.preventDefault();
  const r = imView.getBoundingClientRect();
  if (e.ctrlKey || e.metaKey) imZoomAt(Math.exp(-e.deltaY * 0.0022), e.clientX - r.left, e.clientY - r.top);
  else { IM.view.ox -= e.shiftKey ? e.deltaY : e.deltaX; IM.view.oy -= e.shiftKey ? 0 : e.deltaY; IM.view.fitted = false; }
}, { passive: false });
imView.addEventListener('dragover', e => { e.preventDefault(); imView.classList.add('over'); });
imView.addEventListener('dragleave', () => imView.classList.remove('over'));
imView.addEventListener('drop', e => { e.preventDefault(); imView.classList.remove('over');
  const ref = e.dataTransfer.getData('text/kiru-media'); if (ref) { imAddMedia(ref, IM.doc ? imToDoc(e.clientX, e.clientY) : null); return; }      // from the Project media drawer
  const fs = [...e.dataTransfer.files], ph = IM.doc && fs.length ? imPhAt(imToDoc(e.clientX, e.clientY)) : null;
  if (ph) { imPhFill(ph, fs[0]); if (fs.length > 1) imLoadFiles(fs.slice(1)); return; }
  imLoadFiles(fs); });
/* ---- Project media drawer: the pictures and videos of the Beat Sync bin and the Timeline bin, to drag onto the canvas */
function imMediaItems() {
  const out = [], seen = new Set(), add = (src, m, kind, url, thumb) => { const k = m.name + '|' + (m.size || 0); if (seen.has(k) || !url) return; seen.add(k); out.push({ ref: src + ':' + m.lid, name: m.name, kind, url, thumb: thumb || (kind === 'photo' ? url : null), dur: m.dur || 0 }); };
  for (const m of TL.media) if (m.status === 'ready' && m.kind !== 'audio') add('t', m, m.kind === 'photo' ? 'photo' : 'video', m.kind === 'photo' ? (m.image || m.url) : m.url, m.thumb);
  for (const e of S.bin) if (e.status === 'ready') add('b', e, e.kind === 'image' || e.kind === 'photo' || e.img ? 'photo' : 'video', e.image || e.url, e.thumb);
  return out;
}
function imMediaPaint() {
  const L = imMediaItems(), el = $('#im-mbin-list');
  el.innerHTML = L.length ? L.map(m => `<div class="im-mi" draggable="true" data-ref="${m.ref}" title="Drag onto the canvas, or click: ${esc(m.name)} becomes a layer${m.kind === 'video' ? ' (one still of the video)' : ''}"><div class="th" style="${m.thumb ? `background-image:url(${m.thumb})` : ''}"></div><div class="nm">${esc(m.name)}</div></div>`).join('')
    : '<div class="im-mbin-empty"><b>No media yet</b><br>Pictures and videos you bring into <b>Beat Sync</b> or the <b>Timeline</b> show up here, ready to drag onto the canvas.<br>You can also drop files straight onto the canvas.</div>';
}
async function imAddMedia(ref, p) {         // p: where on the canvas (document px) it was dropped; none = the middle
  const m = imMediaItems().find(x => x.ref === ref); if (!m) return; imBusy('Adding ' + m.name + '\u2026');
  try {
    let cv;
    if (m.kind === 'photo') cv = await imLoadCv(m.url);
    else { const v = document.createElement('video'); v.muted = true; v.preload = 'auto'; v.src = m.url;
      await new Promise((res, rej) => { v.onloadeddata = res; v.onerror = () => rej(new Error('the video could not be read')); });
      v.currentTime = Math.min(Math.max(0.05, (m.dur || v.duration || 1) * 0.25), Math.max(0.05, (v.duration || 1) - 0.05)); await new Promise(res => { v.onseeked = res; setTimeout(res, 4000); });
      cv = imCanvas(v.videoWidth, v.videoHeight); cv.getContext('2d').drawImage(v, 0, 0); v.removeAttribute('src'); v.load(); }
    if (!IM.doc) { IM.doc = { w: cv.width, h: cv.height }; IM.comp = imCanvas(cv.width, cv.height); IM.layers = []; imFit(); p = null; } else imPush();
    const k = Math.min(1, IM.doc.w / cv.width, IM.doc.h / cv.height), L = imNewLayer('image', { name: m.name.replace(/\.[^.]+$/, '').slice(0, 40) || 'Image', cv, sx: k, sy: k });
    if (p) { L.x = p.x; L.y = p.y; } imAdd(L); imMsg(`Added "${m.name}" from your project media as a layer.`);
  } catch (e) { imMsg(`Couldn't add ${m.name}: ${e.message}`, true); }
  imBusy('');
}
$('#im-media').onclick = () => { const el = $('#im-mbin'); el.classList.toggle('hidden'); if (!el.classList.contains('hidden')) imMediaPaint(); };
$('#im-mbin-x').onclick = () => $('#im-mbin').classList.add('hidden');
for (const ev of ['pointerdown', 'pointermove', 'pointerup', 'dblclick', 'wheel', 'contextmenu']) $('#im-mbin').addEventListener(ev, e => e.stopPropagation());
$('#im-mbin-list').addEventListener('dragstart', e => { const it = e.target.closest('.im-mi'); if (!it) return; e.dataTransfer.setData('text/kiru-media', it.dataset.ref); e.dataTransfer.effectAllowed = 'copy'; });
$('#im-mbin-list').addEventListener('click', e => { const it = e.target.closest('.im-mi'); if (it) imAddMedia(it.dataset.ref, null); });
const IMCB = { layer: null, at: 0 };
function imClipSend(L) {            // the copied layer into Kiru's shared clipboard (pictures as PNG): pasted in another project / window
  try { const o = {}; for (const [k, v] of Object.entries(L)) { if (v instanceof HTMLCanvasElement) { if (k === 'cv' && L.type !== 'image') continue; o[k] = { $cv: v.toDataURL('image/png') }; }
      else if (v instanceof HTMLImageElement || typeof v === 'function' || v === undefined) continue; else { try { o[k] = JSON.parse(JSON.stringify(v)); } catch (e) {} } }
    kiruClipSend({ kind: 'im', layer: o, doc: IM.doc ? { ...IM.doc } : null }); } catch (e) {} }
async function imPasteShared(sh) {  // a layer copied somewhere else -> a new layer here
  const load = u => new Promise(res => { const im = new Image(); im.onload = () => { const c = imCanvas(im.naturalWidth, im.naturalHeight); c.getContext('2d').drawImage(im, 0, 0); res(c); }; im.onerror = () => res(imCanvas(1, 1)); im.src = u; });
  const L = {}; for (const [k, v] of Object.entries(sh.layer)) L[k] = v && v.$cv ? await load(v.$cv) : v; if (!L.cv) L.cv = imCanvas(1, 1);
  if (!IM.doc) imNewDoc((sh.doc && sh.doc.w) || L.cv.width || 1920, (sh.doc && sh.doc.h) || L.cv.height || 1080, 'transparent'); else imPush();
  L.id = 'L' + (++IM.seq); L.name = (L.name || 'Layer') + ' copy'; delete L.clip; if (L.type !== 'image') { try { imRefresh(L); } catch (e) {} }
  L.x = Math.min(Math.max(L.x, 0), IM.doc.w); L.y = Math.min(Math.max(L.y, 0), IM.doc.h); imAdd(L, IM.act); imMsg('Layer pasted from another project.');
}
document.addEventListener('paste', e => {
  if (!imActive() || /INPUT|TEXTAREA/.test(document.activeElement.tagName)) return;
  const f = [...(e.clipboardData || {}).items || []].filter(i => i.type.startsWith('image/')).map(i => i.getAsFile()).filter(Boolean);
  if (!(IMCB.layer && IM.doc && Date.now() - IMCB.at < 60000) && !f.length) {          // nothing copied in this window just now: is there a layer from another project / Kiru window?
    e.preventDefault(); kiruClipGet().then(sh => { if (sh && sh.kind === 'im' && sh.layer && (sh.at || 0) > IMCB.at) return imPasteShared(sh);
      if (IMCB.layer && IM.doc) { imPush(); const L = IMCB.layer; imAdd({ ...L, id: 'L' + (++IM.seq), name: L.name + ' copy', x: L.x + 24, y: L.y + 24, t: L.t && JSON.parse(JSON.stringify(L.t)), sh: L.sh && JSON.parse(JSON.stringify(L.sh)), fx: L.fx && JSON.parse(JSON.stringify(L.fx)) }, IM.act); imMsg('Layer pasted.'); } });
    return; }
  if (IMCB.layer && IM.doc && (!f.length || Date.now() - IMCB.at < 60000)) {          // a layer you copied here a moment ago wins over an older picture on the Windows clipboard
    e.preventDefault(); imPush(); const L = IMCB.layer; imAdd({ ...L, id: 'L' + (++IM.seq), name: L.name + ' copy', x: L.x + 24, y: L.y + 24, t: L.t && JSON.parse(JSON.stringify(L.t)), sh: L.sh && JSON.parse(JSON.stringify(L.sh)), fx: L.fx && JSON.parse(JSON.stringify(L.fx)) }, IM.act);
    imMsg('Layer pasted.'); return; }
  if (f.length) { e.preventDefault(); imLoadFiles(f); }
});
window.addEventListener('resize', () => { if (imActive() && IM.view.fitted) imFit(); });

/* ---------------------------------------------------------------- tools + keyboard */
function imSetTool(t) {
  if (IM.editing && t !== 'text') imEndText();
  if (t !== 'poly') IM.poly = null;
  if (t !== 'pen') IM.pen = null;
  IM.tool = t; imView.className = 'im-view t-' + t;
  $('#im-tools').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.t === t));
  imPaintOpts();
}
function imPaintOpts() {
  if (['brush', 'eraser', 'wand', 'pick', 'qsel'].includes(IM.tool)) return imPaintOpts2();
  const t = IM.tool, el = $('#im-opts');
  el.innerHTML = t === 'move' ? '<b>Move &amp; Transform</b> drag a layer to move it &middot; handles: scale (Shift = free, Alt = centre) &middot; outside a corner: rotate &middot; Ctrl+side handle: skew &middot; arrows nudge'
    : t === 'rect' || t === 'lasso' || t === 'ell' ? `<b>${t === 'rect' ? 'Rectangle' : t === 'ell' ? 'Ellipse' : 'Freeform (Lasso)'} select</b> drag to select${t === 'lasso' ? '' : ' &middot; hold Shift after you start = ' + (t === 'ell' ? 'circle' : 'square')} &middot; Shift = add &middot; Alt = subtract &middot; Ctrl+D deselect &middot; Ctrl+Shift+I invert`
    : t === 'sep' ? `<b>Separate Layer</b> draw a rough line <b>inside</b> a shape &mdash; it snaps onto its own layer, and is painted out of the picture below &middot; hold <b>Alt</b> to leave the picture below as it is &middot; line <input type="range" id="im-o-sep" min="3" max="60" value="${IM.sep.size}" style="width:110px"> &middot; got too much? draw a shorter line that stays on one colour`
    : t === 'mark' ? `<b>Mark Object</b> draw a rough loop around a person or thing &mdash; the app snaps the exact outline &middot; then <button class="btn sm" id="im-o-cut">&#9986; Cut out to new layer</button>`
    : t === 'refine' ? `<b>Refine Edge</b> <span class="seg" id="im-o-rmode"><button data-k="fg" class="${imRefMode() === 'fg' ? 'on' : ''}" title="Green: this is the subject - keep it (an arm, hair Kiru missed)">&#129001; Keep</button><button data-k="bg" class="${imRefMode() === 'bg' ? 'on' : ''}" title="Red: this is background - remove it (Alt while drawing)">&#128997; Remove</button><button data-k="box" class="${imRefMode() === 'box' ? 'on' : ''}" title="Drag a box around the subject: nothing outside it is kept">&#9645; Box</button></span> Brush <input type="range" id="im-o-rsize" min="4" max="120" step="1" value="${IM.refSize || 24}" style="width:90px;vertical-align:middle"> <span id="im-o-rsize-v">${IM.refSize || 24}px</span> &middot; Alt = remove &middot; ${IM.ref && (IM.ref.strokes.length || IM.ref.box) ? `<b>${IM.ref.strokes.length}</b> scribble${IM.ref.strokes.length === 1 ? '' : 's'}${IM.ref.box ? ' + box' : ''} &middot; ` : ''}<button class="btn sm" id="im-o-rundo" title="Backspace">&#8630; Undo scribble</button> <button class="btn sm" id="im-o-rclear">Clear</button> <button class="btn sm primary" id="im-o-cut">&#9986; Cut out to new layer</button>`
    : t === 'poly' ? `<b>Manual Cut-out</b> click point by point, double-click (or click the first point) to close &middot; Backspace = undo point &middot; Esc = cancel ${IM.poly && IM.poly.pts.length ? `&middot; <b>${IM.poly.pts.length}</b> points` : ''} &middot; <button class="btn sm" id="im-o-cut">&#9986; Cut out to new layer</button> <button class="btn sm" id="im-o-mask">Mask the layer</button>`
    : t === 'pen' ? `<b>Pen</b> click = corner point &middot; click and drag = curved point &middot; drag a point or a yellow handle to adjust (Alt = bend one side only) &middot; click the first point or press Enter to close &middot; Backspace = undo point &middot; Esc = cancel ${IM.pen && IM.pen.pts.length ? `&middot; <b>${IM.pen.pts.length}</b> points` : ''} &middot; <button class="btn sm" id="im-o-cut" title="The closed path's area becomes a layer of its own">&#9986; Cut out to new layer</button> <button class="btn sm" id="im-o-mask" title="Everything of this layer outside the closed path becomes see-through">Mask the layer</button>${IM.penLast && !IM.pen ? ' <button class="btn sm" id="im-o-penagain" title="Brings back the points of the last closed path so you can adjust the curve">Edit the path again</button>' : ''}`
    : t === 'text' ? '<b>Text</b> click the canvas and type &middot; click a text to edit it &middot; Esc or Ctrl+Enter when done &middot; style it on the right'
    : t === 'shape' ? `<b>Shape</b> <span class="seg" id="im-o-shape"><button data-k="rect" class="${IM.shapeKind === 'rect' ? 'on' : ''}">Rectangle</button><button data-k="ellipse" class="${IM.shapeKind === 'ellipse' ? 'on' : ''}">Ellipse</button></span> drag to draw &middot; Shift = square / circle`
    : '<b>Hand</b> drag to look around &middot; Ctrl+wheel zooms &middot; Fit shows the whole canvas';
  const sg = $('#im-o-shape'); if (sg) sg.onclick = e => { const b = e.target.closest('button'); if (b) { IM.shapeKind = b.dataset.k; imPaintOpts(); } };
  const oc = $('#im-o-cut'); if (oc) oc.onclick = imCutSel;
  const opa = $('#im-o-penagain'); if (opa) opa.onclick = imPenAgain;
  const om = $('#im-o-mask'); if (om) om.onclick = imMaskLayer;
  const rm = $('#im-o-rmode'); if (rm) rm.onclick = e => { const b = e.target.closest('button'); if (b) { IM.refMode = b.dataset.k; imPaintOpts(); } };
  const rs = $('#im-o-rsize'); if (rs) rs.oninput = () => { IM.refSize = +rs.value; $('#im-o-rsize-v').textContent = rs.value + 'px'; };
  const ru = $('#im-o-rundo'); if (ru) ru.onclick = imRefUndo;
  const rc = $('#im-o-rclear'); if (rc) rc.onclick = imRefClear;
}
$('#im-tools').onclick = e => { const b = e.target.closest('button'); if (b) imSetTool(b.dataset.t); };
window.addEventListener('keydown', e => {
  if (!imActive()) return;
  if (!$('#help').classList.contains('hidden') || !$('#im-newdlg').classList.contains('hidden')) return;
  if (e.key === 'F1') return;                               // the guide
  const ae = document.activeElement, k = e.key.toLowerCase(), C = e.ctrlKey || e.metaKey;
  const typing = ae && (ae.tagName === 'TEXTAREA' || ae.tagName === 'SELECT' || (ae.tagName === 'INPUT' && /^(text|number|search|email|url|password)$/i.test(ae.type)));
  if (typing) return;
  if (e.code === 'Space') { e.preventDefault(); if (!IM.space) { IM.space = true; imView.classList.add('panning'); } return; }
  if (C && k === 'z') { e.preventDefault(); e.shiftKey ? imRedo() : imUndo(); return; }
  if (C && k === 'y') { e.preventDefault(); imRedo(); return; }
  if (C && k === 'a') { e.preventDefault(); imSelAll(); return; }
  if (C && k === 'd') { e.preventDefault(); imDeselect(); return; }
  if (C && e.shiftKey && k === 'i') { e.preventDefault(); imInvert(); return; }
  if (C && k === 't') { e.preventDefault(); imSetTool('move'); IM.showBox = true; $('#im-sec-tf').open = true; imMsg('Free transform: drag the handles. Enter when done.'); return; }
  if (C && k === 'j') { e.preventDefault(); if (e.shiftKey) imCopySel(true); else if (IM.sel) imCopySel(); else imDupLayer(); return; }
  if (C && k === 'x' && IM.sel && imLayer()) {            // Ctrl+X: the selection goes onto the clipboard and leaves a hole; Ctrl+V brings it back as a layer
    e.preventDefault(); const L = imLayer(), m = imLayerMask(L); imPush(); imPixelLayer(L);
    const cv = imClone(L.cv), c = cv.getContext('2d'); c.globalCompositeOperation = 'destination-in'; c.drawImage(m, 0, 0);
    const out = imClone(L.cv), c2 = out.getContext('2d'); c2.globalCompositeOperation = 'destination-out'; c2.drawImage(m, 0, 0); L.cv = out;
    IMCB.layer = { ...L, cv, type: 'image', name: L.name + ' (cut)', t: undefined, sh: undefined, fx: L.fx && JSON.parse(JSON.stringify(L.fx)) }; IMCB.at = Date.now();
    IM.sel = null; imChanged(); imMsg('Cut: the selection is on the clipboard and its hole shows the checkerboard. Ctrl+V pastes it as a new layer.'); return; }
  if (C && !e.shiftKey && k === 'c') { const L = imLayer(); if (L && !String(getSelection()).trim()) { IMCB.layer = { ...L, t: L.t && JSON.parse(JSON.stringify(L.t)), sh: L.sh && JSON.parse(JSON.stringify(L.sh)), fx: L.fx && JSON.parse(JSON.stringify(L.fx)) }; IMCB.at = Date.now(); imMsg(`Layer “${L.name}” copied. Ctrl+V pastes it as a new layer (in another project or Kiru window too).`); imClipSend(L); } return; }
  if (C && (k === '0')) { e.preventDefault(); imFit(); return; }
  if (C && (k === '=' || k === '+')) { e.preventDefault(); imZoomAt(1.25); return; }
  if (C && k === '-') { e.preventDefault(); imZoomAt(0.8); return; }
  if (C && k === 'e') { e.preventDefault(); e.shiftKey ? imMergeVisible() : imMergeDown(); return; }
  if (C && e.shiftKey && k === 's') { e.preventDefault(); e.stopPropagation(); imExport(); return; }
  if (C) return;
  if (IM.pen && IM.pen.pts.length) {
    if (k === 'escape') { IM.pen = null; IM.drag = null; imPaintOpts(); return; }
    if (k === 'backspace' || k === 'delete') { e.preventDefault(); IM.pen.pts.pop(); if (!IM.pen.pts.length) IM.pen = null; imPaintOpts(); return; }
    if (k === 'enter') { imPenClose(); return; }
  }
  if (IM.poly && IM.poly.pts.length) {
    if (k === 'escape') { IM.poly = null; imPaintOpts(); return; }
    if (k === 'backspace' || k === 'delete') { e.preventDefault(); IM.poly.pts.pop(); if (!IM.poly.pts.length) IM.poly = null; imPaintOpts(); return; }
    if (k === 'enter') { imPolyClose(); return; }
  }
  if (IM.tool === 'refine' && IM.ref && (k === 'backspace' || k === 'delete') && (IM.ref.strokes.length || IM.ref.box)) { e.preventDefault(); imRefUndo(); return; }
  if (k === 'escape') { if (IM.prev) imFxCancel(); else if (IM.drag) IM.drag = null; else imDeselect(); return; }
  if (k === 'enter') { imMsg('Transform applied.'); return; }
  if (k === 'delete' && e.shiftKey) { e.preventDefault(); cafOpen(); return; }          // Shift + Delete: Content-Aware Fill
  if (k === 'delete' || k === 'backspace') { e.preventDefault(); if (IM.sel && imLayer()) imEraseSel(); else imDelLayer(); return; }
  const L = imLayer();
  if (k.startsWith('arrow') && ae && ae.tagName === 'INPUT') return;          // a focused slider keeps its arrows
  if (L && IM.tool === 'move' && k.startsWith('arrow')) {
    e.preventDefault(); if (!e.repeat) imPush(); const s = e.shiftKey ? 10 : 1;
    if (k === 'arrowleft') L.x -= s; if (k === 'arrowright') L.x += s; if (k === 'arrowup') L.y -= s; if (k === 'arrowdown') L.y += s;
    imChanged(false); imPaintTf(); return;
  }
  if (k === 'm') { imSetTool(IM.tool === 'rect' || e.shiftKey ? 'ell' : 'rect'); return; }          // M: rectangle, M again: ellipse
  const tools = { v: 'move', m: 'rect', l: 'lasso', w: 'wand', a: 'qsel', g: 'sep', b: 'brush', e: 'eraser', i: 'pick', o: 'mark', r: 'refine', p: 'poly', n: 'pen', t: 'text', u: 'shape', h: 'hand' };
  if (tools[k]) { imSetTool(tools[k]); return; }
}, true);
window.addEventListener('keyup', e => { if (e.code === 'Space' && IM.space) { IM.space = false; imView.classList.remove('panning'); } }, true);

/* ---------------------------------------------------------------- layers panel */
$('#im-blend').innerHTML = IM_BLENDS.map(([v, l]) => `<option value="${v}">${l}</option>`).join('');
$('#im-t-font').innerHTML = IM_FONTS.map(f => `<option value="${f}" style="font-family:'${f}'">${f}</option>`).join('');
function imPanel() {
  const L = imLayer(), list = $('#im-llist');
  list.innerHTML = [...IM.layers].reverse().map(x => `<div class="im-lrow${x.id === IM.act ? ' on' : ''}" draggable="true" data-id="${x.id}">` +
    `<button class="eye${x.visible ? '' : ' off'}" title="Show / hide">&#128065;</button><canvas width="84" height="60"></canvas>` +
    `<span class="nm">${x.clip ? '<span class="im-clipmk" title="Clipped to the layer below">&#8627;</span> ' : ''}${esc(x.name)}${imFxAny(x.fx) ? ' <span class="im-fxmk" title="Layer Style on (double-click to edit)">fx</span>' : ''}<br><span class="ty">${x.type === 'image' ? 'image' : x.type === 'text' ? 'text' : 'shape'}${x.blend !== 'source-over' ? ' · ' + (IM_BLENDS.find(b => b[0] === x.blend) || ['', ''])[1] : ''}${x.opacity < 100 ? ' · ' + x.opacity + '%' : ''}</span></span></div>`).join('')
    || '<div class="sub">No layers yet.</div>';
  imLayerThumbs();
  $('#im-blend').value = L ? L.blend : 'source-over'; $('#im-blend').disabled = !L;
  $('#im-clip').checked = !!(L && L.clip); $('#im-clip').disabled = !L || IM.layers.indexOf(L) < 1;
  $('#im-opacity').value = L ? L.opacity : 100; $('#im-opacity-v').textContent = (L ? L.opacity : 100) + '%'; $('#im-opacity').disabled = !L;
  ['#im-l-dup', '#im-l-up', '#im-l-down', '#im-l-del'].forEach(q => $(q).disabled = !L);
  ['#im-l-img', '#im-l-text', '#im-export', '#im-send', '#im-subject', '#im-cutout', '#im-selall', '#im-invert', '#im-copysel', '#im-replsel', '#im-erasesel', '#im-seltext', '#im-fx-apply', '#im-bar-black', '#im-bar-pix'].forEach(q => $(q).disabled = !IM.doc);
  $('#im-desel').disabled = !IM.sel;
  $('#im-sel-tag').classList.toggle('hidden', !IM.sel);
  $('#im-sel-info').textContent = !IM.sel ? 'No selection: effects apply to the whole layer.' : `Selection ${IM.sel.bbox.w}×${IM.sel.bbox.h} px at ${IM.sel.bbox.x}, ${IM.sel.bbox.y}. Effects and censor work inside it.`;
  $('#im-sec-text').classList.toggle('hidden', !(L && L.type === 'text'));
  $('#im-sec-shape').classList.toggle('hidden', !(L && L.type === 'shape'));
  if (L && L.type === 'text') imPaintText(L);
  if (L && L.type === 'shape') imPaintShape(L);
  imPaintTf(); imPaintFx(); imPaintUndo();
  $('#im-docsize').textContent = IM.doc ? `${IM.doc.w}×${IM.doc.h}` : '';
}
function imLayerThumbs() {
  for (const cv of $('#im-llist').querySelectorAll('canvas')) {
    const L = IM.layers.find(x => x.id === cv.parentElement.dataset.id); if (!L) continue;
    const c = cv.getContext('2d'); c.clearRect(0, 0, 84, 60);
    const k = Math.min(84 / IM.doc.w, 60 / IM.doc.h); c.save(); c.translate((84 - IM.doc.w * k) / 2, (60 - IM.doc.h * k) / 2); c.scale(k, k);
    c.setTransform(c.getTransform().multiply(imMatrix(L))); c.drawImage(L.cv, -L.cv.width / 2, -L.cv.height / 2); c.restore();
  }
}
const llist = $('#im-llist');
llist.addEventListener('click', e => {
  const row = e.target.closest('.im-lrow'); if (!row) return;
  const L = IM.layers.find(x => x.id === row.dataset.id); if (!L) return;
  if (e.target.closest('.eye')) { imPush(); L.visible = !L.visible; imChanged(); return; }
  if (IM.editing && IM.editing !== L.id) imEndText();
  // double-click = Layer Style. (Counted here: the first click redraws the list, so the browser's own dblclick never arrives.)
  const now = performance.now(), dbl = imRowClick.id === L.id && now - imRowClick.t < 450; imRowClick = { id: dbl ? null : L.id, t: now };
  IM.act = L.id; IM.prev = null; imChanged();
  if (dbl) imStyleOpen(L);
});
let imRowClick = { id: null, t: 0 };
/* ---- the Layer Style window ---- */
const IM_FXTABS = [['stroke', 'Stroke / Outline'], ['shadow', 'Drop Shadow'], ['bevel', 'Bevel & Emboss'], ['iglow', 'Inner Glow'], ['oglow', 'Outer Glow'], ['fill', 'Colour Fill'], ['grad', 'Gradient Fill']];
const IM_FXROWS = { stroke: [['size', 'Size', 1, 80, 'px'], ['pos', 'Position', ['outside', 'inside']], ['color', 'Colour'], ['op', 'Opacity', 0, 100, '%']],
  shadow: [['dist', 'Distance', 0, 200, 'px'], ['angle', 'Angle', 0, 360, '\u00b0'], ['spread', 'Spread', 0, 100, '%'], ['size', 'Size', 0, 120, 'px'], ['color', 'Colour'], ['op', 'Opacity', 0, 100, '%']],
  bevel: [['depth', 'Depth', 0, 100, '%'], ['size', 'Size', 1, 40, 'px'], ['hi', 'Highlight colour'], ['sh', 'Shadow colour']],
  fill: [['color', 'Colour'], ['op', 'Opacity', 0, 100, '%']], grad: [['c1', 'From'], ['c2', 'To'], ['angle', 'Angle', 0, 360, '\u00b0'], ['op', 'Opacity', 0, 100, '%']],
  iglow: [['size', 'Size', 1, 120, 'px'], ['color', 'Colour'], ['op', 'Opacity', 0, 100, '%']], oglow: [['size', 'Size', 1, 150, 'px'], ['color', 'Colour'], ['op', 'Opacity', 0, 100, '%']] };
let imStyle = null;
function imStyleOpen(L) {
  imEndText(); imPush(); imStyle = { id: L.id, tab: (imStyle && imStyle.tab) || 'stroke', before: L.fx ? JSON.parse(JSON.stringify(L.fx)) : null, name0: L.name };
  L.fx = Object.assign(IM_FX0(), L.fx ? JSON.parse(JSON.stringify(L.fx)) : {});
  $('#im-style').classList.remove('hidden'); imStylePresets(''); imStylePaint();
}
function imStylePaint() {
  const L = IM.layers.find(x => x.id === (imStyle || {}).id); if (!L) return; const fx = L.fx, t = imStyle.tab;
  $('#im-st-name').value = L.name;
  $('#im-st-tabs').innerHTML = IM_FXTABS.map(([k, n]) => `<button data-t="${k}" class="${k === t ? 'on' : ''}"><label class="switch" title="Switch this effect on / off"><input type="checkbox" data-on="${k}"${fx[k].on ? ' checked' : ''}><span></span></label><span>${n}</span></button>`).join('');
  $('#im-st-body').innerHTML = `<div class="im-st-h"><b>${IM_FXTABS.find(x => x[0] === t)[1]}</b><span class="sub">${fx[t].on ? 'on' : 'off: switch it on in the list, or just move a slider'}</span></div>` + IM_FXROWS[t].map(([k, lab, a, b, unit]) =>
    Array.isArray(a) ? `<div class="srow"><span class="sl">${lab}</span><div class="seg mini" data-seg="${k}">${a.map(v => `<button data-v="${v}" class="${fx[t][k] === v ? 'on' : ''}">${v[0].toUpperCase() + v.slice(1)}</button>`).join('')}</div></div>`
    : a == null ? `<div class="srow"><span class="sl">${lab}</span><input type="color" data-k="${k}" value="${fx[t][k]}"><span class="val">${fx[t][k].toUpperCase()}</span></div>`
    : `<div class="srow"><span class="sl">${lab}</span><input type="range" data-k="${k}" min="${a}" max="${b}" step="1" value="${fx[t][k]}"><span class="val">${fx[t][k]}${unit}</span></div>`).join('');
}
function imStyleSet(fn) { const L = IM.layers.find(x => x.id === (imStyle || {}).id); if (!L) return; L.fx = JSON.parse(JSON.stringify(L.fx)); fn(L.fx, L); IM.dirty = true; }
$('#im-st-tabs').addEventListener('click', e => { const on = e.target.closest('[data-on]'), b = e.target.closest('button'); if (on) { imStyleSet(fx => { fx[on.dataset.on].on = on.checked; }); imStyle.tab = on.dataset.on; imStylePaint(); return; }
  if (b && !e.target.closest('.switch')) { imStyle.tab = b.dataset.t; imStylePaint(); } });
$('#im-st-body').addEventListener('input', e => { const k = e.target.dataset.k; if (!k) return; const v = e.target.type === 'color' ? e.target.value : +e.target.value;
  imStyleSet(fx => { fx[imStyle.tab][k] = v; fx[imStyle.tab].on = true; }); const lb = e.target.parentNode.querySelector('.val'); if (lb) lb.textContent = e.target.type === 'color' ? v.toUpperCase() : v + (IM_FXROWS[imStyle.tab].find(r => r[0] === k)[4] || '');
  const sw = $('#im-st-tabs').querySelector(`[data-on="${imStyle.tab}"]`); if (sw) sw.checked = true;
  const hs = $('#im-st-body').querySelector('.im-st-h .sub'); if (hs) hs.textContent = 'on'; });
/* the Layer Style and Template windows can be dragged by their top bar (so they never hide what you are working on) */
document.querySelectorAll('.im-st-card .im-st-top').forEach(top => {
  top.addEventListener('pointerdown', e => { if (e.target.closest('input,button')) return; const card = top.parentNode, m = new DOMMatrix(getComputedStyle(card).transform), x0 = e.clientX - m.e, y0 = e.clientY - m.f;
    top.setPointerCapture(e.pointerId); const mv = ev => { card.style.transform = `translate(${ev.clientX - x0}px,${ev.clientY - y0}px)`; };
    const up = () => { top.removeEventListener('pointermove', mv); top.removeEventListener('pointerup', up); }; top.addEventListener('pointermove', mv); top.addEventListener('pointerup', up); });
});
$('#im-st-body').addEventListener('click', e => { const b = e.target.closest('[data-seg] button'); if (!b) return; imStyleSet(fx => { fx[imStyle.tab][b.parentNode.dataset.seg] = b.dataset.v; fx[imStyle.tab].on = true; }); imStylePaint(); });
$('#im-st-name').addEventListener('input', e => { const L = IM.layers.find(x => x.id === (imStyle || {}).id); if (L) L.name = e.target.value || L.name; });
function imStyleClose(ok) { const L = IM.layers.find(x => x.id === (imStyle || {}).id); $('#im-style').classList.add('hidden');
  if (L && !ok) { if (imStyle.before) L.fx = imStyle.before; else delete L.fx; L.name = imStyle.name0; IM.undo.pop(); } else if (L && !imFxAny(L.fx)) delete L.fx;
  imStyle = Object.assign({}, imStyle, { id: null }); imChanged(); }
/* style presets: a few ready-made ones + your own (kept on this PC) */
const IM_FXPRE0 = { 'Sticker outline': { stroke: { on: true, size: 10, pos: 'outside', color: '#ffffff', op: 100 }, shadow: { on: true, dist: 8, angle: 135, spread: 0, size: 0, color: '#000000', op: 60 } },
  'Neon glow': { oglow: { on: true, size: 34, color: '#3cf0ff', op: 90 }, iglow: { on: true, size: 6, color: '#ffffff', op: 80 } },
  'Gold': { grad: { on: true, c1: '#fff3b0', c2: '#c8860a', angle: 90, op: 100 }, stroke: { on: true, size: 4, pos: 'outside', color: '#5a3a00', op: 100 }, bevel: { on: true, depth: 55, size: 4, hi: '#ffffff', sh: '#3a2400' } },
  'Soft shadow': { shadow: { on: true, dist: 14, angle: 135, spread: 0, size: 22, color: '#000000', op: 60 } },
  'YouTube title': { stroke: { on: true, size: 12, pos: 'outside', color: '#000000', op: 100 }, shadow: { on: true, dist: 10, angle: 135, spread: 20, size: 6, color: '#000000', op: 80 } } };
const imFxUser = () => { try { return JSON.parse(localStorage.getItem('kiru.fxPresets') || '{}') || {}; } catch (e) { return {}; } };
function imStylePresets(sel) {
  const u = imFxUser(); $('#im-st-pre').innerHTML = '<option value="">Presets\u2026</option>' + (Object.keys(u).length ? '<optgroup label="Yours">' + Object.keys(u).map(n => `<option value="u:${esc(n)}">${esc(n)}</option>`).join('') + '</optgroup>' : '') +
    '<optgroup label="Ready-made">' + Object.keys(IM_FXPRE0).map(n => `<option value="b:${esc(n)}">${esc(n)}</option>`).join('') + '</optgroup>'; $('#im-st-pre').value = sel || '';
  $('#im-st-del').classList.toggle('hidden', !($('#im-st-pre').value || '').startsWith('u:'));
}
$('#im-st-pre').onchange = e => { const v = e.target.value; $('#im-st-del').classList.toggle('hidden', !v.startsWith('u:')); if (!v) return; const P = v.startsWith('u:') ? imFxUser()[v.slice(2)] : IM_FXPRE0[v.slice(2)]; if (!P) return;
  imStyleSet((fx, L) => { const base = IM_FX0(); for (const k in base) fx[k] = Object.assign(base[k], JSON.parse(JSON.stringify(P[k] || {}))); }); imStylePaint(); };
$('#im-st-save').onclick = () => { const L = IM.layers.find(x => x.id === (imStyle || {}).id); if (!L || !imFxAny(L.fx)) return imMsg('Switch at least one effect on first.');
  const name = (prompt('Name for this style preset:', L.name.replace(/^Text \u00b7 /, '').slice(0, 24)) || '').trim().slice(0, 40); if (!name) return;
  const u = imFxUser(); u[name] = JSON.parse(JSON.stringify(L.fx)); try { localStorage.setItem('kiru.fxPresets', JSON.stringify(u)); } catch (e) {} imStylePresets('u:' + name); imMsg(`Saved the style preset "${name}". It is in the Presets list of every Layer Style window.`); };
$('#im-st-del').onclick = () => { const v = $('#im-st-pre').value; if (!v.startsWith('u:')) return; const u = imFxUser(); delete u[v.slice(2)]; try { localStorage.setItem('kiru.fxPresets', JSON.stringify(u)); } catch (e) {} imStylePresets(''); };
$('#im-st-ok').onclick = () => imStyleClose(true); $('#im-st-cancel').onclick = () => imStyleClose(false);
$('#im-st-clear').onclick = () => { imStyleSet(fx => { for (const k in fx) fx[k].on = false; }); imStylePaint(); };
let imDragRow = null;
llist.addEventListener('dragstart', e => { const row = e.target.closest('.im-lrow'); if (!row) return; imDragRow = row.dataset.id; row.classList.add('drag'); e.dataTransfer.effectAllowed = 'move'; });
llist.addEventListener('dragover', e => {
  if (!imDragRow) return; e.preventDefault();
  llist.querySelectorAll('.im-lrow').forEach(r => r.classList.remove('dropt', 'dropb'));
  const row = e.target.closest('.im-lrow'); if (!row) return; const r = row.getBoundingClientRect();
  row.classList.add(e.clientY < r.top + r.height / 2 ? 'dropt' : 'dropb');
});
llist.addEventListener('drop', e => {
  e.preventDefault(); const row = e.target.closest('.im-lrow'); const id = imDragRow; imDragRow = null;
  if (!row || !id || row.dataset.id === id) { imPanel(); return; }
  const r = row.getBoundingClientRect(), above = e.clientY < r.top + r.height / 2;     // (the list shows the top layer first)
  imPush(); const L = IM.layers.find(x => x.id === id); IM.layers = IM.layers.filter(x => x !== L);
  const j = IM.layers.findIndex(x => x.id === row.dataset.id); IM.layers.splice(above ? j + 1 : j, 0, L); imChanged();
});
llist.addEventListener('dragend', () => { imDragRow = null; imPanel(); });
function imMove(d) { const L = imLayer(); if (!L) return; const i = IM.layers.indexOf(L), j = clamp(i + d, 0, IM.layers.length - 1); if (i === j) return; imPush(); IM.layers.splice(i, 1); IM.layers.splice(j, 0, L); imChanged(); }
function imDelLayer() { const L = imLayer(); if (!L) return; imPush(); const i = IM.layers.indexOf(L); IM.layers.splice(i, 1); IM.act = (IM.layers[Math.min(i, IM.layers.length - 1)] || {}).id || null; IM.prev = null; imChanged(); }
/* several layers -> one picture layer (styles, opacity, blend modes and clipping masks baked in), where the lowest of them was */
function imMergeSet(list, name) {
  list = IM.layers.filter(L => list.includes(L)); if (!list.length || !IM.doc) return null;
  imEndText(); imPush();
  const all = IM.layers, vis = list.map(L => L.visible); list.forEach(L => { L.visible = true; });
  let cv; IM.layers = list; try { cv = imComposite(imCanvas(IM.doc.w, IM.doc.h), false); } finally { IM.layers = all; list.forEach((L, i) => { L.visible = vis[i]; }); }
  const W = cv.width, H = cv.height, d = cv.getContext('2d').getImageData(0, 0, W, H).data; let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (d[(y * W + x) * 4 + 3] > 0) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) { x0 = y0 = 0; x1 = y1 = 0; }
  const w = x1 - x0 + 1, h = y1 - y0 + 1, out = imCanvas(w, h); out.getContext('2d').drawImage(cv, -x0, -y0);
  const M = imNewLayer('image', { name, cv: out, x: x0 + w / 2, y: y0 + h / 2 }), at = all.indexOf(list[0]);
  IM.layers = all.filter(L => !list.includes(L)); IM.layers.splice(Math.min(at, IM.layers.length), 0, M); IM.act = M.id; IM.prev = null; imChanged(); return M;
}
function imMergeDown() {
  const L = imLayer(), i = IM.layers.indexOf(L); if (!L) return imMsg('Click a layer first, then Merge Down.');
  if (i <= 0) return imMsg('There is no layer below this one to merge into.');
  const B = IM.layers[i - 1]; imMergeSet([B, L], B.name); imMsg(`Merged down into “${B.name}”. Ctrl+Z splits them again.`);
}
function imMergeVisible() { const v = IM.layers.filter(L => L.visible); if (v.length < 2) return imMsg('Merge Visible needs at least two visible layers.'); imMergeSet(v, 'Merged'); imMsg(`${v.length} visible layers merged into one. Ctrl+Z undoes it.`); }
function imFlattenImage() {
  if (!IM.doc || !IM.layers.length) return; const v = IM.layers.filter(L => L.visible), hid = IM.layers.length - v.length;
  if (!v.length) return imMsg('Every layer is hidden: there is nothing to flatten.');
  if (hid && !confirm(`Flatten the image?\n\n${hid} hidden layer${hid === 1 ? ' is' : 's are'} thrown away. Ctrl+Z brings everything back.`)) return;
  const M = imMergeSet(v, 'Background'); if (M) { IM.layers = [M]; IM.act = M.id; imChanged(); imMsg('Flattened: the picture is one layer now. Ctrl+Z undoes it.'); }
}
function imDupLayer() { const L = imLayer(); if (!L) return; imPush(); imAdd({ ...L, id: 'L' + (++IM.seq), name: L.name + ' copy', x: L.x + 20, y: L.y + 20, t: L.t && JSON.parse(JSON.stringify(L.t)), sh: L.sh && JSON.parse(JSON.stringify(L.sh)) }, L.id); }
function imToEdge(top) { const L = imLayer(); if (!L) return; const i = IM.layers.indexOf(L), j = top ? IM.layers.length - 1 : 0; if (i === j) return; imPush(); IM.layers.splice(i, 1); IM.layers.splice(j, 0, L); imChanged(); }
/* right-click: on the picture itself, or on a row of the layer list */
function imLayerMenu(L, x, y) {
  const I = d => FXI(`<path d="${d}"/>`), kb = s => ` <kbd>${s}</kbd>`, i = L ? IM.layers.indexOf(L) : -1, n = IM.layers.length, nv = IM.layers.filter(q => q.visible).length;
  const flat = [{ label: 'Merge Visible' + kb('Ctrl+Shift+E'), ic: I('M4 7h16M4 12h16M4 17h16M9 4l3 3 3-3'), dis: nv < 2, run: imMergeVisible },
    { label: 'Flatten Image', ic: I('M4 8l8-4 8 4-8 4zM4 13l8 4 8-4'), dis: !n, run: imFlattenImage }];
  if (!L) return kMenu(x, y, [...flat, '-', { label: 'Select All' + kb('Ctrl+A'), ic: I('M4 4h16v16H4z'), run: imSelAll }, { label: 'Deselect' + kb('Ctrl+D'), ic: I('M5 5l14 14M19 5L5 19'), dis: !IM.sel, run: imDeselect }]);
  kMenu(x, y, [
    { label: 'Duplicate Layer', ic: I('M8 8h11v11H8zM5 16V5h11'), run: imDupLayer },
    { label: 'Delete Layer' + kb('Del'), ic: I('M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13'), run: imDelLayer }, '-',
    { label: 'Merge Down' + kb('Ctrl+E'), ic: I('M12 4v10M8 10l4 4 4-4M5 19h14'), dis: i <= 0, run: imMergeDown }, ...flat, '-',
    { label: 'Bring Forward', ic: I('M12 19V6M7 11l5-5 5 5'), dis: i >= n - 1, run: () => imMove(1) },
    { label: 'Send Backward', ic: I('M12 5v13M7 13l5 5 5-5'), dis: i <= 0, run: () => imMove(-1) },
    { label: 'Bring to Front', ic: I('M12 20V8M7 13l5-5 5 5M5 4h14'), dis: i >= n - 1, run: () => imToEdge(true) },
    { label: 'Send to Back', ic: I('M12 4v12M7 11l5 5 5-5M5 20h14'), dis: i <= 0, run: () => imToEdge(false) }, '-',
    { label: L.visible ? 'Hide Layer' : 'Show Layer', ic: I('M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 100 6 3 3 0 000-6z'), run: () => { imPush(); L.visible = !L.visible; imChanged(); } },
    { label: 'Layer Style&hellip;', ic: I('M12 3l2.6 5.6 6 .7-4.4 4.2 1.1 6-5.3-3-5.3 3 1.1-6L3.4 9.3l6-.7z'), run: () => imStyleOpen(L) }, '-',
    { label: 'Deselect Layer', ic: I('M5 5l14 14M19 5L5 19'), run: () => { IM.act = null; IM.prev = null; imPanel(); } },
  ]);
}
imView.addEventListener('contextmenu', e => { e.preventDefault(); if (!IM.doc || IM.editing) return;
  const hit = imHit(imToDoc(e.clientX, e.clientY)); if (hit && hit.id !== IM.act) { IM.act = hit.id; IM.prev = null; imPanel(); }
  imLayerMenu(hit, e.clientX, e.clientY); });
$('#im-llist').addEventListener('contextmenu', e => { e.preventDefault(); const row = e.target.closest('.im-lrow'), L = row && IM.layers.find(x => x.id === row.dataset.id);
  if (L && L.id !== IM.act) { IM.act = L.id; IM.prev = null; imChanged(); } imLayerMenu(L || null, e.clientX, e.clientY); });
$('#im-l-up').onclick = () => imMove(1); $('#im-l-down').onclick = () => imMove(-1); $('#im-l-del').onclick = imDelLayer;
$('#im-l-dup').onclick = imDupLayer;
$('#im-l-img').onclick = () => $('#im-file').click();
$('#im-l-text').onclick = () => {
  if (!IM.doc) return; imPush();
  const t = imTextDefaults(); t.text = 'Your text';
  const L = imAdd(imNewLayer('text', { t })); imRefresh(L); imSetTool('text'); imStartText(L);
};
$('#im-blend').addEventListener('change', e => { const L = imLayer(); if (!L) return; imPush(); L.blend = e.target.value; imChanged(); });
$('#im-opacity').addEventListener('pointerdown', () => imPush());
$('#im-opacity').addEventListener('input', e => { const L = imLayer(); if (!L) return; L.opacity = +e.target.value; $('#im-opacity-v').textContent = L.opacity + '%'; imChanged(false); });
$('#im-opacity').addEventListener('change', () => imPanel());

/* ---------------------------------------------------------------- properties: text */
function imPaintText(L) {
  const t = L.t, set = (id, v, txt) => { const el = $(id); if (el.type === 'checkbox') el.checked = !!v; else if (document.activeElement !== el) el.value = v; const lb = $(id + '-v'); if (lb && txt != null) lb.textContent = txt; };
  set('#im-t-text', t.text); set('#im-t-font', t.font); set('#im-t-size', t.size, t.size + 'px'); set('#im-t-color', t.color);
  set('#im-t-bold', t.bold); set('#im-t-ls', t.ls || 0, (t.ls || 0) + 'px'); set('#im-t-wt', t.weight || (t.bold ? 700 : 400), String(t.weight || (t.bold ? 700 : 400))); set('#im-t-italic', t.italic); set('#im-t-lh', t.lh, (+t.lh).toFixed(2)); set('#im-t-arc', t.arc || 0, (t.arc || 0) + '\u00b0');
  $('#im-t-align').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.a === t.align));
  set('#im-t-ol-on', t.ol.on); set('#im-t-ol-w', t.ol.w, t.ol.w + 'px'); set('#im-t-ol-c', t.ol.color);
  $('#im-t-ol-pos').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.p === t.ol.pos));
  set('#im-t-sh-on', t.sh.on); set('#im-t-sh-x', t.sh.x, t.sh.x + 'px'); set('#im-t-sh-y', t.sh.y, t.sh.y + 'px'); set('#im-t-sh-b', t.sh.blur, t.sh.blur + 'px');
  set('#im-t-sh-op', t.sh.op, t.sh.op + '%'); set('#im-t-sh-c', t.sh.color);
  set('#im-t-gl-on', t.gl.on); set('#im-t-gl-s', t.gl.size, t.gl.size + 'px'); set('#im-t-gl-k', t.gl.str, t.gl.str); set('#im-t-gl-c', t.gl.color);
  $('#im-t-ol-tag').classList.toggle('hidden', !t.ol.on); $('#im-t-sh-tag').classList.toggle('hidden', !t.sh.on); $('#im-t-gl-tag').classList.toggle('hidden', !t.gl.on);
}
let imTxPushed = null;
function imTextEdit(fn) {
  const L = imLayer(); if (!L || L.type !== 'text') return;
  if (imTxPushed !== L.id + ':' + (IM.undo.length)) { imPush(); imTxPushed = L.id + ':' + IM.undo.length; }
  fn(L.t); imRefresh(L); imChanged(false); imPaintText(L); if (IM.editing === L.id) { imTa.value = L.t.text; imPlaceTa(); }
}
const imTB = (id, ev, fn) => $(id).addEventListener(ev, e => imTextEdit(t => fn(t, e.target)));
imTB('#im-t-text', 'input', (t, el) => { t.text = el.value; });
imTB('#im-t-arc', 'input', (t, el) => { t.arc = +el.value; });
$('#im-t-arc').addEventListener('dblclick', () => imTextEdit(t => { t.arc = 0; }));
imTB('#im-t-font', 'change', (t, el) => { t.font = el.value; });
imTB('#im-t-size', 'input', (t, el) => { t.size = +el.value; });
imTB('#im-t-color', 'input', (t, el) => { t.color = el.value; });
imTB('#im-t-bold', 'change', (t, el) => { t.bold = el.checked; delete t.weight; });
imTB('#im-t-ls', 'input', (t, el) => { t.ls = +el.value; });
imTB('#im-t-wt', 'input', (t, el) => { t.weight = +el.value; t.bold = t.weight >= 600; });
imTB('#im-t-italic', 'change', (t, el) => { t.italic = el.checked; });
imTB('#im-t-lh', 'input', (t, el) => { t.lh = +el.value; });
imTB('#im-t-ol-on', 'change', (t, el) => { t.ol.on = el.checked; });
imTB('#im-t-ol-w', 'input', (t, el) => { t.ol.w = +el.value; t.ol.on = true; });
imTB('#im-t-ol-c', 'input', (t, el) => { t.ol.color = el.value; t.ol.on = true; });
imTB('#im-t-sh-on', 'change', (t, el) => { t.sh.on = el.checked; });
for (const [id, k] of [['x', 'x'], ['y', 'y'], ['b', 'blur'], ['op', 'op']]) imTB('#im-t-sh-' + id, 'input', (t, el) => { t.sh[k] = +el.value; t.sh.on = true; });
imTB('#im-t-sh-c', 'input', (t, el) => { t.sh.color = el.value; t.sh.on = true; });
imTB('#im-t-gl-on', 'change', (t, el) => { t.gl.on = el.checked; });
imTB('#im-t-gl-s', 'input', (t, el) => { t.gl.size = +el.value; t.gl.on = true; });
imTB('#im-t-gl-k', 'input', (t, el) => { t.gl.str = +el.value; t.gl.on = true; });
imTB('#im-t-gl-c', 'input', (t, el) => { t.gl.color = el.value; t.gl.on = true; });
$('#im-t-align').onclick = e => { const b = e.target.closest('button'); if (b) imTextEdit(t => { t.align = b.dataset.a; }); };
$('#im-t-ol-pos').onclick = e => { const b = e.target.closest('button'); if (b) imTextEdit(t => { t.ol.pos = b.dataset.p; t.ol.on = true; }); };
['#im-t-text', '#im-t-size', '#im-t-color', '#im-t-lh'].forEach(q => $(q).addEventListener('change', () => { imTxPushed = null; imPanel(); }));

/* ---------------------------------------------------------------- properties: shape */
IM.shapeDef = { kind: 'rect', w: 100, h: 100, fill: '#ff4d6d', fillOn: true, r: 0, st: { on: false, w: 8, color: '#ffffff' } };
function imPaintShape(L) {
  const g = L.sh;
  $('#im-s-kind').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.k === g.kind));
  $('#im-s-fill').value = g.fill; $('#im-s-fillon').checked = g.fillOn; $('#im-s-r').value = g.r; $('#im-s-r-v').textContent = g.r + 'px';
  $('#im-s-st-on').checked = g.st.on; $('#im-s-st-w').value = g.st.w; $('#im-s-st-w-v').textContent = g.st.w + 'px'; $('#im-s-st-c').value = g.st.color;
}
function imShapeEdit(fn) {
  const L = imLayer(); if (!L || L.type !== 'shape') return;
  if (imTxPushed !== L.id + ':' + IM.undo.length) { imPush(); imTxPushed = L.id + ':' + IM.undo.length; }
  fn(L.sh); IM.shapeDef = { ...JSON.parse(JSON.stringify(L.sh)) }; imRefresh(L); imChanged(false); imPaintShape(L);
}
const imSB = (id, ev, fn) => $(id).addEventListener(ev, e => imShapeEdit(g => fn(g, e.target)));
imSB('#im-s-fill', 'input', (g, el) => { g.fill = el.value; g.fillOn = true; });
imSB('#im-s-fillon', 'change', (g, el) => { g.fillOn = el.checked; });
imSB('#im-s-r', 'input', (g, el) => { g.r = +el.value; });
imSB('#im-s-st-on', 'change', (g, el) => { g.st.on = el.checked; });
imSB('#im-s-st-w', 'input', (g, el) => { g.st.w = +el.value; g.st.on = true; });
imSB('#im-s-st-c', 'input', (g, el) => { g.st.color = el.value; g.st.on = true; });
$('#im-s-kind').onclick = e => { const b = e.target.closest('button'); if (b) imShapeEdit(g => { g.kind = b.dataset.k; }); };

/* ---------------------------------------------------------------- properties: transform (numbers) */
function imPaintTf() {
  const L = imLayer(), dis = !L;
  for (const id of ['x', 'y', 'sx', 'sy', 'rot', 'kx', 'ky']) $('#im-f-' + id).disabled = dis;
  if (!L) return;
  const vals = { x: Math.round(L.x), y: Math.round(L.y), sx: Math.round(L.sx * 1000) / 10, sy: Math.round(L.sy * 1000) / 10, rot: Math.round(L.rot * 10) / 10,
    kx: Math.round(deg(Math.atan(L.kx)) * 10) / 10, ky: Math.round(deg(Math.atan(L.ky)) * 10) / 10 };
  for (const k in vals) { const el = $('#im-f-' + k); if (document.activeElement !== el) el.value = vals[k]; }
  $('#im-tf-tag').classList.toggle('hidden', !(L.rot || L.kx || L.ky || Math.abs(L.sx) !== 1 || Math.abs(L.sy) !== 1));
}
for (const k of ['x', 'y', 'sx', 'sy', 'rot', 'kx', 'ky']) {
  $('#im-f-' + k).addEventListener('focus', () => imPush());
  $('#im-f-' + k).addEventListener('input', e => {
    const L = imLayer(); if (!L || e.target.value === '' || isNaN(+e.target.value)) return; const v = +e.target.value;
    if (k === 'x' || k === 'y') L[k] = v;
    else if (k === 'rot') L.rot = v;
    else if (k === 'kx' || k === 'ky') L[k] = Math.tan(rad(clamp(v, -80, 80)));
    else { const nv = v / 100 || 0.01; if ($('#im-f-lock').checked) { const o = k === 'sx' ? 'sy' : 'sx', r = L[o] / L[k]; L[o] = nv * r; } L[k] = nv; }
    imChanged(false); imPaintTf();
  });
}
$('#im-f-fh').onclick = () => { const L = imLayer(); if (!L) return; imPush(); L.sx = -L.sx; imChanged(); };
$('#im-f-fv').onclick = () => { const L = imLayer(); if (!L) return; imPush(); L.sy = -L.sy; imChanged(); };
$('#im-f-r90').onclick = () => { const L = imLayer(); if (!L) return; imPush(); L.rot = ((L.rot + 90 + 180) % 360) - 180; imChanged(); };
$('#im-f-reset').onclick = () => { const L = imLayer(); if (!L) return; imPush(); Object.assign(L, { sx: 1, sy: 1, rot: 0, kx: 0, ky: 0 }); imChanged(); };

/* ---------------------------------------------------------------- properties: effects */
function imPaintFx() {
  const f = IM.fx;
  $('#im-fx-kind').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.k === f.kind));
  $('#im-fx-hsb').classList.toggle('hidden', f.kind !== 'hsb'); $('#im-fx-amt-row').classList.toggle('hidden', f.kind === 'hsb' || f.kind === 'recolor');
  $('#im-fx-rc').classList.toggle('hidden', f.kind !== 'recolor'); $('#im-fx-rcol').value = f.rc || '#3fbf4a';
  for (const [k, u] of [['ra', '%'], ['rs', '%'], ['rl', '']]) { const v = f[k] == null ? (k === 'rl' ? 0 : 100) : f[k]; $('#im-fx-' + k).value = v; $(`#im-fx-${k}-v`).textContent = v + u; }
  $('#im-fx-amt').value = f.amt; $('#im-fx-amt-v').textContent = f.amt;
  for (const k of ['h', 's', 'v']) { $('#im-fx-' + k).value = f[k]; $(`#im-fx-${k}-v`).textContent = f[k] + (k === 'h' ? '°' : ''); }
  $('#im-fx-cancel').disabled = !IM.prev;
  if (!IM.prev) $('#im-fx-note').textContent = IM.sel ? 'works inside the selection' : 'no selection: the whole layer';
}
$('#im-fx-kind').onclick = e => { const b = e.target.closest('button'); if (!b) return; IM.fx.kind = b.dataset.k; IM.prev = null; imPaintFx(); if (b.dataset.k !== 'hsb' && !(b.dataset.k === 'recolor' && !IM.sel)) imFxPreview(); imChanged(false); };
$('#im-fx-amt').addEventListener('input', e => { IM.fx.amt = +e.target.value; imPaintFx(); imFxPreview(); });
for (const k of ['h', 's', 'v']) $('#im-fx-' + k).addEventListener('input', e => { IM.fx[k] = +e.target.value; imPaintFx(); imFxPreview(); });
$('#im-fx-green').onclick = () => { Object.assign(IM.fx, { kind: 'hsb', h: 95, s: 30, v: 0 }); imPaintFx(); imFxPreview(); };
$('#im-fx-bw').onclick = () => { Object.assign(IM.fx, { kind: 'hsb', h: 0, s: -100, v: 0 }); imPaintFx(); imFxPreview(); };
$('#im-fx-apply').onclick = imFxApply; $('#im-fx-cancel').onclick = imFxCancel;
$('#im-selref').onclick = e => { const b = e.target.closest('button'); if (!b) return; imSelRefine(b.dataset.op, b.dataset.op === 'feather' ? 4 : b.dataset.op === 'smooth' ? 3 : 2); };
$('#im-fx-rcol').addEventListener('input', e => { IM.fx.rc = e.target.value; imFxPreview(); });
$('#im-fx-rpre').onclick = e => { const b = e.target.closest('button'); if (!b) return; IM.fx.rc = b.dataset.c; imPaintFx(); imFxPreview(); };
for (const k of ['ra', 'rs', 'rl']) $('#im-fx-' + k).addEventListener('input', e => { IM.fx[k] = +e.target.value; imPaintFx(); imFxPreview(); });
$('#im-bar-black').onclick = () => imCensor('bar'); $('#im-bar-pix').onclick = () => imCensor('pix');
$('#im-selall').onclick = imSelAll; $('#im-invert').onclick = imInvert; $('#im-desel').onclick = imDeselect; $('#im-copysel').onclick = () => imCopySel(); $('#im-cutsel').onclick = () => imCopySel(true);
$('#im-ol-px').addEventListener('input', e => { $('#im-ol-px-v').textContent = e.target.value + 'px'; $('#im-ol-on').checked = true; });

/* ---------------------------------------------------------------- top bar: new / open / zoom / export / send */
let imNdBg = 'transparent';
$('#im-new').onclick = $('#im-empty-new').onclick = () => { $('#im-newdlg').classList.remove('hidden'); $('#im-nd-w').focus(); };
$('#im-nd-pre').onclick = e => { const b = e.target.closest('button'); if (b) { $('#im-nd-w').value = b.dataset.w; $('#im-nd-h').value = b.dataset.h; } };
$('#im-nd-bg').onclick = e => { const b = e.target.closest('button'); if (!b) return; imNdBg = b.dataset.b; $('#im-nd-bg').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); };
$('#im-nd-cancel').onclick = () => $('#im-newdlg').classList.add('hidden');
$('#im-nd-ok').onclick = () => { $('#im-newdlg').classList.add('hidden'); imNewDoc(clamp(+$('#im-nd-w').value || 1920, 16, 8000), clamp(+$('#im-nd-h').value || 1080, 16, 8000), imNdBg); };
$('#im-open').onclick = $('#im-empty-open').onclick = () => $('#im-file').click();
$('#im-file').onchange = e => { imLoadFiles(e.target.files); e.target.value = ''; };
$('#im-undo').onclick = imUndo; $('#im-redo').onclick = imRedo;
$('#im-zin').onclick = () => imZoomAt(1.25); $('#im-zout').onclick = () => imZoomAt(0.8); $('#im-fit').onclick = () => imFit();
async function imExport() {
  if (!IM.doc) return; imEndText();
  const blob = await new Promise(r => imFlatten().toBlob(r, 'image/png'));
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'image-edit.png'; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000); imMsg(`Exported image-edit.png (${IM.doc.w}×${IM.doc.h}).`);
}
$('#im-export').onclick = imExport;
let imSent = 0;
$('#im-send').onclick = async () => {
  if (!IM.doc) return; imEndText();
  const blob = await new Promise(r => imFlatten().toBlob(r, 'image/png'));
  const name = `image-edit-${++imSent}.png`, file = new File([blob], name, { type: 'image/png' });
  const e = addToBin(file); refreshClipUI();
  imMsg(`Sent "${name}" to the Beat Sync clip bin. Use it as a clip in Clips, or as a picture layer in Polish.`, false);
  return e;
};
/* ---------------------------------------------------------------- Magic Wand, Brush, Eraser, Eyedropper */
IM.qsel = { size: 50, tol: 45 };
IM.sep = { size: 14 };
document.addEventListener('input', e => { if (e.target.id === 'im-o-sep') IM.sep.size = +e.target.value; });
/* Separate Layer brush: the line (in document px) goes to app.py with the picture under it; the shape that comes back becomes a layer
   exactly where it was. Unless Alt was held, the shape is also painted out of the picture below, so moving it leaves no copy behind. */
async function imSeparate(pts, keepBelow) {
  let L = imLayer(); if (!L || L.type !== 'image' || L.ph) L = [...IM.layers].reverse().find(z => z.type === 'image' && z.visible && !z.ph) || null;
  if (!L) return imMsg('Open a picture first: the Separate brush works on an image layer.');
  const Mi = imMatrix(L).inverse(), hw = L.cv.width / 2, hh = L.cv.height / 2, lp = pts.map(q => { const d = Mi.transformPoint(new DOMPoint(q.x, q.y)); return [Math.round(d.x + hw), Math.round(d.y + hh)]; });
  imBusy('Snapping the shape onto its own layer\u2026');
  try {
    const blob = await new Promise(r => L.cv.toBlob(r, 'image/png')), fd = new FormData(); fd.append('file', blob, 'layer.png'); fd.append('pts', JSON.stringify(lp)); fd.append('r', String(Math.max(2, IM.sep.size / 2 / imLayerScale(L))));
    const r = await fetch('/api/img/separate', { method: 'POST', body: fd }), j = await r.json(); if (!r.ok) throw new Error(j.error || 'failed');
    const cut = await imLoadCv(j.png); imPush();
    if (!keepBelow) {                                  // paint it out of the picture below (the same fill as "Remove selection")
      const m = imCanvas(L.cv.width, L.cv.height); m.getContext('2d').drawImage(cut, j.x, j.y);
      const f2 = new FormData(); f2.append('file', blob, 'layer.png'); f2.append('mask', await new Promise(r2 => m.toBlob(r2, 'image/png')), 'mask.png');
      try { const r2 = await fetch('/api/img/inpaint', { method: 'POST', body: f2 }), j2 = await r2.json(); if (r2.ok) L.cv = await imLoadCv(j2.png); } catch (e2) { /* the layer below simply keeps its copy */ }
    }
    const c = imMatrix(L).transformPoint(new DOMPoint(j.x + j.w / 2 - hw, j.y + j.h / 2 - hh)), n = IM.layers.filter(z => /^Piece /.test(z.name)).length + 1;
    const N = imNewLayer('image', { name: 'Piece ' + n, cv: cut, x: c.x, y: c.y, sx: L.sx, sy: L.sy, rot: L.rot, kx: L.kx, ky: L.ky });
    IM.layers.splice(IM.layers.indexOf(L) + 1, 0, N); IM.act = L.id; imChanged();
    imMsg(`Piece ${n} is on its own layer (${j.w}\u00d7${j.h} px)${keepBelow ? '' : ' and painted out of the picture below'}. Keep drawing for the next shape; V to move pieces.`);
  } catch (e) { imMsg(`Couldn't separate that: ${e.message}`); }
  finally { imBusy(null); }
}
/* ---- Selection Brush (quick selection): the painted pixels are seeds. Their colours make a small palette; the selection grows out
   from the stroke into neighbours that are in that palette, stops at strong edges, and never runs further than a few brush widths. ---- */
function imQSelGrow(d) {
  const W = IM.doc.w, H = IM.doc.h, px = d.img, seeds = d.seeds, tol = IM.qsel.tol;
  const lut = new Uint8Array(4096), cnt = new Uint32Array(4096); let ns = 0;
  for (let i = 0; i < seeds.length; i++) if (seeds[i]) { const j = i * 4; cnt[(px[j] >> 4) << 8 | (px[j + 1] >> 4) << 4 | (px[j + 2] >> 4)]++; ns++; }
  if (!ns) return null;
  const rad = tol < 25 ? 1 : tol < 60 ? 2 : 3, minc = Math.max(1, ns * 0.002);
  for (let b = 0; b < 4096; b++) if (cnt[b] >= minc) { const r = b >> 8, g = (b >> 4) & 15, bl = b & 15;
    for (let dr = -rad; dr <= rad; dr++) for (let dg = -rad; dg <= rad; dg++) for (let db = -rad; db <= rad; db++) { const R = r + dr, G = g + dg, B = bl + db; if (R >= 0 && R < 16 && G >= 0 && G < 16 && B >= 0 && B < 16) lut[R << 8 | G << 4 | B] = 1; } }
  const edge = 18 + tol * 0.9, maxd = Math.max(24, Math.round(d.r * 5)), out = new Uint8Array(W * H), dist = new Uint16Array(W * H); let q = [], q2 = [];
  for (let i = 0; i < seeds.length; i++) if (seeds[i]) { out[i] = 1; q.push(i); }
  while (q.length) { q2 = [];
    for (const i of q) { const x = i % W, y = (i / W) | 0, j = i * 4, dd = dist[i] + 1; if (dd > maxd) continue;
      for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) { if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue; const n = ny * W + nx; if (out[n]) continue; const k = n * 4;
        if (px[k + 3] < 8) continue;
        if (!lut[(px[k] >> 4) << 8 | (px[k + 1] >> 4) << 4 | (px[k + 2] >> 4)]) continue;
        if (Math.abs(px[k] - px[j]) + Math.abs(px[k + 1] - px[j + 1]) + Math.abs(px[k + 2] - px[j + 2]) > edge) continue;      // a hard edge: stop here
        out[n] = 1; dist[n] = dd; q2.push(n); } }
    q = q2; }
  return out;
}
function imQSelCommit(d) {
  const W = IM.doc.w, H = IM.doc.h, g = imQSelGrow(d); if (!g) return;
  const id = new ImageData(W, H), o = id.data; let n = 0; for (let i = 0; i < g.length; i++) if (g[i]) { const j = i * 4; o[j] = o[j + 1] = o[j + 2] = o[j + 3] = 255; n++; }
  const pic = imCanvas(W, H); pic.getContext('2d').putImageData(id, 0, 0);
  const sm = imCanvas(W, H), sc = sm.getContext('2d'); sc.filter = 'blur(1.2px)'; sc.drawImage(pic, 0, 0); sc.filter = 'none';        // close pin-holes, soften the stair-steps
  const base = d.base, m = base ? imClone(base) : imSelMask(), c = m.getContext('2d');
  c.globalCompositeOperation = d.sub ? 'destination-out' : 'source-over'; c.drawImage(sm, 0, 0); c.drawImage(sm, 0, 0);
  imSelSet(m, null);
}
/* Refine the selection's edge (works on any selection): grow / shrink / smooth / feather */
function imSelRefine(op, px) {
  if (!IM.sel) { imMsg('Make a selection first (Selection Brush, Wand, Lasso, Select Subject).'); return; }
  const W = IM.doc.w, H = IM.doc.h, m = imCanvas(W, H), c = m.getContext('2d');
  c.filter = `blur(${Math.max(0.5, px)}px)`; c.drawImage(IM.sel.mask, 0, 0); c.filter = 'none';
  if (op !== 'feather') { const id = c.getImageData(0, 0, W, H), d = id.data, th = op === 'grow' ? 26 : op === 'shrink' ? 229 : 128;
    for (let i = 3; i < d.length; i += 4) { const v = d[i] >= th ? 255 : 0; d[i] = v; d[i - 1] = d[i - 2] = d[i - 3] = 255; } c.putImageData(id, 0, 0);
    const s2 = imCanvas(W, H), s2c = s2.getContext('2d'); s2c.filter = 'blur(0.7px)'; s2c.drawImage(m, 0, 0); imSelSet(s2, null); }
  else imSelSet(m, null);
  imMsg(op === 'grow' ? `Selection grown by ${px}px.` : op === 'shrink' ? `Selection shrunk by ${px}px.` : op === 'smooth' ? 'Selection edge smoothed.' : `Selection feathered by ${px}px: effects and copies fade out at the edge.`);
}
IM.color = '#ffffff'; IM.brush = { size: 40, op: 100 }; IM.eraser = { size: 60, op: 100 }; IM.wand = { tol: 32, contig: true, all: true };
function imPaintOpts2() {
  const t = IM.tool, el = $('#im-opts'), sw = `<span class="im-sw" style="background:${IM.color}"></span>`;
  const rng = (id, lab, v, min, max, unit) => `<span class="im-o">${lab} <input type="range" data-o="${id}" min="${min}" max="${max}" step="1" value="${v}"><b data-ov="${id}">${v}${unit}</b></span>`;
  el.innerHTML = t === 'qsel' ? '<b>Selection Brush</b> ' + rng('qsize', 'Size', IM.qsel.size, 4, 300, 'px') + rng('qtol', 'Edge snap', IM.qsel.tol, 1, 100, '') + '<span class="sub">paint over the thing you want &middot; it grows to the edges &middot; Alt = take away &middot; [ ] = size &middot; then Refine below</span>'
    : t === 'brush' ? `<b>Brush</b> <label class="im-o">Colour <input type="color" data-o="color" value="${IM.color}"></label>` + rng('bsize', 'Size', IM.brush.size, 1, 400, 'px') + rng('bop', 'Opacity', IM.brush.op, 1, 100, '%') + '<span class="sub">paints on the selected image layer (a text / shape layer gets a new Paint layer) &middot; [ ] = size</span>'
    : t === 'eraser' ? '<b>Eraser</b> ' + rng('esize', 'Size', IM.eraser.size, 1, 400, 'px') + rng('eop', 'Strength', IM.eraser.op, 1, 100, '%') + '<span class="sub">rubs the selected layer away &middot; [ ] = size</span>'
    : t === 'wand' ? '<b>Magic Wand</b> ' + rng('tol', 'Tolerance', IM.wand.tol, 0, 255, '') + `<label class="chk"><input type="checkbox" data-o="contig"${IM.wand.contig ? ' checked' : ''}> Contiguous</label><label class="chk"><input type="checkbox" data-o="all"${IM.wand.all ? ' checked' : ''}> Sample all layers</label><span class="sub">click a colour &middot; Shift = add &middot; Alt = subtract</span>`
    : `<b>Eyedropper</b> ${sw} <span class="im-hex">${IM.color.toUpperCase()}</span><span class="sub">click or drag over the picture &middot; the colour goes to the Brush, and to the selected text / shape with <button class="link" id="im-pick-use">Use on this layer</button></span>`;
}
$('#im-opts').addEventListener('input', e => { const k = e.target.dataset.o; if (!k) return; const v = e.target.type === 'checkbox' ? e.target.checked : e.target.type === 'color' ? e.target.value : +e.target.value;
  if (k === 'qsize') IM.qsel.size = v; else if (k === 'qtol') IM.qsel.tol = v; else
  if (k === 'color') IM.color = v; else if (k === 'bsize') IM.brush.size = v; else if (k === 'bop') IM.brush.op = v; else if (k === 'esize') IM.eraser.size = v; else if (k === 'eop') IM.eraser.op = v; else IM.wand[k] = v;
  const lb = $('#im-opts').querySelector(`[data-ov="${k}"]`); if (lb) lb.textContent = v + (k === 'tol' || k === 'qtol' ? '' : k.endsWith('op') ? '%' : 'px'); });
$('#im-opts').addEventListener('click', e => { if (e.target.id !== 'im-pick-use') return; const L = imLayer(); if (!L) return;
  if (L.type === 'text') imTextEdit(t => { t.color = IM.color; }); else if (L.type === 'shape') { imPush(); L.sh.fill = IM.color; imRefresh(L); imChanged(); } else imMsg('Select a text or shape layer to give it this colour. For a picture, paint with the Brush.'); });
function imPick(p) {
  const x = Math.floor(p.x), y = Math.floor(p.y); if (x < 0 || y < 0 || x >= IM.doc.w || y >= IM.doc.h) return;
  if (!IM.pickC) IM.pickC = imFlatten();
  const d = IM.pickC.getContext('2d', { willReadFrequently: true }).getImageData(x, y, 1, 1).data; if (d[3] < 8) { imMsg('Nothing there to pick up (transparent).'); return; }
  IM.color = '#' + [d[0], d[1], d[2]].map(v => v.toString(16).padStart(2, '0')).join(''); imPaintOpts(); imMsg(`Picked ${IM.color.toUpperCase()}. It is now the Brush colour.`);
}
function imWand(p, mode) {
  const W = IM.doc.w, H = IM.doc.h, x0 = Math.floor(p.x), y0 = Math.floor(p.y); if (x0 < 0 || y0 < 0 || x0 >= W || y0 >= H) return;
  let src;
  if (IM.wand.all) src = imFlatten(); else { const L = imLayer(); if (!L) return; src = imCanvas(W, H); const c = src.getContext('2d'); c.setTransform(imMatrix(L)); c.drawImage(L.cv, -L.cv.width / 2, -L.cv.height / 2); }
  const d = src.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data, tol = IM.wand.tol, i0 = (y0 * W + x0) * 4, r0 = d[i0], g0 = d[i0 + 1], b0 = d[i0 + 2], a0 = d[i0 + 3];
  const ok = i => Math.abs(d[i] - r0) <= tol && Math.abs(d[i + 1] - g0) <= tol && Math.abs(d[i + 2] - b0) <= tol && Math.abs(d[i + 3] - a0) <= tol;
  const out = new ImageData(W, H), o = out.data; let n = 0;
  if (!IM.wand.contig) { for (let i = 0; i < d.length; i += 4) if (ok(i)) { o[i] = o[i + 1] = o[i + 2] = o[i + 3] = 255; n++; } }
  else { const seen = new Uint8Array(W * H), st = [y0 * W + x0]; seen[y0 * W + x0] = 1;      // scanline flood fill
    while (st.length) { const q = st.pop(), y = (q / W) | 0; let xl = q % W, xr = xl;
      while (xl > 0 && !seen[y * W + xl - 1] && ok((y * W + xl - 1) * 4)) { xl--; seen[y * W + xl] = 1; }
      while (xr < W - 1 && !seen[y * W + xr + 1] && ok((y * W + xr + 1) * 4)) { xr++; seen[y * W + xr] = 1; }
      for (let x = xl; x <= xr; x++) { const i = (y * W + x) * 4; o[i] = o[i + 1] = o[i + 2] = o[i + 3] = 255; n++;
        for (const yy of [y - 1, y + 1]) { if (yy < 0 || yy >= H) continue; const j = yy * W + x; if (!seen[j] && ok(j * 4)) { seen[j] = 1; st.push(j); } } } } }
  const pic = imCanvas(W, H); pic.getContext('2d').putImageData(out, 0, 0);
  const keep = mode !== 'replace' && IM.sel, m = keep ? imClone(IM.sel.mask) : imSelMask(), c = m.getContext('2d');
  c.globalCompositeOperation = mode === 'sub' ? 'destination-out' : 'source-over'; c.drawImage(pic, 0, 0);
  imSelSet(m, null); imMsg(`Magic Wand: ${n.toLocaleString()} px ${mode === 'sub' ? 'taken out of' : mode === 'add' ? 'added to' : 'in'} the selection. Delete erases it, Ctrl+J copies it to a new layer, Ctrl+Shift+I inverts.`);
}
function imStrokeSeg(d, p) {
  const L = d.L, inv = d.inv, a = inv.transformPoint(new DOMPoint(d.last.x, d.last.y)), b = inv.transformPoint(new DOMPoint(p.x, p.y)), c = L.cv.getContext('2d'), w = L.cv.width / 2, h = L.cv.height / 2;
  c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.lineCap = 'round'; c.lineJoin = 'round'; c.lineWidth = Math.max(0.5, d.size / d.k);
  c.globalCompositeOperation = d.erase ? 'destination-out' : 'source-over'; c.strokeStyle = d.erase ? '#000' : IM.color; c.globalAlpha = d.op;
  if (IM.sel && d.clipSel) { c.beginPath(); for (const poly of d.clipSel) { poly.forEach((q, i) => { const t = inv.transformPoint(new DOMPoint(q.x, q.y)); c[i ? 'lineTo' : 'moveTo'](t.x + w, t.y + h); }); c.closePath(); } c.clip(); }
  c.beginPath(); c.moveTo(a.x + w, a.y + h); c.lineTo(b.x + w + 0.01, b.y + h + 0.01); c.stroke(); c.restore();
  d.last = p; IM.dirty = true;
}
imView.addEventListener('pointerdown', e => {
  const t = IM.tool; if (!IM.doc || e.button !== 0 || IM.space || !['brush', 'eraser', 'wand', 'pick', 'qsel'].includes(t)) return;
  e.stopImmediatePropagation(); e.preventDefault(); if (IM.editing) imEndText();
  const p = imToDoc(e.clientX, e.clientY);
  if (t === 'qsel') {
    imView.setPointerCapture(e.pointerId); const W = IM.doc.w, H = IM.doc.h, sub = e.altKey;
    IM.pdrag = { kind: 'qsel', sub, r: IM.qsel.size / 2, seeds: new Uint8Array(W * H), img: imFlatten().getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data,
      base: (sub || e.shiftKey || IM.sel) && IM.sel ? IM.sel.mask : null, last: p, tm: 0 };
    imQSelStamp(IM.pdrag, p, p); imQSelCommit(IM.pdrag); return;
  }
  if (t === 'wand') { imWand(p, e.shiftKey ? 'add' : e.altKey ? 'sub' : 'replace'); return; }
  imView.setPointerCapture(e.pointerId);
  if (t === 'pick') { IM.pickC = null; imPick(p); IM.pdrag = { kind: 'pick' }; return; }
  let L = imLayer();
  if (t === 'eraser' && !L) { imMsg('Select a layer to erase from.'); return; }
  imPush();
  if (t === 'brush' && (!L || L.type !== 'image')) L = imAdd(imNewLayer('image', { cv: imCanvas(IM.doc.w, IM.doc.h), name: 'Paint' }));
  else { if (L.type !== 'image') imPixelLayer(L); L.cv = imClone(L.cv); }
  const M = imMatrix(L), o = t === 'brush' ? IM.brush : IM.eraser;
  IM.pdrag = { kind: 'stroke', L, inv: M.inverse(), k: Math.max(0.01, Math.sqrt(Math.abs(M.a * M.d - M.b * M.c))), size: o.size, op: o.op / 100, erase: t === 'eraser', last: p, clipSel: IM.sel && IM.sel.paths };
  imStrokeSeg(IM.pdrag, p);
}, true);
function imQSelStamp(d, a, b) {          // mark the brush footprint along a..b as seeds
  const W = IM.doc.w, H = IM.doc.h, r = Math.max(1, d.r), n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / Math.max(1, r / 2)));
  for (let k = 0; k <= n; k++) { const cx = a.x + (b.x - a.x) * k / n, cy = a.y + (b.y - a.y) * k / n;
    for (let y = Math.max(0, Math.floor(cy - r)); y <= Math.min(H - 1, Math.ceil(cy + r)); y++) for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(W - 1, Math.ceil(cx + r)); x++)
      if ((x - cx) * (x - cx) + (y - cy) * (y - cy) <= r * r) d.seeds[y * W + x] = 1; }
}
imView.addEventListener('pointermove', e => { const d = IM.pdrag; if (!d) return; e.stopImmediatePropagation(); const p = imToDoc(e.clientX, e.clientY); IM.mouse = p;
  if (d.kind === 'qsel') { imQSelStamp(d, d.last, p); d.last = p; const now = performance.now(); if (now - d.tm > 140) { d.tm = now; imQSelCommit(d); } return; }
  if (d.kind === 'pick') imPick(p); else if (Math.hypot(p.x - d.last.x, p.y - d.last.y) * IM.view.z >= 1) imStrokeSeg(d, p); }, true);
imView.addEventListener('pointerup', e => { const d = IM.pdrag; if (!d) return; e.stopImmediatePropagation(); IM.pdrag = null; IM.pickC = null; if (d.kind === 'stroke') imChanged();
  if (d.kind === 'qsel') { imQSelCommit(d); imMsg(IM.sel ? `Selection Brush: ${IM.sel.area.toLocaleString()} px selected. Paint more to add, Alt + paint to take away. Ctrl+J copies it to a new layer.` : 'Nothing selected.'); } }, true);
window.addEventListener('keydown', e => { if (!imActive() || !['brush', 'eraser', 'qsel'].includes(IM.tool) || (e.key !== '[' && e.key !== ']')) return; const ae = document.activeElement; if (ae && /^(TEXTAREA|INPUT|SELECT)$/.test(ae.tagName) && ae.type !== 'range') return;
  const o = IM.tool === 'brush' ? IM.brush : IM.tool === 'qsel' ? IM.qsel : IM.eraser; o.size = clamp(Math.round(o.size * (e.key === ']' ? 1.2 : 1 / 1.2)) + (e.key === ']' ? 1 : -1), 1, 400); imPaintOpts(); });
$('#im-clip').addEventListener('change', e => { const L = imLayer(); if (!L) return; imPush(); L.clip = e.target.checked; imChanged(); imMsg(L.clip ? 'Clipping mask on: this layer only shows where the layer below has pixels.' : 'Clipping mask off.'); });
/* ---- Background-removal self-test result (app.py ai_boot): a feature that cannot work on this PC is taken out of the page, without a word ---- */
const CUTOK = { tested: false, usable: true, cpu: false, rembg: true };
async function aiPoll(n) {
  try { const j = await (await fetch('/api/ai/status')).json(); Object.assign(CUTOK, j);
    document.body.classList.toggle('no-ai', j.tested && !j.usable); document.body.classList.toggle('no-rembg', j.tested && j.rembg === false);
    document.body.classList.toggle('ai-cpu', !!(j.tested && j.usable && j.cpu));
    if (!j.tested && (n || 0) < 150) setTimeout(() => aiPoll((n || 0) + 1), 2000);
  } catch (e) { if ((n || 0) < 20) setTimeout(() => aiPoll((n || 0) + 1), 3000); }
}
aiPoll(0);
