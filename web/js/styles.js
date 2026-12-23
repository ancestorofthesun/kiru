/* ---- My styles: the look and feel of an edit (not its song or clips), saved and used again */
const STY_KEYS = ['tlen', 'mgEase', 'tcol', 'feel', 'pulse', 'vis', 'audio', 'exp', 'orient', 'smoothSlow', 'slowMode', 'vel', 'polish', 'blur'];
const styList = () => { try { const v = JSON.parse(localStorage.getItem('kiru.styles') || '[]'); return Array.isArray(v) ? v : []; } catch (e) { return []; } };
const stySet = L => { try { localStorage.setItem('kiru.styles', JSON.stringify(L)); } catch (e) { toast('The style could not be saved (the browser storage is full).', 'bad'); } };
function styleGrab(name) {
  const st = { v: 1, name, saved: Date.now() };
  for (const k of STY_KEYS) if (S[k] !== undefined && S[k] !== null) st[k] = JSON.parse(JSON.stringify(S[k]));
  if (st.polish && st.polish.title) { st.polish.title.text = ''; st.polish.title.on = false; }          // the words belong to this edit; the look of the title stays
  const cnt = {}; let flash = 0, all = 0;                                                               // transitions: the one used most becomes the style's
  for (let i = 0; i + 1 < S.sections.length; i++) { const t = transType(S.sections[i], S.sections[i + 1]) || 'none'; cnt[t] = (cnt[t] || 0) + 1; all++; try { if (transFlash(S.sections[i], S.sections[i + 1])) flash++; } catch (e) {} }
  st.trans = Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a])[0] || S.transDefault || 'none'; st.flash = all > 0 && flash * 2 > all;
  return st;
}
function styleSave(name) {
  if (!S.an || !S.sections.length) { toast('Make an edit first (song, beat, clips): a style is the look of an edit.', 'bad'); return false; }
  const L = styList().filter(x => x.name !== name); L.unshift(styleGrab(name)); stySet(L.slice(0, 40)); msPaint();
  toast(`Style <b>${esc(name)}</b> saved. <b>Project &rsaquo; My styles</b> puts it on your next edit.`, 'ok'); return true;
}
function styleApply(st) {
  if (!st) return; pushUndo();
  for (const k of STY_KEYS) if (st[k] !== undefined) S[k] = JSON.parse(JSON.stringify(st[k]));
  S.trans = {}; S.macroTrans = {}; S.transDefault = st.trans || 'none'; S.tflash = {}; S.macroFlash = {};
  if (st.flash) for (const m of S.macros) S.macroFlash[m.id] = true;
  S.exp = Object.assign({ fmt: 'h264', q: 'high', scale: 1 }, S.exp); S.audio = Object.assign({ song: 100, clips: 100, fin: 0, fout: 0.25, xf: 30, mute: false }, S.audio);
  setOrient(S.orient); $('#smooth-slow').checked = S.smoothSlow !== false; $('#slow-mode').value = S.slowMode || 'flow';
  recalc(); pulseToUI(); gaMutePaint(); rebuildStage(); renderStructure(); setPhase(S.phase, true); updateRenderBtn();
  toast(`Style <b>${esc(st.name)}</b> is on this edit. Ctrl+Z takes it off again.`, 'ok');
}
function msPaint() {
  const L = styList(), has = !!(S.an && S.sections.length), ago = ts => new Date(ts).toLocaleDateString();
  $('#ms-add').disabled = !has; $('#ms-name').disabled = !has; $('#ms-name').placeholder = has ? 'Name it, e.g. My hype edit' : 'Make an edit first, then save its style here';
  $('#ms-list').innerHTML = L.length ? L.map((st, i) => `<div class="ms-it"><div><b>${esc(st.name)}</b><span>${esc((() => { try { const l = transLabel(st.trans || 'none', !!st.flash); return /undefined/.test(l) ? 'Own transitions' : l; } catch (e) { return 'Own transitions'; } })())}${st.pulse && st.pulse.on ? ' &middot; Pulse' : ''}${st.vel ? ' &middot; Velocity' : ''} &middot; ${({ landscape: '16:9', portrait: '9:16' })[st.orient] || esc(st.orient || '')} &middot; saved ${ago(st.saved)}</span></div>` +
    (has ? `<button class="btn sm primary" data-ms-use="${i}" title="Puts this look on the edit on screen. Ctrl+Z takes it off.">Use on this edit</button>` : '') +
    `<button class="btn sm" data-ms-next="${i}" title="The next song you analyze gets this look by itself">${has ? 'Use on my next edit' : 'Use on my edit'}</button><button class="btn sm" data-ms-del="${i}" title="Delete this style">&#10005;</button></div>`).join('')
    : '<div class="ms-empty">No styles yet. Finish an edit you like, then save its look here.</div>';
}
function msOpen() { $('#proj-pop').classList.add('hidden'); msPaint(); $('#mystyle').classList.remove('hidden'); setTimeout(() => { if (!$('#ms-name').disabled) $('#ms-name').focus(); }, 50); }
const msClose = () => $('#mystyle').classList.add('hidden');
$('#pj-style').onclick = msOpen; $('#ms-x').onclick = msClose;
$('#ms-add').onclick = () => { const nm = $('#ms-name').value.trim(); if (!nm) { toast('Give the style a name first.', 'bad'); $('#ms-name').focus(); return; } if (styleSave(nm)) $('#ms-name').value = ''; };
$('#ms-name').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); $('#ms-add').click(); } });
$('#ms-list').addEventListener('click', e => { const L = styList(), u = e.target.closest('[data-ms-use]'), nx = e.target.closest('[data-ms-next]'), d = e.target.closest('[data-ms-del]');
  if (u) { styleApply(L[+u.dataset.msUse]); msClose(); }
  else if (nx) { try { localStorage.setItem('kiru.pendStyle', JSON.stringify({ st: L[+nx.dataset.msNext], song: S.song ? S.song.id : '' })); } catch (e) {} msClose();
    toast(S.an ? 'Kiru puts this style on the next song you analyze. <b>Project &rsaquo; New project</b> starts one.' : 'Load a song and analyze it: this style goes on by itself.', 'ok'); }
  else if (d) { const st = L[+d.dataset.msDel]; if (st && confirm(`Delete the style "${st.name}"?`)) { L.splice(+d.dataset.msDel, 1); stySet(L); msPaint(); } } });
