const gT = s => i18nLook(s.replace(/\s+/g, ' ')) ?? s;
const gMark = s => esc(gT(s)).replace(/\[([^\]]+)\]/g, (_, b) => `<span class="ui">${gT(b.replace(/&amp;/g, '&'))}</span>`).replace(/\{([^}]+)\}/g, (_, k) => k.split(' + ').map(x => `<kbd>${gT(x)}</kbd>`).join(' + ').replace(/\+(?=\S)/g, '+'));
const G_BS = ['start', 'templates', 'structure', 'clips', 'fx', 'velocity', 'pulse', 'trans', 'overlays', 'polish', 'render'], G_TOOLS = ['timeline', 'image', 'puppet', 'animation', 'downloads'];
const GUIDE = {
  start: ['lightning', 'Your first edit', 'A song, a few clips, and Kiru puts every cut on the beat.', [
    ['Load a song', 'Any music file works. Pick the 15 to 30 seconds you like best.', '#btn-song'], ['Add your clips', 'Videos, pictures and GIFs. Drop them on the left side, or search for anime clips under [Find].', '#bin'],
    ['Fill the cuts', 'One click spreads your clips over every cut. You can swap any of them later.', '#fill-empty'], ['Play it, then export', 'Press {Space} to watch. [Export] makes the finished video.', '#top-export']],
    [['How the window works', 'Clips on the left, the picture in the middle, settings on the right, the timeline below. What you click on the timeline is what the right side shows.'], ['Other shapes', '[16:9] under the picture switches the whole edit to vertical, square or cinema.'],
      ['Another part of the song', '[Change range] next to the song name. Your clips stay.'], ['Nothing gets lost', 'Everything saves itself, and {Ctrl+Z} takes back any step.']]],
  templates: ['squares-four', 'Templates', 'A finished edit with empty spots. You only put your own clips in.', [
    ['Pick a template', 'Rest the pointer on one to see it move. Click it to open it.', '#tpl-grid .tpl-c[data-id], #start-tpl'], ['Add your clips', 'Pick several at once and they fill in order. Videos, pictures and GIFs all work.', '#tpl-strip #tplf-many, #tpl-grid .tpl-c[data-id]'],
    ['Change the words', 'Every text is on the right side. Type over it, or remove it.', '#tpl-side textarea, #tpl-grid .tpl-c[data-id]'], ['Add the song', 'Kiru finds the right part by itself. You can also use free music.', '#tplf-song, #tpl-grid .tpl-c[data-id]']],
    [['The same number twice', 'Spots with the same number and colour show the same clip. Fill one and the others follow.'], ['Another clip in one place only', 'Click the spot, press [Replace], then choose [Only here].'],
      ['Swap two clips', 'Drag one spot onto the other.'], ['Choose the part that plays', 'Click a spot. If the clip is longer than it needs, drag the strip to the part you want.'], ['Make it a template of your own', 'Press [Save as a template]. Next time you only put new clips in.'], ['Hear your clips', 'They are silent at first. Click a spot and switch on [Sound of this clip].'], ['Change everything else', '[Open in Timeline] turns it into a normal project with every layer.']]],
  structure: ['bookmark-simple', 'Parts', 'Decide where the video cuts.', [
    ['Choose how often it cuts', '[Every beat] is the classic. [Hold 2] and [Hold 4] are calmer, [½ beat] is faster.', '#mc-rate, #p-structure .rates, #p-structure .rate'], ['Move a cut', 'Drag its line on the timeline. It jumps to the beat.', '#detail'],
    ['Remove or add one', 'Click a line to remove it. Double-click an empty spot to add one.', '#detail'], ['Give the chorus its own pace', 'Stop where it starts and press [Split at playhead]. Each part has its own cut rate.', '#mc-split']],
    [['Cut by feel', 'Press [Tap] above the timeline, then {Space} on every beat you want a cut.'], ['Mark a drop or a word', 'Press {M} while it plays. Everything you drag jumps to the marker, and [Cut at every marker] cuts on all of them.'],
      ['Exact times', 'Type the start and end at the top of this tab, or step one frame with {,} and {.}'], ['Off the beat', 'Hold {Shift} while dragging, or switch [Snap] off.']]],
  clips: ['crop', 'Clip', 'Choose what one cut shows, and how.', [
    ['Pick a cut', 'Click it on the timeline. Its number shows up big on the right.', '#detail'], ['Give it a clip', 'Click a clip on the left, or drop a file straight onto the cut.', '#bin'],
    ['Frame the picture', 'Drag it in the preview. {Ctrl + wheel} makes it bigger or smaller.', '#stage'], ['Pick the moment', '[Start in clip] decides which second of the video you see.', '.srow:has(#cut-start)']],
    [['Two or three at once', '[Duo], [Triptych] and [Split] show several clips in one cut. Each has its own place, size and rotation.'], ['Animate a value', 'Click the stopwatch next to it. Move the playhead, change the value, and it moves between the two.'],
      ['Several cuts at once', 'Hold {Ctrl} or {Shift} and click cuts on the timeline, then change them together.'], ['The same clip everywhere', '[All cuts in this part] can put this video on the whole part. Every cut shows another moment of it.']]],
  fx: ['magic-wand', 'Effects', 'Colour, cut-outs, cards and movement for one cut.', [
    ['Add an effect', 'Open [Effects] and click one. The picture shows it right away.', '#fx-box'], ['Change the colours', '[Colour] has wheels for shadows and light, curves, and changes to one colour only.', '#bsgr-box'], ['Cut out the character', '[Cut-out & silhouette] finds them by itself. Then they can bounce, glow or turn into a silhouette.', '#co-box']],
    [['Cards', '[Card & frame] puts the clip on a card with a border, or on several cards you place yourself.'], ['Clips on top', '[Overlays] floats pictures, GIFs and videos over this cut. Drag them in the preview.']]],
  velocity: ['gauge', 'Speed', 'Slow on the hit, fast in between.', [
    ['Change one cut', '[0.5x slow-mo] is slow motion, [2x fast] is double speed.', '#speedbox'], ['Slow on the beat', 'Pick [Slam] for the classic look. [Whole edit] puts it on every cut.', '#vel-style, #vel-styles, #p-velocity .seg'], ['Slow it by hand', 'Switch on [Slow it by hand (Hold V)], press play and hold {V} where you want it slow.', '.bigrow:has(#vh-on)']],
    [['Speed graph', 'Drag the dots: up is faster, down is slower. Double-click the line to add one.'], ['Smooth slow motion', '[New frames] draws the missing frames. [Real frames] stays sharpest and is best for anime.']]],
  pulse: ['heartbeat', 'Pulse', 'The picture thumps with the music.', [
    ['Switch it on', 'The picture now zooms a little on every beat.', '#p-pulse .switch'], ['Set how hard', '[Intensity] goes from a nudge to a slam.', '#p-pulse .srow:has(#pulse-int), #pulse-int'], ['Move a thump', 'Drag its diamond on the timeline. Click it for its own style, double-click to add one.', '#detail']],
    [['Tap your own', '[Tap to Sync], then {Space} on every beat you feel.'], ['Keep a part calm', '[No pulse] keeps one part still while the rest thumps.'], ['Thumps are not cuts', 'Cut every second beat and thump on every half beat if you like. One never moves the other.']]],
  trans: ['intersect', 'Transition', 'How one shot turns into the next.', [
    ['Pick one for the whole part', 'Click [Zoom in], [Slide left] or any other. It goes on every cut of the part.', '#tdef'], ['Change just one', 'Click its round sign between two cuts on the timeline, then pick another.', '#detail'], ['Set the pace', '[Fast] is a quick swipe, [Slow] is soft.', '#tlen, #p-trans .seg']],
    [['How it moves', '[Smooth], [Snappy] or [Punchy] decides how hard it snaps.'], ['A flash on top', '[+ Flash] goes on any transition, so a cut can swipe and flash at once.']]],
  overlays: ['text-t', 'Text', 'Words, stickers and logos over the edit.', [
    ['Add a text', 'Double-click the Text row on the timeline, then type.', '#tt-text'], ['Choose when it shows', 'Drag it along the timeline. Pull an end to make it longer or shorter.', '#detail'], ['Place it', 'Drag it on the picture. The corner square changes its size.', '#stage']],
    [['Make it move', '[Animation presets] set how it comes in, leaves and loops.'], ['Behind the character', '[Behind the subject] slips the words between the person and the background.'], ['More fonts', '[Aa…] next to the font opens the font browser with free fonts.']]],
  polish: ['sparkle', 'Finish', 'One look, a title and an intro for the whole edit.', [
    ['Give it a look', '[Look] puts one colour style over everything.', '#p-polish .card'], ['Add a title', '[Glowing title]: type it, pick a font and colour, and choose when it appears.', '#po-title-card'], ['Sign it', '[Watermark]: type your name and pick a look. It can stand still or move.', '#po-wm-card']],
    [['Build up to the drop', '[Enable Intro Sequence] uses the music before your range and ends right in the drop.'], ['Start blurred', '[Blur the start of the edit] opens soft and clears up as the music comes in.']]],
  render: ['export', 'Export', 'Check it, pick where it goes, make the video.', [
    ['Read the list', 'A red cross shows what is missing, and where.', '#rd-checks'], ['Pick where it goes', 'YouTube, TikTok, Instagram: one click sets the shape and the format.', '#ex-presets'], ['Make the video', 'Press the big button. It takes a few minutes, and you can watch the progress.', '#rd-render']],
    [['Several edits in a row', '[Add to Queue] saves this edit as it is now and renders them one after another.'], ['Which format', '[MP4] plays everywhere. [MP4 HEVC] is half the size. [MOV ProRes] keeps the most quality for another editor.'], ['Sound levels', '[Global audio] sets the song, the clips and the fades at the start and end.']]],
  timeline: ['film-strip', 'Timeline', 'Place every clip by hand, on as many tracks as you like.', [
    ['Bring in your files', '[Import], or drop them on the window.', '#tl-import'], ['Put a clip on a track', 'Drag it down. {V2} lies on top of {V1}, sound goes on {A1}.', '#tl-area'], ['Change it', 'Click it: the settings are on the right. Drag effects and transitions onto it.', '#tl-ectabs, .tl-fx']],
    [['Bring your Beat Sync edit', 'The paper plane at the top of Beat Sync sends it here, cut by cut.'], ['Animate a value', 'Click the stopwatch next to it. Move the playhead, change the value, and it moves between the two.'], ['Use a ready-made move', '[Ready-made moves] on the right animates the clip for you. Change the keyframes afterwards if you like.'], ['Follow something that moves', '[Tracking] in the settings of a clip pins a text or picture to a hand, a face or a sign.'], ['Ramp to the beat', '[Velocity to the beat] in [Time Remapping] slows the clip on its beat markers.']]],
  image: ['image', 'Image', 'Thumbnails, cut-outs and posters, in layers.', [
    ['Open a picture', 'Open, drop or paste one, or start with a blank page.', '#im-empty-open, #im-open'], ['Cut something out', '[Cut out the subject] finds the character and puts it on its own layer.', '#im-cutout, #im-empty-open'], ['Write on it', 'Press {T}, click and type. The [Style] tab has outline, shadow and glow.', '#im-tools [data-t=text]'], ['Use it', '[Export] saves a PNG. [To Beat Sync] puts it with your clips.', '#top-export']],
    [['Paint a selection', 'The selection brush {A} grows to the edges of what you paint over. Hold {Alt} to take away.'], ['Remove something', 'Select it, then [Erase] paints it out of the picture.']]],
  puppet: ['person-simple-tai-chi', 'Puppet', 'Cut a character into pieces and let it dance.', [
    ['Try the sample', '[Sample character] shows how it works in one click.', '#pup-empty .btn, #pup-sample'], ['Add your own parts', 'Head, body, arms: one PNG each, or take the layers from the Image Editor.', '#pup-add'], ['Pick a move', '[Groove], [Walk] or [Head bob]: it follows the beat by itself.', '#pup-pre'], ['Send it to your edit', 'The buttons under the picture take it to Beat Sync or the Timeline.', '#pup-tobs']],
    [['Joints', '[Joint] moves the point a part turns around.'], ['Your own moves', '[Poses] saves positions and moves smoothly between them. [Keyframes] animates one part at a time.']]],
  animation: ['mountains', 'Animation', 'Whole scenes that move with the song.', [
    ['Fill the scene', 'Add pictures, puppets, text and props from the left.', '#ani-addimg'], ['Let things move', 'Click one and choose how it bounces, rolls or travels.', '#ani-view'], ['Add more scenes', '[Scene] at the bottom. Each one lasts as many beats as you say.', '#ani-addsc']], []],
  downloads: ['download-simple', 'Download', 'Get videos, sound and pictures from a link.', [
    ['Paste a link', 'YouTube, TikTok, Instagram and hundreds of other sites.', '#dl-url, #dlapp textarea, #dlapp input[type=text]'], ['Choose what you want', 'The video, only the sound or the pictures, and the file type.', '#dl-kind'], ['Put it in your edit', '[To Beat Sync] on a finished download, and it is with your clips.', '#dl-list']],
    [['A whole channel', 'A playlist or profile link gets everything in it, in a folder of its own. Several links: one per line.']]],
  keys: ['keyboard', 'Shortcuts', "Keys that work everywhere, and the ones of the Timeline. You can change the Timeline's in Settings.", [], []],
  about: ['info', 'About', 'Kiru is a creator suite that runs entirely on your PC: beat-synced edits, a multi-track timeline and an image editor in one app.', [], []],
};
const G_KEYS = [['Space', 'Play / pause'], ['Ctrl+Z', 'Undo'], ['Ctrl+Shift+Z', 'Redo'], ['Ctrl+S', 'Save project'], ['Ctrl+O', 'Open project'], ['← →', 'Previous / next cut'], [', .', 'One frame back / forward'], ['J L', 'One second back / forward'], ['Home End', 'Start / end'], ['M', 'Marker at the playhead'], ['V', 'Hold: slow motion'], ['Ctrl + wheel', 'Zoom'], ['F1', 'Guide']];
const currentGuide = () => { if (document.body.classList.contains('tplm') || seen('#tpl-grid .tpl-c')) return 'templates'; const m = document.body.classList.contains('dl') ? 'dl' : gMode(); if (m !== 'bs') return { tl: 'timeline', im: 'image', img: 'image', pup: 'puppet', ani: 'animation', dl: 'downloads' }[m] || 'start'; return !S.an ? 'start' : S.phase === 'clips' && document.body.dataset.sub === 'fx' ? 'fx' : S.phase; };
const helpNow = { key: 'start' };
const gIcon = n => `<svg class="ph" aria-hidden="true"><use href="#ph-${n}"/></svg>`;
function openHelp(which) { closeWelcome(); $('#help-find').value = ''; showGuide(which || currentGuide()); $('#help').classList.remove('hidden'); $('#help-find').focus({ preventScroll: true }); }
function helpNav(key) { const one = k => `<button data-k="${k}" class="${k === key ? 'on' : ''}">${gIcon(GUIDE[k][0])}<span>${esc(gT(GUIDE[k][1]))}</span></button>`;
  $('#help-nav-list').innerHTML = `<div class="hn-h">Beat Sync</div>${G_BS.map(one).join('')}<div class="hn-h">${esc(gT('The other tools'))}</div>${G_TOOLS.map(one).join('')}<div class="hn-h"></div>${['keys', 'about'].map(one).join('')}`; }
