"""Transitions, and rendering the cuts one by one."""

import hashlib
import json
import math as _math
import os
import re
import subprocess
import threading

from . import config
from .config import BASE_DIR, CLIPS, FPS, HEAVY_ZOOM, PULSE_FRAMES, PULSE_ZOOM, SONGS, UPLOAD_DIR, WORK_DIR
from .helpers import spare_name, _fnum, _rm, NO_WINDOW, run
from .render import (
    CAM_TYPES, CHUNK_SECONDS, CHUNK_SECTIONS, DUO_FITS, FILL_FILTERS, MAX_SPEED, MIN_SPEED, MLINES_N, MULTI,
    parse_card, parse_co, parse_mo, parse_off, parse_topt, POST_ONLY, punch_ease_expr, tr3_ease, tr3_ease_expr,
    tr3_faces, TR3_PERSP, tr3_q_expr, TR3_SPARK, TR3_STAR_K, tr3_when, TRI_FITS, TRX, TRX_BANDS, trx_col,
    trx_mask_expr, trx_ring_expr, TRX_RINGS, trx_shard_move, trx_shards, XFADE)

# ---------------------------------------------------------------------------- Window transitions & shape wipes: your own picture.
# window: the picture (with a see-through hole) arrives over the outgoing shot, the next shot shows through the hole, then the
#         camera flies through the hole until the next shot fills the frame.
# shape:  the next shot grows inside the picture's silhouette (a heart, a circle, any PNG), with an optional outline.
# The page sends the picture (layer) and the hole / silhouette (mask) as PNGs; every frame's placement is win_xf() (= winXf()).
_GCTX = {}                                   # the graph being built: its inputs list (the window pictures are image sequences)


def parse_win(v):
    if not isinstance(v, dict):
        return None
    L, Mk = v.get("layer"), v.get("mask")
    if not (isinstance(L, str) and L.startswith("data:image/png;base64,") and isinstance(Mk, str) and Mk.startswith("data:image/png;base64,")):
        return None
    bb = v.get("bb") if isinstance(v.get("bb"), list) and len(v.get("bb")) == 4 else [0.5, 0.5, 0.3, 0.3]
    return {"layer": L, "mask": Mk, "mode": "shape" if v.get("mode") == "shape" else "window", "bb": [_fnum(x, 0.5, 0.0, 1.0) for x in bb],
            "st": v.get("st") if v.get("st") in ("rise", "drop", "left", "right", "pop", "spin", "none") else "rise",
            "sz": _fnum(v.get("sz"), 0.7, 0.1, 1.5), "tilt": _fnum(v.get("tilt"), 0, -45, 45), "spin": _fnum(v.get("spin"), 0, -720, 720),
            "ox": _fnum(v.get("ox"), 0.5, 0, 1), "oy": _fnum(v.get("oy"), 0.5, 0, 1)}


def _win_ease_over(q):
    k, u = 1.70158 * 1.3, q - 1
    return 1 + (k + 1) * u * u * u + k * u * u


def win_xf(w, u, W, H, pw, ph):
    """Where the picture is at u (0..1 through the transition): (centre x, centre y, scale, turn in degrees). = winXf() in the page."""
    from .text_layers import _MNum
    from .motion import feel_curve
    s0 = w["sz"] * min(W / pw, H / ph)
    hx, hy, hw, hh = w["bb"]
    ox, oy = (hx - 0.5) * pw, (hy - 0.5) * ph                       # the hole's / silhouette's centre, from the picture's centre
    if w["mode"] == "shape":                                        # grows from where you put it, with a turn; covers the frame at the end
        e = feel_curve(_MNum, "snappy", "io", 50, min(1.0, u))
        cover = 1.5 * max(W / max(1.0, hw * pw), H / max(1.0, hh * ph))
        s = 0.001 * (1 - e) + cover * e
        cx, cy = w["ox"] * W + (W / 2 - w["ox"] * W) * e, w["oy"] * H + (H / 2 - w["oy"] * H) * e
        r = w["tilt"] + w["spin"] * (1 - e)
        a = r * _math.pi / 180
        return cx - (ox * _math.cos(a) - oy * _math.sin(a)) * s, cy - (ox * _math.sin(a) + oy * _math.cos(a)) * s, s, r
    A = 0.38
    ua = min(1.0, u / A)
    e = 1.0 if w["st"] == "none" else _win_ease_over(ua)
    cx, cy, s, r = W / 2, H / 2, s0, w["tilt"]
    if w["st"] == "rise":
        cy = H / 2 + (H / 2 + ph * s0 / 2) * (1 - e)
    elif w["st"] == "drop":
        cy = H / 2 - (H / 2 + ph * s0 / 2) * (1 - e)
    elif w["st"] == "left":
        cx = W / 2 - (W / 2 + pw * s0 / 2) * (1 - e)
    elif w["st"] == "right":
        cx = W / 2 + (W / 2 + pw * s0 / 2) * (1 - e)
    elif w["st"] == "pop":
        s = max(0.001, s0 * e)
    elif w["st"] == "spin":
        s, r = max(0.001, s0 * e), w["tilt"] + 360 * (1 - min(1.0, e))
    uz = max(0.0, (u - A) / (1 - A))
    if uz <= 0:
        return cx, cy, s, r
    z = feel_curve(_MNum, "smooth", "in", 50, uz)                    # then the fly-through: speeding up into the hole
    s1 = s0 * 1.35 * max(W / max(1.0, hw * pw * s0), H / max(1.0, hh * ph * s0))
    s = s0 * (s1 / s0) ** z
    r = w["tilt"] * (1 - z)
    a = r * _math.pi / 180
    a0 = w["tilt"] * _math.pi / 180
    hx0, hy0 = W / 2 + (ox * _math.cos(a0) - oy * _math.sin(a0)) * s0, H / 2 + (ox * _math.sin(a0) + oy * _math.cos(a0)) * s0
    hxs, hys = hx0 + (W / 2 - hx0) * z, hy0 + (H / 2 - hy0) * z      # the hole's centre slides to the frame's centre
    return hxs - (ox * _math.cos(a) - oy * _math.sin(a)) * s, hys - (ox * _math.sin(a) + oy * _math.cos(a)) * s, s, r


WIN_MB = 0.7                                  # the fly-through's motion blur shutter (part of a frame)


def win_blur_n(w, u, T):
    """Sub-frame moments for the frame at u (= winBlurN): more when the picture grows fast."""
    if w["mode"] == "window" and u <= 0.38:
        return 1
    return 16


def win_frames(w, T, W, H, key):
    """T frames of the picture and of its mask, placed -> (layer pattern, mask pattern) in WORK_DIR."""
    from PIL import Image
    os.makedirs(WORK_DIR, exist_ok=True)
    tag = hashlib.sha1((w["layer"] + w["mask"] + json.dumps([w["mode"], w["bb"], w["st"], w["sz"], w["tilt"], w["spin"], w["ox"], w["oy"], T, W, H])).encode()).hexdigest()[:14]
    import base64, io
    lp, mp = os.path.join(WORK_DIR, f"win_{tag}_l%04d.png"), os.path.join(WORK_DIR, f"win_{tag}_m%04d.png")
    if os.path.exists(lp % (T - 1)) and os.path.exists(mp % (T - 1)):
        return lp, mp
    L = Image.open(io.BytesIO(base64.b64decode(w["layer"].split(",", 1)[1]))).convert("RGBA")
    Mk = Image.open(io.BytesIO(base64.b64decode(w["mask"].split(",", 1)[1]))).convert("L").resize(L.size, Image.BILINEAR)
    pw, ph = L.size
    import numpy as np
    for k in range(T):
        u = (k + 0.5) / T
        last = k == T - 1
        Ks = win_blur_n(w, u, T)                                    # motion blur: the fly-through at Ks moments inside the frame, averaged
        la, ma = None, None
        for q in range(Ks):
            uq = min(1.0, max(0.0, u + (WIN_MB * (q / (Ks - 1) - 0.5) / T if Ks > 1 else 0.0)))
            cx, cy, sc, r = win_xf(w, uq, W, H, pw, ph)
            a = -r * _math.pi / 180                                # PIL wants the inverse: output (x, y) -> picture (x', y')
            ca, sa = _math.cos(a), _math.sin(a)
            coef = (ca / sc, -sa / sc, pw / 2 - (ca * cx - sa * cy) / sc, sa / sc, ca / sc, ph / 2 - (sa * cx + ca * cy) / sc)
            l_ = np.asarray(L.transform((W, H), Image.AFFINE, coef, resample=Image.BICUBIC), np.float32)
            m_ = np.asarray(Mk.transform((W, H), Image.AFFINE, coef, resample=Image.BILINEAR, fillcolor=0), np.float32)
            l_[..., :3] *= l_[..., 3:4] / 255.0                    # (premultiplied while averaging)
            la, ma = (l_, m_) if la is None else (la + l_, ma + m_)
        la, ma = la / Ks, ma / Ks
        al = la[..., 3:4]
        la[..., :3] = np.where(al > 0.5, la[..., :3] * 255.0 / np.maximum(al, 1e-3), 0)
        lay = Image.new("RGBA", (W, H), (0, 0, 0, 0)) if last else Image.fromarray(np.clip(la + 0.5, 0, 255).astype(np.uint8), "RGBA")
        msk = Image.new("L", (W, H), 255) if last else Image.fromarray(np.clip(ma + 0.5, 0, 255).astype(np.uint8), "L")
        lay.save(lp % k, compress_level=1)
        msk.save(mp % k, compress_level=1)
    return lp, mp


def win_graph(w, A, B, T, W, H, chains, key):
    """A / B: RGBA streams of T frames -> label: A, B seen through the (moving) mask, the picture on top."""
    tb = f"settb=1/{FPS},setpts=N"
    if not w or "inputs" not in _GCTX:
        chains.append(f"{A}{tb}[{key}wa]")                     # no window picture yet: a plain cut in the middle, as in the preview
        chains.append(f"{B}{tb}[{key}wb]")
        chains.append(f"[{key}wa][{key}wb]blend=all_expr='if(lt(T*{FPS}+0.5,{T // 2}),A,B)',{tb}[{key}w]")
        return f"[{key}w]"
    lp, mp = win_frames(w, T, W, H, key)
    inputs, n_in = _GCTX["inputs"], _GCTX["n_in"]
    inputs.extend(["-framerate", str(FPS), "-start_number", "0", "-i", lp, "-framerate", str(FPS), "-start_number", "0", "-i", mp])
    il, im = n_in[0], n_in[0] + 1
    n_in[0] += 2
    chains.append(f"[{il}:v]format=rgba,trim=end_frame={T},{tb}[{key}wl]")
    chains.append(f"[{im}:v]format=gray,trim=end_frame={T},{tb}[{key}wm]")
    chains.append(f"{B}format=rgba,{tb}[{key}wb0]")
    chains.append(f"[{key}wb0][{key}wm]alphamerge,{tb}[{key}wb]")
    chains.append(f"{A}format=rgba,{tb}[{key}wa]")
    chains.append(f"[{key}wa][{key}wb]overlay=format=auto,{tb}[{key}wab]")
    chains.append(f"[{key}wab][{key}wl]overlay=format=auto,{tb}[{key}w]")
    return f"[{key}w]"


