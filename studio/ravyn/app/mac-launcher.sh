#!/bin/bash
# ravyn.app: double-click to open ravyn on a Mac. No terminal, no commands.
#   1. finds Node.js (tells you how to get it if it is missing)
#   2. starts the ravyn server in the background, unless it is already running
#   3. opens ravyn in its own window (Chrome or Edge app window; else your browser)
# Closing the window quits ravyn, unless your agent is still working (then it finishes first).
# ravyn itself checks your agent and your login on start (Setup check).
# This file lives at ravyn.app/Contents/MacOS/ravyn. Next to the kit folder it opens that kit (and
# remembers it); moved anywhere else (Applications, the Dock) it opens the kit it last opened, or asks
# you once to pick your ravyn folder. Remembered in ~/Library/Application Support/ravyn/kit.txt.

APP="$(cd "$(dirname "$0")/../.." && pwd)"
MEM="$HOME/Library/Application Support/ravyn/kit.txt"
is_kit() { [ -n "$1" ] && [ -f "$1/studio/ravyn/server.mjs" ]; }
remember() { mkdir -p "$(dirname "$MEM")" && printf '%s' "$1" > "$MEM"; }
KIT="$(dirname "$APP")"
if is_kit "$KIT"; then remember "$KIT"
else
  KIT="$(cat "$MEM" 2>/dev/null)"
  if ! is_kit "$KIT"; then
    KIT=""
    for _ in 1 2 3; do
      PICK="$(osascript -e 'POSIX path of (choose folder with prompt "Pick your ravyn folder (the one with studio, styles and scripts inside). ravyn remembers it, so you only do this once.")' 2>/dev/null)" || exit 0
      PICK="${PICK%/}"
      for d in "$PICK" "$(dirname "$PICK")" "$PICK"/*; do if is_kit "$d"; then KIT="$d"; break; fi; done
      if [ -n "$KIT" ]; then remember "$KIT"; break; fi
      osascript -e 'display dialog "That isn'"'"'t a ravyn folder (it needs studio/ravyn inside). Try again." with title "ravyn" buttons {"OK"} default button 1 with icon caution' >/dev/null 2>&1
    done
    [ -z "$KIT" ] && exit 0
  fi
fi
STUDIO="$KIT/studio"
PORT="${RAVYN_PORT:-3140}"   # RAVYN_PORT picks another port
URL="http://localhost:$PORT"
API="http://127.0.0.1:$PORT"   # ravyn listens on 127.0.0.1
LOG="$STUDIO/.ravyn/ravyn.log"
# apps opened from Finder don't get the Terminal's PATH: add the usual homes of node and friends
export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.local/bin:$HOME/.volta/bin:$PATH"
[ -s "$HOME/.nvm/nvm.sh" ] && . "$HOME/.nvm/nvm.sh" >/dev/null 2>&1

say() { osascript -e "display dialog \"$1\" with title \"ravyn\" buttons {\"OK\"} default button 1 with icon note" >/dev/null 2>&1; }
up() { curl -fs -m 1 "$API/api/state" >/dev/null 2>&1; }


# Documents, Desktop and Downloads are protected on a Mac: reading the folder makes macOS ask
# "ravyn would like to access files in your Documents folder". If it is blocked, say how to fix it.
blocked() {
  osascript -e 'display dialog "macOS is blocking ravyn from the folder it lives in (Documents, Desktop or Downloads are protected).

Fix it one of two ways:
1. System Settings > Privacy & Security > Files and Folders > ravyn: switch the folder on.
2. Or move the ravyn folder straight into your home folder and open it from there.

You can also double-click Open ravyn.command in the folder, which runs through Terminal." with title "ravyn" buttons {"OK", "Open Settings"} default button 2 with icon caution' 2>/dev/null | grep -q "Open Settings" && open "x-apple.systempreferences:com.apple.preference.security?Privacy_FilesAndFolders"
}
if ! ls "$STUDIO/ravyn" >/dev/null 2>&1; then blocked; exit 1; fi

STARTED=""
if ! up; then
  if ! command -v node >/dev/null 2>&1; then
    osascript -e 'display dialog "ravyn needs Node.js, and it is not on this Mac yet.\n\nInstall it (docs/SETUP-MAC.md, Step 1), then open ravyn again." with title "ravyn" buttons {"Later", "Get Node.js"} default button 2 with icon note' 2>/dev/null | grep -q "Get Node.js" && open "https://nodejs.org/en/download"
    exit 1
  fi
  mkdir -p "$STUDIO/.ravyn"
  : >"$LOG"
  # Apple chip Mac: run an Apple chip Node, in Apple chip mode. An Intel build of Node (or this app
  # started under Rosetta) runs everything it starts in Intel mode, and then Whisper's torch won't
  # load ("incompatible architecture (have 'arm64', need 'x86_64')").
  NODE="$(command -v node)"; RUN=""
  if [ "$(sysctl -n hw.optional.arm64 2>/dev/null)" = "1" ]; then
    for n in "$HOME/.local/bin/node" /opt/homebrew/bin/node "$HOME/.volta/bin/node" "$NODE" /usr/local/bin/node; do
      [ -x "$n" ] && file -bL "$n" 2>/dev/null | grep -qw arm64 && { NODE="$n"; break; }
    done
    file -bL "$NODE" 2>/dev/null | grep -qw arm64 && RUN="arch -arm64"
  fi
  # 75 = ravyn updated itself: start the new version
  cd "$STUDIO" && nohup bash -c 'while true; do $2 "$3" ravyn/server.mjs "$0" >>"$1" 2>&1; [ $? -eq 75 ] || break; done' "$PORT" "$LOG" "$RUN" "$NODE" >/dev/null 2>&1 &
  STARTED=$!
  for _ in $(seq 1 60); do up && break; kill -0 "$STARTED" 2>/dev/null || break; sleep 0.25; done
  if ! up; then
    if grep -q "EPERM" "$LOG" 2>/dev/null; then blocked; exit 1; fi
    say "ravyn did not start. The reason is in the log: studio/.ravyn/ravyn.log"
    open -e "$LOG" 2>/dev/null
    exit 1
  fi
fi

# the window: Chrome or Edge as an app window with its own profile, so we know when it closes
BROWSER=""
for b in "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" "$HOME/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"; do
  [ -x "$b" ] && BROWSER="$b" && break
done
if [ -z "$BROWSER" ]; then
  open "$URL"
  exit 0          # ravyn keeps running; Quit ravyn in its gear menu stops it
fi
"$BROWSER" --app="$URL" --user-data-dir="$STUDIO/.ravyn/window" --window-size=1600,960 --no-first-run --no-default-browser-check >/dev/null 2>&1

# the window closed. If we started ravyn, stop it (after the agent finishes, if it is working).
[ -z "$STARTED" ] && exit 0
while curl -fs -m 2 "$API/api/agent" 2>/dev/null | grep -q '"running":true'; do sleep 3; done
curl -fs -m 2 -X POST -H "Content-Type: application/json" -d '{}' "$API/api/quit" >/dev/null 2>&1
sleep 1
kill "$STARTED" 2>/dev/null
exit 0
