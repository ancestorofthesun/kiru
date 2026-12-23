"""The look of the whole edit: grade, title, watermark, export settings, the render job."""

import os
import re
import subprocess
import time

from . import config, visualizer
from .config import _env_num, CLIPS, EXPORT_DIR, FPS, JOBS, log, PULSE_ZOOM, UPLOAD_DIR, WORK_DIR
from .files import job_release
from .helpers import _fnum, _rm, filter_script_args, NO_WINDOW, run
from .clips import AUDIOS
from .render import cam_chunk, DECODER_THREADS, JOIN_AT, MULTI, NVENC_ARGS, nvenc_available, X264_ARGS
from .transitions import (
    Cancelled, find_font, has_filter, INTRO_LEVELS, INTRO_SIG, MOTION_SIG_K, MOTION_SIG_MAX, offset_fn, ORIENTS,
    pane_timing, pick_cuts, prep_pane_timing, RENDER_LOCK, RenderError, section_windows, slice_plan,
    SLIDE_SIG_K, SLIDE_SIG_MAX, split_window, THUMP_BLUR_K, THUMP_LEVELS, time_map, TITLE_FONTS, TITLE_IN,
    TITLE_OUT, WM_FONT, ZSYNC_ZOOM)
from .visualizer import build_video_graph, ease, ease_expr, EASE_FEEL

# ---------------------------------------------------------------------------
# Look: one colour grade over the whole edit (under the title / watermark). The page previews it with an SVG
# filter that is the same maths: contrast + brightness per channel, then one saturation x white-balance matrix.
# ---------------------------------------------------------------------------
def parse_look(g):
    if not isinstance(g, dict) or not g.get("on"):
        return None
    lk = {"contrast": _fnum(g.get("contrast"), 100, 40, 200) / 100, "bright": _fnum(g.get("bright"), 0, -40, 40) / 100,
          "sat": _fnum(g.get("sat"), 100, 0, 250) / 100, "temp": _fnum(g.get("temp"), 0, -100, 100) / 100,
          "tint": _fnum(g.get("tint"), 0, -100, 100) / 100, "vig": _fnum(g.get("vig"), 0, 0, 100) / 100,
          "sharp": round(_fnum(g.get("sharp"), 0, 0, 100) / 100 * 20), "glow": round(_fnum(g.get("glow"), 0, 0, 100) / 100, 3)}
    if lk == {"contrast": 1, "bright": 0, "sat": 1, "temp": 0, "tint": 0, "vig": 0, "sharp": 0, "glow": 0}:
        return None
    return lk


def look_matrix(lk):
    """Rows of the 3x3 matrix: saturation (Rec.709 weights, like CSS saturate) then per-channel white-balance gains."""
    s, t, n = lk["sat"], lk["temp"], lk["tint"]
    m = [[.213 + .787 * s, .715 - .715 * s, .072 - .072 * s],
         [.213 - .213 * s, .715 + .285 * s, .072 - .072 * s],
         [.213 - .213 * s, .715 - .715 * s, .072 + .928 * s]]
    gain = [1 + .12 * t + .05 * n, 1 - .10 * n, 1 - .12 * t + .05 * n]
    return [[m[r][c] * gain[r] for c in range(3)] for r in range(3)]


def parse_look_segs(g, total):
    """Looks for parts of the edit (a template's dark half and bright half): [(first frame, end frame, look)]."""
    out = []
    for sg in ((g or {}).get("segs") or [])[:12] if isinstance(g, dict) else []:
        if not isinstance(sg, dict):
            continue
        a = int(round(_fnum(sg.get("a"), 0, 0, 1e6) * FPS))
        b = int(round(_fnum(sg.get("b"), 0, 0, 1e6) * FPS))
        lk = parse_look(dict(sg.get("look") or {}, on=True))
        if b - a >= 2 and lk:
            out.append((a, min(b, total), lk))
    return out


def look_graph(cur, last, chains, look, segs, frame0, total, tag="lk"):
    """Add the Look to the end of the picture chain: the whole-edit look, or one look per part of the edit (each switched on
    only for its frames), each with its optional glow. Returns (cur, last)."""
    jobs = [(a, b, lk) for a, b, lk in segs if b > frame0 and a < frame0 + total] if segs else ([(None, None, look)] if look else [])
    for j, (a, b, lk) in enumerate(jobs):
        en = "" if a is None else f":enable='between(n,{a - frame0},{b - frame0 - 1})'"
        fl = look_filters(lk)
        last = last + [fl[0]] + [f + en for f in fl[1:]]
        if lk.get("glow"):                              # glow: the bright parts, blurred, screened back over the picture
            chains.append(cur + ",".join(last + ["format=gbrp"]) + f",split[{tag}a{j}][{tag}b{j}]")
            chains.append(f"[{tag}b{j}]lutrgb=r='val*val/255':g='val*val/255':b='val*val/255',gblur=sigma={GLOW_SIGMA * config.OUTPUT_W / 1920:.2f}:steps=2[{tag}c{j}]")
            chains.append(f"[{tag}a{j}][{tag}c{j}]blend=all_mode=screen:all_opacity={GLOW_GAIN * lk['glow']:.4f}{en}[{tag}d{j}]")
            cur, last = f"[{tag}d{j}]", []
    return cur, last


GLOW_SIGMA, GLOW_GAIN = 26.0, 0.85          # Look glow: blur (px at 1920 wide) and strength at 100 % (the page uses the same numbers)


def look_filters(lk):
    c, b = lk["contrast"], lk["bright"]
    out = ["format=gbrp"]
    if lk.get("sharp"):                                 # the "4K / HD" sharpen: the same 3x3 kernel the page's preview uses
        k = int(lk["sharp"])
        m = f"0 -{k} 0 -{k} {20 + 4 * k} -{k} 0 -{k} 0"
        out.append(f"convolution=0m='{m}':1m='{m}':2m='{m}':0rdiv=0.05:1rdiv=0.05:2rdiv=0.05")
    if c != 1 or b != 0:
        e = f"clip((val/255-0.5)*{c:.4f}+{0.5 + b:.4f},0,1)*255"
        out.append(f"lutrgb=r='{e}':g='{e}':b='{e}'")
    if lk["sat"] != 1 or lk["temp"] or lk["tint"]:
        m = look_matrix(lk)
        out.append("colorchannelmixer=" + ":".join(f"{a}{b_}={m[i][j]:.5f}" for i, a in enumerate("rgb") for j, b_ in enumerate("rgb")))
    if lk["vig"] > 0:
        out.append(f"vignette=angle={lk['vig'] * 0.95:.4f}")
    return out


def slide_blur(T, span):
    """Per-frame whip blur (sigma, px) = how far the picture moves during that frame."""
    return [min(SLIDE_SIG_MAX, SLIDE_SIG_K * span * (ease((j + 1) / T) - ease(j / T)) * 1920 / config.OUTPUT_W)
            for j in range(T)]


def motion_blur(T):
    return [min(MOTION_SIG_MAX, MOTION_SIG_K * (ease((j + 1) / T) - ease(j / T))) for j in range(T)]


def blur_levels(sigmas, levels):
    out = {}
    for j, sig in enumerate(sigmas):
        if sig < levels[0] * 0.6:
            continue
        out.setdefault(min(levels, key=lambda v: abs(v - sig)), []).append(j)
    return out


