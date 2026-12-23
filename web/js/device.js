/* ================= device profile: Low-end / Balanced / High-end, picked automatically from this PC's specs or by hand.
   It only tunes the editor (preview effects, preloading, light preview copies, live blur in the UI). Exports are identical. */
const DEV_KEY = 'kiru.device';
const DEV = { choice: 'auto', tier: 'mid', specs: null, asked: false };
const TIER_NAME = { low: 'Low-end', mid: 'Balanced', high: 'High-end' };
function devApply(tier, choice, remember) {
  const was = S.perf; DEV.tier = TIER_NAME[tier] ? tier : 'mid'; if (choice) DEV.choice = choice;
  S.perf = DEV.tier === 'high' ? 'high' : 'standard'; S.fxLite = DEV.tier === 'low';
  document.documentElement.classList.toggle('lite', DEV.tier === 'low');
  if (remember) { DEV.asked = true; try { localStorage.setItem(DEV_KEY, JSON.stringify({ choice: DEV.choice, tier: DEV.tier })); localStorage.setItem(PERF_KEY, S.perf); } catch (_) {} }
  $('#perf-sel').value = S.perf; $('#device-lab').textContent = TIER_NAME[DEV.tier];
  $('#btn-device').title = `Performance: ${TIER_NAME[DEV.tier]}${DEV.choice === 'auto' ? ' (picked automatically)' : ''}. Click to change.`;
  if (was !== S.perf) rebuildStage();
  while (pool.length > poolMax()) { const p = pool.pop(); p.v.pause(); p.v.removeAttribute('src'); p.v.load(); p.v.remove(); }
}
const setPerf = (mode, remember) => devApply(mode === 'high' ? 'high' : 'mid', 'manual', remember);     // older callers
/* what the browser can tell us, plus a 40 ms drawing test (a slow graphics card shows up here even with many cores) */
function devBrowser(lite) {           // lite: no WebGL context and no drawing benchmark (never run those while Kiru is starting)
  const o = { threads: navigator.hardwareConcurrency || 0, mem: navigator.deviceMemory || 0, gl: '', bench: 0 };
  if (lite) { o.gl = 'unknown'; return o; }
  try { const c = document.createElement('canvas').getContext('webgl'); const x = c && c.getExtension('WEBGL_debug_renderer_info'); o.gl = x ? String(c.getParameter(x.UNMASKED_RENDERER_WEBGL)) : ''; } catch (_) {}
  try {
    const c = document.createElement('canvas'); c.width = 960; c.height = 540; const x = c.getContext('2d'), t0 = performance.now(); let n = 0;
    x.fillStyle = '#345'; x.fillRect(0, 0, 960, 540);
    while (performance.now() - t0 < 40 && n < 60) { x.filter = 'blur(6px)'; x.drawImage(c, 2, 1); x.filter = 'none'; x.getImageData(n % 900, 0, 1, 1); n++; }
    o.bench = n;
  } catch (_) {}
  return o;
}
function devJudge(sp, br) {            // -> { tier, why: [lines] }
  const threads = Math.max(sp.threads || 0, br.threads || 0), ram = sp.ram_gb || br.mem || 0, gl = br.gl || '';
  const gpuName = sp.gpu || (gl.match(/(NVIDIA[^,)]*|AMD Radeon[^,)]*|Radeon[^,)]*|Intel\(R\)[^,)]*|Apple M\d[^,)]*|Arc[^,)]*)/i) || [''])[0].replace(/\s+Direct3D.*$/, '').trim();
  const software = /swiftshader|llvmpipe|basic render|software/i.test(gl);
  const strongGpu = /RTX|GTX 1[06-9]|GTX 9[78]|RX [5-9]\d{3}|RX \d{3,4} ?XT|Arc\(?TM\)? A[57]|Arc [AB][57]|Apple M[1-9]/i.test(gpuName + ' ' + gl) || (sp.vram_mb || 0) >= 5500;
  const unknown = !gpuName && (!gl || gl === 'unknown');               // no name at all: no real graphics card was found
  const weakGpu = software || unknown || (!strongGpu && /Intel.*(HD|UHD) Graphics|Iris(?! Xe)|Radeon(\(TM\))? (R[2-7]|HD)|Radeon(\(TM\))? (Vega|Graphics)|GeForce (MX|GT |[678]\d\dM|9[0-4]\dM)|Mali|Adreno|PowerVR/i.test(gpuName + ' ' + gl));
  let score = 0;
  score += threads >= 12 ? 2 : threads >= 8 ? 1 : threads <= 4 ? -2 : 0;
  score += ram >= 15 ? 1 : ram && ram < 7.5 ? -2 : ram && ram < 12 ? -1 : 0;
  score += strongGpu ? 2 : weakGpu ? -2 : 0;
  if (br.bench && br.bench < 6) score -= 2;
  const tier = score >= 4 ? 'high' : score <= -2 ? 'low' : 'mid';
  return { tier, why: [
    `Processor: ${sp.cpu || 'unknown'}${threads ? ` · ${threads} threads` : ''}`,
    `Memory: ${ram ? ram + ' GB' : 'unknown'}`,
    `Graphics: ${gpuName || 'not detected'}${sp.vram_mb ? ` · ${Math.round(sp.vram_mb / 1024)} GB` : ''}${sp.nvenc ? ' · fast NVENC export' : ''}`] };
}
/* Automatic also watches: when the preview stutters while it plays, it steps down by itself (Low-end only hides blur and glow in the
   preview; the export is the same) */
