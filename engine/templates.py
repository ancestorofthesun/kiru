"""The template library: finished edits with empty spots (templates/<id>/template.json), and finding a template's part of a song."""

import json
import os
import re
import sys

from flask import jsonify, request, send_from_directory

from .config import BASE_DIR, ROOT, UPLOAD_DIR, app
from .helpers import err
from .clips import AUDIOS

TPL_DIR = next((d for d in (os.path.join(ROOT, "templates"), os.path.join(getattr(sys, "_MEIPASS", ROOT), "templates")) if os.path.isdir(d)), os.path.join(ROOT, "templates"))
_META = {}
MINE = os.path.join(BASE_DIR, "private_templates")


def _mine(tid):
    """copies made next to the source code (private/) move to the data folder the first time"""
    import shutil
    src, dst = os.path.join(ROOT, "private", tid), os.path.join(MINE, tid)
    if os.path.isdir(src) and not os.path.isdir(dst):
        try:
            shutil.copytree(src, dst)
        except OSError:
            return src
    return dst if os.path.isdir(dst) else None


OWN = os.path.join(BASE_DIR, "my_templates")


def _folder(tid):
    if not re.fullmatch(r"[a-z0-9-]{1,60}", tid or ""):
        return None
    return os.path.join(OWN if tid.startswith("my-") else TPL_DIR, tid)


def _load(tid):
    d = _folder(tid)
    p = d and os.path.join(d, "template.json")
    if not p or not os.path.isfile(p):
        return None
    with open(p, encoding="utf-8") as fh:
        t = json.load(fh)
    for f in t.get("fonts") or []:
        f["url"] = f"/templates/{tid}/{f['file']}"
    for f in t.get("keep") or []:
        f["url"] = f"/templates/{tid}/media/{f['file']}"
    return t


def template_list():
    out = []
    for tid in [x for q in (TPL_DIR, OWN) if os.path.isdir(q) for x in sorted(os.listdir(q)) if (q == OWN) == x.startswith("my-")]:
        d = _folder(tid)
        p = d and os.path.join(d, "template.json")
        if not p or not os.path.isfile(p):
            continue
        key = (tid, os.path.getmtime(p))
        if key not in _META:
            t = _load(tid)
            _META[key] = {"id": tid, "name": t["name"], "orient": t["project"]["orient"], "secs": round(t["frames"] / t.get("fps", 30), 1), "slots": len(t["slots"]), "texts": len(t.get("texts") or []),
                          "cut": sum(1 for s in t["slots"] if s.get("cut")), "tags": t.get("tags") or [], "order": t.get("order", 999), "song": {k: v for k, v in (t.get("song") or {}).items() if k in ("title", "artist", "bpm")},
                          "own": tid.startswith("my-"), "made": t.get("made") or 0, "poster": f"/templates/{tid}/poster.jpg" + (f"?{int(key[1])}" if tid.startswith("my-") else ""), "video": f"/templates/{tid}/preview.mp4" if os.path.isfile(os.path.join(d, "preview.mp4")) else None}
        out.append(_META[key])
    return sorted(out, key=lambda t: (not t["own"], -t["made"], t["order"], t["name"]))


