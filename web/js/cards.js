/* ============================================================ Cards & Frames: the cut (each pane of a Duo / Triptych / Split) on a card
   over a background made from the same picture. Same sums as app.py (parse_card / card_layout / card_art / the card block of the render). */
const CARD0 = () => ({ on: true, shape: 'rect', aspect: 'pic', size: 60, x: OW / 2, y: OH / 2, tilt: 0, rad: 4, bw: 3, bcol: '#ffffff', so: 55, sb: 30, sd: 18, sa: 90, sc: '#000000', bg: 'blur', bgcol: '#101018', gap: 3,
  arr: 'row', ry: 0, rx: 0, cam: 'still', arrive: 'together' });
const CARD_ASPECTS = { square: 1, portrait: 4 / 5, tall: 9 / 16, wide: 16 / 9 }, cardRec3d = { s: null };
const cardFree = rec => !!(rec && rec.card && rec.card.on && rec.card.free);           // Free cards: the cut is only the background, each card is a layer of its own (rec.ovs with .card)
const cardOf = rec => rec && rec.card && rec.card.on && !(rec.card.free && rec.card.bg === 'clip') ? Object.assign(CARD0(), rec.card) : null;
const pyRound = v => { const f = Math.floor(v), d = v - f; return d > 0.5 ? f + 1 : d < 0.5 ? f : (f % 2 === 0 ? f : f + 1); };       // (Python's round: halves to even)
function cardRects(rec) {                              // the panes of the cut's picture (output px): the cards' contents
  if (!isTri(rec)) return { vert: false, rects: [[0, 0, OW, OH]] };
  const gm = triGeom(rec), out = []; let pos = 0;
  if (gm.vert) { gm.h.forEach(h => { out.push([0, pos, OW, h]); pos += h; }); return { vert: true, rects: out }; }
  gm.w.forEach(w => { out.push([pos, 0, w, OH]); pos += w + gm.gap; }); return { vert: false, rects: out };
}
function cardLayout(cd, n, vert, a0) {
  let a = cd.aspect === 'pic' ? a0 : CARD_ASPECTS[cd.aspect]; if ((cd.shape === 'circle' || cd.shape === 'heart') && cd.aspect === 'pic') a = 1;
  const G = n > 1 ? pyRound(OW * cd.gap / 100) : 0; let cw, ch, gw, gh;
  if (vert) { ch = Math.max(8, pyRound((OH * cd.size / 100 - G * (n - 1)) / n / 2) * 2); cw = Math.max(8, pyRound(ch * a / 2) * 2); gw = cw; gh = n * ch + (n - 1) * G; }
  else { cw = Math.max(8, pyRound((OW * cd.size / 100 - G * (n - 1)) / n / 2) * 2); ch = Math.max(8, pyRound(cw / a / 2) * 2); gw = n * cw + (n - 1) * G; gh = ch; }
  const m = Math.min(cw, ch); let bw = pyRound(m * cd.bw / 100); if (cd.shape === 'polaroid') bw = Math.max(bw, pyRound(m * 0.04));
  const bwb = cd.shape === 'polaroid' ? pyRound(bw * 3.6) : bw, pad = cd.so > 0 ? Math.ceil(cd.sb * 1.5 + 4) : 0, P = Math.ceil((pad + cd.sd) / 2) * 2;
  const cards = []; for (let k = 0; k < n; k++) cards.push(vert ? [P, P + k * (ch + G)] : [P + k * (cw + G), P]);
  return { cw, ch, bw, bwb, iw: Math.max(2, cw - 2 * bw), ih: Math.max(2, ch - bw - bwb), pad, P, UW: gw + 2 * P, UH: gh + 2 * P, gw, gh, cards, gx: cd.x, gy: cd.y };
}
const CARDIMG = new Map();
function cardImg(part, cd, n, vert, a0) {           // the frame / inner mask / shadow pictures, made by the server (= the export's files)
  const spec = JSON.stringify({ shape: cd.shape, aspect: cd.aspect, size: cd.size, rad: cd.rad, bw: cd.bw, bcol: cd.bcol, so: cd.so, sb: cd.sb, sd: cd.sd, sc: cd.sc, gap: cd.gap });
  const url = `/api/card/${part}?spec=${encodeURIComponent(spec)}&n=${n}&v=${vert ? 1 : 0}&a=${a0.toFixed(6)}&ow=${OW}&oh=${OH}`;
  let im = CARDIMG.get(url); if (!im) { im = new Image(); im.src = url; CARDIMG.set(url, im); if (CARDIMG.size > 60) CARDIMG.delete(CARDIMG.keys().next().value); }
  return im.complete && im.naturalWidth ? im : null;
}
const cardCv = k => { const c = cardCv[k] || (cardCv[k] = document.createElement('canvas')); return c; };
function cardSize(c, w, h) { if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } const g = c.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; g.filter = 'none'; g.clearRect(0, 0, w, h); return g; }
function cardBox(rec) { const cd = cardOf(rec); if (!cd) return null; const { vert, rects } = cardRects(rec), Lc = cardLayout(cd, rects.length, vert, rects[0][2] / rects[0][3]);
  return { x0: cd.x - Lc.gw / 2, y0: cd.y - Lc.gh / 2, x1: cd.x + Lc.gw / 2, y1: cd.y + Lc.gh / 2, L: Lc, cd, rects, vert }; }
