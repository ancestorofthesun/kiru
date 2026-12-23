/* ============================================================ global Undo / Redo
   One pair of buttons in the top bar for whichever editor is open. The Timeline and the Image Editor keep their own
   stacks; Beat Sync gets a history of the WHOLE edit (cuts, clips per cut, transitions, thumps, text, look, bin...):
   the state is compared after every click / key / drag, and whatever changed becomes one step. */
const HIST_FIELDS = ['macros', 'a', 'b', 'cut', 'mbase', 'trans', 'topt', 'macroTrans', 'transDefault', 'tflash', 'twin', 'wins', 'macroFlash', 'tlen', 'mgEase', 'tcol', 'feel', 'pulse', 'vis', 'audio', 'markers',
  'orient', 'smoothSlow', 'slowMode', 'vel', 'vholds', 'polish', 'blur', 'govs', 'vo'];
const HIST_INTRO = ['on', 'lids', 'rate', 'blur', 'fade', 'afade', 'src', 'cut', 'off', 'len', 'ustart', 'udur'];
const HIST = { cur: null, an: null, undo: [], redo: [], down: false, tm: 0, pool: {}, busy: false, MAX: 150 };
function histSnap() {
  const o = {}; for (const k of HIST_FIELDS) o[k] = S[k];
  o.intro = {}; for (const k of HIST_INTRO) o.intro[k] = S.intro[k];
  o.sl = S.scaffold ? !!S.scaffold.locked : null;
  o.bin = []; for (const e of S.bin) { HIST.pool[e.lid] = e; if (e.status !== 'error') o.bin.push(e.lid); }
  return JSON.stringify(plain(o));
}
function histReset() { HIST.cur = null; HIST.undo = []; HIST.redo = []; HIST.an = null; histCheck(); }
function histCheck() {
  if (HIST.busy || PROJ.busy) return;
  if (!S.an || !S.macros.length) { if (HIST.cur != null) { HIST.cur = null; HIST.undo = []; HIST.redo = []; HIST.an = null; gPaint(); } return; }
  const js = histSnap();
  if (HIST.an !== S.an || HIST.cur == null) { HIST.an = S.an; HIST.cur = js; HIST.undo = []; HIST.redo = []; gPaint(); return; }     // a new song / analysis / project: a fresh history
  if (js === HIST.cur) return;
  HIST.undo.push(HIST.cur); while (HIST.undo.length > undoMax()) HIST.undo.shift();
  HIST.redo = []; HIST.cur = js; gPaint();
}
function histApply(js) {
  HIST.busy = true;
  try {
    const o = JSON.parse(js); if (S.playing) pause(); if (S.tap) stopTap();
    const orient0 = S.orient, sel0 = S.selCut, t0 = S.t, view0 = S.view && { ...S.view }, vf0 = S.viewFull, msel0 = S.msel;
    for (const k of HIST_FIELDS) S[k] = o[k];
    Object.assign(S.intro, o.intro); S.intro.beats = null; S.intro.key = '';
    S.bin = o.bin.map(l => HIST.pool[l]).filter(Boolean); S.binById = {}; for (const e of S.bin) S.binById[e.lid] = e;
    if (S.scaffold && o.sl != null) S.scaffold.locked = o.sl;
    S.msel = clamp(S.msel, 0, S.macros.length - 1); S.govSel = clamp(S.govSel || 0, 0, Math.max(0, (S.govs || []).length - 1));          // (the selected cut is kept through the rebuild, so nothing that marks it is redrawn twice)
    const keep = { cut: S.cut, trans: S.trans, tflash: S.tflash };
    if (S.orient !== orient0) setOrient(S.orient);
    $('#smooth-slow').checked = S.smoothSlow !== false;
    rebuild(true); Object.assign(S, keep); recalcClips(); pulseToUI(); scaffoldPaint();
    S.selCut = sel0 && S.sections.some(x => x.key === sel0) ? sel0 : null;          // the cut you were working on stays selected
    if (msel0 < S.macros.length) S.msel = msel0;
    setPhase(S.phase, true); renderBin(); updateRenderBtn();
    if (view0) { setView(view0.t0, view0.t1 - view0.t0); if (vf0) fitView(true); }          // the strip keeps its zoom, the playhead stays put
    seek(clamp(t0, S.a, S.b));
    quietAnims();                                                               // nothing slides or fades back in: the page just shows the older state
  } finally { HIST.busy = false; }
  HIST.cur = histSnap(); gPaint();
}
/* panels that were re-drawn play their entrance animation again, which reads as the app reloading: jump those to their end */
function quietAnims() {
  try { for (const a of document.getAnimations()) if (a.animationName && /^(stepIn|fadeIn|popIn|rise)$/.test(a.animationName) && a.effect.getComputedTiming().iterations !== Infinity) a.finish(); } catch (e) {}
}
function histUndo() { histCheck(); if (!HIST.undo.length) return; HIST.redo.push(HIST.cur); histApply(HIST.undo.pop()); }
function histRedo() { histCheck(); if (!HIST.redo.length) return; HIST.undo.push(HIST.cur); histApply(HIST.redo.pop()); }
const histSoon = ms => { clearTimeout(HIST.tm); HIST.tm = setTimeout(() => { if (!HIST.down) histCheck(); }, ms); };
window.addEventListener('pointerdown', () => { HIST.down = true; }, true);
for (const ev of ['pointerup', 'pointercancel']) window.addEventListener(ev, () => { HIST.down = false; histSoon(80); }, true);
for (const ev of ['keyup', 'change', 'drop']) window.addEventListener(ev, () => histSoon(350), true);
window.addEventListener('input', () => histSoon(700), true);          // typing / dragging a slider: one step once it settles
setInterval(() => { if (!HIST.down && !document.hidden) histCheck(); }, 1500);
const gMode = () => document.body.classList.contains('tl') ? 'tl' : document.body.classList.contains('img') ? 'img' : document.body.classList.contains('pup') ? 'pup' : document.body.classList.contains('ani') ? 'ani' : 'bs';
function gUndo() { const m = gMode(); if (m === 'tl') tlUndo(); else if (m === 'img') imUndo(); else if (m === 'pup') pupUndo(); else if (m === 'ani') aniUndo(); else histUndo(); gPaint(); }
function gRedo() { const m = gMode(); if (m === 'tl') tlRedo(); else if (m === 'img') imRedo(); else if (m === 'pup') pupRedo(); else if (m === 'ani') aniRedo(); else histRedo(); gPaint(); }
function gPaint() {
  const m = gMode(), u = m === 'tl' ? TL.undo.length : m === 'img' ? IM.undo.length : m === 'pup' ? PUP.undo.length : m === 'ani' ? ANI.undo.length : HIST.undo.length, r = m === 'tl' ? TL.redo.length : m === 'img' ? IM.redo.length : m === 'pup' ? PUP.redo.length : m === 'ani' ? ANI.redo.length : HIST.redo.length;
  const bu = $('#g-undo'), br = $('#g-redo'); bu.disabled = !u; br.disabled = !r;
  bu.title = (u ? `Undo the last change (${u} step${u === 1 ? '' : 's'} back available)` : 'Nothing to undo yet') + ' · Ctrl+Z'; br.title = (r ? 'Redo what you just undid' : 'Nothing to redo') + ' · Ctrl+Shift+Z';
  const b1 = $('#btn-undo'); if (b1) b1.disabled = !HIST.undo.length; const b2 = $('#pu-undo'); if (b2) b2.disabled = !HIST.undo.length;
}
$('#g-undo').onclick = gUndo; $('#g-redo').onclick = gRedo;
/* Timeline safety net: every edit there records its own undo step; should one ever change the timeline without doing so,
   the change is noticed here and the state from before it is put on the stack, so nothing is ever un-undoable. */
const TLW = { cur: null, full: null, n: 0 };
function tlWatch() {
  if (TL.drag || HIST.down || TL.tap) return;           // (Tap to Cut: the whole take is one undo step, made when it starts)
  const full = tlSnap(), o = JSON.parse(full); delete o.sel; const js = JSON.stringify(o);
  if (TLW.cur != null && js !== TLW.cur && TL.undo.length === TLW.n) { TL.undo.push(TLW.full); while (TL.undo.length > undoMax()) TL.undo.shift(); TL.redo = []; tlPaintUndo(); }
  TLW.cur = js; TLW.full = full; TLW.n = TL.undo.length;
}
for (const ev of ['pointerup', 'keyup', 'change']) window.addEventListener(ev, () => setTimeout(tlWatch, 120), true);
