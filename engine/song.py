"""Song analysis: beats, hits, loudness, sections."""

import json
import os
import subprocess
import threading
import time
import uuid

from .config import BASE_DIR, log, WORK_DIR
from .helpers import spare_name, _fnum, _rm, NO_WINDOW, run

# ---------------------------------------------------------------------------
# librosa (imported lazily - it's slow; warmed up in the background on start)
# ---------------------------------------------------------------------------
_librosa = None
_librosa_lock = threading.Lock()


def get_librosa():
    global _librosa
    with _librosa_lock:
        if _librosa is None:
            import librosa  # noqa
            _librosa = librosa
    return _librosa


BOOT = {"t0": time.time(), "warm": False, "started": False}


def warm_up_librosa():
    try:
        get_librosa()
    except Exception as e:
        log.info(f"[warn] librosa failed to load: {e}")
    finally:
        BOOT["warm"] = True


# ---------------------------------------------------------------------------
# Song analysis
# ---------------------------------------------------------------------------
PEAK_DIR = os.path.join(BASE_DIR, "_cache", "waveforms")      # waveforms survive a restart: a file that was imported once is not decoded again
PEAK_LOW = 25                                                 # values per second of the small waveform (the full one has 100)


def _peak_key(path):
    """A name for this file's waveform that stays the same wherever the file lies: its size and its first and last 64 KB."""
    import hashlib
    h, n = hashlib.md5(), os.path.getsize(path)
    h.update(str(n).encode())
    with open(path, "rb") as f:
        h.update(f.read(65536))
        if n > 131072:
            f.seek(n - 65536)
            h.update(f.read(65536))
    return h.hexdigest()


def peaks_low(peaks, rate):
    """The small waveform (PEAK_LOW values a second): the loudest of every few values of the full one."""
    k = max(1, int(round(rate / PEAK_LOW)))
    return ([max(peaks[i:i + k]) for i in range(0, len(peaks), k)], rate / k) if k > 1 else (peaks, rate)


def song_peaks(path):
    """The waveform of a file's sound (full resolution). Read from the waveform cache on disk when this file was seen before;
    otherwise decoded once and written there, together with its small version."""
    key = None
    try:
        key = _peak_key(path)
        with open(os.path.join(PEAK_DIR, key + ".json"), encoding="utf-8") as f:
            j = json.load(f)
        if j.get("v") == 1 and j["peaks"]:
            return j["peaks"], j["rate"], j["dur"]
    except Exception:
        pass
    peaks, rate, dur = _decode_peaks(path)
    if key:
        try:
            os.makedirs(PEAK_DIR, exist_ok=True)
            lo, lr = peaks_low(peaks, rate)
            for name, pk, rt in ((key + ".json", peaks, rate), (key + "_low.json", lo, lr)):
                tmp = spare_name(os.path.join(PEAK_DIR, name))
                with open(tmp, "w", encoding="utf-8") as f:
                    json.dump({"v": 1, "peaks": pk, "rate": rt, "dur": dur}, f, separators=(",", ":"))
                os.replace(tmp, os.path.join(PEAK_DIR, name))
        except Exception:
            pass
    return peaks, rate, dur


def song_peaks_low(path):
    """The small waveform only (what the Timeline draws until you zoom in): straight from the cache when it is there."""
    try:
        with open(os.path.join(PEAK_DIR, _peak_key(path) + "_low.json"), encoding="utf-8") as f:
            j = json.load(f)
        if j.get("v") == 1 and j["peaks"]:
            return j["peaks"], j["rate"], j["dur"]
    except Exception:
        pass
    peaks, rate, dur = song_peaks(path)
    lo, lr = peaks_low(peaks, rate)
    return lo, lr, dur


def _decode_peaks(path):
    """Fast full-song waveform (~100 values/second, 0..99) without librosa,
    so the range picker can show the song before anything is analyzed."""
    import numpy as np
    sr = 8000
    bucket = sr // 100
    step = bucket * 4 * 6000                    # one minute of sound at a time
    proc = subprocess.Popen(["ffmpeg", "-v", "error", "-i", path, "-vn", "-ac", "1", "-ar", str(sr), "-f", "f32le", "-"],
                            stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, creationflags=NO_WINDOW)
    parts, samples, rest = [], 0, b""
    try:
        while True:
            buf = proc.stdout.read(step)
            if not buf:
                break
            buf = rest + buf
            k = len(buf) // (bucket * 4) * (bucket * 4)
            rest = buf[k:]
            if k:
                y = np.frombuffer(buf[:k], dtype=np.float32)
                samples += len(y)
                parts.append(np.abs(y).reshape(-1, bucket).max(axis=1))
    finally:
        proc.stdout.close()
        proc.wait()
    samples += len(rest) // 4
    if not parts:
        raise RuntimeError("Could not decode audio." if proc.returncode else "Audio is too short.")
    peaks = np.concatenate(parts)
    peaks = np.round(peaks / (peaks.max() + 1e-9) * 99).astype(int).tolist()
    return peaks, sr / bucket, samples / sr


