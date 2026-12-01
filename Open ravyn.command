#!/bin/bash
# Double-click to open ravyn, the reel editor, in your browser (Mac).
# Keep this window open while you edit. Close it (or press Ctrl+C) to stop ravyn.
# First time: if the Mac says it can't open it, right-click the file, choose Open, then Open.

cd "$(dirname "$0")/studio" || exit 1
# apps opened by double-click don't always get Homebrew's folders: add them
export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.local/bin:$PATH"

if ! command -v node >/dev/null 2>&1; then
  echo
  echo "  Node.js is not installed yet, so ravyn cannot start."
  echo "  Install it with docs/SETUP-MAC.md, Step 1, then double-click this file again."
  echo
  read -n 1 -s -r -p "  Press any key to close."
  exit 1
fi

if lsof -nP -iTCP:3140 -sTCP:LISTEN >/dev/null 2>&1; then
  echo
  echo "  ravyn is already running. Opening it in your browser."
  echo
  open "http://localhost:3140"
  sleep 2
  exit 0
fi

echo
echo "  Starting ravyn. Your browser opens in a moment."
echo "  Keep this window open while you edit. Close it to stop ravyn."
echo
( sleep 3; open "http://localhost:3140" ) &
while true; do
  node ravyn/server.mjs
  [ $? -eq 75 ] || break          # 75 = ravyn updated itself: start the new version
  echo; echo "  ravyn updated. Starting the new version..."
done

echo
echo "  ravyn stopped."
read -n 1 -s -r -p "  Press any key to close."
