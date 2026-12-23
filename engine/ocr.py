"""Reading text in pictures."""

import os
import re
import shutil

from .config import BASE_DIR
from .fonts import _poster_ocr, _poster_spaces

# ---------------------------------------------------------------------------
# OCR helpers (Image Editor: poster templates)
# ---------------------------------------------------------------------------
def _tess_setup(pytesseract):
    """Windows: Tesseract's installer doesn't add itself to PATH - look in its usual folders."""
    if shutil.which("tesseract"):
        return
    for p in (r"C:\Program Files\Tesseract-OCR\tesseract.exe", r"C:\Program Files (x86)\Tesseract-OCR\tesseract.exe",
              os.path.join(os.environ.get("LOCALAPPDATA", ""), "Programs", "Tesseract-OCR", "tesseract.exe"),
              os.path.join(BASE_DIR, "tesseract", "tesseract.exe")):
        if p and os.path.isfile(p):
            pytesseract.pytesseract.tesseract_cmd = p
            return


def _tpl_read_crop(img, x, y, w, h):
    """Read ONE piece of text properly: cut it out of the full-size frame, enlarge it, try it light-on-dark and dark-on-light,
    as one line and as a block. -> (text, confidence 0-100) - far more reliable on display fonts than reading the whole frame."""
    import cv2
    import numpy as np
    H, W = img.shape[:2]
    px, py = w * W * 0.12 + 6, h * H * 0.3 + 6
    x0, x1 = int(max(0, (x - w / 2) * W - px)), int(min(W, (x + w / 2) * W + px))
    y0, y1 = int(max(0, (y - h / 2) * H - py)), int(min(H, (y + h / 2) * H + py))
    if x1 - x0 < 8 or y1 - y0 < 6:
        return "", 0.0
    k_up = max(1.0, min(3.0, 96.0 / max(1.0, h * H)))             # letters about 100 px tall read best
    big_ = cv2.resize(img[y0:y1, x0:x1], None, fx=k_up, fy=k_up, interpolation=cv2.INTER_CUBIC)
    rr_ = _poster_ocr(big_)
    if rr_:                                               # the ONNX reader first: its lines, top to bottom
        rr_ = sorted([e_ for e_ in rr_ if e_["conf"] >= 60], key=lambda e_: min(p_[1] for p_ in e_["quad"]))
        if rr_:
            outl = []
            for e_ in rr_:
                t_ = e_["text"]
                if " " not in t_:
                    xs_, ys_ = [p_[0] for p_ in e_["quad"]], [p_[1] for p_ in e_["quad"]]
                    c_ = cv2.cvtColor(big_[max(0, int(min(ys_))):int(max(ys_)), max(0, int(min(xs_))):int(max(xs_))], cv2.COLOR_BGR2GRAY)
                    if c_.size > 50:
                        _, mk_ = cv2.threshold(c_, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
                        ink_ = mk_ > 0
                        if ink_.mean() > 0.5:
                            ink_ = ~ink_
                        t_ = _poster_spaces(t_, ink_)
                outl.append(t_)
            return "\n".join(outl), float(np.mean([e_["conf"] for e_ in rr_]))
    try:
        import pytesseract
    except Exception:
        return "", 0.0
    crop = cv2.cvtColor(img[y0:y1, x0:x1], cv2.COLOR_BGR2GRAY)
    k = max(1.0, min(6.0, 70.0 / max(8.0, h * H)))
    crop = cv2.resize(crop, None, fx=k, fy=k, interpolation=cv2.INTER_CUBIC)
    crop = cv2.copyMakeBorder(crop, 14, 14, 14, 14, cv2.BORDER_REPLICATE)
    best = ("", 0.0)
    for src in (crop, 255 - crop, cv2.threshold(crop, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)[1], 255 - cv2.threshold(crop, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)[1]):
        for psm in (7, 6):
            try:
                d = pytesseract.image_to_data(src, config=f"--psm {psm} --oem 1", output_type=pytesseract.Output.DICT)
            except Exception:
                continue
            lines = {}
            for j, tx in enumerate(d["text"]):
                tx = (tx or "").strip()
                try:
                    cf = float(d["conf"][j])
                except (TypeError, ValueError):
                    cf = -1
                if tx and cf >= 35:
                    lines.setdefault((d["block_num"][j], d["par_num"][j], d["line_num"][j]), []).append((tx, cf))
            if not lines:
                continue
            txt = "\n".join(" ".join(t_ for t_, _ in ws) for ws in lines.values())
            cf = float(np.mean([c_ for ws in lines.values() for _, c_ in ws]))
            score = cf * min(1.0, len(re.sub(r"[^A-Za-z0-9]", "", txt)) / 3.0)
            if score > best[1] * min(1.0, len(re.sub(r"[^A-Za-z0-9]", "", best[0])) / 3.0 + 1e-6) and re.search(r"[A-Za-z0-9]", txt):
                best = (txt, cf)
    return best
