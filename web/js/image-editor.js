/* =====================================================================================
   IMAGE EDITOR (Photoshop-lite): layers, free transform, selections + subject mask,
   area effects / censor, rich text, export PNG + send to the Video Editor's clip bin.
   Everything stays on this PC: the canvas work is in the browser, the subject mask runs in app.py.
   ===================================================================================== */
const IM = {
  doc: null,                 // { w, h }
  layers: [],                // bottom -> top
  act: null,                 // active layer id
  tool: 'move', shapeKind: 'rect',
  sel: null,                 // { mask (doc-size canvas), edge, bbox, paths }
  view: { z: 1, ox: 0, oy: 0 },
  undo: [], redo: [],
  prev: null,                // live effect preview { id, cv }
  drag: null, seq: 0, dirty: true, comp: null, editing: null, space: false, showBox: true,
  fx: { kind: 'blur', amt: 20, h: 0, s: 0, v: 0 }, ai: null, mouse: null,
};
const imView = $('#im-view'), imCv = $('#im-cv'), imX = imCv.getContext('2d'), imTa = $('#im-ta');
const IM_BLENDS = [['source-over', 'Normal'], ['multiply', 'Multiply'], ['screen', 'Screen'], ['overlay', 'Overlay'], ['darken', 'Darken'], ['lighten', 'Lighten'],
  ['color-dodge', 'Color dodge'], ['color-burn', 'Color burn'], ['hard-light', 'Hard light'], ['soft-light', 'Soft light'], ['difference', 'Difference'],
  ['exclusion', 'Exclusion'], ['hue', 'Hue'], ['saturation', 'Saturation'], ['color', 'Color'], ['luminosity', 'Luminosity']];
const imClone = c => { const d = imCanvas(c.width, c.height); d.getContext('2d').drawImage(c, 0, 0); return d; };
const imLayer = () => IM.layers.find(L => L.id === IM.act) || null;
const imActive = () => document.body.classList.contains('img');
const deg = r => r * 180 / Math.PI, rad = d => d * Math.PI / 180;
function imMsg(t, keep) {
  const el = $('#im-status'); el.textContent = t; el.classList.add('msg');
  clearTimeout(imMsg.tm); if (!keep) imMsg.tm = setTimeout(() => { el.classList.remove('msg'); el.textContent = 'Tip: V move · M rectangle · L lasso · T text · U shape · Space+drag pan · Ctrl+wheel zoom · Ctrl+T transform'; }, 5000);
}
function imBusy(t) { $('#im-busy').classList.toggle('hidden', !t); if (t) $('#im-busy-t').textContent = t; }

/* ---------------------------------------------------------------- layers + matrices */
function imMatrix(L) {          // layer-centred pixels -> document pixels:  T . R . Skew . S
  return new DOMMatrix().translate(L.x, L.y).rotate(L.rot).multiply(new DOMMatrix([1, L.ky, L.kx, 1, 0, 0])).scale(L.sx, L.sy);
}
function imNewLayer(type, props) {
  const L = Object.assign({ id: 'L' + (++IM.seq), type, name: '', visible: true, opacity: 100, blend: 'source-over',
    x: IM.doc.w / 2, y: IM.doc.h / 2, sx: 1, sy: 1, rot: 0, kx: 0, ky: 0, cv: imCanvas(1, 1) }, props || {});
  if (!L.name) L.name = type === 'image' ? 'Image ' + IM.seq : type === 'text' ? 'Text' : 'Shape';
  return L;
}
function imAdd(L, above) {
  const i = above ? IM.layers.findIndex(x => x.id === above) : -1;
  if (i >= 0) IM.layers.splice(i + 1, 0, L); else IM.layers.push(L);
  IM.act = L.id; imChanged();
  return L;
}
/* undo: canvases are never edited in place (every edit makes a new one), so a snapshot is cheap */
function imSnap() { return { doc: IM.doc && { ...IM.doc }, act: IM.act, layers: IM.layers.map(L => ({ ...L, t: L.t && JSON.parse(JSON.stringify(L.t)), sh: L.sh && JSON.parse(JSON.stringify(L.sh)) })) }; }
function imPush() { if (!IM.doc) return; IM.rev = (IM.rev || 0) + 1; IM.undo.push(imSnap()); while (IM.undo.length > Math.min(50, undoMax())) IM.undo.shift(); IM.redo = []; imPaintUndo(); }
function imRestore(sn) { IM.doc = sn.doc; IM.layers = sn.layers.map(L => ({ ...L })); IM.act = sn.act; IM.prev = null; imChanged(true); imFit(false); }
function imUndo() { imEndText(); if (!IM.undo.length) return; IM.redo.push(imSnap()); imRestore(IM.undo.pop()); imPaintUndo(); }
function imRedo() { imEndText(); if (!IM.redo.length) return; IM.undo.push(imSnap()); imRestore(IM.redo.pop()); imPaintUndo(); }
function imPaintUndo() { $('#im-undo').disabled = !IM.undo.length; $('#im-redo').disabled = !IM.redo.length; }
function imChanged(panel = true) { IM.dirty = true; if (panel) imPanel(); }

