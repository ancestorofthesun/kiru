/* ================================================================ Beat Sync -> Timeline
   Every cut becomes a clip (alternating V1 / V2 so neighbours can overlap for their transition), with its speed / speed graph.
   Transitions and thumps are baked into per-frame keyframes (position, scale, rotation, opacity); text layers go to V3; the song to A1. */
function tlAdoptBin(e) {
  let m = TL.media.find(x => x.id === e.id); if (m) return m;
  m = { lid: 'm' + (++TL.seq), name: e.name, kind: e.kind || 'video', status: 'ready', id: e.id, url: e.url, dur: e.dur || 0, w: e.w || 1920, h: e.h || 1080, audio: !!e.audio, thumb: e.thumb, image: e.src };
  if (m.kind === 'photo') { m.img = new Image(); m.img.src = e.src || e.url; }
  if (m.thumb) { m.thumbImg = new Image(); m.thumbImg.src = m.thumb; m.thumbImg.onload = () => { TL.dirtyTL = true; }; }
  TL.media.push(m); TL.mediaById[m.lid] = m; return m;
}
function tlKeysFrom(arr, eq) {            // per-frame values -> keyframes (only where something changes)
  eq = eq || ((a, b) => Math.abs(a - b) < 1e-3); const n = arr.length; if (arr.every(v => eq(v, arr[0]))) return null;
  const ks = []; for (let k = 0; k < n; k++) { const p = k > 0 && eq(arr[k - 1], arr[k]), q = k < n - 1 && eq(arr[k + 1], arr[k]); if (k === 0 || k === n - 1 || !p || !q) ks.push([k, arr[k]]); } return ks;
}
/* where a video sits inside a box (frame px) with its Fill mode + Transform, q of the way through the cut: centre + drawn size.
   (= drawFit + tfBox on the preview, fill_filter + transform_fx in the render) */
function bsMediaRect(m, fill, tf, bx, q) {
  const mw = m.w || 1920, mh = m.h || 1080; let dw = bx.w, dh = bx.h;
  if (fill !== 'stretch') { const k = fill === 'fit' ? Math.min(bx.w / mw, bx.h / mh) : Math.max(bx.w / mw, bx.h / mh); dw = mw * k; dh = mh * k; }
  let cx = bx.x + bx.w / 2, cy = bx.y + bx.h / 2, sx = tf && tf.ox ? tf.ox / 100 * Math.abs(dw - bx.w) / 2 : 0, sy = tf && tf.oy ? tf.oy / 100 * Math.abs(dh - bx.h) / 2 : 0;
  if (tfOn(tf)) { const [zxp, zyp] = tfZ(tf), zm = Math.min(zxp, zyp) / 100; let z0 = zm, z1 = zm;
    if (tf.kb) { if (tf.dir === 'in') z1 = z0 * (1 + tf.amt / 100); else z0 = z0 * (1 + tf.amt / 100); }
    const kk = (z0 + (z1 - z0) * q) / zm, zx = zxp / 100 * kk, zy = zyp / 100 * kk;
    cx -= (bx.w * zx - bx.w) * (tf.x || 0) / 100 / 2; cy -= (bx.h * zy - bx.h) * (tf.y || 0) / 100 / 2; dw *= zx; dh *= zy; sx *= zx; sy *= zy; }
  return { cx: cx + sx, cy: cy + sy, dw, dh };          // (sx, sy: dragged in the preview)
}
/* Beat Sync cut effects -> the Timeline's effect list (same looks; what has no twin is named in the note) */
function bsFxToTl(rec, miss) {
  const out = [], F = rec.fx || {};
  if (F.shake && F.shake.on) out.push({ t: 'shake', on: true, a: clamp(F.shake.amt / 40 * 100, 0, 100), s: clamp((F.shake.hz - 2) / 14 * 100, 0, 100) });
  if (F.leak && F.leak.on) out.push({ t: 'leak', on: true, a: F.leak.amt, s: clamp((6 - F.leak.period) / 5 * 100, 0, 100) });
  if (F.glitch && F.glitch.on) out.push({ t: 'glitch', on: true, a: 50, s: 50 });
  if (F.zblur && F.zblur.on) out.push({ t: 'zblur', on: true, a: clamp(F.zblur.amt / 3, 0, 100), s: 50 });
  if (F.bright && F.bright.on) miss.add('Pulsating brightness');
  if (F.censor && F.censor.on) miss.add('Censor box');
  for (const e of rec.lfx || []) if (e && TL_FXDEF[e.t] && !out.some(x => x.t === e.t)) out.push({ t: e.t, on: e.on !== false, a: e.a, s: e.s });
  return out;
}
/* Every cut becomes clips on the Timeline, placed exactly where Beat Sync draws them:
   - a single cut = one clip; a Triptych / Duo / Split cut = one clip per pane (cropped to its pane); its overlays sit on the tracks above
   - neighbouring cuts alternate between a lower and an upper group of tracks, so they can overlap for their transition
   - transitions and thumps are baked into keyframes; text and picture layers go on the tracks above; the song goes to A1.
   Nothing is skipped silently and nothing here can stop half-way: a cut that cannot be carried over is counted and named. */
