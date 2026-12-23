/* ---------------- Overlays (per cut): pictures / GIFs / videos on top of the cut, inside its pulse + transitions */
const ovEls = new Map();
const ovAt = v => Math.max(0, Math.round((+v.at || 0) * FPS)), ovStay = v => Math.max(0, Math.round((+v.stay || 0) * FPS));      // when a layer comes in / how long it stays (0 = to the end), in frames
/* its window on a cut N frames long that starts t0 frames into the layer's life -> [first, after last], or null when it is not on this cut at all */
function ovWin(v, t0, N) { const a = Math.max(0, ovAt(v) - t0), st = ovStay(v), b = st ? Math.min(N, ovAt(v) + st - t0) : N; return b <= 0 || a >= N || b <= a ? null : [a, b]; }
/* the browser only allows so many open videos: layers of cuts far away let go of theirs */
function ovPrune() { const now = performance.now(); if (ovEls.size <= OV_MAX * 2) return;
  [...ovEls.entries()].sort((a, b) => (a[1].used || 0) - (b[1].used || 0)).slice(0, ovEls.size - OV_MAX * 2).forEach(([k, r]) => { if (now - (r.used || now) < 4000) return; r.el.pause(); r.el.removeAttribute('src'); r.el.load(); ovEls.delete(k); }); }
