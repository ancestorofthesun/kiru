/* =====================================================================================
   BACKGROUND BUILDER: a base (colour / gradient) + up to 10 layers of shapes and patterns, each with its own colours, size,
   layout and motion. Every move repeats a whole number of times over the loop, so the clip loops seamlessly.
   The preview and the baked clip are the same drawing (bgbDraw).
   ===================================================================================== */
var BGB_KINDS = [
  ['circle', 'Circles'], ['ring', 'Rings'], ['square', 'Squares'], ['diamond', 'Diamonds'], ['triangle', 'Triangles'], ['star', 'Stars'], ['heart', 'Hearts'],
  ['cross', 'Crosses'], ['plus', 'Plus signs'], ['chevron', 'Arrows'], ['sparkle', 'Sparkles'],
  ['band', 'Tilted band'], ['wedge', 'Wedge'], ['stripes', 'Stripes'], ['halftone', 'Halftone'], ['rays', 'Sunburst'], ['speed', 'Speed lines'],
  ['streaks', 'Light streaks'], ['grid', 'Retro grid'], ['orbs', 'Glow orbs'], ['flare', 'Lens flares']];
var BGB_SHAPES = ['circle', 'ring', 'square', 'diamond', 'triangle', 'star', 'heart', 'cross', 'plus', 'chevron', 'sparkle'];
var BGB_MOTIONS = [['still', 'Still'], ['drift', 'Drift'], ['spin', 'Spin'], ['pulse', 'Pulse'], ['orbit', 'Orbit'], ['twinkle', 'Twinkle'], ['zoom', 'Fly out'], ['wobble', 'Wobble']];
function bgbLayer(kind) {
  const sh = BGB_SHAPES.includes(kind), R = Math.random;
  if (kind === 'flare') return Object.assign(bgbLayer('orbs'), { kind, c1: '#ffcf6b', c2: '#ff7a3d', op: 90, size: 4, count: 3, glow: 0, motion: 'twinkle', amt: 50 });
  return { kind, layout: sh ? 'scatter' : 'full', c1: sh ? '#ffffff' : '#ff2d55', c2: '#ffd23f', op: sh ? 70 : 85, size: kind === 'band' ? 30 : kind === 'halftone' ? 4 : kind === 'stripes' ? 6 : sh ? 6 : 50,
    count: sh ? 24 : kind === 'rays' ? 16 : kind === 'streaks' ? 24 : kind === 'speed' ? 90 : 12, outline: kind === 'ring', lw: 4, glow: kind === 'orbs' ? 40 : kind === 'streaks' ? 14 : 0,
    rot: kind === 'band' ? -18 : kind === 'wedge' ? 25 : kind === 'stripes' ? 45 : 0, motion: sh ? 'drift' : kind === 'rays' ? 'spin' : kind === 'streaks' || kind === 'stripes' || kind === 'grid' ? 'drift' : 'still',
    dir: kind === 'streaks' ? 180 : 270, speed: 1, beat: false, amt: 50, seed: Math.floor(R() * 9999), hide: false };
}
function bgbDefault() {
  return { base: { type: 'linear', c1: '#16020a', c2: '#5a0a1a', c3: '', ang: 135 }, len: 8, beat: false, grain: 18, vig: 35,
    layers: [Object.assign(bgbLayer('band'), { c1: '#d0122e', c2: '#000000', op: 95, size: 34, rot: -16, motion: 'pulse', amt: 20 }),
             Object.assign(bgbLayer('halftone'), { c1: '#ff4a5e', op: 45, size: 3, rot: 200 }),
             Object.assign(bgbLayer('cross'), { c1: '#ffffff', op: 35, size: 5, count: 10, outline: true, lw: 2, motion: 'drift', dir: 280 })] };
}
const bgbRnd = seed => { let s = (seed * 9301 + 49297) % 233280 || 1; return () => { s = (s * 9301 + 49297) % 233280; return s / 233280; }; };
function bgbShape(x, kind, r) {                 // a shape centred on 0,0 with "radius" r -> path (the caller fills / strokes)
  x.beginPath();
  if (kind === 'circle' || kind === 'ring') x.arc(0, 0, r, 0, Math.PI * 2);
  else if (kind === 'square') x.rect(-r, -r, 2 * r, 2 * r);
  else if (kind === 'diamond') { x.moveTo(0, -r); x.lineTo(r * 0.75, 0); x.lineTo(0, r); x.lineTo(-r * 0.75, 0); x.closePath(); }
  else if (kind === 'triangle') { for (let i = 0; i < 3; i++) { const a = -Math.PI / 2 + i * 2 * Math.PI / 3; i ? x.lineTo(r * Math.cos(a), r * Math.sin(a)) : x.moveTo(r * Math.cos(a), r * Math.sin(a)); } x.closePath(); }
  else if (kind === 'star' || kind === 'sparkle') { const n = kind === 'star' ? 5 : 4, ri = kind === 'star' ? 0.45 : 0.22;
    for (let i = 0; i < 2 * n; i++) { const a = -Math.PI / 2 + i * Math.PI / n, rr = i % 2 ? r * ri : r; i ? x.lineTo(rr * Math.cos(a), rr * Math.sin(a)) : x.moveTo(rr * Math.cos(a), rr * Math.sin(a)); } x.closePath(); }
  else if (kind === 'heart') { x.moveTo(0, r * 0.9); x.bezierCurveTo(-r * 1.4, -r * 0.1, -r * 0.6, -r * 1.2, 0, -r * 0.45); x.bezierCurveTo(r * 0.6, -r * 1.2, r * 1.4, -r * 0.1, 0, r * 0.9); x.closePath(); }
  else if (kind === 'cross') { const w = r * 0.22; x.rect(-w, -r, 2 * w, 2 * r); x.rect(-r * 0.62, -r * 0.45, r * 1.24, 2 * w); }
  else if (kind === 'plus') { const w = r * 0.3; x.rect(-w, -r, 2 * w, 2 * r); x.rect(-r, -w, 2 * r, 2 * w); }
  else if (kind === 'chevron') { const w = r * 0.42; x.moveTo(-r * 0.6, -r); x.lineTo(-r * 0.6 + w, -r); x.lineTo(r * 0.6, 0); x.lineTo(-r * 0.6 + w, r); x.lineTo(-r * 0.6, r); x.lineTo(r * 0.6 - w, 0); x.closePath(); }
}
/* the drawing: spec at loop phase q (0..1) on a W x H context; bpm (or 0) for layers that pulse on the beat */
function bgbDraw(x, sp, W, H, q, bpm) {
  const TAU = Math.PI * 2, U = Math.min(W, H) / 100, T = sp.len || 8, tt = q * T;
  const b = sp.base || {};
  x.save(); x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = 'source-over'; x.filter = 'none';
  if (b.type === 'none') x.clearRect(0, 0, W, H);                     // see-through: shapes only (an overlay)
  else if (b.type === 'solid') { x.fillStyle = b.c1; x.fillRect(0, 0, W, H); }
  else { let g;
    if (b.type === 'radial') g = x.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, Math.hypot(W, H) / 2);
    else { const a = (b.ang || 0) * Math.PI / 180, L = (Math.abs(Math.cos(a)) * W + Math.abs(Math.sin(a)) * H) / 2; g = x.createLinearGradient(W / 2 - Math.cos(a) * L, H / 2 - Math.sin(a) * L, W / 2 + Math.cos(a) * L, H / 2 + Math.sin(a) * L); }
    g.addColorStop(0, b.c1); if (b.c3) g.addColorStop(0.5, b.c3); g.addColorStop(1, b.c2); x.fillStyle = g; x.fillRect(0, 0, W, H); }
  const beatK = L => { if (!(L.beat || sp.beat) || !bpm) return 0.5 - 0.5 * Math.cos(TAU * q * L.speed); const ph = (tt * bpm / 60) % 1; return Math.exp(-6 * ph); };
  const drawL = (x, L) => {
    x.save(); x.globalAlpha = (L.op != null ? L.op : 100) / 100; const R = bgbRnd(L.seed || 1), sp_ = Math.max(1, Math.round(L.speed || 1)), am = (L.amt != null ? L.amt : 50) / 100;
    const paint = (fill2) => { if (L.outline) { x.lineWidth = Math.max(1, L.lw * U * 0.12); x.strokeStyle = fill2 || L.c1; x.stroke(); } else { x.fillStyle = fill2 || L.c1; x.fill(); } };
    const pulse = L.motion === 'pulse' ? 1 + am * 0.35 * beatK(L) : 1;
    if (BGB_SHAPES.includes(L.kind)) {
      const n = L.layout === 'single' ? 1 : Math.max(1, Math.round(L.count || 1)), rr = L.size * U;
      for (let i = 0; i < n; i++) {
        let px, py, rot = (L.rot || 0) * Math.PI / 180 + R() * (L.layout === 'single' ? 0 : TAU) * 0.15, sc = L.layout === 'single' ? 1 : 0.6 + 0.8 * R(), al = 1;
        const ph = R(), use2 = R() < 0.5;
        if (L.layout === 'single') { px = W / 2; py = H / 2; }
        else if (L.layout === 'grid') { const cols = Math.max(1, Math.round(Math.sqrt(n * W / H))), rows = Math.ceil(n / cols); px = (i % cols + 0.5) * W / cols; py = (Math.floor(i / cols) + 0.5) * H / rows; sc = 1; }
        else if (L.layout === 'ring') { const a = TAU * i / n; px = W / 2 + Math.cos(a) * H * 0.36; py = H / 2 + Math.sin(a) * H * 0.36; rot += a; sc = 1; }
        else { px = R() * W; py = R() * H; }
        const m = rr * 2.2;
        if (L.motion === 'drift') { const a = (L.dir || 0) * Math.PI / 180, ww = W + 2 * m, hh = H + 2 * m;
          px = ((px + m + Math.cos(a) * ww * sp_ * q) % ww + ww) % ww - m; py = ((py + m + Math.sin(a) * hh * sp_ * q) % hh + hh) % hh - m; rot += TAU * 0.25 * Math.sin(TAU * (q + ph)); }
        else if (L.motion === 'spin') rot += TAU * sp_ * q * (ph < 0.5 ? 1 : -1);
        else if (L.motion === 'orbit') { const a = TAU * sp_ * q, cx = W / 2, cy = H / 2, dx = px - cx, dy = py - cy; px = cx + dx * Math.cos(a) - dy * Math.sin(a); py = cy + dx * Math.sin(a) + dy * Math.cos(a); }
        else if (L.motion === 'twinkle') { al = 0.5 + 0.5 * Math.sin(TAU * (sp_ * q + ph)); sc *= 0.7 + 0.3 * al; }
        else if (L.motion === 'wobble') { rot += 0.35 * am * Math.sin(TAU * (sp_ * q + ph)); px += Math.sin(TAU * (sp_ * q + ph)) * rr * 0.6 * am; }
        else if (L.motion === 'zoom') { const z = (q * sp_ + ph) % 1, a = Math.atan2(py - H / 2, px - W / 2), d = Math.hypot(W, H) * 0.6 * z; px = W / 2 + Math.cos(a) * d; py = H / 2 + Math.sin(a) * d; sc *= 0.2 + 1.6 * z; al = Math.min(1, z * 4); }
        x.save(); x.globalAlpha *= al; x.translate(px, py); x.rotate(rot); x.scale(sc * pulse, sc * pulse); bgbShape(x, L.kind, rr); paint(L.c2 && use2 && L.c2 !== L.c1 ? L.c2 : null); x.restore();
      }
    } else if (L.kind === 'band' || L.kind === 'wedge') {
      const a = (L.rot || 0) * Math.PI / 180, D = Math.hypot(W, H), th = (L.kind === 'wedge' ? D : L.size * U * 2) * pulse;
      let off = 0; if (L.motion === 'drift') off = Math.sin(TAU * sp_ * q) * am * H * 0.08;
      x.translate(W / 2, H / 2); x.rotate(a); x.translate(0, off + (L.kind === 'wedge' ? D / 2 + (50 - L.size) * U * 0.8 : 0));
      x.fillStyle = L.c1; x.fillRect(-D, -th / 2, 2 * D, th);
      if (L.kind === 'band' && L.c2 && L.c2 !== L.c1) {                   // dots along the band (like a halftone print)
        x.save(); x.beginPath(); x.rect(-D, -th / 2, 2 * D, th); x.clip(); x.fillStyle = L.c2; x.globalAlpha *= 0.55; const sp2 = Math.max(4, U * 1.6), sh = (L.motion === 'drift' ? q * sp_ * sp2 * 8 : 0) % sp2;
        for (let yy = -th / 2; yy < th / 2 + sp2; yy += sp2) { const k = 1 - Math.abs(yy) / (th / 2 + 1); for (let xx = -D; xx < D; xx += sp2) { x.beginPath(); x.arc(xx + sh, yy, sp2 * 0.38 * Math.max(0, k), 0, TAU); x.fill(); } }
        x.restore(); }
    } else if (L.kind === 'stripes') {
      const a = (L.rot || 0) * Math.PI / 180, D = Math.hypot(W, H), sw = Math.max(2, L.size * U), per = sw * 2, off = L.motion === 'drift' ? (q * sp_ * per * Math.max(1, Math.round(D / per / 4))) % per : 0;
      x.translate(W / 2, H / 2); x.rotate(a); x.fillStyle = L.c1; for (let xx = -D - per + off; xx < D; xx += per) x.fillRect(xx, -D, sw * pulse, 2 * D);
    } else if (L.kind === 'halftone') {
      const a = (L.rot || 0) * Math.PI / 180, sp2 = Math.max(3, L.size * U), cx = W / 2, cy = H / 2, ca = Math.cos(a), sa = Math.sin(a), half = (Math.abs(ca) * W + Math.abs(sa) * H) / 2;
      x.fillStyle = L.c1; const sh = L.motion === 'drift' ? q * sp_ : 0;
      for (let yy = 0, r = 0; yy < H + sp2; yy += sp2 * 0.866, r++) for (let xx = (r % 2) * sp2 / 2; xx < W + sp2; xx += sp2) {
        let k = ((xx - cx) * ca + (yy - cy) * sa) / half * 0.5 + 0.5; if (L.motion === 'drift') k = (k + sh) % 1; k = Math.max(0, Math.min(1, k)) * pulse;
        if (k > 0.03) { x.beginPath(); x.arc(xx, yy, sp2 * 0.48 * k, 0, TAU); x.fill(); } }
    } else if (L.kind === 'rays') {
      const n = Math.max(3, Math.round(L.count)), D = Math.hypot(W, H), a0 = (L.rot || 0) * Math.PI / 180 + (L.motion === 'spin' ? TAU * sp_ * q / n * 2 : 0);
      x.translate(W / 2, H / 2); for (let i = 0; i < n; i++) { const a = a0 + i * TAU / n, w = Math.PI / n * pulse; x.beginPath(); x.moveTo(0, 0); x.arc(0, 0, D, a, a + w); x.closePath(); x.fillStyle = i % 2 && L.c2 ? L.c2 : L.c1; x.fill(); }
    } else if (L.kind === 'speed') {
      const n = Math.max(10, Math.round(L.count)), D = Math.hypot(W, H) * 0.6, k = Math.floor(q * T * 15 * sp_);       // re-drawn 15 times a second: manga speed lines
      const R2 = bgbRnd((L.seed || 1) + k * 7); x.translate(W / 2, H / 2); x.fillStyle = L.c1;
      for (let i = 0; i < n; i++) { const a = R2() * TAU, w = (0.004 + R2() * 0.014) * pulse, r0 = D * (0.35 + R2() * 0.35) * (1.1 - am * 0.4);
        x.beginPath(); x.moveTo(Math.cos(a) * r0, Math.sin(a) * r0); x.lineTo(Math.cos(a - w) * D * 1.4, Math.sin(a - w) * D * 1.4); x.lineTo(Math.cos(a + w) * D * 1.4, Math.sin(a + w) * D * 1.4); x.closePath(); x.fill(); }
    } else if (L.kind === 'streaks') {
      const n = Math.max(1, Math.round(L.count)), a = (L.dir || 0) * Math.PI / 180;
      x.translate(W / 2, H / 2); x.rotate(a); const D = Math.hypot(W, H);
      for (let i = 0; i < n; i++) { const y0 = (R() - 0.5) * D, len = D * (0.15 + R() * 0.35) * (0.6 + am), th = Math.max(1, U * (0.15 + R() * 0.5)), v = 1 + Math.floor(R() * 3), ph = R();
        const head = ((ph + q * sp_ * v) % 1) * (2 * D + len) - D, g = x.createLinearGradient(head - len, 0, head, 0), col = R() < 0.5 || !L.c2 ? L.c1 : L.c2;
        g.addColorStop(0, imRGBA(col, 0)); g.addColorStop(0.85, imRGBA(col, 1)); g.addColorStop(1, '#ffffff');
        x.fillStyle = g; x.fillRect(head - len, y0 - th / 2, len, th); }
    } else if (L.kind === 'grid') {
      const hz = H * (0.35 + (L.size / 100) * 0.4), n = Math.max(4, Math.round(L.count)), z = L.motion === 'drift' ? (q * sp_) % 1 : 0;
      x.strokeStyle = L.c1; x.lineWidth = Math.max(1, U * 0.25);
      for (let i = -n; i <= n; i++) { x.beginPath(); x.moveTo(W / 2 + i * W * 0.04, hz); x.lineTo(W / 2 + i * W * 0.6, H * 1.05); x.stroke(); }
      for (let j = 0; j < 14; j++) { const d = (j + 1 - z) / 14, y = hz + (H - hz) * Math.pow(d, 2.2); x.globalAlpha = (L.op / 100) * Math.min(1, d * 3); x.beginPath(); x.moveTo(0, y); x.lineTo(W, y); x.stroke(); }
      if (L.c2) { x.globalAlpha = L.op / 100; const g = x.createLinearGradient(0, hz - H * 0.06, 0, hz + H * 0.02); g.addColorStop(0, imRGBA(L.c2, 0)); g.addColorStop(0.75, imRGBA(L.c2, 0.85)); g.addColorStop(1, imRGBA(L.c2, 0)); x.fillStyle = g; x.fillRect(0, hz - H * 0.06, W, H * 0.08); }
    } else if (L.kind === 'flare') {                       // lens flares: a hot core, a soft halo, a horizontal streak and thin rays
      const n = Math.max(1, Math.round(Math.min(L.count, 12)));
      x.globalCompositeOperation = 'lighter';
      for (let i = 0; i < n; i++) { let px = R() * W, py = R() * H; const ph = R(), r = L.size * U * (0.6 + R() * 0.8) * pulse, col = R() < 0.5 || !L.c2 ? L.c1 : L.c2, a = TAU * (sp_ * q + ph);
        if (L.motion === 'drift') { const d = (L.dir || 0) * Math.PI / 180, ww = W + 4 * r, hh = H + 4 * r; px = ((px + 2 * r + Math.cos(d) * ww * sp_ * q) % ww + ww) % ww - 2 * r; py = ((py + 2 * r + Math.sin(d) * hh * sp_ * q) % hh + hh) % hh - 2 * r; }
        const fl = L.motion === 'twinkle' ? 0.55 + 0.45 * Math.sin(a) : 1;
        x.globalAlpha = (L.op / 100) * fl;
        let g = x.createRadialGradient(px, py, 0, px, py, r * 3); g.addColorStop(0, imRGBA(col, 0.55)); g.addColorStop(0.3, imRGBA(col, 0.18)); g.addColorStop(1, imRGBA(col, 0));
        x.fillStyle = g; x.beginPath(); x.arc(px, py, r * 3, 0, TAU); x.fill();
        g = x.createRadialGradient(px, py, 0, px, py, r * 0.5); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(1, imRGBA(col, 0)); x.fillStyle = g; x.beginPath(); x.arc(px, py, r * 0.5, 0, TAU); x.fill();
        const sl = r * 9 * (0.6 + am), sg = x.createLinearGradient(px - sl, 0, px + sl, 0); sg.addColorStop(0, imRGBA(col, 0)); sg.addColorStop(0.5, imRGBA('#ffffff', 0.8)); sg.addColorStop(1, imRGBA(col, 0));
        x.fillStyle = sg; x.fillRect(px - sl, py - Math.max(1, r * 0.05), 2 * sl, Math.max(2, r * 0.1));
        x.save(); x.translate(px, py); x.rotate(a * 0.1); x.fillStyle = imRGBA(col, 0.35);
        for (let k = 0; k < 6; k++) { x.rotate(TAU / 6); x.beginPath(); x.moveTo(0, -r * 0.06); x.lineTo(r * 2.4, 0); x.lineTo(0, r * 0.06); x.closePath(); x.fill(); }
        x.restore(); }
      x.globalCompositeOperation = 'source-over';
    } else if (L.kind === 'orbs') {
      const n = Math.max(1, Math.round(L.count)), soft = Math.min(0.95, 0.15 + L.glow / 110);          // soft-edged discs (Glow = how soft)
      for (let i = 0; i < n; i++) { const px0 = R() * W, py0 = R() * H, r = L.size * U * (0.4 + R()) * pulse, ph = R(), col = R() < 0.5 || !L.c2 ? L.c1 : L.c2, a = TAU * (sp_ * q + ph);
        const cx = px0 + Math.sin(a) * r * 0.5, cy = py0 + Math.cos(a) * r * 0.5, g = x.createRadialGradient(cx, cy, 0, cx, cy, r);
        g.addColorStop(0, imRGBA(col, 1)); g.addColorStop(1 - soft, imRGBA(col, 0.9)); g.addColorStop(1, imRGBA(col, 0));
        x.globalAlpha = (L.op / 100) * (0.35 + 0.3 * Math.sin(a) ** 2); x.fillStyle = g; x.beginPath(); x.arc(cx, cy, r, 0, TAU); x.fill(); }
    }
    x.restore();
  };
  for (const L of sp.layers || []) { if (L.hide) continue;
    if (!(L.glow > 0) || L.kind === 'orbs') { drawL(x, L); continue; }
    // glow: the layer on its own, a soft quarter-size copy added under it (one blur per layer, not one per shape)
    const lc = cardSize(cardCv('bgbL'), W, H), gq = cardSize(cardCv('bgbG'), Math.max(2, Math.round(W / 4)), Math.max(2, Math.round(H / 4)));
    drawL(lc, L); gq.filter = `blur(${Math.max(0.5, L.glow * U * 0.06).toFixed(2)}px)`; gq.drawImage(lc.canvas, 0, 0, gq.canvas.width, gq.canvas.height); gq.filter = 'none';
    x.save(); x.setTransform(1, 0, 0, 1, 0, 0); x.globalCompositeOperation = 'lighter'; x.drawImage(gq.canvas, 0, 0, W, H); x.drawImage(gq.canvas, 0, 0, W, H); x.globalCompositeOperation = 'source-over'; x.drawImage(lc.canvas, 0, 0); x.restore();
  }
  if (sp.vig > 0) { const g = x.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.hypot(W, H) / 2); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, `rgba(0,0,0,${(sp.vig / 100).toFixed(3)})`); x.fillStyle = g; x.fillRect(0, 0, W, H); }
  if (sp.grain > 0) { const k = Math.floor(q * T * 12), R3 = bgbRnd(k * 31 + 5), n = Math.round(W * H / 900 * sp.grain / 50); x.globalAlpha = 0.12;
    for (let i = 0; i < n; i++) { x.fillStyle = R3() < 0.5 ? '#000' : '#fff'; x.fillRect(R3() * W, R3() * H, U * 0.18, U * 0.18); } }
  x.restore();
}
/* ---- the builder window */
var BGB = { who: 'bs', sp: null, sel: 0, raf: 0, t0: 0, busy: false };
function bgbWH() { return BGB.who === 'tl' ? [tlW(), tlH()] : [OW, OH]; }
function bgbBpm() { return BGB.who === 'bs' && S.an && S.an.bpm > 40 ? S.an.bpm : 0; }
function bgbLen(sp) { const bpm = bgbBpm(); if (!sp.beat || !bpm) return sp.len; const bar = 4 * 60 / bpm; return Math.max(1, Math.round(sp.len / bar)) * bar; }
function bgbOpen(who) {
  BGB.who = who; let saved = null; try { saved = JSON.parse(localStorage.getItem('kiru.bgb') || 'null'); } catch (_) {}
  BGB.sp = BGB.sp || (saved && saved.layers ? saved : bgbDefault()); BGB.sel = Math.min(BGB.sel, BGB.sp.layers.length - 1);
  $('#bgb').classList.remove('hidden'); $('#bgb-st').textContent = '';
  const [w, h] = bgbWH(), cv = $('#bgb-cv'), k = Math.min(640 / w, 420 / h); cv.width = Math.round(w * k); cv.height = Math.round(h * k);
  $('#bgb-beatrow').classList.toggle('hidden', !bgbBpm()); $('#bgb-add').textContent = who === 'tl' ? 'Add to Project' : 'Add to bin'; $('#bgb-add').title = `Makes a ${w}×${h} clip that loops`;
  bgbPaint(); BGB.t0 = performance.now(); bgbLoop();
}
function bgbClose() { $('#bgb').classList.add('hidden'); cancelAnimationFrame(BGB.raf); BGB.raf = 0; try { localStorage.setItem('kiru.bgb', JSON.stringify(BGB.sp)); } catch (_) {} }
function bgbLoop() {
  if ($('#bgb').classList.contains('hidden')) return;
  const sp = BGB.sp, T = bgbLen(sp), q = (((performance.now() - BGB.t0) / 1000) % T) / T, cv = $('#bgb-cv');
  bgbDraw(cv.getContext('2d'), Object.assign({}, sp, { len: T }), cv.width, cv.height, q, bgbBpm());
  BGB.raf = requestAnimationFrame(bgbLoop);
}
const BGB_F = [                                   // the selected layer's controls: [key, label, type, ...]
  ['c1', 'Colour', 'color'], ['c2', 'Second colour', 'color'], ['op', 'Opacity', 'range', 0, 100, 1, '%'], ['size', 'Size', 'range', 1, 100, 0.5, ''],
  ['count', 'How many', 'range', 1, 200, 1, ''], ['rot', 'Angle', 'range', -180, 360, 1, '°'], ['glow', 'Glow', 'range', 0, 100, 1, ''],
  ['outline', 'Outline only', 'check'], ['lw', 'Line width', 'range', 1, 30, 0.5, ''],
  ['layout', 'Layout', 'seg', [['scatter', 'Scattered'], ['grid', 'Grid'], ['ring', 'Ring'], ['single', 'One big']]],
  ['motion', 'Motion', 'seg', BGB_MOTIONS], ['speed', 'Speed', 'range', 1, 8, 1, '× per loop'], ['dir', 'Direction', 'range', 0, 359, 1, '°'], ['amt', 'Amount', 'range', 0, 100, 1, ''],
  ['beat', 'Pulse on the beat', 'check']];
