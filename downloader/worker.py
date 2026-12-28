"""Kiru's download worker. It runs in its own process, with its own small Python (see engine/downloads.py), so a site that
misbehaves can never take the editor down with it.

One worker = one link: a video, a playlist, a channel, or a whole Instagram / TikTok profile. What to do comes in as one line
of JSON; what is happening goes out as lines of JSON. Listing (the part sites limit) runs one request at a time, the files
themselves come in parallel."""
import collections
import datetime
import hashlib
import json
import logging
import os
import queue
import random
import re
import shutil
import subprocess
import sys
import threading
import time
from pathlib import Path
from urllib.parse import parse_qs, urlsplit
from xml.etree import ElementTree

import yt_dlp

NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)
MEDIA_EXT = (".mp4", ".mov", ".webm", ".mkv", ".mp3", ".wav", ".m4a", ".flac", ".opus", ".ogg", ".jpg", ".jpeg", ".png", ".webp", ".gif", ".avif", ".heic")
IG_RESERVED = {"p", "reel", "reels", "tv", "stories", "explore", "accounts", "direct", "share"}


LOG = logging.getLogger("downloads")
IG_REQUESTS = collections.deque()
IG_FAST_PER_HOUR = 450
PV = "__relay_internal__pv__Polaris{}relayprovider"
IG_REQUIRED = {
    "PolarisProfileReelsTabContentQuery_connection": {
        "showProductTagBadge": True, PV.format("ProductTagIndicatorEnabled"): True,
        PV.format("FeaturesViewCountEnabled"): True, PV.format("ShortDramaEnabled"): True},
    "PolarisProfilePostsTabContentQuery_connection": {
        "pass_links_in_media_enabled": True, "pass_product_tag_indicator_enabled": True,
        PV.format("ProductTagIndicatorEnabled"): True, PV.format("LinksInMediaEnabled"): True,
        PV.format("MultiCaptionCarouselEnabled"): True, PV.format("ShortDramaEnabled"): True,
        PV.format("FeaturesViewCountEnabled"): True},
}


class Stop(Exception):
    """The person pressed Stop."""


class Problem(Exception):
    """An error with a message that is meant to be read by a person."""


def parse_link(text):
    """-> (platform, name, url): a whole Instagram / TikTok profile, or 'web' = everything else."""
    text = text.strip().strip("<>\"',")
    if not text:
        raise Problem("Paste a link first.")
    if "://" not in text:
        text = "https://" + text
    parts = urlsplit(text)
    host = (parts.hostname or "").lower()
    if parts.scheme not in ("http", "https") or "." not in host:
        raise Problem("That is not a web link.")
    path = [p for p in parts.path.split("/") if p]
    if (host == "tiktok.com" or host.endswith(".tiktok.com")) and len(path) == 1 and re.fullmatch(r"@[\w.\-]*\w[\w.\-]*", path[0]):
        return "tiktok", path[0][1:], text
    if host == "instagram.com" or host.endswith(".instagram.com"):
        if path and path[0].lower() not in IG_RESERVED and re.fullmatch(r"[\w.]*\w[\w.]*", path[0]) and (len(path) == 1 or path[1] in ("reels", "posts", "reel")):
            return "instagram", path[0].lower(), text
    return "web", "", text


def tidy(name, room=110):
    """A title as a file name that every system accepts."""
    name = re.sub(r'[\x00-\x1f<>:"/\\|?*]', " ", str(name or ""))
    name = re.sub(r"\s+", " ", name).strip(" .~")[:room].strip(" .")
    if re.fullmatch(r"(?i)(con|prn|aux|nul|com\d|lpt\d)(\..*)?", name):
        name = "_" + name
    return name or "video"


def find_ffmpeg():
    found = shutil.which("ffmpeg")
    if found:
        return found
    try:
        import imageio_ffmpeg
        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        return None


class QuietLog:
    """Collects yt-dlp messages instead of printing them."""

    def __init__(self):
        self.last = ""

    def debug(self, msg):
        pass

    info = debug

    def warning(self, msg):
        self.last = str(msg)

    def error(self, msg):
        self.last = str(msg)


def clean_error(exc):
    msg = re.sub(r"\x1b\[[0-9;]*m", "", str(exc))
    msg = re.sub(r"^ERROR:\s*", "", msg)
    msg = msg.split("; please report")[0].split(" (caused by")[0]
    return msg.strip()[:300] or exc.__class__.__name__


def explain(msg):
    """yt-dlp's words as something a person can act on."""
    low = msg.lower()
    for keys, text in ((("unsupported url",), "This site isn't supported."),
                       (("postprocessing", "conversion failed"), "The site sent this video in broken pieces. Try again, or pick a lower quality."),
                       (("private video", "is private", "private account"), "This is private, so it can't be downloaded."),
                       (("sign in to confirm", "not a bot"), "The site wants to check that you're a person. Wait a while, or try another link."),
                       (("login required", "log in", "logged-in", "sign in", "--cookies"), "The site only shows this to people who are logged in."),
                       (("drm",), "This video is copy-protected (DRM), so it can't be downloaded."),
                       (("not available in your country", "geo"), "This isn't available in your country."),
                       (("getaddrinfo", "name resolution", "failed to resolve", "unable to connect", "connection refused", "network is unreachable"), "No connection to the site. Check your internet, then try again."),
                       (("404", "not found", "unavailable", "removed", "does not exist"), "This isn't there any more, or the link is wrong.")):
        if any(k in low for k in keys):
            return text
    return re.sub(r"^\[[^\]]+\]\s*(\S+:\s*)?", "", msg)


def looks_limited(msg):
    msg = msg.lower()
    return any(k in msg for k in ("429", "too many requests", "rate-limit", "rate limit",
                                  "universal data for rehydration", "unexpected response from webpage"))


class Item:
    __slots__ = ("key", "date", "kind", "data", "state", "pct", "file", "error", "tries", "size", "title")

    def __init__(self, key, date, kind, data, title=""):
        self.title = title
        self.key, self.date, self.kind, self.data = key, date, kind, data
        self.state, self.pct, self.file, self.error = "wait", 0, None, ""
        self.tries, self.size = 0, 0


