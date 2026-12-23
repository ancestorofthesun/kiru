"""Background removal: finding the subject, following it, the cut-out file."""

import hashlib
import json
import os
import re
import subprocess
import sys
import threading
import time
import uuid

from flask import jsonify

from .config import _bundled, app, BASE_DIR, CLIPS, FPS, FROZEN, log, MODEL_DIR, ROOT, self_cmd, UPLOAD_DIR
from .helpers import _fnum, _rm, NO_WINDOW, probe
from .render import fill_filter, loop_from
from .clips import GIF_SMOOTH
from .cutouts import _REMBG, _still_mask

# ---------------------------------------------------------------------------
# background removal: Robust Video Matting (RVM, ONNX) on this PC. CUDA (RTX) when onnxruntime-gpu is
# installed, else the CPU. One grayscale matte video per clip (same frames as the clip), cached; the
# Expand / Edge clean refinements (OpenCV) are cached per setting; Feather + Threshold are done in FFmpeg.
# ---------------------------------------------------------------------------
AI_DIR = MODEL_DIR
RVM_FILE = "rvm_mobilenetv3_fp32.onnx"
RVM_URL = "https://github.com/PeterL1n/RobustVideoMatting/releases/download/v1.0.0/" + RVM_FILE
MATTE_SEM = threading.Semaphore(1)
_rvm = {}
BGR_MODES = ("transparent", "black", "white", "bin", "color")


def rvm_model():
    """Path of the RVM model; downloaded once into background_removal/ (15 MB) if it isn't there yet."""
    p = os.path.join(AI_DIR, RVM_FILE)
    if os.path.exists(p) and os.path.getsize(p) > 1_000_000:
        return p
    b = _bundled("background_removal", RVM_FILE)                 # (shipped inside a read-only app bundle)
    if b:
        return os.path.join(b, RVM_FILE)
    os.makedirs(AI_DIR, exist_ok=True)
    import urllib.request
    tmp = p + ".part"
    urllib.request.urlretrieve(RVM_URL, tmp)
    os.replace(tmp, p)
    return p


_GPU_LIBS = {"done": False}
_GPU_DLL_HANDLES = []
AI_STATE = {"provider": None, "fallback": False, "reason": "", "probing": False}
AI_LOCK = threading.Lock()


_CU13 = re.compile(r"[\\/](cu13|cuda_?13)[\\/]|-cu13", re.I)


def _nvidia_dirs():
    """site-packages/nvidia/*/bin (Windows) or /lib - the pip CUDA 12 / cuDNN 9 DLLs. CUDA 13 leftovers are skipped:
    their cudnn64_9.dll has the same name as the CUDA 12 one and loading the wrong one crashes."""
    import glob
    import site
    roots = list(getattr(site, "getsitepackages", lambda: [])()) + [site.getusersitepackages()]
    # PyInstaller's one-folder build stores collected CUDA DLLs under
    # _internal/nvidia/<package>/bin, not under a normal site-packages directory.
    roots += [os.path.join(getattr(sys, "_MEIPASS", ""), "site-packages"),
              getattr(sys, "_MEIPASS", ""), BASE_DIR]
    roots += [p for p in sys.path if p.endswith("site-packages")]
    dirs = []
    for r in dict.fromkeys(roots):
        for sub in ("bin", "lib"):
            for d in glob.glob(os.path.join(r, "nvidia", "*", sub)):
                if os.path.isdir(d) and d not in dirs and not _CU13.search(d.replace(r, "")):
                    dirs.append(d)
    return dirs


def setup_gpu_libs():
    """Put the pip NVIDIA DLL folders on the DLL search path *before* onnxruntime loads its CUDA provider."""
    if _GPU_LIBS["done"]:
        return
    _GPU_LIBS["done"] = True
    try:
        dirs = _nvidia_dirs()
        for d in dirs:
            if hasattr(os, "add_dll_directory"):
                try:
                    _GPU_DLL_HANDLES.append(os.add_dll_directory(d))
                except OSError:
                    pass
        if dirs:
            os.environ["PATH"] = os.pathsep.join(dirs) + os.pathsep + os.environ.get("PATH", "")
    except Exception:
        pass


def _import_ort(verbose=False):
    setup_gpu_libs()
    import onnxruntime as ort
    if hasattr(ort, "preload_dlls"):                       # ORT >= 1.21: loads CUDA / cuDNN from the pip nvidia-* packages
        try:
            ort.preload_dlls(cuda=True, cudnn=True, msvc=True, verbose=verbose)
        except TypeError:
            ort.preload_dlls()
        except Exception as e:
            if verbose:
                print("        preload_dlls failed:", e, flush=True)
    return ort


def _probe_model():
    try:
        return rvm_model()
    except Exception:
        for dp, _dn, files in os.walk(os.environ.get("U2NET_HOME", "")):
            for fn in ("isnet-general-use.onnx", "u2net.onnx"):
                if fn in files:
                    return os.path.join(dp, fn)
    return None


# Windows crash codes -> what they mean for the GPU stack
_CRASH = {3221225501: "0xC000001D illegal instruction - a DLL built for something else was loaded (CUDA 13 ONNX Runtime with CUDA 12 libraries, or two cuDNN copies)",
          3221225477: "0xC0000005 access violation - mismatched CUDA / cuDNN / driver versions",
          3221225781: "0xC0000135 a required DLL was not found",
          3221225785: "0xC0000139 a DLL is the wrong version (entry point not found)",
          3221226505: "0xC0000409 stack buffer overrun / fast-fail inside a native library",
          3221225725: "0xC00000FD stack overflow inside a native library"}
_CU12_DLLS = ["cudart64_12.dll", "cublas64_12.dll", "cublasLt64_12.dll", "cufft64_11.dll", "curand64_10.dll", "cudnn64_9.dll"]


GPU_OPTS_FILE = os.path.join(AI_DIR, "gpu_options.json")
# CUDA provider settings tried in order when the first inference crashes. The default (EXHAUSTIVE) makes cuDNN
# benchmark every convolution kernel on the first run - the most code that runs exactly where the crash happens.
GPU_VARIANTS = [{}, {"cudnn_conv_algo_search": "HEURISTIC"}, {"cudnn_conv_algo_search": "DEFAULT"},
                {"cudnn_conv_algo_search": "DEFAULT", "cudnn_conv_use_max_workspace": "0", "use_tf32": "0",
                 "arena_extend_strategy": "kSameAsRequested"}]


def gpu_options():
    """The CUDA provider options the GPU test found working for this onnxruntime version ({} = defaults)."""
    try:
        with open(GPU_OPTS_FILE, encoding="utf-8") as fh:
            j = json.load(fh)
        import onnxruntime as _o
        return j.get("options", {}) if (not j.get("ort") or j.get("ort") == _o.__version__) else {}
    except Exception:
        return {}


