"""The clip bin: videos, photos and GIFs, and the light preview copies."""

import os
import re
import subprocess

from .config import CLIPS, FPS, log, PHOTO_SECONDS, UPLOAD_DIR
from .helpers import _rm, NO_WINDOW, ORIGIN, probe, run, safe_ext

# ---------------------------------------------------------------------------
# Clip preview proxies (for codecs the browser can't play, e.g. HEVC, ProRes)
# ---------------------------------------------------------------------------
BROWSER_AUDIO = {".mp3", ".wav", ".ogg", ".m4a", ".aac", ".flac", ".opus", ".webm"}
BROWSER_ACODECS = {"mp3", "aac", "opus", "vorbis", "flac", "pcm_s16le", "pcm_s24le", "pcm_f32le", "pcm_u8"}


def audio_needs_play_copy(name, info):
    """True when the browser can't play this file's sound directly (WMA, ALAC, AC-3, AIFF, MKV, video files...)."""
    a = next((st for st in info.get("streams", []) if st.get("codec_type") == "audio"), {})
    return safe_ext(name) not in BROWSER_AUDIO or a.get("codec_name") not in BROWSER_ACODECS


def browser_playable(info):
    """Return a mimetype if the browser can play the original, else None."""
    v = next((s for s in info.get("streams", []) if s.get("codec_type") == "video"), None)
    if not v:
        return None
    fmt = info.get("format", {}).get("format_name", "")
    codec = v.get("codec_name", "")
    pix = v.get("pix_fmt", "")
    a = next((s for s in info.get("streams", []) if s.get("codec_type") == "audio"), None)
    if a and a.get("codec_name") not in ("aac", "mp3", "opus", "vorbis", "flac"):
        return None                     # the browser couldn't play its sound -> make a proxy
    if codec == "h264" and pix in ("yuv420p", "yuvj420p") and ("mp4" in fmt or "mov" in fmt):
        return "video/mp4"
    if codec in ("vp8", "vp9", "av1") and "webm" in fmt:
        return "video/webm"
    if codec == "av1" and "mp4" in fmt:
        return "video/mp4"
    return None


# Containers whose seeking/timestamps are unreliable (MPEG-TS, AVI, FLV, WMV, ...) and raw
# elementary streams (.hevc/.h264 - no timestamps, no duration). They are re-wrapped ONCE on
# upload, losslessly (-c copy: same pictures, same sound, nothing re-encoded) into MKV/MP4, so
# every later seek in the renderer is frame-exact. The render still uses these original pictures.
REMUX_FORMATS = {"mpegts", "mpeg", "vob", "avi", "flv", "asf", "mxf", "dv", "rm", "ogg", "nut", "wtv", "mpegtsraw"}
RAW_FORMATS = {"hevc", "h264", "mpegvideo", "m4v", "vc1", "obu", "h263", "rawvideo", "avs2", "avs3", "vvc"}


def master_mode(info):
    names = set(info.get("format", {}).get("format_name", "").split(","))
    if names & RAW_FORMATS:
        return "raw"
    if names & REMUX_FORMATS:
        return "remux"
    return None


def make_master(uid, path, info, mode):
    """Lossless re-wrap -> (path, info). Falls back to the original file if anything goes wrong."""
    v = next((st for st in info.get("streams", []) if st.get("codec_type") == "video"), {})
    out = os.path.join(UPLOAD_DIR, uid + ("_master.mp4" if mode == "raw" else "_master.mkv"))
    if mode == "raw":
        # a bare stream has no timestamps at all: picture n is shown at n / fps. It is decoded once into
        # a LOSSLESS H.264 copy (qp 0 - bit-exact pictures) with exactly those timestamps.
        rate = v.get("r_frame_rate") or "30/1"
        rate = rate if re.fullmatch(r"[1-9]\d*(/[1-9]\d*)?", rate) else "30"
        if v.get("codec_name") == "h264" and rate != "30":          # a bare H.264 stream reports its field rate (2 x fps)
            num, _, den = rate.partition("/")
            rate = f"{num}/{int(den or 1) * 2}"
        out = out[:-4] + ".mkv"
        cmd = ["ffmpeg", "-v", "error", "-y", "-framerate", rate, "-i", path, "-map", "0:v:0",
               "-vf", "setpts=N/FRAME_RATE/TB", "-c:v", "libx264", "-qp", "0", "-preset", "ultrafast", out]
    else:
        cmd = ["ffmpeg", "-v", "error", "-y", "-fflags", "+genpts", "-i", path, "-map", "0:v:0", "-map", "0:a?",
               "-c", "copy", "-avoid_negative_ts", "make_zero", out]
    try:
        r = run(cmd, timeout=7200)
        if r.returncode != 0 and mode == "raw":                    # pixel format x264 can't take -> FFV1 (also lossless)
            r = run(cmd[:cmd.index("libx264")] + ["ffv1", out], timeout=7200)
        if r.returncode != 0 and mode == "remux":                  # an odd audio codec MKV can't hold -> picture only
            i = cmd.index("0:a?")
            r = run(cmd[:i - 1] + cmd[i + 1:], timeout=7200)
        if r.returncode == 0 and os.path.getsize(out) > 0:
            info2 = probe(out)
            if any(st.get("codec_type") == "video" for st in info2.get("streams", [])) and \
                    float(info2.get("format", {}).get("duration") or 0) > 0:
                _rm(path)
                return out, info2
    except Exception as e:
        log.info(f"[clip] Re-wrap failed, using the original as-is: {e}")
    _rm(out)
    return path, info


