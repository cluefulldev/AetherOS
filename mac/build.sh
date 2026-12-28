#!/bin/bash
# Builds mac/dist/Aether-OS.dmg. Must run on a Mac.
set -euo pipefail
cd "$(dirname "$0")"
rm -rf stage dist
mkdir -p stage/mac
cp -R ../server.js ../lib ../public ../skills ../tabs ../prices.json ../package.json ../package-lock.json ../LICENSE ../THIRD-PARTY.md stage/
cp main.js preload.cjs stage/mac/
# Two small programs, each for both kinds of Mac.
for tool in calendar dictate; do
  for cpu in arm64 x86_64; do swiftc -O -target "$cpu-apple-macos12" "$tool.swift" -o "stage/$tool-$cpu"; done
  lipo -create "stage/$tool-arm64" "stage/$tool-x86_64" -output "stage/mac/$tool"
  rm "stage/$tool-"*
done
(cd stage && npm ci --omit=dev --ignore-scripts)
rm -rf stage/node_modules/node-pty/{prebuilds/win32-*,third_party,deps,src}
chmod +x stage/node_modules/node-pty/prebuilds/darwin-*/spawn-helper
npm ci
node node_modules/electron/install.js
mkdir -p stage/licenses && cp node_modules/electron/LICENSE stage/licenses/electron.txt && cp node_modules/electron/dist/LICENSES.chromium.html stage/licenses/chromium.html
npx electron-builder --mac --publish never
