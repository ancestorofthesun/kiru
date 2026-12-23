/* ============================================================ Tooltips for everything
   Most controls carry their own tooltip in the page. This fills in the rest, so no button, slider, tick box or list is left
   without one: first from the table below (by id / by what the control is), else from the label of its row. It runs again
   whenever a panel is redrawn. */
const TIP_ID = {
  'btn-song': 'Load the song (or a video with music) this edit is cut to. Kiru finds its beats.',
  'btn-fit': 'Zoom the waveform out so the whole selected part of the song is in view', 'mk-add': 'Drop a marker on the song at the playhead (a spot you want a cut or a hit on)',
  'mk-cut': 'Add a cut at every marker you placed', 'mk-clear': 'Remove all your markers', 'rate-all': 'Give every section of the song the cut rate of this one',
  'mc-mprev': 'Join this section with the one before it', 'mc-mnext': 'Join this section with the one after it', 'btn-render': 'Export: go to the last step and write the finished video',
  'cut-start': 'Where in the clip this cut starts (seconds). Drag the picture strip below for the same thing.', 'speed': 'Playback speed of this cut: under 1 = slow motion, over 1 = fast',
  'speed-play': 'Play the cut at this speed in the preview', 'sync-cut': 'Sync: the clip keeps running under the cuts, so this cut continues where the last one stopped',
  'cg-on': 'Speed graph: change the speed inside the cut with keyframes (ramps)', 'cg-ease': 'Smooth the corners of the speed graph so ramps ease in and out',
  'smooth-slow': 'Blend frames in slow motion so it looks fluid instead of stepping', 'tf-lock': 'Keep width and height zoom locked together',
  'tf-zoom': 'Zoom into the clip (100 % = it fills the frame)', 'tf-x': 'Slide the zoomed picture left / right', 'tf-y': 'Slide the zoomed picture up / down',
  'tf-kb': 'Ken Burns: a slow zoom across the whole cut', 'tf-amt': 'How far the slow zoom travels', 'tf-reset': 'Back to no zoom and no pan',
  'bs-bgr-on': 'Remove the background with the built-in subject finder (works offline). Videos: people. Pictures and GIFs: any subject; a transparent GIF or PNG keeps its own shape', 'bs-bgr-bg': 'What goes behind the cut-out person',
  'bs-bgr-feather': 'Soften the edge of the cut-out', 'bs-bgr-expand': 'Grow or shrink the cut-out edge', 'bs-bgr-thresh': 'How sure Kiru must be that a pixel is the person',
  'bs-bgr-clean': 'Remove small leftover specks', 'bs-bgr-mask': 'Show the black-and-white matte instead of the picture (to check the cut-out)',
  'cz-track': 'Follow an object with the censor box: draw the box once, Kiru tracks it through the cut', 'ovl-pick': 'Pick a video or picture from the bin to lay over this cut',
  'btn-playcut': 'Play only this cut', 'btn-clear': 'Take the video off this cut (the cut itself stays)', 'apply-video': 'Use this cut’s video on every cut of the section',
  'apply-speed': 'Use this cut’s speed on every cut', 'clear-section': 'Take the videos off every cut of this section', 'sec-base': 'The clip this section falls back on for cuts without a video of their own',
  'auto-adv': 'After you place a clip, jump to the next empty cut', 'btn-back': 'Back to the Structure step',
  'pulse-on': 'Thumps: the picture punches on the beat', 'pulse-int': 'How hard each thump hits', 'pulse-heavy': 'Only thump on the strong beats', 'pulse-mblur': 'Add zoom blur to each thump',
  'prate-all': 'Give every section the thump rate of this one', 'pu-play': 'Play this section with its thumps', 'tap-from': 'Where the song starts when you tap', 'tap-go': 'Tap to Sync: the song plays and you tap Space where a thump should hit',
  'pu-undo': 'Undo the last change to the thumps', 'pu-reset': 'Put this section’s thumps back on the beat grid', 'pu-autoplay': 'Play the section again after every change',
  'tspeed-slider': 'How long every transition lasts: left = snappy, right = soft', 'tdef-flash': 'Add a white flash on top of the transitions of this section', 'tdef-all': 'Use this section’s transition for every section',
  'tr-clear': 'Remove the transitions you set by hand on single cuts here', 'blur-on': 'Motion blur on slides, spins and zooms (looks smoother, renders a little slower)',
  'go-pick': 'Pick a picture from the bin to add as a layer over the whole edit', 'go-add-png': 'Add a picture (logo, sticker, PNG) over the edit',
  'ga-song': 'How loud the song is in the finished video', 'ga-clips': 'How loud the clips’ own sound is', 'ga-fin': 'Fade the song in at the start (seconds)', 'ga-fout': 'Fade the song out at the end (seconds)', 'ga-xf': 'Crossfade the clips’ sound at every cut (no clicks)',
  'rd-play': 'Play the finished edit from the first frame', 'rd-render': 'Export now: this window shows the progress until the video is ready to save',
  'tl-import': 'Add videos, music, pictures or GIFs to the Project bin', 'tl-mg-in-t': 'How the clip arrives', 'tl-mg-in-e': 'The feel of that arrival', 'tl-mg-out-t': 'How the clip leaves', 'tl-mg-out-e': 'The feel of that exit',
  'tl-uniform': 'Uniform scale: width and height change together', 'tl-fitf': 'Scale the clip so all of it fits inside the frame', 'tl-fillf': 'Scale the clip so it covers the whole frame',
  'tl-blend': 'How this clip mixes with what is under it', 'tl-speed': 'Speed of the clip (100 % = normal)', 'tl-speed-n': 'Speed in percent', 'tl-cg-on': 'Speed graph: change the speed inside the clip with keyframes', 'tl-cg-ease': 'Smooth the corners of the speed graph',
  'tl-bgr-on': 'Remove the background with the built-in subject finder. Videos: people. Pictures and GIFs: any subject; a transparent GIF or PNG keeps its own shape', 'tl-bgr-bg': 'What goes behind the cut-out person', 'tl-bgr-feather': 'Soften the edge of the cut-out', 'tl-bgr-expand': 'Grow or shrink the cut-out edge',
  'tl-bgr-thresh': 'How sure Kiru must be that a pixel is the person', 'tl-bgr-clean': 'Remove small leftover specks', 'tl-bgr-mask': 'Show the matte instead of the picture',
  'tl-lut-btn': 'Load a .cube colour look (LUT) for this clip', 'tl-st-oc': 'Colour of the outline', 'tl-st-sc': 'Colour of the shadow / glow', 'tx-cancel': 'Close without exporting', 'tl-render': 'Export now: this window shows the progress until the video is ready to save',
  'im-empty-open': 'Open a picture (or a video: one still of it)', 'im-empty-new': 'Start with an empty canvas', 'im-empty-tpl': 'Give Kiru a finished poster or thumbnail: it is rebuilt as layers you can edit',
  'im-subject': 'Select the main person or thing with the built-in subject finder', 'im-cutout': 'Cut the main subject out onto its own layer', 'im-ol-on': 'Draw a white sticker outline round the cut-out', 'im-ol-px': 'Thickness of that outline',
  'im-selall': 'Select the whole canvas (Ctrl+A)', 'im-invert': 'Swap what is selected and what is not (Ctrl+Shift+I)', 'im-desel': 'Drop the selection (Ctrl+D)', 'im-fx-amt': 'Strength of the effect', 'im-fx-apply': 'Burn the effect into the layer',
  'im-fx-cancel': 'Drop the effect preview', 'im-bar-black': 'Cover the selected area with a black bar', 'im-bar-pix': 'Pixelate the selected area', 'im-f-x': 'Position across (px)', 'im-f-y': 'Position down (px)', 'im-f-sx': 'Width in percent',
  'im-f-sy': 'Height in percent', 'im-f-rot': 'Rotation in degrees', 'im-f-lock': 'Keep width and height together', 'im-f-kx': 'Skew sideways (degrees)', 'im-f-ky': 'Skew up / down (degrees)', 'im-f-fh': 'Mirror the layer left to right',
  'im-f-fv': 'Mirror the layer top to bottom', 'im-f-r90': 'Turn the layer a quarter turn', 'im-f-reset': 'Back to the size, place and angle it started with', 'im-opacity': 'How see-through the layer is', 'im-o-rsize': 'Size of the Refine brush',
  'im-o-rclear': 'Remove the Refine scribbles', 'im-o-cut': 'The selected area becomes a layer of its own', 'im-o-mask': 'Everything of this layer outside the selection becomes see-through', 'set-x': 'Close Settings',
};
const TIP_TR = { none: 'A hard cut on the beat', left: 'A whip pan: both shots fly to the left, hard cut on the beat', right: 'A whip pan: both shots fly to the right, hard cut on the beat', up: 'A whip pan upwards, hard cut on the beat', down: 'A whip pan downwards, hard cut on the beat',
  spin: 'The shot spins into the cut, the next one spins out of it', zoomin: 'Zooms into the shot; the next one grows out of the cut', zoomout: 'Pulls back from the shot; the next one lands from close up', vig: 'The edges close in to dark while the shot pushes in, then open on the next one', glitch: 'A short digital glitch over the cut', slowmo: 'Both shots slow down and zoom through the cut',
  slowin: 'The outgoing shot slows down and pushes in', slowout: 'The incoming shot lands in slow motion', circle: 'The next shot opens through a growing circle', pixel: 'Dissolves through big pixels',
  punch: 'A quick zoom punch, then a hard cut on the beat', zsync: 'A deep zoom into the cut; the next shot zooms back out', fade: 'One shot fades into the other', dip: 'Fades through black', flashw: 'Fades through white',
  bflash: 'A bright, blurred flash over the cut', wipel: 'A soft edge wipes to the left', wiper: 'A soft edge wipes to the right', cube: 'The two shots are sides of a turning cube', flip: 'The shot flips over like a card',
  squeeze: 'The old shot is squeezed to a line', radial: 'Sweeps round like a clock hand', star: 'The next shot opens through a star', diamond: 'The next shot opens through a diamond',
  mgspark: 'Sparkles burst from the centre over a hard cut', mgstar: 'A giant white star covers the screen and shrinks away', mgleak: 'Warm light washes across while the shots dissolve', mslam: 'The next shot drops in from the top and lands hard', mlines: 'White action lines burst over a hard cut', mimpact: 'Black / white negative frames around the cut' };
