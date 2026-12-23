/* ============================================================ projects: autosave, save, open
   A project is the edit itself (cuts, clips per cut, transitions, text, look...) as JSON. Media is never stored:
   after a restart the song is asked for again and clips snap back by file name. */
const KSFX = KNEST ? '.nest' : KTAB ? '.' + KTAB : '', PROJ_KEY = 'kiru.autosave' + KSFX;
const PROJ_FIELDS = ['macros', 'msel', 'a', 'b', 'cut', 'mbase', 'trans', 'topt', 'macroTrans', 'transDefault', 'tflash', 'macroFlash', 'tlen', 'mgEase', 'tcol', 'twin', 'wins', 'feel', 'pulse', 'vis', 'audio', 'markers', 'exp',
  'intro', 'orient', 'smoothSlow', 'slowMode', 'vel', 'vholds', 'polish', 'blur', 'lastFill', 'govs', 'selPane', 'scaffold', 'vo'];
const PROJ = { last: '', tm: 0, busy: false, pending: null };
const plainObj = x => { const p = Object.getPrototypeOf(x); return p === null || p === Object.prototype || Object.getPrototypeOf(p) === null; };       // (also an object that was made in another tab's page)
const plain = v => { if (v === undefined) return undefined; const j = JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) && !plainObj(x)) ? undefined : x); return j === undefined ? undefined : JSON.parse(j); };
function projSnapshot() {
  if (!S.song || !S.an || !S.macros.length) return null;
  const P = { app: 'kiru', v: 1, song: plain(S.song), an: plain(S.an), seq: { macroSeq, binSeq }, phase: S.phase,
    bin: S.bin.filter(e => e.status !== 'error' && (e.id || e.status === 'missing')).map(e => ({ lid: e.lid, id: e.id, name: e.name, size: e.size || 0, kind: e.kind || 'video', dur: e.dur, w: e.w, h: e.h, color: e.color, audio: !!e.audio, fps: e.fps || 30, path: e.path || '', marks: cutMarks(e).length ? cutMarks(e) : undefined })) };
  for (const k of PROJ_FIELDS) P[k] = plain(S[k]);
  P.intro.loading = false; P.intro.err = '';
  return P;
}
function autosaveNow() {
  if (KNEST || PROJ.busy) return; const P = projSnapshot(); if (!P) return;
  const js = JSON.stringify(P); if (js === PROJ.last) return;
  PROJ.last = js;
  try { localStorage.setItem(PROJ_KEY, JSON.stringify({ saved: Date.now(), P })); $('#pj-note').textContent = 'Autosaved ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + ' in this browser.'; }
  catch (e) { try { const Q = { ...P, song: { ...P.song, peaks: [] } }; localStorage.setItem(PROJ_KEY, JSON.stringify({ saved: Date.now(), P: Q })); } catch (_) {} }
}
setInterval(() => { if (!S.playing) autosaveNow(); }, 4000);
window.addEventListener('beforeunload', () => autosaveNow());
/* A .kiru file is the whole session: the Beat Sync edit, the Timeline and the Image Editor document, with the name, size and
   (when Kiru knows it) the place of every media file. Media itself is never stored in it. */
function tlProjSnap() {
  if (!TL.clips.length && !TL.media.length) return null;
  return { snap: tlSnap(), orient: TL.orient, seq: TL.seq, markIn: TL.markIn == null ? null : TL.markIn, markOut: TL.markOut == null ? null : TL.markOut,
    media: TL.media.filter(m => m.status === 'ready' || m.status === 'missing').map(m => ({ lid: m.lid, id: m.id, name: m.name, size: m.size || 0, path: m.path || '', marks: m.id && cutMarks(m).length ? cutMarks(m) : undefined, sfx: m.sfx || undefined, vo: m.vo || undefined, fz: m.fz || undefined, freeze: m.freeze || undefined, kind: m.kind, url: m.url, dur: m.dur, w: m.w, h: m.h,
      audio: !!m.audio, thumb: m.thumb, image: m.image, peaks: m.kind === 'audio' ? m.peaks : undefined, peakRate: m.peakRate })) };
}
function imProjSnap() {
  if (!IM.doc) return null; imEndText();
  return { doc: { ...IM.doc }, act: IM.act, seq: IM.seq, layers: IM.layers.map(L => { const o = {};
    for (const [k, v] of Object.entries(L)) {
      if (v instanceof HTMLCanvasElement) { if (k === 'cv' && L.type !== 'image') continue; o[k] = { $cv: v.toDataURL('image/png') }; }
      else if (v instanceof HTMLImageElement || typeof v === 'function' || v === undefined) continue;
      else { try { o[k] = JSON.parse(JSON.stringify(v)); } catch (e) {} }
    } return o; }) };
}
async function imProjLoad(I) {
  const load = u => new Promise(res => { const im = new Image(); im.onload = () => { const c = imCanvas(im.naturalWidth, im.naturalHeight); c.getContext('2d').drawImage(im, 0, 0); res(c); }; im.onerror = () => res(imCanvas(1, 1)); im.src = u; });
  const layers = [];
  for (const o of I.layers || []) { const L = {}; for (const [k, v] of Object.entries(o)) L[k] = v && v.$cv ? await load(v.$cv) : v; if (!L.cv) L.cv = imCanvas(1, 1); layers.push(L); }
  imEndText(); IM.doc = { w: I.doc.w, h: I.doc.h }; IM.layers = layers; IM.act = I.act; IM.sel = null; IM.prev = null; IM.ai = null; IM.tpl = null; IM.undo = []; IM.redo = [];
  IM.seq = Math.max(IM.seq, I.seq || 0, ...layers.map(L => +String(L.id).slice(1) || 0));
  IM.comp = imCanvas(IM.doc.w, IM.doc.h);
  for (const L of layers) if (L.type !== 'image') { try { imRefresh(L); } catch (e) {} }
  imChanged(true); imPaintUndo(); if (imActive()) imFit();
}
async function tlProjLoad(T) {
  let chk = {}; try { chk = await fetch('/api/project/check', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ clips: T.media.filter(m => m.kind !== 'audio').map(m => m.id).filter(Boolean), audios: T.media.filter(m => m.kind === 'audio').map(m => m.id).filter(Boolean) }) }).then(r => r.json()); } catch (e) {}
  const alive = m => m.id && (m.kind === 'audio' ? chk.audios && chk.audios[m.id] : chk.clips && chk.clips[m.id] && chk.clips[m.id].status === 'ready');
  if (TL.playing) tlPause();
  TL.media = []; TL.mediaById = {}; TL.sfx = {};
  for (const m0 of T.media || []) {
    const m = Object.assign({}, m0, { status: alive(m0) ? 'ready' : 'missing' });
    if (m.status === 'ready') { if (m.kind === 'photo') { m.img = new Image(); m.img.src = m.image || m.url; }
      if (m.thumb) { m.thumbImg = new Image(); m.thumbImg.src = m.thumb; m.thumbImg.onload = () => { TL.dirtyTL = true; }; } if (m.sfx) TL.sfx[m.sfx] = m.lid; }
    else { m.id = null; m.url = ''; m.thumb = null; m.image = null; }
    TL.media.push(m); TL.mediaById[m.lid] = m;
  }
  TL.seq = Math.max(TL.seq, T.seq || 0, ...TL.media.map(m => +String(m.lid).slice(1) || 0)); TL.orient = ASPECTS[T.orient] ? T.orient : 'landscape'; TL.markIn = T.markIn; TL.markOut = T.markOut;
  tlRestore(T.snap); TL.undo = []; TL.redo = []; tlPaintUndo(); TL.t = 0; TLW.cur = null;
  for (const m of TL.media.filter(x => x.status === 'missing' && x.sfx)) {            // built-in sounds are simply made again
    try { const j = await fetch('/api/sfx/' + m.sfx, { method: 'POST' }).then(r => r.json()); if (j.id) { Object.assign(m, { id: j.id, url: j.url, dur: j.duration, peaks: j.peaks, peakRate: j.peakRate, status: 'ready' }); TL.sfx[m.sfx] = m.lid; } } catch (e) {}
  }
  tlFreezeRemakeAll(); tlChanged();
}
/* ---- the whole session as one object (= a .kiru file); unsaved changes; the auto-save file; recent projects ---- */
function projFile() {
  const P = projSnapshot(), T = tlProjSnap(), I = imProjSnap(), U = pupProjSnap(), A = aniProjSnap(); if (!P && !T && !I && !U && !A) return null;
  if (P) P.song = { ...P.song };
  return { app: 'kiru', v: 2, saved: new Date().toISOString(), mode: gMode(), beat: P, timeline: T, image: I, puppet: U, animation: A };
}
const projInfo = F => [F.beat && 'Beat Sync', F.timeline && 'Timeline', F.image && 'Image', F.puppet && 'Puppet', F.animation && 'Animation'].filter(Boolean).join(' + ');
function projSig() {            // changes whenever the edit changes (not when you only move the playhead or select something)
  try { const b = S.song && S.an ? JSON.stringify([S.song.name, S.bin.map(e => e.lid + (e.id || '')), PROJ_FIELDS.filter(k => k !== 'msel' && k !== 'selPane' && k !== 'exp' && k !== 'lastFill').map(k => plain(S[k]))]) : '';
    const t = TL.clips.length || TL.media.length ? JSON.stringify([TL.clips, TL.markers, TL.tracks, TL.media.map(m => m.lid + m.name)]) : '';
    return b.length + ':' + hash32(b) + '|' + t.length + ':' + hash32(t) + '|' + (IM.doc ? (IM.rev || 0) + ':' + IM.layers.length : ''); } catch (e) { return PROJ.clean || ''; }
}
function hash32(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); }
const projDirty = () => { const s = projSig(); return s !== PROJ.clean && s !== '0:' + hash32('') + '|0:' + hash32('') + '|'; };
function projMarkClean() { PROJ.clean = projSig(); projDirtyTell(); fetch(AS_URL, { method: 'DELETE' }).catch(() => {}); PROJ.fileSig = PROJ.clean; }
function projDirtyTell() { const d = projDirty(); if (d === PROJ.told) return; PROJ.told = d;
  try { if (window.pywebview && window.pywebview.api && window.pywebview.api.set_dirty) window.pywebview.api.set_dirty(d); } catch (e) {}
  try { const b = kShell(); if (b) b.dirty(d); } catch (e) {} }
