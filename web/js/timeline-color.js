/* =====================================================================================
   TIMELINE COLOR: Lift / Gamma / Gain wheels + a .cube LUT. Preview = an SVG filter with the render's exact maths:
   x' = (lift + x * (gain - lift)) ^ (1 / gamma)  (FFmpeg lutrgb), then the LUT (trilinear here, lut3d in the render).
   ===================================================================================== */
TL.luts = {};
const GRW0 = () => ({ lift: { x: 0, y: 0, l: 0 }, gamma: { x: 0, y: 0, l: 0 }, gain: { x: 0, y: 0, l: 0 } });
function gradeArrays(w) {
  const comp = (p, c) => { const a = Math.min(1, Math.hypot(p.x, p.y)), h = Math.atan2(p.y, p.x); return a * Math.cos(h - c * 2 * Math.PI / 3); };
  const r3 = f => [0, 1, 2].map(f).map(v => Math.round(v * 10000) / 10000);
  return { lift: r3(c => clamp(0.25 * w.lift.l / 100 + 0.18 * comp(w.lift, c), -0.5, 0.5)),
           gamma: r3(c => clamp(Math.pow(2, 0.9 * w.gamma.l / 100 + 0.45 * comp(w.gamma, c)), 0.2, 5)),
           gain: r3(c => clamp(Math.pow(2, 0.8 * w.gain.l / 100 + 0.4 * comp(w.gain, c)), 0, 4)) };
}
function tlGradeOn(gr) { return !!gr && (gr.lut || grCvOn(gr.cv) || grHslOn(gr.hsl) || Object.values(gr.adj || {}).some(v => Math.abs(+v || 0) > 0.01) || !!gr.auto || ['lift', 'gamma', 'gain'].some(k => gr.w && (gr.w[k].x || gr.w[k].y || gr.w[k].l))); }
function tlGradeFilter(c) {             // one SVG filter per clip, updated when the grade changes
  const gr = c.p.grade, id = 'tlgr_' + c.id, a = gradeArrays(gr.w || GRW0()), key = JSON.stringify(a);
  let f = document.getElementById(id);
  if (!f) { const ns = 'http://www.w3.org/2000/svg'; f = document.createElementNS(ns, 'filter'); f.setAttribute('id', id); f.setAttribute('color-interpolation-filters', 'sRGB');
    const t1 = document.createElementNS(ns, 'feComponentTransfer'), t2 = document.createElementNS(ns, 'feComponentTransfer');
    for (const t of [t1, t2]) for (const ch of ['R', 'G', 'B']) t.appendChild(document.createElementNS(ns, 'feFunc' + ch));
    f.appendChild(t1); f.appendChild(t2); $('#tl-svgf').appendChild(f); }
  if (f.dataset.k !== key) {
    f.dataset.k = key; const [t1, t2] = f.children;
    [0, 1, 2].forEach(i => { const L = a.lift[i], G = a.gain[i];
      Object.entries({ type: 'linear', slope: G - L, intercept: L }).forEach(([k2, v]) => t1.children[i].setAttribute(k2, v));
      Object.entries({ type: 'gamma', amplitude: 1, exponent: 1 / a.gamma[i], offset: 0 }).forEach(([k2, v]) => t2.children[i].setAttribute(k2, v)); });
  }
  return `url(#${id})`;
}
const LUTC = document.createElement('canvas');
function lutCanvas(src, lut, filt, fullResolution = false) {     // the colour steps, then the 3D LUT (trilinear)
  const sw = src.videoWidth || src.naturalWidth || src.width, sh = src.videoHeight || src.naturalHeight || src.height;
  const w = Math.min(fullResolution ? sw : 640, sw), h = Math.max(2, Math.round(w * sh / sw));
  if (LUTC.width !== w || LUTC.height !== h) { LUTC.width = w; LUTC.height = h; }
  const cx = LUTC.getContext('2d', { willReadFrequently: true }); cx.setTransform(1, 0, 0, 1, 0, 0); cx.clearRect(0, 0, w, h); cx.filter = filt || 'none'; cx.drawImage(src, 0, 0, w, h); cx.filter = 'none';
  const id = cx.getImageData(0, 0, w, h), d = id.data, N = lut.size, T = lut.data, n1 = N - 1;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i] / 255 * n1, g = d[i + 1] / 255 * n1, b = d[i + 2] / 255 * n1;
    const r0 = Math.min(n1 - 1, r | 0), g0 = Math.min(n1 - 1, g | 0), b0 = Math.min(n1 - 1, b | 0), fr = r - r0, fg = g - g0, fb = b - b0;
    for (let ch = 0; ch < 3; ch++) {
      const at = (ri, gi, bi) => T[((bi * N + gi) * N + ri) * 3 + ch];
      const c00 = at(r0, g0, b0) * (1 - fr) + at(r0 + 1, g0, b0) * fr, c10 = at(r0, g0 + 1, b0) * (1 - fr) + at(r0 + 1, g0 + 1, b0) * fr;
      const c01 = at(r0, g0, b0 + 1) * (1 - fr) + at(r0 + 1, g0, b0 + 1) * fr, c11 = at(r0, g0 + 1, b0 + 1) * (1 - fr) + at(r0 + 1, g0 + 1, b0 + 1) * fr;
      d[i + ch] = ((c00 * (1 - fg) + c10 * fg) * (1 - fb) + (c01 * (1 - fg) + c11 * fg) * fb) * 255;
    }
  }
  cx.putImageData(id, 0, 0);
  return LUTC;
}
function tlGrade(c) { if (!c.p.grade) c.p.grade = { w: GRW0(), lut: null, lutName: '' }; if (!c.p.grade.w) c.p.grade.w = GRW0(); return c.p.grade; }
function tlGradeSync(c) { const gr = c.p.grade; if (!gr) return; Object.assign(gr, gradeArrays(gr.w)); if (!tlGradeOn(gr)) c.p.grade = null; }
function tlPaintColor(c) {
  const gr = c.p.grade, w = (gr && gr.w) || GRW0();
  document.querySelectorAll('#tl-s-color canvas[data-wheel]').forEach(cv => {
    const k = cv.dataset.wheel, p = w[k], x = cv.getContext('2d'), R = 88, C = 96;
    x.clearRect(0, 0, 192, 192);
    for (let a = 0; a < 360; a += 2) { x.beginPath(); x.moveTo(C, C); x.arc(C, C, R, (a - 1.5) * Math.PI / 180, (a + 1.5) * Math.PI / 180); x.closePath(); x.fillStyle = `hsl(${a},70%,50%)`; x.fill(); }
    const gg = x.createRadialGradient(C, C, 0, C, C, R); gg.addColorStop(0, 'rgba(40,40,44,1)'); gg.addColorStop(1, 'rgba(40,40,44,0)'); x.fillStyle = gg; x.beginPath(); x.arc(C, C, R, 0, 7); x.fill();
    x.strokeStyle = 'rgba(255,255,255,.25)'; x.beginPath(); x.moveTo(C - 8, C); x.lineTo(C + 8, C); x.moveTo(C, C - 8); x.lineTo(C, C + 8); x.stroke();
    x.fillStyle = '#fff'; x.strokeStyle = '#000'; x.lineWidth = 2; x.beginPath(); x.arc(C + p.x * R, C - p.y * R, 7, 0, 7); x.fill(); x.stroke();
    const sl = document.querySelector(`#tl-s-color [data-wl="${k}"]`); if (document.activeElement !== sl) sl.value = p.l;
    const a3 = gradeArrays(w)[k]; document.querySelector(`#tl-s-color [data-wv="${k}"]`).textContent = a3.map(v => v.toFixed(2)).join(' ');
  });
  $('#tl-lut-name').textContent = gr && gr.lut ? '✓ ' + (gr.lutName || 'LUT') : 'no LUT';
  $('#tl-lut-clear').classList.toggle('hidden', !(gr && gr.lut)); $('#tl-col-tag').classList.toggle('hidden', !tlGradeOn(gr));
  $('#tl-match-clear').classList.toggle('hidden', !(gr && gr.auto));
}
let tlWheelDrag = null;
tlFxBody.addEventListener('pointerdown', e => { const cv = e.target.closest('canvas[data-wheel]'), c = tlSelClip(); if (!cv || !c) return;
  tlPush(); tlWheelDrag = { cv, k: cv.dataset.wheel }; cv.setPointerCapture(e.pointerId); tlWheelMove(e); });
