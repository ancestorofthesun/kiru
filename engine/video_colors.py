"""The same colours in the preview, in the export and in every player.

A video stores its colours with one of two formulas: BT.601 (SD) or BT.709 (HD). Some files say which one they use, many don't.
The export mixes clips, photos, texts and effects, and FFmpeg works on them with the BT.601 formula unless told otherwise. So every
clip is brought to that formula once, on its way in, and the finished picture is turned into BT.709 once, at the end, and labelled."""

import os
import re

from .config import UPLOAD_DIR
from .helpers import probe

TAGS_709 = ["-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv"]
TAGS_601 = ["-colorspace", "smpte170m", "-color_primaries", "smpte170m", "-color_trc", "smpte170m", "-color_range", "tv"]
TO_709 = "scale=out_color_matrix=bt709:out_range=tv"
FINISH = "colormatrix=bt601:bt709,setparams=range=tv:color_primaries=bt709:color_trc=bt709:colorspace=bt709"
CLEAR = "setparams=colorspace=unknown"
_known = {}


def video_matrix(path):
    """-> (formula: 'bt601' / 'bt709' / 'rgb' / 'other', does the file say so itself, has it see-through pixels)"""
    p = path if os.path.isabs(path) else os.path.join(UPLOAD_DIR, path)
    try:
        key = (p, os.path.getmtime(p), os.path.getsize(p))
    except OSError:
        return "rgb", True, False
    if key not in _known:
        try:
            v = next(s for s in probe(p).get("streams", []) if s.get("codec_type") == "video")
        except Exception:
            v = {"pix_fmt": "rgb24"}
        pix, cs = str(v.get("pix_fmt") or ""), str(v.get("color_space") or "unknown")
        if not pix.startswith("yuv") and not pix.startswith(("nv", "p0", "p2", "yuyv", "uyvy")):
            got = ("rgb", True)
        elif cs == "bt709":
            got = ("bt709", True)
        elif cs in ("smpte170m", "bt470bg", "fcc"):
            got = ("bt601", True)
        elif cs in ("unknown", "reserved", "") or not v.get("color_space"):
            got = ("bt709" if int(v.get("height") or 0) >= 720 else "bt601", False)
        else:
            got = ("other", True)
        _known[key] = got + (pix.startswith("yuva"),)
    return _known[key]


def tags_for(path):
    """Output labels for a smaller copy of this file (it keeps the file's own formula)."""
    return {"bt709": TAGS_709, "bt601": TAGS_601}.get(video_matrix(path)[0], [])


def read_as(path):
    """A filter that makes FFmpeg read an unlabelled HD file with the right formula ('' = it already does)."""
    m, told, _ = video_matrix(path)
    return "setparams=colorspace=bt709" if m == "bt709" and not told else ""


def clip_in(path):
    """The filter that brings one clip to the formula the Beat Sync export works in ('' = nothing to do)."""
    m, told, alpha = video_matrix(path)
    if m == "rgb":
        return ""
    if alpha:
        return (("setparams=colorspace=bt709," if m == "bt709" and not told else "") + "format=rgba")
    if m == "bt709":
        return f"colormatrix=bt709:bt601,{CLEAR}"
    if m == "other":
        return f"format=rgb24,format=yuv444p,{CLEAR}"
    return CLEAR if told else ""


def fix_inputs(inputs, chains, how):
    """Put how(file) in front of every place the graph reads the picture of input k."""
    files, k = {}, 0
    for i, a in enumerate(inputs):
        if a == "-i":
            lavfi = "lavfi" in inputs[max(0, i - 8):i] and inputs[i - 1] == "lavfi"
            files[k] = None if lavfi else inputs[i + 1]
            k += 1
    used = {}
    for c in chains:
        for q in re.findall(r"\[(\d+):v(?::0)?\]", c):
            used[int(q)] = used.get(int(q), 0) + 1
    pre, seen = [], {}
    for q, n in used.items():
        f = files.get(q) and how(files[q])
        if f:
            pre.append(f"[{q}:v]{f}" + (f",split={n}" if n > 1 else "") + "".join(f"[cin{q}_{j}]" for j in range(n)))
            seen[q] = 0

    def swap(m):
        q = int(m[1])
        if q not in seen:
            return m[0]
        seen[q] += 1
        return f"[cin{q}_{seen[q] - 1}]"
    return pre + [re.sub(r"\[(\d+):v(?::0)?\]", swap, c) for c in chains]
