#!/bin/bash
# Double-click to build and render the 26-second example reel (Mac).
# It is the setup test: if the video plays, everything is installed right.
# First time: if the Mac says it can't open it, right-click the file, choose Open, then Open.

cd "$(dirname "$0")/studio" || exit 1
export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.local/bin:$PATH"

fail() {
  echo
  echo "  $1"
  echo
  read -n 1 -s -r -p "  Press any key to close."
  exit 1
}

command -v node >/dev/null 2>&1 || fail "Node.js is not installed yet. Install it with docs/SETUP-MAC.md, Step 1."
command -v ffmpeg >/dev/null 2>&1 || fail "ffmpeg is not installed yet. Install it with docs/SETUP-MAC.md, then try again."

echo
echo "  Building the example reel..."
node assets/example/build.mjs || fail "Something went wrong. Copy the red text above and ask Claude, or see docs/SUPPORT.md."

echo
echo "  Rendering it. This takes a minute or two (longer on an older Mac)."
node ravyn/cli.mjs render example-kit-tour --workers 2 || fail "Something went wrong. Copy the red text above and ask Claude, or see docs/SUPPORT.md."

echo
echo "  Done. Opening the renders folder: play example-kit-tour-v1.mp4"
echo "  If it matches docs/example-reel.mp4, everything works."
open renders
echo
read -n 1 -s -r -p "  Press any key to close."
