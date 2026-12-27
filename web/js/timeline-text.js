function tlPaintText(c) {
  const t = c.text, set = (id, v, label) => { const el = $(id); if (document.activeElement !== el) { if (el.type === 'checkbox') el.checked = !!v; else el.value = v; }
    if (label != null) { const l = $(id + '-v'); if (l) l.textContent = label; } };
  set('#tl-t-text', t.text); set('#tl-t-font', t.font); set('#tl-t-size', t.size, t.size + 'px'); set('#tl-t-color', t.color);
  set('#tl-t-bold', t.bold); set('#tl-t-italic', t.italic); set('#tl-t-lh', t.lh, (+t.lh).toFixed(2));
  $('#tl-t-align').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.a === t.align));
  set('#tl-t-ol-on', t.ol.on); set('#tl-t-ol-w', t.ol.w, t.ol.w + 'px'); set('#tl-t-ol-c', t.ol.color); set('#tl-t-ol-h', t.hollow);
  set('#tl-t-sh-on', t.sh.on); set('#tl-t-sh-x', t.sh.x, t.sh.x + 'px'); set('#tl-t-sh-y', t.sh.y, t.sh.y + 'px'); set('#tl-t-sh-b', t.sh.blur, t.sh.blur + 'px');
  set('#tl-t-sh-op', t.sh.op, t.sh.op + '%'); set('#tl-t-sh-c', t.sh.color);
  set('#tl-t-gl-on', t.gl.on); set('#tl-t-gl-s', t.gl.size, t.gl.size + 'px'); set('#tl-t-gl-k', t.gl.str, t.gl.str); set('#tl-t-gl-c', t.gl.color); set('#tl-t-gl-w', t.gl.wide || 0, Math.round(t.gl.wide || 0) + '%'); set('#tl-t-gl-f', t.gl.soft || 0, (+(t.gl.soft || 0).toFixed(1)) + 'px');
  $('#tl-t-ol-tag').classList.toggle('hidden', !t.ol.on); $('#tl-t-sh-tag').classList.toggle('hidden', !t.sh.on); $('#tl-t-gl-tag').classList.toggle('hidden', !t.gl.on);
  txProPaint('tl-t', t);
  tlPaintAnim(c);
}
function tlTxEdit(sel, ev, fn) {
  $(sel).addEventListener(ev, e => { const c = tlSelClip(); if (!c || !c.text) return;
    if (!tlFxPushed) { tlPush(); tlFxPushed = true; }
    fn(c.text, e.target); TLTXW.delete(c.text); TL.dirtyTL = true; tlPaintText(c);
    if (ev === 'change') tlFxPushed = false; });
}
txProWire('tl-t', tlTxEdit);
tlTxEdit('#tl-t-text', 'input', (t, el) => { t.text = el.value; });
$('#tl-t-text').addEventListener('change', () => { tlFxPushed = false; });
tlTxEdit('#tl-t-font', 'change', (t, el) => { t.font = el.value; });
tlTxEdit('#tl-t-size', 'input', (t, el) => { t.size = +el.value; });
tlTxEdit('#tl-t-color', 'input', (t, el) => { t.color = el.value; });
tlTxEdit('#tl-t-bold', 'change', (t, el) => { t.bold = el.checked; });
tlTxEdit('#tl-t-italic', 'change', (t, el) => { t.italic = el.checked; });
tlTxEdit('#tl-t-lh', 'input', (t, el) => { t.lh = +el.value; });
tlTxEdit('#tl-t-ol-on', 'change', (t, el) => { t.ol.on = el.checked; });
tlTxEdit('#tl-t-ol-w', 'input', (t, el) => { t.ol.w = +el.value; t.ol.on = true; });
tlTxEdit('#tl-t-ol-h', 'change', (t, el) => { t.hollow = el.checked ? 1 : 0; if (el.checked) { t.ol.on = true; t.ol.pos = 'outside'; } });
tlTxEdit('#tl-t-ol-c', 'input', (t, el) => { t.ol.color = el.value; t.ol.on = true; });
tlTxEdit('#tl-t-sh-on', 'change', (t, el) => { t.sh.on = el.checked; });
for (const [id, k] of [['x', 'x'], ['y', 'y'], ['b', 'blur'], ['op', 'op']]) tlTxEdit('#tl-t-sh-' + id, 'input', (t, el) => { t.sh[k] = +el.value; t.sh.on = true; });
tlTxEdit('#tl-t-sh-c', 'input', (t, el) => { t.sh.color = el.value; t.sh.on = true; });
tlTxEdit('#tl-t-gl-on', 'change', (t, el) => { t.gl.on = el.checked; });
tlTxEdit('#tl-t-gl-s', 'input', (t, el) => { t.gl.size = +el.value; t.gl.on = true; });
tlTxEdit('#tl-t-gl-k', 'input', (t, el) => { t.gl.str = +el.value; t.gl.on = true; });
tlTxEdit('#tl-t-gl-w', 'input', (t, el) => { t.gl.wide = +el.value || undefined; t.gl.on = true; });
tlTxEdit('#tl-t-gl-f', 'input', (t, el) => { t.gl.soft = +el.value; t.gl.on = true; });
tlTxEdit('#tl-t-gl-c', 'input', (t, el) => { t.gl.color = el.value; t.gl.on = true; });
$('#tl-t-align').addEventListener('click', e => { const b = e.target.closest('button'), c = tlSelClip(); if (!b || !c || !c.text) return;
  tlPush(); c.text.align = b.dataset.a; TLTXW.delete(c.text); TL.dirtyTL = true; tlPaintText(c); });
