/* =====================================================================================
   LABELING INTERFACE ("From a picture"): you paint what is Text, what is a Logo and what is the Subject. Kiru then reads words
   only inside the Text marks, keeps each Logo mark as a picture of its own and cuts the Subject out exactly as marked.
   ===================================================================================== */
const LB = { file: null, mode: 'full', img: null, brush: 'text', size: 34, m: {}, hist: [], down: false, last: null, col: { text: '#4da3ff', logo: '#ffd166', subject: '#ff5fa2' } };
async function lbOpen(f, mode) {
  let img; try { img = await createImageBitmap(f); } catch (e) { imMsg(`Couldn't open ${f.name}: it is not a picture Kiru can read.`, true); return; }
  LB.file = f; LB.mode = mode || 'full'; LB.img = img; LB.hist = []; LB.brush = 'text';
  const k = Math.min(1, 1400 / Math.max(img.width, img.height)), mw = Math.max(2, Math.round(img.width * k)), mh = Math.max(2, Math.round(img.height * k));
  for (const b of ['text', 'logo', 'subject']) { const c = document.createElement('canvas'); c.width = mw; c.height = mh; LB.m[b] = c; }
  const cv = $('#lb-cv'); cv.width = mw; cv.height = mh; $('#im-label').classList.remove('hidden'); lbTool('text'); lbDraw();
}
function lbTool(b) { LB.brush = b; document.querySelectorAll('#lb-tools [data-b]').forEach(x => x.classList.toggle('on', x.dataset.b === b));
  $('#lb-hint').innerHTML = { text: '<b>Text</b>: paint over the words. They are read only where you paint, and become text you can edit (with font matching).', logo: '<b>Logo</b>: paint over the logo. It stays a picture, cut exactly as you painted it.',
    subject: '<b>Subject</b>: paint over the person or thing. It is cut out exactly as painted and replaced by a "Drop image here" spot.', erase: '<b>Eraser</b>: rub marks away.' }[b]; }
function lbDraw() { const cv = $('#lb-cv'), x = cv.getContext('2d'); x.globalAlpha = 1; x.drawImage(LB.img, 0, 0, cv.width, cv.height); x.globalAlpha = 0.5; for (const b of ['subject', 'logo', 'text']) x.drawImage(LB.m[b], 0, 0); x.globalAlpha = 1;
  const n = ['text', 'logo', 'subject'].filter(lbHas).length; $('#lb-go').textContent = n ? 'Build the template from my marks' : 'Build the template (nothing marked yet)'; }
function lbHas(b) { const c = LB.m[b], d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; for (let i = 3; i < d.length; i += 64) if (d[i] > 40) return true; return false; }
function lbPt(e) { const cv = $('#lb-cv'), r = cv.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * cv.width, (e.clientY - r.top) / r.height * cv.height, cv.width / r.width]; }
function lbStroke(p0, p1, k) { const w = LB.size * k;
  for (const b of ['text', 'logo', 'subject']) { const g = LB.m[b].getContext('2d'), mine = b === LB.brush; g.lineCap = 'round'; g.lineJoin = 'round'; g.lineWidth = w;
    g.globalCompositeOperation = mine ? 'source-over' : 'destination-out'; g.strokeStyle = mine ? LB.col[b] : '#000';       // one place is one thing: painting here wipes the other marks under the brush
    g.beginPath(); g.moveTo(p0[0], p0[1]); g.lineTo(p1[0] + 0.01, p1[1] + 0.01); g.stroke(); g.globalCompositeOperation = 'source-over'; }
  lbDraw(); }
{ const cv = $('#lb-cv');
  cv.addEventListener('pointerdown', e => { if (e.button !== 0) return; cv.setPointerCapture(e.pointerId); LB.hist.push(['text', 'logo', 'subject'].map(b => LB.m[b].getContext('2d').getImageData(0, 0, LB.m[b].width, LB.m[b].height))); if (LB.hist.length > 12) LB.hist.shift();
    LB.down = true; const p = lbPt(e); LB.last = p; lbStroke(p, p, p[2]); });
  cv.addEventListener('pointermove', e => { if (!LB.down) return; const p = lbPt(e); lbStroke(LB.last, p, p[2]); LB.last = p; });
  const up = () => { LB.down = false; }; cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up); }