AFX_TAPS = (1.0, 1.53, 2.11, 2.87, 3.71, 4.63)      # the reverb's echoes: each one later (times the first delay) and quieter


def parse_afx(a):
    """A clip's Audio Effects (Effect Controls > Audio Effects), cleaned. None = nothing switched on."""
    if not isinstance(a, dict):
        return None
    o = {"hp": _fnum(a.get("hp"), 0, 0, 2000), "lp": _fnum(a.get("lp"), 20000, 300, 20000),
         "cOn": bool(a.get("cOn")), "cThr": _fnum(a.get("cThr"), -18, -60, 0), "cRat": _fnum(a.get("cRat"), 4, 1, 20),
         "cAtt": _fnum(a.get("cAtt"), 10, 1, 200), "cRel": _fnum(a.get("cRel"), 200, 20, 2000),
         "rOn": bool(a.get("rOn")), "rRoom": _fnum(a.get("rRoom"), 40, 0, 100), "rDec": _fnum(a.get("rDec"), 40, 0, 100)}
    return o if (o["hp"] >= 20 or o["lp"] < 19990 or o["cOn"] or o["rOn"]) else None


def afx_taps(room, dec):
    """Reverb -> the echoes (delay in ms, gain) that both the preview and the render play. Room size sets how far apart
    they are, decay how slowly they die away."""
    d0, g0 = 15 + room * 0.85, 0.12 + 0.5 * dec / 100
    return [(d0 * k, g0 * (0.80 ** i)) for i, k in enumerate(AFX_TAPS)]


def afx_filter(a):
    """The FFmpeg filters of a clip's Audio Effects, in the order they are heard: EQ -> compressor -> reverb. '' = none."""
    if not a:
        return ""
    f = []
    if a["hp"] >= 20:
        f.append(f"highpass=f={a['hp']:.1f}")
    if a["lp"] < 19990:
        f.append(f"lowpass=f={a['lp']:.1f}")
    if a["cOn"]:
        f.append(f"acompressor=threshold={max(0.001, 10 ** (a['cThr'] / 20)):.6f}:ratio={a['cRat']:.2f}:attack={a['cAtt']:.2f}:release={a['cRel']:.2f}")
    if a["rOn"]:
        taps = afx_taps(a["rRoom"], a["rDec"])
        f.append("aecho=0.85:0.9:" + "|".join(f"{d:.1f}" for d, _ in taps) + ":" + "|".join(f"{g:.4f}" for _, g in taps))
    return "," + ",".join(f) if f else ""


MACRO_MIN_SEC = 4.0      # a Macro Section is never shorter than this (or 8 beats)


def label_macros(energy):
    """Name sections from their energy shape. It's a guess - the user can rename."""
    n = len(energy)
    if n == 1:
        return ["Section"]
    labels = []
    for i, e in enumerate(energy):
        prev = energy[i - 1] if i else None
        nxt = energy[i + 1] if i + 1 < n else None
        if i == 0 and e < 0.75:
            lab = "Intro"
        elif i == n - 1 and n > 2 and e < 0.75:
            lab = "Outro"
        elif e >= 0.8:
            lab = "Drop" if (prev is not None and e - prev >= 0.35) else "Chorus"
        elif nxt is not None and nxt >= 0.8 and (prev is None or e > prev + 0.05):
            lab = "Build"
        elif e < 0.45:
            lab = "Break"
        else:
            lab = "Verse"
        labels.append(lab)
    return labels


