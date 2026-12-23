/* ---------------------------------------------------------------- Template from reference: a finished poster -> layers you can refill */
const IM_TPL_FALLBACK = { condensed: 'Impact', 'bold-sans': 'Arial Black', sans: 'Arial', serif: 'Georgia', slab: 'Georgia', script: 'Comic Sans MS', marker: 'Comic Sans MS', tech: 'Verdana' };
const imLoadCv = src => new Promise((res, rej) => { const i = new Image(); i.onload = () => { const c = imCanvas(i.naturalWidth, i.naturalHeight); c.getContext('2d').drawImage(i, 0, 0); res(c); }; i.onerror = () => rej(new Error('picture could not be read')); i.src = src; });
function imAlphaBox(cv) {                       // where the picture actually has pixels
  const w = cv.width, h = cv.height, d = cv.getContext('2d').getImageData(0, 0, w, h).data; let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 24) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}
function imPhCanvas(cut) {                      // the subject's outline as a grey "Drop image here" spot
  const c = imCanvas(cut.width, cut.height), x = c.getContext('2d'), W = c.width, H = c.height;
  x.drawImage(cut, 0, 0); x.globalCompositeOperation = 'source-in';
  const g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#46506a'); g.addColorStop(1, '#262c3c'); x.fillStyle = g; x.fillRect(0, 0, W, H);
  x.globalCompositeOperation = 'source-atop'; x.globalAlpha = 0.09; x.strokeStyle = '#fff'; x.lineWidth = Math.max(2, W / 50);
  for (let k = -H; k < W; k += Math.max(14, W / 10)) { x.beginPath(); x.moveTo(k, H); x.lineTo(k + H, 0); x.stroke(); }
  x.globalAlpha = 1;
  const d = cut.getContext('2d').getImageData(0, 0, W, H).data; let best = [0, Math.round(H * 0.6), 0];        // the widest row: the words go there
  for (let y = Math.round(H * 0.3); y < H * 0.88; y += Math.max(1, Math.round(H / 60))) { let a = -1, b = -1; for (let px = 0; px < W; px += 2) if (d[(y * W + px) * 4 + 3] > 128) { if (a < 0) a = px; b = px; } if (b - a > best[0]) best = [b - a, y, (a + b) / 2]; }
  const fs = Math.max(14, Math.min(W / 9, best[0] / 8.5)); x.font = `700 ${fs}px "Segoe UI", Arial, sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillStyle = '#7df0c8'; x.fillText(T('Drop image here'), best[2] || W / 2, best[1]);
  x.font = `500 ${fs * 0.5}px "Segoe UI", Arial, sans-serif`; x.fillStyle = 'rgba(255,255,255,.72)'; x.fillText(T('or double-click'), best[2] || W / 2, best[1] + fs * 0.95);
  return c;
}
function imTplPlace(L) {                        // put the letters (not the box around them) exactly where the reference had them
  const g = L.tpl, b = imAlphaBox(L.cv); if (!g || !b) return;
  const ox = (b.x + b.w / 2 - L.cv.width / 2) * L.sx, oy = (b.y + b.h / 2 - L.cv.height / 2) * L.sy, a = (L.rot || 0) * Math.PI / 180;
  L.x = g.x - (ox * Math.cos(a) - oy * Math.sin(a)); L.y = g.y - (ox * Math.sin(a) + oy * Math.cos(a));         // (a slanted line: the offset turns with it)
}
/* The reference's treatment of its subject, applied to YOUR picture: its print colours (a gradient map laid over your picture's
   light and dark, with the same share of each colour), its stipple / dither, its grain. lk comes from the analysis. */
function imTplLook(cv, lk) {
  if (!lk || !(lk.palette || lk.grain > 0.05)) return cv;
  const o = imClone(cv), x = o.getContext('2d'), id = x.getImageData(0, 0, o.width, o.height), d = id.data, n = d.length / 4;
  let seed = 12345; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  if (lk.palette && lk.palette.length >= 2) {
    const hist = new Float64Array(256); let tot = 0;
    for (let i = 0; i < n; i++) if (d[i * 4 + 3] > 8) { hist[Math.round(d[i * 4] * 0.299 + d[i * 4 + 1] * 0.587 + d[i * 4 + 2] * 0.114)]++; tot++; }
    const cdf = new Float64Array(256); let acc = 0; for (let v = 0; v < 256; v++) { acc += hist[v]; cdf[v] = (acc - hist[v] / 2) / Math.max(1, tot); }
    const P = lk.palette.map(q => hexRGB(q.color)), sh = lk.palette.map(q => q.share), sum = sh.reduce((a, b) => a + b, 0), pos = []; let c0 = 0;
    for (const w of sh) { pos.push((c0 + w / 2) / sum); c0 += w; }                       // where each colour sits along dark -> light
    for (let i = 0; i < n; i++) { const j = i * 4; if (d[j + 3] <= 8) continue;
      let r = cdf[Math.round(d[j] * 0.299 + d[j + 1] * 0.587 + d[j + 2] * 0.114)], k = 0;
      if (lk.dither) r += (rnd() - 0.5) * 0.3;                                             // stipple: neighbouring colours sprinkle into each other
      while (k < pos.length - 2 && r > pos[k + 1]) k++;
      let t = clamp((r - pos[k]) / Math.max(1e-6, pos[k + 1] - pos[k]), 0, 1); if (lk.dither) t = t < 0.5 ? 0 : 1;
      d[j] = P[k][0] + (P[k + 1][0] - P[k][0]) * t; d[j + 1] = P[k][1] + (P[k + 1][1] - P[k][1]) * t; d[j + 2] = P[k][2] + (P[k + 1][2] - P[k][2]) * t; }
  }
  if (lk.grain > 0.05) { const amp = lk.grain * 46; for (let i = 0; i < n; i++) { const j = i * 4; if (d[j + 3] <= 8) continue; const g = (rnd() + rnd() - 1) * amp; d[j] += g; d[j + 1] += g; d[j + 2] += g; } }
  x.putImageData(id, 0, 0); return o;
}
const imTplLookText = lk => !lk ? '' : [lk.palette ? `${lk.palette.length}-colour print palette` : '', lk.dither ? 'stipple / dither' : '', lk.grain > 0.05 ? `grain ${Math.round(lk.grain * 100)}%` : ''].filter(Boolean).join(' \u00b7 ');
function imTplFit(L) {                          // size the font so the words are as wide as they were in the reference
  const g = L.tpl; if (!g) return;
  // the letters get the reference's HEIGHT from the font size, then its WIDTH by squeezing / stretching the layer a little
  // (so a line set in a narrower or wider font than yours still fills exactly the same box)
  L.sx = L.sy = 1;
  const fxKeep = [L.t.ol.on, L.t.sh.on, L.t.gl.on]; L.t.ol.on = L.t.sh.on = L.t.gl.on = false;        // measure the bare letters, not their outline / shadow
  for (let pass = 0; pass < 2; pass++) { L.tP = null; imRefresh(L); const b = imAlphaBox(L.cv); if (!b) return; L.t.size = clamp(Math.round(L.t.size * g.h / b.h), 6, 2000); }
  L.t.ls = 0; L.tP = null; imRefresh(L);
  { const b1 = imAlphaBox(L.cv), nch = (L.t.text.split('\n')[0] || '').length;                 // widely spaced type: letter-spacing, not stretched letters
    if (b1 && nch > 2 && g.w > b1.w * 1.08) { L.t.ls = Math.round(clamp((g.w - b1.w) / (nch - 1), 0, L.t.size * 1.2) * 10) / 10; L.tP = null; imRefresh(L); } }
  const b2 = imAlphaBox(L.cv); if (b2) { const kx = g.w / b2.w; if (kx < 0.5 || kx > 2) { L.t.size = clamp(Math.round(L.t.size * kx / clamp(kx, 0.5, 2)), 6, 2000); L.tP = null; imRefresh(L); } L.sx = clamp(g.w / (imAlphaBox(L.cv) || b2).w, 0.5, 2); }
  imTplPlace(L);
  if (fxKeep.some(Boolean)) { const cx = L.x, cy = L.y; [L.t.ol.on, L.t.sh.on, L.t.gl.on] = fxKeep; L.tP = null; imRefresh(L); L.x = cx; L.y = cy; }       // effects back on, the letters stay put
}
function imTplTextLayer(q, i) {                  // one line of the picture -> an ordinary text layer (font, size, colour, outline, shadow, glow, slant)
  const t = imTextDefaults(), m = q.match && q.match[0];
  t.text = q.text; t.font = q.font || IM_TPL_FALLBACK[q.look] || 'Arial'; t.bold = q.font ? /bold|black|heavy/i.test(m.style || '') || (q.bold && !/regular|book|light/i.test(m.style || '')) : !!q.bold;
  t.color = q.color; t.align = 'center'; t.size = Math.max(10, Math.round(q.h * 1.3));
  if (q.outline) t.ol = { on: true, w: Math.max(1, q.ol_w || Math.round(q.h * 0.06)), color: q.outline, pos: 'outside' };
  if (q.shadow) t.sh = { on: true, x: q.shadow.x, y: q.shadow.y, blur: q.shadow.blur, color: q.shadow.color, op: q.shadow.op };
  if (q.glow) t.gl = { on: true, size: q.glow.size, str: 2, color: q.glow.color };
  imFontKnow(t.font);
  const L = imNewLayer('text', { t, x: q.x, y: q.y, rot: q.rot || 0, name: 'Text \u00b7 ' + q.text.slice(0, 20), tpl: { ref: q.text, x: q.x, y: q.y, w: q.w, h: q.h, i } });
  imTplFit(L); return L;
}
/* Lettering that is really a logo (no font comes close, or it is slanted display type) stays a picture unless you say otherwise */
const imTplLogoLike = (q, H) => { const sc = q.match && q.match[0] ? q.match[0].score : 0; return sc < 0.36 || (q.ink_std > 20 && q.h >= 16 && sc < 0.66) ||          // (letters filled with a gradient, chrome or a texture are artwork)
  (sc < 0.42 && q.h > 0.04 * H) || (Math.abs(q.rot || 0) > 8 && sc < 0.5); };
/* "This IS text": select it (Marquee, Lasso, Selection Brush - a rough circle is enough) and every line inside becomes an editable text layer */
async function imSelToText() {
  if (!IM.sel) return imMsg('First select the words: Marquee (M) for a box, Lasso (L) to circle them roughly.');
  let L = imLayer(); if (!L || L.type !== 'image' || L.ph) L = IM.layers.find(z => z.type === 'image' && z.visible && !z.ph) || null;
  if (!L) return imMsg('There is no picture layer to read.');
  { const T0 = IM.tpl, bx = IM.sel.bbox; let n = 0;                 // lettering Kiru had left as a picture ("logo") inside the selection: you say it is text, so it becomes text
    if (T0 && T0.keep) for (const i of Object.keys(T0.keep)) { const q = T0.texts[i]; if (q && q.x >= bx.x && q.x <= bx.x + bx.w && q.y >= bx.y && q.y <= bx.y + bx.h) { if (!n) imPush();
      const P = IM.layers.find(z => z.id === T0.keep[i]), Lt = IM.layers.find(z => z.id === T0.ids[i]); if (P) IM.layers.splice(IM.layers.indexOf(P), 1); delete T0.keep[i]; if (Lt) { Lt.visible = true; IM.act = Lt.id; } T0.msg[i] = ''; n++; } }
    if (n) { imDeselect(); imChanged(); imSetTool('move'); imTplReport(); imMsg(`${n} line${n === 1 ? '' : 's'} you marked ${n === 1 ? 'is' : 'are'} now editable text.`); return; } }
  const M = imMatrix(L).inverse(), b = IM.sel.bbox, c0 = M.transformPoint(new DOMPoint(b.x, b.y)), c1 = M.transformPoint(new DOMPoint(b.x + b.w, b.y + b.h)), hw = L.cv.width / 2, hh = L.cv.height / 2;
  const region = [Math.min(c0.x, c1.x) + hw, Math.min(c0.y, c1.y) + hh, Math.max(c0.x, c1.x) + hw, Math.max(c0.y, c1.y) + hh].map(v => Math.round(v));
  imBusy('Reading the text you marked\u2026');
  try {
    const fd = new FormData(); fd.append('file', await new Promise(r => L.cv.toBlob(r, 'image/png')), 'layer.png'); fd.append('mode', 'text'); fd.append('region', region.join(','));
    const r = await fetch('/api/img/template', { method: 'POST', body: fd }), j = await r.json(); if (!r.ok) throw new Error(j.error || 'failed');
    if (!j.texts.length) { imMsg('No readable text was found in the marked area.'); return; }
    imPush();
    if (!IM.layers.some(z => z.name === 'Reference (hidden)')) IM.layers.splice(IM.layers.indexOf(L) + 1, 0, imNewLayer('image', { name: 'Reference (hidden)', cv: L.cv, x: L.x, y: L.y, sx: L.sx, sy: L.sy, rot: L.rot, visible: false }));
    L.cv = await imLoadCv(j.background);
    const T = IM.tpl || (IM.tpl = { name: L.name, texts: [], fonts: [], notes: [], ids: [], shapes: 0, subject: false, words: 'ref', msg: {}, kind: 'text', lookOn: true, mode: 'cut' });
    const Md = imMatrix(L), k = imLayerScale(L);
    j.texts.forEach(q => { const d = Md.transformPoint(new DOMPoint(q.x - hw, q.y - hh)); q.x = d.x; q.y = d.y; q.w *= k; q.h *= k; q.rot = (q.rot || 0) + (L.rot || 0);
      const i = T.texts.length, N = imTplTextLayer(q, i); T.texts.push(q); T.ids.push(N.id); (j.fonts || []).forEach(f => { if (!T.fonts.some(z => z.family === f.family)) T.fonts.push(f); }); IM.layers.push(N); IM.act = N.id; });
    $('#im-tpl-rep').classList.remove('hidden'); imDeselect(); imChanged(); imSetTool('move'); imTplReport();
    imMsg(`${j.texts.length} line${j.texts.length === 1 ? '' : 's'} of text ${j.texts.length === 1 ? 'is' : 'are'} now editable.`);
  } catch (e) { imMsg(`Couldn't read the text: ${e.message}`); }
  finally { imBusy(null); }
}
async function imTplBuild(j, name) {
  imEndText(); if (IM.doc) imPush();
  IM.doc = { w: j.width, h: j.height }; IM.layers = []; IM.sel = null; IM.prev = null; IM.act = null; IM.ai = null; IM.comp = imCanvas(j.width, j.height);
  const add = L => { IM.layers.push(L); return L; };
  add(imNewLayer('image', { name: 'Background', cv: await imLoadCv(j.background) }));
  add(imNewLayer('image', { name: 'Reference (hidden)', cv: await imLoadCv(j.reference), visible: false }));
  (j.shapes || []).slice().reverse().forEach((q, i) => { const L = imNewLayer('shape', { name: 'Shape ' + (i + 1), x: q.x, y: q.y, sh: { kind: 'rect', w: q.w, h: q.h, fill: q.color, fillOn: true, r: 0, st: { on: false, w: 8, color: '#ffffff' } } }); imRefresh(L); add(L); });
  let ph = null;
  if (j.subject) {
    const cut = await imLoadCv(j.subject.png);
    add(imNewLayer('image', { name: 'Subject (from reference)', cv: cut, x: j.subject.x, y: j.subject.y, visible: false }));
    ph = add(imNewLayer('image', { name: 'Subject · drop image here', cv: imPhCanvas(cut), x: j.subject.x, y: j.subject.y, ph: { w: j.subject.w, h: j.subject.h, x: j.subject.x, y: j.subject.y, look: j.subject.look || null, mode: j.subject.mode || 'cut', shape: cut } }));
    const si = IM.layers.findIndex(L => L.type === 'shape');          // a banner that lay over the subject goes back on top of it
    (j.shapes || []).forEach(q => { if (q.y > j.subject.y && Math.abs(q.x - j.subject.x) < (q.w + j.subject.w) / 2 && Math.abs(q.y - j.subject.y) < (q.h + j.subject.h) / 2 + 16) {
      const L = IM.layers.find(z => z.type === 'shape' && z.x === q.x && z.y === q.y); if (L && si >= 0) { IM.layers.splice(IM.layers.indexOf(L), 1); IM.layers.push(L); } } });
  }
  for (const [i, q] of (j.logos || []).entries()) add(imNewLayer('image', { name: 'Logo ' + (i + 1), cv: await imLoadCv(q.png), x: q.x, y: q.y }));       // Logo marks: pictures of their own, cut exactly as marked
  const tl = [];
  (j.texts || []).forEach((q, i) => { const L = imTplTextLayer(q, i); add(L); tl.push(L.id); });
  IM.act = (IM.layers[IM.layers.length - 1] || {}).id || null;
  IM.tpl = { name, texts: j.texts || [], fonts: j.fonts || [], notes: j.notes || [], ids: tl, shapes: (j.shapes || []).length, subject: !!j.subject, words: 'ref', msg: {}, file: IM.tplFile || null, look: j.subject ? j.subject.look : null, lookOn: true, mode: j.subject ? j.subject.mode || 'cut' : 'cut', engine: j.engine };
  $('#im-tpl-rep').classList.remove('hidden');
  await document.fonts.ready; IM.layers.forEach(L => { if (L.tpl) imTplFit(L); });
  (j.texts || []).forEach((q, i) => { if (imTplLogoLike(q, j.height)) imTplKeep(i, true); });
  imFit(); imChanged(); imSetTool('move'); imTplReport();
}
/* ---------------------------------------------------------------- Templates library: ready-made layouts built from ordinary layers */
function imKit(w, h) {            // the little kit the layouts below are written with; every call makes one layer
  const out = [], add = L => { out.push(L); return L; };
  const B = { w, h, out,
    bg(stops, ang) { const c = imCanvas(w, h), x = c.getContext('2d'), a = (ang == null ? 135 : ang) * Math.PI / 180, r = Math.hypot(w, h) / 2;
      const g = x.createLinearGradient(w / 2 - Math.cos(a) * r, h / 2 - Math.sin(a) * r, w / 2 + Math.cos(a) * r, h / 2 + Math.sin(a) * r);
      stops.forEach((s, i) => g.addColorStop(stops.length === 1 ? 0 : i / (stops.length - 1), s)); x.fillStyle = g; x.fillRect(0, 0, w, h);
      return add(imNewLayer('image', { name: 'Background', cv: c, x: w / 2, y: h / 2 })); },
    shape(kind, name, x, y, sw, sh, fill, o = {}) { const L = imNewLayer('shape', { name, x, y, rot: o.rot || 0, opacity: o.op == null ? 100 : o.op,
        sh: { kind, w: sw, h: sh, fill: fill || '#ffffff', fillOn: !!fill, r: o.r || 0, st: { on: !!o.stroke, w: o.sw || 8, color: o.stroke || '#ffffff' } } }); imRefresh(L); return add(L); },
    rect(name, x, y, sw, sh, fill, o) { return B.shape('rect', name, x, y, sw, sh, fill, o); },
    ell(name, x, y, sw, sh, fill, o) { return B.shape('ellipse', name, x, y, sw, sh, fill, o); },
    text(str, x, y, size, color, o = {}) { const t = imTextDefaults(); Object.assign(t, { text: str, size, color, font: o.font || 'Impact', bold: o.bold !== false, italic: !!o.italic, align: o.align || 'center', lh: o.lh || 1.05 });
      if (o.ol) t.ol = { on: true, w: o.olw || Math.round(size * 0.09), color: o.ol, pos: 'outside' };
      if (o.sh) t.sh = { on: true, x: Math.round(size * 0.05), y: Math.round(size * 0.06), blur: Math.round(size * 0.1), color: '#000000', op: o.sh === true ? 60 : o.sh };
      if (o.gl) t.gl = { on: true, size: Math.round(size * 0.3), str: 2, color: o.gl };
      const L = imNewLayer('text', { t, x, y, rot: o.rot || 0, name: 'Text · ' + str.replace(/\n/g, ' ').slice(0, 22) }); imRefresh(L);
      if (t.align === 'left') L.x = x + L.cv.width / 2; else if (t.align === 'right') L.x = x - L.cv.width / 2; L.y = y; return add(L); },
    arrow(x, y, len, thick, color, rot, o = {}) { const pad = thick, W = Math.ceil(len + pad * 2), H = Math.ceil(thick * 3.2 + pad * 2), c = imCanvas(W, H), q = c.getContext('2d'), my = H / 2, hd = thick * 2.6;
      q.beginPath(); q.moveTo(pad, my - thick / 2); q.lineTo(W - pad - hd, my - thick / 2); q.lineTo(W - pad - hd, my - thick * 1.6); q.lineTo(W - pad, my); q.lineTo(W - pad - hd, my + thick * 1.6); q.lineTo(W - pad - hd, my + thick / 2); q.lineTo(pad, my + thick / 2); q.closePath();
      q.lineJoin = 'round'; if (o.ol) { q.lineWidth = thick * 0.55; q.strokeStyle = o.ol; q.stroke(); } q.fillStyle = color; q.fill();
      return add(imNewLayer('image', { name: 'Arrow', cv: c, x, y, rot: rot || 0 })); },
    ph(name, x, y, pw, phh, kind) { const s = imCanvas(pw, phh), q = s.getContext('2d'); q.fillStyle = '#000'; q.beginPath();
      if (kind === 'circle') q.ellipse(pw / 2, phh / 2, pw / 2, phh / 2, 0, 0, 6.2832); else q.roundRect(0, 0, pw, phh, kind === 'round' ? Math.min(pw, phh) * 0.08 : 0); q.fill();
      const c = imPhCanvas(s);
      return add(imNewLayer('image', { name: name + ' · drop image here', cv: c, x, y, ph: { w: pw, h: phh, x, y, look: null, mode: 'clip', shape: s } })); } };
  return B;
}
const IM_TLIB = [
  { id: 'yt1', cat: 'yt', name: 'Big Reaction', w: 1280, h: 720, make(B) { B.bg(['#2a0d5c', '#0d1b6b', '#06102e'], 130);
      B.ell('Glow', 960, 380, 760, 760, '#7a3cff', { op: 35 }); B.ph('Subject', 955, 385, 520, 610, 'round');
      B.rect('Tag', 150, 92, 190, 66, '#ff2a3d', { r: 12 }); B.text('NEW', 150, 92, 46, '#ffffff', { font: 'Arial Black' });
      B.text("YOU WON'T\nBELIEVE THIS", 60, 300, 128, '#ffe600', { align: 'left', ol: '#000000', olw: 14, sh: 70 });
      B.arrow(480, 560, 330, 34, '#ff2a3d', -12, { ol: '#ffffff' }); B.text('watch till the end', 60, 520, 44, '#ffffff', { font: 'Arial', align: 'left', sh: true }); } },
  { id: 'yt2', cat: 'yt', name: 'Versus', w: 1280, h: 720, make(B) { B.bg(['#101018'], 0);
      B.rect('Left side', 320, 360, 640, 720, '#d81e3a'); B.rect('Right side', 960, 360, 640, 720, '#1e5bd8'); B.rect('Slash', 640, 360, 36, 900, '#ffffff', { rot: 12 });
      B.ph('Left', 320, 330, 400, 400, 'circle'); B.ph('Right', 960, 330, 400, 400, 'circle');
      B.ell('VS plate', 640, 330, 210, 210, '#101018', { stroke: '#ffffff', sw: 10 }); B.text('VS', 640, 330, 130, '#ffe600', { ol: '#000000', olw: 8 });
      B.rect('Banner', 640, 640, 1280, 120, '#000000', { op: 78 }); B.text('WHO WINS?', 640, 640, 84, '#ffffff', { ol: '#000000', olw: 6 }); } },
  { id: 'yt3', cat: 'yt', name: 'How-To', w: 1280, h: 720, make(B) { B.bg(['#0b1220', '#13243f'], 100);
      B.ph('Screenshot', 915, 360, 650, 600, 'round'); B.rect('Accent bar', 46, 360, 16, 520, '#22e0c8', { r: 8 });
      B.text('HOW TO', 84, 190, 86, '#ffffff', { align: 'left', font: 'Arial Black' }); B.text('EDIT\nFASTER', 84, 370, 150, '#22e0c8', { align: 'left', ol: '#04121a', olw: 10, sh: true });
      B.text('in 5 minutes', 84, 580, 56, '#ffd54a', { align: 'left', font: 'Georgia', italic: true, bold: false }); B.arrow(470, 600, 210, 22, '#ffd54a', -28, { ol: '#04121a' }); } },
  { id: 'ig1', cat: 'ig', name: 'Quote', w: 1080, h: 1080, make(B) { B.bg(['#ffd9c2', '#ffb3c7', '#c9b6ff'], 140);
      B.ell('Circle', 540, 520, 820, 820, '#ffffff', { op: 38 }); B.ell('Ring', 540, 520, 900, 900, '', { stroke: '#ffffff', sw: 6, op: 70 });
      B.text('“', 540, 250, 260, '#3a2350', { font: 'Georgia' }); B.text('Make it simple,\nthen make it\nbeautiful.', 540, 540, 84, '#3a2350', { font: 'Georgia', bold: false, lh: 1.2 });
      B.rect('Line', 540, 765, 120, 6, '#3a2350', { r: 3 }); B.ph('Photo', 540, 870, 140, 140, 'circle'); B.text('@yourname', 540, 985, 38, '#3a2350', { font: 'Arial', bold: false }); } },
  { id: 'ig2', cat: 'ig', name: 'New Drop', w: 1080, h: 1080, make(B) { B.bg(['#f6efe4'], 0);
      B.rect('Block', 540, 420, 860, 660, '#111111', { r: 36 }); B.ph('Product', 540, 420, 780, 580, 'round');
      B.ell('Badge', 880, 150, 250, 250, '#ff3b30'); B.text('50%\nOFF', 880, 150, 70, '#ffffff', { font: 'Arial Black', rot: 12 });
      B.text('NEW DROP', 540, 850, 120, '#111111', { font: 'Arial Black' }); B.rect('Button', 540, 975, 360, 84, '#111111', { r: 42 }); B.text('SHOP NOW', 540, 975, 38, '#f6efe4', { font: 'Arial Black' }); } },
  { id: 'ig3', cat: 'ig', name: 'Announcement', w: 1080, h: 1080, make(B) { B.bg(['#0d0b1e', '#1a1040'], 160);
      B.ell('Circle 1', 300, 310, 520, 520, '#ff4fa8', { op: 85 }); B.ell('Circle 2', 800, 800, 620, 620, '#3fa9ff', { op: 80 }); B.ell('Circle 3', 820, 250, 200, 200, '#ffc83d');
      B.rect('Frame', 540, 540, 900, 900, '', { stroke: '#ffffff', sw: 6 }); B.text('BIG\nNEWS', 540, 480, 230, '#ffffff', { sh: 55, lh: 0.95 });
      B.rect('Strip', 540, 800, 620, 90, '#ffffff', { r: 8 }); B.text('SAVE THE DATE · 12.12', 540, 800, 44, '#0d0b1e', { font: 'Arial Black' }); B.ph('Logo', 540, 915, 110, 110, 'round'); } },
  { id: 'bn1', cat: 'bn', name: 'YouTube Channel Banner', w: 2560, h: 1440, make(B) { B.bg(['#0f0c29', '#302b63', '#24243e'], 120);
      B.rect('Stripe 1', 520, 720, 220, 2200, '#6ef0d0', { rot: 28, op: 22 }); B.rect('Stripe 2', 2080, 720, 140, 2200, '#ff4fa8', { rot: 28, op: 26 }); B.rect('Stripe 3', 2300, 720, 60, 2200, '#ffc83d', { rot: 28, op: 40 });
      B.ph('Logo', 760, 720, 300, 300, 'circle'); B.text('YOUR CHANNEL', 960, 670, 170, '#ffffff', { align: 'left', sh: 50 });
      B.text('New videos every week', 966, 810, 66, '#6ef0d0', { align: 'left', font: 'Arial', bold: false }); } },
  { id: 'bn2', cat: 'bn', name: 'Stream / Profile Header', w: 1500, h: 500, make(B) { B.bg(['#12002b', '#3a0ca3', '#0b132b'], 20);
      B.rect('Slash 1', 1180, 250, 180, 900, '#f72585', { rot: 22, op: 80 }); B.rect('Slash 2', 1350, 250, 90, 900, '#4cc9f0', { rot: 22, op: 80 });
      B.ph('Logo', 190, 250, 250, 250, 'circle'); B.text('YOUR NAME', 360, 215, 120, '#ffffff', { align: 'left', ol: '#12002b', olw: 6 });
      B.rect('Pill', 600, 345, 480, 62, '#f72585', { r: 31 }); B.text('LIVE DAILY · 8 PM', 600, 345, 34, '#ffffff', { font: 'Arial Black' }); } },
  { id: 'bn3', cat: 'bn', name: 'Website Banner', w: 1920, h: 600, make(B) { B.bg(['#f4f6fb', '#e3e9f6'], 0);
      B.ell('Blob', 1560, 300, 900, 900, '#3b6cff', { op: 16 }); B.ph('Picture', 1480, 300, 640, 440, 'round'); B.ph('Logo', 170, 110, 120, 120, 'round');
      B.text('Your headline\ngoes here', 110, 300, 100, '#101828', { align: 'left', font: 'Arial Black', lh: 1.08 });
      B.text('One short line that says what you do.', 114, 440, 36, '#475467', { align: 'left', font: 'Arial', bold: false });
      B.rect('Button', 260, 525, 300, 70, '#3b6cff', { r: 12 }); B.text('LEARN MORE', 260, 525, 30, '#ffffff', { font: 'Arial Black' }); } },
];
function imTLayers(T) {            // the layers of a template (IM.doc is only borrowed while they are made)
  const keep = IM.doc; IM.doc = { w: T.w, h: T.h }; let B;
  try { B = imKit(T.w, T.h); T.make(B); } finally { IM.doc = keep; }
  return B.out;
}
function imTThumb(T) {
  if (T.thumb) return T.thumb;
  const keep = { doc: IM.doc, layers: IM.layers, prev: IM.prev };
  try { const L = imTLayers(T); IM.doc = { w: T.w, h: T.h }; IM.layers = L; IM.prev = null; const full = imCanvas(T.w, T.h); imComposite(full, false);
    const k = Math.min(1, 520 / T.w), s = imCanvas(Math.round(T.w * k), Math.round(T.h * k)), x = s.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(full, 0, 0, s.width, s.height); T.thumb = s.toDataURL('image/jpeg', 0.86); }
  catch (e) { console.error(e); T.thumb = ''; }
  finally { IM.doc = keep.doc; IM.layers = keep.layers; IM.prev = keep.prev; }
  return T.thumb;
}
function imTLibPaint() {
  const cat = IM.tlibCat || 'yt';
  $('#im-tl-cats').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.c === cat));
  $('#im-tl-grid').className = 'im-tl-grid c-' + cat;
  $('#im-tl-grid').innerHTML = IM_TLIB.filter(T => T.cat === cat).map(T => `<button class="im-tl-item" data-t="${T.id}"><span class="im-tl-th" style="aspect-ratio:${T.w}/${T.h}"><img src="${imTThumb(T)}" alt=""></span><b>${T.name}</b><span class="sub">${T.w} &times; ${T.h}</span></button>`).join('');
}
async function imTLibOpen() { try { await Promise.all(['Impact', 'Arial Black', 'Georgia', 'Arial'].map(f => document.fonts.load(`700 40px "${f}"`).catch(() => {}))); } catch (e) {} $('#im-tlib').classList.remove('hidden'); imTLibPaint(); }
function imTLibUse(id) {
  const T = IM_TLIB.find(t => t.id === id); if (!T) return;
  imEndText(); if (IM.doc) imPush();
  IM.doc = { w: T.w, h: T.h }; IM.layers = []; IM.sel = null; IM.prev = null; IM.act = null; IM.ai = null; IM.tpl = null; IM.comp = imCanvas(T.w, T.h);
  IM.layers = imTLayers(T); IM.act = (IM.layers[IM.layers.length - 1] || {}).id || null;
  $('#im-tpl-rep').classList.add('hidden'); $('#im-tlib').classList.add('hidden');
  imFit(); imChanged(); imSetTool('move');
  imMsg(`"${T.name}" opened: ${IM.layers.length} layers. Double-click a text to retype it; drop a photo on a grey spot to fill it.`);
}
$('#im-tlib-btn').onclick = $('#im-empty-tlib').onclick = imTLibOpen; $('#im-tl-x').onclick = () => $('#im-tlib').classList.add('hidden');
$('#im-tlib').addEventListener('pointerdown', e => { if (e.target === e.currentTarget) $('#im-tlib').classList.add('hidden'); });
$('#im-tl-cats').onclick = e => { const b = e.target.closest('button'); if (!b) return; IM.tlibCat = b.dataset.c; imTLibPaint(); };
$('#im-tl-grid').onclick = e => { const b = e.target.closest('[data-t]'); if (b) imTLibUse(b.dataset.t); };
/* ---------------------------------------------------------------- Manga Cutout + Parallax */
async function imMangaCut() {
  if (!IM.doc) { imMsg('Open a manga panel first.'); return; }
  let L = imLayer(); if (!L || L.type !== 'image' || L.ph) L = [...IM.layers].reverse().find(z => z.type === 'image' && z.visible && !z.ph) || null;
  if (!L) { imMsg('Select the picture layer that holds the panel.'); return; }
  imEndText(); imBusy('Cutting the character out of the panel…');
  try { const blob = await new Promise(r => L.cv.toBlob(r, 'image/png')), fd = new FormData(); fd.append('file', blob, 'panel.png');
    const r = await fetch('/api/img/manga_cut', { method: 'POST', body: fd }), j = await r.json(); if (!r.ok) throw new Error(j.error || 'failed');
    const [bg, ch] = await Promise.all([imLoadCv(j.background), imLoadCv(j.character)]);
    imPush(); const i = IM.layers.indexOf(L), base = { x: L.x, y: L.y, sx: L.sx, sy: L.sy, rot: L.rot, kx: L.kx, ky: L.ky };
    const B = imNewLayer('image', { ...base, name: 'Background (panel)', cv: bg, manga: 'bg' }), C = imNewLayer('image', { ...base, name: 'Character', cv: ch, manga: 'ch' });
    for (const z of IM.layers) delete z.manga; B.manga = 'bg'; C.manga = 'ch';
    L.visible = false; L.name = (L.name || 'Panel') + ' (original)'; IM.layers.splice(i + 1, 0, B, C); IM.act = C.id; imChanged();
    imMsg(`Character and background are two layers now (${j.engine}, the character covers ${Math.round(j.cover * 100)}% of the panel). Not clean? Fix the Character layer with the Eraser or Refine edges, then press Parallax.`);
  } catch (e) { imMsg(`Manga Cutout: ${e.message}`); }
  finally { imBusy(null); }
}
let imParN = 0;
async function imParallax() {
  if (!IM.doc) return; imEndText();
  let ch = IM.layers.find(z => z.manga === 'ch' && z.visible), bg = IM.layers.find(z => z.manga === 'bg' && z.visible);
  if (!ch || !bg) { const a = imLayer(), i = IM.layers.indexOf(a); ch = a && a.type === 'image' ? a : null; bg = ch ? IM.layers.slice(0, i).reverse().find(z => z.visible && z.type === 'image') : null; }
  if (!ch || !bg) { imMsg('Parallax needs two layers: a character in front and a background behind it. Press Manga Cutout first, or select the front layer yourself.'); return; }
  const one = L => { const keep = IM.layers, pv = IM.prev; IM.layers = [L]; IM.prev = null; try { return imComposite(imCanvas(IM.doc.w, IM.doc.h), false); } finally { IM.layers = keep; IM.prev = pv; } };
  const file = async (L, nm) => new File([await new Promise(r => one(L).toBlob(r, 'image/png'))], nm, { type: 'image/png' });
  const n = ++imParN, fb = await file(bg, `parallax-${n}-background.png`), fc = await file(ch, `parallax-${n}-character.png`);
  setAppMode('timeline'); await tlImport([fb, fc]);
  const t0 = performance.now(); let mb, mc;
  while (performance.now() - t0 < 60000) { mb = TL.media.find(m => m.name === fb.name); mc = TL.media.find(m => m.name === fc.name); if (mb && mc && mb.status === 'ready' && mc.status === 'ready') break; await new Promise(r => setTimeout(r, 150)); }
  if (!mb || !mc || mb.status !== 'ready' || mc.status !== 'ready') { toast('The two layers could not be added to the Timeline.', 'bad'); return; }
  tlPush(); const D = 4 * FPS, s = tlFrame(), W = tlW(), H = tlH(), V = tlVRows().slice().reverse();          // V: bottom track first
  const free = tr => !TL.clips.some(c => c.track === tr && c.start < s + D && c.start + c.dur > s);
  let k = V.findIndex((tr, i) => i + 1 < V.length && free(tr) && free(V[i + 1])), trB, trC;
  if (k < 0) { tlSetRows(V.length + 2, TL_ROWS.filter(tr => !tlIsV(tr)).length); const V2 = tlVRows().slice().reverse(); trB = V2[V2.length - 2]; trC = V2[V2.length - 1]; } else { trB = V[k]; trC = V[k + 1]; }
  const put = (m, tr, z0, z1, dx, dy) => { tlDropMedia(m.lid, tr, s); const c = TL.clips[TL.clips.length - 1]; c.start = s; c.dur = D; c.track = tr; tlFrameFit(c, 'fit'); const sc = c.p.scale;
    c.kf.scale = [[0, Math.round(sc * z0 * 100) / 100], [D - 1, Math.round(sc * z1 * 100) / 100]]; c.kf.pos = [[0, [W / 2 - dx, H / 2 - dy]], [D - 1, [W / 2 + dx, H / 2 + dy]]]; return c; };
  put(mb, trB, 1.06, 1.10, -W * 0.008, 0); const cc = put(mc, trC, 1.06, 1.19, W * 0.016, -H * 0.006);
  TL.sel = cc.id; tlChanged(); tlFit();
  toast('<b>Parallax is on the Timeline.</b> Two layers, 4 seconds: the background drifts slowly, the character moves faster and comes towards you. Stretch both clips to change the length; the keyframes are in Effect Controls.', 'ok');
}
$('#im-manga').onclick = imMangaCut; $('#im-parallax').onclick = imParallax;
async function imTplFromFile(f, mode, labels) {
  if (!f) return; if (labels === undefined && IM.tplFile === f) labels = IM.tplLabels || null;        // (building it again, e.g. after installing fonts: the same marks)
  IM.tplFile = f; IM.tplLabels = labels || null; mode = mode || IM.tplMode || 'full'; IM.tplMode = mode;
  imBusy(labels ? 'Building the template from your marks: reading the text, cutting the logo and the subject… (10-30 s)' : 'Taking the picture apart: words, fonts, shapes, subject… (10-30 s)');
  try {
    const fd = new FormData(); fd.append('file', f); fd.append('mode', mode);
    if (labels) { fd.append('manual', '1'); for (const k of ['text', 'logo', 'subject']) if (labels[k]) fd.append('m_' + k, labels[k], k + '.png'); }
    const r = await fetch('/api/img/template', { method: 'POST', body: fd }), j = await r.json();
    if (!r.ok) throw new Error(j.error || 'failed');
    await imTplBuild(j, f.name); IM.tpl.kind = mode; imTplReport();
    imMsg(mode === 'text' ? `"${f.name}": ${IM.tpl.texts.length} lines of text are now editable layers. Double-click one (Move tool) to change its words.`
      : `Template built from "${f.name}": ${IM.layers.length} layers. Drop your own picture on the grey subject, double-click a text to change it.`, true);
  } catch (e) { imMsg(`Couldn't build a template from ${f.name}: ${e.message}`, true); }
  finally { imBusy(null); }
}
function imTplReport() {
  const T = IM.tpl; if (!T) return;
  $('#im-tp-title').textContent = T.kind === 'text' ? 'Edit text in a picture' : 'Template from reference (experimental)';
  $('#im-tp-sum').textContent = `${T.name || ''} → Background${T.shapes ? ' · ' + T.shapes + (T.shapes > 1 ? ' shapes' : ' shape') : ''}${T.subject ? ' · Subject spot' : ''} · ${T.texts.length} text layer${T.texts.length === 1 ? '' : 's'}`;
  const row = (q, i) => {
    const L = IM.layers.find(z => z.id === T.ids[i]), cur = L ? L.t.font : '', seen = new Set(), tiles = [];
    const tile = (fam, style, score, have, local) => { if (seen.has(fam)) return; seen.add(fam);
      const bold = /bold|black|heavy/i.test(style || '') || (!style && q.bold);
      tiles.push(`<button class="im-tp-chip im-tp-tile${cur === fam ? ' on' : ''}" data-i="${i}" data-fam="${esc(fam)}" data-have="${have ? 1 : 0}" title="${have ? 'Use this font for the line' : 'A free Google Font. Click to download it into the fonts folder (needs the internet) and use it'}">` +
        (have ? `<span class="smp" style="font-family:'${esc(fam)}';font-weight:${bold ? 700 : 400}">${esc(q.text.slice(0, 26))}</span>` : `<span class="smp get">&#11015; free &middot; click to download</span>`) +
        `<span class="nm">${esc(fam)}${score != null ? ` &middot; <b>${Math.round(score * 100)}%</b> alike` : ''}${have ? (local ? ' &middot; fonts folder' : '') : ''}</span></button>`); };
    (q.match || []).slice(0, 4).forEach(m => tile(m.family, m.style, m.score, true, m.local));
    (q.suggest || []).slice(0, 4).forEach(fam => { const have = IM_FONTS.includes(fam) || (T.fonts.find(z => z.family === fam) || {}).have; tile(fam, '', null, have, true); });
    const fxs = [q.outline ? `outline ${q.ol_w || 1}px` : '', q.shadow ? (q.shadow.blur ? 'soft drop shadow' : 'hard drop shadow') : '', q.glow ? 'glow' : '', q.rot ? `turned ${q.rot}°` : '', L && L.t.ls > 0.5 ? 'wide letter-spacing' : ''].filter(Boolean);
    return `<div class="im-tp-row"><div class="im-tp-org"><img src="${q.crop}" alt=""><span>in the picture</span></div>` +
      `<div class="im-tp-inf"><div><b>“${esc(q.text.slice(0, 40))}”</b> <span class="sub">${esc(q.look)} type &middot; ${q.h}px &middot; ${q.color}${fxs.length ? ' &middot; rebuilt with: ' + fxs.join(', ') : ''}</span></div>` +
      `<div class="im-tp-tiles">${tiles.join('')}<button class="im-tp-chip im-tp-tile" data-keep="${i}" title="This line came out wrong (a logo, hand lettering)? Put the original pixels back and hide the rebuilt text."><span class="smp get">&#8630; keep the original</span><span class="nm">no editable text for this line</span></button></div>${T.msg[i] ? `<div class="im-tp-msg">${esc(T.msg[i])}</div>` : ''}</div></div>`;
  };
  $('#im-tp-body').innerHTML = (T.texts.length ? T.texts.map(row).join('') : '<div class="sub">No words were found in this picture.</div>') +
    (T.subject ? '<div class="im-tp-note">&#128100; <b>Subject:</b> the grey shape is a spot for your own picture. Drop a photo on it (or double-click it). The reference\'s own subject is kept as a hidden layer.' +
      `<div class="im-tp-chips"><span class="sub">Your picture is</span><button class="im-tp-chip${T.mode === 'cut' ? ' on' : ''}" data-mode="cut" title="Kiru cuts your person / object out and stands it where the old one stood">cut out</button><button class="im-tp-chip${T.mode === 'clip' ? ' on' : ''}" data-mode="clip" title="Your whole picture shows through the reference subject's outline, like a window (silhouette posters)">shown inside the shape</button></div>` +
      (imTplLookText(T.look) ? `<div class="im-tp-chips"><span class="sub">Reference's treatment: <b>${imTplLookText(T.look)}</b></span><button class="im-tp-chip${T.lookOn ? ' on' : ''}" data-look="1">apply it to my picture</button><button class="im-tp-chip${T.lookOn ? '' : ' on'}" data-look="0">leave my picture as it is</button></div>` : '') + '</div>' : '') +
    (T.kind === 'text' ? '<div class="im-tp-note">&#9998; <b>Change a line:</b> Move tool (V), double-click the text on the canvas. <b>Swap a logo or badge:</b> Marquee (M), draw a box round it, then <b>Replace selection with a picture</b> in the Selection panel (or <b>Remove selection</b> to just paint it out). <b>Kiru skipped some text, or treated a logo as text?</b> You decide: circle the words (Lasso or Marquee) and press <b>Selected text &rarr; editable</b>; on a line that should stay a picture press <b>keep the original</b>. <b>Every text layer is a normal one:</b> letter spacing, weight, colour in Text properties; double-click the layer for outline, shadow, gradient and your saved style presets.</div>'
      : '<div class="im-tp-note warn">&#9888; <b>Experimental.</b> The text layers are the reliable part. The subject spot, the shapes and the copied treatment are a best guess: fine on clean posters with one clear subject, rough on collages and illustrations. For text-only work use <b>From a picture &rsaquo; Edit text &amp; swap logos</b>.</div>') +
    T.notes.map(n => `<div class="im-tp-note warn">${esc(n)}</div>`).join('') +
    '<div class="im-tp-note"><b>Fonts not close enough?</b> <button class="im-tp-chip" data-pack="1" title="Downloads 14 free Google Fonts (condensed, heavy, serif, slab, mono, script, marker) into the fonts folder, then matches the poster again">&#11015; Get the free font pack and match again</button>' + (T.packMsg ? `<div class="im-tp-msg">${esc(T.packMsg)}</div>` : '') + '</div>' +
    '<div class="im-tp-note sub">Downloading a font is the only thing here that uses the internet: the font\'s name is sent to Google Fonts, nothing of yours. The files land in the <b>fonts</b> folder next to app.py &ndash; you can also put your own .ttf / .otf there.</div>';
  $('#im-tp-words').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.w === T.words));
  $('#im-tplrep').classList.remove('hidden');
}
function imTplContrast(hex) { const c = hexRGB(hex); return (c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11) > 140 ? '#1c1f2a' : '#f2f3f7'; }
/* a line that is really a logo / hand lettering: the original pixels go back (as their own small layer), the rebuilt text is hidden */
function imTplKeep(i, auto) {
  const T2 = IM.tpl, q = T2.texts[i], Lt = IM.layers.find(z => z.id === T2.ids[i]), ref = IM.layers.find(z => z.name === 'Reference (hidden)');
  if (!q || !Lt || !ref || (T2.keep = T2.keep || {})[i]) return;
  const pd = Math.round(q.h * 0.6) + 8, a = (q.rot || 0) * Math.PI / 180, bw = Math.abs(q.w * Math.cos(a)) + Math.abs(q.h * Math.sin(a)), bh = Math.abs(q.w * Math.sin(a)) + Math.abs(q.h * Math.cos(a));
  const x0 = Math.max(0, Math.round(q.x - bw / 2 - pd)), y0 = Math.max(0, Math.round(q.y - bh / 2 - pd)), w = Math.min(IM.doc.w - x0, Math.round(bw + 2 * pd)), h = Math.min(IM.doc.h - y0, Math.round(bh + 2 * pd));
  const c = imCanvas(w, h); c.getContext('2d').drawImage(ref.cv, -x0, -y0);
  const P = imNewLayer('image', { name: 'Original \u00b7 ' + q.text.slice(0, 18), cv: c, x: x0 + w / 2, y: y0 + h / 2 });
  Lt.visible = false; IM.layers.splice(IM.layers.indexOf(ref) + 1, 0, P); T2.keep[i] = P.id;
  T2.msg[i] = auto ? 'This looks like a logo or special lettering (no font comes close), so it is left as a picture. If it IS text, click a font here, or select it on the canvas and use "Selected text \u2192 editable".'
    : 'The original is back for this line (the rebuilt text layer is hidden, not deleted). Click a font to switch back.';
}
function imTplSetFont(i, fam) {
  const T = IM.tpl, L = T && IM.layers.find(z => z.id === T.ids[i]); if (!L) return;
  imPush();
  if (T.keep && T.keep[i]) { const P = IM.layers.find(z => z.id === T.keep[i]); if (P) IM.layers.splice(IM.layers.indexOf(P), 1); delete T.keep[i]; L.visible = true; T.msg[i] = ''; } imFontKnow(fam); L.t = { ...L.t, font: fam }; imTplFit(L); imChanged(); imTplReport();
}
$('#im-tp-body').onclick = async e => {
  const b = e.target.closest('.im-tp-chip'); if (!b || b.disabled) return;
  if (b.dataset.keep != null) { imPush(); imTplKeep(+b.dataset.keep); imChanged(); imTplReport(); return; }
  if (b.dataset.pack) { const T1 = IM.tpl; b.disabled = true; b.textContent = 'Downloading the font pack\u2026';
    try { const r = await fetch('/api/fonts/pack', { method: 'POST' }), j = await r.json(); if (!r.ok) throw new Error(j.error || 'failed');
      await imFontAdd(j.fonts); if (T1.file) { $('#im-tplrep').classList.add('hidden'); await imTplFromFile(T1.file); if (IM.tpl) { IM.tpl.packMsg = j.installed.length ? `${j.installed.length} fonts added and matched again.` : 'The pack was already installed.'; imTplReport(); } }
    } catch (err) { T1.packMsg = String(err.message || err); imTplReport(); }
    return; }
  if (b.dataset.mode) { IM.tpl.mode = b.dataset.mode; IM.layers.forEach(L => { if (L.ph) L.ph = { ...L.ph, mode: b.dataset.mode }; }); imTplReport(); return; }
  if (b.dataset.look) { const T0 = IM.tpl; T0.lookOn = b.dataset.look === '1'; const L = IM.layers.find(z => z.tplRaw);
    if (L) { imPush(); L.cv = T0.lookOn ? imTplLook(L.tplRaw, L.tplLk) : L.tplRaw; imChanged(); } imTplReport(); return; }
  const i = +b.dataset.i, fam = b.dataset.fam, T = IM.tpl;
  if (b.dataset.have === '1' && (IM_FONTS.includes(fam) || document.fonts.check(`20px "${fam}"`))) { T.msg[i] = ''; imTplSetFont(i, fam); return; }
  b.disabled = true; b.textContent = 'Downloading…';
  try {
    const r = await fetch('/api/fonts/install', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ family: fam }) }), j = await r.json();
    if (!r.ok) throw new Error(j.error || 'failed');
    await imFontAdd(j.fonts); T.msg[i] = `${fam} is now in the fonts folder and in every font list.`;
    try { const q = T.texts[i], r2 = await fetch('/api/img/rematch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ink: q.ink, text: q.text }) }), j2 = await r2.json(); if (r2.ok && j2.match.length) q.match = j2.match; } catch (e2) { /* keep the old ranking */ }
    imTplSetFont(i, fam);
  } catch (err) { T.msg[i] = String(err.message || err); imTplReport(); }
};
$('#im-tp-words').onclick = e => {
  const b = e.target.closest('button'), T = IM.tpl; if (!b || !T || T.words === b.dataset.w) return;
  T.words = b.dataset.w; imPush();
  IM.layers.forEach(L => { if (!L.tpl) return; const up = L.tpl.ref === L.tpl.ref.toUpperCase();
    L.t = { ...L.t, text: T.words === 'ph' ? (up ? 'EDIT THIS TEXT' : 'Edit this text') : L.tpl.ref }; L.tP = null; imRefresh(L); imTplPlace(L); });
  imChanged(); imTplReport();
};
$('#im-tp-ok').onclick = () => $('#im-tplrep').classList.add('hidden');
$('#im-tpl-rep').onclick = () => imTplReport();
$('#im-tpl').onclick = $('#im-empty-tpl').onclick = () => $('#im-tplpick').classList.remove('hidden');
$('#im-tk-x').onclick = () => $('#im-tplpick').classList.add('hidden');
$('#im-tplpick').addEventListener('click', e => { const b = e.target.closest('.im-tk-opt'); if (!b) return; IM.tplMode = b.dataset.mode; $('#im-tplpick').classList.add('hidden'); $('#im-tpl-file').click(); });
$('#im-tpl-file').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) lbOpen(f, IM.tplMode); };
