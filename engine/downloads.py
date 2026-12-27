"""Downloads: links from almost any site, whole playlists and profiles, and the search for anime clips.

The download engine (yt-dlp and gallery-dl with a small Python of their own) is fetched on a click into its own folder and works in
its own process, see downloader/worker.py. Kiru starts it, listens to it and shows what it does. Searching SakugaBooru and Safebooru
needs no engine: they answer directly."""

import collections
import concurrent.futures
import html
import json
import os
import re
import shutil
import subprocess
import sys
import threading
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
import uuid
import zipfile

from flask import g as here, jsonify, request, Response, send_file

from .config import app, BASE_DIR, FROZEN, log, ROOT
from .helpers import _rm, err, NO_WINDOW, system_env

DL_DIR = os.path.join(BASE_DIR, "download_engine")
DL_SET = os.path.join(DL_DIR, "settings.json")
DL_LOGIN = os.path.join(DL_DIR, "instagram.login")
WORKER = next((p for p in (os.path.join(d, "downloader", "worker.py") for d in (ROOT, getattr(sys, "_MEIPASS", ROOT), BASE_DIR)) if os.path.isfile(p)),
              os.path.join(ROOT, "downloader", "worker.py"))
PACKS = ["yt-dlp[default]", "gallery-dl", "curl_cffi", "deno"]
AGENT = "Kiru/1.4 (+https://github.com/ancestorofthesun/kiru)"
JOBS_AT_ONCE = 2
LOCK = threading.RLock()
DOWN = {"jobs": {}, "order": [], "rev": 0, "install": None, "login": None}


class DownloadError(Exception):
    pass


def dl_settings():
    try:
        with open(DL_SET, encoding="utf-8") as fh:
            d = json.load(fh)
    except (OSError, ValueError):
        d = {}
    if not d.get("folder"):
        home = os.path.expanduser("~")
        d["folder"] = os.path.join(next((p for p in (os.path.join(home, "Videos"), os.path.join(home, "Movies")) if os.path.isdir(p)), home), "Kiru Downloads")
    return d


def dl_settings_save(**new):
    d = {**dl_settings(), **new}
    os.makedirs(DL_DIR, exist_ok=True)
    with open(DL_SET, "w", encoding="utf-8") as fh:
        json.dump(d, fh)
    return d


def engine_python():
    """The Python that has yt-dlp in it ('' = not installed yet)."""
    try:
        with open(os.path.join(DL_DIR, "installed.json"), encoding="utf-8") as fh:
            py = json.load(fh)["py"]
        return py if os.path.isfile(py) else ""
    except (OSError, ValueError, KeyError):
        return ""


def _fetch(url, dst, prog, base, share):
    with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": AGENT}), timeout=60) as r:
        total, got = int(r.headers.get("Content-Length") or 0), 0
        with open(dst + ".part", "wb") as fh:
            while True:
                block = r.read(1 << 17)
                if not block:
                    break
                fh.write(block)
                got += len(block)
                if total:
                    prog["p"] = base + share * got / total
    os.replace(dst + ".part", dst)


def _step(cmd):
    r = subprocess.run(cmd, stdin=subprocess.DEVNULL, capture_output=True, text=True, encoding="utf-8", errors="replace", creationflags=NO_WINDOW,
                       env=system_env(PYTHONNOUSERSITE="1", PIP_DISABLE_PIP_VERSION_CHECK="1"))
    if r.returncode != 0:
        log.info("[downloads] %s\n%s", " ".join(cmd[:6]), (r.stderr or r.stdout or "")[-1500:])
        raise DownloadError((r.stderr or r.stdout or "a step failed").strip().splitlines()[-1][:200])


def _install(prog):
    os.makedirs(DL_DIR, exist_ok=True)
    try:
        if os.name == "nt":
            home = os.path.join(DL_DIR, "python")
            py = os.path.join(home, "python.exe")
            if not os.path.isfile(py):
                z = os.path.join(DL_DIR, "python.zip")
                _fetch("https://www.python.org/ftp/python/3.12.8/python-3.12.8-embed-amd64.zip", z, prog, 0.0, 0.2)
                with zipfile.ZipFile(z) as zf:
                    zf.extractall(home)
                _rm(z)
                for fn in os.listdir(home):
                    if fn.endswith("._pth"):
                        with open(os.path.join(home, fn), "w", encoding="utf-8") as fh:
                            fh.write("python312.zip\n.\nLib\\site-packages\nimport site\n")
            if not os.path.isdir(os.path.join(home, "Lib", "site-packages", "pip")):
                gp = os.path.join(DL_DIR, "get-pip.py")
                _fetch("https://bootstrap.pypa.io/get-pip.py", gp, prog, 0.2, 0.05)
                _step([py, gp, "--no-warn-script-location"])
                _rm(gp)
        else:
            py = os.path.join(DL_DIR, "env", "bin", "python")
            if not os.path.isfile(py):
                base = sys.executable if not FROZEN else (shutil.which("python3") or "")
                if not base:
                    raise DownloadError("Python 3 was not found on this computer. Install Python 3.10 or newer, then try again.")
                _step([base, "-m", "venv", os.path.join(DL_DIR, "env")])
        prog.update(p=0.3, note="Downloading the engine")
        _step([py, "-m", "pip", "install", "-U", "--no-warn-script-location", *PACKS])
        prog.update(p=0.95, note="Checking")
        _step([py, "-c", "import yt_dlp, gallery_dl, curl_cffi"])
        with open(os.path.join(DL_DIR, "installed.json"), "w", encoding="utf-8") as fh:
            json.dump({"py": py, "t": time.time()}, fh)
        prog.update(p=1.0, done=True)
    except Exception as e:
        prog.update(done=True, error=("No internet connection. Check it, then try again." if isinstance(e, OSError) and not isinstance(e, DownloadError) else str(e)))
    finally:
        _pump()


def _freshen(py):
    """Sites change often, and so does yt-dlp: once a day, before the first download, the newest one is fetched."""
    mark = os.path.join(DL_DIR, "installed.json")
    try:
        if time.time() - os.path.getmtime(mark) < 86400:
            return
        os.utime(mark)
        subprocess.run([py, "-m", "pip", "install", "-U", "-q", "--no-warn-script-location", *PACKS], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                       stderr=subprocess.DEVNULL, timeout=180, creationflags=NO_WINDOW, env=system_env())
    except (OSError, subprocess.SubprocessError):
        pass