def novelty_bounds(sync, ibi, min_len, half=8):
    """Foote novelty on a beat-synced feature matrix: compare the `half` beats
    before each beat with the `half` after. Peaks = big structural changes.
    Returns beat indices where a new Macro Section starts."""
    import numpy as np
    n = sync.shape[1]
    if n < 2 * half + 2:
        return []
    d = np.empty((n, n), dtype=sync.dtype)          # beat-to-beat distances, a block of rows at a time: all at once is features x beats x beats (gigabytes for a long song)
    for r0 in range(0, n, 64):
        d[r0:r0 + 64] = np.linalg.norm(sync[:, r0:r0 + 64, None] - sync[:, None, :], axis=0)
    S = np.exp(-(d ** 2) / (np.median(d ** 2) + 1e-9))
    g = np.exp(-0.5 * (np.linspace(-1, 1, 2 * half) / 0.5) ** 2)
    K = np.outer(g, g) * np.outer(np.r_[-np.ones(half), np.ones(half)], np.r_[-np.ones(half), np.ones(half)])
    Sp = np.pad(S, half, mode="reflect")
    nov = np.array([(K * Sp[i:i + 2 * half, i:i + 2 * half]).sum() for i in range(n)])
    nov = np.maximum(0, nov)
    nov[:half // 2] = 0
    nov[-(half // 2):] = 0
    if nov.max() <= 0:
        return []
    nov /= nov.max()
    gap = max(2, int(round(min_len / max(ibi, 1e-3))))
    thr = max(0.25, nov.mean() + 0.5 * nov.std())
    picks = []
    for i in np.argsort(-nov):           # strongest first, keep spacing
        if nov[i] < thr:
            break
        if all(abs(i - p) >= gap for p in picks):
            picks.append(int(i))
    return sorted(p for p in picks if gap // 2 <= p <= n - gap // 2)


LONG_AUDIO_SEC = 300      # a range longer than this is measured a block at a time (see _long_features)


def _long_features(librosa, np, y, sr, hop):
    """Mel power (128 bands), chroma (12) and loudness (RMS) of a LONG recording, one block of the spectrum at a time.
    librosa's own calls each build the spectrum of the whole range at once (and the chroma one twice more to find the tuning):
    more than 1 GB for ten minutes of music. This gives the same frames (same window, same padding) from blocks of about
    95 seconds, so memory stays near 100 MB however long the range is. Only the tuning is taken from two minutes in the
    middle instead of from everything."""
    import inspect
    n_fft = 2048
    try:
        mode = inspect.signature(librosa.stft).parameters["pad_mode"].default
    except Exception:
        mode = "constant"
    yp = np.pad(y, n_fft // 2, mode=mode if mode in ("constant", "reflect") else "constant")
    total = 1 + (len(yp) - n_fft) // hop
    melb = librosa.filters.mel(sr=sr, n_fft=n_fft, n_mels=128)
    mid = len(y) // 2
    try:
        tuning = float(librosa.estimate_tuning(y=y[max(0, mid - 60 * sr):mid + 60 * sr], sr=sr, n_fft=n_fft))
    except Exception:
        tuning = 0.0
    chb = librosa.filters.chroma(sr=sr, n_fft=n_fft, tuning=tuning)
    mel = np.empty((128, total), dtype=np.float32)
    chroma = np.empty((12, total), dtype=np.float32)
    rms = np.empty(total, dtype=np.float32)
    block = 4096
    for f0 in range(0, total, block):
        f1 = min(total, f0 + block)
        seg = yp[f0 * hop:(f1 - 1) * hop + n_fft]
        P = np.abs(librosa.stft(seg, n_fft=n_fft, hop_length=hop, center=False)) ** 2
        mel[:, f0:f1] = melb @ P
        chroma[:, f0:f1] = librosa.util.normalize(chb @ P, norm=np.inf, axis=0)
        fr = librosa.util.frame(seg, frame_length=n_fft, hop_length=hop)
        rms[f0:f1] = np.sqrt(np.mean(fr.astype(np.float32) ** 2, axis=0))
        del P, fr
    return mel, chroma, rms


def analyze_song(path, a, b):
    """Analyze only [a, b] of the song. Returns beats (song-absolute times),
    per-beat strength/heaviness and the big structural Macro Sections."""
    librosa = get_librosa()
    import numpy as np
    from scipy.ndimage import median_filter

    wav = os.path.join(WORK_DIR, uuid.uuid4().hex + ".wav")
    out = run(["ffmpeg", "-v", "error", "-y", "-ss", f"{a:.4f}", "-t", f"{b - a:.4f}",
               "-i", path, "-vn", "-ac", "1", "-ar", "22050", "-f", "wav", wav], timeout=600)
    if out.returncode != 0:
        raise RuntimeError("Could not decode audio: " + out.stderr[-400:])
    try:
        try:                                       # (the file is already mono 22050 Hz: read it as it is, without the extra copies of the general loader)
            import soundfile as _sf
            y, sr = _sf.read(wav, dtype="float32", always_2d=False)
            if y.ndim != 1 or sr != 22050:
                raise ValueError("unexpected audio layout")
        except Exception:
            y, sr = librosa.load(wav, sr=22050, mono=True)
    finally:
        _rm(wav)

    dur = len(y) / sr
    if dur < 2:
        raise RuntimeError("The range is shorter than 2 seconds.")
    hop = 512

    long_ = dur > LONG_AUDIO_SEC
    if long_:
        mel_p, chroma_l, rms_l = _long_features(librosa, np, y, sr, hop)
        logmel = librosa.power_to_db(mel_p)
        del mel_p
        onset_env = librosa.onset.onset_strength(S=logmel, sr=sr, hop_length=hop)
    else:
        onset_env = librosa.onset.onset_strength(y=y, sr=sr, hop_length=hop)
    # trim=False: the default trims "weak" beats at both ends (drops quiet intros)
    tempo, beats = librosa.beat.beat_track(onset_envelope=onset_env, sr=sr,
                                           hop_length=hop, trim=False)
    tempo = float(np.atleast_1d(tempo)[0]) if np.size(tempo) else 0.0
    beats = np.asarray(beats, dtype=int)
    rms = rms_l if long_ else librosa.feature.rms(y=y, hop_length=hop)[0]
    if len(beats):   # ...but no markers on silence
        n_rms = len(rms)
        level = np.array([rms[max(0, x - 2):min(n_rms, x + 3)].mean() for x in beats])
        beats = beats[level >= 0.02 * rms.max()]
    beat_times = librosa.frames_to_time(beats, sr=sr, hop_length=hop)

    beat_list = []
    if len(beats):
        n_on, n_rms = len(onset_env), len(rms)
        strength = np.array([onset_env[max(0, x - 2):min(n_on, x + 3)].max() for x in beats])
        loud = np.array([rms[max(0, x - 2):min(n_rms, x + 3)].mean() for x in beats])
        strength = np.clip(strength / (np.percentile(strength, 95) + 1e-9), 0, 1)
        loud = np.clip(loud / (np.percentile(loud, 95) + 1e-9), 0, 1)
        score = strength * loud
        heavy = score >= max(np.percentile(score, 75), 0.35)
        beat_list = [[round(float(t) + a, 4), round(float(s), 3), bool(h)]
                     for t, s, h in zip(beat_times, strength, heavy)]

    # --- Macro Sections: big energy / timbre changes, cut on beats --------
    ibi = float(np.median(np.diff(beat_times))) if len(beat_times) > 1 else 0.5
    min_len = max(MACRO_MIN_SEC, 8 * ibi)
    bounds = [0.0]
    if len(beats) >= 16:
        mfcc = librosa.feature.mfcc(S=logmel, n_mfcc=13) if long_ else librosa.feature.mfcc(y=y, sr=sr, n_mfcc=13, hop_length=hop)
        chroma = chroma_l if long_ else librosa.feature.chroma_stft(y=y, sr=sr, hop_length=hop)
        rms_db = librosa.amplitude_to_db(rms[np.newaxis, :], ref=np.max)
        m = min(mfcc.shape[1], chroma.shape[1], rms_db.shape[1])

        def z(arr):
            return (arr - arr.mean(axis=1, keepdims=True)) / (arr.std(axis=1, keepdims=True) + 1e-6)

        # energy weighted strongest, timbre next, harmony least
        feat = np.vstack([z(mfcc[:, :m]) / np.sqrt(13) * 1.0,
                          z(chroma[:, :m]) / np.sqrt(12) * 0.6,
                          z(rms_db[:, :m]) * 1.8])
        bsel = beats[beats < m]
        sync = librosa.util.sync(feat, bsel, aggregate=np.median)[:, 1:]   # column j = beat j
        sync = median_filter(sync, size=(1, 3), mode="nearest")
        bounds += [float(beat_times[j]) for j in novelty_bounds(sync, ibi, min_len)]
    else:
        bounds += [i * 15.0 for i in range(1, int(dur // 15.0))]
    bounds = sorted(set(round(x, 4) for x in bounds if 0 <= x < dur - 0.5))
    bounds.append(round(dur, 4))
    changed = True                      # merge anything shorter than min_len
    while changed and len(bounds) > 2:
        changed = False
        for i in range(len(bounds) - 1):
            if bounds[i + 1] - bounds[i] < min_len:
                drop = i + 1 if i + 1 < len(bounds) - 1 else i
                if 0 < drop < len(bounds) - 1:
                    bounds.pop(drop)
                    changed = True
                    break

    times = librosa.frames_to_time(np.arange(len(rms)), sr=sr, hop_length=hop)
    energy = []
    for s0, s1 in zip(bounds[:-1], bounds[1:]):
        sel = rms[(times >= s0) & (times < s1)]
        energy.append(float(sel.mean()) if sel.size else 0.0)
    emax = max(energy) or 1.0
    energy = [round(e / emax, 3) for e in energy]
    labels = label_macros(energy)
    macros = [{"start": round(s0 + a, 4), "end": round(s1 + a, 4), "label": lab, "energy": e}
              for s0, s1, lab, e in zip(bounds[:-1], bounds[1:], labels, energy)]
    macros[-1]["end"] = round(b, 4)

    return {"a0": round(a, 4), "b0": round(b, 4), "bpm": round(tempo, 1),
            "beats": beat_list, "macros": macros}
