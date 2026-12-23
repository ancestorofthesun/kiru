/* ------------------------------------------ Macro Sections & cut grid */
const emptyEdits = () => ({ moved: {}, removed: [], added: [], style: {} });   // style: pid -> {kind, str}
const THUMP_COL = { zoom: ACC, flicker: '#8fd3ff', fade: '#c08cff', shake: '#ff9d5c', spark: '#fff2a8', slam: '#ff5d6c' };
const hasEdits = m => Object.keys(m.edits.moved).length || m.edits.removed.length || m.edits.added.length;
function recolor() {             // neighbours never share a colour; keep existing colours where possible
  S.macros.forEach((m, i) => {
    const prev = S.macros[i - 1] && S.macros[i - 1].color, next = S.macros[i + 1] && S.macros[i + 1].color;
    if (m.color && m.color !== prev && m.color !== next) return;
    const used = new Set(S.macros.map(x => x.color));
    m.color = MACRO_COLORS.find(c => c !== prev && c !== next && !used.has(c)) || MACRO_COLORS.find(c => c !== prev && c !== next);
  });
}
const macroName = i => { const n = macroName0(i), m = /^(.*?)( \d+)?$/.exec(n); return T(m[1]) + (m[2] || ''); };      // (section names are painted on canvases too)
function macroName0(i) {          // "Chorus 2" when a label repeats
  const lab = S.macros[i].label, same = S.macros.filter(m => m.label === lab);
  return same.length > 1 ? `${lab} ${S.macros.slice(0, i + 1).filter(m => m.label === lab).length}` : lab;
}
const macroIdx = id => S.macros.findIndex(m => m.id === id);
function macroAt(t) {
  for (let i = 0; i < S.macros.length; i++) if (t < S.macros[i].end - 1e-6) return i;
  return S.macros.length - 1;
}
function beatsOf(m) {            // beat indices inside a macro
  const out = [], B = S.an.beats;
  for (let i = 0; i < B.length; i++) { const t = B[i][0]; if (t >= m.start - 0.02 && t < m.end - 0.02) out.push(i); }
  return out;
}
const nextBeatT = i => i + 1 < S.an.beats.length ? S.an.beats[i + 1][0] : S.an.beats[i][0] + ibi;

/* generated cut points for one section (before manual edits) */
function genRaw(m) {
  const B = S.an.beats, out = [{ gid: 'start', t: m.start }], idx = beatsOf(m), r = m.rate;
  if (r === '1/4' || r === '1/2' || r === '1') {
    const n = r === '1/4' ? 4 : r === '1/2' ? 2 : 1;
    for (const i of idx) { const t = B[i][0], nt = nextBeatT(i);
      for (let j = 0; j < n; j++) { const tt = t + j * (nt - t) / n; if (tt < m.end - 0.02) out.push({ gid: `b${i}.${j}`, t: tt }); } }
  } else if (/^h\d$/.test(r)) {             // Hold N (not 'heavy', which also starts with h)
    const k = +r.slice(1); idx.forEach((i, n) => { if (n % k === 0) out.push({ gid: 'b' + i, t: B[i][0] }); });
  } else if (r === 'heavy') { for (const i of idx) if (B[i][2]) out.push({ gid: 'b' + i, t: B[i][0] }); }
  return out;
}
/* final cuts = generated - removed + moved + added; always starts at the section start */
/* a cut / thump that was added by hand (a click, Tap to Cut, a marker, a template...): it lives in edits.added, whatever its id starts with */
const isAdded = (E, id) => !!E && Array.isArray(E.added) && E.added.some(a => a.id === id);
function cutsOf(m) {
  const E = m.edits, minGap = 2 / FPS;
  let cuts = genRaw(m).filter(c => c.gid === 'start' || !E.removed.includes(c.gid))
    .map(c => (c.gid in E.moved ? { gid: c.gid, t: E.moved[c.gid], moved: true } : c));
  cuts = cuts.concat(E.added.map(a => ({ gid: a.id, t: a.t, added: true })));
  cuts = cuts.filter(c => c.gid === 'start' || (c.t > m.start + minGap && c.t < m.end - minGap)).sort((x, y) => x.t - y.t);
  const out = [];
  for (const c of cuts) if (!out.length || c.t - out[out.length - 1].t >= minGap) out.push(c);
  return out;
}
function ghostsOf(m) {           // removed generated cuts, shown faded so they can be restored
  const E = m.edits; return genRaw(m).filter(c => E.removed.includes(c.gid));
}
function snapGrid(t, noSnap) {   // a marker close by wins, else the nearest quarter-beat
  if (!noSnap) { const mk = markerNear(t, 0.12); if (mk != null) return mk; }
  if (noSnap || !S.an.beats.length) return t;
  const B = S.an.beats; let best = t, bd = 1e9;
  for (let i = 0; i < B.length; i++) {
    const b0 = B[i][0], b1 = nextBeatT(i); if (b1 < t - 1 || b0 > t + 1) continue;
    for (let j = 0; j < 4; j++) { const g = b0 + j * (b1 - b0) / 4, d = Math.abs(g - t); if (d < bd) { bd = d; best = g; } }
  }
  return bd < 0.2 ? best : t;
}
function snapBeat(t, noSnap) {
  if (!noSnap) { const mk = markerNear(t, 0.12); if (mk != null) return mk; }
  if (noSnap || !S.an || !S.an.beats.length) return t;
  let best = t, bd = 1e9;
  for (const [bt] of S.an.beats) { const d = Math.abs(bt - t); if (d < bd) { bd = d; best = bt; } }
  return bd < 0.35 ? best : t;
}
function isHeavyGid(gid) { const m = /^b(\d+)(?:\.0)?$/.exec(gid); return !!(m && S.an.beats[+m[1]] && S.an.beats[+m[1]][2]); }

function scBlock() { if (!scLocked()) return false; toast('This is a template project: its timing and effects are locked. Click <b>Unlock Timing</b> in the template bar to change them.', 'bad'); return true; }
function pushUndo() { histCheck(); }            // the change that follows becomes its own step in the global history
function undo() { histUndo(); }
$('#btn-undo').onclick = undo;

