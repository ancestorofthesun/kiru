/* ---------------------------------------- Free cards: every card is a layer of the cut (rec.ovs) with a frame round it (v.card) */
const cfIdx = rec => ((rec && rec.ovs) || []).map((v, j) => v.card && v.card.on && v.card.fc ? j : -1).filter(j => j >= 0);
const LOOKK = ['shape', 'aspect', 'rad', 'bw', 'bcol', 'so', 'sb', 'sd', 'sa', 'sc'];
const cardLook = cd => Object.fromEntries(LOOKK.map(k => [k, cd[k]]));
function cardsToFree(rec) {                          // the group of cards comes apart: same places, same clips, same look
  const s = selSec(), cd = Object.assign(CARD0(), rec.card || {}), keep = rec.cfStash; rec.ovs = rec.ovs || [];
  if (keep && keep.length) { rec.ovs.push(...keep.slice(0, OV_MAX - rec.ovs.length)); delete rec.cfStash; }
  else {
    const tri = isTri(rec), B = cardBox(Object.assign({}, rec, { card: Object.assign({}, cd, { on: true, free: false }) })), Lc = B.L, r = readyOf(s), beats = cfBeats(s, 1), a = cd.tilt * Math.PI / 180;
    (tri ? rec.panes.map(p => p.b) : [rec.b]).forEach((lid, k) => { if (!lid || rec.ovs.length >= OV_MAX || !Lc.cards[k]) return;
      const [lx, ly] = Lc.cards[k], rx = lx + Lc.cw / 2 - Lc.UW / 2, ry = ly + Lc.ch / 2 - Lc.UH / 2, asp = cd.aspect === 'pic' && tri ? 'portrait' : cd.aspect;
      const v = { lid, x: Math.round(cd.x + rx * Math.cos(a) - ry * Math.sin(a)), y: Math.round(cd.y + rx * Math.sin(a) + ry * Math.cos(a)), scale: Math.round(Lc.cw / OW * 1000) / 10, opacity: 100, tilt: cd.tilt || 0, card: { on: true, fc: true, ...cardLook(cd), aspect: asp } };
      const st = tri ? r && r.tri && r.tri[k] && r.tri[k].start : r && r.c && r.c.start; if (st > 0) v.ss = Math.round(st * 100) / 100;
      if (cd.arrive !== 'together') { v.at = beats[k] || 0; v.mo = Object.assign(MO0(), { in: { act: cd.arrive === 'flip' ? 'flip' : 'scale-down', dur: 0.3, ease: 'punch', delay: 0 } }); }
      rec.ovs.push(v); }); }
  if (isTri(rec)) { rec.paneSets = rec.paneSets || {}; rec.paneSets[rec.layout] = rec.panes; syncPrimary(rec); rec.layout = 'single'; recalcClips(); }
  rec.card = Object.assign(cd, { on: true, free: true }); S.ovSel = cfIdx(rec)[0] || 0;
}
function freeToCards(rec, n) {                       // back to a group: the free cards are kept aside (Free brings them back)
  const ix = cfIdx(rec), cs = ix.map(j => rec.ovs[j]); rec.cfStash = cs; rec.ovs = rec.ovs.filter((v, j) => !ix.includes(j)); S.ovSel = 0;
  rec.card = Object.assign(CARD0(), rec.card || {}, { free: false }); if (rec.card.bg === 'clip') rec.card.bg = 'blur';
  if (n > 1) { const lay = n === 3 ? 'tri' : OH > OW ? 'split' : 'duo'; rec.paneSets = rec.paneSets || {}; if (!rec.paneSets[lay]) { rec.paneSets[lay] = emptyPanes(n); rec.paneSets[lay].forEach((p, k) => { if (cs[k]) p.b = cs[k].lid; }); } }
}
/* the moments of the beats inside the cut, in seconds from its first frame (0 = the cut itself); every = 0.5: half beats too */
function cfBeats(s, every) {
  const N = Math.max(1, Math.round(s.L)), B = bsBeatsLocal(s.clipF0, N).filter(f => f > 2), ib = FPS * 60 / ((S.an && S.an.bpm) || 120); let A = [0, ...B];
  if (every < 1) { const o = []; A.forEach((f, i) => { const nx = i + 1 < A.length ? A[i + 1] : f + ib; o.push(f); const h = Math.round((f + nx) / 2); if (h < N - 2) o.push(h); }); A = o; }
  else if (every > 1) A = A.filter((f, i) => i % every === 0);
  return A.map(f => f / FPS);
}
const cfWhen = (s, v) => { const f = ovAt(v); if (!f) return T('with the cut'); const B = cfBeats(s, 1), i = B.findIndex(q => Math.abs(q * FPS - f) < 1.5); return i > 0 ? `${T('beat')} ${i + 1}` : (f / FPS).toFixed(2) + ' s'; };
function cfNew(rec, lid) {                            // a new card: the look of the picked one, a free place, the next beat
  const s = selSec(), ix = cfIdx(rec), n = ix.length, last = n ? rec.ovs[ix.includes(S.ovSel | 0) ? S.ovSel : ix[n - 1]] : null, look = last ? { ...last.card } : { on: true, fc: true, ...cardLook(Object.assign(CARD0(), rec.card || {})), aspect: 'portrait' };
  Object.assign(look, { on: true, fc: true, pz: 100, px: 0, py: 0 });
  const PL = [[0.5, 0.5], [0.24, 0.42], [0.76, 0.58], [0.3, 0.7], [0.7, 0.3], [0.14, 0.62], [0.86, 0.4], [0.5, 0.26], [0.42, 0.78], [0.6, 0.46]], p = PL[n % PL.length];
  const v = { lid, x: Math.round(OW * p[0]), y: Math.round(OH * p[1]), scale: last ? last.scale : OW > OH ? 26 : 46, opacity: 100, tilt: last ? [-5, 4, -3, 6, -7, 3][n % 6] : 0, card: look };
  const w = $('#cf-when').dataset.v || 'own', B = w === 'own' || w === '0' || w === 'even' ? null : cfBeats(s, +w); if (B) v.at = B[Math.min(n, B.length - 1)];
  if (last && last.mo) v.mo = JSON.parse(JSON.stringify(last.mo)); return v;
}
function cfAdd(lids) { const rec = cardRec(); if (!rec) return; const room = OV_MAX - ((rec.ovs || []).length); if (room <= 0) { toast(`A cut holds up to ${OV_MAX} cards and overlays.`, 'bad'); return; }
  pushUndo(); rec.ovs = rec.ovs || []; if (!cardFree(rec)) cardsToFree(rec);
  lids.slice(0, room).forEach(l => { rec.ovs.push(cfNew(rec, l)); S.ovSel = rec.ovs.length - 1; const e = S.binById[l], v = rec.ovs[S.ovSel]; if (e && e.alpha) { v.bgr = Object.assign(BGR0(), { on: true, bg: 'transparent', feather: 0 }); bgrEnsure(e, v.bgr); } });
  if ($('#cf-when').dataset.v === 'even') cfSpread(rec, 'even'); cfDone(rec); }
