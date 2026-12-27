const snapPaint = () => $('#tt-snap').classList.toggle('on', !SNAP.off);
$('#tt-snap').onclick = () => { SNAP.off = !SNAP.off; try { localStorage.setItem('kiru.snap', SNAP.off ? '0' : '1'); } catch (e) {} snapPaint(); }; snapPaint();
$('#tt-cut').onclick = () => {
  if (!S.an) { spot($('#btn-song'), GUIDE.start[3][0]); return; } if (scLocked()) { scBlock(); return; }
  const m = S.macros[macroAt(S.t)], t = Math.round(S.t * FPS) / FPS; if (!m || t < m.start + 2 / FPS || t > m.end - 2 / FPS || cutsOf(m).some(c => Math.abs(c.t - t) < 2 / FPS)) { toast('There is already a cut here. Move the playhead first.', 'bad'); return; } addCut(m, t); renderActive();
};
function textAt(t) { if (!S.sections.length) return; seek(clamp(t, S.a, S.b)); if (S.phase !== 'overlays') setPhase('overlays'); $('#go-add-text').click(); }
$('#tt-text').onclick = () => { if (!S.an) { spot($('#btn-song'), GUIDE.start[3][0]); return; } textAt(S.t); };
$('#tt-mark').onclick = () => { if (S.an) addMarker(); };
$('#tt-zin').onclick = () => { if (!S.an) return; const { t0, t1 } = S.view, n = Math.max(zoomMin(), (t1 - t0) / 1.6), c = S.t >= t0 && S.t <= t1 ? S.t : (t0 + t1) / 2; setView(c - (c - t0) / (t1 - t0) * n, n); };
const goCut = d => { if (!S.sections.length) return; const i = sectionIndexAt(S.t), s = S.sections[clamp(d < 0 && S.t - S.sections[i].start > .25 ? i : i + d, 0, S.sections.length - 1)]; if (S.phase === 'structure') seek(s.start); else selectCutAt(s.start + 1e-3); };
$('#tp-prev').onclick = () => goCut(-1); $('#tp-next').onclick = () => goCut(1);
$('#top-export').onclick = () => { if (document.body.classList.contains('tl')) { $('#btn-render').click(); return; } if (document.body.classList.contains('pup')) { if (PUP.parts.length) $('#pup-save').click(); else spot($('#pup-empty .btn'), GUIDE.puppet[3][0]); return; } if (document.body.classList.contains('ani')) { if (ANI.scenes.some(s => s.layers.length)) $('#ani-save').click(); else spot($('#ani-addimg'), GUIDE.animation[3][0]); return; } if (document.body.classList.contains('img')) { if (IM.doc) $('#im-export').click(); else spot($('#im-empty-open'), GUIDE.image[3][0]); return; } if (!S.sections.length) { spot($(S.song ? '#btn-range' : '#btn-song'), GUIDE.start[3][0]); return; } setPhase('render'); };
(() => {
  const card = $('#cl-card'), ctl = $('#ctl'); for (const e of card.children) if (e !== ctl && !e.matches('.mc-head,.meta')) e.classList.add('sub-clip');
  card.append($('#cl-flow')); $('#fill-lbl').after($('#fill'));
  const box = document.createElement('div'); box.className = 'card plain'; box.append($('#speedbox')); $('#vel-scroll').prepend(box);
  const more = document.createElement('details'); more.className = 'adv sub-clip'; more.id = 'cl-more'; more.innerHTML = '<summary><span>All cuts in this part</span></summary><div class="advbody"></div>'; const list = $('#cl-cuts'), b = more.querySelector('.advbody'); list.previousElementSibling.previousElementSibling.classList.add('hidden');
  list.before(more); b.append($('#cl-section'), $('#many-bar'), list);
  $('#cl-cuts').closest('#cl-scroll').append(more);
})();
document.body.dataset.sub = 'clip';
new MutationObserver(() => { const s = selSec(), n = s ? String(S.sections.indexOf(s) + 1) : ''; if ($('#cl-sw').textContent !== n) $('#cl-sw').textContent = n; }).observe($('#cl-name'), { childList: true, characterData: true, subtree: true });
function projNamePaint() { const n = (typeof PROJ !== 'undefined' && PROJ.name) || (S.song && S.song.name ? S.song.name.replace(/\.[^.]+$/, '') : ''), e = $('#proj-t'); e.classList.toggle('nm', !!n); e.textContent = n || 'New project'; }
setInterval(projNamePaint, 1000); projNamePaint();
renderBin();
const SMART = { sig: null, an: null, n: 0 };
const cutSig = () => S.sections.map(s => { const r = S.cut[s.key]; return r ? (r.panes ? 'p' : r.b || '') : ''; }).join(), smartOn = () => SET.autoFill !== false;
function smartFill() {
  if (!smartOn() || !S.an || !S.sections.length || S.scaffold || PROJ.busy || HIST.down || MANGA.on || MS_OPEN()) return;
  const n = S.bin.filter(e => e.status !== 'error' && e.status !== 'missing').length; if (!n) return; if (SMART.an !== S.an) { SMART.an = S.an; SMART.sig = null; SMART.n = 0; }
  const sig = cutSig(), empty = /^,*$/.test(sig); if (empty ? SMART.sig != null : !(SMART.sig === sig && n > SMART.n)) return;
  histCheck(); if (!empty) for (const s of S.sections) if (S.cut[s.key]) S.cut[s.key].b = null;
  fillEmpty(); SMART.sig = cutSig(); SMART.n = n; histCheck(); if (empty) toast(gMark('Your clips are on every cut. Swap any of them, or press {Ctrl+Z}.'), 'ok');
}
const MS_OPEN = () => document.body.classList.contains('mstudio') || document.body.classList.contains('alt');
setInterval(() => { try { smartFill(); } catch (e) {} }, 500);
setTimeout(() => { $('#auto-fill').checked = smartOn(); }, 0); $('#auto-fill').onchange = e => { SET.autoFill = e.target.checked; setSave(); };
$('#steps').addEventListener('click', e => { if (e.target.closest('button:not(:disabled)')) return; spot($(S.song ? '#btn-range' : '#btn-song'), GUIDE.start[3][0]); });
$('#rd-checks').addEventListener('click', e => { if (!e.target.closest('[data-fix]')) return; if (S.bin.some(x => x.status !== 'error' && x.status !== 'missing')) fillEmpty(); else { setPhase('clips'); setTimeout(() => spot($('#bin'), GUIDE.start[3][1]), 200); } renderRenderPanel(); });
$('#start-song').onclick = () => $('#btn-song').click(); $('#start-guide').onclick = () => tutStart();
window.addEventListener('drop', e => { const F = [...((e.dataTransfer || {}).files || [])]; if (!F.length || gMode() !== 'bs' || document.body.classList.contains('dl') || e.target.closest('.overlay, #songbar, #p-polish')) return; const a = F.find(isAudioFile); if (a) loadSong(a); }, true);
window.addEventListener('drop', e => { const F = [...((e.dataTransfer || {}).files || [])].filter(isVideo); if (e.defaultPrevented || !F.length || gMode() !== 'bs' || document.body.classList.contains('dl') || e.target.closest('.overlay')) return; e.preventDefault(); handleFiles(F, null); });
document.addEventListener('click', e => { const b = e.target.closest('[data-menu]'), open = document.querySelector('.mnu:not(.hidden)'), in_ = e.target.closest('.mnu');
  if (open && (!in_ || (e.target.closest('button') && !e.target.closest('[data-stay]')))) open.classList.add('hidden');
  if (b) { const m = document.getElementById(b.dataset.menu); if (m && m !== open) { m.classList.remove('hidden', 'up', 'left'); const r = m.getBoundingClientRect(), a = b.getBoundingClientRect(); if (a.bottom + r.height + 14 > innerHeight) m.classList.add('up'); if (a.left + r.width > innerWidth - 10) m.classList.add('left'); } } });
