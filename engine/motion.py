"""Motion: easing curves, keyframes, motion blur."""

import math as _math
import os
import shutil

from flask import request, send_file

from .config import app, FPS, UPLOAD_DIR
from .helpers import _fnum
from .transitions import leak_png
from .color import kf_expr, kf_value
from .text_layers import (
    _MExpr, _MNum, FX, TXA_BLUR, TXA_EO, TXA_IN, TXA_LOOP, TXA_OUT, TXA_PERSP, TXA_PICS_IN, TXA_S0, TXA_S1,
    TXA_SIGMAX, TXA_SLIDE)

# ---------------------------------------------------------------------------
# Motion feel: how a move travels between two keyframes. One set of curves for every move in Kiru
# (keyframes, animations, camera), picked by feel instead of a graph. dir: 'in' = starts slow (speeds up),
# 'out' = ends slow (lands softly), 'io' = both. amt 0..100 = how much overshoot / bounce / velocity.
# The page has the same maths line for line (feelCurve).
# ---------------------------------------------------------------------------
FEELS = ("linear", "smooth", "glide", "snappy", "whip", "overshoot", "elastic", "bounce", "flow")


def feel_parse(v):
    """'whip:out:40' -> ('whip', 'out', 40); anything else -> None."""
    if not isinstance(v, str) or v.count(":") != 2:
        return None
    f, d, a = v.split(":")
    if f not in FEELS or d not in ("in", "out", "io"):
        return None
    try:
        a = max(0.0, min(100.0, float(a)))
    except ValueError:
        a = 50.0
    return f, d, a


def _feel_out(M, f, a, q):
    """The 'ends slow' form of a feel (q 0..1 -> 0..1)."""
    if f == "smooth":
        return q * (2 - q)
    if f == "glide":
        return M.sin(q * (_math.pi / 2))
    if f == "snappy":
        u = 1 - q
        return 1 - u * u * u * u
    if f == "whip":
        return (1 - M.exp(-(5 + 5 * a / 100) * q)) / (1 - _math.exp(-(5 + 5 * a / 100)))
    if f == "overshoot":
        k = 0.6 + 3.4 * a / 100                          # 1.70158 = the classic back ease (a ~ 32)
        u = q - 1
        return 1 + (k + 1) * u * u * u + k * u * u
    if f == "elastic":
        n = 1.5 + 3 * a / 100                            # half-swings before it settles
        d = 7 - 3 * a / 100                              # how fast the swing dies away
        return 1 - M.exp(-d * q) * M.cos(n * _math.pi * q) * (1 - q)
    if f == "bounce":
        n1, d1 = 7.5625, 2.75
        b1, b2, b3 = q - 1.5 / d1, q - 2.25 / d1, q - 2.625 / d1
        r0, r1, r2, r3 = n1 * q * q, n1 * b1 * b1 + 0.75, n1 * b2 * b2 + 0.9375, n1 * b3 * b3 + 0.984375
        L1, L2, L3 = M.lt(q, 1 / d1), M.lt(q, 2 / d1), M.lt(q, 2.5 / d1)
        return L1 * r0 + (1 - L1) * (L2 * r1 + (1 - L2) * (L3 * r2 + (1 - L3) * r3))
    return q


def feel_curve(M, f, d, a, q):
    """Progress 0..1 at q 0..1 for feel f, direction d, amount a. M = _MNum (numbers) or _MExpr (FFmpeg text)."""
    if f == "linear":
        return q
    if f == "flow":                                      # velocity: fast - slow - fast (the speed dips in the middle)
        k = 0.5 + 0.45 * a / 100
        return q + k * M.sin(2 * _math.pi * q) / (2 * _math.pi)
    if f == "smooth" and d == "io":
        return q * q * (3 - 2 * q)
    if d == "out":
        return _feel_out(M, f, a, q)
    if d == "in":
        return 1 - _feel_out(M, f, a, 1 - q)
    L = M.lt(q, 0.5)                                     # both: the first half starts slow, the second ends slow
    return L * (0.5 - 0.5 * _feel_out(M, f, a, 1 - 2 * q)) + (1 - L) * (0.5 + 0.5 * _feel_out(M, f, a, 2 * q - 1))


