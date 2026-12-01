# Setup (Mac)

About 20 minutes, once. You install five free things, then open this folder in Claude Code.
Already use Claude Code? Skip to **Step 6**. On Windows? See `docs/SETUP.md`.

Every command below goes in **Terminal**: press Cmd+Space, type `terminal`, press Enter.
Paste a command, press Enter, wait until it finishes, then the next one.

## Step 0: Homebrew (installs the rest for you)

Skip this if `brew --version` already prints a version.

```bash
/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
```

When it finishes it prints two or three lines under **Next steps**. Paste those too, so Terminal
can find `brew`. Then close and reopen Terminal.

## Step 1: Node.js (runs ravyn and the tools)

```bash
brew install node
```

## Step 2: ffmpeg (reads and writes video)

```bash
brew install ffmpeg
```

## Step 3: Python + Whisper (turns your voice into timed words)

```bash
brew install python
pip3 install openai-whisper
```

This one is big (it brings PyTorch). Let it run. If `pip3` says the environment is
"externally managed", use this instead:

```bash
pip3 install --user --break-system-packages openai-whisper
```

ravyn uses `python3` on a Mac. To pick a different Python, start ravyn with `PYTHON=/path/to/python`.

## Step 4: Google Chrome

Renders use a headless Chrome. If you already have Chrome, skip this.

```bash
brew install --cask google-chrome
```

## Step 5: Claude Code

```bash
curl -fsSL https://claude.ai/install.sh | bash
```

Then run `claude` once and log in. A Claude Pro or Max plan works.

## Step 6: open the kit

1. Unzip the kit somewhere easy, for example `Documents/reel-studio`. The first time you open
   `ravyn.app`, macOS asks if ravyn may use that folder: press **Allow**.
2. In Terminal:
   ```bash
   cd ~/Documents/reel-studio
   claude
   ```
3. Say: **"Read CLAUDE.md and help me fill in the About me section."** Claude asks you a few
   questions and fills it in with you. Do this first: it is what makes the scripts sound like you.

## Step 7: check everything works

Ask Claude: **"Run the setup check."** Or double-click **`Render example.command`** in the kit
folder. The first time, the Mac may say it can't open it: right-click the file, choose **Open**,
then **Open** again. After that a double-click works.

Or run it yourself:

```bash
node --version          # v18 or newer
ffmpeg -version         # any version
python3 --version       # 3.10 or newer
python3 -c "import whisper; print('whisper ok')"
cd studio
npm test                # ravyn's tests: every line should say passed
node assets/example/build.mjs                  # builds the example reel in ravyn
node ravyn/cli.mjs render example-kit-tour --workers 2   # renders it (a few minutes)
```

If `renders/example-kit-tour-v1.mp4` plays and matches `docs/example-reel.mp4`, everything works.
Then double-click **`Open ravyn.command`** in the kit folder (or run `node ravyn/server.mjs` in
`studio` and go to http://localhost:3140). Close the Terminal window, or press Ctrl+C in it, to stop it.

In ravyn, every shortcut that says Ctrl works with Cmd too.

## Your first reel

Ask Claude: **"Make my first reel. Walk me through it."** It runs the whole loop with you: a
topic, a script, what to record, the board, the build, your review in ravyn, the render.

## Something broke?

| You see | Fix |
|---|---|
| `command not found: node` (or ffmpeg) | close and reopen Terminal; if it still fails, run that step's `brew install` again |
| `command not found: brew` | paste the **Next steps** lines from Step 0, then reopen Terminal |
| `No module named 'whisper'` | `pip3 install openai-whisper`, then reopen Terminal |
| "can't be opened because it is from an unidentified developer" | right-click the `.command` file, choose Open, then Open |
| `Permission denied` on a `.command` file | in Terminal: `chmod +x "Open ravyn.command" "Render example.command"` |
| A render stops halfway or is very slow | render with `--workers 1` on an older Mac; close other heavy apps |
| `EPERM: operation not permitted, uv_cwd` in ravyn.log | macOS blocked ravyn from Documents, Desktop or Downloads. When it asks, press **Allow**. Or: System Settings > Privacy & Security > Files and Folders > ravyn, switch it on. Or move the kit folder straight into your home folder (`mv ~/Documents/reel-studio ~/reel-studio`). `Open ravyn.command` works meanwhile (it runs through Terminal) |
| ravyn says the port is in use | it is already running in another window, or use `node ravyn/server.mjs 3141` |

Still stuck? See `docs/SUPPORT.md`.
