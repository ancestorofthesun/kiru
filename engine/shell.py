"""The window's own page (the tab bar) and the routes of the editor."""

import hashlib
import importlib.util
import json
import os
import re
import shutil
import socket
import subprocess
import sys
import threading
import time
import uuid

from flask import Response, jsonify, request

from . import config
from .page import PAGE, SHELL
from .config import app, BASE_DIR, CLIPS, FPS, JOBS, PHOTO_SECONDS, PORT, SONGS, UPLOAD_DIR, WORK_DIR
from .files import ai_idle_free, janitor_loop, mem_sweep
from .helpers import (
    spare_name, _fnum, _rm, err, LOCAL_EXT, media_upload, NO_WINDOW, ORIGIN, probe, run, save_upload, tool_version)
from .song import analyze_song, BOOT, get_librosa, PEAK_DIR, song_peaks, song_peaks_low, warm_up_librosa
from .clips import (
    audio_needs_play_copy, AUDIOS, browser_playable, clip_json, convert_still, make_master, make_proxy,
    make_thumb, master_mode, video_has_alpha, video_offset)
from .render import nvenc_available
from .transitions import has_filter, IMAGE_EXT, retime
from .cutouts import _REFINE_AI
from .routes import locale_dirs, locale_read, SETTINGS_FILE, settings_load

# ---------------------------------------------------------------------------
# The window's own page: the tab bar and one frame per tab. Every tab is a complete Kiru (Beat Sync, Timeline, Image
# Editor) with its own project; switching tabs only shows another frame, nothing is reloaded. This page also shows the
# question that is asked when Kiru is started while it is already open.
# ---------------------------------------------------------------------------

SHELL_Q = {"seq": 0, "cmds": [], "answers": {}, "seen": 0.0}
SHELL_LOCK = threading.Lock()


@app.get("/shell")
def shell_page():
    return Response(SHELL, mimetype="text/html")


@app.post("/api/shell/cmd")
def api_shell_cmd():
    """The launcher (Kiru started again) asks the window that is open to do something: "ask" (show the question),
    "tab" (open a new tab) or "focus" (come to the front). -> the id to wait for an answer on."""
    cmd = str((request.get_json(silent=True) or {}).get("cmd") or "")
    if cmd not in ("ask", "tab", "focus"):
        return err("Unknown command.")
    with SHELL_LOCK:
        SHELL_Q["seq"] += 1
        cid = SHELL_Q["seq"]
        SHELL_Q["cmds"] = SHELL_Q["cmds"][-20:] + [{"id": cid, "cmd": cmd, "t": time.time()}]
    return jsonify(id=cid, shell=time.time() - SHELL_Q["seen"] < 3.0)


# ---- Discord status ("Using Timeline" on your profile). Off unless a file discord.txt with a Discord Application ID is
# there: next to Kiru, or next to kiru.spec when Kiru is built (it is then packed into the app). It talks only to the Discord
# program on this PC, and says only which tool is open: never a project, song or file name.
PRESENCE_TEXT = {
    "video": ("Using Beat Sync", "Cutting an edit to the beat"),
    "timeline": ("Using Timeline", "Editing a video"),
    "image": ("Using Image Editor", "Making a picture"),
    "puppet": ("Using Puppet", "Making a character dance"),
    "animation": ("Using Animation", "Animating a scene"),
}
PRESENCE_LINK = "https://github.com/ancestorofthesun/kiru"
PRESENCE_ICON = "https://raw.githubusercontent.com/ancestorofthesun/kiru/main/brand/kiru-app-icon-512.png"
PRESENCE = {"id": None, "mode": "", "on": False, "t0": int(time.time())}


def presence_id():
    for d in (BASE_DIR, getattr(sys, "_MEIPASS", BASE_DIR)):
        try:
            with open(os.path.join(d, "discord.txt"), encoding="utf-8-sig", errors="replace") as fh:
                m = re.search(r"\b\d{17,20}\b", fh.read(2000))
        except OSError:
            continue
        if m:
            return m.group(0)
    return ""


def presence_mode(mode):
    PRESENCE["mode"] = mode
    if PRESENCE["id"] is None:
        PRESENCE["id"] = presence_id()
    if PRESENCE["id"] and not PRESENCE["on"]:
        PRESENCE["on"] = True
        threading.Thread(target=presence_loop, daemon=True, name="presence").start()


class PresencePipe:
    """The local connection to the Discord program: a named pipe on Windows, a socket elsewhere. Raises OSError when Discord is not there."""

    def __init__(self, client_id):
        self.f = None
        for n in range(10):
            try:
                if os.name == "nt":
                    self.f = open(rf"\\.\pipe\discord-ipc-{n}", "r+b", buffering=0)
                else:
                    base = next((os.environ[k] for k in ("XDG_RUNTIME_DIR", "TMPDIR", "TMP", "TEMP") if os.environ.get(k)), "/tmp")
                    sk = socket.socket(socket.AF_UNIX)
                    try:
                        sk.connect(os.path.join(base, f"discord-ipc-{n}"))
                        self.f = sk.makefile("rwb", buffering=0)
                    finally:
                        sk.close()                              # (the file keeps the connection)
                break
            except OSError:
                continue
        if self.f is None:
            raise OSError("Discord is not open")
        try:
            op, _ = self.ask(0, {"v": 1, "client_id": client_id})
            if op != 1:
                raise OSError("Discord did not accept the Application ID")
        except Exception:
            self.close()
            raise

    def _read(self, n):
        out = b""
        while len(out) < n:
            got = self.f.read(n - len(out))
            if not got:
                raise OSError("Discord was closed")
            out += got
        return out

    def send(self, op, body):
        raw = json.dumps(body).encode("utf-8")
        self.f.write(op.to_bytes(4, "little") + len(raw).to_bytes(4, "little") + raw)      # one write: Discord reads it as one message

    def ask(self, op, body):
        self.send(op, body)
        while True:
            head = self._read(8)
            got, raw = int.from_bytes(head[:4], "little"), self._read(int.from_bytes(head[4:], "little"))
            data = json.loads(raw or b"{}")
            if got != 3:                                        # 3 = Discord asks whether we are still there
                return got, data
            self.send(4, data)

    def show(self, mode):
        a, b = PRESENCE_TEXT[mode]
        act = {"details": a, "state": b, "timestamps": {"start": PRESENCE["t0"]}, "assets": {"large_image": PRESENCE_ICON, "large_text": "Kiru"},
               "buttons": [{"label": "Get Kiru (free)", "url": PRESENCE_LINK}]}
        op, data = self.ask(1, {"cmd": "SET_ACTIVITY", "args": {"pid": os.getpid(), "activity": act}, "nonce": uuid.uuid4().hex})
        if op == 2:
            raise OSError("Discord closed the connection")
        if data.get("evt") == "ERROR":
            print("[kiru] Discord status:", (data.get("data") or {}).get("message"))

    def close(self):
        try:
            self.f.close()
        except Exception:
            pass


