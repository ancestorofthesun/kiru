"""Beat Sync renderer: effects, zoom, text and split screens of one cut."""

import json
import math as _math
import os
import re

from . import config
from .config import _env_num, FPS, WORK_DIR
from .helpers import _fnum, run

# ---------------------------------------------------------------------------
# Renderer
# ---------------------------------------------------------------------------
NVENC_ARGS = ["-c:v", "h264_nvenc", "-preset", "p5", "-tune", "hq", "-rc", "vbr",
              "-cq", "19", "-b:v", "0", "-maxrate", "40M", "-bufsize", "80M",
              "-profile:v", "high", "-pix_fmt", "yuv420p"]
X264_ARGS = ["-c:v", "libx264", "-preset", "veryfast", "-crf", "18",
             "-profile:v", "high", "-pix_fmt", "yuv420p"]

# Each section is one FFmpeg input = one open video decoder. Above this many
# sections the render is split into chunks so RAM stays bounded (4K phone
# footage x 100+ decoders would need several GB), then joined losslessly.
CHUNK_SECTIONS = 20
CHUNK_SECONDS = _env_num("KIRU_CHUNK_S", 120)      # ... and never a piece longer than this: a 30-minute edit is 15 short FFmpeg jobs, not one huge one
JOIN_AT = 0.94                                      # share of the progress bar for the pieces; the rest is the join
DECODER_THREADS = "4"
SEEK_MARGIN = 0.2      # seek this much early so the frame just before the start is kept
MIN_SPEED, MAX_SPEED = 0.05, 200.0     # Velocity limits (the browser preview tops out at 16x)

_nvenc_ok = None


def nvenc_available():
    """Tiny test encode - the only reliable way to know NVENC works on this PC."""
    global _nvenc_ok
    if _nvenc_ok is None:
        try:
            r = run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i",
                     f"color=black:s={config.OUTPUT_W}x{config.OUTPUT_H}:r={FPS}:d=0.2"]
                    + NVENC_ARGS + ["-f", "null", "-"], timeout=30)
            _nvenc_ok = r.returncode == 0
        except Exception:
            _nvenc_ok = False
    return _nvenc_ok


SQUARE_PX = "scale='trunc(iw*sar/2)*2':'trunc(ih/2)*2':flags=bicubic,setsar=1"   # anamorphic -> square pixels first


def parse_mo(mo, L):
    """An element's Animation, already worked out by the page (the same numbers its preview uses): keyframe lists for the
    shift (px), scale and turn (degrees), the opacity ramps [first frame, frames] and the frames it is visible on."""
    if not isinstance(mo, dict):
        return None
    def keys(v):
        pts = {}
        for e in (v if isinstance(v, list) else [])[:3000]:
            try:
                pts[max(0, int(e[0]))] = float(e[1])
            except (TypeError, ValueError, IndexError):
                continue
        return sorted(pts.items()) or None
    def ramp(v):
        try:
            a, n = int(v[0]), int(v[1])
            return (a, max(1, n))
        except Exception:
            return None
    vis = mo.get("vis") if isinstance(mo.get("vis"), list) and len(mo.get("vis")) == 2 else [0, L - 1]
    out = {"blur": bool(mo.get("blur")), "dx": keys(mo.get("dx")), "dy": keys(mo.get("dy")), "sc": keys(mo.get("sc")), "rot": keys(mo.get("rot")),
           "sx": keys(mo.get("sx")), "sy": keys(mo.get("sy")),                       # squash and stretch (width / height apart)
           "fi": ramp(mo.get("fi")), "fo": ramp(mo.get("fo")), "vis": (int(_fnum(vis[0], 0, 0, 1e7)), int(_fnum(vis[1], L - 1, 0, 1e7)))}
    for q in ("sc", "sx", "sy"):
        if out[q]:
            out[q] = [(k, min(8.0, max(0.001, v))) for k, v in out[q]]
    for q in ("sx", "sy"):
        if out[q] and all(abs(v - 1) < 1e-4 for _, v in out[q]):
            out[q] = None
    live = any(out[k] for k in ("dx", "dy", "sc", "rot", "fi", "fo", "sx", "sy")) or out["vis"][0] > 0 or out["vis"][1] < L - 1
    return out if live else None


def mo_expr(ks, K, d=0.0):
    """Keyframes [(frame, value)] as an FFmpeg expression of the frame number K: piecewise linear, held at both ends."""
    if not ks:
        return f"{d:.4f}"
    terms = [f"{ks[0][1]:.4f}"]
    for (k0, v0), (k1, v1) in zip(ks, ks[1:]):
        if abs(v1 - v0) > 1e-9 and k1 > k0:
            terms.append(f"{v1 - v0:.4f}*clip(({K}-{k0})/{k1 - k0},0,1)")
    return "+".join(terms).replace("+-", "-")


def ov_mb_k(mo, w, h, L):
    """Sub-frame samples for an animated Beat Sync overlay (= ovMbK in the page): from how far its fastest corner moves per frame."""
    from .timeline import MB_KMAX
    worst = 0.0
    for k in range(L + 1):
        v0 = [_kf_val(mo[q], k, d) for q, d in (("dx", 0.0), ("dy", 0.0), ("sc", 1.0), ("rot", 0.0))]
        v1 = [_kf_val(mo[q], k + 1, d) for q, d in (("dx", 0.0), ("dy", 0.0), ("sc", 1.0), ("rot", 0.0))]
        R = 0.5 * _math.hypot(w, h) * max(v0[2], v1[2])
        d = _math.hypot(v1[0] - v0[0], v1[1] - v0[1]) + 0.5 * _math.hypot(w, h) * abs(v1[2] - v0[2]) + abs(v1[3] - v0[3]) * _math.pi / 180 * R
        worst = max(worst, d)
    return max(1, min(MB_KMAX, _math.ceil(worst * OV_MB_A / (max(config.OUTPUT_W, config.OUTPUT_H) / 140.0))))


OV_MB_A = 0.7          # Animation box Motion blur: shutter (part of a frame)


# In front of every turn: a clear margin, so the picture's own border is blended into what is under it (without it, it is a staircase)
TURN_PAD = "pad=iw+4:ih+4:2:2:color=black@0"


def mo_squash(mo, w, h, k0, dk=0.0):
    """Squash and stretch: the element's width and height scaled apart, about its centre, on a canvas big enough for the most it
    stretches (the frame size stays the same, so the turn and the overlay after it are unchanged). -> (filters, w, h)"""
    if not (mo.get("sx") or mo.get("sy")):
        return "", w, h
    mx = max([v for _, v in (mo.get("sx") or [])] + [1.0])
    my = max([v for _, v in (mo.get("sy") or [])] + [1.0])
    PW, PH = int(_math.ceil(w * mx / 2) * 2) + 4, int(_math.ceil(h * my / 2) * 2) + 4
    Kn = f"(on-1+{k0}+{dk:.5f})"                         # (perspective knows its frame count, not the time)
    SX, SY = f"max(0.02,{mo_expr(mo.get('sx'), Kn, 1.0)})", f"max(0.02,{mo_expr(mo.get('sy'), Kn, 1.0)})"
    X0, X1 = f"{PW / 2:.3f}-{PW / 2:.3f}*({SX})", f"{PW / 2:.3f}+{PW / 2:.3f}*({SX})"
    Y0, Y1 = f"{PH / 2:.3f}-{PH / 2:.3f}*({SY})", f"{PH / 2:.3f}+{PH / 2:.3f}*({SY})"
    f = (f",pad={PW}:{PH}:(ow-iw)/2:(oh-ih)/2:color=black@0,"
         f"perspective=x0='{X0}':y0='{Y0}':x1='{X1}':y1='{Y0}':x2='{X0}':y2='{Y1}':x3='{X1}':y3='{Y1}':sense=destination:eval=frame:interpolation=linear")
    return f, PW, PH