def _gpu_stages(model=None):
    """`app.py --gpu-check --stages`: the GPU test step by step, printing as it goes (flushed), so if a native library
    crashes the process, the last line printed + the faulthandler traceback show exactly where."""
    import faulthandler
    import platform
    faulthandler.enable(file=sys.stderr, all_threads=True)
    P = lambda *a: print(*a, flush=True)
    P(f"[1/8] Python {platform.python_version()} ({sys.executable}) on {platform.platform()}")
    try:
        smi = subprocess.run(["nvidia-smi", "--query-gpu=name,driver_version,memory.total", "--format=csv,noheader"],
                             capture_output=True, text=True, timeout=20, creationflags=NO_WINDOW)
        P("[2/8] NVIDIA:", (smi.stdout or smi.stderr).strip() or "nvidia-smi gave nothing")
        try:
            drv = float((smi.stdout.split(",")[1]).strip().split(".")[0])
            if drv < 528:
                P(f"        !! driver {drv:.0f} is too old for CUDA 12 - update the NVIDIA driver (550 or newer)")
        except Exception:
            pass
    except Exception as e:
        P("[2/8] NVIDIA: nvidia-smi not available -", e)
    import importlib.metadata as md
    pk = {}
    for d in md.distributions():
        n = (d.metadata["Name"] or "").lower().replace("_", "-")
        if n.startswith("onnxruntime") or n.startswith("nvidia-"):
            pk[n] = d.version
    P("[3/8] Packages:", ", ".join(f"{k} {v}" for k, v in sorted(pk.items())) or "none")
    if "onnxruntime" in pk and "onnxruntime-gpu" in pk:
        P("        !! CONFLICT: the CPU 'onnxruntime' and 'onnxruntime-gpu' are both installed (they overwrite each other)")
    g = pk.get("onnxruntime-gpu")
    if g:
        try:
            mm = tuple(int(x) for x in g.split(".")[:2])
            if mm >= (1, 27):
                P(f"        !! onnxruntime-gpu {g} is built for CUDA 13 (Start_Tool.bat installs a CUDA 12 / 11 build)")
        except ValueError:
            pass
    c13 = [k for k in pk if "cu13" in k or k in ("nvidia-cuda-runtime", "nvidia-cudnn", "nvidia-cublas", "nvidia-cufft", "nvidia-curand", "nvidia-cuda-nvrtc")]
    if c13:
        P("        !! CUDA 13 packages present:", ", ".join(c13))
    dirs = _nvidia_dirs()
    P(f"[4/8] NVIDIA DLL folders ({len(dirs)}):")
    for d in dirs:
        P("        " + d)
    if sys.platform == "win32":
        have = {f.lower() for d in dirs for f in os.listdir(d)}
        miss = [f for f in _CU12_DLLS if f.lower() not in have]
        P("        CUDA 12 / cuDNN 9 DLLs:", "all there" if not miss else "MISSING " + ", ".join(miss))
    P("[5/8] import onnxruntime ...")
    import numpy as np
    ort = _import_ort(verbose=False)
    capi = os.path.join(os.path.dirname(ort.__file__), "capi")
    P(f"        onnxruntime {ort.__version__} from {os.path.dirname(ort.__file__)}")
    try:
        from onnxruntime.capi import version_info as _vi
        cv = getattr(_vi, "cuda_version", "")
        P(f"        built for CUDA {cv or '?'} / cuDNN {getattr(_vi, 'cudnn_version', '?')}")
        if sys.platform == "win32" and cv.startswith("11."):
            have = {f.lower() for d in dirs for f in os.listdir(d)}
            need = ["cudart64_110.dll", "cublas64_11.dll", "cublasLt64_11.dll", "cufft64_10.dll", "cudnn64_8.dll"]
            miss = [f for f in need if f.lower() not in have]
            P("        CUDA 11 / cuDNN 8 DLLs:", "all there" if not miss else "MISSING " + ", ".join(miss))
    except Exception:
        pass
    P("        providers built in:", ", ".join(ort.get_available_providers()))
    if sys.platform == "win32":
        P("        onnxruntime_providers_cuda.dll:", "found" if os.path.isfile(os.path.join(capi, "onnxruntime_providers_cuda.dll")) else "MISSING (this is not the GPU build)")
    if os.environ.get("VE_TEST_GPU_CRASH") == "1":           # test hook: simulate a native crash in a DLL
        faulthandler._sigsegv()
    P("[6/8] preload_dlls (CUDA + cuDNN) ...")
    if hasattr(ort, "preload_dlls"):
        try:
            ort.preload_dlls(cuda=True, cudnn=True, msvc=True, verbose=True)
        except TypeError:
            ort.preload_dlls()
        P("        ok")
    else:
        P("        (this onnxruntime has no preload_dlls - using the DLL folders above)")
    model = model or _probe_model()
    if not model:
        raise RuntimeError("no cut-out model downloaded yet (background_removal\\rvm_mobilenetv3_fp32.onnx)")
    fake = os.environ.get("VE_TEST_FAKE_CUDA") == "1"          # test hook: CPU stands in for CUDA
    if "CUDAExecutionProvider" not in ort.get_available_providers() and not fake:
        raise RuntimeError("this onnxruntime has no CUDA provider (CPU build installed)")
    P(f"[7/8] CUDA session on {os.path.basename(model)} ...")
    so_opt = ort.SessionOptions()
    so_opt.log_severity_level = 1
    so_opt.enable_profiling = not fake
    so_opt.profile_file_prefix = os.path.join(AI_DIR, "gpu_inference_check")
    try:
        cuda_opts = json.loads(os.environ.get("VE_CUDA_OPTS") or "{}")
    except ValueError:
        cuda_opts = {}
    P("        CUDA provider options:", cuda_opts or "defaults")
    so = ort.InferenceSession(model, so_opt, providers=["CPUExecutionProvider"] if fake else [("CUDAExecutionProvider", cuda_opts), "CPUExecutionProvider"])
    P("        session providers:", so.get_providers())
    if so.get_providers()[0] != "CUDAExecutionProvider" and not fake:
        raise RuntimeError("CUDAExecutionProvider did not load (see the messages above for the DLL)")
    P("[8/8] one inference on the GPU ...")
    feeds = {}
    for i in so.get_inputs():
        shp = [d if isinstance(d, int) and d > 0 else 1 for d in i.shape]
        if i.name == "src" or len(shp) == 4 and shp[1] == 3:
            shp = [1, 3, 256, 256]
        feeds[i.name] = np.array([1.0], np.float32) if i.name == "downsample_ratio" else np.zeros(shp, np.float32)
    if fake and os.environ.get("VE_TEST_INFER_CRASH") and cuda_opts.get("cudnn_conv_algo_search") != os.environ["VE_TEST_INFER_CRASH"]:
        faulthandler._sigsegv()
    so.run(None, feeds)
    if not fake:
        profile = so.end_profiling()
        try:
            with open(profile, encoding="utf-8") as fh:
                events = json.load(fh)
            cuda_nodes = sum(1 for event in events if event.get("cat") == "Node" and
                             event.get("args", {}).get("provider") == "CUDAExecutionProvider")
        finally:
            _rm(profile)
        if not cuda_nodes:
            raise RuntimeError("The RVM session loaded CUDA but ONNX Runtime executed no model nodes on CUDA.")
        P(f"        RVM model nodes executed on CUDA: {cuda_nodes}")
    P("        GPU OK")
    print("GPUCHECK " + json.dumps({"provider": "CUDAExecutionProvider", "error": ""}), flush=True)
    return 0


def gpu_check_main():
    """`python app.py --gpu-check [--verbose]`: test the GPU for real in a child process (a broken CUDA / cuDNN can
    hard-crash the process that loads it). Exit 0 = the GPU works. --verbose prints the whole step-by-step report;
    the report is always saved to background_removal\\gpu_check.log."""
    def emit(message):
        # A windowed PyInstaller process can have an invalid stdout handle.
        # The model check and its log are authoritative; console reporting must
        # not turn a successful CUDA test into an unhandled startup exception.
        try:
            print(message, flush=True)
        except (OSError, ValueError):
            pass

    if "--stages" in sys.argv:
        try:
            return _gpu_stages()
        except Exception:
            import traceback
            emit(traceback.format_exc())
            return 2
    verbose = "--verbose" in sys.argv

    def attempt(opts):
        env = dict(os.environ, PYTHONUNBUFFERED="1", PYTHONIOENCODING="utf-8", VE_CUDA_OPTS=json.dumps(opts))
        try:
            r = subprocess.run(self_cmd("--gpu-check", "--stages") if FROZEN else [sys.executable, "-X", "faulthandler", os.path.join(ROOT, "app.py"), "--gpu-check", "--stages"],
                               capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=300,
                               creationflags=NO_WINDOW, cwd=BASE_DIR, env=env)
            return (r.stdout or "") + (("\n" + r.stderr) if r.stderr.strip() else ""), r.returncode
        except subprocess.TimeoutExpired:
            return "the GPU test hung for 5 minutes", -1

    tries = []
    for k, opts in enumerate(GPU_VARIANTS):
        out, rc = attempt(opts)
        tries.append((opts, out, rc))
        if rc == 0 and "GPU OK" in out:
            break
        if "[8/8]" not in out:                  # it didn't even reach the inference: other settings won't help
            break
    ok = rc == 0 and "GPU OK" in out
    if ok:
        try:
            import importlib.metadata as md
            ver = md.version("onnxruntime-gpu")
        except Exception:
            ver = ""
        try:
            os.makedirs(AI_DIR, exist_ok=True)
            with open(GPU_OPTS_FILE, "w", encoding="utf-8") as fh:
                json.dump({"ort": ver, "options": opts}, fh)
        except OSError:
            pass
    if len(tries) > 1:                          # report every attempt, the last one in full
        head = []
        for o, ot, rcx in tries[:-1]:
            fat = next((l.strip() for l in ot.splitlines() if l.startswith(("Windows fatal exception", "Fatal Python error"))), "")
            head.append(f"--- attempt with CUDA options {o or 'defaults'}: exit code {rcx} {fat}")
        out = "\n".join(head) + f"\n--- attempt with CUDA options {opts or 'defaults'}:\n" + out
    lines = [l for l in out.splitlines() if not l.startswith("GPUCHECK ")]
    last = next((l.strip() for l in reversed(lines) if re.match(r"\[\d/8\]", l.strip())), "")
    if ok:
        res = {"provider": "CUDAExecutionProvider", "error": "", "options": opts}
    else:
        if rc in _CRASH or (rc < 0 and (rc & 0xFFFFFFFF) in _CRASH):
            why = f"the GPU test CRASHED with exit code {rc} = {_CRASH.get(rc) or _CRASH.get(rc & 0xFFFFFFFF)}, during: {last}"
        else:
            fatal = next((l.strip() for l in lines if l.startswith(("Fatal Python error", "Windows fatal exception"))), "")
            tb = [l for l in lines if l.strip() and not l.startswith("Extension modules")]
            why = (f"the GPU test CRASHED ({fatal}, exit code {rc})" if fatal else (tb[-1].strip() if tb else f"exit code {rc}")) + (f"  (during: {last})" if last else "")
        dll = next((l.strip() for l in lines if "Error loading" in l or ("LoadLibrary" in l and ".dll" in l)), "")
        if dll:
            why += "  |  " + dll[dll.find("Error loading"):] if "Error loading" in dll else "  |  " + dll
        res = {"provider": "CPUExecutionProvider", "error": why, "exit": rc}
    report = "\n".join(lines).rstrip() + f"\n\nexit code: {rc}" + ("" if ok else f"\nRESULT: {res['error']}")
    try:
        os.makedirs(AI_DIR, exist_ok=True)
        with open(os.path.join(AI_DIR, "gpu_check.log"), "w", encoding="utf-8") as fh:
            fh.write(time.strftime("%Y-%m-%d %H:%M:%S") + "  GPU check\n\n" + report + "\n")
    except Exception:
        pass
    if verbose:
        emit(report)
        emit("\n  [ok] The GPU works." if ok else f"\n  [!] {res['error']}\n  (saved to {os.path.join(AI_DIR, 'gpu_check.log')})")
    emit("GPUCHECK " + json.dumps(res))
    return 0 if ok else 2