tlFxBody.addEventListener('pointermove', e => { if (tlWheelDrag) tlWheelMove(e); });
tlFxBody.addEventListener('pointerup', () => { tlWheelDrag = null; });
function tlWheelMove(e) {
  const c = tlSelClip(), d = tlWheelDrag; if (!c || !d) return;
  const r = d.cv.getBoundingClientRect(), x = ((e.clientX - r.left) / r.width * 192 - 96) / 88, y = -((e.clientY - r.top) / r.height * 192 - 96) / 88, a = Math.hypot(x, y), k = a > 1 ? 1 / a : 1;
  const p = tlGrade(c).w[d.k]; p.x = Math.round(x * k * 1000) / 1000; p.y = Math.round(y * k * 1000) / 1000; tlGradeSync(c); tlPaintColor(c); TL.dirtyTL = true;
}
tlFxBody.addEventListener('dblclick', e => { const cv = e.target.closest('canvas[data-wheel]'), c = tlSelClip(); if (!cv || !c) return; tlPush();
  Object.assign(tlGrade(c).w[cv.dataset.wheel], { x: 0, y: 0, l: 0 }); tlGradeSync(c); tlPaintColor(c); TL.dirtyTL = true; });
tlFxBody.addEventListener('input', e => { const el = e.target.closest('[data-wl]'), c = tlSelClip(); if (!el || !c) return;
  tlGrade(c).w[el.dataset.wl].l = +el.value; tlGradeSync(c); tlPaintColor(c); TL.dirtyTL = true; });