function cfDone(rec) { paintOverlays(rec); paintCard(rec); paintCutRow(selSec()); if (!S.playing) ovPeek(); autosaveSoon(); }
function cfSpread(rec, w) { const s = selSec(), ix = cfIdx(rec), N = Math.max(1, Math.round(s.L)) / FPS, B = w === '0' || w === 'even' ? null : cfBeats(s, +w);
  ix.forEach((j, k) => { const v = rec.ovs[j], a = w === '0' ? 0 : w === 'even' ? Math.round(k * N / Math.max(1, ix.length) * FPS) / FPS : B[Math.min(k, B.length - 1)]; if (a) v.at = a; else delete v.at; });
  if (B && ix.length > B.length) toast(`This cut has ${B.length} of those moments, so the last ${ix.length - B.length + 1} cards come in together. Half beats give you more.`, 'ok'); }
function cfPlace(rec, how) {
  const ix = cfIdx(rec), n = ix.length; if (!n) return; const R = () => Math.random() * 2 - 1, V = ix.map(j => rec.ovs[j]), asp = v => { const e = S.binById[v.lid]; if (!e) return 1; const L0 = ovCardLay(v, e, ovCard(v)); return L0.cw / L0.ch; };
  const put = (v, x, y, w, t) => { v.x = Math.round(x); v.y = Math.round(y); v.scale = clamp(Math.round(w / OW * 1000) / 10, 3, 100); v.tilt = Math.round(t || 0); };
  if (how === 'row' || how === 'grid') { let cols = n, rows = 1; if (how === 'grid') { let best = 0; for (let c = 1; c <= n; c++) { const r = Math.ceil(n / c), w = Math.min(OW * 0.9 / c, OH * 0.86 / r * asp(V[0])); if (w > best) { best = w; cols = c; rows = r; } } } else if (OH > OW * 1.2 && n > 1) { cols = 1; rows = n; }
    const gx = OW * 0.022, w = Math.min((OW * 0.92 - gx * (cols - 1)) / cols, ((OH * 0.88 - gx * (rows - 1)) / rows) * Math.min(...V.map(asp))), hs = V.map(v => w / asp(v)), rh = Math.max(...hs), tH = rows * rh + (rows - 1) * gx;
    V.forEach((v, k) => { const r = Math.floor(k / cols), inR = Math.min(cols, n - r * cols), c = k % cols; put(v, OW / 2 + (c - (inR - 1) / 2) * (w + gx), OH / 2 - tH / 2 + rh / 2 + r * (rh + gx), w, 0); }); }
  else { const w = Math.min(OW * 0.34, OH * 0.62 * asp(V[0])) * (n > 5 ? 0.85 : 1), m = (n - 1) / 2;
    V.forEach((v, k) => { const d = k - m;
      if (how === 'fan') put(v, OW / 2 + d * Math.min(w * 0.62, OW * 0.78 / n), OH / 2 + d * d * w * 0.05, w, d * Math.min(12, 50 / n));
      else if (how === 'pile') put(v, OW / 2 + R() * w * 0.28, OH / 2 + R() * w * 0.2, w, R() * 16);
      else { const c = Math.ceil(Math.sqrt(n * OW / OH)), r = Math.ceil(n / c), W0 = OW * 0.94 / c, H0 = OH * 0.92 / r; put(v, OW * 0.03 + W0 * (k % c + 0.5 + R() * 0.16), OH * 0.04 + H0 * (Math.floor(k / c) + 0.5 + R() * 0.16), Math.min(W0 * 1.05, H0 * 1.05 * asp(v)), R() * 11); } }); }
}
function paintFree(rec) {
  const s = selSec(), ix = cfIdx(rec), sel = ix.includes(S.ovSel | 0) ? S.ovSel | 0 : -1; $('#card-tag').classList.remove('hidden');
  $('#card-n').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === 'free')); $('#card-nnote').classList.add('hidden');
  $('#card-bg').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === rec.card.bg)); $('#card-bgcolrow').classList.toggle('hidden', rec.card.bg !== 'color'); $('#card-bgcolrow input').value = rec.card.bgcol || '#101018';
  const pics = S.bin.filter(e => e.status !== 'error'), opts = pics.map(e => `<option value="${e.lid}">${esc(e.name)}${ready(e) ? '' : ' (' + T('loading…') + ')'}</option>`).join('') || `<option value="">${T('the bin is empty')}</option>`, pk = $('#cf-pick'), had = pk.value; if (pk.dataset.sig !== opts) { pk.innerHTML = opts; pk.dataset.sig = opts; if (had) pk.value = had; }
  $('#cf-add').disabled = !pics.length || (rec.ovs || []).length >= OV_MAX; $('#cf-up').disabled = (rec.ovs || []).length >= OV_MAX;
  $('#cf-list').innerHTML = ix.map((j, k) => { const v = rec.ovs[j], e = S.binById[v.lid] || {}; return `<div class="cfr${j === sel ? ' cur' : ''}" data-cf="${j}">${e.thumb ? `<img src="${e.thumb}">` : '<i></i>'}<b>${k + 1} · ${esc(e.name || '?')}</b><span>${cfWhen(s, v)}</span><button data-cfd="${j}" title="${T('Another one like this')}">&#10697;</button><button data-cfx="${j}" title="${T('Remove')}">&#10005;</button></div>`; }).join('') || `<div class="sub">${T('No cards yet: pick a clip and press Add a card.')}</div>`;
  const acts = new Set(ix.map(j => (rec.ovs[j].mo && rec.ovs[j].mo.in && rec.ovs[j].mo.in.act) || 'none')); $('#cf-in').value = acts.size === 1 ? [...acts][0] : acts.size ? 'own' : 'none';
  const w = $('#cf-when'); { const A = ix.map(j => ovAt(rec.ovs[j])), eq = B => A.every((a, k) => Math.abs(a - B[Math.min(k, B.length - 1)] * FPS) < 1.5); w.value = !A.length ? w.dataset.v || 'own' : A.every(a => !a) ? (A.length === 1 ? w.dataset.v || '0' : '0') : eq(cfBeats(s, 1)) ? '1' : eq(cfBeats(s, 0.5)) ? '0.5' : eq(cfBeats(s, 2)) ? '2' : 'own'; }
}
$('#cf-in').innerHTML = `<option value="own" disabled>Different for each card</option>` + MO_IN.map(([v, n]) => `<option value="${v}">${n}</option>`).join('');
$('#cf-add').onclick = () => { const v = $('#cf-pick').value; if (v) { cfAdd([v]); const o = $('#cf-pick'); if (o.options.length > 1) o.selectedIndex = (o.selectedIndex + 1) % o.options.length; } };
$('#cf-up').onclick = () => $('#cf-file').click();
$('#cf-file').onchange = ev => { const fs = [...ev.target.files]; ev.target.value = ''; const es = fs.map(f => addToBin(f)).filter(Boolean); refreshClipUI(); if (es.length) cfAdd(es.map(e => e.lid));
  const wait = () => { if (es.some(e => !ready(e) && e.status !== 'error')) { setTimeout(wait, 400); return; } const r = cardRec(); if (r) { paintOverlays(r); paintCard(r); if (!S.playing) ovPeek(); } }; wait(); };
