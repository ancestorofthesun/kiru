"""Beat Sync: follow an object in a cut."""

import hashlib
import json
import os
import subprocess
import threading
import uuid

from flask import jsonify, request, send_file

from . import config
from .config import app, CLIPS, log, UPLOAD_DIR, WORK_DIR
from .helpers import _fnum, _rm, err, filter_script_args, NO_WINDOW
from .transitions import Cancelled, ORIENTS, prep_pane_timing, RENDER_LOCK, validate_plan
from .visualizer import build_video_graph
from .background import _video_info, ai_label, cut_click, MATTE_MODELS, matte_state

# ---------------------------------------------------------------------------
# Motion tracking (OpenCV CSRT). The cut is rendered exactly as it looks (no effects) at a small size,
# the tracker follows your box forwards and backwards from the frame you drew it on, and the boxes
# (output px, one per clip frame) go back to the page, which stores them on the cut.
# ---------------------------------------------------------------------------
TRACK_JOBS = {}


def make_tracker():
    """CSRT (accurate) if this OpenCV has it, else KCF, else MIL. Returns (tracker, name)."""
    import cv2
    for name, path in (("CSRT", ("TrackerCSRT_create",)), ("CSRT", ("TrackerCSRT", "create")), ("CSRT", ("legacy", "TrackerCSRT_create")),
                       ("KCF", ("TrackerKCF_create",)), ("KCF", ("legacy", "TrackerKCF_create")), ("MIL", ("TrackerMIL_create",)), ("MIL", ("TrackerMIL", "create"))):
        obj = cv2
        try:
            for p in path:
                obj = getattr(obj, p)
            return obj(), name
        except Exception:
            continue
    raise RuntimeError("This OpenCV has no object tracker. Close the tool and start it again with Start_Tool.bat "
                       "(it installs opencv-contrib-python).")


def _track_job(jid):
    job = TRACK_JOBS[jid]
    tag = os.path.join(WORK_DIR, "trk_" + jid)
    try:
        import cv2
        with RENDER_LOCK:                        # (the output size is shared with renders)
            keep = config.OUTPUT_W, config.OUTPUT_H
            config.OUTPUT_W, config.OUTPUT_H = ORIENTS[job["plan"][5].get("orient", "landscape")]
            try:
                tw, th, W, H, out, total = _track_proxy(job, tag)
            finally:
                config.OUTPUT_W, config.OUTPUT_H = keep
        _track_run(job, cv2, tw, th, W, H, out, total)
    except Cancelled:
        job["status"] = "cancelled"
    except Exception as e:
        job.update(status="error", error=str(e))
    finally:
        job["proc"] = None
        job.pop("plan", None)
        for name in os.listdir(WORK_DIR):
            if name.startswith("trk_" + jid):
                _rm(os.path.join(WORK_DIR, name))


def _track_proxy(job, tag):
    """Render the cut as it looks (no effects, no thumps) at a small size for the tracker."""
    if True:
        song, start, total, secs, trans, pulse = job["plan"]
        for s in secs:
            s.pop("fx", None)
            s.pop("ovs", None)
            cv = s.get("curve")
            s["blend"] = s.get("speed", 1.0) < 0.99 or bool(cv and min(cv["v"]) < 0.99)
            if cv:
                cv.update(L=s["f1"] - s["f0"], k0=0)
            prep_pane_timing(s, s["f1"] - s["f0"])
        pulse.update(on=False, govs=[], tag=tag)
        inputs, chains = build_video_graph(secs, trans, pulse)
        W, H = config.OUTPUT_W, config.OUTPUT_H
        k = 480 / max(W, H)
        tw, th = int(round(W * k / 2) * 2), int(round(H * k / 2) * 2)
        chains.append(f"[vout]scale={tw}:{th}:flags=area[trk]")
        with open(tag + "_g.txt", "w", encoding="utf-8") as fh:
            fh.write(";\n".join(chains))
        out = tag + ".mp4"
        cmd = (["ffmpeg", "-hide_banner", "-y", "-v", "error"] + inputs + filter_script_args(tag + "_g.txt")
               + ["-map", "[trk]", "-an", "-frames:v", str(total), "-c:v", "libx264", "-preset", "ultrafast", "-crf", "16",
                  "-pix_fmt", "yuv420p", "-progress", "pipe:1", "-nostats", out])
        job["stage"] = "Preparing the cut"
        proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, cwd=UPLOAD_DIR,
                                creationflags=NO_WINDOW, encoding="utf-8", errors="replace")
        job["proc"] = proc
        for line in proc.stdout:
            key, _, val = line.strip().partition("=")
            if key == "frame" and val.isdigit():
                job["pct"] = min(30, int(int(val) / max(1, total) * 30))
            if job.get("cancel"):
                proc.kill()
        err = proc.stderr.read()
        proc.wait()
        if job.get("cancel"):
            raise Cancelled()
        if proc.returncode != 0:
            raise RuntimeError("Couldn't prepare the cut for tracking: " + (err or "").strip()[-300:])
        return tw, th, W, H, out, total


