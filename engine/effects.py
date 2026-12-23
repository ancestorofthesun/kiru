"""Effects Library and the Timeline renderer."""

import json
import math as _math
import os
import re
import time
import uuid

from flask import jsonify, request, send_file

from .config import _env_num, app, BASE_DIR, EXPORT_DIR, FPS, JOBS, log, UPLOAD_DIR, WORK_DIR
from .files import job_release
from .helpers import spare_name, _fnum, _rm, err, filter_script_args, media_upload, ORIGIN, probe, run, save_upload
from .song import afx_filter, peaks_low, song_peaks
from .clips import audio_needs_play_copy, AUDIOS
from .render import cam_window, DECODER_THREADS, JOIN_AT, NVENC_ARGS, nvenc_available, SEEK_MARGIN, X264_ARGS
from .transitions import (
    _GCTX, Cancelled, CURVE_NMAX, curve_nodes, curve_table, flow_retime, leak_png, RENDER_LOCK, RenderError)
from .look import (
    atempo_chain, export_finish, is_encoder_error, light_args, parse_export, plain_render_error, render_share,
    run_ffmpeg)
from .background import bgr_background, bgr_matte_clip, bgr_matte_filters
from .color import DUCK_ATTACK_MS, DUCK_RATIO, DUCK_RELEASE_MS, DUCK_THRESHOLD, grade_filters, kf_expr, kf_value
from .motion import tl_text_layer
from .timeline import (
    chan_filter, mb_segments, still_loop, subframe_warp, TL_ANCHORS, TL_BLENDS, tl_tr_graph, TL_TRACKS_V)

# ---------------------------------------------------------------------------
# Effects Library, second wave: glitch, flicker, light, texture, lens and Looks.
# Every effect is written twice from the same numbers: here as FFmpeg filters (so it works on clips, Adjustment Layers and Beat Sync
# cuts alike) and in the page (tlFx2Geo / tlFx2Post). Random choices come from fxh(seed, frame, slot), the same integer hash on both
# sides; textures (grain, dust, rays, halftone screens) are made here once and the page loads the very same files.
# ---------------------------------------------------------------------------
FX2_GEO = ("kaleido", "mtile", "swirl", "bulge", "wave", "slice", "stretch", "drip")
FX2_LOOKS = ("duotone", "keepcol", "hkbw", "noir", "coldfade", "bluemono", "warmfilm", "tealorange", "bleach", "neon", "pastel", "night", "thresh")
FX2_POST = ("depix", "defocus", "dirblur", "rgbsmear") + FX2_LOOKS + ("glowedge", "streak", "rays", "flicker", "expo", "invflash", "strobe",
                                                                   "blocks", "squares", "halftone", "grain", "dust", "scan")
FX2_ALL = FX2_GEO + FX2_POST
FX2_TIMED = ("slice", "stretch", "drip", "wave", "depix", "defocus", "rays", "flicker", "expo", "invflash", "strobe", "blocks", "squares", "grain", "dust", "scan")
FX2_MODES = {"kaleido": ("4", "v"), "stretch": ("h", "v"), "bulge": ("bulge", "pinch"), "thresh": ("pos", "neg"), "rays": ("spin", "top"),
             "blocks": ("neg", "white", "bleach"), "halftone": ("bw", "color")}
FX2_COLS = {"duotone": ("#0d0221", "#ff3b6b"), "keepcol": ("#e0203a",), "glowedge": ("#ff2050",), "streak": ("#6fb8ff",), "rays": ("#ffffff",),
            "strobe": ("#ffffff",), "squares": ("#ffffff",)}
FX2_TEX = os.path.join(BASE_DIR, "_cache", "fxtex")
_M32 = 0xFFFFFFFF


def fxh(seed, k, i):
    """A repeatable random number in [0, 1) for (seed, frame, slot) - the page's fxh() gives the very same one."""
    h = (int(seed) * 374761393 + int(k) * 668265263 + int(i) * 2246822519) & _M32
    h = ((h ^ (h >> 13)) * 3266489917) & _M32
    h ^= h >> 16
    return h / 4294967296.0


def fx2_hit(f, k, hold=2, base=0.04, span=0.6):
    """Glitch-type effects fire on some frames (held for `hold` frames): how often follows Frequency (s)."""
    kk = k // hold
    return fxh(f["seed"], kk, 0) < base + span * f["s"], kk


def _fx2_cmd(tag, name, N, k0, fn):
    """A sendcmd file: fn(k) -> [(target, param, value)]; only changes are written. Returns the filter text."""
    path = f"{tag}_{name}.txt"
    last = {}
    with open(path, "w", encoding="utf-8") as fh:
        for k in range(N + 1):
            ups = [(t, p, v) for t, p, v in fn(k + k0) if last.get((t, p)) != v]      # (k0: frames of the clip / cut before this render piece)
            if ups or k == 0:
                fh.write(f"{k / FPS:.6f} " + ", ".join(f"{t} {p} {v}" for t, p, v in ups) + ";\n" if ups else "")
                for t, p, v in ups:
                    last[(t, p)] = v
    return f"sendcmd=f='{os.path.relpath(path, UPLOAD_DIR).replace(chr(92), '/')}'"


def _fx2_hex(c):
    c = str(c or "").lstrip("#")
    return (int(c[0:2], 16), int(c[2:4], 16), int(c[4:6], 16)) if re.fullmatch(r"[0-9a-fA-F]{6}", c) else (255, 255, 255)


def _fx2_png(name, make):
    os.makedirs(FX2_TEX, exist_ok=True)
    p = os.path.join(FX2_TEX, name)
    if not os.path.exists(p):
        import cv2
        img = make()
        tmp = spare_name(p, ".png")
        cv2.imwrite(tmp, img)
        os.replace(tmp, p)
    return p


def fx2_tex(kind, **kw):
    """The shared textures (also served to the page by /api/fxtex/<kind>)."""
    import numpy as np
    if kind == "grain":                       # 256 x 256 grey noise, fixed seed
        return _fx2_png("grain256.png", lambda: np.clip(np.random.default_rng(7).normal(128, 42, (256, 256)), 0, 255).astype(np.uint8))
    if kind == "rays":                        # white spokes with a soft fall-off from the centre (RGBA), n spokes
        n = int(kw.get("n", 8))

        def mk():
            S = 1024
            y, x = np.mgrid[0:S, 0:S].astype(np.float32) + 0.5
            dx, dy = x - S / 2, y - S / 2
            ang = np.arctan2(dy, dx)
            r = np.hypot(dx, dy) / (S / 2)
            spoke = np.clip(np.cos(ang * n) * 0.5 + 0.5, 0, 1) ** 6
            a = spoke * np.clip(1.15 - r, 0, 1) ** 1.2 + 0.35 * np.clip(1 - r * 3, 0, 1)
            out = np.zeros((S, S, 4), np.uint8)
            out[..., :3] = 255
            out[..., 3] = np.clip(a * 255, 0, 255).astype(np.uint8)
            return out
        return _fx2_png(f"rays{n}.png", mk)
    if kind == "dust":                        # 8 frames of dust, hairs and scratches stacked (960 x 4320, RGBA)
        def mk():
            import cv2
            rng = np.random.default_rng(11)
            out = np.zeros((540 * 8, 960, 4), np.uint8)
            for f_ in range(8):
                fr = np.zeros((540, 960, 4), np.uint8)
                for _ in range(int(rng.integers(10, 26))):          # specks
                    c = (0, 0, 0, int(rng.integers(120, 230))) if rng.random() < 0.7 else (235, 235, 225, int(rng.integers(90, 200)))
                    cv2.circle(fr, (int(rng.integers(0, 960)), int(rng.integers(0, 540))), int(rng.integers(1, 4)), c, -1, cv2.LINE_AA)
                for _ in range(int(rng.integers(0, 3))):            # hairs
                    p0 = np.array([rng.integers(0, 960), rng.integers(0, 540)], np.float32)
                    pts = [p0 + np.array([np.sin(t * 0.7 + f_) * 9, t * 2.2], np.float32) for t in range(int(rng.integers(12, 40)))]
                    cv2.polylines(fr, [np.int32(pts)], False, (10, 10, 10, 170), 1, cv2.LINE_AA)
                for _ in range(int(rng.integers(0, 3))):            # vertical scratches
                    x0 = int(rng.integers(0, 960))
                    cv2.line(fr, (x0, 0), (x0 + int(rng.integers(-6, 7)), 540), (240, 240, 230, int(rng.integers(60, 140))), 1, cv2.LINE_AA)
                out[f_ * 540:(f_ + 1) * 540] = fr
            return out[..., [2, 1, 0, 3]]
        return _fx2_png("dust8.png", mk)
    raise ValueError(kind)


def fx2_halftone_cell(s, mh):
    return max(3.0, (3 + 21 * s) * mh / 1080.0)


def fx2_halftone_pattern(mw, mh, cell):
    """The dot screen (45 degrees): P = 1 - (pi / 2) d^2, d = distance to the cell centre (1 at the corner). The page computes it the same way."""
    import numpy as np

    def mk():
        y, x = np.mgrid[0:mh, 0:mw].astype(np.float64) + 0.5
        u, v = (x + y) / 1.41421356 / cell, (x - y) / 1.41421356 / cell
        fu, fv = u - np.floor(u) - 0.5, v - np.floor(v) - 0.5
        d2 = (fu * fu + fv * fv) / 0.5
        return np.round(np.clip(1 - 1.5707963 * d2, 0, 1) * 255).astype(np.uint8)
    return _fx2_png(f"ht_{mw}x{mh}_{cell:.3f}.png", mk)