def presence_loop():
    pipe, shown, at = None, "", 0.0
    while True:
        try:
            if pipe is None:
                pipe, shown = PresencePipe(PRESENCE["id"]), ""
            if PRESENCE["mode"] != shown or time.time() - at > 20:          # (again now and then: that is how a restarted Discord is noticed)
                shown = PRESENCE["mode"]
                pipe.show(shown)
                at = time.time()
                time.sleep(3)                                               # Discord takes 5 changes in 20 seconds
        except Exception:
            if pipe is not None:
                pipe.close()
            pipe = None
            time.sleep(12)                                                  # Discord is closed: look again in a while
        time.sleep(1)


@app.get("/api/shell/poll")
def api_shell_poll():
    try:
        since = int(request.args.get("since", 0))
    except ValueError:
        since = 0
    SHELL_Q["seen"] = time.time()
    if request.args.get("mode") in PRESENCE_TEXT:
        presence_mode(request.args["mode"])
    if since < 0:
        return jsonify(last=SHELL_Q["seq"], cmds=[])
    return jsonify(last=SHELL_Q["seq"], cmds=[c for c in SHELL_Q["cmds"] if c["id"] > since and time.time() - c["t"] < 120])


@app.route("/api/shell/answer", methods=["GET", "POST"])
def api_shell_answer():
    if request.method == "POST":
        d = request.get_json(silent=True) or {}
        if str(d.get("answer")) in ("window", "tab", "switch"):
            SHELL_Q["answers"][int(d.get("id") or 0)] = str(d["answer"])
        return jsonify(ok=True)
    try:
        cid = int(request.args.get("id", 0))
    except ValueError:
        cid = 0
    t0 = time.time()
    while time.time() - t0 < 20:                           # (the launcher waits here while the question is on screen)
        if cid in SHELL_Q["answers"]:
            return jsonify(answer=SHELL_Q["answers"].pop(cid))
        time.sleep(0.15)
    return jsonify(answer=None, shell=time.time() - SHELL_Q["seen"] < 3.0)


@app.route("/")
def index():
    """The window's page with the tab bar; a tab's own page (?frame=1), a helper page (?nest=1), a browser tab of the old kind (?tab=...)
    and ?solo=1 get the editor itself. KIRU_SOLO=1 makes the editor the start page (no tab bar)."""
    q = request.args
    if not (os.environ.get("KIRU_SOLO") == "1" or any(k in q for k in ("frame", "nest", "tab", "solo"))):
        return Response(SHELL, mimetype="text/html")
    boot = json.dumps(settings_load(), ensure_ascii=True).replace("</", "<\\/")
    return Response(PAGE.replace("/*KIRU_SETTINGS*/", "window.KIRU_SETTINGS=" + boot + ";", 1), mimetype="text/html")


def start_warmups(delay=0.0):
    """The background jobs every start needs (clean-up loop, loading the sound-analysis library, the encoder check, Kiru
    self-test). Started once. The desktop window asks for them only after the editor is on screen, so nothing heavy runs
    while the window is still coming up."""
    from .background import ai_boot, AI_STATE
    if BOOT["started"]:
        return
    BOOT["started"] = True

    def go():
        for fn in (janitor_loop, warm_up_librosa, nvenc_available):
            threading.Thread(target=fn, daemon=True).start()
        if os.environ.get("KIRU_SKIP_AI_TEST") != "1":
            threading.Thread(target=ai_boot, daemon=True).start()
        else:
            AI_STATE["tested"] = True
    if delay > 0:
        tm = threading.Timer(delay, go)
        tm.daemon = True
        tm.start()
    else:
        go()


@app.post("/api/ready")
def api_ready():
    """The page tells the engine that its loading screen has faded and the editor is showing."""
    start_warmups(1.5)
    return jsonify(ok=True)


@app.post("/api/mem/release")
def api_mem_release():
    """A tab was closed, or the Image Editor was left: what that page had running is stopped (a template analysis, a
    tracking job, an export that was still on its screen) and the cut-out models are dropped from memory. They load
    again by themselves when they are next needed. Exports that run in the background queue are not touched."""
    from .cut_tracking import TRACK_JOBS
    from .voice import voice_free
    d = request.get_json(silent=True, force=True) or {}
    stopped = 0
    for key, table in (("render", JOBS), ("track", TRACK_JOBS)):
        j = table.get(d.get(key)) if isinstance(d.get(key), str) else None
        if j and not j.get("cancel") and j.get("status") not in ("done", "error", "cancelled"):
            j["cancel"] = True
            p = j.get("proc")
            try:
                if p and p.poll() is None:
                    p.kill()
            except Exception:
                pass
            stopped += 1
    models = False
    if d.get("voice"):
        try:
            models = bool(voice_free())
        except Exception:
            pass
    if d.get("models"):
        try:
            models = bool(ai_idle_free(0))
            _REFINE_AI.clear()
        except Exception:
            pass
    import gc
    gc.collect()
    return jsonify({"ok": True, "stopped": stopped, "models": models})


@app.post("/api/cache/purge")
def api_cache_purge():
    """Settings > Purge Cache: the small playback copies (1/2 and 1/4 proxies), the waveform cache and leftovers of clips that
    are gone are deleted, the cut-out models are dropped from memory. Everything is made again by itself when it is needed.
    The files a clip needs to play at all are kept."""
    from .voice import voice_free
    freed, files = 0, 0

    def drop(p):
        nonlocal freed, files
        try:
            n = os.path.getsize(p)
            os.remove(p)
            freed += n
            files += 1
        except OSError:
            pass
    for cid, c in list(CLIPS.items()):
        sc = c.get("scrub") or {}
        if any((st or {}).get("status") == "processing" for st in sc.values()):
            continue                                        # (one is being made right now: left alone)
        for h in list(sc):
            drop(os.path.join(UPLOAD_DIR, f"{cid}_s{h}.mp4"))
        c["scrub"] = {}
    try:
        for fn in os.listdir(UPLOAD_DIR):
            m = re.match(r"^(.+)_(s\d+|proxy)\.mp4$", fn)
            if m and m.group(1) not in CLIPS:
                drop(os.path.join(UPLOAD_DIR, fn))
    except OSError:
        pass
    try:
        for fn in os.listdir(PEAK_DIR):
            drop(os.path.join(PEAK_DIR, fn))
    except OSError:
        pass
    try:
        vp = os.path.join(BASE_DIR, "_cache", "voice_preview")       # "Hello, this is how I sound." clips: made again on the next click
        for fn in os.listdir(vp):
            drop(os.path.join(vp, fn))
    except OSError:
        pass
    models = False
    try:
        models = bool(ai_idle_free(0))
        _REFINE_AI.clear()
        models = bool(voice_free()) or models
    except Exception:
        pass
    try:
        mem_sweep()
    except Exception:
        pass
    import gc
    gc.collect()
    return jsonify({"ok": True, "freed_mb": round(freed / 1048576, 1), "files": files, "models": models})