/* draws the carded cut centred on (0,0) of sctx: pic = the cut's finished picture (W x H canvas); M = its Animation (or null) */
/* ---- 3D Layers: the cards as flat layers in 3D space, seen through a camera (perspective like the 3D transitions: TR3_PERSP).
   Everything is computed here, frame by frame; the export gets the very same corners (plan: card.q3) and draws them with FFmpeg's perspective. */
const C3D_PAD = 4;
const c3dOn = cd => !!cd && (cd.arr !== 'row' || Math.abs(cd.ry) > 0.01 || Math.abs(cd.rx) > 0.01 || cd.cam !== 'still' || cd.arrive !== 'together');
function homog(q) {                                   // unit square -> quad q = [[x0,y0] tl, [x1,y1] tr, [x2,y2] br, [x3,y3] bl]
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = q, dx1 = x1 - x2, dx2 = x3 - x2, dy1 = y1 - y2, dy2 = y3 - y2, sx = x0 - x1 + x2 - x3, sy = y0 - y1 + y2 - y3;
  let g = 0, h = 0; const den = dx1 * dy2 - dx2 * dy1;
  if (Math.abs(den) > 1e-9) { g = (sx * dy2 - dx2 * sy) / den; h = (dx1 * sy - sx * dy1) / den; }
  const a = x1 - x0 + g * x1, b = x3 - x0 + h * x3, d = y1 - y0 + g * y1, e = y3 - y0 + h * y3;
  const F = (u, v) => { const w = g * u + h * v + 1; return [(a * u + b * v + x0) / w, (d * u + e * v + y0) / w]; }; F.g = g; F.h = h; return F;
}
/* a picture drawn into a quad in true perspective with WebGL (no seams); null when WebGL is not there */
const GLQ = {};
function glQuad(src, q, W, H) {
  const G = GLQ;
  if (!G.cv) { G.cv = document.createElement('canvas'); const gl = G.gl = G.cv.getContext('webgl', { premultipliedAlpha: true, preserveDrawingBuffer: true, antialias: true });
    if (!gl) { G.fail = true; return null; }
    const sh = (t, src_) => { const o = gl.createShader(t); gl.shaderSource(o, src_); gl.compileShader(o); return o; }, pr = gl.createProgram();
    gl.attachShader(pr, sh(gl.VERTEX_SHADER, 'attribute vec2 p;attribute vec3 t;varying vec3 v;void main(){v=t;gl_Position=vec4(p,0.,1.);}'));
    gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, 'precision highp float;varying vec3 v;uniform sampler2D s;void main(){gl_FragColor=texture2D(s,v.xy/v.z);}'));
    gl.linkProgram(pr); gl.useProgram(pr); G.pr = pr; G.buf = gl.createBuffer(); G.tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, G.tex); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); }
  if (G.fail) return null;
  const gl = G.gl; if (G.cv.width !== W || G.cv.height !== H) { G.cv.width = W; G.cv.height = H; } gl.viewport(0, 0, W, H);
  gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
  gl.bindTexture(gl.TEXTURE_2D, G.tex); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
  const F = homog(q), uv = [[0, 0], [1, 0], [1, 1], [0, 1]], d = [];
  uv.forEach(([u, v], i) => { const w = F.g * u + F.h * v + 1, [x, y] = q[i]; d.push(x / W * 2 - 1, 1 - y / H * 2, u / w, v / w, 1 / w); });
  gl.bindBuffer(gl.ARRAY_BUFFER, G.buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(d), gl.STREAM_DRAW);
  const lp = gl.getAttribLocation(G.pr, 'p'), lt = gl.getAttribLocation(G.pr, 't');
  gl.enableVertexAttribArray(lp); gl.vertexAttribPointer(lp, 2, gl.FLOAT, false, 20, 0); gl.enableVertexAttribArray(lt); gl.vertexAttribPointer(lt, 3, gl.FLOAT, false, 20, 8);
  gl.drawArrays(gl.TRIANGLE_FAN, 0, 4); return G.cv;
}
function drawQuadGL(x, src, q, n) { const c = glQuad(src, q, x.canvas.width, x.canvas.height); if (!c) { drawQuad(x, src, q, n); return; }
  x.save(); x.setTransform(1, 0, 0, 1, 0, 0); x.drawImage(c, 0, 0); x.restore(); }
