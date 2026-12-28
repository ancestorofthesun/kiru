"""Build Kiru for the system you are on. One command, one installer per system:

    python scripts/build_installer.py              # app + installer
    python scripts/build_installer.py --app-only    # just the app folder / bundle in dist/

  Windows  ->  dist/installer/KiruSetup.exe                (PyInstaller + Inno Setup 6.6+, installs per user, no admin rights)
  macOS    ->  dist/installer/Kiru-<version>-macOS-<arch>.dmg   (PyInstaller .app + hdiutil; drag Kiru to Applications)
  Linux    ->  dist/installer/Kiru-<version>-linux-<arch>.tar.gz  (folder + install.sh: menu entry, no root)
               dist/installer/Kiru-<version>-<arch>.AppImage      (also, when appimagetool is on PATH: one double-clickable file)

The app is built WITHOUT a console (PyInstaller --windowed = --noconsole = console=False): no terminal window ever opens,
and every FFmpeg / helper process Kiru starts is created with CREATE_NO_WINDOW.

The easy way: build_windows.bat, build_mac.sh or build_linux.sh in the project folder (they install what is needed, then run this).

PyInstaller does not cross-compile: build each one on its own system, or let .github/workflows/build.yml do all three.

Needs (once):  pip install pyinstaller pywebview -r requirements.txt          (Linux: pip install "pywebview[qt]")
FFmpeg:        Windows: put ffmpeg.exe + ffprobe.exe in vendor/ffmpeg/ (or have them on PATH) - they are bundled.
               macOS / Linux: bundled too when found in vendor/ffmpeg/ or on PATH; otherwise the app uses the system's FFmpeg.
Cut-out models: the background-removal models (the sharp picture/any-subject one and the video one) are fetched once into
               background_removal/ and always bundled, so nobody waits on a download the first time they cut something out.

UPX is deliberately NOT used: UPX-packed executables are a common false positive in Windows Defender.

© 2026 Aden. All rights reserved.
"""
import os
import platform
import shutil
import subprocess
import sys
import tarfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
VERSION = "1.4.2"
WIN, MAC = os.name == "nt", sys.platform == "darwin"
OUT = os.path.join(ROOT, "dist", "installer")

def run(cmd, **kw):
    print(">", " ".join(cmd))
    subprocess.check_call(cmd, **kw)


def find_ffmpeg(required):
    vend, out = os.path.join(ROOT, "vendor", "ffmpeg"), []
    for name in ("ffmpeg", "ffprobe"):
        exe = name + (".exe" if WIN else "")
        p = os.path.join(vend, exe)
        if not os.path.isfile(p):
            p = shutil.which(exe) or shutil.which(name)
        if not p:
            if required:
                sys.exit(f"[build] {exe} not found. Put it in vendor/ffmpeg/ or on PATH.")
            print(f"[build] note: {name} not found - the app will use the FFmpeg installed on the user's system.")
            return []
        out.append(p)
    return out


MODELS = (
    ("background_removal", "isnet-general-use.onnx", "https://github.com/danielgatis/rembg/releases/download/v0.0.0/isnet-general-use.onnx",
     "fc16ebd8b0c10d971d3513d564d01e29", 171),
    ("background_removal", "isnet-anime.onnx", "https://github.com/danielgatis/rembg/releases/download/v0.0.0/isnet-anime.onnx",
     "6f184e756bb3bd901c8849220a83e38e", 168),
    ("background_removal", "rvm_mobilenetv3_fp32.onnx", "https://github.com/PeterL1n/RobustVideoMatting/releases/download/v1.0.0/rvm_mobilenetv3_fp32.onnx",
     None, 15),
)

MODEL_HELP = """
  [X] The background-removal model {name} could not be downloaded ({why}).

      The installer would make people wait on this download the first time they cut something out, so the build
      stops here. Connect to the internet and run the build again, or download it yourself:
            {url}
      and put it in  {dest}
"""