def ffmpeg_path():
    return shutil.which("ffmpeg") or ""


WHATS, BOXES, SOUNDS = ("video", "audio", "pictures", "all"), ("mp4", "mkv", "webm", "mov"), ("mp3", "m4a", "wav", "flac", "opus")


def clean_opts(o):
    o = o if isinstance(o, dict) else {}
    part = None
    try:
        a, b = (float(x) for x in (o.get("part") or []))
        part = [max(0.0, a), b] if b > a >= 0 else None
    except (TypeError, ValueError):
        pass
    try:
        limit = max(0, min(100000, int(o.get("limit") or 0)))
    except (TypeError, ValueError):
        limit = 0
    return {"what": o.get("what") if o.get("what") in WHATS else "video", "quality": str(o.get("quality")) if str(o.get("quality")) in ("2160", "1440", "1080", "720", "480") else "best",
            "codec": "h264" if o.get("codec") == "h264" else "any", "box": o.get("box") if o.get("box") in BOXES else "mp4",
            "audio": o.get("audio") if o.get("audio") in SOUNDS else "mp3", "limit": limit, "part": part}


def _touch(j):
    DOWN["rev"] += 1
    j["rev"] = DOWN["rev"]


def job_add(url, opts, folder=None, tag=""):
    jid = uuid.uuid4().hex[:10]
    with LOCK:
        j = {"id": jid, "url": url, "opts": opts, "phase": "wait", "note": "", "error": "", "title": "", "many": False, "platform": "", "found": 0, "already": 0, "photos": 0,
             "listing": True, "folder": folder or dl_settings()["folder"], "base": folder or dl_settings()["folder"], "bytes": 0, "speed": 0.0, "tiles": [], "rev": 0, "tag": tag,
             "marks": [(time.time(), 0)]}
        DOWN["jobs"][jid] = j
        DOWN["order"].append(jid)
        _touch(j)
    _pump()
    return j


def _pump():
    """Start what may start: two links at a time, but never two of Instagram's at once (its limit counts per login)."""
    with LOCK:
        if not engine_python():
            return
        busy = [j for j in DOWN["jobs"].values() if j["phase"] in ("start", "list", "download")]
        for jid in DOWN["order"]:
            j = DOWN["jobs"][jid]
            if len(busy) >= JOBS_AT_ONCE:
                return
            ig = "instagram.com" in j["url"].lower()
            if j["phase"] != "wait" or (ig and any("instagram.com" in b["url"].lower() for b in busy)):
                continue
            j["phase"] = "start"
            _touch(j)
            busy.append(j)
            threading.Thread(target=_run, args=(j,), daemon=True).start()


def _start_worker(spec):
    py = engine_python()
    p = subprocess.Popen([py, "-X", "utf8", WORKER], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=open(os.path.join(DL_DIR, "log.txt"), "ab"),
                         creationflags=NO_WINDOW, env=system_env(PYTHONNOUSERSITE="1"))
    p.stdin.write((json.dumps(spec) + "\n").encode())
    p.stdin.flush()
    return p


def _run(j):
    p = None
    try:
        log_file = os.path.join(DL_DIR, "log.txt")
        if os.path.isfile(log_file) and os.path.getsize(log_file) > 2_000_000:
            _rm(log_file)
        _freshen(engine_python())
        login = login_load()
        p = _start_worker({"url": j["url"], "opts": j["opts"], "out": j["base"], "state": os.path.join(DL_DIR, "lists"), "ffmpeg": ffmpeg_path(),
                           "cookies": login.get("cookies") if "instagram.com" in j["url"].lower() else None, "agent": login.get("agent")})
        with LOCK:
            j["proc"] = p
            if j.get("stopping"):
                _tell_stop(j)
        for raw in p.stdout:
            try:
                m = json.loads(raw)
            except ValueError:
                continue
            if m.get("ev") != "state":
                continue
            with LOCK:
                for i, state, pct, error, title, path in m.pop("tiles", None) or []:
                    while len(j["tiles"]) <= i:
                        j["tiles"].append({"rev": 0})
                    j["tiles"][i] = {"state": state, "pct": pct, "error": error, "title": title, "file": path}
                    _touch(j)
                    j["tiles"][i]["rev"] = j["rev"]
                for k in ("note", "error", "title", "many", "platform", "found", "already", "photos", "listing", "folder", "bytes"):
                    if k in m and (m[k] or k not in ("folder", "title")):
                        j[k] = m[k]
                if m.get("phase") in ("list", "download"):
                    j["phase"] = m["phase"]
                elif m.get("phase"):
                    j["end"] = m["phase"]
                now = time.time()
                j["marks"] = [x for x in j["marks"] if now - x[0] < 4][-40:] + [(now, j["bytes"])]
                t0, b0 = j["marks"][0]
                j["speed"] = max(0.0, (j["bytes"] - b0) / (now - t0)) if now - t0 > 0.4 else j["speed"]
                _touch(j)
        p.wait()
    except Exception as e:
        log.info("[downloads] %s", e)
        j["error"] = j["error"] or "The download engine stopped. Try again."
    with LOCK:
        end = j.pop("end", None) or ("stopped" if j.get("stopping") else "error")
        if end == "error" and not j["error"]:
            j["error"] = "The download engine stopped. Try again."
        if j["error"] in ("LOGIN", "LOGIN_EXPIRED"):
            if j["error"] == "LOGIN_EXPIRED":
                _rm(DL_LOGIN)
            j["need"] = "instagram"
            j["error"] = ("Instagram only shows the full list to someone who is logged in. Log in once and it is remembered." if j["error"] == "LOGIN"
                          else "Instagram didn't accept the saved login. Log in again, then try again.")
        j.update(phase=end, speed=0.0, proc=None, stopping=False)
        for t in j["tiles"]:
            if t.get("state") in ("busy", "wait", "open") and end != "done":
                t["state"] = "wait"
        _touch(j)
    _pump()


def _tell_stop(j):
    p = j.get("proc")
    if not p:
        return
    try:
        p.stdin.write(b"stop\n")
        p.stdin.flush()
        p.stdin.close()
    except (OSError, ValueError):
        pass

    def later():
        try:
            p.wait(8)
        except subprocess.TimeoutExpired:
            p.kill()
    threading.Thread(target=later, daemon=True).start()