function deskMove() { const b = document.body.classList, app = b.contains('tl') ? '#tlapp' : b.contains('pup') ? '#pupapp' : b.contains('ani') ? '#aniapp' : b.contains('alt') || b.contains('dl') || b.contains('img') ? '' : '.left'; if (!app) return;
  for (const [id, sl] of [['#aspect-box', '.slot-aspect'], ['#gvol', '.slot-vol']]) { const s = document.querySelector(app + ' ' + sl), n = $(id); if (s && n && n.parentNode !== s) s.append(n); } }
new MutationObserver(deskMove).observe(document.body, { attributes: true, attributeFilter: ['class'] }); deskMove();
const TL_EC = { text: ['tl-s-text'], place: ['tl-s-slot', 'tl-s-motion', 'tl-s-crop', 'tl-s-shape', 'tl-s-opacity', 'tl-s-tilt', 'tl-s-mask', 'tl-s-group', 'tl-s-trk'], anim: ['tl-tr-box', 'tl-s-anim', 'tl-s-mo', 'tl-s-mg', 'tl-s-feel'], colour: ['tl-s-mlook', 'tl-s-color', 'tl-s-fx', 'tl-s-bgr', 'tl-s-style'], fx: ['tl-s-mblur', 'tl-s-afx', 'tl-pre-row', 'tl-frame-export'], speed: ['tl-s-time'], audio: ['tl-s-audio', 'tl-s-aufx'] };
for (const t in TL_EC) for (const id of TL_EC[t]) { const e = document.getElementById(id); if (e) e.dataset.ec = t; }
for (const id of ['tl-s-motion', 'tl-s-opacity', 'tl-s-time', 'tl-s-color', 'tl-s-audio', 'tl-s-crop', 'tl-s-mg']) { const e = document.getElementById(id); if (e) e.open = true; }
const tlEcHas = t => TL_EC[t].some(id => { const e = document.getElementById(id); return e && !e.classList.contains('hidden'); });
function tlEcTab(t) { TL.ec = t; $('#tl-fxbody').dataset.ec = t; $('#tl-ectabs').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.e === t)); }
function tlEcPick() { const c = tlSelClip(), box = $('#tl-ectabs'); box.classList.toggle('hidden', !c); if (!c) { TL.ecClip = null; return; }
  const L = Object.keys(TL_EC).filter(tlEcHas); box.querySelectorAll('button').forEach(b => b.classList.toggle('hidden', !L.includes(b.dataset.e)));
  let t = TL.ecWant && L.includes(TL.ecWant) ? TL.ecWant : TL.ec; if (TL.ecClip !== c.id && !TL.ecWant) t = c.text ? 'text' : (tlMediaOf(c) || {}).kind === 'audio' || c.audioOnly ? 'audio' : t === 'text' || t === 'audio' ? 'place' : t; TL.ecWant = null; TL.ecClip = c.id; if (!L.includes(t)) t = L[0]; if (t !== $('#tl-fxbody').dataset.ec || !box.querySelector('.on:not(.hidden)')) tlEcTab(t); }
