"""Voice: text to speech and captions."""

import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import threading
import time
import uuid

from flask import jsonify, request, send_file

from .config import app, BASE_DIR, FROZEN, log, UPLOAD_DIR, VOICE_DIR
from .helpers import _rm, err, media_upload, ORIGIN, run, safe_ext
from .song import peaks_low, song_peaks
from .clips import AUDIOS
from .look import atempo_chain
from .shell import system_specs

# ============================================================ Voice: text to speech, word timing, voice engines
# Engines:  kokoro  - small, runs on any CPU, a 354 MB download the first time (always offered)
#           qwen    - Qwen3-TTS in its own Python next to Kiru; only offered when the graphics card has 6 GB or more
#           fish / gemini - cloud voices with the user's own free key (optional; the only part that needs the internet)
# Every engine hands back plain speech at speed 1; speed and pitch are applied by FFmpeg afterwards, so they work the
# same everywhere and can be changed later without speaking the text again.
VO_DIR = os.path.join(BASE_DIR, "Voiceovers")                # finished voice-overs: ordinary .wav files a saved project can find again
VO_TAKES = os.path.join(VO_DIR, "takes")                     # the untouched speech of each take + its word timing
VOICE_CFG = os.path.join(BASE_DIR, "voice_keys.json")        # API keys and saved voices: never part of a project file
VOICE_PREVIEW = "Hello, this is how I sound."
KOKORO_BASE = "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/"
KOKORO_FILES = (("kokoro-v1.0.onnx", 325532387), ("voices-v1.0.bin", 28214398))
KOKORO_LANG = {"a": ("en-us", "American"), "b": ("en-gb", "British"), "j": ("ja", "Japanese"), "z": ("cmn", "Mandarin"),
               "e": ("es", "Spanish"), "f": ("fr-fr", "French"), "h": ("hi", "Hindi"), "i": ("it", "Italian"), "p": ("pt-br", "Portuguese")}
KOKORO_VOICES = ("af_heart af_bella af_nicole af_aoede af_kore af_sarah af_nova af_sky af_alloy af_jessica af_river "
                 "am_michael am_fenrir am_puck am_echo am_eric am_liam am_onyx am_adam am_santa "
                 "bf_emma bf_isabella bf_alice bf_lily bm_george bm_fable bm_lewis bm_daniel "
                 "jf_alpha jf_gongitsune jf_nezumi jf_tebukuro jm_kumo zf_xiaobei zf_xiaoni zf_xiaoxiao zf_xiaoyi zm_yunjian zm_yunxi zm_yunxia zm_yunyang "
                 "ef_dora em_alex em_santa ff_siwis hf_alpha hf_beta hm_omega hm_psi if_sara im_nicola pf_dora pm_alex pm_santa").split()
QWEN_SPEAKERS = (("Ryan", "English", "male", "dynamic, strong rhythm"), ("Aiden", "English", "male", "sunny, clear"),
                 ("Ono_Anna", "Japanese", "female", "playful, light"), ("Sohee", "Korean", "female", "warm, emotional"),
                 ("Vivian", "Chinese", "female", "bright, a little edgy"), ("Serena", "Chinese", "female", "warm, gentle"),
                 ("Uncle_Fu", "Chinese", "male", "seasoned, low and mellow"), ("Dylan", "Chinese", "male", "young, natural"),
                 ("Eric", "Chinese", "male", "lively, slightly husky"))
QWEN_LANGS = ("Auto", "English", "Japanese", "Chinese", "Korean", "German", "French", "Russian", "Portuguese", "Spanish", "Italian")
GEMINI_VOICES = (("Zephyr", "Bright"), ("Puck", "Upbeat"), ("Charon", "Informative"), ("Kore", "Firm"), ("Fenrir", "Excitable"), ("Leda", "Youthful"),
                 ("Orus", "Firm"), ("Aoede", "Breezy"), ("Callirrhoe", "Easy-going"), ("Autonoe", "Bright"), ("Enceladus", "Breathy"), ("Iapetus", "Clear"),
                 ("Umbriel", "Easy-going"), ("Algieba", "Smooth"), ("Despina", "Smooth"), ("Erinome", "Clear"), ("Algenib", "Gravelly"), ("Rasalgethi", "Informative"),
                 ("Laomedeia", "Upbeat"), ("Achernar", "Soft"), ("Alnilam", "Firm"), ("Schedar", "Even"), ("Gacrux", "Mature"), ("Pulcherrima", "Forward"),
                 ("Achird", "Friendly"), ("Zubenelgenubi", "Casual"), ("Vindemiatrix", "Gentle"), ("Sadachbia", "Lively"), ("Sadaltager", "Knowledgeable"), ("Sulafat", "Warm"))
GEMINI_MODELS = ("gemini-3.8-flash-tts", "gemini-3.8-flash-lite-tts", "gemini-2.5-flash-preview-tts")
FISH_URL = os.environ.get("KIRU_FISH_URL") or "https://api.fish.audio"
GEMINI_URL = os.environ.get("KIRU_GEMINI_URL") or "https://generativelanguage.googleapis.com"
TTS = {"kokoro": None, "lock": threading.Lock(), "cfg_lock": threading.Lock(), "inst": {}, "jobs": {}, "qwen": None, "qlock": threading.Lock(), "rubber": None}


class VoiceError(RuntimeError):
    """Something the user can read and act on (no key, no internet, engine not installed)."""


def voice_cfg():
    try:
        with open(VOICE_CFG, encoding="utf-8") as fh:
            d = json.load(fh)
        return d if isinstance(d, dict) else {}
    except (OSError, ValueError):
        return {}


def voice_cfg_save(d):
    with TTS["cfg_lock"]:
        tmp = VOICE_CFG + ".tmp"
        with open(tmp, "w", encoding="utf-8") as fh:
            json.dump(d, fh)
        os.replace(tmp, VOICE_CFG)


def qwen_tier():
    """0 = not offered on this PC, 1 = the small models (6 GB cards), 2 = the large ones with Voice Design (8 GB and up)."""
    force = os.environ.get("KIRU_QWEN_TIER")
    if force is not None:
        return max(0, min(2, int(force or 0)))
    v = int(system_specs().get("vram_mb") or 0)
    return 2 if v >= 7600 else 1 if v >= 5600 else 0


def kokoro_state():
    have = all(os.path.isfile(os.path.join(VOICE_DIR, "kokoro", n)) and os.path.getsize(os.path.join(VOICE_DIR, "kokoro", n)) == size for n, size in KOKORO_FILES)
    try:
        import importlib.util
        lib = importlib.util.find_spec("kokoro_onnx") is not None
    except Exception:
        lib = False
    return "missing" if not lib else "ready" if have else "download"