function bgbPaint() {
  const sp = BGB.sp, b = sp.base;
  $('#bgb-layers').innerHTML = sp.layers.map((L, i) => `<button class="bgb-chip${i === BGB.sel ? ' on' : ''}${L.hide ? ' off' : ''}" data-i="${i}"><i style="background:${L.c1}"></i>${esc((BGB_KINDS.find(k => k[0] === L.kind) || [0, L.kind])[1])}</button>`).join('')
    + (sp.layers.length < 10 ? '<button class="bgb-chip add" data-add="1">&#65291; Add</button>' : '');
  for (const [k, v] of [['bgb-btype', b.type]]) $('#' + k).querySelectorAll('button').forEach(x => x.classList.toggle('on', x.dataset.v === v));
  $('#bgb-b1').value = b.c1; $('#bgb-b2').value = b.c2; $('#bgb-b3on').checked = !!b.c3; $('#bgb-b3').value = b.c3 || '#ffffff'; $('#bgb-bang').value = b.ang; $('#bgb-grain').value = sp.grain; $('#bgb-vig').value = sp.vig;
  $('#bgb-len').querySelectorAll('button').forEach(x => x.classList.toggle('on', +x.dataset.v === sp.len)); $('#bgb-beat').checked = !!sp.beat;
  const L = sp.layers[BGB.sel], box = $('#bgb-props');
  if (!L) { box.innerHTML = '<div class="sub">Add a layer: shapes, a band, stripes, halftone, a sunburst, speed lines, light streaks, a retro grid or glow orbs.</div>'; return; }
  const shape = BGB_SHAPES.includes(L.kind);
  const show = k => !(['layout', 'outline', 'lw'].includes(k) && !shape) && !(k === 'count' && !(shape || ['rays', 'speed', 'streaks', 'grid', 'orbs', 'flare'].includes(L.kind)))
    && !(k === 'dir' && !(L.motion === 'drift' && (shape || L.kind === 'streaks' || L.kind === 'flare')) && L.kind !== 'streaks') && !(k === 'lw' && !L.outline) && !(k === 'beat' && L.motion !== 'pulse');
  box.innerHTML = `<div class="row" style="gap:6px;align-items:center"><b>${esc((BGB_KINDS.find(k => k[0] === L.kind) || [0, L.kind])[1])}</b><span class="spacer"></span>
    <button class="btn sm" data-act="up" title="Bring forward">&#9650;</button><button class="btn sm" data-act="down" title="Send back">&#9660;</button>
    <button class="btn sm" data-act="dup" title="Duplicate">Copy</button><button class="btn sm" data-act="shuf" title="New random positions">&#8635;</button>
    <button class="btn sm" data-act="hide">${L.hide ? 'Show' : 'Hide'}</button><button class="btn sm" data-act="del">&#10005;</button></div>`
    + BGB_F.filter(f => show(f[0])).map(([k, lab, ty, a, b2, st, u]) =>
      ty === 'color' ? `<div class="colrow">${lab} <input type="color" data-k="${k}" value="${L[k] || '#ffffff'}"></div>`
      : ty === 'check' ? `<label class="chk"><input type="checkbox" data-k="${k}"${L[k] ? ' checked' : ''}> ${lab}</label>`
      : ty === 'seg' ? `<div class="srow"><span class="sl">${lab}</span><div class="seg mini" data-k="${k}" style="flex-wrap:wrap">${a.map(([v, n]) => `<button data-v="${v}" class="${L[k] === v ? 'on' : ''}">${n}</button>`).join('')}</div></div>`
      : `<div class="srow"><span class="sl">${lab}</span><input type="range" data-k="${k}" min="${a}" max="${b2}" step="${st}" value="${L[k]}"><span class="val">${L[k]}${u}</span></div>`).join('');
}
function bgbInit() {
  const m = $('#bgb');
  $('#bgb-close').onclick = bgbClose; m.addEventListener('click', e => { if (e.target.id === 'bgb') bgbClose(); });
  $('#bgb-layers').addEventListener('click', e => { const b = e.target.closest('.bgb-chip'); if (!b) return;
    if (b.dataset.add) { $('#bgb-kinds').classList.toggle('hidden'); return; } BGB.sel = +b.dataset.i; bgbPaint(); });
  $('#bgb-kinds').innerHTML = BGB_KINDS.map(([k, n]) => `<button class="btn sm" data-k="${k}">${n}</button>`).join('');
  $('#bgb-kinds').addEventListener('click', e => { const b = e.target.closest('[data-k]'); if (!b) return; BGB.sp.layers.push(bgbLayer(b.dataset.k)); BGB.sel = BGB.sp.layers.length - 1; $('#bgb-kinds').classList.add('hidden'); bgbPaint(); });
  const L = () => BGB.sp.layers[BGB.sel];
  $('#bgb-props').addEventListener('input', e => { const el = e.target, k = el.dataset.k, l = L(); if (!k || !l) return;
    l[k] = el.type === 'checkbox' ? el.checked : el.type === 'color' ? el.value : +el.value; if (el.type === 'range') el.nextElementSibling.textContent = el.value + ((BGB_F.find(f => f[0] === k) || [])[6] || '');
    if (k === 'c1') bgbPaint(); });
  $('#bgb-props').addEventListener('change', e => { if (e.target.type === 'checkbox') bgbPaint(); });
  $('#bgb-props').addEventListener('click', e => { const l = L(); if (!l) return; const b = e.target.closest('button'); if (!b) return;
    const seg = b.closest('.seg[data-k]'); if (seg) { l[seg.dataset.k] = b.dataset.v; bgbPaint(); return; }
    const a = b.dataset.act, Ls = BGB.sp.layers, i = BGB.sel;
    if (a === 'del') { Ls.splice(i, 1); BGB.sel = Math.max(0, i - 1); }
    else if (a === 'dup') { Ls.splice(i + 1, 0, Object.assign(JSON.parse(JSON.stringify(l)), { seed: Math.floor(Math.random() * 9999) })); BGB.sel = i + 1; }
    else if (a === 'up' && i < Ls.length - 1) { [Ls[i], Ls[i + 1]] = [Ls[i + 1], Ls[i]]; BGB.sel = i + 1; }
    else if (a === 'down' && i > 0) { [Ls[i], Ls[i - 1]] = [Ls[i - 1], Ls[i]]; BGB.sel = i - 1; }
    else if (a === 'shuf') l.seed = Math.floor(Math.random() * 9999);
    else if (a === 'hide') l.hide = !l.hide;
    bgbPaint(); });
  $('#bgb-btype').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; BGB.sp.base.type = b.dataset.v; bgbPaint(); });
  for (const [id, k] of [['bgb-b1', 'c1'], ['bgb-b2', 'c2'], ['bgb-b3', 'c3']]) $('#' + id).addEventListener('input', e => { BGB.sp.base[k] = e.target.value; if (k === 'c3') $('#bgb-b3on').checked = true; });
  $('#bgb-b3on').addEventListener('change', e => { BGB.sp.base.c3 = e.target.checked ? $('#bgb-b3').value : ''; });
  $('#bgb-bang').addEventListener('input', e => { BGB.sp.base.ang = +e.target.value; });
  $('#bgb-grain').addEventListener('input', e => { BGB.sp.grain = +e.target.value; }); $('#bgb-vig').addEventListener('input', e => { BGB.sp.vig = +e.target.value; });
  $('#bgb-len').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; BGB.sp.len = +b.dataset.v; bgbPaint(); });
  $('#bgb-beat').addEventListener('change', e => { BGB.sp.beat = e.target.checked; });
  $('#bgb-new').onclick = () => { BGB.sp = { base: { type: 'linear', c1: '#0b0d1a', c2: '#2a1050', c3: '', ang: 135 }, len: 8, beat: false, grain: 0, vig: 0, layers: [] }; BGB.sel = 0; bgbPaint(); };
  $('#bgb-add').onclick = bgbBake;
}
async function bgbBake() {
  if (BGB.busy) return; BGB.busy = true; $('#bgb-add').disabled = true;
  try {
    const [w, h] = bgbWH(), T = bgbLen(BGB.sp), N = Math.max(2, Math.round(T * FPS)), sp = Object.assign({}, BGB.sp, { len: T }), bpm = bgbBpm();
    const cv = imCanvas(w, h), x = cv.getContext('2d');
    const alpha = sp.base && sp.base.type === 'none';
    const { id } = await (await fetch('/api/bake/start', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ n: N, alpha }) })).json();
    const sends = [];
    for (let i = 0; i < N; i++) {
      bgbDraw(x, sp, w, h, i / N, bpm);
      const blob = alpha ? cvBlob(cv, 'image/png') : cvBlob(cv, 'image/jpeg', 0.93);
      sends.push(fetch(`/api/bake/${id}/frame/${i}`, { method: 'POST', body: blob }));
      if (sends.length >= 8) await Promise.all(sends.splice(0));
      if (i % 6 === 0) { $('#bgb-st').textContent = `Making it ${Math.round(i * 100 / N)}%`; await new Promise(r => setTimeout(r, 0)); }
    }
    await Promise.all(sends); $('#bgb-st').textContent = 'Making the clip…';
    const j = await (await fetch(`/api/bake/${id}/done`, { method: 'POST' })).json(); if (!j.url) throw new Error(j.error || 'failed');
    const blob = await (await fetch(j.url)).blob(), name = `${alpha ? 'Shapes' : 'Background'} ${new Date().toTimeString().slice(0, 8).replace(/:/g, '')}.${alpha ? 'mov' : 'mp4'}`, file = new File([blob], name, { type: alpha ? 'video/quicktime' : 'video/mp4' });
    if (BGB.who === 'tl') tlImport([file]); else addToBin(file);
    $('#bgb-st').textContent = ''; bgbClose();
    toast(`The background is in the ${BGB.who === 'tl' ? 'Project bin' : 'bin'}: use it as a cut, behind a cut-out (Background removal &rsaquo; Clip from the bin) or as an overlay. It loops.`, 'ok');
  } catch (err) { $('#bgb-st').textContent = 'Could not make it: ' + (err.message || err); }
  BGB.busy = false; $('#bgb-add').disabled = false;
}
bgbInit();
$('#tl-bgb').onclick = () => bgbOpen('tl');