$('#cf-list').onclick = ev => { const rec = cardRec(), d = ev.target.closest('[data-cfd]'), x = ev.target.closest('[data-cfx]'), r = ev.target.closest('[data-cf]'); if (!rec || !r) return;
  if (d) { if (rec.ovs.length >= OV_MAX) { toast(`A cut holds up to ${OV_MAX} cards and overlays.`, 'bad'); return; } pushUndo(); const v = JSON.parse(JSON.stringify(rec.ovs[+d.dataset.cfd])); v.x += Math.round(OW * 0.04); v.y += Math.round(OW * 0.03); rec.ovs.push(v); S.ovSel = rec.ovs.length - 1; cfDone(rec); return; }
  if (x) { pushUndo(); rec.ovs.splice(+x.dataset.cfx, 1); S.ovSel = Math.max(0, Math.min(S.ovSel | 0, rec.ovs.length - 1)); cfDone(rec); return; }
  S.ovSel = +r.dataset.cf; $('#ovl-box').open = true; paintOverlays(rec); paintCard(rec); const v = rec.ovs[S.ovSel], s = selSec();
  if (!S.playing && s) ovPeek(true);
  const row = $(`#ovl-list .ovr[data-j="${S.ovSel}"]`); if (row) row.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); };
$('#cf-place').onclick = ev => { const b = ev.target.closest('button'), rec = cardRec(); if (!b || !rec) return; pushUndo(); cfPlace(rec, b.dataset.v); cfDone(rec); };
$('#cf-when').onchange = ev => { const rec = cardRec(), w = ev.target.value; ev.target.dataset.v = w; if (!rec || w === 'own') return; pushUndo(); cfSpread(rec, w); cfDone(rec); };
$('#cf-in').onchange = ev => { const rec = cardRec(), act = ev.target.value; if (!rec) return; pushUndo(); cfIdx(rec).forEach(j => { const v = rec.ovs[j]; v.mo = Object.assign(MO0(), v.mo || {}); v.mo.in = Object.assign({ dur: 0.4, ease: 'punch', delay: 0 }, v.mo.in || {}, { act }); if (v.mo.in.dur > 0.4) v.mo.in.dur = 0.4; }); cfDone(rec); };
$('#cf-same').onclick = () => { const rec = cardRec(), ix = cfIdx(rec); if (!ix.length) return; const from = rec.ovs[ix.includes(S.ovSel | 0) ? S.ovSel : ix[0]]; pushUndo(); ix.forEach(j => Object.assign(rec.ovs[j].card, cardLook(ovCard(from)))); cfDone(rec); };