async function bsToTimeline() {
  if (!S.an || !S.sections.length) { toast('Nothing to send yet.', 'bad'); return; }
  if (TL.clips.length && !confirm('The Timeline already has clips.\n\nReplace them with this Beat Sync edit? (Ctrl+Z in the Timeline undoes it.)')) return;
  pause(); tlPush();
  const W = OW, H = OH, eqP = (a, b) => Math.abs(a[0] - b[0]) < 0.05 && Math.abs(a[1] - b[1]) < 0.05, secs = S.sections, clips = [];
  const approx = new Set(), miss = new Set(); let empty = 0, failed = 0, txSkip = 0;
  TL.orient = S.orient; TL.clips = []; TL.markers = []; TL.markIn = TL.markOut = null;
  const usable = s => { const r = readyOf(s); return r ? r : null; };
  // how many tracks one cut needs: its panes + its overlays
  let K = 1, OVM = 0;
  for (const s of secs) { const r = usable(s), rec = recOf(s); if (!r) continue; if (r.tri) K = Math.max(K, r.tri.length); OVM = Math.max(OVM, (rec.ovs || []).filter(v => ready(S.binById[v.lid])).length); }
  // (the Timeline has 16 video tracks: when every cut keeping its layers to itself would need more, the layers share the tracks above all the cuts)
  let G = K + OVM, txL = 0; { const ends = []; for (const o of S.govs) { if (o.hide) continue; const f0 = Math.max(0, Math.round(o.f0)), n = ends.findIndex(e => e <= f0), f1 = Math.max(f0 + 2, Math.round(o.f1)); if (n < 0) ends.push(f1); else ends[n] = f1; } txL = ends.length; }
  const packed = 2 * G + txL > 16 && OVM > 0, room = Math.max(1, 16 - 2 * K - txL), ovEnds = []; if (packed) G = K; let ovLost = 0;
  const r1 = v => Math.round(v * 10) / 10, r2 = v => Math.round(v * 100) / 100;
  secs.forEach((s, i) => {
    try {
      const rec = recOf(s), r = usable(s); if (!r) { empty++; return; }
      const grp = (i % 2) * G, up = i % 2 === 1, L = Math.max(1, Math.round(s.L)), start = Math.round(s.clipF0);
      const prev = secs[i - 1], tIn = prev ? prev.ttype : null, tOut = s.ttype, nIn = s.tin || 0, nOut = s.tout || 0;
      // the move of the whole cut on every frame: shift, zoom about the centre, turn, opacity
      const GT = [];
      for (let k = 0; k < L; k++) {
        let dx = 0, dy = 0, f = (S.pulse.on || OVERLAP[tOut] || tIn ? pulseAt(s, s.clipF0 + k).z : 1), op = 100, ro = 0;
        const tr = (type, q, inc) => {            // q: 0 -> 1 through the transition; inc: this cut is the one coming in
          if (type === 'left' || type === 'right') dx += (type === 'left' ? 1 : -1) * (inc ? (1 - q) : -q) * W;
          else if (type === 'up' || type === 'down') dy += (type === 'up' ? 1 : -1) * (inc ? (1 - q) : -q) * H;
          else if (type === 'dip' || type === 'flashw' || type === 'bflash') { op *= inc ? clamp(2 * q - 1, 0, 1) : clamp(1 - 2 * q, 0, 1); if (type !== 'dip') approx.add((type === 'bflash' ? 'Blur flash' : 'Flash white') + ' (as a dip to black)'); }
          else { if (up) op *= inc ? q : 1 - q;                           // the upper cut carries the dissolve
            if (type === 'zoomin') f *= inc ? 0.7 + 0.3 * q : 1 + 0.6 * q; else if (type === 'zoomout') f *= inc ? 1.5 - 0.5 * q : 1 - 0.3 * q;
            else if (type === 'spin') { ro += inc ? -(1 - q) * 120 : q * 120; f *= 1 + 0.25 * Math.sin(Math.PI * q); }
            if (type !== 'fade') { const nm = (TRANS.find(t => t[0] === type) || [0, '  ' + type])[1].replace(/^\S+\s/, '');
              approx.add(nm + (type === 'zoomin' || type === 'zoomout' || type === 'spin' ? ' (keyframed, no motion blur)' : ' (as a cross dissolve)')); } }
        };
        if (nIn && k < nIn && OVERLAP[tIn]) tr(tIn, ease((k + 0.5) / nIn), true);
        if (nOut && k >= L - nOut && OVERLAP[tOut]) tr(tOut, ease((k - (L - nOut) + 0.5) / nOut), false);
        const cm = camAt(s, s.clipF0 + k);             // camera moves: the same move as keyframes (no mirrored edges or motion blur)
        if (cm && !cm.mid) { const P = trParse(cm.typ), [sv, tx, ty, rr] = camVals(P.base, P.punch, P.zoom, cm.side, (cm.j + (cm.side === 'out' ? 1 : 0)) / cm.n);
          f *= sv; dx += tx * W; dy += ty * H; ro += rr * 180 / Math.PI; approx.add((TRANS_NAME[cm.typ] || '').replace(/^\S+\s/, '') + ' (keyframed, without the motion blur and mirrored edges)'); }
        GT.push({ dx, dy, f, op, ro });
      }
      if (tOut === 'glitch') approx.add('Glitch transition (a hard cut: add the Glitch effect from the Effects tab)');
      // one picture of the cut -> one clip: base centre / size per frame, then the cut's move on top
      const place = (c, m, at, opac, fadeF, win, turn) => {
        const k0 = Math.min(W / (m.w || W), H / (m.h || H)), P = [], SW = [], SH = [], Op = [], Ro = [];
        for (let k = 0; k < L; k++) { const g = GT[k], b = at(k), a = g.ro * Math.PI / 180, vx = (b.cx - W / 2) * g.f, vy = (b.cy - H / 2) * g.f;
          P.push([r1(W / 2 + vx * Math.cos(a) - vy * Math.sin(a) + g.dx), r1(H / 2 + vx * Math.sin(a) + vy * Math.cos(a) + g.dy)]);
          SW.push(r2(b.dw / ((m.w || W) * k0) * 100 * g.f)); SH.push(r2(b.dh / ((m.h || H) * k0) * 100 * g.f));
          Op.push(r1(g.op * opac / 100 * (fadeF ? clamp((k - (s.f0 - s.clipF0) + 1) / fadeF, 0, 1) : 1))); Ro.push(r1(g.ro + (turn || 0))); }
        if (win) for (const A of [P, SW, SH, Op, Ro]) { A.splice(win[1]); A.splice(0, win[0]); }
        const uni = SW.every((v, k) => Math.abs(v - SH[k]) < 0.06 * Math.max(1, v / 100));
        c.p.uniform = uni; c.p.pos = P[0]; c.p.opacity = Op[0]; c.p.rot = Ro[0];
        const sets = [['pos', P, eqP], ['opacity', Op], ['rot', Ro]];
        if (uni) { c.p.scale = SW[0]; sets.push(['scale', SW]); } else { c.p.scaleW = SW[0]; c.p.scaleH = SH[0]; c.p.scale = Math.min(SW[0], SH[0]); sets.push(['scaleW', SW], ['scaleH', SH]); }
        for (const [prop, arr, eq] of sets) { const ks = tlKeysFrom(arr, eq); if (ks) c.kf[prop] = ks; }
      };
      const timing = c => { c.dur = L; c.speed = clamp(Math.round((s.speed || 1) * 100) / 100, 0.1, 5);
        if (s.curve) c.curve = { on: true, v: s.curve.v.slice(), u: curveU(s.curve).slice(), ease: s.curve.ease !== false }; };
      const crop = (c, R, bx) => { const l = R.cx - R.dw / 2, t = R.cy - R.dh / 2, pc = v => Math.round(clamp(v, 0, 0.98) * 10000) / 100;
        c.p.crop = { l: pc((bx.x - l) / R.dw), r: pc((l + R.dw - bx.x - bx.w) / R.dw), t: pc((bx.y - t) / R.dh), b: pc((t + R.dh - bx.y - bx.h) / R.dh) }; };
      const fx = bsFxToTl(rec, miss);
      if (!r.tri) {
        const m = tlAdoptBin(r.e), c = tlNewClip(m, 'V' + (grp + 1), start), bx = { x: 0, y: 0, w: W, h: H }, tf = rec.tf, kb = !!(tf && tf.kb && tfOn(tf));
        timing(c); c.in = s.clipStart || 0; c.p.mute = !!rec.mute || gaClipsLv() <= 0; c.p.volume = clamp((rec.vol == null ? 100 : rec.vol) * (S.audio.clips == null ? 100 : S.audio.clips) / 100, 0, 200);
        place(c, m, k => bsMediaRect(m, rec.fill || 'crop', tf, bx, kb ? clamp(k / Math.max(1, L - 1), 0, 1) : 0), cardFree(rec) && rec.card.bg === 'black' ? 0 : 100, 0);
        if (cardFree(rec) ? !['clip', 'black'].includes(rec.card.bg) : cardOf(rec)) miss.add(cardFree(rec) ? 'The background behind the cards' : 'Card & frame (use Cards: Free first to bring every card over)');
        if (!kb) crop(c, bsMediaRect(m, rec.fill || 'crop', tf, bx, 0), bx);          // so nothing of the clip hangs over the frame while it slides
        if (fx.length) c.fx = fx;
        if (moOn(rec.mo)) approx.add('The cut\u2019s own Animation (set it again under Animation in Effect Controls)');
        if (rec.bgr && rec.bgr.on) { c.p.bgr = { ...rec.bgr }; const be = c.p.bgr.bg === 'bin' && S.binById[c.p.bgr.bgClip]; if (c.p.bgr.bg === 'bin') { if (ready(be)) c.p.bgr.bgClip = tlAdoptBin(be).lid; else c.p.bgr.bg = 'black'; } }
        clips.push(c);
      } else {
        const geo = triGeom(rec); let off = 0;
        r.tri.forEach((pp, j) => {
          const size = geo.vert ? geo.h[j] : geo.w[j], bx = geo.vert ? { x: 0, y: off, w: W, h: size } : { x: off, y: 0, w: size, h: H }; off += size + (geo.vert ? 0 : geo.gap);
          if (!pp) return;
          const m = tlAdoptBin(pp.e), c = tlNewClip(m, 'V' + (grp + j + 1), start), tf = pp.tf, R = bsMediaRect(m, pp.fill || 'crop', tf, bx, 0.5);
          timing(c); c.in = pp.start || 0; c.p.mute = !!pp.mute || gaClipsLv() <= 0; c.p.volume = clamp(pp.vol * (S.audio.clips == null ? 100 : S.audio.clips) / 100, 0, 200);
          place(c, m, () => R, 100, 0); crop(c, R, bx);
          if (tf && tf.kb && tfOn(tf)) approx.add('Ken Burns inside a split-screen pane (held at its middle zoom)');
          c.fx = fx.map(e => ({ ...e })); if (pp.mirror) c.fx.unshift({ t: 'mirror', on: true, a: 100, s: 50 }); if (!c.fx.length) delete c.fx;
          clips.push(c);
        });
      }
      // the cut's own overlays: on the tracks right above it, moving with it
      (rec.ovs || []).filter(v => ready(S.binById[v.lid])).forEach((v, j) => {
        const w = ovWin(v, 0, L); if (!w) return; let ln = grp + K + j;
        if (packed) { const f0 = start + w[0], q = ovEnds.findIndex(x => x <= f0), at = q < 0 ? ovEnds.length : q; if (at >= room) { ovLost++; return; } ovEnds[at] = start + w[1]; ln = 2 * K + at; }
        const e = S.binById[v.lid], m = tlAdoptBin(e), c = tlNewClip(m, 'V' + (ln + 1), start + w[0]), b = ovBox(v, e), cd = ovCard(v); let R = { cx: b.x + b.w / 2, cy: b.y + b.h / 2, dw: b.w, dh: b.h };
        if (cd) { const Lc = ovCardLay(v, e, cd), [mw, mh] = ovWH(e), f = Math.max(Lc.iw / mw, Lc.ih / mh) * cd.pz / 100, dw = mw * f, dh = mh * f, bx = { x: R.cx - Lc.iw / 2, y: R.cy - Lc.ih / 2, w: Lc.iw, h: Lc.ih }; R = { cx: R.cx - (dw - Lc.iw) * cd.px / 200, cy: R.cy - (dh - Lc.ih) * cd.py / 200, dw, dh }; crop(c, R, bx); miss.add('Card frames and shadows (the clips come over, cropped to their card)'); }
        c.dur = w[1] - w[0]; c.in = e.kind === 'photo' ? 0 : +v.ss || 0; c.speed = clamp(+v.sp || 1, 0.1, 5); c.p.mute = true; place(c, m, () => R, v.opacity == null ? 100 : v.opacity, v.fade || 0, w, v.tilt); c.dur = w[1] - w[0];
        if (v.shadow && !cd) miss.add('Overlay drop shadow'); if (moOn(v.mo)) { c.mo = v.mo; const bk = moClip(c, W, H); c.kf = bk.kf; c.p = bk.p; delete c.mo; }          // its Animation, as keyframes
        if (v.bgr && v.bgr.on) c.p.bgr = { ...v.bgr, bg: 'transparent' };
        clips.push(c);
      });
    } catch (err) { failed++; console.error('Send to Timeline: cut ' + (i + 1), err); }
  });
  if (ovLost) miss.add(ovLost + ' layers (the Timeline has 16 video tracks)');
  // thumps -> markers you can see (the zoom itself is already in the Scale keyframes)
  if (S.pulse.on) for (const s of secs) for (const b of (s.beatsK || [])) { const f = Math.round(s.clipF0 + (Array.isArray(b) ? b[0] : b.k != null ? b.k : b)); if (!TL.markers.includes(f)) TL.markers.push(f); }
  TL.markers.sort((a, b) => a - b);
  // text + picture layers: each on the lowest free track above the cuts (as many tracks as it takes, none dropped)
  const lanes = [];
  for (const o of S.govs) { if (o.hide) continue;
    try {
      const f0 = Math.max(0, Math.round(o.f0)), dur = Math.max(2, Math.round(o.f1 - o.f0));
      let ln = lanes.findIndex(end => end <= f0); if (ln < 0) { ln = lanes.length; lanes.push(0); } lanes[ln] = f0 + dur;
      const track = 'V' + (2 * G + (packed ? ovEnds.length : 0) + ln + 1); let c;
      if (o.t) { c = { id: 'c' + (++TL.seq), mid: null, track, start: f0, dur, in: 0, speed: 1, p: tlDefaults(), kf: {}, audioOnly: false, text: JSON.parse(JSON.stringify(o.t)), anim: JSON.parse(JSON.stringify(o.anim || tlAnimDefaults())) };
        c.p.pos = [o.x, o.y]; c.p.scale = o.scale || 100; }
      else { const e = S.binById[o.lid]; if (!ready(e)) { txSkip++; lanes[ln] = f0; continue; }
        const m = tlAdoptBin(e); c = tlNewClip(m, track, f0); c.dur = dur; c.p.mute = true; c.p.pos = [o.x, o.y];
        c.p.scale = r2((o.scale || 100) / Math.min(W / (m.w || W), H / (m.h || H)));
        const an = o.anim || {}; if ((an.in && an.in.type !== 'none') || (an.out && an.out.type !== 'none') || (an.loop && an.loop.type !== 'none')) {
          const N = dur, din = an.in && an.in.type !== 'none' ? Math.min(N / 2, Math.round((an.in.dur || 0.3) * FPS)) : 0, dout = an.out && an.out.type !== 'none' ? Math.min(N / 2, Math.round((an.out.dur || 0.3) * FPS)) : 0;
          const ks = [[0, din ? 0 : 100]]; if (din) ks.push([din, 100]); if (dout) ks.push([N - 1 - dout, 100], [N - 1, 0]); if (ks.length > 1) c.kf.opacity = ks.map(([k, v]) => [k, v * (o.op == null ? 100 : o.op) / 100]);
          approx.add('Picture layer animations (as fades)'); } }
      c.p.opacity = o.op == null ? 100 : o.op; if (moOn(o.mo)) { c.mo = o.mo; const bk = moClip(c, W, H); c.kf = bk.kf; c.p = bk.p; delete c.mo; }
      clips.push(c);
    } catch (err) { txSkip++; console.error('Send to Timeline: layer', err); }
  }
  // the song -> A1
  try { const j = await fetch('/api/tl/adopt_song/' + S.song.id, { method: 'POST' }).then(r => r.json());
    if (j.id) { let m = TL.media.find(x => x.id === j.id && x.kind === 'audio');
      if (!m) { m = { lid: 'm' + (++TL.seq), name: j.name, kind: 'audio', status: 'ready', id: j.id, url: j.url, dur: j.duration, w: 0, h: 0, audio: true, peaks: S.song.peaks || [], peakRate: S.song.peakRate }; TL.media.push(m); TL.mediaById[m.lid] = m; }
      const total = secs[secs.length - 1].f1, c = tlNewClip(m, 'A1', 0); c.dur = total; c.in = S.a; c.p.volume = S.audio.song; c.p.fadeIn = S.audio.fin || 0; c.p.fadeOut = S.audio.fout || 0; clips.push(c); } } catch (e) {}
  { // close up the track numbers nobody uses (a Triptych needs 3 tracks per group, but only where there is one)
    const used = [...new Set(clips.filter(c => tlIsV(c.track)).map(c => +c.track.slice(1)))].sort((a, b) => a - b);
    for (const c of clips) if (tlIsV(c.track)) c.track = 'V' + (used.indexOf(+c.track.slice(1)) + 1);
    tlSetRows(Math.max(3, used.length), Math.max(2, tlARows().length)); }
  for (const c of clips) if (tlIsV(c.track) && !c.text) c.bs = 1;            // (these came from Beat Sync: a clip placed above them can take their effects)
  TL.clips = clips; TL.sel = null; TL.t = 0; TL.bsAsk = true;
  setAppMode('timeline'); tlChanged(); requestAnimationFrame(() => tlFit());
  const nCuts = secs.length - empty - failed, nClips = clips.filter(c => tlIsV(c.track) && !c.text).length, notes = [];
  if (approx.size) notes.push('<b>Looks a little different:</b> ' + [...approx].join(' · '));
  if (miss.size) notes.push('<b>Stays in Beat Sync:</b> ' + [...miss].join(' · '));
  const P2 = S.polish; if (P2.title.on || P2.wm.on || P2.intro.on || S.intro.on || P2.look.on) notes.push('Title, watermark, intro and Look stay in Beat Sync');
  if (empty) notes.push(`${empty} cut${empty > 1 ? 's have' : ' has'} no clip yet, so ${empty > 1 ? 'they are' : 'it is'} empty here too`);
  if (txSkip) notes.push(`${txSkip} layer${txSkip > 1 ? 's' : ''} had no picture to carry over`);
  if (failed) notes.push(`${failed} cut${failed > 1 ? 's' : ''} could not be converted`);
  toast(`Your edit is on the Timeline: ${nCuts} of ${secs.length} cuts, ${nClips} clips${S.govs.length ? ', ' + S.govs.filter(o => !o.hide).length + ' layers' : ''}.` + (notes.length ? '<br>' + notes.join('.<br>') + '.' : ''), failed ? 'bad' : 'ok');
  return { cuts: nCuts, clips: nClips, empty, failed };
}
/* Send to Timeline, BAKED: the Beat Sync picture is rendered once with the real renderer (transitions, motion blur, thumps, effects,
   overlays, motion, colour, title, Look: all of it in the pixels), then laid on the Timeline as ordinary clips cut at the cut points,
   like footage you imported: their Position / Scale / keyframes start clean. The song goes on A1 on its own, the text layers come
   over as editable text. The render is kept in project_assets/baked, so a saved project finds it again. */
