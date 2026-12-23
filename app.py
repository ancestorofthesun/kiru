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

import sys

# every part of the engine adds its own addresses (/api/...) to the server when it is imported
from engine import (animation, background, clips, color, config, cut_tracking, cutouts, effects, files, fonts, helpers, look,
                    manga, motion, ocr, page, reframe, render, render_queue, routes, shell, song, text_layers,
                    timeline, tracking, transitions, visualizer, voice)
from engine.background import ai_selftest_main, gpu_check_main
from engine.config import app, HOST, PORT
from engine.files import install_close_handlers, make_temp, wipe_stale_instances, wipe_temp
from engine.routes import autosave_clear
from engine.shell import start_warmups
from engine.startup import main

PARTS = (animation, background, clips, color, config, cut_tracking, cutouts, effects, files, fonts, helpers, look,
         manga, motion, ocr, page, reframe, render, render_queue, routes, shell, song, text_layers, timeline,
         tracking, transitions, visualizer, voice)


def __getattr__(name):
    """app.anything finds the part of the engine that has it (used by the tests)."""
    for part in PARTS:
        if name in vars(part):
            return vars(part)[name]
    raise AttributeError(name)


if __name__ == "__main__":
    if "--gpu-check" in sys.argv:
        sys.exit(gpu_check_main())
    if "--cutout-selftest" in sys.argv or "--ai-selftest" in sys.argv:
        sys.exit(ai_selftest_main())
    main()
