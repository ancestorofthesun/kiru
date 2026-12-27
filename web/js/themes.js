const THEMES = [
  ['dark', 'Kiru Night', 0, '', '#7fdcc4', '#a99cf0'], ['midnight', 'Midnight', 0, '', '#7fdcc4', '#9d7bff'], ['oled', 'OLED Black', 0, '', '#7fdcc4', '#a99cf0'], ['light', 'Daylight', 1, '', '#35b897', '#6b5cc8'],
  ['grape', 'Grape', 0, '#7a45c9', '#bd9dff', '#f59ac9'], ['sakura', 'Sakura Night', 0, '#c2487e', '#f79ac0', '#ffc3a0'], ['crimson', 'Crimson', 0, '#b8323f', '#f58a92', '#f7b27c'], ['ember', 'Ember', 0, '#a8602a', '#f5b07a', '#f28d92'],
  ['gold', 'Ink and Gold', 0, '#6d6248', '#ecca7c', '#e8a27a'], ['forest', 'Forest', 0, '#3f8a56', '#a5dc94', '#7cd3c4'], ['ocean', 'Ocean', 0, '#2f74a8', '#7cc4f7', '#8fe0d0'],
  ['blossom', 'Blossom', 1, '#ee6c9c', '#e2699a', '#f0906c'], ['lavender', 'Lavender', 1, '#8f6fe6', '#8a6fe0', '#dc6cae'], ['sky', 'Sky', 1, '#4f9fe8', '#3d8fdc', '#6a7ce0'], ['peach', 'Peach', 1, '#f09a5c', '#e0803f', '#dc5f7c']];
