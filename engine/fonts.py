"""Fonts and picture templates."""

import json
import os
import re

from flask import jsonify, request, send_file

from .config import app, BASE_DIR
from .helpers import _fnum, err
from .cutouts import _ai_subject_mask

# ---------------------------------------------------------------------------
# Fonts + Image templates (Image Editor: "Create Template from Reference")
#   fonts/            free fonts Kiru downloaded for you (Google Fonts) - the page loads every file in here
#   font matching     the text cut out of the reference is compared with the same words drawn in every font on this PC
#   image template    a poster / graphic -> Background (text + subject painted out), Shapes, Subject spot, Text layers
# ---------------------------------------------------------------------------
FONT_DIR = os.path.join(BASE_DIR, "fonts")
_FONTS = {"scan": None}
# free Google Fonts by look - what Kiru offers when the right font is not on the PC
FONT_FAMILIES = {
    "condensed": ["Bebas Neue", "Anton", "Oswald", "League Gothic", "Fjalla One"],
    "bold-sans": ["Montserrat", "Poppins", "Archivo Black", "Rubik", "Inter"],
    "sans": ["Roboto", "Inter", "Open Sans", "Lato", "Nunito"],
    "serif": ["Playfair Display", "Merriweather", "Cinzel", "Abril Fatface", "Lora"],
    "slab": ["Rye", "Alfa Slab One", "Special Elite", "Roboto Slab", "Black Ops One"],
    "script": ["Pacifico", "Dancing Script", "Great Vibes", "Satisfy", "Kaushan Script"],
    "marker": ["Permanent Marker", "Bangers", "Luckiest Guy", "Caveat", "Creepster"],
    "tech": ["Orbitron", "Russo One", "Press Start 2P", "Staatliches", "Righteous"],
}
FONT_OK_EXT = (".ttf", ".otf", ".woff2", ".woff")


def font_scan():
    """Every font file Kiru can draw with: fonts/ first, then the system's. [{family, path, local(bool: in fonts/)}]"""
    if _FONTS["scan"] is not None:
        return _FONTS["scan"]
    from PIL import ImageFont
    dirs = [(FONT_DIR, True)]
    if os.name == "nt":
        dirs += [(os.path.join(os.environ.get("WINDIR", r"C:\Windows"), "Fonts"), False),
                 (os.path.join(os.environ.get("LOCALAPPDATA", ""), "Microsoft", "Windows", "Fonts"), False)]
    else:
        dirs += [(d, False) for d in ("/usr/share/fonts", "/usr/local/share/fonts", os.path.expanduser("~/.fonts"), "/Library/Fonts", "/System/Library/Fonts")]
    out, seen = [], set()
    for d, local in dirs:
        if not d or not os.path.isdir(d):
            continue
        for dp, _dn, files in os.walk(d):
            for fn in sorted(files):
                if not fn.lower().endswith((".ttf", ".otf")) or len(out) >= 4000:
                    continue
                pth = os.path.join(dp, fn)
                try:
                    fam, style = ImageFont.truetype(pth, 20).getname()
                except Exception:
                    continue
                key = (fam, style)
                if key in seen or re.search(r"unifont|symbol|math|emoji|dingbat|wingding|webding|marlett|icons|fallback", fam, re.I):
                    continue                                  # (not for words: symbol sets, and fonts that draw empty boxes)
                seen.add(key)
                out.append({"family": fam, "style": style, "path": pth, "local": local, "file": fn})
    _FONTS["scan"] = out
    return out


