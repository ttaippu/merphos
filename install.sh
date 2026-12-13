#!/bin/bash
# Installs or updates Merphos. Paste into Terminal:
#   curl -fsSL https://github.com/ttaippu/merphos/releases/latest/download/install.sh | bash
# Your notebook, data and settings are kept on update.
set -euo pipefail

URL="${MERPHOS_URL:-https://github.com/ttaippu/merphos/releases/latest/download/Merphos.zip}"

fail() { printf '\nMerphos: %s\n' "$1" >&2; exit 1; }

[ "$(uname -s)" = Darwin ] || fail "Merphos runs on macOS only."
[ "$(sysctl -n hw.optional.arm64 2>/dev/null || echo 0)" = 1 ] || fail "Merphos needs a Mac with Apple Silicon (M1 or newer)."
[ "$(sw_vers -productVersion | cut -d. -f1)" -ge 14 ] || fail "Merphos needs macOS 14 or newer."

if [ -n "${MERPHOS_DIR:-}" ]; then
  DIR="$MERPHOS_DIR"
elif [ -w /Applications ]; then
  DIR=/Applications
else
  DIR="$HOME/Applications"
fi
APP="$DIR/Merphos.app"

if pgrep -f "Merphos.app/Contents/Resources" >/dev/null 2>&1; then
  fail "Merphos is open. Quit it (Cmd+Q) and run this again."
fi

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

echo "Downloading Merphos..."
curl -fL --progress-bar "$URL" -o "$TMP/Merphos.zip" || fail "Download failed. Check your internet connection and try again."
ditto -x -k "$TMP/Merphos.zip" "$TMP/out" || fail "The download is damaged. Run this again."
[ -x "$TMP/out/Merphos.app/Contents/MacOS/Merphos" ] || fail "The download is damaged. Run this again."

mkdir -p "$DIR"
rm -rf "$APP"
mv "$TMP/out/Merphos.app" "$APP"
xattr -dr com.apple.quarantine "$APP" 2>/dev/null || true

echo "Installed $APP"
if [ -z "${MERPHOS_NO_OPEN:-}" ]; then
  echo "Opening Merphos. The first start downloads the libraries (about 1.2 GB), after that it works offline."
  open "$APP"
fi