$('#tl-lut-btn').onclick = () => $('#tl-lut-file').click();
$('#tl-lut-file').onchange = async e => {
  const f = e.target.files[0], c = tlSelClip(); e.target.value = ''; if (!f || !c) return;
  const fd = new FormData(); fd.append('file', f, f.name);
  const r = await fetch('/api/lut', { method: 'POST', body: fd }), j = await r.json().catch(() => ({}));
  if (!r.ok) { tlMsg('LUT: ' + (j.error || 'could not read it')); return; }
  TL.luts[j.id] = { size: j.size, data: Float32Array.from(j.data), name: j.name };
  tlPush(); const gr = tlGrade(c); gr.lut = j.id; gr.lutName = j.name; tlGradeSync(c); tlPaintColor(c); TL.dirtyTL = true; tlMsg(`LUT ${j.name} (${j.size}³) on this clip.`);
};
$('#tl-lut-clear').onclick = () => { const c = tlSelClip(); if (!c || !c.p.grade) return; tlPush(); c.p.grade.lut = null; c.p.grade.lutName = ''; tlGradeSync(c); tlPaintColor(c); TL.dirtyTL = true; };
$('#tl-match-strength').oninput = e => { $('#tl-match-strength-v').textContent = e.target.value + '%'; };
$('#tl-match-btn').onclick = () => $('#tl-match-file').click();
$('#tl-match-file').onchange = async e => {
  const file = e.target.files[0], c = tlSelClip(), frame = tlFrame(); e.target.value = ''; if (!file || !c) return;
  try {
    const probe = { ...c, p: { ...c.p, grade: null, hue: 0, sat: 0, bri: 0 } };
    $('#tl-match-btn').disabled = true; $('#tl-match-note').textContent = 'Rendering the selected clip frame and comparing visible colour ranges…';
    const shot = await tlCaptureFramePng(probe, frame), fd = new FormData();
    fd.append('subject', shot.blob, 'subject.png'); fd.append('reference', file, file.name); fd.append('strength', $('#tl-match-strength').value);
    const r = await fetch('/api/tl/color-match', { method: 'POST', body: fd }), j = await r.json(); if (!r.ok) throw new Error(j.error || 'could not analyze those images');
    tlPush(); const gr = tlGrade(c); gr.auto = j.auto; tlGradeSync(c); tlPaintColor(c); TL.dirtyTL = true;
    $('#tl-match-note').textContent = `Matched to ${file.name} at ${j.strength}% strength. Adjust the clip's Color controls below to refine it.`; $('#tl-match-clear').classList.remove('hidden');
  } catch (err) { $('#tl-match-note').textContent = err.message || 'Color Match failed.'; toast(esc($('#tl-match-note').textContent), 'bad'); }
  finally { $('#tl-match-btn').disabled = false; }
};
$('#tl-match-clear').onclick = () => { const c = tlSelClip(); if (!c || !c.p.grade || !c.p.grade.auto) return; tlPush(); delete c.p.grade.auto; tlGradeSync(c); tlPaintColor(c); TL.dirtyTL = true; $('#tl-match-note').textContent = 'Color Match removed.'; $('#tl-match-clear').classList.add('hidden'); };

