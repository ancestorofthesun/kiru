"""Audio visualizer, layers over the edit, joining the finished cuts."""

import math as _math
import os
import re
import subprocess
import uuid

from flask import jsonify, request

from . import config
from .config import app, FLASH_FRAMES, FPS, HEAVY_ZOOM, log, PULSE_FRAMES, PULSE_ZOOM, SONGS, UPLOAD_DIR, WORK_DIR
from .helpers import _fnum, err, NO_WINDOW
from .render import TURN_PAD
from .render import (
    bflash_sigma, bflash_white, bs_free_picture, C3D_PAD, cam_lens, CAM_TYPES, cam_window, card_art,
    card_layout, card_plate, co_edge, DECODER_THREADS, FADE_ALPHA, fill_filter, FLICKER_ALPHA, loop_from,
    mo_expr, mo_filters, MOTION, MULTI, OV_MB_A, ov_mb_k, OV_SHADOW_DX, OV_SHADOW_DY, OV_SHADOW_PAD,
    OV_SHADOW_SIGMA, ov_turned, pane_geometry, parse_topt, punch_ease_expr, PUNCH_ZOOM, SEEK_MARGIN, SHAPE_BASE,
    SLIDES, TR3, tr_parse, XFADE)
from .transitions import (
    _GCTX, clip_offset, curve_table, cut_fx_chain, flash_frames, glitch_half, gov_layers, MOTION_LEVELS,
    punch_len, retime, section_windows, SHAKE_FRAMES, SLAM_FRAMES, SLAM_LIGHT, SLAM_RGB, SLIDE_LEVELS,
    SLOWMO_ZOOM, spark_layers, THUMP_BLUR_W, THUMP_LEVELS, time_map, TLEN_DEFAULT, tr3_graph, ZSYNC_ZOOM)

# ---------------------------------------------------------------------------
# Audio Visualizer overlay: the song's spectrum, worked out once per frame; the page draws it live from these numbers and
# the render draws the same shapes into a transparent video that is laid over the edit.
# ---------------------------------------------------------------------------
VIS_BANDS, VIS_WAVE = 48, 96
_VIS_DATA, _VIS_FILES = {}, {}