def txa_eo(M, q):
    """Ease-out: 1 - exp(-6t) (normalised so it ends exactly on 1)."""
    return (1 - M.exp(-6 * q)) / TXA_EO


def txa_eio(M, q):
    """Ease-in-out: the sigmoid 1 / (1 + exp(-10 (t - 0.5))) (normalised to 0..1)."""
    return (1 / (1 + M.exp(-10 * (q - 0.5))) - TXA_S0) / (TXA_S1 - TXA_S0)


def txa_spring(M, q):
    """Bounce / Pop: ease-out + a damped spring, amplitude * exp(-decay t) * sin(frequency t)."""
    return txa_eo(M, q) + 0.9 * M.exp(-4 * q) * M.sin(2 * _math.pi * q)


def txa_hash(M, s):
    """A repeatable 0..1 'random' number for step s (the same in the page)."""
    r = M.sin(s * 12.9898 + 78.233) * 43758.5453
    return r - M.floor(r)


def txa_norm(a):
    """Clean an animation dict from the page: {in: {type, dur}, out: {...}, loop: {...}}."""
    a = a or {}
    out = {}
    for slot, names, dflt in (("in", TXA_IN, 0.4), ("out", TXA_OUT, 0.4), ("loop", TXA_LOOP, 0.5)):
        v = a.get(slot) or {}
        t = v.get("type") if v.get("type") in names else "none"
        out[slot] = {"type": t, "dur": _fnum(v.get("dur"), dflt, 0.1, 2.0)}
    return out


def txa_durs(a, L):
    """Effective In / Out lengths (s): squeezed together when the clip is shorter than both."""
    din = a["in"]["dur"] if a["in"]["type"] != "none" else 0.0
    dout = a["out"]["dur"] if a["out"]["type"] != "none" else 0.0
    if din + dout > L > 0:
        k = L / (din + dout)
        din, dout = din * k, dout * k
    return din, dout


def txa_motion(M, a, u, L, size):
    """Movement channels at clip-local time u (s): dx, dy (px), sc (scale x), fa (3D flip, degrees)."""
    din, dout = txa_durs(a, L)
    dx, dy, sc, fa = 0.0, 0.0, 1.0, 0.0
    ti, to, tl = a["in"]["type"], a["out"]["type"], a["loop"]["type"]
    if din > 0:
        qi = M.clip(u / din, 0, 1)
        if ti == "slideup":
            dy = dy + TXA_SLIDE * (1 - txa_eo(M, qi))
        elif ti == "pop":
            sc = sc * txa_spring(M, qi)
        elif ti == "flipup":
            fa = fa + 90 * (1 - txa_eo(M, qi))
        elif ti == "bounce":                     # drops in from above and bounces to rest
            dy = dy - 1.4 * TXA_SLIDE * M.abs(M.cos(3 * _math.pi * qi)) * (1 - qi) * (1 - qi)
        elif ti == "glitch":                     # jitters sideways, settling as it lands (a new offset every 2 frames)
            dx = dx + 0.35 * size * (1 - qi) * (2 * txa_hash(M, M.floor(u * 15 + 1e-6)) - 1)
    if dout > 0:
        vo = M.clip((u + 1.0 / FPS - (L - dout)) / dout, 0, 1)
        if to == "slidedown":
            dy = dy + TXA_SLIDE * txa_eio(M, vo)
        elif to == "shrink":
            sc = sc * (1 - txa_eio(M, vo))
    P = a["loop"]["dur"]
    if tl == "pulse":
        sc = sc * (1 + 0.05 * (0.5 - 0.5 * M.cos(2 * _math.pi * u / P)))
    elif tl == "wave":
        dy = dy - 0.12 * size * M.sin(2 * _math.pi * u / P)
    elif tl == "glitch":                         # a short sideways burst at the start of every cycle
        ph = u / P - M.floor(u / P)
        dx = dx + 0.3 * size * M.clip((0.18 - ph) * 1e6, 0, 1) * (2 * txa_hash(M, M.floor(u * 15 + 1e-6)) - 1)
    return dx, dy, sc, fa