class Job:
    """Downloads one profile. `run()` blocks; read the public fields from another thread."""

    IG_WORKERS = 8
    TT_WORKERS = 4
    MAX_TRIES = 4

    def __init__(self, platform, user, out_dir, state_dir, cookies=None, user_agent=None, url="", opts=None, ffmpeg=None):
        self.platform, self.user, self.url = platform, user, url
        self.opts = {"what": "video", "quality": "best", "codec": "any", "box": "mp4", "audio": "mp3", "limit": 0, "part": None, **(opts or {})}
        self.want_video = self.opts["what"] in ("video", "all", "audio")
        self.want_pics = self.opts["what"] in ("pictures", "all")
        self.title = f"@{user}" if user else ""
        self.many = platform != "web"
        self.watermark = ""
        self.out_dir, self.state_dir = Path(out_dir), Path(state_dir)
        self.cookies, self.user_agent = cookies or {}, user_agent
        self.compatible = self.opts["codec"] == "h264"
        self.stop = threading.Event()
        self.lock = threading.RLock()
        self.items = []
        self.keys = set()
        self.already = 0
        self.photos = 0
        self.note = ""
        self.phase = "list"
        self.error = ""
        self.listed_all = False
        self.expected = None
        self.bytes_done = 0
        self.bytes_live = {}
        self.queue = queue.Queue()
        self.pause_until = 0.0
        self.changed = []
        self.folder = None
        self.ffmpeg = ffmpeg or find_ffmpeg()
        self.parsed = False
        self.gentle_until = 0.0
        self.unopened = {}


    def wait(self, seconds, note=None):
        end = time.time() + seconds
        if note:
            self.note = note
        while (left := end - time.time()) > 0:
            if self.stop.wait(min(left, 0.25)):
                raise Stop()

    def check(self):
        if self.stop.is_set():
            raise Stop()


    def load_archive(self):
        self.state_dir.mkdir(parents=True, exist_ok=True)
        what = self.opts["what"]
        tail = "" if what == "video" else "_" + (what if what != "audio" else self.opts["audio"])
        name = self.user.rstrip(".") if self.user else tidy(self.title, 80)
        mark = f"{self.platform}_{self.user}" if self.user else "list_" + hashlib.sha1(self.url.encode()).hexdigest()[:16]
        self.archive_file = self.state_dir / f"{mark}{tail}.json"
        try:
            self.archive = json.loads(self.archive_file.read_text("utf-8"))
        except Exception:
            self.archive = {"files": {}, "complete": False}
        name = tidy(name, 80)
        folder = self.out_dir / name
        if self.user:
            other = "instagram" if self.platform == "tiktok" else "tiktok"
            for p in self.state_dir.glob(f"{other}_{self.user}*.json"):
                try:
                    if json.loads(p.read_text("utf-8")).get("folder") == str(folder):
                        folder = self.out_dir / f"{name} ({self.platform})"
                        break
                except Exception:
                    pass
        self.folder = folder
        if self.archive.get("folder") != str(folder) or not folder.is_dir() \
                or not any(f.suffix.lower() in MEDIA_EXT for f in folder.iterdir()):
            self.archive = {"files": {}, "complete": False}
        self.archive["folder"] = str(folder)
        self.already = len(self.archive["files"])
        folder.mkdir(parents=True, exist_ok=True)
        self.clean_up()

    def clean_up(self):
        for f in self.folder.iterdir():
            if f.name.startswith("~") and f.is_file():
                try:
                    f.unlink()
                except OSError:
                    pass

    def save_archive(self):
        if not self.many:
            return
        tmp = self.archive_file.with_suffix(".tmp")
        tmp.write_text(json.dumps(self.archive), "utf-8")
        os.replace(tmp, self.archive_file)

    def full(self):
        """Enough: the newest N were asked for."""
        return self.opts["limit"] and len(self.items) + self.already >= self.opts["limit"]

    def add(self, key, date, kind, data, ready=True, title=""):
        """Returns True if the video was new, False if an earlier run already saved it."""
        with self.lock:
            if key in self.unopened and ready:
                index = self.unopened.pop(key)
                item = self.items[index]
                item.date, item.data, item.state = date, data, "wait"
                self.queue.put(index)
                return True
            if key in self.keys:
                return None if key not in self.archive["files"] else False
            self.keys.add(key)
            if key in self.archive["files"]:
                return False
            if key in self.archive.setdefault("photos", []):
                self.photos += 1
                return False
            if self.full():
                return None
            item = Item(key, date, kind, data, title)
            self.items.append(item)
            index = len(self.items) - 1
            self.changed.append(index)
            if not ready:
                item.state = "open"
                self.unopened[key] = index
                return True
        self.queue.put(index)
        return True


    def run(self):
        found = None
        try:
            if self.platform == "web":
                found = self.look()
            if self.many:
                self.load_archive()
            else:
                self.archive, self.folder = {"files": {}, "complete": False}, self.out_dir
                self.folder.mkdir(parents=True, exist_ok=True)
        except Stop:
            self.phase = "stopped"
            return
        except Problem as exc:
            self.phase, self.error = "error", str(exc)
            return
        except OSError as exc:
            self.phase, self.error = "error", f"Can't write to that folder: {exc}"
            return
        except Exception as exc:
            LOG.exception("look")
            self.phase, self.error = "error", explain(clean_error(exc))
            return
        count = self.IG_WORKERS if self.platform == "instagram" else self.TT_WORKERS
        self.listing = True
        workers = [threading.Thread(target=self.worker, args=(i,), daemon=True) for i in range(count)]
        for w in workers:
            w.start()
        problem = ""
        try:
            if self.platform == "web":
                self.list_web(found)
            elif self.platform == "tiktok" and self.opts["what"] == "pictures":
                self.list_gallery(f"https://www.tiktok.com/@{self.user}/posts")
            else:
                (self.list_instagram if self.platform == "instagram" else self.list_tiktok)()
            self.listed_all = True
        except Stop:
            pass
        except Problem as exc:
            problem = str(exc)
        except Exception as exc:
            LOG.exception("listing")
            problem = f"Couldn't read the whole profile: {clean_error(exc)}"
        self.listing = False
        if self.listed_all:
            for index in self.unopened.values():
                self.items[index].error = "Instagram didn't give out this video"
                self.mark(index, "fail")
        if self.phase == "list":
            self.phase = "download"
        self.note = ""
        for w in workers:
            w.join()
        failed = sum(i.state == "fail" for i in self.items)
        self.archive["complete"] = self.listed_all and not failed and not self.unopened and not self.stop.is_set()
        try:
            self.save_archive()
            if self.many:
                self.clean_up()
        except OSError:
            pass
        if self.stop.is_set():
            self.phase = "stopped"
        elif problem:
            LOG.warning("%s ended with: %s", self.user, problem)
            self.phase, self.error = "error", problem
        else:
            self.phase = "done"


    def list_instagram(self):
        if not self.cookies.get("sessionid"):
            raise Problem("LOGIN")
        from gallery_dl import config, extractor, exception
        section = ("extractor", "instagram")
        config.set(section, "cookies", dict(self.cookies))
        config.set(section, "cookies-update", False)
        config.set(section, "videos", True)
        if self.user_agent:
            config.set(section, "user-agent", self.user_agent)

        ex = extractor.find(f"https://www.instagram.com/{self.user}/posts/")
        ex.initialize()
        ex.videos_dash, ex.audio, ex.previews_audio = True, False, False
        ex._interval_request = self.instagram_pace
        ex.sleep = lambda seconds, reason="": self.wait(seconds)
        ex.wait = lambda seconds=None, until=None, reason="", **kw: self.instagram_break(seconds or 60)
        request = ex.request
        memory = self.state_dir / "requests.txt"
        if not IG_REQUESTS:
            try:
                IG_REQUESTS.extend(json.loads(memory.read_text()))
            except Exception:
                pass

        def counted(url, **kwargs):
            if kwargs.get("interval", True):
                IG_REQUESTS.append(time.time())
                try:
                    memory.write_text(json.dumps(list(IG_REQUESTS)))
                except OSError:
                    pass
            return request(url, **kwargs)
        ex.request = counted
        prepare = ex.api._prepare_graphql

        def complete(opname, variables, *args, **kwargs):
            for name, value in IG_REQUIRED.get(opname, {}).items():
                variables.setdefault(name, value)
            return prepare(opname, variables, *args, **kwargs)
        ex.api._prepare_graphql = complete

        self.note = "Opening the profile"
        ex.login()
        quick = self.archive.get("complete")
        self.api_media = None
        try:
            user = ex.api.user(self.user)
            if user.get("is_private") and not (user.get("friendship_status") or {}).get("following"):
                raise Problem("This account is private, so there is nothing public to download.")

            self.note = "Finding all the reels"
            hidden, known_run, reels = [], 0, 0
            for reel in ex.api.user_reels(self.user) if self.want_video else ():
                self.check()
                media = reel.get("media") or reel
                code = media.get("code")
                if not code:
                    continue
                reels += 1
                new = self.add(code, "", "ig", {"pk": media.get("pk")}, ready=False)
                if not media.get("clips_tab_pinned_user_ids"):
                    known_run = known_run + 1 if new is False else 0
                if new and media.get("is_in_profile_grid") is False:
                    hidden.append(code)
                if (quick and known_run >= 24) or self.full():
                    break
            LOG.info("%s: %s reels listed, %s hidden from the posts tab", self.user, reels, len(hidden))
            self.open_reels(ex, hidden)

            self.note = "Checking the posts for more videos"
            known_run = 0
            for post in ex.posts():
                self.check()
                new, pinned = self.add_instagram(ex, post)
                if not pinned and new is not None:
                    known_run = known_run + 1 if new is False else 0
                if quick and known_run >= 24 and not self.unopened:
                    break
                if self.full() and not self.unopened:
                    break

            self.open_reels(ex, list(self.unopened))
            LOG.info("%s: %s new, %s saved before, %s photo posts", self.user, len(self.items),
                     self.already, self.photos)
        except exception.NotFoundError:
            raise Problem("Instagram says this profile doesn't exist, or your login has expired. "
                          "Check the link. If it's right, log in again.") from None
        except exception.HttpError as exc:
            raise self.instagram_problem(exc) or exc from None
        except exception.AbortExtraction as exc:
            raise self.instagram_problem(exc) or exc from None

    def instagram_pace(self):
        """Seconds between Instagram requests: fast at first, gentle after a busy hour or a warning."""
        now = time.time()
        while IG_REQUESTS and now - IG_REQUESTS[0] > 3600:
            IG_REQUESTS.popleft()
        if len(IG_REQUESTS) < IG_FAST_PER_HOUR and now > self.gentle_until:
            return random.uniform(1, 2.2)
        return random.uniform(5, 9)

    def instagram_break(self, seconds):
        self.gentle_until = time.time() + 3600
        LOG.warning("Instagram asked for a break of %s s after %s requests this hour", seconds, len(IG_REQUESTS))
        self.wait(seconds, "Instagram asked for a break. Waiting a minute, then carrying on slower.")

    @staticmethod
    def instagram_problem(exc):
        LOG.warning("Instagram: %s", exc)
        msg = str(exc)
        if "challenge" in msg:
            return Problem("Instagram wants to check that it's you. Open Instagram, finish the "
                           "check there, then log in here again.")
        if "429" in msg:
            return Problem("Instagram is limiting this login right now. Leave it for an hour or "
                           "two, then press Download again. It carries on where it stopped.")
        if "login page" in msg or "'401" in msg or "'403" in msg:
            return Problem("LOGIN_EXPIRED")
        if "home page" in msg:
            return Problem("Instagram stopped answering this login for now. Wait an hour or two, then "
                           "press Download again. It carries on where it stopped.")
        return None

    def open_reels(self, ex, codes):
        """Asks for the video file of each reel, like opening it on the site."""
        from gallery_dl import exception
        failed_run, last = 0, None
        for n, code in enumerate(codes, 1):
            self.check()
            if code not in self.unopened:
                continue
            self.note = f"Getting reel {n} of {len(codes)}"
            index = self.unopened[code]
            pk = self.items[index].data.get("pk")
            ways = {"query": lambda: ex.api.media(code),
                    "info": lambda: ex.api._call(f"/v1/media/{pk}/info/")["items"]}
            order = sorted(ways, key=lambda w: w != self.api_media)
            for way in order:
                if way == "info" and not pk:
                    continue
                try:
                    for post in ways[way]():
                        self.add_instagram(ex, post, code)
                    if code not in self.unopened:
                        self.api_media = way
                        break
                except (Stop, Problem):
                    raise
                except Exception as exc:
                    if any(k in str(exc) for k in ("429", "challenge", "login page")):
                        raise
                    last = exc
                    LOG.warning("reel %s by %s: %s", code, way, clean_error(exc))
            if code in self.unopened:
                failed_run += 1
                if failed_run >= 5:
                    raise (last and self.instagram_problem(last)) or Problem(
                        "Instagram stopped giving out the videos partway. Press Download again in an "
                        "hour. It carries on where it stopped.")
            else:
                failed_run = 0

    def add_instagram(self, ex, post, expect=None):
        """Returns (new?, pinned?) for one post."""
        code = post.get("code")
        try:
            info = ex._parse_post(post)
            files = info["_files"]
            self.parsed = True
        except Exception:
            LOG.exception("post %s", code)
            if not self.parsed:
                raise Problem("Instagram changed something. Close Kiru and start it again to get the "
                              "newest engine. If it still fails, the fix isn't out yet: try in a day or two.") from None
            return None, False
        date = info.get("date")
        date = date.strftime("%Y-%m-%d") if isinstance(date, datetime.datetime) else ""
        videos = [f for f in files if f.get("video_url")] if self.want_video else []
        if self.want_pics:
            for f in files:
                if not f.get("video_url") and f.get("display_url"):
                    self.add(f"{code}_{f['num']}", date, "file", {"url": f["display_url"], "ext": f.get("extension") or "jpg"}, title=date)
        if not videos:
            if code not in self.keys and not self.want_pics:
                self.photos += 1
            return None, False
        result = None
        for f in videos:
            key = code if len(files) == 1 or len(videos) == 1 or f is videos[0] and code in self.keys \
                else f"{code}_{f['num']}"
            new = self.add(key, date, "ig", {
                "url": f["video_url"], "mpd": f.get("_ytdl_manifest_data"),
                "w": f.get("width"), "h": f.get("height"),
                "page": f"https://www.instagram.com/p/{code}/"})
            result = new if result is None else (result or new)
        return result, bool(info.get("pinned"))


    def list_tiktok(self):
        from yt_dlp.extractor.tiktok import TikTokUserIE
        self.note = "Opening the profile"
        ydl = self.ydl({"extract_flat": True, "extractor_retries": 5})
        job = self

        class UserIE(TikTokUserIE):
            def _get_universal_data(self, webpage, display_id):
                data = super()._get_universal_data(webpage, display_id)
                try:
                    stats = data["webapp.user-detail"]["userInfo"]["stats"]
                    job.expected = int(stats["videoCount"])
                except Exception:
                    pass
                return data

            def _download_json(self, *args, **kwargs):
                job.wait(random.uniform(0.6, 1.4))
                return super()._download_json(*args, **kwargs)

        UserIE.__name__ = TikTokUserIE.__name__
        ie = UserIE()
        ie.set_downloader(ydl)
        problem = ""
        known_run = 0
        quick = self.archive.get("complete")
        try:
            result = ie.extract(f"https://www.tiktok.com/@{self.user}")
            self.note = "Reading the profile"
            for entry in result["entries"]:
                self.check()
                new = self.add(str(entry["id"]), self.ts(entry.get("timestamp")), "tt", entry["url"], title=entry.get("title") or "")
                if self.full():
                    return
                known_run = known_run + 1 if new is False else 0
                if quick and known_run >= 45:
                    return
        except Stop:
            raise
        except Exception as exc:
            problem = clean_error(exc)
            low = problem.lower()
            if "private" in low:
                raise Problem("This account is private, so there is nothing public to download.") from None
            if "does not have any videos" in low:
                raise Problem("This account has no videos.") from None
            LOG.warning("yt-dlp listing: %s", problem)

        found = len(self.keys)
        if problem or not found or (self.expected and found < self.expected * 0.9):
            self.note = "The list looks short, checking it another way"
            try:
                self.list_tiktok_second()
            except Stop:
                raise
            except Exception as exc:
                LOG.warning("gallery-dl listing: %s", clean_error(exc))
        if not self.keys:
            raise Problem("TikTok didn't give a list of videos for this profile. Check the link. "
                          "If it opens fine in your browser, wait a few minutes and try again."
                          + (f" ({problem})" if problem else ""))
        if problem and len(self.keys) == found:
            raise Problem(f"TikTok stopped partway through the list ({found} found). "
                          "Press Download again in a few minutes to get the rest.")

    def list_tiktok_second(self):
        from gallery_dl import extractor
        ex = extractor.find(f"https://www.tiktok.com/@{self.user}/posts")
        ex.initialize()
        ex.sleep = lambda seconds, reason="": self.wait(seconds)
        for url in ex.posts():
            self.check()
            m = re.search(r"/(video|photo)/(\d+)", url)
            if m:
                vid = m[2]
                self.add(vid, self.ts(int(vid) >> 32), "tt",
                         f"https://www.tiktok.com/@{self.user}/video/{vid}")


    def look(self):
        """What is behind the link: one video, a list, or (when yt-dlp doesn't know it) a gallery."""
        self.note = "Looking at the link"
        if self.opts["what"] == "pictures":
            self.many, self.title = True, self.gallery_title(self.url)
            return {"gallery": True}
        q = parse_qs(urlsplit(self.url).query)
        try:
            info = self.ydl({"extract_flat": "in_playlist", "noplaylist": bool(q.get("v")),
                             **({"playlistend": self.opts["limit"]} if self.opts["limit"] else {})}).extract_info(self.url, download=False, process=True)
        except Exception as exc:
            msg = clean_error(exc)
            if re.search(r"unsupported url|no video|no media|not a video|there.?s no", msg, re.I):
                try:
                    title = self.gallery_title(self.url)
                except Problem:
                    raise Problem(explain(msg)) from None
                self.many, self.title = True, title
                self.want_pics = True
                return {"gallery": True}
            raise
        if not info:
            raise Problem("There is nothing to download behind that link.")
        self.title = info.get("title") or info.get("id") or ""
        self.many = info.get("_type") in ("playlist", "multi_video")
        if self.many:
            self.title = info.get("title") or info.get("uploader") or info.get("channel") or info.get("id") or "Playlist"
            self.expected = info.get("playlist_count")
        return info

    def list_web(self, info):
        if info.get("gallery"):
            return self.list_gallery(self.url)
        if not self.many:
            ext = str(info.get("ext") or "").lower()
            if ext in ("jpg", "jpeg", "png", "webp", "gif", "avif") and info.get("url"):
                self.add(str(info.get("id")), "", "file", {"url": info["url"], "ext": ext, "headers": info.get("http_headers")}, title=info.get("title") or "")
            else:
                self.add(str(info.get("id")), "", "info", info, title=info.get("title") or "")
            return
        self.note = "Reading the list"

        def walk(entries, depth=0):
            for e in entries or ():
                self.check()
                if not e:
                    continue
                if e.get("_type") == "playlist" and e.get("entries") is not None:
                    walk(e["entries"], depth + 1)
                    continue
                url = e.get("url") or e.get("webpage_url")
                if not url:
                    continue
                if e.get("ie_key") in ("YoutubeTab", "YoutubePlaylist") and depth < 2:
                    sub = self.ydl({"extract_flat": "in_playlist"}).extract_info(url, download=False)
                    walk((sub or {}).get("entries"), depth + 1)
                    continue
                self.add(str(e.get("id") or hashlib.sha1(url.encode()).hexdigest()[:12]), "", "web", url, title=e.get("title") or "")
                if self.full():
                    return
        walk(info.get("entries"))
        if not self.items and not self.already:
            raise Problem("That list is empty, or it is private.")

    def gallery(self, url):
        from gallery_dl import config, extractor
        if self.cookies and "instagram.com" in url:
            config.set(("extractor", "instagram"), "cookies", dict(self.cookies))
        config.set(("extractor",), "cookies-update", False)
        ex = extractor.find(url)
        if ex is None:
            raise Problem("This site isn't supported.")
        ex.initialize()
        wait = ex.sleep
        ex.sleep = lambda seconds, reason="": self.wait(seconds)
        return ex

    def gallery_title(self, url):
        self.gallery(url)
        parts = urlsplit(url)
        host = (parts.hostname or "").replace("www.", "")
        q = parse_qs(parts.query)
        tail = (q.get("tags") or q.get("q") or [""])[0] or " ".join(p for p in parts.path.split("/") if p)
        return tidy(f"{host} {tail}", 80)

    def list_gallery(self, url, depth=0):
        self.note = "Reading the gallery"
        ex = self.gallery(url)
        session = ex.session
        for msg in ex:
            self.check()
            kind = msg[0]
            if kind == 3:
                link, kw = msg[1], msg[2]
                ext = str(kw.get("extension") or "").lower()
                if link.startswith("ytdl:"):
                    if self.want_video:
                        self.add(hashlib.sha1(link.encode()).hexdigest()[:12], "", "web", link[5:], title=str(kw.get("title") or ""))
                    continue
                video = ext in ("mp4", "webm", "mov", "mkv", "m4v")
                if (video and not self.want_video) or (not video and not self.want_pics):
                    self.photos += not video
                    continue
                key = str(kw.get("id") or "") + (f"_{kw['num']}" if kw.get("num") else "") or hashlib.sha1(link.encode()).hexdigest()[:12]
                heads = {k: v for k, v in session.headers.items() if k.lower() in ("user-agent", "referer") and v}
                self.add(key, "", "file", {"url": link, "ext": ext or "jpg", "headers": {**heads, **(kw.get("_http_headers") or {})}, "session": session},
                         title=str(kw.get("title") or kw.get("filename") or ""))
            elif kind == 6 and depth < 2:
                self.list_gallery(msg[1], depth + 1)
            if self.full():
                return
        if not depth and not self.items and not self.already:
            raise Problem("No pictures were found behind that link." if self.opts["what"] == "pictures" else "Nothing was found behind that link.")

    @staticmethod
    def ts(value):
        try:
            return datetime.datetime.fromtimestamp(int(value)).strftime("%Y-%m-%d")
        except Exception:
            return ""


    def ydl(self, extra=None):
        opts = {
            "quiet": True, "no_warnings": True, "noprogress": True, "logger": QuietLog(),
            "socket_timeout": 30, "retries": 5, "fragment_retries": 5, "file_access_retries": 5,
            "concurrent_fragment_downloads": 4,
            "format": self.formats(), "format_sort": self.sort(), "postprocessors": self.after(),
            "merge_output_format": "mkv", "updatetime": False, "overwrites": True,
            "cachedir": False, "noplaylist": True, "nopart": True, "fixup": "never",
        }
        if self.ffmpeg:
            opts["ffmpeg_location"] = self.ffmpeg
        try:
            import deno
            opts["js_runtimes"] = {"deno": {"path": deno.find_deno_bin()}}
        except Exception:
            pass
        opts.update(extra or {})
        return yt_dlp.YoutubeDL(opts)

    def formats(self, level=0):
        """level: 0 = the best there is, 1 = plain H.264 and AAC files, 2 = one ready-made file with the sound already in it."""
        if self.opts["what"] == "audio":
            return "ba/b"
        if level:
            h = str(self.opts["quality"])
            cap = f"[height<={h}]" if h.isdigit() else ""
            plain = f"bv*[vcodec^=avc1][protocol^=http]{cap}+ba[acodec^=mp4a][protocol^=http]"
            single = f"b[protocol^=http]{cap}/b{cap}"
            return "/".join(([plain] if level == 1 else []) + [single, "bv*+ba", "b"])
        h = str(self.opts["quality"])
        cap = f"[height<={h}]" if h.isdigit() and self.platform == "web" else ""
        sounds = ["ba[acodec^=mp4a]", "ba"] if self.opts["box"] in ("mp4", "mov") else ["ba"]
        ways = [f"bv*{cap}+{a}" for a in sounds] + [f"bv*{cap}", f"b{cap}"] if cap else []
        return "/".join(ways + [f"bv*+{a}" for a in sounds] + ["bv*", "b"])

    def after(self):
        """What happens to a finished file: sound only, or another container (nothing is re-encoded for that)."""
        if not self.ffmpeg:
            return []
        if self.opts["what"] == "audio":
            return [{"key": "FFmpegExtractAudio", "preferredcodec": self.opts["audio"], "preferredquality": "0"}]
        return []

    WAYS = {"mp4": (["-c", "copy"], ["-c:v", "copy", "-c:a", "aac", "-b:a", "256k"], ["-c:v", "libx264", "-crf", "17", "-preset", "veryfast", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "256k"]),
            "webm": (["-c", "copy"], ["-c:v", "copy", "-c:a", "libopus", "-b:a", "192k"], ["-c:v", "libvpx-vp9", "-crf", "24", "-b:v", "0", "-row-mt", "1", "-deadline", "realtime", "-cpu-used", "5", "-c:a", "libopus", "-b:a", "192k"]),
            "mkv": (["-c", "copy"],)}
    WAYS["mov"] = WAYS["mp4"]

    def seconds(self, path, kind):
        """How long the picture (v) or the sound (a) in a file really is, read from its packets. 0 = there is none."""
        p = subprocess.run([self.ffmpeg, "-v", "error", "-fflags", "+genpts+discardcorrupt", "-i", str(path), "-map", f"0:{kind}:0", "-c", "copy", "-progress", "-", "-f", "null", "-"],
                           stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, creationflags=NO_WINDOW)
        found = re.findall(rb"out_time_us=(\d+)", p.stdout or b"")
        return int(found[-1]) / 1e6 if found else 0.0

    def rescue(self, index, item, name, length):
        """The picture and the sound arrived, but joining them failed. They are joined here again, first as they are and
        then newly encoded. -> the path, or None when a piece is really missing."""
        if not self.ffmpeg or self.opts["what"] == "audio":
            return None
        files = [f for f in self.folder.iterdir() if f.name.startswith(f"~{name}.") and ".temp." not in f.name and ".box." not in f.name and f.stat().st_size > 1000]
        video = max(((self.seconds(f, "v"), f) for f in files), default=(0, None), key=lambda x: x[0])
        sound = max(((self.seconds(f, "a"), f) for f in files), default=(0, None), key=lambda x: x[0])
        if not video[0] or (length and video[0] < length * 0.95) or (len(files) > 1 and sound[0] < video[0] * 0.9):
            return None
        self.note = "Converting"
        self.changed.append(index)
        encode = ["-c:v", "libx264", "-crf", "17", "-preset", "veryfast", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "256k"]
        for tail, way in ((".joined.mkv", ["-c", "copy"]), (".joined.mp4", encode)):
            out = str(self.folder / f"~{name}{tail}")
            ins = [x for f in (video[1], sound[1] or video[1]) for x in ("-fflags", "+genpts+discardcorrupt", "-err_detect", "ignore_err", "-i", str(f))]
            p = subprocess.Popen([self.ffmpeg, "-v", "error", "-y", *ins, "-map", "0:v:0", "-map", "1:a:0?", *way, "-avoid_negative_ts", "make_zero", "-max_muxing_queue_size", "4096", out],
                                 stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, creationflags=NO_WINDOW)
            try:
                while p.poll() is None:
                    self.check()
                    time.sleep(0.1)
            except Stop:
                p.kill()
                p.wait()
                raise
            if p.returncode == 0 and self.seconds(out, "v") >= video[0] * 0.95:
                for f in files:
                    f.unlink()
                self.note = ""
                LOG.info("%s: joined by hand", item.key)
                return out
        self.note = ""
        return None

    def into_box(self, index, item, path, streamed=False):
        """The downloaded file in the container that was asked for. If nothing works, the file stays as it came: it plays, and nothing is lost."""
        box = self.opts["box"]
        base, ext = os.path.splitext(path)
        if not self.ffmpeg or self.opts["what"] == "audio" or (ext.lower() == "." + box and not streamed) or box not in self.WAYS:
            return path
        out = base + ".box." + box
        for way in self.WAYS[box]:
            if "copy" not in way:
                self.note = "Converting"
                self.changed.append(index)
            p = subprocess.Popen([self.ffmpeg, "-v", "error", "-y", "-i", path, "-map", "0:v:0", "-map", "0:a:0?", *way,
                                  *(["-movflags", "+faststart"] if box in ("mp4", "mov") else []), out],
                                 stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, creationflags=NO_WINDOW)
            said = []
            reader = threading.Thread(target=lambda: said.append(p.stderr.read()), daemon=True)
            reader.start()
            try:
                while p.poll() is None:
                    self.check()
                    time.sleep(0.1)
            except Stop:
                p.kill()
                p.wait()
                raise
            finally:
                if p.poll() is None:
                    p.kill()
            reader.join(5)
            if p.returncode == 0 and os.path.isfile(out) and os.path.getsize(out) > 1000:
                os.remove(path)
                self.note = ""
                return out
            LOG.warning("%s into %s: %s", item.key, box, (said[0] if said else b"")[-200:].decode("utf-8", "replace").strip())
        self.note = ""
        if os.path.isfile(out):
            os.remove(out)
        return path

    def sweep(self, item):
        """Half-made files of this one go away, so the next try starts clean (a finished half can't be continued)."""
        if item.kind != "file":
            for f in list(self.folder.iterdir()):
                if f.name.startswith("~" + self.name(item) + "."):
                    try:
                        f.unlink()
                    except OSError:
                        pass

    def sort(self):
        if self.opts["what"] == "audio":
            return ["abr", "asr"]
        h = str(self.opts["quality"])
        res = f"res:{h}" if h.isdigit() else "res"
        if self.compatible:
            return ["vcodec:h264", res, "hdr:sdr", "fps", "proto", "br", "size", "acodec:aac"]
        if self.opts["box"] == "webm":
            return [res, "hdr:sdr", "fps", "proto", "ext:webm:webm", "br"]
        if self.platform == "instagram":
            return [res, "hdr:sdr", "fps", "vcodec:h264", "br", "size", "acodec:aac"]
        return [res, "hdr:sdr", "fps", "proto", "br", "size"]

    def worker(self, number):
        while not self.stop.is_set():
            try:
                index = self.queue.get(timeout=0.2)
            except queue.Empty:
                with self.lock:
                    busy = any(i.state in ("wait", "busy") for i in self.items)
                if not self.listing and not busy:
                    return
                continue
            item = self.items[index]
            try:
                pause = self.pause_until - time.time()
                if pause > 0:
                    self.wait(pause)
                self.mark(index, "busy")
                self.download(index, item)
            except Stop:
                self.mark(index, "wait")
                return
            except Exception as exc:
                self.bytes_live.pop(index, None)
                if self.stop.is_set():
                    self.mark(index, "wait")
                    return
                msg = clean_error(exc)
                LOG.warning("%s try %s: %s", item.key, item.tries + 1, msg)
                item.tries += 1
                item.error = explain(msg)
                if "416" in msg or "postprocessing" in msg.lower() or "conversion failed" in msg.lower():
                    self.sweep(item)
                final = item.kind == "gone" or any(k in msg.lower() for k in (
                    "private", "not available", "unavailable", "log in for access", "no longer"))
                if final or item.tries >= self.MAX_TRIES:
                    self.mark(index, "fail")
                    continue
                if looks_limited(msg):
                    self.pause_until = max(self.pause_until, time.time() + 20 * item.tries)
                    if not self.listing:
                        self.note = "The site asked for a break. Waiting a moment, then carrying on."
                else:
                    try:
                        self.wait(1.5 * item.tries)
                    except Stop:
                        self.mark(index, "wait")
                        return
                self.mark(index, "wait")
                self.queue.put(index)

    def mark(self, index, state):
        with self.lock:
            self.items[index].state = state
            if state != "busy":
                self.items[index].pct = 100 if state == "done" else 0
            self.changed.append(index)

    @staticmethod
    def name(item):
        if item.date:
            return f"{item.date}_{item.key}"
        title, key = tidy(item.title) if item.title else "", tidy(item.key, 40)
        return key if not title or title == key else f"{title} [{key}]"

    def download(self, index, item):
        if item.kind == "gone":
            raise Problem("This post is no longer available")
        if item.kind == "file":
            return self.fetch(index, item)
        name = self.name(item)
        temp = self.folder / f"~{name}.%(ext)s"

        def hook(d):
            self.check()
            if d["status"] not in ("downloading", "finished"):
                return
            part = self.bytes_live.setdefault(index, {})
            part[d.get("filename")] = (d.get("downloaded_bytes") or 0,
                                       d.get("total_bytes") or d.get("total_bytes_estimate") or 0)
            have = sum(a for a, _ in part.values())
            total = sum(max(a, b) for a, b in part.values())
            pct = int(have * 100 / total) if total else 0
            if pct != item.pct:
                item.pct = min(pct, 99)
                self.changed.append(index)

        part = self.opts["part"] if not self.many else None
        ydl = self.ydl({**({"download_ranges": yt_dlp.utils.download_range_func(None, [tuple(part)]), "force_keyframes_at_cuts": True} if part else {}), "outtmpl": {"default": str(temp).replace("~" + name, "~" + name.replace("%", "%%"))},
                        "progress_hooks": [hook], **({"format": self.formats(min(item.tries, 2))} if item.tries and self.platform == "web" else {})})
        done, length, streamed = None, 0, False
        try:
            if item.kind == "ig":
                info = self.instagram_info(ydl, item)
            elif item.kind == "info" and not item.tries:
                info = item.data
            elif item.kind in ("web", "info"):
                info = ydl.extract_info(self.url if item.kind == "info" else item.data, download=False)
            else:
                info = self.tiktok_info(ydl, item)
                if info is None:
                    with self.lock:
                        self.photos += 1
                        self.archive["photos"].append(item.key)
                    self.mark(index, "skip")
                    return
            self.check()
            length = 0 if part else info.get("duration") or 0
            info = ydl.process_ie_result(info, download=True)
            got = (info.get("requested_downloads") or [{}])[0]
            done, streamed = got.get("filepath"), "m3u8" in str(got.get("protocol"))
        except yt_dlp.utils.YoutubeDLError as exc:
            low = str(exc).lower()
            if "postprocessing" not in low and "conversion failed" not in low:
                raise
            LOG.warning("%s: %s", item.key, clean_error(exc))
            done = self.rescue(index, item, name, length)
            if not done:
                raise
        finally:
            ydl.close()
        if not done or not os.path.isfile(done) or os.path.getsize(done) < 1000:
            raise Problem("The file came through empty")
        done = self.into_box(index, item, done, streamed)
        ext = os.path.splitext(done)[1]
        if part:
            name += f" {part[0]:g}-{part[1]:g}s"
        final = self.folder / (name + ext)
        os.replace(done, final)
        self.finish(index, item, final)

    def finish(self, index, item, final):
        item.size = os.path.getsize(final)
        item.file = str(final)
        with self.lock:
            self.bytes_live.pop(index, None)
            self.bytes_done += item.size
            self.archive["files"][item.key] = final.name
            self.save_archive()
        self.mark(index, "done")

    def fetch(self, index, item):
        """A plain file (a picture, or a clip straight from a gallery)."""
        import requests
        d = item.data
        name = self.name(item)
        ext = re.sub(r"[^a-z0-9]", "", d["ext"])[:5] or "jpg"
        temp, final = self.folder / f"~{name}.{ext}", self.folder / f"{name}.{ext}"
        with (d.get("session") or requests).get(d["url"], headers=d.get("headers") or {"User-Agent": "Mozilla/5.0"}, stream=True, timeout=30) as r:
            r.raise_for_status()
            total, have = int(r.headers.get("Content-Length") or 0), 0
            with open(temp, "wb") as fh:
                for block in r.iter_content(1 << 17):
                    self.check()
                    fh.write(block)
                    have += len(block)
                    self.bytes_live[index] = {"f": (have, total)}
                    if total and int(have * 100 / total) != item.pct:
                        item.pct = min(99, int(have * 100 / total))
                        self.changed.append(index)
        if have < 100 or (total and have < total and not r.headers.get("Content-Encoding")):
            raise Problem("The file came through incomplete")
        os.replace(temp, final)
        self.finish(index, item, final)

    def instagram_info(self, ydl, item):
        """Every quality Instagram offers for the video, as a yt-dlp info dict."""
        d = item.data
        headers = {"User-Agent": "Mozilla/5.0"}
        formats = []
        if d["mpd"]:
            try:
                from yt_dlp.extractor.generic import GenericIE
                ie = GenericIE(ydl)
                formats = ie._parse_mpd_formats(ElementTree.fromstring(d["mpd"]), mpd_id="dash")
            except Exception as exc:
                LOG.warning("%s manifest: %s", item.key, exc)
        if formats and not self.ffmpeg:
            formats = []
        has_dash = any(f.get("vcodec") not in (None, "none") for f in formats)
        for f in formats:
            f["http_headers"] = headers
        single = {"format_id": "single", "url": d["url"], "ext": "mp4", "http_headers": headers,
                  "vcodec": "h264", "acodec": "aac"}
        if not has_dash:
            single.update(width=d["w"], height=d["h"])
        if item.tries >= 2:
            formats = []
        formats.append(single)
        return {"_type": "video", "id": item.key, "title": item.key, "formats": formats,
                "extractor": "Instagram", "extractor_key": "Instagram", "webpage_url": d["page"]}

    def tiktok_info(self, ydl, item):
        self.wait(random.uniform(0.1, 0.6))
        ie = ydl.get_info_extractor("TikTok")
        info = ie.extract(item.data)
        formats = info.get("formats") or []
        if formats and all(f.get("vcodec") == "none" for f in formats):
            return None
        formats = [f for f in formats if f.get("vcodec") != "none"]
        if any(f.get("acodec") == "none" for f in formats):
            with_sound = [f for f in formats if f.get("acodec") != "none"
                          and "bytevc2" not in str(f.get("vcodec"))]
            if with_sound and self.ffmpeg:
                donor = next((f for f in with_sound if f.get("format_id") == "play"), with_sound[0])
                formats.append({**donor, "format_id": "sound", "vcodec": "none", "width": None,
                                "height": None, "filesize": None})
            elif with_sound:
                formats = with_sound
        info["formats"] = formats
        info.setdefault("extractor", "TikTok")
        info.setdefault("extractor_key", "TikTok")
        info.setdefault("webpage_url", item.data)
        info["subtitles"] = {}
        return info