/* ---------------------------------------- cuts -> render sections */
function computeSections() {
  const a = S.a, fEnd = Math.round((S.b - a) * FPS), B = S.an.beats;
  let first = null; const cuts = [];
  for (const m of S.macros) for (const c of cutsOf(m)) {
    const f = Math.round((c.t - a) * FPS);
    const item = { key: m.id + ':' + c.gid, mid: m.id, gid: c.gid, f0: f, macroStart: c.gid === 'start', user: !!(c.added || c.moved) };
    if (f < EDGE_F) { first = item; continue; }          // last cut at/before the selection start
    if (f > fEnd - EDGE_F) continue;
    if (cuts.length && f - cuts[cuts.length - 1].f0 < 2) continue;
    cuts.push(item);
  }
  if (!first) first = { key: 's', mid: S.macros[macroAt(a)].id, gid: 'start', macroStart: true };
  const starts = [{ ...first, f0: 0 }, ...cuts];
  // Section starts are soft: a sliver of a cut right before a section start merges into the cut before it,
  // and a section start that would leave a sliver (or a section under 1 s) lets the previous video run across it.
  const ibiF = 60 / ((S.an && S.an.bpm) || 120) * FPS;
  const thr = mid => { const m = S.macros[macroIdx(mid)], bpc = { '1/4': 0.25, '1/2': 0.5, '1': 1, h2: 2, h3: 3, h4: 4, heavy: 2 }[m && m.rate] || 1;
    return Math.max(6, Math.min(FPS, 0.5 * bpc * ibiF)); };
  const spanF = mid => { const m = S.macros[macroIdx(mid)]; return m ? (Math.min(m.end, S.b) - Math.max(m.start, a)) * FPS : 1e9; };
  for (let k = 1; k < starts.length; k++) {
    const c = starts[k]; if (!c.macroStart) continue;
    const prev = starts[k - 1], next = starts[k + 1], nf = next ? next.f0 : fEnd;
    if (k - 1 > 0 && !prev.macroStart && !prev.user && c.f0 - prev.f0 < thr(prev.mid)) { starts.splice(k - 1, 1); k--; }
    else if (!c.user && (nf - c.f0 < thr(c.mid) || spanF(c.mid) < FPS)) { starts.splice(k, 1); k--; }
  }
  return starts.map((c, j) => {
    const f1 = j + 1 < starts.length ? starts[j + 1].f0 : fEnd;
    return { ...c, f1, start: a + c.f0 / FPS, end: a + f1 / FPS, heavy: isHeavyGid(c.gid) };
  });
}
function transFlash(A, B) {
  const k = A.key + '>' + B.key;
  return k in S.tflash ? S.tflash[k] : !!S.macroFlash[A.mid];
}
function transType(A, B) {
  const k = A.key + '>' + B.key;
  return k in S.trans ? S.trans[k] : (A.mid in S.macroTrans ? S.macroTrans[A.mid] : S.transDefault);
}
function secAtFrame(g) {
  const s = S.sections; let lo = 0, hi = s.length - 1;
  if (!s.length || g < 0 || g >= s[hi].f1) return -1;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (s[m].f0 <= g) lo = m; else hi = m - 1; }
  return lo;
}
/* Blur flash options of the cut after section s: { len, blur, white, zoom, spin, mirror } (measured by the template analyzer, or set by hand) */
const TOPT0 = { blur: 100, white: 100, zoom: 22, spin: 0, mirror: null, smear: false };
const TOPT_SMEAR = { blur: 150, white: 0, zoom: 6, spin: 0, mirror: 'h', smear: true };       // the Mirror smear transition = a Blur flash that streaks sideways into its own reflection
function toptOf(s) { const k = pairKey(s); return Object.assign({}, TOPT0, (k && S.topt && S.topt[k]) || {}); }
/* frame-exact data shared by the preview AND the render */
function recalc() {
  const secs = S.sections, n = secs.length, bpm = (S.an && S.an.bpm) || 120;
  for (const s of secs) { s.tin = 0; s.tout = 0; s.ttype = null; }
  for (let i = 0; i < n - 1; i++) {
    const A = secs[i], B = secs[i + 1], type = transType(A, B);
    A.ttype = type; A.tflash = transFlash(A, B);
    let tf = 0;
    if (OVERLAP[type]) {
      const ok_ = pairKey(A), ol = ok_ && S.topt && S.topt[ok_] && (type === 'bflash' || S.topt[ok_].cname) && S.topt[ok_].len;
      tf = ol ? clamp(Math.round(ol / 2) * 2, 2, 30) : S.tlen;      // global Transition speed (a Blur flash can carry its own length)
      tf = Math.min(tf, A.f1 - A.f0, B.f1 - B.f0); tf -= tf % 2;
      if (tf < 2) tf = 0;
    }
    A.tout = tf; B.tin = tf;
  }
  for (const s of secs) { s.clipF0 = s.f0 - s.tin / 2; s.L = (s.f1 - s.f0) + s.tin / 2 + s.tout / 2; s.beatsK = []; s.slowIn = false; s.slowOut = false; }
  for (const s of secs) { s.zOut = false; s.zIn = false; }
  for (let i = 0; i < n - 1; i++) if (SLOW_T[secs[i].ttype] && secs[i].tout > 0) { secs[i].slowOut = true; secs[i + 1].slowIn = true; secs[i].zOut = secs[i].ttype !== 'slowout'; secs[i + 1].zIn = secs[i].ttype !== 'slowin'; }
  // pulse: each section's own pulse rate on the beat grid (independent of the cuts)
  for (const m of S.macros) for (const { t, h, kind, str } of pulsePoints(m)) {
    const g = Math.round((t - S.a) * FPS), i = secAtFrame(g);
    if (i >= 0) secs[i].beatsK.push({ k: g - secs[i].clipF0, h, kind, str });
  }
  recalcClips();
}

function rebuild(force) {
  if (!S.an) return;
  S.a = clamp(S.a, S.an.a0, S.an.b0); S.b = clamp(S.b, S.a + MIN_RANGE, S.an.b0);
  const old = S.sections.map(s => s.key).join(',');
  S.sections = computeSections();
  recalc(); cutKeepApply();
  S.t = clamp(S.t, S.a, S.b);
  fitView(false);
  S.sel = clamp(S.sel, 0, S.sections.length - 1);
  S.msel = clamp(S.msel, 0, S.macros.length - 1);
  renderStructure();
  $('#wave-info').textContent = `selection ${fmt(S.a)} – ${fmt(S.b)} · ${S.macros.length} section${S.macros.length === 1 ? '' : 's'} · ${S.sections.length} cut${S.sections.length === 1 ? '' : 's'} · drag the mint edges to trim · Shift = no beat snap`;
  updateTrimbox(); rememberSel();
  $('#btn-continue').disabled = !S.sections.length;
  $('#btn-continue').innerHTML = `Continue to Clips (${S.sections.length} cuts) &rarr;`;
  for (const st of STEPS.slice(1)) $(`#steps [data-step=${st}]`).disabled = !S.sections.length;
  if (S.phase !== 'structure') renderActive(); updateRenderBtn();
}

/* ---------------------------------------------- Step 1 panel */
$('#mc-label').innerHTML = LABELS.map(l => `<option>${l}</option>`).join('');
$('#rate').innerHTML = RATES.map(([k, a, b]) => `<button data-r="${k}"><span class="a">${a}</span><span class="b">${b}</span></button>`).join('');
const macroList = $('#macro-list'), cutList = $('#cut-list');