def font_features(mask):
    """Rough look of a piece of text (binary: True = ink): how heavy, how narrow, how slanted, how much the stroke width varies."""
    import cv2
    import numpy as np
    m = mask.astype(np.uint8)
    ys, xs = np.nonzero(m)
    if len(xs) < 30:
        return None
    m = m[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
    h, w = m.shape
    dist = cv2.distanceTransform(m, cv2.DIST_L2, 3)
    core = dist[dist > 0.5]
    stroke = float(np.percentile(core, 85)) * 2 if len(core) else 1.0
    cols = m.any(axis=0)
    letters = max(1, int(np.sum(cols[1:] & ~cols[:-1])) + int(cols[0]))
    d5 = cv2.distanceTransform(m, cv2.DIST_L2, 5)        # the middle line of every stroke: thick-and-thin (serif, script) or even (sans)?
    rid = d5[(d5 >= cv2.dilate(d5, np.ones((3, 3), np.uint8))) & (d5 > 1.2)]
    vary = float(np.percentile(rid, 90) / max(0.5, np.percentile(rid, 25))) if len(rid) > 12 else 1.0
    return {"weight": stroke / max(1.0, h), "letter_w": w / letters / max(1.0, h), "ink": float(m.mean()), "vary": vary,
            "contrast": float(np.std(core) / max(0.5, np.mean(core))) if len(core) else 0.0, "h": h, "w": w, "letters": letters}


def font_category(f, text):
    """Which family of looks a text belongs to (see FONT_FAMILIES)."""
    if not f:
        return "sans"
    caps = re.sub(r"[^A-Za-z]", "", text).isupper()
    nch = len(re.sub(r"\s", "", text.split("\n")[0]))
    if not caps and nch >= 4 and f["letters"] < nch * 0.6:
        return "script"                                   # the letters join up
    if f["letter_w"] < (0.58 if caps else 0.44) and f["weight"] > 0.1:
        return "condensed"
    if f.get("vary", 1.0) > 1.52:
        return "serif"
    if f["weight"] > 0.15:
        return "bold-sans"
    return "sans"


def font_match(mask, text, limit=260):
    """The font on this PC that draws `text` most like `mask` (binary ink, cropped): each font draws the words, both pictures are
    squeezed to the same box and compared pixel by pixel. -> [(score 0-1, family, style, local)] best first."""
    import numpy as np
    from PIL import Image, ImageDraw, ImageFont
    import cv2
    ys, xs = np.nonzero(mask)
    if len(xs) < 30 or not text.strip():
        return []
    ref = mask[ys.min():ys.max() + 1, xs.min():xs.max() + 1].astype(np.uint8)
    BW, BH = 240, max(16, min(120, int(round(240 * ref.shape[0] / max(1, ref.shape[1])))))
    ref_s = cv2.resize(ref * 255, (BW, BH), interpolation=cv2.INTER_AREA) > 96
    ar_ref = ref.shape[1] / max(1, ref.shape[0])
    line = text.split("\n")[0]
    res = []
    for fnt in font_scan()[:limit]:
        try:
            F = ImageFont.truetype(fnt["path"], 64)
            x0, y0, x1, y1 = F.getbbox(line)
            if x1 - x0 < 8 or y1 - y0 < 8:
                continue
            im = Image.new("L", (x1 - x0 + 8, y1 - y0 + 8), 0)
            ImageDraw.Draw(im).text((4 - x0, 4 - y0), line, font=F, fill=255)
            a = np.array(im) > 96
            ys2, xs2 = np.nonzero(a)
            if len(xs2) < 20:
                continue
            a = a[ys2.min():ys2.max() + 1, xs2.min():xs2.max() + 1]
            ar = a.shape[1] / max(1, a.shape[0])
            cand = cv2.resize(a.astype(np.uint8) * 255, (BW, BH), interpolation=cv2.INTER_AREA) > 96
            iou = float((cand & ref_s).sum()) / max(1.0, float((cand | ref_s).sum()))
            shape = min(ar, ar_ref) / max(ar, ar_ref)          # how much it had to be squeezed to fit (a wide font is not a narrow one)
            res.append((round(iou * (0.55 + 0.45 * shape), 4), fnt["family"], fnt["style"], fnt["local"]))
        except Exception:
            continue
    res.sort(reverse=True)
    best, seen = [], set()
    for r in res:
        if r[1] not in seen:
            seen.add(r[1])
            best.append(r)
    return best[:6]


@app.get("/api/fonts")
def api_fonts():
    """The fonts in the fonts/ folder (the page loads each one), plus the names of the looks Kiru can fetch."""
    os.makedirs(FONT_DIR, exist_ok=True)
    out = []
    for fn in sorted(os.listdir(FONT_DIR)):
        if fn.lower().endswith(FONT_OK_EXT):
            fam = re.sub(r"[-_ ](Regular|Bold|Italic|var|\d{3})$", "", os.path.splitext(fn)[0]).replace("_", " ")
            out.append({"family": fam, "file": fn, "url": "/fonts/" + fn, "weight": "100 900" if "-var." in fn else "700" if re.search(r"(Bold|700|800|900)", fn) else "400"})
    return jsonify(fonts=out, families=FONT_FAMILIES, folder=FONT_DIR)


@app.get("/fonts/<path:fn>")
def api_font_file(fn):
    p = os.path.join(FONT_DIR, os.path.basename(fn))
    if not os.path.isfile(p) or not p.lower().endswith(FONT_OK_EXT):
        return err("Not found.", 404)
    return send_file(p, max_age=3600)


FONT_WEIGHTS = (("extralight", 200), ("ultralight", 200), ("semibold", 600), ("demibold", 600), ("extrabold", 800), ("ultrabold", 800),
                ("thin", 100), ("hairline", 100), ("light", 300), ("medium", 500), ("bold", 700), ("black", 900), ("heavy", 900), ("demi", 600))


def font_face(style):
    """A style name ("ExtraBold Italic") -> (weight 100-900, italic, plain: nothing else in the name, such as "Condensed")."""
    w = re.sub(r"[^a-z]", "", style.lower())
    italic = bool(re.search(r"italic|oblique", w))
    w = re.sub(r"italic|oblique|regular|normal|book|roman", "", w)
    for word, n in FONT_WEIGHTS:
        if word in w:
            return n, italic, w == word
    return 400, italic, not w


@app.get("/api/fonts/system")
def api_fonts_system():
    """The fonts installed on this PC, one entry per family: the regular style as `i`, and every weight and italic the family
    has as `faces` [[font number, weight, italic]], so bold text uses the font's own bold."""
    fams, faces = {}, {}
    for i, f in enumerate(font_scan()):
        if f["local"]:
            continue
        weight, italic, plain = font_face(f["style"])
        if plain:
            faces.setdefault(f["family"], {}).setdefault((weight, italic), i)
        cur = fams.get(f["family"])
        if cur is None or (f["style"].lower() in ("regular", "normal", "book", "roman") and cur[1].lower() not in ("regular", "normal", "book", "roman")):
            fams[f["family"]] = (i, f["style"])
    return jsonify(fonts=[{"family": k, "i": v[0],
                           "faces": [[i, w, int(it)] for (w, it), i in sorted(faces.get(k, {}).items())]} for k, v in sorted(fams.items(), key=lambda kv: kv[0].lower())])


@app.get("/api/fonts/sys/<int:i>")
def api_fonts_sys(i):
    lst = font_scan()
    if i < 0 or i >= len(lst) or lst[i]["local"]:
        return err("Not found.", 404)
    p = lst[i]["path"]
    if not os.path.isfile(p) or not p.lower().endswith(FONT_OK_EXT):
        return err("Not found.", 404)
    return send_file(p, max_age=86400)


def font_css_urls(css):
    """Google Fonts CSS -> [(weight, url)] of the latin faces (the last @font-face of each weight is the latin subset)."""
    out = {}
    for blk in re.findall(r"@font-face\s*{[^}]*}", css or ""):
        w = re.search(r"font-weight:\s*(\d+)", blk)
        u = re.search(r"url\((https://[^)]+)\)", blk)
        if u:
            out[int(w.group(1)) if w else 400] = u.group(1)
    return sorted(out.items())


@app.post("/api/fonts/install")
def api_font_install():
    """The one place Kiru goes on the internet for you: fetch a FREE Google Font (regular + bold) into fonts/.
    Only when you click Download. Nothing about your project is sent - just the font's name in the address."""
    import urllib.request
    import urllib.parse
    fam = re.sub(r"[^A-Za-z0-9 ]", "", str((request.get_json(force=True) or {}).get("family") or ""))[:48].strip()
    if not fam:
        return err("Which font?")
    os.makedirs(FONT_DIR, exist_ok=True)
    got = []
    try:
        for spec in (f"{fam}:wght@400;700", fam):
            url = "https://fonts.googleapis.com/css2?family=" + urllib.parse.quote(spec).replace("%3A", ":").replace("%40", "@").replace("%3B", ";") + "&display=swap"
            try:
                req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (Windows NT 6.1) Kiru"})     # (an old browser gets .ttf files)
                css = urllib.request.urlopen(req, timeout=20).read().decode("utf-8", "replace")
            except Exception as e:
                last = e
                continue
            for w, u in font_css_urls(css):
                ext = os.path.splitext(urllib.parse.urlparse(u).path)[1].lower() or ".ttf"
                if ext not in FONT_OK_EXT:
                    continue
                fn = f"{fam.replace(' ', '_')}-{w}{ext}"
                data = urllib.request.urlopen(urllib.request.Request(u, headers={"User-Agent": "Mozilla/5.0 Kiru"}), timeout=30).read()
                if len(data) > 2000:
                    with open(os.path.join(FONT_DIR, fn), "wb") as fh:
                        fh.write(data)
                    got.append(fn)
            if got:
                break
        if not got:                                      # second door: the same free fonts, from the Google Fonts project's files
            import json as _json
            slug = fam.replace(" ", "").lower()
            for lic in ("ofl", "apache", "ufl"):
                try:
                    lst = _json.loads(urllib.request.urlopen(urllib.request.Request(f"https://api.github.com/repos/google/fonts/contents/{lic}/{slug}", headers={"User-Agent": "Kiru"}), timeout=20).read().decode("utf-8"))
                except Exception as e:                    # (the list could not be read: try the usual file names)
                    last = e
                    camel = fam.replace(" ", "")
                    base = f"https://raw.githubusercontent.com/google/fonts/main/{lic}/{slug}/"
                    lst = [{"name": n_, "download_url": base + urllib.parse.quote(n_)} for n_ in (camel + "-Regular.ttf", camel + "-Bold.ttf", camel + "[wght].ttf")]
                ttf = [x for x in lst if isinstance(x, dict) and str(x.get("name", "")).lower().endswith((".ttf", ".otf")) and "italic" not in str(x.get("name", "")).lower()]
                pick = [x for x in ttf if re.search(r"-(Regular|Bold)\.", x["name"])] or ttf[:1]
                if len(lst) == 3 and "[wght]" in lst[2]["name"]:
                    pick = ttf
                for x in pick[:3]:
                    try:
                        data = urllib.request.urlopen(urllib.request.Request(x["download_url"], headers={"User-Agent": "Kiru"}), timeout=40).read()
                    except Exception as e:
                        last = e
                        continue
                    if "[wght]" in x["name"] and got:
                        continue                              # (already have the fixed weights)
                    if len(data) > 2000:
                        fn = f"{fam.replace(' ', '_')}-{'var' if '[wght]' in x['name'] else '700' if '-Bold.' in x['name'] else '400'}{os.path.splitext(x['name'])[1].lower()}"
                        with open(os.path.join(FONT_DIR, fn), "wb") as fh:
                            fh.write(data)
                        got.append(fn)
                if got:
                    break
        if not got:
            raise RuntimeError(f"Google Fonts could not be reached, or it has no free font called \"{fam}\" ({locals().get('last', 'no answer')})")
    except Exception as e:
        return err(f"Could not download {fam}: {e}. Check the internet connection, or put a .ttf / .otf into the fonts folder yourself.", 502)
    _FONTS["scan"] = None
    return jsonify(ok=True, family=fam, files=got, fonts=[{"family": fam, "file": fn, "url": "/fonts/" + fn, "weight": "100 900" if "-var." in fn else "700" if "-700" in fn else "400"} for fn in got])


@app.post("/api/img/separate")
def api_img_separate():
    """The Separate Layer brush: a rough line drawn INSIDE a shape (a paper scrap, a letter tile, a sticker) -> that shape as its own
    cut-out. The line's colours grow out to everything alike that touches it; GrabCut then snaps the edge. Runs on this PC."""
    f = request.files.get("file")
    if not f:
        return err("No image.")
    try:
        import cv2
        import numpy as np
        from PIL import Image
        pts = json.loads(request.form.get("pts") or "[]")
        rad = float(request.form.get("r") or 6)
        pil = Image.open(f.stream).convert("RGBA")
    except Exception:
        return err("Could not read that picture.")
    if len(pts) < 1:
        return err("Draw a line inside the shape.")
    rgba = np.array(pil)
    H, W = rgba.shape[:2]
    k = min(1.0, 900.0 / max(H, W))
    sw, sh = max(8, round(W * k)), max(8, round(H * k))
    small = cv2.resize(cv2.cvtColor(rgba[:, :, :3], cv2.COLOR_RGB2BGR), (sw, sh), interpolation=cv2.INTER_AREA)
    S = np.zeros((sh, sw), np.uint8)
    pp = np.array([[float(x) * k, float(y) * k] for x, y in pts], np.float32).round().astype(np.int32)
    r = max(2, int(round(rad * k)))
    if len(pp) == 1:
        cv2.circle(S, tuple(int(v) for v in pp[0]), r, 255, -1)
    else:
        cv2.polylines(S, [pp], False, 255, 2 * r + 1)
    if not S.any():
        return err("The line is outside the picture.")
    lab = cv2.cvtColor(cv2.bilateralFilter(small, 7, 40, 7), cv2.COLOR_BGR2LAB).astype(np.float32)
    seeds = lab[S > 0]
    kk = int(min(4, max(1, len(seeds) // 40)))
    if kk > 1:
        _, _lb, cen = cv2.kmeans(seeds, kk, None, (cv2.TERM_CRITERIA_EPS + cv2.TERM_CRITERIA_MAX_ITER, 10, 1.0), 2, cv2.KMEANS_PP_CENTERS)
    else:
        cen = seeds.mean(axis=0, keepdims=True)
    spread = float(np.mean(np.min(np.linalg.norm(seeds[:, None, :] - cen[None], axis=2), axis=1)))
    dist = np.min(np.linalg.norm(lab[:, :, None, :] - cen[None, None], axis=3), axis=2)
    edges = cv2.dilate(cv2.Canny(cv2.cvtColor(small, cv2.COLOR_BGR2GRAY), 50, 130), np.ones((2, 2), np.uint8)) > 0      # a clear edge is a wall the shape does not cross
    tol = min(24.0, 10 + 1.4 * spread)
    for _try in range(5):                                # a piece of a collage is a part of the picture: if it swallows a third of it, be stricter
        cand = ((dist < tol) & ~edges).astype(np.uint8)
        cand = cv2.morphologyEx(cand, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
        cand[S > 0] = 1
        nl, lb = cv2.connectedComponents(cand, connectivity=4)
        grow = np.isin(lb, np.unique(lb[S > 0])) & (cand > 0)
        if grow.mean() <= 0.3:
            break
        tol *= 0.72
    grow = cv2.morphologyEx(grow.astype(np.uint8), cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8)) > 0
    ys, xs = np.nonzero(grow)
    mx, my = int((xs.max() - xs.min()) * 0.15 + 10), int((ys.max() - ys.min()) * 0.15 + 10)
    X0, X1, Y0, Y1 = max(0, xs.min() - mx), min(sw, xs.max() + mx), max(0, ys.min() - my), min(sh, ys.max() + my)
    mask = np.full((sh, sw), cv2.GC_BGD, np.uint8)
    mask[Y0:Y1, X0:X1] = cv2.GC_PR_BGD
    mask[grow] = cv2.GC_PR_FGD
    mask[S > 0] = cv2.GC_FGD
    fg = grow
    try:
        if 0.002 < grow.mean() < 0.9:
            bgd, fgd = np.zeros((1, 65), np.float64), np.zeros((1, 65), np.float64)
            cv2.grabCut(small, mask, None, bgd, fgd, 4, cv2.GC_INIT_WITH_MASK)
            g2 = ((mask == cv2.GC_FGD) | (mask == cv2.GC_PR_FGD)).astype(np.uint8)
            nl2, lb2 = cv2.connectedComponents(g2, connectivity=8)
            g2 = np.isin(lb2, np.unique(lb2[S > 0])) & (g2 > 0)
            if grow.sum() * 0.4 < g2.sum() < grow.sum() * 2.5:          # (GrabCut may tidy the edge, not change what the shape is)
                fg = g2
    except Exception:
        pass
    fg = cv2.morphologyEx(fg.astype(np.uint8), cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8))
    cnts, _h = cv2.findContours(fg, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)       # holes inside (print on the paper, letters on a tile) belong to the shape
    full = np.zeros((sh, sw), np.uint8)
    cv2.drawContours(full, cnts, -1, 255, -1)
    if full.sum() > 2.2 * 255 * max(1, int(fg.sum())):   # (unless "the holes" are most of it: then it is a ring round other things, keep it as found)
        full = fg * 255
    a = cv2.GaussianBlur(cv2.resize(full, (W, H), interpolation=cv2.INTER_LINEAR), (0, 0), max(0.8, 0.6 / k))
    a = np.clip((a.astype(np.float32) - 96) * (255 / 64), 0, 255).astype(np.uint8)
    a = np.minimum(a, rgba[:, :, 3])
    ys, xs = np.nonzero(a > 8)
    if len(xs) < 30:
        return err("No shape was found under that line. Draw a longer line well inside it.")
    x0, x1, y0, y1 = int(xs.min()), int(xs.max()) + 1, int(ys.min()), int(ys.max()) + 1
    cut = np.dstack([cv2.cvtColor(rgba[:, :, :3], cv2.COLOR_RGB2BGR), a])[y0:y1, x0:x1]
    return jsonify(png=_png_url(cut), x=x0, y=y0, w=x1 - x0, h=y1 - y0, share=round(float((a > 128).mean()), 4))


@app.post("/api/img/rematch")
def api_img_rematch():
    """Compare one line of a poster (its ink picture) with every font Kiru can draw with - again, after new fonts arrived."""
    import base64
    import cv2
    import numpy as np
    j = request.get_json(force=True) or {}
    try:
        raw = base64.b64decode(str(j.get("ink", "")).split(",", 1)[1])
        ink = cv2.imdecode(np.frombuffer(raw, np.uint8), cv2.IMREAD_GRAYSCALE) > 127
    except Exception:
        return err("Bad picture.")
    m = font_match(ink, str(j.get("text") or "")[:80])
    return jsonify(match=[{"score": m_[0], "family": m_[1], "style": m_[2], "local": m_[3]} for m_ in m])


@app.post("/api/img/inpaint")
def api_img_inpaint():
    """Paint something out of a picture (a logo, a word, a watermark): the masked area is filled in from what surrounds it."""
    f, m = request.files.get("file"), request.files.get("mask")
    if not f or not m:
        return err("No image.")
    try:
        import cv2
        import numpy as np
        from PIL import Image
        pil = Image.open(f.stream).convert("RGBA")
        mk = np.array(Image.open(m.stream).convert("RGBA").resize(pil.size))[:, :, 3]
    except Exception:
        return err("Could not read that picture.")
    rgba = np.array(pil)
    img = cv2.cvtColor(rgba[:, :, :3], cv2.COLOR_RGB2BGR)
    # Content-Aware Fill options (the defaults are the plain "Remove selection")
    method = cv2.INPAINT_NS if request.form.get("method") == "ns" else cv2.INPAINT_TELEA
    radius = int(_fnum(request.form.get("radius"), 6, 1, 30))
    grow = int(_fnum(request.form.get("expand"), 3, 0, 40))
    feather = _fnum(request.form.get("feather"), 2.0, 0, 20)
    hole = (mk > 40).astype(np.uint8) * 255
    if grow:
        hole = cv2.dilate(hole, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * grow + 1, 2 * grow + 1)))
    if not hole.any():
        return err("Nothing is selected.")
    H, W = hole.shape
    sc_ = min(1.0, 1400 / max(W, H))
    sm = cv2.resize(img, None, fx=sc_, fy=sc_, interpolation=cv2.INTER_AREA)
    hm = cv2.resize(hole, (sm.shape[1], sm.shape[0]), interpolation=cv2.INTER_NEAREST)
    fill = cv2.resize(cv2.inpaint(sm, (hm > 0).astype(np.uint8), max(1, round(radius * sc_)), method), (W, H), interpolation=cv2.INTER_CUBIC)
    soft = (cv2.GaussianBlur(hole, (0, 0), feather).astype(np.float32) if feather > 0 else hole.astype(np.float32))[..., None] / 255
    out = (img * (1 - soft) + fill * soft).astype(np.uint8)
    alpha = rgba[:, :, 3]
    if request.form.get("alpha") == "fill":          # Puppet's Cut: the see-through edge is filled in too (a hole inside the body closes, the outside stays clear)
        am = cv2.resize(alpha, (sm.shape[1], sm.shape[0]), interpolation=cv2.INTER_AREA)
        af = cv2.resize(cv2.inpaint(am, (hm > 0).astype(np.uint8), max(1, round(radius * sc_)), method), (W, H), interpolation=cv2.INTER_CUBIC)
        af = np.where(af > 140, 255, np.where(af < 60, 0, af)).astype(np.float32)
        alpha = (alpha * (1 - soft[..., 0]) + af * soft[..., 0]).astype(np.uint8)
    return jsonify(png=_png_url(np.dstack([out, alpha])))


def _pup_cut(rgba, loop):
    import cv2
    import numpy as np
    """Cut a limb out of a flat picture. rgba: HxWx4 uint8, loop: HxW uint8 (255 inside the drawn loop).
    Returns piece rgba, rest rgba, joint (x, y) or None."""
    H, W = loop.shape
    a = rgba[:, :, 3]; op = a > 127; L = loop > 127
    lab = cv2.cvtColor(rgba[:, :, :3], cv2.COLOR_RGB2LAB).astype(np.float32)
    # flat shapes: the colours sorted into a small palette (a median first, so halftone dots and grain don't split shapes up)
    sm = cv2.medianBlur(rgba[:, :, :3], 5)
    lsm = cv2.cvtColor(sm, cv2.COLOR_RGB2LAB).astype(np.float32)
    pix = lsm[op]
    if len(pix) < 50:
        return None
    samp = pix[np.random.default_rng(1).choice(len(pix), min(len(pix), 40000), replace=False)]
    K = 12
    _, _, cen = cv2.kmeans(samp, K, None, (cv2.TERM_CRITERIA_EPS + cv2.TERM_CRITERIA_MAX_ITER, 30, 0.5), 2, cv2.KMEANS_PP_CENTERS)
    flat3 = lsm.reshape(-1, 3); q = np.empty(len(flat3), np.int64)
    for i0 in range(0, len(flat3), 262144):                 # in slices, so a big picture never needs gigabytes
        q[i0:i0 + 262144] = np.argmin(((flat3[i0:i0 + 262144, None, :] - cen[None]) ** 2).sum(-1), 1)
    q = q.reshape(H, W)
    lab_ = np.zeros((H, W), np.int32); n = 1
    for k in range(K):
        nk, ck = cv2.connectedComponents((op & (q == k)).astype(np.uint8), connectivity=4)
        m = ck > 0; lab_[m] = ck[m] + n - 1; n += nk - 1
    ring0 = L & ~(cv2.erode(L.astype(np.uint8), np.ones((5, 5), np.uint8)) > 0)
    if ring0.any() and op[L].mean() > 0.95:
        qr = np.bincount(q[ring0 & op], minlength=K); kb = int(np.argmax(qr)); base = cen[kb]; near = np.sqrt(((cen - base) ** 2).sum(1)) < 9
        if qr[near].sum() > 0.5 * qr.sum():
            tt0 = np.bincount(lab_.ravel(), minlength=n); in0 = np.bincount(lab_[L].ravel(), minlength=n); alien = (in0 < 0.5 * tt0) & (tt0 > 12); alien[0] = False      # (hair that reaches into the loop stays)
            dl = np.sqrt(((lab - np.median(lab[ring0 & near[q]], axis=0)) ** 2).sum(-1)); Lw = cv2.dilate(L.astype(np.uint8), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * int(0.01 * max(H, W)) + 1,) * 2)) > 0      # (a loop drawn a little tight)
            pc1 = Lw & op & (dl > max(6.0, 3 * float(np.median(dl[ring0 & near[q]])))) & ~alien[lab_]
            pc1 = cv2.morphologyEx(pc1.astype(np.uint8), cv2.MORPH_CLOSE, np.ones((3, 3), np.uint8)) > 0
            nf, lf, sf, _ = cv2.connectedComponentsWithStats(pc1.astype(np.uint8), connectivity=8)
            if nf > 1:
                okf = sf[:, cv2.CC_STAT_AREA] > 0.04 * sf[1:, cv2.CC_STAT_AREA].max(); okf[0] = False; pc1 = okf[lf]
                ff = cv2.copyMakeBorder(pc1.astype(np.uint8) * 255, 1, 1, 1, 1, cv2.BORDER_CONSTANT, value=0); cv2.floodFill(ff, np.zeros((H + 4, W + 4), np.uint8), (0, 0), 128); pc1 = (ff[1:-1, 1:-1] != 128) & op      # the white of the eye, enclosed by its lines
            fy, fx = np.nonzero(pc1); oy, ox = np.nonzero(op)
            if 20 < pc1.sum() < 0.9 * (L & op).sum() and np.hypot(np.ptp(fx), np.ptp(fy)) < 0.16 * np.hypot(np.ptp(ox), np.ptp(oy)):      # (small ones: an arm lying over the body is no eye)
                soft = cv2.GaussianBlur(pc1.astype(np.float32), (0, 0), 0.7)
                al_ = cv2.dilate(alien[lab_].astype(np.uint8), np.ones((3, 3), np.uint8)) > 0; g = op & (cv2.dilate(pc1.astype(np.uint8), np.ones((9, 9), np.uint8)) > 0); g |= op & Lw & (dl > 5) & ~al_
                okp = op & ~g & ((dl <= 6) | alien[lab_]); _, ix = cv2.distanceTransformWithLabels((~okp).astype(np.uint8), cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL)
                yy, xx = np.nonzero(okp); lt = np.zeros((ix.max() + 1, 3), np.uint8); lt[ix[yy, xx]] = sm[yy, xx]; out = rgba.copy(); fl_ = cv2.medianBlur(lt[ix], 5); out[g, :3] = fl_[g]
                pc = rgba.copy(); pc[:, :, 3] = (np.clip(soft, 0, 1) * a).astype(np.uint8); pc[pc[:, :, 3] == 0] = 0; ys, xs = np.nonzero(pc1)
                return pc, out, (float(xs.min() + xs.max()) / 2, float(ys.min() + ys.max()) / 2), None
    small = np.bincount(lab_.ravel(), minlength=n) < 12
    small[0] = False; lab_[small[lab_]] = 0                 # crumbs count as edge pixels
    gx = cv2.Sobel(lsm[:, :, 0], cv2.CV_32F, 1, 0, ksize=3); gy = cv2.Sobel(lsm[:, :, 0], cv2.CV_32F, 0, 1, ksize=3)
    edge = (np.abs(gx) + np.abs(gy)) > 60
    tot = np.bincount(lab_.ravel(), minlength=n); ins = np.bincount(lab_[L].ravel(), minlength=n)
    frac = ins / np.maximum(tot, 1); loopop0 = max(1, int((L & op).sum()))
    take = (tot >= 12) & ((frac > 0.9) | ((frac > 0.55) & (ins > 0.04 * loopop0))); take[0] = False      # small bits the loop cuts through stay where they are
    loopop0 = max(1, int((L & op).sum()))
    tk1 = take.copy()
    per = L & ~cv2.erode(L.astype(np.uint8), np.ones((3, 3), np.uint8)).astype(bool)
    pin = np.bincount(lab_[per].ravel(), minlength=n) / max(1, int(per.sum()))
    take |= (ins > 0.25 * loopop0) & (pin < 0.35); take[0] = False            # a big part of what the loop holds is part of the piece, even if that shape carries on outside
    # shapes in the piece's own colours also stay with it inside the loop (a sleeve the same colour as the coat behind it: the loop decides);
    # shapes in other colours that mostly lie outside are what the limb lay on top of, and are left behind
    cl = np.zeros(n, np.int64)
    ys_, xs_ = np.nonzero(lab_ > 0); cl[lab_[ys_, xs_]] = q[ys_, xs_]
    wt = np.bincount(cl[tk1], weights=ins[tk1], minlength=K); core = (wt > 0.1 * max(1, wt.sum())) & (cen[:, 0] > 70)   # (not the ink: lines are everywhere)
    take |= core[cl] & (ins > 0); take[0] = False
    if core.any():                                              # shading of the limb's own colours (a darker skin tone) that the loop cuts through goes with it too
        dmin = np.sqrt(((cen[:, None, :] - cen[None, core, :]) ** 2).sum(-1)).min(1)
        take |= (dmin[cl] < 45) & (cen[cl][:, 0] > 70) & (frac > 0.25); take[0] = False
    p0 = take[lab_] & L
    loopop = (L & op).sum()
    if loopop < 20:
        return None
    if p0.sum() < 0.12 * loopop:                       # no clear shapes inside: take the whole loop
        piece = L & op
    else:
        keep0 = op & ~p0 & (lab_ > 0) & ~take[lab_]
        dp = cv2.distanceTransform((~p0).astype(np.uint8), cv2.DIST_L2, 3)
        dk = cv2.distanceTransform((~keep0).astype(np.uint8), cv2.DIST_L2, 3)
        rest_in = L & op & ~p0
        piece = p0 | (rest_in & (lab_ == 0) & (dp <= dk))            # the soft edge pixels go to the nearer shape
        w = max(2.0, 0.006 * max(H, W))                                 # the outline round it comes along
        dark = lab[:, :, 0] < 0.55 * max(30.0, float(np.median(lab[:, :, 0][piece])))
        piece |= rest_in & (((dp <= w * 1.2) & dark) | ((dp <= 1.5) & edge))
        piece = cv2.morphologyEx(piece.astype(np.uint8), cv2.MORPH_CLOSE, np.ones((3, 3), np.uint8)) > 0
        piece &= L & op
        # dark clothes, soft shading: the limb and what it hangs on share their colours, so the shapes say little and the limb comes out torn.
        # When a good part of what lies well inside the loop was left behind although it has the limb's own colours, the drawn line decides.
        deep = (cv2.distanceTransform(cv2.copyMakeBorder(L.astype(np.uint8), 1, 1, 1, 1, cv2.BORDER_CONSTANT, value=0), cv2.DIST_L2, 3)[1:-1, 1:-1] > max(2.0, 0.004 * max(H, W))) & op
        miss = deep & ~piece
        if piece.any():
            pc_, pn_ = np.unique(q[piece], return_counts=True); own = pc_[pn_ > 0.08 * pn_.sum()]
            dd = np.sqrt(((cen[:, None, :] - cen[None, own, :]) ** 2).sum(-1)).min(1) if len(own) else np.full(K, 1e9)
            over = take[lab_] & ~L & op & (frac[lab_] > 0.75)              # (and the same when it would drag a good part of the parent along)
            if (miss & (dd[q] < 16)).sum() > 0.03 * loopop or over.sum() > 0.04 * loopop:
                p0 = np.zeros_like(p0); piece = L & op
                nP, lP, sP, _ = cv2.connectedComponentsWithStats(piece.astype(np.uint8), connectivity=8)      # (no crumbs of a neighbour the loop grazed)
                if nP > 2:
                    okp = sP[:, cv2.CC_STAT_AREA] > 0.04 * sP[1:, cv2.CC_STAT_AREA].max(); okp[0] = False; piece = okp[lP]
    # the joint: the middle of where the piece was cut off (piece pixels on the loop's edge that still touch the picture outside)
    ring = cv2.dilate(L.astype(np.uint8), np.ones((5, 5), np.uint8)) > 0
    outside = op & ~L
    cutl = piece & cv2.dilate(outside.astype(np.uint8), np.ones((5, 5), np.uint8)).astype(bool) & ring & ~cv2.erode(L.astype(np.uint8), np.ones((7, 7), np.uint8)).astype(bool)
    joint = None; r = 0; cutk = cutl
    if cutl.sum() >= 4:
        nn, cl, st, cen = cv2.connectedComponentsWithStats(cv2.dilate(cutl.astype(np.uint8), np.ones((5, 5), np.uint8)), connectivity=8)
        # several places where the loop crosses the drawing: the joint is the one that leads to the main body
        nb, bl, bst, _ = cv2.connectedComponentsWithStats(outside.astype(np.uint8), connectivity=8)
        if nb > 1:
            mb = 1 + int(np.argmax(bst[1:, cv2.CC_STAT_AREA])); mainb = cv2.dilate((bl == mb).astype(np.uint8), np.ones((5, 5), np.uint8)).astype(bool)
            score = [((cutl & (cl == i) & mainb).sum(), st[i, cv2.CC_STAT_AREA]) for i in range(1, nn)]
            k = 1 + max(range(nn - 1), key=lambda i: score[i])
        else:
            k = 1 + int(np.argmax(st[1:, cv2.CC_STAT_AREA]))
        cutk = cutl & (cl == k); ys, xs = np.nonzero(cutk)
        if len(xs):
            joint = (float(xs.mean()), float(ys.mean()))
            r = 0.5 * float(max(np.hypot(xs - joint[0], ys - joint[1]).max() * 2, 6))
    # an arm hanging down the side of a coat is cut along its whole length: the middle of that line is its elbow, not its joint. The joint is the
    # end of the limb where the line begins (the hand is free, the shoulder is not).
    if joint is not None and cutk.sum() >= 4:
        ys, xs = np.nonzero(piece); mu = np.array([xs.mean(), ys.mean()]); ev_, vec = np.linalg.eigh(np.cov(np.stack([xs - mu[0], ys - mu[1]])))
        ax_ = vec[:, 1]; tt = (xs - mu[0]) * ax_[0] + (ys - mu[1]) * ax_[1]; e0, e1 = np.percentile(tt, (0.5, 99.5)); ln = max(1.0, e1 - e0)
        cy_, cx_ = np.nonzero(cutl); ct = (cx_ - mu[0]) * ax_[0] + (cy_ - mu[1]) * ax_[1]; c0, c1 = np.percentile(ct, (2, 98))
        wd = 2 * float(np.percentile(cv2.distanceTransform(piece.astype(np.uint8), cv2.DIST_L2, 3)[piece], 90))
        if ln > 2.2 * wd and (c1 - c0) > 0.35 * ln and (c1 - c0) > 1.6 * wd:
            lo = (c0 - e0) <= (e1 - c1)
            if abs((c0 - e0) - (e1 - c1)) < 0.18 * ln:          # touching at both ends (a hand on the trousers): limbs hang from their upper end
                lo = ax_[1] > 0
            sel_ = tt < e0 + 1.1 * wd if lo else tt > e1 - 1.1 * wd
            joint = (float(xs[sel_].mean()), float(ys[sel_].mean())); r = 0.55 * wd
            cutk = cutl & (((np.arange(W)[None, :] - joint[0]) ** 2 + (np.arange(H)[:, None] - joint[1]) ** 2) < (1.3 * wd) ** 2)
            if not cutk.any():
                cutk = cutl
    # a sliver of the same shape just past the loop (the loop drawn a little short) goes with it
    stub = take[lab_] & ~L & (frac[lab_] > 0.75) & bool(p0.any())
    if stub.any():
        stub = cv2.dilate(stub.astype(np.uint8), np.ones((3, 3), np.uint8)).astype(bool) & op & ~L
        dk2 = cv2.distanceTransform((~stub).astype(np.uint8), cv2.DIST_L2, 3)
        piece = piece | stub | (op & ~L & (dk2 <= max(2.0, 0.006 * max(H, W)) * 1.2) & (lab[:, :, 0] < 60))
    # what is left: the hole filled with the flat colours around it
    hole = piece.copy()
    if p0.sum() >= 0.12 * loopop:                       # the line that ran round the piece goes too (the fill redraws what was under it)
        wl = max(2.0, 0.006 * max(H, W)); dpc = cv2.distanceTransform((~piece).astype(np.uint8), cv2.DIST_L2, 3)
        dk_ = lab[:, :, 0] < 0.55 * max(30.0, float(np.median(lab[:, :, 0][piece])))
        g8 = cv2.cvtColor(rgba[:, :, :3], cv2.COLOR_RGB2GRAY)
        thin = cv2.morphologyEx(g8, cv2.MORPH_BLACKHAT, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (int(wl * 3) | 1, int(wl * 3) | 1))) > 25
        hole |= op & (dpc <= wl * 1.5) & (dk_ | edge) & ~(lab_ > 0) | (op & (dpc <= wl * 1.5) & L & (dk_ | edge)) | (op & (dpc <= wl * 2) & thin)
    hole = hole.astype(np.uint8) * 255
    out = rgba.copy()
    hole_d = cv2.dilate(hole, np.ones((3, 3), np.uint8))
    bgr = cv2.cvtColor(rgba[:, :, :3], cv2.COLOR_RGB2BGR)
    rad = int(max(3, 0.01 * max(H, W)))
    fill = cv2.inpaint(bgr, hole_d, rad, cv2.INPAINT_TELEA)
    # flat art: every hole pixel takes the colour of the nearest big flat shape (not of a thin line), so fills stay crisp and flat
    big = (lab_ > 0) & (tot[lab_] > 0.002 * H * W) & (hole_d == 0)
    brd = (cv2.dilate(hole_d, np.ones((5, 5), np.uint8)) > 0) & (hole_d == 0)           # only shapes with a real share of the hole's edge fill it
    cb = np.bincount(lab_[brd & big].ravel(), minlength=n)
    okc = cb >= 0.12 * max(1, cb.sum())
    lw_ = 0.011 * max(H, W)                              # the drawing's own outline is one long thin shape: it never fills anything as long as a real colour is there
    for k in np.nonzero(okc)[0]:
        m_k = lab_ == k
        if np.median(lab[:, :, 0][m_k]) < 70 and cv2.distanceTransform(cv2.copyMakeBorder(m_k.astype(np.uint8), 1, 1, 1, 1, cv2.BORDER_CONSTANT, value=0), cv2.DIST_L2, 3).max() < lw_ and okc.sum() > 1:
            okc[k] = False
    if not okc.any() or not (big & okc[lab_]).any():
        okc = cb >= 0.12 * max(1, cb.sum())
    big &= okc[lab_]
    if big.sum() > 50:
        src = np.where(big, 0, 255).astype(np.uint8)
        _, idx = cv2.distanceTransformWithLabels(src, cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL)
        ys, xs = np.nonzero(big); lut = np.zeros((idx.max() + 1,), np.int32)
        lut[idx[ys, xs]] = lab_[ys, xs]                     # nearest big shape ...
        cid = lut[idx]
        med = np.zeros((n, 3), np.uint8)                    # ... painted in that shape's own typical colour
        for k in np.unique(cid[hole_d > 0]):
            med[k] = np.median(bgr[lab_ == k], axis=0)
        vor = med[cid]
        hd_ = hole_d > 0
        fill = fill.copy(); fill[hd_] = cv2.medianBlur(vor, 5)[hd_]
    # what is behind the piece is only filled where the body closes round it (a notch or a hole no wider than the limb);
    # past the body's own edge (legs under a skirt) it stays see-through
    dtp = cv2.distanceTransform(piece.astype(np.uint8), cv2.DIST_L2, 3)
    pw = float(np.percentile(dtp[piece], 90)) if piece.any() else 2.0        # the limb's usual half-width (a spread hand doesn't count)
    rim_ = piece & ~(cv2.erode(piece.astype(np.uint8), np.ones((3, 3), np.uint8)) > 0); nb_ = cv2.dilate((op & ~piece).astype(np.uint8), np.ones((7, 7), np.uint8)) > 0
    over = float((rim_ & nb_).sum()) / max(1, int(rim_.sum()))              # how much of its outline lies against the body: an arm across the chest (a lot) or a leg under a skirt (little)
    kk = 2 * int(round((0.7 if over < 0.34 else 1.7) * pw)) + 1
    left = (op & ~piece).astype(np.uint8) * 255
    shut = lambda k_: cv2.morphologyEx(cv2.copyMakeBorder(left, k_, k_, k_, k_, cv2.BORDER_CONSTANT, value=0), cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k_, k_)))[k_:-k_, k_:-k_]
    closed = shut(kk)
    yp, xp = np.nonzero(piece); yo = np.nonzero(op.any(1))[0]; yb, xb = np.nonzero(left)
    if len(yp) and len(yb) and yp.max() > yo.max() - 0.06 * (yo.max() - yo.min()) and yp.mean() > yb.mean():
        closed = shut(2 * int(round(0.7 * pw)) + 1)          # a leg: it goes under the body, nothing is painted where it stood
    elif over >= 0.34:                      # a leg standing against the other leg has a lot of contact too, but only on one side: behind it there is nothing. Body has to be on both sides
        q4 = max(1, min(H, W) // 260); lq = (cv2.resize(left, (max(1, W // q4), max(1, H // q4)), interpolation=cv2.INTER_AREA) > 127).astype(np.uint8); R_ = max(3, int(round(3.4 * pw / q4))); votes = np.zeros(lq.shape, np.uint8)
        for t_ in range(8):
            c_, s_ = float(np.cos(np.pi * t_ / 8)), float(np.sin(np.pi * t_ / 8)); side = []
            for sg in (1, -1):
                ker = np.zeros((2 * R_ + 1, 2 * R_ + 1), np.uint8); cv2.line(ker, (R_, R_), (int(round(R_ + sg * c_ * R_)), int(round(R_ + sg * s_ * R_))), 1, 1); side.append(cv2.dilate(lq, ker, borderType=cv2.BORDER_CONSTANT, borderValue=0))
            votes += side[0] & side[1]
        both = cv2.resize(((votes >= 3) * 255).astype(np.uint8), (W, H), interpolation=cv2.INTER_LINEAR) > 127
        k7 = 2 * int(round(0.7 * pw)) + 1; k7_ = shut(k7)
        # round the shoulder or hip the body always goes on under the limb, so no gap opens when it turns (without a clear joint: the end of the limb nearest the body's middle)
        pm = np.array([xp.mean(), yp.mean()]); P_ = np.stack([xp - pm[0], yp - pm[1]], 1); ax_ = np.linalg.eigh(P_.T @ P_)[1][:, 1]; pr = P_ @ ax_; mb = np.array([xb.mean(), yb.mean()]) if len(xb) else pm
        ends = [pm + ax_ * np.percentile(pr, q_) for q_ in (12, 88)]; J_ = np.array(joint) if joint is not None else min(ends, key=lambda e_: np.hypot(*(e_ - mb))); yy_, xx_ = np.ogrid[:H, :W]
        both |= (xx_ - J_[0]) ** 2 + (yy_ - J_[1]) ** 2 < (1.25 * pw) ** 2
        closed = np.where(both | (left > 0), closed, k7_).astype(np.uint8)
    ff = cv2.copyMakeBorder(closed, 1, 1, 1, 1, cv2.BORDER_CONSTANT, value=0); msk = np.zeros((H + 4, W + 4), np.uint8)
    cv2.floodFill(ff, msk, (0, 0), 128); closed = np.where(ff[1:-1, 1:-1] == 128, 0, 255).astype(np.uint8)      # holes inside the body close up
    closed = cv2.morphologyEx(closed, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))       # no specks
    am = cv2.GaussianBlur(closed, (0, 0), 0.8)
    hd = hole_d > 0
    out[:, :, :3][hd] = cv2.cvtColor(fill, cv2.COLOR_BGR2RGB)[hd]
    # loose crumbs of outline left floating where the piece was are dropped
    ra_ = out[:, :, 3] > 127
    nI, lI, sI, _ = cv2.connectedComponentsWithStats(ra_.astype(np.uint8), connectivity=8)
    if nI > 2:
        bigI = sI[1:, cv2.CC_STAT_AREA].max(); near_p = cv2.dilate(piece.astype(np.uint8), np.ones((61, 61), np.uint8)).astype(bool)
        for i in range(1, nI):
            if sI[i, cv2.CC_STAT_AREA] < 0.02 * bigI and (near_p[lI == i].any() or sI[i, cv2.CC_STAT_AREA] < 0.002 * bigI):
                out[:, :, 3][lI == i] = 0
    pz = cv2.dilate(piece.astype(np.uint8), np.ones((3, 3), np.uint8)).astype(bool)
    out[:, :, 3][hd & pz] = am[hd & pz]
    fringe = (a > 0) & ~op & (cv2.distanceTransform((~piece).astype(np.uint8), cv2.DIST_L2, 3) < 4) & (closed < 128)
    out[:, :, 3][fringe] = 0                                  # the limb's own soft edge goes with it                  # only where the piece was can the outline of what is left change
    # last tidy: no specks or faint ghosts left floating round the body
    so = (out[:, :, 3] > 127).astype(np.uint8)
    nF, lF, sF, _ = cv2.connectedComponentsWithStats(so, connectivity=8)
    if nF > 2:
        bigF = sF[1:, cv2.CC_STAT_AREA].max(); small = np.zeros(nF, bool); small[1:] = sF[1:, cv2.CC_STAT_AREA] < 0.006 * bigF
        so[small[lF]] = 0; out[:, :, 3][small[lF]] = 0
    out[:, :, 3][~cv2.dilate(so, np.ones((5, 5), np.uint8)).astype(bool)] = 0
    # the piece, with a round end from the picture as it was, so the seam stays covered when it turns
    pa = np.zeros((H, W), np.float32); pa[piece] = 1
    if joint is not None and piece.any():
        r = min(r, 1.2 * float(np.percentile(cv2.distanceTransform(piece.astype(np.uint8), cv2.DIST_L2, 3)[piece], 90)))
    if joint is not None and r > 2:
        disc = np.zeros((H, W), np.uint8); cv2.circle(disc, (int(round(joint[0])), int(round(joint[1]))), int(round(r * 1.05)), 255, -1, cv2.LINE_AA)
        near = piece & (cv2.distanceTransform((~cutk).astype(np.uint8), cv2.DIST_L2, 3) < r * 0.8)
        qs, qc = np.unique(q[near], return_counts=True)
        same = np.isin(q, qs[qc > 0.12 * qc.sum()]) | (lab[:, :, 0] < 60)      # only the piece's own colours (and its line) carry on round the end
        cap = (disc.astype(np.float32) / 255) * op * (~L) * (~piece) * same
        pa = np.maximum(pa, cap)
    pa = np.maximum(pa, (fringe & cv2.dilate(piece.astype(np.uint8), np.ones((5, 5), np.uint8)).astype(bool)).astype(np.float32))
    pc = rgba.copy(); pc[:, :, 3] = (a.astype(np.float32) * pa).astype(np.uint8)
    pc[pa == 0] = 0
    nQ, lQ, sQ, _ = cv2.connectedComponentsWithStats((pc[:, :, 3] > 60).astype(np.uint8), connectivity=8)      # (no loose dots on the limb's picture either)
    if nQ > 2:
        dot = sQ[:, cv2.CC_STAT_AREA] < 0.012 * sQ[1:, cv2.CC_STAT_AREA].max(); dot[0] = False; pc[dot[lQ]] = 0
    # a hidden extension past the cut, in the limb's own colours, for limbs that go UNDER what they hang on (legs under a skirt):
    # when the body moves, the top of the leg is still there instead of a gap
    ext = None
    if joint is not None and piece.any():
        ys, xs = np.nonzero(piece); d = np.array([xs.mean() - joint[0], ys.mean() - joint[1]]); dn = np.hypot(*d)
        if dn > 1:
            d /= dn; pw2 = float(np.percentile(cv2.distanceTransform(piece.astype(np.uint8), cv2.DIST_L2, 3)[piece], 90))
            band = piece & (cv2.distanceTransform((~cutk).astype(np.uint8), cv2.DIST_L2, 3) < max(3.0, 0.5 * pw2))
            grow = band.copy().astype(np.uint8); E = int(max(6, 1.2 * pw2))
            for t in range(2, E + 1, 2):
                Mx = np.float32([[1, 0, -d[0] * t], [0, 1, -d[1] * t]])
                grow |= cv2.warpAffine(band.astype(np.uint8), Mx, (W, H), flags=cv2.INTER_NEAREST)
            extm = (grow > 0) & ~(pa > 0)
            if extm.any():
                _, idx = cv2.distanceTransformWithLabels((~piece).astype(np.uint8), cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL)
                py_, px_ = np.nonzero(piece); lutc = np.zeros((idx.max() + 1, 4), np.uint8); lutc[idx[py_, px_]] = rgba[py_, px_]
                ex = pc.copy(); fillc = lutc[idx]; ex[extm] = fillc[extm]; ex[extm, 3] = 255
                ext = ex
    pw_ = float(np.percentile(cv2.distanceTransform(piece.astype(np.uint8), cv2.DIST_L2, 3)[piece], 90)) if piece.any() else 2.0
    inp = np.bincount(lab_[piece].ravel(), minlength=n); odd = (inp > 0) & (inp < 0.4 * tot) & (inp < 0.06 * max(1, piece.sum())); odd[0] = False      # a strip of the skirt caught between the hand and the hip
    m = odd[lab_] & piece
    if m.any():
        m = cv2.dilate(m.astype(np.uint8), np.ones((3, 3), np.uint8)).astype(bool) & piece & (odd[lab_] | (lab_ == 0)); nO, lO, sO, _ = cv2.connectedComponentsWithStats(m.astype(np.uint8), connectivity=8)
        for i in range(1, nO):
            c = lO == i
            if cv2.distanceTransform(np.pad(c.astype(np.uint8), 1), cv2.DIST_L2, 3).max() < 0.35 * pw_ and (cv2.dilate(c.astype(np.uint8), np.ones((5, 5), np.uint8)).astype(bool) & op & ~piece).any():
                piece = piece & ~c; pc[c] = 0; out[c] = rgba[c]
                if ext is not None:
                    ext[c, 3] = 0
    return _pup_own(piece, *_pup_hinge(rgba, piece, pc, out, joint, ext))