function bsSendAsk() {
  return new Promise(res => { const el = document.createElement('div'); el.className = 'overlay'; el.id = 'bsend';
    el.innerHTML = `<div class="modal" style="max-width:560px"><h2 style="margin-bottom:8px;font-size:18px">Send to Timeline</h2>
      <p class="note" style="margin-bottom:14px">How should this Beat Sync edit arrive on the Timeline?</p>
      <div class="kimp-opts"><button class="btn primary" data-v="bake" style="text-align:left;padding:12px 14px;white-space:normal"><b>Baked, like exported clips</b> (recommended)<br><span class="sub">Everything Beat Sync did (transitions, motion blur, thumps, effects, motion, colour) is rendered into the clips. Each cut is a plain clip you can keyframe like imported footage. Text stays editable; the song goes on its own track.</span></button>
      <button class="btn" data-v="rebuild" style="text-align:left;padding:12px 14px;white-space:normal;margin-top:8px"><b>Rebuilt as keyframes</b><br><span class="sub">Each cut becomes its original clip with the transitions and thumps written as keyframes you can change. Some effects look a little different.</span></button></div>
      <div class="row" style="justify-content:flex-end;margin-top:14px"><button class="btn ghost" data-v="">Cancel</button></div></div>`;
    document.body.appendChild(el); const done = v => { el.remove(); removeEventListener('keydown', key, true); res(v); };
    const key = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); done(null); } else if (e.key === 'Enter') { e.preventDefault(); e.stopImmediatePropagation(); done('bake'); } };
    addEventListener('keydown', key, true); el.onclick = e => { const b = e.target.closest('[data-v]'); if (b) done(b.dataset.v || null); }; el.querySelector('[data-v=bake]').focus(); });
}
async function bsSendToTimeline() {
  if (!S.an || !S.sections.length) { toast('Nothing to send yet.', 'bad'); return; }
  const how = await bsSendAsk(); if (!how) return;
  if (how === 'rebuild') return bsToTimeline();
  return bsToTimelineBaked();
}
async function bsToTimelineBaked() {
  if (!S.sections.some(s => readyOf(s))) { toast('Put a clip on at least one cut first.', 'bad'); return; }
  if (TL.clips.length && !confirm('The Timeline already has clips.\n\nReplace them with this Beat Sync edit? (Ctrl+Z in the Timeline undoes it.)')) return;
  pause();
  const texts = S.govs.filter(o => o.t && !o.hide); texts.forEach(o => { o.hide = true; });     // text layers stay editable: they are not burnt in
  let plan; try { plan = bsPlan(); } catch (e) { toast('Can’t send it yet: ' + esc(e.message), 'bad'); return; } finally { texts.forEach(o => { o.hide = false; }); }
  plan.audio = { ...plan.audio, song: 0 }; plan.export = { fmt: 'h264', q: 'high', scale: 1 };         // the clips' own sound only: the song goes on A1
  const N = introActive() ? introFrames() : 0, secs = S.sections;
  const ov = document.createElement('div'); ov.className = 'overlay'; ov.id = 'bake';
  ov.innerHTML = `<div class="modal" style="max-width:520px"><h2 style="margin-bottom:8px;font-size:18px">Baking your edit for the Timeline</h2><p class="note" id="bake-msg">Rendering every cut with its transitions, motion and effects…</p>
    <div class="kimp-prog"><div class="bar"><i id="bake-fill" style="width:0%"></i></div><span id="bake-pct">0%</span></div><div class="row" style="justify-content:flex-end;margin-top:12px"><button class="btn ghost" id="bake-x">Cancel</button></div></div>`;
  document.body.appendChild(ov); let jid = null, stop = false;
  const prog = (q, t) => { $('#bake-fill').style.width = (q * 100).toFixed(1) + '%'; $('#bake-pct').textContent = Math.round(q * 100) + '%'; if (t) $('#bake-msg').textContent = t; };
  $('#bake-x').onclick = () => { stop = true; if (jid) fetch(`/api/render/${jid}/cancel`, { method: 'POST' }).catch(() => {}); };
  try {
    const r = await fetch('/api/render', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(plan) }), j = await r.json();
    if (!r.ok) throw new Error(j.error === 'A render is already running.' ? 'an export is running right now. Wait until it is done, then send again' : (j.error || 'the render could not start'));
    jid = j.id;
    for (;;) { await kSleep(400); if (stop) throw new Error('stopped');
      const st = await fetch('/api/render/' + jid).then(x => x.json()).catch(() => null); if (!st) continue;
      prog(0.92 * st.progress, null); if (st.status === 'done') break;
      if (st.status !== 'queued' && st.status !== 'rendering') throw new Error(st.status === 'cancelled' ? 'stopped' : (st.error || 'the render failed').slice(-400)); }
    prog(0.94, 'Keeping the baked video with your project…');
    const a = await fetch(`/api/render/${jid}/adopt`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: (S.song.name || 'Beat Sync').replace(/\.[^.]+$/, '') + ' (baked)', kind: 'baked' }) }).then(x => x.json());
    if (a.error) throw new Error(a.error); jid = null;
    prog(0.97, 'Adding it to the Timeline…');
    tlPush();
    const [m] = await kimpTlWait([{ name: a.name, size: a.size, localPath: a.path }]);
    TL.orient = S.orient; TL.markers = []; TL.markIn = TL.markOut = null;
    const clips = [];
    const piece = (f0, f1) => { const c = tlNewClip(m, 'V1', f0); c.dur = Math.max(1, f1 - f0); c.in = f0 / FPS; c.speed = 1; c.baked = 1; clips.push(c); };
    if (N) piece(0, N);
    for (const s of secs) piece(s.f0 + N, s.f1 + N);                  // one clip per cut, cut exactly where the cut is
    if (S.pulse.on) for (const s of secs) for (const b of (s.beatsK || [])) { const f = Math.round(s.clipF0 + N + (Array.isArray(b) ? b[0] : b.k != null ? b.k : b)); if (!TL.markers.includes(f)) TL.markers.push(f); }
    TL.markers.sort((x, y) => x - y);
    const lanes = [];                                                  // the text layers, editable, on the tracks above
    for (const o of texts) { const f0 = Math.max(0, Math.round(o.f0)) + N, dur = Math.max(2, Math.round(o.f1 - o.f0));
      let ln = lanes.findIndex(end => end <= f0); if (ln < 0) { ln = lanes.length; lanes.push(0); } lanes[ln] = f0 + dur;
      const c = { id: 'c' + (++TL.seq), mid: null, track: 'V' + (ln + 2), start: f0, dur, in: 0, speed: 1, p: tlDefaults(), kf: {}, audioOnly: false, text: JSON.parse(JSON.stringify(o.t)), anim: JSON.parse(JSON.stringify(o.anim || tlAnimDefaults())) };
      c.p.pos = [o.x, o.y]; c.p.scale = o.scale || 100; c.p.opacity = o.op == null ? 100 : o.op; if (moOn(o.mo)) { c.mo = o.mo; const bk = moClip(c, OW, OH); c.kf = bk.kf; c.p = bk.p; delete c.mo; }
      clips.push(c); }
    try { const j2 = await fetch('/api/tl/adopt_song/' + S.song.id, { method: 'POST' }).then(x => x.json());
      if (j2.id) { let sm = TL.media.find(x => x.id === j2.id && x.kind === 'audio');
        if (!sm) { sm = { lid: 'm' + (++TL.seq), name: j2.name, kind: 'audio', status: 'ready', id: j2.id, url: j2.url, dur: j2.duration, w: 0, h: 0, audio: true, peaks: S.song.peaks || [], peakRate: S.song.peakRate }; TL.media.push(sm); TL.mediaById[sm.lid] = sm; }
        const c = tlNewClip(sm, 'A1', 0); c.dur = plan.totalFrames; c.in = plan.start; c.p.volume = S.audio.song; c.p.fadeIn = S.audio.fin || 0; c.p.fadeOut = S.audio.fout || 0; clips.push(c); } } catch (e) {}
    tlSetRows(Math.max(3, 1 + lanes.length), Math.max(2, tlARows().length));
    TL.clips = clips; TL.sel = null; TL.t = 0; TL.bsAsk = false;
    ov.remove(); setAppMode('timeline'); tlChanged(); requestAnimationFrame(() => tlFit());
    toast(`Your edit is on the Timeline, baked: <b>${secs.length} clip${secs.length === 1 ? '' : 's'}</b>, one per cut, with everything Beat Sync did inside them${texts.length ? `, plus ${texts.length} editable text layer${texts.length === 1 ? '' : 's'}` : ''}. Keyframe them like any imported footage.`, 'ok');
    return { clips: secs.length + (N ? 1 : 0), texts: texts.length };
  } catch (e) {
    if (jid) { fetch(`/api/render/${jid}/cancel`, { method: 'POST' }).catch(() => {}); setTimeout(() => fetch('/api/render/' + jid, { method: 'DELETE' }).catch(() => {}), 1500); }
    ov.remove(); if (e.message !== 'stopped') toast('Send to Timeline failed: ' + esc(e.message), 'bad'); return null;
  }
}
$('#rd-totl').onclick = bsSendToTimeline; $('#g-totl').onclick = bsSendToTimeline;
/* ---- a new clip placed above an edit that came from Beat Sync: offer to give it that edit's effects ---- */
function kChoice(title, text, yes, no) {
  return new Promise(res => { const el = document.createElement('div'); el.className = 'overlay'; el.id = 'kchoice';
    el.innerHTML = `<div class="modal" style="max-width:520px"><h2 style="margin-bottom:8px;font-size:18px">${title}</h2><p class="note" style="margin-bottom:16px">${text}</p><div class="row" style="justify-content:flex-end;gap:8px"><button class="btn" id="kc-no">${no || 'No'}</button><button class="btn primary" id="kc-yes">${yes || 'Yes'}</button></div></div>`;
    document.body.appendChild(el); const done = v => { el.remove(); removeEventListener('keydown', key, true); res(v); };
    const key = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); done(false); } else if (e.key === 'Enter') { e.preventDefault(); e.stopImmediatePropagation(); done(true); } };
    addEventListener('keydown', key, true); el.querySelector('#kc-no').onclick = () => done(false); el.querySelector('#kc-yes').onclick = () => done(true); el.querySelector('#kc-yes').focus(); });
}
function tlBsUnder(c) {            // the Beat Sync clips under a clip, lowest track first (one per cut)
  const rows = tlVRows(), below = tr => rows.indexOf(tr) > rows.indexOf(c.track), e = c.start + c.dur;
  return TL.clips.filter(u => u.bs === 1 && u !== c && below(u.track) && u.start < e && u.start + u.dur > c.start).sort((a, b) => a.start - b.start || rows.indexOf(b.track) - rows.indexOf(a.track));
}
function tlBsApply(c, unders) {    // effects, colour and the beat moves (thumps, zooms, transitions as keyframes) of the cuts underneath, at the same moments
  const rest = (u, pr) => { const ks = u.kf[pr]; if (!ks || !ks.length) return u.p[pr]; const cnt = new Map(); let best = ks[0][1], bn = 0;
    for (const [, v] of ks) { const key = JSON.stringify(v), n = (cnt.get(key) || 0) + 1; cnt.set(key, n); if (n > bn) { bn = n; best = v; } } return best; };
  const seen = new Set(), first = unders[0], out = { scale: [], rot: [], opacity: [], pos: [] };
  c.fx = JSON.parse(JSON.stringify(first.fx || [])).filter(e => e.t !== 'gkey'); for (const k of ['hue', 'sat', 'bri', 'blur']) c.p[k] = first.p[k]; if (first.p.grade) c.p.grade = JSON.parse(JSON.stringify(first.p.grade));
  const base = { scale: c.p.scale, rot: c.p.rot, opacity: c.p.opacity, pos: c.p.pos.slice() };
  for (const u of unders) { if (seen.has(u.start)) continue; seen.add(u.start);          // (one clip per cut: the bottom one)
    const f0 = Math.max(u.start, c.start), f1 = Math.min(u.start + u.dur, c.start + c.dur);
    for (const pr of ['scale', 'rot', 'opacity', 'pos']) { if (!u.kf[pr] || !u.p.uniform && pr === 'scale') continue; const r0 = rest(u, pr);
      for (let f = f0; f < f1; f++) { const v = tlVal(u, pr, f - u.start), k = f - c.start;
        out[pr].push([k, pr === 'scale' ? base.scale * v / (r0 || 100) : pr === 'rot' ? base.rot + v - r0 : pr === 'opacity' ? base.opacity * v / (r0 || 100) : [base.pos[0] + v[0] - r0[0], base.pos[1] + v[1] - r0[1]]]); } } }
  for (const pr in out) { if (!out[pr].length) continue; const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b), ks = out[pr].filter((e, i, A) => i === 0 || i === A.length - 1 || !eq(e[1], A[i - 1][1]) || !eq(e[1], A[i + 1][1]));
    if (ks.some(e => !eq(e[1], base[pr]))) c.kf[pr] = ks.map(([k, v]) => [k, Array.isArray(v) ? v.map(q => Math.round(q * 10) / 10) : Math.round(v * 100) / 100]); }
  c.bs = 2;                        // (it carries the effects now, but is not one of the Beat Sync cuts itself)
}
async function tlBsOffer(c) {
  if (!c || !tlIsV(c.track) || c.text || c.adj || TL.bsAsk === false) return; const unders = tlBsUnder(c); if (!unders.length) return;
  const yes = await kChoice('Apply the Beat Sync effects?', 'Do you want to apply the Beat Sync effects to this new clip? It gets the effects, the colour and the beat moves (thumps, zooms, transitions) of the cuts underneath it, at the same moments.', 'Yes, apply them', 'No');
  if (!yes || !TL.clips.includes(c)) return; tlPush(); tlBsApply(c, tlBsUnder(c)); tlChanged(); toast('The Beat Sync effects are on the new clip. Ctrl+Z takes them off again.', 'ok');
}
/* ================================================================ Timeline -> Beat Sync
   Your manual cuts become the Beat Sync grid: the song is the (longest) audio clip on the timeline, the cut points are where a
   picture starts, each cut gets the clip that is on screen there (same start in the clip, same speed), text clips become text layers.
   The song is analyzed for its beats, so Kiru can also tell you how many of your cuts already sit on one. */