function renderStructure() {
  paintMarkers();
  const has = !!S.an;
  $('#st-empty').classList.toggle('hidden', has);
  $('#macro-card').classList.toggle('hidden', !has);
  if (!has) return;
  $('#st-summary').textContent = `${S.macros.length} section${S.macros.length === 1 ? '' : 's'} · ${S.sections.length} cut${S.sections.length === 1 ? '' : 's'}`;
  macroList.innerHTML = S.macros.map((m, i) =>
    `<div class="mpill${i === S.msel ? ' sel' : ''}" data-i="${i}"><span class="sw" style="background:${m.color}"></span>` +
    `<span class="nm">${esc(macroName(i))}</span><span class="rt">${RATE_NAME[m.rate]}</span>` +
    `<span class="tm">${fmt(m.start)} – ${fmt(m.end)}</span></div>`).join('');
  const i = S.msel, m = S.macros[i]; if (!m) return;
  $('#macro-card').style.borderColor = '#fff';
  $('#mc-sw').style.background = m.color;
  const sel = $('#mc-label');
  if (!LABELS.includes(m.label)) sel.insertAdjacentHTML('beforeend', `<option>${esc(m.label)}</option>`);
  sel.value = m.label;
  $('#mc-time').textContent = `${fmt2(m.start)} – ${fmt2(m.end)}`;
  const cuts = cutsOf(m), nb = beatsOf(m).length;
  $('#mc-stats').innerHTML = `<span><b>${(m.end - m.start).toFixed(1)}s</b> long</span><span><b>${nb}</b> beats</span>` +
    `<span><b>${cuts.length}</b> cuts</span><span>energy <b>${Math.round((m.energy || 0) * 100)}%</b></span>`;
  $('#rate').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.r === m.rate));
  $('#mc-mprev').disabled = i === 0; $('#mc-mnext').disabled = i === S.macros.length - 1;
  $('#mc-reset').disabled = !hasEdits(m);
  const ghosts = ghostsOf(m).length;
  $('#cut-count').textContent = `${cuts.length} cuts` + (ghosts ? ` · ${ghosts} removed` : '');
  cutList.innerHTML = cuts.map((c, k) => {
    const end = k + 1 < cuts.length ? cuts[k + 1].t : m.end, out = c.t < S.a - 1e-3 || c.t >= S.b - 1e-3;
    const tag = c.gid === 'start' ? 'section start' : c.added ? 'added' : c.moved ? 'moved' : isHeavyGid(c.gid) ? 'heavy' : '';
    return `<div class="crow${out ? ' out' : ''}" data-t="${c.t}" data-gid="${c.gid}"><span class="n">Cut ${k + 1}</span>` +
      `<span class="t">${fmt2(c.t)}</span><span class="d">${(end - c.t).toFixed(2)}s</span><span class="tag">${tag}</span>` +
      (c.gid === 'start' ? '<span></span>' : '<button class="x" title="Remove this cut">✕</button>') + '</div>';
  }).join('');
}
macroList.addEventListener('click', e => { const p = e.target.closest('.mpill'); if (p) selectMacro(+p.dataset.i, true); });
cutList.addEventListener('click', e => {
  const row = e.target.closest('.crow'); if (!row) return;
  if (e.target.classList.contains('x')) { removeCut(S.macros[S.msel], row.dataset.gid); return; }
  seek(+row.dataset.t); ensureTimeVisible(+row.dataset.t);
});
cutList.addEventListener('mouseover', e => { const row = e.target.closest('.crow'); S.hoverCut = row ? +row.dataset.t : null; });
cutList.addEventListener('mouseleave', () => S.hoverCut = null);
$('#mc-label').onchange = e => { pushUndo(); S.macros[S.msel].label = e.target.value; rebuild(); };
$('#rate').onclick = e => {
  const b = e.target.closest('button'); if (!b) return;
  const m = S.macros[S.msel]; if (m.rate === b.dataset.r && !hasEdits(m)) return;
  pushUndo(); m.rate = b.dataset.r; m.edits = emptyEdits(); rebuild();
};
$('#rate-all').onclick = () => {
  const r = S.macros[S.msel].rate; pushUndo();
  S.macros.forEach(m => { m.rate = r; m.edits = emptyEdits(); }); rebuild();
};
$('#mc-clear').onclick = () => {
  if (!S.an || !S.macros.length) return; pushUndo(); let n = 0;
  cutEdit(() => { for (const m of S.macros) { n += cutsOf(m).filter(c => c.gid !== 'start' && !c.added).length; m.rate = 'manual'; m.edits.removed = []; m.edits.moved = {}; } rebuild(true); });
  toast(n ? `<b>${n} automatic cut${n === 1 ? '' : 's'}</b> cleared. Cut from scratch with <b>Tap to Cut</b> or by clicking the strip. Ctrl+Z brings them back.` : 'There were no automatic cuts left.', 'ok');
};
$('#mc-reset').onclick = () => { pushUndo(); S.macros[S.msel].edits = emptyEdits(); rebuild(); };
$('#mc-split').onclick = () => {
  const m = S.macros[S.msel], t = snapBeat(S.t);
  if (t < m.start + 1 || t > m.end - 1) { alert('Move the playhead (red line) inside this section, at least 1 second from its edges, then split.'); return; }
  pushUndo();
  const n = { id: ++macroSeq, start: t, end: m.end, label: m.label, energy: m.energy, rate: m.rate, prate: m.prate, edits: emptyEdits(), pedits: emptyEdits() };
  m.pedits = emptyEdits();
  m.end = t; m.edits = emptyEdits();
  S.macros.splice(S.msel + 1, 0, n); recolor(); rebuild(true);
};
function mergeMacros(i) {         // merge i with i+1, keeps i's name, colour and cut rate
  const A = S.macros[i], B = S.macros[i + 1]; if (!A || !B) return;
  pushUndo(); A.end = B.end; A.edits = emptyEdits(); A.pedits = emptyEdits(); A.energy = Math.max(A.energy || 0, B.energy || 0);
  S.macros.splice(i + 1, 1); S.msel = i; recolor(); rebuild(true);
}
$('#mc-mprev').onclick = () => mergeMacros(S.msel - 1);
$('#mc-mnext').onclick = () => mergeMacros(S.msel);

function selectMacro(i, zoom) {
  S.msel = clamp(i, 0, S.macros.length - 1);
  const m = S.macros[S.msel];
  if (zoom) { const pad = (m.end - m.start) * 0.04; setView(m.start - pad, m.end - m.start + 2 * pad); }
  renderStructure();
}

/* manual cut edits */
/* A cut edit keeps the rest of the edit as it is: every clip stays on the frames it was on, a moved cut trims or
   extends the two clips beside it, a new cut splits the clip under it, and a transition stays on its own boundary. */