def _pup_own(piece, pc, out, joint, ext):
    import cv2
    import numpy as np
    """The round end under a sleeve or a hem was copied from what lies there: where that is another colour, it gets the limb's."""
    core = cv2.erode(piece.astype(np.uint8), np.ones((5, 5), np.uint8)) > 0
    if core.sum() < 60 or joint is None:
        return pc, out, joint, ext
    ys, xs = np.nonzero(piece); dv = np.hypot(xs - joint[0], ys - joint[1]); pw = float(np.percentile(cv2.distanceTransform(piece.astype(np.uint8), cv2.DIST_L2, 3)[piece], 90))
    if np.percentile(dv, 98) < 4 * pw:                      # a head keeps its neck
        return pc, out, joint, ext
    _, idx = cv2.distanceTransformWithLabels((~core).astype(np.uint8), cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL); ys, xs = np.nonzero(core)
    for im in (pc, ext):
        if im is None:
            continue
        lut = np.zeros((idx.max() + 1, 3), np.uint8); lut[idx[ys, xs]] = im[ys, xs, :3]; near = cv2.medianBlur(lut[idx], 5)
        L1, L2 = (cv2.cvtColor(c, cv2.COLOR_RGB2LAB).astype(np.float32) for c in (im[:, :, :3].copy(), near)); m = (im[:, :, 3] > 0) & ~piece & (np.abs(L1 - L2).sum(-1) > 22)
        im[m, :3] = near[m]
    return pc, out, joint, ext