const doCard = (d, k, i) => `<div class="hp-do"><i>${i + 1}</i><div><b>${esc(gT(d[0]))}</b><p>${gMark(d[1])}</p></div>${d[2] ? `<button class="btn sm" data-show="${k}:${i}">${esc(gT('Show me'))}</button>` : ''}</div>`;
const moreRow = m => `<div class="hp-more"><b>${esc(gT(m[0]))}</b><p>${gMark(m[1])}</p></div>`;
function showGuide(key) {
  if (!GUIDE[key]) key = 'start'; helpNow.key = key; const [, name, what, todo, more] = GUIDE[key]; helpNav(key);
  let h = `<h2 id="help-title">${esc(gT(name))}</h2><p class="hp-what">${gMark(what)}</p>`;
  if (key === 'keys') { const kb = t => t.split(' ').map(x => x === '+' ? '+' : `<kbd>${esc(gT(x))}</kbd>`).join(' '); h += `<div class="hp-keys">${G_KEYS.map(([k, t]) => `<div><span>${esc(gT(t))}</span><span>${kb(k)}</span></div>`).join('')}</div><h3>${esc(gT('Timeline'))}</h3><div class="hp-keys">${KEY_ACTS.filter(a => keyLabel(a[0])).map(([a, t]) => `<div><span>${esc(gT(t))}</span><kbd>${esc(keyLabel(a))}</kbd></div>`).join('')}</div>`; }
  else if (key === 'about') h += ['© 2026 Aden. All rights reserved.', 'Kiru is free and open source (MIT). Found a bug or have an idea? Open an issue on the project page.', 'Built with Flask, PyWebView, FFmpeg, OpenCV, librosa and ONNX Runtime.'].map(t => `<p class="hp-p">${esc(gT(t))}</p>`).join('');
  else h += todo.map((d, i) => doCard(d, key, i)).join('') + (more.length ? `<h3>${esc(gT('Go further'))}</h3>${more.map(moreRow).join('')}` : '');
  $('#help-page').innerHTML = h; $('.help-body').scrollTop = 0;
}
function helpSearch(q) {
  q = q.trim().toLowerCase(); if (!q) { showGuide(helpNow.key); return; } const W = q.split(/\s+/), hit = a => { const t = (a[0] + ' ' + a[1] + ' ' + gT(a[0]) + ' ' + gMark(a[1]).replace(/<[^>]+>/g, '')).toLowerCase(); return W.every(w => t.includes(w)); }; let h = '', n = 0; helpNav('');
  for (const k of [...G_BS, ...G_TOOLS]) { const G = GUIDE[k], nm = hit([G[1], G[2]]), D = G[3].map((d, i) => [d, i]).filter(x => nm || hit(x[0])), M = G[4].filter(m => nm || hit(m)); if (!D.length && !M.length) continue; n += D.length + M.length; h += `<h3>${gIcon(G[0])}${esc(gT(G[1]))}</h3>${D.map(([d, i]) => doCard(d, k, i)).join('')}${M.map(moreRow).join('')}`; }
  $('#help-page').innerHTML = n ? h : `<p class="hp-what">${esc(gT('Nothing found. Try another word.'))}</p>`; $('.help-body').scrollTop = 0;
}
const closeHelp = () => $('#help').classList.add('hidden');
$('#btn-help').onclick = () => openHelp(); $('#help-close').onclick = closeHelp; $('#help-find').addEventListener('input', e => helpSearch(e.target.value));
$('#help').addEventListener('click', e => { if (e.target.id === 'help') return closeHelp(); const n = e.target.closest('[data-k]'), s = e.target.closest('[data-show]'); if (n) { $('#help-find').value = ''; showGuide(n.dataset.k); } if (s) { const [k, i] = s.dataset.show.split(':'); closeHelp(); guideGo(k, GUIDE[k][3][+i]); } });
const seen = q => q.split(',').map(x => document.querySelector(x.trim())).find(e => e && e.getClientRects().length && !e.disabled) || null;
function guideTab(q) { const e = document.querySelector(q), p = e && !e.offsetWidth && e.closest('#pup-scroll [data-ec], #ani-scroll [data-ec]'); if (p) (p.closest('#pup-scroll') ? pupEc : aniEc)(p.dataset.ec); if (q.includes('#im-cutout') && e && !e.offsetWidth && !$('#im-ectabs').classList.contains('hidden')) imEcTab('cut'); }
function guideGo(k, d) {
  if (k === 'templates') { if (!document.body.classList.contains('tplm')) { if (gMode() !== 'bs') setAppMode('video'); tplGallery(true); } const go = n => { const el = seen(d[2]); if (el) { el.scrollIntoView({ block: 'nearest' }); setTimeout(() => spot(el, d), 60); } else if (n) setTimeout(() => go(n - 1), 200); }; setTimeout(() => go(15), 260); return; }
  if (G_TOOLS.includes(k)) { if (currentGuide() !== k) setAppMode({ downloads: 'downloads', timeline: 'timeline', image: 'image', puppet: 'puppet', animation: 'animation' }[k]); }
  else { if (gMode() !== 'bs') setAppMode('video'); if (k !== 'start') { if (!S.sections.length) { spot($(S.song ? '#btn-range' : '#btn-song'), GUIDE.start[3][0]); return; } if (k === 'render') setPhase('render'); else { const b = $(k === 'fx' ? '#steps [data-sub=fx]' : `#steps [data-step=${k}]:not([data-sub])`); if (b) b.click(); } } }
  setTimeout(() => { guideTab(d[2]); let el = seen(d[2]); if (!el && G_TOOLS.includes(k)) { d = GUIDE[k][3][0]; el = seen(d[2]); } if (!el) { toast(gMark(d[1]), 'ok'); return; } const fold = el.closest('details:not([open])'); if (fold) fold.open = true; if (el.tagName === 'DETAILS') el.open = true; el.scrollIntoView({ block: 'nearest' }); setTimeout(() => spot(el, d), 60); }, 260);
}
const SPOT = { box: null, tm: 0 };
function spot(el, d) {
  spotOff(); if (!el) return; const r = el.getBoundingClientRect(), b = document.body.appendChild(Object.assign(document.createElement('div'), { className: 'spot' })), c = document.body.appendChild(Object.assign(document.createElement('div'), { className: 'spot-card' })); b.dataset.noi18n = c.dataset.noi18n = '';
  Object.assign(b.style, { left: r.left - 5 + 'px', top: r.top - 5 + 'px', width: r.width + 10 + 'px', height: r.height + 10 + 'px' }); c.innerHTML = `<b>${esc(gT(d[0]))}</b><p>${gMark(d[1])}</p>`; placeBy(c, r); SPOT.box = [b, c];
  SPOT.tm = setTimeout(() => { for (const n of ['pointerdown', 'keydown', 'wheel']) window.addEventListener(n, spotOff, { capture: true, passive: true, once: true }); }, 250);
}
function spotOff() { clearTimeout(SPOT.tm); if (SPOT.box) for (const e of SPOT.box) e.remove(); SPOT.box = null; }
function placeBy(c, r) {
  const w = c.offsetWidth, h = c.offsetHeight, g = 14, X = clamp(r.left + r.width / 2 - w / 2, 10, innerWidth - w - 10), Y = clamp(r.top + Math.min(r.height, 120) / 2 - h / 2, 10, innerHeight - h - 10);
  const at = r.top - h - g > 8 && r.height < innerHeight * .5 ? [X, r.top - h - g] : r.right + g + w < innerWidth - 8 ? [r.right + g, Y] : r.left - g - w > 8 ? [r.left - g - w, Y] : r.bottom + g + h < innerHeight - 8 ? [X, r.bottom + g] : [clamp(r.left + r.width / 2 - w / 2, 10, innerWidth - w - 10), clamp(r.top + 16, 10, innerHeight - h - 10)];
  c.style.left = at[0] + 'px'; c.style.top = at[1] + 'px'; c.style.right = c.style.bottom = 'auto';
}