@app.post("/api/settings")
def api_settings():
    body = request.get_json(force=True, silent=True)
    if not isinstance(body, dict) or len(json.dumps(body)) > 400000:
        return err("Bad settings.")
    try:
        tmp = spare_name(SETTINGS_FILE)
        with open(tmp, "w", encoding="utf-8") as fh:
            json.dump(body, fh)
        os.replace(tmp, SETTINGS_FILE)
    except OSError as e:
        return err(f"Could not save the settings: {e}", 500)
    return jsonify(ok=True)


def default_language():
    """The language Kiru starts in until you pick one in Settings: the one chosen in the installer (language.txt next to
    Kiru), otherwise the language of the computer if Kiru has it, otherwise English."""
    for d in (BASE_DIR, os.path.dirname(os.path.abspath(sys.executable))):
        for fn in ("language.ini", "language.txt"):          # the installer writes language.ini ([Kiru] language=sv)
            try:
                with open(os.path.join(d, fn), encoding="utf-8-sig", errors="replace") as fh:
                    txt = fh.read()
            except OSError:
                continue
            m = re.search(r"(?im)^\s*language\s*=\s*([a-z]{2,3})\b", txt) or re.fullmatch(r"\s*([A-Za-z]{2,3})\s*", txt)
            code = m.group(1).lower() if m else ""
            if code == "en" or (code and locale_read(code)):
                return code
    sysl = ""
    try:
        if os.name == "nt":
            import ctypes, locale as _loc
            sysl = _loc.windows_locale.get(ctypes.windll.kernel32.GetUserDefaultUILanguage(), "")
        else:
            sysl = os.environ.get("LC_ALL") or os.environ.get("LC_MESSAGES") or os.environ.get("LANG") or ""
            if not sysl and sys.platform == "darwin":
                sysl = subprocess.run(["defaults", "read", "-g", "AppleLanguages"], capture_output=True, text=True, timeout=3).stdout.replace("(", "").replace('"', "").strip().split(",")[0].strip()
    except Exception:
        sysl = ""
    code = sysl.replace("-", "_").split("_")[0].split(".")[0].lower()
    return code if code and code != "en" and locale_read(code) else "en"


@app.get("/api/i18n")
def api_i18n_list():
    """The languages Kiru can show: English (built in) plus every locales/<code>.json."""
    seen, out = {"en"}, [{"code": "en", "name": "English", "count": 0}]
    for d in locale_dirs():
        for fn in sorted(os.listdir(d)):
            code = fn[:-5]
            if fn.endswith(".json") and code not in seen:
                j = locale_read(code)
                if j:
                    seen.add(code)
                    out.append({"code": code, "name": str(j.get("name") or code), "count": len(j["strings"])})
    return jsonify(languages=out, default=default_language())


@app.get("/api/i18n/<code>")
def api_i18n(code):
    j = locale_read(code)
    if not j:
        return err("No such language file.", 404)
    return jsonify(code=code, name=j.get("name") or code, strings=j["strings"], patterns=j.get("patterns") or {})


@app.route("/api/status")
def api_status():
    return jsonify({
        "app": "kiru", "version": "1.3.1", "port": PORT, "pid": os.getpid(), "shell": time.time() - SHELL_Q["seen"] < 3.0,
        "ffmpeg": tool_version("ffmpeg"),
        "ffprobe": tool_version("ffprobe"),
        "librosa": importlib.util.find_spec("librosa") is not None,
        "text": has_filter("drawtext"),
        "output": f"{config.OUTPUT_W}x{config.OUTPUT_H}",
        "fps": FPS,
    })


@app.post("/api/song")
def api_song():
    """Step 0: upload only. Returns the waveform for the range picker -
    nothing is analyzed until the user picks a range."""
    f = media_upload()
    if not f or not f.filename:
        return err("No file received.")
    uid, path = save_upload(f, UPLOAD_DIR)
    try:
        info = probe(path)
        if not any(s.get("codec_type") == "audio" for s in info.get("streams", [])):
            raise RuntimeError("That file has no audio track.")
        play_path = path
        if audio_needs_play_copy(f.filename, info):
            play_path = os.path.join(UPLOAD_DIR, uid + "_play.wav")
            r = run(["ffmpeg", "-v", "error", "-y", "-i", path, "-vn", "-ac", "2",
                     "-ar", "44100", play_path])
            if r.returncode != 0:
                raise RuntimeError("Could not convert audio for playback.")
        peaks, rate, dur = song_peaks(path)
    except Exception as e:
        _rm(path)
        return err(str(e))
    SONGS[uid] = {"path": path, "play_path": play_path, "name": f.filename, "duration": dur}
    return jsonify({"id": uid, "name": f.filename, "url": f"/media/song/{uid}",
                    "duration": round(dur, 4), "peaks": peaks, "peakRate": rate, "path": ORIGIN.get(uid, "")})


_SPECS = None


def system_specs():
    """What this PC has, for the automatic performance profile. Read once; nothing leaves the machine."""
    global _SPECS
    if _SPECS is not None:
        return _SPECS
    import platform
    sp = {"os": platform.system() + " " + platform.release(), "threads": os.cpu_count() or 0, "cpu": "", "ram_gb": 0, "gpu": "", "vram_mb": 0}
    try:
        if os.name == "nt":
            import ctypes
            import winreg

            class MS(ctypes.Structure):
                _fields_ = [("dwLength", ctypes.c_ulong), ("dwMemoryLoad", ctypes.c_ulong)] + [(n, ctypes.c_ulonglong) for n in
                            ("ullTotalPhys", "ullAvailPhys", "ullTotalPageFile", "ullAvailPageFile", "ullTotalVirtual", "ullAvailVirtual", "ullAvailExtendedVirtual")]
            ms = MS()
            ms.dwLength = ctypes.sizeof(MS)
            ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(ms))
            sp["ram_gb"] = round(ms.ullTotalPhys / 2 ** 30, 1)
            with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, r"HARDWARE\DESCRIPTION\System\CentralProcessor\0") as k:
                sp["cpu"] = str(winreg.QueryValueEx(k, "ProcessorNameString")[0]).strip()
        else:
            sp["ram_gb"] = round(os.sysconf("SC_PAGE_SIZE") * os.sysconf("SC_PHYS_PAGES") / 2 ** 30, 1)
            with open("/proc/cpuinfo", encoding="utf-8", errors="replace") as fh:
                for line in fh:
                    if line.lower().startswith("model name"):
                        sp["cpu"] = line.split(":", 1)[1].strip()
                        break
    except Exception:
        pass
    if not sp["cpu"]:
        sp["cpu"] = platform.processor() or ""
    try:
        r = run(["nvidia-smi", "--query-gpu=name,memory.total", "--format=csv,noheader,nounits"], timeout=6)
        if r.returncode == 0 and r.stdout.strip():
            name, _, mem = r.stdout.strip().splitlines()[0].partition(",")
            sp["gpu"], sp["vram_mb"] = name.strip(), int(float(mem.strip() or 0))
    except Exception:
        pass
    if not sp["gpu"] and os.name == "nt":                 # Intel / AMD: the names Windows itself shows, from the registry (nothing is started)
        try:
            import winreg
            names = []
            base = r"SYSTEM\CurrentControlSet\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}"
            for i in range(8):
                try:
                    with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, base + rf"\{i:04d}") as k:
                        n = str(winreg.QueryValueEx(k, "DriverDesc")[0]).strip()
                        if n and not re.search(r"Basic|Virtual|Remote|Parsec|Meta ", n, re.I):
                            names.append(n)
                            try:
                                sp["vram_mb"] = max(sp["vram_mb"], int(int(winreg.QueryValueEx(k, "HardwareInformation.qwMemorySize")[0]) / 2 ** 20))
                            except (OSError, ValueError, TypeError):
                                pass
                except OSError:
                    continue
            names.sort(key=lambda n: 0 if re.search(r"RTX|GTX|Radeon RX|Radeon Pro|Arc", n, re.I) else 1)      # (a laptop with two: the strong one counts)
            sp["gpu"] = names[0] if names else ""
        except Exception:
            pass
    try:
        sp["nvenc"] = bool(nvenc_available())
    except Exception:
        sp["nvenc"] = False
    _SPECS = sp
    return sp