def punch_blur(secs, trans, i, T):
    """global frame -> zoom-blur amount on a Zoom Punch (end of cut i) / Zoom Punch Sync (both sides)."""
    s = secs[i]
    kind = trans[i]["type"]
    amp = ZSYNC_ZOOM
    tin = trans[i - 1]["tf"] if i > 0 else 0
    L = (s["f1"] - s["f0"]) + tin // 2
    tp = max(2, min(T, L - 1))
    cf0 = s["f0"] - tin // 2
    out, prev = {}, 0.0
    for j in range(tp):
        z = amp * ((j + 1) / tp) ** 3
        a = min(0.18, 0.35 * (z - prev))
        prev = z
        if a >= THUMP_LEVELS[0] * 0.75:
            out[cf0 + L - tp + j] = a
    if kind == "zsync" and i + 1 < len(secs):               # the incoming clip zooming back out
        b = secs[i + 1]
        tout_b = trans[i + 1]["tf"] if i + 1 < len(trans) else 0
        Lb = (b["f1"] - b["f0"]) + tout_b // 2
        hh = max(2, min(T, Lb - 1))
        for j in range(hh):
            z0, z1 = amp * (1 - j / hh) ** 3, amp * (1 - (j + 1) / hh) ** 3
            a = min(0.18, 0.35 * (z0 - z1))
            if a >= THUMP_LEVELS[0] * 0.75:
                out[b["f0"] + j] = a
    return out


def transform_fx(tf, L, w=None, h=None):
    """Transform (zoom 100-300% + pan) and Ken Burns (slow zoom in/out across the cut) as one zoompan.
    Ken Burns runs on a 2x upscale so the slow move stays smooth (zoompan positions are whole pixels).
    w x h = the box it works in (the whole frame, or one Triptych / Duo pane)."""
    if not tf:
        return None
    OW_, OH_ = (w or config.OUTPUT_W), (h or config.OUTPUT_H)
    lock = tf.get("lock", True)
    zx, zy = (tf["zoom"], tf["zoom"]) if lock else (tf.get("zx", 1.0), tf.get("zy", 1.0))
    if abs(zx - 1) <= 0.001 and abs(zy - 1) <= 0.001 and not tf["kb"]:
        return None
    if min(zx, zy) < 0.999:               # smaller than its frame: shrunk onto black (at the pan point), then whatever zoom is left on top of that
        amt = 1 + tf["amt"] if tf["kb"] else 1.0
        sx, sy = min(1.0, zx), min(1.0, zy)
        S2 = 2 if tf["kb"] else 1
        cw, ch = OW_ * S2, OH_ * S2
        w1, h1 = max(2, round(cw * sx / 2) * 2), max(2, round(ch * sy / 2) * 2)
        fx, fy = 0.5 + tf["x"] / 2, 0.5 + tf["y"] / 2
        out = f"scale={w1}:{h1}:flags=bicubic,pad={cw}:{ch}:{round((cw - w1) * fx)}:{round((ch - h1) * fy)}:color=black"
        if tf["kb"]:
            a, b = (1.0, amt) if tf["dir"] == "in" else (amt, 1.0)
            out += (f",zoompan=z='({a:.5f}+({b - a:.5f})*(in/{max(1, L - 1)}))':x='(iw-iw/zoom)*{fx:.5f}':y='(ih-ih/zoom)*{fy:.5f}':d=1:s={OW_}x{OH_}:fps={FPS}")
        rx, ry = zx / sx, zy / sy          # (one side bigger than the frame while the other is smaller)
        if rx > 1.001 or ry > 1.001:
            w2, h2 = round(OW_ * rx / 2) * 2, round(OH_ * ry / 2) * 2
            out += f",scale={w2}:{h2}:flags=bicubic,crop={OW_}:{OH_}:(iw-{OW_})*{fx:.5f}:(ih-{OH_})*{fy:.5f}"
        return out + ",setsar=1,setpts=PTS-STARTPTS"
    zm = min(zx, zy)                      # uniform part (zoompan never distorts) ...
    z0 = z1 = zm
    if tf["kb"]:
        if tf["dir"] == "in":
            z1 = z0 * (1 + tf["amt"])
        else:
            z0 = z0 * (1 + tf["amt"])
    q = f"(in/{max(1, L - 1)})"
    Z = f"({z0:.5f}+({z1 - z0:.5f})*{q})"
    X = f"(iw-iw/zoom)*{0.5 + tf['x'] / 2:.5f}"
    Y = f"(ih-ih/zoom)*{0.5 + tf['y'] / 2:.5f}"
    pre = f"scale={2 * OW_}:{2 * OH_}:flags=bicubic," if tf["kb"] else ""
    out = (pre + f"zoompan=z='{Z}':x='{X}':y='{Y}':d=1:s={OW_}x{OH_}:fps={FPS},"
           "setsar=1,setpts=PTS-STARTPTS")
    # ... and with the aspect lock off, the extra zoom on one axis is a stretch + crop of that axis only
    if zx > zm + 1e-3:
        out += (f",scale={round(OW_ * zx / zm / 2) * 2}:{OH_}:flags=bicubic,"
                f"crop={OW_}:{OH_}:(iw-{OW_})*{0.5 + tf['x'] / 2:.5f}:0,setsar=1")
    elif zy > zm + 1e-3:
        out += (f",scale={OW_}:{round(OH_ * zy / zm / 2) * 2}:flags=bicubic,"
                f"crop={OW_}:{OH_}:0:(ih-{OH_})*{0.5 + tf['y'] / 2:.5f},setsar=1")
    return out


def thump_blur_amount(amp, intensity, amt, w):
    """Fraction of the radius a thump streaks inward (0.07 = 7%)."""
    return THUMP_BLUR_K * (amp / PULSE_ZOOM) * intensity * amt * w


def radial_expr(a):
    """geq zoom blur: average of 8 samples along the line to the centre."""
    K = 7
    parts = "+".join(f"p(W/2+(X-W/2)*{1 - a * j / K:.5f},H/2+(Y-H/2)*{1 - a * j / K:.5f})" for j in range(1, K + 1))
    e = f"(p(X,Y)+{parts})/{K + 1}"
    return f"lum='{e}':cb='{e}':cr='{e}'"


def intro_blur(dur, amt):
    """global frame -> quantised blur sigma, heavy at frame 0, clear after `dur` seconds."""
    N = max(1, round(dur * FPS))
    out = {}
    for g in range(N):
        q = (g + 0.5) / N
        sig = INTRO_SIG * amt * (1 - q * q * (3 - 2 * q))
        if sig >= INTRO_LEVELS[0] * 0.75:
            out[g] = min(INTRO_LEVELS, key=lambda v: abs(v - sig))
    return out


def seq_blur(N, amt, ustart, udur, total=None):
    """Intro Sequence: heavy blur held until `ustart` s, then clearing over `udur` s
    (it may carry on a little into the main edit)."""
    g0 = max(0, min(N, round(ustart * FPS)))
    F = max(1, round(udur * FPS))
    end = min(g0 + F, total if total else g0 + F)
    out = {}
    for g in range(end):
        q = 0.0 if g < g0 else (g - g0 + 0.5) / F
        sig = INTRO_SIG * amt * (1 - q * q * (3 - 2 * q))
        if sig >= INTRO_LEVELS[0] * 0.75:
            out[g] = min(INTRO_LEVELS, key=lambda v: abs(v - sig))
    return out


def _hex(c):
    c = c.lstrip("#")
    return int(c[0:2], 16), int(c[2:4], 16), int(c[4:6], 16)


def _mix(c, d, k):
    a, b = _hex(c), _hex(d)
    return "0x" + "".join(f"{round(x + (y - x) * k):02x}" for x, y in zip(a, b))