for (const k of TRX) TIP_TR[k] = TR3[k][2].replace(/^./, c => c.toUpperCase());
const TIP_K = { 'pos.0': 'Position across the frame (px)', 'pos.1': 'Position down the frame (px)', scale: 'Size (100 % = fitted to the frame)', scaleW: 'Width', scaleH: 'Height', rot: 'Rotation in degrees', opacity: 'How see-through the clip is',
  'crop.l': 'Crop from the left', 'crop.r': 'Crop from the right', 'crop.t': 'Crop from the top', 'crop.b': 'Crop from the bottom', 'st.ow': 'Outline thickness', 'st.rad': 'Rounded corners', 'st.so': 'Shadow / glow strength',
  'st.sd': 'Shadow distance', 'st.sa': 'Shadow direction', 'st.sb': 'Shadow softness', blur: 'Blur', hue: 'Shift every colour round the colour wheel', sat: 'Colour strength (-100 = black and white)', bri: 'Brightness', volume: 'Volume' };
const TIP_RS = { motion: 'position, size and rotation', opacity: 'opacity', color: 'colour', crop: 'the crop', style: 'the Clip Style', fx: 'blur, hue, saturation and brightness' };
function tipFor(el) {
  const d = el.dataset || {}, tag = el.tagName, ty = el.type, parts = [], w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  while (w.nextNode()) { const p = w.currentNode.nodeValue.replace(/\s+/g, ' ').trim(); if (p) parts.push(p); }
  const tx = parts.join(' · ');                  // "Every beat" + "1 cut per beat" -> "Every beat · 1 cut per beat" (each part can then be translated)
  if (el.id && TIP_ID[el.id]) return TIP_ID[el.id];
  if (tag === 'BUTTON' && d.t && TIP_TR[d.t] && el.closest('#tdef, .tseg, #p-trans')) return tx.replace(/^[^A-Za-z0-9]+/, '') + ': ' + TIP_TR[d.t];
  if (d.k && TIP_K[d.k]) return TIP_K[d.k] + (ty === 'range' ? '. Drag to change it; the number next to it can be typed.' : '');
  if (d.n && TIP_K[d.n]) return TIP_K[d.n] + ': type an exact value';
  if (d.rs && TIP_RS[d.rs]) return 'Reset ' + TIP_RS[d.rs] + ' of this clip';
  if (d.a && el.closest('#tl-anchor-row, .anchor9')) return 'Anchor point: the spot of the clip that Position places and that Scale and Rotation turn around';
  if (d.go) return 'Go to this step';
  if (d.ka) return 'The key for this action: click, then press the key you want';
  if (d.o) return ({ color: 'Brush colour', bsize: 'Brush size', bop: 'Brush opacity', qsize: 'Size of the Selection Brush', qtol: 'How far the selection spreads to similar colours', tol: 'Tolerance: how similar a colour must be to be picked', contig: 'Only pick pixels that touch the one you click', all: 'Look at all layers together, not only the active one' })[d.o] || '';
  if (el.id === 'btn-render') return 'Export: write the finished video';
  if (d.fon != null || d.fxon != null) return 'Switch this effect on or off';
  if (d.fk) return 'Drag to change this effect';
  if (d.r && tag === 'BUTTON') return 'How often: ' + tx;
  if (d.v && tag === 'BUTTON' && /^[\d.]+x\b/.test(tx)) return 'Set the speed to ' + tx;
  if (d.s && tag === 'BUTTON' && /%/.test(tx)) return 'Set the speed to ' + tx;
  if (el.classList.contains('crow')) return 'Click to select this cut. Drag its marker on the waveform to move it; the ✕ removes it.';
  if (tag === 'SUMMARY') return 'Click to open or fold this section';
  const row = el.closest('.srow, .set-row, .bigrow, .colrow, label'), lab = row && row !== el ? (row.querySelector('.sl, label, b, span') || row).textContent.replace(/\s+/g, ' ').trim().slice(0, 60) : '';
  if (ty === 'range') return (lab || 'Slider') + ': drag to change it';
  if (ty === 'checkbox') return (lab || tx || 'Option') + ': tick to switch it on';
  if (ty === 'color') return (lab || 'Colour') + ': click to pick a colour';
  if (ty === 'number' || ty === 'text') return (lab || 'Value') + ': type a value';
  if (tag === 'SELECT') return (lab || 'List') + ': pick one from the list';
  if (tag === 'BUTTON' && el.closest('.seg, .presets, .tseg')) return 'Choose: ' + (tx || 'this option');
  if (tag === 'BUTTON' && tx) return tx.replace(/^[^A-Za-z0-9]+/, '');
  return '';
}
function tipFill() {
  for (const el of document.querySelectorAll('button, input[type=range], input[type=checkbox], input[type=color], input[type=number], select, summary, .crow')) {
    if (el.title) continue; let has = false;
    for (let e = el.parentElement; e && e !== document.body; e = e.parentElement) { if (e.title) { has = true; break; } if (e.classList.contains('srow') || e.classList.contains('set-row') || e.classList.contains('bigrow')) break; }
    if (has) continue; const t = tipFor(el); if (t) el.title = t; }
}
{ let tm = 0; const run = () => { tm = 0; try { tipFill(); } catch (e) {} };
  new MutationObserver(() => { if (!tm) tm = setTimeout(run, 140); }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['title'] }); setTimeout(run, 600); }

