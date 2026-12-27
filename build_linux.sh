#!/bin/sh
set -e
cd "$(dirname "$0")"
PY="${PYTHON:-python3}"
"$PY" -c 'import sys; sys.exit(0 if sys.version_info >= (3, 10) else 1)' || { echo "Python 3.10 or newer is needed."; exit 1; }
[ -d .venv-build ] || "$PY" -m venv .venv-build
. .venv-build/bin/activate
pip install --upgrade pip >/dev/null
pip install -r requirements.txt pyinstaller "pywebview[qt]"
python scripts/build_installer.py "$@"
echo "Done: dist/installer/"
