/* ---------------------------------------------------- Intro Sequence (Step 5)
   Uses the song BEFORE the selection. Video frame 0 = song time S.a - N/30, so the
   main edit still starts exactly on S.a and the music runs straight into the drop. */
const introFrames = () => Math.floor((S.intro.src === 'edit' ? Math.min(S.intro.len, S.a) : S.a) * FPS + 1e-6);
const introStart0 = () => S.a - introFrames() / FPS;               // song time of video frame 0
/* "Part of my edit": the chosen cut's own video (its main video for Triptych / Duo), from where that cut starts + offset */
const introEditSec = () => S.sections[clamp(S.intro.cut | 0, 0, Math.max(0, S.sections.length - 1))];
function introEditCut() { const s = introEditSec(), r = s && readyOf(s); return r ? { s, e: r.e, start: r.c.start, fill: r.c.fill } : null; }
const introReady = () => S.intro.src === 'edit' ? (c => c ? [c.e] : [])(introEditCut()) : S.intro.lids.map(l => S.binById[l]).filter(e => ready(e));
/* blur clears from "Unblur start" over "Unblur duration" (auto start = it is sharp right on the drop) */
const introUs = () => { const L = introFrames() / FPS; return S.intro.ustart == null ? Math.max(0, L - S.intro.udur) : Math.min(S.intro.ustart, L); };
const introActive = () => S.intro.on && introFrames() >= FPS && introReady().length > 0;
const timeLo = () => introActive() ? introStart0() : S.a;          // earliest time the transport can go
function fetchIntroBeats() {
  const key = S.song ? S.song.id + '|' + S.a.toFixed(3) : '';
  if (!S.song || S.intro.key === key || S.a < 1) return;
  S.intro.key = key; S.intro.loading = true; S.intro.beats = null; renderPolishPanel();
  fetch(`/api/song/${S.song.id}/intro_beats`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ end: S.a }) })
    .then(r => r.json()).then(j => { if (S.intro.key !== key) return; S.intro.beats = j.beats || []; S.intro.err = j.error || ''; })
    .catch(() => { S.intro.beats = []; })
    .finally(() => { S.intro.loading = false; renderPolishPanel(); });
}
/* intro cuts: frames from video frame 0, cutting on the intro's own beats at the chosen rate */
function introCuts() {
  const N = introFrames(), t0 = introStart0(), clips = introReady();
  if (N < FPS || !clips.length) return [];
  if (S.intro.src === 'edit') { const c = introEditCut(); return [{ f0: 0, f1: N, e: c.e, clipStart: c.start + (S.intro.off || 0), fill: c.fill }]; }
  let beats = (S.intro.beats || []).filter(t => t > 0.05 && t < S.a - 0.05);
  if (beats.length < 2) {                                   // no clear beat: continue the song's grid backwards
    const ibi = S.an && S.an.bpm ? 60 / S.an.bpm : 0.5; beats = [];
    for (let t = S.a - ibi; t > 0.05; t -= ibi) beats.unshift(t);
  }
  let pts = beats;
  if (S.intro.rate === '1/2') { pts = []; beats.forEach((t, i) => { pts.push(t); const n = beats[i + 1]; if (n) pts.push((t + n) / 2); }); }
  const hold = { h2: 2, h4: 4 }[S.intro.rate];
  if (hold) pts = beats.filter((_, i) => (beats.length - 1 - i) % hold === 0);   // counted back from the drop
  const fr = [...new Set(pts.map(t => Math.round((t - t0) * FPS)).filter(f => f >= EDGE_F && f <= N - EDGE_F))].sort((a, b) => a - b);
  const bounds = [0, ...fr.filter((f, i, a) => i === 0 || f - a[i - 1] >= 2), N];
  const used = {}, out = [];
  for (let i = 0; i + 1 < bounds.length; i++) {
    if (bounds[i + 1] - bounds[i] < 2) continue;
    const e = clips[out.length % clips.length], f0 = bounds[i], f1 = bounds[i + 1];
    const st = used[e.lid] || 0;                            // each clip carries on where it left off
    out.push({ f0, f1, e, clipStart: e.dur > 0.2 ? st % Math.max(0.1, e.dur - 0.05) : 0 });
    used[e.lid] = st + (f1 - f0) / FPS;
  }
  if (out.length) out[out.length - 1].f1 = N;
  return out;
}
/* intro blur on the preview (same curve as the render) */
function seqSig(g) {          // (global frame: it can clear a little after the drop)
  const g0 = Math.round(introUs() * FPS), F = Math.max(1, Math.round(S.intro.udur * FPS));
  if (g < 0 || g >= g0 + F) return 0;
  const q = g < g0 ? 0 : (g - g0 + 0.5) / F, sig = INTRO_SIG * S.intro.blur / 100 * (1 - q * q * (3 - 2 * q));
  return sig >= INTRO_LEVELS[0] * 0.75 ? nearest(INTRO_LEVELS, sig) : 0;
}
const introPlayers = {};
function introPlayer(e) {
  let v = introPlayers[e.lid];
  if (!v || v.dataset.src !== e.url) {
    if (!v) { v = document.createElement('video'); v.muted = true; v.playsInline = true; v.preload = 'auto'; $('#pv-pool').appendChild(v); introPlayers[e.lid] = v; }
    v.dataset.src = e.url; v.src = e.url;
  }
  return v;
}
function syncIntro(t, playing) {
  const cuts = introCuts(), g = (t - introStart0()) * FPS, c = cuts.find(x => g >= x.f0 && g < x.f1);
  for (const lid in introPlayers) if (!c || c.e.lid !== lid) { const v = introPlayers[lid]; if (!v.paused) v.pause(); }
  if (!c) return null;
  const v = introPlayer(c.e); if (v.readyState < 1) return c;
  let target = c.clipStart + (g - c.f0) / FPS; if (c.e.dur > 0.1) target %= c.e.dur;
  const diff = Math.abs(v.currentTime - target);
  if (playing) { if (v.paused) v.play().catch(() => {}); if (diff > 0.25) v.currentTime = target; }
  else { if (!v.paused) v.pause(); if (diff > 0.03 && !v.seeking) v.currentTime = target; }
  return c;
}
function drawIntro(t) {
  sctx.setTransform(1, 0, 0, 1, 0, 0); sctx.fillStyle = '#000'; sctx.fillRect(0, 0, W, H);
  const c = syncIntro(t, S.playing), gv = Math.floor((t - introStart0()) * FPS + 1e-6);
  if (c) {
    const v = introPlayers[c.e.lid];
    if (vok(v)) {
      drawFit(v, c.fill || 'crop', 0, 0, W, H, false);
      const sig = seqSig(gv);
      if (sig && S.fxLite) fxSkipped = true;
      else if (sig) { sctx.filter = `blur(${(sig * W / OW).toFixed(2)}px)`; drawFit(v, c.fill || 'crop', 0, 0, W, H, false); sctx.filter = 'none'; }
    }
  }
  drawPolish(gv - introFrames(), gv);
}

