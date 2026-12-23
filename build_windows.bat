@echo off
rem ============================================================================================
rem  Kiru - build the Windows app and its installer. Just double-click this file.
rem
rem  It does everything by itself:
rem    1. finds Python 3.10 - 3.12                 (tells you where to get it if it is missing)
rem    2. makes its own build environment          (.venv-build - your Python is left alone)
rem    3. installs the packages and PyInstaller
rem    4. gets FFmpeg into vendor\ffmpeg           (copies yours, or downloads it)
rem    5. gets Inno Setup                          (finds it, or installs it with winget)
rem    6. builds  dist\Kiru\Kiru.exe  (no console window, no UPX)  and  dist\installer\KiruSetup.exe
rem
rem  If a step cannot be done, it says exactly what is missing and waits - it never fails silently.
rem  (c) 2026 Aden. All rights reserved.
rem ============================================================================================
setlocal EnableExtensions EnableDelayedExpansion
cd /d "%~dp0"
set "CI="
if /i "%~1"=="--ci" set "CI=1"
title Building Kiru
echo.
echo   Building Kiru for Windows. This takes 5-15 minutes the first time.
echo.

rem ---------------------------------------------------------------- 1. Python 3.10, 3.11 or 3.12
rem Kiru's background-removal packages (onnxruntime...) have no builds for Python 3.13 and newer yet, so "the newest Python installed" is the
rem wrong pick. The order:
rem   a) KIRU_PYTHON, when it is set: the full path of a python.exe. The GitHub workflow sets it. It is used or the build stops.
rem   b) "python" on PATH
rem   c) the py launcher, asked for 3.12, then 3.11, then 3.10
set "PYEXE="
set "PYARGS="
if not defined KIRU_PYTHON goto :find_python
set "PYEXE=%KIRU_PYTHON%"
call :check_py
if not defined PYGOOD goto :bad_kiru_python
echo   [1/6] Python %PYVER% - from KIRU_PYTHON: %KIRU_PYTHON%
goto :python_ok

:find_python
set "PYEXE=python"
call :check_py
if defined PYGOOD goto :python_found
set "PYEXE=py"
set "PYARGS=-3.12"
call :check_py
if defined PYGOOD goto :python_found
set "PYARGS=-3.11"
call :check_py
if defined PYGOOD goto :python_found
set "PYARGS=-3.10"
call :check_py
if defined PYGOOD goto :python_found
goto :no_python
:python_found
echo   [1/6] Python %PYVER% found - %PYEXE% %PYARGS%
:python_ok
set "BASEVER=%PYVER%"

rem ---------------------------------------------------------------- 2. build environment (.venv-build), made with THAT Python
rem An environment left over from another Python is thrown away. On GitHub (--ci or KIRU_PYTHON) it is always made fresh.
if defined CI goto :drop_venv
if defined KIRU_PYTHON goto :drop_venv
if not exist ".venv-build\Scripts\python.exe" goto :make_venv
set "KEEPEXE=%PYEXE%"
set "KEEPARGS=%PYARGS%"
set "PYEXE=%CD%\.venv-build\Scripts\python.exe"
set "PYARGS="
call :check_py
set "PYEXE=%KEEPEXE%"
set "PYARGS=%KEEPARGS%"
if "%PYVER%"=="%BASEVER%" goto :venv_ready
:drop_venv
if exist ".venv-build" rmdir /s /q ".venv-build"
:make_venv
echo   [2/6] Making the build environment with Python %BASEVER%...
if defined KIRU_PYTHON (
    "%KIRU_PYTHON%" -m venv .venv-build
) else (
    "%PYEXE%" %PYARGS% -m venv .venv-build
)
if errorlevel 1 goto :fail_venv
:venv_ready
set "VPY=%CD%\.venv-build\Scripts\python.exe"
if not exist "%VPY%" goto :fail_venv
rem make sure the environment really is that Python: everything from here on runs with "%VPY%" only
set "PYEXE=%VPY%"
set "PYARGS="
call :check_py
if not defined PYGOOD goto :wrong_venv
echo   [2/6] Build environment ready: Python %PYVER% in .venv-build

