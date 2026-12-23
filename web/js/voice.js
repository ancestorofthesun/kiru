/* ============================================================ Voice: text to speech + captions
   One panel (#vo-ui) that lives in three places: the Voice page, Beat Sync > Clips > Voice, and the Timeline's Voice tab.
   It is moved into whichever of the three is on screen (vxSync), so its state - engine, voice, script - is the same everywhere.
   A generated take is an ordinary .wav in Voiceovers/; speed and pitch are applied to the take afterwards (no new speech). */
const VX = { ctx: 'page', engines: [], eng: 'kokoro', voices: [], q: '', pick: {}, speed: 1, pitch: 0, vol: 100, cap: { on: true, mode: 'phrase', look: 'clean' }, style: '', lang: 'Auto',
  takes: [], saved: [], job: null, busy: false, el: null, playing: '', more: false, ready: false, bsTab: 'cuts', langs: ['Auto'], poll: 0, lead: 0.03 };
const vxSave = () => { try { localStorage.setItem('kiru.voice', JSON.stringify({ eng: VX.eng, pick: VX.pick, speed: VX.speed, pitch: VX.pitch, vol: VX.vol, cap: VX.cap, lang: VX.lang,
  takes: VX.takes.slice(0, 30).map(t => ({ take: t.take, speed: t.speed, pitch: t.pitch, name: t.name, text: t.text, voiceName: t.voiceName, duration: t.duration })) })); } catch (e) {} };
try { const p = JSON.parse(localStorage.getItem('kiru.voice') || '{}'); for (const k of ['eng', 'pick', 'speed', 'pitch', 'vol', 'lang']) if (p[k] != null) VX[k] = p[k];
  if (p.cap) Object.assign(VX.cap, p.cap); if (Array.isArray(p.takes)) VX.takes = p.takes.filter(t => t && t.take); } catch (e) {}