/* the next cut's layers are opened a moment early, so a card never comes in late or black */
function ovWarm(t) {
  const i = S.sections.findIndex(s => s.start > t && s.start - t < 1.5); if (i < 0) return; const s = S.sections[i], rec = recOf(s); if (!rec || !rec.ovs) return;
  rec.ovs.forEach((v, j) => { const e = S.binById[v.lid], key = s.key + ':' + j; if (!ready(e) || e.kind === 'photo') return; const r0 = ovEls.get(key); if (r0 && r0.lid === v.lid) return;
    const el = document.createElement('video'); el.muted = true; el.loop = true; el.playsInline = true; el.preload = 'auto'; el.src = e.url || '/media/clip/' + e.id; if (+v.ss) el.currentTime = +v.ss; ovEls.set(key, { el, lid: v.lid, used: performance.now() }); });
}
setInterval(() => { try { if (S.sections && S.sections.length) { if (S.playing) ovWarm(S.t); ovPrune(); } } catch (e) {} }, 400);
function ovSrc(s, j, v, g) {
  const e = S.binById[v.lid]; if (!ready(e)) return null;
  if (e.kind === 'photo') return e.full && e.full.complete && e.full.naturalWidth ? e.full : null;
  const key = v._key || (s.key + ':' + j); let r = ovEls.get(key);
  if (!r || r.lid !== v.lid) {
    if (r) { r.el.pause(); r.el.removeAttribute('src'); }
    const el = document.createElement('video'); el.muted = true; el.loop = true; el.playsInline = true; el.preload = 'auto'; el.src = e.url || '/media/clip/' + e.id;
    r = { el, lid: v.lid }; ovEls.set(key, r);
  }
  const el = r.el, dur = el.duration || e.dur || 1, sp = clamp(+v.sp || 1, 0.1, 8), want = (((g - s.clipF0 + (v._t0 || 0) - ovAt(v)) / FPS * sp + (+v.ss || 0)) % dur + dur) % dur;     // (clip frame 0 = the render's overlay frame 0; it starts when the layer arrives)
  if (el.playbackRate !== sp) el.playbackRate = sp;
  { const snd = v.vol > 0 && S.playing; el.muted = !snd; if (snd) el.volume = clamp(v.vol / 100 * (gaClipsLv() / 100), 0, 1); if (!gaClipsLv()) el.muted = true; }
  if (S.playing) { if (el.paused) { el.currentTime = want; el.play().catch(() => {}); } else if (Math.abs(el.currentTime - want) > 0.3 && Math.abs(el.currentTime - want) < dur - 0.3) el.currentTime = want; }
  else { if (!el.paused) el.pause(); if (!el.seeking && Math.abs(el.currentTime - want) > 0.02) el.currentTime = want; }
  r.used = performance.now();
  return el.readyState >= 2 ? el : null;
}
const OV_MAX = 10;               // layers / free cards one cut can hold
const ovWH = e => [e.w || e.width || (e.full && e.full.naturalWidth) || 16, e.h || e.height || (e.full && e.full.naturalHeight) || 9];
const OVCARD0 = () => ({ on: true, shape: 'rect', aspect: 'pic', rad: 4, bw: 3, bcol: '#ffffff', so: 55, sb: 30, sd: 18, sa: 90, sc: '#000000', pz: 100, px: 0, py: 0 });
const ovCard = v => v && v.card && v.card.on ? Object.assign(CARD0(), OVCARD0(), v.card, { size: v.scale, gap: 0, tilt: 0 }) : null;
const ovCardLay = (v, e, cd) => { const [mw, mh] = ovWH(e); return cardLayout(cd, 1, false, mw / mh); };
function ovTurned(w, h, tilt) { if (Math.abs(tilt || 0) < 0.01) return [w, h]; const a = tilt * Math.PI / 180, c = Math.abs(Math.cos(a)), n = Math.abs(Math.sin(a)); return [Math.ceil((w * c + h * n) / 2 + 1) * 2, Math.ceil((w * n + h * c) / 2 + 1) * 2]; }
/* the layer as it is laid on the cut: with its card round it and turned -> { img, w, h } in output px (null: nothing to add) */
function ovDress(v, e, img, k) {
  const cd = ovCard(v), tl = +v.tilt || 0; if (!cd && Math.abs(tl) < 0.01) return null;
  const b = ovBox(v, e), Lc = cd ? ovCardLay(v, e, cd) : null, UW = Lc ? Lc.UW : b.w, UH = Lc ? Lc.UH : b.h, [w, h] = ovTurned(UW, UH, tl);
  const g = cardSize(cardCv('ovd'), Math.max(2, Math.round(w * k)), Math.max(2, Math.round(h * k))); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  g.translate(w * k / 2, h * k / 2); if (tl) g.rotate(tl * Math.PI / 180); g.translate(-UW * k / 2, -UH * k / 2);
  if (!cd) g.drawImage(img, 0, 0, UW * k, UH * k);
  else { const [lx, ly] = Lc.cards[0], [mw, mh] = ovWH(e), a0 = mw / mh, R = Math.PI / 180, fr = cardImg('f', cd, 1, false, a0), mk = cardImg('m', cd, 1, false, a0), sh = cd.so > 0 ? cardImg('s', cd, 1, false, a0) : null;
    if (sh) g.drawImage(sh, pyRound(lx + cd.sd * Math.cos(cd.sa * R) - Lc.pad) * k, pyRound(ly + cd.sd * Math.sin(cd.sa * R) - Lc.pad) * k, (Lc.cw + 2 * Lc.pad) * k, (Lc.ch + 2 * Lc.pad) * k);
    if (fr) g.drawImage(fr, lx * k, ly * k, Lc.cw * k, Lc.ch * k); else { g.fillStyle = cd.bcol; g.fillRect(lx * k, ly * k, Lc.cw * k, Lc.ch * k); }
    const f = Math.max(Lc.iw / mw, Lc.ih / mh) * cd.pz / 100, pw = Math.max(Lc.iw, mw * f), ph = Math.max(Lc.ih, mh * f), cw = Math.max(2, Math.round(Lc.iw * k)), ch = Math.max(2, Math.round(Lc.ih * k)), gi = cardSize(cardCv('in'), cw, ch);
    gi.drawImage(img, -(pw - Lc.iw) * (0.5 + cd.px / 200) * cw / Lc.iw, -(ph - Lc.ih) * (0.5 + cd.py / 200) * ch / Lc.ih, pw * cw / Lc.iw, ph * ch / Lc.ih);
    if (mk) { gi.globalCompositeOperation = 'destination-in'; gi.drawImage(mk, 0, 0, cw, ch); }
    g.drawImage(gi.canvas, (lx + Lc.bw) * k, (ly + Lc.bw) * k, Lc.iw * k, Lc.ih * k); }
  return { img: g.canvas, w, h };
}
function ovBox(v, e) {          // overlay box in OUTPUT px (same rounding as the render)
  { const cd = ovCard(v); if (cd) { const Lc = ovCardLay(v, e, cd); return { x: pyRound(v.x - Lc.cw / 2), y: pyRound(v.y - Lc.ch / 2), w: Lc.cw, h: Lc.ch }; } }
  const [mw, mh] = ovWH(e);
  const ow = Math.max(2, Math.round(OW * v.scale / 100 / 2) * 2), oh = Math.max(2, Math.round(ow * mh / mw / 2) * 2);
  return { x: Math.round(v.x - ow / 2), y: Math.round(v.y - oh / 2), w: ow, h: oh };
}
const OVMOH = {};                                   // (holders for the cached Animation series of carried-on layers)
function drawOverlays(s, g) {
  const rec = recOf(s); if (!rec || !rec.ovs || !rec.ovs.length) return;
  const k = W / OW;
  rec.ovs.forEach((v, j) => {
    const e = S.binById[v.lid], inW = !v._win || (Math.round(g - s.clipF0) >= v._win[0] - 6 && Math.round(g - s.clipF0) < v._win[1]), src = e && inW ? ovSrc(s, j, v, g) : null;
    if (!e && v.ph) {                                  // a template's overlay spot, still empty: "Drop cut-out here"
      const bw = OW * v.scale / 100, bh = bw * (v.ar || 1.3), x0 = (v.x - bw / 2 - OW / 2) * k, y0 = (v.y - bh / 2 - OH / 2) * k;
      sctx.save(); sctx.fillStyle = 'rgba(110,240,208,.16)'; sctx.strokeStyle = '#6ef0d0'; sctx.lineWidth = 2; sctx.setLineDash([8, 6]);
      sctx.beginPath(); sctx.roundRect(x0, y0, bw * k, bh * k, 14); sctx.fill(); sctx.stroke(); sctx.setLineDash([]);
      sctx.fillStyle = '#eafff9'; sctx.font = `650 ${Math.max(11, Math.round(15 * W / 960))}px Segoe UI, system-ui, sans-serif`; sctx.textAlign = 'center'; sctx.textBaseline = 'middle';
      sctx.fillText(v.cut ? T('Drop cut-out here') : T('Drop image here'), x0 + bw * k / 2, y0 + bh * k / 2); sctx.restore(); return; }
    if (!src || !e) return;
    const b = ovBox(v, e), kf0 = Math.round(g - s.clipF0); if (v._win && (kf0 < v._win[0] || kf0 >= v._win[1])) return;
    const fa = v.fade ? clamp((g - s.f0 + 1) / v.fade, 0, 1) : 1;
    let img = src;
    if (v.bgr && v.bgr.on) { const url = bgrUrl(e, v.bgr);          // background removal on the overlay: its matte becomes its alpha
      if (url) { const mv = matteEl(url, 'ov' + j + (S.sections.indexOf(s) % 2 ? 'b' : '')), sw = src.videoWidth || src.naturalWidth || 2, sh = src.videoHeight || src.naturalHeight || 2; syncMatte(mv, src.currentTime || 0, S.playing && e.kind !== 'photo', src.playbackRate);
        if (mv.readyState >= 2) { const w = Math.min(960, sw), h = Math.max(2, Math.round(w * sh / sw)); img = bgrCompose(w, h, (cx, el) => cx.drawImage(el, 0, 0, w, h), src, mv, v.bgr, w / (e.w || sw), null); } } }
    if (v.fx && v.fx.length) img = tlFxSource({ id: 'ov', fx: v.fx, _m: e }, Math.round(g - s.clipF0 + (v._t0 || 0)), img);     // the layer's own effects
    const dr = ovDress(v, e, img, k), ccx = b.x + b.w / 2, ccy = b.y + b.h / 2, dw = dr ? dr.w : b.w, dh = dr ? dr.h : b.h; if (dr) img = dr.img;      // (its card / turn)
    const vmo = ovMoEff(v, s, b), M = vmo ? moSer(v._key ? (OVMOH[v._key + '@' + s.key] = OVMOH[v._key + '@' + s.key] || {}) : v, vmo, Math.max(1, Math.round(s.L)), { x0: b.x, y0: b.y, x1: b.x + b.w, y1: b.y + b.h }) : null;
    if (M) {                                           // Animation: around the layer's centre
      const kq = clamp(Math.round(g - s.clipF0), 0, M.op.length - 1); if (M.op[kq] <= 0.001) return;
      const Kb = moBlurOn(v.mo) && !S.fxLite ? ovMbK(M, dw, dh) : 1;
      if (Kb > 1) {                                    // Motion blur: K placements at sub-frame moments, averaged (= the render)
        const tr = sctx.getTransform(), acc = mbAcc(sctx.canvas.width, sctx.canvas.height);
        for (let q = 0; q < Kb; q++) { const kk = kq + OV_MB_A * (q / (Kb - 1) - 0.5);
          acc.setTransform(tr); acc.globalCompositeOperation = 'lighter'; acc.globalAlpha = v.opacity / 100 * fa * M.op[kq] / Kb;
          acc.translate((b.x + b.w / 2 + moAt(M.dx, kk) - OW / 2) * k, (b.y + b.h / 2 + moAt(M.dy, kk) - OH / 2) * k); const r_ = moAt(M.rot, kk); if (r_) acc.rotate(r_ * Math.PI / 180);
          const sc_ = moAt(M.sc, kk); acc.scale(sc_ * moAt(M.sx, kk), sc_ * moAt(M.sy, kk)); acc.drawImage(img, -dw * k / 2, -dh * k / 2, dw * k, dh * k); }
        sctx.save(); sctx.setTransform(1, 0, 0, 1, 0, 0); sctx.globalAlpha = 1; sctx.drawImage(acc.canvas, 0, 0); sctx.restore(); return; }
      sctx.save(); sctx.globalAlpha *= v.opacity / 100 * fa * M.op[kq];
      sctx.translate((b.x + b.w / 2 + M.dx[kq] - OW / 2) * k, (b.y + b.h / 2 + M.dy[kq] - OH / 2) * k); if (M.rot[kq]) sctx.rotate(M.rot[kq] * Math.PI / 180); sctx.scale(M.sc[kq] * M.sx[kq], M.sc[kq] * M.sy[kq]);
      sctx.drawImage(img, -dw * k / 2, -dh * k / 2, dw * k, dh * k); sctx.restore(); return; }
    sctx.save(); sctx.globalAlpha *= v.opacity / 100 * fa;
    if (v.shadow && !ovCard(v)) { sctx.shadowColor = `rgba(0,0,0,${(v.shadow / 100).toFixed(2)})`; sctx.shadowBlur = 44 * W / 1920; sctx.shadowOffsetX = 26 * W / 1920; sctx.shadowOffsetY = 30 * W / 1920; }
    sctx.drawImage(img, (pyRound(ccx - dw / 2) - OW / 2) * k, (pyRound(ccy - dh / 2) - OH / 2) * k, dw * k, dh * k); sctx.restore();
  });
}
/* boxes + drag / resize in the preview (Clips step, selected cut) */
function ovSelRec() { const s = selSec(); return S.phase === 'clips' && s ? recOf(s) : null; }
function drawOvBoxes() {
  const rec = ovSelRec(); if (!rec || !rec.ovs || !rec.ovs.length) return;
  const s = selSec(); if (!(S.t >= s.start - 0.02 && S.t < s.end + 0.02)) return;
  const k = W / OW; sctx.setTransform(1, 0, 0, 1, 0, 0);
  rec.ovs.forEach((v, j) => {
    const e = S.binById[v.lid]; if (!e) return; const b = ovBox(v, e), on = j === (S.ovSel | 0);
    sctx.strokeStyle = on ? ACC : 'rgba(255,255,255,.55)'; sctx.lineWidth = on ? 2 : 1; sctx.setLineDash(on ? [] : [5, 4]);
    sctx.save(); sctx.translate((b.x + b.w / 2) * k, (b.y + b.h / 2) * k); if (v.tilt) sctx.rotate(v.tilt * Math.PI / 180);
    sctx.strokeRect(-b.w * k / 2 + .5, -b.h * k / 2 + .5, b.w * k, b.h * k); sctx.setLineDash([]);
    if (on) { sctx.fillStyle = ACC; sctx.fillRect(b.w * k / 2 - 6, b.h * k / 2 - 6, 12, 12); }
    sctx.restore();
  });
}
function ovHit(ev) {
  const rec = ovSelRec(); if (!rec || !rec.ovs || !rec.ovs.length) return null;
  const s = selSec(); if (!(S.t >= s.start - 0.02 && S.t < s.end + 0.02)) return null;
  const r = stage.getBoundingClientRect(), x = (ev.clientX - r.left) / r.width * OW, y = (ev.clientY - r.top) / r.height * OH, tol = 9 / r.width * OW;
  for (let j = rec.ovs.length - 1; j >= 0; j--) {
    const v = rec.ovs[j], e = S.binById[v.lid]; if (!e) continue; const b = ovBox(v, e), a = -(v.tilt || 0) * Math.PI / 180, rx = x - b.x - b.w / 2, ry = y - b.y - b.h / 2, qx = rx * Math.cos(a) - ry * Math.sin(a), qy = rx * Math.sin(a) + ry * Math.cos(a);     // (in the layer's own turned axes)
    if (Math.abs(qx - b.w / 2) < tol && Math.abs(qy - b.h / 2) < tol) return { rec, j, mode: 'size', x, y, qx, a };
    if (Math.abs(qx) <= b.w / 2 && Math.abs(qy) <= b.h / 2) return { rec, j, mode: 'move', x, y };
  }
  return null;
}
stageOn('pointerdown', ev => {
  const h = ovHit(ev); if (!h) return;
  ev.preventDefault(); ev.stopImmediatePropagation(); stage.setPointerCapture(ev.pointerId);
  pushUndo(); const v = h.rec.ovs[h.j]; S.ovSel = h.j; S.ovDrag = { ...h, x0: v.x, y0: v.y, s0: v.scale }; paintOverlays(h.rec);
}, true);
stageOn('pointermove', ev => {
  const d = S.ovDrag;
  if (!d) { const h = ovHit(ev); stage.style.cursor = h ? (h.mode === 'size' ? 'nwse-resize' : 'move') : ''; return; }
  const r = stage.getBoundingClientRect(), x = (ev.clientX - r.left) / r.width * OW, y = (ev.clientY - r.top) / r.height * OH, v = d.rec.ovs[d.j];
  if (d.mode === 'move') { v.x = Math.round(d.x0 + x - d.x); v.y = Math.round(d.y0 + y - d.y); }
  else { const qx = (x - v.x) * Math.cos(d.a) - (y - v.y) * Math.sin(d.a); v.scale = clamp(Math.round(2 * Math.max(4, qx) / OW * 1000) / 10, 1, 400); }     // corner: resize around the centre
  paintOverlays(d.rec, true);
});
stageOn('pointerup', () => { if (S.ovDrag) { S.ovDrag = null; paintCutRow(selSec()); autosaveSoon(); } });
/* Cards & Frames: drag the card (the whole group of cards) of the selected cut */
function cardHit(ev) {
  if (S.phase !== 'clips') return null; const s = selSec(), rec = s && recOf(s), B = cardFree(rec) ? null : cardBox(rec); if (!B || !(S.t >= s.start - 0.02 && S.t < s.end + 0.02)) return null;
  const q = stage.getBoundingClientRect(), x = (ev.clientX - q.left) / q.width * OW, y = (ev.clientY - q.top) / q.height * OH;
  return x >= B.x0 && x <= B.x1 && y >= B.y0 && y <= B.y1 ? { rec, x, y, x0: B.cd.x, y0: B.cd.y } : null;
}
stageOn('pointerdown', ev => { if (ev.button !== 0 || S.ovDrag) return; const h = cardHit(ev); if (!h) return;
  ev.preventDefault(); ev.stopImmediatePropagation(); stage.setPointerCapture(ev.pointerId); pushUndo(); S.cardDrag = h; }, true);