@app.post("/api/templates/own")
def api_template_save():
    """Your own edit as a template: the timeline with its empty spots, plus copies of the clips, the song and the fonts that stay in it."""
    import base64
    import shutil
    import time
    import uuid
    from .clips import CLIPS
    d = request.get_json(force=True) or {}
    P, name = d.get("project"), str(d.get("name") or "").strip()[:60]
    if not name or not isinstance(P, dict) or not isinstance(P.get("clips"), list) or not P["clips"]:
        return err("There is nothing to save yet.")
    tid = "my-" + uuid.uuid4().hex[:10]
    tmp, done = os.path.join(OWN, "_" + tid), os.path.join(OWN, tid)
    try:
        os.makedirs(os.path.join(tmp, "media"))
        keep, fonts = [], []
        for k in (d.get("keep") or [])[:200]:
            c = AUDIOS.get(k.get("id")) if k.get("kind") == "audio" else CLIPS.get(k.get("id"))
            src = c and ((c.get("image") if k.get("kind") == "photo" else None) or c.get("path"))
            if not src or not os.path.isfile(src):
                return err("A clip that stays in the template can’t be found any more. Add it again, then save.")
            f = f"{len(keep)}{os.path.splitext(src)[1].lower()}"
            shutil.copy2(src, os.path.join(tmp, "media", f))
            keep.append({"lid": str(k.get("lid"))[:40], "file": f, "kind": k.get("kind"), "name": str(k.get("name") or f)[:120]})
        for k in (d.get("fonts") or [])[:60]:
            m = re.fullmatch(r"/templates/([a-z0-9-]{1,60})/([A-Za-z0-9 _.-]+\.(?:ttf|otf|woff2))", str(k.get("url") or ""))
            src = m and os.path.join(_folder(m[1]) or "", m[2])
            if src and os.path.isfile(src):
                shutil.copy2(src, os.path.join(tmp, m[2]))
                fonts.append({"family": str(k.get("family"))[:80], "weight": k.get("weight") or 400, "file": m[2]})
        t = {"kiru": 2, "id": tid, "name": name, "fps": 30, "frames": int(d.get("frames") or 0), "project": P, "slots": d.get("slots") or [], "texts": d.get("texts") or [], "fonts": fonts, "keep": keep, "tags": ["mine"], "made": int(time.time())}
        with open(os.path.join(tmp, "template.json"), "w", encoding="utf-8") as fh:
            json.dump(t, fh, ensure_ascii=False)
        img = str(d.get("poster") or "").split(",")[-1]
        with open(os.path.join(tmp, "poster.jpg"), "wb") as fh:
            fh.write(base64.b64decode(img))
        os.replace(tmp, done)
    except OSError as e:
        shutil.rmtree(tmp, ignore_errors=True)
        return err("The template couldn’t be saved: " + (e.strerror or "the disk said no") + ".")
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    return jsonify(id=tid)


@app.post("/api/templates/own/<tid>/delete")
def api_template_delete(tid):
    import shutil
    d = _folder(tid) if tid.startswith("my-") else None
    if not d or not os.path.isdir(d):
        return err("That template isn't there.", 404)
    shutil.rmtree(d, ignore_errors=True)
    return jsonify(ok=True)


@app.get("/templates/<tid>/media/<name>")
def template_media(tid, name):
    d = _folder(tid) if tid.startswith("my-") else None
    if not d or not re.fullmatch(r"\d+\.[a-z0-9]{1,5}", name):
        return err("Not found.", 404)
    return send_from_directory(os.path.join(d, "media"), name, conditional=True)


@app.get("/api/templates")
def api_templates():
    return jsonify(templates=template_list())


@app.get("/api/templates/<tid>")
def api_template(tid):
    t = _load(tid)
    if not t:
        return err("That template isn't there.", 404)
    if t.get("song"):
        t["song"].pop("sig", None)
    d = _mine(tid)
    if d:
        t["mine"] = {"art": {}}
        for f in os.listdir(d):
            b, x = os.path.splitext(f)
            if b == "song" and x in (".m4a", ".mp3", ".wav", ".ogg", ".flac"):
                t["mine"]["song"] = True
            elif x in (".png", ".webp", ".jpg"):
                t["mine"]["art"][b] = f"/templates/mine/{tid}/{f}"
    return jsonify(t)


@app.get("/templates/mine/<tid>/<name>")
def template_mine(tid, name):
    d = _folder(tid) and _mine(tid)
    if not d or not re.fullmatch(r"[A-Za-z0-9_-]+\.(png|webp|jpg)", name):
        return err("Not found.", 404)
    return send_from_directory(d, name, max_age=0)


def _song_entry(uid, p):
    from .song import peaks_low, song_peaks
    peaks, rate, dur = song_peaks(p)
    AUDIOS[uid] = {"path": p, "play_path": p, "name": os.path.basename(p), "duration": dur}
    peaks, rate = peaks_low(peaks, rate)
    return {"id": uid, "url": f"/media/audio/{uid}", "duration": round(dur, 4), "peaks": peaks, "peakRate": rate}