ALPHA_PIX = ("yuva", "rgba", "bgra", "argb", "abgr", "gbrap", "ya8", "ya16", "rgba64", "bgra64")


def video_has_alpha(v):
    """A video with see-through pixels (ProRes 4444, PNG / QuickTime Animation in .mov, VP8 / VP9 WebM with alpha)."""
    pf = str(v.get("pix_fmt") or "")
    tags = {str(k).lower(): str(x) for k, x in (v.get("tags") or {}).items()}
    return pf.startswith(ALPHA_PIX) or tags.get("alpha_mode") == "1"


def video_offset(info, v):
    """Seconds from the file's start (what -ss counts from) to its first picture. A proxy starts AT
    the first picture, and the renderer seeks by the same amount, so both agree to the frame."""
    try:
        d = float(v.get("start_time")) - float(info.get("format", {}).get("start_time"))
    except (TypeError, ValueError):
        return 0.0
    return round(d, 6) if 0 < d < 5 else 0.0


def make_proxy(clip_id):
    """Light H.264 MP4 the browser can play. Original frame timing is kept (no frame-rate change),
    so the preview shows exactly the frames the render takes from the original file."""
    clip = CLIPS[clip_id]
    out = os.path.join(UPLOAD_DIR, clip_id + "_proxy.mp4")
    vf = "scale=w='min(960,iw)':h='min(960,ih)':force_original_aspect_ratio=decrease,scale=trunc(iw/2)*2:trunc(ih/2)*2"
    cmd = ["ffmpeg", "-v", "error", "-y", "-ss", f"{clip.get('v0', 0):.6f}", "-i", clip["path"], "-map", "0:v:0", "-map", "0:a:0?",
           "-vf", vf, "-c:v", "libx264", "-preset", "veryfast", "-crf", "26", "-g", "30",
           "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "160k", "-ac", "2", "-movflags", "+faststart",
           "-progress", "pipe:1", "-nostats", out]
    dur = max(0.1, float(clip.get("duration") or 0))
    try:
        proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
                                creationflags=NO_WINDOW, encoding="utf-8", errors="replace")
        clip["proc"] = proc
        for line in proc.stdout:
            key, _, val = line.strip().partition("=")
            if key == "out_time_us" and val.isdigit():
                clip["pct"] = min(99, int(int(val) / 1e6 / dur * 100))
        errtxt = proc.stderr.read()
        proc.wait()
        rc = proc.returncode
    except Exception as e:
        rc, errtxt = 1, str(e)
    clip.pop("proc", None)
    if clip_id not in CLIPS:
        _rm(out)
        return
    if rc == 0 and os.path.exists(out):
        clip.update(play_path=out, play_mime="video/mp4", status="ready", pct=100)
    elif clip.get("cancelled"):
        _rm(out)
        clip.update(status="error", error="Cancelled.")
    else:
        clip.update(status="error", error="Preview conversion failed: " + (errtxt or "")[-300:])


def convert_still(cid):
    """Photo -> 10 s 30 fps looping MP4; GIF -> MP4 of its animation. Both then behave like any clip."""
    c = CLIPS[cid]
    src, out = c["path"], os.path.join(UPLOAD_DIR, cid + "_clip.mp4")
    even = "scale='trunc(min(3840,iw)/2)*2':-2:flags=lanczos,setsar=1,format=yuv420p"
    if c["kind"] == "photo":
        # the picture is read and resized once and then repeated: a bin full of photos is ready in seconds
        cmd = ["ffmpeg", "-v", "error", "-y", "-framerate", str(FPS), "-i", src,
               "-vf", even + f",loop=loop=-1:size=1,trim=duration={PHOTO_SECONDS}", "-c:v", "libx264", "-preset", "veryfast", "-tune", "stillimage", "-crf", "16",
               "-g", str(FPS), "-r", str(FPS), "-an", "-movflags", "+faststart", out]
    else:
        c["gif_alpha"] = gif_has_alpha(src)
        even_ = even.replace("format=yuv420p", "fps=30,format=yuv420p")
        plain = ["-vf", even_]
        graph = "[0:v]" + gif_clean(c, c["gif_alpha"]) + "," + even_ + "[v]"
        head, tail = ["ffmpeg", "-v", "error", "-y", "-i", src], ["-c:v", "libx264", "-preset", "veryfast", "-crf", "14", "-g", str(FPS), "-an",
                                                                  "-movflags", "+faststart", out]
        cmd = head + ["-filter_complex", graph, "-map", "[v]"] + tail
    try:
        r = run(cmd, timeout=600)
    except subprocess.TimeoutExpired:
        r = None
    if c["kind"] != "photo" and (r is None or r.returncode != 0) and cid in CLIPS:      # (an odd or endless GIF: taken as it is)
        r = run(head + plain + tail, timeout=600)
    if cid not in CLIPS:
        return
    if r is None or r.returncode != 0 or not os.path.exists(out):
        c.update(status="error", error=("Could not convert this image: " + ((r.stderr if r else "") or "")[-300:]))
        return
    try:
        info = probe(out)
        v = next(st for st in info["streams"] if st.get("codec_type") == "video")
        dur = float(info.get("format", {}).get("duration") or 0) or PHOTO_SECONDS
        c.update(width=int(v.get("width") or c["width"]), height=int(v.get("height") or c["height"]), duration=round(dur, 3))
    except Exception:
        pass
    if c["kind"] == "photo":
        c["image"] = src
    else:
        c["gif"] = src                                   # the original GIF: its own transparency is the cut-out (see make_matte)
    c.update(path=out, play_path=out, play_mime="video/mp4")
    make_thumb(cid)
    c["status"] = "ready"


