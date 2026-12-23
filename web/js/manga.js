/* ============================================================ Manga Layout Studio
   Pages for manga (B5, read right to left), comics (A4, left to right) and webtoons (800 px wide, vertical scroll), assembled from
   pictures made elsewhere. A page is a tree that cuts its live area into panels, so panels always tile it: no holes, no overlaps.
     { t: 'split', dir: 'row' | 'col', parts: [{ f, n }] }   rows (stacked) / columns (side by side), f = share of the room
     { t: 'cut', a: [u, v], b: [u, v], n: [A, B] }           a straight cut (any angle) through the region, in parts of its box
     { t: 'panel', id, img }                                  img = { aid, w, h, s (zoom), ox, oy (shift, page px), fit }
   Every panel is its region shrunk by half the gutter on every side (convex shapes stay convex), so a slice always gets a clean,
   even gutter. Sizes are print pixels at 300 DPI: B5 2150 x 3035, A4 2480 x 3508; a webtoon page is 800 px wide. */
const MS_FMT = {
  manga: { name: 'Manga (B5)', w: 2150, h: 3035, mx: 140, my: 160, g: 44, bw: 6, rtl: true, dpi: 300 },
  comic: { name: 'Comic (A4)', w: 2480, h: 3508, mx: 150, my: 150, g: 50, bw: 7, rtl: false, dpi: 300 },
  webtoon: { name: 'Webtoon (vertical scroll)', w: 800, h: 4000, mx: 40, my: 60, g: 120, bw: 4, rtl: false, dpi: 72 },
};
const msP = () => ({ t: 'panel', id: 'p' + (++MS.seq) });
const msR = (f, ...n) => ({ t: 'split', dir: 'row', parts: n.map((x, i) => ({ f: f[i] || 1, n: x })) });
const msC = (f, ...n) => ({ t: 'split', dir: 'col', parts: n.map((x, i) => ({ f: f[i] || 1, n: x })) });
const msX = (a, b, A, B) => {                 // a cut for a template: A is the part above (a flat-ish cut) or left of it (an upright-ish one)
  const flat = Math.abs(b[0] - a[0]) > Math.abs(b[1] - a[1]); if ((flat && a[0] < b[0]) || (!flat && a[1] > b[1])) [a, b] = [b, a];
  return { t: 'cut', a, b, n: [A, B] }; };
const MS_TPL = {
  manga: [
    { id: 'yondan', name: 'Yondangumi (2×4)', note: 'the classic grid: 8 panels, for dialogue-heavy scenes', make: () => msR([1, 1, 1, 1], ...[0, 1, 2, 3].map(() => msC([1, 1], msP(), msP()))) },
    { id: 'sandan', name: 'Sandangumi (2×3)', note: 'the modern standard: 6 panels (Naruto, One Piece)', make: () => msR([1, 1, 1], ...[0, 1, 2].map(() => msC([1, 1], msP(), msP()))) },
    { id: 'action', name: 'Action / Battle', note: 'one dominant focus panel (misegoma) on half the page', make: () => msR([1.05, 1], msX([0.62, 0], [0.5, 1], msP(), msP()), msC([1, 1.5], msP(), msR([1, 1], msP(), msP()))) },
    { id: 'action2', name: 'Action / Battle (diagonal)', note: '4 panels, a slanted focus panel across the middle', make: () => msX([0, 0.24], [1, 0.3], msC([1, 1], msP(), msP()), msX([0, 0.78], [1, 0.7], msP(), msP())) },
    { id: 'reveal', name: 'Reveal / Splash', note: 'one massive panel for impact, two small ones', make: () => msR([3, 1], msP(), msC([1, 1], msP(), msP())) },
    { id: 'splash', name: 'Full splash', note: 'the whole page is one panel', make: () => msP() },
    { id: 'dialogue', name: 'Dialogue', note: '7 smaller panels for a conversation', make: () => msR([1, 1, 1], msC([1, 1], msP(), msP()), msC([1, 1, 1], msP(), msP(), msP()), msC([1.3, 1], msP(), msP())) },
    { id: 'transition', name: 'Transition', note: '4 panels that slow the pace down', make: () => msR([0.7, 1.5, 0.8], msP(), msC([1, 1], msP(), msP()), msP()) },
  ],
  comic: [
    { id: 'nine', name: '9-Grid (3×3)', note: 'the western standard: clean and readable', make: () => msR([1, 1, 1], ...[0, 1, 2].map(() => msC([1, 1, 1], msP(), msP(), msP()))) },
    { id: 'six', name: '6-Grid (2×3)', note: 'bigger panels, same rhythm', make: () => msR([1, 1, 1], ...[0, 1, 2].map(() => msC([1, 1], msP(), msP()))) },
    { id: 'action', name: 'Action', note: 'staggered diagonals around a large splash panel', make: () => msR([0.9, 1.8, 0.9], msX([0.58, 0], [0.42, 1], msP(), msP()), msP(), msX([0.3, 0], [0.4, 1], msP(), msX([0.62, 0], [0.7, 1], msP(), msP()))) },
    { id: 'dynamic', name: 'Dynamic', note: 'irregular, slanted panel shapes', make: () => msX([0, 0.36], [1, 0.26], msX([0.62, 0], [0.48, 1], msP(), msP()), msX([0, 0.7], [1, 0.58], msX([0.36, 0], [0.5, 1], msP(), msP()), msX([0.55, 0], [0.7, 1], msP(), msP()))) },
    { id: 'splash', name: 'Splash', note: 'one big panel with a strip under it', make: () => msR([3.2, 1], msP(), msC([1, 1, 1], msP(), msP(), msP())) },
  ],
  webtoon: [
    { id: 'stack', name: 'Single column stack', note: '4 panels stacked, wide white space between', h: 4000, make: () => msR([1, 1, 1, 1], msP(), msP(), msP(), msP()) },
    { id: 'stack3', name: 'Stack of 3', note: '3 taller panels', h: 3600, make: () => msR([1, 1.3, 1], msP(), msP(), msP()) },
    { id: 'tall', name: 'Tall impact panel', note: 'one very tall panel: towering things, slow pacing', h: 2800, mx: 0, my: 40, make: () => msP() },
    { id: 'band', name: 'Horizontal band', note: 'a wide, short panel for a landscape or a calm moment', h: 720, my: 60, make: () => msP() },
    { id: 'float', name: 'Float layout', note: 'panels bleed off the edges, 40 px gutters', h: 3600, mx: -40, my: 40, g: 40, make: () => msR([1, 1.2, 1], msC([1, 0.55], msP(), msP()), msP(), msC([0.55, 1], msP(), msP())) },
  ],
};
const MS = { fmt: 'manga', pages: [], cur: 0, seq: 0, sel: [], selB: null, tool: 'select', btype: 'speech', view: 1, undo: [], redo: [], drag: null, imgs: new Map(),
  wm: { on: false, kind: 'text', text: '© Your name', logo: null, pos: 'br', scope: 'page', op: 60, size: 16, margin: 40, pages: 'all', only: null } };
