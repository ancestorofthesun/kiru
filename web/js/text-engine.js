/* ---- text styling beyond a fill and one outline: gradient / texture fills, up to three stacked outlines, a 3D extrude,
   curved text and letter jitter, and a bubble / burst / box behind the words. All drawn here, so preview and export match. */
const TXPLATES = ['none', 'box', 'pill', 'tag', 'banner', 'burst', 'bubble', 'shout'];
function txRnd(seed) { let s = seed >>> 0 || 1; return () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; }; }
function txPlatePts(st, cx, cy, hw, hh, size, seed) {          // the outline of a plate round a text box (centre, half sizes) -> points
  const R = txRnd(seed), pts = [];
  if (st === 'burst' || st === 'shout') { const n = 18, ex = size * 0.3;
    for (let i = 0; i < 2 * n; i++) { const a = Math.PI * i / n, out = i % 2 === 0, k = out ? 1.1 + 0.4 * R() : 1.0;
      pts.push([cx + Math.cos(a) * (hw * 1.12 * k + (out ? ex : 0)), cy + Math.sin(a) * (hh * 1.25 * k + (out ? ex * 0.7 : 0))]); } }
  else if (st === 'bubble') { const n = 64; for (let i = 0; i < n; i++) { const a = 2 * Math.PI * i / n; pts.push([cx + Math.cos(a) * hw * 1.32, cy + Math.sin(a) * hh * 1.45]); } }
  else if (st === 'tag') { const sk = hh * 0.45; pts.push([cx - hw + sk, cy - hh], [cx + hw + sk, cy - hh], [cx + hw - sk, cy + hh], [cx - hw - sk, cy + hh]); }
  else if (st === 'banner') { const nt = hh * 0.8; pts.push([cx - hw - nt, cy - hh], [cx + hw + nt, cy - hh], [cx + hw, cy], [cx + hw + nt, cy + hh], [cx - hw - nt, cy + hh], [cx - hw, cy]); }
  if (st === 'bubble' || st === 'shout') {                    // the tail, bottom left
    const i0 = Math.round(pts.length * 0.30), i1 = Math.round(pts.length * 0.36), tip = [cx - hw * 1.05, cy + hh * 1.45 + size * 0.75];
    pts.splice(i0 + 1, i1 - i0 - 1, tip); }
  return pts;
}
function txPlateDraw(o, pl, cx, cy, hw, hh, size) {
  const st = pl.style, col = imRGBA(pl.color || '#ffffff', (pl.op != null ? pl.op : 100) / 100), olw = +pl.olw || 0, shd = +pl.sh || 0;
  const path = () => { o.beginPath();
    if (st === 'box' || st === 'pill') { const r = st === 'pill' ? hh : Math.min(hh, size * 0.18); if (o.roundRect) o.roundRect(cx - hw, cy - hh, 2 * hw, 2 * hh, r); else o.rect(cx - hw, cy - hh, 2 * hw, 2 * hh); }
    else { const pts = txPlatePts(st, cx, cy, hw, hh, size, pl.seed || 7); pts.forEach(([x, y], i) => i ? o.lineTo(x, y) : o.moveTo(x, y)); o.closePath(); } };
  o.save(); o.lineJoin = 'round';
  if (shd) { o.translate(shd, shd); path(); o.fillStyle = pl.shc || '#000000'; o.fill(); if (olw) { o.lineWidth = olw * 2; o.strokeStyle = pl.shc || '#000000'; o.stroke(); } o.translate(-shd, -shd); }
  if (olw) { path(); o.lineWidth = olw * 2; o.strokeStyle = pl.olc || '#000000'; o.stroke(); }
  path(); o.fillStyle = col; o.fill(); o.restore();
}
function txTexture(kind, w, h, unit, col) {                  // a texture laid over the letters' fill
  const c = imCanvas(w, h), x = c.getContext('2d'), R = txRnd(11); x.fillStyle = col; x.strokeStyle = col;
  if (kind === 'halftone') { const sp = Math.max(3, unit); for (let yy = 0, r = 0; yy < h + sp; yy += sp * 0.866, r++) for (let xx = (r % 2) * sp / 2; xx < w + sp; xx += sp) { x.beginPath(); x.arc(xx, yy, sp * 0.3, 0, 7); x.fill(); } }
  else if (kind === 'stripes') { const sp = Math.max(4, unit * 1.2); x.lineWidth = sp * 0.35; for (let k = -h; k < w + h; k += sp) { x.beginPath(); x.moveTo(k, 0); x.lineTo(k + h, h); x.stroke(); } }
  else if (kind === 'grain') { const n = Math.round(w * h / Math.max(6, unit * 0.5)); for (let i = 0; i < n; i++) { x.globalAlpha = 0.25 + 0.6 * R(); x.fillRect(R() * w, R() * h, 1.6, 1.6); } }
  else if (kind === 'brush') { const n = Math.round(h / Math.max(1.5, unit * 0.12)); for (let i = 0; i < n; i++) { x.globalAlpha = 0.15 + 0.5 * R(); x.lineWidth = 0.6 + R() * unit * 0.12; const y = R() * h, a = R() * w * 0.4;
      x.beginPath(); x.moveTo(a - w * 0.2, y); x.lineTo(a + w * (0.5 + R()), y + (R() - 0.5) * unit * 0.3); x.stroke(); } }
  return c;
}
function imRenderText(L, nVis, gA) {
  const t = L.t, lines = (t.text.length ? t.text : ' ').split('\n');
  const mc = imCanvas(1, 1).getContext('2d'); mc.font = imFont(t); if (t.ls && 'letterSpacing' in mc) mc.letterSpacing = t.ls + 'px';
  const ws = lines.map(s => mc.measureText(s || ' ').width), mm = mc.measureText('Mg');
  const asc = mm.fontBoundingBoxAscent || t.size * 0.82, dsc = mm.fontBoundingBoxDescent || t.size * 0.24, lh = t.size * t.lh;
  let tw = Math.max(1, ...ws), th = lh * (lines.length - 1) + asc + dsc;
  // letters on a curve / jittered: every letter placed on its own (x, y, turn, size)
  const arc = +t.arc || 0, jit = +t.jit || 0; let G = null;
  if (Math.abs(arc) > 0.5 || jit > 0.5 || gA) {
    const R = txRnd(1234 + Math.round(t.jseed || 0)); G = []; let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    lines.forEach((ln, li) => { const lx = t.align === 'center' ? (tw - ws[li]) / 2 : t.align === 'right' ? tw - ws[li] : 0, by = asc + li * lh, mid = lx + ws[li] / 2;
      const th_ = arc * Math.PI / 180, Rr = Math.abs(th_) > 1e-3 ? ws[li] / th_ : 0;
      for (let j = 0; j < ln.length; j++) { const a = mc.measureText(ln.slice(0, j)).width, b = mc.measureText(ln.slice(0, j + 1)).width, cw = b - a, cxl = lx + (a + b) / 2;
        let gx = cxl, gy = by, gr = 0, gs = 1;
        if (Rr) { const ph = (cxl - mid) / Rr; gx = mid + Rr * Math.sin(ph); gy = by + Rr * (1 - Math.cos(ph)); gr = ph; }
        if (jit > 0.5) { const q = jit / 100; gr += (R() - 0.5) * 2 * q * 0.32; gy += (R() - 0.5) * q * t.size * 0.3; gs *= 1 + (R() - 0.5) * q * 0.4; }
        G.push({ ch: ln[j], x: gx, y: gy, r: gr, s: gs });
        const cs = Math.cos(gr), sn = Math.sin(gr);
        for (const [u, v] of [[-cw / 2, -asc], [cw / 2, -asc], [cw / 2, dsc], [-cw / 2, dsc]]) { const px = gx + (u * cs - v * sn) * gs, py = gy + (u * sn + v * cs) * gs; x0 = Math.min(x0, px); x1 = Math.max(x1, px); y0 = Math.min(y0, py); y1 = Math.max(y1, py); } } });
    if (!isFinite(x0)) { x0 = 0; y0 = 0; x1 = 1; y1 = 1; }
    G.forEach(g => { g.x -= x0; g.y -= y0; }); tw = Math.max(1, x1 - x0); th = Math.max(1, y1 - y0);
  }
  // a subtitle-free block of tw x th; everything else is measured round it
  const ow1 = t.ol.on ? t.ol.w : 0, o2 = t.ol2 && t.ol2.on ? +t.ol2.w || 0 : 0, o3 = t.ol3 && t.ol3.on ? +t.ol3.w || 0 : 0;
  const owAll = t.ol.on && t.ol.pos === 'outside' ? ow1 + o2 + o3 : Math.max(ow1, o2 + o3);
  const sh = t.sh.on ? t.sh : null, gl = t.gl.on ? t.gl : null, ex = t.ex && t.ex.on && +t.ex.d > 0 ? t.ex : null;
  const pl = t.plate && t.plate.style && t.plate.style !== 'none' ? t.plate : null;
  const ppad = pl ? (pl.pad != null ? +pl.pad : t.size * 0.35) : 0;
  let pext = 0;
  if (pl) { const hw = tw / 2 + ppad, hh = th / 2 + ppad * 0.62, extra = (+pl.olw || 0) + (+pl.sh || 0) + 2;
    if (pl.style === 'box' || pl.style === 'pill') pext = ppad + extra;
    else { const pts = txPlatePts(pl.style, 0, 0, hw, hh, t.size, pl.seed || 7); let m = 0; for (const [x, y] of pts) m = Math.max(m, Math.abs(x) - tw / 2, Math.abs(y) - th / 2); pext = m + extra; } }
  const P = L.P || Math.ceil(Math.max(owAll, gl ? gl.size * 1.6 : 0, sh ? Math.max(Math.abs(sh.x), Math.abs(sh.y)) + sh.blur * 1.5 : 0, ex ? +ex.d + owAll : 0, pext, L.ap || 0)) + 4;
  const W = Math.ceil(tw + 2 * P), H = Math.ceil(th + 2 * P);
  let each;
  if (G) each = (ctx, fn) => { G.forEach((g, j) => { if (nVis != null && j >= nVis) return; if (g.ch === ' ') return; const m = gA ? gA(j) : null; if (m && m.a <= 0.001) return; ctx.save(); if (m) ctx.globalAlpha *= m.a; ctx.translate(P + g.x, P + g.y + (m ? m.dy : 0)); ctx.rotate(g.r + (m ? m.r : 0)); const sc = g.s * (m ? m.s : 1); if (sc !== 1) ctx.scale(sc, sc); fn(g.ch, 0, 0); ctx.restore(); }); };
  else each = (ctx, fn) => lines.forEach((s, i) => fn(s, t.align === 'center' ? P + tw / 2 : t.align === 'right' ? P + tw : P, P + asc + i * lh));
  if (nVis != null && !G) {           // typewriter: only the first nVis characters, each exactly where it sits in the full text
    each = (ctx, fn) => { let left = nVis; lines.forEach((s, i) => { const vis = s.slice(0, Math.max(0, left)); left -= s.length;
      if (vis) fn(vis, t.align === 'center' ? P + (tw - ws[i]) / 2 : t.align === 'right' ? P + tw - ws[i] : P, P + asc + i * lh); }); };
  }
  const setup = ctx => { ctx.font = imFont(t); if (t.ls && 'letterSpacing' in ctx) ctx.letterSpacing = t.ls + 'px'; ctx.textAlign = G ? 'center' : nVis != null ? 'left' : t.align; ctx.textBaseline = 'alphabetic'; ctx.lineJoin = 'round'; ctx.miterLimit = 2; };
  // the fill: a colour, a gradient, and maybe a texture on top (kept inside the letters)
  const fl = t.fill || {}, fillCv = imCanvas(W, H), fx = fillCv.getContext('2d'); setup(fx);
  if (fl.type === 'grad') { const a = (+fl.ang || 0) * Math.PI / 180, cx = P + tw / 2, cy = P + th / 2, half = (Math.abs(Math.cos(a)) * tw + Math.abs(Math.sin(a)) * th) / 2 || 1;
    const gr = fx.createLinearGradient(cx - Math.cos(a) * half, cy - Math.sin(a) * half, cx + Math.cos(a) * half, cy + Math.sin(a) * half);
    gr.addColorStop(0, t.color); if (fl.c3) gr.addColorStop(0.5, fl.c3); gr.addColorStop(1, fl.c2 || '#ffcc00'); fx.fillStyle = gr; }
  else fx.fillStyle = t.color;
  each(fx, (s, x, y) => fx.fillText(s, x, y));
  if (fl.tex && fl.tex !== 'none') { const tc = txTexture(fl.tex, W, H, t.size * 0.09 * (+fl.texs || 1), fl.texc || '#000000');
    fx.save(); fx.globalCompositeOperation = 'source-atop'; fx.globalAlpha = (fl.texo != null ? +fl.texo : 70) / 100; fx.drawImage(tc, 0, 0); fx.restore(); }
  // the letters with their outlines (outside: stacked strokes under the fill, the outermost first; inside: kept inside the fill)
  const shape = imCanvas(W, H), sx = shape.getContext('2d'); setup(sx);
  if (t.ol.on && t.ol.pos === 'outside') {
    for (const [w_, c_] of [[ow1 + o2 + o3, o3 ? t.ol3.color : null], [ow1 + o2, o2 ? t.ol2.color : null], [ow1, t.ol.color]]) if (c_ && w_ > 0) { sx.lineWidth = 2 * w_; sx.strokeStyle = c_; each(sx, (s, x, y) => sx.strokeText(s, x, y)); }
  } else if (o2 || o3) {               // extra outlines without the first one: still stacked outside
    for (const [w_, c_] of [[o2 + o3, o3 ? t.ol3.color : null], [o2, o2 ? t.ol2.color : null]]) if (c_ && w_ > 0) { sx.lineWidth = 2 * w_; sx.strokeStyle = c_; each(sx, (s, x, y) => sx.strokeText(s, x, y)); }
  }
  sx.drawImage(fillCv, 0, 0);
  if (ow1 && t.ol.on && t.ol.pos === 'inside') {
    const st = imCanvas(W, H), stx = st.getContext('2d'); setup(stx);
    stx.lineWidth = 2 * ow1; stx.strokeStyle = t.ol.color; each(stx, (s, x, y) => stx.strokeText(s, x, y));
    stx.globalCompositeOperation = 'destination-in'; stx.drawImage(shape, 0, 0);
    sx.drawImage(st, 0, 0);
  }
  const out = imCanvas(W, H), o = out.getContext('2d'), BIG = W + H + 4000;
  if (pl) txPlateDraw(o, pl, P + tw / 2, P + th / 2, tw / 2 + ppad, th / 2 + ppad * 0.62, t.size);
  if (gl) {                                  // neon glow: stacked soft halos (drawn off-canvas, only the shadow lands)
    o.save(); o.globalCompositeOperation = 'lighter';
    for (let k = 0; k < gl.str; k++) { o.shadowColor = gl.color; o.shadowBlur = gl.size * (k % 2 ? 0.45 : 1); o.shadowOffsetX = BIG; o.drawImage(shape, -BIG, 0); }
    o.restore();
  }
  if (sh) { o.save(); o.shadowColor = imRGBA(sh.color, sh.op / 100); o.shadowBlur = sh.blur; o.shadowOffsetX = BIG + sh.x; o.shadowOffsetY = sh.y; o.drawImage(shape, -BIG, 0); o.restore(); }
  if (ex) {                                  // 3D extrude: the letters' silhouette stacked back along the angle, darker towards the back
    const a = (+ex.ang || 45) * Math.PI / 180, dx = Math.cos(a), dy = Math.sin(a), d = Math.round(+ex.d);
    const tint = (col) => { const c = imCanvas(W, H), x = c.getContext('2d'); x.drawImage(shape, 0, 0); x.globalCompositeOperation = 'source-in'; x.fillStyle = col; x.fillRect(0, 0, W, H); return c; };
    const front = tint(ex.c || '#7a1020'), back = tint(imMix(ex.c || '#7a1020', '#000000', (ex.shade != null ? +ex.shade : 45) / 100));
    for (let i = d; i >= 1; i--) o.drawImage(i > d / 2 ? back : front, dx * i, dy * i);
  }
  o.drawImage(shape, 0, 0);
  return { cv: out, P, tw, th };
}
function imMix(a, b, q) { const A = hexRGB(a), B = hexRGB(b); return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * q).toString(16).padStart(2, '0')).join(''); }
/* ---- shared text engine (styled text picture + animation maths; same formulas as the render) ---- */
const IM_FONTS = ['Arial Black', 'Impact', 'Arial', 'Segoe UI', 'Segoe UI Black', 'Georgia', 'Verdana', 'Tahoma', 'Trebuchet MS', 'Times New Roman', 'Courier New', 'Comic Sans MS'];
/* a frame of a film as a file, at once. (canvas.toBlob waits until the page has nothing to do: on a busy PC that is seconds for every frame) */
const cvBlob = (cv, type, q) => { const u = cv.toDataURL(type, q), b = atob(u.slice(u.indexOf(',') + 1)), n = b.length, a = new Uint8Array(n); for (let i = 0; i < n; i++) a[i] = b.charCodeAt(i); return new Blob([a], { type }); };
const imCanvas = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };

