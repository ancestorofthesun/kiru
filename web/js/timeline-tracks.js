/* ---------------------------------------------------------------- the timeline */
const tlArea = $('#tl-area'), tlT = $('#tl-tcv'), tlTX = tlT.getContext('2d');
/* y range of every track row. A few tracks always fill the panel; many tracks get slim rows, and when even those do not fit the rows scroll
   (TL.view.yb = how far up from the bottom, so V1 and the sound stay in view while tracks are added). */
function tlRowsMax() { const h = tlArea.clientHeight - TL_RULER - 2; return Math.max(0, TL_ROWS.reduce((a, tr) => a + Math.round(TL_RH[tr] * tlRowK()), TL_GAP) - h); }
function tlRowK() { return clamp((tlArea.clientHeight - TL_RULER - TL_GAP - 2) / TL_ROWS.reduce((a, tr) => a + TL_RH[tr], 0), 26 / 54, 1.6); }
function tlRowsScroll(d) { TL.view.yb = clamp((TL.view.yb || 0) + d, 0, tlRowsMax()); TL.dirtyTL = true; }
function tlRows() {
  const out = {}, k = tlRowK(), mx = tlRowsMax(); TL.view.yb = clamp(TL.view.yb || 0, 0, mx); let y = TL_RULER - (mx - TL.view.yb);
  for (const tr of TL_ROWS) { if (tr === 'A1') y += TL_GAP; const h = Math.round(TL_RH[tr] * k); out[tr] = [y, y + h]; y += h; }
  return out;
}
const tlXof = f => TL_HDR + (f / FPS - TL.view.x0) * TL.view.pps;
const tlFof = x => ((x - TL_HDR) / TL.view.pps + TL.view.x0) * FPS;
function tlRowAt(y) { if (y < TL_RULER) return null; const R = tlRows(); return TL_ROWS.find(tr => y >= R[tr][0] && y < R[tr][1]) || null; }
function tlClipAt(x, y) { const tr = tlRowAt(y); if (!tr) return null; const f = tlFof(x); return TL.clips.find(c => c.track === tr && f >= c.start && f < c.start + c.dur) || null; }
const tlSeqLen = () => Math.max(tlSeqEnd() / FPS, 10);
function tlScrollMax() { return Math.max(0, tlSeqLen() + 20 - (tlArea.clientWidth - TL_HDR) / TL.view.pps); }
function tlSetZoom(pps, anchorX) {
  const v = TL.view, ax = anchorX == null ? (tlArea.clientWidth - TL_HDR) / 2 + TL_HDR : anchorX, tAt = (ax - TL_HDR) / v.pps + v.x0;
  v.pps = clamp(pps, 4, 900); v.x0 = clamp(tAt - (ax - TL_HDR) / v.pps, 0, tlScrollMax());
  $('#tl-zoom').value = Math.round(Math.log(v.pps / 4) / Math.log(900 / 4) * 1000); TL.dirtyTL = true;
}
function tlFit() { const w = tlArea.clientWidth - TL_HDR - 20; TL.view.x0 = 0; tlSetZoom(w / Math.max(5, tlSeqEnd() / FPS + 1), TL_HDR); TL.view.x0 = 0; }
let tlThumbCache = {};
function tlDrawTimeline() {
  const dpr = window.devicePixelRatio || 1, w = tlArea.clientWidth, h = tlArea.clientHeight;
  if (tlT.width !== Math.round(w * dpr) || tlT.height !== Math.round(h * dpr)) { tlT.width = Math.round(w * dpr); tlT.height = Math.round(h * dpr); }
  const x = tlTX; x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, w, h);
  x.fillStyle = 'rgba(0,0,0,.16)'; x.fillRect(0, 0, w, h);
  const R = tlRows(), v = TL.view, fps = FPS;
  // track lanes
  x.save(); x.beginPath(); x.rect(0, TL_RULER, w, h - TL_RULER); x.clip();
  for (const tr of TL_ROWS) {
    const [y0, y1] = R[tr];
    x.fillStyle = tlIsV(tr) ? 'rgba(255,255,255,.04)' : 'rgba(110,240,208,.045)'; x.fillRect(TL_HDR, y0, w - TL_HDR, y1 - y0 - 1);
    x.fillStyle = 'rgba(255,255,255,.06)'; x.beginPath(); x.roundRect(6, y0 + 2, TL_HDR - 12, y1 - y0 - 5, 9); x.fill();
    const off = (TL.tracks[tr] || {}).off, solo = !!tlTrk(tr).solo, dim = tlDim(tr);
    x.fillStyle = dim ? '#5b5d66' : '#d6d7db'; x.font = '600 13px ' + getComputedStyle(document.body).fontFamily; x.textBaseline = 'middle';
    x.fillText(tr, 14, (y0 + y1) / 2);
    x.font = '14px system-ui'; x.fillStyle = off ? '#e05a5a' : '#8b8d96';
    kiDraw(x, tlIsV(tr) ? (off ? 'eyeoff' : 'eye') : (off ? 'mute' : 'volume'), 44, (y0 + y1) / 2 - 8, 16, off ? '#e05a5a' : '#8b8d96');
    // Solo (headphones): a small pill, mint when on
    { const cy = (y0 + y1) / 2; x.fillStyle = solo ? '#6ef0d0' : 'rgba(255,255,255,.07)'; x.beginPath(); x.roundRect(66, cy - 10, 22, 20, 6); x.fill();
      x.strokeStyle = solo ? '#04140f' : '#9a9ca6'; x.lineWidth = 1.6; x.lineCap = 'round'; x.beginPath(); x.arc(77, cy + 1, 5.5, Math.PI, 0); x.stroke();
      x.fillStyle = solo ? '#04140f' : '#9a9ca6'; x.beginPath(); x.roundRect(70, cy + 0.5, 3.2, 5.5, 1.4); x.fill(); x.beginPath(); x.roundRect(80.8, cy + 0.5, 3.2, 5.5, 1.4); x.fill(); }
  }
  x.restore();
  x.save(); x.beginPath(); x.rect(TL_HDR, 0, w - TL_HDR, h); x.clip();
  // ruler: ticks + timecodes
  x.fillStyle = 'rgba(255,255,255,.035)'; x.fillRect(TL_HDR, 0, w - TL_HDR, TL_RULER);
  const steps = [1 / fps, 2 / fps, 5 / fps, 10 / fps, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300];
  const major = steps.find(s => s * v.pps >= 90) || 600, minor = steps.slice().reverse().find(s => s * v.pps >= 10 && s < major) || major / 5;
  x.strokeStyle = 'rgba(255,255,255,.16)'; x.fillStyle = '#8f8da6'; x.font = '11px ' + getComputedStyle(document.body).getPropertyValue('--mono'); x.textBaseline = 'top'; x.lineWidth = 1;
  const t0 = Math.floor(v.x0 / minor) * minor, t1 = v.x0 + (w - TL_HDR) / v.pps;
  x.beginPath();
  for (let t = t0; t <= t1 + minor; t += minor) {
    const X = Math.round(TL_HDR + (t - v.x0) * v.pps) + .5, isMaj = Math.abs(t / major - Math.round(t / major)) < 1e-6;
    x.moveTo(X, isMaj ? 10 : 19); x.lineTo(X, TL_RULER);
    if (isMaj) x.fillText(tlTC(Math.round(t * fps)), X + 4, 3);
  }
  x.stroke();
  if (TL.markIn != null || TL.markOut != null) {       // In / Out range (I / O, X clears)
    const a = TL.markIn != null ? TL.markIn : 0, b = TL.markOut != null ? TL.markOut : tlSeqEnd(), Xa = tlXof(a), Xb = tlXof(b);
    x.fillStyle = `rgba(${ACC_RGB},.14)`; x.fillRect(Xa, 0, Math.max(1, Xb - Xa), TL_RULER); x.fillStyle = `rgba(${ACC_RGB},.045)`; x.fillRect(Xa, TL_RULER, Math.max(1, Xb - Xa), h - TL_RULER);
    x.fillStyle = ACC; if (TL.markIn != null) { x.fillRect(Xa, 0, 2, TL_RULER); x.fillRect(Xa, 0, 7, 2); x.fillRect(Xa, TL_RULER - 2, 7, 2); }
    if (TL.markOut != null) { x.fillRect(Xb - 2, 0, 2, TL_RULER); x.fillRect(Xb - 7, 0, 7, 2); x.fillRect(Xb - 7, TL_RULER - 2, 7, 2); }
  }
  // markers (yours: yellow diamonds) + beat markers (cyan ticks)
  for (const b of TL.beats) { const X = TL_HDR + (b - v.x0) * v.pps; if (X < TL_HDR - 2 || X > w + 2) continue; x.fillStyle = '#7fb2ff'; x.fillRect(X - .5, 17, 1.5, TL_RULER - 17); }
  for (const mk of TL.markers) {
    const X = tlXof(mk); if (X < TL_HDR - 6 || X > w + 6) continue;
    x.fillStyle = ACC; x.beginPath(); x.moveTo(X, 12); x.lineTo(X + 5, 17); x.lineTo(X, 22); x.lineTo(X - 5, 17); x.closePath(); x.fill();
    x.strokeStyle = `rgba(${ACC_RGB},.25)`; x.beginPath(); x.moveTo(X + .5, TL_RULER); x.lineTo(X + .5, h); x.stroke();
  }
  // clips
  x.save(); x.beginPath(); x.rect(TL_HDR, TL_RULER, w - TL_HDR, h - TL_RULER); x.clip();
  for (const c of TL.clips) {
    if (!R[c.track] || R[c.track][1] < TL_RULER || R[c.track][0] > h) continue;
    const m = tlMediaOf(c), [y0, y1] = R[c.track], X0 = tlXof(c.start), X1 = tlXof(c.start + c.dur);
    if (X1 < TL_HDR || X0 > w) continue;
    const sel = c.id === TL.sel, kind = c.audioOnly && m.kind !== 'audio' ? 'audio' : m.kind;
    x.fillStyle = m.status === 'missing' ? '#5a1f27' : TL_KCOL[kind] || '#555'; x.globalAlpha = tlDim(c.track) ? 0.35 : 1;
    x.beginPath(); x.roundRect(X0 + 0.5, y0 + 3, Math.max(2, X1 - X0 - 1), y1 - y0 - 7, 9); x.fill();
    if (m.status === 'missing') { x.save(); x.strokeStyle = '#ff5d6c'; x.lineWidth = 2.5; x.beginPath(); x.roundRect(X0 + 1.5, y0 + 4, Math.max(2, X1 - X0 - 3), y1 - y0 - 9, 8); x.stroke(); x.restore(); }
    x.save(); x.beginPath(); x.roundRect(X0 + 0.5, y0 + 3, Math.max(2, X1 - X0 - 1), y1 - y0 - 7, 9); x.clip();
    if (kind !== 'audio' && m.thumbImg && m.thumbImg.complete && m.thumbImg.naturalWidth && X1 - X0 > 50) {
      const th = y1 - y0 - 7, tw = th * m.thumbImg.naturalWidth / m.thumbImg.naturalHeight;
      x.globalAlpha *= 0.85; x.drawImage(m.thumbImg, X0 + 1, y0 + 3, tw, th); x.globalAlpha = tlDim(c.track) ? 0.35 : 1;
    }
    if (kind === 'audio' && !m.peaks && m.kind !== 'audio' && m.audio && m.id && !m.peaksReq) {    // a video's sound: fetch its waveform once
      m.peaksReq = true;
      fetch(`/api/clip/${m.id}/peaks`).then(r => r.ok ? r.json() : null).then(j => { if (j) { m.peaks = j.peaks; m.peakRate = j.peakRate; TL.dirtyTL = true; } }).catch(() => {});
    }
    if (kind === 'audio' && m.peaks) {                  // waveform (the part of the file this clip plays), peaks are 0-99
      x.fillStyle = 'rgba(8,30,18,.55)'; const top = y0 + 20, bot = y1 - 6, mid = (top + bot) / 2, amp = (bot - top) / 2;
      if (v.pps * c.speed > m.peakRate * 2 && m.peakRate < 90 && m.id && !m.pkHi && !m.pkHiReq) {      // zoomed in past what the small waveform can show: fetch the full one, once
        m.pkHiReq = true; fetch(m.kind === 'audio' ? `/api/audio/${m.id}/peaks` : `/api/clip/${m.id}/peaks?full=1`).then(r => r.ok ? r.json() : null).then(j => { if (j && j.peaks) { m.pkHi = j.peaks; m.pkHiRate = j.peakRate; TL.dirtyTL = true; } }).catch(() => {}); }
      const useHi = m.pkHi && v.pps * c.speed > m.peakRate * 2, PK = useHi ? m.pkHi : m.peaks, PR = useHi ? m.pkHiRate : m.peakRate, dk = tlDuckSpans(c);
      for (let X = Math.max(X0, TL_HDR); X < Math.min(X1, w); X += 2) {
        const st = c.in + ((X - X0) / v.pps) * c.speed, i0 = Math.floor(st * PR), i1 = Math.max(i0 + 1, Math.floor((st + 2 / v.pps * c.speed) * PR));
        let pk = 0; for (let i = i0; i < i1 && i < PK.length; i++) pk = Math.max(pk, PK[i]);
        const hh = c.p.mute ? 0.5 : Math.max(0.5, pk / 99 * amp * tlVal(c, 'volume', Math.round((X - X0) / v.pps * FPS)) / 100 * tlFadeGain(c, (X - X0) / v.pps) * (dk ? tlDuckAt(dk, tlFof(X)) : 1));
        x.fillRect(X, mid - Math.min(amp, hh), 1.5, Math.min(amp, hh) * 2);
      }
    }
    if (kind === 'audio') { const dk = tlDuckSpans(c); if (dk && !c.p.mute) for (const [a, b] of dk) { const xa = Math.max(X0, tlXof(a)), xb = Math.min(X1, tlXof(b)); if (xb - xa < 2) continue;
      x.fillStyle = 'rgba(0,0,0,.20)'; x.fillRect(xa, y0 + 3, xb - xa, y1 - y0 - 7);
      if (xb - xa > 46) { x.fillStyle = 'rgba(255,255,255,.72)'; x.font = '600 9.5px Inter, system-ui, sans-serif'; x.textBaseline = 'alphabetic'; x.fillText(T('DUCKED'), xa + 5, y1 - 8); } } }
    if (kind === 'audio' && (m.audio || m.kind === 'audio')) tlDrawFades(x, c, X0, X1, y0, y1);
    if (c.tr && tlTrOk(c.tr.t) && !c.adj) { const w = tlTrOf(c), n = w ? w.n : c.tr.n, pf = TL.view.pps / FPS, xa = X0 - Math.floor(n / 2) * pf, xb = X0 + (n - Math.floor(n / 2)) * pf, ym = (y0 + y1) / 2;   // the transition: a bow tie over the cut
      x.save(); x.globalAlpha = w ? 1 : 0.45; x.fillStyle = 'rgba(94,234,212,.30)'; x.strokeStyle = 'rgba(94,234,212,.95)'; x.lineWidth = 1.3;
      x.beginPath(); x.moveTo(xa, y0 + 3); x.lineTo(xb, y1 - 3); x.lineTo(xb, y0 + 3); x.lineTo(xa, y1 - 3); x.closePath(); x.fill(); x.stroke();
      if (xb - xa > 60) { x.fillStyle = '#eafffb'; x.font = '600 10.5px Inter, system-ui, sans-serif'; x.textAlign = 'center'; x.fillText(tlTrName(c.tr.t), X0, ym + 3.5); x.textAlign = 'left'; }
      x.restore(); }
    if (m.kind === 'text') {                            // In / Out zones + the loop sign
      const [din, dout] = txaDurs(c.anim, c.dur / FPS);
      x.fillStyle = 'rgba(255,255,255,.16)';
      if (din) x.fillRect(X0, y0 + 3, din * v.pps, y1 - y0 - 7);
      if (dout) x.fillRect(X1 - dout * v.pps, y0 + 3, dout * v.pps, y1 - y0 - 7);
    }
    const thin = y1 - y0 < 30, fs = thin ? clamp(Math.round((y1 - y0 - 7) * 0.72), 7, 12) : 12;        // (many tracks: thin rows get one small, centred label)
    x.fillStyle = '#fff'; x.font = `600 ${fs}px ` + getComputedStyle(document.body).fontFamily; x.textBaseline = thin ? 'middle' : 'top';
    const tag = (tlCurveOn(c) ? '  · speed graph' : c.speed !== 1 ? ` ${Math.round(c.speed * 100)}%` : '') + (Object.keys(c.kf).length || c.p.blur || c.p.hue || c.p.sat || c.p.bri || c.p.blend !== 'normal' ? '  fx' : '') +
      (c.anim ? ['in', 'loop', 'out'].map(sl => c.anim[sl].type !== 'none' ? '  ' + txaName(sl, c.anim[sl].type) : '').join('') : '') +
      (c.p.mute && (m.audio || m.kind === 'audio') ? '  · muted' : c.p.volume !== 100 && (m.audio || m.kind === 'audio') && !c.kf.volume ? `  · vol ${Math.round(c.p.volume)}%` : '');
    if (X1 - Math.max(X0, TL_HDR) > 34) x.fillText((m.kind === 'text' ? 'T  ' : '') + m.name + tag, Math.max(X0, TL_HDR) + 6 + (kind !== 'audio' && m.thumbImg && X1 - X0 > 50 ? (y1 - y0) * 1.2 : 0), thin ? (y0 + y1) / 2 : y0 + 7);
    x.textBaseline = 'top';
    if (c.lk && !thin && X1 - X0 > 30) { const cx = Math.max(X0, TL_HDR) + 10, cy = y1 - 13;                 // the chain: this clip is linked with its sound / picture
      x.save(); x.fillStyle = 'rgba(8,8,16,.62)'; x.beginPath(); x.roundRect(cx - 7, cy - 6, 20, 12, 6); x.fill(); x.strokeStyle = '#fff'; x.lineWidth = 1.5;
      x.beginPath(); x.roundRect(cx - 4, cy - 2.5, 8, 5, 2.5); x.stroke(); x.beginPath(); x.roundRect(cx + 2, cy - 2.5, 8, 5, 2.5); x.stroke(); x.restore(); }
    { const nfx = (c.fx || []).filter(e => e.on !== false).length;                 // effects badge
      if (nfx && !thin && X1 - X0 > 34) { const bx = Math.min(X1, w) - 30, by = y0 + 6; x.fillStyle = 'rgba(8,8,16,.72)'; x.beginPath(); x.roundRect(bx, by, 25, 15, 7); x.fill();
        x.fillStyle = ACC; x.font = '700 10px ' + getComputedStyle(document.body).fontFamily; x.textBaseline = 'top'; x.fillText('✦' + nfx, bx + 4, by + 2.5); } }
    // keyframe diamonds
    const ks = new Set(); for (const p in c.kf) for (const e of c.kf[p]) ks.add(e[0]);
    x.fillStyle = sel ? ACC : '#ffffff';
    let kX = -99; if (!thin || sel) for (const kk of ks) {
      const X = tlXof(c.start + kk) + v.pps / FPS / 2, Y = y1 - (thin ? 7 : 11); if (X - kX < 3) continue; kX = X;
      x.beginPath(); x.moveTo(X, Y - 4); x.lineTo(X + 4, Y); x.lineTo(X, Y + 4); x.lineTo(X - 4, Y); x.closePath(); x.fill();
    }
    x.restore(); x.globalAlpha = 1;
    if (sel || TL.fxOver === c.id) { x.strokeStyle = ACC; x.lineWidth = TL.fxOver === c.id ? 3 : 2; x.beginPath(); x.roundRect(X0 + 1, y0 + 3.5, Math.max(2, X1 - X0 - 2), y1 - y0 - 8, 8.5); x.stroke(); }
  }
  x.restore();
  if (!TL.clips.length && !TL.ghost) {            // nothing on the tracks yet: say what to do
    const cx = TL_HDR + (w - TL_HDR) / 2, cy = TL_RULER + (h - TL_RULER) / 2; x.save(); x.textAlign = 'center'; x.textBaseline = 'middle';
    const bw = Math.min(520, w - TL_HDR - 40), bh = Math.min(96, h - TL_RULER - 16);
    if (bw > 220 && bh > 50) { x.setLineDash([7, 6]); x.strokeStyle = 'rgba(255,255,255,.16)'; x.lineWidth = 1.5; x.beginPath(); x.roundRect ? x.roundRect(cx - bw / 2, cy - bh / 2, bw, bh, 14) : x.rect(cx - bw / 2, cy - bh / 2, bw, bh); x.stroke(); x.setLineDash([]);
      x.fillStyle = 'rgba(255,255,255,.82)'; x.font = '600 17px Poppins, Segoe UI, system-ui, sans-serif'; x.fillText(T('Drop your media here to start'), cx, cy - 11);
      x.fillStyle = 'rgba(255,255,255,.45)'; x.font = '12.5px Poppins, Segoe UI, system-ui, sans-serif'; x.fillText(TL.media.length ? T('Drag a clip from the Project bin onto a track, or double-click it there') : 'Drop videos, music or pictures on the tracks, or click  \uFF0B Import  in the Project bin', cx, cy + 15); }
    x.restore(); }
  // drop ghost / snap line / razor line
  if (TL.ghost) { const [y0, y1] = R[TL.ghost.tr]; x.fillStyle = `rgba(${ACC_RGB},.35)`; x.strokeStyle = ACC; const X0 = tlXof(TL.ghost.s), X1 = tlXof(TL.ghost.s + TL.ghost.d);
    x.fillRect(X0, y0 + 3, X1 - X0, y1 - y0 - 7); x.strokeRect(X0 + .5, y0 + 3.5, X1 - X0 - 1, y1 - y0 - 8); }
  if (TL.snapAt != null) { const X = tlXof(TL.snapAt); x.strokeStyle = '#4dd2ff'; x.lineWidth = 1; x.setLineDash([4, 3]); x.beginPath(); x.moveTo(X + .5, TL_RULER); x.lineTo(X + .5, h); x.stroke(); x.setLineDash([]); }
  if (TL.tool === 'razor' && TL.hoverX != null && TL.hoverRow) {
    const c = tlClipAt(TL.hoverX, TL.hoverY);
    if (c) { const f = tlRazorFrame(c, TL.hoverX), X = tlXof(f), [y0, y1] = R[c.track]; x.strokeStyle = '#ff5a5a'; x.lineWidth = 2; x.beginPath(); x.moveTo(X, y0 + 2); x.lineTo(X, y1 - 3); x.stroke(); }
  }
  // playhead
  const PX = tlXof(TL.t * FPS);
  x.strokeStyle = ACC; x.lineWidth = 1.5; x.beginPath(); x.moveTo(PX, 0); x.lineTo(PX, h); x.stroke();
  x.fillStyle = ACC; x.beginPath(); x.moveTo(PX - 7, 0); x.lineTo(PX + 7, 0); x.lineTo(PX + 7, 9); x.lineTo(PX, 16); x.lineTo(PX - 7, 9); x.closePath(); x.fill();
  x.restore();
  // more tracks than fit: where you are, on the right edge (drag it, or scroll over the track names)
  { const mx = tlRowsMax(); if (mx > 0) { const H = h - TL_RULER, bh = Math.max(24, H * H / (H + mx)), by = TL_RULER + (H - bh) * (1 - (v.yb || 0) / mx); x.fillStyle = 'rgba(255,255,255,.28)'; x.beginPath(); x.roundRect(w - 8, by + 1, 6, bh - 2, 3); x.fill(); } }
  // scrollbar
  const total = tlSeqLen() + 20, vis = (w - TL_HDR) / v.pps, sb = $('#tl-hscroll'), th = $('#tl-hthumb'), sw = sb.clientWidth;
  const tw = Math.max(30, sw * Math.min(1, vis / total)); th.style.width = tw + 'px'; th.style.left = (sw - tw) * (v.x0 / Math.max(1e-6, total - vis)) + 'px';
}
/* where a razor click cuts: the playhead if it's inside that clip, otherwise where you click (snapped) */
function tlRazorFrame(c, X) {
  const ph = tlFrame();
  if (ph > c.start && ph < c.start + c.dur) return ph;
  return tlSnapF(Math.round(tlFof(X)), c.id).f;
}
/* snapping: playhead, other clips' edges, markers and beat markers within 8 px */
function tlSnapPoints(exceptId) {
  const pts = [tlFrame()];
  for (const c of TL.clips) if (c.id !== exceptId) pts.push(c.start, c.start + c.dur, c.start + Math.round(c.dur / 2));      // edges + the middle of every other clip
  for (const mk of TL.markers) pts.push(mk);
  for (const b of TL.beats) pts.push(Math.round(b * FPS));
  return pts;
}
function tlSnapF(f, exceptId, extra) {
  if (!TL.snap) return { f, at: null };
  const tol = 8 / TL.view.pps * FPS; let best = null;
  for (const p of tlSnapPoints(exceptId)) for (const off of (extra || [0])) { const d = Math.abs(f + off - p); if (d <= tol && (!best || d < best.d)) best = { d, f: p - off, at: p }; }
  return best ? { f: best.f, at: best.at } : { f, at: null };
}
/* pointer on the timeline */
tlT.addEventListener('pointerdown', e => {
  const r = tlT.getBoundingClientRect(), X = e.clientX - r.left, Y = e.clientY - r.top;
  if (X < TL_HDR) {                                     // track header: eye / mute
    const tr = tlRowAt(Y);
    if (tr && X >= 64) { tlPush(); TL.tracks[tr] = { ...tlTrk(tr), solo: !tlTrk(tr).solo }; tlChanged();          // the headphones: Solo
      toast(tlTrk(tr).solo ? `Solo ${tr}: ${tlIsV(tr) ? 'the other video tracks are hidden' : 'every other sound is muted'}. Click the headphones again to bring everything back.` : `Solo off for ${tr}.`, 'ok'); }
    else if (tr && X > 36) { tlPush(); TL.tracks[tr] = { ...tlTrk(tr), off: !tlTrk(tr).off }; tlChanged(); }          // the eye / the speaker (keeps Auto-duck and Solo as they are)
    return;
  }
  tlT.setPointerCapture(e.pointerId);
  if (Y > TL_RULER && X > tlArea.clientWidth - 11 && tlRowsMax() > 0) { TL.drag = { kind: 'vscroll', Y, yb: TL.view.yb || 0 }; return; }
  if (Y < TL_RULER) { if (TL.playing) tlPause(); TL.drag = { kind: 'scrub' }; tlSeekF(Math.round(tlFof(X))); return; }
  const c = tlClipAt(X, Y);
  if (!c) { if (TL.sel) { TL.sel = null; tlChanged(); } TL.drag = { kind: 'scrub' }; if (TL.playing) tlPause(); tlSeekF(Math.round(tlFof(X))); return; }
  if (TL.tool === 'razor') { tlRazor(c, tlRazorFrame(c, X)); return; }
  if (TL.sel !== c.id) { TL.sel = c.id; tlChanged(); }
  const X0 = tlXof(c.start), X1 = tlXof(c.start + c.dur), edge = X1 - X0 > 18 ? 7 : 3;
  const fh = tlFadeHandleAt(c, X, Y);
  const kind = fh || (X - X0 <= edge ? 'trimL' : X1 - X <= edge ? 'trimR' : 'move');
  let split = false;
  if (kind === 'move' && e.altKey && tlLinkState(c) === 'embedded') split = tlDetachAudio(c, true) !== false;       // (that pushed its own undo step)
  if (!split) tlPush();
  TL.drag = { kind, c, o: JSON.parse(JSON.stringify(c)), X, Y, moved: false, alt: kind === 'move' && e.altKey, split };
});
tlT.addEventListener('pointermove', e => {
  const r = tlT.getBoundingClientRect(), X = e.clientX - r.left, Y = e.clientY - r.top, d = TL.drag;
  TL.hoverX = X; TL.hoverY = Y; TL.hoverRow = tlRowAt(Y); TL.dirtyTL = true;
  if (!d) {
    const c = X > TL_HDR ? tlClipAt(X, Y) : null;
    let cur = X < TL_HDR ? (tlRowAt(Y) && X > 46 ? 'pointer' : '') : Y < TL_RULER ? 'col-resize' : '';
    if (c && TL.tool === 'razor') cur = 'crosshair';
    else if (c && tlFadeHandleAt(c, X, Y)) cur = 'col-resize';
    else if (c) { const X0 = tlXof(c.start), X1 = tlXof(c.start + c.dur), edge = X1 - X0 > 18 ? 7 : 3; cur = X - X0 <= edge || X1 - X <= edge ? 'ew-resize' : 'grab'; }
    tlT.style.cursor = cur; return;
  }
  if (d.kind === 'scrub') { tlSeekF(Math.round(tlFof(X))); return; }
  if (d.kind === 'vscroll') { const H = tlArea.clientHeight - TL_RULER, mx = tlRowsMax(); TL.view.yb = clamp(d.yb - (Y - d.Y) * (H + mx) / H, 0, mx); return; }
  if (d.kind === 'move' && d.moved && tlRowsMax() > 0) { if (Y < TL_RULER + 14) tlRowsScroll(8); else if (Y > tlArea.clientHeight - 14) tlRowsScroll(-8); }
  const o = d.o, c = d.c, m = tlMediaOf(c), df = Math.round((X - d.X) / TL.view.pps * FPS);
  if (Math.abs(X - d.X) > 2 || Math.abs(Y - d.Y) > 4) d.moved = true;
  if (!d.moved) return;
  const srcLim = m.kind === 'video' || m.kind === 'audio' ? m.dur : Infinity;          // (pictures and GIFs can be any length)
  if (d.kind === 'fadeIn' || d.kind === 'fadeOut') {
    const L = c.dur / FPS, X0 = tlXof(c.start), X1 = tlXof(c.start + c.dur);
    const sec = Math.round((d.kind === 'fadeIn' ? X - X0 : X1 - X) / TL.view.pps * FPS) / FPS;
    c.p[d.kind] = clamp(sec, 0, Math.max(0, L - (d.kind === 'fadeIn' ? c.p.fadeOut || 0 : c.p.fadeIn || 0)));
  } else if (d.kind === 'move') {
    let s = Math.max(0, o.start + df);
    const sn = tlSnapF(s, c.id, [0, o.dur, Math.round(o.dur / 2)]); s = Math.max(0, sn.f); TL.snapAt = sn.at;
    const tr = tlRowAt(Y);
    if (tr && tlIsV(tr) === tlIsV(o.track) && (tlIsV(tr) || tlCanHold(m, tr))) c.track = tr;
    c.start = s;
    if (c.lk && !d.alt) {                               // linked picture + sound travel together (Alt: this one alone = a J / L cut)
      if (!d.lk0) d.lk0 = Object.fromEntries(TL.clips.filter(x => x.lk === c.lk && x.id !== c.id).map(x => [x.id, x.start]));
      const dd = Math.max(c.start - o.start, -Math.min(o.start, ...Object.values(d.lk0))); c.start = o.start + dd;
      for (const x of TL.clips) if (x.lk === c.lk && x.id !== c.id && x.id in d.lk0) x.start = d.lk0[x.id] + dd;
    }
  } else if (d.kind === 'trimL' || d.kind === 'trimR') {
    // Ripple Trim (Alt or Shift held): the clips after this one on its track slide with the edit, so no gap opens and nothing is overwritten
    const rip = e.altKey || e.shiftKey;
    if (!d.rip0) { d.rip0 = {}; const after = TL.clips.filter(x => x.track === c.track && x.id !== c.id && x.start >= o.start + o.dur);
      for (const x of after) { d.rip0[x.id] = x.start; const pt = x.lk ? TL.clips.find(q => q.lk === x.lk && q.id !== x.id && q.track !== c.track && q.id !== c.id) : null; if (pt) d.rip0[pt.id] = pt.start; } }
    const slide = by => { for (const x of TL.clips) if (x.id in d.rip0) x.start = d.rip0[x.id] + by; };
    d.rip = rip;
    if (d.kind === 'trimL') {
      const prev = TL.clips.filter(x => x.track === c.track && x.id !== c.id && x.start + x.dur <= o.start).reduce((a, x) => Math.max(a, x.start + x.dur), 0);
      let s = o.start + df; if (!rip) { const sn = tlSnapF(s, c.id); s = sn.f; TL.snapAt = sn.at; } else TL.snapAt = null;
      const srcMin = srcLim === Infinity ? (rip ? -1e9 : 0) : o.start - Math.floor(o.in * FPS / o.speed + 1e-6);
      s = clamp(s, rip ? srcMin : Math.max(prev, srcMin), o.start + o.dur - 1);
      const dd = s - o.start;
      c.start = rip ? o.start : s; c.dur = o.dur - dd; c.in = Math.max(0, o.in + dd * o.speed / FPS);          // (ripple: the clip stays where it starts, its head is cut, the rest closes up)
      c.kf = {}; for (const p in o.kf) c.kf[p] = o.kf[p].map(e2 => [e2[0] - dd, e2[1]]);
      slide(rip ? -dd : 0);
    } else {
      const next = TL.clips.filter(x => x.track === c.track && x.id !== c.id && x.id in d.rip0).reduce((a, x) => Math.min(a, d.rip0[x.id]), Infinity);
      let e2 = o.start + o.dur + df; if (!rip) { const sn = tlSnapF(e2, c.id); e2 = sn.f; TL.snapAt = sn.at; } else TL.snapAt = null;
      const maxE = Math.min(rip ? Infinity : next, srcLim === Infinity ? Infinity : o.start + Math.floor((srcLim - o.in) * FPS / o.speed + 1e-6));
      c.dur = clamp(e2, o.start + 1, maxE) - o.start;
      slide(rip ? c.dur - o.dur : 0);
    }
  }
  TL.dirtyTL = true; tlPaintFx();
});
tlT.addEventListener('pointerup', () => {
  const d = TL.drag; TL.drag = null; TL.snapAt = null;
  if (!d || d.kind === 'scrub' || d.kind === 'vscroll') return;
  if (!d.moved) { if (!d.split) { TL.undo.pop(); tlPaintUndo(); } else tlChanged(); return; }
  if (d.rip && (d.kind === 'trimL' || d.kind === 'trimR')) toast('<b>Ripple trim.</b> The clips after it moved with the edit, so there is no gap. Ctrl+Z undoes it.', 'ok');
  if (d.alt && d.kind === 'move' && d.c.pair) toast(d.c.audioOnly ? '<b>J / L cut.</b> The sound moved without its picture. They are still linked (the chain), so a normal drag moves both.' : '<b>J / L cut.</b> The picture moved without its sound. They are still linked (the chain), so a normal drag moves both.', 'ok');
  if (d.kind === 'move') { let s = d.c.start, e = s + d.c.dur;
    if (!tlIsV(d.c.track)) {                 // on an audio track a partial overlap stays: it becomes a crossfade (a clip that is covered completely is still replaced)
      for (const o of TL.clips) { if (o.track !== d.c.track || o.id === d.c.id) continue; const os = o.start, oe = o.start + o.dur;
        if (os < d.c.start && oe > d.c.start && oe < d.c.start + d.c.dur) s = Math.max(s, oe); else if (os > d.c.start && os < d.c.start + d.c.dur && oe > d.c.start + d.c.dur) e = Math.min(e, os); }
      if (s > d.c.start || e < d.c.start + d.c.dur) toast('<b>Crossfade.</b> The two sounds overlap, so one fades out while the other fades in. Move them apart to remove it.', 'ok'); }
    if (e > s) tlOverwrite(d.c.track, s, e, d.c.id); }
  tlChanged();
});
tlT.addEventListener('pointerleave', () => { TL.hoverX = null; TL.dirtyTL = true; });
tlArea.addEventListener('wheel', e => {
  e.preventDefault();
  const r = tlT.getBoundingClientRect();
  if (e.ctrlKey || e.metaKey) tlSetZoom(TL.view.pps * Math.exp(-e.deltaY * 0.0025), Math.max(TL_HDR, e.clientX - r.left));
  else if (tlRowsMax() > 0 && !e.deltaX && (e.altKey || e.clientX - r.left < TL_HDR)) tlRowsScroll(-e.deltaY * 0.5);        // over the track names (or with Alt): up and down
  else { TL.view.x0 = clamp(TL.view.x0 + (e.deltaX || e.deltaY) / TL.view.pps, 0, tlScrollMax()); TL.dirtyTL = true; }
}, { passive: false });
tlArea.addEventListener('dragover', e => {
  if (TL.dragFx) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; const r = tlT.getBoundingClientRect(), c = tlClipAt(e.clientX - r.left, e.clientY - r.top);
    const ok = c && tlLibOk(c, TL.dragFx) && !/^(sfx|tx|gfx):/.test(TL.dragFx); if ((TL.fxOver || null) !== (ok ? c.id : null)) { TL.fxOver = ok ? c.id : null; TL.dirtyTL = true; } return; }
  if (e.dataTransfer.types.includes('Files')) {
    e.preventDefault(); e.dataTransfer.dropEffect = 'copy';
    const r = tlT.getBoundingClientRect(), Y = e.clientY - r.top, X = e.clientX - r.left;
    TL.ghost = { tr: tlRowAt(Y) || 'V1', s: Math.max(0, Math.round(tlFof(Math.max(X, TL_HDR)))), d: 3 * FPS, file: true }; TL.dirtyTL = true; tlArea.classList.add('drop');
    return;
  }
  if (!TL.dragMedia) return; e.preventDefault();
  const r = tlT.getBoundingClientRect(), X = e.clientX - r.left, Y = e.clientY - r.top, m = TL.mediaById[TL.dragMedia];
  let tr = tlRowAt(Y) || (m.kind === 'audio' ? 'A1' : 'V1'); if (m.kind === 'audio' && tlIsV(tr)) tr = 'A1';
  const d = m.kind === 'photo' ? 5 * FPS : Math.round(m.dur * FPS), sn = tlSnapF(Math.max(0, Math.round(tlFof(Math.max(X, TL_HDR)))), null, [0, d]);
  TL.ghost = { tr, s: Math.max(0, sn.f), d }; TL.snapAt = sn.at; TL.dirtyTL = true; tlArea.classList.add('drop');
});
tlArea.addEventListener('dragleave', () => { TL.ghost = null; TL.snapAt = null; tlArea.classList.remove('drop'); TL.dirtyTL = true; });
tlArea.addEventListener('drop', e => {
  e.preventDefault(); tlArea.classList.remove('drop');
  if (TL.dragFx) { const r = tlT.getBoundingClientRect(), c = tlClipAt(e.clientX - r.left, e.clientY - r.top), t = TL.dragFx; TL.dragFx = null; TL.fxOver = null; TL.dirtyTL = true;
    if (/^(sfx|tx|gfx):/.test(t)) { tlLibApply(null, t, { tr: tlRowAt(e.clientY - r.top), f: Math.max(0, Math.round(tlFof(e.clientX - r.left))) }); return; }
    if (c) tlLibApply(c, t); else toast('Drop it on a clip.', 'bad'); return; }
  const g = TL.ghost, lid = e.dataTransfer.getData('text/tl-media') || TL.dragMedia; TL.ghost = null; TL.snapAt = null;
  TL.dragMedia = null;
  if (e.dataTransfer.files.length) {
    let at = g ? g.s : tlFrame(); const row = g ? g.tr : null;
    tlImport(e.dataTransfer.files, m => {
      let tr = row || (m.kind === 'audio' ? 'A1' : 'V1');
      if (m.kind === 'audio' && tlIsV(tr)) tr = 'A1';
      if (m.kind !== 'audio' && !tlIsV(tr) && !m.audio) tr = 'V1';
      const c = tlDropMedia(m.lid, tr, at); if (c) at = c.start + c.dur;
    });
    return;
  }
  if (g && lid) tlDropMedia(lid, g.tr, g.s);
});
/* scrollbar + splitter */
(() => {
  const th = $('#tl-hthumb'), sb = $('#tl-hscroll');
  th.addEventListener('pointerdown', e => {
    e.preventDefault(); th.setPointerCapture(e.pointerId); th.classList.add('drag');
    const x0 = e.clientX, v0 = TL.view.x0, total = tlSeqLen() + 20, vis = (tlArea.clientWidth - TL_HDR) / TL.view.pps, room = sb.clientWidth - th.clientWidth;
    const mv = ev => { TL.view.x0 = clamp(v0 + (ev.clientX - x0) / Math.max(1, room) * (total - vis), 0, tlScrollMax()); TL.dirtyTL = true; };
    const up = () => { th.classList.remove('drag'); th.removeEventListener('pointermove', mv); th.removeEventListener('pointerup', up); };
    th.addEventListener('pointermove', mv); th.addEventListener('pointerup', up);
  });
  const sp = $('#tl-split');
  sp.addEventListener('pointerdown', e => {
    sp.setPointerCapture(e.pointerId); sp.classList.add('drag');
    const y0 = e.clientY, h0 = $('.tl-tlwrap').getBoundingClientRect().height;
    const mv = ev => { $('#tlapp').style.setProperty('--tlh', clamp(h0 - (ev.clientY - y0), 220, window.innerHeight - 330) + 'px'); TL.dirtyTL = true; };
    const up = () => { sp.classList.remove('drag'); sp.removeEventListener('pointermove', mv); sp.removeEventListener('pointerup', up); };
    sp.addEventListener('pointermove', mv); sp.addEventListener('pointerup', up);
  });
})();