async function projAutoFile() {            // every 2 minutes, only while something is unsaved: the whole session into the auto-save file next to Kiru
  if (KNEST || PROJ.recover || !projDirty()) return; const sig = projSig(); if (sig === PROJ.fileSig) return;
  const F = projFile(); if (!F) return;
  asShow(true);
  try { const r = await fetch(AS_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(F) }); if (r.ok) PROJ.fileSig = sig; asShow(false, r.ok); } catch (e) { asShow(false, false); }
}
/* the small auto-save sign in the top bar: a turning ring while Kiru writes, then "Saved" for a moment */
let asTm = 0, asT0 = 0;
function asShow(on, ok) { const el = $('#as-ind'); if (!el) return; clearTimeout(asTm);
  if (on) { asT0 = performance.now(); el.className = 'as-ind on'; $('#as-txt').textContent = 'Saving\u2026'; return; }
  const done = () => { el.className = 'as-ind on ' + (ok === false ? 'bad' : 'done'); $('#as-txt').textContent = ok === false ? 'Not saved' : 'Saved'; asTm = setTimeout(() => { el.className = 'as-ind'; }, 1600); };
  asTm = setTimeout(done, Math.max(0, 700 - (performance.now() - asT0))); }            // (shown for at least 0.7 s, so it can be seen)
