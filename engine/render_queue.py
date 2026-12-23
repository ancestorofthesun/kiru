"""Render Queue: exports one after another."""

import os
import re
import shutil
import subprocess
import sys
import threading
import time
import uuid

from flask import jsonify, request

from .config import app, BASE_DIR, JOBS
from .helpers import err
from .transitions import validate_plan
from .look import run_render

# ---------------------------------------------------------------------------
# Render Queue: Beat Sync edits and Timeline sequences rendered one after another (e.g. overnight).
# Finished videos are saved straight into  VideoEditor/Exports/  (never auto-deleted).
# ---------------------------------------------------------------------------
QUEUE = []
QSTATE = {"running": False}
QUEUE_DIR = os.path.join(BASE_DIR, "Exports")


def _q_check(item):
    """Validate now (so mistakes show when you add it), again right before rendering."""
    from .timeline import tl_validate
    if item["kind"] == "beat":
        return validate_plan(item["plan"])
    return tl_validate(item["plan"])


def _q_name(name, kind):
    base = re.sub(r'[\\/:*?"<>|\x00-\x1f]+', "_", str(name or "")).strip(" .")[:80]
    return base or ("edit" if kind == "beat" else "timeline") + time.strftime("_%Y%m%d_%H%M%S")


def _q_public(q):
    j = JOBS.get(q.get("jid") or "") or {}
    prog = j.get("progress", 0.0) if q["status"] == "rendering" else (1.0 if q["status"] == "done" else 0.0)
    return dict({k: q.get(k) for k in ("id", "kind", "name", "status", "error", "file", "added", "secs")}, progress=round(prog, 4))


def queue_worker():
    from .effects import run_timeline_render
    try:
        while QSTATE["running"]:
            item = next((q for q in QUEUE if q["status"] == "waiting"), None)
            if not item:
                break
            item.update(status="rendering", error=None)
            jid = uuid.uuid4().hex[:12]
            item["jid"] = jid
            t0 = time.time()
            try:
                v = _q_check(item)
                if item["kind"] == "beat":
                    JOBS[jid] = {"status": "queued", "progress": 0.0, "plan": v, "encoder": "", "started": t0,
                                 "name": item["name"] + ".mp4", "queue": item["id"]}
                    run_render(jid)
                else:
                    JOBS[jid] = {"status": "queued", "progress": 0.0, "tl": v, "plan": None, "encoder": "", "started": t0,
                                 "name": item["name"] + ".mp4", "queue": item["id"]}
                    run_timeline_render(jid)
                j = JOBS.get(jid, {})
                if item.get("cancel") or j.get("status") == "cancelled":
                    item["status"] = "waiting" if QSTATE["running"] is False and not item.get("removed") else "cancelled"
                    item.pop("cancel", None)
                elif j.get("status") == "done" and os.path.exists(j.get("path", "")):
                    os.makedirs(QUEUE_DIR, exist_ok=True)
                    qext = os.path.splitext(j["path"])[1] or ".mp4"
                    dst = os.path.join(QUEUE_DIR, item["name"] + qext)
                    i = 2
                    while os.path.exists(dst):
                        dst = os.path.join(QUEUE_DIR, f"{item['name']} ({i}){qext}")
                        i += 1
                    shutil.move(j["path"], dst)
                    j["saved"] = True
                    item.update(status="done", file=dst, secs=round(time.time() - t0, 1))
                else:
                    item.update(status="error", error=j.get("error") or "The render failed.")
            except (ValueError, KeyError, TypeError) as e:
                item.update(status="error", error=str(e) or "This edit can't be rendered any more.")
            except Exception as e:
                item.update(status="error", error=str(e))
            finally:
                JOBS.pop(jid, None)
    finally:
        QSTATE["running"] = False


@app.get("/api/queue")
def api_queue():
    cur = next((q for q in QUEUE if q["status"] == "rendering"), None)
    j = JOBS.get(cur.get("jid") or "") if cur else None
    return jsonify({"running": QSTATE["running"], "items": [_q_public(q) for q in QUEUE], "folder": QUEUE_DIR,
                    "encoder": (j or {}).get("encoder", "")})


@app.post("/api/queue")
def api_queue_add():
    d = request.get_json(force=True) or {}
    kind = d.get("kind")
    if kind not in ("beat", "tl"):
        return err("Unknown kind.")
    plan = d.get("plan") or {}
    item = {"id": uuid.uuid4().hex[:10], "kind": kind, "plan": plan, "status": "waiting", "added": time.time(),
            "name": _q_name(d.get("name"), kind), "error": None}
    try:
        _q_check(item)
    except (ValueError, KeyError, TypeError) as e:
        return err(str(e) or "Invalid edit.")
    if len(QUEUE) >= 50:
        return err("The queue is full (50 items).")
    QUEUE.append(item)
    return jsonify({"id": item["id"], "count": sum(q["status"] == "waiting" for q in QUEUE)})


@app.post("/api/queue/start")
def api_queue_start():
    if QSTATE["running"]:
        return jsonify({"ok": True})
    if any(j["status"] in ("queued", "rendering") for j in JOBS.values()):
        return err("A render is already running - start the queue when it's finished.")
    if not any(q["status"] == "waiting" for q in QUEUE):
        return err("Nothing waiting in the queue.")
    QSTATE["running"] = True
    threading.Thread(target=queue_worker, daemon=True).start()
    return jsonify({"ok": True})


@app.post("/api/queue/stop")
def api_queue_stop():
    """Stop after cancelling the current render; it goes back to waiting."""
    QSTATE["running"] = False
    for q in QUEUE:
        if q["status"] == "rendering":
            q["cancel"] = True
            j = JOBS.get(q.get("jid") or "")
            if j:
                j["cancel"] = True
                p = j.get("proc")
                if p and p.poll() is None:
                    p.kill()
    return jsonify({"ok": True})


@app.post("/api/queue/<qid>/retry")
def api_queue_retry(qid):
    q = next((x for x in QUEUE if x["id"] == qid), None)
    if q and q["status"] in ("error", "cancelled", "done"):
        q.update(status="waiting", error=None, file=None)
    return jsonify({"ok": True})


@app.delete("/api/queue/<qid>")
def api_queue_del(qid):
    q = next((x for x in QUEUE if x["id"] == qid), None)
    if q:
        if q["status"] == "rendering":
            return err("That one is rendering - stop the queue first.")
        QUEUE.remove(q)
    return jsonify({"ok": True})


@app.post("/api/queue/clear")
def api_queue_clear():
    QUEUE[:] = [q for q in QUEUE if q["status"] in ("waiting", "rendering")]
    return jsonify({"ok": True})


@app.post("/api/queue/open")
def api_queue_open():
    os.makedirs(QUEUE_DIR, exist_ok=True)
    try:
        if os.name == "nt":
            os.startfile(QUEUE_DIR)
        elif sys.platform == "darwin":
            subprocess.Popen(["open", QUEUE_DIR])
        else:
            subprocess.Popen(["xdg-open", QUEUE_DIR], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    except Exception as e:
        return err(f"Couldn't open the folder: {e}")
    return jsonify({"ok": True, "folder": QUEUE_DIR})