def _md5(path):
    import hashlib
    h = hashlib.md5()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def move_old_model_folders():
    """Older builds kept the models in ai_model/ and ai_models/: move them into background_removal/ so nothing is downloaded again."""
    new = os.path.join(ROOT, "background_removal")
    for old in ("ai_models", "ai_model"):
        src = os.path.join(ROOT, old)
        if not os.path.isdir(src):
            continue
        for n in os.listdir(src):
            d = os.path.join(ROOT, "voices") if n == "voice" else os.path.join(new, n)
            if not os.path.exists(d):
                os.makedirs(os.path.dirname(d), exist_ok=True)
                shutil.move(os.path.join(src, n), d)
        shutil.rmtree(src, ignore_errors=True)


def fetch_models():
    """Download each cut-out model into the project once (kept for every later build)."""
    import urllib.request
    move_old_model_folders()
    for sub, name, url, md5, mb in MODELS:
        dest_dir = os.path.join(ROOT, sub)
        dest = os.path.join(dest_dir, name)
        if os.path.isfile(dest) and os.path.getsize(dest) > 1_000_000 and (md5 is None or _md5(dest) == md5):
            print(f"[build] cut-out model ready: {sub}/{name}")
            continue
        os.makedirs(dest_dir, exist_ok=True)
        print(f"[build] downloading the cut-out model {name} (about {mb} MB, once)...")
        tmp = dest + ".part"
        try:
            with urllib.request.urlopen(url, timeout=60) as r, open(tmp, "wb") as fh:
                total, done, shown = int(r.headers.get("Content-Length") or 0), 0, -1
                while True:
                    chunk = r.read(1 << 20)
                    if not chunk:
                        break
                    fh.write(chunk)
                    done += len(chunk)
                    pct = done * 100 // total if total else -1
                    if pct >= 0 and pct // 10 != shown:
                        shown = pct // 10
                        print(f"        {pct}%", flush=True)
            if md5 and _md5(tmp) != md5:
                raise RuntimeError("the file arrived damaged")
            os.replace(tmp, dest)
        except Exception as e:
            try:
                os.remove(tmp)
            except OSError:
                pass
            sys.exit(MODEL_HELP.format(name=name, why=e, url=url, dest=dest_dir))


def add_payload(folder):
    """Next to the program: the cut-out models (when present), the languages, the licence. (FFmpeg and the templates are bundled by kiru.spec.)"""
    models = os.path.join(ROOT, "background_removal")
    if os.path.isdir(models):
        skip = lambda d, names: [n for n in names if n in ("gpu_check.log", "gpu_options.json", "gpu_force_cpu.txt", "voice") or n.startswith("gpu_tried_")
                                 or n.startswith("gpu_inference_check") or n.endswith(".part")]
        shutil.copytree(models, os.path.join(folder, "background_removal"), dirs_exist_ok=True, ignore=skip)
    else:
        print("[build] note: no background_removal/ folder - the installed app downloads the cut-out models on first use (run Kiru once from source to fetch them, then build again for a fully offline installer).")
    shutil.copytree(os.path.join(ROOT, "locales"), os.path.join(folder, "locales"), dirs_exist_ok=True)
    for d, dirs, files in os.walk(os.path.join(ROOT, "templates")):
        for f in files:
            if not f.endswith((".json", ".ttf", ".otf", ".woff2", ".jpg", ".png", ".webp", ".svg")) and f not in ("preview.mp4", "LICENSES.txt", "README.txt"):
                raise SystemExit(f"[build] stopped: {os.path.join(d, f)} does not belong in the installer.")
    for name in ("private", "private_templates", "my_templates", "add-yourself"):
        if os.path.exists(os.path.join(folder, name)) or os.path.exists(os.path.join(folder, "_internal", name)):
            raise SystemExit(f"[build] stopped: the folder {name} is only for your own PC.")
    for name in ("LICENSE", "README.md"):
        shutil.copy2(os.path.join(ROOT, name), folder)


FFMPEG_HELP = """
  [X] FFmpeg is missing: {what}

      Kiru cannot make videos without it, so the build stops here instead of making a broken app.

      Fix:  1. download  https://github.com/GyanD/codexffmpeg/releases/download/6.1.1/ffmpeg-6.1.1-essentials_build.zip
            2. open it and copy  bin\\ffmpeg.exe  and  bin\\ffprobe.exe  into  {vend}
            3. run build_windows.bat again
"""


