/* ---- Image Editor: Content-Aware Fill (Shift + Delete). The selected area is painted out of the picture layer and filled from what
   surrounds it (OpenCV inpaint: Telea = fast marching, good for small things; Navier-Stokes = follows edges and lines in). */
const CAF = { method: 'telea', radius: 6, expand: 3, feather: 2 };
try { Object.assign(CAF, JSON.parse(localStorage.getItem('kiru.caf') || '{}')); } catch (e) {}
function cafOpen() {
  if (!IM.doc) return;
  if (!IM.sel) { imMsg('Content-Aware Fill: select the thing to remove first (Marquee M, Lasso L, Wand W or the Selection Brush), then Shift + Delete.'); toast('Select what to remove first (Marquee, Lasso, Wand or Selection Brush), then press <b>Shift + Delete</b>.', 'bad'); return; }
  let d = $('#caf');
  if (!d) {
    d = document.createElement('div'); d.id = 'caf'; d.className = 'overlay hidden';
    d.innerHTML = `<div class="modal caf-modal" role="dialog" aria-labelledby="caf-t"><div class="row"><b id="caf-t" style="font-size:17px">Content-Aware Fill</b><span class="spacer"></span><button class="btn sm" id="caf-x">&#10005;</button></div>
      <div class="sub">The selection is painted out and filled in from the picture around it.</div>
      <div class="srow"><span class="sl">Method</span><div class="seg mini" id="caf-m"><button data-m="telea" title="Fast marching: smooth, best for small objects, text and specks">Telea</button><button data-m="ns" title="Navier-Stokes: carries edges and lines into the hole, best across a horizon or a wall edge">Navier-Stokes</button></div></div>
      <div class="srow"><span class="sl">Radius</span><input type="range" id="caf-r" min="1" max="20" step="1"><span class="val" id="caf-rv"></span></div>
      <div class="srow"><span class="sl">Expand selection</span><input type="range" id="caf-e" min="0" max="20" step="1"><span class="val" id="caf-ev"></span></div>
      <div class="srow"><span class="sl">Edge blend</span><input type="range" id="caf-f" min="0" max="10" step="0.5"><span class="val" id="caf-fv"></span></div>
      <div class="caf-prev"><img id="caf-img" alt=""><span id="caf-st" class="sub"></span></div>
      <div class="row" style="justify-content:flex-end;gap:8px"><button class="btn" id="caf-pv">Preview</button><button class="btn primary" id="caf-go">Fill</button></div></div>`;
    document.body.appendChild(d);
    const paint = () => { d.querySelectorAll('#caf-m button').forEach(b => b.classList.toggle('on', b.dataset.m === CAF.method));
      $('#caf-r').value = CAF.radius; $('#caf-rv').textContent = CAF.radius + ' px'; $('#caf-e').value = CAF.expand; $('#caf-ev').textContent = CAF.expand + ' px'; $('#caf-f').value = CAF.feather; $('#caf-fv').textContent = CAF.feather + ' px';
      try { localStorage.setItem('kiru.caf', JSON.stringify(CAF)); } catch (e) {} };
    d.cafPaint = paint;
    $('#caf-m').onclick = e => { const b = e.target.closest('[data-m]'); if (b) { CAF.method = b.dataset.m; paint(); } };
    for (const [id, k] of [['caf-r', 'radius'], ['caf-e', 'expand'], ['caf-f', 'feather']]) $('#' + id).oninput = e => { CAF[k] = +e.target.value; paint(); };
    $('#caf-x').onclick = () => d.classList.add('hidden');
    d.addEventListener('pointerdown', e => { if (e.target === d) d.classList.add('hidden'); });
    d.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape') d.classList.add('hidden'); else if (e.key === 'Enter') $('#caf-go').click(); });
    $('#caf-pv').onclick = () => cafRun(true); $('#caf-go').onclick = () => cafRun(false);
  }
  d.cafPaint(); $('#caf-img').removeAttribute('src'); $('#caf-st').textContent = 'Preview shows the result here before you fill.';
  d.classList.remove('hidden'); setTimeout(() => $('#caf-go').focus(), 0);
}
async function cafRun(preview) {
  let L = imLayer(); if (!L || L.type !== 'image' || L.ph) L = IM.layers.find(z => z.type === 'image' && z.visible && !z.ph) || null;
  if (!L) { $('#caf-st').textContent = 'There is no picture layer to fill.'; return; }
  const m = imLayerMask(L); if (!m) { $('#caf-st').textContent = 'The selection does not touch this layer.'; return; }
  $('#caf-st').textContent = 'Filling…'; $('#caf-go').disabled = $('#caf-pv').disabled = true;
  try {
    const fd = new FormData(); fd.append('file', await new Promise(r => L.cv.toBlob(r, 'image/png')), 'layer.png'); fd.append('mask', await new Promise(r => m.toBlob(r, 'image/png')), 'mask.png');
    for (const k of ['method', 'radius', 'expand', 'feather']) fd.append(k, CAF[k]);
    const r = await fetch('/api/img/inpaint', { method: 'POST', body: fd }), j = await r.json(); if (!r.ok) throw new Error(j.error || 'failed');
    if (preview) { $('#caf-img').src = j.png; $('#caf-st').textContent = 'Preview of the filled layer. Fill puts it in (Ctrl + Z takes it back).'; return; }
    const cv = await imLoadCv(j.png); IM.act = L.id; imPush(); L.cv = cv; imDeselect(); imChanged(); $('#caf').classList.add('hidden');
    imMsg(`Content-Aware Fill (${CAF.method === 'ns' ? 'Navier-Stokes' : 'Telea'}): the selection is filled in from its surroundings. Ctrl+Z brings it back.`);
  } catch (e) { $('#caf-st').textContent = 'Could not fill it: ' + e.message; }
  finally { $('#caf-go').disabled = $('#caf-pv').disabled = false; }
}
