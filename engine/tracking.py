"""Timeline motion tracking."""

import os
import subprocess
import threading
import uuid

from flask import jsonify, request, send_file

from . import config
from .config import app, CLIPS, UPLOAD_DIR
from .helpers import _fnum, err, NO_WINDOW
from .render import card_art, card_layout, card_spec

# ---------------------------------------------------------------------------
# Motion tracking (Timeline): a square on a video follows what is inside it, frame by frame (position, size, turn).
# Pyramidal Lucas-Kanade on corner points inside the square gives a sub-pixel, steady move plus its scale / turn
# (a similarity fitted with RANSAC); a CSRT tracker runs beside it and pulls the square back when the points slip off.
# The result is one sample per source frame: [centre x, centre y, scale, turn (deg), ok], in the media's own pixels.
# ---------------------------------------------------------------------------
MTRACK_JOBS = {}
MTRACK_WORK = 960               # the long side frames are tracked at (sub-pixel point tracking keeps it precise)


class _PointTracker:
    def __init__(self, img, cx, cy, w, h, s, r):
        import cv2
        self.cv2 = cv2
        self.cx, self.cy, self.w, self.h, self.s, self.r = cx, cy, w, h, s, r
        self.prev = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
        self.csrt = None
        try:
            mk = getattr(cv2, "TrackerCSRT_create", None) or getattr(getattr(cv2, "legacy", None), "TrackerCSRT_create", None)
            if mk:
                self.csrt = mk()
                self.csrt.init(img, self._bbox(img))
        except Exception:
            self.csrt = None

    def _bbox(self, img):
        H, W = img.shape[:2]
        bw, bh = max(8, self.w * self.s), max(8, self.h * self.s)
        x0, y0 = int(round(max(0, min(W - 8, self.cx - bw / 2)))), int(round(max(0, min(H - 8, self.cy - bh / 2))))
        return (x0, y0, int(max(8, min(W - x0, bw))), int(max(8, min(H - y0, bh))))

    def _mask(self, shape):
        import numpy as np
        cv2 = self.cv2
        m = np.zeros(shape, np.uint8)
        rect = ((self.cx, self.cy), (max(6.0, self.w * self.s), max(6.0, self.h * self.s)), self.r)
        cv2.fillPoly(m, [np.int32(cv2.boxPoints(rect))], 255)
        return m

    def step(self, img):
        import numpy as np
        cv2 = self.cv2
        cur = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
        lk = None
        pts = cv2.goodFeaturesToTrack(self.prev, maxCorners=120, qualityLevel=0.008, minDistance=3, mask=self._mask(self.prev.shape), blockSize=5)
        if pts is not None and len(pts) >= 6:
            prm = dict(winSize=(21, 21), maxLevel=4, criteria=(cv2.TERM_CRITERIA_EPS | cv2.TERM_CRITERIA_COUNT, 30, 0.01))
            p1, st1, _ = cv2.calcOpticalFlowPyrLK(self.prev, cur, pts, None, **prm)
            if p1 is not None:
                p0b, st2, _ = cv2.calcOpticalFlowPyrLK(cur, self.prev, p1, None, **prm)
                fb = np.linalg.norm((pts - p0b).reshape(-1, 2), axis=1)
                good = (st1.reshape(-1) == 1) & (st2.reshape(-1) == 1) & (fb < 1.0)
                if good.sum() >= 6:
                    M, inl = cv2.estimateAffinePartial2D(pts[good], p1[good], method=cv2.RANSAC, ransacReprojThreshold=1.5, maxIters=500, confidence=0.99)
                    if M is not None and inl is not None and int(inl.sum()) >= 5:
                        ds = float(np.hypot(M[0, 0], M[1, 0]))
                        dr = float(np.degrees(np.arctan2(M[1, 0], M[0, 0])))
                        if 0.8 < ds < 1.25 and abs(dr) < 20:
                            nx = M[0, 0] * self.cx + M[0, 1] * self.cy + M[0, 2]
                            ny = M[1, 0] * self.cx + M[1, 1] * self.cy + M[1, 2]
                            lk = (float(nx), float(ny), ds, dr)
        cs = None
        if self.csrt is not None:
            try:
                ok, bb = self.csrt.update(img)
                if ok:
                    cs = (bb[0] + bb[2] / 2.0, bb[1] + bb[3] / 2.0)
            except Exception:
                cs = None
        ok = 1
        if lk:
            self.cx, self.cy = lk[0], lk[1]
            self.s *= lk[2]
            self.r += lk[3]
            if cs and np.hypot(cs[0] - self.cx, cs[1] - self.cy) > 0.45 * max(self.w, self.h) * self.s:
                self.cx, self.cy = cs                # the points slid off what was tracked: the CSRT square still has it
        elif cs:
            self.cx, self.cy = cs
        else:
            ok = 0                                    # lost: hold where it was
        self.prev = cur
        return ok


