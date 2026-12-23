/* =====================================================================================
   WINDOW TRANSITIONS & SHAPE WIPES: your own picture as the transition.
   Window: a picture with a see-through hole (its own transparency, a box / circle you draw, a magic-wand area, or after Kiru
   removed its background) arrives over the old shot, the next shot shows through the hole, the camera flies through it.
   Shape wipe: the next shot grows inside a silhouette (heart, circle, star... or any picture's shape), with an optional outline.
   ===================================================================================== */
var WINIMG = {};
function winEntry(id) { return (S.wins || []).find(w => w.id === id) || null; }
function winImgs(e) { if (!e) return null; let c = WINIMG[e.id]; if (!c) { c = WINIMG[e.id] = { L: new Image(), M: new Image() }; c.L.src = e.layer; c.M.src = e.mask; }
  if (!(c.L.complete && c.M.complete && c.L.naturalWidth)) return null;
  if (!c.MA) {                                  // the mask's brightness as alpha (= the render, which uses it as a grey matte)
    const w = c.L.naturalWidth, h = c.L.naturalHeight, m = imCanvas(w, h), x = m.getContext('2d'); x.drawImage(c.M, 0, 0, w, h);
    const d = x.getImageData(0, 0, w, h); for (let i = 0; i < d.data.length; i += 4) { d.data[i + 3] = d.data[i]; d.data[i] = d.data[i + 1] = d.data[i + 2] = 255; } x.putImageData(d, 0, 0); c.MA = m; }
  return c; }