/* ---------------------------------------------------------------- document */
function imNewDoc(w, h, bg) {
  imEndText(); if (IM.doc) imPush();
  IM.doc = { w: Math.round(w), h: Math.round(h) }; IM.layers = []; IM.sel = null; IM.prev = null; IM.act = null; IM.ai = null;
  if (bg && bg !== 'transparent') {
    const c = imCanvas(w, h), x = c.getContext('2d'); x.fillStyle = bg; x.fillRect(0, 0, w, h);
    imAdd(imNewLayer('image', { name: 'Background', cv: c }));
  }
  IM.comp = imCanvas(w, h); imFit(); imChanged();
}
async function imDecodeOnServer(f) {
  imMsg(`Reading ${f.name}…`);
  const fd = new FormData(); fd.append('file', f);
  try {
    const r = await fetch('/api/img/decode', { method: 'POST', body: fd }), j = await r.json();
    if (!r.ok) throw new Error(j.error || 'could not be read');
    return j;
  } catch (e) { imMsg(`Couldn't open ${f.name}: ${e.message}`); return null; }
}
function imLoadFiles(files) {
  files = [...files].filter(f => /^(image|video)\//.test(f.type) || IMG_RE.test(f.name) || VID_RE.test(f.name));
  if (!files.length) return;
  files.forEach(async f => {
    const still = isVideoFile(f) && !/\.gif$/i.test(f.name) ? await imDecodeOnServer(f) : null;   // a video -> one still of it
    if (isVideoFile(f) && !still) return;
    const url = still ? still.png : URL.createObjectURL(f), img = new Image();
    let triedServer = !!still;
    img.onload = () => {
      const c = imCanvas(img.naturalWidth, img.naturalHeight); c.getContext('2d').drawImage(img, 0, 0); URL.revokeObjectURL(url);
      if (!IM.doc) { IM.doc = { w: c.width, h: c.height }; IM.comp = imCanvas(c.width, c.height); IM.layers = []; imFit(); }
      else imPush();
      const k = Math.min(1, IM.doc.w / c.width, IM.doc.h / c.height);       // bigger than the canvas: fit it in
      imAdd(imNewLayer('image', { name: f.name.replace(/\.[^.]+$/, '').slice(0, 40) || 'Image', cv: c, sx: k, sy: k }));
      imMsg(still && still.video ? `Added a still of "${f.name}" (at ${fmt2(still.t)}) as a layer (${c.width}×${c.height}).` : `Added "${f.name}" as a layer (${c.width}×${c.height}).`);
    };
    img.onerror = async () => {                      // TIFF, HEIC, 16-bit PNG... -> the server reads it
      if (triedServer) { imMsg(`Couldn't open ${f.name}.`); return; }
      triedServer = true; const j = await imDecodeOnServer(f); if (j) img.src = j.png;
    };
    img.src = url;
  });
}

/* ---------------------------------------------------------------- text + shape layers draw themselves */
function imTextDefaults() {
  return { text: '', font: 'Arial Black', size: Math.max(24, Math.round((IM.doc ? Math.min(IM.doc.w, IM.doc.h) : 1080) / 9)), bold: true, italic: false,
    color: '#ffffff', align: 'left', lh: 1.15,
    ol: { on: false, w: 6, color: '#000000', pos: 'outside' }, sh: { on: false, x: 8, y: 8, blur: 12, color: '#000000', op: 70 },
    gl: { on: false, size: 28, str: 3, color: '#3cf0ff' } };
}
function imRenderShape(L) {
  const g = L.sh, sw = g.st.on ? g.st.w : 0, W = Math.ceil(g.w + sw), H = Math.ceil(g.h + sw);
  const c = imCanvas(W, H), x = c.getContext('2d');
  x.beginPath();
  if (g.kind === 'ellipse') x.ellipse(W / 2, H / 2, Math.max(0.5, g.w / 2), Math.max(0.5, g.h / 2), 0, 0, Math.PI * 2);
  else { const r = Math.min(g.r, g.w / 2, g.h / 2); x.roundRect ? x.roundRect(sw / 2, sw / 2, g.w, g.h, r) : x.rect(sw / 2, sw / 2, g.w, g.h); }
  if (g.fillOn) { x.fillStyle = g.fill; x.fill(); }
  if (sw) { x.lineWidth = sw; x.strokeStyle = g.st.color; x.stroke(); }
  return c;
}
/* re-draw a text / shape layer; the text keeps its top-left (or top-centre / top-right) where it was */
/* Curve / arc text: the finished text picture (with its outline, shadow and glow) bent along a circle, one thin slice at a time */
function imArcWarp(cv, deg) {
  const w = cv.width, h = cv.height, a = Math.abs(deg) * Math.PI / 180, R = w / a, half = a / 2, up = deg > 0 ? 1 : -1;
  const ex = (half < Math.PI / 2 ? Math.sin(half) : 1) * (R + h / 2), ey = (R + h / 2) * (1 - Math.cos(Math.min(half, Math.PI)));
  const out = imCanvas(2 * ex + 4, ey + h + 4), x = out.getContext('2d'), cx = out.width / 2, cy = up > 0 ? h / 2 + 2 : out.height - h / 2 - 2;
  x.imageSmoothingQuality = 'high';
  for (let px = 0; px < w; px++) { const th = (px + 0.5 - w / 2) / R, c = Math.cos(th * up), sn = Math.sin(th * up);
    x.setTransform(c, sn, -sn, c, cx + R * Math.sin(th), cy + up * R * (1 - Math.cos(th))); x.drawImage(cv, px, 0, Math.min(2, w - px), h, -0.5, -h / 2, Math.min(2, w - px), h); }
  return out;
}
function imRefresh(L) {
  if (L.type === 'shape') { L.cv = imRenderShape(L); return; }
  if (L.type !== 'text') return;
  const old = L.cv, oldP = L.tP || 0; let r = imRenderText(L);
  if (L.t.arc) r = { ...r, cv: imArcWarp(r.cv, L.t.arc) };
  const anchor = (W, H, P, tw) => [L.t.align === 'center' ? 0 : L.t.align === 'right' ? W / 2 - P : -W / 2 + P, -H / 2 + P];
  if (L.tP != null) {
    const [ax0, ay0] = anchor(old.width, old.height, oldP), [ax1, ay1] = anchor(r.cv.width, r.cv.height, r.P);
    const M = imMatrix({ ...L, x: 0, y: 0 }), d = M.transformPoint(new DOMPoint(ax0 - ax1, ay0 - ay1));
    L.x += d.x; L.y += d.y;
  }
  L.cv = r.cv; L.tP = r.P; L.tBox = [r.tw, r.th];
}

/* ---------------------------------------------------------------- compositing + view */
/* ---- Layer Style (double-click a layer): stroke, drop shadow, bevel & emboss, inner glow, outer glow.
   L.fx = { stroke, shadow, bevel, iglow, oglow }. The styled picture is the layer's own picture with the effects drawn around / on it,
   padded evenly on all sides so the layer's centre (and so its place, rotation and size) does not move. Cached per picture + settings. */
const IM_FX0 = () => ({ stroke: { on: false, size: 6, pos: 'outside', color: '#ffffff', op: 100 }, shadow: { on: false, dist: 12, angle: 135, spread: 0, size: 14, color: '#000000', op: 65 },
  bevel: { on: false, depth: 60, size: 6, hi: '#ffffff', sh: '#000000' }, iglow: { on: false, size: 14, color: '#ffffff', op: 70 }, oglow: { on: false, size: 18, color: '#ffe14a', op: 75 },
  fill: { on: false, color: '#ff3355', op: 100 }, grad: { on: false, c1: '#ffe14a', c2: '#ff3355', angle: 90, op: 100 } });
const imFxAny = fx => !!fx && Object.values(fx).some(o => o && o.on);
const imStyleCache = new WeakMap();
function imSil(cv, color, pad) {                      // the layer's shape filled with one colour (padded)
  const o = imCanvas(cv.width + 2 * pad, cv.height + 2 * pad), c = o.getContext('2d'); c.drawImage(cv, pad, pad); c.globalCompositeOperation = 'source-in'; c.fillStyle = color; c.fillRect(0, 0, o.width, o.height); return o; }
function imShadowOnly(cv, pad, color, blur, dx, dy, times) {      // only the (blurred, coloured) shadow of a shape
  const o = imCanvas(cv.width + 2 * pad, cv.height + 2 * pad), c = o.getContext('2d'), BIG = 20000;
  c.shadowColor = color; c.shadowBlur = blur; c.shadowOffsetX = BIG + dx; c.shadowOffsetY = dy;
  for (let i = 0; i < (times || 1); i++) c.drawImage(cv, pad - BIG, pad); return o; }
function imStyled(L, src) {
  const fx = L.fx; if (!imFxAny(fx)) return src;
  const sig = JSON.stringify(fx); let e = imStyleCache.get(src); if (e && e.sig === sig) return e.cv;
  const k = 1 / imLayerScale(L);                        // sizes are in document pixels, the picture may be scaled
  const S = fx.stroke, D = fx.shadow, B = fx.bevel, IG = fx.iglow, OG = fx.oglow, px = v => Math.max(0, v * k);
  const pad = Math.ceil(Math.max(S.on && S.pos !== 'inside' ? px(S.size) + 2 : 0, D.on ? px(D.dist) + px(D.size) * 2.2 + 2 : 0, OG.on ? px(OG.size) * 2.4 + 2 : 0, 0));
  const W = src.width + 2 * pad, H = src.height + 2 * pad, out = imCanvas(W, H), c = out.getContext('2d');
  const strokeOut = () => { const sil = imSil(src, S.color, 0), o = imCanvas(W, H), oc = o.getContext('2d'), r = px(S.size), n = Math.max(16, Math.min(64, Math.ceil(r * 2.2)));
    for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; oc.drawImage(sil, pad + r * Math.cos(a), pad + r * Math.sin(a)); } if (r > 3) for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; oc.drawImage(sil, pad + r / 2 * Math.cos(a), pad + r / 2 * Math.sin(a)); } return o; };
  const body = S.on && S.pos !== 'inside' ? strokeOut() : null;         // the shape the shadow / glow follow (with an outside stroke it is the bigger one)
  const shape = body ? (() => { const o = imCanvas(W, H), oc = o.getContext('2d'); oc.drawImage(body, 0, 0); oc.drawImage(src, pad, pad); return o; })() : null;
  const SH = shape || src, sp = shape ? 0 : pad;
  if (D.on) { const a = D.angle * Math.PI / 180, sprd = clamp(D.spread / 100, 0, 1); c.globalAlpha = D.op / 100;
    c.drawImage(imShadowOnly(SH, sp, D.color, px(D.size) * (1 - sprd * 0.85), -Math.cos(a) * px(D.dist), Math.sin(a) * px(D.dist), 1 + Math.round(sprd * 5)), 0, 0); c.globalAlpha = 1; }
  if (OG.on) { c.globalAlpha = OG.op / 100; c.drawImage(imShadowOnly(SH, sp, OG.color, px(OG.size), 0, 0, 3), 0, 0); c.globalAlpha = 1; }
  if (body) { c.globalAlpha = S.op / 100; c.drawImage(body, 0, 0); c.globalAlpha = 1; }
  c.drawImage(src, pad, pad);
  const F = fx.fill, G = fx.grad;
  if ((F && F.on) || (G && G.on)) {                    // Colour fill / Gradient: the layer's own shape, painted over (text, shapes, cut-outs)
    const o = imCanvas(src.width, src.height), oc = o.getContext('2d'); oc.drawImage(src, 0, 0); oc.globalCompositeOperation = 'source-in';
    if (G && G.on) { const a = G.angle * Math.PI / 180, cx = src.width / 2, cy = src.height / 2, r = Math.abs(src.width / 2 * Math.cos(a)) + Math.abs(src.height / 2 * Math.sin(a));
      const g = oc.createLinearGradient(cx - Math.cos(a) * r, cy - Math.sin(a) * r, cx + Math.cos(a) * r, cy + Math.sin(a) * r); g.addColorStop(0, G.c1); g.addColorStop(1, G.c2); oc.fillStyle = g; c.globalAlpha = G.op / 100; }
    else { oc.fillStyle = F.color; c.globalAlpha = F.op / 100; }
    oc.fillRect(0, 0, o.width, o.height); c.drawImage(o, pad, pad); c.globalAlpha = 1; }
  const inner = (color, blur, dx, dy, op) => {          // colour inside the shape, strongest where a blurred, shifted copy of the shape is missing
    const o = imSil(src, color, 0), oc = o.getContext('2d'); oc.globalCompositeOperation = 'destination-out'; oc.filter = blur > 0.2 ? `blur(${blur.toFixed(2)}px)` : 'none';
    const t = imCanvas(src.width + 4 * Math.ceil(blur + Math.abs(dx) + Math.abs(dy) + 2), src.height + 4 * Math.ceil(blur + Math.abs(dx) + Math.abs(dy) + 2)), tc = t.getContext('2d'), m = (t.width - src.width) / 2;
    tc.drawImage(src, m, m); oc.drawImage(t, -m + dx, -m + dy); oc.filter = 'none'; oc.globalCompositeOperation = 'destination-in'; oc.drawImage(src, 0, 0);
    c.globalAlpha = op; c.drawImage(o, pad, pad); c.globalAlpha = 1; };
  if (IG.on) inner(IG.color, px(IG.size), 0, 0, IG.op / 100);
  if (B.on) { const d = px(B.size), dp = clamp(B.depth / 100, 0, 1); inner(B.hi, d * 0.6, d, d, dp * 0.9); inner(B.sh, d * 0.6, -d, -d, dp * 0.8); }
  if (S.on && S.pos === 'inside') {                    // inside stroke: the shape minus the shape shrunk by the stroke width
    const o = imSil(src, S.color, 0), oc = o.getContext('2d'), er = imCanvas(src.width, src.height), ec = er.getContext('2d'), r = px(S.size), n = Math.max(16, Math.min(48, Math.ceil(r * 2)));
    ec.drawImage(src, 0, 0); ec.globalCompositeOperation = 'destination-in'; for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; ec.drawImage(src, r * Math.cos(a), r * Math.sin(a)); }
    oc.globalCompositeOperation = 'destination-out'; oc.drawImage(er, 0, 0); c.globalAlpha = S.op / 100; c.drawImage(o, pad, pad); c.globalAlpha = 1; }
  imStyleCache.set(src, { sig, cv: out }); return out;
}
function imClipBase(L) { let i = IM.layers.indexOf(L) - 1; while (i >= 0 && IM.layers[i].clip) i--; return i >= 0 ? IM.layers[i] : null; }
function imComposite(target, withPreview = true) {
  const c = target.getContext('2d');
  c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1; c.globalCompositeOperation = 'source-over'; c.clearRect(0, 0, target.width, target.height);
  for (const L of IM.layers) {
    if (!L.visible || L.opacity <= 0) continue;
    const src = imStyled(L, withPreview && IM.prev && IM.prev.id === L.id ? IM.prev.cv : L.cv);
    const base = L.clip ? imClipBase(L) : null;
    if (base) {                                       // clipping mask: this layer, kept only where the layer below has pixels
      const t = IM.clipC && IM.clipC.width === target.width && IM.clipC.height === target.height ? IM.clipC : (IM.clipC = imCanvas(target.width, target.height)), tc = t.getContext('2d');
      tc.setTransform(1, 0, 0, 1, 0, 0); tc.globalCompositeOperation = 'source-over'; tc.clearRect(0, 0, t.width, t.height);
      tc.setTransform(imMatrix(L)); tc.drawImage(src, -src.width / 2, -src.height / 2);
      tc.globalCompositeOperation = 'destination-in'; tc.setTransform(imMatrix(base)); tc.drawImage(base.cv, -base.cv.width / 2, -base.cv.height / 2);
      c.save(); c.globalAlpha = L.opacity / 100; c.globalCompositeOperation = L.blend || 'source-over'; c.setTransform(1, 0, 0, 1, 0, 0); c.drawImage(t, 0, 0); c.restore();
      continue;
    }
    c.save(); c.globalAlpha = L.opacity / 100; c.globalCompositeOperation = L.blend || 'source-over';
    c.setTransform(imMatrix(L)); c.drawImage(src, -src.width / 2, -src.height / 2); c.restore();
  }
  return target;
}
function imFlatten() { return imComposite(imCanvas(IM.doc.w, IM.doc.h), false); }
let imChecker = null;
function imFit(force = true) {
  if (!IM.doc) return;
  const vw = imView.clientWidth || 800, vh = imView.clientHeight || 600;
  if (!force && IM.view.fitted) return;
  const z = Math.min((vw - 48) / IM.doc.w, (vh - 48) / IM.doc.h, 4);
  IM.view = { z, ox: (vw - IM.doc.w * z) / 2, oy: (vh - IM.doc.h * z) / 2, fitted: true };
  imPaintZoom();
}
function imZoomAt(f, sx, sy) {
  if (!IM.doc) return;
  const v = IM.view, z = clamp(v.z * f, 0.02, 32);
  if (sx == null) { sx = imView.clientWidth / 2; sy = imView.clientHeight / 2; }
  v.ox = sx - (sx - v.ox) * z / v.z; v.oy = sy - (sy - v.oy) * z / v.z; v.z = z; v.fitted = false; imPaintZoom();
}
function imPaintZoom() { $('#im-zoom').textContent = Math.round(IM.view.z * 100) + '%'; }
const imToDoc = (cx, cy) => { const r = imView.getBoundingClientRect(); return { x: (cx - r.left - IM.view.ox) / IM.view.z, y: (cy - r.top - IM.view.oy) / IM.view.z }; };
const imToScr = (x, y) => ({ x: x * IM.view.z + IM.view.ox, y: y * IM.view.z + IM.view.oy });
function imCorners(L) {        // the layer box (and its 8 handles) in document coordinates
  const M = imMatrix(L), w = L.cv.width / 2, h = L.cv.height / 2, P = (u, v) => M.transformPoint(new DOMPoint(u * w, v * h));
  return { M, c: P(0, 0), pts: [P(-1, -1), P(1, -1), P(1, 1), P(-1, 1)],
    hs: [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]].map(([u, v]) => ({ u, v, p: P(u, v) })) };
}
function imDraw() {
  const dpr = window.devicePixelRatio || 1, w = imView.clientWidth, h = imView.clientHeight;
  if (imCv.width !== Math.round(w * dpr) || imCv.height !== Math.round(h * dpr)) { imCv.width = Math.round(w * dpr); imCv.height = Math.round(h * dpr); }
  const x = imX; x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, imCv.width, imCv.height);
  $('#im-empty').classList.toggle('hidden', !!IM.doc);
  if (!IM.doc) return;
  if (IM.dirty) { if (IM.comp.width !== IM.doc.w || IM.comp.height !== IM.doc.h) IM.comp = imCanvas(IM.doc.w, IM.doc.h); imComposite(IM.comp); IM.dirty = false; imLayerThumbs(); }
  const v = IM.view;
  x.setTransform(dpr, 0, 0, dpr, 0, 0);
  // transparent areas show a checkerboard
  if (!imChecker) { const c = imCanvas(16, 16), cx = c.getContext('2d'); cx.fillStyle = '#ffffff'; cx.fillRect(0, 0, 16, 16); cx.fillStyle = '#cdcdd2'; cx.fillRect(0, 0, 8, 8); cx.fillRect(8, 8, 8, 8); imChecker = x.createPattern(c, 'repeat'); }
  x.fillStyle = imChecker; x.fillRect(v.ox, v.oy, IM.doc.w * v.z, IM.doc.h * v.z);
  x.save(); x.imageSmoothingEnabled = v.z < 2; x.translate(v.ox, v.oy); x.scale(v.z, v.z); x.drawImage(IM.comp, 0, 0); x.restore();
  x.strokeStyle = '#000'; x.lineWidth = 1; x.strokeRect(v.ox - 0.5, v.oy - 0.5, IM.doc.w * v.z + 1, IM.doc.h * v.z + 1);
  if (IM.flash) {                                            // a piece just cut / copied / cut out: a mint glow that fades in 1.4 s
    const FL = IM.flash, age = (performance.now() - FL.t0) / 1400, Lf = IM.layers.find(q => q.id === FL.id);
    if (age >= 1 || !Lf) IM.flash = null;
    else { x.save(); x.translate(v.ox, v.oy); x.scale(v.z, v.z); const mm = imMatrix(Lf); x.transform(mm.a, mm.b, mm.c, mm.d, mm.e, mm.f);
      x.globalAlpha = 0.55 * (1 - age) * (0.75 + 0.25 * Math.sin(age * Math.PI * 4)); x.drawImage(FL.tc, -FL.tc.width / 2, -FL.tc.height / 2); x.restore(); }
  }
  const ants = (performance.now() / 60) % 16;
  // selection: marching ants for rectangle / lasso, an outline of the mask for the subject finder
  if (IM.sel) {
    if (IM.sel.paths) {
      x.lineWidth = 1;
      for (const [col, off] of [['#000', 0], ['#fff', 8]]) {
        x.strokeStyle = col; x.setLineDash([8, 8]); x.lineDashOffset = -ants + off;
        for (const pth of IM.sel.paths) { x.beginPath(); pth.forEach((p, i) => { const s = imToScr(p.x, p.y); i ? x.lineTo(s.x, s.y) : x.moveTo(s.x, s.y); }); x.closePath(); x.stroke(); }
      }
      x.setLineDash([]);
    } else if (IM.sel.edge) {
      x.save(); x.imageSmoothingEnabled = false; x.translate(v.ox, v.oy); x.scale(v.z, v.z);
      x.globalAlpha = 0.9; x.drawImage(IM.sel.edge, 0, 0); x.restore();
    }
  }
  const d = IM.drag;
  if (d && d.kind === 'rect' && d.p1) {
    const a = imToScr(d.p0.x, d.p0.y), b = imToScr(d.p1.x, d.p1.y);
    x.setLineDash([6, 6]); x.lineDashOffset = -ants; x.strokeStyle = '#fff'; x.strokeRect(Math.min(a.x, b.x) + .5, Math.min(a.y, b.y) + .5, Math.abs(b.x - a.x), Math.abs(b.y - a.y)); x.setLineDash([]);
  }
  if (d && d.kind === 'ell' && d.p1) {                             // Ellipse select: the oval while you drag
    const a = imToScr(d.p0.x, d.p0.y), b = imToScr(d.p1.x, d.p1.y);
    x.setLineDash([6, 6]); x.lineDashOffset = -ants; x.strokeStyle = '#fff'; x.beginPath(); x.ellipse((a.x + b.x) / 2, (a.y + b.y) / 2, Math.abs(b.x - a.x) / 2, Math.abs(b.y - a.y) / 2, 0, 0, Math.PI * 2); x.stroke(); x.setLineDash([]);
  }
  if (d && d.kind === 'sep' && d.pts.length) {                    // Separate Layer: the mint line you draw inside the shape
    x.save(); x.lineCap = x.lineJoin = 'round'; x.lineWidth = Math.max(4, IM.sep.size * IM.view.z); x.strokeStyle = 'rgba(125,240,200,.6)'; x.beginPath();
    d.pts.forEach((q, i) => { const s2 = imToScr(q.x, q.y); i ? x.lineTo(s2.x, s2.y) : x.moveTo(s2.x, s2.y); }); if (d.pts.length === 1) { const s2 = imToScr(d.pts[0].x, d.pts[0].y); x.lineTo(s2.x + 0.1, s2.y); } x.stroke(); x.restore();
  }
  if (d && d.kind === 'mark' && d.pts.length > 1) {              // the rough mark: a soft magenta brush stroke
    x.save(); x.lineCap = x.lineJoin = 'round'; x.lineWidth = 10; x.strokeStyle = 'rgba(255,60,200,.45)'; x.beginPath();
    d.pts.forEach((q, i) => { const s2 = imToScr(q.x, q.y); i ? x.lineTo(s2.x, s2.y) : x.moveTo(s2.x, s2.y); }); x.stroke(); x.restore();
  }
  if (IM.tool === 'refine' && IM.ref) imDrawRefine(x, d);
  if (IM.poly && IM.poly.pts.length) {                         // polygon in progress: points + rubber band to the mouse
    const P = IM.poly.pts.map(q => imToScr(q.x, q.y));
    x.save(); x.strokeStyle = '#4dd2ff'; x.lineWidth = 1.5; x.beginPath(); P.forEach((q, i) => i ? x.lineTo(q.x, q.y) : x.moveTo(q.x, q.y));
    if (IM.mouse && IM.tool === 'poly') { const m2 = imToScr(IM.mouse.x, IM.mouse.y); x.lineTo(m2.x, m2.y); }
    x.stroke(); P.forEach((q, i) => { x.fillStyle = i ? '#fff' : '#4dd2ff'; x.fillRect(q.x - 4, q.y - 4, 8, 8); x.strokeStyle = '#1b5f86'; x.strokeRect(q.x - 4, q.y - 4, 8, 8); }); x.restore();
  }
  if (IM.pen && IM.pen.pts.length) {                          // pen path in progress: the curve, its points and the handles
    const P = IM.pen.pts, S2 = q => q && imToScr(q.x, q.y), Q = P.map(q => ({ ...S2(q), hi: S2(q.hi), ho: S2(q.ho) }));
    x.save(); x.lineWidth = 1.6; x.strokeStyle = '#4dd2ff'; x.beginPath(); imPenPath(x, Q, !!IM.pen.edit);
    if (!IM.pen.edit && IM.mouse && IM.tool === 'pen' && !(d && d.kind === 'pen')) { const m2 = imToScr(IM.mouse.x, IM.mouse.y), l = Q[Q.length - 1]; x.bezierCurveTo((l.ho || l).x, (l.ho || l).y, m2.x, m2.y, m2.x, m2.y); }
    x.stroke();
    Q.forEach((q, i) => { x.strokeStyle = 'rgba(255,255,255,.75)'; x.lineWidth = 1;
      for (const h of [q.hi, q.ho]) if (h) { x.beginPath(); x.moveTo(q.x, q.y); x.lineTo(h.x, h.y); x.stroke(); x.beginPath(); x.arc(h.x, h.y, 4, 0, 7); x.fillStyle = '#ffd166'; x.fill(); x.strokeStyle = '#7a5a00'; x.stroke(); x.strokeStyle = 'rgba(255,255,255,.75)'; }
      x.fillStyle = i ? '#fff' : '#4dd2ff'; x.fillRect(q.x - 4, q.y - 4, 8, 8); x.strokeStyle = '#1b5f86'; x.strokeRect(q.x - 4, q.y - 4, 8, 8); });
    x.restore();
  }
  if (d && d.kind === 'lasso' && d.pts.length > 1) {
    x.strokeStyle = '#fff'; x.setLineDash([6, 6]); x.lineDashOffset = -ants; x.beginPath();
    d.pts.forEach((p, i) => { const s = imToScr(p.x, p.y); i ? x.lineTo(s.x, s.y) : x.moveTo(s.x, s.y); }); x.stroke(); x.setLineDash([]);
  }
  if (d && d.kind === 'shape' && d.p1) {
    const a = imToScr(d.p0.x, d.p0.y), b = imToScr(d.p1.x, d.p1.y); x.strokeStyle = '#f2c14e'; x.setLineDash([4, 4]);
    x.strokeRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y)); x.setLineDash([]);
  }
  // the active layer's transform box
  const L = imLayer();
  if (L && L.visible && (IM.tool === 'move' || IM.editing === L.id)) {
    const C = imCorners(L), P = C.pts.map(p => imToScr(p.x, p.y));
    x.strokeStyle = '#4dd2ff'; x.lineWidth = 1.5; x.beginPath(); P.forEach((p, i) => i ? x.lineTo(p.x, p.y) : x.moveTo(p.x, p.y)); x.closePath(); x.stroke();
    if (IM.tool === 'move' && IM.showBox) {
      for (const hd of C.hs) { const s = imToScr(hd.p.x, hd.p.y); x.fillStyle = '#fff'; x.strokeStyle = '#1b5f86'; x.fillRect(s.x - 5, s.y - 5, 10, 10); x.strokeRect(s.x - 5, s.y - 5, 10, 10); }
      const c = imToScr(C.c.x, C.c.y); x.beginPath(); x.arc(c.x, c.y, 4, 0, Math.PI * 2); x.strokeStyle = '#4dd2ff'; x.stroke();
    }
  }
}
function imLoop() {
  if (!imActive()) { IM.looping = false; return; }
  IM.looping = true;
  try { imDraw(); if (IM.editing) imPlaceTa(); } catch (err) { console.error(err); }
  requestAnimationFrame(imLoop);
}