function drawQuad(x, src, q, N) {                     // a picture into a quad in perspective: a grid of small triangles, each drawn with its own affine map
  const sw = src.width, sh = src.height, F = homog(q); N = N || 12; const P = [];
  for (let j = 0; j <= N; j++) { const row = []; for (let i = 0; i <= N; i++) row.push(F(i / N, j / N)); P.push(row); }
  const tri = (p0, p1, p2, s0, s1, s2) => {           // source triangle s -> destination p
    const [u0, v0] = s0, [u1, v1] = s1, [u2, v2] = s2, det = (u1 - u0) * (v2 - v0) - (u2 - u0) * (v1 - v0); if (Math.abs(det) < 1e-9) return;
    const a = ((p1[0] - p0[0]) * (v2 - v0) - (p2[0] - p0[0]) * (v1 - v0)) / det, b = ((p2[0] - p0[0]) * (u1 - u0) - (p1[0] - p0[0]) * (u2 - u0)) / det;
    const c = ((p1[1] - p0[1]) * (v2 - v0) - (p2[1] - p0[1]) * (v1 - v0)) / det, d = ((p2[1] - p0[1]) * (u1 - u0) - (p1[1] - p0[1]) * (u2 - u0)) / det;
    const cx = (p0[0] + p1[0] + p2[0]) / 3, cy = (p0[1] + p1[1] + p2[1]) / 3, gr = (p) => [p[0] + Math.sign(p[0] - cx) * 0.45, p[1] + Math.sign(p[1] - cy) * 0.45];      // (a hair bigger: no gaps between neighbours)
    x.save(); x.beginPath(); const g0 = gr(p0), g1 = gr(p1), g2 = gr(p2); x.moveTo(g0[0], g0[1]); x.lineTo(g1[0], g1[1]); x.lineTo(g2[0], g2[1]); x.closePath(); x.clip();
    x.transform(a, c, b, d, p0[0] - a * u0 - b * v0, p0[1] - c * u0 - d * v0); x.drawImage(src, 0, 0); x.restore(); };
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const s00 = [i / N * sw, j / N * sh], s10 = [(i + 1) / N * sw, j / N * sh], s11 = [(i + 1) / N * sw, (j + 1) / N * sh], s01 = [i / N * sw, (j + 1) / N * sh];
    tri(P[j][i], P[j][i + 1], P[j + 1][i + 1], s00, s10, s11); tri(P[j][i], P[j + 1][i + 1], P[j + 1][i], s00, s11, s01); }
}
const C3DS = new WeakMap();
function c3dSeries(rec, s, M) {                        // -> { n, N, cards: [{ q: frames -> [8 numbers] (the card), qp: (padded, for FFmpeg), sq / sqp: its shadow, a: first frame }], order }
  const B = cardBox(rec), cd = B.cd, Lc = B.L, n = B.rects.length, N = Math.max(1, Math.round(s.L)), D = TR3_PERSP * OW;
  const sig = JSON.stringify([cd, Lc.cw, Lc.ch, n, N, OW, OH, (S.an && S.an.bpm) || 120, M ? [M.dx, M.dy, M.sc, M.rot, M.sx, M.sy] : 0]), hit = C3DS.get(rec);
  if (hit && hit.sig === sig) return hit.v;
  const R = Math.PI / 180, beatF = FPS * 60 / ((S.an && S.an.bpm) || 120), E = q => { q = clamp(q, 0, 1); return 1 - Math.pow(1 - q, 3); }, EIO = q => { q = clamp(q, 0, 1); return q < 0.5 ? 4 * q * q * q : 1 - 4 * Math.pow(1 - q, 3); };
  const mid = (n - 1) / 2, cw = Lc.cw, ch = Lc.ch, G = n > 1 ? pyRound(OW * cd.gap / 100) : 0;
  const base = Lc.cards.map(([lx, ly], j) => { const o = { x: lx + cw / 2 - Lc.UW / 2, y: ly + ch / 2 - Lc.UH / 2, z: 0, ry: 0, rz: 0 }, d = j - mid;
    if (cd.arr === 'fan') { o.rz = d * 12; o.x *= 0.78; o.y += Math.abs(d) * ch * 0.07; o.z = -Math.abs(d) * 2; }
    else if (cd.arr === 'stack') { o.x = d * cw * 0.14; o.y = [0, -0.04, 0.035][j % 3] * ch; o.rz = [-7, 6, -3][j % 3]; o.z = -j * 30; }
    else if (cd.arr === 'carousel') { const th = d * 0.62, Rr = (cw + G) * 1.65; o.x = Rr * Math.sin(th); o.z = Rr * (1 - Math.cos(th)); o.ry = th / R * 0.85; }
    return o; });
  const arr = base.map((o, j) => cd.arrive === 'together' ? 0 : Math.min(N - 1, Math.round(j * beatF)));
  const cards = base.map(() => ({ q: [], qp: [], sq: [], sqp: [], a: 0 })), sdx = cd.sd * Math.cos(cd.sa * R), sdy = cd.sd * Math.sin(cd.sa * R);
  const proj = (X, Y, Z) => { const f = D / (D + Z); return [OW / 2 + X * f, OH / 2 + Y * f]; };
  for (let k = 0; k < N; k++) {
    const q = N > 1 ? k / (N - 1) : 0;
    let yaw = 0, pan = 0, dolly = 0;
    if (cd.cam === 'drift') { yaw = 7 * Math.sin(2 * Math.PI * k / Math.max(30, N)); dolly = -0.05 * D * q; }
    else if (cd.cam === 'swing') yaw = 20 - 40 * EIO(q);
    else if (cd.cam === 'push') dolly = -0.22 * D * EIO(q);
    else if (cd.cam === 'each' && n > 1) { const seg = N / n, j = Math.min(n - 1, Math.floor(k / seg)), u = (k - j * seg) / seg, from = j === 0 ? base[0] : base[j - 1], to = base[j];
      const w = j === 0 ? 1 : EIO(Math.min(1, u / 0.35)); pan = from.x + (to.x - from.x) * w; yaw = -(from.ry + (to.ry - from.ry) * w) * 0.9; dolly = -0.12 * D; }
    const dx = M ? M.dx[k] : 0, dy = M ? M.dy[k] : 0, msc = M ? M.sc[k] : 1, msx = M ? M.sx[k] : 1, msy = M ? M.sy[k] : 1, roll = cd.tilt + (M ? M.rot[k] : 0);
    const gxw = cd.x - OW / 2 + dx, gyw = cd.y - OH / 2 + dy;
    base.forEach((o, j) => { const C = cards[j]; C.a = arr[j];
      let sc = msc, ex = 0, ez = 0, erz = 0, ery = 0;
      if (cd.arrive !== 'together') { const u = (k - arr[j]) / 8, e = E(u);
        if (cd.arrive === 'beat') { sc *= 1 + 0.7 * (1 - e); ez = -0.18 * D * (1 - e); erz = (1 - e) * (j % 2 ? 14 : -14); }
        else { ery = 90 * (1 - e); } }
      const pt = (lx, ly) => {
        let x = lx * sc * msx, y = ly * sc * msy, z = 0, c, sn;
        c = Math.cos((o.rz + erz) * R); sn = Math.sin((o.rz + erz) * R); [x, y] = [x * c - y * sn, x * sn + y * c];
        c = Math.cos((o.ry + ery) * R); sn = Math.sin((o.ry + ery) * R); [x, z] = [x * c + z * sn, -x * sn + z * c];
        x += o.x * msc; y += o.y * msc; z += o.z + ez;
        c = Math.cos(cd.rx * R); sn = Math.sin(cd.rx * R); [y, z] = [y * c - z * sn, y * sn + z * c];
        c = Math.cos(cd.ry * R); sn = Math.sin(cd.ry * R); [x, z] = [x * c + z * sn, -x * sn + z * c];
        c = Math.cos(roll * R); sn = Math.sin(roll * R); [x, y] = [x * c - y * sn, x * sn + y * c];
        x += gxw - pan; y += gyw;
        c = Math.cos(yaw * R); sn = Math.sin(yaw * R); [x, z] = [x * c + z * sn, -x * sn + z * c];
        z += dolly; return proj(x, y, Math.max(-D * 0.9, z)); };
      const quad = (hw, hh, ox, oy) => [pt(-hw + ox, -hh + oy), pt(hw + ox, -hh + oy), pt(hw + ox, hh + oy), pt(-hw + ox, hh + oy)].flat();
      C.q.push(quad(cw / 2, ch / 2, 0, 0)); C.qp.push(quad(cw / 2 + C3D_PAD, ch / 2 + C3D_PAD, 0, 0));
      const pw = cw / 2 + Lc.pad, ph = ch / 2 + Lc.pad; C.sq.push(quad(pw, ph, sdx, sdy)); C.sqp.push(quad(pw + C3D_PAD, ph + C3D_PAD, sdx, sdy)); });
  }
  const order = base.map((o, j) => j).sort((a, b) => (base[b].z - base[a].z) || (a - b));       // far first
  const v = { n, N, cards, order }; C3DS.set(rec, { sig, v }); return v;
}
function cardFace(B, pic, j, kk) {                     // one card (frame + its picture) at preview size
  const cd = B.cd, Lc = B.L, n = B.rects.length, a0 = B.rects[0][2] / B.rects[0][3], fr = cardImg('f', cd, n, B.vert, a0), mk = cardImg('m', cd, n, B.vert, a0);
  const W2 = Math.max(2, Math.round(Lc.cw * kk)), H2 = Math.max(2, Math.round(Lc.ch * kk)), g = cardSize(cardCv('face' + j), W2, H2);
  if (fr) g.drawImage(fr, 0, 0, W2, H2); else { g.fillStyle = cd.bcol; g.fillRect(0, 0, W2, H2); }
  const [rx, ry, rw, rh] = B.rects[j], sc = Math.max(Lc.iw / rw, Lc.ih / rh), cw0 = Lc.iw / sc, ch0 = Lc.ih / sc;
  const cw = Math.max(2, Math.round(Lc.iw * kk)), chh = Math.max(2, Math.round(Lc.ih * kk)), gi = cardSize(cardCv('in'), cw, chh);
  gi.drawImage(pic, (rx + (rw - cw0) / 2) * kk, (ry + (rh - ch0) / 2) * kk, cw0 * kk, ch0 * kk, 0, 0, cw, chh);
  if (mk) { gi.globalCompositeOperation = 'destination-in'; gi.drawImage(mk, 0, 0, cw, chh); }
  g.drawImage(gi.canvas, Lc.bw * kk, Lc.bw * kk, Lc.iw * kk, Lc.ih * kk); return g.canvas;
}
function cardDraw(rec, pic, M, k) {
  const B = cardBox(rec), cd = B.cd, Lc = B.L, kk = W / OW;
  if (cd.bg === 'blur' || cd.bg === 'dim') {
    if (cd.bg === 'blur') { const sw = Math.max(2, Math.floor(Math.floor(OW / 8) * 2 / 2)), sh = Math.max(2, Math.floor(Math.floor(OH / 8) * 2 / 2)), a = cardCv('bs1'), b = cardCv('bs2');
      cardSize(a, sw, sh).drawImage(pic, 0, 0, sw, sh); const gb = cardSize(b, sw, sh); gb.filter = 'blur(3px)'; gb.drawImage(a, 0, 0); gb.filter = 'none';
      sctx.imageSmoothingEnabled = true; sctx.drawImage(b, -W / 2, -H / 2, W, H); }
    else sctx.drawImage(pic, -W / 2, -H / 2, W, H);
    sctx.fillStyle = `rgba(0,0,0,${cd.bg === 'blur' ? 0.45 : 0.65})`; sctx.fillRect(-W / 2, -H / 2, W, H);
  } else { sctx.fillStyle = cd.bg === 'black' ? '#000' : cd.bgcol; sctx.fillRect(-W / 2, -H / 2, W, H); }
  if (cd.free) return;
  const opk = M ? M.op[k] : 1; if (opk <= 0.001) return;
  if (opk < 0.999) {                                   // fading: the cards are built whole, then faded as one (= the render), so the border never shows through the picture
    const off = cardCv('fade'); if (off.width !== sctx.canvas.width || off.height !== sctx.canvas.height) { off.width = sctx.canvas.width; off.height = sctx.canvas.height; }
    const g = off.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; g.clearRect(0, 0, off.width, off.height); g.setTransform(sctx.getTransform());
    const keep = sctx; sctx = g; try { cardGroup(rec, pic, M, k, B, 1); } finally { sctx = keep; }
    sctx.save(); sctx.setTransform(1, 0, 0, 1, 0, 0); sctx.globalAlpha *= opk; sctx.drawImage(off, 0, 0); sctx.restore(); return; }
  cardGroup(rec, pic, M, k, B, 1);
}
function cardGroup(rec, pic, M, k, B, _o) {
  const cd = B.cd, Lc = B.L, kk = W / OW;
  if (c3dOn(cd)) {                                     // 3D Layers
    const s = cardRec3d.s, V = c3dSeries(rec, s, M), kq = clamp(k, 0, V.N - 1), n3 = B.rects.length, a3 = B.rects[0][2] / B.rects[0][3], sh3 = cd.so > 0 ? cardImg('s', cd, n3, B.vert, a3) : null;
    sctx.save(); sctx.translate(-W / 2, -H / 2);
    const sc = (arr) => [[arr[0] * kk, arr[1] * kk], [arr[2] * kk, arr[3] * kk], [arr[4] * kk, arr[5] * kk], [arr[6] * kk, arr[7] * kk]];
    for (const j of V.order) { const C = V.cards[j]; if (kq < C.a) continue;
      const T0 = sctx.getTransform(), off = q4 => q4.map(([px, py]) => [T0.a * px + T0.c * py + T0.e, T0.b * px + T0.d * py + T0.f]);     // (to canvas pixels)
      if (sh3) drawQuadGL(sctx, sh3, off(sc(C.sq[kq])), 6);
      drawQuadGL(sctx, cardFace(B, pic, j, kk), off(sc(C.q[kq])), 12); }
    sctx.restore(); return; }
  const n = B.rects.length, a0 = B.rects[0][2] / B.rects[0][3], fr = cardImg('f', cd, n, B.vert, a0), mk = cardImg('m', cd, n, B.vert, a0), sh = cd.so > 0 ? cardImg('s', cd, n, B.vert, a0) : null;
  sctx.save();
  sctx.translate((cd.x - OW / 2 + (M ? M.dx[k] : 0)) * kk, (cd.y - OH / 2 + (M ? M.dy[k] : 0)) * kk);
  const rot = (M ? M.rot[k] : 0) + cd.tilt; if (rot) sctx.rotate(rot * Math.PI / 180); if (M) { const zx = M.sc[k] * M.sx[k], zy = M.sc[k] * M.sy[k]; if (zx !== 1 || zy !== 1) sctx.scale(zx, zy); }
  sctx.translate(-Lc.UW / 2 * kk, -Lc.UH / 2 * kk);
  const sdx = cd.sd * Math.cos(cd.sa * Math.PI / 180), sdy = cd.sd * Math.sin(cd.sa * Math.PI / 180);
  if (sh) for (const [lx, ly] of Lc.cards) sctx.drawImage(sh, pyRound(lx + sdx - Lc.pad) * kk, pyRound(ly + sdy - Lc.pad) * kk, (Lc.cw + 2 * Lc.pad) * kk, (Lc.ch + 2 * Lc.pad) * kk);
  Lc.cards.forEach(([lx, ly], j) => {
    if (fr) sctx.drawImage(fr, lx * kk, ly * kk, Lc.cw * kk, Lc.ch * kk); else { sctx.fillStyle = cd.bcol; sctx.fillRect(lx * kk, ly * kk, Lc.cw * kk, Lc.ch * kk); }
    const [rx, ry, rw, rh] = B.rects[j], sc = Math.max(Lc.iw / rw, Lc.ih / rh), cw0 = Lc.iw / sc, ch0 = Lc.ih / sc;
    const cw = Math.max(2, Math.round(Lc.iw * kk)), chh = Math.max(2, Math.round(Lc.ih * kk)), g = cardSize(cardCv('in'), cw, chh);
    g.drawImage(pic, (rx + (rw - cw0) / 2) * kk, (ry + (rh - ch0) / 2) * kk, cw0 * kk, ch0 * kk, 0, 0, cw, chh);
    if (mk) { g.globalCompositeOperation = 'destination-in'; g.drawImage(mk, 0, 0, cw, chh); }
    sctx.drawImage(g.canvas, (lx + Lc.bw) * kk, (ly + Lc.bw) * kk, Lc.iw * kk, Lc.ih * kk); });
  sctx.restore();
}
const CARD_PRESETS = [
  ['photo', 'Photo card', { shape: 'rect', rad: 3, bw: 3.5, bcol: '#ffffff', so: 60, sb: 40, sd: 0, sc: '#ffffff', bg: 'black', size: 55 }, 'border:3px solid #fff;box-shadow:0 0 10px #fff8'],
  ['polaroid', 'Polaroid', { shape: 'polaroid', rad: 1, bw: 4, bcol: '#f4f1ea', so: 55, sb: 30, sd: 18, sa: 90, sc: '#000000', bg: 'blur', size: 45, tilt: -4 }, 'border:3px solid #f4f1ea;border-bottom-width:9px;transform:rotate(-4deg)'],
  ['soft', 'Rounded shadow', { shape: 'rect', rad: 8, bw: 0, so: 65, sb: 50, sd: 24, sa: 90, sc: '#000000', bg: 'blur', size: 70 }, 'border-radius:8px;box-shadow:0 6px 10px #000a'],
  ['dark', 'Black border', { shape: 'rect', rad: 0, bw: 3, bcol: '#000000', so: 75, sb: 36, sd: 20, sa: 110, sc: '#000000', bg: 'dim', size: 55 }, 'border:3px solid #000;box-shadow:2px 5px 8px #000c'],
  ['film', 'Thin frame', { shape: 'rect', rad: 0, bw: 1, bcol: '#ffffff', so: 0, bg: 'black', size: 80 }, 'border:1px solid #fff'],
  ['circle', 'Circle', { shape: 'circle', bw: 3, bcol: '#ffffff', so: 55, sb: 40, sd: 0, sc: '#ffffff', bg: 'blur', size: 38 }, 'border-radius:50%;width:30px;border:2px solid #fff'],
  ['heart', 'Heart', { shape: 'heart', bw: 4, bcol: '#ff7ab8', so: 70, sb: 50, sd: 0, sc: '#ff4090', bg: 'color', bgcol: '#ffd6ea', size: 40 }, 'clip-path:path(\'M15 28 C 3 18 0 12 3 6 C 6 0 13 1 15 7 C 17 1 24 0 27 6 C 30 12 27 18 15 28 Z\');width:30px'],
  ['clean', 'Clean', { shape: 'rect', rad: 0, bw: 0, so: 0, bg: 'blur', size: 70 }, '']];