def mo_filters(mo, w, h, k0, N, dk=0.0, glide=True):
    """(filters for the element's own RGBA stream w x h, x expression, y expression, enable expression) for an animated element.
    The x / y expressions are the shift of its CENTRE; the caller adds where the centre rests. k0 = frames of it already played."""
    # the frame number comes from the timestamp (streams here tick once per frame from 0): `n` is not safe, overlay counts
    # it from 1 in some FFmpeg builds and from 0 in others
    Kn = f"(floor(t*{FPS}+0.5)+{k0})" if k0 else f"floor(t*{FPS}+0.5)"
    Kv = Kn
    if dk:
        Kn = f"({Kn}+{dk:.5f})"
    f, w, h = mo_squash(mo, w, h, k0, dk)
    if mo["rot"]:
        D = int(_math.ceil(_math.hypot(w, h) / 2) * 2)
        # (turned on premultiplied colour: no fringe on see-through edges)
        f += f",premultiply=inplace=1,{TURN_PAD},rotate=a='({mo_expr(mo['rot'], Kn)})*PI/180':ow={D}:oh={D}:c=black@0:bilinear=1,unpremultiply=inplace=1"
        w, h = D, D
    if mo["sc"]:
        big = max(v for _, v in mo["sc"])
        if glide and big <= 1.6 and w * h * big * big < 1.0e6:       # resized to a fraction of a pixel on a canvas that keeps its size: a slow pulse glides
            fz, w, h = mo_squash({"sx": mo["sc"], "sy": mo["sc"]}, w, h, k0, dk)
            f += ",premultiply=inplace=1" + fz + ",unpremultiply=inplace=1"
        else:                                            # (it grows far beyond its size: a canvas for that would be huge)
            S = mo_expr(mo["sc"], Kn, 1.0)
            f += f",scale=w='max(2,trunc({w}*({S})/2)*2)':h='max(2,trunc({h}*({S})/2)*2)':eval=frame:flags=bicubic"
    for kind, r in (("in", mo["fi"]), ("out", mo["fo"])):
        if not r:
            continue
        a, n = r[0] - k0, r[1]
        if a + n <= 0 and kind == "in":
            continue                                   # (this part starts after the fade-in is over)
        if a < 0:
            n, a = max(1, n + a), 0
        f += f",fade=t={kind}:s={a}:n={n}:alpha=1"
    en = f"between({Kv},{mo['vis'][0]},{mo['vis'][1]})"
    return f, mo_expr(mo["dx"], Kn), mo_expr(mo["dy"], Kn), en


def parse_off(o):
    """Where the picture sits inside its frame: [x, y], each -1..1 of the room it has (0 = centred). None when centred."""
    try:
        x, y = (min(1.0, max(-1.0, float(v) / 100.0)) for v in list(o)[:2])
    except Exception:
        return None
    return (x, y) if abs(x) > 1e-4 or abs(y) > 1e-4 else None


def _kf_val(ks, k, d=0.0):
    """The value of mo_expr()'s keyframe list at frame k (same piecewise-linear rule, held at both ends)."""
    if not ks:
        return d
    if k <= ks[0][0]:
        return ks[0][1]
    for (k0, v0), (k1, v1) in zip(ks, ks[1:]):
        if k <= k1:
            return v0 + (v1 - v0) * ((k - k0) / (k1 - k0) if k1 > k0 else 1.0)
    return ks[-1][1]


