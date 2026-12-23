"""Auto Reframe: where the subject is in a wide clip."""

import os
import re
import shutil
import subprocess
import sys
import threading
import time
import uuid

from flask import Response, jsonify, request

from .config import app, BASE_DIR, CLIPS, FPS, JOBS, UPLOAD_DIR
from .helpers import _fnum, _rm, err, NO_WINDOW
from .transitions import validate_plan
from .look import run_render
from .animation import BAKE_DIR
from .background import _video_info, ai_label, rvm_run, rvm_session
from .color import LUTS
from .render_queue import QUEUE_DIR

# ---------------------------------------------------------------------------
# Auto Reframe (Timeline, 9:16): where is the subject across the used part of a wide clip?
# RVM matte centroid (already made, or run on samples), else OpenCV face / person / motion.
# Returns Position X keyframes as [clip frame, centre x 0..1 of the source width].
# ---------------------------------------------------------------------------
def _reframe_frames(src, t0, span, sw, sh, sfps=4.0):
    """Small RGB frames (numpy) sampled at sfps from t0 for span seconds."""
    import numpy as np
    pw = 320
    ph = max(2, int(round(sh * pw / max(1, sw) / 2)) * 2)
    out = subprocess.run(["ffmpeg", "-v", "error", "-ss", f"{t0:.3f}", "-t", f"{max(0.1, span):.3f}", "-i", src, "-map", "0:v:0",
                          "-vf", f"fps={sfps},scale={pw}:{ph}:flags=bilinear", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"],
                         capture_output=True, timeout=900, creationflags=NO_WINDOW)
    raw = out.stdout or b""
    fb = pw * ph * 3
    n = len(raw) // fb
    if not n:
        raise RuntimeError("Couldn't read frames from this clip.")
    return [np.frombuffer(raw[i * fb:(i + 1) * fb], np.uint8).reshape(ph, pw, 3) for i in range(n)], pw, ph


def _centroid(mask):
    import numpy as np
    m = mask.astype(np.float32)
    tot = float(m.sum())
    if tot < 0.002 * m.size * 255:
        return None
    xs = np.arange(m.shape[1], dtype=np.float32)
    return float((m.sum(axis=0) * xs).sum() / tot) / max(1, m.shape[1] - 1)


def _reframe_rvm(frames):
    import numpy as np
    sess, prov = rvm_session()
    rec = [np.zeros((1, 1, 1, 1), np.float32)] * 4
    ds = np.array([1.0], np.float32)
    xs = []
    for f in frames:
        x = f.transpose(2, 0, 1)[None].astype(np.float32) / 255
        sess, (_, pha, *rec) = rvm_run(sess, {"src": x, "r1i": rec[0], "r2i": rec[1], "r3i": rec[2], "r4i": rec[3], "downsample_ratio": ds})
        xs.append(_centroid((pha[0, 0] * 255).clip(0, 255)))
    return xs, "Subject (" + (ai_label() or prov) + ")"


def _reframe_cv(frames):
    import cv2
    import numpy as np
    face = None
    try:
        face = cv2.CascadeClassifier(os.path.join(cv2.data.haarcascades, "haarcascade_frontalface_default.xml"))
        if face.empty():
            face = None
    except Exception:
        face = None
    hog = cv2.HOGDescriptor()
    hog.setSVMDetector(cv2.HOGDescriptor_getDefaultPeopleDetector())
    xs, prev, used = [], None, set()
    for f in frames:
        g = cv2.cvtColor(f, cv2.COLOR_RGB2GRAY)
        W = g.shape[1]
        cx = None
        if face is not None:
            fs = face.detectMultiScale(g, 1.15, 5, minSize=(18, 18))
            if len(fs):
                x, y, w, h = max(fs, key=lambda r: r[2] * r[3])
                cx, _ = (x + w / 2) / W, used.add("face")
        if cx is None:
            rs, ws = hog.detectMultiScale(cv2.cvtColor(f, cv2.COLOR_RGB2BGR), winStride=(8, 8), padding=(8, 8), scale=1.05)
            if len(rs):
                ws = np.ravel(ws) if len(ws) else np.ones(len(rs))
                tot = float(sum(r[2] * r[3] * max(0.05, float(wt)) for r, wt in zip(rs, ws)))
                cx = sum((r[0] + r[2] / 2) * r[2] * r[3] * max(0.05, float(wt)) for r, wt in zip(rs, ws)) / tot / W
                used.add("person")
        if cx is None and prev is not None:
            d = cv2.GaussianBlur(cv2.absdiff(g, prev), (9, 9), 0)
            _, d = cv2.threshold(d, 18, 255, cv2.THRESH_BINARY)
            cx = _centroid(d)
            if cx is not None:
                used.add("motion")
        prev = g
        xs.append(cx)
    return xs, "OpenCV " + (" + ".join(sorted(used)) or "centre")


def reframe_points(cid, t_in, dur_f, speed):
    import numpy as np
    c = CLIPS.get(cid)
    if not c:
        raise ValueError("Unknown clip.")
    w, h, fps, vd, rate = _video_info(c["path"])
    if not w or not h:
        raise ValueError("This clip has no picture.")
    span = dur_f / FPS * speed
    sfps = 4.0
    m = c.get("matte") or {}
    xs, method = None, ""
    if m.get("status") == "ready" and os.path.exists(m.get("path", "")):
        fr, _, _ = _reframe_frames(m["path"], max(0.0, t_in - m.get("vd", 0)), span, m["w"], m["h"], sfps)
        xs, method = [_centroid(f[:, :, 0]) for f in fr], "Subject matte"
    if xs is None:
        fr, _, _ = _reframe_frames(c["path"], t_in, span, w, h, sfps)
        try:
            import onnxruntime  # noqa: F401
            xs, method = _reframe_rvm(fr)
        except Exception:
            xs = None
        if xs is None or all(x is None for x in xs):
            xs, method = _reframe_cv(fr)
    n = len(xs)
    known = [i for i, x in enumerate(xs) if x is not None]
    if not known:
        arr = np.full(n, 0.5)
        method += " - no subject found, centred"
    else:
        arr = np.interp(np.arange(n), known, [xs[i] for i in known])
    # smooth: median then a moving average (~1 s) so the frame glides rather than jitters
    k = 2
    med = np.array([np.median(arr[max(0, i - k):i + k + 1]) for i in range(n)])
    sm = np.convolve(np.pad(med, (2, 2), mode="edge"), np.ones(5) / 5, mode="valid")
    pts, step = [], max(1, int(round(FPS * 0.5)))
    for kf in list(range(0, max(1, int(dur_f)), step)) + [max(0, int(dur_f) - 1)]:
        ts = kf / FPS * speed                       # source seconds from in
        i = min(n - 1, max(0, ts * sfps))
        lo = int(i)
        hi = min(n - 1, lo + 1)
        v = float(sm[lo] + (sm[hi] - sm[lo]) * (i - lo))
        if pts and pts[-1][0] == kf:
            continue
        pts.append([kf, round(min(1.0, max(0.0, v)), 4)])
    return pts, method


@app.post("/api/tl/reframe")
def api_tl_reframe():
    d = request.get_json(force=True) or {}
    try:
        cid = str(d.get("clip") or "")
        c = CLIPS.get(cid)
        if not c or c.get("kind") == "photo":
            raise ValueError("Select a video clip first.")
        t_in = _fnum(d.get("in"), 0, 0, 1e6)
        dur_f = int(_fnum(d.get("dur"), FPS, 1, 1e7))
        speed = _fnum(d.get("speed"), 1, 0.05, 20)
        pts, method = reframe_points(cid, t_in, dur_f, speed)
        return jsonify({"points": pts, "method": method})
    except ValueError as e:
        return err(str(e))
    except Exception as e:
        return err(f"Auto Reframe failed: {e}")



@app.post("/api/tl/color-match")
def api_tl_color_match():
    """Estimate a restrained per-channel match from a subject frame and a still reference."""
    try:
        from PIL import Image
        import numpy as np
        subject_f, reference_f = request.files.get("subject"), request.files.get("reference")
        if not subject_f or not reference_f:
            raise ValueError("Choose a reference image and keep a video clip selected at the playhead.")
        strength = _fnum(request.form.get("strength"), 42, 0, 100) / 100

        def samples(f, alpha_subject=False):
            im = Image.open(f.stream).convert("RGBA")
            im.thumbnail((512, 512), Image.Resampling.LANCZOS)
            px = np.asarray(im, dtype=np.float32)
            keep = px[:, :, 3] > 16 if alpha_subject else px[:, :, 3] > 16
            data = px[:, :, :3][keep] / 255.0
            if len(data) < 32:
                raise ValueError("The selected frame has too few visible pixels to match.")
            return np.quantile(data, [0.1, 0.9], axis=0)

        src, ref = samples(subject_f, True), samples(reference_f)
        gain, lift = [], []
        for i in range(3):
            span = max(0.08, float(src[1, i] - src[0, i]))
            g = min(1.5, max(0.67, float(ref[1, i] - ref[0, i]) / span))
            off = min(0.2, max(-0.2, float(ref[0, i] - src[0, i] * g)))
            gain.append(round(1 + (g - 1) * strength, 5))
            lift.append(round(off * strength, 5))
        return jsonify({"auto": {"gain": gain, "lift": lift}, "strength": round(strength * 100)})
    except ValueError as e:
        return err(str(e))
    except Exception as e:
        return err(f"Color Match failed: {e}")


@app.post("/api/lut")
def api_lut():
    """A .cube LUT for the Timeline's Colour section; returns an id + its grid (the preview applies it too)."""
    f = request.files.get("file")
    if not f or not f.filename.lower().endswith(".cube"):
        return err("Choose a .cube LUT file.")
    lid = uuid.uuid4().hex[:12]
    path = os.path.join(UPLOAD_DIR, lid + ".cube")
    f.save(path)
    try:
        size, data, dmin, dmax = None, [], [0.0, 0.0, 0.0], [1.0, 1.0, 1.0]
        with open(path, encoding="utf-8", errors="replace") as fh:
            for line in fh:
                t = line.strip()
                if not t or t.startswith("#"):
                    continue
                k = t.split()
                if k[0].upper() == "LUT_3D_SIZE":
                    size = int(k[1])
                elif k[0].upper() == "DOMAIN_MIN":
                    dmin = [float(x) for x in k[1:4]]
                elif k[0].upper() == "DOMAIN_MAX":
                    dmax = [float(x) for x in k[1:4]]
                elif k[0].upper() == "LUT_1D_SIZE":
                    raise ValueError("That's a 1D LUT. Use a 3D .cube LUT.")
                elif k[0][0] in "-.0123456789" and len(k) >= 3:
                    data.append([float(k[0]), float(k[1]), float(k[2])])
        if not size or len(data) != size ** 3 or size > 129:
            raise ValueError("That .cube file isn't a readable 3D LUT.")
    except (ValueError, IndexError) as e:
        _rm(path)
        return err(str(e))
    LUTS[lid] = {"path": path, "size": size, "name": f.filename}
    flat = [round(min(1.0, max(0.0, v)), 5) for row in data for v in row]
    return jsonify({"id": lid, "name": f.filename, "size": size, "data": flat, "dmin": dmin, "dmax": dmax})


@app.post("/api/render")
def api_render():
    try:
        plan = validate_plan(request.get_json(force=True) or {})
    except (ValueError, KeyError, TypeError) as e:
        return err(str(e) or "Invalid render plan.")
    if any(j["status"] in ("queued", "rendering") for j in JOBS.values()):
        return err("A render is already running.")
    jid = uuid.uuid4().hex[:12]
    JOBS[jid] = {"status": "queued", "progress": 0.0, "plan": plan, "encoder": "",
                 "started": time.time(),
                 "name": time.strftime("edit_%Y%m%d_%H%M%S.mp4")}
    threading.Thread(target=run_render, args=(jid,), daemon=True).start()
    return jsonify({"id": jid})


@app.get("/api/render/<jid>")
def api_render_status(jid):
    j = JOBS.get(jid)
    if not j:
        return err("Unknown render.", 404)
    status = j["status"]
    if status == "done" and not os.path.exists(j.get("path", "")):
        status = "saved" if j.get("saved") else "expired"
    return jsonify({"status": status, "progress": round(j["progress"], 4),
                    "encoder": j.get("encoder", ""), "error": j.get("error"),
                    "chunk": j.get("chunk"), "chunks": j.get("chunks", 1),
                    "elapsed": round(time.time() - j["started"], 1)})


@app.post("/api/render/<jid>/cancel")
def api_render_cancel(jid):
    j = JOBS.get(jid)
    if j:
        j["cancel"] = True
        proc = j.get("proc")
        if proc and proc.poll() is None:
            proc.kill()
    return jsonify({"ok": True})


NEST_DIR = os.path.join(BASE_DIR, "project_assets", "nested")


@app.post("/api/render/<jid>/adopt")
def api_render_adopt(jid):
    """A project dropped into Kiru as ONE flat clip: its finished render is kept as a file in project_assets/nested
    (so a saved project finds it again) and the page then imports that file like any other media."""
    j = JOBS.get(jid)
    if not j or j["status"] != "done" or not os.path.exists(j.get("path", "")):
        return err("This render is no longer available.", 404)
    d = request.get_json(silent=True) or {}
    name = re.sub(r"[^A-Za-z0-9 _.()\-]+", "_", str(d.get("name") or "Nested project")).strip(" .")[:60] or "Nested project"
    folder = BAKE_DIR if d.get("kind") == "baked" else NEST_DIR      # Send to Timeline (baked): project_assets/baked
    try:
        os.makedirs(folder, exist_ok=True)
        dst = os.path.join(folder, f"{name} {time.strftime('%Y%m%d_%H%M%S')}{os.path.splitext(j['path'])[1]}")
        shutil.move(j["path"], dst)
    except OSError as e:
        return err("The nested clip could not be written: " + str(e), 500)
    JOBS.pop(jid, None)
    return jsonify(path=dst, size=os.path.getsize(dst), name=os.path.basename(dst))


@app.delete("/api/render/<jid>")
def api_render_discard(jid):
    j = JOBS.pop(jid, None)
    if j:
        _rm(j.get("path"))
    return jsonify({"ok": True})


def clip_file(path, text=""):
    """Put a FILE (and, on Windows, a caption as text beside it) on the system clipboard, so it can be pasted straight into
    Discord, a browser's upload field, Explorer... No window is shown. -> None, or a sentence saying why it could not."""
    path = os.path.abspath(path)
    try:
        if os.name == "nt":
            ps = ("Add-Type -AssemblyName System.Windows.Forms;"
                  "$d = New-Object System.Windows.Forms.DataObject;"
                  "$c = New-Object System.Collections.Specialized.StringCollection;"
                  "[void]$c.Add($env:KIRU_CLIP_PATH); $d.SetFileDropList($c);"
                  "if ($env:KIRU_CLIP_TEXT) { $d.SetText($env:KIRU_CLIP_TEXT) };"
                  "[System.Windows.Forms.Clipboard]::SetDataObject($d, $true)")
            r = subprocess.run(["powershell", "-NoProfile", "-NonInteractive", "-STA", "-WindowStyle", "Hidden", "-Command", ps], capture_output=True, text=True, timeout=30,
                               env=dict(os.environ, KIRU_CLIP_PATH=path, KIRU_CLIP_TEXT=text or ""), creationflags=NO_WINDOW)
            return None if r.returncode == 0 else (r.stderr or "PowerShell could not set the clipboard.").strip()[:300]
        if sys.platform == "darwin":
            r = subprocess.run(["osascript", "-e", f'set the clipboard to (POSIX file "{path}")'], capture_output=True, text=True, timeout=30)
            return None if r.returncode == 0 else (r.stderr or "osascript failed").strip()[:300]
        uri = "file://" + path.replace(" ", "%20") + "\n"
        for cmd in (["wl-copy", "--type", "text/uri-list"], ["xclip", "-selection", "clipboard", "-t", "text/uri-list"]):
            if shutil.which(cmd[0]):
                r = subprocess.run(cmd, input=uri, text=True, capture_output=True, timeout=30)
                return None if r.returncode == 0 else (r.stderr or cmd[0] + " failed").strip()[:300]
        return "Install xclip (X11) or wl-clipboard (Wayland) to copy files to the clipboard."
    except Exception as e:
        return str(e)[:300]


@app.post("/api/render/<jid>/copy")
def api_render_copy(jid):
    """Copy Video & Caption: the finished export goes to Exports/ (so it outlives the temp folder) and onto the clipboard as a file."""
    j = JOBS.get(jid)
    if not j or j["status"] != "done":
        return err("This render is no longer available.", 404)
    kept = j.get("kept")
    if not kept or not os.path.exists(kept):
        if not os.path.exists(j.get("path", "")):
            return err("The temp copy is gone (it is deleted after Save). Copy the file from where you saved it.", 404)
        os.makedirs(QUEUE_DIR, exist_ok=True)
        kept = os.path.join(QUEUE_DIR, time.strftime("Kiru_%Y-%m-%d_%H%M%S") + os.path.splitext(j["path"])[1])
        shutil.copy2(j["path"], kept)
        j["kept"] = kept
    cap = str((request.get_json(silent=True) or {}).get("caption") or "")[:2000]
    why = clip_file(kept, cap)
    if why:
        return err(f"The video is saved in the Exports folder, but it could not be put on the clipboard: {why}", 500)
    return jsonify(ok=True, file=kept, caption=bool(cap) and os.name == "nt")


@app.get("/api/render/<jid>/download")
def api_render_download(jid):
    j = JOBS.get(jid)
    if not j or j["status"] != "done" or not os.path.exists(j.get("path", "")):
        return err("This render is no longer available.", 404)
    path = j["path"]

    def stream():
        # Stream it ourselves so we know when the LAST byte went out.
        # Only then is the temp copy deleted - an aborted download keeps it.
        complete = False
        try:
            with open(path, "rb") as fh:
                while True:
                    chunk = fh.read(1024 * 1024)
                    if not chunk:
                        break
                    yield chunk
            complete = True
        finally:
            if complete:
                j["saved"] = True
                _rm(path)

    return Response(stream(), mimetype=j.get("mime", "video/mp4"), headers={
        "Content-Disposition": f'attachment; filename="{j["name"]}"',
        "Content-Length": str(os.path.getsize(path)),
    })