stageOn('pointermove', ev => { const d = S.cardDrag; if (!d) { if (!S.ovDrag && cardHit(ev) && !stage.style.cursor) stage.style.cursor = 'move'; return; }
  const q = stage.getBoundingClientRect(), x = (ev.clientX - q.left) / q.width * OW, y = (ev.clientY - q.top) / q.height * OH;
  let nx = Math.round(d.x0 + x - d.x), ny = Math.round(d.y0 + y - d.y);
  if (!ev.shiftKey) { if (Math.abs(nx - OW / 2) < OW * 0.012) nx = OW / 2; if (Math.abs(ny - OH / 2) < OH * 0.012) ny = OH / 2; }        // snaps to the centre (Shift = free)
  d.rec.card.x = nx; d.rec.card.y = ny; if (!S.playing) peekCut(selSec()); });
stageOn('pointerup', () => { if (S.cardDrag) { S.cardDrag = null; autosaveSoon(); } });
/* Direct positioning: drag the picture of the selected cut (or of the pane under the pointer) in the preview.
   It first moves inside the room the Fill mode leaves (the overhang of Fill & Crop, the bars of Fit), then, when zoomed in, pans the zoom. */
function panHit(ev) {
  if (S.phase !== 'clips') return null;
  const s = selSec(), rec = recOf(s), r = s && readyOf(s); if (!r || !(S.t >= s.start - 0.02 && S.t < s.end + 0.02)) return null;
  const q = stage.getBoundingClientRect(), x = (ev.clientX - q.left) / q.width * OW, y = (ev.clientY - q.top) / q.height * OH;
  let tgt = rec, bx = { x: 0, y: 0, w: OW, h: OH }, k = -1;
  if (r.tri) { const geo = triGeom(rec); let off = 0; tgt = null;
    rec.panes.forEach((p, j) => { const size = geo.vert ? geo.h[j] : geo.w[j], b = geo.vert ? { x: 0, y: off, w: OW, h: size } : { x: off, y: 0, w: size, h: OH }; off += size + (geo.vert ? 0 : geo.gap);
      if (!tgt && p.b && x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h) { tgt = p; bx = b; k = j; } });
    if (!tgt) return null; }
  const e = S.binById[tgt.b]; if (!ready(e)) return null;
  const fill = tgt.fill || 'crop', mw = e.w || 16, mh = e.h || 9; let dw = bx.w, dh = bx.h;
  if (fill !== 'stretch') { const kk = fill === 'crop' ? Math.max(bx.w / mw, bx.h / mh) : Math.min(bx.w / mw, bx.h / mh); dw = mw * kk; dh = mh * kk; }
  const tf = tgt.tf || TF0(), [zxp, zyp] = tfOn(tf) ? tfZ(tf) : [100, 100];
  return { s, rec, tgt, bx, k, x, y, slx: Math.abs(dw - bx.w) / 2, sly: Math.abs(dh - bx.h) / 2, zx: zxp / 100, zy: zyp / 100 };
}
const panCan = h => !!h && (h.slx > 0.5 || h.sly > 0.5 || Math.abs(h.zx - 1) > 0.001 || Math.abs(h.zy - 1) > 0.001);
stageOn('pointerdown', ev => {
  if (ev.button !== 0 || S.ovDrag || S.goDrag) return; const h = panHit(ev); if (!h) return;
  if (h.k >= 0 && S.selPane !== h.k) { S.selPane = h.k; refreshClipUI(); }
  const kmo = h.k < 0 && h.rec && h.rec.mo;
  if (h.k < 0 && (!panCan(h) || bsecKeys(kmo, 'x') || bsecKeys(kmo, 'y'))) { bsecDragStart(h, ev); return; }      // fits its frame exactly, or Position is keyframed: drag = move it (Position, a keyframe here)
  if (!h.tgt.tf) h.tgt.tf = TF0();
  const tf = h.tgt.tf; S.panDrag = { ...h, ox0: tf.ox || 0, oy0: tf.oy || 0, x0: tf.x || 0, y0: tf.y || 0, moved: false };
  stage.setPointerCapture(ev.pointerId); ev.preventDefault();
});
stageOn('pointermove', ev => {
  const d = S.panDrag;
  if (!d) { if (!S.ovDrag && !S.goDrag && !S.mvDrag && !stage.style.cursor) { const h = panHit(ev); stage.classList.toggle('canpan', !!h && (panCan(h) || h.k < 0)); } return; }
  const q = stage.getBoundingClientRect(), dx = (ev.clientX - q.left) / q.width * OW - d.x, dy = (ev.clientY - q.top) / q.height * OH - d.y, tf = d.tgt.tf;
  if (!d.moved && Math.hypot(dx, dy) < 3) return; d.moved = true;
  const axis = (dd, sl, z, o0, p0, size) => {          // -> [offset %, pan %]
    let o = o0, p = p0, left = dd;
    if (sl > 0.5) { o = clamp(o0 + dd / (sl * z) * 100, -100, 100); left = dd - (o - o0) / 100 * sl * z; }
    if (Math.abs(z - 1) > 0.001 && Math.abs(left) > 0.01) p = clamp(p0 - left * 200 / (size * (z - 1)), -100, 100);
    return [Math.round(o * 10) / 10, Math.round(p * 10) / 10]; };
  [tf.ox, tf.x] = axis(dx, d.slx, d.zx, d.ox0, d.x0, d.bx.w); [tf.oy, tf.y] = axis(dy, d.sly, d.zy, d.oy0, d.y0, d.bx.h);
  stage.classList.add('panning');
});
stageOn('pointerup', () => { const d = S.panDrag; if (!d) return; S.panDrag = null; stage.classList.remove('panning');
  if (d.moved) { paintCutCard(); paintCutRow(d.s); }
  else if (!panCan(d) && !panHit.told) { panHit.told = true; toast('This clip already fits its frame exactly, so there is nowhere to move it. Zoom in or out first: <b>Ctrl + mouse wheel</b> on the preview, or Transform &gt; Zoom.', 'ok'); } });
