/* =====================================================================================
   RENDER QUEUE: Beat Sync edits + Timeline sequences, rendered one after another into Exports/
   ===================================================================================== */
const Q = { items: [], running: false, timer: 0, add: null, seen: {}, mine: new Set() };
function qPaint() {
  { const cur = Q.items.find(q => q.status === 'rendering'), left = Q.items.filter(q => q.status === 'waiting').length;       // the background-export chip in the top bar
    $('#bg-chip').classList.toggle('hidden', !(Q.running && cur));
    if (cur) { const pc = Math.round(cur.progress * 100); $('#bg-chip-t').textContent = `Exporting ${cur.name.length > 22 ? cur.name.slice(0, 20) + '\u2026' : cur.name} \u00b7 ${pc}%` + (left ? ` \u00b7 +${left}` : ''); $('#bg-chip-b').style.width = pc + '%'; }
    for (const q of Q.items) { const was = Q.seen[q.id]; Q.seen[q.id] = q.status;         // tell when one of this window's background exports ends
      if (!Q.mine.has(q.id) || was === q.status || !was) continue;
      if (q.status === 'done') { Q.mine.delete(q.id); toast(`Background export finished: <b>${esc(q.name)}</b> is in your <b>Exports</b> folder. <button class="btn sm" id="bg-open">Open the folder</button>`, 'ok'); const b = $('#bg-open'); if (b) b.onclick = () => fetch('/api/queue/open', { method: 'POST' }); }
      else if (q.status === 'error') { Q.mine.delete(q.id); toast(`Background export failed: <b>${esc(q.name)}</b>. ${esc(q.error || '')} (Open <b>Queue</b> to try it again.)`, 'bad'); } } }
  const waiting = Q.items.filter(q => q.status === 'waiting' || q.status === 'rendering').length;
  $('#q-badge').textContent = waiting || '';
  $('#btn-queue').classList.toggle('run', Q.running);
  $('#q-start').classList.toggle('hidden', Q.running); $('#q-stop').classList.toggle('hidden', !Q.running);
  $('#q-start').disabled = !Q.items.some(q => q.status === 'waiting');
  const L = { waiting: 'Waiting', rendering: 'Rendering', done: 'Done', error: 'Failed', cancelled: 'Stopped' };
  $('#q-list').innerHTML = Q.items.length ? Q.items.map((q, i) => `<div class="q-item" data-q="${q.id}">
      <span class="qk">${q.kind === 'beat' ? 'Beat Sync' : 'Timeline'}</span><span class="qn" title="${esc(q.name)}">${i + 1}. ${esc(q.name)}.mp4</span>
      <span class="qa"><span class="qs ${q.status}">${L[q.status] || q.status}${q.status === 'rendering' ? ' ' + Math.round(q.progress * 100) + '%' : q.status === 'done' && q.secs ? ' · ' + Math.round(q.secs) + 's' : ''}</span>
        ${q.status === 'error' || q.status === 'cancelled' || q.status === 'done' ? `<button class="btn sm" data-qa="retry" title="Render it again">&#8635;</button>` : ''}
        ${q.status !== 'rendering' ? `<button class="btn sm" data-qa="del" title="Remove from the queue">&#10005;</button>` : ''}</span>
      <span class="qbar"><i style="width:${Math.round(q.progress * 100)}%"></i></span>
      ${q.error ? `<span class="qe">${esc(q.error)}</span>` : ''}${q.file ? `<span class="qf" title="${esc(q.file)}">&#128190; ${esc(q.file)}</span>` : ''}</div>`).join('')
    : '<div class="q-empty">The queue is empty. Use <b>&#65291; Add to Queue</b> in the Export step.</div>';
}
async function qRefresh() {
  clearTimeout(Q.timer);
  try { const j = await fetch('/api/queue').then(r => r.json()); Q.items = j.items || []; Q.running = !!j.running; Q.folder = j.folder; } catch (e) {}
  qPaint();
  if (Q.running || !$('#q-modal').classList.contains('hidden')) Q.timer = setTimeout(qRefresh, Q.running ? 1000 : 2500);
}
const qMsg = t => { $('#q-msg').textContent = t || ''; };
$('#btn-queue').onclick = () => { $('#q-modal').classList.remove('hidden'); qMsg(''); qRefresh(); };
$('#q-close').onclick = () => $('#q-modal').classList.add('hidden');
$('#q-modal').addEventListener('click', e => { if (e.target.id === 'q-modal') $('#q-modal').classList.add('hidden'); });
$('#q-start').onclick = async () => { const r = await fetch('/api/queue/start', { method: 'POST' }), j = await r.json(); qMsg(r.ok ? 'Rendering… you can close this and keep working (renders run one at a time).' : j.error); qRefresh(); };
$('#q-stop').onclick = async () => { await fetch('/api/queue/stop', { method: 'POST' }); qMsg('Stopped. The video that was rendering goes back to Waiting.'); qRefresh(); };
$('#q-clear').onclick = async () => { await fetch('/api/queue/clear', { method: 'POST' }); qRefresh(); };
$('#q-open').onclick = async () => { const r = await fetch('/api/queue/open', { method: 'POST' }), j = await r.json(); qMsg(r.ok ? 'Exports folder: ' + j.folder : j.error); };
$('#q-list').addEventListener('click', async e => {
  const b = e.target.closest('[data-qa]'), it = e.target.closest('[data-q]'); if (!b || !it) return;
  const id = it.dataset.q;
  if (b.dataset.qa === 'del') { const r = await fetch('/api/queue/' + id, { method: 'DELETE' }); if (!r.ok) qMsg((await r.json()).error); }
  else await fetch(`/api/queue/${id}/retry`, { method: 'POST' });
  qRefresh();
});
/* Export in Background: the edit, exactly as it is now, goes into the queue and the queue starts at once. Nothing blocks the window. */
async function bgExport(kind, plan, name, say) {
  try {
    const r = await fetch('/api/queue', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind, plan, name }) }), j = await r.json(); if (!r.ok) throw new Error(j.error);
    Q.mine.add(j.id); Q.seen[j.id] = 'waiting';
    const s = await fetch('/api/queue/start', { method: 'POST' }), sj = await s.json().catch(() => ({}));
    toast(s.ok ? `<b>${esc(name)}</b> is exporting in the background. Keep editing, or open another project: the video is saved into the <b>Exports</b> folder, and the top bar shows how far it is.`
      : `<b>${esc(name)}</b> is in the Export Queue, but it could not start yet: ${esc(sj.error || '')}`, s.ok ? 'ok' : 'bad');
    Q.running = Q.running || s.ok; qRefresh();
  } catch (e) { say('Can\u2019t export it yet: ' + e.message); }
}
$('#bg-chip').onclick = () => $('#btn-queue').click();
$('#rd-bg').onclick = async () => { pause(); await fontsReady(); let plan; try { plan = bsPlan(); } catch (e) { $('#rd-note').textContent = 'Can\u2019t export it yet: ' + e.message; return; }
  bgExport('beat', plan, `${(S.song && S.song.name || 'edit').replace(/\.[^.]+$/, '').slice(0, 50)}_${qStamp()}`, t => { $('#rd-note').textContent = t; }); };
function qStamp() { const d = new Date(), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`; }
function qAsk(kind, plan, name, note) {
  Q.add = { kind, plan };
  $('#qa-name').value = name; $('#qa-note').innerHTML = note; $('#qa-err').textContent = '';
  $('#qa-modal').classList.remove('hidden'); $('#qa-name').focus(); $('#qa-name').select();
}
$('#qa-cancel').onclick = () => { $('#qa-modal').classList.add('hidden'); Q.add = null; };
$('#qa-ok').onclick = async () => {
  if (!Q.add) return;
  const btn = $('#qa-ok'); btn.disabled = true;
  try {
    const r = await fetch('/api/queue', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...Q.add, name: $('#qa-name').value.trim() }) });
    const j = await r.json(); if (!r.ok) throw new Error(j.error);
    $('#qa-modal').classList.add('hidden');
    const t = `Added to the Export Queue (${j.count} waiting). Open Queue in the left bar to start it.`;
    if (Q.add.kind === 'beat') $('#rd-note').textContent = t; else tlMsg(t);
    Q.add = null; qRefresh();
  } catch (e) { $('#qa-err').textContent = e.message; }
  btn.disabled = false;
};
$('#rd-queue').onclick = async () => {
  pause(); await fontsReady();
  let plan; try { plan = bsPlan(); } catch (e) { $('#rd-note').textContent = 'Can’t add it yet: ' + e.message; return; }
  const base = (S.song && S.song.name || 'edit').replace(/\.[^.]+$/, '').slice(0, 50);
  qAsk('beat', plan, `${base}_${qStamp()}`, `This Beat Sync edit is saved into the queue <b>exactly as it is now</b> (${OW}×${OH}). Changes you make afterwards don’t touch it.`);
};
qRefresh();

const visible = el => { if (!el || !el.getClientRects().length) return false; for (let e = el; e && e !== document.body; e = e.parentElement) { const cs = getComputedStyle(e); if (cs.display === 'none' || cs.visibility === 'hidden') return false; } return true; };
