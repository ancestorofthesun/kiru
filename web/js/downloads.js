const DL = { rev: 0, jobs: {}, order: [], on: false, timer: 0, info: {}, sel: {}, busy: false, box: {} };
const dlSay = t => { const m = $('#dl-msg'); m.textContent = t || ''; m.classList.toggle('hidden', !t); };
const dlPost = async (u, b) => { const r = await fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b || {}) }), j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'That did not work.'); return j; };
const dlSize = b => b >= 1e9 ? (b / 1e9).toFixed(1) + ' GB' : b >= 1e6 ? Math.round(b / 1e6) + ' MB' : Math.max(1, Math.round(b / 1e3)) + ' KB';
const dlLive = j => ['wait', 'start', 'list', 'download'].includes(j.phase);
function dlTime(t) { t = String(t || '').trim(); if (!t) return null; const p = t.split(':').map(Number); return p.some(x => !isFinite(x) || x < 0) ? NaN : p.reduce((a, x) => a * 60 + x, 0); }
function dlOpts() {
  const a = dlTime($('#dl-a').value), b = dlTime($('#dl-b').value); if (Number.isNaN(a) || Number.isNaN(b) || (b != null && b <= (a || 0))) throw new Error('Write the part like 1:20 to 1:45.');
  return { what: $('#dl-what').value, quality: $('#dl-quality').value, box: $('#dl-box').value, audio: $('#dl-audio').value, limit: +$('#dl-limit').value || 0, codec: $('#dl-h264').checked ? 'h264' : 'any',
    part: a == null && b == null ? null : [a || 0, b == null ? 86400 : b] };
}
function dlOptPaint() { const w = $('#dl-what').value; document.querySelectorAll('#dl-kind button').forEach(b => b.classList.toggle('on', b.dataset.v === w)); document.querySelectorAll('.dl-opts [data-for]').forEach(l => l.classList.toggle('hidden', !(l.dataset.for === w || (l.dataset.for === 'video' && w === 'all')))); document.querySelector('.dl-part').classList.toggle('hidden', w === 'pictures' || w === 'all'); }
async function dlGo() {
  if (DL.busy) return; dlSay(''); const links = $('#dl-links').value;
  try { DL.busy = true; const o = dlOpts(); await dlPost('/api/dl/add', { links, opts: o }); $('#dl-links').value = ''; $('#dl-links').rows = 1; try { localStorage.setItem('kiru.dl', JSON.stringify({ ...o, limit: 0, part: null })); } catch (e) {}
    if (!DL.info.installed) dlInstall(); dlPoll(); } catch (e) { dlSay(e.message); } finally { DL.busy = false; }
}
async function dlInstall() { try { await dlPost('/api/dl/install'); dlPoll(); } catch (e) { dlSay(e.message); } }
function dlShow(on) { DL.on = on; if (on) { dlPoll(); setTimeout(() => $('#dl-links').focus(), 50); } }
async function dlPoll() {
  clearTimeout(DL.timer); let s; try { s = await (await fetch('/api/dl/state?rev=' + DL.rev)).json(); } catch (e) { DL.timer = setTimeout(dlPoll, 1500); return; }
  if (s.rev < DL.rev) { DL.jobs = {}; $('#dl-list').textContent = ''; DL.rev = 0; DL.timer = setTimeout(dlPoll, 50); return; }
  DL.rev = s.rev; DL.info = s; DL.order = s.order;
  for (const j of s.jobs) { const old = DL.jobs[j.id], tiles = old && !(old.phase !== j.phase && j.phase === 'wait') ? old.tiles : []; for (const [i, state, pct, error, title, file] of j.tiles) tiles[i] = { state, pct, error, title, file, fresh: true }; j.tiles = tiles; DL.jobs[j.id] = j; dlPaint(j); if (old && dlLive(old) && !dlLive(j)) dlEnded(j); }
  for (const id of Object.keys(DL.jobs)) if (!s.order.includes(id)) { delete DL.jobs[id]; delete DL.sel[id]; const el = document.getElementById('dlj-' + id); if (el) el.remove(); }
  dlFrame(s); const work = Object.values(DL.jobs).some(dlLive) || (s.install && !s.install.done);
  if (DL.on || work) DL.timer = setTimeout(dlPoll, work ? 350 : 2500);
}
function dlFrame(s) {
  $('#dl-folder').textContent = s.folder; const ins = s.install, going = ins && !ins.done;
  $('#dl-setup').classList.toggle('hidden', s.installed && !going); $('#dl-install').classList.toggle('hidden', !!going); $('#dl-setbar').classList.toggle('hidden', !going);
  if (going) { $('#dl-setbar i').style.width = Math.round(ins.p * 100) + '%'; } if (ins && ins.done && ins.error && !DL.insTold) { DL.insTold = true; dlSay(ins.error); } if (going) DL.insTold = false;
  $('#dl-empty').classList.toggle('hidden', !!s.order.length); $('#dl-igt').textContent = s.login ? 'Instagram: logged in' : 'Instagram profiles need a login'; $('#dl-igb').textContent = s.login ? 'Log out' : 'Log in';
}
const dlLone = j => !j.many && !dlLive(j) && j.tiles[0] && j.tiles[0].state === 'fail' ? j.tiles[0] : null;
function dlLine(j) {
  const c = j.counts, done = c.done || 0, fail = c.fail || 0, total = j.found - (c.skip || 0);
  if (j.phase === 'wait') return DL.info.installed ? 'Waiting for its turn' : 'Waiting for the download engine';
  if (j.phase === 'start') return 'Starting'; if (j.error) return j.error; if (dlLone(j)) return dlLone(j).error || 'Download failed';
  const bits = []; if (j.many) { if (total || dlLive(j)) bits.push(`${done} ${'of'} ${total}${dlLive(j) && j.listing ? '+' : ''}`); if (j.already) bits.push(`${j.already} ${'from before'}`); if (j.photos && j.opts.what === 'video') bits.push(`${j.photos} ${'photo posts skipped'}`); }
  if (fail) bits.push(`${fail} ${'failed'}`);
  if (dlLive(j)) { if (j.note) bits.push(j.note); if (j.bytes) bits.push(dlSize(j.bytes)); if (j.speed > 5e4) bits.push((j.speed / 1e6).toFixed(1) + ' MB/s'); }
  else { if (j.phase === 'stopped') bits.unshift('Stopped'); else if (j.many && !total) bits.unshift(j.already ? 'Nothing new since last time' : 'Nothing to download here'); else bits.unshift('Finished'); if (j.bytes) bits.push(dlSize(j.bytes)); }
  return bits.join(' · ');
}
const dlFiles = j => { const sel = DL.sel[j.id]; return j.tiles.filter((t, i) => t && t.state === 'done' && t.file && (!sel || !sel.size || sel.has(i))); };
function dlPaint(j) {
  let el = document.getElementById('dlj-' + j.id);
  if (!el) { el = document.createElement('div'); el.id = 'dlj-' + j.id; el.className = 'dl-job'; el.dataset.id = j.id; el.innerHTML = '<div class="dl-pic"></div><div class="dl-t nm"></div><div class="dl-b"></div><div class="dl-s"></div><div class="dl-p"><i></i></div><div class="dl-g"></div>'; $('#dl-list').prepend(el); }
  const live = dlLive(j), over = !live, q = k => el.querySelector(k); el.classList.toggle('many', !!j.many); el.classList.toggle('over', over);
  q('.dl-t').textContent = j.title || j.url; q('.dl-t').title = j.url; q('.dl-s').textContent = dlLine(j); q('.dl-s').classList.toggle('bad', !!j.error || !!dlLone(j));
  const n = j.tiles.filter(t => t && t.state !== 'skip').length, sum = j.tiles.reduce((a, t) => a + (t && t.state !== 'skip' ? (t.state === 'done' || t.state === 'fail' ? 100 : t.pct || 0) : 0), 0); q('.dl-p i').style.width = (n ? sum / n : 0).toFixed(1) + '%';
  const files = dlFiles(j), can = files.length > 0, sel = DL.sel[j.id] && DL.sel[j.id].size, sound = j.opts.what === 'audio', sig = [live, can, files.length, sel, j.need, j.phase, I18N.lang].join();
  if (el._sig !== sig) { el._sig = sig;
    q('.dl-b').innerHTML = (j.need === 'instagram' ? '<button class="btn sm primary" data-a="login">Log in to Instagram</button>' : '') + (live ? '<button class="btn sm" data-a="stop">Stop</button>' : '') +
      (can ? `${sound ? '' : `<button class="btn sm" data-a="bs" title="Into Beat Sync's clip bin">${j.many ? `${sel || files.length} ${'to Beat Sync'}` : 'To Beat Sync'}</button>`}<button class="btn sm" data-a="tl" title="Into the Timeline's project">${j.many ? `${sel || files.length} ${'to Timeline'}` : 'To Timeline'}</button>` : '') +
      (can ? '<button class="btn sm" data-a="open">Open folder</button>' : '') + (over && (j.phase !== 'done' || j.counts.fail || j.many) ? `<button class="btn sm" data-a="again">${j.phase === 'done' && !j.counts.fail ? 'Look for new ones' : 'Try again'}</button>` : '') + (over ? '<button class="btn sm" data-a="remove" title="Take it off this list. The files stay.">&#10005;</button>' : ''); }
  if (!j.many) { const t = j.tiles[0]; if (t && t.state === 'done' && !el._pic) { el._pic = true; const p = q('.dl-pic'); if (sound) p.textContent = (t.file.split('.').pop() || '').toUpperCase(); else p.style.backgroundImage = `url('/api/dl/${j.id}/thumb/0')`; } return; }
  const g = q('.dl-g'); if (!j.tiles.length && g.children.length) g.textContent = '';
  j.tiles.forEach((t, i) => { if (!t || !t.fresh) return; t.fresh = false; let c = g.children[i];
    while (!c) { const b = document.createElement('button'); b.type = 'button'; b.className = 'dl-c'; b.innerHTML = '<i></i><span class="nm"></span>'; g.append(b); c = g.children[i]; }
    const s = DL.sel[j.id]; c.className = 'dl-c ' + t.state + (s && s.has(i) ? ' sel' : ''); c.dataset.i = i; c.firstChild.style.height = (t.pct || 0) + '%'; c.title = t.state === 'fail' ? t.error : t.title; c.lastChild.textContent = t.title;
    if (t.state === 'done' && !c._p) { c._p = true; if (sound) c.lastChild.style.display = 'block'; else (DL.see || (DL.see = new IntersectionObserver(es => { for (const e of es) if (e.isIntersecting) { DL.see.unobserve(e.target); e.target.style.backgroundImage = `url('${e.target._u}')`; } }, { rootMargin: '200px' }))), c._u = `/api/dl/${j.id}/thumb/${i}`, !sound && DL.see.observe(c); } });
}
function dlEnded(j) { if (DL.on) return; const n = (j.counts.done || 0); if (dlLone(j)) toast(`Download failed: ${esc(dlLone(j).error || '')}`, 'bad'); else if (j.phase === 'done' && n) toast(`${'Download finished'}: <b class="nm">${esc(j.title || '')}</b>`, 'ok'); else if (j.phase === 'error') toast(`${'Download failed'}: ${esc(j.error || '')}`, 'bad'); }
function dlSend(j, to) {
  const L = dlFiles(j).map(t => ({ name: t.file.split(/[\\/]/).pop(), localPath: t.file, type: '', size: 0 })); if (!L.length) return;
  if (to === 'tl') { tlImport(L); toast(L.length === 1 ? 'Added to the Timeline’s project.' : `${L.length} ${'files added to the Timeline’s project.'}`, 'ok'); }
  else { const ok = L.filter(isVideo); ok.forEach(addToBin); refreshClipUI(); toast(ok.length === 1 ? 'Added to Beat Sync’s clip bin.' : `${ok.length} ${'clips added to Beat Sync’s bin.'}`, 'ok'); }
}
async function dlLogin() { try { await dlPost('/api/dl/login'); dlSay(''); toast('Log in on Instagram’s own page. The window closes by itself.', 'ok'); DL.on && dlPoll(); } catch (e) { dlSay(e.message); } }
$('#dl-list').addEventListener('click', async e => {
  const el = e.target.closest('.dl-job'), j = el && DL.jobs[el.dataset.id]; if (!j) return; const a = e.target.closest('[data-a]'), c = e.target.closest('.dl-c.done');
  if (c) { const i = +c.dataset.i, s = DL.sel[j.id] || (DL.sel[j.id] = new Set()); if (s.has(i)) s.delete(i); else s.add(i); c.classList.toggle('sel', s.has(i)); dlPaint(j); return; }
  if (!a) { if (e.target.closest('.dl-pic') && j.tiles[0] && j.tiles[0].file) dlPost(`/api/dl/${j.id}/open`, { i: 0 }).catch(x => dlSay(x.message)); return; }
  const k = a.dataset.a; if (k === 'bs' || k === 'tl') return dlSend(j, k); if (k === 'login') return dlLogin();
  try { if (k === 'again') { const g = el.querySelector('.dl-g'); g.textContent = ''; el._pic = false; delete DL.sel[j.id]; j.tiles = []; } await dlPost(`/api/dl/${j.id}/${k}`, {}); dlPoll(); } catch (x) { dlSay(x.message); }
});
$('#dl-list').addEventListener('dblclick', e => { const c = e.target.closest('.dl-c.done'), el = c && c.closest('.dl-job'); if (c) dlPost(`/api/dl/${el.dataset.id}/open`, { i: +c.dataset.i }).catch(x => dlSay(x.message)); });
$('#dl-go').onclick = dlGo; $('#dl-install').onclick = dlInstall; $('#dl-what').onchange = dlOptPaint; $('#dl-kind').onclick = e => { const b = e.target.closest('button'); if (b) { $('#dl-what').value = b.dataset.v; dlOptPaint(); } };
$('#dl-links').addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); dlGo(); } });
$('#dl-links').addEventListener('input', e => { const t = e.target; t.rows = clamp(t.value.split('\n').length, 1, 6); dlSay(''); });
document.querySelector('.dl-opts').addEventListener('keydown', e => e.stopPropagation());
$('#dl-folder').onclick = async () => { try { if (DL.info.window) { const j = await dlPost('/api/dl/folder', { pick: true }); $('#dl-folder').textContent = j.folder; } else dlFolderType(); } catch (e) { dlSay(e.message); } };
function dlFolderType() {
  const b = $('#dl-folder'), i = document.createElement('input'); i.className = 'txt'; i.value = DL.info.folder || ''; i.spellcheck = false; i.style.width = '100%'; b.after(i); b.classList.add('hidden'); i.focus(); i.select(); let shut = false;
  const end = async ok => { if (shut) return; shut = true; i.remove(); b.classList.remove('hidden'); if (!ok || i.value.trim() === DL.info.folder) return; try { const j = await dlPost('/api/dl/folder', { path: i.value }); DL.info.folder = j.folder; b.textContent = j.folder; dlSay(''); } catch (e) { dlSay(e.message); } };
  i.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') end(true); else if (e.key === 'Escape') end(false); }); i.addEventListener('blur', () => end(true));
}
$('#dl-openf').onclick = () => dlPost('/api/dl/openfolder').catch(e => dlSay(e.message));
$('#dl-igb').onclick = async () => { if (DL.info.login) { await dlPost('/api/dl/logout'); dlPoll(); } else dlLogin(); };
try { const o = JSON.parse(localStorage.getItem('kiru.dl') || '{}'); for (const k of ['what', 'quality', 'box', 'audio']) if (o[k] && [...$('#dl-' + k).options].some(x => x.value === o[k])) $('#dl-' + k).value = o[k]; $('#dl-h264').checked = o.codec === 'h264'; } catch (e) {}
dlOptPaint();