const vxJ = async (url, body) => { const r = await fetch(url, body === undefined ? undefined : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'The voice engine did not answer.'); return j; };
async function vxJob(url, body, onTick) {
  const j = await vxJob0(url, body); VX.job = j;
  for (;;) { const s = await vxJ('/api/tts/job/' + j); if (onTick) onTick(s);
    if (s.status === 'done') { VX.job = null; return s.result; } if (s.status === 'error') { VX.job = null; throw new Error(s.error || 'failed'); }
    await new Promise(r => setTimeout(r, 250)); }
}
const vxJob0 = async (url, body) => (await vxJ(url, body)).job;
const vxEng = () => VX.engines.find(e => e.id === VX.eng) || VX.engines[0] || { id: 'kokoro', state: 'download', name: 'Kokoro' };
/* which of the three places shows the panel right now */
function vxSync() {
  const b = document.body.classList, ctx = b.contains('voice') ? 'page' : b.contains('tl') ? (TL.rtab === 'voice' ? 'tl' : '') : !b.contains('alt') && S.phase === 'clips' && VX.bsTab === 'voice' ? 'bs' : '';
  if (!ctx) return;
  const host = $('#vo-host-' + ctx), ui = $('#vo-ui'); if (ui.parentNode !== host) host.appendChild(ui);
  VX.ctx = ctx; if (!VX.ready) { VX.ready = true; vxInit(); } vxPaintCtx();
}
async function vxInit() {
  $('#vo-text').value = VX.text || ''; vxPaintSliders(); $('#vo-cap-on').checked = VX.cap.on; $('#vo-cap-mode').value = VX.cap.mode; $('#vo-cap-look').value = VX.cap.look;
  try { const c = await vxJ('/api/tts/config'); VX.saved = c.saved || []; } catch (e) {}
  await vxEngines(); vxLoadVoices(); vxPaintTakes();
}
async function vxEngines() {
  try { const j = await vxJ('/api/tts/engines'); VX.engines = j.engines; VX.langs = j.langs || ['Auto']; VX.previewText = j.preview; } catch (e) { VX.engines = []; }
  if (!VX.engines.some(e => e.id === VX.eng)) VX.eng = (VX.engines[0] || { id: 'kokoro' }).id;
  vxPaintEng();
  clearTimeout(VX.poll); if (VX.engines.some(e => e.state === 'installing')) VX.poll = setTimeout(async () => { const was = vxEng().state; await vxEngines(); if (was === 'installing' && vxEng().state === 'ready') vxLoadVoices(); }, 1000);
}
function vxPaintEng() {
  $('#vo-eng').innerHTML = VX.engines.map(e => `<button data-e="${e.id}" class="${e.id === VX.eng ? 'on' : ''}" title="${esc(e.blurb || '')}"><i class="${e.state === 'ready' ? 'ready' : e.state === 'installing' ? 'busy' : ''}"></i>${esc(e.name)}</button>`).join('') ||
    '<span class="vo-err">The voice engine did not answer. Restart Kiru.</span>';
  const e = vxEng(), c = $('#vo-engcard'); let h = `<div>${esc(e.blurb || '')}</div>`;
  if (e.state === 'missing') h += `<div class="vo-err">${esc(e.note)}</div>`;
  else if (e.state === 'download') h += `<div class="row"><button class="btn sm primary" id="vo-dl">${e.id === 'qwen' ? 'Install' : 'Download'} (${esc(e.size)})</button><span class="sub">${e.id === 'qwen' ? 'Needs the internet once. Python, PyTorch and the model are kept next to Kiru.' : 'Needs the internet once. After that it works offline.'}</span></div>` +
    (e.error ? `<div class="vo-err">${esc(e.error)}</div>` : '') + (e.id === 'qwen' && e.error ? '<button class="link" id="vo-log">show the install log</button>' : '');
  else if (e.state === 'installing') h += `<div class="vo-bar"><i style="width:${Math.round((e.progress || 0) * 100)}%"></i></div><div class="row"><span class="sub" style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${Math.round((e.progress || 0) * 100)}% &middot; ${esc(e.note || '')}</span><button class="btn sm" id="vo-dlx">Cancel</button></div>`;
  else if (e.kind === 'cloud') h += `<div class="row"><input id="vo-key" type="password" autocomplete="off" spellcheck="false" placeholder="${e.state === 'ready' ? 'Key saved: ' + esc(e.key) + ' (paste a new one to change it)' : 'Paste your API key'}"><button class="btn sm${e.state === 'ready' ? '' : ' primary'}" id="vo-keysave">Save</button><a class="btn sm" target="_blank" rel="noopener" href="${e.id === 'fish' ? 'https://fish.audio/developers/' : 'https://aistudio.google.com/apikey'}" title="Opens the page where you make your own free key">Get a free key</a></div>` +
    `<div class="sub">${e.id === 'fish' ? 'Free key: sign up at <b>fish.audio</b>, then open <b>API</b> in your account. No card needed.' : 'Free key: open <b>aistudio.google.com</b>, click <b>Get API key</b>. No card needed.'} The key stays on this PC. Your script is sent to ${esc(e.name)} to be spoken.</div>`;
  else if (e.note) h += `<div class="sub">${esc(e.note)}</div>`;
  if (e.id === 'fish' && e.state === 'ready') h += `<div class="row"><span class="sub">Show</span><div class="seg mini" id="vo-scope">${[['popular', 'Community library'], ['official', 'Fish Audio voices'], ['mine', 'My voices']].map(x => `<button data-s="${x[0]}" class="${(VX.scope || 'popular') === x[0] ? 'on' : ''}">${x[1]}</button>`).join('')}</div></div>` +
    `<div class="row"><span class="sub">Model</span><select id="vo-fmodel" title="s2.1-pro-free is the free model. The others use your Fish Audio credit.">${['s2.1-pro-free', 's2.1-pro', 's2-pro'].map(m => `<option${m === e.model ? ' selected' : ''}>${m}</option>`).join('')}</select></div>`;
  c.innerHTML = h;
  $('#vo-style-row').classList.toggle('hidden', !(e.id === 'gemini' || e.id === 'fish' || (e.id === 'qwen' && e.tier >= 2)));
  vxPaintExtra(); vxPaintGo();
}
$('#vo-eng').onclick = ev => { const b = ev.target.closest('button'); if (!b) return; VX.eng = b.dataset.e; VX.q = ''; $('#vo-q').value = ''; vxSave(); vxPaintEng(); vxLoadVoices(); };
$('#vo-engcard').onkeydown = ev => { if (ev.key === 'Enter' && ev.target.id === 'vo-key') { ev.preventDefault(); $('#vo-keysave').click(); } };
$('#vo-engcard').onchange = async ev => { if (ev.target.id === 'vo-fmodel') { try { await vxJ('/api/tts/config', { fish_model: ev.target.value }); await vxEngines(); } catch (x) { toast(esc(x.message), 'bad'); } } };
$('#vo-engcard').onclick = async ev => {
  const sc = ev.target.closest('#vo-scope button'); if (sc) { VX.scope = sc.dataset.s; delete VX.pick.fish; vxPaintEng(); vxLoadVoices(); return; }
  const id = ev.target.id, e = vxEng();
  try {
    if (id === 'vo-dl') { await vxJ('/api/tts/install/' + e.id, {}); await vxEngines(); }
    else if (id === 'vo-dlx') { await vxJ('/api/tts/install/' + e.id, { cancel: true }); setTimeout(vxEngines, 600); }
    else if (id === 'vo-log') { const j = await vxJ('/api/tts/install/' + e.id + '/log'); const w = document.createElement('pre'); w.className = 'sub'; w.style.cssText = 'max-height:160px;overflow:auto;white-space:pre-wrap;margin:0'; w.textContent = (j.log || []).join('\n') || 'nothing yet'; ev.target.replaceWith(w); }
    else if (id === 'vo-keysave') { const k = $('#vo-key').value.trim(); if (!k) { toast('Paste the key first.', 'bad'); return; } await vxJ('/api/tts/config', { [e.id]: k }); toast(`<b>${esc(e.name)}</b> key saved on this PC.`, 'ok'); await vxEngines(); vxLoadVoices(); }
  } catch (x) { toast(esc(x.message), 'bad'); }
};
/* ---- the voice list */
let vxQt = 0;
$('#vo-q').oninput = e => { VX.q = e.target.value; clearTimeout(vxQt); vxQt = setTimeout(vxLoadVoices, VX.eng === 'fish' ? 450 : 120); };
async function vxLoadVoices() {
  const e = vxEng(), L = $('#vo-list'), my = ++vxLoadVoices.n;
  if (e.state !== 'ready') { VX.voices = []; L.innerHTML = `<div class="vo-empty">${e.state === 'needkey' ? 'Save your key above to see the voices.' : e.state === 'installing' ? 'The voices show up when the download is done.' : 'Download the engine above to see its voices.'}</div>`; $('#vo-count').textContent = ''; return; }
  if (e.id === 'fish') L.innerHTML = '<div class="vo-empty">Searching Fish Audio&hellip;</div>';
  let j; try { j = await vxJ('/api/tts/voices?engine=' + e.id + '&q=' + encodeURIComponent(VX.q.trim()) + (e.id === 'fish' ? '&scope=' + (VX.scope || 'popular') : '')); } catch (x) { j = { voices: [], error: x.message }; }
  if (my !== vxLoadVoices.n) return;
  VX.voices = j.voices || [];
  if (j.error) { L.innerHTML = `<div class="vo-empty vo-err">${esc(j.error)}</div>`; $('#vo-count').textContent = ''; return; }
  if (!VX.pick[e.id] && VX.voices[0] && !VX.q) VX.pick[e.id] = { id: VX.voices[0].id, name: VX.voices[0].name };
  vxPaintVoices();
}
vxLoadVoices.n = 0;
function vxPaintVoices() {
  const e = vxEng(), cur = (VX.pick[e.id] || {}).id;
  $('#vo-count').textContent = VX.voices.length ? VX.voices.length + (e.id === 'fish' ? ' found' : ' voices') : '';
  $('#vo-list').innerHTML = VX.voices.map((v, i) => `<div class="vo-v${v.id === cur ? ' on' : ''}" data-i="${i}"><button class="pl${VX.playing === e.id + '|' + v.id ? ' busy' : ''}" title="Hear this voice">${VX.playing === e.id + '|' + v.id ? '&#9632;' : '&#9654;'}</button>` +
    `<span class="nm"><b>${esc(v.name)}</b>${v.desc ? `<span>${esc(v.desc)}</span>` : ''}</span><span class="tg">${(v.tags || []).slice(0, 2).map(t => `<span>${esc(t)}</span>`).join('')}</span>` +
    `${v.saved || v.clone ? '<button class="x" title="Remove this saved voice">&#10005;</button>' : ''}</div>`).join('') ||
    `<div class="vo-empty">No voice matches &ldquo;${esc(VX.q)}&rdquo;.</div>`;
  vxBlendFill(); vxPaintGo();
}
$('#vo-list').onclick = async ev => {
  const row = ev.target.closest('.vo-v'); if (!row) return; const v = VX.voices[+row.dataset.i], e = vxEng(); if (!v) return;
  if (ev.target.closest('.x')) {
    try { if (v.clone) { const fd = new FormData(); fd.append('delete', v.id.slice(6)); await fetch('/api/tts/clone', { method: 'POST', body: fd }); }
      else { VX.saved = VX.saved.filter(s => s.id !== v.id); await vxJ('/api/tts/config', { saved: VX.saved }); }
      if ((VX.pick[e.id] || {}).id === v.id) delete VX.pick[e.id]; vxLoadVoices(); } catch (x) { toast(esc(x.message), 'bad'); }
    return; }
  VX.pick[e.id] = { id: v.id, name: v.name }; vxSave();
  if (ev.target.closest('.pl')) vxPreview(v); else vxPaintVoices();
};
function vxStop() { if (VX.el) { try { VX.el.pause(); } catch (e) {} VX.el = null; } VX.playing = ''; }
function vxPlayUrl(url, key, done) {
  vxStop(); const a = new Audio(url); VX.el = a; VX.playing = key; a.volume = clamp(VX.vol / 100, 0, 1);
  a.onended = a.onerror = () => { if (VX.el === a) { VX.el = null; VX.playing = ''; if (done) done(); } };
  a.play().catch(() => { if (VX.el === a) { VX.el = null; VX.playing = ''; if (done) done(); } });
}
async function vxPreview(v) {
  const e = vxEng(), key = e.id + '|' + v.id;
  if (VX.playing === key) { vxStop(); vxPaintVoices(); return; }
  vxStop(); VX.playing = key; vxPaintVoices();
  try { const url = v.sample || (await vxJob('/api/tts/preview', { engine: e.id, voice: v.id, style: e.id === 'gemini' ? '' : undefined })).url;
    if (VX.playing !== key) return; vxPlayUrl(url, key, vxPaintVoices); vxPaintVoices();
  } catch (x) { VX.playing = ''; vxPaintVoices(); toast('Could not play that voice: ' + esc(x.message), 'bad'); }
}
/* ---- make your own voices: a blend (Kokoro), a described voice or a cloned one (Qwen3-TTS) */
function vxPaintExtra() {
  const e = vxEng(), X = $('#vo-extra'); if (e.state !== 'ready') { X.innerHTML = ''; return; }
  if (e.id === 'kokoro') X.innerHTML = `<details id="vo-x-blend"><summary>Blend two voices into a new one</summary><div class="row"><select id="vo-ba"></select><select id="vo-bb"></select></div>
    <div class="row"><span class="sub">more of the first</span><input type="range" id="vo-bm" min="10" max="90" step="5" value="50" style="flex:1"><span class="sub">more of the second</span></div>
    <div class="row"><input type="text" id="vo-bn" maxlength="40" placeholder="Name it" style="flex:1"><button class="btn sm" id="vo-btry">Hear it</button><button class="btn sm primary" id="vo-bsave">Save voice</button></div></details>`;
  else if (e.id === 'qwen') X.innerHTML = `<div class="row" style="margin:0"><span class="sub">Language</span><select id="vo-lang">${VX.langs.map(l => `<option${l === VX.lang ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></div>` +
    (e.tier >= 2 ? `<details id="vo-x-design"><summary>Design a voice from a description</summary><textarea id="vo-dd" maxlength="380" placeholder="Example: a teenage anime hero, bright and energetic, slightly raspy, speaks fast"></textarea>
    <div class="row"><input type="text" id="vo-dn" maxlength="40" placeholder="Name it" style="flex:1"><button class="btn sm" id="vo-dtry">Hear it</button><button class="btn sm primary" id="vo-dsave">Save voice</button></div></details>` : '') +
    `<details id="vo-x-clone"><summary>Clone a voice from a clip</summary><div class="sub" style="margin-top:6px">5 to 30 seconds of one person speaking, no music. Only use a voice you have the right to use.</div>
    <div class="row"><input type="file" id="vo-cf" accept="audio/*,video/*" style="flex:1;min-width:0"></div><div class="row"><input type="text" id="vo-cn" maxlength="40" placeholder="Name it" style="flex:1"></div>
    <div class="row"><input type="text" id="vo-ct" maxlength="600" placeholder="What is said in the clip (optional, improves the match)" style="flex:1"><button class="btn sm primary" id="vo-csave">Add voice</button></div></details>`;
  else X.innerHTML = '';
  vxBlendFill(); const d = $('#vo-x-blend'); if (d) d.ontoggle = vxBlendFill;
}
function vxBlendFill() {            // the two lists of the blend tool: this engine's own voices (not while a search narrows the list)
  const a = $('#vo-ba'), b = $('#vo-bb'); if (!a || VX.eng !== 'kokoro' || VX.q.trim()) return;
  const vs = VX.voices.filter(v => !v.saved && /^[a-z]{2}_/.test(v.id)); if (!vs.length || a.dataset.n === String(vs.length)) return;
  a.innerHTML = b.innerHTML = vs.map(v => `<option value="${esc(v.id)}">${esc(v.name)} (${esc((v.tags || []).join(', '))})</option>`).join(''); a.dataset.n = String(vs.length);
  if (b.options.length > 1) b.selectedIndex = Math.min(b.options.length - 1, 11);
}
$('#vo-extra').onchange = e => { if (e.target.id === 'vo-lang') { VX.lang = e.target.value; vxSave(); } };
$('#vo-extra').onclick = async ev => {
  const id = ev.target.id, e = vxEng(); if (!id) return;
  const saveVoice = async (vid, name) => { VX.saved = VX.saved.filter(s => s.id !== vid).concat([{ id: vid, name, engine: e.id }]); await vxJ('/api/tts/config', { saved: VX.saved }); VX.pick[e.id] = { id: vid, name }; vxSave(); await vxLoadVoices(); toast(`<b>${esc(name)}</b> saved. It is at the top of the list.`, 'ok'); };
  try {
    if (id === 'vo-btry' || id === 'vo-bsave') { const a = $('#vo-ba').value, b = $('#vo-bb').value; if (!a || !b || a === b) { toast('Pick two different voices.', 'bad'); return; }
      const vid = `mix:${a}:${b}:${$('#vo-bm').value}`, name = $('#vo-bn').value.trim() || `${a.slice(3)} + ${b.slice(3)}`;
      if (id === 'vo-btry') await vxPreview({ id: vid, name }); else await saveVoice(vid, name); }
    else if (id === 'vo-dtry' || id === 'vo-dsave') { const d = $('#vo-dd').value.trim().replace(/\s+/g, ' '); if (d.length < 8) { toast('Describe the voice in a sentence first.', 'bad'); return; }
      const vid = 'design:' + d, name = $('#vo-dn').value.trim() || d.split(' ').slice(0, 4).join(' ');
      if (id === 'vo-dtry') await vxPreview({ id: vid, name }); else await saveVoice(vid, name); }
    else if (id === 'vo-csave') { const f = $('#vo-cf').files[0]; if (!f) { toast('Choose a clip first.', 'bad'); return; }
      const fd = new FormData(); fd.append('file', f); fd.append('name', $('#vo-cn').value.trim() || f.name.replace(/\.[^.]+$/, '')); fd.append('text', $('#vo-ct').value.trim());
      const r = await fetch('/api/tts/clone', { method: 'POST', body: fd }), j = await r.json(); if (!r.ok) throw new Error(j.error || 'failed');
      VX.pick[e.id] = { id: j.id, name: j.name }; vxSave(); await vxLoadVoices(); toast(`<b>${esc(j.name)}</b> added. It is at the top of the list.`, 'ok'); }
  } catch (x) { toast(esc(x.message), 'bad'); }
};
/* ---- script, sliders, Generate */
function vxPaintSliders() { $('#vo-speed').value = VX.speed; $('#vo-pitch').value = VX.pitch; $('#vo-vol').value = VX.vol;
  $('#vo-speed-v').textContent = (+VX.speed).toFixed(2) + 'x'; $('#vo-pitch-v').textContent = (VX.pitch > 0 ? '+' : '') + VX.pitch + ' st'; $('#vo-vol-v').textContent = VX.vol + '%'; }
for (const k of ['speed', 'pitch', 'vol']) $('#vo-' + k).oninput = e => { VX[k] = +e.target.value; vxPaintSliders(); vxSave(); if (k === 'vol' && VX.el) VX.el.volume = clamp(VX.vol / 100, 0, 1); };
for (const k of ['speed', 'pitch', 'vol']) $('#vo-' + k).ondblclick = () => { VX[k] = k === 'speed' ? 1 : k === 'pitch' ? 0 : 100; vxPaintSliders(); vxSave(); };
$('#vo-text').oninput = e => { VX.text = e.target.value; vxPaintGo(); };
$('#vo-style').oninput = e => { VX.style = e.target.value; };
$('#vo-cap-on').onchange = e => { VX.cap.on = e.target.checked; vxSave(); };
$('#vo-cap-mode').onchange = e => { VX.cap.mode = e.target.value; vxSave(); }; $('#vo-cap-look').onchange = e => { VX.cap.look = e.target.value; vxSave(); };
function vxPaintGo() {
  const e = vxEng(), p = VX.pick[e.id], n = ($('#vo-text').value || '').trim().length;
  $('#vo-chars').textContent = n ? n + ' characters' : '';
  $('#vo-go').textContent = VX.busy ? 'Generating…' : VX.ctx === 'bs' ? 'Generate → selected cut' : VX.ctx === 'tl' ? 'Generate → playhead' : 'Generate';
  $('#vo-go').disabled = VX.busy || e.state !== 'ready' || !p || !n;
  if (!VX.busy) $('#vo-note').textContent = e.state !== 'ready' ? 'Set up the engine on the left first.' : !p ? 'Pick a voice.' : !n ? '' : `${p.name} · ${e.name}`;
  $('#vo-cancel').classList.toggle('hidden', !VX.busy); $('#vo-prog').classList.toggle('hidden', !VX.busy);
}
$('#vo-cancel').onclick = () => { if (VX.job) fetch('/api/tts/job/' + VX.job + '/cancel', { method: 'POST' }).catch(() => {}); };
$('#vo-go').onclick = vxGenerate;
async function vxGenerate() {
  const e = vxEng(), p = VX.pick[e.id], text = $('#vo-text').value.trim(), ctx = VX.ctx; if (VX.busy || !p || !text) return false;
  if (ctx === 'bs' && !(S.an && S.sections.length)) { toast('Load a song and make the cuts first: the voice-over is placed on a cut.', 'bad'); return false; }
  VX.busy = true; $('#vo-bar').style.width = '2%'; vxPaintGo(); $('#vo-note').textContent = 'Starting…';
  try {
    const R = await vxJob('/api/tts/generate', { engine: e.id, voice: p.id, voiceName: p.name, text, style: VX.style, lang: e.id === 'qwen' ? VX.lang : '', speed: VX.speed, pitch: VX.pitch },
      s => { $('#vo-bar').style.width = Math.max(2, Math.round((s.progress || 0) * 100)) + '%'; $('#vo-note').textContent = s.note || ''; });
    VX.takes.unshift(R); vxSave(); VX.busy = false; vxPaintGo(); vxPaintTakes();
    if (ctx === 'bs') vxToBeatSync(R); else if (ctx === 'tl') vxToTimeline(R); else { toast(`<b>${esc(R.name)}</b> is ready: ${R.duration.toFixed(1)} s. Send it to Beat Sync or the Timeline on the right.`, 'ok'); vxPlayUrl(R.url, 'take|' + R.take, vxPaintTakes); vxPaintTakes(); }
    return R;
  } catch (x) { VX.busy = false; vxPaintGo(); $('#vo-note').textContent = ''; toast('<b>No voice-over was made.</b> ' + esc(x.message), 'bad'); return false; }
}
/* a take from the list as a full, usable result (after a restart the list only remembers which take it was) */
async function vxFull(t) { if (t.id && t.words) return t; const R = await vxJ('/api/tts/fx', { take: t.take, speed: t.speed || 1, pitch: t.pitch || 0 }); Object.assign(t, R); return t; }
function vxPaintTakes() {
  const ctx = VX.ctx;
  $('#vo-takes-h').classList.toggle('hidden', !VX.takes.length && ctx !== 'page');
  $('#vo-takes').innerHTML = VX.takes.map((t, i) => `<div class="vo-take" data-i="${i}"><div class="t"><button class="btn sm icon" data-a="play" title="Play">${VX.playing === 'take|' + t.take ? '&#9632;' : '&#9654;'}</button><b>${esc((t.name || 'Voice').replace(/^Voice: /, ''))}</b><span>${(t.duration || 0).toFixed(1)} s</span></div>
    <div class="vo-tq">${esc(t.voiceName || '')}${t.speed && t.speed !== 1 ? ' · ' + t.speed + 'x' : ''}${t.pitch ? ' · ' + (t.pitch > 0 ? '+' : '') + t.pitch + ' st' : ''} · ${esc(t.text || '')}</div>
    <div class="row">${ctx !== 'tl' ? '<button class="btn sm" data-a="bs" title="Put this voice-over on the selected cut in Beat Sync">&rarr; Beat Sync</button>' : ''}${ctx !== 'bs' ? '<button class="btn sm" data-a="tl" title="Put this voice-over at the Timeline playhead">&rarr; Timeline</button>' : ''}<button class="btn sm" data-a="file" title="Show the .wav file">Show file</button><span class="spacer"></span><button class="btn sm ghost" data-a="del" title="Remove from this list (the file stays)">&#10005;</button></div></div>`).join('') ||
    (ctx === 'page' ? '<div class="vo-empty">Nothing yet. Type a script and click <b>Generate</b>.</div>' : '');
}
$('#vo-takes').onclick = async ev => {
  const b = ev.target.closest('button'), row = ev.target.closest('.vo-take'); if (!b || !row) return; const t = VX.takes[+row.dataset.i], a = b.dataset.a; if (!t) return;
  try {
    if (a === 'del') { VX.takes.splice(+row.dataset.i, 1); vxSave(); vxPaintTakes(); return; }
    if (a === 'play' && VX.playing === 'take|' + t.take) { vxStop(); vxPaintTakes(); return; }
    await vxFull(t);
    if (a === 'play') { vxPlayUrl(t.url, 'take|' + t.take, vxPaintTakes); vxPaintTakes(); }
    else if (a === 'file') { const r = await fetch('/api/reveal', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: t.id, kind: 'audio' }) }); if (!r.ok) throw new Error((await r.json()).error || 'failed'); toast('The file is in the <b>Voiceovers</b> folder next to Kiru.', 'ok'); }
    else if (a === 'bs') { if (!(S.an && S.sections.length)) { toast('Beat Sync has no cuts yet: load a song there first.', 'bad'); return; } vxToBeatSync({ ...t }); if (VX.ctx === 'page') { setAppMode('video'); setPhase('clips'); } }
    else if (a === 'tl') { vxToTimeline({ ...t }); if (VX.ctx === 'page') setAppMode('timeline'); }
  } catch (x) { toast(esc(x.message), 'bad'); }
};
/* ---- captions: the script cut into pieces with the time each one is spoken */
function vxChunks(R, mode) {
  let out = [];
  if (mode === 'sentence') out = (R.sents || []).map(s => ({ text: s.text, t0: s.t0, t1: s.t1 }));
  else { const W = R.words || [], max = mode === 'word' ? 1 : 4; let cur = null;
    for (let i = 0; i < W.length; i++) { const w = W[i];
      if (cur && (cur.n >= max || cur.text.length + w.w.length > 24 || w.t0 - cur.t1 > 0.3 || /[.!?,;:…]["')”]*$/.test(cur.last))) { out.push(cur); cur = null; }
      if (!cur) cur = { text: w.w, t0: w.t0, t1: w.t1, n: 1, last: w.w }; else { cur.text += ' ' + w.w; cur.t1 = w.t1; cur.n++; cur.last = w.w; } }
    if (cur) out.push(cur); }
  for (let i = 0; i < out.length; i++) { const n = out[i + 1]; if (n && n.t0 - out[i].t1 < 0.35) out[i].t1 = n.t0; else out[i].t1 += 0.12; if (out[i].t1 - out[i].t0 < 0.12) out[i].t1 = out[i].t0 + 0.12; }
  return out.filter(c => c.text.trim());
}
function vxCapStyle(look, mode, W, H) {
  const u = Math.min(W, H), size = Math.round(u * (mode === 'word' ? 0.092 : mode === 'sentence' ? 0.05 : 0.066) * (look === 'pop' ? 1.12 : look === 'subtitle' ? 0.9 : 1));
  const t = { text: '', font: look === 'subtitle' ? 'Arial' : 'Arial Black', size, bold: true, italic: false, color: look === 'subtitle' ? '#ffe14a' : '#ffffff', align: 'center', lh: 1.15,
    ol: { on: look !== 'clean', w: Math.max(3, Math.round(size * (look === 'pop' ? 0.14 : 0.11))), color: '#000000', pos: 'outside' },
    sh: { on: look === 'clean', x: 0, y: Math.max(2, Math.round(size * 0.05)), blur: Math.max(4, Math.round(size * 0.16)), color: '#000000', op: 80 }, gl: { on: false, size: 28, str: 3, color: '#3cf0ff' } };
  const perLine = Math.max(8, Math.floor(W * 0.84 / (size * 0.6)));
  const wrap = s => { const out = []; let line = ''; for (const w of s.split(/\s+/)) { if (line && (line + ' ' + w).length > perLine) { out.push(line); line = w; } else line = line ? line + ' ' + w : w; } if (line) out.push(line); return out.join('\n'); };
  return { t, wrap, y: Math.round(H * (H > W ? 0.72 : 0.82)), anim: { in: { type: look === 'pop' ? 'pop' : 'none', dur: 0.14 }, out: { type: 'none', dur: 0.3 }, loop: { type: 'none', dur: 0.5 } } };
}
const vxMeta = R => ({ take: R.take, text: R.text, speed: R.speed, pitch: R.pitch, engine: R.engine, voice: R.voice, voiceName: R.voiceName, words: R.words, sents: R.sents, file: R.file });
/* ---- Timeline: the voice as an audio clip at the playhead, the captions as text clips on the video track above */
function vxCapsTL(c, vo, cap) {
  TL.clips = TL.clips.filter(x => x.vxOf !== c.id);
  if (!cap || !cap.on) return 0;
  const end = c.start + c.dur, free = tr => !TL.clips.some(x => x.track === tr && x.start < end && x.start + x.dur > c.start);
  let tr = tlVRows().find(free);
  if (!tr) { try { tlTrackInsert('V', tlVRows().length + 1); tr = tlVRows()[0]; } catch (e) { tr = tlVRows()[0]; tlOverwrite(tr, c.start, end, null); } }
  const st = vxCapStyle(cap.look, cap.mode, tlW(), tlH()), k = (c.speed || 1); let last = c.start, n = 0;
  for (const ch of vxChunks(vo, cap.mode)) {
    const a = Math.max(last, c.start + Math.round((ch.t0 - (c.in || 0) / FPS) / k * FPS)), b = Math.min(end, Math.max(a + 2, c.start + Math.round((ch.t1 - (c.in || 0) / FPS) / k * FPS)));
    if (a >= end || b <= c.start || b - a < 2) continue;
    const p = tlDefaults(); p.pos = [tlW() / 2, st.y];
    TL.clips.push({ id: 'c' + (++TL.seq), mid: null, track: tr, start: a, dur: b - a, in: 0, speed: 1, p, kf: {}, audioOnly: false, text: { ...JSON.parse(JSON.stringify(st.t)), text: st.wrap(ch.text) }, anim: JSON.parse(JSON.stringify(st.anim)), vxOf: c.id });
    last = b; n++;
  }
  return n;
}
function vxToTimeline(R, f) {
  const m = { lid: 'm' + (++TL.seq), name: R.name, kind: 'audio', status: 'ready', id: R.id, url: R.url, dur: R.duration, w: 0, h: 0, audio: true, peaks: R.peaks, peakRate: R.peakRate, path: R.path || '', vo: vxMeta(R) };
  f = f == null ? tlFrame() : f; const d = Math.max(1, Math.round(m.dur * FPS));
  const free = t => !TL.clips.some(c => c.track === t && c.start < f + d && c.start + c.dur > f);
  const tr = tlARows().reverse().find(free) || tlARows().pop();
  tlPush(); TL.media.push(m); TL.mediaById[m.lid] = m;
  const c = tlNewClip(m, tr, f); c.p.volume = VX.vol; c.vxCap = { ...VX.cap };
  tlOverwrite(tr, c.start, c.start + c.dur, null); TL.clips.push(c);
  const n = vxCapsTL(c, m.vo, c.vxCap); TL.sel = c.id; tlChanged(); vxPaintCtx();
  toast(`<b>${esc(R.name)}</b> on ${tr} at ${tlTC(f)}${n ? `, with ${n} caption${n > 1 ? 's' : ''} above it` : ''}.`, 'ok'); return c;
}
async function vxRetimeTL(c, speed, pitch) {            // the same take at another speed / pitch: the clip, its length and its captions follow
  const m = TL.mediaById[c.mid]; if (!m || !m.vo) return;
  const R = await vxJ('/api/tts/fx', { take: m.vo.take, speed, pitch });
  tlPush(); Object.assign(m, { id: R.id, url: R.url, dur: R.duration, peaks: R.peaks, peakRate: R.peakRate, path: R.path, pkHi: null, vo: vxMeta(R) });
  for (const x of TL.clips) if (x.mid === m.lid) { x.in = 0; x.dur = Math.max(1, Math.round(m.dur * FPS)); vxCapsTL(x, m.vo, x.vxCap); }
  tlChanged(); vxPaintCtx();
}
$('#tl-tts').onclick = () => { tlRTab('voice'); setTimeout(() => $('#vo-text').focus(), 30); };
/* ---- Beat Sync: voice-overs sit on the song's clock (S.vo), their captions are ordinary text layers (S.govs) tagged with the voice-over */
function vxCapsBS(o) {
  S.govs = S.govs.filter(g => g.vo !== o.id);
  if (!o.cap || !o.cap.on) return 0;
  const T = S.sections.length ? S.sections[S.sections.length - 1].f1 : 0, st = vxCapStyle(o.cap.look, o.cap.mode, OW, OH); let last = o.f, n = 0;
  for (const ch of vxChunks(o, o.cap.mode)) {
    const a = Math.max(last, o.f + Math.round(ch.t0 * FPS)), b = Math.min(T, Math.max(a + 3, o.f + Math.round(ch.t1 * FPS)));
    if (a >= T || b - a < 3) continue;
    S.govs.push({ f0: a, f1: b, x: Math.round(OW / 2), y: st.y, scale: 100, op: 100, hide: false, anim: JSON.parse(JSON.stringify(st.anim)), t: { ...JSON.parse(JSON.stringify(st.t)), text: st.wrap(ch.text) }, vo: o.id });
    last = b; n++;
  }
  S.govSel = clamp(S.govSel, 0, Math.max(0, S.govs.length - 1));
  return n;
}
function vxToBeatSync(R) {
  const s = selSec() || S.sections[sectionIndexAt(S.t)] || S.sections[0]; if (!s) return null;
  pushUndo();
  const o = { id: 'vo' + Date.now().toString(36) + Math.floor(Math.random() * 1e4), f: s.f0, aid: R.id, url: R.url, dur: R.duration, vol: VX.vol, cap: { ...VX.cap }, path: R.path || '', ...vxMeta(R) };
  S.vo.push(o); const n = vxCapsBS(o); autosaveSoon(); vxPaintCtx(); if (S.phase === 'overlays') renderOverlaysPanel();
  toast(`Voice-over on cut ${s.cutNo || ''} at ${fmt2(S.a + o.f / FPS)}${n ? `, with ${n} caption${n > 1 ? 's' : ''}` : ''}. Press Play to hear it with the song.`, 'ok'); return o;
}
async function vxRetimeBS(o, speed, pitch) {
  const R = await vxJ('/api/tts/fx', { take: o.take, speed, pitch });
  pushUndo(); Object.assign(o, { aid: R.id, url: R.url, dur: R.duration, path: R.path || '', missing: false }, vxMeta(R)); vxCapsBS(o); autosaveSoon(); vxPaintCtx(); if (S.phase === 'overlays') renderOverlaysPanel();
}
/* a project was opened: its voice-overs are files in Voiceovers/ - bring them back into the audio table */
async function vxReopenAll() {
  for (const o of S.vo || []) {
    try { const R = await vxJ('/api/tts/reopen', { path: o.path, file: o.file }); Object.assign(o, { aid: R.id, url: R.url, dur: R.duration, path: R.path, missing: false }); }
    catch (e) { try { const R = await vxJ('/api/tts/fx', { take: o.take, speed: o.speed || 1, pitch: o.pitch || 0 }); Object.assign(o, { aid: R.id, url: R.url, dur: R.duration, path: R.path, missing: false }); } catch (e2) { o.missing = true; } }
  }
  if ((S.vo || []).some(o => o.missing)) toast('A voice-over file of this project is gone from the Voiceovers folder. Generate it again in Clips &rsaquo; Voice.', 'bad');
  vxPaintCtx();
}
const vxEls = new Map();
function vxTick(off) {                                       // Beat Sync preview: every voice-over plays in step with the song
  const list = S.vo || [], now = performance.now();
  for (const [id, el] of vxEls) { const o = list.find(x => x.id === id); if (off || !S.playing || !o) { if (!el.paused) el.pause(); if (!o) vxEls.delete(id); } }
  if (off) return;
  for (const o of list) {
    if (!o.url || o.missing) continue; let el = vxEls.get(o.id);
    if (!el || el._u !== o.url) { if (el) el.pause(); el = new Audio(); el.preload = 'auto'; el.src = o.url; el._u = o.url; el._fix = 0; vxEls.set(o.id, el); }      // loaded ahead of time, so it starts on the frame
    if (!S.playing) continue;
    const t = S.t - (S.a + o.f / FPS);
    if (t < 0 || t >= o.dur - 0.02) { if (!el.paused) el.pause(); continue; }
    el.volume = clamp((o.vol == null ? 100 : o.vol) / 100, 0, 1);
    if (el.paused) { try { el.currentTime = t + VX.lead; } catch (e) {} el._fix = now; el.play().catch(() => {}); }
    else if (Math.abs(el.currentTime - t) > 0.06 && now - el._fix > 350) { VX.lead = clamp(VX.lead + (t - el.currentTime) * 0.8, 0, 0.3); el._fix = now; try { el.currentTime = t + VX.lead; } catch (e) {} }
  }
}
/* ---- the part of the panel that belongs to where it is: this edit's voice-overs (Beat Sync) or the selected voice clip (Timeline) */
function vxRowHTML(key, o, where) {
  return `<div class="vo-take" data-k="${key}"><div class="t"><b>${esc((o.text || '').slice(0, 60))}</b><span>${esc(where)}</span></div>
    <label class="vo-sl"><span>Volume</span><input type="range" data-f="vol" min="0" max="200" step="1" value="${o.vol == null ? 100 : o.vol}"><b>${o.vol == null ? 100 : o.vol}%</b></label>
    <label class="vo-sl"><span>Speed</span><input type="range" data-f="speed" min="0.5" max="2" step="0.05" value="${o.speed || 1}"><b>${(+(o.speed || 1)).toFixed(2)}x</b></label>
    <label class="vo-sl"><span>Pitch</span><input type="range" data-f="pitch" min="-12" max="12" step="1" value="${o.pitch || 0}"><b>${(o.pitch > 0 ? '+' : '') + (o.pitch || 0)} st</b></label>
    <div class="vo-cap"><label class="chk"><input type="checkbox" data-f="cap"${o.cap && o.cap.on ? ' checked' : ''}> Captions</label>
      <select data-f="mode">${[['phrase', 'a few words'], ['word', 'word by word'], ['sentence', 'sentences']].map(x => `<option value="${x[0]}"${o.cap && o.cap.mode === x[0] ? ' selected' : ''}>${x[1]}</option>`).join('')}</select>
      <select data-f="look">${[['clean', 'Clean white'], ['subtitle', 'Yellow subtitle'], ['pop', 'Bold pop']].map(x => `<option value="${x[0]}"${o.cap && o.cap.look === x[0] ? ' selected' : ''}>${x[1]}</option>`).join('')}</select></div>
    <div class="row">${key.startsWith('vo') ? '<button class="btn sm" data-a="move" title="Start this voice-over at the selected cut">Move to selected cut</button>' : ''}<span class="spacer"></span><button class="btn sm ghost" data-a="del">Remove</button></div>${o.missing ? '<div class="vo-err">The file of this voice-over is missing.</div>' : ''}</div>`;
}
function vxPaintCtx() {
  const ctx = VX.ctx, H = $('#vo-ctx-h'), L = $('#vo-ctxlist'); vxPaintGo(); vxPaintTakes();
  if (ctx === 'bs') { H.textContent = 'Voice-overs in this edit'; H.classList.remove('hidden');
    L.innerHTML = (S.vo || []).map(o => vxRowHTML(o.id, o, fmt2(S.a + o.f / FPS))).join('') || '<div class="vo-empty">None yet. Select a cut, type a script, click <b>Generate</b>: the voice starts where that cut starts.</div>'; }
  else if (ctx === 'tl') { const c = tlSelClip(), m = c && TL.mediaById[c.mid]; H.textContent = 'Selected voice clip'; H.classList.remove('hidden');
    L.innerHTML = m && m.vo ? vxRowHTML('tl', { ...m.vo, vol: c.p.volume, cap: c.vxCap || { on: false, mode: 'phrase', look: 'clean' } }, tlTC(c.start)) : '<div class="vo-empty">Click a voice clip on the timeline to change its speed, pitch or captions here.</div>'; }
  else { H.classList.add('hidden'); L.innerHTML = ''; }
}
$('#vo-ctxlist').oninput = ev => { const el = ev.target, f = el.dataset.f; if (!f || el.type !== 'range') return;
  el.nextElementSibling.textContent = f === 'vol' ? el.value + '%' : f === 'speed' ? (+el.value).toFixed(2) + 'x' : (el.value > 0 ? '+' : '') + el.value + ' st';
  if (f === 'vol') { const k = el.closest('.vo-take').dataset.k; if (k === 'tl') { const c = tlSelClip(); if (c) { c.p.volume = +el.value; TL.dirtyTL = true; } } else { const o = S.vo.find(x => x.id === k); if (o) o.vol = +el.value; } } };
$('#vo-ctxlist').onchange = async ev => {
  const el = ev.target, f = el.dataset.f, row = el.closest('.vo-take'); if (!f || !row) return; const k = row.dataset.k;
  try {
    if (k === 'tl') { const c = tlSelClip(), m = c && TL.mediaById[c.mid]; if (!m || !m.vo) return;
      if (f === 'vol') { tlPush(); c.p.volume = +el.value; tlChanged(); return; }
      if (f === 'speed' || f === 'pitch') { await vxRetimeTL(c, f === 'speed' ? +el.value : m.vo.speed, f === 'pitch' ? +el.value : m.vo.pitch); return; }
      tlPush(); c.vxCap = { ...(c.vxCap || { on: false, mode: 'phrase', look: 'clean' }), ...(f === 'cap' ? { on: el.checked } : { [f]: el.value }) }; vxCapsTL(c, m.vo, c.vxCap); tlChanged(); }
    else { const o = S.vo.find(x => x.id === k); if (!o) return;
      if (f === 'vol') { pushUndo(); o.vol = +el.value; autosaveSoon(); return; }
      if (f === 'speed' || f === 'pitch') { await vxRetimeBS(o, f === 'speed' ? +el.value : o.speed, f === 'pitch' ? +el.value : o.pitch); return; }
      pushUndo(); o.cap = { ...(o.cap || {}), ...(f === 'cap' ? { on: el.checked } : { [f]: el.value }) }; vxCapsBS(o); autosaveSoon(); if (S.phase === 'overlays') renderOverlaysPanel(); }
  } catch (x) { toast(esc(x.message), 'bad'); vxPaintCtx(); }
};
$('#vo-ctxlist').onclick = ev => {
  const b = ev.target.closest('button[data-a]'), row = ev.target.closest('.vo-take'); if (!b || !row) return; const k = row.dataset.k;
  if (k === 'tl') { const c = tlSelClip(); if (c && b.dataset.a === 'del') { tlPush(); TL.clips = TL.clips.filter(x => x.id !== c.id && x.vxOf !== c.id); TL.sel = null; tlChanged(); vxPaintCtx(); } return; }
  const o = S.vo.find(x => x.id === k); if (!o) return; pushUndo();
  if (b.dataset.a === 'del') { S.vo = S.vo.filter(x => x !== o); S.govs = S.govs.filter(g => g.vo !== o.id); S.govSel = clamp(S.govSel, 0, Math.max(0, S.govs.length - 1)); }
  else if (b.dataset.a === 'move') { const s = selSec(); if (!s) return; o.f = s.f0; vxCapsBS(o); }
  autosaveSoon(); vxPaintCtx(); if (S.phase === 'overlays') renderOverlaysPanel();
};
$('#cl-subnav').onclick = ev => { const b = ev.target.closest('button'); if (!b) return; VX.bsTab = b.dataset.cl;
  $('#cl-subnav').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
  $('#cl-voice').classList.toggle('hidden', VX.bsTab !== 'voice'); $('#cl-scroll').classList.toggle('hidden', VX.bsTab === 'voice'); vxSync(); };
window.vxBoot = true;
$('#btn-mangamode').onclick = () => { MANGA.on = !MANGA.on; mangaSave(); mangaPaint(); toast(MANGA.on ? '<b>Manga Mode on.</b> Add a manga page: it is split into its panels. Held stills pan and push in slowly.' : 'Manga Mode off.', 'ok'); };
$('#manga-rtl').onchange = e => { MANGA.rtl = e.target.value === '1'; mangaSave(); };
$('#manga-hold').onchange = e => { MANGA.hold = e.target.checked; mangaSave(); };
mangaPaint();
