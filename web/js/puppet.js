/* ============================================================ Puppet: cut-out characters that bounce to the beat
   A character is a stack of separate parts (head, ears, eyes, mouth, body, arms, legs). Every part hangs on another one
   and turns, moves and squashes round its own joint. The Bounce drives them all from the beat: every part a little
   after the one it hangs on (follow-through), with springy overshoot. Keyframes (Animate) add hand-made poses on top.
   The loop is made into a clip (see-through or on a colour) for Beat Sync or the Timeline. */
const PUP = { parts: [], img: {}, thumbs: {}, keys: {}, seq: 0, sel: null, selKey: -1, mode: 'build', tool: 'move', t: 0, playing: false, song: false,
  B: { on: true, preset: 'groove', bnc: 55, sm: 60, lag: 50, amp: 100, sq: 100, every: 1, blink: true, mouth: true },
  bpm: 120, len: 4, shape: 'square', bg: { k: 'none', c: '#2b3a8f', shp: 'circle', sc: '#5cc9bd', pop: true },
  poses: [], pi: 0, src: 'keys', P: { loop: 'loop', over: 35, ik: true, ghost: true, feet: true }, still: null,
  undo: [], redo: [], loaded: false, looping: false, busy: false, taps: [], hitCache: {}, drag: null };
const PUP_ROLES = [['body', 'Body'], ['head', 'Head'], ['eye', 'Eye'], ['mouth', 'Mouth'], ['ear', 'Ear / hair'], ['armL', 'Arm (left)'], ['armR', 'Arm (right)'], ['legL', 'Leg (left)'], ['legR', 'Leg (right)'], ['other', 'Other (follows)']];
const PUP_PRESETS = {             // per role: rot = turn on the hit, alt = turns the other way every other hit, mir = the right one mirrors the left,
  groove: { name: 'Groove', mul: 1, roles: { body: { cyc: 6, per: 2, same: 1, cx: 16, dcy: 14, sqc: 0.7 }, head: { cyc: -9, per: 2, same: 1, dcy: 5 }, ear: { cyc: 9, per: 2, same: 1 }, armL: { cyc: 17, per: 2, same: 1 }, armR: { cyc: 17, per: 2, same: 1 }, mouth: { open: 0.4 } } },
  walk:  { name: 'Walk', mul: 1, roles: { body: { cyc: 2.5, per: 2, same: 1, dcy: 13 }, head: { cyc: -3.5, per: 2, same: 1, dcy: 3 }, ear: { cyc: 9, per: 2, same: 1 }, armL: { cyc: 26, per: 2 }, armR: { cyc: 26, per: 2 }, legL: { cyc: -21, per: 2 }, legR: { cyc: -21, per: 2 }, mouth: { open: 0.3 } } },
  bop:   { name: 'Head bob', mul: 1, roles: { body: { dy: 18, sq: 1.3 }, head: { alt: 8, dy: 12 }, ear: { alt: 22 }, armL: { rot: 16, mir: 1 }, armR: { rot: 16, mir: 1 }, legL: {}, legR: {}, mouth: { open: 0.6 } } },
  sway:  { name: 'Sway', mul: 1, roles: { body: { alt: 10, dy: 8, sq: 0.6 }, head: { alt: -12, dy: 4 }, ear: { alt: 26 }, armL: { alt: 24 }, armR: { alt: 24 }, legL: { alt: -6 }, legR: { alt: -6 }, mouth: { open: 0.45 } } },
  kick:  { name: 'Leg kick', mul: 1, roles: { body: { alt: -7, dy: 10, sq: 0.8 }, head: { alt: 9, dy: 6 }, ear: { alt: 22 }, armL: { rot: 14, mir: 1 }, armR: { rot: 14, mir: 1 }, legL: { kick: 48 }, legR: { kick: 48 }, mouth: { open: 0.55 } } },
  laugh: { name: 'Laugh', mul: 0.5, roles: { body: { dy: 10, sq: 2 }, head: { alt: 7, dy: 14 }, ear: { alt: 24 }, armL: { rot: 10, mir: 1 }, armR: { rot: 10, mir: 1 }, mouth: { open: 1 } } },
  shock: { name: 'Shock', mul: 4, roles: { body: { dy: -20, sq: -1.4 }, head: { dy: -28, shake: 4 }, ear: { rot: 32, mir: 1 }, armL: { rot: -40, mir: 1 }, armR: { rot: -40, mir: 1 }, legL: { rot: 9, mir: 1 }, legR: { rot: 9, mir: 1 }, eye: { open: 0.4 }, mouth: { open: 1 } } },
  flail: { name: 'Flail', mul: 1, roles: { body: { cyc: 6, dy: 6, sq: 0.5 }, head: { cyc: -9 }, ear: { cyc: 22 }, armL: { cyc: 55, per: 0.5 }, armR: { cyc: 55, per: 0.5 }, legL: { cyc: 50, per: 0.5 }, legR: { cyc: 50, per: 0.5 }, mouth: { open: 0.8 } } },
  ride:  { name: 'Ride', mul: 1, roles: { body: { cyc: 9, per: 2, same: 1, dy: 4 }, head: { cyc: -5, per: 2, same: 1, dy: 3 }, ear: { cyc: 16, per: 2, same: 1 }, armL: { cyc: 4, per: 2, same: 1 }, armR: { cyc: 4, per: 2, same: 1 }, legL: {}, legR: {}, mouth: { open: 0.3 } } },
  dance: { name: 'Dance', mul: 1, roles: { body: { alt: 11, dy: 18, sq: 1.2 }, head: { alt: -13, dy: 7 }, ear: { alt: 28 }, armL: { alt: 42 }, armR: { alt: 42 }, legL: { kick: 28 }, legR: { kick: 28 }, mouth: { open: 0.7 } } } };
const pupWH = () => PUP.shape === 'landscape' ? [1920, 1080] : PUP.shape === 'portrait' ? [1080, 1920] : [1080, 1080];
const pupPart = id => PUP.parts.find(p => p.id === id);
const pupGroup = r => r === 'armL' || r === 'armR' || r === 'legL' || r === 'legR' ? r : r;
function pupDepth(p) { let d = 0, q = p; while (q && q.parent && d < 12) { q = pupPart(q.parent); d++; } return d; }
function pupSnap() { return JSON.stringify({ parts: PUP.parts, keys: PUP.keys, B: PUP.B, bpm: PUP.bpm, len: PUP.len, shape: PUP.shape, bg: PUP.bg, poses: PUP.poses, src: PUP.src, P: PUP.P }); }
function pupApplySnap(js) { const o = JSON.parse(js); PUP.multi = []; Object.assign(PUP, { parts: o.parts, keys: o.keys, B: o.B, bpm: o.bpm, len: o.len, shape: o.shape, bg: o.bg, poses: o.poses || [], src: o.src || 'keys', P: Object.assign({}, PUP.P, o.P || {}) }); PUP.pi = Math.max(0, Math.min(PUP.pi, PUP.poses.length - 1)); if (PUP.mode === 'poses' && !PUP.poses.length) PUP.mode = 'build'; if (PUP.sel && !pupPart(PUP.sel)) PUP.sel = null; PUP.selKey = -1; pupUI(); pupDirty(); }
function pupPush() { PUP.undo.push(pupSnap()); if (PUP.undo.length > 120) PUP.undo.shift(); PUP.redo = []; gPaint(); }
function pupUndo() { if (!PUP.undo.length) return; PUP.redo.push(pupSnap()); pupApplySnap(PUP.undo.pop()); gPaint(); }
function pupRedo() { if (!PUP.redo.length) return; PUP.undo.push(pupSnap()); pupApplySnap(PUP.redo.pop()); gPaint(); }

/* ---------- motion */
const PUP_SPR = {};
function pupSpring(tau, bnc) {           // the hit, as in Minus8's loops: a snap out ON the beat (fast, easing out), then a slow, smooth drift back
  const b = bnc / 100, up = 0.1 + 0.06 * (1 - b), t = Math.max(0, tau);                         // through the rest of the beat (never a jitter); bouncier = a snappier hit
  if (t < up) { const u = t / up; return 1 - Math.pow(1 - u, 3); }                                 //   and a small dip past rest on the way back
  const u = Math.min(1, (t - up) / (0.96 - up)), e = u * u * (3 - 2 * u);
  return (1 - e) - 0.32 * b * Math.sin(Math.PI * e) * e;
}
function pupSwing(tau, bnc, from, to) {  // pose to pose: travels to the new side fast and overshoots it a little, then holds
  const b = bnc / 100, u = Math.min(1, Math.max(0, tau) / 0.38), c = 1.2 + 2.2 * b;
  const e = u >= 1 ? 1 : 1 + (c + 1) * Math.pow(u - 1, 3) + c * Math.pow(u - 1, 2);
  return from + (to - from) * e;
}
function pupBounce(p, tb, H) {
  const o = { rot: 0, dx: 0, dy: 0, sx: 1, sy: 1, open: 0, s: 0, free: 0 }, B = PUP.B;
  if (!B.on || PUP.restNow || PUP.still != null) return o;
  const pre = PUP_PRESETS[B.preset] || PUP_PRESETS.bop, P = Math.max(0.25, B.every * pre.mul), c = pre.roles[p.role] || (p.role === 'eye' ? pre.roles.eye : null) || {};
  const lag = B.lag / 100, ear = p.role === 'ear';
  const tp = tb - (lag * 0.16 * P * pupDepth(p) + (ear ? lag * 0.14 * P : 0));
  const k = Math.floor(tp / P), tau = tp / P - k, side = ((k % 2) + 2) % 2 ? -1 : 1, sm = Math.max(0, Math.min(1, (B.sm || 0) / 100));
  const s = pupSpring(tau, ear ? Math.min(100, B.bnc + 25) : B.bnc) * (1 - sm) + (0.5 + 0.5 * Math.cos(2 * Math.PI * tau)) * sm;      // Smoothness blends the snap into one long wave per beat
  const A = (B.amp / 100) * (p.w8 == null ? 1 : p.w8), sc = H / 1080, lr = /R$/.test(p.role) ? -1 : 1;
  o.s = s;
  o.rot = A * ((c.rot || 0) * (c.mir ? lr : 1) * s + (c.alt || 0) * (pupSwing(tau, ear ? Math.min(100, B.bnc + 25) : B.bnc, -side, side) * (1 - sm) + side * -Math.cos(Math.PI * tau) * sm));       // rocking: from one side to the other, then held
  if (c.kick) { const mine = lr === 1 ? side === 1 : side === -1; o.rot += A * c.kick * lr * (mine ? s : 0.12 * s); }
  if (c.cyc) o.rot += A * c.cyc * Math.sin(2 * Math.PI * tp / (P * (c.per || 1)) + (lr === -1 && !c.same ? Math.PI : 0));      // continuous swinging (flailing limbs, a rider leaning): it never stops, the beat sets its speed
  const wave = 2 * Math.PI * tp / (P * (c.per || 1)), hop = 0.5 - 0.5 * Math.cos(2 * Math.PI * tp / P);
  o.free = c.kick || c.cyc || c.rot || c.alt ? 1 : 0;
  if (c.shake) o.rot += A * c.shake * (1 - sm) * Math.sin(tb * Math.PI * 12) * Math.max(0, 1 - tau * 1.6);
  o.dy = A * ((c.dy || 0) * s + (c.dcy || 0) * hop) * sc; o.dx = A * ((c.dx || 0) * side * s + (c.cx || 0) * Math.sin(wave)) * sc;
  const q = (B.sq / 100) * ((c.sq || 0) * s + (c.sqc || 0) * hop) * Math.min(1.5, A); o.sy = 1 - 0.12 * q; o.sx = 1 + 0.08 * q;
  if (c.open) o.open = c.open * Math.max(0, s) * Math.min(1.5, A);
  if (p.role === 'mouth' && B.mouth && !c.open) o.open = 0.55 * Math.max(0, s);
  if (p.role === 'mouth' && !B.mouth) o.open = 0;
  return o;
}
const PUP_EASE = { smooth: t => t * t * (3 - 2 * t), pop: t => { const c = 1.9; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); }, hold: t => 0, linear: t => t };
function pupKeyed(p, tb) {             // the keyframed pose at tb (the loop wraps round: the last key flows into the first)
  const ks = PUP.keys[p.id]; if (!ks || !ks.length || PUP.restNow) return null;
  const L = PUP.len, t = ((tb % L) + L) % L;
  if (ks.length === 1) return { ...PUP_REST, ...ks[0] };
  let i = ks.findIndex(k => k.b > t); if (i < 0) i = ks.length;
  const a = ks[(i - 1 + ks.length) % ks.length], b = ks[i % ks.length];
  let span = b.b - a.b; if (span <= 0) span += L; let u = t - a.b; if (u < 0) u += L;
  const e = (PUP_EASE[a.e] || PUP_EASE.pop)(Math.max(0, Math.min(1, u / span)));
  const m = (x, y) => x + (y - x) * e;
  return { rot: m(a.rot, b.rot), dx: m(a.dx, b.dx), dy: m(a.dy, b.dy), sx: m(a.sx, b.sx), sy: m(a.sy, b.sy), free: m(a.rot ? 1 : 0, b.rot ? 1 : 0) };
}
/* ---------- poses: the whole character is posed by hand, Kiru moves it from pose to pose.
   A pose keeps, for every part that differs from rest, how it is turned / moved / sized (v), and if wanted its own stacking order, hidden parts and second drawings.
   mv = beats it takes to get INTO the pose, hd = beats it stays there, e = how it gets there. */