/* ============================================================ Welcome tour: one step per tool, shown once on the very first start
   (a dimmed window with a light on the Beat Sync / Timeline / Image buttons). Settings > Welcome tour shows it again. */
const TOUR = { i: 0, on: false, steps: [
  { sel: '#appmode [data-m=video]', t: 'Beat Sync', b: 'Start here. Give Kiru a song and your clips: it finds every beat and lines your clips up with it, so your edit is on the music from the first try.' },
  { sel: '#appmode [data-m=timeline]', t: 'Timeline', b: 'The full multi-track editor: tracks, keyframes, effects, green screen and text. One click sends a Beat Sync edit here to refine it by hand.' },
  { sel: '#appmode [data-m=image]', t: 'Image Editor', b: 'Layers, cut-outs, text and templates for thumbnails and posters. "From a picture" rebuilds any poster as layers you can edit.' },
  { sel: '#appmode [data-m=puppet]', t: 'Puppet', b: 'Cut any character into pieces and make it dance: ready-made moves that follow the beat, or your own poses with smooth movement in between.' },
  { sel: '#appmode [data-m=animation]', t: 'Animation', b: 'Whole scenes and music videos: your pictures, puppets and props bounce, roll by and travel, all on the beat of your song.' }] };
function tourPaint() {
  const st = TOUR.steps[TOUR.i], el = document.querySelector(st.sel), r = el ? el.getBoundingClientRect() : { left: 20, top: 20, width: 80, height: 30 }, pad = 6;
  const hole = $('#tour-hole'), card = $('#tour-card');
  hole.style.left = (r.left - pad) + 'px'; hole.style.top = (r.top - pad) + 'px'; hole.style.width = (r.width + 2 * pad) + 'px'; hole.style.height = (r.height + 2 * pad) + 'px';
  $('#tour-n').textContent = `${TOUR.i + 1} of ${TOUR.steps.length}`; $('#tour-t').textContent = st.t; $('#tour-b').textContent = st.b;
  $('#tour-dots').innerHTML = TOUR.steps.map((_, i) => `<i class="${i === TOUR.i ? 'on' : ''}"></i>`).join('');
  $('#tour-next').textContent = TOUR.i === TOUR.steps.length - 1 ? 'Start editing' : 'Next'; $('#tour-back').classList.toggle('hidden', TOUR.i === 0);
  const cw = 330, x = Math.min(window.innerWidth - cw - 16, r.left + r.width + 22), y = Math.max(16, Math.min(window.innerHeight - 220, r.top - 12));
  card.style.left = x + 'px'; card.style.top = y + 'px';
}
function tourStart() { TOUR.i = 0; TOUR.on = true; $('#tour').classList.remove('hidden'); tourPaint(); }
function tourEnd() { TOUR.on = false; $('#tour').classList.add('hidden'); try { localStorage.setItem('kiru.tour', '1'); } catch (e) {} setTimeout(feOffer, 250); }
$('#tour-next').onclick = () => { if (TOUR.i >= TOUR.steps.length - 1) return tourEnd(); TOUR.i++; tourPaint(); };
$('#tour-back').onclick = () => { if (TOUR.i > 0) { TOUR.i--; tourPaint(); } };
$('#tour-skip').onclick = tourEnd;
window.addEventListener('resize', () => { if (TOUR.on) tourPaint(); });
document.addEventListener('keydown', e => { if (!TOUR.on) return; if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); tourEnd(); } else if (e.key === 'Enter' || e.key === 'ArrowRight') { e.preventDefault(); e.stopImmediatePropagation(); $('#tour-next').click(); } else if (e.key === 'ArrowLeft') { e.preventDefault(); e.stopImmediatePropagation(); $('#tour-back').click(); } }, true);
setTimeout(() => { let seen = true, test = false; try { seen = !!localStorage.getItem('kiru.tour'); test = !!localStorage.getItem('kiru.noRestore'); } catch (e) {}
  const busy = [...document.querySelectorAll('.overlay:not(.hidden), .modal:not(.hidden)')].some(o => o.id !== 'tour' && o.getClientRects().length);
  if (!seen && !test && !busy && !KNEST) tourStart(); }, 1800);