/* ---- geometry */
function msClip(poly, nx, ny, c) {            // keep the part where nx*x + ny*y >= c
  const out = [], n = poly.length; if (!n) return out;
  for (let i = 0; i < n; i++) { const P = poly[i], Q = poly[(i + 1) % n], dp = nx * P[0] + ny * P[1] - c, dq = nx * Q[0] + ny * Q[1] - c;
    if (dp >= 0) out.push(P); if ((dp >= 0) !== (dq >= 0)) { const t = dp / (dp - dq); out.push([P[0] + (Q[0] - P[0]) * t, P[1] + (Q[1] - P[1]) * t]); } }
  return out;
}
const msArea = P => { let a = 0; for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; };
const msBox = P => { const xs = P.map(p => p[0]), ys = P.map(p => p[1]); const x0 = Math.min(...xs), y0 = Math.min(...ys); return { x: x0, y: y0, w: Math.max(...xs) - x0, h: Math.max(...ys) - y0 }; };
function msInset(P, d) {                       // a convex polygon, every edge moved inwards by d
  if (P.length < 3) return null; let Q = P.slice(); if (msArea(Q) < 0) Q.reverse();
  Q = Q.filter((p, i) => { const q = Q[(i + 1) % Q.length]; return Math.hypot(q[0] - p[0], q[1] - p[1]) > 0.01; }); if (Q.length < 3) return null;
  const L = Q.map((p, i) => { const q = Q[(i + 1) % Q.length], ex = q[0] - p[0], ey = q[1] - p[1], len = Math.hypot(ex, ey), nx = -ey / len, ny = ex / len; return [nx, ny, nx * p[0] + ny * p[1] + d]; });
  let R = Q.map(p => p.slice()), big = 1e7; R = [[-big, -big], [big, -big], [big, big], [-big, big]];
  for (const [nx, ny, c] of L) { R = msClip(R, nx, ny, c); if (R.length < 3) return null; }
  return Math.abs(msArea(R)) > 4 ? R : null;
}
function msInside(P, x, y) { if (!P) return false; let s = 0; for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length], c = (q[0] - p[0]) * (y - p[1]) - (q[1] - p[1]) * (x - p[0]); if (Math.abs(c) < 1e-9) continue; if (!s) s = Math.sign(c); else if (Math.sign(c) !== s) return false; } return true; }
function msCutPlanes(node, R) {                 // the two half-planes of a cut node over its region R
  const b = msBox(R), A = [b.x + node.a[0] * b.w, b.y + node.a[1] * b.h], B = [b.x + node.b[0] * b.w, b.y + node.b[1] * b.h], nx = -(B[1] - A[1]), ny = B[0] - A[0], c = nx * A[0] + ny * A[1];
  return [[nx, ny, c], [-nx, -ny, -c]];
}
function msWalk(node, R, out, parent, idx) {
  if (!node) return out;
  if (node.t === 'panel') { out.push({ node, R, parent, idx }); return out; }
  if (node.t === 'cut') { const [p, q] = msCutPlanes(node, R); msWalk(node.n[0], msClip(R, ...p), out, node, 0); msWalk(node.n[1], msClip(R, ...q), out, node, 1); return out; }
  const b = msBox(R), tot = node.parts.reduce((a, x) => a + x.f, 0) || 1; let acc = 0;
  node.parts.forEach((pt, i) => { const a0 = acc / tot; acc += pt.f; const a1 = acc / tot;
    const r = node.dir === 'row' ? msClip(msClip(R, 0, 1, b.y + a0 * b.h), 0, -1, -(b.y + a1 * b.h)) : msClip(msClip(R, 1, 0, b.x + a0 * b.w), -1, 0, -(b.x + a1 * b.w));
    msWalk(pt.n, r, out, node, i); });
  return out;
}
function msLeaves(pg) {
  const R = [[pg.mx, pg.my], [pg.w - pg.mx, pg.my], [pg.w - pg.mx, pg.h - pg.my], [pg.mx, pg.h - pg.my]];
  const L = msWalk(pg.root, R, []); L.forEach(l => { l.P = msInset(l.R, pg.g / 2); l.box = l.P ? msBox(l.P) : msBox(l.R); });
  const rtl = MS_FMT[MS.fmt].rtl, cy = l => l.box.y + l.box.h / 2, cx = l => l.box.x + l.box.w / 2, tol = pg.h * 0.06;            // reading order
  const ord = L.slice().sort((a, b) => Math.abs(cy(a) - cy(b)) > Math.max(tol, Math.min(a.box.h, b.box.h) / 2) ? cy(a) - cy(b) : rtl ? cx(b) - cx(a) : cx(a) - cx(b));
  ord.forEach((l, i) => { l.no = i + 1; }); return ord;
}
/* ---- pages */
function msPage(tplId, fmt) {
  fmt = fmt || MS.fmt; const F = MS_FMT[fmt], T = MS_TPL[fmt].find(t => t.id === tplId) || MS_TPL[fmt][fmt === 'manga' ? 1 : 0];
  return { id: 'g' + (++MS.seq), w: F.w, h: T.h || F.h, mx: T.mx != null ? T.mx : F.mx, my: T.my != null ? T.my : F.my, g: T.g != null ? T.g : F.g, bw: F.bw, bc: '#111111', bg: '#ffffff', root: T.make(), bubbles: [], tpl: T.id };
}
const msPg = () => MS.pages[MS.cur];
function msFind(id, node, par) { node = node || msPg().root; if (node.t === 'panel') return node.id === id ? { node, par: par || null } : null;
  const kids = node.t === 'cut' ? node.n : node.parts.map(p => p.n); for (const k of kids) { const r = msFind(id, k, node); if (r) return r; } return null; }
function msReplace(old, nw) { const pg = msPg(); if (pg.root === old) { pg.root = nw; return; } const walk = n => { if (n.t === 'panel') return false;
  if (n.t === 'cut') { const i = n.n.indexOf(old); if (i >= 0) { n.n[i] = nw; return true; } return n.n.some(walk); }
  const p = n.parts.find(x => x.n === old); if (p) { p.n = nw; return true; } return n.parts.some(x => walk(x.n)); }; walk(pg.root); }
function msParentOf(node, cur) { cur = cur || msPg().root; if (cur.t === 'panel') return null; const kids = cur.t === 'cut' ? cur.n : cur.parts.map(p => p.n);
  if (kids.includes(node)) return cur; for (const k of kids) { const r = msParentOf(node, k); if (r) return r; } return null; }