setInterval(projAutoFile, 120000); setInterval(() => { if (!S.playing && !TL.playing) projDirtyTell(); }, 5000);
window.addEventListener('beforeunload', e => {            // in a browser tab: the browser's own "leave this page?" box (the desktop window asks with a Windows dialog)
  let test = false; try { test = !!localStorage.getItem('kiru.noRestore'); } catch (er) {}
  if (KNEST || KFRAME || test || (window.pywebview && window.pywebview.api) || !projDirty()) return; e.preventDefault(); e.returnValue = 'You have unsaved changes. Are you sure you want to close?'; return e.returnValue; });
async function projRemember(name, F) { try { await fetch('/api/recent', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, data: F, info: projInfo(F) }) }); } catch (e) {} recentPaint(); }
async function recentPaint() {
  let list = []; try { list = (await fetch('/api/recent').then(r => r.json())).projects || []; } catch (e) {}
  const box = $('#recent'); PROJ.recent = list;
  const empty = !S.song && !TL.clips.length && !TL.media.length && !IM.doc;
  if (!list.length || !empty || PROJ.recentOff || !$('#restore').classList.contains('hidden') || !$('#recover').classList.contains('hidden')) { box.classList.add('hidden'); return; }
  const ago = ts => { const m = Math.max(0, Math.round((Date.now() / 1000 - ts) / 60)); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' days ago'; };
  $('#recent-list').innerHTML = list.map((p, i) => `<button class="rc-it" data-i="${i}"><b>${esc(p.name)}</b><span>${esc(p.info || 'project')} &middot; ${ago(p.ts)}</span></button>`).join('');
  box.classList.remove('hidden');
}
async function recentOpen(i) {
  const p = (PROJ.recent || [])[i]; if (!p) return; $('#recent').classList.add('hidden'); PROJ.recentOff = true;
  try { const r = await fetch('/api/recent/' + encodeURIComponent(p.file)); if (!r.ok) throw new Error((await r.json()).error); const F = await r.json(); await projectOpen(F, p.name); }
  catch (e) { toast('That project could not be opened: ' + esc(e.message || ''), 'bad'); }
}
/* A saved project stays tiny: every picture inside it (Image Editor layers, overlay pictures...) is stored once as a file of its own
   in  project_assets/  next to Kiru, and the .kiru only keeps its name. Opening a project puts the pictures back.
   (Settings > Editing > "Keep pictures inside the project file" writes them into the .kiru instead: bigger, but one file to carry.) */