def trx_graph(typ, A, B, T, W, H, chains, key, opaque, col=None):
    """The Transitions library: A / B = RGBA streams of T frames -> label of T RGBA frames. Same numbers as trxComposite() in the page."""
    if typ == "xwin":
        return win_graph(col if isinstance(col, dict) else None, A, B, T, W, H, chains, key)
    tb = f"settb=1/{FPS},setpts=N"
    Nh = T // 2
    mw, mh = max(2, W // 8 * 2), max(2, H // 8 * 2)
    K = f"floor(t*{FPS}+0.5)"
    eK = tr3_ease_expr(f"(({K}+0.5)/{T})")

    def mask(lab):
        chains.append(f"color=c=black:s={mw}x{mh}:r={FPS}:d={T / FPS + 0.5:.4f},trim=end_frame={T},format=gray,"
                      f"geq=lum='{trx_mask_expr(typ, T)}',scale={W}:{H}:flags=bilinear,setsar=1,{tb}[{lab}]")

    def solid(col, lab):
        chains.append(f"color=c={col}:s={W}x{H}:r={FPS}:d={T / FPS + 0.5:.4f},trim=end_frame={T},format=rgba,{tb}[{lab}]")

    def cut(a, b, lab):                                    # a for the first Nh frames, then b
        chains.append(f"{a}trim=end_frame={Nh},{tb}[{lab}a]")
        chains.append(f"{b}trim=start_frame={Nh},setpts=PTS-STARTPTS,{tb}[{lab}b]")
        chains.append(f"[{lab}a][{lab}b]concat=n=2:v=1:a=0,format=rgba,{tb}[{lab}]")

    def through(base, top, m, lab):                        # top over base where the mask is white (top's own alpha kept)
        chains.append(f"{top}format=rgba,split[{lab}t1][{lab}t2]")
        chains.append(f"[{lab}t2]alphaextract,format=gray[{lab}ta]")
        chains.append(f"[{lab}ta][{m}]blend=all_mode=multiply[{lab}tm]")
        chains.append(f"[{lab}t1][{lab}tm]alphamerge[{lab}tx]")
        chains.append(f"{base}[{lab}tx]overlay=format=rgb:eof_action=pass,format=rgba,{tb}[{lab}]")

    out = f"[{key}out]"
    if typ in ("xpin", "xblinds", "xslices", "xmosaic", "xtorn"):
        mask(key + "m")
        through(A, B, key + "m", key + "out")
    elif typ == "xink":                                    # white ink spreads over the old shot, then the new one shows through it
        mask(key + "m")
        solid("white", key + "w")
        chains.append(f"[{key}w]split[{key}w1][{key}w2]")
        cut(A, f"[{key}w1]", key + "base")
        cut(f"[{key}w2]", B, key + "top")
        through(f"[{key}base]", f"[{key}top]", key + "m", key + "out")
    elif typ in ("xhalf", "xbloom", "xred"):
        mask(key + "m")
        if typ == "xbloom":                                 # the new shot fades in over the old one under the glow
            chains.append(f"{B}format=rgba,fade=t=in:alpha=1:start_frame=0:nb_frames={T},{tb}[{key}xb]")
            chains.append(f"{A}[{key}xb]overlay=format=rgb:eof_action=pass,format=rgba,{tb}[{key}base]")
        else:
            cut(A, B, key + "base")
        solid(trx_col(col) if typ == "xred" else "white", key + "c")
        chains.append(f"[{key}c][{key}m]alphamerge[{key}cm]")
        chains.append(f"[{key}base][{key}cm]overlay=format=rgb:eof_action=pass,format=rgba,{tb}[{key}out]")
    elif typ == "xneg":                                    # negative frames around the cut with one white frame on the beat
        cut(A, B, key + "base")
        ea, ew, eb = tr3_when(range(max(0, Nh - 2), Nh)), tr3_when([Nh]), tr3_when([Nh + 1] if Nh + 1 < T else [])
        chains.append(f"[{key}base]format=rgba,negate=enable='{ea}+{eb}',drawbox=x=0:y=0:w=iw:h=ih:color=white:t=fill:enable='{ew}',format=rgba,{tb}[{key}out]")
    elif typ == "xrgb":                                    # the colours split sideways around the cut
        cut(A, B, key + "base")
        f = ""
        for j in range(T):
            q = (j + 0.5) / T
            sft = round(0.035 * W * min(1.0, max(0.0, 1.3 * (1 - abs(2 * q - 1)))) ** 2)
            if sft >= 1:
                f += f",rgbashift=rh={sft}:bh={-sft}:edge=smear:enable='{tr3_when([j])}'"
        chains.append(f"[{key}base]format=gbrap{f},format=rgba,{tb}[{key}out]")
    elif typ == "xliquid":                                 # the old shot melts sideways in waves, a white frame on the beat, the new shot clears from it
        ys = [round(k * H / TRX_BANDS) for k in range(TRX_BANDS + 1)]
        chains.append(f"{A}format=rgba,split={TRX_BANDS + 1}[{key}a0]" + "".join(f"[{key}s{k}]" for k in range(TRX_BANDS)))
        cur = f"[{key}a0]"
        for k in range(TRX_BANDS):
            amp = f"(0.06*{W}*pow(({K}+1)/{Nh},2))"
            chains.append(f"[{key}s{k}]crop={W}:{ys[k + 1] - ys[k]}:0:{ys[k]},{tb}[{key}c{k}]")
            chains.append(f"{cur}[{key}c{k}]overlay=x='floor({amp}*sin({k}*1.7+{K}*2.3))':y={ys[k]}:eval=frame:format=rgb:eof_action=pass:"
                          f"enable='lt({K},{Nh})',{tb}[{key}v{k}]")
            cur = f"[{key}v{k}]"
        cut(cur, B, key + "base")
        mask(key + "m")
        solid("white", key + "c")
        chains.append(f"[{key}c][{key}m]alphamerge[{key}cm]")
        chains.append(f"[{key}base][{key}cm]overlay=format=rgb:eof_action=pass,format=rgba,{tb}[{key}out]")
    elif typ == "xsplit":                                  # the old shot splits in two: the top half flies up, the bottom down
        h1 = H // 2
        chains.append(f"{A}format=rgba,split[{key}p1][{key}p2]")
        chains.append(f"[{key}p1]crop={W}:{h1}:0:0,{tb}[{key}up]")
        chains.append(f"[{key}p2]crop={W}:{H - h1}:0:{h1},{tb}[{key}dn]")
        chains.append(f"{B}format=rgba,{tb}[{key}bb]")
        chains.append(f"[{key}bb][{key}up]overlay=x=0:y='-floor(({eK})*{h1})':eval=frame:format=rgb:eof_action=pass,{tb}[{key}o1]")
        chains.append(f"[{key}o1][{key}dn]overlay=x=0:y='{h1}+floor(({eK})*{h1})':eval=frame:format=rgb:eof_action=pass,format=rgba,{tb}[{key}out]")
    elif typ == "xshatter":                                # a white flash, then the old shot breaks into glass shards that fly out over the new one
        chains.append(f"{A}format=rgba,split[{key}A1][{key}A2]")
        A, A0 = f"[{key}A2]", f"[{key}A1]"
        cut(A0, B, key + "base")
        cur = f"[{key}base]"
        if Nh >= 1:
            ew = tr3_when([Nh - 1])
            chains.append(f"{cur}drawbox=x=0:y=0:w=iw:h=ih:color=white@0.6:t=fill:enable='{ew}',{tb}[{key}fl]")
            cur = f"[{key}fl]"
        tris = trx_shards(W, H)
        chains.append(f"{A}format=rgba,split={len(tris)}" + "".join(f"[{key}a{k}]" for k in range(len(tris))))
        P = f"pow(clip(({K}-{Nh}+1)/{max(1, T - Nh)},0,1),1.5)"
        P2 = f"pow(clip(({K}-{Nh}+1)/{max(1, T - Nh)},0,1),2)"
        Pl = f"clip(({K}-{Nh}+1)/{max(1, T - Nh)},0,1)"
        for k, tri in enumerate(tris):
            x0, y0, w, h, rot, ex, ey = trx_shard_move(k, tri, W, H)
            (ax, ay), (bx, by), (cx_, cy_) = [(px - x0 + 0.5, py - y0 + 0.5) for px, py in tri]
            e1 = f"((X+0.5-{ax})*({by}-{ay})-(Y+0.5-{ay})*({bx}-{ax}))"
            e2 = f"((X+0.5-{bx})*({cy_}-{by})-(Y+0.5-{by})*({cx_}-{bx}))"
            e3 = f"((X+0.5-{cx_})*({ay}-{cy_})-(Y+0.5-{cy_})*({ax}-{cx_}))"
            m = f"255*bitor(bitand(gte({e1},0),bitand(gte({e2},0),gte({e3},0))),bitand(lte({e1},0),bitand(lte({e2},0),lte({e3},0))))"
            D = int(_math.ceil(_math.hypot(w, h) / 2) * 2) + 2
            chains.append(f"color=c=black:s={w}x{h}:r={FPS}:d={T / FPS + 0.5:.4f},trim=end_frame={T},format=gray,geq=lum='{m}',{tb}[{key}m{k}]")
            chains.append(f"[{key}a{k}]crop={w}:{h}:{x0}:{y0},{tb}[{key}c{k}]")
            chains.append(f"[{key}c{k}][{key}m{k}]alphamerge,premultiply=inplace=1,rotate=a='({rot:.4f})*{Pl}*PI/180':ow={D}:oh={D}:c=black@0:bilinear=1,"
                          f"unpremultiply=inplace=1,{tb}[{key}r{k}]")
            xo = f"floor({x0 + w / 2 - D / 2:.4f}+({ex:.4f})*{P})"
            yo = f"floor({y0 + h / 2 - D / 2:.4f}+({ey:.4f})*{P}+{0.35 * H:.4f}*{P2})"
            chains.append(f"{cur}[{key}r{k}]overlay=x='{xo}':y='{yo}':eval=frame:format=rgb:eof_action=pass:enable='gte({K},{Nh})',{tb}[{key}s{k}]")
            cur = f"[{key}s{k}]"
        chains.append(f"{cur}format=rgba,{tb}[{key}out]")
    elif typ == "xswing":                                  # the frame swings over around its middle line (top edge away from you), the next one swings in
        cy, h2, w2 = H / 2, H / 2, W / 2
        P = TR3_PERSP * W
        bb = 4
        e = tr3_ease_expr(f"((on-0.5)/{T})")
        vis = {"A": [j for j in range(T) if tr3_ease((j + 0.5) / T) < 0.5], "B": [j for j in range(T) if tr3_ease((j + 0.5) / T) >= 0.5]}

        def vface(src, th, fade, lab):
            c_, s_ = f"cos({th})", f"sin({th})"
            st, sb = f"({P}/({P}+{h2}*{s_}))", f"({P}/({P}-{h2}*{s_}))"
            yt, yb = f"({cy}-{h2}*{c_}*{st})", f"({cy}+{h2}*{c_}*{sb})"
            yb = f"max({yb},({yt})+2)"
            ht = f"(({yb})-({yt}))"
            Y0, Y1 = f"{bb}+({yt})-{bb}*{ht}/{H}", f"{bb}+({yb})+{bb}*{ht}/{H}"
            chains.append(f"{src}format=rgba,pad=iw+{2 * bb}:ih+{2 * bb}:{bb}:{bb}:color=black@0,"
                          f"perspective=x0='{bb + w2}-{w2 + bb}*{st}':y0='{Y0}':x1='{bb + w2}+{w2 + bb}*{st}':y1='{Y0}':"
                          f"x2='{bb + w2}-{w2 + bb}*{sb}':y2='{Y1}':x3='{bb + w2}+{w2 + bb}*{sb}':y3='{Y1}':"
                          f"sense=destination:eval=frame:interpolation=linear,crop={W}:{H}:{bb}:{bb},{tb},split[{lab}c][{lab}k]")
            chains.append(f"[{lab}k]colorchannelmixer=rr=0:gg=0:bb=0[{lab}s]")
            chains.append(f"[{lab}c]{fade.lstrip(',')},{tb}[{lab}d]")
            chains.append(f"[{lab}s][{lab}d]overlay=format=rgb:eof_action=pass,format=rgba,{tb}[{lab}]")

        vface(A, f"(({e})*PI)", f",fade=t=out:alpha=1:start_frame=0:nb_frames={T}", key + "fa")
        pp = 1
        vface(B, f"((({e})-1)*PI)", f",tpad=start_mode=clone:start={pp},fade=t=in:alpha=1:start_frame=0:nb_frames={T},trim=start_frame={pp},setpts=PTS-STARTPTS", key + "fb")
        chains.append(f"color=c=black{'' if opaque else '@0'}:s={W}x{H}:r={FPS}:d={T / FPS + 0.5:.4f},trim=end_frame={T},format=rgba,{tb}[{key}bg]")
        chains.append(f"[{key}bg][{key}fa]overlay=format=rgb:eof_action=pass:enable='{tr3_when(vis['A'])}'[{key}o1]")
        chains.append(f"[{key}o1][{key}fb]overlay=format=rgb:eof_action=pass:enable='{tr3_when(vis['B'])}',format=rgba,{tb}[{key}out]")
    elif typ == "xtwirl":                                  # the picture twists into a whirlpool (the middle turns most), the next one untwists out of it
        cut(A, B, key + "base")
        chains.append(f"[{key}base]split={TRX_RINGS + 1}[{key}b0]" + "".join(f"[{key}t{k}]" for k in range(TRX_RINGS)))
        amp = f"(200*pow(if(lt({K},{Nh}),({K}+0.5)/{Nh},1-({K}-{Nh}+0.5)/{max(1, T - Nh)}),2))"
        cur = f"[{key}b0]"
        for k in range(TRX_RINGS):
            wk = (1 - (k + 0.5) / TRX_RINGS) ** 1.5
            chains.append(f"color=c=black:s={mw}x{mh}:r={FPS}:d={T / FPS + 0.5:.4f},trim=end_frame={T},format=gray,"
                          f"geq=lum='{trx_ring_expr(k)}',scale={W}:{H}:flags=bilinear,setsar=1,{tb}[{key}m{k}]")
            chains.append(f"[{key}t{k}]premultiply=inplace=1,rotate=a='{amp}*{wk:.5f}*PI/180':c=black@0:bilinear=1,unpremultiply=inplace=1,{tb}[{key}r{k}]")
            through(cur, f"[{key}r{k}]", key + f"m{k}", key + f"v{k}")
            cur = f"[{key}v{k}]"
        chains.append(f"{cur}format=rgba,{tb}[{key}out]")
    elif typ == "xthru":                                   # the camera flies forward into a window in the old shot that holds the next one
        b = max(2, round(W * 0.006))
        z = f"pow(4,{eK})"
        chains.append(f"{A}format=rgba,scale=w='trunc({W}*{z}/2)*2':h='trunc({H}*{z}/2)*2':eval=frame:flags=bicubic,{tb}[{key}a1]")
        solid("black@0", key + "cv")
        chains.append(f"[{key}cv][{key}a1]overlay=x='floor(({W}-overlay_w)/2)':y='floor(({H}-overlay_h)/2)':eval=frame:format=rgb:eof_action=pass,format=rgba,{tb}[{key}az]")
        sc = f"(0.25*{z})"
        chains.append(f"{B}format=rgba,pad=iw+{2 * b}:ih+{2 * b}:{b}:{b}:color=white,"
                      f"scale=w='max(2,trunc({W + 2 * b}*{sc}/2)*2)':h='max(2,trunc({H + 2 * b}*{sc}/2)*2)':eval=frame:flags=bicubic,{tb}[{key}card]")
        chains.append(f"[{key}az][{key}card]overlay=x='floor(({W}-overlay_w)/2)':y='floor(({H}-overlay_h)/2)':eval=frame:format=rgb:eof_action=pass,format=rgba,{tb}[{key}out]")
    elif typ == "xbox":                                    # the new shot arrives as a small white-edged card in the centre and grows to fill the frame
        b = max(2, round(W * 0.008))
        sc = f"(0.15+0.85*({eK}))"
        chains.append(f"{B}format=rgba,pad=iw+{2 * b}:ih+{2 * b}:{b}:{b}:color=white,"
                      f"scale=w='max(2,trunc({W + 2 * b}*{sc}/2)*2)':h='max(2,trunc({H + 2 * b}*{sc}/2)*2)':eval=frame:flags=bicubic,{tb}[{key}card]")
        chains.append(f"{A}format=rgba,{tb}[{key}aa]")
        chains.append(f"[{key}aa][{key}card]overlay=x='floor(({W}-overlay_w)/2)':y='floor(({H}-overlay_h)/2)':eval=frame:format=rgb:eof_action=pass,format=rgba,{tb}[{key}out]")
    return out


def tr3_graph(typ, A, B, T, W, H, chains, key, opaque, ez=0, pe=False, col=None):
    """One 3D / shape / motion-graphic transition. A and B are RGBA streams of exactly T frames (frame k at k/FPS s);
    the answer is the label of an RGBA stream of T frames. opaque: on black (Beat Sync) instead of see-through (Timeline)."""
    if typ in TRX:
        return trx_graph(typ, A, B, T, W, H, chains, key, opaque, col)
    tb = f"settb=1/{FPS},setpts=N"
    N = T // 2
    mw, mh = max(2, W // 8 * 2), max(2, H // 8 * 2)

    def gray(expr, lab, extra=""):
        chains.append(f"color=c=black:s={mw}x{mh}:r={FPS}:d={T / FPS + 0.5:.4f},trim=end_frame={T},format=gray,"
                      f"geq=lum='{expr}'{extra},scale={W}:{H}:flags=bilinear,setsar=1,{tb}[{lab}]")

    def hard_cut(lab):
        chains.append(f"{A}trim=end_frame={N},{tb}[{key}ha]")
        chains.append(f"{B}trim=start_frame={N},setpts=PTS-STARTPTS,{tb}[{key}hb]")
        chains.append(f"[{key}ha][{key}hb]concat=n=2:v=1:a=0,{tb}[{lab}]")

    q = tr3_q_expr(f"((N+0.5)/{T})", ez if typ in ("mgspark", "mgstar", "mgleak") else 0)
    q = f"({q})"
    star = (f"st(0,hypot(X-W/2,Y-H/2))*0+st(1,abs(mod(atan2(Y-H/2,X-W/2)+PI/2+PI/5+2*PI,2*PI/5)-PI/5))*0+"
            f"255*lte(ld(0),(%s)*hypot(W/2,H/2)*1.03*{TR3_STAR_K * _math.sin(_math.pi / 5):.6f}/"
            f"({TR3_STAR_K * _math.sin(_math.pi / 5):.6f}*cos(ld(1))+{1 - TR3_STAR_K * _math.cos(_math.pi / 5):.6f}*sin(ld(1))))")
    if typ in ("cube", "flip", "squeeze"):
        cx = w = W / 2
        P = TR3_PERSP * W
        b = 4
        e = tr3_ease_expr(f"((on-0.5)/{T})")               # (the perspective filter counts its frames from 1)
        vis = {"A": [], "B": []}
        for j in range(T):
            for f in tr3_faces(typ, j, T, W, H):
                vis[f[0]].append(j)

        def face(src, xl, xr, sl, sr, fade, lab):
            xr = f"max({xr},({xl})+2)"
            wd = f"(({xr})-({xl}))"
            x0, x1 = f"{b}+({xl})-{b}*{wd}/{W}", f"{b}+({xr})+{b}*{wd}/{W}"
            chains.append(f"{src}format=rgba,pad=iw+{2 * b}:ih+{2 * b}:{b}:{b}:color=black@0,"
                          f"perspective=x0='{x0}':y0='{b + H / 2}-{H / 2 + b}*({sl})':x1='{x1}':y1='{b + H / 2}-{H / 2 + b}*({sr})':"
                          f"x2='{x0}':y2='{b + H / 2}+{H / 2 + b}*({sl})':x3='{x1}':y3='{b + H / 2}+{H / 2 + b}*({sr})':"
                          f"sense=destination:eval=frame:interpolation=linear,crop={W}:{H}:{b}:{b},{tb}" + (f"[{lab}]" if not fade else f",split[{lab}c][{lab}k]"))
            if fade:                                       # turning away from the light: the piece gets darker (its own black shape under a fading copy)
                chains.append(f"[{lab}k]colorchannelmixer=rr=0:gg=0:bb=0[{lab}s]")
                chains.append(f"[{lab}c]{fade.lstrip(',')},{tb}[{lab}d]")
                chains.append(f"[{lab}s][{lab}d]overlay=format=rgb:eof_action=pass,format=rgba,{tb}[{lab}]")

        def dim_out(K):                                    # opacity 1 -> 1 - j/K
            return f",fade=t=out:alpha=1:start_frame=0:nb_frames={K}"

        def dim_in(K):                                     # opacity 1 - (T-1-j)/K
            p = K - (T - 1)
            return (f",tpad=start_mode=clone:start={p},fade=t=in:alpha=1:start_frame=0:nb_frames={K},"
                    f"trim=start_frame={p},setpts=PTS-STARTPTS")

        if typ == "cube":
            th = f"(({e})*PI/2)"
            c, s = f"cos({th})", f"sin({th})"
            edge = f"({cx}+{w}*({c}-{s}))"
            face(A, f"({cx}-{w}*({c}+{s})*{P}/({P}+{2 * w}*{s}))", edge, f"({P}/({P}+{2 * w}*{s}))", "1", dim_out(2 * T), key + "fa")
            face(B, edge, f"({cx}+{w}*({c}+{s})*{P}/({P}+{2 * w}*{c}))", "1", f"({P}/({P}+{2 * w}*{c}))", dim_in(2 * T), key + "fb")
        elif typ == "flip":
            for src, th, fade, lab in ((A, f"(({e})*PI)", dim_out(T), key + "fa"), (B, f"((({e})-1)*PI)", dim_in(T), key + "fb")):
                c, s = f"cos({th})", f"sin({th})"
                face(src, f"({cx}-{w}*{c}*{P}/({P}+{w}*{s}))", f"({cx}+{w}*{c}*{P}/({P}-{w}*{s}))", f"({P}/({P}+{w}*{s}))", f"({P}/({P}-{w}*{s}))", fade, lab)
        else:
            chains.append(f"{B}format=rgba,{tb}[{key}fb]")
            face(A, f"({cx}-{w}*(1-({e})))", f"({cx}+{w}*(1-({e})))", "1", "1", "", key + "fa")
        chains.append(f"color=c=black{'' if opaque else '@0'}:s={W}x{H}:r={FPS}:d={T / FPS + 0.5:.4f},trim=end_frame={T},format=rgba,{tb}[{key}bg]")
        order = ("fb", "fa") if typ == "squeeze" else ("fa", "fb")
        chains.append(f"[{key}bg][{key}{order[0]}]overlay=format=rgb:eof_action=pass:enable='{tr3_when(vis['B' if order[0] == 'fb' else 'A'])}'[{key}o1]")
        chains.append(f"[{key}o1][{key}{order[1]}]overlay=format=rgb:eof_action=pass:enable='{tr3_when(vis['B' if order[1] == 'fb' else 'A'])}',format=rgba,{tb}[{key}out]")
    elif typ in ("radial", "star", "diamond", "circle"):
        p = punch_ease_expr(q) if pe else tr3_ease_expr(q)
        if typ == "radial":
            gray(f"255*lte(mod(atan2(X-W/2,H/2-Y)+2*PI,2*PI),2*PI*1.02*({p}))", key + "m")
        elif typ == "circle":
            gray(f"255*lte(hypot(X-W/2,Y-H/2),({p})*hypot(W/2,H/2)*1.03)", key + "m")
        elif typ == "diamond":
            gray(f"255*lte(abs(X-W/2)/(W/2)+abs(Y-H/2)/(H/2),2*1.03*({p}))", key + "m")
        else:
            gray(star % f"({p})/{TR3_STAR_K}", key + "m")
        chains.append(f"{B}format=rgba,split[{key}b1][{key}b2]")
        chains.append(f"[{key}b2]alphaextract,format=gray[{key}ba]")
        chains.append(f"[{key}ba][{key}m]blend=all_mode=multiply[{key}bm]")
        chains.append(f"[{key}b1][{key}bm]alphamerge[{key}bx]")
        chains.append(f"{A}[{key}bx]overlay=format=rgb:eof_action=pass,format=rgba,{tb}[{key}out]")
    elif typ == "mslam":                                   # Panel Slam: the next shot drops in from the top, faster and faster, lands at 70 % and settles
        Q = f"((n+0.5)/{T})"
        y = (f"if(lt({Q},0.7),-main_h*(1-pow({Q}/0.7,3)),-main_h*0.035*sin(PI*({Q}-0.7)/0.3)*(1-({Q}-0.7)/0.3))")
        chains.append(f"{B}format=rgba,{tb}[{key}sb]")
        chains.append(f"{A}[{key}sb]overlay=x=0:y='{y}':eval=frame:format=rgb:eof_action=pass,format=rgba,{tb}[{key}out]")
    elif typ == "mimpact":                                 # Impact Frame: 2 frames of the old shot as a black / white negative, 2 of the new one in hard black / white
        hard_cut(key + "base")
        ea, eb = tr3_when(range(max(0, N - 2), N)), tr3_when(range(N, min(T, N + 2)))
        bw = ":".join(f"{c}r=0.2126:{c}g=0.7152:{c}b=0.0722" for c in "rgb")
        hc = ":".join(f"{c}='clip((val-127.5)*2.6+127.5,0,255)'" for c in "rgb")
        chains.append(f"[{key}base]format=rgba,colorchannelmixer={bw}:enable='{ea}+{eb}',lutrgb={hc}:enable='{ea}+{eb}',"
                      f"negate=enable='{ea}',format=rgba,{tb}[{key}out]")
    elif typ == "mgstar":
        hard_cut(key + "base")
        gray(star % f"pow(min(1,1.1*(1-abs(2*{q}-1))),1.6)/{TR3_STAR_K}", key + "m")
        chains.append(f"color=c=white:s={W}x{H}:r={FPS}:d={T / FPS + 0.5:.4f},trim=end_frame={T},format=rgba,{tb}[{key}w]")
        chains.append(f"[{key}w][{key}m]alphamerge[{key}st]")
        chains.append(f"[{key}base][{key}st]overlay=format=rgb:eof_action=pass,format=rgba,{tb}[{key}out]")
    else:
        if typ == "mgspark":
            hard_cut(key + "base")
            rings = "+".join(f"exp(-(pow(ld(0)-{v}*ld(2),2)+pow((mod(ld(1)+{ph}+PI/{K}+2*PI,2*PI/{K})-PI/{K})*ld(0),2))/(2*pow({sg}*H,2)))"
                             for K, v, ph, sg in TR3_SPARK)
            expr = (f"st(0,hypot(X-W/2,Y-H/2))*0+st(1,atan2(Y-H/2,X-W/2))*0+st(2,hypot(W/2,H/2)*(1-pow(1-{q},2)))*0+"
                    f"255*min(1,pow(sin(PI*{q}),0.8)*({rings})+0.85*pow(1-abs(2*{q}-1),2)*exp(-pow(ld(0),2)/(2*pow(0.22*H,2))))")
            tint = ",format=rgb24,lutrgb=g='255*pow(val/255,1.2)':b='255*pow(val/255,1.9)'"
        elif typ == "mlines":                              # Speed Lines: a hard cut under a burst of white action lines that changes every frame
            hard_cut(key + "base")
            P = f"pow(1-abs(2*{q}-1),0.7)"
            h = lambda a, b, c: f"(sin(ld(2)*{a}+{c})*{b}-floor(sin(ld(2)*{a}+{c})*{b}))"
            expr = (f"st(0,hypot(X-W/2,Y-H/2))*0+st(1,(atan2(Y-H/2,X-W/2)+PI)/(2*PI)*{MLINES_N})*0+st(2,floor(ld(1))+7*N)*0+st(3,ld(1)-floor(ld(1)))*0+"
                    f"st(4,hypot(W/2,H/2))*0+st(5,ld(4)*(0.18+0.5*{h(39.425, 24634.6345, 3)})*(1-0.6*{P}))*0+"
                    f"255*{P}*gt({h(12.9898, 43758.5453, 1)},0.45)*lt(abs(ld(3)-0.5),0.5*(0.25+0.5*{h(78.233, 12345.678, 2)}))*clip((ld(0)-ld(5))/(0.08*ld(4)),0,1)")
            tint = ",format=rgb24"
        else:                                              # mgleak: a warm glow sweeps across while the two shots dissolve
            chains.append(f"{B}format=rgba,fade=t=in:alpha=1:start_frame=0:nb_frames={T},{tb}[{key}xb]")     # B fades in OVER A (right for see-through layers too)
            chains.append(f"{A}[{key}xb]overlay=format=rgb:eof_action=pass,format=rgba,{tb}[{key}base]")
            expr = (f"255*0.82*sin(PI*{q})*exp(-(pow(X-W*(-0.25+1.5*{q}),2)/(2*pow(0.26*W,2))+pow(Y-0.42*H,2)/(2*pow(0.75*H,2))))")
            tint = ",format=rgb24,lutrgb=g='255*pow(val/255,1.5)':b='255*pow(val/255,3)'"
        gray(expr, key + "g", tint)
        chains.append(f"[{key}g]format=gbrap[{key}gl]")
        chains.append(f"[{key}base]format=gbrap[{key}bb]")
        chains.append(f"[{key}bb][{key}gl]blend=c0_mode=screen:c1_mode=screen:c2_mode=screen:c3_mode=normal,format=rgba,{tb}[{key}out]")
    return f"[{key}out]"


def punch_len(T):
    """Zoom Punch length: 4-8 frames, following the Fast / Normal / Slow transition speed."""
    return max(4, min(8, round(4 + (T - 4) * 0.4)))
ZSYNC_ZOOM = 1.0                          # Zoom Punch Sync: deep zoom into the cut (200%), incoming zooms out from 200%
IMAGE_EXT = (".jpg", ".jpeg", ".png", ".webp", ".bmp")
# output shapes: 16:9, 9:16, 1:1, 4:5, 21:9 (the keys are what the page sends as plan.orient)
ORIENTS = {"landscape": (1920, 1080), "portrait": (1080, 1920), "square": (1080, 1080), "tall": (1080, 1350), "wide": (2560, 1080)}
RENDER_LOCK = threading.Lock()
TLEN_DEFAULT = 4                          # transition length in frames ("Fast" = 0.13 s)
SLOW_T = ("slowmo", "slowin", "slowout")   # Slow-mo zoom (in + out), Slow-mo zoom in (only the outgoing clip pushes in), Slow-mo zoom out (only the incoming one lands)
SLOWMO_RATE = 0.4      # both clips play at 0.4x of their own speed inside a Slow-mo window
SLOWMO_ZOOM = 0.30     # Slow-mo: outgoing zooms 1.0 -> 1.3, incoming 1.3 -> 1.0
# whip blur on slides = how far the picture moves in that frame (quantised to a few levels)
SLIDE_SIG_K, SLIDE_SIG_MAX = 0.22, 110.0
SLIDE_LEVELS = (4, 8, 14, 22, 34, 50, 70, 90, 110)
MOTION_SIG_K, MOTION_SIG_MAX = 60.0, 30.0        # spin / zoom blur
MOTION_LEVELS = (3, 6, 10, 15, 21, 28)
THUMP_BLUR_K = 0.06                              # thump zoom blur: 6% of the radius at 100% / 100%
THUMP_BLUR_W = (1.0, 0.45, 0.2)                  # beat frame, +1, +2
THUMP_LEVELS = (0.012, 0.02, 0.03, 0.042, 0.056, 0.072, 0.09, 0.11, 0.14, 0.18)
INTRO_SIG = 50.0                                 # Blur Intro: sigma at frame 0 (amount 100%)
INTRO_LEVELS = (1.5, 2.5, 4, 6, 9, 13, 18, 24, 31, 40, 50, 62, 76, 100)
TITLE_IN, TITLE_OUT = 0.6, 0.8                   # title fade in / out (s)
TITLE_FONTS = {   # key -> font files to look for (Windows names first)
    "impact": ("impact.ttf",), "arialblack": ("ariblk.ttf", "Arial Black.ttf"),
    "arialbold": ("arialbd.ttf", "Arial Bold.ttf"), "georgia": ("georgiab.ttf", "Georgia Bold.ttf"),
    "verdana": ("verdanab.ttf", "Verdana Bold.ttf"), "segoeblack": ("seguibl.ttf",),
    "segoesemi": ("seguisb.ttf", "segoeuib.ttf", "arialbd.ttf", "Arial Bold.ttf"),
}
WM_POS = ("tl", "tc", "tr", "ml", "mc", "mr", "bl", "bc", "br")
WM_FONT = ("seguisb.ttf", "segoeuib.ttf", "arialbd.ttf", "Arial Bold.ttf")
FALLBACK_FONTS = ("DejaVuSans-Bold.ttf", "LiberationSans-Bold.ttf", "arial.ttf", "Arial.ttf", "DejaVuSans.ttf")
def flash_frames(T):
    """Flash modifier: white frames centred on the cut, 100% in the middle, ~70% at the edges."""
    h = max(1, T // 4)
    return [(d, round(1.0 - 0.3 * abs(d) / h, 2)) for d in range(-h, h + 1)]


def glitch_half(T):
    return max(2, T // 2)


_font_index = None
_filters = {}


def has_filter(name):
    """Does this FFmpeg build have the filter? (some minimal builds have no text support)"""
    if name not in _filters:
        try:
            r = run(["ffmpeg", "-hide_banner", "-h", f"filter={name}"], timeout=15)
            _filters[name] = r.returncode == 0 and "Unknown filter" not in (r.stdout or "") + (r.stderr or "")
        except Exception:
            _filters[name] = False
    return _filters[name]


def find_font(names):
    """Path of the first font file found (Windows, macOS or Linux font folders), or None."""
    global _font_index
    if _font_index is None:
        _font_index = {}
        dirs = [os.path.join(os.environ.get("WINDIR", r"C:\Windows"), "Fonts"),
                os.path.join(os.environ.get("LOCALAPPDATA", ""), "Microsoft", "Windows", "Fonts"),
                "/Library/Fonts", "/System/Library/Fonts", "/System/Library/Fonts/Supplemental",
                os.path.expanduser("~/Library/Fonts"), "/usr/share/fonts", "/usr/local/share/fonts",
                os.path.expanduser("~/.fonts")]
        for d in dirs:
            if not d or not os.path.isdir(d):
                continue
            for root, _, files in os.walk(d):
                for f in files:
                    _font_index.setdefault(f.lower(), os.path.join(root, f))
    for nm in list(names) + list(FALLBACK_FONTS):
        hit = _font_index.get(nm.lower())
        if hit:
            return hit
    return None


class RenderError(Exception):
    pass


class Cancelled(Exception):
    pass


def parse_tf(tfp):
    """Transform of a cut or of one pane: zoom 20-300 % (or width / height with the lock off), pan, Ken Burns."""
    tfp = tfp or {}
    zz = lambda k: min(3.0, max(0.2, float(tfp.get(k, 100) or 100) / 100.0))
    return {"zoom": zz("zoom"), "lock": tfp.get("lock", True) is not False, "zx": zz("zx"), "zy": zz("zy"),
            "x": min(1.0, max(-1.0, float(tfp.get("x", 0) or 0) / 100.0)),
            "y": min(1.0, max(-1.0, float(tfp.get("y", 0) or 0) / 100.0)),
            "kb": bool(tfp.get("kb")), "dir": "out" if tfp.get("dir") == "out" else "in",
            "amt": min(0.8, max(0.05, float(tfp.get("amt", 20) or 20) / 100.0))}


def validate_plan(plan):
    """Check the plan sent by the page and normalise it. Raises ValueError."""
    from .visualizer import EASE_FEEL, parse_vis
    from .look import parse_export, parse_look, parse_look_segs, parse_vo
    from .background import bgr_matte_clip, parse_bgr
    from .color import parse_grade
    from .effects import tl_parse_fx
    song = SONGS.get(plan.get("song"))
    if not song:
        raise ValueError("Song not found - load it again.")
    secs = plan.get("sections") or []
    if not secs:
        raise ValueError("No sections to render.")
    start = float(plan["start"])
    total = int(plan["totalFrames"])
    out_secs = []
    for i, s in enumerate(secs):
        clip = CLIPS.get(s.get("clip"))
        if not clip or clip.get("status") != "ready":
            raise ValueError(f"Section {i + 1} has no video.")
        f0, f1 = int(s["f0"]), int(s["f1"])
        if f1 - f0 < 2:
            raise ValueError(f"Section {i + 1} is too short.")
        if i == 0 and f0 != 0:
            raise ValueError("First section must start at frame 0.")
        if i > 0 and f0 != out_secs[-1]["f1"]:
            raise ValueError("Sections are not continuous.")
        fill = s.get("fill", "crop")
        if fill not in FILL_FILTERS:
            fill = "crop"
        beats = [(int(b["k"]), bool(b.get("h")),
                  b.get("kind") if b.get("kind") in ("zoom", "flicker", "fade", "shake", "spark", "slam") else "zoom",
                  min(1.0, max(0.0, float(b.get("str", 100) if b.get("str") is not None else 100) / 100.0)))
                 for b in (s.get("beats") or [])]
        speed = min(MAX_SPEED, max(MIN_SPEED, float(s.get("speed", 1) or 1)))
        sec = {"clip": clip, "f0": f0, "f1": f1, "fill": fill,
               "clipStart": max(0.0, float(s.get("clipStart", 0))),
               "speed": speed, "beats": beats, "layout": "single",
               "vol": min(2.0, max(0.0, float(s.get("vol", 100) if s.get("vol") is not None else 100) / 100.0)), "mute": bool(s.get("mute"))}
        sec["tf"] = parse_tf(s.get("tf"))
        sec["off"] = parse_off(s.get("off"))
        sec["mo"] = parse_mo(s.get("mo"), 100000)       # the cut's own Animation (in / out)
        sec["grade"] = parse_grade(s.get("grade"))       # Colour: wheels, RGB Curves, HSL Secondary
        sec["card"] = parse_card(s.get("card"))          # Cards & Frames
        sec["co"] = parse_co(s.get("co"))                # Cut-out / Silhouette Animator (needs the background removal below)
        ovs = []
        for o in (s.get("ovs") or [])[:40]:             # floating layers on this cut (its own, and layers carried on from earlier cuts)
            oc = CLIPS.get((o or {}).get("clip"))
            if not oc or oc.get("status") != "ready":
                continue
            ovs.append({"clip": oc, "x": _fnum(o.get("x"), config.OUTPUT_W / 2, -10000, 10000), "y": _fnum(o.get("y"), config.OUTPUT_H / 2, -10000, 10000),
                        "scale": _fnum(o.get("scale"), 30, 1, 400) / 100.0, "opacity": _fnum(o.get("opacity"), 100, 0, 100) / 100.0,
                        "t0": int(_fnum(o.get("t0"), 0, 0, 10 ** 7)),          # frames of it already played (a layer carried on over several cuts)
                        "shadow": _fnum(o.get("shadow"), 0, 0, 100) / 100.0, "fade": int(_fnum(o.get("fade"), 0, 0, 60)),
                        "mo": parse_mo(o.get("mo"), 100000), "fx": tl_parse_fx(o.get("fx")) or None,
                        "tilt": _fnum(o.get("tilt"), 0, -180, 180), "ss": _fnum(o.get("ss"), 0, 0, 10 ** 6), "sp": _fnum(o.get("sp"), 1, 0.1, 8),
                        "at": int(_fnum(o.get("at"), 0, 0, 10 ** 7)), "k0": 0, "card": parse_card(o.get("card"))})
            if isinstance(o.get("win"), list) and len(o["win"]) == 2:       # on screen only from .. to (frames of this cut)
                ovs[-1]["win"] = (int(_fnum(o["win"][0], 0, 0, 10 ** 7)), int(_fnum(o["win"][1], 10 ** 7, 0, 10 ** 7)))
            ob = parse_bgr(o.get("bgr"))                 # background removal on the overlay itself
            if ob:
                ob["matte"] = bgr_matte_clip(o.get("clip"), ob, f"an overlay of cut {i + 1}")
                ovs[-1]["bgr"] = ob
        if ovs:
            sec["ovs"] = ovs
        cvp = s.get("curve") or {}
        if cvp.get("on"):
            raw = list(cvp.get("v") or [])[:CURVE_NMAX]
            vv = [min(10.0, max(0.1, float(x))) for x in (raw if len(raw) >= 2 else raw + [1, 1, 1, 1])[:CURVE_NMAX]]
            sec["curve"] = {"v": vv, "u": curve_nodes(cvp.get("u"), len(vv)), "ease": bool(cvp.get("ease", True))}
        fx = parse_fx(s.get("fx"))
        if fx:
            sec["fx"] = fx
        lfx = {k: v for k, v in tl_parse_fx(s.get("lfx")).items() if k in BS_LFX}        # the Timeline's looks, on a Beat Sync cut
        if lfx:
            sec["lfx"] = lfx
        bgr = parse_bgr(s.get("bgr"))
        if bgr and s.get("layout") in (None, "single"):
            bgr["matte"] = bgr_matte_clip(s.get("clip"), bgr, f"cut {i + 1}")
            sec["bgr"] = bgr
        lay = s.get("layout")
        _ow, _oh = ORIENTS.get(plan.get("orient"), ORIENTS["landscape"])
        if lay in MULTI:                               # (every layout works in every shape: side by side, or stacked)
            panes = []
            npn = 3 if lay == "tri" else 2
            for pn in (list(s.get("panes") or []) + [None, None, None])[:npn]:
                pc = CLIPS.get((pn or {}).get("clip"))
                if pn and (not pc or pc.get("status") != "ready"):
                    raise ValueError(f"Section {i + 1}: a triptych video is not ready yet.")
                pf = (pn or {}).get("fill", "crop")
                pst = (pn or {}).get("clipStart")
                panes.append({"clip": pc, "fill": pf if pf in FILL_FILTERS else "crop",
                              "mirror": bool((pn or {}).get("mirror")),
                              "clipStart": max(0.0, float(pst)) if pst is not None else sec["clipStart"],
                              "vol": min(2.0, max(0.0, float(pn.get("vol", 100) if pn.get("vol") is not None else 100) / 100.0)), "mute": bool(pn.get("mute")),
                              "tf": parse_tf(pn.get("tf")) if pn.get("tf") else None, "off": parse_off(pn.get("off"))} if pc else None)
                if pc and pn.get("speed") is not None:            # this pane has its own speed (and maybe its own speed graph)
                    pv = pn.get("curve") or {}
                    panes[-1].update(own=True, speed=min(MAX_SPEED, max(MIN_SPEED, float(pn.get("speed") or 1))))
                    if pv.get("on"):
                        raw = list(pv.get("v") or [])[:12]
                        vv = [min(10.0, max(0.1, float(x))) for x in (raw if len(raw) >= 2 else raw + [1, 1, 1, 1])[:12]]
                        panes[-1]["curve"] = {"v": vv, "u": curve_nodes(pv.get("u"), len(vv)), "ease": bool(pv.get("ease", True))}
            if lay == "split":
                sec.update(layout="split", panes=panes, splitH=min(80.0, max(20.0, float(s.get("splitH", 50) or 50))))
                out_secs.append(sec)
                continue
            if lay == "duo":
                df = s.get("duoFit")
                sec.update(layout="duo", panes=panes, duoFit=df if df in DUO_FITS else "gaps",
                           duoW=min(80.0, max(20.0, float(s.get("duoW", 50) or 50))))
                out_secs.append(sec)
                continue
            tf = s.get("triFit")
            sec.update(layout="tri", panes=panes, triFit=tf if tf in TRI_FITS else "gaps")
            tw = s.get("triW")
            if tf == "custom" and isinstance(tw, list) and len(tw) == 3:
                w3 = [min(80.0, max(10.0, float(x))) for x in tw]
                tot = sum(w3)
                sec["triW"] = [x * 100 / tot for x in w3]
            elif tf == "custom":
                sec["triFit"] = "all"
        out_secs.append(sec)
    if out_secs[-1]["f1"] != total:
        raise ValueError("Sections don't cover the selection.")

    raw = plan.get("transitions") or []
    trans = []
    for i in range(len(out_secs) - 1):
        t = (raw[i] if i < len(raw) else None) or {}
        typ = t.get("type", "none")
        flash = bool(t.get("flash"))
        if typ == "flash":                 # older plans: Flash used to be its own type
            typ, flash = "none", True
        if typ not in XFADE and typ not in POST_ONLY:
            typ = "none"
        tf = int(t.get("tf", 0)) if typ in XFADE else 0
        la = out_secs[i]["f1"] - out_secs[i]["f0"]
        lb = out_secs[i + 1]["f1"] - out_secs[i + 1]["f0"]
        tf = min(tf, la, lb)
        tf -= tf % 2            # even, so each side extends by exactly tf/2 frames
        if tf < 2 and typ in XFADE:
            typ, tf = "none", 0
        trans.append({"type": typ, "tf": tf, "flash": flash, "opt": parse_topt(t.get("opt")) if typ == "bflash" else None,
                      "ez": _fnum(t.get("ez"), 0, 0, 100) / 100, "col": trx_col(t.get("col")) if typ == "xred" else parse_win(t.get("col")) if typ == "xwin" else None})

    p = plan.get("pulse") or {}
    pulse = {"on": bool(p.get("on")),
             "intensity": min(3.0, max(0.0, float(p.get("intensity", 100)) / 100.0)),
             "heavy": bool(p.get("heavy")),
             "blur": bool(plan.get("blur", True)),      # whip blur on slides
             "tlen": max(2, min(30, int(plan.get("tlen", TLEN_DEFAULT)) // 2 * 2)),   # transition length (frames)
             "mblur": bool(p.get("mblur")),
             "orient": plan.get("orient") if plan.get("orient") in ORIENTS else "landscape",
             "smooth": bool(plan.get("smoothSlow", True)), "flow": plan.get("slowMode", "flow") == "flow",           # blend frames for slow motion                                         # zoom blur on thumps
             "mblurAmt": min(2.0, max(0.1, float(p.get("mblurAmt", 100)) / 100.0))}
    pulse["polish"] = validate_polish(plan.get("polish") or {}, total)
    pulse["look"] = parse_look((plan.get("polish") or {}).get("look"))
    pulse["look_segs"] = parse_look_segs((plan.get("polish") or {}).get("look"), total) if ((plan.get("polish") or {}).get("look") or {}).get("on") else []
    pulse["feel"] = plan.get("feel") if plan.get("feel") in EASE_FEEL else "smooth"
    pulse["govs"] = parse_govs(plan.get("overlays"), total)
    pulse["cutflash"] = plan.get("cutflash") if plan.get("cutflash") in ("white", "black") else None
    pulse["vo"] = parse_vo(plan.get("vo"), total)
    pulse["vis"] = parse_vis(plan.get("vis"), (SONGS.get(plan.get("song")) or {}).get("path"), plan.get("start"), total)
    au = plan.get("audio") or {}
    pulse["audio"] = {"song": min(2.0, max(0.0, float(au.get("song", 100)) / 100.0)),
                      "clips": min(2.0, max(0.0, float(au.get("clips", 100)) / 100.0)),
                      "fadeIn": min(30.0, max(0.02, float(au.get("fadeIn", 0.02) or 0.02), _fnum(au.get("fin"), 0, 0, 10))),   # Intro Sequence ease-in / song fade in
                      "fadeOut": _fnum(au.get("fout"), 0.25, 0.02, 15),           # song fade out at the end (s)
                      "xf": _fnum(au.get("xf"), 30, 0, 250) / 1000.0}             # clip sound: fade at each hard cut (s)
    pulse["export"] = parse_export(plan.get("export"))
    return song, start, total, out_secs, trans, pulse


def validate_polish(po, total):
    f = lambda v, d, lo, hi: min(hi, max(lo, float(v if v is not None else d)))
    color = lambda v, d: v if isinstance(v, str) and re.fullmatch(r"#[0-9a-fA-F]{6}", v) else d
    it, tt, wm = po.get("intro") or {}, po.get("title") or {}, po.get("wm") or {}
    title_text = str(tt.get("text") or "").replace("\r", " ").replace("\n", " ").strip()[:120]
    wm_text = str(wm.get("text") or "").replace("\r", " ").replace("\n", " ").strip()[:60]
    sq = po.get("seq") or {}
    nseq = max(0, min(total, int(sq.get("frames", 0))))
    fade = f(sq.get("fade"), 2.0, 0.2, 30.0)

    def style(d, outline_on, out_w, shadow_on, sx, sy, sblur, sop):
        ol, sh = d.get("outline") or {}, d.get("shadow") or {}
        return {"outline": {"on": bool(ol.get("on", outline_on)), "w": f(ol.get("w"), out_w, 0, 30),
                            "color": color(ol.get("color"), "#000000")},
                "shadow": {"on": bool(sh.get("on", shadow_on)), "x": f(sh.get("x"), sx, -60, 60), "y": f(sh.get("y"), sy, -60, 60),
                           "blur": f(sh.get("blur"), sblur, 0, 60), "color": color(sh.get("color"), "#000000"),
                           "op": f(sh.get("op"), sop, 0, 100) / 100.0}}
    title = {"on": bool(tt.get("on")) and bool(title_text), "text": title_text,
             "size": int(f(tt.get("size"), 120, 24, 300)), "color": color(tt.get("color"), "#ffd34d"),
             "font": tt.get("font") if tt.get("font") in TITLE_FONTS else "impact",
             "pos": tt.get("pos") if tt.get("pos") in ("center", "top", "lower") else "center",
             "start": f(tt.get("start"), 0.3, 0.0, total / FPS - 0.2),
             "dur": f(tt.get("dur"), 3.5, 0.8, 30.0), "glow": f(tt.get("glow"), 100, 0, 200) / 100.0}
    title.update(style(tt, False, 4, False, 6, 6, 10, 70))
    title["glowColor"] = color(tt.get("glowColor"), title["color"])
    wmg = wm.get("glow") or {}
    wmark = {"on": bool(wm.get("on")) and bool(wm_text), "text": wm_text,
             "size": int(f(wm.get("size"), 30, 12, 200)), "opacity": f(wm.get("opacity"), 55, 10, 100) / 100.0,
             "pos": wm.get("pos") if wm.get("pos") in WM_POS else "bc",
             "dx": f(wm.get("dx"), 0, -1000, 1000), "dy": f(wm.get("dy"), 0, -1000, 1000),
             "font": wm.get("font") if wm.get("font") in TITLE_FONTS else "segoesemi",
             "color": color(wm.get("color"), "#ffffff"),
             "glow": {"amt": f(wmg.get("amt"), 0, 0, 200) / 100.0, "color": color(wmg.get("color"), "#ffffff")}}
    wmark.update(style(wm, False, 2, True, 2, 2, 0, 55))
    ov = po.get("ov") or {}
    oc = CLIPS.get(ov.get("clip"))
    ovl = {"on": bool(ov.get("on")) and bool(oc and oc.get("image") and oc.get("status") == "ready"),
           "image": oc.get("image") if oc else None, "iw": (oc or {}).get("width") or 0, "ih": (oc or {}).get("height") or 0,
           "size": f(ov.get("size"), 30, 2, 100) / 100.0, "opacity": f(ov.get("opacity"), 100, 0, 100) / 100.0,
           "pos": ov.get("pos") if ov.get("pos") in WM_POS else "tr",
           "dx": f(ov.get("dx"), 0, -2000, 2000), "dy": f(ov.get("dy"), 0, -2000, 2000),
           "start": f(ov.get("start"), 0, 0, total / FPS), "dur": f(ov.get("dur"), 0, 0, total / FPS)}
    return {
        "total": total, "ov": ovl,
        "seq": {"on": bool(sq.get("on")) and nseq >= FPS // 2, "frames": nseq,
                "blur": f(sq.get("blur"), 100, 0, 200) / 100.0, "fade": fade,
                # Unblur start (s into the intro) + how long it takes to clear (can run on into the main edit)
                "ustart": f(sq.get("ustart"), max(0.0, nseq / FPS - fade), 0.0, nseq / FPS),
                "udur": f(sq.get("udur"), fade, 0.1, 30.0)},
        "intro": {"on": bool(it.get("on")), "dur": f(it.get("dur"), 2.5, 0.5, 6.0),
                  "amt": f(it.get("amt"), 100, 20, 200) / 100.0},
        "title": title,
        "wm": wmark,
    }


# ----- clip time: speed, plus Slow-mo windows at either end ---------------------
def time_map(sp, L, tin, tout, slow_in, slow_out):
    """Piecewise clip speed in clip seconds: (t1, t2, a1, b, a3).
    [0, t1) plays at a1, [t1, t2) at b (the cut's speed), [t2, ...) at a3."""
    t1 = tin / FPS if slow_in else 0.0
    t2 = (L - tout) / FPS if slow_out else L / FPS + 3600.0
    a1 = sp * SLOWMO_RATE if slow_in else sp
    a3 = sp * SLOWMO_RATE if slow_out else sp
    return t1, t2, a1, sp, a3


def clip_offset(tm, tau):
    """Seconds of source footage used after `tau` seconds of on-screen clip time."""
    t1, t2, a1, b, a3 = tm
    if tau < t1:
        return a1 * tau
    if tau < t2:
        return a1 * t1 + b * (tau - t1)
    return a1 * t1 + b * (t2 - t1) + a3 * (tau - t2)


CURVE_NMAX = 160      # keyframes a speed graph may have (Velocity writes one per frame or two)


def curve_nodes(u, n):
    """Keyframe positions (0..1) of a Speed Graph with n keyframes: the plan's own if they are sane, else evenly spaced."""
    try:
        uu = [float(x) for x in (u or [])]
    except (TypeError, ValueError):
        uu = []
    if len(uu) == n and n >= 2 and all(uu[i + 1] - uu[i] > 1e-4 for i in range(n - 1)):
        lo, hi = uu[0], uu[-1]
        return [0.0] + [min(1.0, max(0.0, (x - lo) / (hi - lo))) for x in uu[1:-1]] + [1.0]
    return [i / (n - 1) for i in range(n)]


def curve_speed(cv, u):
    """Speed Graph: keyframes (position u 0..1 of the cut, speed v); interpolated in log space (eased or straight)."""
    import math
    v = cv["v"]
    U = cv.get("u") or [i / (len(v) - 1) for i in range(len(v))]
    u = min(1.0, max(0.0, u))
    seg = 0
    while seg < len(v) - 2 and u >= U[seg + 1]:
        seg += 1
    x = min(1.0, max(0.0, (u - U[seg]) / max(1e-9, U[seg + 1] - U[seg])))
    w = x * x * (3 - 2 * x) if cv.get("ease", True) else x
    a, b = math.log2(v[seg]), math.log2(v[seg + 1])
    return 2 ** (a + (b - a) * w)


def curve_table(cv, n):
    """Per-output-frame speeds r[k] and cumulative source seconds O[k] (k = 0..n) for this
    (possibly chunk-sliced) cut. Frame k of the slice is frame k0+k of the whole cut."""
    L, k0 = cv["L"], cv.get("k0", 0)
    r = [curve_speed(cv, (k0 + k + 0.5) / L) for k in range(n)]
    O = [0.0]
    for x in r:
        O.append(O[-1] + x / FPS)
    return r, O


def pane_timing(s, pp):
    """The cut as one of its panes times it: the pane's own speed / speed graph if it has one, else the cut's."""
    if pp and pp.get("own"):
        return dict(s, speed=pp["speed"], curve=pp.get("curve"), blend=pp.get("blend", False))
    return s


def prep_pane_timing(s, L):
    """Before a render: which own-speed panes glide (frame blending) + the length their speed graph runs over."""
    for pp in (s.get("panes") or []) if s.get("layout") in MULTI else []:
        if pp and pp.get("own"):
            pcv = pp.get("curve")
            pp["blend"] = pp["speed"] < 0.99 or bool(pcv and min(pcv["v"]) < 0.99)
            if pcv:
                pcv.update(L=L, k0=0)


def offset_fn(s, L, tin, tout, slow_in, slow_out):
    """tau (s on screen) -> seconds of source used. Speed Graph cuts follow their curve, others time_map."""
    cv = s.get("curve")
    if cv:
        cvl = dict(cv, L=cv.get("L", L))
        r, O = curve_table(cvl, L)

        def f(tau):
            k = tau * FPS
            if k <= 0:
                return tau * r[0]
            i = min(L - 1, int(k))
            return O[i] + (k - i) * r[i] / FPS
        return f
    tm = time_map(s.get("speed", 1.0), L, tin, tout, slow_in, slow_out)
    return lambda tau: clip_offset(tm, tau)


FLOW_DIR = os.path.join(BASE_DIR, "_cache", "flow")


_FLOW_LOCKS = {}


def flow_retime(path, times, fps_src, mode="flow", small=0):
    """The slowed clip as a video (made by _flow_make). The preview and an export often ask for the same one at the same moment:
    the second waits for the first and gets the same file."""
    if not times:
        return None
    lock = _FLOW_LOCKS.setdefault((path, round(times[0], 1), len(times), mode, small), threading.Lock())
    with lock:
        return _flow_make(path, times, fps_src, mode, small)


def _flow_make(path, times, fps_src, mode="flow", small=0):
    """mode: flow (below), blend (the two frames mixed) or step (the real frame, never a new one). small > 0: the picture is made
    smaller first (the quick preview copies). Optical-flow slow motion (Twixtor-style): a new video, 30 fps, one frame per entry of `times` (seconds in the source
    file, never going backwards). A time between two source frames gets a frame built from both, each pushed along the
    motion between them (OpenCV DIS optical flow), instead of a blend of the two. Cached; None when it can't (the caller then
    falls back to frame blending)."""
    import hashlib
    try:
        import cv2
        import numpy as np
    except Exception:
        return None
    if not times or any(b < a - 1e-6 for a, b in zip(times, times[1:])):
        return None
    plain = mode == "flow" and not small
    try:
        st = os.stat(path)
    except OSError:
        return None
    os.makedirs(FLOW_DIR, exist_ok=True)
    key = hashlib.sha1(json.dumps([path, st.st_size, int(st.st_mtime), round(fps_src, 4), [round(t, 4) for t in times], 5] + ([] if plain else [mode, small])).encode()).hexdigest()[:20]
    out = os.path.join(FLOW_DIR, key + ".mp4")
    if os.path.exists(out):
        if plain:
            _flow_index_add(path, times, out)
        return out
    near = _flow_index_find(path, times) if plain else None       # the same frames asked a hair differently (the preview's numbers vs the render's)
    if near:
        return near
    fr = fps_src if 1 < fps_src < 241 else 30.0
    t_lo, t_hi = max(0.0, times[0] - 2.0 / fr), times[-1] + 3.0 / fr
    # the picture size as FFmpeg hands it over (phones: turned upright)
    one = subprocess.run(["ffmpeg", "-v", "error", "-ss", f"{t_lo:.6f}", "-i", path, "-map", "0:v:0", "-frames:v", "1", "-f", "image2pipe", "-vcodec", "png", "-"],
                         capture_output=True, timeout=120, creationflags=NO_WINDOW)
    if one.returncode != 0 or not one.stdout:
        return None
    first = cv2.imdecode(np.frombuffer(one.stdout, np.uint8), cv2.IMREAD_COLOR)
    if first is None:
        return None
    H, W = first.shape[:2]
    if small and max(H, W) > small:
        k_ = small / max(H, W)
        W, H = int(W * k_ / 2) * 2, int(H * k_ / 2) * 2
    dec = subprocess.Popen(["ffmpeg", "-v", "error", "-ss", f"{t_lo:.6f}", "-i", path, "-t", f"{t_hi - t_lo:.6f}", "-map", "0:v:0",
                            "-vf", f"fps={fr:.6f}" + (f",scale={W}:{H}:flags=fast_bilinear" if small else ""), "-f", "rawvideo", "-pix_fmt", "bgr24", "-"],
                           stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, creationflags=NO_WINDOW)
    tmp = spare_name(out, ".part.mp4")
    enc = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
                            "-vf", "scale=out_color_matrix=bt709:out_range=tv", "-c:v", "libx264", "-preset", "ultrafast" if small else "veryfast", "-crf", "17" if small else "12", "-pix_fmt", "yuv420p",
                            "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv", "-g", str(FPS), tmp],
                           stdin=subprocess.PIPE, stderr=subprocess.DEVNULL, creationflags=NO_WINDOW)
    nbytes = W * H * 3
    frames, tiny, runs = {}, {}, []      # source frame -> picture (only the few in use are kept); runs = the frame where each new drawing starts
    nread, ended = [0], [False]
    RUN = 5                              # drawn footage repeats every drawing for 2-4 frames: the motion runs from drawing to drawing

    def read_to(i):
        while nread[0] <= i and not ended[0]:
            buf = dec.stdout.read(nbytes)
            if len(buf) < nbytes:
                ended[0] = True
                break
            f, k = np.frombuffer(buf, np.uint8).reshape(H, W, 3), nread[0]
            frames[k] = f
            if mode == "flow":
                tiny[k] = cv2.cvtColor(cv2.resize(f, (96, max(8, int(96 * H / W))), interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2GRAY)
                same = k and (k - 1) in tiny and k - runs[-1] < RUN and cv2.absdiff(tiny[k], tiny[k - 1]).max() <= 3
                if not same:
                    runs.append(k)
            else:
                runs.append(k)
            nread[0] += 1

    def pair(pos):
        """The two pictures around a moment and how far between them it is: (A, B, a, name of the pair)."""
        i = int(pos)
        read_to(i + (RUN if mode == "flow" else 1))
        if not frames:
            raise RuntimeError("no frames")
        i = min(i, nread[0] - 1)
        rs = max(r for r in runs if r <= i)
        nx = [r for r in runs if r > i]
        for k in [k for k in frames if k < rs]:
            del frames[k]
            tiny.pop(k, None)
        if not nx or nx[0] - rs > RUN:
            return frames.get(rs, frames[min(frames)]), None, 0.0, rs
        return frames[rs], frames[nx[0]], min(1.0, max(0.0, (pos - rs) / (nx[0] - rs))), rs

    sc = min(1.0, 640.0 / max(W, H))
    sw, sh = max(8, int(W * sc)), max(8, int(H * sc))
    dis = cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_MEDIUM)
    gx, gy = np.meshgrid(np.arange(W, dtype=np.float32), np.arange(H, dtype=np.float32))
    sx_, sy_ = np.meshgrid(np.arange(sw, dtype=np.float32), np.arange(sh, dtype=np.float32))
    flows = {}

    def flow_pair(i, A, B):
        """Motion both ways + where it can be trusted: None when the two pictures are too different to make a clean one from
        (a new shot, a big jump): then a real frame is shown, never a double picture."""
        if i not in flows:
            flows.clear()
            As, Bs = cv2.resize(A, (sw, sh), interpolation=cv2.INTER_AREA), cv2.resize(B, (sw, sh), interpolation=cv2.INTER_AREA)
            a, b = cv2.cvtColor(As, cv2.COLOR_BGR2GRAY), cv2.cvtColor(Bs, cv2.COLOR_BGR2GRAY)
            f, g = dis.calc(a, b, None), dis.calc(b, a, None)
            mid = lambda im, fl: cv2.remap(im, sx_ - 0.5 * fl[..., 0], sy_ - 0.5 * fl[..., 1], cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
            d = cv2.GaussianBlur(cv2.absdiff(mid(As, f), mid(Bs, g)).max(axis=2), (5, 5), 0)
            bad = d > 22
            if float(bad.mean()) > 0.06:
                flows[i] = None
            else:
                soft = cv2.GaussianBlur(cv2.dilate(bad.astype(np.uint8) * 255, np.ones((9, 9), np.uint8)), (9, 9), 0)
                up = lambda fl: cv2.resize(fl, (W, H), interpolation=cv2.INTER_LINEAR) * np.float32(1.0 / sc)
                flows[i] = (up(f), up(g), cv2.resize(soft, (W, H), interpolation=cv2.INTER_LINEAR).astype(np.float32)[..., None] / 255 if bad.any() else None)
        return flows[i]

    try:
        for t in times:
            pos = max(0.0, (t - t_lo) * fr)
            if mode == "step":
                A, B, a, i = pair(pos + 1e-3)
                pic = A
            else:
                A, B, a, i = pair(pos)
                if B is None or a < 0.03:
                    pic = A
                elif a > 0.97:
                    pic = B
                elif mode == "blend":
                    pic = cv2.addWeighted(A, 1 - a, B, a, 0)
                else:
                    F = flow_pair(i, A, B)
                    if F is None:
                        pic = A                                        # (as the footage itself does it: the drawing stays until the next one)
                    else:
                        f01, f10, soft = F
                        I0 = cv2.remap(A, gx - a * f01[..., 0], gy - a * f01[..., 1], cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
                        I1 = cv2.remap(B, gx - (1 - a) * f10[..., 0], gy - (1 - a) * f10[..., 1], cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
                        pic = cv2.addWeighted(I0, 1 - a, I1, a, 0)
                        if soft is not None:                           # where the two disagree: one of them, not both on top of each other
                            pic = (pic * (1 - soft) + (I0 if a < 0.5 else I1) * soft + 0.5).astype(np.uint8)
            enc.stdin.write(np.ascontiguousarray(pic).tobytes())
        enc.stdin.close()
        ok = enc.wait(timeout=600) == 0
    except Exception:
        ok = False
        try:
            enc.kill()
        except Exception:
            pass
    finally:
        try:
            dec.kill()
        except Exception:
            pass
    if not ok or not os.path.exists(tmp):
        try:
            os.remove(tmp)
        except OSError:
            pass
        return None
    os.replace(tmp, out)
    if plain:
        _flow_index_add(path, times, out)
    return out


def retime(path, v0, dur, times, fps_src, mode="flow", small=0):
    """flow_retime for any clip, also one that runs out and starts again: times are seconds of the clip (they may go past its
    end). Every round is made by itself and the pieces are put one after the other. -> a 30 fps file, or None."""
    import hashlib
    parts, last = [], None
    for t in times:
        n = int(t // dur) if dur > 0.1 else 0
        x = min(t - n * dur, dur - 0.001) if dur > 0.1 else t
        if n != last:
            parts.append([])
            last = n
        parts[-1].append(v0 + max(0.0, x))
    files = [flow_retime(path, p, fps_src, mode, small) for p in parts]
    if any(f is None for f in files):
        return None
    if len(files) == 1:
        return files[0]
    out = os.path.join(FLOW_DIR, "j5" + hashlib.sha1("|".join(files).encode()).hexdigest()[:20] + ".mp4")
    if os.path.exists(out):
        return out
    tmp = spare_name(out, ".part.mp4")
    lst = tmp + ".txt"
    with open(lst, "w", encoding="utf-8") as fh:
        fh.write("".join("file '" + os.path.abspath(f).replace("\\", "/").replace("'", "'\\''") + "'\n" for f in files))
    r = subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", lst, "-c", "copy", tmp], capture_output=True, creationflags=NO_WINDOW)
    _rm(lst)
    if r.returncode != 0 or not os.path.exists(tmp):
        _rm(tmp)
        return None
    os.replace(tmp, out)
    return out


_FLOW_INDEX = []          # (path, times, file) made this session: a request within 1 ms per frame reuses the file


def _flow_index_add(path, times, out):
    if not any(o == out for _, _, o in _FLOW_INDEX):
        _FLOW_INDEX.append((path, list(times), out))
        del _FLOW_INDEX[:-400]


def _flow_index_find(path, times):
    for p, tt, o in reversed(_FLOW_INDEX):
        if p == path and len(tt) == len(times) and os.path.exists(o) and all(abs(a - b) < 1e-3 for a, b in zip(tt, times)):
            return o
    return None


def section_windows(secs, trans, i):
    n = len(secs)
    tin = trans[i - 1]["tf"] if i > 0 else 0
    tout = trans[i]["tf"] if i < n - 1 else 0
    slow_in = i > 0 and trans[i - 1]["type"] in SLOW_T and tin > 0
    slow_out = i < n - 1 and trans[i]["type"] in SLOW_T and tout > 0
    return tin, tout, slow_in, slow_out


# ----- chunking --------------------------------------------------------------
def post_half(t, T):
    """How many frames an effect reaches either side of its cut (flash / glitch)."""
    h = 0
    if t.get("flash"):
        h = max(h, max(1, T // 4) + 1)
    if t["type"] == "glitch":
        h = max(h, glitch_half(T) + 1)
    if t["type"] in ("punch", "zsync") or t["type"] in CAM_TYPES:
        h = max(h, max(T, punch_len(T)) + 1)
    return h


def pick_cuts(secs, trans, chunk=None, T=TLEN_DEFAULT):
    """Global frames where the render can be split. A cut is only legal where
    no transition is running, and never leaves a slice shorter than 2 frames."""
    chunk = chunk or CHUNK_SECTIONS
    n = len(secs)
    if n <= chunk:
        return _time_cuts(secs, trans, [], T)

    def cand(i):
        s = secs[i]
        tin = trans[i - 1]["tf"] if i > 0 else 0
        tout = trans[i]["tf"] if i < n - 1 else 0
        ph_in = post_half(trans[i - 1], T) if i > 0 else 0
        ph_out = post_half(trans[i], T) if i < n - 1 else 0
        if tin == 0 and ph_in == 0:
            return s["f0"]                       # clean hard cut
        lo = max(s["f0"] + tin // 2, s["f0"] + 2, s["f0"] + ph_in)
        hi = min(s["f1"] - tout // 2, s["f1"] - 2, s["f1"] - ph_out)
        return (lo + hi) // 2 if lo <= hi else None

    cuts, last_i, j = [], 0, chunk
    while j < n:
        best = None
        for d in range(max(1, chunk // 2)):
            for i in (j - d, j + d):
                if last_i < i < n and cand(i) is not None:
                    best = i
                    break
            if best is not None:
                break
        if best is None:
            j += chunk
            continue
        w = cand(best)
        if not cuts or w > cuts[-1]:
            cuts.append(w)
        last_i = best
        j = best + chunk
    return _time_cuts(secs, trans, cuts, T)


def split_window(secs, trans, w0, w1, chunk, T):
    """The stretch w0 .. w1 of an export in smaller pieces of about `chunk` cuts each."""
    c = [w for w in pick_cuts(secs, trans, chunk=chunk, T=T) if w0 < w < w1]
    while not c and chunk > 1:
        chunk //= 2
        c = [w for w in pick_cuts(secs, trans, chunk=chunk, T=T) if w0 < w < w1]
    return list(zip([w0] + c, c + [w1]))


def _time_cuts(secs, trans, cuts, T):
    """Extra split points so that no piece is longer than CHUNK_SECONDS (a few long cuts can be many minutes).
    A split may sit in the middle of a cut, but never where a transition is running."""
    n, total, lim = len(secs), secs[-1]["f1"] if secs else 0, int(CHUNK_SECONDS * FPS)
    if total <= lim * 1.5:
        return cuts

    def zone(i):
        s = secs[i]
        tin = trans[i - 1]["tf"] if i > 0 else 0
        tout = trans[i]["tf"] if i < n - 1 else 0
        ph_in = post_half(trans[i - 1], T) if i > 0 else 0
        ph_out = post_half(trans[i], T) if i < n - 1 else 0
        return max(s["f0"] + tin // 2, s["f0"] + 2, s["f0"] + ph_in), min(s["f1"] - tout // 2, s["f1"] - 2, s["f1"] - ph_out)

    out, bounds = [], [0] + list(cuts) + [total]
    for a, b in zip(bounds, bounds[1:]):
        pos = a
        while b - pos > lim * 1.5:
            tgt, best = pos + lim, None
            for i in range(n):
                if secs[i]["f1"] <= pos + 5 * FPS or secs[i]["f0"] >= b - 5 * FPS:
                    continue
                lo, hi = zone(i)
                lo, hi = max(lo, pos + 5 * FPS), min(hi, b - 5 * FPS)
                if lo > hi:
                    continue
                w = min(max(tgt, lo), hi)
                if best is None or abs(w - tgt) < abs(best - tgt):
                    best = w
            if best is None or best <= pos:
                break
            out.append(best)
            pos = best
        if b < total:
            out.append(b)
    return sorted(set(out))


def slice_plan(secs, trans, w0, w1):
    """The part of the edit between global frames [w0, w1), re-based to frame 0.
    Sections cut by the window keep their exact clip timing and pulse beats."""
    n = len(secs)
    out_s, idx = [], []
    for i, s in enumerate(secs):
        if s["f1"] <= w0 or s["f0"] >= w1:
            continue
        tin = trans[i - 1]["tf"] if i > 0 else 0
        tout = trans[i]["tf"] if i < n - 1 else 0
        clip_f0 = s["f0"] - tin // 2                 # global frame of clip frame 0
        nf0, nf1 = max(s["f0"], w0), min(s["f1"], w1)
        _, _, slow_in, slow_out = section_windows(secs, trans, i)
        Lfull = (s["f1"] - s["f0"]) + tin // 2 + tout // 2
        off_full = offset_fn(s, Lfull, tin, tout, slow_in, slow_out)
        ntin = tin if s["f0"] >= w0 else 0
        ntout = tout if s["f1"] <= w1 else 0
        delta = (nf0 - ntin // 2) - clip_f0          # clip frames skipped
        L = (nf1 - nf0) + ntin // 2 + ntout // 2
        beats = [(b[0] - delta,) + tuple(b[1:]) for b in s["beats"]
                 if -PULSE_FRAMES < b[0] - delta < L]   # keep tails of beats just before the cut
        shift = off_full(delta / FPS)
        ns = dict(s, f0=nf0 - w0, f1=nf1 - w0, clipStart=s["clipStart"] + shift, beats=beats)
        if s.get("curve"):
            cv = s["curve"]
            ns["curve"] = dict(cv, L=cv.get("L", Lfull), k0=cv.get("k0", 0) + delta)
        if s.get("layout") in MULTI:
            def _pane(pp):
                if not pp or not pp.get("own"):
                    return dict(pp, clipStart=pp["clipStart"] + shift) if pp else None
                np_ = dict(pp, clipStart=pp["clipStart"] + offset_fn(pane_timing(s, pp), Lfull, tin, tout, slow_in, slow_out)(delta / FPS))
                if pp.get("curve"):
                    np_["curve"] = dict(pp["curve"], L=pp["curve"].get("L", Lfull), k0=pp["curve"].get("k0", 0) + delta)
                return np_
            ns["panes"] = [_pane(pp) for pp in s["panes"]]
        if s.get("ovs"):                               # overlays keep running from where the cut is
            ns["ovs"] = [dict(o, t0=o.get("t0", 0) + delta, k0=o.get("k0", 0) + delta) for o in s["ovs"]]
        if s.get("fx") or s.get("lfx"):                # effects + tracked censor + library effects keep the cut's own clock
            ns["fxoff"] = s.get("fxoff", 0) + delta
        ns["kof"] = s.get("kof", 0) + delta            # (clip frames already played: the cut's Animation keeps its own clock too)
        out_s.append(ns)
        idx.append(i)
    out_t = [trans[i] for i in idx[:-1]]
    return out_s, out_t


# ----- filtergraph -------------------------------------------------------------
# ---------------------------------------------------------------------------
# Beat Sync: cut Effects (applied to the cut BEFORE the thumps), the censor box (static or tracked)
# and the song-wide Overlay layers (after the cuts + transitions, before the thumps).
# ---------------------------------------------------------------------------
BS_LFX = ("sharp", "vhs", "rgb", "chroma", "bloom", "vig", "bars", "mirror", "flipv", "kmirror", "kaleido", "mtile", "swirl", "bulge", "dirblur", "rgbsmear", "glowedge", "streak", "halftone",
          "slice", "stretch", "drip", "wave", "blocks", "squares", "flicker", "strobe", "invflash", "expo", "rays", "scan", "grain", "dust", "depix", "defocus",
          "duotone", "keepcol", "hkbw", "noir", "coldfade", "bluemono", "warmfilm", "tealorange", "bleach", "neon", "pastel", "night", "thresh")     # (the ones that change over time count their frames from the cut start: fxoff)


def parse_fx(fx):
    fx = fx or {}
    f = lambda d, k, dv, lo, hi: _fnum((d or {}).get(k), dv, lo, hi)
    on = lambda d: bool((d or {}).get("on"))
    out = {}
    b = fx.get("bright")
    if on(b):
        out["bright"] = {"hz": f(b, "hz", 2, 0.1, 12), "amt": f(b, "amt", 10, 0, 40) / 100}
    b = fx.get("shake")
    if on(b):
        out["shake"] = {"amt": f(b, "amt", 10, 1, 60), "hz": f(b, "hz", 8, 0.5, 25)}
    b = fx.get("glitch")
    if on(b):
        out["glitch"] = {"dur": f(b, "dur", 0.3, 0.05, 2), "amt": int(f(b, "amt", 10, 1, 60))}
    b = fx.get("zblur")
    if on(b):
        out["zblur"] = {"amt": f(b, "amt", 100, 10, 300) / 100}
    b = fx.get("leak")
    if on(b):
        out["leak"] = {"amt": f(b, "amt", 60, 5, 100) / 100, "period": f(b, "period", 3, 0.5, 12)}
    b = fx.get("censor")
    if on(b):
        cz = {"mode": "black" if b.get("mode") == "black" else "blur", "blur": f(b, "blur", 20, 2, 80),
              "x": f(b, "x", 0, -4000, 8000), "y": f(b, "y", 0, -4000, 8000),
              "w": max(4.0, f(b, "w", 200, 4, 8000)), "h": max(4.0, f(b, "h", 200, 4, 8000))}
        tr = b.get("track") or {}
        boxes = tr.get("boxes") if isinstance(tr.get("boxes"), list) else None
        if boxes:
            bb = []
            for v in boxes[:20000]:
                try:
                    bb.append([float(v[0]), float(v[1]), float(v[2]), float(v[3])])
                except (TypeError, ValueError, IndexError):
                    bb.append(bb[-1] if bb else [cz["x"], cz["y"], cz["w"], cz["h"]])
            cz["track"] = bb
        out["censor"] = cz
    return out


_leak_cache = {}


def leak_png(w, h):
    """Warm light-leak gradient (RGBA, w x h). The preview loads the very same picture from /api/leak."""
    key = (w, h)
    p = _leak_cache.get(key)
    if p and os.path.exists(p):
        return p
    import numpy as np
    from PIL import Image
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    d = max(w, h)
    r1 = np.hypot(xx - 0.12 * w, yy - 0.08 * h) / (0.95 * d)          # main glow from the top-left corner
    r2 = np.hypot(xx - 0.95 * w, yy - 0.9 * h) / (0.55 * d)           # a softer one bottom-right
    a1 = np.clip(1 - r1, 0, 1) ** 2.2
    a2 = np.clip(1 - r2, 0, 1) ** 2.6 * 0.6
    a = np.clip(a1 + a2, 0, 1)
    k = np.clip(xx / w, 0, 1)
    col = np.stack([np.full_like(k, 255), 150 - 70 * k, 40 + 70 * k], -1)          # orange -> pink across
    img = np.concatenate([col, (a * 235)[..., None]], -1).astype(np.uint8)
    os.makedirs(UPLOAD_DIR, exist_ok=True)
    p = os.path.join(UPLOAD_DIR, f"_leak_{w}x{h}.png")
    Image.fromarray(img, "RGBA").save(p)
    _leak_cache[key] = p
    return p


def leak_alpha(fx, u):
    """Light leak opacity at clip-local time u (s): fades in and out once per cycle."""
    return fx["amt"] * (0.5 - 0.5 * _math.cos(2 * _math.pi * u / fx["period"]))


def censor_box(cz, k):
    """Censor box (x, y, w, h, output px) on clip-local frame k: tracked boxes keep the first box's size."""
    tr = cz.get("track")
    if not tr:
        return cz["x"], cz["y"], cz["w"], cz["h"]
    b = tr[min(max(0, k), len(tr) - 1)]
    cx, cy = b[0] + b[2] / 2, b[1] + b[3] / 2
    return cx - cz["w"] / 2, cy - cz["h"] / 2, cz["w"], cz["h"]


def cut_fx_chain(c, s, i, L, inputs, n_in, chains, tag, pulse):
    """The cut's own effects, in order: censor -> brightness pulse -> shake -> glitch -> light leak -> zoom blur.
    `c` is the cut's filter list so far (L frames, OUTPUT size); returns the new one."""
    from .look import frame_ranges, radial_expr
    fx = s.get("fx") or {}
    if not fx:
        return c
    off = s.get("fxoff", 0)                         # clip frames skipped (when the render is split in parts)
    W, H = config.OUTPUT_W, config.OUTPUT_H
    rel = lambda p: os.path.relpath(p, UPLOAD_DIR).replace(chr(92), "/")
    U = f"(t+{off / FPS:.6f})"                       # clip-local seconds
    chains.append(",".join(c) + f",format=yuv420p,settb=1/{FPS},setpts=N[fx{i}_0]")
    cur, step = f"[fx{i}_0]", [0]

    def nxt():
        step[0] += 1
        return f"[fx{i}_{step[0]}]"
    cz = fx.get("censor")
    if cz:
        boxes = [censor_box(cz, k + off) for k in range(L)]
        moving = len({tuple(round(v) for v in b) for b in boxes}) > 1
        cmd = f"{tag}_cz{i}.txt"
        if moving:
            nm = f"czb{i}" if cz["mode"] == "black" else f"czm{i}"
            with open(cmd, "w", encoding="utf-8") as fh:
                last = None
                for k, b in enumerate(boxes):
                    r = tuple(int(round(v)) for v in b)
                    if r != last:
                        fh.write(f"{k / FPS:.6f} drawbox@{nm} x {r[0]}, drawbox@{nm} y {r[1]}, drawbox@{nm} w {r[2]}, drawbox@{nm} h {r[3]};\n")
                        last = r
        x0, y0, w0, h0 = (int(round(v)) for v in boxes[0])
        sc = f"sendcmd=f='{rel(cmd)}'," if moving else ""
        o = nxt()
        if cz["mode"] == "black":
            chains.append(f"{cur}{sc}drawbox@czb{i}=x={x0}:y={y0}:w={w0}:h={h0}:color=black:t=fill{o}")
        else:
            chains.append(f"{cur}{sc}format=gbrp,split=3[czo{i}][czs{i}][czk{i}]")
            chains.append(f"[czs{i}]gblur=sigma={cz['blur']:.2f}:steps=3[czl{i}]")
            chains.append(f"[czk{i}]drawbox=x=0:y=0:w=iw:h=ih:color=black:t=fill,"
                          f"drawbox@czm{i}=x={x0}:y={y0}:w={w0}:h={h0}:color=white:t=fill[czq{i}]")
            chains.append(f"[czo{i}][czl{i}][czq{i}]maskedmerge,format=yuv420p{o}")
        cur = o
    post = []
    b = fx.get("bright")
    if b and b["amt"] > 0:                          # brightness rides a sine the whole time the cut is on screen
        post.append(f"eq=brightness='{b['amt']:.4f}*sin(2*PI*{U}*{b['hz']:.4f})':eval=frame")
    b = fx.get("shake")
    if b:                                           # random-looking shake: crop window wanders, scaled back to full frame
        m = int(_math.ceil(b["amt"] / 2) * 2)
        hz = b["hz"]
        xs = f"{m}+{m}*(0.6*sin(2*PI*{hz:.4f}*{U})+0.4*sin(2*PI*{hz * 1.7:.4f}*{U}+1.3))"
        ys = f"{m}+{m}*(0.6*cos(2*PI*{hz * 1.3:.4f}*{U}+0.7)+0.4*cos(2*PI*{hz * 2.1:.4f}*{U}))"
        post.append(f"crop=w={W - 2 * m}:h={H - 2 * m}:x='{xs}':y='{ys}':exact=1,scale={W}:{H}:flags=bicubic,setsar=1")
    b = fx.get("glitch")
    if b:                                           # RGB split burst at the start of the cut (where it comes on screen)
        tin = s.get("_tin", 0)
        a, e = tin // 2 - off, tin // 2 + max(1, round(b["dur"] * FPS)) - off
        a, e = max(0, a), min(L, e)
        if e > a:
            A, A2 = b["amt"], max(1, b["amt"] // 2)
            post.append(f"format=gbrp,rgbashift=rh={-A}:bh={A}:enable='between(n,{a},{e - 1})*eq(mod(n+{off},2),0)',"
                        f"rgbashift=rh={A2}:bh={-A2}:gv={max(1, A2 // 2)}:enable='between(n,{a},{e - 1})*eq(mod(n+{off},2),1)',format=yuv420p")
    if post:
        o = nxt()
        chains.append(cur + ",".join(post) + o)
        cur = o
    b = fx.get("leak")
    if b:                                           # warm gradient laid on top, fading in and out
        cmd = f"{tag}_lk{i}.txt"
        with open(cmd, "w", encoding="utf-8") as fh:
            last = None
            for k in range(L):
                v = round(leak_alpha(b, (k + off) / FPS), 4)
                if v != last:
                    fh.write(f"{k / FPS:.6f} colorchannelmixer@lk{i} aa {v:.4f};\n")
                    last = v
        inputs.extend(["-loop", "1", "-framerate", str(FPS), "-t", f"{L / FPS + 1:.4f}", "-i", rel(leak_png(W, H))])
        idx = n_in[0]
        n_in[0] += 1
        chains.append(f"[{idx}:v]format=rgba,trim=end_frame={L + 1},setpts=PTS-STARTPTS,sendcmd=f='{rel(cmd)}',"
                      f"colorchannelmixer@lk{i}=aa={leak_alpha(b, off / FPS):.4f},settb=1/{FPS},setpts=N[lki{i}]")
        o = nxt()
        chains.append(f"{cur}[lki{i}]overlay=0:0:eof_action=repeat:format=auto,format=yuv420p{o}")
        cur = o
    b = fx.get("zblur")
    if b and s.get("beats"):                        # zoom blur on this cut's thump points
        lv = {}
        for k, heavy, kind, st in s["beats"]:
            if st <= 0:
                continue
            big = heavy and pulse.get("heavy")
            for d, w in enumerate(THUMP_BLUR_W):
                kk = k + d
                if 0 <= kk < L:
                    a = THUMP_BLUR_K * ((HEAVY_ZOOM if big else PULSE_ZOOM) / PULSE_ZOOM) * st * b["amt"] * w
                    if a >= THUMP_LEVELS[0] * 0.75:
                        lv[kk] = max(lv.get(kk, 0), a)
        if lv:
            groups = {}
            for f_, a in lv.items():
                groups.setdefault(min(THUMP_LEVELS, key=lambda v: abs(v - a)), []).append(f_)
            fxs = [f"geq={radial_expr(a)}:enable='{frame_ranges(fr)}'" for a, fr in sorted(groups.items())]
            chains.append(f"{cur}split[zbm{i}][zbb{i}]")
            chains.append(f"[zbb{i}]scale={W // 2}:{H // 2}," + ",".join(fxs) + f",scale={W}:{H}[zbz{i}]")
            o = nxt()
            chains.append(f"[zbm{i}][zbz{i}]overlay=enable='{frame_ranges(list(lv))}',format=yuv420p{o}")
            cur = o
    return [f"{cur}trim=end_frame={L},setpts=PTS-STARTPTS"]


def tl_parse_kfs(raw, props=("pos", "scale", "rot", "opacity")):
    """Keyframes sent by the page ({prop: [[frame, value], ...]}) -> {prop: [(frame, value), ...]}, sorted, one per frame."""
    kf = {}
    for k, lst in (raw.items() if isinstance(raw, dict) else []):
        if k not in props or not isinstance(lst, list):
            continue
        pts = {}
        for e in lst[:3000]:
            try:
                pts[int(e[0])] = [float(e[1][0]), float(e[1][1])] if k == "pos" else float(e[1])
            except (TypeError, ValueError, IndexError):
                continue
        if pts:
            kf[k] = sorted(pts.items())
    return kf


def parse_govs(raw, total):
    """Song-wide Overlay layers (Text / PNG) from the page: each is a picture + in/out + place + animation."""
    from .motion import txa_norm
    from .timeline import parse_mb
    out = []
    for o in (raw or [])[:24]:
        if not isinstance(o, dict):
            continue
        vc = CLIPS.get(o.get("clip")) if isinstance(o.get("clip"), str) else None
        if vc and (vc.get("status") != "ready" or vc.get("kind", "video") not in ("video", "gif")):
            vc = None
        if not vc and not (isinstance(o.get("img"), str) and o["img"].startswith("data:image/png;base64,")):
            continue
        f0 = int(_fnum(o.get("f0"), 0, 0, total))
        f1 = int(_fnum(o.get("f1"), total, 0, total))
        if f1 - f0 < 2:
            continue
        box = o.get("box") or [1, 1]
        out.append({"img": None if vc else o["img"], "video": {"path": vc["path"], "v0": vc.get("v0", 0), "dur": float(vc.get("duration") or 0)} if vc else None,
                    "w": int(_fnum(o.get("w"), 2, 2, 8000)), "h": int(_fnum(o.get("h"), 2, 2, 8000)),
                    "f0": f0, "f1": f1, "x": _fnum(o.get("x"), config.OUTPUT_W / 2, -8000, 8000), "y": _fnum(o.get("y"), config.OUTPUT_H / 2, -8000, 8000),
                    "scale": _fnum(o.get("scale"), 100, 1, 2000), "opacity": _fnum(o.get("opacity"), 100, 0, 100),
                    "size": _fnum(o.get("size"), 100, 1, 2000), "box": [_fnum(box[0], 1, 1, 8000), _fnum(box[1], 1, 1, 8000)],
                    "kf": tl_parse_kfs(o.get("kf")), "anim": txa_norm(o.get("anim")), "tw": [u_ for u_ in (o.get("tw") if isinstance(o.get("tw"), list) else [])[:400] if isinstance(u_, str)],
                    "two": [u_ for u_ in (o.get("two") if isinstance(o.get("two"), list) else [])[:60] if isinstance(u_, str)],
                    "n": int(_fnum(o.get("n"), 0, 0, 400)), "mb": parse_mb(o.get("mb"), f1 - f0), "behind": bool(o.get("behind")), "ss": 2 if _fnum(o.get("ss"), 1, 1, 2) > 1.5 else 1})
    return out


def gov_layers(cur, chains, inputs, n_in, govs, frame0, total, tag, pre=""):
    """Lay the song-wide overlays over the finished cuts + transitions (this part's frames).
    pre: a label prefix, for the layers laid BEHIND a cut's subject inside that cut (Depth)."""
    from .motion import tl_text_layer
    # (switched on by time, never by frame number: with two inputs FFmpeg may count the LAYER's own frames, and a text that starts
    # some way into the part then blinks off for as many frames, depending on which picture arrives first)
    for li, o in enumerate(govs):
        a, b = o["f0"] - frame0, o["f1"] - frame0
        if b <= 0 or a >= total:
            continue
        N = o["f1"] - o["f0"]
        skip = max(0, -a)
        if o.get("video") and all(o["anim"][k_]["type"] == "none" for k_ in ("in", "out", "loop")) and not any((o.get("kf") or {}).values()):
            # a video layer that only sits there (a nested project as an overlay): scaled once to its size on the frame and laid on,
            # instead of warping a full-frame picture on every frame. A layer with an animation takes the general way below.
            v = o["video"]
            w = max(2, int(round(o["w"] * o["scale"] / 100 / 2)) * 2)
            h = max(2, int(round(o["h"] * o["scale"] / 100 / 2)) * 2)
            st, en = max(0, a), min(total, b)
            src = os.path.basename(v["path"]) if os.path.dirname(os.path.abspath(v["path"])) == os.path.abspath(UPLOAD_DIR) else os.path.abspath(v["path"])
            inputs.extend(["-ss", f"{v.get('v0', 0) + skip / FPS:.4f}", "-t", f"{(en - st) / FPS + 1:.4f}", "-i", src])
            idx = n_in[0]
            n_in[0] += 1
            op = o["opacity"] / 100
            chains.append(f"[{idx}:v]fps={FPS},scale={w}:{h}:flags=bicubic,setsar=1,format=yuva420p"
                          + (f",colorchannelmixer=aa={op:.4f}" if op < 0.999 else "") + f",setpts=PTS-STARTPTS+{st}/{FPS}/TB[gv{pre}{li}]")
            chains.append(f"{cur}[gv{pre}{li}]overlay=x={int(round(o['x'] - w / 2))}:y={int(round(o['y'] - h / 2))}:eof_action=pass:format=auto:"
                          f"enable='between(t,{(st - 0.5) / FPS:.6f},{(en - 0.5) / FPS:.6f})',format=yuv420p,settb=1/{FPS},setpts=N[go{pre}{li}]")
            cur = f"[go{pre}{li}]"
            continue
        c = {"media": {"kind": "text", "w": o["w"], "h": o["h"], "audio": False,
                       "text": {"img": o["img"], "video": o.get("video"), "tw": o.get("tw") or [], "two": o.get("two") or [], "n": o.get("n") or 0, "ss": o.get("ss") or 1, "size": o["size"], "box": o["box"], "anim": o["anim"]}},
             "dur": N, "start": max(0, a), "p": {"pos": [o["x"], o["y"]], "scale": o["scale"], "rot": 0.0, "opacity": o["opacity"]}, "kf": o.get("kf") or {}, "mb": o.get("mb")}
        lab, _, _ = tl_text_layer(c, config.OUTPUT_W, config.OUTPUT_H, inputs, n_in, chains, f"g{pre}{li}", f"{tag}_{pre}f{frame0}", skip=skip)
        st, en = max(0, a), min(total, b)
        chains.append(f"{cur}{lab}overlay=x=0:y=0:eof_action=pass:format=auto:"
                      f"enable='between(t,{(st - 0.5) / FPS:.6f},{(en - 0.5) / FPS:.6f})',format=yuv420p,settb=1/{FPS},setpts=N[go{pre}{li}]")
        cur = f"[go{pre}{li}]"
    return cur


SHAKE_FRAMES = 10        # a Screen Shake thump lasts this long
SLAM_FRAMES = 11         # a Slam: zoom + tilt + jolt + colour split + zoom blur in one hit (the page: slamAt, the same numbers)
SLAM_LIGHT = 0.62        # how hard a Slam lands on an ordinary beat (1 = on a heavy one)
SLAM_RGB = (1.0, 0.6, 0.3)
SPARK_N = 12             # a Sparkle Burst thump lasts this long
SPARK_RINGS = ((10, 0.55, 0.0), (14, 0.85, 0.7), (18, 1.15, 1.9))      # dots, how far they fly, turned by


def spark_dots(f, W, H):
    """The dots of a Sparkle Burst on its frame f (0..SPARK_N-1): (x, y, radius, alpha). The page draws the same ones."""
    q = (f + 1) / SPARK_N
    m, out = min(W, H), []
    for cnt, sp, turn in SPARK_RINGS:
        r = m * 0.48 * sp * (1 - (1 - q) ** 2)
        for i in range(cnt):
            a = 2 * _math.pi * i / cnt + turn
            out.append((W / 2 + r * _math.cos(a), H / 2 + r * _math.sin(a), max(1.5, m * 0.016 * (1 - q) + 1.5), (1 - q) ** 1.2))
    return out


def spark_pngs():
    """The frames of one Sparkle Burst as transparent PNGs at the size of the output (made once per size)."""
    import cv2
    import numpy as np
    d = os.path.join(WORK_DIR, f"spark_{config.OUTPUT_W}x{config.OUTPUT_H}")
    pat = os.path.join(d, "s%02d.png")
    if not os.path.exists(pat % (SPARK_N - 1)):
        os.makedirs(d, exist_ok=True)
        for f in range(SPARK_N):
            im = np.zeros((config.OUTPUT_H, config.OUTPUT_W, 4), np.uint8)
            for x, y, r, a in spark_dots(f, config.OUTPUT_W, config.OUTPUT_H):
                cv2.circle(im, (int(round(x)), int(round(y))), int(round(r * 2.4)), (255, 244, 214, int(255 * a * 0.28)), -1, cv2.LINE_AA)
            for x, y, r, a in spark_dots(f, config.OUTPUT_W, config.OUTPUT_H):
                cv2.circle(im, (int(round(x)), int(round(y))), int(round(r)), (255, 255, 255, int(255 * a)), -1, cv2.LINE_AA)
            cv2.imwrite(pat % f, im)
    return pat


def spark_layers(cur, chains, inputs, n_in, frames, total):
    """Sparkle Burst thumps: the burst laid over the finished picture at each of its frames."""
    frames = sorted(set(int(f) for f in frames if 0 <= f < total))[:80]
    if not frames:
        return cur
    inputs.extend(["-framerate", str(FPS), "-i", spark_pngs()])
    idx = n_in[0]
    n_in[0] += 1
    chains.append(f"[{idx}:v]format=rgba,split={len(frames)}" + "".join(f"[skr{j}]" for j in range(len(frames))))
    for j, G in enumerate(frames):
        chains.append(f"[skr{j}]setpts=PTS-STARTPTS+{G}/{FPS}/TB[sks{j}]")
        chains.append(f"{cur}[sks{j}]overlay=x=0:y=0:eof_action=pass:format=auto:enable='between(t,{(G - 0.5) / FPS:.6f},{(G + SPARK_N - 0.5) / FPS:.6f})',"
                      f"format=yuv420p,settb=1/{FPS},setpts=N[sko{j}]")
        cur = f"[sko{j}]"
    return cur
