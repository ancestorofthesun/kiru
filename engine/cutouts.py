"""Image Editor: automatic cut-outs of pictures."""

import json
import os
import threading
import time

from flask import jsonify, request

from .config import app, WORK_DIR
from .helpers import _rm, err, probe, run, save_upload

# ---------------------------------------------------------------------------
# Image Editor: automatic cut-outs (rembg / GrabCut), all on this PC
# ---------------------------------------------------------------------------
_REMBG = {"session": None, "lock": threading.Lock(), "fine": None, "fine_failed": False}


def _still_mask(img):
    """Subject mask for ONE picture (Image Editor, templates), 0-255 at the picture's size. Better than the video one:
    1. the sharper model (isnet-general-use, 1024 px; a one-time 180 MB download) when it can be had, else the usual u2net;
    2. the model's soft, low-resolution edge is then snapped to the picture's real edges (a guided filter: where the picture
       has an edge near the mask's edge, the mask's edge moves onto it), so hair and shoulders are crisp instead of a halo.
    Call with _REMBG["lock"] held."""
    from .background import ai_providers
    import numpy as np
    from rembg import new_session, remove
    def make(name):
        try:
            return new_session(name, providers=ai_providers())
        except TypeError:                                   # older rembg: no providers argument
            return new_session(name)
    sess = None
    if _REMBG["fine"] is None and not _REMBG["fine_failed"]:
        try:
            _REMBG["fine"] = make("isnet-general-use")
        except Exception:
            _REMBG["fine_failed"] = True                      # offline / old rembg: the usual model does it
    sess = _REMBG["fine"]
    _REMBG["used"] = time.time()
    rgb = img.convert("RGB")
    m = None
    if sess is not None:
        try:
            m = remove(rgb, session=sess, only_mask=True)
        except Exception:
            _REMBG["fine"], _REMBG["fine_failed"] = None, True
    if m is None:
        if _REMBG["session"] is None:
            _REMBG["session"] = make("u2net")
        m = remove(rgb, session=_REMBG["session"], only_mask=True)
    a = np.array(m.convert("L").resize(img.size))
    try:
        import cv2
        g = cv2.cvtColor(np.array(rgb), cv2.COLOR_RGB2GRAY).astype(np.float32) / 255
        p_ = a.astype(np.float32) / 255
        r = max(2, int(max(img.size) / 220))
        box = lambda x: cv2.boxFilter(x, -1, (2 * r + 1, 2 * r + 1))
        mI, mp = box(g), box(p_)
        ka = (box(g * p_) - mI * mp) / (box(g * g) - mI * mI + 1e-4)
        q = np.clip(box(ka) * g + box(mp - ka * mI), 0, 1)
        q = np.clip((q - 0.08) / 0.84, 0, 1)
        unsure = cv2.dilate(((p_ > 0.04) & (p_ < 0.96)).astype(np.uint8), np.ones((2 * r + 1, 2 * r + 1), np.uint8)) > 0
        a = (np.where(unsure, q, p_) * 255 + 0.5).astype(np.uint8)       # (only the edge band changes; solid inside / outside stay as the model said)
    except Exception:
        pass
    return a


def _ai_model_error(e):
    """A readable reason for a failed automatic cut-out. Without the model on this PC yet and no internet, say so plainly."""
    txt = str(e)
    if not ai_model_ready() and _REMBG.get("fine") is None and any(w in txt.lower() for w in (
            "connection", "urlopen", "resolve", "timed out", "timeout", "network", "http", "ssl", "max retries", "getaddrinfo")):
        return ("Kiru needs the internet once to download the cut-out model (about 180 MB). Connect to the internet and try "
                "again; after that it works offline.")
    return f"The automatic cut-out failed: {txt}"


def ai_model_ready():
    for _dp, _dn, files in os.walk(os.environ.get("U2NET_HOME", "")):
        if "isnet-general-use.onnx" in files or "u2net.onnx" in files:
            return True
    return False


