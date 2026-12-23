"""Timeline: checking a plan before it is rendered."""

import math as _math

from .config import CLIPS, FPS
from .helpers import _fnum
from .song import parse_afx
from .clips import AUDIOS
from .render import CAM_TYPES, cam_window, SHAPE_BASE, TR3, tr_parse, trx_col
from .transitions import ORIENTS, parse_win, tr3_graph
from .look import parse_export
from .background import parse_bgr
from .color import parse_grade
from .motion import feel_parse, txa_norm

TL_TRACKS_V = tuple(f"V{i}" for i in range(1, 41))    # V1 at the bottom; the page adds / removes tracks (up to 40 + 12: a Beat Sync edit with split screens, overlays and text needs many)
TL_TRACKS_A = tuple(f"A{i}" for i in range(1, 13))
TL_MAX_CLIPS = 5000
TL_ANCHORS = {"tl": (0, 0), "tc": (.5, 0), "tr": (1, 0), "ml": (0, .5), "mc": (.5, .5),
              "mr": (1, .5), "bl": (0, 1), "bc": (.5, 1), "br": (1, 1)}
# Effect Controls blend mode -> FFmpeg blend mode (None = plain alpha overlay)
TL_BLENDS = {"normal": None, "screen": "screen", "multiply": "multiply", "overlay": "overlay",
             "darken": "darken", "lighten": "lighten", "dodge": "dodge", "burn": "burn",
             "hardlight": "hardlight", "softlight": "softlight", "difference": "difference",
             "exclusion": "exclusion", "add": "addition"}
TL_KF = ("pos", "scale", "scaleW", "scaleH", "rot", "opacity", "volume")



def tl_tr_ok(t):
    """A transition the Timeline can play on a cut: 3D / shape / motion-graphic ones, Circle, the shape variants and the camera moves."""
    b, _, _ = tr_parse(t)
    return isinstance(t, str) and (t in TR3 or t in CAM_TYPES or t in TL_CAM_X or b in SHAPE_BASE)


TL_CAM_X = ("zsync", "punch")       # (Timeline only: Zoom Punch Sync / Zoom Punch as camera moves on a cut)


def tl_tr_graph(t, la, lb, n, h1, W, H, chains, key, ez, col=None):
    """A Timeline transition over a cut: la / lb = the outgoing / incoming pieces (n frames each, RGBA; la is real for its first
    h1 frames, lb from frame h1). -> label of n RGBA frames. Camera moves: a hard cut at h1, each side moved + blurred.
    Shapes: + Zoom / + Punch move the two pictures first, + Punch snaps the shape open. Everything else: tr3_graph."""
    b, pun, zm = tr_parse(t)
    tb = f"settb=1/{FPS},setpts=N"
    if t in CAM_TYPES or t in TL_CAM_X:
        h2 = n - h1
        chains.append(f"{la}trim=end_frame={h1},setpts=PTS-STARTPTS,{tb}[{key}A]")
        chains.append(f"{lb}trim=start_frame={h1},setpts=PTS-STARTPTS,{tb}[{key}B]")
        cam_window(chains, f"[{key}A]", f"{key}Ao", h1, t, "out", True, key + "a", W=W, H=H, alpha=True)
        cam_window(chains, f"[{key}B]", f"{key}Bo", h2, t, "in", True, key + "b", W=W, H=H, alpha=True)
        chains.append(f"[{key}Ao][{key}Bo]concat=n=2:v=1:a=0,format=rgba,{tb}[{key}cut]")
        return f"[{key}cut]"
    if b in SHAPE_BASE and (pun or zm):
        cam_window(chains, la, f"{key}Az", n, t, "out", True, key + "za", mid=True, W=W, H=H, alpha=True)
        cam_window(chains, lb, f"{key}Bz", n, t, "in", True, key + "zb", mid=True, W=W, H=H, alpha=True)
        la, lb = f"[{key}Az]", f"[{key}Bz]"
    return tr3_graph(b, la, lb, n, W, H, chains, key, False, ez, pe=pun, col=col)