_PROV_NAME = {"CUDAExecutionProvider": "GPU (CUDA)", "DmlExecutionProvider": "GPU (DirectML)", "CPUExecutionProvider": "CPU"}


def _cpu_fallback(reason, report=None):
    AI_STATE.update(provider="CPUExecutionProvider", fallback=True, reason=reason)
    log.info("\n  [!] ============================================================")
    log.info("  [!] The graphics card could not be used - background removal runs on the CPU (slower).")
    log.info(f"  [!] Reason: {reason[:600]}")
    if report:
        log.info("  [!] ---- GPU test report ----")
        for l in report.splitlines()[-40:]:
            log.info("  [!] " + l)
    log.info(f"  [!] Full report: {os.path.join(AI_DIR, 'gpu_check.log')}")
    log.info("  [!] Fix: close the editor and run Start_Tool.bat (or Start_Tool.bat --repair-gpu),")
    log.info("  [!]      and keep the NVIDIA driver up to date.")
    print("  [!] ============================================================\n", flush=True)


def ai_provider():
    """The onnxruntime provider for every cut-out model in this run, decided once. The GPU is tested in a child process
    first (a CUDA / cuDNN mix-up can hard-crash the process that loads it), so the editor never dies."""
    with AI_LOCK:
        if AI_STATE["provider"]:
            return AI_STATE["provider"]
        if os.environ.get("VE_FORCE_CPU") == "1":
            _cpu_fallback("VE_FORCE_CPU=1 (testing)")
            return AI_STATE["provider"]
        fc = os.path.join(AI_DIR, "gpu_force_cpu.txt")
        if os.path.isfile(fc):                              # Start_Tool.bat switched the GPU off after its test crashed
            AI_STATE.update(provider="CPUExecutionProvider", fallback=True, forced=True,
                            reason="GPU switched off by Start_Tool.bat after the GPU test crashed (background_removal\\gpu_force_cpu.txt)")
            log.info("  [i] background removal runs on the CPU: the GPU was switched off after its test crashed with every ONNX Runtime version.")
            print("      Start_Tool.bat --repair-gpu tries the GPU again.", flush=True)
            return AI_STATE["provider"]
        try:
            ort = _import_ort()
            have = ort.get_available_providers()
        except Exception as e:
            AI_STATE.update(provider="CPUExecutionProvider", reason=f"onnxruntime: {e}")
            return AI_STATE["provider"]
        if not any(p in have for p in ("CUDAExecutionProvider", "DmlExecutionProvider")):
            AI_STATE.update(provider="CPUExecutionProvider", fallback=False, reason="no GPU version of onnxruntime")
            return AI_STATE["provider"]
        AI_STATE["probing"] = True
        try:
            r = subprocess.run(self_cmd("--gpu-check"), capture_output=True, text=True,
                               timeout=400, creationflags=NO_WINDOW, cwd=BASE_DIR, env=os.environ.copy())
            line = next((l for l in (r.stdout or "").splitlines()[::-1] if l.startswith("GPUCHECK ")), None)
            res = json.loads(line[9:]) if line else {}
            if r.returncode == 0 and res.get("provider") == "CUDAExecutionProvider":
                AI_STATE.update(provider="CUDAExecutionProvider", fallback=False, reason="")
            elif "DmlExecutionProvider" in have and "CUDAExecutionProvider" not in have:
                AI_STATE.update(provider="DmlExecutionProvider", fallback=False, reason="")
            else:
                rep = None
                try:
                    with open(os.path.join(AI_DIR, "gpu_check.log"), encoding="utf-8") as fh:
                        rep = fh.read()
                except OSError:
                    pass
                _cpu_fallback(res.get("error") or f"the GPU test failed (exit code {r.returncode})", rep)
        except subprocess.TimeoutExpired:
            _cpu_fallback("the GPU test timed out")
        except Exception as e:
            _cpu_fallback(str(e))
        finally:
            AI_STATE["probing"] = False
        return AI_STATE["provider"]


def ai_providers():
    p = ai_provider()
    if p == "CUDAExecutionProvider":
        o = gpu_options()
        return [("CUDAExecutionProvider", o) if o else p, "CPUExecutionProvider"]
    return [p, "CPUExecutionProvider"] if p != "CPUExecutionProvider" else ["CPUExecutionProvider"]


def ai_label():
    p = AI_STATE.get("provider")
    if not p:
        return None
    if p == "CPUExecutionProvider":
        return ("CPU (slow, GPU off)" if AI_STATE.get("forced") else "CPU (slow)") if AI_STATE.get("fallback") else "CPU"
    return _PROV_NAME.get(p, p)


def rvm_session():
    """(session, provider label). The GPU (CUDA / DirectML) when it really works, else the CPU - never a crash."""
    if "s" in _rvm:
        return _rvm["s"], _rvm["prov"]
    ort = _import_ort()
    prov = ai_provider()
    model = rvm_model()
    try:
        so = ort.InferenceSession(model, providers=ai_providers())
        if so.get_providers()[0] != prov:
            raise RuntimeError(f"{_PROV_NAME.get(prov, prov)} did not load")
    except Exception as e:
        if prov == "CPUExecutionProvider":
            raise RuntimeError(f"The cut-out model couldn't start: {e}")
        _cpu_fallback(str(e))
        so = ort.InferenceSession(model, providers=["CPUExecutionProvider"])
    _rvm.update(s=so, prov=ai_label())
    return _rvm["s"], _rvm["prov"]


def ai_selftest_main():
    """Child process (python app.py --cutout-selftest): load the background-removal model on the CPU and push one frame through it.
    If anything here crashes, only this child dies - the editor then hides the feature instead of showing a broken button."""
    try:
        import numpy as np
        ort = _import_ort()
        so = ort.InferenceSession(rvm_model(), providers=["CPUExecutionProvider"])
        feeds = {}
        for i in so.get_inputs():
            shp = [d if isinstance(d, int) and d > 0 else 1 for d in i.shape]
            if i.name == "src" or len(shp) == 4 and shp[1] == 3:
                shp = [1, 3, 192, 192]
            feeds[i.name] = np.array([1.0], np.float32) if i.name == "downsample_ratio" else np.zeros(shp, np.float32)
        out = so.run(None, feeds)
        if not out or out[0] is None:
            raise RuntimeError("the model returned nothing")
        print("AISELFTEST ok", flush=True)
        return 0
    except Exception as e:
        print("AISELFTEST fail " + str(e).replace("\n", " ")[:300], flush=True)
        return 3


def ai_boot():
    """Once, right after the editor starts (in the background): does the video automatic cut-out work on this PC at all?
    1. the model on the CPU, in a child process   -> if that fails the feature is switched off for this run (the page hides it)
    2. the GPU, also in a child process           -> GPU when it really works, otherwise the CPU, quietly"""
    try:
        r = subprocess.run(self_cmd("--cutout-selftest"), capture_output=True, text=True, timeout=300,
                           creationflags=NO_WINDOW, cwd=BASE_DIR, env=os.environ.copy())
        line = next((l for l in (r.stdout or "").splitlines()[::-1] if l.startswith("AISELFTEST ")), "")
        if r.returncode != 0 or not line.startswith("AISELFTEST ok"):
            why = line[16:] if line.startswith("AISELFTEST fail") else f"the test stopped (exit code {r.returncode})"
            AI_STATE.update(dead=True, reason=why)
            print("  [i] background removal is switched off for this run: its self-test failed (" + why[:160] + ").", flush=True)
            print("      Everything else works. Start_Tool.bat --repair-gpu reinstalls the background-removal parts.", flush=True)
        else:
            ai_provider()                                 # GPU test (child process) -> GPU or a quiet CPU fallback
            print(f"  [ok] background removal self-test passed - running on {ai_label() or 'CPU'}", flush=True)
    except subprocess.TimeoutExpired:
        AI_STATE.update(dead=True, reason="the self-test timed out")
    except Exception as e:
        AI_STATE.update(dead=True, reason=str(e))
    try:
        import importlib.util as _iu
        AI_STATE["rembg"] = bool(_iu.find_spec("rembg"))
    except Exception:
        AI_STATE["rembg"] = False
    AI_STATE["tested"] = True


@app.get("/api/ai/status")
def api_ai_status():
    return jsonify(provider=AI_STATE.get("provider"), label=ai_label(), fallback=bool(AI_STATE.get("fallback")),
                   reason=AI_STATE.get("reason", ""), probing=bool(AI_STATE.get("probing")),
                   tested=bool(AI_STATE.get("tested")), usable=not AI_STATE.get("dead"), cpu=AI_STATE.get("provider") == "CPUExecutionProvider",
                   rembg=AI_STATE.get("rembg", True))


def rvm_run(sess, feeds):
    """One RVM step; if the GPU fails mid-run, switch to the CPU and carry on (same recurrent state)."""
    try:
        return sess, sess.run(None, feeds)
    except Exception as e:
        if AI_STATE.get("provider") == "CPUExecutionProvider":
            raise
        _cpu_fallback(f"GPU run failed: {e}")
        _rvm.clear()
        sess, _ = rvm_session()
        return sess, sess.run(None, feeds)


def _video_info(path):
    info = probe(path)
    v = next((x for x in info.get("streams", []) if x.get("codec_type") == "video"), {})
    num, _, den = (v.get("avg_frame_rate") if v.get("avg_frame_rate") not in (None, "0/0") else v.get("r_frame_rate") or "30/1").partition("/")
    fps = float(num) / float(den or 1) if float(den or 1) else 30.0
    vst = float(v.get("start_time") or 0)
    fst = float(info.get("format", {}).get("start_time") or 0)
    return int(v.get("width") or 0), int(v.get("height") or 0), (fps if 1 < fps < 241 else 30.0), max(0.0, vst - fst), \
        f"{num}/{den or 1}" if 1 < fps < 241 else "30"


