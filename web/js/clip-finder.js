const FD = { src: 'sakuga', by: 'clips', sort: {}, to: 'bs', items: [], page: 0, more: false, busy: 0, cur: null, got: {}, asked: '', seq: 0, sugI: -1 };
const FD_SRC = {
  sakuga: { ph: 'An anime, an animator or what happens: jujutsu kaisen, fighting', chips: ['fighting', 'effects', 'explosions', 'running', 'hair', 'smoke', 'lightning', 'character_acting', 'dancing', 'impact_frames', 'smears', 'debris', 'fire', 'liquid', 'vehicle'] },
  pics: { ph: 'A character, an anime or a tag: goku, solo', chips: [['solo', 'One character'], ['1boy', 'Boy'], ['1girl', 'Girl'], ['transparent_background', 'Clear background'], ['white_background', 'White background'], ['full_body', 'Full body'], ['upper_body', 'Upper body'], ['portrait', 'Portrait'], ['chibi', 'Chibi'], ['monochrome', 'Black and white'], ['official_art', 'Official art'], ['no_humans', 'Only the scene'], ['pixel_art', 'Pixel art']] },
  sprites: { ph: 'What do you need? knight, explosion, forest', chips: [['character', 'Characters'], ['animated', 'Animated'], ['effect', 'Effects'], ['explosion', 'Explosions'], ['background', 'Backgrounds'], ['tileset', 'Tiles'], ['icons', 'Icons'], ['weapon', 'Weapons'], ['monster', 'Monsters']] },
  music: { ph: 'What should it sound like? phonk, calm, battle', chips: [['electronic', 'Electronic'], ['hip hop', 'Hip hop'], ['chill', 'Calm'], ['dark', 'Dark'], ['rock', 'Rock'], ['epic', 'Epic'], ['piano', 'Piano'], ['8bit', '8-bit'], ['drum', 'Drums'], ['happy', 'Happy']] },
  youtube: { ph: 'What should the clips be? demon slayer raw clips', chips: ['twixtor scene pack', 'raw clips no subtitles', 'manga animation pack', 'green screen effects', 'overlay pack'] } };
const FD_SORT = { clips: [['score', 'Best rated'], ['week', 'Popular this week'], ['month', 'Popular this month'], ['year', 'Popular this year'], ['', 'Newest'], ['old', 'Oldest'], ['random', 'Surprise me']],
  anime: [['', 'Most popular'], ['clips', 'Most clips'], ['name', 'By name']], animator: [['', 'Most clips'], ['name', 'By name']], pics: [['score', 'Best rated'], ['', 'Newest']], sprites: [['', 'Most popular'], ['new', 'Newest']], music: [['', 'Most popular'], ['new', 'Newest']] };