def stop_all():
    """Kiru closes: the workers go with it (each one also stops by itself when its pipe closes)."""
    for j in list(DOWN["jobs"].values()):
        if j.get("proc"):
            _tell_stop(j)


def job_json(j, rev):
    c = {}
    for t in j["tiles"]:
        c[t.get("state")] = c.get(t.get("state"), 0) + 1
    out = {k: j[k] for k in ("id", "url", "phase", "note", "error", "title", "many", "platform", "found", "already", "photos", "listing", "folder", "bytes", "speed", "tag")}
    out.update(counts=c, need=j.get("need"), opts=j["opts"],
               tiles=[[i, t.get("state"), t.get("pct"), t.get("error"), t.get("title"), t.get("file")] for i, t in enumerate(j["tiles"]) if t.get("rev", 0) > rev])
    return out


@app.get("/api/dl/state")
def api_dl_state():
    rev = request.args.get("rev", 0, type=int)
    with LOCK:
        jobs = [job_json(DOWN["jobs"][i], rev) for i in DOWN["order"] if DOWN["jobs"][i]["rev"] > rev]
        return jsonify(rev=DOWN["rev"], order=DOWN["order"], jobs=jobs, installed=bool(engine_python()), install=DOWN["install"], folder=dl_settings()["folder"],
                       login=bool(login_load()), window=_window() is not None)


@app.post("/api/dl/add")
def api_dl_add():
    d = request.get_json(silent=True) or {}
    links = [x for x in re.split(r"[\s,]+(?=https?://|www\.)|\s+", str(d.get("links") or "")) if x.strip()]
    good = [x for x in dict.fromkeys(links) if re.search(r"[\w-]+\.[a-z]{2,}", x, re.I)][:200]
    if not good:
        return err("Paste a link first." if not links else "That doesn't look like a link.")
    opts = clean_opts(d.get("opts"))
    return jsonify(ids=[job_add(x if "://" in x else "https://" + x, opts)["id"] for x in good])


@app.post("/api/dl/<jid>/<act>")
def api_dl_act(jid, act):
    j = DOWN["jobs"].get(jid)
    if not j:
        return err("Not found.", 404)
    if act == "stop":
        with LOCK:
            if j["phase"] == "wait":
                j["phase"] = "stopped"
            elif j["phase"] in ("start", "list", "download"):
                j["stopping"] = True
                _tell_stop(j)
            _touch(j)
    elif act == "again":
        with LOCK:
            if j["phase"] in ("done", "stopped", "error"):
                j.update(phase="wait", error="", note="", need=None, tiles=[], bytes=0, found=0, already=0, photos=0, listing=True, marks=[(time.time(), 0)], redo=True)
                _touch(j)
        _pump()
    elif act == "remove":
        with LOCK:
            if j["phase"] in ("start", "list", "download"):
                j["stopping"] = True
                _tell_stop(j)
            DOWN["order"] = [x for x in DOWN["order"] if x != jid]
            DOWN["jobs"].pop(jid, None)
            DOWN["rev"] += 1
    elif act == "open":
        i = (request.get_json(silent=True) or {}).get("i")
        path = j["tiles"][i].get("file") if isinstance(i, int) and 0 <= i < len(j["tiles"]) else j["folder"]
        return _open(path)
    else:
        return err("Not found.", 404)
    return jsonify(ok=True)


def _open(path):
    if not path or not os.path.exists(path):
        return err("It isn't there any more.")
    try:
        if os.name == "nt":
            os.startfile(path)
        else:
            subprocess.Popen(["open" if sys.platform == "darwin" else "xdg-open", path], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, env=system_env())
    except OSError as e:
        return err(str(e))
    return jsonify(ok=True)


THUMBS = threading.Semaphore(2)


@app.get("/api/dl/<jid>/thumb/<int:i>")
def api_dl_thumb(jid, i):
    j = DOWN["jobs"].get(jid)
    path = j and i < len(j["tiles"]) and j["tiles"][i].get("file")
    if not path or not os.path.isfile(path) or os.path.splitext(path)[1].lower() in (".mp3", ".m4a", ".wav", ".flac", ".opus"):
        return err("Not found.", 404)
    with THUMBS:
        for at in ("0.6", "0"):
            seek = [] if os.path.splitext(path)[1].lower() in (".jpg", ".jpeg", ".png", ".webp", ".avif") else ["-ss", at]
            r = subprocess.run(["ffmpeg", "-v", "error", *seek, "-i", path, "-frames:v", "1", "-an", "-vf", "scale=240:240:force_original_aspect_ratio=increase:force_divisible_by=2",
                                "-q:v", "6", "-f", "mjpeg", "-"], capture_output=True, stdin=subprocess.DEVNULL, timeout=30, creationflags=NO_WINDOW)
            if r.stdout:
                return Response(r.stdout, mimetype="image/jpeg", headers={"Cache-Control": "max-age=86400"})
    return err("No picture.", 404)


@app.post("/api/dl/install")
def api_dl_install():
    with LOCK:
        if not (DOWN["install"] and not DOWN["install"].get("done")):
            DOWN["install"] = {"p": 0.0, "note": "Getting ready", "done": False, "error": ""}
            threading.Thread(target=_install, args=(DOWN["install"],), daemon=True).start()
    return jsonify(ok=True)


@app.post("/api/dl/folder")
def api_dl_folder():
    """Where downloads go: typed, or picked in the system's own window."""
    d = request.get_json(silent=True) or {}
    path = str(d.get("path") or "").strip().strip('"')
    win = _window()
    if d.get("pick") and win:
        import webview
        kind = getattr(getattr(webview, "FileDialog", None), "FOLDER", None) or webview.FOLDER_DIALOG
        now = dl_settings()["folder"]
        got = win.create_file_dialog(kind, directory=now if os.path.isdir(now) else "")
        if not got:
            return jsonify(folder=now)
        path = got[0] if isinstance(got, (list, tuple)) else got
    if not path or not os.path.isabs(path):
        return err("Type the whole path of the folder.")
    try:
        os.makedirs(path, exist_ok=True)
    except OSError:
        return err("That folder can't be used.")
    return jsonify(folder=dl_settings_save(folder=os.path.normpath(path))["folder"])


@app.post("/api/dl/openfolder")
def api_dl_openfolder():
    f = dl_settings()["folder"]
    os.makedirs(f, exist_ok=True)
    return _open(f)


