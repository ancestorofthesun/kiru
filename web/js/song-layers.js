/* =====================================================================================
   STEP 3 - OVERLAYS: song-wide Text / PNG layers. Same text engine + animation maths as the Timeline
   (imRenderText + txaMotion / txaLook), drawn after the cuts + transitions and before the thumps.
   ===================================================================================== */
S.govs = []; S.govSel = 0; S.vo = [];
const GO_ANIM = { in: [['none', 'None', '&#10672;'], ['fade', 'Fade', '&#9680;'], ['slideup', 'Slide Up', '&#8673;'], ['pop', 'Bounce', '&#10042;']],
  out: [['none', 'None', '&#10672;'], ['fadeout', 'Fade', '&#9681;'], ['slidedown', 'Slide Down', '&#8675;']],
  loop: [['none', 'None', '&#10672;'], ['pulse', 'Pulse', '&#9825;'], ['flicker', 'Flicker', '&#9889;']] };
const GOPIC = new Map();
const goTotal = () => S.sections.length ? S.sections[S.sections.length - 1].f1 : 0;
/* a VIDEO from the bin as a layer over the whole edit (a nested project imported as an overlay): its own muted player,
   kept on the layer's clock, drawn into a canvas that the layer code then treats like a picture */
const GOVID = new Map();
const goIsVid = o => { const e = !o.t && S.binById[o.lid]; return !!(e && ready(e) && (e.kind === 'video' || e.kind === 'gif')); };
function goVid(o) {
  const e = S.binById[o.lid]; let p = GOVID.get(o.lid);
  if (!p || p.url !== e.url) { if (p) { try { p.v.pause(); p.v.removeAttribute('src'); p.v.load(); } catch (er) {} }
    const v = document.createElement('video'); v.muted = true; v.preload = 'auto'; v.playsInline = true; v.src = e.url;
    const cv = document.createElement('canvas'); cv.width = Math.max(2, e.w || 16); cv.height = Math.max(2, e.h || 16);
    p = { cv, tw: cv.width, th: cv.height, n: 0, pre: [], key: 'vid:' + o.lid, v, vid: true, ok: false, url: e.url, at: -1 }; GOVID.set(o.lid, p); }
  return p;
}
function goVidSync(o, g) {
  const e = S.binById[o.lid], p = goVid(o), v = p.v, want = (g - o.f0) / FPS, on = !o.hide && g >= o.f0 && g < o.f1 && want <= (e.dur || 1e9) + 0.05;
  if (!on) { p.ok = false; if (!v.paused) v.pause(); return; }
  if (S.playing) { if (v.paused) { if (Math.abs(v.currentTime - want) > 0.08) v.currentTime = want; v.play().catch(() => {}); } else if (Math.abs(v.currentTime - want) > 0.25) v.currentTime = want; }
  else { if (!v.paused) v.pause(); if (Math.abs(v.currentTime - want) > 0.4 / FPS && !v.seeking) v.currentTime = Math.max(0, want); }
  if (v.readyState >= 2) { try { p.cv.getContext('2d').drawImage(v, 0, 0, p.cv.width, p.cv.height); p.ok = true; } catch (er) {} }
}
function goPic(o) {               // a picture layer's image, drawn once into a canvas (capped at 2048 px)
  if (goIsVid(o)) return goVid(o);
  const e = S.binById[o.lid]; if (!e || !e.full || !e.full.complete || !e.full.naturalWidth) return null;
  const key = o.lid + ':' + e.full.naturalWidth;
  let p = GOPIC.get(key);
  if (!p) {
    const k = Math.min(1, 2048 / Math.max(e.full.naturalWidth, e.full.naturalHeight)), cv = document.createElement('canvas');
    cv.width = Math.max(2, Math.round(e.full.naturalWidth * k)); cv.height = Math.max(2, Math.round(e.full.naturalHeight * k));
    cv.getContext('2d').drawImage(e.full, 0, 0, cv.width, cv.height);
    p = { cv, tw: cv.width, th: cv.height, n: 0, pre: [], key: 'pic:' + key }; GOPIC.set(key, p);
  }
  return p;
}
function goClip(o, plan) {        // the layer as a Timeline-style clip, so the Timeline's text drawing + maths apply as is
  const c = { anim: o.anim, dur: Math.max(2, o.f1 - o.f0), p: { pos: [o.x, o.y], scale: o.scale, rot: 0, opacity: o.op, blend: 'normal' }, kf: {} };
  if (o.t) c.text = o.t; else { c.pic = goPic(o); if (!c.pic || (c.pic.vid && !c.pic.ok && !plan)) return null; }
  if (moOn(o.mo)) { c.mo = o.mo; return moClip(c, OW, OH, o); }
  return c;
}
/* Depth: the layers set "behind the subject", drawn on their own picture (the cut's cut-out puts it between its background and subject) */
function goBehindPic(g) {
  const L = S.govs.filter(o => o.behind && !o.hide && g >= o.f0 && g < o.f1); if (!L.length) return null;
  const cv = cardSize(cardCv('gobeh'), W, H).canvas, x = cv.getContext('2d'); x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, W, H);
  for (const o of L) { if (goIsVid(o)) goVidSync(o, g); const c = goClip(o); if (c) tlDrawText(x, c, g - o.f0, W / OW); }
  x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = 'source-over'; x.filter = 'none';
  return cv;
}
function drawGovs(g) {
  if (!S.govs.length) return;
  const k = W / OW;
  for (const o of S.govs) {
    if (goIsVid(o)) goVidSync(o, g);
    if (o.hide || o.behind || g < o.f0 || g >= o.f1) continue;
    const c = goClip(o); if (c) tlDrawText(sctx, c, g - o.f0, k);
  }
  sctx.setTransform(1, 0, 0, 1, 0, 0); sctx.globalAlpha = 1; sctx.globalCompositeOperation = 'source-over'; sctx.filter = 'none';
}
const goName = o => o.t ? (o.t.text.split('\n')[0] || 'Text').slice(0, 40) : ((S.binById[o.lid] || {}).name || 'Picture');
function goQuad(o, g) { const c = goClip(o); return c ? tlTxQuad(c, clamp(g - o.f0, 0, c.dur - 1)) : null; }
function drawGovBoxes() {
  if (S.phase !== 'overlays') return;
  const o = S.govs[S.govSel], g = Math.floor((S.t - S.a) * FPS + 1e-6); if (!o || g < o.f0 || g >= o.f1) return;
  const q = goQuad(o, g); if (!q) return;
  const k = W / OW; sctx.setTransform(1, 0, 0, 1, 0, 0);
  sctx.strokeStyle = ACC; sctx.lineWidth = 2; sctx.beginPath(); q.forEach(([x, y], i) => i ? sctx.lineTo(x * k, y * k) : sctx.moveTo(x * k, y * k)); sctx.closePath(); sctx.stroke();
  sctx.fillStyle = ACC; sctx.fillRect(q[2][0] * k - 6, q[2][1] * k - 6, 12, 12);
}
const inQuad = (q, x, y) => { let c = false; for (let i = 0, j = 3; i < 4; j = i++) { const [xi, yi] = q[i], [xj, yj] = q[j];
  if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; };
function goHit(ev) {
  if (S.phase !== 'overlays') return null;
  const r = stage.getBoundingClientRect(), x = (ev.clientX - r.left) / r.width * OW, y = (ev.clientY - r.top) / r.height * OH, tol = 10 / r.width * OW;
  const g = Math.floor((S.t - S.a) * FPS + 1e-6), sel = S.govs[S.govSel];
  if (sel && g >= sel.f0 && g < sel.f1) { const q = goQuad(sel, g); if (q && Math.hypot(x - q[2][0], y - q[2][1]) < tol * 1.6) return { j: S.govSel, mode: 'size', x, y }; }
  for (let j = S.govs.length - 1; j >= 0; j--) {
    const o = S.govs[j]; if (o.hide || g < o.f0 || g >= o.f1) continue;
    const q = goQuad(o, g); if (q && inQuad(q, x, y)) return { j, mode: 'move', x, y };
  }
  return null;
}
stageOn('pointerdown', ev => {
  const h = goHit(ev); if (!h) return;
  ev.preventDefault(); ev.stopImmediatePropagation(); stage.setPointerCapture(ev.pointerId); pause();
  if (scLocked() && S.govs[h.j].tpl) { S.govSel = h.j; renderOverlaysPanel(); toast('This text sits where the template put it. Type your own words on the right, or click <b>Unlock Timing</b> to move it.', 'ok'); return; }
  const o = S.govs[h.j]; S.govSel = h.j; S.goDrag = { ...h, x0: o.x, y0: o.y, s0: o.scale, d0: Math.hypot(h.x - o.x, h.y - o.y) || 1 }; renderOverlaysPanel();
}, true);
stageOn('pointermove', ev => {
  if (S.phase !== 'overlays') return;
  const d = S.goDrag;
  if (!d) { const h = goHit(ev); if (h) stage.style.cursor = h.mode === 'size' ? 'nwse-resize' : 'move'; return; }
  const r = stage.getBoundingClientRect(), x = (ev.clientX - r.left) / r.width * OW, y = (ev.clientY - r.top) / r.height * OH, o = S.govs[d.j];
  if (d.mode === 'move') { o.x = Math.round(d.x0 + x - d.x); o.y = Math.round(d.y0 + y - d.y); }
  else o.scale = clamp(Math.round(d.s0 * Math.hypot(x - o.x, y - o.y) / d.d0), 5, 400);
  paintGoCard(true);
}, true);
stageOn('pointerup', () => { if (S.goDrag) { S.goDrag = null; renderOverlaysPanel(); } }, true);
/* strip bars: when each layer is on screen */
let goStripRects = [];
function drawGovStrip(X, w, top, bh) {
  goStripRects = [];
  const lanes = Math.max(1, Math.min(6, S.govs.length)), lh = Math.min(14, (bh - top - 6) / lanes);
  S.govs.forEach((o, j) => {
    const a = X(S.a + o.f0 / FPS), b = X(S.a + o.f1 / FPS); if (b < 0 || a > w) return;
    const y = bh - 4 - (j % lanes + 1) * lh, on = j === S.govSel;
    dctx.fillStyle = on ? ACC : o.t ? 'rgba(255,255,255,.75)' : 'rgba(140,200,255,.8)'; dctx.globalAlpha = o.hide ? .35 : 1;
    dctx.fillRect(a, y, Math.max(3, b - a), lh - 2); dctx.globalAlpha = 1;
    if (b - a > 40) { dctx.fillStyle = '#111'; dctx.font = '600 10px Segoe UI, sans-serif'; dctx.textAlign = 'left';
      dctx.save(); dctx.beginPath(); dctx.rect(a, y, b - a, lh); dctx.clip(); dctx.fillText((o.t ? 'T ' : '▣ ') + goName(o), a + 4, y + lh - 4); dctx.restore(); }
    goStripRects.push({ j, x0: a, x1: Math.max(a + 3, b), y0: y, y1: y + lh - 2 });
  });
}
function govStripHit(x, y) { for (let i = goStripRects.length - 1; i >= 0; i--) { const r = goStripRects[i]; if (x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1) return r.j; } return null; }
/* --- panel */
function goDefaultsText() {
  return { text: 'Your text', font: 'Arial Black', size: Math.round(Math.min(OW, OH) / 9), bold: true, italic: false, color: '#ffffff', align: 'center', lh: 1.15,
    ol: { on: false, w: 6, color: '#000000', pos: 'outside' }, sh: { on: true, x: 0, y: 6, blur: 14, color: '#000000', op: 55 }, gl: { on: false, size: 28, str: 3, color: '#3cf0ff' } };
}
function goNew(extra) {
  const T = goTotal(), g = clamp(Math.floor((S.t - S.a) * FPS + 1e-6), 0, Math.max(0, T - 2));
  let f0 = g, f1 = Math.min(T, g + 3 * FPS); if (f1 - f0 < FPS / 2) { f1 = T; f0 = Math.max(0, T - 3 * FPS); }
  const o = Object.assign({ f0, f1, x: Math.round(OW / 2), y: Math.round(OH / 2), scale: 100, op: 100, hide: false,
    anim: { in: { type: 'fade', dur: 0.3 }, out: { type: 'fadeout', dur: 0.3 }, loop: { type: 'none', dur: 0.5 } } }, extra);
  S.govs.push(o); S.govSel = S.govs.length - 1; renderOverlaysPanel();
  if (!(S.t >= S.a + f0 / FPS && S.t < S.a + f1 / FPS)) seek(S.a + (f0 + Math.min(15, (f1 - f0) / 2)) / FPS);
  return o;
}
$('#go-add-text').onclick = () => { goNew({ t: goDefaultsText() }); const ta = $('#go-t-text'); ta.focus(); ta.select(); };
function goAddPic(lid) {
  const e = S.binById[lid]; if (!e) return;
  const w = e.w || (e.full && e.full.naturalWidth) || 400;
  goNew({ lid, scale: clamp(Math.round(OW * 0.3 / Math.min(w, 2048) * 100), 5, 400) });
}
$('#go-add-png').onclick = () => { const v = $('#go-pick').value; if (v) goAddPic(v); };
$('#go-up').onclick = () => $('#go-file').click();
$('#go-file').onchange = ev => { const f = ev.target.files[0]; ev.target.value = ''; if (!f) return; const e = addToBin(f); refreshClipUI();
  if (e) { const wait = () => { if (e.status === 'ready' && e.full && e.full.complete) { goAddPic(e.lid); } else if (e.status !== 'error') setTimeout(wait, 300); }; wait(); } };
function renderOverlaysPanel() {
  if (S.phase !== 'overlays') return;
  const T = goTotal();
  $('#go-summary').textContent = S.govs.length ? `${S.govs.length} layer${S.govs.length > 1 ? 's' : ''}` : 'no layers yet';
  const pics = S.bin.filter(e => ready(e) && e.kind === 'photo');
  const pv = $('#go-pick').value;
  $('#go-pick').innerHTML = pics.length ? pics.map(e => `<option value="${e.lid}">${esc(e.name)}</option>`).join('') : '<option value="">(no pictures in the bin)</option>';
  if (pics.some(e => e.lid === pv)) $('#go-pick').value = pv;
  $('#go-add-png').disabled = !pics.length;
  $('#go-list').innerHTML = S.govs.map((o, j) => `<div class="crow3${j === S.govSel ? ' sel' : ''}" data-j="${j}"><span class="nm">${o.t ? '<b style="font-family:Georgia,serif">T</b>' : '&#9635;'} ${esc(goName(o))}</span>` +
    `<span class="sub">${fmt2(o.f0 / FPS)} &ndash; ${fmt2(o.f1 / FPS)}</span>` +
    `<span class="tags">${['in', 'loop', 'out'].map(k => o.anim[k].type !== 'none' ? `<span class="tag">${k === 'loop' ? '&#8635; ' : ''}${(GO_ANIM[k].find(x => x[0] === o.anim[k].type) || ['', ''])[1]}${k === 'in' ? ' in' : k === 'out' ? ' out' : ''}</span>` : '').join('')}</span>` +
    `<label class="chk" title="Show / hide"><input type="checkbox" class="go-show"${o.hide ? '' : ' checked'}> show</label></div>`).join('') ||
    '<div class="sub" style="padding:8px">Add a text or a picture. It goes where the playhead is.</div>';
  S.govSel = clamp(S.govSel, 0, Math.max(0, S.govs.length - 1));
  $('#go-card').classList.toggle('hidden', !S.govs.length);
  if (S.govs.length) paintGoCard();
  ['#go-f0', '#go-f1'].forEach(q => { $(q).max = T; });
}
function paintGoCard(live) {
  const o = S.govs[S.govSel]; if (!o) return;
  const set = (id, v, lab) => { const el = $(id); if (document.activeElement !== el) { if (el.type === 'checkbox') el.checked = !!v; else el.value = v; } if (lab != null && $(id + '-v')) $(id + '-v').textContent = lab; };
  $('#go-name').textContent = (o.t ? 'Text: ' : goIsVid(o) ? 'Video: ' : 'Picture: ') + goName(o);
  $('#go-card').classList.toggle('tpl-locked', scLocked() && !!o.tpl);
  $('#go-tplnote').classList.toggle('hidden', !(S.scaffold && o.tpl));
  if (S.scaffold && o.tpl) $('#go-tplnote').innerHTML = (scLocked() ? '&#128274; Template text: placement, timing and animation are locked. ' : 'Template text. ') + (o.wmk ? '<b>This is the editor\u2019s watermark</b> (small, in one place for most of the edit): put your own name here. ' : '') + (o.ref ? `The reference said <b>\u201c${esc(o.ref)}\u201d</b>. ` : '') + 'Type your own words below.';
  $('#go-len').textContent = `${((o.f1 - o.f0) / FPS).toFixed(2)}s on screen`;
  set('#go-f0', o.f0, fmt2(o.f0 / FPS)); set('#go-f1', o.f1, fmt2(o.f1 / FPS));
  $('#go-x').max = OW; $('#go-y').max = OH;
  set('#go-x', o.x, o.x); set('#go-y', o.y, o.y); set('#go-scale', o.scale, o.scale + '%'); set('#go-op', o.op, o.op + '%'); $('#go-depth').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === (o.behind ? 'behind' : 'front')));
  $('#go-text').classList.toggle('hidden', !o.t);
  if (o.t) {
    const t = o.t;
    if (!$('#go-t-font').options.length) $('#go-t-font').innerHTML = IM_FONTS.map(f => `<option value="${f}" style="font-family:'${f}'">${f}</option>`).join('');
    set('#go-t-text', t.text); set('#go-t-font', t.font); set('#go-t-size', t.size, t.size + 'px'); set('#go-t-color', t.color); set('#go-t-bold', t.bold); set('#go-t-italic', t.italic);
    $('#go-t-align').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.a === t.align));
    set('#go-t-ol-on', t.ol.on); set('#go-t-ol-w', t.ol.w, t.ol.w + 'px'); set('#go-t-ol-c', t.ol.color);
    set('#go-t-sh-on', t.sh.on); set('#go-t-sh-x', t.sh.x, t.sh.x + 'px'); set('#go-t-sh-y', t.sh.y, t.sh.y + 'px'); set('#go-t-sh-b', t.sh.blur, t.sh.blur + 'px'); set('#go-t-sh-op', t.sh.op, t.sh.op + '%'); set('#go-t-sh-c', t.sh.color);
    set('#go-t-gl-on', t.gl.on); set('#go-t-gl-s', t.gl.size, t.gl.size + 'px'); set('#go-t-gl-k', t.gl.str, t.gl.str); set('#go-t-gl-c', t.gl.color);
    $('#go-t-ol-tag').classList.toggle('hidden', !t.ol.on); $('#go-t-sh-tag').classList.toggle('hidden', !t.sh.on); $('#go-t-gl-tag').classList.toggle('hidden', !t.gl.on); txProPaint('go-t', t);
  }
  if (live) return;
  moPaint('go', o.mo);
  const L = (o.f1 - o.f0) / FPS, [din, dout] = txaDurs(o.anim, L);
  $('#go-anim').innerHTML = ['in', 'out', 'loop'].map(sl => {
    const cur = o.anim[sl], eff = sl === 'in' ? din : sl === 'out' ? dout : cur.dur;
    return `<div><div class="sub" style="margin-bottom:4px"><b>${{ in: 'In (entrance)', out: 'Out (exit)', loop: 'Loop (continuous)' }[sl]}</b></div>` +
      `<div class="tl-agrid">${GO_ANIM[sl].map(([k, n, ic]) => `<button data-sl="${sl}" data-p="${k}" class="${k === cur.type ? 'on' : ''}"><b>${ic}</b>${n}</button>`).join('')}</div>` +
      (cur.type !== 'none' ? `<div class="srow" style="margin-top:6px"><span class="sl">${sl === 'loop' ? 'Cycle' : 'Duration'}</span><input type="range" data-dur="${sl}" min="0.1" max="2" step="0.05" value="${cur.dur}">` +
        `<span class="val">${cur.dur.toFixed(2)}s${Math.abs(eff - cur.dur) > 0.004 ? ` (${eff.toFixed(2)})` : ''}</span></div>` : '') + '</div>';
  }).join('');
}
$('#go-list').addEventListener('click', e => {
  const row = e.target.closest('[data-j]'); if (!row) return;
  const j = +row.dataset.j, o = S.govs[j];
  if (e.target.classList.contains('go-show')) { o.hide = !e.target.checked; renderOverlaysPanel(); return; }
  S.govSel = j; renderOverlaysPanel();
  if (!(S.t >= S.a + o.f0 / FPS && S.t < S.a + o.f1 / FPS)) seek(S.a + (o.f0 + Math.min(15, (o.f1 - o.f0) / 2)) / FPS);
});
const goSel = () => S.govs[S.govSel];
$('#go-f0').addEventListener('input', e => { const o = goSel(); if (!o) return; o.f0 = clamp(+e.target.value, 0, o.f1 - 2); paintGoCard(); seek(S.a + o.f0 / FPS); });
$('#go-f1').addEventListener('input', e => { const o = goSel(); if (!o) return; o.f1 = clamp(+e.target.value, o.f0 + 2, goTotal()); paintGoCard(); seek(S.a + (o.f1 - 1) / FPS); });
['#go-f0', '#go-f1'].forEach(q => $(q).addEventListener('change', () => renderOverlaysPanel()));
$('#go-in-ph').onclick = () => { const o = goSel(); if (!o) return; o.f0 = clamp(Math.floor((S.t - S.a) * FPS + 1e-6), 0, o.f1 - 2); renderOverlaysPanel(); };
$('#go-out-ph').onclick = () => { const o = goSel(); if (!o) return; o.f1 = clamp(Math.floor((S.t - S.a) * FPS + 1e-6) + 1, o.f0 + 2, goTotal()); renderOverlaysPanel(); };
$('#go-play').onclick = () => { const o = goSel(); if (o) playRange(Math.max(S.a, S.a + o.f0 / FPS - 0.3), S.a + o.f1 / FPS + 0.3); };
for (const [id, k] of [['#go-x', 'x'], ['#go-y', 'y'], ['#go-scale', 'scale'], ['#go-op', 'op']])
  $(id).addEventListener('input', e => { const o = goSel(); if (!o) return; o[k] = +e.target.value; paintGoCard(true); });