window.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#mystyle').classList.contains('hidden')) { e.preventDefault(); e.stopImmediatePropagation(); msClose(); } }, true);
setInterval(() => { let p = null; try { p = JSON.parse(localStorage.getItem('kiru.pendStyle') || 'null'); } catch (e) {}           // a style waiting for the next edit
  if (!p || !p.st || !S.song || !S.an || !S.sections.length || S.song.id === p.song || PROJ.busy) return;
  try { localStorage.removeItem('kiru.pendStyle'); } catch (e) {} styleApply(p.st); }, 900);
/* desktop window (Kiru.exe): our own title bar. The header is the drag area; these are its Minimize / Maximize / Close buttons. */
function desktopReady() { if (!(window.pywebview && window.pywebview.api)) return; document.body.classList.add('desktop');
  $('#win-ctl').onclick = e => { const b = e.target.closest('button'); if (!b) return; const api = window.pywebview.api; if (b.dataset.w === 'min') api.win_min(); else if (b.dataset.w === 'max') api.win_max(); else api.win_close(); };
  document.querySelector('header').addEventListener('dblclick', e => { if (e.target.closest('button,input,select,.pop')) return; window.pywebview.api.win_max(); });
  const grip = document.createElement('div'); grip.id = 'win-grip'; grip.title = 'Drag to resize the window'; document.body.appendChild(grip);       // a frameless window has no border to grab
  grip.addEventListener('pointerdown', e => { e.preventDefault(); grip.setPointerCapture(e.pointerId); const x0 = e.screenX, y0 = e.screenY, w0 = window.outerWidth || window.innerWidth, h0 = window.outerHeight || window.innerHeight; let tm = 0;
    const mv = ev => { const now = performance.now(); if (now - tm < 30) return; tm = now; window.pywebview.api.win_resize(w0 + ev.screenX - x0, h0 + ev.screenY - y0); };
    const up = () => { grip.removeEventListener('pointermove', mv); grip.removeEventListener('pointerup', up); }; grip.addEventListener('pointermove', mv); grip.addEventListener('pointerup', up); }); }
window.addEventListener('pywebviewready', desktopReady); desktopReady();