# ----- Cut-out engine: pick the subject once per shot, then FOLLOW it (instead of guessing again on every frame) ---------------
# "pick" = EfficientSAM (click a thing -> its outline), "track" = Cutie (keeps the subject whole through the shot, limbs included);
# both are small ONNX files that come with Kiru (models/cutout), run on the GPU when it works, else on the CPU.
CUT_NETS = {}
CUT_LOCK = threading.RLock()
CUT_SEG = 900                                  # frames kept in memory at a time (a longer shot is carried on from its last cut-out)


def cut_model_bytes(name):
    """One of the bundled models (stored in pieces when it is big)."""
    d = next((p for p in (os.path.join(BASE_DIR, "models", "cutout"), os.path.join(getattr(sys, "_MEIPASS", "") or BASE_DIR, "models", "cutout")) if os.path.isdir(p)), None)
    fs = sorted(f for f in os.listdir(d) if f == name or f.startswith(name + ".")) if d else []
    if not fs:
        raise RuntimeError("Kiru's cut-out models are missing (the models/cutout folder). Install Kiru again, or put the folder back.")
    out = b""
    for f in fs:
        with open(os.path.join(d, f), "rb") as fh:
            out += fh.read()
    return out


def cut_ready():
    try:
        d = os.path.join(BASE_DIR, "models", "cutout")
        d = d if os.path.isdir(d) else os.path.join(getattr(sys, "_MEIPASS", "") or BASE_DIR, "models", "cutout")
        fs = os.listdir(d)
        return all(any(f.startswith(n) for f in fs) for n in ("pick_enc", "pick_dec", "track_enc", "track_read", "track_mem"))
    except OSError:
        return False


def cut_run(name, feeds):
    """One step of a cut-out model. If the graphics card fails in the middle, it carries on with the processor from the same place."""
    with CUT_LOCK:
        for go in (0, 1):
            s = CUT_NETS.get(name)
            try:
                if s is None:
                    ort = _import_ort()
                    so = ort.SessionOptions()
                    so.enable_cpu_mem_arena = False    # (give the memory back between frames)
                    so.log_severity_level = 3
                    if ai_provider() == "DmlExecutionProvider":
                        so.enable_mem_pattern = False
                        so.execution_mode = ort.ExecutionMode.ORT_SEQUENTIAL
                    s = CUT_NETS[name] = ort.InferenceSession(cut_model_bytes(name + ".onnx"), so, providers=ai_providers())
                CUT_NETS["_used"] = time.time()
                return s.run(None, feeds)
            except Exception as e:
                if go or AI_STATE.get("provider") == "CPUExecutionProvider":
                    raise
                _cpu_fallback(f"cut-out step failed on the GPU: {e}")
                CUT_NETS.clear()


def cut_track_size(w, h):
    k = min(480 / min(w, h), 960 / max(w, h))
    return max(64, int(round(w * k / 16)) * 16), max(64, int(round(h * k / 16)) * 16)


class CutTracker:
    """Follows one subject: remembers how it looked on the frames it was given and on a few recent ones."""

    def __init__(self):
        self.perm, self.mem, self.obj, self.sens, self.last, self.t, self.lm = [], [], None, None, None, 0, 0

    def step(self, rgb, mask=None, learn_only=False):
        import numpy as np
        x = rgb.transpose(2, 0, 1)[None].astype(np.float32) / 255
        f16, f8, f4, pix, key, shr, sel = cut_run("track_enc", {"image": x})
        h, w = key.shape[2:]
        if self.sens is None:
            self.sens = np.zeros((1, 1, 256, h, w), np.float32)
        self.t += 1
        if mask is None:
            m = self.perm + self.mem
            sens, self.last = cut_run("track_read", {"f8": f8, "f4": f4, "pix": pix, "key": key, "sel": sel, "mk": np.concatenate([q[0] for q in m], 2),
                                                     "ms": np.concatenate([q[1] for q in m], 2), "mv": np.concatenate([q[2] for q in m], 2),
                                                     "obj": self.obj, "sensory": self.sens, "last": self.last})
            if self.t - self.lm < 5:
                self.sens = sens
        else:
            self.last = np.clip(mask, 0, 1).astype(np.float32)[None, None]
        if mask is not None or self.t - self.lm >= 5:
            mv, sens, ob = cut_run("track_mem", {"image": x, "pix": pix, "sensory": self.sens, "mask": self.last})
            self.sens = sens
            self.obj = ob if self.obj is None else self.obj + ob
            e = (key.reshape(1, 64, -1), shr.reshape(1, 1, -1), mv)
            if mask is not None:
                self.perm = (self.perm + [e])[-6:]
            else:
                self.mem = (self.mem + [e])[-4:]
            self.lm = self.t
        return self.last[0, 0]


def cut_edges(rgb, m):
    """A soft, small mask -> the size of rgb with its edge moved onto the picture's own edge (a guided filter; solid inside / outside stay)."""
    import cv2
    import numpy as np
    h, w = rgb.shape[:2]
    p = cv2.resize(m.astype(np.float32), (w, h), interpolation=cv2.INTER_LINEAR)
    g = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY).astype(np.float32) / 255
    r = max(2, int(max(w, h) / 220))
    box = lambda x: cv2.boxFilter(x, -1, (2 * r + 1, 2 * r + 1))
    mi, mp = box(g), box(p)
    a = (box(g * p) - mi * mp) / (box(g * g) - mi * mi + 1e-4)
    q = np.clip((np.clip(box(a) * g + box(mp - a * mi), 0, 1) - 0.08) / 0.84, 0, 1)
    band = cv2.dilate(((p > 0.04) & (p < 0.96)).astype(np.uint8), np.ones((2 * r + 1, 2 * r + 1), np.uint8)) > 0
    q = np.where(band, q, (p > 0.5).astype(np.float32))
    return (q * 255 + 0.5).astype(np.uint8)


def cut_people(rgb):
    """The people model on one frame -> 0..1."""
    import numpy as np
    h, w = rgb.shape[:2]
    x = rgb.transpose(2, 0, 1)[None].astype(np.float32) / 255
    rec = [np.zeros((1, 1, 1, 1), np.float32)] * 4
    ds = np.array([min(1.0, 384 / min(h, w))], np.float32)
    sess, _ = rvm_session()
    for _ in range(3):
        sess, (_f, pha, *rec) = rvm_run(sess, {"src": x, "r1i": rec[0], "r2i": rec[1], "r3i": rec[2], "r4i": rec[3], "downsample_ratio": ds})
    return pha[0, 0]


def cut_pick(rgb, model):
    """The subject of ONE frame, found automatically: (mask 0..1 at the size of rgb, how sure it is 0..1)."""
    import cv2
    import numpy as np
    from PIL import Image
    a = b = None
    if model in ("people", "auto"):
        try:
            a = cut_people(rgb)
        except Exception:
            a = None
    if model in ("any", "auto") or a is None:
        with _REMBG["lock"]:
            b = np.asarray(_still_mask(Image.fromarray(rgb)), np.float32) / 255
    if a is None or b is None:
        m = b if a is None else a
    else:
        fa, fb = float((a > 0.5).mean()), float((b > 0.5).mean())
        m = b.copy()
        n, lab = cv2.connectedComponents((a > 0.5).astype(np.uint8))
        hit = 0
        for k in range(1, n):                          # a person the picture model saw only a part of is taken whole; bystanders it left out stay out
            z = lab == k
            if z.sum() > 0.002 * z.size and float((b[z] > 0.5).mean()) > 0.25:
                m[z] = np.maximum(m[z], a[z])
                hit += 1
        if not hit and fa > 0.02 and fa > 0.5 * fb:
            m = a
    big = float((m > 0.5).mean())
    if big < 0.003:
        return m, 0.0
    sure = 1 - float((4 * m * (1 - m))[m > 0.05].mean())
    return m, max(0.0, sure) * (1 if big < 0.93 else 0.3) * min(1.0, big / 0.02)


def cut_check(rgb, m):
    """The click model looks at the automatic guess again: parts it missed (a sleeve, a shirt in another colour) are added, hair-thin scraps
    (a line on the floor) go. Nothing thick is ever taken away: a lost hand is worse than a bit too much."""
    import cv2
    import numpy as np
    n, lab, st, _ = cv2.connectedComponentsWithStats((m > 0.5).astype(np.uint8))
    out = m.copy()
    for q in sorted(range(1, n), key=lambda q: -st[q, 4])[:3]:
        z = lab == q
        ar = int(z.sum())
        if ar < 0.004 * z.size:
            continue
        d = cv2.distanceTransform(np.pad(z.astype(np.uint8), 1), cv2.DIST_L2, 5)[1:-1, 1:-1]
        dd, pts = d.copy(), []
        for _ in range(6):                             # points well inside it, spread out
            y, x = np.unravel_index(int(dd.argmax()), dd.shape)
            if dd[y, x] < max(3, 0.25 * d.max()):
                break
            pts.append((float(x), float(y), 1))
            cv2.circle(dd, (int(x), int(y)), int(max(4, d[y, x] * 1.6)), 0, -1)
        best = None
        for p in ((pts, pts[:3], pts[:1]) if len(pts) > 3 else (pts, pts[:1]) if len(pts) > 1 else (pts,)):
            for a, iou, t in cut_click(rgb, p) if p else ():
                t = t.astype(bool)
                i = int((t & z).sum())
                j = i / (ar + a - i)
                if iou > 0.82 and j > 0.5 and i / ar > 0.72 and a < 2.3 * ar and (best is None or j + 0.35 * iou > best[0]):
                    best = (j + 0.35 * iou, t)
        if best is None:
            continue
        t, r = best[1], max(1, int(max(rgb.shape) / 260))
        lost = (z & ~t).astype(np.uint8)
        thick = cv2.morphologyEx(lost, cv2.MORPH_OPEN, np.ones((2 * r + 1, 2 * r + 1), np.uint8))
        thick = cv2.dilate(thick, np.ones((2 * r + 3, 2 * r + 3), np.uint8)) & lost
        out[(lost > 0) & (thick == 0)] = 0
        out[t] = 1
    return out