/* ---------------------------------------------------------------- selection */
function imSelMask() { const m = imCanvas(IM.doc.w, IM.doc.h); return m; }
function imSelSet(mask, paths) {      // finish a selection: bounding box + an outline to draw
  const W = mask.width, H = mask.height, d = mask.getContext('2d').getImageData(0, 0, W, H).data;
  let x0 = W, y0 = H, x1 = -1, y1 = -1, n = 0;
  const edge = paths ? null : new ImageData(W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4 + 3; if (d[i] < 128) continue;
    n++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    if (edge && (x === 0 || y === 0 || x === W - 1 || y === H - 1 || d[i - 4] < 128 || d[i + 4] < 128 || d[i - W * 4] < 128 || d[i + W * 4] < 128)) {
      const on = ((x + y) >> 2) & 1; edge.data[i - 3] = edge.data[i - 2] = edge.data[i - 1] = on ? 255 : 0; edge.data[i] = 255;
    }
  }
  if (!n) { IM.sel = null; imPanel(); return; }
  let ec = null; if (edge) { ec = imCanvas(W, H); ec.getContext('2d').putImageData(edge, 0, 0); }
  IM.sel = { mask, edge: ec, paths, bbox: { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 }, area: n };
  imPanel();
}
function imSelShape(drawPath, mode, poly) {   // mode: replace | add | sub
  const keep = mode !== 'replace' && IM.sel;
  const m = keep ? imClone(IM.sel.mask) : imSelMask(), c = m.getContext('2d');
  c.globalCompositeOperation = mode === 'sub' ? 'destination-out' : 'source-over'; c.fillStyle = '#fff';
  c.beginPath(); drawPath(c); c.fill();
  const paths = mode === 'sub' || (keep && !IM.sel.paths) ? null : (keep ? IM.sel.paths.concat([poly]) : [poly]);
  imSelSet(m, paths);
}
function imSelAll() { if (!IM.doc) return; const p = [{ x: 0, y: 0 }, { x: IM.doc.w, y: 0 }, { x: IM.doc.w, y: IM.doc.h }, { x: 0, y: IM.doc.h }]; imSelShape(c => c.rect(0, 0, IM.doc.w, IM.doc.h), 'replace', p); }
function imDeselect() { IM.sel = null; imPanel(); }
function imInvert() {
  if (!IM.doc) return;
  const m = imSelMask(), c = m.getContext('2d'); c.fillStyle = '#fff'; c.fillRect(0, 0, m.width, m.height);
  if (IM.sel) { c.globalCompositeOperation = 'destination-out'; c.drawImage(IM.sel.mask, 0, 0); }
  imSelSet(m, null);
}
/* the selection in a layer's own pixels (null = no selection = the whole layer) */
function imLayerMask(L) {
  if (!IM.sel) return null;
  const m = imCanvas(L.cv.width, L.cv.height), c = m.getContext('2d');
  c.setTransform(new DOMMatrix().translate(L.cv.width / 2, L.cv.height / 2).multiply(imMatrix(L).inverse()));
  c.drawImage(IM.sel.mask, 0, 0); return m;
}
function imMasked(L, fx, m) {         // (layer outside the selection) + (effect inside it)
  if (m === undefined) m = imLayerMask(L);
  if (!m) return fx;
  const out = imClone(L.cv), c = out.getContext('2d');
  c.globalCompositeOperation = 'destination-out'; c.drawImage(m, 0, 0);
  const f2 = imClone(fx), c2 = f2.getContext('2d'); c2.globalCompositeOperation = 'destination-in'; c2.drawImage(m, 0, 0);
  c.globalCompositeOperation = 'source-over'; c.drawImage(f2, 0, 0); return out;
}