let CUTK = null;
function cutShortOf(s) {           // seconds a clip runs past its own end in this cut (0 = long enough)
  const rec = recOf(s), e = rec && rec.b && S.binById[rec.b];
  if (!e || !(e.dur > 0.1) || e.kind === 'image' || s.sync) return 0;
  return Math.max(0, s.clipStart + offsetS(s, s.speed || 1, s.L / FPS) - e.dur);
}
function cutEditBegin(drag) {
  if (CUTK || !S.an || !S.sections.length) return;
  const rec = {}; for (const k in S.cut) { const r = S.cut[k]; rec[k] = { start: r.start, speed: r.speed, sync: r.sync }; }
  CUTK = { secs: S.sections, rec, made: [], touched: new Set(), short: {}, trans: { ...S.trans }, topt: { ...S.topt }, tflash: { ...S.tflash } };
  for (const s of S.sections) CUTK.short[s.key] = cutShortOf(s) > 1.5 / FPS;
  if (drag) { const end = () => { for (const ev of ['pointerup', 'pointercancel', 'blur']) removeEventListener(ev, end, true); setTimeout(cutEditEnd, 0); }; for (const ev of ['pointerup', 'pointercancel', 'blur']) addEventListener(ev, end, true); }
}
function cutKeepApply() {
  const B = CUTK; if (!B) return;
  for (const k in B.rec) { const r = S.cut[k], o = B.rec[k]; if (r) { r.start = o.start; r.speed = o.speed; r.sync = o.sync; } }
  for (const k of B.made) delete S.cut[k]; B.made = []; B.touched = new Set();
  S.trans = { ...B.trans }; S.topt = { ...B.topt }; S.tflash = { ...B.tflash };
  const oldPair = {};
  for (let i = 0; i < B.secs.length - 1; i++) { const k = B.secs[i].key + '>' + B.secs[i + 1].key; if (k in B.trans || k in B.topt || k in B.tflash) oldPair[B.secs[i].f1] = k; }
  for (let i = 0; i < S.sections.length - 1; i++) {
    const A = S.sections[i], k2 = A.key + '>' + S.sections[i + 1].key, ok = oldPair[A.f1]; if (!ok || ok === k2) continue;
    for (const M of ['trans', 'topt', 'tflash']) if (ok in B[M] && !(k2 in S[M])) S[M][k2] = JSON.parse(JSON.stringify(B[M][ok]));
  }
  recalc();
  const oldBy = {}; for (const s of B.secs) oldBy[s.key] = s;
  const under = f => B.secs.find(s => s.f0 <= f && f < s.f1);
  for (const s of S.sections) {             // a new cut splits the clip under it
    if (oldBy[s.key]) continue; const rec = S.cut[s.key];
    if (rec && rec.b) { B.touched.add(s.key); continue; }  // a cut that came back has its own clip
    const p = under(s.f0), pr = p && S.cut[p.key]; if (!pr || !pr.b) continue;
    if (pr.sync) { pr.sync = false; pr.speed = clamp(p.speed || 1, SPEED_MIN, SPEED_MAX); }
    const n = JSON.parse(JSON.stringify(pr)); n.start = 0; delete n.loopOk;
    if (n.curve && n.curve.on) { n.curve.on = false; n.speed = clamp(p.speed || 1, SPEED_MIN, SPEED_MAX); }
    S.cut[s.key] = n; B.made.push(s.key); B.touched.add(s.key); B.short[s.key] = B.short[p.key];
  }
  if (B.made.length) recalc();
  for (const s of S.sections) {
    const o = oldBy[s.key], rec = S.cut[s.key];
    if (B.made.includes(s.key)) { const p = under(s.f0); rec.start = Math.max(0, p.clipStart + offsetS(p, p.speed || 1, (s.clipF0 - p.clipF0) / FPS)); continue; }
    if (o) {
      if (!rec || !rec.b) continue;
      const moved = s.clipF0 !== o.clipF0;
      if (moved || s.L !== o.L) B.touched.add(s.key);
      if (rec.sync) continue;                               // Sync to cut refits by itself
      let st = o.clipStart;
      if (moved) { const tau = (s.clipF0 - o.clipF0) / FPS; st = Math.max(0, o.clipStart + (tau >= 0 ? offsetS(o, o.speed || 1, tau) : tau * rateS(o, o.speed || 1, 0))); }
      if (Math.abs(st - s.clipStart) > 0.5 / FPS) rec.start = st;
    }
  }
  recalc();
}
function cutEditEnd() {
  const B = CUTK; if (!B) return; CUTK = null;
  const bad = [];
  for (const s of S.sections) { if (!B.touched.has(s.key) || B.short[s.key]) continue; const rec = recOf(s); if (!rec || rec.loopOk) continue;
    const over = cutShortOf(s); if (over > 1.5 / FPS) bad.push({ s, rec, over }); }
  if (bad.length) cutShortAsk(bad);
}
async function cutShortAsk(bad) {
  const one = bad[0], e = S.binById[one.rec.b], nm = esc((e && e.name) || 'The clip');
  const txt = bad.length === 1
    ? `<b>${nm}</b> ends ${one.over.toFixed(1)} s before cut ${one.s.cutNo} does. <b>Loop</b> plays it again from its start. <b>Slow down</b> stretches it so it lasts for the whole cut.`
    : `<b>${bad.length} clips</b> end before their cuts do now (the first one: <b>${nm}</b>, ${one.over.toFixed(1)} s short). <b>Loop</b> plays each one again from its start. <b>Slow down</b> stretches each one so it lasts for its whole cut.`;
  const slow = await kChoice('Clip is too short, loop or slow down?', txt, 'Slow down', 'Loop');
  if (slow) pushUndo();
  for (const b of bad) { const s = S.sections.find(x => x.key === b.s.key), rec = s && recOf(s), e2 = rec && S.binById[rec.b]; if (!rec || !e2) continue;
    if (!slow) { rec.loopOk = true; continue; }
    const used = offsetS(s, s.speed || 1, s.L / FPS), room = Math.max(0.05, e2.dur - s.clipStart - 1 / FPS);
    let sp = (rec.speed || 1) * room / Math.max(1e-6, used);
    if (sp < SPEED_MIN) { sp = SPEED_MIN; rec.start = Math.max(0, e2.dur - 1 / FPS - used * sp / (rec.speed || 1)); }
    else if (rec.start == null) rec.start = s.clipStart;
    rec.speed = sp; if (rec.curve) rec.curve.on = false;
  }
  recalc(); if (S.phase !== 'structure') renderActive(); autosaveSoon();
  toast(slow ? (bad.length === 1 ? 'Slowed down to fit the cut.' : `${bad.length} clips slowed down to fit their cuts.`) : (bad.length === 1 ? 'It loops.' : 'They loop.'), 'ok');
}
function cutEdit(fn) { cutEditBegin(); try { fn(); } finally { cutEditEnd(); } }
function removeCut(m, gid) {
  if (gid === 'start') return;
  pushUndo();
  cutEdit(() => {
    if (isAdded(m.edits, gid)) { m.edits.added = m.edits.added.filter(a => a.id !== gid); delete S.cut[m.id + ':' + gid]; }
    else { delete m.edits.moved[gid]; m.edits.removed.push(gid); }
    rebuild();
  });
}
function restoreCut(m, gid) { pushUndo(); cutEdit(() => { m.edits.removed = m.edits.removed.filter(g => g !== gid); rebuild(); }); }
let addSeq = 0;
function addCut(m, t) {
  pushUndo();
  let id; do id = 'a' + (++addSeq); while (S.macros.some(x => x.edits.added.some(a => a.id === id)));
  cutEdit(() => { m.edits.added.push({ id, t }); rebuild(); });
}
/* Ripple Extend: dragging a cut with Ripple on makes the cut before it longer / shorter and pushes every later cut along, so nothing
   is overwritten and the edit gets longer / shorter. From the dragged section on, the cuts become hand-placed (they no longer sit on
   the beat grid), each keeps its clip, transition and effects. -> the shift that was really applied (s) */
const RIP = { on: (() => { try { return localStorage.getItem('kiru.ripple') !== '0'; } catch (e) { return true; } })(), t: null };
function rippleRekey(old, nw) {
  if (old === nw) return; if (old in S.cut) { S.cut[nw] = S.cut[old]; delete S.cut[old]; }
  for (const D of [S.trans, S.topt, S.tflash]) for (const k of Object.keys(D || {})) { const [a, b] = k.split('>'); if (a === old || b === old) { D[(a === old ? nw : a) + '>' + (b === old ? nw : b)] = D[k]; delete D[k]; } }
  if (S.selCut === old) S.selCut = nw;
}
function rippleCut(mi, gid, d) {
  const m = S.macros[mi], cuts = cutsOf(m), k = cuts.findIndex(c => c.gid === gid); if (k < 1) return 0;
  const tc = cuts[k].t; d = clamp(d, cuts[k - 1].t + 2 / FPS - tc, S.an.b0 - S.b); if (Math.abs(d) < 0.5 / FPS) return 0;
  let newGid = gid;
  for (let j = mi; j < S.macros.length; j++) { const M = S.macros[j], E = M.edits;
    for (const c of cutsOf(M)) { if (c.gid === 'start') continue; const sh = j > mi || c.t >= tc - 1e-6 ? d : 0;
      if (c.added) { const a = E.added.find(a => a.id === c.gid); if (a) a.t = c.t + sh; continue; }
      let id; do id = 'a' + (++addSeq); while (S.macros.some(x => x.edits.added.some(a => a.id === id)));
      E.added.push({ id, t: c.t + sh }); rippleRekey(M.id + ':' + c.gid, M.id + ':' + id); if (j === mi && c.gid === gid) newGid = id; }
    E.removed = []; E.moved = {}; M.rate = 'manual'; if (j > mi) M.start += d; M.end += d; }
  S.b += d; rebuild(); RIP.t = tc + d; return { d, gid: newGid };
}
function moveCut(m, gid, t) {
  cutEditBegin(true);
  if (isAdded(m.edits, gid)) { const a = m.edits.added.find(a => a.id === gid); if (a) a.t = t; }
  else m.edits.moved[gid] = t;
  rebuild();
}

