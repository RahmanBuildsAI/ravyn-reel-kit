#!/bin/bash
# Install ravyn (Mac): the one download for a Mac. Easiest: paste this in Terminal
#   bash <(curl -fsSL https://github.com/RahmanBuildsAI/ravyn-reel-kit/releases/latest/download/Install-ravyn-Mac.command)
# It installs what ravyn needs that you don't have yet (Homebrew, Node.js, ffmpeg, Python + Whisper,
# Chrome), downloads the latest ravyn from GitHub into ~/ravyn (or a folder you pick), puts ravyn in
# your Applications, and opens it. Anything already there is skipped. The long installs write to
# ~/Library/Logs/ravyn-install.log instead of filling the window.
# Test hooks: RAVYN_SETUP_ZIP=<a local kit zip>, RAVYN_SETUP_DIR=<folder>, RAVYN_SETUP_NOLAUNCH=1,
# RAVYN_SETUP_URL=<zip url> (instead of the latest release).
set -u
REPO="RahmanBuildsAI/ravyn-reel-kit"
export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.local/bin:$PATH"
LOG="$HOME/Library/Logs/ravyn-install.log"; mkdir -p "$(dirname "$LOG")" 2>/dev/null; : > "$LOG" 2>/dev/null || LOG=/dev/null