# Staircase edges (a GIF has no half-covered pixels) -> smooth ones, at the same size: drawn at twice the size by an edge-following
# enlarger and averaged back down.
GIF_SMOOTH = "format=rgb24,xbr=2,scale=iw/2:ih/2:flags=area"


def gif_clean(c, alpha):
    """Filters that turn a GIF into a clean picture. It has 256 colours and fakes the rest with a pattern of dots; enlarged and
    sharpened those dots look like grain, so they are smoothed out first at the GIF's own size (lines and edges stay). Its edges are
    staircases, so they are smoothed too. A see-through GIF also gets its edge colours carried two pixels outwards: the soft edge
    of the cut-out then never shows the white that is hidden under the clear pixels."""
    area = (c.get("width") or 0) * (c.get("height") or 0)
    big = area > 700000                                   # (very large ones: no enlarging; the larger, the smaller the search)
    out = ""
    if alpha:
        out = ("format=rgba,split=3[gm][gb][gt];[gb]premultiply=inplace=1,gblur=sigma=0.8:steps=2,unpremultiply=inplace=1,"
               "lutrgb=a='if(gt(val,12),255,0)'[gr];[gm]format=rgb24[gn];[gn][gr]overlay=format=rgb[gx];[gx][gt]overlay=format=rgb,")
    out += "format=yuv444p,nlmeans=s=7:p=5:r=" + ("5" if area > 250000 else "7")
    return out + ("" if big else "," + GIF_SMOOTH)


def gif_has_alpha(path):
    """Does this GIF have see-through pixels (a sticker, a cut-out character)?"""
    try:
        from PIL import Image, ImageSequence
        with Image.open(path) as im:
            for i, fr in enumerate(ImageSequence.Iterator(im)):
                if i >= 60:
                    break
                if fr.convert("RGBA").getchannel("A").getextrema()[0] < 200:
                    return True
    except Exception:
        pass
    return False


def make_thumb(cid):
    """Small JPEG poster for the clip bin and the filmstrip."""
    c = CLIPS[cid]
    out = os.path.join(UPLOAD_DIR, cid + "_thumb.jpg")
    t = min(1.0, c["duration"] / 3) if c["duration"] else 0
    r = run(["ffmpeg", "-v", "error", "-y", "-ss", f"{t:.2f}", "-i", c["path"],
             "-frames:v", "1", "-vf", "scale=320:-2", "-q:v", "4", out], timeout=60)
    if r.returncode == 0 and os.path.exists(out):
        c["thumb"] = out


def clip_json(cid):
    c = CLIPS[cid]
    return {"id": cid, "name": c["name"], "duration": c["duration"],
            "width": c["width"], "height": c["height"], "status": c["status"],
            "error": c.get("error"), "url": f"/media/clip/{cid}", "audio": bool(c.get("audio")), "fps": c.get("fps", 30.0),
            "kind": c.get("kind", "video"), "pct": c.get("pct", 0), "codec": c.get("codec", ""),
            "proxy": c.get("play_path") != c.get("path") and c.get("kind", "video") == "video",
            "image": f"/media/image/{cid}" if c.get("image") else None,
            "thumb": f"/media/thumb/{cid}" if c.get("thumb") else None, "path": ORIGIN.get(cid, ""),
            "alpha": bool(c.get("gif_alpha") or c.get("alpha_video"))}      # a GIF / video with see-through pixels



# ===========================================================================
# TIMELINE MODE (Premiere-style): multi-track compositing with keyframes
# ===========================================================================
AUDIOS = {}   # id -> {path, play_path, name, duration, peaks}
