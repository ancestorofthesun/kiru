/* ------------------------------------------------- Step 2 panel: the selected cut */
let pickTarget = null, insScrub = false, playSecEnd = null;
const ivid = $('#ivid'), drop = $('#drop'), clCuts = $('#cl-cuts');
let pickPane = null;
$('#file-clip').onchange = e => { if (e.target.files.length) handleFiles([...e.target.files], pickTarget, pickPane); e.target.value = ''; pickPane = null; };
drop.onclick = () => { pickTarget = selSec() || null; pickPane = null; $('#file-clip').click(); };

/* layout toggle + the triptych panes */
$('#layout').onclick = e => {
  const b = e.target.closest('button'), s = selSec(); if (!b || !s) return;
  let rec = recOf(s);
  const want = b.dataset.l, cur = isTri(rec) ? rec.layout : 'single';
  if (want === cur || b.disabled) return;
  if (!rec) rec = S.cut[s.key] = { b: null, fill: S.lastFill, speed: 1, sync: false, start: null };
  rec.paneSets = rec.paneSets || {};
  if (rec.panes && (rec.layout === 'tri' || rec.layout === 'duo' || rec.layout === 'split')) rec.paneSets[rec.layout] = rec.panes;   // each layout keeps its own panes
  if (want === 'single') {
    rec.layout = 'single';          // panes are kept, so switching back restores them
  } else {
    const n = want === 'duo' || want === 'split' ? 2 : 3;
    let ps = rec.paneSets[want];
    if (!ps) { ps = emptyPanes(n); const k = n === 2 ? 0 : 1; ps[k].b = rec.b; ps[k].fill = rec.fill || 'crop'; }
    rec.panes = ps; rec.layout = want; syncPrimary(rec);
    S.selPane = rec.panes.findIndex(p => !p.b); if (S.selPane < 0) S.selPane = mainPane(rec);
  }
  recalcClips(); refreshClipUI();
};
const triEl = $('#tri');
triEl.addEventListener('click', e => {
  const pn = e.target.closest('.pane'), s = selSec(), rec = recOf(s); if (!pn || !isTri(rec)) return;
  S.selPane = +pn.dataset.k;
  if (!rec.panes[S.selPane].b) { pickTarget = s; pickPane = S.selPane; $('#file-clip').click(); }
  paintCutCard(); renderBin();
});
triEl.addEventListener('dragover', e => { e.preventDefault(); const pn = e.target.closest('.pane'); triEl.querySelectorAll('.pane').forEach(x => x.classList.toggle('over', x === pn)); });
triEl.addEventListener('dragleave', e => { if (!triEl.contains(e.relatedTarget)) triEl.querySelectorAll('.pane').forEach(x => x.classList.remove('over')); });
triEl.addEventListener('drop', e => {
  e.preventDefault(); const pn = e.target.closest('.pane'), s = selSec(); if (!pn || !s) return;
  S.selPane = +pn.dataset.k; handleFiles([...e.dataTransfer.files], s, S.selPane);
});
$('#tri-ctl').addEventListener('click', e => {
  const pc = e.target.closest('.pc'), s = selSec(), rec = recOf(s); if (!pc || !isTri(rec)) return;
  const k = +pc.dataset.k, pp = rec.panes[k], fb = e.target.closest('button[data-pf]'), was = S.selPane;
  S.selPane = k;
  if (fb) pp.fill = fb.dataset.pf;
  else if (e.target.closest('.prm')) { pp.b = null; syncPrimary(rec); recalcClips(); refreshClipUI(); return; }
  else if (e.target.classList.contains('pmir')) pp.mirror = e.target.checked;
  else if (e.target.classList.contains('pmute')) pp.mute = e.target.checked;
  else if (e.target.closest('.pfollow')) { pp.start = null; recalcClips(); paintCutCard(); peekCut(s); return; }
  else if (e.target.closest('.pstart, .pvol')) { if (was !== k) { paintCutCard(); renderBin(); } return; }   // sliders are handled on 'input'
  paintCutCard(); renderBin(); peekCut(s);
});
/* pane sliders: update live without rebuilding the card (so the drag isn't interrupted) */
$('#tri-ctl').addEventListener('input', e => {
  const pc = e.target.closest('.pc'), s = selSec(), rec = recOf(s); if (!pc || !isTri(rec)) return;
  const pp = rec.panes[+pc.dataset.k], t = pc.querySelectorAll('.ps .t b');
  if (e.target.classList.contains('pstart')) {
    pp.start = +e.target.value; t[0].textContent = fmt2(pp.start); t[0].classList.add('own'); peekCut(s);
  } else if (e.target.classList.contains('pvol')) { pp.vol = +e.target.value; t[1].textContent = pp.vol + '%'; }
});
$('#tri-ctl').addEventListener('change', e => { if (e.target.closest('.pstart, .pvol')) paintCutCard(); });
$('#tri-fit').onclick = e => {
  const b = e.target.closest('button'), rec = recOf(selSec()); if (!b || !isTri(rec)) return;
  rec.triFit = b.dataset.tf;
  // the panes that stretch to close the gaps switch to Stretch (you can still change any pane's fill after)
  if (rec.triFit === 'sides') { rec.panes[0].fill = 'stretch'; rec.panes[2].fill = 'stretch'; }
  if (rec.triFit === 'all') rec.panes.forEach(pp => { pp.fill = 'stretch'; });
  if (rec.triFit === 'custom' && !rec.triW) rec.triW = [33.3, 33.4, 33.3];
  paintCutCard();
};
/* Custom triptych widths: moving one pane shares the difference between the other two, so they always add up to 100% */
for (const k of [0, 1, 2]) $('#tw' + k).addEventListener('input', ev => {
  const rec = recOf(selSec()); if (!isTri(rec)) return;
  const w = (rec.triW || [33.3, 33.4, 33.3]).slice(), v = clamp(+ev.target.value, 10, 80), others = [0, 1, 2].filter(j => j !== k);
  const rest = 100 - v, cur = others.reduce((a, j) => a + w[j], 0) || 1;
  let a = clamp(w[others[0]] * rest / cur, 10, 80), b = rest - a;
  if (b < 10) { b = 10; a = rest - 10; } if (b > 80) { b = 80; a = rest - 80; }
  w[k] = v; w[others[0]] = a; w[others[1]] = b; rec.triW = w; rec.triFit = 'custom';
  paintCutCard();
});
/* Duo: gap / no gap + the width split */
$('#duo-fit').onclick = e => {
  const b = e.target.closest('button'), rec = recOf(selSec()); if (!b || !rec || rec.layout !== 'duo') return;
  rec.duoFit = b.dataset.df;
  if (rec.duoFit === 'all') rec.panes.forEach(pp => { pp.fill = 'stretch'; });   // no gap: both panes stretch (change any pane after)
  paintCutCard(); peekCut(selSec());
};
function setDuoW(v) { const rec = recOf(selSec()); if (!rec || rec.layout !== 'duo') return; rec.duoW = clamp(Math.round(v), 20, 80); paintCutCard(); peekCut(selSec()); }
$('#duo-w').addEventListener('input', e => setDuoW(+e.target.value));
function setSplitH(v) { const rec = recOf(selSec()); if (!rec || rec.layout !== 'split') return; rec.splitH = clamp(Math.round(v), 20, 80); paintCutCard(); peekCut(selSec()); }
$('#split-h').addEventListener('input', e => setSplitH(+e.target.value));
$('#split-presets').onclick = e => { const b = e.target.closest('button'); if (b) setSplitH(+b.dataset.h); };
$('#duo-presets').onclick = e => { const b = e.target.closest('button'); if (b) setDuoW(+b.dataset.w); };
/* single-video sound */
$('#aud-vol').addEventListener('input', e => { const rec = recOf(selSec()); if (!rec) return; rec.vol = +e.target.value; $('#aud-vol-v').textContent = rec.vol + '%'; paintCutRow(selSec()); });
$('#aud-mute').addEventListener('change', e => { const rec = recOf(selSec()); if (!rec) return; rec.mute = e.target.checked; paintCutCard(); paintCutRow(selSec()); });
function paintTri(s, rec) {
  const tri = isTri(rec), duo = tri && rec.layout === 'duo', split = tri && rec.layout === 'split';
  $('#drop').classList.toggle('hidden', tri);
  ['#tri', '#tri-ctl', '#tri-note'].forEach(q => $(q).classList.toggle('hidden', !tri));
  $('#tri-fit').classList.toggle('hidden', !tri || duo || split);
  $('#split-h-box').classList.toggle('hidden', !split);
  if (split) {
    const h = rec.splitH || 50, el = $('#split-h'); if (document.activeElement !== el) el.value = h;
    $('#split-h-v').textContent = `${h} / ${100 - h}`;
    $('#split-presets').querySelectorAll('button').forEach(b => b.classList.toggle('on', +b.dataset.h === h));
  }
  $('#duo-fit').classList.toggle('hidden', !duo); $('#duo-w-box').classList.toggle('hidden', !duo);
  if (duo) {
    const w = rec.duoW || 50, el = $('#duo-w'); if (document.activeElement !== el) el.value = w;
    $('#duo-w-v').textContent = `${w} / ${100 - w}`;
    $('#duo-fit').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.df === (rec.duoFit || 'all')));
    $('#duo-presets').querySelectorAll('button').forEach(b => b.classList.toggle('on', +b.dataset.w === w));
  }
  $('#tri-w').classList.toggle('hidden', !tri || duo || split || rec.triFit !== 'custom');
  if (tri && !duo && !split && rec.triFit === 'custom') { const w = rec.triW || [33.3, 33.4, 33.3];
    w.forEach((v, k) => { const el = $('#tw' + k); if (document.activeElement !== el) el.value = Math.round(v); $(`#tw${k}-v`).textContent = Math.round(v) + '%'; }); }
  $('#fill-lbl').classList.toggle('hidden', tri); $('#fill').classList.toggle('hidden', tri);
  $('#layout').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.l === (tri ? rec.layout : 'single')));
  for (const [l, tip] of [['duo', 'Two videos side by side'], ['tri', 'Three videos side by side'], ['split', 'Two videos stacked: top and bottom']]) { const tb = $(`#layout button[data-l="${l}"]`); tb.disabled = false; tb.title = tip + ' (works in every shape: 16:9, 9:16, 1:1...)'; }
  paintSpdScope(s, rec);
  if (!tri) return;
  const NM = paneNames(rec), sel = clamp(S.selPane | 0, 0, rec.panes.length - 1), geo = triGeom(rec);
  $('#tri-ctl').style.gridTemplateColumns = `repeat(${rec.panes.length},minmax(0,1fr))`;
  $('#tri-fit').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.tf === (rec.triFit || 'all')));
  triEl.classList.toggle('vert', !!geo.vert);
  triEl.style.gridTemplateColumns = geo.vert ? '1fr' : geo.w.map(x => x + 'fr').join(' ');
  triEl.style.gridTemplateRows = geo.vert ? geo.h.map(x => x + 'fr').join(' ') : '';
  triEl.style.gap = geo.gap ? '5px' : '0';
  triEl.innerHTML = rec.panes.map((pp, k) => {
    const e = pp.b && S.binById[pp.b];
    const st = !e ? '' : e.status === 'uploading' ? `Uploading ${e.pct || 0}%` : e.status === 'processing' ? 'Converting&hellip;' : e.status === 'error' ? 'Upload failed' : '';
    const img = e && e.thumb ? `<div class="pimg f-${pp.fill || 'crop'}${pp.mirror ? ' mir' : ''}" style="background-image:url('${e.thumb}')"></div>` : '';
    const body = !e ? `<div class="pempty"><span class="plus">+</span><b>${NM[k]}</b><span>drop a video<br>or click</span></div>` : st ? `<div class="pempty"><span>${st}</span></div>` : '';
    return `<div class="pane${e ? ' filled' : ''}${k === sel ? ' sel' : ''}" data-k="${k}">${img}${body}<span class="ptag">${NM[k].toUpperCase()}${pp.mirror ? ' &middot; &#8644;' : ''}${tfOn(pp.tf) ? ' &middot; &#8853;' : ''}</span></div>`;
  }).join('');
  $('#tri-ctl').innerHTML = rec.panes.map((pp, k) => {
    const e = pp.b && S.binById[pp.b];
    return `<div class="pc${k === sel ? ' sel' : ''}" data-k="${k}"><span class="hd">${NM[k].toUpperCase()}</span><span class="nm">${e ? esc(e.name) : '<i>empty</i>'}</span>` +
      (k !== 1 || rec.layout !== 'tri' ? `<label class="chk"><input type="checkbox" class="pmir"${pp.mirror ? ' checked' : ''}> Mirror</label>` : '<span class="sub2">&nbsp;</span>') +
      `<div class="seg">${[['crop', 'Crop'], ['fit', 'Fit'], ['stretch', 'Stretch']].map(([f, l]) => `<button data-pf="${f}" class="${(pp.fill || 'crop') === f ? 'on' : ''}">${l}</button>`).join('')}</div>` +
      (e ? paneStartAudio(s, pp, e) : '') +
      (e ? '<button class="link prm">&#10005; remove</button>' : '') + '</div>';
  }).join('');
}
/* per-pane start (own, or following the main "Start in clip") + per-pane sound */
function paneStartAudio(s, pp, e) {
  const own = pp.start != null, st = own ? pp.start : (s.clipStart || 0), mx = Math.max(0.01, (e.dur || 1) - 0.05);
  const vol = pp.vol == null ? 100 : pp.vol;
  return `<div class="ps"><div class="t"><span>Start in clip</span><b class="${own ? 'own' : ''}">${fmt2(Math.min(st, mx))}</b></div>` +
    `<input type="range" class="pstart" min="0" max="${mx.toFixed(2)}" step="0.01" value="${Math.min(st, mx).toFixed(2)}">` +
    `<div class="t">${own ? '<button class="link pfollow">&#8634; follow main</button>' : '<span>follows main start</span>'}</div></div>` +
    `<div class="ps"><div class="t"><span>Audio</span><b>${pp.mute ? 'muted' : vol + '%'}</b></div>` +
    (e.audio === false ? '<span class="nosnd">this video has no sound</span>' :
      `<input type="range" class="pvol" min="0" max="200" step="5" value="${vol}"${pp.mute ? ' disabled' : ''}>` +
      `<label class="chk"><input type="checkbox" class="pmute"${pp.mute ? ' checked' : ''}> Mute</label>`) + '</div>';
}
drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over'); });
drop.addEventListener('dragleave', () => drop.classList.remove('over'));
drop.addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('over'); handleFiles([...e.dataTransfer.files], selSec() || null); });