@app.get("/api/specs")
def api_specs():
    return jsonify(system_specs())


def wants_light_preview(w, h, fps, tier):
    """Low-end: anything above 720p (or 60+ fps) gets a light preview copy. Balanced: only 4K. High-end: never.
    The export always reads the original file."""
    short = min(int(w or 0), int(h or 0))
    if tier == "low":
        return short > 720 or (fps or 0) > 61
    if tier == "mid":
        return short > 1440
    return False


@app.post("/api/project/check")
def api_project_check():
    """Autosave / project restore: which of these uploads does this run still have?"""
    from .timeline import TL_MAX_CLIPS
    body = request.get_json(force=True) or {}
    return jsonify({"song": body.get("song") in SONGS, "audios": {a: a in AUDIOS for a in (body.get("audios") or [])[:400] if isinstance(a, str)},
                    "clips": {c: (clip_json(c) if c in CLIPS else None) for c in (body.get("clips") or [])[:TL_MAX_CLIPS] if isinstance(c, str)}})


@app.post("/api/project/locate")
def api_project_locate():
    """Opening a saved project: where are its media files now? Each item is checked at the path the project remembers,
    then looked for by name (same size preferred) in 'folder' and in the folders where other files were found."""
    body = request.get_json(force=True) or {}
    items = [i for i in (body.get("items") or [])[:600] if isinstance(i, dict) and i.get("name")]
    folder = str(body.get("folder") or "").strip().strip('"')
    found, dirs = {}, []
    for it in items:
        p = str(it.get("path") or "")
        if p and os.path.isfile(p):
            found[str(it.get("key"))] = {"path": os.path.abspath(p), "size": os.path.getsize(p)}
            d = os.path.dirname(os.path.abspath(p))
            if d not in dirs:
                dirs.append(d)
    if folder and not os.path.isdir(folder):
        return jsonify({"found": found, "error": "That folder does not exist on this PC."})
    want = {}
    for it in items:
        if str(it.get("key")) not in found:
            want.setdefault(str(it["name"]).lower(), []).append(it)
    if want:
        index, seen = {}, 0                      # file name -> paths, from the given folder (deep) and the known ones (flat)
        roots = ([(folder, 6)] if folder else []) + [(d, 0) for d in dirs[:12]]
        for root, depth in roots:
            base = root.rstrip(os.sep).count(os.sep)
            for cur, sub, files in os.walk(root):
                if cur.count(os.sep) - base >= depth:
                    sub[:] = []
                for fn in files:
                    seen += 1
                    if fn.lower() in want and os.path.splitext(fn)[1].lower() in LOCAL_EXT:
                        index.setdefault(fn.lower(), []).append(os.path.join(cur, fn))
                if seen > 60000:
                    break
        for name, its in want.items():
            for it in its:
                c = index.get(name) or []
                size = int(it.get("size") or 0)
                best = next((q for q in c if size and os.path.getsize(q) == size), c[0] if c else None)
                if best:
                    found[str(it.get("key"))] = {"path": os.path.abspath(best), "size": os.path.getsize(best)}
    return jsonify({"found": found})


@app.post("/api/song/silent")
def api_song_silent():
    """Template scaffold without music yet: a silent track as long as the template (replaced when a song is loaded)."""
    dur = _fnum((request.get_json(force=True) or {}).get("duration"), 10, 2, 900)
    uid = uuid.uuid4().hex
    path = os.path.join(UPLOAD_DIR, uid + ".wav")
    r = run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo", "-t", f"{dur:.3f}", path])
    if r.returncode != 0:
        return err("Could not create the silent track.")
    SONGS[uid] = {"path": path, "play_path": path, "name": "No music yet", "duration": dur, "silent": True}
    n = int(dur * 100)
    return jsonify({"id": uid, "name": "No music yet", "url": f"/media/song/{uid}", "duration": round(dur, 4), "peaks": [0] * n, "peakRate": 100, "silent": True})


@app.get("/api/song/<sid>/loud")
@app.get("/api/audio/<sid>/loud")
def api_song_loud(sid):
    """How loud a song is (LUFS), so the preview can play every song at a comfortable level."""
    a = SONGS.get(sid) or AUDIOS.get(sid)
    if not a or a.get("silent"):
        return jsonify(lufs=None)
    if a.get("lufs") is None:
        r = run(["ffmpeg", "-hide_banner", "-nostats", "-i", a["path"], "-vn", "-af", "aresample=22050,ebur128=framelog=quiet", "-f", "null", "-"], timeout=120)
        m = re.findall(r"I:\s+(-?[\d.]+) LUFS", r.stderr or "")
        a["lufs"] = float(m[-1]) if m else None
    return jsonify(lufs=a["lufs"])


@app.post("/api/song/<sid>/analyze")
def api_song_analyze(sid):
    song = SONGS.get(sid)
    if not song:
        return err("Song not found - load it again.", 404)
    body = request.get_json(force=True) or {}
    if song.get("silent"):                             # nothing to analyse: one section, no beats
        a0 = max(0.0, _fnum(body.get("start"), 0, 0, 1e6))
        b0 = min(song["duration"], _fnum(body.get("end"), song["duration"], 0, 1e6))
        return jsonify({"a0": a0, "b0": b0, "bpm": 0, "beats": [], "macros": [{"start": a0, "end": b0, "label": "Template", "energy": 0.5}]})
    try:
        a = max(0.0, float(body.get("start", 0)))
        b = min(song["duration"], float(body.get("end", song["duration"])))
    except (TypeError, ValueError):
        return err("Bad start/end time.")
    if b - a < 2:
        return err("Pick a range of at least 2 seconds.")
    try:
        analysis = analyze_song(song["path"], a, b)
    except Exception as e:
        return err(str(e))
    song["analysis"] = analysis
    return jsonify(analysis)