$('#go-del').onclick = () => { if (!goSel()) return; S.govs.splice(S.govSel, 1); S.govSel = Math.max(0, S.govSel - 1); renderOverlaysPanel(); };
$('#go-upz').onclick = () => { const j = S.govSel; if (j >= S.govs.length - 1) return; [S.govs[j], S.govs[j + 1]] = [S.govs[j + 1], S.govs[j]]; S.govSel = j + 1; renderOverlaysPanel(); };
$('#go-dnz').onclick = () => { const j = S.govSel; if (j <= 0) return; [S.govs[j], S.govs[j - 1]] = [S.govs[j - 1], S.govs[j]]; S.govSel = j - 1; renderOverlaysPanel(); };
function goTx(sel, ev, fn) {
  $(sel).addEventListener(ev, e => { const o = goSel(); if (!o || !o.t) return; fn(o.t, e.target); TLTXW.delete(o.t); paintGoCard(true); if (ev !== 'input' || sel === '#go-t-text') renderOverlaysListOnly(); });
}
function renderOverlaysListOnly() { const o = goSel(); const row = $('#go-list').querySelector(`[data-j="${S.govSel}"] .nm`); if (row && o) row.innerHTML = `${o.t ? '<b style="font-family:Georgia,serif">T</b>' : '&#9635;'} ${esc(goName(o))}`; $('#go-name').textContent = (o && o.t ? 'Text: ' : 'Picture: ') + (o ? goName(o) : ''); }