def bs_free_picture(s, L, src, ref, dk=0.0):
    """A Beat Sync cut that moves (Effect Controls keyframes, Animation, Record Motion, Pan & Hold): its picture is the WHOLE
    clip at its fill size, times the Transform zoom, and the move is applied to that. Moving or zooming it shows the rest of the
    clip, never a frame-sized cut-out of it with black round it. Same maths as the preview (drawMain with FREEPIC):
      element = clip scaled to its fill size, scaled by the zoom Z (and the cut's own scale), turned, centred at
      frame centre + motion shift + (motion scale x turn) of the zoom / pan offset  c0 = -(Z-1)*W*pan/2 + Z*fill offset.
    -> list of filter chains ending in [ref] (W x H, yuv420p, L frames)."""
    W, H = config.OUTPUT_W, config.OUTPUT_H
    clip, mo = s["clip"], s["mo"]
    mw, mh = max(2, int(clip.get("width") or W)), max(2, int(clip.get("height") or H))
    fill = s.get("fill") or "crop"
    if fill == "stretch":
        cw, ch = float(W), float(H)
    else:
        k = max(W / mw, H / mh) if fill == "crop" else min(W / mw, H / mh)
        cw, ch = mw * k, mh * k
    ox, oy = s.get("off") or (0.0, 0.0)
    bx, by = ox * abs(cw - W) / 2, oy * abs(ch - H) / 2
    tf = s.get("tf")
    z0 = z1 = 1.0
    ax = ay = 1.0
    px = py = 0.0
    if tf and (abs(tf["zoom"] - 1) > 0.001 or abs(tf.get("zx", 1) - 1) > 0.001 or abs(tf.get("zy", 1) - 1) > 0.001 or tf["kb"]):
        zx, zy = (tf["zoom"], tf["zoom"]) if tf.get("lock", True) else (tf.get("zx", 1.0), tf.get("zy", 1.0))
        zm = min(zx, zy)
        ax, ay = zx / zm, zy / zm
        z0 = z1 = zm
        if tf["kb"]:
            if tf["dir"] == "in":
                z1 = z0 * (1 + tf["amt"])
            else:
                z0 = z0 * (1 + tf["amt"])
        px, py = tf["x"], tf["y"]
    k0 = s.get("kof", 0)
    Kn = f"(floor(t*{FPS}+0.5)+{k0})" if k0 else f"floor(t*{FPS}+0.5)"
    Kl = f"floor(t*{FPS}+0.5)"
    Kv = Kn                                              # (whether it shows: by the frame itself, never by a sub-frame moment)
    if dk:                                               # a sub-frame moment (motion blur): the move is read between frames
        Kn, Kl = f"({Kn}+{dk:.5f})", f"({Kl}+{dk:.5f})"
    Zexp = f"({z0:.5f}+({z1 - z0:.5f})*clip({Kl}/{max(1, L - 1)},0,1))" if abs(z1 - z0) > 1e-6 else f"{z0:.5f}"
    zf = lambda kk: z0 + (z1 - z0) * min(1.0, max(0.0, kk / max(1, L - 1)))
    # how much of the picture can ever be on screen: crop the (possibly huge, zoomed) picture to that, centred, so its centre stays put
    R = _math.hypot(W, H) / 2
    rv, smin_x, smin_y = 0.0, 1e9, 1e9
    for kk in range(0, L, max(1, L // 240)):
        kg = kk + k0
        ms = _kf_val(mo["sc"], kg, 1.0)
        rot = _math.radians(_kf_val(mo["rot"], kg, 0.0))
        Z = zf(kk)
        c0x, c0y = -(Z * ax - 1) * W * px / 2 + Z * ax * bx, -(Z * ay - 1) * H * py / 2 + Z * ay * by
        dx = _kf_val(mo["dx"], kg) + ms * (_math.cos(rot) * c0x - _math.sin(rot) * c0y)
        dy = _kf_val(mo["dy"], kg) + ms * (_math.sin(rot) * c0x + _math.cos(rot) * c0y)
        rv = max(rv, R + _math.hypot(dx, dy))
        smin_x, smin_y = min(smin_x, Z * ax * ms), min(smin_y, Z * ay * ms)
    cwi, chi = max(2, round(cw / 2) * 2), max(2, round(ch / 2) * 2)
    crw = min(cwi, max(2, int(_math.ceil(2 * rv / max(smin_x, 1e-3) / 2 + 2) * 2)))
    crh = min(chi, max(2, int(_math.ceil(2 * rv / max(smin_y, 1e-3) / 2 + 2) * 2)))
    f = src + f",{SQUARE_PX},scale={cwi}:{chi}:flags=bicubic,setsar=1"
    if crw < cwi or crh < chi:
        f += f",crop={crw}:{crh}:{(cwi - crw) // 2}:{(chi - crh) // 2}"
    f += f",setsar=1,tpad=stop_mode=clone:stop_duration=2,trim=end_frame={L},setpts=PTS-STARTPTS,format=rgba,settb=1/{FPS},setpts=N"
    w, h = crw, crh
    fq, w, h = mo_squash(mo, w, h, k0, dk)
    f += fq
    if mo["rot"]:
        D = int(_math.ceil(_math.hypot(w, h) / 2) * 2)
        f += f",premultiply=inplace=1,{TURN_PAD},rotate=a='({mo_expr(mo['rot'], Kn)})*PI/180':ow={D}:oh={D}:c=black@0:bilinear=1,unpremultiply=inplace=1"
        w = h = D
    MS = mo_expr(mo["sc"], Kn, 1.0)
    SX, SY = f"({Zexp})*{ax:.5f}*({MS})", f"({Zexp})*{ay:.5f}*({MS})"
    if mo["sc"] or abs(z1 - z0) > 1e-6 or abs(z0 * ax - 1) > 1e-4 or abs(z0 * ay - 1) > 1e-4:
        f += f",scale=w='max(2,trunc({w}*({SX})/2)*2)':h='max(2,trunc({h}*({SY})/2)*2)':eval=frame:flags=bicubic"
    for kind, r in (("in", mo["fi"]), ("out", mo["fo"])):
        if not r:
            continue
        a, n = r[0] - k0, r[1]
        if a + n <= 0 and kind == "in":
            continue
        if a < 0:
            n, a = max(1, n + a), 0
        f += f",fade=t={kind}:s={a}:n={n}:alpha=1"
    en = f"between({Kv},{mo['vis'][0]},{mo['vis'][1]})"
    RO = f"(({mo_expr(mo['rot'], Kn)})*PI/180)" if mo["rot"] else "0"
    C0X = f"(-(({Zexp})*{ax:.5f}-1)*{W * px / 2:.4f}+({Zexp})*{ax * bx:.4f})*({mo_expr(mo.get('sx'), Kn, 1.0)})"
    C0Y = f"(-(({Zexp})*{ay:.5f}-1)*{H * py / 2:.4f}+({Zexp})*{ay * by:.4f})*({mo_expr(mo.get('sy'), Kn, 1.0)})"
    X = f"{W // 2}+({mo_expr(mo['dx'], Kn)})+({MS})*(cos({RO})*{C0X}-sin({RO})*{C0Y})-overlay_w/2"
    Y = f"{H // 2}+({mo_expr(mo['dy'], Kn)})+({MS})*(sin({RO})*{C0X}+cos({RO})*{C0Y})-overlay_h/2"
    return [f + f"[mv{ref}]",
            f"color=c=black:s={W}x{H}:r={FPS}:d={L / FPS + 1:.4f},trim=end_frame={L},settb=1/{FPS},setpts=N[mb{ref}]",
            f"[mb{ref}][mv{ref}]overlay=x='{X}':y='{Y}':enable='{en}':eof_action=pass:format=auto,format=yuv420p[mo{ref}]"]


def fill_filter(mode, w, h, off=None):
    """Stretch = both axes forced to exactly w x h (aspect ignored); Crop = fill + trim; Fit = whole picture + bars.
    Every mode first turns the clip into square pixels and ends on setsar=1.
    off = (x, y) in -1..1: Crop slides the crop window through the part that hangs over (picture right = +x),
    Fit moves the picture inside its bars. Never shows more black than the centred picture does."""
    ox, oy = off or (0.0, 0.0)
    if mode == "stretch":
        core = f"scale={w}:{h}:force_original_aspect_ratio=disable:flags=bicubic"
    elif mode == "fit":
        core = (f"scale={w}:{h}:force_original_aspect_ratio=decrease:flags=bicubic,"
                f"pad={w}:{h}:(ow-iw)/2*{1 + ox:.5f}:(oh-ih)/2*{1 + oy:.5f}:color=black" if off else
                f"scale={w}:{h}:force_original_aspect_ratio=decrease:flags=bicubic,"
                f"pad={w}:{h}:(ow-iw)/2:(oh-ih)/2:color=black")
    else:
        core = (f"scale={w}:{h}:force_original_aspect_ratio=increase:flags=bicubic,"
                + (f"crop={w}:{h}:(iw-{w})/2*{1 - ox:.5f}:(ih-{h})/2*{1 - oy:.5f}" if off else f"crop={w}:{h}"))
    return f"{SQUARE_PX},{core},setsar=1"


FILL_FILTERS = {k: fill_filter(k, config.OUTPUT_W, config.OUTPUT_H) for k in ("stretch", "crop", "fit")}
PANE_GAP = 6                                   # Triptych: 3 panes of 636 px with 6 px black gaps
TRI_FITS = ("gaps", "sides", "all", "custom")  # equal thirds with gaps / sides stretch / 3 x 640 / your own widths


def tri_geometry(fit, centre_clip, custom=None):
    """(left, centre, right) pane widths + gap for a triptych layout."""
    if fit == "custom" and custom:
        a = round(config.OUTPUT_W * custom[0] / 100 / 2) * 2
        b = round(config.OUTPUT_W * custom[1] / 100 / 2) * 2
        return (a, b, config.OUTPUT_W - a - b), 0
    if fit == "all":
        a = round(config.OUTPUT_W / 3 / 2) * 2
        return (a, config.OUTPUT_W - 2 * a, a), 0
    if fit == "sides" and centre_clip and centre_clip.get("width") and centre_clip.get("height"):
        cw = round(config.OUTPUT_H * centre_clip["width"] / centre_clip["height"] / 4) * 4   # its own shape at full height
        cw = max(round(config.OUTPUT_W * 0.1875 / 4) * 4, min(round(config.OUTPUT_W * 0.8125 / 4) * 4, cw))
        side = (config.OUTPUT_W - cw) // 2
        return (side, cw, config.OUTPUT_W - cw - side), 0
    pw = (config.OUTPUT_W - 2 * PANE_GAP) // 3 // 2 * 2                 # even pane widths; the centre takes the odd pixels
    return (pw, config.OUTPUT_W - 2 * PANE_GAP - 2 * pw, pw), PANE_GAP
DUO_FITS = ("gaps", "all")                     # Duo: thin gap between the two panes / no gap


def duo_geometry(left_pct, gap_on):
    """(left, right) pane widths + gap for a Duo layout (left_pct = left pane share, 20-80 %)."""
    gap = PANE_GAP if gap_on else 0
    a = round((config.OUTPUT_W - gap) * left_pct / 100 / 2) * 2
    return (a, config.OUTPUT_W - gap - a), gap


def split_geometry(top_pct):
    """(top, bottom) pane heights for the 9:16 Split layout (top share 20-80 %)."""
    a = round(config.OUTPUT_H * top_pct / 100 / 2) * 2
    return (a, config.OUTPUT_H - a), 0


# ---------------------------------------------------------------------------- Cards & Frames (Beat Sync)
CARD_SHAPES = ("rect", "circle", "heart", "polaroid")
CARD_ASPECTS = {"square": 1.0, "portrait": 4 / 5, "tall": 9 / 16, "wide": 16 / 9}
CARD_BGS = ("blur", "dim", "black", "color")


def parse_card(c):
    """A cut shown as a card (one card per pane for Duo / Triptych / Split): shape, size, place, tilt, border, shadow, background."""
    if not isinstance(c, dict) or not c.get("on"):
        return None
    col = lambda v, d: v if isinstance(v, str) and re.fullmatch(r"#[0-9a-fA-F]{6}", v) else d
    return {"shape": c.get("shape") if c.get("shape") in CARD_SHAPES else "rect",
            "aspect": c.get("aspect") if c.get("aspect") in CARD_ASPECTS or c.get("aspect") == "pic" else "pic",
            "size": _fnum(c.get("size"), 60, 1, 400), "x": _fnum(c.get("x"), config.OUTPUT_W / 2, -config.OUTPUT_W, 2 * config.OUTPUT_W),
            "y": _fnum(c.get("y"), config.OUTPUT_H / 2, -config.OUTPUT_H, 2 * config.OUTPUT_H), "tilt": _fnum(c.get("tilt"), 0, -45, 45),
            "rad": _fnum(c.get("rad"), 4, 0, 50), "bw": _fnum(c.get("bw"), 3, 0, 20), "bcol": col(c.get("bcol"), "#ffffff"),
            "so": _fnum(c.get("so"), 55, 0, 100), "sb": _fnum(c.get("sb"), 30, 0, 120), "sd": _fnum(c.get("sd"), 18, 0, 200),
            "sa": _fnum(c.get("sa"), 90, 0, 360), "sc": col(c.get("sc"), "#000000"),
            "bg": c.get("bg") if c.get("bg") in CARD_BGS else "blur", "bgcol": col(c.get("bgcol"), "#101018"),
            "gap": _fnum(c.get("gap"), 3, 0, 15), "q3": parse_q3(c.get("q3")), "free": bool(c.get("free")),
            "pz": _fnum(c.get("pz"), 100, 100, 400), "px": _fnum(c.get("px"), 0, -100, 100), "py": _fnum(c.get("py"), 0, -100, 100)}


C3D_PAD = 4                                # (3D Layers: a see-through rim round each card, so the perspective never smears its edge)


def parse_q3(q):
    """3D Layers: the corners of every card (and its shadow) per frame, worked out by the page: keyframes [[frame, px], ...] x 8 each."""
    if not isinstance(q, dict) or not isinstance(q.get("cards"), list):
        return None

    def keys(v):
        out = []
        for e in (v if isinstance(v, list) else [])[:4000]:
            try:
                out.append((max(0, int(e[0])), float(e[1])))
            except (TypeError, ValueError, IndexError):
                continue
        return sorted(dict(out).items()) or [(0, 0.0)]
    cards = []
    for c in q["cards"][:3]:
        if not isinstance(c, dict) or not isinstance(c.get("c"), list) or len(c["c"]) != 8 or not isinstance(c.get("s"), list) or len(c["s"]) != 8:
            return None
        cards.append({"a": int(_fnum(c.get("a"), 0, 0, 10 ** 6)), "c": [keys(v) for v in c["c"]], "s": [keys(v) for v in c["s"]]})
    order = [int(j) for j in (q.get("order") or []) if isinstance(j, (int, float)) and 0 <= int(j) < len(cards)]
    if sorted(order) != list(range(len(cards))):
        order = list(range(len(cards)))
    return {"cards": cards, "order": order} if cards else None


def card_layout(cd, n, vert, aspects, OW=None, OH=None):
    """Where the cards go (output px): the same sums as cardLayout() in the page.
    -> {cw, ch, bw, bwb, iw, ih, P, UW, UH, cards: [(left, top)] relative to the unit, gx, gy}"""
    OW, OH = OW or config.OUTPUT_W, OH or config.OUTPUT_H
    a = aspects[0] if cd["aspect"] == "pic" else CARD_ASPECTS[cd["aspect"]]
    if cd["shape"] in ("circle", "heart") and cd["aspect"] == "pic":
        a = 1.0
    G = round(OW * cd["gap"] / 100) if n > 1 else 0
    if vert:
        ch = max(8, round((OH * cd["size"] / 100 - G * (n - 1)) / n / 2) * 2)
        cw = max(8, round(ch * a / 2) * 2)
        gw, gh = cw, n * ch + (n - 1) * G
    else:
        cw = max(8, round((OW * cd["size"] / 100 - G * (n - 1)) / n / 2) * 2)
        ch = max(8, round(cw / a / 2) * 2)
        gw, gh = n * cw + (n - 1) * G, ch
    m = min(cw, ch)
    bw = round(m * cd["bw"] / 100)
    if cd["shape"] == "polaroid":
        bw = max(bw, round(m * 0.04))
    bwb = round(bw * 3.6) if cd["shape"] == "polaroid" else bw
    iw, ih = max(2, cw - 2 * bw), max(2, ch - bw - bwb)
    pad = int(_math.ceil(cd["sb"] * 1.5 + 4)) if cd["so"] > 0 else 0
    P = int(_math.ceil((pad + cd["sd"]) / 2) * 2)
    cards = [(P, P + k * (ch + G)) if vert else (P + k * (cw + G), P) for k in range(n)]
    return {"cw": cw, "ch": ch, "bw": bw, "bwb": bwb, "iw": iw, "ih": ih, "pad": pad, "P": P, "UW": gw + 2 * P, "UH": gh + 2 * P,
            "cards": cards, "gx": cd["x"], "gy": cd["y"]}


def _card_shape(w, h, shape, rad, K=2):
    """The card's outline as an L mask (w x h), drawn at K x and shrunk (smooth edges)."""
    from PIL import Image, ImageDraw
    im = Image.new("L", (w * K, h * K), 0)
    d = ImageDraw.Draw(im)
    if shape == "circle":
        d.ellipse([0, 0, w * K - 1, h * K - 1], fill=255)
    elif shape == "heart":
        pts = []
        for i in range(240):
            t = i / 240 * 2 * _math.pi
            x = 16 * _math.sin(t) ** 3
            y = -(13 * _math.cos(t) - 5 * _math.cos(2 * t) - 2 * _math.cos(3 * t) - _math.cos(4 * t))
            pts.append(((x + 17) / 34 * w * K, (y + 17.5) / 33 * h * K))
        d.polygon(pts, fill=255)
    else:
        r = max(0.0, rad) * K
        if r > 0.5:
            d.rounded_rectangle([0, 0, w * K - 1, h * K - 1], radius=r, fill=255)
        else:
            d.rectangle([0, 0, w * K - 1, h * K - 1], fill=255)
    return im.resize((w, h), Image.LANCZOS)


def card_art(cd, lay):
    """(frame png, inner mask png, shadow png or None): made once per look and size, kept in the cache.
    The page shows the same files (/api/card/<part>)."""
    from .effects import FX2_TEX
    import hashlib
    from PIL import Image, ImageFilter
    cw, ch, bw, bwb, iw, ih, pad = lay["cw"], lay["ch"], lay["bw"], lay["bwb"], lay["iw"], lay["ih"], lay["pad"]
    shape = cd["shape"]
    r = cd["rad"] / 100 * min(cw, ch) if shape in ("rect", "polaroid") else 0
    sig = json.dumps([shape, cw, ch, bw, bwb, round(r, 2), cd["bcol"], cd["so"], cd["sb"], cd["sc"], 3])
    h = hashlib.md5(sig.encode()).hexdigest()[:16]
    os.makedirs(FX2_TEX, exist_ok=True)
    fp, mp, sp = (os.path.join(FX2_TEX, f"card_{h}_{k}.png") for k in ("f", "m", "s"))
    if not os.path.exists(fp):
        outer = _card_shape(cw, ch, shape, r)
        col = tuple(int(cd["bcol"][i:i + 2], 16) for i in (1, 3, 5))
        fr = Image.new("RGBA", (cw, ch), col + (0,))
        fr.putalpha(outer)
        fr.save(fp)
        if shape == "heart" or shape == "circle":
            inner = _card_shape(iw, ih, shape, 0)
        else:
            inner = _card_shape(iw, ih, "rect", max(0.0, r - bw))
        inner.save(mp)
        ia = Image.new("RGBA", inner.size, (255, 255, 255, 0))
        ia.putalpha(inner)
        ia.save(mp.replace("_m.png", "_ma.png"))          # (the page masks with the alpha channel)
        if cd["so"] > 0:
            sh = Image.new("L", (cw + 2 * pad, ch + 2 * pad), 0)
            sh.paste(outer, (pad, pad))
            if cd["sb"] > 0.3:
                sh = sh.filter(ImageFilter.GaussianBlur(cd["sb"] / 2))
            sh = sh.point(lambda v: round(v * cd["so"] / 100))
            sc = tuple(int(cd["sc"][i:i + 2], 16) for i in (1, 3, 5))
            sim = Image.new("RGBA", sh.size, sc + (0,))
            sim.putalpha(sh)
            sim.save(sp)
    return fp, mp, (sp if cd["so"] > 0 else None)


def card_plate(cd, lay):
    """Shadow + frame of ONE card as a single picture (UW x UH): what a free card's own picture is laid on."""
    from PIL import Image
    fp, mp, sp = card_art(cd, lay)
    lx, ly = lay["cards"][0]
    dx, dy = cd["sd"] * _math.cos(_math.radians(cd["sa"])), cd["sd"] * _math.sin(_math.radians(cd["sa"]))
    p = fp.replace("_f.png", f"_p{lay['UW']}x{lay['UH']}_{round(lx + dx - lay['pad'])}_{round(ly + dy - lay['pad'])}.png")
    if not os.path.exists(p):
        im = Image.new("RGBA", (lay["UW"], lay["UH"]), (0, 0, 0, 0))
        for f, pos in ((sp, (round(lx + dx - lay["pad"]), round(ly + dy - lay["pad"]))), (fp, (lx, ly))):
            if f:
                t = Image.new("RGBA", im.size, (0, 0, 0, 0))
                with Image.open(f) as g:
                    t.paste(g.convert("RGBA"), pos)
                im = Image.alpha_composite(im, t)
        im.save(p)
    return p, mp


def loop_from(path, t, L, sp=1.0):
    """A looping clip read from second t at speed sp: (input arguments, frame picking) - output frame k shows the picture that is on screen at t + k * sp / FPS.
    Read from a little earlier and 1 ms generous, like the cuts: some files round their times to the millisecond, and a clip and its cut-out must never be a frame apart."""
    pre = min(0.25, max(0.0, t))
    off = pre + 0.001
    shift = f"setpts=PTS-{off:.6f}/TB" if abs(sp - 1) < 1e-6 else f"setpts=(PTS-{off:.6f}/TB)/{sp:.6f}"
    return (["-stream_loop", "-1", "-ss", f"{t - pre:.6f}", "-t", f"{(L / FPS + 0.5) * sp + pre + 1:.4f}", "-i", os.path.basename(path)],
            f"{shift},fps={FPS}:round=up,trim=start=0,setpts=PTS-STARTPTS,trim=end_frame={L + 1}")


def ov_turned(w, h, tilt):
    """The size of a w x h picture turned by tilt degrees (= ovTurned in the page)."""
    if abs(tilt) < 0.01:
        return w, h
    a = _math.radians(tilt)
    c, n = abs(_math.cos(a)), abs(_math.sin(a))
    return int(_math.ceil((w * c + h * n) / 2 + 1) * 2), int(_math.ceil((w * n + h * c) / 2 + 1) * 2)


def card_spec(q):
    """A card look from the page's query string (for /api/card)."""
    try:
        return parse_card(dict(json.loads(q), on=True))
    except Exception:
        return None


def parse_co(c):
    """Cut-out / Silhouette Animator: the subject (the cut's background-removal matte) on its own layer, moved by the cut's Animation."""
    if not isinstance(c, dict) or not c.get("on"):
        return None
    col = lambda v, d: v if isinstance(v, str) and re.fullmatch(r"#[0-9a-fA-F]{6}", v) else d
    return {"edge": c.get("edge") if c.get("edge") in ("outline", "splatter") else None, "ecol": col(c.get("ecol"), "#ffffff"), "ew": _fnum(c.get("ew"), 16, 2, 120),
            "eseed": int(_fnum(c.get("eseed"), 1, 0, 9999)),
            "look": "sil" if c.get("look") == "sil" else "cut", "col": col(c.get("col"), "#000000"), "gs": _fnum(c.get("gs"), 0, 0, 80),
            "gcol": col(c.get("gcol"), "#ffffff"), "behind": c.get("behind") if c.get("behind") in ("blur", "dim", "black", "color", "shot") else "blur",
            "bcol": col(c.get("bcol"), "#ffffff"), "rv": int(_fnum(c.get("rv"), -1, -1, 10 ** 6))}


CO_EDGE_T = 40


def co_noise_png(w, h, seed):
    """The splatter's blotchy noise at a quarter of the output size (= coNoise in the page), as a grey PNG."""
    import numpy as np
    from PIL import Image
    p = os.path.join(WORK_DIR, f"conoise_{w}x{h}_{seed}.png")
    if os.path.exists(p):
        return p
    os.makedirs(WORK_DIR, exist_ok=True)
    c = 5
    gw, gh = -(-w // c) + 2, -(-h // c) + 2
    jj, ii = np.mgrid[0:gh, 0:gw].astype(np.float64)
    r = np.sin(ii * 12.9898 + jj * 78.233 + seed * 1.7) * 43758.5453
    G = r - np.floor(r)
    y, x = np.mgrid[0:h, 0:w].astype(np.float64)
    fx, fy = x / c, y / c
    i, j = np.floor(fx).astype(int), np.floor(fy).astype(int)
    tx, ty = fx - i, fy - j
    n = (G[j, i] * (1 - tx) + G[j, i + 1] * tx) * (1 - ty) + (G[j + 1, i] * (1 - tx) + G[j + 1, i + 1] * tx) * ty
    v = np.clip(np.round((n - 0.5) * 2.2 * 255 + 128), 0, 255).astype(np.uint8)
    Image.fromarray(v, "L").save(p)
    return p


def co_edge(cur, co, L, inputs, n_in, chains, key):
    """The cut-out with its outline / splatter edge under it -> new label."""
    tb = f"settb=1/{FPS},setpts=N"
    w, h = max(2, round(config.OUTPUT_W / 4)), max(2, round(config.OUTPUT_H / 4))
    chains.append(f"{cur}split[{key}s][{key}c]")
    chains.append(f"[{key}s]alphaextract,scale={w}:{h}:flags=area,gblur=sigma={max(0.5, co['ew'] / 4 * 0.9):.3f},format=gray,{tb}[{key}b]")
    if co["edge"] == "splatter":
        inputs.extend(["-loop", "1", "-framerate", str(FPS), "-t", f"{L / FPS + 1:.4f}", "-i", co_noise_png(w, h, co["eseed"])])
        ni = n_in[0]
        n_in[0] += 1
        chains.append(f"[{ni}:v]format=gray,trim=end_frame={L},{tb}[{key}n]")
        chains.append(f"[{key}b][{key}n]blend=all_expr='if(gt(A*B/255,{CO_EDGE_T}),255,0)',format=gray[{key}e]")
    else:
        chains.append(f"[{key}b]lut=y='if(gt(val,10),255,0)'[{key}e]")
    chains.append(f"[{key}e]scale={config.OUTPUT_W}:{config.OUTPUT_H}:flags=bilinear,{tb}[{key}E]")
    chains.append(f"color=c=0x{co['ecol'][1:]}:s={config.OUTPUT_W}x{config.OUTPUT_H}:r={FPS}:d={L / FPS + 1:.4f},trim=end_frame={L},format=rgba,{tb}[{key}k]")
    chains.append(f"[{key}k][{key}E]alphamerge,{tb}[{key}l]")
    chains.append(f"[{key}l][{key}c]overlay=format=auto,{tb}[{key}o]")
    return f"[{key}o]"


def pane_geometry(s):
    if s.get("layout") == "split":
        return split_geometry(s.get("splitH", 50.0))
    if s.get("layout") == "duo":
        return duo_geometry(s.get("duoW", 50.0), s.get("duoFit", "gaps") == "gaps")
    return tri_geometry(s.get("triFit", "gaps"), (s["panes"][1] or {}).get("clip"), s.get("triW"))


def parse_topt(o):
    """Blur flash, as measured from a reference (or set by hand): how hard it blurs, how white it goes, how far it pushes in,
    how far it twists, and whether the picture mirrors at the peak."""
    o = o if isinstance(o, dict) else {}
    return {"blur": _fnum(o.get("blur"), 100, 0, 200) / 100, "white": _fnum(o.get("white"), 100, 0, 100) / 100,
            "zoom": _fnum(o.get("zoom"), 22, 0, 80) / 100, "spin": _fnum(o.get("spin"), 0, -90, 90),
            "mirror": o.get("mirror") if o.get("mirror") in ("v", "h") else None, "smear": bool(o.get("smear"))}


BFLASH_ZOOM = 0.22                         # Blur flash: how far the picture pushes in at the peak (the page uses the same number)


OV_SHADOW_PAD, OV_SHADOW_SIGMA, OV_SHADOW_DX, OV_SHADOW_DY = 80, 22.0, 26, 30     # floating-layer drop shadow (px at 1920 wide; the page uses the same)


def bflash_white(k, T):
    """Blur flash: how white frame k of T is (0-1): up to full white at the cut, back down after it."""
    N = T / 2
    return k / N if k < N else 1 - (k - N) / N


def bflash_sigma(k, T):
    """Blur flash: blur (px at 1920 wide) on frame k of T - a peak in the middle. The page uses the same curve."""
    q = 1 - abs((k + 0.5) / T * 2 - 1)
    return 46 * q * q


MULTI = ("tri", "duo", "split")
SLIDES = {}                               # (slides, spin and zoom are camera moves now: see CAM_BASE)
MOTION = ()
XFADE = dict(slowmo="fade", slowin="fade", slowout="fade",   # types that overlap two clips
             circle="circleopen", circlep="circleopen", circlez="circleopen", circlepz="circleopen", pixel="pixelize",
             starp="fade", starz="fade", starpz="fade", diamondp="fade", diamondz="fade", diamondpz="fade",
             fade="fade", dip="fadeblack", flashw="fadewhite", bflash="fadewhite", wipel="smoothleft", wiper="smoothright",   # plain xfade looks
             cube="fade", flip="fade", squeeze="fade", radial="fade", star="fade", diamond="fade", mgspark="fade", mgstar="fade", mgleak="fade",
             mslam="fade", mlines="fade", mimpact="fade", **{t: "fade" for t in ("xpin", "xblinds", "xslices", "xmosaic", "xtorn", "xink", "xsplit", "xbox", "xred", "xneg", "xhalf", "xbloom", "xrgb", "xliquid",
                                                           "xshatter", "xswing", "xtwirl", "xthru", "xwin")})   # (built by tr3_graph)
# Camera moves: a hard cut ON the beat, the outgoing shot speeds into the move and the incoming one comes out of it
# (the way Zoom Punch Sync works), each frame motion-blurred by averaging sub-frame positions. A trailing "p" = Punch.
CAM_BASE = ("zoomin", "zoomout", "left", "right", "up", "down", "spin", "vig")
SHAPE_BASE = ("circle", "star", "diamond")   # shape reveals; "p" = Punch (snappy reveal, the new shot lands), "z" = Zoom (push through)
CAM_TYPES = tuple(b + x for b in CAM_BASE for x in ("", "p"))
POST_ONLY = ("glitch", "punch", "zsync") + CAM_TYPES  # hard cut + effect frames around the cut
PUNCH_ZOOM = 0.10                         # Zoom Punch (CapCut style): 100% -> 110% into the cut, back out after it
FLICKER_ALPHA = (0.85, 0.55, 0.25)        # Brightness Flicker thump: white on the beat frame and the 2 after
FADE_ALPHA = {-2: 0.25, -1: 0.6, 0: 0.9, 1: 0.6, 2: 0.3, 3: 0.1}   # Fade Out thump: soft dip to black around the beat


TRX = ("xpin", "xblinds", "xslices", "xmosaic", "xtorn", "xink", "xsplit", "xbox", "xred", "xneg", "xhalf", "xbloom", "xrgb", "xliquid",
       "xshatter", "xswing", "xtwirl", "xthru", "xwin")   # Transitions library (CapCut-style)
TR3 = ("cube", "flip", "squeeze", "radial", "star", "diamond", "mgspark", "mgstar", "mgleak", "mslam", "mlines", "mimpact") + TRX   # 3D / shape / motion-graphic / manga / library transitions
MLINES_N = 72                             # Speed Lines: wedges round the centre (the page uses the same numbers)
TR3_PERSP = 2.4                           # camera distance of the 3D ones, in picture widths (the page uses the same)
TR3_STAR_K = 0.5                          # star: inner corner radius / tip radius
TR3_SPARK = ((8, 0.55, 0.0, 0.030), (13, 0.85, 0.7, 0.022), (21, 1.15, 1.9, 0.016))   # sparkle rings: how many, how fast, turned by, dot size


def tr_parse(typ):
    """'leftp' -> ('left', True, False); 'starpz' -> ('star', True, True); anything else -> (typ, False, False). Same as trParse() in the page."""
    t = typ or "none"
    for b in sorted(CAM_BASE + SHAPE_BASE, key=len, reverse=True):
        if t.startswith(b):
            r = t[len(b):]
            if r in ("", "p") or (b in SHAPE_BASE and r in ("z", "pz")):
                return b, "p" in r, "z" in r
    return t, False, False


CAM_SHUTTER = 0.6     # how much of each frame's move is smeared into it (0.5 = a film camera)
CAM_KMAX = 12         # most sub-frame samples per frame


def cam_prog(punch, side, x, num=True):
    """How far the move has got: side 'out' 0 -> 1 into the cut, 'in' 1 -> 0 after it (fastest right at the cut).
    Punch: cubic (a slam). Otherwise a sine glide."""
    if num:
        x = min(1.0, max(0.0, x))
        if punch:
            return x ** 3 if side == "out" else (1 - x) ** 3
        return 1 - _math.cos(x * _math.pi / 2) if side == "out" else 1 - _math.sin(x * _math.pi / 2)
    if punch:
        return f"pow({x},3)" if side == "out" else f"pow(1-{x},3)"
    return f"(1-cos({x}*PI/2))" if side == "out" else f"(1-sin({x}*PI/2))"


def cam_motion(base, punch, zoom, side, x, num=True):
    """The move of one side of a camera transition at position x (0..1 through its window): scale, shift (fraction of the
    picture size), turn (radians, clockwise). x is a number, or an FFmpeg expression when num=False. The page: camVals()."""
    o = side == "out"
    if base in SHAPE_BASE:                                  # shape reveals: the old shot pushes in, the new one lands inside the shape
        za, zb, pw = (0.6, 0.8, 3) if (punch and zoom) else (0.5, 0.5, 2) if zoom else (0.12, 0.35, 3)
        if num:
            x = min(1.0, max(0.0, x))
            return (1 + za * x ** pw if o else 1 + zb * (1 - x) ** pw), 0.0, 0.0, 0.0
        return (f"(1+{za}*pow({x},{pw}))" if o else f"(1+{zb}*pow(1-{x},{pw}))"), "0", "0", "0"
    P = cam_prog(punch, side, x, num)
    if num:
        mul = lambda k, v: k * v
        add1 = lambda v: 1 + v
        inv = lambda v: 1 / v
    else:
        mul = lambda k, v: f"({k:.6f}*{v})"
        add1 = lambda v: f"(1+{v})"
        inv = lambda v: f"(1/{v})"
    zero = 0.0 if num else "0"
    s, tx, ty, r = (1.0 if num else "1"), zero, zero, zero
    if base == "zoomin":                                     # into the old shot, the new one grows out of a small mirrored picture
        A = 1.0 if punch else 0.5
        s = add1(mul(A, P)) if o else inv(add1(mul(A, P)))
    elif base == "zoomout":
        A = 1.0 if punch else 0.5
        s = inv(add1(mul(A, P))) if o else add1(mul(A, P))
    elif base in ("left", "right", "up", "down"):           # whip pan: both shots travel the same way, mirrored edges fill in
        D, k = (0.5, 0.12) if punch else (0.4, 0.04)
        sg = (-1 if base in ("left", "up") else 1) * (1 if o else -1)
        m = mul(sg * D, P)
        if base in ("left", "right"):
            tx = m
        else:
            ty = m
        s = add1(mul(k, P))
    elif base == "spin":
        th = _math.pi / 2 if punch else _math.pi / 3
        s = add1(mul(0.3 if punch else 0.2, P))
        r = mul(th if o else -th, P)
    elif base == "vig":                                      # the edges close in to dark while the shot pushes in
        s = add1(mul(0.35 if punch else 0.15, P))
    elif base in ("zsync", "punch"):                         # (Timeline) Zoom Punch Sync: 100% -> 200% into the cut, 200% -> 100% after it
        P = cam_prog(True, side, x, num)                     #            Zoom Punch: the same, to 110%
        s = add1(mul(1.0 if base == "zsync" else 0.1, P))
    return s, tx, ty, r


def cam_k(base, punch, zoom, side, n, W, H):
    """Sub-frame samples for one window: enough that the copies of the fastest-moving corner sit ~1/140 of the picture apart."""
    worst = 0.0
    sides = ("out", "in") if side is None else (side,)
    for sd in sides:
        for j in range(n):
            a, b = (j / n, (j + 1) / n)
            m0 = cam_motion(base, punch, zoom, sd, a)
            m1 = cam_motion(base, punch, zoom, sd, b)
            for cx, cy in ((W / 2, H / 2), (-W / 2, H / 2)):
                p = []
                for s_, tx, ty, r in (m0, m1):
                    c, si = _math.cos(r), _math.sin(r)
                    p.append((s_ * (c * cx - si * cy) + tx * W, s_ * (si * cx + c * cy) + ty * H))
                worst = max(worst, _math.hypot(p[1][0] - p[0][0], p[1][1] - p[0][1]))
    return max(1, min(CAM_KMAX, _math.ceil(worst * CAM_SHUTTER / (max(W, H) / 140))))


def cam_offsets(side, K):
    """Where in its frame each sample sits (0 = the start of the frame's slot, 1 = its end). The frame itself shows the
    sharp position at the cut end of the move; the smear trails back over CAM_SHUTTER of the frame."""
    if K <= 1:
        return [1.0 if side == "out" else 0.0 if side == "in" else 0.5]
    if side == "out":
        return [1 - CAM_SHUTTER * k / (K - 1) for k in range(K)]
    if side == "in":
        return [CAM_SHUTTER * k / (K - 1) for k in range(K)]
    return [0.5 + CAM_SHUTTER * (k / (K - 1) - 0.5) for k in range(K)]


def cam_window(chains, src, out, n, typ, side, blur, tag, mid=False, W=None, H=None, alpha=False):
    """One side of a camera transition: src = exactly n frames of the clip (OUTPUT size); out = the moved, blurred frames.
    The picture is mirrored out to twice its size first, so a move never shows black. Same picture as camDraw() in the page.
    alpha: keep see-through (Timeline layers): planar RGBA, premultiplied while it is moved and averaged."""
    W, H = W or config.OUTPUT_W, H or config.OUTPUT_H
    base, punch, zoom = tr_parse(typ)
    sd = "mid" if mid else side
    K = cam_k(base, punch, zoom, side, n, W, H) if blur else 1
    rot = base == "spin"
    pad = base in ("left", "right", "up", "down", "spin") or (base == "zoomin" and side == "in") or (base == "zoomout" and side == "out")
    a, b = (W // 2) // 2 * 2, (H // 2) // 2 * 2
    PW, PH = (W + 2 * a, H + 2 * b) if pad else (W, H)
    tb = f"settb=1/{FPS},setpts=N"
    fmt = "gbrap" if alpha else "yuv420p"
    head = f"{src}format={fmt},{tb}" + (",premultiply=inplace=1" if alpha else "")
    if pad:
        head += f",pad={PW}:{PH}:{a}:{b},fillborders=left={a}:right={a}:top={b}:bottom={b}:mode=mirror"
    chains.append(head + (f",split={K}" + "".join(f"[{tag}s{k}]" for k in range(K)) if K > 1 else f",null[{tag}s0]"))
    for k, off in enumerate(cam_offsets(sd, K)):
        xx = lambda v: f"min(1,max(0,({v}+{off:.5f})/{n}))"
        s_, tx, ty, _ = cam_motion(base, punch, zoom, side, xx("in"), num=False)
        pre = ""
        if rot:
            r = cam_motion(base, punch, zoom, side, xx("n"), num=False)[3]
            pre = f"rotate=a='{r}':ow=iw:oh=ih:c=black{'@0' if alpha else ''}:bilinear=1,"
        z = f"{s_}*{PW}/{W}"
        X = f"{PW / 2}-({tx})*{W}/({s_})-iw/zoom/2"
        Y = f"{PH / 2}-({ty})*{H}/({s_})-ih/zoom/2"
        chains.append(f"[{tag}s{k}]{pre}zoompan=z='{z}':x='{X}':y='{Y}':d=1:s={W}x{H}:fps={FPS},setpts=PTS-STARTPTS,format={fmt}[{tag}m{k}]")
    if K > 1:
        chains.append("".join(f"[{tag}m{k}]" for k in range(K)) + f"mix=inputs={K}:weights='{' '.join(['1'] * K)}',format={fmt}[{tag}mx]")
    else:
        chains.append(f"[{tag}m0]null[{tag}mx]")
    vf = ""
    if base == "vig":
        P = cam_prog(punch, side, f"min(1,max(0,(n+{1 if side == 'out' else 0})/{n}))", num=False)
        vf = f"vignette=angle='PI/2*{P}':eval=frame,"
    if alpha:
        lab = f"[{tag}mx]unpremultiply=inplace=1"
        if vf:                                               # (vignette darkens the colour only, not the see-through)
            chains.append(f"{lab},split[{tag}vc][{tag}va]")
            chains.append(f"[{tag}va]alphaextract[{tag}vA]")
            chains.append(f"[{tag}vc]format=rgb24,{vf}null[{tag}vC]")
            chains.append(f"[{tag}vC][{tag}vA]alphamerge,format=rgba,{tb},fps={FPS}[{out}]")
        else:
            chains.append(f"{lab},format=rgba,{tb},fps={FPS}[{out}]")
    else:
        chains.append(f"[{tag}mx]{vf}format=yuv420p,{tb},fps={FPS}[{out}]")


CAM_BUDGET = 64       # sub-frame streams one render slice may hold at once (each holds full-size frames: this caps the memory)


def cam_chunk(secs, trans, pulse):
    """Sections per render slice: fewer when many camera moves (each blurred side is K streams of full-size frames)."""
    from .transitions import TLEN_DEFAULT
    if not pulse.get("blur", True):
        return CHUNK_SECTIONS
    T = pulse.get("tlen", TLEN_DEFAULT)
    w = []
    for t in trans:
        b, p, z = tr_parse(t["type"])
        if t["type"] in CAM_TYPES or (b in SHAPE_BASE and (p or z)):
            n = max(2, t["tf"] or T)
            w.append(cam_k(b, p, z, "out", n, config.OUTPUT_W, config.OUTPUT_H) + cam_k(b, p, z, "in", n, config.OUTPUT_W, config.OUTPUT_H))
        else:
            w.append(0)
    if not w or max(w) == 0:
        return CHUNK_SECTIONS
    per = sum(w) / len(w) + 1
    return max(3, min(CHUNK_SECTIONS, int(CAM_BUDGET / per)))


def cam_lens(L, T, cam_in, cam_out, tin, tout):
    """How many frames of a clip its camera moves use at the start (hh) and the end (tp). Same as camLens() in the page."""
    hh = max(2, min(T, L - 1)) if cam_in else 0
    tp = max(2, min(T, L - 1)) if cam_out else 0
    room = L - tin - tout
    if hh + tp > room:
        if hh and tp:
            hh = room // 2
            tp = room - hh
        elif hh:
            hh = room
        else:
            tp = room
    if hh < 2:
        hh = 0
    if tp < 2:
        tp = 0
    return hh, tp


def tr3_ease(q):
    q = max(0.0, min(1.0, q))
    return 4 * q ** 3 if q < 0.5 else 1 - 4 * (1 - q) ** 3


def tr3_ease_expr(q):
    return f"if(lt({q},0.5),4*pow({q},3),1-4*pow(1-({q}),3))"


def tr3_q_expr(q, ez):
    """Motion-graphic easing: 0 = the effect runs at an even pace; 1 = it starts and ends slowly and rushes through the middle
    (ease-in-out, power 1..5). The page has the same sum (tr3Q)."""
    n = 1 + 4 * max(0.0, min(1.0, ez or 0))
    if n < 1.001:
        return q
    k = 2 ** (n - 1)
    return f"if(lt({q},0.5),{k:.6f}*pow({q},{n:.4f}),1-{k:.6f}*pow(1-({q}),{n:.4f}))"


def tr3_faces(typ, j, T, W, H):
    """The flat pieces of a 3D transition on frame j of T: which picture, where its left / right edge lands (px), how tall each
    edge is (1 = full height) and how opaque. Same numbers as tr3Faces() in the page."""
    e = tr3_ease((j + 0.5) / T)
    w = cx = W / 2
    P = TR3_PERSP * W
    out = []
    if typ == "cube":
        th = e * _math.pi / 2
        c, s = _math.cos(th), _math.sin(th)
        out.append(("A", cx - w * (c + s) * P / (P + 2 * w * s), cx + w * (c - s), P / (P + 2 * w * s), 1.0, 1 - j / (2 * T)))
        out.append(("B", cx + w * (c - s), cx + w * (c + s) * P / (P + 2 * w * c), 1.0, P / (P + 2 * w * c), 1 - (T - 1 - j) / (2 * T)))
    elif typ == "flip":
        first = e < 0.5
        th = (e if first else e - 1) * _math.pi
        c, s = _math.cos(th), _math.sin(th)
        out.append(("A" if first else "B", cx - w * c * P / (P + w * s), cx + w * c * P / (P - w * s), P / (P + w * s), P / (P - w * s),
                    1 - j / T if first else 1 - (T - 1 - j) / T))
    else:
        out.append(("B", 0.0, float(W), 1.0, 1.0, 1.0))
        out.append(("A", cx - w * (1 - e), cx + w * (1 - e), 1.0, 1.0, 1.0))
    return [f for f in out if f[2] - f[1] > 0.5]


def tr3_when(frames):
    """enable= expression that is true on exactly these frames (streams are timed 1 frame = 1/FPS s)."""
    runs, frames = [], sorted(frames)
    for k in frames:
        if runs and runs[-1][1] == k - 1:
            runs[-1][1] = k
        else:
            runs.append([k, k])
    return "+".join(f"between(t,{(a - 0.5) / FPS:.5f},{(b + 0.5) / FPS:.5f})" for a, b in runs) or "0"


def punch_ease_expr(q):
    """Punch reveal: power-5 ease-in-out (a slow wind-up, a snap through the middle). The page: punchEase()."""
    return f"if(lt({q},0.5),16*pow({q},5),1-16*pow(1-({q}),5))"


TRX_INK = ((0.22, 0.30, 0.30), (0.70, 0.22, 0.26), (0.48, 0.62, 0.34), (0.12, 0.80, 0.24), (0.86, 0.70, 0.28), (0.40, 0.12, 0.20), (0.62, 0.95, 0.22))
TRX_RED = "0xe8102a"
TRX_BANDS = 16
TRX_RINGS = 10                            # Twirl: rings turned by different amounts


def trx_hash(i, a=12.9898, b=43758.5453, c=1.0):
    v = _math.sin(i * a + c) * b
    return v - _math.floor(v)


def trx_shards(W, H):
    """Glass shatter: 24 triangles over a 4 x 3 grid with nudged inner corners (whole pixels). The page: trxShards()."""
    nx, ny = 4, 3
    cw, ch = W / nx, H / ny
    V = {}
    for i in range(nx + 1):
        for j in range(ny + 1):
            x, y = i * cw, j * ch
            if 0 < i < nx:
                x += (trx_hash(i * 7 + j * 13, c=4) - 0.5) * 0.5 * cw
            if 0 < j < ny:
                y += (trx_hash(i * 11 + j * 5, c=5) - 0.5) * 0.5 * ch
            V[i, j] = (int(_math.floor(x + 0.5)), int(_math.floor(y + 0.5)))
    out = []
    for j in range(ny):
        for i in range(nx):
            a, b, c, d = V[i, j], V[i + 1, j], V[i + 1, j + 1], V[i, j + 1]
            out += [(a, b, c), (a, c, d)] if (i + j) % 2 == 0 else [(a, b, d), (b, c, d)]
    return out


def trx_shard_move(k, tri, W, H):
    """(bbox x0, y0, w, h, turn in degrees at the end, end shift x, end shift y) of shard k."""
    xs, ys = [p[0] for p in tri], [p[1] for p in tri]
    x0, y0, x1, y1 = min(xs), min(ys), max(xs), max(ys)
    gx, gy = sum(xs) / 3, sum(ys) / 3
    dx, dy = gx - W / 2, gy - H / 2
    L = _math.hypot(dx, dy) or 1.0
    sp = 0.6 + 0.6 * trx_hash(k, c=2)
    return x0, y0, max(2, x1 - x0), max(2, y1 - y0), (trx_hash(k, c=3) - 0.5) * 180, dx / L * sp * 0.8 * W, dy / L * sp * 0.8 * W


def trx_col(v):
    """A transition colour from the page ('#rrggbb') -> FFmpeg's 0xrrggbb (the default red when missing)."""
    v = str(v or "").strip().lstrip("#")
    if v[:2].lower() == "0x":
        v = v[2:]
    return "0x" + v.lower() if re.fullmatch(r"[0-9a-fA-F]{6}", v) else TRX_RED


def _frac_expr(v):
    return f"(({v})-floor({v}))"


def _hash_expr(i, a=12.9898, b=43758.5453, c=1):
    return _frac_expr(f"sin(({i})*{a}+{c})*{b}")


def trx_mask_expr(typ, T):
    """The library's reveal masks as geq expressions on a small W x H picture (X, Y, N = frame). The page has the same sums (trxMask)."""
    Nh = T // 2
    q = f"((N+0.5)/{T})"
    e = tr3_ease_expr(q)
    if typ == "xpin":
        return f"255*lt({_frac_expr(f'mod(atan2(Y-H/2,X-W/2)+PI/2+4*PI,2*PI)/(2*PI)*6')},1.02*({e}))"
    if typ == "xblinds":
        return f"255*lt(abs(mod(Y,H/10)/(H/10)-0.5),0.52*({e}))"
    if typ == "xslices":
        i = "clip(floor((X/W-Y/H+1)/2*8),0,7)"
        sv = "((X/W+Y/H)/2)"
        return (f"st(0,{i})*0+st(1,if(mod(ld(0),2),1-{sv},{sv}))*0+"
                f"255*lt(ld(1),1.02*clip(1.35*({e})-0.05*ld(0),0,1))")
    if typ == "xmosaic":
        bs = "(W/16)"
        return f"st(0,floor(X/{bs})+97*floor(Y/{bs}))*0+255*lt({_hash_expr('ld(0)')},1.02*({e}))"
    if typ == "xtorn":
        x = "(X/W)"
        edge = (f"(1.12-1.3*({e})+0.04*sin({x}*23+1)+0.025*sin({x}*71+2)+0.03*({_hash_expr(f'floor({x}*90)', c=3)}-0.5))")
        return f"255*gt(Y/H,{edge})"
    if typ == "xink":
        f = "min(" * (len(TRX_INK) - 1) + ",".join(
            (f"hypot(X/W-{cx},(Y/H-{cy})*H/W)/{r}" + (")" if k else "")) for k, (cx, cy, r) in enumerate(TRX_INK))
        n = "(1+0.18*sin(X/W*19+Y/H*13)+0.12*sin(X/W*41-Y/H*29+1))"
        t = f"if(lt(N,{Nh}),(N+0.5)/{Nh},(N-{Nh}+0.5)/{T - Nh})"
        return f"st(0,{t})*0+255*min(1,lt(({f})*{n},2.6*({tr3_ease_expr('ld(0)')}))+gte(ld(0),0.96))"
    if typ == "xhalf":
        I = f"clip(1.3*(1-abs(2*{q}-1)),0,1)"
        c = "max(4,round(W/40))"
        return f"st(0,{c})*0+255*lt(hypot(mod(X,ld(0))-ld(0)/2+0.5,mod(Y,ld(0))-ld(0)/2+0.5),{I}*0.75*ld(0))"
    if typ == "xbloom":
        w = f"pow(sin(PI*{q}),1.2)"
        rays = f"pow(0.5+0.5*cos(atan2(X-W/2,Y+0.35*H)*14+{q}*3),6)"
        return f"255*min(1,{w}*(0.85+0.6*{rays}*(1-Y/H)))"
    if typ == "xred":
        return f"255*clip(1.25*(1-abs({q}-0.5)*2),0,1)"
    if typ == "xliquid":
        return f"255*if(eq(N,{Nh}),1,if(gt(N,{Nh}),1-(N-{Nh})/{max(1, T - Nh)},0))"
    return "0"


def trx_ring_expr(k):
    """Twirl: ring k of TRX_RINGS (1 inside, soft edges). The page: trxRingVal()."""
    band = f"(hypot(W/2,H/2)/{TRX_RINGS})"
    return f"255*clip((0.75*{band}-abs(hypot(X-W/2,Y-H/2)-({k}+0.5)*{band}))/(0.25*{band}),0,1)"
