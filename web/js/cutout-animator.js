/* ============================================================ Cut-out / Silhouette Animator: the subject (its background-removal matte)
   on its own layer - cut-out or flat silhouette, with a glow - moved by the cut's Animation (Tweenslop: Squash hits, beat loops, Pivot
   Bottom) over a background made from the same shot; on the reveal beat the real shot comes back with a flash. (= app.py, the co branch) */
const CO_PRESETS = [
  ['Tweenslop bounce', { look: 'cut', gs: 0, behind: 'blur' }, { loop: { act: 'none', amt: 50, spd: 1 }, hits: { act: 'squash', amt: 70, bnc: 65, beat: 1 }, pivot: 'b', in: { act: 'pop', dur: 0.35, ease: 'punch', delay: 0 } }],
  ['Silhouette rise + reveal', { look: 'sil', col: '#000000', gs: 0, behind: 'color', bcol: '#ffffff', reveal: 2 }, { in: { act: 'stretch', dur: 0.5, ease: 'punch', delay: 0 }, pivot: 'b' }],
  ['Glow silhouette', { look: 'sil', col: '#ffffff', gs: 22, gcol: '#6ef0d0', behind: 'black' }, { loop: { act: 'pulse', amt: 40, spd: 0.6 }, pivot: 'b' }],
  ['Lean to the beat', { look: 'cut', gs: 10, gcol: '#ffffff', behind: 'dim' }, { loop: { act: 'blean', amt: 60, spd: 1 }, pivot: 'b' }]];
const CO0 = () => ({ on: true, look: 'cut', col: '#000000', gs: 0, gcol: '#ffffff', behind: 'blur', bcol: '#ffffff', reveal: 0, edge: 'none', ecol: '#ffffff', ew: 16, eseed: 1 });
const coOn = rec => !!rec && !!rec.co && rec.co.on && !cardOf(rec) && !isTri(rec);
const coOf = rec => Object.assign(CO0(), rec.co || {});
function coRevealK(s, co) { if (!co.reveal) return -1; const B = bsBeatsLocal(s.clipF0, Math.max(1, Math.round(s.L))).filter(v => v > 0); return B.length >= co.reveal ? B[co.reveal - 1] : -1; }
let COFULL = false;
$('#co-pre').innerHTML = CO_PRESETS.map(([n], i) => `<button data-i="${i}">${n}</button>`).join('');
const coRec = () => { const s = selSec(), rec = s && recOf(s); return rec || null; };
function paintCo(rec) {
  const on = !!(rec && rec.co && rec.co.on), co = coOf(rec || {}); $('#co-on').checked = on; $('#co-box .cobox').classList.toggle('off', !on); $('#co-tag').classList.toggle('hidden', !on);
  $('#co-box').classList.toggle('dimmed', !!(rec && (cardOf(rec) || isTri(rec)))); if (!on) return;
  const b = Object.assign(BGR0(), rec.bgr || {});
  $('#co-find').querySelectorAll('button').forEach(x => x.classList.toggle('on', x.dataset.v === (b.model || 'auto')));
  if (document.activeElement !== $('#co-feather')) $('#co-feather').value = b.feather; $('#co-feather-v').textContent = b.feather + ' px';
  for (const [id, k] of [['#co-look', 'look'], ['#co-behind', 'behind'], ['#co-edge', 'edge']]) $(id).querySelectorAll('button').forEach(x => x.classList.toggle('on', x.dataset.v === co[k]));
  $('#co-box').querySelectorAll('[data-co]').forEach(el => { const k = el.dataset.co; if (document.activeElement !== el) el.value = co[k]; const v = $('#co-box').querySelector(`[data-cv="${k}"]`); if (v) v.textContent = co[k] + ' px'; });
  $('#co-col').classList.toggle('hidden', co.look !== 'sil'); $('#co-ecol').classList.toggle('hidden', (co.edge || 'none') === 'none'); $('#co-ewrow').classList.toggle('hidden', (co.edge || 'none') === 'none'); $('#co-bcol').classList.toggle('hidden', co.behind !== 'color'); $('#co-reveal').value = String(co.reveal || 0);
  const e = S.binById[rec.b], st = e && e.id && MATTE[e.id + ':' + bgrKey(b)];
  $('#co-st').textContent = cardOf(rec) ? 'Switch the card off to use the cut-out.' : isTri(rec) ? 'The cut-out works on a single picture (Layout: Single).' : !st ? 'Finding the subject…' : st.status === 'ready' ? '\u2713 Subject found' : st.status === 'error' ? '\u26a0 ' + (st.error || 'failed') : `Finding the subject\u2026 ${st.pct || 0}%`;
  if (e) bgrEnsure(e, b);
}
let coPushed = false;
function coSet(patch, live) { const rec = coRec(); if (!rec) return; if (!live || !coPushed) { pushUndo(); coPushed = !!live; }
  rec.co = Object.assign(coOf(rec), patch, { on: true }); paintCo(rec); paintCutRow(selSec()); if (!S.playing) peekCut(selSec()); autosaveSoon(); }