@app.post("/api/song/<sid>/intro_beats")
def api_song_intro_beats(sid):
    """Beats of the part of the song BEFORE the selection (for the Intro Sequence)."""
    song = SONGS.get(sid)
    if not song:
        return err("Song not found - load it again.", 404)
    end = min(song["duration"], max(0.0, float((request.get_json(force=True) or {}).get("end", 0))))
    if end < 1.0:
        return jsonify({"beats": [], "bpm": 0})
    try:
        librosa = get_librosa()
        import numpy as np
        wav = os.path.join(WORK_DIR, uuid.uuid4().hex + ".wav")
        out = run(["ffmpeg", "-v", "error", "-y", "-t", f"{end:.4f}", "-i", song["path"], "-vn",
                   "-ac", "1", "-ar", "22050", "-f", "wav", wav], timeout=600)
        if out.returncode != 0:
            raise RuntimeError(out.stderr[-300:])
        try:
            y, sr = librosa.load(wav, sr=22050, mono=True)
        finally:
            _rm(wav)
        env = librosa.onset.onset_strength(y=y, sr=sr, hop_length=512)
        tempo, beats = librosa.beat.beat_track(onset_envelope=env, sr=sr, hop_length=512, trim=False)
        rms = librosa.feature.rms(y=y, hop_length=512)[0]
        beats = [b for b in np.asarray(beats, dtype=int) if rms[max(0, b - 2):b + 3].mean() >= 0.02 * (rms.max() + 1e-9)]
        times = [round(float(t), 4) for t in librosa.frames_to_time(np.array(beats, dtype=int), sr=sr, hop_length=512)]
        return jsonify({"beats": times, "bpm": round(float(np.atleast_1d(tempo)[0]) if np.size(tempo) else 0.0, 1)})
    except Exception as e:
        return err(str(e))


@app.post("/api/clip")
def api_clip():
    f = media_upload()
    if not f or not f.filename:
        return err("No file received.")
    uid, path = save_upload(f, UPLOAD_DIR)
    try:
        info = probe(path)
        mode = master_mode(info)
        if mode:
            path, info = make_master(uid, path, info, mode)
        v = next((s for s in info.get("streams", []) if s.get("codec_type") == "video"
                  and not (s.get("disposition") or {}).get("attached_pic")), None)
        if not v:
            raise RuntimeError("That file has no video track.")
        dur = float(info.get("format", {}).get("duration") or v.get("duration") or 0)
        w, h = int(v.get("width") or 0), int(v.get("height") or 0)
        rot = 0
        for sd in v.get("side_data_list", []) or []:
            if "rotation" in sd:
                rot = int(sd["rotation"])
        rot = rot or int((v.get("tags") or {}).get("rotate", 0) or 0)
        if abs(rot) % 180 == 90:
            w, h = h, w
    except Exception as e:
        _rm(path)
        return err(str(e))
    ext = os.path.splitext(f.filename or "")[1].lower()
    fmt_name = info.get("format", {}).get("format_name", "")
    kind = "gif" if (ext == ".gif" or fmt_name == "gif") else \
           "photo" if (ext in IMAGE_EXT or fmt_name.endswith("_pipe") or fmt_name == "image2") else "video"
    if kind != "video":
        CLIPS[uid] = {"path": path, "play_path": path, "play_mime": "video/mp4", "name": f.filename,
                      "duration": PHOTO_SECONDS, "width": w, "height": h, "audio": False, "fps": 30.0,
                      "kind": kind, "status": "processing"}
        make_thumb(uid)
        threading.Thread(target=convert_still, args=(uid,), daemon=True).start()
        return jsonify(clip_json(uid))
    mime = browser_playable(info)
    has_audio = any(st.get("codec_type") == "audio" for st in info.get("streams", []))
    light = False
    try:
        num, den = (v.get("avg_frame_rate") or v.get("r_frame_rate") or "30/1").split("/")
        vfps = float(num) / float(den) if float(den) else 30.0
    except (ValueError, ZeroDivisionError):
        vfps = 30.0
    CLIPS[uid] = {"path": path, "play_path": path, "play_mime": mime or "video/mp4",
                  "name": f.filename, "duration": round(dur, 3), "width": w, "height": h,
                  "audio": has_audio, "fps": round(vfps, 3) if 1 < vfps < 241 else 30.0,
                  "codec": v.get("codec_name", ""), "pct": 0, "v0": 0 if mime else video_offset(info, v),
                  "status": "ready" if mime else "processing", "alpha_video": video_has_alpha(v)}
    if mime and wants_light_preview(w, h, CLIPS[uid]["fps"], request.form.get("tier", "")):
        light = True                                   # plays as it is, but this PC is better off with a small copy
        CLIPS[uid].update(status="processing", v0=video_offset(info, v))
    make_thumb(uid)
    if not mime or light:
        threading.Thread(target=make_proxy, args=(uid,), daemon=True).start()
    return jsonify(clip_json(uid))