def _track_run(job, cv2, tw, th, W, H, out, total):
    """Follow the box forwards and backwards from the frame it was drawn on."""
    if True:
        cap = cv2.VideoCapture(out)
        frames = []
        while True:
            ok, fr = cap.read()
            if not ok:
                break
            frames.append(fr)
        cap.release()
        if not frames:
            raise RuntimeError("Couldn't read the cut for tracking.")
        n = len(frames)
        k0 = min(max(0, job["k0"]), n - 1)
        bx, by, bw, bh = job["box"]
        sx, sy = tw / W, th / H
        init = (int(round(bx * sx)), int(round(by * sy)), max(4, int(round(bw * sx))), max(4, int(round(bh * sy))))
        boxes = [None] * n
        boxes[k0] = list(init)
        lost = []
        job["stage"] = "Tracking"
        done = [0]
        for order in (range(k0 + 1, n), range(k0 - 1, -1, -1)):
            trk, job["tracker"] = make_tracker()
            trk.init(frames[k0], init)
            last = list(init)
            for kk in order:
                if job.get("cancel"):
                    raise Cancelled()
                ok, b = trk.update(frames[kk])
                if ok:
                    last = [float(v) for v in b]
                else:
                    lost.append(kk)
                boxes[kk] = list(last)
                done[0] += 1
                job["pct"] = 30 + int(done[0] / max(1, n - 1) * 70)
        job["boxes"] = [[b[0] / sx, b[1] / sy, b[2] / sx, b[3] / sy] for b in boxes]
        job["lost"] = sorted(lost)
        job.update(status="done", pct=100)


@app.post("/api/track")
def api_track():
    """{plan: a one-cut render plan (no effects), k0: frame you drew on, box: [x, y, w, h] in output px}"""
    d = request.get_json(silent=True) or {}
    try:
        import cv2  # noqa: F401
    except Exception:
        return err("OpenCV isn't installed. Close the tool and start it again with Start_Tool.bat.")
    try:
        plan = validate_plan(d.get("plan") or {})
        box = [float(v) for v in (d.get("box") or [])][:4]
        if len(box) != 4 or box[2] < 4 or box[3] < 4:
            raise ValueError("Draw a box around the thing to follow first.")
    except (ValueError, KeyError, TypeError) as e:
        return err(str(e))
    jid = uuid.uuid4().hex[:12]
    TRACK_JOBS[jid] = {"status": "running", "pct": 0, "plan": plan, "k0": int(d.get("k0") or 0), "box": box, "stage": "Starting"}
    threading.Thread(target=_track_job, args=(jid,), daemon=True).start()
    return jsonify({"id": jid})


@app.get("/api/track/<jid>")
def api_track_status(jid):
    j = TRACK_JOBS.get(jid)
    if not j:
        return err("Unknown tracking job.", 404)
    r = {k: j.get(k) for k in ("status", "pct", "stage", "error", "tracker")}
    if j["status"] == "done":
        r.update(boxes=j["boxes"], lost=j["lost"])
    return jsonify(r)