def build_app():
    if WIN:
        vend = os.path.join(ROOT, "vendor", "ffmpeg")
        gone = [e for e in ("ffmpeg.exe", "ffprobe.exe") if not os.path.isfile(os.path.join(vend, e))]
        if gone:
            sys.exit(FFMPEG_HELP.format(what=", ".join(gone), vend=vend))
    else:
        find_ffmpeg(required=False)
    fetch_models()
    for d in ("build", "dist"):
        shutil.rmtree(os.path.join(ROOT, d), ignore_errors=True)
    run([sys.executable, "-m", "PyInstaller", "--noconfirm", "--clean", os.path.join(ROOT, "kiru.spec")], cwd=ROOT)
    folder = os.path.join(ROOT, "dist", "Kiru.app", "Contents", "Resources") if MAC else os.path.join(ROOT, "dist", "Kiru")
    add_payload(folder)
    exe = os.path.join(ROOT, "dist", "Kiru.app", "Contents", "MacOS", "Kiru") if MAC else os.path.join(ROOT, "dist", "Kiru", "Kiru.exe" if WIN else "Kiru")
    if not os.path.isfile(exe):
        sys.exit(f"[build] PyInstaller finished but {exe} is not there - see the messages above.")
    if WIN:
        check_packaged_gpu(exe, folder)
    elif not MAC:
        wrap_linux_ffmpeg(folder)
    print(f"[build] app ready in {os.path.join(ROOT, 'dist')}")


def wrap_linux_ffmpeg(folder):
    """FFmpeg finds the libraries that were packed with it by itself, whoever starts it."""
    for d, _dirs, files in os.walk(folder):
        if os.path.basename(d) != "ffmpeg":
            continue
        for name in ("ffmpeg", "ffprobe"):
            if name not in files or name + ".bin" in files:
                continue
            tool = os.path.join(d, name)
            os.rename(tool, tool + ".bin")
            os.chmod(tool + ".bin", 0o755)
            with open(tool, "w", encoding="utf-8", newline="\n") as fh:
                fh.write('#!/bin/sh\nd="$(dirname "$(readlink -f "$0")")"\nLD_LIBRARY_PATH="$d/.." exec "$d/' + name + '.bin" "$@"\n')
            os.chmod(tool, 0o755)


def check_packaged_gpu(exe, folder):
    """On a PC with an NVIDIA card: run the GPU test inside the finished Kiru.exe (not just from source), so an installer
    whose bundled CUDA libraries don't load is never made. Skipped on PCs without NVIDIA (like the CI runner)."""
    if not shutil.which("nvidia-smi"):
        print("[build] no NVIDIA card here: the packaged GPU test is skipped.")
        return
    print("[build] testing background removal on the GPU inside the finished Kiru.exe ...")
    try:
        r = subprocess.run([exe, "--gpu-check"], cwd=folder, timeout=600)
        ok = r.returncode == 0
    except Exception as e:
        ok = False
        print("[build]", e)
    notes = os.path.join(folder, "background_removal")
    log = os.path.join(notes, "gpu_check.log")
    report = open(log, encoding="utf-8", errors="replace").read() if os.path.isfile(log) else ""
    if os.path.isdir(notes):
        for n in os.listdir(notes):
            if n.startswith("gpu_") or n.endswith(".part"):
                try:
                    os.remove(os.path.join(notes, n))
                except OSError:
                    pass
    if not ok:
        print(report[-4000:])
        sys.exit("\n  [X] The finished Kiru.exe could not use the NVIDIA GPU (report above). The installer was not made.\n")
    print("[build] [ok] the finished Kiru.exe uses the GPU.")