class CutFrames:
    """The frames of a clip, read once, shot by shot: [(first frame number, [jpeg, ...], starts a new shot)]"""

    def __init__(self, src, w, h, st):
        self.w, self.h, self.st, self.n, self.end, self.held, self.prev, self.avg = w, h, st, 0, False, None, None, 6.0
        self.p = subprocess.Popen(["ffmpeg", "-v", "error", "-i", src, "-map", "0:v:0", "-vf", f"scale={w}:{h}:flags=bilinear", "-fps_mode", "passthrough",
                                   "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, creationflags=NO_WINDOW)
        st["proc"] = self.p

    def _one(self):
        import cv2
        import numpy as np
        fb = self.w * self.h * 3
        buf = self.p.stdout.read(fb)
        if len(buf) < fb:
            self.end = True
            return None
        fr = np.frombuffer(buf, np.uint8).reshape(self.h, self.w, 3)
        s = cv2.resize(fr, (48, 27), interpolation=cv2.INTER_AREA).astype(np.int16)
        d = 99.0 if self.prev is None else float(np.abs(s - self.prev).mean())
        cut = self.prev is None or (d > 24 and d > 3 * self.avg + 8)
        if not cut and d > 0.3:
            self.avg = 0.8 * self.avg + 0.2 * d
        same = self.prev is not None and d < 0.05 and int(np.abs(s - self.prev).max()) <= 1
        self.prev = s
        ok, j = cv2.imencode(".jpg", cv2.cvtColor(fr, cv2.COLOR_RGB2BGR), [cv2.IMWRITE_JPEG_QUALITY, 94])
        return j, cut, same

    def shots(self):
        cur, f0, new = [], 0, True
        while True:
            q = None if self.st.get("cancel") else self._one()
            if q is None or (cur and (q[1] or len(cur) >= CUT_SEG)):
                if cur:
                    yield f0, cur, new
                if q is None:
                    return
                f0, cur, new = self.n, [], q[1]
            cur.append((q[0], q[2]))
            self.n += 1


def cut_clip(c, src, w, h, model, keys, write, st, total, prev=None):
    """The cut-out of every frame, in order -> write(bytes w x h, frame number). keys: {frame: mask 0..1} drawn by the user.
    Every shot: the user's marks if it has any, else the subject Kiru finds; followed forwards and backwards from there."""
    import cv2
    import numpy as np
    tw, th = cut_track_size(w, h)
    done = peak = 0
    carry, chain, sigs = None, "", {}
    old = cv2.VideoCapture(prev["path"]) if prev and prev.get("wh") == [w, h] and os.path.isfile(prev["path"]) else None
    st["sigs"] = sigs
    for f0, js, new in CutFrames(src, w, h, st).shots():
        n = len(js)
        chain = ("" if new else chain + "|") + ";".join(f"{k}:{hashlib.md5(keys[k].tobytes()).hexdigest()[:10]}" for k in sorted(keys) if f0 <= k < f0 + n)
        sigs[f0] = [n, chain]
        if old is not None:
            got, same = [], prev["sigs"].get(f0) == [n, chain]
            for k in range(n):
                ok, fr = old.read()
                if not ok:
                    same = False
                    break
                if same:
                    got.append(fr[:, :, 0])
            if same and len(got) == n:                 # (nothing changed in this shot)
                for k, a in enumerate(got):
                    peak = max(peak, int(a.max()))
                    write(np.ascontiguousarray(a).tobytes(), f0 + k)
                done += n
                carry = cv2.resize(got[-1], (tw, th), interpolation=cv2.INTER_AREA).astype(np.float32) / 255
                st["pct"] = min(99, int(100 * done / max(1, total)))
                continue
            got = None
        full = lambda k: cv2.cvtColor(cv2.imdecode(js[k][0], 1), cv2.COLOR_BGR2RGB)
        small = lambda k: cv2.resize(full(k), (tw, th), interpolation=cv2.INTER_AREA)
        fit = lambda m: cv2.resize(m.astype(np.float32), (tw, th), interpolation=cv2.INTER_AREA)
        mine = {k - f0: fit(m) for k, m in keys.items() if f0 <= k < f0 + n}
        if not new and carry is not None and not mine:
            seeds = {0: carry}                         # (a very long shot goes on from where the last piece ended)
        elif mine:
            seeds = mine
        else:
            st["stage"] = "Finding the subject"
            cand = sorted({min(n - 1, int(n * q)) for q in ((0.5,) if n < 10 else (0.12, 0.5, 0.88))})
            got = []
            for k in cand:
                if st.get("cancel"):
                    return done, peak
                fr_ = full(k)
                m, sure = cut_pick(fr_, model)
                if sure > 0.12:
                    try:
                        m = cut_check(fr_, m)
                    except Exception as e:
                        log.info("cut-out: second look skipped (%s)", e)
                got.append((sure, k, fit(m)))
            best = max(got, key=lambda q: q[0])
            seeds = {best[1]: best[2]} if best[0] > 0.12 else {}
            others = [q for q in got if q is not best and q[0] > 0.45]
        st["stage"] = "Following the subject"
        res = [None] * n

        def follow(seeds):
            ks = sorted(seeds)
            out = [None] * n

            def run(order, start, tr, store, w_of=None):
                tr.step(small(start), seeds[start])
                prev = seeds[start]
                for k in order:
                    if st.get("cancel"):
                        return
                    nxt = k + 1 if order.step < 0 else k
                    if not js[nxt][1]:                 # (the same drawing held for another frame: the same cut-out)
                        prev = tr.step(small(k))
                    store(k, prev)
                    st["pct"] = min(99, int(100 * (done + sum(q is not None for q in out)) / max(1, total)))
            for a, k0 in enumerate(ks):
                out[k0] = seeds[k0]

            def tracker(near):
                tr = CutTracker()                      # it knows the subject from every mark of this shot, the nearest one last
                for k in sorted(ks, key=lambda q: -abs(q - near))[-5:]:
                    if k != near:
                        tr.step(small(k), seeds[k])
                tr.sens = None
                return tr
            if ks[0] > 0:
                run(range(ks[0] - 1, -1, -1), ks[0], tracker(ks[0]), lambda k, m: out.__setitem__(k, m))
            for a, k0 in enumerate(ks):
                k1 = ks[a + 1] if a + 1 < len(ks) else n
                run(range(k0 + 1, k1), k0, tracker(k0), lambda k, m: out.__setitem__(k, m))
                if k1 < n and k1 - k0 > 1:             # between two marks: also from the next one backwards, melted together
                    def mix(k, m, k0=k0, k1=k1):
                        q = (k - k0) / (k1 - k0)
                        out[k] = out[k] * (1 - q) + m * q if out[k] is not None else m
                    run(range(k1 - 1, k0, -1), k1, tracker(k1), mix)
            return out
        if seeds:
            res = follow(seeds)
            if not mine and new:                       # someone else came in, or it was lost: the other look at this shot joins in
                add = {k: m for s_, k, m in others if res[k] is not None and float((m > 0.5).sum()) > 0 and float(((m > 0.5) & (res[k] > 0.5)).sum()) < 0.35 * float((m > 0.5).sum())}
                if add and not st.get("cancel"):
                    for k, m in add.items():
                        seeds[k] = np.maximum(m, res[k])
                    res = follow(seeds)
        if st.get("cancel"):
            return done, peak
        last = None
        for k in range(n):
            if js[k][1] and last is not None and k not in seeds:
                a = last
            else:
                a = cut_edges(full(k), res[k]) if res[k] is not None else np.zeros((h, w), np.uint8)
            last = a
            peak = max(peak, int(a.max()))
            write(a.tobytes(), f0 + k)
            done += 1
        carry = res[-1]
        st["pct"] = min(99, int(100 * done / max(1, total)))
    return done, peak


def cut_click(rgb, pts):
    """What is under the click(s) -> three outlines, from the smallest part to the whole thing. pts = [(x, y, 1 keep / 0 not this)] in px of rgb."""
    import cv2
    import numpy as np
    sig = hashlib.md5(rgb.tobytes()).hexdigest()
    with CUT_LOCK:
        hit = CUT_NETS.get("_emb")
        if not hit or hit[0] != sig:
            CUT_NETS["_emb"] = hit = (sig, cut_run("pick_enc", {"batched_images": rgb.transpose(2, 0, 1)[None].astype(np.float32) / 255})[0])
        out = cut_run("pick_dec", {"image_embeddings": hit[1], "batched_point_coords": np.array([[[[x, y] for x, y, _ in pts]]], np.float32),
                                   "batched_point_labels": np.array([[[float(k) for _, _, k in pts]]], np.float32), "orig_im_size": np.array(rgb.shape[:2], np.int64)})
    m, iou = out[0][0, 0], out[1][0, 0]
    res = []
    for k in range(m.shape[0]):
        b = (m[k] > 0).astype(np.uint8)
        nb, lab, stat, _ = cv2.connectedComponentsWithStats(b)     # only the piece that was clicked, without crumbs, with its holes closed
        good = {int(lab[min(rgb.shape[0] - 1, max(0, int(y))), min(rgb.shape[1] - 1, max(0, int(x)))]) for x, y, q in pts if q} - {0}
        b = np.isin(lab, list(good)).astype(np.uint8) if good else b * 0
        inv, lab2, st2, _ = cv2.connectedComponentsWithStats(1 - b)
        for q in range(1, inv):
            if st2[q, 4] < 0.0015 * b.size:
                b[lab2 == q] = 1
        res.append((int(b.sum()), float(iou[k]), b))
    res = sorted((r for r in res if r[0] > 12), key=lambda r: r[0])
    return res


def cut_marks(c):
    """The user's marks on a clip as {frame number: mask 0..1}."""
    import base64
    import cv2
    import numpy as np
    out, fps = {}, (_video_info(c["path"])[2] or 30)
    for m in c.get("marks") or []:
        try:
            im = cv2.imdecode(np.frombuffer(base64.b64decode(m["m"].split(",", 1)[1]), np.uint8), cv2.IMREAD_UNCHANGED)
            if im is None:
                continue
            a = im if im.ndim == 2 else im[:, :, 3] if im.shape[2] == 4 else im[:, :, 0]
            out[max(0, int(float(m["t"]) * fps + 0.01))] = a.astype(np.float32) / 255
        except (KeyError, ValueError, TypeError, IndexError):
            continue
    return out


def cut_matte(c, src, pw, ph, rate, fps, model, out, st):
    """The whole cut-out of a clip into a lossless grey video -> number of frames."""
    keys = cut_marks(c)
    st.update(stage="Loading the cut-out models", pct=0)
    enc = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "gray", "-s", f"{pw}x{ph}", "-r", rate, "-i", "-",
                            "-c:v", "ffv1", "-level", "3", "-g", "1", "-pix_fmt", "gray", out], stdin=subprocess.PIPE, stderr=subprocess.DEVNULL, creationflags=NO_WINDOW)
    st["proc2"] = enc
    total = max(1, int(round((c.get("duration") or 1) * fps)))
    try:
        n, peak = cut_clip(c, src, pw, ph, model, keys, lambda b, k: enc.stdin.write(b), st, total, c.get("matte_prev"))
    finally:
        p = st.get("proc")
        if p and p.poll() is None:
            p.kill()
        if p:
            p.wait()
            p.stdout.close()
        try:
            enc.stdin.close()
        except OSError:
            pass
        enc.wait()
        st["provider"] = ai_label()
    if st.get("cancel"):
        return n
    if enc.returncode != 0 or n == 0:
        raise RuntimeError("Couldn't write the cut-out of this clip.")
    if peak < 40 and not keys:
        raise RuntimeError("Kiru found nothing to keep in this clip, so nothing was removed. Press Fix the cut-out and click what should stay.")
    st.update(used="marks" if keys else "track", wh=[pw, ph])
    return n