/* the panel: when a layer is on screen, its own clip's start and speed, its turn, its card */
function ovMoreHTML(v, j, e, s) {
  const N = Math.max(1, Math.round(s.L)), T1 = N / FPS, f2 = x => (+x || 0).toFixed(2), vid = e.kind !== 'photo', d = e.dur || 0, B = cfBeats(s, 1).slice(0, 9), at = ovAt(v), cd = Object.assign(CARD0(), OVCARD0(), v.card || {}), on = !!(v.card && v.card.on);
  const sl = (k, lab, min, max, st, val, un, tip, more) => `<div class="srow"${tip ? ` title="${tip}"` : ''}><span class="sl">${lab}</span><input type="range" data-ox="${j}:${k}" min="${min}" max="${max}" step="${st}" value="${val}"><span class="val" data-oxv="${j}:${k}">${un(val)}</span>${more || ''}</div>`;
  const seg = (k, L) => `<div class="seg mini">${L.map(([q, n]) => `<button data-oseg="${j}:${k}:${q}" class="${cd[k] === q ? 'on' : ''}">${n}</button>`).join('')}</div>`, px = x => x + ' px', pc = x => x + '%', dg = x => x + '\u00b0';
  return `<div class="ovlay"><div class="ovwhen"><span class="sl">Comes in</span>${B.map((b, i) => `<button class="chip${Math.abs(b * FPS - at) < 1.5 ? ' on' : ''}" data-oat="${j}:${b}">${i ? T('beat') + ' ' + (i + 1) : T('with the cut')}</button>`).join('')}</div>` +
    sl('at', 'Moment', 0, f2(Math.max(0, T1 - 2 / FPS)), 1 / FPS, v.at || 0, x => f2(x) + ' s', 'The moment it shows up, from the start of the cut. Its Animation (in) starts there.') +
    sl('stay', 'Stays', 0, f2(T1), 1 / FPS, v.stay || 0, x => +x ? f2(x) + ' s' : T('to the end'), 'How long it stays on screen (all the way left = to the end of the cut)') +
    (vid ? sl('ss', 'Clip from', 0, f2(Math.max(0, d - 0.1)), 0.05, v.ss || 0, x => f2(x) + ' s', 'Where its own clip starts playing') + sl('sp', 'Clip speed', 0.25, 3, 0.05, v.sp || 1, x => f2(x) + 'x', 'Speed of this layer only') : '') +
    sl('tilt', 'Turn', -45, 45, 0.5, v.tilt || 0, dg, '') +
    `<div class="row wrap" style="gap:6px"><button class="btn sm" data-oz="${j}:1" title="${T('Bring it in front')}">&#8593; ${T('Front')}</button><button class="btn sm" data-oz="${j}:-1" title="${T('Send it behind')}">&#8595; ${T('Back')}</button></div>` +
    `<label class="chk" title="A frame, a shape and a shadow round this layer"><input type="checkbox" data-ocard="${j}"${on ? ' checked' : ''}> <b>Card frame</b></label>` +
    (on ? `<div class="ovcard" style="display:flex;flex-direction:column;gap:6px">${seg('shape', [['rect', '&#9645; Card'], ['polaroid', '&#9707; Polaroid'], ['circle', '&#9711; Circle'], ['heart', '&#9825; Heart']])}` +
      `<div class="srow"><span class="sl">Aspect</span>${seg('aspect', [['pic', 'Picture'], ['square', '1:1'], ['portrait', '4:5'], ['tall', '9:16'], ['wide', '16:9']])}</div>` +
      sl('c.pz', 'Zoom inside', 100, 400, 1, cd.pz, pc, 'Zooms the clip inside its card') + sl('c.px', 'Left / right', -100, 100, 1, cd.px, x => x, 'Which part of the clip shows in the card') + sl('c.py', 'Up / down', -100, 100, 1, cd.py, x => x, 'Which part of the clip shows in the card') +
      (cd.shape === 'rect' || cd.shape === 'polaroid' ? sl('c.rad', 'Corners', 0, 50, 1, cd.rad, pc, '') : '') +
      sl('c.bw', 'Border', 0, 20, 0.5, cd.bw, pc, '', `<input type="color" data-ox="${j}:c.bcol" value="${cd.bcol}">`) + sl('c.so', 'Shadow', 0, 100, 1, cd.so, pc, '', `<input type="color" data-ox="${j}:c.sc" value="${cd.sc}">`) +
      (cd.so > 0 ? sl('c.sb', 'Softness', 0, 120, 1, cd.sb, px, '') + sl('c.sd', 'Distance', 0, 120, 1, cd.sd, px, '') : '') + `</div>` : '') + '</div>';
}
let ovXPushed = false;
$('#ovl-list').addEventListener('input', ev => { const el = ev.target; if (el.dataset.ox == null) return; ev.stopPropagation();
  const rec = recOf(selSec()), [js, k] = el.dataset.ox.split(':'), v = rec && rec.ovs && rec.ovs[+js]; if (!v) return; if (!ovXPushed) { pushUndo(); ovXPushed = true; } S.ovSel = +js;
  const val = el.type === 'color' ? el.value : +el.value;
  if (k.startsWith('c.')) v.card[k.slice(2)] = val; else if (k === 'sp') { if (Math.abs(val - 1) < 0.01) delete v.sp; else v.sp = val; } else if (val) v[k] = val; else delete v[k];
  const lab = $('#ovl-list').querySelector(`[data-oxv="${el.dataset.ox}"]`);
  if (lab && el.type !== 'color') lab.textContent = k === 'at' || k === 'ss' ? val.toFixed(2) + ' s' : k === 'stay' ? (val ? val.toFixed(2) + ' s' : T('to the end')) : k === 'sp' ? val.toFixed(2) + 'x' : k === 'tilt' ? val + '\u00b0' : k === 'c.sb' || k === 'c.sd' ? val + ' px' : k === 'c.px' || k === 'c.py' ? val : val + '%';
  if (!S.playing) ovPeek(); }, true);