const WIN0 = () => ({ id: null, st: 'rise', sz: 0.7, tilt: 0, spin: 180, ox: 0.5, oy: 0.5 });
const winSpec = sp => { const s0 = Object.assign(WIN0(), sp || {}), e = winEntry(s0.id); return e ? Object.assign(s0, { mode: e.mode, bb: e.bb, _e: e }) : null; };
function winPlan(sp) { const w = winSpec(sp); if (!w) return null; return { layer: w._e.layer, mask: w._e.mask, mode: w.mode, bb: w.bb, st: w.st, sz: w.sz, tilt: w.tilt, spin: w.spin, ox: w.ox, oy: w.oy }; }
const winOver = q => { const k = 1.70158 * 1.3, u = q - 1; return 1 + (k + 1) * u * u * u + k * u * u; };
function winXf(w, u, W, H, pw, ph) {           // = app.py win_xf
  const s0 = w.sz * Math.min(W / pw, H / ph), [hx, hy, hw, hh] = w.bb, ox = (hx - 0.5) * pw, oy = (hy - 0.5) * ph, R = d => d * Math.PI / 180;
  if (w.mode === 'shape') { const e = feelCurve('snappy', 'io', 50, Math.min(1, u)), cover = 1.5 * Math.max(W / Math.max(1, hw * pw), H / Math.max(1, hh * ph)), s = 0.001 * (1 - e) + cover * e;
    const cx = w.ox * W + (W / 2 - w.ox * W) * e, cy = w.oy * H + (H / 2 - w.oy * H) * e, r = w.tilt + w.spin * (1 - e), a = R(r);
    return [cx - (ox * Math.cos(a) - oy * Math.sin(a)) * s, cy - (ox * Math.sin(a) + oy * Math.cos(a)) * s, s, r]; }
  const A = 0.38, ua = Math.min(1, u / A), e = w.st === 'none' ? 1 : winOver(ua);
  let cx = W / 2, cy = H / 2, s = s0, r = w.tilt;
  if (w.st === 'rise') cy = H / 2 + (H / 2 + ph * s0 / 2) * (1 - e); else if (w.st === 'drop') cy = H / 2 - (H / 2 + ph * s0 / 2) * (1 - e);
  else if (w.st === 'left') cx = W / 2 - (W / 2 + pw * s0 / 2) * (1 - e); else if (w.st === 'right') cx = W / 2 + (W / 2 + pw * s0 / 2) * (1 - e);
  else if (w.st === 'pop') s = Math.max(0.001, s0 * e); else if (w.st === 'spin') { s = Math.max(0.001, s0 * e); r = w.tilt + 360 * (1 - Math.min(1, e)); }
  const uz = Math.max(0, (u - A) / (1 - A)); if (uz <= 0) return [cx, cy, s, r];
  const z = feelCurve('smooth', 'in', 50, uz), s1 = s0 * 1.35 * Math.max(W / Math.max(1, hw * pw * s0), H / Math.max(1, hh * ph * s0));
  s = s0 * Math.pow(s1 / s0, z); r = w.tilt * (1 - z); const a = R(r), a0 = R(w.tilt);
  const hx0 = W / 2 + (ox * Math.cos(a0) - oy * Math.sin(a0)) * s0, hy0 = H / 2 + (ox * Math.sin(a0) + oy * Math.cos(a0)) * s0, hxs = hx0 + (W / 2 - hx0) * z, hys = hy0 + (H / 2 - hy0) * z;
  return [hxs - (ox * Math.cos(a) - oy * Math.sin(a)) * s, hys - (ox * Math.sin(a) + oy * Math.cos(a)) * s, s, r];
}
function winComposite(x, w, j, T, A, B, W, H, OW, OH) {
  x.drawImage(A, 0, 0, W, H); const im = w && winImgs(w._e);
  if (!im || j >= T - 1) { if (j >= T - 1 || !im) { if (j >= T / 2 || j >= T - 1) x.drawImage(B, 0, 0, W, H); } return; }
  const pw = im.L.naturalWidth, ph = im.L.naturalHeight, k = W / OW, u = (j + 0.5) / T, Ks = (w.mode === 'window' && u <= 0.38) ? 1 : 16;     // = win_blur_n
  const XF = q => winXf(w, Ks > 1 ? clamp(u + 0.7 * (q / (Ks - 1) - 0.5) / T, 0, 1) : u, OW, OH, pw, ph);
  const place = (c, [cx, cy, s, r]) => { c.setTransform(k, 0, 0, k, 0, 0); c.translate(cx, cy); c.rotate(r * Math.PI / 180); c.scale(s, s); };
  const g = trxScratch('w', W, H); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, W, H);
  for (let q = 0; q < Ks; q++) { g.globalAlpha = 1 / Ks; g.globalCompositeOperation = 'lighter'; place(g, XF(q)); g.drawImage(im.MA, -pw / 2, -ph / 2, pw, ph); g.setTransform(1, 0, 0, 1, 0, 0); }
  g.globalAlpha = 1; g.globalCompositeOperation = 'source-in'; g.drawImage(B, 0, 0, W, H); g.globalCompositeOperation = 'source-over';
  x.drawImage(g.canvas, 0, 0);
  const l2 = trxScratch('wl', W, H); l2.setTransform(1, 0, 0, 1, 0, 0); l2.clearRect(0, 0, W, H);
  for (let q = 0; q < Ks; q++) { l2.globalAlpha = 1 / Ks; l2.globalCompositeOperation = 'lighter'; place(l2, XF(q)); l2.drawImage(im.L, -pw / 2, -ph / 2, pw, ph); l2.setTransform(1, 0, 0, 1, 0, 0); }
  l2.globalAlpha = 1; l2.globalCompositeOperation = 'source-over'; x.drawImage(l2.canvas, 0, 0);
}
/* ---- the window maker */
var WM = { src: null, cv: null, hole: null, mode: 'window', tool: 'wand', tol: 40, ring: 10, ringc: '#ffffff', name: '', target: null, drag: null };
const WM_SHAPES = { heart: 'Heart', circle: 'Circle', star: 'Star', box: 'Rounded box', diamond: 'Diamond', burst: 'Burst' };
function wmOpen(target) {
  WM.target = target; $('#winmk').classList.remove('hidden'); $('#wm-st').textContent = '';
  $('#wm-bin').innerHTML = '<option value="">From the bin&hellip;</option>' + S.bin.filter(e => e.status === 'ready' && (e.kind === 'photo' || e.kind === 'gif' || e.full)).map(e => `<option value="${e.lid}">${esc(e.name)}</option>`).join('');
  $('#wm-list').innerHTML = (S.wins || []).map(w => `<button class="btn sm" data-wid="${w.id}" title="Use this one">${esc(w.name)}</button>`).join('') || '<span class="sub">None yet.</span>';
  wmPaint();
}
function wmLoadImage(img, name) {
  const k = Math.min(1, 1024 / Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height));
  const w = Math.max(2, Math.round((img.naturalWidth || img.width) * k)), h = Math.max(2, Math.round((img.naturalHeight || img.height) * k));
  WM.cv = imCanvas(w, h); WM.cv.getContext('2d').drawImage(img, 0, 0, w, h); WM.hole = imCanvas(w, h); WM.name = name || 'Window'; WM.mode = WM.mode || 'window';
  if (WM.mode === 'window') wmAutoHole(); wmPaint();
}
function wmShape(kind) {                          // a built-in shape, drawn white on transparent (for shape wipes)
  const S2 = 900, c = imCanvas(S2, S2), x = c.getContext('2d'); x.fillStyle = '#fff'; x.translate(S2 / 2, S2 / 2);
  if (kind === 'box') { x.beginPath(); x.roundRect ? x.roundRect(-380, -300, 760, 600, 90) : x.rect(-380, -300, 760, 600); x.fill(); }
  else { const map = { heart: 'heart', circle: 'circle', star: 'star', diamond: 'diamond', burst: 'sparkle' }; bgbShape(x, map[kind] || 'circle', 400); x.fill(); }
  WM.mode = 'shape'; WM.cv = c; WM.hole = imCanvas(S2, S2); WM.name = WM_SHAPES[kind]; wmPaint();
}
function wmAutoHole() {                           // the see-through parts NOT touching the edge are the hole (the outside stays outside)
  const w = WM.cv.width, h = WM.cv.height, d = WM.cv.getContext('2d').getImageData(0, 0, w, h).data, out = new Uint8Array(w * h), st = [];
  const tr = i => d[i * 4 + 3] < 128;
  for (let x = 0; x < w; x++) { st.push(x, (h - 1) * w + x); } for (let y = 0; y < h; y++) { st.push(y * w, y * w + w - 1); }
  while (st.length) { const i = st.pop(); if (out[i] || !tr(i)) continue; out[i] = 1; const x = i % w, y = (i / w) | 0; if (x > 0) st.push(i - 1); if (x < w - 1) st.push(i + 1); if (y > 0) st.push(i - w); if (y < h - 1) st.push(i + w); }
  const hx = WM.hole.getContext('2d'), hd = hx.createImageData(w, h); let n = 0;
  for (let i = 0; i < w * h; i++) if (tr(i) && !out[i]) { hd.data[i * 4 + 3] = 255; hd.data[i * 4] = hd.data[i * 4 + 1] = hd.data[i * 4 + 2] = 255; n++; }
  hx.putImageData(hd, 0, 0); return n;
}
function wmWand(px, py) {                          // magic wand: the connected area of similar colour becomes part of the hole
  const w = WM.cv.width, h = WM.cv.height, d = WM.cv.getContext('2d').getImageData(0, 0, w, h).data, i0 = py * w + px, T2 = (WM.tol * 2.55) ** 2 * 3;
  const r0 = d[i0 * 4], g0 = d[i0 * 4 + 1], b0 = d[i0 * 4 + 2], seen = new Uint8Array(w * h), st = [i0], hx = WM.hole.getContext('2d'), hd = hx.getImageData(0, 0, w, h);
  while (st.length) { const i = st.pop(); if (seen[i]) continue; seen[i] = 1; const dr = d[i * 4] - r0, dg = d[i * 4 + 1] - g0, db = d[i * 4 + 2] - b0;
    if (dr * dr + dg * dg + db * db > T2) continue; hd.data[i * 4] = hd.data[i * 4 + 1] = hd.data[i * 4 + 2] = hd.data[i * 4 + 3] = 255;
    const x = i % w, y = (i / w) | 0; if (x > 0) st.push(i - 1); if (x < w - 1) st.push(i + 1); if (y > 0) st.push(i - w); if (y < h - 1) st.push(i + w); }
  hx.putImageData(hd, 0, 0);
}
function wmPaint() {
  $('#wm-mode').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === WM.mode));
  $('#wm-tool').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === WM.tool));
  $('#wm-wtools').classList.toggle('hidden', WM.mode !== 'window'); $('#wm-stools').classList.toggle('hidden', WM.mode !== 'shape');
  $('#wm-tol').value = WM.tol; $('#wm-ring').value = WM.ring; $('#wm-ringc').value = WM.ringc; $('#wm-name').value = WM.name || '';
  const v = $('#wm-cv'), x = v.getContext('2d'); x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, v.width, v.height);
  if (!WM.cv) { x.fillStyle = '#9aa'; x.font = '16px Segoe UI, sans-serif'; x.textAlign = 'center'; x.fillText(T('Pick a picture or a shape'), v.width / 2, v.height / 2); $('#wm-save').disabled = true; return; }
  $('#wm-save').disabled = false;
  const k = Math.min(v.width / WM.cv.width, v.height / WM.cv.height), w = WM.cv.width * k, h = WM.cv.height * k, ox = (v.width - w) / 2, oy = (v.height - h) / 2; WM.view = { k, ox, oy };
  const L = wmLayer(); x.drawImage(L, ox, oy, w, h);
  if (WM.mode === 'window') { const t = imCanvas(WM.cv.width, WM.cv.height), tx = t.getContext('2d'); tx.drawImage(WM.hole, 0, 0); tx.globalCompositeOperation = 'source-in'; tx.fillStyle = 'rgba(126,240,200,0.45)'; tx.fillRect(0, 0, t.width, t.height); x.drawImage(t, ox, oy, w, h); }
  if (WM.drag && WM.drag.b) { const b = WM.drag.b; x.strokeStyle = '#7ef0c8'; x.lineWidth = 2; x.setLineDash([6, 4]); x.beginPath(); if (WM.tool === 'ellipse') x.ellipse(ox + (b[0] + b[2] / 2) * k, oy + (b[1] + b[3] / 2) * k, Math.abs(b[2]) * k / 2, Math.abs(b[3]) * k / 2, 0, 0, 7); else x.rect(ox + b[0] * k, oy + b[1] * k, b[2] * k, b[3] * k); x.stroke(); x.setLineDash([]); }
}
function wmLayer() {                               // what is drawn ON TOP during the transition
  const w = WM.cv.width, h = WM.cv.height, c = imCanvas(w, h), x = c.getContext('2d');
  if (WM.mode === 'shape') { if (WM.ring > 0) { const r = WM.ring; x.drawImage(WM.cv, 0, 0); for (let a = 0; a < 16; a++) x.drawImage(WM.cv, Math.cos(a * Math.PI / 8) * r, Math.sin(a * Math.PI / 8) * r);
      x.globalCompositeOperation = 'source-in'; x.fillStyle = WM.ringc; x.fillRect(0, 0, w, h); x.globalCompositeOperation = 'destination-out'; x.drawImage(WM.cv, 0, 0); } return c; }
  x.drawImage(WM.cv, 0, 0); x.globalCompositeOperation = 'destination-out'; x.drawImage(WM.hole, 0, 0); return c;
}
function wmMask() {                                // where the next shot shows: the hole (window) or the silhouette (shape)
  const w = WM.cv.width, h = WM.cv.height, c = imCanvas(w, h), x = c.getContext('2d'); x.fillStyle = '#000'; x.fillRect(0, 0, w, h);
  const s2 = imCanvas(w, h), sx = s2.getContext('2d'); sx.drawImage(WM.mode === 'shape' ? WM.cv : WM.hole, 0, 0); sx.globalCompositeOperation = 'source-in'; sx.fillStyle = '#fff'; sx.fillRect(0, 0, w, h);
  x.drawImage(s2, 0, 0); return c;
}
function wmBBox(c) { const w = c.width, h = c.height, d = c.getContext('2d').getImageData(0, 0, w, h).data; let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4] > 127) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return x1 < 0 ? null : [(x0 + x1 + 1) / 2 / w, (y0 + y1 + 1) / 2 / h, (x1 - x0 + 1) / w, (y1 - y0 + 1) / h]; }
function wmSave() {
  if (!WM.cv) return; const M = wmMask(), bb = wmBBox(M);
  if (!bb) { $('#wm-st').textContent = WM.mode === 'window' ? 'There is no hole yet: click an area with the magic wand, or draw a box / circle.' : 'The shape is empty.'; return; }
  const e = { id: 'w' + Date.now().toString(36), name: ($('#wm-name').value || WM.name || 'Window').slice(0, 40), mode: WM.mode, layer: wmLayer().toDataURL('image/png'), mask: M.toDataURL('image/png'), bb };
  S.wins = S.wins || []; S.wins.push(e); autosaveSoon && autosaveSoon();
  if (WM.target) WM.target(e.id); $('#winmk').classList.add('hidden'); toast(`<b>${esc(e.name)}</b> is ready - it is used by the ${WM.mode === 'shape' ? 'Shape wipe' : 'Window'} transition.`, 'ok');
}
function wmInit() {
  $('#wm-close').onclick = () => $('#winmk').classList.add('hidden');
  $('#wm-mode').onclick = e => { const b = e.target.closest('button'); if (!b) return; WM.mode = b.dataset.v; if (WM.cv && WM.mode === 'window' && !wmBBox(wmMask())) wmAutoHole(); wmPaint(); };
  $('#wm-tool').onclick = e => { const b = e.target.closest('button'); if (b) { WM.tool = b.dataset.v; wmPaint(); } };
  $('#wm-shapes').innerHTML = Object.entries(WM_SHAPES).map(([k, n]) => `<button class="btn sm" data-shape="${k}">${n}</button>`).join('');
  $('#wm-shapes').onclick = e => { const b = e.target.closest('[data-shape]'); if (b) wmShape(b.dataset.shape); };
  $('#wm-bin').onchange = e => { const b = S.binById[e.target.value]; if (!b) return; const img = new Image(); img.onload = () => wmLoadImage(img, b.name.replace(/\.[^.]+$/, '')); img.src = b.full ? b.full.src : (b.image || b.thumb); };
  $('#wm-file').onchange = e => { const f = e.target.files[0]; if (!f) return; const img = new Image(); img.onload = () => wmLoadImage(img, f.name.replace(/\.[^.]+$/, '')); img.src = URL.createObjectURL(f); e.target.value = ''; };
  $('#wm-up').onclick = () => $('#wm-file').click();
  $('#wm-auto').onclick = () => { if (!WM.cv) return; const n = wmAutoHole(); $('#wm-st').textContent = n ? '' : 'This picture has no see-through hole of its own: use the magic wand, a box or a circle.'; wmPaint(); };
  $('#wm-clear').onclick = () => { if (WM.hole) { WM.hole.getContext('2d').clearRect(0, 0, WM.hole.width, WM.hole.height); wmPaint(); } };
  $('#wm-ai').onclick = async () => { if (!WM.cv) return; $('#wm-st').textContent = 'Finding the object…';
    try { const r = await fetch('/api/win/cutout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ img: WM.cv.toDataURL('image/png') }) }); const j = await r.json(); if (!j.img) throw new Error(j.error || 'failed');
      const img = new Image(); img.onload = () => { const keep = WM.hole; WM.cv.getContext('2d').clearRect(0, 0, WM.cv.width, WM.cv.height); WM.cv.getContext('2d').drawImage(img, 0, 0, WM.cv.width, WM.cv.height); WM.hole = keep; $('#wm-st').textContent = 'Background removed.'; wmPaint(); }; img.src = j.img;
    } catch (err) { $('#wm-st').textContent = 'Could not remove it: ' + (err.message || err); } };
  for (const [id, k] of [['wm-tol', 'tol'], ['wm-ring', 'ring']]) $('#' + id).addEventListener('input', e => { WM[k] = +e.target.value; wmPaint(); });
  $('#wm-ringc').addEventListener('input', e => { WM.ringc = e.target.value; wmPaint(); });
  $('#wm-save').onclick = wmSave;
  $('#wm-list').onclick = e => { const b = e.target.closest('[data-wid]'); if (!b) return; if (WM.target) WM.target(b.dataset.wid); $('#winmk').classList.add('hidden'); };
  const cv = $('#wm-cv'), pt = ev => { const r = cv.getBoundingClientRect(), V = WM.view; return [((ev.clientX - r.left) * cv.width / r.width - V.ox) / V.k, ((ev.clientY - r.top) * cv.height / r.height - V.oy) / V.k]; };
  cv.addEventListener('mousedown', ev => { if (!WM.cv || WM.mode !== 'window') return; const [x, y] = pt(ev);
    if (WM.tool === 'wand') { const px = Math.round(x), py = Math.round(y); if (px >= 0 && py >= 0 && px < WM.cv.width && py < WM.cv.height) { wmWand(px, py); wmPaint(); } return; }
    WM.drag = { x0: x, y0: y, b: [x, y, 0, 0] }; });
  addEventListener('mousemove', ev => { if (!WM.drag) return; const [x, y] = pt(ev); WM.drag.b = [Math.min(WM.drag.x0, x), Math.min(WM.drag.y0, y), Math.abs(x - WM.drag.x0), Math.abs(y - WM.drag.y0)]; wmPaint(); });
  addEventListener('mouseup', () => { if (!WM.drag) return; const b = WM.drag.b, hx = WM.hole.getContext('2d'); hx.fillStyle = '#fff'; hx.beginPath();
    if (WM.tool === 'ellipse') hx.ellipse(b[0] + b[2] / 2, b[1] + b[3] / 2, Math.max(1, b[2] / 2), Math.max(1, b[3] / 2), 0, 0, 7); else hx.rect(b[0], b[1], b[2], b[3]); hx.fill(); WM.drag = null; wmPaint(); });
}
wmInit();
/* the options (Beat Sync: one setting for every Window cut of the edit; Timeline: per transition) */
const WINOPT_HTML = p => `<div class="winopt hidden" id="${p}-win">
  <div class="srow"><span class="sl">Picture</span><select class="seqsel" id="${p}-wsel" style="flex:1;min-width:0"></select><button class="btn sm" id="${p}-wmk" title="Make a window or a shape from a picture">Make&hellip;</button></div>
  <div class="srow"><span class="sl">Arrives</span><div class="seg mini" id="${p}-wst" style="flex-wrap:wrap"><button data-v="rise">Rises</button><button data-v="drop">Drops</button><button data-v="left">From left</button><button data-v="right">From right</button><button data-v="pop">Pops</button><button data-v="spin">Spins in</button><button data-v="none">Already there</button></div></div>
  <div class="srow"><span class="sl">Size</span><input type="range" id="${p}-wsz" min="0.2" max="1.2" step="0.01"><span class="val" id="${p}-wsz-v"></span></div>
  <div class="srow"><span class="sl">Tilt</span><input type="range" id="${p}-wtilt" min="-30" max="30" step="1"><span class="val" id="${p}-wtilt-v"></span></div>
  <div class="srow" id="${p}-wspinrow"><span class="sl">Spin</span><input type="range" id="${p}-wspin" min="-720" max="720" step="15"><span class="val" id="${p}-wspin-v"></span></div></div>`;
function winOptsPaint(p, sp, show) {
  const box = $('#' + p + '-win'); if (!box) return; box.classList.toggle('hidden', !show); if (!show) return;
  const w = Object.assign(WIN0(), sp || {}), e = winEntry(w.id), sel = $('#' + p + '-wsel');
  sel.innerHTML = '<option value="">' + ((S.wins || []).length ? 'Pick one&hellip;' : 'None yet - click Make&hellip;') + '</option>' + (S.wins || []).map(x => `<option value="${x.id}">${esc(x.name)} (${x.mode === 'shape' ? 'shape' : 'window'})</option>`).join('');
  sel.value = e ? e.id : '';
  $('#' + p + '-wst').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === w.st)); $('#' + p + '-wst').closest('.srow').classList.toggle('hidden', !!e && e.mode === 'shape');
  for (const [k, u] of [['sz', '×'], ['tilt', '°'], ['spin', '°']]) { const el = $('#' + p + '-w' + k); if (document.activeElement !== el) el.value = w[k]; $('#' + p + '-w' + k + '-v').textContent = (+w[k]).toFixed(k === 'sz' ? 2 : 0) + u; }
  $('#' + p + '-wspinrow').classList.toggle('hidden', !(e && e.mode === 'shape'));
}
function winOptsWire(p, get, set) {
  const ch = patch => { set(Object.assign(WIN0(), get() || {}, patch)); };
  $('#' + p + '-wsel').onchange = e => ch({ id: e.target.value || null });
  $('#' + p + '-wmk').onclick = () => wmOpen(id => ch({ id }));
  $('#' + p + '-wst').onclick = e => { const b = e.target.closest('button'); if (b) ch({ st: b.dataset.v }); };
  for (const k of ['sz', 'tilt', 'spin']) $('#' + p + '-w' + k).addEventListener('change', e => ch({ [k]: +e.target.value }));
}