def gif_matte(c, src, pw, ph, rate, out, st):
    """A GIF's cut-out, frame for frame with the clip Kiru plays (30 fps, same size):
    - a GIF with see-through pixels: exactly its own transparency (a sticker stays a sticker)
    - else the picture model (the one Select Subject uses: it finds drawn characters and objects, not only people), run once per
      distinct frame (a GIF repeats frames when it is played at 30 fps)
    Never empty: if no subject is found at all, it says so instead of cutting the GIF away."""
    import numpy as np
    import hashlib
    gif = c.get("gif")
    even = "scale='trunc(min(3840,iw)/2)*2':-2:flags=lanczos,setsar=1,fps=30"
    enc = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "gray", "-s", f"{pw}x{ph}", "-r", rate, "-i", "-",
                            "-c:v", "libx264", "-preset", "veryfast", "-crf", "8", "-pix_fmt", "yuv420p", "-g", "30", out],
                           stdin=subprocess.PIPE, stderr=subprocess.DEVNULL, creationflags=NO_WINDOW)
    own = bool(gif and os.path.exists(gif) and c.get("gif_alpha"))
    if c.get("kind") == "photo":                        # a picture: the picture model once (sharp edges), the same cut-out on every frame
        from PIL import Image
        st.update(stage="Finding the subject", pct=1)
        img_p = c.get("image") if c.get("image") and os.path.exists(c.get("image")) else None
        if img_p:
            with Image.open(img_p) as im0:
                im0 = im0.convert("RGBA")
                if im0.getchannel("A").getextrema()[0] < 200:          # a PNG that is already cut out: its own transparency
                    fm = np.asarray(im0.getchannel("A").resize((pw, ph), Image.BILINEAR), np.uint8)
                else:
                    with _REMBG["lock"]:
                        fm = np.asarray(_still_mask(im0.convert("RGB").resize((pw, ph), Image.LANCZOS)), np.uint8)
        else:
            r = subprocess.run(["ffmpeg", "-v", "error", "-i", src, "-frames:v", "1", "-vf", f"scale={pw}:{ph}", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"],
                               capture_output=True, timeout=60, creationflags=NO_WINDOW)
            with _REMBG["lock"]:
                fm = np.asarray(_still_mask(Image.fromarray(np.frombuffer(r.stdout, np.uint8).reshape(ph, pw, 3))), np.uint8)
        fm = fm.reshape(-1)
        st.update(stage="Writing the matte", pct=10)
        total = max(1, int(round((c.get("duration") or 1) * 30)))
        try:
            for i in range(total):
                enc.stdin.write(fm.tobytes())
                st["pct"] = 10 + min(89, int((i + 1) / total * 89))
        finally:
            enc.stdin.close()
            enc.wait()
        if enc.returncode != 0:
            raise RuntimeError("Couldn't write the cut-out of this picture.")
        if int(fm.max()) < 40:
            _rm(out)
            raise RuntimeError("Kiru found nothing to keep in this picture, so nothing was removed.")
        return total
    if own:
        st["stage"] = "Using the GIF's own transparency"
        dec = subprocess.Popen(["ffmpeg", "-v", "error", "-i", gif, "-vf", f"format=rgba,alphaextract,{GIF_SMOOTH},{even},scale={pw}:{ph}:flags=bilinear,format=gray",
                                "-f", "rawvideo", "-pix_fmt", "gray", "-"], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, creationflags=NO_WINDOW)
        fb = pw * ph
    else:
        st["stage"] = "Finding the subject in every frame"
        dec = subprocess.Popen(["ffmpeg", "-v", "error", "-i", src, "-map", "0:v:0", "-vf", f"scale={pw}:{ph}:flags=bilinear",
                                "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, creationflags=NO_WINDOW)
        fb = pw * ph * 3
    st.update(proc=dec, proc2=enc)
    total = max(1, int(round((c.get("duration") or 1) * 30)))
    n, peak, seen = 0, 0, {}
    try:
        while True:
            buf = dec.stdout.read(fb)
            if len(buf) < fb or st.get("cancel"):
                break
            if own:
                fm = np.frombuffer(buf, np.uint8)
            else:
                h = hashlib.md5(buf).hexdigest()
                fm = seen.get(h)
                if fm is None:
                    from PIL import Image
                    img = Image.fromarray(np.frombuffer(buf, np.uint8).reshape(ph, pw, 3))
                    with _REMBG["lock"]:
                        fm = np.asarray(_still_mask(img), np.uint8).reshape(-1)
                    if len(seen) < 2000:
                        seen[h] = fm
            peak = max(peak, int(fm.max()))
            enc.stdin.write(fm.tobytes())
            n += 1
            st["pct"] = min(99, int(n / total * 100))
    finally:
        try:
            enc.stdin.close()
        except OSError:
            pass
        enc.wait()
        dec.kill()
    if st.get("cancel"):
        return n
    if enc.returncode != 0 or n == 0:
        raise RuntimeError("Couldn't write the cut-out of this GIF.")
    if peak < 40:
        _rm(out)
        raise RuntimeError("Kiru found nothing to keep in this GIF, so nothing was removed. Try Green Screen (Effects) for a plain-coloured background.")
    return n


def matte_browser_copy(cid, path, key="base"):
    """Make a browser-decodable preview stream from the lossless matte cache."""
    out = os.path.join(UPLOAD_DIR, f"{cid}_matte_preview_{key}.mp4")
    r = subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", path, "-map", "0:v:0", "-an",
                        "-fps_mode", "passthrough", "-c:v", "libx264", "-preset", "ultrafast",
                        "-crf", "8", "-pix_fmt", "yuv420p", "-g", "30", "-movflags", "+faststart", out],
                       capture_output=True, timeout=600, creationflags=NO_WINDOW)
    if r.returncode or not os.path.isfile(out):
        _rm(out)
        raise RuntimeError("The background-removal matte was created, but its browser preview could not be prepared: " +
                           (r.stderr or b"").decode("utf-8", "replace")[-400:])
    return out


def _auto_matte_model(src, pw, ph, dur, ds):
    """Auto: 'people' when the video model (RVM, made for real people) finds about as much as the picture model does on a few
    frames, else 'any' (a drawn / anime character, an object, a logo: the picture model on every distinct frame)."""
    import numpy as np
    from PIL import Image
    a_rvm = a_pic = 0.0
    try:
        sess, _prov = rvm_session()
    except Exception:
        return "any"
    for q in (0.15, 0.4, 0.65, 0.9):
        r = subprocess.run(["ffmpeg", "-v", "error", "-ss", f"{max(0.0, dur * q):.3f}", "-i", src, "-frames:v", "1", "-vf", f"scale={pw}:{ph}",
                            "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], capture_output=True, timeout=60, creationflags=NO_WINDOW)
        if len(r.stdout) < pw * ph * 3:
            continue
        fr = np.frombuffer(r.stdout[:pw * ph * 3], np.uint8).reshape(ph, pw, 3)
        try:
            x = fr.transpose(2, 0, 1)[None].astype(np.float32) / 255
            z = [np.zeros((1, 1, 1, 1), np.float32)] * 4
            sess, (_fgr, pha, *_rec) = rvm_run(sess, {"src": x, "r1i": z[0], "r2i": z[1], "r3i": z[2], "r4i": z[3], "downsample_ratio": ds})
            a_rvm += float((pha[0, 0] > 0.5).mean())
        except Exception:
            pass
        try:
            with _REMBG["lock"]:
                a_pic += float((np.asarray(_still_mask(Image.fromarray(fr)), np.uint8) > 128).mean())
        except Exception:
            return "people"
    log.info("background removal, auto: people model %.3f, picture model %.3f", a_rvm, a_pic)
    return "people" if a_rvm > 0.02 and a_rvm >= 0.6 * a_pic else "any"


def make_matte(cid):
    """The raw matte (white = the person / subject) for the whole clip, at its own frame rate."""
    import numpy as np
    c = CLIPS.get(cid)
    st = c["matte"]
    dec = enc = None
    try:
        while not MATTE_SEM.acquire(timeout=0.3):          # (one cut-out at a time)
            if st.get("cancel") or cid not in CLIPS:
                return
            st["stage"] = "Waiting for another cut-out to finish"
        try:
            if st.get("cancel") or cid not in CLIPS or st.get("status") != "processing":
                return
            st["stage"] = "Starting"
            src = c["path"]
            w, h, fps, vd, rate = _video_info(src)
            if not w or not h:
                raise RuntimeError("This clip has no picture.")
            k = min(1.0, 1280 / max(w, h))
            pw, ph = max(2, int(round(w * k / 2)) * 2), max(2, int(round(h * k / 2)) * 2)
            ds = np.array([min(1.0, 384 / min(pw, ph))], np.float32)
            out = os.path.join(UPLOAD_DIR, f"{cid}_matte_{uuid.uuid4().hex[:6]}.mkv")
            model = c.get("matte_model", "auto")
            if cut_ready() and (c.get("marks") or not (c.get("alpha_video") or c.get("kind") == "photo" or (c.get("kind") == "gif" and c.get("gif_alpha")))):
                try:
                    n = cut_matte(c, src, pw, ph, rate, fps, model, out, st)
                    if st.get("cancel") or cid not in CLIPS:
                        _rm(out)
                        st["status"] = "cancelled"
                        return
                    preview = matte_browser_copy(cid, out, "base" + (c.get("marks_sig") or ""))
                    st.update(status="ready", path=out, preview_path=preview, pct=100, vd=vd, w=pw, h=ph, frames=n, stage="Done")
                    return
                except Exception as e:                     # (marks need these models; without marks the older way still does it)
                    if st.get("cancel") or c.get("marks") or "nothing to keep" in str(e):
                        raise
                    log.info("cut-out: following the subject failed (%s), using the frame by frame models", e)
                    _rm(out)
                    out = os.path.join(UPLOAD_DIR, f"{cid}_matte_{uuid.uuid4().hex[:6]}.mkv")
            if c.get("alpha_video"):                       # its own transparency is the cut-out, exactly
                st.update(stage="Reading the clip's own transparency", pct=5)
                dec_ = ["-c:v", "libvpx-vp9"] if c.get("codec") == "vp9" else ["-c:v", "libvpx"] if c.get("codec") == "vp8" else []
                r_ = subprocess.run(["ffmpeg", "-v", "error", "-y", *dec_, "-i", src, "-map", "0:v:0", "-vf", f"alphaextract,scale={pw}:{ph}:flags=bilinear,format=gray",
                                     "-fps_mode", "passthrough", "-c:v", "libx264", "-preset", "veryfast", "-crf", "8", "-pix_fmt", "yuv420p", "-g", "30", out],
                                    capture_output=True, text=True, creationflags=NO_WINDOW)
                if r_.returncode != 0 or not os.path.exists(out):
                    raise RuntimeError("Could not read the clip's transparency: " + (r_.stderr or "")[-200:])
                preview = matte_browser_copy(cid, out)
                st.update(status="ready", path=out, preview_path=preview, pct=100, vd=vd, w=pw, h=ph, frames=int(round((c.get("duration") or 1) * (c.get("fps") or 30))), stage="Done", used="own")
                return
            if c.get("kind") not in ("gif", "photo") and model == "auto":
                st.update(stage="Looking at the clip: a person, or something else?", pct=0)
                model = _auto_matte_model(src, pw, ph, c.get("duration") or 1, ds)
            if c.get("kind") not in ("gif", "photo"):
                st["used"] = model
            if c.get("kind") in ("gif", "photo") or model == "any":
                n = gif_matte(c, src, pw, ph, rate, out, st)
                if st.get("cancel") or cid not in CLIPS:
                    _rm(out)
                    st["status"] = "cancelled"
                    return
                preview = matte_browser_copy(cid, out)
                st.update(status="ready", path=out, preview_path=preview, pct=100, vd=vd, w=pw, h=ph, frames=n, stage="Done",
                          provider=ai_label() or st.get("provider"))          # (which processor made it: shown in the panel, like the video model's)
                return
            # Stills and GIFs use Kiru's existing image/GIF mask pipeline above;
            # loading the recurrent video model first only delayed those jobs and
            # left their progress reporting at 0 while CUDA initialized.
            st.update(stage="Loading the video cut-out model", pct=0)
            sess, prov = rvm_session()
            st["provider"] = prov
            dec = subprocess.Popen(["ffmpeg", "-v", "error", "-i", src, "-map", "0:v:0", "-vf", f"scale={pw}:{ph}:flags=bilinear",
                                    "-fps_mode", "passthrough", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"],
                                    stdout=subprocess.PIPE, stderr=subprocess.PIPE, creationflags=NO_WINDOW)
            enc = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "gray", "-s", f"{pw}x{ph}", "-r", rate, "-i", "-",
                                     "-c:v", "ffv1", "-level", "3", "-pix_fmt", "gray", out],
                                    stdin=subprocess.PIPE, stderr=subprocess.PIPE, creationflags=NO_WINDOW)
            st.update(proc=dec, proc2=enc, stage="Finding the subject")
            total = max(1, int(round((c.get("duration") or 1) * fps)))
            rec = [np.zeros((1, 1, 1, 1), np.float32)] * 4
            n, peak = 0, 0
            fb = pw * ph * 3
            while True:
                buf = dec.stdout.read(fb)
                if len(buf) < fb or st.get("cancel"):
                    break
                x = np.frombuffer(buf, np.uint8).reshape(ph, pw, 3).transpose(2, 0, 1)[None].astype(np.float32) / 255
                sess, (_, pha, *rec) = rvm_run(sess, {"src": x, "r1i": rec[0], "r2i": rec[1], "r3i": rec[2], "r4i": rec[3], "downsample_ratio": ds})
                st["provider"] = ai_label()
                fm = (pha[0, 0] * 255 + 0.5).clip(0, 255).astype(np.uint8)
                peak = max(peak, int(fm.max()))
                enc.stdin.write(fm.tobytes())
                n += 1
                st["pct"] = min(99, int(n / total * 100))
            enc.stdin.close()
            enc.wait()
            dec.wait()
            enc_error = (enc.stderr.read() if enc.stderr else b"").decode("utf-8", "replace").strip()
            dec_error = (dec.stderr.read() if dec.stderr else b"").decode("utf-8", "replace").strip()
            if st.get("cancel") or cid not in CLIPS:
                _rm(out)
                st["status"] = "cancelled"
                return
            if dec.returncode != 0:
                raise RuntimeError("Couldn't decode the source video for background removal: " + dec_error[-400:])
            if enc.returncode != 0 or n == 0:
                raise RuntimeError("Couldn't write the lossless matte: " + enc_error[-400:])
            if peak < 40:                                  # nothing found in any frame: never cut the whole clip away
                _rm(out)
                raise RuntimeError("Kiru found no person in this clip, so nothing was removed. Set Find to Any subject (drawn and anime "
                                   "characters, objects, logos) or Auto.")
            preview = matte_browser_copy(cid, out)
            st.update(status="ready", path=out, preview_path=preview, pct=100, vd=vd, w=pw, h=ph, frames=n, stage="Done")
        finally:
            MATTE_SEM.release()
    except Exception as e:
        if "out" in locals():
            _rm(out)
        st.update(status="error", error=str(e))
    finally:
        # Always reap both FFmpeg children and close every pipe. A failed
        # encoder used to leave the decoder running and keep source files locked.
        for proc in (enc, dec):
            if not proc:
                continue
            try:
                if proc.stdin and not proc.stdin.closed:
                    proc.stdin.close()
            except OSError:
                pass
            if proc.poll() is None:
                proc.kill()
            try:
                proc.wait(timeout=5)
            except Exception:
                pass
            for stream in (proc.stdin, proc.stdout, proc.stderr):
                try:
                    if stream and not stream.closed:
                        stream.close()
                except OSError:
                    pass
        st.pop("proc", None)
        st.pop("proc2", None)


MATTE_MODELS = ("auto", "people", "any")


def matte_key(expand, clean, model="auto", sig=""):
    return f"e{int(expand)}c{int(clean)}{ {'people': 'p', 'any': 's'}.get(model, 'a') }{sig or ''}"


def refine_matte(cid, expand, clean):
    """Expand (+) / Contract (-) and Edge clean (open + close) with OpenCV; cached per setting."""
    import numpy as np
    import cv2
    c = CLIPS[cid]
    m = c["matte"]
    key = matte_key(expand, clean, c.get("matte_model", "auto"), c.get("marks_sig"))
    ref = c.setdefault("mref", {})
    if key.startswith("e0c0"):
        ref[key] = {"status": "ready", "path": m["path"], "preview_path": m.get("preview_path")}
        return
    st = ref[key]
    cap = enc = None
    try:
        out = os.path.join(UPLOAD_DIR, f"{cid}_matte_{key}.mkv")
        w, h, fps, _, rate = _video_info(m["path"])
        k = w / max(1, c.get("width") or w)                        # settings are in clip pixels; the matte may be smaller
        cap = cv2.VideoCapture(m["path"])
        if not cap.isOpened():
            raise RuntimeError("Couldn't read the cached matte for edge refinement.")
        enc = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "gray", "-s", f"{w}x{h}", "-r", rate, "-i", "-",
                                "-c:v", "ffv1", "-level", "3", "-pix_fmt", "gray", out],
                               stdin=subprocess.PIPE, stderr=subprocess.PIPE, creationflags=NO_WINDOW)
        ker = lambda r: cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r + 1, 2 * r + 1))
        rc = max(1, round(clean * k)) if clean else 0
        re_ = max(1, round(abs(expand) * k)) if expand else 0
        n, tot = 0, max(1, m.get("frames") or 1)
        while True:
            ok, fr = cap.read()
            if not ok:
                break
            g = fr[:, :, 0]
            if rc:
                g = cv2.morphologyEx(g, cv2.MORPH_OPEN, ker(rc))
                g = cv2.morphologyEx(g, cv2.MORPH_CLOSE, ker(rc))
            if re_:
                g = (cv2.dilate if expand > 0 else cv2.erode)(g, ker(re_))
            enc.stdin.write(np.ascontiguousarray(g).tobytes())
            n += 1
            st["pct"] = min(99, int(n / tot * 100))
        cap.release()
        enc.stdin.close()
        enc.wait()
        if enc.returncode != 0 or not n:
            detail = (enc.stderr.read() if enc.stderr else b"").decode("utf-8", "replace").strip()
            raise RuntimeError("Couldn't refine the matte." + (" " + detail[-400:] if detail else ""))
        preview = matte_browser_copy(cid, out, key)
        st.update(status="ready", path=out, preview_path=preview, pct=100)
    except Exception as e:
        if "out" in locals():
            _rm(out)
        st.update(status="error", error=str(e))
    finally:
        if cap:
            cap.release()
        if enc:
            try:
                if enc.stdin and not enc.stdin.closed:
                    enc.stdin.close()
            except OSError:
                pass
            if enc.poll() is None:
                enc.kill()
            try:
                enc.wait(timeout=5)
            except Exception:
                pass
            for stream in (enc.stdin, enc.stdout, enc.stderr):
                try:
                    if stream and not stream.closed:
                        stream.close()
                except OSError:
                    pass


