/* ------------------------------------------------------------- Track object (OpenCV CSRT, on this PC) */
const trackSig = s => { const rec = s && recOf(s); return rec ? JSON.stringify([rec.b, rec.layout || 'single', s.clipStart, s.speed, s.L, (rec.panes || []).map(p => p && [p.b, p.start])]) : ''; };
const TRK = { box: null, drag: null, job: null, s: null, k0: 0, scale: 1 };
const trkCv = $('#trk-cv'), trkX = trkCv.getContext('2d');
function trkPaint() {
  const s = TRK.s; if (!s) return;
  trkX.setTransform(1, 0, 0, 1, 0, 0); trkX.drawImage(TRK.frame, 0, 0, trkCv.width, trkCv.height);
  const b = TRK.box; if (!b) return;
  const k = trkCv.width / OW;
  trkX.fillStyle = `rgba(${ACC_RGB},.18)`; trkX.fillRect(b[0] * k, b[1] * k, b[2] * k, b[3] * k);
  trkX.strokeStyle = ACC; trkX.lineWidth = 2; trkX.strokeRect(b[0] * k, b[1] * k, b[2] * k, b[3] * k);
}
$('#cz-track').onclick = () => {
  const s = selSec(), r = s && readyOf(s); if (!r) return;
  if (!(S.t >= s.start && S.t < s.end)) peekCut(s);
  pause();
  const g = Math.floor((S.t - S.a) * FPS + 1e-6), kf = clamp(g - s.clipF0, 0, s.L - 1), i = S.sections.indexOf(s);
  TRK.s = s; TRK.k0 = kf; TRK.job = null;
  // the cut exactly as it looks, without its effects (what the tracker will see)
  const fr = document.createElement('canvas'); fr.width = W; fr.height = H;
  withTmp(() => { sctx.fillStyle = '#000'; sctx.fillRect(0, 0, W, H); sctx.translate(W / 2, H / 2);
    sctx.save(); applyTransform(s, g); drawLayout(i, r, g); sctx.restore(); drawOverlays(s, g); }, fr);
  TRK.frame = fr;
  const P = isVert(); { const tk = Math.min(960 / OW, 720 / OH); trkCv.width = Math.round(OW * tk / 2) * 2; trkCv.height = Math.round(OH * tk / 2) * 2; }
  $('#trk-wrap').style.maxWidth = P ? trkCv.width + 'px' : ''; $('#trk-wrap').style.margin = P ? '0 auto' : '';
  const cz = fxRec().fx.censor; TRK.box = cz.track ? null : [cz.x, cz.y, cz.w, cz.h];
  $('#trk-fill').style.width = '0%'; $('#trk-msg').textContent = `Frame ${kf + 1} of ${s.L} of this cut. Drag a box around the face or object, then Start tracking.`;
  $('#trk-go').disabled = !TRK.box; $('#trk-go').textContent = 'Start tracking';
  $('#trk-modal').classList.remove('hidden'); trkPaint();
};
const trkPt = e => { const r = trkCv.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * OW, (e.clientY - r.top) / r.height * OH]; };
trkCv.addEventListener('pointerdown', e => { if (TRK.job) return; trkCv.setPointerCapture(e.pointerId); const p = trkPt(e); TRK.drag = p; TRK.box = [p[0], p[1], 0, 0]; trkPaint(); });
trkCv.addEventListener('pointermove', e => { if (!TRK.drag) return; const p = trkPt(e), a = TRK.drag;
  TRK.box = [Math.min(a[0], p[0]), Math.min(a[1], p[1]), Math.abs(p[0] - a[0]), Math.abs(p[1] - a[1])]; trkPaint(); });
trkCv.addEventListener('pointerup', () => { if (!TRK.drag) return; TRK.drag = null; const b = TRK.box;
  if (b && (b[2] < 8 || b[3] < 8)) TRK.box = null; $('#trk-go').disabled = !TRK.box; trkPaint(); });
function trkClose() { if (TRK.job) fetch(`/api/track/${TRK.job}/cancel`, { method: 'POST' }); TRK.job = null; $('#trk-modal').classList.add('hidden'); }
$('#trk-close').onclick = trkClose; $('#trk-cancel').onclick = trkClose;
$('#trk-go').onclick = async () => {
  const s = TRK.s, b = TRK.box; if (!s || !b) return;
  const one = { ...planSection(s, true), f0: 0, f1: s.L, beats: [] };
  const plan = { song: S.song.id, start: S.a, totalFrames: s.L, sections: [one], transitions: [], pulse: { on: false }, blur: false, tlen: S.tlen,
    polish: {}, audio: { song: 0, clips: 0 }, orient: S.orient, smoothSlow: S.smoothSlow, slowMode: S.slowMode || 'flow' };
  $('#trk-go').disabled = true; $('#trk-msg').textContent = 'Starting…';
  const r = await fetch('/api/track', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ plan, k0: TRK.k0, box: b.map(v => Math.round(v)) }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { $('#trk-msg').textContent = j.error || 'Tracking failed.'; $('#trk-go').disabled = false; return; }
  TRK.job = j.id; trkPoll(s, b);
};
async function trkPoll(s, b0) {
  const id = TRK.job; if (!id) return;
  const j = await fetch('/api/track/' + id).then(r => r.json()).catch(() => null);
  if (TRK.job !== id) return;
  if (!j) { setTimeout(() => trkPoll(s, b0), 500); return; }
  $('#trk-fill').style.width = (j.pct || 0) + '%';
  if (j.status === 'running') { $('#trk-msg').textContent = `${j.stage || 'Tracking'}… ${j.pct || 0}%` + (j.tracker ? ` (${j.tracker})` : ''); setTimeout(() => trkPoll(s, b0), 300); return; }
  TRK.job = null;
  if (j.status !== 'done') { $('#trk-msg').textContent = j.error || 'Tracking stopped.'; $('#trk-go').disabled = false; return; }
  const rec = recOf(s); if (!rec.fx) rec.fx = FXD();
  const cz = rec.fx.censor;
  Object.assign(cz, { on: true, x: Math.round(b0[0]), y: Math.round(b0[1]), w: Math.round(b0[2]), h: Math.round(b0[3]),
    track: { boxes: j.boxes, tracker: j.tracker, lost: j.lost && j.lost.length ? j.lost.length + ' frames' : '', sig: trackSig(s) } });
  $('#trk-modal').classList.add('hidden');
  if (S.selCut === s.key) { $('#fx-box').open = true; paintFx(rec); paintCutRow(s); }
  playCut(s);
}