def txa_flicker(u, P):
    s = _math.floor(u / (P / 6) + 1e-9)
    r = _math.sin(s * 12.9898 + 78.233) * 43758.5453
    r -= _math.floor(r)
    return 0.12 if r < 0.2 else 0.55 if r < 0.32 else 1.0


def txa_look(a, u, L):
    """Opacity multiplier + blur (sigma px) at time u (numbers only)."""
    din, dout = txa_durs(a, L)
    al, bl = 1.0, 0.0
    M = _MNum
    ti, to = a["in"]["type"], a["out"]["type"]
    if din > 0:
        qi = M.clip(u / din, 0, 1)
        if ti == "fade":
            al *= txa_eo(M, qi)
        elif ti in ("slideup", "flipup"):
            al *= txa_eo(M, M.clip(2 * qi, 0, 1))
        elif ti == "pop":
            al *= txa_eo(M, M.clip(3 * qi, 0, 1))
        elif ti == "blurin":
            al *= txa_eo(M, qi)
            bl += TXA_BLUR * (1 - txa_eo(M, qi))
        elif ti == "bounce":
            al *= txa_eo(M, M.clip(4 * qi, 0, 1))
        elif ti == "glitch" and qi < 1:
            al *= 0.35 if txa_hash(M, _math.floor(u * 15 + 1e-6) + 7) < 0.3 else 1.0
    if dout > 0:
        vo = M.clip((u + 1.0 / FPS - (L - dout)) / dout, 0, 1)
        if to == "fadeout":
            al *= 1 - txa_eio(M, vo)
        elif to in ("slidedown", "shrink"):
            al *= 1 - txa_eio(M, M.clip(2 * vo - 1, 0, 1))
        elif to == "blurout":
            al *= 1 - txa_eio(M, vo)
            bl += TXA_BLUR * txa_eio(M, vo)
    if a["loop"]["type"] == "flicker":
        al *= txa_flicker(u, a["loop"]["dur"])
    elif a["loop"]["type"] == "neon":            # a neon tube: breathes, with the odd dropout
        P = a["loop"]["dur"]
        al *= 0.86 + 0.14 * _math.sin(2 * _math.pi * u / P)
        if txa_hash(M, _math.floor(u / (P / 8) + 1e-9) + 3) < 0.07:
            al *= 0.35
    return al, bl


def txa_mb(v):
    """Motion blur (sigma px) for an edge moving v px per frame: slow = sharp, fast = smeared."""
    return 0.0 if v < 4 else min(24.0, 0.22 * (v - 4))


def txa_pad(sig):
    """Clear margin (px) added round the text picture for a blur of this sigma."""
    return int(_math.ceil(3 * sig)) + 2 if sig > 0 else 0