def _data_url(img):
    import base64
    import io
    buf = io.BytesIO()
    img.save(buf, "PNG")
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode("ascii")


def _cutout_result(img, a, outline):
    """(mask, cut-out) data URLs for the Image Editor; outline = 1-3 px white sticker edge on the cut-out."""
    import numpy as np
    from PIL import Image, ImageFilter
    rgba = np.array(img)
    cut = rgba.copy()
    cut[:, :, 3] = a
    out = Image.fromarray(cut, "RGBA")
    if outline:
        try:
            import cv2
            k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * outline + 1, 2 * outline + 1))
            solid = np.where(a >= 96, 255, 0).astype(np.uint8)
            grown = cv2.GaussianBlur(cv2.dilate(solid, k), (3, 3), 0.6)
        except ImportError:
            grown = np.array(Image.fromarray(np.where(a >= 96, 255, 0).astype(np.uint8)).filter(ImageFilter.MaxFilter(2 * outline + 1)))
        under = np.zeros_like(rgba)
        under[:, :, :3] = 255
        under[:, :, 3] = grown
        out = Image.alpha_composite(Image.fromarray(under, "RGBA"), out)
    m = np.zeros_like(rgba)
    m[:, :, :3] = 255
    m[:, :, 3] = a
    return jsonify(mask=_data_url(Image.fromarray(m, "RGBA")), cutout=_data_url(out), outline=outline,
                   width=img.size[0], height=img.size[1])


@app.post("/api/img/decode")
def api_img_decode():
    """Image mode: a picture the browser can't open (TIFF, HEIC, ...) or a still from a video (MKV, HEVC, ProRes...)
    -> PNG (transparency kept)."""
    f = request.files.get("file")
    if not f or not f.filename:
        return err("No file received.")
    _uid, path = save_upload(f, WORK_DIR)
    out = path + ".png"
    try:
        try:                                            # plain pictures first: Pillow keeps 16-bit / alpha best
            from PIL import Image
            with Image.open(path) as im:
                if getattr(im, "n_frames", 1) == 1 or im.format in ("TIFF", "GIF", "WEBP", "PNG"):
                    im.seek(0)
                    im = im.convert("RGBA" if ("A" in im.getbands() or im.mode == "P") else "RGB")
                    return jsonify({"png": _data_url(im), "w": im.width, "h": im.height, "video": False, "t": 0})
        except Exception:
            pass
        info = probe(path)
        vs = [st for st in info.get("streams", []) if st.get("codec_type") == "video"]
        if not vs:
            raise RuntimeError("That file has no picture in it.")
        dur = float(info.get("format", {}).get("duration") or 0)
        fmt_name = info.get("format", {}).get("format_name", "")
        video = dur > 0.2 and not fmt_name.endswith("_pipe") and fmt_name != "image2"
        t = min(1.0, dur / 3) if video else 0.0
        for tt in (t, 0.0):
            r = run(["ffmpeg", "-v", "error", "-y", "-ss", f"{tt:.3f}", "-i", path, "-map", "0:v:0", "-frames:v", "1",
                     "-c:v", "png", "-f", "image2", out], timeout=120)
            if r.returncode == 0 and os.path.exists(out) and os.path.getsize(out) > 0:
                t = tt
                break
        else:
            raise RuntimeError((r.stderr or "FFmpeg could not read it.").strip()[-200:])
        from PIL import Image
        with Image.open(out) as im:
            im.load()
            return jsonify({"png": _data_url(im), "w": im.width, "h": im.height, "video": video, "t": round(t, 3)})
    except Exception as e:
        return err(str(e))
    finally:
        _rm(path)
        _rm(out)


