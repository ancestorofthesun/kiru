"""Background builder and Animation Maker: frames drawn by the page become a clip."""

import os
import shutil
import subprocess

from flask import jsonify, request, send_file

from .config import app, BASE_DIR, CLIPS, FPS, SONGS
from .helpers import _fnum, err
from .clips import AUDIOS
from .cutouts import _REMBG, _still_mask
from .shell import FLOW_JOBS

# ---------------------------------------------------------------------------- Background builder: the page draws every frame of
# the loop (the same drawing as its live preview) and sends them here as JPEGs; FFmpeg makes the clip that goes into the bin.
BAKE = {}
BAKE_DIR = os.path.join(BASE_DIR, "project_assets", "baked")          # finished backgrounds and baked scenes: kept, projects point at them


@app.post("/api/win/cutout")
def api_win_cutout():
    """Window maker: the object without its background (the picture model) -> RGBA PNG data URL."""
    import base64
    import io as _io
    import numpy as np
    from PIL import Image
    d = request.get_json(force=True) or {}
    u = d.get("img") or ""
    if not u.startswith("data:image/"):
        return err("No picture.", 400)
    im = Image.open(_io.BytesIO(base64.b64decode(u.split(",", 1)[1]))).convert("RGBA")
    try:
        with _REMBG["lock"]:
            m = np.asarray(_still_mask(im.convert("RGB")), np.uint8)
    except Exception as e:
        return err(f"Kiru could not find the object: {e}", 500)
    a = np.minimum(np.asarray(im.getchannel("A")), m)
    im.putalpha(Image.fromarray(a.astype(np.uint8)))
    buf = _io.BytesIO()
    im.save(buf, "PNG")
    return jsonify(img="data:image/png;base64," + base64.b64encode(buf.getvalue()).decode())


@app.post("/api/bake/start")
def api_bake_start():
    import uuid
    d = request.get_json(force=True) or {}
    jid = uuid.uuid4().hex[:12]
    folder = os.path.join(BAKE_DIR, jid)
    os.makedirs(folder, exist_ok=True)
    BAKE[jid] = {"dir": folder, "n": int(_fnum(d.get("n"), 0, 1, 20000)), "fps": 60 if int(_fnum(d.get("fps"), 30, 1, 120)) == 60 else FPS, "alpha": bool(d.get("alpha"))}
    return jsonify(id=jid)


@app.post("/api/bake/<jid>/frame/<int:i>")
def api_bake_frame(jid, i):
    b = BAKE.get(jid)
    if not b or i < 0 or i >= b["n"]:
        return err("Unknown bake.", 404)
    with open(os.path.join(b["dir"], f"f{i:05d}.{'png' if b['alpha'] else 'jpg'}"), "wb") as fh:
        fh.write(request.get_data())
    return jsonify(ok=True)


@app.post("/api/bake/<jid>/drop")
def api_bake_drop(jid):
    b = BAKE.pop(jid, None)
    if b:
        shutil.rmtree(b["dir"], ignore_errors=True)
    return jsonify(ok=True)


@app.post("/api/bake/<jid>/done")
def api_bake_done(jid):
    b = BAKE.get(jid)
    if not b:
        return err("Unknown bake.", 404)
    ext = "png" if b["alpha"] else "jpg"
    have = len([f for f in os.listdir(b["dir"]) if f.endswith("." + ext)])
    if have < b["n"]:
        return err(f"Only {have} of {b['n']} frames arrived.", 400)
    out = os.path.join(BAKE_DIR, f"bg_{jid}.{'mov' if b['alpha'] else 'mp4'}")
    codec = (["-c:v", "prores_ks", "-profile:v", "4444", "-pix_fmt", "yuva444p10le"] if b["alpha"]          # see-through: ProRes 4444 keeps the alpha
             else ["-c:v", "libx264", "-preset", "veryfast", "-crf", "16", "-pix_fmt", "yuv420p", "-movflags", "+faststart"])
    q = request.get_json(silent=True) or {}
    snd = AUDIOS.get(q.get("audio")) or SONGS.get(q.get("audio"))
    song, amap = [], []
    if snd and not b["alpha"]:                      # Animation: the film gets its song, from the beat it starts on, with a soft end
        dur = b["n"] / b["fps"]
        song = ["-ss", f"{_fnum(q.get('at'), 0, 0, 1e6):.4f}", "-t", f"{dur:.4f}", "-i", snd["path"]]
        amap = ["-map", "0:v", "-map", "1:a:0", "-c:a", "aac", "-b:a", "256k", "-af", f"afade=t=out:st={max(0.0, dur - 0.6):.3f}:d=0.6", "-t", f"{dur:.4f}"]
    r = subprocess.run(["ffmpeg", "-v", "error", "-y", "-framerate", str(b["fps"]), "-i", os.path.join(b["dir"], f"f%05d.{ext}"), *song, *codec, *amap, out], capture_output=True, text=True)
    shutil.rmtree(b["dir"], ignore_errors=True)
    BAKE.pop(jid, None)
    if r.returncode != 0 or not os.path.isfile(out):
        return err("The clip could not be made: " + (r.stderr or "")[-300:], 500)
    return jsonify(url=f"/api/bake/file/{os.path.basename(out)}")


@app.get("/api/bake/file/<name>")
def api_bake_file(name):
    p_ = os.path.join(BAKE_DIR, os.path.basename(name))
    if not os.path.isfile(p_):
        return err("Not found.", 404)
    return send_file(p_, mimetype="video/quicktime" if p_.endswith(".mov") else "video/mp4", max_age=0)


@app.get("/media/flow/<key>")
def media_flow(key):
    st = FLOW_JOBS.get(key)
    if isinstance(st, dict) and st.get("status") == "ready" and st.get("path"):
        return send_file(st["path"], mimetype="video/mp4", conditional=True)
    return err("Not found.", 404)


@app.get("/media/scrub/<cid>/<int:h>")
def media_scrub(cid, h):
    st = (CLIPS.get(cid) or {}).get("scrub", {}).get(h)
    if st and st.get("status") == "ready":
        return send_file(st["path"], mimetype="video/mp4", conditional=True)
    return err("Not found.", 404)


@app.get("/media/<kind>/<mid>")
def media(kind, mid):
    if kind == "song" and mid in SONGS:
        return send_file(SONGS[mid]["play_path"], conditional=True)
    if kind == "thumb" and mid in CLIPS and CLIPS[mid].get("thumb"):
        return send_file(CLIPS[mid]["thumb"], mimetype="image/jpeg", conditional=True)
    if kind == "image" and mid in CLIPS and CLIPS[mid].get("image"):          # a photo's original (keeps transparency)
        return send_file(CLIPS[mid]["image"], conditional=True)
    if kind == "clip" and mid in CLIPS and CLIPS[mid]["status"] == "ready":
        c = CLIPS[mid]
        return send_file(c["play_path"], mimetype=c["play_mime"], conditional=True)
    return err("Not found.", 404)
