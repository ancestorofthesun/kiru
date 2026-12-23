/* ---- Kiru's own colour picker and font list. The system ones open as separate windows: behind Kiru's window (it has no
   frame) and closed as soon as anything moves. These are part of the page, sit above everything, follow the control they
   belong to (also while a Layer Style window is dragged) and only close on Esc, a click elsewhere or a choice. */
const KP = { el: null, inp: null, key: '', h: 0, s: 0, v: 1, raf: 0, drag: '' };
function kpHex(r, g, b) { return '#' + [r, g, b].map(x => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, '0')).join(''); }
function kpRgb(hex) { const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim()); if (!m) return null; const n = parseInt(m[1], 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; }
function kpHsv2rgb(h, s, v) { const f = n => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); }; return [f(5) * 255, f(3) * 255, f(1) * 255]; }
function kpRgb2hsv(r, g, b) {
  r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0; if (d) h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [(h * 60 + 360) % 360, mx ? d / mx : 0, mx];
}
function kpRecent() { return ((typeof SET === 'object' && SET.recent) || []).filter(x => kpRgb(x)).slice(0, 12); }
function kpRemember(hex) { if (typeof SET !== 'object') return; SET.recent = [hex, ...kpRecent().filter(x => x !== hex)].slice(0, 12); try { setSave(); } catch (e) {} }
function kpKey(inp) {      /* how to find the same control again if the panel it is on is drawn anew while the picker is open */
  if (inp.id) return '#' + CSS.escape(inp.id);
  const a = [...inp.attributes].filter(x => x.name.startsWith('data-')).map(x => `[${x.name}="${CSS.escape(x.value)}"]`).join('');
  return a ? 'input[type=color]' + a : '';
}
function kpAnchor() {
  if (KP.inp && KP.inp.isConnected) return KP.inp;
  const n = KP.key ? document.querySelector(KP.key) : null; if (n) KP.inp = n; return n;
}
function kpBuild() {
  if (KP.el) return KP.el;
  const d = document.createElement('div'); d.id = 'kpick'; d.className = 'kpick hidden'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-label', 'Colour');
  d.innerHTML = `<div class="kp-sv"><canvas width="232" height="148"></canvas><i class="kp-dot"></i></div>
    <div class="kp-hue"><i class="kp-hk"></i></div>
    <div class="kp-row"><span class="kp-now"></span><input class="kp-hex" maxlength="7" spellcheck="false" aria-label="Hex colour">
      <button class="kp-eye" title="Pick a colour from the screen">${typeof I === 'function' ? I('M19 3l2 2-4.5 4.5 1.5 1.5-1.5 1.5-1.5-1.5L7 19H5v-2l8-8-1.5-1.5L13 6l1.5 1.5z') : '&#9673;'}</button></div>
    <div class="kp-sw"></div><div class="kp-rec"></div>`;
  document.body.appendChild(d); KP.el = d;
  const sv = d.querySelector('.kp-sv'), hue = d.querySelector('.kp-hue');
  const fromSv = e => { const r = sv.getBoundingClientRect(); KP.s = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); KP.v = 1 - Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)); kpApply(false); };
  const fromHue = e => { const r = hue.getBoundingClientRect(); KP.h = 359.9 * Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); kpApply(false); };
  const grab = (el, fn, tag) => el.addEventListener('pointerdown', e => { e.preventDefault(); KP.drag = tag; el.setPointerCapture(e.pointerId); fn(e);
    const mv = ev => fn(ev), up = () => { KP.drag = ''; el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); kpApply(true); };
    el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); });
  grab(sv, fromSv, 'sv'); grab(hue, fromHue, 'hue');
  const hx = d.querySelector('.kp-hex');
  hx.addEventListener('input', () => { const v = hx.value.trim(), rgb = kpRgb(v.startsWith('#') ? v : '#' + v); if (rgb) { [KP.h, KP.s, KP.v] = kpRgb2hsv(...rgb); kpApply(false, true); } });
  hx.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); kpApply(true); kpClose(); } e.stopPropagation(); });
  hx.addEventListener('change', () => kpApply(true, true));
  d.addEventListener('click', e => {
    const c = e.target.closest('[data-c]');
    if (c) { [KP.h, KP.s, KP.v] = kpRgb2hsv(...kpRgb(c.dataset.c)); kpApply(true); return; }
    if (e.target.closest('.kp-eye')) {
      if (!window.EyeDropper) { d.querySelector('.kp-eye').title = 'This version of the window has no screen colour picker'; return; }
      new window.EyeDropper().open().then(r => { const rgb = kpRgb(r.sRGBHex); if (rgb) { [KP.h, KP.s, KP.v] = kpRgb2hsv(...rgb); kpApply(true); } }).catch(() => {});
    }
  });
  d.addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); kpClose(); } });
  return d;
}
const KP_SW = KP_BASE;
function kpPaint(skipHex) {
  const d = KP.el, cv = d.querySelector('canvas'), x = cv.getContext('2d'), W = cv.width, H = cv.height;
  x.fillStyle = kpHex(...kpHsv2rgb(KP.h, 1, 1)); x.fillRect(0, 0, W, H);
  let g = x.createLinearGradient(0, 0, W, 0); g.addColorStop(0, '#fff'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, W, H);
  g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, '#000'); x.fillStyle = g; x.fillRect(0, 0, W, H);
  const hex = kpHex(...kpHsv2rgb(KP.h, KP.s, KP.v));
  const dot = d.querySelector('.kp-dot'); dot.style.left = (KP.s * 100) + '%'; dot.style.top = ((1 - KP.v) * 100) + '%'; dot.style.background = hex;
  d.querySelector('.kp-hk').style.left = (KP.h / 360 * 100) + '%';
  d.querySelector('.kp-now').style.background = hex;
  if (!skipHex) d.querySelector('.kp-hex').value = hex.toUpperCase();
  d.querySelector('.kp-sw').innerHTML = KP_SW.map(c => `<button data-c="${c}" style="background:${c}" title="${c.toUpperCase()}"></button>`).join('');
  const rec = kpRecent(); d.querySelector('.kp-rec').innerHTML = rec.length ? '<span>Recent</span>' + rec.map(c => `<button data-c="${c}" style="background:${c}" title="${c.toUpperCase()}"></button>`).join('') : '';
  return hex;
}
function kpApply(final, skipHex) {
  const hex = kpPaint(skipHex), inp = kpAnchor(); if (!inp) return;
  if (inp.value.toLowerCase() !== hex) { inp.value = hex; inp.dispatchEvent(new Event('input', { bubbles: true })); }
  if (final) { if (KP.lastFinal !== hex) { KP.lastFinal = hex; inp.dispatchEvent(new Event('change', { bubbles: true })); } kpRemember(hex); }
}
function kpPlace() {
  if (!KP.el || KP.el.classList.contains('hidden')) return;
  const inp = kpAnchor(); if (!inp) { kpClose(); return; }
  const r = inp.getBoundingClientRect(), d = KP.el, w = d.offsetWidth || 256, h = d.offsetHeight || 290, vw = innerWidth, vh = innerHeight;
  if (!r.width && !r.height) { kpClose(); return; }                       /* its panel was closed */
  let x = r.left, y = r.bottom + 6;
  if (y + h > vh - 8) y = r.top - h - 6;
  if (y < 8) y = Math.max(8, Math.min(vh - h - 8, r.top));
  x = Math.max(8, Math.min(vw - w - 8, x));
  d.style.left = x + 'px'; d.style.top = y + 'px';
  KP.raf = requestAnimationFrame(kpPlace);
}
function kpOpen(inp) {
  kpBuild(); kselClose();
  KP.inp = inp; KP.key = kpKey(inp); KP.lastFinal = (inp.value || '#000000').toLowerCase();
  const rgb = kpRgb(inp.value) || [0, 0, 0]; [KP.h, KP.s, KP.v] = kpRgb2hsv(...rgb);
  KP.el.classList.remove('hidden'); kpPaint(); cancelAnimationFrame(KP.raf); kpPlace();
  setTimeout(() => { try { KP.el.querySelector('.kp-hex').focus({ preventScroll: true }); KP.el.querySelector('.kp-hex').select(); } catch (e) {} }, 0);
}
function kpClose() { if (!KP.el || KP.el.classList.contains('hidden')) return; cancelAnimationFrame(KP.raf); KP.el.classList.add('hidden'); const i = kpAnchor(); KP.inp = null; KP.key = ''; if (i) { try { i.focus({ preventScroll: true }); } catch (e) {} } }
/* windows inside Kiru that can be dragged: grabbing their top bar keeps the picker open (it moves along) */
const KP_HANDLES = '.im-st-top, .kp-keep, .modal-head, .set-head';
document.addEventListener('click', e => {
  const inp = e.target.closest && e.target.closest('input[type=color]');
  if (!inp || inp.disabled) return;
  e.preventDefault();                                     /* no system colour window */
  if (KP.el && !KP.el.classList.contains('hidden') && kpAnchor() === inp) { kpClose(); return; }
  kpOpen(inp);
}, true);
document.addEventListener('pointerdown', e => {
  if (KP.el && !KP.el.classList.contains('hidden') && !KP.el.contains(e.target) && !(e.target.closest && (e.target.closest('input[type=color]') === kpAnchor() || e.target.closest(KP_HANDLES)))) kpClose();
  if (KS.el && !KS.el.classList.contains('hidden') && !KS.el.contains(e.target) && !(e.target.closest && (e.target.closest('select') === KS.sel || e.target.closest(KP_HANDLES)))) kselClose();
}, true);
document.addEventListener('keydown', e => { if (e.key === 'Escape' && KP.el && !KP.el.classList.contains('hidden')) { e.stopPropagation(); e.preventDefault(); kpClose(); } }, true);