@app.post("/api/img/grabcut")
def api_img_grabcut():
    """Image Editor 'Mark Object': a rough loop drawn around something -> OpenCV GrabCut snaps
    the exact outline (inside the loop = probably the object, outside = background)."""
    f = request.files.get("file")
    if not f:
        return err("No image.")
    try:
        pts = json.loads(request.form.get("poly") or "[]")
        outline = max(0, min(3, int(request.form.get("outline", 0) or 0)))
    except (ValueError, TypeError):
        return err("Bad mark.")
    if len(pts) < 3:
        return err("Draw a loop around the object.")
    try:
        import cv2
        import numpy as np
        from PIL import Image
    except ImportError:
        return err("OpenCV is not installed. Close the editor and double-click Start_Tool.bat again: it installs it.", 500)
    try:
        img = Image.open(f.stream).convert("RGBA")
    except Exception:
        return err("Could not read that picture.")
    rgba = np.array(img)
    H, W = rgba.shape[:2]
    k = min(1.0, 900.0 / max(H, W))                       # GrabCut on a smaller copy: fast, then scaled back up
    sw, sh = max(8, round(W * k)), max(8, round(H * k))
    small = cv2.resize(cv2.cvtColor(rgba[:, :, :3], cv2.COLOR_RGB2BGR), (sw, sh), interpolation=cv2.INTER_AREA)
    poly = np.array([[float(x) * k, float(y) * k] for x, y in pts], np.float32).round().astype(np.int32)
    mask = np.full((sh, sw), cv2.GC_BGD, np.uint8)
    cv2.fillPoly(mask, [poly], cv2.GC_PR_FGD)
    inside = int((mask == cv2.GC_PR_FGD).sum())
    if inside < 64:
        return err("That mark is too small - draw a loop around the whole object.")
    if inside > sw * sh * 0.97:
        cv2.rectangle(mask, (0, 0), (sw - 1, sh - 1), cv2.GC_BGD, 2)    # (loop covers everything: the border is background)
    band = max(2, round(min(sw, sh) / 150))
    cv2.polylines(mask, [poly], True, cv2.GC_PR_BGD, band)               # the loop itself: probably background
    bgd, fgd = np.zeros((1, 65), np.float64), np.zeros((1, 65), np.float64)
    try:
        cv2.grabCut(small, mask, None, bgd, fgd, 6, cv2.GC_INIT_WITH_MASK)
    except cv2.error as e:
        return err(f"Could not separate the object: {e}", 500)
    m = np.where((mask == cv2.GC_FGD) | (mask == cv2.GC_PR_FGD), 255, 0).astype(np.uint8)
    m = cv2.morphologyEx(m, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8))
    n, lab, stats, _ = cv2.connectedComponentsWithStats(m, 8)              # drop specks: keep the big pieces
    if n > 2:
        keep = [i for i in range(1, n) if stats[i, cv2.CC_STAT_AREA] >= stats[1:, cv2.CC_STAT_AREA].max() * 0.08]
        m = np.where(np.isin(lab, keep), 255, 0).astype(np.uint8)
    if not m.any():
        return err("No object found inside that mark - try a slightly bigger loop.")
    m = cv2.resize(m, (W, H), interpolation=cv2.INTER_LINEAR)
    m = cv2.GaussianBlur(m, (3, 3), 0.8)                                  # soft anti-aliased edge
    a = np.minimum(m, rgba[:, :, 3])
    return _cutout_result(img, a, outline)


_REFINE_AI = {}          # md5 of the layer picture -> the subject mask (so every scribble doesn't re-run the model)


def _ai_subject_mask(img, key):
    """The rembg subject mask (0-255, full size) or None if the automatic cut-out isn't installed / downloaded."""
    if key in _REFINE_AI:
        return _REFINE_AI[key]
    try:
        from rembg import new_session, remove  # noqa: F401  (only checks that it is installed)
    except Exception:
        return None
    try:
        with _REMBG["lock"]:
            a = _still_mask(img)
    except Exception:
        return None
    if len(_REFINE_AI) > 6:
        _REFINE_AI.pop(next(iter(_REFINE_AI)))
    _REFINE_AI[key] = a
    return a