const ACCENTS = [['mint', 'Mint', '#7fdcc4'], ['blue', 'Blue', '#7db8f7'], ['pink', 'Pink', '#f593c3'], ['purple', 'Purple', '#b7a1fa'], ['gold', 'Gold', '#f0cd74'], ['orange', 'Orange', '#f4ab7c'], ['red', 'Red', '#f28d92'], ['lime', 'Lime', '#c1e37c']];
const LOOK = Object.assign({ id: 'dark', accent: '', main: '#7a45c9', light: false, grad: false }, (() => { try {
  const l = JSON.parse(localStorage.getItem('kiru.look') || 'null'); if (l && typeof l === 'object') return l;
  const t = localStorage.getItem('kiru.theme'), a = ACCENTS.find(x => x[0] === localStorage.getItem('kiru.accent')); return { id: THEMES.some(x => x[0] === t) ? t : 'dark', accent: a && a[0] !== 'mint' ? a[2] : '' };
} catch (e) { return {}; } })());
const HEX = /^#[0-9a-f]{6}$/i, hexRgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const hexMix = (h, k, to) => '#' + hexRgb(h).map(c => Math.round(c + (to - c) * k).toString(16).padStart(2, '0')).join('');
function hexHsl(h) { const [r, g, b] = hexRgb(h).map(v => v / 255), M = Math.max(r, g, b), m = Math.min(r, g, b), d = M - m, l = (M + m) / 2; if (!d) return [0, 0, l]; const u = M === r ? ((g - b) / d + 6) % 6 : M === g ? (b - r) / d + 2 : (r - g) / d + 4; return [u * 60, d / (1 - Math.abs(2 * l - 1)), l]; }
const lumOf = h => { const [r, g, b] = hexRgb(h).map(v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
const contrast = (a, b) => { const x = lumOf(a), y = lumOf(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
function lookSurfaces(main, light) {
  const [h, s] = hexHsl(main), H = Math.round(h), k = Math.min(1, s * 1.5), c = (sat, l, a) => a == null ? `hsl(${H} ${Math.round(sat * k)}% ${l}%)` : `hsl(${H} ${Math.round(sat * k)}% ${l}% / ${a})`;
  return light ? { '--bg': c(48, 87), '--bg-0': c(44, 84), '--bg-1': c(55, 94), '--bg-2': c(60, 94), '--bg-3': c(58, 89), '--well': c(40, 80), '--panel': c(75, 98.4), '--panel2': c(60, 30, .06), '--glass': c(80, 99), '--line': c(50, 30, .11), '--line2': c(50, 30, .22), '--dim3': c(24, 74), '--text': c(34, 14), '--dim': c(20, 33), '--dim2': c(16, 43), '--hi': c(34, 14) }
    : { '--bg': c(34, 7.5), '--bg-0': c(32, 10), '--bg-1': c(34, 9), '--bg-2': c(30, 16.5), '--bg-3': c(30, 22), '--well': c(36, 5), '--panel': c(32, 12.4), '--panel2': c(80, 90, .055), '--glass': c(30, 15.5), '--line': c(80, 88, .09), '--line2': c(80, 88, .18), '--dim3': c(20, 36), '--text': c(36, 93), '--dim': c(20, 74), '--dim2': c(16, 60), '--hi': c(40, 96) };
}
function lookAccent(ac, ac2, light, grad) {
  let a = ac; if (light) for (let i = 0; i < 12 && contrast(a, '#ffffff') < 2.4; i++) a = hexMix(a, .08, 0); else for (let i = 0; i < 12 && contrast(a, '#191926') < 4.5; i++) a = hexMix(a, .1, 255);
  let tx = a; for (let i = 0; i < 16 && contrast(tx, light ? '#f4f2f8' : '#191926') < (light ? 4.8 : 6.5); i++) tx = hexMix(tx, .08, light ? 0 : 255);
  const [r, g, b] = hexRgb(a), dark = hexMix(a, .84, 0), ink = contrast(dark, a) >= 4.2 ? dark : contrast('#ffffff', a) > contrast('#0a0a12', a) ? '#ffffff' : '#0a0a12', second = contrast(ink, ac2) >= 4 ? ac2 : hexMix(ac2, .3, lumOf(ink) < .3 ? 255 : 0);
  return { '--accent': a, '--accent-line': light ? hexMix(a, .12, 0) : a, '--canvas-accent': a, '--accent-text': tx, '--accent-soft': `rgba(${r},${g},${b},${light ? .16 : .14})`, '--accent-ink': ink, '--accent2': ac2, '--accent2-text': light ? hexMix(ac2, .3, 0) : hexMix(ac2, .15, 255), '--grad': grad ? `linear-gradient(115deg,${a},${second})` : 'var(--accent)' };
}
const TCOL = { cut: '#26263a', bar: '#4b4a68', dim: '#8886a0', speed: '#a99cf0' };
function setTheme(t) {
  if (t && (t === 'own' || THEMES.some(x => x[0] === t))) LOOK.id = t;
  const own = LOOK.id === 'own', T0 = own ? null : THEMES.find(x => x[0] === LOOK.id) || THEMES[0], light = own ? !!LOOK.light : !!T0[2], main = own ? LOOK.main : T0[3], pick = HEX.test(LOOK.accent) ? LOOK.accent : '';
  const root = document.documentElement, ac = pick || (own ? '#7fdcc4' : T0[4]), ac2 = pick || own ? secondOf(ac) : T0[5];
  root.dataset.theme = light ? 'light' : ['oled', 'midnight'].includes(LOOK.id) ? LOOK.id : 'dark'; root.toggleAttribute('data-grad', !!LOOK.grad);
  const css = (sel, o) => sel + '{' + Object.entries(o).map(([k, v]) => k + ':' + v).join(';') + '}', tint = HEX.test(main || ''), acc = pick || own || tint || LOOK.grad, dk = light && ac === T0?.[4] ? hexMix(ac, .25, 255) : ac;
  const el = $('#theme-css') || document.head.appendChild(Object.assign(document.createElement('style'), { id: 'theme-css' }));
  el.textContent = css(':root:root', { ...(tint ? lookSurfaces(main, light) : {}), ...(acc ? lookAccent(ac, ac2, light, LOOK.grad) : {}) }) + (light ? css(':root:root[data-theme=light] .darkzone', { ...(tint ? lookSurfaces(main, false) : {}), ...(acc ? lookAccent(dk, ac2, false, LOOK.grad) : {}) }) : '');
  try { localStorage.setItem('kiru.look', JSON.stringify(LOOK)); localStorage.setItem('kiru.theme', root.dataset.theme); } catch (e) {}
  const zone = getComputedStyle($('#tray') || root), v = (k, d) => zone.getPropertyValue(k).trim() || d; ACC = v('--canvas-accent', '#7fdcc4'); ACC_RGB = hexRgb(ACC).join(',');
  Object.assign(TCOL, { cut: v('--bg-3', TCOL.cut), bar: v('--dim3', TCOL.bar), dim: v('--dim2', TCOL.dim), speed: v('--accent2', TCOL.speed) });
  try { const b = kShell(); if (b) { b.theme(root.dataset.theme); const s = getComputedStyle(root), o = {}; for (const k of ['--bg', '--panel', '--bg-3', '--panel2', '--line', '--text', '--dim', '--accent', '--accent-ink', '--grad']) o[k] = s.getPropertyValue(k).trim(); b.look(o); } } catch (e) {}
}
const secondOf = h => { const [H, s, l] = hexHsl(h), a = s * Math.min(l, 1 - l), f = n => { const k = (n + ((H + 48) % 360) / 30) % 12; return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0'); }; return '#' + f(0) + f(8) + f(4); };
function lookSet(o) { Object.assign(LOOK, o); setTheme(); cbApply(); try { TL.dirtyTL = true; } catch (e) {} }
function themeCard(t) {
  const [id, name, light, main, ac, ac2] = t, hand = { dark: ['#0f0f18', '#191926', '#2a2a3f'], midnight: ['#050716', '#0b0f2b', '#1c2456'], oled: ['#000', '#0c0c10', '#1d1d24'], light: ['#dddde8', '#f8f7fc', '#dedcec'] }[id], s = hand ? null : lookSurfaces(main, light), [bg, pn, b3] = hand || [s['--bg'], s['--panel'], s['--bg-3']];
  return `<button class="th-card${LOOK.id === id ? ' on' : ''}" data-th="${id}"><i class="th-pic" style="background:${bg}"><b style="background:${pn}"></b><b style="background:${pn}"><u style="background:${ac}"></u><u style="background:${ac2}"></u><u style="background:${b3}"></u></b><b style="background:${pn}"></b></i><span>${name}</span></button>`;
}
function themePaint() {
  cbPaint();
  $('#set-theme').innerHTML = THEMES.map(themeCard).join('') + themeCard(['own', 'Your own', LOOK.light, HEX.test(LOOK.main) ? LOOK.main : '#7a45c9', HEX.test(LOOK.accent) ? LOOK.accent : '#7fdcc4', secondOf(HEX.test(LOOK.accent) ? LOOK.accent : '#7fdcc4')]);
  $('#set-own').classList.toggle('hidden', LOOK.id !== 'own'); $('#set-main').value = LOOK.main; document.querySelectorAll('#set-ownmode button').forEach(b => b.classList.toggle('on', (b.dataset.v === 'light') === !!LOOK.light));
  const cur = (LOOK.accent || '').toLowerCase(), mine = cur && !ACCENTS.some(a => a[2] === cur);
  $('#set-accent').innerHTML = `<button class="set-acc${cur ? '' : ' on'}" data-acc="" style="--c:${LOOK.id === 'own' ? '#7fdcc4' : (THEMES.find(t => t[0] === LOOK.id) || THEMES[0])[4]}"><i></i><span>From the theme</span></button>` + ACCENTS.map(a => `<button class="set-acc${a[2] === cur ? ' on' : ''}" data-acc="${a[2]}" style="--c:${a[2]}"><i></i><span>${a[1]}</span></button>`).join('');
  $('#set-accown').value = mine ? cur : cur || '#7fdcc4'; $('#set-accown').classList.toggle('on', !!mine); $('#set-grad').checked = !!LOOK.grad;
}
const CB_M = { protan: [.763, .273, -.036, -.076, 1.143, -.067, -.037, .016, 1.021], deutan: [.677, .536, -.213, .008, 1.07, -.078, .243, -.35, 1.107], tritan: [.936, -.08, .144, -.063, 1.272, -.209, -.076, -.002, 1.078], mono: [.178, 1.157, -.335, .178, 1.157, -.335, .178, 1.157, -.335] };
const cbMatrix = (kind, k) => [1, 0, 0, 0, 1, 0, 0, 0, 1].map((v, i) => v + (CB_M[kind][i] - v) * k);
function cbApply() {
  const on = !!CB_M[LOOK.cb], m = on ? cbMatrix(LOOK.cb, clamp(LOOK.cbk ?? 100, 0, 100) / 100).map(v => +v.toFixed(5)) : null, vals = m ? `${m.slice(0, 3).join(' ')} 0 0 ${m.slice(3, 6).join(' ')} 0 0 ${m.slice(6).join(' ')} 0 0 0 0 0 1 0` : '';
  document.documentElement.toggleAttribute('data-cb', on); if (vals) $('#cb-m').setAttribute('values', vals);
  try { const b = kShell(); if (b) b.look({ '--cb': vals }); } catch (e) {}
}
function cbPaint() { document.querySelectorAll('#set-cb button').forEach(b => b.classList.toggle('on', b.dataset.cb === (LOOK.cb || ''))); $('#set-cbk-row').classList.toggle('hidden', !LOOK.cb); $('#set-cbk').value = LOOK.cbk ?? 100; $('#set-cbk-v').textContent = (LOOK.cbk ?? 100) + '%'; }
