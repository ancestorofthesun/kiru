/* ============================================================ Settings: theme, language, performance, audio devices, the guide
   Kept in this window's store AND in settings.json next to the program, so they survive either one being cleared. */
/* ================================================================================================================
   A .kiru project dropped into Kiru: it comes in as a part of what you are working on, in the mode you are in.
     Timeline      Nested Clip (the project rendered into one flat clip)   |  Layers / Clips (all its clips, editable)
     Beat Sync     Overlay (the project rendered, as one video layer)      |  Cuts as Beat Markers (its cut timings on your song)
     Image Editor  Flattened image (one picture)                           |  With Layers (all its layers)
   The dropped project is opened out of sight by a helper page (this same page with ?nest=1, in a frame nobody sees):
   it loads the project's media exactly like Open Project does and hands back a render plan, a timeline, a picture or layers.
   ================================================================================================================ */
const kSleep = ms => new Promise(r => setTimeout(r, ms));
if (KNEST) {
  window.confirm = () => true; window.alert = () => {};
  const N = { part: 'bs', F: null };
  const busy = () => S.bin.some(e => e.status === 'uploading' || e.status === 'processing') || TL.media.some(m => m.status === 'processing');
  const settle = async (ms) => { await kSleep(350); const t0 = Date.now(); while (busy() && Date.now() - t0 < ms) await kSleep(250); };
  const tlMid = () => { const vs = TL.clips.filter(c => tlIsV(c.track) && !c.adj); if (!vs.length) return 0; const a = Math.min(...vs.map(c => c.start)), b = Math.max(...vs.map(c => c.start + c.dur)); return Math.floor((a + b) / 2); };
  window.KNEST_API = {
    ready: true,
    async open(F, part, lite) {      // -> { song: is the song there, missing: [file names that were not found], empty: cuts without a clip }.  lite: only its timing is wanted, no media
      F = JSON.parse(F); N.part = part; N.F = F; const out = { song: true, missing: [], empty: 0 };      // (text in, text out: objects of another page are not plain objects here)
      if (lite) { if (part === 'tl') { const o = JSON.parse(F.timeline.snap); TL.clips = o.clips || []; } else if (part === 'bs') projApply(F.beat, Object.assign({}, F.beat.song, { id: null, url: '' }), {}); return out; }
      try { await projFat(F); } catch (e) {}
      if (part === 'tl') await tlProjLoad(F.timeline);
      else if (part === 'img') await imProjLoad(F.image);
      else { PROJ.after = null; if (!(await projLoad(F.beat))) { out.song = false; $('#relink').classList.add('hidden'); projApply(F.beat, Object.assign({}, F.beat.song, { id: null, url: '' }), {}); } }
      if (part !== 'img') { try { await missLocate(''); } catch (e) {} await settle(600000); out.missing = missItems().map(i => i.name); }
      if (part === 'bs') { recalcClips(); out.empty = S.sections.filter(s => !readyOf(s)).length; }
      return out;
    },
    info() { return JSON.stringify(this.info_()); },
    info_() { return N.part === 'tl' ? { secs: tlSeqEnd() / FPS, w: tlW(), h: tlH() } : N.part === 'img' ? { secs: 0, w: IM.doc.w, h: IM.doc.h } : { secs: S.sections.length ? S.sections[S.sections.length - 1].f1 / FPS : 0, w: OW, h: OH }; },
    cuts() {                          // seconds from the project's start to each of its cuts
      if (N.part === 'bs') return S.sections.slice(1).map(s => s.f0 / FPS);
      if (N.part === 'tl') return [...new Set(TL.clips.filter(c => tlIsV(c.track) && !c.adj).map(c => c.start))].filter(f => f > 0).sort((a, b) => a - b).map(f => f / FPS);
      return [];
    },
    async plan(still) {               // what the renderer needs. still: only three frames from the middle (for a picture of the project)
      if (N.part === 'bs' && still) { TL.clips = []; await bsToTimeline(); N.part = 'tl'; }
      if (N.part === 'tl') {
        let clips = TL.clips;
        if (still) { const a = tlMid(); TL.markIn = a; TL.markOut = Math.min(tlSeqEnd(), a + 3); clips = tlRangeClips().filter(c => tlIsV(c.track)); TL.markIn = TL.markOut = null; }
        if (!clips.some(c => (tlMediaOf(c) || {}).status === 'ready' || c.text)) throw new Error('there is nothing on its timeline that can be shown (its media files were not found)');
        const p = tlPlan(clips); delete p.export; return JSON.stringify({ url: '/api/tl/render', plan: p });
      }
      if (!S.song || !S.song.id) throw new Error('its song was not found on this PC. Open the project once with Open Project (Ctrl+O) and show Kiru the song; then drop it again');
      if (S.sections.some(s => !readyOf(s))) throw new Error('some of its cuts have no clip (or their files were not found). Open the project with Open Project (Ctrl+O) to fix that');
      const p = bsPlan(); delete p.export; return JSON.stringify({ url: '/api/render', plan: p });
    },
    async timeline() {                // the project as Timeline clips (a Beat Sync edit is converted the same way "Send to Timeline" does it)
      if (N.part === 'bs') { if (!S.song || !S.song.id) throw new Error('its song was not found on this PC. Open the project once with Open Project (Ctrl+O) and show Kiru the song; then drop it again');
        TL.clips = []; await bsToTimeline(); await settle(120000); N.part = 'tl'; }
      return JSON.stringify(tlProjSnap());
    },
    mid() { return tlMid(); },
    flat() { return imFlatten(); },
    image() { return JSON.stringify(imProjSnap()); },
    layers() {                        // every visible layer alone, each on a canvas of the document's size (so they line up again when stacked)
      const keep = IM.layers.map(L => L.visible), out = [];
      IM.layers.forEach((L, i) => { if (!keep[i] || L.opacity <= 0) return; IM.layers.forEach((x, j) => { x.visible = j === i; }); const was = L.clip; L.clip = false;
        out.push({ name: L.name || 'Layer ' + (i + 1), cv: imFlatten() }); L.clip = was; });
      IM.layers.forEach((x, j) => { x.visible = keep[j]; }); return out;
    },
  };
}
const KIMP = { F: null, name: '', part: 'bs', parts: [], busy: false, frame: null, cancel: false, jid: null };
const KIMP_NAME = { bs: 'Beat Sync edit', tl: 'Timeline', img: 'Picture' };
function kimpOptions(target, src) {            // [id, title, what it does, why it cannot be done (or '')]
  const vid = src !== 'img';
  if (target === 'tl') return [
    ['nest', 'Nested Clip', vid ? 'The whole project rendered into <b>one flat clip</b> at the playhead. Light to work with; to change what is inside, open the project itself.' : 'The picture as <b>one flat clip</b> at the playhead.', ''],
    ['clips', 'Layers / Clips', vid ? '<b>Every clip</b> of the project at the playhead, on its own tracks, each one still editable.' : '<b>Every layer</b> of the picture as its own clip, stacked on the tracks.', '']];
  if (target === 'bs') { const no = !S.an || !S.sections.length ? 'Add your song first: the project is laid over your own edit.' : '';
    return [
      ['overlay', 'Overlay', (vid ? 'The project rendered into <b>one video</b> that lies over your edit, from the playhead.' : 'The picture as a layer over your edit, from the playhead.') + (no ? ` <i>${no}</i>` : ''), no],
      ['markers', 'Cuts as Beat Markers', (vid ? 'Only its <b>cut timings</b>, as markers on your song from the start of your selection. One click then cuts on them.' : 'A picture has no cuts.') + (vid && no ? ` <i>${no}</i>` : ''), vid ? no : 'x']]; }
  return [
    ['flat', 'Flattened image (PNG)', vid ? 'A <b>still</b> from the middle of the project, as one new layer.' : 'The whole picture as <b>one</b> new layer.', ''],
    ['layers', 'With Layers', vid ? 'A still of <b>every clip</b> that is on screen at that moment, one layer each (texts are left out).' : '<b>All layers</b> of the project, added to your picture one by one.', '']];
}
function kimpPaint() {
  const F = KIMP.F, t = gMode();
  $('#kimp-sub').innerHTML = `<b>${esc(KIMP.name)}</b> &middot; made in ${{ bs: 'Beat Sync', tl: 'the Timeline', img: 'the Image Editor' }[F.mode] || 'Kiru'} &middot; you are in ${{ bs: 'Beat Sync', tl: 'the Timeline', img: 'the Image Editor' }[t]}`;
  const sb = $('#kimp-src'); sb.classList.toggle('hidden', KIMP.parts.length < 2 || KIMP.busy);
  sb.innerHTML = 'Import its <span class="seg">' + KIMP.parts.map(p => `<button data-p="${p}" class="${p === KIMP.part ? 'on' : ''}">${KIMP_NAME[p]}</button>`).join('') + '</span>';
  $('#kimp-opts').classList.toggle('hidden', KIMP.busy); $('#kimp-prog').classList.toggle('hidden', !KIMP.busy); $('#kimp-open').classList.toggle('hidden', KIMP.busy);
  $('#kimp-opts').innerHTML = kimpOptions(t, KIMP.part).map(([id, ti, tx, no]) => `<button class="kimp-opt" data-op="${id}"${no ? ' disabled' : ''}><b>${ti}</b><span>${tx}</span></button>`).join('');
}
function kimpProg(p, msg) { $('#kimp-fill').style.width = (clamp(p, 0, 1) * 100).toFixed(1) + '%'; if (msg != null) $('#kimp-msg').textContent = msg; }
function kimpOpen(F, name) {
  if (!F || F.app !== 'kiru') { toast('That file is not a Kiru project.', 'bad'); return; }
  if (!(F.v >= 2 || 'beat' in F || 'timeline' in F || 'image' in F)) F = { app: 'kiru', v: 2, mode: 'bs', beat: F };      // (a project file of the first kind: only a Beat Sync edit)
  let nclips = 0; try { nclips = F.timeline && F.timeline.snap ? (JSON.parse(F.timeline.snap).clips || []).length : 0; } catch (e) {}
  const parts = [F.beat && F.beat.song && 'bs', nclips && 'tl', F.image && F.image.doc && 'img'].filter(Boolean);
  if (!parts.length) { toast('That project is empty: there is nothing in it to import.', 'bad'); return; }
  F.mode = F.mode === 'tl' || F.mode === 'img' ? F.mode : 'bs';
  Object.assign(KIMP, { F, name: name || 'project.kiru', parts, part: parts.includes(F.mode) ? F.mode : parts[0], busy: false, cancel: false });
  if (S.playing) pause(); if (TL.playing) tlPause();
  kimpPaint(); $('#kimp').classList.remove('hidden');
}
function kimpClose() { $('#kimp').classList.add('hidden'); if (KIMP.frame) { KIMP.frame.remove(); KIMP.frame = null; } KIMP.busy = false; KIMP.F = null; }
$('#kimp-x').onclick = () => { if (KIMP.busy) { KIMP.cancel = true; $('#kimp-msg').textContent = 'Stopping…'; if (KIMP.jid) fetch(`/api/render/${KIMP.jid}/cancel`, { method: 'POST' }).catch(() => {}); } else kimpClose(); };
$('#kimp-open').onclick = () => { const F = KIMP.F, n = KIMP.name; kimpClose(); projectOpen(F, n); };
$('#kimp-src').onclick = e => { const b = e.target.closest('[data-p]'); if (b) { KIMP.part = b.dataset.p; kimpPaint(); } };
$('#kimp-opts').onclick = e => { const b = e.target.closest('[data-op]'); if (b && !b.disabled) kimpRun(b.dataset.op); };
function kimpFrame() {
  return new Promise((res, rej) => { const f = document.createElement('iframe'); f.src = '/?nest=1'; f.tabIndex = -1; f.setAttribute('aria-hidden', 'true');
    f.style.cssText = 'position:fixed;left:-30000px;top:0;width:1600px;height:900px;border:0;opacity:0;pointer-events:none';
    const t0 = Date.now(); f.onload = () => (function wait() { const W = f.contentWindow; if (W && W.KNEST_API && W.KNEST_API.ready) res(f); else if (Date.now() - t0 > 40000) rej(new Error('the helper page did not start')); else setTimeout(wait, 120); })();
    f.onerror = () => rej(new Error('the helper page did not start')); document.body.appendChild(f); KIMP.frame = f; });
}
const kimpStop = () => { if (KIMP.cancel) throw new Error('stopped'); };
async function kimpRender(req, label, name) {            // render a plan -> the finished file, kept next to Kiru: { path, size, name }
  req = JSON.parse(req); const r = await fetch(req.url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(req.plan) }), j = await r.json();
  if (!r.ok) throw new Error(j.error === 'A render is already running.' ? 'an export is running right now. Wait until it is done, then drop the project again' : (j.error || 'the render could not start'));
  KIMP.jid = j.id;
  try { for (;;) { await kSleep(400); kimpStop();
      const s = await fetch('/api/render/' + j.id).then(x => x.json()).catch(() => null); if (!s) continue;
      kimpProg(0.1 + 0.85 * s.progress, `${label} ${Math.round(s.progress * 100)}%` + (s.chunks > 1 && s.chunk ? (s.chunk === 'join' ? ' · joining the parts' : ` · part ${s.chunk} of ${s.chunks}`) : ''));
      if (s.status === 'done') break; if (s.status !== 'queued' && s.status !== 'rendering') throw new Error(s.status === 'cancelled' ? 'stopped' : (s.error || 'the render failed').slice(-400)); }
  } catch (e) { fetch(`/api/render/${j.id}/cancel`, { method: 'POST' }).catch(() => {}); setTimeout(() => fetch('/api/render/' + j.id, { method: 'DELETE' }).catch(() => {}), 1500); KIMP.jid = null; throw e; }
  KIMP.jid = null;
  if (!name) { const bl = await (await fetch(`/api/render/${j.id}/download`)).blob(); return { url: URL.createObjectURL(bl) }; }      // (only needed for a moment: nothing is kept)
  const a = await fetch(`/api/render/${j.id}/adopt`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }) }).then(x => x.json());
  if (a.error) throw new Error(a.error); return a;
}
function kimpPlace(m) {            // a bin item onto a track that is free at the playhead (a new track when none is)
  const f = tlFrame(), dur = m.kind === 'photo' ? 5 * FPS : Math.max(1, Math.round(m.dur * FPS)), tr = tlFreeTrack(m.kind === 'audio' ? 'A' : 'V', f, f + dur);
  if (!tr) throw new Error('there is no free track left for it');
  return tlDropMedia(m.lid, tr, f);
}
const kimpPng = (cv, name) => new Promise(res => cv.toBlob(b => res(new File([b], name, { type: 'image/png' })), 'image/png'));
const kimpTlWait = files => new Promise((res, rej) => { const before = new Set(TL.media); tlImport(files).then(() => { const got = TL.media.filter(m => !before.has(m)); const bad = got.find(m => m.status !== 'ready'); bad || !got.length ? rej(new Error((bad && bad.err) || 'the file could not be read')) : res(got); }); });
async function kimpBinWait(file) { const e = addToBin(file); refreshClipUI(); const t0 = Date.now();
  while (e.status !== 'ready') { if (e.status === 'error') throw new Error(e.error || 'the file could not be read'); if (Date.now() - t0 > 900000) throw new Error('reading the file took too long'); await kSleep(250); kimpStop(); }
  return e; }