stageOn('dblclick', ev => { const h = panHit(ev); if (!h || !h.tgt.tf) return; const tf = h.tgt.tf; if (!(tf.ox || tf.oy || tf.x || tf.y)) return;
  tf.ox = tf.oy = tf.x = tf.y = 0; paintCutCard(); paintCutRow(h.s); toast('Picture centred again.', 'ok'); });
stageOn('wheel', ev => {          // Ctrl + wheel on the preview = zoom the selected cut / pane (20 - 300 %)
  if (!ev.ctrlKey && !ev.metaKey) return; const h = panHit(ev); if (!h) return; ev.preventDefault();
  if (!h.tgt.tf) h.tgt.tf = TF0(); const tf = h.tgt.tf, z = clamp(Math.round((tf.lock === false ? Math.min(tf.zx, tf.zy) : tf.zoom) + (ev.deltaY < 0 ? 5 : -5)), TF_MIN, 300);
  if (tf.lock === false) { const dz = z - Math.min(tf.zx, tf.zy); tf.zx = clamp(tf.zx + dz, TF_MIN, 300); tf.zy = clamp(tf.zy + dz, TF_MIN, 300); } else tf.zoom = tf.zx = tf.zy = z;
  paintCutCard(); paintCutRow(h.s);
}, { passive: false });
function paintOverlays(rec, live) {
  const list = $('#ovl-list'); if (!list) return;
  const ovs = (rec && rec.ovs) || [];
  $('#ovl-n').textContent = ovs.length ? `· ${ovs.length}/${OV_MAX}` : ''; $('#ovl-tag').classList.toggle('hidden', !ovs.length);
  if (ovs.length && !live && $('#ovl-box').dataset.auto !== '1') { $('#ovl-box').open = true; }
  const pics = S.bin.filter(e => e.status !== 'error' && (e.kind === 'photo' || e.kind === 'gif' || e.kind === 'video' || !e.kind));
  const opts = pics.map(e => `<option value="${e.lid}">${esc(e.name)}${ready(e) ? '' : ' (loading…)'}</option>`).join('') || '<option value="">the bin is empty</option>';
  const pk = $('#ovl-pick'); if (pk.dataset.sig !== opts) { pk.innerHTML = opts; pk.dataset.sig = opts; }
  $('#ovl-add').disabled = ovs.length >= OV_MAX || !pics.length || !rec; $('#ovl-up').disabled = ovs.length >= OV_MAX || !rec;
  const sel = clamp(S.ovSel | 0, 0, Math.max(0, ovs.length - 1));
  if (live) {           // dragging: just update the numbers
    ovs.forEach((v, j) => { for (const k of ['x', 'y', 'scale', 'opacity']) { const el = list.querySelector(`[data-o="${j}:${k}"]`); if (el) { el.value = v[k]; const lab = list.querySelector(`[data-ov="${j}:${k}"]`); if (lab) lab.textContent = k === 'scale' ? v[k] + '%' : k === 'opacity' ? v[k] + '%' : v[k]; } } });
    return;
  }
  const wasOpen = [...list.querySelectorAll('[data-omo]')].map(d => d.open);
  const sl = (j, k, lab, min, max, st, unit) => `<div class="srow"><span class="sl">${lab}</span><input type="range" data-o="${j}:${k}" min="${min}" max="${max}" step="${st}" value="${ovs[j][k]}"><span class="val" data-ov="${j}:${k}">${ovs[j][k]}${unit}</span></div>`;
  list.innerHTML = ovs.map((v, j) => { const e = S.binById[v.lid] || {};
    return `<div class="ovr${j === sel ? ' sel' : ''}" data-j="${j}"><div class="hd" data-pick="${j}">${e.thumb ? `<img src="${e.thumb}">` : ''}<b>${esc(e.name || (v.ph ? (v.cut ? T('Drop cut-out here') : T('Drop image here')) : '?'))}</b><span class="sub">${e.kind || (v.busy ? 'cutting out…' : 'template spot')}</span><button data-del="${j}" title="Remove">&#10005;</button></div>` +
      (v.ph || v.cut != null ? `<div class="row wrap" style="gap:6px;margin:2px 0 6px"><button class="btn sm primary" data-ofile="${j}">&#128193; ${e.name ? 'Change picture' : 'Choose picture / video'}&hellip;</button><label class="chk" title="Cut the person / object out of the picture automatically (a video uses its first frame)"><input type="checkbox" data-ocut="${j}"${v.cut ? ' checked' : ''}> automatic cut-out</label></div>` : '') +
      sl(j, 'x', 'X', -OW / 2, OW * 1.5, 1, '') + sl(j, 'y', 'Y', -OH / 2, OH * 1.5, 1, '') + sl(j, 'scale', 'Scale', 1, 150, 0.5, '%') + sl(j, 'opacity', 'Opacity', 0, 100, 1, '%') +
      `<div class="row wrap" style="gap:14px;margin:2px 0 4px"><label class="chk" title="A soft drop shadow under the overlay"><input type="checkbox" data-osh="${j}"${v.shadow ? ' checked' : ''}> Shadow</label><label class="chk" title="On: it moves with the cut's camera (Camera, Camera velocity, keyframes), stuck to the picture. Off: it stays put on the screen."><input type="checkbox" data-oride="${j}"${v.ride ? ' checked' : ''}> Rides the camera</label></div>` +
      (e.lid ? `<div class="ovsec"><div class="row wrap ovbgr" style="gap:8px"><label class="chk" title="Find the person / subject automatically and drop everything behind it, so only the subject floats over the cut"><input type="checkbox" data-obgr="${j}"${v.bgr && v.bgr.on ? ' checked' : ''}> <b>Remove background</b></label><span class="sub" data-obst="${j}"></span></div><div class="bgr-bar hidden" data-obbar="${j}"><i></i></div>` +
        (v.bgr && v.bgr.on ? ovBgrRefineHTML(j, Object.assign(BGR0(), v.bgr)) : '') + '</div>' : '') +
      `<details class="adv ovmo" data-omo="${j}"${wasOpen[j] === false ? '' : ' open'}><summary>&#127916; Animation <span class="sub">in &middot; out &middot; loop</span> <span class="tagc${moOn(v.mo) ? '' : ' hidden'}" data-omot="${j}">on</span></summary><div class="advbody">${moBoxHTML('ov:' + j)}</div></details>` + '</div>'; }).join('');
  ovs.forEach((v, j) => moPaint('ov:' + j, v.mo)); ovBgrPaint(rec);
}
/* the cut-out's edge controls for an overlay (the same as a cut's: the matte is shared with the clip in the bin) */
function ovBgrRefineHTML(j, b) {
  const sl = (k, lab, min, max, st, val, tip) => `<div class="srow" title="${tip}"><span class="sl">${lab}</span><input type="range" data-obr="${j}:${k}" min="${min}" max="${max}" step="${st}" value="${b[k]}"><span class="val">${val}</span></div>`;
  return `<div class="ovbr"><div class="srow" title="What to look for. Kiru finds the subject once per shot and then follows it, so arms and legs stay on. If it picks the wrong thing or misses a part, press Fix the cut-out."><span class="sl">Find</span><div class="seg mini" data-obm="${j}">` +
    [['auto', 'Auto'], ['people', 'People'], ['any', 'Any subject']].map(([k, n]) => `<button data-m="${k}" class="${(b.model || 'auto') === k ? 'on' : ''}">${n}</button>`).join('') + `</div></div><div class="row wrap" style="gap:8px"><button class="btn sm" data-cutfix="ov:${j}" title="Click or brush on any frame to say what stays and what goes. Kiru follows it through the clip.">&#9986; Fix the cut-out&hellip;</button><span class="sub" data-cutn="ov:${j}"></span></div>` +
    sl('feather', 'Feather', 0, 50, 1, b.feather + ' px', 'Softens the cut-out edge') +
    sl('expand', 'Expand', -20, 20, 1, (b.expand > 0 ? '+' : '') + b.expand + ' px', 'Grows (+) or shrinks (−) the cut-out; shrink to lose a halo') +
    sl('thresh', 'Threshold', 0, 100, 1, b.thresh, 'Higher = only what Kiru is sure about stays (harder edge)') +
    sl('clean', 'Edge clean', 0, 10, 1, b.clean, 'Removes specks and small holes along the edge') + `</div>`;
}
/* a cut overlay's own background removal: its status line + bar (the matte job is shared with the clip in the bin) */
function ovBgrPaint(rec) {
  const list = $('#ovl-list');
  ((rec && rec.ovs) || []).forEach((v, j) => { const st = list.querySelector(`[data-obst="${j}"]`), bar = list.querySelector(`[data-obbar="${j}"]`); if (!st) return;
    const e = S.binById[v.lid], on = !!(v.bgr && v.bgr.on), m = on && e && e.id && MATTE[e.id + ':' + bgrKey(v.bgr)];
    if (on && e) bgrEnsure(e, v.bgr);
    st.textContent = !on ? '' : !m ? 'Starting…' : m.status === 'ready' ? '✓ Ready' : m.status === 'error' ? '⚠ ' + (m.error || 'Failed') : `${m.stage || 'Working'}… ${m.pct || 0}%`;
    const busy = on && (!m || m.status === 'processing'); bar.classList.toggle('hidden', !busy); bar.classList.toggle('ind', busy && !(m && m.pct >= 1)); bar.firstElementChild.style.width = (m ? m.pct || 0 : 0) + '%'; });
}
const bsBeatsLocal = (f0, N) => { const B = (S.an && S.an.beats) || []; return B.map(b => Math.round(((b[0] != null ? b[0] : b) - S.a) * FPS - f0)).filter(v => v >= 0 && v < N); };
MO_REG.ov = { get: j => { const rec = recOf(selSec()); return rec && rec.ovs ? rec.ovs[+j] || null : null; }, before: () => pushUndo(),
  local: () => { const s = selSec(); return s ? Math.round((S.t - S.a) * FPS - s.clipF0) : null; }, beats: () => { const s = selSec(); return s ? bsBeatsLocal(s.clipF0, Math.round(s.L)) : []; },
  changed: (v, j) => { const t = $('#ovl-list').querySelector(`[data-omot="${j}"]`); if (t) t.classList.toggle('hidden', !moOn(v.mo)); },
  play: (v, j, ph) => { const s = selSec(), N = s ? Math.max(1, Math.round(s.L)) : 1, w = s && ovWin(v, 0, N); moPlayCut(w ? ovMoShift(v.mo, w[0] / FPS, (N - w[1]) / FPS) : v.mo, ph); } };