def matte_job(cid, expand, clean):
    c = CLIPS.get(cid)
    if not c:
        return
    if c["matte"].get("status") == "processing" and "path" not in c["matte"]:
        make_matte(cid)
    if c["matte"].get("status") == "ready" and cid in CLIPS:
        refine_matte(cid, expand, clean)


def matte_state(cid, expand=0, clean=0, start=True, model="auto"):
    """Where the matte for this clip + refinement is: {status, pct, stage, url, provider, error, used}.
    model: what Kiru looks for - auto (people, or any subject when there is no person), people (the video model), any (the
    picture model on every distinct frame: drawn characters, objects, logos). A new choice makes a new matte."""
    c = CLIPS.get(cid)
    if not c:
        return {"status": "error", "error": "Unknown clip."}
    model = model if model in MATTE_MODELS else "auto"
    if c.get("matte_model", "auto") != model:
        if not start:
            return {"status": "none"}
        old = c.get("matte") or {}
        old["cancel"] = True
        for pr in (old.get("proc"), old.get("proc2")):
            try:
                pr and pr.kill()
            except Exception:
                pass
        c["matte_model"], c["matte"], c["mref"] = model, {}, {}
        c.pop("matte_prev", None)
    key = matte_key(expand, clean, model, c.get("marks_sig"))
    m = c.setdefault("matte", {})
    if not m or m.get("status") in ("error", "cancelled"):
        if not start:
            return {"status": "none"}
        c["matte"] = m = {"status": "processing", "pct": 0, "stage": "Waiting"}
        ref = c.setdefault("mref", {})
        ref[key] = {"status": "processing", "pct": 0}
        threading.Thread(target=matte_job, args=(cid, expand, clean), daemon=True).start()
    elif m.get("status") == "ready":
        ref = c.setdefault("mref", {})
        r = ref.get(key)
        if not r or r.get("status") == "error":
            if not start:
                return {"status": "none"}
            ref[key] = {"status": "processing", "pct": 0}
            if key.startswith("e0c0"):
                refine_matte(cid, expand, clean)
            else:
                threading.Thread(target=refine_matte, args=(cid, expand, clean), daemon=True).start()
    r = (c.get("mref") or {}).get(key) or {}
    if m.get("status") == "error":
        return {"status": "error", "error": m.get("error")}
    if m.get("status") != "ready":
        return {"status": "processing", "pct": m.get("pct", 0), "stage": m.get("stage", "Finding the subject"), "provider": m.get("provider")}
    if r.get("status") == "error":
        return {"status": "error", "error": r.get("error")}
    if r.get("status") != "ready":
        return {"status": "processing", "pct": r.get("pct", 0), "stage": "Refining the edges", "provider": m.get("provider")}
    return {"status": "ready", "url": f"/media/matte/{cid}/{key}", "provider": m.get("provider"), "vd": m.get("vd", 0), "used": m.get("used")}


