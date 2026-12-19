#!/bin/bash
# Builds the Tuning Lab desktop downloads: a Mac app and a Windows folder, each with its own
# Node.js inside so nothing needs installing. Usage (from the repository):
#   npm run tuning-lab -- --no-open   (once, to make reports/tuning-lab with the engine and saved worlds; then stop it)
#   bash tools/lab/desktop/build.sh [OUT_DIR]      (LAB=<folder> to use another built lab, e.g. reports/lab/FrontWar-Lab)
# Writes OUT_DIR/FrontWar-Tuning-Lab-Mac.zip and OUT_DIR/FrontWar-Tuning-Lab-Windows.zip.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
HERE="$ROOT/tools/lab/desktop"
LAB="$(cd "${LAB:-$ROOT/reports/tuning-lab}" && pwd)"
OUT="$(mkdir -p "${1:-$ROOT/reports/tuning-lab-desktop}" && cd "${1:-$ROOT/reports/tuning-lab-desktop}" && pwd)"
NODE_VERSION="${NODE_VERSION:-v22.24.0}"
WORK="$(mktemp -d)"
[ -f "$LAB/tuning-engine.mjs" ] || { echo "Run npm run tuning-lab first (it builds $LAB)."; exit 1; }

# The lab's program files: the latest app from tools/lab/app over the built engine and saved worlds.
mkdir -p "$WORK/lab/worlds"
cp "$LAB/tuning-engine.mjs" "$LAB/version.json" "$WORK/lab/"
cp "$LAB"/worlds/*.gz "$WORK/lab/worlds/"
for f in server.mjs play-worker.mjs zip.mjs index.html API.md; do cp "$ROOT/tools/lab/app/$f" "$WORK/lab/"; done

# Node.js, checked against the official checksums.
mkdir -p "$WORK/dl" && cd "$WORK/dl"
curl -sSfO "https://nodejs.org/dist/$NODE_VERSION/SHASUMS256.txt"
for f in "node-$NODE_VERSION-darwin-arm64.tar.gz" "node-$NODE_VERSION-darwin-x64.tar.gz" "node-$NODE_VERSION-win-x64.zip"; do
  curl -sSfO "https://nodejs.org/dist/$NODE_VERSION/$f"
  grep " $f\$" SHASUMS256.txt | sha256sum -c --quiet
done
python3 "$HERE/make-icon.py" "$ROOT/public/art/medals/medal-marshal.webp" "$WORK/AppIcon"

# Mac: FrontWar Tuning Lab.app
APP="$WORK/mac/FrontWar Tuning Lab.app/Contents"
mkdir -p "$APP/MacOS" "$APP/Resources/node/arm64" "$APP/Resources/node/x86_64"
cp "$HERE/Info.plist" "$APP/"
cp "$HERE/mac-launch.sh" "$APP/MacOS/FrontWar Tuning Lab" && chmod +x "$APP/MacOS/FrontWar Tuning Lab"
cp "$WORK/AppIcon.icns" "$APP/Resources/"
cp -R "$WORK/lab" "$APP/Resources/lab"
tar -xzf "node-$NODE_VERSION-darwin-arm64.tar.gz" -C "$WORK" && cp "$WORK/node-$NODE_VERSION-darwin-arm64/bin/node" "$APP/Resources/node/arm64/"
tar -xzf "node-$NODE_VERSION-darwin-x64.tar.gz" -C "$WORK" && cp "$WORK/node-$NODE_VERSION-darwin-x64/bin/node" "$APP/Resources/node/x86_64/"
cp "$HERE/READ-ME-Mac.txt" "$WORK/mac/READ ME.txt"
rm -f "$OUT/FrontWar-Tuning-Lab-Mac.zip"
(cd "$WORK/mac" && zip -qry -9 "$OUT/FrontWar-Tuning-Lab-Mac.zip" "FrontWar Tuning Lab.app" "READ ME.txt")

# Windows: a folder with Start Tuning Lab.cmd
WIN="$WORK/win/FrontWar Tuning Lab"
mkdir -p "$WIN/node"
cp -R "$WORK/lab" "$WIN/lab"
unzip -q "node-$NODE_VERSION-win-x64.zip" -d "$WORK" && cp "$WORK/node-$NODE_VERSION-win-x64/node.exe" "$WIN/node/"
sed 's/$/\r/' "$HERE/Start Tuning Lab.cmd" > "$WIN/Start Tuning Lab.cmd"
sed 's/$/\r/' "$HERE/READ-ME-Windows.txt" > "$WIN/READ ME.txt"
cp "$WORK/AppIcon.ico" "$WIN/lab/"
rm -f "$OUT/FrontWar-Tuning-Lab-Windows.zip"
(cd "$WORK/win" && zip -qr -9 "$OUT/FrontWar-Tuning-Lab-Windows.zip" "FrontWar Tuning Lab")

rm -rf "$WORK"
ls -la "$OUT"