def title_layout(tt):
    """x / y expressions and the 3D extrusion offsets for drawtext."""
    size = tt["size"]
    y0 = {"center": "(h-text_h)/2", "top": f"{round(config.OUTPUT_H * 0.12)}", "lower": f"{round(config.OUTPUT_H * 0.66)}"}[tt["pos"]]
    depth = max(3, round(size / 16))
    step = max(1.0, size / 70)
    return "(w-text_w)/2", y0, depth, step


def title_graph(chains, cur, tt, frame0, nloc):
    """Glow layer (blurred copy on a transparent canvas, overlaid twice) + 3D extrusion + face."""
    ts = round(tt["start"] * FPS)
    te = ts + max(2, round(tt["dur"] * FPS))
    a, b = max(ts, frame0), min(te, frame0 + nloc)
    if b <= a:
        return cur
    D = (te - ts) / FPS
    x0, y0, depth, step = title_layout(tt)
    size, col = tt["size"], tt["color"]
    font = f"fontfile='{tt['font_file']}':" if tt.get("font_file") else ""
    base = f"drawtext={font}textfile='{tt['file']}':expansion=none:fontsize={size}"

    def tau(off):          # title-local time for a stream whose t=0 is `off` seconds into the title
        return f"(t+{off:.4f})"

    def alpha(tv):
        return f"clip(min({tv}/{TITLE_IN},({D:.4f}-{tv})/{TITLE_OUT}),0,1)"

    def rise(tv):
        return f"{round(size * 0.22)}*pow(1-clip({tv}/{TITLE_IN},0,1),3)"

    # glow canvas: transparent, as long as this render window, so it lines up frame for frame
    # with the video (its filters only do work while the title is on screen)
    mt = tau((frame0 - ts) / FPS)
    en = f"enable='between(t,{(a - frame0) / FPS:.4f},{(b - frame0) / FPS:.4f})'"
    gk = tt["glow"]
    canvas = (f"color=c=0x{col.lstrip('#')}@0:s={config.OUTPUT_W}x{config.OUTPUT_H}:r={FPS}:d={nloc / FPS + 1:.4f},"
              f"trim=end_frame={nloc},format=rgba")
    glow_txt = (f"{base}:fontcolor=0x{col.lstrip('#')}:borderw={max(2, round(size / 22))}:bordercolor=0x{col.lstrip('#')}"
                f":x={x0}:y='{y0}+{rise(mt)}':alpha='{alpha(mt)}*(0.85+0.15*sin(2*PI*{mt}/1.6))':{en}")
    sh = tt.get("shadow") or {}
    if sh.get("on") and sh.get("op", 0) > 0:          # drop shadow: soft copy behind everything
        sc = sh["color"].lstrip("#")
        canvas_s = (f"color=c=0x{sc}@0:s={config.OUTPUT_W}x{config.OUTPUT_H}:r={FPS}:d={nloc / FPS + 1:.4f},"
                    f"trim=end_frame={nloc},format=rgba")
        stx = (f"{base}:fontcolor=0x{sc}:x={x0}+{sh['x']:.1f}+{depth * step:.1f}:y='{y0}+{rise(mt)}+{sh['y']:.1f}+{depth * step:.1f}'"
               f":alpha='{alpha(mt)}':{en}")
        bl = f",gblur=sigma={sh['blur'] / 2:.1f}:{en}" if sh["blur"] >= 1 else ""
        chains.append(f"{canvas_s},{stx}{bl},colorchannelmixer=aa={sh['op']:.2f}:{en}[tsh]")
        chains.append(f"{cur}[tsh]overlay={en}[tsh2]")
        cur = "[tsh2]"
    gc = (tt.get("glowColor") or col).lstrip("#")
    glow_txt = glow_txt.replace(f"fontcolor=0x{col.lstrip('#')}:borderw={max(2, round(size / 22))}:bordercolor=0x{col.lstrip('#')}",
                                f"fontcolor=0x{gc}:borderw={max(2, round(size / 22))}:bordercolor=0x{gc}")
    chains.append(f"{canvas},{glow_txt},split[tg1][tg2]")
    chains.append(f"[tg1]gblur=sigma={max(2, size * 0.07 * gk):.1f}:{en},colorchannelmixer=aa={min(3, 1.3 * gk + 0.2):.2f}:{en}[tgs]")
    chains.append(f"[tg2]gblur=sigma={max(4, size * 0.22 * gk):.1f}:{en},colorchannelmixer=aa={min(3, 1.6 * gk + 0.2):.2f}:{en}[tgw]")
    if gk > 0:
        chains.append(f"{cur}[tgw]overlay={en}[tov1]")
        chains.append(f"[tov1][tgs]overlay={en}[tov2]")
    else:
        chains.append("[tgw]nullsink")
        chains.append("[tgs]nullsink")
        chains.append(f"{cur}null[tov2]")
    # 3D extrusion + face drawn straight onto the video (t = this window's time)
    layers = []
    for d in range(depth, 0, -1):
        shade = _mix(col, "#000000", 0.78 - 0.33 * (depth - d) / max(1, depth - 1))
        layers.append(f"{base}:fontcolor={shade}:x={x0}+{d * step:.1f}:y='{y0}+{rise(mt)}+{d * step:.1f}'"
                      f":alpha='{alpha(mt)}':{en}")
    ol = tt.get("outline") or {}
    if ol.get("on") and ol.get("w", 0) >= 1:          # your outline replaces the thin highlight edge
        bw, bc = max(1, round(ol["w"])), "0x" + ol["color"].lstrip("#")
    else:
        bw, bc = max(1, round(size / 70)), _mix(col, '#ffffff', 0.65)
    layers.append(f"{base}:fontcolor=0x{col.lstrip('#')}:borderw={bw}:bordercolor={bc}"
                  f":x={x0}:y='{y0}+{rise(mt)}':alpha='{alpha(mt)}':{en}")
    chains.append(f"[tov2]settb=1/{FPS},setpts=N,format=yuv444p," + ",".join(layers) + ",format=yuv420p[titled]")
    return "[titled]"


def text_image(text, font_file, size, color, outline=None, shadow=None, glow=None):
    """Styled text as an RGBA image (Pillow): glow + drop shadow + outline (outside) + face.
    Returns (image, (x, y) of the text box inside the image, (w, h) of the text box)."""
    from PIL import Image, ImageDraw, ImageFont, ImageFilter
    try:
        font = ImageFont.truetype(font_file, size) if font_file else ImageFont.load_default(size)
    except Exception:
        font = ImageFont.load_default(size)
    ow = int(round(outline["w"])) if outline and outline.get("on") else 0
    l, t, r, b = ImageDraw.Draw(Image.new("L", (1, 1))).textbbox((0, 0), text, font=font, stroke_width=ow)
    tw, th = r - l, b - t
    gs = (max(2.0, size * 0.12 * glow["amt"]) if glow and glow.get("amt", 0) > 0 else 0)
    sh = shadow if shadow and shadow.get("on") and shadow.get("op", 0) > 0 else None
    sb = sh["blur"] / 2 if sh else 0
    pad = int(max(ow, 3 * gs, (abs(sh["x"]) + abs(sh["y"]) + 3 * sb) if sh else 0)) + 4
    W_, H_ = tw + 2 * pad, th + 2 * pad
    org = (pad - l, pad - t)

    def mask(dx=0.0, dy=0.0):
        m = Image.new("L", (W_, H_), 0)
        ImageDraw.Draw(m).text((org[0] + dx, org[1] + dy), text, font=font, fill=255, stroke_width=ow, stroke_fill=255)
        return m

    def tinted(alpha, col, k):
        layer = Image.new("RGBA", (W_, H_), _hex(col) + (0,))
        layer.putalpha(alpha.point(lambda v: min(255, int(v * k))))
        return layer

    out = Image.new("RGBA", (W_, H_), (0, 0, 0, 0))
    if gs:
        m = mask()
        for sig, k in ((gs, 1.6 * glow["amt"] + 0.2), (gs * 0.35, 1.3 * glow["amt"] + 0.2)):
            out = Image.alpha_composite(out, tinted(m.filter(ImageFilter.GaussianBlur(sig)), glow["color"], min(3.0, k)))
    if sh:
        m = mask(sh["x"], sh["y"])
        if sb >= 0.5:
            m = m.filter(ImageFilter.GaussianBlur(sb))
        out = Image.alpha_composite(out, tinted(m, sh["color"], sh["op"]))
    face = Image.new("RGBA", (W_, H_), (0, 0, 0, 0))
    ImageDraw.Draw(face).text(org, text, font=font, fill=_hex(color) + (255,), stroke_width=ow,
                              stroke_fill=(_hex(outline["color"]) + (255,)) if ow else None)
    out = Image.alpha_composite(out, face)
    return out, (pad, pad), (tw, th)