/* ------------------------------------------------------------------ phases */
function setPhase(p, quiet) {
  if (S.tap && p !== 'pulse') stopTap();            // leaving Pulse while tapping: keep the taps, stop recording
  if (S.tapcut && p !== 'structure') tapCutStop();
  S.phase = p;
  if (window.vxBoot) setTimeout(vxSync, 0);
  for (const st of STEPS) $('#p-' + st).classList.toggle('hidden', p !== st);
  document.querySelectorAll('#steps button').forEach(b => b.classList.toggle('on', b.dataset.step === p || (p === 'overlays' && b.dataset.step === 'polish')));
  document.body.dataset.phase = p;
  if (!quiet) { const pn = $('#p-' + p); pn.classList.remove('enter'); void pn.offsetWidth; pn.classList.add('enter'); }
  $('#hint').innerHTML = p === 'pulse'
    ? '<b>Tap to Sync</b> on the right to tap them in live &middot; <b>Diamonds</b> = thumps (colour = style) &middot; <b>drag</b> to move, <b>click</b> to pick its style / strength or remove it, <b>double-click</b> to add &middot; Shift = snap to frames &middot; Ctrl+Z = undo &middot; scroll = move along &middot; Ctrl+scroll = zoom'
    : p === 'velocity' ? '<b>Click a cut</b> to see its speed &middot; Ctrl+Z = undo'
    : p === 'trans' ? '<b>White bars</b> = slides &middot; click a cut boundary in the list to override it &middot; click the strip to pick a cut'
    : p === 'render' ? 'Check the list on the right, play it through, pick a format, then export.'
    : p === 'overlays' ? '<b>Drag</b> a layer on the preview to move it &middot; drag its <b>corner square</b> to resize &middot; the bars on the strip show when each layer is on screen (click one to pick it)'
    : p === 'polish' ? 'Everything here shows live on the preview &middot; <b>play from the start</b> to see the blur intro, the title and the watermark together.'
    : p === 'structure'
    ? '<b>Click a section name</b> to select it &middot; <b>drag a white cut</b> to move it &middot; <b>click a cut</b> to remove it &middot; <b>double-click</b> to add one &middot; drag a section edge in the name bar &middot; scroll = move along &middot; Ctrl+scroll = zoom'
    : '<b>Click a cut</b> to edit it &middot; <b>drag the picture</b> in the preview to move it (Ctrl+wheel = zoom) &middot; <b>drop a video</b> onto a cut on the strip to give just that cut a clip &middot; &larr;/&rarr; = previous / next cut &middot; scroll = move along &middot; Ctrl+scroll = zoom';
  if (p !== 'clips') $('#ivid').pause();
  if (p === 'structure') renderStructure();
  else { const u = usedMacros(), mi = u.includes(S.msel) ? S.msel : (u[0] || 0);
    if (p === 'clips') selectClipMacro(mi, true); else if (p === 'overlays') renderOverlaysPanel(); else if (p === 'velocity') { if (!selSec() && S.sections[0]) S.selCut = S.sections[0].key; renderVelPanel(); } else selectStepMacro(mi, p !== 'render' && p !== 'polish'); }
  if ((p === 'polish' || p === 'render') && S.intro.on) fetchIntroBeats();
  updateRenderBtn();
}
$('#btn-continue').onclick = () => setPhase('clips');
$('#btn-ripple').classList.toggle('on', RIP.on); $('#btn-bsq').classList.toggle('on', BSQ.on);
$('#btn-bsq').onclick = () => { BSQ.on = !BSQ.on; try { localStorage.setItem('kiru.bsq', BSQ.on ? '1' : '0'); } catch (e) {} $('#btn-bsq').classList.toggle('on', BSQ.on); setOrient(S.orient);
  toast(BSQ.on ? '<b>&frac14; preview on.</b> While you scrub or play, the preview uses a quarter of the pixels so it keeps up; pause and it snaps back to full. The export is unchanged.' : '&frac14; preview off: always the full preview.', 'ok'); };
$('#btn-ripple').onclick = () => { RIP.on = !RIP.on; try { localStorage.setItem('kiru.ripple', RIP.on ? '1' : '0'); } catch (e) {} $('#btn-ripple').classList.toggle('on', RIP.on); toast(RIP.on ? '<b>Ripple on.</b> Dragging a cut pushes the later cuts along; the edit gets longer or shorter.' : '<b>Ripple off.</b> Dragging a cut trims it against its neighbour; nothing else moves.', 'ok'); };
$('#steps').onclick = e => { const b = e.target.closest('button'); if (!b || b.disabled) return; const st = b.dataset.step === 'polish' && S.phase !== 'overlays' && S.phase !== 'polish' ? 'overlays' : b.dataset.step; if (st !== S.phase) setPhase(st); };

/* ----------------------------------------------------------------- the bin */
let binSeq = 0;
const ready = e => e && e.status === 'ready';
const SPEED_MIN = 0.1, SPEED_MAX = 5;
/* every cut has its OWN record: { b: bin id, fill, speed, sync, start (custom) } */
const recOf = s => s && S.cut[s.key];
/* Triptych: rec.layout = 'tri', rec.panes = [left, centre, right] {b, fill, mirror}.
   rec.b is always the "main" video (centre, else left, else right): start / speed / Sync use it. */
/* (isTri = any multi-pane layout: Triptych or Duo; both need 16:9) */
const ASPECTS = { landscape: [1920, 1080, '16:9'], portrait: [1080, 1920, '9:16'], square: [1080, 1080, '1:1'], tall: [1080, 1350, '4:5'], wide: [2560, 1080, '21:9'] };
const isVert = () => ASPECTS[S.orient][1] > ASPECTS[S.orient][0];      // 9:16 and 4:5: panes stack (Split); wider shapes sit side by side
const isTri = rec => !!rec && (rec.layout === 'tri' || rec.layout === 'duo' || rec.layout === 'split');          // every layout works in every shape
const emptyPanes = (n = 3) => n === 2 ? [{ b: null, fill: 'crop', mirror: false }, { b: null, fill: 'crop', mirror: false }]
  : [{ b: null, fill: 'crop', mirror: false }, { b: null, fill: 'crop' }, { b: null, fill: 'crop', mirror: false }];
function syncPrimary(rec) { if (isTri(rec)) { const p = rec.panes; rec.b = twoPane(rec) ? (p[0].b || p[1].b || null) : (p[1].b || p[0].b || p[2].b || null); } }
const recLids = rec => !rec ? [] : isTri(rec) ? rec.panes.map(p => p.b).filter(Boolean) : rec.b ? [rec.b] : [];
const hasVideo = s => { const r = recOf(s); return !!(r && r.b); };
function readyOf(s) {
  const rec = recOf(s), e = rec && S.binById[rec.b];
  if (!ready(e)) return null;
  const c = { b: rec.b, start: s.clipStart || 0, fill: rec.fill || 'crop', speed: s.speed || 1 };
  if (!isTri(rec)) return { c, e };
  const tri = rec.panes.map((p, k) => p.b ? { e: S.binById[p.b], mirror: !!p.mirror, fill: p.fill || 'crop', own: p.start != null, ts: (s.pt && s.pt[k] && s.pt[k].ts) || s, speed: s.pt && s.pt[k] ? s.pt[k].speed : c.speed,
    start: p.start != null ? p.start : c.start, vol: p.vol == null ? 100 : p.vol, mute: !!p.mute, tf: p.tf } : null);
  return tri.some(p => p && !ready(p.e)) ? null : { c, e, tri };
}
const secsOfMacro = mid => S.sections.filter(s => s.mid === mid);
const selSec = () => S.sections.find(x => x.key === S.selCut);

/* Start + speed for every cut.
   Start: custom if you set one, otherwise "auto" = cuts in a section that share a video
   are spread through that video, so each shows a new moment.
   Speed: your manual speed, or (Sync to cut) whatever makes the rest of the clip fill the cut. */