$('#tl-ectabs').onclick = e => { const b = e.target.closest('button'); if (b) tlEcTab(b.dataset.e); };
{ const p = tlPaintFx; window.tlPaintFx = tlPaintFx = function () { const r = p.apply(this, arguments); tlEcPick(); return r; }; }
$('#tl-splitbtn').onclick = () => tlDo('split'); $('#tl-zinb').onclick = () => tlSetZoom(TL.view.pps * 1.4, tlXof(TL.t * FPS));
document.querySelectorAll('#tl-fxlib .fxchip').forEach(b => { const s = b.querySelector('span:not(.fi)'); if (s && !b.dataset.tt) { b.dataset.tt = 1; } });
const IM_EC = { text: 'im-sec-text', shape: 'im-sec-shape', cut: 'im-sec-sel', place: 'im-sec-tf', style: 'im-sec-style', colour: 'im-sec-fx', fx: 'im-sec-fx' }, IM_FXK = { colour: ['hsb', 'recolor'], fx: ['blur', 'mosaic'] };
function imEcTab(t) { IM.ec = t; $('#im-scroll').dataset.ec = t; $('#im-ectabs').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.e === t));
  if (IM_FXK[t]) { $('#im-sec-fx').dataset.ec = t; if (!IM_FXK[t].includes(IM.fx.kind)) { IM.fx.kind = IM_FXK[t][0]; IM.prev = null; imPaintFx(); } }
  if (t === 'style') imStyleLive(); }
