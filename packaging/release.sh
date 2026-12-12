#!/bin/bash
# Builds the release files into dist/: Merphos.zip (what install.sh downloads), Merphos.dmg and install.sh.
# Publish: gh release create v1.0 dist/* --title "Merphos 1.0"
set -euo pipefail
cd "$(dirname "$0")/.."
OUT="$PWD/dist"

rm -rf "$OUT"
mkdir -p "$OUT/stage"
packaging/build_app.sh "$OUT/stage/Merphos.app"
codesign --verify --deep --strict "$OUT/stage/Merphos.app"

ditto -c -k --keepParent "$OUT/stage/Merphos.app" "$OUT/Merphos.zip"
ln -s /Applications "$OUT/stage/Applications"
hdiutil create -quiet -volname Merphos -srcfolder "$OUT/stage" -ov -format UDZO "$OUT/Merphos.dmg"
cp install.sh "$OUT/install.sh"
rm -rf "$OUT/stage"

(cd "$OUT" && shasum -a 256 Merphos.zip Merphos.dmg install.sh > SHA256SUMS)
ls -lh "$OUT"