$('#set-guide').onclick = () => { setClose(); openHelp(); };
$('#set-about').onclick = () => { setClose(); openHelp('about'); };
window.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#settings').classList.contains('hidden')) { e.preventDefault(); e.stopImmediatePropagation(); setClose(); } }, true);

/* ---------------------------------------------------------------- preview volume + output device */
const songTrim = lufs => lufs == null || lufs < -60 ? 1 : Math.min(1, Math.pow(10, (-17 - lufs) / 20));      // most music is mastered at -14 to -6 LUFS: played raw it jumps out at you
let monTrim = 1;
const monVol = () => SET.mute ? 0 : clamp(SET.vol, 0, 100) / 100;
function masterOut(ctx) {            // everything Kiru plays goes through one gain per audio context: the preview volume
  if (!ctx._kOut) { ctx._kOut = ctx.createGain(); ctx._kOut.gain.value = monVol() * (ctx === actx ? monTrim : 1); ctx._kOut.connect(ctx.destination); }
  return ctx._kOut;
}
function volApply() {
  for (const c of [actx, TL.actx]) if (c && c._kOut) c._kOut.gain.value = monVol() * (c === actx ? monTrim : 1);
  if (!actx) audio.volume = monVol() * monTrim; $('#ani-audio').volume = monVol() * ((ANI.song && ANI.song.trim) || 1);
  for (const el of document.querySelectorAll('#ivid, #lab-vid, audio.aux:not(#ani-audio)')) el.volume = monVol();
  $('#g-vol').value = SET.mute ? 0 : SET.vol; $('#gvol').classList.toggle('muted', SET.mute || SET.vol <= 0);
  $('#g-vol').style.setProperty('--p', (SET.mute ? 0 : SET.vol) + '%');
  $('#set-vol').value = SET.vol; $('#set-vol-v').textContent = SET.vol + '%';
}
for (const id of ['#g-vol', '#set-vol']) $(id).addEventListener('input', e => { SET.vol = +e.target.value; SET.mute = false; volApply(); setSave(); });
$('#g-mute').onclick = () => { SET.mute = !SET.mute; if (!SET.mute && SET.vol <= 0) SET.vol = 60; volApply(); setSave(); };
function audApplyOut() {             // send the sound to the chosen output device (Chromium / WebView2: setSinkId)
  const id = SET.out || '';
  for (const c of [actx, TL.actx]) if (c && typeof c.setSinkId === 'function') c.setSinkId(id).catch(() => {});
  for (const el of document.querySelectorAll('audio, video')) if (typeof el.setSinkId === 'function') el.setSinkId(id).catch(() => {});
}
async function audList(ask) {        // fill the two device lists. Names are only given once the microphone has been allowed
  const md = navigator.mediaDevices, note = $('#set-aud-note');
  if (!md || !md.enumerateDevices) { note.textContent = 'This window cannot list audio devices, so Kiru uses the system default for both.'; return; }
  if (ask) { try { const st = await md.getUserMedia({ audio: true }); st.getTracks().forEach(t => t.stop()); }
    catch (e) { note.innerHTML = '<b style="color:var(--bad)">The microphone was not allowed.</b> Allow it for Kiru in the system sound / privacy settings and try again.'; } }
  let devs = []; try { devs = await md.enumerateDevices(); } catch (e) {}
  const fill = (sel, kind, cur, def) => { const list = devs.filter(d => d.kind === kind && d.deviceId !== 'default' && d.deviceId !== 'communications');
    sel.innerHTML = `<option value="">${esc(T(def))}</option>` + list.map((d, i) => `<option value="${esc(d.deviceId)}">${esc(d.label || (kind === 'audiooutput' ? 'Output ' : 'Microphone ') + (i + 1))}</option>`).join('');
    sel.value = list.some(d => d.deviceId === cur) ? cur : ''; return list; };
  const outs = fill($('#set-out'), 'audiooutput', SET.out, 'System default'), mics = fill($('#set-mic'), 'audioinput', SET.mic, 'System default');
  $('#set-out').disabled = !(window.AudioContext && typeof AudioContext.prototype.setSinkId === 'function') && !('setSinkId' in HTMLMediaElement.prototype);
  if (mics.length && mics.some(d => d.label)) { note.textContent = `${outs.length} output device${outs.length === 1 ? '' : 's'} and ${mics.length} microphone${mics.length === 1 ? '' : 's'} found. The microphone is only used while you record a voiceover.`; if (ask) micMeter(true); }
  else if (!ask) note.textContent = 'Device names appear after the microphone is allowed once. The microphone is only used while you record a voiceover.';
}
$('#set-mic-ask').onclick = () => audList(true);
$('#set-out').onchange = e => { SET.out = e.target.value; setSave(); audApplyOut(); };
$('#set-mic').onchange = e => { SET.mic = e.target.value; setSave(); micMeter(true); };
if (navigator.mediaDevices && navigator.mediaDevices.addEventListener) navigator.mediaDevices.addEventListener('devicechange', () => { if (!$('#settings').classList.contains('hidden')) audList(false); });
const micGet = async () => { const md = navigator.mediaDevices;
  if (SET.mic) { try { return await md.getUserMedia({ audio: { deviceId: { exact: SET.mic } } }); } catch (e) { /* unplugged: the default one */ } }
  return md.getUserMedia({ audio: true }); };