WM_MARGIN = 56


def wm_place(wm, tw, th):
    """Top-left of the watermark's text box on the frame (9-grid + your X / Y nudge)."""
    v, hz = wm["pos"][0], wm["pos"][1]
    x = {"l": WM_MARGIN, "c": (config.OUTPUT_W - tw) / 2, "r": config.OUTPUT_W - tw - WM_MARGIN}[hz]
    y = {"t": round(WM_MARGIN * 0.8), "m": (config.OUTPUT_H - th) / 2, "b": config.OUTPUT_H - th - round(WM_MARGIN * 0.8)}[v]
    return round(x + wm.get("dx", 0)), round(y + wm.get("dy", 0))


def watermark_alpha(wm, G, TOT):
    return (f"{wm['opacity']:.3f}*(0.78+0.22*sin(2*PI*{G}/4))*clip({G}/1.5,0,1)"
            f"*clip(({TOT:.4f}-{G})/1.0,0,1)")


def watermark_filter(wm, frame0, total_global):
    G = f"(t+{frame0 / FPS:.4f})"
    TOT = total_global / FPS
    al = (f"{wm['opacity']:.3f}*(0.78+0.22*sin(2*PI*{G}/4))*clip({G}/1.5,0,1)"
          f"*clip(({TOT:.4f}-{G})/1.0,0,1)")
    # (fallback when Pillow is missing: plain drawtext with outline + hard shadow)
    m = WM_MARGIN
    x = {"l": f"{m}", "c": "(w-text_w)/2", "r": f"w-text_w-{m}"}[wm["pos"][1]] + f"+{wm.get('dx', 0):.0f}"
    y = {"t": f"{round(m * 0.8)}", "m": "(h-text_h)/2", "b": f"h-text_h-{round(m * 0.8)}"}[wm["pos"][0]] + f"+{wm.get('dy', 0):.0f}"
    font = f"fontfile='{wm['font_file']}':" if wm.get("font_file") else ""
    ol, sh = wm.get("outline") or {}, wm.get("shadow") or {}
    extra = (f":borderw={max(1, round(ol['w']))}:bordercolor=0x{ol['color'].lstrip('#')}" if ol.get("on") and ol.get("w", 0) >= 1 else "")
    if sh.get("on"):
        extra += f":shadowcolor=0x{sh['color'].lstrip('#')}@{sh['op']:.2f}:shadowx={sh['x']:.0f}:shadowy={sh['y']:.0f}"
    return (f"drawtext={font}textfile='{wm['file']}':expansion=none:fontsize={wm['size']}:fontcolor=0x{wm.get('color', '#ffffff').lstrip('#')}"
            f"{extra}:x={x}:y={y}:alpha='{al}'")


def window_fx(kind, role, T):
    """Spin / Zoom on the frames a clip spends inside its transition window.
    role 'out' = the clip leaving, 'in' = the clip arriving; progress is eased 0 -> 1
    (ease-in-out cubic, sampled at the middle of each frame).
    Zoom < 1 is done by zooming a 2x black-padded frame (zoompan can't go below 1)."""
    e = ease_expr(f"((in+0.5)/{T})")
    sc = {("zoomin", "out"): f"(1+1.5*{e})", ("zoomin", "in"): f"(0.5+0.5*{e})",
          ("zoomout", "out"): f"(1-0.5*{e})", ("zoomout", "in"): f"(2.5-1.5*{e})",
          ("spin", "out"): f"(1-0.5*{e})", ("spin", "in"): f"(0.5+0.5*{e})"}[(kind, role)]
    f = (f"pad={2 * config.OUTPUT_W}:{2 * config.OUTPUT_H}:{config.OUTPUT_W // 2}:{config.OUTPUT_H // 2}:black,"
         f"zoompan=z='2*{sc}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s={config.OUTPUT_W}x{config.OUTPUT_H}:fps={FPS}")
    if kind == "spin":
        en = ease_expr(f"((n+0.5)/{T})")
        ang = f"PI*{en}" if role == "out" else f"PI*({en}-1)"
        f += f",rotate=a='{ang}':fillcolor=black"
    return f


def frame_ranges(frames):
    """[3,4,5,9] -> 'between(n,3,5)+between(n,9,9)' for a filter's enable option."""
    frames = sorted(set(frames))
    out, a = [], None
    for k, f in enumerate(frames):
        if a is None:
            a = f
        if k + 1 == len(frames) or frames[k + 1] != f + 1:
            out.append(f"between(n,{a},{f})")
            a = None
    return "+".join(out) or "0"


# Export formats. The edit is always built as H.264 first (exact frames, fast); any other choice is one more
# FFmpeg pass over that file. key -> (label, extension, mimetype)
EXPORT_FORMATS = {"h264": ("MP4 (H.264)", ".mp4", "video/mp4"), "hevc": ("MP4 (HEVC / H.265)", ".mp4", "video/mp4"),
                  "prores": ("MOV (ProRes 422)", ".mov", "video/quicktime"), "webm": ("WebM (VP9)", ".webm", "video/webm")}
EXPORT_Q = ("high", "balanced", "small")


def parse_export(e):
    e = e if isinstance(e, dict) else {}
    return {"fmt": e.get("fmt") if e.get("fmt") in EXPORT_FORMATS else "h264", "q": e.get("q") if e.get("q") in EXPORT_Q else "high",
            "scale": 1.0 if _fnum(e.get("scale"), 1, 0.25, 1) > 0.99 else _fnum(e.get("scale"), 1, 0.25, 1)}


