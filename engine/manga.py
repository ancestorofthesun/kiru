"""Manga Layout Studio: export."""

import hashlib
import json
import os
import re
import shutil
import threading
import time
import uuid

from flask import jsonify, request, send_file

from .config import app, BASE_DIR, CLIPS, EXPORT_DIR, JOBS, SONGS, UPLOAD_DIR, WORK_DIR
from .helpers import spare_name, _fnum, _rm, err, ORIGIN, run
from .song import get_librosa, song_peaks
from .clips import AUDIOS
from .routes import autosave_path, RECENT_DIR, recent_index, RECENT_MAX
from .render_queue import QUEUE_DIR
from .timeline import chan_filter, TL_CHAN, tl_validate
from .effects import run_timeline_render

# ---------------------------------------------------------------------------
# Manga Layout Studio: export. The page draws every page at print size (PNG) and sends them one by one; here they become
#   webtoon: one long PNG / JPG, or WEBTOON Canvas slices (800 px wide, at most 1280 px tall, JPG, in a ZIP)
#   manga (B5) / comic (A4): a PDF of single pages at 300 DPI, a CBZ (sequential JPGs + ComicInfo.xml), or a 300 DPI TIFF
# ---------------------------------------------------------------------------
MS_OUT = os.path.join(QUEUE_DIR, "Manga")
MS_SLICE_W, MS_SLICE_H = 800, 1280


def ms_job_dir(job):
    if not re.fullmatch(r"[a-z0-9]{6,16}", str(job or "")):
        raise ValueError("bad job")
    return os.path.join(UPLOAD_DIR, "ms_" + job)


@app.post("/api/manga/export/page")
def api_ms_page():
    try:
        d = ms_job_dir(request.form.get("job"))
        i = int(request.form.get("i", -1))
        f = request.files.get("file")
        if not f or not 0 <= i < 2000:
            return err("No page.")
        os.makedirs(d, exist_ok=True)
        f.save(os.path.join(d, f"p{i:04d}.png"))
    except (ValueError, OSError) as e:
        return err("Could not take that page: " + str(e))
    return jsonify(ok=True)


def ms_long(files):
    from PIL import Image
    Image.MAX_IMAGE_PIXELS = None
    ims = [Image.open(p).convert("RGB") for p in files]
    W = ims[0].width
    ims = [im if im.width == W else im.resize((W, round(im.height * W / im.width)), Image.LANCZOS) for im in ims]
    out = Image.new("RGB", (W, sum(im.height for im in ims)), "white")
    y = 0
    for im in ims:
        out.paste(im, (0, y))
        y += im.height
    return out


