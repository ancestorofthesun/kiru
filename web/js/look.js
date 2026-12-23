/* ---- Polish on the preview: same timing, curves and layers as the render */
function introSig(g) {
  const it = S.polish.intro; if (!it.on) return 0;
  const N = Math.max(1, Math.round(it.dur * FPS)); if (g < 0 || g >= N) return 0;
  const q = (g + 0.5) / N, sig = INTRO_SIG * it.amt / 100 * (1 - q * q * (3 - 2 * q));
  return sig >= INTRO_LEVELS[0] * 0.75 ? nearest(INTRO_LEVELS, sig) : 0;
}
const hexRGB = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
const mixHex = (c, d, k) => { const a = hexRGB(c), b = hexRGB(d); return 'rgb(' + a.map((x, i) => Math.round(x + (b[i] - x) * k)).join(',') + ')'; };
/* ---- Look: the grade over the whole edit. An SVG filter with the render's exact maths (app.py look_filters) ---- */
const lookC = document.createElement('canvas');
const LOOK0 = { on: false, contrast: 100, bright: 0, sat: 100, temp: 0, tint: 0, vig: 0, sharp: 0, glow: 0 };
const LOOK_KEYS = ['contrast', 'bright', 'sat', 'temp', 'tint', 'vig', 'sharp', 'glow'], GLOW_SIGMA = 26, GLOW_GAIN = 0.85;
const LOOKS = [['Neutral', {}], ['4K crisp', { contrast: 106, sat: 110, sharp: 45 }], ['Dreamy glow', { contrast: 104, bright: 10, sat: 112, temp: 14, glow: 60, sharp: 30 }], ['Dark moody', { contrast: 128, bright: -16, sat: 82, temp: -22, vig: 30, sharp: 35 }], ['Anime pop', { contrast: 112, sat: 135, bright: 2 }], ['Moody', { contrast: 122, sat: 78, bright: -5, temp: -18, vig: 38 }],
  ['Warm film', { contrast: 108, sat: 92, temp: 32, tint: 6, vig: 22 }], ['Ice', { contrast: 110, sat: 88, temp: -40, vig: 15 }],
  ['Neon night', { contrast: 128, sat: 160, bright: -4, tint: 14, vig: 30 }], ['Mono', { contrast: 118, sat: 0, vig: 25 }]];
function lookMatrix(L) {
  const s = L.sat / 100, t = L.temp / 100, n = L.tint / 100;
  const m = [[.213 + .787 * s, .715 - .715 * s, .072 - .072 * s], [.213 - .213 * s, .715 + .285 * s, .072 - .072 * s], [.213 - .213 * s, .715 - .715 * s, .072 + .928 * s]];
  const g = [1 + .12 * t + .05 * n, 1 - .10 * n, 1 - .12 * t + .05 * n];
  return m.map((r, i) => r.map(v => v * g[i]));
}
const lookHas = L => !!(L && (L.contrast !== 100 || L.bright || L.sat !== 100 || L.temp || L.tint || L.vig || L.sharp || L.glow));
const lookSegs = () => (S.polish.look && S.polish.look.segs) || [];
const lookActive = () => { const L = S.polish.look; return !!(L && L.on && (lookSegs().length ? lookSegs().some(g => lookHas(g.look)) : lookHas(L))); };
/* the look in force at edit time u (s from the start of the edit): a part's own look when the edit has parts, else the whole-edit look */
function lookAt(u) { const sg = lookSegs(); if (!sg.length) return S.polish.look; const g = sg.find(x => u >= x.a - 1e-6 && u < x.b - 1e-6); return g ? g.look : null; }
/* the look the sliders edit: the chosen part, or the whole edit */
function lookEdit() { const sg = lookSegs(); if (!sg.length) return S.polish.look; S.lkSel = clamp(S.lkSel | 0, 0, sg.length - 1); return sg[S.lkSel].look; }
let lookSig = '';
function lookFilter(L) {
  const sig = JSON.stringify(L); if (sig === lookSig) return; lookSig = sig;
  const c = L.contrast / 100, b = L.bright / 100, m = lookMatrix(L), ic = (0.5 - 0.5 * c + b).toFixed(4);
  const k = Math.round((L.sharp || 0) / 100 * 20) / 20;
  $('#k-look').innerHTML = (k ? `<feConvolveMatrix order="3" preserveAlpha="true" edgeMode="duplicate" kernelMatrix="0 ${-k} 0 ${-k} ${1 + 4 * k} ${-k} 0 ${-k} 0"/>` : '') + `<feComponentTransfer><feFuncR type="linear" slope="${c}" intercept="${ic}"/><feFuncG type="linear" slope="${c}" intercept="${ic}"/><feFuncB type="linear" slope="${c}" intercept="${ic}"/></feComponentTransfer>` +
    `<feColorMatrix type="matrix" values="${m.map(r => r.map(v => v.toFixed(5)).join(' ') + ' 0 0').join(' ')} 0 0 0 1 0"/>`;
}
/* the same look on the graphics card (sharpen, contrast / brightness, colour), so it keeps up while playing; null when WebGL is not there */
const LGL = {};
function lookGL(L) {
  const G = LGL; if (G.fail) return null;
  try {
    if (!G.cv) {
      G.cv = document.createElement('canvas'); const gl = G.gl = G.cv.getContext('webgl', { alpha: false, antialias: false, depth: false, preserveDrawingBuffer: true }); if (!gl) { G.fail = true; return null; }
      const sh = (t, src) => { const o = gl.createShader(t); gl.shaderSource(o, src); gl.compileShader(o); return o; }, pr = gl.createProgram();
      gl.attachShader(pr, sh(gl.VERTEX_SHADER, 'attribute vec2 p;varying vec2 v;void main(){v=vec2(p.x*.5+.5,.5-p.y*.5);gl_Position=vec4(p,0.,1.);}'));
      gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, 'precision highp float;varying vec2 v;uniform sampler2D s;uniform vec2 px;uniform float k,c,b;uniform mat3 m;' +
        'void main(){vec3 a=texture2D(s,v).rgb;if(k>0.)a=clamp(a*(1.+4.*k)-k*(texture2D(s,v+vec2(px.x,0.)).rgb+texture2D(s,v-vec2(px.x,0.)).rgb+texture2D(s,v+vec2(0.,px.y)).rgb+texture2D(s,v-vec2(0.,px.y)).rgb),0.,1.);' +
        'a=clamp((a-.5)*c+.5+b,0.,1.);gl_FragColor=vec4(clamp(m*a,0.,1.),1.);}'));
      gl.linkProgram(pr); if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) { G.fail = true; return null; } gl.useProgram(pr);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      const p = gl.getAttribLocation(pr, 'p'); gl.enableVertexAttribArray(p); gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture()); for (const [n, w] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, n, w);
      G.u = {}; for (const n of ['px', 'k', 'c', 'b', 'm']) G.u[n] = gl.getUniformLocation(pr, n);
    }
    const gl = G.gl, u = G.u, m = lookMatrix(L); if (gl.isContextLost()) { delete G.cv; return null; }
    if (G.cv.width !== W || G.cv.height !== H) { G.cv.width = W; G.cv.height = H; } gl.viewport(0, 0, W, H);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, stage);
    gl.uniform2f(u.px, 1 / W, 1 / H); gl.uniform1f(u.k, Math.round((L.sharp || 0) / 100 * 20) / 20); gl.uniform1f(u.c, L.contrast / 100); gl.uniform1f(u.b, L.bright / 100);
    gl.uniformMatrix3fv(u.m, false, [0, 1, 2].flatMap(j => m.map(r => r[j])));
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); return G.cv;
  } catch (e) { G.fail = true; return null; }
}
function drawLook() {
  if (!lookActive()) return;
  const L = lookAt(Math.floor((S.t - S.a) * FPS + 1e-6) / FPS); if (!L || !lookHas(L)) return;
  if (lookC.width !== W || lookC.height !== H) { lookC.width = W; lookC.height = H; }
  const x = lookC.getContext('2d'), gl = lookGL(L); x.clearRect(0, 0, W, H);
  if (gl) x.drawImage(gl, 0, 0);
  else { lookFilter(L); x.filter = 'url(#k-look)'; x.drawImage(stage, 0, 0); x.filter = 'none'; }
  sctx.setTransform(1, 0, 0, 1, 0, 0); sctx.drawImage(lookC, 0, 0);
  if (L.glow > 0 && !S.fxLite) {                     // glow: the bright parts (val^2), blurred, screened back (= app.py look_graph)
    if (!drawLook.g) drawLook.g = document.createElement('canvas'); const gc = drawLook.g; if (gc.width !== W || gc.height !== H) { gc.width = W; gc.height = H; }
    const gx = gc.getContext('2d'); gx.clearRect(0, 0, W, H); gx.filter = `url(#k-glow) blur(${(GLOW_SIGMA * W / 1920).toFixed(2)}px)`; gx.drawImage(lookC, 0, 0); gx.filter = 'none';
    sctx.globalCompositeOperation = 'screen'; sctx.globalAlpha = GLOW_GAIN * L.glow / 100; sctx.drawImage(gc, 0, 0); sctx.globalAlpha = 1; sctx.globalCompositeOperation = 'source-over';
  }
  if (L.vig > 0) {                                   // FFmpeg vignette: brightness ~ cos^4(angle * d), d = distance / half-diagonal
    const a = L.vig / 100 * 0.95, R = Math.hypot(W / 2, H / 2), gr = sctx.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, R);
    for (let i = 0; i <= 16; i++) { const d = i / 16; gr.addColorStop(d, `rgba(0,0,0,${(1 - Math.pow(Math.cos(Math.atan(d * Math.tan(a))), 4)).toFixed(4)})`); }
    sctx.fillStyle = gr; sctx.fillRect(0, 0, W, H);
  }
}
function paintLook() {
  const G = S.polish.look, L = lookEdit(), sg = lookSegs();
  $('#lk-on').checked = !!G.on; $('#lk-body').classList.toggle('off', !G.on);
  for (const k of LOOK_KEYS) { if (L[k] == null) L[k] = LOOK0[k]; const el = $('#lk-' + k); el.value = L[k]; $('#lk-' + k + '-v').textContent = (k === 'contrast' || k === 'sat') ? L[k] + '%' : (L[k] > 0 && !['vig', 'sharp', 'glow'].includes(k) ? '+' : '') + L[k]; }
  $('#lk-presets').innerHTML = LOOKS.map(([n, v], i) => `<button data-i="${i}" class="${LOOK_KEYS.every(k => (v[k] ?? LOOK0[k]) === L[k]) ? 'on' : ''}">${n}</button>`).join('');
  $('#lk-segs').classList.toggle('hidden', !sg.length);
  if (sg.length) $('#lk-segs').innerHTML = '<span class="sub">This edit has ' + sg.length + ' looks. Pick the part to adjust:</span><div class="seg mini">' + sg.map((g, i) => `<button data-g="${i}" class="${i === S.lkSel ? 'on' : ''}">${esc(g.name || 'Part ' + (i + 1))} &middot; ${fmt2(g.a)}&ndash;${fmt2(g.b)}</button>`).join('') + '</div><button class="link" id="lk-one" title="Use one look for the whole edit instead">one look for everything</button>';
}

function drawPolish(g, gv) {
  if (gv == null) gv = g;
  const k = W / OW, G = gv / FPS;          // title + watermark run on the whole video's clock (intro included)
  const sig = introActive() ? (gv >= introFrames() ? seqSig(gv) : 0) : introSig(g);
  if (sig && S.fxLite) fxSkipped = true;
  else if (sig) {   // blurred copy over the sharp frame (keeps the edges from going dark)
    withTmp(() => sctx.drawImage(stage, 0, 0), tmpC);
    sctx.filter = `blur(${(sig * k).toFixed(2)}px)`; sctx.drawImage(tmpC, 0, 0); sctx.filter = 'none';
  }
  const tt = S.polish.title, txt = tt.text.trim();
  if (tt.on && txt) {
    const tau = G - tt.start, D = Math.max(2, Math.round(tt.dur * FPS)) / FPS;
    const al = clamp(Math.min(tau / 0.6, (D - tau) / 0.8), 0, 1);
    if (tau >= 0 && tau <= D && al > 0) {
      const f = TITLE_FONTS.find(x => x[0] === tt.font) || TITLE_FONTS[0], size = tt.size * k;
      sctx.save(); sctx.font = `${f[2]} ${size.toFixed(1)}px ${f[3]}`; sctx.textAlign = 'left'; sctx.textBaseline = 'alphabetic';
      const m = sctx.measureText(txt), asc = m.actualBoundingBoxAscent, th = asc + m.actualBoundingBoxDescent, tw = m.width;
      const rise = Math.round(tt.size * 0.22) * Math.pow(1 - clamp(tau / 0.6, 0, 1), 3) * k;
      const top = tt.pos === 'top' ? Math.round(OH * 0.12) * k : tt.pos === 'lower' ? Math.round(OH * 0.66) * k : (H - th) / 2;
      const x = (W - tw) / 2, y = top + asc + rise, gk = tt.glow / 100;
      const depth = Math.max(3, Math.round(tt.size / 16)), step = Math.max(1, tt.size / 70) * k;
      const sh = tt.shadow || {}, gcol = tt.glowColor || tt.color;
      if (sh.on && sh.op > 0) {                   // drop shadow, behind the 3D face (same offsets as the render)
        if (sh.blur >= 1 && S.fxLite) fxSkipped = true;
        sctx.globalAlpha = al * sh.op / 100; sctx.fillStyle = sh.color;
        if (sh.blur >= 1 && !S.fxLite) sctx.filter = `blur(${(sh.blur / 2 * k).toFixed(2)}px)`;
        sctx.fillText(txt, x + (sh.x * k + depth * step), y + (sh.y * k + depth * step)); sctx.filter = 'none';
      }
      // glow: two blurred copies (tight + wide) breathing softly
      sctx.globalAlpha = al * (0.85 + 0.15 * Math.sin(2 * Math.PI * tau / 1.6));
      sctx.fillStyle = gcol; sctx.shadowColor = gcol;
      if (gk > 0 && S.fxLite) fxSkipped = true;
      for (const sg of [Math.max(4, tt.size * 0.22 * gk), Math.max(2, tt.size * 0.07 * gk)]) {
        if (gk <= 0 || S.fxLite) break;
        sctx.shadowBlur = sg * 2 * k; sctx.fillText(txt, x, y); sctx.fillText(txt, x, y);
      }
      sctx.shadowBlur = 0; sctx.shadowColor = 'transparent'; sctx.globalAlpha = al;
      for (let d = depth; d >= 1; d--) {          // 3D extrusion, darkest at the back
        sctx.fillStyle = mixHex(tt.color, '#000000', 0.78 - 0.33 * (depth - d) / Math.max(1, depth - 1));
        sctx.fillText(txt, x + d * step, y + d * step);
      }
      const ol = tt.outline || {}, olOn = ol.on && ol.w >= 1;
      sctx.lineJoin = 'round'; sctx.lineWidth = (olOn ? Math.max(1, Math.round(ol.w)) : Math.max(1, Math.round(tt.size / 70))) * 2 * k;
      sctx.strokeStyle = olOn ? ol.color : mixHex(tt.color, '#ffffff', 0.65); sctx.strokeText(txt, x, y);
      sctx.fillStyle = tt.color; sctx.fillText(txt, x, y);
      sctx.restore();
    }
  }
  const wm = S.polish.wm, wt = wm.text.trim();
  if (wm.on && wt && S.sections.length) {
    const TOT = (S.sections[S.sections.length - 1].f1 + (introActive() ? introFrames() : 0)) / FPS;
    const al = wm.opacity / 100 * (0.78 + 0.22 * Math.sin(2 * Math.PI * G / 4)) * clamp(G / 1.5, 0, 1) * clamp((TOT - G) / 1, 0, 1);
    if (al > 0) {
      // same placement as the render: the text box (outline included) sits on a 9-grid spot, then your X / Y nudge
      const f = TITLE_FONTS.find(x => x[0] === wm.font) || TITLE_FONTS[TITLE_FONTS.length - 1];
      sctx.save(); sctx.font = `${f[2]} ${(wm.size * k).toFixed(1)}px ${f[3]}`; sctx.textAlign = 'left'; sctx.textBaseline = 'alphabetic';
      const ol = wm.outline || {}, ow = ol.on ? Math.round(ol.w) : 0, m = sctx.measureText(wt);
      const tw = m.actualBoundingBoxLeft + m.actualBoundingBoxRight + 2 * ow * k, th = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent + 2 * ow * k;
      const mg = 56 * k, mt = Math.round(56 * 0.8) * k, v = (wm.pos || 'bc')[0], hz = (wm.pos || 'bc')[1];
      const bx = (hz === 'l' ? mg : hz === 'r' ? W - tw - mg : (W - tw) / 2) + (wm.dx || 0) * k;
      const by = (v === 't' ? mt : v === 'm' ? (H - th) / 2 : H - th - mt) + (wm.dy || 0) * k;
      const x = bx + ow * k + m.actualBoundingBoxLeft, y = by + ow * k + m.actualBoundingBoxAscent;
      const face = () => { if (ow) { sctx.lineJoin = 'round'; sctx.lineWidth = 2 * ow * k; sctx.strokeStyle = ol.color; sctx.strokeText(wt, x, y); } sctx.fillStyle = wm.color || '#fff'; sctx.fillText(wt, x, y); };
      sctx.globalAlpha = al;
      const gl = wm.glow || {}, sh = wm.shadow || {};
      if (gl.amt > 0 && S.fxLite) fxSkipped = true;
      else if (gl.amt > 0) {                     // glow: two blurred passes in the glow colour
        const sg = Math.max(2, wm.size * 0.12 * gl.amt / 100) * k;
        sctx.shadowColor = gl.color; sctx.fillStyle = gl.color; sctx.strokeStyle = gl.color;
        for (const b of [sg * 2, sg * 0.7]) { sctx.shadowBlur = b; sctx.fillText(wt, x, y); if (ow) { sctx.lineWidth = 2 * ow * k; sctx.strokeText(wt, x, y); } }
        sctx.shadowBlur = 0; sctx.shadowColor = 'transparent';
      }
      if (sh.on && sh.op > 0) {                  // drop shadow (offset + blur)
        const c = hexRGB(sh.color);
        sctx.shadowColor = `rgba(${c.join(',')},${sh.op / 100})`; sctx.shadowOffsetX = sh.x * k; sctx.shadowOffsetY = sh.y * k; sctx.shadowBlur = sh.blur * k;
        face(); sctx.shadowColor = 'transparent'; sctx.shadowOffsetX = sctx.shadowOffsetY = 0; sctx.shadowBlur = 0;
      }
      face(); sctx.restore();
    }
  }
  const O = S.polish.ov, oe = O.on && S.binById[O.lid];
  if (oe && oe.full && oe.full.naturalWidth && S.sections.length) {
    const TOT = (S.sections[S.sections.length - 1].f1 + (introActive() ? introFrames() : 0)) / FPS, end = O.dur > 0 ? Math.min(TOT, O.start + O.dur) : TOT;
    if (G >= O.start && G < end) {          // same size + spot as the render (9-grid, 56 px margin, your nudge)
      const ow = Math.max(2, Math.round(OW * O.size / 100 / 2) * 2), oh = Math.max(2, Math.round(ow * oe.full.naturalHeight / oe.full.naturalWidth / 2) * 2);
      const v = O.pos[0], hz = O.pos[1], m = 56, mt = Math.round(56 * 0.8);
      const x = (hz === 'l' ? m : hz === 'r' ? OW - ow - m : (OW - ow) / 2) + O.dx, y = (v === 't' ? mt : v === 'm' ? (OH - oh) / 2 : OH - oh - mt) + O.dy;
      sctx.save(); sctx.globalAlpha = O.opacity / 100; sctx.drawImage(oe.full, Math.round(x) * k, Math.round(y) * k, ow * k, oh * k); sctx.restore();
    }
  }
}
const tmpC = document.createElement('canvas'); tmpC.width = 960; tmpC.height = 540;
const cutC = document.createElement('canvas'), fxT1 = document.createElement('canvas'), fxR = document.createElement('canvas'),
  fxG = document.createElement('canvas'), fxB = document.createElement('canvas');