def export_args(ex):
    """FFmpeg output arguments for the chosen format + quality (None = the H.264 master is the export as it is)."""
    fmt, q, k = ex["fmt"], EXPORT_Q.index(ex["q"]), ex["scale"]
    if fmt == "h264" and q == 0 and k == 1.0:
        return None
    vf = ["-vf", f"scale=trunc(iw*{k:.4f}/2)*2:trunc(ih*{k:.4f}/2)*2:flags=lanczos"] if k < 1 else []
    if fmt == "h264":
        return vf + ["-c:v", "libx264", "-preset", "medium", "-crf", str((17, 21, 26)[q]), "-pix_fmt", "yuv420p",
                     "-c:a", "aac", "-b:a", ("256k", "192k", "128k")[q], "-movflags", "+faststart"]
    if fmt == "hevc":
        return vf + ["-c:v", "libx265", "-preset", "medium", "-crf", str((20, 24, 29)[q]), "-pix_fmt", "yuv420p", "-tag:v", "hvc1",
                     "-x265-params", "log-level=error", "-c:a", "aac", "-b:a", ("256k", "192k", "128k")[q], "-movflags", "+faststart"]
    if fmt == "prores":
        return vf + ["-c:v", "prores_ks", "-profile:v", str((3, 2, 1)[q]), "-pix_fmt", "yuv422p10le", "-vendor", "apl0", "-c:a", "pcm_s16le"]
    return vf + ["-c:v", "libvpx-vp9", "-crf", str((26, 32, 38)[q]), "-b:v", "0", "-row-mt", "1", "-cpu-used", "3", "-pix_fmt", "yuv420p",
                 "-c:a", "libopus", "-b:a", ("192k", "128k", "96k")[q]]


def export_finish(job, master, ex, total_frames):
    """Turn the finished H.264 master into the chosen export format. Returns the path of the file to hand over."""
    args = export_args(ex)
    label, ext, mime = EXPORT_FORMATS[ex["fmt"]]
    job["mime"] = mime
    job["name"] = os.path.splitext(job.get("name") or "kiru.mp4")[0] + ext
    if not args:
        return master
    out = os.path.splitext(master)[0] + "_x" + ext
    job["encoder"] = (job.get("encoder") or "") + f" -> {label}"
    cmd = ["ffmpeg", "-hide_banner", "-y", "-v", "error", "-i", os.path.abspath(master)] + args + ["-progress", "pipe:1", "-nostats", os.path.abspath(out)]
    log_path = os.path.join(WORK_DIR, os.path.basename(master) + "_export.log")
    with open(log_path, "w", encoding="utf-8") as log:
        proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=log, text=True, cwd=UPLOAD_DIR, creationflags=NO_WINDOW)
        job["proc"] = proc
        for line in proc.stdout:
            if job.get("cancel"):
                proc.kill()
                break
            key, _, val = line.strip().partition("=")
            if key in ("out_time_us", "out_time_ms") and val.isdigit():
                job["progress"] = min(0.999, 0.98 + 0.019 * (int(val) / 1e6 * FPS) / max(1, total_frames))
        proc.wait()
    job["proc"] = None
    if job.get("cancel"):
        _rm(out)
        raise Cancelled()
    if proc.returncode != 0 or not os.path.exists(out):
        with open(log_path, encoding="utf-8", errors="replace") as fh:
            msg = fh.read()[-1500:]
        _rm(out)
        _rm(log_path)
        raise RenderError(f"The edit rendered, but converting it to {label} failed (your FFmpeg may not have that encoder).\n" + msg)
    _rm(log_path)
    _rm(master)
    job["path"] = out
    return out


def audio_chain(idx, total_s, fade_in=0.02, fade_out=0.25):
    fade_out = min(fade_out, total_s / 2)
    return (f"[{idx}:a]aresample=48000,aformat=channel_layouts=stereo,"
            f"atrim=end={total_s:.4f},asetpts=PTS-STARTPTS,"
            f"afade=t=in:st=0:d={fade_in:.4f}:curve=qsin,"
            f"afade=t=out:st={total_s - fade_out:.4f}:d={fade_out:.4f}[aout]")


def atempo_chain(r):
    """atempo takes 0.5 .. 100 per stage, so chain stages for anything outside that."""
    parts = []
    while r > 100.0:
        parts.append(100.0)
        r /= 100.0
    while r < 0.5:
        parts.append(0.5)
        r /= 0.5
    parts.append(r)
    return ",".join(f"atempo={x:.6f}" for x in parts)