rem ---------------------------------------------------------------- 3. packages
echo   [3/6] Installing Kiru's packages and PyInstaller (a few minutes the first time)...
"%VPY%" -m pip --version
"%VPY%" -m pip install --upgrade pip --quiet --disable-pip-version-check
"%VPY%" -m pip install -r requirements.txt pyinstaller pywebview --quiet --disable-pip-version-check || goto :fail_pip
rem The editor may use CPU inference on systems without NVIDIA hardware, but the
rem packaged app always includes the CUDA ONNX Runtime plus its matching CUDA 12 /
rem cuDNN 9 libraries. Kiru probes the actual model at launch and keeps CPU fallback.
echo         Installing the NVIDIA-capable ONNX Runtime used by video background removal...
"%VPY%" -m pip uninstall -y onnxruntime onnxruntime-gpu onnxruntime-directml >nul 2>&1
"%VPY%" -m pip install --no-cache-dir "onnxruntime-gpu==1.20.0" "nvidia-cudnn-cu12>=9,<10" "nvidia-cublas-cu12>=12,<13" "nvidia-cuda-runtime-cu12>=12,<13" "nvidia-cufft-cu12>=11,<12" "nvidia-curand-cu12>=10,<11" "nvidia-cuda-nvrtc-cu12>=12,<13" --disable-pip-version-check || goto :fail_gpu_packages
"%VPY%" -c "import onnxruntime as o; assert 'CUDAExecutionProvider' in o.get_available_providers(), o.get_available_providers()" || goto :fail_gpu_packages
where nvidia-smi >nul 2>&1
if not errorlevel 1 (
  echo         Verifying real CUDA model inference on this NVIDIA PC...
  "%VPY%" app.py --gpu-check --verbose || goto :fail_gpu_check
)

rem ---------------------------------------------------------------- 4. FFmpeg
rem Always version 6.1.1, the one Kiru is tested with. FFmpeg 7 and newer read every clip of a cut at once: the same export
rem then needs two to three times the memory. So the FFmpeg that happens to be installed on this PC is not used.
if not exist "vendor\ffmpeg" mkdir "vendor\ffmpeg"
if not exist "vendor\ffmpeg\ffmpeg.exe" goto :ffmpeg_get
if not exist "vendor\ffmpeg\ffprobe.exe" goto :ffmpeg_get
"vendor\ffmpeg\ffmpeg.exe" -version 2>nul | find "version 6.1.1" >nul
if not errorlevel 1 goto :ffmpeg_ok
:ffmpeg_get
echo   [4/6] Getting FFmpeg 6.1.1 (about 90 MB)...
del /q "vendor\ffmpeg\ffmpeg.exe" "vendor\ffmpeg\ffprobe.exe" >nul 2>&1
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='Stop'; [Net.ServicePointManager]::SecurityProtocol='Tls12'; $z=Join-Path $env:TEMP 'kiru-ffmpeg.zip'; $d=Join-Path $env:TEMP 'kiru-ffmpeg'; Invoke-WebRequest -UseBasicParsing 'https://github.com/GyanD/codexffmpeg/releases/download/6.1.1/ffmpeg-6.1.1-essentials_build.zip' -OutFile $z; if ((Get-FileHash $z -Algorithm SHA256).Hash -ne '742E32FC9F92681F9F254B925E1B613FDD8074BA40749D4879AEFDB009B94CC5') { throw 'The FFmpeg download is damaged.' }; if (Test-Path $d) { Remove-Item $d -Recurse -Force }; Expand-Archive $z $d -Force; Get-ChildItem $d -Recurse -Include ffmpeg.exe,ffprobe.exe | Copy-Item -Destination 'vendor\ffmpeg' -Force; Remove-Item $z -Force; Remove-Item $d -Recurse -Force"
if not exist "vendor\ffmpeg\ffmpeg.exe" goto :no_ffmpeg
if not exist "vendor\ffmpeg\ffprobe.exe" goto :no_ffmpeg
:ffmpeg_ok
"vendor\ffmpeg\ffmpeg.exe" -version >nul 2>&1 || goto :bad_ffmpeg
echo   [4/6] FFmpeg ready (it goes inside the app).

rem ---------------------------------------------------------------- 5. Inno Setup
call :find_iscc
if defined ISCC goto :iscc_ok
echo   [5/6] Inno Setup is not installed: installing it with winget...
where winget >nul 2>&1 && winget install -e --id JRSoftware.InnoSetup --silent --accept-source-agreements --accept-package-agreements >nul 2>&1
call :find_iscc
if defined ISCC goto :iscc_ok
echo   [5/6] Inno Setup could not be installed automatically. The app is built anyway;
echo         for KiruSetup.exe install it from https://jrsoftware.org/isdl.php and run this file again.
set "APPONLY=--app-only"
goto :build
:iscc_ok
echo   [5/6] Inno Setup ready.
set "APPONLY="

rem ---------------------------------------------------------------- 6. build
:build
echo   [6/6] Building Kiru.exe (windowed, no console, no UPX)...
echo.
"%VPY%" scripts\build_installer.py %APPONLY% || goto :fail_build
echo.
echo   ==========================================================
if defined APPONLY (
  echo    Done. The app:        dist\Kiru\Kiru.exe
  echo    No installer was made: Inno Setup is missing, see above.
) else (
  echo    Done. The installer:  dist\installer\KiruSetup.exe
  echo          The app itself: dist\Kiru\Kiru.exe
)
echo   ==========================================================
if not defined CI pause
exit /b 0