def parse_bgr(b):
    """Background removal settings from the page (None = off)."""
    if not isinstance(b, dict) or not b.get("on"):
        return None
    mode = b.get("bg") if b.get("bg") in BGR_MODES else "transparent"
    bc = CLIPS.get(b.get("bgClip")) if mode == "bin" else None
    if mode == "bin" and not (bc and bc.get("status") == "ready"):
        mode = "black"
    col = str(b.get("color") or "")
    if not re.fullmatch(r"#[0-9a-fA-F]{6}", col):
        col = "#000000"
    return {"bg": mode, "bgClip": bc, "color": col, "model": b.get("model") if b.get("model") in MATTE_MODELS else "auto",
            "feather": _fnum(b.get("feather"), 2, 0, 50), "expand": int(_fnum(b.get("expand"), 0, -20, 20)),
            "thresh": _fnum(b.get("thresh"), 0, 0, 100), "clean": int(_fnum(b.get("clean"), 0, 0, 10))}


def bgr_matte_clip(cid, bgr, what):
    """A clip-like record for the refined matte (same timing as the clip), or ValueError if it isn't ready."""
    clip = CLIPS[cid]
    st = matte_state(cid, bgr["expand"], bgr["clean"], start=False, model=bgr.get("model", "auto"))
    if st.get("status") != "ready":
        raise ValueError(f"Background removal for {what} isn't ready yet. Wait for it to finish (the Effects panel shows the progress), then render.")
    path = CLIPS[cid]["mref"][matte_key(bgr["expand"], bgr["clean"], bgr.get("model", "auto"), clip.get("marks_sig"))]["path"]
    return {"path": path, "duration": clip.get("duration") or 0, "v0": max(0.0, clip.get("v0", 0) - st.get("vd", 0)), "kind": "video"}


def bgr_matte_filters(bgr):
    """Threshold (lut) then Feather (gblur) on the matte."""
    f = ["format=gray"]
    t = bgr["thresh"] / 100 * 0.98
    if t > 0.001:
        f.append(f"lut=y='clip((val-{t * 255:.3f})/{1 - t:.5f},0,255)'")
    if bgr["feather"] >= 0.3:
        f.append(f"gblur=sigma={bgr['feather'] / 2:.3f}:steps=3")
    return ",".join(f)


def bgr_background(bgr, w, h, L, inputs, n_in, chains, lab):
    """Background behind the cut-out subject, w x h for L frames -> [lab]. None for Transparent."""
    if bgr["bg"] == "transparent":
        return None
    if bgr["bg"] in ("black", "white", "color"):
        col = "0x" + bgr.get("color", "#000000")[1:] if bgr["bg"] == "color" else bgr["bg"]
        chains.append(f"color=c={col}:s={w}x{h}:r={FPS}:d={L / FPS + 1:.4f},trim=end_frame={L + 1},setpts=PTS-STARTPTS,format=rgba[{lab}]")
        return f"[{lab}]"
    bc = bgr["bgClip"]
    if bc.get("kind") == "photo":
        inputs.extend(["-loop", "1", "-framerate", str(FPS), "-t", f"{L / FPS + 1:.4f}", "-i", os.path.basename(bc.get("image") or bc["path"])])
        pick = f"trim=end_frame={L + 1}"
    else:
        ina, pick = loop_from(bc["path"], bc.get("v0", 0), L)
        inputs.extend(ina)
    idx = n_in[0]
    n_in[0] += 1
    chains.append(f"[{idx}:v]{pick},setpts=PTS-STARTPTS,{fill_filter('crop', w, h)},format=rgba[{lab}]")
    return f"[{lab}]"