def _pup_hinge(rgba, piece, pc, out, joint, ext):
    import cv2
    import numpy as np
    """Clean joints for a cut limb. In the middle of a limb (elbow, knee) both halves get the same round end, like the hinge of a paper
    puppet: they stay joined however far they bend, and at rest nothing changes. At a shoulder or hip the limb's own end is rounded and the
    corners stay on the body. Slivers of outline left standing beside the hole go with the limb."""
    H, W = piece.shape; a0 = rgba[:, :, 3]; op = a0 > 127
    if joint is None or piece.sum() < 60:
        return pc, out, joint, ext
    for im in (pc, out):
        al = (im[:, :, 3] > 60).astype(np.uint8); hair = (al > 0) & ~(cv2.dilate(cv2.morphologyEx(al, cv2.MORPH_OPEN, np.ones((4, 4), np.uint8)), np.ones((5, 5), np.uint8)) > 0)
        im[:, :, 3][hair & (cv2.distanceTransform((~piece).astype(np.uint8), cv2.DIST_L2, 3) < 0.02 * max(H, W))] = 0
    dt = cv2.distanceTransform(piece.astype(np.uint8), cv2.DIST_L2, 5)
    pw = float(np.percentile(dt[piece], 90)); Y, X = np.mgrid[0:H, 0:W].astype(np.float32)
    # thin slivers along the hole
    so = (out[:, :, 3] > 127).astype(np.uint8); k = 2 * max(1, int(round(0.24 * pw))) + 1
    thin = (so > 0) & ~(cv2.dilate(cv2.morphologyEx(so, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k))), np.ones((3, 3), np.uint8)) > 0)
    by = cv2.distanceTransform((~piece).astype(np.uint8), cv2.DIST_L2, 3) < max(3.0, 0.25 * pw)
    nT, lT, sT, _ = cv2.connectedComponentsWithStats((thin & by).astype(np.uint8), connectivity=8)
    for i in range(1, nT):
        if sT[i, cv2.CC_STAT_AREA] < 0.06 * piece.sum():
            m = lT == i; back = m & op & (np.abs(out[:, :, :3].astype(int) - rgba[:, :, :3].astype(int)).sum(-1) < 12)
            out[m, 3] = 0; pc[back] = rgba[back]; piece = piece | back
    # which way the limb runs at the joint
    ys, xs = np.nonzero(piece); jx, jy = joint; dd = np.hypot(xs - jx, ys - jy); loc = dd < 4 * pw
    d = np.array([xs[loc].mean() - jx, ys[loc].mean() - jy]) if loc.any() else np.array([xs.mean() - jx, ys.mean() - jy]); dn = float(np.hypot(*d))
    if dn < 1:
        return pc, out, joint, ext
    d /= dn; nrm = np.array([-d[1], d[0]])

    def cross(mask, cx, cy, off):                        # the limb's width at a point: from its middle out to both edges
        o = [0.0, 0.0]
        for i, sg in enumerate((-1, 1)):
            t = 0.0
            while t < 6 * pw:
                x, y = int(round(cx + d[0] * off + nrm[0] * sg * t)), int(round(cy + d[1] * off + nrm[1] * sg * t))
                if not (0 <= x < W and 0 <= y < H) or not mask[y, x]:
                    break
                t += 0.5
            o[i] = t
        return o
    j0, d0, n0 = (jx, jy), d, nrm; mid = False
    for _ in range(3):                                      # settle on the middle of the limb: the cut's own middle is often off to one side
        here = cross(op, jx, jy, 0.15 * pw); wide = sum(here)
        if not 0.8 * pw < wide < 3.4 * pw:
            break
        sh = (here[1] - here[0]) / 2; jx += nrm[0] * sh; jy += nrm[1] * sh
        dd = np.hypot(xs - jx, ys - jy); loc = (dd < 4 * pw) & (dd > 0.5 * pw)
        if not loc.any():
            break
        d = np.array([xs[loc].mean() - jx, ys[loc].mean() - jy]); dn = float(np.hypot(*d))
        if dn < 1:
            break
        d /= dn; nrm = np.array([-d[1], d[0]])
    else:
        here = cross(op, jx, jy, 0); wide = sum(here); wb = np.median([sum(cross(op, jx, jy, -f * pw)) for f in (0.7, 1.1, 1.5)])
        mid = 0.8 * pw < wide < 3.2 * pw and 0.7 * pw < wb < 1.5 * wide                  # as wide before the joint as at it: the middle of a limb
    if mid:
        tl = (xs - jx) * d[0] + (ys - jy) * d[1]; mid = np.percentile(tl, 98) > 1.7 * wide
    if mid:
        S = (X - jx) * d[0] + (Y - jy) * d[1]; lat = np.abs((X - jx) * nrm[0] + (Y - jy) * nrm[1]); st = op & (lat < 0.35 * wide); lc = cv2.cvtColor(rgba[:, :, :3], cv2.COLOR_RGB2LAB).astype(np.float32)
        up, dn_ = st & (S < -0.25 * wide) & (S > -0.8 * wide), st & (S > 0.25 * wide) & (S < 0.8 * wide)
        mid = up.sum() > 20 and dn_.sum() > 20 and piece[up].mean() < 0.35 and piece[dn_].mean() > 0.65 and float(np.abs(np.median(lc[up], 0) - np.median(lc[dn_], 0)).sum()) < 26
    if not mid:
        (jx, jy), d, nrm = j0, d0, n0
    else:
        jx += nrm[0] * (here[1] - here[0]) / 2; jy += nrm[1] * (here[1] - here[0]) / 2; R = wide / 2 + 0.5
        S = (X - jx) * d[0] + (Y - jy) * d[1]; D = np.hypot(X - jx, Y - jy); disc = np.clip(R - D + 0.5, 0, 1)
        lat = np.abs((X - jx) * nrm[0] + (Y - jy) * nrm[1]); zone = (lat < 1.6 * R) & (np.abs(S) < 2.2 * R)
        ca = pc[:, :, 3].astype(np.float32) / 255; pa = out[:, :, 3].astype(np.float32) / 255; full = a0.astype(np.float32) / 255
        ca = np.where(zone, np.where(S >= 0, full, full * disc), ca); pa = np.where(zone, np.where(S <= 0, full, full * disc), pa)
        pc[:, :, 3] = (ca * 255).astype(np.uint8); pc[zone, :3] = rgba[zone, :3]; out[zone, :3] = rgba[zone, :3]; out[:, :, 3] = (pa * 255).astype(np.uint8)
        for im, keep_far in ((pc, True), (out, False)):                       # nothing loose left over on either side
            nC, lC, sC, _ = cv2.connectedComponentsWithStats((im[:, :, 3] > 40).astype(np.uint8), connectivity=8)
            if nC > 2:
                bad = sC[:, cv2.CC_STAT_AREA] < 0.03 * sC[1:, cv2.CC_STAT_AREA].max(); bad[0] = False; im[:, :, 3][bad[lC]] = 0
        return pc, out, (float(jx), float(jy)), pc.copy()
    # shoulder or hip: round the limb's end, the corners go back to the body
    tl = (xs - jx) * d[0] + (ys - jy) * d[1]
    if np.percentile(tl, 98) - np.percentile(tl, 2) < 4 * pw:                 # a head, a tail, a hat: no limb, stays as it was cut
        return pc, out, joint, ext
    inn = cross(piece, jx, jy, 0.6 * pw); R = max(0.9 * pw, min(1.5 * pw, sum(inn) / 2)) + 1
    top = dt[min(H - 1, max(0, int(round(jy)))), min(W - 1, max(0, int(round(jx))))] > 0.4 * pw
    cutp = piece & (cv2.dilate((op & ~piece).astype(np.uint8), np.ones((5, 5), np.uint8)) > 0)
    if cutp.sum() > 5:
        cy, cx = np.nonzero(cutp); cs = (cx - jx) * d[0] + (cy - jy) * d[1]; cl_ = (cx - jx) * nrm[0] + (cy - jy) * nrm[1]
        t0 = cs < np.percentile(cs, 4) + 0.9 * pw; cs = cs[t0]; w_ = float(np.ptp(np.percentile(cl_[t0], (3, 97))))
        if top and w_ > 0.72 * sum(inn):                    # cut straight across (a leg under a hem): the joint belongs on that line
            m_ = float(np.median(cs)); jx += d[0] * m_; jy += d[1] * m_; joint = (float(jx), float(jy)); top = False; inn = cross(piece, jx, jy, 0.6 * pw)
    if not top and sum(inn) > pw:                          # a hip: the joint goes to the middle of the limb
        jx += nrm[0] * (inn[1] - inn[0]) / 2; jy += nrm[1] * (inn[1] - inn[0]) / 2; R = sum(inn) / 2 + 1; joint = (float(jx), float(jy))
    S = (X - jx) * d[0] + (Y - jy) * d[1]; D = np.hypot(X - jx, Y - jy)
    corner = (pc[:, :, 3] > 0) & (S < 0) & (D > R)
    if top:                                  # a shoulder: the body keeps a ball of the same size under the limb's round end, so lifting it leaves no bite
        ball = op & (D <= R - 1) & piece; add = (corner | ball) & op; bod = (out[:, :, 3] > 127)
        kc = 2 * int(round(0.5 * pw)) + 1; add |= (cv2.morphologyEx((bod | add).astype(np.uint8), cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (kc, kc))) > 0) & op & ~bod & (D < 1.8 * R)
        k = 2 * max(1, int(round(0.18 * pw))) + 1; al = cv2.morphologyEx((bod | add).astype(np.uint8), cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k))) > 0
        spike = (bod | add) & ~al & (D < 2.5 * R); add &= ~spike
        out[add] = rgba[add]; gone = spike & bod & op; out[spike, 3] = 0; pc[gone] = rgba[gone]; pc[corner & add, 3] = 0
        nC, lC, sC, _ = cv2.connectedComponentsWithStats((pc[:, :, 3] > 40).astype(np.uint8), connectivity=8)
        if nC > 2:
            bad = sC[:, cv2.CC_STAT_AREA] < 0.03 * sC[1:, cv2.CC_STAT_AREA].max(); bad[0] = False; pc[:, :, 3][bad[lC]] = 0
    if ext is not None:                                    # the hidden end under a skirt or a jacket is round as well, and in one piece
        Re = max(R, 1.2 * pw); hid = (S < 0) & (D <= Re) & ((ext[:, :, 3] > 0) | (D <= R)); solid = pc[:, :, 3] > 250
        _, idx = cv2.distanceTransformWithLabels((~solid).astype(np.uint8), cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL)
        py_, px_ = np.nonzero(solid); lut = np.zeros((idx.max() + 1, 3), np.uint8); lut[idx[py_, px_]] = pc[py_, px_, :3]
        ex = pc.copy(); m = hid & ~solid; ex[m, :3] = lut[idx][m]; ex[hid, 3] = np.maximum(pc[hid, 3], (np.clip(Re - D[hid] + 0.5, 0, 1) * 255).astype(np.uint8)); ex[(S < 0) & (D > Re + 1) & (pc[:, :, 3] == 0), 3] = 0
        ext = ex
    return pc, out, joint, ext