async function kimpFrameGrab(url, t) {            // one frame of a video file as a canvas
  const v = document.createElement('video'); v.muted = true; v.preload = 'auto'; v.src = url;
  await new Promise((res, rej) => { v.onloadeddata = res; v.onerror = () => rej(new Error('the video could not be read')); });
  v.currentTime = clamp(t, 0, Math.max(0, (v.duration || 0) - 0.02)); await new Promise(res => { v.onseeked = res; setTimeout(res, 5000); });
  const cv = imCanvas(v.videoWidth, v.videoHeight); cv.getContext('2d').drawImage(v, 0, 0); v.removeAttribute('src'); v.load(); return cv;
}
function kimpAddLayer(cv, name) {            // a canvas as a new layer of the picture (or as the picture, when there is none yet)
  if (!IM.doc) { IM.doc = { w: cv.width, h: cv.height }; IM.comp = imCanvas(cv.width, cv.height); IM.layers = []; imFit(); }
  const k = Math.min(1, IM.doc.w / cv.width, IM.doc.h / cv.height); imAdd(imNewLayer('image', { name: String(name).slice(0, 40) || 'Image', cv, sx: k, sy: k }));
}
async function kimpMergeTimeline(T) {             // the project's clips onto free tracks at the playhead; its media into the Project bin
  const snap = JSON.parse(T.snap), src = (snap.clips || []).filter(c => c && c.track); if (!src.length) throw new Error('there are no clips on its timeline');
  let chk = {}; try { chk = await fetch('/api/project/check', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ clips: T.media.filter(m => m.kind !== 'audio').map(m => m.id).filter(Boolean), audios: T.media.filter(m => m.kind === 'audio').map(m => m.id).filter(Boolean) }) }).then(r => r.json()); } catch (e) {}
  const alive = m => m.id && (m.kind === 'audio' ? chk.audios && chk.audios[m.id] : chk.clips && chk.clips[m.id] && chk.clips[m.id].status === 'ready');
  const map = {}, used = new Set(src.map(c => c.mid).filter(Boolean)); let miss = 0;
  for (const m0 of T.media || []) { if (!used.has(m0.lid)) continue;
    let m = TL.media.find(x => x.status === 'ready' && ((x.id && x.id === m0.id) || (x.name === m0.name && x.kind === m0.kind && (!m0.size || !x.size || x.size === m0.size))));
    if (!m) { m = Object.assign({}, m0, { lid: 'm' + (++TL.seq), status: alive(m0) ? 'ready' : 'missing' }); delete m.sfx;
      if (m.status === 'ready') { if (m.kind === 'photo') { m.img = new Image(); m.img.src = m.image || m.url; } if (m.thumb) { m.thumbImg = new Image(); m.thumbImg.src = m.thumb; m.thumbImg.onload = () => { TL.dirtyTL = true; }; } if (m.kind === 'audio' && !m.peaks) m.peaks = []; }
      else { m.id = null; m.url = ''; m.thumb = null; m.image = null; miss++; }
      TL.media.push(m); TL.mediaById[m.lid] = m; }
    map[m0.lid] = m.lid; }
  tlPush(); const at = tlFrame(), ids = {}, added = []; let lost = 0;
  const num = tr => +String(tr).slice(1) || 0, span = list => [at + Math.min(...list.map(c => c.start)), at + Math.max(...list.map(c => c.start + c.dur))];
  for (const kind of ['V', 'A']) {
    const rows = [...new Set(src.filter(c => c.track[0] === kind).map(c => c.track))].sort((a, b) => num(a) - num(b));
    for (const tr of rows) { const list = src.filter(c => c.track === tr), [s, e] = span(list), dst = tlFreeTrack(kind, s, e); if (!dst) { lost += list.length; continue; }
      for (const c of list) { if (c.mid && !map[c.mid]) { lost++; continue; } const n = JSON.parse(JSON.stringify(c)); n.id = 'c' + (++TL.seq); ids[c.id] = n.id; n.start = at + c.start; n.track = dst; if (n.mid) n.mid = map[n.mid]; TL.clips.push(n); added.push(n); } } }
  for (const n of added) if (n.pair) { if (ids[n.pair]) n.pair = ids[n.pair]; else delete n.pair; }
  if (added.length) TL.sel = added[0].id; tlPaintBin(); tlChanged();
  if (miss) missAuto();
  return { n: added.length, lost, miss };
}
async function kimpRun(op) {
  const F = KIMP.F, part = KIMP.part, base = KIMP.name.replace(/\.[^.]+$/, '').slice(0, 40) || 'Project', target = gMode();
  KIMP.busy = true; KIMP.cancel = false; kimpPaint(); kimpProg(0.02, 'Reading the project…'); $('#kimp-x').textContent = 'Stop';
  let done = '';
  try {
    if (target === 'img' && part === 'img' && op === 'layers' && !IM.doc) { await projFat(F); await imProjLoad(F.image); done = `The picture of <b>${esc(base)}</b> is open with all its layers.`; }
    else {
      const f = await kimpFrame(), W = f.contentWindow, A = W.KNEST_API; kimpStop();
      kimpProg(0.05, 'Reading the project and its media…');
      const st = await A.open(JSON.stringify(F), part, op === 'markers'); kimpStop();
      if (part === 'bs' && !st.song && op !== 'markers') throw new Error('its song was not found on this PC. Open the project once with Open Project (Ctrl+O) and show Kiru the song; then drop it again');
      if (st.missing.length && op !== 'markers') { const ok = await kChoice('Some of its media was not found', `<b>${st.missing.length}</b> file${st.missing.length === 1 ? '' : 's'} of this project ${st.missing.length === 1 ? 'is' : 'are'} not where the project remembers ${st.missing.length === 1 ? 'it' : 'them'}: ${st.missing.slice(0, 6).map(esc).join(', ')}${st.missing.length > 6 ? '…' : ''}.<br><br>Import it anyway? What is missing stays empty.`, 'Import anyway', 'Cancel'); if (!ok) throw new Error('stopped'); }
      const info = JSON.parse(A.info());
      if (op === 'markers') {
        const cuts = JSON.parse(JSON.stringify(A.cuts())), room = S.b - S.a; let n = 0; pushUndo();
        for (const t of cuts) { if (t >= room - 0.05) break; const b4 = S.markers.length; addMarker(S.a + t); if (S.markers.length > b4) n++; }
        if (!n) throw new Error(cuts.length ? 'its cuts are already marked on your song' : 'it has no cuts');
        done = `<b>${n} marker${n === 1 ? '' : 's'}</b> from the cuts of ${esc(base)}, on your song from the start of your selection.`;
        kimpClose(); toast(done, 'ok');
        if (await kChoice('Cut on these markers?', `${n} marker${n === 1 ? ' is' : 's are'} on your song now. <b>Cut on them</b> makes a cut at every marker (your clips stay where they are). <b>Only markers</b> leaves your cuts as they are: the markers are there to snap to.`, 'Cut on them', 'Only markers')) cutAtMarkers();
        return;
      }
      if (target === 'tl') {
        if (op === 'nest') {
          let file;
          if (part === 'img') file = await kimpPng(A.flat(), base + '.png');
          else { const a = await kimpRender(await A.plan(false), 'Rendering the project…', base + ' (nested)'); file = { name: a.name, size: a.size, localPath: a.path }; }
          kimpProg(0.97, 'Adding it to the Project bin…'); const [m] = await kimpTlWait([file]); kimpPlace(m);
          done = `<b>${esc(base)}</b> is on the timeline as one nested clip (<b>${esc(m.name)}</b> in the Project bin).`;
        } else if (part === 'img') {
          const Ls = A.layers(); if (!Ls.length) throw new Error('it has no visible layers'); let n = 0;
          for (const L of Ls) { kimpStop(); kimpProg(0.2 + 0.7 * n / Ls.length, `Layer ${n + 1} of ${Ls.length}…`); const [m] = await kimpTlWait([await kimpPng(L.cv, `${base} - ${String(L.name).replace(/[\\/:*?"<>|]+/g, '_').slice(0, 30)}.png`)]); kimpPlace(m); n++; }
          done = `<b>${n} layer${n === 1 ? '' : 's'}</b> of ${esc(base)} are on the timeline, one clip each, in the same order.`;
        } else {
          kimpProg(0.5, 'Taking its clips…'); const T = JSON.parse(await A.timeline()); if (!T) throw new Error('there are no clips in it');
          const r = await kimpMergeTimeline(T);
          done = `<b>${r.n} clip${r.n === 1 ? '' : 's'}</b> of ${esc(base)} are on the timeline at the playhead` + (r.lost ? ` (${r.lost} did not fit: the track limit is reached)` : '') + (r.miss ? `. ${r.miss} media file${r.miss === 1 ? ' is' : 's are'} missing: Kiru is looking for ${r.miss === 1 ? 'it' : 'them'}.` : '.');
        }
      } else if (target === 'bs') {
        const T = goTotal(), g = clamp(Math.floor((S.t - S.a) * FPS + 1e-6), 0, Math.max(0, T - 2));
        if (part === 'img') { const e = await kimpBinWait(await kimpPng(A.flat(), base + '.png')); await kSleep(200);
          goNew({ lid: e.lid, scale: Math.round(Math.min(OW / info.w, OH / info.h) * 100), f0: g, f1: T, anim: { in: { type: 'none', dur: 0.3 }, out: { type: 'none', dur: 0.3 }, loop: { type: 'none', dur: 0.5 } } });
          done = `<b>${esc(base)}</b> lies over your edit as a picture layer, from the playhead to the end.`; }
        else { const a = await kimpRender(await A.plan(false), 'Rendering the project…', base + ' (nested)');
          kimpProg(0.97, 'Adding it to the bin…'); const e = await kimpBinWait({ name: a.name, size: a.size, localPath: a.path });
          goNew({ lid: e.lid, scale: Math.round(Math.min(OW / (e.w || OW), OH / (e.h || OH)) * 100), f0: g, f1: Math.min(T, g + Math.max(2, Math.round((e.dur || 3) * FPS))), anim: { in: { type: 'none', dur: 0.3 }, out: { type: 'none', dur: 0.3 }, loop: { type: 'none', dur: 0.5 } } });
          done = `<b>${esc(base)}</b> lies over your edit as one video layer, from the playhead (step <b>Text &amp; layers</b>: move it, scale it, fade it).`; }
        refreshClipUI(); if (S.phase === 'overlays') renderOverlaysPanel(); autosaveSoon();
      } else {
        if (part === 'img') {
          if (op === 'flat') { imPushSafe(); kimpAddLayer(A.flat(), base); done = `<b>${esc(base)}</b> is a new layer (flattened).`; }
          else { const I = JSON.parse(A.image()), load = u => new Promise(res => { const im = new Image(); im.onload = () => { const c = imCanvas(im.naturalWidth, im.naturalHeight); c.getContext('2d').drawImage(im, 0, 0); res(c); }; im.onerror = () => res(imCanvas(1, 1)); im.src = u; });
            imPushSafe(); let n = 0;
            for (const o of I.layers || []) { const L = {}; for (const [k, v] of Object.entries(o)) L[k] = v && v.$cv ? await load(v.$cv) : v; if (!L.cv) L.cv = imCanvas(1, 1);
              L.id = 'L' + (++IM.seq); delete L.clip; if (L.type !== 'image') { try { imRefresh(L); } catch (e) {} } imAdd(L); n++; }
            done = `<b>${n} layer${n === 1 ? '' : 's'}</b> of ${esc(base)} added to your picture.`; }
        } else if (op === 'flat') {
          const a = await kimpRender(await A.plan(true), 'Making the still…', null);
          const cv = await kimpFrameGrab(a.url, 1 / FPS); URL.revokeObjectURL(a.url); imPushSafe(); kimpAddLayer(cv, base); done = `A still from the middle of <b>${esc(base)}</b> is a new layer.`;
        } else {
          kimpProg(0.4, 'Taking its clips…'); const T = JSON.parse(await A.timeline()); if (!T) throw new Error('there are no clips in it');
          const snap = JSON.parse(T.snap), mid = A.mid(), md = {}; for (const m of T.media) md[m.lid] = m;
          const here = (snap.clips || []).filter(c => c.track[0] === 'V' && !c.adj && !c.text && c.mid && md[c.mid] && md[c.mid].url && mid >= c.start && mid < c.start + c.dur).sort((a, b) => (+a.track.slice(1)) - (+b.track.slice(1)));
          if (!here.length) throw new Error('no clip is on screen in the middle of it');
          imPushSafe(); let n = 0;
          for (const c of here) { kimpStop(); const m = md[c.mid]; kimpProg(0.5 + 0.45 * n / here.length, `Clip ${n + 1} of ${here.length}…`);
            const cv = m.kind === 'photo' ? await imLoadCv(m.image || m.url) : await kimpFrameGrab(m.url, (c.in + (mid - c.start) * (c.speed || 1)) / FPS);
            kimpAddLayer(cv, m.name.replace(/\.[^.]+$/, '')); n++; }
          done = `<b>${n} layer${n === 1 ? '' : 's'}</b>: a still of every clip that is on screen in the middle of ${esc(base)}.`;
        }
        imChanged(); imPaintUndo();
      }
    }
    kimpClose(); toast(done, 'ok');
  } catch (e) {
    const stop = e.message === 'stopped'; kimpClose();
    if (!stop) kChoice('The project could not be imported', `<b>${esc(KIMP.name)}</b>: ${esc(e.message || String(e))}.`, 'OK', 'Close'); else toast('Import stopped. Nothing was changed.', 'ok');
  } finally { $('#kimp-x').textContent = 'Cancel'; }
}
function imPushSafe() { if (IM.doc) imPush(); }
/* a .kiru file dropped anywhere on the window (any mode, any panel) */
if (!KNEST) {
  window.addEventListener('dragover', e => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) e.preventDefault(); }, true);
  window.addEventListener('drop', e => {
    const fs = [...((e.dataTransfer || {}).files || [])], k = fs.find(f => /\.kiru$/i.test(f.name)); if (!k) return;
    e.preventDefault(); e.stopPropagation();
    document.querySelectorAll('.over,.drag').forEach(x => x.classList.remove('over', 'drag')); $('#tl-area').classList.remove('drop'); TL.ghost = null; TL.dirtyTL = true;
    if (KIMP.busy) return;
    k.text().then(tx => { let F = null; try { F = JSON.parse(tx); } catch (er) {} if (!F) { toast('Could not read that project file.', 'bad'); return; } kimpOpen(F, k.name); });
  }, true);
  window.addEventListener('drop', e => { if (!e.defaultPrevented && e.dataTransfer && [...e.dataTransfer.types].includes('Files')) e.preventDefault(); });      // a file dropped beside a drop zone must never replace the app with that file
  try { for (let i = localStorage.length - 1; i >= 0; i--) { const k = localStorage.key(i); if (!KTAB && /^kiru\.(autosave|timeline)\.(t[0-9a-z]+|nest)$/.test(k)) localStorage.removeItem(k); } } catch (e) {}      // (browser-side saves of tabs that are long closed)
}
const SET_KEY = 'kiru.settings', SET_MIRROR = ['kiru.settings', 'kiru.theme', 'kiru.accent', 'kiru.device', 'videoedit.perf', 'kiru.assist', 'kiru.fxPresets', 'videoedit.tlpres', 'kiru.tlPresets', 'kiru.tour', 'kiru.fe', 'kiru.styles', 'kiru.edits'];
const SET = Object.assign({ lang: '', out: '', mic: '', vol: 100, mute: false, recent: [], undo: 80, fps: 30, keyLayout: 'kiru', keys: {}, customTrans: [], macros: [], scrubLow: false, layout: '' }, (() => { try { return JSON.parse(localStorage.getItem(SET_KEY) || '{}') || {}; } catch (e) { return {}; } })());
let setTm = 0, setSent = '';
function setSave() {
  try { localStorage.setItem(SET_KEY, JSON.stringify(SET)); } catch (e) {}
  clearTimeout(setTm); setTm = setTimeout(setMirror, 500);
}
function setMirror() {
  if (KNEST) return;
  const ls = {}; try { for (const k of SET_MIRROR) { const v = localStorage.getItem(k); if (v != null) ls[k] = v; } } catch (e) { return; }
  const js = JSON.stringify({ ls }); if (js === setSent) return; setSent = js;
  fetch('/api/settings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: js }).catch(() => { setSent = ''; });
}
setInterval(setMirror, 15000); window.addEventListener('beforeunload', setMirror);
function setPaint() {
  const th = document.documentElement.dataset.theme || 'dark';
  document.querySelectorAll('#set-theme button').forEach(b => b.classList.toggle('on', b.dataset.th === th));
  document.querySelectorAll('#set-perf button').forEach(b => b.classList.toggle('on', DEV.choice === 'auto' ? b.dataset.dev === 'auto' : b.dataset.dev === DEV.tier));
  $('#set-perf-note').innerHTML = (DEV.choice === 'auto' ? `Kiru looked at this PC and picked <b>${TIER_NAME[DEV.tier]}</b>. ` : `You chose <b>${TIER_NAME[DEV.tier]}</b>. `) + DEV_TEXT[DEV.tier] + ' Exported videos are identical on every setting.';
  $('#set-vol').value = SET.vol; $('#set-vol-v').textContent = SET.vol + '%'; $('#set-lang').value = I18N.lang;
  $('#set-norm').checked = !!SET.normImport; $('#set-embed').checked = !!SET.embedPics;
  $('#set-undo').value = undoMax(); $('#set-undo-v').textContent = undoMax() + ' steps';
  document.querySelectorAll('#set-fps button').forEach(b => b.classList.toggle('on', +b.dataset.fps === tlFps()));
  document.querySelectorAll('#set-keylay button').forEach(b => b.classList.toggle('on', b.dataset.kl === keyLayout()));
  { let ac = 'mint'; try { ac = localStorage.getItem('kiru.accent') || 'mint'; } catch (e) {}
    $('#set-accent').innerHTML = ACCENTS.map(a => `<button class="set-acc${a[0] === ac ? ' on' : ''}" data-acc="${a[0]}" title="${a[1]}" style="--c:${a[2] || '#6ef0d0'}"><i></i><span>${a[1]}</span></button>`).join(''); }
  document.querySelectorAll('#set-layout button').forEach(b => b.classList.toggle('on', b.dataset.lay === SET.layout));
  $('#set-macros').innerHTML = (SET.macros || []).length ? SET.macros.map((m, i) => `<div class="set-macro"><input class="set-mname" data-mi="${i}" value="${esc(m.name)}" spellcheck="false" maxlength="40"><span class="set-msteps" title="${esc(m.steps.map(actName).join(' → '))}">${m.steps.length} step${m.steps.length === 1 ? '' : 's'}: ${esc(m.steps.map(actName).join(' → '))}</span><button class="btn sm${SETK.waitM === i ? ' primary' : ''}" data-mk="${i}">${SETK.waitM === i ? 'Press a key&hellip;' : (m.key ? comboLabel(m.key) : 'Set a key')}</button><button class="btn sm" data-md="${i}" title="Delete this macro">&#10005;</button></div>`).join('') : '<div class="set-note">No macros yet.</div>';
  $('#set-keys').innerHTML = KEY_ACTS.map(([a, lab]) => `<div class="set-key"><span>${lab}</span><button class="btn sm${SETK.wait === a ? ' primary' : ''}" data-ka="${a}">${SETK.wait === a ? 'Press a key&hellip;' : (keyLabel(a) || '&mdash;')}</button></div>`).join('');
}
const SETK = { wait: null, waitM: null };
const comboLabel = cb => (cb || '').split('+').map(p => p === 'ctrl' ? 'Ctrl' : p === 'alt' ? 'Alt' : p === 'shift' ? 'Shift' : p === ' ' ? 'Space' : p.length === 1 ? p.toUpperCase() : p[0].toUpperCase() + p.slice(1)).join('+').replace(/\+$/, '++').replace('=', '+');
function tlLayout(n, say) {
  const H = window.innerHeight, h = { editing: 290, timeline: Math.round(H * 0.56), audio: Math.round(H * 0.54) }[n]; if (!h) return;
  SET.layout = n; TL_LAY = n === 'audio' ? [0.5, 2.4] : [1, 1];
  $('#tlapp').style.setProperty('--tlh', clamp(h, 220, Math.max(220, H - 330)) + 'px'); TL.dirtyTL = true;
  if (say) toast({ editing: '<b>Editing layout.</b> Big preview, compact timeline.', timeline: '<b>Timeline layout.</b> Big timeline, smaller preview.', audio: '<b>Audio layout.</b> Tall audio tracks, so the waveforms are easy to read.' }[n], 'ok');
}
if (SET.layout) tlLayout(SET.layout, false);
$('#tl-scrubq').classList.toggle('on', !!SET.scrubLow);
$('#set-layout').onclick = e => { const b = e.target.closest('button'); if (!b) return; tlLayout(b.dataset.lay, true); setSave(); setPaint(); };
$('#set-accent').onclick = e => { const b = e.target.closest('[data-acc]'); if (!b) return; accentSet(b.dataset.acc); setPaint(); setSave(); };
$('#set-macrorec').onclick = () => macroStart();
$('#set-macros').addEventListener('input', e => { const i = e.target.dataset.mi; if (i == null) return; SET.macros[+i].name = e.target.value.slice(0, 40) || 'Macro'; setSave(); });
$('#set-macros').addEventListener('click', e => { const k = e.target.closest('[data-mk]'), d = e.target.closest('[data-md]');
  if (k) { SETK.waitM = SETK.waitM === +k.dataset.mk ? null : +k.dataset.mk; SETK.wait = null; setPaint(); }
  if (d) { SET.macros.splice(+d.dataset.md, 1); SETK.waitM = null; setSave(); setPaint(); } });
window.addEventListener('keydown', e => {            // Settings is open and waiting for the key of a macro
  if (SETK.waitM == null || $('#settings').classList.contains('hidden') || (e.target && e.target.classList && e.target.classList.contains('set-mname'))) return;
  e.preventDefault(); e.stopImmediatePropagation();
  if (e.key === 'Escape') { SETK.waitM = null; setPaint(); return; }
  const cb = keyCombo(e), m = SET.macros[SETK.waitM]; if (!cb || !m) return;
  if (KEY_FIXED.includes(cb)) { toast(`<b>${comboLabel(cb)}</b> is already used by Kiru for something that cannot move. Pick another key.`, 'bad'); return; }
  const act = KEY_ACTS.find(a => keyOf(a[0]) === cb); if (act) { toast(`<b>${comboLabel(cb)}</b> is the key of <b>${act[1]}</b> in this layout. Pick another one (Ctrl+Shift+a letter is usually free).`, 'bad'); return; }
  for (const o of SET.macros) if (o !== m && o.key === cb) o.key = '';
  m.key = cb; SETK.waitM = null; setSave(); setPaint(); toast(`Macro <b>${esc(m.name)}</b> is on <b>${comboLabel(cb)}</b> (in the Timeline).`, 'ok');
}, true);
$('#set-purge').onclick = async () => { const b = $('#set-purge'); b.classList.add('busy'); b.disabled = true;
  try { const j = await fetch('/api/cache/purge', { method: 'POST' }).then(r => r.json()); purgeLocal(); try { KPURGE.postMessage('purge'); } catch (e) {}
    $('#set-purge-note').textContent = `Freed ${j.freed_mb} MB (${j.files} file${j.files === 1 ? '' : 's'})` + (j.models ? ', cut-out models unloaded.' : '.'); toast(`<b>Cache purged.</b> ${j.freed_mb} MB freed` + (j.models ? ', cut-out models unloaded from memory.' : '.'), 'ok'); }
  catch (e) { toast('The cache could not be purged: ' + esc(e.message), 'bad'); }
  b.classList.remove('busy'); b.disabled = false; };
function purgeLocal() { for (const m of TL.media) { delete m.scrub; delete m.pkHi; delete m.pkHiReq; } TL.dirtyTL = true; }
let KPURGE = null; try { KPURGE = new BroadcastChannel('kiru-purge'); KPURGE.onmessage = () => purgeLocal(); } catch (e) {}
function tlFps() { try { return [24, 30, 60].includes(+SET.fps) ? +SET.fps : 30; } catch (e) { return 30; } }
$('#set-undo').addEventListener('input', e => { SET.undo = +e.target.value; $('#set-undo-v').textContent = undoMax() + ' steps'; setSave();
  for (const st of [TL.undo, HIST.undo]) while (st.length > undoMax()) st.shift(); while (IM.undo.length > Math.min(50, undoMax())) IM.undo.shift(); });
$('#set-norm').onchange = e => { SET.normImport = e.target.checked; setSave(); };
$('#set-embed').onchange = e => { SET.embedPics = e.target.checked; setSave(); };
$('#set-fps').onclick = e => { const b = e.target.closest('button'); if (!b) return; SET.fps = +b.dataset.fps; setSave(); setPaint(); tlPaintSeq(); };
$('#set-keylay').onclick = e => { const b = e.target.closest('button'); if (!b) return; SET.keyLayout = b.dataset.kl; SETK.wait = null; setSave(); setPaint(); keysPaint();
  toast(`Timeline keys: <b>${b.textContent}</b> layout.`, 'ok'); };
$('#set-keyreset').onclick = () => { if (SET.keys) delete SET.keys[keyLayout()]; SETK.wait = null; setSave(); setPaint(); keysPaint(); };
$('#set-keys').onclick = e => { const b = e.target.closest('[data-ka]'); if (!b) return; SETK.wait = SETK.wait === b.dataset.ka ? null : b.dataset.ka; setPaint(); };
window.addEventListener('keydown', e => {            // Settings is open and waiting for the new key of one action
  if (!SETK.wait || $('#settings').classList.contains('hidden')) return;
  e.preventDefault(); e.stopImmediatePropagation();
  if (e.key === 'Escape') { SETK.wait = null; setPaint(); return; }
  const cb = keyCombo(e); if (!cb) return;
  if (KEY_FIXED.includes(cb)) { toast(`<b>${cb.toUpperCase()}</b> is already used by Kiru for something that cannot move. Pick another key.`, 'bad'); return; }
  SET.keys = SET.keys || {}; const o = SET.keys[keyLayout()] = SET.keys[keyLayout()] || {};
  const other = KEY_ACTS.find(a => a[0] !== SETK.wait && keyOf(a[0]) === cb); if (other) { o[other[0]] = ''; toast(`That key was on <b>${other[1]}</b>, which now has no key. Give it a new one if you use it.`, 'ok'); }
  o[SETK.wait] = cb; SETK.wait = null; setSave(); setPaint(); keysPaint();
}, true);
keysPaint();
function setOpen() { setPaint(); audList(false); $('#settings').classList.remove('hidden'); }
function setClose() { $('#settings').classList.add('hidden'); micMeter(false); }
$('#btn-settings').onclick = setOpen; $('#set-x').onclick = setClose;
$('#settings').addEventListener('pointerdown', e => { if (e.target === e.currentTarget) setClose(); });
$('#set-theme').onclick = e => { const b = e.target.closest('button'); if (!b) return; setTheme(b.dataset.th); setPaint(); setSave(); TL.dirtyTL = true; };
$('#set-perf').onclick = async e => { const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.dev === 'auto') { b.classList.add('busy'); const r = await devDetect(); b.classList.remove('busy'); devApply(r.tier, 'auto', true); } else devApply(b.dataset.dev, b.dataset.dev, true);
  setPaint(); setSave(); };
$('#set-tut').onclick = () => { setClose(); tutStart(); };
$('#set-tour').onclick = () => { setClose(); tourStart(); };