/* ---------------------------------------------------------------- area effects */
function imPixelLayer(L) {            // effects work on pixels: a text / shape layer becomes an image layer
  if (L.type === 'image') return L;
  L.type = 'image'; delete L.t; delete L.sh; L.name += ' (pixels)'; imMsg('That layer was turned into pixels so the effect could be applied.');
  return L;
}
function imRgbHsl(r, g, b) { r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2; if (mx === mn) return [0, 0, l];
  const d = mx - mn, s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn); let h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; return [h / 6, s, l]; }
function imHslRgb(h, s, l) { if (!s) return [l * 255, l * 255, l * 255]; const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p2 = 2 * l - q, f = t => { t = (t + 1) % 1; return t < 1 / 6 ? p2 + (q - p2) * 6 * t : t < 0.5 ? q : t < 2 / 3 ? p2 + (q - p2) * (2 / 3 - t) * 6 : p2; };
  return [f(h + 1 / 3) * 255, f(h) * 255, f(h - 1 / 3) * 255]; }
function imFxCanvas(src, kind, P) {
  const out = imCanvas(src.width, src.height), c = out.getContext('2d');
  if (kind === 'blur') {               // edges are clamped (no see-through rim around a blurred photo)
    const pd = Math.ceil(P.r * 2.5), t = imCanvas(src.width + 2 * pd, src.height + 2 * pd), tc = t.getContext('2d');
    tc.drawImage(src, 0, 0, t.width, t.height); tc.clearRect(pd, pd, src.width, src.height); tc.drawImage(src, pd, pd);
    c.filter = `blur(${P.r}px)`; c.drawImage(t, -pd, -pd); c.filter = 'none';
    c.globalCompositeOperation = 'destination-in'; c.drawImage(src, 0, 0); c.globalCompositeOperation = 'source-over';   // keep the layer's own shape
  }
  else if (kind === 'mosaic') {
    const b = Math.max(2, Math.round(P.b)), w = Math.ceil(src.width / b), h = Math.ceil(src.height / b), t = imCanvas(w, h), tc = t.getContext('2d');
    tc.imageSmoothingEnabled = true; tc.drawImage(src, 0, 0, w, h); c.imageSmoothingEnabled = false; c.drawImage(t, 0, 0, w * b, h * b);
  } else if (kind === 'hsb') {
    c.filter = `hue-rotate(${P.h}deg) saturate(${100 + P.s}%) brightness(${100 + P.v}%)`; c.drawImage(src, 0, 0); c.filter = 'none';
  } else if (kind === 'recolor') {
    // Natural recolour: every pixel keeps its own lightness (so shadows, highlights, pores and folds stay), only its hue and
    // colourfulness move to the target. In HSL: H = target, S = blend towards the target's, L untouched (plus an optional lift).
    c.drawImage(src, 0, 0); const id = c.getImageData(0, 0, out.width, out.height), d = id.data, [tr, tg, tb] = hexRGB(P.color), th = imRgbHsl(tr, tg, tb), a = P.amt, sk = P.sat / 100, lv = P.light / 100;
    for (let i = 0; i < d.length; i += 4) { if (!d[i + 3]) continue; const hsl = imRgbHsl(d[i], d[i + 1], d[i + 2]);
      const s2 = clamp(Math.max(hsl[1] * 0.55, th[1] * (0.35 + 0.65 * (1 - Math.abs(2 * hsl[2] - 1)))) * sk, 0, 1), l2 = clamp(hsl[2] + lv * (lv > 0 ? 1 - hsl[2] : hsl[2]), 0, 1), rgb = imHslRgb(th[0], s2, l2);
      d[i] += (rgb[0] - d[i]) * a; d[i + 1] += (rgb[1] - d[i + 1]) * a; d[i + 2] += (rgb[2] - d[i + 2]) * a; }
    c.putImageData(id, 0, 0);
  }
  return out;
}
const imLayerScale = L => Math.max(0.01, Math.sqrt(Math.abs(L.sx * L.sy)));
function imFxParams(L) {             // intensity 1-100 -> blur radius / block size in the layer's own pixels
  const big = Math.max(L.cv.width, L.cv.height), a = IM.fx.amt / 100;
  return { r: Math.max(0.5, a * a * big * 0.06 + a * 6), b: Math.max(2, a * big * 0.08), h: IM.fx.h, s: IM.fx.s, v: IM.fx.v,
    color: IM.fx.rc || '#3fbf4a', amt: (IM.fx.ra == null ? 100 : IM.fx.ra) / 100, sat: IM.fx.rs == null ? 100 : IM.fx.rs, light: IM.fx.rl || 0 };
}
function imFxPreview() {
  const L = imLayer(); if (!L || !IM.doc) { IM.prev = null; return; }
  const k = IM.fx.kind;
  if (k === 'hsb' && !IM.fx.h && !IM.fx.s && !IM.fx.v) { IM.prev = null; imChanged(false); return; }
  if (L.type !== 'image' && !IM.prevOk) { IM.prev = null; imChanged(false); $('#im-fx-note').textContent = 'Apply turns this text / shape into pixels'; }
  const src = L.cv;
  IM.prev = { id: L.id, cv: imMasked(L, imFxCanvas(src, k, imFxParams(L))) };
  $('#im-fx-note').textContent = IM.sel ? 'preview: inside the selection' : 'preview: whole layer (no selection)';
  imChanged(false);
}
function imFxApply() {
  const L = imLayer(); if (!L) return imMsg('Pick a layer first.');
  if (!IM.prev || IM.prev.id !== L.id) imFxPreview();
  if (!IM.prev) return;
  imPush(); imPixelLayer(L); L.cv = IM.prev.cv; IM.prev = null; imChanged();
  imMsg('Effect applied' + (IM.sel ? ' to the selection.' : ' to the whole layer.'));
}
function imFxCancel() { IM.prev = null; IM.fx.h = IM.fx.s = IM.fx.v = 0; imChanged(); }
function imCensor(kind) {
  if (!IM.doc) return;
  if (!IM.sel) return imMsg('Select an area first (Rectangle or Lasso), then click ' + (kind === 'bar' ? 'Black bar.' : 'Pixelate.'));
  const b = IM.sel.bbox;
  if (kind === 'bar') {               // a new black layer exactly over the selection (you can still move it)
    const c = imCanvas(b.w, b.h), x = c.getContext('2d');
    x.drawImage(IM.sel.mask, -b.x, -b.y); x.globalCompositeOperation = 'source-in'; x.fillStyle = '#000'; x.fillRect(0, 0, b.w, b.h);
    imPush(); imAdd(imNewLayer('image', { name: 'Black bar', cv: c, x: b.x + b.w / 2, y: b.y + b.h / 2 }));
    return imMsg('Black bar added as its own layer.');
  }
  const L = imLayer(); if (!L) return imMsg('Pick the layer to pixelate.');
  imPush(); imPixelLayer(L);
  const blk = Math.max(6, Math.round(Math.min(b.w, b.h) / 9) / imLayerScale(L));
  L.cv = imMasked(L, imFxCanvas(L.cv, 'mosaic', { b: blk })); IM.prev = null; imChanged();
  imMsg('Selection pixelated.');
}
function imEraseSel() {
  const L = imLayer(); if (!L || !IM.sel) return;
  imPush(); imPixelLayer(L);
  const m = imLayerMask(L), out = imClone(L.cv), c = out.getContext('2d'); c.globalCompositeOperation = 'destination-out'; c.drawImage(m, 0, 0);
  L.cv = out; imChanged(); imMsg('Erased: the selected part of “' + L.name + '” is transparent now (the checkerboard). Ctrl+Z brings it back.');
}
/* Layer via Copy (Ctrl+J) / Layer via Cut (Ctrl+Shift+J), like Photoshop. The new layer is picked, the selection goes, the Move
   tool is on so it can be dragged away at once, and the new piece glows for a moment so you see what was made. */