const PUP_REST = { rot: 0, dx: 0, dy: 0, sx: 1, sy: 1, free: 0 }, pupV = (o, k) => o[k] == null ? PUP_REST[k] : o[k];      // free = a leg off the ground
const PUP_FEEL = [['flow', 'Flow', 'Glides through the pose without stopping: one long, smooth movement'], ['soft', 'Soft', 'Starts and lands gently'], ['snap', 'Snappy', 'Shoots off, goes a little too far and settles'], ['spring', 'Bouncy', 'Wobbles like a spring when it arrives'], ['jump', 'Jump', 'No movement in between: the pose is simply there']];
const pupPosesOn = () => PUP.src === 'poses' && PUP.poses.length > 0;
function pupSteps() {                  // the poses laid out in time: [{ i, a: arrives, b: leaves }], and how long it all takes
  const Q = PUP.poses, n = Q.length, seq = Q.map((_, i) => i); if (PUP.P.loop === 'ping' && n > 2) for (let i = n - 2; i > 0; i--) seq.push(i);
  let t = 0; const st = seq.map((i, j) => { if (j) t += Q[i].mv; const a = t; t += Q[i].hd; return { i, a, b: t }; });
  if (n < 2) return { st, L: 4 };
  if (PUP.P.loop === 'once') t += pupLag() * Math.max(0, ...PUP.parts.map(pupDepth)); else t += Q[0].mv;
  return { st, L: Math.max(0.25, t) };
}
const pupLag = () => PUP.P.over / 100 * 0.3;
const pupLen = () => pupPosesOn() ? pupSteps().L : PUP.len;
function pupSpan(tb, lag) {            // where the animation is at beat tb: resting in one pose, or on the way between two
  const { st, L } = pupSteps(), once = PUP.P.loop === 'once', n = st.length; let t = once ? Math.max(0, Math.min(tb >= L ? (PUP.playing ? tb % L : L) : tb, L) - lag) : (((tb - lag) % L) + L) % L;
  let j = 0; while (j < n - 1 && st[j + 1].a <= t) j++;
  if (t <= st[j].b || (once && j === n - 1) || n < 2) return { st, L, j, u: 0 };
  const nx = (j + 1) % n, ta = j + 1 < n ? st[j + 1].a : L; return { st, L, j, nx, u: Math.max(0, Math.min(1, (t - st[j].b) / Math.max(1e-6, ta - st[j].b))), d: ta - st[j].b };
}
function pupPosed(p, tb) {
  const Q = PUP.poses, V = i => (Q[i] && Q[i].v[p.id]) || PUP_REST;
  if (PUP.still != null) return V(PUP.still);
  const g = pupSpan(tb, pupLag() * pupDepth(p)), A = V(g.st[g.j].i); if (!g.u) return A;
  const to = Q[g.st[g.nx].i], B = V(g.st[g.nx].i), u = g.u, once = PUP.P.loop === 'once', n = g.st.length; let f;
  if (to.e === 'flow') {               // a curve through the poses: it only slows down where the pose holds
    const pr = g.j > 0 ? g.j - 1 : once ? -1 : n - 1, nn = g.nx + 1 < n ? g.nx + 1 : once ? -1 : 0, C = pr < 0 ? A : V(g.st[pr].i), D = nn < 0 ? B : V(g.st[nn].i);
    const gap = (x, y) => Math.max(1e-6, x < y ? g.st[y].a - g.st[x].b : g.L - g.st[x].b + g.st[y].a), d0 = pr < 0 ? 0 : gap(pr, g.j), d2 = nn < 0 ? 0 : gap(g.nx, nn);
    const s0 = pr < 0 || g.st[g.j].b - g.st[g.j].a > 1e-6 ? 0 : g.d / (d0 + g.d), s1 = nn < 0 || g.st[g.nx].b - g.st[g.nx].a > 1e-6 ? 0 : g.d / (g.d + d2);
    const u2 = u * u, u3 = u2 * u, h0 = 2 * u3 - 3 * u2 + 1, h1 = u3 - 2 * u2 + u, h2 = -2 * u3 + 3 * u2, h3 = u3 - u2;
    f = k => h0 * pupV(A, k) + h1 * (pupV(B, k) - pupV(C, k)) * s0 + h2 * pupV(B, k) + h3 * (pupV(D, k) - pupV(A, k)) * s1;
  } else {
    const e = to.e === 'snap' ? PUP_EASE.pop(Math.min(1, u * 1.25)) : to.e === 'spring' ? 1 - Math.exp(-6 * u) * (Math.cos(u * 14) + 6 / 14 * Math.sin(u * 14)) * (1 - u * u) : to.e === 'jump' ? 0 : PUP_EASE.smooth(u);
    f = k => pupV(A, k) + (pupV(B, k) - pupV(A, k)) * e;
  }
  return { rot: f('rot'), dx: f('dx'), dy: f('dy'), sx: Math.max(0.02, f('sx')), sy: Math.max(0.02, f('sy')), free: Math.max(0, Math.min(1, f('free'))) };
}
function pupPoseNow(tb) {              // the pose whose stacking order, hidden parts and second drawings count at beat tb (they change half-way)
  if (!pupPosesOn() || PUP.restNow) return null; if (PUP.still != null) return PUP.poses[PUP.still] || null;
  const g = pupSpan(tb, 0); return PUP.poses[g.st[g.u >= 0.5 && PUP.poses[g.st[g.nx].i].e !== 'jump' ? g.nx : g.j].i];
}
function pupOrder(q) {                 // back to front; parts made after the pose was (a new cut) sit right in front of what they hang on
  if (!q || !q.ord) return PUP.parts; const L = q.ord.map(pupPart).filter(Boolean);
  for (const p of PUP.parts) if (!L.includes(p)) { const i = L.findIndex(o => o.id === p.parent); L.splice(i < 0 ? L.length : i + 1, 0, p); } return L;
}
function pupBlink(tb) {                // once a loop (twice in long loops): closed for about a sixth of a second
  if (!PUP.B.blink || PUP.restNow || PUP.still != null) return 0; const L = pupLen(), t = ((tb % L) + L) % L, d = 0.17 * PUP.bpm / 60;
  let best = 0; for (const c of L >= 8 ? [L * 0.2, L * 0.66] : [L * 0.62]) { const x = Math.abs(t - c) / (d / 2); if (x < 1) best = Math.max(best, 1 - x * x); }
  return best;
}
const PUP_AX = new Map(), pupLimb = p => /^(arm|leg)/.test(p.role);
function pupAxis(p) {                  // which way the part runs from its joint (u), how long it is (L) and how thick (h, half its width)
  const key = p.img + '|' + Math.round(p.px) + '|' + Math.round(p.py) + '|' + p.role, cv = PUP.img[p.img], old = PUP_AX.get(key); if (old && old.cv === cv) return old;
  let r = { u: [0, 1], L: 1, h: 1, cv }; if (cv) {
    const a = pupAlpha(p.img), st = Math.max(1, Math.round(Math.max(a.w, a.h) / 90)), P = []; let mx = 0, my = 0;
    for (let y = 0; y < a.h; y += st) for (let x = 0; x < a.w; x += st) if (a.d[(y * a.w + x) * 4 + 3] > 100) { P.push([x - p.px, y - p.py]); mx += x - p.px; my += y - p.py; }
    if (P.length) { mx /= P.length; my /= P.length; const m = Math.hypot(mx, my); let u = m > 0.08 * Math.max(a.w, a.h) && p.role !== 'body' ? [mx / m, my / m] : p.role === 'body' || p.role === 'head' ? [0, -1] : [0, 1];
      const pr = P.map(q => q[0] * u[0] + q[1] * u[1]).sort((x, y) => x - y), L = Math.max(4, pr[Math.floor(pr.length * 0.995)]); r = { u, L, h: P.length * st * st / Math.max(4, pr[pr.length - 1] - pr[0]) / 2, cv }; } }
  if (PUP_AX.size > 300) PUP_AX.clear(); PUP_AX.set(key, r); return r;
}
function pupPose(tb, H) {              // every part's frame (without its own squash) and drawing matrix at beat tb. The pieces keep their shape: they turn at their joints
  const out = {}, done = new Set(), D = Math.PI / 180, rest = PUP.restNow, feet = PUP.P.feet !== false && !rest, body = PUP.parts.find(p => p.role === 'body'), norm = a => Math.atan2(Math.sin(a), Math.cos(a));
  const go = p => {
    if (out[p.id]) return out[p.id]; if (done.has(p.id)) return null; done.add(p.id);
    const par = p.parent ? pupPart(p.parent) : null, pp = par ? go(par) : null;
    const mo = pupBounce(p, tb, H), ky = pupPosesOn() ? (rest ? null : pupPosed(p, tb)) : pupKeyed(p, tb), g = k => ky ? pupV(ky, k) : PUP_REST[k];
    let rot = mo.rot + g('rot'), sx = mo.sx * g('sx'), sy = mo.sy * g('sy'); const dx = mo.dx + g('dx'), dy = mo.dy + g('dy'), leg = /^leg/.test(p.role), low = pp && pupLimb(p) && par.role === p.role;
    if (low && pp.knee != null) rot = rot * (1 - pp.stand) + pp.knee * pp.stand;
    let fr;
    if (pp) { const rx = (p.x - par.x) * pp.sx, ry = (p.y - par.y) * pp.sy; fr = pp.frame.translate(rx + dx, ry + dy).rotate(rot); }
    else {
      let x = p.x + dx, y = p.y + dy;
      if (leg && feet && body && body !== p && go(body)) { const b = out[body.id], a = b.frame.transformPoint(new DOMPoint((p.x - body.x) * b.sx, (p.y - body.y) * b.sy)); x += a.x - p.x; y += a.y - p.y; }      // a loose leg still hangs under the hips
      fr = new DOMMatrix().translate(x, y).rotate(rot);
    }
    const q = { frame: fr, sx, sy, rot, open: mo.open, s: mo.s };
    if (leg && !low && feet) {         // standing: the foot stays where it is, the hip and the knee turn
      const w = q.stand = 1 - Math.max(mo.free, g('free')), kn = PUP.parts.find(c => c.parent === p.id && c.role === p.role), ax = pupAxis(kn || p), J = kn || p;
      if (w > 0) {
        const o = fr.transformPoint(new DOMPoint(0, 0)), tx = J.x + ax.u[0] * ax.L * 0.96, ty = J.y + ax.u[1] * ax.L * 0.96, want = Math.atan2(ty - o.y, tx - o.x), d = Math.hypot(tx - o.x, ty - o.y); let turn;
        if (kn) { const a = Math.hypot(kn.x - p.x, kn.y - p.y), b = Math.hypot(tx - kn.x, ty - kn.y), dd = Math.max(Math.abs(a - b) + 1, Math.min(a + b - 0.01, d)), h0 = Math.atan2(kn.y - p.y, kn.x - p.x), s0 = Math.atan2(ty - kn.y, tx - kn.x), sg = norm(s0 - h0) > 0.03 ? -1 : norm(s0 - h0) < -0.03 ? 1 : /L$/.test(p.role) ? 1 : -1;
          const th = want + sg * Math.acos(Math.max(-1, Math.min(1, (a * a + dd * dd - b * b) / (2 * a * dd)))), sh = Math.atan2(o.y + Math.sin(want) * dd - (o.y + Math.sin(th) * a), o.x + Math.cos(want) * dd - (o.x + Math.cos(th) * a)); turn = norm(th - h0); q.knee = norm(sh - s0 - turn) / D; }
        else { const r0 = Math.atan2(ty - p.y, tx - p.x), L = Math.hypot(tx - p.x, ty - p.y); turn = norm(want - r0); q.sy *= 1 + (Math.max(0.8, Math.min(1.12, d / Math.max(1, L))) - 1) * w; }
        q.frame = fr = fr.rotate(norm(turn - Math.atan2(fr.b, fr.a)) / D * w);
      }
    }
    q.draw = fr.scale(q.sx, q.sy); return (out[p.id] = q);
  };
  for (const p of PUP.parts) go(p);
  return out;
}
function pupShapePath(x, kind, cx, cy, r) {
  x.beginPath();
  if (kind === 'circle') x.arc(cx, cy, r, 0, Math.PI * 2);
  else if (kind === 'cloud') { const n = 9; for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; x.moveTo(cx + Math.cos(a) * r * 0.72 + r * 0.34, cy + Math.sin(a) * r * 0.72); x.arc(cx + Math.cos(a) * r * 0.72, cy + Math.sin(a) * r * 0.72, r * 0.34, 0, Math.PI * 2); } x.moveTo(cx + r * 0.8, cy); x.arc(cx, cy, r * 0.8, 0, Math.PI * 2); }
  else { const n = 12; for (let i = 0; i <= n * 2; i++) { const a = i / (n * 2) * Math.PI * 2 - Math.PI / 2, rr = i % 2 ? r * 0.74 : r; i ? x.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr) : x.moveTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr); } x.closePath(); }
}
function pupDraw(x, W, H, tb, ui, bare) {
  x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, W, H);
  const bg = bare ? { k: 'none', shp: 'none' } : PUP.bg; if (bg.k === 'color') { x.fillStyle = bg.c; x.fillRect(0, 0, W, H); }
  if (bg.shp !== 'none' && PUP.parts.length) {
    const P = Math.max(0.5, PUP.B.every), k = Math.floor(tb / P), tau = tb / P - k;
    const sm_ = pupPosesOn() ? 1 : Math.min(1, (PUP.B.sm || 0) / 100), pop = bg.pop ? 1 + 0.06 * pupSpring(tau, 70) * (1 - sm_) + 0.03 * (0.5 + 0.5 * Math.cos(2 * Math.PI * tau)) * sm_ : 1, r = Math.min(W, H) * 0.36 * pop;
    let cx = W / 2, cy = H / 2; let y0 = 1e9, y1 = -1e9; const body = PUP.parts.find(p => p.role === 'body'); for (const p of PUP.parts) { const c = PUP.img[p.img]; if (!c || p.hide) continue; const l = pupAxis(p); if (p === body) { y0 = Math.min(y0, p.y - l.L); y1 = Math.max(y1, p.y); } else { y0 = Math.min(y0, p.y - p.py); y1 = Math.max(y1, p.y - p.py + c.height); } }
    if (body) { cx = body.x; cy = Math.min(H * 0.62, Math.max(H * 0.38, (y0 + y1) / 2 + r * 0.05)); }
    x.save(); x.translate(cx, cy); if (bg.shp === 'star') x.rotate(k * 0.12); pupShapePath(x, bg.shp, 0, 0, r); x.fillStyle = bg.sc; x.fill(); x.restore();
  }
  if (PUP.under) { x.globalAlpha = 0.3; x.drawImage(PUP.under, 0, 0); x.globalAlpha = 1; }        // the pose before, as a ghost
  const pose = pupPose(tb, H), blink = pupBlink(tb), pq = pupPoseNow(tb), order = pupOrder(pq); PUP.order = order; x.imageSmoothingQuality = 'high';
  for (const p of order) {
    if (p.hide || (pq && pq.off && pq.off[p.id])) continue; const q = pose[p.id]; if (!q) continue;
    let cv = PUP.img[p.img]; if (!cv) continue; let ey = 1;
    if (p.role === 'eye') { if (blink > 0.5 && p.alt && PUP.img[p.alt]) cv = PUP.img[p.alt]; else if (blink > 0) ey = 1 - 0.92 * blink; ey *= 1 + 0.3 * q.open; }
    if (p.role === 'mouth') { if (q.open > 0.3 && p.alt && PUP.img[p.alt]) cv = PUP.img[p.alt]; else if (!p.alt) ey = 1 + 0.9 * q.open; }
    if (pq && pq.alt && pq.alt[p.id] && p.alt && PUP.img[p.alt]) { cv = PUP.img[p.alt]; ey = 1; }
    x.setTransform(q.draw.scale(1, ey)); x.drawImage(cv, -p.px, -p.py);
  }
  x.setTransform(1, 0, 0, 1, 0, 0);
  if (ui) pupOverlay(x, pose, W, H);
  return pose;
}
function pupSelGroup() {                  // the selected parts (Ctrl / Shift click adds more); a part whose ancestor is also picked moves with it anyway
  const ids = [PUP.sel, ...(PUP.multi || [])].filter((id, i, a) => id && a.indexOf(id) === i && pupPart(id));
  return ids.map(pupPart).filter(p => !ids.some(o => o !== p.id && pupDescend(o).some(c => c.id === p.id)));
}
function pupInGroup(id) { return id && (id === PUP.sel || (PUP.multi || []).includes(id)); }
function pupPick(id, add) {            // click = only this one; Ctrl / Shift click = add or take away
  if (!add) { PUP.multi = []; PUP.sel = id; }
  else if (id) {
    if (id === PUP.sel) { const m = PUP.multi || []; PUP.sel = m.length ? m[0] : null; PUP.multi = m.slice(1); }
    else if ((PUP.multi || []).includes(id)) PUP.multi = PUP.multi.filter(x => x !== id);
    else if (!PUP.sel) PUP.sel = id; else PUP.multi = [...(PUP.multi || []), id];
  }
  PUP.selKey = -1; pupList(); pupSelPanel();
}
function pupOverlay(x, pose, W, H) {
  const k = W / 1080, sel = PUP.sel && pupPart(PUP.sel);
  if (PUP.lasso && PUP.lasso.length > 1) { x.beginPath(); PUP.lasso.forEach((q, i) => i ? x.lineTo(q.x, q.y) : x.moveTo(q.x, q.y)); x.closePath(); x.fillStyle = 'rgba(110,240,208,.16)'; x.fill(); x.setLineDash([12 * k, 8 * k]); x.lineWidth = 3 * k; x.strokeStyle = '#6ef0d0'; x.stroke(); x.setLineDash([]); }
  for (const p of PUP.parts) {                // every joint as a small dot (Build), the selected part boxed
    const q = pose[p.id]; if (!q || p.hide) continue; const o = q.frame.transformPoint(new DOMPoint(0, 0));
    const gs = p !== sel && pupInGroup(p.id);
    if (PUP.mode === 'build' || p === sel || gs) { x.beginPath(); x.arc(o.x, o.y, (p === sel || gs ? 9 : 5.5) * k, 0, Math.PI * 2); x.fillStyle = p === sel || gs ? '#6ef0d0' : 'rgba(255,255,255,.75)'; x.fill(); x.lineWidth = 2.5 * k; x.strokeStyle = 'rgba(10,10,20,.85)'; x.stroke(); }
    if (p === sel || gs) {
      const cv = PUP.img[p.img]; if (!cv) continue; const m = q.draw;
      const pts = [[-p.px, -p.py], [cv.width - p.px, -p.py], [cv.width - p.px, cv.height - p.py], [-p.px, cv.height - p.py]].map(([a, b]) => m.transformPoint(new DOMPoint(a, b)));
      x.beginPath(); pts.forEach((pt, i) => i ? x.lineTo(pt.x, pt.y) : x.moveTo(pt.x, pt.y)); x.closePath(); x.setLineDash([10 * k, 7 * k]); x.lineWidth = 2.5 * k; x.strokeStyle = 'rgba(110,240,208,.9)'; x.stroke(); x.setLineDash([]);
      const par = p.parent && pupPart(p.parent), pq = par && pose[par.id];
      if (pq) { const a = pq.frame.transformPoint(new DOMPoint(0, 0)); x.beginPath(); x.moveTo(a.x, a.y); x.lineTo(o.x, o.y); x.strokeStyle = 'rgba(110,240,208,.55)'; x.lineWidth = 2 * k; x.stroke(); }
    }
  }
}

