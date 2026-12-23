"""What the page asks for: settings, translations, projects, recent files."""

import json
import os
import re
import sys

from flask import request

from .config import BASE_DIR, INSTANCE, ROOT
from .helpers import _rm

# ---------------------------------------------------------------------------
# Routes
# ---------------------------------------------------------------------------
SETTINGS_FILE = os.path.join(BASE_DIR, "settings.json")       # theme, language, devices...: survives a cleared browser store


AUTOSAVE_FILE = os.path.join(BASE_DIR, "project.kiru_autosave" + INSTANCE)   # the whole session, every 2 minutes while there are unsaved changes
RECENT_DIR = os.path.join(BASE_DIR, "recent_projects")              # Kiru's own copy of the last 5 projects saved / opened (for the start screen)
RECENT_MAX = 5


def autosave_clear():
    """A clean exit (or a saved project): nothing to recover next time."""
    _rm(AUTOSAVE_FILE)


def autosave_path():
    """This window's auto-save file; a browser tab on the same engine (?slot=...) has its own."""
    slot = re.sub(r"[^a-z0-9]", "", str(request.args.get("slot") or "").lower())[:16]
    return AUTOSAVE_FILE + ("_tab" + slot if slot else "")


def recent_index():
    try:
        with open(os.path.join(RECENT_DIR, "index.json"), encoding="utf-8") as fh:
            lst = json.load(fh)
        return [e for e in lst if isinstance(e, dict) and os.path.isfile(os.path.join(RECENT_DIR, str(e.get("file"))))][:RECENT_MAX]
    except (OSError, ValueError):
        return []


def settings_load():
    try:
        with open(SETTINGS_FILE, encoding="utf-8") as fh:
            d = json.load(fh)
        return d if isinstance(d, dict) else {}
    except (OSError, ValueError):
        return {}


def locale_dirs():
    """Where translation files live: next to the program (yours win), then the ones that ship inside the app."""
    here = ROOT
    out = []
    exe = os.path.dirname(os.path.abspath(sys.executable))
    for d in (os.path.join(BASE_DIR, "locales"), os.path.join(here, "locales"), os.path.join(exe, "locales"),
              os.path.join(exe, "..", "Resources", "locales"), os.path.join(getattr(sys, "_MEIPASS", here), "locales")):
        if os.path.isdir(d) and d not in out:
            out.append(d)
    return out


def locale_read(code):
    if not re.fullmatch(r"[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})?", code or ""):
        return None
    for d in locale_dirs():
        try:
            with open(os.path.join(d, code + ".json"), encoding="utf-8") as fh:
                j = json.load(fh)
            if isinstance(j, dict) and isinstance(j.get("strings"), dict):
                return j
        except (OSError, ValueError):
            continue
    return None