function imCopySel(cut) {
  const L = imLayer(); if (!L) return imMsg('Pick a layer first.');
  const m = IM.sel ? imLayerMask(L) : null;
  if (cut && !m) return imMsg('Select something first (Marquee, Lasso, Selection Brush, Select Subject), then Cut to new layer.');
  imPush();
  if (cut) imPixelLayer(L);
  let cv = imClone(L.cv);
  if (m) { const c = cv.getContext('2d'); c.globalCompositeOperation = 'destination-in'; c.drawImage(m, 0, 0); }
  if (cut) { const out = imClone(L.cv), c2 = out.getContext('2d'); c2.globalCompositeOperation = 'destination-out'; c2.drawImage(m, 0, 0); L.cv = out; }
  const N = { ...L, id: 'L' + (++IM.seq), name: L.name + (m ? (cut ? ' (cut)' : ' (selection)') : ' copy'), cv, t: L.t && JSON.parse(JSON.stringify(L.t)), sh: L.sh && JSON.parse(JSON.stringify(L.sh)) };
  if (m) { N.type = 'image'; delete N.t; delete N.sh; }
  imAdd(N, L.id);
  if (m) { IM.sel = null; imSetTool('move'); IM.showBox = true; }
  imFlash(N);
  imMsg(m ? (cut ? `Cut to a new layer (“${N.name}”, selected). Drag it away with the Move tool: the hole it left in “${L.name}” shows the checkerboard.`
                 : `Copied to a new layer (“${N.name}”, selected, on top of the original). Drag it with the Move tool, or hide the original to see it alone.`)
          : `Layer duplicated: “${N.name}”.`);
}
/* the new piece of a cut / copy / cut-out glows mint for a moment */
function imFlash(N) {
  if (!N || !N.cv) return;
  const tc = imCanvas(N.cv.width, N.cv.height), c = tc.getContext('2d'); c.drawImage(N.cv, 0, 0); c.globalCompositeOperation = 'source-in'; c.fillStyle = '#6ef0d0'; c.fillRect(0, 0, tc.width, tc.height);
  IM.flash = { id: N.id, tc, t0: performance.now() };
}