/* ---------- the stage */
const pupCv = $('#pup-cv'), pupX = pupCv.getContext('2d');
function pupSize() {
  const [W, H] = pupWH(), v = $('#pup-view'), r = v.getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1);
  const k = Math.min((r.width - 28) / W, (r.height - 28) / H, 1) * dpr, w = Math.max(2, Math.round(W * k)), h = Math.max(2, Math.round(H * k));
  if (pupCv.width !== w || pupCv.height !== h) { pupCv.width = w; pupCv.height = h; }
  pupCv.style.width = Math.round(w / dpr) + 'px'; pupCv.style.height = Math.round(h / dpr) + 'px';
}
function pupFrame() {
  const [W, H] = pupWH(), k = pupCv.width / W;
  pupX.setTransform(1, 0, 0, 1, 0, 0); pupX.clearRect(0, 0, pupCv.width, pupCv.height);
  const off = PUP.off && PUP.off.width === W && PUP.off.height === H ? PUP.off : (PUP.off = imCanvas(W, H)), ox = off.getContext('2d');
  PUP.restNow = PUP.mode === 'build' && !PUP.playing;           // Build, stopped: the parts at rest, so they are easy to place
  const pz = PUP.mode === 'poses' && !PUP.playing && PUP.poses.length > 0;                      // Poses, stopped: exactly the chosen pose, nothing on top
  if (pz) {
    PUP.pi = Math.max(0, Math.min(PUP.pi, PUP.poses.length - 1)); const bf = PUP.pi - 1;
    if (PUP.P.ghost && bf >= 0) { const g = PUP.gh && PUP.gh.width === W && PUP.gh.height === H ? PUP.gh : (PUP.gh = imCanvas(W, H)); PUP.still = bf; pupDraw(g.getContext('2d'), W, H, 0, false, true); PUP.under = g; }
    PUP.still = PUP.pi;
  }
  PUP.pose = pupDraw(ox, W, H, PUP.t, true); PUP.restNow = false; PUP.still = null; PUP.under = null;
  pupX.imageSmoothingQuality = 'high'; pupX.drawImage(off, 0, 0, pupCv.width, pupCv.height);
  if (PUP.mode === 'poses') pupPosesTick(); else { pupStrip(); $('#pup-time').textContent = (Math.floor(((PUP.t % PUP.len) + PUP.len) % PUP.len) + 1) + '.' + (Math.floor((((PUP.t % 1) + 1) % 1) * 4) + 1); }
}
function pupLoop(ts) {
  if (!document.body.classList.contains('pup')) { PUP.looping = false; return; }
  PUP.looping = true; const dt = PUP.last ? Math.min(0.1, (ts - PUP.last) / 1000) : 0; PUP.last = ts;
  if (PUP.playing) {
    if (PUP.song && typeof audio !== 'undefined' && S.an && !audio.paused) { const b0 = S.an.beats && S.an.beats.length ? S.an.beats[0][0] : 0; PUP.t = (audio.currentTime - b0) * PUP.bpm / 60; }
    else PUP.t += dt * PUP.bpm / 60;
    if (PUP.t > 1e6) PUP.t = 0;
  }
  pupSize(); pupFrame();
  requestAnimationFrame(pupLoop);
}
function pupPlay(on) {
  PUP.playing = on == null ? !PUP.playing : on;
  $('#pup-play').innerHTML = PUP.playing ? '<svg class="ic" viewBox="0 0 24 24"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="currentColor"/></svg>' : '<svg class="ic" viewBox="0 0 24 24"><path d="M8 5.5v13l11-6.5z" fill="currentColor"/></svg>';
  if (PUP.song && typeof audio !== 'undefined' && S.an) {
    if (PUP.playing) { const b0 = S.an.beats && S.an.beats.length ? S.an.beats[0][0] : 0; audio.currentTime = Math.max(S.a || 0, b0); audio.play().catch(() => {}); }
    else audio.pause();
  }
  if (PUP.playing && PUP.mode === 'poses' && !PUP.song) PUP.t = 0;
  if (!PUP.playing) PUP.t = Math.round(PUP.t * 8) / 8;
}
function pupStrip() {
  const el = $('#pup-strip'), cv = $('#pup-scv'), r = el.getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(10, Math.round(r.width * dpr)), h = Math.max(10, Math.round(r.height * dpr)); if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  const x = cv.getContext('2d'), L = PUP.len, px = b => (b / L) * w; x.clearRect(0, 0, w, h);
  for (let i = 0; i <= L * 4; i++) { const b = i / 4, X = Math.round(px(b)) + 0.5; x.fillStyle = i % 16 === 0 ? 'rgba(255,255,255,.35)' : i % 4 === 0 ? 'rgba(255,255,255,.22)' : 'rgba(255,255,255,.07)'; x.fillRect(X, i % 4 ? h * 0.55 : h * 0.18, dpr, i % 4 ? h * 0.3 : h * 0.64); }
  x.font = `600 ${10 * dpr}px Inter,Segoe UI,sans-serif`; x.fillStyle = 'rgba(255,255,255,.5)'; for (let b = 0; b < L; b++) x.fillText(String(b + 1), px(b) + 4 * dpr, 12 * dpr);
  const ks = PUP.sel && PUP.keys[PUP.sel];
  if (ks) ks.forEach((k, i) => { const X = px(k.b), Y = h * 0.62, s = 7 * dpr; x.beginPath(); x.moveTo(X, Y - s); x.lineTo(X + s, Y); x.lineTo(X, Y + s); x.lineTo(X - s, Y); x.closePath(); x.fillStyle = i === PUP.selKey ? '#ffffff' : '#6ef0d0'; x.fill(); });
  const t = ((PUP.t % L) + L) % L; x.fillStyle = '#ff5c7a'; x.fillRect(Math.round(px(t)) - dpr, 0, 2 * dpr, h);
}
$('#pup-strip').addEventListener('pointerdown', e => {
  const r = $('#pup-strip').getBoundingClientRect(), b = Math.max(0, Math.min(PUP.len - 1e-6, (e.clientX - r.left) / r.width * PUP.len));
  const ks = PUP.sel && PUP.keys[PUP.sel], hit = ks ? ks.findIndex(k => Math.abs(k.b - b) / PUP.len * r.width < 9) : -1;
  if (e.button === 2) { if (hit >= 0) { pupPush(); ks.splice(hit, 1); PUP.selKey = -1; pupSelPanel(); pupDirty(); } return; }
  pupPlay(false); PUP.selKey = hit; PUP.t = hit >= 0 ? ks[hit].b : Math.round(b * 8) / 8; pupSelPanel();
  const mv = ev => { const bb = Math.max(0, Math.min(PUP.len - 1e-6, (ev.clientX - r.left) / r.width * PUP.len)); PUP.t = Math.round(bb * 8) / 8; };
  if (hit < 0) { window.addEventListener('pointermove', mv); window.addEventListener('pointerup', () => window.removeEventListener('pointermove', mv), { once: true }); }
});
$('#pup-strip').addEventListener('contextmenu', e => e.preventDefault());