# ---- the look: same colours as the Windows installer (lilac, violet, green, red)
B=$'\033[1m'; R=$'\033[0m'; DIM=$'\033[38;5;245m'; LIL=$'\033[38;5;183m'; VIO=$'\033[38;5;141m'
GRN=$'\033[38;5;78m'; RED=$'\033[38;5;203m'; CLR=$'\r\033[K'
NAME=""
row()  { NAME="$1"; printf '%s  %s\xe2\x97\x8c%s  %s%-16s%s %s%s%s' "$CLR" "$DIM" "$R" "$B" "$NAME" "$R" "$DIM" "$2" "$R"; }   # working
done_() { printf '%s  %s\xe2\x9c\x93%s  %s%-16s%s %s%s%s\n' "$CLR" "$GRN" "$R" "$B" "$NAME" "$R" "$GRN" "$1" "$R"; }       # done
die()  {
  printf '%s  %s\xe2\x9c\x95%s  %s%-16s%s %sdidn'"'"'t work%s\n\n' "$CLR" "$RED" "$R" "$B" "$NAME" "$R" "$RED" "$R"
  printf '  %s%s%s\n' "$RED" "$1" "$R"
  [ "$LOG" != /dev/null ] && printf '  %sWhat happened is in %s%s\n' "$DIM" "$LOG" "$R"
  printf '\n  Run the installer again any time: anything already done is skipped.\n\n'
  read -n 1 -s -r -p "  Press any key to close." </dev/tty 2>/dev/null; echo; exit 1
}
has()  { command -v "$1" >/dev/null 2>&1; }
short() { case "$1" in "$HOME"/*) printf '~%s' "${1#"$HOME"}" ;; *) printf '%s' "$1" ;; esac; }   # ~/ravyn, not /Users/you/ravyn
# run a long command quietly (output to the log) with a spinner on the row
quiet() {
  local note="$1"; shift
  echo "\$ $*" >>"$LOG"; "$@" >>"$LOG" 2>&1 & local pid=$! i=0
  local sp=('\xe2\xa0\x8b' '\xe2\xa0\x99' '\xe2\xa0\xb9' '\xe2\xa0\xb8' '\xe2\xa0\xbc' '\xe2\xa0\xb4' '\xe2\xa0\xa6' '\xe2\xa0\xa7' '\xe2\xa0\x87' '\xe2\xa0\x8f')
  while kill -0 $pid 2>/dev/null; do
    printf "%s  %s${sp[i++ % 10]}%s  %s%-16s%s %s%s%s" "$CLR" "$VIO" "$R" "$B" "$NAME" "$R" "$DIM" "$note" "$R"; sleep 0.12
  done
  wait $pid
}
HEAVY=$'\xe2\x94\x81'; LIGHT=$'\xe2\x94\x80'
times() { local s="" k=0; while [ $k -lt "$2" ]; do s="$s$1"; k=$((k + 1)); done; printf '%s' "$s"; }
# a progress bar for the ravyn download; a dropped connection carries on where it stopped
fetch() {
  local url="$1" out="$2" total got pct w=28 fill tries=0
  total="$(curl -sIL -H 'User-Agent: ravyn-setup' "$url" | tr -d '\r' | awk 'tolower($1)=="content-length:"{n=$2} END{print n+0}')"
  while :; do
    curl -sfL -C - -H 'User-Agent: ravyn-setup' -o "$out" "$url" 2>>"$LOG" & local pid=$!
    while kill -0 $pid 2>/dev/null; do
      got=$(stat -f%z "$out" 2>/dev/null || echo 0)
      if [ "${total:-0}" -gt 0 ]; then
        pct=$(( got * 100 / total )); fill=$(( pct * w / 100 ))
        printf '%s  %s\xe2\x97\x8c%s  %s%-16s%s %s%s%s%s %3d%%  %s%d MB%s' "$CLR" "$DIM" "$R" "$B" "$NAME" "$R" \
          "$VIO" "$(times "$HEAVY" "$fill")" "$DIM" "$(times "$LIGHT" $((w - fill)))" "$pct" "$DIM" $((got / 1048576)) "$R"
      else row "ravyn" "downloading... $((got / 1048576)) MB"; fi
      sleep 0.25
    done
    wait $pid && return 0
    got=$(stat -f%z "$out" 2>/dev/null || echo 0)
    [ "${total:-0}" -gt 0 ] && [ "$got" -ge "$total" ] && return 0
    tries=$((tries + 1)); [ $tries -ge 30 ] && return 1
    row "ravyn" "internet dropped, carrying on in 5 s..."; sleep 5
  done
}

clear
printf '\n  %s\xe2\x97\x86%s  %s%sravyn%s\n' "$VIO" "$R" "$B" "$LIL" "$R"
printf '     %sYour reel editor, with your AI agent inside.%s\n\n' "$DIM" "$R"
printf '     This installs what ravyn needs and skips anything you already have.\n'
printf '     %sThe first time takes 10 to 30 minutes (Whisper is a big download).%s\n\n' "$DIM" "$R"

DIR="${RAVYN_SETUP_DIR:-$HOME/ravyn}"
if [ -z "${RAVYN_SETUP_DIR:-}" ]; then
  printf '  %sINSTALL IN%s  %s\n' "$DIM" "$R" "$(short "$DIR")"
  read -r -p "  Press Enter, or type another folder: " ans </dev/tty
  [ -n "$ans" ] && DIR="${ans/#\~/$HOME}"
  printf '\033[1A%s\033[1A%s  %sINSTALL IN%s  %s\n' "$CLR" "$CLR" "$DIM" "$R" "$DIR"
fi
echo

# ---- 1. Homebrew (its own installer asks for your password, so it runs in the open)
NAME="Homebrew"
if has brew; then row "Homebrew" ""; done_ "already installed"
else
  printf '  %sHomebrew installs the rest. It will ask for your Mac password (typing shows nothing, that is normal).%s\n\n' "$DIM" "$R"
  /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)" </dev/tty || die "Homebrew didn't install. See docs/SETUP-MAC.md, Step 0."
  eval "$(/opt/homebrew/bin/brew shellenv 2>/dev/null || /usr/local/bin/brew shellenv 2>/dev/null)"
  has brew || die "Homebrew is installed but this window can't find it. Close it and run the installer again."
  # new Terminal windows find brew (and node, ffmpeg, your agent) too
  BREW="$(command -v brew)"; grep -qs "brew shellenv" "$HOME/.zprofile" || printf '\neval "$(%s shellenv)"\n' "$BREW" >> "$HOME/.zprofile"
  echo; row "Homebrew" ""; done_ "installed"
fi

NAME="Node.js";  row "Node.js" "checking..."
if has node; then done_ "already installed"; else quiet "installing..." brew install node || die "Node.js didn't install."; done_ "installed"; fi
NAME="ffmpeg";   row "ffmpeg" "checking..."
if has ffmpeg; then done_ "already installed"; else quiet "installing..." brew install ffmpeg || die "ffmpeg didn't install."; done_ "installed"; fi
# ---- Python + Whisper. A Mac often has two or three Pythons and Whisper is in at most one; there is
# also an unrelated pip package called "whisper". So: pick ONE Python Whisper supports on this Mac,
# make sure it has the real openai-whisper, load it once (the first load is slow), and save which
# Python it is, so ravyn uses exactly that one (lib/python.mjs reads python.txt).
# the real chip: uname -m says x86_64 when this Terminal runs in Intel mode (Rosetta) on an Apple chip
ARCH=x86_64; [ "$(sysctl -n hw.optional.arm64 2>/dev/null)" = "1" ] && ARCH=arm64
# run a Python in Apple chip mode on an Apple chip (else torch's Apple chip files won't load)
pyx() { local p="$1"; shift; if [ "$ARCH" = arm64 ] && arch -arm64 "$p" --version >/dev/null 2>&1; then arch -arm64 "$p" "$@"; else "$p" "$@"; fi; }
# 0 = real openai-whisper, 1 = none, 2 = the wrong "whisper" package (no import: torch is slow)
probe() { pyx "$1" -c "import importlib.util as u,sys,os
s=u.find_spec('whisper')
if s is None: sys.exit(1)
d=list(s.submodule_search_locations or [])
sys.exit(0 if d and os.path.exists(os.path.join(d[0],'transcribe.py')) else 2)" >/dev/null 2>&1; }
# torch (Whisper's engine) needs Python 3.9+, and on Intel Macs 3.12 or older (no newer Intel builds)
fits() { pyx "$1" -c "import sys; v=sys.version_info[:2]; sys.exit(0 if v>=(3,9) and ('$ARCH'=='arm64' or v<=(3,12)) else 1)" >/dev/null 2>&1; }
NAME="Python"; row "Python" "checking..."
CANDS="$(command -v python3 2>/dev/null) /opt/homebrew/bin/python3 /usr/local/bin/python3 /opt/homebrew/opt/python@3.12/bin/python3.12 /usr/local/opt/python@3.12/bin/python3.12"
xcode-select -p >/dev/null 2>&1 && CANDS="$CANDS /usr/bin/python3"   # without the developer tools this one pops a dialog
PY=""
for p in $CANDS; do if [ -x "$p" ] && fits "$p" && probe "$p"; then PY="$p"; break; fi; done   # one that already has Whisper
[ -z "$PY" ] && for p in $CANDS; do [ -x "$p" ] && fits "$p" && { PY="$p"; break; }; done
if [ -n "$PY" ]; then done_ "already installed ($(pyx "$PY" --version 2>&1 | tr -d '\r\n'))"
else
  if [ "$ARCH" = "arm64" ]; then quiet "installing..." brew install python || die "Python didn't install."; PY="$(brew --prefix)/bin/python3"
  else quiet "installing Python 3.12..." brew install python@3.12 || die "Python didn't install."; PY="$(brew --prefix)/opt/python@3.12/bin/python3.12"; fi
  fits "$PY" || die "Python installed but it can't run Whisper on this Mac."
  done_ "installed ($(pyx "$PY" --version 2>&1 | tr -d '\r\n'))"
fi
PYX="$(pyx "$PY" -c 'import sys; print(sys.executable)' 2>/dev/null)"; [ -n "$PYX" ] && PY="$PYX"

NAME="Whisper"; row "Whisper" "checking..."
probe "$PY"; HAS=$?
if [ $HAS -eq 2 ]; then
  quiet "removing an unrelated package also called whisper..." pyx "$PY" -m pip uninstall -y whisper
  probe "$PY"; HAS=$?
fi
if [ $HAS -eq 0 ]; then WNOTE="already installed"
else
  EXTRA=""; [ "$ARCH" != "arm64" ] && EXTRA="numpy<2"   # Intel: the last torch build needs numpy 1
  quiet "installing: the big one, 10 to 20 minutes..." pyx "$PY" -m pip install --user openai-whisper $EXTRA \
    || quiet "installing: the big one, 10 to 20 minutes..." pyx "$PY" -m pip install --user --break-system-packages openai-whisper $EXTRA \
    || die "Whisper didn't install. Run: $PY -m pip install --user --break-system-packages openai-whisper"
  probe "$PY" || die "Whisper installed but this Python can't find it ($PY)."
  WNOTE="installed"
fi
# Intel: the last torch build breaks on numpy 2 ("Numpy is not available" at the first transcription)
if [ "$ARCH" != "arm64" ] && ! pyx "$PY" -c "import numpy,sys; sys.exit(0 if int(numpy.__version__.split('.')[0])<2 else 1)" >/dev/null 2>&1; then
  quiet "fixing numpy for Intel Macs..." pyx "$PY" -m pip install --user "numpy<2" \
    || quiet "fixing numpy for Intel Macs..." pyx "$PY" -m pip install --user --break-system-packages "numpy<2"
fi
# load it once here: the first load is the slow one, and a broken install shows up now, not in ravyn
quiet "getting it ready (the first start takes a minute or two)..." pyx "$PY" -c "import whisper" \
  || die "Whisper is installed but won't start: $(tail -1 "$LOG" 2>/dev/null)"
mkdir -p "$HOME/Library/Application Support/ravyn" && printf '%s' "$PY" > "$HOME/Library/Application Support/ravyn/python.txt"
done_ "$WNOTE"
NAME="Google Chrome"; row "Google Chrome" "checking..."
if [ -d "/Applications/Google Chrome.app" ] || [ -d "$HOME/Applications/Google Chrome.app" ]; then done_ "already installed"
elif quiet "installing..." brew install --cask google-chrome; then done_ "installed"
else printf '%s  %s\xe2\x80\xa2%s  %s%-16s%s %sdidn'"'"'t install: renders can still use their own browser%s\n' "$CLR" "$DIM" "$R" "$B" "$NAME" "$R" "$DIM" "$R"; fi

# ---- ravyn itself
NAME="ravyn"; row "ravyn" "checking..."
is_kit() { [ -f "$1/studio/ravyn/server.mjs" ]; }
if is_kit "$DIR"; then done_ "already here: keeping it (it updates itself)"
else
  [ -d "$DIR" ] && [ -n "$(ls -A "$DIR" 2>/dev/null)" ] && die "$DIR already has other files in it. Run the installer again and pick an empty folder."
  TMP="$(mktemp -d)"
  ZIP="${RAVYN_SETUP_ZIP:-}"
  if [ -z "$ZIP" ]; then
    URL="${RAVYN_SETUP_URL:-}"
    # the kit by name: a release can carry other zips, never take the first .zip blindly
    [ -z "$URL" ] && URL="$(curl -fsSL -H 'User-Agent: ravyn-setup' "https://api.github.com/repos/$REPO/releases/latest" | grep -o '"browser_download_url": *"[^"]*/ravyn-reel-kit\.zip"' | head -1 | sed 's/.*"\(http[^"]*\)"/\1/')"
    [ -z "$URL" ] && URL="https://github.com/$REPO/releases/latest/download/ravyn-reel-kit.zip"
    ZIP="$HOME/Library/Caches/ravyn-download.zip"; mkdir -p "$(dirname "$ZIP")"
    fetch "$URL" "$ZIP" || die "The download keeps stopping. Check your internet and run the installer again: it carries on where it stopped."
  fi
  row "ravyn" "unpacking..."
  # unzip exits 1 on warnings only (an older zip made on Windows has "\" paths): that still unpacked
  unzip -q "$ZIP" -d "$TMP/x" >>"$LOG" 2>&1; [ $? -le 1 ] || { [ -z "${RAVYN_SETUP_ZIP:-}" ] && rm -f "$ZIP"; die "The download came out broken. Run the installer again to download it fresh."; }
  ROOT="$TMP/x"
  # a GitHub source zip has one top folder; a ravyn release zip has the files at the top
  while ! is_kit "$ROOT" && [ "$(ls -A "$ROOT" | wc -l | tr -d ' ')" = "1" ] && [ -d "$ROOT/$(ls -A "$ROOT")" ]; do ROOT="$ROOT/$(ls -A "$ROOT")"; done
  is_kit "$ROOT" || { [ -z "${RAVYN_SETUP_ZIP:-}" ] && rm -f "$ZIP"; die "The download isn't a ravyn kit. Run the installer again in a minute."; }
  mkdir -p "$(dirname "$DIR")"; rmdir "$DIR" 2>/dev/null
  mv "$ROOT" "$DIR" || die "Couldn't move ravyn into $DIR."
  rm -rf "$TMP"; [ -z "${RAVYN_SETUP_ZIP:-}" ] && rm -f "$ZIP"
  done_ "installed in $(short "$DIR")"
fi
# downloaded files are marked by macOS; ravyn's own launchers must run without a warning
xattr -dr com.apple.quarantine "$DIR" 2>/dev/null
chmod +x "$DIR/ravyn.app/Contents/MacOS/ravyn" "$DIR/Open ravyn.command" "$DIR/Render example.command" 2>/dev/null

NAME="Applications"; row "Applications" "adding ravyn..."
mkdir -p "$HOME/Library/Application Support/ravyn" && printf '%s' "$DIR" > "$HOME/Library/Application Support/ravyn/kit.txt"
APPS="/Applications"; [ -w "$APPS" ] || APPS="$HOME/Applications"; mkdir -p "$APPS"
if rm -rf "$APPS/ravyn.app" && cp -R "$DIR/ravyn.app" "$APPS/ravyn.app"; then done_ "ravyn is in Launchpad and Spotlight"
else printf '%s  %s\xe2\x80\xa2%s  %s%-16s%s %scouldn'"'"'t add it: open ravyn from %s%s\n' "$CLR" "$DIM" "$R" "$B" "$NAME" "$R" "$DIM" "$DIR" "$R"; fi

printf '\n  %s%sravyn is ready.%s Opening it now. Next time: Spotlight (Cmd+Space), type ravyn.\n\n' "$GRN" "$B" "$R"
printf '  %s%s%s\n' "$DIM" "$(times "$LIGHT" 64)" "$R"
printf '  %sCrafted by @rahmanbuilds%s  %srahmanbuilds.com  \xc2\xb7  free to use, not for resale%s\n\n' "$LIL" "$R" "$DIM" "$R"
[ "${RAVYN_SETUP_NOLAUNCH:-}" = "1" ] || open "$APPS/ravyn.app" 2>/dev/null || open "$DIR/ravyn.app"
sleep 2
