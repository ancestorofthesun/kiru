"""Starting and stopping Kiru."""

import socket
import sys
import threading
import time
import webbrowser

from . import config
from .config import app, FPS, HOST, log, PORT, TEMP_DIR, URL
from .files import _port_open, install_close_handlers, make_temp, wipe_stale_instances, wipe_temp
from .shell import start_warmups

# ---------------------------------------------------------------------------
# Startup
# ---------------------------------------------------------------------------
def port_in_use(port):
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.settimeout(0.5)
        return s.connect_ex((HOST, port)) == 0


def open_browser_when_ready():
    for _ in range(50):          # wait up to ~10s for the server to answer
        if port_in_use(PORT):
            webbrowser.open(URL)
            return
        time.sleep(0.2)
    log.info(f"[warn] Server didn't respond - open {URL} manually.")


def main():
    if _port_open(PORT):
        log.info(f"[error] Port {PORT} is already in use.")
        log.info("        Is the editor already running in another window?")
        log.info(f"        If so, just open {URL}")
        sys.exit(1)

    wipe_temp()
    wipe_stale_instances()
    make_temp()
    install_close_handlers()
    start_warmups()

    log.info("\n  Kiru - the open-source AMV maker")
    log.info(f"  Temp folder : {TEMP_DIR}  (wiped)")
    log.info(f"  Output      : {config.OUTPUT_W}x{config.OUTPUT_H} @ {FPS} fps")
    log.info(f"  Editor      : {URL}")
    log.info("  Close this window (or press Ctrl+C) to stop.\n")

    if "--no-browser" not in sys.argv:
        threading.Thread(target=open_browser_when_ready, daemon=True).start()

    import logging
    logging.getLogger("werkzeug").setLevel(logging.WARNING)

    app.run(host=HOST, port=PORT, debug=False, use_reloader=False, threaded=True)