$('#lb-tools').addEventListener('click', e => { const b = e.target.closest('[data-b]'); if (b) lbTool(b.dataset.b); });
$('#lb-size').addEventListener('input', e => { LB.size = +e.target.value; });
$('#lb-undo').onclick = () => { const h = LB.hist.pop(); if (!h) return; ['text', 'logo', 'subject'].forEach((b, i) => LB.m[b].getContext('2d').putImageData(h[i], 0, 0)); lbDraw(); };
$('#lb-clear').onclick = () => { LB.hist.push(['text', 'logo', 'subject'].map(b => LB.m[b].getContext('2d').getImageData(0, 0, LB.m[b].width, LB.m[b].height))); for (const b of ['text', 'logo', 'subject']) LB.m[b].getContext('2d').clearRect(0, 0, LB.m[b].width, LB.m[b].height); lbDraw(); };
function lbClose() { $('#im-label').classList.add('hidden'); }
$('#lb-x').onclick = lbClose;
$('#lb-auto').onclick = () => { lbClose(); imTplFromFile(LB.file, LB.mode, null); };
$('#lb-go').onclick = async () => { const labels = {}; for (const b of ['text', 'logo', 'subject']) if (lbHas(b)) labels[b] = await new Promise(res => LB.m[b].toBlob(res, 'image/png'));
  if (!Object.keys(labels).length) { imMsg('Nothing is marked yet. Paint over the text, the logo or the subject first, or choose "Let Kiru guess".', true); toast('Nothing is marked yet: paint over the text, the logo or the subject first.', 'bad'); return; }
  lbClose(); await imTplFromFile(LB.file, LB.mode, labels);
  if (IM.tpl) imMsg(`Template built from your marks: ${(IM.tpl.texts || []).length} text layer(s)${labels.logo ? ', the logo as its own picture' : ''}${IM.tpl.subject ? ', a "Drop image here" spot for the subject' : ''}. The rest of the picture is untouched.`, true); };
/* paint the selection out of a picture layer (and, for "Replace", put your own picture where it was) */
async function imSelErase(thenPick) {
  if (!IM.sel) return imMsg('Select the thing first: Marquee (M) for a box, or the Selection Brush (A).');
  let L = imLayer(); if (!L || L.type !== 'image' || L.ph) L = IM.layers.find(z => z.type === 'image' && z.visible && !z.ph) || null;
  if (!L) return imMsg('There is no picture layer to paint it out of.');
  IM.act = L.id; const m = imLayerMask(L), box = { ...IM.sel.bbox }; if (!m) return;
  imBusy('Painting it out…');
  try {
    const fd = new FormData(); fd.append('file', await new Promise(r => L.cv.toBlob(r, 'image/png')), 'layer.png'); fd.append('mask', await new Promise(r => m.toBlob(r, 'image/png')), 'mask.png');
    const r = await fetch('/api/img/inpaint', { method: 'POST', body: fd }), j = await r.json(); if (!r.ok) throw new Error(j.error || 'failed');
    const cv = await imLoadCv(j.png); imPush(); L.cv = cv; imDeselect(); imChanged();
    if (thenPick) { IM.replBox = box; $('#im-repl-file').click(); imMsg('Painted out. Now pick the picture that goes there.'); } else imMsg('Removed. (Ctrl+Z brings it back.)');
  } catch (e) { imMsg(`Couldn't paint it out: ${e.message}`); }
  finally { imBusy(null); }
}
$('#im-seltext').onclick = imSelToText;
$('#im-replsel').onclick = () => imSelErase(true); $('#im-erasesel').onclick = () => imSelErase(false);
$('#im-repl-file').onchange = async e => { const f = e.target.files[0], b = IM.replBox; e.target.value = ''; if (!f || !b || !IM.doc) return;
  let cv; try { cv = await imLoadCv(URL.createObjectURL(f)); } catch (err) { const j = await imDecodeOnServer(f); if (!j) return; cv = await imLoadCv(j.png); }
  const k = Math.min(b.w / cv.width, b.h / cv.height); imPush();
  imAdd(imNewLayer('image', { name: f.name.replace(/\.[^.]+$/, '').slice(0, 40) || 'Logo', cv, x: b.x + b.w / 2, y: b.y + b.h / 2, sx: k, sy: k })); imSetTool('move');
  imMsg(`"${f.name}" placed where the old one was. Drag its handles to resize.`); };
