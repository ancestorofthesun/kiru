"""Kiru, the open-source AMV maker."""

import sys

from engine import (animation, background, clips, color, config, cut_tracking, cutouts, downloads, effects, files, fonts, helpers, look,
                    manga, motion, ocr, page, reframe, render, render_queue, routes, shell, song, templates, text_layers,
                    timeline, tracking, transitions, visualizer, voice)
from engine.background import cutout_selftest_main, gpu_check_main
from engine.config import app, HOST, PORT
from engine.files import install_close_handlers, make_temp, wipe_stale_instances, wipe_temp
from engine.routes import autosave_clear
from engine.shell import start_warmups
from engine.startup import main

PARTS = (animation, background, clips, color, config, cut_tracking, cutouts, downloads, effects, files, fonts, helpers, look,
         manga, motion, ocr, page, reframe, render, render_queue, routes, shell, song, templates, text_layers, timeline,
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
    if "--cutout-selftest" in sys.argv:
        sys.exit(cutout_selftest_main())
    main()