function recalcClips() {
  const groups = {};
  for (const s of S.sections) { const rec = recOf(s); if (rec) (groups[s.mid + '|' + rec.b] = groups[s.mid + '|' + rec.b] || []).push(s); }
  for (const s of S.sections) { s.clipStart = 0; s.speed = 1; s.sync = false; s.override = false; s.autoStart = 0; s.curve = null; s.ctab = null; }
  for (const g in groups) {
    const list = groups[g], rec0 = recOf(list[0]), e = S.binById[rec0.b], D = e && e.dur ? e.dur : 0, n = list.length;
    const base = Math.min(S.mbase[list[0].mid] || 0, Math.max(0, D - 0.1));
    list.forEach((s, k) => {
      const rec = recOf(s), len = s.L / FPS, sp = clamp(rec.speed || 1, SPEED_MIN, SPEED_MAX);
      const gen = velCurve(s, rec, rec.sync ? 1 : sp), cvOn = !!gen || (rec.curve && rec.curve.on);
      s.curve = gen || (cvOn ? { v: rec.curve.v.slice(), u: curveU(rec.curve).slice(), ease: rec.curve.ease !== false } : null);
      s.ctab = cvOn ? curveTable(s.curve, s.L) : null;
      const avail = Math.max(0, D - base - (cvOn ? s.ctab.O[s.L] : len * (rec.sync ? 1 : sp)));
      s.autoStart = base + (n > 1 ? k / (n - 1) : 0) * avail;
      s.override = rec.start != null;
      s.clipStart = s.override ? rec.start : s.autoStart;
      s.sync = !!(rec.sync && D) && !cvOn;
      const slowS = (s.slowIn ? s.tin / FPS : 0) + (s.slowOut ? s.tout / FPS : 0);
      s.speed = s.sync ? Math.max(0.05, (D - s.clipStart) / Math.max(0.05, len - (1 - SLOWMO_RATE) * slowS)) : sp;
      if (cvOn) s.speed = s.ctab.O[s.L] / Math.max(1e-6, s.L / FPS);      // average, for labels
    });
  }
  flowMark();
  // a pane with its own speed: its own speed / Sync / speed graph, timed like the cut itself (same slow-mo windows, same length)
  for (const s of S.sections) { const rec = recOf(s); s.pt = null; if (!isTri(rec)) continue;
    s.pt = rec.panes.map(p => { const e = p.b && S.binById[p.b]; if (!p.own || !e) return null;
      const D = e.dur || 0, len = s.L / FPS, sp = clamp(p.speed || 1, SPEED_MIN, SPEED_MAX), cvOn = !!(p.curve && p.curve.on), start = p.start != null ? p.start : s.clipStart;
      const curve = cvOn ? { v: p.curve.v.slice(), u: curveU(p.curve).slice(), ease: p.curve.ease !== false } : null, ctab = cvOn ? curveTable(curve, s.L) : null;
      const sync = !!(p.sync && D) && !cvOn, slowS = (s.slowIn ? s.tin / FPS : 0) + (s.slowOut ? s.tout / FPS : 0);
      const speed = cvOn ? ctab.O[s.L] / Math.max(1e-6, len) : sync ? Math.max(0.05, (D - start) / Math.max(0.05, len - (1 - SLOWMO_RATE) * slowS)) : sp;
      return { speed, sync, curve, ctab, start, D, ts: Object.assign(Object.create(s), { curve, ctab }) }; }); }
  S.sections.forEach(s => { const l = secsOfMacro(s.mid); s.cutNo = l.indexOf(s) + 1; s.cutsInMacro = l.length; });
}
/* ---- which speed the Speed box edits: the whole cut ("Global"), or one pane of a Duo / Triptych / Split */
function spdT(make) {
  const s = selSec(), rec = recOf(s); if (!rec) return null;
  const k = S.spdScope; if (!isTri(rec) || k == null || k === 'all' || !rec.panes[k] || !rec.panes[k].b) return rec;
  const p = rec.panes[k];
  if (!p.own && make !== false) { p.own = true; p.speed = rec.speed || 1; p.sync = !!rec.sync; p.curve = rec.curve ? JSON.parse(JSON.stringify(rec.curve)) : undefined; }
  return p;
}
function spdView(s, rec) {            // the numbers the Speed box shows for that target
  const k = S.spdScope, p = isTri(rec) && k != null && k !== 'all' ? rec.panes[k] : null, pt = p && s.pt && s.pt[k];
  if (p && p.b && pt) return { tgt: p, pane: k, speed: pt.speed, sync: pt.sync, curve: pt.curve, ctab: pt.ctab, clipStart: pt.start, e: S.binById[p.b] };
  if (p && p.b) return { tgt: p, pane: k, follow: true, speed: s.speed, sync: s.sync, curve: s.curve, ctab: s.ctab, clipStart: p.start != null ? p.start : s.clipStart, e: S.binById[p.b] };
  return { tgt: rec, pane: null, speed: s.speed, sync: s.sync, curve: s.curve, ctab: s.ctab, clipStart: s.clipStart, e: S.binById[rec.b] };
}
function paintSpdScope(s, rec) {
  const box = $('#spd-scope'), tri = isTri(rec); box.classList.toggle('hidden', !tri); $('#spd-follow').classList.add('hidden'); if (!tri) { S.spdScope = 'all'; return; }
  if (S.spdScope !== 'all' && !(rec.panes[S.spdScope] && rec.panes[S.spdScope].b)) S.spdScope = 'all';
  const NM = paneNames(rec);
  box.innerHTML = `<button data-sc="all" class="${S.spdScope === 'all' ? 'on' : ''}" title="The master speed: every pane follows it unless it has its own">Global speed</button>` +
    rec.panes.map((p, k) => `<button data-sc="${k}" class="${S.spdScope === k ? 'on' : ''}"${p.b ? '' : ' disabled'} title="${p.b ? `Give the ${NM[k]} pane its own Speed, Sync to cut and Speed graph` : 'This pane is empty'}">${NM[k]}${p.own ? ' &#9679;' : ''}</button>`).join('');
  const p = S.spdScope !== 'all' ? rec.panes[S.spdScope] : null;
  $('#spd-follow').classList.toggle('hidden', !(p && p.own));
  $('#spd-who').textContent = p ? (p.own ? `${NM[S.spdScope]} pane: its own speed` : `${NM[S.spdScope]} pane: follows Global until you change it`) : 'Global: all panes without their own speed';
}

/* ---------------- Manga Mode: a page becomes its panels; a still that is held gets a slow pan and push-in (Pan & Hold) */
const MANGA = { on: false, rtl: true, hold: true, cache: new Map(), MIN: 20 };
try { Object.assign(MANGA, JSON.parse(localStorage.getItem('kiru.manga') || '{}')); MANGA.cache = new Map(); MANGA.MIN = 20; } catch (e) {}
const mangaSave = () => { try { localStorage.setItem('kiru.manga', JSON.stringify({ on: MANGA.on, rtl: MANGA.rtl, hold: MANGA.hold })); } catch (e) {} };
/* the automatic move of a held still: 61 samples that are stretched over the cut, so a longer hold moves on for as long as it lasts.
   Longer holds push in further (up to +22 %); the direction alternates from cut to cut. Never on a cut that has its own motion. */