def manga_panels(img, rtl=True):
    """The panels of a manga page as boxes (x, y, w, h) in reading order. OpenCV only, nothing is learned or downloaded.
    1. the gutter colour is read from the page's edge (white pages, and black ones for flashback pages)
    2. the gutter is everything of that colour that is connected to the edge of the page; the rest is "solid": panels with
       their insides (a white speech bubble inside a panel is not connected to the gutter, so it stays part of the panel)
    3. the page is cut along rows and columns that are mostly gutter. "Mostly", so a bubble or a sword that reaches across
       the gutter does not glue two panels together
    4. what is left of each piece is split by its outer contours (panels divided by a slanted gutter) and trimmed to its panel"""
    import cv2
    import numpy as np
    H0, W0 = img.shape[:2]
    k = 1200.0 / max(H0, W0) if max(H0, W0) > 1200 else 1.0
    c3 = img if img.ndim == 3 else cv2.cvtColor(img, cv2.COLOR_GRAY2BGR)
    if k < 1:
        c3 = cv2.resize(c3, (int(W0 * k), int(H0 * k)), interpolation=cv2.INTER_AREA)
    H, W = c3.shape[:2]
    edge = np.concatenate([c3[:6].reshape(-1, 3), c3[-6:].reshape(-1, 3), c3[:, :6].reshape(-1, 3), c3[:, -6:].reshape(-1, 3)])
    page = np.median(edge, axis=0)                          # the page's own colour: white, black, or a tinted paper
    gut = (np.abs(c3.astype(np.int16) - page.astype(np.int16)).max(axis=2) < 26).astype(np.uint8)
    n, lab = cv2.connectedComponents(gut, connectivity=4)
    on_edge = np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))
    on_edge = on_edge[on_edge > 0]
    if not len(on_edge):
        return []
    solid = (~np.isin(lab, on_edge)).astype(np.uint8)
    solid = cv2.morphologyEx(solid, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_RECT, (3, 3)))     # single stray pixels
    MIN_W, MIN_H, MIN_A = 0.12 * W, 0.07 * H, 0.022 * W * H

    def trim(x0, y0, x1, y1):
        """The box of the panel inside this region: rows / columns that are mostly solid."""
        sub = solid[y0:y1, x0:x1]
        if not sub.size:
            return None
        rows, cols = sub.mean(axis=1), sub.mean(axis=0)
        ry, cx = np.flatnonzero(rows > 0.3), np.flatnonzero(cols > 0.3)
        if not len(ry) or not len(cx):
            return None
        return [x0 + int(cx[0]), y0 + int(ry[0]), x0 + int(cx[-1]) + 1, y0 + int(ry[-1]) + 1]

    def cut(x0, y0, x1, y1, depth=0):
        sub = solid[y0:y1, x0:x1]
        if depth < 6 and sub.size:
            for axis in (1, 0):                             # rows first (a page reads top to bottom), then columns
                prof = sub.mean(axis=axis)
                free, ln = prof < 0.3, len(prof)
                need = max(4, 0.006 * (H if axis == 1 else W))
                cuts, run = [], None
                for i in range(ln):
                    if free[i]:
                        run = i if run is None else run
                    else:
                        if run is not None and run > 0 and i - run >= need:
                            cuts.append((run + i) // 2)
                        run = None
                if cuts:
                    out, prev = [], 0
                    for c in cuts + [ln]:
                        out += cut(x0, y0 + prev, x1, y0 + c, depth + 1) if axis == 1 else cut(x0 + prev, y0, x0 + c, y1, depth + 1)
                        prev = c
                    return out
        cs, _h = cv2.findContours(np.ascontiguousarray(sub), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)       # no straight gutter left: separate shapes
        big = [cv2.boundingRect(c) for c in cs]
        big = [b for b in big if b[2] >= MIN_W and b[3] >= MIN_H and b[2] * b[3] >= MIN_A]
        if len(big) >= 2:                                   # each keeps its outline, so the crop can leave the neighbour out
            return [[x0 + b[0], y0 + b[1], x0 + b[0] + b[2], y0 + b[1] + b[3], c + np.array([[[x0, y0]]])]
                    for c, b in ((c, cv2.boundingRect(c)) for c in cs) if b[2] >= MIN_W and b[3] >= MIN_H and b[2] * b[3] >= MIN_A]
        t = trim(x0, y0, x1, y1)
        return [t] if t else []

    bx = [b for b in cut(0, 0, W, H) if (b[2] - b[0]) >= MIN_W and (b[3] - b[1]) >= MIN_H and (b[2] - b[0]) * (b[3] - b[1]) >= MIN_A]
    if len(bx) == 1 and (bx[0][2] - bx[0][0]) * (bx[0][3] - bx[0][1]) > 0.8 * W * H:
        return []                                           # one picture that fills the page: not a page of panels
    bx.sort(key=lambda b: b[1])
    rows = []                                               # reading order: rows from the top, inside a row right to left (manga) or left to right
    for b in bx:
        for r in rows:
            top, bot = min(q[1] for q in r), max(q[3] for q in r)
            if min(bot, b[3]) - max(top, b[1]) > 0.5 * min(bot - top, b[3] - b[1]):
                r.append(b)
                break
        else:
            rows.append([b])
    out = []
    for r in rows:
        for b in sorted(r, key=lambda q: -q[0] if rtl else q[0]):
            out.append((int(b[0] / k), int(b[1] / k), int(round((b[2] - b[0]) / k)), int(round((b[3] - b[1]) / k)),
                        (b[4].astype("float32") / k).astype("int32") if len(b) > 4 else None, [int(v) for v in page]))
    return out


def still_clip(path, name, origin=None):
    """A picture file as a Beat Sync clip (the same road an imported photo takes). It works on a copy in the upload folder."""
    import cv2
    im = cv2.imread(path, cv2.IMREAD_UNCHANGED)
    h, w = im.shape[:2]
    uid = uuid.uuid4().hex[:12]
    if os.path.dirname(os.path.abspath(path)) != os.path.abspath(UPLOAD_DIR):
        work = os.path.join(UPLOAD_DIR, uid + (os.path.splitext(path)[1].lower() or ".png"))
        shutil.copyfile(path, work)
        path = work
    CLIPS[uid] = {"path": path, "play_path": path, "play_mime": "video/mp4", "name": name, "duration": PHOTO_SECONDS, "width": w, "height": h,
                  "audio": False, "fps": 30.0, "kind": "photo", "status": "processing"}
    if origin:
        ORIGIN[uid] = origin
    make_thumb(uid)
    threading.Thread(target=convert_still, args=(uid,), daemon=True).start()
    return uid


@app.post("/api/manga/panels")
def api_manga_panels():
    """Manga Mode: one page in, its panels out - each panel is its own picture clip, in reading order.
    The panel pictures are kept in project_assets/panels, so a saved project finds them again."""
    from .manga import ASSET_DIR
    f = media_upload()
    if not f or not f.filename:
        return err("No file received.")
    uid, path = save_upload(f, UPLOAD_DIR)
    try:
        import cv2
        img = cv2.imread(path, cv2.IMREAD_COLOR)
        if img is None:
            raise RuntimeError("That picture could not be read.")
        boxes = manga_panels(img, request.form.get("rtl", "1") != "0")
        stem = os.path.splitext(os.path.basename(f.filename))[0][:60]
        if len(boxes) < 2:                                  # not a page of panels: it stays one picture
            cid = still_clip(path, f.filename, ORIGIN.get(uid))
            return jsonify({"panels": [clip_json(cid)], "found": 0})
        d = os.path.join(ASSET_DIR, "panels")
        os.makedirs(d, exist_ok=True)
        with open(path, "rb") as fh:
            tag = hashlib.sha1(fh.read()).hexdigest()[:10]
        out = []
        for i, (x, y, w, h, cnt, gcol) in enumerate(boxes):
            p = os.path.join(d, f"{tag}_p{i + 1:02d}.png")
            crop = img[max(0, y):y + h, max(0, x):x + w].copy()
            if cnt is not None:                             # a panel with a slanted side: what lies outside its outline becomes gutter
                import numpy as np
                m = np.zeros(crop.shape[:2], dtype=np.uint8)
                cv2.drawContours(m, [cnt - np.array([[[x, y]]], dtype="int32")], -1, 255, -1)
                m = cv2.dilate(m, cv2.getStructuringElement(cv2.MORPH_RECT, (5, 5)))
                crop[m == 0] = gcol
            if not os.path.isfile(p):
                cv2.imwrite(p, crop)
            out.append(clip_json(still_clip(p, f"{stem} - panel {i + 1}.png", p)))
        _rm(path)
        return jsonify({"panels": out, "found": len(boxes), "boxes": [b[:4] for b in boxes], "size": [img.shape[1], img.shape[0]]})
    except Exception as e:
        _rm(path)
        return err(str(e))


@app.post("/api/clip/<cid>/cancel")
def api_clip_cancel(cid):
    """Cancel an import: the preview conversion (FFmpeg) of this clip is stopped at once."""
    c = CLIPS.get(cid)
    if c and c.get("status") == "processing":
        c["cancelled"] = True
        for holder in [c] + list((c.get("scrub") or {}).values()):
            pr = holder.get("proc")
            if pr and pr.poll() is None:
                try:
                    pr.kill()
                except Exception:
                    pass
        c.update(status="error", error="Cancelled.")
    return jsonify(ok=True)


@app.post("/api/reveal")
def api_reveal():
    """Show a bin item's file in Explorer / Finder / the file manager (only files Kiru itself knows)."""
    d = request.get_json(silent=True) or {}
    mid = d.get("id")
    m = AUDIOS.get(mid) if d.get("kind") == "audio" else CLIPS.get(mid)
    path = ORIGIN.get(mid) or (m or {}).get("path")
    if not path or not os.path.exists(path):
        return err("That file is not on this PC any more.")
    path = os.path.abspath(path)
    try:
        if sys.platform == "win32":
            subprocess.Popen(["explorer", "/select,", path])
        elif sys.platform == "darwin":
            subprocess.Popen(["open", "-R", path])
        else:
            subprocess.Popen(["xdg-open", os.path.dirname(path)])
    except Exception as e:                                  # noqa: BLE001
        return err("Could not open the folder: " + str(e))
    return jsonify(ok=True, path=path, original=mid in ORIGIN)


@app.post("/api/clip/<cid>/frame.png")
def api_clip_frame_png(cid):
    """Export one source-resolution RGBA frame, merging Kiru's existing removal matte when requested."""
    from .background import parse_bgr
    clip = CLIPS.get(cid)
    # Ordinary uploaded video records omit `kind`; clip_json intentionally
    # exposes those records as video by default. Keep the same default here.
    if not clip or clip.get("status") != "ready" or clip.get("kind", "video") != "video":
        state = "missing" if not clip else f"status={clip.get('status')}, kind={clip.get('kind', 'video')}"
        return err(f"Frame export needs a ready video clip ({state}).")
    try:
        data = request.get_json(force=True) or {}
        t = _fnum(data.get("t"), 0, 0, max(0, float(clip.get("duration") or 0) - 0.001))
        source_seek = t + float(clip.get("v0") or 0)
        bgr = parse_bgr(data.get("bgr"))
        png = extract_video_frame_png(cid, clip, t, bgr)
        return Response(png, mimetype="image/png", headers={"Cache-Control": "no-store"})
    except Exception as e:
        return err(str(e) or "Could not export that frame.")


def extract_video_frame_png(cid, clip, t, bgr=None):
    """Shared source-resolution frame extraction for snapshots and Freeze Frame."""
    from .background import _video_info, bgr_matte_clip, bgr_matte_filters, matte_state
    source_seek = float(t) + float(clip.get("v0") or 0)
    cmd = ["ffmpeg", "-v", "error", "-y", "-ss", f"{source_seek:.6f}", "-i", clip["path"]]
    if bgr:
        # Reuse the normal RVM matte cache and wait for its exact refined version.
        state = matte_state(cid, bgr["expand"], bgr["clean"], start=True, model=bgr.get("model", "auto"))
        deadline = time.monotonic() + 600
        while state.get("status") == "processing" and time.monotonic() < deadline:
            time.sleep(0.1)
            state = matte_state(cid, bgr["expand"], bgr["clean"], start=False, model=bgr.get("model", "auto"))
        if state.get("status") != "ready":
            if state.get("status") == "processing":
                raise RuntimeError("Background removal is still processing. Wait for it to finish, then save the frame again.")
            raise RuntimeError(state.get("error") or "Background removal could not prepare this frame.")
        matte = bgr_matte_clip(cid, bgr, clip.get("name") or "this clip")
        frame_w, frame_h = int(clip.get("width") or 0), int(clip.get("height") or 0)
        if frame_w < 1 or frame_h < 1:
            frame_w, frame_h = _video_info(clip["path"])[:2]
        cmd += ["-ss", f"{float(t) + float(matte.get('v0') or 0):.6f}", "-i", matte["path"]]
        graph = ("[0:v]format=rgba,split[src][alphasrc];[alphasrc]alphaextract[originalalpha];"
                 f"[1:v]select=eq(n\\,0),scale={frame_w}:{frame_h}:flags=bilinear," + bgr_matte_filters(bgr) + "[matte];"
                 "[originalalpha][matte]blend=all_mode=multiply[alpha];[src][alpha]alphamerge,format=rgba[out]")
        cmd += ["-filter_complex", graph, "-map", "[out]"]
    else:
        cmd += ["-map", "0:v:0", "-vf", "select=eq(n\\,0),format=rgba"]
    cmd += ["-frames:v", "1", "-c:v", "png", "-pix_fmt", "rgba", "-f", "image2pipe", "-"]
    r = subprocess.run(cmd, capture_output=True, timeout=180, creationflags=NO_WINDOW)
    if r.returncode or not (r.stdout or b"").startswith(b"\x89PNG\r\n\x1a\n"):
        raise RuntimeError((r.stderr or b"").decode("utf-8", "replace")[-600:] or "FFmpeg could not decode that frame.")
    return r.stdout


@app.post("/api/clip/<cid>/freeze")
def api_clip_freeze(cid):
    """Freeze Frame: one exact frame of a video clip becomes a picture in the bin (and behaves like any imported picture)."""
    from .background import parse_bgr
    c = CLIPS.get(cid)
    if not c or c.get("status") != "ready" or c.get("kind", "video") != "video":
        return err("Freeze Frame works on video clips.")
    d = request.get_json(silent=True) or {}
    t = _fnum(d.get("t"), 0, 0, max(0.0, (c.get("duration") or 0) - 0.5 / FPS))
    uid = uuid.uuid4().hex[:12]
    path = os.path.join(UPLOAD_DIR, uid + ".png")
    try:
        bgr = parse_bgr(d.get("bgr"))
        with open(path, "wb") as out:
            out.write(extract_video_frame_png(cid, c, t, bgr))
    except Exception as e:
        _rm(path)
        return err("Could not create Freeze Frame: " + (str(e) or "frame extraction failed"))
    mm, ss = divmod(int(t), 60)
    CLIPS[uid] = {"path": path, "play_path": path, "play_mime": "video/mp4",
                  "name": f"{os.path.splitext(c.get('name') or 'clip')[0]} (freeze {mm}:{ss:02d}).png",
                  "duration": PHOTO_SECONDS, "width": c["width"], "height": c["height"], "audio": False, "fps": 30.0,
                  "kind": "photo", "status": "processing"}
    make_thumb(uid)
    threading.Thread(target=convert_still, args=(uid,), daemon=True).start()
    return jsonify(clip_json(uid))


@app.get("/api/clip/<cid>")
def api_clip_status(cid):
    if cid not in CLIPS:
        return err("Unknown clip.", 404)
    return jsonify(clip_json(cid))


@app.get("/api/clip/<cid>/peaks")
def api_clip_peaks(cid):
    """Waveform of a video clip's sound (for its audio on A1 / A2), aligned with its first picture."""
    c = CLIPS.get(cid)
    if not c or not c.get("audio"):
        return err("No sound in that clip.", 404)
    full = request.args.get("full") == "1"
    try:
        peaks, rate, _ = song_peaks(c["path"]) if full else song_peaks_low(c["path"])
    except Exception as e:
        return err(str(e))
    cut = int(round(c.get("v0", 0) * rate))
    return jsonify({"peaks": peaks[cut:], "peakRate": rate, "full": full})


@app.get("/api/audio/<aid>/peaks")
def api_audio_peaks(aid):
    """The full waveform of an audio file of the Timeline (asked for when the timeline is zoomed in)."""
    a = AUDIOS.get(aid) or SONGS.get(aid)
    if not a:
        return err("That audio is not loaded any more.", 404)
    try:
        peaks, rate, _ = song_peaks(a["path"])
    except Exception as e:
        return err(str(e))
    return jsonify({"peaks": peaks, "peakRate": rate, "full": True})


SCRUB_H = (540, 270)
SCRUB_SEM = threading.Semaphore(1)       # one at a time, so editing stays responsive


def make_scrub(cid, h):
    """Low-res, every-frame-a-keyframe copy for smooth scrubbing in the Timeline (½ / ¼ playback).
    Same frame timing and start as the normal preview, so it shows the same frames."""
    c = CLIPS.get(cid)
    if not c:
        return
    st = c.setdefault("scrub", {})[h]
    out = os.path.join(UPLOAD_DIR, f"{cid}_s{h}.mp4")
    with SCRUB_SEM:
        if cid not in CLIPS:
            return
        vf = f"scale=-2:'min({h},ih)':flags=bilinear,scale=trunc(iw/2)*2:trunc(ih/2)*2"
        cmd = ["ffmpeg", "-v", "error", "-y", "-ss", f"{c.get('v0', 0):.6f}", "-i", c["path"], "-map", "0:v:0", "-map", "0:a:0?",
               "-vf", vf, "-c:v", "libx264", "-preset", "ultrafast", "-tune", "fastdecode", "-crf", "27" if h > 300 else "25",
               "-g", "1", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "128k", "-ac", "2", "-movflags", "+faststart",
               "-progress", "pipe:1", "-nostats", out]
        dur = max(0.1, float(c.get("duration") or 0))
        try:
            proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True,
                                    creationflags=NO_WINDOW, encoding="utf-8", errors="replace")
            st["proc"] = proc
            for line in proc.stdout:
                key, _, val = line.strip().partition("=")
                if key == "out_time_us" and val.isdigit():
                    st["pct"] = min(99, int(int(val) / 1e6 / dur * 100))
            proc.wait()
            rc = proc.returncode
        except Exception:
            rc = 1
        st.pop("proc", None)
    if cid not in CLIPS:
        _rm(out)
        return
    if rc == 0 and os.path.exists(out):
        st.update(status="ready", path=out, pct=100)
    else:
        _rm(out)
        st.update(status="error")