$('#card-pre').innerHTML = CARD_PRESETS.map(([k, n, , css]) => `<button data-p="${k}" title="${n}"><i style="${css}"></i>${n}</button>`).join('');
const cardRec = () => { const s = selSec(), rec = s && recOf(s); return rec || null; };
function paintCard(rec) {
  const box = $('#card-box'), cd = cardOf(rec), on = !!cd;
  $('#card-on').checked = on || cardFree(rec); box.querySelector('.cardbox').classList.toggle('off', !on && !cardFree(rec)); box.querySelector('.cardbox').classList.toggle('free', cardFree(rec));
  if (cardFree(rec)) { paintFree(rec); return; } $('#card-tag').classList.toggle('hidden', !on);
  if (!on) return;
  const U = { ry: '\u00b0', rx: '\u00b0', size: '%', tilt: '\u00b0', rad: '%', gap: '%', bw: '%', so: '%', sb: ' px', sd: ' px', sa: '\u00b0' };
  box.querySelectorAll('[data-cd]').forEach(el => { const k = el.dataset.cd; if (document.activeElement !== el) el.value = cd[k]; const v = box.querySelector(`[data-cv="${k}"]`); if (v) v.textContent = cd[k] + (U[k] || ''); });
  for (const [id, k] of [['#card-shape', 'shape'], ['#card-aspect', 'aspect'], ['#card-bg', 'bg'], ['#card-arr', 'arr']]) $(id).querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === cd[k]));
  $('#card-cam').value = cd.cam; $('#card-arrive').value = cd.arrive; $('#card-3dtag').classList.toggle('hidden', !c3dOn(cd));
  $('#card-radrow').classList.toggle('hidden', !(cd.shape === 'rect' || cd.shape === 'polaroid'));
  $('#card-gaprow').classList.toggle('hidden', !isTri(rec));
  const nc = !isTri(rec) ? 1 : rec.layout === 'tri' ? 3 : 2; $('#card-n').querySelectorAll('button').forEach(b => b.classList.toggle('on', +b.dataset.v === nc)); $('#card-nnote').classList.toggle('hidden', nc < 2); $('#card-bgcolrow').classList.toggle('hidden', cd.bg !== 'color');
}
let cardPushed = false;
function cardSet(patch, live) { const rec = cardRec(); if (!rec) return; if (!live || !cardPushed) { pushUndo(); cardPushed = !!live; }
  rec.card = Object.assign(CARD0(), rec.card || {}, patch); paintCard(rec); paintCutRow(selSec()); if (!S.playing) peekCut(selSec()); autosaveSoon(); }
