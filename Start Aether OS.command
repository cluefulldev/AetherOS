#!/bin/bash
cd "$(dirname "$0")" || exit 1
if ! node -e "process.exit(process.versions.node.localeCompare('20.11', 'en', {numeric: true}) >= 0 ? 0 : 1)" 2>/dev/null; then
  echo "Aether OS needs Node.js 20.11 or newer. Install the LTS version from https://nodejs.org and then open this file again."
  exit 1
fi
if ! npm ls --omit=dev >/dev/null 2>&1; then
  echo "Setting up. This happens once for each version and takes about a minute."
  npm install || { echo "Setup did not finish. The message above says why."; exit 1; }
fi
echo "Keep this window open. Closing it ends the app and every terminal in it."
exec node server.js
