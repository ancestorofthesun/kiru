"""Settings every part of Kiru shares: folders, sizes, ports, the Flask app."""

import logging
import os
import subprocess
import sys

from flask import Flask

"""
Kiru - the open-source AMV maker.

Everything runs on this machine only:
  - Server binds to 127.0.0.1 (not reachable from the network)
  - No CDNs, fonts or scripts are loaded from the internet
  - All working files live in ./_temp next to this script

Temp policy:
  - ./_temp is wiped when the app starts and when it closes
  - Unsaved exports in ./_temp/exports are deleted after 2 hours
  - A saved export is deleted from temp as soon as its download finishes

Output: 16:9, 9:16, 1:1, 4:5 or 21:9 at 30 fps (H.264 / HEVC / ProRes / VP9).
Queued exports go to ./Exports.
"""

log = logging.getLogger("kiru")        # everything Kiru says on the console goes through this logger
if not log.handlers:
    _h = logging.StreamHandler(sys.stdout or open(os.devnull, "w"))
    _h.setFormatter(logging.Formatter("%(message)s"))
    log.addHandler(_h)
    log.setLevel(logging.INFO)
    log.propagate = False

# ---------------------------------------------------------------------------
# Config
# ---------------------------------------------------------------------------
HOST = "127.0.0.1"
PORT_FIRST, PORT_LAST = 5000, 5019       # every Kiru window has its own engine on its own port: the first one 5000, the next one 5001...


def _env_num(name, default):
    try:
        return float(os.environ.get(name, "") or default)
    except ValueError:
        return default


def _port_arg():
    """--port N on the command line, else KIRU_PORT (set by the launcher for a second window), else 5000."""
    try:
        if "--port" in sys.argv:
            return int(sys.argv[sys.argv.index("--port") + 1])
        return int(os.environ.get("KIRU_PORT") or PORT_FIRST)
    except (ValueError, IndexError):
        return PORT_FIRST


PORT = _port_arg()
URL = f"http://localhost:{PORT}"
INSTANCE = "" if PORT == PORT_FIRST else f"_{PORT}"      # a second window keeps its temp folder and its auto-save apart from the first one's

OUTPUT_W = 1920          # default 16:9; set per render from the edit's aspect ratio
OUTPUT_H = 1080
FPS = 30

PULSE_FRAMES = 7         # zoom eases back over 7 frames
FLASH_FRAMES = 2         # heavy-beat white flash length
PULSE_ZOOM = 0.07        # normal beat -> 107%
HEAVY_ZOOM = 0.10        # heavy beat  -> 110%

# Installed build (Kiru.exe): everything the user owns (templates, fonts, exports, cut-out models, the temp folder) lives next to the
# program in %LOCALAPPDATA%\Kiru, which needs no administrator rights. From source: next to app.py.
FROZEN = bool(getattr(sys, "frozen", False))
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))          # the folder with app.py, web/ and locales/
BASE_DIR = os.path.dirname(os.path.abspath(sys.executable)) if FROZEN else ROOT
if FROZEN and os.name != "nt":                        # a Mac .app / a Linux install is read-only: keep the user's things in their own data folder
    BASE_DIR = os.path.join(os.path.expanduser("~/Library/Application Support") if sys.platform == "darwin"
                            else os.environ.get("XDG_DATA_HOME") or os.path.expanduser("~/.local/share"), "Kiru")
    os.makedirs(BASE_DIR, exist_ok=True)
if not FROZEN:                                         # from source (and the build's own tests): the FFmpeg the build bundles, when none is on PATH
    import shutil as _sh
    _vend = os.path.join(BASE_DIR, "vendor", "ffmpeg")
    if not _sh.which("ffmpeg") and os.path.isfile(os.path.join(_vend, "ffmpeg.exe" if os.name == "nt" else "ffmpeg")):
        os.environ["PATH"] = _vend + os.pathsep + os.environ.get("PATH", "")
if os.name == "nt":                                   # a windowed app must not flash a console for every FFmpeg call
    _popen_init = subprocess.Popen.__init__

    def _quiet_popen(self, *a, **k):
        k.setdefault("creationflags", 0x08000000)       # CREATE_NO_WINDOW
        _popen_init(self, *a, **k)
    subprocess.Popen.__init__ = _quiet_popen


def self_cmd(*args):
    """The command line that runs Kiru itself with a switch (the GPU check and the background-removal self-test run in their own process)."""
    return [sys.executable, *args] if FROZEN else [sys.executable, os.path.join(ROOT, "app.py"), *args]
TEMP_DIR = os.path.join(BASE_DIR, "_temp" + INSTANCE)
UPLOAD_DIR = os.path.join(TEMP_DIR, "uploads")
WORK_DIR = os.path.join(TEMP_DIR, "work")
EXPORT_DIR = os.path.join(TEMP_DIR, "exports")

EXPORT_MAX_AGE_SEC = 2 * 60 * 60     # unsaved exports live 2 hours
JANITOR_INTERVAL_SEC = 5 * 60        # check every 5 minutes

app = Flask("kiru", root_path=ROOT)


# the Image Editor's cut-out model lives next to the app (downloaded once by Start_Tool.bat), never fetched at run time
def _bundled(sub, fname):
    """A model the installer shipped: next to Kiru.exe (Windows), or inside the app bundle (macOS Resources / Linux folder)."""
    exe_dir = os.path.dirname(os.path.abspath(sys.executable)) if FROZEN else ROOT
    for d in (os.path.join(BASE_DIR, sub), os.path.join(exe_dir, sub), os.path.join(exe_dir, "..", "Resources", sub)):
        if os.path.isfile(os.path.join(d, fname)):
            return os.path.normpath(d)
    return None


MODEL_DIR = os.path.join(BASE_DIR, "background_removal")      # the background-removal models + the GPU test notes
VOICE_DIR = os.path.join(BASE_DIR, "voices")                  # downloaded voice models


def _move_old_folders():
    """Older Kiru builds kept these in "ai_model" and "ai_models": move them once, so nothing is downloaded again."""
    import shutil
    for old in ("ai_models", "ai_model"):
        src = os.path.join(BASE_DIR, old)
        if not os.path.isdir(src):
            continue
        for n in os.listdir(src):
            s = os.path.join(src, n)
            d = VOICE_DIR if (n == "voice" and os.path.isdir(s)) else os.path.join(MODEL_DIR, n)
            try:
                if not os.path.exists(d):
                    os.makedirs(os.path.dirname(d), exist_ok=True)
                    shutil.move(s, d)
            except OSError:
                pass
        try:
            left = os.listdir(src)
            if all(os.path.exists(VOICE_DIR if n == "voice" else os.path.join(MODEL_DIR, n)) for n in left):
                shutil.rmtree(src, ignore_errors=True)         # (only copies that are already in the new place are left)
        except OSError:
            pass


try:
    _move_old_folders()
except Exception:
    pass
os.environ.setdefault("U2NET_HOME", _bundled("background_removal", "isnet-general-use.onnx") or MODEL_DIR)

SONGS = {}   # id -> {path, play_path, play_mime, name, analysis}
CLIPS = {}   # id -> {path, play_path, play_mime, name, duration, width, height, status, error}
JOBS = {}    # id -> render job state
PHOTO_SECONDS = 10.0                      # a photo becomes a 10 s looping clip