@app.post("/api/clip/<cid>/scrub/<int:h>")
def api_clip_scrub(cid, h):
    c = CLIPS.get(cid)
    if not c or h not in SCRUB_H:
        return err("Unknown clip.", 404)
    if c.get("kind", "video") not in ("video", "gif") or c.get("status") != "ready":
        return jsonify({"status": "none"})
    if (c.get("height") or 0) <= h * 1.15 and not c.get("play_path") != c.get("path"):
        return jsonify({"status": "same"})                 # already small: the normal preview is the scrub copy
    st = c.setdefault("scrub", {}).get(h)
    if not st or st.get("status") == "error":
        c["scrub"][h] = {"status": "processing", "pct": 0}
        threading.Thread(target=make_scrub, args=(cid, h), daemon=True).start()
        st = c["scrub"][h]
    return jsonify({"status": st["status"], "pct": st.get("pct", 0), "url": f"/media/scrub/{cid}/{h}"})


FLOW_JOBS = {}            # preview optical flow: key -> {"status", "path"} (the same cached files the export uses)
_flow_q = []
_flow_lock = threading.Lock()


def _flow_worker():
    while True:
        with _flow_lock:
            if not _flow_q:
                FLOW_JOBS["_running"] = False
                return
            key, path, v0, dur, times, fps, mode, small, own_ = _flow_q.pop(0)
        try:
            out = retime(path, v0, dur, times, fps, mode, small)
            FLOW_JOBS[key] = {"status": "ready", "path": out} if out else {"status": "error"}
        except Exception as e:
            FLOW_JOBS[key] = {"status": "error", "error": str(e)}