def _window():
    """Kiru's own window (None when it runs in a browser)."""
    w = sys.modules.get("webview")
    try:
        return w.windows[0] if w and w.windows else None
    except Exception:
        return None


def _protect(raw, undo=False):
    """Windows ties the saved login to this Windows account, so a copied file is useless."""
    if os.name != "nt":
        return raw
    import ctypes
    from ctypes import wintypes

    class Blob(ctypes.Structure):
        _fields_ = [("size", wintypes.DWORD), ("data", ctypes.POINTER(ctypes.c_char))]
    crypt, kernel = ctypes.windll.crypt32, ctypes.windll.kernel32
    kernel.LocalFree.argtypes = [ctypes.c_void_p]
    buf = ctypes.create_string_buffer(raw, len(raw))
    src, dst = Blob(len(raw), ctypes.cast(buf, ctypes.POINTER(ctypes.c_char))), Blob()
    if not (crypt.CryptUnprotectData if undo else crypt.CryptProtectData)(ctypes.byref(src), None, None, None, None, 0, ctypes.byref(dst)):
        raise OSError("Windows could not read the saved login")
    try:
        return ctypes.string_at(dst.data, dst.size)
    finally:
        kernel.LocalFree(ctypes.cast(dst.data, ctypes.c_void_p))


def login_load():
    try:
        with open(DL_LOGIN, "rb") as fh:
            return json.loads(_protect(fh.read(), undo=True))
    except Exception:
        return {}


def login_save(cookies, agent):
    os.makedirs(DL_DIR, exist_ok=True)
    with open(DL_LOGIN, "wb") as fh:
        fh.write(_protect(json.dumps({"cookies": cookies, "agent": agent}).encode()))
    if os.name != "nt":
        os.chmod(DL_LOGIN, 0o600)


@app.post("/api/dl/login")
def api_dl_login():
    """Opens Instagram's own login page in a second window. The password goes to Instagram, never to Kiru."""
    if not _window():
        return err("Logging in works in the Kiru program, not in the browser.")
    if DOWN["login"]:
        return jsonify(ok=True)
    import webview
    win = webview.create_window("Log in to Instagram", "https://www.instagram.com/accounts/login/", width=520, height=760)
    DOWN["login"] = win

    def closed():
        DOWN["login"] = None
    win.events.closed += closed

    def watch():
        while DOWN["login"] is win:
            time.sleep(1.5)
            try:
                got = {}
                for jar in win.get_cookies() or []:
                    for name, m in jar.items():
                        if (m["domain"] or "instagram.com").lstrip(".").endswith("instagram.com") and m.value:
                            got[name] = m.value
                if not (got.get("sessionid") and got.get("ds_user_id")):
                    continue
                time.sleep(2)
                agent = win.evaluate_js("navigator.userAgent")
                login_save({k: got[k] for k in ("sessionid", "ds_user_id", "csrftoken", "mid", "ig_did", "datr", "rur") if k in got}, agent)
                win.destroy()
                return
            except Exception as e:
                if DOWN["login"] is not win:
                    return
                log.info("[downloads] login window: %s", e)
    threading.Thread(target=watch, daemon=True).start()
    return jsonify(ok=True)


@app.post("/api/dl/logout")
def api_dl_logout():
    _rm(DL_LOGIN)
    return jsonify(ok=True)


SAKUGA, SAFE = "https://www.sakugabooru.com", "https://safebooru.org"
DAN, OGA = "https://danbooru.donmai.us", "https://opengameart.org"
IMG_HOSTS = ("www.sakugabooru.com", "sakugabooru.com", "safebooru.org", "cdn.donmai.us", "opengameart.org", "i.ytimg.com")
SOUND_EXT = ("mp3", "ogg", "wav", "flac", "m4a", "opus")
FOUND = {}
GETS = {}
ASK = collections.defaultdict(threading.Lock)
ASKED = {}
GAP = {"danbooru.donmai.us": 0.25, "safebooru.org": 0.4}


def _ask(url, kind=json.loads, keep=600, data=None):
    """One question to a site, at most one a second, and never the same one twice in ten minutes."""
    name, host = url + (data or ""), urllib.parse.urlsplit(url).netloc
    hit = FOUND.get(name)
    if hit and time.time() - hit[0] < keep:
        return hit[1]
    with ASK[host]:
        time.sleep(max(0.0, ASKED.get(host, 0.0) + GAP.get(host, 1.0) - time.time()))
        ASKED[host] = time.time()
        head = {"User-Agent": AGENT, "Accept": "application/json", **({"Content-Type": "application/json"} if data else {})}
        with urllib.request.urlopen(urllib.request.Request(url, data=data.encode() if data else None, headers=head), timeout=25) as r:
            body = r.read(20_000_000)
    out = kind(body) if body.strip() else []
    if len(FOUND) > 300:
        FOUND.clear()
    FOUND[name] = (time.time(), out)
    return out


def _tagged(q):
    """'jujutsu kaisen, fighting' -> ['jujutsu_kaisen', 'fighting']: words between commas are one tag, like the sites write them."""
    parts = q.split(",") if "," in q else q.split() if "_" in q or ":" in q else [q]
    return [re.sub(r"\s+", "_", p.strip().lower()) for p in parts if p.strip()]


ANILIST = "https://graphql.anilist.co"
AL_MEDIA = "{media(type:ANIME,%ssort:POPULARITY_DESC,isAdult:false){title{romaji english}synonyms seasonYear coverImage{large}}}"
AGO = {"week": 7, "month": 31, "year": 365}


def catalogue(kind):
    """Every anime (3) or animator (1) the site has clips of: [(tag, how many)], the most first."""
    t = _ask(f"{SAKUGA}/tag.json?" + urllib.parse.urlencode({"type": kind, "order": "count", "limit": 0}), keep=86400)
    return sorted(((x["name"], x["count"]) for x in t if x.get("count") and x["name"] != "artist_unknown"), key=lambda x: -x[1])


def _nice(tag):
    t = re.sub(r"(_\(?series\)?|_franchise)$", "", tag).replace("_", " ").strip()
    return re.sub(r"(^|[\s(\-/:])([^\W\d_])", lambda m: m.group(1) + m.group(2).upper(), t)


def _squash(t):
    return re.sub(r"[\W_]+", "", unicodedata.normalize("NFKD", t or "").lower())