$('#tl-file').onchange = e => { tlImport(e.target.files); e.target.value = ''; };
const tlBinEl = $('#tl-binlist');
tlBinEl.addEventListener('dragover', e => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); tlBinEl.classList.add('over'); } });
tlBinEl.addEventListener('dragleave', () => tlBinEl.classList.remove('over'));
tlBinEl.addEventListener('drop', e => { if (!e.dataTransfer.files.length) return; e.preventDefault(); tlBinEl.classList.remove('over'); tlImport(e.dataTransfer.files); });
tlBinEl.addEventListener('dragstart', e => { const it = e.target.closest('.tl-mi'); if (!it) return; e.dataTransfer.setData('text/tl-media', it.dataset.lid); e.dataTransfer.effectAllowed = 'copy'; TL.dragMedia = it.dataset.lid; });
tlBinEl.addEventListener('dragend', () => { TL.dragMedia = null; TL.ghost = null; TL.dirtyTL = true; $('#tl-area').classList.remove('drop'); });
tlBinEl.addEventListener('click', e => {
  const d = e.target.closest('[data-del]'); if (!d) { if (e.target.closest('.tl-mi.missing')) missOpen(); return; }
  tlBinDelete(d.dataset.del);
});
function tlBinDelete(lid) {
  const m = TL.mediaById[lid]; if (!m) return;
  if (TL.clips.some(c => c.mid === lid)) { toast(`<b>${esc(m.name)}</b> is used on the timeline. Delete its clips first, or use <b>Replace Media</b> to swap the file.`, 'bad'); return; }
  if (m._ab) { try { m._ab.abort(); } catch (er) {} }
  if (m.status === 'processing' && m._pid && !S.bin.some(e => e.id === m._pid)) clipCancel(m._pid);
  TL.media = TL.media.filter(x => x.lid !== lid); delete TL.mediaById[lid]; tlPaintBin();
}
/* a small "type a name" box (Rename, custom transitions...): resolves with the text, or null when cancelled */
function kAsk(title, value, okLabel) {
  return new Promise(res => { const el = document.createElement('div'); el.className = 'overlay'; el.id = 'kask';
    el.innerHTML = `<div class="modal" style="max-width:440px"><h2 style="margin-bottom:12px;font-size:18px">${title}</h2><input type="text" id="kask-in" maxlength="80" spellcheck="false" style="width:100%"><div class="row" style="margin-top:14px;justify-content:flex-end;gap:8px"><button class="btn" id="kask-no">Cancel</button><button class="btn primary" id="kask-ok">${okLabel || 'OK'}</button></div></div>`;
    document.body.appendChild(el); const inp = el.querySelector('#kask-in'); inp.value = value || ''; inp.focus(); inp.select();
    const done = v => { el.remove(); res(v); };
    el.querySelector('#kask-no').onclick = () => done(null); el.querySelector('#kask-ok').onclick = () => done(inp.value.trim() || null);
    el.addEventListener('pointerdown', e => { if (e.target === el) done(null); });
    inp.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') done(inp.value.trim() || null); else if (e.key === 'Escape') done(null); }); });
}
/* Replace Media: another file takes the place of this bin item. Every clip made from it keeps its place, effects and keyframes. */
async function tlReplaceMedia(lid, file) {
  const m = TL.mediaById[lid]; if (!m || !file) return false;
  const kind = tlKindOf(file) === 'audio' ? 'audio' : 'video';
  if ((m.kind === 'audio') !== (kind === 'audio')) { toast(m.kind === 'audio' ? 'This item is a sound: replace it with a sound file.' : 'This item is a picture or a video: replace it with a picture or a video, not a sound.', 'bad'); return false; }
  toast(`Reading <b>${esc(file.name)}</b>&hellip;`);
  const fd = new FormData(); fd.append('tier', DEV.tier); fdFile(fd, file);
  try {
    let n;
    if (kind === 'audio') { const r = await fetch('/api/audio', { method: 'POST', body: fd }), j = await r.json(); if (!r.ok) throw new Error(j.error);
      n = { id: j.id, url: j.url, dur: j.duration, peaks: j.peaks, peakRate: j.peakRate, kind: 'audio', audio: true, path: j.path || '' }; }
    else { const r = await fetch('/api/clip', { method: 'POST', body: fd }); let j = await r.json(); if (!r.ok) throw new Error(j.error);
      while (j.status === 'processing') { await new Promise(res => setTimeout(res, 400)); j = await fetch('/api/clip/' + j.id).then(x => x.json()); }
      if (j.status !== 'ready') throw new Error(j.error || 'the file could not be read');
      n = { id: j.id, url: j.url, dur: j.duration, w: j.width, h: j.height, audio: !!j.audio, kind: j.kind || 'video', thumb: j.thumb, image: j.image, path: j.path || '', alpha: !!j.alpha }; }
    if (!TL.mediaById[lid]) return false;
    tlPush(); const wasDur = m.dur;
    Object.assign(m, n, { name: file.name, size: file.size || 0, status: 'ready', err: null, freeze: undefined, fz: undefined, sfx: undefined, thumbImg: null, img: null });
    if (file.localPath) m.path = file.localPath;
    if (m.kind === 'photo') { m.img = new Image(); m.img.src = m.image || m.url; }
    if (m.thumb) { m.thumbImg = new Image(); m.thumbImg.src = m.thumb; m.thumbImg.onload = () => { TL.dirtyTL = true; }; }
    let cut = 0;
    for (const c of TL.clips) { if (c.mid !== lid) continue;              // clips stay where they are; one that asks for more footage than the new file has is shortened
      tlElDrop(c.id);
      if (m.kind === 'photo') { c.in = 0; continue; }
      if (c.in > Math.max(0, m.dur - 1 / FPS)) c.in = 0;
      const max = Math.max(1, Math.floor((m.dur - c.in) * FPS / (c.speed || 1))); if (m.kind !== 'gif' && c.dur > max) { c.dur = max; cut++; for (const p in c.kf) c.kf[p] = c.kf[p].filter(e => e[0] < max); } }
    tlChanged();
    toast(`<b>Replaced.</b> ${TL.clips.filter(c => c.mid === lid).length} clip(s) now show <b>${esc(file.name)}</b> and keep their effects and keyframes.` + (cut ? ` ${cut} of them had to be shortened: the new file is shorter than the old one${wasDur ? ` (${m.dur.toFixed(1)}s instead of ${wasDur.toFixed(1)}s)` : ''}.` : ''), 'ok'); return true;
  } catch (e) { toast(`<b>${esc(file.name)}</b> could not be read, so nothing was replaced: ${esc(e.message || 'unknown error')}`, 'bad'); return false; }
}
function tlBinMenu(lid, x, y) {
  const m = TL.mediaById[lid]; if (!m) return; const I = d => FXI(`<path d="${d}"/>`), ready = m.status === 'ready';
  kMenu(x, y, [
    { label: 'Add to Timeline at Playhead', ic: I('M5 12h14M12 5v14'), dis: !ready, run: () => tlAddAtPlayhead(lid) }, '-',
    { label: 'Rename', ic: I('M4 20h4l10-10-4-4L4 16zM13 7l4 4'), run: async () => { const v = await kAsk('Rename this item', m.name, 'Rename'); if (v) { m.name = v.slice(0, 80); tlPaintBin(); TL.dirtyTL = true; tlPaintFx(); } } },
    { label: 'Replace Media&hellip;', ic: I('M4 8h11l-3-3M20 16H9l3 3'), dis: m.status === 'processing', run: () => { const inp = document.createElement('input'); inp.type = 'file'; inp.accept = $('#tl-file').accept;
      inp.onchange = () => { if (inp.files[0]) tlReplaceMedia(lid, inp.files[0]); }; inp.click(); } },
    { label: sysName() === 'mac' ? 'Reveal in Finder' : 'Reveal in Explorer', ic: I('M3 7h6l2 2h10v10H3zM3 7V5h6l2 2'), dis: !m.id, run: async () => { const r = await fetch('/api/reveal', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: m.id, kind: m.kind === 'audio' ? 'audio' : 'clip' }) }), j = await r.json().catch(() => ({}));
      if (!r.ok) toast(j.error || 'Could not show the file.', 'bad'); else if (!j.original) toast('Kiru only has its own working copy of this file (it was dropped in without a path), so that copy is shown.', 'ok'); } }, '-',
    { label: 'Delete', ic: I('M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13'), run: () => tlBinDelete(lid) },
  ]);
}
const sysName = () => /Mac/i.test(navigator.platform || navigator.userAgent) ? 'mac' : 'win';
tlBinEl.addEventListener('contextmenu', e => { const it = e.target.closest('.tl-mi'); if (!it) return; e.preventDefault(); tlBinMenu(it.dataset.lid, e.clientX, e.clientY); });
tlBinEl.addEventListener('dblclick', e => { const it = e.target.closest('.tl-mi'); if (it) tlAddAtPlayhead(it.dataset.lid); });