def _pup_defringe(im, a0):
    import cv2
    import numpy as np
    """The pale rim an old light background leaves on dark drawings: on a limb that moves in front of the body it shows as a thin white line."""
    al = im[:, :, 3] > 0
    d = cv2.distanceTransform(cv2.copyMakeBorder((a0 > 200).astype(np.uint8), 1, 1, 1, 1, cv2.BORDER_CONSTANT, value=0), cv2.DIST_L2, 5)[1:-1, 1:-1]
    core = al & (d >= 3)
    if core.sum() < 50:
        return im
    _, idx = cv2.distanceTransformWithLabels((~core).astype(np.uint8), cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL)
    ys, xs = np.nonzero(core); lut = np.zeros((idx.max() + 1, 3), np.uint8); lut[idx[ys, xs]] = im[ys, xs, :3]; near = lut[idx]
    g = lambda c: c.astype(np.float32) @ np.float32([0.299, 0.587, 0.114])
    m = al & (d < 3) & (g(im[:, :, :3]) > g(near) + 34)
    im[m, :3] = near[m]
    return im


def _flat_ground(rgba, mask):
    import cv2
    import numpy as np
    """A drawing on a plain background: what the plain colour reaches from the picture's edge is background, the rest is the drawing.
    The model alone hollows out pale fills (a pink dress on white); on anything but a plain background its mask is returned as it is."""
    H, W = mask.shape
    if (rgba[:, :, 3] < 250).mean() > 0.01 or min(H, W) < 24:
        return mask
    lab = cv2.cvtColor(rgba[:, :, :3].copy(), cv2.COLOR_RGB2LAB).astype(np.float32)
    e = max(2, min(H, W) // 100)
    rim = np.concatenate([lab[:e].reshape(-1, 3), lab[-e:].reshape(-1, 3), lab[:, :e].reshape(-1, 3), lab[:, -e:].reshape(-1, 3)])
    bg = np.median(rim, axis=0)
    if (np.sqrt(((rim - bg) ** 2).sum(-1)) < 7).mean() < 0.8:
        return mask
    near = (np.sqrt(((lab - bg) ** 2).sum(-1)) < 9).astype(np.uint8)
    near = cv2.copyMakeBorder(near, 1, 1, 1, 1, cv2.BORDER_CONSTANT, value=1)
    _, cc = cv2.connectedComponents(near, connectivity=4)
    out = (cc == cc[0, 0])[1:-1, 1:-1]
    # white socks on white paper: where the model is sure and the colour is not quite the paper's, the model wins
    sure = cv2.morphologyEx((mask > 225).astype(np.uint8), cv2.MORPH_OPEN, np.ones((5, 5), np.uint8)) > 0
    keep = out & sure & (np.sqrt(((lab - bg) ** 2).sum(-1)) > 2.5)
    fg = ~out | (cv2.morphologyEx(keep.astype(np.uint8), cv2.MORPH_OPEN, np.ones((3, 3), np.uint8)) > 0)
    n, l, st, _ = cv2.connectedComponentsWithStats(fg.astype(np.uint8), connectivity=8)      # a caption or a signature beside the figure is dropped
    if n > 1:
        big = st[1:, cv2.CC_STAT_AREA].max(); ok = st[:, cv2.CC_STAT_AREA] > 0.03 * big; ok[0] = False; fg = ok[l]
    if not 0.01 < fg.mean() < 0.97:
        return mask
    return (fg * 255).astype(np.uint8)


def _unmix_edge(cut, rgba):
    import cv2
    import numpy as np
    """On a flat background: edge pixels that are part background, part drawing get the drawing's colour from just inside."""
    a = cut[:, :, 3]; bg = rgba[:, :, :3][a < 4]
    if len(bg) < 200:
        return cut
    b = np.median(bg, axis=0).astype(np.float32)
    if float(np.percentile(np.abs(bg.astype(np.float32) - b).max(1), 80)) > 14:
        return cut
    d = cv2.distanceTransform(cv2.copyMakeBorder((a > 127).astype(np.uint8), 1, 1, 1, 1, cv2.BORDER_CONSTANT, value=0), cv2.DIST_L2, 5)[1:-1, 1:-1]
    core = d >= 3.4
    if core.sum() < 50:
        return cut
    _, idx = cv2.distanceTransformWithLabels((~core).astype(np.uint8), cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL)
    ys, xs = np.nonzero(core); lut = np.zeros((idx.max() + 1, 3), np.float32); lut[idx[ys, xs]] = cv2.medianBlur(rgba[:, :, :3].copy(), 3)[ys, xs]; near = lut[idx]
    c = rgba[:, :, :3].astype(np.float32); v = b - near; vv = (v * v).sum(-1); t = ((c - near) * v).sum(-1) / np.maximum(vv, 1); off = np.sqrt(((c - near - t[..., None] * v) ** 2).sum(-1))
    m = (a > 0) & ~core & (((t > 0.04) & (off < 26)) | (d < 1.5)) & (vv > 400)
    cut[m, :3] = near[m].astype(np.uint8)
    return cut


def _clean_cutout(rgba, a):
    import cv2
    import numpy as np
    """Puppet: a drawing's cut-out with a clean edge - no halo of the old background, no stray specks."""
    H, W = a.shape
    solid = (a >= 128).astype(np.uint8)
    n, lab, st, _ = cv2.connectedComponentsWithStats(solid, connectivity=8)
    if n > 1:
        big = st[1:, cv2.CC_STAT_AREA].max()
        keep = np.zeros(n, bool); keep[1:] = st[1:, cv2.CC_STAT_AREA] >= 0.02 * big
        solid = keep[lab].astype(np.uint8)
    bg = rgba[:, :, :3][a < 20]
    if len(bg) > 100:
        bgc = np.median(bg, axis=0).astype(np.float32)
        lab_im = cv2.cvtColor(rgba[:, :, :3], cv2.COLOR_RGB2LAB).astype(np.float32)
        bgl = cv2.cvtColor(bgc.astype(np.uint8)[None, None], cv2.COLOR_RGB2LAB).astype(np.float32)[0, 0]
        near_bg = np.sqrt(((lab_im - bgl) ** 2).sum(-1)) < 38
        # peel off the rim, a pixel at a time, while it is still the old background's colour (up to ~1% of the picture's size)
        for _ in range(max(2, int(0.008 * max(H, W)))):
            rim = solid.astype(bool) & ~cv2.erode(solid, np.ones((3, 3), np.uint8)).astype(bool)
            peel = rim & near_bg
            if not peel.any():
                break
            solid[peel] = 0
        # a gap the figure closes round (an arm on the hip) on a flat black or strongly coloured ground: the same colour, a real area, no drawn line
        chroma = abs(float(bgl[1]) - 128) + abs(float(bgl[2]) - 128); bl = lab_im[a < 20]
        if (bgl[0] < 20 or chroma > 60) and float(np.percentile(np.sqrt(((bl - bgl) ** 2).sum(-1)), 90)) < 9:
            nG, lG, sG, _ = cv2.connectedComponentsWithStats(((np.sqrt(((lab_im - bgl) ** 2).sum(-1)) < 14) & (solid > 0)).astype(np.uint8), connectivity=4)
            for i in range(1, nG):
                if sG[i, cv2.CC_STAT_AREA] > 0.0008 * H * W:
                    m = lG == i; x0, y0, w0, h0 = sG[i, :4]; dm = cv2.distanceTransform(cv2.copyMakeBorder(m[y0:y0 + h0, x0:x0 + w0].astype(np.uint8), 1, 1, 1, 1, cv2.BORDER_CONSTANT, value=0), cv2.DIST_L2, 3).max()
                    if dm > 0.014 * max(H, W):
                        g = cv2.dilate(cv2.morphologyEx(m.astype(np.uint8), cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7))), np.ones((5, 5), np.uint8)); solid[(g > 0) & (lab_im[:, :, 0] < bgl[0] + 60 if bgl[0] < 20 else m)] = 0
    soft = cv2.GaussianBlur(solid.astype(np.float32) * 255, (0, 0), 0.7)
    return np.minimum(soft, rgba[:, :, 3].astype(np.float32)).astype(np.uint8)