/* show the cut in the big preview: a still a little way in, so start/speed changes are visible */
function peekCut(s) { pause(); S.t = s.start + Math.min(0.5, (s.f1 - s.f0) / FPS * 0.6); }
function playCut(s) { playRange(Math.max(S.a, s.start - 0.5), s.end + 0.05); }

$('#cut-start').addEventListener('input', e => {
  const s = selSec(), rec = recOf(s); if (!rec) return;
  rec.start = +e.target.value; insScrub = true; recalcClips(); paintCutCard(); paintCutRow(s); peekCut(s);
  ivid.pause(); ivid.currentTime = rec.start;
});
$('#cut-start').addEventListener('change', () => { insScrub = false; });
$('#cut-start-auto').onclick = () => { const s = selSec(), rec = recOf(s); if (!rec) return; rec.start = null; recalcClips(); renderClipsPanel(); };
$('#spd-scope').onclick = e => { const b = e.target.closest('button'); if (!b || b.disabled) return; S.spdScope = b.dataset.sc === 'all' ? 'all' : +b.dataset.sc; if (S.spdScope !== 'all') S.selPane = S.spdScope; paintCutCard(); };
$('#spd-follow').onclick = () => { const s = selSec(), rec = recOf(s), p = rec && isTri(rec) && S.spdScope !== 'all' ? rec.panes[S.spdScope] : null; if (!p) return;
  pushUndo(); delete p.own; delete p.speed; delete p.sync; delete p.curve; recalcClips(); paintCutCard(); paintCutRow(s); peekCut(s); };
function setSpeed(v, playAfter) {
  const s = selSec(), rec = spdT(); if (!rec) return;
  rec.speed = clamp(Math.round(v * 100) / 100, SPEED_MIN, SPEED_MAX); rec.sync = false;
  recalcClips(); paintCutCard(); paintCutRow(s);
  if (playAfter && $('#speed-play').checked) playCut(s); else peekCut(s);
}
/* the slider is logarithmic (0.1x .. 5x), so 0.25x / 0.5x are as easy to hit as 2x / 4x */
const speedFromSlider = v => Math.round(Math.pow(2, v) * 100) / 100;
$('#speed').addEventListener('input', e => setSpeed(speedFromSlider(+e.target.value), false));
$('#speed').addEventListener('change', e => setSpeed(speedFromSlider(+e.target.value), true));