for (const c of [cutC, fxT1, fxR, fxG, fxB]) { c.width = 960; c.height = 540; }
const tmpC2 = document.createElement('canvas'); tmpC2.width = 960; tmpC2.height = 540;
const tmpC3 = document.createElement('canvas'); tmpC3.width = 960; tmpC3.height = 540;
/* 16:9 <-> 9:16: preview canvas, scratch canvases, render size, triptych availability */
/* the preview's drawing size: the normal preview is half the export size; the 1/4 preview (when on) is used only while you scrub or play,
   and the full one comes back as soon as the picture holds still */
function bsqSize(force) {
  const low = BSQ.on && (S.playing || performance.now() - (BSQ.scrubT || -1e9) < 220), w = low ? OW / 4 : OW / 2, h = low ? OH / 4 : OH / 2;
  BSQ.low = low; if (!force && W === w && H === h) return false;
  [W, H] = [w, h]; stage.width = W; stage.height = H;
  for (const c of [tmpC, tmpC2, tmpC3, cutC, fxT1, fxR, fxG, fxB]) { c.width = W; c.height = H; }
  return true;
}
function setOrient(o) {
  S.orient = ASPECTS[o] ? o : 'landscape';
  const P = isVert();
  [OW, OH] = ASPECTS[S.orient];
  bsqSize(true);
  stage.style.aspectRatio = `${OW} / ${OH}`; stage.classList.toggle('portrait', P);
  document.body.dataset.aspect = S.orient;
  $('#orient').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.o === S.orient));
  if (!document.body.classList.contains('tl')) paintAspect(S.orient);
  for (const [id, mx] of [['go-x', OW], ['go-y', OH]]) { const el = $('#' + id); if (el) el.max = mx; }
  document.querySelectorAll('[data-fk="censor:x"],[data-fk="censor:w"]').forEach(el => el.max = OW);
  document.querySelectorAll('[data-fk="censor:y"],[data-fk="censor:h"]').forEach(el => el.max = OH);
  $('#btn-render').title = `Export ${OW}×${OH}`; paintExport();
  recalcClips(); renderActive();
  if (typeof autosaveSoon === 'function') autosaveSoon();
}
function paintAspect(o) { $('#aspect-lab').textContent = ASPECTS[o][2]; document.body.dataset.aspect = o; $('#orient').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.o === o)); }
$('#orient').onclick = e => { const b = e.target.closest('button'); $('#orient').classList.add('hidden'); if (!b) return;
  if (document.body.classList.contains('tl')) tlSetOrient(b.dataset.o); else if (b.dataset.o !== S.orient) setOrient(b.dataset.o); };
$('#aspect-btn').onclick = e => { e.stopPropagation(); $('#orient').classList.toggle('hidden'); };
document.addEventListener('click', e => { if (!e.target.closest('#aspect-box')) $('#orient').classList.add('hidden'); });
/* light / dark: the chrome follows the theme; the monitor and the timelines stay dark like a grading suite */
function setTheme(t) {
  document.documentElement.dataset.theme = ['light', 'oled', 'midnight'].includes(t) ? t : 'dark';
  try { accentApply(); } catch (e) {}
  try { localStorage.setItem('kiru.theme', document.documentElement.dataset.theme); } catch (e) {}
  try { const b = kShell(); if (b) b.theme(document.documentElement.dataset.theme); } catch (e) {}
  const c = getComputedStyle(document.documentElement).getPropertyValue('--canvas-accent').trim() || '#6ef0d0';
  ACC = c; const h = c.replace('#', ''); ACC_RGB = [0, 2, 4].map(k => parseInt(h.substr(k, 2), 16)).join(',');
}
/* accent colour: Kiru's mint can be swapped (Settings > Appearance). The colours that are derived from it are worked out here. */
const ACCENTS = [['mint', 'Mint', ''], ['blue', 'Neon Blue', '#3fa9ff'], ['pink', 'Hot Pink', '#ff4fa8'], ['purple', 'Purple', '#a97bff'], ['gold', 'Gold', '#ffc83d'], ['orange', 'Orange', '#ff8a3d'], ['red', 'Red', '#ff5a66'], ['lime', 'Lime', '#b6f23c']];
function accentApply() {
  let id = 'mint'; try { id = localStorage.getItem('kiru.accent') || 'mint'; } catch (e) {}
  const hex = (ACCENTS.find(a => a[0] === id) || [])[2] || '', st = document.documentElement.style, light = document.documentElement.dataset.theme === 'light';
  const vars = ['--accent', '--accent-line', '--canvas-accent', '--accent-text', '--accent-soft', '--accent-ink', '--glow', '--grad'];
  if (!hex) { for (const v of vars) st.removeProperty(v); }
  else { const n = parseInt(hex.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255, mix = (k, to) => '#' + [r, g, b].map(c => Math.round(c + (to - c) * k).toString(16).padStart(2, '0')).join('');
    st.setProperty('--accent', hex); st.setProperty('--accent-line', light ? mix(0.18, 0) : hex); st.setProperty('--canvas-accent', hex); st.setProperty('--accent-text', light ? mix(0.45, 0) : mix(0.18, 255));
    st.setProperty('--accent-soft', `rgba(${r},${g},${b},.14)`); st.setProperty('--accent-ink', (r * 299 + g * 587 + b * 114) / 1000 > 140 ? '#0a0a12' : '#ffffff');
    st.setProperty('--glow', `0 0 0 1px rgba(${r},${g},${b},.45), 0 12px 36px -12px rgba(${r},${g},${b},.5)`); st.setProperty('--grad', `linear-gradient(135deg,${hex} 0%,${mix(0.35, 255)} 100%)`); }
  try { const b = kShell(); if (b && b.accent) b.accent(hex); } catch (e) {}
}
function accentSet(id) { try { localStorage.setItem('kiru.accent', id); } catch (e) {} setTheme(document.documentElement.dataset.theme); try { TL.dirtyTL = true; } catch (e) {} }
$('#btn-theme').onclick = () => setTheme(document.documentElement.dataset.theme === 'light' ? 'dark' : 'light');
setTheme((() => { try { return localStorage.getItem('kiru.theme'); } catch (e) { return null; } })() || 'dark');
tmpC.getContext('2d', { willReadFrequently: false });
function withTmp(fn, cv) {    // draw into a scratch canvas instead of the stage
  const keep = sctx; sctx = (cv || tmpC).getContext('2d'); sctx.setTransform(1, 0, 0, 1, 0, 0); sctx.clearRect(0, 0, W, H);
  try { fn(); } finally { sctx = keep; sctx.setTransform(1, 0, 0, 1, 0, 0); }
}
/* what the preview is showing right now (the render never contains this) */
function drawStageLabel(t) {
  if (!S.sections.length || S.phase === 'structure' || S.phase === 'polish' || (introActive() && t < S.a)) return;
  const s = S.sections[sectionIndexAt(t)], mi = macroIdx(s.mid), m = S.macros[mi], r = readyOf(s);
  const txt = `${macroName(mi)}  \u00b7  ${T('cut')} ${s.cutNo || 1}/${s.cutsInMacro || 1}` +
    (r ? `  \u00b7  ${r.tri ? ({ duo: 'duo \u00b7 ', split: 'split \u00b7 ' }[recOf(s).layout] || 'triptych \u00b7 ') : ''}${r.e.name}  @ ${fmt2(videoTime(s, t, r))}${s.flow && s.flow.mode === 'flow' ? '  \u00b7  ' + T('new frames') : s.flowReq && (!s.flow || s.flow.mode !== s.flowReq.mode) && (FLOWP.get(s.flowReq.mode + '|' + s.flowReq.sig) || { status: 'processing' }).status === 'processing' ? '  \u00b7  ' + T('preparing the slow parts\u2026') : ''}` : '  \u00b7  no video') + (s.override ? '  (custom start)' : '') +
    (r && (s.speed !== 1 || s.sync) ? `  \u00b7  speed ${fmtSpeed(s.speed)}${s.sync ? ' (sync)' : ''}` : '');
  sctx.setTransform(1, 0, 0, 1, 0, 0);
  sctx.font = '600 17px Segoe UI, system-ui, sans-serif'; sctx.textAlign = 'left';
  const w = sctx.measureText(txt).width;
  sctx.fillStyle = 'rgba(0,0,0,.68)'; sctx.fillRect(12, H - 42, w + 34, 30);
  sctx.fillStyle = m ? m.color : '#888'; sctx.fillRect(12, H - 42, 8, 30);
  sctx.fillStyle = '#fff'; sctx.fillText(txt, 28, H - 21);
}

/* -------------------------------------------------------------- transport */
function play() {
  if (!S.an) return;
  startAudioGraph();
  if (S.t >= S.b - 0.05 || S.t < timeLo()) S.t = timeLo();
  audio.currentTime = S.t;
  audio.play().then(() => { S.playing = true; $('#btn-play').innerHTML = '&#10074;&#10074;'; }).catch(() => {});
}
function pause() { audio.pause(); S.playing = false; playSecEnd = null; $('#btn-play').innerHTML = '&#9654;'; }
function seek(t) { S.t = clamp(t, timeLo(), S.b); if (S.playing) audio.currentTime = S.t; else BSQ.scrubT = performance.now(); }
/* is the keyboard busy writing words? (text boxes and drop-downs: yes. Buttons, sliders, checkboxes, colour boxes: no) */
function isTyping(el) { el = el || document.activeElement; if (!el) return false; const tg = el.tagName;
  return tg === 'TEXTAREA' || tg === 'SELECT' || el.isContentEditable || (tg === 'INPUT' && /^(text|number|search|email|url|password|tel|date|time)$/i.test(el.type || 'text')); }
/* a button you clicked with the mouse, or a drop-down you just changed, lets go of the keyboard again, so the next Space / V / C / Ctrl+Z
   goes to the editor and never presses that button a second time */
document.addEventListener('click', e => { const b = e.detail > 0 && e.target.closest && e.target.closest('button, summary'); if (b && document.activeElement === b) b.blur(); });
document.addEventListener('change', e => { const t = e.target; if (document.activeElement === t && (t.tagName === 'SELECT' || (t.tagName === 'INPUT' && /^(checkbox|radio)$/.test(t.type)))) setTimeout(() => t.blur(), 0); });
document.addEventListener('pointerup', e => { const r = e.target; if (r && r.tagName === 'INPUT' && (r.type === 'range' || r.type === 'checkbox') && document.activeElement === r) setTimeout(() => r.blur(), 0); });
$('#btn-play').onclick = () => S.playing ? pause() : play();
/* Ctrl+C / Ctrl+V / Ctrl+D in Beat Sync. Clips step: the selected cut's whole setup (clip, fill, speed, transform, effects, overlays, animation).
   Overlays step: the selected text / picture layer. */
const BSCLIP = { cut: null, lay: null };
function bsClipKey(k) {
  if (S.phase === 'overlays') { const o = goSel();
    if (k === 'c') { if (!o) return false; BSCLIP.lay = JSON.stringify(o); toast('Layer copied. Ctrl+V pastes it at the playhead.', 'ok'); return true; }
    const src = k === 'd' ? (o ? JSON.stringify(o) : null) : BSCLIP.lay; if (!src) return false;
    pushUndo(); const n = JSON.parse(src), len = n.f1 - n.f0, T = goTotal(); delete n.tpl; delete n.ph;
    if (k === 'v') { n.f0 = clamp(Math.floor((S.t - S.a) * FPS + 1e-6), 0, Math.max(0, T - 2)); n.f1 = Math.min(T, n.f0 + len); } else { n.x = clamp(n.x + 40, 0, OW); n.y = clamp(n.y + 40, 0, OH); }
    S.govs.push(n); S.govSel = S.govs.length - 1; renderOverlaysPanel(); toast(k === 'v' ? 'Layer pasted at the playhead.' : 'Layer duplicated.', 'ok'); return true; }
  if (S.phase !== 'clips') return false;
  const s = selSec(), rec = recOf(s);
  const trOf = x => { const pk = x && pairKey(x); return pk ? { t: S.trans[pk] || null, o: S.topt[pk] ? JSON.parse(JSON.stringify(S.topt[pk])) : null, f: !!S.tflash[pk] } : null; };
  const trPut = (x, tr) => { const pk = x && pairKey(x); if (!pk || !tr) return; if (tr.t) S.trans[pk] = tr.t; else delete S.trans[pk]; if (tr.o) S.topt[pk] = JSON.parse(JSON.stringify(tr.o)); else delete S.topt[pk]; if (tr.f) S.tflash[pk] = true; else delete S.tflash[pk]; };
  if (k === 'c') { if (!rec) return false; BSCLIP.cut = JSON.stringify(rec); BSCLIP.tr = trOf(s);
    toast(`Cut ${s.cutNo || ''} copied with its transition and effects. On another cut: <b>Ctrl+V</b> pastes everything (the clip too), <b>Ctrl+Shift+V</b> pastes only the attributes (transition, effects, motion, speed) and keeps that cut's own clip.`, 'ok'); return true; }
  if (k === 'a') {                                    // Paste Attributes: everything except which clip plays and where it starts
    if (!BSCLIP.cut || !s) return false; if (!rec) { toast('Put a clip on this cut first, then paste the attributes onto it.', 'bad'); return true; }
    pushUndo(); const n = JSON.parse(BSCLIP.cut); delete n.cgSeen; if (n.fx && n.fx.censor) delete n.fx.censor.track;
    for (const key of ['b', 'start', 'tri', 'layout', 'panes', 'duo', 'split']) { if (key in rec) n[key] = rec[key]; else delete n[key]; }
    S.cut[s.key] = n; trPut(s, BSCLIP.tr); rebuild(); refreshClipUI(); renderBin(); toast(`Attributes pasted onto cut ${s.cutNo || ''}: transition, effects, motion and speed. Its clip stayed.`, 'ok'); return true; }
  let src = BSCLIP.cut, to = s;
  if (k === 'd') { if (!rec) return false; src = JSON.stringify(rec); to = S.sections[S.sections.indexOf(s) + 1]; if (!to) { toast('This is the last cut: there is no next cut to duplicate onto.', 'bad'); return true; } }
  if (!src || !to) return false;
  pushUndo(); const n = JSON.parse(src); n.start = null; delete n.cgSeen; if (n.fx && n.fx.censor) delete n.fx.censor.track;
  const trSrc = k === 'd' ? trOf(s) : BSCLIP.tr;
  S.cut[to.key] = n; if (k === 'd') { S.selCut = to.key; S.sel = S.sections.indexOf(to); seek(to.start + 0.05); }
  if (trSrc && (trSrc.t || trSrc.o || trSrc.f)) { trPut(to, trSrc); rebuild(); }
  recalcClips(); refreshClipUI(); renderBin(); toast(k === 'd' ? `Duplicated onto cut ${to.cutNo || ''}.` : `Pasted onto cut ${to.cutNo || ''}.`, 'ok'); return true;
}
function markSel(which) {            // the selection's in / out point = the playhead (the playhead itself does not move)
  if (!S.an) return; const t = S.t;
  if (S.sections.length && Object.keys(S.cut).length && Math.abs(t - (which === 'a' ? S.a : S.b)) > 0.01) pushUndo();
  setMarker(which, t); S.t = clamp(t, S.a, S.b); toast((which === 'a' ? 'Start' : 'End') + ' of the edit set to ' + fmt2(which === 'a' ? S.a : S.b) + '.', 'ok');
}
$('#btn-mka').onclick = () => markSel('a'); $('#btn-mkb').onclick = () => markSel('b');
audio.addEventListener('ended', pause);
document.addEventListener('keydown', e => {
  if (document.body.classList.contains('alt')) return;
  if (!$('#picker').classList.contains('hidden')) return;
  const tag = e.target.tagName, words = isTyping(e.target), slider = tag === 'INPUT' && !words, typing = words || (slider && /^Arrow|^Home$|^End$/.test(e.key));
  // (a focused button or slider no longer swallows Space: only real typing does)
  if (e.code === 'Space' && !words && !(e.ctrlKey || e.metaKey)) { e.preventDefault(); if (tag === 'BUTTON' || slider) e.target.blur(); S.playing ? pause() : play(); return; }
  if (!typing && !e.ctrlKey && !e.metaKey && !e.altKey && S.an && !S.tap && !document.querySelector('.overlay:not(.hidden)')) {          // transport + markers
    const k = e.key.toLowerCase();
    if (k === 'm') { e.preventDefault(); e.shiftKey ? delMarker() : addMarker(); return; }
    if (k === 'i' || k === 'o') { e.preventDefault(); markSel(k === 'i' ? 'a' : 'b'); return; }
    if (k === ',' || k === '.' || k === '<' || k === '>') { e.preventDefault(); pause(); seek(S.t + ((k === '.' || k === '>') ? 1 : -1) * (e.shiftKey ? 10 : 1) / FPS); return; }
    if (k === 'home') { e.preventDefault(); seek(timeLo()); return; }
    if (k === 'end') { e.preventDefault(); pause(); seek(S.b - 1 / FPS); return; }
    if (k === 'j' || k === 'l') { e.preventDefault(); seek(S.t + (k === 'l' ? 1 : -1) * (e.shiftKey ? 5 : 1)); return; }
    if (k === 'k') { e.preventDefault(); S.playing ? pause() : play(); return; }
  }
  { const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && !words && k === 'a' && !e.shiftKey && S.phase === 'clips' && manyAll()) { e.preventDefault(); return; }
    if (k === 'escape' && MANY.size && !words && !document.querySelector('.overlay:not(.hidden)')) { manyClear(); return; }
    if ((e.ctrlKey || e.metaKey) && !words && (k === 'z' || k === 'y')) { e.preventDefault(); (k === 'y' || e.shiftKey) ? histRedo() : histUndo(); return; }
    if ((e.ctrlKey || e.metaKey) && !words && e.shiftKey && k === 'v' && S.an) { if (bsClipKey('a')) { e.preventDefault(); return; } }
    if ((e.ctrlKey || e.metaKey) && !words && !e.shiftKey && (k === 'c' || k === 'v' || k === 'd') && S.an && !String(getSelection()).trim()) { if (bsClipKey(k)) { e.preventDefault(); return; } }
    if (!words && !e.ctrlKey && !e.metaKey && (k === 'delete' || k === 'backspace') && S.phase === 'overlays' && goSel()) { e.preventDefault(); pushUndo(); S.govs.splice(S.govSel, 1); S.govSel = Math.max(0, S.govSel - 1); renderOverlaysPanel(); toast('Layer deleted. Ctrl+Z brings it back.', 'ok'); return; } }
  if (!typing && (e.key === 'ArrowRight' || e.key === ']' || e.key === 'ArrowLeft' || e.key === '[')) {
    const d = (e.key === 'ArrowRight' || e.key === ']') ? 1 : -1;
    e.preventDefault();
    if (S.phase === 'clips') stepCut(d);
    else if (S.phase !== 'structure') { const u = usedMacros(), k = u.indexOf(S.msel); if (u.length) selectStepMacro(u[clamp(k + d, 0, u.length - 1)], true); }
    else if (S.an) selectMacro(S.msel + d, true);
  }
});