/* the Timeline's "Animation in / out" of a clip, as the Beat Sync Animation box understands it */
function tlMgToMo(c) {
  const mg = c.mg; if (!mg) return null; const mo = MO0();
  const IN = { slidel: 'slide-right', slider: 'slide-left', slideu: 'slide-up', slided: 'slide-down', drop: 'slide-down', pop: 'scale-up', zoom: 'scale-down', fade: 'fade', spin: 'rotate' };
  const OUT = { slidel: 'slide-left', slider: 'slide-right', slideu: 'slide-down', slided: 'slide-up', drop: 'slide-up', pop: 'scale-down', zoom: 'scale-up', fade: 'fade', spin: 'rotate' };
  for (const sd of ['in', 'out']) { const o = mg[sd]; if (!o || !o.t || o.t === 'none') continue; const e = o.e === 'auto' || !o.e ? (TL_MGDEF[o.t] || ['smooth'])[0] : o.e;
    mo[sd] = { act: (sd === 'in' ? IN : OUT)[o.t] || 'fade', dur: Math.round((o.n || 14) / FPS * 100) / 100, ease: e === 'snappy' ? 'snappy' : /overshoot|spring|bounce/.test(e) ? 'bounce' : 'smooth', delay: Math.round((o.d || 0) / FPS * 100) / 100 }; }
  return moOn(mo) ? mo : null;
}
async function tlToBeatSync() {
  const vids = TL.clips.filter(c => tlIsV(c.track) && !c.text && !c.adj && (tlMediaOf(c) || {}).status === 'ready' && !(TL.tracks[c.track] || {}).off).sort((a, b) => a.start - b.start);
  if (!vids.length) { toast('The timeline has no video clips yet. Put your clips and your song on it first, then Send to Beat Sync.', 'bad'); return; }
  const songC = TL.clips.filter(c => !tlIsV(c.track) && (tlMediaOf(c) || {}).kind === 'audio' && (tlMediaOf(c) || {}).status === 'ready').sort((a, b) => b.dur - a.dur)[0];
  if (!songC) { toast('Beat Sync needs a song: drop your music onto an audio track (A1) under the clips, then click Send to Beat Sync again.', 'bad'); return; }
  if (S.an && Object.keys(S.cut).length && !confirm('Beat Sync already has an edit.\n\nReplace it with the cuts of this timeline? (Ctrl+Z in Beat Sync brings the old edit back.)')) return;
  const btn = $('#tl-tobs'), lab = btn.innerHTML; btn.disabled = true; btn.innerHTML = '<span class="spin" style="display:inline-block;width:13px;height:13px;vertical-align:-2px"></span> Reading the song&hellip;';
  try {
    tlPause(); pause();
    const sm = tlMediaOf(songC), f0 = Math.max(vids[0].start, songC.start), f1 = Math.min(Math.max(...vids.map(c => c.start + c.dur)), songC.start + songC.dur);
    if (f1 - f0 < FPS) throw new Error('The song and the clips barely overlap on the timeline. Slide the song under the clips first.');
    const tOf = f => songC.in + (f - songC.start) / FPS;          // timeline frame -> time in the song
    // 1. the song
    let j = await fetch('/api/song/from_audio/' + sm.id, { method: 'POST' }).then(r => r.json());
    if (!j.id) throw new Error(j.error || 'The song could not be read.');
    const a0 = clamp(tOf(f0), 0, j.duration), b0 = clamp(tOf(f1), 0, j.duration); if (b0 - a0 < MIN_RANGE) throw new Error('That part of the song is too short to analyze.');
    S.song = j; j.size = 0; ovCache = null; audio.src = j.url; $('#song-name').textContent = j.name; $('#song-name').title = j.name; $('#song-chip').classList.remove('hidden');
    const r = await fetch(`/api/song/${j.id}/analyze`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ start: a0, end: b0 }) }), an = await r.json();
    if (!r.ok) throw new Error(an.error || 'The song could not be analyzed.');
    S.scaffold = null; songAnalyzed(an); S.a = an.a0; S.b = an.b0;
    // 2. the grid = your cuts (where a picture starts), as times in the song
    const total = Math.round((S.b - S.a) * FPS), fz = f0;          // timeline frame fz = Beat Sync frame 0
    const cutF = [...new Set(vids.map(c => c.start - fz).filter(f => f > 2 && f < total - 2))].sort((a, b) => a - b).filter((f, i, A) => !i || f - A[i - 1] >= 3);
    const base = S.macros[0] || {}, m = { id: ++macroSeq, start: S.an.a0, end: S.an.b0, label: base.label || 'Verse', energy: base.energy || 0.5, rate: 'manual', prate: base.prate || '1', edits: emptyEdits(), pedits: emptyEdits() };
    m.edits.added = cutF.map((f, i) => ({ id: 'tc' + i, t: S.a + f / FPS }));
    S.macros = [m]; S.msel = 0; S.cut = {}; S.trans = {}; S.topt = {}; S.tflash = {}; S.macroTrans = {}; S.macroFlash = {}; S.transDefault = 'none'; S.govs = [];
    if (ASPECTS[TL.orient] && TL.orient !== S.orient) setOrient(TL.orient);
    recolor(); rebuild(true);
    // 3. every cut gets the clip that is on screen there
    const adopt = async mm => { let e = S.bin.find(x => x.id === mm.id); if (e) return e;
      const info = await fetch('/api/clip/' + mm.id).then(q => q.json()); if (!info || !info.id) return null;
      e = { lid: 'c' + (++binSeq), name: mm.name, color: CLIP_COLORS[(binSeq - 1) % CLIP_COLORS.length], size: 0 }; binHydrate(e, info); if (e.status !== 'ready') return null;
      S.bin.push(e); S.binById[e.lid] = e; return e; };
    let filled = 0;
    for (const s of S.sections) {
      const f = fz + s.f0, mid = fz + (s.f0 + s.f1) / 2;
      const c = vids.filter(x => Math.abs(x.start - f) <= 2).sort((a, b) => TL_ROWS.indexOf(a.track) - TL_ROWS.indexOf(b.track))[0]          // the clip that starts on this cut (the top one)...
             || vids.filter(x => x.start <= mid && x.start + x.dur > mid).sort((a, b) => TL_ROWS.indexOf(a.track) - TL_ROWS.indexOf(b.track))[0];   // ...else whatever is on screen
      if (!c) continue;
      if (c.tr && tlTrOk(c.tr.t) && tlTrOf(c) && Math.abs(c.start - f) <= 2) { const i = S.sections.indexOf(s), pk = i > 0 ? pairKey(S.sections[i - 1]) : null; if (pk) S.trans[pk] = c.tr.t; }   // its 3D / shape / motion-graphic transition comes along
      const e = await adopt(tlMediaOf(c)); if (!e) continue;
      const cm = tlMediaOf(c), k0 = Math.min((tlW() / (cm.w || tlW())), (tlH() / (cm.h || tlH()))), cover = Math.max(tlW() / ((cm.w || tlW()) * k0), tlH() / ((cm.h || tlH()) * k0)) * 100;
      const rec = S.cut[s.key] = { b: e.lid, fill: (c.p.uniform !== false && c.p.scale < (100 + cover) / 2 - 0.5) ? 'fit' : 'crop', speed: clamp(c.speed || 1, SPEED_MIN, SPEED_MAX), sync: false,
        start: Math.max(0, Math.round((c.in + tlSrcOff(c, Math.max(0, f - c.start) / FPS)) * 100) / 100), layout: 'single' };
      if (c.p.mute) rec.mute = true; if (c.p.volume != null && c.p.volume !== 100) rec.vol = clamp(Math.round(c.p.volume), 0, 200);
      if (tlCurveOn(c) && Math.abs(c.start - f) <= 2 && Math.abs(c.dur - (s.f1 - s.f0)) <= 2) rec.curve = { on: true, v: c.curve.v.slice(), u: curveU(c.curve).slice(), ease: c.curve.ease !== false };
      { const mo = tlMgToMo(c); if (mo) rec.mo = mo; }
      const lf = (c.fx || []).filter(x => x.on !== false && BS_LFX.includes(x.t)); if (lf.length) rec.lfx = lf.map(x => ({ t: x.t, on: true, a: x.a, s: x.s, sp: x.sp, seed: x.seed, m: x.m, col: x.col, col2: x.col2 }));
      filled++;
    }
    // 4. text clips -> text layers
    for (const c of TL.clips.filter(x => x.text && tlIsV(x.track))) { const g0 = clamp(c.start - fz, 0, total - 2), g1 = clamp(c.start + c.dur - fz, g0 + 2, total); if (g1 - g0 < 2) continue;
      const o = { f0: g0, f1: g1, x: Math.round(c.p.pos[0]), y: Math.round(c.p.pos[1]), scale: c.p.scale || 100, op: c.p.opacity == null ? 100 : c.p.opacity, hide: false,
        anim: JSON.parse(JSON.stringify(c.anim || tlAnimDefaults())), t: JSON.parse(JSON.stringify(c.text)) }; { const mo = tlMgToMo(c); if (mo) o.mo = mo; } S.govs.push(o); }
    S.audio.song = clamp(Math.round(songC.p.volume == null ? 100 : songC.p.volume), 0, 200);
    recalc(); setAppMode('video'); setPhase('clips'); renderBin(); refreshClipUI(); histReset();
    // how do your cuts sit on the music?
    const beats = (S.an.beats || []).map(b => b[0]), on = cutF.filter(f => { const t = S.a + f / FPS; return beats.some(b => Math.abs(b - t) <= 2.01 / FPS); }).length;
    toast(`Your timeline is in Beat Sync: ${S.sections.length} cuts from your ${cutF.length + 1} shots, ${filled} with their clip` + (S.govs.length ? `, ${S.govs.length} text layer${S.govs.length > 1 ? 's' : ''}` : '') + '.' +
      (cutF.length ? `<br><b>${on} of ${cutF.length}</b> cuts land on a beat of the song (within 2 frames).` + (on < cutF.length ? ' Drag a cut in <b>Structure</b> to snap it onto one.' : '') : '') +
      '<br>Transitions are plain cuts: choose them in step 3. Keyframes and effects that Beat Sync has no twin for stay on the Timeline.', 'ok');
    return { cuts: S.sections.length, filled, onBeat: on, shots: cutF.length + 1 };
  } catch (e) { toast('Could not send to Beat Sync: ' + esc(e.message), 'bad'); return null; }
  finally { btn.disabled = false; btn.innerHTML = lab; }
}
$('#tl-tobs').onclick = tlToBeatSync;
/* ---------------------------------------------------------------- Timeline autosave (survives a page reload while Kiru keeps running) */
const TL_SAVE = 'kiru.timeline' + KSFX; let tlSaved = '';
function tlAutosave() {
  if (KNEST) return;
  if (!TL.clips.length) { if (tlSaved) { tlSaved = ''; try { localStorage.removeItem(TL_SAVE); } catch (e) {} } return; }
  const o = { snap: tlSnap(), orient: TL.orient, seq: TL.seq, markIn: TL.markIn == null ? null : TL.markIn, markOut: TL.markOut == null ? null : TL.markOut,
    media: TL.media.filter(m => m.status === 'ready').map(m => ({ lid: m.lid, id: m.id, name: m.name, kind: m.kind, url: m.url, dur: m.dur, w: m.w, h: m.h, audio: !!m.audio, thumb: m.thumb, image: m.image, peaks: m.kind === 'audio' ? m.peaks : undefined, peakRate: m.peakRate })) };
  const js = JSON.stringify(o); if (js === tlSaved) return; tlSaved = js; try { localStorage.setItem(TL_SAVE, js); } catch (e) {}
}
setInterval(tlAutosave, 5000); window.addEventListener('beforeunload', tlAutosave);
(async function tlRestoreSaved() {
  let o = null; try { if (localStorage.getItem('kiru.noRestore')) return; o = JSON.parse(localStorage.getItem(TL_SAVE) || 'null'); } catch (e) {}
  if (!o || !o.snap || !Array.isArray(o.media)) return;
  let chk = null; try { chk = await fetch('/api/project/check', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ clips: o.media.filter(m => m.kind !== 'audio').map(m => m.id), audios: o.media.filter(m => m.kind === 'audio').map(m => m.id) }) }).then(r => r.json()); } catch (e) { return; }
  const alive = m => m.kind === 'audio' ? chk.audios && chk.audios[m.id] : chk.clips && chk.clips[m.id] && chk.clips[m.id].status === 'ready';
  if (!o.media.every(alive)) { try { localStorage.removeItem(TL_SAVE); } catch (e) {} return; }      // Kiru was restarted: its temp files are gone
  if (TL.clips.length) return;
  for (const m0 of o.media) { const m = Object.assign({ status: 'ready' }, m0); if (m.kind === 'photo') { m.img = new Image(); m.img.src = m.image || m.url; }
    if (m.thumb) { m.thumbImg = new Image(); m.thumbImg.src = m.thumb; m.thumbImg.onload = () => { TL.dirtyTL = true; }; } TL.media.push(m); TL.mediaById[m.lid] = m; }
  TL.seq = Math.max(TL.seq, o.seq || 0); TL.orient = ASPECTS[o.orient] ? o.orient : 'landscape'; TL.markIn = o.markIn; TL.markOut = o.markOut;
  tlRestore(o.snap); TL.undo = []; TL.redo = []; tlPaintUndo(); tlSaved = '';
  let mode = null; try { mode = localStorage.getItem('kiru.mode'); } catch (e) {}
  if (mode === 'timeline' && !S.an) { setAppMode('timeline'); requestAnimationFrame(() => tlFit()); }
})();
/* ---------------------------------------------------------------- Beat Sync <-> Timeline */