const PROJ_ASSET = new Map();
async function projSlim(F) {
  const jobs = [], walk = o => { if (!o || typeof o !== 'object') return; for (const k of Object.keys(o)) { const v = o[k]; if (typeof v === 'string') { if (v.length > 1500 && v.startsWith('data:image/')) jobs.push([o, k, v]); } else walk(v); } };
  walk(F); let n = 0;
  for (const [o, k, v] of jobs) { const key = v.length + ':' + hash32(v); let id = PROJ_ASSET.get(key);
    if (!id) { try { const bl = await (await fetch(v)).blob(), r = await fetch('/api/asset', { method: 'POST', headers: { 'Content-Type': bl.type || 'image/png' }, body: bl }); if (!r.ok) continue; id = (await r.json()).id; PROJ_ASSET.set(key, id); } catch (e) { continue; } }
    o[k] = 'kiru-asset:' + id; n++; }
  return n;
}
async function projFat(F) {
  const jobs = [], walk = o => { if (!o || typeof o !== 'object') return; for (const k of Object.keys(o)) { const v = o[k]; if (typeof v === 'string') { if (v.startsWith('kiru-asset:')) jobs.push([o, k, v.slice(11)]); } else walk(v); } };
  walk(F); let miss = 0; const got = new Map();
  for (const [o, k, id] of jobs) { let url = got.get(id);
    if (!url) { try { const r = await fetch('/api/asset/' + encodeURIComponent(id)); if (!r.ok) throw new Error('gone'); const bl = await r.blob(); url = await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = rej; fr.readAsDataURL(bl); }); got.set(id, url); PROJ_ASSET.set(url.length + ':' + hash32(url), id); }
      catch (e) { miss++; url = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='; } }
    o[k] = url; }
  if (miss) toast(`<b>${miss} picture${miss === 1 ? '' : 's'}</b> of this project ${miss === 1 ? 'is' : 'are'} not on this PC (the <b>project_assets</b> folder next to Kiru holds them). Those layers are empty.`, 'bad');
}
async function projectSave() {
  const F = projFile(), P = F && F.beat, T = F && F.timeline, I = F && F.image;
  if (!F) { toast('Nothing to save yet &mdash; load a song, import a clip or open a picture first.', 'bad'); return; }
  if (!SET.embedPics) { try { await projSlim(F); } catch (e) {} }
  const base = (P && S.song.name) || (T && (TL.media[0] || {}).name) || 'project';
  const name = String(base).replace(/\.[^.]+$/, '').replace(/[\\/:*?"<>|]+/g, '_') + '.kiru';
  projRemember(name, F); projMarkClean();
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(F)], { type: 'application/octet-stream' }));
  a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  try { const b = kShell(); if (b) b.title(name); } catch (e) {}
  const parts = [P && 'the Beat Sync edit', T && 'the Timeline', I && 'the picture'].filter(Boolean).join(', ');
  toast(`<b>${esc(name)}</b> saved: ${parts}. It remembers your media files by name and place &mdash; keep them where they are.`, 'ok');
}
async function projectOpen(F, name, keepDirty) {
  if (!F || F.app !== 'kiru') { toast('That file is not a Kiru project.', 'bad'); return; }
  if (name) { try { const b = kShell(); if (b) b.title(name); } catch (e) {} }
  PROJ.recentOff = true; $('#recent').classList.add('hidden');
  if (name) projRemember(name, F);
  try { await projFat(F); } catch (e) {}
  if (!keepDirty) { const mark = () => { PROJ.clean = projSig(); PROJ.fileSig = PROJ.clean; projDirtyTell(); }; setTimeout(mark, 1500); setTimeout(mark, 4000); }      // (once everything has settled) this is the saved state
  if (F.v >= 2 || 'beat' in F || 'timeline' in F) {
    if (F.puppet) { try { await pupProjLoad(F.puppet); } catch (e) { toast('The Puppet part of this project could not be read.', 'bad'); } }
    if (F.animation) { try { ANI.loaded = true; await aniProjLoad(F.animation); aniDirty(); if (gMode() === 'ani') aniUI(); } catch (e) { toast('The Animation part of this project could not be read.', 'bad'); } }
    if (F.timeline && F.timeline.snap) { try { await tlProjLoad(F.timeline); } catch (e) { toast('The Timeline part of this project could not be read.', 'bad'); } }
    if (F.image && F.image.doc) { try { await imProjLoad(F.image); } catch (e) { toast('The picture in this project could not be read.', 'bad'); } }
    const m = F.mode === 'tl' ? 'timeline' : F.mode === 'img' ? 'image' : 'video';
    if (F.beat) { PROJ.after = () => { setAppMode(m); missAuto(); }; if (await projLoad(F.beat)) { const f = PROJ.after; PROJ.after = null; f(); } }
    else { setAppMode(m === 'video' ? (F.timeline ? 'timeline' : 'image') : m); if (F.timeline) requestAnimationFrame(() => tlFit()); missAuto(); toast('Project opened.', 'ok'); }
  } else { PROJ.after = missAuto; if (await projLoad(F)) { PROJ.after = null; missAuto(); } }
}
/* ---- missing media: found again by path, by folder or by picking the files */
const missItems = () => [...S.bin.filter(e => e.status === 'missing').map(e => ({ key: 'b:' + e.lid, name: e.name, size: e.size || 0, path: e.path || '', where: 'Beat Sync' })),
  ...TL.media.filter(m => m.status === 'missing').map(m => ({ key: 't:' + m.lid, name: m.name, size: m.size || 0, path: m.path || '', where: 'Timeline' }))];