$('#tl-tr-crow').insertAdjacentHTML('afterend', WINOPT_HTML('tl-tr'));
$('#tdef-colrow').insertAdjacentHTML('afterend', WINOPT_HTML('tdef'));
winOptsWire('tl-tr', () => { const c = tlSelClip(); return c && c.tr && c.tr.win; }, sp => { const c = tlSelClip(); if (!c || !c.tr) return; tlPush(); c.tr.win = sp; tlChanged(); tlPaintFx(); });
winOptsWire('tdef', () => S.twin, sp => { pushUndo(); S.twin = sp; autosaveSoon(); renderTransPanel && renderTransPanel(); if (!S.playing) renderActive(); });
$('#tl-tr-e').addEventListener('input', e => { const c = tlSelClip(); if (c && c.tr) { c.tr.e = +e.target.value; TL.dirtyTL = true; tlPaintFx(); } });
$('#tl-tr-n').addEventListener('input', e => { const c = tlSelClip(); if (c && c.tr) { c.tr.n = +e.target.value; TL.dirtyTL = true; tlPaintFx(); } });
$('#tl-tr-del').onclick = () => { const c = tlSelClip(); if (c && c.tr) { tlPush(); delete c.tr; tlChanged(); } };
$('#tl-pre-save').onclick = () => { const c = tlSelClip(); if (!c) return; $('#tl-pre-form').classList.remove('hidden'); $('#tl-pre-save').classList.add('hidden'); const i = $('#tl-pre-name'); i.value = ''; i.focus(); };
function tlPreFormClose() { $('#tl-pre-form').classList.add('hidden'); $('#tl-pre-save').classList.remove('hidden'); }
$('#tl-pre-no').onclick = tlPreFormClose;
$('#tl-pre-ok').onclick = () => { const c = tlSelClip(), name = $('#tl-pre-name').value.trim(); if (!c) return; if (!name) { toast('Give the preset a name first.', 'bad'); $('#tl-pre-name').focus(); return; }
  const pre = tlPresetSave(c, name); tlPreFormClose(); toast(`Saved <b>${esc(pre.name)}</b>. Find it under <b>My Presets</b> at the top of the Effects tab.`, 'ok'); };
