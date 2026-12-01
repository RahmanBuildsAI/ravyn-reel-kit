#!/bin/bash
# Install ravyn (Mac): the one download for a Mac. Double-click it (the first time: right-click >
# Open > Open). It installs what ravyn needs that you don't have yet (Homebrew, Node.js, ffmpeg,
# Python + Whisper, Chrome), downloads the latest ravyn from GitHub into ~/ravyn (or a folder you
# pick), puts ravyn in your Applications, and opens it. Anything already there is skipped.
# Test hooks: RAVYN_SETUP_ZIP=<a local kit zip>, RAVYN_SETUP_DIR=<folder>, RAVYN_SETUP_NOLAUNCH=1.
set -u
REPO="RahmanBuildsAI/ravyn-reel-kit"
export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.local/bin:$PATH"
ok()   { printf '  \033[32mOK\033[0m  %s\n' "$1"; }
step() { printf '\n\033[35m%s\033[0m\n' "$1"; }
die()  { printf '\n  \033[31m%s\033[0m\n\n' "$1"; read -n 1 -s -r -p "  Press any key to close."; exit 1; }
has()  { command -v "$1" >/dev/null 2>&1; }

clear
printf '\n  \033[1mInstall ravyn\033[0m\n  Your reel editor, with your AI agent inside.\n  Crafted by @rahmanbuilds (rahmanbuilds.com). Free to use, not for resale.\n\n'
printf '  This installs what ravyn needs and skips anything you already have.\n'
printf '  The first time takes 10 to 30 minutes (Whisper is a big download).\n'
printf '  Your Mac may ask for your password once (for Homebrew).\n\n'

DIR="${RAVYN_SETUP_DIR:-$HOME/ravyn}"
if [ -z "${RAVYN_SETUP_DIR:-}" ]; then
  read -r -p "  Install ravyn in $DIR ? Press Enter, or type another folder: " ans
  [ -n "$ans" ] && DIR="${ans/#\~/$HOME}"
fi

step "1. Homebrew (installs the rest)"
if has brew; then ok "already installed"
else
  /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)" || die "Homebrew didn't install. See docs/SETUP-MAC.md, Step 0."
  eval "$(/opt/homebrew/bin/brew shellenv 2>/dev/null || /usr/local/bin/brew shellenv 2>/dev/null)"
  has brew && ok "installed" || die "Homebrew is installed but this window can't find it. Close it and open Install ravyn again."
fi

step "2. Node.js (runs ravyn)";     if has node;   then ok "already installed"; else brew install node   || die "Node.js didn't install."; ok "installed"; fi
step "3. ffmpeg (reads and writes video)"; if has ffmpeg; then ok "already installed"; else brew install ffmpeg || die "ffmpeg didn't install."; ok "installed"; fi
step "4. Python (runs Whisper)";    if has python3; then ok "already installed"; else brew install python || die "Python didn't install."; ok "installed"; fi
step "5. Whisper (turns your voice into timed words)"
if python3 -c "import whisper" >/dev/null 2>&1; then ok "already installed"
else
  echo "  Installing. This is the big one (a few GB): it can take 10 to 20 minutes."
  python3 -m pip install --user openai-whisper || python3 -m pip install --user --break-system-packages openai-whisper || die "Whisper didn't install. Run: pip3 install openai-whisper"
  python3 -c "import whisper" >/dev/null 2>&1 && ok "installed" || die "Whisper installed but Python can't find it. See docs/SETUP-MAC.md, Step 3."
fi
step "6. Google Chrome (draws every frame of a render)"
if [ -d "/Applications/Google Chrome.app" ] || [ -d "$HOME/Applications/Google Chrome.app" ]; then ok "already installed"
else brew install --cask google-chrome && ok "installed" || echo "  Chrome didn't install. Renders can still use their own browser."; fi

step "7. ravyn"
is_kit() { [ -f "$1/studio/ravyn/server.mjs" ]; }
if is_kit "$DIR"; then ok "already in $DIR: keeping it (it updates itself from inside ravyn)"
else
  [ -d "$DIR" ] && [ -n "$(ls -A "$DIR" 2>/dev/null)" ] && die "$DIR already has other files in it. Run Install ravyn again and pick an empty folder."
  TMP="$(mktemp -d)"
  ZIP="${RAVYN_SETUP_ZIP:-}"
  if [ -z "$ZIP" ]; then
    echo "  Downloading ravyn from GitHub..."
    URL="$(curl -fsSL -H 'User-Agent: ravyn-setup' "https://api.github.com/repos/$REPO/releases/latest" | grep -o '"browser_download_url": *"[^"]*\.zip"' | head -1 | sed 's/.*"\(http[^"]*\)"/\1/')"
    [ -z "$URL" ] && URL="$(curl -fsSL -H 'User-Agent: ravyn-setup' "https://api.github.com/repos/$REPO/releases/latest" | grep -o '"zipball_url": *"[^"]*"' | sed 's/.*"\(http[^"]*\)"/\1/')"
    [ -z "$URL" ] && die "Couldn't find the ravyn download on GitHub. Check your internet and try again."
    ZIP="$TMP/ravyn.zip"; curl -fL -H 'User-Agent: ravyn-setup' -o "$ZIP" "$URL" || die "The download didn't finish. Try again."
  fi
  # unzip exits 1 on warnings only (an older zip made on Windows has "\" paths): that still unpacked
  unzip -q "$ZIP" -d "$TMP/x"; [ $? -le 1 ] || die "Couldn't unpack the download."
  ROOT="$TMP/x"
  # a GitHub source zip has one top folder; a ravyn release zip has the files at the top
  while ! is_kit "$ROOT" && [ "$(ls -A "$ROOT" | wc -l | tr -d ' ')" = "1" ] && [ -d "$ROOT/$(ls -A "$ROOT")" ]; do ROOT="$ROOT/$(ls -A "$ROOT")"; done
  is_kit "$ROOT" || die "The download isn't a ravyn kit. Try again later."
  mkdir -p "$(dirname "$DIR")"; rmdir "$DIR" 2>/dev/null
  mv "$ROOT" "$DIR" || die "Couldn't move ravyn into $DIR."
  rm -rf "$TMP"
  ok "ravyn is in $DIR"
fi
# downloaded files are marked by macOS; ravyn's own launchers must run without a warning
xattr -dr com.apple.quarantine "$DIR" 2>/dev/null
chmod +x "$DIR/ravyn.app/Contents/MacOS/ravyn" "$DIR/Open ravyn.command" "$DIR/Render example.command" 2>/dev/null

step "8. ravyn in your Applications"
mkdir -p "$HOME/Library/Application Support/ravyn" && printf '%s' "$DIR" > "$HOME/Library/Application Support/ravyn/kit.txt"
APPS="/Applications"; [ -w "$APPS" ] || APPS="$HOME/Applications"; mkdir -p "$APPS"
rm -rf "$APPS/ravyn.app" && cp -R "$DIR/ravyn.app" "$APPS/ravyn.app" && ok "ravyn is in $APPS (open it from Launchpad or Spotlight)" || echo "  Couldn't add ravyn to $APPS. Open it from $DIR instead."

printf '\n  \033[32mDone.\033[0m ravyn is installed in %s\n  Opening ravyn. Next time, open it from Launchpad or Spotlight (type ravyn).\n\n' "$DIR"
[ "${RAVYN_SETUP_NOLAUNCH:-}" = "1" ] || open "$APPS/ravyn.app" 2>/dev/null || open "$DIR/ravyn.app"
sleep 2
