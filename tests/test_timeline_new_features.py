import io
import json
import os
import re
import shutil
import subprocess
import tempfile
import time
import unittest
from contextlib import ExitStack, contextmanager
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock, patch

import app
import kiru


def setUpModule():
    # Match the normal application startup path. The unit tests call the Flask
    # endpoints directly, so they must initialize Kiru's temp/output folders.
    app.make_temp()


ROOT = Path(__file__).resolve().parents[1]
FFMPEG = ROOT / "vendor" / "ffmpeg" / ("ffmpeg.exe" if os.name == "nt" else "ffmpeg")
FFPROBE = ROOT / "vendor" / "ffmpeg" / ("ffprobe.exe" if os.name == "nt" else "ffprobe")


@contextmanager
def patch_engine(name, *value, **how):
    """Replace a function (or a setting) in every part of the engine that uses it. Gives back the stand-in."""
    stand_in = value[0] if value else Mock(**how)
    with ExitStack() as undo:
        for part in app.PARTS:
            if name in vars(part):
                undo.enter_context(patch.object(part, name, stand_in))
        yield stand_in


def engine_source():
    return "".join(p.read_text(encoding="utf-8") for p in sorted((ROOT / "engine").glob("*.py")))


def run(args):
    return subprocess.run(args, check=True, capture_output=True)