/* ---------------------------------------------------------------- fonts in the fonts/ folder (yours, or free ones Kiru fetched on a click) */
const PC_FONTS = [];                              // the fonts installed on this PC (by family name)
function imFontOptions() {
  const o = f => `<option value="${esc(f)}" style="font-family:'${esc(f)}'">${esc(f)}</option>`, kiru = IM_FONTS.filter((f, i, A) => A.indexOf(f) === i);
  const pc = PC_FONTS.filter(f => !kiru.includes(f));
  const h = `<optgroup label="Kiru">${kiru.map(o).join('')}</optgroup>` + (pc.length ? `<optgroup label="On this PC (${pc.length})">${pc.map(o).join('')}</optgroup>` : '');
  ['#im-t-font', '#go-t-font', '#tl-t-font'].forEach(q => { const el = $(q); if (el && el.options.length) { const v = el.value; el.innerHTML = h; if (v) { if (![...el.options].some(x => x.value === v)) el.insertAdjacentHTML('afterbegin', o(v)); el.value = v; } } });
  fontBtns();
}
/* ---- every font installed on the PC: used by name, with its file as a back-up (the export draws text in this page, so it matches) */
fetch('/api/fonts/system').then(r => r.json()).then(j => {
  const css = (j.fonts || []).map(f => { const n = f.family.replace(/"/g, ''), F = f.faces || [];
    return F.length > 1 ? F.map(([i, w, it]) => `@font-face{font-family:"${n}";font-weight:${w};font-style:${it ? 'italic' : 'normal'};src:url("/api/fonts/sys/${i}");font-display:swap}`).join('\n')
      : `@font-face{font-family:"${n}";src:local("${n}"),url("/api/fonts/sys/${f.i}");font-display:swap}`; }).join('\n');
  const st = document.createElement('style'); st.id = 'pc-fonts'; st.textContent = css; document.head.appendChild(st);
  for (const f of j.fonts || []) if (!PC_FONTS.includes(f.family)) PC_FONTS.push(f.family);
  imFontOptions(); fontsRedraw();
}).catch(() => {});
/* ---- the Font library: search everything on this PC and in Kiru, and get free Google Fonts in one click */
const FONT_LIB = {
  'Display': ['Bebas Neue', 'Anton', 'Oswald', 'League Gothic', 'Fjalla One', 'Archivo Black', 'Teko', 'Big Shoulders Display', 'Barlow Condensed', 'Saira Condensed', 'Alfa Slab One', 'Bungee', 'Black Han Sans', 'Dela Gothic One', 'Rubik Mono One', 'Monoton', 'Bowlby One', 'Ultra', 'Passion One', 'Squada One'],
  'Bold sans': ['Montserrat', 'Poppins', 'Inter', 'Rubik', 'Outfit', 'Sora', 'Manrope', 'Kanit', 'Lexend', 'Plus Jakarta Sans', 'Work Sans', 'DM Sans', 'Urbanist', 'Space Grotesk', 'Syne', 'Unbounded', 'Chakra Petch', 'Exo 2', 'Titillium Web', 'Heebo'],
  'Serif': ['Playfair Display', 'Cinzel', 'Cormorant Garamond', 'DM Serif Display', 'Abril Fatface', 'Bodoni Moda', 'Libre Baskerville', 'Merriweather', 'Lora', 'Prata', 'Yeseva One', 'Marcellus', 'Cinzel Decorative', 'EB Garamond', 'Crimson Pro', 'Fraunces', 'Instrument Serif', 'Gloock', 'Noto Serif JP', 'Shippori Mincho'],
  'Script': ['Pacifico', 'Dancing Script', 'Great Vibes', 'Satisfy', 'Kaushan Script', 'Sacramento', 'Parisienne', 'Allura', 'Yellowtail', 'Mr Dafoe', 'Alex Brush', 'Monsieur La Doulaise', 'Pinyon Script', 'Lobster', 'Cookie', 'Damion', 'Marck Script', 'Homemade Apple', 'Caveat', 'Rock Salt'],
  'Marker & comic': ['Permanent Marker', 'Bangers', 'Luckiest Guy', 'Creepster', 'Comic Neue', 'Patrick Hand', 'Gochi Hand', 'Shadows Into Light', 'Indie Flower', 'Amatic SC', 'Chewy', 'Fredoka', 'Baloo 2', 'Sniglet', 'Bubblegum Sans', 'Titan One', 'Lilita One', 'Knewave', 'Nosifer', 'Rubik Glitch'],
  'Tech & retro': ['Orbitron', 'Russo One', 'Press Start 2P', 'Staatliches', 'Righteous', 'Audiowide', 'Michroma', 'Major Mono Display', 'VT323', 'Silkscreen', 'Share Tech Mono', 'Space Mono', 'Turret Road', 'Rajdhani', 'Oxanium', 'Bungee Shade', 'Black Ops One', 'Wallpoet', 'Syncopate', 'Zen Dots'],
  'Japanese / Korean / Chinese': ['Noto Sans JP', 'M PLUS Rounded 1c', 'Dela Gothic One', 'Reggae One', 'RocknRoll One', 'Zen Antique', 'Kaisei Decol', 'Yusei Magic', 'Rampart One', 'DotGothic16', 'Noto Sans KR', 'Black Han Sans', 'Do Hyeon', 'Jua', 'Noto Sans SC', 'ZCOOL KuaiLe', 'Ma Shan Zheng', 'Zhi Mang Xing', 'Noto Serif SC', 'Kosugi Maru'] };
const FL = { tab: 'pc', target: null, cat: 'Display', busy: {}, css: new Set() };
function fontBtns() {                                 // an "Aa" button next to each font menu: opens the library for that menu
  for (const q of ['#im-t-font', '#go-t-font', '#tl-t-font']) { const el = $(q); if (!el || el.nextElementSibling && el.nextElementSibling.classList.contains('fontbtn')) continue;
    el.insertAdjacentHTML('afterend', `<button class="btn sm fontbtn" data-fl="${q}" title="Font library: every font on this PC, and free fonts to download">Aa&hellip;</button>`); }
}
document.addEventListener('click', e => { const b = e.target.closest('.fontbtn'); if (!b) return; e.preventDefault(); FL.target = b.dataset.fl; flOpen(); });
function flOpen() { $('#fontlib').classList.remove('hidden'); $('#fl-q').value = ''; flPaint(); setTimeout(() => $('#fl-q').focus(), 50); }
$('#fl-close').onclick = () => $('#fontlib').classList.add('hidden');
$('#fontlib').addEventListener('click', e => { if (e.target.id === 'fontlib') $('#fontlib').classList.add('hidden'); });
$('#fl-tab').onclick = e => { const b = e.target.closest('button'); if (!b) return; FL.tab = b.dataset.v; $('#fl-tab').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); flPaint(); };
$('#fl-q').addEventListener('input', () => flPaint()); $('#fl-sample').addEventListener('input', () => flPaint());
$('#fl-cats').onclick = e => { const b = e.target.closest('button'); if (!b) return; FL.cat = b.dataset.c; flPaint(); };
function flHave(f) { return IM_FONTS.includes(f) || PC_FONTS.includes(f); }
function flPaint() {
  const q = $('#fl-q').value.trim().toLowerCase(), smp = $('#fl-sample').value.trim() || 'Ag The quick fox', cur = FL.target && $(FL.target) ? $(FL.target).value : '';
  $('#fl-cats').classList.toggle('hidden', FL.tab !== 'get'); $('#fl-net').classList.toggle('hidden', FL.tab !== 'get');
  let list;
  if (FL.tab === 'get') {
    $('#fl-cats').innerHTML = Object.keys(FONT_LIB).map(c => `<button data-c="${c}" class="${c === FL.cat ? 'on' : ''}">${c}</button>`).join('');
    list = q ? [...new Set(Object.values(FONT_LIB).flat())].filter(f => f.toLowerCase().includes(q)) : FONT_LIB[FL.cat];
    if (q && !list.some(f => f.toLowerCase() === q)) list = [...list, $('#fl-q').value.trim().replace(/\b\w/g, c => c.toUpperCase())];
    const need = list.filter(f => !flHave(f) && !FL.css.has(f));            // (previews of fonts not here yet: straight from Google Fonts)
    if (need.length) { need.forEach(f => FL.css.add(f)); const l = document.createElement('link'); l.rel = 'stylesheet';
      l.href = 'https://fonts.googleapis.com/css2?' + need.map(f => 'family=' + encodeURIComponent(f).replace(/%20/g, '+')).join('&') + '&display=swap&text=' + encodeURIComponent(smp + ' ' + need.join(''));
      document.head.appendChild(l); }
  } else list = (FL.tab === 'pc' ? PC_FONTS : IM_FONTS.filter((f, i, A) => A.indexOf(f) === i)).filter(f => !q || f.toLowerCase().includes(q));
  $('#fl-count').textContent = FL.tab === 'pc' ? `${PC_FONTS.length} fonts on this PC` : FL.tab === 'kiru' ? `${IM_FONTS.length} fonts in Kiru` : 'free, from Google Fonts';
  const show = list.slice(0, 300);
  $('#fl-grid').innerHTML = show.map(f => { const have = flHave(f), busy = FL.busy[f];
    return `<div class="fl-tile${f === cur ? ' on' : ''}" data-f="${esc(f)}" data-have="${have ? 1 : 0}"><div class="s" style="font-family:'${esc(f)}',sans-serif">${esc(smp)}</div>` +
      `<div class="n"><b>${esc(f)}</b>${FL.tab === 'get' ? (have ? '<span class="tagc">in Kiru</span>' : `<button class="btn sm primary" data-get="${esc(f)}"${busy ? ' disabled' : ''}>${busy ? 'Getting\u2026' : 'Get'}</button>`) : ''}</div></div>`; }).join('') +
    (list.length > show.length ? `<div class="sub" style="grid-column:1/-1">${list.length - show.length} more: type to narrow it down.</div>` : '') + (!list.length ? '<div class="sub">No font with that name.</div>' : '');
}
async function flUse(f) {
  const el = FL.target && $(FL.target); if (!el) return;
  try { await document.fonts.load(`40px "${f}"`); } catch (e) {}
  if (![...el.options].some(x => x.value === f)) el.insertAdjacentHTML('afterbegin', `<option value="${esc(f)}">${esc(f)}</option>`);
  el.value = f; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }));
  setTimeout(() => { el.dispatchEvent(new Event('change', { bubbles: true })); }, 400);           // (once more when the font has surely arrived)
  $('#fontlib').classList.add('hidden');
}
$('#fl-grid').addEventListener('click', async e => {
  const g = e.target.closest('[data-get]');
  if (g) { e.stopPropagation(); const fam = g.dataset.get; FL.busy[fam] = true; flPaint();
    try { const r = await fetch('/api/fonts/install', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ family: fam }) }), j = await r.json();
      if (!r.ok) throw new Error(j.error || 'failed'); await imFontAdd(j.fonts); toast(`<b>${esc(fam)}</b> is in Kiru now (it works offline from here on).`, 'ok'); }
    catch (er) { toast(esc(er.message), 'bad'); }
    delete FL.busy[fam]; flPaint(); return; }
  const t = e.target.closest('.fl-tile'); if (!t) return;
  if (t.dataset.have !== '1') { toast('Click <b>Get</b> first: that font is not in Kiru yet.', 'bad'); return; }
  flUse(t.dataset.f);
});
function imFontKnow(fam) { if (fam && !IM_FONTS.includes(fam)) { IM_FONTS.push(fam); imFontOptions(); } }
async function imFontAdd(list) {
  for (const f of list || []) {
    try { const ff = new FontFace(f.family, `url("${f.url}")`, { weight: f.weight || '400' }); await ff.load(); document.fonts.add(ff); if (!IM_FONTS.includes(f.family)) IM_FONTS.push(f.family); } catch (e) { /* a broken file: skip it */ }
  }
  imFontOptions();
}
fetch('/api/fonts').then(r => r.json()).then(j => imFontAdd(j.fonts)).catch(() => {});