/* --------------------------------------------------------- Step 5: polish */
$('#po-wm-font').innerHTML = TITLE_FONTS.map(([k, l, w, f]) => `<button data-f="${k}" style="font-family:${f.replace(/"/g, '&quot;')};font-weight:${w}">${l}</button>`).join('');
$('#po-font').innerHTML = TITLE_FONTS.map(([k, l, w, f]) => `<button data-f="${k}" style="font-family:${f.replace(/"/g, '&quot;')};font-weight:${w}">${l}</button>`).join('');
$('#po-swatches').innerHTML = TITLE_SWATCHES.map(c => `<button class="sw2" data-c="${c}" style="background:${c}" title="${c}"></button>`).join('');
function polishSummary() {
  const P = S.polish, on = [];
  if (introActive()) on.push('intro sequence');
  if (P.intro.on) on.push('blur intro'); if (P.title.on && P.title.text.trim()) on.push('title'); if (P.wm.on && P.wm.text.trim()) on.push('watermark');
  if (P.ov.on && S.binById[P.ov.lid]) on.push('image layer');
  return on.length ? on.join(' \u00b7 ') : 'nothing on yet';
}
function renderSeqCard() {
  const I = S.intro, len = introFrames() / FPS;
  $('#po-seq').checked = I.on; $('#po-seq-card').classList.toggle('off', !I.on);
  const info = $('#po-seq-info');
  const ED = I.src === 'edit';
  if (S.a < 1) { info.className = 'seqinfo bad'; info.innerHTML = 'Your selection starts at the very beginning of the song, so there&rsquo;s no music before it. Use <b>Change range</b> (next to the song name) and start the selection later to make room for an intro.'; }
  else { info.className = 'seqinfo'; info.innerHTML = `Uses the song from <b>${fmt(S.a - len)} to ${fmt(S.a)}</b> (just before your selection): <b>${len.toFixed(1)}s</b> of intro that runs straight into the drop. The video gets that much longer.`; }
  $('#po-seq-src').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.s === I.src));
  $('#po-seq-clipsbox').classList.toggle('hidden', ED); $('#po-seq-editbox').classList.toggle('hidden', !ED);
  if (ED) {
    const sel = $('#po-seq-cut'), opts = S.sections.map((x, i) => { const r = readyOf(x); return `<option value="${i}"${r ? '' : ' disabled'}>Cut ${i + 1} \u00b7 ${esc(macroName(macroIdx(x.mid)))} \u00b7 ${r ? esc(r.e.name) : 'no video'}</option>`; }).join('');
    if (sel.dataset.sig !== opts) { sel.innerHTML = opts; sel.dataset.sig = opts; }
    I.cut = clamp(I.cut | 0, 0, Math.max(0, S.sections.length - 1)); sel.value = I.cut;
    const c = introEditCut(), lmax = Math.max(1, Math.floor(Math.min(15, S.a) * 10) / 10);
    const omax = c && c.e.dur ? Math.max(0, c.e.dur - c.start - 0.1) : 0;
    I.len = clamp(I.len, 1, lmax); I.off = clamp(I.off || 0, 0, omax);
    const ln = $('#po-seq-len'); ln.max = lmax.toFixed(1); ln.value = I.len; $('#po-seq-len-v').textContent = (+I.len).toFixed(1) + 's';
    const of = $('#po-seq-off'); of.max = Math.max(0.05, omax).toFixed(2); of.value = I.off; of.disabled = !c; $('#po-seq-off-v').textContent = '+' + (+I.off).toFixed(2) + 's';
    $('#po-seq-editnote').innerHTML = !c ? 'That cut has no video yet.' : `Plays <b>${esc(c.e.name)}</b> from ${fmt2(c.start + I.off)} for ${len.toFixed(1)}s (one continuous shot, same fill as the cut), then the edit starts.` +
      (S.a + 1e-6 < I.len ? '' : '') + (lmax < 15 && I.len >= lmax - 0.05 ? ` Longest possible here: ${lmax.toFixed(1)}s (the music before your selection).` : '');
  }
  $('#po-seq-clips').innerHTML = [0, 1, 2, 3].map(k => {
    const e = S.binById[I.lids[k]];
    if (!e) return `<div class="seqslot" data-k="${k}"><span class="n">${k + 1}</span>+ add clip</div>`;
    const st = e.status === 'uploading' ? `Uploading ${e.pct || 0}%` : e.status === 'processing' ? 'Converting&hellip;' : e.status === 'error' ? 'failed' : esc(e.name);
    return `<div class="seqslot filled" data-k="${k}" style="${e.thumb ? `background-image:url('${e.thumb}')` : ''}"><span class="n">${k + 1}</span><button class="x" title="Remove">&#10005;</button><span class="st">${st}</span></div>`;
  }).join('');
  $('#po-seq-rate').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.r === I.rate));
  $('#po-seq-blur').value = I.blur; $('#po-seq-blur-v').textContent = I.blur + '%';
  const us = $('#po-seq-us'); us.max = Math.max(0.1, len).toFixed(1); us.value = introUs();
  $('#po-seq-us-v').textContent = introUs().toFixed(1) + 's' + (I.ustart == null ? ' (auto)' : '');
  $('#po-seq-ud').value = I.udur; $('#po-seq-ud-v').textContent = (+I.udur).toFixed(1) + 's';
  $('#po-seq-afade').value = I.afade; $('#po-seq-afade-v').textContent = (+I.afade).toFixed(1) + 's';
  const cuts = introCuts(), n = introReady().length;
  $('#po-seq-stats').textContent = ED ? (n ? `Sharp from ${fmt2(introUs() + I.udur)} into the intro${introUs() + I.udur > len ? ' (clears just after the drop)' : ''} · whole video ${fmt(len + (S.b - S.a))}` : 'Pick a cut that has a video.')
    : I.loading ? 'Finding the beats of the intro audio…' : !n ? 'Add at least one clip.' :
    `${cuts.length} cuts on the intro’s beats · ${n} clip${n > 1 ? 's' : ''} · whole video ${fmt(len + (S.b - S.a))}`;
  $('#po-seq-play').disabled = !introActive();
  $('#po-intro-card').classList.toggle('off', I.on && S.a >= 1);
  $('#po-intro-sub').innerHTML = I.on && S.a >= 1 ? 'Off while the Intro Sequence is on: the intro has its own blur that clears right before the drop.'
    : 'The main edit starts under a heavy blur that clears smoothly as the music comes in.';
}
function renderPolishPanel() {
  if (S.phase !== 'polish' || !S.an) return;
  paintLook();
  renderSeqCard();
  const P = S.polish, tot = (S.sections.length ? S.sections[S.sections.length - 1].f1 / FPS : 10) + (introActive() ? introFrames() / FPS : 0);
  $('#po-summary').textContent = polishSummary();
  $('#po-intro').checked = P.intro.on; $('#po-intro-card').classList.toggle('off', !P.intro.on);
  $('#po-intro-dur').value = P.intro.dur; $('#po-intro-dur-v').textContent = (+P.intro.dur).toFixed(1) + 's';
  $('#po-intro-amt').value = P.intro.amt; $('#po-intro-amt-v').textContent = P.intro.amt + '%';
  const T = P.title;
  $('#po-title').checked = T.on; $('#po-title-card').classList.toggle('off', !T.on);
  if (document.activeElement !== $('#po-title-text')) $('#po-title-text').value = T.text;
  $('#po-title-size').value = T.size; $('#po-title-size-v').textContent = T.size + 'px';
  $('#po-title-color').value = T.color;
  $('#po-swatches').querySelectorAll('.sw2').forEach(b => b.classList.toggle('on', b.dataset.c.toLowerCase() === T.color.toLowerCase()));
  $('#po-font').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.f === T.font));
  $('#po-pos').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.p === T.pos));
  $('#po-glow').value = T.glow; $('#po-glow-v').textContent = T.glow + '%';
  const st = $('#po-title-start'); st.max = Math.max(0.1, tot - 0.5).toFixed(1); T.start = Math.min(T.start, +st.max); st.value = T.start;
  $('#po-title-start-v').textContent = fmt(T.start);
  $('#po-title-start').title = introActive() ? 'Seconds from the very start of the video (the intro counts)' : 'Seconds from the start of the video';
  $('#po-title-dur').value = T.dur; $('#po-title-dur-v').textContent = (+T.dur).toFixed(1) + 's';
  const M = P.wm;
  $('#po-wm').checked = M.on; $('#po-wm-card').classList.toggle('off', !M.on);
  if (document.activeElement !== $('#po-wm-text')) $('#po-wm-text').value = M.text;
  $('#po-wm-size').value = M.size; $('#po-wm-size-v').textContent = M.size + 'px';
  $('#po-wm-op').value = M.opacity; $('#po-wm-op-v').textContent = M.opacity + '%';
  $('#po-wm-pos').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.p === M.pos));
  $('#po-wm-color').value = M.color;
  $('#po-wm-font').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.f === M.font));
  for (const k of ['dx', 'dy']) { const el = $('#po-wm-' + k); if (document.activeElement !== el) el.value = M[k]; $(`#po-wm-${k}-v`).textContent = M[k]; }
  $('#po-glowc-same').checked = !T.glowColor; $('#po-glowc').value = T.glowColor || T.color;
  paintStyle('po-t', T); paintStyle('po-w', M);
  paintOverlay(tot);
}
/* Image layer: any picture in the bin (photos you added, pictures sent from the Image Editor) */
const ovPics = () => S.bin.filter(e => e.kind === 'photo' && e.status !== 'error');
function paintOverlay(tot) {
  const O = S.polish.ov, pics = ovPics();
  if (!O.lid || !S.binById[O.lid]) O.lid = pics.length ? pics[pics.length - 1].lid : null;
  const opts = pics.length ? pics.map(e => `<option value="${e.lid}">${esc(e.name)}${e.status !== 'ready' ? ' (loading…)' : ''}</option>`).join('') : '<option value="">no pictures in the bin yet</option>';
  const sel = $('#po-ov-pick'); if (sel.dataset.sig !== opts) { sel.innerHTML = opts; sel.dataset.sig = opts; } sel.value = O.lid || '';
  $('#po-ov').checked = O.on; $('#po-ov-card').classList.toggle('off', !O.on);
  $('#po-ov-size').value = O.size; $('#po-ov-size-v').textContent = O.size + '% wide';
  $('#po-ov-op').value = O.opacity; $('#po-ov-op-v').textContent = O.opacity + '%';
  $('#po-ov-pos').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.p === O.pos));
  for (const k of ['dx', 'dy']) { const el = $('#po-ov-' + k); if (document.activeElement !== el) el.value = O[k]; $(`#po-ov-${k}-v`).textContent = O[k]; }
  const st = $('#po-ov-start'); st.max = Math.max(0.1, tot - 0.2).toFixed(1); O.start = Math.min(O.start, +st.max); st.value = O.start; $('#po-ov-start-v').textContent = fmt(O.start);
  $('#po-ov-dur').value = O.dur; $('#po-ov-dur-v').textContent = O.dur > 0 ? (+O.dur).toFixed(1) + 's' : 'whole video';
}
/* outline / shadow / glow rows (title + watermark share them) */
function paintStyle(px, o) {
  const set = (k, v, txt) => { const el = $(`#${px}-${k}`); if (!el) return; if (el.type === 'checkbox') el.checked = !!v; else if (document.activeElement !== el) el.value = v;
    const lab = $(`#${px}-${k}-v`); if (lab) lab.textContent = txt != null ? txt : v; };
  set('ol-on', o.outline.on); set('ol-w', o.outline.w, o.outline.w + 'px'); set('ol-c', o.outline.color);
  set('sh-on', o.shadow.on); set('sh-x', o.shadow.x, o.shadow.x + 'px'); set('sh-y', o.shadow.y, o.shadow.y + 'px');
  set('sh-b', o.shadow.blur, o.shadow.blur + 'px'); set('sh-op', o.shadow.op, o.shadow.op + '%'); set('sh-c', o.shadow.color);
  if (o.glow && typeof o.glow === 'object') { set('gl-a', o.glow.amt, o.glow.amt + '%'); set('gl-c', o.glow.color); }
  $(`#${px}-fx-tag`).classList.toggle('hidden', !(o.outline.on || o.shadow.on || (o.glow && o.glow.amt > 0)));
}
function bindStyle(px, get, peek) {
  const on = (k, ev, fn) => { const el = $(`#${px}-${k}`); if (el) el.addEventListener(ev, e => { fn(get(), e.target); renderPolishPanel(); if (peek) peek(); }); };
  on('ol-on', 'change', (o, el) => { o.outline.on = el.checked; });
  on('ol-w', 'input', (o, el) => { o.outline.w = +el.value; o.outline.on = true; });
  on('ol-c', 'input', (o, el) => { o.outline.color = el.value; o.outline.on = true; });
  on('sh-on', 'change', (o, el) => { o.shadow.on = el.checked; });
  for (const [k, f] of [['sh-x', 'x'], ['sh-y', 'y'], ['sh-b', 'blur'], ['sh-op', 'op']]) on(k, 'input', (o, el) => { o.shadow[f] = +el.value; o.shadow.on = true; });
  on('sh-c', 'input', (o, el) => { o.shadow.color = el.value; o.shadow.on = true; });
  on('gl-a', 'input', (o, el) => { o.glow.amt = +el.value; });
  on('gl-c', 'input', (o, el) => { o.glow.color = el.value; if (!o.glow.amt) o.glow.amt = 100; });
}
/* show a still of the title while editing it (unless the edit is playing) */
function peekTitle() { if (S.playing) return; const T = S.polish.title; seek(timeLo() + T.start + Math.min(1.2, T.dur / 2)); }
const poBind = (id, fn, peek) => $(id).addEventListener('input', e => { fn(e.target); renderPolishPanel(); if (peek) peek(); });
poBind('#po-intro', el => { S.polish.intro.on = el.checked; if (el.checked && !S.playing) seek(S.a); });
poBind('#po-intro-dur', el => { S.polish.intro.dur = +el.value; });
poBind('#po-intro-amt', el => { S.polish.intro.amt = +el.value; if (!S.playing) seek(S.a); });
poBind('#po-title', el => { S.polish.title.on = el.checked; if (el.checked) setTimeout(() => $('#po-title-text').focus(), 0); }, peekTitle);
poBind('#po-title-text', el => { S.polish.title.text = el.value; if (el.value.trim() && !S.polish.title.on) S.polish.title.on = true; }, peekTitle);
poBind('#po-title-size', el => { S.polish.title.size = +el.value; }, peekTitle);
poBind('#po-title-color', el => { S.polish.title.color = el.value; }, peekTitle);
poBind('#po-glow', el => { S.polish.title.glow = +el.value; }, peekTitle);
poBind('#po-title-start', el => { S.polish.title.start = +el.value; }, peekTitle);
poBind('#po-title-dur', el => { S.polish.title.dur = +el.value; }, peekTitle);
poBind('#po-wm', el => { S.polish.wm.on = el.checked; if (el.checked) setTimeout(() => $('#po-wm-text').focus(), 0); });
poBind('#po-wm-text', el => { S.polish.wm.text = el.value; if (el.value.trim() && !S.polish.wm.on) S.polish.wm.on = true; });
poBind('#po-wm-size', el => { S.polish.wm.size = +el.value; });
poBind('#po-wm-op', el => { S.polish.wm.opacity = +el.value; });
$('#po-swatches').onclick = e => { const b = e.target.closest('.sw2'); if (b) { S.polish.title.color = b.dataset.c; renderPolishPanel(); peekTitle(); } };
$('#po-font').onclick = e => { const b = e.target.closest('button'); if (b) { S.polish.title.font = b.dataset.f; renderPolishPanel(); peekTitle(); } };
$('#po-pos').onclick = e => { const b = e.target.closest('button'); if (b) { S.polish.title.pos = b.dataset.p; renderPolishPanel(); peekTitle(); } };
$('#po-wm-pos').onclick = e => { const b = e.target.closest('button'); if (b) { S.polish.wm.pos = b.dataset.p; renderPolishPanel(); } };
$('#po-wm-font').onclick = e => { const b = e.target.closest('button'); if (b) { S.polish.wm.font = b.dataset.f; renderPolishPanel(); } };
poBind('#po-wm-color', el => { S.polish.wm.color = el.value; });
poBind('#po-wm-dx', el => { S.polish.wm.dx = +el.value; });
poBind('#po-wm-dy', el => { S.polish.wm.dy = +el.value; });
$('#po-wm-d0').onclick = () => { S.polish.wm.dx = S.polish.wm.dy = 0; renderPolishPanel(); };
poBind('#po-glowc', el => { S.polish.title.glowColor = el.value; }, peekTitle);
poBind('#po-glowc-same', el => { S.polish.title.glowColor = el.checked ? '' : S.polish.title.color; }, peekTitle);
bindStyle('po-t', () => S.polish.title, peekTitle);
bindStyle('po-w', () => S.polish.wm);
$('#po-ov-pick').addEventListener('change', e => { S.polish.ov.lid = e.target.value || null; if (S.polish.ov.lid) S.polish.ov.on = true; renderPolishPanel(); });
poBind('#po-ov', el => { S.polish.ov.on = el.checked; });
poBind('#po-ov-size', el => { S.polish.ov.size = +el.value; });
poBind('#po-ov-op', el => { S.polish.ov.opacity = +el.value; });
poBind('#po-ov-dx', el => { S.polish.ov.dx = +el.value; });
poBind('#po-ov-dy', el => { S.polish.ov.dy = +el.value; });
poBind('#po-ov-start', el => { S.polish.ov.start = +el.value; if (!S.playing) seek(timeLo() + S.polish.ov.start + 0.05); });
poBind('#po-ov-dur', el => { S.polish.ov.dur = +el.value; });
$('#po-ov-pos').onclick = e => { const b = e.target.closest('button'); if (b) { S.polish.ov.pos = b.dataset.p; renderPolishPanel(); } };
$('#po-title-here').onclick = () => { S.polish.title.start = Math.max(0, Math.round((S.t - timeLo()) * 10) / 10); renderPolishPanel(); };
/* intro sequence controls */
$('#po-seq').addEventListener('input', e => { S.intro.on = e.target.checked; if (S.intro.on) fetchIntroBeats(); renderPolishPanel(); });
$('#po-seq-rate').onclick = e => { const b = e.target.closest('button'); if (b) { S.intro.rate = b.dataset.r; renderPolishPanel(); } };
for (const [id, k] of [['blur', 'blur'], ['ud', 'udur'], ['us', 'ustart'], ['afade', 'afade'], ['len', 'len'], ['off', 'off']])
  $('#po-seq-' + id).addEventListener('input', e => { S.intro[k] = +e.target.value; renderPolishPanel(); if (!S.playing && (k === 'us' || k === 'ustart' || k === 'udur' || k === 'off' || k === 'blur')) seek(timeLo() + (k === 'off' ? 0.05 : Math.max(0, introUs() - 0.05))); });