@app.post("/api/manga/export/finish")
def api_ms_finish():
    import io
    import zipfile
    import urllib.parse
    from PIL import Image
    Image.MAX_IMAGE_PIXELS = None
    b = request.get_json(silent=True) or {}
    try:
        d = ms_job_dir(b.get("job"))
    except ValueError:
        return err("Unknown export.")
    files = sorted(os.path.join(d, f) for f in os.listdir(d)) if os.path.isdir(d) else []
    n = int(_fnum(b.get("n"), len(files), 0, 2000))
    if not files or len(files) != n:
        return err("Some pages did not arrive. Try the export again.")
    kind, fmt = str(b.get("kind") or ""), str(b.get("fmt") or "manga")
    dpi = int(_fnum(b.get("dpi"), 300, 72, 1200))
    name = re.sub(r"[^\w\- ]+", "", str(b.get("name") or "manga")).strip()[:60] or "manga"
    os.makedirs(MS_OUT, exist_ok=True)
    stamp = time.strftime("%Y%m%d_%H%M%S")
    try:
        if kind in ("long_png", "long_jpg"):
            im = ms_long(files)
            if im.height > 65000 and kind == "long_jpg":
                return err(f"That episode is {im.height} px tall: JPG stops at 65500 px. Use PNG or the slices.")
            ext = ".png" if kind == "long_png" else ".jpg"
            out = os.path.join(MS_OUT, f"{name}_{stamp}{ext}")
            im.save(out, optimize=True) if ext == ".png" else im.save(out, quality=95, subsampling=0)
            detail = f"{im.width} \u00d7 {im.height} px"
        elif kind == "slices":
            im = ms_long(files)
            if im.width != MS_SLICE_W:
                im = im.resize((MS_SLICE_W, round(im.height * MS_SLICE_W / im.width)), Image.LANCZOS)
            out = os.path.join(MS_OUT, f"{name}_{stamp}_webtoon.zip")
            k = 0
            with zipfile.ZipFile(out, "w", zipfile.ZIP_STORED) as z:
                for y in range(0, im.height, MS_SLICE_H):
                    k += 1
                    part = im.crop((0, y, MS_SLICE_W, min(im.height, y + MS_SLICE_H)))
                    buf = io.BytesIO()
                    part.save(buf, "JPEG", quality=95, subsampling=0)
                    z.writestr(f"{name}_{k:03d}.jpg", buf.getvalue())
            detail = f"{k} slices, {MS_SLICE_W} px wide, at most {MS_SLICE_H} px tall"
        elif kind == "pdf":
            ims = [Image.open(p).convert("RGB") for p in files]
            out = os.path.join(MS_OUT, f"{name}_{stamp}.pdf")
            ims[0].save(out, "PDF", resolution=float(dpi), save_all=True, append_images=ims[1:])
            mm = (ims[0].width / dpi * 25.4, ims[0].height / dpi * 25.4)
            detail = f"{len(ims)} page{'s' if len(ims) != 1 else ''}, {mm[0]:.0f} \u00d7 {mm[1]:.0f} mm at {dpi} DPI"
        elif kind == "cbz":
            out = os.path.join(MS_OUT, f"{name}_{stamp}.cbz")
            rtl = fmt == "manga"
            with zipfile.ZipFile(out, "w", zipfile.ZIP_STORED) as z:
                for k, p in enumerate(files, 1):
                    buf = io.BytesIO()
                    Image.open(p).convert("RGB").save(buf, "JPEG", quality=92, dpi=(dpi, dpi))
                    z.writestr(f"{k:03d}.jpg", buf.getvalue())
                z.writestr("ComicInfo.xml", '<?xml version="1.0" encoding="utf-8"?>\n<ComicInfo>\n'
                           f"  <Title>{name}</Title>\n  <PageCount>{len(files)}</PageCount>\n"
                           f"  <Manga>{'YesAndRightToLeft' if rtl else 'No'}</Manga>\n</ComicInfo>\n")
            detail = f"{len(files)} JPG page{'s' if len(files) != 1 else ''}" + (", right-to-left" if rtl else "")
        elif kind == "tiff":
            ims = [Image.open(p).convert("RGB") for p in files]
            out = os.path.join(MS_OUT, f"{name}_{stamp}.tif")
            ims[0].save(out, "TIFF", save_all=True, append_images=ims[1:], compression="tiff_lzw", dpi=(dpi, dpi))
            detail = f"{len(ims)} page{'s' if len(ims) != 1 else ''}, {dpi} DPI, lossless"
        else:
            return err("Unknown export kind.")
    except Exception as e:                                  # noqa: BLE001
        return err("Could not build the file: " + str(e), 500)
    finally:
        shutil.rmtree(d, ignore_errors=True)
    nm = os.path.basename(out)
    return jsonify(ok=True, path=out, name=nm, detail=detail, url="/api/manga/file/" + urllib.parse.quote(nm))


@app.get("/api/manga/file/<path:name>")
def api_ms_file(name):
    p = os.path.join(MS_OUT, os.path.basename(name))
    if not os.path.isfile(p):
        return err("Not found.", 404)
    return send_file(p, as_attachment=True, download_name=os.path.basename(p))


@app.post("/api/audio/<aid>/beats")
def api_audio_beats(aid):
    """Beat markers for the Timeline (snapping): librosa beats of the whole file."""
    a = AUDIOS.get(aid) or (SONGS.get(aid))
    if not a:
        return err("Unknown audio.", 404)
    return _beats_of(a)


@app.post("/api/clip/<cid>/beats")
def api_clip_beats(cid):
    """The same beat detection on a video clip's own sound (Timeline: Auto-detect beats on a clip)."""
    c = CLIPS.get(cid)
    if not c:
        return err("Unknown clip.", 404)
    if not c.get("audio"):
        return err("This clip has no sound.")
    return _beats_of(c)