def clip_audio_graph(secs, trans, aud, total, first_idx):
    """Original sound of the clips, following each cut's speed / Slow-mo exactly.
    Cuts go on two lanes (even / odd), so the overlapping halves of a transition
    crossfade instead of colliding. Returns (inputs, chains, [lane labels])."""
    gv = aud["clips"]
    inputs, chains, lanes = [], [], {0: [], 1: []}
    if gv <= 0:
        return inputs, chains, []
    idx = first_idx
    AF = "aresample=48000,aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo"
    for i, s in enumerate(secs):
        tin, tout, slow_in, slow_out = section_windows(secs, trans, i)
        L = (s["f1"] - s["f0"]) + tin // 2 + tout // 2
        Ls = L / FPS
        srcs = []
        cands = s["panes"] if s.get("layout") in MULTI else [{"clip": s["clip"], "clipStart": s["clipStart"],
                                                              "vol": s.get("vol", 1.0), "mute": s.get("mute")}]
        for pp in cands:
            if pp and pp["clip"].get("audio") and not pp.get("mute") and pp.get("vol", 1.0) > 0:
                srcs.append(pp)
        if not srcs:
            continue
        def timing(ps):
            tm = time_map(ps.get("speed", 1.0), L, tin, tout, slow_in, slow_out)
            t1, t2 = tm[0], tm[1]
            cuts = sorted({0.0, Ls} | {x for x in (t1, t2) if 0 < x < Ls})
            if ps.get("curve"):                                  # speed graph: pieces of 6 frames
                cuts = sorted({min(Ls, k / FPS) for k in range(0, L, 6)} | {Ls})
            return offset_fn(ps, L, tin, tout, slow_in, slow_out), [(a, b) for a, b in zip(cuts, cuts[1:]) if b - a > 1e-6]
        offf, pieces = timing(s)
        offf0, pieces0 = offf, pieces
        outs = []
        for j, pp in enumerate(srcs):
            offf, pieces = timing(pane_timing(s, pp)) if pp.get("own") else (offf0, pieces0)      # a pane with its own speed: its sound follows it
            clip = pp["clip"]
            cs = pp["clipStart"] % clip["duration"] if clip["duration"] > 0.1 else pp["clipStart"]
            need = offf(Ls)
            inputs += ["-ss", f"{cs + clip.get('v0', 0):.6f}", "-stream_loop", "-1", "-t", f"{need + 1.0:.6f}", "-vn",
                       "-i", os.path.basename(clip["path"])]
            k = idx
            idx += 1
            labs = [f"[{k}:a]"]
            if len(pieces) > 1:
                labs = [f"[as{i}_{j}_{m}]" for m in range(len(pieces))]
                chains.append(f"[{k}:a]{AF},asplit={len(pieces)}" + "".join(labs))
            pl = []
            for m, (a, b) in enumerate(pieces):
                ua, ub = offf(a), offf(b)
                rate = (ub - ua) / (b - a)
                pre = AF + "," if len(pieces) == 1 else ""
                chains.append(f"{labs[m]}{pre}atrim=start={ua:.6f}:end={ub:.6f},asetpts=PTS-STARTPTS,{atempo_chain(rate)},"
                              f"apad=whole_dur={b - a:.6f},atrim=end={b - a:.6f},asetpts=PTS-STARTPTS[ap{i}_{j}_{m}]")
                pl.append(f"[ap{i}_{j}_{m}]")
            chains.append("".join(pl) + (f"concat=n={len(pl)}:v=0:a=1," if len(pl) > 1 else "anull,")
                          + f"volume={pp.get('vol', 1.0) * gv:.4f}[av{i}_{j}]")
            outs.append(f"[av{i}_{j}]")
        mix = "".join(outs) + (f"amix=inputs={len(outs)}:normalize=0:duration=longest," if len(outs) > 1 else "anull,")
        xf = max(0.004, min(aud.get("xf", 0.006), Ls / 2.5))    # hard cut: a short fade so two sounds never click together
        fi = tin / FPS if tin else xf             # crossfade over the transition, else the hard-cut fade
        fo = tout / FPS if tout else xf
        chains.append(mix + f"afade=t=in:st=0:d={fi:.4f},afade=t=out:st={max(0.0, Ls - fo):.4f}:d={fo:.4f},"
                      f"apad=whole_dur={Ls:.6f},atrim=end={Ls:.6f},asetpts=PTS-STARTPTS[sa{i}]")
        lanes[i % 2].append((s["f0"] - tin // 2, f"[sa{i}]", L))
    out = []
    for ln, items in lanes.items():
        if not items:
            continue
        seq, cur = [], 0
        for g, (f, lab, L) in enumerate(items):
            if f > cur:
                chains.append(f"anullsrc=r=48000:cl=stereo,atrim=end={(f - cur) / FPS:.6f},{AF}[gap{ln}_{g}]")
                seq.append(f"[gap{ln}_{g}]")
            seq.append(lab)
            cur = f + L
        chains.append("".join(seq) + f"concat=n={len(seq)}:v=0:a=1,apad=whole_dur={total / FPS:.6f},"
                      f"atrim=end={total / FPS:.6f}[lane{ln}]")
        out.append(f"[lane{ln}]")
    return inputs, chains, out


def parse_vo(v, total):
    """Beat Sync voice-overs of the plan: [{audio id, f (frame it starts at), vol 0..2}] -> files that exist."""
    out = []
    for o in (v or [])[:200]:
        try:
            f = int(o.get("f", 0))
            if o.get("clip"):                            # the sound of an overlay layer: n frames of its clip, from ss seconds into it
                c = CLIPS.get(str(o.get("clip")))
                n = int(o.get("n", 0))
                if c and c.get("status") == "ready" and c.get("audio") and os.path.isfile(c["path"]) and 0 <= f < total and n > 1:
                    out.append({"path": c["path"], "f": f, "n": min(n, total - f), "ss": max(0.0, float(o.get("ss", 0))) + float(c.get("v0", 0) or 0),
                                "loop": float(c.get("duration") or 0), "sp": _fnum(o.get("sp"), 1, 0.1, 8), "vol": min(2.0, max(0.0, float(o.get("vol", 100)) / 100.0))})
                continue
            a = AUDIOS.get(str(o.get("audio")))
            if a and os.path.isfile(a["path"]) and 0 <= f < total:
                out.append({"path": a["path"], "f": f, "vol": min(2.0, max(0.0, float(o.get("vol", 100)) / 100.0))})
        except (TypeError, ValueError, AttributeError):
            continue
    return out


def vo_graph(vo, total, first_idx):
    """Voice-overs as extra lanes of the audio mix: each one starts at its frame, at its volume."""
    inputs, chains, out = [], [], []
    for i, o in enumerate(vo or []):
        if o.get("n"):                                   # an overlay layer's sound: looped like its picture, trimmed to the cuts it is on
            d, sp = o["n"] / FPS, o.get("sp", 1)
            tempo = "" if abs(sp - 1) < 1e-4 else atempo_chain(sp) + ","
            ss = o["ss"] % o["loop"] if o.get("loop", 0) > 0.1 else o["ss"]
            inputs += ["-stream_loop", "-1", "-ss", f"{ss:.4f}", "-t", f"{(d + 0.5) * sp:.4f}", "-vn", "-i", o["path"]]
            fd = min(0.03, d / 4)
            chains.append(f"[{first_idx + i}:a]aresample=48000,aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,{tempo}atrim=end={d:.6f},asetpts=PTS-STARTPTS,"
                          f"afade=t=in:st=0:d={fd:.4f},afade=t=out:st={max(0.0, d - fd):.4f}:d={fd:.4f},volume={o['vol']:.4f},"
                          f"adelay={int(round(o['f'] / FPS * 1000))}:all=1,apad=whole_dur={total / FPS:.6f},atrim=end={total / FPS:.6f}[vo{i}]")
            out.append(f"[vo{i}]")
            continue
        inputs += ["-i", o["path"]]
        chains.append(f"[{first_idx + i}:a]aresample=48000,aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,volume={o['vol']:.4f},"
                      f"adelay={int(round(o['f'] / FPS * 1000))}:all=1,apad=whole_dur={total / FPS:.6f},atrim=end={total / FPS:.6f}[vo{i}]")
        out.append(f"[vo{i}]")
    return inputs, chains, out


def mixed_audio(song_idx, total_s, aud, lanes):
    """Song (at its volume) + clip lanes, summed without normalising, then a
    limiter so 200% clips + song can't clip or crackle."""
    sv = aud["song"]
    fi = min(aud.get("fadeIn", 0.02), total_s / 2)
    if not lanes and abs(sv - 1.0) < 1e-6:
        return [audio_chain(song_idx, total_s, fi, aud.get("fadeOut", 0.25))]
    fade_out = min(aud.get("fadeOut", 0.25), total_s / 2)
    ch = [f"[{song_idx}:a]aresample=48000,aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,"
          f"atrim=end={total_s:.4f},asetpts=PTS-STARTPTS,volume={sv:.4f}[songv]"]
    ch.append("[songv]" + "".join(lanes) + (f"amix=inputs={1 + len(lanes)}:normalize=0:duration=first," if lanes else "")
              + "alimiter=limit=0.89:attack=5:release=80:level=0,"
              + f"afade=t=in:st=0:d={fi:.4f}:curve=qsin,afade=t=out:st={total_s - fade_out:.4f}:d={fade_out:.4f}[aout]")
    return ch


def song_input(song, start, total_s):
    return ["-ss", f"{start:.4f}", "-t", f"{total_s + 0.5:.4f}",
            "-i", os.path.basename(song["path"])]


# ----- running FFmpeg ----------------------------------------------------------
def _log_says(path, *words):
    """Does a running FFmpeg's log hold one of these? (start and end only: a stuck one can write megabytes)"""
    try:
        with open(path, "rb") as fh:
            a = fh.read(60000)
            fh.seek(0, 2)
            fh.seek(max(0, fh.tell() - 60000))
            a += fh.read()
        return any(w.encode() in a for w in words)
    except OSError:
        return False


def run_ffmpeg(job, cmd, log_path, frames_before, frames_this, total_frames, base=0.0, span=0.98):
    """Run one FFmpeg command (cwd = uploads, so inputs are short relative names).
    The bar goes from base to base + span over total_frames."""
    with open(log_path, "w", encoding="utf-8") as log:
        proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=log, text=True,
                                cwd=UPLOAD_DIR, creationflags=NO_WINDOW)
        job["proc"] = proc
        most, moved, looked = -1, time.time(), time.time()
        patience = _env_num("KIRU_STALL_S", 150) * (2 if "-filter_complex_threads" in cmd else 1)
        for line in proc.stdout:                       # (FFmpeg writes a few lines twice a second, also while nothing gets done)
            if job.get("cancel"):
                proc.kill()
                break
            key, _, val = line.strip().partition("=")
            now = time.time()
            if now - moved > 6 and now - looked > 3:   # nothing new for a while: out of memory (it then tries for ever), or stuck?
                looked = now
                limit = patience if most < 1 else patience / 2.5       # (the first picture of a heavy cut may take a while, the next ones not)
                if now - moved > limit or _log_says(log_path, "Cannot allocate memory", "Resource temporarily unavailable"):
                    proc.kill()
                    proc.wait()
                    job["proc"] = None
                    raise RenderError("Cannot allocate memory" if now - moved <= limit else f"FFmpeg made no progress for {int(now - moved)} seconds.")
            if key == "frame" and val.isdigit() and int(val) > most:
                most, moved = int(val), now
            if key in ("out_time_us", "out_time_ms") and val.isdigit():
                done = min(frames_this, int(val) / 1e6 * FPS)
                job["progress"] = min(0.995, base + (frames_before + done) / max(1, total_frames) * span)
        proc.wait()
    job["proc"] = None
    if job.get("cancel"):
        raise Cancelled()
    if proc.returncode != 0:
        with open(log_path, encoding="utf-8", errors="replace") as fh:
            txt = fh.read()[-3000:]
        if proc.returncode in (-9, 137) or proc.returncode & 0xFFFFFFFF in (0xC0000017, 0xC0000005, 0xC000012D, 0xC0000409):
            txt += f"\n[killed] FFmpeg was stopped by the system (code {proc.returncode})."
        raise RenderError(txt or f"FFmpeg failed (code {proc.returncode}).")


def free_ram_gb():
    """Memory that is free right now, in GB (8 when it can't be read)."""
    try:
        if os.name == "nt":
            import ctypes

            class MS(ctypes.Structure):
                _fields_ = [("dwLength", ctypes.c_ulong), ("dwMemoryLoad", ctypes.c_ulong)] + [(n, ctypes.c_ulonglong) for n in
                            ("ullTotalPhys", "ullAvailPhys", "ullTotalPageFile", "ullAvailPageFile", "ullTotalVirtual", "ullAvailVirtual", "ullAvailExtendedVirtual")]
            ms = MS()
            ms.dwLength = ctypes.sizeof(MS)
            ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(ms))
            return ms.ullAvailPhys / 2 ** 30
        with open("/proc/meminfo", encoding="ascii", errors="replace") as fh:
            for line in fh:
                if line.startswith("MemAvailable"):
                    return int(line.split()[1]) / 2 ** 20
    except Exception:
        pass
    return 8.0