$('#card-on').addEventListener('change', e => { const rec = cardRec(); if (!rec) { e.target.checked = false; return; } pushUndo();
  if (e.target.checked) { rec.card = Object.assign(CARD0(), rec.card || {}, { on: true }); if (!rec.cardSeen) { Object.assign(rec.card, CARD_PRESETS[0][2]); rec.cardSeen = true; } } else if (rec.card) rec.card.on = false;
  paintCard(rec); paintCutRow(selSec()); if (!S.playing) peekCut(selSec()); autosaveSoon(); });
$('#card-off2').onclick = () => { const rec = cardRec(); if (rec && rec.card) { pushUndo(); rec.card.on = false; paintCard(rec); paintCutRow(selSec()); if (!S.playing) peekCut(selSec()); autosaveSoon(); } };
$('#card-pre').onclick = e => { const b = e.target.closest('[data-p]'); if (!b) return; const P = CARD_PRESETS.find(p => p[0] === b.dataset.p); const keep = cardOf(cardRec()) || CARD0();
  cardSet(Object.assign(CARD0(), { x: keep.x, y: keep.y, aspect: keep.aspect, gap: keep.gap }, P[2], { on: true })); };
$('#card-cam').onchange = e => cardSet({ cam: e.target.value }); $('#card-arrive').onchange = e => cardSet({ arrive: e.target.value });
for (const [id, k] of [['#card-shape', 'shape'], ['#card-aspect', 'aspect'], ['#card-bg', 'bg'], ['#card-arr', 'arr']]) $(id).onclick = e => { const b = e.target.closest('button'); if (b) cardSet({ [k]: b.dataset.v }); };
$('#card-box').addEventListener('input', e => { const el = e.target.closest('[data-cd]'); if (!el) return; const k = el.dataset.cd; cardSet({ [k]: el.type === 'color' ? el.value : +el.value }, true); });
$('#card-box').addEventListener('change', e => { if (e.target.closest('[data-cd]')) cardPushed = false; });
$('#card-n').onclick = e => { const b = e.target.closest('button'); if (!b) return; const rec = cardRec(); if (!rec) return;
  if (b.dataset.v === 'free') { if (!cardFree(rec)) { pushUndo(); cardsToFree(rec); refreshClipUI(); peekCut(selSec()); autosaveSoon(); } return; }
  if (cardFree(rec)) { pushUndo(); freeToCards(rec, +b.dataset.v); }
  const want = { 1: 'single', 2: OH > OW ? 'split' : 'duo', 3: 'tri' }[b.dataset.v], cur = isTri(rec) ? rec.layout : 'single'; if (want === cur) { refreshClipUI(); if (!S.playing) peekCut(selSec()); return; }
  pushUndo(); const lb = $('#layout').querySelector(`[data-l="${want}"]`); if (lb) lb.click();
  const r2 = recOf(selSec()); if (r2 && r2.card) { if (want !== 'single') { if (r2.card.size < 75) r2.card.size = 86; if (r2.card.aspect === 'pic') r2.card.aspect = 'portrait'; } else if (r2.card.size > 75) r2.card.size = 60; }
  paintCard(r2); if (!S.playing) peekCut(selSec()); };
$('#card-centre').onclick = () => cardSet({ x: OW / 2, y: OH / 2 });
$('#card-all').onclick = () => { const rec = cardRec(), cd = cardOf(rec); if (!cd) return; pushUndo(); let n = 0;
  for (const s of S.sections) { let r = recOf(s); if (!r) continue; r.card = { ...cd }; n++; }
  S.sections.forEach(s => paintCutRow(s)); toast(`The card is on all ${n} cuts. Change any cut on its own afterwards.`, 'ok'); autosaveSoon(); };