def fx2_grain_big(mw, mh, g):
    """The grain tile, scaled by g and repeated to cover the frame plus one tile (cropped at a new place every frame)."""
    import numpy as np
    import cv2
    T = max(16, int(round(256 * g)))

    def mk():
        t = cv2.resize(cv2.imread(fx2_tex("grain"), cv2.IMREAD_GRAYSCALE), (T, T), interpolation=cv2.INTER_LINEAR)
        return np.tile(t, ((mh + T) // T + 1, (mw + T) // T + 1))[:mh + T, :mw + T]
    return _fx2_png(f"grain_{mw}x{mh}_{T}.png", mk), T


def fx2_map(kind, mw, mh, a, s, m):
    """Swirl / Bulge / Pinch as remap coordinate maps, drawn at twice the size (sampled 2 x 2, then averaged down = smooth edges)."""
    import numpy as np
    W2, H2 = mw * 2, mh * 2
    key = f"{kind}_{mw}x{mh}_{a:.3f}_{s:.3f}_{m}"
    px, py = os.path.join(FX2_TEX, key + "_x.png"), os.path.join(FX2_TEX, key + "_y.png")
    if not (os.path.exists(px) and os.path.exists(py)):
        import cv2
        os.makedirs(FX2_TEX, exist_ok=True)
        y, x = np.mgrid[0:H2, 0:W2].astype(np.float64)
        X, Y = (x + 0.5) / 2, (y + 0.5) / 2
        sx, sy = fx2_warp(kind, X, Y, mw, mh, a, s, m, np)
        cv2.imwrite(px, np.clip(np.floor(sx), 0, mw - 1).astype(np.uint16))
        cv2.imwrite(py, np.clip(np.floor(sy), 0, mh - 1).astype(np.uint16))
    return px, py


def fx2_warp(kind, X, Y, mw, mh, a, s, m, np):
    """Where an output pixel (X, Y) takes its colour from (= the page's fx2Warp)."""
    cx, cy = mw / 2, mh / 2
    R = (0.15 + 0.85 * s) * 0.5 * (mw * mw + mh * mh) ** 0.5
    dx, dy = X - cx, Y - cy
    r = np.sqrt(dx * dx + dy * dy)
    q = np.clip(r / R, 0, 1)
    if kind == "swirl":
        th = a * 2.5 * np.pi * (1 - q) ** 2
        c, sn = np.cos(th), np.sin(th)
        return cx + dx * c - dy * sn, cy + dx * sn + dy * c
    p = 1 + a * 0.9 if m != "pinch" else 1 - a * 0.6      # (above 1 samples nearer the middle = magnifies)
    f = np.where(r < R, np.power(np.maximum(q, 1e-9), p - 1), 1.0)
    return cx + dx * f, cy + dy * f


def fx2_look_fn(key, f, np):
    """The Looks as colour functions on 0..1 arrays (r, g, b) -> (r, g, b); the page's fx2Look is the same maths."""
    a = f["a"]
    c1 = [v / 255 for v in _fx2_hex(f.get("col") or FX2_COLS.get(key, ("#ffffff",))[0])]
    c2 = [v / 255 for v in _fx2_hex(f.get("col2") or (FX2_COLS.get(key, ("#000000", "#ffffff")) + ("#ffffff",))[1])]
    cl = lambda v: np.clip(v, 0, 1)
    sst = lambda e0, e1, v: (lambda t: t * t * (3 - 2 * t))(np.clip((v - e0) / (e1 - e0), 0, 1))

    def hue_w(r, g, b, hk, width):            # how close to the hue hk (and colourful enough) a pixel is: 0..1
        mx, mn = np.maximum(np.maximum(r, g), b), np.minimum(np.minimum(r, g), b)
        d = mx - mn
        S = np.where(mx > 1e-6, d / np.maximum(mx, 1e-6), 0)
        dd = np.maximum(d, 1e-6)
        h = np.where(mx == r, ((g - b) / dd) % 6, np.where(mx == g, (b - r) / dd + 2, (r - g) / dd + 4)) / 6
        dist = np.abs(h - hk)
        dist = np.minimum(dist, 1 - dist)
        w = np.clip(1 - (dist - width) / (width * 0.6 + 0.02), 0, 1)
        return w * sst(0.08, 0.25, S) * (d > 1e-6)

    def hue_of(c):
        r, g, b = c
        mx, mn = max(c), min(c)
        d = mx - mn
        if d < 1e-6:
            return 0.0
        h = ((g - b) / d) % 6 if mx == r else (b - r) / d + 2 if mx == g else (r - g) / d + 4
        return h / 6

    def fn(r, g, b):
        L = 0.2126 * r + 0.7152 * g + 0.0722 * b
        if key == "duotone":
            o = [c1[i] + (c2[i] - c1[i]) * L for i in range(3)]
        elif key == "keepcol":
            w = hue_w(r, g, b, hue_of(c1), 0.03 + 0.15 * f["s"])
            o = [L + (v - L) * w for v in (r, g, b)]
        elif key == "hkbw":
            v = np.power(cl((L - 0.08) / 0.8), 0.75)
            o = [v, v, v]
        elif key == "noir":
            v = sst(0.18, 0.75, L)
            o = [v, v, v]
        elif key == "coldfade":
            o = [0.12 + (L + (v - L) * 0.45) * 0.82 for v in (r, g, b)]
            o = [o[0] * 0.92, o[1] * 0.98, o[2] * 1.08 + 0.03]
        elif key == "bluemono":
            base = [0.02 + 0.73 * L, 0.04 + 0.84 * L, 0.12 + 0.88 * L]
            w = hue_w(r, g, b, 0.0, 0.06)
            o = [base[0] + (r - base[0]) * w, base[1] + (g - base[1]) * w, base[2] + (b - base[2]) * w]
        elif key == "warmfilm":
            sep = [L * 1.07 + 0.05, L * 0.95 + 0.02, L * 0.78]
            o = [0.04 + (sep[i] * 0.65 + v * 0.35) * 0.94 for i, v in enumerate((r, g, b))]
        elif key == "tealorange":
            t = [0.0 + 1.0 * L, 0.35 + 0.25 * L, 0.4 - 0.15 * L]
            o = [v + (t[i] - 0.5) * 0.35 for i, v in enumerate((r, g, b))]
            Lo = 0.2126 * o[0] + 0.7152 * o[1] + 0.0722 * o[2]
            o = [Lo + (v - Lo) * 1.15 for v in o]
        elif key == "bleach":
            ov = [np.where(v < 0.5, 2 * v * L, 1 - 2 * (1 - v) * (1 - L)) for v in (r, g, b)]
            o = [v + (ov[i] - v) * 0.7 for i, v in enumerate((r, g, b))]
            Lo = 0.2126 * o[0] + 0.7152 * o[1] + 0.0722 * o[2]
            o = [Lo + (v - Lo) * 0.5 for v in o]
        elif key == "neon":
            t = [0.6 + (0.1 - 0.6) * L, 0.05 + (0.95 - 0.05) * L, 0.7 + (1.0 - 0.7) * L]
            o = [v * 0.4 + t[i] * (0.15 + 0.85 * L) * 0.75 for i, v in enumerate((r, g, b))]
        elif key == "pastel":
            o = [0.25 + (L + (v - L) * 0.85) * 0.7 for v in (r, g, b)]
            o[0] = o[0] * 1.03
        elif key == "night":
            o = [L * 0.35 + r * 0.06, L * 0.5 + g * 0.06, L * 0.85 + b * 0.06]
        elif key == "thresh":
            t = 0.25 + 0.5 * f["s"]
            v = sst(t - 0.02, t + 0.02, L)
            if f.get("m") == "neg":
                v = 1 - v
            o = [v, v, v]
        else:
            o = [r, g, b]
        return [cl(r + (cl(o[0]) - r) * a), cl(g + (cl(o[1]) - g) * a), cl(b + (cl(o[2]) - b) * a)]
    return fn


def fx2_look_lut(key, f):
    """A Look baked into a 33-point 3D LUT (.cube); the page bakes the same table and reads it the same (trilinear) way."""
    import numpy as np
    import hashlib
    sig = hashlib.sha1(json.dumps([key, round(f["a"], 4), round(f["s"], 4), f.get("m"), f.get("col"), f.get("col2"), 2]).encode()).hexdigest()[:16]
    p = os.path.join(FX2_TEX, f"look_{key}_{sig}.cube")
    if not os.path.exists(p):
        os.makedirs(FX2_TEX, exist_ok=True)
        N = 33
        b, g, r = np.meshgrid(np.arange(N), np.arange(N), np.arange(N), indexing="ij")
        R, G, B = fx2_look_fn(key, f, np)(r.ravel() / (N - 1), g.ravel() / (N - 1), b.ravel() / (N - 1))
        tmp = spare_name(p)
        with open(tmp, "w") as fh:
            fh.write(f"LUT_3D_SIZE {N}\n" + "\n".join(f"{x:.6f} {y:.6f} {z:.6f}" for x, y, z in zip(R, G, B)) + "\n")
        os.replace(tmp, p)
    return os.path.relpath(p, UPLOAD_DIR).replace(chr(92), "/")


def fx2_input_png(path, N, inputs, n_in):
    """A still texture: read and decoded once, then repeated for N + 1 frames inside the graph (a looped image input would be
    decoded again for every frame). Returns the start of its chain."""
    inputs.extend(["-i", os.path.relpath(path, UPLOAD_DIR).replace(chr(92), "/")])
    idx = n_in[0]
    n_in[0] += 1
    return f"[{idx}:v]loop=loop=-1:size=1:start=0,setpts=N/{FPS}/TB,trim=end_frame={N + 1}"


def fx2_geo(fx, ch, mw, mh, N, inputs, n_in, chains, li, tag, k0=0):
    """Geometry effects (before the matte is kept: a cut-out's edge moves with its picture)."""
    import math
    for key in FX2_GEO:
        f = fx.get(key)
        if not f or (key not in ("kaleido",) and f["a"] <= 0):
            continue
        L = f"{key}{li}"
        if key == "kaleido":                          # 4-way: the top-left quarter mirrored into all four; v: the top half mirrored down
            hw, hh = max(1, mw // 2), max(1, mh // 2)
            if f.get("m") == "v":
                chains.append(ch + f",crop={mw}:{hh}:0:0,split[{L}t][{L}u]")
                chains.append(f"[{L}u]vflip[{L}d]")
                ch = f"[{L}t][{L}d]vstack=inputs=2,scale={mw}:{mh}:flags=bilinear,setsar=1,format=rgba"
            else:
                chains.append(ch + f",crop={hw}:{hh}:0:0,split=4[{L}1][{L}2][{L}3][{L}4]")
                chains.append(f"[{L}2]hflip[{L}2f]")
                chains.append(f"[{L}3]vflip[{L}3f]")
                chains.append(f"[{L}4]hflip,vflip[{L}4f]")
                chains.append(f"[{L}1][{L}2f]hstack=inputs=2[{L}top]")
                chains.append(f"[{L}3f][{L}4f]hstack=inputs=2[{L}bot]")
                ch = f"[{L}top][{L}bot]vstack=inputs=2,scale={mw}:{mh}:flags=bilinear,setsar=1,format=rgba"
        elif key == "mtile":                          # the picture shrunk n x n, every other tile mirrored
            n = 2 if f["a"] < 0.34 else 3 if f["a"] < 0.67 else 4
            tw, th = -(-mw // n), -(-mh // n)
            chains.append(ch + f",scale={tw}:{th}:flags=area,split=4[{L}o][{L}h][{L}v][{L}hv]")
            chains.append(f"[{L}h]hflip[{L}H]")
            chains.append(f"[{L}v]vflip[{L}V]")
            chains.append(f"[{L}hv]hflip,vflip[{L}HV]")
            cnt = {"o": 0, "H": 0, "V": 0, "HV": 0}
            need = {"o": 0, "H": 0, "V": 0, "HV": 0}
            grid = [[("o" if i % 2 == 0 else "H") if j % 2 == 0 else ("V" if i % 2 == 0 else "HV") for i in range(n)] for j in range(n)]
            for row in grid:
                for t_ in row:
                    need[t_] += 1
            for t_, lab in (("o", "o"), ("H", "H"), ("V", "V"), ("HV", "HV")):
                src = f"[{L}{lab}]"
                if need[t_] > 1:
                    chains.append(f"{src}split={need[t_]}" + "".join(f"[{L}{lab}{q}]" for q in range(need[t_])))
                elif need[t_] == 1:
                    chains.append(f"{src}null[{L}{lab}0]")
                else:
                    chains.append(f"{src}nullsink")
            rows = []
            for j, row in enumerate(grid):
                labs = []
                for t_ in row:
                    labs.append(f"[{L}{t_}{cnt[t_]}]")
                    cnt[t_] += 1
                chains.append("".join(labs) + f"hstack=inputs={n}[{L}r{j}]")
                rows.append(f"[{L}r{j}]")
            ch = "".join(rows) + f"vstack=inputs={n},crop={mw}:{mh}:0:0,setsar=1,format=rgba"
        elif key in ("swirl", "bulge"):
            px, py = fx2_map(key, mw, mh, round(f["a"], 3), round(f["s"], 3), f.get("m") or "")
            ix, iy = fx2_input_png(px, N, inputs, n_in), fx2_input_png(py, N, inputs, n_in)
            chains.append(ch + f",format=gbrap[{L}s]")
            chains.append(f"{ix},format=gray16le[{L}x]")
            chains.append(f"{iy},format=gray16le[{L}y]")
            ch = f"[{L}s][{L}x][{L}y]remap=fill=black@0,scale={mw}:{mh}:flags=area,format=rgba"
        elif key == "wave":                           # every row slides sideways along two moving sine waves (the page: fx2WaveRow)
            mp = f"{tag}_{L}_wave.raw"
            import numpy as np
            rows = np.arange(mh, dtype=np.float64)
            amp = min(120.0, f["a"] * 0.08 * mw)
            f1 = 2 + 6 * f["sp"]
            buf = bytearray()
            for k in range(N + 1):
                d = fx2_wave_row(rows, k + k0, mh, amp, f1, f["s"], np)
                buf += (128 + np.clip(np.round(d), -127, 127)).astype(np.uint8).tobytes()
            with open(mp, "wb") as fh:
                fh.write(bytes(buf))
            inputs.extend(["-f", "rawvideo", "-pix_fmt", "gray", "-s", f"1x{mh}", "-framerate", str(FPS), "-i", os.path.relpath(mp, UPLOAD_DIR).replace(chr(92), "/")])
            idx = n_in[0]
            n_in[0] += 1
            chains.append(ch + f",split[{L}c][{L}al]")
            chains.append(f"[{L}c]format=gbrp[{L}cc]")
            chains.append(f"[{L}al]alphaextract[{L}aa]")
            chains.append(f"[{idx}:v]scale={mw}:{mh}:flags=neighbor,setsar=1,split=2[{L}x1][{L}x2]")
            chains.append(f"color=c=0x808080:s={mw}x{mh}:r={FPS},trim=end_frame={N + 1},format=gray,lut=y=128,split=2[{L}y1][{L}y2]")
            chains.append(f"[{L}x1]format=gbrp[{L}xg]")
            chains.append(f"[{L}y1]format=gbrp[{L}yg]")
            chains.append(f"[{L}cc][{L}xg][{L}yg]displace=edge=smear[{L}dc]")
            chains.append(f"[{L}aa][{L}x2][{L}y2]displace=edge=smear[{L}da]")
            ch = f"[{L}dc][{L}da]alphamerge,format=rgba"
        elif key == "slice":                          # bands of rows pushed sideways (wrapping round), on glitch frames
            n = 1 + round(f["sp"] * 5)
            hs = [max(2, round((0.03 + 0.14 * fxh(f["seed"], 0, 30 + j)) * mh)) for j in range(n)]

            def cmd(k):
                on, kk = fx2_hit(f, k)
                out = []
                for j in range(n):
                    y = round(fxh(f["seed"], kk, 10 + j) * (mh - hs[j]))
                    dx = round((fxh(f["seed"], kk, 50 + j) * 2 - 1) * f["a"] * 0.3 * mw) if on else 0
                    out += [(f"crop@{L}c{j}", "x", str((-dx) % mw)), (f"crop@{L}c{j}", "y", str(y)),
                            (f"overlay@{L}o{j}", "x", "0"), (f"overlay@{L}o{j}", "y", str(y if on else -hs[j] - 8))]
                return out
            chains.append(ch + "," + _fx2_cmd(tag, L, N, k0, cmd) + f",split=3[{L}m][{L}s1][{L}s2]")
            chains.append(f"[{L}s1][{L}s2]hstack=inputs=2,split={n}" + "".join(f"[{L}d{j}]" for j in range(n)))
            cur = f"[{L}m]"
            for j in range(n):
                chains.append(f"[{L}d{j}]crop@{L}c{j}=w={mw}:h={hs[j]}:x=0:y=0[{L}b{j}]")
                chains.append(f"{cur}[{L}b{j}]overlay@{L}o{j}=x=0:y=-{hs[j] + 8}:eval=frame:format=auto[{L}v{j}]")
                cur = f"[{L}v{j}]"
            ch = f"{cur}format=rgba"
        elif key in ("stretch", "drip"):              # one row (column) of pixels smeared across a band
            vert = key == "drip" or f.get("m") == "v"
            if key == "drip":
                n = 4 + round(f["sp"] * 12)
                sz = [max(2, round((0.004 + 0.02 * fxh(f["seed"], 0, 110 + j)) * mw)) for j in range(n)]
                ln = [max(4, round((0.15 + 0.7 * f["a"] * fxh(f["seed"], 0, 150 + j)) * mh)) for j in range(n)]
            else:
                n = 1 + round(f["sp"] * 2)
                sz = [max(2, round((0.04 + 0.25 * f["a"]) * (mw if vert else mh) * (0.5 + fxh(f["seed"], 0, 70 + j)))) for j in range(n)]
                ln = [mh if vert else mw] * n

            def cmd(k):
                on, kk = fx2_hit(f, k)
                out = []
                for j in range(n):
                    if vert:
                        x0 = round(fxh(f["seed"], kk, 130 + j) * (mw - sz[j]))
                        y0 = round(fxh(f["seed"], kk, 140 + j) * mh * (0.8 if key == "drip" else 0.85))
                    else:
                        y0 = round(fxh(f["seed"], kk, 80 + j) * (mh - sz[j]))
                        x0 = round((0.15 + 0.7 * fxh(f["seed"], kk, 90 + j)) * mw)
                    out += [(f"crop@{L}c{j}", "x", str(x0)), (f"crop@{L}c{j}", "y", str(y0)),
                            (f"overlay@{L}o{j}", "x", str(x0 if on else -mw - 8)), (f"overlay@{L}o{j}", "y", str(y0))]
                return out
            chains.append(ch + "," + _fx2_cmd(tag, L, N, k0, cmd) + f",split={n + 1}[{L}m]" + "".join(f"[{L}d{j}]" for j in range(n)))
            cur = f"[{L}m]"
            for j in range(n):
                cw_, chh_ = (sz[j], 1) if vert else (1, sz[j])
                ow, oh = (sz[j], ln[j]) if vert else (ln[j], sz[j])
                chains.append(f"[{L}d{j}]crop@{L}c{j}=w={cw_}:h={chh_}:x=0:y=0,scale={ow}:{oh}:flags=neighbor[{L}b{j}]")
                chains.append(f"{cur}[{L}b{j}]overlay@{L}o{j}=x=-{mw + 8}:y=0:eval=frame:format=auto[{L}v{j}]")
                cur = f"[{L}v{j}]"
            ch = f"{cur}format=rgba"
    return ch


def fx2_wave_row(rows, k, mh, amp, f1, s, np):
    y = rows / mh
    return amp * (0.65 * np.sin(2 * np.pi * (y * f1 + k * (0.02 + 0.2 * s))) + 0.35 * np.sin(2 * np.pi * (y * f1 * 2.3 - k * (0.03 + 0.25 * s)) + 1.3))


def fx2_post(fx, ch, mw, mh, N, inputs, n_in, chains, li, tag, k0=0):
    """Colour / light / texture / glitch effects (after the matte is kept; it is put back at the end)."""
    import math
    for key in FX2_POST:
        f = fx.get(key)
        if not f or f["a"] <= 0:
            continue
        L = f"{key}{li}"
        if key == "depix":                           # big blocks + blur that resolve to sharp over the first part of the clip
            D = max(2, round((0.2 + 1.8 * f["s"]) * FPS))
            levels = [(max(0, a_ - k0), b_ - k0, nw_, nh_, sg_) for a_, b_, nw_, nh_, sg_ in fx2_depix_levels(f, mw, mh, D) if b_ >= k0]
            if levels:
                chains.append(ch + f",split={len(levels) + 1}[{L}m]" + "".join(f"[{L}p{j}]" for j in range(len(levels))))
                cur = f"[{L}m]"
                for j, (ka, kb, nw, nh, sig) in enumerate(levels):
                    bl = f",gblur=sigma={sig:.3f}" if sig > 0.05 else ""
                    chains.append(f"[{L}p{j}]trim=start_frame={ka}:end_frame={kb + 1},scale={nw}:{nh}:flags=area,scale={mw}:{mh}:flags=neighbor{bl}[{L}q{j}]")
                    chains.append(f"{cur}[{L}q{j}]overlay=0:0:format=auto:eof_action=pass[{L}v{j}]")
                    cur = f"[{L}v{j}]"
                ch = f"{cur}format=rgba"
        elif key == "defocus":                        # Gaussian blur; with Pulse it hits and clears again and again
            s0 = f["a"] * 0.025 * mh
            if f["s"] > 0.01:
                P = round(6 + (1 - f["s"]) * 30)
                ch += "," + _fx2_cmd(tag, L, N, k0, lambda k: [(f"gblur@{L}", "sigma", f"{max(0.01, s0 * math.exp(-5 * (k % P) / P)):.3f}")]) + f",gblur@{L}=sigma={max(0.01, s0):.3f}"
            else:
                ch += f",gblur=sigma={max(0.01, s0):.3f}"
        elif key == "dirblur":                        # 9 copies along a line, averaged
            K = 9
            Lp = f["a"] * 0.06 * mw
            th = f["sp"] * math.pi
            P = int(math.ceil(Lp / 2)) + 2
            offs = [(round((i / (K - 1) - 0.5) * Lp * math.cos(th)), round((i / (K - 1) - 0.5) * Lp * math.sin(th))) for i in range(K)]
            chains.append(ch + f",pad=w=iw+{2 * P}:h=ih+{2 * P}:x={P}:y={P}:color=black@0,fillborders=left={P}:right={P}:top={P}:bottom={P}:mode=smear,split={K}" + "".join(f"[{L}{i}]" for i in range(K)))
            for i, (ox, oy) in enumerate(offs):
                chains.append(f"[{L}{i}]crop={mw}:{mh}:{P - ox}:{P - oy}[{L}c{i}]")
            ch = "".join(f"[{L}c{i}]" for i in range(K)) + f"mix=inputs={K},format=rgba"
        elif key == "rgbsmear":                       # red pulled one way, blue the other, then smeared sideways
            d = max(1, round(f["a"] * 0.02 * mw))
            sig = max(0.5, f["a"] * 0.012 * mw)
            chains.append(ch + f",format=gbrap,rgbashift=rh={-d}:bh={d},split[{L}a][{L}b]")
            chains.append(f"[{L}b]gblur=sigma={sig:.3f}:sigmaV=0.01[{L}c]")
            ch = f"[{L}a][{L}c]lut2=c0='(x+y)/2':c1='(x+y)/2':c2='(x+y)/2':c3='x',format=rgba"
        elif key in FX2_LOOKS:
            ch += f",format=rgba,lut3d=file='{fx2_look_lut(key, f)}':interp=trilinear"
        elif key in ("glowedge", "streak"):           # worked out on a small copy (480 px wide), then laid back on, coloured
            WW = 480
            WH = max(2, int(round(WW * mh / mw / 2) * 2))
            cr, cg, cb = (v / 255 for v in _fx2_hex(f.get("col") or FX2_COLS[key][0]))
            luma = "colorchannelmixer=rr=0.2126:rg=0.7152:rb=0.0722:gr=0.2126:gg=0.7152:gb=0.0722:br=0.2126:bg=0.7152:bb=0.0722"
            if key == "glowedge":
                proc = f"sobel=scale=2,gblur=sigma={1 + f['s'] * 6:.3f}"
                gain = 1.6 * f["a"]
            else:
                proc = f"lut=y='clip((val-153)/102,0,1)*clip((val-153)/102,0,1)*255',gblur=sigma={WW * (0.04 + 0.2 * f['s']):.3f}:sigmaV=1"
                gain = 2.2 * f["a"]
            chains.append(ch + f",format=gbrp,split[{L}a][{L}b]")
            chains.append(f"[{L}b]scale={WW}:{WH}:flags=area,{luma},format=gbrp,extractplanes=r,format=gray,{proc},scale={mw}:{mh}:flags=bilinear,format=gbrp,"
                          f"colorchannelmixer=rr={cr * gain:.4f}:rg=0:rb=0:gr=0:gg={cg * gain:.4f}:gb=0:br=0:bg=0:bb={cb * gain:.4f}[{L}c]")
            ch = f"[{L}a][{L}c]blend=all_mode=addition,format=rgba"
        elif key == "rays":                           # spinning spokes of light (or beams from the top), laid over
            n = 4 + round(f["sp"] * 12)
            D = int(math.ceil(math.hypot(mw, mh) / 2) * 2)
            cr, cg, cb = (v / 255 for v in _fx2_hex(f.get("col") or "#ffffff"))
            rsrc = None
            if f.get("m") == "top":
                ang = f"0.18*sin((n+{k0})/{FPS}*{0.6 + 3 * f['s']:.4f})"
                Dt = int(math.ceil(D * 1.6 / 2) * 2)
                ox, oy = (mw - Dt) // 2, -Dt // 2 - mh // 10
                Dsz = Dt
            else:
                ang = f"(n+{k0})/{FPS}*{0.2 + 2.8 * f['s']:.4f}"
                ox, oy, Dsz = (mw - D) // 2, (mh - D) // 2, D
            def _rays_sized(n=n, D_=Dsz):               # the texture at its final size, made once (not rescaled on every frame)
                import cv2
                return cv2.resize(cv2.imread(fx2_tex("rays", n=n), cv2.IMREAD_UNCHANGED), (D_, D_), interpolation=cv2.INTER_LINEAR)
            Dh = max(2, Dsz // 2)                       # (turned at half size - the rays are soft - then enlarged: 4 times less work)
            rsrc = fx2_input_png(_fx2_png(f"rays{n}_{Dh}.png", lambda: _rays_sized(n, Dh)), N, inputs, n_in)
            chains.append(f"{rsrc},format=rgba,rotate=a='{ang}':ow={Dh}:oh={Dh}:c=black@0,scale={Dsz}:{Dsz}:flags=bilinear,"
                          f"colorchannelmixer=rr={cr:.4f}:gg={cg:.4f}:bb={cb:.4f}:aa={min(1.0, f['a']):.4f}[{L}r]")
            chains.append(ch + f",format=rgba[{L}b]")
            ch = f"[{L}b][{L}r]overlay={ox}:{oy}:format=auto,format=rgba"
        elif key in ("flicker", "expo"):              # the picture's brightness, frame by frame
            if key == "flicker":
                bfn = lambda k: (1 - f["a"] * 0.85) if fxh(f["seed"], k, 0) < 0.08 + 0.6 * f["s"] else 1.0
            else:
                P = round(4 + (1 - f["s"]) * 26)
                bfn = lambda k: 1 + f["a"] * 1.2 * math.exp(-6 * (k % P) / P)
            ch += "," + _fx2_cmd(tag, L, N, k0, lambda k: [(f"colorchannelmixer@{L}", p_, f"{bfn(k):.4f}") for p_ in ("rr", "gg", "bb")]) + \
                  f",format=rgba,colorchannelmixer@{L}=rr={bfn(0):.4f}:gg={bfn(0):.4f}:bb={bfn(0):.4f}"
        elif key in ("invflash", "strobe"):          # an inverted copy / a flat colour, laid over on some frames
            if key == "invflash":
                afn = lambda k: f["a"] if fx2_hit(f, k, 2, 0.05, 0.5)[0] else 0.0
                chains.append(ch + f",format=rgba,split[{L}a][{L}b]")
                src = f"[{L}b]negate,format=rgba"
            else:
                P = round(2 + (1 - f["s"]) * 14)
                afn = lambda k: f["a"] if k % P == 0 else 0.0
                chains.append(ch + f",format=rgba[{L}a]")
                cr, cg, cb = _fx2_hex(f.get("col") or "#ffffff")
                src = f"color=c=0x{cr:02x}{cg:02x}{cb:02x}:s={mw}x{mh}:r={FPS},trim=end_frame={N + 1},format=rgba"
            chains.append(src + "," + _fx2_cmd(tag, L, N, k0, lambda k: [(f"colorchannelmixer@{L}", "aa", f"{afn(k):.4f}")]) + f",colorchannelmixer@{L}=aa={afn(0):.4f}[{L}c]")
            ch = f"[{L}a][{L}c]overlay=0:0:format=auto,format=rgba"
        elif key == "blocks":                         # rectangles turn negative / white / bleached on glitch frames
            n = 1 + round(f["sp"] * 3)
            md = f.get("m") or "neg"

            def cmd(k):
                on, kk = fx2_hit(f, k, 3, 0.06, 0.5)
                out = []
                for j in range(n):
                    w_ = round((0.15 + 0.45 * fxh(f["seed"], kk, 160 + j)) * mw)
                    h_ = round((0.08 + 0.3 * fxh(f["seed"], kk, 170 + j)) * mh)
                    x_ = round(fxh(f["seed"], kk, 180 + j) * (mw - w_))
                    y_ = round(fxh(f["seed"], kk, 190 + j) * (mh - h_))
                    out += [(f"drawbox@{L}{j}", "x", str(x_ if on else -20)), (f"drawbox@{L}{j}", "y", str(y_ if on else -20)),
                            (f"drawbox@{L}{j}", "w", str(w_ if on else 1)), (f"drawbox@{L}{j}", "h", str(h_ if on else 1))]
                return out
            chains.append(ch + f",format=rgba,split[{L}a][{L}b]")
            proc = {"neg": "negate", "white": "lutrgb=r=255:g=255:b=255",
                    "bleach": "colorchannelmixer=rr=0.2126:rg=0.7152:rb=0.0722:gr=0.2126:gg=0.7152:gb=0.0722:br=0.2126:bg=0.7152:bb=0.0722,lutrgb=r='val/2+128':g='val/2+128':b='val/2+128'"}[md]
            chains.append(f"[{L}b]{proc},format=rgba[{L}p]")
            boxes = ",".join(f"drawbox@{L}{j}=x=-20:y=-20:w=1:h=1:color=white:t=fill" for j in range(n))
            chains.append(f"color=c=black:s={mw}x{mh}:r={FPS},trim=end_frame={N + 1},format=rgba," + _fx2_cmd(tag, L, N, k0, cmd) + f",{boxes},format=gbrp,extractplanes=r[{L}k]")
            chains.append(f"[{L}p][{L}k]alphamerge,format=rgba[{L}q]")
            ch = f"[{L}a][{L}q]overlay=0:0:format=auto,format=rgba"
        elif key == "squares":                        # small squares flicker in
            n = 2 + round(f["sp"] * 10)
            szs = [max(2, round((0.01 + 0.035 * fxh(f["seed"], 0, 200 + j)) * mw)) for j in range(n)]
            cr, cg, cb = _fx2_hex(f.get("col") or "#ffffff")

            def cmd(k):
                on, kk = fx2_hit(f, k, 2, 0.1, 0.6)
                out = []
                for j in range(n):
                    show = on and fxh(f["seed"], kk, 210 + j) < 0.75
                    x_ = round(fxh(f["seed"], kk, 220 + j) * (mw - szs[j]))
                    y_ = round(fxh(f["seed"], kk, 230 + j) * (mh - szs[j]))
                    out += [(f"drawbox@{L}{j}", "x", str(x_ if show else -szs[j] - 20)), (f"drawbox@{L}{j}", "y", str(y_))]
                return out
            ch += ",format=rgba," + _fx2_cmd(tag, L, N, k0, cmd) + "," + ",".join(
                f"drawbox@{L}{j}=x=-{szs[j] + 20}:y=0:w={szs[j]}:h={szs[j]}:color=0x{cr:02x}{cg:02x}{cb:02x}@{min(1.0, f['a']):.4f}:t=fill" for j in range(n))
        elif key == "halftone":                       # ink dots sized by brightness (black and white, or one screen per colour)
            cell = fx2_halftone_cell(f["s"], mh)
            hsrc = fx2_input_png(fx2_halftone_pattern(mw, mh, cell), N, inputs, n_in)
            chains.append(ch + f",format=gbrp,split[{L}a][{L}b]")
            chains.append(f"{hsrc},format=gray,format=gbrp[{L}p]")
            luma = "colorchannelmixer=rr=0.2126:rg=0.7152:rb=0.0722:gr=0.2126:gg=0.7152:gb=0.0722:br=0.2126:bg=0.7152:bb=0.0722,"
            chains.append(f"[{L}b]{'' if f.get('m') == 'color' else luma}null[{L}l]")
            chains.append(f"[{L}l][{L}p]lut2=c0='clip((x-y)*6+128,0,255)':c1='clip((x-y)*6+128,0,255)':c2='clip((x-y)*6+128,0,255)'[{L}h]")
            mx_ = f"x*{1 - f['a']:.5f}+y*{f['a']:.5f}"
            ch = f"[{L}a][{L}h]lut2=c0='{mx_}':c1='{mx_}':c2='{mx_}',format=rgba"
        elif key == "grain":                          # the shared noise tile, moved every frame, blended in Overlay mode
            g = 1 + 2 * f["s"]
            gp, T = fx2_grain_big(mw, mh, g)
            gsrc = fx2_input_png(gp, N, inputs, n_in)
            cmd = _fx2_cmd(tag, L, N, k0, lambda k: [(f"crop@{L}", "x", str(math.floor(fxh(f["seed"], k, 1) * T))), (f"crop@{L}", "y", str(math.floor(fxh(f["seed"], k, 2) * T)))])
            chains.append(f"{gsrc},format=gray,{cmd},crop@{L}=w={mw}:h={mh}:x=0:y=0,format=gbrp[{L}g]")
            chains.append(ch + f",format=gbrp[{L}a]")
            op = min(1.0, f["a"] * 0.6)                  # Overlay blend (as a lookup table: the same sum as blend's overlay mode, much faster)
            ov = f"x+(if(lt(x,128),2*x*y/255,255-2*(255-x)*(255-y)/255)-x)*{op:.4f}"
            ch = f"[{L}a][{L}g]lut2=c0='{ov}':c1='{ov}':c2='{ov}',format=rgba"
        elif key == "dust":                           # one of 8 frames of dust / hairs / scratches, on some frames
            dsrc = fx2_input_png(fx2_tex("dust"), N, inputs, n_in)

            def cmd(k):
                on = fxh(f["seed"], k, 4) < 0.3 + 0.7 * f["s"]
                j = min(7, int(fxh(f["seed"], k, 3) * 8))
                return [(f"crop@{L}", "y", str(j * 540)), (f"colorchannelmixer@{L}", "aa", f"{min(1.0, f['a']) if on else 0:.4f}")]
            chains.append(f"{dsrc},format=rgba," + _fx2_cmd(tag, L, N, k0, cmd) +
                          f",crop@{L}=w=960:h=540:x=0:y=0,scale={mw}:{mh}:flags=bilinear,colorchannelmixer@{L}=aa=0[{L}d]")
            chains.append(ch + f",format=rgba[{L}a]")
            ch = f"[{L}a][{L}d]overlay=0:0:format=auto,format=rgba"
        elif key == "scan":                           # dark lines every few pixels; Roll moves them down
            per = max(2, round((2 + 10 * f["s"]) * mh / 1080))
            th = max(1, round(per * 0.45))
            col = f"black@{min(1.0, f['a']):.4f}"
            if f["sp"] > 0.01:
                ch += "," + _fx2_cmd(tag, L, N, k0, lambda k: [(f"drawgrid@{L}", "y", str(math.floor(k * f['sp'] * per * 0.5) % per))]) + \
                      f",format=rgba,drawgrid@{L}=x=-40:y=0:w=iw+80:h={per}:t={th}:color={col}"
            else:
                ch += f",format=rgba,drawgrid=x=-40:y=0:w=iw+80:h={per}:t={th}:color={col}"
    return ch


def fx2_depix_levels(f, mw, mh, D):
    """Depixelate: the block size shrinks (B0 (1 - p)^2), in steps; each step is (first frame, last frame, blocks across, down, blur)."""
    import math
    B0 = max(4.0, (8 + 56 * f["a"]) * mh / 1080)
    out = []
    for k in range(D):
        b = B0 * (1 - k / D) ** 2
        if b < 1.5:
            break
        e = round(math.log(b / B0) / math.log(0.72))
        q = B0 * 0.72 ** e
        nw, nh = max(1, int(mw / q)), max(1, int(mh / q))
        sig = round(f["a"] * 0.01 * mh * (q / B0) * 4) / 4      # (the blur steps with the blocks)
        if out and out[-1][2:] == (nw, nh, sig):
            out[-1] = (out[-1][0], k, nw, nh, sig)
        else:
            out.append((k, k, nw, nh, sig))
    return out


TL_FX = ("mirror", "flipv", "gkey", "kmirror", "mosaic", "zblur", "sharp", "rgb", "chroma", "glitch", "vhs", "bloom", "leak", "vig", "bars", "mblur", "shake", "pulse", "wiggle", "posterize") + FX2_ALL     # also the order they are applied in


def tl_parse_fx(fx):
    """Effects Library entries of one clip -> {type: {a, s}} (a = intensity 0..1, s = speed 0..1). Unknown / off ones drop out."""
    out = {}
    for e in (fx if isinstance(fx, list) else [])[:20]:
        if isinstance(e, dict) and e.get("t") in TL_FX and e.get("on", True):
            out[e["t"]] = {"a": _fnum(e.get("a"), 50, 0, 100) / 100, "s": _fnum(e.get("s"), 50, 0, 100) / 100}
            if e["t"] in FX2_ALL:                         # the second wave: third slider, random seed, mode, colours
                q = out[e["t"]]
                q["sp"] = _fnum(e.get("sp"), 50, 0, 100) / 100
                q["seed"] = int(_fnum(e.get("seed"), 1, 0, 10 ** 9))
                ms = FX2_MODES.get(e["t"])
                if ms:
                    q["m"] = e.get("m") if e.get("m") in ms else ms[0]
                for ck in ("col", "col2"):
                    if re.fullmatch(r"#[0-9a-fA-F]{6}", str(e.get(ck) or "")):
                        q[ck] = e[ck]
            if e["t"] == "posterize":
                out[e["t"]]["fps"] = int(_fnum(e.get("fps"), 12, 1, FPS))
            if e["t"] == "mosaic":
                out[e["t"]]["block"] = _fnum(e.get("block"), 12, 2, 96)
            if isinstance(e.get("win"), list):               # only for these local frames (a transition's motion blur)
                out[e["t"]]["win"] = [(int(_fnum(w[0], 0, 0, 10 ** 7)), int(_fnum(w[1], 0, 0, 10 ** 7))) for w in e["win"][:96]
                                      if isinstance(w, (list, tuple)) and len(w) == 2]
            if e["t"] == "gkey":                           # Green Screen: the colour to remove
                col = str(e.get("col") or "")
                out["gkey"]["col"] = col[1:] if re.fullmatch(r"#[0-9a-fA-F]{6}", col) else "00ff00"
                out["gkey"]["sp"] = _fnum(e.get("sp"), 0, 0, 100) / 100      # Spill Suppression
    return out


def tl_posterize_filter(fps, frames):
    """Sample timeline frames at fps, hold each sample, and return exactly frames at 30 fps.

    Use the same sample boundaries as the preview: for local frame k, display the
    picture sampled at floor(k * fps / FPS) * FPS / fps.  Chaining two fps filters
    shifts some boundaries because FFmpeg rounds their timestamps independently,
    especially at rates that do not divide 30.
    """
    rate = int(_fnum(fps, 12, 1, FPS))
    count = max(1, int(frames))
    # Keep input frames at their original 30 fps timestamps.  Select exactly
    # source frame floor(j * FPS / rate) for each low-rate sample j, then give
    # those selected pictures evenly-spaced timestamps before holding them at
    # the timeline rate.  ceil/floor are FFmpeg expression functions.
    sample = f"floor(ceil(n*{rate}/{FPS})*{FPS}/{rate})"
    return (f"select='eq(n,{sample})',settb=expr=1/{rate},setpts=N,"
            f"tpad=stop_mode=clone:stop_duration=5,fps=fps={FPS}:start_time=0:round=up,"
            f"trim=end_frame={count},setpts=PTS-STARTPTS")


def tl_parse_style(o):
    """Clip Style (Timeline): outline + rounded corners (in % of the picture's short side) and a drop shadow / glow (frame px)."""
    if not isinstance(o, dict):
        return None
    col = lambda v, d: v if isinstance(v, str) and re.fullmatch(r"#[0-9a-fA-F]{6}", v) else d
    st = {"ow": _fnum(o.get("ow"), 0, 0, 25), "oc": col(o.get("oc"), "#ffffff"), "oo": _fnum(o.get("oo"), 100, 0, 100), "rad": _fnum(o.get("rad"), 0, 0, 50),
          "sd": _fnum(o.get("sd"), 0, 0, 400), "sa": _fnum(o.get("sa"), 135, 0, 360), "sb": _fnum(o.get("sb"), 0, 0, 200),
          "so": _fnum(o.get("so"), 0, 0, 100), "sc": col(o.get("sc"), "#000000")}
    return st if (st["ow"] > 0 or st["rad"] > 0 or st["so"] > 0) else None


def tl_style_pngs(w, h, st, rad_on, tag, li):
    """(mask png or None, ring png or None) for a w x h picture: white rounded box on black; the outline ring on transparent."""
    from PIL import Image, ImageDraw
    m = min(w, h)
    K = 2 if max(w, h) <= 2400 else 1                    # drawn at 2x, shrunk: smooth edges
    r = st["rad"] / 100 * m * K if rad_on else 0
    ow = st["ow"] / 100 * m * K
    out = [None, None]
    if r > 0.5:
        im = Image.new("L", (w * K, h * K), 0)
        ImageDraw.Draw(im).rounded_rectangle([0, 0, w * K - 1, h * K - 1], radius=r, fill=255)
        out[0] = f"{tag}_stm{li}.png"
        im.resize((w, h), Image.LANCZOS).save(out[0])
    if ow > 0.3:
        c = st["oc"]
        rgb = (int(c[1:3], 16), int(c[3:5], 16), int(c[5:7], 16))
        full = Image.new("L", (w * K, h * K), 0)
        ImageDraw.Draw(full).rounded_rectangle([0, 0, w * K - 1, h * K - 1], radius=r, fill=255)
        hole = Image.new("L", (w * K, h * K), 0)
        ImageDraw.Draw(hole).rounded_rectangle([ow, ow, w * K - 1 - ow, h * K - 1 - ow], radius=max(0, r - ow), fill=255)
        from PIL import ImageChops
        a = ImageChops.subtract(full, hole).resize((w, h), Image.LANCZOS)
        if st.get("oo", 100) < 100:
            a = a.point(lambda v: round(v * st.get("oo", 100) / 100))
        ring = Image.new("RGBA", (w, h), rgb + (0,))
        ring.putalpha(a)
        out[1] = f"{tag}_str{li}.png"
        ring.save(out[1])
    return out


def tl_outline_kernel(w, h, st, tag, li):
    """White circular morphology kernel for a cut-out subject's alpha outline."""
    from PIL import Image, ImageDraw
    radius = max(1, int(round(st["ow"] / 100 * min(w, h))))
    radius = min(radius, max(1, min(w, h) // 4))
    size = radius * 2 + 1
    kernel = Image.new("L", (size, size), 0)
    ImageDraw.Draw(kernel).rectangle((0, 0, size - 1, size - 1), fill=255)
    path = f"{tag}_stk{li}.png"
    kernel.save(path)
    return path


def tl_outline_color(w, h, st, tag, li):
    """Solid RGB plate used to tint the alpha ring in the export filter graph."""
    from PIL import Image
    c = st.get("oc", "#ffffff")
    path = f"{tag}_stc{li}.png"
    Image.new("RGB", (w, h), (int(c[1:3], 16), int(c[3:5], 16), int(c[5:7], 16))).save(path)
    return path


def tl_fx_shake(f, T):
    """Shake: (dx, dy) in frame px as expressions of T (clip-local seconds). Same numbers as the preview."""
    amp, hz = f["a"] * 40, 2 + f["s"] * 14
    return (f"{amp:.4f}*(0.6*sin(2*PI*{hz:.4f}*{T})+0.4*sin(2*PI*{hz * 1.7:.4f}*{T}+1.3))",
            f"{amp:.4f}*(0.6*cos(2*PI*{hz * 1.3:.4f}*{T}+0.7)+0.4*cos(2*PI*{hz * 2.1:.4f}*{T}))")


def tl_fx_pulse(f, T):
    """Pulse: a zoom punch that repeats, 1 + z * exp(-6 * phase)."""
    z, per = f["a"] * 0.20, 1.2 - f["s"] * 1.0
    return f"(1+{z:.5f}*exp(-6*mod({T},{per:.5f})/{per:.5f}))"


def gkey_numbers(f):
    """Green Screen sliders -> (similarity, blend) of FFmpeg's colorkey: Threshold 0..100 % = 0.02..0.60, Softness 0..100 % = 0..0.40."""
    return 0.02 + f["a"] * 0.58, f["s"] * 0.40


def tl_adjust(cur, c, W, H, inputs, n_in, chains, li, tag):
    """An Adjustment Layer: its effects, colour and blur are applied to everything under it (the picture so far), for as long as it lasts.
    off = frames of it that lie before the piece being rendered: every keyframe, window and random pattern goes on from there."""
    p, s, N, off = c["p"], c["start"], c["dur"], int(c.get("off") or 0)
    chains.append(f"{cur}split[ajA{li}][ajB{li}]")
    ch = f"[ajB{li}]trim=start_frame={s}:end_frame={s + N},setpts=PTS-STARTPTS,format=rgba"
    lead = s > 0
    fxm = {k: v for k, v in (p.get("fx") or {}).items() if k != "gkey"}
    if fxm:
        ch = tl_fx_source(fxm, ch, W, H, N, inputs, n_in, chains, f"J{li}", tag, off)
    if p["hue"] or p["sat"] or p["bri"]:
        ch += "," + tl_color_matrix(p["hue"], p["sat"], p["bri"])
    if p.get("grade"):
        ch += "," + ",".join(grade_filters(p["grade"])) + ",format=rgba"
    if p["blur"] > 0:
        ch += f",gblur=sigma={p['blur']:.3f}"
    fxa = p.get("fx") or {}
    on = lambda k: fxa.get(k) and fxa[k]["a"] > 0
    moved = any(k in c["kf"] for k in ("pos", "scale", "rot")) or on("shake") or on("pulse") or on("wiggle") or abs(p["scale"] - 100) > 1e-6 \
        or abs(p["rot"]) > 1e-6 or abs(p["pos"][0] - W / 2) > 1e-6 or abs(p["pos"][1] - H / 2) > 1e-6
    xo, yo = "0", "0"
    if moved:
        t0 = f"(t+{off / FPS:.6f})" if off else "t"
        ROT = kf_expr(c, "rot", t0) + (f"+{tl_fx_wiggle(fxa['wiggle'], t0)}" if on("wiggle") else "")
        SC = f"({kf_expr(c, 'scale', t0)}/100)" + (f"*{tl_fx_pulse(fxa['pulse'], t0)}" if on("pulse") else "")
        PX, PY = kf_expr(c, "pos", "T", 0), kf_expr(c, "pos", "T", 1)
        if on("shake"):
            sdx, sdy = tl_fx_shake(fxa["shake"], "T")
            PX, PY = f"({PX}+{sdx})", f"({PY}+{sdy})"
        ch += (f",format=rgba,rotate=a='({ROT})*PI/180':ow=iw:oh=ih:c=black@0,"
               f"scale=w='max(2,trunc({W}*{SC}/2)*2)':h='max(2,trunc({H}*{SC}/2)*2)':eval=frame:flags=bilinear")
        TT = f"(t-{(s - off) / FPS:.6f})"
        xo, yo = f"({PX})-w/2".replace("T", TT), f"({PY})-h/2".replace("T", TT)
    if "opacity" in c["kf"]:
        cmd = f"{tag}_ajo{li}.txt"
        with open(cmd, "w", encoding="utf-8") as fh:
            for k in range(N):
                fh.write(f"{k / FPS:.6f} colorchannelmixer@ajo{li} aa {kf_value(c, 'opacity', k + off) / 100:.5f};\n")
        ch += f",format=rgba,sendcmd=f='{os.path.relpath(cmd, UPLOAD_DIR).replace(chr(92), '/')}',colorchannelmixer@ajo{li}=aa={kf_value(c, 'opacity', off) / 100:.5f}"
    elif p["opacity"] < 99.99:
        ch += f",format=rgba,colorchannelmixer=aa={p['opacity'] / 100:.5f}"
    if lead:
        # The layer's copy of the picture only starts at frame s. Without anything before it, the overlay below would wait for that
        # first frame and hold EVERY earlier frame of the film in memory meanwhile (gigabytes on a long edit). So the copy is given
        # s clear frames in front: the two streams run side by side from frame 0 and nothing queues up.
        chains.append(ch + f",tpad=start={s}:start_mode=add:color=black@0[ajC{li}]")       # (tpad hands out its clear frames at once and moves the real ones s frames later)
    else:
        chains.append(ch + f",setpts='PTS+floor({s / FPS:.9f}/TB+0.5)'[ajC{li}]")
    chains.append(f"[ajA{li}][ajC{li}]overlay=x='{xo}':y='{yo}':eval=frame:eof_action=pass:format=gbrp:"
                  f"enable='between(t,{(s - 0.5) / FPS:.6f},{(s + N - 0.5) / FPS:.6f})'[v{li}]")
    return f"[v{li}]"


_TL_FX_RUN = ("mirror", "flipv", "gkey", "kmirror") + FX2_GEO + ("mosaic", "zblur", "sharp", "rgb", "chroma", "glitch", "vhs", "bloom", "leak") + FX2_POST + ("vig", "bars")   # the order they are drawn in


def tl_fx_source(fx, ch, mw, mh, N, inputs, n_in, chains, li, tag, k0=0):
    """All effects of one layer. An effect that only runs on some frames (its `win`: a Slam's colour split on the hit frames) is made next to
    the picture and switched in on those frames; everything else goes through _tl_fx_source in one go."""
    if not any(f.get("win") for k, f in fx.items() if k != "mblur"):
        return _tl_fx_source(fx, ch, mw, mh, N, inputs, n_in, chains, li, tag, k0)
    runs = []
    for key in _TL_FX_RUN:
        if key in fx:
            w = tuple(fx[key].get("win") or ())
            if runs and runs[-1][0] == w:
                runs[-1][1][key] = fx[key]
            else:
                runs.append((w, {key: fx[key]}))
    for ri, (win, part) in enumerate(runs):
        lab = f"{li}r{ri}"
        if not win:
            ch = _tl_fx_source(part, ch, mw, mh, N, inputs, n_in, chains, lab, tag, k0)
            continue
        on = [(max(0, a - k0), min(N - 1, b - k0)) for a, b in win if b >= k0 and a - k0 < N]
        if not on:
            continue
        chains.append(ch + f",split[wfA{lab}][wfB{lab}]")
        q = _tl_fx_source(part, f"[wfB{lab}]null", mw, mh, N, inputs, n_in, chains, lab, tag, k0)
        chains.append(f"{q},format=gbrap[wfC{lab}]")
        chains.append(f"[wfA{lab}]format=gbrap[wfD{lab}]")
        ch = f"[wfD{lab}][wfC{lab}]blend=all_mode=normal:all_opacity=0:enable='" + "+".join(f"between(n,{a},{b})" for a, b in on) + "',format=rgba"
    return ch


def _tl_fx_source(fx, ch, mw, mh, N, inputs, n_in, chains, li, tag, k0=0):
    """The picture effects, applied to the clip's own frame (mw x mh, RGBA) before crop / scale / position.
    Preserve the effective alpha after keying, mirroring and optional mosaic; later colour stylizers may not alter it."""
    if "mirror" in fx:
        ch += ",hflip"
    if "flipv" in fx:
        ch += ",vflip"
    f = fx.get("gkey")
    if f:                                              # Green Screen (chroma key): every pixel close to that colour turns see-through.
        sim, bl = gkey_numbers(f)                      # (the page uses the same two numbers and the same distance formula)
        ch += f",colorkey=0x{f.get('col', '00ff00')}:{sim:.4f}:{bl:.4f}"
        sp, kc = f.get("sp") or 0, f.get("col", "00ff00")
        kr_, kg_, kb_ = int(kc[0:2], 16), int(kc[2:4], 16), int(kc[4:6], 16)
        if sp > 0 and max(kg_, kb_) > kr_:             # Spill Suppression: the key colour's glow on skin / hair is pulled back to neutral
            ty = "green" if kg_ >= kb_ else "blue"     # (what the green has more of than the average of the other two is taken out)
            ch += f",despill=type={ty}:mix=0.5:expand=0:red=0:green={-sp if ty == 'green' else 0:.4f}:blue={-sp if ty == 'blue' else 0:.4f}:brightness=0:alpha=0,format=rgba"
    if "kmirror" in fx:                                # Mirror: the left half reflected onto the right
        hw = max(1, mw // 2)
        chains.append(ch + f",split[kmA{li}][kmB{li}]")
        chains.append(f"[kmB{li}]crop={hw}:{mh}:0:0,hflip[kmR{li}]")
        chains.append(f"[kmA{li}]crop={hw}:{mh}:0:0[kmL{li}]")
        ch = f"[kmL{li}][kmR{li}]hstack=inputs=2,scale={mw}:{mh}:flags=bilinear,setsar=1,format=rgba"
    if any(k in fx for k in FX2_GEO):                 # Slice / Stretch / Drip / Wave / Swirl / Bulge / Kaleidoscope / Mirror Tile (the matte moves with them)
        ch = fx2_geo(fx, ch, mw, mh, N, inputs, n_in, chains, li, tag, k0)
    # Save the post-key/mirror matte before any colour or pixel effects. Mosaic
    # is intentionally applied to colour; restoring this alpha keeps soft
    # source/matte edges from changing as a side effect of resampling.
    alpha_mask = f"tlfxalpha{li}"
    chains.append(ch + f",split=2[tlfxsrc{li}][tlfxwork{li}]")
    chains.append(f"[tlfxsrc{li}]alphaextract[{alpha_mask}]")
    ch = f"[tlfxwork{li}]null"
    f = fx.get("mosaic")
    if f and f["a"] > 0:
        # Down/up-scale with nearest-neighbour sampling. Blend in RGBA so a
        # transparent cut-out keeps the same block structure on its edge.
        block = max(2, min(96, int(round(f.get("block", 12)))))
        bw, bh = max(1, (mw + block - 1) // block), max(1, (mh + block - 1) // block)
        chains.append(ch + f",split=2[moA{li}][moB{li}]")
        chains.append(f"[moB{li}]scale={bw}:{bh}:flags=area,scale={mw}:{mh}:flags=neighbor[moP{li}]")
        mix = f["a"]
        ch = (f"[moA{li}][moP{li}]blend=all_expr='A*(1-{mix:.6f})+B*{mix:.6f}':shortest=1,format=rgba")
    # Start with a pass-through filter so subsequent comma-prefixed filters
    # always attach to a real filter rather than an empty chain.
    f = fx.get("zblur")
    if f and f["a"] > 0:
        chains.append(ch + f",split=4[tzA{li}][tzB{li}][tzC{li}][tzD{li}]")
        labs = [f"[tzA{li}]"]
        for j, lab in enumerate(("B", "C", "D"), 1):
            k = 1 + f["a"] * 0.08 * j / 3
            chains.append(f"[tz{lab}{li}]scale={int(round(mw * k / 2) * 2)}:{int(round(mh * k / 2) * 2)}:flags=bilinear,crop={mw}:{mh}[tz{lab}c{li}]")
            labs.append(f"[tz{lab}c{li}]")
        ch = "".join(labs) + "mix=inputs=4:weights='4 3 2 1',format=rgba"
    f = fx.get("sharp")
    if f and f["a"] > 0:                               # Sharpen: a 3x3 unsharp kernel (the page runs the same numbers: tlSharpK)
        K = max(1, round(30 * f["a"]))
        m = f"0 -{K} 0 -{K} {20 + 4 * K} -{K} 0 -{K} 0"
        ch += f",format=gbrap,convolution=0m='{m}':1m='{m}':2m='{m}':0rdiv=0.05:1rdiv=0.05:2rdiv=0.05,format=rgba"
    f = fx.get("rgb")
    if f and f["a"] > 0:
        A = max(1, round(f["a"] * 0.02 * mw))
        ch += f",format=gbrap,rgbashift=rh={-A}:bh={A},format=rgba"
    f = fx.get("chroma")
    if f and f["a"] > 0:                               # Chromatic aberration: red and green magnified a touch more than blue, from the centre
        e = f["a"] * 0.012
        chains.append(ch + f",split=3[caB{li}][caG{li}][caR{li}]")
        for lab, k, keep in (("G", 1 + e, "rr=0:gg=1:bb=0"), ("R", 1 + 2 * e, "rr=1:gg=0:bb=0")):
            sw_, sh_ = int(round(mw * k / 2) * 2), int(round(mh * k / 2) * 2)
            chains.append(f"[ca{lab}{li}]scale={sw_}:{sh_}:flags=bilinear,crop={mw}:{mh},colorchannelmixer={keep},format=gbrap[ca{lab}c{li}]")
        chains.append(f"[caB{li}]colorchannelmixer=rr=0:gg=0:bb=1,format=gbrap[caBc{li}]")
        chains.append(f"[caBc{li}][caGc{li}]blend=c0_mode=addition:c1_mode=addition:c2_mode=addition:c3_mode=normal[caX{li}]")
        ch = f"[caX{li}][caRc{li}]blend=c0_mode=addition:c1_mode=addition:c2_mode=addition:c3_mode=normal,format=rgba"
    f = fx.get("glitch")
    if f and f["a"] > 0:
        A = max(2, round(f["a"] * 0.03 * mw))
        A2, P, B = max(1, A // 2), max(8, round(60 - f["s"] * 50)), 4
        ch += (f",format=gbrap,rgbashift=rh={-A}:bh={A}:enable='lt(mod(n+{k0},{P}),{B})*eq(mod(n+{k0},2),0)',"
               f"rgbashift=rh={A2}:bh={-A2}:gv={max(1, A2 // 2)}:enable='lt(mod(n+{k0},{P}),{B})*eq(mod(n+{k0},2),1)',format=rgba")
    f = fx.get("vhs")
    if f and f["a"] > 0:
        A = max(1, round(f["a"] * 0.006 * mw))
        per = max(2, round(mh / 270))
        ch += (f",format=gbrap,rgbashift=rh={-A}:bh={A},noise=alls={round(f['a'] * 24)}:allf=t,format=rgba,"
               + tl_color_matrix(0, -30 * f["a"], 0) +
               f",drawgrid=x=-4:y=0:w=iw+8:h={per}:t={max(1, per // 4)}:color=black@{0.32 * f['a']:.3f}")
    f = fx.get("bloom")
    if f and f["a"] > 0:                               # Bloom / glow: a blurred copy screened back over the picture
        chains.append(ch + f",format=gbrap,split[blA{li}][blB{li}]")
        chains.append(f"[blB{li}]gblur=sigma={0.02 * mw:.3f}:steps=2[blC{li}]")
        ch = (f"[blA{li}][blC{li}]blend=c0_mode=screen:c1_mode=screen:c2_mode=screen:c3_mode=normal:"
              f"c0_opacity={0.8 * f['a']:.4f}:c1_opacity={0.8 * f['a']:.4f}:c2_opacity={0.8 * f['a']:.4f}:c3_opacity=0,format=rgba")
    f = fx.get("leak")
    if f and f["a"] > 0:
        lw = 480
        lh = max(2, int(round(lw * mh / mw / 2) * 2))
        per = 6 - f["s"] * 5
        al = lambda k: f["a"] * (0.5 - 0.5 * _math.cos(2 * _math.pi * ((k + k0) / FPS) / per))
        cmd = f"{tag}_tlk{li}.txt"
        with open(cmd, "w", encoding="utf-8") as fh:
            last = None
            for k in range(N + 1):
                v = round(al(k), 4)
                if v != last:
                    fh.write(f"{k / FPS:.6f} colorchannelmixer@tlk{li} aa {v:.4f};\n")
                    last = v
        inputs.extend(["-loop", "1", "-framerate", str(FPS), "-t", f"{N / FPS + 1:.4f}", "-i", os.path.relpath(leak_png(lw, lh), UPLOAD_DIR).replace(chr(92), "/")])
        idx = n_in[0]
        n_in[0] += 1
        chains.append(ch + f"[tlkS{li}]")
        chains.append(f"[{idx}:v]format=rgba,scale={mw}:{mh}:flags=bilinear,trim=end_frame={N + 1},setpts=PTS-STARTPTS,"
                      f"sendcmd=f='{os.path.relpath(cmd, UPLOAD_DIR).replace(chr(92), '/')}',colorchannelmixer@tlk{li}=aa={al(0):.4f}[tlkL{li}]")
        ch = f"[tlkS{li}][tlkL{li}]overlay=0:0:eof_action=repeat:format=auto,format=rgba"
    if any(k in fx for k in FX2_POST):
        ch = fx2_post(fx, ch, mw, mh, N, inputs, n_in, chains, li, tag, k0)
    f = fx.get("vig")
    if f and f["a"] > 0:                               # Vignette: black, strongest in the corners (same curve as the page: a^2 * d^2.2)
        vw, vh = 192, max(2, int(round(192 * mh / mw / 2) * 2))
        chains.append(ch + f"[vgS{li}]")
        chains.append(f"color=c=black:s={vw}x{vh}:r={FPS},format=rgba,trim=end_frame=1,"
                      f"geq=r=0:g=0:b=0:a='255*{f['a']:.4f}*pow(hypot((X+0.5-W/2)/(W/2),(Y+0.5-H/2)/(H/2))/1.41421,2.2)',"
                      f"scale={mw}:{mh}:flags=bilinear,loop=loop=-1:size=1:start=0,trim=end_frame={N + 1},setpts=N/{FPS}/TB[vgM{li}]")
        ch = f"[vgS{li}][vgM{li}]overlay=0:0:eof_action=repeat:format=auto,format=rgba"
    f = fx.get("bars")
    if f and f["a"] > 0:
        B = max(1, round(f["a"] * 0.18 * mh))
        ch += f",drawbox=x=0:y=0:w=iw:h={B}:color=black:t=fill,drawbox=x=0:y=ih-{B}:w=iw:h={B}:color=black:t=fill"
    chains.append(ch + f"[tlfxcolor{li}]")
    chains.append(f"[tlfxcolor{li}][{alpha_mask}]alphamerge,format=rgba[tlfxout{li}]")
    ch = f"[tlfxout{li}]null"            # (a real filter, so callers can go on with ",...")
    return ch


def tl_parse_curve(cv, dur, kind):
    """A clip's speed graph (the Beat Sync keyframe graph, on a timeline clip). None when off."""
    if not isinstance(cv, dict) or not cv.get("on") or kind in ("audio", "text"):
        return None
    raw = list(cv.get("v") or [])[:CURVE_NMAX]
    if len(raw) < 2:
        return None
    vv = [min(10.0, max(0.1, float(x))) for x in raw]
    return {"v": vv, "u": curve_nodes(cv.get("u"), len(vv)), "ease": bool(cv.get("ease", True)), "L": int(dur)}


def tl_curve_pts(cv, N, off):
    """setpts expression that plays the source along the speed graph: output time as a piecewise-linear
    function of source time (the graph's offset table, inverted). `off` = seconds before the in-point in the input."""
    _, O = curve_table(cv, N)
    step = max(1, -(-N // 90))
    ks = list(range(0, N, step)) + [N]
    S = f"(PTS*TB-{off:.6f})"
    expr = None
    for j in range(len(ks) - 2, -1, -1):
        k0, k1 = ks[j], ks[j + 1]
        o0, o1 = O[k0], O[k1]
        piece = f"({k0 / FPS:.6f}+({S}-{o0:.6f})*{(k1 - k0) / FPS / max(1e-6, o1 - o0):.6f})"
        expr = piece if expr is None else f"if(lt({S},{o1:.6f}),{piece},{expr})"
    return f"setpts='{expr}/TB'", O[N]


def tl_scale_props(c):
    return ("scale", "scale") if c["p"]["uniform"] else ("scaleW", "scaleH")


def tl_color_matrix(hue, sat, bri):
    """Hue / saturation / brightness as one RGB matrix: the exact CSS filter maths
    (hue-rotate, saturate, brightness), so the render matches the preview."""
    import math
    a = math.radians(hue)
    ca, sa = math.cos(a), math.sin(a)
    Hm = [[0.213 + ca * 0.787 - sa * 0.213, 0.715 - ca * 0.715 - sa * 0.715, 0.072 - ca * 0.072 + sa * 0.928],
          [0.213 - ca * 0.213 + sa * 0.143, 0.715 + ca * 0.285 + sa * 0.140, 0.072 - ca * 0.072 - sa * 0.283],
          [0.213 - ca * 0.213 - sa * 0.787, 0.715 - ca * 0.715 + sa * 0.715, 0.072 + ca * 0.928 + sa * 0.072]]
    s = 1 + sat / 100.0
    Sm = [[0.213 + 0.787 * s, 0.715 - 0.715 * s, 0.072 - 0.072 * s],
          [0.213 - 0.213 * s, 0.715 + 0.285 * s, 0.072 - 0.072 * s],
          [0.213 - 0.213 * s, 0.715 - 0.715 * s, 0.072 + 0.928 * s]]
    b = 1 + bri / 100.0
    mul = lambda A, B: [[sum(A[i][k] * B[k][j] for k in range(3)) for j in range(3)] for i in range(3)]
    M = mul(Sm, Hm)                                   # CSS order: hue-rotate, then saturate, then brightness
    M = [[v * b for v in row] for row in M]
    n = "rgb"
    return "colorchannelmixer=" + ":".join(f"{n[i]}{n[j]}={M[i][j]:.6f}" for i in range(3) for j in range(3))


def tl_source(c, inputs, n_in):
    """Input + chain that yields exactly c['dur'] frames (30 fps, timeline-local) of the clip's picture."""
    m, N = c["media"], c["dur"]
    if m["kind"] == "photo":
        inputs.extend(["-framerate", str(FPS), "-i", os.path.basename(m["path"])])
        idx = n_in[0]
        n_in[0] += 1
        return idx, f"[{idx}:v]loop=loop=-1:size=1,trim=end_frame={N + 1},setpts=PTS-STARTPTS"
    sp, cs = c["speed"], c["in"]
    s0 = max(0.0, cs - SEEK_MARGIN)
    need = N * sp / FPS
    cshift = None
    slowed = sp < 0.99 or bool(c.get("curve") and min(c["curve"]["v"]) < 0.99)
    if c.get("flow", True) and slowed and m["kind"] == "video":
        # Optical flow slow motion (as in Beat Sync): frames built along the motion, then played 1:1
        O = curve_table(c["curve"], N + 1)[1] if c.get("curve") else [k * sp / FPS for k in range(N + 2)]
        v0 = m.get("v0", 0)
        if cs + O[N] < (m.get("duration") or 0) - 0.02:
            fp = flow_retime(m["path"], [v0 + cs + O[k] for k in range(N + 1)], m.get("fps") or 30.0)
            if fp:
                inputs.extend(["-i", fp])
                idx = n_in[0]
                n_in[0] += 1
                return idx, (f"[{idx}:v]setpts=PTS-STARTPTS,fps={FPS},tpad=stop_mode=clone:stop_duration=5,"
                             f"trim=end_frame={N + 1},setpts=PTS-STARTPTS")
    if c.get("curve"):                       # speed graph: the frames follow the graph's own time map
        cshift, need = tl_curve_pts(c["curve"], N, cs - s0 + 0.001)
    loop = ["-stream_loop", "-1"] if m["kind"] == "gif" else []
    inputs.extend(["-threads", DECODER_THREADS, "-ss", f"{s0 + m.get('v0', 0):.6f}"] + loop +
                  ["-t", f"{cs - s0 + need + 1.0:.6f}", "-i", os.path.basename(m["path"])])
    idx = n_in[0]
    n_in[0] += 1
    off = cs - s0 + 0.001          # frame k shows the latest source frame at or before in + k*speed/30
    shift = cshift or (f"setpts=PTS-{off:.6f}/TB" if sp == 1 else f"setpts=(PTS-{off:.6f}/TB)/{sp:.6f}")
    return idx, (f"[{idx}:v]{shift},fps={FPS}:round=up,trim=start=0,setpts=PTS-STARTPTS,"
                 f"tpad=stop_mode=clone:stop_duration=5,trim=end_frame={N + 1},setpts=PTS-STARTPTS")   # (+1: the overlay never runs dry on the last frame)


def tl_mblur_sigma(c, k, a, k0, sp_):
    """Motion blur on frame k: blur (source px) across and down, from how far the clip moves until the next frame."""
    p0, p1 = kf_value(c, "pos", k), kf_value(c, "pos", k + 1)
    if not isinstance(p0, (list, tuple)):
        p0, p1 = c["p"]["pos"], c["p"]["pos"]
    s0, s1 = kf_value(c, sp_, k), kf_value(c, sp_, k + 1)
    m = c["media"]
    zoom = abs(s1 - s0) / 100 * k0 * max(m["w"], m["h"]) / 2 * 0.3   # a zoom smears too (a share of the edge speed)
    den = max(0.05, k0 * max(1.0, s0) / 100)
    return (min(120.0, a * 1.2 * (abs(p1[0] - p0[0]) + zoom) / den), min(120.0, a * 1.2 * (abs(p1[1] - p0[1]) + zoom) / den))


def tl_fx_wiggle(f, T):
    """Wiggle: the clip rocks left and right. Degrees as an expression of T (clip-local seconds)."""
    return f"({f['a'] * 8:.4f}*sin(2*PI*{0.5 + f['s'] * 5.5:.4f}*{T}))"


def tl_layer(c, W, H, inputs, n_in, chains, li, tag):
    """One video clip -> an RGBA layer + where/how it goes on the frame.
    Returns (label, overlay x expr, overlay y expr) in the layer's own time (T = clip-local seconds)."""
    m, p, N = c["media"], c["p"], c["dur"]
    idx, ch = tl_source(c, inputs, n_in)
    mw, mh = max(2, int(m["w"])), max(2, int(m["h"]))
    k0 = min(W / mw, H / mh)                                  # Scale 100 % = the clip fitted to the frame
    bw, bh = mw * k0, mh * k0
    cl, cr, ct, cb = p["crop"]
    px0, px1 = round(mw * cl / 100), mw - round(mw * cr / 100)
    py0, py1 = round(mh * ct / 100), mh - round(mh * cb / 100)
    px1, py1 = max(px0 + 2, px1), max(py0 + 2, py1)
    fx0, fx1, fy0, fy1 = px0 / mw, px1 / mw, py0 / mh, py1 / mh
    ax, ay = TL_ANCHORS[p["anchor"]]
    # A plain clip (nothing done to its own picture, nothing moving, no tilt, no crop): it is resized on the way in, in ONE pass together
    # with the change to RGBA. Otherwise a 4K clip on a 1080p timeline would first become a 4K RGBA picture (33 MB a frame) and only then
    # be made smaller: about three times the work for the same result.
    _sw, _sh = tl_scale_props(c)
    _st = p.get("style")
    direct = (m.get("kind") in ("video", "photo") and not p.get("bgr") and not (p.get("fx") or {}) and not (_st and (_st["ow"] > 0 or _st["rad"] > 0))
              and (px0, py0, px1, py1) == (0, 0, mw, mh) and not any(k_ in c["kf"] for k_ in (_sw, _sh, "rot", "pos")) and abs(p["rot"]) < 1e-6
              and not str(m.get("name") or "").lower().endswith((".png", ".webp", ".gif", ".mov", ".webm", ".tif", ".tiff")))
    if direct:
        _dw, _dh = max(1, round(bw * kf_value(c, _sw, 0) / 100)), max(1, round(bh * kf_value(c, _sh, 0) / 100))
        direct = (_dw, _dh) != (mw, mh)
    if direct:
        ch += f",scale={_dw}:{_dh}:flags={'lanczos' if _dw < mw else 'bicubic'},setsar=1,format=rgba"
    else:
        ch += f",scale={mw}:{mh},setsar=1,format=rgba"
    if p.get("bgr"):                                   # background removal: the matte becomes the alpha
        mc = dict(c, media=dict(m, **bgr_matte_clip(m["cid"], p["bgr"], m.get("name") or "a clip")))
        _, mch = tl_source(mc, inputs, n_in)
        # A removal matte is another alpha factor. Keep any alpha already in
        # the source (for example ProRes 4444) and multiply the two together.
        chains.append(ch + f"[tla{li}rgba]")
        chains.append(f"[tla{li}rgba]split=2[tla{li}src][tla{li}asrc]")
        chains.append(f"[tla{li}asrc]alphaextract[tla{li}sourcealpha]")
        chains.append(mch + f",scale={mw}:{mh}:flags=bicubic,{bgr_matte_filters(p['bgr'])}[tlm{li}]")
        chains.append(f"[tla{li}sourcealpha][tlm{li}]blend=all_mode=multiply[tla{li}alpha]")
        ch = f"[tla{li}src][tla{li}alpha]alphamerge,format=rgba"
        bg = bgr_background(p["bgr"], mw, mh, N, inputs, n_in, chains, f"tlg{li}")
        if bg:
            chains.append(ch + f"[tlf{li}]")
            ch = f"{bg}[tlf{li}]overlay=shortest=1:format=auto,format=rgba"
    fxm = p.get("fx") or {}
    still = (m.get("kind") == "photo" and not any(k_ in _TL_MOVING_FX or f_.get("win") for k_, f_ in fxm.items() if k_ != "mblur")
             and not (isinstance(p.get("bgr"), dict) and p["bgr"].get("on") and p["bgr"].get("bg", "transparent") not in ("transparent", "color")))
    if fxm:                                            # Effects Library: on the clip's own picture, before crop / scale
        ch = tl_fx_source(fxm, ch, mw, mh, N, inputs, n_in, chains, li, tag)
    pt = fxm.get("posterize")
    if pt:
        # Sample the already-retimed clip picture, then hold those samples at the timeline rate.
        # This leaves clip duration, speed curves, and the separately-rendered audio stream alone.
        ch += "," + tl_posterize_filter(pt.get("fps"), N)
    if not c.get("mb") and fxm.get("mblur") and fxm["mblur"]["a"] > 0:       # the Motion Blur effect = sampled motion blur (below)
        c["mb"] = {"a": min(1.0, fxm["mblur"]["a"]), "win": [tuple(w_) for w_ in fxm["mblur"]["win"]] if fxm["mblur"].get("win") else None}
    if False:
        # Motion blur: every frame is smeared along the way the clip is moving right then (speed from its keyframes)
        cmd = f"{tag}_mb{li}.txt"
        sp_ = tl_scale_props(c)[0]
        with open(cmd, "w", encoding="utf-8") as fh:
            last = None
            for k in range(N):
                win = fxm["mblur"].get("win")
                sx_, sy_ = tl_mblur_sigma(c, k, fxm["mblur"]["a"], k0, sp_) if not win or any(w0 - 1 <= k <= w1 + 1 for w0, w1 in win) else (0, 0)
                v = (round(sx_, 2), round(sy_, 2))
                if v != last:
                    fh.write(f"{k / FPS:.6f} gblur@mb{li} sigma {max(0.01, v[0]):.2f}, gblur@mb{li} sigmaV {max(0.01, v[1]):.2f};\n")
                    last = v
        ch += f",sendcmd=f='{os.path.relpath(cmd, UPLOAD_DIR).replace(chr(92), '/')}',gblur@mb{li}=sigma=0.01:sigmaV=0.01:steps=2"
    if (px0, py0, px1, py1) != (0, 0, mw, mh):
        ch += f",crop={px1 - px0}:{py1 - py0}:{px0}:{py0}"           # crop: the picture shrinks, nothing moves
    if p["hue"] or p["sat"] or p["bri"]:
        ch += "," + tl_color_matrix(p["hue"], p["sat"], p["bri"])
    if p.get("grade"):                                 # Colour: Lift / Gamma / Gain, then the LUT (after Hue / Sat / Brightness)
        ch += "," + ",".join(grade_filters(p["grade"])) + ",format=rgba"
    st = p.get("style")
    if st and (st["ow"] > 0 or st["rad"] > 0):          # Clip Style: rounded corners, then the outline (inside the edge), on the cropped picture
        mpng, rpng = tl_style_pngs(px1 - px0, py1 - py0, st, not p.get("bgr"), tag, li)
        bgr = p.get("bgr")
        cutout_outline = st["ow"] > 0 and isinstance(bgr, dict) and bgr.get("on", True) and bgr.get("bg", "transparent") == "transparent"
        for png, kind_ in ((mpng, "m"), (rpng, "r")):
            if not png or (cutout_outline and kind_ == "r"):
                continue
            inputs.extend(["-loop", "1", "-framerate", str(FPS), "-t", f"{N / FPS + 1:.4f}", "-i", os.path.relpath(png, UPLOAD_DIR).replace(chr(92), "/")])
            idx = n_in[0]
            n_in[0] += 1
            chains.append(ch + f"[tsA{kind_}{li}]")
            if kind_ == "m":
                chains.append(f"[{idx}:v]format=gray,trim=end_frame={N + 1},setpts=PTS-STARTPTS[tsB{kind_}{li}]")
                ch = f"[tsA{kind_}{li}][tsB{kind_}{li}]alphamerge,format=rgba"
            else:
                chains.append(f"[{idx}:v]format=rgba,trim=end_frame={N + 1},setpts=PTS-STARTPTS[tsB{kind_}{li}]")
                ch = f"[tsA{kind_}{li}][tsB{kind_}{li}]overlay=0:0:eof_action=repeat:format=auto,format=rgba"
        # A background-removed clip's border must follow the actual, changing
        # subject matte. Derive a soft ring from this frame's alpha, then place
        # it under the graded subject. Opaque RVM background modes retain the
        # existing rectangular style because their alpha is intentionally full.
        if cutout_outline:
            ow, oh = px1 - px0, py1 - py0
            kernel = tl_outline_kernel(ow, oh, st, tag, li)
            color = tl_outline_color(ow, oh, st, tag, li)
            for path, label in ((kernel, "k"), (color, "c")):
                inputs.extend(["-loop", "1", "-framerate", str(FPS), "-t", f"{N / FPS + 1:.4f}", "-i", os.path.relpath(path, UPLOAD_DIR).replace(chr(92), "/")])
                if label == "k":
                    kernel_i = n_in[0]
                else:
                    color_i = n_in[0]
                n_in[0] += 1
            chains.append(ch + f",split=2[tsBase{li}][tsAlpha{li}]")
            chains.append(f"[tsAlpha{li}]alphaextract,split=3[tsOrigA{li}][tsDilA{li}][tsKeepA{li}]")
            chains.append(f"[{kernel_i}:v]format=gray[tsKernel{li}]")
            chains.append(f"[tsDilA{li}][tsKernel{li}]morpho=mode=dilate:structure=first[tsDilated{li}]")
            chains.append(f"[tsOrigA{li}][tsDilated{li}]blend=all_expr='if(eq(A,0),max(0,B-A),0)'[tsRingA{li}]")
            chains.append(f"[{color_i}:v]trim=end_frame={N + 1},setpts=PTS-STARTPTS,format=rgb24[tsColor{li}]")
            chains.append(f"[tsColor{li}][tsRingA{li}]alphamerge,colorchannelmixer=aa={st.get('oo', 100) / 100:.4f},split[tsRingDraw{li}][tsRingMatte{li}]")
            chains.append(f"[tsRingDraw{li}][tsBase{li}]overlay=0:0:eof_action=repeat:format=auto[tsOutlineComp{li}]")
            chains.append(f"[tsRingMatte{li}]alphaextract[tsRingAlpha{li}]")
            chains.append(f"[tsKeepA{li}][tsRingAlpha{li}]blend=all_expr='max(A,B)'[tsFinalA{li}]")
            ch = f"[tsOutlineComp{li}][tsFinalA{li}]alphamerge,format=rgba"
    swp, shp = tl_scale_props(c)
    anim_s = any(k in c["kf"] for k in (swp, shp))
    anim_r = "rot" in c["kf"]
    rot0 = p["rot"]
    wig = fxm.get("wiggle") if fxm.get("wiggle") and fxm["wiggle"]["a"] > 0 else None
    if wig:
        anim_r = True
    ROT = lambda X: f"({kf_expr(c, 'rot', X)}+{tl_fx_wiggle(wig, X)})" if wig else kf_expr(c, "rot", X)
    T = "T"
    blur = p["blur"]
    bpad = int(blur * 3 + 2) if blur > 0 else 0
    # per-axis box size (frame px) as expressions + constants for the static case
    Wexp = f"({bw:.6f}*{kf_expr(c, swp, T)}/100)"
    Hexp = f"({bh:.6f}*{kf_expr(c, shp, T)}/100)"
    sw0, sh0 = bw * kf_value(c, swp, 0) / 100, bh * kf_value(c, shp, 0) / 100
    PX, PY = kf_expr(c, "pos", T, 0), kf_expr(c, "pos", T, 1)
    if fxm.get("shake") and fxm["shake"]["a"] > 0:
        sdx, sdy = tl_fx_shake(fxm["shake"], T)
        PX, PY = f"({PX}+{sdx})", f"({PY}+{sdy})"
    if fxm.get("pulse") and fxm["pulse"]["a"] > 0:
        pm = tl_fx_pulse(fxm["pulse"], T)
        Wexp, Hexp = f"({Wexp}*{pm})", f"({Hexp}*{pm})"
        anim_s = True
    cw_f, chh_f = fx1 - fx0, fy1 - fy0
    # the drawn (cropped) part of the box, relative to the anchor point, in box fractions
    lx, ty = fx0 - ax, fy0 - ay
    anim_p = "pos" in c["kf"] or bool(fxm.get("shake") and fxm["shake"]["a"] > 0)
    # can this layer have see-through pixels? Then every resize works on premultiplied colour, so an edge never picks up
    # the (black or white) colour that sits under fully transparent pixels: no dark or light fringe.
    seethru = bool(p.get("bgr") or fxm.get("gkey") or (st and (st["ow"] > 0 or st["rad"] > 0)) or m.get("kind") == "gif"
                   or str(m.get("name") or "").lower().endswith((".png", ".webp", ".gif", ".mov", ".webm", ".tif", ".tiff")))
    # the resampler: a see-through picture must not ring (a Lanczos / bicubic overshoot on a hard alpha edge is a halo), so it is
    # averaged when it gets smaller and blended when it gets bigger, like the preview; an opaque picture gets Lanczos / bicubic
    _fl = lambda dst, src: ("area" if dst < src else "bilinear") if seethru else ("lanczos" if dst < src else "bicubic")
    if anim_s or anim_r or anim_p:
        # ---- anything that moves (keyframed position / size / rotation, Shake, Pulse, Wiggle): one perspective warp with the
        #      corners as expressions of the frame number. It places the picture to a fraction of a pixel, so a slow move or a
        #      slow zoom glides (whole-pixel steps would make it tick), and the edge is blended on premultiplied colour.
        def _mx(prop):
            return max(kf_value(c, prop, k_) for k_ in range(N)) if prop in c["kf"] else kf_value(c, prop, 0)
        grow = 1.3 if (fxm.get("pulse") and fxm["pulse"]["a"] > 0) else 1.0
        dwm, dhm = bw * _mx(swp) / 100 * cw_f * grow, bh * _mx(shp) / 100 * chh_f * grow     # the biggest it is ever drawn
        klim = min(1.0, 2.0 * W / max(1.0, dwm), 2.0 * H / max(1.0, dhm))                       # (never more than twice the frame)
        pw, ph = max(2, round(dwm * klim)), max(2, round(dhm * klim))
        pad = 2
        Cw, Ch = max(W, pw + 2 * pad), max(H, ph + 2 * pad)
        Cw, Ch = Cw + Cw % 2, Ch + Ch % 2
        ch += (f",premultiply=inplace=1,scale={pw}:{ph}:flags={_fl(pw, px1 - px0)},pad={Cw}:{Ch}:{pad}:{pad}:color=black@0")
        ux, uy = cw_f / pw, chh_f / ph                                  # one picture pixel, in box fractions
        u0, v0 = lx - pad * ux, ty - pad * uy
        u1, v1 = u0 + Cw * ux, v0 + Ch * uy
        def warp(Tl):                     # (perspective counts its frames from 1: Tl is written with in-1)
            Wl = Wexp.replace("T", Tl)
            Hl = Hexp.replace("T", Tl)
            A = f"({ROT(Tl)}*PI/180)"
            PXl, PYl = PX.replace("T", Tl), PY.replace("T", Tl)
            corners = []
            for u, v in ((u0, v0), (u1, v0), (u0, v1), (u1, v1)):
                X = f"({u:.8f}*{Wl})"
                Y = f"({v:.8f}*{Hl})"
                corners.append((f"{PXl}+{X}*cos({A})-{Y}*sin({A})", f"{PYl}+{X}*sin({A})+{Y}*cos({A})"))
            return (",perspective=" + ":".join(f"x{i}='{cx}':y{i}='{cy}'" for i, (cx, cy) in enumerate(corners)) +
                    ":sense=destination:eval=frame:interpolation=linear" + (f",crop={W}:{H}:0:0" if (Cw, Ch) != (W, H) else ""))
        segs = [(0, N + 1, 1)]
        if c.get("mb"):                   # Motion Blur: how far the box's corners travel per frame -> sub-frame samples per frame
            disp = []
            def _box(k_):
                p_ = kf_value(c, "pos", k_)
                return p_[0], p_[1], bw * kf_value(c, swp, k_) / 100 * cw_f, bh * kf_value(c, shp, k_) / 100 * chh_f, kf_value(c, "rot", k_)
            for k_ in range(N + 1):
                x0_, y0_, w0_, h0_, r0_ = _box(k_)
                x1_, y1_, w1_, h1_, r1_ = _box(k_ + 1)
                R_ = 0.5 * _math.hypot(max(w0_, w1_), max(h0_, h1_))
                disp.append(_math.hypot(x1_ - x0_, y1_ - y0_) + 0.5 * _math.hypot(w1_ - w0_, h1_ - h0_) + abs(r1_ - r0_) * _math.pi / 180 * R_)
            segs = mb_segments(disp, c["mb"], max(W, H))
        ch = subframe_warp(chains, ch, warp, segs, c["mb"]["a"] if c.get("mb") else 0, f"mbl{li}", still)
        if blur > 0:
            ch += f",gblur=sigma={blur:.3f}"
        ch += ",unpremultiply=inplace=1"
        xe, ye = "0", "0"
    elif abs(rot0) > 1e-6:
        # ---- a fixed tilt: drawn at up to twice the size, turned, then brought down with Lanczos (supersampled), all on
        #      premultiplied colour with a see-through border: a smooth edge, no staircase, no fringe
        dw, dh = max(2, round(sw0 * cw_f)), max(2, round(sh0 * chh_f))
        R = int((dw * dw + dh * dh) ** 0.5) + 8 + 2 * bpad
        R += R % 2
        ss = 2.0 if R * 2 <= 3400 else (1.5 if R * 1.5 <= 3400 else 1.0)
        RS = int(round(R * ss))
        RS += RS % 2
        ch += f",premultiply=inplace=1,scale={max(2, round(dw * ss))}:{max(2, round(dh * ss))}:flags={_fl(ss * dw, px1 - px0)},pad=iw+4:ih+4:2:2:color=black@0"
        A = f"({ROT('t')}*PI/180)"
        ch += f",rotate=a='{A}':ow={RS}:oh={RS}:c=black@0:bilinear=1"
        if RS != R:
            ch += f",scale={R}:{R}:flags=area"                       # (the supersampled picture averaged down: no ringing on the edge)
        if blur > 0:
            ch += f",gblur=sigma={blur:.3f}"
        ch += ",unpremultiply=inplace=1"
        cxr, cyr = (lx + cw_f / 2) * sw0, (ty + chh_f / 2) * sh0       # picture centre relative to the anchor
        AT = f"({ROT(T)}*PI/180)"
        xe = f"{PX}+{cxr:.6f}*cos({AT})-{cyr:.6f}*sin({AT})-{R / 2}"
        ye = f"{PY}+{cxr:.6f}*sin({AT})+{cyr:.6f}*cos({AT})-{R / 2}"
    else:
        # ---- nothing moves, no tilt: one resize (Lanczos when it gets smaller) + a fixed place on the frame
        dw, dh = max(1, round(sw0 * cw_f)), max(1, round(sh0 * chh_f))
        fl = _fl(dw, px1 - px0)
        if direct:
            pass                                          # (already at its size: see the top of this function)
        elif seethru:
            ch += f",premultiply=inplace=1,scale={dw}:{dh}:flags={fl}"
        else:
            ch += f",scale={dw}:{dh}:flags={fl}"
        xe = f"{PX}+{lx * sw0:.6f}"
        ye = f"{PY}+{ty * sh0:.6f}"
        if blur > 0:
            ch += f",pad=iw+{2 * bpad}:ih+{2 * bpad}:{bpad}:{bpad}:color=black@0"
            ch += (",gblur" if seethru else ",premultiply=inplace=1,gblur") + f"=sigma={blur:.3f},unpremultiply=inplace=1"
            xe, ye = f"{xe}-{bpad}", f"{ye}-{bpad}"
        elif seethru:
            ch += ",unpremultiply=inplace=1"
    still_now = still and not (anim_s or anim_r or anim_p)          # nothing in this layer ever changes: made once, shadow included
    if st and st["so"] > 0:                              # Clip Style: drop shadow / glow = the clip's own shape, blurred, coloured, shifted, under it
        import math
        sig = st["sb"] / 2
        sdx, sdy = round(-math.cos(math.radians(st["sa"])) * st["sd"]), round(math.sin(math.radians(st["sa"])) * st["sd"])
        M = int(max(abs(sdx), abs(sdy)) + 3 * sig + 2)
        sc_ = st["sc"]
        ch += (f",split[tsC{li}][tsD{li}];[tsD{li}]pad=w=iw+{2 * M}:h=ih+{2 * M}:x={M}:y={M}:color=black@0:eval=frame"
               + (f",gblur=sigma={sig:.2f}:steps=2" if sig > 0.3 else "")
               + f",format=rgba,lutrgb=r={int(sc_[1:3], 16)}:g={int(sc_[3:5], 16)}:b={int(sc_[5:7], 16)}:a='val*{st['so'] / 100:.4f}'[tsE{li}];"
               f"[tsE{li}][tsC{li}]overlay=x={M - sdx}:y={M - sdy}:eof_action=pass:format=auto,format=rgba")
        xe, ye = f"{xe}-{M - sdx}", f"{ye}-{M - sdy}"
    if still_now:
        ch += f",trim=end_frame=1,{still_loop(N + 1)}"
    # opacity: fixed -> alpha multiply; keyframed -> the same, driven frame by frame from the curve
    if "opacity" in c["kf"]:
        cmd = f"{tag}_op{li}.txt"
        with open(cmd, "w", encoding="utf-8") as fh:
            for k in range(N):
                fh.write(f"{k / FPS:.6f} colorchannelmixer@op{li} aa {kf_value(c, 'opacity', k) / 100:.5f};\n")
        ch += f",sendcmd=f='{os.path.relpath(cmd, UPLOAD_DIR).replace(chr(92), '/')}',colorchannelmixer@op{li}=aa={kf_value(c, 'opacity', 0) / 100:.5f}"
    elif p["opacity"] < 99.99:
        ch += f",colorchannelmixer=aa={p['opacity'] / 100:.5f}"
    ch += tl_place(c) + f"[ly{li}]"
    chains.append(ch)
    return f"[ly{li}]", xe, ye


def tl_place(c):
    """The end of a layer's chain: its place in time. In a chunked render a clip can begin before its window (start < 0):
    it is still built from its own first frame (so every keyframe, animation and effect is where it belongs) and the frames
    before the window are dropped here."""
    s = c["start"]
    pre = f",trim=start_frame={-s},setpts=PTS-STARTPTS" if s < 0 else ""
    return pre + f",setpts='PTS+floor({max(0, s) / FPS:.9f}/TB+0.5)'"


TL_CHUNK_LEN = int(_env_num("KIRU_CHUNK_S", 120) * FPS)     # pieces of two minutes
TL_CHUNK_MIN = TL_CHUNK_LEN * 3 // 2   # a sequence longer than this (or with many layers) is rendered in pieces, so memory stays flat
TL_CHUNK_LAYERS = 11               # a piece with more picture layers than this is halved again (down to about a second): every layer holds
                                   # several full frames, so dozens of them at once would need more memory than most PCs have
_TL_MOVING_FX = set(FX2_TIMED) | {"glitch", "vhs", "leak", "posterize"}      # effects whose picture changes from frame to frame
_TL_PLAIN_FX = {"mirror", "flipv", "kmirror", "gkey", "sharp", "rgb", "chroma", "bloom", "vig", "bars"} | {"kaleido", "mtile", "swirl", "bulge", "dirblur", "rgbsmear", "glowedge", "streak", "halftone"} | set(FX2_LOOKS)     # effects that do not depend on the time


def tl_windows(tl, share=1.0):
    """Where a long / crowded sequence is cut into pieces: whole seconds, never inside a transition or a camera move on an Adjustment Layer.
    None = render it in one go."""
    total = tl["total"]
    most = max(1.5, TL_CHUNK_LAYERS * share)
    vids = [c for c in tl["clips"] if not c["audioOnly"] and not c["hidden"]]
    def load(a, b):                                       # how much a piece has to carry: effects and motion blur count as layers too
        n = 0
        for c in vids:
            if c["start"] < b and c["start"] + c["dur"] > a:
                fx = c["p"].get("fx") or {}
                n += 1 + len(fx) * (1 if c["media"]["kind"] == "adj" else 0.5) + (0.5 if c.get("mb") else 0) + (0.5 if c["p"].get("blend", "normal") != "normal" else 0) + \
                    (1 if c["p"].get("bgr") else 0) + (1 if c["p"].get("bgr") and (c["p"].get("style") or {}).get("ow") else 0)
        return n
    if total <= TL_CHUNK_MIN and load(0, total) <= most:
        return None
    forbid = []
    for c in vids:
        tp = c.get("trp")
        if tp:
            forbid.append((c["start"] - (tp["h1"] if tp["side"] == "b" else 0) - 1, c["start"] + (tp["n"] if tp["side"] == "a" else tp["h2"]) + 1))
        elif c["media"]["kind"] == "adj" and c.get("atr"):
            forbid.append((c["start"], c["start"] + c["dur"]))
    ok = lambda f: 0 < f < total and all(not (a < f < b) for a, b in forbid)
    unit = 10 if int(tl.get("fps") or FPS) in (30, 60) else FPS         # (24 / 25 fps exports: only at whole seconds, where the frames line up)

    def snap(f, lo, hi):
        f = int(round(f / unit)) * unit
        for d in range(0, 60 * FPS // unit):
            for cand in (f + d * unit, f - d * unit):
                if lo < cand < hi and ok(cand):
                    return cand
        return None

    cuts, pos = [], 0
    while total - pos > TL_CHUNK_LEN * 1.5:
        cpt = snap(pos + TL_CHUNK_LEN, pos + 5 * FPS, total - 5 * FPS)
        if not cpt:
            break
        cuts.append(cpt)
        pos = cpt
    wins = list(zip([0] + cuts, cuts + [total]))
    out, stack = [], wins[::-1]
    while stack:                                          # crowded pieces are halved
        a, b = stack.pop()
        mid = snap((a + b) / 2, a, b) if (b - a >= 2 * unit and load(a, b) > most) else None
        if mid:
            stack.append((mid, b))
            stack.append((a, mid))
        else:
            out.append((a, b))
    return out if len(out) > 1 else None


def tl_shorten(c, d, n):
    """The same clip from its frame d on, n frames long: keyframes, effect windows and the place in the file all move along, so nothing before
    it has to be made. Returns None when something in it counts from its very first frame (then it is built whole and trimmed)."""
    kind, fx = c["media"]["kind"], c["p"].get("fx") or {}
    if kind not in ("photo", "text", "video") or c.get("curve") or c.get("trp") or any((c.get("ke") or {}).values()) or any(k in _TL_MOVING_FX or k in ("shake", "pulse", "wiggle") for k in fx):
        return None
    if kind == "text":
        t = c["media"]["text"]
        if t.get("video") or any((t["anim"].get(sl) or {}).get("type", "none") != "none" for sl in ("in", "out", "loop")):
            return None
    if kind == "video" and (d and c["speed"] < 0.99 or str(c["media"].get("name") or "").lower().endswith(".gif")):
        return None
    if isinstance(c["p"].get("bgr"), dict) and c["p"]["bgr"].get("bg") not in ("transparent", "color"):
        return None
    q = dict(c, dur=n, p=dict(c["p"]))
    if kind == "video":
        q["in"] = c["in"] + d * c["speed"] / FPS
    kf = {}
    for prop, ks in c["kf"].items():
        kf[prop] = [[0, kf_value(c, prop, d)]] + [[k - d, v] for k, v in ks if d < k < d + n + 2] + [[n + 2, kf_value(c, prop, d + n + 2)]]
    q["kf"] = kf
    win = lambda w: [(x - d, y - d) for x, y in w if y - d >= -1 and x - d <= n + 1]
    if fx:
        q["p"]["fx"] = {k: (dict(f, win=win(f["win"]) or [(-9, -9)]) if f.get("win") else f) for k, f in fx.items()}
    if c.get("mb") and c["mb"].get("win") is not None:
        q["mb"] = dict(c["mb"], win=win(c["mb"]["win"]))
    return q


def tl_window_clips(tl, a, b):
    """The picture clips that show between frames a and b, with their times counted from a."""
    out = []
    for c in tl["clips"]:
        if c["audioOnly"] or c["hidden"] or c["start"] >= b or c["start"] + c["dur"] <= a:
            continue
        q = dict(c)
        q["start"] = c["start"] - a
        kind = c["media"]["kind"]
        fx = c["p"].get("fx") or {}
        plain = (kind in ("video", "photo") and not c["kf"] and not c.get("curve") and not c.get("trp") and set(fx) <= _TL_PLAIN_FX
                 and not c["p"].get("bgr"))
        if kind == "adj" and not c.get("atr"):            # an Adjustment Layer: shorter, and told how far into it this piece begins
            if q["start"] < 0:
                q["off"] = -q["start"]
                q["dur"] += q["start"]
                q["start"] = 0
            q["dur"] = min(q["dur"], b - a - q["start"])
        elif plain:                                       # a plain clip: read from the right place in its file, nothing to skip
            if q["start"] < 0:
                d = -q["start"]
                if kind == "video":
                    q["in"] = c["in"] + d * c["speed"] / FPS
                q["dur"] = c["dur"] - d
                q["start"] = 0
            q["dur"] = max(1, min(q["dur"], b - a - q["start"]))
        else:
            d = max(0, -q["start"])
            n = min(c["dur"] - d, b - a - max(0, q["start"]))
            s_ = tl_shorten(c, d, n) if n >= 1 and (d or n < c["dur"]) else None
            if s_:
                s_["start"] = max(0, q["start"])
                q = s_
        out.append(q)
    return out


def build_timeline_graph(tl, tag, video=True, audio=True, n0=0):
    W, H, total = tl["W"], tl["H"], tl["total"]
    inputs, chains, n_in = [], [], [n0]
    _GCTX.clear(); _GCTX.update(inputs=inputs, n_in=n_in)
    if video:
        chains.append(f"color=c=black:s={W}x{H}:r={FPS}:d={total / FPS + 0.5:.4f},trim=end_frame={total},format=gbrp[bg0]")
    cur = "[bg0]"
    vids = [c for c in tl["clips"] if not c["audioOnly"] and not c["hidden"]] if video else []
    vids.sort(key=lambda c: (TL_TRACKS_V.index(c["track"]), c["start"]))       # V1 at the bottom, V3 on top
    # 3D / shape / motion-graphic transitions: the page sends the frames of each one as two short pieces of their own
    # (the last frames of the outgoing clip, the first frames of the incoming one). Each piece holds its last / first frame past
    # the cut, both become full pictures, and tr3_graph mixes them. (Short pieces, so nothing long is ever held in memory.)
    trp_a = {}
    for li, c in enumerate(vids):
        if c["media"]["kind"] == "adj":                    # Adjustment Layer: changes the picture so far instead of adding one
            cur = tl_adjust(cur, c, W, H, inputs, n_in, chains, li, tag)
            if c.get("atr"):                               # a camera move on the Adjustment Layer: everything under it moves, the cut at h1
                a0, h1_, a1 = c["start"], c["atr"]["h1"], c["start"] + c["dur"]
                a1 = min(a1, total)
                if a1 - a0 >= 4 and 2 <= h1_ <= a1 - a0 - 2:
                    tbn = f"settb=1/{FPS},setpts=N"
                    parts = ([(f"ab{li}", 0, a0, None)] if a0 > 0 else []) + [(f"ao{li}", a0, a0 + h1_, "out"), (f"ai{li}", a0 + h1_, a1, "in")] + \
                            ([(f"aa{li}", a1, total, None)] if a1 < total else [])
                    chains.append(f"{cur}{tbn},split={len(parts)}" + "".join(f"[{q[0]}s]" for q in parts))
                    outs = []
                    for lab_, f0_, f1_, side_ in parts:
                        chains.append(f"[{lab_}s]trim=start_frame={f0_}:end_frame={f1_},setpts=PTS-STARTPTS,{tbn}[{lab_}t]")
                        if side_:
                            cam_window(chains, f"[{lab_}t]", f"{lab_}c", f1_ - f0_, c["atr"]["t"], side_, True, f"{lab_}w", W=W, H=H)
                            chains.append(f"[{lab_}c]format=gbrp[{lab_}g]")
                            outs.append(f"[{lab_}g]")
                        else:
                            outs.append(f"[{lab_}t]")
                    chains.append("".join(outs) + f"concat=n={len(outs)}:v=1:a=0,format=gbrp,{tbn}[atr{li}]")
                    cur = f"[atr{li}]"
            continue
        lab, xe, ye = (tl_text_layer if c["media"]["kind"] == "text" else tl_layer)(c, W, H, inputs, n_in, chains, li, tag)
        tp = c.get("trp")
        if tp:
            n, h1, h2 = tp["n"], tp["h1"], tp["h2"]
            tbn = f"settb=1/{FPS},setpts=N"
            clear = f"color=c=black@0:s={W}x{H}:r={FPS}:d={n / FPS + 0.5:.4f},trim=end_frame={n},format=rgba"
            if tp["side"] == "a":
                xa, ya = (v.replace("T", f"min(t,{(c['dur'] - 1) / FPS:.6f})") for v in (xe, ye))
                chains.append(f"{lab}setpts=PTS-STARTPTS,tpad=stop_mode=clone:stop={h2 + 2},trim=end_frame={n},{tbn}[tw{li}]")
                chains.append(f"{clear}[tc{li}]")
                chains.append(f"[tc{li}][tw{li}]overlay=x='{xa}':y='{ya}':eval=frame:eof_action=pass:format=rgb,format=rgba,{tbn}[tf{li}]")
                trp_a[tp["k"]] = (f"[tf{li}]", c["start"])
                continue
            xb, yb = (v.replace("T", f"max(t-{h1 / FPS:.6f},0)") for v in (xe, ye))
            chains.append(f"{lab}setpts=PTS-STARTPTS,tpad=start_mode=clone:start={h1},tpad=stop_mode=clone:stop=2,trim=end_frame={n},{tbn}[tw{li}]")
            chains.append(f"{clear}[tc{li}]")
            chains.append(f"[tc{li}][tw{li}]overlay=x='{xb}':y='{yb}':eval=frame:eof_action=pass:format=rgb,format=rgba,{tbn}[tf{li}]")
            if tp["k"] not in trp_a:                         # (its other half is missing: show this piece as an ordinary clip)
                chains.append(f"[tf{li}]trim=start_frame={h1},setpts='PTS-STARTPTS+floor({c['start'] / FPS:.9f}/TB+0.5)'[tr{li}]")
                w0, n_ = c["start"], h2
            else:
                la, w0 = trp_a.pop(tp["k"])
                out3 = tl_tr_graph(tp["t"], la, f"[tf{li}]", n, h1, W, H, chains, f"tq{li}", tp.get("ez") or 0, tp.get("col"))
                chains.append(f"{out3}setpts='PTS+floor({w0 / FPS:.9f}/TB+0.5)'[tr{li}]")
                n_ = n
            chains.append(f"{cur}[tr{li}]overlay=x=0:y=0:eof_action=pass:format=gbrp:"
                          f"enable='between(t,{(w0 - 0.5) / FPS:.6f},{(w0 + n_ - 0.5) / FPS:.6f})'[v{li}]")
            cur = f"[v{li}]"
            continue
        s, e = (c["start"] - 0.5) / FPS, (c["start"] + c["dur"] - 0.5) / FPS
        T = f"(t-{c['start'] / FPS:.6f})"                         # overlay's t is the timeline time
        xo, yo = xe.replace("T", T), ye.replace("T", T)
        en = f"enable='between(t,{s:.6f},{e:.6f})'"
        mode = TL_BLENDS[c["p"]["blend"]]
        if mode is None:
            chains.append(f"{cur}{lab}overlay=x='{xo}':y='{yo}':eval=frame:eof_action=pass:format=gbrp:{en}[v{li}]")
        else:
            # blend mode: the layer on a clear full frame, blended with what's under it, then laid on with its alpha
            chains.append(f"color=c=black@0:s={W}x{H}:r={FPS}:d={total / FPS + 0.5:.4f},trim=end_frame={total},format=rgba[cl{li}]")
            chains.append(f"[cl{li}]{lab}overlay=x='{xo}':y='{yo}':eval=frame:eof_action=pass:format=rgb:{en},split[fa{li}][fc{li}]")
            chains.append(f"[fa{li}]alphaextract[al{li}]")
            chains.append(f"[fc{li}]format=gbrp[co{li}]")
            chains.append(f"{cur}split[ba{li}][bb{li}]")
            chains.append(f"[ba{li}][co{li}]blend=all_mode={mode}[bm{li}]")
            chains.append(f"[bm{li}][al{li}]alphamerge[ma{li}]")
            chains.append(f"[bb{li}][ma{li}]overlay=format=gbrp[v{li}]")
        cur = f"[v{li}]"
    # back to video levels (BT.709, limited range) and tagged so every player shows the same colours
    if video:
        chains.append(f"{cur}trim=end_frame={total},scale=out_color_matrix=bt709:out_range=tv,format=yuv420p,setsar=1[vout]")
    if not audio:
        return inputs, chains
    # ---- audio: every clip with sound (video clips + A1/A2), its volume curve, at its place, mixed
    aud, grp = [], {}
    for ai, c in enumerate(tl["clips"]):
        m = c["media"]
        if not m.get("audio") or c["p"]["mute"] or c["p"]["volume"] <= 0 and "volume" not in c["kf"]:
            continue
        if c.get("curve"):                                 # a speed-graph clip plays without its own sound
            continue
        sp, cs, N = c["speed"], c["in"], c["dur"]
        s0 = max(0.0, cs - SEEK_MARGIN)
        need = N * sp / FPS
        inputs.extend(["-ss", f"{s0 + m.get('v0', 0):.6f}", "-t", f"{cs - s0 + need + 0.5:.6f}", "-i", os.path.basename(m["path"])])
        idx = n_in[0]
        n_in[0] += 1
        vol = kf_expr(c, "volume", "t") + "/100"
        if abs(c["p"].get("gain", 0)) > 1e-6:                  # Normalize: a fixed gain in dB on top of the volume
            vol = f"({vol})*{10 ** (c['p']['gain'] / 20):.6f}"
        tempo = "," + atempo_chain(sp) if abs(sp - 1) > 1e-6 else ""
        chmix = chan_filter(c["p"].get("chan", "stereo"), c["p"].get("pan", 0))
        ms = round(c["start"] / FPS * 1000)
        L = N / FPS
        fi, fo = min(c["p"]["fadeIn"], L), min(c["p"]["fadeOut"], L)
        fades = (f",afade=t=in:st=0:d={fi:.6f}" if fi >= 1 / FPS else "") + \
                (f",afade=t=out:st={L - fo:.6f}:d={fo:.6f}" if fo >= 1 / FPS else "")
        chains.append(f"[{idx}:a]atrim=start={cs - s0:.6f}:duration={need:.6f},asetpts=PTS-STARTPTS{tempo},"
                      f"aformat=sample_rates=48000:channel_layouts=stereo{chmix},atrim=end={L:.6f},asetpts=PTS-STARTPTS{afx_filter(c['p'].get('ax'))}{fades},"
                      f"volume='{vol}':eval=frame,adelay={ms}:all=1[a{ai}]")
        aud.append(f"[a{ai}]")
        grp[f"[a{ai}]"] = "duck" if c["track"] in (tl.get("duck") or []) else "key" if not c["audioOnly"] else "other"
    total_s = total / FPS
    ducked, keys = [a_ for a_ in aud if grp[a_] == "duck"], [a_ for a_ in aud if grp[a_] == "key"]
    if ducked and keys:
        # Auto-duck: the music track is turned down by the sound of the video clips (a side-chain compressor: about -15 dB while
        # the video speaks, back up over ~0.5 s when it is silent)
        mixn = lambda lst, lab: chains.append("".join(lst) + (f"amix=inputs={len(lst)}:normalize=0:dropout_transition=0" if len(lst) > 1 else "anull") + f",apad,atrim=end={total_s:.6f}[{lab}]")
        mixn(keys, "dkk")
        mixn(ducked, "dkm")
        chains.append("[dkk]asplit[dkk1][dkk2]")
        chains.append(f"[dkm][dkk2]sidechaincompress=threshold={DUCK_THRESHOLD}:ratio={DUCK_RATIO}:attack={DUCK_ATTACK_MS}:release={DUCK_RELEASE_MS}:makeup=1[dkd]")
        aud = ["[dkd]", "[dkk1]"] + [a_ for a_ in aud if grp[a_] == "other"]
    if aud:
        mix = "".join(aud) + (f"amix=inputs={len(aud)}:normalize=0:dropout_transition=0," if len(aud) > 1 else "anull,")
        chains.append(f"{mix}alimiter=limit=0.89:level=0,apad,atrim=end={total_s:.6f}[aout]")
    else:
        chains.append(f"anullsrc=r=48000:cl=stereo,atrim=end={total_s:.6f}[aout]")
    return inputs, chains


def run_timeline_render(jid):
    with RENDER_LOCK:
        try:
            _run_timeline_render(jid)
        finally:
            job_release(jid)


def _run_timeline_render(jid):
    job = JOBS[jid]
    tl = job["tl"]
    out_path = os.path.join(EXPORT_DIR, jid + ".mp4")
    job["path"] = out_path
    tag = os.path.join(WORK_DIR, jid)
    total = tl["total"]
    ofps = tl.get("fps") or FPS                            # Timeline frame rate (Settings): the finished picture is written at 24 / 30 / 60 fps
    out_total = max(1, round(total * ofps / FPS))
    keep_debug = False
    try:
        share = render_share()
        tries = [(e, share, False) for e in (["nvenc", "x264"] if nvenc_available() else ["x264"])]
        last_err = ""
        while tries:
            enc, share, light = tries.pop(0)
            enc_args = NVENC_ARGS if enc == "nvenc" else X264_ARGS
            job.update(status="rendering", progress=0.0, encoder="NVENC (GPU)" if enc == "nvenc" else "libx264 (CPU)")
            fit = light_args if light else (lambda q: q)
            try:
                col = ["-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv"]
                wins = tl_windows(tl, share)
                if not wins:
                    inputs, chains = build_timeline_graph(tl, tag)
                    with open(tag + "_graph.txt", "w", encoding="utf-8") as fh:
                        fh.write(";\n".join(chains))
                    cmd = (["ffmpeg", "-hide_banner", "-y", "-v", "error"] + inputs + filter_script_args(tag + "_graph.txt")
                           + ["-map", "[vout]", "-map", "[aout]", "-frames:v", str(out_total), "-r", str(ofps)] + enc_args + col
                           + ["-c:a", "aac", "-b:a", "256k", "-t", f"{total / FPS:.4f}", "-movflags", "+faststart",
                              "-progress", "pipe:1", "-nostats", out_path])
                    run_ffmpeg(job, fit(cmd), tag + "_ffmpeg.log", 0, out_total, out_total)
                else:
                    # a long or crowded sequence: the picture in pieces (each one a small FFmpeg job, so memory stays flat however
                    # long the edit is), then the pieces are joined without re-encoding and the sound is mixed once over all of it
                    job["chunks"] = len(wins)
                    done, lst = 0, []
                    for ci, (wa, wb) in enumerate(wins):
                        job["chunk"] = ci + 1
                        sub = dict(tl, total=wb - wa, clips=tl_window_clips(tl, wa, wb))
                        ctag = f"{tag}_w{ci:03d}"
                        inputs, chains = build_timeline_graph(sub, ctag, audio=False)
                        with open(ctag + "_graph.txt", "w", encoding="utf-8") as fh:
                            fh.write(";\n".join(chains))
                        part = f"{ctag}_part.mp4"
                        nf = max(1, round((wb - wa) * ofps / FPS))
                        cmd = (["ffmpeg", "-hide_banner", "-y", "-v", "error"] + inputs + filter_script_args(ctag + "_graph.txt")
                               + ["-map", "[vout]", "-an", "-frames:v", str(nf), "-r", str(ofps)] + enc_args + col
                               + ["-f", "mp4", "-progress", "pipe:1", "-nostats", part])
                        run_ffmpeg(job, fit(cmd), tag + "_ffmpeg.log", done, nf, out_total, span=JOIN_AT)
                        lst.append(f"file '{os.path.basename(part)}'\nduration {nf / ofps:.6f}\n")
                        done += nf
                        for name in os.listdir(WORK_DIR):          # this piece's own work files are not needed any more
                            if name.startswith(os.path.basename(ctag) + "_") and not name.endswith(("_part.mp4", "_graph.txt")):
                                _rm(os.path.join(WORK_DIR, name))
                    job["chunk"] = "join"
                    with open(tag + "_list.txt", "w", encoding="utf-8") as fh:
                        fh.write("".join(lst))
                    ainputs, achains = build_timeline_graph(tl, tag, video=False, n0=1)
                    with open(tag + "_agraph.txt", "w", encoding="utf-8") as fh:
                        fh.write(";\n".join(achains))
                    cmd = (["ffmpeg", "-hide_banner", "-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", os.path.abspath(tag + "_list.txt")]
                           + ainputs + filter_script_args(tag + "_agraph.txt")
                           + ["-map", "0:v", "-map", "[aout]", "-c:v", "copy", "-c:a", "aac", "-b:a", "256k", "-t", f"{total / FPS:.4f}",
                              "-movflags", "+faststart", "-progress", "pipe:1", "-nostats", out_path])
                    run_ffmpeg(job, cmd, tag + "_ffmpeg.log", 0, out_total, out_total, base=JOIN_AT, span=0.98 - JOIN_AT)
                    for name in os.listdir(WORK_DIR):          # joined: the pieces go at once (a long edit is gigabytes of them)
                        if name.startswith(jid + "_w") and name.endswith("_part.mp4"):
                            _rm(os.path.join(WORK_DIR, name))
                export_finish(job, out_path, tl.get("export") or parse_export(None), out_total)
                job.update(status="done", progress=1.0, finished=time.time())
                return
            except RenderError as e:
                last_err = str(e)
                _rm(out_path)
                if not is_encoder_error(last_err) and not light:       # too much for this PC at once: smaller pieces, at last with one thread
                    tries = [(enc, share / 2, False) if share > 0.13 else (enc, share, True)] + [t for t in tries if t[0] != enc]
                    log.info("[render] the Timeline did not fit (%s): smaller pieces", last_err.strip()[-120:].replace("\n", " "))
        job.update(status="error", error=plain_render_error(last_err))
        keep_debug = True
    except Cancelled:
        job["status"] = "cancelled"
        _rm(out_path)
    except Exception as e:
        job.update(status="error", error=str(e))
        keep_debug = True
    finally:
        job["proc"] = None
        for name in os.listdir(WORK_DIR):
            if name.startswith(jid) and not (keep_debug and name.endswith((".txt", ".log"))):
                _rm(os.path.join(WORK_DIR, name))


@app.post("/api/audio")
def api_audio():
    """Timeline bin: an audio file (music, voice-over, sound effect)."""
    f = media_upload()
    if not f or not f.filename:
        return err("No file received.")
    uid, path = save_upload(f, UPLOAD_DIR)
    try:
        info = probe(path)
        if not any(s.get("codec_type") == "audio" for s in info.get("streams", [])):
            raise RuntimeError("That file has no audio track.")
        play_path = path
        if audio_needs_play_copy(f.filename, info):
            play_path = os.path.join(UPLOAD_DIR, uid + "_play.wav")
            r = run(["ffmpeg", "-v", "error", "-y", "-i", path, "-vn", "-ac", "2", "-ar", "44100", play_path])
            if r.returncode != 0:
                raise RuntimeError("Could not convert audio for playback.")
        peaks, rate, dur = song_peaks(path)
    except Exception as e:
        _rm(path)
        return err(str(e))
    AUDIOS[uid] = {"path": path, "play_path": play_path, "name": f.filename, "duration": dur}
    if request.form.get("lo") == "1":                  # the Timeline: the small waveform now, the full one when it is zoomed in
        peaks, rate = peaks_low(peaks, rate)
    return jsonify({"id": uid, "name": f.filename, "url": f"/media/audio/{uid}", "duration": round(dur, 4),
                    "peaks": peaks, "peakRate": rate, "path": ORIGIN.get(uid, "")})


@app.get("/media/audio/<aid>")
def media_audio(aid):
    if aid in AUDIOS:
        return send_file(AUDIOS[aid]["play_path"], conditional=True)
    return err("Not found.", 404)


SFX = {"whoosh": "Whoosh", "whoosh_fast": "Fast whoosh", "pop": "Pop", "click": "Click", "ding": "Ding", "boom": "Boom / impact",
       "riser": "Riser", "glitch": "Glitch zap", "camera": "Camera shutter", "swipe": "Swipe"}


def sfx_make(name, path):
    """Synthesise one sound effect (nothing is downloaded): shaped noise and tones, 44.1 kHz stereo WAV."""
    import numpy as np
    import wave
    sr = 44100
    rng = np.random.default_rng(abs(hash(name)) % (2 ** 31) if False else sum(map(ord, name)))
    def noise(n):
        return rng.standard_normal(n)
    def lowpass(x, fc):                                # one-pole, fc may be an array (a sweep)
        fc = np.broadcast_to(np.asarray(fc, float), x.shape)
        a = 1 - np.exp(-2 * np.pi * fc / sr)
        y = np.empty_like(x)
        acc = 0.0
        for i in range(len(x)):
            acc += a[i] * (x[i] - acc)
            y[i] = acc
        return y
    def env(n, att, rel_pow=2.0, peak=None):
        t = np.linspace(0, 1, n)
        pk = att if peak is None else peak
        return np.where(t < pk, (t / max(1e-6, pk)) ** 1.5, ((1 - t) / max(1e-6, 1 - pk)) ** rel_pow)
    if name in ("whoosh", "whoosh_fast", "swipe"):
        d = {"whoosh": 0.9, "whoosh_fast": 0.45, "swipe": 0.3}[name]
        n = int(sr * d)
        t = np.linspace(0, 1, n)
        fc = 300 + 5200 * np.sin(np.pi * t) ** 2
        x = lowpass(noise(n), fc) - lowpass(noise(n), 180)
        y = x * env(n, 0.55 if name != "swipe" else 0.35, 2.2)
    elif name == "pop":
        n = int(sr * 0.14)
        t = np.arange(n) / sr
        f = 520 * np.exp(-t * 22) + 140
        y = np.sin(2 * np.pi * np.cumsum(f) / sr) * np.exp(-t * 34)
    elif name == "click":
        n = int(sr * 0.05)
        t = np.arange(n) / sr
        y = (np.sin(2 * np.pi * 2400 * t) * 0.6 + noise(n) * 0.4) * np.exp(-t * 160)
    elif name == "ding":
        n = int(sr * 1.1)
        t = np.arange(n) / sr
        y = sum(a_ * np.sin(2 * np.pi * f_ * t) * np.exp(-t * d_) for f_, a_, d_ in ((1318.5, 1, 4.5), (2637, 0.45, 7), (3955.5, 0.2, 10)))
    elif name == "boom":
        n = int(sr * 1.3)
        t = np.arange(n) / sr
        f = 95 * np.exp(-t * 5) + 34
        y = np.sin(2 * np.pi * np.cumsum(f) / sr) * np.exp(-t * 3.4) + lowpass(noise(n), 900) * np.exp(-t * 26) * 0.9
    elif name == "riser":
        n = int(sr * 1.8)
        t = np.linspace(0, 1, n)
        f = 180 * (2 ** (t * 3.2))
        y = (np.sin(2 * np.pi * np.cumsum(f) / sr) * 0.5 + lowpass(noise(n), 400 + 7000 * t ** 2) * 0.7) * t ** 1.6
        y[-int(sr * 0.02):] *= np.linspace(1, 0, int(sr * 0.02))
    elif name == "glitch":
        n = int(sr * 0.35)
        x = np.sign(np.sin(2 * np.pi * np.cumsum(rng.choice([220, 880, 1760, 3520, 110], n // 900 + 1).repeat(900)[:n]) / sr))
        gate = (rng.random(n // 700 + 1) > 0.35).repeat(700)[:n]
        y = (x * 0.6 + noise(n) * 0.3) * gate * np.linspace(1, 0.4, n)
    else:                                              # camera shutter: two clicks
        n = int(sr * 0.22)
        t = np.arange(n) / sr
        y = np.zeros(n)
        for t0 in (0.0, 0.11):
            m = t >= t0
            y[m] += (noise(m.sum()) * np.exp(-(t[m] - t0) * 90))
        y = lowpass(y, 5200)
    y = y / (np.abs(y).max() or 1) * 0.8
    st = np.stack([y, y], axis=1)
    if name in ("whoosh", "whoosh_fast", "swipe"):     # the whoosh travels left to right
        pan = np.linspace(0.15, 0.85, len(y))
        st = np.stack([y * np.cos(pan * np.pi / 2), y * np.sin(pan * np.pi / 2)], axis=1) * 1.2
    pcm = (np.clip(st, -1, 1) * 32767).astype("<i2")
    with wave.open(path, "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(sr)
        w.writeframes(pcm.tobytes())


@app.post("/api/sfx/<name>")
def api_sfx(name):
    """Timeline Sound FX library: made on this PC the first time it is used, then it behaves like any audio file in the bin."""
    if name not in SFX:
        return err("Unknown sound effect.", 404)
    uid = uuid.uuid4().hex
    path = os.path.join(UPLOAD_DIR, uid + ".wav")
    try:
        sfx_make(name, path)
        peaks, rate, dur = song_peaks(path)
    except Exception as e:
        _rm(path)
        return err("Could not make that sound effect: " + str(e), 500)
    AUDIOS[uid] = {"path": path, "play_path": path, "name": SFX[name] + ".wav", "duration": dur}
    return jsonify({"id": uid, "name": SFX[name], "url": f"/media/audio/{uid}", "duration": round(dur, 4), "peaks": peaks, "peakRate": rate})
