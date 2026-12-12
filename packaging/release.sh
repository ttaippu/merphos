#!/bin/bash
# Builds the release files into dist/: Merphos.zip (what install.sh downloads), Merphos.dmg and install.sh.
# Publish: gh release create v1.1 dist/* --title "Merphos 1.1"
set -euo pipefail
cd "$(dirname "$0")/.."
OUT="$PWD/dist"

rm -rf "$OUT"
mkdir -p "$OUT"
# Staged outside the repo: in an iCloud-synced folder macOS tags the app and codesign refuses it.
STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT
packaging/build_app.sh "$STAGE/Merphos.app"
codesign --verify --deep --strict "$STAGE/Merphos.app"

ditto -c -k --keepParent "$STAGE/Merphos.app" "$OUT/Merphos.zip"
ln -s /Applications "$STAGE/Applications"
hdiutil create -quiet -volname Merphos -srcfolder "$STAGE" -ov -format UDZO "$OUT/Merphos.dmg"
cp install.sh "$OUT/install.sh"

(cd "$OUT" && shasum -a 256 Merphos.zip Merphos.dmg install.sh > SHA256SUMS)
ls -lh "$OUT"
