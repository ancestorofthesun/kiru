/* =====================================================================================
   THE ASSISTANT: a small panel in the corner that says what to do next. It never blocks anything: click, type and
   drag wherever you like, or ignore it. Each step ticks itself the moment you have done it.
   ===================================================================================== */
const AS = { open: true, min: true, seen: {}, mode: '', flags: {}, pos: null, learn: false, ld: {}, prev: {}, cheerTm: 0 };      // starts folded (one step), out of the way of the buttons along the bottom
try { const v = JSON.parse(localStorage.getItem('kiru.assist') || '{}'); AS.open = v.open !== false; AS.min = v.min !== false; AS.pos = v.pos || null; AS.learn = !!v.learn; AS.ld = v.ld || {}; } catch (e) {}
const asSave = () => { try { localStorage.setItem('kiru.assist', JSON.stringify({ open: AS.open, min: AS.min, pos: AS.pos, learn: AS.learn, ld: AS.ld })); } catch (e) {} };
const asPlace = () => { const b = $('#assist'); if (!AS.pos) { b.style.left = b.style.top = ''; return; } b.style.left = clamp(AS.pos[0], 4, innerWidth - 120) + 'px'; b.style.top = clamp(AS.pos[1], 4, innerHeight - 60) + 'px'; b.style.right = b.style.bottom = 'auto'; };
const asStep = s => { const b = $('#steps [data-step=' + s + ']'); if (b && !b.disabled) b.click(); else toast('That step opens once the song has its cuts (step 2).', 'bad'); };
const asAnyTrans = () => [S.transDefault, ...Object.values(S.macroTrans), ...Object.values(S.trans)].some(t => t && t !== 'none');
/* Beat Sync: a first edit, one small step at a time. Each step says what to do, why, and has a way out when you are stuck. */
const AS_STEPS = {
  sync: [
    { t: 'Choose a song', s: 'Click <b>Load song</b> at the top, or drag a music file onto the window. Any song you love works.',
      why: 'The song is the backbone of the edit: every cut will land on its beat.', el: '#btn-song', acts: [['Choose a song', () => $('#btn-song').click()]],
      ok: () => !!S.song, cheer: 'Nice pick. Kiru is listening to it now.' },
    { t: 'Let Kiru find the beat', s: 'Pick the part of the song you want (15&ndash;30 seconds is perfect for a first edit), then press <b>Analyze this range</b>.',
      why: 'Finding the beat is the slow part for editors. Kiru does it in a few seconds.', help: 'Not sure which part? Take the chorus &mdash; the part you would sing along to. You can change it later.',
      el: '#pk-go', ok: () => S.sections.length > 0, cheer: 'Beat found! Every line on the strip is a cut, already timed to the music.' },
    { t: 'Add your clips', s: 'Open <b>Clips</b> and drop in your videos or photos. Clips from your phone are perfect.',
      why: '5 to 10 clips is plenty. With fewer clips than cuts, Kiru simply uses them more than once.', help: 'You can drag files straight from a folder onto the bin, or click the bin to pick them.',
      el: '#steps [data-step=clips]', acts: [['Open Clips', () => asStep('clips')]], ok: () => S.bin.length > 0, cheer: 'Got them. That is all the material you need.' },
    { t: 'Fill every cut', s: 'Press <b>Fill them for me</b> and Kiru spreads your clips over every cut. Or drop a clip on one cut yourself.',
      why: 'Nothing is fixed: drop another clip on any cut later to swap it.', help: 'A clip still loading? Wait until its bar in the bin is full, then press it again.',
      el: '#fill-empty', acts: [['Fill them for me', () => { if (S.phase !== 'clips') asStep('clips'); fillEmpty(); }]], ok: () => S.sections.length > 0 && S.sections.every(x => hasVideo(x)), cheer: 'Every cut has a picture. You already have a real edit.' },
    { t: 'Watch it', s: 'Press <b>Space</b>, or the button below, and watch it from the start.',
      why: 'Watch it once all the way through. Notice what you like, and maybe one thing you would change.', el: '#stage',
      acts: [['&#9654; Play from the start', () => { seek(S.a); if (!S.playing) $('#btn-play').click(); }]], ok: () => !!AS.flags.played, cheer: 'That is your edit. Everything from here is a bonus.' },
    { t: 'Make it yours', opt: true, s: 'Try just one thing &mdash; or skip this. Each shows live on the preview.',
      why: '<b>Pulse</b>: the picture thumps on the beat. <b>Transitions</b>: how one cut hands over to the next. <b>Title</b>: words on top (in Polish).',
      el: '#steps [data-step=pulse]', acts: [['Pulse', () => asStep('pulse')], ['Transitions', () => asStep('trans')], ['Title', () => asStep('polish')], ['Skip, it is good', () => { AS.flags.skipYours = true; asPaint(true); }]],
      ok: () => !!AS.flags.skipYours || !!(S.pulse && S.pulse.on) || asAnyTrans() || !!(S.polish && S.polish.title && S.polish.title.on), cheer: 'Looking good. That is your own touch on it.' },
    { t: 'Export it', s: 'Open <b>Export</b>, pick where it is going (YouTube, TikTok, Instagram&hellip;) and press <b>Export</b>. You choose where the file is saved.',
      why: 'Exporting can take a minute or two. That is normal: Kiru is putting every frame together.', el: '#steps [data-step=render]', acts: [['Open Export', () => asStep('render')]],
      ok: () => !!AS.flags.exported, cheer: 'Done! Your video is ready.' },
  ],
  timeline: [
    { t: 'Import your media', s: 'Click <b>Import</b> in the Project panel, or drop files onto the window.', why: 'Everything you import waits in the Project panel until you use it.', el: '#tl-import', ok: () => TL.media.length > 0, cheer: 'Imported. Now put something on a track.' },
    { t: 'Put a clip on a track', s: 'Drag a clip from the Project panel onto <b>V1</b>. Sound goes on A1.', why: 'Tracks stack like layers: V2 sits on top of V1.', el: '#tl-area', ok: () => TL.clips.length > 0, cheer: 'Your first clip is on the timeline.' },
    { t: 'Select the clip', s: 'Click it. <b>Effect Controls</b> on the right shows what you can change: Motion, Opacity, Crop, Clip Style and more.', el: '#tl-area', ok: () => !!TL.sel },
    { t: 'Give it something', s: 'Open the <b>Effects</b> tab and double-click one, try <b>Clip Style &rsaquo; Webcam frame</b>, or click a stopwatch to add a keyframe.', why: 'Try anything: Ctrl+Z takes it back.', el: '#tl-rtabs', ok: () => TL.clips.some(c => (c.fx && c.fx.length) || Object.keys(c.kf || {}).length || (c.p.st && (c.p.st.ow > 0 || c.p.st.rad > 0 || c.p.st.so > 0))), cheer: 'That is editing by hand. Nicely done.' },
    { t: 'Export it', s: 'Click <b>Export</b> (top right). Same presets as Beat Sync.', el: '#btn-render', ok: () => !!AS.flags.exported, cheer: 'Exported. Well done.' },
  ],
  image: [
    { t: 'Open a picture', s: '<b>Open</b> one, drop or paste one, or start <b>From a picture</b> to make the text of a poster editable.', el: '#im-open', ok: () => !!IM.doc, cheer: 'Picture open.' },
    { t: 'Select something', s: 'Press <b>A</b> and paint over a thing (Selection Brush), or use <b>Select Subject</b>. <b>Ctrl+J</b> lifts it onto its own layer.', why: 'Layers keep things separate, so you can change one without touching the rest.', el: '#im-tools [data-t=qsel]', ok: () => !!IM.sel || IM.layers.length > 1 },
    { t: 'Add text', s: 'Press <b>T</b> and click on the picture, then type.', el: '#im-tools [data-t=text]', ok: () => IM.layers.some(L => L.type === 'text'), cheer: 'Text added.' },
    { t: 'Style a layer', s: '<b>Double-click a layer</b> in the list: outline, drop shadow, bevel, glow.', el: '#im-llist', ok: () => IM.layers.some(L => imFxAny(L.fx)) },
    { t: 'Export it', s: '<b>Export</b> saves a PNG. <b>Send</b> puts it in the video clip bin.', el: '#im-export', ok: () => !!AS.flags.imgOut, cheer: 'Saved. Nice work.' },
  ],
};
/* after the first edit: small next things to learn, one at a time, each ticked by doing it */
const AS_LEARN = [
  { t: 'Give one cut its own transition', s: 'In <b>Transitions</b>, click one cut boundary in the list and pick a different transition just for it.', why: 'A special transition on the biggest beat makes it hit harder.', go: 'trans', ok: () => Object.keys(S.trans).length > 0 },
  { t: 'Make the picture thump', s: 'Open <b>Pulse</b> and switch it on. The picture now punches on the beat.', why: 'Lower the strength if it feels like too much: subtle often looks best.', go: 'pulse', ok: () => !!(S.pulse && S.pulse.on) },
  { t: 'Add a title', s: 'In <b>Polish</b>, switch on <b>Title</b> and type a few words: your name, or the song.', why: 'Short titles read best: two to four words.', go: 'polish', ok: () => !!(S.polish && S.polish.title && S.polish.title.on && S.polish.title.text) },
  { t: 'Move the camera on one cut', s: 'In <b>Clips</b>, select a cut and pick a camera move in its <b>Animation</b>.', why: 'A slow push-in on a calm moment, a shake on a loud one.', go: 'clips', ok: () => Object.values(S.cut).some(r => r && r.mo && r.mo.cam && r.mo.cam.act && r.mo.cam.act !== 'none') },
  { t: 'Slow a moment down', s: 'Open <b>Velocity</b> and pick a speed ramp: fast, then slow on the big moment.', why: 'Velocity is the classic edit look. Try it on one cut first.', go: 'velocity', ok: () => !!S.vel || Object.values(S.cut).some(r => r && r.vel) },
  { t: 'Put text or a picture on top', s: 'In <b>Polish &rsaquo; Overlays</b>, add a text or picture layer and drag it on the preview.', why: 'Overlays are how lyrics, stickers and logos get into an edit.', go: 'overlays', ok: () => (S.govs || []).length > 0 },
  { t: 'Save your style', s: 'Open <b>Project &rsaquo; My styles</b> and save the look of this edit.', why: 'Next time, start a new edit with it and only the song and clips change.', act: ['Open My styles', () => msOpen()], ok: () => styList().length > 0 },
  { t: 'Peek at the Timeline', s: 'Click <b>Timeline</b> at the top. It is the hands-on editor with tracks and keyframes.', why: 'No need to learn it today. Just know it is there when you want more control.', ok: () => !!AS.ld.tl },
];
const asMode = () => !$('#imgapp').classList.contains('hidden') ? 'image' : !$('#tlapp').classList.contains('hidden') ? 'timeline' : 'sync';
function asCheer(html) { const c = $('#assist-cheer'); c.innerHTML = html; c.classList.remove('hidden'); clearTimeout(AS.cheerTm); AS.cheerTm = setTimeout(() => c.classList.add('hidden'), 7000); }
function asPaint(force) {
  const box = $('#assist'), mode = asMode(), learn = mode === 'sync' && AS.learn, steps = learn ? AS_LEARN : AS_STEPS[mode];
  if (mode === 'timeline' && !AS.ld.tl) { AS.ld.tl = true; asSave(); }
  box.classList.toggle('hidden', !AS.open); $('#assist-open').classList.add('hidden'); if (!AS.open) return;       // closed = gone: no pill, no reminder
  box.classList.toggle('min', AS.min);
  const key = learn ? 'learn' : mode;
  const done = steps.map((st, i) => { let v = false; try { v = !!st.ok(); } catch (e) {} if (v) { if (learn) { if (!AS.ld[i]) { AS.ld[i] = true; asSave(); } } else AS.seen[mode + i] = true; } return v || !!(learn ? AS.ld[i] : AS.seen[mode + i]); });   // (once ticked, a step stays ticked)
  const prev = AS.prev[key];
  if (prev) { const i = done.findIndex((d, k) => d && !prev[k]); if (i >= 0) asCheer('&#10003; ' + (steps[i].cheer || ('Nice: <b>' + steps[i].t.toLowerCase() + '</b>, learned.'))); }
  AS.prev[key] = done.slice();
  const cur = done.indexOf(false), n = done.filter(Boolean).length, sig = key + '|' + done.join('') + '|' + AS.min;
  $('#assist-prog').style.width = (100 * n / steps.length) + '%';
  if (!force && sig === AS.sig) return; AS.sig = sig;
  $('#assist-title').textContent = learn ? 'Next steps' : mode === 'sync' ? 'Your first edit' : 'Guide';
  $('#assist-n').textContent = cur < 0 ? 'all done' : `${n} of ${steps.length}`;
  $('#assist-mode').textContent = { sync: 'Beat Sync', timeline: 'Timeline', image: 'Image Editor' }[mode];
  if (AS.pos) asPlace();
  const acts = (st, i) => { const a = st.acts || (st.act ? [st.act] : st.go ? [['Take me there', () => asStep(st.go)]] : []);
    return a.length ? `<div class="as-acts">${a.map((x, j) => `<button class="btn sm${j === 0 ? ' primary' : ''}" data-act="${i}:${j}">${x[0]}</button>`).join('')}</div>` : ''; };
  $('#assist-list').innerHTML = steps.map((st, i) => `<div class="as-step${done[i] ? ' done' : ''}${i === cur ? ' cur' : ''}"><span class="as-box">${done[i] ? '&#10003;' : i + 1}</span><div><b>${st.t}</b>${st.opt ? '<span class="as-opt">optional</span>' : ''}` +
    (i === cur ? `<p>${st.s}</p>${st.why ? `<p class="as-why">${st.why}</p>` : ''}${acts(st, i)}` +
      `<button class="link" data-show="${i}">Show me where</button>${st.help ? `<details class="as-stuck"><summary>Stuck?</summary><p>${st.help}</p></details>` : ''}` : '') + '</div></div>').join('') +
    (cur >= 0 ? '' : learn ? '<div class="as-end"><p><b>You have learned the basics of Kiru.</b> Everything else is in <b>Help</b>, explained one thing at a time. Keep making edits: each one gets quicker.</p></div>'
      : mode === 'sync' ? '<div class="as-end"><p><b>You made an edit, start to finish.</b> Want to keep going? Small next steps, one at a time.</p><div class="as-acts"><button class="btn sm primary" id="as-learn">What to learn next &rarr;</button><button class="btn sm" id="as-style">Save this as my style</button></div></div>'
      : '<div class="as-end"><p>That is the whole round trip. Close this, or switch mode for its steps.</p></div>');
}
$('#assist').addEventListener('click', e => {
  const sh = e.target.closest('[data-show]');
  const steps = () => asMode() === 'sync' && AS.learn ? AS_LEARN : AS_STEPS[asMode()];
  if (sh) { const st = steps()[+sh.dataset.show], el = st && (st.el ? $(st.el) : st.go ? $('#steps [data-step=' + st.go + ']') : null);
    if (el && visible(el)) { el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); el.classList.remove('as-ping'); void el.offsetWidth; el.classList.add('as-ping'); setTimeout(() => el.classList.remove('as-ping'), 2600); }
    else toast('That button is not on screen right now. Finish the step before this one first.', 'bad'); return; }
  const ac = e.target.closest('[data-act]');
  if (ac) { const [i, j] = ac.dataset.act.split(':').map(Number), st = steps()[i]; const a = st && (st.acts || (st.act ? [st.act] : st.go ? [['', () => asStep(st.go)]] : []))[j]; if (a) a[1](); return; }
  if (e.target.closest('#as-learn')) { AS.learn = true; AS.min = false; asSave(); asPaint(true); return; }
  if (e.target.closest('#as-style')) { msOpen(); return; }
  if (e.target.closest('#assist-min')) { AS.min = !AS.min; asSave(); asPaint(true); }
  else if (e.target.closest('#assist-x')) { AS.open = false; asSave(); asPaint(true); toast('Guide closed. <b>Settings</b> or <b>Help</b> bring it back.', 'ok'); }
  else if (e.target.closest('#assist-reset')) { AS.seen = {}; AS.flags = {}; AS.prev = {}; AS.learn = false; AS.ld = { tl: AS.ld.tl }; asSave(); $('#assist-cheer').classList.add('hidden'); asPaint(true); }
});
function tutStart() { closeHelp(); AS.open = true; AS.min = false; asSave(); asPaint(true); }
/* in the way? drag it anywhere by its top bar (it remembers the spot) */
$('#assist').querySelector('.as-top').addEventListener('pointerdown', e => { if (e.target.closest('button')) return; const top = e.currentTarget, r = $('#assist').getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
  top.setPointerCapture(e.pointerId); const mv = ev => { AS.pos = [ev.clientX - dx, ev.clientY - dy]; asPlace(); };
  const up = () => { top.removeEventListener('pointermove', mv); top.removeEventListener('pointerup', up); asSave(); }; top.addEventListener('pointermove', mv); top.addEventListener('pointerup', up); });