function missFeed(key, file) {              // file: a File, or { name, size, localPath }
  const named = n => file.name === n ? file : file.localPath ? { ...file, name: n } : new File([file], n, { type: file.type });      // a stand-in file takes the missing one's name
  if (key[0] === 'b') { const e = S.binById[key.slice(2)]; if (e && e.status === 'missing') addToBin(named(e.name)); }
  else { const m = TL.mediaById[key.slice(2)]; if (m && m.status === 'missing') tlImport([named(m.name)]); }
}
async function missLocate(folder) {         // -> how many were found
  const items = missItems(); if (!items.length) return 0;
  const j = await fetch('/api/project/locate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items, folder: folder || '' }) }).then(r => r.json());
  if (j.error) throw new Error(j.error);
  let n = 0; for (const it of items) { const f = (j.found || {})[it.key]; if (f) { n++; missFeed(it.key, { name: it.name, size: f.size, localPath: f.path }); } }
  return n;
}
async function missAuto() {                 // after opening: silently take what is still at its old place, then ask for the rest
  try { await missLocate(''); } catch (e) {}
  setTimeout(() => { if (missItems().length) missOpen(); }, 500);
  for (const t of [1500, 6000]) setTimeout(() => { try { bgrStartAll(); } catch (e) {} }, t);
}
function missPaint() {
  const it = missItems();
  $('#miss-list').innerHTML = it.length ? it.map(i => `<div class="mi"><b title="${esc(i.path || i.name)}">${esc(i.name)}</b><span>${i.where}${i.size ? ' · ' + (i.size / 1048576).toFixed(1) + ' MB' : ''}</span></div>`).join('')
    : '<div class="mi ok"><b>All files are back &mdash; your project is complete.</b></div>';
  $('#miss-later').textContent = it.length ? 'Later' : 'Done';
}
function missOpen() { $('#miss-err').classList.add('hidden'); missPaint(); $('#miss').classList.remove('hidden'); }
$('#miss-later').onclick = () => $('#miss').classList.add('hidden');
$('#miss-pick').onclick = () => $('#file-miss').click();
$('#file-miss').onchange = ev => {
  const files = [...ev.target.files]; ev.target.value = ''; const items = missItems(); let n = 0;
  for (const it of items) { const f = files.find(x => x.name === it.name) || (items.length === 1 && files.length === 1 ? files[0] : null); if (f) { n++; missFeed(it.key, f); } }
  const er = $('#miss-err'); er.classList.toggle('hidden', n > 0); if (!n) er.textContent = 'None of those files has the name of a missing one. Pick the files listed above (or, with one file missing, any file to use in its place).';
  setTimeout(missPaint, 300);
};
$('#miss-scan').onclick = async () => {
  const dir = $('#miss-dir').value.trim(), er = $('#miss-err'); if (!dir) { er.textContent = 'Paste the folder first, for example D:\\Edits\\clips'; er.classList.remove('hidden'); return; }
  $('#miss-busy').classList.remove('hidden'); er.classList.add('hidden');
  try { const n = await missLocate(dir); if (!n) { er.textContent = 'No missing file was found in that folder (sub-folders were checked too).'; er.classList.remove('hidden'); } }
  catch (e) { er.textContent = e.message; er.classList.remove('hidden'); }
  $('#miss-busy').classList.add('hidden'); setTimeout(missPaint, 300);
};
setInterval(() => { if (!$('#miss').classList.contains('hidden')) missPaint(); }, 1200);
async function projLoad(P) {            // -> true when the edit is on screen
  if (!P || P.app !== 'kiru' || !P.song || !P.an || !Array.isArray(P.macros)) { toast('That file is not a Kiru project.', 'bad'); return false; }
  let chk = { song: false, clips: {} };
  try { chk = await fetch('/api/project/check', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ song: P.song.id, clips: (P.bin || []).map(e => e.id).filter(Boolean) }) }).then(r => r.json()); } catch (e) {}
  if (chk.song && (P.song.peaks || []).length) { projApply(P, P.song, chk.clips || {}); return true; }
  if (P.song.path) {                       // the song is still where it was: load it straight from there
    try { const fd = new FormData(); fd.append('local_path', P.song.path);
      const r = await fetch('/api/song', { method: 'POST', body: fd }), j = await r.json();
      if (r.ok && Math.abs(j.duration - P.song.duration) <= 1.0) { projApply(P, j, chk.clips || {}); return true; } } catch (e) {}
  }
  PROJ.pending = { P, clips: chk.clips || {} };
  $('#rl-song').textContent = P.song.name; $('#rl-err').classList.add('hidden');
  const n = (P.bin || []).length; $('#rl-clips').textContent = n ? `Then add your ${n} clip${n === 1 ? '' : 's'} again in the Clips step: files with the same names snap back onto their cuts.` : '';
  $('#restore').classList.add('hidden'); $('#relink').classList.remove('hidden');
  return false;
}
function projApply(P, song, alive) {
  PROJ.busy = true; pause(); closeWelcome();
  try {
    S.song = song; ovCache = null; audio.src = song.url;
    $('#song-name').textContent = song.name; $('#song-name').title = song.name; $('#song-chip').classList.remove('hidden');
    const j = S.an = P.an;
    const d = j.beats.length > 1 ? j.beats.slice(1).map((b, i) => b[0] - j.beats[i][0]).sort((x, y) => x - y) : [0.5]; ibi = d[d.length >> 1] || 0.5;
    S.bin = []; S.binById = {};
    for (const b of (P.bin || [])) {
      const e = { lid: b.lid, name: b.name, size: b.size || 0, kind: b.kind, dur: b.dur, w: b.w, h: b.h, color: b.color, audio: b.audio, fps: b.fps, path: b.path || '', status: 'missing', pct: 0 }; if (Array.isArray(b.marks) && b.marks.length) e.marks = b.marks;
      const live = b.id && alive[b.id]; if (live) binHydrate(e, live);
      S.bin.push(e); S.binById[e.lid] = e; if (e.status === 'processing') pollClip(e);
    }
    S.vo = [];
    for (const k of PROJ_FIELDS) if (P[k] !== undefined) S[k] = plain(P[k]);
    if (!Array.isArray(S.vo)) S.vo = []; if (S.vo.length) setTimeout(vxReopenAll, 50);
    S.audio = Object.assign({ song: 100, clips: 100, fin: 0, fout: 0.25, xf: 30, mute: false }, S.audio); setTimeout(gaMutePaint, 0); S.exp = Object.assign({ fmt: 'h264', q: 'high', scale: 1 }, S.exp);
    S.intro.loading = false; S.intro.beats = null; S.intro.key = '';
    macroSeq = Math.max(macroSeq, (P.seq || {}).macroSeq || 0, ...S.macros.map(m => +m.id || 0)); binSeq = Math.max(binSeq, (P.seq || {}).binSeq || 0, ...S.bin.map(e => +String(e.lid).slice(1) || 0));
    S.undo = []; S.pundo = []; S.sel = 0; S.selCut = null; S.govSel = 0; S.ovSel = 0; S.tap = null;
    S.t = S.a; S.view = { t0: S.a, t1: S.b }; S.viewFull = true;
    $('#song-bpm').textContent = (j.bpm ? Math.round(j.bpm) + ' BPM' : 'no beat') + ' · ' + j.beats.length + ' beats';
    $('#wave-info').classList.remove('hidden'); $('#wave-empty').classList.add('hidden'); $('#picker').classList.add('hidden');
    const keep = { cut: S.cut, trans: S.trans, tflash: S.tflash };
    setOrient(S.orient); $('#smooth-slow').checked = S.smoothSlow !== false; $('#slow-mode').value = S.slowMode || 'flow';
    setPhase('structure'); rebuild(true);
    Object.assign(S, keep); recalcClips(); pulseToUI(); scaffoldPaint(); rebuildStage(); renderStructure(); updateRenderBtn(); seek(S.a);
  } finally { PROJ.busy = false; }
  PROJ.last = '';
  const miss = S.bin.filter(e => e.status === 'missing').length;
  toast(miss ? `Edit restored. Kiru is looking for <b>${miss} clip file${miss === 1 ? '' : 's'}</b>: any it cannot find ${miss === 1 ? 'is' : 'are'} outlined in red until you point to ${miss === 1 ? 'it' : 'them'}.` : 'Edit restored.', 'ok');
}
$('#rl-pick').onclick = () => $('#file-relink').click();
$('#rl-cancel').onclick = () => { $('#relink').classList.add('hidden'); PROJ.pending = null; PROJ.after = null; };
$('#file-relink').onchange = async ev => {
  const f = ev.target.files[0]; ev.target.value = ''; if (!f || !PROJ.pending) return;
  const { P, clips } = PROJ.pending, er = $('#rl-err'); er.classList.add('hidden'); $('#rl-busy').classList.remove('hidden'); $('#rl-pick').disabled = true;
  try {
    const fd = new FormData(); fd.append('file', f);
    const r = await fetch('/api/song', { method: 'POST', body: fd }), j = await r.json();
    if (!r.ok) throw new Error(j.error || 'Upload failed');
    if (Math.abs(j.duration - P.song.duration) > 1.0) throw new Error(`That file is ${fmt(j.duration)} long, but this edit was made on a song of ${fmt(P.song.duration)} ("${P.song.name}"). Choose the same song.`);
    j.size = f.size || 0; $('#relink').classList.add('hidden'); PROJ.pending = null; projApply(P, j, clips);
    if (PROJ.after) { const fn = PROJ.after; PROJ.after = null; fn(); }
  } catch (e) { er.textContent = e.message; er.classList.remove('hidden'); }
  finally { $('#rl-busy').classList.add('hidden'); $('#rl-pick').disabled = false; }
};
$('#btn-proj').onclick = e => { e.stopPropagation(); $('#proj-pop').classList.toggle('hidden'); };
document.addEventListener('click', e => { if (!e.target.closest('#proj-box')) $('#proj-pop').classList.add('hidden'); });
$('#pj-save').onclick = () => { $('#proj-pop').classList.add('hidden'); projectSave(); };
$('#pj-open').onclick = () => { $('#proj-pop').classList.add('hidden'); $('#file-proj').click(); };
$('#pj-new').onclick = () => { $('#proj-pop').classList.add('hidden'); if (S.an && !confirm('Start a new project?\n\nThe edit on screen is cleared. Save it first (Project > Save project) if you want to keep it.')) return;
  PROJ.busy = true; try { localStorage.removeItem(PROJ_KEY); } catch (e) {} location.reload(); };
