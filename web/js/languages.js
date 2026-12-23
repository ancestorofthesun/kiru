/* ============================================================ languages
   Translations are plain JSON files in the "locales" folder ({ "name": "Svenska", "strings": { "English text": "Svensk text" } }).
   Kiru's own words are swapped right in the page: every piece of text and every tooltip is looked up, and anything a file
   does not have stays in English. Add a file there and it shows up in Settings > Language. */
const I18N = { lang: 'en', dict: null, pats: [], seen: new WeakMap(), attrs: new WeakMap(), obs: null, list: [{ code: 'en', name: 'English' }], ATTR: ['title', 'placeholder', 'aria-label'] };
const I18N_SKIP = 'script,style,textarea,[contenteditable],[data-noi18n],.nm,code,kbd';
const I18N_SKIPA = I18N_SKIP.replace('textarea,', '');
const i18nSplit = k => /^([^\p{L}\p{N}]*)([\s\S]*?)([^\p{L}\p{N}]*)$/u.exec(k);
function i18nLook(key, depth = 0) {             // -> the translation, or null (= leave the English)
  const D = I18N.dict; if (!D || !key) return null;
  if (typeof D[key] === 'string') return D[key];
  const m = i18nSplit(key);                                   // "➤ Selection", "Export…", "Theme:" -> look up the words, keep the signs around them
  if (m && m[2] && m[2] !== key && typeof D[m[2]] === 'string') return m[1] + D[m[2]] + m[3];
  const cc = key.indexOf(': ');                                // "Choose: Anime pop", "Glow: drag to change it": both halves are looked up on their own
  if (cc > 0 && depth < 2) { const ta = i18nLook(key.slice(0, cc), depth + 1), tb = i18nLook(key.slice(cc + 2), depth + 1);
    if (ta != null || tb != null) return (ta ?? key.slice(0, cc)) + (typeof D.__sep__ === 'string' ? D.__sep__ : ': ') + (tb ?? key.slice(cc + 2)); }      // (a name half, like a font, stays as it is)
  const core = m && m[2] ? m[2] : key;
  for (const [re, out, names] of I18N.pats) { for (const [txt, pre, post] of [[key, '', ''], [core, m ? m[1] : '', m ? m[3] : '']]) { const r = re.exec(txt);      // "Set the speed to 50%": the % belongs to the pattern
    if (r) { const v = {}; names.forEach((nm, i) => { v[nm] = r[i + 1]; }); return pre + out.replace(/\{(\d|t|n)\}/g, (_, nm) => v[nm] != null ? v[nm] : '') + post; } } }
  const cd = key.indexOf(' · ');                               // "61 cuts · 0:30 long", "Save project · Ctrl+S": every part on its own
  if (cd > 0 && depth < 4) { const ps = key.split(' · '), tr = ps.map(p => i18nLook(p, depth + 1));
    if (tr.some(x => x != null)) return ps.map((p, i) => tr[i] ?? p).join(' · '); }
  return null;
}
function i18nStr(src) {              // one string -> what to show
  const key = src.replace(/\s+/g, ' ').trim(); if (!key || key.length > 400 || !/\p{L}/u.test(key)) return src;
  const tr = i18nLook(key); if (tr == null) return src;
  return /^\s*/.exec(src)[0] + tr + /\s*$/.exec(src)[0];
}
function i18nText(n) {
  const cur = n.nodeValue; let o = I18N.seen.get(n);
  if (!o || o.shown !== cur) { o = { src: cur, shown: cur }; I18N.seen.set(n, o); }      // the app wrote something new here: that is the English now
  const out = i18nStr(o.src), q = n.parentElement; if (q && q.tagName === 'OPTION' && !q.hasAttribute('value')) q.setAttribute('value', o.src.replace(/\s+/g, ' ').trim());      // (without this a translated option is another value, and the list goes blank)
  o.shown = out; if (out !== cur) n.nodeValue = out;
}
function i18nAttr(el) {
  let rec = I18N.attrs.get(el);
  for (const a of I18N.ATTR) { if (!el.hasAttribute(a)) continue; const cur = el.getAttribute(a); if (!rec) { rec = {}; I18N.attrs.set(el, rec); }
    let o = rec[a]; if (!o || o.shown !== cur) o = rec[a] = { src: cur, shown: cur };
    const out = i18nStr(o.src); o.shown = out; if (out !== cur) el.setAttribute(a, out); }
}
function i18nWalk(root) {
  if (root.nodeType === 3) { if (root.parentElement && !root.parentElement.closest(I18N_SKIP)) i18nText(root); return; }
  if (root.nodeType !== 1 || root.closest(I18N_SKIP)) return;
  i18nAttr(root); for (const el of root.querySelectorAll('[title],[placeholder],[aria-label]')) if (!(el.parentElement || el).closest(I18N_SKIPA)) i18nAttr(el);
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: n => n.parentElement && n.parentElement.closest(I18N_SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT });
  const all = []; while (w.nextNode()) all.push(w.currentNode); for (const n of all) i18nText(n);
}
function i18nWatch(on) {
  if (I18N.obs) { I18N.obs.disconnect(); I18N.obs = null; } if (!on) return;
  I18N.obs = new MutationObserver(recs => { for (const r of recs) {
    if (r.type === 'characterData') { if (r.target.parentElement && !r.target.parentElement.closest(I18N_SKIP)) i18nText(r.target); }
    else if (r.type === 'attributes') { if (!(r.target.parentElement || r.target).closest(I18N_SKIPA)) i18nAttr(r.target); }
    else for (const n of r.addedNodes) i18nWalk(n); } });
  I18N.obs.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: I18N.ATTR });
}
const T = s => I18N.dict ? i18nStr(s) : s;       // for text that never reaches the page as its own node (confirm boxes, canvas labels)
async function i18nSet(code, save) {
  let dict = null, pats = [];
  if (code && code !== 'en') {
    try { const j = await fetch('/api/i18n/' + encodeURIComponent(code)).then(r => r.ok ? r.json() : null);
      if (j && j.strings) { dict = j.strings; for (const [k, v] of Object.entries(j.patterns || {})) { try { const names = [];          // {0} {1} = a number, {t} = a track name, {n} = a file or layer name
        const src = k.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{(\d|t|n)\}/g, (_, nm) => { names.push(nm); return nm === 'n' ? '(.{1,160}?)' : nm === 't' ? '([AV]\\d)' : '(\\d[\\d.,:]*)'; });
        pats.push([new RegExp('^' + src + '$'), v, names]); } catch (e) {} } } } catch (e) {}
    if (!dict) { toast('That language file could not be loaded, so Kiru stays in English.', 'bad'); code = 'en'; }
  } else code = 'en';
  I18N.lang = code; I18N.dict = dict; I18N.pats = pats; document.documentElement.lang = code;
  i18nWatch(false); i18nWalk(document.body); i18nWatch(!!dict);
  if (save) { SET.lang = code; setSave(); }
  $('#set-lang').value = code; TL.dirtyTL = true;
  const it = I18N.list.find(l => l.code === code);
  $('#set-lang-note').textContent = code === 'en' ? 'Kiru\'s own words change at once. Anything not translated yet stays in English.' : `${it && it.count ? it.count + ' phrases are translated. ' : ''}Anything not translated yet stays in English. The files are in the "locales" folder: you can correct or add to them.`;
}
(async function i18nInit() {
  let def = 'en';                       // until a language is picked in Settings: the installer's choice, else the computer's language
  try { const j = await fetch('/api/i18n').then(r => r.json()); if (j.languages && j.languages.length) I18N.list = j.languages; if (j.default) def = j.default; } catch (e) {}
  $('#set-lang').innerHTML = I18N.list.map(l => `<option value="${esc(l.code)}">${esc(l.name)}</option>`).join('');
  $('#set-lang').onchange = e => i18nSet(e.target.value, true);
  const want = SET.lang || def;
  if (want !== 'en' && I18N.list.some(l => l.code === want)) i18nSet(want, false); else $('#set-lang').value = 'en';
})();
volApply(); setMirror();
setInterval(gPaint, 400);
imPanel(); imPaintOpts();
$('#tl-bg').onclick = async () => {
  if (!TL.clips.length) { tlMsg('The timeline is empty.'); return; }
  if (TL.playing) tlPause();
  tlExportClose(); await fontsReady();
  let plan; try { plan = tlPlan(tlExportClips()); } catch (e) { tlMsg('Can\u2019t export it yet: ' + e.message); return; }
  bgExport('tl', plan, `timeline_${qStamp()}`, tlMsg);
};
$('#tl-queue').onclick = async () => {
  if (!TL.clips.length) { tlMsg('The timeline is empty.'); return; }
  if (TL.playing) tlPause();
  tlExportClose(); await fontsReady();
  let plan; try { plan = tlPlan(tlExportClips()); } catch (e) { tlMsg('Can’t add it yet: ' + e.message); return; }
  qAsk('tl', plan, `timeline_${qStamp()}`, `This Timeline sequence is saved into the queue <b>exactly as it is now</b> (${tlW()}×${tlH()}). Changes you make afterwards don’t touch it.`);
};