function moPlayCut(mo, ph) { const s = selSec(); if (!s) return; const P = moPhases(mo || MO0(), Math.max(1, Math.round(s.L))), p = ph === 'loop' ? null : P[ph] || P.in || P.out;
  if (!p) { if (moLoopOn(mo)) playRange(Math.max(S.a, s.start - 0.1), Math.min(S.b, s.end + 0.1)); return; }
  const a = S.a + (s.clipF0 + p.a) / FPS; playRange(Math.max(S.a, a - 0.25), Math.min(S.b, a + p.n / FPS + 0.45)); }
$('#ovl-list').addEventListener('input', ev => {
  if (ev.target.closest('.mo-box')) return;
  const br = ev.target.closest('[data-obr]');
  if (br) { const rec = recOf(selSec()), [j, k] = br.dataset.obr.split(':'), v = rec && rec.ovs[+j]; if (!v) return;
    if (!ovBrPushed) { pushUndo(); ovBrPushed = true; }
    v.bgr = Object.assign(BGR0(), v.bgr || {}, { [k]: +br.value });
    br.nextElementSibling.textContent = k === 'feather' ? br.value + ' px' : k === 'expand' ? (+br.value > 0 ? '+' : '') + br.value + ' px' : br.value;
    if (k === 'feather' || k === 'thresh') { if (!S.playing) peekCut(selSec()); } return; }
  const el = ev.target.closest('[data-o]'), rec = recOf(selSec()); if (!el || !rec) return;
  const [j, k] = el.dataset.o.split(':'); rec.ovs[+j][k] = +el.value; S.ovSel = +j; paintOverlays(rec, true); if (!S.playing) ovPeek();
});
/* a template's overlay spot gets its picture: uploaded, optionally cut out automatically first (a video gives its first frame) */
async function ovFill(rec, j, file) {
  const v = rec.ovs[j]; if (!v || !file) return; let f = file;
  if (v.cut) { v.busy = true; paintOverlays(rec);
    try {
      let blob = file;
      if (!/^image\//.test(file.type) && !/\.(png|jpe?g|webp|bmp)$/i.test(file.name)) {          // video: its first frame
        blob = await new Promise((res, rej) => { const el = document.createElement('video'); el.muted = true; el.src = URL.createObjectURL(file);
          el.onloadeddata = () => { el.currentTime = Math.min(0.1, (el.duration || 1) / 2); }; el.onseeked = () => { const c = document.createElement('canvas'); c.width = el.videoWidth; c.height = el.videoHeight; c.getContext('2d').drawImage(el, 0, 0); c.toBlob(res, 'image/png'); };
          el.onerror = () => rej(new Error('that video could not be read here')); });
      }
      const fd = new FormData(); fd.append('file', blob, 'overlay.png'); fd.append('outline', '0');
      const r = await fetch('/api/img/subject', { method: 'POST', body: fd }), jx = await r.json(); if (!r.ok) throw new Error(jx.error || 'failed');
      const png = await (await fetch(jx.cutout)).blob(); f = new File([png], file.name.replace(/\.[^.]+$/, '') + ' (cut-out).png', { type: 'image/png' });
    } catch (e) { toast('The automatic cut-out did not work (' + esc(e.message) + '). The picture is used as it is; a transparent PNG works best here.', 'bad'); }
    v.busy = false; }
  const e = addToBin(f); refreshClipUI();
  const wait = () => { if (ready(e)) { v.lid = e.lid; const bw = OW * v.scale / 100, bh = bw * (v.ar || 1.3), ew = e.w || (e.full && e.full.naturalWidth) || 1, eh = e.h || (e.full && e.full.naturalHeight) || 1;
      if (v.ph) v.scale = Math.round(Math.min(bw, bh * ew / eh) / OW * 1000) / 10;                   // fit inside the spot the template gave it
      v.ph = false; paintOverlays(rec); paintCutRow(selSec()); scaffoldPaint(); peekCut(selSec()); autosaveSoon(); }
    else if (e.status !== 'error') setTimeout(wait, 300); else toast('That file could not be read.', 'bad'); }; wait();
}
let ovBrPushed = false;
$('#ovl-list').addEventListener('change', ev => { const rec = recOf(selSec()); if (!rec) return; const c = ev.target.dataset;
  if (c.obr != null) { ovBrPushed = false; ovBgrPaint(rec); if (!S.playing) peekCut(selSec()); autosaveSoon(); return; }
  if (c.obgr != null) { pushUndo(); const v = rec.ovs[+c.obgr]; v.bgr = Object.assign(BGR0(), v.bgr || {}, { on: ev.target.checked, bg: 'transparent' }); paintOverlays(rec); if (!S.playing) peekCut(selSec()); autosaveSoon(); return; }
  if (c.ocut != null) { rec.ovs[+c.ocut].cut = ev.target.checked; autosaveSoon(); } if (c.osh != null) { rec.ovs[+c.osh].shadow = ev.target.checked ? 55 : 0; paintOverlays(rec); peekCut(selSec()); autosaveSoon(); } });