const FD_TO = { bs: 'Add to the bin', tl: 'Add to the Timeline', im: 'Add as a layer', pup: 'Add as a part', ani: 'Add to the scene', song: 'Use this song' }, FD_DONE = { song: 'It’s in the edit.', bs: 'It’s in the bin.', tl: 'It’s in the Timeline’s project.', im: 'It’s in the picture.', pup: 'It’s with the parts.', ani: 'It’s in the scene.' };
const fdStill = () => FD.to === 'im' || FD.to === 'pup' || FD.to === 'ani';
const fdWords = () => $('#fd-q').value.split(',').map(s => s.trim()).filter(Boolean), fdKey = w => w.toLowerCase().replace(/\s+/g, '_');
function fdToggleTag(t) {
  const W = fdWords(), i = W.findIndex(w => fdKey(w) === t); if (i >= 0) W.splice(i, 1); else W.push(t); $('#fd-q').value = W.join(', '); fdChipsPaint(); fdSearch(true);
}
function fdChipsPaint() { const on = new Set(fdWords().map(fdKey)); $('#fd-chips').querySelectorAll('[data-c]').forEach(b => b.classList.toggle('on', on.has(b.dataset.c))); }
const fdKind = () => FD.src === 'sakuga' ? FD.by : FD.src;
const fdNice = t => t.replace(/_/g, ' '), fdImg = u => FD.src === 'youtube' ? u : '/api/find/img?u=' + encodeURIComponent(u), fdVia = u => '/api/find/clip?u=' + encodeURIComponent(u), fdDur = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
function finderOpen(to, src) { const was = FD.to, had = FD.src; FD.to = FD_TO[to] ? to : 'bs'; if (src) FD.src = src; else if (FD.src === 'music') FD.src = 'sakuga'; else if (fdStill() && FD.src !== 'pics' && FD.src !== 'sprites') FD.src = 'pics'; if (FD.src !== had) { FD.items = []; FD.cur = null; $('#fd-q').value = ''; $('#fd-grid').textContent = ''; } $('#fd-src').querySelectorAll('[data-s=sakuga],[data-s=youtube]').forEach(b => b.classList.toggle('hidden', fdStill())); const song = FD.to === 'song'; $('#fd-src').classList.toggle('hidden', song); $('#fd-title').textContent = song ? 'Free music' : fdStill() ? 'Find pictures' : 'Find clips'; if (was !== FD.to) FD.items.forEach(fdGotPaint); $('#finder').classList.remove('hidden'); if (S.playing) pause(); fdPaintSrc(); if (!FD.items.length && !FD.busy) fdSearch(true); setTimeout(() => $('#fd-q').focus(), 60); }
function finderClose() { TPL.want = null; $('#finder').classList.add('hidden'); fdHoverStop(); $('#fd-view').innerHTML = ''; FD.cur = null; fdSugHide(); $('#fd-grid').querySelectorAll('.on').forEach(x => x.classList.remove('on')); }
function fdPaintSrc() { const d = FD_SRC[FD.src]; $('#fd-src').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.s === FD.src)); const kind = fdKind(), list = kind === 'anime' || kind === 'animator', o = FD_SORT[kind];
  $('#fd-q').placeholder = kind === 'anime' ? 'Find an anime in the list' : kind === 'animator' ? 'Find an animator in the list' : d.ph; $('#fd-by').classList.toggle('hidden', FD.src !== 'sakuga'); $('#fd-by').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.b === FD.by));
  $('#fd-year').classList.toggle('hidden', kind !== 'anime'); $('#fd-order').classList.toggle('hidden', !o); if (o) { $('#fd-order').innerHTML = o.map(([v, t]) => `<option value="${v}">${t}</option>`).join(''); $('#fd-order').value = FD.sort[kind] ?? o[0][0]; }
  document.querySelector('.fd-main').classList.toggle('wide', list); $('#fd-chips').classList.toggle('hidden', list); $('#fd-grid').classList.toggle('shows', kind === 'anime'); $('#fd-grid').classList.toggle('names', kind === 'animator');
  $('#fd-chips').innerHTML = d.chips.map(c => Array.isArray(c) ? `<button type="button" data-c="${esc(c[0])}">${esc(c[1])}</button>` : `<button type="button" data-c="${esc(c)}">${esc(fdNice(c))}</button>`).join(''); fdChipsPaint(); $('#fd-size').classList.toggle('hidden', FD.src !== 'pics'); $('#fd-grid').classList.toggle('tall', FD.src === 'pics'); $('#fd-grid').classList.toggle('sprites', FD.src === 'sprites'); $('#fd-grid').classList.toggle('music', FD.src === 'music'); if (!FD.cur) fdView(null); }
