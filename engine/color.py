"""Timeline colour: Lift / Gamma / Gain, curves, LUT files."""

import json
import os
import re

from .config import FPS, UPLOAD_DIR
from .helpers import spare_name, _fnum

# ---------------------------------------------------------------------------
# Timeline colour: Lift / Gamma / Gain (per R, G, B) + a .cube LUT (FFmpeg lut3d)
# ---------------------------------------------------------------------------
LUTS = {}


def parse_grade(g):
    if not isinstance(g, dict):
        return None
    ch = lambda k, d, lo, hi: [_fnum((g.get(k) or [d, d, d])[i] if isinstance(g.get(k), list) and len(g.get(k)) == 3 else d, d, lo, hi) for i in range(3)]
    lift, gamma, gain = ch("lift", 0, -0.5, 0.5), ch("gamma", 1, 0.2, 5), ch("gain", 1, 0, 4)
    lut = LUTS.get(g.get("lut")) if g.get("lut") else None
    amt = _fnum(g.get("lutAmt"), 100, 0, 100) / 100
    cv = grade_parse_curves(g.get("cv"))
    hsl = grade_parse_hsl(g.get("hsl"))
    raw_adj = g.get("adj") if isinstance(g.get("adj"), dict) else {}
    adj = {k: _fnum(raw_adj.get(k), 0, -100, 100) for k in ("temp", "tint", "sat", "exposure", "contrast", "highlights", "shadows", "whites", "blacks", "brilliance")}
    raw_auto = g.get("auto") if isinstance(g.get("auto"), dict) else {}
    auto = {"gain": ch("auto_gain", 1, .5, 1.8), "lift": ch("auto_lift", 0, -.3, .3)}
    for k in ("gain", "lift"):
        if isinstance(raw_auto.get(k), list) and len(raw_auto[k]) == 3:
            auto[k] = [_fnum(v, 1 if k == "gain" else 0, .5 if k == "gain" else -.3, 1.8 if k == "gain" else .3) for v in raw_auto[k]]
    auto_on = auto["gain"] != [1, 1, 1] or auto["lift"] != [0, 0, 0]
    if lift == [0, 0, 0] and gamma == [1, 1, 1] and gain == [1, 1, 1] and not lut and not cv and not hsl and not any(adj.values()) and not auto_on:
        return None
    return {"lift": lift, "gamma": gamma, "gain": gain, "lut": lut, "lutAmt": amt, "cv": cv, "hsl": hsl, "adj": adj, "auto": auto}


def grade_parse_curves(cv):
    """RGB Curves {m, r, g, b: [[x, y], ...]} (0..1) -> the same, cleaned; None when every curve is a straight line."""
    if not isinstance(cv, dict):
        return None
    out = {}
    for k in ("m", "r", "g", "b"):
        pts = []
        for p in (cv.get(k) if isinstance(cv.get(k), list) else [])[:16]:
            try:
                pts.append((min(1.0, max(0.0, float(p[0]))), min(1.0, max(0.0, float(p[1])))))
            except (TypeError, ValueError, IndexError):
                continue
        pts.sort()
        out[k] = pts if len(pts) >= 2 else [(0.0, 0.0), (1.0, 1.0)]
    return out if any(abs(x - y) > 1e-4 for k in out for x, y in out[k]) else None


def grade_parse_hsl(h):
    if not isinstance(h, dict) or h.get("on") is False:
        return None
    c = str(h.get("c") or "#ff0000")
    if not re.fullmatch(r"#[0-9a-fA-F]{6}", c):
        c = "#ff0000"
    o = {"c": c, "range": _fnum(h.get("range"), 25, 1, 180), "soft": _fnum(h.get("soft"), 25, 0, 180),
         "h": _fnum(h.get("h"), 0, -180, 180), "s": _fnum(h.get("s"), 0, -100, 100), "l": _fnum(h.get("l"), 0, -100, 100)}
    return o if abs(o["h"]) > 0.01 or abs(o["s"]) > 0.01 or abs(o["l"]) > 0.01 else None