$('#ovl-list').addEventListener('click', ev => {
  const rec = recOf(selSec()); if (!rec) return;
  const om = ev.target.closest('[data-obm] button');
  if (om) { const j = +om.parentElement.dataset.obm, v = rec.ovs[j]; if (!v) return; pushUndo(); v.bgr = Object.assign(BGR0(), v.bgr || {}, { model: om.dataset.m });
    om.parentElement.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === om)); ovBgrPaint(rec); if (!S.playing) peekCut(selSec()); autosaveSoon(); return; }
  const of = ev.target.closest('[data-ofile]');
  if (of) { const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*,video/*'; inp.onchange = () => { if (inp.files[0]) ovFill(rec, +of.dataset.ofile, inp.files[0]); }; inp.click(); return; }
  const del = ev.target.closest('[data-del]'), pk = ev.target.closest('[data-pick]');
  if (del) { pushUndo(); rec.ovs.splice(+del.dataset.del, 1); S.ovSel = 0; paintOverlays(rec); if (rec === recOf(selSec())) paintCard(rec); if (!S.playing) peekCut(selSec()); paintCutRow(selSec()); return; }
  if (pk) { S.ovSel = +pk.dataset.pick; paintOverlays(rec); if (cardFree(rec)) paintCard(rec); if (!S.playing) ovPeek(); }
});

/* an overlay that RIDES the cut's camera (Camera, Camera velocity, keyframes...): the camera's move is added to its own Animation,
   about the frame's centre, so it sticks to the picture; otherwise it stays put on the screen */
function ovMoEff(v, s, b) {
  const own = moOn(v.mo) ? v.mo : null; if (!v.ride) return own;
  const rc = recOf(s), cm = vcamMo(s, rc); if (!cm) return own;
  const N = Math.max(1, Math.round(s.L)), C = moSer(rc || s, cm, N, { x0: 0, y0: 0, x1: OW, y1: OH });
  const ox = b.x + b.w / 2 - OW / 2, oy = b.y + b.h / 2 - OH / 2, R = { dx: [], dy: [], sc: [], rot: [] };
  for (let k = 0; k < N; k++) { const z = C.sc[k], a = C.rot[k] * Math.PI / 180, cs = Math.cos(a), sn = Math.sin(a);
    R.dx.push((z * (ox * cs - oy * sn) + C.dx[k] - ox) / OW); R.dy.push((z * (ox * sn + oy * cs) + C.dy[k] - oy) / OH); R.sc.push(z); R.rot.push(C.rot[k]); }
  const base = own || MO0(); return Object.assign({}, base, { raw: Object.assign({}, base.raw || {}, { rec: R }) });
}
document.addEventListener('change', ev => { const t = ev.target; if (!t.dataset || t.dataset.oride == null) return; const s = selSec(), rec = recOf(s); if (!rec || !rec.ovs) return;
  const v = rec.ovs[+t.dataset.oride]; if (!v) return; pushUndo(); v.ride = t.checked; paintCutRow(s); if (!S.playing) peekCut(s); autosaveSoon(); });
function addOverlay(lid) {
  const s = selSec(); if (!s) return;
  let rec = recOf(s); if (!rec) rec = S.cut[s.key] = { b: null, fill: S.lastFill, speed: 1, sync: false, start: null };
  rec.ovs = rec.ovs || []; if (rec.ovs.length >= OV_MAX) return; pushUndo();
  const n = rec.ovs.length;
  rec.ovs.push({ lid, x: Math.round(OW * (0.72 - n * 0.22)), y: Math.round(OH * 0.28), scale: 28, opacity: 100 });
  { const e0 = S.binById[lid], v = rec.ovs[rec.ovs.length - 1];
    if (e0 && e0.alpha) { v.bgr = Object.assign(BGR0(), { on: true, bg: 'transparent', feather: 0 }); bgrEnsure(e0, v.bgr);          // a see-through GIF / video stays see-through
      const w0 = e0.w || e0.width, h0 = e0.h || e0.height; if (w0 && h0 && Math.abs(w0 / h0 - OW / OH) < 0.02 && w0 >= OW * 0.9) Object.assign(v, { x: Math.round(OW / 2), y: Math.round(OH / 2), scale: 100 }); } }   // a full-frame layer (Background builder, see-through) covers the frame
  S.ovSel = rec.ovs.length - 1; $('#ovl-box').open = true; paintOverlays(rec); paintCutRow(s); peekCut(s);
}
$('#ovl-add').onclick = () => { const v = $('#ovl-pick').value; if (v) addOverlay(v); };
$('#ovl-up').onclick = () => $('#ovl-file').click();
$('#ovl-file').onchange = ev => { const f = ev.target.files[0]; ev.target.value = ''; if (!f) return; const e = addToBin(f); refreshClipUI(); if (e) addOverlay(e.lid); };
function drawStage(t) {
  sctx.setTransform(1, 0, 0, 1, 0, 0);
  sctx.fillStyle = '#000'; sctx.fillRect(0, 0, W, H);
  if (!S.sections.length) {
    sctx.fillStyle = '#55565b'; sctx.font = '18px Segoe UI, system-ui, sans-serif'; sctx.textAlign = 'center';
    sctx.fillText(`${OW} × ${OH} ${T('preview')}`, W / 2, H / 2); return;
  }
  if (introActive() && t < S.a) { drawIntro(t); drawBadge(); drawTapOverlay(); return; }
  const act = activeAt(t);
  if (act.idx.length === 1) drawSection(act.idx[0], t, 0, 0);
  else {
    const p = act.p, [i, j] = act.idx;
    const P = 1 - act.j / act.T, sstep = (a, b, v) => { const q = clamp((v - a) / (b - a), 0, 1); return q * q * (3 - 2 * q); };   // FFmpeg xfade: progress runs 1 -> 0
    if (act.type === 'fade') {                         // cross dissolve (xfade=fade)
      drawSection(i, t, 0, 0);
      withTmp(() => drawSection(j, t, 0, 0)); sctx.globalAlpha = 1 - P; sctx.drawImage(tmpC, 0, 0); sctx.globalAlpha = 1;
    } else if (act.type === 'dip' || act.type === 'flashw' || act.type === 'bflash') {     // through black / white: A fades out over the first half, B in over the second
      const N = act.T / 2, k = act.j;
      sctx.fillStyle = act.type === 'dip' ? '#000' : '#fff'; sctx.fillRect(0, 0, W, H);
      withTmp(() => drawSection(k < N ? i : j, t, 0, 0));
      const al = clamp(k < N ? 1 - k / N : (k - N) / N, 0, 1);
      if (act.type === 'bflash') {                    // Blur flash: the same per-frame numbers as app.py (bflash_sigma, bflash_white, parse_topt)
        const o = toptOf(S.sections[i]), kf = Math.floor(k), q0 = 1 - Math.abs((kf + 0.5) / act.T * 2 - 1), q = q0 * q0, sg = 46 * q * (o.blur / 100) * W / 1920;
        const ang = o.spin * Math.PI / 180 * q * (kf < N ? 1 : -1), cover = Math.max(W / H, H / W), z = (1 + o.zoom / 100 * q) * (o.spin ? Math.abs(Math.cos(ang)) + Math.abs(Math.sin(ang)) * cover : 1);
        let src = tmpC;
        if (o.mirror && q >= 0.3) { if (!drawStage.m) drawStage.m = document.createElement('canvas'); const mc = drawStage.m; if (mc.width !== W || mc.height !== H) { mc.width = W; mc.height = H; }
          const mx = mc.getContext('2d'); mx.setTransform(1, 0, 0, 1, 0, 0); mx.clearRect(0, 0, W, H);
          if (o.mirror === 'v') { const hh = Math.floor(H / 2); mx.drawImage(tmpC, 0, 0, W, hh, 0, 0, W, hh); mx.translate(0, 2 * hh); mx.scale(1, -1); mx.drawImage(tmpC, 0, 0, W, hh, 0, 0, W, hh); }
          else { const hw = Math.floor(W / 2); mx.drawImage(tmpC, 0, 0, hw, H, 0, 0, hw, H); mx.translate(2 * hw, 0); mx.scale(-1, 1); mx.drawImage(tmpC, 0, 0, hw, H, 0, 0, hw, H); }
          src = mc; }
        sctx.save(); sctx.translate(W / 2, H / 2); sctx.rotate(ang); sctx.scale(z, z);
        if (o.smear && sg >= 0.6) {                    // sideways streaks: squeeze the picture into a narrow strip and stretch it back (= a blur across only)
          if (!drawStage.sm) drawStage.sm = document.createElement('canvas'); const sc2 = drawStage.sm, nw = Math.max(6, Math.round(W / (1 + sg * 2.4 / 3))); sc2.width = nw; sc2.height = H;
          const sx2 = sc2.getContext('2d'); sx2.imageSmoothingQuality = 'high'; sx2.drawImage(src, 0, 0, nw, H); sctx.imageSmoothingQuality = 'high'; sctx.drawImage(sc2, 0, 0, nw, H, -W / 2, -H / 2, W, H); sctx.restore();
        } else {
        sctx.filter = sg >= 0.3 ? `blur(${sg.toFixed(2)}px)` : 'none'; sctx.drawImage(src, -W / 2, -H / 2); sctx.filter = 'none'; sctx.restore(); }
        const wa = (o.white / 100) * (kf < N ? kf / N : 1 - (kf - N) / N); if (wa > 0.005) { sctx.fillStyle = `rgba(255,255,255,${wa.toFixed(3)})`; sctx.fillRect(0, 0, W, H); }
      } else { sctx.globalAlpha = al; sctx.drawImage(tmpC, 0, 0); sctx.globalAlpha = 1; }
    } else if (act.type === 'wipel' || act.type === 'wiper') {   // soft-edged wipe (xfade=smoothleft / smoothright)
      drawSection(i, t, 0, 0);
      withTmp(() => { drawSection(j, t, 0, 0); sctx.setTransform(1, 0, 0, 1, 0, 0);
        const gr = sctx.createLinearGradient(0, 0, W, 0);
        for (let q = 0; q <= 24; q++) { const x = q / 24, sm = 1 + (act.type === 'wipel' ? x : 1 - x) - P * 2; gr.addColorStop(x, `rgba(0,0,0,${sstep(0, 1, sm).toFixed(4)})`); }
        sctx.globalCompositeOperation = 'destination-in'; sctx.fillStyle = gr; sctx.fillRect(0, 0, W, H); sctx.globalCompositeOperation = 'source-over'; });
      sctx.drawImage(tmpC, 0, 0);
    } else if (SLOW_T[act.type]) {                     // crossfade (the clips slow down + zoom inside drawSection)
      drawSection(i, t, 0, 0);
      withTmp(() => drawSection(j, t, 0, 0)); sctx.globalAlpha = p; sctx.drawImage(tmpC, 0, 0); sctx.globalAlpha = 1;
    } else if (TR3[trParse(act.type).base]) {          // 3D / shape / motion-graphic transitions (the shared compositor)
      const cv = k => { let c = drawStage['q' + k]; if (!c) c = drawStage['q' + k] = document.createElement('canvas'); if (c.width !== W || c.height !== H) { c.width = W; c.height = H; } return c; }, cA = cv('A'), cB = cv('B');
      withTmp(() => drawSection(i, t, 0, 0), cA); withTmp(() => drawSection(j, t, 0, 0), cB);
      const P = trParse(act.type);
      sctx.fillStyle = '#000'; sctx.fillRect(0, 0, W, H); tr3Composite(sctx, P.base, act.j, act.T, cA, cB, W, H, OW, OH, S.mgEase, P.punch, P.base === 'xwin' ? winSpec(S.twin) : trColOf(S.sections[i]));
    } else if (trParse(act.type).base === 'circle') {  // crisp eased circle growing from the centre reveals B (Punch: a snap)
      const q = (act.j + 0.5) / act.T, r = (trParse(act.type).punch ? punchEase(q) : ease(q)) * Math.hypot(W / 2, H / 2) * 1.03;
      drawSection(i, t, 0, 0);
      withTmp(() => drawSection(j, t, 0, 0));
      sctx.save(); sctx.beginPath(); sctx.arc(W / 2, H / 2, r, 0, Math.PI * 2); sctx.clip(); sctx.drawImage(tmpC, 0, 0); sctx.restore();
    } else if (act.type === 'pixel') {                 // crossfade while both pixelate (same block size as FFmpeg's pixelize)
      const prog = 1 - act.j / act.T, d = Math.min(prog, 1 - prog), dist = Math.ceil(d * 50) / 50;
      const sq = 2 * dist * Math.min(OW, OH) / 20 * W / OW;
      drawSection(i, t, 0, 0); withTmp(() => drawSection(j, t, 0, 0));
      sctx.globalAlpha = 1 - prog; sctx.drawImage(tmpC, 0, 0); sctx.globalAlpha = 1;
      if (sq >= 1) {
        const cw = Math.max(1, Math.round(W / sq)), ch = Math.max(1, Math.round(H / sq));
        withTmp(() => { sctx.imageSmoothingEnabled = true; sctx.drawImage(stage, 0, 0, cw, ch); }, tmpC2);
        sctx.imageSmoothingEnabled = false; sctx.drawImage(tmpC2, 0, 0, cw, ch, 0, 0, W, H); sctx.imageSmoothingEnabled = true;
      }
    } else if (MOTION_T[act.type]) {                   // spin / zoom: transform both clips, then crossfade (= the renderer)
      const e = ease((act.j + 0.5) / act.T), k = act.type;
      const sA = k === 'zoomin' ? 1 + 1.5 * e : 1 - 0.5 * e, sB = k === 'zoomin' ? 0.5 + 0.5 * e : k === 'zoomout' ? 2.5 - 1.5 * e : 0.5 + 0.5 * e;
      const rA = k === 'spin' ? Math.PI * e : 0, rB = k === 'spin' ? Math.PI * (e - 1) : 0;
      withTmp(() => drawSection(i, t, 0, 0), tmpC); withTmp(() => drawSection(j, t, 0, 0), tmpC2);
      const put = (c, sc, rot, a) => { sctx.save(); sctx.globalAlpha = a; sctx.translate(W / 2, H / 2); sctx.rotate(rot); sctx.scale(sc, sc);
        sctx.fillStyle = '#000'; sctx.drawImage(c, -W / 2, -H / 2); sctx.restore(); };
      sctx.fillStyle = '#000'; sctx.fillRect(0, 0, W, H);
      put(tmpC, sA, rA, 1);
      withTmp(() => { sctx.fillStyle = '#000'; sctx.fillRect(0, 0, W, H); sctx.translate(W / 2, H / 2); sctx.rotate(rB); sctx.scale(sB, sB); sctx.drawImage(tmpC2, -W / 2, -H / 2); }, tmpC3);
      sctx.globalAlpha = act.j / act.T; sctx.drawImage(tmpC3, 0, 0); sctx.globalAlpha = 1;
      let ms = S.blur ? motionSig(act.T, act.j) * W / OW : 0;
      if (ms >= 1 && S.fxLite) { fxSkipped = true; ms = 0; }
      if (ms >= 1) { withTmp(() => sctx.drawImage(stage, 0, 0), tmpC); sctx.filter = `blur(${ms.toFixed(1)}px)`; sctx.drawImage(tmpC, 0, 0); sctx.filter = 'none'; }
    } else {
      // eased slide (slow - fast - slow), whip blur = how far the picture moves in this frame
      const e = ease((act.j + 0.5) / act.T), hz0 = act.type === 'left' || act.type === 'right';
      const off = { left: [[-e * W, 0], [(1 - e) * W, 0]], right: [[e * W, 0], [-(1 - e) * W, 0]],
                    up: [[0, -e * H], [0, (1 - e) * H]], down: [[0, e * H], [0, -(1 - e) * H]] }[act.type];
      let sig = S.blur ? slideSig(act.T, act.j, hz0 ? OW : OH) * W / OW : 0;
      if (sig >= 1 && S.fxLite) { fxSkipped = true; sig = 0; }
      if (sig < 1) { drawSection(i, t, off[0][0], off[0][1]); drawSection(j, t, off[1][0], off[1][1]); }
      else {                                           // whip blur: average copies shifted along the slide
        withTmp(() => { drawSection(i, t, off[0][0], off[0][1]); drawSection(j, t, off[1][0], off[1][1]); });
        const hz = hz0, K = 21;
        for (let k = 0; k < K; k++) {
          const d = (k / (K - 1) - 0.5) * 2 * 1.7 * sig;
          sctx.globalAlpha = 1 / (k + 1); sctx.drawImage(tmpC, hz ? d : 0, hz ? 0 : d);
        }
        sctx.globalAlpha = 1;
      }
    }
  }
  // song-wide Overlays on the finished cuts + transitions, then the thumps hit everything (same order as the render)
  { const g0 = Math.floor((t - S.a) * FPS + 1e-6); drawGovs(g0); drawVis(g0); applyThumps(g0); drawCutFlash(g0); }
  // effects on top of the finished frame: Glitch, then the Flash modifier (same order as the renderer)
  const g = Math.floor((t - S.a) * FPS + 1e-6), gh = glitchHalf(S.tlen);
  const gl = S.sections.find(s => s.ttype === 'glitch' && g >= s.f1 - gh && g < s.f1 + gh);
  if (gl) {
    withTmp(() => sctx.drawImage(stage, 0, 0), tmpC);
    const band = 37 * H / OH, amp = 28 * W / OW;
    for (let y = 0, k = 0; y < H; y += band, k++) {
      const on = ((k * 7 + g * 3) % 5) > 2, dx = on ? (((k + g) % 3) - 1) * amp : 0;
      sctx.drawImage(tmpC, 0, y, W, band, -dx, y, W, band);
    }
    sctx.globalCompositeOperation = 'screen'; sctx.globalAlpha = 0.35;
    sctx.drawImage(tmpC, (g % 2 ? -1 : 1) * 12 * W / OW, 0); sctx.globalCompositeOperation = 'source-over'; sctx.globalAlpha = 1;
  }
  for (const s of S.sections) {
    if (!s.tflash || !s.ttype || Math.abs(g - s.f1) > 8) continue;
    const a = flashFrames(S.tlen).find(([dd]) => dd === g - s.f1); if (a) { sctx.fillStyle = `rgba(255,255,255,${a[1]})`; sctx.fillRect(0, 0, W, H); }
  }
  drawLook();
  drawPolish(g, g + (introActive() ? introFrames() : 0));
  drawBadge();
  drawTapOverlay();
}
function drawBadge() {
  if (fxSkipped) {          // tell the user the render still has them
    sctx.setTransform(1, 0, 0, 1, 0, 0); sctx.font = '600 13px Segoe UI, system-ui, sans-serif'; sctx.textAlign = 'right';
    const tx = 'Low-end mode: blur & glow are hidden here, the export has them', w = sctx.measureText(tx).width;
    sctx.fillStyle = 'rgba(0,0,0,.6)'; sctx.fillRect(W - w - 22, 8, w + 14, 22); sctx.fillStyle = '#8ff0a8'; sctx.fillText(tx, W - 15, 24);
    fxSkipped = false;
  }
}