/* ------------------------------------------------------ canvas helpers */
function sizeCanvas(c, ctx) {
  const dpr = window.devicePixelRatio || 1, w = c.clientWidth, h = c.clientHeight;
  if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return [w, h];
}
function niceStep(span, w) {
  for (const s of [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60]) if (s / span * w >= 80) return s;
  return 120;
}
/* ---- audio markers: your own notes on the song. Cuts and thumps snap to them. ---- */
function drawMarkers(ctx, X, h, w) {
  if (!S.markers.length) return;
  ctx.save(); ctx.fillStyle = ACC; ctx.strokeStyle = ACC; ctx.lineWidth = 1.5; ctx.setLineDash([3, 3]);
  for (const t of S.markers) { const x = X(t); if (x < -6 || x > w + 6) continue;
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x - 5, 0); ctx.lineTo(x + 5, 0); ctx.lineTo(x + 5, 6); ctx.lineTo(x, 11); ctx.lineTo(x - 5, 6); ctx.closePath(); ctx.fill(); }
  ctx.restore();
}
const markerNear = (t, tol) => { let best = null, bd = tol; for (const m of S.markers) { const d = Math.abs(m - t); if (d < bd) { bd = d; best = m; } } return best; };
function addMarker(t) {
  if (!S.an) return; t = clamp(t == null ? S.t : t, S.an.a0, S.an.b0);
  if (markerNear(t, 0.04) != null) return;
  S.markers.push(Math.round(t * 1000) / 1000); S.markers.sort((a, b) => a - b); paintMarkers(); autosaveSoon();
}
function delMarker(t) { const m = markerNear(t == null ? S.t : t, 0.6); if (m == null) return; S.markers = S.markers.filter(x => x !== m); paintMarkers(); autosaveSoon(); }
function paintMarkers() {
  const n = S.markers.length, el = $('#mk-n'); if (!el) return;
  el.textContent = n ? `${n} marker${n === 1 ? '' : 's'}` : 'none yet';
  $('#mk-cut').disabled = !n; $('#mk-clear').disabled = !n;
  $('#mk-list').innerHTML = S.markers.map((t, i) => `<button data-i="${i}" title="Click = go there · Shift+click = remove">${fmt(t)}</button>`).join('');
}
function cutAtMarkers() {
  if (!S.markers.length) return; pushUndo(); let n = 0;
  for (const t of S.markers) { const m = S.macros[macroAt(t)]; if (!m || t <= m.start + 3 / FPS || t >= m.end - 3 / FPS) continue;
    if (cutsOf(m).some(c => Math.abs(c.t - t) < 2 / FPS)) continue;
    m.edits.added.push({ id: 'mk' + Date.now().toString(36) + (n++), t }); }
  cutEdit(() => rebuild(true)); toast(n ? `Added ${n} cut${n === 1 ? '' : 's'} on your markers.` : 'Every marker already has a cut.', 'ok');
}
function drawPlayhead(ctx, x, h) {
  ctx.fillStyle = '#ff4d6d'; ctx.fillRect(x - 1, 0, 2, h);
  ctx.beginPath(); ctx.moveTo(x - 6, 0); ctx.lineTo(x + 6, 0); ctx.lineTo(x, 8); ctx.closePath(); ctx.fill();
}

/* ------------------------------------------------- overview waveform (analyzed range) */
const wave = $('#wave'), wctx = wave.getContext('2d');
let drag = null, ovCache = null;
function ovRange() { return S.an ? [S.an.a0, S.an.b0] : [0, S.song ? S.song.duration : 1]; }
function ovColumns(w) {
  const [A, Bn] = ovRange();
  if (ovCache && ovCache.w === w && ovCache.A === A && ovCache.B === Bn) return ovCache.cols;
  const P = S.song.peaks, R = S.song.peakRate, D = Bn - A, n = Math.ceil(w / 2), cols = new Float32Array(n);
  for (let c = 0; c < n; c++) {
    const i0 = Math.floor((A + c * 2 / w * D) * R), i1 = Math.max(i0 + 1, Math.floor((A + (c + 1) * 2 / w * D) * R));
    let m = 0; for (let i = i0; i < i1 && i < P.length; i++) if (P[i] > m) m = P[i];
    cols[c] = m / 99;
  }
  ovCache = { w, A, B: Bn, cols }; return cols;
}
function drawWave() {
  const [w, h] = sizeCanvas(wave, wctx);
  wctx.clearRect(0, 0, w, h);
  if (!S.song || !S.an) return;
  const [A, Bn] = ovRange(), D = Bn - A, X = t => (t - A) / D * w;
  // Macro Sections as coloured background
  S.macros.forEach((m, i) => {
    const x0 = X(m.start), x1 = X(m.end), sel = i === S.msel && S.phase === 'structure';
    wctx.fillStyle = m.color; wctx.globalAlpha = sel ? .42 : .26; wctx.fillRect(x0, 0, x1 - x0, h);
    wctx.globalAlpha = 1; wctx.fillRect(x0, 0, x1 - x0, 5);
    if (x1 - x0 > 50) { wctx.fillStyle = '#fff'; wctx.font = '600 13px Segoe UI, system-ui, sans-serif'; wctx.textAlign = 'left';
      wctx.fillText(macroName(i), x0 + 6, 22); }
  });
  // waveform
  const cols = ovColumns(w), mid = h / 2 + 4, amp = h / 2 - 16;
  for (let c = 0; c < cols.length; c++) {
    const x = c * 2, t = A + x / w * D;
    wctx.fillStyle = t >= S.a && t <= S.b ? 'rgba(240,238,232,.85)' : 'rgba(120,120,125,.6)';
    const hh = Math.max(1, cols[c] * amp); wctx.fillRect(x, mid - hh, 1.5, hh * 2);
  }
  // cut markers
  wctx.fillStyle = 'rgba(255,255,255,.45)';
  for (const s of S.sections) wctx.fillRect(Math.round(X(s.start)), 28, 1, h - 28);
  if (S.phase === 'structure' && S.macros[S.msel]) {
    const m = S.macros[S.msel]; wctx.strokeStyle = '#fff'; wctx.lineWidth = 3;
    wctx.strokeRect(X(m.start) + 1.5, 1.5, Math.max(3, X(m.end) - X(m.start) - 3), h - 3); wctx.lineWidth = 1;
  }
  wctx.fillStyle = 'rgba(8,8,10,.62)';
  wctx.fillRect(0, 0, X(S.a), h); wctx.fillRect(X(S.b), 0, w - X(S.b), h);
  if (!S.viewFull) { wctx.fillStyle = `rgba(${ACC_RGB},.8)`; wctx.fillRect(X(S.view.t0), h - 3, Math.max(3, X(S.view.t1) - X(S.view.t0)), 3); }
  for (const t of [S.a, S.b]) {
    const x = X(t), selm = S.selMarker && (S.selMarker === 'a' ? S.a : S.b) === t;
    wctx.fillStyle = selm ? '#ffffff' : ACC; wctx.fillRect(x - 1, 0, 2, h);
    wctx.fillRect(x - 6, mid - 14, 12, 28);
    wctx.fillStyle = '#1b1608'; wctx.fillRect(x - 2, mid - 7, 1, 14); wctx.fillRect(x + 1, mid - 7, 1, 14);
  }
  drawMarkers(wctx, X, h, w);
  drawPlayhead(wctx, X(S.t), h);
}
wave.addEventListener('pointerdown', e => {
  if (!S.an) return;
  const r = wave.getBoundingClientRect(), x = e.clientX - r.left, [A, Bn] = ovRange(), D = Bn - A, X = t => (t - A) / D * r.width;
  const t = A + x / r.width * D;
  let mode = 'seek';
  if (Math.abs(x - X(S.a)) < 10) mode = 'a';
  else if (Math.abs(x - X(S.b)) < 10) mode = 'b';
  S.selMarker = mode === 'seek' ? null : mode;            // a clicked marker can then be nudged with the arrow keys
  drag = { mode, x0: x, moved: false };
  wave.setPointerCapture(e.pointerId);
});
wave.addEventListener('pointermove', e => {
  if (!S.an) return;
  const r = wave.getBoundingClientRect(), x = e.clientX - r.left, [A, Bn] = ovRange(), D = Bn - A;
  const t = clamp(A + x / r.width * D, A, Bn), X = tt => (tt - A) / D * r.width;
  if (!drag) { wave.style.cursor = (Math.abs(x - X(S.a)) < 10 || Math.abs(x - X(S.b)) < 10) ? 'ew-resize' : 'pointer'; return; }
  if (Math.abs(x - drag.x0) > 3 && !drag.moved) { drag.moved = true; if (drag.mode !== 'seek') pause(); }
  if (!drag.moved) return;
  if (drag.mode === 'a') S.a = clamp(snapBeat(t, e.shiftKey), A, S.b - MIN_RANGE);
  else if (drag.mode === 'b') S.b = clamp(snapBeat(t, e.shiftKey), S.a + MIN_RANGE, Bn);
  else { seek(t); return; }
  rebuild(false);
});
wave.addEventListener('pointerup', e => {
  if (!drag) return;
  if (!drag.moved) {
    const r = wave.getBoundingClientRect(), [A, Bn] = ovRange(), t = A + (e.clientX - r.left) / r.width * (Bn - A);
    if (S.phase !== 'structure' && t >= S.a && t <= S.b) selectCutAt(t);
    else { seek(t); if (S.phase === 'structure') selectMacro(macroAt(t), false); }
  }
  drag = null;
});