rem ---- is "%PYEXE%" %PYARGS% a Python 3.10 - 3.12?  sets PYGOOD=1 and PYVER=3.12.x   (only "python -V" is run for this)
:check_py
set "PYGOOD="
set "PYVER="
set "PYLINE="
set "PYMAJ="
set "PYMIN="
"%PYEXE%" %PYARGS% -V > "%TEMP%\kiru_pyver.txt" 2>&1
if errorlevel 1 exit /b 0
set /p PYLINE=<"%TEMP%\kiru_pyver.txt"
for /f "tokens=2" %%V in ("%PYLINE%") do set "PYVER=%%V"
if not defined PYVER exit /b 0
for /f "tokens=1,2 delims=." %%A in ("%PYVER%") do (
    set "PYMAJ=%%A"
    set "PYMIN=%%B"
)
if not "%PYMAJ%"=="3" exit /b 0
if not defined PYMIN exit /b 0
if %PYMIN% LSS 10 exit /b 0
if %PYMIN% GTR 12 exit /b 0
set "PYGOOD=1"
exit /b 0

:find_iscc
set "ISCC="
for /f "delims=" %%P in ('where iscc.exe 2^>nul') do if not defined ISCC set "ISCC=%%P"
if not defined ISCC if exist "%ProgramFiles(x86)%\Inno Setup 6\ISCC.exe" set "ISCC=%ProgramFiles(x86)%\Inno Setup 6\ISCC.exe"
if not defined ISCC if exist "%ProgramFiles%\Inno Setup 6\ISCC.exe" set "ISCC=%ProgramFiles%\Inno Setup 6\ISCC.exe"
if not defined ISCC if exist "%LOCALAPPDATA%\Programs\Inno Setup 6\ISCC.exe" set "ISCC=%LOCALAPPDATA%\Programs\Inno Setup 6\ISCC.exe"
exit /b 0

:bad_kiru_python
echo.
echo   [X] KIRU_PYTHON is set to:  %KIRU_PYTHON%
echo       but that is not a working Python 3.10, 3.11 or 3.12  ^(it answered: %PYLINE%^).
echo       Point KIRU_PYTHON at the python.exe of one of those versions, or remove it.
goto :stop
:wrong_venv
echo.
echo   [X] The build environment .venv-build runs Python %PYVER%, not 3.10 - 3.12.
echo       Delete the .venv-build folder and run this file again.
goto :stop
:no_python
echo.
echo   [X] Python 3.10, 3.11 or 3.12 was not found.
echo.
echo       Kiru's background-removal packages are not available for Python 3.13 and newer yet, so one of those three is needed
echo       ^(it can sit next to a newer Python^). Get 3.12 from https://www.python.org/downloads/release/python-31210/
echo       ^(tick "Add python.exe to PATH" in its installer^),
echo       then double-click build_windows.bat again.
goto :stop
:fail_venv
echo.
echo   [X] The build environment could not be made ^(python -m venv .venv-build failed^).
echo       Delete the .venv-build folder if there is one and run this file again.
goto :stop
:fail_pip
echo.
echo   [X] A package could not be installed. The lines above name it.
echo       Most often this is no internet connection.
goto :stop
:fail_gpu_packages
echo.
echo   [X] The GPU-capable ONNX Runtime and CUDA 12 / cuDNN 9 dependencies could not be installed.
echo       Kiru's Windows installer is configured to include these libraries; check the pip error above.
goto :stop
:fail_gpu_check
echo.
echo   [X] NVIDIA hardware is present, but the actual RVM CUDA inference check failed.
echo       The installer was not built with an unverified CPU fallback. See background_removal\gpu_check.log.
goto :stop
:no_ffmpeg
echo.
echo   [X] FFmpeg is missing and could not be downloaded.
echo.
echo       Kiru cannot make videos without it, so the build stops here instead of making a broken app.
echo.
echo       Fix:  1. download  https://github.com/GyanD/codexffmpeg/releases/download/6.1.1/ffmpeg-6.1.1-essentials_build.zip
echo             2. open it and copy  bin\ffmpeg.exe  and  bin\ffprobe.exe  into
echo                %CD%\vendor\ffmpeg
echo             3. double-click build_windows.bat again
goto :stop
:bad_ffmpeg
echo.
echo   [X] vendor\ffmpeg\ffmpeg.exe is there but does not run ^(a broken or blocked download?^).
echo       Delete the two files in vendor\ffmpeg and run this file again to fetch them anew.
goto :stop
:fail_build
echo.
echo   [X] The build stopped. The message above says why.
echo       If it names a missing module, send that line to the author: it is one word to add to kiru.spec.
goto :stop
:stop
echo.
if not defined CI pause
exit /b 1