def _cuts(title):
    """'Mob Psycho 100 Season 3' -> itself, then without the season: the site often has one name for all of them."""
    u = title or ""
    out = [u]
    for _ in range(4):
        u = re.sub(r"[\s:,-]*(\(\d{4}\)|((the )?(final|\d+(st|nd|rd|th)) season|season \d+|part \d+|cour \d+|(?<=\s)(II|III|IV|V|\d)|movie|tv))\s*$", "", u, flags=re.I)
        out.append(u)
    return out + [out[0].split(x)[0] for x in (": ", " - ") if x in out[0]]


def _known(shows):
    m = {}
    for name, n in shows:
        m.setdefault(_squash(re.sub(r"(_\(?series\)?|_franchise)$", "", name)), (name, n))
    return m


def _match(media, known):
    t = media["title"]
    for name in [t.get("romaji"), t.get("english"), *(media.get("synonyms") or [])]:
        for c in _cuts(name):
            k = _squash(c)
            if len(k) > 2 and k in known:
                return known[k]
    return None


def anilist(year=None, search=None):
    if search:
        q = {"query": "query($s:String){a:Page(perPage:6)" + AL_MEDIA % "search:$s," + "}", "variables": {"s": search}}
    else:
        q = {"query": ("query($y:Int){" if year else "{") + " ".join(f"p{p}:Page(page:{p},perPage:50)" + AL_MEDIA % ("seasonYear:$y," if year else "") for p in (1, 2, 3, 4)) + "}", "variables": {"y": year} if year else {}}
    got = _ask(ANILIST, keep=86400, data=json.dumps(q))
    return [m for p in (got.get("data") or {}).values() for m in p["media"]]


def find_shows(q, page, order, year):
    """The anime on the site: by year, by how popular they are, by how many clips there are, or by name."""
    shows = catalogue(3)
    known, seen, out = _known(shows), set(), []
    try:
        listed = anilist(year)
    except (OSError, ValueError, KeyError, AttributeError):
        if year:
            raise
        listed = []
    for m in listed:
        hit = _match(m, known)
        if hit and hit[0] not in seen:
            seen.add(hit[0])
            out.append({"tag": hit[0], "n": hit[1], "name": m["title"].get("english") or m["title"]["romaji"], "also": m["title"].get("romaji") or "", "year": m.get("seasonYear"), "cover": (m.get("coverImage") or {}).get("large")})
    if not year:
        out += [{"tag": t, "n": n, "name": _nice(t), "also": "", "year": None, "cover": None} for t, n in known.values() if t not in seen and (n > 3 or q)]
    want = _squash(q)
    if want:
        out = [x for x in out if want in _squash(x["name"]) or want in _squash(x["also"]) or want in _squash(x["tag"])]
        if not out and not year:
            t = _by_title(q)
            out = [{"tag": t, "n": dict(shows).get(t, 0), "name": _nice(t), "also": "", "year": None, "cover": None}] if t else []
    if order == "clips":
        out.sort(key=lambda x: -x["n"])
    elif order == "name":
        out.sort(key=lambda x: x["name"].lower())
    return out[(page - 1) * 60:page * 60]


def find_animators(q, page, order, year):
    want = _squash(q)
    out = [{"tag": t, "n": n, "name": _nice(t)} for t, n in catalogue(1) if (want in _squash(t) or want in _squash("".join(reversed(t.partition("_")))) if want else n > 1)]
    if order == "name":
        out.sort(key=lambda x: x["name"].lower())
    return out[(page - 1) * 120:page * 120]


def _by_title(words):
    """'attack on titan' -> 'shingeki_no_kyojin...': the site only knows the Japanese name."""
    try:
        known = _known(catalogue(3))
        k = _squash(words)
        if k in known:
            return known[k][0]
        for m in anilist(search=words):
            hit = _match(m, known)
            if hit:
                return hit[0]
    except (OSError, ValueError, KeyError, AttributeError, TypeError):
        pass
    return None


def find_sakuga(q, page, order, tags=None):
    tags = tags or _tagged(q)
    here.asked = ", ".join(tags) if tags and "_" in q + tags[0] else q
    sort = []
    if order in AGO:
        sort = [f"date:>={time.strftime('%Y-%m-%d', time.gmtime(time.time() - AGO[order] * 86400))}", "order:score"]
    elif order and "order:" not in q:
        sort = [{"old": "order:id"}.get(order, f"order:{order}")]
    out, nice = [], _nice
    got = _ask(f"{SAKUGA}/post.json?" + urllib.parse.urlencode({"api_version": 2, "include_tags": 1, "tags": " ".join(tags + sort), "limit": 40, "page": page}), keep=0 if order == "random" else 600)
    if page == 1 and tags and not (got.get("posts") if isinstance(got, dict) else got) and not any(":" in t for t in tags):
        better = _by_title(tags[0].replace("_", " "))
        if better and better != tags[0]:
            return find_sakuga(q, page, order, [better] + tags[1:])
    kinds = got.get("tags") or {} if isinstance(got, dict) else {}
    for p in got.get("posts") or [] if isinstance(got, dict) else got:
        ext = str(p.get("file_ext") or str(p.get("file_url") or "").rsplit(".", 1)[-1]).lower()
        if p.get("rating") != "s" or ext not in ("mp4", "webm", "gif") or not p.get("file_url"):
            continue
        mine = str(p.get("tags") or "").split()
        shows = [t for t in mine if kinds.get(t) == "copyright"]
        shows = sorted([t for t in shows if not t.endswith("_series")] or shows, key=len)[:1]
        by = [t for t in mine if kinds.get(t) == "artist" and t != "artist_unknown"]
        part = re.match(r"\s*#?\s*\d{1,4}\b", str(p.get("source") or ""))
        out.append({"id": str(p["id"]), "thumb": p.get("preview_url"), "url": p["file_url"], "ext": ext, "w": p.get("width"), "h": p.get("height"), "size": p.get("file_size") or 0,
                    "tags": " ".join(t for t in mine if kinds.get(t, "general") == "general" and t not in ("animated", "web", "presumed")), "show": nice(shows[0]) if shows else "", "showtag": shows[0] if shows else "",
                    "by": ", ".join(nice(t) for t in by[:2]), "title": ("#" + part.group(0).strip(" #")) if part else "", "score": p.get("score") or 0, "page": f"{SAKUGA}/post/show/{p['id']}"})
    return out


