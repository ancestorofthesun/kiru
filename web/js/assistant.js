const AS = { open: false, seen: {}, flags: {}, learn: false, ld: {}, pos: null, at: '' };
try { const v = JSON.parse(localStorage.getItem('kiru.assist') || '{}'); AS.ld = v.ld || {}; } catch (e) {}
const asSave = () => { try { localStorage.setItem('kiru.assist', JSON.stringify({ ld: AS.ld })); } catch (e) {} };
const asAnyTrans = () => [S.transDefault, ...Object.values(S.macroTrans), ...Object.values(S.trans)].some(t => t && t !== 'none');
const asGo = k => guideGo(k, ['', '', '']), D = (k, i) => GUIDE[k][3][i];
const AS_FIRST = () => [
  [D('start', 0), () => !!S.song, '#btn-song', [['Load song', () => $('#btn-song').click()]]],
  [['Find the beat', 'Drag [START] and [END] around your favourite part, then press [Analyze this range →].'], () => S.sections.length > 0, '#pk-go, #btn-range'],
  [D('start', 1), () => S.bin.length > 0, '#bin'],
  [D('start', 2), () => S.sections.length > 0 && S.sections.every(x => hasVideo(x)), '#fill-empty', [['Fill them for me', () => fillEmpty()]]],
  [['Watch it', 'Press {Space}. Every cut lands on the beat.'], () => !!AS.flags.played, '#btn-play', [['Play', () => { seek(S.a); if (!S.playing) $('#btn-play').click(); }]]],
  [['Make it yours', 'Try one thing: a thump on the beat, a transition, a title. Or skip this.'], () => !!AS.flags.skip || !!(S.pulse && S.pulse.on) || asAnyTrans() || (S.govs || []).length > 0 || !!(S.polish && S.polish.title && S.polish.title.on), '#steps', [['Pulse', () => $('#steps [data-step=pulse]').click()], ['Transition', () => $('#steps [data-step=trans]').click()], ['Skip', () => { AS.flags.skip = true; }]]],
  [D('render', 2), () => !!AS.flags.exported, '#rd-render, #top-export', [['Export', () => $('#top-export').click()]]]];
const AS_LEARN = () => [[D('trans', 1), () => Object.keys(S.trans).length > 0, '', 0, 'trans'], [D('pulse', 0), () => !!(S.pulse && S.pulse.on), '', 0, 'pulse'], [D('velocity', 1), () => !!S.vel || Object.values(S.cut).some(r => r && r.vel), '', 0, 'velocity'], [D('overlays', 0), () => (S.govs || []).length > 0, '', 0, 'overlays'], [D('polish', 0), () => !!(S.polish && S.polish.look && S.polish.look.on), '', 0, 'polish'], [D('fx', 2), () => Object.values(S.cut).some(r => coOn(r)), '', 0, 'fx']];
const AS_TOOL = { timeline: [() => TL.media.length > 0, () => TL.clips.length > 0, () => TL.clips.some(c => (c.fx && c.fx.length) || Object.keys(c.kf || {}).length)], image: [() => !!IM.doc, () => IM.layers.length > 1, () => IM.layers.some(L => L.type === 'text'), () => !!AS.flags.imgOut],
  puppet: [() => PUP.parts.length > 0, () => PUP.parts.length > 1, () => AS.flags.pmove, () => AS.flags.psent], animation: [() => ANI.scenes.some(s => (s.items || s.layers || []).length), () => AS.flags.amove, () => ANI.scenes.length > 1], downloads: [() => AS.flags.dlink, () => AS.flags.dlink, () => S.bin.length > 0] };