const MIC = { stream: null, ctx: null, raf: 0 };
async function micMeter(on) {        // a small level bar in Settings: proof that the chosen microphone hears you
  cancelAnimationFrame(MIC.raf); if (MIC.stream) { MIC.stream.getTracks().forEach(t => t.stop()); MIC.stream = null; } if (MIC.ctx) { MIC.ctx.close().catch(() => {}); MIC.ctx = null; }
  $('#set-mic-lvl').style.width = '0%'; const my = MIC.tok = (MIC.tok || 0) + 1; if (!on || VO.rec) return;
  try { const st = await micGet(); if (my !== MIC.tok) { st.getTracks().forEach(t => t.stop()); return; } MIC.stream = st; MIC.ctx = new (window.AudioContext || window.webkitAudioContext)(); const an = MIC.ctx.createAnalyser(); an.fftSize = 512; MIC.ctx.createMediaStreamSource(MIC.stream).connect(an);
    const buf = new Uint8Array(an.fftSize); const tick = () => { an.getByteTimeDomainData(buf); let pk = 0; for (const v of buf) pk = Math.max(pk, Math.abs(v - 128)); $('#set-mic-lvl').style.width = Math.min(100, pk / 128 * 160) + '%'; MIC.raf = requestAnimationFrame(tick); }; tick();
  } catch (e) { /* not allowed: the note already says so */ }
}