const DEVW = { last: 0, slow: 0, n: 0, said: false };
function devWatch(now) {
  const W0 = DEVW, dt = now - W0.last; W0.last = now;
  if (DEV.choice !== 'auto' || DEV.tier === 'low' || !S.playing || document.hidden || dt <= 0 || dt > 1000) { W0.n = W0.slow = 0; return; }
  W0.n++; if (dt > 48) W0.slow++;                          // (under about 20 pictures a second)
  if (W0.n < 90) return; const bad = W0.slow / W0.n; W0.n = W0.slow = 0; W0.bad = bad > 0.4 ? (W0.bad || 0) + 1 : 0;
  if (W0.bad >= 2) { W0.bad = 0; devApply(DEV.tier === 'high' ? 'mid' : 'low', 'auto', true); toast(T('The preview was stuttering, so Kiru switched to a lighter one. The export is not changed. Settings has the choice.'), 'ok'); }
}
async function devDetect(lite) {
  let sp = {}; try { sp = await fetch('/api/specs').then(r => r.json()); } catch (_) {}
  DEV.specs = sp; return devJudge(sp, devBrowser(lite));
}
const DEV_TEXT = {
  low: 'Smooth on older laptops and office PCs: blur and glow are hidden in the live preview, big videos get a light preview copy, fewer clips are kept loaded, and the interface drops its live glass blur.',
  mid: 'Every effect shows in the preview. Only 4K clips get a light preview copy.',
  high: 'Everything on: every effect in the preview, twice as many clips preloaded for instant scrubbing, originals played directly.' };
function devPaint(res) {
  document.querySelectorAll('#perf-modal .perf-opt').forEach(b => b.classList.toggle('on', b.dataset.dev === DEV.choice || (DEV.choice === 'manual' && b.dataset.dev === DEV.tier)));
  const box = $('#dev-result');
  if (!res) { box.classList.add('hidden'); return; }
  box.classList.remove('hidden');
  box.innerHTML = `<div class="lbl">This PC</div>${res.why.map(w => `<div class="dv-line">${esc(w)}</div>`).join('')}<div class="dv-pick">Kiru picked <b>${TIER_NAME[res.tier]}</b>. ${DEV_TEXT[res.tier]}</div>`;
}
function devOpen() { DEV.first = false; devPaint(null); $('#perf-modal').classList.remove('hidden'); if (DEV.choice === 'auto' && DEV.asked) devDetect().then(devPaint); }
function devClose() { $('#perf-modal').classList.add('hidden'); if (DEV.first) { DEV.first = false; maybeWelcome(); } }
$('#perf-modal').addEventListener('click', async e => {
  if (e.target.closest('#dev-close') || e.target === e.currentTarget) { devClose(); return; }
  const b = e.target.closest('.perf-opt'); if (!b) return;
  if (b.dataset.dev === 'auto') {
    b.classList.add('busy'); const res = await devDetect(); b.classList.remove('busy');
    devApply(res.tier, 'auto', true); devPaint(res); $('#dev-close').classList.remove('hidden'); $('#dev-close').focus();
  } else { devApply(b.dataset.dev, b.dataset.dev, true); devClose(); }
});
$('#btn-device').onclick = devOpen;
$('#perf-sel').addEventListener('change', e => setPerf(e.target.value, true));
function perfAsked() { return DEV.asked; }
(function devInit() {
  let saved = null, legacy = null; try { saved = JSON.parse(localStorage.getItem(DEV_KEY) || 'null'); legacy = localStorage.getItem(PERF_KEY); } catch (_) {}
  if (saved && TIER_NAME[saved.tier]) { DEV.asked = true; devApply(saved.tier, saved.choice || 'manual', false); }        // (nothing is measured again at start-up)
  else if (legacy) { DEV.asked = true; devApply(legacy === 'high' ? 'high' : 'mid', 'manual', false); }      // set by an older version
  else devApply('mid', 'auto', false);
})();