/* ------------------------------------------------- thump options popup */
let thumpSel = null;
const tpop = $('#thump-pop');
function thumpOf(sel) { const m = S.macros[macroIdx(sel.mid)]; return m && pulsePoints(m).find(p => p.pid === sel.pid); }
function openThumpPop(hit, cx, cy) {
  thumpSel = { mid: hit.mid, pid: hit.pid };
  tpop.classList.remove('hidden');
  const w = tpop.offsetWidth, h = tpop.offsetHeight;
  tpop.style.left = clamp(cx - w / 2, 8, innerWidth - w - 8) + 'px';
  tpop.style.top = clamp(cy - h - 18, 8, innerHeight - h - 8) + 'px';
  paintThumpPop(); seek(hit.t);
}
function closeThumpPop() { tpop.classList.add('hidden'); thumpSel = null; }
function paintThumpPop() {
  if (!thumpSel) return; const pt = thumpOf(thumpSel); if (!pt) { closeThumpPop(); return; }
  $('#tp-time').textContent = 'at ' + fmt2(pt.t) + (pt.styled ? ' · custom' : ' · default style');
  $('#tp-kind').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.k === pt.kind));
  if (document.activeElement !== $('#tp-str')) $('#tp-str').value = pt.str; $('#tp-str-v').textContent = pt.str + '%';
  $('#tp-default').classList.toggle('hidden', !pt.styled);
}
function setThumpStyle(patch) {
  const m = S.macros[macroIdx(thumpSel.mid)], E = m.pedits || (m.pedits = emptyEdits()), st = E.style || (E.style = {});
  const pt = thumpOf(thumpSel); st[thumpSel.pid] = { kind: pt.kind, str: pt.str, ...(st[thumpSel.pid] || {}), ...patch };
  recalc(); renderPulsePanel(); paintThumpPop();
}
$('#tp-kind').onclick = e => { const b = e.target.closest('button'); if (b && thumpSel) { pushPulseUndo(); setThumpStyle({ kind: b.dataset.k }); const pt = thumpOf(thumpSel); if (pt) playRange(pt.t - 0.6, pt.t + 0.6); } };
$('#tp-str').addEventListener('input', e => { if (thumpSel) { setThumpStyle({ str: +e.target.value }); const pt = thumpOf(thumpSel); if (pt && !S.playing) seek(pt.t + 1 / FPS); } });
$('#tp-str').addEventListener('change', () => { const pt = thumpSel && thumpOf(thumpSel); if (pt) playRange(pt.t - 0.6, pt.t + 0.6); });
$('#tp-play').onclick = () => { const pt = thumpSel && thumpOf(thumpSel); if (pt) playRange(pt.t - 0.8, pt.t + 0.8); };
$('#tp-default').onclick = () => { if (!thumpSel) return; pushPulseUndo(); const m = S.macros[macroIdx(thumpSel.mid)]; if (m.pedits.style) delete m.pedits.style[thumpSel.pid]; recalc(); renderPulsePanel(); paintThumpPop(); };
$('#tp-remove').onclick = () => {
  if (!thumpSel) return; pushPulseUndo();
  const E = S.macros[macroIdx(thumpSel.mid)].pedits, pid = thumpSel.pid;
  if (isAdded(E, pid)) E.added = E.added.filter(a => a.id !== pid); else { delete E.moved[pid]; E.removed.push(pid); }
  if (E.style) delete E.style[pid];
  closeThumpPop(); afterThumpEdit(null);
};
$('#tp-close').onclick = closeThumpPop;
document.addEventListener('pointerdown', e => { if (thumpSel && !tpop.contains(e.target) && e.target !== det) closeThumpPop(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && thumpSel) { closeThumpPop(); } });
$('#pulse-style').onclick = e => { const b = e.target.closest('button'); if (!b) return; S.pulse.style = b.dataset.k; recalc(); renderPulsePanel(); };

/* ------------------------------------------------- exact start / end markers */
const tmA = $('#tm-a'), tmB = $('#tm-b');
const SEL_KEY = 'videoedit.selections';
const songKey = () => S.song ? S.song.name + '|' + Math.round(S.song.duration * 10) : '';
function rememberSel() {
  if (KNEST || !S.song || !S.an) return;
  try { const all = JSON.parse(localStorage.getItem(SEL_KEY) || '{}'); all[songKey()] = { a0: S.an.a0, b0: S.an.b0, a: S.a, b: S.b };
        localStorage.setItem(SEL_KEY, JSON.stringify(all)); } catch (_) {}
}
function recalledSel() { try { return JSON.parse(localStorage.getItem(SEL_KEY) || '{}')[songKey()] || null; } catch (_) { return null; } }
function setMarker(which, t) {
  if (!S.an) return;
  t = Math.round(t * FPS) / FPS;                                    // whole frames
  if (which === 'a') S.a = clamp(t, S.an.a0, S.b - MIN_RANGE); else S.b = clamp(t, S.a + MIN_RANGE, S.an.b0);
  pause(); rebuild(false);
}
function nudgeMarker(which, frames) { setMarker(which, (which === 'a' ? S.a : S.b) + frames / FPS); }
function updateTrimbox() {
  const box = $('#trimbox'); box.classList.toggle('hidden', !S.an);
  if (!S.an) return;
  if (document.activeElement !== tmA) tmA.value = fmt2(S.a);
  if (document.activeElement !== tmB) tmB.value = fmt2(S.b);
  tmA.classList.toggle('sel', S.selMarker === 'a'); tmB.classList.toggle('sel', S.selMarker === 'b');
}
for (const [el, which] of [[tmA, 'a'], [tmB, 'b']]) {
  el.addEventListener('focus', () => { S.selMarker = which; el.select(); });
  el.addEventListener('keydown', e => {
    if (e.key === 'Enter') { const t = parseTime(el.value); if (!isNaN(t)) { setMarker(which, t); seek(which === 'a' ? S.a : S.b); } el.blur(); e.preventDefault(); }
    else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); nudgeMarker(which, (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 10 : 1)); el.value = fmt2(which === 'a' ? S.a : S.b); }
    else if (e.key === 'Escape') { el.blur(); }
    e.stopPropagation();
  });
  el.addEventListener('change', () => { const t = parseTime(el.value); if (!isNaN(t)) setMarker(which, t); });
}
$('#tm-a-ph').onclick = () => { S.selMarker = 'a'; setMarker('a', S.t); };
$('#tm-b-ph').onclick = () => { S.selMarker = 'b'; setMarker('b', S.t); };
document.addEventListener('keydown', e => {          // a selected marker takes the arrow keys
  if (document.body.classList.contains('alt')) return;
  if (!S.selMarker || isTyping(e.target)) return;
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); e.stopImmediatePropagation(); nudgeMarker(S.selMarker, (e.key === 'ArrowRight' ? 1 : -1) * (e.shiftKey ? 10 : 1)); }
  else if (e.key === 'Escape') S.selMarker = null;
}, true);
document.addEventListener('pointerdown', e => { if (!e.target.closest('#songbar') && !e.target.closest('#trimbox')) S.selMarker = null; });

/* ------------------------------------------------- detail waveform */
const det = $('#detail'), dctx = det.getContext('2d');
let dHover = null, dDrag = null;
function setView(t0, span) {
  const R = S.b - S.a; span = Math.min(span, R);
  t0 = clamp(t0, S.a, S.b - span);
  S.view = { t0, t1: t0 + span }; S.viewFull = span >= R - 1e-6;
}
function fitView(reset) {
  if (reset || S.viewFull) { S.view = { t0: S.a, t1: S.b }; S.viewFull = true; return; }
  setView(S.view.t0, S.view.t1 - S.view.t0);
}
function ensureTimeVisible(t) {
  if (S.viewFull) return;
  const { t0, t1 } = S.view, span = t1 - t0;
  if (t < t0 || t > t1) setView(t - span / 2, span);
}
$('#btn-fit').onclick = () => fitView(true);
function dGeom() {
  const w = det.clientWidth, { t0, t1 } = S.view, span = t1 - t0;
  return { w, X: t => (t - t0) / span * w, T: x => t0 + x / w * span };
}
/* what's under the mouse on the detail strip (structure step) */
function dHit(x, y) {
  if (S.an && S.phase === 'pulse' && y >= BAND) {   // thumps
    const { X } = dGeom(); let best = null, bd = 9;
    for (const m of S.macros) {
      for (const pt of pulsePoints(m)) { const d = Math.abs(X(pt.t) - x); if (d < bd) { bd = d; best = { type: 'thump', mid: m.id, pid: pt.pid, t: pt.t }; } }
      for (const g of pulseGhosts(m)) { const d = Math.abs(X(g.t) - x); if (d < bd) { bd = d; best = { type: 'tghost', mid: m.id, pid: g.pid, t: g.t }; } }
    }
    return best;
  }
  if (!S.an || (S.phase !== 'structure' && S.phase !== 'clips')) return null;
  const { X } = dGeom();
  if (S.phase === 'clips') {                       // Clips step: only the cut edges can be grabbed (to ripple / trim them); a click anywhere else picks the cut
    let best = null, bd = 6; if (y < BAND) return null;
    S.macros.forEach(m => { for (const c of cutsOf(m)) { if (c.gid === 'start') continue; const d = Math.abs(X(c.t) - x); if (d < bd) { bd = d; best = { type: 'cut', mid: m.id, gid: c.gid, t: c.t }; } } });
    return best;
  }
  if (y < BAND) {                                  // name band: section edges are draggable
    for (let i = 1; i < S.macros.length; i++) if (Math.abs(X(S.macros[i].start) - x) < 8) return { type: 'edge', i };
    return null;
  }
  let best = null, bd = 8;
  S.macros.forEach(m => {
    for (const c of cutsOf(m)) { if (c.gid === 'start') continue; const d = Math.abs(X(c.t) - x); if (d < bd) { bd = d; best = { type: 'cut', mid: m.id, gid: c.gid, t: c.t }; } }
    for (const c of ghostsOf(m)) { const d = Math.abs(X(c.t) - x); if (d < bd) { bd = d; best = { type: 'ghost', mid: m.id, gid: c.gid, t: c.t }; } }
  });
  return best;
}
det.addEventListener('pointermove', e => {
  if (!S.an) return;
  const r = det.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, { T } = dGeom();
  if (dDrag) {
    if (Math.abs(x - dDrag.x0) > 3 && !dDrag.moved) {
      dDrag.moved = true;
      if (dDrag.hit && (dDrag.hit.type === 'cut' || dDrag.hit.type === 'edge')) pushUndo();
      if (dDrag.hit && dDrag.hit.type === 'thump') { pushPulseUndo(); pause(); }
    }
    if (!dDrag.moved) return;
    const h = dDrag.hit;
    if (h && h.type === 'thump') {                 // move a thump; the preview shows it live
      const m = S.macros[macroIdx(h.mid)], E = m.pedits, t = thumpTime(m, T(x), e.shiftKey);
      if (isAdded(E, h.pid)) { const a = E.added.find(a => a.id === h.pid); if (a) a.t = t; } else E.moved[h.pid] = t;
      h.t = t; recalc(); S.t = clamp(t, S.a, S.b); renderPulsePanel();
    } else if (h && h.type === 'tghost') { /* ghosts don't drag */ }
    else if (h && h.type === 'cut') {
      const m = S.macros[macroIdx(h.mid)], cuts = cutsOf(m), k = cuts.findIndex(c => c.gid === h.gid);
      const lo = (cuts[k - 1] ? cuts[k - 1].t : m.start) + 2 / FPS, hi = (cuts[k + 1] ? cuts[k + 1].t : m.end) - 2 / FPS;
      if (RIP.on !== e.altKey && k > 0) {                 // Ripple (the button, or Alt for the other way round): the later cuts are pushed along
        const want = Math.round((T(x) - cuts[k].t) * FPS) / FPS, r = rippleCut(macroIdx(h.mid), h.gid, want); if (r) { h.gid = r.gid; dDrag.rip = (dDrag.rip || 0) + r.d; }
        if (!r && Math.abs(want) >= 1 / FPS) {           // no room to push the later cuts (the edit already runs to the end of the range): move the cut on its own instead
          moveCut(m, h.gid, clamp(snapGrid(T(x), e.shiftKey), lo, hi));
          if (!dDrag.ripSaid && want > 0) { dDrag.ripSaid = true; toast('Ripple has no room to push the later cuts (the edit already reaches the end of your range), so this cut moves on its own.', 'ok'); } }
      } else
      moveCut(m, h.gid, clamp(snapGrid(T(x), e.shiftKey), lo, hi));
    } else if (h && h.type === 'edge') {
      const A = S.macros[h.i - 1], B = S.macros[h.i];
      const t = clamp(snapBeat(T(x), e.shiftKey), A.start + 1, B.end - 1);
      A.end = t; B.start = t; rebuild(true);
    } else if (h && h.type === 'ghost') { /* ghosts don't drag */ }
    else seek(T(x));
    return;
  }
  dHover = dHit(x, y);
  det.style.cursor = !S.an ? 'default' : dHover ? (dHover.type === 'ghost' || dHover.type === 'tghost' ? 'pointer' : 'ew-resize') : (y < BAND || S.phase !== 'structure' ? 'pointer' : 'crosshair');
});
det.addEventListener('pointerleave', () => { if (!dDrag) dHover = null; });
det.addEventListener('pointerdown', e => {
  if (!S.an) return;
  det.setPointerCapture(e.pointerId);
  const r = det.getBoundingClientRect();
  dDrag = { x0: e.clientX - r.left, y0: e.clientY - r.top, moved: false, hit: dHit(e.clientX - r.left, e.clientY - r.top) };
  if (scLocked() && S.phase === 'structure') { dDrag.lk = !!dDrag.hit; dDrag.hit = null; }      // template project: the strip is look-only here
  if (dDrag.hit && dDrag.hit.type === 'edge') pause();
});
let lastClick = { t: 0, x: -99 };
det.addEventListener('pointerup', e => {
  if (!dDrag) return;
  const d = dDrag; dDrag = null; RIP.t = null;
  if (d && d.rip) toast(`<b>Ripple:</b> the later cuts moved ${d.rip > 0 ? 'right' : 'left'} by ${Math.abs(d.rip).toFixed(2)} s; the edit is ${d.rip > 0 ? 'longer' : 'shorter'} by that much. Ctrl+Z undoes it.`, 'ok');
  if (d.moved) { if (d.hit && d.hit.type === 'thump') afterThumpEdit(d.hit.t); else renderStructure(); return; }
  const r = det.getBoundingClientRect(), x = e.clientX - r.left, t = dGeom().T(x);
  const now = performance.now(), dbl = now - lastClick.t < 350 && Math.abs(x - lastClick.x) < 6;
  lastClick = { t: now, x };
  if (scLocked() && S.phase === 'structure') { if (d.lk || dbl) scBlock(); else { pause(); seek(clamp(t, S.a, S.b)); } return; }
  if (S.phase === 'overlays') { const hit = govStripHit(x, e.clientY - r.top); if (hit != null) { S.govSel = hit; renderOverlaysPanel(); return; } }
  if (S.phase === 'pulse') {
    const mi = macroAt(t), m = S.macros[mi];
    if (d.hit && d.hit.type === 'thump') {        // click = options for just this thump
      dHover = null; lastClick.t = 0; openThumpPop(d.hit, e.clientX, e.clientY); return;
    }
    if (d.hit && d.hit.type === 'tghost') {
      pushPulseUndo(); const E = S.macros[macroIdx(d.hit.mid)].pedits; E.removed = E.removed.filter(p => p !== d.hit.pid);
      dHover = null; lastClick.t = 0; afterThumpEdit(d.hit.t); return;
    }
    if (dbl && d.y0 >= BAND) {                      // double-click = add
      pushPulseUndo(); const tt = thumpTime(m, t, e.shiftKey);
      const B = S.an.beats, onBeat = B.find(b => Math.abs(b[0] - tt) < 1e-3);
      m.pedits.added.push({ id: 'a' + (++thumpSeq), t: tt, h: !!(onBeat && onBeat[2]) });
      lastClick.t = 0; S.msel = mi; afterThumpEdit(tt); return;
    }
    seek(t); if (mi !== S.msel) { S.msel = mi; renderPulsePanel(); }
    return;
  }
  if (S.phase !== 'structure') { if (S.phase === 'clips') { const cs = S.sections[sectionIndexAt(t)]; if (cs && manyClick(cs.key, e)) return; } manyClear(); selectCutAt(t); return; }
  if (d.hit && d.hit.type === 'cut' && S.phase === 'structure') { removeCut(S.macros[macroIdx(d.hit.mid)], d.hit.gid); dHover = null; return; }
  if (d.hit && d.hit.type === 'ghost') { restoreCut(S.macros[macroIdx(d.hit.mid)], d.hit.gid); dHover = null; return; }
  const mi = macroAt(t);
  if (d.y0 < BAND) { selectMacro(mi, false); return; }
  if (dbl) { const m = S.macros[mi]; addCut(m, clamp(snapGrid(t, e.shiftKey), m.start + 2 / FPS, m.end - 2 / FPS)); lastClick.t = 0; return; }
  seek(t); if (mi !== S.msel) selectMacro(mi, false);
});
/* mouse wheel = scroll the timeline sideways (when zoomed in); Ctrl + wheel = zoom; or use the bar / slider below */
det.addEventListener('wheel', e => {
  if (!S.an) return;
  const x = e.clientX - det.getBoundingClientRect().left, w = det.clientWidth;
  const { t0, t1 } = S.view, span = t1 - t0, R = S.b - S.a;
  if (e.ctrlKey || e.metaKey) {
    e.preventDefault();
    const tc = t0 + x / w * span, ns = clamp(span * Math.exp(e.deltaY * 0.0015), Math.min(1, R), R); setView(tc - (x / w) * ns, ns);
  } else if (!S.viewFull) {
    e.preventDefault();
    const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY; setView(t0 + d / w * span, span);
  }
}, { passive: false });
const detScroll = $('#det-scroll'), detScrollIn = $('#det-scroll-in'), detZoom = $('#det-zoom');
const zoomMin = () => Math.min(1, S.b - S.a);
function updateTimelineBar() {          // a drawn scrollbar: handle = the visible part of the selection
  if (!S.an) return;
  const R = S.b - S.a, tw = detScroll.clientWidth || 1, w = Math.max(24, tw * (S.view.t1 - S.view.t0) / R);
  const x = (S.view.t0 - S.a) / R * (tw - w + (w > 24 ? 0 : 0)) * (tw / Math.max(1, tw - (w - tw * (S.view.t1 - S.view.t0) / R)));
  detScrollIn.style.width = w + 'px'; detScrollIn.style.left = clamp((S.view.t0 - S.a) / R * tw, 0, tw - w) + 'px';
  if (document.activeElement !== detZoom) detZoom.value = Math.round(100 * Math.log(R / (S.view.t1 - S.view.t0)) / Math.log(R / zoomMin() || 2));
  void x;
}
let tlDrag = null;
detScroll.addEventListener('pointerdown', e => {
  if (!S.an) return;
  const R = S.b - S.a, span = S.view.t1 - S.view.t0, r = detScroll.getBoundingClientRect();
  if (e.target !== detScrollIn) setView(S.a + ((e.clientX - r.left) / r.width) * R - span / 2, span);   // click the track: jump there
  tlDrag = { x0: e.clientX, t0: S.view.t0 }; detScroll.setPointerCapture(e.pointerId); detScroll.classList.add('drag');
});
detScroll.addEventListener('pointermove', e => {
  if (!tlDrag) return;
  const R = S.b - S.a, span = S.view.t1 - S.view.t0, r = detScroll.getBoundingClientRect();
  setView(tlDrag.t0 + (e.clientX - tlDrag.x0) / r.width * R, span);
});
detScroll.addEventListener('pointerup', () => { tlDrag = null; detScroll.classList.remove('drag'); });
detZoom.addEventListener('input', () => {
  const R = S.b - S.a, ns = R * Math.pow(zoomMin() / R, +detZoom.value / 100), tc = (S.view.t0 + S.view.t1) / 2;
  setView(tc - ns / 2, ns);
});
stage.parentElement.addEventListener('dragover', e => { if (S.an && S.sections.length && e.dataTransfer.types.includes('Files')) e.preventDefault(); });
stage.parentElement.addEventListener('drop', e => {            // onto the preview = onto the cut that is showing (extra files fill the next empty cuts)
  if (!S.an || !S.sections.length || !e.dataTransfer.files.length) return; e.preventDefault();
  const sc = S.sections[sectionIndexAt(S.t)]; if (!sc) return; if (S.phase !== 'clips') setPhase('clips');
  handleFiles([...e.dataTransfer.files], sc); selectCutKey(sc.key, false); if (S.scaffold) scaffoldPaint();
});
det.addEventListener('dragover', e => { if (S.phase === 'clips') { e.preventDefault(); det.classList.add('over'); } });
det.addEventListener('dragleave', () => det.classList.remove('over'));
det.addEventListener('drop', e => {
  e.preventDefault(); det.classList.remove('over');
  if (S.phase !== 'clips') return;
  const sc = S.sections[sectionIndexAt(dGeom().T(e.clientX - det.getBoundingClientRect().left))]; if (!sc) return;
  handleFiles([...e.dataTransfer.files], sc); selectCutKey(sc.key, true);
});