/* Depth: a layer behind the subject needs the cut-out (the subject on its own layer) on every cut it covers - turned on here
   with "The shot" behind it, so the cut looks exactly as before, only now the layer can slip in between */
function goDepthCuts(o) {
  let n = 0, miss = 0;
  for (const s of S.sections) { if (s.f1 <= o.f0 || s.f0 >= o.f1) continue; const rec = recOf(s); if (!rec || !rec.b) { miss++; continue; }
    if (!coOn(rec)) { rec.co = Object.assign(CO0(), { on: true, behind: 'shot', look: 'cut', gs: 0 }); coBgr(rec, {}); n++; }
    const e = S.binById[rec.b]; if (e && rec.bgr) bgrEnsure(e, rec.bgr); }
  return { n, miss };
}
$('#go-depth').addEventListener('click', e => { const b = e.target.closest('button'), o = goSel(); if (!b || !o) return; pushUndo();
  o.behind = b.dataset.v === 'behind'; let note = '';
  if (o.behind) { const r = goDepthCuts(o); note = r.n ? `The cut-out is now on for ${r.n} cut${r.n > 1 ? 's' : ''} under this layer (Clips &rsaquo; Cut-out, behind it: The shot) - it finds the subject the first time, then the layer slips behind them.` : 'The layer sits behind the subject of every cut it covers.';
    if (r.miss) note += ` ${r.miss} cut${r.miss > 1 ? 's have' : ' has'} no clip yet.`; }
  $('#go-depth-note').innerHTML = note; $('#go-depth-note').classList.toggle('hidden', !note);
  paintGoCard(); renderOverlaysListOnly(); if (!S.playing) renderActive && renderActive(); autosaveSoon(); });