def _beats_of(a):
    try:
        librosa = get_librosa()
        import numpy as np
        wav = os.path.join(WORK_DIR, uuid.uuid4().hex + ".wav")
        out = run(["ffmpeg", "-v", "error", "-y", "-i", a["path"], "-vn", "-ac", "1", "-ar", "22050", "-f", "wav", wav], timeout=600)
        if out.returncode != 0:
            raise RuntimeError(out.stderr[-300:])
        try:
            y, sr = librosa.load(wav, sr=22050, mono=True)
        finally:
            _rm(wav)
        env = librosa.onset.onset_strength(y=y, sr=sr, hop_length=512)
        tempo, beats = librosa.beat.beat_track(onset_envelope=env, sr=sr, hop_length=512, trim=False)
        times = [round(float(t), 4) for t in librosa.frames_to_time(np.asarray(beats, dtype=int), sr=sr, hop_length=512)]
        return jsonify({"beats": times, "bpm": round(float(np.atleast_1d(tempo)[0]) if np.size(tempo) else 0.0, 1)})
    except Exception as e:
        return err(str(e))


@app.post("/api/tl/adopt_song/<sid>")
def api_tl_adopt_song(sid):
    """Send to Timeline: the Beat Sync song becomes an audio item of the Timeline bin (same file, no second upload)."""
    song = SONGS.get(sid)
    if not song:
        return err("Song not found - load it again.", 404)
    AUDIOS[sid] = {"path": song["path"], "play_path": song.get("play_path") or song["path"], "name": song["name"], "duration": song["duration"]}
    return jsonify({"id": sid, "name": song["name"], "url": f"/media/audio/{sid}", "duration": round(song["duration"], 4)})


@app.post("/api/song/from_audio/<aid>")
def api_song_from_audio(aid):
    """Send to Beat Sync: an audio item of the Timeline bin becomes the Beat Sync song (the reverse of adopt_song)."""
    a = AUDIOS.get(aid)
    if not a:
        return err("That audio is not loaded any more - import it again.", 404)
    try:
        peaks, rate, dur = song_peaks(a["path"])
    except Exception as e:
        return err(str(e))
    SONGS[aid] = {"path": a["path"], "play_path": a.get("play_path") or a["path"], "name": a["name"], "duration": dur}
    return jsonify({"id": aid, "name": a["name"], "url": f"/media/song/{aid}", "duration": round(dur, 4), "peaks": peaks, "peakRate": rate,
                    "path": ORIGIN.get(aid, "")})


@app.get("/api/disk")
def api_disk():
    """Room on the drive the export is written to, against a rough size of this export (for the warning before rendering)."""
    secs = _fnum(request.args.get("secs"), 10, 0, 86400)
    fmt = request.args.get("fmt") or "h264"
    scale = _fnum(request.args.get("scale"), 1, 0.1, 4)
    per_s = {"prores": 22e6, "hevc": 2.0e6, "vp9": 2.0e6}.get(fmt, 2.6e6) * scale * scale      # bytes per second of video, on the generous side
    need = secs * (2.6e6 + (per_s if fmt != "h264" else 0)) + secs * 0.4e6 + 150e6                # the H.264 master + the chosen format + work files
    try:
        os.makedirs(EXPORT_DIR, exist_ok=True)
        free = shutil.disk_usage(EXPORT_DIR).free
    except OSError:
        return jsonify(ok=True, free=None)
    drive = os.path.splitdrive(os.path.abspath(EXPORT_DIR))[0] or os.path.abspath(EXPORT_DIR)
    return jsonify(ok=free > max(need * 1.5, 1.0e9), free=free, need=int(need), drive=drive)


ASSET_DIR = os.path.join(BASE_DIR, "project_assets")      # the pictures of saved projects (Image Editor layers, overlay pictures): one file each, named by its content
_ASSET_EXT = {"image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp", "image/gif": ".gif"}