/* a "Drop image here" spot: your picture goes in, cut out automatically when it is there, sized and stood where the reference's subject was */
function imPhAt(p) {
  const phs = IM.layers.filter(L => L.ph && L.visible); if (!phs.length) return null;
  return [...phs].reverse().find(L => Math.abs(p.x - L.x) <= L.ph.w / 2 && Math.abs(p.y - L.y) <= L.ph.h / 2) || (phs.length === 1 ? phs[0] : null);
}
async function imPhFill(L, f) {
  const still = isVideoFile(f) && !/\.gif$/i.test(f.name) ? await imDecodeOnServer(f) : null; if (isVideoFile(f) && !still) return;
  let cv; try { cv = await imLoadCv(still ? still.png : URL.createObjectURL(f)); } catch (e) { const j = await imDecodeOnServer(f); if (!j) return; cv = await imLoadCv(j.png); }
  let cut = null; const g0 = L.ph, lkOn = !IM.tpl || IM.tpl.lookOn !== false;
  if (g0.mode === 'clip' && g0.shape) {               // silhouette poster: your picture fills the reference subject's outline
    const W0 = g0.shape.width, H0 = g0.shape.height, c = imCanvas(W0, H0), q = c.getContext('2d'), k0 = Math.max(W0 / cv.width, H0 / cv.height);
    q.drawImage(g0.shape, 0, 0); q.globalCompositeOperation = 'source-in'; q.drawImage(cv, (W0 - cv.width * k0) / 2, (H0 - cv.height * k0) / 2, cv.width * k0, cv.height * k0);
    imPush(); L.tplRaw = c; L.tplLk = g0.look; L.cv = lkOn ? imTplLook(c, g0.look) : c; L.sx = L.sy = g0.w / W0; L.rot = 0; L.kx = L.ky = 0; L.x = g0.x; L.y = g0.y; L.name = 'Subject'; delete L.ph; IM.act = L.id;
    imChanged(); imMsg(`"${f.name}" now fills that spot's shape${lkOn && imTplLookText(g0.look) ? ', with its ' + imTplLookText(g0.look) : ''}.`); return;
  }
  if (!document.body.classList.contains('no-rembg')) {
    imBusy('Cutting your subject out…');
    try { const blob = await new Promise(r => cv.toBlob(r, 'image/png')), fd = new FormData(); fd.append('file', blob, 'layer.png'); fd.append('outline', '0');
      const r = await fetch('/api/img/subject', { method: 'POST', body: fd }), j = await r.json(); if (r.ok) cut = await imLoadCv(j.cutout); } catch (e) { cut = null; }
    imBusy(null);
  }
  let src = cut || cv; const b = cut && imAlphaBox(cut);
  if (cut && (!b || b.w * b.h < cut.width * cut.height * 0.02)) { src = cv; cut = null; }                      // (Kiru found nothing: use the whole picture)
  else if (b) { const c = imCanvas(b.w, b.h); c.getContext('2d').drawImage(cut, -b.x, -b.y); src = c; }
  const g = L.ph, k = Math.min(g.h / src.height, g.w * 1.3 / src.width);
  imPush();
  L.tplRaw = src; L.tplLk = g.look; L.cv = lkOn ? imTplLook(src, g.look) : src;
  L.sx = L.sy = k; L.rot = 0; L.kx = L.ky = 0; L.x = g.x; L.y = g.y + g.h / 2 - src.height * k / 2; L.name = 'Subject'; delete L.ph; IM.act = L.id;
  imChanged(); imMsg(cut ? `"${f.name}" cut out and placed where the reference's subject stood. Move tool (V) to adjust.` : `"${f.name}" placed (no cut-out: Kiru found no clear subject or is not installed).`);
}
$('#im-ph-file').onchange = e => { const f = e.target.files[0], L = IM.layers.find(z => z.id === IM.phT); e.target.value = ''; if (f && L && L.ph) imPhFill(L, f); };

/* ---------------------------------------------------------------- subject finder (rembg, runs in app.py on this PC) */
async function imAI(L) {
  if (IM.ai && IM.ai.cv === L.cv && IM.ai.ol === ($('#im-ol-on').checked ? +$('#im-ol-px').value : 0)) return IM.ai;
  const blob = await new Promise(r => L.cv.toBlob(r, 'image/png'));
  const fd = new FormData(); fd.append('file', blob, 'layer.png'); fd.append('outline', $('#im-ol-on').checked ? $('#im-ol-px').value : '0');
  imBusy('Finding the subject… (the very first time fetches the sharper cut-out model once, 180 MB)');
  try {
    const r = await fetch('/api/img/subject', { method: 'POST', body: fd }), j = await r.json();
    if (!r.ok) throw new Error(j.error || 'failed');
    const load = src => new Promise((res, rej) => { const i = new Image(); i.onload = () => { const c = imCanvas(i.naturalWidth, i.naturalHeight); c.getContext('2d').drawImage(i, 0, 0); res(c); }; i.onerror = rej; i.src = src; });
    IM.ai = { cv: L.cv, ol: +j.outline || 0, mask: await load(j.mask), cut: await load(j.cutout) };
    return IM.ai;
  } finally { imBusy(null); }
}
function imPickImageLayer() {
  let L = imLayer();
  if (!L || L.type !== 'image') L = [...IM.layers].reverse().find(x => x.type === 'image' && x.visible) || null;
  if (L) IM.act = L.id;
  return L;
}
$('#im-subject').onclick = async () => {
  const L = imPickImageLayer(); if (!L) return imMsg('Open a photo first: Select Subject works on an image layer.');
  try {
    const a = await imAI(L);
    const m = imSelMask(), c = m.getContext('2d');          // the subject mask, placed like the layer
    c.setTransform(imMatrix(L)); c.drawImage(a.mask, -a.mask.width / 2, -a.mask.height / 2);
    imSelSet(m, null); imMsg('Subject selected. Blur / recolour / censor it, Invert to work on the background, or Cut out subject.');
  } catch (e) { imMsg('Select Subject failed: ' + e.message, true); }
};
$('#im-cutout').onclick = async () => {
  const L = imPickImageLayer(); if (!L) return imMsg('Open a photo first: Cut out works on an image layer.');
  try {
    const a = await imAI(L);
    imPush();
    const N = { ...L, id: 'L' + (++IM.seq), name: L.name + ' (cut-out)', cv: a.cut, type: 'image' };
    imAdd(N, L.id); L.visible = false; imChanged(); imFlash(N);
    imMsg('Cut-out added on a new layer' + (a.ol ? ` with a ${a.ol}px white outline` : '') + ' (the original is hidden below it).');
  } catch (e) { imMsg('Cut out failed: ' + e.message, true); }
};