function drawDetail() {
  const [w, h] = sizeCanvas(det, dctx);
  dctx.clearRect(0, 0, w, h);
  if (!S.an) {
    dctx.fillStyle = '#6b6a66'; dctx.font = '15px Segoe UI, system-ui, sans-serif'; dctx.textAlign = 'center';
    dctx.fillText(T('Load a song — its sections and cuts show up here, zoomable'), w / 2, h / 2); return;
  }
  const { t0, t1 } = S.view, span = t1 - t0, X = t => (t - t0) / span * w;
  const top = BAND, bh = h - 20, structure = S.phase === 'structure';
  // Macro Sections: name band + tinted body; non-selected sections dimmed
  S.macros.forEach((m, i) => {
    const x0 = Math.max(0, X(m.start)), x1 = Math.min(w, X(m.end)); if (x1 <= 0 || x0 >= w) return;
    const sel = structure && i === S.msel;
    dctx.fillStyle = m.color; dctx.globalAlpha = sel ? .3 : .16; dctx.fillRect(x0, top, x1 - x0, bh - top);
    dctx.globalAlpha = sel ? 1 : .7; dctx.fillRect(x0, 0, x1 - x0, top); dctx.globalAlpha = 1;
    if (x1 - x0 > 40) {
      dctx.fillStyle = '#111'; dctx.font = `${sel ? 700 : 600} 14px Segoe UI, system-ui, sans-serif`; dctx.textAlign = 'left';
      const label = macroName(i) + (structure ? '  ·  ' + T(RATE_NAME[m.rate]) : '');
      dctx.save(); dctx.beginPath(); dctx.rect(x0, 0, x1 - x0, top); dctx.clip(); dctx.fillText(label, x0 + 8, 18); dctx.restore();
    }
  });
  // clips step: filmstrip thumbnails over the cuts
  if (!structure) S.sections.forEach(s => {
    const x0 = X(s.start), x1 = X(s.end), bw = x1 - x0; if (x1 < 0 || x0 > w) return;
    const rc = S.cut[s.key], e = rc && S.binById[rc.b];
    if (e && e.img && e.img.complete && e.img.naturalWidth && bw >= 6) {
      const iw = e.img.naturalWidth, ih = e.img.naturalHeight, ch = bh - top, k = Math.max(bw / iw, ch / ih);
      dctx.globalAlpha = .6; dctx.drawImage(e.img, (iw - bw / k) / 2, (ih - ch / k) / 2, bw / k, ch / k, x0, top, bw, ch); dctx.globalAlpha = 1;
    }
    if (e) { dctx.fillStyle = e.color; dctx.fillRect(x0, bh - 4, bw, 4); }
  });
  // waveform
  const P = S.song.peaks, R = S.song.peakRate, mid = (top + bh) / 2, amp = (bh - top) * 0.42;
  dctx.fillStyle = structure ? 'rgba(235,232,225,.8)' : 'rgba(255,255,255,.45)';
  for (let x = 0; x < w; x++) {
    const i0 = Math.floor((t0 + x / w * span) * R), i1 = Math.max(i0 + 1, Math.floor((t0 + (x + 1) / w * span) * R));
    let m = 0; for (let i = i0; i < i1 && i < P.length; i++) if (P[i] > m) m = P[i];
    const hh = Math.max(.5, m / 99 * amp); dctx.fillRect(x, mid - hh, 1, hh * 2);
  }
  // beats that aren't cuts: small grey ticks at the bottom
  dctx.fillStyle = 'rgba(200,198,190,.55)';
  for (const [t] of S.an.beats) { const x = X(t); if (x >= 0 && x <= w) dctx.fillRect(Math.round(x), bh - 8, 1, 8); }
  // cuts
  if (structure) {
    S.macros.forEach(m => {
      for (const c of ghostsOf(m)) {
        const x = Math.round(X(c.t)) + .5; if (x < -5 || x > w + 5) continue;
        const hov = dHover && dHover.type === 'ghost' && dHover.gid === c.gid && dHover.mid === m.id;
        dctx.strokeStyle = hov ? '#6fcf7a' : 'rgba(255,255,255,.28)'; dctx.setLineDash([3, 4]);
        dctx.beginPath(); dctx.moveTo(x, top + 12); dctx.lineTo(x, bh); dctx.stroke(); dctx.setLineDash([]);
        dctx.strokeRect(x - 4, top + 2, 8, 10);
        if (hov) { dctx.fillStyle = '#6fcf7a'; dctx.font = '700 13px Segoe UI, sans-serif'; dctx.textAlign = 'left'; dctx.fillText(T('+ click to restore'), x + 8, top + 13); }
      }
      for (const c of cutsOf(m)) {
        const x = Math.round(X(c.t)) + .5; if (x < -5 || x > w + 5) continue;
        if (c.gid === 'start') continue;                       // section edges are drawn by the bands
        const hov = (dHover && dHover.type === 'cut' && dHover.gid === c.gid && dHover.mid === m.id) || (dDrag && dDrag.moved && dDrag.hit && dDrag.hit.gid === c.gid && dDrag.hit.mid === m.id);
        const hl = S.hoverCut != null && Math.abs(S.hoverCut - c.t) < 1e-4;
        dctx.fillStyle = hov ? '#ff6b5e' : hl ? ACC : '#ffffff';
        dctx.fillRect(x - (hov || hl ? 1 : .5), top + 12, hov || hl ? 2 : 1, bh - top - 12);
        dctx.fillRect(x - 4, top + 2, 8, 10);
        if (hov) { dctx.font = '700 13px Segoe UI, sans-serif'; dctx.textAlign = 'left';
          dctx.fillText(dDrag && dDrag.moved ? fmt2(c.t) : T('drag to move · click to remove'), x + 8, top + 13); }
      }
    });
  } else {
    dctx.fillStyle = 'rgba(0,0,0,.65)';
    for (let i = 1; i < S.sections.length; i++) { const x = Math.round(X(S.sections[i].start)); if (x >= 0 && x <= w) dctx.fillRect(x, top, 1, bh - top); }
  }
  // section edges (thick) + edge drag affordance in the band
  for (let i = 1; i < S.macros.length; i++) {
    const x = Math.round(X(S.macros[i].start)); if (x < -4 || x > w + 4) continue;
    const hov = dHover && dHover.type === 'edge' && dHover.i === i;
    dctx.fillStyle = hov ? ACC : '#111'; dctx.fillRect(x - 1.5, 0, 3, bh);
    if (structure) { dctx.fillStyle = hov ? ACC : '#fff'; dctx.fillRect(x - 3, 5, 6, top - 10); }
  }
  // transitions
  for (const s of S.sections) {
    if (!s.tout) continue;
    const cx = X(s.end), tw = s.tout / FPS / span * w; if (cx + tw < 0 || cx - tw > w) continue;
    dctx.fillStyle = 'rgba(255,255,255,.9)'; dctx.fillRect(cx - tw / 2, bh - 14, tw, 5);
  }
  // Step 3: where the pulse hits (draggable thumps; faded = removed, click to restore)
  if (S.phase === 'pulse') {
    const dia = (x, y, r) => { dctx.beginPath(); dctx.moveTo(x, y - r); dctx.lineTo(x + r, y); dctx.lineTo(x, y + r); dctx.lineTo(x - r, y); dctx.closePath(); };
    dctx.globalAlpha = S.pulse.on ? 1 : .45;
    for (const m of S.macros) {
      for (const g of pulseGhosts(m)) {
        const x = X(g.t); if (x < -8 || x > w + 8 || g.t < S.a || g.t > S.b) continue;
        const hov = dHover && dHover.type === 'tghost' && dHover.pid === g.pid && dHover.mid === m.id;
        dctx.strokeStyle = hov ? '#6fcf7a' : 'rgba(255,255,255,.35)'; dctx.lineWidth = 1.5; dia(x, top + 16, 6); dctx.stroke(); dctx.lineWidth = 1;
        if (hov) { dctx.fillStyle = '#6fcf7a'; dctx.font = '700 13px Segoe UI, sans-serif'; dctx.textAlign = 'left'; dctx.fillText(T('+ click to restore'), x + 10, top + 21); }
      }
      for (const pt of pulsePoints(m)) {
        const x = X(pt.t); if (x < -8 || x > w + 8 || pt.t < S.a || pt.t > S.b) continue;
        const hov = (dHover && dHover.type === 'thump' && dHover.pid === pt.pid && dHover.mid === m.id) || (dDrag && dDrag.moved && dDrag.hit && dDrag.hit.pid === pt.pid && dDrag.hit.mid === m.id);
        const big = pt.h && S.pulse.heavy, r = big ? 8 : 6, y = top + 16;
        const sel = thumpSel && thumpSel.pid === pt.pid && thumpSel.mid === m.id;
        dctx.fillStyle = hov || sel ? '#ff6b5e' : big && pt.kind === 'zoom' ? '#ffffff' : THUMP_COL[pt.kind] || ACC;
        dctx.globalAlpha = (S.pulse.on ? 1 : .45) * (0.45 + 0.55 * (pt.str / 100));
        dia(x, y, r); dctx.fill(); dctx.globalAlpha = S.pulse.on ? 1 : .45;
        if (pt.moved || pt.added) { dctx.strokeStyle = '#111'; dctx.lineWidth = 2; dia(x, y, r - 2.5); dctx.stroke(); dctx.lineWidth = 1; }
        dctx.globalAlpha *= .4; dctx.fillRect(x - .5, y + r, 1, bh - y - r); dctx.globalAlpha = S.pulse.on ? 1 : .45;
        if (hov) { dctx.globalAlpha = 1; dctx.font = '700 13px Segoe UI, sans-serif'; dctx.textAlign = 'left';
          dctx.fillText(dDrag && dDrag.moved ? fmt2(pt.t) : T('drag to move · click for options'), x + 10, y + 5); dctx.globalAlpha = S.pulse.on ? 1 : .45; }
      }
    }
    dctx.globalAlpha = 1;
  }
  if (S.tapcut) for (const t of S.tapcut.taps) {            // Tap to Cut: a scissors-red line where each cut will be
    const x = X(t); if (x < -8 || x > w + 8) continue; dctx.fillStyle = '#ffd166'; dctx.fillRect(x - 1.5, top, 3, bh - top); dctx.beginPath(); dctx.moveTo(x - 7, top); dctx.lineTo(x + 7, top); dctx.lineTo(x, top + 10); dctx.closePath(); dctx.fill(); }
  if (S.tap) for (const t of S.tap.taps) {
    const x = X(t); if (x < -8 || x > w + 8) continue;
    dctx.fillStyle = '#ff4d6d'; dctx.beginPath(); dctx.arc(x, top + 16, 7, 0, Math.PI * 2); dctx.fill();
    dctx.globalAlpha = .5; dctx.fillRect(x - 1, top + 23, 2, bh - top - 23); dctx.globalAlpha = 1;
  }
  // Step 4: label the slides
  if (S.phase === 'trans') for (const s of S.sections) {
    if (!s.tout && !CAM_TYPES[s.ttype]) continue;
    const cx = X(s.end), tw = Math.max(3, (s.tout || 2 * S.tlen) / FPS / span * w); if (cx + tw < 0 || cx - tw > w) continue;
    dctx.fillStyle = `rgba(${ACC_RGB},.25)`; dctx.fillRect(cx - tw / 2, top, tw, bh - top);
    if (true) { dctx.fillStyle = '#fff'; dctx.font = '700 15px Segoe UI, sans-serif'; dctx.textAlign = 'center';
      dctx.fillText({ left: '\u2190', right: '\u2192', up: '\u2191', down: '\u2193', slowmo: '\u25ce', slowin: '\u25ce', slowout: '\u25ce', spin: '\u27f3', zoomin: '\u2295', zoomout: '\u2296', vig: '\u25c9' }[trParse(s.ttype).base] || '', cx, top + 20); }
  }
  if (S.phase === 'trans') for (const s of S.sections) {
    if (!(s.tflash && s.ttype) && s.ttype !== 'glitch') continue;
    const cx = X(s.end); if (cx < -10 || cx > w + 10) continue;
    dctx.fillStyle = '#fff'; dctx.fillRect(cx - 2, top, 4, bh - top);
    dctx.font = '700 16px Segoe UI, sans-serif'; dctx.textAlign = 'center'; dctx.fillText((s.ttype === 'glitch' ? '\u25a6' : '') + (s.tflash ? '\u2737' : ''), cx, top + (s.tout ? 40 : 20));
  }
  if (S.phase === 'overlays') drawGovStrip(X, w, top, bh);
  // selection outlines
  if (structure && S.macros[S.msel]) {
    const m = S.macros[S.msel]; dctx.strokeStyle = '#fff'; dctx.lineWidth = 3;
    dctx.strokeRect(X(m.start) + 1.5, 1.5, X(m.end) - X(m.start) - 3, bh - 3); dctx.lineWidth = 1;
  }
  if (!structure && S.macros[S.msel]) {
    const list = secsOfMacro(S.macros[S.msel].id);
    if (list.length) { const a = X(list[0].start), b = X(list[list.length - 1].end); dctx.strokeStyle = '#fff'; dctx.lineWidth = 3;
      dctx.strokeRect(a + 1.5, 1.5, b - a - 3, bh - 3); }
    const s = S.sections.find(x => x.key === S.selCut);
    if (s) { dctx.strokeStyle = ACC; dctx.lineWidth = 3; dctx.strokeRect(X(s.start) + 1.5, top + 4, Math.max(3, X(s.end) - X(s.start) - 3), bh - top - 8); }
    dctx.lineWidth = 1;
  }
  // ruler
  dctx.fillStyle = '#141518'; dctx.fillRect(0, bh, w, h - bh);
  const step = niceStep(span, w);
  dctx.fillStyle = '#9a988f'; dctx.font = '12px Consolas, monospace'; dctx.textAlign = 'left';
  for (let t = Math.ceil(t0 / step) * step; t <= t1; t += step) { const x = X(t); dctx.fillRect(x, h - 6, 1, 6); dctx.fillText(step < 1 ? fmt2(t) : fmt(t), x + 3, h - 5); }
  if (!S.viewFull) { const R2 = S.b - S.a; dctx.fillStyle = `rgba(${ACC_RGB},.8)`; dctx.fillRect((t0 - S.a) / R2 * w, h - 3, Math.max(3, span / R2 * w), 3); }
  drawMarkers(dctx, X, h, w);
  drawPlayhead(dctx, X(S.t), h);
  if (RIP.t != null && dDrag) {                        // Ripple while dragging: everything right of the dragged cut is lit, it is being pushed
    const xr = Math.max(0, X(RIP.t)); dctx.save(); const g = dctx.createLinearGradient(xr, 0, w, 0); g.addColorStop(0, `rgba(${ACC_RGB},.34)`); g.addColorStop(1, `rgba(${ACC_RGB},.10)`);
    dctx.fillStyle = g; dctx.fillRect(xr, 0, w - xr, h); dctx.fillStyle = ACC; dctx.fillRect(xr - 1, 0, 3, h);
    dctx.font = '700 12px Inter, system-ui, sans-serif'; dctx.textAlign = 'left'; dctx.textBaseline = 'top'; dctx.fillText(T('RIPPLE') + '  \u00bb\u00bb\u00bb', xr + 8, 6); dctx.restore(); }
}