@app.post("/api/flow")
def api_flow():
    """Optical-flow frames for a slowed cut / clip, for the preview: {clip, times: seconds of the clip from its start (no
    v0)}. Built in the background, one at a time, into the same cache the export reads (so the export reuses it)."""
    d = request.get_json(silent=True) or {}
    c = CLIPS.get(d.get("clip"))
    if not c or c.get("status") != "ready" or c.get("kind", "video") not in ("video", "gif"):
        return jsonify({"status": "none"})
    mode = d.get("mode") if d.get("mode") in ("flow", "blend", "step") else "flow"
    small = 0 if mode == "flow" else 960
    own = (str(d.get("page") or "")[:20], int(_fnum(d.get("turn"), 0, 0, 1e9)))
    try:
        times = [float(x) for x in (d.get("times") or [])][:20000]
    except (TypeError, ValueError):
        return err("Bad times.")
    if len(times) < 2:
        return jsonify({"status": "none"})
    v0 = c.get("v0", 0)
    tt, dur = times, float(c.get("duration") or 0)
    path = c["path"] if os.path.isabs(c["path"]) else os.path.join(UPLOAD_DIR, os.path.basename(c["path"]))
    import hashlib
    key = hashlib.sha1(json.dumps([path, v0, [round(x, 4) for x in tt], mode]).encode()).hexdigest()[:20]
    if own[0]:                                              # you moved a slider: what this page asked for before and nobody started yet is dropped
        with _flow_lock:
            for q in [q for q in _flow_q if q[8][0] == own[0] and q[8][1] < own[1] and q[0] != key]:
                _flow_q.remove(q)
                FLOW_JOBS.pop(q[0], None)
    st = FLOW_JOBS.get(key)
    if st and st.get("status") == "ready" and not os.path.exists(st.get("path") or ""):      # the cache was cleaned meanwhile
        st = None
    if not st:
        st = FLOW_JOBS[key] = {"status": "processing"}
        with _flow_lock:
            job = (key, path, v0, dur, tt, c.get("fps", 30.0), mode, small, own)
            if mode == "flow":
                _flow_q.append(job)
            else:                                           # the quick copies first
                _flow_q.insert(sum(1 for q in _flow_q if q[6] != "flow"), job)
            start = not FLOW_JOBS.get("_running")
            FLOW_JOBS["_running"] = True
        if start:
            threading.Thread(target=_flow_worker, daemon=True).start()
    return jsonify({"status": st["status"], "url": f"/media/flow/{key}" if st["status"] == "ready" else None, "frames": len(tt)})