$('#ovl-list').addEventListener('change', ev => { const el = ev.target;
  if (el.dataset.ox != null) { ev.stopPropagation(); ovXPushed = false; const rec = recOf(selSec()); paintOverlays(rec); paintCard(rec); paintCutRow(selSec()); autosaveSoon(); return; }
  if (el.dataset.ocard != null) { ev.stopPropagation(); const rec = recOf(selSec()), v = rec && rec.ovs[+el.dataset.ocard]; if (!v) return; pushUndo(); v.card = Object.assign(OVCARD0(), v.card || {}, { on: el.checked }); if (el.checked && cardFree(rec)) v.card.fc = true; cfDone(rec); } }, true);
$('#ovl-list').addEventListener('click', ev => {
  const g = ev.target.closest('[data-oseg]'), a = ev.target.closest('[data-oat]'), z = ev.target.closest('[data-oz]'), rec = recOf(selSec()); if (!(g || a || z) || !rec) return; ev.stopPropagation();
  const p = (g ? g.dataset.oseg : a ? a.dataset.oat : z.dataset.oz).split(':'), j = +p[0], v = rec.ovs[j]; if (!v) return; pushUndo(); S.ovSel = j;
  if (g) v.card[p[1]] = p[2]; else if (a) { if (+p[1]) v.at = +p[1]; else delete v.at; }
  else { const t = j + (+p[1]); if (t < 0 || t >= rec.ovs.length) return; rec.ovs[j] = rec.ovs[t]; rec.ovs[t] = v; S.ovSel = t; }
  cfDone(rec); }, true);