/* the pro text controls (fill, outlines, extrude, curve, bubble) - one set of wiring for Beat Sync layers and Timeline text */
const TXPRO_D = { fill: { type: 'solid', c2: '#ffcc00', c3: null, ang: 90, tex: 'none', texc: '#000000', texo: 70, texs: 1 }, ol2: { on: false, w: 10, color: '#000000' }, ol3: { on: false, w: 8, color: '#ffffff' },
  ex: { on: false, d: 18, ang: 60, c: '#7a1020', shade: 45 }, plate: { style: 'none', color: '#ffffff', op: 100, olc: '#000000', olw: 6, pad: null, sh: 10, shc: '#000000', seed: 7 } };
const txpEns = (t, k) => (t[k] = Object.assign({}, TXPRO_D[k], t[k] || {}));
function txProPaint(p, t) {
  const g = id => $('#' + p + '-' + id); if (!g('fi-type')) return;
  const set = (id, v, lab) => { const el = g(id); if (!el) return; if (document.activeElement !== el) { if (el.type === 'checkbox') el.checked = !!v; else el.value = v; } const l = g(id + '-v'); if (l && lab != null) l.textContent = lab; };
  set('ls', t.ls || 0, (t.ls || 0) + 'px'); { const w = t.weight || (t.bold ? 700 : 400); set('wt', w, w); } set('lh', t.lh || 1.15, (+(t.lh || 1.15)).toFixed(2));
  const seg = (id, v) => g(id).querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === v));
  const f = Object.assign({}, TXPRO_D.fill, t.fill || {}), o2 = Object.assign({}, TXPRO_D.ol2, t.ol2 || {}), o3 = Object.assign({}, TXPRO_D.ol3, t.ol3 || {}), ex = Object.assign({}, TXPRO_D.ex, t.ex || {}), pl = Object.assign({}, TXPRO_D.plate, t.plate || {});
  seg('fi-type', f.type); set('fi-c2', f.c2); set('fi-mid', !!f.c3); set('fi-c3', f.c3 || '#ffffff'); set('fi-ang', f.ang, f.ang + '°'); seg('fi-tex', f.tex); set('fi-tc', f.texc); set('fi-to', f.texo, f.texo + '%'); set('fi-ts', f.texs, (+f.texs).toFixed(2) + '×');
  set('o2-on', o2.on); set('o2-w', o2.w, o2.w + 'px'); set('o2-c', o2.color); set('o3-on', o3.on); set('o3-w', o3.w, o3.w + 'px'); set('o3-c', o3.color);
  set('ex-on', ex.on); set('ex-d', ex.d, ex.d + 'px'); set('ex-a', ex.ang, ex.ang + '°'); set('ex-c', ex.c); set('ex-sh', ex.shade, ex.shade + '%');
  set('cv-arc', t.arc || 0, (t.arc || 0) + '°'); set('cv-jit', t.jit || 0, t.jit || 0);
  const pad = pl.pad != null ? pl.pad : Math.round(t.size * 0.35);
  seg('pl-st', pl.style); set('pl-c', pl.color); set('pl-oc', pl.olc); set('pl-sc', pl.shc); set('pl-op', pl.op, pl.op + '%'); set('pl-ow', pl.olw, pl.olw + 'px'); set('pl-pad', pad, pad + 'px'); set('pl-sh', pl.sh, pl.sh + 'px');
  g('fi-tag').classList.toggle('hidden', f.type === 'solid' && f.tex === 'none'); g('o2-tag').classList.toggle('hidden', !o2.on && !o3.on); g('ex-tag').classList.toggle('hidden', !ex.on);
  g('cv-tag').classList.toggle('hidden', !(t.arc || t.jit)); g('pl-tag').classList.toggle('hidden', pl.style === 'none');
}
function txProWire(p, edit) {
  { const row = (id, n, a, b, st) => $('#' + p + '-' + id) ? '' : `<div class="srow"><span class="sl">${n}</span><input type="range" id="${p}-${id}" min="${a}" max="${b}" step="${st}"><span class="val" id="${p}-${id}-v"></span></div>`;
    $('#' + p + '-size').closest('.srow').insertAdjacentHTML('afterend', row('ls', 'Letter spacing', -20, 120, 0.5) + row('wt', 'Weight', 100, 900, 100) + row('lh', 'Line spacing', 0.7, 2.5, 0.05)); }
  edit('#' + p + '-ls', 'input', (t, el) => { t.ls = +el.value; }); edit('#' + p + '-wt', 'input', (t, el) => { t.weight = +el.value; t.bold = t.weight >= 600; }); edit('#' + p + '-bold', 'change', t => { delete t.weight; });
  if (p === 'go-t') edit('#' + p + '-lh', 'input', (t, el) => { t.lh = +el.value; });
  const S_ = (id, ev, fn) => edit('#' + p + '-' + id, ev, fn);
  for (const id of ['fi-type', 'fi-tex', 'pl-st']) $('#' + p + '-' + id).addEventListener('click', e => { const b = e.target.closest('button'); if (b) b.dispatchEvent(new Event('kpick', { bubbles: true })); });
  S_('fi-type', 'kpick', (t, el) => { txpEns(t, 'fill').type = el.dataset.v; });
  S_('fi-c2', 'input', (t, el) => { const f = txpEns(t, 'fill'); f.c2 = el.value; f.type = 'grad'; });
  S_('fi-mid', 'change', (t, el) => { const f = txpEns(t, 'fill'); f.c3 = el.checked ? ($('#' + p + '-fi-c3').value || '#ffffff') : null; f.type = 'grad'; });
  S_('fi-c3', 'input', (t, el) => { const f = txpEns(t, 'fill'); f.c3 = el.value; f.type = 'grad'; });
  S_('fi-ang', 'input', (t, el) => { txpEns(t, 'fill').ang = +el.value; });
  S_('fi-tex', 'kpick', (t, el) => { txpEns(t, 'fill').tex = el.dataset.v; });
  S_('fi-tc', 'input', (t, el) => { txpEns(t, 'fill').texc = el.value; });
  S_('fi-to', 'input', (t, el) => { txpEns(t, 'fill').texo = +el.value; });
  S_('fi-ts', 'input', (t, el) => { txpEns(t, 'fill').texs = +el.value; });
  for (const k of ['o2', 'o3']) { const key = k === 'o2' ? 'ol2' : 'ol3';
    S_(k + '-on', 'change', (t, el) => { txpEns(t, key).on = el.checked; });
    S_(k + '-w', 'input', (t, el) => { const o = txpEns(t, key); o.w = +el.value; o.on = true; });
    S_(k + '-c', 'input', (t, el) => { const o = txpEns(t, key); o.color = el.value; o.on = true; }); }
  S_('ex-on', 'change', (t, el) => { txpEns(t, 'ex').on = el.checked; });
  for (const [id, k] of [['ex-d', 'd'], ['ex-a', 'ang'], ['ex-sh', 'shade']]) S_(id, 'input', (t, el) => { const o = txpEns(t, 'ex'); o[k] = +el.value; o.on = true; });
  S_('ex-c', 'input', (t, el) => { const o = txpEns(t, 'ex'); o.c = el.value; o.on = true; });
  S_('cv-arc', 'input', (t, el) => { t.arc = +el.value; });
  S_('cv-jit', 'input', (t, el) => { t.jit = +el.value; });
  S_('cv-seed', 'click', t => { t.jseed = (t.jseed || 0) + 1; if (!t.jit) t.jit = 40; });
  S_('pl-st', 'kpick', (t, el) => { txpEns(t, 'plate').style = el.dataset.v; });
  for (const [id, k] of [['pl-c', 'color'], ['pl-oc', 'olc'], ['pl-sc', 'shc']]) S_(id, 'input', (t, el) => { txpEns(t, 'plate')[k] = el.value; });
  for (const [id, k] of [['pl-op', 'op'], ['pl-ow', 'olw'], ['pl-pad', 'pad'], ['pl-sh', 'sh']]) S_(id, 'input', (t, el) => { txpEns(t, 'plate')[k] = +el.value; });
  S_('pl-seed', 'click', t => { const pl = txpEns(t, 'plate'); pl.seed = (pl.seed || 7) + 13; });
}
txProWire('go-t', goTx);
goTx('#go-t-text', 'input', (t, el) => { t.text = el.value; });
goTx('#go-t-font', 'change', (t, el) => { t.font = el.value; });
goTx('#go-t-size', 'input', (t, el) => { t.size = +el.value; });
goTx('#go-t-color', 'input', (t, el) => { t.color = el.value; });
goTx('#go-t-bold', 'change', (t, el) => { t.bold = el.checked; });
goTx('#go-t-italic', 'change', (t, el) => { t.italic = el.checked; });
goTx('#go-t-ol-on', 'change', (t, el) => { t.ol.on = el.checked; });
goTx('#go-t-ol-w', 'input', (t, el) => { t.ol.w = +el.value; t.ol.on = true; });
goTx('#go-t-ol-c', 'input', (t, el) => { t.ol.color = el.value; t.ol.on = true; });
goTx('#go-t-sh-on', 'change', (t, el) => { t.sh.on = el.checked; });
for (const [id, k] of [['x', 'x'], ['y', 'y'], ['b', 'blur'], ['op', 'op']]) goTx('#go-t-sh-' + id, 'input', (t, el) => { t.sh[k] = +el.value; t.sh.on = true; });
goTx('#go-t-sh-c', 'input', (t, el) => { t.sh.color = el.value; t.sh.on = true; });
goTx('#go-t-gl-on', 'change', (t, el) => { t.gl.on = el.checked; });
goTx('#go-t-gl-s', 'input', (t, el) => { t.gl.size = +el.value; t.gl.on = true; });
goTx('#go-t-gl-k', 'input', (t, el) => { t.gl.str = +el.value; t.gl.on = true; });
goTx('#go-t-gl-c', 'input', (t, el) => { t.gl.color = el.value; t.gl.on = true; });
$('#go-t-align').addEventListener('click', e => { const b = e.target.closest('button'), o = goSel(); if (!b || !o || !o.t) return; o.t.align = b.dataset.a; TLTXW.delete(o.t); paintGoCard(true); });
function goPreviewAnim(o, sl) {
  const L = (o.f1 - o.f0) / FPS, [din, dout] = txaDurs(o.anim, L), a = S.a + o.f0 / FPS, b = S.a + o.f1 / FPS;
  if (sl === 'in') playRange(Math.max(S.a, a - 0.25), Math.min(b, a + din + 0.5));
  else if (sl === 'out') playRange(Math.max(a, b - dout - 0.5), b + 0.15);
  else playRange(a + din, Math.min(b, a + din + 2 * o.anim.loop.dur + 0.05));
}
const TXA_PRESETS = [['Typewriter', { in: ['typewriter', 0.6], out: ['fadeout', 0.3] }], ['Word Pop', { in: ['wordpop', 0.9], out: ['fadeout', 0.3] }], ['Letter Pop', { in: ['letterpop', 0.7], out: ['shrink', 0.3] }], ['Letter Scatter', { in: ['scatter', 0.8], out: ['scatterout', 0.7] }], ['Slide Up', { in: ['slideup', 0.5], out: ['slidedown', 0.4] }],
  ['Bounce', { in: ['bounce', 0.7], out: ['shrink', 0.3] }], ['Pop', { in: ['pop', 0.45], out: ['shrink', 0.3], loop: ['pulse', 0.5] }],
  ['Glitch', { in: ['glitch', 0.5], out: ['fadeout', 0.2], loop: ['glitch', 1.2] }], ['Neon Glow', { in: ['blurin', 0.4], out: ['blurout', 0.4], loop: ['neon', 1.2], neon: true }],
  ['Flip', { in: ['flipup', 0.45], out: ['fadeout', 0.3] }], ['Float', { in: ['fade', 0.3], out: ['fadeout', 0.3], loop: ['wave', 1.6] }], ['None', {}]];
