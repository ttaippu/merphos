#!/bin/bash
# Merphos launcher: makes sure the private environment exists, then runs the app with its own Python.
RES="$(cd "$(dirname "$0")/../Resources" && pwd)"
export MLAB_RES="$RES"
HOME_DIR="${MLAB_HOME:-$HOME/Library/Application Support/MLab}"
export MLAB_HOME="$HOME_DIR"
export UV_CACHE_DIR="$HOME_DIR/cache" UV_PYTHON_INSTALL_DIR="$HOME_DIR/python" UV_PYTHON_PREFERENCE=only-managed UV_NO_PROGRESS=1
ENV="$HOME_DIR/env"
BASE_ID="$(shasum "$RES/requirements-base.lock" | cut -c1-16)-py313"
mkdir -p "$HOME_DIR"
# A browser download marks every file as quarantined; once the app itself is approved, unblock its bundled uv.
xattr -d com.apple.quarantine "$RES/uv" 2>/dev/null || true

if [ "$(cat "$ENV/.mlab-base" 2>/dev/null)" != "$BASE_ID" ]; then
  # First launch only (about 15 seconds): standalone Python + the small window library.
  {
    "$RES/uv" python install 3.13 &&
    "$RES/uv" venv "$ENV" --python 3.13 --clear &&
    "$RES/uv" pip install --python "$ENV/bin/python" -r "$RES/requirements-base.lock" &&
    echo "$BASE_ID" > "$ENV/.mlab-base"
  } >> "$HOME_DIR/setup.log" 2>&1 || {
    osascript -e 'display dialog "Merphos could not finish its one-time setup. Check your internet connection and open Merphos again." buttons {"OK"} default button "OK" with title "Merphos"' >/dev/null 2>&1
    exit 1
  }
fi

exec "$ENV/bin/python" -I -c 'import sys; sys.path.insert(0, sys.argv[1]); from mlab.app import main; main(sys.argv[2:])' "$RES" "$@" 2>> "$HOME_DIR/app.log"