/* ---------------------------------------------------------------- Timeline: Record Voiceover */
const VO = { rec: null, chunks: [], stream: null, f0: 0, t0: 0, tm: 0, n: 0 };
async function voStart() {
  if (!navigator.mediaDevices || !window.MediaRecorder) { toast('Recording is not available in this window.', 'bad'); return; }
  micMeter(false);
  try { VO.stream = await micGet(); }
  catch (e) { toast('Kiru could not open the microphone. Check that one is plugged in and allowed for Kiru, then pick it in <b>Settings &rsaquo; Audio</b>.', 'bad'); return; }
  const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'].find(m => MediaRecorder.isTypeSupported(m)) || '';
  VO.chunks = []; VO.rec = new MediaRecorder(VO.stream, mime ? { mimeType: mime } : undefined);
  VO.rec.ondataavailable = e => { if (e.data && e.data.size) VO.chunks.push(e.data); };
  VO.rec.onstop = voDone; VO.f0 = tlFrame(); VO.t0 = performance.now(); VO.rec.start(250);
  $('#tl-vo').classList.add('rec'); clearInterval(VO.tm);
  VO.tm = setInterval(() => { const sec = (performance.now() - VO.t0) / 1000; $('#tl-vo-lab').textContent = 'Stop  ' + Math.floor(sec / 60) + ':' + String(Math.floor(sec % 60)).padStart(2, '0'); }, 200);
  $('#tl-vo-lab').textContent = 'Stop  0:00';
  if (!TL.playing && TL.clips.length) tlPlay();                     // the edit plays while you speak (headphones keep it out of the recording)
  toast('Recording. Speak now &mdash; click <b>Stop</b> when you are done.' + (TL.clips.some(c => !c.p.mute) ? ' Wear headphones so the timeline\'s own sound is not recorded too.' : ''), 'ok');
}
function voStop() { if (VO.rec && VO.rec.state !== 'inactive') VO.rec.stop(); }
async function voDone() {
  clearInterval(VO.tm); $('#tl-vo').classList.remove('rec'); $('#tl-vo-lab').textContent = 'Record Voiceover';
  if (TL.playing) tlPause();
  const rec = VO.rec; VO.rec = null; if (VO.stream) { VO.stream.getTracks().forEach(t => t.stop()); VO.stream = null; }
  const type = (rec && rec.mimeType) || 'audio/webm', blob = new Blob(VO.chunks, { type }); VO.chunks = [];
  if (blob.size < 800) { toast('Nothing was recorded. Is the right microphone chosen in <b>Settings &rsaquo; Audio</b>?', 'bad'); return; }
  const ext = /ogg/.test(type) ? 'ogg' : /mp4/.test(type) ? 'm4a' : 'webm', f0 = VO.f0;
  const file = new File([blob], `Voiceover ${++VO.n}.${ext}`, { type: type.split(';')[0] });
  toast('Saving the recording&hellip;');
  await tlImport([file], m => {
    const d = Math.max(1, Math.round(m.dur * FPS)), free = t => !TL.clips.some(c => c.track === t && c.start < f0 + d && c.start + c.dur > f0);
    let tr = tlARows().find(free);
    if (!tr && tlARows().length < TL_MAXA && tlTrackInsert('A', tlARows().length + 1)) tr = tlARows().find(free);
    tr = tr || tlARows()[tlARows().length - 1];
    tlPush(); const c = tlNewClip(m, tr, f0); tlOverwrite(tr, c.start, c.start + c.dur, null); TL.clips.push(c); TL.sel = c.id; tlChanged();
    toast(`<b>${esc(m.name.replace(/\.[^.]+$/, ''))}</b> is on ${tr} at ${tlTC(f0)} (${fmt2(m.dur)}).`, 'ok');
  });
  const bad = TL.media.find(x => x.name === file.name && x.status === 'error'); if (bad) toast('The recording could not be read: ' + esc(bad.err || ''), 'bad');
}
$('#tl-vo').onclick = () => VO.rec ? voStop() : voStart();
$('#tl-clear').onclick = () => {
  if (!TL.clips.length && !TL.markers.length) { toast('The timeline is already empty.'); return; }
  if (!confirm(`Clear the timeline?\n\n${TL.clips.length} clip${TL.clips.length === 1 ? '' : 's'} and ${TL.markers.length} marker${TL.markers.length === 1 ? '' : 's'} are removed. Your files stay in the Project panel, and Ctrl+Z brings everything back.`)) return;
  if (TL.playing) tlPause(); tlPush(); TL.clips = []; TL.markers = []; TL.sel = null; tlSeek(0); tlChanged();
  toast('Timeline cleared. <b>Ctrl+Z</b> brings it back.', 'ok');
};

/* ---------------------------------------------------------------- quick colours: every colour box in Kiru opens this first */
const KP_BASE = ['#ffffff', '#000000', '#ff3b30', '#ff9500', '#ffd60a', '#34c759', '#00c7be', '#32ade6', '#0a84ff', '#5e5ce6', '#bf5af2', '#ff2d92',
  '#6ef0d0', '#8b7bff', '#ffd34d', '#ff6b81', '#c0c0c8', '#6b6b78', '#3a2a1e', '#f5e6c8', '#7a1f2b', '#0f3d2e', '#10224a', '#2a1140'];