const asKind = () => { const k = currentGuide(); return G_TOOLS.includes(k) ? k : 'sync'; };
function asSteps() { const k = asKind(); return k !== 'sync' ? GUIDE[k][3].map((d, i) => [d, (AS_TOOL[k] || [])[i] || (() => false), d[2]]) : AS.learn ? AS_LEARN() : AS_FIRST(); }
function asPaint(force) {
  const box = $('#assist'); if (!AS.open || document.querySelector('.overlay:not(.hidden):not(#picker)')) { box.classList.add('hidden'); $('#as-ring').classList.add('hidden'); AS.at = ''; return; }
  const L = asSteps(), key = asKind() + (AS.learn ? 'L' : ''), done = L.map((s, i) => { let v = false; try { v = !!s[1](); } catch (e) {} if (v && !AS.seen[key + i]) AS.seen[key + i] = true; return !!AS.seen[key + i] || (AS.learn && !!AS.ld[i]); });
  if (AS.learn && key === 'syncL') done.forEach((d, i) => { if (d && !AS.ld[i]) { AS.ld[i] = true; asSave(); } });
  const cur = done.indexOf(false), at = key + cur + I18N.lang; box.classList.remove('hidden');
  if (force || at !== AS.at) { AS.at = at; const s = L[cur];
    box.innerHTML = `<div class="as-top"><span class="as-dots">${L.map((_, i) => `<i class="${done[i] ? 'ok' : i === cur ? 'on' : ''}"></i>`).join('')}</span><button class="ib" id="assist-x" title="${esc(gT('Close the guide'))}">✕</button></div>` + (s ?
      `<b>${esc(gT(s[0][0]))}</b><p>${gMark(s[0][1])}</p>${s[3] || s[4] ? `<div class="as-acts">${(s[3] || [['Show me', () => guideGo(s[4], s[0])]]).map((b, i) => `<button class="btn sm${i ? '' : ' primary'}" data-act="${i}">${esc(gT(b[0]))}</button>`).join('')}</div>` : ''}` :
      `<p>${esc(gT(AS.learn ? "That's all of them. The guide has the rest." : 'Done. You made an edit from start to finish.'))}</p><div class="as-acts">${AS.learn || key !== 'sync' ? '' : `<button class="btn sm primary" id="as-learn">${esc(gT('Next: small tricks, one at a time.'))}</button>`}<button class="btn sm" id="as-more">${esc(gT('Guide'))}</button></div>`); }
  const el = cur >= 0 && L[cur][2] ? seen(L[cur][2]) : null, ring = $('#as-ring'), r = el && el.getBoundingClientRect(); ring.classList.toggle('hidden', !el);
  if (r) Object.assign(ring.style, { left: r.left - 4 + 'px', top: r.top - 4 + 'px', width: r.width + 8 + 'px', height: r.height + 8 + 'px' });
  if (AS.pos) { box.style.left = clamp(AS.pos[0], 4, innerWidth - 60) + 'px'; box.style.top = clamp(AS.pos[1], 4, innerHeight - 40) + 'px'; } else if (r) placeBy(box, r); else { box.style.left = (innerWidth - box.offsetWidth) / 2 + 'px'; box.style.top = '76px'; }
}
$('#assist').addEventListener('click', e => { const a = e.target.closest('[data-act]');
  if (a) { const L = asSteps(), s = L[+AS.at.replace(/^\D+/, '').replace(/\D.*$/, '')]; if (s) (s[3] || [['', () => guideGo(s[4], s[0])]])[+a.dataset.act][1](); setTimeout(asPaint, 80); }
  else if (e.target.closest('#assist-x')) { AS.open = false; asPaint(); } else if (e.target.closest('#as-learn')) { AS.learn = true; AS.pos = null; asPaint(true); } else if (e.target.closest('#as-more')) { AS.open = false; asPaint(); openHelp(); } });
$('#assist').addEventListener('pointerdown', e => { if (e.target.closest('button')) return; const b = $('#assist'), r = b.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top; b.setPointerCapture(e.pointerId);
  const mv = ev => { AS.pos = [ev.clientX - dx, ev.clientY - dy]; asPaint(); }, up = () => { b.removeEventListener('pointermove', mv); b.removeEventListener('pointerup', up); }; b.addEventListener('pointermove', mv); b.addEventListener('pointerup', up); });
function tutStart() { closeHelp(); AS.open = true; AS.learn = false; AS.pos = null; AS.at = ''; AS.seen = {}; if (AS.flags.exported) AS.flags = {}; asPaint(true); }
$('#help-tut').onclick = tutStart; window.addEventListener('resize', () => asPaint());
audio.addEventListener('playing', () => { AS.flags.played = true; });
let ovWasDone = false;
new MutationObserver(() => { const done = !$('#ov-save').classList.contains('hidden'); if (done && !ovWasDone) { AS.flags.exported = true; feCelebrate(); } ovWasDone = done; $('#ov-share').classList.toggle('hidden', !done); }).observe($('#ov-save'), { attributes: true, attributeFilter: ['class'] });
['#im-export', '#im-send'].forEach(q => $(q).addEventListener('click', () => { if (IM.doc) AS.flags.imgOut = true; }));
setInterval(asPaint, 700); setTimeout(asPaint, 0);
function feOffer() {}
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
    box.innerHTML = `<h3>Your first edit is done</h3><p><b>${S.sections.length} cuts</b>, every one on the beat of <b>${song}</b> &mdash; ${secs} seconds of video you put together. </p>` +
      `<p>Save the look of this edit as <b>your style</b> and your next one starts from here: only the song and clips change.</p>` +
      `<div class="row"><input type="text" id="fe-sname" maxlength="40" placeholder="Name your style, e.g. My first edit" spellcheck="false"><button class="btn sm primary" id="fe-ssave">Save my style</button><button class="btn sm" id="fe-learn">What to learn next</button></div>`;
    feConfetti();
  } else box.innerHTML = `<p><b>Edit number ${n}, done.</b> Each one gets quicker.${styList().length ? '' : ' Like this look? <button class="link" id="fe-sopen">Save it as a style</button>'}</p>`;
  box.classList.remove('hidden');
}
$('#fe-cheer').addEventListener('click', e => {
  if (e.target.closest('#fe-ssave')) { const nm = ($('#fe-sname').value || '').trim() || 'My first edit'; styleSave(nm); $('#fe-ssave').textContent = 'Saved \u2713'; $('#fe-ssave').disabled = true; }
  else if (e.target.closest('#fe-learn')) { AS.learn = true; AS.open = true; AS.pos = null; asPaint(true); $('#fe-learn').disabled = true; }
  else if (e.target.closest('#fe-sopen')) { msOpen(); }
});