@app.post("/api/img/refine")
def api_img_refine():
    """Image Editor 'Refine Edge': green scribbles = keep (subject), red = remove (background), an optional box =
    the subject is somewhere inside. OpenCV GrabCut, seeded with the subject mask, snaps to the real edges;
    the model's soft edge (hair) is kept wherever GrabCut agrees with it."""
    import hashlib
    f = request.files.get("file")
    if not f:
        return err("No image.")
    try:
        strokes = json.loads(request.form.get("strokes") or "[]")
        box = json.loads(request.form.get("box") or "null")
        outline = max(0, min(3, int(request.form.get("outline", 0) or 0)))
        use_ai = request.form.get("ai", "1") != "0"
    except (ValueError, TypeError):
        return err("Bad scribbles.")
    if not strokes and not box:
        return err("Scribble green over what to keep, red over what to remove (or drag a box around the subject).")
    try:
        import cv2
        import numpy as np
        from PIL import Image
    except ImportError:
        return err("OpenCV is not installed. Close the editor and double-click Start_Tool.bat again: it installs it.", 500)
    raw = f.read()
    try:
        import io
        img = Image.open(io.BytesIO(raw)).convert("RGBA")
    except Exception:
        return err("Could not read that picture.")
    rgba = np.array(img)
    H, W = rgba.shape[:2]
    ai = _ai_subject_mask(img, hashlib.md5(raw).hexdigest()) if use_ai else None
    k = min(1.0, 900.0 / max(H, W))
    sw, sh = max(8, round(W * k)), max(8, round(H * k))
    small = cv2.resize(cv2.cvtColor(rgba[:, :, :3], cv2.COLOR_RGB2BGR), (sw, sh), interpolation=cv2.INTER_AREA)

    def paint(target, scale, kinds):
        """Draw the scribbles of the given kinds onto target (value per kind) at this scale."""
        for st in strokes:
            kind = st.get("kind")
            if kind not in kinds:
                continue
            pts = np.array([[float(x) * scale, float(y) * scale] for x, y in st.get("pts", [])], np.float32).round().astype(np.int32)
            r = max(1, int(round(float(st.get("r", 8)) * scale)))
            if len(pts) == 1:
                cv2.circle(target, tuple(int(v) for v in pts[0]), r, kinds[kind], -1)
            elif len(pts) > 1:
                cv2.polylines(target, [pts], False, kinds[kind], 2 * r + 1, lineType=cv2.LINE_8)
                for q in (pts[0], pts[-1]):
                    cv2.circle(target, tuple(int(v) for v in q), r, kinds[kind], -1)

    # 1. the starting guess: the subject mask as *probable* subject / background (GrabCut may overrule it)
    mask = np.full((sh, sw), cv2.GC_PR_BGD, np.uint8)
    allowed = np.zeros((sh, sw), np.uint8)                       # where the subject may be at all
    if ai is not None:
        a_s = cv2.resize(ai, (sw, sh), interpolation=cv2.INTER_AREA)
        mask[a_s >= 128] = cv2.GC_PR_FGD
        if (a_s >= 128).any():
            rr = max(4, round(min(sw, sh) * 0.08))
            allowed = cv2.dilate(np.uint8(a_s >= 128) * 255, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * rr + 1, 2 * rr + 1)))
    if box:
        x0, y0, x1, y1 = [float(v) * k for v in box]
        x0, x1 = sorted((max(0, x0), min(sw - 1, x1)))
        y0, y1 = sorted((max(0, y0), min(sh - 1, y1)))
        bm = np.zeros((sh, sw), np.uint8)
        cv2.rectangle(bm, (int(x0), int(y0)), (int(x1), int(y1)), 255, -1)
        if ai is None or not (mask == cv2.GC_PR_FGD).any():
            mask[bm > 0] = cv2.GC_PR_FGD
        allowed = bm                                             # a box is the hard limit: nothing outside it
    else:
        grow = np.zeros((sh, sw), np.uint8)
        paint(grow, k, {"fg": 255})
        if grow.any():
            rr = max(6, round(min(sw, sh) * 0.06))
            allowed = np.maximum(allowed, cv2.dilate(grow, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * rr + 1, 2 * rr + 1))))
            if ai is None:                                       # no model: the area around the green strokes may be subject
                ys, xs = np.nonzero(grow)
                pad = max(8, round(min(sw, sh) * 0.12))
                yy0, yy1, xx0, xx1 = max(0, ys.min() - pad), min(sh, ys.max() + pad), max(0, xs.min() - pad), min(sw, xs.max() + pad)
                allowed[yy0:yy1, xx0:xx1] = 255
    if allowed.any():
        mask[allowed == 0] = cv2.GC_BGD
    # 2. the scribbles are certain
    paint(mask, k, {"fg": int(cv2.GC_FGD), "bg": int(cv2.GC_BGD)})
    if not (mask == cv2.GC_FGD).any() and not (mask == cv2.GC_PR_FGD).any():
        return err("Nothing marked as the subject yet - scribble green over it or drag a box around it.")
    if not ((mask == cv2.GC_BGD) | (mask == cv2.GC_PR_BGD)).any():
        cv2.rectangle(mask, (0, 0), (sw - 1, sh - 1), cv2.GC_BGD, 1)
    bgd, fgd = np.zeros((1, 65), np.float64), np.zeros((1, 65), np.float64)
    try:
        cv2.grabCut(small, mask, None, bgd, fgd, 5, cv2.GC_INIT_WITH_MASK)
    except cv2.error as e:
        return err(f"Could not refine: {e}", 500)
    m = np.where((mask == cv2.GC_FGD) | (mask == cv2.GC_PR_FGD), 255, 0).astype(np.uint8)
    m = cv2.morphologyEx(m, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    # drop specks that no green scribble asked for
    n, lab, stats, _ = cv2.connectedComponentsWithStats(m, 8)
    if n > 2:
        green = np.zeros((sh, sw), np.uint8)
        paint(green, k, {"fg": 255})
        big = stats[1:, cv2.CC_STAT_AREA].max()
        keep = [i for i in range(1, n) if stats[i, cv2.CC_STAT_AREA] >= big * 0.03 or green[lab == i].any()]
        m = np.where(np.isin(lab, keep), 255, 0).astype(np.uint8)
    # 3. back to full size; keep the model's soft edge where it agrees, GrabCut's edge where it doesn't
    up = cv2.GaussianBlur(cv2.resize(m, (W, H), interpolation=cv2.INTER_LINEAR), (3, 3), 0.8)
    if ai is not None:
        hard = up >= 128
        agree = hard == (ai >= 128)
        a = np.where(agree, ai, up).astype(np.uint8)
        a = np.where(hard & (ai < 128), np.maximum(up, 0), a)
    else:
        a = up
    # the scribbles win at full resolution too (exactly where you drew)
    full = np.full((H, W), 128, np.uint8)
    paint(full, 1.0, {"fg": 255, "bg": 0})
    a = np.where(full == 255, 255, np.where(full == 0, 0, a)).astype(np.uint8)
    if not (a >= 128).any():
        return err("Everything ended up as background - add a green scribble over the subject.")
    a = np.minimum(a, rgba[:, :, 3])
    res = _cutout_result(img, a, outline)
    return res


@app.post("/api/img/manga_cut")
def api_img_manga_cut():
    """Image Editor: Manga Cutout. A manga panel -> its foreground figure and the panel behind it, with OpenCV only (no model
    model): the part of the page where the drawing is densest gives a first guess, GrabCut snaps that guess to the lines,
    and the hole the figure leaves is painted in so the background can move behind it."""
    f = request.files.get("file")
    if not f:
        return err("No image.")
    try:
        import cv2
        import numpy as np
        from PIL import Image
    except ImportError:
        return err("OpenCV / Pillow are not installed. Close Kiru and start it again with Start_Tool.bat: it installs them.", 500)
    try:
        im = Image.open(f.stream).convert("RGBA")
    except Exception:
        return err("That picture could not be read.")
    rgba = np.array(im)
    rgb, alpha0 = np.ascontiguousarray(rgba[:, :, :3]), rgba[:, :, 3]
    H, W = rgb.shape[:2]
    k = min(1.0, 640 / max(W, H))
    small = cv2.resize(rgb, (max(16, round(W * k)), max(16, round(H * k))), interpolation=cv2.INTER_AREA)
    h, w = small.shape[:2]
    g = cv2.cvtColor(small, cv2.COLOR_RGB2GRAY)
    edge = cv2.magnitude(cv2.Sobel(g, cv2.CV_32F, 1, 0), cv2.Sobel(g, cv2.CV_32F, 0, 1))
    dens = cv2.GaussianBlur(edge, (0, 0), max(3.0, w / 40))
    dens /= float(dens.max()) + 1e-6
    yy, xx = np.mgrid[0:h, 0:w]
    centre = np.exp(-(((xx - w / 2) / (0.45 * w)) ** 2 + ((yy - h * 0.55) / (0.5 * h)) ** 2))      # a figure is rarely pressed into a corner
    sal = dens * (0.4 + 0.6 * centre)
    thr = max(0.18, cv2.threshold((sal * 255).astype(np.uint8), 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)[0] / 255)
    blob = cv2.morphologyEx((sal > thr).astype(np.uint8), cv2.MORPH_CLOSE, np.ones((9, 9), np.uint8))
    n, lab, stats, _ = cv2.connectedComponentsWithStats(blob)
    if n <= 1:
        return err("Kiru could not find a figure in this panel. Select it by hand (Selection Brush or Lasso) and use Copy to new layer.")
    core = (lab == 1 + int(np.argmax(stats[1:, cv2.CC_STAT_AREA]))).astype(np.uint8)
    mask = np.full((h, w), cv2.GC_PR_BGD, np.uint8)
    mask[cv2.dilate(core, np.ones((15, 15), np.uint8)) > 0] = cv2.GC_PR_FGD
    mask[cv2.erode(core, np.ones((11, 11), np.uint8)) > 0] = cv2.GC_FGD
    b = max(2, int(0.02 * min(w, h)))
    mask[:b] = mask[-b:] = cv2.GC_BGD
    mask[:, :b] = mask[:, -b:] = cv2.GC_BGD
    engine = "OpenCV GrabCut"
    try:
        cv2.grabCut(small, mask, None, np.zeros((1, 65), np.float64), np.zeros((1, 65), np.float64), 4, cv2.GC_INIT_WITH_MASK)
        fg = ((mask == cv2.GC_FGD) | (mask == cv2.GC_PR_FGD)).astype(np.uint8)
    except cv2.error:
        fg = np.zeros((h, w), np.uint8)
    fg = cv2.morphologyEx(fg, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    n2, lab2, st2, _ = cv2.connectedComponentsWithStats(fg)
    if n2 > 1:
        fg = (lab2 == 1 + int(np.argmax(st2[1:, cv2.CC_STAT_AREA]))).astype(np.uint8)
    cover = float(fg.mean())
    if cover < 0.02 or cover > 0.9:                       # GrabCut gave up (flat page, or it took everything): the dense area itself
        fg, engine = cv2.dilate(core, np.ones((7, 7), np.uint8)), "OpenCV threshold"
        cover = float(fg.mean())
    cnt, _ = cv2.findContours(fg, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    cv2.drawContours(fg, cnt, -1, 1, -1)                  # (holes inside the figure belong to it)
    a_full = cv2.GaussianBlur(cv2.resize(fg * 255, (W, H), interpolation=cv2.INTER_LINEAR), (0, 0), 1.2)
    character = np.dstack([rgb, np.minimum(a_full, alpha0)])
    hole = cv2.dilate(fg * 255, np.ones((9, 9), np.uint8))
    filled = cv2.resize(cv2.inpaint(small, hole, 5, cv2.INPAINT_TELEA), (W, H), interpolation=cv2.INTER_CUBIC)
    hm = (cv2.GaussianBlur(cv2.resize(hole, (W, H), interpolation=cv2.INTER_LINEAR), (0, 0), 3)[..., None] / 255.0)
    background = np.dstack([(rgb * (1 - hm) + filled * hm).astype(np.uint8), alpha0])
    return jsonify({"character": _data_url(Image.fromarray(character, "RGBA")), "background": _data_url(Image.fromarray(background, "RGBA")),
                    "cover": round(cover, 3), "engine": engine})


@app.post("/api/img/subject")
def api_img_subject():
    """Image Editor: 'Select Subject' / 'Cut out'. Returns the subject mask and the cut-out
    (optionally with a 1-3 px white outline). Runs fully on this PC."""
    from .fonts import _clean_cutout, _flat_ground, _unmix_edge
    f = request.files.get("file")
    if not f:
        return err("No image.")
    try:
        outline = max(0, min(3, int(request.form.get("outline", 0) or 0)))
    except ValueError:
        outline = 0
    try:
        import numpy as np
        from PIL import Image, ImageFilter
    except ImportError:
        return err("Pillow / numpy are not installed. Close the editor and double-click Start_Tool.bat again: it installs them.", 500)
    try:
        from rembg import new_session, remove  # noqa: F401  (only checks that it is installed)
    except Exception:
        return err("The automatic cut-out (rembg) is not installed. Close the editor and double-click Start_Tool.bat again: it installs it.", 500)
    try:
        img = Image.open(f.stream).convert("RGBA")
    except Exception:
        return err("Could not read that picture.")
    try:
        with _REMBG["lock"]:
            mask_a = _still_mask(img)          # the first time ever, this downloads the cut-out model (about 180 MB, once)
    except Exception as e:
        return err(_ai_model_error(e), 500)
    rgba = np.array(img)
    if request.form.get("clean") == "1":
        mask_a = _flat_ground(rgba, mask_a)
    a = np.minimum(mask_a, rgba[:, :, 3])    # keep any transparency the layer had
    if request.form.get("clean") == "1":      # Puppet: a crisp edge without the old background's halo
        try:
            a = _clean_cutout(rgba, a)
        except Exception:
            pass
    cut = rgba.copy()
    cut[:, :, 3] = a
    if request.form.get("clean") == "1":
        cut = _unmix_edge(cut, rgba)
    out = Image.fromarray(cut, "RGBA")
    if outline:
        try:
            import cv2
            k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * outline + 1, 2 * outline + 1))
            solid = np.where(a >= 96, 255, 0).astype(np.uint8)          # a crisp sticker edge, not the soft mask fringe
            grown = cv2.GaussianBlur(cv2.dilate(solid, k), (3, 3), 0.6)
        except ImportError:
            solid = Image.fromarray(np.where(a >= 96, 255, 0).astype(np.uint8))
            grown = np.array(solid.filter(ImageFilter.MaxFilter(2 * outline + 1)))
        under = np.zeros_like(rgba)
        under[:, :, :3] = 255
        under[:, :, 3] = grown
        out = Image.alpha_composite(Image.fromarray(under, "RGBA"), out)
    m = np.zeros_like(rgba)
    m[:, :, :3] = 255
    m[:, :, 3] = a
    return jsonify(mask=_data_url(Image.fromarray(m, "RGBA")), cutout=_data_url(out), outline=outline,
                   width=img.size[0], height=img.size[1])