$('#go-presets').innerHTML = TXA_PRESETS.map(([n], i) => `<button data-i="${i}">${n}</button>`).join('');
$('#go-presets').onclick = e => {
  const b = e.target.closest('button'), o = goSel(); if (!b || !o) return;
  const P = TXA_PRESETS[+b.dataset.i][1];
  for (const sl of ['in', 'out', 'loop']) { const v = P[sl]; o.anim[sl] = v ? { type: v[0], dur: v[1] } : { type: 'none', dur: sl === 'loop' ? 0.5 : 0.4 }; }
  if (P.neon && o.t) { Object.assign(o.t.gl, { on: true, size: Math.max(o.t.gl.size, 34), str: Math.max(o.t.gl.str, 4) }); TLTXW.delete(o.t); }
  renderOverlaysPanel(); goPreviewAnim(o, 'in'); autosaveSoon();
};
$('#go-anim').addEventListener('click', e => {
  const b = e.target.closest('button[data-p]'), o = goSel(); if (!b || !o) return;
  const cur = o.anim[b.dataset.sl]; cur.type = b.dataset.p; if (TXA_DEF[cur.type]) cur.dur = cur.type === 'pop' ? 0.45 : cur.type === 'slideup' ? 0.5 : TXA_DEF[cur.type];
  renderOverlaysPanel(); if (cur.type !== 'none') goPreviewAnim(o, b.dataset.sl);
});
$('#go-anim').addEventListener('input', e => { const el = e.target.closest('[data-dur]'), o = goSel(); if (!el || !o) return;
  o.anim[el.dataset.dur].dur = clamp(Math.round(+el.value * 100) / 100, 0.1, 2); el.nextElementSibling.textContent = o.anim[el.dataset.dur].dur.toFixed(2) + 's'; });