asPlace(); window.addEventListener('resize', asPlace);
$('#assist-open').onclick = tutStart; $('#help-tut').onclick = tutStart;
audio.addEventListener('playing', () => { AS.flags.played = true; });
let ovWasDone = false;
new MutationObserver(() => { const done = !$('#ov-save').classList.contains('hidden'); if (done && !ovWasDone) { AS.flags.exported = true; feCelebrate(); } ovWasDone = done; $('#ov-share').classList.toggle('hidden', !done); }).observe($('#ov-save'), { attributes: true, attributeFilter: ['class'] });
['#im-export', '#im-send'].forEach(q => $(q).addEventListener('click', () => { if (IM.doc) AS.flags.imgOut = true; }));
setInterval(asPaint, 700); setTimeout(asPaint, 0);
/* ---- the first-edit welcome (once, after the welcome tour) and the "you did it" moment after an export */
function feOffer(n = 0) { let seen = true; try { seen = !!localStorage.getItem('kiru.fe'); } catch (e) {} if (seen || KNEST || S.song) return;
  const busy = [...document.querySelectorAll('.overlay:not(.hidden)')].some(o => o.id !== 'fe-start' && o.getClientRects().length);
  if (busy) { if (n < 40) setTimeout(() => feOffer(n + 1), 1500); return; }            // another window is open: offer it once that one is closed
  $('#fe-start').classList.remove('hidden'); }