def parse_mb(v, N):
    """Motion blur of a moving layer: {"a": shutter 0..1, "win": [(first, last frame), ...] or None (= all of it)}."""
    if not isinstance(v, dict):
        return None
    a = _fnum(v.get("a"), 0, 0, 1)
    if a <= 0.01:
        return None
    win = None
    if isinstance(v.get("win"), list):
        win = []
        for w in v["win"][:20]:
            try:
                w0, w1 = int(w[0]), int(w[1])
            except Exception:
                continue
            if w1 >= w0:
                win.append((max(0, w0), min(N, w1)))
    return {"a": a, "win": win}


def parse_atr(v, N):
    """A camera move on an Adjustment Layer: {"t": type, "h1": frames before its cut}. The cut is where h1 says (its middle)."""
    if not isinstance(v, dict) or (v.get("t") not in CAM_TYPES and v.get("t") not in TL_CAM_X) or N < 4:
        return None
    h1 = int(_fnum(v.get("h1"), N // 2, 2, N - 2))
    return {"t": v["t"], "h1": h1}


def mb_segments(disp, mb, ref):
    """Per-frame sub-frame samples -> [(first, end, K)] runs covering every frame. disp[k] = how far (px) the layer's
    fastest point moves from frame k to k+1. Frames next to a moving one are sampled too (the smear reaches both ways)."""
    N = len(disp)
    if not mb or N == 0:
        return [(0, N, 1)]
    inwin = lambda k: mb["win"] is None or any(w0 - 1 <= k <= w1 + 1 for w0, w1 in mb["win"])
    ks = []
    for k in range(N):
        d = max(disp[k], disp[k - 1] if k > 0 else 0.0)
        K = _math.ceil(d * mb["a"] / (ref / 140.0)) if inwin(k) else 1
        ks.append(max(1, min(MB_KMAX, K)))
    segs = []
    for k, K in enumerate(ks):
        m = K > 1
        if segs and (segs[-1][2] > 1) == m:
            segs[-1][1] = k + 1
            segs[-1][2] = max(segs[-1][2], K)
        else:
            segs.append([k, k + 1, K])
    return [tuple(x) for x in segs]


def still_loop(n):
    """One finished picture, handed on n times: the frames share its memory and are only made when the next filter asks for them."""
    return f"loop=loop=-1:size=1:start=0,setpts=N/{FPS}/TB,trim=end_frame={n}"


def subframe_warp(chains, ch, warp, segs, a, tag, still=False):
    """True motion blur for a layer placed by one perspective warp whose corners are expressions of the frame time.
    ch = the linear chain up to the warp (premultiplied picture); warp(Tl) -> ",perspective=..." where Tl is that time.
    Each moving run of frames is warped K times at times spread over `a` of a frame and averaged (premultiplied, so
    edges stay clean). Same as the preview (tlDrawClip: K copies added with 'lighter'). -> the chain text after the warp."""
    if all(K <= 1 for _, _, K in segs):
        return ch + (f",trim=end_frame=1,{still_loop(segs[-1][1])}" if still else "") + warp(f"((in-1)/{FPS})")
    tb = f"settb=1/{FPS},setpts=N"
    if still:                                # a still picture is prepared once, whatever its layer does afterwards
        ch += ",trim=end_frame=1"
    chains.append(ch + f",{tb},split={len(segs)}" + "".join(f"[{tag}g{i}]" for i in range(len(segs))))
    outs = []
    for i, (s0, s1, K) in enumerate(segs):
        base = f"[{tag}g{i}]{still_loop(s1 - s0)}" if still else f"[{tag}g{i}]trim=start_frame={s0}:end_frame={s1},setpts=PTS-STARTPTS"
        if K <= 1:
            chains.append(base + warp(f"((in-1+{s0})/{FPS})") + f",{tb}[{tag}o{i}]")
        else:
            # one warp runs through all K moments of every frame, then each K pictures are averaged into one. (A warp of its own for every
            # moment would keep a full-size lookup table each: a dozen moving layers needed several gigabytes.)
            n_ = s1 - s0
            many = (f"[{tag}g{i}]{still_loop(n_ * K)}" if still else
                    base + f",{tb},tpad=stop_mode=clone:stop=1,fps={FPS * K},trim=end_frame={n_ * K},settb=1/{FPS * K},setpts=N")
            chains.append(many + warp(f"((floor((in-1)/{K})+{s0}+{a:.5f}*(mod(in-1,{K})/{K - 1}-0.5))/{FPS})") +
                          f",tmix=frames={K}:weights='{' '.join(['1'] * K)}',select='eq(mod(n,{K}),{K - 1})',{tb}[{tag}o{i}]")
        outs.append(f"[{tag}o{i}]")
    chains.append("".join(outs) + f"concat=n={len(outs)}:v=1:a=0,{tb}[{tag}cat]")
    return f"[{tag}cat]null"


MB_KMAX = 12


def tl_validate(plan):
    """Check + normalise a Timeline render plan. Times are in frames (30 fps), source in-points in seconds."""
    from .effects import tl_parse_curve, tl_parse_fx, tl_parse_style
    W, H = ORIENTS.get(plan.get("orient"), ORIENTS["landscape"])
    tracks = plan.get("tracks") or {}
    out = []
    if len(plan.get("clips") or []) > TL_MAX_CLIPS:
        raise ValueError(f"This timeline has more than {TL_MAX_CLIPS} clips. Export it in two halves.")
    for c in plan.get("clips") or []:
        tr = c.get("track")
        if tr not in TL_TRACKS_V + TL_TRACKS_A:
            raise ValueError("Unknown track.")
        off = bool((tracks.get(tr) or {}).get("off"))
        if off and tr in TL_TRACKS_A:
            continue                                       # muted audio track
        # (a hidden video track hides the picture only: its clips' own sound still plays)
        mid, kind = c.get("media"), c.get("kind")
        if kind == "text":
            if tr not in TL_TRACKS_V:
                raise ValueError("Text goes on a video track (V1-V3).")
            tx = c.get("text") or {}
            tw = tx.get("tw") if isinstance(tx.get("tw"), list) else []
            media = {"kind": "text", "w": int(_fnum(tx.get("w"), 2, 2, 8000)), "h": int(_fnum(tx.get("h"), 2, 2, 8000)),
                     "audio": False, "duration": 0,
                     "text": {"img": tx.get("img"), "tw": tw[:400], "two": [u_ for u_ in (tx.get("two") if isinstance(tx.get("two"), list) else [])[:60] if isinstance(u_, str)], "n": int(_fnum(tx.get("n"), 0, 0, 400)),
                              "size": _fnum(tx.get("size"), 100, 1, 2000), "ss": _fnum(tx.get("ss"), 1, 1, 4),
                              "box": [_fnum((tx.get("box") or [1, 1])[0], 1, 1, 8000), _fnum((tx.get("box") or [1, 1])[1], 1, 1, 8000)],
                              "anim": txa_norm(tx.get("anim"))}}
            if not isinstance(media["text"]["img"], str):
                raise ValueError("A text layer's picture is missing - select it and try again.")
        elif kind == "adj":
            if tr not in TL_TRACKS_V:
                raise ValueError("An Adjustment Layer goes on a video track.")
            media = {"kind": "adj", "w": W, "h": H, "audio": False, "duration": 0}
        elif kind == "audio":
            m = AUDIOS.get(mid)
            if not m:
                raise ValueError("An audio file on the timeline is missing - add it to the bin again.")
            media = {"kind": "audio", "path": m["path"], "duration": m["duration"], "audio": True}
        else:
            m = CLIPS.get(mid)
            if not m or m.get("status") != "ready":
                raise ValueError("A clip on the timeline is missing or still processing.")
            mk = m.get("kind", "video")
            media = {"kind": mk, "path": m.get("image") if mk == "photo" and m.get("image") else m["path"],
                     "duration": m.get("duration") or 0, "w": m.get("width") or W, "h": m.get("height") or H,
                     "audio": bool(m.get("audio")) and mk == "video", "v0": m.get("v0", 0) if mk == "video" else 0,
                     "clip": m, "cid": mid, "name": m.get("name"), "fps": m.get("fps") or 30.0}
        start, dur = int(c.get("start", 0)), int(c.get("dur", 0))
        if start < 0 or dur < 1:
            raise ValueError("Bad clip timing.")
        p = c.get("p") or {}
        pos = p.get("pos") or [W / 2, H / 2]
        cr = p.get("crop") or {}
        cl, crr = _fnum(cr.get("l"), 0, 0, 99), _fnum(cr.get("r"), 0, 0, 99)
        ct, cb = _fnum(cr.get("t"), 0, 0, 99), _fnum(cr.get("b"), 0, 0, 99)
        if cl + crr > 98:
            crr = 98 - cl
        if ct + cb > 98:
            cb = 98 - ct
        props = {"pos": [_fnum(pos[0], W / 2, -20000, 20000), _fnum(pos[1], H / 2, -20000, 20000)],
                 "scale": _fnum(p.get("scale"), 100, 0, 2000), "uniform": p.get("uniform", True) is not False,
                 "scaleW": _fnum(p.get("scaleW"), 100, 0, 2000), "scaleH": _fnum(p.get("scaleH"), 100, 0, 2000),
                 "rot": _fnum(p.get("rot"), 0, -36000, 36000), "anchor": p.get("anchor") if p.get("anchor") in TL_ANCHORS else "mc",
                 "opacity": _fnum(p.get("opacity"), 100, 0, 100),
                 "blend": p.get("blend") if p.get("blend") in TL_BLENDS else "normal",
                 "volume": _fnum(p.get("volume"), 100, 0, 200),
                 "fadeIn": _fnum(p.get("fadeIn"), 0, 0, 600), "fadeOut": _fnum(p.get("fadeOut"), 0, 0, 600), "mute": bool(p.get("mute")),
                 "chan": p.get("chan") if p.get("chan") in TL_CHAN else "stereo", "pan": _fnum(p.get("pan"), 0, -100, 100),
                 "gain": _fnum(p.get("gain"), 0, -40, 40), "ax": parse_afx(p.get("ax")),
                 "crop": (cl, crr, ct, cb), "blur": _fnum(p.get("blur"), 0, 0, 300),
                 "hue": _fnum(p.get("hue"), 0, -180, 180), "sat": _fnum(p.get("sat"), 0, -100, 100),
                 "bri": _fnum(p.get("bri"), 0, -100, 100),
                 "bgr": parse_bgr(p.get("bgr")) if kind != "audio" and kind != "text" else None,
                 "grade": parse_grade(p.get("grade")) if kind != "audio" and kind != "text" else None,
                 "style": tl_parse_style(p.get("st")) if kind != "audio" and kind != "text" else None,
                 "fx": tl_parse_fx(c.get("fx")) if kind != "audio" and kind != "text" else {}}
        if props["bgr"] and media.get("kind") not in ("video", "gif", "photo"):
            props["bgr"] = None
        kf = {}
        for k, lst in (c.get("kf") or {}).items():
            if k not in TL_KF or not isinstance(lst, list):
                continue
            pts = []
            for e in lst[:3000]:
                try:
                    f = int(e[0])
                    v = [float(e[1][0]), float(e[1][1])] if k == "pos" else float(e[1])
                except (TypeError, ValueError, IndexError):
                    continue
                pts.append((f, v))
            pts.sort(key=lambda x: x[0])
            dedup = []
            for f, v in pts:
                if dedup and dedup[-1][0] == f:
                    dedup[-1] = (f, v)
                else:
                    dedup.append((f, v))
            if dedup:
                kf[k] = dedup
        if kind == "text":
            props.update(anchor="mc", uniform=True, crop=(0, 0, 0, 0), blur=0, hue=0, sat=0, bri=0)
        if kind == "adj":
            props.update(bgr=None, style=None, mute=True, uniform=True, anchor="mc", crop=(0, 0, 0, 0))
            kf = {k_: v_ for k_, v_ in kf.items() if k_ in ("opacity", "pos", "scale", "rot")}
        tp = c.get("trp") if isinstance(c.get("trp"), dict) and tl_tr_ok(c["trp"].get("t")) and c["trp"].get("side") in ("a", "b") and kind not in ("audio", "adj", "text") else None
        if tp:
            h1, h2 = int(_fnum(tp.get("h1"), 1, 1, 60)), int(_fnum(tp.get("h2"), 1, 1, 60))
            tp = {"t": tp["t"], "side": tp["side"], "k": str(tp.get("k"))[:24], "h1": h1, "h2": h2, "n": h1 + h2, "ez": _fnum(tp.get("ez"), 0, 0, 100) / 100,
                  "col": trx_col(tp.get("col")) if tp["t"] == "xred" else parse_win(tp.get("col")) if tp["t"] == "xwin" else None}
            if dur != (h1 if tp["side"] == "a" else h2):
                tp = None
        out.append({"track": tr, "media": media, "start": start, "dur": dur, "trp": tp,
                    "in": _fnum(c.get("in"), 0, 0, 1e6), "speed": _fnum(c.get("speed"), 1, 0.1, 5), "curve": tl_parse_curve(c.get("curve"), dur, kind), "flow": c.get("flow") is not False,
                    "p": props, "kf": kf, "audioOnly": tr in TL_TRACKS_A, "hidden": off,
                    "ke": {pr_: {int(k_): m_ for k_, m_ in (mp_ or {}).items() if str(k_).lstrip("-").isdigit() and (m_ in ("in", "out", "io") or feel_parse(m_))}
                           for pr_, mp_ in (c.get("ke") or {}).items() if pr_ in TL_KF and isinstance(mp_, dict)} if isinstance(c.get("ke"), dict) else {},
                    "mb": parse_mb(c.get("mb"), dur), "atr": parse_atr(c.get("atr"), dur) if kind == "adj" else None})
    if not out:
        raise ValueError("The timeline is empty.")
    total = max(c["start"] + c["dur"] for c in out)
    duck = [tr for tr in TL_TRACKS_A if (tracks.get(tr) or {}).get("duck")]
    fps = plan.get("fps")
    return {"W": W, "H": H, "total": total, "clips": out, "export": parse_export(plan.get("export")), "duck": duck,
            "fps": fps if fps in (24, 30, 60) else FPS}



TL_CHAN = ("stereo", "mono", "left", "right")


def chan_mix(chan, pan):
    """Channel Mode + Pan of a clip as four gains (LL, RL, LR, RR): left out = LL*L + RL*R, right out = LR*L + RR*R.
    Pan uses the equal-power law of a stereo panner (the page's preview uses the same numbers)."""
    a = {"mono": [0.5, 0.5, 0.5, 0.5], "left": [1, 0, 1, 0], "right": [0, 1, 0, 1]}.get(chan, [1, 0, 0, 1])
    p = max(-1.0, min(1.0, pan / 100))
    if p < 0:
        x = (p + 1) * _math.pi / 2
        c_, s_ = _math.cos(x), _math.sin(x)
        a = [a[0] + c_ * a[2], a[1] + c_ * a[3], s_ * a[2], s_ * a[3]]
    elif p > 0:
        x = p * _math.pi / 2
        c_, s_ = _math.cos(x), _math.sin(x)
        a = [c_ * a[0], c_ * a[1], a[2] + s_ * a[0], a[3] + s_ * a[1]]
    return a


def chan_filter(chan, pan):
    a = chan_mix(chan, pan)
    if all(abs(u - v) < 1e-6 for u, v in zip(a, [1, 0, 0, 1])):
        return ""
    return f",pan=stereo|c0={a[0]:.6f}*c0+{a[1]:.6f}*c1|c1={a[2]:.6f}*c0+{a[3]:.6f}*c1"