$('#tl-pre-name').addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') $('#tl-pre-ok').click(); else if (e.key === 'Escape') tlPreFormClose(); });
tlPaintMyPre();
$('#tl-fxlib').addEventListener('click', e => { const x = e.target.closest('[data-mydel]'); if (!x) return; e.stopPropagation(); const p = TLUP.list.find(q => q.id === x.dataset.mydel); if (!p) return;
  TLUP.list = TLUP.list.filter(q => q !== p); tlUpSave(); tlPaintMyPre(); toast(`Preset <b>${esc(p.name)}</b> deleted.`, 'ok'); }, true);
$('#tl-libq').addEventListener('input', e => { const q = e.target.value.trim().toLowerCase(); $('#tl-fxlib').querySelectorAll('.fxgrp').forEach(g => { let any = false;
  g.querySelectorAll('.fxchip').forEach(b => { const ok = !q || b.textContent.toLowerCase().includes(q) || g.dataset.g.toLowerCase().includes(q); b.classList.toggle('hidden', !ok); any = any || ok; }); g.classList.toggle('hidden', !any); }); });
function tlLibOk(c, lib) { if (!c || !lib) return false; const [kind, k] = lib.split(':');
  if (kind === 'my') return !c.audioOnly && (tlMediaOf(c) || {}).kind !== 'audio';
  if (kind === 'tr3') return (!c.adj || tlTrCam(k)) && !c.audioOnly && tlIsV(c.track);
  if (kind === 'fx') return tlFxOk(c); if (kind === 'sfx' || kind === 'tx' || kind === 'gfx') return true; if (c.audioOnly || (tlMediaOf(c) || {}).kind === 'audio') return false;
  return !(kind === 'pre' && k === 'poptext' && !c.text) && !(kind === 'pre' && k === 'camshake' && c.text); }