function feClose(guide) { $('#fe-start').classList.add('hidden'); try { localStorage.setItem('kiru.fe', '1'); } catch (e) {}
  if (guide) { if (gMode() !== 'bs') setAppMode('video'); AS.open = true; AS.min = false; asSave(); asPaint(true); }
  else { AS.min = true; asSave(); asPaint(true); toast('Have a look around. <b>Help</b> starts the guide whenever you want it.', 'ok'); } }
$('#fe-go').onclick = () => feClose(true); $('#fe-self').onclick = () => feClose(false);
window.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#fe-start').classList.contains('hidden')) { e.preventDefault(); e.stopImmediatePropagation(); feClose(false); } }, true);
function feConfetti() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const cv = document.createElement('canvas'); cv.id = 'fe-confetti'; cv.width = innerWidth; cv.height = innerHeight; document.body.appendChild(cv);
  const g = cv.getContext('2d'), cols = ['#5eead4', '#ffd34d', '#ff6b9a', '#8ab4ff', '#ffffff'], P = [];
  for (let i = 0; i < 140; i++) P.push({ x: innerWidth / 2 + (Math.random() - 0.5) * 160, y: innerHeight * 0.42, vx: (Math.random() - 0.5) * 15, vy: -6 - Math.random() * 11, r: Math.random() * 6.28, vr: (Math.random() - 0.5) * 0.4, w: 6 + Math.random() * 6, c: cols[i % cols.length] });
  const t0 = performance.now(); const fr = now => { const t = (now - t0) / 1000; g.clearRect(0, 0, cv.width, cv.height);
    for (const p of P) { p.vy += 0.42; p.vx *= 0.985; p.x += p.vx; p.y += p.vy; p.r += p.vr; g.save(); g.globalAlpha = Math.max(0, 1 - Math.max(0, t - 1.4) / 0.8); g.translate(p.x, p.y); g.rotate(p.r); g.fillStyle = p.c; g.fillRect(-p.w / 2, -p.w / 4, p.w, p.w / 2); g.restore(); }
    if (t < 2.2) requestAnimationFrame(fr); else cv.remove(); }; requestAnimationFrame(fr); }