function mangaHold(s) {
  if (!MANGA.on || !MANGA.hold || !s || s.L < MANGA.MIN) return null;
  let r; try { r = readyOf(s); } catch (e) { return null; }
  if (!r || !r.e || r.e.kind !== 'photo' || r.tri) return null;
  const sec = Math.min(12, Math.round(s.L / FPS * 2) / 2), dir = (s.cutNo || 0) % 2 ? 1 : -1, key = sec + '|' + dir; let mo = MANGA.cache.get(key);
  if (!mo) { const N = 61, q = j => j / (N - 1), zoom = Math.min(0.22, 0.03 * sec + 0.04);
    mo = { raw: { rec: { n: N, dx: Array.from({ length: N }, (_, j) => Math.round(dir * 0.028 * (2 * q(j) - 1) * 1e4) / 1e4), dy: Array.from({ length: N }, (_, j) => Math.round(-0.018 * (2 * q(j) - 1) * 1e4) / 1e4),
      sc: Array.from({ length: N }, (_, j) => Math.round((1.06 + zoom * q(j)) * 1e4) / 1e4), rot: new Array(N).fill(0) } } };
    MANGA.cache.set(key, mo); }
  return mo;
}
async function mangaFiles(files, target) {            // Manga Mode: pages are split; the panels (and any other file) go to the target cut and the empty cuts after it
  const got = [];
  for (const f of files) { if (mangaIsPage(f)) got.push(...(await mangaAdd(f) || [])); else { got.push(addToBin(f)); refreshClipUI(); } }
  if (!target || !got.length) return;
  const slots = [target]; for (let j = S.sections.indexOf(target) + 1; j < S.sections.length && slots.length < got.length; j++) if (!hasVideo(S.sections[j])) slots.push(S.sections[j]);
  got.forEach((e, n) => { if (e && n < slots.length) assignCut(slots[n], e.lid); });
}
async function mangaAdd(file) {
  const first = { lid: 'c' + (++binSeq), name: file.name, color: CLIP_COLORS[(binSeq - 1) % CLIP_COLORS.length], status: 'uploading', pct: 30, size: file.size || 0 };
  S.bin.push(first); S.binById[first.lid] = first; refreshClipUI();
  try {
    const fd = new FormData(); fdFile(fd, file); fd.append('rtl', MANGA.rtl ? '1' : '0');
    const r = await fetch('/api/manga/panels', { method: 'POST', body: fd }), j = await r.json(); if (!r.ok) throw new Error(j.error || 'failed');
    if (!S.binById[first.lid]) return [];
    const made = [];
    j.panels.forEach((pj, i) => { const e = i ? { lid: 'c' + (++binSeq), color: CLIP_COLORS[(binSeq - 1) % CLIP_COLORS.length] } : first;
      e.name = pj.name || file.name; e.size = 0; if (j.found) e.panel = [i + 1, j.panels.length]; if (i) { S.bin.push(e); S.binById[e.lid] = e; }
      binHydrate(e, pj); made.push(e); if (pj.status === 'processing') pollClip(e); });
    refreshClipUI();
    toast(j.found ? `<b>${j.found} panels</b> found in ${esc(file.name)}. They are in the bin in reading order (${MANGA.rtl ? 'right to left' : 'left to right'}).` : `No separate panels found in <b>${esc(file.name)}</b>, so it was added as one picture.`, 'ok');
    return made;
  } catch (x) { first.status = 'error'; first.error = x.message; refreshClipUI(); return []; }
}
const mangaIsPage = f => !f.localPath && (/^image\/(png|jpe?g|webp|bmp)$/.test(f.type || '') || /\.(png|jpe?g|webp|bmp)$/i.test(f.name || ''));
function mangaPaint() { const b = $('#btn-mangamode'); if (!b) return; b.classList.toggle('on', MANGA.on); $('#manga-opts').classList.toggle('hidden', !MANGA.on);
  $('#manga-rtl').value = MANGA.rtl ? '1' : '0'; $('#manga-hold').checked = MANGA.hold; }
function binHydrate(e, j) {          // server clip info -> bin entry
  Object.assign(e, { id: j.id, url: j.url, dur: j.duration, status: j.status, thumb: j.thumb, w: j.width, h: j.height, audio: !!j.audio, fps: j.fps || 30, kind: j.kind || 'video', error: j.error, alpha: !!j.alpha });
  if (j.thumb) { e.img = new Image(); e.img.src = j.thumb; }
  if (j.image && !e.src) { e.src = j.image; e.full = new Image(); e.full.src = j.image; }
  if (j.path) e.path = j.path;
}
function fdFile(fd, file) {            // an upload, or a file this PC still has at a known place (opening a project)
  if (file.localPath) fd.append('local_path', file.localPath);
  else { fd.append('file', file); if (file.pywebviewFullPath) fd.append('src_path', file.pywebviewFullPath); }
}
function addToBin(file) {
  const miss = S.bin.find(x => x.status === 'missing' && x.name === file.name && (!x.size || !file.size || x.size === file.size));   // a restored project asking for this file
  const lid = miss ? miss.lid : 'c' + (++binSeq);
  const e = miss || { lid, name: file.name, color: CLIP_COLORS[(binSeq - 1) % CLIP_COLORS.length] };
  Object.assign(e, { status: 'uploading', pct: 0, size: file.size || 0 });
  if (!miss) { S.bin.push(e); S.binById[lid] = e; }
  if (!file.localPath && (/^image\/(png|jpe?g|webp|bmp)$/.test(file.type) || /\.(png|jpe?g|webp|bmp)$/i.test(file.name))) { e.src = URL.createObjectURL(file); e.full = new Image(); e.full.src = e.src; }
  const fd = new FormData(); fd.append('tier', DEV.tier); fdFile(fd, file);
  const xhr = new XMLHttpRequest();
  xhr.open('POST', '/api/clip');
  xhr.upload.onprogress = ev => { if (ev.lengthComputable) { e.pct = Math.round(ev.loaded / ev.total * 100); refreshClipUI(); } };
  xhr.onload = () => {
    let j = {}; try { j = JSON.parse(xhr.responseText); } catch (_) {}
    e.xhr = null;
    if (xhr.status !== 200) { if (miss) { e.status = 'missing'; toast(`<b>${esc(file.name)}</b> could not be read (${esc(j.error || 'it may be damaged')}), so <b>${esc(e.name)}</b> is still missing. Pick another file for it.`, 'bad'); }      // a broken stand-in never replaces the missing clip
      else { e.status = 'error'; e.error = j.error || 'Upload failed'; } refreshClipUI(); return; }
    if (!S.binById[e.lid]) { if (j.id && j.status === 'processing') clipCancel(j.id); return; }      // removed while it was uploading
    binHydrate(e, j);
    if (miss) { recalcClips(); if (!S.bin.some(x => x.status === 'missing')) toast('All files are back &mdash; your edit is complete again.', 'ok'); }
    refreshClipUI();
    if (j.status === 'processing') pollClip(e);
  };
  xhr.onerror = () => { e.status = 'error'; e.error = 'Upload failed'; refreshClipUI(); };
  e.xhr = xhr; xhr.onabort = () => { e.xhr = null; };
  xhr.send(fd);
  return e;
}
function pollClip(e) {
  setTimeout(async () => {
    if (!S.binById[e.lid]) return;
    const j = await fetch('/api/clip/' + e.id).then(r => r.json()).catch(() => ({}));
    if (!j.status) return pollClip(e);
    if (j.status === 'processing') { e.ppct = j.pct; e.codec = j.codec; refreshClipUI(); return pollClip(e); }
    e.status = j.status; e.error = j.error;
    Object.assign(e, { dur: j.duration, w: j.width, h: j.height, kind: j.kind || e.kind, thumb: j.thumb || e.thumb, ppct: j.pct, alpha: !!j.alpha });   // photo/GIF converted
    if (j.thumb) { e.img = new Image(); e.img.src = j.thumb; }
    recalcClips(); refreshClipUI();
  }, 1000);
}
const clipCancel = id => fetch(`/api/clip/${id}/cancel`, { method: 'POST' }).catch(() => {});
function removeFromBin(lid) {
  { const e0 = S.binById[lid]; if (e0) { if (e0.xhr) { try { e0.xhr.abort(); } catch (er) {} }
      if (e0.id && e0.status === 'processing' && !(typeof TL !== 'undefined' && TL.media.some(m => m.id === e0.id))) clipCancel(e0.id); } }
  S.bin = S.bin.filter(e => e.lid !== lid); delete S.binById[lid];
  for (const k in S.cut) {
    const r = S.cut[k];
    if (isTri(r)) { r.panes.forEach(p => { if (p.b === lid) p.b = null; }); syncPrimary(r); }
    else if (r.b === lid) delete S.cut[k];
  }
  recalcClips(); refreshClipUI();
}
const isVideo = f => /^(video|image)\//.test(f.type) || VID_RE.test(f.name) || IMG_RE.test(f.name);   // photos + GIFs too
function usedMacros() { const ids = [...new Set(S.sections.map(s => s.mid))]; return ids.map(id => macroIdx(id)).filter(i => i >= 0); }