_ffmpeg_major = None


def ffmpeg_major():
    """6, 7... (0 when it can't be read). From 7 on FFmpeg reads every clip of a job at once, which takes far more memory."""
    global _ffmpeg_major
    if _ffmpeg_major is None:
        try:
            m = re.search(r"ffmpeg version n?(\d+)\.", run(["ffmpeg", "-hide_banner", "-version"], timeout=20).stdout or "")
            _ffmpeg_major = int(m.group(1)) if m else 0
        except Exception:
            _ffmpeg_major = 0
    return _ffmpeg_major


def render_share():
    """1.0 on a PC with plenty of free memory, down to 0.2 on a small laptop: how big one piece of an export may be."""
    r = _env_num("KIRU_FREE_GB", 0) or free_ram_gb()
    share = 1.0 if r >= 8 else 0.6 if r >= 5 else 0.35 if r >= 3 else 0.2
    return share * (0.4 if ffmpeg_major() >= 7 else 1)


def is_encoder_error(txt):
    return bool(re.search(r"nvenc|cuda|OpenEncodeSession|No capable devices", txt or "", re.I))


def plain_render_error(txt):
    """What went wrong, in words, with FFmpeg's own lines under it."""
    t = (txt or "").strip()
    if re.search(r"Cannot allocate memory|out of memory|bad_alloc|\[killed\]", t, re.I):
        return ("This PC ran out of memory while exporting, even in small pieces. Close other programs (a browser with many tabs takes the most) and export again, "
                "or choose 720p in Export.\n\n" + t[-600:])
    if re.search(r"No space left on device", t, re.I):
        return "The disk is full. Free some space and export again.\n\n" + t[-400:]
    return t or "FFmpeg failed."


def light_args(cmd):
    """The same FFmpeg job with as little memory as possible: one decoder thread per input, one filter at a time. Slower, same picture."""
    out = list(cmd)
    for i, a in enumerate(out):
        if a == "-threads" and i + 1 < len(out) and out[i + 1] == DECODER_THREADS:
            out[i + 1] = "1"
    at = out.index("-v") + 2 if "-v" in out else 1
    return out[:at] + ["-filter_threads", "1", "-filter_complex_threads", "1"] + out[at:]


def run_render(jid):
    """Renders are serialised: the output size (16:9 or 9:16) is set for the whole job."""
    with RENDER_LOCK:
        keep = config.OUTPUT_W, config.OUTPUT_H, visualizer.EASE_POW
        config.OUTPUT_W, config.OUTPUT_H = ORIENTS[JOBS[jid]["plan"][5].get("orient", "landscape")]
        visualizer.EASE_POW = EASE_FEEL[JOBS[jid]["plan"][5].get("feel", "smooth")]
        try:
            _run_render(jid)
        finally:
            config.OUTPUT_W, config.OUTPUT_H, visualizer.EASE_POW = keep
            job_release(jid)