def txa_chars(a, k, L, n):
    """Typewriter: how many characters show on clip-local frame k."""
    din, _ = txa_durs(a, L)
    if a["in"]["type"] in TXA_PICS_IN and din > 0 and n > 0:        # Letter Scatter: n pictures of the letters settling, spread over the In time
        nin = max(1, int(_math.floor(din * FPS + 0.5)))
        return n if k >= nin else min(n - 1, int(k * n // nin))
    if a["in"]["type"] != "typewriter" or din <= 0 or n <= 0:
        return n
    nin = max(1, int(_math.floor(din * FPS + 0.5)))
    return n if k >= nin else min(n, int(_math.floor((k + 1) * n / nin)))


def txa_frame(c, k):
    """Everything the text render needs for frame k: opacity, blur sigma X / Y in image px."""
    t, N = c["media"]["text"], c["dur"]
    a, L, size = t["anim"], N / FPS, t["size"]
    bw, bh = t["box"]
    u = k / FPS
    m = txa_motion(_MNum, a, u, L, size)
    m2 = txa_motion(_MNum, a, (k - 1 if k > 0 else k + 1) / FPS, L, size)
    us = kf_value(c, "scale", k) / 100
    S = us * m[2]
    al, bl = txa_look(a, u, L)
    rad = lambda d: d * _math.pi / 180
    vy = abs(m[1] - m2[1]) + abs(_math.cos(rad(m[3])) - _math.cos(rad(m2[3]))) * bh / 2 * S
    vs = abs(m[2] - m2[2]) * us * max(bw, bh) / 2
    iso = (bl ** 2 + txa_mb(vs) ** 2) ** 0.5
    sy = (iso ** 2 + txa_mb(vy) ** 2) ** 0.5
    Sx = max(0.05, S)
    Sy = max(0.05, S * max(0.2, _math.cos(rad(m[3]))))
    sgx, sgy = min(TXA_SIGMAX, iso / Sx), min(TXA_SIGMAX, sy / Sy)
    op = kf_value(c, "opacity", k) / 100 * al
    return max(0.0, min(1.0, op)), (sgx if sgx >= 0.3 else 0.0), (sgy if sgy >= 0.3 else 0.0)


def _png_from_data_url(url, path):
    import base64
    if not isinstance(url, str) or not url.startswith("data:image/png;base64,"):
        raise ValueError("A text layer's picture is missing - select it and try again.")
    with open(path, "wb") as fh:
        fh.write(base64.b64decode(url.split(",", 1)[1]))


def _link(src, dst):
    try:
        if os.path.lexists(dst):          # (a part that is rendered a second time)
            os.remove(dst)
        os.link(src, dst)
    except OSError:
        shutil.copyfile(src, dst)


def tl_text_layer(c, W, H, inputs, n_in, chains, li, tag, skip=0):
    """A text clip -> a full-frame RGBA layer at (0, 0). The browser drew the styled text (same
    code as the Image Editor) into a PNG; FFmpeg animates it: typewriter frames, opacity + blur
    per frame (sendcmd), then position / scale / rotation / 3D flip via perspective expressions."""
    from .timeline import mb_segments, subframe_warp
    from .effects import tl_place
    m, N = c["media"], c["dur"]
    t = m["text"]
    W0, H0 = int(m["w"]), int(m["h"])
    rel = lambda p: os.path.relpath(p, UPLOAD_DIR).replace(chr(92), "/")
    full = f"{tag}_tx{li}.png"
    vid = t.get("video")
    if not vid:
        _png_from_data_url(t["img"], full)
    a, L = t["anim"], N / FPS
    ss = float(t.get("ss") or 1)          # the page draws the text at this many times its size (supersampled): finer edges once it is placed
    # animations made of pictures (Typewriter, Letter Scatter in / out): one linked picture per frame of the clip
    din, dout = txa_durs(a, L)
    nin = min(N, max(1, int(_math.floor(din * FPS + 0.5)))) if a["in"]["type"] in ("typewriter",) + TXA_PICS_IN and t["tw"] and din > 0 else 0
    nout = min(N - nin, max(1, int(_math.floor(dout * FPS + 0.5)))) if a["out"]["type"] == "scatterout" and t.get("two") and dout > 0 else 0
    if vid:
        # a video layer: the file is read from where this part starts (never decoded from its beginning for every part of a long
        # render); empty frames stand in for what was skipped, so the animation still counts its frames from the layer's start
        inputs.extend(["-ss", f"{vid.get('v0', 0) + skip / FPS:.4f}", "-t", f"{max(1, N - skip) / FPS + 1:.4f}", "-i", os.path.basename(vid["path"])
                       if os.path.dirname(os.path.abspath(vid["path"])) == os.path.abspath(UPLOAD_DIR) else os.path.abspath(vid["path"])])
        idx = n_in[0]
        n_in[0] += 1
        src = f"[{idx}:v]fps={FPS},scale={W0}:{H0}:flags=bilinear,setsar=1,format=rgba,setpts=PTS-STARTPTS"
        if skip:
            chains.append(f"color=c=black@0:s={W0}x{H0}:r={FPS},format=rgba,trim=end_frame={skip},setpts=PTS-STARTPTS[tvp{li}]")
            chains.append(src + f"[tvv{li}]")
            ch = f"[tvp{li}][tvv{li}]concat=n=2:v=1:a=0,trim=end_frame={N + 1},setpts=PTS-STARTPTS"
        else:
            ch = src + f",trim=end_frame={N + 1},setpts=PTS-STARTPTS"
    elif nin or nout:
        def _pics(urls, tg):
            out_ = []
            for i, url in enumerate(urls):
                p_ = f"{tag}_tx{li}_{tg}{i}.png"
                _png_from_data_url(url, p_)
                out_.append(p_)
            return out_
        pre, post = (_pics(t["tw"], "c") if nin else []), (_pics(t["two"], "o") if nout else [])
        for k in range(N + 1):
            if k < nin:
                cnt = txa_chars(a, k, L, t["n"])
                src_ = pre[cnt] if cnt < len(pre) else full
            elif nout and k >= N - nout:
                src_ = post[min(len(post) - 1, int((k - (N - nout)) * len(post) // nout))]
            else:
                src_ = full
            _link(src_, f"{tag}_tx{li}_f{k:05d}.png")
        inputs.extend(["-framerate", str(FPS), "-start_number", "0", "-i", rel(f"{tag}_tx{li}_f%05d.png")])
        i0 = n_in[0]
        n_in[0] += 1
        ch = f"[{i0}:v]format=rgba,trim=end_frame={N + 1},setpts=PTS-STARTPTS"
    else:
        inputs.extend(["-framerate", str(FPS), "-i", rel(full)])
        idx = n_in[0]
        n_in[0] += 1
        ch = f"[{idx}:v]format=rgba,loop=loop=-1:size=1,trim=end_frame={N + 1},setpts=PTS-STARTPTS"
    # per-frame opacity + blur (only written when they change)
    frames = [txa_frame(c, k) for k in range(N)]
    blur = any(f[1] or f[2] for f in frames)
    cmd = f"{tag}_tx{li}_cmd.txt"
    last = None
    with open(cmd, "w", encoding="utf-8") as fh:
        for k, (op, bx, by) in enumerate(frames):
            cur = (round(op, 4), round(bx, 3), round(by, 3))
            if cur == last:
                continue
            last = cur
            parts = [f"colorchannelmixer@ta{li} {ch_} {cur[0]:.4f}" for ch_ in ("rr", "gg", "bb", "aa")]
            if blur:
                parts += [f"gblur@tb{li} sigma {cur[1] * ss:.3f}", f"gblur@tb{li} sigmaV {cur[2] * ss:.3f}"]
            fh.write(f"{k / FPS:.6f} " + ", ".join(parts) + ";\n")
    op0 = frames[0][0]
    still = not (vid or nin or nout or blur)            # one picture that only moves and fades
    ch += ",premultiply=inplace=1" if still else f",sendcmd=f='{rel(cmd)}',premultiply=inplace=1"
    # a clear margin all round: the blur never hits the edge, and the warp below (which goes on with the outermost pixels outside the
    # picture) has nothing to smear over the frame when a shadow reaches the edge
    E = max(4, txa_pad(max(max(f[1], f[2]) for f in frames)) if blur else 4)
    Ep = int(round(E * ss))
    ch += f",pad=iw+{2 * Ep}:ih+{2 * Ep}:{Ep}:{Ep}:color=black@0"
    W0, H0 = W0 + 2 * E, H0 + 2 * E
    if blur:
        ch += f",gblur@tb{li}=sigma={frames[0][1] * ss:.3f}:sigmaV={frames[0][2] * ss:.3f}:steps=3"
    # (premultiplied: scaling colour and alpha together is the opacity, with no dark fringes)
    if not still:
        ch += f",colorchannelmixer@ta{li}=rr={op0:.4f}:gg={op0:.4f}:bb={op0:.4f}:aa={op0:.4f}"
    CW, CH = max(W, W0), max(H, H0)
    ch += f",scale={CW}:{CH}:flags={'area' if ss > 1 and W0 * ss > CW and H0 * ss > CH else 'bicubic'}"
    # corners of the text picture: scale -> 3D tilt about X (perspective) -> rotation -> position
    def warp(Tl_s):
        Tl = FX(Tl_s)
        M = _MExpr
        dx, dy, sc, fa = txa_motion(M, a, Tl, L, t["size"])
        S = FX(f"({kf_expr(c, 'scale', Tl_s)}/100)") * sc
        R = FX(f"({kf_expr(c, 'rot', Tl_s)}*PI/180)")
        F = fa * (_math.pi / 180) if isinstance(fa, FX) else FX(f"{fa * _math.pi / 180:.9g}")
        PX = FX(kf_expr(c, "pos", Tl_s, 0)) + dx
        PY = FX(kf_expr(c, "pos", Tl_s, 1)) + dy
        cF, sF, cR, sR = M.cos(F), M.sin(F), M.cos(R), M.sin(R)
        corners = []
        for u, v in ((-W0 / 2, -H0 / 2), (W0 / 2, -H0 / 2), (-W0 / 2, H0 / 2), (W0 / 2, H0 / 2)):
            y = v * S
            kk = TXA_PERSP / (TXA_PERSP + y * sF)
            x2, y2 = u * S * kk, y * cF * kk
            corners.append(((PX + x2 * cR - y2 * sR).e, (PY + x2 * sR + y2 * cR).e))
        return ",perspective=" + ":".join(f"x{i}='{cx}':y{i}='{cy}'" for i, (cx, cy) in enumerate(corners)) + \
            ":sense=destination:eval=frame:interpolation=linear"
    segs = [(0, N + 1, 1)]
    if c.get("mb"):                       # Motion Blur (sampled): how far the text's corners travel per frame
        def _box(k_):
            dx, dy, sc, fa = txa_motion(_MNum, a, k_ / FPS, L, t["size"])
            p_ = kf_value(c, "pos", k_)
            S_ = kf_value(c, "scale", k_) / 100 * sc
            return p_[0] + dx, p_[1] + dy, W0 * S_, H0 * S_, kf_value(c, "rot", k_) + fa
        disp = []
        for k_ in range(N + 1):
            x0_, y0_, w0_, h0_, r0_ = _box(k_)
            x1_, y1_, w1_, h1_, r1_ = _box(k_ + 1)
            R_ = 0.5 * _math.hypot(max(w0_, w1_), max(h0_, h1_))
            disp.append(_math.hypot(x1_ - x0_, y1_ - y0_) + 0.5 * _math.hypot(w1_ - w0_, h1_ - h0_) + abs(r1_ - r0_) * _math.pi / 180 * R_)
        segs = mb_segments(disp, c["mb"], max(W, H))
    ch = subframe_warp(chains, ch, warp, segs, c["mb"]["a"] if c.get("mb") else 0, f"mbt{li}", still)
    if still:                                # (opacity after the move: on premultiplied colour it is the same thing)
        ch += f",sendcmd=f='{rel(cmd)}',colorchannelmixer@ta{li}=rr={op0:.4f}:gg={op0:.4f}:bb={op0:.4f}:aa={op0:.4f}"
    if skip:
        ch += f",trim=start_frame={skip},setpts=PTS-STARTPTS"
    ch += ",unpremultiply=inplace=1" + tl_place(c) + f"[ly{li}]"     # (setpts truncates: round to the frame)
    chains.append(ch)
    return f"[ly{li}]", "0", "0"



@app.get("/api/leak")
def api_leak():
    w = int(_fnum(request.args.get("w"), 1920, 16, 4000))
    h = int(_fnum(request.args.get("h"), 1080, 16, 4000))
    return send_file(leak_png(w, h), mimetype="image/png", max_age=3600)