function coBgr(rec, patch) { rec.bgr = Object.assign(BGR0(), rec.bgr || {}, { bg: 'transparent' }, patch, { on: true }); }
$('#co-on').addEventListener('change', e => { const rec = coRec(); if (!rec || !rec.b) { e.target.checked = false; toast('Give this cut a clip first.', 'bad'); return; } pushUndo();
  if (e.target.checked) { rec.co = Object.assign(coOf(rec), { on: true }); coBgr(rec, {}); if (!rec.coSeen) { rec.coSeen = true; applyCoPreset(rec, 0); } }
  else { rec.co.on = false; if (rec.bgr) rec.bgr.on = false; }
  paintCo(rec); paintFx(rec); paintCutRow(selSec()); if (!S.playing) peekCut(selSec()); autosaveSoon(); });
function applyCoPreset(rec, i) { const [, co, mo] = CO_PRESETS[i], N = Math.max(1, Math.round(selSec().L));
  rec.co = Object.assign(CO0(), co, { on: true }); const m = Object.assign(MO0(), { pivot: mo.pivot || 'c' });
  if (mo.in) m.in = { ...mo.in }; if (mo.loop) m.loop = { ...mo.loop };
  if (mo.hits) { const B = MO_REG.cut.beats(); m.hits = { act: mo.hits.act, amt: mo.hits.amt, bnc: mo.hits.bnc, k: B.filter((v, j) => j % mo.hits.beat === 0) }; }
  rec.mo = m; const mb = $('#mo-cut-box'); if (mb) { moPaint('cut', rec.mo); $('#mo-cut-tag').classList.toggle('hidden', !moOn(rec.mo)); } }
$('#co-pre').onclick = e => { const b = e.target.closest('[data-i]'), rec = coRec(); if (!b || !rec) return; pushUndo(); if (!rec.co || !rec.co.on) coBgr(rec, {}); applyCoPreset(rec, +b.dataset.i);
  paintCo(rec); paintCutRow(selSec()); if (!S.playing) playCut(selSec()); autosaveSoon(); };
$('#co-find').onclick = e => { const b = e.target.closest('button'), rec = coRec(); if (!b || !rec) return; pushUndo(); coBgr(rec, { model: b.dataset.v }); paintCo(rec); if (!S.playing) peekCut(selSec()); autosaveSoon(); };
$('#co-feather').addEventListener('input', e => { const rec = coRec(); if (!rec) return; if (!coPushed) { pushUndo(); coPushed = true; } coBgr(rec, { feather: +e.target.value }); paintCo(rec); if (!S.playing) peekCut(selSec()); });
$('#co-feather').addEventListener('change', () => { coPushed = false; autosaveSoon(); });
$('#co-eseed').onclick = () => { const rec = coRec(); if (rec) coSet({ eseed: ((coOf(rec).eseed || 1) % 97) + 1 }); };
for (const [id, k] of [['#co-look', 'look'], ['#co-behind', 'behind'], ['#co-edge', 'edge']]) $(id).onclick = e => { const b = e.target.closest('button'); if (b) coSet({ [k]: b.dataset.v }); };
$('#co-box').addEventListener('input', e => { const el = e.target.closest('[data-co]'); if (el) coSet({ [el.dataset.co]: el.type === 'color' ? el.value : +el.value }, true); });
$('#co-box').addEventListener('change', e => { if (e.target.closest('[data-co]')) coPushed = false; });
$('#co-reveal').onchange = e => coSet({ reveal: +e.target.value });
$('#co-off2').onclick = () => { const rec = coRec(); if (rec && rec.co) { pushUndo(); rec.co.on = false; if (rec.bgr) rec.bgr.on = false; paintCo(rec); paintCutRow(selSec()); if (!S.playing) peekCut(selSec()); autosaveSoon(); } };
$('#co-anim').onclick = () => { const mb = $('#mo-cut-box'); if (mb) { mb.open = true; mb.scrollIntoView({ block: 'start', behavior: 'smooth' }); } };
/* the cut-out's edge (= app.py co_edge): worked out at a quarter of the output size - the subject's shape blurred outwards,
   then kept where it is strong enough (Outline) or where it times a blotchy noise is (Splatter) - then scaled up */