class PosterizeTimeTests(unittest.TestCase):
    def test_parser_keeps_preset_and_custom_fps(self):
        for fps in (8, 10, 12, 15, 20, 17):
            parsed = app.tl_parse_fx([{"t": "posterize", "on": True, "fps": fps}])
            self.assertEqual(parsed["posterize"]["fps"], fps)
        self.assertEqual(app.tl_parse_fx([{"t": "posterize", "fps": 60}])["posterize"]["fps"], 30)

    @unittest.skipUnless(FFMPEG.is_file(), "bundled FFmpeg is unavailable")
    def test_sampling_matches_preview_boundaries_for_all_rates(self):
        with tempfile.TemporaryDirectory() as tmp:
            src = Path(tmp) / "indexed.mkv"
            run([str(FFMPEG), "-v", "error", "-y", "-f", "lavfi", "-i",
                 "nullsrc=size=32x32:rate=30:duration=2,geq=r='mod(N*71,256)':g='mod(N*113,256)':b='mod(N*173,256)'",
                 "-c:v", "ffv1", str(src)])

            def hashes(path):
                raw = run([str(FFMPEG), "-v", "error", "-i", str(path), "-f", "framemd5", "-"]).stdout
                return [line.rsplit(",", 1)[-1].strip() for line in raw.decode().splitlines()
                        if line and not line.startswith("#")]

            source_hashes = hashes(src)
            self.assertEqual(len(source_hashes), 60)
            self.assertEqual(len(set(source_hashes)), 60)
            source_index = {digest: i for i, digest in enumerate(source_hashes)}
            for fps in (1, 8, 10, 12, 15, 17, 20, 29, 30):
                with self.subTest(fps=fps):
                    out = Path(tmp) / f"posterized-{fps}.mkv"
                    run([str(FFMPEG), "-v", "error", "-y", "-i", str(src), "-vf",
                         app.tl_posterize_filter(fps, 60), "-c:v", "ffv1", str(out)])
                    observed = [source_index[digest] for digest in hashes(out)]
                    # This is the exact frame boundary used by tlDrawClip in the preview.
                    expected = [(k * fps // 30) * 30 // fps for k in range(60)]
                    self.assertEqual(observed, expected)

    @unittest.skipUnless(FFMPEG.is_file(), "bundled FFmpeg is unavailable")
    def test_posterize_is_applied_after_constant_and_variable_speed_mapping(self):
        with tempfile.TemporaryDirectory() as tmp:
            src = Path(tmp) / "indexed.mkv"
            run([str(FFMPEG), "-v", "error", "-y", "-f", "lavfi", "-i",
                 "nullsrc=size=32x32:rate=30:duration=4,geq=r='mod(N*71,256)':g='mod(N*113,256)':b='mod(N*173,256)'",
                 "-c:v", "ffv1", str(src)])

            def hashes(path):
                raw = run([str(FFMPEG), "-v", "error", "-i", str(path), "-f", "framemd5", "-"]).stdout
                return [line.rsplit(",", 1)[-1].strip() for line in raw.decode().splitlines()
                        if line and not line.startswith("#")]

            cases = ((0.75, None), (1.5, None),
                     (1.0, app.tl_parse_curve({"on": True, "v": [0.5, 1.8, 0.7], "u": [0, 0.55, 1], "ease": False}, 60, "video")))
            for idx, (speed, curve) in enumerate(cases):
                with self.subTest(speed=speed, curve=bool(curve)):
                    clip = {"media": {"kind": "video", "path": str(src), "name": src.name,
                                      "w": 32, "h": 32, "v0": 0},
                            "dur": 60, "speed": speed, "in": 0, "curve": curve}
                    before = json.loads(json.dumps(clip))
                    _, source_chain = app.tl_source(clip, [], [0])
                    self.assertEqual(clip, before)
                    source_filter = source_chain.replace("[0:v]", "", 1)
                    base, out = Path(tmp) / f"base-{idx}.mkv", Path(tmp) / f"poster-{idx}.mkv"
                    run([str(FFMPEG), "-v", "error", "-y", "-i", str(src), "-vf", source_filter,
                         "-c:v", "ffv1", str(base)])
                    run([str(FFMPEG), "-v", "error", "-y", "-i", str(src), "-vf",
                         source_filter + "," + app.tl_posterize_filter(12, 60), "-c:v", "ffv1", str(out)])
                    base_frames = hashes(base)
                    rendered = hashes(out)
                    self.assertEqual(len(rendered), 60)
                    expected = [base_frames[(k * 12 // 30) * 30 // 12] for k in range(60)]
                    self.assertEqual(rendered, expected)

    @unittest.skipUnless(FFMPEG.is_file() and FFPROBE.is_file(), "bundled FFmpeg is unavailable")
    def test_sampling_holds_frames_without_changing_duration_or_audio(self):
        with tempfile.TemporaryDirectory() as tmp:
            src, out = Path(tmp) / "source.mkv", Path(tmp) / "posterized.mkv"
            run([str(FFMPEG), "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=size=96x64:rate=30:duration=2",
                 "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000:duration=2", "-map", "0:v", "-map", "1:a",
                 "-c:v", "ffv1", "-c:a", "pcm_s16le", str(src)])
            run([str(FFMPEG), "-v", "error", "-y", "-i", str(src), "-vf", app.tl_posterize_filter(12, 60),
                 "-c:v", "ffv1", "-c:a", "copy", str(out)])
            probe = run([str(FFPROBE), "-v", "error", "-count_frames", "-show_entries", "stream=codec_type,nb_read_frames,duration", "-of", "json", str(out)])
            streams = json.loads(probe.stdout)["streams"]
            video = next(row for row in streams if row["codec_type"] == "video")
            self.assertEqual(int(video["nb_read_frames"]), 60)
            audio = run([str(FFMPEG), "-v", "error", "-i", str(out), "-map", "0:a:0", "-f", "s16le", "-acodec", "pcm_s16le", "-"]).stdout
            self.assertGreaterEqual(len(audio) / 2 / 48000, 1.99)
            original_audio = run([str(FFMPEG), "-v", "error", "-i", str(src), "-map", "0:a:0", "-f", "s16le", "-acodec", "pcm_s16le", "-"]).stdout
            self.assertEqual(audio, original_audio)
            raw = run([str(FFMPEG), "-v", "error", "-i", str(out), "-map", "0:v:0", "-f", "framemd5", "-"]).stdout
            digests = [line.rsplit(",", 1)[-1].strip() for line in raw.decode().splitlines() if line and not line.startswith("#")]
            self.assertEqual(len(digests), 60)
            self.assertEqual(len(set(digests)), 24)
            for fps in (8, 10, 15, 20, 17):
                with self.subTest(fps=fps):
                    preset = Path(tmp) / f"posterized-{fps}.mkv"
                    run([str(FFMPEG), "-v", "error", "-y", "-i", str(src), "-vf", app.tl_posterize_filter(fps, 60),
                         "-c:v", "ffv1", "-c:a", "copy", str(preset)])
                    raw = run([str(FFMPEG), "-v", "error", "-i", str(preset), "-map", "0:v:0", "-f", "framemd5", "-"]).stdout
                    digests = [line.rsplit(",", 1)[-1].strip() for line in raw.decode().splitlines() if line and not line.startswith("#")]
                    self.assertEqual(len(digests), 60)
                    self.assertEqual(len(set(digests)), 2 * fps)
                    preset_audio = run([str(FFMPEG), "-v", "error", "-i", str(preset), "-map", "0:a:0", "-f", "s16le", "-acodec", "pcm_s16le", "-"]).stdout
                    self.assertEqual(preset_audio, original_audio)


class TransparentFrameExportTests(unittest.TestCase):
    def test_native_save_dialog_distinguishes_cancel_from_save_errors(self):
        import base64

        png = b"\x89PNG\r\n\x1a\nvalid test payload"

        class FakeWindow:
            target = None

            def create_file_dialog(self, *_args, **_kwargs):
                return self.target

        api = kiru.WindowApi.__new__(kiru.WindowApi)
        api._win = FakeWindow()
        with patch.dict("sys.modules", {"webview": SimpleNamespace(SAVE_DIALOG=1)}):
            self.assertIsNone(api.save_frame_png("", "frame.png"))
            api._win.target = ["unused.png"]
            with self.assertRaises(ValueError):
                api.save_frame_png("not-base64", "frame.png")
            with tempfile.TemporaryDirectory() as tmp:
                path = Path(tmp) / "frame with spaces – Å.png"
                api._win.target = [str(path)]
                self.assertEqual(api.save_frame_png(base64.b64encode(png).decode(), "frame.png"), str(path))
                self.assertEqual(path.read_bytes(), png)

    @unittest.skipUnless(FFMPEG.is_file(), "bundled FFmpeg is unavailable")
    def test_png_is_full_resolution_and_matte_becomes_alpha(self):
        from PIL import Image

        with tempfile.TemporaryDirectory() as tmp:
            source, matte = Path(tmp) / "source.mkv", Path(tmp) / "matte.mkv"
            alpha_image, alpha_video = Path(tmp) / "alpha.png", Path(tmp) / "alpha.mov"
            run([str(FFMPEG), "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=size=64x48:rate=30:duration=1",
                 "-c:v", "ffv1", str(source)])
            run([str(FFMPEG), "-v", "error", "-y", "-f", "lavfi", "-i", "color=white:size=64x48:rate=30:duration=1",
                 "-vf", "format=gray,geq=lum='if(lt(X,W/3),0,if(lt(X,2*W/3),128,255))'", "-c:v", "ffv1", "-pix_fmt", "gray", str(matte)])
            rgba = Image.new("RGBA", (64, 48), (240, 40, 20, 128))
            for y in range(48):
                for x in range(32):
                    rgba.putpixel((x, y), (240, 40, 20, 0))
            rgba.save(alpha_image)
            run([str(FFMPEG), "-v", "error", "-y", "-loop", "1", "-framerate", "30", "-i", str(alpha_image), "-t", "1",
                 "-c:v", "qtrle", "-pix_fmt", "argb", str(alpha_video)])
            posterized_alpha = Path(tmp) / "posterized-alpha.mov"
            run([str(FFMPEG), "-v", "error", "-y", "-i", str(alpha_video), "-vf", app.tl_posterize_filter(12, 30),
                 "-c:v", "qtrle", "-pix_fmt", "argb", str(posterized_alpha)])
            alpha_png = run([str(FFMPEG), "-v", "error", "-i", str(posterized_alpha), "-frames:v", "1",
                             "-f", "image2pipe", "-c:v", "png", "-pix_fmt", "rgba", "-"]).stdout
            with Image.open(io.BytesIO(alpha_png)) as im:
                self.assertEqual(im.getchannel("A").getpixel((8, 24)), 0)
                self.assertGreater(im.getchannel("A").getpixel((56, 24)), 120)
                self.assertLess(im.getchannel("A").getpixel((56, 24)), 136)
            # Normal video uploads intentionally omit `kind` in CLIPS; clip_json
            # publishes them as video via its default.
            app.CLIPS["frame-export-test"] = {"status": "ready", "path": str(source), "name": source.name, "duration": 1, "v0": 0}
            try:
                client = app.app.test_client()
                ordinary = client.post("/api/clip/frame-export-test/frame.png", json={"t": 0.3})
                self.assertEqual(ordinary.status_code, 200)
                with Image.open(io.BytesIO(ordinary.data)) as im:
                    self.assertEqual(im.size, (64, 48))
                    self.assertEqual(im.mode, "RGBA")
                    self.assertEqual(im.getchannel("A").getextrema(), (255, 255))
                bgr = {"on": True, "bg": "transparent", "expand": 0, "clean": 0, "thresh": 0, "feather": 0}
                with patch_engine("matte_state", return_value={"status": "ready"}), patch_engine("bgr_matte_clip", return_value={"path": str(matte), "v0": 0}):
                    removed = client.post("/api/clip/frame-export-test/frame.png", json={"t": 0.3, "bgr": bgr})
                self.assertEqual(removed.status_code, 200, removed.get_data(as_text=True) if removed.status_code != 200 else "")
                with Image.open(io.BytesIO(removed.data)) as im:
                    alpha = im.getchannel("A")
                    self.assertEqual(im.size, (64, 48))
                    self.assertLess(alpha.getpixel((8, 24)), 10)
                    self.assertGreater(alpha.getpixel((56, 24)), 245)
                    self.assertGreater(alpha.getpixel((32, 24)), 120)
                    self.assertLess(alpha.getpixel((32, 24)), 136)
                app.CLIPS["alpha-frame-test"] = {"status": "ready", "kind": "video", "path": str(alpha_video), "name": alpha_video.name, "duration": 1, "v0": 0}
                transparent = client.post("/api/clip/alpha-frame-test/frame.png", json={"t": 0.3})
                self.assertEqual(transparent.status_code, 200)
                with Image.open(io.BytesIO(transparent.data)) as im:
                    alpha = im.getchannel("A")
                    self.assertLess(alpha.getpixel((8, 24)), 10)
                    self.assertGreater(alpha.getpixel((56, 24)), 120)
                    self.assertLess(alpha.getpixel((56, 24)), 140)
                with patch_engine("matte_state", return_value={"status": "ready"}), patch_engine("bgr_matte_clip", return_value={"path": str(matte), "v0": 0}):
                    combined = client.post("/api/clip/alpha-frame-test/frame.png", json={"t": 0.3, "bgr": bgr})
                self.assertEqual(combined.status_code, 200)
                with Image.open(io.BytesIO(combined.data)) as im:
                    alpha = im.getchannel("A")
                    self.assertLess(alpha.getpixel((8, 24)), 10)
                    self.assertGreater(alpha.getpixel((32, 24)), 55)
                    self.assertLess(alpha.getpixel((32, 24)), 73)
                    self.assertGreater(alpha.getpixel((56, 24)), 120)
                    self.assertLess(alpha.getpixel((56, 24)), 140)
            finally:
                app.CLIPS.pop("frame-export-test", None)
                app.CLIPS.pop("alpha-frame-test", None)

    @unittest.skipUnless(FFMPEG.is_file(), "bundled FFmpeg is unavailable")
    def test_extracts_the_requested_frame_from_unicode_path(self):
        from PIL import Image

        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp) / "media with spaces – Å"
            folder.mkdir()
            source = folder / "résumé.mkv"
            run([str(FFMPEG), "-v", "error", "-y", "-f", "lavfi", "-i",
                 "nullsrc=size=32x32:rate=30:duration=1,geq=r='mod(N*71,256)':g='mod(N*113,256)':b='mod(N*173,256)'",
                 "-c:v", "ffv1", str(source)])
            app.CLIPS["unicode-frame-test"] = {"status": "ready", "kind": "video", "path": str(source),
                                                  "name": source.name, "duration": 1, "v0": 0}
            try:
                client = app.app.test_client()
                for t, frame in ((0.3, 9), (0.6, 18)):
                    with self.subTest(t=t):
                        response = client.post("/api/clip/unicode-frame-test/frame.png", json={"t": t})
                        self.assertEqual(response.status_code, 200)
                        with Image.open(io.BytesIO(response.data)) as im:
                            self.assertEqual(im.size, (32, 32))
                            self.assertEqual(im.mode, "RGBA")
                            self.assertEqual(im.getpixel((0, 0)), ((frame * 71) % 256, (frame * 113) % 256,
                                                                  (frame * 173) % 256, 255))
            finally:
                app.CLIPS.pop("unicode-frame-test", None)


class ActualBackgroundRemovalSnapshotTests(unittest.TestCase):
    @unittest.skipUnless(FFMPEG.is_file() and FFPROBE.is_file(), "bundled FFmpeg is unavailable")
    def test_00_real_rvm_pipeline_generates_lossless_cache_and_snapshot_alpha(self):
        from PIL import Image
        import numpy as np

        model = Path(app.AI_DIR) / app.RVM_FILE
        if not model.is_file():
            self.skipTest("RVM model has not been downloaded")
        # The GPU package always lists CUDA, even on a PC without an NVIDIA card (like the build server):
        # only a GPU that really passes Kiru's GPU test counts.
        if app.ai_provider() != "CUDAExecutionProvider":
            self.skipTest("no working NVIDIA GPU on this machine")

        with tempfile.TemporaryDirectory() as tmp:
            source = Path(tmp) / "rvm test source.mp4"
            run([str(FFMPEG), "-v", "error", "-y", "-f", "lavfi", "-i",
                 "testsrc2=size=1920x1080:rate=10:duration=1", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", str(source)])
            cid = "actual-rvm-snapshot-test"
            app.CLIPS[cid] = {"status": "ready", "kind": "video", "path": str(source), "name": source.name,
                              "duration": 1, "v0": 0, "width": 1920, "height": 1080, "matte": {"status": "processing"}, "mref": {}}
            try:
                client = app.app.test_client()
                settings = {"on": True, "bg": "transparent", "expand": 0, "clean": 0,
                            "thresh": 0, "feather": 0}
                # First request exercises uncached RVM inference and matte creation.
                removed = client.post(f"/api/clip/{cid}/frame.png", json={"t": 0.15, "bgr": settings})
                self.assertEqual(removed.status_code, 200, removed.data[:300])
                matte = app.CLIPS[cid]["matte"]
                self.assertEqual(matte["status"], "ready", matte.get("error"))
                self.assertEqual(matte["provider"], "GPU (CUDA)")
                self.assertTrue(matte["path"].endswith(".mkv"))
                probe = run([str(FFPROBE), "-v", "error", "-select_streams", "v:0", "-show_entries",
                             "stream=codec_name,pix_fmt", "-of", "json", matte["path"]])
                stream = json.loads(probe.stdout)["streams"][0]
                self.assertEqual((stream["codec_name"], stream["pix_fmt"]), ("ffv1", "gray"))
                self.assertTrue(os.path.isfile(matte.get("preview_path", "")))
                preview = run([str(FFPROBE), "-v", "error", "-select_streams", "v:0", "-show_entries",
                               "format=format_name:stream=codec_name,pix_fmt", "-of", "json", matte["preview_path"]])
                preview_info = json.loads(preview.stdout)
                self.assertEqual(preview_info["streams"][0]["codec_name"], "h264")
                self.assertIn("mp4", preview_info["format"]["format_name"])
                media_response = client.get(f"/media/matte/{cid}/e0c0")
                self.assertEqual(media_response.status_code, 200)
                self.assertEqual(media_response.mimetype, "video/mp4")
                media_response.close()
                with Image.open(io.BytesIO(removed.data)) as im:
                    alpha = im.getchannel("A")
                    self.assertEqual((im.size, im.mode), ((1920, 1080), "RGBA"))
                    lo, hi = alpha.getextrema()
                    self.assertLess(lo, 255)
                    self.assertGreater(hi, lo)
                    pixels = np.asarray(alpha)
                    self.assertTrue(np.any((pixels > 0) & (pixels < 255)), "soft matte edge was lost")

                # A second seek must reuse the ready matte but select the new source frame.
                ordinary = client.post(f"/api/clip/{cid}/frame.png", json={"t": 0.65})
                cached = client.post(f"/api/clip/{cid}/frame.png", json={"t": 0.65, "bgr": settings})
                self.assertEqual(ordinary.status_code, 200)
                self.assertEqual(cached.status_code, 200, cached.data[:300])
                with Image.open(io.BytesIO(ordinary.data)) as plain, Image.open(io.BytesIO(cached.data)) as cut:
                    self.assertEqual(plain.convert("RGB").tobytes(), cut.convert("RGB").tobytes())
                    self.assertEqual(cut.size, (1920, 1080))
                    self.assertLess(cut.getchannel("A").getextrema()[0], 255)
            finally:
                app.CLIPS.pop(cid, None)
                for path in Path(app.UPLOAD_DIR).glob(f"{cid}_matte*"):
                    path.unlink(missing_ok=True)


class FreezeFrameBackgroundRemovalTests(unittest.TestCase):
    @unittest.skipUnless(FFMPEG.is_file(), "bundled FFmpeg is unavailable")
    def test_freeze_endpoint_bakes_matte_into_rgba_png(self):
        from PIL import Image

        with tempfile.TemporaryDirectory() as tmp:
            source, matte = Path(tmp) / "freeze source.mkv", Path(tmp) / "freeze matte.mkv"
            run([str(FFMPEG), "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=size=64x48:rate=30:duration=1",
                 "-c:v", "ffv1", str(source)])
            run([str(FFMPEG), "-v", "error", "-y", "-f", "lavfi", "-i", "color=white:size=64x48:rate=30:duration=1",
                 "-vf", "format=gray,geq=lum='if(lt(X,W/3),0,if(lt(X,2*W/3),128,255))'", "-c:v", "ffv1", "-pix_fmt", "gray", str(matte)])
            cid = "freeze-background-test"
            freeze_id = None
            app.CLIPS[cid] = {"status": "ready", "path": str(source), "name": source.name, "duration": 1,
                              "v0": 0, "width": 64, "height": 48, "audio": True}
            bgr = {"on": True, "bg": "transparent", "expand": 0, "clean": 0, "thresh": 0, "feather": 0}
            try:
                with patch_engine("matte_state", return_value={"status": "ready"}), \
                     patch_engine("bgr_matte_clip", return_value={"path": str(matte), "v0": 0}):
                    response = app.app.test_client().post(f"/api/clip/{cid}/freeze", json={"t": 0.3, "bgr": bgr})
                self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
                record = response.get_json()
                freeze_id = record["id"]
                self.assertEqual(record["kind"], "photo")
                deadline = time.monotonic() + 15
                while app.CLIPS[freeze_id]["status"] == "processing" and time.monotonic() < deadline:
                    time.sleep(0.05)
                self.assertEqual(app.CLIPS[freeze_id]["status"], "ready", app.CLIPS[freeze_id].get("error"))
                with Image.open(app.CLIPS[freeze_id]["image"]) as im:
                    self.assertEqual((im.size, im.mode), ((64, 48), "RGBA"))
                    alpha = im.getchannel("A")
                    self.assertLess(alpha.getpixel((8, 24)), 10)
                    self.assertGreater(alpha.getpixel((56, 24)), 245)
                    self.assertGreater(alpha.getpixel((32, 24)), 120)
                    self.assertLess(alpha.getpixel((32, 24)), 136)
            finally:
                app.CLIPS.pop(cid, None)
                created = app.CLIPS.pop(freeze_id, {}) if freeze_id else {}
                for key in ("path", "image", "thumb"):
                    if created.get(key) and str(created[key]).startswith(app.UPLOAD_DIR):
                        app._rm(created[key])
                if freeze_id:
                    app._rm(os.path.join(app.UPLOAD_DIR, freeze_id + "_clip.mp4"))

    @unittest.skipUnless(FFMPEG.is_file(), "bundled FFmpeg is unavailable")
    def test_freeze_still_uses_existing_image_mask_path_without_video_rvm_startup(self):
        from PIL import Image
        import numpy as np

        with tempfile.TemporaryDirectory() as tmp:
            source = Path(tmp) / "freeze image.png"
            Image.new("RGB", (64, 48), (60, 120, 180)).save(source)
            cid = "freeze-still-matte-test"
            record = {"status": "ready", "kind": "photo", "path": str(source), "image": str(source),
                      "name": source.name, "duration": 0.1, "width": 64, "height": 48,
                      "matte": {"status": "processing"}, "mref": {}}
            app.CLIPS[cid] = record
            preview = str(Path(tmp) / "preview.mp4")
            try:
                with patch_engine("_video_info", return_value=(64, 48, 30.0, 0.0, "30")), \
                     patch_engine("_still_mask", return_value=np.full((48, 64), 180, np.uint8)) as still_mask, \
                     patch_engine("matte_browser_copy", return_value=preview), \
                     patch_engine("rvm_session", side_effect=AssertionError("video RVM must not initialize for a still")):
                    app.make_matte(cid)
                self.assertEqual(record["matte"]["status"], "ready", record["matte"].get("error"))
                self.assertEqual(record["matte"]["pct"], 100)
                self.assertEqual(record["matte"]["preview_path"], preview)
                still_mask.assert_called_once()
            finally:
                app.CLIPS.pop(cid, None)
                for path in Path(app.UPLOAD_DIR).glob(f"{cid}_matte*"):
                    path.unlink(missing_ok=True)


class TimelineBackgroundPreviewTests(unittest.TestCase):
    @unittest.skipUnless(shutil.which("node"), "Node.js is unavailable for the inline renderer check")
    def test_preview_reloads_missing_matte_url_and_repaints_on_seek(self):
        page = app.app.test_client().get("/?solo=1").get_data(as_text=True)
        start = page.index("const MEL = new Map();")
        end = page.index("function syncMatte", start)
        renderer = page[start:end]
        harness = r"""
const events = {};
globalThis.TL = {dirtyTL: false};
globalThis.document = {createElement() { return {addEventListener(name, fn) { events[name] = fn; }, set src(v) { this._src = v; }}; }};
""" + renderer + r"""
const video = matteEl('/media/matte/clip/e0c0');
if (video._src !== '/media/matte/clip/e0c0') throw new Error('matte URL was not assigned');
for (const name of ['loadeddata', 'seeked', 'error']) { TL.dirtyTL = false; events[name](); if (!TL.dirtyTL) throw new Error(`${name} did not repaint the timeline preview`); }
console.log('matte preview repaint checks passed');
"""
        result = subprocess.run([shutil.which("node"), "-e", harness], capture_output=True, text=True, timeout=30)
        self.assertEqual(result.returncode, 0, result.stderr or result.stdout)
        self.assertIn("matte preview repaint checks passed", result.stdout)
        self.assertIn("if (mk && !MATTE[mk]) bgrEnsure(m0, c.p.bgr)", page)


class SpeedGraphMattePreviewTests(unittest.TestCase):
    @unittest.skipUnless(shutil.which("node"), "Node.js is unavailable for the inline renderer check")
    def test_preview_matte_follows_playback_rate_and_resets_when_paused(self):
        page = app.app.test_client().get("/?solo=1").get_data(as_text=True)
        start = page.index("function syncMatte(")
        end = page.index("const BGRC =", start)
        sync = page[start:end]
        harness = r"""
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
""" + sync + r"""
const mv = {paused:false, seeking:false, currentTime:1, playbackRate:1, pause(){this.paused=true;}, play(){this.paused=false;return Promise.resolve();}};
syncMatte(mv, 3.25, true, 2.5);
if (mv.playbackRate !== 2.5 || mv.currentTime !== 3.25) throw new Error('accelerated matte did not follow its source');
syncMatte(mv, 4, true, 0.5);
if (mv.playbackRate !== 0.5 || mv.currentTime !== 4) throw new Error('slowed matte did not follow its source');
syncMatte(mv, 4.5, false, 0.5);
if (!mv.paused || mv.playbackRate !== 1 || mv.currentTime !== 4.5) throw new Error('paused seek did not settle the matte');
console.log('speed graph matte synchronization checks passed');
"""
        result = subprocess.run([shutil.which("node"), "-e", harness], capture_output=True, text=True, timeout=30)
        self.assertEqual(result.returncode, 0, result.stderr or result.stdout)
        self.assertIn("speed graph matte synchronization checks passed", result.stdout)
        self.assertIn("syncMatte(mv, src.currentTime, TL.playing, src.playbackRate)", page)
        self.assertIn("syncMatte(mv, cl.p.v.currentTime, S.playing, cl.p.v.playbackRate)", page)
        self.assertIn("syncMatte(mv, src.currentTime || 0, S.playing && e.kind !== 'photo', src.playbackRate)", page)

    @unittest.skipUnless(FFMPEG.is_file(), "bundled FFmpeg is unavailable")
    def test_ffmpeg_retimes_source_and_matte_with_the_same_constant_and_variable_mapping(self):
        with tempfile.TemporaryDirectory(dir=app.UPLOAD_DIR) as tmp:
            source, matte = Path(tmp) / "retime-source.mkv", Path(tmp) / "retime-matte.mkv"
            pattern = "nullsrc=size=64x48:rate=60:duration=6,geq=lum='if(between(X,mod(N*3,56),mod(N*3,56)+8)*between(Y,12,32),255,0)'"
            for path in (source, matte):
                run([str(FFMPEG), "-v", "error", "-y", "-f", "lavfi", "-i", pattern,
                     "-c:v", "ffv1", "-pix_fmt", "gray", str(path)])
            cases = [
                {"dur": 30, "speed": 2.5, "curve": None},
                {"dur": 30, "speed": 0.5, "curve": None},
                {"dur": 60, "speed": 1, "curve": {"v": [0.5, 2.5, 1.0], "u": [0, 0.5, 1], "ease": False, "L": 60}},
            ]
            for i, timing in enumerate(cases):
                with self.subTest(case=i):
                    base = {"media": {"kind": "video", "path": str(source), "v0": 0}, "in": 0,
                            "speed": timing["speed"], "curve": timing["curve"], "dur": timing["dur"]}
                    inputs, n = [], [0]
                    _, source_chain = app.tl_source(base, inputs, n)
                    matte_clip = {**base, "media": {"kind": "video", "path": str(matte), "v0": 0}}
                    _, matte_chain = app.tl_source(matte_clip, inputs, n)
                    graph = (source_chain + "[retimed_source];" + matte_chain + "[retimed_matte];"
                             "[retimed_source]format=gray[source_gray];[retimed_matte]format=gray[matte_gray];"
                             "[source_gray][matte_gray]blend=all_mode=difference[out]")
                    result = subprocess.run([str(FFMPEG), "-v", "error", "-y", *inputs, "-filter_complex", graph,
                                             "-map", "[out]", "-f", "rawvideo", "-pix_fmt", "gray", "-"],
                                            cwd=tmp, check=True, capture_output=True)
                    self.assertGreater(len(result.stdout), 0)
                    self.assertFalse(any(result.stdout), "source and RVM matte changed frame alignment during retiming")


class MatteAlphaCompositionTests(unittest.TestCase):
    @unittest.skipUnless(FFMPEG.is_file(), "bundled FFmpeg is unavailable")
    def test_timeline_matte_multiplies_existing_source_alpha(self):
        from PIL import Image

        with tempfile.TemporaryDirectory() as tmp:
            source, matte, output = (Path(tmp) / "source.png", Path(tmp) / "matte.png", Path(tmp) / "combined.png")
            Image.new("RGBA", (64, 48), (210, 80, 40, 128)).save(source)
            Image.new("L", (64, 48), 128).save(matte)
            graph = ("[0:v]format=rgba,split=2[src][alpha_src];[alpha_src]alphaextract[original_alpha];"
                     "[1:v]format=gray[matte];[original_alpha][matte]blend=all_mode=multiply[alpha];"
                     "[src][alpha]alphamerge,format=rgba[out]")
            run([str(FFMPEG), "-v", "error", "-y", "-i", str(source), "-i", str(matte), "-filter_complex", graph,
                 "-map", "[out]", "-frames:v", "1", str(output)])
            with Image.open(output) as image:
                self.assertEqual(image.mode, "RGBA")
                self.assertAlmostEqual(image.getpixel((32, 24))[3], 64, delta=2)
        source_text = engine_source()
        self.assertIn("blend=all_mode=multiply[tla{li}alpha]", source_text)
        self.assertIn("[tla{li}src][tla{li}alpha]alphamerge,format=rgba", source_text)


class ReleaseVersionTests(unittest.TestCase):
    def test_api_and_all_packaging_metadata_report_the_release(self):
        response = app.app.test_client().get("/api/status")
        self.assertEqual(response.get_json()["version"], "1.3.2")
        root = Path(app.__file__).parent
        for path in (root / "kiru.spec", root / "scripts" / "build_installer.py", root / "scripts" / "installer.iss",
                     root / "scripts" / "version_info.txt"):
            self.assertIn("1.3.2", path.read_text(encoding="utf-8"), str(path))


class GpuCheckConsoleTests(unittest.TestCase):
    def test_invalid_windowed_stdout_does_not_turn_success_into_a_crash(self):
        successful_child = subprocess.CompletedProcess(
            args=["Kiru.exe", "--gpu-check", "--stages"], returncode=0,
            stdout='[1/8] CUDA available\n[8/8] RVM model nodes executed on CUDA: 295\nGPU OK\n', stderr="")
        with tempfile.TemporaryDirectory() as tmp:
            with patch_engine("AI_DIR", tmp), \
                    patch_engine("GPU_OPTS_FILE", os.path.join(tmp, "gpu_options.json")), \
                    patch.object(app.subprocess, "run", return_value=successful_child), \
                    patch.object(app.sys, "argv", ["Kiru.exe", "--gpu-check"]), \
                    patch("builtins.print", side_effect=OSError(22, "Invalid argument")):
                self.assertEqual(app.gpu_check_main(), 0)
            report = Path(tmp, "gpu_check.log").read_text(encoding="utf-8")
            self.assertIn("RVM model nodes executed on CUDA: 295", report)


class FreezeFrameProjectPersistenceTests(unittest.TestCase):
    def test_freeze_matte_settings_are_serialized_and_reused_on_remake(self):
        page = app.app.test_client().get("/?solo=1").get_data(as_text=True)
        self.assertIn("fz: { src: m.lid, t, bgr }", page)
        self.assertIn("bgr: x.fz.bgr || null", page)
        self.assertIn("fz: m.fz || undefined", page)


class CPUFallbackTests(unittest.TestCase):
    def test_cpu_fallback_still_runs_the_rvm_model(self):
        model = Path(app.AI_DIR) / app.RVM_FILE
        if not model.is_file():
            self.skipTest("RVM model has not been downloaded")
        import numpy as np

        old_state, old_session = dict(app.AI_STATE), dict(app._rvm)
        try:
            app._rvm.clear()
            app.AI_STATE.update(provider=None, fallback=False, reason="", probing=False)
            with patch.dict(os.environ, {"VE_FORCE_CPU": "1"}):
                session, provider = app.rvm_session()
                self.assertEqual(provider, "CPU (slow)")
                feeds = {}
                for item in session.get_inputs():
                    shape = [dim if isinstance(dim, int) and dim > 0 else 1 for dim in item.shape]
                    if item.name == "src" or len(shape) == 4 and shape[1] == 3:
                        shape = [1, 3, 192, 192]
                    feeds[item.name] = np.array([1.0], np.float32) if item.name == "downsample_ratio" else np.zeros(shape, np.float32)
                output = session.run(None, feeds)
                self.assertIsNotNone(output[0])
        finally:
            app._rvm.clear()
            app._rvm.update(old_session)
            app.AI_STATE.clear()
            app.AI_STATE.update(old_state)


class SnapshotPreviewLookTests(unittest.TestCase):
    @unittest.skipUnless(shutil.which("node"), "Node.js is unavailable for the inline renderer check")
    def test_snapshot_reuses_full_resolution_preview_color_and_effect_path(self):
        page = app.app.test_client().get("/?solo=1").get_data(as_text=True)
        start = page.index("async function tlSnapshotWithPreviewLook")
        end = page.index("\nasync function tlSaveClipSnapshot", start)
        renderer = page[start:end]
        harness = r"""
const events = [];
globalThis.TL_FXSRC = ['rgb'];
globalThis.createImageBitmap = async () => ({width: 3840, height: 2160, close() { events.push('close'); }});
globalThis.document = {createElement() {
  return {width: 0, height: 0, getContext() { return {set imageSmoothingQuality(v) {}, set filter(v) { events.push('filter:' + v); }, drawImage(src, x, y, w, h) { events.push(`draw:${w}x${h}`); }}; },
          toBlob(done) { done(new Blob(['encoded'], {type: 'image/png'})); }};
}};
globalThis.tlFxSource = (c, frame, src, full) => { events.push(`fx:${frame}:${full}`); return src; };
globalThis.grLut = grade => grade && grade.lut ? {size: 2} : null;
globalThis.tlGradeFilter = () => { events.push('grade'); return 'url(#grade)'; };
globalThis.lutCanvas = (src, lut, filter, full) => { events.push(`lut:${full}:${filter}`); return src; };
""" + renderer + r"""
(async () => {
  const raw = new Blob(['source'], {type: 'image/png'});
  const unchanged = await tlSnapshotWithPreviewLook({fx: [], p: {}}, 0, raw);
  if (unchanged !== raw) throw new Error('an unmodified clip was re-encoded');
  const adjusted = await tlSnapshotWithPreviewLook({fx: [{t: 'rgb', on: true}], p: {hue: 12, sat: 25, bri: 8, grade: {}}}, 17, raw);
  if (adjusted.type !== 'image/png') throw new Error('processed snapshot was not PNG');
  if (!events.includes('fx:17:true') || !events.includes('draw:3840x2160')) throw new Error('effect path did not use full source dimensions');
  if (!events.some(x => x.includes('hue-rotate(12deg)') && x.includes('saturate(125%)') && x.includes('brightness(108%)') && x.includes('url(#grade)'))) throw new Error('preview color filters or grade were skipped');
  events.length = 0;
  await tlSnapshotWithPreviewLook({fx: [], p: {grade: {lut: true}}}, 0, raw);
  if (!events.some(x => x.startsWith('lut:true:'))) throw new Error('LUT was not applied at full resolution');
  console.log('snapshot renderer checks passed');
})().catch(e => { console.error(e); process.exitCode = 1; });
"""
        result = subprocess.run([shutil.which("node"), "-e", harness], capture_output=True, text=True, timeout=30)
        self.assertEqual(result.returncode, 0, result.stderr or result.stdout)
        self.assertIn("snapshot renderer checks passed", result.stdout)

    def test_preview_button_and_context_menu_use_the_shared_snapshot_action(self):
        page = app.app.test_client().get("/?solo=1").get_data(as_text=True)
        self.assertIn('id="tl-snapshot"', page)
        self.assertIn("$('#tl-snapshot').addEventListener('click', () => tlSaveClipSnapshot(tlSnapshotTarget(tlFrame()), tlFrame()))", page)
        self.assertIn("{ label: 'Save Frame as PNG'", page)
        self.assertIn("run: () => tlSaveClipSnapshot(c, tlFrame())", page)


class TimelineMosaicAlphaTests(unittest.TestCase):
    @unittest.skipUnless(FFMPEG.is_file(), "bundled FFmpeg is unavailable")
    def test_mosaic_and_stylizers_preserve_post_key_alpha_and_change_rgb(self):
        from PIL import Image

        with tempfile.TemporaryDirectory() as tmp:
            source = Path(tmp) / "alpha-pattern.png"
            baseline_path = Path(tmp) / "keyed.png"
            output_path = Path(tmp) / "mosaic-vhs.png"
            mosaic_path = Path(tmp) / "mosaic.png"
            image = Image.new("RGBA", (64, 48))
            for y in range(48):
                for x in range(64):
                    # Fine RGB detail proves that pixel blocks are sampled;
                    # a repeating alpha ramp exercises soft/source transparency.
                    rgb = ((x * 53) % 256, (y * 71) % 256, ((x + y) * 29) % 256)
                    alpha = (x * 4 + y * 3) % 256
                    if x < 12:
                        rgb = (0, 255, 0)  # exercise the existing chroma-key matte
                    image.putpixel((x, y), (*rgb, alpha))
            image.save(source)

            def render(path, fx):
                chains = []
                out = app.tl_fx_source(fx, "[0:v]format=rgba", 64, 48, 1, [], [0], chains, 0, "qa")
                run([str(FFMPEG), "-v", "error", "-y", "-i", str(source), "-filter_complex", ";".join(chains),
                     "-frames:v", "1", "-map", out, "-c:v", "png", "-pix_fmt", "rgba", str(path)])
                return Image.open(path).convert("RGBA")

            key = {"gkey": {"a": 0.6, "s": 0.4, "sp": 0, "col": "00ff00"}}
            expected = render(baseline_path, key)
            fx = {
                **key,
                "mosaic": {"a": 1.0, "block": 8},
                "zblur": {"a": 0.3}, "rgb": {"a": 0.4}, "chroma": {"a": 0.25},
                "glitch": {"a": 0.3, "s": 0.5}, "vhs": {"a": 0.7},
                "bloom": {"a": 0.4}, "vig": {"a": 0.35}, "bars": {"a": 0.2},
            }
            actual = render(output_path, fx)
            mosaic = render(mosaic_path, {"mosaic": {"a": 1.0, "block": 8}})
            self.assertEqual(actual.size, (64, 48))
            self.assertEqual(list(actual.getchannel("A").get_flattened_data()), list(expected.getchannel("A").get_flattened_data()))
            # 8px blocks should remove the source's pixel-scale RGB detail.
            self.assertEqual(mosaic.getpixel((17, 1))[:3], mosaic.getpixel((23, 7))[:3])
            self.assertNotEqual(mosaic.getpixel((17, 1))[:3], image.getpixel((17, 1))[:3])

    def test_mosaic_is_in_effect_library_and_has_independent_controls(self):
        page = app.app.test_client().get("/?solo=1").get_data(as_text=True)
        self.assertIn("mosaic: ['Mosaic / Pixelate'", page)
        self.assertIn("['fx', k])", page)
        self.assertIn("'mosaic', 'vhs'", page)
        self.assertIn("data-fblock=", page)
        self.assertIn("preservedAlpha", page)


class TimelineSubjectOutlineTests(unittest.TestCase):
    @unittest.skipUnless(FFMPEG.is_file(), "bundled FFmpeg is unavailable")
    def test_alpha_outline_tracks_cutout_and_preserves_subject_transparency(self):
        from PIL import Image, ImageDraw

        with tempfile.TemporaryDirectory() as tmp:
            old = os.getcwd()
            try:
                os.chdir(tmp)
                source = Image.new("RGBA", (64, 48), (0, 0, 0, 0))
                ImageDraw.Draw(source).rectangle((24, 12, 39, 35), fill=(255, 255, 255, 255))
                # Retain soft matte edges to ensure the output is not flattened.
                for x in range(22, 24):
                    for y in range(12, 36):
                        source.putpixel((x, y), (255, 255, 255, (x - 21) * 80))
                source_path = Path(tmp) / "cutout.png"
                out_path = Path(tmp) / "outlined.png"
                source.save(source_path)
                style = app.tl_parse_style({"ow": 8, "oc": "#ff0000", "oo": 50})
                self.assertEqual(style["oo"], 50)
                kernel = app.tl_outline_kernel(64, 48, style, "qa", 0)
                color = app.tl_outline_color(64, 48, style, "qa", 0)
                graph = ("[0:v]format=rgba,split=2[base][alph];[alph]alphaextract,split=3[oa][da][keep];"
                         "[1:v]format=gray[kern];[da][kern]morpho=mode=dilate:structure=first[di];"
                         "[oa][di]blend=all_expr='if(eq(A,0),max(0,B-A),0)'[ringA];[2:v]format=rgb24[co];"
                         "[co][ringA]alphamerge,colorchannelmixer=aa=0.5,split[ring][matte];"
                         "[ring][base]overlay=shortest=1:format=auto[comp];[matte]alphaextract[ra];"
                         "[keep][ra]blend=all_expr='max(A,B)'[finala];[comp][finala]alphamerge,format=rgba[out]")
                run([str(FFMPEG), "-v", "error", "-y", "-i", str(source_path), "-loop", "1", "-framerate", "30", "-i", kernel,
                     "-loop", "1", "-framerate", "30", "-i", color, "-filter_complex", graph, "-map", "[out]", "-frames:v", "1",
                     "-pix_fmt", "rgba", str(out_path)])
                result = Image.open(out_path).convert("RGBA")
                self.assertEqual(result.size, source.size)
                self.assertEqual(result.getpixel((0, 0))[3], 0)  # no rectangular frame
                self.assertEqual(result.getpixel((24, 20)), (255, 255, 255, 255))  # subject unchanged
                self.assertEqual(result.getpixel((20, 20)), (255, 0, 0, 128))  # semitransparent outline outside the matte
                self.assertEqual(result.getpixel((22, 20)), (255, 255, 255, 80))  # source's soft edge remains exact
            finally:
                os.chdir(old)

    def test_cutout_outline_is_alpha_based_in_preview_and_has_opacity_control(self):
        page = app.app.test_client().get("/?solo=1").get_data(as_text=True)
        self.assertIn("st.oo", page)
        self.assertIn("tlAlphaOutline(q", page)
        self.assertIn("cutout_outline", engine_source())


class TimelineColorAdjustmentTests(unittest.TestCase):
    @unittest.skipUnless(FFMPEG.is_file(), "bundled FFmpeg is unavailable")
    def test_clip_adjustment_lut_changes_rgb_and_preserves_rgba_alpha(self):
        from PIL import Image

        with tempfile.TemporaryDirectory(dir=app.UPLOAD_DIR) as tmp:
            old = os.getcwd()
            try:
                os.chdir(app.UPLOAD_DIR)
                image = Image.new("RGBA", (32, 16))
                for x in range(32):
                    for y in range(16):
                        image.putpixel((x, y), (x * 8, y * 16, 110, (x * 8) % 256))
                source, output = Path(tmp) / "input.png", Path(tmp) / "output.png"
                image.save(source)
                parsed = app.parse_grade({"adj": {"temp": 28, "tint": -12, "sat": 10, "exposure": -4, "contrast": 9,
                                                    "highlights": -18, "shadows": 8, "whites": -4, "blacks": 3, "brilliance": 15,
                                                    "auto": {"gain": [1.08, .96, .91], "lift": [-.02, .01, .04]}}})
                filters = app.grade_filters(parsed)
                run([str(FFMPEG), "-v", "error", "-y", "-i", str(source), "-vf", ",".join(filters), "-frames:v", "1", "-pix_fmt", "rgba", str(output)])
                result = Image.open(output).convert("RGBA")
                self.assertEqual(list(result.getchannel("A").getdata()), list(image.getchannel("A").getdata()))
                self.assertNotEqual(result.getpixel((20, 10))[:3], image.getpixel((20, 10))[:3])
            finally:
                os.chdir(old)

    def test_adjustment_controls_are_available_in_clip_color_panel_and_saved(self):
        page = app.app.test_client().get("/?solo=1").get_data(as_text=True)
        self.assertIn("data-gadj=\"${k}\"", page)
        self.assertIn("['temp','Temperature']", page)
        self.assertIn("['brilliance','Brilliance']", page)
        self.assertIn('id="tl-match-btn"', page)
        self.assertIn("/api/tl/color-match", page)
        parsed = app.parse_grade({"adj": {"temp": 42}})
        self.assertEqual(parsed["adj"]["temp"], 42)
        persisted = app.parse_grade({"auto": {"gain": [1.1, 0.9, 1.0], "lift": [0, .04, 0]}})
        self.assertEqual(persisted["auto"]["gain"], [1.1, 0.9, 1.0])
        self.assertIn("grade_lut_file", engine_source())

    def test_reference_match_ignores_transparent_source_pixels_and_strength(self):
        from PIL import Image
        import io

        subject = Image.new("RGBA", (32, 32), (255, 0, 0, 0))
        for y in range(8, 24):
            for x in range(8, 24):
                subject.putpixel((x, y), (100, 120, 140, 255))
        reference = Image.new("RGB", (32, 32), (155, 140, 125))
        a, b = io.BytesIO(), io.BytesIO(); subject.save(a, "PNG"); reference.save(b, "PNG"); a.seek(0); b.seek(0)
        response = app.app.test_client().post("/api/tl/color-match", data={"subject": (a, "subject.png"), "reference": (b, "ref.png"), "strength": "42"}, content_type="multipart/form-data")
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
        result = response.get_json(); self.assertEqual(result["strength"], 42)
        self.assertTrue(all(.5 <= v <= 1.8 for v in result["auto"]["gain"]))
        self.assertTrue(all(-.3 <= v <= .3 for v in result["auto"]["lift"]))

    @unittest.skipUnless(shutil.which("node"), "Node.js is unavailable for preview/export grade comparison")
    def test_preview_adjustment_lut_matches_export_lut_sample(self):
        adj = {"temp": 28, "tint": -12, "sat": 10, "exposure": -4, "contrast": 9,
               "highlights": -18, "shadows": 8, "whites": -4, "blacks": 3, "brilliance": 15}
        auto = {"gain": [1.08, .96, .91], "lift": [-.02, .01, .04]}
        export = app.parse_grade({"adj": adj, "auto": auto})
        lut_path = app.grade_lut_file(export["cv"], export["hsl"], export["adj"], export["auto"])
        values = [tuple(map(float, line.split())) for line in Path(lut_path).read_text().splitlines() if line and not line.startswith(("TITLE", "LUT_"))]
        idx = ((9 * 33 + 15) * 33 + 21)
        page = app.app.test_client().get("/?solo=1").get_data(as_text=True)
        start = page.index("const GR_LUTS = new Map();")
        end = page.index("/* ---- the panel", start)
        grade_js = page[start:end]
        script = """const clamp=(v,l,h)=>Math.max(l,Math.min(h,v)); const grCvOn=()=>false; const grHslOn=()=>false; const grCurveFn=()=>v=>v; const gradeArrays=()=>null; const TL={luts:{}};\n""" + grade_js + f"""\nconst q=grLut({json.dumps({'adj': adj, 'auto': auto})},false); const i=((9*33+15)*33+21)*3; console.log(JSON.stringify(Array.from(q.data.slice(i,i+3))));"""
        result = subprocess.run([shutil.which("node"), "-e", script], capture_output=True, text=True, timeout=30)
        self.assertEqual(result.returncode, 0, result.stderr or result.stdout)
        preview = json.loads(result.stdout.strip())
        for actual, expected in zip(preview, values[idx]):
            self.assertAlmostEqual(actual, expected, places=5)


if __name__ == "__main__":
    unittest.main()