TL.aslot = 'in';
function tlPaintAnim(c) {
  const a = c.anim, sl = TL.aslot, cur = a[sl];
  $('#tl-aslot').querySelectorAll('button').forEach(b => { b.classList.toggle('on', b.dataset.s === sl);
    b.innerHTML = { in: 'In', out: 'Out', loop: 'Loop' }[b.dataset.s] + (a[b.dataset.s].type !== 'none' ? '<i>&#9679;</i>' : ''); });
  const html = TXA[sl].map(([k, n, ic]) => `<button data-p="${k}" class="${k === cur.type ? 'on' : ''}" title="${n}"><b>${ic}</b>${n}</button>`).join('');
  if ($('#tl-agrid').dataset.k !== sl + cur.type) { $('#tl-agrid').innerHTML = html; $('#tl-agrid').dataset.k = sl + cur.type; }
  const on = cur.type !== 'none', [din, dout] = txaDurs(a, c.dur / FPS);
  $('#tl-adur-row').classList.toggle('hidden', !on);
  $('#tl-adur-l').textContent = sl === 'loop' ? 'Cycle' : 'Duration';
  if (document.activeElement !== $('#tl-adur')) $('#tl-adur').value = cur.dur;
  const eff = sl === 'in' ? din : sl === 'out' ? dout : cur.dur;
  $('#tl-adur-v').textContent = cur.dur.toFixed(2) + 's' + (Math.abs(eff - cur.dur) > 0.004 ? ` (${eff.toFixed(2)})` : '');
  $('#tl-astack').innerHTML = ['in', 'loop', 'out'].map(k => `<span data-s="${k}" class="${a[k].type !== 'none' ? 'on' : ''}">${{ in: 'In', out: 'Out', loop: 'Loop' }[k]}: ${a[k].type !== 'none' ? txaName(k, a[k].type) + ' ' + a[k].dur.toFixed(2) + 's' : '—'}</span>`).join('');
  $('#tl-anote').innerHTML = (TXA_NOTE[cur.type] || '') + (Math.abs(eff - cur.dur) > 0.004 && sl !== 'loop' ? ' In + Out are longer than the clip, so both are squeezed to fit.' : '');
  const n = ['in', 'out', 'loop'].filter(k => a[k].type !== 'none').length;
  $('#tl-anim-tag').textContent = n ? n + ' on' : ''; $('#tl-anim-tag').classList.toggle('hidden', !n);
}
function tlAnimPreview(c, sl) {
  const L = c.dur / FPS, [din, dout] = txaDurs(c.anim, L), back = tlFrame();
  let a = c.start, b = c.start + c.dur;
  if (sl === 'in') b = Math.min(b, c.start + Math.round(din * FPS) + 14);
  else if (sl === 'out') a = Math.max(c.start, c.start + c.dur - Math.round(dout * FPS) - 16);
  else { a = c.start + Math.round(din * FPS); b = Math.min(b, a + Math.round(c.anim.loop.dur * 2 * FPS) + 2); }
  if (TL.playing) tlPause();
  tlSeekF(a); tlPlay(); TL.prv = { end: b, back: back >= c.start && back < c.start + c.dur ? back : Math.min(c.start + c.dur - 1, c.start + Math.round(din * FPS)) };
}
$('#tl-aslot').addEventListener('click', e => { const b = e.target.closest('button'), c = tlSelClip(); if (!b || !c || !c.anim) return; TL.aslot = b.dataset.s; tlPaintAnim(c); });
$('#tl-astack').addEventListener('click', e => { const b = e.target.closest('[data-s]'), c = tlSelClip(); if (!b || !c || !c.anim) return; TL.aslot = b.dataset.s; tlPaintAnim(c); });
$('#tl-agrid').addEventListener('click', e => { const b = e.target.closest('button'), c = tlSelClip(); if (!b || !c || !c.anim) return;
  tlPush(); const s0 = c.anim[TL.aslot]; s0.type = b.dataset.p; if (TXA_DEF[s0.type]) s0.dur = TXA_DEF[s0.type];
  tlChanged(); if (s0.type !== 'none') tlAnimPreview(c, TL.aslot); });
$('#tl-adur').addEventListener('input', e => { const c = tlSelClip(); if (!c || !c.anim) return; if (!tlFxPushed) { tlPush(); tlFxPushed = true; }
  c.anim[TL.aslot].dur = clamp(Math.round(+e.target.value * 100) / 100, 0.1, 2); TL.dirtyTL = true; tlPaintAnim(c); });
$('#tl-adur').addEventListener('change', () => { tlFxPushed = false; const c = tlSelClip(); if (c && c.anim) tlAnimPreview(c, TL.aslot); });