$('#file-proj').onchange = async ev => { const f = ev.target.files[0]; ev.target.value = ''; if (!f) return;
  let F = null; try { F = JSON.parse(await f.text()); } catch (e) { toast('Could not read that project file.', 'bad'); return; }
  await projectOpen(F, f.name); };
$('#g-save').onclick = () => projectSave(); $('#g-open').onclick = () => $('#file-proj').click();
window.addEventListener('keydown', e => {                 // Ctrl+S / Ctrl+O in every editor
  if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return; const k = e.key.toLowerCase();
  if (k === 's') { e.preventDefault(); e.stopImmediatePropagation(); projectSave(); }
  else if (k === 'o' && !document.querySelector('.overlay:not(.hidden)')) { e.preventDefault(); e.stopImmediatePropagation(); $('#file-proj').click(); }
}, true);
(function projOffer() {                 // on start: offer the autosaved edit
  let rec = null; try { if (localStorage.getItem('kiru.noRestore')) return; rec = JSON.parse(localStorage.getItem(PROJ_KEY) || 'null'); } catch (e) {}
  if (!rec || !rec.P || !rec.P.song) return;
  const P = rec.P, mins = Math.max(0, Math.round((Date.now() - (rec.saved || 0)) / 60000));
  const ago = mins < 1 ? 'just now' : mins < 60 ? mins + ' min ago' : mins < 1440 ? Math.round(mins / 60) + ' h ago' : Math.round(mins / 1440) + ' days ago';
  $('#rs-sub').textContent = `${P.song.name} · ${(P.bin || []).length} clip${(P.bin || []).length === 1 ? '' : 's'} · saved ${ago}`;
  $('#restore').classList.remove('hidden'); PROJ.busy = true;                 // do not overwrite the autosave until you decide
  $('#rs-yes').onclick = async () => { $('#restore').classList.add('hidden'); closeWelcome(); PROJ.busy = false; PROJ.last = JSON.stringify(P); await projLoad(P); };
  $('#rs-no').onclick = () => { $('#restore').classList.add('hidden'); PROJ.busy = false; };
})();
$('#recent-x').onclick = () => { PROJ.recentOff = true; $('#recent').classList.add('hidden'); };
$('#recent-list').onclick = e => { const b = e.target.closest('.rc-it'); if (b) recentOpen(+b.dataset.i); };
(async function projRecoverOffer() {            // on start: did Kiru crash with unsaved work? Then its auto-save file is still there
  PROJ.clean = projSig();
  let test = false; try { test = !!localStorage.getItem('kiru.noRestore') && !localStorage.getItem('kiru.testRecover'); } catch (e) {}
  let a = null; try { a = test || KNEST ? null : await fetch(AS_URL).then(r => r.json()); } catch (e) {}
  if (!a || !a.exists) { if (!test && !KNEST) recentPaint(); return; }
  PROJ.recover = true; $('#restore').classList.add('hidden'); PROJ.busy = false;
  const mins = Math.max(0, Math.round((Date.now() / 1000 - a.saved) / 60));
  $('#rcv-s').textContent = `Kiru did not close normally last time. Your work was auto-saved ${mins < 1 ? 'less than a minute' : mins < 60 ? mins + ' min' : mins < 1440 ? Math.round(mins / 60) + ' h' : Math.round(mins / 1440) + ' days'} before that.`;
  $('#recover').classList.remove('hidden');
  $('#rcv-yes').onclick = async () => { $('#recover').classList.add('hidden');
    try { const F = await fetch(AS_URL + (KTAB ? '&' : '?') + 'data=1').then(r => r.json()); await projectOpen(F, null, true); PROJ.clean = 'recovered'; projDirtyTell(); toast('Recovered. <b>Save Project</b> (Ctrl+S) to keep it.', 'ok'); }
    catch (e) { toast('The auto-save file could not be read.', 'bad'); }
    PROJ.recover = false; };
  $('#rcv-no').onclick = () => { $('#recover').classList.add('hidden'); PROJ.recover = false; fetch(AS_URL, { method: 'DELETE' }).catch(() => {}); recentPaint(); };
})();
/* ---- markers + audio + export controls ---- */
$('#mk-add').onclick = () => addMarker(); $('#mk-cut').onclick = cutAtMarkers; $('#mk-clear').onclick = () => { S.markers = []; paintMarkers(); autosaveSoon(); };
$('#mk-list').onclick = e => { const b = e.target.closest('button'); if (!b) return; const t = S.markers[+b.dataset.i]; if (e.shiftKey) delMarker(t); else { pause(); seek(t); } };
function paintExport() {
  const A = S.audio, E = S.exp;
  $('#ga-fin').value = A.fin; $('#ga-fin-v').textContent = A.fin > 0 ? A.fin.toFixed(1) + 's' : 'off';
  $('#ga-fout').value = A.fout; $('#ga-fout-v').textContent = A.fout > 0 ? A.fout.toFixed(2) + 's' : 'off';
  $('#ga-xf').value = A.xf; $('#ga-xf-v').textContent = A.xf + 'ms';
  $('#ex-fmt').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.f === E.fmt));
  $('#ex-q').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.q === E.q));
  $('#ex-scale').querySelectorAll('button').forEach(b => b.classList.toggle('on', Math.abs(+b.dataset.s - E.scale) < 0.01));
  const ow = Math.floor(OW * E.scale / 2) * 2, oh = Math.floor(OH * E.scale / 2) * 2;
  $('#ex-note').textContent = `${ow}×${oh} · 30 fps` + (E.fmt === 'h264' && E.q === 'high' && E.scale === 1 ? '' : ' · one extra pass at the end');
  $('#rd-render').innerHTML = `Export ${ow}&times;${oh} ${({ h264: 'MP4', hevc: 'HEVC', prores: 'ProRes', webm: 'WebM' })[E.fmt]}`;
  $('#ex-presets').querySelectorAll('button').forEach((b, i) => { const P = EX_PRESETS[i][1]; b.classList.toggle('on', P.o === S.orient && P.fmt === E.fmt && P.q === E.q && Math.abs(P.scale - E.scale) < 0.01); });
}
const EX_PRESETS = [['YouTube 16:9', { o: 'landscape', fmt: 'h264', q: 'high', scale: 1 }], ['TikTok / Reels / Shorts 9:16', { o: 'portrait', fmt: 'h264', q: 'high', scale: 1 }],
  ['Instagram 4:5', { o: 'tall', fmt: 'h264', q: 'high', scale: 1 }], ['Square 1:1', { o: 'square', fmt: 'h264', q: 'high', scale: 1 }],
  ['Discord (small)', { o: 'landscape', fmt: 'h264', q: 'small', scale: 0.6667 }], ['Master (ProRes)', { o: 'landscape', fmt: 'prores', q: 'high', scale: 1 }]];