/* apply a library item to a clip (drop / double-click) */
function tlLibApply(c, lib, at) {
  const [kind, k] = lib.split(':');
  if (kind === 'sfx') return tlSfxAdd(k, at && at.tr, at && at.f);
  if (kind === 'tx') return tlTextStyleAdd(k);
  if (kind === 'gfx') return tlGfxAdd(k);
  if (!c) { toast('Select a clip on the timeline first, or drag this onto one.', 'bad'); return false; }
  if (kind === 'my') return tlPresetApply(c, k);
  if (kind === 'tr3') return tlTrSet(c, k);
  if (kind === 'fx') return tlFxAdd(c, k);
  if (kind === 'pre' && k === 'poptext' && !c.text) { tlTextStyleAdd('nametag', 'poptext'); return true; }
  if (!tlLibOk(c, lib)) { toast('That one goes on a video clip, a picture or a text layer.', 'bad'); return false; }
  if (kind === 'tr' && c.adj) return tlTrSet(c, k);
  tlPush(); TL.sel = c.id;
  if (kind === 'pre') { const why = TL_PRESETS[k][3](c); if (why) { TL.undo.pop(); toast(why === 'text' ? 'That one is for text layers.' : 'That one is for video clips and pictures.', 'bad'); return false; } tlChanged(); toast(`<b>${TL_PRESETS[k][0]}</b> added as keyframes. Fine-tune or remove them in the Effect Controls tab (a stopwatch turns a property's keyframes off).`, 'ok'); return true; }
  const A = tlPrev(c), n = clamp(Math.round(Math.min(7, (A ? A.dur : 99) / 3, c.dur / 3)), 2, 7);
  TL_TRANSI[k][3](A, c, n); tlChanged();
  toast(`<b>${TL_TRANSI[k][0]}</b> on the cut at the start of this clip${A ? '' : ' (no clip right before it, so only this side moves)'}. It is made of keyframes on both clips.`, 'ok'); return true;
}
async function tlSfxAdd(name, tr, f) {
  TL.sfx = TL.sfx || {};
  try {
    let m = TL.sfx[name] && TL.mediaById[TL.sfx[name]];
    if (!m) { const r = await fetch('/api/sfx/' + name, { method: 'POST' }), j = await r.json(); if (!r.ok) throw new Error(j.error || 'failed');
      m = { lid: 'm' + (++TL.seq), sfx: name, name: j.name + ' (SFX)', kind: 'audio', status: 'ready', id: j.id, url: j.url, dur: j.duration, w: 0, h: 0, audio: true, peaks: j.peaks, peakRate: j.peakRate };
      TL.media.push(m); TL.mediaById[m.lid] = m; TL.sfx[name] = m.lid; }
    f = f == null ? tlFrame() : f; const d = Math.max(1, Math.round(m.dur * FPS));
    const free = t => !TL.clips.some(c => c.track === t && c.start < f + d && c.start + c.dur > f);
    tr = tr && !tlIsV(tr) ? tr : (tlARows().reverse().find(free) || tlARows().pop());
    tlPush(); const c = tlNewClip(m, tr, f); tlOverwrite(tr, c.start, c.start + c.dur, null); TL.clips.push(c); TL.sel = c.id; tlChanged();
    toast(`<b>${esc(j_name(m))}</b> on ${tr} at ${tlTC(f)}.`, 'ok'); return true;
  } catch (e) { toast('Could not add the sound effect: ' + esc(e.message), 'bad'); return false; }
}
const j_name = m => m.name.replace(' (SFX)', '');
function tlTextStyleAdd(k, pre) {
  const d = TL_TEXTI[k][2]; tlAddText(); const c = tlSelClip(); if (!c || !c.text) return false;
  const u = Math.min(tlW(), tlH());
  Object.assign(c.text, { text: d.text, size: Math.round(u * d.size), color: d.color, font: d.font || 'Arial Black', bold: true });
  c.text.ol = d.ol ? { on: true, w: Math.max(3, Math.round(u * d.size * d.ol)), color: '#000000', pos: 'outside' } : { ...c.text.ol, on: false };
  c.text.sh = { on: !d.glow, x: 0, y: Math.round(u * d.size * 0.05), blur: Math.round(u * d.size * 0.08), color: '#000000', op: 60 };
  if (d.glow) c.text.gl = { on: true, size: Math.round(u * d.size * 0.5), str: 3, color: '#ffffff' };
  c.p.pos = [tlW() / 2, Math.round(tlH() * d.y)]; tlTxDirty(c);
  TL_PRESETS[pre || d.pre][3](c); tlChanged(); const ta = $('#tl-t-text'); ta.value = c.text.text; ta.focus(); ta.select();
  toast(`<b>${TL_TEXTI[k][0]}</b> added at the playhead. Type your words; its animation is ordinary keyframes.`, 'ok'); return true;
}
function tlGfxAdd(k) {
  const d = TL_GFX[k], cv = document.createElement('canvas'); cv.width = cv.height = 512; const g = cv.getContext('2d');
  g.lineCap = 'round'; g.lineJoin = 'round';
  const A = document.createElement('canvas'), B = document.createElement('canvas'); A.width = A.height = B.width = B.height = 512;
  const ga = A.getContext('2d'), gb = B.getContext('2d'); ga.lineCap = 'round'; ga.lineJoin = 'round'; ga.strokeStyle = ga.fillStyle = d[2] || '#ffe14a'; d[1](ga);
  gb.drawImage(A, 0, 0); gb.globalCompositeOperation = 'source-in'; gb.fillStyle = '#15151a'; gb.fillRect(0, 0, 512, 512);
  g.translate(256, 256); g.scale(0.9, 0.9); g.translate(-256, -256);                 // room for the outline
  g.shadowColor = 'rgba(0,0,0,.4)'; g.shadowBlur = 16; g.shadowOffsetY = 8;
  for (let i = 0; i < 20; i++) { const an = i / 20 * Math.PI * 2; g.drawImage(B, 13 * Math.cos(an), 13 * Math.sin(an)); if (!i) { g.shadowColor = 'transparent'; } }
  g.drawImage(A, 0, 0);
  cv.toBlob(b => { const f = new File([b], d[0] + '.png', { type: 'image/png' }), at = tlFrame();
    tlImport([f], m => { const dur = 3 * FPS, free = t => !TL.clips.some(c => c.track === t && c.start < at + dur && c.start + c.dur > at), tr = tlVRows().slice(0, -1).find(free) || 'V3';
      tlPush(); const c = tlNewClip(m, tr, at); c.dur = dur; c.p.scale = 28; tlOverwrite(tr, at, at + dur, null); TL.clips.push(c); TL.sel = c.id; TL_PRESETS.popin[3](c); tlChanged();
      toast(`<b>${d[0]}</b> added on ${tr} with a Pop In. Drag it where you want it in the monitor.`, 'ok'); }); }, 'image/png');
  return true;
}
$('#tl-fxlib').addEventListener('dragstart', e => { const b = e.target.closest('.fxchip'); if (!b) return; TL.dragFx = b.dataset.lib; e.dataTransfer.setData('text/tl-fx', b.dataset.lib); e.dataTransfer.effectAllowed = 'copy'; });
$('#tl-fxlib').addEventListener('dragend', () => { TL.dragFx = null; if (TL.fxOver) { TL.fxOver = null; TL.dirtyTL = true; } });
$('#tl-fxlib').addEventListener('dblclick', e => { const b = e.target.closest('.fxchip'); if (!b) return; tlLibApply(tlSelClip(), b.dataset.lib); });
/* ---- Animation panel: how a clip (PNG, text, video) arrives and leaves. Type + length + easing -> ordinary keyframes at its two ends.
   c.mg = { in: { t, n, e }, out: { t, n, e } } remembers the choice so changing it rewrites just those keyframes. ---- */