/* ---------- pointer on the stage */
function pupPt(e) { const r = pupCv.getBoundingClientRect(), [W, H] = pupWH(); return { x: (e.clientX - r.left) / r.width * W, y: (e.clientY - r.top) / r.height * H }; }
function pupAlpha(id) { if (!PUP.hitCache[id]) { const cv = PUP.img[id]; PUP.hitCache[id] = { w: cv.width, h: cv.height, d: cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data }; } return PUP.hitCache[id]; }
function pupHit(pt) {
  const pose = PUP.pose || {};
  const order = PUP.order || PUP.parts, pz = PUP.mode === 'poses' && PUP.poses[PUP.pi];
  for (let i = order.length - 1; i >= 0; i--) {
    const p = order[i], q = pose[p.id]; if (!q || p.hide || (pz && pz.off && pz.off[p.id]) || !PUP.img[p.img]) continue;
    const l = q.draw.inverse().transformPoint(new DOMPoint(pt.x, pt.y)), ix = Math.floor(l.x + p.px), iy = Math.floor(l.y + p.py), a = pupAlpha(p.img);
    if (ix >= 0 && iy >= 0 && ix < a.w && iy < a.h && a.d[(iy * a.w + ix) * 4 + 3] > 24) return p;
  }
  return null;
}
function pupDescend(id) { const out = []; const walk = pid => { for (const c of PUP.parts) if (c.parent === pid && !out.includes(c)) { out.push(c); walk(c.id); } }; walk(id); return out; }
function pupPoseV(p) { const q = PUP.poses[PUP.pi]; return q.v[p.id] || (q.v[p.id] = { ...PUP_REST }); }
function pupKeyAtT(p) {                // the key at the playhead (made if there is none: it starts from the pose the part has there)
  if (PUP.mode === 'poses') return pupPoseV(p);
  const b = Math.round(((PUP.t % PUP.len) + PUP.len) % PUP.len * 8) / 8 % PUP.len, ks = PUP.keys[p.id] || (PUP.keys[p.id] = []);
  let k = ks.find(k => Math.abs(k.b - b) < 1e-6);
  if (!k) { const cur = pupKeyed(p, b) || { rot: 0, dx: 0, dy: 0, sx: 1, sy: 1 }; k = { b, rot: cur.rot, dx: cur.dx, dy: cur.dy, sx: cur.sx, sy: cur.sy, e: 'pop' }; ks.push(k); ks.sort((a, c) => a.b - c.b); }
  PUP.selKey = ks.indexOf(k); return k;
}
pupCv.addEventListener('pointerdown', e => {
  if (!PUP.parts.length) return; if (PUP.mode === 'poses' && PUP.playing) { pupPlay(false); pupFrame(); }        // (it stops in the chosen pose first)
  const pt = pupPt(e), hit = pupHit(pt);
  if (PUP.tool === 'pin' && PUP.sel) {             // Joint: the selected part now turns round this point (the picture stays where it is)
    const p = pupPart(PUP.sel); if (!p) return; pupPlay(false); pupPush();
    p.px += pt.x - p.x; p.py += pt.y - p.y; p.x = pt.x; p.y = pt.y; pupDirty(); pupMsg('Joint set. It turns and squashes round this point now.'); return;
  }
  if (PUP.tool === 'cut') {                      // Cut: a loop drawn over the selected picture (or the one under the pointer)
    if (!PUP.sel && hit) pupPick(hit.id, false);
    if (!PUP.sel) { pupMsg('Click the picture to cut first, then draw a loop round the arm, leg or head.'); return; }
    pupPlay(false); pupCv.setPointerCapture(e.pointerId); PUP.lasso = [pt]; return;
  }
  const add = e.ctrlKey || e.metaKey;
  if (!hit) { if (!add) pupPick(null, false); return; }
  if (add) { pupPick(hit.id, true); if (!pupInGroup(hit.id)) return; }
  else if (!pupInGroup(hit.id)) pupPick(hit.id, false);
  else if (PUP.sel !== hit.id) { PUP.multi = [PUP.sel, ...(PUP.multi || []).filter(x => x !== hit.id)]; PUP.sel = hit.id; PUP.selKey = -1; pupList(); pupSelPanel(); }   // grab one of the group: it leads
  if (PUP.tool === 'pin') return;
  pupPlay(false); pupCv.setPointerCapture(e.pointerId);
  const p = hit, q = PUP.pose[p.id], o = q.frame.transformPoint(new DOMPoint(0, 0));
  const mk = g => { const gq = PUP.pose[g.id], go = gq ? gq.frame.transformPoint(new DOMPoint(0, 0)) : o;
    return { p: g, o: go, parInv: (g.parent && PUP.pose[g.parent] ? PUP.pose[g.parent].frame : new DOMMatrix()).inverse(), rest: { x: g.x, y: g.y }, kids: pupDescend(g.id).map(c => ({ c, x: c.x, y: c.y })) }; };
  const grp = pupSelGroup(); if (!grp.includes(p)) grp.unshift(p);
  let chain = null, grab = null;                    // Poses: a limb is pulled by the point it is grabbed at, and what it hangs on bends along
  if (PUP.mode === 'poses' && PUP.tool === 'move' && !e.shiftKey && grp.length === 1 && (p.parent || /^(arm|leg)/.test(p.role)) && !/^(eye|mouth)$/.test(p.role)) {
    const cv = PUP.img[p.img], far = Math.hypot(pt.x - o.x, pt.y - o.y) > 0.16 * Math.max(cv.width, cv.height);
    if (far) { grab = q.draw.inverse().transformPoint(new DOMPoint(pt.x, pt.y)); chain = [p]; let a = pupPart(p.parent); while (PUP.P.ik && a && a.parent && chain.length < 3 && a.role === p.role) { chain.push(a); a = pupPart(a.parent); } }
  }
  PUP.drag = { chain, grab, p, start: pt, moved: false, o, a0: Math.atan2(pt.y - o.y, pt.x - o.x), shift: e.shiftKey, all: grp.map(mk) };
});
pupCv.addEventListener('pointermove', e => {
  if (PUP.lasso) { const q = pupPt(e), l = PUP.lasso[PUP.lasso.length - 1]; if (Math.hypot(q.x - l.x, q.y - l.y) > 3) PUP.lasso.push(q); return; }
  const d = PUP.drag; if (!d) return; const pt = pupPt(e);
  if (!d.moved) { if (Math.hypot(pt.x - d.start.x, pt.y - d.start.y) < 3) return; d.moved = true; pupPush(); }
  const dx = pt.x - d.start.x, dy = pt.y - d.start.y, da = (Math.atan2(pt.y - d.o.y, pt.x - d.o.x) - d.a0) * 180 / Math.PI;
  const lead = PUP.sel;
  if (d.chain) { pupPull(d.chain, d.grab, pt); return; }
  for (const g of d.all) {             // every selected part gets the same move / turn (each round its own joint)
    const p = g.p;
    if (PUP.mode === 'build') { p.x = g.rest.x + dx; p.y = g.rest.y + dy; for (const k of g.kids) { k.c.x = k.x + dx; k.c.y = k.y + dy; } continue; }
    if (!g.key) { g.key = pupKeyAtT(p); g.k0 = { ...g.key }; }
    const k = g.key;
    if (PUP.tool === 'turn' && !e.shiftKey) { k.rot = g.k0.rot + da; if (/^leg/.test(p.role)) k.free = 1; }
    else { const v0 = g.parInv.transformPoint(new DOMPoint(d.start.x, d.start.y)), v1 = g.parInv.transformPoint(new DOMPoint(pt.x, pt.y)); k.dx = g.k0.dx + (v1.x - v0.x); k.dy = g.k0.dy + (v1.y - v0.y); }
  }
  if (PUP.mode === 'anim' && lead && PUP.keys[lead]) { const lk = d.all.find(g => g.p.id === lead); if (lk && lk.key) PUP.selKey = PUP.keys[lead].indexOf(lk.key); }
});
function pupPull(chain, grab, to) {      // turns the parts of the chain (hand first) until the grabbed point is under the pointer
  const [, H] = pupWH(), wrap = a => Math.atan2(Math.sin(a), Math.cos(a)), hand = chain[0], P2 = () => pupPose(0, H), tipOf = q => q[hand.id].draw.transformPoint(grab); PUP.still = PUP.pi;
  for (const p of chain) if (/^leg/.test(p.role)) pupPoseV(p).free = 1;
  let up = pupPart(hand.parent); while (up && up.role === hand.role && /^leg/.test(up.role)) { pupPoseV(up).free = 1; up = pupPart(up.parent); }
  for (let n = 0; n < 14; n++) {
    let left = 0;
    for (const p of chain) {
      const q = P2(), tip = tipOf(q), j = q[p.id].frame.transformPoint(new DOMPoint(0, 0));
      const da = wrap(Math.atan2(to.y - j.y, to.x - j.x) - Math.atan2(tip.y - j.y, tip.x - j.x)); pupPoseV(p).rot += da * 180 / Math.PI; left = Math.hypot(tip.x - to.x, tip.y - to.y);
    }
    if (left < 0.8 || chain.length < 2) break;
  }
  PUP.still = null;
}
pupCv.addEventListener('pointerup', () => { if (PUP.lasso) { const l = PUP.lasso; PUP.lasso = null; if (l.length > 8) pupCut(l); return; } if (PUP.drag && PUP.drag.moved) { pupDirty(); pupSelPanel(); pupThumbs(); } PUP.drag = null; });
pupCv.addEventListener('wheel', e => {          // Animate: the wheel over the selected part squashes / grows it at the playhead
  if (PUP.mode === 'build' || !PUP.sel) return; e.preventDefault(); if (PUP.mode === 'poses' && PUP.playing) return; const p = pupPart(PUP.sel); if (!p) return;
  if (!PUP.wheelT || performance.now() - PUP.wheelT > 600) pupPush(); PUP.wheelT = performance.now();
  const k = pupKeyAtT(p), f = e.deltaY < 0 ? 1.04 : 1 / 1.04; if (e.shiftKey) k.sy *= f; else if (e.altKey) k.sx *= f; else { k.sx *= f; k.sy *= f; } pupDirty(); pupSelPanel();
}, { passive: false });

/* ---------- parts in: PNGs, the Image Editor's layers, the sample character */
function pupTrim(cv) {                 // the picture cut down to its pixels (see-through around it removed)
  const w = cv.width, h = cv.height, d = cv.getContext('2d').getImageData(0, 0, w, h).data; let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 6) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) return null; const c = imCanvas(x1 - x0 + 1, y1 - y0 + 1); c.getContext('2d').drawImage(cv, -x0, -y0); return { c, x0, y0 };
}
function pupGuessRole(name, cx, W) {
  const n = name.toLowerCase(), left = cx < W / 2;
  if (/eye|öga|ögon|oeil|yeux|ojo|olho|目|瞳/.test(n)) return 'eye';
  if (/mouth|mun|bouche|boca|口/.test(n)) return 'mouth';
  if (/ear|hair|tail|bang|pony|öra|hår|svans|oreille|cheveu|oreja|pelo|orelha|cabelo|耳|髪/.test(n)) return 'ear';
  if (/head|face|huvud|ansikte|tête|visage|cabeza|cara|cabeça|rosto|頭|顔/.test(n)) return 'head';
  if (/arm|hand|sleeve|ärm|bras|main|brazo|mano|braço|mão|腕|手/.test(n)) return /right|_r\b|\br\b|höger|droit|derech|direit|右/.test(n) ? 'armR' : /left|_l\b|\bl\b|vänster|gauche|izq|esquer|左/.test(n) ? 'armL' : left ? 'armL' : 'armR';
  if (/leg|foot|feet|shoe|ben|fot|sko|jambe|pied|pierna|pie|perna|pé|脚|足/.test(n)) return /right|_r\b|\br\b|höger|droit|derech|direit|右/.test(n) ? 'legR' : /left|_l\b|\bl\b|vänster|gauche|izq|esquer|左/.test(n) ? 'legL' : left ? 'legL' : 'legR';
  if (/body|torso|chest|hip|kropp|corps|cuerpo|corpo|体|胴/.test(n)) return 'body';
  return 'other';
}
function pupDefaultPivot(role, w, h) {
  if (role === 'head' || role === 'body' || role === 'ear') return [w / 2, h * 0.94];
  if (/^(arm|leg)/.test(role)) return [w / 2, Math.min(h * 0.12, w * 0.5)];
  return [w / 2, h / 2];
}
function pupAddImg(cv) { const id = 'i' + (++PUP.seq); PUP.img[id] = cv; const t = imCanvas(76, 76), k = Math.min(76 / cv.width, 76 / cv.height); t.getContext('2d').drawImage(cv, (76 - cv.width * k) / 2, (76 - cv.height * k) / 2, cv.width * k, cv.height * k); PUP.thumbs[id] = t.toDataURL('image/png'); return id; }
function pupNewPart(name, cv, cx, cy, role) {          // cx, cy: where the picture's centre goes on the stage
  const [W] = pupWH(); role = role || pupGuessRole(name, cx, W);
  const [px, py] = pupDefaultPivot(role, cv.width, cv.height);
  return { id: 'p' + (++PUP.seq), name, role, parent: null, img: pupAddImg(cv), alt: null, px, py, x: cx - cv.width / 2 + px, y: cy - cv.height / 2 + py, w8: 1, hide: false };
}
function pupPlaceLayers(list) {        // [{name, cv}] all the same size (one canvas exported as layers): places kept, scaled to the stage
  const [W, H] = pupWH(), cw = list[0].cv.width, ch = list[0].cv.height, k = Math.min(W * 0.82 / cw, H * 0.86 / ch), ox = (W - cw * k) / 2, oy = (H - ch * k) / 2;
  const out = [];
  for (const it of list) {
    const tr = pupTrim(it.cv); if (!tr) continue;
    const c = imCanvas(tr.c.width * k, tr.c.height * k), cx2 = c.getContext('2d'); cx2.imageSmoothingQuality = 'high'; cx2.drawImage(tr.c, 0, 0, c.width, c.height);
    out.push(pupNewPart(it.name, c, ox + (tr.x0 + tr.c.width / 2) * k, oy + (tr.y0 + tr.c.height / 2) * k));
  }
  return out;
}
function pupPlaceLoose(list) {         // separate drawings of different sizes: scaled to sit well and fanned out round the centre
  const [W, H] = pupWH(), out = [];
  list.forEach((it, i) => {
    const fit = list.length === 1 ? 0.86 : 0.42, tr = pupTrim(it.cv) || { c: it.cv }, k = Math.min(1, H * fit / tr.c.height, W * fit / tr.c.width);      // one picture = a whole character: big
    const c = imCanvas(tr.c.width * k, tr.c.height * k); c.getContext('2d').drawImage(tr.c, 0, 0, c.width, c.height);
    const a = i / Math.max(1, list.length) * Math.PI * 2, rr = list.length > 1 ? Math.min(W, H) * 0.2 : 0;
    out.push(pupNewPart(it.name, c, W / 2 + Math.cos(a) * rr, H / 2 + Math.sin(a) * rr, list.length === 1 && pupGuessRole(it.name, W / 2, W) === 'other' ? 'body' : undefined));
  });
  return out;
}
function pupAddParts(parts, msg) {
  if (!parts.length) { pupMsg('No pictures with something in them were found.'); return; }
  pupPush(); PUP.parts.push(...parts); pupAutoLink(true); PUP.multi = []; PUP.sel = parts[0].id; pupUI(); pupDirty(); if (msg) pupMsg(msg);
}
$('#pup-add').onclick = () => $('#pup-file').click();
$('#pup-file').onchange = async e => {
  const files = [...e.target.files]; e.target.value = ''; if (!files.length) return;
  const list = [];
  for (const f of files) { try { const bmp = await createImageBitmap(f), c = imCanvas(bmp.width, bmp.height); c.getContext('2d').drawImage(bmp, 0, 0); list.push({ name: f.name.replace(/\.[^.]+$/, ''), cv: c }); } catch (err) {} }
  if (!list.length) { pupMsg('Those files could not be opened as pictures.'); return; }
  const same = list.length > 1 && list.every(it => it.cv.width === list[0].cv.width && it.cv.height === list[0].cv.height);
  pupAddParts(same ? pupPlaceLayers(list) : pupPlaceLoose(list), `${list.length} part${list.length === 1 ? '' : 's'} added. Check the roles and joints, then press Play.`);
};
$('#pup-fromim').onclick = () => {
  if (typeof IM === 'undefined' || !IM.doc || !IM.layers.length) { pupMsg('Open a picture in the Image Editor first: every visible layer becomes a part.'); return; }
  const list = [];
  for (const L of IM.layers) { if (!L.visible || L.opacity <= 0) continue; const c = imCanvas(IM.doc.w, IM.doc.h), x = c.getContext('2d'); const src = imStyled(L, L.cv); x.globalAlpha = L.opacity / 100; x.setTransform(imMatrix(L)); x.drawImage(src, -src.width / 2, -src.height / 2); list.push({ name: L.name || 'Layer', cv: c }); }
  pupAddParts(pupPlaceLayers(list), `${list.length} layers became parts. Check the roles and joints, then press Play.`);
};
function pupAutoLink(onlyNew) {         // head, arms -> body; eyes, mouth, ears -> head; legs stay on the ground
  const body = PUP.parts.find(p => p.role === 'body') || null, head = PUP.parts.find(p => p.role === 'head') || null;
  for (const p of PUP.parts) {
    if (onlyNew && p.parent) continue; let par = null;
    if (p.role === 'head' || /^arm/.test(p.role) || p.role === 'other') par = body;
    else if (p.role === 'eye' || p.role === 'mouth' || p.role === 'ear') par = head || body;
    if (par && par !== p && !pupDescend(p.id).includes(par)) p.parent = par.id; else if (!onlyNew) p.parent = null;
  }
}
$('#pup-autolink').onclick = () => { if (!PUP.parts.length) return; pupPush(); pupAutoLink(false); pupUI(); pupDirty(); pupMsg('Attached by role: head and arms to the body, eyes, mouth and ears to the head. Legs stay on the ground.'); };