/* ---------------------------------------------------------------- placing clips */
function tlNewClip(m, track, start) {
  const audioOnly = !tlIsV(track);
  const dur = m.kind === 'photo' ? 5 * FPS : Math.max(1, Math.round(m.dur * FPS));
  return { id: 'c' + (++TL.seq), mid: m.lid, track, start: Math.max(0, start), dur, in: 0, speed: 1, p: tlDefaults(m), kf: {}, audioOnly };
}
const tlTrackClips = tr => TL.clips.filter(c => c.track === tr).sort((a, b) => a.start - b.start);
/* overwrite edit: whatever was under [s, e) on that track is trimmed, split or removed */
function tlOverwrite(tr, s, e, keepId) {
  const out = [];
  for (const c of TL.clips) {
    if (c.track !== tr || c.id === keepId || c.start + c.dur <= s || c.start >= e) { out.push(c); continue; }
    const cs = c.start, ce = c.start + c.dur;
    if (cs < s) { const a = tlSplitAt(c, s); out.push(a[0]); if (ce > e) { const b = tlSplitAt(a[1], e); out.push(b[1]); } continue; }
    if (ce > e) { const b = tlSplitAt(c, e); out.push(b[1]); continue; }
    if (TL.sel === c.id) TL.sel = keepId || null;          // fully covered: gone
  }
  TL.clips = out;
}
/* razor at timeline frame f: two clips, keyframes shared out (plus a key at the cut on both sides, so nothing jumps) */
function tlSplitAt(c, f) {
  const k = f - c.start;
  if (k <= 0 || k >= c.dur) return [c, c];
  const L = JSON.parse(JSON.stringify(c)), R = JSON.parse(JSON.stringify(c));
  R.id = 'c' + (++TL.seq); L.dur = k; R.start = f; R.dur = c.dur - k; R.in = c.in + tlSrcOff(c, k / FPS);
  delete R.tr;                                       // a transition belongs to the cut at the start of the first half
  if (c.mo) { L.mo.out = MO0().out; R.mo.in = MO0().in; }          // the entrance stays with the first half, the exit with the second
  if (tlCurveOn(c)) {                                 // each half keeps its own part of the speed graph
    const cv = { v: c.curve.v, u: curveU(c.curve), ease: c.curve.ease !== false }, uk = k / c.dur, part = (a, b) => ({ on: true, ease: c.curve.ease !== false, u: [0, 1, 2, 3, 4, 5, 6, 7].map(i => i / 7),
      v: [0, 1, 2, 3, 4, 5, 6, 7].map(i => i / 7).map(q => Math.round(curveSpeed(cv, a + (b - a) * q) * 100) / 100) });
    L.curve = part(0, uk); R.curve = part(uk, 1);
  }
  for (const prop in c.kf) {
    const v = tlVal(c, prop, k);
    L.kf[prop] = c.kf[prop].filter(e => e[0] < k).concat([[k, v]]);
    R.kf[prop] = [[0, JSON.parse(JSON.stringify(v))]].concat(c.kf[prop].filter(e => e[0] > k).map(e => [e[0] - k, e[1]]));
  }
  for (const [H, a, b] of [[L, 0, k - 1], [R, k, c.dur - 1]]) for (const e of H.fx || []) if (e.win) e.win = e.win.map(w => [Math.max(w[0], a) - a, Math.min(w[1], b) - a]).filter(w => w[1] >= w[0]);
  return [L, R];
}
function tlRazor(c, f) {
  if (f <= c.start || f >= c.start + c.dur) return false;
  tlPush();
  const [L, R] = tlSplitAt(c, f);
  TL.clips = TL.clips.filter(x => x.id !== c.id).concat([L, R]); TL.sel = R.id; tlChanged();
  return true;
}
/* a saved project: a freeze-frame still is grabbed again from its video (as soon as that video is there) */
async function tlFreezeRemake(x) {
  const src = x.fz && TL.mediaById[x.fz.src]; if (!src || src.status !== 'ready' || x.status === 'ready' || x._mk) return; x._mk = true;
  try { let j = await fetch(`/api/clip/${src.id}/freeze`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ t: x.fz.t, bgr: x.fz.bgr || null }) }).then(r => r.json());
    while (j.status === 'processing') { await new Promise(res => setTimeout(res, 300)); j = await fetch('/api/clip/' + j.id).then(q => q.json()); }
    if (j.status === 'ready') { Object.assign(x, { id: j.id, url: j.url, thumb: j.thumb, image: j.image, w: j.width, h: j.height, status: 'ready' }); x.img = new Image(); x.img.src = x.image || x.url;
      if (x.thumb) { x.thumbImg = new Image(); x.thumbImg.src = x.thumb; x.thumbImg.onload = () => { TL.dirtyTL = true; }; } tlChanged(); } } catch (e) {}
  x._mk = false;
}
const tlFreezeRemakeAll = () => { for (const x of TL.media) if (x.fz && x.status === 'missing') tlFreezeRemake(x); };
/* Freeze Frame: the frame under the playhead becomes a 5-second still right there; the clip waits and then carries on */
async function tlFreeze(c) {
  const m = c && tlMediaOf(c), f = tlFrame();
  if (!m || m.kind !== 'video' || c.audioOnly) { toast('Freeze Frame works on video clips.', 'bad'); return false; }
  if (f < c.start || f >= c.start + c.dur) { toast('Put the playhead on the frame you want to freeze (inside this clip), then choose Freeze Frame again.', 'bad'); return false; }
  if (TL.playing) tlPause();
  const k = f - c.start, t = clamp(tlSrcTime(c, f / FPS) + 0.5 / FPS, 0, Math.max(0, m.dur - 0.5 / FPS)), id = c.id;
  toast('Grabbing that frame&hellip;');
  try {
    const bgr = c.p.bgr && c.p.bgr.on ? JSON.parse(JSON.stringify(c.p.bgr)) : null;
    const r = await fetch(`/api/clip/${m.id}/freeze`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ t, bgr }) }); let j = await r.json();
    if (!r.ok) throw new Error(j.error || 'failed');
    while (j.status === 'processing') { await new Promise(res => setTimeout(res, 300)); j = await fetch('/api/clip/' + j.id).then(x => x.json()); }
    if (j.status !== 'ready') throw new Error(j.error || 'the frame could not be read');
    const sm = { lid: 'm' + (++TL.seq), name: j.name, kind: 'photo', dur: j.duration, w: j.width, h: j.height, audio: false, id: j.id, url: j.url, thumb: j.thumb, image: j.image, status: 'ready', freeze: true, fz: { src: m.lid, t, bgr } };
    sm.img = new Image(); sm.img.src = sm.image || sm.url; if (sm.thumb) { sm.thumbImg = new Image(); sm.thumbImg.src = sm.thumb; sm.thumbImg.onload = () => { TL.dirtyTL = true; }; }
    await new Promise(res => { if (sm.img.complete) res(); else { sm.img.onload = res; sm.img.onerror = res; } });
    c = TL.clips.find(x => x.id === id); if (!c || f < c.start || f >= c.start + c.dur) { toast('The clip changed while the frame was being grabbed. Try again.', 'bad'); return false; }
    TL.media.push(sm); TL.mediaById[sm.lid] = sm;
    tlPush(); const N = 5 * FPS, pt = tlPartner(c), ptTr = pt && pt.track, tr = c.track;
    const still = tlNewClip(sm, tr, f); still.dur = N; still.p = JSON.parse(JSON.stringify(c.p)); still.p.mute = false; delete still.p.bgr;
    for (const pr of Object.keys(c.kf)) if (pr !== 'volume') still.p[pr] = JSON.parse(JSON.stringify(tlVal(c, pr, k)));       // it looks exactly like the frame it came from
    still.fx = JSON.parse(JSON.stringify(c.fx || []));
    const cut = x => { if (x && f > x.start && f < x.start + x.dur) { const [L, R] = tlSplitAt(x, f); TL.clips = TL.clips.filter(q => q !== x).concat([L, R]); } };
    cut(c); cut(pt);
    for (const x of TL.clips) if ((x.track === tr || (ptTr && x.track === ptTr)) && x.start >= f) x.start += N;      // the rest of that track waits 5 seconds
    TL.clips.push(still); TL.sel = still.id; tlChanged();
    toast('<b>Freeze Frame.</b> A 5-second still of this frame sits at the playhead; the clip carries on after it. Trim the still to make the pause shorter or longer.', 'ok'); return true;
  } catch (e) { toast('Freeze Frame failed: ' + esc(e.message), 'bad'); return false; }
}
function tlCanHold(m, tr) { return tlIsV(tr) ? m.kind !== 'audio' : (m.kind === 'audio' || m.audio); }
function tlDropMedia(lid, tr, start) {
  const m = TL.mediaById[lid]; if (!m || m.status !== 'ready') return;
  if (!tlCanHold(m, tr)) {
    if (m.kind === 'audio') tr = TL_ROWS.find(r => !tlIsV(r)); else { tlMsg('Pictures and silent videos go on a video track (V1-V3).'); return; }
  }
  tlPush();
  const c = tlNewClip(m, tr, start);
  tlOverwrite(tr, c.start, c.start + c.dur, null);
  TL.clips.push(c); TL.sel = c.id; tlChanged();
  if (typeof tlBsOffer === 'function') tlBsOffer(c);
  try { if (SET.normImport && (m.audio || m.kind === 'audio') && !(c.p.gain)) tlNormQuiet(c); } catch (e) {}
  return c;
}
function tlAddAtPlayhead(lid) {
  const m = TL.mediaById[lid]; if (!m || m.status !== 'ready') return;
  const f = tlFrame(), dur = m.kind === 'photo' ? 5 * FPS : Math.round(m.dur * FPS);
  const free = tr => !TL.clips.some(c => c.track === tr && c.start < f + dur && c.start + c.dur > f);
  const order = m.kind === 'audio' ? tlARows() : tlVRows().reverse();
  tlDropMedia(lid, order.find(free) || order[0], f);
}