/* put a video on ONE cut. A new video drops the old custom start (it belonged to the old video). */
/* triptych cuts: `pane` says which pane (default: the selected one, else the first empty one) */
function assignCut(s, lid, pane) {
  const old = recOf(s);
  if (old && (old.layout === 'tri' || old.layout === 'duo' || old.layout === 'split') && old.panes && !isTri(old)) {     // 9:16: a multi-pane cut shows its main video; keep the panes
    if (old.b !== lid) old.start = null;
    old.panes[mainPane(old)].b = lid; old.b = lid; return;
  }
  if (isTri(old)) {
    let k = pane != null ? pane : old.panes.findIndex(p => !p.b);
    if (k < 0) k = S.selCut === s.key ? S.selPane : mainPane(old);
    const prev = old.b; old.panes[k].b = lid; syncPrimary(old);
    if (old.b !== prev) old.start = null;
    return;
  }
  if (old && !old.b && !isTri(old)) { old.b = lid; old.start = null; if (!old.fill) old.fill = S.lastFill; if (!old.layout) old.layout = 'single'; return; }   // a placeholder keeps its speed graph / settings
  S.cut[s.key] = { b: lid, fill: old && old.b ? old.fill : S.lastFill, speed: old ? old.speed : 1, sync: old ? old.sync : false,
                   start: old && old.b === lid ? old.start : null, layout: 'single', panes: old && old.panes };
}
function nextEmptyCut(fromKey) {
  const i = S.sections.findIndex(s => s.key === fromKey);
  for (let j = i + 1; j < S.sections.length; j++) if (!hasVideo(S.sections[j])) return S.sections[j];
  return null;
}
/* files dropped/chosen: first -> the target cut (or pane), the rest -> its other empty panes, then the next empty cuts */
function handleFiles(files, target, pane) {
  files = files.filter(isVideo);
  if (MANGA.on && files.some(mangaIsPage)) { mangaFiles(files, target); return; }
  if (!files.length) return;
  if (!target) { files.forEach(addToBin); refreshClipUI(); return; }
  const rec = recOf(target), slots = [];
  if (isTri(rec)) {
    const ks = pane != null ? [pane] : [];
    rec.panes.forEach((p, k) => { if (!p.b && k !== pane) ks.push(k); });
    if (!ks.length) ks.push(S.selPane);
    ks.forEach(k => slots.push([target, k]));
  } else slots.push([target]);
  for (let j = S.sections.indexOf(target) + 1; j < S.sections.length && slots.length < files.length; j++)
    if (!hasVideo(S.sections[j])) slots.push([S.sections[j]]);
  files.forEach((f, n) => { const e = addToBin(f); if (n < slots.length) assignCut(slots[n][0], e.lid, slots[n][1]); });
  refreshClipUI();
}
function pickFromBin(lid) {
  const s = selSec(); if (S.phase !== 'clips' || !s) return;
  const rec = recOf(s);
  if (isTri(rec)) {
    assignCut(s, lid, S.selPane);
    const nx = rec.panes.findIndex(p => !p.b);
    if (nx >= 0) { S.selPane = nx; recalcClips(); refreshClipUI(); return; }   // next empty pane first
  } else assignCut(s, lid);
  const nx = nextEmptyCut(s.key);
  if ($('#auto-adv').checked && nx) selectCutKey(nx.key, true); else refreshClipUI();
}
function fillEmpty() {
  // (the plain "Backdrop" pictures a template made belong to its cut-out scenes only: never spread them over the other cuts)
  const all = S.bin.filter(e => e.status !== 'error'), own = all.filter(e => !/^Backdrop #[0-9a-f]{6}\.png$/i.test(e.name || '')), usable = own.length ? own : all; if (!usable.length) return;
  let r = 0;
  for (const s of S.sections) {
    const rec = recOf(s);
    if (isTri(rec)) rec.panes.forEach((p, k) => { if (!p.b) assignCut(s, usable[r++ % usable.length].lid, k); });
    else if (!hasVideo(s)) assignCut(s, usable[r++ % usable.length].lid);
  }
  refreshClipUI();
}
$('#fill-empty').onclick = fillEmpty;

const binEl = $('#bin');
function renderBin() {
  const cur = recOf(selSec());
  const h = S.bin.map(e => {
    let st = '';
    if (e.status === 'uploading') st = `<div class="st">Uploading ${e.pct || 0}%</div>`;
    else if (e.status === 'processing') st = `<div class="st">${e.kind === 'photo' ? 'Making a 10 s clip…' : e.kind === 'gif' ? 'Converting GIF…' : `Making preview ${e.ppct || 0}%`}</div>`;
    else if (e.status === 'error') st = `<div class="st err">${esc(e.error || 'failed')}</div>`;
    else if (e.status === 'missing') st = `<div class="st err">File missing &mdash; click to find it</div>`;
    const bg = e.thumb ? `style="background-image:url('${e.thumb}')"` : '';
    const n = Object.values(S.cut).filter(r => recLids(r).includes(e.lid)).length;
    return `<div class="tile${recLids(cur).includes(e.lid) ? ' use' : ''}${e.status === 'missing' ? ' missing' : ''}" data-lid="${e.lid}" ${bg} title="${esc(e.name)}">` +
      `${e.kind && e.kind !== 'video' ? `<span class="kind">${e.kind === 'gif' ? 'GIF' : 'PHOTO'}</span>` : ''}<span class="nm">${esc(e.name)}</span>${st}${n ? `<span class="cnt">on ${n} cut${n > 1 ? 's' : ''}</span>` : ''}` +
      `<span class="bar" style="background:${e.color}"></span><button class="rm" title="Remove from bin">✕</button></div>`;
  }).join('') + '<div class="tile add bgadd" id="bin-bgb" title="Background builder: shapes, bands, halftone, rays, streaks... animated your way, made into a looping clip">&#10022;&nbsp; Background builder</div>' + (S.bin.length ? '<div class="tile add" id="bin-add">&#65291;&nbsp; Add clips</div>'
    : '<div class="tile add bin-empty" id="bin-add" title="Add the videos and pictures this edit is made of"><b>Drop your clips here to start</b><span>videos, pictures or GIFs &middot; or click to choose them</span></div>');
  if (h !== binEl._h || !binEl.firstChild) { binEl.innerHTML = h; binEl._h = h; }          // unchanged = untouched (no thumbnail flash)
  $('#bin-count').textContent = S.bin.length ? '(' + S.bin.length + ')' : '';
}
binEl.addEventListener('click', e => {
  if (e.target.id === 'bin-add') { pickTarget = null; $('#file-clip').click(); return; }
  if (e.target.closest('#bin-bgb')) { bgbOpen('bs'); return; }
  const tile = e.target.closest('.tile[data-lid]'); if (!tile) return;
  if (tile.classList.contains('missing') && !e.target.closest('.rm')) { missOpen(); return; }
  if (e.target.classList.contains('rm')) { removeFromBin(tile.dataset.lid); return; }
  pickFromBin(tile.dataset.lid);
});
binEl.addEventListener('dragover', e => e.preventDefault());
binEl.addEventListener('drop', e => { e.preventDefault(); handleFiles([...e.dataTransfer.files], null); });