/* ---- undo / autosave */
const msSnap = () => JSON.stringify({ fmt: MS.fmt, pages: MS.pages, cur: MS.cur, seq: MS.seq, wm: MS.wm });
function msPush() { MS.undo.push(msSnap()); if (MS.undo.length > 60) MS.undo.shift(); MS.redo = []; msSaveSoon(); }
function msLoad(js) { const o = JSON.parse(js); Object.assign(MS, { fmt: o.fmt, pages: o.pages, cur: clamp(o.cur | 0, 0, o.pages.length - 1), seq: o.seq || MS.seq, wm: Object.assign(MS.wm, o.wm || {}) }); MS.sel = []; MS.selB = null; }
function msUndo() { if (!MS.undo.length) return; MS.redo.push(msSnap()); msLoad(MS.undo.pop()); msAll(); }
function msRedo() { if (!MS.redo.length) return; MS.undo.push(msSnap()); msLoad(MS.redo.pop()); msAll(); }
let msSaveTm = 0;
function msSaveSoon() { clearTimeout(msSaveTm); msSaveTm = setTimeout(() => { try { localStorage.setItem('kiru.mstudio' + (typeof KSFX === 'string' ? KSFX : ''), msSnap()); } catch (e) {} }, 600); }
/* ---- pictures (kept in Kiru's picture store, so the layout file stays small) */
function msImg(aid) { let im = MS.imgs.get(aid); if (!im) { im = new Image(); im.onload = () => msDrawSoon(); im.src = '/api/asset/' + aid; MS.imgs.set(aid, im); } return im.complete && im.naturalWidth ? im : null; }
async function msUpload(file) {
  const r = await fetch('/api/asset', { method: 'POST', headers: { 'Content-Type': file.type || 'image/png' }, body: file }), j = await r.json(); if (!r.ok) throw new Error(j.error || 'could not store it');
  const im = new Image(); await new Promise((res, rej) => { im.onload = res; im.onerror = () => rej(new Error('That is not a picture Kiru can read.')); im.src = '/api/asset/' + j.id; });
  MS.imgs.set(j.id, im); return { aid: j.id, w: im.naturalWidth, h: im.naturalHeight, s: 1, ox: 0, oy: 0, fit: 'cover' };
}
async function msFill(panelIds, files) {
  files = [...files].filter(f => /^image\//.test(f.type || '') || /\.(png|jpe?g|webp|gif|bmp)$/i.test(f.name || '')); if (!files.length) return;
  msPush(); let n = 0;
  for (const f of files) { const id = panelIds[n]; if (!id) break; const hit = msFind(id); if (!hit) continue;
    try { hit.node.img = await msUpload(f); n++; } catch (e) { toast(esc(e.message), 'bad'); } }
  msAll(); if (n) toast(n === 1 ? 'Picture placed: drag it to move it inside the panel, scroll to zoom.' : `${n} pictures placed, in reading order.`, 'ok');
}
/* ---- drawing (the editor, the reader and the export all use this) */
function msBubblePath(x, b) {
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2, rx = b.w / 2, ry = b.h / 2, T = b.tail;
  const tailTri = () => { if (!T || b.type === 'narr') return null; const a = Math.atan2(T[1] - cy, T[0] - cx), sp = 0.22;
    return [[cx + rx * 0.82 * Math.cos(a - sp), cy + ry * 0.82 * Math.sin(a - sp)], T, [cx + rx * 0.82 * Math.cos(a + sp), cy + ry * 0.82 * Math.sin(a + sp)]]; };
  const parts = [];
  if (b.type === 'narr') parts.push(q => { q.rect(b.x, b.y, b.w, b.h); });
  else if (b.type === 'shout') { const N = 20, pts = []; for (let i = 0; i < N; i++) { const a = i / N * Math.PI * 2, r = i % 2 ? 0.8 : 1.06; pts.push([cx + rx * r * Math.cos(a), cy + ry * r * Math.sin(a)]); }
    if (T) { const a = Math.atan2(T[1] - cy, T[0] - cx); let bi = 0, bd = 9; pts.forEach((p, i) => { if (i % 2) return; const d = Math.abs(Math.atan2(Math.sin(Math.atan2(p[1] - cy, p[0] - cx) - a), Math.cos(Math.atan2(p[1] - cy, p[0] - cx) - a))); if (d < bd) { bd = d; bi = i; } }); pts[bi] = T; }
    parts.push(q => { pts.forEach((p, i) => q[i ? 'lineTo' : 'moveTo'](p[0], p[1])); q.closePath(); }); }
  else if (b.type === 'thought') { const N = 11, r0 = Math.min(rx, ry) * 0.3;
    for (let i = 0; i < N; i++) { const a = i / N * Math.PI * 2; parts.push(q => { q.moveTo(cx + rx * 0.8 * Math.cos(a) + r0, cy + ry * 0.8 * Math.sin(a)); q.arc(cx + rx * 0.8 * Math.cos(a), cy + ry * 0.8 * Math.sin(a), r0, 0, Math.PI * 2); }); }
    parts.push(q => { q.ellipse(cx, cy, rx * 0.86, ry * 0.86, 0, 0, Math.PI * 2); });
    if (T) for (let j = 1; j <= 3; j++) { const t = 0.55 + j * 0.15, px = cx + (T[0] - cx) * t, py = cy + (T[1] - cy) * t, r = r0 * (0.55 - j * 0.12); parts.push(q => { q.moveTo(px + r, py); q.arc(px, py, r, 0, Math.PI * 2); }); } }
  else { parts.push(q => { q.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); }); const tr = tailTri(); if (tr) parts.push(q => { q.moveTo(...tr[0]); q.lineTo(...tr[1]); q.lineTo(...tr[2]); q.closePath(); }); }
  return parts;
}
function msBubbleDraw(x, b) {
  const parts = msBubblePath(x, b), sw = b.noStroke ? 0 : b.sw;
  if (sw > 0) { x.strokeStyle = b.stroke; x.lineWidth = sw * 2; x.lineJoin = 'round'; for (const p of parts) { x.beginPath(); p(x); x.stroke(); } }
  x.fillStyle = b.fill; for (const p of parts) { x.beginPath(); p(x); x.fill(); }
  if (!b.text) return;
  const { iw, size, lines } = msBubbleFit(x, b);
  x.fillStyle = b.color; x.textBaseline = 'middle'; x.textAlign = b.align || 'center';
  const lh = size * 1.15, y0 = b.y + b.h / 2 - (lines.length - 1) * lh / 2, cx = b.x + b.w / 2, xx = b.align === 'left' ? cx - iw / 2 : b.align === 'right' ? cx + iw / 2 : cx;
  lines.forEach((ln, i) => x.fillText(ln, xx, y0 + i * lh));
}
function msWrap(x, text, w) {
  const out = [], split = word => { const bits = []; let cur = '';           // a word wider than the bubble is broken, with a hyphen
    for (const ch of word) { if (cur && x.measureText(cur + ch + '-').width > w) { bits.push(cur + '-'); cur = ch; } else cur += ch; } bits.push(cur); return bits; };
  for (const para of String(text).split('\n')) { let line = '';
    for (const w0 of para.split(/\s+/).filter(Boolean)) for (const word of x.measureText(w0).width > w ? split(w0) : [w0]) { const t = line ? line + ' ' + word : word;
      if (x.measureText(t).width <= w || !line) line = t; else { out.push(line); line = word; } }
    out.push(line); }
  return out;
}
/* the text box inside a bubble, and the size the text is drawn at: it shrinks a little (to 70%) before it would spill out */
function msBubbleFit(x, b) {
  const iw = b.w * (b.type === 'narr' ? 0.88 : b.type === 'shout' ? 0.6 : b.type === 'thought' ? 0.62 : 0.7), ih = b.h * (b.type === 'narr' ? 0.82 : 0.62);
  let size = b.size, lines = [], fits = false;
  for (let k = 0; k < 14; k++) { x.font = `${b.bold ? 700 : 500} ${size}px "${b.font}", "Comic Sans MS", sans-serif`; lines = msWrap(x, b.text, iw);
    const wide = Math.max(0, ...lines.map(l => x.measureText(l).width)); fits = lines.length * size * 1.15 <= ih && wide <= iw + 0.5; if (fits || size <= b.size * 0.7 + 1e-6) break; size = Math.max(b.size * 0.7, size * 0.94); }
  return { iw, ih, size, lines, fits };
}
/* long text: the bubble grows taller (about its centre) until the text fits */
function msBubbleGrow(b) {
  if (!b || !b.text) return false; const x = document.createElement('canvas').getContext('2d'); let grew = false;
  for (let k = 0; k < 40 && !msBubbleFit(x, b).fits; k++) { const cy = b.y + b.h / 2; b.h *= 1.08; if (b.w < b.h * 0.9) b.w *= 1.04; b.y = cy - b.h / 2; grew = true; }
  return grew;
}
function msWmOn(pg) { const w = MS.wm; return w.on && (w.kind === 'text' ? !!String(w.text || '').trim() : !!w.logo) && (w.pages === 'all' || w.only === pg.id); }
function msWmDraw(x, pg, leaves) {
  if (!msWmOn(pg)) return; const w = MS.wm, im = w.kind === 'logo' ? msImg(w.logo) : null; if (w.kind === 'logo' && !im) return;
  const boxes = w.scope === 'panels' ? leaves.filter(l => l.P).map(l => ({ b: l.box, P: l.P })) : [{ b: { x: 0, y: 0, w: pg.w, h: pg.h }, P: null }];
  for (const { b, P } of boxes) {
    x.save(); if (P) { x.beginPath(); P.forEach((p, i) => x[i ? 'lineTo' : 'moveTo'](p[0], p[1])); x.closePath(); x.clip(); }
    x.globalAlpha = clamp(w.op, 0, 100) / 100; const m = w.margin, W = b.w * clamp(w.size, 2, 100) / 100;
    let ww, hh; if (im) { ww = W; hh = W * im.naturalHeight / im.naturalWidth; } else { const fs = Math.max(8, W / Math.max(4, String(w.text).length) * 1.8); x.font = `700 ${fs}px "Segoe UI", system-ui, sans-serif`; ww = x.measureText(w.text).width; hh = fs; }
    let X = w.pos === 'bl' ? b.x + m : w.pos === 'br' ? b.x + b.w - m - ww : b.x + (b.w - ww) / 2, Y = w.pos === 'c' ? b.y + (b.h - hh) / 2 : b.y + b.h - m - hh;
    if (P) { const Q = msInset(P, Math.max(1, m * 0.5)) || P, ok = (X, Y) => [[X, Y], [X + ww, Y], [X + ww, Y + hh], [X, Y + hh]].every(c => msInside(Q, c[0], c[1]));
      if (!ok(X, Y)) { const sx = w.pos === 'bl' ? 1 : w.pos === 'br' ? -1 : 0, st = Math.max(2, Math.min(b.w, b.h) / 120); let found = false;      // slide in from the corner until it sits inside
        for (let i = 1; i < 240 && !found; i++) for (const [fx, fy] of [[1, 1], [1, 0], [0, 1], [1, 2], [2, 1]]) { const tx = X + sx * fx * i * st, ty = Y - (w.pos === 'c' ? (i % 2 ? 1 : -1) * Math.ceil(i / 2) : fy * i) * st; if (ok(tx, ty)) { X = tx; Y = ty; found = true; break; } } } }
    if (im) x.drawImage(im, X, Y, ww, hh);
    else { x.textBaseline = 'top'; x.textAlign = 'left'; x.lineWidth = Math.max(1, hh * 0.08); x.strokeStyle = 'rgba(0,0,0,.55)'; x.strokeText(w.text, X, Y); x.fillStyle = '#ffffff'; x.fillText(w.text, X, Y); }
    x.restore();
  }
}
function msDrawPage(x, pg, ui) {
  const leaves = msLeaves(pg);
  x.fillStyle = pg.bg; x.fillRect(0, 0, pg.w, pg.h);
  for (const l of leaves) {
    if (!l.P) continue; const img = l.node.img, im = img && msImg(img.aid);
    x.save(); x.beginPath(); l.P.forEach((p, i) => x[i ? 'lineTo' : 'moveTo'](p[0], p[1])); x.closePath(); x.clip();
    if (im) { const b = l.box, k0 = (img.fit === 'contain' ? Math.min : Math.max)(b.w / img.w, b.h / img.h) * img.s, w = img.w * k0, h = img.h * k0;
      x.fillStyle = pg.bg; x.fillRect(b.x, b.y, b.w, b.h); x.drawImage(im, b.x + b.w / 2 - w / 2 + img.ox, b.y + b.h / 2 - h / 2 + img.oy, w, h); }
    else if (ui) { x.fillStyle = '#eef0f4'; x.fillRect(l.box.x, l.box.y, l.box.w, l.box.h); x.fillStyle = '#9aa0ad'; x.textAlign = 'center'; x.textBaseline = 'middle';
      const fs = Math.max(14, Math.min(l.box.w, l.box.h) * 0.07); x.font = `600 ${fs}px "Segoe UI", system-ui, sans-serif`;
      x.fillText(T('Click or drop a picture'), l.box.x + l.box.w / 2, l.box.y + l.box.h / 2); }
    x.restore();
    if (pg.bw > 0) { x.strokeStyle = pg.bc; x.lineWidth = pg.bw; x.lineJoin = 'miter'; x.beginPath(); l.P.forEach((p, i) => x[i ? 'lineTo' : 'moveTo'](p[0], p[1])); x.closePath(); x.stroke(); }
  }
  if (ui && ui.px) for (const l of leaves) { if (!l.P) continue; const px = ui.px;          // the reading order (editor only), under the bubbles
    x.fillStyle = 'rgba(20,22,30,.72)'; x.beginPath(); x.arc(l.box.x + 18 * px, l.box.y + 18 * px, 11 * px, 0, 7); x.fill();
    x.fillStyle = '#fff'; x.font = `700 ${12 * px}px "Segoe UI", sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(String(l.no), l.box.x + 18 * px, l.box.y + 18.5 * px); }
  for (const b of pg.bubbles) msBubbleDraw(x, b);
  msWmDraw(x, pg, leaves);
  return leaves;
}
/* ---- the editor canvas */
const msCv = () => $('#ms-cv');
function msK() { const pg = msPg(), st = $('#ms-stage'), W = Math.max(200, st.clientWidth - 48), H = Math.max(200, st.clientHeight - 48);
  const fit = MS.fmt === 'webtoon' ? Math.min(1, W / pg.w) : Math.min(W / pg.w, H / pg.h); return fit * MS.view; }
let msRaf = 0;
function msDrawSoon() { if (!msRaf) msRaf = requestAnimationFrame(() => { msRaf = 0; msDraw(); }); }
function msDraw() {
  const cv = msCv(), pg = msPg(); if (!cv || !pg || $('#msapp').classList.contains('hidden')) return;
  const k = msK(), dpr = Math.min(2, window.devicePixelRatio || 1), W = Math.round(pg.w * k), H = Math.round(pg.h * k);
  if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); cv.style.width = W + 'px'; cv.style.height = H + 'px'; }
  const x = cv.getContext('2d'); x.setTransform(k * dpr, 0, 0, k * dpr, 0, 0);
  const px = 1 / k;                                       // one screen pixel in page units
  const leaves = msDrawPage(x, pg, { px }); MS.leaves = leaves;
  for (const l of leaves) { if (!l.P) continue; const sel = MS.sel.includes(l.node.id);
    if (sel) { x.strokeStyle = '#6ef0d0'; x.lineWidth = 4 * px; x.setLineDash([]); x.beginPath(); l.P.forEach((p, i) => x[i ? 'lineTo' : 'moveTo'](p[0], p[1])); x.closePath(); x.stroke(); } }
  const B = MS.selB != null && pg.bubbles.find(b => b.id === MS.selB);
  if (B) { x.strokeStyle = '#6ef0d0'; x.lineWidth = 2 * px; x.setLineDash([6 * px, 4 * px]); x.strokeRect(B.x, B.y, B.w, B.h); x.setLineDash([]);
    x.fillStyle = '#6ef0d0'; x.fillRect(B.x + B.w - 7 * px, B.y + B.h - 7 * px, 14 * px, 14 * px);
    if (B.tail && B.type !== 'narr') { x.beginPath(); x.arc(B.tail[0], B.tail[1], 8 * px, 0, 7); x.fill(); x.strokeStyle = '#0b1c18'; x.stroke(); } }
  const d = MS.drag; if (d && d.kind === 'slice' && d.b) { x.strokeStyle = '#ff4d6d'; x.lineWidth = 3 * px; x.setLineDash([10 * px, 6 * px]); x.beginPath(); x.moveTo(...d.a); x.lineTo(...d.b); x.stroke(); x.setLineDash([]); }
}
function msPt(e) { const r = msCv().getBoundingClientRect(), k = msK(); return [(e.clientX - r.left) / k, (e.clientY - r.top) / k]; }
function msLeafAt(p) { return (MS.leaves || []).find(l => l.P && msInside(l.P, p[0], p[1])) || null; }
function msBubbleAt(p) { const pg = msPg(), px = 1 / msK();
  for (let i = pg.bubbles.length - 1; i >= 0; i--) { const b = pg.bubbles[i];
    if (b.id === MS.selB && b.tail && Math.hypot(p[0] - b.tail[0], p[1] - b.tail[1]) < 12 * px) return { b, part: 'tail' };
    if (b.id === MS.selB && Math.abs(p[0] - (b.x + b.w)) < 12 * px && Math.abs(p[1] - (b.y + b.h)) < 12 * px) return { b, part: 'size' };
    if (p[0] >= b.x && p[0] <= b.x + b.w && p[1] >= b.y && p[1] <= b.y + b.h) return { b, part: 'move' }; }
  return null; }
/* ---- the Slice tool: a straight cut through one panel, at any angle; the new edge gets the page's gutter */
function msSlice(a, b, snap) {
  let dx = b[0] - a[0], dy = b[1] - a[1]; if (Math.hypot(dx, dy) < 12) return false;
  const ang = Math.atan2(dy, dx), st = snap ? Math.PI / 12 : 0;
  let A = ang; for (const t of [0, Math.PI / 2, Math.PI, -Math.PI / 2, -Math.PI]) if (Math.abs(ang - t) < 0.06) A = t;      // nearly flat / upright: exactly
  if (st) A = Math.round(ang / st) * st;
  const len = Math.hypot(dx, dy), mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; dx = Math.cos(A) * len; dy = Math.sin(A) * len;
  const p0 = [mid[0] - dx / 2, mid[1] - dy / 2], p1 = [mid[0] + dx / 2, mid[1] + dy / 2];
  const L = (MS.leaves || []).find(l => msInside(l.R, mid[0], mid[1])) || (MS.leaves || []).find(l => msInside(l.R, a[0], a[1])); if (!L) { toast('Slice across a panel.', 'bad'); return false; }
  const nx = -(p1[1] - p0[1]), ny = p1[0] - p0[0], c = nx * p0[0] + ny * p0[1], s1 = msClip(L.R, nx, ny, c), s2 = msClip(L.R, -nx, -ny, -c), ar = Math.abs(msArea(L.R));
  if (Math.abs(msArea(s1)) < ar * 0.03 || Math.abs(msArea(s2)) < ar * 0.03) { toast('That cut would leave a sliver. Drag right across the panel.', 'bad'); return false; }
  const pg = msPg(), g = pg.g; if (!msInset(s1, g / 2) || !msInset(s2, g / 2)) { toast('One side would be too small to hold a panel with this gutter.', 'bad'); return false; }
  msPush(); const bx = msBox(L.R), u = p => [Math.round((p[0] - bx.x) / bx.w * 10000) / 10000, Math.round((p[1] - bx.y) / bx.h * 10000) / 10000];
  const keep = { ...L.node }, other = msP();
  const n = { t: 'cut', a: u(p0), b: u(p1), n: Math.abs(msArea(s1)) >= Math.abs(msArea(s2)) ? [keep, other] : [other, keep] };
  msReplace(L.node, n); MS.sel = [other.id]; msAll(); return true;
}
/* ---- delete / merge / replace */
function msDelete(ids) {
  ids = ids.filter(id => msFind(id)); if (!ids.length) return;
  msPush(); let n = 0;
  for (const id of ids) { const h = msFind(id); if (!h) continue; const pg = msPg(), par = msParentOf(h.node);
    if (!par) { delete h.node.img; continue; }                       // the only panel: just empty it
    if (par.t === 'cut') msReplace(par, par.n[0] === h.node ? par.n[1] : par.n[0]);
    else { par.parts = par.parts.filter(p => p.n !== h.node); if (par.parts.length === 1) msReplace(par, par.parts[0].n); }
    n++; void pg; }
  n += msPrune(); MS.sel = []; msAll(); if (n) toast(n === 1 ? 'Panel deleted: the panels next to it grew into its place.' : `${n} panels deleted.`, 'ok');
}
/* a panel squeezed too small to hold the gutter (after a delete or merge stretched the slices around it) would be invisible: fold it into its neighbour */
function msPrune() { let n = 0;
  for (let k = 0; k < 40; k++) { const L = msLeaves(msPg()); if (L.length < 2) break; const z = L.find(l => !l.P); if (!z) break; const par = msParentOf(z.node); if (!par) break;
    const img = z.node.img;
    if (par.t === 'cut') { const o = par.n[0] === z.node ? par.n[1] : par.n[0]; msReplace(par, o); if (img && o.t === 'panel' && !o.img) o.img = img; }
    else { par.parts = par.parts.filter(p => p.n !== z.node); if (par.parts.length === 1) msReplace(par, par.parts[0].n); }
    n++; }
  return n; }
function msMerge() {
  if (MS.sel.length !== 2) { toast('Select two panels next to each other (Shift + click), then Merge.', 'bad'); return; }
  const hs = MS.sel.map(id => msFind(id)); if (hs.some(h => !h) || MS.sel[0] === MS.sel[1]) { MS.sel = []; msAll(); toast('Select two panels next to each other (Shift + click), then Merge.', 'bad'); return; }
  const [A, B] = hs.map(h => h.node), pa = msParentOf(A), pb = msParentOf(B);
  if (pa && pb && pa !== pb && msMergeAcross(A, B, pa, pb)) return;
  if (!pa || pa !== pb) { toast('Those two can’t become one clean panel (together they would not be a straight-sided shape). Pick two neighbours in the same row, column or slice, or two that line up edge to edge.', 'bad'); return; }
  msPush(); const img = A.img || B.img, keep = { t: 'panel', id: A.id }; if (img) keep.img = img;
  if (pa.t === 'cut') msReplace(pa, keep);
  else { const ia = pa.parts.findIndex(p => p.n === A), ib = pa.parts.findIndex(p => p.n === B); if (Math.abs(ia - ib) !== 1) { MS.undo.pop(); toast('Pick two panels right next to each other.', 'bad'); return; }
    const lo = Math.min(ia, ib); pa.parts.splice(lo, 2, { f: pa.parts[ia].f + pa.parts[ib].f, n: keep }); if (pa.parts.length === 1) msReplace(pa, keep); }
  msPrune(); MS.sel = [keep.id]; msAll(); toast('Merged into one panel.', 'ok');
}
/* two panels in neighbouring rows (or columns) whose edges line up: regroup that part of the layout so the two sit side by side in one split, then merge them.
   The page looks exactly the same before the merge. */
function msMergeAcross(A, B, pa, pb) {
  if (pa.t !== 'split' || pb.t !== 'split' || pa.dir !== pb.dir) return false;
  const G = msParentOf(pa); if (!G || G.t !== 'split' || G.dir === pa.dir || msParentOf(pb) !== G) return false;
  let ga = G.parts.findIndex(p => p.n === pa), gb = G.parts.findIndex(p => p.n === pb); if (Math.abs(ga - gb) !== 1) return false;
  if (ga > gb) { [A, B] = [B, A]; [pa, pb] = [pb, pa]; [ga, gb] = [gb, ga]; }
  const ia = pa.parts.findIndex(p => p.n === A), ib = pb.parts.findIndex(p => p.n === B);
  const edges = (sp, i) => { const tot = sp.parts.reduce((a, x) => a + x.f, 0); let lo = 0; for (let k = 0; k < i; k++) lo += sp.parts[k].f; return [lo / tot, (lo + sp.parts[i].f) / tot]; };
  const ea = edges(pa, ia), eb = edges(pb, ib); if (Math.abs(ea[0] - eb[0]) > 0.004 || Math.abs(ea[1] - eb[1]) > 0.004) return false;
  msPush();
  const fa = G.parts[ga].f, fb = G.parts[gb].f, across = pa.dir === 'col' ? 'row' : 'col';
  const side = parts => parts.length === 1 ? parts[0].n : { t: 'split', dir: pa.dir, parts };
  const pair = (x, y) => ({ t: 'split', dir: across, parts: [{ f: fa, n: x }, { f: fb, n: y }] });
  const keep = { t: 'panel', id: A.id }; const img = A.img || B.img; if (img) keep.img = img;
  const out = [], L1 = pa.parts.slice(0, ia), L2 = pb.parts.slice(0, ib), R1 = pa.parts.slice(ia + 1), R2 = pb.parts.slice(ib + 1);
  if (L1.length) out.push({ f: ea[0], n: pair(side(L1), side(L2)) });
  out.push({ f: ea[1] - ea[0], n: keep });
  if (R1.length) out.push({ f: 1 - ea[1], n: pair(side(R1), side(R2)) });
  if ((L1.length > 0) !== (L2.length > 0) || (R1.length > 0) !== (R2.length > 0)) { MS.undo.pop(); return false; }
  const nw = { t: 'split', dir: pa.dir, parts: out };
  G.parts.splice(ga, 2, { f: fa + fb, n: nw }); if (G.parts.length === 1) msReplace(G, nw);
  msPrune(); MS.sel = [keep.id]; msAll(); toast('Merged into one panel.', 'ok'); return true;
}
function msUseTemplate(tid, target) {
  const T = MS_TPL[MS.fmt].find(t => t.id === tid); if (!T) return;
  msPush();
  if (target) { const h = msFind(target); if (!h) return; const sub = T.make(), img = h.node.img; msReplace(h.node, sub);
    const mine = new Set(msWalk(sub, [[0, 0], [1, 0], [1, 1], [0, 1]], []).map(l => l.node)), L = msLeaves(msPg());
    if (L.some(l => mine.has(l.node) && !l.P)) { msLoad(MS.undo.pop()); msAll(); toast(`That panel is too small for <b>${esc(T.name)}</b> with this gutter. Pick a smaller layout, a bigger panel, or a smaller gutter.`, 'bad'); return; }
    if (img) { const first = L.find(l => mine.has(l.node)); if (first) first.node.img = img; }
    MS.sel = []; toast(`<b>${T.name}</b> put into that panel. The panels around it stayed as they were.`, 'ok'); }
  else { const old = msPg(), imgs = msLeaves(old).map(l => l.node.img).filter(Boolean), pg = msPage(tid); pg.bubbles = old.bubbles; pg.id = old.id;
    if (MS.fmt !== 'webtoon') { pg.bg = old.bg; pg.bc = old.bc; pg.bw = old.bw; }
    msLeaves(pg).forEach((l, i) => { if (imgs[i]) l.node.img = imgs[i]; }); MS.pages[MS.cur] = pg; MS.sel = []; }
  $('#ms-tpl').classList.add('hidden'); msAll();
}
/* ---- UI */
function msShow() { if (!MS.pages.length) msInit(); msAll(); setTimeout(msDrawSoon, 30); }
function msInit() {
  let saved = null; try { saved = localStorage.getItem('kiru.mstudio' + (typeof KSFX === 'string' ? KSFX : '')); } catch (e) {}
  if (saved) { try { msLoad(saved); if (MS.pages.length) return; } catch (e) {} }
  MS.fmt = 'manga'; MS.pages = [msPage('sandan')]; MS.cur = 0;
}
function msAll() { msPaintSide(); msPaintPages(); msPaintProps(); msDrawSoon(); msSaveSoon(); }
function msPaintSide() {
  $('#ms-fmt').value = MS.fmt; $('#ms-tools').querySelectorAll('[data-tool]').forEach(b => b.classList.toggle('on', b.dataset.tool === MS.tool));
  $('#ms-stage').dataset.tool = MS.tool; $('#ms-merge').disabled = MS.sel.length !== 2;
  $('#ms-undo').disabled = !MS.undo.length; $('#ms-redo').disabled = !MS.redo.length;
  $('#ms-dir').textContent = MS_FMT[MS.fmt].rtl ? 'reads right to left' : MS.fmt === 'webtoon' ? 'scrolls top to bottom' : 'reads left to right';
}
function msThumb(pg, w) { const c = document.createElement('canvas'), k = w / pg.w; c.width = w; c.height = Math.round(pg.h * k); const x = c.getContext('2d'); x.scale(k, k); msDrawPage(x, pg, true); return c; }
let msPagesTm = 0;
function msPaintPages() { clearTimeout(msPagesTm); msPagesTm = setTimeout(() => {
  const box = $('#ms-pagelist'); box.innerHTML = '';
  MS.pages.forEach((pg, i) => { const d = document.createElement('div'); d.className = 'ms-pthumb' + (i === MS.cur ? ' on' : ''); d.dataset.i = i;
    const c = msThumb(pg, 120); d.appendChild(c); const s = document.createElement('span'); s.textContent = (MS.fmt === 'webtoon' ? 'Part ' : 'Page ') + (i + 1); d.appendChild(s); box.appendChild(d); });
  $('#ms-pdel').disabled = MS.pages.length < 2; $('#ms-pup').disabled = MS.cur === 0; $('#ms-pdown').disabled = MS.cur >= MS.pages.length - 1; }, 120); }
function msPaintProps() {
  const pg = msPg(), B = MS.selB != null && pg.bubbles.find(b => b.id === MS.selB), L = MS.sel.length === 1 ? msFind(MS.sel[0]) : null;
  const set = (id, v) => { const el = $('#' + id); if (el && document.activeElement !== el) { if (el.type === 'checkbox') el.checked = !!v; else el.value = v; } };
  set('ms-g', pg.g); set('ms-bw', pg.bw); set('ms-bc', pg.bc); set('ms-bg', pg.bg); set('ms-m', pg.mx);
  $('#ms-g-v').textContent = pg.g + ' px'; $('#ms-bw-v').textContent = pg.bw + ' px'; $('#ms-m-v').textContent = pg.mx + ' px';
  $('#ms-sec-panel').classList.toggle('hidden', !L); $('#ms-sec-bub').classList.toggle('hidden', !B);
  if (L) { const im = L.node.img; $('#ms-pinfo').textContent = im ? `${im.w} × ${im.h} picture` : 'empty: click it, or drop a picture on it';
    for (const id of ['ms-pfit', 'ms-pfill', 'ms-pclear', 'ms-pz']) $('#' + id).disabled = !im; if (im) { set('ms-pz', Math.round(im.s * 100)); $('#ms-pz-v').textContent = Math.round(im.s * 100) + '%'; } }
  if (B) { set('ms-btype', B.type); set('ms-bfill', B.fill); set('ms-bstroke', B.stroke); set('ms-bsw', B.sw); set('ms-bnos', B.noStroke); set('ms-bfont', B.font); set('ms-bsize', B.size); set('ms-bcol', B.color); set('ms-bbold', B.bold);
    $('#ms-bsw-v').textContent = B.sw + ' px'; $('#ms-bsize-v').textContent = B.size + ' px'; $('#ms-balign').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.a === (B.align || 'center'))); }
  const w = MS.wm; set('ms-wm-on', w.on); set('ms-wm-text', w.text); set('ms-wm-op', w.op); set('ms-wm-size', w.size); set('ms-wm-m', w.margin);
  $('#ms-wm-op-v').textContent = w.op + '%'; $('#ms-wm-size-v').textContent = w.size + '%'; $('#ms-wm-m-v').textContent = w.margin + ' px';
  for (const [id, k] of [['ms-wm-kind', 'kind'], ['ms-wm-pos', 'pos'], ['ms-wm-scope', 'scope'], ['ms-wm-pages', 'pages']]) $('#' + id).querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === w[k]));
  $('#ms-wm-textrow').classList.toggle('hidden', w.kind !== 'text'); $('#ms-wm-logorow').classList.toggle('hidden', w.kind !== 'logo');
  $('#ms-wm-body').classList.toggle('off', !w.on);
}
function msTplOpen(target) {
  MS.tplTarget = target || null; const g = $('#ms-tplgrid'); g.innerHTML = '';
  for (const T of MS_TPL[MS.fmt]) { const b = document.createElement('button'); b.className = 'ms-tpl'; b.dataset.t = T.id;
    const pg = { ...msPage(T.id), bubbles: [] }; const c = msThumb(pg, MS.fmt === 'webtoon' ? 90 : 120); b.appendChild(c);
    b.insertAdjacentHTML('beforeend', `<b>${esc(T.name)}</b><span>${esc(T.note)}</span>`); g.appendChild(b); }
  $('#ms-tpl-t').textContent = target ? 'Replace this panel with a layout' : (MS_FMT[MS.fmt].name + ' layouts');
  $('#ms-tpl').classList.remove('hidden');
}
function msNewBubble(p) {
  const pg = msPg(), W = pg.w * (MS.fmt === 'webtoon' ? 0.42 : 0.26), H = W * (MS.btype === 'narr' ? 0.42 : 0.62);
  const b = { id: 'b' + (++MS.seq), type: MS.btype, x: p[0] - W / 2, y: p[1] - H / 2, w: W, h: H, tail: MS.btype === 'narr' ? null : [p[0] - W * 0.25, p[1] + H * 0.95],
    fill: '#ffffff', stroke: '#111111', sw: Math.round(pg.w / 400), noStroke: false, text: MS.btype === 'narr' ? 'Meanwhile…' : MS.btype === 'shout' ? 'WHAT?!' : MS.btype === 'thought' ? '…' : 'Text here', font: 'Comic Sans MS',
    size: Math.round(pg.w / (MS.fmt === 'webtoon' ? 26 : 42)), color: '#111111', align: 'center', bold: MS.btype === 'shout' };
  msPush(); pg.bubbles.push(b); MS.selB = b.id; MS.sel = []; msAll(); return b;
}
function msEditText(b) {
  const ta = $('#ms-ta'), r = msCv().getBoundingClientRect(), st = $('#ms-stage').getBoundingClientRect(), k = msK();
  ta.value = b.text || ''; ta.style.left = (r.left - st.left + $('#ms-stage').scrollLeft + b.x * k) + 'px'; ta.style.top = (r.top - st.top + $('#ms-stage').scrollTop + b.y * k) + 'px';
  ta.style.width = b.w * k + 'px'; ta.style.height = b.h * k + 'px'; ta.style.font = `${b.bold ? 700 : 500} ${Math.max(10, b.size * k)}px "${b.font}", sans-serif`; ta.style.textAlign = b.align || 'center';
  ta.classList.remove('hidden'); ta.dataset.b = b.id; ta.focus(); ta.select();
}
function msEditDone() { const ta = $('#ms-ta'); if (ta.classList.contains('hidden')) return; const b = msPg().bubbles.find(x => x.id === ta.dataset.b); ta.classList.add('hidden');
  if (b && b.text !== ta.value) { msPush(); b.text = ta.value; if (msBubbleGrow(b)) toast('The bubble grew to fit the text. Drag its square to reshape it.', 'ok'); msAll(); } }
/* ---- the reader */
function msReader(open) {
  const R = $('#ms-reader'); if (!open) { R.classList.add('hidden'); $('#ms-view').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === 'edit')); return; }
  $('#ms-view').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === 'prev'));
  const body = $('#ms-rbody'); body.innerHTML = ''; body.className = 'ms-rbody ' + (MS.fmt === 'webtoon' ? 'scroll' : 'book');
  const imgs = MS.pages.map(pg => { const c = msThumb(pg, MS.fmt === 'webtoon' ? 800 : 1100); c.className = 'ms-rpage'; return c; });
  if (MS.fmt === 'webtoon') imgs.forEach(c => body.appendChild(c));
  else { MS.rp = 0; imgs.forEach((c, i) => { c.classList.toggle('on', i === 0); body.appendChild(c); }); }
  $('#ms-rnav').classList.toggle('hidden', MS.fmt === 'webtoon'); msReaderPaint(); R.classList.remove('hidden'); R.focus();
}
function msReaderGo(d) { const n = MS.pages.length, i = clamp((MS.rp || 0) + d, 0, n - 1); if (i === MS.rp) return; const pages = $('#ms-rbody').querySelectorAll('.ms-rpage'), rtl = MS_FMT[MS.fmt].rtl;
  const out = pages[MS.rp], inn = pages[i], dir = (d > 0) !== rtl ? 1 : -1;           // a manga page turns the other way
  out.classList.remove('on'); out.classList.add(dir > 0 ? 'out-l' : 'out-r'); inn.classList.remove('out-l', 'out-r'); inn.classList.add('on', dir > 0 ? 'in-r' : 'in-l');
  setTimeout(() => { out.classList.remove('out-l', 'out-r'); inn.classList.remove('in-r', 'in-l'); }, 460); MS.rp = i; msReaderPaint(); }
function msReaderPaint() { $('#ms-rcount').textContent = MS.fmt === 'webtoon' ? '' : `${(MS.rp || 0) + 1} / ${MS.pages.length}` + (MS_FMT[MS.fmt].rtl ? ' · right to left: ← is the next page' : ''); }
/* ---- export */
function msExportOpen() {
  const F = MS.fmt, opts = F === 'webtoon' ? [['slices', 'WEBTOON slices', 'ZIP of JPGs, 800 px wide, at most 1280 px tall each (WEBTOON Canvas)'], ['long_png', 'One long PNG', 'the whole episode as one picture'], ['long_jpg', 'One long JPG', 'smaller file']]
    : F === 'manga' ? [['pdf', 'PDF (print)', `B5, single pages, ${MS_FMT.manga.dpi} DPI`], ['cbz', 'CBZ (digital readers)', 'sequential JPG pages, right-to-left reading set']]
    : [['pdf', 'PDF (universal)', `A4, single pages, ${MS_FMT.comic.dpi} DPI`], ['cbz', 'CBZ (readers)', 'sequential JPG pages'], ['tiff', 'TIFF (print)', '300 DPI, lossless, one file with every page']];
  $('#ms-xopts').innerHTML = opts.map(([k, n, s], i) => `<label class="ms-xopt"><input type="radio" name="ms-xk" value="${k}"${i ? '' : ' checked'}><b>${n}</b><span>${s}</span></label>`).join('');
  $('#ms-xname').value = $('#ms-xname').value || (F === 'webtoon' ? 'episode' : F === 'manga' ? 'chapter' : 'issue');
  $('#ms-xst').textContent = `${MS.pages.length} ${F === 'webtoon' ? 'part' : 'page'}${MS.pages.length === 1 ? '' : 's'} · ${MS_FMT[F].w} px wide` + (msWmOn(msPg()) || MS.wm.on ? ' · watermark burned in' : '');
  $('#ms-xgo').disabled = false; $('#ms-xlink').classList.add('hidden'); $('#ms-export').classList.remove('hidden');
}
async function msExport() {
  const kind = ($('#ms-export').querySelector('input[name=ms-xk]:checked') || {}).value; if (!kind) return;
  const name = ($('#ms-xname').value || 'manga').replace(/[^\w\- ]+/g, '').trim() || 'manga', job = Math.random().toString(36).slice(2, 12);
  $('#ms-xgo').disabled = true;
  try {
    for (const [i, pg] of MS.pages.entries()) {
      $('#ms-xst').textContent = `Drawing ${MS.fmt === 'webtoon' ? 'part' : 'page'} ${i + 1} of ${MS.pages.length}…`;
      for (const l of msLeaves(pg)) if (l.node.img) await new Promise(res => { const im = msImg(l.node.img.aid); if (im) return res(); const e = MS.imgs.get(l.node.img.aid); e.addEventListener('load', res, { once: true }); e.addEventListener('error', res, { once: true }); });
      if (MS.wm.on && MS.wm.kind === 'logo' && MS.wm.logo && !msImg(MS.wm.logo)) await new Promise(res => { const e = MS.imgs.get(MS.wm.logo); e.addEventListener('load', res, { once: true }); e.addEventListener('error', res, { once: true }); });
      const c = document.createElement('canvas'); c.width = pg.w; c.height = pg.h; msDrawPage(c.getContext('2d'), pg, false);
      const blob = await new Promise(r => c.toBlob(r, 'image/png')); const fd = new FormData(); fd.append('job', job); fd.append('i', i); fd.append('file', blob, `p${i}.png`);
      const r = await fetch('/api/manga/export/page', { method: 'POST', body: fd }); if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'the page could not be sent');
    }
    $('#ms-xst').textContent = 'Building the file…';
    const r = await fetch('/api/manga/export/finish', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ job, kind, name, fmt: MS.fmt, dpi: MS_FMT[MS.fmt].dpi, n: MS.pages.length }) });
    const j = await r.json(); if (!r.ok) throw new Error(j.error || 'failed');
    $('#ms-xst').textContent = `Saved ${j.name} (${j.detail}). It is in Kiru's Exports\\Manga folder.`;
    const a = $('#ms-xlink'); a.href = j.url; a.download = j.name; a.classList.remove('hidden'); MS.lastExport = j.path;
    toast(`<b>${esc(j.name)}</b> saved (${esc(j.detail)}).`, 'ok');
  } catch (e) { $('#ms-xst').textContent = 'Export failed: ' + e.message; }
  finally { $('#ms-xgo').disabled = false; }
}
/* ---- wiring */
(function msWire() {
  if (!$('#msapp')) return;
  $('#ms-fmt').onchange = e => { const f = e.target.value; if (f === MS.fmt) return;
    if (MS.pages.some(pg => msLeaves(pg).some(l => l.node.img) || pg.bubbles.length) && !confirm('Start a new ' + MS_FMT[f].name + '?\n\nThe pages of this one are replaced (Ctrl+Z brings them back).')) { e.target.value = MS.fmt; return; }
    msPush(); MS.fmt = f; MS.pages = [msPage(null, f)]; MS.cur = 0; MS.sel = []; MS.selB = null; MS.view = 1; msAll(); };
  $('#ms-tplbtn').onclick = () => msTplOpen(null);
  $('#ms-tplgrid').onclick = e => { const b = e.target.closest('[data-t]'); if (b) msUseTemplate(b.dataset.t, MS.tplTarget); };
  $('#ms-tpl-x').onclick = () => $('#ms-tpl').classList.add('hidden');
  $('#ms-tpl').addEventListener('pointerdown', e => { if (e.target === e.currentTarget) $('#ms-tpl').classList.add('hidden'); });
  $('#ms-tools').onclick = e => { const b = e.target.closest('[data-tool]'); if (b) { MS.tool = b.dataset.tool; if (b.dataset.bt) MS.btype = b.dataset.bt; msPaintSide(); } };
  $('#ms-bubbtns').onclick = e => { const b = e.target.closest('[data-bt]'); if (!b) return; MS.btype = b.dataset.bt; MS.tool = 'bubble'; $('#ms-bubbtns').querySelectorAll('[data-bt]').forEach(x => x.classList.toggle('on', x === b)); msPaintSide(); };
  $('#ms-merge').onclick = msMerge; $('#ms-undo').onclick = msUndo; $('#ms-redo').onclick = msRedo;
  $('#ms-zoom').oninput = e => { MS.view = +e.target.value / 100; $('#ms-zoom-v').textContent = e.target.value + '%'; msDrawSoon(); };
  $('#ms-view').onclick = e => { const b = e.target.closest('[data-v]'); if (b) msReader(b.dataset.v === 'prev'); };
  $('#ms-rx').onclick = () => msReader(false);
  $('#ms-rprev').onclick = () => msReaderGo(MS_FMT[MS.fmt].rtl ? 1 : -1); $('#ms-rnext').onclick = () => msReaderGo(MS_FMT[MS.fmt].rtl ? -1 : 1);
  $('#ms-reader').addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape') msReader(false);
    else if (e.key === 'ArrowRight') msReaderGo(MS_FMT[MS.fmt].rtl ? -1 : 1); else if (e.key === 'ArrowLeft') msReaderGo(MS_FMT[MS.fmt].rtl ? 1 : -1); });
  $('#ms-xbtn').onclick = msExportOpen; $('#ms-xgo').onclick = msExport; $('#ms-xx').onclick = () => $('#ms-export').classList.add('hidden');
  $('#ms-export').addEventListener('pointerdown', e => { if (e.target === e.currentTarget) $('#ms-export').classList.add('hidden'); });
  // pages
  $('#ms-pagelist').onclick = e => { const d = e.target.closest('[data-i]'); if (!d) return; MS.cur = +d.dataset.i; MS.sel = []; MS.selB = null; msAll(); };
  $('#ms-padd').onclick = () => { msPush(); const pg = msPage(msPg() ? msPg().tpl : null); MS.pages.splice(MS.cur + 1, 0, pg); MS.cur++; MS.sel = []; msAll(); };
  $('#ms-pdel').onclick = () => { if (MS.pages.length < 2) return; msPush(); MS.pages.splice(MS.cur, 1); MS.cur = Math.min(MS.cur, MS.pages.length - 1); MS.sel = []; msAll(); };
  $('#ms-pup').onclick = () => { if (!MS.cur) return; msPush(); const i = MS.cur; [MS.pages[i - 1], MS.pages[i]] = [MS.pages[i], MS.pages[i - 1]]; MS.cur--; msAll(); };
  $('#ms-pdown').onclick = () => { if (MS.cur >= MS.pages.length - 1) return; msPush(); const i = MS.cur; [MS.pages[i + 1], MS.pages[i]] = [MS.pages[i], MS.pages[i + 1]]; MS.cur++; msAll(); };
  // page props
  const pgIn = (id, k) => { $('#' + id).addEventListener('input', e => { if (!msPgIn.p) { msPush(); msPgIn.p = true; } const pg = msPg(), F = MS_FMT[MS.fmt];
      pg[k] = e.target.type === 'range' ? +e.target.value : e.target.value; if (k === 'mx') pg.my = Math.max(0, Math.round(+e.target.value * F.my / F.mx)); msAll(); });
    $('#' + id).addEventListener('change', () => { msPgIn.p = false; }); };
  const msPgIn = {}; pgIn('ms-g', 'g'); pgIn('ms-bw', 'bw'); pgIn('ms-bc', 'bc'); pgIn('ms-bg', 'bg'); pgIn('ms-m', 'mx');
  // panel props
  $('#ms-ppic').onclick = () => { if (MS.sel.length) { MS.fileFor = MS.sel.slice(); $('#ms-file').click(); } };
  $('#ms-file').onchange = e => { const fs = [...(e.target.files || [])]; const ids = (MS.fileFor && MS.fileFor.length ? MS.fileFor : MS.sel || []).filter(id => msFind(id)); e.target.value = ''; if (!fs.length) return; if (!ids.length) { toast('Pick a panel first, then add the picture.', 'bad'); return; }
    const rest = (MS.leaves || []).map(l => l.node.id).filter(id => !ids.includes(id) && !msFind(id).node.img); msFill(ids.concat(rest), fs); };
  $('#ms-pfit').onclick = () => { const h = msFind(MS.sel[0]); if (!h || !h.node.img) return; msPush(); Object.assign(h.node.img, { fit: 'contain', s: 1, ox: 0, oy: 0 }); msAll(); };
  $('#ms-pfill').onclick = () => { const h = msFind(MS.sel[0]); if (!h || !h.node.img) return; msPush(); Object.assign(h.node.img, { fit: 'cover', s: 1, ox: 0, oy: 0 }); msAll(); };
  $('#ms-pclear').onclick = () => { const h = msFind(MS.sel[0]); if (!h || !h.node.img) return; msPush(); delete h.node.img; msAll(); };
  $('#ms-pz').addEventListener('pointerdown', () => msPush());
  $('#ms-pz').oninput = e => { const h = msFind(MS.sel[0]); if (!h || !h.node.img) return; h.node.img.s = +e.target.value / 100; $('#ms-pz-v').textContent = e.target.value + '%'; msDrawSoon(); msSaveSoon(); };
  $('#ms-prep').onclick = () => { if (MS.sel.length === 1) msTplOpen(MS.sel[0]); };
  $('#ms-pdelete').onclick = () => msDelete(MS.sel.slice());
  // bubble props
  const B = () => msPg().bubbles.find(b => b.id === MS.selB);
  const bIn = (id, k, num) => { const el = $('#' + id); el.addEventListener(el.type === 'checkbox' || el.tagName === 'SELECT' ? 'change' : 'input', e => { const b = B(); if (!b) return; if (!bIn.p) { msPush(); bIn.p = true; setTimeout(() => { bIn.p = false; }, 500); }
    b[k] = el.type === 'checkbox' ? el.checked : num ? +el.value : el.value; if (k === 'type' && b.type !== 'narr' && !b.tail) b.tail = [b.x + b.w * 0.25, b.y + b.h * 1.4]; msAll(); }); };
  bIn('ms-btype', 'type'); bIn('ms-bfill', 'fill'); bIn('ms-bstroke', 'stroke'); bIn('ms-bsw', 'sw', 1); bIn('ms-bnos', 'noStroke'); bIn('ms-bfont', 'font'); bIn('ms-bsize', 'size', 1); bIn('ms-bcol', 'color'); bIn('ms-bbold', 'bold');
  $('#ms-balign').onclick = e => { const a = e.target.closest('[data-a]'), b = B(); if (!a || !b) return; msPush(); b.align = a.dataset.a; msAll(); };
  $('#ms-bedit').onclick = () => { const b = B(); if (b) msEditText(b); };
  $('#ms-bdel').onclick = () => { const pg = msPg(); if (MS.selB == null) return; msPush(); pg.bubbles = pg.bubbles.filter(b => b.id !== MS.selB); MS.selB = null; msAll(); };
  $('#ms-bfont').innerHTML = ['Comic Sans MS', ...(typeof IM_FONTS !== 'undefined' ? IM_FONTS : [])].filter((f, i, A) => A.indexOf(f) === i).map(f => `<option value="${esc(f)}">${esc(f)}</option>`).join('');
  $('#ms-ta').addEventListener('blur', msEditDone); $('#ms-ta').addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) { e.preventDefault(); $('#ms-ta').blur(); } });
  // watermark
  const W = MS.wm, wIn = (id, k, num) => { $('#' + id).addEventListener(id === 'ms-wm-on' ? 'change' : 'input', e => { W[k] = e.target.type === 'checkbox' ? e.target.checked : num ? +e.target.value : e.target.value; msAll(); }); };
  wIn('ms-wm-on', 'on'); wIn('ms-wm-text', 'text'); wIn('ms-wm-op', 'op', 1); wIn('ms-wm-size', 'size', 1); wIn('ms-wm-m', 'margin', 1);
  for (const [id, k] of [['ms-wm-kind', 'kind'], ['ms-wm-pos', 'pos'], ['ms-wm-scope', 'scope'], ['ms-wm-pages', 'pages']])
    $('#' + id).onclick = e => { const b = e.target.closest('[data-v]'); if (!b) return; W[k] = b.dataset.v; if (k === 'pages') W.only = msPg().id; msAll(); };
  $('#ms-wm-logobtn').onclick = () => $('#ms-wm-file').click();
  $('#ms-wm-file').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; try { const im = await msUpload(f); W.logo = im.aid; W.kind = 'logo'; W.on = true; msAll(); } catch (x) { toast(esc(x.message), 'bad'); } };
  // canvas
  const cv = msCv(), stage = $('#ms-stage');
  cv.addEventListener('pointerdown', e => {
    if (e.button === 2) return; msEditDone(); const p = msPt(e);
    if (MS.tool === 'slice') { MS.drag = { kind: 'slice', a: p, b: null }; cv.setPointerCapture(e.pointerId); return; }
    const bh = msBubbleAt(p);
    if (bh) { MS.selB = bh.b.id; MS.sel = []; msPush(); MS.drag = { kind: 'b', part: bh.part, b: bh.b, p0: p, o: { x: bh.b.x, y: bh.b.y, w: bh.b.w, h: bh.b.h, tail: bh.b.tail && bh.b.tail.slice() }, moved: false }; cv.setPointerCapture(e.pointerId); msAll(); return; }
    if (MS.tool === 'bubble') { const l = msLeafAt(p); if (!l && !(p[0] > 0 && p[1] > 0 && p[0] < msPg().w && p[1] < msPg().h)) return; msNewBubble(p); return; }
    MS.selB = null; const l = msLeafAt(p);
    if (!l) { MS.sel = []; msAll(); return; }
    if (e.shiftKey) { MS.sel = MS.sel.includes(l.node.id) ? MS.sel.filter(x => x !== l.node.id) : MS.sel.concat([l.node.id]).slice(-2); msAll(); return; }
    MS.sel = [l.node.id];
    if (!l.node.img) { msAll(); MS.fileFor = [l.node.id]; $('#ms-file').click(); return; }
    msPush(); MS.drag = { kind: 'pan', node: l.node, p0: p, ox: l.node.img.ox, oy: l.node.img.oy, moved: false }; cv.setPointerCapture(e.pointerId); msAll();
  });
  cv.addEventListener('pointermove', e => {
    const d = MS.drag, p = msPt(e);
    if (!d) { const bh = msBubbleAt(p); cv.style.cursor = MS.tool === 'slice' ? 'crosshair' : bh ? (bh.part === 'size' ? 'nwse-resize' : bh.part === 'tail' ? 'grab' : 'move') : MS.tool === 'bubble' ? 'copy' : (msLeafAt(p) && msLeafAt(p).node.img ? 'grab' : 'pointer'); return; }
    if (d.kind === 'slice') { d.b = p; msDrawSoon(); return; }
    const dx = p[0] - d.p0[0], dy = p[1] - d.p0[1]; if (Math.hypot(dx, dy) > 2) d.moved = true;
    if (d.kind === 'pan') { d.node.img.ox = Math.round(d.ox + dx); d.node.img.oy = Math.round(d.oy + dy); msDrawSoon(); return; }
    if (d.kind === 'b') { const b = d.b, o = d.o;
      if (d.part === 'move') { b.x = o.x + dx; b.y = o.y + dy; if (o.tail) b.tail = [o.tail[0] + dx, o.tail[1] + dy]; }
      else if (d.part === 'size') { b.w = Math.max(40, o.w + dx); b.h = Math.max(30, o.h + dy); }
      else if (d.part === 'tail') b.tail = [o.tail[0] + dx, o.tail[1] + dy];
      msDrawSoon(); }
  });
  cv.addEventListener('pointerup', e => { const d = MS.drag; MS.drag = null; if (!d) return;
    if (d.kind === 'slice') { if (d.b) msSlice(d.a, d.b, e.shiftKey); msDrawSoon(); return; }
    if (!d.moved) MS.undo.pop(); msAll(); });
  cv.addEventListener('dblclick', e => { const p = msPt(e), bh = msBubbleAt(p); if (bh) { msEditText(bh.b); return; }
    const l = msLeafAt(p); if (l) { MS.sel = [l.node.id]; MS.fileFor = [l.node.id]; $('#ms-file').click(); } });
  cv.addEventListener('wheel', e => { if (e.ctrlKey) { e.preventDefault(); MS.view = clamp(MS.view * (e.deltaY < 0 ? 1.1 : 1 / 1.1), 0.25, 4); $('#ms-zoom').value = Math.round(MS.view * 100); $('#ms-zoom-v').textContent = Math.round(MS.view * 100) + '%'; msDrawSoon(); return; }
    const l = msLeafAt(msPt(e)); if (!l || !l.node.img) return; e.preventDefault();
    if (!msWheelP || performance.now() - msWheelP > 700) msPush(); msWheelP = performance.now();
    l.node.img.s = clamp(l.node.img.s * (e.deltaY < 0 ? 1.08 : 1 / 1.08), 0.2, 8); MS.sel = [l.node.id]; msPaintProps(); msDrawSoon(); msSaveSoon(); }, { passive: false });
  let msWheelP = 0;
  cv.addEventListener('contextmenu', e => { e.preventDefault(); const p = msPt(e), l = msLeafAt(p); if (!l) return; if (!MS.sel.includes(l.node.id)) MS.sel = [l.node.id]; msAll();
    kMenu(e.clientX, e.clientY, [{ label: l.node.img ? 'Change picture…' : 'Add picture…', run: () => { MS.fileFor = [l.node.id]; $('#ms-file').click(); } },
      { label: 'Fit picture in the panel', dis: !l.node.img, run: () => $('#ms-pfit').click() }, { label: 'Fill the panel', dis: !l.node.img, run: () => $('#ms-pfill').click() },
      { label: 'Remove picture', dis: !l.node.img, run: () => $('#ms-pclear').click() }, '-',
      { label: 'Replace with Template…', run: () => msTplOpen(l.node.id) }, { label: 'Merge the two selected', dis: MS.sel.length !== 2, run: msMerge },
      { label: 'Delete panel', run: () => msDelete([l.node.id]) }]); });
  stage.addEventListener('dragover', e => { e.preventDefault(); stage.classList.add('over'); });
  stage.addEventListener('dragleave', () => stage.classList.remove('over'));
  stage.addEventListener('drop', e => { e.preventDefault(); stage.classList.remove('over'); const fs = e.dataTransfer.files; if (!fs.length) return;
    const l = msLeafAt(msPt(e)), order = (MS.leaves || []).map(x => x.node.id), empties = order.filter(id => !msFind(id).node.img);
    const ids = l ? [l.node.id, ...empties.filter(id => id !== l.node.id)] : empties; msFill(ids, fs); });
  window.addEventListener('keydown', e => {
    if ($('#msapp').classList.contains('hidden') || !$('#ms-reader').classList.contains('hidden')) return;
    const ae = document.activeElement; if (ae && /^(TEXTAREA|INPUT|SELECT)$/.test(ae.tagName) && ae.type !== 'range' && ae.type !== 'checkbox') return;
    const k = e.key.toLowerCase(), C = e.ctrlKey || e.metaKey;
    if (C && k === 'z') { e.preventDefault(); e.shiftKey ? msRedo() : msUndo(); return; } if (C && k === 'y') { e.preventDefault(); msRedo(); return; }
    if (C) return;
    if (k === 'v') { MS.tool = 'select'; msPaintSide(); } else if (k === 's') { MS.tool = 'slice'; msPaintSide(); } else if (k === 'b') { MS.tool = 'bubble'; msPaintSide(); }
    else if (k === 'delete' || k === 'backspace') { e.preventDefault(); if (MS.selB != null) $('#ms-bdel').click(); else if (MS.sel.length) msDelete(MS.sel.slice()); }
    else if (k === 'escape') { MS.sel = []; MS.selB = null; MS.tool = 'select'; msAll(); }
    else if (k === 'p') msReader(true);
  });
  window.addEventListener('resize', msDrawSoon);
})();
/* this page is a tab: when another tab is shown, whatever plays here stops (two projects must not sound at once) */
window.kiruTabHide = () => { try { if (S.playing) pause(); } catch (e) {} try { if (TL.playing) tlPause(); } catch (e) {} };
/* this page is a tab: tell the window it is ready (a duplicated tab gets its project now) */
if (KFRAME) setTimeout(() => { try { const b = kShell(); if (b) b.ready(); } catch (e) {} }, 300);