function imStyleLive() { const L = imLayer(); if (!L) return; if (!imStyle || imStyle.id !== L.id) { imStyle = { id: L.id, tab: (imStyle && imStyle.tab) || 'stroke' }; imStylePresets(''); } imStylePaint(); }
function imLayerMarks() { const L = imLayer(); if (L) imPanel(); }
function imEcPick() { const L = imLayer(), on = !!(IM.doc && L), box = $('#im-ectabs'); box.classList.toggle('hidden', !on); $('#im-scroll').classList.toggle('hidden', !on); $('#im-none').classList.toggle('hidden', on); $('#im-who').classList.toggle('hidden', !on); $('#im-lp-layers').classList.toggle('nodoc', !IM.doc); if (!on) { imEcPick.id = null; return; }
  const has = t => t === 'text' ? L.type === 'text' : t === 'shape' ? L.type === 'shape' : t === 'cut' ? L.type === 'image' : true; box.querySelectorAll('button').forEach(b => b.classList.toggle('hidden', !has(b.dataset.e)));
  let t = IM.ec || 'cut'; if (imEcPick.id !== L.id && L.type !== 'image' && t !== 'style' && t !== 'place') t = L.type; if (!has(t)) t = L.type === 'image' ? 'cut' : L.type; imEcPick.id = L.id; if (t !== IM.ec || !box.querySelector('.on:not(.hidden)')) imEcTab(t); else if (t === 'style') imStyleLive();
  $('#im-who-n').textContent = L.name; $('#im-who-t').textContent = L.type === 'text' ? 'Text' : L.type === 'shape' ? 'Shape' : 'Picture';
  const cv = $('#im-who-cv'), c = cv.getContext('2d'); c.clearRect(0, 0, 100, 100); if (L.cv && L.cv.width) { const k = Math.min(100 / L.cv.width, 100 / L.cv.height); try { c.drawImage(L.cv, (100 - L.cv.width * k) / 2, (100 - L.cv.height * k) / 2, L.cv.width * k, L.cv.height * k); } catch (e) {} } }
$('#im-ectabs').onclick = e => { const b = e.target.closest('button'); if (b) { imEcTab(b.dataset.e); imPanel(); } };
$('#im-zr').addEventListener('input', e => { if (IM.doc) imZoomAt(.02 * Math.pow(1600, +e.target.value / 100) / IM.view.z); });
document.addEventListener('pointerdown', e => { if (!e.target.closest('#im-tools')) $('#im-tools').querySelectorAll('.fly:not(.hidden)').forEach(f => f.classList.add('hidden')); }, true);
imEcPick();
function ecTabs(box, scroll, onPick) { const B = $(box), P = $(scroll), go = t => { P.dataset.ec = t; B.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.e === t)); }; B.onclick = e => { const b = e.target.closest('button'); if (b) { go(b.dataset.e); if (onPick) onPick(b.dataset.e); } }; return go; }
const pupEc = ecTabs('#pup-ectabs', '#pup-scroll'), aniEc = ecTabs('#ani-ectabs', '#ani-scroll'), DESK = { mode: '' };
setInterval(() => { const b = document.body.classList;
  if (b.contains('pup')) { const m = PUP.mode, has = PUP.parts.length > 0; $('#pupapp').dataset.mode = m; $('#pupapp').classList.toggle('empty', !has); if (m !== DESK.mode) { DESK.mode = m; if (m === 'poses') pupEc('poses'); else if ($('#pup-scroll').dataset.ec === 'poses') pupEc('bounce'); }
} }, 200);
$('#pup-empty').onclick = e => { const b = e.target.closest('[data-does]'); if (b) $('#' + b.dataset.does).click(); };
const deskPick = (box, get, go) => $(box).addEventListener('click', e => { if (!e.target.closest('.pup-eye,.al-b,#pup-empty')) setTimeout(() => { if (get()) go(); }, 0); });
deskPick('#pup-list', () => PUP.sel && PUP.mode !== 'poses', () => pupEc('part')); deskPick('#pup-view', () => PUP.sel && PUP.mode !== 'poses', () => pupEc('part'));
deskPick('#ani-list', () => ANI.sel, () => aniEc('layer')); deskPick('#ani-view', () => ANI.sel, () => aniEc('layer'));