/* ---- the font lists: the same idea, every font shown in its own lettering, with a search box ---- */
const KS = { el: null, sel: null, raf: 0, key: '' };
const KS_SELECTOR = 'select[id$="-font"], .im-st-card select';
function kselBuild() {
  if (KS.el) return KS.el;
  const d = document.createElement('div'); d.id = 'ksel'; d.className = 'ksel hidden'; d.setAttribute('role', 'listbox');
  d.innerHTML = '<input class="ks-q" placeholder="Search fonts" spellcheck="false" aria-label="Search"><div class="ks-list"></div>';
  document.body.appendChild(d); KS.el = d;
  const q = d.querySelector('.ks-q');
  q.addEventListener('input', () => kselFill(q.value));
  q.addEventListener('keydown', e => {
    e.stopPropagation();
    const items = [...d.querySelectorAll('.ks-o')], cur = d.querySelector('.ks-o.hi'); let i = items.indexOf(cur);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); i = Math.max(0, Math.min(items.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1))); items.forEach(x => x.classList.remove('hi')); if (items[i]) { items[i].classList.add('hi'); items[i].scrollIntoView({ block: 'nearest' }); } }
    else if (e.key === 'Enter') { e.preventDefault(); if (cur) kselPick(cur.dataset.v); }
    else if (e.key === 'Escape') { e.preventDefault(); kselClose(); }
  });
  d.addEventListener('click', e => { const o = e.target.closest('.ks-o'); if (o) kselPick(o.dataset.v); });
  return d;
}
function kselFill(q) {
  const s = KS.sel; if (!s) return; q = String(q || '').toLowerCase().trim();
  const out = [];
  for (const node of s.children) {
    const opts = node.tagName === 'OPTGROUP' ? [...node.children] : [node];
    const rows = opts.filter(o => !q || o.textContent.toLowerCase().includes(q)).map(o => {
      const fam = /font/i.test(s.id) ? o.value : '';
      return `<div class="ks-o${o.value === s.value ? ' on hi' : ''}" data-v="${esc(o.value)}"${fam ? ` style="font-family:'${esc(fam).replace(/'/g, '')}',sans-serif"` : ''}>${esc(o.textContent)}</div>`;
    });
    if (rows.length) out.push((node.tagName === 'OPTGROUP' ? `<div class="ks-g">${esc(node.label)}</div>` : '') + rows.join(''));
  }
  KS.el.querySelector('.ks-list').innerHTML = out.join('') || '<div class="ks-none">No font with that name</div>';
  const on = KS.el.querySelector('.ks-o.on'); if (on && !q) on.scrollIntoView({ block: 'center' });
}
function kselPick(v) {
  const s = KS.sel && KS.sel.isConnected ? KS.sel : (KS.key ? document.querySelector(KS.key) : null); kselClose();
  if (!s || s.value === v) return; s.value = v; s.dispatchEvent(new Event('input', { bubbles: true })); s.dispatchEvent(new Event('change', { bubbles: true }));
}
function kselPlace() {
  if (!KS.el || KS.el.classList.contains('hidden')) return;
  const s = KS.sel && KS.sel.isConnected ? KS.sel : (KS.key ? document.querySelector(KS.key) : null); if (!s) { kselClose(); return; } KS.sel = s;
  const r = s.getBoundingClientRect(); if (!r.width) { kselClose(); return; }
  const d = KS.el, w = Math.max(240, r.width), h = Math.min(380, innerHeight - 24);
  d.style.width = w + 'px'; d.style.maxHeight = h + 'px';
  let y = r.bottom + 4; if (y + Math.min(h, d.offsetHeight) > innerHeight - 8) y = Math.max(8, r.top - Math.min(h, d.offsetHeight) - 4);
  d.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left)) + 'px'; d.style.top = y + 'px';
  KS.raf = requestAnimationFrame(kselPlace);
}
function kselOpen(s) {
  kselBuild(); kpClose(); KS.sel = s; KS.key = s.id ? '#' + CSS.escape(s.id) : '';
  KS.el.classList.remove('hidden'); const q = KS.el.querySelector('.ks-q'); q.value = ''; q.classList.toggle('hidden', s.options.length < 12);
  kselFill(''); cancelAnimationFrame(KS.raf); kselPlace(); setTimeout(() => q.focus({ preventScroll: true }), 0);
}
function kselClose() { if (!KS.el || KS.el.classList.contains('hidden')) return; cancelAnimationFrame(KS.raf); KS.el.classList.add('hidden'); KS.sel = null; KS.key = ''; }
document.addEventListener('mousedown', e => {
  const s = e.target.closest && e.target.closest(KS_SELECTOR); if (!s || s.disabled || e.button !== 0) return;
  e.preventDefault();                                     /* no system drop-down window */
  if (KS.sel === s && KS.el && !KS.el.classList.contains('hidden')) { kselClose(); return; }
  try { s.focus({ preventScroll: true }); } catch (x) {}
  kselOpen(s);
}, true);
document.addEventListener('keydown', e => {
  const s = e.target && e.target.matches && e.target.matches(KS_SELECTOR) ? e.target : null;
  if (s && (e.key === 'Enter' || e.key === ' ' || (e.altKey && e.key === 'ArrowDown'))) { e.preventDefault(); kselOpen(s); }
}, true);