@app.post("/api/pup/cut")
def api_pup_cut():
    """Puppet's Cut: lift a limb out of a flat drawing along its own shapes, fill what was behind it, find its joint."""
    f, m = request.files.get("file"), request.files.get("mask")
    if not f or not m:
        return err("No image.")
    try:
        import numpy as np
        from PIL import Image
        pil = Image.open(f.stream).convert("RGBA")
        lp = np.array(Image.open(m.stream).convert("RGBA").resize(pil.size))[:, :, 3]
        res = _pup_cut(np.array(pil), lp)
    except Exception as e:
        return err(f"Could not cut that picture: {e}")
    if res is None:
        return err("The loop has nothing of the picture inside it.")
    piece, rest, joint, ext = res
    a0 = np.array(pil)[:, :, 3]; piece = _pup_defringe(piece, a0); rest = _pup_defringe(rest, a0); ext = _pup_defringe(ext, a0) if ext is not None else None
    return jsonify(piece=_png_url(piece[:, :, [2, 1, 0, 3]]), rest=_png_url(rest[:, :, [2, 1, 0, 3]]), joint=joint,
                   ext=_png_url(ext[:, :, [2, 1, 0, 3]]) if ext is not None else None)       # the PNG writer takes BGRA


FONT_PACK = ["Bebas Neue", "Anton", "Oswald", "Roboto Condensed", "Montserrat", "Poppins", "Archivo Black", "Playfair Display",
             "Abril Fatface", "DM Serif Display", "Roboto Slab", "Space Mono", "Pacifico", "Permanent Marker"]


@app.post("/api/fonts/pack")
def api_font_pack():
    """One click: a starter set of free Google Fonts covering every look (condensed, heavy sans, didone serif, slab, mono, script,
    marker), so the font matcher has something close to offer for most posters. Skips the ones already in fonts/."""
    have = {f["family"].lower() for f in font_scan()}
    got, failed, fonts = [], [], []
    for fam in FONT_PACK:
        if fam.lower() in have:
            continue
        with app.test_request_context(json={"family": fam}):
            r = api_font_install()
        resp = r[0] if isinstance(r, tuple) else r
        code = r[1] if isinstance(r, tuple) else 200
        if code == 200:
            got.append(fam)
            fonts += resp.get_json().get("fonts", [])
        else:
            failed.append(fam)
    if not got and failed:
        return err("The font pack could not be downloaded. Check the internet connection.", 502)
    return jsonify(ok=True, installed=got, failed=failed, fonts=fonts)


def _png_url(arr_bgra):
    import cv2
    import base64
    ok, buf = cv2.imencode(".png", arr_bgra)
    return "data:image/png;base64," + base64.b64encode(buf.tobytes()).decode("ascii")


_POCR = {"eng": None, "failed": False}


def _poster_ocr(img_bgr):
    """Text finder for posters: RapidOCR (the PaddleOCR detector + reader, run by onnxruntime - small, offline, good at big display
    type, slanted lines and text on pictures). -> [{quad: 4 corner points clockwise from top-left, text, conf 0-100}] or None."""
    if _POCR["failed"]:
        return None
    try:
        if _POCR["eng"] is None:
            from rapidocr_onnxruntime import RapidOCR
            _POCR["eng"] = RapidOCR()
        res, _ = _POCR["eng"](img_bgr)
    except Exception:
        _POCR["failed"] = True
        return None
    out = []
    for box, txt, cf in res or []:
        txt = (txt or "").strip()
        if txt:
            out.append({"quad": [[float(a), float(b)] for a, b in box], "text": txt, "conf": float(cf) * 100})
    return out


def _poster_spaces(text, ink):
    """The reader drops the gaps between words ("LOADINGNOW"): put them back where the letters stand clearly apart."""
    import numpy as np
    if " " in text or len(text) < 4:
        return text
    cols = ink.any(axis=0)
    xs = np.nonzero(cols)[0]
    if len(xs) < 4:
        return text
    x0, x1 = xs[0], xs[-1]
    gaps, start = [], None
    for x in range(x0, x1 + 1):
        if not cols[x] and start is None:
            start = x
        elif cols[x] and start is not None:
            gaps.append((start, x - start))
            start = None
    if len(gaps) < 2:
        return text
    med = float(np.median([g[1] for g in gaps]))
    big = [g for g in gaps if g[1] > max(2.4 * med, 0.22 * ink.shape[0])]
    if not big or len(big) > len(text) // 2:
        return text
    runs_before = lambda gx: int(np.sum(cols[x0 + 1:gx + 1] & ~cols[x0:gx])) + 1          # letters standing left of the gap
    total_runs = runs_before(x1)
    if total_runs == len(text):                           # one run of ink per letter: the gap is after exactly that many letters
        cut = sorted({runs_before(g[0]) for g in big})
    else:
        cut = sorted({int(round((g[0] + g[1] / 2 - x0) / max(1, x1 - x0) * len(text))) for g in big})
    out, last = [], 0
    for c_ in cut:
        if 0 < c_ < len(text) and c_ > last:
            out.append(text[last:c_])
            last = c_
    out.append(text[last:])
    return " ".join(out)


def _poster_look(img, mask):
    """How the subject of a poster was treated, measured on its own pixels: a small colour palette (duotone / screen-print),
    film grain, a dither / halftone stipple, how colourful it is. The page applies the same recipe to the picture you drop in."""
    import cv2
    import numpy as np
    m = mask > 128
    if m.sum() < 2000:
        return None
    px = img[m].astype(np.float32)
    lab = cv2.cvtColor(img, cv2.COLOR_BGR2LAB)[m].astype(np.float32)
    if len(px) > 60000:
        sel = np.random.RandomState(1).choice(len(px), 60000, replace=False)
        px, lab = px[sel], lab[sel]
    K = 6
    _, lbl, cen = cv2.kmeans(lab, K, None, (cv2.TERM_CRITERIA_EPS + cv2.TERM_CRITERIA_MAX_ITER, 12, 1.0), 2, cv2.KMEANS_PP_CENTERS)
    lbl = lbl.ravel()
    resid = float(np.mean(np.linalg.norm(lab - cen[lbl], axis=1)))          # how far pixels sit from their palette colour (small = flat print colours)
    share = np.bincount(lbl, minlength=K) / len(lbl)
    order = np.argsort(cen[:, 0])
    pal = []
    for k_ in order:
        if share[k_] < 0.03:
            continue
        c_ = np.median(px[lbl == k_], axis=0)
        pal.append({"color": "#%02x%02x%02x" % (int(c_[2]), int(c_[1]), int(c_[0])), "l": round(float(cen[k_, 0]) / 255, 3), "share": round(float(share[k_]), 3)})
    hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)[m]
    satd = hsv[hsv[:, 1] > 60]
    hue_spread = 0.0
    if len(satd) > 500:
        ang = satd[:, 0].astype(np.float32) * (np.pi / 90)
        hue_spread = float(1 - np.hypot(np.cos(ang).mean(), np.sin(ang).mean()))   # 0 = one hue, 1 = every hue
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY).astype(np.float32)
    hp = gray - cv2.GaussianBlur(gray, (0, 0), 1.2)
    edge = cv2.dilate((cv2.Canny(gray.astype(np.uint8), 60, 140) > 0).astype(np.uint8), np.ones((5, 5), np.uint8)) > 0
    calm = m & ~edge
    grain = float(np.std(hp[calm])) if calm.sum() > 800 else 0.0
    dots = float(edge[m].mean())
    g8 = gray.astype(np.uint8)
    speck = float((np.abs(gray - cv2.medianBlur(g8, 3).astype(np.float32))[m] > 18).mean())     # single pixels that jump out of their neighbourhood: stipple, dither, heavy noise
    grain = max(grain, 1.6 + speck * 40)
    limited = resid < 9.5 or hue_spread < 0.16 or speck > 0.15
    return {"palette": pal if limited else None, "limited": bool(limited), "resid": round(resid, 2), "hue_spread": round(hue_spread, 3),
            "grain": round(min(1.0, max(0.0, (grain - 1.6) / 9.0)), 3), "dither": bool(speck > 0.15), "speck": round(speck, 3), "dots": round(dots, 3),
            "sat": round(float(hsv[:, 1].mean()) / 255, 3), "luma": round(float(gray[m].mean()) / 255, 3)}