@app.post("/api/templates/<tid>/mysong")
def template_mysong(tid):
    """your own copy of the song, kept next to your own Kiru only"""
    import shutil
    import uuid
    d = _folder(tid) and _mine(tid)
    p = d and next((os.path.join(d, f) for f in os.listdir(d) if os.path.splitext(f)[0] == "song"), None)
    if not p:
        return err("Not found.", 404)
    uid = uuid.uuid4().hex[:12]
    p = shutil.copy2(p, os.path.join(UPLOAD_DIR, uid + os.path.splitext(p)[1]))
    return jsonify(_song_entry(uid, p))


@app.get("/templates/<tid>/<path:name>")
def template_file(tid, name):
    d = _folder(tid)
    if not d or not os.path.isdir(d) or not re.fullmatch(r"[A-Za-z0-9 _.-]+\.(ttf|otf|woff2|png|jpg|webp|svg|mp4|json)", name):
        return err("Not found.", 404)
    own = _mine(tid) if name.endswith((".png", ".webp", ".jpg")) else None
    if own and os.path.isfile(os.path.join(own, "art", name)):
        return send_from_directory(os.path.join(own, "art"), name, max_age=0)
    return send_from_directory(d, name, max_age=3600, conditional=True)


def song_sig(y, sr=22050, fps=10):
    import numpy as np
    hop = sr / fps
    n = 4096
    if len(y) < n:
        return np.zeros((0, 24), np.float32)
    f = np.fft.rfftfreq(n, 1 / sr)
    ok = (f > 60) & (f < 5000)
    note = np.zeros(len(f), int)
    note[ok] = np.round(12 * np.log2(f[ok] / 440)).astype(int) % 12
    band = np.digitize(f, [60, 120, 250, 500, 1000, 1500, 2000, 2800, 3600, 4500, 6000, 8000]) - 1
    M = np.zeros((24, len(f)), np.float32)
    for i in range(12):
        M[i, ok & (note == i)] = 1
        M[12 + i, band == i] = 1
    w = np.hanning(n).astype(np.float32)
    R = []
    for i in (int(k * hop) for k in range(int(max(0, len(y) - n) / hop) + 1)):
        R.append(np.log1p(M @ np.abs(np.fft.rfft(y[i:i + n] * w))))
    s = np.array(R, np.float32)
    s = s - np.apply_along_axis(lambda c: np.convolve(np.pad(c, 7, mode="edge"), np.ones(15) / 15, "valid"), 0, s)
    return s / (np.linalg.norm(s, axis=1, keepdims=True) + 1e-3)