$('#ex-presets').innerHTML = EX_PRESETS.map(([n], i) => `<button data-i="${i}">${n}</button>`).join('');
$('#ex-presets').onclick = e => { const b = e.target.closest('button'); if (!b) return; const P = EX_PRESETS[+b.dataset.i][1]; Object.assign(S.exp, { fmt: P.fmt, q: P.q, scale: P.scale }); if (P.o !== S.orient) setOrient(P.o); paintExport(); autosaveSoon(); };
$('#ex-fmt').onclick = e => { const b = e.target.closest('button'); if (b) { S.exp.fmt = b.dataset.f; paintExport(); autosaveSoon(); } };
$('#ex-q').onclick = e => { const b = e.target.closest('button'); if (b) { S.exp.q = b.dataset.q; paintExport(); autosaveSoon(); } };
$('#ex-scale').onclick = e => { const b = e.target.closest('button'); if (b) { S.exp.scale = +b.dataset.s; paintExport(); autosaveSoon(); } };
for (const [id, k] of [['ga-fin', 'fin'], ['ga-fout', 'fout'], ['ga-xf', 'xf']]) $('#' + id).oninput = e => { S.audio[k] = +e.target.value; paintExport(); autosaveSoon(); };
$('#lk-on').onchange = e => { S.polish.look.on = e.target.checked; paintLook(); autosaveSoon(); };
for (const k of LOOK_KEYS) $('#lk-' + k).oninput = e => { lookEdit()[k] = +e.target.value; S.polish.look.on = true; paintLook(); autosaveSoon(); };
$('#lk-presets').onclick = e => { const b = e.target.closest('button'); if (!b) return; const L = lookEdit(); for (const k of LOOK_KEYS) L[k] = LOOKS[+b.dataset.i][1][k] ?? LOOK0[k]; S.polish.look.on = lookSegs().length ? true : +b.dataset.i > 0; paintLook(); autosaveSoon(); };
$('#lk-segs').onclick = e => { const b = e.target.closest('[data-g]'); if (b) { S.lkSel = +b.dataset.g; const g = lookSegs()[S.lkSel]; if (g) seek(clamp(S.a + (g.a + g.b) / 2, S.a, S.b)); paintLook(); return; }
  if (e.target.id === 'lk-one' && confirm('Use one look for the whole edit?\n\nThe look of the part you have selected is kept and used everywhere.')) { const L = lookEdit(); for (const k of LOOK_KEYS) S.polish.look[k] = L[k]; delete S.polish.look.segs; paintLook(); autosaveSoon(); } };
let autosaveTm = 0;
function autosaveSoon() { clearTimeout(autosaveTm); autosaveTm = setTimeout(() => { if (typeof autosaveNow === 'function') autosaveNow(); }, 1500); }
/* ---------------------------------------------------------------- text + shape layers draw themselves */
const imFont = t => `${t.italic ? 'italic ' : ''}${t.weight || (t.bold ? '700' : '400')} ${t.size}px "${t.font}"`;
const imRGBA = (hex, a) => { const c = hexRGB(hex); return `rgba(${c[0]},${c[1]},${c[2]},${a})`; };