/* -------------------------------------------------------------- main loop */
let lastPlayIdx = -1;
const PHC = { ct: -1, at: 0 };
let frameErr = '';
function frame() {                       // one mistake in one picture must never stop the preview for good: the next frame always comes
  try { frameDo(); } catch (e) { const m = String(e && e.message || e); if (m !== frameErr) { frameErr = m; console.error('preview:', e); } }
  devWatch(performance.now()); requestAnimationFrame(frame);
}
function frameDo() {
  if (document.body.classList.contains('alt')) { vxTick(true); return; }   // the Timeline is showing
  vxTick(false);
  if (S.playing) {
    { const ct = audio.currentTime, now = performance.now();        // the audio clock ticks in steps: glide between them so the playhead is smooth at 144 / 240 Hz
      if (ct !== PHC.ct) { PHC.ct = ct; PHC.at = now; }
      S.t = ct + Math.min(0.05, Math.max(0, now - PHC.at) / 1000) * (audio.playbackRate || 1); }
    if (S.t >= S.b) { pause(); S.t = S.b; }
    if (!S.viewFull) { const { t0, t1 } = S.view, span = t1 - t0; if (S.t > t1 - span * 0.05 || S.t < t0) setView(S.t - span * 0.1, span); }
  }
  if (S.sections.length) {
    if (introActive() && S.t < S.a) syncVideos(S.a, false); else { syncVideos(S.t, S.playing); syncIntro(-1, false); }
    const ai = sectionIndexAt(S.t);
    if (ai !== lastPlayIdx && S.phase === 'clips') { lastPlayIdx = ai; markSelectedRow(); }
    if (S.playing && playSecEnd != null && S.t >= playSecEnd - 0.02) pause();
    if (S.tapcut) { if (S.playing) S.tapcut.started = true; else if (S.tapcut.started) tapCutStop(); else if (performance.now() - S.tapcut.asked > 3000) tapCutStop(true); }
    if (S.tap) {                            // recording ends when the section finishes or playback stops
      if (S.playing) S.tap.started = true;
      else if (S.tap.started) stopTap();
      else if (performance.now() - S.tap.asked > 3000) { S.tap = null; renderTapUI(); }   // playback never started
    }
  }
  if (OW) bsqSize(false);
  drawStage(S.t); drawOvBoxes(); drawCensorBox(); drawGovBoxes(); drawStageLabel(S.t); drawWave(); drawDetail(); drawPicker(); loopInspector(); updateTimelineBar(); updateTrimbox();
  if (S.phase === 'clips' && (S.playing || cgDrag)) paintGraph(); else if (S.phase === 'velocity') velGraph();
  const lo = timeLo(); $('#tc').innerHTML = (S.t < S.a ? '<span style="color:var(--accent)">INTRO </span>' : '') + `<b>${fmt(S.t - lo)}</b> / ${fmt(S.b - lo)}`;
}
requestAnimationFrame(frame);
setPhase('structure');
renderStructure();