$('#po-seq-src').onclick = e => { const b = e.target.closest('button'); if (!b) return; S.intro.src = b.dataset.s; if (S.intro.src === 'edit' && !S.intro.on) S.intro.on = true; S.intro.ustart = null; renderPolishPanel(); if (!S.playing) seek(timeLo()); };
$('#po-seq-cut').addEventListener('change', e => { S.intro.cut = +e.target.value; S.intro.off = 0; renderPolishPanel(); if (!S.playing) seek(timeLo()); });
let seqSlot = 0;
function addSeqFiles(files, k) {
  files = files.filter(isVideo);
  for (const f of files) {
    const e = addToBin(f), slot = S.intro.lids[k] ? S.intro.lids.length : k;
    if (slot > 3) break;
    S.intro.lids[slot] = e.lid; k = slot + 1;
  }
  S.intro.lids = S.intro.lids.filter(Boolean).slice(0, 4);
  if (S.intro.lids.length && !S.intro.on) { S.intro.on = true; fetchIntroBeats(); }
  renderPolishPanel();
}
$('#file-seq').onchange = e => { addSeqFiles([...e.target.files], seqSlot); e.target.value = ''; };
const seqEl = $('#po-seq-clips');
seqEl.addEventListener('click', e => {
  const sl = e.target.closest('.seqslot'); if (!sl) return;
  const k = +sl.dataset.k;
  if (e.target.closest('.x')) { S.intro.lids.splice(k, 1); renderPolishPanel(); return; }
  if (!sl.classList.contains('filled')) { seqSlot = k; $('#file-seq').click(); }
});
seqEl.addEventListener('dragover', e => { e.preventDefault(); const sl = e.target.closest('.seqslot'); seqEl.querySelectorAll('.seqslot').forEach(x => x.classList.toggle('over', x === sl)); });
seqEl.addEventListener('dragleave', e => { if (!seqEl.contains(e.relatedTarget)) seqEl.querySelectorAll('.seqslot').forEach(x => x.classList.remove('over')); });
seqEl.addEventListener('drop', e => { e.preventDefault(); const sl = e.target.closest('.seqslot'); addSeqFiles([...e.dataTransfer.files], sl ? +sl.dataset.k : S.intro.lids.length); });
$('#po-seq-play').onclick = () => { pause(); S.t = timeLo(); playSecEnd = Math.min(S.a + 2.5, S.b); play(); };
$('#po-intro-play').onclick = () => playRange(S.a, S.a + S.polish.intro.dur + 1.5);
$('#po-title-play').onclick = () => { const T = S.polish.title, lo = timeLo(); playRange(lo + Math.max(0, T.start - 0.4), lo + T.start + T.dur + 0.4); };