def _mtrack_frames(path, v0, fr, a, b, W, H, ws):
    """Source frames a..b (indices on the 1/fr grid), at the tracking size, in order."""
    import numpy as np
    tw, th = max(16, int(round(W * ws / 2)) * 2), max(16, int(round(H * ws / 2)) * 2)
    p_ = subprocess.Popen(["ffmpeg", "-v", "error", "-ss", f"{max(0.0, v0 + a / fr):.6f}", "-i", path, "-t", f"{(b - a + 1.5) / fr:.6f}", "-map", "0:v:0",
                           "-vf", f"fps={fr:.6f},scale={tw}:{th}:flags=area", "-f", "rawvideo", "-pix_fmt", "bgr24", "-"],
                          stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, creationflags=NO_WINDOW)
    n = tw * th * 3
    try:
        for _ in range(b - a + 1):
            buf = p_.stdout.read(n)
            if len(buf) < n:
                break
            yield np.frombuffer(buf, np.uint8).reshape(th, tw, 3).copy()
    finally:
        try:
            p_.kill()
        except Exception:
            pass


def mtrack_run(job, path, v0, fr, iref, lo, hi, box, way):
    """Track from source frame iref (where box = [cx, cy, w, h, s, r] in media pixels) forwards to hi and / or backwards to lo."""
    import numpy as np
    import cv2
    one = subprocess.run(["ffmpeg", "-v", "error", "-ss", f"{max(0.0, v0 + iref / fr):.6f}", "-i", path, "-map", "0:v:0", "-frames:v", "1", "-f", "image2pipe", "-vcodec", "png", "-"],
                         capture_output=True, timeout=120, creationflags=NO_WINDOW)
    first = cv2.imdecode(np.frombuffer(one.stdout, np.uint8), cv2.IMREAD_COLOR) if one.returncode == 0 and one.stdout else None
    if first is None:
        raise RuntimeError("couldn't read the video")
    H, W = first.shape[:2]
    ws = min(1.0, MTRACK_WORK / max(W, H))
    fx, fy = W / max(1.0, float(job["mw"])), H / max(1.0, float(job["mh"]))
    kx, ky = ws * fx, ws * fy                         # media px -> working px
    out = job["smp"]
    total = max(1, (hi - iref if way in ("fwd", "both") else 0) + (iref - lo if way in ("back", "both") else 0))
    done = [0]

    def run(frames_iter, start_img, idx_seq):
        t = _PointTracker(start_img, box[0] * kx, box[1] * ky, box[2] * kx, box[3] * ky, box[4], box[5])
        for i, img in zip(idx_seq, frames_iter):
            if job.get("cancel"):
                return
            ok = t.step(img)
            out[i] = [round(t.cx / kx, 3), round(t.cy / ky, 3), round(t.s, 5), round(t.r, 4), ok]
            done[0] += 1
            job["pct"] = min(99, int(100 * done[0] / total))
            job["last"] = i

    if way in ("fwd", "both") and hi > iref:
        g = _mtrack_frames(path, v0, fr, iref, hi, W, H, ws)
        start = next(g, None)
        if start is not None:
            run(g, start, range(iref + 1, hi + 1))
    if way in ("back", "both") and iref > lo and not job.get("cancel"):
        cur, t = iref, None
        while cur > lo and not job.get("cancel"):
            a = max(lo, cur - 48)
            fr_ = list(_mtrack_frames(path, v0, fr, a, cur, W, H, ws))
            if len(fr_) < 2:
                break
            if t is None:
                t = _PointTracker(fr_[-1], box[0] * kx, box[1] * ky, box[2] * kx, box[3] * ky, box[4], box[5])
            for j in range(len(fr_) - 2, -1, -1):
                if job.get("cancel"):
                    break
                i = a + j
                ok = t.step(fr_[j])
                out[i] = [round(t.cx / kx, 3), round(t.cy / ky, 3), round(t.s, 5), round(t.r, 4), ok]
                done[0] += 1
                job["pct"] = min(99, int(100 * done[0] / total))
                job["last"] = i
            cur = a