def vis_data(path, start, frames):
    """(bands [frames x VIS_BANDS], wave [frames x VIS_WAVE]) as uint8 for the song from `start` seconds on, one row per frame."""
    import numpy as np
    key = (path, round(float(start), 3), int(frames))
    if key in _VIS_DATA:
        return _VIS_DATA[key]
    sr, win = 22050, 2048
    p = subprocess.run(["ffmpeg", "-v", "error", "-ss", f"{max(0.0, start):.4f}", "-t", f"{frames / FPS + 0.2:.4f}", "-i", path, "-vn", "-ac", "1",
                        "-ar", str(sr), "-f", "f32le", "-"], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, creationflags=NO_WINDOW)
    y = np.frombuffer(p.stdout, dtype=np.float32)
    if len(y) < win:
        y = np.concatenate([y, np.zeros(win - len(y), np.float32)])
    y = np.concatenate([np.zeros(win // 2, np.float32), y, np.zeros(win, np.float32)])
    edges = np.geomspace(50, 9000, VIS_BANDS + 1) * win / sr
    lo, hi = np.floor(edges[:-1]).astype(int), np.maximum(np.floor(edges[:-1]).astype(int) + 1, np.ceil(edges[1:]).astype(int))
    hann = np.hanning(win).astype(np.float32)
    B, Wv = np.zeros((frames, VIS_BANDS), np.float32), np.zeros((frames, VIS_WAVE), np.float32)
    pick = np.linspace(win // 2 - 512, win // 2 + 511, VIS_WAVE).astype(int)
    for n in range(frames):
        seg = y[int(round(n * sr / FPS)):][:win]
        if len(seg) < win:
            break
        mag = np.abs(np.fft.rfft(seg * hann))
        B[n] = [float(np.sqrt(np.mean(mag[a:b] ** 2))) for a, b in zip(lo, hi)]
        Wv[n] = seg[pick]
    B *= np.linspace(0.6, 2.4, VIS_BANDS, dtype=np.float32)            # (the top of the spectrum is always quieter: lifted so it moves too)
    ref = float(np.percentile(B, 97)) or 1.0
    B = np.clip(B / ref, 0, 1) ** 0.75
    for n in range(1, frames):                                        # bars fall back slowly instead of flickering
        B[n] = np.maximum(B[n], B[n - 1] * 0.80)
    pk = float(np.percentile(np.abs(Wv), 99.5)) or 1.0
    Wv = np.clip(Wv / pk * 0.5 + 0.5, 0, 1)
    out = (np.round(B * 255).astype(np.uint8), np.round(Wv * 255).astype(np.uint8))
    if len(_VIS_DATA) > 6:
        _VIS_DATA.clear()
    _VIS_DATA[key] = out
    return out


def parse_vis(v, song_path, start, total):
    if not isinstance(v, dict) or not v.get("on") or not song_path or total < 2:
        return None
    col = v.get("color") if isinstance(v.get("color"), str) and re.fullmatch(r"#[0-9a-fA-F]{6}", v.get("color")) else "#ffffff"
    return {"style": v.get("style") if v.get("style") in ("bars", "wave", "circle") else "bars", "color": col, "y": _fnum(v.get("y"), 0.82, 0.05, 0.95),
            "size": _fnum(v.get("size"), 0.22, 0.05, 0.6), "op": _fnum(v.get("op"), 90, 5, 100), "song": song_path, "start": _fnum(start, 0, 0, 1e6), "total": int(total)}


def vis_box(v, W, H):
    """Where the visualizer sits on a W x H frame: (x0, y0, w, h) of the box it is drawn in. The page uses the same numbers."""
    hm = v["size"] * H
    if v["style"] == "circle":
        side = int(_math.ceil((hm * 0.45 + hm * 0.55) * 2 + 8) // 2 * 2)
        return int(round(W / 2 - side / 2)), int(round(v["y"] * H - side / 2)), side, side
    w, h = int(round(W * 0.8 / 2) * 2), int(_math.ceil(hm + 8) // 2 * 2)
    return int(round(W / 2 - w / 2)), int(round(v["y"] * H - h / 2)), w, h


def vis_draw(im, v, bands, wave, H):
    """One frame of the visualizer into the BGRA picture `im` (the size of its box)."""
    import cv2
    import numpy as np
    h, w = im.shape[:2]
    hm = v["size"] * H
    c = v["color"]
    col = (int(c[5:7], 16), int(c[3:5], 16), int(c[1:3], 16), 255)
    if v["style"] == "bars":
        pitch = w / VIS_BANDS
        for i in range(VIS_BANDS):
            bh = max(2.0, bands[i] / 255 * hm)
            cv2.rectangle(im, (int(round(i * pitch + pitch * 0.16)), int(round(h - 4 - bh))), (int(round(i * pitch + pitch * 0.84)), h - 4), col, -1)
    elif v["style"] == "wave":
        pts = np.array([[w * i / (VIS_WAVE - 1), h / 2 + (wave[i] / 255 - 0.5) * hm] for i in range(VIS_WAVE)], np.float32)
        cv2.polylines(im, [np.round(pts * 16).astype(np.int32)], False, col, max(2, int(round(H / 270))), cv2.LINE_AA, 4)
    else:
        r0, n = hm * 0.45, VIS_BANDS * 2
        lw = max(2, int(round(2 * _math.pi * r0 / n * 0.6)))
        for j in range(n):
            b = bands[j if j < VIS_BANDS else n - 1 - j]
            a = -_math.pi / 2 + 2 * _math.pi * j / n
            r1 = r0 + max(2.0, b / 255 * hm * 0.55)
            cv2.line(im, (int(round((w / 2 + r0 * _math.cos(a)) * 16)), int(round((h / 2 + r0 * _math.sin(a)) * 16))),
                     (int(round((w / 2 + r1 * _math.cos(a)) * 16)), int(round((h / 2 + r1 * _math.sin(a)) * 16))), col, lw, cv2.LINE_AA, 4)


def vis_gov(v):
    """The visualizer as a transparent video for the whole edit (made once per setting) -> a song-wide video layer."""
    from .motion import txa_norm
    import numpy as np
    x0, y0, w, h = vis_box(v, config.OUTPUT_W, config.OUTPUT_H)
    key = (v["song"], round(v["start"], 3), v["total"], v["style"], v["color"], round(v["y"], 4), round(v["size"], 4), config.OUTPUT_W, config.OUTPUT_H)
    path = _VIS_FILES.get(key)
    if not path or not os.path.exists(path):
        bands, wave = vis_data(v["song"], v["start"], v["total"])
        os.makedirs(WORK_DIR, exist_ok=True)
        path = os.path.join(WORK_DIR, f"vis_{uuid.uuid4().hex[:10]}.mov")
        proc = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgra", "-s", f"{w}x{h}", "-r", str(FPS), "-i", "-",
                                 "-c:v", "qtrle", "-pix_fmt", "argb", path], stdin=subprocess.PIPE, stderr=subprocess.DEVNULL, creationflags=NO_WINDOW)
        try:
            for n in range(v["total"]):
                im = np.zeros((h, w, 4), np.uint8)
                vis_draw(im, v, bands[n], wave[n], config.OUTPUT_H)
                proc.stdin.write(im.tobytes())
        finally:
            proc.stdin.close()
            proc.wait()
        if proc.returncode:
            raise RuntimeError("the visualizer video could not be written")
        _VIS_FILES[key] = path
    return {"img": None, "video": {"path": path, "v0": 0, "dur": v["total"] / FPS}, "w": w, "h": h, "f0": 0, "f1": v["total"],
            "x": x0 + w / 2, "y": y0 + h / 2, "scale": 100, "opacity": v["op"], "size": 100, "box": [w, h], "kf": {},
            "anim": txa_norm(None), "tw": [], "two": [], "n": 0}


@app.get("/api/song/<sid>/spectrum")
def api_song_spectrum(sid):
    """The numbers the page draws the Audio Visualizer from: the song's spectrum and waveform, one row per frame of the edit."""
    s = SONGS.get(sid)
    if not s:
        return err("That song is not loaded any more.", 404)
    start, frames = _fnum(request.args.get("start"), 0, 0, 1e6), int(_fnum(request.args.get("frames"), 0, 0, 30 * 60 * FPS))
    if frames < 2:
        return err("Nothing to analyse.")
    try:
        bands, wave = vis_data(s["path"], start, frames)
    except Exception as e:
        return err(str(e))
    import base64
    return jsonify({"frames": frames, "bands": VIS_BANDS, "wave": VIS_WAVE, "b": base64.b64encode(bands.tobytes()).decode(), "w": base64.b64encode(wave.tobytes()).decode()})


def beat_thumps(secs, trans, pulse, total, frame0=0):
    """The thumps on the finished edit (cuts + transitions + overlays): zoom terms, Flicker / Fade Out shades,
    heavy-beat flash frames. Each beat belongs to one cut and only acts while that cut is on screen."""
    terms, shade, flashes = [], {}, []
    pulse["_rot"], pulse["_rgb"], pulse["_slam"] = [], {}, []             # Slam: tilt terms, colour split {px: frames}, blur [(frame, amount)]
    pulse["_shx"], pulse["_shy"], pulse["_spark"] = [], [], []          # Screen Shake (shift terms) and Sparkle Burst (frames) of this graph
    if not (pulse["on"] and pulse["intensity"] > 0):
        return terms, shade, flashes
    I = pulse["intensity"]
    for i, s in enumerate(secs):
        tin, tout, _, _ = section_windows(secs, trans, i)
        L = (s["f1"] - s["f0"]) + tin // 2 + tout // 2
        cf0 = s["f0"] - tin // 2
        inside = lambda k: 0 <= k < L and 0 <= cf0 + k < total
        for k, heavy, kind, st in s["beats"]:
            if k <= -PULSE_FRAMES or k >= L or st <= 0:
                continue
            if kind == "spark":
                if inside(k):
                    pulse["_spark"].append(cf0 + k)
                continue
            if kind == "shake":                         # a short, dying shake: the picture is pushed in a little so its edges stay out of sight
                G = cf0 + k
                on = f"between(in-({G}),0,{SHAKE_FRAMES - 1})*between(in,{max(0, cf0)},{cf0 + L - 1})"
                terms.append(f"{0.05 * I * st:.4f}*{on}")
                pulse["_shx"].append(f"{0.018 * I * st:.4f}*iw*sin((in-({G}))*2.9)*(1-(in-({G}))/{SHAKE_FRAMES})*{on}")
                pulse["_shy"].append(f"{0.014 * I * st:.4f}*ih*cos((in-({G}))*3.7)*(1-(in-({G}))/{SHAKE_FRAMES})*{on}")
                continue
            if kind == "slam":
                G = cf0 + k
                p = (1.0 if heavy else SLAM_LIGHT) * I * st
                on = f"between(in-({G}),0,{SLAM_FRAMES - 1})*between(in,{max(0, cf0)},{cf0 + L - 1})"
                e = f"exp(-(in-({G}))/3.1)"
                terms.append(f"{0.17 * p:.4f}*{e}*{on}")
                pulse["_shx"].append(f"{0.012 * p:.4f}*iw*cos((in-({G}))*2.5)*{e}*{on}")
                pulse["_shy"].append(f"{0.012 * p:.4f}*ih*cos((in-({G}))*2.1+0.9)*{e}*{on}")
                sign = 1 if ((G + frame0) // 7) % 2 else -1
                pulse["_rot"].append(f"{sign * 2.1 * p:.4f}*{e}*cos((in-({G}))*0.55)*{on}".replace("in", "n"))
                for d, w in enumerate(SLAM_RGB):
                    if inside(k + d):
                        px = max(1, round(0.011 * p * w * config.OUTPUT_W))
                        pulse["_rgb"].setdefault(px, []).append(cf0 + k + d)
                        pulse["_slam"].append((cf0 + k + d, 0.08 * p * THUMP_BLUR_W[d]))
                if heavy:
                    for d, a in enumerate((0.5, 0.22)):
                        if inside(k + d):
                            shade.setdefault(("white", round(min(1.0, a * st * I), 2)), []).append(cf0 + k + d)
                continue
            if kind in ("flicker", "fade"):
                tab = enumerate(FLICKER_ALPHA) if kind == "flicker" else FADE_ALPHA.items()
                col = "white" if kind == "flicker" else "black"
                for d, a in tab:
                    if inside(k + d):
                        shade.setdefault((col, round(min(1.0, a * st * I), 2)), []).append(cf0 + k + d)
                continue
            big = heavy and pulse["heavy"]
            amp = (HEAVY_ZOOM if big else PULSE_ZOOM) * I * st
            G = cf0 + k
            terms.append(f"{amp:.4f}*between(in-({G}),0,{PULSE_FRAMES - 1})*pow(1-(in-({G}))/{PULSE_FRAMES},2)"
                         f"*between(in,{max(0, cf0)},{cf0 + L - 1})")
            if big:
                flashes += [cf0 + k + d for d in range(FLASH_FRAMES) if inside(k + d)]
    return terms, shade, flashes


def same_size(clip, mask, pic, mask_out, pic_out):
    """A clip and its cut-out mask, both at the clip's own size, ready to be joined.
    (Not with FFmpeg's scale2ref: from FFmpeg 7 on it can wait for ever when several clips run at once.)"""
    w, h = max(2, int(clip.get("width") or 0)), max(2, int(clip.get("height") or 0))
    return [f"[{mask}]scale={w}:{h}:flags=bicubic,setsar=1[{mask_out}]", f"[{pic}]scale={w}:{h}:flags=bicubic,setsar=1[{pic_out}]"]


def build_video_graph(secs, trans, pulse, frame0=0):
    """Inputs (relative to UPLOAD_DIR) + filter chains ending in [vout].

    Every clip becomes [head][body][tail]: the head/tail are the frames it spends
    inside a transition. Each transition is built from (tail of A, head of B) as
    its own little segment, and the whole edit is ONE concat of
    body0, trans0, body1, trans1, ... so the frame count is exact."""
    from .look import blur_levels, frame_ranges, intro_blur, look_graph, motion_blur, punch_blur, radial_expr, seq_blur, slide_blur, thump_blur_amount, title_graph, transform_fx, watermark_alpha, watermark_filter
    from .background import bgr_background, bgr_matte_filters
    from .color import grade_filters
    from .effects import fx2_input_png, tl_fx_source
    inputs, chains = [], []
    n = len(secs)
    n_in = [0]
    _GCTX.clear(); _GCTX.update(inputs=inputs, n_in=n_in)
    polish = pulse.get("polish") or {}

    def source(clip, cs_global, sp, L, tin, tout, slow_in, slow_out, own=None):
        """[k:v] -> setpts/fps/trim so output frame j = source frame at cs + offset(j/FPS).
        own = a pane with its own timing: its speed graph + frame blending are used instead of the cut's."""
        cs = cs_global
        cv, blend = (own.get("curve"), own.get("blend", False)) if own else (_cv, _blend)
        if clip["duration"] > 0.1:
            cs = cs % clip["duration"]               # clips loop when they run out
        s0 = max(0.0, cs - SEEK_MARGIN)
        ctab = curve_table(dict(cv, L=cv.get("L", L)), L) if cv else None
        need = ctab[1][-1] if ctab else L * sp / FPS
        if clip["duration"] > 0.1 and (ctab or (pulse.get("flow") and pulse.get("smooth", True) and blend)):
            # Optical flow: the slow frames are built along the motion (flow_retime), then played 1:1
            if ctab:
                offs = [ctab[1][k] for k in range(L)]
            else:
                tmap = time_map(sp, L, tin, tout, slow_in, slow_out)
                offs = [clip_offset(tmap, k / FPS) for k in range(L)]
            v0 = clip.get("v0", 0)
            loops = cs + offs[-1] >= clip["duration"] - 0.02
            if ctab or not loops:
                # (a speed graph always goes this way, with real / mixed / new frames: as a filter it became a formula with
                #  hundreds of terms, worked out for every frame, that FFmpeg took minutes over or gave up on)
                src = clip["path"] if os.path.isabs(clip["path"]) else os.path.join(UPLOAD_DIR, os.path.basename(clip["path"]))
                how = "step" if not (blend and pulse.get("smooth", True)) else "flow" if pulse.get("flow") else "blend"
                fp = retime(src, v0, clip["duration"], [cs + o for o in offs], clip.get("fps", 30.0), how)
                if fp:
                    inputs.extend(["-i", fp])
                    idx = n_in[0]
                    n_in[0] += 1
                    return f"[{idx}:v]setpts=PTS-STARTPTS,fps={FPS},trim=end_frame={L},setpts=PTS-STARTPTS"
        inputs.extend(["-threads", DECODER_THREADS, "-ss", f"{s0 + clip.get('v0', 0):.6f}", "-stream_loop", "-1",
                       "-t", f"{cs - s0 + need + 1.0:.6f}", "-i", os.path.basename(clip["path"])])
        idx = n_in[0]
        n_in[0] += 1
        off = cs - s0 + 0.001        # +1 ms: a frame landing exactly on a sample time counts as "at or before"
        if ctab:
            # Speed Graph: exact per-frame mapping. Source time O[k] is on screen at output frame k;
            # between frames it is linear, so output frame k shows the latest source frame <= O[k].
            r, O = ctab
            u = f"(PTS*TB-{off:.6f})"
            terms = [f"lt({u},{O[1]:.6f})*({u}/{r[0]:.6f})"]
            for k in range(1, L - 1):
                terms.append(f"gte({u},{O[k]:.6f})*lt({u},{O[k + 1]:.6f})*({k / FPS:.6f}+({u}-{O[k]:.6f})/{r[k]:.6f})")
            terms.append(f"gte({u},{O[L - 1]:.6f})*({(L - 1) / FPS:.6f}+({u}-{O[L - 1]:.6f})/{r[L - 1]:.6f})")
            shift = "setpts='(" + "+".join(terms) + ")/TB'"
        elif slow_in or slow_out:
            t1, t2, a1, b, a3 = time_map(sp, L, tin, tout, slow_in, slow_out)
            u1 = a1 * t1
            u2 = u1 + b * (t2 - t1)
            u = f"(PTS*TB-{off:.6f})"
            shift = (f"setpts='(if(lt({u},{u1:.6f}),{u}/{a1:.6f},if(lt({u},{u2:.6f}),"
                     f"{t1:.6f}+({u}-{u1:.6f})/{b:.6f},{t2:.6f}+({u}-{u2:.6f})/{a3:.6f})))/TB'")
        elif sp == 1.0:
            shift = f"setpts=PTS-{off:.6f}/TB"
        else:
            shift = f"setpts=(PTS-{off:.6f}/TB)/{sp:.6f}"
        # slow motion (speed < 1 or a Slow-mo window): blend neighbouring frames instead of repeating them
        slow = pulse.get("smooth", True) and blend
        # (framerate's output frame n is the blend at input time (n+1)/fps, so delay its input by one frame:
        #  blended frames then sit exactly where the frame-picking rule puts them)
        pick = f"setpts=PTS+{1 / FPS:.9f}/TB,framerate=fps={FPS}" if slow else f"fps={FPS}:round=up"
        return f"[{idx}:v]{shift},{pick},trim=start=0,setpts=PTS-STARTPTS"

    hold = lambda L: f"setsar=1,tpad=stop_mode=clone:stop_duration=2,trim=end_frame={L},setpts=PTS-STARTPTS"

    for i, s in enumerate(secs):
        tin, tout, slow_in, slow_out = section_windows(secs, trans, i)
        # clip covers its section plus half of each neighbouring transition
        L = (s["f1"] - s["f0"]) + tin // 2 + tout // 2
        sp = s.get("speed", 1.0)                     # manual speed / Sync to cut
        tm = (sp, L, tin, tout, slow_in, slow_out)
        cv = _cv = s.get("curve")
        # decided on the WHOLE edit (before chunking), so a chunk that starts mid-cut blends the same way
        _blend = s.get("blend", sp < 0.99 or bool(cv and min(cv["v"]) < 0.99)) and not s.get("bgr") and not s.get("co")
        multi = s.get("layout") in MULTI
        if multi:
            # Triptych / Duo: panes side by side; Split (9:16): top + bottom. Each pane has its own fill, mirror,
            # zoom/pan, start and sound; ONE clip from here on
            widths, gap = pane_geometry(s)
            vert = s.get("layout") == "split"
            npn = len(s["panes"])
            for k, p in enumerate(s["panes"]):
                pw, ph = (config.OUTPUT_W, widths[k]) if vert else (widths[k], config.OUTPUT_H)
                if p:
                    ptm = (p["speed"],) + tm[1:] if p.get("own") else tm
                    ch = (source(p["clip"], p.get("clipStart", s["clipStart"]), *ptm, own=p if p.get("own") else None) + "," + fill_filter(p["fill"], pw, ph, p.get("off"))
                          + (",hflip" if p.get("mirror") else "") + "," + hold(L))
                    ptf = transform_fx(p.get("tf"), L, pw, ph)             # zoom / pan inside this pane only
                    if ptf:
                        ch += "," + ptf + f",trim=end_frame={L},setpts=PTS-STARTPTS"
                else:
                    ch = (f"color=c=black:s={pw}x{ph}:r={FPS}:d={L / FPS + 0.5:.4f},"
                          f"trim=end_frame={L},setpts=PTS-STARTPTS")
                if gap and k < npn - 1 and not vert:    # gap to the right of every pane but the last
                    ch += f",pad={pw + gap}:{ph}:0:0:black"
                chains.append(ch + f",format=yuv420p,settb=1/{FPS},setpts=N[p{i}_{k}]")
            chains.append("".join(f"[p{i}_{k}]" for k in range(npn)) + f"{'vstack' if vert else 'hstack'}=inputs={npn},setsar=1,"     # (re-stamp: fps right after a stack drops the last frame)
                          f"setpts=N/{FPS}/TB,fps={FPS}[c{i}]")
            c = [f"[c{i}]setpts=PTS-STARTPTS"]
        elif s.get("co") and s.get("bgr") and not s.get("card"):
            # Cut-out / Silhouette Animator: the subject on its own layer (cut-out or flat silhouette, with a glow), moved by the
            # cut's Animation over a background made from the same shot; on the reveal beat the real shot comes back with a flash
            co, bgr = s["co"], s["bgr"]
            tbs = f"settb=1/{FPS},setpts=N"
            KO = f"(floor(t*{FPS}+0.5)+{s.get('kof', 0)})"
            chains.append(source(s["clip"], s["clipStart"], *tm) + f",split[cos{i}][cosp{i}]")
            chains.append(f"[cosp{i}]{fill_filter(s['fill'], config.OUTPUT_W, config.OUTPUT_H, s.get('off'))},{hold(L)},format=rgba,{tbs},split[cop{i}][cbg{i}]")
            chains.append(source(bgr["matte"], s["clipStart"], *tm) + "," + bgr_matte_filters(bgr) + f"[com{i}]")
            chains += same_size(s["clip"], f"com{i}", f"cos{i}", f"com2{i}", f"cos2{i}")
            ff = fill_filter(s["fill"], config.OUTPUT_W, config.OUTPUT_H, s.get("off")).replace("color=black", "color=black@0")
            sil = ""
            if co["look"] == "sil":
                r_, g_, b_ = (int(co["col"][q:q + 2], 16) for q in (1, 3, 5))
                sil = f",lutrgb=r={r_}:g={g_}:b={b_}"
            chains.append(f"[cos2{i}][com2{i}]alphamerge,format=rgba,{ff},format=rgba,{hold(L)}{sil},{tbs}[cof{i}]")
            cur = f"[cof{i}]"
            if co.get("edge"):                         # outline / splatter under the subject (= coEdge in the page)
                cur = co_edge(cur, co, L, inputs, n_in, chains, f"coe{i}")
            if co["gs"] > 0.3:
                chains.append(f"{cur}split[cof{i}a][cof{i}b]")
                chains.append(f"[cof{i}b]alphaextract,gblur=sigma={co['gs']:.2f},lut=y='255*(1-pow(1-val/255,2))',{tbs}[cog{i}]")
                chains.append(f"color=c=0x{co['gcol'][1:]}:s={config.OUTPUT_W}x{config.OUTPUT_H}:r={FPS}:d={L / FPS + 1:.4f},trim=end_frame={L},format=rgba,{tbs}[coc{i}]")
                chains.append(f"[coc{i}][cog{i}]alphamerge,{tbs}[coG{i}]")
                chains.append(f"[coG{i}][cof{i}a]overlay=format=auto,{tbs}[col{i}]")
                cur = f"[col{i}]"
            if co["behind"] == "shot":                 # Depth: the shot itself stays behind; layers marked "behind the subject" go in between
                chains.append(f"[cbg{i}]format=rgba,{tbs}[cbk{i}]")
            elif co["behind"] in ("blur", "dim"):
                sw, sh_ = max(2, config.OUTPUT_W // 8 * 2 // 2), max(2, config.OUTPUT_H // 8 * 2 // 2)
                dim = 0.55 if co["behind"] == "blur" else 0.35
                bgc = (f"[cbg{i}]scale={sw}:{sh_}:flags=area,gblur=sigma=3,scale={config.OUTPUT_W}:{config.OUTPUT_H}:flags=bilinear," if co["behind"] == "blur" else f"[cbg{i}]")
                chains.append(bgc + f"colorchannelmixer=rr={dim}:gg={dim}:bb={dim},format=rgba,{tbs}[cbk{i}]")
            else:
                colr = "black" if co["behind"] == "black" else "0x" + co["bcol"][1:]
                chains.append(f"[cbg{i}]nullsink")
                chains.append(f"color=c={colr}:s={config.OUTPUT_W}x{config.OUTPUT_H}:r={FPS}:d={L / FPS + 1:.4f},trim=end_frame={L},format=rgba,{tbs}[cbk{i}]")
            bh_ = [o_ for o_ in (pulse.get("govs") or []) if o_.get("behind")]
            if bh_:                                    # Depth: the song-wide layers set "behind the subject", between the background and the subject
                lb_ = gov_layers(f"[cbk{i}]", chains, inputs, n_in, bh_, frame0 + s["f0"] - tin // 2, L,
                                 pulse.get("tag") or os.path.join(WORK_DIR, "x"), pre=f"b{i}_")
                chains.append(f"{lb_}format=rgba,{tbs}[cbz{i}]")
                chains.append(f"[cbz{i}]null[cbk{i}x]")
            mo = s.get("mo") or {"blur": False, "dx": None, "dy": None, "sc": None, "rot": None, "fi": None, "fo": None, "vis": (0, L - 1)}
            mf, mx, my, men = mo_filters(mo, config.OUTPUT_W, config.OUTPUT_H, s.get("kof", 0), L)
            chains.append(f"{cur}null{mf},{tbs}[coa{i}]")
            chains.append(f"[cbk{i}{'x' if bh_ else ''}][coa{i}]overlay=x='{config.OUTPUT_W // 2}+({mx})-overlay_w/2':y='{config.OUTPUT_H // 2}+({my})-overlay_h/2':"
                          f"enable='{men}':eof_action=pass:format=auto,{tbs}[cov{i}]")
            if co["rv"] >= 0:                          # the reveal: the real shot, with a flash on its first two frames
                chains.append(f"[cov{i}][cop{i}]overlay=format=auto:enable='gte({KO},{co['rv']})',"
                              f"drawbox=x=0:y=0:w=iw:h=ih:color=white@0.85:t=fill:enable='eq({KO},{co['rv']})',"
                              f"drawbox=x=0:y=0:w=iw:h=ih:color=white@0.45:t=fill:enable='eq({KO},{co['rv'] + 1})',format=yuv420p[cdo{i}]")
            else:
                chains.append(f"[cop{i}]nullsink")
                chains.append(f"[cov{i}]format=yuv420p[cdo{i}]")
            c = [f"[cdo{i}]trim=end_frame={L},setpts=PTS-STARTPTS"]          # (no motion-blur mix here: the cut-out stays crisp, as in the preview)
        elif s.get("bgr"):
            # background removal: the clip and its matte with the same timing -> alpha -> fill / zoom ->
            # over the chosen background (before the effects, overlays and thumps)
            bgr = s["bgr"]
            chains.append(source(s["clip"], s["clipStart"], *tm) + f"[bgs{i}]")
            chains.append(source(bgr["matte"], s["clipStart"], *tm) + "," + bgr_matte_filters(bgr) + f"[bgm{i}]")
            chains += same_size(s["clip"], f"bgm{i}", f"bgs{i}", f"bgm2{i}", f"bgs2{i}")
            ff = fill_filter(s["fill"], config.OUTPUT_W, config.OUTPUT_H, s.get("off")).replace("color=black", "color=black@0")
            ch = f"[bgs2{i}][bgm2{i}]alphamerge,format=rgba,{ff},format=rgba,{hold(L)}"
            chains.append(ch + f",settb=1/{FPS},setpts=N[bgf{i}]")
            bg = bgr_background(dict(bgr, bg="black" if bgr["bg"] == "transparent" else bgr["bg"]), config.OUTPUT_W, config.OUTPUT_H, L, inputs, n_in, chains, f"bgb{i}")
            chains.append(f"{bg}settb=1/{FPS},setpts=N[bgb2{i}]")
            chains.append(f"[bgb2{i}][bgf{i}]overlay=format=auto,format=yuv420p,trim=end_frame={L},setpts=PTS-STARTPTS[bgo{i}]")
            c = [f"[bgo{i}]setpts=PTS-STARTPTS"]
            ttf = transform_fx(s.get("tf"), L)            # zoom / pan: the whole cut (subject + background), like any cut
            if ttf:
                c += [ttf, f"trim=end_frame={L}", "setpts=PTS-STARTPTS"]
        elif s.get("mo") and not s.get("card") and not (s.get("co") and s.get("bgr")):
            # a moving cut: the whole picture moves (with a card, the card moves instead) (and the zoom / pan is part of that picture), not a frame-sized cut-out of it
            Kb = ov_mb_k(s["mo"], config.OUTPUT_W, config.OUTPUT_H, L) if s["mo"].get("blur") else 1
            if Kb > 1:                                 # Motion blur: the moving picture at Kb moments inside each frame, averaged - a smear as long as the move is fast
                chains.append(source(s["clip"], s["clipStart"], *tm) + f",split={Kb}" + "".join(f"[fbs{i}_{q}]" for q in range(Kb)))
                for q in range(Kb):
                    chains.extend(bs_free_picture(s, L, f"[fbs{i}_{q}]null", f"{i}_{q}", dk=OV_MB_A * (q / (Kb - 1) - 0.5)))
                chains.append("".join(f"[mo{i}_{q}]" for q in range(Kb)) + f"mix=inputs={Kb}:weights='{' '.join(['1'] * Kb)}',format=yuv420p[mo{i}]")
            else:
                chains.extend(bs_free_picture(s, L, source(s["clip"], s["clipStart"], *tm), i))
            c = [f"[mo{i}]trim=end_frame={L},setpts=PTS-STARTPTS"]
        else:
            c = [source(s["clip"], s["clipStart"], *tm), fill_filter(s["fill"], config.OUTPUT_W, config.OUTPUT_H, s.get("off")), hold(L)]

        free = bool(s.get("mo")) and not multi and not s.get("bgr") and not s.get("card")
        co_on = bool(s.get("co") and s.get("bgr") and not s.get("card") and not multi)
        tfx = None if multi or s.get("bgr") or free or co_on else transform_fx(s.get("tf"), L)
        if tfx:
            c.append(tfx)
        if s.get("card"):
            # Cards & Frames: the cut's picture (each pane of a Duo / Triptych / Split) on a card with a border and a shadow,
            # over a background made from the same picture; the cut's Animation moves the cards (+ the tilt)
            cd = s["card"]
            if multi:
                widths, gap = pane_geometry(s)
                vert = s.get("layout") == "split"
                rects, pos = [], 0
                for k, wk in enumerate(widths):
                    rects.append((0, pos, config.OUTPUT_W, wk) if vert else (pos, 0, wk, config.OUTPUT_H))
                    pos += wk + (0 if vert else gap)
            else:
                vert, rects = False, [(0, 0, config.OUTPUT_W, config.OUTPUT_H)]
            ncd = 0 if cd["free"] else len(rects)      # Free cards: only the background is made here, every card is a layer of its own
            lay = None if cd["free"] else card_layout(cd, ncd, vert, [r_[2] / r_[3] for r_ in rects])
            fpng, mpng, spng = card_art(cd, lay) if lay else (None, None, None)
            tbs = f"settb=1/{FPS},setpts=N"
            chains.append(",".join(c) + f",format=rgba,{hold(L)},{tbs},split={ncd + 1}[cbg{i}]" + "".join(f"[cpc{i}_{k}]" for k in range(ncd)))
            if cd["bg"] in ("blur", "dim"):
                sw, sh_ = max(2, config.OUTPUT_W // 8 * 2 // 2), max(2, config.OUTPUT_H // 8 * 2 // 2)
                dim = 0.55 if cd["bg"] == "blur" else 0.35
                bgc = (f"[cbg{i}]scale={sw}:{sh_}:flags=area,gblur=sigma=3,scale={config.OUTPUT_W}:{config.OUTPUT_H}:flags=bilinear," if cd["bg"] == "blur" else f"[cbg{i}]")
                chains.append(bgc + f"colorchannelmixer=rr={dim}:gg={dim}:bb={dim},format=rgba,{tbs}[cbk{i}]")
            else:
                colr = "black" if cd["bg"] == "black" else "0x" + cd["bgcol"][1:]
                chains.append(f"[cbg{i}]nullsink")
                chains.append(f"color=c={colr}:s={config.OUTPUT_W}x{config.OUTPUT_H}:r={FPS}:d={L / FPS + 1:.4f},trim=end_frame={L},format=rgba,{tbs}[cbk{i}]")
            if cd["free"]:
                chains.append(f"[cbk{i}]format=yuv420p[cdo{i}]")
                c = [f"[cdo{i}]trim=end_frame={L},setpts=PTS-STARTPTS"]
            elif cd.get("q3"):                         # 3D Layers: each card (and its shadow) drawn in perspective from the page's corners
                q3 = cd["q3"]
                kof = s.get("kof", 0)
                KP = f"(on-1+{kof})" if kof else "(on-1)"
                KO = f"(floor(t*{FPS}+0.5)+{kof})" if kof else f"floor(t*{FPS}+0.5)"
                PD = C3D_PAD
                # (the page sends top-left, top-right, bottom-right, bottom-left; FFmpeg's corners 2 / 3 are bottom-left / bottom-right)
                persp = lambda Q: ":".join(f"{nm}='{mo_expr(Q[ci], KP)}'" for ci, nm in zip((0, 1, 2, 3, 6, 7, 4, 5), ("x0", "y0", "x1", "y1", "x2", "y2", "x3", "y3")))
                fr_src = fx2_input_png(fpng, L, inputs, n_in)
                chains.append(f"{fr_src},format=rgba,{tbs},split={ncd}" + "".join(f"[cfr{i}_{k}]" for k in range(ncd)))
                mk_src = fx2_input_png(mpng, L, inputs, n_in)
                chains.append(f"{mk_src},format=gray,{tbs},split={ncd}" + "".join(f"[cmk{i}_{k}]" for k in range(ncd)))
                if spng:
                    sh_src = fx2_input_png(spng, L, inputs, n_in)
                    chains.append(f"{sh_src},format=rgba,{tbs},split={ncd}" + "".join(f"[csh{i}_{k}]" for k in range(ncd)))
                chains.append(f"color=c=black@0:s={config.OUTPUT_W}x{config.OUTPUT_H}:r={FPS}:d={L / FPS + 1:.4f},trim=end_frame={L},format=rgba,{tbs}[c3s{i}_0]")
                cur = f"[c3s{i}_0]"
                for k in range(ncd):
                    rx, ry, rw, rh = rects[k]
                    chains.append(f"[cpc{i}_{k}]crop={rw}:{rh}:{rx}:{ry},scale={lay['iw']}:{lay['ih']}:force_original_aspect_ratio=increase:flags=bicubic,"
                                  f"crop={lay['iw']}:{lay['ih']},setsar=1,format=rgba,{tbs}[cpk{i}_{k}]")
                    chains.append(f"[cpk{i}_{k}][cmk{i}_{k}]alphamerge,{tbs}[cpm{i}_{k}]")
                    chains.append(f"[cfr{i}_{k}][cpm{i}_{k}]overlay=x={lay['bw']}:y={lay['bw']}:format=auto,pad=iw+{2 * PD}:ih+{2 * PD}:{PD}:{PD}:color=black@0,"
                                  f"scale={config.OUTPUT_W}:{config.OUTPUT_H}:flags=bicubic,setsar=1,format=rgba,"
                                  f"perspective={persp(q3['cards'][k]['c'])}:sense=destination:eval=frame:interpolation=linear,{tbs}[c3c{i}_{k}]")
                    if spng:
                        chains.append(f"[csh{i}_{k}]pad=iw+{2 * PD}:ih+{2 * PD}:{PD}:{PD}:color=black@0,scale={config.OUTPUT_W}:{config.OUTPUT_H}:flags=bilinear,setsar=1,format=rgba,"
                                      f"perspective={persp(q3['cards'][k]['s'])}:sense=destination:eval=frame:interpolation=linear,{tbs}[c3h{i}_{k}]")
                for k in q3["order"]:
                    en = f"gte({KO},{q3['cards'][k]['a']})"
                    if spng:
                        chains.append(f"{cur}[c3h{i}_{k}]overlay=format=auto:enable='{en}',{tbs}[c3sh{i}_{k}]")
                        cur = f"[c3sh{i}_{k}]"
                    chains.append(f"{cur}[c3c{i}_{k}]overlay=format=auto:enable='{en}',{tbs}[c3sc{i}_{k}]")
                    cur = f"[c3sc{i}_{k}]"
                fades = ""
                mo0 = s.get("mo") or {}
                for kind, r_ in (("in", mo0.get("fi")), ("out", mo0.get("fo"))):
                    if r_:
                        a_, n_ = r_[0] - kof, r_[1]
                        if a_ + n_ <= 0 and kind == "in":
                            continue
                        if a_ < 0:
                            n_, a_ = max(1, n_ + a_), 0
                        fades += f",fade=t={kind}:s={a_}:n={n_}:alpha=1"
                chains.append(f"[cbk{i}]{cur}overlay=format=auto{fades and ''},format=yuv420p[cdo{i}]" if not fades else f"{cur}null{fades}[c3f{i}]")
                if fades:
                    chains.append(f"[cbk{i}][c3f{i}]overlay=format=auto,format=yuv420p[cdo{i}]")
                c = [f"[cdo{i}]trim=end_frame={L},setpts=PTS-STARTPTS"]
            else:
                chains.append(f"color=c=black@0:s={lay['UW']}x{lay['UH']}:r={FPS}:d={L / FPS + 1:.4f},trim=end_frame={L},format=rgba,{tbs}[cu{i}_0]")
                cur = f"[cu{i}_0]"
                fr_src = fx2_input_png(fpng, L, inputs, n_in)
                chains.append(f"{fr_src},format=rgba,{tbs},split={ncd}" + "".join(f"[cfr{i}_{k}]" for k in range(ncd)))
                mk_src = fx2_input_png(mpng, L, inputs, n_in)
                chains.append(f"{mk_src},format=gray,{tbs},split={ncd}" + "".join(f"[cmk{i}_{k}]" for k in range(ncd)))
                if spng:
                    sh_src = fx2_input_png(spng, L, inputs, n_in)
                    chains.append(f"{sh_src},format=rgba,{tbs},split={ncd}" + "".join(f"[csh{i}_{k}]" for k in range(ncd)))
                    sdx = cd["sd"] * _math.cos(_math.radians(cd["sa"]))
                    sdy = cd["sd"] * _math.sin(_math.radians(cd["sa"]))
                    for k, (lx, ly) in enumerate(lay["cards"]):
                        chains.append(f"{cur}[csh{i}_{k}]overlay=x={round(lx + sdx - lay['pad'])}:y={round(ly + sdy - lay['pad'])}:format=auto,{tbs}[cus{i}_{k}]")
                        cur = f"[cus{i}_{k}]"
                for k, (lx, ly) in enumerate(lay["cards"]):
                    rx, ry, rw, rh = rects[k]
                    chains.append(f"{cur}[cfr{i}_{k}]overlay=x={lx}:y={ly}:format=auto,{tbs}[cuf{i}_{k}]")
                    chains.append(f"[cpc{i}_{k}]crop={rw}:{rh}:{rx}:{ry},scale={lay['iw']}:{lay['ih']}:force_original_aspect_ratio=increase:flags=bicubic,"
                                  f"crop={lay['iw']}:{lay['ih']},setsar=1,format=rgba,{tbs}[cpk{i}_{k}]")
                    chains.append(f"[cpk{i}_{k}][cmk{i}_{k}]alphamerge,{tbs}[cpm{i}_{k}]")
                    chains.append(f"[cuf{i}_{k}][cpm{i}_{k}]overlay=x={lx + lay['bw']}:y={ly + lay['bw']}:format=auto,{tbs}[cuc{i}_{k}]")
                    cur = f"[cuc{i}_{k}]"
                mo = dict(s["mo"]) if s.get("mo") else {"blur": False, "dx": None, "dy": None, "sc": None, "rot": None, "fi": None, "fo": None, "vis": (0, L - 1)}
                if abs(cd["tilt"]) > 0.01:
                    mo["rot"] = [(k_, v_ + cd["tilt"]) for k_, v_ in mo["rot"]] if mo.get("rot") else [(0, cd["tilt"])]
                mf, mx, my, men = mo_filters(mo, lay["UW"], lay["UH"], s.get("kof", 0), L)
                chains.append(f"{cur}null{mf},{tbs}[cun{i}]")
                chains.append(f"[cbk{i}][cun{i}]overlay=x='{lay['gx']:.2f}+({mx})-overlay_w/2':y='{lay['gy']:.2f}+({my})-overlay_h/2':"
                              f"enable='{men}':eof_action=pass:format=auto,format=yuv420p[cdo{i}]")
                c = [f"[cdo{i}]trim=end_frame={L},setpts=PTS-STARTPTS"]
            if s.get("mo") and s["mo"].get("blur"):
                c.append("tmix=frames=3:weights='1 2 1'")
        elif s.get("mo") and not free and not co_on:
            # Animation of the cut's own picture: it slides / scales / turns / fades over black (its overlays stay put)
            mf, mx, my, men = mo_filters(s["mo"], config.OUTPUT_W, config.OUTPUT_H, s.get("kof", 0), L)
            chains.append(",".join(c) + f",format=rgba,settb=1/{FPS},setpts=N{mf}[mv{i}]")
            chains.append(f"color=c=black:s={config.OUTPUT_W}x{config.OUTPUT_H}:r={FPS}:d={L / FPS + 1:.4f},trim=end_frame={L},settb=1/{FPS},setpts=N[mb{i}]")
            chains.append(f"[mb{i}][mv{i}]overlay=x='{config.OUTPUT_W // 2}+({mx})-overlay_w/2':y='{config.OUTPUT_H // 2}+({my})-overlay_h/2':"
                          f"enable='{men}':eof_action=pass:format=auto,format=yuv420p[mo{i}]")
            c = [f"[mo{i}]trim=end_frame={L},setpts=PTS-STARTPTS"]
            if s["mo"].get("blur"):                     # Motion Blur on a recorded / animated move: neighbouring frames are mixed, so only what moves smears
                c.append("tmix=frames=3:weights='1 2 1'")
        if s.get("ovs"):
            # Overlays: pictures / GIFs / videos composited onto the cut HERE, before the pulse zoom and the
            # transitions, so the whole composite thumps, slides and spins as one picture
            chains.append(",".join(c) + f",format=yuv420p,settb=1/{FPS},setpts=N[op{i}]")
            cur = f"[op{i}]"
            for j, o in enumerate(s["ovs"]):
                oc = o["clip"]
                mw, mh = max(2, oc.get("width") or 2), max(2, oc.get("height") or 2)
                cdv = o.get("card")
                if cdv:                                # a free card: its own frame, shape and shadow round its own clip
                    clay = card_layout(dict(cdv, size=o["scale"] * 100, gap=0), 1, False, [mw / mh])
                    ow, oh = clay["cw"], clay["ch"]
                    cf = max(clay["iw"] / mw, clay["ih"] / mh) * cdv["pz"] / 100
                    pw_, ph_ = max(clay["iw"], round(mw * cf / 2) * 2), max(clay["ih"], round(mh * cf / 2) * 2)      # the clip's size behind the card's window
                else:
                    ow = max(2, round(config.OUTPUT_W * o["scale"] / 2) * 2)
                    oh = max(2, round(ow * mh / mw / 2) * 2)
                    pw_, ph_ = ow, oh
                ox, oy = round(o["x"] - ow / 2), round(o["y"] - oh / 2)
                k0, spd = o.get("k0", 0), o.get("sp", 1)
                win = ""
                if o.get("win"):
                    KW = f"(floor(t*{FPS}+0.5)+{k0})" if k0 else f"floor(t*{FPS}+0.5)"
                    win = f"between({KW},{o['win'][0]},{o['win'][1] - 1})"
                if oc.get("kind") == "photo":
                    inputs.extend(["-loop", "1", "-framerate", str(FPS), "-t", f"{L / FPS + 1:.4f}", "-i", os.path.basename(oc.get("image") or oc["path"])])
                    pick = f"trim=end_frame={L + 1}"
                else:
                    dur = oc.get("duration") or 1
                    t0 = ((o.get("t0", 0) - o.get("at", 0)) / FPS * spd + o.get("ss", 0)) % dur if dur > 0.1 else 0        # (its clip starts when it arrives, from its own start point)
                    ina, pick = loop_from(oc["path"], t0 + oc.get("v0", 0), L, spd)
                    inputs.extend(ina)
                idx = n_in[0]
                n_in[0] += 1
                alpha = f",colorchannelmixer=aa={o['opacity']:.4f}" if o["opacity"] < 0.999 else ""
                fadein = f",fade=t=in:st=0:d={o['fade'] / FPS:.4f}:alpha=1" if o.get("fade") else ""
                osrc = f"[{idx}:v]{pick},setpts=PTS-STARTPTS"
                if o.get("bgr"):                       # the overlay's own background removed: its matte, with the same timing, becomes its alpha
                    ob = o["bgr"]
                    om = ob["matte"]
                    if oc.get("kind") == "photo":
                        inputs.extend(["-stream_loop", "-1", "-t", f"{L / FPS + 1:.4f}", "-i", os.path.basename(om["path"])])
                    else:
                        ina, mpick = loop_from(om["path"], t0 + om.get("v0", 0), L, spd)
                        inputs.extend(ina)
                    midx = n_in[0]
                    n_in[0] += 1
                    if oc.get("kind") == "photo":
                        mpick = f"setpts=PTS-STARTPTS,fps={FPS}:round=up,trim=end_frame={L + 1}"
                    chains.append(f"{osrc}[obs{i}_{j}]")
                    chains.append(f"[{midx}:v]{mpick},setpts=PTS-STARTPTS,{bgr_matte_filters(ob)}[obm{i}_{j}]")
                    chains += same_size(oc, f"obm{i}_{j}", f"obs{i}_{j}", f"obm2{i}_{j}", f"obs2{i}_{j}")
                    chains.append(f"[obs2{i}_{j}][obm2{i}_{j}]alphamerge,format=rgba[oba{i}_{j}]")
                    osrc = f"[oba{i}_{j}]setpts=PTS-STARTPTS"
                # a see-through layer is resized on premultiplied colour: what is hidden under its clear pixels never shows on its edge
                thru = bool(o.get("bgr") or oc.get("alpha_video") or oc.get("kind") == "photo")
                def fit(w_, h_, thru=thru):
                    if not thru:
                        return f"scale={w_}:{h_}:flags=bicubic,setsar=1,format=rgba"
                    fl_ = "area" if (oc.get("width") or 0) > w_ else "bicubic"
                    return f"format=rgba,premultiply=inplace=1,scale={w_}:{h_}:flags={fl_},setsar=1,unpremultiply=inplace=1"
                if o.get("fx"):                         # the layer's own effects (Glitch, VHS...), on its own picture
                    osrc = tl_fx_source(o["fx"], f"{osrc},{fit(pw_, ph_)}", pw_, ph_, L + 1, inputs, n_in, chains,
                                        f"O{i}_{j}", pulse.get("tag") or os.path.join(WORK_DIR, "x"))
                tl_ = o.get("tilt") or 0
                if cdv or abs(tl_) >= 0.01:            # the card (or the turned picture) is built as one see-through picture, then placed / moved like any layer
                    tbo, mid_ = f"settb=1/{FPS},setpts=N", (ox + ow / 2, oy + oh / 2)
                    if cdv:
                        plate, mpng = card_plate(cdv, clay)
                        chains.append(f"{osrc},{fit(pw_, ph_)},crop={clay['iw']}:{clay['ih']}:x='(in_w-out_w)*{0.5 + cdv['px'] / 200:.4f}':"
                                      f"y='(in_h-out_h)*{0.5 + cdv['py'] / 200:.4f}',{tbo},split[ofp{i}_{j}][ofq{i}_{j}]")
                        chains.append(f"[ofq{i}_{j}]alphaextract,format=gray[ofa{i}_{j}]")
                        chains.append(f"{fx2_input_png(mpng, L + 1, inputs, n_in)},format=gray,{tbo}[ofm{i}_{j}]")
                        chains.append(f"[ofa{i}_{j}][ofm{i}_{j}]blend=all_mode=multiply,{tbo}[ofn{i}_{j}]")
                        chains.append(f"[ofp{i}_{j}][ofn{i}_{j}]alphamerge,{tbo}[ofc{i}_{j}]")
                        chains.append(f"{fx2_input_png(plate, L + 1, inputs, n_in)},format=rgba,{tbo}[ofb{i}_{j}]")
                        lx_, ly_ = clay["cards"][0]
                        chains.append(f"[ofb{i}_{j}][ofc{i}_{j}]overlay=x={lx_ + clay['bw']}:y={ly_ + clay['bw']}:format=auto:eof_action=repeat,format=rgba,{tbo}[ofd{i}_{j}]")
                        osrc, bw_, bh_ = f"[ofd{i}_{j}]null", clay["UW"], clay["UH"]
                    else:
                        osrc, bw_, bh_ = f"{osrc},{fit(ow, oh)}", ow, oh
                    ow, oh = ov_turned(bw_, bh_, tl_)
                    if abs(tl_) >= 0.01:
                        osrc += f",premultiply=inplace=1,{TURN_PAD},rotate=a={tl_:.3f}*PI/180:ow={ow}:oh={oh}:c=black@0:bilinear=1,unpremultiply=inplace=1"
                    ox, oy = round(mid_[0] - ow / 2), round(mid_[1] - oh / 2)
                omo = o.get("mo")
                Kb = ov_mb_k(omo, ow, oh, L) if omo and omo.get("blur") else 1
                if Kb > 1:                             # animated with Motion blur: the cut with the layer placed at K sub-frame moments, averaged
                    ocx, ocy = ox + ow / 2, oy + oh / 2
                    chains.append(f"{osrc},{fit(ow, oh)}{alpha}{fadein},settb=1/{FPS},setpts=N,split={Kb}"
                                  + "".join(f"[obS{i}_{j}_{q}]" for q in range(Kb)))
                    chains.append(f"{cur}split={Kb}" + "".join(f"[obC{i}_{j}_{q}]" for q in range(Kb)))
                    for q in range(Kb):
                        mof_, mx_, my_, men_ = mo_filters(omo, ow, oh, k0, L, dk=OV_MB_A * (q / (Kb - 1) - 0.5), glide=False)      # (many copies averaged: no canvas for each)
                        men_ = f"{men_}*{win}" if win else men_
                        chains.append(f"[obS{i}_{j}_{q}]null{mof_}[obX{i}_{j}_{q}]")
                        chains.append(f"[obC{i}_{j}_{q}][obX{i}_{j}_{q}]overlay=x='{ocx:.1f}+({mx_})-overlay_w/2':y='{ocy:.1f}+({my_})-overlay_h/2':enable='{men_}':"
                                      f"eof_action=repeat:format=auto,format=yuv420p[obO{i}_{j}_{q}]")
                    chains.append("".join(f"[obO{i}_{j}_{q}]" for q in range(Kb)) + f"mix=inputs={Kb}:weights='{' '.join(['1'] * Kb)}',format=yuv420p[oo{i}_{j}]")
                    cur = f"[oo{i}_{j}]"
                    continue
                mof, mxe, mye, men = mo_filters(omo, ow, oh, k0, L) if omo else ("", "0", "0", "")
                if omo and win:
                    men = f"{men}*{win}"
                wen = f":enable='{win}'" if win else ""
                chains.append(f"{osrc},{fit(ow, oh)}{alpha}{fadein},"
                              f"settb=1/{FPS},setpts=N{mof}[oi{i}_{j}]")
                if omo:                                # animated: the layer's centre moves, so it is placed by its centre
                    ocx, ocy = ox + ow / 2, oy + oh / 2
                    chains.append(f"{cur}[oi{i}_{j}]overlay=x='{ocx:.1f}+({mxe})-overlay_w/2':y='{ocy:.1f}+({mye})-overlay_h/2':enable='{men}':"
                                  f"eof_action=repeat:format=auto,format=yuv420p[oo{i}_{j}]")
                    cur = f"[oo{i}_{j}]"
                    continue
                if o.get("shadow") and not cdv:        # soft drop shadow: the layer's own shape, black, blurred, a little down-right
                    pad, sig = OV_SHADOW_PAD, OV_SHADOW_SIGMA * config.OUTPUT_W / 1920
                    dx_, dy_ = round(OV_SHADOW_DX * config.OUTPUT_W / 1920), round(OV_SHADOW_DY * config.OUTPUT_W / 1920)
                    chains.append(f"[oi{i}_{j}]split[oj{i}_{j}][ok{i}_{j}]")
                    chains.append(f"[ok{i}_{j}]pad=iw+{2 * pad}:ih+{2 * pad}:{pad}:{pad}:color=black@0,colorchannelmixer=rr=0:gg=0:bb=0:aa={o['shadow']:.3f},"
                                  f"gblur=sigma={sig:.2f}:steps=2[os{i}_{j}]")
                    chains.append(f"{cur}[os{i}_{j}]overlay=x={ox - pad + dx_}:y={oy - pad + dy_}:eof_action=repeat:format=auto{wen}[ot{i}_{j}]")
                    chains.append(f"[ot{i}_{j}][oj{i}_{j}]overlay=x={ox}:y={oy}:eof_action=repeat:format=auto{wen},format=yuv420p[oo{i}_{j}]")
                else:
                    chains.append(f"{cur}[oi{i}_{j}]overlay=x={ox}:y={oy}:eof_action=repeat:format=auto{wen},format=yuv420p[oo{i}_{j}]")
                cur = f"[oo{i}_{j}]"
            c = [f"{cur}trim=end_frame={L},setpts=PTS-STARTPTS"]
        if s.get("grade"):
            # Colour (Lift / Gamma / Gain, RGB Curves, HSL Secondary): on the finished cut picture, before its Looks and effects (= the preview)
            c += grade_filters(s["grade"]) + ["format=yuv420p"]
        if s.get("lfx"):
            # Looks from the Timeline's effect library (VHS, RGB split, bloom...): the same filters, on the finished cut picture
            lch = tl_fx_source(s["lfx"], ",".join(c) + ",format=rgba", config.OUTPUT_W, config.OUTPUT_H, L, inputs, n_in, chains, f"L{i}",
                               pulse.get("tag") or os.path.join(WORK_DIR, "x"), k0=s.get("fxoff", 0))
            chains.append(lch + f",format=yuv420p,settb=1/{FPS},setpts=N[lfx{i}]")
            c = [f"[lfx{i}]trim=end_frame={L},setpts=PTS-STARTPTS"]
        # the cut's own Effects (before the thumps, which now act on the finished edit)
        s["_tin"] = tin
        c = cut_fx_chain(c, s, i, L, inputs, n_in, chains, pulse.get("tag") or os.path.join(WORK_DIR, "x"), pulse)
        terms = []
        # Zoom Punch: the outgoing clip accelerates into a zoom right up to the hard cut,
        # the incoming one lands slightly zoomed and settles
        Tp = pulse.get("tlen", TLEN_DEFAULT)
        if i < n - 1 and trans[i]["type"] == "punch":           # punch in: 100% -> 110% into the hard cut
            tp = max(2, min(punch_len(Tp), L - 1))
            x = f"((in-{L - tp}+1)/{tp})"
            terms.append(f"{PUNCH_ZOOM}*if(gte(in,{L - tp}),{x}*{x}*(3-2*{x}),0)")
        if i > 0 and trans[i - 1]["type"] == "punch":           # ...and the next clip punches back out from 110%
            hh = max(2, min(punch_len(Tp), L - 1))
            x = f"(in/{hh})"
            terms.append(f"{PUNCH_ZOOM}*if(lt(in,{hh}),1-{x}*{x}*(3-2*{x}),0)")
        # Zoom Punch Sync: deep zoom into the beat, hard cut, the next clip snaps back out of the zoom
        if i < n - 1 and trans[i]["type"] == "zsync":
            tp = max(2, min(Tp, L - 1))
            x = f"((in-{L - tp}+1)/{tp})"
            terms.append(f"{ZSYNC_ZOOM}*if(gte(in,{L - tp}),pow({x},3),0)")
        if i > 0 and trans[i - 1]["type"] == "zsync":
            hh = max(2, min(Tp, L - 1))
            terms.append(f"{ZSYNC_ZOOM}*if(lt(in,{hh}),pow(1-in/{hh},3),0)")
        # Slow-mo transition: zoom in at the end of the outgoing clip, out at the start of the incoming one
        if slow_out and trans[i]["type"] != "slowout":
            A = L - tout
            x = f"((in-{A})/{tout})"
            terms.append(f"{SLOWMO_ZOOM}*if(gte(in,{A}),{x}*{x}*(3-2*{x}),0)")
        if slow_in and trans[i - 1]["type"] != "slowin":
            x = f"(in/{tin})"
            terms.append(f"{SLOWMO_ZOOM}*if(lt(in,{tin}),1-{x}*{x}*(3-2*{x}),0)")
        if terms:
            z = "1+" + "+".join(terms)
            c.append(f"zoompan=z='{z}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)'"
                     f":d=1:s={config.OUTPUT_W}x{config.OUTPUT_H}:fps={FPS}")
            c.append("setpts=PTS-STARTPTS")
        # end on fps=30 so every stream carries a constant-rate tag (FFmpeg 7+ needs it)
        c += ["format=yuv420p", f"settb=1/{FPS}", "setpts=N", f"fps={FPS}"]
        # Camera moves (Zoom in / out, Slides, Spin, Vignette): the first / last frames of the clip move and blur, hard cut between
        cam_in = trans[i - 1]["type"] if i > 0 and trans[i - 1]["type"] in CAM_TYPES else None
        cam_out = trans[i]["type"] if i < n - 1 and trans[i]["type"] in CAM_TYPES else None
        hh_c, tp_c = cam_lens(L, Tp, cam_in, cam_out, tin, tout) if (cam_in or cam_out) else (0, 0)
        if hh_c or tp_c:
            parts = []
            if hh_c:
                parts.append(("H", 0, hh_c, cam_in, "in"))
            if L - tp_c > hh_c:
                parts.append(("M", hh_c, L - tp_c, None, None))
            if tp_c:
                parts.append(("T", L - tp_c, L, cam_out, "out"))
            chains.append(",".join(c) + f",split={len(parts)}" + "".join(f"[cm{i}{p_[0]}0]" for p_ in parts))
            outs = []
            for lab, a_, b_, typ_, side in parts:
                chains.append(f"[cm{i}{lab}0]trim=start_frame={a_}:end_frame={b_},setpts=PTS-STARTPTS,format=yuv420p,settb=1/{FPS},setpts=N[cm{i}{lab}1]")
                if typ_:
                    cam_window(chains, f"[cm{i}{lab}1]", f"cm{i}{lab}2", b_ - a_, typ_, side, pulse.get("blur", True), f"c{i}{lab}")
                    outs.append(f"[cm{i}{lab}2]")
                else:
                    outs.append(f"[cm{i}{lab}1]")
            chains.append("".join(outs) + f"concat=n={len(outs)}:v=1:a=0,format=yuv420p,settb=1/{FPS},setpts=N,fps={FPS}[cm{i}o]")
            c = [f"[cm{i}o]null", "format=yuv420p", f"settb=1/{FPS}", "setpts=N", f"fps={FPS}"]

        # [head][body][tail]: only frames inside a transition window go to the transition
        typ_in = trans[i - 1]["type"] if i > 0 and tin else None
        typ_out = trans[i]["type"] if i < n - 1 and tout else None
        segs = []
        shape_mv = lambda t_: tr_parse(t_)[0] in SHAPE_BASE and (tr_parse(t_)[1] or tr_parse(t_)[2])
        if typ_in:
            segs.append((f"h{i}", 0, tin, ("cam", typ_in, "in") if shape_mv(typ_in) else None))
        m0, m1 = tin, L - tout
        if m1 > m0:
            segs.append((f"b{i}", m0, m1, None))
        if typ_out:
            segs.append((f"t{i}", L - tout, L, ("cam", typ_out, "out") if shape_mv(typ_out) else None))
        if len(segs) == 1:
            lab, a, b, fx = segs[0]
            chains.append(",".join(c) + f",split=1[s{i}_0]")
        else:
            chains.append(",".join(c) + f",split={len(segs)}" + "".join(f"[s{i}_{k}]" for k in range(len(segs))))
        for k, (lab, a, b, fx) in enumerate(segs):
            cam_ = isinstance(fx, tuple)
            chains.append(f"[s{i}_{k}]trim=start_frame={a}:end_frame={b},setpts=PTS-STARTPTS"
                          + (f",{fx}" if fx and not cam_ else "") + f",format=yuv420p,settb=1/{FPS},setpts=N,fps={FPS}[{lab}{'r' if cam_ else ''}]")
            if cam_:        # Shape + Zoom / Punch: the old shot pushes in, the new one lands (blurred like the camera moves)
                cam_window(chains, f"[{lab}r]", lab, b - a, fx[1], fx[2], pulse.get("blur", True), f"w{lab}", mid=True)


    # transitions: each is one T-frame segment built from (tail of A, head of B)
    blur_on = pulse.get("blur", True)
    for i in range(n - 1):
        t, T = trans[i], trans[i]["tf"]
        if not T:
            continue
        A, B = f"[t{i}]", f"[h{i + 1}]"
        typ = t["type"]
        base_, pun_, _zm = tr_parse(typ)
        if typ in SLIDES:
            # eased slide: both shots sit side by side, a window moves across with ease-in-out
            E = ease_expr(f"((n+0.5)/{T})")
            if typ == "left":
                g = f"{A}{B}hstack=inputs=2,crop={config.OUTPUT_W}:{config.OUTPUT_H}:x='{config.OUTPUT_W}*{E}':y=0:exact=1"
            elif typ == "right":
                g = f"{B}{A}hstack=inputs=2,crop={config.OUTPUT_W}:{config.OUTPUT_H}:x='{config.OUTPUT_W}*(1-{E})':y=0:exact=1"
            elif typ == "up":
                g = f"{A}{B}vstack=inputs=2,crop={config.OUTPUT_W}:{config.OUTPUT_H}:x=0:y='{config.OUTPUT_H}*{E}':exact=1"
            else:
                g = f"{B}{A}vstack=inputs=2,crop={config.OUTPUT_W}:{config.OUTPUT_H}:x=0:y='{config.OUTPUT_H}*(1-{E})':exact=1"
            fx = []
            if blur_on:
                horiz = typ in ("left", "right")
                for lvl, frames in sorted(blur_levels(slide_blur(T, config.OUTPUT_W if horiz else config.OUTPUT_H), SLIDE_LEVELS).items()):
                    sig = f"sigma={lvl}:sigmaV=0" if horiz else f"sigma=0.01:sigmaV={lvl}"
                    fx.append(f"gblur={sig}:steps=2:enable='{frame_ranges(frames)}'")
            # (stacking can drop the last frame - pad + trim keeps the window exactly T frames)
            chains.append(",".join([g, f"setpts=N/{FPS}/TB"] + fx + ["format=yuv420p", "tpad=stop_mode=clone:stop=2", f"trim=end_frame={T}",
                                               f"settb=1/{FPS}", "setpts=N", f"fps={FPS}"]) + f"[x{i}]")
        elif typ in ("dip", "flashw", "bflash"):
            # Dip to black / Flash white: A fades out over the first half of the window, B fades in over the second
            # (the fade filter, not xfade=fadeblack: its black / white are right for every pixel range)
            N, col = T // 2, ("black" if typ == "dip" else "white")
            if typ == "bflash":
                # Blur flash: hard cut in the middle; around it the picture blurs, pushes in, twists, mirrors and whites out.
                # Every amount is a function of the frame (peak in the middle), the same numbers the page's preview uses.
                o = t.get("opt") or parse_topt(None)
                Q = f"pow(1-abs((n+0.5)/{T}*2-1),2)"
                chains.append(f"{A}trim=end_frame={N},settb=1/{FPS},setpts=N[da{i}]")
                chains.append(f"{B}trim=start_frame={N},setpts=PTS-STARTPTS,settb=1/{FPS},setpts=N[db{i}]")
                ch = f"[da{i}][db{i}]concat=n=2:v=1:a=0,settb=1/{FPS},setpts=N,format=yuv420p"
                peak = [k_ for k_ in range(T) if (1 - abs((k_ + 0.5) / T * 2 - 1)) ** 2 >= 0.3]
                if o["mirror"] and peak:
                    chains.append(ch + f",split[bm{i}][bn{i}]")
                    if o["mirror"] == "v":
                        chains.append(f"[bn{i}]crop=iw:ih/2:0:0,split[bt{i}][bu{i}];[bu{i}]vflip[bv{i}];[bt{i}][bv{i}]vstack[bw{i}]")
                    else:
                        chains.append(f"[bn{i}]crop=iw/2:ih:0:0,split[bt{i}][bu{i}];[bu{i}]hflip[bv{i}];[bt{i}][bv{i}]hstack[bw{i}]")
                    ch = f"[bm{i}][bw{i}]overlay=0:0:enable='{frame_ranges(peak)}'"
                sgn = f"if(lt(n,{N}),1,-1)"
                ANG = f"({o['spin'] * _math.pi / 180:.5f}*{Q}*{sgn})"
                cover = max(config.OUTPUT_W / config.OUTPUT_H, config.OUTPUT_H / config.OUTPUT_W)
                Z = f"((1+{o['zoom']:.4f}*{Q})*(abs(cos({ANG}))+abs(sin({ANG}))*{cover:.4f}))" if o["spin"] else f"(1+{o['zoom']:.4f}*{Q})"
                if o["spin"]:
                    ch += f",rotate=a='{ANG}':ow=iw:oh=ih:fillcolor=white:bilinear=1"
                if o["zoom"] or o["spin"]:
                    ch += f",scale=w='trunc({config.OUTPUT_W}*{Z}/2)*2':h='trunc({config.OUTPUT_H}*{Z}/2)*2':eval=frame:flags=bilinear,crop={config.OUTPUT_W}:{config.OUTPUT_H},setsar=1"
                lv, wh = {}, {}
                for k_ in range(T):
                    sg = round(bflash_sigma(k_, T) * o["blur"] * config.OUTPUT_W / 1920, 1)
                    if sg >= 0.6:
                        lv.setdefault(sg, []).append(k_)
                    al = round(o["white"] * bflash_white(k_, T), 2)
                    if al > 0.005:
                        wh.setdefault(al, []).append(k_)
                for sg, fr in sorted(lv.items()):
                    # Mirror smear: the blur runs sideways only, so the picture streaks across instead of going soft all round
                    ch += (f",gblur=sigma={sg * 2.4:.1f}:sigmaV=0.4:steps=2:enable='{frame_ranges(fr)}'" if o.get("smear")
                           else f",gblur=sigma={sg}:steps=2:enable='{frame_ranges(fr)}'")
                for al, fr in sorted(wh.items()):
                    ch += f",drawbox=x=0:y=0:w=iw:h=ih:color=white@{al:.2f}:t=fill:enable='{frame_ranges(fr)}'"
                chains.append(ch + f",format=yuv420p,tpad=stop_mode=clone:stop=2,trim=end_frame={T},settb=1/{FPS},setpts=N,fps={FPS}[x{i}]")
                continue_bflash = True
            else:
                continue_bflash = False
            if not continue_bflash:
                chains.append(f"{A}fade=type=out:start_frame=0:nb_frames={N}:color={col},trim=end_frame={N},settb=1/{FPS},setpts=N[da{i}]")
                chains.append(f"{B}fade=type=in:start_frame={N}:nb_frames={N}:color={col},trim=start_frame={N},setpts=PTS-STARTPTS,settb=1/{FPS},setpts=N[db{i}]")
                chains.append(f"[da{i}][db{i}]concat=n=2:v=1:a=0,format=yuv420p,tpad=stop_mode=clone:stop=2,trim=end_frame={T},"
                              f"settb=1/{FPS},setpts=N,fps={FPS}[x{i}]")
        elif base_ in TR3:
            chains.append(f"{A}format=rgba,settb=1/{FPS},setpts=N[q{i}a]")
            chains.append(f"{B}format=rgba,settb=1/{FPS},setpts=N[q{i}b]")
            out3 = tr3_graph(base_, f"[q{i}a]", f"[q{i}b]", T, config.OUTPUT_W, config.OUTPUT_H, chains, f"q{i}", True, t.get("ez") or 0, pe=pun_, col=t.get("col"))
            chains.append(f"{out3}format=yuv420p,tpad=stop_mode=clone:stop=2,trim=end_frame={T},settb=1/{FPS},setpts=N,fps={FPS}[x{i}]")
        elif base_ == "circle":
            # Circle Open: a crisp, eased, anti-aliased circle grows from the centre and reveals B.
            # The mask is drawn small (cheap) and scaled up, which also softens its edge by a few px.
            mw, mh = config.OUTPUT_W // 4, config.OUTPUT_H // 4
            r = f"(({punch_ease_expr(f'((N+0.5)/{T})') if pun_ else ease_expr(f'((N+0.5)/{T})')})*hypot(W/2,H/2)*1.03)"
            m = f"255*lte(hypot(X-W/2,Y-H/2),{r})"
            chains.append(f"color=c=black:s={mw}x{mh}:r={FPS}:d={T / FPS + 0.5:.4f},trim=end_frame={T},format=yuv420p,"
                          f"geq=lum='{m}':cb='{m}':cr='{m}',scale={config.OUTPUT_W}:{config.OUTPUT_H}:flags=bilinear,setsar=1,"
                          f"settb=1/{FPS},setpts=N[cm{i}]")
            chains.append(f"{A}settb=1/{FPS},setpts=N[ca{i}]")
            chains.append(f"{B}settb=1/{FPS},setpts=N[cb{i}]")
            chains.append(f"[ca{i}][cb{i}][cm{i}]maskedmerge,format=yuv420p,tpad=stop_mode=clone:stop=2,trim=end_frame={T},"
                          f"settb=1/{FPS},setpts=N,fps={FPS}[x{i}]")
        else:
            # Slow-mo / Spin / Zoom: the (already transformed) windows are blended
            fx = []
            if blur_on and typ in MOTION:
                for lvl, frames in sorted(blur_levels(motion_blur(T), MOTION_LEVELS).items()):
                    fx.append(f"gblur=sigma={lvl}:enable='{frame_ranges(frames)}'")
            chains.append(",".join([f"{A}{B}xfade=transition={XFADE[typ]}:duration={T / FPS:.6f}:offset=0"] + fx
                                   + ["format=yuv420p", "tpad=stop_mode=clone:stop=2", f"trim=end_frame={T}",
                                      f"settb=1/{FPS}", "setpts=N", f"fps={FPS}"]) + f"[x{i}]")

    order = []
    for i in range(n):
        tin, tout, _, _ = section_windows(secs, trans, i)
        L = (secs[i]["f1"] - secs[i]["f0"]) + tin // 2 + tout // 2
        if L - tout > tin:
            order.append(f"[b{i}]")
        if i < n - 1 and trans[i]["tf"]:
            order.append(f"[x{i}]")
    chains.append("".join(order) + f"concat=n={len(order)}:v=1:a=0,settb=1/{FPS},setpts=N,fps={FPS}[joined]")
    cur = "[joined]"

    # effects on the finished timeline (frame numbers = this graph's output frames)
    total = secs[-1]["f1"]
    T = pulse.get("tlen", TLEN_DEFAULT)
    # song-wide Overlays: on top of the cuts + transitions...
    govs_ = [o_ for o_ in (pulse.get("govs") or []) if not o_.get("behind")]      # (layers behind the subject are laid inside their cuts)
    if pulse.get("vis"):                                # the Audio Visualizer: a video of its own (drawn from the song), laid on like any video layer
        try:
            vg = vis_gov(pulse["vis"])
            if vg:
                govs_.append(vg)
        except Exception as e:
            log.info(f"[visualizer] left out of this render: {e}")
    if govs_:
        cur = gov_layers(cur, chains, inputs, n_in, govs_, frame0, total, pulse.get("tag") or os.path.join(WORK_DIR, "x"))
    # ...then the thumps act on everything, overlays included (zoom, Flicker / Fade Out, heavy flash)
    zt, shade, flashes = beat_thumps(secs, trans, pulse, total, frame0)
    cflash = {}
    if pulse.get("cutflash"):                           # Camera velocity: a flash on every cut (= the page's VCAM_FLASH)
        for s in secs:
            if frame0 + s["f0"] <= 0:
                continue
            for d, a in ((0, 0.9), (1, 0.55), (2, 0.25)):
                if 0 <= s["f0"] + d < total:
                    cflash.setdefault(a, []).append(s["f0"] + d)
    if pulse.get("_spark"):
        cur = spark_layers(cur, chains, inputs, n_in, pulse["_spark"], total)
    th = []
    if zt:
        if pulse.get("_rot"):                   # (turned first; the zoom of the same hit keeps the corners out of sight)
            th.append(f"format=gbrp,rotate=a='({'+'.join(pulse['_rot'])})*PI/180':ow=iw:oh=ih:c=black:bilinear=1")
        shx = "+(" + "+".join(pulse["_shx"]) + ")" if pulse.get("_shx") else ""
        shy = "+(" + "+".join(pulse["_shy"]) + ")" if pulse.get("_shy") else ""
        th += [f"zoompan=z='1+{'+'.join(zt)}':x='iw/2-(iw/zoom/2){shx}':y='ih/2-(ih/zoom/2){shy}':d=1:s={config.OUTPUT_W}x{config.OUTPUT_H}:fps={FPS}",
               "setpts=PTS-STARTPTS"]
    if pulse.get("_rgb"):
        th.append("format=gbrp," + ",".join(f"rgbashift=rh={-px}:bh={px}:enable='{frame_ranges(sorted(set(fr)))}'" for px, fr in sorted(pulse["_rgb"].items())))
    if shade:                                   # (drawbox blends colour correctly only in 4:4:4)
        th.append("format=yuv444p," + ",".join(
            f"drawbox=x=0:y=0:w=iw:h=ih:color={col}@{a:.2f}:t=fill:enable='{frame_ranges(fr)}'"
            for (col, a), fr in sorted(shade.items()) if a > 0))
    if cflash:                                  # (in RGB, so the white is full white like the preview's)
        cc = "0xFFFFFF" if pulse["cutflash"] == "white" else "0x000000"
        th.append("format=gbrp," + ",".join(f"drawbox=x=0:y=0:w=iw:h=ih:color={cc}@{a:.2f}:t=fill:enable='{frame_ranges(fr)}'" for a, fr in sorted(cflash.items())))
    if flashes:
        th.append(f"format=yuv444p,drawbox=x=0:y=0:w=iw:h=ih:color=white@{min(1.0, 0.85 * pulse['intensity']):.2f}:t=fill"
                  f":enable='{frame_ranges(sorted(set(flashes)))}'")
    if th:
        chains.append(cur + ",".join(th + ["format=yuv420p", f"settb=1/{FPS}", "setpts=N", f"fps={FPS}"]) + "[thz]")
        cur = "[thz]"

    # motion blur on the thumps: a zoom (radial) blur on the beat frame and the 2 after it
    lv = {}
    if blur_on:                                          # ...and on the last frames of a Zoom Punch
        for i in range(n - 1):
            if trans[i]["type"] != "zsync":                 # (Zoom Punch is one clean motion: no blur)
                continue
            for f, a in punch_blur(secs, trans, i, T).items():
                if 0 <= f < total:
                    lv[f] = max(lv.get(f, 0), a)
    for f, a in pulse.get("_slam") or []:                 # ...and on a Slam
        if a >= THUMP_LEVELS[0] * 0.75:
            lv[f] = max(lv.get(f, 0), min(a, THUMP_LEVELS[-1]))
    if (pulse["on"] and pulse["intensity"] > 0 and pulse.get("mblur")) or lv:
        for i, s in enumerate(secs):
            tin, tout, _, _ = section_windows(secs, trans, i)
            L = (s["f1"] - s["f0"]) + tin // 2 + tout // 2
            cf0 = s["f0"] - tin // 2
            for k, heavy, kind, st in (s["beats"] if pulse["on"] and pulse.get("mblur") else []):
                if kind != "zoom" or st <= 0:
                    continue
                amp = (HEAVY_ZOOM if (heavy and pulse["heavy"]) else PULSE_ZOOM) * st
                for d, w in enumerate(THUMP_BLUR_W):
                    kk = k + d
                    if not (0 <= kk < L) or not (0 <= cf0 + kk < total):
                        continue
                    a = thump_blur_amount(amp, pulse["intensity"], pulse["mblurAmt"], w)
                    if a >= THUMP_LEVELS[0] * 0.75:
                        f = cf0 + kk
                        lv[f] = max(lv.get(f, 0), a)
        if lv:
            groups = {}
            for f, a in lv.items():
                groups.setdefault(min(THUMP_LEVELS, key=lambda v: abs(v - a)), []).append(f)
            hw, hh = config.OUTPUT_W // 2, config.OUTPUT_H // 2
            fx = [f"geq={radial_expr(a)}:enable='{frame_ranges(fr)}'" for a, fr in sorted(groups.items())]
            chains.append(f"{cur}split[tbm][tbb]")
            chains.append(f"[tbb]scale={hw}:{hh}," + ",".join(fx) + f",scale={config.OUTPUT_W}:{config.OUTPUT_H}[tbz]")
            chains.append(f"[tbm][tbz]overlay=enable='{frame_ranges(list(lv))}',format=yuv420p,settb=1/{FPS},setpts=N[thumped]")
            cur = "[thumped]"

    post = []
    # Glitch: colour split + horizontal band jitter on the frames around a hard cut
    gl_even, gl_odd = [], []
    for i in range(n - 1):
        if trans[i]["type"] == "glitch":
            gh, f1 = glitch_half(T), secs[i]["f1"]
            for f in range(f1 - gh, f1 + gh):
                if 0 <= f < total:
                    (gl_even if (f + frame0) % 2 == 0 else gl_odd).append(f)
    if gl_even or gl_odd:
        allg = frame_ranges(gl_even + gl_odd)
        G = f"(N+{frame0})"
        post.append(f"geq=lum='p(X+(mod(floor(Y/37)+{G},3)-1)*28*gt(mod(floor(Y/37)*7+{G}*3,5),2),Y)'"
                    f":cb='p(X+(mod(floor(Y/18)+{G},3)-1)*14,Y)':cr='p(X-(mod(floor(Y/18)+{G},3)-1)*14,Y)'"
                    f":enable='{allg}'")
        if gl_even:
            post.append(f"chromashift=cbh=24:crh=-24:enable='{frame_ranges(gl_even)}'")
        if gl_odd:
            post.append(f"chromashift=cbh=-16:crh=16:cbv=6:enable='{frame_ranges(gl_odd)}'")
    # Flash modifier: stacks on any transition, centred on the cut
    flash = {}
    for i in range(n - 1):
        if trans[i].get("flash"):
            for d, a in flash_frames(T):
                f = secs[i]["f1"] + d
                if 0 <= f < total:
                    flash.setdefault(a, []).append(f)
    if flash:
        post.append("format=yuv444p")          # drawbox blends colour correctly only in 4:4:4
    for a, frames in sorted(flash.items()):
        post.append(f"drawbox=x=0:y=0:w=iw:h=ih:color=white@{a:.2f}:t=fill:enable='{frame_ranges(frames)}'")
    # Polish: blurred intro that clears as the song comes in (global frame numbers)
    intro = polish.get("intro") or {}
    seq = polish.get("seq") or {}
    if intro.get("on") or seq.get("on"):
        lv = {}
        prof = (seq_blur(seq["frames"], seq["blur"], seq["ustart"], seq["udur"], polish.get("total"))
                if seq.get("on") else intro_blur(intro["dur"], intro["amt"]))
        for f, sig in prof.items():
            if 0 <= f - frame0 < total:
                lv.setdefault(sig, []).append(f - frame0)
        for sig, frames in sorted(lv.items()):
            post.append(f"gblur=sigma={sig}:steps=2:enable='{frame_ranges(frames)}'")
    chains.append(cur + ",".join(post + ["format=yuv420p"]) + "[pol]")
    cur = "[pol]"

    # Polish: glowing 3D title + living watermark
    tt = polish.get("title") or {}
    if tt.get("on") and tt.get("file"):
        cur = title_graph(chains, cur, tt, frame0, total)
    wm = polish.get("wm") or {}
    last = []
    if wm.get("on") and wm.get("png"):
        # styled watermark image, looped; its opacity breathes on the whole video's clock (geq on the small image only)
        idx = n_in[0]
        n_in[0] += 1
        inputs.extend(["-loop", "1", "-framerate", str(FPS), "-t", f"{total / FPS + 1:.4f}", "-i", wm["png"]])
        G = f"(T+{frame0 / FPS:.4f})"
        al = watermark_alpha(wm, G, polish.get("total", total) / FPS)
        chains.append(f"[{idx}:v]format=rgba,geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='alpha(X,Y)*{al}',"
                      f"settb=1/{FPS},setpts=N[wmi]")
        chains.append(f"{cur}settb=1/{FPS},setpts=N[wmb]")
        chains.append(f"[wmb][wmi]overlay=x={wm['px']}:y={wm['py']}:eof_action=repeat:shortest=0,format=yuv420p[wmo]")
        cur = "[wmo]"
    elif wm.get("on") and wm.get("file"):
        last.append(watermark_filter(wm, frame0, polish.get("total", total)))
    ov = polish.get("ov") or {}
    if ov.get("on") and ov.get("ow"):
        # Image layer (logo / sticker / Image Editor picture), with its transparency, on top of everything
        TOT = polish.get("total", total) / FPS
        a = ov["start"]
        b = TOT if ov["dur"] <= 0 else min(TOT, a + ov["dur"])
        if b > frame0 / FPS and a < (frame0 + total) / FPS:
            idx = n_in[0]
            n_in[0] += 1
            inputs.extend(["-loop", "1", "-framerate", str(FPS), "-t", f"{total / FPS + 1:.4f}", "-i", os.path.basename(ov["image"])])
            chains.append(f"[{idx}:v]format=rgba,scale={ov['ow']}:{ov['oh']}:flags=lanczos,"
                          f"colorchannelmixer=aa={ov['opacity']:.3f},settb=1/{FPS},setpts=N[ovi]")
            if last:
                chains.append(cur + ",".join(last) + "[ovpre]")
                cur, last = "[ovpre]", []
            chains.append(f"{cur}settb=1/{FPS},setpts=N[ovb]")
            en = f"enable='between(t+{frame0 / FPS:.4f},{a:.4f},{b - 0.5 / FPS:.4f})'"
            chains.append(f"[ovb][ovi]overlay=x={ov['px']}:y={ov['py']}:eof_action=repeat:{en},format=yuv420p[ovo]")
            cur = "[ovo]"
    if pulse.get("look") or pulse.get("look_segs"):
        if last:                                       # (the look counts frames: start it on a clean, frame-numbered stream)
            chains.append(cur + ",".join(last + [f"settb=1/{FPS}", "setpts=N"]) + "[lkin]")
            cur, last = "[lkin]", []
        cur, last = look_graph(cur, last, chains, pulse.get("look"), pulse.get("look_segs"), frame0, total)
    chains.append(cur + ",".join(last + [f"scale={config.OUTPUT_W}:{config.OUTPUT_H}", "setsar=1", f"settb=1/{FPS}", "setpts=N",
                                         f"fps={FPS}", "format=yuv420p"]) + "[vout]")
    return inputs, chains


# ----- easing + blur profiles (the browser preview uses the same numbers) ----------
EASE_POW = 3                                  # transition feel: 3 = smooth (cubic), 5 = snappy, 7 = punchy (set per render)
EASE_FEEL = {"smooth": 3, "snappy": 5, "punchy": 7}


def ease(q):
    """ease-in-out of power EASE_POW: slow start, fast middle, slow landing (higher power = snappier)."""
    q = min(1.0, max(0.0, q))
    k = 2 ** (EASE_POW - 1)
    return k * q ** EASE_POW if q < 0.5 else 1 - k * (1 - q) ** EASE_POW


def ease_expr(q):
    k = 2 ** (EASE_POW - 1)
    return f"if(lt({q},0.5),{k}*pow({q},{EASE_POW}),1-{k}*pow(1-{q},{EASE_POW}))"