@app.post("/api/track/<jid>/cancel")
def api_track_cancel(jid):
    j = TRACK_JOBS.get(jid)
    if j:
        j["cancel"] = True
        p = j.get("proc")
        if p:
            try:
                p.kill()
            except Exception:
                pass
    return jsonify({"ok": True})



@app.post("/api/clip/<cid>/matte")
def api_clip_matte(cid):
    """Start / check the background removal matte of a clip: {expand, clean} -> {status, pct, url, provider}."""
    d = request.get_json(silent=True) or {}
    c = CLIPS.get(cid)
    if not c or c.get("status") != "ready":
        return err("That clip isn't ready yet.", 404)
    try:
        import onnxruntime  # noqa: F401
    except Exception:
        return err("Background removal isn't installed. Close the tool and start it again with Start_Tool.bat (it installs onnxruntime).")
    if d.get("stop"):                                      # nobody wants this cut-out any more: it stops, and the next one in line can start
        m = c.get("matte") or {}
        if m.get("status") == "processing":
            m["cancel"] = True
            for pr in (m.get("proc"), m.get("proc2")):
                try:
                    pr and pr.kill()
                except Exception:
                    pass
            c["matte"], c["mref"] = {}, {}
        return jsonify(status="none")
    return jsonify(matte_state(cid, int(_fnum(d.get("expand"), 0, -20, 20)), int(_fnum(d.get("clean"), 0, 0, 10)),
                               model=d.get("model") if d.get("model") in MATTE_MODELS else "auto"))


@app.post("/api/clip/<cid>/marks")
def api_clip_marks(cid):
    """What the user marked by hand: [{t: seconds, m: PNG data URL (white / opaque = stays)}] -> {sig}. A change makes a new cut-out;
    the shots that did not change are taken over from the last one."""
    c = CLIPS.get(cid)
    if not c or c.get("status") != "ready":
        return err("That clip isn't ready yet.", 404)
    ms = []
    for m in ((request.get_json(silent=True) or {}).get("marks") or [])[:200]:
        if isinstance(m, dict) and isinstance(m.get("m"), str) and m["m"].startswith("data:image/png;base64,") and len(m["m"]) < 4_000_000:
            ms.append({"t": _fnum(m.get("t"), 0, 0, 10 ** 6), "m": m["m"]})
    sig = "m" + hashlib.md5(json.dumps(ms).encode()).hexdigest()[:8] if ms else ""
    if sig != (c.get("marks_sig") or ""):
        old = c.get("matte") or {}
        if old.get("status") == "ready" and old.get("wh") and old.get("sigs"):
            c["matte_prev"] = {"path": old["path"], "wh": old["wh"], "sigs": old["sigs"]}
        old["cancel"] = True
        for pr in (old.get("proc"), old.get("proc2")):
            try:
                pr and pr.kill()
            except Exception:
                pass
        c["marks"], c["marks_sig"], c["matte"], c["mref"] = ms, sig, {}, {}
    return jsonify(sig=sig)


def _cut_frame(c, f, long=1280):
    """Frame number f of a clip as an RGB picture, at most `long` px on its long side."""
    import numpy as np
    w, h, fps, _vd, _r = _video_info(c["path"])
    if not w or not h:
        raise RuntimeError("This clip has no picture.")
    k = min(1.0, long / max(w, h))
    pw, ph = max(2, int(round(w * k / 2)) * 2), max(2, int(round(h * k / 2)) * 2)
    for t in (max(0.0, (f - 0.5) / fps), max(0.0, (f - 2.5) / fps), 0.0):       # (past the last frame: the last one there is)
        r = subprocess.run(["ffmpeg", "-v", "error", "-ss", f"{t:.5f}", "-i", c["path"], "-frames:v", "1", "-vf", f"scale={pw}:{ph}:flags=bilinear", "-f", "rawvideo",
                            "-pix_fmt", "rgb24", "-"], capture_output=True, timeout=60, creationflags=NO_WINDOW)
        if len(r.stdout) >= pw * ph * 3:
            return np.frombuffer(r.stdout[:pw * ph * 3], np.uint8).reshape(ph, pw, 3)
    raise RuntimeError("Couldn't read that frame.")