@app.post("/api/img/template")
def api_img_template():
    """A poster / thumbnail / graphic -> a layer stack to rebuild it: Background (the words and the subject painted out),
    flat Shapes, a Subject spot (cut out automatically when it is installed), and one Text layer per line with its colour, size
    and the font on this PC that draws it most alike (plus free fonts of the same look to download)."""
    from .ocr import _tess_setup, _tpl_read_crop
    f = request.files.get("file")
    if not f:
        return err("No image.")
    try:
        import cv2
        import numpy as np
        from PIL import Image
    except ImportError:
        return err("OpenCV / Pillow are not installed. Close Kiru and run Start_Tool.bat again.", 500)
    try:
        pil = Image.open(f.stream).convert("RGB")
    except Exception:
        return err("Could not read that picture.")
    if max(pil.size) > 2600:
        k = 2600 / max(pil.size)
        pil = pil.resize((int(pil.size[0] * k), int(pil.size[1] * k)), Image.LANCZOS)
    W, H = pil.size
    img = cv2.cvtColor(np.array(pil), cv2.COLOR_RGB2BGR)
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    notes = []
    text_only = request.form.get("mode") == "text"       # "Edit text in a picture": only the words become layers, the rest stays one picture
    # ---- manual labels: what you painted in the Labeling Interface. Text = read words only there; Logo = keep that exact area as a
    #      picture of its own; Subject = cut that exact area out and leave a "drop image here" spot. Everything else stays untouched.
    lab_m = {}
    for key_ in ("text", "logo", "subject"):
        fm = request.files.get("m_" + key_)
        if fm:
            try:
                mm_ = np.array(Image.open(fm.stream).convert("RGBA").resize((W, H), Image.BILINEAR))[..., 3]
                if int((mm_ > 40).sum()) > 30:
                    lab_m[key_] = (mm_ > 40).astype(np.uint8) * 255
            except Exception:
                pass
    manual = request.form.get("manual") == "1"
    logos = []
    # ---- 0. shapes: big flat rectangles (banners, boxes, bars) - found first: words often sit on them
    shapes = []
    q = (img // 24).astype(np.int32)
    code = q[..., 0] * 400 + q[..., 1] * 20 + q[..., 2]
    small = cv2.resize(code.astype(np.float32), (W // 4, H // 4), interpolation=cv2.INTER_NEAREST).astype(np.int32)
    vals, counts = np.unique(small, return_counts=True)
    for v in vals[np.argsort(-counts)][:10]:
        mm = (small == v).astype(np.uint8)
        mm = cv2.morphologyEx(mm, cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8))
        nlab, lab, st, _ = cv2.connectedComponentsWithStats(mm, 8)
        for j in range(1, nlab):
            x0, y0, bw, bh, area = st[j]
            if area < small.size * 0.006 or area > small.size * 0.45 or bw < 10 or bh < 5:
                continue
            if area / float(bw * bh) < 0.86 or (x0 <= 1 and y0 <= 1 and x0 + bw >= small.shape[1] - 1) or bw * bh > small.size * 0.6:
                continue
            X0, Y0, BW, BH = x0 * 4, y0 * 4, bw * 4, bh * 4
            ring_ = img[max(0, Y0 - 12):Y0 + BH + 12, max(0, X0 - 12):X0 + BW + 12]
            inner = img[Y0:Y0 + BH, X0:X0 + BW]
            col = np.median(inner.reshape(-1, 3), axis=0)
            if np.abs(np.median(ring_.reshape(-1, 3), axis=0) - col).sum() < 12 and area > small.size * 0.2:
                continue                                  # (that is the background itself)
            if X0 <= 4 or Y0 <= 4 or X0 + BW >= W - 4 or Y0 + BH >= H - 4:
                continue                                  # runs off the picture: a band of the background, not a box
            shapes.append({"x": int(X0 + BW / 2), "y": int(Y0 + BH / 2), "w": int(BW), "h": int(BH), "color": "#%02x%02x%02x" % (int(col[2]), int(col[1]), int(col[0]))})
    shapes = [] if text_only else sorted(shapes, key=lambda s_: -s_["w"] * s_["h"])[:6]
    # ---- 1. text: RapidOCR finds and reads the lines (any size, slanted too); Tesseract is the fallback
    lines, kept_bg = [], 0
    ocr_src = img
    if manual:                                           # read only inside the Text marks (everything else is painted flat for the reader)
        tm_ = lab_m.get("text")
        if tm_ is None:
            ocr_src = None
        else:
            tm_ = cv2.dilate(tm_, np.ones((9, 9), np.uint8))
            if "logo" in lab_m:
                tm_[lab_m["logo"] > 0] = 0
            ocr_src = img.copy()
            flat = cv2.blur(img, (31, 31))
            ocr_src[tm_ == 0] = flat[tm_ == 0]
    found_ = _poster_ocr(ocr_src) if ocr_src is not None else []
    if manual and found_ is None:
        found_ = []
    if manual:
        tm0 = lab_m.get("text")
        for e_ in found_:
            q_ = np.array(e_["quad"], np.float32)
            cx_, cy_ = int(np.clip(q_[:, 0].mean(), 0, W - 1)), int(np.clip(q_[:, 1].mean(), 0, H - 1))
            if tm0 is not None and tm_[cy_, cx_] and len(re.sub(r"\s", "", e_["text"])) >= 1 and e_["conf"] >= 25:
                lines.append({"quad": e_["quad"], "text": e_["text"], "conf": e_["conf"]})
        if tm0 is not None:                              # a Text mark where nothing could be read still becomes a text layer: "Edit this text"
            got = np.zeros((H, W), np.uint8)
            for ln_ in lines:
                cv2.fillPoly(got, [np.array(ln_["quad"], np.int32)], 255)
            nl_, lb_, st_, _c = cv2.connectedComponentsWithStats((tm0 > 0).astype(np.uint8), 8)
            for j_ in range(1, nl_):
                x0, y0, bw, bh, ar_ = st_[j_]
                if ar_ < 150 or bw < 12 or bh < 8 or int((got[lb_ == j_] > 0).sum()) > 0.15 * ar_:
                    continue
                lines.append({"quad": [[int(x0), int(y0)], [int(x0 + bw), int(y0)], [int(x0 + bw), int(y0 + bh)], [int(x0), int(y0 + bh)]], "text": "Edit this text", "conf": 0, "blank": True})
    elif found_ is not None:
        for e_ in found_:
            q_ = np.array(e_["quad"], np.float32)
            wq, hq = float(np.linalg.norm(q_[1] - q_[0])), float(np.linalg.norm(q_[3] - q_[0]))
            ascii_ = sum(1 for ch_ in e_["text"] if ch_.isascii()) / max(1, len(e_["text"]))
            okc = len(re.sub(r"[^A-Za-z0-9]", "", e_["text"]))
            if e_["conf"] < (72 if okc < 5 else 62) or ascii_ < 0.8 or okc < 2 or hq < 7 or (hq > 1.6 * wq and okc >= 3):
                kept_bg += 1                              # other scripts, upright columns, unsure readings: stay in the picture
                continue
            lines.append({"quad": e_["quad"], "text": e_["text"], "conf": e_["conf"]})
    else:
        pass
    region_ = None
    try:
        region_ = [float(v) for v in (request.form.get("region") or "").split(",")] if request.form.get("region") else None
    except ValueError:
        region_ = None
    if region_ and len(region_) == 4 and found_ is not None:        # "this is text": only what lies in the marked area, and all of it (no second-guessing)
        lines, kept_bg = [], 0
        for e_ in found_:
            cx_, cy_ = sum(p_[0] for p_ in e_["quad"]) / 4, sum(p_[1] for p_ in e_["quad"]) / 4
            if region_[0] <= cx_ <= region_[2] and region_[1] <= cy_ <= region_[3] and len(re.sub(r"[^A-Za-z0-9]", "", e_["text"])) >= 1:
                lines.append({"quad": e_["quad"], "text": e_["text"], "conf": e_["conf"]})
    if found_ is None:
        try:
            import pytesseract
            _tess_setup(pytesseract)
            pytesseract.get_tesseract_version()
            found = {}
            for pol, src in enumerate((gray, 255 - gray)):
                for psm in (11, 3):
                    try:
                        d = pytesseract.image_to_data(src, config=f"--psm {psm} --oem 1", output_type=pytesseract.Output.DICT, timeout=40)
                    except Exception:
                        continue
                    for j, tx in enumerate(d["text"]):
                        tx = (tx or "").strip()
                        try:
                            cf = float(d["conf"][j])
                        except (TypeError, ValueError):
                            cf = -1
                        if cf < 55 or len(re.sub(r"[^A-Za-z0-9]", "", tx)) < 2 or d["height"][j] < H * 0.012:
                            continue
                        key = (pol, psm, d["block_num"][j], d["par_num"][j], d["line_num"][j])
                        L = found.setdefault(key, {"words": [], "x0": 1e9, "y0": 1e9, "x1": 0, "y1": 0, "conf": []})
                        L["words"].append(tx)
                        L["conf"].append(cf)
                        L["x0"], L["y0"] = min(L["x0"], d["left"][j]), min(L["y0"], d["top"][j])
                        L["x1"], L["y1"] = max(L["x1"], d["left"][j] + d["width"][j]), max(L["y1"], d["top"][j] + d["height"][j])
            cand = sorted(found.values(), key=lambda L: -(np.mean(L["conf"]) * len(" ".join(L["words"]))))
            for L in cand:                                   # keep the best reading of each place
                bx = (L["x0"], L["y0"], L["x1"], L["y1"])
                if (bx[2] - bx[0]) < 8 or (bx[3] - bx[1]) < 6:
                    continue
                def ov(a, b):
                    ix = max(0, min(a[2], b[2]) - max(a[0], b[0])) * max(0, min(a[3], b[3]) - max(a[1], b[1]))
                    return ix / max(1.0, min((a[2] - a[0]) * (a[3] - a[1]), (b[2] - b[0]) * (b[3] - b[1])))
                if any(ov(bx, k_["box"]) > 0.4 for k_ in lines):
                    continue
                lines.append({"box": bx, "text": " ".join(L["words"]), "conf": float(np.mean(L["conf"]))})
            lines = [L for L in lines if L["conf"] >= (72 if len(re.sub(r"[^A-Za-z0-9]", "", L["text"])) < 4 else 55)]
            for sh_ in shapes:                               # a banner nobody read yet: read what is written on it
                bx = (sh_["x"] - sh_["w"] / 2, sh_["y"] - sh_["h"] / 2, sh_["x"] + sh_["w"] / 2, sh_["y"] + sh_["h"] / 2)
                if any(bx[0] <= (k_["box"][0] + k_["box"][2]) / 2 <= bx[2] and bx[1] <= (k_["box"][1] + k_["box"][3]) / 2 <= bx[3] for k_ in lines):
                    continue
                txt, cf = _tpl_read_crop(img, sh_["x"] / W, sh_["y"] / H, sh_["w"] * 0.9 / W, sh_["h"] * 0.55 / H)
                if txt and cf >= 60 and len(re.sub(r"[^A-Za-z0-9]", "", txt)) >= 3:
                    in_ = 8
                    bx = (bx[0] + in_, bx[1] + in_, bx[2] - in_, bx[3] - in_)
                    crop = gray[int(bx[1]):int(bx[3]), int(bx[0]):int(bx[2])]
                    _, mk_ = cv2.threshold(crop, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
                    ink_ = mk_ > 0
                    if ink_.mean() > 0.5:
                        ink_ = ~ink_
                    nl_, lb_ = cv2.connectedComponents(ink_.astype(np.uint8), connectivity=8)
                    edge_ = set(np.unique(lb_[0])) | set(np.unique(lb_[-1])) | set(np.unique(lb_[:, 0])) | set(np.unique(lb_[:, -1]))
                    ink_ &= ~np.isin(lb_, [e_ for e_ in edge_ if e_])
                    ys_, xs_ = np.nonzero(ink_)
                    if len(xs_) > 20:
                        lines.append({"box": (bx[0] + xs_.min(), bx[1] + ys_.min(), bx[0] + xs_.max() + 1, bx[1] + ys_.max() + 1), "text": txt.split("\n")[0], "conf": cf, "sure": True})
            for L in lines:
                if L.get("sure"):
                    continue
                x0, y0, x1, y1 = L["box"]
                txt, cf = _tpl_read_crop(img, (x0 + x1) / 2 / W, (y0 + y1) / 2 / H, (x1 - x0) / W, (y1 - y0) / H)
                if txt and cf >= L["conf"] - 6 and len(re.sub(r"[^A-Za-z0-9]", "", txt)) >= len(re.sub(r"[^A-Za-z0-9]", "", L["text"])) * 0.7:
                    L["text"], L["conf"] = txt.split("\n")[0], cf
        except Exception:
            notes.append("Tesseract OCR is not installed, so the words could not be read. (winget install UB-Mannheim.TesseractOCR)")
        for L in lines:
            x0, y0, x1, y1 = L["box"]
            L["quad"] = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]
    if kept_bg:
        notes.append(f"{kept_bg} piece{'s' if kept_bg != 1 else ''} of lettering (other scripts, upright columns, or too unclear to read) stayed in the Background layer.")
    # ---- 2. each line: straighten it, find the ink, its colour, outline and font
    texts, text_mask = [], np.zeros((H, W), np.uint8)
    for L in sorted(lines, key=lambda L: (min(p_[1] for p_ in L["quad"]), min(p_[0] for p_ in L["quad"]))):
        q_ = np.array(L["quad"], np.float32)
        wq, hq = int(max(np.linalg.norm(q_[1] - q_[0]), np.linalg.norm(q_[2] - q_[3]))), int(max(np.linalg.norm(q_[3] - q_[0]), np.linalg.norm(q_[2] - q_[1])))
        if wq < 6 or hq < 5:
            continue
        pad = max(6, int(hq * 0.45))                      # (room to see an outline, a shadow and the real background behind the line)
        dst = np.array([[pad, pad], [pad + wq, pad], [pad + wq, pad + hq], [pad, pad + hq]], np.float32)
        Mq = cv2.getPerspectiveTransform(q_, dst)
        patch = cv2.warpPerspective(img, Mq, (wq + 2 * pad, hq + 2 * pad), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
        pg = cv2.cvtColor(patch, cv2.COLOR_BGR2GRAY)
        _, mk = cv2.threshold(pg, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
        ink = mk > 0
        rim = np.concatenate([ink[:max(1, pad // 2)].ravel(), ink[-max(1, pad // 2):].ravel(), ink[:, :max(1, pad // 2)].ravel(), ink[:, -max(1, pad // 2):].ravel()])
        if rim.mean() > 0.5:                              # (what lies around the line is the page, not the ink)
            ink = ~ink
        nl_, lb_ = cv2.connectedComponents(ink.astype(np.uint8), connectivity=8)
        edge_ = set(np.unique(lb_[0])) | set(np.unique(lb_[-1])) | set(np.unique(lb_[:, 0])) | set(np.unique(lb_[:, -1]))
        clean_ = ink & ~np.isin(lb_, [e_ for e_ in edge_ if e_])       # (whatever touches the edge of the cut-out is not a letter)
        if clean_.sum() > max(20, ink.sum() * 0.4):
            ink = clean_
        mg_ = max(1, int(hq * 0.06))                       # only what lies inside the line's own box is its ink (not artwork that pokes into the margin)
        inner_ = np.zeros_like(ink)
        inner_[pad - mg_:pad + hq + mg_, pad - mg_:pad + wq + mg_] = True
        if (ink & inner_).sum() >= 20:
            ink = ink & inner_
        if ink.sum() < 20:
            continue
        ys_, xs_ = np.nonzero(ink)
        ix0, ix1, iy0, iy1 = xs_.min(), xs_.max() + 1, ys_.min(), ys_.max() + 1
        cen = cv2.perspectiveTransform(np.array([[[(ix0 + ix1) / 2, (iy0 + iy1) / 2]]], np.float32), np.linalg.inv(Mq))[0][0]
        ang = float(np.degrees(np.arctan2(q_[1][1] - q_[0][1], q_[1][0] - q_[0][0])))
        if abs(ang) < 1.2 or (abs(ang) < 14 and (hq < 22 or wq < 5 * hq)):
            ang = 0.0                                      # (the corners of a short or small line are too rough to trust a few degrees)
        col = np.median(patch[ink], axis=0)
        ring = cv2.dilate(ink.astype(np.uint8), np.ones((5, 5), np.uint8)).astype(bool) & ~cv2.dilate(ink.astype(np.uint8), np.ones((3, 3), np.uint8)).astype(bool)   # (2 px out: past the blended edge pixel)
        kf_ = 2 * max(4, int(hq * 0.32)) + 1
        far = ~cv2.dilate(ink.astype(np.uint8), np.ones((kf_, kf_), np.uint8)).astype(bool)
        outline = None
        if ring.sum() > 20 and far.sum() > 20:
            rc, fc_ = np.median(patch[ring], axis=0).astype(np.float32), np.median(patch[far], axis=0).astype(np.float32)
            rs_, fs_ = float(patch[ring].astype(np.float32).std(axis=0).mean()), float(patch[far].astype(np.float32).std(axis=0).mean())
            # an outline: one even colour hugging the letters that is not the letters' colour, and either differs from the page
            # or is far more even than the (busy) picture behind
            if np.abs(rc - col).sum() > 90 and (np.abs(rc - fc_).sum() > 90 or (rs_ < 30 and fs_ > 2.0 * rs_ + 14 and np.abs(rc - fc_).sum() > 30)):
                outline = "#%02x%02x%02x" % (int(rc[2]), int(rc[1]), int(rc[0]))
        inkd = ink.astype(np.uint8)
        ol_w = 0
        if outline:                                      # how thick: grow the letters a pixel at a time while the new band is still outline-coloured
            prev_ = cv2.dilate(inkd, np.ones((3, 3), np.uint8))
            ol_w = 1
            for k_ in range(2, max(3, pad)):
                cur_ = cv2.dilate(inkd, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * k_ + 1, 2 * k_ + 1)))
                band_ = (cur_ > 0) & ~(prev_ > 0)
                prev_ = cur_
                if band_.sum() < 10 or float((np.abs(patch[band_].astype(np.float32) - rc).sum(axis=1) < 90).mean()) < 0.55:
                    break
                ol_w = k_
            if (ol_w < 2 and hq > 30) or ol_w > max(3, 0.3 * hq):
                ol_w = 0                                  # (as thick as the letters = the page itself)
            if False:
                ol_w = 0                                  # (a hair of edge colour on big type is not an outline)
            if ol_w == 0:
                outline = None
        shadow, glow = None, None
        R_ = max(3, min(pad - 1, int(hq * 0.3)))
        body_ = cv2.dilate(inkd, np.ones((2 * ol_w + 3, 2 * ol_w + 3), np.uint8)) > 0
        near_ = cv2.dilate(inkd, np.ones((2 * R_ + 1, 2 * R_ + 1), np.uint8)) > 0
        zone_ = near_ & ~body_
        if zone_.sum() > 30 and (~near_).sum() > 30:
            bgc_ = np.median(patch[~near_], axis=0).astype(np.float32)
            dif_ = np.abs(patch.astype(np.float32) - bgc_).sum(axis=2)
            S_ = zone_ & (dif_ > 55)
            if S_.sum() > 0.12 * ink.sum():
                sy_, sx_ = np.nonzero(S_)
                ddx, ddy = float(sx_.mean() - xs_.mean()) if False else 0.0, 0.0
                iy_, ix_ = np.nonzero(ink)
                ddx, ddy = float(sx_.mean() - ix_.mean()), float(sy_.mean() - iy_.mean())
                scol = np.median(patch[S_], axis=0)
                shex = "#%02x%02x%02x" % (int(scol[2]), int(scol[1]), int(scol[0]))
                cover = S_.sum() / max(1, zone_.sum())
                if np.hypot(ddx, ddy) < max(0.7, 0.03 * hq):
                    if cover > 0.55:                       # the same colour all round the letters, fading out: a glow
                        glow = {"size": int(R_ * 1.4), "color": shex}
                else:
                    ox_, oy_ = int(round(ddx * 2.2)) or (1 if ddx > 0.3 else -1 if ddx < -0.3 else 0), int(round(ddy * 2.2)) or (1 if ddy > 0.3 else -1 if ddy < -0.3 else 0)
                    shifted = np.roll(np.roll(body_, oy_, axis=0), ox_, axis=1) & zone_
                    if max(abs(ox_), abs(oy_)) <= R_ and shifted.sum() > 20 and (S_ & shifted).sum() / S_.sum() > 0.5 and (S_ & shifted).sum() / shifted.sum() > 0.45:
                        hard = float(np.percentile(dif_[S_], 30)) > 110
                        shadow = {"x": ox_, "y": oy_, "blur": 0 if hard else int(max(2, R_ * 0.7)), "color": shex, "op": 100 if hard else 75}
        txt = _poster_spaces(L["text"], ink)
        feats = font_features(ink)
        cat = font_category(feats, txt)
        match = font_match(ink, txt)
        dil_ = max(3, int(hq * 0.18)) + ol_w + (max(abs(shadow["x"]), abs(shadow["y"])) + shadow["blur"] if shadow else 0) + (glow["size"] if glow else 0)
        back = cv2.warpPerspective(cv2.dilate(ink.astype(np.uint8), np.ones((2 * dil_ + 1, 2 * dil_ + 1), np.uint8)) * 255, Mq, (W, H), flags=cv2.INTER_NEAREST | cv2.WARP_INVERSE_MAP)
        text_mask |= back
        texts.append({"text": txt, "x": round(float(cen[0])), "y": round(float(cen[1])), "w": int(ix1 - ix0), "h": int(iy1 - iy0), "rot": round(ang, 1),
                      "color": "#%02x%02x%02x" % (int(col[2]), int(col[1]), int(col[0])), "outline": outline, "ol_w": int(ol_w), "shadow": shadow, "glow": glow,
                      "crop": _png_url(cv2.cvtColor(patch if patch.shape[1] <= 420 else cv2.resize(patch, (420, max(8, int(patch.shape[0] * 420 / patch.shape[1]))), interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2BGRA)),
                      "ink": _png_url(cv2.cvtColor(inkd[iy0:iy1, ix0:ix1] * 255, cv2.COLOR_GRAY2BGRA)),
                      "ink_std": round(float(patch[cv2.erode(inkd, np.ones((3, 3), np.uint8)) > 0].astype(np.float32).std(axis=0).mean()) if cv2.erode(inkd, np.ones((3, 3), np.uint8)).sum() > 30 else 0.0, 1),
                      "bold": bool(feats and feats["weight"] > 0.16),
                      "caps": re.sub(r"[^A-Za-z]", "", txt).isupper(), "spacing": round(float(feats["letter_w"]), 3) if feats else None,
                      "confidence": round(L["conf"] / 100, 2), "look": cat, "match": [{"score": m_[0], "family": m_[1], "style": m_[2], "local": m_[3]} for m_ in match],
                      "suggest": FONT_FAMILIES.get(cat, FONT_FAMILIES["sans"])})
    # a flat box that is really a line of heavy type (the reader found words filling it) is not a shape
    def _is_text_box(sh_):
        for t_ in texts:
            if abs(t_["x"] - sh_["x"]) < sh_["w"] / 2 and abs(t_["y"] - sh_["y"]) < sh_["h"] / 2 and t_["w"] > 0.6 * sh_["w"] and t_["h"] > 0.5 * sh_["h"]:
                return True
        return False
    shapes = [sh_ for sh_ in shapes if not _is_text_box(sh_)]
    # ---- 3. subject: the automatic cut-out (when installed); else nothing
    subj = None
    try:
        import hashlib
        if manual:                                       # the Subject mark IS the cut-out (soft edge of 1-2 px), no guessing
            a = cv2.GaussianBlur(lab_m["subject"], (0, 0), 1.2) if "subject" in lab_m and not text_only else None
        else:
            a = None if text_only else _ai_subject_mask(pil, "tpl" + hashlib.md5(pil.tobytes()[:200000]).hexdigest())
    except Exception:
        a = None
    if manual:
        shapes = []                                      # (nothing is taken apart that you did not mark)
    if text_only:
        pass
    elif a is not None:
        m = (a > 110).astype(np.uint8)
        m[text_mask > 0] = 0
        for sh_ in shapes:                               # a banner lying over the person is not part of the person
            m[int(sh_["y"] - sh_["h"] / 2) - 2:int(sh_["y"] + sh_["h"] / 2) + 2, int(sh_["x"] - sh_["w"] / 2) - 2:int(sh_["x"] + sh_["w"] / 2) + 2] = 0
        nlab, lab, st, _ = cv2.connectedComponentsWithStats(m, 8)
        if nlab > 1:
            k = 1 + int(np.argmax(st[1:, cv2.CC_STAT_AREA]))
            if st[k, cv2.CC_STAT_AREA] > W * H * (0.001 if manual else 0.03):
                x0, y0, bw, bh = st[k, cv2.CC_STAT_LEFT], st[k, cv2.CC_STAT_TOP], st[k, cv2.CC_STAT_WIDTH], st[k, cv2.CC_STAT_HEIGHT]
                alpha = np.where(lab == k, a, 0).astype(np.uint8)
                cut = np.dstack([img, alpha])[y0:y0 + bh, x0:x0 + bw]
                subj = {"x": int(x0 + bw / 2), "y": int(y0 + bh / 2), "w": int(bw), "h": int(bh), "png": _png_url(cut)}
                look = _poster_look(img, np.where(lab == k, a, 0).astype(np.uint8))
                subj["look"] = look
                ringm = cv2.dilate((lab == k).astype(np.uint8), np.ones((25, 25), np.uint8)).astype(bool) & ~cv2.dilate((lab == k).astype(np.uint8), np.ones((7, 7), np.uint8)).astype(bool)
                around = img[ringm].astype(np.float32) if ringm.sum() > 200 else None

                medc = np.median(around, axis=0) if around is not None else None
                flat_bg = around is not None and float((np.abs(around - medc).sum(axis=1) < 40).mean()) > 0.7
                # a dark, flat-coloured figure on a plain light page with a picture inside it = a silhouette used as a window ("fill the shape")
                subj["mode"] = "clip" if (look and look["limited"] and look["luma"] < 0.36 and flat_bg and float(medc.mean()) > 190) else "cut"
                subj_mask = cv2.dilate((lab == k).astype(np.uint8) * 255, np.ones((15, 15), np.uint8))
    else:
        notes.append("The automatic cut-out is not installed, so no subject was separated: the whole picture stays in the Background layer.")
    # ---- 4b. Logo marks: each one becomes a picture layer of its own, cut exactly as marked
    if "logo" in lab_m:
        lm_ = lab_m["logo"]
        nl_, lb_, st_, _c = cv2.connectedComponentsWithStats((lm_ > 0).astype(np.uint8), 8)
        for j_ in range(1, nl_):
            x0, y0, bw, bh, ar_ = st_[j_]
            if ar_ < 80:
                continue
            al_ = cv2.GaussianBlur(((lb_ == j_).astype(np.uint8) * 255), (0, 0), 0.8)
            logos.append({"x": int(x0 + bw / 2), "y": int(y0 + bh / 2), "w": int(bw), "h": int(bh), "png": _png_url(np.dstack([img, al_])[y0:y0 + bh, x0:x0 + bw])})
    # ---- 5. background: paint the words and the subject out
    hole = text_mask.copy()
    if logos:
        hole |= cv2.dilate(lab_m["logo"], np.ones((7, 7), np.uint8))
    if subj:
        hole |= subj_mask
    for sh_ in shapes:                                   # the shapes become their own layers: paint them out of the background too
        hole[max(0, int(sh_["y"] - sh_["h"] / 2) - 6):int(sh_["y"] + sh_["h"] / 2) + 6, max(0, int(sh_["x"] - sh_["w"] / 2) - 6):int(sh_["x"] + sh_["w"] / 2) + 6] = 255
    bg = img
    if hole.any():
        sc_ = min(1.0, 900 / max(W, H))                    # (inpainting is slow on big pictures: do it small, put only the holes back)
        sm = cv2.resize(img, None, fx=sc_, fy=sc_, interpolation=cv2.INTER_AREA)
        hm = cv2.resize(hole, (sm.shape[1], sm.shape[0]), interpolation=cv2.INTER_NEAREST)
        fill = cv2.inpaint(sm, (hm > 0).astype(np.uint8), 7, cv2.INPAINT_TELEA)
        fill = cv2.GaussianBlur(cv2.resize(fill, (W, H), interpolation=cv2.INTER_CUBIC), (0, 0), 2.0)
        soft = cv2.GaussianBlur(hole, (0, 0), 3.0).astype(np.float32)[..., None] / 255
        bg = (img * (1 - soft) + fill * soft).astype(np.uint8)
    fonts = {}
    for t_ in texts:
        best = t_["match"][0] if t_["match"] else None
        t_["font"] = best["family"] if best and best["score"] >= 0.3 else None
        t_["font_sure"] = bool(best and best["score"] >= 0.52)
        for fam in t_["suggest"][:3]:
            fonts.setdefault(fam, {"family": fam, "look": t_["look"], "have": any(fn["family"].lower() == fam.lower() for fn in font_scan())})
    return jsonify(width=W, height=H, background=_png_url(np.dstack([bg, np.full((H, W), 255, np.uint8)])), shapes=shapes, subject=subj, texts=texts, logos=logos, manual=manual, engine="rapidocr" if found_ is not None else "tesseract",
                   fonts=list(fonts.values()), notes=notes, reference=_png_url(np.dstack([img, np.full((H, W), 255, np.uint8)])))