const tlTxDirty = c => { if (c.text) c.text = JSON.parse(JSON.stringify(c.text)); };
const TL_MGT = [['none', 'None'], ['pop', 'Pop'], ['slidel', 'Slide from left'], ['slider', 'Slide from right'], ['slideu', 'Slide from below'], ['slided', 'Slide from above'], ['drop', 'Drop'], ['spin', 'Spin'], ['zoom', 'Zoom'], ['fade', 'Fade']];
const TL_MGE = [['auto', 'Auto'], ['punch', 'Punch (slams in, hard stop)'], ['glide', 'Glide (fast in, glides to a stop)'], ['smooth', 'Smooth'], ['snappy', 'Snappy'], ['overshoot', 'Overshoot'], ['spring', 'Springy'], ['bounce', 'Bounce'], ['linear', 'Linear']];
const TL_MGDEF = { pop: ['spring', 18], slidel: ['punch', 14], slider: ['punch', 14], slideu: ['punch', 14], slided: ['punch', 14], drop: ['bounce', 22], spin: ['punch', 14], zoom: ['punch', 10], fade: ['linear', 14] };
const tlMgEase = (t, e) => ({ punch: q => 1 - Math.pow(1 - q, 3), glide: q => Math.sin(q * Math.PI / 2), smooth: E_.outCubic, snappy: E_.outExpo, overshoot: E_.outBack, spring: E_.spring, bounce: E_.outBounce, linear: q => q })[e === 'auto' || !e ? TL_MGDEF[t][0] : e];
const TL_MGPROPS = c => ['pos', 'rot', 'opacity', ...new Set(tlScaleProps(c))];
function tlMgApply(c) {
  const mg = c.mg || (c.mg = {}), D = c.dur - 1;
  for (const [side, o] of [['in', mg._in], ['out', mg._out]]) if (o) for (const pr of TL_MGPROPS(c)) {      // take the old move out again
    if (!c.kf[pr]) continue; const [a, b] = side === 'in' ? [0, o] : [D - o, D + 2], base = side === 'in' ? tlVal(c, pr, o + 1) : tlVal(c, pr, Math.max(0, D - o - 1));
    c.kf[pr] = c.kf[pr].filter(e => e[0] < a || e[0] > b); if (!c.kf[pr].length || c.kf[pr].every(e => JSON.stringify(e[1]) === JSON.stringify(c.kf[pr][0][1]))) { c.p[pr] = c.kf[pr].length ? c.kf[pr][0][1] : base; delete c.kf[pr]; } }
  mg._in = mg._out = 0;
  for (const side of ['in', 'out']) {
    const o = mg[side]; if (!o || !o.t || o.t === 'none' || !TL_MGDEF[o.t]) continue;
    const n = clamp(Math.round(o.n || TL_MGDEF[o.t][1]), 2, Math.max(2, Math.floor(c.dur / 2) - 1)), E = tlMgEase(o.t, o.e), W = tlW(), H = tlH();
    const d = clamp(Math.round(o.d || 0), 0, Math.max(0, Math.floor(c.dur / 2) - 1 - n));          // Delay: the same move, later (before it the clip holds its "away" pose, so it is out of sight)
    const k0 = side === 'in' ? d : D - d - n, k1 = side === 'in' ? d + n : D - d, P = q => side === 'in' ? E(q) : E(1 - q), lin = q => side === 'in' ? q : 1 - q;       // P: 0 = away, 1 = in place
    const far = tlVal(c, 'pos', side === 'in' ? d + n : D - d - n), qd = tlQuad(c, side === 'in' ? d + n : D - d - n);        // how far is "off screen" for this clip
    const bx = (Math.max(...qd.map(v => v[0])) - Math.min(...qd.map(v => v[0]))) / 2 + 24, by = (Math.max(...qd.map(v => v[1])) - Math.min(...qd.map(v => v[1]))) / 2 + 24;
    const fadeN = Math.min(n, 4), fk0 = side === 'in' ? d : D - d - fadeN, fk1 = side === 'in' ? d + fadeN : D - d;
    if (o.t === 'pop') { tlScaleKeys(c, k0, k1, q => Math.max(0.02, P(q))); tlNumKeys(c, 'opacity', fk0, fk1, (q, b) => b * lin(q)); }
    else if (o.t === 'slidel' || o.t === 'slider') tlPosKeys(c, k0, k1, q => [(o.t === 'slidel' ? -(far[0] + bx) : W - far[0] + bx) * (1 - P(q)), 0]);
    else if (o.t === 'slideu' || o.t === 'slided') tlPosKeys(c, k0, k1, q => [0, (o.t === 'slideu' ? H - far[1] + by : -(far[1] + by)) * (1 - P(q))]);
    else if (o.t === 'drop') tlPosKeys(c, k0, k1, q => [0, -(far[1] + by) * (1 - P(q))]);
    else if (o.t === 'spin') { tlNumKeys(c, 'rot', k0, k1, (q, b) => b - 200 * (1 - P(q))); tlScaleKeys(c, k0, k1, q => Math.max(0.02, P(q))); }
    else if (o.t === 'zoom') { tlScaleKeys(c, k0, k1, q => 1.7 - 0.7 * P(q)); tlNumKeys(c, 'opacity', k0, k1, (q, b) => b * clamp(lin(q) * 1.6, 0, 1)); }
    else if (o.t === 'fade') tlNumKeys(c, 'opacity', k0, k1, (q, b) => b * clamp(P(q), 0, 1));
    mg['_' + side] = n + d; o.n = n; o.d = d;
  }
}
function tlMgSet(c, side, t, n, e, d) { c.mg = c.mg || {}; c.mg[side] = { t, n: n || (TL_MGDEF[t] || [0, 14])[1], e: e || 'auto', d: d || 0 }; if (c.text && c.anim) c.anim[side] = { type: 'none', dur: 0.4 }; tlMgApply(c); }
for (const [k, side, t] of [['popin', 'in', 'pop'], ['slidel', 'in', 'slidel'], ['slider', 'in', 'slider'], ['slideu', 'in', 'slideu'], ['dropin', 'in', 'drop'], ['spinin', 'in', 'spin'], ['zoomin', 'in', 'zoom'], ['fadein', 'in', 'fade'],
  ['popout', 'out', 'pop'], ['slideoutl', 'out', 'slidel'], ['slideoutr', 'out', 'slider'], ['fadeout', 'out', 'fade']]) TL_PRESETS[k][3] = c => tlMgSet(c, side, t);