/* ---------------------------------------------------------------- playback: one element per clip, WebAudio for volume */
const tlEls = new Map();
/* Players are heavy (each holds a decoder and its frames), so only the clips nearest to the playhead have one: a project of any length stays light. */
const TL_PLAYERS = () => DEV.tier === 'low' ? 12 : DEV.tier === 'high' ? 32 : 20;
const TLNEAR = { key: '', set: new Set() };
function tlElDrop(id) {
  const r = tlEls.get(id); if (!r) return; tlEls.delete(id);
  try { r.el.pause(); r.el.removeAttribute('src'); r.el.load(); if (r.gain) r.gain.disconnect(); } catch (e) {}
}
function tlNear(f) {
  const key = Math.floor(f / 5) + '|' + TL.clips.length + '|' + TL.seq + '|' + DEV.tier; if (TLNEAR.key === key) return TLNEAR.set; TLNEAR.key = key;
  const L = []; for (const c of TL.clips) { const m = tlMediaOf(c); if (!m || m.status !== 'ready' || m.kind === 'photo' || m.kind === 'text' || m.kind === 'adj') continue;
    const e = c.start + c.dur; L.push([f < c.start ? c.start - f : f >= e ? (f - e) * 4 + 1 : 0, c.id]); }          // (what comes next counts for more than what is over)
  const n = TL_PLAYERS(); if (L.length > n) L.sort((a, b) => a[0] - b[0]);
  TLNEAR.set = new Set(L.slice(0, n).map(x => x[1])); return TLNEAR.set;
}
function tlEl(c) {
  const m = tlMediaOf(c); if (!m || m.kind === 'photo' || m.kind === 'text' || m.kind === 'adj') return null;
  let r = tlEls.get(c.id);
  const fl = !c.audioOnly && tlFlow(c), url = c.audioOnly ? m.url : fl ? fl.url : tlPlayUrl(m);
  if (r && r.url === url && r.el.error && performance.now() - r.at > 1500) { r.at = performance.now(); r.el.src = url; r.el.load(); }      // (failed to load: asked for again)
  if (r && r.url === url) return r;
  const hold = r ? r.hold : null;
  if (r) { r.el.pause(); r.el.removeAttribute('src'); r.el.load(); }      // (switching playback resolution: the held frame covers the swap)
  const el = document.createElement(m.kind === 'audio' ? 'audio' : 'video');
  el.preload = 'auto'; el.playsInline = true; el.crossOrigin = 'anonymous'; el.src = url; el.loop = m.kind === 'gif'; el.muted = !(m.audio || m.kind === 'audio');
  r = { el, url, gain: null, hold, at: performance.now() }; tlEls.set(c.id, r);
  if (TL.actx) tlRoute(r);
  return r;
}
function tlRoute(r) {
  if (r.gain || !TL.actx) return;
  try { const A = TL.actx, s = A.createMediaElementSource(r.el); r.gain = A.createGain();
    // source -> (always two channels) -> split -> four gains (Channel Mode + Pan) -> merge -> the clip's volume -> out
    const up = A.createGain(); up.channelCount = 2; up.channelCountMode = 'explicit'; up.channelInterpretation = 'speakers';
    const sp = A.createChannelSplitter(2), mg = A.createChannelMerger(2); r.mx = [1, 0, 0, 1].map(v => { const g = A.createGain(); g.gain.value = v; return g; });
    s.connect(up); up.connect(sp);
    sp.connect(r.mx[0], 0); r.mx[0].connect(mg, 0, 0); sp.connect(r.mx[1], 1); r.mx[1].connect(mg, 0, 0);
    sp.connect(r.mx[2], 0); r.mx[2].connect(mg, 0, 1); sp.connect(r.mx[3], 1); r.mx[3].connect(mg, 0, 1);
    const hp = A.createBiquadFilter(), lp = A.createBiquadFilter(), cp = A.createDynamicsCompressor(), dry = A.createGain(), sum = A.createGain();
    hp.type = 'highpass'; hp.frequency.value = 5; hp.Q.value = 0.707; lp.type = 'lowpass'; lp.frequency.value = 22000; lp.Q.value = 0.707; cp.knee.value = 6; cp.ratio.value = 1; cp.threshold.value = 0;
    mg.connect(hp); hp.connect(lp); lp.connect(cp); cp.connect(dry); dry.connect(sum);
    const taps = AFX_TAPS.map(() => { const d = A.createDelay(1), g = A.createGain(); g.gain.value = 0; cp.connect(d); d.connect(g); g.connect(sum); return [d, g]; });
    r.ax = { hp, lp, cp, dry, sum, taps, sig: '' };
    sum.connect(r.gain); r.gain.connect(masterOut(A)); } catch (e) { /* already routed */ }
}
function tlEnsureAudio() {
  if (!TL.actx) { try { TL.actx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return; } tlEls.forEach(tlRoute); audApplyOut(); }
  if (TL.actx.state === 'suspended') TL.actx.resume();
}
/* speed graph on a timeline clip: the same keyframe graph + per-frame table as Beat Sync (curveSpeed / curveTable) */
const tlCurveOn = c => !!(c.curve && c.curve.on && !c.text && !c.audioOnly);
const tlCtabs = new Map();
function tlCtab(c) { const sig = c.dur + '|' + c.curve.v.join() + '|' + curveU(c.curve).join() + '|' + (c.curve.ease !== false); let e = tlCtabs.get(c.id);
  if (!e || e.sig !== sig) { e = { sig, tab: curveTable({ v: c.curve.v, u: curveU(c.curve), ease: c.curve.ease !== false }, c.dur) }; tlCtabs.set(c.id, e); if (tlCtabs.size > 400) tlCtabs.clear(); } return e.tab; }
function tlSrcOff(c, lt) {             // seconds of source used after lt seconds of the clip on the timeline
  if (!tlCurveOn(c)) return lt * c.speed;
  const { r, O } = tlCtab(c), k = lt * FPS; if (k <= 0) return lt * r[0]; const i = Math.min(r.length - 1, Math.floor(k)); return O[i] + (k - i) * r[i] / FPS; }
const tlRateAt = (c, lt) => tlCurveOn(c) ? (r => r[clamp(Math.floor(lt * FPS), 0, r.length - 1)])(tlCtab(c).r) : c.speed;
const tlSrcTime = (c, t) => { const fl = tlFlow(c); if (fl) return clamp(t - c.start / FPS, 0, fl.dur - 1 / FPS);         // optical-flow frames: one per timeline frame
  const m = tlMediaOf(c), s = c.in + tlSrcOff(c, t - c.start / FPS); return m.kind === 'gif' && m.dur > 0 ? s % m.dur : s; };
/* optical flow in the Timeline preview: a slowed clip plays the export's own in-between frames (built by /api/flow) */
const TLFLOW = new Map(), TLFW = new Map();
function tlFlowWant(c) {
  const m = tlMediaOf(c); if (!m || m.kind !== 'video' || c.audioOnly || c.flow === false || !m.id) return null;
  const sig0 = [c.id, c.in, c.speed, c.dur, tlCurveOn(c) ? c.curve.v.join() + curveU(c.curve).join() + (c.curve.ease !== false) : ''].join('|'), hit = TLFW.get(c.id);
  if (hit && hit.sig0 === sig0) return hit.w;
  let w = null; const slowed = tlCurveOn(c) ? Math.min(...c.curve.v) < 0.99 : c.speed < 0.99;
  if (slowed && c.dur >= 2) { const times = []; for (let k = 0; k <= c.dur; k++) times.push(c.in + tlSrcOff(c, k / FPS));
    if (times[c.dur] < (m.dur || 0) - 0.02) w = { clip: m.id, times, sig: m.id + '|' + times.map(x => x.toFixed(4)).join(',') }; }
  TLFW.set(c.id, { sig0, w }); return w;
}
function tlFlow(c) {                                       // -> { url, dur } once ready (asks for it the first time)
  const w = tlFlowWant(c); if (!w) return null; const st = TLFLOW.get(w.sig);
  if (st && st.status === 'ready') return { url: st.url, dur: w.times.length / FPS };
  if (!st || (st.status === 'processing' && performance.now() - (st.at || 0) > 900)) {
    TLFLOW.set(w.sig, { status: 'processing', at: performance.now(), busy: true });
    fetch('/api/flow', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ clip: w.clip, times: w.times }) }).then(r => r.json())
      .then(j => TLFLOW.set(w.sig, { ...j, at: performance.now() })).catch(() => TLFLOW.set(w.sig, { status: 'processing', at: performance.now() }));
  }
  return null;
}
function tlSync() {
  const t = TL.t, f = tlFrame();
  const live = new Set(TL.clips.map(c => c.id));
  const near = tlNear(f);
  for (const id of [...tlEls.keys()]) if (!live.has(id)) tlElDrop(id);
  const trx = new Map(); for (const c of TL.clips) { if (!c.tr) continue; const w = tlTrOf(c); if (!w) continue;
    trx.set(w.B.id, [w.h1, (trx.get(w.B.id) || [0, 0])[1]]); trx.set(w.A.id, [(trx.get(w.A.id) || [0, 0])[0], w.h2]); }
  for (const c of TL.clips) {
    const m = tlMediaOf(c); if (!m || m.status !== 'ready' || m.kind === 'photo' || m.kind === 'text' || m.kind === 'adj') continue;
    const on = f >= c.start && f < c.start + c.dur;
    const tx = on ? null : trx.get(c.id);
    if (!on && !near.has(c.id) && !(tx && f >= c.start - tx[0] - 12 && f < c.start + c.dur + tx[1])) { if (tlEls.has(c.id)) tlElDrop(c.id); continue; }
    const r = tlEl(c); if (!r) continue;
    const el = r.el;
    if (!on && trx.size) { const ex = trx.get(c.id);            // inside (or just before) a transition: held on its first / last frame, silent
      if (ex && f >= c.start - ex[0] - 12 && f < c.start + c.dur + ex[1]) { const want = tlSrcTime(c, (c.start + (f < c.start ? 0 : c.dur - 1)) / FPS + 1e-4);
        if (!el.paused) el.pause(); if (!el.seeking && Math.abs(el.currentTime - want) > 0.4 / FPS) el.currentTime = want; if (r.gain) r.gain.gain.value = 0; else el.volume = 0; continue; } }
    const audible = !tlMutedA(c.track) && !(TL.tap && c.track !== 'A1');
    const showPic = !c.audioOnly;
    if (!on || (!showPic && !audible)) { if (!el.paused) el.pause();
      if (f < c.start && el.readyState >= 1 && !el.seeking) { const w0 = tlSrcTime(c, c.start / FPS + 1e-4); if (Math.abs(el.currentTime - w0) > 0.4 / FPS) el.currentTime = w0; }      // the next clips wait on their first frame, so a cut plays without a gap
      continue; }
    let vol = (m.audio || m.kind === 'audio') && audible && !c.p.mute && !tlCurveOn(c) ? tlVal(c, 'volume', f - c.start) / 100 : 0;
    const want = tlSrcTime(c, t), lt = t - c.start / FPS, L = c.dur / FPS, fi = c.p.fadeIn || 0, fo = c.p.fadeOut || 0;
    if (fi > 0) vol *= clamp(lt / fi, 0, 1);                       // the same straight ramps as the render's afade
    if (fo > 0) vol *= clamp((L - lt) / fo, 0, 1);
    if ((TL.tracks[c.track] || {}).duck && !tlIsV(c.track)) {          // Auto-duck: a video clip is speaking right now -> the music goes down (glides, like the render's compressor)
      const talk = TL.clips.some(v => tlIsV(v.track) && !v.audioOnly && f >= v.start && f < v.start + v.dur && !v.p.mute && !tlHidden(v.track) && !tlMutedA(v.track) && !tlCurveOn(v) && (tlMediaOf(v) || {}).audio && tlVal(v, 'volume', f - v.start) > 0);
      r.duck = r.duck == null ? 1 : r.duck; r.duck += ((talk ? 0.18 : 1) - r.duck) * (talk ? 0.35 : 0.06); vol *= r.duck; }
    if (c.p.gain) vol *= Math.pow(10, c.p.gain / 20);              // Normalize
    if (r.mx) { const a = tlChanMix(c.p); for (let i = 0; i < 4; i++) if (r.mx[i].gain.value !== a[i]) r.mx[i].gain.value = a[i]; }
    if (r.ax) { const a = tlAx(c), sig = JSON.stringify(a); if (sig !== r.ax.sig) { r.ax.sig = sig; const X = r.ax;          // Audio Effects, live
      X.hp.frequency.value = a.hp >= 20 ? a.hp : 5; X.lp.frequency.value = a.lp < 19990 ? a.lp : 22000;
      X.cp.threshold.value = a.cOn ? a.cThr : 0; X.cp.ratio.value = a.cOn ? a.cRat : 1; X.cp.attack.value = a.cAtt / 1000; X.cp.release.value = a.cRel / 1000;
      const tp = afxTaps(a.rRoom, a.rDec); X.dry.gain.value = a.rOn ? 0.85 : 1; X.sum.gain.value = a.rOn ? 0.9 : 1;
      X.taps.forEach(([d, g], i) => { d.delayTime.value = Math.min(0.99, tp[i][0] / 1000); g.gain.value = a.rOn ? tp[i][1] : 0; }); } }
    if (r.gain) r.gain.gain.value = vol; else el.volume = Math.min(1, vol * monVol());
    if (TL.playing) {
      { const pr = tlFlow(c) ? 1 : clamp(tlRateAt(c, t - c.start / FPS), 0.07, 15); if (Math.abs(el.playbackRate - pr) > 0.005) el.playbackRate = pr; }
      if (el.paused) { if (Math.abs(el.currentTime - want) > 0.05) el.currentTime = want; el.play().catch(() => {}); }
      else if (Math.abs(el.currentTime - want) > 0.25) el.currentTime = want;
    } else {
      if (!el.paused) el.pause();
      if (!el.seeking && Math.abs(el.currentTime - want) > 0.4 / FPS) el.currentTime = want;
    }
  }
}
function tlPlay() {
  if (TL.playing) return tlPause();
  const end = tlSeqEnd(); if (!end) return;
  tlEnsureAudio();
  if (tlFrame() >= end - 1) TL.t = 0;
  TL.playing = true; TL.t0 = TL.t; TL.p0 = performance.now(); $('#tl-play').innerHTML = '&#10074;&#10074;';
}
function tlPause() { TL.prv = null; if (TL.tap) tlTapDone(); TL.playing = false; $('#tl-play').innerHTML = '&#9654;'; TL.t = tlFrame() / FPS; tlEls.forEach(r => r.el.pause()); tlPaintFx(); }
function tlSeek(t) { if (!TL.playing) TL.scrubPend = true; TL.t = clamp(t, 0, Math.max(0, tlSeqEnd() / FPS + 60)); if (TL.playing) { TL.t0 = TL.t; TL.p0 = performance.now(); } TL.dirtyTL = true; tlPaintFx(); }
const tlSeekF = f => tlSeek(Math.max(0, f) / FPS + 1e-4);