def song_find(sig, full):
    """-> (start in tenths of a second, how sure 0..1)"""
    import numpy as np
    if len(full) < max(8, len(sig) // 2):
        return 0, 0.0
    pad = np.pad(full, ((0, len(sig)), (0, 0)))
    best = np.array([float((sig * pad[i:i + len(sig)]).sum()) / len(sig) for i in range(len(full))])
    i = int(best.argmax())
    rest = np.delete(best, slice(max(0, i - 3), i + 4))
    return i, float(np.clip((best[i] - (rest.max() if len(rest) else 0)) * 4 + best[i] * .6, 0, 1))


def song_speed(sig, y):
    """-> (how much faster the edit plays this song, start in tenths of a second, how sure). Slowed and sped-up versions move in pitch and time together."""
    import numpy as np
    i, sure = song_find(sig, song_sig(y))
    best = (sure, 1.0, i)
    if sure < .4:
        for n in range(-22, 23):
            sp = 2 ** (n / 36)
            if n == 0:
                continue
            i, q = song_find(sig, song_sig(y, 22050 * sp))
            if q > best[0] + .03:
                best = (q, sp, i)
    return best[1], best[2], best[0]


def song_fine(sig, y, at, speed):
    """a finer look around the hit: to about a frame, and the exact speed"""
    import numpy as np
    fine = 0
    src = at * speed
    for steps, spd in (((.06, .03, 0, -.03, -.06), [speed * (1 + d / 1000) for d in range(-36, 37, 6)]), (None, None), (None, None)):
        if speed == 1 and spd:
            continue
        if spd is None:
            spd = [1.0] if speed == 1 else [speed * (1 + d) for d in ([q / 1000 for q in range(-12, 13, 3)] if fine == 0 else (-.002, -.001, 0, .001, .002))]
            steps = [d / 100 for d in (range(-10, 11, 1) if speed == 1 else range(-5, 6) if fine == 0 else range(-2, 3))]
            fine += 1
        else:
            fine = 0
        best = (-9, src, speed)
        for sp in spd:
            sr = 22050 * sp
            for d in steps:
                k = int(src * 22050 + d * 22050)
                if k < 0:
                    continue
                q = song_sig(y[k:k + int(len(sig) / 10 * sr) + 4096], sr)
                n = min(len(q), len(sig))
                if n > 5:
                    v = float((q[:n] * sig[:n]).sum()) / n
                    if v > best[0]:
                        best = (v, src + d, sp)
        _, src, speed = best
    return src / speed, speed


def _respeed(path, speed):
    import subprocess
    import uuid
    uid = uuid.uuid4().hex[:12]
    out = os.path.join(UPLOAD_DIR, uid + ".wav")
    r = subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", path, "-vn", "-af", f"aresample=48000,asetrate={48000 * speed:.3f},aresample=48000", "-ac", "2", "-c:a", "pcm_s16le", out], capture_output=True, timeout=600)
    if r.returncode or not os.path.isfile(out):
        raise RuntimeError("ffmpeg")
    return _song_entry(uid, out)


def song_beats(y, cuts, length):
    """Another song than the one the template was made to: where does it have to start so that its hits fall on the cuts? -> seconds"""
    import numpy as np
    n, hop = 1024, 220
    k = (len(y) - n) // hop
    if k < 200 or not cuts:
        return 0.0
    w, flux, loud, last = np.hanning(n).astype(np.float32), np.zeros(k, np.float32), np.zeros(k, np.float32), None
    for i in range(0, k, 4096):
        idx = np.arange(i, min(k, i + 4096))[:, None] * hop + np.arange(n)[None]
        s = np.log1p(np.abs(np.fft.rfft(y[idx] * w, axis=1))[:, :256])
        d = np.diff(np.vstack([s[:1] if last is None else last, s]), axis=0)
        flux[i:i + len(s)], loud[i:i + len(s)], last = np.maximum(d, 0).sum(1), s.mean(1), s[-1:]
    flux -= np.convolve(flux, np.ones(60) / 60, "same")
    flux = np.convolve(np.maximum(flux, 0), [.25, .5, 1, .5, .25], "same")
    flux /= flux.std() + 1e-6
    at, room = np.array([int(c * 100) for c in cuts if c < length - .1]), max(1, k - int(length * 100))
    mean = np.convolve(loud, np.ones(int(length * 100)), "full")[int(length * 100) - 1:][:room] / (length * 100)
    score = np.array([flux[np.minimum(o + at, k - 1)].mean() for o in range(room)]) + 1.2 * mean / (loud.max() + 1e-6)
    return float(score.argmax()) / 100 + .02


@app.post("/api/templates/<tid>/song")
def api_template_song(tid):
    """Where in this audio file is the part the template uses?"""
    import base64
    import subprocess
    import numpy as np
    t, a = _load(tid), None
    d = request.get_json(force=True) or {}
    a = AUDIOS.get(d.get("audio"))
    if not t or not a:
        return err("Not found.", 404)
    s = (t.get("song") or {}).get("sig")
    if not s and not d.get("cuts"):
        return jsonify(at=0, sure=0)
    sig = np.frombuffer(base64.b64decode(s or ""), np.int8).reshape(-1, 24).astype(np.float32) / 127
    r = subprocess.run(["ffmpeg", "-v", "error", "-i", a["path"], "-t", "900", "-ac", "1", "-ar", "22050", "-f", "f32le", "-"], capture_output=True)
    y = np.frombuffer(r.stdout, np.float32)
    if d.get("cuts"):
        return jsonify(at=round(song_beats(y, [float(c) for c in d["cuts"][:400]], float(d.get("len") or 10)), 3), sure=1, beats=True)
    speed, i, sure = song_speed(sig, y)
    at = i / 10
    if sure > .25:
        at, speed = song_fine(sig, y, at, speed)
    if sure > .25 and abs(speed - 1) > .004:
        try:
            return jsonify(at=round(float(at), 3), sure=round(sure, 2), speed=round(speed, 3), song=_respeed(a["path"], speed))
        except Exception:
            return jsonify(at=0, sure=0)
    return jsonify(at=round(float(at), 3), sure=round(sure, 2))
