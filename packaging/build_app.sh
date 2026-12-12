#!/bin/bash
# Builds Merphos.app (default: ~/Applications/Merphos.app). Everything it needs is copied inside.
set -euo pipefail
cd "$(dirname "$0")/.."
DEST="${1:-$HOME/Applications/Merphos.app}"
PY="${PYTHON:-python3}"
UV="${UV:-$(command -v uv || echo "$HOME/.local/bin/uv")}"

rm -rf "$DEST"
mkdir -p "$DEST/Contents/MacOS" "$DEST/Contents/Resources"
cp packaging/launcher.sh "$DEST/Contents/MacOS/Merphos"
chmod +x "$DEST/Contents/MacOS/Merphos"
rsync -a --exclude '__pycache__' --exclude '*.pyc' mlab "$DEST/Contents/Resources/"
cp packaging/requirements.lock packaging/requirements-base.lock "$DEST/Contents/Resources/"
cp "$UV" "$DEST/Contents/Resources/uv"
"$PY" packaging/make_icon.py "$DEST/Contents/Resources"
mv "$DEST/Contents/Resources/icon.png" "$DEST/Contents/Resources/mlab/ui/icon.png"
rm -rf "$DEST/Contents/Resources/AppIcon.iconset"
cat > "$DEST/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>Merphos</string>
  <key>CFBundleDisplayName</key><string>Merphos</string>
  <key>CFBundleIdentifier</key><string>local.merphos.app</string>
  <key>CFBundleExecutable</key><string>Merphos</string>
  <key>CFBundleIconFile</key><string>AppIcon</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>1.0</string>
  <key>CFBundleVersion</key><string>1</string>
  <key>LSMinimumSystemVersion</key><string>14.0</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>LSApplicationCategoryType</key><string>public.app-category.developer-tools</string>
</dict></plist>
PLIST
codesign --force --deep -s - "$DEST" >/dev/null 2>&1 || true
echo "Built $DEST"