@app.post("/api/asset")
def api_asset_put():
    """A picture that belongs to a saved project. The .kiru file only keeps its name (a hash of the bytes), so it stays tiny."""
    raw = request.get_data()
    if not raw or len(raw) > 120_000_000:
        return err("Empty or too big.", 413)
    ext = _ASSET_EXT.get((request.headers.get("Content-Type") or "").split(";")[0].strip().lower(), ".png")
    aid = hashlib.sha1(raw).hexdigest()[:24] + ext
    try:
        os.makedirs(ASSET_DIR, exist_ok=True)
        p = os.path.join(ASSET_DIR, aid)
        if not os.path.isfile(p) or os.path.getsize(p) != len(raw):
            tmp = spare_name(p)
            with open(tmp, "wb") as fh:
                fh.write(raw)
            os.replace(tmp, p)
    except OSError as e:
        return err("The picture could not be stored: " + str(e), 500)
    return jsonify(id=aid)


@app.get("/api/asset/<aid>")
def api_asset_get(aid):
    if not re.fullmatch(r"[0-9a-f]{24}\.(png|jpg|webp|gif)", aid or ""):
        return err("Unknown picture.", 404)
    p = os.path.join(ASSET_DIR, aid)
    if not os.path.isfile(p):
        return err("That picture is not on this PC any more.", 404)
    return send_file(p, max_age=0)


CLIPBOARD_FILE = os.path.join(BASE_DIR, "clipboard.kiru_clip")     # what was last copied (a Timeline clip or an Image Editor layer): readable by any Kiru window


@app.route("/api/clipboard", methods=["GET", "POST"])
def api_clipboard():
    """Copy in one project (or one Kiru window), paste in another: the copied clip / layer is kept in a small file next to Kiru."""
    if request.method == "POST":
        raw = request.get_data()
        if not raw or len(raw) > 80_000_000:
            return err("Too big for the shared clipboard.", 413)
        if len(raw) < 4_000_000:
            try:
                o = json.loads(raw)
                md = o.get("media") if isinstance(o, dict) else None
                if isinstance(md, dict) and md.get("id") and not (md.get("path") and os.path.isfile(str(md["path"]))):
                    src = AUDIOS.get(md["id"]) if md.get("kind") == "audio" else CLIPS.get(md["id"])
                    p = src and (ORIGIN.get(md["id"]) or src.get("image") or src.get("path"))
                    if p and os.path.isfile(p):
                        md["path"] = os.path.abspath(p)
                        md["size"] = md.get("size") or os.path.getsize(p)
                        raw = json.dumps(o).encode("utf-8")
            except (ValueError, TypeError):
                pass
        try:
            tmp = spare_name(CLIPBOARD_FILE)
            with open(tmp, "wb") as fh:
                fh.write(raw)
            os.replace(tmp, CLIPBOARD_FILE)
        except OSError as e:
            return err("The clipboard file could not be written: " + str(e), 500)
        return jsonify(ok=True)
    if not os.path.isfile(CLIPBOARD_FILE):
        return jsonify({})
    try:
        with open(CLIPBOARD_FILE, "rb") as fh:
            return app.response_class(fh.read(), mimetype="application/json")
    except OSError:
        return jsonify({})


@app.route("/api/autosave", methods=["GET", "POST", "DELETE"])
def api_autosave():
    AUTOSAVE_FILE = autosave_path()
    if request.method == "DELETE":
        _rm(AUTOSAVE_FILE)
        return jsonify(ok=True)
    if request.method == "POST":
        raw = request.get_data()
        if not raw or len(raw) > 400_000_000:
            return err("Nothing to save.")
        try:
            tmp = spare_name(AUTOSAVE_FILE)
            with open(tmp, "wb") as fh:
                fh.write(raw)
            os.replace(tmp, AUTOSAVE_FILE)                 # never a half-written file
        except OSError as e:
            return err("Auto-save could not write its file: " + str(e), 500)
        return jsonify(ok=True, saved=time.time())
    if not os.path.isfile(AUTOSAVE_FILE):
        return jsonify(exists=False)
    if request.args.get("data") != "1":
        return jsonify(exists=True, saved=os.path.getmtime(AUTOSAVE_FILE), size=os.path.getsize(AUTOSAVE_FILE))
    return send_file(AUTOSAVE_FILE, mimetype="application/json", max_age=0)