/* ---------------------------------------------------------------- program monitor */
const tlCv = $('#tl-cv'), tlX = tlCv.getContext('2d'), tlWrap = $('#tl-stagewrap');
function tlBlendOp(b) { return (TL_BLENDS.find(x => x[0] === b) || TL_BLENDS[0])[2]; }
function tlDrawable(c) {
  const m = tlMediaOf(c);
  if (m.kind === 'text') return tlTxEnt(c);
  if (m.kind === 'photo') return m.img && m.img.complete && m.img.naturalWidth ? m.img : null;
  const r = tlEls.get(c.id);
  if (r && r.el.readyState >= 2 && r.el.videoWidth) {
    if (!r.el.seeking) {                 // keep a copy of the last good frame: shown while the video seeks, never black
      const el = r.el, k = Math.min(1, 960 / el.videoWidth), w = Math.max(2, Math.round(el.videoWidth * k)), h = Math.max(2, Math.round(el.videoHeight * k));
      if (!r.hold || r.hold.width !== w || r.hold.height !== h) { r.hold = document.createElement('canvas'); r.hold.width = w; r.hold.height = h; }
      r.hold.getContext('2d').drawImage(el, 0, 0, w, h);
    }
    return r.el;
  }
  if (r && r.hold) return r.hold;
  return m.thumbImg && m.thumbImg.complete && m.thumbImg.naturalWidth && m.kind !== 'gif' ? m.thumbImg : null;
}
const scrubLowOn = () => { try { return !!SET.scrubLow; } catch (e) { return false; } };
function tlDrawMonitor() {
  if (TL.scrubPend) { TL.scrubPend = false; TL.scrubT = performance.now(); }
  const scrubLow = scrubLowOn() && !TL.playing && ((TL.drag && TL.drag.kind === 'scrub') || performance.now() - (TL.scrubT || -1e9) < 150);       // Fast scrub: a quarter of the pixels while the playhead is being dragged
  if (scrubLow) { clearTimeout(TL.scrubTm); TL.scrubTm = setTimeout(() => { TL.dirtyTL = true; }, 190); }                                  // ... and the full picture again the moment it rests
  TL.scrubLowNow = scrubLow;
  const W = tlW(), H = tlH(), dpr = (window.devicePixelRatio || 1) * (scrubLow ? 0.25 : TL.playing && TL.pres > 1 ? (TL.pres === 2 ? 0.6 : 0.35) : 1);
  const aw = tlWrap.clientWidth - 16, ah = tlWrap.clientHeight - 16, k = Math.max(0.05, Math.min(aw / W, ah / H));
  const cw = Math.round(W * k), ch = Math.round(H * k);
  if (tlCv.style.width !== cw + 'px') { tlCv.style.width = cw + 'px'; tlCv.style.height = ch + 'px'; }
  if (tlCv.width !== Math.round(cw * dpr) || tlCv.height !== Math.round(ch * dpr)) { tlCv.width = Math.round(cw * dpr); tlCv.height = Math.round(ch * dpr); }
  const x = tlX, s = tlCv.width / W;
  x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = 'source-over'; x.filter = 'none';
  x.fillStyle = '#000'; x.fillRect(0, 0, tlCv.width, tlCv.height);
  const f = tlFrame();
  $('#tl-mon-empty').classList.toggle('hidden', TL.clips.length > 0);
  for (const tr of tlVRows().reverse()) {
    if (tlHidden(tr)) continue;
    const inTr = new Set();
    for (const c of TL.clips) { if (c.track !== tr || !c.tr) continue; const w = tlTrOf(c); if (w && f >= w.f0 && f < w.f0 + w.n) { inTr.add(w.A.id); inTr.add(w.B.id); tlDrawTr(x, w, f, s); } }
    for (const c of TL.clips) {
      if (c.track !== tr || f < c.start || f >= c.start + c.dur || inTr.has(c.id)) continue;
      if (c.adj) { tlDrawAdj(x, c, f - c.start, s); continue; }
      const src = tlDrawable(c); if (!src) continue;
      tlDrawClip(x, c, f - c.start, src, s);
    }
  }
  // selected clip: its box + anchor point (drag it here to move it)
  const c = tlSelClip();
  if (c && tlIsV(c.track) && f >= c.start && f < c.start + c.dur) {
    const q = tlQuad(c, f - c.start), g = tlGeom(c, f - c.start);
    x.setTransform(s, 0, 0, s, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = 'source-over'; x.filter = 'none';
    x.strokeStyle = '#4dd2ff'; x.lineWidth = 1.5 / s; x.beginPath(); q.forEach((p, i) => i ? x.lineTo(p[0], p[1]) : x.moveTo(p[0], p[1])); x.closePath(); x.stroke();
    const r = 7 / s; x.beginPath(); x.arc(g.pos[0], g.pos[1], r, 0, Math.PI * 2); x.moveTo(g.pos[0] - r * 1.6, g.pos[1]); x.lineTo(g.pos[0] + r * 1.6, g.pos[1]);
    x.moveTo(g.pos[0], g.pos[1] - r * 1.6); x.lineTo(g.pos[0], g.pos[1] + r * 1.6); x.stroke();
  }
  mtkDrawMon(x, s, f);
  if (TL.mdrag && TL.cg && (TL.cg.x || TL.cg.y)) { const k2 = tlCv.width / W; x.setTransform(k2, 0, 0, k2, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = 'source-over'; x.filter = 'none';
    x.strokeStyle = '#ff5fd2'; x.lineWidth = 1.5 / k2; x.beginPath(); if (TL.cg.x) { x.moveTo(W / 2, 0); x.lineTo(W / 2, H); } if (TL.cg.y) { x.moveTo(0, H / 2); x.lineTo(W, H / 2); } x.stroke(); x.setTransform(1, 0, 0, 1, 0, 0); }
  $('#tl-tc').textContent = tlTC(f); $('#tl-dur').textContent = tlTC(tlSeqEnd());
}
/* draw one clip exactly like the render: fit -> crop -> scale about the anchor -> rotate -> position */
/* Motion Blur effect: blur (frame px, across / down) on local frame k, from how far the keyframes move the clip until the next frame (= app.py tl_mblur_sigma) */
function tlMblur(c, k) {
  const f = tlFx(c, 'mblur'), sp = tlScaleProps(c)[0]; if (!f || !(f.a > 0) || !(c.kf.pos || c.kf[sp]) || !tlWinIn(f, k)) return null;
  const m = tlMediaOf(c), mw = m.w || tlW(), mh = m.h || tlH(), k0 = Math.min(tlW() / mw, tlH() / mh);
  const p0 = tlVal(c, 'pos', k), p1 = tlVal(c, 'pos', k + 1), s0 = tlVal(c, sp, k), s1 = tlVal(c, sp, k + 1);
  const zoom = Math.abs(s1 - s0) / 100 * k0 * Math.max(mw, mh) / 2 * 0.3, den = Math.max(0.05, k0 * Math.max(1, s0) / 100), cap = 120 * den;
  const sx = Math.min(cap, f.a * 1.2 * (Math.abs(p1[0] - p0[0]) + zoom)), sy = Math.min(cap, f.a * 1.2 * (Math.abs(p1[1] - p0[1]) + zoom));
  return sx > 0.4 || sy > 0.4 ? [sx, sy] : null;
}
/* Adjustment Layer: everything drawn so far (the tracks under it) goes through its effects, colour and blur, then back onto the monitor */
let tlAdjCv = null;
function tlDrawAdj(x, c, k, s) {
  const W0 = tlCv.width, H0 = tlCv.height; if (!tlAdjCv) tlAdjCv = document.createElement('canvas');
  if (tlAdjCv.width !== W0 || tlAdjCv.height !== H0) { tlAdjCv.width = W0; tlAdjCv.height = H0; }
  const a = tlAdjCv.getContext('2d'); a.setTransform(1, 0, 0, 1, 0, 0); a.globalAlpha = 1; a.filter = 'none'; a.globalCompositeOperation = 'copy'; a.drawImage(tlCv, 0, 0); a.globalCompositeOperation = 'source-over';
  let src = tlFxSource(c, k, tlAdjCv);
  const gr = c.p.grade, lut = gr && grLut(gr, false);
  let colF = (c.p.hue ? `hue-rotate(${c.p.hue}deg) ` : '') + (c.p.sat ? `saturate(${100 + c.p.sat}%) ` : '') + (c.p.bri ? `brightness(${100 + c.p.bri}%) ` : '') + (gr ? tlGradeFilter(c) + ' ' : '');
  if (lut) { src = lutCanvas(src, lut, colF.trim()); colF = ''; }
  if (c.p.blur > 0) colF += `blur(${(c.p.blur * s).toFixed(2)}px)`;
  x.setTransform(1, 0, 0, 1, 0, 0); x.globalCompositeOperation = 'source-over'; x.globalAlpha = clamp(tlVal(c, 'opacity', k) / 100, 0, 1); x.filter = colF.trim() || 'none';
  const g = tlGeom(c, k), z = g.Wb / tlW();          // Shake / Pulse / Wiggle, motion presets and keyframes move the adjusted picture as a whole
  if (Math.abs(z - 1) > 1e-6 || Math.abs(g.rot) > 1e-6 || Math.abs(g.pos[0] - tlW() / 2) > 1e-6 || Math.abs(g.pos[1] - tlH() / 2) > 1e-6) {
    x.save(); x.translate(g.pos[0] * s, g.pos[1] * s); x.scale(z, z); x.beginPath(); x.rect(-W0 / 2, -H0 / 2, W0, H0); x.clip(); x.rotate(g.rot * Math.PI / 180); x.drawImage(src, -W0 / 2, -H0 / 2, W0, H0); x.restore(); }
  else x.drawImage(src, 0, 0, W0, H0);
  x.filter = 'none'; x.globalAlpha = 1;
  if (c.tr && tlTrCam(c.tr.t) && c.dur >= 4) {      // a camera move on the layer: everything under it moves, the cut at its middle (= app.py atr)
    const h1 = Math.floor(c.dur / 2), out = k < h1, cp = camCv('adj'); if (cp.width !== W0 || cp.height !== H0) { cp.width = W0; cp.height = H0; }
    const g = cp.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = 'copy'; g.drawImage(tlCv, 0, 0); g.globalCompositeOperation = 'source-over';
    camDrawTo(x, cp, out ? { typ: c.tr.t, side: 'out', n: h1, j: k } : { typ: c.tr.t, side: 'in', n: c.dur - h1, j: k - h1 }, W0, H0, tlW(), tlH(), true, true); }
}
function tlAddAdj(tr0) {
  const f = tlFrame(), dur = 5 * FPS, free = tr => !TL.clips.some(c => c.track === tr && c.start < f + dur && c.start + c.dur > f);
  // above everything that is on screen here, so it really changes "everything beneath"
  const rows = tlVRows().slice().reverse(), busy = rows.filter(r => !free(r)), top = busy.length ? rows.indexOf(busy[busy.length - 1]) + 1 : 0;
  tlPush(); let tr = tr0 && free(tr0) ? tr0 : rows.slice(top).find(free);
  if (!tr) { if (rows.length >= TL_MAXV) { TL.undo.pop(); toast('No free video track above the clips here (the track limit is reached).', 'bad'); return null; } tlSetRows(rows.length + 1, tlARows().length); tr = 'V' + (rows.length + 1); }
  const c = { id: 'c' + (++TL.seq), mid: null, adj: true, track: tr, start: f, dur, in: 0, speed: 1, p: tlDefaults(), kf: {}, fx: [], audioOnly: false };
  TL.clips.push(c); TL.sel = c.id; tlChanged(); tlRTab('ec');
  toast(`<b>Adjustment Layer</b> on ${tr}. Drag effects onto it, or use Adjust / Colour in Effect Controls: it changes everything on the tracks below it, for as long as it lasts.`, 'ok'); return c;
}
/* ---- a 3D / shape / motion-graphic transition on the cut at the START of a clip: c.tr = { t, n }. It needs a clip of the same track
   ending exactly where this one starts; it plays over n frames centred on the cut (each side holds its last / first frame past the cut) */
const TL_TR_LIST = ['zoomin', 'zoomout', 'left', 'right', 'up', 'down', 'spin', 'vig', 'punch', 'zsync', 'circle', 'star', 'diamond', 'radial', 'cube', 'flip', 'squeeze', ...TR3_MG, ...TR_MANGA, ...TRX];
/* the transitions a Timeline cut can have: the camera moves (+ Punch), Zoom Punch (Sync), the shapes (+ Punch / Zoom), 3D, motion graphics, manga */
const TL_CAM_X = { zsync: 1, punch: 1 };
const tlTrOk = t => !!t && (!!TR3[t] || !!CAM_TYPES[t] || !!TL_CAM_X[t] || trParse(t).shape);
const tlTrCam = t => !!CAM_TYPES[t] || !!TL_CAM_X[t];
const tlTrName = t => TR3[t] && !trParse(t).shape ? TR3[t][0] : (TRANS_NAME[t] || t).replace(/^\S+\s/, '');
const TL_TR_DESC = { zoomin: 'zooms into the old clip; the new one grows out of the cut', zoomout: 'pulls back from the old clip; the new one lands from close up',
  left: 'a whip pan: both clips fly to the left', right: 'a whip pan: both clips fly to the right', up: 'a whip pan upwards', down: 'a whip pan downwards',
  spin: 'the old clip spins into the cut, the new one spins out of it', vig: 'the edges close in to dark while the clip pushes in, then open on the next one',
  punch: 'a quick 110% punch into the cut and back out', zsync: 'a deep zoom into the old clip, the new one snaps back out of it',
  circle: 'the new clip opens through a growing circle', star: 'the new clip opens through a growing star', diamond: 'the new clip opens through a growing diamond' };
const tlTrDesc = t => TR3[t] && !trParse(t).shape ? TR3[t][2] : (TL_TR_DESC[trParse(t).base] || '');
function tlTrOf(c, list) {
  if (!c || !c.tr || !tlTrOk(c.tr.t) || c.adj || c.text || c.audioOnly || !tlIsV(c.track)) return null;
  const A = (list || TL.clips).find(o => o.track === c.track && o !== c && !o.adj && !o.text && o.start + o.dur === c.start); if (!A || A.dur < 2 || c.dur < 2) return null;
  const n = clamp(Math.round(c.tr.n || 14), 2, Math.min(60, A.dur - A.dur % 2, c.dur - c.dur % 2)), h1 = Math.floor(n / 2);
  return { A, B: c, t: c.tr.t, n, h1, h2: n - h1, f0: c.start - h1, ez: TR3_MG.includes(c.tr.t) ? clamp(+c.tr.e || 0, 0, 100) : 0, col: c.tr.t === 'xwin' ? winSpec(c.tr.win) : (c.tr.col || TRX_RED), cam: tlTrCam(c.tr.t) };
}
const tlTrCv = {};
function tlDrawTr(x, w, f, s) {
  const cv = k => { const c = tlTrCv[k] || (tlTrCv[k] = document.createElement('canvas')); if (c.width !== tlCv.width || c.height !== tlCv.height) { c.width = tlCv.width; c.height = tlCv.height; }
    const g = c.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.filter = 'none'; g.globalCompositeOperation = 'source-over'; g.clearRect(0, 0, c.width, c.height); return [c, g]; };
  const [ca, ga] = cv('A'), [cb, gb] = cv('B'), sa = tlDrawable(w.A), sb = tlDrawable(w.B);
  const j = f - w.f0, P = trParse(w.t), CW = tlCv.width, CH = tlCv.height;
  if (w.cam) {                                       // a camera move: a hard cut, the old clip speeds into the move, the new one comes out of it
    const out = j < w.h1; if (out ? !sa : !sb) return;
    if (out) tlDrawClip(ga, w.A, clamp(f - w.A.start, 0, w.A.dur - 1), sa, s); else tlDrawClip(gb, w.B, clamp(f - w.B.start, 0, w.B.dur - 1), sb, s);
    camDrawTo(x, out ? ca : cb, out ? { typ: w.t, side: 'out', n: w.h1, j } : { typ: w.t, side: 'in', n: w.h2, j: j - w.h1 }, CW, CH, tlW(), tlH(), true, false); return; }
  if (sa) tlDrawClip(ga, w.A, clamp(f - w.A.start, 0, w.A.dur - 1), sa, s);
  if (sb) tlDrawClip(gb, w.B, clamp(f - w.B.start, 0, w.B.dur - 1), sb, s);
  let A_ = ca, B_ = cb;
  if (P.shape && (P.punch || P.zoom)) {               // + Zoom / + Punch: the two pictures move first (= app.py tl_tr_graph)
    const [za, gza] = cv('ZA'), [zb, gzb] = cv('ZB');
    camDrawTo(gza, ca, { typ: w.t, side: 'out', n: w.n, j, mid: true }, CW, CH, tlW(), tlH(), true, false);
    camDrawTo(gzb, cb, { typ: w.t, side: 'in', n: w.n, j, mid: true }, CW, CH, tlW(), tlH(), true, false); A_ = za; B_ = zb; }
  tr3Composite(x, P.shape ? P.base : w.t, j, w.n, A_, B_, CW, CH, tlW(), tlH(), w.ez, P.punch, w.col);
}
function tlTrSet(c, t) {
  if (c && c.adj && !tlTrCam(t)) { toast('On an Adjustment Layer go the camera moves (Zoom, Slides, Spin, Vignette, Zoom Punch). A shape or 3D transition needs two clips: drop it on the clip that comes in.', 'bad'); return false; }
  if (c && c.adj) { tlPush(); c.tr = { t, n: c.dur }; tlChanged();
    toast(`<b>${tlTrName(t)}</b> on the Adjustment Layer: everything under it moves. The cut point is its middle, so put the layer's middle on the cut, and trim the layer to make the move longer or shorter. + Punch is in Effect Controls.`, 'ok'); return true; }
  if (!c || c.audioOnly || !tlIsV(c.track)) { toast('A transition goes on a video clip, a picture or a text layer.', 'bad'); return false; }
  tlPush(); c.tr = { t, n: (c.tr && c.tr.n) || 14, ...(c.tr && c.tr.col ? { col: c.tr.col } : {}) }; tlChanged();
  toast(tlTrOf(c) ? `<b>${tlTrName(t)}</b> on the cut at the start of this clip. Its length, + Punch and + Zoom are in Effect Controls.`
    : `<b>${tlTrName(t)}</b> is set, but it needs a clip right before this one on the same track (touching, no gap). It will play as soon as there is one.`, tlTrOf(c) ? 'ok' : 'bad'); return true;
}
function tlAlphaOutline(ctx, src, sx, sy, sw, sh, w, h, radius, colour, opacity) {
  if (!src || radius < 1 || opacity <= 0) return;
  if (!tlStyleMaskCv) tlStyleMaskCv = document.createElement('canvas'); const mask = tlStyleMaskCv;
  if (mask.width !== w || mask.height !== h) { mask.width = w; mask.height = h; tlOutlineSrcA = new Uint8Array(w * h); tlOutlineTmp = new Uint8Array(w * h); tlOutlineDil = new Uint8Array(w * h); tlOutlineQueue = new Int32Array(Math.max(w, h)); }
  const mx = mask.getContext('2d', { willReadFrequently: true }); mx.clearRect(0, 0, w, h); mx.drawImage(src, sx, sy, sw, sh, 0, 0, w, h);
  const original = mx.getImageData(0, 0, w, h), srcA = tlOutlineSrcA, tmp = tlOutlineTmp, dil = tlOutlineDil;
  for (let i = 0, j = 3; i < srcA.length; i++, j += 4) srcA[i] = original.data[j];
  const rad = Math.min(Math.max(1, Math.round(radius)), Math.floor(Math.min(w, h) / 4)), size = rad * 2 + 1;
  const line = (input, output, length, lines, stride) => {
    const qi = tlOutlineQueue;
    for (let row = 0; row < lines; row++) { const off = row * (stride === 1 ? w : 1), step = stride === 1 ? 1 : w; let head = 0, tail = 0, added = -1;
      for (let i = 0; i < length; i++) { const end = Math.min(length - 1, i + rad);
        while (added < end) { const j = ++added, v = input[off + j * step]; while (tail > head && input[off + qi[tail - 1] * step] <= v) tail--; qi[tail++] = j; }
        while (tail > head && qi[head] < i - rad) head++;
        output[off + i * step] = input[off + qi[head] * step];
      }
    }
  };
  line(srcA, tmp, w, h, 1); line(tmp, dil, h, w, w);
  const out = mx.createImageData(w, h), cc = hexRGB(colour), strength = clamp(opacity / 100, 0, 1);
  for (let i = 0, j = 0; i < dil.length; i++, j += 4) { const a = srcA[i] === 0 ? Math.round(Math.max(0, dil[i] - srcA[i]) * strength) : 0;
    out.data[j] = cc[0]; out.data[j + 1] = cc[1]; out.data[j + 2] = cc[2]; out.data[j + 3] = a; }
  ctx.putImageData(out, 0, 0);
}
function tlDrawClip(x, c, k, src, s) {
  if (c.text) return tlDrawText(x, c, k, s);
  const m0 = tlMediaOf(c);
  const isImg = !src.videoWidth && !!src.naturalWidth, sw0 = src.videoWidth || src.naturalWidth, sh0 = src.videoHeight || src.naturalHeight;
  if (c.p.bgr && c.p.bgr.on && sw0) {        // background removal (the cached matte, same frame; a picture: its one matte frame)
    const mk = m0 && m0.id && m0.id + ':' + bgrKey(c.p.bgr);
    if (mk && !MATTE[mk]) bgrEnsure(m0, c.p.bgr);       // a saved project may not have this runtime's matte URL cached yet
    const url = bgrUrl(m0, c.p.bgr);
    if (url) { const mv = matteEl(url); if (isImg) syncMatte(mv, 0, false, 1); else syncMatte(mv, src.currentTime, TL.playing, src.playbackRate);
      if (mv.readyState >= 2) { const w = Math.min(960, sw0), h = Math.max(2, Math.round(w * sh0 / sw0));
        if (!mv.seeking && (isImg || Math.abs(mv.currentTime - src.currentTime) <= 0.1))
          src = bgrCompose(w, h, (cx, el) => cx.drawImage(el, 0, 0, w, h), src, mv, c.p.bgr, w / (m0.w || w), cx => tlBgDraw(cx, c.p.bgr, w, h)); } }
  }
  const posterize = tlFx(c, 'posterize'), pr = tlEls.get(c.id);
  if (posterize && pr) {                                                   // hold the sampled picture only; the media element keeps its own clock and continuous audio
    const sample = Math.floor(k * posterize.fps / FPS), sig = JSON.stringify([c.p.bgr, c.fx || []]);
    const sw = src.videoWidth || src.naturalWidth || src.width, sh = src.videoHeight || src.naturalHeight || src.height;
    const scale = Math.min(1, 960 / Math.max(1, sw)), pw = Math.max(2, Math.round(sw * scale)), ph = Math.max(2, Math.round(sh * scale));
    if (!pr.ptCanvas || pr.ptCanvas.width !== pw || pr.ptCanvas.height !== ph) { pr.ptCanvas = document.createElement('canvas'); pr.ptCanvas.width = pw; pr.ptCanvas.height = ph; pr.ptFrame = -1; }
    if (pr.ptFrame !== sample || pr.ptSig !== sig) { const pc = pr.ptCanvas.getContext('2d'); pc.clearRect(0, 0, pw, ph); pc.drawImage(src, 0, 0, pw, ph); pr.ptFrame = sample; pr.ptSig = sig; }
    src = pr.ptCanvas; k = Math.floor(sample * FPS / posterize.fps);
  } else if (pr) { pr.ptFrame = -1; pr.ptSig = ''; }
  src = tlFxSource(c, k, src);                                           // Effects Library (picture effects, on the clip's own frame)
  const maskView = !!(c.p.bgr && c.p.bgr.on && c.p.bgr.mask);            // Preview Mask shows the plain matte
  const gr = maskView ? null : c.p.grade, lut = gr && grLut(gr, false);          // (curves, HSL secondary and the imported LUT: one LUT)
  let colF = maskView ? '' : (c.p.hue ? `hue-rotate(${c.p.hue}deg) ` : '') + (c.p.sat ? `saturate(${100 + c.p.sat}%) ` : '') + (c.p.bri ? `brightness(${100 + c.p.bri}%) ` : '') + (gr ? tlGradeFilter(c) + ' ' : '');
  if (lut) { src = lutCanvas(src, lut, colF.trim()); colF = ''; }  // the LUT comes after the other colour steps (= the render)
  const g = tlGeom(c, k), p = c.p, a = g.rot * Math.PI / 180;
  const sw = src.videoWidth || src.naturalWidth || src.width || g.mw, sh = src.videoHeight || src.naturalHeight || src.height || g.mh;
  const fx = sw / g.mw, fy = sh / g.mh;                      // (element pixels vs media size)
  let SX = g.sx * fx, SY = g.sy * fy, SW = g.sw * fx, SH = g.sh * fy;
  const st = maskView ? null : c.p.st;
  if (st && (st.ow > 0 || st.rad > 0) && SW > 1 && SH > 1) {             // Clip Style: rounded corners + outline, on the cropped picture (= the render)
    const k2 = Math.min(1, 1280 / SW), W0 = Math.max(2, Math.round(SW * k2)), H0 = Math.max(2, Math.round(SH * k2));
    if (!tlStyleCv) tlStyleCv = document.createElement('canvas');
    const cv = tlStyleCv; cv.width = W0; cv.height = H0; const q = cv.getContext('2d'), mn = Math.min(W0, H0);       // (setting the size also wipes it)
    const cutout = !!(c.p.bgr && c.p.bgr.on && (c.p.bgr.bg || 'transparent') === 'transparent');
    const r = c.p.bgr && c.p.bgr.on ? 0 : st.rad / 100 * mn, ow = st.ow / 100 * mn;
    if (!cutout) { q.beginPath(); q.roundRect ? q.roundRect(0, 0, W0, H0, r) : q.rect(0, 0, W0, H0); q.clip(); }
    if (ow > 0.3 && cutout && st.oo > 0) tlAlphaOutline(q, src, SX, SY, SW, SH, W0, H0, ow, st.oc, st.oo);
    q.filter = colF.trim() || 'none'; q.drawImage(src, SX, SY, SW, SH, 0, 0, W0, H0); q.filter = 'none';
    if (ow > 0.3 && !cutout) { q.globalAlpha = clamp(st.oo / 100, 0, 1); q.lineWidth = 2 * ow; q.strokeStyle = st.oc; q.beginPath(); q.roundRect ? q.roundRect(0, 0, W0, H0, r) : q.rect(0, 0, W0, H0); q.stroke(); q.globalAlpha = 1; }
    src = cv; SX = SY = 0; SW = W0; SH = H0; colF = '';
  }
  const fl = [];
  if (p.blur > 0) fl.push(`blur(${(p.blur * s).toFixed(2)}px)`);
  if (colF.trim()) fl.push(colF.trim());
  if (mbDraw(x, c, k, (y, kk, wt) => {               // moving with Motion Blur: K placements at sub-frame moments (= the render)
    const gk = tlGeom(c, kk); if (!(gk.Wb > 0.5 && gk.Hb > 0.5)) return;
    y.setTransform(s, 0, 0, s, 0, 0); y.translate(gk.pos[0], gk.pos[1]); y.rotate(gk.rot * Math.PI / 180);
    y.globalAlpha = clamp(gk.op / 100, 0, 1) * wt; y.globalCompositeOperation = 'lighter'; y.filter = fl.length ? fl.join(' ') : 'none'; y.imageSmoothingQuality = 'high';
    y.drawImage(src, SX, SY, SW, SH, (gk.x0 - gk.ax) * gk.Wb, (gk.y0 - gk.ay) * gk.Hb, (gk.x1 - gk.x0) * gk.Wb, (gk.y1 - gk.y0) * gk.Hb); })) return;
  x.setTransform(s, 0, 0, s, 0, 0); x.translate(g.pos[0], g.pos[1]); x.rotate(a);
  x.globalAlpha = clamp(g.op / 100, 0, 1); x.globalCompositeOperation = tlBlendOp(p.blend);
  x.filter = fl.length ? fl.join(' ') : 'none';
  x.imageSmoothingQuality = 'high';
  const mb = null;                                   // (the old smear: Motion Blur is sampled now, above)
  if (st && st.so > 0 && !mb) { const sa = st.sa * Math.PI / 180, cc = hexRGB(st.sc);       // drop shadow / glow: follows the clip's own shape
    x.shadowColor = `rgba(${cc[0]},${cc[1]},${cc[2]},${st.so / 100})`; x.shadowBlur = st.sb * s; x.shadowOffsetX = Math.round(-Math.cos(sa) * st.sd) * s; x.shadowOffsetY = Math.round(Math.sin(sa) * st.sd) * s; }
  if (g.Wb > 0.5 && g.Hb > 0.5) {
    if (mb && p.blend === 'normal' && g.op >= 99.9) {     // motion blur: the same smear as the render (gblur across / down), as 9 stacked copies
      const ca = Math.cos(-a), sa = Math.sin(-a), N = clamp(Math.round(Math.max(mb[0], mb[1]) * 0.9), 9, 27);
      if (Math.min(mb[0], mb[1]) > 0.5 * Math.max(mb[0], mb[1])) {       // a zoom: soft all round
        x.filter = (fl.length ? fl.join(' ') + ' ' : '') + `blur(${((mb[0] + mb[1]) / 2 * s).toFixed(2)}px)`;
        x.drawImage(src, SX, SY, SW, SH, (g.x0 - g.ax) * g.Wb, (g.y0 - g.ay) * g.Hb, (g.x1 - g.x0) * g.Wb, (g.y1 - g.y0) * g.Hb);
      } else for (let i = 0; i < N; i++) { const q = (i / (N - 1) - 0.5) * 3.4, ox = q * mb[0], oy = q * mb[1];
        x.globalAlpha = 1 / (i + 1);
        x.drawImage(src, SX, SY, SW, SH, (g.x0 - g.ax) * g.Wb + ox * ca - oy * sa, (g.y0 - g.ay) * g.Hb + ox * sa + oy * ca, (g.x1 - g.x0) * g.Wb, (g.y1 - g.y0) * g.Hb); }
    } else x.drawImage(src, SX, SY, SW, SH, (g.x0 - g.ax) * g.Wb, (g.y0 - g.ay) * g.Hb, (g.x1 - g.x0) * g.Wb, (g.y1 - g.y0) * g.Hb);
  }
  x.filter = 'none'; x.globalAlpha = 1; x.globalCompositeOperation = 'source-over'; x.shadowColor = 'transparent'; x.shadowBlur = 0; x.shadowOffsetX = x.shadowOffsetY = 0;
}
let tlStyleCv = null, tlStyleOutlineCv = null, tlStyleMaskCv = null;
let tlOutlineSrcA = new Uint8Array(0), tlOutlineTmp = new Uint8Array(0), tlOutlineDil = new Uint8Array(0), tlOutlineQueue = new Int32Array(0);
const TL_ST0 = () => ({ ow: 0, oc: '#ffffff', oo: 100, rad: 0, sd: 14, sa: 135, sb: 24, so: 0, sc: '#000000' });
const TL_ST_PRE = { webcam: { ow: 2.5, oc: '#ffffff', rad: 9, sd: 14, sa: 135, sb: 26, so: 55, sc: '#000000' }, shadow: { ow: 0, rad: 0, sd: 16, sa: 135, sb: 30, so: 60, sc: '#000000' },
  glow: { ow: 0, rad: 0, sd: 0, sa: 135, sb: 46, so: 90, sc: '#7df0c8' }, sticker: { ow: 3.5, oc: '#ffffff', rad: 0, sd: 8, sa: 135, sb: 0, so: 70, sc: '#000000' }, round: { ow: 0, rad: 50, sd: 14, sa: 135, sb: 24, so: 0, sc: '#000000' } };
/* drag a clip around in the monitor (Position, keyframe-aware) */
tlCv.addEventListener('pointerdown', e => {
  if (e.button !== 0) return;
  const r = tlCv.getBoundingClientRect(), W = tlW(), fx = (e.clientX - r.left) / r.width * W, fy = (e.clientY - r.top) / r.height * tlH(), f = tlFrame();
  const inside = c => { const q = tlQuad(c, f - c.start); let ins = false; for (let i = 0, j = 3; i < 4; j = i++) if ((q[i][1] > fy) !== (q[j][1] > fy) && fx < (q[j][0] - q[i][0]) * (fy - q[i][1]) / (q[j][1] - q[i][1]) + q[i][0]) ins = !ins; return ins; };
  if (TL.pickKey) {                    // Green Screen eyedropper: the colour of the clip itself under the pointer (with the key switched off for a moment)
    const kc = TL.clips.find(q => q.id === TL.pickKey.id), ke = kc && (kc.fx || [])[TL.pickKey.i]; TL.pickKey = null; tlCv.classList.remove('picking');
    if (ke && ke.t === 'gkey') { const was = ke.on; ke.on = false; tlDrawMonitor();
      const px = tlX.getImageData(clamp(Math.round((e.clientX - r.left) / r.width * tlCv.width), 0, tlCv.width - 1), clamp(Math.round((e.clientY - r.top) / r.height * tlCv.height), 0, tlCv.height - 1), 1, 1).data;
      ke.on = was; tlPush(); ke.col = '#' + [px[0], px[1], px[2]].map(v => v.toString(16).padStart(2, '0')).join(''); ke.on = true; $('#tl-afx').dataset.sig = ''; tlChanged();
      toast(`<b>Green Screen:</b> removing <span style="display:inline-block;width:12px;height:12px;border-radius:3px;vertical-align:-1px;background:${ke.col};border:1px solid #fff8"></span> ${ke.col}. Raise Threshold if some of the background is still there.`, 'ok'); }
    else { $('#tl-afx').dataset.sig = ''; tlPaintFx(); }
    return; }
  const act = TL.clips.filter(c => tlIsV(c.track) && !c.adj && !tlHidden(c.track) && f >= c.start && f < c.start + c.dur);
  let c = tlSelClip(); if (!(c && act.includes(c) && inside(c))) c = act.sort((a, b) => TL_ROWS.indexOf(a.track) - TL_ROWS.indexOf(b.track)).find(inside) || null;
  if (!c) return;
  if (TL.sel !== c.id) { TL.sel = c.id; tlChanged(); }
  tlPush(); tlCv.setPointerCapture(e.pointerId);
  TL.mdrag = { c, fx, fy, pos0: tlVal(c, 'pos', tlLocal(c)).slice() };
});
tlCv.addEventListener('pointermove', e => {
  const d = TL.mdrag; if (!d) return;
  const r = tlCv.getBoundingClientRect(), fx = (e.clientX - r.left) / r.width * tlW(), fy = (e.clientY - r.top) / r.height * tlH();
  let dx = fx - d.fx, dy = fy - d.fy; if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
  let nx = d.pos0[0] + dx, ny = d.pos0[1] + dy; TL.cg = { x: false, y: false };
  if (TL.snap && !e.altKey) { const tol = 9 * tlW() / r.width;          // Snap ON: the picture clicks onto the centre of the frame (pink guide lines)
    if (Math.abs(nx - tlW() / 2) < tol) { nx = tlW() / 2; TL.cg.x = true; } if (Math.abs(ny - tlH() / 2) < tol) { ny = tlH() / 2; TL.cg.y = true; } }
  tlSet(d.c, 'pos', [Math.round(nx * 10) / 10, Math.round(ny * 10) / 10]); tlPaintFx(); TL.dirtyTL = true;
});
tlCv.addEventListener('pointerup', () => { TL.mdrag = null; TL.cg = null; TL.dirtyTL = true; });