def _mtrack_job(jid):
    job = MTRACK_JOBS[jid]
    try:
        mtrack_run(job, job["path"], job["v0"], job["fr"], job["iref"], job["lo"], job["hi"], job["box"], job["way"])
        job["status"] = "stopped" if job.get("cancel") else "ready"
    except Exception as e:
        job["status"] = "error"
        job["error"] = str(e)
    job["pct"] = 100


@app.post("/api/mtrack")
def api_mtrack():
    """Start tracking: {clip, fps (source frame grid), iref, lo, hi (source frame indices, from the clip's start),
    box: [cx, cy, w, h, scale, turn] in media pixels on frame iref, mw, mh (the media size those pixels are in), way: fwd | back | both}."""
    d = request.get_json(silent=True) or {}
    c = CLIPS.get(d.get("clip"))
    if not c or c.get("status") != "ready" or c.get("kind", "video") != "video":
        return err("Tracking works on video clips.")
    try:
        iref, lo, hi = int(d["iref"]), int(d["lo"]), int(d["hi"])
        box = [float(x) for x in d["box"]][:6]
        fr = float(d.get("fps") or c.get("fps") or 30.0)
        mw, mh = float(d.get("mw") or 0), float(d.get("mh") or 0)
    except (KeyError, TypeError, ValueError):
        return err("Bad tracking request.")
    if len(box) < 6 or not (1 < fr < 241) or mw <= 0 or mh <= 0 or hi < lo or hi - lo > 241 * 180:
        return err("Bad tracking request.")
    way = d.get("way") if d.get("way") in ("fwd", "back", "both") else "fwd"
    for j in MTRACK_JOBS.values():                      # one at a time: a new one stops the old
        if j.get("status") == "processing":
            j["cancel"] = True
    path = c["path"] if os.path.isabs(c["path"]) else os.path.join(UPLOAD_DIR, os.path.basename(c["path"]))
    jid = uuid.uuid4().hex[:12]
    MTRACK_JOBS[jid] = {"status": "processing", "pct": 0, "smp": {}, "path": path, "v0": c.get("v0", 0), "fr": fr, "iref": max(lo, min(hi, iref)),
                       "lo": lo, "hi": hi, "box": box, "way": way, "mw": mw, "mh": mh, "last": iref}
    threading.Thread(target=_mtrack_job, args=(jid,), daemon=True).start()
    return jsonify({"job": jid})


@app.get("/api/mtrack/fps/<cid>")
def api_mtrack_fps(cid):
    c = CLIPS.get(cid)
    return jsonify({"fps": float(c.get("fps") or 30.0) if c else 30.0})


@app.get("/api/mtrack/<jid>")
def api_mtrack_status(jid):
    j = MTRACK_JOBS.get(jid)
    if not j:
        return err("Not found.", 404)
    return jsonify({"status": j["status"], "pct": j["pct"], "last": j.get("last"), "smp": {str(k): v for k, v in list(j["smp"].items())}, "error": j.get("error")})


@app.post("/api/mtrack/<jid>/stop")
def api_mtrack_stop(jid):
    j = MTRACK_JOBS.get(jid)
    if j:
        j["cancel"] = True
    return jsonify({"ok": True})


@app.get("/api/fxtex/<kind>")
def api_fxtex(kind):
    """The shared effect textures (grain tile, dust frames, light rays) - the export reads the very same files."""
    from .effects import fx2_tex
    if kind not in ("grain", "dust", "rays"):
        return err("Not found.", 404)
    try:
        n = max(4, min(16, int(request.args.get("n", 8))))
        return send_file(fx2_tex(kind, n=n), mimetype="image/png", max_age=86400)
    except Exception as e:
        return err(str(e), 500)


@app.get("/api/card/<part>")
def api_card(part):
    """A card's frame / inner mask / shadow picture, made by the same code as the export (card_art)."""
    cd = card_spec(request.args.get("spec") or "{}")
    if not cd or part not in ("f", "m", "s"):
        return err("Not found.", 404)
    try:
        n = max(1, min(3, int(request.args.get("n", 1))))
        a = _fnum(request.args.get("a"), config.OUTPUT_W / config.OUTPUT_H, 0.05, 20)
        ow, oh = int(_fnum(request.args.get("ow"), 1920, 64, 8192)), int(_fnum(request.args.get("oh"), 1080, 64, 8192))
        lay = card_layout(cd, n, request.args.get("v") == "1", [a], ow, oh)
        f, m, sh = card_art(cd, lay)
        path = {"f": f, "m": m.replace("_m.png", "_ma.png"), "s": sh}[part]
        if not path:
            return err("Not found.", 404)
        return send_file(path, mimetype="image/png", max_age=86400)
    except Exception as e:
        return err(str(e), 500)