/* ------------------------------------------------------------------ help */
const ui = t => `<span class="ui">${t}</span>`;
const GUIDE = {
  start: { title: 'Getting started', intro: 'First you give Kiru a song. Everything else follows from the beats it finds. Never edited before? Click <b>&#9654; Guide me through an edit</b> (top right of this window): a small guide walks you through a whole edit, one step at a time, and you will have a finished video in about ten minutes.',
    steps: [`Click ${ui('Load song')} in the top-left corner, or drag a music file (mp3, wav, m4a&hellip;) onto the dark strip at the top of the screen.`,
      `A window opens showing your whole song as a wave. Drag the mint ${ui('START')} and ${ui('END')} handles to the part you want to use, or type the times in the boxes. ${ui('Use whole song')} picks everything.`,
      `Not sure where a part is? Click ${ui('&#9654; Listen from Start')} to hear it.`,
      `Click ${ui('Analyze this range &rarr;')} and wait a few seconds while it finds the beats.`,
      `Then just follow the 6 steps down the left bar, top to bottom.`],
    tip: 'The <b>aspect</b> button at the top (16:9) switches the whole edit between <b>16:9</b>, <b>9:16</b>, <b>1:1</b>, <b>4:5</b> and <b>21:9</b> at any time. <b>Project</b> saves or opens an edit (it is also autosaved in this browser, and offered again the next time you start). <b>Templates</b> opens the Template Lab. The sun / moon button switches light and dark mode. <b>Speed</b> (left bar) tunes Kiru for your PC: <b>Automatic</b> reads your processor, memory and graphics card; <b>Low-end</b> keeps playback smooth on a slower PC (blur and glow then only show in the export); <b>High-end</b> preloads more. Exports are identical on every setting. You can always pick a different part of the song later with <b>Change range</b> next to the song name (it rebuilds the sections, but your clips stay in the bin).' },
  structure: { title: 'Structure: where the video cuts', intro: 'We found the beats of your song. The range you picked is one section with a cut on every beat; split it at the playhead if you want parts that cut at different rates, then choose how often the video should cut in each one.',
    steps: [`Pick a section in the list on the right, or click its name on the wave. The chosen one gets a thick <b>white outline</b>.`,
      `Choose how often to cut: ${ui('Every beat')} cuts on every thump. ${ui('&frac12; beat')} and ${ui('&frac14; beat')} cut faster. ${ui('Hold 2')}, ${ui('Hold 3')} and ${ui('Hold 4')} wait that many beats before cutting. ${ui('Heavy only')} cuts only on the strongest hits.`,
      `Want the same for the whole song? Click ${ui('Use this cut rate for every section')}.`,
      `<b>Audio markers</b>: while the song plays, press <kbd>M</kbd> on a drop, a lyric or a hit the beat finder missed. A dashed mint flag appears on both waves, and cuts and thumps you drag snap to it. <kbd>Shift</kbd>+<kbd>M</kbd> removes the nearest one. Open ${ui('Audio markers')} under the section list and click ${ui('&#9986; Cut at every marker')} to cut on all of them at once.`,
      `Move exactly: <kbd>,</kbd> and <kbd>.</kbd> step one frame back / forward (<kbd>Shift</kbd> = 10 frames), <kbd>J</kbd> / <kbd>L</kbd> jump a second, <kbd>K</kbd> or <kbd>Space</kbd> plays and pauses, <kbd>Home</kbd> / <kbd>End</kbd> go to the start / end. <kbd>Ctrl</kbd>+scroll zooms the bottom strip around the mouse.`,
      `Fine-tune on the bottom strip: the <b>white lines are cuts</b>. Drag one to move it, click one to remove it, double-click an empty spot to add one. Faded dashed lines are cuts you removed: click to bring them back.`,
      `Exact selection: type the times in the ${ui('Start')} / ${ui('End')} boxes right above the bottom strip (e.g. <b>0:30.50</b>, Enter jumps there), or press ${ui('Set from playhead')}, or click a mint marker and nudge it one frame at a time with <kbd>&larr;</kbd> / <kbd>&rarr;</kbd> (Shift = 10 frames). In the boxes, <kbd>&uarr;</kbd> / <kbd>&darr;</kbd> nudge too.`,
      `Sections are colour guides, not walls: a video can run across a section start. If a cut would leave a tiny sliver right at a section start (or a section is under 1 second), it is merged automatically, so you never have to fill a 0.2 s gap.`,
      `Section in the wrong place? Rename it with the name menu, use ${ui('Split at playhead')} or ${ui('Merge with next')}, or drag the edge between two sections in the coloured name bar.`,
      `When it looks right, click ${ui('Continue to Clips &rarr;')} at the bottom right.`],
    tip: 'Made a mistake? <b>Undo</b> (or Ctrl+Z) takes it back. Changing a section&rsquo;s cut rate resets the cuts you dragged in that section only. The mint handles on the top wave trim where your video starts and ends.' },
  clips: { title: 'Clips: a video for every cut', intro: 'Every cut gets its own video. Click a cut, give it a clip, and set how fast it plays.',
    steps: [`Click a cut: on the bottom strip, in the cut list on the right, or step through them with the arrow keys. The chosen cut has a <b>mint outline</b> and the big card at the top says &ldquo;Cut 3 of 16&rdquo;.`,
      `Drop a video onto the big box (or click the box, or click a clip in the ${ui('Clip bin')}). <b>Only that cut changes.</b> You can also drop a video straight onto a cut on the bottom strip.`,
      `Want the same video on the whole section? Click ${ui('Apply this cut&rsquo;s video to all cuts in the section')}. Each cut then shows a different moment of it.`,
      `${ui('Start in clip')} picks which moment of the video this cut shows. It gets marked <b>custom</b>. ${ui('&#8634; back to auto')} undoes it.`,
      `${ui('Speed')}: drag the slider (0.1x to 5x) or click a preset like ${ui('0.5x slow-mo')} or ${ui('2x fast')}. When you let go, the cut plays with the music so you can hear if it lands on the beat.`,
      `${ui('Sync to cut')} is the lazy option: it picks the speed for you so the rest of the video fits the cut exactly.`,
      `<b>Sync Action to Beat</b> (open ${ui('Advanced Speed')} under the speed slider): switch it on, drag ${ui('Action point')} to the exact frame of the punch / hit / jump (the box above shows that frame; the 1-frame buttons fine-tune it), then choose ${ui('Land at')}: <b>End of cut</b> puts the action on the last frame before the cut, right on the beat. It works out the speed for you and tells you, e.g. &ldquo;Speeds up to 2.50x so the action at 0:02.50 hits at 0:01.00&rdquo;. ${ui('&#9654; Play the cut to check the hit')} lets you see it land.`,
      `<b>Speed graph</b> (under the speed slider): switch it on and drag the keyframe dots up (faster) or down (slower), like CapCut&rsquo;s speed curve. The inner dots also slide left / right in time (hold <kbd>Shift</kbd> to change only the speed). <b>Double-click the line</b> to add a keyframe (up to 8), <b>double-click a dot</b> to put it back to 1x, <b>right-click a dot</b> to remove it. ${ui('Ease in/out')} smooths the changes. Presets: Hero, Bullet, Flash in, Flash out. Press play: the red line runs through the graph so you can see the ramp land on the beat.`,
      `<b>Transform</b> (under Fill mode): with ${ui('Lock aspect ratio')} on (default) zoom scales evenly and crops, never squishes; switch it off for separate width / height zoom. ${ui('Zoom')} up to 300% and slide ${ui('Left &harr; Right')} / ${ui('Up &#8597; Down')} to frame one part of a video, photo or manga page. ${ui('Ken Burns')} slowly zooms in or out across the whole cut.`,
      `Photos (JPG, PNG) and GIFs go in the bin like videos. A photo becomes a 10-second clip, a GIF becomes a looping video.`,
      `<b>Overlays</b> (in the selected cut): ${ui('&#65291; Add')} up to 10 pictures, GIFs or videos on top of the cut. Drag them in the preview, drag the corner square to resize, or use X / Y / Scale / Opacity. They are part of the cut, so they thump with the pulse and move with the transitions.`,
      `Slow motion: the speed slider is spaced so 0.25x and 0.5x are easy to hit. ${ui('Smooth slow-motion')} makes the render blend frames instead of repeating them, so slowed clips glide instead of stutter.`,
      `${ui('Fill mode')}: <b>Fill &amp; Crop</b> fills the screen, <b>Fit</b> shows the whole video with black bars, <b>Stretch</b> squashes it to fit. ${ui('Fill every empty cut from the bin')} fills whatever is left.`,
      `<b>Triptych</b>: on the card, switch ${ui('Layout')} to ${ui('&#9637; Triptych')}. The box becomes a mini window with three panes: <b>Left</b>, <b>Centre</b> and <b>Right</b>. Drop a different video on each (or click an empty pane, or click a pane and then a clip in the bin: the <b>highlighted</b> pane is the one that gets filled).`,
      `Under each pane: ${ui('Mirror')} flips the left or right video like a mirror image (great for symmetrical shots), and ${ui('Crop')} / ${ui('Fit')} / ${ui('Stretch')} sets how that video fills its pane. The three panes then act as <b>one clip</b>: the speed, start, thumps and transitions move all three together.`,
      `${ui('&#9998; Custom')} pane widths: three sliders (Left / Centre / Right) that always add up to 100%, no gaps.`,
      `Pane layout (the buttons above the panes): ${ui('&#9637; Equal thirds')} has thin gaps, ${ui('&#8660; Stretch sides')} keeps the middle video&rsquo;s own shape and stretches the side panes to meet it, ${ui('&#9635; Stretch all 3')} fills the whole screen with no gaps. You can still change any pane&rsquo;s Crop / Fit / Stretch afterwards.`,
      `Each pane has its own ${ui('Start in clip')} slider. Move it and only that video shifts (its time turns mint). The main ${ui('Start in clip')} slider moves every pane that you haven&rsquo;t set yourself. ${ui('&#8634; follow main')} hands a pane back to it.`,
      `<b>Remove background</b> (in ${ui('Effects')} on the selected cut, Single layout): Kiru finds the person / subject in that video on this PC (on the NVIDIA GPU when there is one) and replaces the rest with ${ui('Black')}, ${ui('White')} or a picture / video ${ui('from the bin')} (${ui('Transparent')} = black here, since nothing is under a Beat Sync cut). The first time takes a while per clip (progress shows in the box); after that it&rsquo;s cached, so changes and re-renders are instant. ${ui('Feather')} softens the edge, ${ui('Expand / Contract')} grows or shrinks the cut-out, ${ui('Threshold')} drops faint see-through bits, ${ui('Edge clean')} removes specks and fills small holes. ${ui('Preview mask')} shows the matte itself: white = kept. It&rsquo;s applied before overlays, effects and thumps.`,
      `${ui('Audio')}: every cut (and every triptych pane) has a volume slider from 0 to 200% for the video&rsquo;s own sound, plus ${ui('Mute')}. Videos without a sound track say so.`,
      `<b>Split</b> (9:16 only): ${ui('&#11026; Split (top / bottom)')} stacks two videos, <b>Top</b> and <b>Bottom</b>. Each has its own video, Crop / Fit / Stretch, Start in clip, Transform (click the pane, then open Transform) and Audio. ${ui('Top height')} (or 40/60 &hellip; 70/30) sets how tall the top one is. Duo and Triptych stay 16:9 only.`,
      `${ui('&#10024; Effects')} (in the selected cut, applied before the thumps): ${ui('Pulsating brightness')} (Speed in Hz, Intensity), ${ui('Shake')}, ${ui('Glitch')} (an RGB-split burst as the cut comes in), ${ui('Zoom blur')} on every thump of the cut, and ${ui('Light leak / flare')}. Switch any on; the preview shows it straight away.`,
      `${ui('Censor')}: blur or black out an area with X / Y / Width / Height (the red dashed box on the preview). ${ui('&#127919; Track object&hellip;')} opens the frame where the playhead is: drag a box around a face or object and press ${ui('Start tracking')}. OpenCV follows it through the cut on this PC, and the censor box moves with it. ${ui('&#10005; stop following')} goes back to a fixed box.`],
    tip: 'The label at the bottom of the big preview always says which section, which cut, which video, which moment and what speed you&rsquo;re seeing.' },
  overlays: { title: 'Polish &middot; Text &amp; layers: animated text and pictures', intro: 'Captions, titles, logos, stickers: layers that sit on top of the finished cuts and transitions, and thump with the beat.',
    steps: [`${ui('T Add text')} adds a text layer where the playhead is (3 seconds long). Type in the box; the font, size, colour, ${ui('Outline')}, ${ui('Drop shadow')} and ${ui('Glow')} are the same text engine as the Timeline and the Image Editor.`,
      `${ui('&#65291; Add picture')} puts a picture from the Clip bin on top (PNG keeps its transparency). ${ui('Upload&hellip;')} adds a new one from your PC.`,
      `${ui('In')} / ${ui('Out')}: which part of the song the layer is on screen. ${ui('In = playhead')} and ${ui('Out = playhead')} set them from where you are. The bars on the bottom strip show every layer; click a bar to pick that layer.`,
      `Move it: drag it on the preview, or use ${ui('X')} / ${ui('Y')}. Resize it: drag the mint corner square, or use ${ui('Scale')}.`,
      `${ui('Animation')}: <b>In</b> (Fade, Slide Up, Bounce), <b>Out</b> (Fade, Slide Down) and <b>Loop</b> (Pulse, Flicker). Use one of each together. Each has its own duration (0.1 to 2 s, starting snappy at 0.3&ndash;0.6 s). Clicking one plays it once.`,
      `Order: the cuts, then the transitions, then your overlays, then the thumps. So when the beat thumps, the overlay thumps with the video. ${ui('&#8593;')} / ${ui('&#8595;')} change which layer is on top.`],
    tip: 'The render uses the exact same easing, timing and motion blur as the preview.' },
  pulse: { title: 'Pulse: make the video thump', intro: 'Here you can make the video &lsquo;thump&rsquo; to the music, a quick zoom punch. You can give the thump a different rhythm than the cuts.',
    steps: [`Switch on ${ui('Pulse is ON')} at the top of the right panel.`,
      `${ui('Intensity')} sets how hard each thump hits.`,
      `${ui('Heavy beats hit harder')} makes the strongest beats zoom further and flash white for a split second.`,
      `Pick a section and choose how often it thumps: the same buttons as the cuts, plus ${ui('No pulse')} to keep a section calm.`,
      `${ui('Motion blur on thumps')} adds a zoom blur that streaks out from the centre on each punch. The slider right next to it sets how strong it is.`,
      `Look at the bottom strip: each <b>mint diamond</b> is a thump, the <b>big white</b> ones are heavy hits.`,
      `${ui('Default thump style')}: <b>Zoom punch</b> (mint diamonds), <b>Brightness flicker</b> (blue, a quick white flash) or <b>Fade out</b> (purple, a soft dip to black on the beat). <b>Click any diamond</b> to give just that thump its own style and ${ui('Strength')}, play around it, or remove it.`,
      `A thump in the wrong place? <b>Drag</b> its diamond to move it, <b>click</b> it for its options (including remove), or <b>double-click</b> an empty spot to add one. It snaps to the beat grid; hold Shift to place it on any frame. The preview jumps there while you drag.`,
      `<b>Tap to Sync</b>: click ${ui('&#9679; Tap to Sync')}, and while the section plays, press <kbd>Space</kbd> on every beat you feel. A red circle on the preview counts your taps. Press ${ui('&#9632; Stop')} or <kbd>Esc</kbd> (or let the section finish), and your taps become the thumps there. ${ui('&#9654; Play my taps')} lets you check them, and the nudge buttons shift them all a frame earlier or later.`,
      `Changed your mind? ${ui('&#8630; Undo')} (or Ctrl+Z) takes back one step, ${ui('&#8634; Reset thumps for this section')} goes back to the automatic grid.`,
      `Click ${ui('&#9654; Play this section')} to feel it.`],
    tip: 'Thumps never move your cuts. You can cut every 2 beats and thump every half beat if you like. Picking a new pulse rate for a section starts that section from a fresh automatic grid (Undo brings your edits back).' },
  velocity: { title: 'Velocity: slow on the beat', intro: 'The clip slows down when the beat hits and speeds up until the next one. Only the clip changes speed: overlays, text and transitions keep their own.',
    steps: [`Open ${ui('3 · Velocity')} (between Clips and Pulse). Click a cut on the strip to see its speed in the graph; the yellow lines are the beats of your song.`,
      `Pick a style: <b>Slam</b> (slow on the hit, races into the next beat: the classic), <b>Hit stop</b> (hangs almost frozen, then catches up), <b>Rush in</b> (the other way round) or <b>Wave</b> (slow on every beat, fast in between). With ${ui('Whole edit')} it goes on every cut at once; ${ui('This cut')} gives one cut its own.`,
      `${ui('Strength')} sets how slow the hit gets. ${ui('Timing')} moves the slow part a few frames before or after the beat. ${ui('Slow on')} picks the beats: only the start of the cut, every beat, every 2nd or every 4th.`,
      `By hand: switch on ${ui('Slow it by hand (Hold V)')}, press play and <b>hold V</b> where you want it slow. With ${ui('Snap to the beat')} both ends land on the beat. Every slow-down shows as a small button: click it to play it, click its cross to remove it.`,
      `${ui('Turn all velocity off')} at the top puts every clip back to its own speed in one click.`,
      `Timeline: select a clip, ${ui('Time Remapping')} > ${ui('&#9889; Velocity to the beat')} > ${ui('Apply')}. It uses the beat markers under the clip.`],
    tip: 'Slow parts can be made of real frames (always clean, best for anime), new frames drawn along the motion, or mixed frames. The first time you play a slowed cut, Kiru prepares it for a moment; after that it plays smoothly.' },
  tracking: { title: 'Tracking: stick a layer to something that moves', intro: 'Pin text, a picture or any clip to a hand, a face or a sign in a video, so it moves with it (and can grow and turn with it too). Timeline only.',
    steps: [`Select the video clip with the thing in it. In ${ui('Effect Controls')}, open ${ui('Tracking')} and click ${ui('+ Add tracker')}. A yellow square appears in the monitor.`,
      `Put the playhead on a frame where it is easy to see. Drag the square onto it; drag a corner to make the square fit it (something with detail inside tracks best).`,
      `Click ${ui('Track &#9654;')}. The playhead moves along as it tracks. If it started mid-clip, click ${ui('&#9664; Track back')} for the part before.`,
      `If the square slips somewhere: click Stop, go to the frame where it went wrong, drag it back onto the target and track again from there. ${ui('Smoothing')} calms small jitter.`,
      `Select the layer that should follow (text, a picture, a clip on a higher track). Under ${ui('Tracking')} > ${ui('Follow a tracker')}, pick the tracker. Tick ${ui('Scale')} and / or ${ui('Rotation')} to grow and turn with it too.`,
      `It follows from where it sits now. Move it as usual to change where it sits next to the tracked point; its own keyframes and animations still work on top.`],
    tip: 'Rename trackers (click the name) when there are several: the list in Follow a tracker shows the name and the clip. A clip can hold as many trackers as you like, and a layer can follow one from any clip.' },
  trans: { title: 'Transitions: how one shot moves to the next', intro: '&lsquo;Cut&rsquo; just switches to the next shot. A slide pushes the old shot off the screen in the direction of the arrow.',
    steps: [`Pick a section in the list on the right.`,
      `First pick the ${ui('Transition speed')} at the top: <b>Fast</b> is an instant swipe, <b>Slow</b> is a soft move. It applies to every transition. Whatever the speed, every move is <b>smoothed</b> the CapCut way: it starts slow, whips through the middle and lands softly, and the blur is strongest exactly when the picture moves fastest.`,
      `${ui('Feel')} sets how hard every move snaps: <b>Smooth</b> eases gently, <b>Snappy</b> is the quick CapCut whip (the default), <b>Punchy</b> holds still, then slams across in a couple of frames.`,
      `Choose the section&rsquo;s default transition. The <b>camera moves</b> (${ui('&#8853; Zoom in')}, ${ui('&#8854; Zoom out')}, ${ui('&#8592; Slide')}, ${ui('&#10227; Spin')}, ${ui('&#9673; Vignette')}) cut hard exactly on the beat: the old shot speeds into the move and the new one comes out of it, motion-blurred, with mirrored edges so there is never black. ${ui('&#10036; + Punch')} makes any of them slam instead of glide.`,
      `Want a flash too? Switch on ${ui('&#10039; + Flash on top')}. It stacks on any transition, so a cut can flash white while it swipes or spins.`,
      `To change just one cut, click it in the list and pick a different transition (and its own + Flash). It gets marked <b>custom</b>. ${ui('&#8634; use section default')} puts it back.`,
      `More looks: ${ui('&#9711; Circle')}, ${ui('&#9733; Star')} and ${ui('&#9670; Diamond')} open the next shot through a growing shape (${ui('&#10036; + Punch')} snaps it open and the new shot lands, ${ui('&#8853; + Zoom')} pushes through the shape), ${ui('&#9641; Pixelate')} dissolves through big pixels, ${ui('&#10036; Zoom punch')} is the snappy CapCut punch: a quick 110% punch in, a hard cut on the beat, and the next shot punches back out (4&ndash;8 frames, following Fast / Normal / Slow), ${ui('&#9889; Zoom punch sync')} dives deep into the outgoing shot, hard-cuts on the beat and snaps out of a zoom on the next one.`,
      `Soft ones: ${ui('&#9680; Cross dissolve')} blends the two shots, ${ui('&#9679; Dip to black')} fades out and back in, ${ui('&#9675; Flash white')} burns to white on the beat and comes back on the next shot, ${ui('&#9664; Soft wipe left')} / ${ui('&#9654; Soft wipe right')} draw the next shot across with a soft edge.`,
      `Click ${ui('&#9654; Preview this transition')} to watch just that moment.`,
      `On the bottom strip, the white bars and arrows show where every slide happens.`],
    tip: 'The blends and shapes overlap the two shots, so they need a cut longer than the transition (the list tells you when one is too short). Camera moves fit any cut. Don&rsquo;t want the blur? Switch off <b>Motion blur on transitions</b>.' },
  polish: { title: 'Polish &middot; Titles &amp; finish: look, title, watermark, intro', intro: 'Finishing touches on top of the whole edit. Everything shows live on the preview, so just play it from the start.',
    steps: [`${ui('Look')}: one colour grade over the whole edit. Click a preset (Anime pop, Cinematic, Warm, Cold, Faded, Mono&hellip;) or move ${ui('Contrast')}, ${ui('Brightness')}, ${ui('Saturation')}, ${ui('Warmth')}, ${ui('Tint')} and ${ui('Vignette')} yourself. The preview shows exactly what the export gets.`,
      `${ui('Enable Intro Sequence')}: uses the part of the song <b>before</b> your selection (if your selection starts at 0:30, the intro plays 0:00&ndash;0:30), so you don&rsquo;t pick any new music. The video gets that much longer.`,
      `Drop 1 to 4 ${ui('Intro clips')} into the four slots (or click a slot). They cut on the beats of the intro music at the ${ui('Cut rate')} you pick: ${ui('&frac12; beat')}, ${ui('Every beat')}, ${ui('Hold 2')} or ${ui('Hold 4')}.`,
      `${ui('Intro blur strength')} sets how blurred the intro starts, ${ui('Blur fade-out time')} how many seconds before the drop it comes into focus, ${ui('Audio fade-in')} how slowly the music rises at the very start. The music then flows straight into your main edit, because it&rsquo;s the same song.`,
      `${ui('&#9654; Play the intro into the drop')} plays it from the start of the video into the first seconds of the main edit. The clock under the preview says <b>INTRO</b> while you&rsquo;re in it.`,
      `${ui('Blur the start of the edit')} (for when you don&rsquo;t use an intro): the main edit opens under a heavy blur that clears smoothly. ${ui('Clears after')} sets how many seconds that takes, ${ui('Blur amount')} how strong it starts. ${ui('&#9654; Play the intro')} shows it.`,
      `${ui('Glowing title')}: switch it on and type your title. Pick its ${ui('Size')}, a ${ui('Colour')} (or click one of the round colour dots), a ${ui('Font')} and where it sits: ${ui('Top')}, ${ui('Middle')} or ${ui('Lower third')}.`,
      `${ui('Glow')} sets how strong the soft halo around the letters is. The letters also get a 3D edge behind them automatically.`,
      `${ui('Appears at')} picks when the title fades in (or move the red playhead and click ${ui('Start at the playhead')}). ${ui('On screen for')} is how long it stays before fading out. ${ui('&#9654; Preview the title')} plays just that part.`,
      `${ui('Watermark')}: type your name or handle. Choose its size, how see-through it is (${ui('Opacity')}) and where along the bottom it sits. It slowly breathes in and out for the whole video.`,
      `When you&rsquo;re happy, click ${ui('Next: Export &rarr;')}.`],
    tip: 'The preview label is hidden on this step so you can see the watermark. Fonts come from your computer (Windows has all of them). If one is missing, a plain bold font is used instead.' },
  render: { title: 'Export: make the final video', intro: 'Last step. Check the list, watch it once, pick a format, then create the finished video file.',
    steps: [`Read the checklist on the right. A <b>red &#10005;</b> means something is missing, usually a cut without a video. It tells you which one.`,
      `Click ${ui('&#9654; Play the whole edit from the start')} to watch it.`,
      `${ui('Quick presets')} set the shape and the format in one click: YouTube 16:9, TikTok / Reels / Shorts 9:16, Instagram 4:5, Square, a small file for Discord, or a ProRes master.`,
      `Or choose yourself: ${ui('MP4')} (H.264) plays everywhere. ${ui('MP4 HEVC')} is about half the size. ${ui('MOV ProRes')} is a huge, near-lossless file for more editing in another program. ${ui('WebM')} is for web pages. ${ui('Quality')} trades file size against detail, and ${ui('Half size')} makes a quick small copy.`,
      `${ui('Global audio')}: ${ui('Song')} sets the music level and ${ui('Clips (video audio)')} the level of every clip&rsquo;s own sound. ${ui('Song fade in')} / ${ui('Song fade out')} ramp the music at the start and the end. ${ui('Clip sound crossfade')} is the tiny fade at every hard cut that stops clicks; raise it for softer joins. A limiter stops loud mixes from crackling.`,
      `Click ${ui('Export')}. A progress bar shows how it&rsquo;s going. Long edits take a few minutes, and you can cancel.`,
      `When it&rsquo;s done, click ${ui('Save video')}. It goes to your Downloads folder.`,
      `<b>Export Queue</b>: ${ui('&#65291; Add to Queue')} saves this edit exactly as it is now (keep editing, or make another one). ${ui('Queue')} in the left bar shows the list: ${ui('&#9654; Start Queue')} renders them one after another (e.g. overnight), ${ui('&#9632; Stop')} puts the current one back to Waiting, &#8635; renders one again. Finished videos go straight into the <b>Exports</b> folder next to Start_Tool.bat and are never auto-deleted.`],
    tip: 'Nothing leaves your computer. If you don&rsquo;t save an export, it deletes itself after 2 hours, and the app cleans up its temporary files when you close it.' },
  about: { title: 'About Kiru', intro: 'Kiru is a creator suite that runs entirely on your PC: beat-synced edits, a multi-track timeline and an image editor in one app.',
    steps: ['<b>&copy; 2026 Aden. All rights reserved.</b>',
      'Built with Flask, PyWebView, FFmpeg, OpenCV, librosa and ONNX Runtime.',
      '<b>Private by design.</b> Nothing you load is uploaded. The temp folder is emptied every time Kiru starts and closes. The only downloads are the cut-out models (once) and free fonts you click on.',
      '<b>Settings</b> (the gear at the bottom of the left bar): theme (Dark, Light, OLED Black), language, the performance profile for this PC, audio devices, and <b>Show the guide</b>. Translations are JSON files in the <b>locales</b> folder; anything not translated stays in English.',
      '<b>Record Voiceover</b> in the Timeline records the microphone chosen in Settings while the edit plays, then puts the take on an audio track where the playhead was.',
      '<b>You can always go back.</b> <b>Undo</b> and <b>Redo</b> in the top bar (Ctrl+Z / Ctrl+Shift+Z) work in Beat Sync, the Timeline and the Image Editor, and cover every change.',
      '<b>Save Project</b> (Ctrl+S) writes one small <b>.kiru</b> file: the Beat Sync edit, the Timeline and the picture. <b>Open Project</b> (Ctrl+O) brings it back. Media is not stored in it: a file that has moved is outlined in red until you point Kiru to it (pick the files, or paste the folder they are in).',
      'Your templates, fonts and exports live in the <b>templates</b>, <b>fonts</b> and <b>Exports</b> folders next to the program.'],
    tip: 'Kiru is free and open source (MIT). Found a bug or have an idea? Open an issue on the project page.' },
  image: { title: 'Image Editor: layers, cut-outs, styles and poster templates', intro: 'The third mode in Kiru. Thumbnails, posters, cut-outs for your edits. Everything runs on this PC; the only thing that ever uses the internet is downloading a free font, and only when you click it.',
    steps: [`${ui('Open')} a picture (or drop / paste one), or ${ui('New')} for a blank canvas. Tools are on the left; their keys are in the tooltips.`,
      `<b>Selecting</b>: ${ui('Select Subject')} finds the person or object automatically. ${ui('Sel. brush')} <kbd>A</kbd>: paint roughly over a thing and the selection grows to its edges and stops there; hold <kbd>Alt</kbd> to take away. Magic Wand <kbd>W</kbd> picks one colour. ${ui('Grow')} / ${ui('Shrink')} / ${ui('Smooth')} / ${ui('Feather')} tidy the edge; Refine Edge <kbd>R</kbd> fixes an automatic cut-out with green / red scribbles.`,
      `${ui('Copy to new layer')} (<kbd>Ctrl</kbd>+<kbd>J</kbd>) lifts the selection onto its own layer.`,
      `${ui('Separate')} <kbd>G</kbd>: draw a rough line <b>inside</b> a shape (a paper scrap, a letter tile, a sticker). The whole shape snaps onto its own layer with a transparent background and is painted out of the picture below; hold <kbd>Alt</kbd> to leave the picture below untouched. Got too much? Draw a shorter line that stays on one colour. This is how you take a collage apart piece by piece.`,
      `<b>Recolour</b> (Area effects &amp; censor): select an area, pick the new colour, ${ui('Apply')}. Only the hue changes; every pixel keeps its own light and dark, so skin, cloth and shadows still look real.`,
      `<b>Layer Style</b>: <b>double-click a layer</b> in the list. Stroke / Outline, Drop Shadow, Bevel &amp; Emboss, Inner Glow, Outer Glow, each with its own switch and sliders. The canvas updates as you drag; drag the window by its top bar if it is in the way. A layer with a style shows an <b>fx</b> badge.`,
      `<b>Template from a reference</b>: ${ui('&#10024; Template')} and pick a finished poster or thumbnail. Kiru rebuilds it as layers: Background (words and subject painted out), Shapes, a grey <b>Drop image here</b> subject spot, and one Text layer per line.`,
      `Drop your own photo on the grey spot (or double-click it): your subject is cut out and stood where the old one was.`,
      `The <b>font report</b> names the font on your PC that looks most like each line and how close it is. Not close? Click one of the free look-alikes: it is downloaded into the <b>fonts</b> folder and used. Put your own .ttf / .otf files in that folder and they appear in every font list. ${ui('Fonts')} in the top bar re-opens the report.`,
      `${ui('Export')} saves a PNG; ${ui('Send')} puts the picture in the Beat Sync clip bin.`],
    tip: 'Image templates work best on posters with clear, straight text. Curved or hand-drawn lettering stays in the Background layer instead of being rebuilt.' },
  timeline: { title: 'Timeline: the manual multi-track editor', intro: 'One of the modes in Kiru. Beat Sync builds an edit from the music for you; the Timeline is where you place and animate everything by hand, Premiere-style, with CapCut-style drag-on effects. Switch with the Beat Sync / Timeline buttons at the top of the left bar. Each editor keeps its work when you switch.',
    steps: [`<b>Project</b> (top left): click ${ui('&#65291; Import')} or drop files in. Videos, pictures, GIFs and audio all work; heavy formats (MKV, HEVC, ProRes&hellip;) get a light preview copy automatically.`,
      `Drag an item onto a track: <b>V1&ndash;V3</b> for picture (V3 is on top), <b>A1&ndash;A2</b> for sound. You can also drop files from your PC straight onto a track.`,
      `<b>Move</b> a clip by dragging it, <b>trim</b> by dragging its edges. ${ui('Selection')} <kbd>V</kbd> is the normal tool; ${ui('Razor')} <kbd>C</kbd> cuts where you click; <kbd>Ctrl</kbd>+<kbd>K</kbd> cuts at the playhead. ${ui('Snap')} <kbd>S</kbd> makes edges stick to the playhead, other clips and markers.`,
      `<b>Effect Controls</b> (right): select a clip to see Motion (Position, Scale, Rotation, Anchor), Opacity and Blend Mode, Time Remapping, Crop, Color (Hue, Saturation, Brightness, plus Lift / Gamma / Gain and LUTs), Background Removal, Audio, and the clip&rsquo;s Effects.`,
      `<b>Keyframes</b>: click the stopwatch next to Position, Scale, Rotation or Opacity. It lights up and drops a keyframe at the playhead; move the playhead, change the value, and you get the next keyframe. Diamonds on the clip show where they are.`,
      `<b>Effects</b> tab: ten shelves you can search. Drag anything onto a clip, or double-click to apply it to the selected clip. <b>Visuals</b> and some <b>Motion</b> items are effects: the clip gets a small &#10022; badge and sliders under <b>Effects</b> in Effect Controls.`,
      `<b>Modern YT</b>, <b>Animate In / Out</b>, <b>Loops</b> and <b>Transitions</b> write ordinary <b>keyframes</b> (Punch-In, Smooth Zoom, Whip Pan, Screen Shake, Pop-Up Text, Pop In, Slide In&hellip;). Nothing is hidden: fine-tune or delete them in Effect Controls. A <b>transition</b> dropped on a clip shapes the cut at its <i>start</i>, on that clip and the one before it.`,
      `<b>Animate in / out</b> (top of Effect Controls) is the easy way to make a PNG, a text or a clip arrive and leave: pick the move, its length and its easing. <b>Graphics</b> (arrows, circles, pins) and <b>Text Styles</b> (name tag, subtitle, big number) add a ready-animated layer at the playhead. <b>Sound FX</b> go to A1 / A2.`,
      `<b>Right-click</b> a clip, or the picture in the monitor: Fit / Fill / Stretch to Screen, Flip Horizontal / Vertical, Mirror, Reset Transform, Speed Up (1.5x), Slow Down (0.5x), Detach Audio, and <b>Link / Unlink</b> (a linked clip and its audio move together).`,
      `<b>Freeze Frame</b>: put the playhead on a frame, right-click the video clip &gt; Freeze Frame. A 5-second still of that frame is inserted there and the clip carries on after it. <b>Audio</b> (right-click a clip with sound): Channel Mode (Stereo, Mono, Left Only, Right Only), a Pan slider and Normalize to &minus;14 LUFS. Drag one audio clip onto the end of another on the same track and the overlap becomes a <b>crossfade</b>.`,
      `<b>Adjustment Layer</b> (toolbar): an empty layer whose effects, Color, Adjust and Opacity change every clip on the tracks below it. <b>Green Screen</b> (Effects &gt; Visuals): click Eyedropper, then the background in the picture; Threshold removes more or less. <b>Save as Preset</b> (top of Effect Controls) keeps a clip's look under <b>My Presets</b> in the Effects tab.`,
      `<b>3D transitions and Motion Graphics</b> (Effects tab): 3D Cube, 3D Flip, Squeeze, Radial / Star / Diamond Wipe, Sparkle Burst, Star Wipe, Light Leak. Drop one on a clip: it plays over the cut at that clip's start, as long as the clip before it touches it on the same track. The <b>headphone</b> button on a track header solos that track.`,
      `<b>Right-click a track header</b> (V1, A1&hellip;): Add Video Track Above / Below, Add Audio Track, Delete Track. Up to 16 video and 6 audio tracks. On an audio track: <b>Auto-Duck to Video Audio</b> turns that track down by about 15 dB while a video clip has sound and brings it back when the video is quiet.`,
      `<b>Keyframe easing</b>: put the playhead on a keyframe (the arrows next to the diamond jump to them) and <b>right-click the diamond</b>: Linear, Ease In, Ease Out, Ease In-Out. Ease Out leaves the keyframe slowly, Ease In arrives slowly, both together give a smooth S curve. The diamond glows when it is eased.`,
      `<b>Speed</b>: Time Remapping has the Speed slider and the same keyframe <b>Speed graph</b> as Beat Sync. A speed-graph clip plays without its own sound.`,
      `${ui('T Text')} <kbd>T</kbd> adds a text layer with the same fonts, styles and In / Out / Loop animations as Beat Sync.`,
      `<b>Markers</b>: <kbd>M</kbd> drops one at the playhead; ${ui('Beat markers')} finds the beats of the music on A1; ${ui('Tap to Sync')} lets you tap them in. <kbd>I</kbd> and <kbd>O</kbd> mark an In and Out range (<kbd>X</kbd> clears it).`,
      `${ui('Export')} (top right) opens the same export options as Beat Sync: the quick presets, MP4 / HEVC / ProRes / WebM, quality, size, ${ui('&#65291; Add to Queue')}, and &ldquo;only between the In and Out marks&rdquo;. The aspect button next to it sets the sequence shape.`],
    tip: 'Coming from Beat Sync? <b>Send to Timeline Editor</b> (Export step, or the template banner) lays your edit out here: every cut is a clip on V1 / V2, transitions and thumps become keyframes, text goes to V3 and the song to A1. Some transitions are approximated; the message after sending says which.' },
  keys: { title: 'Keyboard shortcuts', intro: 'Everything you can do without the mouse.',
    steps: [`<kbd>Space</kbd> or <kbd>K</kbd>: play / pause.`,
      `<kbd>,</kbd> / <kbd>.</kbd>: one frame back / forward. With <kbd>Shift</kbd>: 10 frames.`,
      `<kbd>J</kbd> / <kbd>L</kbd>: one second back / forward. With <kbd>Shift</kbd>: 5 seconds.`,
      `<kbd>Home</kbd> / <kbd>End</kbd>: start / end of the edit.`,
      `<kbd>M</kbd>: audio marker at the playhead. <kbd>Shift</kbd>+<kbd>M</kbd>: remove the nearest marker.`,
      `<kbd>&larr;</kbd> / <kbd>&rarr;</kbd>: previous / next cut (Clips, Transitions), or nudge the selected marker one frame.`,
      `<kbd>Ctrl</kbd>+<kbd>Z</kbd>: undo (Structure and Pulse). <kbd>Ctrl</kbd>+<kbd>S</kbd>: save the project file.`,
      `<kbd>Ctrl</kbd>+scroll on the bottom strip: zoom. Scroll: move along. <kbd>Shift</kbd> while dragging: no beat snap.`,
      `<kbd>F1</kbd>: this help. <kbd>Esc</kbd>: close a window or stop Tap to Sync.`,
      `<b>In the Timeline</b>: <kbd>V</kbd> Selection, <kbd>C</kbd> Razor, <kbd>S</kbd> snapping, <kbd>Ctrl</kbd>+<kbd>K</kbd> cut at the playhead, <kbd>I</kbd> / <kbd>O</kbd> In and Out marks (<kbd>X</kbd> clears), <kbd>M</kbd> marker, <kbd>T</kbd> text, <kbd>J</kbd> <kbd>K</kbd> <kbd>L</kbd> back / stop / play, <kbd>&larr;</kbd> <kbd>&rarr;</kbd> one frame (<kbd>Shift</kbd> = 5), <kbd>Delete</kbd> removes the clip, <kbd>Ctrl</kbd>+<kbd>Z</kbd> / <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Z</kbd> undo / redo, <kbd>+</kbd> <kbd>&minus;</kbd> zoom, <kbd>\\</kbd> fit.`],
    tip: 'Shortcuts are off while you type in a text box.' },
};
const HELP_ORDER = [['start', 'Getting started'], ['structure', '1 · Structure'], ['clips', '2 · Clips'], ['velocity', '3 · Velocity'], ['pulse', '4 · Pulse'], ['trans', '5 · Transitions'], ['overlays', '6 · Polish: text'], ['polish', '6 · Polish: finish'], ['render', '7 · Export'], ['timeline', 'Timeline'], ['tracking', 'Timeline · Tracking'], ['image', 'Image Editor'], ['keys', 'Shortcuts'], ['about', 'About']];
const currentGuide = () => document.body.classList.contains('tl') ? 'timeline' : (!S.an ? 'start' : S.phase);
function openHelp(which) {
  closeWelcome();
  showGuide(which || currentGuide());
  $('#help').classList.remove('hidden');
  $('#help-close').focus();
}
function showGuide(key) {
  const g = GUIDE[key], here = currentGuide();
  $('#help-nav').innerHTML = HELP_ORDER.map(([k, name], i) =>
    `<button data-k="${k}" class="${k === key ? 'on' : ''}"><b>${/^\d/.test(name) ? name[0] : '&#9670;'}</b>${name.replace(/^\d · /, '')}${k === here ? '<span class="you">You are here</span>' : ''}</button>`).join('');
  $('#help-here').textContent = key === here ? 'You are here' : (key === 'start' ? 'Before step 1' : key === 'templates' || key === 'keys' || key === 'timeline' ? 'Extra' : 'Step ' + HELP_ORDER.find(h => h[0] === key)[1][0]);
  $('#help-title').innerHTML = g.title;
  $('#help-intro').innerHTML = g.intro;
  $('#help-steps').innerHTML = g.steps.map(t => `<li><span>${t}</span></li>`).join('');
  $('#help-tip').innerHTML = g.tip ? '<b>Good to know:</b> ' + g.tip : '';
  $('.help-body').scrollTop = 0;
}
const closeHelp = () => $('#help').classList.add('hidden');
$('#btn-help').onclick = () => openHelp();
$('#help-close').onclick = closeHelp;
$('#help').addEventListener('click', e => { if (e.target.id === 'help') closeHelp(); });
$('#help-nav').addEventListener('click', e => { const b = e.target.closest('button'); if (b) showGuide(b.dataset.k); });