/* the sample character: drawn here, part by part, on a 1080 stage */
function pupSample() {
  const S0 = 1080, C = { hood: '#8b6cf2', hood2: '#6f53d8', ear: '#ffadd0', face: '#ffe2c8', hair: '#2c2244', eye: '#1c1630', blush: 'rgba(255,128,150,.55)', mouth: '#9a2f4c', tongue: '#ff8fa6', pants: '#363b63', shoe: '#f4f3fb', sole: '#c6c4dc', hand: '#ffe2c8' };
  const mk = draw => { const c = imCanvas(S0, S0), x = c.getContext('2d'); x.lineJoin = 'round'; x.lineCap = 'round'; draw(x); return c; };
  const cap = (x, ax, ay, bx, by, w, col) => { x.strokeStyle = col; x.lineWidth = w; x.beginPath(); x.moveTo(ax, ay); x.lineTo(bx, by); x.stroke(); };
  const ear = s => mk(x => { x.save(); x.translate(540 + s * 112, 268); x.rotate(s * 0.32); x.fillStyle = C.hood2; x.beginPath(); x.moveTo(-58, 40); x.quadraticCurveTo(-30, -96, 6, -112); x.quadraticCurveTo(40, -70, 58, 40); x.closePath(); x.fill();
    x.fillStyle = C.ear; x.beginPath(); x.moveTo(-30, 26); x.quadraticCurveTo(-14, -60, 4, -74); x.quadraticCurveTo(24, -44, 32, 26); x.closePath(); x.fill(); x.restore(); });
  const leg = s => mk(x => { const lx = 540 + s * 52; cap(x, lx, 770, lx + s * 6, 880, 72, C.pants); x.fillStyle = C.sole; x.beginPath(); x.ellipse(lx + s * 20, 922, 64, 26, 0, 0, Math.PI * 2); x.fill(); x.fillStyle = C.shoe; x.beginPath(); x.ellipse(lx + s * 18, 910, 60, 30, 0, Math.PI, Math.PI * 2); x.lineTo(lx + s * 18 + 60, 916); x.lineTo(lx + s * 18 - 60, 916); x.fill(); });
  const arm = s => mk(x => { const sx = 540 + s * 98; cap(x, sx, 618, sx + s * 52, 742, 64, C.hood2); x.fillStyle = C.hand; x.beginPath(); x.arc(sx + s * 58, 760, 32, 0, Math.PI * 2); x.fill(); });
  const body = mk(x => { x.fillStyle = C.hood; x.beginPath(); x.moveTo(430, 600); x.quadraticCurveTo(540, 560, 650, 600); x.quadraticCurveTo(700, 720, 690, 800); x.quadraticCurveTo(540, 830, 390, 800); x.quadraticCurveTo(380, 720, 430, 600); x.closePath(); x.fill();
    x.fillStyle = C.hood2; x.beginPath(); x.moveTo(470, 708); x.quadraticCurveTo(540, 724, 610, 708); x.lineTo(600, 760); x.quadraticCurveTo(540, 772, 480, 760); x.closePath(); x.fill();
    x.strokeStyle = C.hood2; x.lineWidth = 7; x.beginPath(); x.moveTo(540, 610); x.lineTo(540, 700); x.stroke(); });
  const head = mk(x => { x.fillStyle = C.hood; x.beginPath(); x.arc(540, 400, 178, 0, Math.PI * 2); x.fill();
    x.fillStyle = C.face; x.beginPath(); x.ellipse(540, 430, 134, 124, 0, 0, Math.PI * 2); x.fill();
    x.fillStyle = C.hair; x.beginPath(); x.moveTo(406, 418); x.quadraticCurveTo(420, 296, 540, 300); x.quadraticCurveTo(660, 296, 674, 418); x.quadraticCurveTo(640, 360, 600, 376); x.quadraticCurveTo(572, 344, 540, 372); x.quadraticCurveTo(500, 340, 470, 380); x.quadraticCurveTo(436, 364, 406, 418); x.fill();
    x.fillStyle = C.blush; for (const s of [-1, 1]) { x.beginPath(); x.ellipse(540 + s * 82, 478, 30, 16, 0, 0, Math.PI * 2); x.fill(); } });
  const eye = s => mk(x => { const ex = 540 + s * 50; x.fillStyle = C.eye; x.beginPath(); x.ellipse(ex, 440, 21, 30, 0, 0, Math.PI * 2); x.fill(); x.fillStyle = '#fff'; x.beginPath(); x.arc(ex + 7, 428, 8, 0, Math.PI * 2); x.fill(); x.beginPath(); x.arc(ex - 6, 452, 4, 0, Math.PI * 2); x.fill(); });
  const eyeShut = s => mk(x => { const ex = 540 + s * 50; x.strokeStyle = C.eye; x.lineWidth = 9; x.beginPath(); x.moveTo(ex - 22, 438); x.quadraticCurveTo(ex, 458, ex + 22, 438); x.stroke(); });
  const mouth = mk(x => { x.strokeStyle = C.mouth; x.lineWidth = 8; x.beginPath(); x.moveTo(518, 494); x.quadraticCurveTo(540, 512, 562, 494); x.stroke(); });
  const mouthOpen = mk(x => { x.fillStyle = C.mouth; x.beginPath(); x.moveTo(506, 488); x.quadraticCurveTo(540, 492, 574, 488); x.quadraticCurveTo(570, 538, 540, 540); x.quadraticCurveTo(510, 538, 506, 488); x.fill(); x.fillStyle = C.tongue; x.beginPath(); x.ellipse(540, 526, 18, 10, 0, 0, Math.PI * 2); x.fill(); });
  const [W, H] = pupWH(), k = Math.min(W, H) / S0 * 0.98, ox = (W - S0 * k) / 2, oy = (H - S0 * k) / 2 + (H > W ? H * 0.04 : 0);
  const part = (name, role, c, pivot, c2) => {                 // pivot in 1080-stage coordinates; c2 = a second drawing (same frame)
    let tr = pupTrim(c); if (c2) { const t2 = pupTrim(c2); const x0 = Math.min(tr.x0, t2.x0), y0 = Math.min(tr.y0, t2.y0), x1 = Math.max(tr.x0 + tr.c.width, t2.x0 + t2.c.width), y1 = Math.max(tr.y0 + tr.c.height, t2.y0 + t2.c.height); tr = { x0, y0, w: x1 - x0, h: y1 - y0 }; } else tr = { x0: tr.x0, y0: tr.y0, w: tr.c.width, h: tr.c.height };
    const crop = src => { const cc = imCanvas(tr.w * k, tr.h * k); cc.getContext('2d').drawImage(src, -tr.x0 * k, -tr.y0 * k, S0 * k, S0 * k); return cc; };
    const p = { id: 'p' + (++PUP.seq), name, role, parent: null, img: pupAddImg(crop(c)), alt: c2 ? pupAddImg(crop(c2)) : null, w8: 1, hide: false, x: ox + pivot[0] * k, y: oy + pivot[1] * k };
    p.px = p.x - (ox + tr.x0 * k); p.py = p.y - (oy + tr.y0 * k); return p;
  };
  const P = [part('Ear (left)', 'ear', ear(-1), [470, 300]), part('Ear (right)', 'ear', ear(1), [610, 300]), part('Leg (left)', 'legL', leg(-1), [488, 772]), part('Leg (right)', 'legR', leg(1), [592, 772]),
    part('Body', 'body', body, [540, 806]), part('Arm (left)', 'armL', arm(-1), [442, 620]), part('Arm (right)', 'armR', arm(1), [638, 620]), part('Head', 'head', head, [540, 572]),
    part('Eye (left)', 'eye', eye(-1), [490, 440], eyeShut(-1)), part('Eye (right)', 'eye', eye(1), [590, 440], eyeShut(1)), part('Mouth', 'mouth', mouth, [540, 500], mouthOpen)];
  return P;
}
$('#pup-sample').onclick = () => {
  if (PUP.parts.length && !confirm(T('Replace the parts on the stage with the sample character?'))) return;
  pupPush(); PUP.parts = []; PUP.keys = {}; PUP.poses = []; PUP.src = 'keys'; PUP.mode = 'build'; const P = pupSample(); PUP.parts = P; pupAutoLink(false); PUP.multi = []; PUP.sel = null; PUP.B.preset = 'bop'; PUP.B.on = true;
  pupUI(); pupDirty(); pupPlay(true); pupMsg('Try the presets on the right, or open Poses to animate it your own way.');
};