def _suggest(word):
    """What the picture sites call something: 'goku' -> son_goku (7418), goku_black (502)... Danbooru also knows the other names of a tag."""
    try:
        t = _ask(f"{DAN}/autocomplete.json?" + urllib.parse.urlencode({"search[query]": word, "search[type]": "tag_query", "limit": 10}), keep=86400)
        out = [{"name": x["value"], "n": x.get("post_count") or 0, "kind": x.get("category"), "was": x.get("antecedent") or ""} for x in t if x.get("value")]
        if out:
            return out
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        pass
    t = _ask(f"{SAFE}/autocomplete.php?" + urllib.parse.urlencode({"q": word}), keep=86400)
    return [{"name": x["value"], "n": int((re.search(r"\((\d+)\)", x.get("label", "")) or [0, 0])[1]), "kind": None, "was": ""} for x in t]


def _real_tag(word):
    """The tag somebody most likely means with a word, or None."""
    if ":" in word or word in SEEN_TAGS:
        return word
    try:
        known = _suggest(word)
    except (OSError, ValueError, KeyError, TypeError):
        return word
    for x in known:
        if x["was"] == word or (x["name"] == word and x["n"] >= 200):
            return x["name"]
    whole = [x for x in known if word in re.split(r"[_()]+", x["name"]) or re.sub(r"_\(.*\)$", "", x["name"]) == word or x["name"].startswith(word + "_")]
    named = [x for x in whole if x["kind"] in (3, 4)] or whole
    exact = next((x for x in known if x["name"] == word), None)
    best = max(named, key=lambda x: x["n"], default=None)
    if best and (not exact or best["n"] > exact["n"] * 3):
        return best["name"]
    return exact["name"] if exact else None


def _real_tags(q):
    out = []
    for t in _tagged(q):
        neg, t = ("-", t[1:]) if t.startswith("-") else ("", t)
        real = _real_tag(t)
        if real:
            out.append(neg + real)
        else:
            out += [neg + (_real_tag(w) or w) for w in t.split("_") if w]
    return list(dict.fromkeys(out))[:8]


SEEN_TAGS = set()

SHAPES = {"wide": lambda w, h: w > h * 1.15, "tall": lambda w, h: h > w * 1.15, "square": lambda w, h: w <= h * 1.15 and h <= w * 1.15}


def _danbooru(tags, page, order):
    if len(tags) > 2:
        return []
    want = " ".join(tags + ["rating:g"])
    for extra in ([" order:score"] if order == "score" else []) + [""]:
        try:
            got = _ask(f"{DAN}/posts.json?" + urllib.parse.urlencode({"tags": want + extra, "limit": 60, "page": page}))
            break
        except urllib.error.HTTPError as e:
            if e.code != 422 or not extra:
                raise
    out = []
    for p in got if isinstance(got, list) else []:
        url, ext = str(p.get("file_url") or ""), str(p.get("file_ext") or "").lower()
        if not url or p.get("rating") != "g" or ext not in ("png", "jpg", "jpeg", "webp", "gif"):
            continue
        sizes = {v.get("type"): v.get("url") for v in (p.get("media_asset") or {}).get("variants") or []}
        out.append({"id": f"d{p['id']}", "md5": p.get("md5"), "thumb": sizes.get("360x360") or p.get("preview_file_url") or url, "big": p.get("large_file_url") or url, "url": url, "ext": ext, "w": p.get("image_width") or 0, "h": p.get("image_height") or 0,
                    "size": p.get("file_size") or 0, "tags": str(p.get("tag_string_general") or ""), "who": str(p.get("tag_string_character") or ""), "from": str(p.get("tag_string_copyright") or ""), "by": str(p.get("tag_string_artist") or "")})
    return out


def _safebooru(tags, page, order):
    ask = tags + ["-rating:questionable", "-rating:sensitive"] + (["sort:score:desc"] if order == "score" else [])
    out = []
    for p in _ask(f"{SAFE}/index.php?" + urllib.parse.urlencode({"page": "dapi", "s": "post", "q": "index", "json": 1, "tags": " ".join(ask), "limit": 60, "pid": page - 1})) or []:
        url = str(p.get("file_url") or "")
        ext = url.rsplit(".", 1)[-1].lower()
        if ext not in ("png", "jpg", "jpeg", "webp", "gif") or p.get("rating") not in ("safe", "general"):
            continue
        out.append({"id": f"s{p['id']}", "md5": p.get("hash"), "thumb": p.get("preview_url"), "big": p.get("sample_url") or url, "url": url, "ext": ext, "w": p.get("width") or 0, "h": p.get("height") or 0, "size": 0,
                    "tags": str(p.get("tags") or ""), "who": "", "from": "", "by": ""})
    return out


def find_pics(q, page, order):
    """Danbooru and Safebooru together, without doubles. Only what both sites call safe for everyone."""
    tags = _real_tags(q)
    here.asked = ", ".join(tags)
    lists, trouble = [], None
    with concurrent.futures.ThreadPoolExecutor(2) as pool:
        for job in [pool.submit(site, tags, page, order) for site in (_danbooru, _safebooru)]:
            try:
                lists.append(job.result())
            except (OSError, ValueError, KeyError, TypeError) as e:
                trouble = e
    if not lists:
        raise trouble if isinstance(trouble, OSError) else OSError("no site answered")
    big, shape = request.args.get("big") == "1", SHAPES.get(request.args.get("shape"))
    out, seen = [], set()
    for k in range(max(map(len, lists), default=0)):
        for x in (y[k] for y in lists if k < len(y)):
            if x["md5"] in seen or (big and min(x["w"], x["h"]) < 1000) or (shape and not shape(x["w"], x["h"])):
                continue
            seen.add(x["md5"])
            SEEN_TAGS.update(x["tags"].split(), x["who"].split(), x["from"].split())
            x["clear"] = "transparent_background" in x["tags"]
            out.append(x)
    here.more = any(lists)
    return out