$('#go-anim').addEventListener('change', e => { const el = e.target.closest('[data-dur]'), o = goSel(); if (!el || !o) return; paintGoCard(); goPreviewAnim(o, el.dataset.dur); });
/* render plan: the layer pictures exactly as the preview draws them */
function govPlan(total) {
  return S.govs.filter(o => !o.hide && o.f1 - o.f0 >= 2).map(o => {
    const c = goClip(o, true); if (!c) return null;
    const e = tlTxEnt(c), hi = c.text && !e.vid ? tlTextPlan(c).text : null;      // (a text is sent at twice its size, like the Timeline's: finer edges)
    return { ...(e.vid ? { clip: S.binById[o.lid].id } : { img: hi ? hi.img : e.cv.toDataURL('image/png') }), ss: hi ? hi.ss : undefined, w: e.cv.width, h: e.cv.height, f0: clamp(o.f0, 0, total), f1: clamp(o.f1, 0, total),
      x: o.x, y: o.y, scale: o.scale, opacity: o.op, size: o.t ? o.t.size : 100, box: [e.tw, e.th], anim: JSON.parse(JSON.stringify(o.anim)), kf: c._baked ? c.kf : undefined, mb: mbOf(c),
      tw: hi ? hi.tw : [], two: hi ? hi.two : [], n: c.anim && TXA_PICS_IN.includes(c.anim.in.type) ? TXA_SCATTER : e.n || 0, behind: !!o.behind };
  }).filter(Boolean);
}
/* ------------------------------------------------------------------ render */
/* one cut as the render plan sees it (also used by Track object, without its effects) */
function planSection(s, noFx) {
  const r = readyOf(s), rec = recOf(s);
  const o = { f0: s.f0, f1: s.f1, clip: r.e.id, clipStart: r.c.start, fill: r.c.fill, speed: r.c.speed || 1, beats: s.beatsK };
  o.vol = rec.vol == null ? 100 : rec.vol; o.mute = !!rec.mute;
  if (tfOn(rec.tf) && !r.tri) o.tf = { ...TF0(), ...rec.tf };
  if (!noFx && bsGradeOn(rec)) o.grade = { ...rec.grade, ...gradeArrays(rec.grade.w || GRW0()), lut: null };
  if (tfOff(rec.tf) && !r.tri) o.off = tfOff(rec.tf);
  const ovs = ovEffList(s).filter(v => ready(S.binById[v.lid]));
  if (ovs.length) o.ovs = ovs.map(v => { const e = S.binById[v.lid], b = ovBox(v, e), bg = v.bgr && v.bgr.on;
    if (bg && !bgrUrl(e, v.bgr)) throw new Error(`Background removal on an overlay of cut ${s.cutNo || ''} isn't ready yet. Wait for it to finish (Overlays panel), then render.`);
    return { clip: e.id, x: v.x, y: v.y, scale: v.scale, opacity: v.opacity, shadow: v.shadow || 0, fade: v.fade || 0, bgr: bg ? { ...v.bgr, bg: 'transparent' } : undefined,
      t0: v._t0 || 0, fx: v.fx && v.fx.length ? v.fx : undefined, tilt: v.tilt || undefined, ss: +v.ss || undefined, sp: +v.sp || undefined, at: ovAt(v) || undefined, win: v._win || undefined, card: ovCard(v) || undefined,
      mo: ovMoEff(v, s, b) ? moPlan(ovMoEff(v, s, b), Math.max(1, Math.round(s.L)), { in: { x0: b.x, y0: b.y, x1: b.x + b.w, y1: b.y + b.h }, out: { x0: b.x, y0: b.y, x1: b.x + b.w, y1: b.y + b.h } }, OW, OH) : undefined }; });
  const cbx = cardBox(rec), fb = cbx && !cbx.cd.free ? { x0: cbx.x0, y0: cbx.y0, x1: cbx.x1, y1: cbx.y1 } : { x0: 0, y0: 0, x1: OW, y1: OH };
  if (!noFx && coOn(rec) && !r.tri) { const co = coOf(rec); o.co = { ...co, on: true, rv: coRevealK(s, co) }; }
  if (cbx) { o.card = { ...cbx.cd };
    if (!cbx.cd.free && c3dOn(cbx.cd)) { const hm0 = !(rec && moOn(rec.mo)) && !noFx && mangaHold(s), mo0 = moOn(rec.mo) ? rec.mo : hm0, N0 = Math.max(1, Math.round(s.L));
      const M0 = mo0 ? moSer(rec, mo0, N0, fb) : null, V = c3dSeries(rec, s, M0), r2 = v => Math.round(v * 100) / 100;
      const keys = (Q) => [0, 1, 2, 3, 4, 5, 6, 7].map(c => tlKeysFrom(Q.map(f => r2(f[c])), (a, b) => Math.abs(a - b) < 0.005) || [[0, r2(Q[0][c])]]);
      o.card.q3 = { order: V.order, cards: V.cards.map(C => ({ a: C.a, c: keys(C.qp), s: keys(C.sqp) })) }; } }
  { const vm = noFx ? (moOn(rec.mo) ? rec.mo : null) : vcamMo(s, rec); if (vm) o.mo = moPlan(vm, Math.max(1, Math.round(s.L)), { in: fb, out: fb }, OW, OH); }
  if (!o.mo) { const hm = !noFx && mangaHold(s); if (hm) { o.mo = moPlan(hm, Math.max(1, Math.round(s.L)), { in: fb, out: fb }, OW, OH); } }
  if (s.curve) o.curve = { on: true, v: s.curve.v.slice(), u: curveU(s.curve).slice(), ease: s.curve.ease };
  if (r.tri && rec.layout === 'duo') { o.layout = 'duo'; o.duoFit = rec.duoFit || 'all'; o.duoW = rec.duoW || 50; }
  if (r.tri && rec.layout === 'split') { o.layout = 'split'; o.splitH = rec.splitH || 50; }
  if (r.tri) { o.layout = o.layout || 'tri'; o.triFit = rec.triFit || 'all';
    o.panes = r.tri.map(pp => pp && { clip: pp.e.id, fill: pp.fill, mirror: pp.mirror, clipStart: pp.start, vol: pp.vol, mute: pp.mute,
      tf: tfOn(pp.tf) ? { ...TF0(), ...pp.tf } : undefined, off: tfOff(pp.tf) || undefined,
      ...(pp.ts !== s ? { speed: pp.speed, curve: pp.ts.curve ? { on: true, v: pp.ts.curve.v.slice(), u: curveU(pp.ts.curve).slice(), ease: pp.ts.curve.ease } : undefined } : {}) });
    if (o.triFit === 'custom') o.triW = (rec.triW || [33.3, 33.4, 33.3]).slice(); }
  const fx = !noFx && cutFxOn(rec);
  if (fx) o.fx = JSON.parse(JSON.stringify(fx));
  if (!noFx && lfxOn(rec)) o.lfx = lfxOn(rec).map(e => ({ t: e.t, on: true, a: e.a, s: e.s, sp: e.sp, seed: e.seed, m: e.m, col: e.col, col2: e.col2 }));
  if (!noFx && rec.bgr && rec.bgr.on && !r.tri) {
    if (!bgrUrl(r.e, rec.bgr)) throw new Error(`Background removal on cut ${s.cutNo || ''} isn't ready yet. Wait for it to finish (Effects panel), then render.`);
    o.bgr = { ...rec.bgr, bgClip: rec.bgr.bg === 'bin' && S.binById[rec.bgr.bgClip] ? S.binById[rec.bgr.bgClip].id : null };
  }
  return o;
}
const ov = $('#overlay');
let job = null, pollTimer = null;
const fmtLeft = s => { s = Math.max(1, Math.round(s)); return s < 60 ? s + ' s' : s < 3600 ? Math.floor(s / 60) + ' min ' + String(s % 60).padStart(2, '0') + ' s' : Math.floor(s / 3600) + ' h ' + String(Math.floor(s % 3600 / 60)).padStart(2, '0') + ' min'; };
const fmtGB = b => b >= 1e9 ? (b / 1e9).toFixed(1) + ' GB' : Math.max(1, Math.round(b / 1e6)) + ' MB';
async function diskOk(secs) {            // before an export: is the drive nearly full? Then say so and let the user decide
  let d = null; try { d = await fetch(`/api/disk?secs=${Math.round(secs)}&fmt=${encodeURIComponent((S.exp || {}).fmt || 'h264')}&scale=${(S.exp || {}).scale || 1}`).then(r => r.json()); } catch (e) {}
  if (!d || d.ok || d.free == null) return true;
  return kChoice('The drive is nearly full', `Only <b>${fmtGB(d.free)}</b> is free on <b>${esc(d.drive)}</b>, where Kiru writes the export. This video needs about <b>${fmtGB(d.need)}</b> while it renders. If the drive fills up, the export stops with an error.<br><br>Free some space first, or export anyway?`, 'Export anyway', 'Cancel');
}
function ovState(st) {
  ['ov-cancel', 'ov-discard', 'ov-close', 'ov-save'].forEach(id => $('#' + id).classList.add('hidden'));
  $('#ov-err').classList.add('hidden');
  if (st === 'rendering') { $('#ov-cancel').classList.remove('hidden'); $('#fe-cheer').classList.add('hidden'); }
  if (st === 'done') { $('#ov-save').classList.remove('hidden'); $('#ov-discard').classList.remove('hidden'); }
  if (st === 'error' || st === 'saved' || st === 'cancelled' || st === 'expired') $('#ov-close').classList.remove('hidden');
}
$('#btn-render').onclick = async () => {
  if (document.body.classList.contains('tl')) { tlExportOpen(); return; }
  pause(); await fontsReady();
  let plan;
  try { plan = bsPlan(); } catch (e) { ov.classList.remove('hidden'); ovState('error'); $('#ov-title').textContent = 'Can’t render'; $('#ov-note').textContent = e.message; return; }
  if (!(await diskOk(S.b - S.a))) return;
  ov.classList.remove('hidden'); ovState('rendering'); $('#ov-eta').textContent = ''; poll.eta = null;
  $('#ov-title').textContent = 'Exporting'; $('#ov-fill').style.width = '0%'; $('#ov-pct').textContent = '0%';
  $('#ov-meta').textContent = 'starting…'; $('#ov-note').textContent = '';
  const r = await fetch('/api/render', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(plan) });
  const j = await r.json();
  if (!r.ok) { $('#ov-title').textContent = 'Can’t render'; $('#ov-note').textContent = j.error; ovState('error'); return; }
  job = j.id; poll();
};
/* the Beat Sync render plan (the Render button and the Export queue) */
function bsPlan() {
  const plan = {
    song: S.song.id, start: S.a, totalFrames: S.sections[S.sections.length - 1].f1,
    sections: S.sections.map(s => planSection(s)),

    transitions: S.sections.slice(0, -1).map(s => ({ type: s.ttype, tf: s.tout, flash: !!s.tflash, opt: s.ttype === 'bflash' ? toptOf(s) : null, ez: TR3_MG.includes(s.ttype) ? (S.mgEase || 0) : 0, col: s.ttype === 'xred' ? trColOf(s) : s.ttype === 'xwin' ? winPlan(S.twin) : null })),
    pulse: { ...S.pulse }, vis: S.vis && S.vis.on ? { on: true, style: S.vis.style, color: S.vis.color, y: S.vis.y / 100, size: S.vis.size / 100, op: S.vis.op } : null, blur: S.blur, tlen: S.tlen, polish: JSON.parse(JSON.stringify(S.polish)),
  };
  plan.audio = { ...S.audio, clips: gaClipsLv() }; plan.export = { ...S.exp };
  plan.overlays = govPlan(plan.totalFrames);
  plan.cutflash = ((S.vel || {}).cam || {}).flash || 'none';
  plan.vo = (S.vo || []).filter(o => o.aid && !o.missing).map(o => ({ audio: o.aid, f: o.f, vol: o.vol == null ? 100 : o.vol })).concat(ovSoundPlan());
  { const O = S.polish.ov, oe = O.on && S.binById[O.lid]; plan.polish.ov = oe && ready(oe) ? { ...O, clip: oe.id } : { on: false }; }
  plan.orient = S.orient; plan.smoothSlow = S.smoothSlow; plan.slowMode = S.slowMode || 'flow'; plan.feel = S.feel;
  if (introActive()) {      // Intro Sequence: its cuts go first, the main edit moves along by N frames
    const N = introFrames(), cuts = introCuts();
    plan.overlays = plan.overlays.map(o => ({ ...o, f0: o.f0 + N, f1: o.f1 + N })); plan.vo = plan.vo.map(o => ({ ...o, f: o.f + N }));
    plan.sections = cuts.map(c => ({ f0: c.f0, f1: c.f1, clip: c.e.id, clipStart: c.clipStart, fill: c.fill || 'crop', speed: 1, beats: [], vol: 0, mute: true }))
      .concat(plan.sections.map(x => ({ ...x, f0: x.f0 + N, f1: x.f1 + N })));
    plan.transitions = cuts.map(() => ({ type: 'none', tf: 0, flash: false })).concat(plan.transitions);
    plan.totalFrames += N; plan.start = introStart0();
    plan.polish.intro.on = false;
    plan.polish.seq = { on: true, frames: N, blur: S.intro.blur, fade: S.intro.udur, ustart: introUs(), udur: S.intro.udur };
    plan.audio.fadeIn = Math.max(0.02, S.intro.afade);
  }
  return plan;
}
async function poll() {
  clearTimeout(pollTimer);
  if (!job) return;
  const j = await fetch('/api/render/' + job).then(r => r.json()).catch(() => null);
  if (!j) { pollTimer = setTimeout(poll, 1000); return; }
  /* FFmpeg reports in steps (an encoder holds frames back, and every part of a long render starts with a pause), so between
     two reports the bar glides on at the speed measured so far, by at most 1.5 %: it never sits still and never jumps back */
  const liveJ = j.status === 'rendering' || j.status === 'queued', nowP = performance.now();
  if (!liveJ || j.elapsed < 1.5 || poll.job !== job) { poll.shown = 0; poll.lastP = -1; poll.job = job; }
  if (j.progress !== poll.lastP) { poll.lastP = j.progress; poll.lastT = nowP; }
  const rateP = j.elapsed > 4 && j.progress > 0.01 ? j.progress / j.elapsed : 0;
  const shown = poll.shown = liveJ ? Math.max(poll.shown || 0, Math.min(0.995, j.progress + Math.min(0.015, rateP * (nowP - poll.lastT) / 1000))) : j.progress;
  const longJob = j.elapsed > 90 || (poll.eta || 0) > 180, pct = longJob && shown < 1 ? (Math.floor(shown * 1000) / 10).toFixed(1) : Math.round(shown * 100);
  $('#ov-fill').style.width = (shown * 100).toFixed(2) + '%'; $('#ov-pct').textContent = pct + '%';
  { const live = j.status === 'rendering' || j.status === 'queued', el = $('#ov-eta');            // Estimated time remaining: from how fast the bar really moves (smoothed)
    if (!live) { el.textContent = ''; poll.eta = null; }
    else if (j.progress > 0.02 && j.elapsed > 1.5) { const raw = j.elapsed / j.progress - j.elapsed; poll.eta = poll.eta == null ? raw : poll.eta * 0.7 + raw * 0.3; el.textContent = 'Estimated time remaining: ' + fmtLeft(poll.eta); }
    else el.textContent = 'Estimated time remaining: working it out…'; }
  const part = j.status === 'rendering' && j.chunks > 1 && j.chunk ? (j.chunk === 'join' ? ' · joining the parts' : ` · part ${j.chunk} of ${j.chunks}`) : '';
  $('#ov-meta').textContent = (j.encoder || '') + part + ' · ' + (j.elapsed < 90 ? Math.round(j.elapsed) + 's' : fmtLeft(j.elapsed)) + ' so far';
  if (j.status === 'queued' || j.status === 'rendering') { pollTimer = setTimeout(poll, 400); return; }
  ovState(j.status);
  if (j.status === 'done') {
    $('#ov-title').textContent = 'Export finished';
    $('#ov-note').textContent = 'Save downloads the video and deletes the temp copy. Unsaved renders are deleted after 2 hours.';
  } else if (j.status === 'error') {
    $('#ov-title').textContent = 'Export failed'; $('#ov-err').textContent = j.error || ''; $('#ov-err').classList.remove('hidden');
  } else if (j.status === 'cancelled') { $('#ov-title').textContent = 'Export cancelled'; }
  else if (j.status === 'saved') { $('#ov-title').textContent = 'Saved'; }
  else if (j.status === 'expired') { $('#ov-title').textContent = 'Export expired'; $('#ov-note').textContent = 'The temp file was deleted. Export again.'; }
}
$('#ov-cancel').onclick = () => job && fetch('/api/render/' + job + '/cancel', { method: 'POST' });
$('#ov-close').onclick = () => { ov.classList.add('hidden'); job = null; };
$('#ov-discard').onclick = async () => { if (job) await fetch('/api/render/' + job, { method: 'DELETE' }); ov.classList.add('hidden'); job = null; };
$('#ov-copy').onclick = async () => {
  const b = $('#ov-copy'); b.disabled = true;
  try { const r = await fetch('/api/render/' + job + '/copy', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ caption: $('#ov-caption').value.trim() }) }), j = await r.json();
    if (!r.ok) throw new Error(j.error || 'failed');
    toast(`<b>Copied.</b> Press Ctrl+V where you want the video${j.caption ? ' (the caption pastes as text where text is expected)' : ''}. A copy is in the Exports folder.`, 'ok');
  } catch (e) { toast(esc(e.message), 'bad'); }
  b.disabled = false;
};
$('#ov-save').onclick = () => {
  const a = document.createElement('a'); a.href = '/api/render/' + job + '/download'; a.download = '';
  document.body.appendChild(a); a.click(); a.remove();
  $('#ov-title').textContent = 'Saving…';
  $('#ov-note').textContent = 'Check your Downloads folder. The temp copy is deleted as soon as the download finishes.';
  ovState('saved');
};