/* ---------- cutting a whole picture into parts */
async function pupCut(loop) {
  const P = pupPart(PUP.sel); if (!P || PUP.busy) return; const src = PUP.img[P.img]; if (!src) return;
  const ox = P.x - P.px, oy = P.y - P.py;                    // Build shows the parts at rest: image pixel = stage point - (pivot place - pivot)
  const poly = loop.map(q => ({ x: q.x - ox, y: q.y - oy }));
  const w = src.width, h = src.height, m = imCanvas(w, h), mx = m.getContext('2d');
  mx.beginPath(); poly.forEach((q, i) => i ? mx.lineTo(q.x, q.y) : mx.moveTo(q.x, q.y)); mx.closePath(); mx.fillStyle = '#fff'; mx.fill();
  mx.globalCompositeOperation = 'destination-in'; mx.drawImage(src, 0, 0);          // the loop AND the picture's own pixels
  const pc0 = imCanvas(w, h), px2 = pc0.getContext('2d'); px2.drawImage(src, 0, 0); px2.globalCompositeOperation = 'destination-in'; px2.drawImage(m, 0, 0);
  const tr = pupTrim(pc0); if (!tr || tr.c.width < 4 || tr.c.height < 4) { pupMsg('The loop has nothing of the picture inside it.'); return; }
  PUP.busy = true; $('#pup-st').textContent = T('Painting in the gap…');
  let rest = null, piece = tr, best = null, extP = null;
  try {                                                    // the server lifts the shapes inside the loop, fills what was behind them and finds the joint
    const lm = imCanvas(w, h), lx = lm.getContext('2d'); lx.beginPath(); poly.forEach((q, i) => i ? lx.lineTo(q.x, q.y) : lx.moveTo(q.x, q.y)); lx.closePath(); lx.fillStyle = '#fff'; lx.fill();
    const fd = new FormData(); fd.append('file', await new Promise(r => src.toBlob(r, 'image/png')), 'part.png'); fd.append('mask', await new Promise(r => lm.toBlob(r, 'image/png')), 'mask.png');
    const r = await fetch('/api/pup/cut', { method: 'POST', body: fd }), j = await r.json(); if (!r.ok) throw new Error(j.error || 'failed');
    const ld = async u => { const bm = await createImageBitmap(await (await fetch(u)).blob()), c = imCanvas(w, h); c.getContext('2d').drawImage(bm, 0, 0, w, h); return c; };
    rest = await ld(j.rest); const pt = pupTrim(await ld(j.piece)); if (pt) piece = pt;
    if (j.ext) extP = pupTrim(await ld(j.ext));          // the same limb with a hidden bit past the cut (used when it goes under its parent)
    if (j.joint) best = { x: j.joint[0], y: j.joint[1] };
  } catch (err) {                                          // without the server: the loop as drawn, the gap simply stays open
    rest = imCanvas(w, h); const rx = rest.getContext('2d'); rx.drawImage(src, 0, 0); rx.globalCompositeOperation = 'destination-out'; rx.drawImage(m, 0, 0);
  }
  PUP.busy = false; $('#pup-st').textContent = '';
  pupPush();
  // no clear cut line (the whole limb was inside the loop): the joint is the loop point that lies deepest in what is left
  const ra = rest.getContext('2d').getImageData(0, 0, w, h).data, cx0 = piece.x0 + piece.c.width / 2, cy0 = piece.y0 + piece.c.height / 2;
  let bd = -1, scx = 0, scy = 0, sn = 0;
  for (let y = 0; y < h; y += 4) for (let x = 0; x < w; x += 4) if (ra[(y * w + x) * 4 + 3] > 128) { scx += x; scy += y; sn++; }
  const mcx = sn ? scx / sn : w / 2, mcy = sn ? scy / sn : h / 2;
  if (!best) for (const q of poly) { const ix = Math.round(q.x), iy = Math.round(q.y); if (ix < 0 || iy < 0 || ix >= w || iy >= h) continue; if (ra[(iy * w + ix) * 4 + 3] < 128) continue;
    const dd = -Math.hypot(q.x - mcx, q.y - mcy); if (best == null || dd > bd) { bd = dd; best = q; } }
  if (!best) { let bx = 0, by = 0; for (const q of poly) { bx += q.x; by += q.y; } best = { x: bx / poly.length, y: by / poly.length }; const dx = mcx - best.x, dy = mcy - best.y, L = Math.hypot(dx, dy) || 1; best = { x: best.x + dx / L * Math.min(piece.c.width, piece.c.height) * 0.35, y: best.y + dy / L * Math.min(piece.c.width, piece.c.height) * 0.35 }; }
  // its role, from where it sits on the picture
  // its role, from which way it hangs off its joint and how high the joint sits on the picture as it was
  const sa = src.getContext('2d').getImageData(0, 0, w, h).data; let y0r = h, y1r = 0;
  for (let y = 0; y < h; y += 3) for (let x = 0; x < w; x += 6) if (sa[(y * w + x) * 4 + 3] > 128) { if (y < y0r) y0r = y; if (y > y1r) y1r = y; }
  const jr = (best.y - y0r) / Math.max(1, y1r - y0r), rx = (cx0 - mcx) / w, side = rx < 0 ? 'L' : 'R';
  const ddx = cx0 - best.x, ddy = cy0 - best.y, dl = Math.hypot(ddx, ddy) || 1;
  const role = ddy < -0.5 * dl && jr < 0.5 ? 'head' : ddy > 0.5 * dl && jr > 0.35 && piece.y0 + piece.c.height >= y1r - 0.1 * (y1r - y0r) ? 'leg' + side : 'arm' + side;
  const name = T(Object.fromEntries(PUP_ROLES)[role] || 'Part');
  const under = /^leg/.test(role) && extP, pic = under ? extP : piece;          // legs go under the body (a skirt, a coat), with their hidden top
  const len = Math.hypot(piece.c.width, piece.c.height), stH = Math.min(...pupWH());
  const w8 = /^(arm|leg)/.test(role) ? Math.round(Math.max(0.4, Math.min(1, 0.26 * stH / Math.max(1, len))) * 100) / 100 : 1;   // long limbs swing less, so they don't fly about
  const np = { id: 'p' + (++PUP.seq), name, role, parent: P.id, img: pupAddImg(pic.c), alt: null, w8, hide: false,
    px: best.x - pic.x0, py: best.y - pic.y0, x: ox + best.x, y: oy + best.y };
  if (/^leg/.test(role) && !P.parent) {                   // both legs off: the body turns and curves from its hips, not from the old floor
    let b1 = 0, b0 = h; for (let y = 0; y < h; y += 2) { let c = 0; for (let x = 0; x < w; x += 2) if (ra[(y * w + x) * 4 + 3] > 128) c++; if (c > 3) { b1 = y; if (y < b0) b0 = y; } }
    if (P.py > b1 - 2 && b1 > b0) { const yy = b1 - 0.1 * (b1 - b0); let sx = 0, c = 0; for (let y = Math.round(yy) - 6; y < yy + 6; y += 2) for (let x = 0; x < w; x += 2) if (ra[(y * w + x) * 4 + 3] > 128) { sx += x; c++; } if (c) { P.px = sx / c; P.py = yy; P.x = ox + P.px; P.y = oy + P.py; } }
  }
  PUP.img[P.img] = rest; delete PUP.hitCache[P.img]; { const t = imCanvas(76, 76), k = Math.min(76 / w, 76 / h); t.getContext('2d').drawImage(rest, (76 - w * k) / 2, (76 - h * k) / 2, w * k, h * k); PUP.thumbs[P.img] = t.toDataURL('image/png'); }
  PUP.parts.splice(PUP.parts.indexOf(P) + (under ? 0 : 1), 0, np); PUP.multi = []; PUP.sel = np.id;
  pupUI(); pupDirty(); pupMsg(`${T('Cut out a part')}: "${name}" → ${P.name}. ${T('Check its role and joint (P), then cut the next one.')}`);
}
async function pupRemoveBg(p) {
  const src = PUP.img[p.img]; if (!src || PUP.busy) return; PUP.busy = true; $('#pup-st').textContent = T('Finding the subject…');
  try {
    const fd = new FormData(); fd.append('file', await new Promise(r => src.toBlob(r, 'image/png')), 'part.png'); fd.append('clean', '1'); PUP.cutUsed = true;
    const r = await fetch('/api/img/subject', { method: 'POST', body: fd }), j = await r.json(); if (!r.ok) throw new Error(j.error || 'failed');
    const bmp = await createImageBitmap(await (await fetch(j.cutout)).blob()), c = imCanvas(bmp.width, bmp.height); c.getContext('2d').drawImage(bmp, 0, 0, src.width, src.height);
    const tr = pupTrim(c); if (!tr) throw new Error(T('nothing was found'));
    pupPush(); const ox = p.x - p.px, oy = p.y - p.py;
    const id = pupAddImg(tr.c); p.img = id; p.px -= tr.x0; p.py -= tr.y0;
    if (p.px < 0 || p.py < 0 || p.px > tr.c.width || p.py > tr.c.height) { const [a, b] = pupDefaultPivot(p.role, tr.c.width, tr.c.height); p.px = a; p.py = b; p.x = ox + tr.x0 + a; p.y = oy + tr.y0 + b; }
    pupUI(); pupDirty(); pupMsg('Background removed. Now cut the arms, legs and head out with Cut (C).');
  } catch (err) { pupMsg('The background could not be removed: ' + (err.message || err)); }
  PUP.busy = false; if ($('#pup-st').textContent.startsWith(T('Finding'))) $('#pup-st').textContent = '';
}