def find_sprites(q, page, order):
    ask = [("keys", q.replace(",", " ")), ("field_art_type_tid[]", 9), ("field_art_licenses_tid[]", 4), ("sort_by", "created" if order == "new" else "count"), ("sort_order", "DESC"), ("items_per_page", 48), ("page", page - 1)]
    body = _ask(f"{OGA}/art-search-advanced?" + urllib.parse.urlencode(ask), kind=lambda b: b.decode("utf-8", "replace"))
    out = []
    for block in body.split("view-mode-art_preview")[1:]:
        a = re.search(r'art-preview-title"><a href="(/content/[^"]+)">([^<]*)</a>', block)
        img = re.search(r"<img src=['\"]([^'\"]+)['\"]", block)
        if a and img:
            out.append({"id": a[1], "title": html.unescape(a[2]), "thumb": html.unescape(img[1]).replace("/styles/thumbnail/", "/styles/medium/"), "url": OGA + a[1], "ext": "", "w": 0, "h": 0, "size": 0, "tags": "", "by": ""})
    here.more = len(out) >= 40
    return out


def find_music(q, page, order):
    ask = [("keys", q.replace(",", " ")), ("field_art_type_tid[]", 12), ("field_art_licenses_tid[]", 4), ("sort_by", "created" if order == "new" else "count"), ("sort_order", "DESC"), ("items_per_page", 48), ("page", page - 1)]
    body = _ask(f"{OGA}/art-search-advanced?" + urllib.parse.urlencode(ask), kind=lambda b: b.decode("utf-8", "replace"))
    seen = dict.fromkeys(re.findall(r'art-preview-title"><a href="(/content/[^"]+)">([^<]*)</a>', body))
    here.more = len(seen) >= 40
    return [{"id": a, "title": html.unescape(t), "thumb": "", "url": OGA + a, "ext": "", "w": 0, "h": 0, "size": 0, "tags": "", "by": ""} for a, t in seen]


@app.get("/api/find/art")
def api_find_art():
    """The files of one sprite page: pictures and packs."""
    path = request.args.get("id", "")
    if not re.fullmatch(r"/content/[\w%.~\-]+", path):
        return err("Not found.", 404)
    try:
        body = _ask(OGA + path, kind=lambda b: b.decode("utf-8", "replace"), keep=86400)
    except OSError:
        return err("No connection to the site. Check your internet, then try again.")
    files, sounds = [], []
    for m in re.finditer(r'<a href="(https://opengameart\.org/sites/default/files/[^"]+)" type="([^";]+)(?:; length=(\d+))?"[^>]*>([^<]+)</a>', body):
        name = html.unescape(m[4])
        ext = name.rsplit(".", 1)[-1].lower()
        if ext in ("png", "gif", "jpg", "jpeg", "webp", "zip"):
            files.append({"url": html.unescape(m[1]), "name": name, "size": int(m[3] or 0), "ext": ext})
        elif ext in SOUND_EXT:
            sounds.append({"url": html.unescape(m[1]), "name": name, "size": int(m[3] or 0), "ext": ext})
    by = re.search(r'field-name-author-submitter.*?<a href="/users/[^"]*"[^>]*>([^<]+)</a>', body, re.S)
    shots = [html.unescape(u) for u in dict.fromkeys(re.findall(r"https://opengameart\.org/sites/default/files/styles/medium/public/[^'\"\s]+", body))]
    return jsonify(files=files, by=html.unescape(by[1]) if by else "", shots=shots[:6], sounds=sounds)


@app.post("/api/find/unpack")
def api_find_unpack():
    """A sprite pack (zip) that was fetched with /api/find/get: its pictures, unpacked next to it."""
    g = GETS.get(str((request.get_json(silent=True) or {}).get("id") or ""))
    if not g or not g["done"] or g["error"] or not g["path"].lower().endswith(".zip"):
        return err("Not found.", 404)
    folder, out, total = g["path"][:-4], [], 0
    try:
        with zipfile.ZipFile(g["path"]) as z:
            for x in z.infolist():
                parts = [re.sub(r'[\x00-\x1f<>:"|?*]', "_", p).strip(" .") for p in re.split(r"[\\/]", x.filename)]
                if x.is_dir() or not parts[-1] or "__MACOSX" in parts or parts[-1].startswith("._") or parts[-1].rsplit(".", 1)[-1].lower() not in ("png", "gif", "jpg", "jpeg", "webp"):
                    continue
                total += x.file_size
                if len(out) >= 600 or total > 400_000_000 or x.file_size > 60_000_000:
                    break
                dst = os.path.join(folder, *[p for p in parts if p and p != ".."])
                if not os.path.abspath(dst).startswith(os.path.abspath(folder) + os.sep):
                    continue
                if not os.path.isfile(dst):
                    os.makedirs(os.path.dirname(dst), exist_ok=True)
                    with z.open(x) as a, open(dst, "wb") as b:
                        shutil.copyfileobj(a, b)
                fid = uuid.uuid4().hex[:10]
                GETS[fid] = {"p": 1.0, "path": dst, "name": parts[-1], "done": True, "error": ""}
                out.append({"id": fid, "name": "/".join(parts)})
    except (OSError, zipfile.BadZipFile, RuntimeError):
        return err("That pack could not be opened.")
    return jsonify(files=sorted(out, key=lambda x: x["name"].lower()))


def find_youtube(q, page, order):
    if not engine_python():
        raise DownloadError("ENGINE")
    p = _start_worker({"mode": "search", "q": q, "n": 24, "skip": (page - 1) * 24, "ffmpeg": ffmpeg_path()})
    try:
        out, _ = p.communicate(timeout=60)
    except subprocess.TimeoutExpired:
        p.kill()
        raise DownloadError("YouTube didn't answer. Try again.")
    for raw in out.splitlines():
        try:
            m = json.loads(raw)
        except ValueError:
            continue
        if m.get("ev") == "error":
            raise DownloadError(m["error"])
        if m.get("ev") == "found":
            return m["items"]
    raise DownloadError("YouTube didn't answer. Try again.")


@app.get("/api/find")
def api_find():
    q, page = request.args.get("q", "").strip()[:200], max(1, min(500, request.args.get("page", 1, type=int)))
    order = request.args.get("order", "")
    order = order if order in ("score", "random", "old", "week", "month", "year", "new") else ""
    how = {"sakuga": find_sakuga, "pics": find_pics, "youtube": find_youtube, "sprites": find_sprites, "music": find_music}.get(request.args.get("src"))
    if not how:
        return err("Not found.", 404)
    if not q and how not in (find_sakuga, find_sprites, find_music):
        return err("Type what you're looking for.")
    try:
        here.asked = q
        items = how(q, page, order)
        return jsonify(items=items, asked=here.asked, more=here.get("more", bool(items)))
    except DownloadError as e:
        return err(str(e))
    except urllib.error.HTTPError as e:
        return err("The site is busy right now. Wait a minute, then try again." if e.code in (429, 503) else f"The site answered with an error ({e.code}).")
    except (OSError, ValueError):
        return err("No connection to the site. Check your internet, then try again.")