@app.route("/api/recent", methods=["GET", "POST"])
def api_recent():
    """The 5 most recent projects. POST {name, data}: remember this one (saved or opened just now)."""
    if request.method == "GET":
        return jsonify(projects=[{"file": e["file"], "name": e.get("name"), "ts": e.get("ts"), "info": e.get("info", "")} for e in recent_index()])
    d = request.get_json(silent=True) or {}
    data = d.get("data")
    if not isinstance(data, dict) or data.get("app") != "kiru":
        return err("Not a Kiru project.")
    name = re.sub(r"[\x00-\x1f]", " ", str(d.get("name") or "project.kiru"))[:80].strip() or "project.kiru"
    safe = re.sub(r"[^A-Za-z0-9 _.()\-]+", "_", name).strip(" .")[:70] or "project.kiru"
    try:
        os.makedirs(RECENT_DIR, exist_ok=True)
        with open(os.path.join(RECENT_DIR, safe), "w", encoding="utf-8") as fh:
            json.dump(data, fh)
        lst = [{"file": safe, "name": name, "ts": time.time(), "info": str(d.get("info") or "")[:120]}] + [e for e in recent_index() if e.get("file") != safe]
        for e in lst[RECENT_MAX:]:
            _rm(os.path.join(RECENT_DIR, e["file"]))
        with open(os.path.join(RECENT_DIR, "index.json"), "w", encoding="utf-8") as fh:
            json.dump(lst[:RECENT_MAX], fh)
    except OSError as e:
        return err("Could not remember this project: " + str(e), 500)
    return jsonify(ok=True)


@app.get("/api/recent/<path:fn>")
def api_recent_get(fn):
    e = next((x for x in recent_index() if x.get("file") == fn), None)
    if not e:
        return err("That project is no longer in the list.", 404)
    return send_file(os.path.join(RECENT_DIR, e["file"]), mimetype="application/json", max_age=0)


@app.post("/api/tl/loudness")
def api_tl_loudness():
    """Normalize: measure how loud one timeline clip is (integrated loudness, LUFS) and answer the gain that brings it to the target."""
    d = request.get_json(force=True) or {}
    m = AUDIOS.get(d.get("media")) if d.get("kind") == "audio" else CLIPS.get(d.get("media"))
    if not m or not m.get("path") or (d.get("kind") != "audio" and not m.get("audio")):
        return err("That clip has no sound to measure.")
    t0 = _fnum(d.get("in"), 0, 0, 1e6) + (m.get("v0", 0) if d.get("kind") != "audio" else 0)
    dur = _fnum(d.get("dur"), 1, 0.05, 36000)
    target = _fnum(d.get("target"), -14, -40, -5)
    af = "aformat=sample_rates=48000:channel_layouts=stereo" + chan_filter(d.get("chan") if d.get("chan") in TL_CHAN else "stereo", _fnum(d.get("pan"), 0, -100, 100)) + ",ebur128=peak=none"
    try:
        out = run(["ffmpeg", "-hide_banner", "-nostats", "-ss", f"{t0:.6f}", "-t", f"{dur:.6f}", "-i", m["path"], "-vn", "-af", af, "-f", "null", "-"], timeout=180)
    except Exception as e:                                  # noqa: BLE001
        return err("Could not measure the loudness: " + str(e))
    tail = out.stderr[out.stderr.rfind("Summary:"):] if "Summary:" in out.stderr else ""
    mm = re.search(r"I:\s*(-?[0-9.]+|-inf)\s*LUFS", tail)
    if not mm or mm.group(1) == "-inf" or float(mm.group(1)) < -69:
        return err("That clip is silent (or too short to measure), so there is nothing to normalize.")
    lufs = float(mm.group(1))
    return jsonify({"lufs": round(lufs, 2), "gain": round(max(-40.0, min(40.0, target - lufs)), 2), "target": target})


@app.post("/api/tl/render")
def api_tl_render():
    try:
        tl = tl_validate(request.get_json(force=True) or {})
    except (ValueError, KeyError, TypeError) as e:
        return err(str(e) or "Invalid timeline.")
    if any(j["status"] in ("queued", "rendering") for j in JOBS.values()):
        return err("A render is already running.")
    jid = uuid.uuid4().hex[:12]
    JOBS[jid] = {"status": "queued", "progress": 0.0, "tl": tl, "plan": None, "encoder": "",
                 "started": time.time(), "name": time.strftime("timeline_%Y%m%d_%H%M%S.mp4")}
    threading.Thread(target=run_timeline_render, args=(jid,), daemon=True).start()
    return jsonify({"id": jid})