/* ---------- the panels */
function pupMsg(s) { $('#pup-st').textContent = s || ''; if (s) toast(s, 'ok'); }
function pupList() {
  $('#pup-n').textContent = PUP.parts.length + ' part' + (PUP.parts.length === 1 ? '' : 's');
  const roles = Object.fromEntries(PUP_ROLES);
  $('#pup-list').innerHTML = PUP.parts.slice().reverse().map(p => { const par = p.parent && pupPart(p.parent);
    return `<div class="pup-row${p.id === PUP.sel ? ' on' : pupInGroup(p.id) ? ' on also' : ''}${p.hide ? ' hid' : ''}" draggable="true" data-id="${p.id}" data-d="${Math.min(3, pupDepth(p))}"><img src="${PUP.thumbs[p.img] || ''}" alt=""><span class="nm2"><b>${esc(p.name)}</b><span>${esc(T(roles[p.role] || p.role))}${par ? '<i> · &#8627; </i>' + esc(par.name) : ''}</span></span><button class="pup-eye" data-eye="${p.id}" title="${esc(T('Show / hide'))}">${p.hide ? '&#9711;' : '&#9673;'}</button></div>`; }).join('');
  $('#pup-empty').classList.toggle('hidden', !!PUP.parts.length);
}
$('#pup-list').addEventListener('click', e => {
  const eb = e.target.closest('[data-eye]'); if (eb) { const p = pupPart(eb.dataset.eye); if (p) { pupPush(); p.hide = !p.hide; pupList(); pupDirty(); } return; }
  const r = e.target.closest('.pup-row'); if (!r) return; pupPick(r.dataset.id, e.ctrlKey || e.metaKey || e.shiftKey);
});
$('#pup-list').addEventListener('dragstart', e => { const r = e.target.closest('.pup-row'); if (!r) return; e.dataTransfer.setData('text/pup', r.dataset.id); e.dataTransfer.effectAllowed = 'link'; });
$('#pup-list').addEventListener('dragover', e => { if (![...e.dataTransfer.types].includes('text/pup')) return; e.preventDefault(); document.querySelectorAll('#pup-list .over').forEach(x => x.classList.remove('over')); const r = e.target.closest('.pup-row'); if (r) r.classList.add('over'); });
$('#pup-list').addEventListener('drop', e => {          // a part dropped on another hangs on it; dropped on empty space it stands alone
  const id = e.dataTransfer.getData('text/pup'); if (!id) return; e.preventDefault(); document.querySelectorAll('#pup-list .over').forEach(x => x.classList.remove('over'));
  const p = pupPart(id), r = e.target.closest('.pup-row'), to = r && pupPart(r.dataset.id); if (!p || to === p) return;
  if (to && pupDescend(p.id).includes(to)) { pupMsg('A part cannot hang on one of its own parts.'); return; }
  pupPush(); p.parent = to ? to.id : null; pupList(); pupSelPanel(); pupDirty();
});
$('#pup-list').addEventListener('dragend', () => document.querySelectorAll('#pup-list .over').forEach(x => x.classList.remove('over')));
function pupSelPanel() {
  const el = $('#pup-sel'), p = PUP.sel && pupPart(PUP.sel);
  if (!p) { $('#pp-part').innerHTML = ''; el.innerHTML = `<div class="sub">${esc(T('Click a part on the stage or in the list.'))}</div>`; return; }
  const kids = pupDescend(p.id).map(c => c.id), ks = PUP.keys[p.id] || [], sk = ks[PUP.selKey];
  const gn = pupSelGroup().length + (PUP.multi || []).filter(id => pupPart(id) && !pupSelGroup().some(g => g.id === id)).length;
  const note = gn > 1 ? `<div class="sub" style="margin-bottom:8px">${esc(T(gn + ' parts picked: dragging moves or turns them together. Ctrl+click adds or takes one away, Esc lets go.'))}</div>` : '';
  const pq = PUP.mode === 'poses' && PUP.poses[PUP.pi];
  const pz = pq ? `<div class="lbl">${esc(T('Only in this pose'))}: ${esc(T(p.name))}</div><div class="row wrap"><button class="btn sm" id="pq-up">&#8593; ${esc(T('Forward'))}</button><button class="btn sm" id="pq-dn">&#8595; ${esc(T('Back'))}</button><button class="btn sm${pq.off && pq.off[p.id] ? ' on' : ''}" id="pq-off">${esc(T('Hide'))}</button>${p.alt ? `<button class="btn sm${pq.alt && pq.alt[p.id] ? ' on' : ''}" id="pq-alt">${esc(T('Second drawing'))}</button>` : ''}<button class="btn sm" id="pq-rst">${esc(T('Straighten'))}</button></div>` : '';
  $('#pp-part').innerHTML = pz;
  el.innerHTML = `${note}<div class="pup-sel-grid">
    <span>${esc(T('Name'))}</span><input type="text" id="pup-s-name" value="${esc(p.name)}">
    <span>${esc(T('Role'))}</span><select id="pup-s-role">${PUP_ROLES.map(([v, n]) => `<option value="${v}"${v === p.role ? ' selected' : ''}>${esc(T(n))}</option>`).join('')}</select>
    <span>${esc(T('Hangs on'))}</span><select id="pup-s-par"><option value="">${esc(T('Nothing (stands alone)'))}</option>${PUP.parts.filter(q => q !== p && !kids.includes(q.id)).map(q => `<option value="${q.id}"${q.id === p.parent ? ' selected' : ''}>${esc(q.name)}</option>`).join('')}</select></div>
    <div class="srow" title="${esc(T('How much the bounce moves this part (0 = it only follows the part it hangs on)'))}"><span class="sl">${esc(T('Moves'))}</span><input type="range" id="pup-s-w8" min="0" max="200" value="${Math.round((p.w8 == null ? 1 : p.w8) * 100)}"><span class="val">${Math.round((p.w8 == null ? 1 : p.w8) * 100)}%</span></div>
    <div class="row wrap"><button class="btn sm" id="pup-s-up" title="${esc(T('In front of the part above it'))}">&#8593; ${esc(T('Forward'))}</button><button class="btn sm" id="pup-s-dn" title="${esc(T('Behind the part below it'))}">&#8595; ${esc(T('Back'))}</button><button class="btn sm" id="pup-s-pin" title="${esc(T('Click a point inside the part on the stage: it turns and squashes round that point'))}">&#9678; ${esc(T('Set joint'))}</button><button class="btn sm" id="pup-s-del">${esc(T('Remove'))}</button></div>
    <div class="row wrap"><button class="btn sm" id="pup-s-bg" title="${esc(T('Takes the background out of this picture with the built-in subject finder (works offline)'))}">&#9986; ${esc(T('Remove background'))}</button><button class="btn sm" id="pup-s-cut" title="${esc(T('Draw a loop round an arm, a leg, the head... It becomes its own part; the gap is painted in.'))}">&#9986; ${esc(T('Cut out a part'))} (C)</button></div>
    <div class="lbl">${esc(T('Second drawing'))}</div>
    <div class="pup-alt">${p.alt ? `<img src="${PUP.thumbs[p.alt] || ''}" alt="">` : ''}<button class="btn sm" id="pup-s-alt" title="${esc(T('A closed eye for blinks, an open mouth for the hits. Same size as the first drawing, or exported from the same canvas.'))}">${p.alt ? esc(T('Replace')) : '&#65291; ' + esc(T('Add'))}</button>${p.alt ? `<button class="btn sm" id="pup-s-altx">${esc(T('Remove'))}</button>` : ''}<input type="file" id="pup-s-altf" accept="image/*" hidden></div>
    ${PUP.mode === 'anim' ? `<div class="lbl">${esc(T('Keyframes'))} &middot; ${ks.length}</div>${sk ? `<div class="seg" id="pup-s-ease" title="${esc(T('How the move from this keyframe to the next one feels'))}">${['smooth', 'pop', 'hold'].map(v => `<button data-v="${v}"${(sk.e || 'pop') === v ? ' class="on"' : ''}>${esc(T({ smooth: 'Smooth', pop: 'Pop', hold: 'Hold' }[v]))}</button>`).join('')}</div>` : `<div class="sub">${esc(T('Turn (R) or move a part at the playhead to make a keyframe. Shift+drag moves while turning; the wheel squashes or grows it.'))}</div>`}
      <div class="row wrap">${sk ? `<button class="btn sm" id="pup-s-kdel">${esc(T('Remove keyframe'))}</button>` : ''}${ks.length ? `<button class="btn sm" id="pup-s-kclr">${esc(T('Clear all keyframes'))}</button>` : ''}</div>` : ''}`;
  if (pq) {
    const step = d => { const L = pupOrder(pq).map(o => o.id), i = L.indexOf(p.id), j = i + d; if (j < 0 || j >= L.length) return; pupPush(); L.splice(i, 1); L.splice(j, 0, p.id); pq.ord = L; pupThumbs(); pupDirty(); }, flag = k => { pupPush(); pq[k] = pq[k] || {}; if (pq[k][p.id]) delete pq[k][p.id]; else pq[k][p.id] = 1; pupSelPanel(); pupThumbs(); pupDirty(); };
    $('#pq-up').onclick = () => step(1); $('#pq-dn').onclick = () => step(-1); $('#pq-off').onclick = () => flag('off'); if ($('#pq-alt')) $('#pq-alt').onclick = () => flag('alt');
    $('#pq-rst').onclick = () => { pupPush(); for (const g of [p, ...pupDescend(p.id)]) delete pq.v[g.id]; pupThumbs(); pupDirty(); };
  }
  $('#pup-s-name').onchange = e => { pupPush(); p.name = e.target.value.trim() || p.name; pupList(); pupDirty(); };
  $('#pup-s-role').onchange = e => { pupPush(); p.role = e.target.value; pupList(); pupDirty(); };
  $('#pup-s-par').onchange = e => { pupPush(); p.parent = e.target.value || null; pupList(); pupDirty(); };
  $('#pup-s-w8').oninput = e => { if (!PUP.w8T || performance.now() - PUP.w8T > 800) pupPush(); PUP.w8T = performance.now(); p.w8 = +e.target.value / 100; e.target.nextElementSibling.textContent = e.target.value + '%'; pupDirty(); };
  $('#pup-s-up').onclick = () => { const i = PUP.parts.indexOf(p); if (i < PUP.parts.length - 1) { pupPush(); PUP.parts.splice(i, 1); PUP.parts.splice(i + 1, 0, p); pupList(); pupDirty(); } };
  $('#pup-s-dn').onclick = () => { const i = PUP.parts.indexOf(p); if (i > 0) { pupPush(); PUP.parts.splice(i, 1); PUP.parts.splice(i - 1, 0, p); pupList(); pupDirty(); } };
  $('#pup-s-pin').onclick = () => pupTool('pin'); $('#pup-s-cut').onclick = () => pupTool('cut'); $('#pup-s-bg').onclick = () => pupRemoveBg(p);
  $('#pup-s-del').onclick = () => { pupPush(); for (const c of PUP.parts) if (c.parent === p.id) c.parent = p.parent; PUP.parts.splice(PUP.parts.indexOf(p), 1); delete PUP.keys[p.id]; PUP.sel = null; PUP.multi = []; pupUI(); pupDirty(); };
  $('#pup-s-alt').onclick = () => $('#pup-s-altf').click();
  $('#pup-s-altf').onchange = async e => { const f = e.target.files[0]; if (!f) return; try { const b = await createImageBitmap(f), main = PUP.img[p.img]; let c = imCanvas(b.width, b.height); c.getContext('2d').drawImage(b, 0, 0);
    if (b.width !== main.width || b.height !== main.height) { const tr = pupTrim(c) || { c }, k = Math.min(main.width / tr.c.width, main.height / tr.c.height); const cc = imCanvas(main.width, main.height); cc.getContext('2d').drawImage(tr.c, (main.width - tr.c.width * k) / 2, (main.height - tr.c.height * k) / 2, tr.c.width * k, tr.c.height * k); c = cc; }
    pupPush(); p.alt = pupAddImg(c); pupSelPanel(); pupDirty(); } catch (err) { pupMsg('That file could not be opened as a picture.'); } };
  if ($('#pup-s-altx')) $('#pup-s-altx').onclick = () => { pupPush(); p.alt = null; pupSelPanel(); pupDirty(); };
  if ($('#pup-s-ease')) $('#pup-s-ease').onclick = e => { const b = e.target.closest('button'); if (!b || !sk) return; pupPush(); sk.e = b.dataset.v; pupSelPanel(); pupDirty(); };
  if ($('#pup-s-kdel')) $('#pup-s-kdel').onclick = () => { pupPush(); ks.splice(PUP.selKey, 1); PUP.selKey = -1; pupSelPanel(); pupDirty(); };
  if ($('#pup-s-kclr')) $('#pup-s-kclr').onclick = () => { pupPush(); delete PUP.keys[p.id]; PUP.selKey = -1; pupSelPanel(); pupDirty(); };
}
function pupBounceUI() {
  const B = PUP.B;
  $('#pup-pre').innerHTML = Object.entries(PUP_PRESETS).map(([k, v]) => `<button class="btn sm${B.preset === k ? ' on' : ''}" data-p="${k}">${esc(T(v.name))}</button>`).join('');
  $('#pup-bon').checked = B.on; $('#pup-btag').textContent = T(B.on ? 'on' : 'off');
  for (const [id, k, f] of [['bnc', 'bnc', v => v], ['sm', 'sm', v => v || 0], ['lag', 'lag', v => v], ['amp', 'amp', v => v + '%'], ['sq', 'sq', v => v + '%']]) { $('#pup-' + id).value = B[k] || 0; $('#pup-' + id + '-v').textContent = f(B[k]); }
  $('#pup-every').querySelectorAll('button').forEach(b => b.classList.toggle('on', +b.dataset.v === B.every));
  $('#pup-blink').checked = B.blink; $('#pup-mouth').checked = B.mouth;
  $('#pup-bpm').value = Math.round(PUP.bpm); $('#pup-len').querySelectorAll('button').forEach(b => b.classList.toggle('on', +b.dataset.v === PUP.len));
  $('#pup-shape').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.s === PUP.shape));
  $('#pup-mode').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.m === PUP.mode));
  $('#pup-tool').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.t === PUP.tool));
  $('#pup-view').className = 'pup-view t-' + PUP.tool; pupPosesUI(); if (PUP.mode === 'poses') pupThumbs();
  const bg = PUP.bg; $('#pup-bgk').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === bg.k)); $('#pup-bgcrow').classList.toggle('hidden', bg.k !== 'color'); $('#pup-bgc').value = bg.c;
  $('#pup-shp').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === bg.shp)); $('#pup-shc').value = bg.sc; $('#pup-shpop').checked = bg.pop;
  const can = typeof S !== 'undefined' && S.an && S.an.bpm > 40; $('#pup-songrow').classList.toggle('hidden', !can); $('#pup-song').checked = !!(can && PUP.song);
  if (can) $('#pup-songsub').textContent = T('uses its tempo and beats') + ' · ' + Math.round(S.an.bpm) + ' BPM';
}
function pupUI() { pupList(); pupSelPanel(); pupBounceUI(); pupFeetUI(); }
function pupPosesOpen() {
  if (!PUP.parts.length) { PUP.mode = 'build'; pupMsg('Add a character first.'); return; }
  if (PUP.src !== 'poses') { PUP.P.bk = PUP.B.on; PUP.B.on = !!PUP.P.bp; } PUP.mode = 'poses'; PUP.src = 'poses'; if (PUP.tool === 'pin' || PUP.tool === 'cut') PUP.tool = 'move';
  if (!PUP.poses.length) { pupPush(); PUP.poses = [pupNewPose()]; PUP.pi = 0; pupDirty(); }
}
function pupNewPose(q) { return { id: 'q' + (++PUP.seq), v: q ? JSON.parse(JSON.stringify(q.v)) : {}, ord: q && q.ord ? q.ord.slice() : null, off: Object.assign({}, q && q.off), alt: Object.assign({}, q && q.alt), mv: q ? q.mv : 1, hd: q ? q.hd : 0, e: q ? q.e : 'flow' }; }
function pupPoseAdd() { if (!PUP.poses.length) return; pupPlay(false); pupPush(); PUP.poses.splice(PUP.pi + 1, 0, pupNewPose(PUP.poses[PUP.pi])); PUP.pi++; pupPosesUI(); pupThumbs(); pupDirty(); pupSelPanel(); }
function pupPoseGo(i) { pupPlay(false); PUP.pi = Math.max(0, Math.min(PUP.poses.length - 1, i)); pupPosesUI(); pupSelPanel(); }
function pupPoseDel(i) { if (PUP.poses.length < 2) { pupMsg('One pose has to stay.'); return; } pupPlay(false); pupPush(); PUP.poses.splice(i, 1); if (PUP.pi >= i) PUP.pi = Math.max(0, PUP.pi - 1); pupPosesUI(); pupThumbs(); pupDirty(); pupSelPanel(); }
const pupSec = b => (Math.round(b * 60 / PUP.bpm * 100) / 100) + ' s';
function pupPosesUI() {
  const on = PUP.mode === 'poses'; $('#pupapp').classList.toggle('poses', on); if (!on) return; const Q = PUP.poses, q = Q[PUP.pi]; if (!q) return;
  $('#pup-cards').innerHTML = Q.map((o, i) => `<div class="pp-card${i === PUP.pi ? ' on' : ''}" data-i="${i}" draggable="true" title="${esc(T('Click to change this pose. Drag to move it to another place.'))}"><canvas width="104" height="104"></canvas><b>${i + 1}</b><span>${pupSec(o.mv + o.hd)}</span>${Q.length > 1 ? `<button data-x="${i}" title="${esc(T('Remove this pose'))}"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg></button>` : ''}</div>`).join('');
  const c = $('#pup-cards .on'); if (c) c.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  (PUP.th || []).forEach((t, i) => { const v = $('#pup-cards').children[i]; if (v && t) v.firstChild.getContext('2d').drawImage(t, 0, 0); });
  $('#pp-hint').hidden = Q.length > 1;
  $('#pp-n').textContent = T('Pose {0}').replace('{0}', PUP.pi + 1); $('#pp-feel').innerHTML = PUP_FEEL.map(([k, n, h]) => `<button data-v="${k}" class="${q.e === k ? 'on' : ''}" title="${esc(T(h))}">${esc(T(n))}</button>`).join('');
  $('#pp-mv').value = q.mv; $('#pp-mv-v').textContent = pupSec(q.mv); $('#pp-hd').value = q.hd; $('#pp-hd-v').textContent = pupSec(q.hd);
  $('#pp-loop').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === PUP.P.loop));
  $('#pp-over').value = PUP.P.over; $('#pp-over-v').textContent = PUP.P.over; $('#pp-ik').checked = PUP.P.ik; $('#pp-ghost').checked = PUP.P.ghost;
  const L = pupLen(); $('#pp-tot').textContent = Q.length < 2 ? '' : pupSec(L) + ' · ' + Math.round(L * 100) / 100 + ' ' + T('beats');
}
function pupThumbs() {                 // the little pictures on the pose cards
  clearTimeout(PUP.thT); PUP.thT = setTimeout(() => {
    if (PUP.mode !== 'poses' || PUP.playing) return; const [W, H] = pupWH(), f = imCanvas(W, H), fx = f.getContext('2d');
    PUP.th = PUP.poses.map((_, i) => { PUP.still = i; pupDraw(fx, W, H, 0, false, true); PUP.still = null; const t = imCanvas(104, 104), k = Math.min(104 / W, 104 / H), x = t.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(f, (104 - W * k) / 2, (104 - H * k) / 2, W * k, H * k); return t; });
    pupPosesUI(); }, 120);
}
function pupPosesTick() {
  const L = pupLen(), t = PUP.playing ? ((PUP.t % L) + L) % L : 0; let i = PUP.pi; if (PUP.playing) { const g = pupSpan(PUP.t, 0); i = g.st[g.u > 0.5 ? g.nx : g.j].i; }
  if (PUP.tickI !== i || PUP.tickP !== PUP.playing) { PUP.tickI = i; PUP.tickP = PUP.playing; [...$('#pup-cards').children].forEach((c, j) => c.classList.toggle('now', PUP.playing && j === i)); }
  $('#pup-time').textContent = PUP.playing ? pupSec(t) : (PUP.pi + 1) + ' / ' + PUP.poses.length;
}
$('#pup-cards').onclick = e => { const x = e.target.closest('[data-x]'); if (x) { pupPoseDel(+x.dataset.x); return; } const c = e.target.closest('.pp-card'); if (c) pupPoseGo(+c.dataset.i); };
$('#pup-cards').addEventListener('dragstart', e => { const c = e.target.closest('.pp-card'); if (!c) return; e.dataTransfer.setData('text/pose', c.dataset.i); e.dataTransfer.effectAllowed = 'move'; });
$('#pup-cards').addEventListener('dragover', e => { if ([...e.dataTransfer.types].includes('text/pose')) e.preventDefault(); });
$('#pup-cards').addEventListener('drop', e => { const f = +e.dataTransfer.getData('text/pose'), c = e.target.closest('.pp-card'); if (!c || isNaN(f)) return; e.preventDefault(); const to = +c.dataset.i; if (to === f) return; pupPush(); PUP.poses.splice(to, 0, PUP.poses.splice(f, 1)[0]); PUP.pi = to; pupPosesUI(); pupThumbs(); pupDirty(); });
$('#pp-add').onclick = () => pupPoseAdd();
$('#pp-feel').onclick = e => { const b = e.target.closest('button'), q = PUP.poses[PUP.pi]; if (!b || !q) return; pupPush(); q.e = b.dataset.v; pupPosesUI(); pupDirty(); };
for (const k of ['mv', 'hd']) $('#pp-' + k).oninput = e => { const q = PUP.poses[PUP.pi]; if (!q) return; if (!PUP.slT || performance.now() - PUP.slT > 800) pupPush(); PUP.slT = performance.now(); q[k] = +e.target.value; $('#pp-' + k + '-v').textContent = pupSec(q[k]); const c = $('#pup-cards').children[PUP.pi]; if (c) c.querySelector('span').textContent = pupSec(q.mv + q.hd); const L = pupLen(); $('#pp-tot').textContent = PUP.poses.length < 2 ? '' : pupSec(L) + ' · ' + Math.round(L * 100) / 100 + ' ' + T('beats'); pupDirty(); };
$('#pp-all').onclick = () => { const q = PUP.poses[PUP.pi]; if (!q) return; pupPush(); for (const o of PUP.poses) { o.mv = q.mv; o.hd = q.hd; o.e = q.e; } pupPosesUI(); pupDirty(); pupMsg('Every pose now has this timing and feel.'); };
$('#pp-reset').onclick = () => { const q = PUP.poses[PUP.pi]; if (!q) return; pupPush(); Object.assign(q, { v: {}, ord: null, off: {}, alt: {} }); pupThumbs(); pupSelPanel(); pupDirty(); };
$('#pp-loop').onclick = e => { const b = e.target.closest('button'); if (!b) return; pupPush(); PUP.P.loop = b.dataset.v; pupPosesUI(); pupDirty(); };
$('#pp-over').oninput = e => { PUP.P.over = +e.target.value; $('#pp-over-v').textContent = e.target.value; pupDirty(); };
const pupFeetUI = () => { for (const c of document.querySelectorAll('.pp-feet')) c.checked = PUP.P.feet !== false; };
for (const c of document.querySelectorAll('.pp-feet')) c.onchange = e => { PUP.P.feet = e.target.checked; pupFeetUI(); pupThumbs(); pupDirty(); };
$('#pp-ik').onchange = e => { PUP.P.ik = e.target.checked; pupDirty(); }; $('#pp-ghost').onchange = e => { PUP.P.ghost = e.target.checked; pupDirty(); };
function pupTool(t) { PUP.tool = t; if (t === 'cut' && PUP.mode !== 'build') { PUP.mode = 'build'; pupSelPanel(); } if (t === 'cut') pupPlay(false); if (t === 'turn' && PUP.mode === 'build') { pupPlay(false); if (pupPosesOn()) pupPosesOpen(); else PUP.mode = 'anim'; pupSelPanel(); } if (t === 'pin' && PUP.mode !== 'build') { PUP.mode = 'build'; pupSelPanel(); } if (t === 'pin') pupPlay(false); pupBounceUI(); }
$('#pup-pre').onclick = e => { const b = e.target.closest('button'); if (!b) return; pupPush(); PUP.B.preset = b.dataset.p; PUP.B.on = true; pupBounceUI(); pupDirty(); if (!PUP.playing) pupPlay(true); };
$('#pup-bon').onchange = e => { pupPush(); PUP.B.on = e.target.checked; pupBounceUI(); pupDirty(); };
for (const id of ['bnc', 'sm', 'lag', 'amp', 'sq']) $('#pup-' + id).oninput = e => { if (!PUP.slT || performance.now() - PUP.slT > 800) pupPush(); PUP.slT = performance.now(); PUP.B[id] = +e.target.value; $('#pup-' + id + '-v').textContent = e.target.value + (id === 'amp' || id === 'sq' ? '%' : ''); pupDirty(); };
$('#pup-every').onclick = e => { const b = e.target.closest('button'); if (!b) return; pupPush(); PUP.B.every = +b.dataset.v; pupBounceUI(); pupDirty(); };
$('#pup-blink').onchange = e => { pupPush(); PUP.B.blink = e.target.checked; pupDirty(); };
$('#pup-mouth').onchange = e => { pupPush(); PUP.B.mouth = e.target.checked; pupDirty(); };
$('#pup-bpm').onchange = e => { pupPush(); PUP.bpm = Math.max(40, Math.min(240, +e.target.value || 120)); PUP.song = false; pupBounceUI(); pupDirty(); };
$('#pup-tap').onclick = () => {
  const now = performance.now(); PUP.taps = PUP.taps.filter(t => now - t < 2500); PUP.taps.push(now);
  if (PUP.taps.length >= 3) { const d = (PUP.taps[PUP.taps.length - 1] - PUP.taps[0]) / (PUP.taps.length - 1); PUP.bpm = Math.round(Math.max(40, Math.min(240, 60000 / d))); PUP.song = false; pupBounceUI(); pupDirty(); }
};
$('#pup-song').onchange = e => { PUP.song = e.target.checked; if (PUP.song && S.an) { PUP.bpm = S.an.bpm; } if (!PUP.song && typeof audio !== 'undefined') audio.pause(); pupBounceUI(); pupDirty(); if (PUP.playing) pupPlay(true); };
$('#pup-len').onclick = e => { const b = e.target.closest('button'); if (!b) return; pupPush(); PUP.len = +b.dataset.v; for (const id in PUP.keys) PUP.keys[id] = PUP.keys[id].filter(k => k.b < PUP.len); pupBounceUI(); pupDirty(); };
$('#pup-shape').onclick = e => {              // a new shape: everything keeps its place relative to the middle
  const b = e.target.closest('button'); if (!b || b.dataset.s === PUP.shape) return; pupPush(); const [W0, H0] = pupWH(); PUP.shape = b.dataset.s; const [W1, H1] = pupWH();
  for (const p of PUP.parts) { p.x += (W1 - W0) / 2; p.y += (H1 - H0) / 2; } pupBounceUI(); pupDirty();
};
$('#pup-mode').onclick = e => { const b = e.target.closest('button'); if (!b) return; PUP.mode = b.dataset.m; if (PUP.mode === 'anim' && PUP.src === 'poses') { PUP.P.bp = PUP.B.on; if (PUP.P.bk != null) PUP.B.on = PUP.P.bk; PUP.src = 'keys'; } if (PUP.mode === 'poses') { pupPlay(false); pupPosesOpen(); } if (PUP.mode === 'build' && PUP.tool === 'turn') PUP.tool = 'move'; if (PUP.mode === 'anim') pupPlay(false); pupBounceUI(); pupSelPanel(); };
$('#pup-tool').onclick = e => { const b = e.target.closest('button'); if (b) pupTool(b.dataset.t); };
$('#pup-bgk').onclick = e => { const b = e.target.closest('button'); if (!b) return; pupPush(); PUP.bg.k = b.dataset.v; pupBounceUI(); pupDirty(); };
$('#pup-bgc').oninput = e => { PUP.bg.c = e.target.value; pupDirty(); };
$('#pup-shp').onclick = e => { const b = e.target.closest('button'); if (!b) return; pupPush(); PUP.bg.shp = b.dataset.v; pupBounceUI(); pupDirty(); };
$('#pup-shc').oninput = e => { PUP.bg.sc = e.target.value; pupDirty(); };
$('#pup-shpop').onchange = e => { pupPush(); PUP.bg.pop = e.target.checked; pupDirty(); };
$('#pup-play').onclick = () => pupPlay();