def _mask_png_url(a):
    import base64
    import cv2
    ok, b = cv2.imencode(".png", a, [cv2.IMWRITE_PNG_COMPRESSION, 3])
    return "data:image/png;base64," + base64.b64encode(b.tobytes()).decode("ascii")


@app.get("/api/clip/<cid>/cutframe")
def api_cutframe(cid):
    """One frame for the Fix window: its picture, and the cut-out as it is now (null while there is none)."""
    import base64
    import cv2
    c = CLIPS.get(cid)
    if not c or c.get("status") != "ready":
        return err("That clip isn't ready yet.", 404)
    try:
        w, h, fps, _vd, _r = _video_info(c["path"])
        n = max(1, int(round((c.get("duration") or 0) * fps)))
        f = min(n - 1, max(0, int(_fnum(request.args.get("t"), 0, 0, 10 ** 6) * fps + 0.01)))
        img = _cut_frame(c, f)
        ok, j = cv2.imencode(".jpg", cv2.cvtColor(img, cv2.COLOR_RGB2BGR), [cv2.IMWRITE_JPEG_QUALITY, 90])
        mask, m = None, c.get("matte") or {}
        if m.get("status") == "ready" and m.get("path") and os.path.isfile(m["path"]):
            r = subprocess.run(["ffmpeg", "-v", "error", "-ss", f"{max(0.0, (f - 0.5) / fps):.5f}", "-i", m["path"], "-frames:v", "1", "-f", "image2pipe", "-c:v", "png",
                                "-pix_fmt", "gray", "-"], capture_output=True, timeout=60, creationflags=NO_WINDOW)
            if r.stdout:
                mask = "data:image/png;base64," + base64.b64encode(r.stdout).decode("ascii")
        return jsonify(f=f, n=n, fps=fps, t=f / fps, w=img.shape[1], h=img.shape[0], img="data:image/jpeg;base64," + base64.b64encode(j.tobytes()).decode("ascii"), mask=mask)
    except Exception as e:
        return err(f"That frame couldn't be read: {e}")


@app.post("/api/clip/<cid>/cutclick")
def api_cutclick(cid):
    """A click in the Fix window: {f: frame, pts: [[x, y, 1 / 0], ...] in 0..1} -> the thing under it, from its smallest part to the whole."""
    c = CLIPS.get(cid)
    if not c or c.get("status") != "ready":
        return err("That clip isn't ready yet.", 404)
    d = request.get_json(silent=True) or {}
    try:
        img = _cut_frame(c, int(_fnum(d.get("f"), 0, 0, 10 ** 8)), 1024)
        h, w = img.shape[:2]
        pts = [(min(1.0, max(0.0, float(p[0]))) * w, min(1.0, max(0.0, float(p[1]))) * h, 1 if p[2] else 0) for p in (d.get("pts") or [])[-12:]]
        if not pts:
            return err("Click somewhere in the picture.")
        got = cut_click(img, pts)
        at = 0
        if got:                                        # which one to start with: the surest; when something is taken away rather the smaller, when it is kept rather the bigger
            sg = -0.12 if d.get("drop") else 0.12
            at = max(range(len(got)), key=lambda k: got[k][1] + sg * k / max(1, len(got) - 1))
        return jsonify(masks=[_mask_png_url(b * 255) for _a, _i, b in got], at=at, provider=ai_label())
    except Exception as e:
        log.exception("cut-out click")
        return err(f"The selection didn't work: {e}")


@app.get("/media/matte/<cid>/<key>")
def media_matte(cid, key):
    r = ((CLIPS.get(cid) or {}).get("mref") or {}).get(key)
    if r and r.get("status") == "ready" and r.get("preview_path") and os.path.isfile(r["preview_path"]):
        # FFV1/Matroska stays the lossless source for final rendering and PNG
        # extraction; browsers consume this H.264 preview copy instead.
        return send_file(r["preview_path"], mimetype="video/mp4", conditional=True)
    return err("Not found.", 404)