/* first run: ask about the PC once. (There is no welcome pop-up: the Assistant in the corner shows what to do next.) */
function closeWelcome() {}
function maybeWelcome() {            // first run: nothing to answer, nothing measured while starting. Balanced now; a few seconds
  if (perfAsked()) return; DEV.asked = true;      // after the editor is up Kiru reads the PC's specs (no graphics test) and settles the profile
  setTimeout(() => devDetect(true).then(r => { let mine = null; try { mine = localStorage.getItem(DEV_KEY); } catch (_) {} if (mine) return;      // you already chose one yourself
    devApply(r.tier, 'auto', true); toast(`Kiru tuned itself for this PC: <b>${TIER_NAME[r.tier]}</b>. Change it any time in <b>Settings</b>.`, 'ok'); }).catch(() => devApply('mid', 'auto', true)), 6000);
}
/* ---- Tap to Cut (Structure step): the song plays, Space drops a cut marker, stopping slices the edit at exactly those taps */
function tapCutStart() {
  if (S.tapcut) return tapCutStop(); if (!S.an || !S.macros.length) { toast('Load a song first.', 'bad'); return; } if (S.tap) stopTap();
  const from = S.t >= S.a && S.t < S.b - 0.3 ? S.t : S.a;
  S.tapcut = { taps: [], asked: performance.now(), started: false }; playRange(from, S.b);
  $('#btn-tapcut').classList.add('primary'); $('#btn-tapcut').innerHTML = '&#9632; Stop tapping (Esc)'; $('#btn-tapcut').blur();
  toast('<b>Tap to Cut.</b> Press <b>Space</b> on every spot where you want a cut. <b>Esc</b> stops and makes the cuts.', 'ok');
}
function tapCutHit() { const T = S.tapcut; if (!T || !S.playing) return; const t = Math.round(audio.currentTime * FPS) / FPS;
  if (t <= S.a + 3 / FPS || t >= S.b - 3 / FPS || T.taps.some(x => Math.abs(x - t) < 3 / FPS)) return; T.taps.push(t); $('#btn-tapcut').innerHTML = `&#9632; Stop tapping (Esc) &middot; ${T.taps.length}`; }
function tapCutStop(discard) {
  const T = S.tapcut; if (!T) return; S.tapcut = null; pause();
  $('#btn-tapcut').classList.remove('primary'); $('#btn-tapcut').innerHTML = '&#9986; Tap to Cut';
  if (discard || !T.taps.length) { if (!discard) toast('No taps, so nothing was cut.', 'ok'); return; }
  pushUndo(); let n = 0;
  for (const t of T.taps) { const m = S.macros[macroAt(t)]; if (!m || t <= m.start + 3 / FPS || t >= m.end - 3 / FPS) continue;
    if (cutsOf(m).some(c => Math.abs(c.t - t) < 2 / FPS)) continue;
    m.edits.added.push({ id: 'tk' + Date.now().toString(36) + (n++), t }); }
  cutEdit(() => rebuild(true)); toast(n ? `<b>${n} cut${n === 1 ? '' : 's'}</b> added exactly where you tapped. Ctrl+Z takes them out again.` : 'Every tap already had a cut there.', 'ok');
}
$('#btn-tapcut').onclick = tapCutStart;
document.addEventListener('keydown', e => {
  if (S.tapcut && !document.body.classList.contains('alt')) {
    if (e.code === 'Space') { e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat) tapCutHit(); return; }
    if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); tapCutStop(); return; }
  }
  if (S.tap && !document.body.classList.contains('alt')) {
    if (e.code === 'Space') { e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat) tapHit(); return; }
    if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); stopTap(); return; }
  }
  if (!$('#perf-modal').classList.contains('hidden')) { if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); devClose(); } return; }
  const helpOpen = !$('#help').classList.contains('hidden'), welOpen = false;
  if (e.key === 'Escape' && (helpOpen || welOpen)) { e.preventDefault(); e.stopImmediatePropagation(); closeHelp(); closeWelcome(); return; }
  const typing = isTyping(e.target);
  if (e.key === 'F1' || (e.key === '?' && !typing)) { e.preventDefault(); e.stopImmediatePropagation(); helpOpen ? closeHelp() : openHelp(); return; }
  if (helpOpen || welOpen) e.stopImmediatePropagation();   // don't play/step the editor behind an open guide
  const qOpen = !$('#q-modal').classList.contains('hidden') || !$('#qa-modal').classList.contains('hidden');
  if (qOpen) {            // the queue dialogs own the keyboard (typing the name still works)
    if (e.key === 'Escape') { e.preventDefault(); if (!$('#qa-modal').classList.contains('hidden')) $('#qa-cancel').click(); else $('#q-modal').classList.add('hidden'); }
    else if (e.key === 'Enter' && !$('#qa-modal').classList.contains('hidden')) { e.preventDefault(); $('#qa-ok').click(); }
    e.stopImmediatePropagation();
  }
}, true);
maybeWelcome();