def installer_windows():
    iscc = shutil.which("iscc") or next((p for p in (
        os.path.join(os.environ.get("ProgramFiles(x86)", ""), "Inno Setup 6", "ISCC.exe"),
        os.path.join(os.environ.get("ProgramFiles", ""), "Inno Setup 6", "ISCC.exe"),
        os.path.join(os.environ.get("LOCALAPPDATA", ""), "Programs", "Inno Setup 6", "ISCC.exe")) if os.path.isfile(p)), None)
    if not iscc:
        sys.exit("\n  [X] Inno Setup was not found, so KiruSetup.exe could not be made.\n"
                 "      The app itself IS built: dist\\Kiru\\Kiru.exe\n"
                 "      Install Inno Setup 6 (https://jrsoftware.org/isdl.php  or:  winget install JRSoftware.InnoSetup) and run build_windows.bat again.\n")
    iss = os.path.join(ROOT, "scripts", "installer.iss")
    try:
        run([iscc, f"/DAppVersion={VERSION}", iss], cwd=ROOT)
    except subprocess.CalledProcessError:
        print("[build] the installer script's [Code] part did not compile here - building the installer without it.")
        run([iscc, f"/DAppVersion={VERSION}", "/DNoCode", iss], cwd=ROOT)


def installer_macos():
    os.makedirs(OUT, exist_ok=True)
    stage = os.path.join(ROOT, "build", "dmg")
    shutil.rmtree(stage, ignore_errors=True)
    os.makedirs(stage)
    shutil.copytree(os.path.join(ROOT, "dist", "Kiru.app"), os.path.join(stage, "Kiru.app"), symlinks=True)
    os.symlink("/Applications", os.path.join(stage, "Applications"))
    dmg = os.path.join(OUT, f"Kiru-{VERSION}-macOS-{platform.machine()}.dmg")
    run(["hdiutil", "create", "-volname", "Kiru", "-srcfolder", stage, "-ov", "-format", "UDZO", dmg])


def installer_linux():
    os.makedirs(OUT, exist_ok=True)
    src = os.path.join(ROOT, "dist", "Kiru")
    shutil.copy2(os.path.join(ROOT, "scripts", "install_linux.sh"), os.path.join(src, "install.sh"))
    shutil.copy2(os.path.join(ROOT, "assets", "kiru.png"), os.path.join(src, "kiru.png"))
    os.chmod(os.path.join(src, "install.sh"), 0o755)
    with tarfile.open(os.path.join(OUT, f"Kiru-{VERSION}-linux-{platform.machine()}.tar.gz"), "w:gz") as tar:
        tar.add(src, arcname="Kiru")
    tool = shutil.which("appimagetool") or shutil.which("appimagetool-x86_64.AppImage")
    if not tool:
        print("[build] appimagetool not found: only the .tar.gz was made (get it from https://github.com/AppImage/appimagetool/releases for an .AppImage).")
        return
    appdir = os.path.join(ROOT, "build", "Kiru.AppDir")
    shutil.rmtree(appdir, ignore_errors=True)
    shutil.copytree(src, os.path.join(appdir, "usr", "lib", "kiru"), symlinks=True)
    shutil.copy2(os.path.join(ROOT, "assets", "kiru.png"), os.path.join(appdir, "kiru.png"))
    with open(os.path.join(appdir, "kiru.desktop"), "w", encoding="utf-8") as fh:
        fh.write("[Desktop Entry]\nType=Application\nName=Kiru\nComment=Beat-synced edits, a timeline editor and an image editor\n"
                 "Exec=Kiru\nIcon=kiru\nTerminal=false\nCategories=AudioVideo;Video;Graphics;\nX-Copyright=\u00a9 2026 Aden. All rights reserved.\n")
    with open(os.path.join(appdir, "AppRun"), "w") as fh:
        fh.write('#!/bin/sh\nHERE="$(dirname "$(readlink -f "$0")")"\nexec "$HERE/usr/lib/kiru/Kiru" "$@"\n')
    os.chmod(os.path.join(appdir, "AppRun"), 0o755)
    env = dict(os.environ, ARCH=platform.machine(), APPIMAGE_EXTRACT_AND_RUN="1")
    run([tool, appdir, os.path.join(OUT, f"Kiru-{VERSION}-{platform.machine()}.AppImage")], env=env)


if __name__ == "__main__":
    build_app()
    if "--app-only" not in sys.argv and "--exe-only" not in sys.argv:
        (installer_windows if WIN else installer_macos if MAC else installer_linux)()
        print(f"[build] installer written to {OUT}")