/* ---------- the loop into a clip */
async function pupBake(to) {
  if (PUP.busy) return; if (!PUP.parts.length) { pupMsg('Add a character first.'); return; }
  PUP.busy = true; pupPlay(false); const btns = ['#pup-save', '#pup-totl', '#pup-tobs'].map(s => $(s)); btns.forEach(b => b.disabled = true);
  try {
    const [W, H] = pupWH(), L = pupLen(), dur = L * 60 / PUP.bpm, N = Math.max(2, Math.round(dur * 60)), alpha = PUP.bg.k === 'none';
    const cv = imCanvas(W, H), x = cv.getContext('2d', { willReadFrequently: true });      // every frame is read back: kept off the graphics card this is three times as fast
    const { id } = await (await fetch('/api/bake/start', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ n: N, alpha, fps: 60 }) })).json();
    const sends = [];
    for (let i = 0; i < N; i++) {
      pupDraw(x, W, H, (PUP.P.loop === 'once' && pupPosesOn() ? i / (N - 1) : i / N) * L, false);
      const blob = alpha ? cvBlob(cv, 'image/png') : cvBlob(cv, 'image/jpeg', 0.94);
      sends.push(fetch(`/api/bake/${id}/frame/${i}`, { method: 'POST', body: blob }));
      if (sends.length >= 8) await Promise.all(sends.splice(0));
      if (i % 6 === 0) { $('#pup-st').textContent = T('Making the clip') + ' ' + Math.round(i * 100 / N) + '%'; await new Promise(r => setTimeout(r, 0)); }
    }
    await Promise.all(sends); $('#pup-st').textContent = T('Making the clip…');
    const j = await (await fetch(`/api/bake/${id}/done`, { method: 'POST' })).json(); if (!j.url) throw new Error(j.error || 'failed');
    const blob = await (await fetch(j.url)).blob(), name = `Puppet ${new Date().toTimeString().slice(0, 8).replace(/:/g, '')}.${alpha ? 'mov' : 'mp4'}`, file = new File([blob], name, { type: alpha ? 'video/quicktime' : 'video/mp4' });
    if (to === 'tl') { tlImport([file]); pupMsg(`The loop (${Math.round(L * 100) / 100} beats, ${PUP.bpm} BPM) is in the Timeline's Project panel. It loops: put it at a beat and stretch it as long as you like.`); }
    else if (to === 'bs') { addToBin(file); pupMsg(`The loop (${Math.round(L * 100) / 100} beats, ${PUP.bpm} BPM) is in Beat Sync's bin: use it as a cut or as an overlay layer${alpha ? ' (it is see-through)' : ''}.`); }
    else { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); pupMsg('Saved: ' + name); }
  } catch (err) { pupMsg('The clip could not be made: ' + (err.message || err)); }
  PUP.busy = false; btns.forEach(b => b.disabled = false);
}
$('#pup-save').onclick = () => pupBake('file'); $('#pup-totl').onclick = () => pupBake('tl'); $('#pup-tobs').onclick = () => pupBake('bs');

/* ---------- kept between sessions (this PC's browser storage: the parts as PNG) */
function pupDirty() { clearTimeout(PUP.saveT); PUP.saveT = setTimeout(pupStore, 900); }
function pupDB() { return new Promise((res, rej) => { const r = indexedDB.open('kiru-puppet', 1); r.onupgradeneeded = () => r.result.createObjectStore('p'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }
async function pupStore() {
  try {
    const used = new Set(); for (const p of PUP.parts) { used.add(p.img); if (p.alt) used.add(p.alt); }
    const imgs = {}; for (const id of used) { const cv = PUP.img[id]; if (cv) imgs[id] = await new Promise(r => cv.toBlob(r, 'image/png')); }
    const db = await pupDB(), tx = db.transaction('p', 'readwrite'); tx.objectStore('p').put({ js: pupSnap(), seq: PUP.seq, imgs }, 'cur'); await new Promise(r => { tx.oncomplete = r; tx.onerror = r; }); db.close();
  } catch (e) {}
}
function pupProjSnap() {
  if (!PUP.parts.length) return null; const imgs = {}; for (const p of PUP.parts) for (const i of [p.img, p.alt]) if (i && PUP.img[i]) imgs[i] = aniURL(PUP.img[i]); return { js: pupSnap(), seq: PUP.seq, imgs };
}
async function pupProjLoad(v) {
  const imgs = {}; for (const [k, u] of Object.entries(v.imgs || {})) imgs[k] = await (await fetch(u)).blob();
  try { const db = await pupDB(), tx = db.transaction('p', 'readwrite'); tx.objectStore('p').put({ js: v.js, seq: v.seq, imgs }, 'cur'); await new Promise(r => { tx.oncomplete = r; tx.onerror = r; }); db.close(); } catch (e) {} PUP.loaded = true; PUP.sel = null; PUP.undo = []; PUP.redo = []; PUP.hitCache = {}; await pupLoad(); if (gMode() === 'pup') pupUI();
}
async function pupLoad() {
  try {
    const db = await pupDB(), tx = db.transaction('p', 'readonly'), rq = tx.objectStore('p').get('cur'); const v = await new Promise(r => { rq.onsuccess = () => r(rq.result); rq.onerror = () => r(null); }); db.close();
    if (!v) return;
    for (const [id, b] of Object.entries(v.imgs || {})) { const bmp = await createImageBitmap(b), c = imCanvas(bmp.width, bmp.height); c.getContext('2d').drawImage(bmp, 0, 0); PUP.img[id] = c;
      const t = imCanvas(76, 76), k = Math.min(76 / c.width, 76 / c.height); t.getContext('2d').drawImage(c, (76 - c.width * k) / 2, (76 - c.height * k) / 2, c.width * k, c.height * k); PUP.thumbs[id] = t.toDataURL('image/png'); }
    const o = JSON.parse(v.js); Object.assign(PUP, { parts: o.parts || [], keys: o.keys || {}, B: Object.assign(PUP.B, o.B || {}), bpm: o.bpm || 120, len: o.len || 4, shape: o.shape || 'square', bg: Object.assign(PUP.bg, o.bg || {}), poses: o.poses || [], src: o.src || 'keys', P: Object.assign(PUP.P, o.P || {}) });
    PUP.seq = Math.max(PUP.seq, v.seq || 0);
  } catch (e) {}
}
async function pupShow() {
  if (!PUP.loaded) { PUP.loaded = true; await pupLoad(); if (typeof S !== 'undefined' && S.an && S.an.bpm > 40 && !PUP.parts.length) PUP.bpm = Math.round(S.an.bpm); }
  pupUI(); PUP.last = 0; if (!PUP.looping) requestAnimationFrame(pupLoop);
}
document.addEventListener('keydown', e => {
  if (!document.body.classList.contains('pup') || isTyping(e.target)) return;
  const k = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && (k === 'z' || k === 'y')) { e.preventDefault(); (k === 'y' || e.shiftKey) ? pupRedo() : pupUndo(); return; }
  if ((e.ctrlKey || e.metaKey) && k === 'a' && PUP.parts.length) { e.preventDefault(); PUP.sel = PUP.sel || PUP.parts[0].id; PUP.multi = PUP.parts.map(p => p.id).filter(id => id !== PUP.sel); PUP.selKey = -1; pupList(); pupSelPanel(); return; }
  if (k === 'escape' && (PUP.multi || []).length) { PUP.multi = []; pupList(); pupSelPanel(); return; }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.code === 'Space') { e.preventDefault(); if (e.target.tagName === 'BUTTON') e.target.blur(); pupPlay(); return; }
  if (PUP.mode === 'poses' && (k === 'arrowleft' || k === 'arrowright')) { e.preventDefault(); pupPoseGo(PUP.pi + (k === 'arrowright' ? 1 : -1)); return; }
  if (PUP.mode === 'poses' && k === 'n') { pupPoseAdd(); return; }
  if (k === 'v') pupTool('move'); else if (k === 'r') pupTool('turn'); else if (k === 'p') pupTool('pin'); else if (k === 'c') pupTool('cut');
  else if ((k === 'delete' || k === 'backspace') && PUP.sel && PUP.selKey >= 0) { const ks = PUP.keys[PUP.sel]; if (ks && ks[PUP.selKey]) { e.preventDefault(); pupPush(); ks.splice(PUP.selKey, 1); PUP.selKey = -1; pupSelPanel(); pupDirty(); } }
});