@app.get("/api/find/browse")
def api_find_browse():
    """Anime (with years and covers) and animators, instead of single clips."""
    a = request.args
    try:
        how = find_animators if a.get("by") == "animator" else find_shows
        return jsonify(items=how(a.get("q", "").strip()[:100], max(1, a.get("page", 1, type=int)), a.get("order", ""), a.get("year", type=int)))
    except urllib.error.HTTPError as e:
        return err("The site is busy right now. Wait a minute, then try again." if e.code in (429, 503) else f"The site answered with an error ({e.code}).")
    except (OSError, ValueError, KeyError, AttributeError, TypeError):
        return err("No connection to the site. Check your internet, then try again.")


@app.get("/api/find/tags")
def api_find_tags():
    """What the site calls it: suggestions while you type."""
    q = re.sub(r"\s+", "_", request.args.get("q", "").strip().lower())[:60]
    if len(q) < 2:
        return jsonify(tags=[])
    try:
        if request.args.get("src") == "pics":
            return jsonify(tags=sorted(_suggest(q.lstrip("-")), key=lambda x: -x["n"])[:9])
        t = _ask(f"{SAKUGA}/tag.json?" + urllib.parse.urlencode({"name": q + "*", "order": "count", "limit": 8}), keep=86400)
        if len(t) < 4 and len(q) > 2:
            t = t + [x for x in _ask(f"{SAKUGA}/tag.json?" + urllib.parse.urlencode({"name": "*" + q + "*", "order": "count", "limit": 8}), keep=86400) if x not in t]
        return jsonify(tags=[{"name": x["name"], "n": x["count"], "kind": x.get("type")} for x in t if x.get("count")][:8])
    except (OSError, ValueError, KeyError, TypeError):
        return jsonify(tags=[])


def _may(url, hosts):
    p = urllib.parse.urlsplit(url or "")
    return p.scheme == "https" and p.hostname in hosts and not p.port


@app.get("/api/find/img")
def api_find_img():
    url = request.args.get("u", "")
    if not _may(url, IMG_HOSTS):
        return err("Not found.", 404)
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": AGENT}), timeout=20) as r:
            if not str(r.headers.get("Content-Type")).startswith("image/") or not _may(r.geturl(), IMG_HOSTS):
                return err("Not found.", 404)
            return Response(r.read(5_000_000), mimetype=r.headers["Content-Type"], headers={"Cache-Control": "max-age=604800"})
    except OSError:
        return err("Not found.", 404)


@app.get("/api/find/clip")
def api_find_clip():
    """Preview through Kiru, for when the site doesn't let the page play its clip directly."""
    url = request.args.get("u", "")
    if not _may(url, IMG_HOSTS[:5]):
        return err("Not found.", 404)
    ask = {"User-Agent": AGENT}
    if request.headers.get("Range"):
        ask["Range"] = request.headers["Range"]
    try:
        r = urllib.request.urlopen(urllib.request.Request(url, headers=ask), timeout=20)
    except OSError:
        return err("Not found.", 404)

    def flow():
        with r:
            while True:
                b = r.read(1 << 16)
                if not b:
                    return
                yield b
    keep = {k: r.headers[k] for k in ("Content-Length", "Content-Range", "Accept-Ranges") if r.headers.get(k)}
    return Response(flow(), status=r.status, mimetype=r.headers.get("Content-Type") or "video/mp4", headers=keep)


@app.post("/api/find/get")
def api_find_get():
    """Bring one found clip or picture onto this PC, so it can go into the bin."""
    d = request.get_json(silent=True) or {}
    url, name = str(d.get("url") or ""), re.sub(r'[\x00-\x1f<>:"/\\|?*]', " ", str(d.get("name") or "clip")).strip(" .")[:90] or "clip"
    if not _may(url, IMG_HOSTS[:5]):
        return err("Not found.", 404)
    ext = re.sub(r"[^a-z0-9]", "", url.rsplit(".", 1)[-1].lower())[:4]
    if ext not in ("mp4", "webm", "gif", "png", "jpg", "jpeg", "webp", "zip", *SOUND_EXT):
        return err("That file can't be used here.")
    folder = os.path.join(dl_settings()["folder"], "Found clips")
    path = os.path.join(folder, f"{name}.{ext}")
    gid = uuid.uuid4().hex[:10]
    g = GETS[gid] = {"p": 0.0, "path": path, "name": os.path.basename(path), "done": False, "error": ""}
    if os.path.isfile(path) and os.path.getsize(path) > 0:
        g.update(p=1.0, done=True)
        return jsonify(id=gid, **g)

    def go():
        try:
            os.makedirs(folder, exist_ok=True)
            tmp = path + f".{gid}.part"
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": AGENT}), timeout=40) as r, open(tmp, "wb") as fh:
                total, got = int(r.headers.get("Content-Length") or 0), 0
                while True:
                    b = r.read(1 << 17)
                    if not b:
                        break
                    fh.write(b)
                    got += len(b)
                    g["p"] = got / total if total else 0.5
            if not got or (total and got < total):
                raise OSError("cut off")
            os.replace(tmp, path)
            g.update(p=1.0, done=True)
        except OSError as e:
            _rm(path + f".{gid}.part")
            g.update(done=True, error="There is no room left on the disk." if getattr(e, "errno", 0) == 28 else "The download was cut off. Try again.")
    threading.Thread(target=go, daemon=True).start()
    return jsonify(id=gid, **g)


@app.get("/api/find/file/<gid>")
def api_find_file(gid):
    """The fetched picture itself, for the tools that work on it right in the page."""
    g = GETS.get(gid)
    if not g or not g["done"] or g["error"] or not os.path.isfile(g["path"]):
        return err("Not found.", 404)
    return send_file(g["path"])


@app.get("/api/find/get/<gid>")
def api_find_got(gid):
    g = GETS.get(gid)
    return jsonify(g) if g else err("Not found.", 404)