def _download(url, dst, prog, base, share, timeout=60):
    """One file with progress into prog['p'] (0..1 over the whole install) - written under a temporary name first."""
    import urllib.request
    req = urllib.request.Request(url, headers={"User-Agent": "Kiru"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        total = int(r.headers.get("Content-Length") or 0)
        got = 0
        with open(dst + ".part", "wb") as fh:
            while True:
                if prog.get("cancel"):
                    raise VoiceError("Cancelled.")
                b = r.read(1 << 18)
                if not b:
                    break
                fh.write(b)
                got += len(b)
                if total:
                    prog["p"] = base + share * got / total
    os.replace(dst + ".part", dst)


def _install_kokoro(prog):
    d = os.path.join(VOICE_DIR, "kokoro")
    os.makedirs(d, exist_ok=True)
    whole = sum(s for _n, s in KOKORO_FILES)
    done = 0
    for name, size in KOKORO_FILES:
        p = os.path.join(d, name)
        if not (os.path.isfile(p) and os.path.getsize(p) == size):
            prog["note"] = "Downloading " + name
            _download(KOKORO_BASE + name, p, prog, done / whole, size / whole)
        done += size
    prog["p"] = 1.0


# ---------------------------------------------------------------- Qwen3-TTS: its own Python, kept apart from Kiru
QWEN_WORKER = r'''
import json, os, sys, wave, math, struct
FAKE = os.environ.get("KIRU_QWEN_FAKE") == "1"
MODELS = {}
def say(o):
    sys.stdout.write(json.dumps(o) + "\n"); sys.stdout.flush()
def fake(text, out):
    sr, n = 24000, 0
    with wave.open(out, "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(sr)
        for i, word in enumerate(text.split()):
            L = int(sr * (0.09 + 0.05 * len(word)))
            w.writeframes(b"".join(struct.pack("<h", int(9000 * math.sin(2 * math.pi * (180 + 40 * (i % 5)) * k / sr) * min(1, k / 400, (L - k) / 400))) for k in range(L)))
            w.writeframes(b"\0\0" * int(sr * (0.32 if word[-1:] in ".!?" else 0.16 if word[-1:] in ",;:" else 0.03)))
    return sr
def model(name):
    if name not in MODELS:
        import torch
        from qwen_tts import Qwen3TTSModel
        for k in list(MODELS):                       # one model in the graphics memory at a time
            del MODELS[k]
        if torch.cuda.is_available():
            torch.cuda.empty_cache()
        cuda = torch.cuda.is_available()
        MODELS[name] = Qwen3TTSModel.from_pretrained(name, device_map="cuda:0" if cuda else "cpu", dtype=torch.bfloat16 if cuda else torch.float32)
    return MODELS[name]
say({"hello": True, "fake": FAKE})
for line in sys.stdin:
    try:
        q = json.loads(line)
        if q.get("op") == "quit":
            break
        if q.get("op") == "ping":
            say({"ok": True}); continue
        text, out = q["text"], q["out"]
        if FAKE:
            say({"ok": True, "sr": fake(text, out)}); continue
        import soundfile as sf
        m = model(q["model"])
        lang = q.get("lang") or "Auto"
        if q["mode"] == "preset":
            wavs, sr = m.generate_custom_voice(text=text, speaker=q["voice"], language=lang, instruct=q.get("style") or None)
        elif q["mode"] == "design":
            wavs, sr = m.generate_voice_design(text=text, instruct=q["style"], language=lang)
        else:
            wavs, sr = m.generate_voice_clone(text=text, language=lang, ref_audio=q["ref"], ref_text=q.get("ref_text") or None, x_vector_only_mode=not q.get("ref_text"))
        sf.write(out, wavs[0], sr)
        say({"ok": True, "sr": sr})
    except Exception as e:
        say({"ok": False, "error": type(e).__name__ + ": " + str(e)[:400]})
'''


def qwen_dir():
    return os.path.join(VOICE_DIR, "qwen")


def qwen_info():
    try:
        with open(os.path.join(qwen_dir(), "installed.json"), encoding="utf-8") as fh:
            d = json.load(fh)
        return d if os.path.isfile(d.get("py", "")) else None
    except (OSError, ValueError):
        return None


def qwen_state():
    if os.environ.get("KIRU_QWEN_FAKE") == "1":
        return "ready"
    return "ready" if qwen_info() else "download"


def _pipe(prog, cmd, env=None, cwd=None, span=None, label=""):
    """A long install step: its last line shows in the Voice panel, everything goes to the install log.
    span = (from, to): the tool prints percentages (7-Zip redraws one line with them) and the bar moves between those two points."""
    prog["log"] = prog.get("log", []) + ["> " + " ".join(os.path.basename(c) if os.sep in c else c for c in cmd)]
    p = subprocess.Popen(cmd, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, env=env, cwd=cwd,
                         creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    prog["proc"] = p
    buf, last = b"", ""

    def killer():                                           # Cancel works even while the tool prints nothing
        while p.poll() is None:
            if prog.get("cancel"):
                try:
                    p.kill()
                except Exception:
                    pass
                return
            time.sleep(0.3)
    threading.Thread(target=killer, daemon=True).start()
    while True:
        chunk = p.stdout.read1(4096) if hasattr(p.stdout, "read1") else p.stdout.read(4096)
        if not chunk:
            break
        buf += chunk
        parts = re.split(rb"[\r\n]+", buf)
        buf = parts.pop()
        for raw in parts:
            line = raw.decode("utf-8", "replace").strip()
            if not line:
                continue
            m = re.match(r"^(\d{1,3})%", line)
            if m and span:
                pct = min(100, int(m.group(1)))
                prog["p"] = span[0] + (span[1] - span[0]) * pct / 100
                prog["note"] = f"{label or 'Working'}: {pct}%"
                continue
            last = line
            if not span:
                prog["note"] = line[:140]
            prog["log"] = (prog["log"] + [line[:300]])[-200:]
    if p.wait() != 0:
        if prog.get("cancel"):
            raise VoiceError("Cancelled.")
        raise VoiceError("A step of the install failed: " + (last or prog.get("note") or "see the log"))


def _install_qwen(prog):
    import zipfile
    d = qwen_dir()
    os.makedirs(d, exist_ok=True)
    if os.name == "nt":                                     # Windows: a private copy of Python, nothing is installed system-wide
        pyd = os.path.join(d, "python")
        py = os.path.join(pyd, "python.exe")
        if not os.path.isfile(py):
            prog["note"] = "Downloading Python (11 MB)"
            z = os.path.join(d, "python.zip")
            _download("https://www.python.org/ftp/python/3.12.8/python-3.12.8-embed-amd64.zip", z, prog, 0.0, 0.03)
            with zipfile.ZipFile(z) as zf:
                zf.extractall(pyd)
            _rm(z)
            for fn in os.listdir(pyd):                      # the embeddable Python ignores site-packages until its ._pth file says otherwise
                if fn.endswith("._pth"):
                    with open(os.path.join(pyd, fn), "w", encoding="utf-8") as fh:
                        fh.write("python312.zip\n.\nLib\\site-packages\nimport site\n")
        if not os.path.isdir(os.path.join(pyd, "Lib", "site-packages", "pip")):
            gp = os.path.join(d, "get-pip.py")
            _download("https://bootstrap.pypa.io/get-pip.py", gp, prog, 0.03, 0.01)
            _pipe(prog, [py, gp, "--no-warn-script-location"])
            _rm(gp)
    else:
        env_dir = os.path.join(d, "env")
        py = os.path.join(env_dir, "bin", "python")
        if not os.path.isfile(py):
            base = sys.executable if not FROZEN else (shutil.which("python3") or "")
            if not base:
                raise VoiceError("Python 3 was not found on this computer. Install Python 3.10 - 3.12, then try again.")
            prog["note"] = "Making a Python environment"
            _pipe(prog, [base, "-m", "venv", env_dir])
    pip = [py, "-m", "pip", "install", "--no-warn-script-location", "--disable-pip-version-check"]
    prog["p"], prog["note"] = 0.05, "Downloading PyTorch (about 2.5 GB)"
    _pipe(prog, pip + (["torch", "torchaudio", "--index-url", "https://download.pytorch.org/whl/cu124"] if sys.platform != "darwin" else ["torch", "torchaudio"]))
    prog["p"], prog["note"] = 0.7, "Installing Qwen3-TTS"
    _pipe(prog, pip + ["qwen-tts", "soundfile"])
    with open(os.path.join(d, "worker.py"), "w", encoding="utf-8") as fh:
        fh.write(QWEN_WORKER)
    prog["p"], prog["note"] = 0.95, "Checking the install"
    _pipe(prog, [py, "-c", "import torch, qwen_tts; print('torch', torch.__version__, 'cuda', torch.cuda.is_available())"])
    with open(os.path.join(d, "installed.json"), "w", encoding="utf-8") as fh:
        json.dump({"py": py, "tier": qwen_tier()}, fh)
    prog["p"] = 1.0


def qwen_stop():
    with TTS["qlock"]:
        p, TTS["qwen"] = TTS["qwen"], None
    try:
        if p and p.poll() is None:
            p.stdin.write('{"op": "quit"}\n')
            p.stdin.flush()
            p.wait(timeout=3)
    except Exception:
        try:
            p.kill()
        except Exception:
            pass
    return bool(p)


def qwen_ask(q, timeout=1800):
    """One request to the Qwen3-TTS helper (started on first use, kept running so the model stays loaded)."""
    with TTS["qlock"]:
        p = TTS["qwen"]
        if p is None or p.poll() is not None:
            fake = os.environ.get("KIRU_QWEN_FAKE") == "1"
            info = qwen_info()
            if not fake and not info:
                raise VoiceError("Qwen3-TTS is not installed yet. Click Install in the Voice panel.")
            os.makedirs(qwen_dir(), exist_ok=True)
            wk = os.path.join(qwen_dir(), "worker.py")
            with open(wk, "w", encoding="utf-8") as fh:
                fh.write(QWEN_WORKER)
            env = dict(os.environ, HF_HOME=os.path.join(qwen_dir(), "models"), PYTHONIOENCODING="utf-8", PYTHONUNBUFFERED="1")
            p = subprocess.Popen([sys.executable if fake and not FROZEN else info["py"] if info else "python3", wk], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                 stderr=open(os.path.join(qwen_dir(), "worker.log"), "a", encoding="utf-8"), text=True, encoding="utf-8", env=env,
                                 creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
            TTS["qwen"] = p
            p.stdout.readline()
        try:
            p.stdin.write(json.dumps(q) + "\n")
            p.stdin.flush()
            line = p.stdout.readline()
        except (OSError, ValueError):
            line = ""
        if not line:
            TTS["qwen"] = None
            raise VoiceError("The Qwen3-TTS engine stopped. The reason is in voices/qwen/worker.log (often: not enough graphics memory).")
    a = json.loads(line)
    if not a.get("ok"):
        raise VoiceError("Qwen3-TTS: " + str(a.get("error") or "failed"))
    return a


def qwen_model(mode):
    size = "1.7B" if qwen_tier() >= 2 else "0.6B"
    return f"Qwen/Qwen3-TTS-12Hz-{size}-" + {"preset": "CustomVoice", "design": "VoiceDesign", "clone": "Base"}[mode]


# ---------------------------------------------------------------- speaking one piece of text
def _wav_read(path):
    """A .wav as float32 mono + its sample rate (speech engines write 16-bit or float files)."""
    import soundfile as sf
    a, sr = sf.read(path, dtype="float32", always_2d=True)
    return a.mean(axis=1), int(sr)


def _http(url, data=None, headers=None, timeout=90, what="the voice service"):
    import urllib.request
    import urllib.error
    try:
        req = urllib.request.Request(url, data=data, headers=dict({"User-Agent": "Kiru"}, **(headers or {})))
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.read()
    except urllib.error.HTTPError as e:
        body = ""
        try:
            body = e.read().decode("utf-8", "replace")[:300]
        except Exception:
            pass
        if e.code in (401, 403):
            raise VoiceError(f"{what} did not accept the API key (error {e.code}). Check the key in the Voice panel.")
        if e.code in (402, 429):
            raise VoiceError(f"{what}: the free allowance is used up for now, or the free period has ended (error {e.code}). Try again later, or use a local voice such as Kokoro.")
        raise VoiceError(f"{what} answered with error {e.code}. {body}")
    except VoiceError:
        raise
    except Exception as e:
        raise VoiceError(f"Could not reach {what}. Check the internet connection. Local voices keep working offline. ({type(e).__name__})")


def _voice_idle():
    """Kokoro (about 400 MB of memory) and the Qwen3-TTS helper (several GB of graphics memory, which exports want too)
    are let go after 5 minutes without a line to speak. The next line loads them again."""
    while True:
        time.sleep(30)
        try:
            if not TTS.get("busy") and time.time() - TTS.get("used", 0) > 300 and (TTS["kokoro"] is not None or TTS["qwen"] is not None):
                voice_free()
        except Exception:
            pass


def speak(engine, voice, text, style="", lang=""):
    """-> (float32 mono samples, sample rate) of 'text' in that voice, at normal speed."""
    TTS["busy"] = TTS.get("busy", 0) + 1
    try:
        return _speak(engine, voice, text, style, lang)
    finally:
        TTS["busy"] -= 1
        TTS["used"] = time.time()
        if not TTS.get("idle"):
            TTS["idle"] = True
            threading.Thread(target=_voice_idle, daemon=True).start()


def _speak(engine, voice, text, style="", lang=""):
    import numpy as np
    tmp = os.path.join(UPLOAD_DIR, "tts_" + uuid.uuid4().hex[:10])
    if engine == "kokoro":
        if kokoro_state() != "ready":
            raise VoiceError("The Kokoro voice pack is not downloaded yet. Click Download in the Voice panel.")
        with TTS["lock"]:
            if TTS["kokoro"] is None:
                from kokoro_onnx import Kokoro
                TTS["kokoro"] = Kokoro(os.path.join(VOICE_DIR, "kokoro", KOKORO_FILES[0][0]), os.path.join(VOICE_DIR, "kokoro", KOKORO_FILES[1][0]))
            k = TTS["kokoro"]
            v = voice
            if voice.startswith("mix:"):                    # a blend of two voices: mix:af_heart:am_puck:40
                _m, a, b, pct = (voice.split(":") + ["50"])[:4]
                if a not in KOKORO_VOICES or b not in KOKORO_VOICES:
                    raise VoiceError("That blended voice points at voices Kokoro does not have. Remove it and blend it again.")
                w = max(0.0, min(1.0, float(pct) / 100))
                v = k.get_voice_style(a) * (1 - w) + k.get_voice_style(b) * w
                voice = a
            elif voice not in KOKORO_VOICES:
                raise VoiceError("Kokoro has no voice with that name. Pick one from the list.")
            s, sr = k.create(text, voice=v, speed=1.0, lang=KOKORO_LANG.get(voice[:1], KOKORO_LANG["a"])[0])
        return np.asarray(s, dtype="float32"), int(sr)
    if engine == "qwen":
        out = tmp + ".wav"
        q = {"op": "say", "text": text, "out": out, "lang": lang or "Auto", "style": style}
        if voice.startswith("design:"):
            q.update(mode="design", style=(voice[7:] + (". " + style if style else "")))
        elif voice.startswith("clone:"):
            c = next((x for x in voice_cfg().get("clones", []) if x.get("id") == voice[6:]), None)
            if not c or not os.path.isfile(c.get("path", "")):
                raise VoiceError("That cloned voice's sample clip is gone. Add the voice again.")
            q.update(mode="clone", ref=c["path"], ref_text=c.get("text") or "")
        else:
            q.update(mode="preset", voice=voice)
        if q["mode"] == "design" and qwen_tier() < 2 and os.environ.get("KIRU_QWEN_FAKE") != "1":
            raise VoiceError("Voice Design needs a graphics card with 8 GB or more.")
        q["model"] = qwen_model(q["mode"])
        try:
            qwen_ask(q)
            return _wav_read(out)
        finally:
            _rm(out)
    cfg = voice_cfg()
    if engine == "fish":
        key = (cfg.get("fish") or "").strip()
        if not key:
            raise VoiceError("Fish Audio needs your API key. Paste it in the Voice panel (it is free to get).")
        body = {"text": text, "format": "wav", "normalize": True}
        if voice and voice != "default":
            body["reference_id"] = voice
        if style:                                           # S2 voices take a direction in brackets in front of the line
            body["text"] = f"[{style}] {text}"
        hd = {"Authorization": "Bearer " + key, "Content-Type": "application/json", "model": cfg.get("fish_model") or "s2.1-pro-free"}
        try:
            raw = _http(FISH_URL + "/v1/tts", json.dumps(body).encode("utf-8"), hd, 180, "Fish Audio")
        except VoiceError as e:
            if "API key" in str(e) or "allowance" in str(e) or "Could not reach" in str(e):
                raise
            body.pop("format")                              # (an answer that refuses WAV: take the MP3 it sends by default)
            raw = _http(FISH_URL + "/v1/tts", json.dumps(body).encode("utf-8"), hd, 180, "Fish Audio")
        out = tmp + ".bin"
    elif engine == "gemini":
        import base64
        key = (cfg.get("gemini") or "").strip()
        if not key:
            raise VoiceError("Gemini needs your API key. Paste it in the Voice panel (it is free to get on Google's API key page).")
        models = ([cfg["gemini_model"]] if cfg.get("gemini_model") else []) + [m for m in GEMINI_MODELS if m != cfg.get("gemini_model")]
        raw, last = None, None
        for m in models:
            for form in (lambda: {"voice": voice}, lambda: {"prebuiltVoiceConfig": {"voiceName": voice}}):
                part = {"text": text}
                if style and "prebuilt" not in json.dumps(form()):
                    part["speech_metadata"] = {"style": style}
                elif style:
                    part["text"] = f"Say this in a {style} way: {text}"
                body = {"contents": [{"role": "user", "parts": [part]}],
                        "generationConfig": {"responseModalities": ["AUDIO"], "speechConfig": {"voiceConfig": form()}}}
                try:
                    j = json.loads(_http(f"{GEMINI_URL}/v1beta/models/{m}:generateContent", json.dumps(body).encode("utf-8"),
                                         {"x-goog-api-key": key, "Content-Type": "application/json"}, 180, "Gemini"))
                    d = j["candidates"][0]["content"]["parts"][0]["inlineData"]
                    raw = base64.b64decode(d["data"])
                    if raw[:4] != b"RIFF":                  # bare 16-bit samples: give them a .wav header
                        import io
                        import wave
                        rate = 24000
                        mt = re.search(r"rate=(\d+)", str(d.get("mimeType") or ""))
                        if mt:
                            rate = int(mt.group(1))
                        bio = io.BytesIO()
                        with wave.open(bio, "wb") as w:
                            w.setnchannels(1)
                            w.setsampwidth(2)
                            w.setframerate(rate)
                            w.writeframes(raw)
                        raw = bio.getvalue()
                    break
                except VoiceError as e:
                    last = e
                    if "API key" in str(e) or "allowance" in str(e) or "Could not reach" in str(e):
                        raise
                except (KeyError, IndexError, ValueError, TypeError):
                    last = VoiceError("Gemini answered without audio. Try again, or pick another voice.")
            if raw:
                break
        if not raw:
            raise last or VoiceError("Gemini did not return audio.")
        out = tmp + ".bin"
    else:
        raise VoiceError("Unknown voice engine.")
    try:
        with open(out, "wb") as fh:
            fh.write(raw)
        wav = tmp + ".wav"
        r = run(["ffmpeg", "-v", "error", "-y", "-i", out, "-ac", "1", "-c:a", "pcm_s16le", wav], timeout=120)
        if r.returncode != 0 or not os.path.isfile(wav):
            raise VoiceError("The voice service sent something that is not audio. Try again.")
        return _wav_read(wav)
    finally:
        _rm(out)
        _rm(tmp + ".wav")


# ---------------------------------------------------------------- word timing
_VO_WORD = re.compile(r"\S+")


def split_sentences(text):
    """Speakable pieces: sentences, and very long ones cut again at a comma (keeps every engine inside its comfort zone)."""
    out = []
    for para in re.split(r"\n+", text.strip()):
        for s in re.split(r"(?<=[.!?…。！？])[\"')”]*\s+", para.strip()):
            s = s.strip()
            while len(s) > 260:
                cut = max(s.rfind(", ", 80, 240), s.rfind("; ", 80, 240), s.rfind(" ", 80, 240))
                if cut < 0:
                    break
                out.append(s[:cut + 1].strip())
                s = s[cut + 1:].strip()
            if s:
                out.append(s)
    return out


def _speech_span(a, sr):
    """(first, last) sample that is speech, and the quiet gaps in between as (start, end) samples."""
    import numpy as np
    hop = max(1, sr // 100)
    n = len(a) // hop
    if n < 3:
        return 0, len(a), []
    e = np.sqrt((a[:n * hop].reshape(n, hop) ** 2).mean(axis=1) + 1e-12)
    thr = max(0.004, float(np.percentile(e, 95)) * 0.06)
    loud = e > thr
    idx = np.flatnonzero(loud)
    if not len(idx):
        return 0, len(a), []
    i0, i1 = int(idx[0]), int(idx[-1]) + 1
    gaps, run0 = [], None
    for i in range(i0, i1):
        if not loud[i]:
            run0 = i if run0 is None else run0
        elif run0 is not None:
            if i - run0 >= 9:                               # 90 ms or more of quiet = a breath between words
                gaps.append((run0 * hop, i * hop))
            run0 = None
    return i0 * hop, i1 * hop, gaps


def align_words(a, sr, text, t_off=0.0):
    """When each word of 'text' is spoken inside the speech 'a': [{w, t0, t1}] in seconds (+ t_off).
    The speech's start and end are measured; breaths are matched to the commas and full stops; between those fixed
    points each word gets time in proportion to its length."""
    words = _VO_WORD.findall(text)
    if not words:
        return []
    s0, s1, gaps = _speech_span(a, sr)
    wt = [max(1.0, len(re.sub(r"[^\w]", "", w, flags=re.UNICODE)) + 1.2) for w in words]
    brk = [i for i, w in enumerate(words[:-1]) if re.search(r"[,;:.!?…—、。]+[\"')”]*$", w)]
    total = sum(wt)
    cum, c = [], 0.0
    for x in wt:
        c += x
        cum.append(c)
    pause_len = sum(g1 - g0 for g0, g1 in gaps)
    voiced = max(1, (s1 - s0) - pause_len)
    anchors = {}                                            # word index -> (end of that word, start of the next), samples
    used = set()
    for g0, g1 in sorted(gaps, key=lambda g: g[0] - g[1]):
        before = sum(b - a_ for a_, b in gaps if b <= g0)
        frac = (g0 - s0 - before) / voiced                   # how far through the spoken part this breath sits
        best = min((i for i in brk if i not in used), key=lambda i: abs(cum[i] / total - frac), default=None)
        if best is None or abs(cum[best] / total - frac) > 0.18:
            continue
        if any((j < best) != (anchors[j][0] < g0) for j in anchors):   # keep the order of text and sound the same
            continue
        used.add(best)
        anchors[best] = (g0, g1)
    out, seg_start, i0 = [], s0, 0
    for i in sorted(anchors) + [len(words) - 1]:
        end = anchors[i][0] if i in anchors else s1
        seg_w = sum(wt[i0:i + 1])
        t = seg_start
        for j in range(i0, i + 1):
            d = (end - seg_start) * wt[j] / seg_w
            out.append({"w": words[j], "t0": round(t_off + t / sr, 3), "t1": round(t_off + (t + d) / sr, 3)})
            t += d
        if i in anchors:
            seg_start = anchors[i][1]
        i0 = i + 1
    return out


def rubberband_ok():
    if TTS["rubber"] is None:
        try:
            TTS["rubber"] = "rubberband" in run(["ffmpeg", "-hide_banner", "-filters"], timeout=20).stdout
        except Exception:
            TTS["rubber"] = False
    return TTS["rubber"]


def voice_fx_filter(speed, pitch, sr):
    """FFmpeg filter for speed (0.5 .. 2, pitch kept) and pitch (-12 .. +12 semitones, length kept)."""
    k = 2 ** (pitch / 12.0)
    if abs(speed - 1) < 1e-3 and abs(pitch) < 1e-3:
        return "anull"
    if rubberband_ok():
        return f"rubberband=tempo={speed:.5f}:pitch={k:.6f}:formant=preserved:pitchq=quality"
    return (f"asetrate={sr * k:.2f},aresample={sr}," if abs(pitch) > 1e-3 else "") + atempo_chain(speed / k)


def voice_take(tid):
    try:
        with open(os.path.join(VO_TAKES, tid + ".json"), encoding="utf-8") as fh:
            t = json.load(fh)
        return t if os.path.isfile(os.path.join(VO_TAKES, tid + ".wav")) else None
    except (OSError, ValueError):
        return None


def voice_audio(src, dur):
    """A voice-over file as an entry of the audio table. The renderers read media from the upload folder, so it gets a
    working copy there; the file in Voiceovers/ stays the one a project remembers."""
    uid = uuid.uuid4().hex[:12]
    work = os.path.join(UPLOAD_DIR, uid + ".wav")
    shutil.copyfile(src, work)
    AUDIOS[uid] = {"path": work, "play_path": work, "name": os.path.basename(src), "duration": dur}
    ORIGIN[uid] = src
    return uid


def voice_render(tid, speed=1.0, pitch=0.0):
    """A take at this speed and pitch as a file in Voiceovers/ + an entry in the audio table. -> the JSON the page gets."""
    t = voice_take(tid)
    if not t:
        raise VoiceError("That voice take is no longer on this PC. Generate it again.")
    speed, pitch = max(0.5, min(2.0, float(speed))), max(-12.0, min(12.0, float(pitch)))
    raw = os.path.join(VO_TAKES, tid + ".wav")
    tag = ("" if abs(speed - 1) < 1e-3 else f"_x{int(round(speed * 100))}") + ("" if abs(pitch) < 1e-3 else f"_p{pitch:+.0f}")
    out = os.path.join(VO_DIR, f"{t['file']}{tag}.wav")
    if not os.path.isfile(out):
        r = run(["ffmpeg", "-v", "error", "-y", "-i", raw, "-af", voice_fx_filter(speed, pitch, t["sr"]) + ",aresample=48000", "-ac", "2", "-c:a", "pcm_s16le", out + ".tmp.wav"], timeout=600)
        if r.returncode != 0:
            _rm(out + ".tmp.wav")
            raise VoiceError("FFmpeg could not change the speed / pitch: " + (r.stderr or "").strip()[-200:])
        os.replace(out + ".tmp.wav", out)
    peaks, rate, dur = song_peaks(out)
    uid = voice_audio(out, dur)
    lo, lrate = peaks_low(peaks, rate)
    k = 1.0 / speed
    return {"id": uid, "url": f"/media/audio/{uid}", "name": t["name"], "file": os.path.basename(out), "path": out, "duration": round(dur, 4),
            "peaks": lo, "peakRate": lrate, "take": tid, "speed": speed, "pitch": pitch, "text": t["text"], "engine": t["engine"], "voice": t["voice"],
            "voiceName": t.get("voiceName") or t["voice"],
            "words": [{"w": w["w"], "t0": round(w["t0"] * k, 3), "t1": round(w["t1"] * k, 3)} for w in t["words"]],
            "sents": [{"text": s["text"], "t0": round(s["t0"] * k, 3), "t1": round(s["t1"] * k, 3)} for s in t["sents"]]}


def voice_generate(job, engine, voice, text, style, lang, speed, pitch, voice_name):
    import numpy as np
    import soundfile as sf
    sents = split_sentences(text)
    if not sents:
        raise VoiceError("Type something to say first.")
    one_call = engine in ("fish", "gemini")                 # cloud: one request for the whole script (a free allowance counts requests)
    parts, words, marks, t, sr = [], [], [], 0.0, 24000
    todo = [" ".join(sents)] if one_call else sents
    for i, s in enumerate(todo):
        if job.get("cancel"):
            raise VoiceError("Cancelled.")
        job.update(progress=i / len(todo), note=f"Speaking sentence {i + 1} of {len(todo)}" if len(todo) > 1 else "Speaking")
        a, sr_i = speak(engine, voice, s, style, lang)
        if not len(a):
            continue
        if parts and sr_i != sr:
            raise VoiceError("The engine changed its sound format half-way. Generate again.")
        sr = sr_i
        a0, a1, _g = _speech_span(a, sr)
        a = a[max(0, a0 - int(0.02 * sr)):min(len(a), a1 + int(0.05 * sr))]
        ws = align_words(a, sr, s, t)
        words += ws
        if one_call:                                        # sentence marks from the words (their full stops)
            k0 = 0
            for sx in sents:
                n = len(_VO_WORD.findall(sx))
                seg = ws[k0:k0 + n]
                if seg:
                    marks.append({"text": sx, "t0": seg[0]["t0"], "t1": seg[-1]["t1"]})
                k0 += n
        else:
            marks.append({"text": s, "t0": round(t + 0.02, 3), "t1": round(t + len(a) / sr, 3)})
        parts.append(a)
        t += len(a) / sr
        if i < len(todo) - 1:
            gap = np.zeros(int(sr * 0.28), dtype="float32")
            parts.append(gap)
            t += len(gap) / sr
    if not parts:
        raise VoiceError("The engine returned no sound for that text.")
    audio = np.concatenate(parts)
    peak = float(np.abs(audio).max()) or 1.0
    audio = audio * min(4.0, 0.89 / peak)                   # every voice at the same healthy level
    os.makedirs(VO_TAKES, exist_ok=True)
    tid = uuid.uuid4().hex[:10]
    slug = re.sub(r"[^A-Za-z0-9]+", "_", " ".join(text.split()[:5]))[:32].strip("_") or "voice"
    sf.write(os.path.join(VO_TAKES, tid + ".wav"), audio, sr, subtype="PCM_16")
    take = {"id": tid, "file": f"Voice_{slug}_{tid[:5]}", "name": "Voice: " + " ".join(text.split()[:6])[:44], "text": text, "engine": engine, "voice": voice,
            "voiceName": voice_name or voice, "style": style, "sr": sr, "words": words, "sents": marks}
    with open(os.path.join(VO_TAKES, tid + ".json"), "w", encoding="utf-8") as fh:
        json.dump(take, fh)
    job.update(progress=0.97, note="Finishing")
    return voice_render(tid, speed, pitch)


# ---------------------------------------------------------------- the Voice API
def _engines():
    cfg, out = voice_cfg(), []
    ks = kokoro_state()
    out.append({"id": "kokoro", "name": "Kokoro", "kind": "local", "state": ks, "size": "354 MB",
                "blurb": "Runs on any PC, no graphics card needed. 54 voices in 9 languages; English is its best.",
                "note": "This copy of Kiru was built without the Kokoro library (pip install kokoro-onnx)." if ks == "missing" else ""})
    tier = qwen_tier()
    if tier:
        out.append({"id": "qwen", "name": "Qwen3-TTS", "kind": "local", "state": qwen_state(), "tier": tier, "size": "about 6 GB" if tier < 2 else "about 8 GB",
                    "blurb": ("Uses your graphics card. Preset voices you can direct (\"angry, shouting\"), Voice Design (describe any voice) and cloning from a short clip."
                              if tier >= 2 else "Uses your graphics card (small models for 6 GB cards). Preset voices and cloning from a short clip."),
                    "note": "Each kind of voice (preset, designed, cloned) downloads its model the first time it is used."})
    for eid, name, blurb in (("fish", "Fish Audio", "Cloud. The large community voice library, searched with your own free key."),
                             ("gemini", "Gemini", "Cloud. 30 voices you can direct with a style line. Free key from Google.")):
        k = (cfg.get(eid) or "").strip()
        out.append({"id": eid, "name": name, "kind": "cloud", "state": "ready" if k else "needkey", "key": ("•" * 6 + k[-4:]) if k else "", "blurb": blurb,
                    "model": cfg.get(eid + "_model") or ("s2.1-pro-free" if eid == "fish" else "")})
    for e in out:
        ins = TTS["inst"].get(e["id"])
        if ins and ins.get("status") == "running":
            e.update(state="installing", progress=round(ins.get("p", 0), 4), note=ins.get("note", ""))
        elif ins and ins.get("status") == "error":
            e.update(error=ins.get("error", ""))
    return out


@app.get("/api/tts/engines")
def api_tts_engines():
    return jsonify({"engines": _engines(), "preview": VOICE_PREVIEW, "langs": list(QWEN_LANGS)})


@app.post("/api/tts/install/<eid>")
def api_tts_install(eid):
    """Download a local engine in the background (Kokoro: two files; Qwen3-TTS: Python, PyTorch and the library)."""
    if eid not in ("kokoro", "qwen") or (eid == "qwen" and not qwen_tier()):
        return err("Nothing to install for that engine.", 404)
    cur = TTS["inst"].get(eid)
    if cur and cur.get("status") == "running":
        if (request.get_json(silent=True) or {}).get("cancel"):
            cur["cancel"] = True
            try:
                if cur.get("proc") and cur["proc"].poll() is None:
                    cur["proc"].kill()
            except Exception:
                pass
        return jsonify(ok=True)
    voice_install_start(eid)
    return jsonify(ok=True)


def voice_install_start(eid):
    prog = TTS["inst"][eid] = {"status": "running", "p": 0.0, "note": "Starting"}

    def work():
        try:
            (_install_kokoro if eid == "kokoro" else _install_qwen)(prog)
            prog["status"] = "done"
        except Exception as e:
            log.info("voice install %s failed: %s", eid, e)
            prog.update(status="error", error=str(e) if isinstance(e, VoiceError) else
                        f"The download did not finish ({type(e).__name__}). Check the internet connection and try again.")
    threading.Thread(target=work, daemon=True).start()


@app.route("/api/tts/config", methods=["GET", "POST"])
def api_tts_config():
    """API keys (stored on this PC only, in voice_keys.json) and the voices the user saved."""
    cfg = voice_cfg()
    if request.method == "POST":
        b = request.get_json(silent=True) or {}
        for k in ("fish", "gemini", "fish_model", "gemini_model"):
            if k in b:
                cfg[k] = str(b[k] or "").strip()[:300]
        if isinstance(b.get("saved"), list):
            cfg["saved"] = [{"id": str(x.get("id"))[:400], "name": str(x.get("name"))[:60], "engine": str(x.get("engine"))[:12]}
                            for x in b["saved"][:200] if isinstance(x, dict) and x.get("id") and x.get("engine") in ("kokoro", "qwen")]
        try:
            voice_cfg_save(cfg)
        except OSError as e:
            return err("Could not save: " + str(e), 500)
    return jsonify({"saved": cfg.get("saved", []), "clones": [{"id": c["id"], "name": c["name"]} for c in cfg.get("clones", [])]})


@app.post("/api/tts/clone")
def api_tts_clone():
    """A voice from the user's own clip (Qwen3-TTS): 5 - 30 s of clean speech, and what is said in it when they know."""
    f = media_upload()
    name = (request.form.get("name") or "").strip()[:40] or "My voice"
    if request.form.get("delete"):
        cfg = voice_cfg()
        for c in cfg.get("clones", []):
            if c["id"] == request.form["delete"]:
                _rm(c.get("path", ""))
        cfg["clones"] = [c for c in cfg.get("clones", []) if c["id"] != request.form["delete"]]
        voice_cfg_save(cfg)
        return jsonify(ok=True)
    if not f or not f.filename:
        return err("No clip received.")
    cid = uuid.uuid4().hex[:8]
    d = os.path.join(VOICE_DIR, "clones")
    os.makedirs(d, exist_ok=True)
    src = os.path.join(UPLOAD_DIR, "clone_" + cid + safe_ext(f.filename))
    f.save(src)
    out = os.path.join(d, cid + ".wav")
    r = run(["ffmpeg", "-v", "error", "-y", "-i", src, "-t", "30", "-ac", "1", "-ar", "24000", "-c:a", "pcm_s16le", out], timeout=120)
    _rm(src)
    if r.returncode != 0 or not os.path.isfile(out):
        return err("That clip has no sound Kiru can read.")
    cfg = voice_cfg()
    cfg.setdefault("clones", []).append({"id": cid, "name": name, "path": out, "text": (request.form.get("text") or "").strip()[:600]})
    voice_cfg_save(cfg)
    return jsonify(id="clone:" + cid, name=name)


@app.get("/api/tts/voices")
def api_tts_voices():
    """The voices of one engine, filtered by the search box. Fish Audio is searched live with the user's key."""
    eid, q = request.args.get("engine", "kokoro"), (request.args.get("q") or "").strip().lower()
    cfg, out = voice_cfg(), []
    if eid == "kokoro":
        for s in cfg.get("saved", []):
            if s.get("engine") == "kokoro":
                out.append({"id": s["id"], "name": s["name"], "tags": ["blend", "saved"], "saved": True})
        for v in KOKORO_VOICES:
            g = "female" if v[1] == "f" else "male"
            out.append({"id": v, "name": v[3:].capitalize(), "tags": [KOKORO_LANG[v[0]][1], g]})
    elif eid == "qwen":
        for c in cfg.get("clones", []):
            out.append({"id": "clone:" + c["id"], "name": c["name"], "tags": ["cloned", "yours"], "clone": True})
        for s in cfg.get("saved", []):
            if s.get("engine") == "qwen":
                out.append({"id": s["id"], "name": s["name"], "tags": ["designed", "saved"], "saved": True})
        for n, lang, g, d in QWEN_SPEAKERS:
            out.append({"id": n, "name": n.replace("_", " "), "tags": [lang, g], "desc": d})
    elif eid == "gemini":
        for n, d in GEMINI_VOICES:
            out.append({"id": n, "name": n, "tags": [d]})
    elif eid == "fish":
        key = (cfg.get("fish") or "").strip()
        if not key:
            return jsonify({"voices": [], "error": "Paste your Fish Audio key first."})
        import urllib.parse
        scope = request.args.get("scope") or "popular"     # popular = the community library, official = Fish Audio's own voices, mine = the voices of this account
        qs = {"page_size": 40, "page_number": max(1, int(request.args.get("page") or 1)), "sort_by": "task_count" if not q else "score"}
        if q:
            qs["title"] = q
        if scope == "mine":
            qs["self"] = "true"
            qs["sort_by"] = "created_at"
        elif scope == "official":
            qs["licensed"] = "true"
        try:
            j = json.loads(_http(FISH_URL + "/model?" + urllib.parse.urlencode(qs), None, {"Authorization": "Bearer " + key}, 30, "Fish Audio"))
        except VoiceError as e:
            return jsonify({"voices": [], "error": str(e)})
        except ValueError:
            return jsonify({"voices": [], "error": "Fish Audio sent an answer Kiru could not read."})
        if scope == "popular" and not q:
            out.append({"id": "default", "name": "Fish default voice", "tags": ["preset"], "desc": "the voice Fish Audio uses when none is picked"})
        for it in j.get("items") or []:
            if it.get("dmca_taken_down") or it.get("type", "tts") != "tts" or it.get("state", "trained") != "trained":
                continue
            smp = next((s.get("audio") for s in (it.get("samples") or []) if str(s.get("audio") or "").startswith("http")), "")
            out.append({"id": it.get("_id"), "name": str(it.get("title") or "voice")[:60], "tags": [str(x)[:18] for x in ((it.get("languages") or [])[:2] + (it.get("tags") or [])[:3])],
                        "desc": str(it.get("description") or "")[:120], "sample": smp, "uses": it.get("task_count") or 0})
        return jsonify({"voices": out, "more": bool(j.get("has_more")) or len(j.get("items") or []) >= 40})
    if q:
        hay = lambda v: re.findall(r"\w+", (v["name"] + " " + " ".join(v["tags"]) + " " + v.get("desc", "")).lower())
        out = [v for v in out if all(any(h.startswith(w) for h in hay(v)) for w in re.findall(r"\w+", q))]
    return jsonify({"voices": out})


def _voice_job(fn):
    jid = uuid.uuid4().hex[:10]
    job = TTS["jobs"][jid] = {"status": "running", "progress": 0.0, "note": "Starting"}

    def work():
        try:
            job["result"] = fn(job)
            job["status"] = "done"
        except VoiceError as e:
            job.update(status="error", error=str(e))
        except Exception as e:
            import traceback
            log.info("voice job failed: %s", traceback.format_exc())
            job.update(status="error", error=f"The voice engine failed ({type(e).__name__}: {str(e)[:160]}).")
    threading.Thread(target=work, daemon=True).start()
    for k in list(TTS["jobs"])[:-40]:
        TTS["jobs"].pop(k, None)
    return jsonify(job=jid)


@app.post("/api/tts/generate")
def api_tts_generate():
    b = request.get_json(silent=True) or {}
    text = str(b.get("text") or "").strip()[:8000]
    engine, voice = str(b.get("engine") or "kokoro"), str(b.get("voice") or "")
    if not text:
        return err("Type something to say first.")
    if not voice:
        return err("Pick a voice first.")
    return _voice_job(lambda job: voice_generate(job, engine, voice, text, str(b.get("style") or "")[:300], str(b.get("lang") or "")[:20],
                                                 float(b.get("speed") or 1), float(b.get("pitch") or 0), str(b.get("voiceName") or "")[:60]))


@app.post("/api/tts/preview")
def api_tts_preview():
    """'Hello, this is how I sound.' in one voice. Made once, then kept in the cache."""
    b = request.get_json(silent=True) or {}
    engine, voice = str(b.get("engine") or "kokoro"), str(b.get("voice") or "")
    key = hashlib.sha1(f"{engine}|{voice}|{b.get('style') or ''}".encode("utf-8")).hexdigest()[:20]
    d = os.path.join(BASE_DIR, "_cache", "voice_preview")
    p = os.path.join(d, key + ".wav")

    def make(job):
        if not os.path.isfile(p):
            import soundfile as sf
            a, sr = speak(engine, voice, VOICE_PREVIEW, str(b.get("style") or "")[:300], "English" if engine == "qwen" else "")
            os.makedirs(d, exist_ok=True)
            sf.write(p + ".tmp.wav", a, sr, subtype="PCM_16")
            os.replace(p + ".tmp.wav", p)
        return {"url": "/media/ttsprev/" + key}
    return _voice_job(make)


@app.get("/media/ttsprev/<key>")
def media_ttsprev(key):
    p = os.path.join(BASE_DIR, "_cache", "voice_preview", re.sub(r"[^a-f0-9]", "", key) + ".wav")
    return send_file(p, conditional=True) if os.path.isfile(p) else err("Not found.", 404)


@app.get("/api/tts/job/<jid>")
def api_tts_job(jid):
    j = TTS["jobs"].get(jid)
    if not j:
        return err("Unknown job.", 404)
    return jsonify({k: j.get(k) for k in ("status", "progress", "note", "error", "result")})


@app.post("/api/tts/job/<jid>/cancel")
def api_tts_job_cancel(jid):
    j = TTS["jobs"].get(jid)
    if j:
        j["cancel"] = True
    return jsonify(ok=True)


@app.post("/api/tts/fx")
def api_tts_fx():
    """The same take at another speed / pitch (no new speech is generated)."""
    b = request.get_json(silent=True) or {}
    try:
        return jsonify(voice_render(str(b.get("take") or ""), float(b.get("speed") or 1), float(b.get("pitch") or 0)))
    except VoiceError as e:
        return err(str(e), 409)
    except Exception as e:
        return err(f"Could not change the voice clip ({type(e).__name__}).", 500)


@app.post("/api/tts/reopen")
def api_tts_reopen():
    """A saved project's voice-over: back in the audio table from its file in Voiceovers/ (or wherever the project says)."""
    b = request.get_json(silent=True) or {}
    p = str(b.get("path") or "")
    if not (p and os.path.isfile(p)):
        p = os.path.join(VO_DIR, os.path.basename(str(b.get("file") or "")))
    if not os.path.isfile(p) or os.path.splitext(p)[1].lower() != ".wav":
        return err("That voice-over file is gone.", 404)
    try:
        peaks, rate, dur = song_peaks(p)
    except Exception as e:
        return err(str(e), 500)
    uid = voice_audio(p, dur)
    lo, lrate = peaks_low(peaks, rate)
    return jsonify({"id": uid, "url": f"/media/audio/{uid}", "duration": round(dur, 4), "peaks": lo, "peakRate": lrate, "path": p})


def voice_free():
    """Leaving the Voice page / Purge: the speech models leave the memory (they load again on the next line)."""
    had = TTS["kokoro"] is not None
    with TTS["lock"]:
        TTS["kokoro"] = None
    return qwen_stop() or had