function feCelebrate() {
  if (gMode() !== 'bs' || !S.sections.length) return;
  let n = 0; try { n = (+localStorage.getItem('kiru.edits') || 0) + 1; localStorage.setItem('kiru.edits', String(n)); } catch (e) {}
  const box = $('#fe-cheer'), secs = Math.round(Math.max(0, S.b - S.a)), song = S.song ? esc(S.song.name.replace(/\.[^.]+$/, '')) : 'your song';
  if (n <= 1) {
    box.innerHTML = `<h3>You made your first edit! &#127881;</h3><p><b>${S.sections.length} cuts</b>, every one on the beat of <b>${song}</b> &mdash; ${secs} seconds of video you put together. Lots of people think editing is too hard for them. You just did it.</p>` +
      `<p>Save the look of this edit as <b>your style</b> and your next one starts from here: only the song and clips change.</p>` +
      `<div class="row"><input type="text" id="fe-sname" maxlength="40" placeholder="Name your style, e.g. My first edit" spellcheck="false"><button class="btn sm primary" id="fe-ssave">Save my style</button><button class="btn sm" id="fe-learn">What to learn next</button></div>`;
    feConfetti();
  } else box.innerHTML = `<p><b>Edit number ${n}, done.</b> Each one gets quicker.${styList().length ? '' : ' Like this look? <button class="link" id="fe-sopen">Save it as a style</button>'}</p>`;
  box.classList.remove('hidden');
}
$('#fe-cheer').addEventListener('click', e => {
  if (e.target.closest('#fe-ssave')) { const nm = ($('#fe-sname').value || '').trim() || 'My first edit'; styleSave(nm); $('#fe-ssave').textContent = 'Saved \u2713'; $('#fe-ssave').disabled = true; }
  else if (e.target.closest('#fe-learn')) { AS.learn = true; AS.open = true; AS.min = false; asSave(); asPaint(true); $('#fe-learn').textContent = 'The guide shows it \u2713'; $('#fe-learn').disabled = true; }
  else if (e.target.closest('#fe-sopen')) { msOpen(); }
});