def _run_render(jid):
    job = JOBS[jid]
    song, start, total, secs, trans, pulse = job["plan"]
    out_path = os.path.join(EXPORT_DIR, jid + ".mp4")
    job["path"] = out_path
    total_s = total / FPS
    tag = os.path.join(WORK_DIR, jid)
    keep_debug = False
    try:
        prepare_polish(pulse["polish"], tag)
        pulse["tag"] = tag
        for i, s in enumerate(secs):
            cv = s.get("curve")
            s["blend"] = s.get("speed", 1.0) < 0.99 or bool(cv and min(cv["v"]) < 0.99)   # slowed cuts glide
            tin, tout, _, _ = section_windows(secs, trans, i)
            if cv:
                cv.update(L=(s["f1"] - s["f0"]) + tin // 2 + tout // 2, k0=0)
            prep_pane_timing(s, (s["f1"] - s["f0"]) + tin // 2 + tout // 2)
        layers = sum(len(s.get("ovs") or []) + len([p for p in s.get("panes") or [] if p]) for s in secs) / max(1, len(secs))
        chunk = max(1, int(cam_chunk(secs, trans, pulse) * render_share() / (1 + 0.35 * layers)))      # (cuts with many layers count for more)
        cuts = pick_cuts(secs, trans, chunk=chunk, T=pulse["tlen"])
        windows = list(zip([0] + cuts, cuts + [total]))
        job["chunks"] = len(windows)
        encoders = ["nvenc", "x264"] if nvenc_available() else ["x264"]
        last_err = ""
        for enc in encoders:
            enc_args = NVENC_ARGS if enc == "nvenc" else X264_ARGS
            job.update(status="rendering", progress=0.0,
                       encoder="NVENC (GPU)" if enc == "nvenc" else "libx264 (CPU)")
            try:
                whole = len(windows) == 1
                if whole:
                    # small edit: ONE FFmpeg command for everything
                    inputs, chains = build_video_graph(secs, trans, pulse)
                    n_inputs = inputs.count("-i")
                    inputs += song_input(song, start, total_s)
                    ai, ac, lanes = clip_audio_graph(secs, trans, pulse["audio"], total, n_inputs + 1)
                    vi, vc, vl = vo_graph(pulse.get("vo"), total, n_inputs + 1 + ai.count("-i"))
                    ai, ac, lanes = ai + vi, ac + vc, lanes + vl
                    inputs += ai
                    chains += ac + mixed_audio(n_inputs, total_s, pulse["audio"], lanes)
                    with open(tag + "_graph.txt", "w", encoding="utf-8") as fh:
                        fh.write(";\n".join(chains))
                    cmd = (["ffmpeg", "-hide_banner", "-y", "-v", "error"] + inputs
                           + filter_script_args(tag + "_graph.txt")
                           + ["-map", "[vout]", "-map", "[aout]", "-t", f"{total_s:.4f}",
                              "-r", str(FPS)] + enc_args
                           + ["-c:a", "aac", "-b:a", "256k", "-movflags", "+faststart",
                              "-progress", "pipe:1", "-nostats", out_path])
                    try:
                        run_ffmpeg(job, cmd, tag + "_ffmpeg.log", 0, total, total)
                    except RenderError as e:
                        if is_encoder_error(str(e)):
                            raise
                        log.info("[render] in one go it did not work (%s): in pieces.", str(e).strip()[-160:])
                        whole = False
                        _rm(out_path)
                if not whole:
                    # big edit: render chunks (video only), then join + add song
                    done, lst, ci = 0, [], 0
                    todo = [(w0, w1, chunk, False) for w0, w1 in windows]
                    if len(windows) == 1:              # (it just failed as one job)
                        todo = [(w0, w1, max(1, chunk // 2), False) for w0, w1 in split_window(secs, trans, 0, total, max(1, min(chunk, len(secs)) // 2), pulse["tlen"])]
                    while todo:
                        w0, w1, size, light = todo.pop(0)
                        job["chunk"], job["chunks"] = len(lst) + 1, len(lst) + 1 + len(todo)
                        csecs, ctrans = slice_plan(secs, trans, w0, w1)
                        inputs, chains = build_video_graph(csecs, ctrans, pulse, frame0=w0)
                        graph = f"{tag}_g{ci:03d}.txt"
                        with open(graph, "w", encoding="utf-8") as fh:
                            fh.write(";\n".join(chains))
                        part = f"{tag}_part{ci:03d}.mp4"
                        ci += 1
                        nf = w1 - w0
                        cmd = (["ffmpeg", "-hide_banner", "-y", "-v", "error"] + inputs
                               + filter_script_args(graph)
                               + ["-map", "[vout]", "-an", "-frames:v", str(nf),
                                  "-r", str(FPS)] + enc_args
                               + ["-f", "mp4", "-progress", "pipe:1", "-nostats", part])
                        try:
                            run_ffmpeg(job, light_args(cmd) if light else cmd, tag + "_ffmpeg.log", done, nf, total, span=JOIN_AT)
                        except RenderError as e:       # too much for this PC at once: the same stretch again in smaller pieces, at last one cut at a time with one thread
                            _rm(part)
                            if is_encoder_error(str(e)):
                                raise
                            sub = split_window(secs, trans, w0, w1, max(1, size // 2), pulse["tlen"]) if size > 1 else [(w0, w1)]
                            if len(sub) < 2 and light:
                                raise
                            log.info("[render] frames %d-%d did not fit (%s): %d smaller pieces", w0, w1, str(e).strip()[-120:].replace("\n", " "), len(sub))
                            todo = [(a, b, max(1, size // 2), light or len(sub) < 2) for a, b in sub] + todo
                            continue
                        lst.append(f"file '{os.path.basename(part)}'\nduration {nf / FPS:.6f}\n")
                        done += nf
                        _rm(graph)
                    job["chunk"] = "join"
                    with open(tag + "_list.txt", "w", encoding="utf-8") as fh:
                        fh.write("".join(lst))
                    ai, ac, lanes = clip_audio_graph(secs, trans, pulse["audio"], total, 2)
                    vi, vc, vl = vo_graph(pulse.get("vo"), total, 2 + ai.count("-i"))
                    ai, ac, lanes = ai + vi, ac + vc, lanes + vl
                    with open(tag + "_agraph.txt", "w", encoding="utf-8") as fh:
                        fh.write(";\n".join(ac + mixed_audio(1, total_s, pulse["audio"], lanes)))
                    cmd = (["ffmpeg", "-hide_banner", "-y", "-v", "error",
                            "-f", "concat", "-safe", "0", "-i", os.path.abspath(tag + "_list.txt")]
                           + song_input(song, start, total_s) + ai
                           + filter_script_args(tag + "_agraph.txt")
                           + ["-map", "0:v", "-map", "[aout]", "-c:v", "copy",
                              "-c:a", "aac", "-b:a", "256k", "-t", f"{total_s:.4f}",
                              "-movflags", "+faststart",
                              "-progress", "pipe:1", "-nostats", out_path])
                    run_ffmpeg(job, cmd, tag + "_ffmpeg.log", 0, total, total, base=JOIN_AT, span=0.98 - JOIN_AT)
                    for name in os.listdir(WORK_DIR):          # joined: the pieces go at once (a long edit is gigabytes of them)
                        if name.startswith(jid + "_part"):
                            _rm(os.path.join(WORK_DIR, name))
                export_finish(job, out_path, pulse.get("export") or parse_export(None), total)
                job.update(status="done", progress=1.0, finished=time.time())
                return
            except RenderError as e:
                last_err = str(e)
                _rm(out_path)
                if enc == "nvenc":
                    log.info("[render] NVENC failed, falling back to libx264.")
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


def prepare_polish(po, tag):
    """Title / watermark text go to files (no escaping problems) and the font is
    copied next to them; both are referenced relative to the uploads folder."""
    import shutil
    ov = po.get("ov") or {}
    if ov.get("on"):                           # Image layer: its size on the frame + where it goes
        iw, ih = ov.get("iw") or 0, ov.get("ih") or 0
        try:
            from PIL import Image
            with Image.open(ov["image"]) as im:
                iw, ih = im.size
        except Exception:
            pass
        if iw and ih:
            ow = max(2, round(config.OUTPUT_W * ov["size"] / 2) * 2)
            oh = max(2, round(ow * ih / iw / 2) * 2)
            x, y = wm_place(ov, ow, oh)
            ov.update(ow=ow, oh=oh, px=x, py=y)
    if not has_filter("drawtext"):            # FFmpeg without text support: render everything else
        for key in ("title", "wm"):
            if (po.get(key) or {}).get("on"):
                log.info(f"[render] this FFmpeg has no drawtext filter - skipping the {key}.")
                po[key]["on"] = False
    rel = lambda path: os.path.relpath(path, UPLOAD_DIR).replace("\\", "/")
    for key, fonts in (("title", None), ("wm", WM_FONT)):
        d = po.get(key) or {}
        if not d.get("on"):
            continue
        txt = tag + f"_{key}.txt"
        with open(txt, "w", encoding="utf-8") as fh:
            fh.write(d["text"])
        d["file"] = rel(txt)
        src = find_font(TITLE_FONTS[d.get("font") or "segoesemi"] if d.get("font") else fonts)
        if src:
            dst = tag + f"_{key}font" + os.path.splitext(src)[1].lower()
            shutil.copyfile(src, dst)
            d["font_file"] = rel(dst)
        if key == "wm":
            try:                                   # styled watermark as one PNG (outline, shadow, glow)
                img, (bx, by), (tw, th) = text_image(d["text"], src, d["size"], d.get("color", "#ffffff"),
                                                     d.get("outline"), d.get("shadow"), d.get("glow"))
                png = tag + "_wm.png"
                img.save(png)
                x, y = wm_place(d, tw, th)
                d.update(png=rel(png), px=x - bx, py=y - by)
            except ImportError:
                log.info("[render] Pillow is not installed - plain watermark (no glow).")