const CO_EDGE_T = 40;
function coNoise(w, h, seed) {
  const key = w + 'x' + h + ':' + seed; if (coNoise.k === key) return coNoise.v;
  const c = 5, gw = Math.ceil(w / c) + 2, gh = Math.ceil(h / c) + 2, G = new Float64Array(gw * gh);
  for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) { const r = Math.sin(i * 12.9898 + j * 78.233 + seed * 1.7) * 43758.5453; G[j * gw + i] = r - Math.floor(r); }
  const v = new Uint8ClampedArray(w * h);
  for (let y = 0; y < h; y++) { const fy = y / c, j = Math.floor(fy), ty = fy - j;
    for (let x = 0; x < w; x++) { const fx = x / c, i = Math.floor(fx), tx = fx - i, a = G[j * gw + i], b = G[j * gw + i + 1], cc2 = G[(j + 1) * gw + i], d = G[(j + 1) * gw + i + 1];
      const n = (a * (1 - tx) + b * tx) * (1 - ty) + (cc2 * (1 - tx) + d * tx) * ty; v[y * w + x] = Math.max(0, Math.min(255, Math.round((n - 0.5) * 2.2 * 255 + 128))); } }
  coNoise.k = key; coNoise.v = v; return v;
}
function coEdge(cut, co) {
  const w = Math.max(2, Math.round(OW / 4)), h = Math.max(2, Math.round(OH / 4)), a = cardSize(cardCv('coeA'), w, h), b = cardSize(cardCv('coeB'), w, h);
  a.drawImage(cut, 0, 0, w, h); b.filter = `blur(${Math.max(0.5, co.ew / 4 * 0.9).toFixed(2)}px)`; b.drawImage(a.canvas, 0, 0); b.filter = 'none';
  const d = b.getImageData(0, 0, w, h), n = co.edge === 'splatter' ? coNoise(w, h, co.eseed || 1) : null, cc = hexRGB(co.ecol || '#ffffff');
  for (let i = 0, p = 0; p < w * h; p++, i += 4) { const v = d.data[i + 3], on = n ? v * n[p] / 255 > CO_EDGE_T : v > 10;
    d.data[i] = cc[0]; d.data[i + 1] = cc[1]; d.data[i + 2] = cc[2]; d.data[i + 3] = on ? 255 : 0; }
  b.putImageData(d, 0, 0); return b.canvas;
}
function coDraw(i, r, g, s, rc) {
  const co = coOf(rc), url = rc.bgr && rc.bgr.on && bgrUrl(r.e, rc.bgr), cl = claims.get(String(i)); if (!url || !(cl && vok(cl.p.v))) return false;
  const mv = matteEl(url); syncMatte(mv, cl.p.v.currentTime, S.playing, cl.p.v.playbackRate); if (mv.readyState < 2) return false;
  const N = Math.max(1, Math.round(s.L)), k = clamp(Math.round(g - s.clipF0), 0, N - 1), R = coRevealK(s, co), kk = W / OW;
  const pic = cardCv('copic'); if (pic.width !== W || pic.height !== H) { pic.width = W; pic.height = H; }
  const keepT = sctx.getTransform(), keepA = sctx.globalAlpha;
  COFULL = true; try { withTmp(() => { sctx.fillStyle = '#000'; sctx.fillRect(0, 0, W, H); sctx.translate(W / 2, H / 2); drawLayout(i, r, g); }, pic); } finally { COFULL = false; }
  sctx.setTransform(keepT); sctx.globalAlpha = keepA;
  if (R >= 0 && k >= R) {                              // revealed: the real shot (+ the flash)
    sctx.drawImage(pic, -W / 2, -H / 2, W, H); const fl = k === R ? 0.85 : k === R + 1 ? 0.45 : 0;
    if (fl) { sctx.fillStyle = `rgba(255,255,255,${fl})`; sctx.fillRect(-W / 2, -H / 2, W, H); } return true; }
  if (co.behind === 'shot') sctx.drawImage(pic, -W / 2, -H / 2, W, H);           // Depth: the shot itself
  else if (co.behind === 'blur' || co.behind === 'dim') {
    if (co.behind === 'blur') { const sw = Math.max(2, Math.floor(Math.floor(OW / 8) * 2 / 2)), sh = Math.max(2, Math.floor(Math.floor(OH / 8) * 2 / 2)), a = cardCv('cobs1'), b = cardCv('cobs2');
      cardSize(a, sw, sh).drawImage(pic, 0, 0, sw, sh); const gb = cardSize(b, sw, sh); gb.filter = 'blur(3px)'; gb.drawImage(a, 0, 0); gb.filter = 'none'; sctx.drawImage(b, -W / 2, -H / 2, W, H); }
    else sctx.drawImage(pic, -W / 2, -H / 2, W, H);
    sctx.fillStyle = `rgba(0,0,0,${co.behind === 'blur' ? 0.45 : 0.65})`; sctx.fillRect(-W / 2, -H / 2, W, H);
  } else { sctx.fillStyle = co.behind === 'black' ? '#000' : co.bcol; sctx.fillRect(-W / 2, -H / 2, W, H); }
  const cut = bgrCompose(W, H, (cx, el) => drawFitCtx(cx, el, r.c.fill, 0, 0, W, H, tfOff(rc.tf)), cl.p.v, mv, rc.bgr, W / OW, null);
  const lay = cardSize(cardCv('colay'), W, H), cc = cardSize(cardCv('cocut'), W, H);
  cc.drawImage(cut, 0, 0); if (co.look === 'sil') { cc.globalCompositeOperation = 'source-in'; cc.fillStyle = co.col; cc.fillRect(0, 0, W, H); cc.globalCompositeOperation = 'source-over'; }
  if (co.gs > 0.3) { const gl = cardSize(cardCv('coglow'), W, H); gl.filter = `blur(${(co.gs * kk).toFixed(2)}px)`; gl.drawImage(cc.canvas, 0, 0); gl.drawImage(cc.canvas, 0, 0); gl.filter = 'none';
    gl.globalCompositeOperation = 'source-in'; gl.fillStyle = co.gcol; gl.fillRect(0, 0, W, H); lay.drawImage(gl.canvas, 0, 0); }
  if (co.edge && co.edge !== 'none') lay.drawImage(coEdge(cc.canvas, co), 0, 0, W, H);           // outline / splatter under the subject
  lay.drawImage(cc.canvas, 0, 0);
  { const bh = goBehindPic(g); if (bh) sctx.drawImage(bh, -W / 2, -H / 2, W, H); }        // Depth: layers behind the subject
  const mo = moOn(rc.mo) ? rc.mo : null, M = mo ? moSer(rc, mo, N, { x0: 0, y0: 0, x1: OW, y1: OH }) : null;
  sctx.save();
  if (M) { if (M.op[k] <= 0.001) { sctx.restore(); return true; } sctx.globalAlpha *= M.op[k]; sctx.translate(M.dx[k] * kk, M.dy[k] * kk); if (M.rot[k]) sctx.rotate(M.rot[k] * Math.PI / 180);
    const zx = M.sc[k] * M.sx[k], zy = M.sc[k] * M.sy[k]; if (zx !== 1 || zy !== 1) sctx.scale(zx, zy); }
  sctx.drawImage(lay.canvas, -W / 2, -H / 2, W, H); sctx.restore(); return true;
}
function drawSection(i, t, ox, oy) {
  const s = S.sections[i], r = readyOf(s);
  const shown = r && (r.tri ? r.tri.some((pp, j) => { const cl = pp && claims.get(i + ':' + j); return cl && vpic(cl.p); })
                            : (cl => cl && vpic(cl.p))(claims.get(String(i))));
  const g = Math.floor((t - S.a) * FPS + 1e-6), kf = g - s.clipF0, fx = shown && cutFxOn(recOf(s)), lf = shown && lfxOn(recOf(s)), gd = shown && bsGradeOn(recOf(s));
  const drawMain = () => {                       // the cut's own picture, with its Animation (slide / scale / turn / fade over black)
    { const rc = recOf(s); if (coOn(rc) && !r.tri && coDraw(i, r, g, s, rc)) return; }
    { const rc = recOf(s), cb = cardBox(rc);
      if (cb) { const pic = cardCv('pic'); if (pic.width !== W || pic.height !== H) { pic.width = W; pic.height = H; }
        const keepT = sctx.getTransform(), keepA = sctx.globalAlpha;
        withTmp(() => { sctx.fillStyle = '#000'; sctx.fillRect(0, 0, W, H); sctx.translate(W / 2, H / 2); applyTransform(s, g); drawLayout(i, r, g); }, pic);
        sctx.setTransform(keepT); sctx.globalAlpha = keepA;      // (withTmp resets the stage's transform)
        const hm = !(rc && moOn(rc.mo)) && mangaHold(s), mo = rc && moOn(rc.mo) ? rc.mo : hm, bx = { x0: cb.x0, y0: cb.y0, x1: cb.x1, y1: cb.y1 };
        const M = mo ? moSer(rc, mo, Math.max(1, Math.round(s.L)), bx) : null, k = clamp(Math.round(g - s.clipF0), 0, Math.max(1, Math.round(s.L)) - 1);
        cardRec3d.s = s; cardDraw(rc, pic, M, k); return; } }
    const rc = recOf(s), vm = vcamMo(s, rc), hm = !vm && mangaHold(s), M = vm ? moSer(rc || s, vm, Math.max(1, Math.round(s.L)), { x0: 0, y0: 0, x1: OW, y1: OH }) : hm ? moSer(hm, hm, Math.max(1, Math.round(s.L)), { x0: 0, y0: 0, x1: OW, y1: OH }) : null, k = M ? clamp(Math.round(kf), 0, M.op.length - 1) : 0;
    if (M && M.op[k] <= 0.001) return;
    sctx.save();
    // a moving picture is the WHOLE picture (the clip at its fill size, times the zoom): moving or zooming it shows the rest of it,
    // never a frame-sized cut-out of it with black around (the renderer builds the same picture: bs_free_picture)
    const free = !!M && !r.tri && !(rc && rc.bgr && rc.bgr.on);
    const Kb = M && free && (vm || hm) && (vm || hm).blur && !S.fxLite ? ovMbK(M, OW, OH) : 1;      // Motion blur: Kb moments inside the frame, averaged (= the render)
    const a0 = sctx.globalAlpha, T0 = sctx.getTransform();
    for (let q = 0; q < Kb; q++) {
      const kq = Kb > 1 ? clamp(k + OV_MB_A * (q / (Kb - 1) - 0.5), 0, M.op.length - 1) : k, V = A => Kb > 1 ? moAt(A, kq) : A[k];
      if (q) { sctx.restore(); sctx.save(); sctx.setTransform(T0); }
      sctx.globalAlpha = a0 / (q + 1);
      if (M) { const kk = W / OW; sctx.globalAlpha *= V(M.op); sctx.translate(V(M.dx) * kk, V(M.dy) * kk); const rr = V(M.rot); if (rr) sctx.rotate(rr * Math.PI / 180); { const zx = V(M.sc) * (M.sx ? V(M.sx) : 1), zy = V(M.sc) * (M.sy ? V(M.sy) : 1); if (zx !== 1 || zy !== 1) sctx.scale(zx, zy); }
        if (!free) { sctx.beginPath(); sctx.rect(-W / 2, -H / 2, W, H); sctx.clip(); } }
      applyTransform(s, g); FREEPIC = free; try { drawLayout(i, r, g); } finally { FREEPIC = false; }
    }
    sctx.restore();
  };
  let src = null;
  if (fx || lf || gd) {                         // the cut with its own Effects / Colour, drawn once into a scratch canvas
    withTmp(() => { sctx.fillStyle = '#000'; sctx.fillRect(0, 0, W, H); sctx.translate(W / 2, H / 2);
      drawMain(); drawOverlays(s, g); }, cutC);
    if (gd) bsGradeApply(cutC, recOf(s).grade);  // Colour (wheels, curves, HSL secondary) on the finished cut, then the Looks and effects (= the render)
    if (lf) bsLfx(cutC, lf, kf);                // Looks first, then the cut's own effects (= the render)
    if (fx) applyCutFx(cutC, s, kf, fx); src = cutC;
  }
  const cam = shown ? camAt(s, g) : null;
  const paint = () => {
    // per cut: only the transition moves (Zoom Punch, Slow-mo...); the beat thumps come at the very end (drawStage)
    const { z, mb: mbT } = pulseAt(s, g, true);
    let mb = Math.max(mbT, fx && fx.zblur ? cutZBlur(s, kf, fx.zblur) : 0);
    if (mb > 0 && S.fxLite) { fxSkipped = true; mb = 0; }
    const K = mb > 0 ? 8 : 1;                   // zoom blur: average of 8 copies zoomed in towards the centre
    for (let j = 0; j < K; j++) {
      const zz = K > 1 ? z / (1 - mb * j / (K - 1)) : z;
      sctx.save(); sctx.globalAlpha = 1 / (j + 1); sctx.translate(W / 2, H / 2); sctx.scale(zz, zz);
      if (src) sctx.drawImage(src, -W / 2, -H / 2, W, H);
      else { drawMain(); drawOverlays(s, g); }
      sctx.restore();
    }
    sctx.globalAlpha = 1;
  };
  const camC = cam ? camCv('pic') : null;
  if (cam) { if (camC.width !== W || camC.height !== H) { camC.width = W; camC.height = H; }
    withTmp(() => { sctx.fillStyle = '#000'; sctx.fillRect(0, 0, W, H); paint(); }, camC); }      // the finished cut, then the camera move on it
  sctx.save(); sctx.translate(ox, oy);
  sctx.beginPath(); sctx.rect(0, 0, W, H); sctx.clip();
  sctx.fillStyle = '#000'; sctx.fillRect(0, 0, W, H);
  if (shown) {
    if (cam) camDraw(camC, cam); else paint();
  } else {
    const mi = macroIdx(s.mid), m = S.macros[mi], rc = S.cut[s.key], e = rc && S.binById[rc.b];
    sctx.fillStyle = m ? m.color : '#6b6a66'; sctx.globalAlpha = .16; sctx.fillRect(0, 0, W, H); sctx.globalAlpha = 1;
    sctx.textAlign = 'center';
    sctx.fillStyle = m ? m.color : '#9a9892'; sctx.font = '700 44px Segoe UI, system-ui, sans-serif';
    const k = m ? S.sections.filter((x, j) => j <= i && x.mid === s.mid).length : i + 1;
    const secLen = ((s.f1 - s.f0) / FPS).toFixed(1).replace(/\.0$/, '');
    if (S.scaffold && !e) {                               // template placeholder
      sctx.strokeStyle = ACC; sctx.lineWidth = 2; sctx.setLineDash([10, 8]); sctx.beginPath(); sctx.roundRect(W * 0.2, H * 0.2, W * 0.6, H * 0.6, 22); sctx.stroke(); sctx.setLineDash([]);
      sctx.fillStyle = '#f4f3fa'; sctx.font = '650 34px Segoe UI, system-ui, sans-serif'; sctx.fillText(T('Drop video here'), W / 2, H / 2 - 8);
      sctx.fillStyle = ACC; sctx.font = '600 20px Segoe UI, system-ui, sans-serif'; sctx.fillText(`${secLen}s cut  ·  placeholder ${i + 1} of ${S.sections.length}`, W / 2, H / 2 + 28);
    } else {
    sctx.fillText(m ? macroName(mi) : '', W / 2, H / 2 - 14);
    sctx.fillStyle = '#c9c6bf'; sctx.font = '22px Segoe UI, system-ui, sans-serif';
    sctx.fillText(`${T('cut')} ${k}  ·  ` + (e ? (e.status === 'error' ? T('upload failed') : T('loading…')) : (S.phase === 'structure' ? T('clips come in step 2') : T('no video yet'))), W / 2, H / 2 + 26);
    }
  }
  sctx.restore();
}
/* ------------------------------------------------------------- the thumps, on the finished frame (= the render's beat_thumps) */