def _mono_curve(pts, v):
    """Fritsch-Carlson monotone cubic through pts, at the values v (numpy) (= the page's grCurveFn)."""
    import numpy as np
    P = []
    for x, y in sorted(pts):
        if not P or x - P[-1][0] > 1e-4:
            P.append((x, y))
    if len(P) < 2:
        return v
    x = np.array([p[0] for p in P]); y = np.array([p[1] for p in P]); n = len(P)
    d = np.diff(y) / np.diff(x)
    m = np.zeros(n)
    m[0], m[-1] = d[0], d[-1]
    for i in range(1, n - 1):
        m[i] = 0.0 if d[i - 1] * d[i] <= 0 else (d[i - 1] + d[i]) / 2
    for i in range(n - 1):
        if abs(d[i]) < 1e-12:
            m[i] = m[i + 1] = 0.0
            continue
        a, b = m[i] / d[i], m[i + 1] / d[i]
        s = a * a + b * b
        if s > 9:
            t = 3 / np.sqrt(s)
            m[i], m[i + 1] = t * a * d[i], t * b * d[i]
    vv = np.clip(v, x[0], x[-1])
    i = np.clip(np.searchsorted(x, vv, side="left") - 1, 0, n - 2)
    i = np.where(vv <= x[0], 0, i)
    h = x[i + 1] - x[i]
    t = (vv - x[i]) / h
    t2, t3 = t * t, t * t * t
    out = (2 * t3 - 3 * t2 + 1) * y[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * y[i + 1] + (t3 - t2) * h * m[i + 1]
    out = np.where(v <= x[0], y[0], np.where(v >= x[-1], y[-1], out))
    return np.clip(out, 0, 1)


def grade_lut_file(cv, hsl, adj=None, auto=None, N=33):
    """RGB Curves then HSL Secondary as a .cube file (made once per setting, kept with the temp files)."""
    import hashlib as _h
    import numpy as np
    adj = adj or {}
    auto = auto or {"gain": [1, 1, 1], "lift": [0, 0, 0]}
    key = _h.md5(json.dumps([cv, hsl, adj, auto], sort_keys=True).encode()).hexdigest()[:16]
    path = os.path.join(UPLOAD_DIR, f"grade_{key}.cube")
    if os.path.exists(path):
        return path
    g = np.linspace(0, 1, N)
    B, G, R = np.meshgrid(g, g, g, indexing="ij")                    # r runs fastest in a .cube file
    r, gg, b = R.ravel(), G.ravel(), B.ravel()
    ag, al = auto.get("gain", [1, 1, 1]), auto.get("lift", [0, 0, 0])
    r, gg, b = np.clip(r * ag[0] + al[0], 0, 1), np.clip(gg * ag[1] + al[1], 0, 1), np.clip(b * ag[2] + al[2], 0, 1)
    if any(adj.values()):
        t, n = adj.get("temp", 0) / 100, adj.get("tint", 0) / 100
        r, gg, b = r * (1 + .12 * t + .05 * n), gg * (1 - .10 * n), b * (1 - .12 * t + .05 * n)
        sat = 1 + adj.get("sat", 0) / 100
        y = .2126 * r + .7152 * gg + .0722 * b
        r, gg, b = y + (r - y) * sat, y + (gg - y) * sat, y + (b - y) * sat
        ev = adj.get("exposure", 0) / 100
        r, gg, b = r * (2 ** ev), gg * (2 ** ev), b * (2 ** ev)
        contrast = 1 + adj.get("contrast", 0) / 100
        r, gg, b = (r - .5) * contrast + .5, (gg - .5) * contrast + .5, (b - .5) * contrast + .5
        y = .2126 * r + .7152 * gg + .0722 * b
        sh = adj.get("shadows", 0) / 100 * .15 * np.clip(1 - 2 * y, 0, 1) ** 2
        hi = adj.get("highlights", 0) / 100 * .15 * np.clip(2 * y - 1, 0, 1) ** 2
        brilliance = adj.get("brilliance", 0) / 100 * .12 * (0.5 - y) * 4 * y * (1 - y)
        lift = sh + hi + brilliance
        black = adj.get("blacks", 0) / 100 * .10 * (1 - y)
        white = adj.get("whites", 0) / 100 * .10 * y
        r, gg, b = r + lift + black + white, gg + lift + black + white, b + lift + black + white
        r, gg, b = np.clip(r, 0, 1), np.clip(gg, 0, 1), np.clip(b, 0, 1)
    if cv:
        r = _mono_curve(cv["r"], _mono_curve(cv["m"], r))
        gg = _mono_curve(cv["g"], _mono_curve(cv["m"], gg))
        b = _mono_curve(cv["b"], _mono_curve(cv["m"], b))
    if hsl:
        mx, mn = np.maximum(np.maximum(r, gg), b), np.minimum(np.minimum(r, gg), b)
        L = (mx + mn) / 2
        d = mx - mn
        S = np.where(d < 1e-9, 0, np.where(L > 0.5, d / np.maximum(1e-9, 2 - mx - mn), d / np.maximum(1e-9, mx + mn)))
        dd = np.maximum(d, 1e-9)
        Hh = np.where(mx == r, (gg - b) / dd + np.where(gg < b, 6, 0), np.where(mx == gg, (b - r) / dd + 2, (r - gg) / dd + 4)) * 60
        Hh = np.where(d < 1e-9, 0, Hh)
        c = hsl["c"]
        cr, cg, cb = int(c[1:3], 16) / 255, int(c[3:5], 16) / 255, int(c[5:7], 16) / 255
        cmx, cmn = max(cr, cg, cb), min(cr, cg, cb)
        cd = cmx - cmn
        h0 = 0.0 if cd < 1e-9 else ((cg - cb) / cd + (6 if cg < cb else 0) if cmx == cr else (cb - cr) / cd + 2 if cmx == cg else (cr - cg) / cd + 4) * 60
        dist = np.abs(Hh - h0)
        dist = np.minimum(dist, 360 - dist)
        Rg, So = hsl["range"], hsl["soft"]
        w = np.where(dist <= Rg, 1.0, np.where((So > 0) & (dist < Rg + So), 1 - (dist - Rg) / max(So, 1e-9), 0.0))
        w = w * w * (3 - 2 * w) * np.clip((S - 0.04) / 0.16, 0, 1)
        ds, dl = hsl["s"] / 100, hsl["l"] / 100
        S2 = np.clip(S * (1 + ds * w), 0, 1)
        L2 = np.clip(L + dl * w * ((1 - L) if dl > 0 else L), 0, 1)
        H2 = ((Hh + hsl["h"] * w) % 360) / 360
        q = np.where(L2 < 0.5, L2 * (1 + S2), L2 + S2 - L2 * S2)
        p = 2 * L2 - q
        def hue(t):
            t = t % 1
            return np.where(t < 1 / 6, p + (q - p) * 6 * t, np.where(t < 0.5, q, np.where(t < 2 / 3, p + (q - p) * (2 / 3 - t) * 6, p)))
        nr, ng, nb = hue(H2 + 1 / 3), hue(H2), hue(H2 - 1 / 3)
        grey = S2 < 1e-9
        moved = w > 0
        r = np.where(moved, np.where(grey, L2, nr), r)
        gg = np.where(moved, np.where(grey, L2, ng), gg)
        b = np.where(moved, np.where(grey, L2, nb), b)
    tmp = spare_name(path)
    with open(tmp, "w") as fh:
        fh.write(f"TITLE \"Kiru grade\"\nLUT_3D_SIZE {N}\n")
        fh.write("\n".join(f"{a:.6f} {c_:.6f} {e:.6f}" for a, c_, e in zip(r, gg, b)))
        fh.write("\n")
    os.replace(tmp, path)
    return path


def grade_filters(gr):
    """Lift / Gamma / Gain: x' = (lift + x * (gain - lift)) ^ (1 / gamma), per channel (= the preview's SVG filter)."""
    out = []
    if gr["lift"] != [0, 0, 0] or gr["gamma"] != [1, 1, 1] or gr["gain"] != [1, 1, 1]:
        ex = [f"255*pow(clip({gr['lift'][i]:.5f}+val/255*{gr['gain'][i] - gr['lift'][i]:.5f},0,1),{1 / gr['gamma'][i]:.5f})" for i in range(3)]
        out.append(f"lutrgb=r='{ex[0]}':g='{ex[1]}':b='{ex[2]}'")
    if gr.get("cv") or gr.get("hsl") or any((gr.get("adj") or {}).values()) or gr.get("auto", {}).get("gain", [1, 1, 1]) != [1, 1, 1] or gr.get("auto", {}).get("lift", [0, 0, 0]) != [0, 0, 0]:
        rel = os.path.relpath(grade_lut_file(gr.get("cv"), gr.get("hsl"), gr.get("adj"), gr.get("auto")), UPLOAD_DIR).replace(chr(92), "/")
        out.append(f"lut3d=file='{rel}':interp=tetrahedral")
    if gr["lut"]:
        rel = os.path.relpath(gr["lut"]["path"], UPLOAD_DIR).replace(chr(92), "/")
        out.append(f"lut3d=file='{rel}':interp=tetrahedral")
    return out



DUCK_THRESHOLD, DUCK_RATIO, DUCK_ATTACK_MS, DUCK_RELEASE_MS = 0.012, 16, 20, 500     # Auto-duck (music under the video's sound)
DUCK_GAIN = 0.18                                     # what the page's preview turns the music down to (about -15 dB)


def kf_ease(c, prop, k0, k1):
    """How the stretch between two keyframes moves: 'lin', 'in' (slow arrival), 'out' (slow start) or 'io' (both = an S curve).
    A keyframe's own setting is Ease Out (leaving it slowly), Ease In (arriving slowly) or Ease In-Out."""
    from .motion import feel_parse
    ke = (c.get("ke") or {}).get(prop) or {}
    fe = feel_parse(ke.get(k0, ke.get(str(k0))))
    if fe:                                               # a motion feel set on the keyframe the move leaves from
        return fe
    out0, in1 = ke.get(k0) in ("out", "io"), ke.get(k1) in ("in", "io")
    return "io" if out0 and in1 else "out" if out0 else "in" if in1 else "lin"


def kf_curve(mode, q):
    from .text_layers import _MNum
    from .motion import feel_curve
    if isinstance(mode, tuple):
        return feel_curve(_MNum, *mode, q)
    return q * q * (3 - 2 * q) if mode == "io" else q * q if mode == "out" else q * (2 - q) if mode == "in" else q


def kf_value(c, prop, k):
    """Value of a (maybe keyframed) property at clip-local frame k: between keyframes it follows their easing, held outside."""
    ks = c["kf"].get(prop)
    if not ks:
        return c["p"][prop]
    if k <= ks[0][0]:
        return ks[0][1]
    if k >= ks[-1][0]:
        return ks[-1][1]
    for (k0, v0), (k1, v1) in zip(ks, ks[1:]):
        if k0 <= k <= k1:
            q = kf_curve(kf_ease(c, prop, k0, k1), (k - k0) / (k1 - k0))
            return [v0[0] + (v1[0] - v0[0]) * q, v0[1] + (v1[1] - v0[1]) * q] if prop == "pos" else v0 + (v1 - v0) * q
    return ks[-1][1]


def kf_expr(c, prop, T, comp=None):
    """The same piecewise-linear curve as an FFmpeg expression of T (clip-local seconds):
    v0 + sum((v[i+1]-v[i]) * clip((T - t[i]) / (t[i+1]-t[i]), 0, 1))."""
    from .text_layers import _MExpr, FX
    from .motion import feel_curve
    ks = c["kf"].get(prop)
    val = (lambda v: v[comp]) if comp is not None else (lambda v: v)
    if not ks:
        return f"{val(c['p'][prop]):.6f}"
    terms = [f"{val(ks[0][1]):.6f}"]
    for (k0, v0), (k1, v1) in zip(ks, ks[1:]):
        dv = val(v1) - val(v0)
        if abs(dv) < 1e-9:
            continue
        q = f"clip(({T}-{k0 / FPS:.6f})/{(k1 - k0) / FPS:.6f},0,1)"
        mode = kf_ease(c, prop, k0, k1)                  # (the same curves as kf_curve, written out for FFmpeg)
        if isinstance(mode, tuple):
            terms.append(f"{dv:.6f}*{FX.s(feel_curve(_MExpr, *mode, FX(q)))}")
            continue
        q = f"({q}*{q}*(3-2*{q}))" if mode == "io" else f"({q}*{q})" if mode == "out" else f"({q}*(2-{q}))" if mode == "in" else q
        terms.append(f"{dv:.6f}*{q}")
    return "(" + "+".join(terms) + ")"