$('#tl-s-motion').insertAdjacentHTML('beforebegin', `<details class="adv" id="tl-s-mg" open><summary>Animation &middot; in / out <span class="tagc hidden" id="tl-mg-tag">on</span></summary><div class="advbody">` +
  ['in', 'out'].map(sd => `<div class="lbl">${sd === 'in' ? 'Animate in (how it arrives)' : 'Animate out (how it leaves)'}</div>
  <div class="srow"><span class="sl" style="min-width:74px">Action</span><select class="seqsel" id="tl-mg-${sd}-t" style="flex:1;min-width:0">${TL_MGT.map(([k, n]) => `<option value="${k}">${sd === 'out' ? n.replace('from', 'to').replace('Drop', 'Fly up') : n}</option>`).join('')}</select></div>
  <div class="srow"><span class="sl" style="min-width:74px">Duration</span><input type="range" id="tl-mg-${sd}-n" min="2" max="90" step="1" title="How long the move takes"><span class="val" id="tl-mg-${sd}-n-v"></span></div>
  <div class="srow"><span class="sl" style="min-width:74px">${sd === 'in' ? 'Delay' : 'Ends early'}</span><input type="range" id="tl-mg-${sd}-d" min="0" max="150" step="1" title="${sd === 'in' ? 'How long to wait before it starts (the clip stays out of sight until then)' : 'Finish this long before the clip ends'}"><span class="val" id="tl-mg-${sd}-d-v"></span></div>
  <div class="srow"><span class="sl" style="min-width:74px">Easing</span><select class="seqsel" id="tl-mg-${sd}-e" style="flex:1;min-width:0">${TL_MGE.map(([k, n]) => `<option value="${k}">${n}</option>`).join('')}</select></div>`).join('') +
  `<label class="chk" title="Smears the clip along its move like a camera shutter: several positions inside each frame, averaged (preview and export)"><input type="checkbox" id="tl-mg-blur"> Motion blur</label>` +
  `<div class="tl-fxnote">These write ordinary keyframes on Position / Scale / Rotation / Opacity, so you can still fine-tune every one of them below.</div></div></details>`);