def say(**what):
    sys.stdout.write(json.dumps(what, ensure_ascii=True) + "\n")
    sys.stdout.flush()


def search(spec):
    """Videos on YouTube for a few words (scene packs, raw clips...): only their names and pictures."""
    job = Job("web", "", ".", ".", url="", opts={}, ffmpeg=spec.get("ffmpeg"))
    n, skip = int(spec.get("n") or 24), int(spec.get("skip") or 0)
    info = job.ydl({"extract_flat": True, "playliststart": skip + 1, "playlistend": skip + n}).extract_info(f"ytsearch{skip + n}:{spec['q']}", download=False)
    out = []
    for e in (info or {}).get("entries") or ():
        if not e or not e.get("id"):
            continue
        out.append({"id": e["id"], "title": e.get("title") or "", "dur": e.get("duration") or 0, "by": e.get("channel") or e.get("uploader") or "",
                    "thumb": f"https://i.ytimg.com/vi/{e['id']}/mqdefault.jpg", "url": f"https://www.youtube.com/watch?v={e['id']}", "views": e.get("view_count") or 0})
    say(ev="found", items=out)


def main():
    spec = json.loads(sys.stdin.readline())
    logging.basicConfig(level=logging.WARNING, stream=sys.stderr, format="%(asctime)s %(message)s")
    LOG.setLevel(logging.INFO)
    if spec.get("mode") == "search":
        try:
            search(spec)
        except Exception as exc:
            say(ev="error", error=explain(clean_error(exc)))
        return
    try:
        platform, user, url = parse_link(spec["url"])
    except Problem as exc:
        say(ev="state", phase="error", error=str(exc))
        return
    job = Job(platform, user, spec["out"], spec["state"], spec.get("cookies"), spec.get("agent"), url, spec.get("opts"), spec.get("ffmpeg"))

    def listen():
        for line in sys.stdin:
            if line.strip() == "stop":
                break
        job.stop.set()
    threading.Thread(target=listen, daemon=True).start()
    runner = threading.Thread(target=job.run, daemon=True)
    runner.start()
    last, done = None, False
    while True:
        over = not runner.is_alive()
        with job.lock:
            idx = sorted(set(job.changed))
            job.changed.clear()
            tiles = [[i, x.state, x.pct, x.error, x.title or x.date or x.key, x.file or ""] for i, x in ((i, job.items[i]) for i in idx)]
            live = sum(a for part in list(job.bytes_live.values()) for a, _ in list(part.values()))
        head = dict(phase=job.phase, note=job.note, error=job.error, title=job.title, many=job.many, platform=job.platform, found=len(job.items), already=job.already,
                    photos=job.photos, listing=not job.listed_all, folder=str(job.folder or ""), bytes=job.bytes_done + live)
        if tiles or head != last:
            say(ev="state", tiles=tiles, **head)
            last = head
        if over:
            if done:
                return
            done = True
            continue
        time.sleep(0.25)


if __name__ == "__main__":
    main()
