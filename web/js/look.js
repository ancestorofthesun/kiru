function introSig(g) {
  const it = S.polish.intro; if (!it.on) return 0;
  const N = Math.max(1, Math.round(it.dur * FPS)); if (g < 0 || g >= N) return 0;
  const q = (g + 0.5) / N, sig = INTRO_SIG * it.amt / 100 * (1 - q * q * (3 - 2 * q));
  return sig >= INTRO_LEVELS[0] * 0.75 ? nearest(INTRO_LEVELS, sig) : 0;
}
const hexRGB = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
const mixHex = (c, d, k) => { const a = hexRGB(c), b = hexRGB(d); return 'rgb(' + a.map((x, i) => Math.round(x + (b[i] - x) * k)).join(',') + ')'; };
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
function lookAt(u) { const sg = lookSegs(); if (!sg.length) return S.polish.look; const g = sg.find(x => u >= x.a - 1e-6 && u < x.b - 1e-6); return g ? g.look : null; }
function lookEdit() { const sg = lookSegs(); if (!sg.length) return S.polish.look; S.lkSel = clamp(S.lkSel | 0, 0, sg.length - 1); return sg[S.lkSel].look; }
let lookSig = '';
function lookFilter(L) {
  const sig = JSON.stringify(L); if (sig === lookSig) return; lookSig = sig;
  const c = L.contrast / 100, b = L.bright / 100, m = lookMatrix(L), ic = (0.5 - 0.5 * c + b).toFixed(4);
  const k = Math.round((L.sharp || 0) / 100 * 20) / 20;
  $('#k-look').innerHTML = (k ? `<feConvolveMatrix order="3" preserveAlpha="true" edgeMode="duplicate" kernelMatrix="0 ${-k} 0 ${-k} ${1 + 4 * k} ${-k} 0 ${-k} 0"/>` : '') + `<feComponentTransfer><feFuncR type="linear" slope="${c}" intercept="${ic}"/><feFuncG type="linear" slope="${c}" intercept="${ic}"/><feFuncB type="linear" slope="${c}" intercept="${ic}"/></feComponentTransfer>` +
    `<feColorMatrix type="matrix" values="${m.map(r => r.map(v => v.toFixed(5)).join(' ') + ' 0 0').join(' ')} 0 0 0 1 0"/>`;
}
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
  if (L.glow > 0 && !S.fxLite) {
    if (!drawLook.g) drawLook.g = document.createElement('canvas'); const gc = drawLook.g; if (gc.width !== W || gc.height !== H) { gc.width = W; gc.height = H; }
    const gx = gc.getContext('2d'); gx.clearRect(0, 0, W, H); gx.filter = `url(#k-glow) blur(${(GLOW_SIGMA * W / 1920).toFixed(2)}px)`; gx.drawImage(lookC, 0, 0); gx.filter = 'none';
    sctx.globalCompositeOperation = 'screen'; sctx.globalAlpha = GLOW_GAIN * L.glow / 100; sctx.drawImage(gc, 0, 0); sctx.globalAlpha = 1; sctx.globalCompositeOperation = 'source-over';
  }
  if (L.vig > 0) {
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
  const k = W / OW, G = gv / FPS;
  const sig = introActive() ? (gv >= introFrames() ? seqSig(gv) : 0) : introSig(g);
  if (sig && S.fxLite) fxSkipped = true;
  else if (sig) {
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
      if (sh.on && sh.op > 0) {
        if (sh.blur >= 1 && S.fxLite) fxSkipped = true;
        sctx.globalAlpha = al * sh.op / 100; sctx.fillStyle = sh.color;
        if (sh.blur >= 1 && !S.fxLite) sctx.filter = `blur(${(sh.blur / 2 * k).toFixed(2)}px)`;
        sctx.fillText(txt, x + (sh.x * k + depth * step), y + (sh.y * k + depth * step)); sctx.filter = 'none';
      }
      sctx.globalAlpha = al * (0.85 + 0.15 * Math.sin(2 * Math.PI * tau / 1.6));
      sctx.fillStyle = gcol; sctx.shadowColor = gcol;
      if (gk > 0 && S.fxLite) fxSkipped = true;
      for (const sg of [Math.max(4, tt.size * 0.22 * gk), Math.max(2, tt.size * 0.07 * gk)]) {
        if (gk <= 0 || S.fxLite) break;
        sctx.shadowBlur = sg * 2 * k; sctx.fillText(txt, x, y); sctx.fillText(txt, x, y);
      }
      sctx.shadowBlur = 0; sctx.shadowColor = 'transparent'; sctx.globalAlpha = al;
      for (let d = depth; d >= 1; d--) {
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
    wmBack(sctx.canvas); if (wm.look) { const a = wm.opacity / 100 * clamp(G / 1, 0, 1) * clamp((TOT - G) / 1, 0, 1); if (a > 0) { wmPaint(sctx, wm, G, W, H, k, a); } }
    else if (al > 0) {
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
      else if (gl.amt > 0) {
        const sg = Math.max(2, wm.size * 0.12 * gl.amt / 100) * k;
        sctx.shadowColor = gl.color; sctx.fillStyle = gl.color; sctx.strokeStyle = gl.color;
        for (const b of [sg * 2, sg * 0.7]) { sctx.shadowBlur = b; sctx.fillText(wt, x, y); if (ow) { sctx.lineWidth = 2 * ow * k; sctx.strokeText(wt, x, y); } }
        sctx.shadowBlur = 0; sctx.shadowColor = 'transparent';
      }
      if (sh.on && sh.op > 0) {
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
    if (G >= O.start && G < end) {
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
  stage.style.aspectRatio = `${OW} / ${OH}`; stage.style.setProperty('--ar', OW / OH); stage.classList.toggle('portrait', P);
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
setTheme(); cbApply();
tmpC.getContext('2d', { willReadFrequently: false });
function withTmp(fn, cv) {
  const keep = sctx; sctx = (cv || tmpC).getContext('2d'); sctx.setTransform(1, 0, 0, 1, 0, 0); sctx.clearRect(0, 0, W, H);
  try { fn(); } finally { sctx = keep; sctx.setTransform(1, 0, 0, 1, 0, 0); }
}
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

function play() {
  if (!S.an) return;
  startAudioGraph();
  if (S.t >= S.b - 0.05 || S.t < timeLo()) S.t = timeLo();
  audio.currentTime = S.t;
  audio.play().then(() => { S.playing = true; $('#btn-play').innerHTML = '&#10074;&#10074;'; }).catch(() => {});
}
function pause() { audio.pause(); S.playing = false; playSecEnd = null; $('#btn-play').innerHTML = '&#9654;'; }
function seek(t) { S.t = clamp(t, timeLo(), S.b); if (S.playing) audio.currentTime = S.t; else BSQ.scrubT = performance.now(); }
function isTyping(el) { el = el || document.activeElement; if (!el) return false; const tg = el.tagName;
  return tg === 'TEXTAREA' || tg === 'SELECT' || el.isContentEditable || (tg === 'INPUT' && /^(text|number|search|email|url|password|tel|date|time)$/i.test(el.type || 'text')); }
document.addEventListener('click', e => { const b = e.detail > 0 && e.target.closest && e.target.closest('button, summary'); if (b && document.activeElement === b) b.blur(); });
document.addEventListener('change', e => { const t = e.target; if (document.activeElement === t && (t.tagName === 'SELECT' || (t.tagName === 'INPUT' && /^(checkbox|radio)$/.test(t.type)))) setTimeout(() => t.blur(), 0); });
document.addEventListener('pointerup', e => { const r = e.target; if (r && r.tagName === 'INPUT' && (r.type === 'range' || r.type === 'checkbox') && document.activeElement === r) setTimeout(() => r.blur(), 0); });
$('#btn-play').onclick = () => S.playing ? pause() : play();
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
  if (k === 'a') {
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
function markSel(which) {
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
  if (e.code === 'Space' && !words && !(e.ctrlKey || e.metaKey)) { e.preventDefault(); if (tag === 'BUTTON' || slider) e.target.blur(); S.playing ? pause() : play(); return; }
  if (!typing && !e.ctrlKey && !e.metaKey && !e.altKey && S.an && !S.tap && !document.querySelector('.overlay:not(.hidden)')) {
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
  ctx.fillStyle = '#f1f0f8'; ctx.fillRect(x - 1, 0, 2, h);
  ctx.beginPath(); ctx.moveTo(x - 7, 0); ctx.lineTo(x + 7, 0); ctx.lineTo(x + 7, 4); ctx.lineTo(x, 11); ctx.lineTo(x - 7, 4); ctx.closePath(); ctx.fill();
}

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
  S.macros.forEach((m, i) => {
    const x0 = X(m.start), x1 = X(m.end), sel = i === S.msel && S.phase === 'structure';
    wctx.fillStyle = m.color; wctx.globalAlpha = sel ? .34 : .18; wctx.fillRect(x0, 0, x1 - x0, h);
    wctx.globalAlpha = .8; wctx.fillRect(x0, 0, x1 - x0, 2); wctx.globalAlpha = 1;
  });
  const cols = ovColumns(w), mid = h / 2 + 1, amp = h / 2 - 4;
  for (let c = 0; c < cols.length; c++) {
    const x = c * 2, t = A + x / w * D;
    wctx.fillStyle = t >= S.a && t <= S.b ? 'rgba(186,184,214,.75)' : 'rgba(120,120,135,.4)';
    const hh = Math.max(1, cols[c] * amp); wctx.fillRect(x, mid - hh, 1.5, hh * 2);
  }
  wctx.fillStyle = 'rgba(8,8,10,.62)';
  wctx.fillRect(0, 0, X(S.a), h); wctx.fillRect(X(S.b), 0, w - X(S.b), h);
  if (!S.viewFull) { const a = X(S.view.t0), b = Math.max(a + 6, X(S.view.t1)); wctx.fillStyle = 'rgba(241,240,248,.13)'; wctx.beginPath(); wctx.roundRect(a, 1, b - a, h - 2, 5); wctx.fill(); wctx.strokeStyle = 'rgba(241,240,248,.65)'; wctx.lineWidth = 1.5; wctx.stroke(); wctx.lineWidth = 1; }
  for (const t of [S.a, S.b]) {
    const x = X(t), selm = S.selMarker && (S.selMarker === 'a' ? S.a : S.b) === t;
    wctx.fillStyle = selm ? '#ffffff' : ACC; wctx.beginPath(); wctx.roundRect(clamp(x - 3, 0, w - 6), 0, 6, h, 3); wctx.fill();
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
  else if (!S.viewFull && t >= S.view.t0 && t <= S.view.t1) mode = 'view';
  S.selMarker = mode === 'seek' ? null : mode;
  drag = { mode, x0: x, moved: false, v0: S.view.t0 };
  wave.setPointerCapture(e.pointerId);
});
wave.addEventListener('pointermove', e => {
  if (!S.an) return;
  const r = wave.getBoundingClientRect(), x = e.clientX - r.left, [A, Bn] = ovRange(), D = Bn - A;
  const t = clamp(A + x / r.width * D, A, Bn), X = tt => (tt - A) / D * r.width;
  if (!drag) { wave.style.cursor = (Math.abs(x - X(S.a)) < 10 || Math.abs(x - X(S.b)) < 10) ? 'ew-resize' : 'pointer'; return; }
  if (Math.abs(x - drag.x0) > 3 && !drag.moved) { drag.moved = true; if (drag.mode === 'a' || drag.mode === 'b') pause(); }
  if (!drag.moved) return;
  if (drag.mode === 'a') S.a = clamp(snapBeat(t, e.shiftKey), A, S.b - MIN_RANGE);
  else if (drag.mode === 'b') S.b = clamp(snapBeat(t, e.shiftKey), S.a + MIN_RANGE, Bn);
  else if (drag.mode === 'view') { setView(drag.v0 + (x - drag.x0) / r.width * D, S.view.t1 - S.view.t0); return; }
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
  t = Math.round(t * FPS) / FPS;
  if (which === 'a') S.a = clamp(t, S.an.a0, S.b - MIN_RANGE); else S.b = clamp(t, S.a + MIN_RANGE, S.an.b0);
  pause(); rebuild(false);
}
function nudgeMarker(which, frames) { setMarker(which, (which === 'a' ? S.a : S.b) + frames / FPS); }
function updateTrimbox() {
  const box = $('#trimbox'); box.classList.toggle('hidden', !S.an); document.body.classList.toggle('nosong', !S.an);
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
document.addEventListener('keydown', e => {
  if (document.body.classList.contains('alt')) return;
  if (!S.selMarker || isTyping(e.target)) return;
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); e.stopImmediatePropagation(); nudgeMarker(S.selMarker, (e.key === 'ArrowRight' ? 1 : -1) * (e.shiftKey ? 10 : 1)); }
  else if (e.key === 'Escape') S.selMarker = null;
}, true);
document.addEventListener('pointerdown', e => { if (!e.target.closest('#songbar') && !e.target.closest('#trimbox')) S.selMarker = null; });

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
function dHit(x, y) {
  if (S.an && y >= BAND && y < lanes(det.clientHeight).text[1] + 2) { const j = govNear(x, y); if (j == null) return null; const o = S.govs[j], { X } = dGeom(), a = X(S.a + o.f0 / FPS), b = X(S.a + o.f1 / FPS), g = Math.min(7, (b - a) / 4); return { type: 'gov', o, part: x < a + g ? 'in' : x > b - g ? 'out' : 'move', f0: o.f0, f1: o.f1 }; }
  if (S.an && S.phase === 'pulse' && y >= BAND) {
    const { X } = dGeom(); let best = null, bd = 9;
    for (const m of S.macros) {
      for (const pt of pulsePoints(m)) { const d = Math.abs(X(pt.t) - x); if (d < bd) { bd = d; best = { type: 'thump', mid: m.id, pid: pt.pid, t: pt.t }; } }
      for (const g of pulseGhosts(m)) { const d = Math.abs(X(g.t) - x); if (d < bd) { bd = d; best = { type: 'tghost', mid: m.id, pid: g.pid, t: g.t }; } }
    }
    return best;
  }
  if (!S.an || (S.phase !== 'structure' && S.phase !== 'clips')) return null;
  const { X } = dGeom();
  if (S.phase === 'clips') {
    let best = null, bd = 6; if (y < BAND) return null;
    S.macros.forEach(m => { for (const c of cutsOf(m)) { if (c.gid === 'start') continue; const d = Math.abs(X(c.t) - x); if (d < bd) { bd = d; best = { type: 'cut', mid: m.id, gid: c.gid, t: c.t }; } } });
    return best;
  }
  if (y < BAND) {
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
    if (h && h.type === 'gov') govDrag(h, dGeom().T(dDrag.x0), T(x), e.shiftKey);
    else if (h && h.type === 'thump') {
      const m = S.macros[macroIdx(h.mid)], E = m.pedits, t = thumpTime(m, T(x), e.shiftKey);
      if (isAdded(E, h.pid)) { const a = E.added.find(a => a.id === h.pid); if (a) a.t = t; } else E.moved[h.pid] = t;
      h.t = t; recalc(); S.t = clamp(t, S.a, S.b); renderPulsePanel();
    } else if (h && h.type === 'tghost') {  }
    else if (h && h.type === 'cut') {
      const m = S.macros[macroIdx(h.mid)], cuts = cutsOf(m), k = cuts.findIndex(c => c.gid === h.gid);
      const lo = (cuts[k - 1] ? cuts[k - 1].t : m.start) + 2 / FPS, hi = (cuts[k + 1] ? cuts[k + 1].t : m.end) - 2 / FPS;
      if (RIP.on !== e.altKey && k > 0) {
        const want = Math.round((T(x) - cuts[k].t) * FPS) / FPS, r = rippleCut(macroIdx(h.mid), h.gid, want); if (r) { h.gid = r.gid; dDrag.rip = (dDrag.rip || 0) + r.d; }
        if (!r && Math.abs(want) >= 1 / FPS) {
          moveCut(m, h.gid, clamp(snapGrid(T(x), e.shiftKey), lo, hi));
          if (!dDrag.ripSaid && want > 0) { dDrag.ripSaid = true; toast('Ripple has no room to push the later cuts (the edit already reaches the end of your range), so this cut moves on its own.', 'ok'); } }
      } else
      moveCut(m, h.gid, clamp(snapGrid(T(x), e.shiftKey), lo, hi));
    } else if (h && h.type === 'edge') {
      const A = S.macros[h.i - 1], B = S.macros[h.i];
      const t = clamp(snapBeat(T(x), e.shiftKey), A.start + 1, B.end - 1);
      A.end = t; B.start = t; rebuild(true);
    } else if (h && h.type === 'ghost') {  }
    else seek(T(x));
    return;
  }
  dHover = dHit(x, y);
  det.style.cursor = !S.an ? 'default' : dHover ? (dHover.type === 'gov' && dHover.part === 'move' ? 'grab' : dHover.type === 'ghost' || dHover.type === 'tghost' ? 'pointer' : 'ew-resize') : (y < BAND || S.phase !== 'structure' ? 'pointer' : 'crosshair');
});
det.addEventListener('pointerleave', () => { if (!dDrag) dHover = null; });
det.addEventListener('pointerdown', e => {
  if (!S.an) return;
  det.setPointerCapture(e.pointerId);
  const r = det.getBoundingClientRect();
  dDrag = { x0: e.clientX - r.left, y0: e.clientY - r.top, moved: false, hit: dHit(e.clientX - r.left, e.clientY - r.top) };
  if (scLocked() && S.phase === 'structure') { dDrag.lk = !!dDrag.hit; dDrag.hit = null; }
  if (dDrag.hit && dDrag.hit.type === 'edge') pause();
});
let lastClick = { t: 0, x: -99 };
det.addEventListener('pointerup', e => {
  if (!dDrag) return;
  const d = dDrag; dDrag = null; RIP.t = null;
  if (d && d.rip) toast(`<b>Ripple:</b> the later cuts moved ${d.rip > 0 ? 'right' : 'left'} by ${Math.abs(d.rip).toFixed(2)} s; the edit is ${d.rip > 0 ? 'longer' : 'shorter'} by that much. Ctrl+Z undoes it.`, 'ok');
  if (d.moved) { if (d.hit && d.hit.type === 'gov') { if (S.phase === 'overlays') renderOverlaysPanel(); histCheck(); } else if (d.hit && d.hit.type === 'thump') afterThumpEdit(d.hit.t); else renderStructure(); return; }
  const r = det.getBoundingClientRect(), x = e.clientX - r.left, t = dGeom().T(x);
  const now = performance.now(), dbl = now - lastClick.t < 350 && Math.abs(x - lastClick.x) < 6;
  lastClick = { t: now, x };
  if (scLocked() && S.phase === 'structure') { if (d.lk || dbl) scBlock(); else { pause(); seek(clamp(t, S.a, S.b)); } return; }
  if (laneClick(x, d.y0, t, dbl)) return;
  if (S.phase === 'pulse') {
    const mi = macroAt(t), m = S.macros[mi];
    if (d.hit && d.hit.type === 'thump') {
      dHover = null; lastClick.t = 0; openThumpPop(d.hit, e.clientX, e.clientY); return;
    }
    if (d.hit && d.hit.type === 'tghost') {
      pushPulseUndo(); const E = S.macros[macroIdx(d.hit.mid)].pedits; E.removed = E.removed.filter(p => p !== d.hit.pid);
      dHover = null; lastClick.t = 0; afterThumpEdit(d.hit.t); return;
    }
    if (dbl && d.y0 >= BAND) {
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
function updateTimelineBar() {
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
  if (e.target !== detScrollIn) setView(S.a + ((e.clientX - r.left) / r.width) * R - span / 2, span);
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
stage.parentElement.addEventListener('drop', e => {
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

const LANES = { h: 0 };
function lanes(h) {
  if (LANES.h === h) return LANES;
  const text = clamp(h * .12, 20, 28), rest = h - BAND - 4 - text - 6;
  LANES.h = h; LANES.text = [BAND + 4, BAND + 4 + text]; const c0 = LANES.text[1] + 5; LANES.cuts = [c0, c0 + rest * .42]; LANES.speed = [LANES.cuts[1] + 3, c0 + rest * .60]; LANES.song = [LANES.speed[1] + 2, h - 3];
  const at = { parts: [20, BAND - 2], text: LANES.text, cuts: LANES.cuts, speed: LANES.speed, song: LANES.song };
  for (const k in at) { const e = document.querySelector('#ln-heads .ln-' + k); if (e) { e.style.top = at[k][0] + 'px'; e.style.height = at[k][1] - at[k][0] + 'px'; } }
  return LANES;
}
const TR_ICON = { left: 'transl', right: 'transr', up: 'up', down: 'down', slowmo: 'timer', slowin: 'timer', slowout: 'timer', spin: 'rotcw', zoomin: 'pluscirc', zoomout: 'minuscirc', glitch: 'zap' };
const cutBadge = (s, rec) => {
  if (!rec) return ''; if (cardOf(rec)) return 'cards'; if (coOn(rec)) return 'user'; if (rec.bgr && rec.bgr.on) return 'user';
  if (rec.layout && rec.layout !== 'single') return 'columns'; if (rec.fx && Object.values(rec.fx).some(f => f && (f === true || f.on))) return 'sparkles'; if (moOn(rec.mo)) return 'scale'; return '';
};
const partCol = (hex, a) => { const n = parseInt(String(hex).replace('#', ''), 16) || 0; return `rgba(${Math.round((n >> 16) * .75 + 40)},${Math.round(((n >> 8) & 255) * .75 + 40)},${Math.round((n & 255) * .75 + 50)},${a})`; };
function drawTimeline() {
  const [w, h] = sizeCanvas(det, dctx), x = dctx; x.clearRect(0, 0, w, h);
  if (!S.an) return;
  const L = lanes(h), { t0, t1 } = S.view, span = t1 - t0, X = t => (t - t0) / span * w, P = S.phase, structure = P === 'structure', F = 'Onest, "Segoe UI", sans-serif';
  const rr = (a, b, c, d, r) => { x.beginPath(); x.roundRect(a, b, c, d, r); };
  const beats = S.an.beats, gap = beats.length > 1 ? (beats[beats.length - 1][0] - beats[0][0]) / (beats.length - 1) / span * w : 99;
  beats.forEach((b, i) => { const bx = Math.round(X(b[0])); if (bx < 0 || bx > w) return; const strong = b[2] || i % 4 === 0; if (!strong && gap < 7) return; if (strong && gap < 2) return;
    x.fillStyle = strong ? 'rgba(200,205,255,.12)' : 'rgba(200,205,255,.05)'; x.fillRect(bx, 18, 1, h - 18); });
  const step = niceStep(span, w); x.font = '500 11.5px ' + F; x.textAlign = 'left'; x.fillStyle = TCOL.dim;
  for (let t = Math.ceil(t0 / step) * step; t <= t1; t += step) { const a = X(t); x.fillRect(a, 12, 1, 6); x.fillText(step < 1 ? fmt2(t) : fmt(t), a + 5, 13); }
  S.macros.forEach((m, i) => { const a = Math.max(-8, X(m.start)), b = Math.min(w + 8, X(m.end)); if (b <= 0 || a >= w) return; const on = structure && i === S.msel;
    rr(a + 1, 20, Math.max(2, b - a - 2), BAND - 23, 6); x.fillStyle = partCol(m.color, on ? .78 : .42); x.fill(); if (on) { x.strokeStyle = '#f1f0f8'; x.lineWidth = 2; x.stroke(); x.lineWidth = 1; }
    if (b - a > 40) { x.save(); x.beginPath(); x.rect(a, 18, b - a - 6, BAND); x.clip(); x.fillStyle = '#eceaf6'; x.font = `${on ? 600 : 500} 12.5px ` + F; x.fillText(macroName(i) + (structure ? '  \u00b7  ' + T(RATE_NAME[m.rate]) : ''), Math.max(a, 0) + 10, 34); x.restore(); } });
  drawGovStrip(X, w, L.text[0], L.text[1]);
  if (!S.govs.length && w > 300) { x.fillStyle = 'rgba(170,168,191,.45)'; x.font = '500 12px ' + F; x.fillText(T('Double-click here to add a text'), 10, (L.text[0] + L.text[1]) / 2 + 4); }
  const [c0, c1] = L.cuts, ch = c1 - c0;
  for (let si = 0; si < S.sections.length; si++) {
    const s = S.sections[si], a = X(s.start), b = X(s.end), bw = b - a; if (b < 0 || a > w) continue;
    const rc = S.cut[s.key], e = rc && S.binById[rc.b], g = bw > 5 ? 1.5 : .5, iw = Math.max(1, bw - g * 2), r = Math.min(7, iw / 3), sel = !structure && s.key === S.selCut, many = MANY.size && MANY.has(s.key);
    x.save(); rr(a + g, c0, iw, ch, r); x.clip(); x.fillStyle = TCOL.cut; x.fillRect(a, c0, bw, ch);
    if (e && e.img && e.img.complete && e.img.naturalWidth && bw >= 5) {
      const nw = e.img.naturalWidth, nh = e.img.naturalHeight, ih = ch - 4, tw = Math.max(18, nw / nh * ih); x.globalAlpha = structure ? .55 : 1;
      if (iw <= tw) { const k = Math.max(iw / nw, ih / nh); x.drawImage(e.img, (nw - iw / k) / 2, (nh - ih / k) / 2, iw / k, ih / k, a + g, c0, iw, ih); } else for (let q = Math.max(a + g, a + g + Math.floor(-(a + g) / tw) * tw); q < Math.min(w, b); q += tw) x.drawImage(e.img, q, c0, tw, ih);
      x.globalAlpha = 1;
    } else if (iw > 26 && !structure) { x.globalAlpha = .5; kiDraw(x, e ? 'timer' : 'plus', a + bw / 2 - 8, c0 + ch / 2 - 8, 16, '#aaa8bf'); x.globalAlpha = 1; }
    if (e) { x.fillStyle = e.color; x.fillRect(a, c1 - 4, bw, 4); }
    if (iw > 17) { const n = String(si + 1); x.font = '600 11.5px ' + F; const nw = x.measureText(n).width + 9; x.fillStyle = sel ? '#f1f0f8' : 'rgba(16,16,25,.82)'; rr(a + g - 6, c0 - 6, nw + 6, 23, 6); x.fill(); x.fillStyle = sel ? '#0f2a24' : '#e9e7f2'; x.fillText(n, a + g + 4, c0 + 12.5); }
    const bd = iw > 44 && cutBadge(s, rc); if (bd) { x.fillStyle = 'rgba(12,12,20,.74)'; rr(b - g - 24, c1 - 27, 20, 19, 6); x.fill(); kiDraw(x, bd, b - g - 21, c1 - 24.5, 14, '#fff'); }
    x.restore(); if (sel || many) { rr(a + g, c0, iw, ch, r); x.strokeStyle = sel ? '#f1f0f8' : ACC; x.lineWidth = sel ? 3 : 2; x.stroke(); x.lineWidth = 1; }
  }
  if (!structure) S.sections.forEach((s, i) => { if (i === S.sections.length - 1) return; const cam = CAM_TYPES[s.ttype], has = s.tout || cam || (s.tflash && s.ttype) || s.ttype === 'glitch' || (s.ttype && s.ttype !== 'cut' && s.ttype !== 'none'); if (!has) return;
    const cx = X(s.end); if (cx < -14 || cx > w + 14) return; const tw = Math.max(0, (s.tout || (cam ? 2 * S.tlen : 0)) / FPS / span * w), prev = X(s.start), next = X(S.sections[i + 1].end);
    if (P === 'trans' && tw > 2) { x.fillStyle = 'rgba(201,193,245,.32)'; x.fillRect(cx - tw / 2, c0, tw, ch); }
    if (Math.min(cx - prev, next - cx) < 14) { x.fillStyle = '#f1f0f8'; x.fillRect(cx - 1.5, c0 + 4, 3, ch - 10); return; }
    const cy = c0 + ch / 2 - 2; x.fillStyle = '#f1f0f8'; x.beginPath(); x.arc(cx, cy, 11, 0, 7); x.fill(); kiDraw(x, TR_ICON[trParse(s.ttype).base] || TR_ICON[s.ttype] || 'blend', cx - 7.5, cy - 7.5, 15, '#5b4bb0'); });
  const [v0, v1] = L.speed, vm = (v0 + v1) / 2, vk = (v1 - v0) / 2 / 2.4, Y = v => vm - clamp(Math.log2(clamp(v, .1, 10)), -2.4, 2.4) * vk;
  x.strokeStyle = 'rgba(200,205,255,.10)'; x.beginPath(); x.moveTo(0, vm); x.lineTo(w, vm); x.stroke(); x.strokeStyle = TCOL.speed; x.lineWidth = 2; x.lineJoin = 'round'; x.beginPath(); let pen = false;
  for (const s of S.sections) { const a = X(s.start), b = X(s.end); if (b < -40 || a > w + 40) { pen = false; continue; } const go = (px, v) => { pen ? x.lineTo(px, Y(v)) : x.moveTo(px, Y(v)); pen = true; };
    if (s.curve && s.ctab && s.ctab.r && s.ctab.r.length) { const R = s.ctab.r, k0 = s.f0 - s.clipF0, n = s.f1 - s.f0, st = Math.max(1, n / Math.max(4, (b - a) / 3)); for (let k = 0; k <= n; k += st) go(a + k / n * (b - a), R[clamp(Math.floor(k0 + k), 0, R.length - 1)]); }
    else { const v = s.speed || 1, q = Math.min(6, (b - a) / 4); go(a + q, v); go(b - q, v); } }
  x.stroke(); x.lineWidth = 1;
  const [s0, s1] = L.song, mid = (s0 + s1) / 2, amp = (s1 - s0) / 2, pk = S.song.peaks, R = S.song.peakRate, bs = 4; let bi = 0; const hot = .11;
  for (let px = 0; px < w; px += bs) { const a = t0 + px / w * span, z = t0 + (px + bs) / w * span; let m = 0; for (let i = Math.floor(a * R), i1 = Math.max(i + 1, Math.floor(z * R)); i < i1 && i < pk.length; i++) if (pk[i] > m) m = pk[i];
    while (bi < beats.length && beats[bi][0] + hot < a) bi++; const b = beats[bi], on = b && z >= b[0] - .01 && a <= b[0] + Math.max(hot * (b[2] ? 1 : .5), span / w * bs) && (gap > 9 || b[2]);
    x.fillStyle = on ? (b[2] ? ACC : `rgba(${ACC_RGB},.5)`) : TCOL.bar; const hh = Math.max(1, m / 99 * amp); x.fillRect(px, mid - hh, bs - 1.6, hh * 2); }
  if (structure) timelineCuts(x, X, w, c0, h, F); else if (P === 'pulse') timelinePulses(x, X, w, s0, s1, F);
  for (let i = 1; i < S.macros.length; i++) { const a = Math.round(X(S.macros[i].start)); if (a < -4 || a > w + 4) continue; const hov = dHover && dHover.type === 'edge' && dHover.i === i; if (structure) { x.fillStyle = hov ? ACC : '#f1f0f8'; rr(a - 2.5, 21, 5, BAND - 25, 2.5); x.fill(); } }
  if (S.tapcut) for (const t of S.tapcut.taps) { const a = X(t); if (a < -8 || a > w + 8) continue; x.fillStyle = '#e8c78f'; x.fillRect(a - 1.5, c0, 3, h - c0); }
  if (S.tap) for (const t of S.tap.taps) { const a = X(t); if (a < -8 || a > w + 8) continue; x.fillStyle = '#e6a9c4'; x.beginPath(); x.arc(a, s0 + 8, 7, 0, 7); x.fill(); x.globalAlpha = .5; x.fillRect(a - 1, s0 + 14, 2, s1 - s0 - 14); x.globalAlpha = 1; }
  drawMarkers(x, X, h, w); drawPlayhead(x, X(S.t), h);
  if (RIP.t != null && dDrag) { const a = Math.max(0, X(RIP.t)); x.fillStyle = `rgba(${ACC_RGB},.16)`; x.fillRect(a, 18, w - a, h); x.fillStyle = ACC; x.fillRect(a - 1, 18, 2, h); }
}
function timelineCuts(x, X, w, top, h, F) {
  const say = (t, px, col) => { x.font = '600 12px ' + F; const tw = x.measureText(t).width + 16, a = clamp(px + 10, 2, w - tw - 2); x.fillStyle = '#f1f0f8'; x.beginPath(); x.roundRect(a, top + 6, tw, 22, 7); x.fill(); x.fillStyle = col || '#231c48'; x.fillText(t, a + 8, top + 21); };
  let tip = null;
  for (const m of S.macros) {
    for (const c of ghostsOf(m)) { const a = Math.round(X(c.t)) + .5; if (a < -5 || a > w + 5) continue; const hov = dHover && dHover.type === 'ghost' && dHover.gid === c.gid && dHover.mid === m.id;
      x.strokeStyle = hov ? ACC : 'rgba(233,231,242,.3)'; x.setLineDash([3, 4]); x.beginPath(); x.moveTo(a, top); x.lineTo(a, h); x.stroke(); x.setLineDash([]); if (hov) tip = [T('Click to bring it back'), a]; }
    for (const c of cutsOf(m)) { const a = Math.round(X(c.t)); if (a < -5 || a > w + 5 || c.gid === 'start') continue;
      const hov = (dHover && dHover.type === 'cut' && dHover.gid === c.gid && dHover.mid === m.id) || (dDrag && dDrag.moved && dDrag.hit && dDrag.hit.gid === c.gid && dDrag.hit.mid === m.id), hl = S.hoverCut != null && Math.abs(S.hoverCut - c.t) < 1e-4;
      x.fillStyle = hov || hl ? ACC : 'rgba(241,240,248,.75)'; x.fillRect(a - (hov || hl ? 1 : .5), top, hov || hl ? 2 : 1, h - top); x.beginPath(); x.roundRect(a - 3.5, top - 3, 7, 13, 3); x.fill(); if (hov) tip = [dDrag && dDrag.moved ? fmt2(c.t) : T('drag to move · click to remove'), a]; }
  }
  if (tip) say(...tip);
}
function timelinePulses(x, X, w, top, bot, F) {
  const dia = (a, y, r) => { x.beginPath(); x.moveTo(a, y - r); x.lineTo(a + r, y); x.lineTo(a, y + r); x.lineTo(a - r, y); x.closePath(); }, y = top + 9, dim = S.pulse.on ? 1 : .45; let tip = null;
  for (const m of S.macros) {
    for (const g of pulseGhosts(m)) { const a = X(g.t); if (a < -8 || a > w + 8 || g.t < S.a || g.t > S.b) continue; const hov = dHover && dHover.type === 'tghost' && dHover.pid === g.pid && dHover.mid === m.id; x.strokeStyle = hov ? ACC : 'rgba(233,231,242,.4)'; x.lineWidth = 1.5; dia(a, y, 6); x.stroke(); x.lineWidth = 1; if (hov) tip = [T('Click to bring it back'), a]; }
    for (const pt of pulsePoints(m)) { const a = X(pt.t); if (a < -8 || a > w + 8 || pt.t < S.a || pt.t > S.b) continue;
      const hov = (dHover && dHover.type === 'thump' && dHover.pid === pt.pid && dHover.mid === m.id) || (dDrag && dDrag.moved && dDrag.hit && dDrag.hit.pid === pt.pid && dDrag.hit.mid === m.id), big = pt.h && S.pulse.heavy, r = big ? 9 : 7, sel = thumpSel && thumpSel.pid === pt.pid && thumpSel.mid === m.id;
      x.globalAlpha = dim * .6; x.fillStyle = 'rgba(16,16,25,.9)'; x.fillRect(a - 2, y, 4, bot - y); x.fillStyle = hov || sel || (big && pt.kind === 'zoom') ? '#f1f0f8' : THUMP_COL[pt.kind] || ACC; x.fillRect(a - .75, y, 1.5, bot - y); x.globalAlpha = dim * (0.45 + 0.55 * (pt.str / 100)); dia(a, y, r); x.fill(); x.strokeStyle = '#191926'; x.lineWidth = 2; x.stroke(); x.lineWidth = 1; if (pt.moved || pt.added) { dia(a, y, r - 3.5); x.fillStyle = '#191926'; x.fill(); } x.globalAlpha = 1;
      if (hov) tip = [dDrag && dDrag.moved ? fmt2(pt.t) : T('drag to move · click for options'), a]; }
  }
  if (tip) { x.font = '600 12px ' + F; const tw = x.measureText(tip[0]).width + 16, a = clamp(tip[1] + 12, 2, w - tw - 2); x.fillStyle = '#f1f0f8'; x.beginPath(); x.roundRect(a, top - 2, tw, 22, 7); x.fill(); x.fillStyle = '#231c48'; x.fillText(tip[0], a + 8, top + 13); }
}
function laneClick(x, y, t, dbl) {
  const L = lanes(det.clientHeight), P = S.phase, inside = r => y >= r[0] && y <= r[1];
  if (scLocked() && P === 'structure') return false;
  if (y < 19) { seek(clamp(t, S.a, S.b)); return true; }
  if (y < BAND) { if (P !== 'structure') setPhase('structure'); selectMacro(macroAt(t), false); return true; }
  if (inside([L.text[0] - 2, L.text[1] + 2])) { const hit = govStripHit(x, y); if (hit != null) { S.govSel = hit; if (P !== 'overlays') setPhase('overlays'); else renderOverlaysPanel(); return true; }
    if (dbl && S.sections.length) { textAt(t); return true; } seek(clamp(t, S.a, S.b)); return true; }
  if (!S.sections.length) return false;
  const cut = !dHit(x, y);
  if (inside(L.cuts)) {
    if (P !== 'structure') for (let i = 0; i < S.sections.length - 1; i++) { const s = S.sections[i], cx = dGeom().X(s.end); if (Math.abs(cx - x) < 11 && Math.abs(y - (L.cuts[0] + L.cuts[1]) / 2 + 2) < 11 && s.ttype && s.ttype !== 'cut' && s.ttype !== 'none') { S.selCut = s.key; S.msel = macroIdx(s.mid); if (P !== 'trans') setPhase('trans'); else renderActive(); seek(s.end - .02); return true; } }
    if (P === 'structure' && cut) { setPhase('clips'); selectCutAt(t); return true; }
    if (P === 'overlays' || P === 'polish' || P === 'render' || (P === 'pulse' && cut)) { setPhase('clips'); selectCutAt(t); return true; }
    return false;
  }
  if (inside(L.speed) && P !== 'structure' && P !== 'velocity') { setPhase('velocity'); selectCutAt(t); return true; }
  if (inside(L.song) && (P === 'overlays' || P === 'polish' || P === 'render')) { seek(clamp(t, S.a, S.b)); return true; }
  return false;
}

const govNear = (x, y) => { for (const d of [0, 4, -4]) { const j = govStripHit(x + d, y); if (j != null) return j; } return null; };
function govDrag(h, from, to, noSnap) {
  const o = h.o, N = goTotal(), len = h.f1 - h.f0, fr = t => Math.round((snapGrid(t, noSnap) - S.a) * FPS), at = f => S.a + f / FPS, dt = to - from; S.govSel = S.govs.indexOf(o);
  if (h.part === 'in') o.f0 = clamp(fr(at(h.f0) + dt), 0, o.f1 - 2); else if (h.part === 'out') o.f1 = clamp(fr(at(h.f1) + dt), o.f0 + 2, N);
  else { o.f0 = clamp(fr(at(h.f0) + dt), 0, Math.max(0, N - len)); o.f1 = Math.min(N, o.f0 + len); }
  if (S.phase === 'overlays') paintGoCard();
}
let lastPlayIdx = -1;
const PHC = { ct: -1, at: 0 };
let frameErr = '';
function frame() {
  if (restNow(PHC, S.playing, ['clips', 'structure', 'polish', 'render'].includes(S.phase) ? 250 : 33)) { try { if (S.phase === 'clips' && !document.body.classList.contains('alt')) loopInspector(); } catch (e) {} } else try { frameDo(); } catch (e) { const m = String(e && e.message || e); if (m !== frameErr) { frameErr = m; console.error('preview:', e); } }
  devWatch(performance.now()); requestAnimationFrame(frame);
}
function frameDo() {
  if (document.body.classList.contains('alt')) { vxTick(true); return; }
  vxTick(false);
  if (S.playing) {
    { const ct = audio.currentTime, now = performance.now();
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
    if (S.tap) {
      if (S.playing) S.tap.started = true;
      else if (S.tap.started) stopTap();
      else if (performance.now() - S.tap.asked > 3000) { S.tap = null; renderTapUI(); }
    }
  }
  if (OW) bsqSize(false);
  drawStage(S.t); drawOvBoxes(); drawCensorBox(); drawGovBoxes(); drawStageLabel(S.t); drawWave(); drawTimeline(); drawPicker(); loopInspector(); updateTimelineBar(); updateTrimbox();
  if ((S.phase === 'clips' || S.phase === 'velocity') && (S.playing || cgDrag)) paintGraph(); if (S.phase === 'velocity') velGraph();
  const lo = timeLo(); $('#tc').innerHTML = (S.t < S.a ? '<span style="color:var(--accent)">INTRO </span>' : '') + `<b>${fmt(S.t - lo)}</b> / ${fmt(S.b - lo)}`;
}
requestAnimationFrame(frame);
setPhase('structure');
renderStructure();

