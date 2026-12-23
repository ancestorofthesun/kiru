"""The page: web/index.html, with the files from web/css, web/js and web/html put in where it says "include"."""

import os
import re
import sys

from .config import ROOT

WEB_DIR = next((d for d in (os.path.join(ROOT, "web"), os.path.join(getattr(sys, "_MEIPASS", ROOT), "web"))
                if os.path.isfile(os.path.join(d, "index.html"))), os.path.join(ROOT, "web"))


def page_read(name):
    with open(os.path.join(WEB_DIR, *name.split("/")), encoding="utf-8") as fh:
        return fh.read()


def page_join(name):
    """One page out of its parts, so the browser gets everything in a single answer."""
    return re.sub(r"<!-- include (\S+) -->\n", lambda m: page_read(m.group(1)), page_read(name))


PAGE = page_join("index.html")
SHELL = page_join("shell.html")