for (let y = new Date().getFullYear() + 1; y >= 1960; y--) $('#fd-year').add(new Option(y, y)); $('#fd-year').prepend(new Option('Any year', '')); $('#fd-year').value = '';
$('#fd-by').onclick = e => { const b = e.target.closest('button'); if (!b || b.dataset.b === FD.by) return; FD.by = b.dataset.b; FD.items = []; $('#fd-q').value = ''; fdPaintSrc(); fdSearch(true); };
$('#fd-year').onchange = () => fdSearch(true);
async function fdSearch(fresh) {
  const q = $('#fd-q').value.trim(), id = ++FD.seq; if (fresh) { FD.items = []; FD.page = 0; $('#fd-grid').textContent = ''; $('#fd-scroll').scrollTop = 0; fdView(null); } fdSugHide(); fdHoverStop();
  const kind = fdKind(), list = kind === 'anime' || kind === 'animator'; fdChipsPaint(); if (!q && FD.src !== 'sakuga' && FD.src !== 'sprites' && FD.src !== 'music') { FD.more = false; $('#fd-note').textContent = (FD.src === 'pics' ? 'Type a character or an anime.' : 'Type what you’re looking for.'); return; }
  FD.busy = id; FD.asked = q; $('#fd-note').textContent = 'Searching'; let j, r;
  try { r = await fetch(list ? `/api/find/browse?by=${kind}&q=${encodeURIComponent(q)}&page=${FD.page + 1}&order=${$('#fd-order').value}&year=${kind === 'anime' ? $('#fd-year').value : ''}` : `/api/find?src=${FD.src}&q=${encodeURIComponent(q)}&page=${FD.page + 1}&order=${$('#fd-order').value}${FD.src === 'pics' ? `&shape=${$('#fd-shape').value}&big=${$('#fd-big').checked ? 1 : 0}` : ''}`); j = await r.json(); } catch (e) { r = null; }
  if (id !== FD.seq) return; FD.busy = 0;
  if (!r || !r.ok) { FD.more = false; const m = (j && j.error) || 'No connection to the site. Check your internet, then try again.';
    if (m === 'ENGINE') { $('#fd-note').innerHTML = `<p>${esc('YouTube needs the download engine. Kiru fetches it once (about 120 MB).')}</p><button class="btn primary" id="fd-engine">${esc('Get the engine')}</button>`; return; }
    $('#fd-note').textContent = m; return; }
  if (list) { FD.page++; FD.items.push(...j.items); FD.more = j.items.length >= (kind === 'anime' ? 60 : 120); fdList(j.items, kind); $('#fd-note').textContent = FD.items.length ? '' : 'Nothing by that name here.'; fdFill(j.items.length); return; }
  if (fresh && j.asked && j.asked !== q && $('#fd-q').value.trim() === q) { $('#fd-q').value = FD.asked = j.asked; fdChipsPaint(); }
  FD.page++; const seen = new Set(FD.items.map(x => x.id)), add = j.items.filter(x => !seen.has(x.id)); FD.more = !!j.more; const at = FD.items.length; FD.items.push(...add); fdCards(add, at);
  $('#fd-note').textContent = FD.items.length ? (FD.more ? '' : 'That’s everything.') : 'Nothing found. Try fewer words, or pick one of the suggestions while you type.';
  if (!FD.cur) fdView(null); FD.empty = add.length ? 0 : (FD.empty || 0) + 1; fdFill(FD.empty < 6);
}
const fdFill = n => { const s = $('#fd-scroll'); if (FD.more && n && s.scrollHeight <= s.clientHeight + 40) fdSearch(false); };
function fdList(L, kind) {
  const f = document.createDocumentFragment();
  for (const x of L) { const b = document.createElement('button'); b.type = 'button'; b.className = 'fd-of'; b.dataset.tag = x.tag; b.title = x.also && x.also !== x.name ? x.also : '';
    b.innerHTML = (kind === 'anime' ? `<span class="fd-cover">${x.cover ? `<img loading="lazy" alt="" referrerpolicy="no-referrer" src="${esc(x.cover)}">` : `<i class="nm">${esc(x.name)}</i>`}</span>` : '') + `<b class="nm">${esc(x.name)}</b><span>${[x.year, `${x.n} ${x.n === 1 ? 'clip' : 'clips'}`].filter(Boolean).join(' · ')}</span>`; f.append(b); }
  $('#fd-grid').append(f);
}
function fdOpenTag(t) { FD.by = 'clips'; FD.items = []; $('#fd-q').value = t; fdPaintSrc(); fdSearch(true); }
const fdUp = t => fdNice(t).replace(/(^|[\s(])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
const fdName = x => FD.src === 'youtube' || FD.src === 'sprites' || FD.src === 'music' ? x.title : FD.src === 'pics' ? fdUp((x.who || '').split(' ').filter(Boolean).slice(0, 2).map(t => t.replace(/_\(.*\)$/, '')).join(', ') || FD.asked.split(',')[0]).trim() : [x.show, x.title].filter(Boolean).join(' ') || fdNice(x.tags.split(' ').slice(0, 3).join(', '));
const fdMeta = x => FD.src === 'youtube' ? x.by : FD.src === 'pics' ? `${x.w}×${x.h}` : FD.src === 'sprites' || FD.src === 'music' ? 'free to use' : fdNice(x.tags.split(' ').slice(0, 4).join(', '));
function fdCards(L, at) {
  const g = $('#fd-grid'), f = document.createDocumentFragment();
  L.forEach((x, n) => { const d = document.createElement('div'); d.className = 'fd-card'; d.tabIndex = 0; d.dataset.i = at + n; d.setAttribute('role', 'button');
    if (FD.src === 'music') { d.innerHTML = `<span class="fd-note8">${tplIc('music-notes')}</span><div class="fd-n nm"><b>${esc(x.title)}</b></div>`; f.append(d); return; }
    d.innerHTML = `<div class="fd-shot"><img loading="lazy" alt="" src="${esc(fdImg(x.thumb))}" data-d="${esc(x.thumb)}"><span class="fd-tag">${FD.src === 'youtube' ? fdDur(x.dur) : FD.src === 'pics' ? (x.clear ? 'clear background' : x.ext.toUpperCase()) : `${x.h}p`}</span></div>${FD.src === 'youtube' || FD.src === 'sprites' ? '' : '<button type="button" class="fd-add" title="Add it to the bin">+</button>'}<div class="fd-n nm"><b>${esc(fdName(x))}</b><span>${esc(fdMeta(x))}</span></div>`; f.append(d); });
  g.append(f);
}
let fdHov = null, fdHovT = 0;
function fdHoverStop() { clearTimeout(fdHovT); if (fdHov) { fdHov.pause(); fdHov.removeAttribute('src'); fdHov.load(); fdHov.remove(); fdHov = null; } }
$('#fd-grid').addEventListener('pointerover', e => { const c = e.target.closest('.fd-card'); if (!c || FD.src !== 'sakuga' || c.contains(e.relatedTarget)) return; fdHoverStop(); const x = FD.items[+c.dataset.i]; if (!x || x.ext === 'gif') return;
  fdHovT = setTimeout(() => { const v = document.createElement('video'); v.muted = true; v.loop = true; v.playsInline = true; v.style.opacity = 0; v.onplaying = () => { v.style.opacity = 1; }; v.onerror = () => { if (fdHov === v && !v._p) { v._p = true; v.src = fdVia(x.url); v.play().catch(() => {}); } }; v.src = x.url; c.querySelector('.fd-shot').insertBefore(v, c.querySelector('.fd-tag')); v.play().catch(() => {}); fdHov = v; }, 220); });
$('#fd-grid').addEventListener('pointerout', e => { const c = e.target.closest('.fd-card'); if (c && !c.contains(e.relatedTarget)) fdHoverStop(); });
function fdView(x) {
  const v = $('#fd-view'); FD.cur = x; if (!x) { fdNarrow(v); return; } if (FD.src === 'sprites') { fdArt(x); return; } if (FD.src === 'music') { fdSongs(x); return; }
  const yt = FD.src === 'youtube', pic = FD.src === 'pics' || x.ext === 'gif', cut = FD.to === 'bs' && S.phase === 'clips' && selSec(), on = new Set(fdWords().map(fdKey));
  const tags = (name, L) => L.length ? `<div class="fd-tags">${name ? `<b>${name}</b>` : ''}${L.map(t => `<button type="button" data-t="${esc(t)}" class="${on.has(t) ? 'on' : ''}">${esc(fdNice(t))}</button>`).join('')}</div>` : '', list = t => (t || '').split(' ').filter(Boolean);
  v.innerHTML = `<div class="fd-big${FD.src === 'pics' ? ' tall' : ''}">${yt ? `<iframe src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(x.id)}?autoplay=1&rel=0" allow="autoplay; encrypted-media; fullscreen" referrerpolicy="strict-origin-when-cross-origin"></iframe>` : pic ? `<img alt="" src="${esc(x.ext === 'gif' && FD.src !== 'pics' ? x.url : fdImg(x.big || x.url))}" data-d="${esc(x.big || x.url)}">` : `<video src="${esc(x.url)}" poster="${esc(fdImg(x.thumb))}" controls autoplay loop playsinline></video>`}</div>
    <h3 class="nm">${esc(fdName(x))}</h3><p class="sub nm">${esc(yt ? `${x.by} · ${fdDur(x.dur)}` : [FD.src === 'pics' ? '' : x.by, `${x.w}×${x.h}`, x.size ? dlSize(x.size) : ''].filter(Boolean).join(' · '))}</p>
    ${yt ? `<div class="fd-from"><span>Only from</span><input type="text" id="fd-a" placeholder="0:00"><span>to</span><input type="text" id="fd-b" placeholder="${fdDur(x.dur)}"></div>` : ''}
    <div class="fd-act"><button class="btn primary" data-f="add">${FD_TO[FD.to]}</button>${cut && !yt ? '<button class="btn" data-f="cut">Put it on the selected cut</button>' : ''}</div><p class="sub" id="fd-st"></p>
    ${yt ? '' : FD.src === 'pics' ? tags('Character', list(x.who)) + tags('From', list(x.from)) + tags('Artist', list(x.by)) + tags('Tags', list(x.tags).slice(0, 34)) : tags('', [x.showtag, ...list(x.tags)].filter(Boolean).slice(0, 22))}`;
  const vid = v.querySelector('video'); if (vid) { vid.volume = 0.6; vid.onerror = () => { if (!vid._p) { vid._p = true; vid.src = fdVia(x.url); vid.play().catch(() => {}); return; } if ($('#fd-st')) $('#fd-st').textContent = 'The preview doesn’t load, but you can still add the clip.'; }; } fdGotPaint(x);
}
function fdNarrow(v) {
  const how = { music: 'Click a song to hear it. All of it is free, also for videos you earn money with.', pics: 'Click a picture to see it large.', youtube: 'Click a video to watch it, and choose the part you want.', sprites: 'Click one to see its pictures. All of it is free, also for videos you earn money with.', sakuga: 'Rest the pointer on a clip to play it. Click it to watch it large, with sound.' }[FD.src];
  const n = {}, on = new Set(fdWords().map(fdKey)), who = new Set(); if (FD.src === 'pics' || FD.src === 'sakuga') for (const x of FD.items) { for (const t of (x.who || '').split(' ')) if (t) { who.add(t); n[t] = (n[t] || 0) + 1; } for (const t of x.tags.split(' ')) if (t) n[t] = (n[t] || 0) + 1; }
  const L = Object.entries(n).filter(([t, k]) => !on.has(t) && k > 1 && k < FD.items.length && !/^(highres|absurdres|commentary.*|.*_request|translated|bad_id|bad_.*_id|translation_request)$/.test(t)).sort((a, b) => b[1] - a[1]).slice(0, 36);
  v.innerHTML = L.length > 3 ? `<h3>Narrow it down</h3><p class="sub">Click a tag to add it to the search. The minus leaves it out.</p><div class="fd-nar">${L.map(([t, k]) => `<div><button type="button" data-t="${esc(t)}"><span class="nm${who.has(t) ? ' who' : ''}">${esc(fdNice(t))}</span><i>${k}</i></button><button type="button" data-t="-${esc(t)}" title="Leave it out">&minus;</button></div>`).join('')}</div>` : `<div class="fd-hint">${how}</div>`;
}
async function fdSongs(x) {
  const v = $('#fd-view'); v.innerHTML = `<h3 class="nm">${esc(x.title)}</h3><p class="sub" id="fd-by">free to use</p><p class="sub" id="fd-st">Looking inside</p><div class="fd-songs" id="fd-files"></div>`;
  let j; try { const r = await fetch('/api/find/art?id=' + encodeURIComponent(x.id)); j = await r.json(); if (!r.ok) throw new Error(j.error); } catch (e) { if (FD.cur === x) $('#fd-st').textContent = e.message; return; } if (FD.cur !== x) return;
  if (j.by) $('#fd-by').innerHTML = `<span>free to use</span> · <span class="nm">${esc(j.by)}</span>`; const L = j.sounds || []; $('#fd-st').textContent = L.length ? '' : 'There is no song to use in here.';
  $('#fd-files').innerHTML = L.map(f => `<div><b class="nm" title="${esc(f.name)}">${esc(f.name.replace(/\.[^.]+$/, '').replace(/_/g, ' '))}</b><audio controls preload="none" src="${esc(f.url)}"></audio><button type="button" class="btn primary" data-song="${esc(f.url)}" data-n="${esc(f.name)}"><span>Use this song</span></button></div>`).join('');
  const a = v.querySelector('audio'); if (a) { a.volume = .6; a.play().catch(() => {}); }
}
$('#fd-view').addEventListener('play', e => { if (e.target.tagName === 'AUDIO') $('#fd-view').querySelectorAll('audio').forEach(a => { if (a !== e.target) a.pause(); }); }, true);
$('#fd-view').addEventListener('click', async e => { const b = e.target.closest('[data-song]'); if (!b || b.disabled) return; const st = $('#fd-st'); $('#fd-view').querySelectorAll('audio').forEach(a => a.pause());
  try { b.disabled = true; const g = await fdFetch(b.dataset.song, b.dataset.n.replace(/\.[^.]+$/, ''), k => { st.textContent = `Downloading ${Math.round(k * 100)}%`; }); finderClose(); await tplSong({ name: g.name, localPath: g.path, type: '', size: 0 }, true); } catch (err) { st.textContent = err.message; } finally { b.disabled = false; } });
async function fdArt(x) {
  const v = $('#fd-view'); v.innerHTML = `<div class="fd-big art"><img alt="" src="${esc(fdImg(x.thumb))}" data-d="${esc(x.thumb)}"></div><h3 class="nm">${esc(x.title)}</h3><p class="sub" id="fd-by">free to use</p><p class="sub" id="fd-st">Looking inside</p><div class="fd-files" id="fd-files"></div>`;
  let j; try { const r = await fetch('/api/find/art?id=' + encodeURIComponent(x.id)); j = await r.json(); if (!r.ok) throw new Error(j.error); } catch (e) { if (FD.cur === x) $('#fd-st').textContent = e.message; return; } if (FD.cur !== x) return;
  if (j.by) $('#fd-by').innerHTML = `<span>free to use</span> · <span class="nm">${esc(j.by)}</span>`;
  const pics = j.files.filter(f => f.ext !== 'zip'), zips = j.files.filter(f => f.ext === 'zip'); $('#fd-st').textContent = j.files.length ? '' : 'There are no pictures to use in here.';
  $('#fd-files').innerHTML = zips.map(f => `<button type="button" class="btn" data-zip="${esc(f.url)}" data-n="${esc(f.name)}"><span>Open the pack</span> <span class="nm">${dlSize(f.size)}</span></button>`).join('') + `<div class="fd-sheet">${pics.map(f => `<button type="button" data-pic="${esc(f.url)}" data-n="${esc(f.name)}" title="${esc(f.name)}"><img loading="lazy" alt="" src="${esc(fdImg(f.url))}"></button>`).join('')}</div>`;
}
async function fdFetch(url, name, tick) {
  let j = await dlPost('/api/find/get', { url, name }); const id = j.id; while (!j.done) { if (tick) tick(j.p); await new Promise(r => setTimeout(r, 250)); j = await (await fetch('/api/find/get/' + id)).json(); } if (j.error) throw new Error(j.error); return { ...j, id };
}
$('#fd-view').addEventListener('click', async e => {
  const z = e.target.closest('[data-zip]'), p = e.target.closest('[data-pic]'), o = e.target.closest('[data-own]'), b = z || p || o; if (!b || b.disabled) return; const st = $('#fd-st'), x = FD.cur, say = t => { if (FD.cur === x && st) st.textContent = t; };
  try { b.disabled = true; const name = b.dataset.n.replace(/\.[^.]+$/, '');
    if (z) { const g = await fdFetch(z.dataset.zip, name, k => say(`Downloading ${Math.round(k * 100)}%`)), u = await dlPost('/api/find/unpack', { id: g.id }); if (FD.cur !== x) return; say(u.files.length ? 'Click a picture to add it.' : 'There are no pictures to use in here.'); z.remove();
      $('#fd-files').querySelector('.fd-sheet').insertAdjacentHTML('beforeend', u.files.map(f => `<button type="button" data-own="${f.id}" data-n="${esc(f.name.split('/').pop())}" title="${esc(f.name)}"><img loading="lazy" alt="" src="/api/find/file/${f.id}"></button>`).join('')); return; }
    const g = p ? await fdFetch(p.dataset.pic, name) : { ...(await (await fetch('/api/find/get/' + o.dataset.own)).json()), id: o.dataset.own };
    await fdDeliver(g.path, g.name, null, g.id); b.classList.add('got'); say(FD_DONE[FD.to]);
  } catch (err) { say(err.message); } finally { b.disabled = false; }
});
document.querySelector('#finder').addEventListener('error', e => { const i = e.target; if (i.tagName === 'IMG' && i.dataset.d && !i._d) { i._d = true; i.src = i.dataset.d; } }, true);
function fdGotPaint(x) { const g = FD.got[FD.to + x.url], c = $('#fd-grid').querySelector(`[data-i="${FD.items.indexOf(x)}"] .fd-add`);
  if (c) { c.classList.toggle('busy', !!g && !g.done); c.classList.toggle('got', !!g && g.done && !g.error); c.textContent = !g || g.error ? '+' : g.done ? '✓' : Math.round(g.p * 100) + '%'; }
  if (FD.cur === x && $('#fd-st')) $('#fd-st').textContent = !g ? '' : g.error ? g.error : g.done ? FD_DONE[FD.to] : `${'Downloading'} ${Math.round(g.p * 100)}%`; }
async function fdDeliver(path, name, onCut, id) {
  const f = { name, localPath: path, type: '', size: 0 };
  if (FD.to === 'tl') { const want = TPL.want; if (want) { TPL.want = null; tlImport([f], m => want(m.lid)); finderClose(); } else tlImport([f]); return; }
  if (FD.to === 'bs') { if (onCut) handleFiles([f], onCut); else { addToBin(f); refreshClipUI(); } return; }
  const inp = $({ im: '#im-file', pup: '#pup-file', ani: '#ani-file' }[FD.to]), blob = await (await fetch('/api/find/file/' + id)).blob(), d = new DataTransfer();
  if (!blob.size) throw new Error('That file can\'t be used here.'); d.items.add(new File([blob], name, { type: blob.type })); if (FD.to === 'ani') ANI.swapTo = null; inp.files = d.files; inp.dispatchEvent(new Event('change'));
}
async function fdGet(x, onCut) {
  const has = FD.got[FD.to + x.url]; if (has && !has.done) return; if (has && !has.error && !onCut) { toast(FD_DONE[FD.to], 'ok'); return; }
  const to = FD.to, g = FD.got[FD.to + x.url] = { p: 0, done: false }; fdGotPaint(x);
  try { const j = await fdFetch(x.url, `${fdName(x)} ${x.id}`, k => { g.p = k; fdGotPaint(x); }), keep = FD.to; FD.to = to; const sent = fdDeliver(j.path, j.name, onCut, j.id); FD.to = keep; await sent; g.p = 1; g.done = true;
  } catch (e) { g.done = true; g.error = e.message; } fdGotPaint(x); if (g.error && $('#finder').classList.contains('hidden')) toast(esc(g.error), 'bad');
}
async function fdGetTube(x) {
  const a = dlTime($('#fd-a').value), b = dlTime($('#fd-b').value), st = $('#fd-st'), to = FD.to; if (Number.isNaN(a) || Number.isNaN(b) || (b != null && b <= (a || 0))) { st.textContent = 'Write the part like 1:20 to 1:45.'; return; }
  try { const { ids } = await dlPost('/api/dl/add', { links: x.url, opts: { what: 'video', quality: '1080', codec: 'any', box: 'mp4', part: a == null && b == null ? null : [a || 0, b == null ? x.dur : b] } }); dlPoll();
    for (;;) { await new Promise(r => setTimeout(r, 500)); const j = DL.jobs[ids[0]]; if (!j) { if (DL.order.length && !DL.order.includes(ids[0])) return; continue; } if (FD.cur === x && $('#fd-st')) $('#fd-st').textContent = dlLine(j);
      if (!dlLive(j)) { const t = j.tiles[0]; if (j.phase === 'done' && t && t.file) { const keep = FD.to; FD.to = to; fdDeliver(t.file, t.file.split(/[\\/]/).pop()); FD.to = keep; if (FD.cur === x && $('#fd-st')) $('#fd-st').textContent = FD_DONE[to]; } return; } }
  } catch (e) { st.textContent = e.message; }
}
$('#fd-grid').addEventListener('click', e => { const o = e.target.closest('.fd-of'); if (o) { fdOpenTag(o.dataset.tag); return; } const c = e.target.closest('.fd-card'), x = c && FD.items[+c.dataset.i]; if (!x) return; if (e.target.closest('.fd-add')) { fdGet(x); return; }
  $('#fd-grid').querySelectorAll('.on').forEach(y => y.classList.remove('on')); c.classList.add('on'); fdHoverStop(); fdView(x); });
$('#fd-grid').addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { const c = e.target.closest('.fd-card'); if (c && e.target === c) { e.preventDefault(); c.click(); } } });
$('#fd-view').addEventListener('click', e => { const f = e.target.closest('[data-f]'), t = e.target.closest('[data-t]'); if (t) { fdToggleTag(t.dataset.t); return; } if (!f || !FD.cur) return;
  if (FD.src === 'youtube') fdGetTube(FD.cur); else fdGet(FD.cur, f.dataset.f === 'cut' ? selSec() : null); });
$('#fd-scroll').addEventListener('scroll', () => { const s = $('#fd-scroll'); if (FD.more && !FD.busy && s.scrollTop + s.clientHeight > s.scrollHeight - 500) fdSearch(false); });
$('#fd-src').onclick = e => { const b = e.target.closest('button'); if (!b || b.dataset.s === FD.src) return; FD.src = b.dataset.s; FD.items = []; FD.cur = null; $('#fd-q').value = ''; fdPaintSrc(); fdSearch(true); };
$('#fd-chips').onclick = e => { const b = e.target.closest('button'); if (!b) return; if (FD.src === 'youtube') { const q = $('#fd-q'); q.value = `${q.value} ${b.dataset.c}`.trim(); fdSearch(true); } else fdToggleTag(b.dataset.c); };
$('#fd-shape').onchange = $('#fd-big').onchange = () => fdSearch(true);
$('#fd-form').onsubmit = e => { e.preventDefault(); fdSearch(true); }; $('#fd-order').onchange = () => { FD.sort[fdKind()] = $('#fd-order').value; fdSearch(true); }; $('#fd-close').onclick = finderClose;
$('#fd-note').addEventListener('click', async e => { if (e.target.id !== 'fd-engine') return; await dlInstall(); for (;;) { $('#fd-note').textContent = `${'Getting the engine'} ${Math.round(((DL.info.install || {}).p || 0) * 100)}%`; await new Promise(r => setTimeout(r, 500)); const i = DL.info.install; if (i && i.done) { if (i.error) $('#fd-note').textContent = i.error; else fdSearch(true); return; } } });
$('#finder').addEventListener('pointerdown', e => { if (e.target.id === 'finder') finderClose(); });
$('#finder').addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape') { if (!$('#fd-sug').classList.contains('hidden')) fdSugHide(); else finderClose(); } });
window.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#finder').classList.contains('hidden')) { e.preventDefault(); e.stopImmediatePropagation(); finderClose(); } });
$('#bs-find').onclick = () => finderOpen('bs'); $('#tl-find').onclick = () => finderOpen('tl'); $('#im-find').onclick = $('#im-empty-find').onclick = () => finderOpen('im'); $('#pup-find').onclick = () => finderOpen('pup'); $('#ani-find').onclick = () => finderOpen('ani');
let fdSugT = 0; const fdSugHide = () => { $('#fd-sug').classList.add('hidden'); FD.sugI = -1; clearTimeout(fdSugT); };
$('#fd-q').addEventListener('input', () => { clearTimeout(fdSugT); if (FD.src === 'youtube' || FD.src === 'sprites' || FD.src === 'music') return; if (FD.src === 'sakuga' && FD.by !== 'clips') { fdSugT = setTimeout(() => fdSearch(true), 350); return; } const w = $('#fd-q').value.split(',').pop().trim(); if (w.length < 2) { fdSugHide(); return; }
  fdSugT = setTimeout(async () => { const src = FD.src, j = await fetch(`/api/find/tags?src=${src}&q=${encodeURIComponent(w)}`).then(r => r.json()).catch(() => ({ tags: [] })); if (src !== FD.src || $('#fd-q').value.split(',').pop().trim() !== w || document.activeElement !== $('#fd-q') || FD.busy) return;
    const b = $('#fd-sug'); FD.sugI = -1; b.innerHTML = j.tags.map(t => `<button type="button" data-n="${esc(t.name)}"><span>${esc(fdNice(t.name))}</span><i>${t.n.toLocaleString()}</i></button>`).join(''); b.classList.toggle('hidden', !j.tags.length); }, 260); });
const fdPick = n => { const q = $('#fd-q'), L = q.value.split(',').map(s => s.trim()); L[L.length - 1] = n; q.value = L.join(', '); fdSearch(true); q.focus(); };
$('#fd-sug').addEventListener('pointerdown', e => { const b = e.target.closest('button'); if (b) { e.preventDefault(); fdPick(b.dataset.n); } });
$('#fd-q').addEventListener('keydown', e => { const L = [...$('#fd-sug').querySelectorAll('button')]; if ($('#fd-sug').classList.contains('hidden') || !L.length) return;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); FD.sugI = (FD.sugI + (e.key === 'ArrowDown' ? 1 : -1) + L.length) % L.length; L.forEach((b, i) => b.classList.toggle('on', i === FD.sugI)); } else if (e.key === 'Enter' && FD.sugI >= 0) { e.preventDefault(); fdPick(L[FD.sugI].dataset.n); } });
$('#fd-q').addEventListener('blur', () => setTimeout(fdSugHide, 120));
