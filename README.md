<img src="studio/ravyn/ui/ravyn.svg" width="96" alt="ravyn">

# ravyn Reel Kit

**Script, edit, caption, cover and post short-form reels with Claude Code.** A complete content
system in one folder: a topic radar, a script factory, a real video editor (ravyn), 13 styles, and
the rules that keep the quality up. Free.

Made by [@rahmanbuilds](https://www.rahmanbuilds.com) · questions and help on
[Discord](https://discord.gg/6DbpJUj8GT)

![Every style in the kit](styles/ALL-STYLES.png)

**See it work:** [docs/example-reel.mp4](docs/example-reel.mp4) is a 26-second tour of the kit, made BY
the kit: an AI voice, two free photos, built in ravyn in the paper style. Its source is in
`studio/assets/example/`, and rendering it yourself is the setup test.

## What is inside

| | |
|---|---|
| **ravyn** (`studio/ravyn/`) | a Premiere-style editor in your browser: timeline, razor, keyframes, captions timed to your voice, review notes pinned to the frame, one-click render. One reel = one project file that you and Claude edit together |
| **5 skills** (`.claude/skills/`) | topic radar, reel script, reel build, video breakdown, taste learning. You talk, Claude follows the procedure |
| **13 styles** (`styles/`) | each with a full spec and a preview image. The default, **Window**, is made for creators who show their face |
| **The brain** (`CLAUDE.md`, `rules/`) | who you are, your rules, your taste. The kit gets better every reel because your reactions become rules |
| **The craft** (`docs/`) | hooks, script rules, editing craft, render traps, posts and covers, free sound effects |
| **Tools** (`studio/tools/`) | one command turns your video into timed words and jump cuts; one command turns HTML slides into PNGs |

## Install (the easy way)

Go to the **[latest release](../../releases/latest)** and download one file:

- **Windows:** `ravyn-setup.exe`. Double-click it, press **Install**. If Windows says "Windows protected your PC", click **More info**, then **Run anyway** (the app isn't signed yet).
- **Mac:** open **Terminal** (Cmd+Space, type Terminal, Enter), paste this line and press Enter. It may ask for your password once.
  ```
  bash <(curl -fsSL https://github.com/RahmanBuildsAI/ravyn-reel-kit/releases/latest/download/Install-ravyn-Mac.command)
  ```
  Prefer a file? Download `Install-ravyn-Mac.command`, run `chmod +x ~/Downloads/Install-ravyn-Mac.command` in Terminal, then double-click it. If your Mac says Apple could not verify it: click **Done**, open **System Settings > Privacy & Security**, scroll down, click **Open Anyway**, then open it again.

It installs what ravyn needs that you don't have yet (Node.js, ffmpeg, Python + Whisper, Chrome), puts
ravyn in a `ravyn` folder in your home folder (you can pick another), adds shortcuts and opens ravyn.
The first time takes 10 to 30 minutes, mostly Whisper. Then log in to your AI agent when ravyn asks.

## Quick start (by hand)

1. Install the free tools (about 20 minutes, once): **[Windows: docs/SETUP.md](docs/SETUP.md)** or
   **[Mac: docs/SETUP-MAC.md](docs/SETUP-MAC.md)**.
2. Open this folder in Claude Code (PowerShell on Windows, Terminal on a Mac):
   ```
   cd path/to/this/folder
   claude
   ```
3. Say: **"Read CLAUDE.md and help me fill in the About me section."**
4. Then: **"Make my first reel. Walk me through it."**

**Already recorded your voice?** In ravyn: **+ New reel > My voice is recorded**, drop in your voiceover (mp3,
wav, m4a, a voice memo) or a video of you talking. ravyn writes down what you said on your computer, Urdu in
Roman letters and English as English, cuts long pauses and lines you said twice, and your agent tidies it. Click
any word to fix it, then pick who makes the pictures: your footage, or your agent.

**No voiceover?** **+ New reel > No voiceover**: drop clips in (ravyn sorts them into folders and your agent cuts
them to the music), paste a script and choose to record it or put the words on screen, or start from just an
idea. Your agent shows your reel in 3 looks before it makes the board. The **Footage** key holds every reel's files.

**The ravyn app:** double-click **`ravyn.exe`** (Windows) or **`ravyn.app`** (Mac) in this folder. It starts
ravyn with no terminal, opens it in its own window, finds your agent and checks you are logged in (if not, the
Setup check has a **Log in** button). Close the window to quit; if your agent is mid-task, ravyn finishes it in
the tray first. On Windows, the tray icon has Open ravyn, the kit folder, the log, and Quit.

Or the old way: double-click **`Open ravyn.bat`** on Windows or **`Open ravyn.command`** on
a Mac (it opens http://localhost:3140 in your browser; keep its window open while you edit). To test
your setup in one click, double-click **`Render example.bat`** (Mac: **`Render example.command`**).
On a Mac, the first time: right-click the file, choose Open, then Open.

Already use Claude Code? Steps 2 to 4 are all you need, plus `ffmpeg`, Node 18+ and
`pip install openai-whisper` (`pip3` on a Mac).

## Do it all from ravyn (no terminal)

Not comfortable with a terminal? After setup, double-click **`Open ravyn.bat`** (Mac:
**`Open ravyn.command`**) and stay in the browser:

- **Setup** (top bar) shows a green tick for every tool, and how to fix any red one.
- **+ New reel** walks you through one reel, one button per step: topic, script, record (drop
  your video in), prepare, style, board, build, review and render. Each step turns green by itself.
- **The Agent panel** (under your notes) sends your request to your AI agent: type it in plain
  words, or press **Apply my notes**, **Check it and fix problems**, **3-second test render**.
- **Rules** (top bar) picks the style for new reels and switches any rule on or off. Your agent
  follows the switches; your own taste (`rules/TASTE.md`) always wins.

**Which agents work:** ravyn finds them on its own, including the copy inside your editor's
plugin. **Claude Code, Codex** and **Command Code** (beta) work inside ravyn: every step shows
there. Editor agents (**Antigravity, Cursor, Copilot in VS Code**) only take requests typed into
their own chat, so ravyn copies the request and brings the editor forward: press Ctrl+V (Cmd+V on a Mac), Enter.
Any other terminal agent: **Add another agent** and type its command. Anything else: **Copy and
paste**. Other agents read [AGENTS.md](AGENTS.md).

## Updates

ravyn checks for a newer version once a day when it opens (or now: gear menu > **Check for updates**).
When there is one, a bar says so: **Update now**, **What's new** or **Later**. Nothing changes until you
press Update now. It never touches your own work (your reels, scripts, recordings, `CLAUDE.md`, your
taste rules or the styles your agent made for you), keeps the old files as a backup in
`studio/.ravyn/update/`, and restarts ravyn by itself. A git clone updates with `git pull` instead.

## How one reel gets made

```
find a topic  ->  write the script  ->  record yourself  ->  ingest
     ->  still board of every scene  ->  your notes  ->  ONE build in ravyn
     ->  review in ravyn, notes on the frame  ->  3-second test  ->  render  ->  cover  ->  post
```

| You say | What happens |
|---|---|
| "find me a topic" | searches your niche, scores every story, writes a brief with sources |
| "write a reel about X" | 12 hooks, the best one wins, a beat-by-beat script, captions, post copy |
| `node tools/ingest.mjs 1` | your take becomes timed words, jump cuts and a clean copy |
| "build reel 1" | a still board first, then the cut in ravyn after your notes |
| "break down this video" | any reference reel becomes measured numbers and a new style |
| "I hate that transition" | becomes a rule, after your yes, so it never happens again |

## The styles

| Style | For | |
|---|---|---|
| **window** | facecam reels: your camera is a window that changes shape | the default |
| paper | clean, warm, paper-white explainers with objects that visit one stage | |
| orbit | a story that is really a system, five bodies that light up in turn | |
| cursor | screen walkthroughs: a real page, a cursor that clicks, drawn arrows | |
| collage | printed-collage dioramas, halftone, a camera that never stops | |
| camera | everything inside one glowing viewfinder | |
| cinema | lit hero objects in depth, like a product film | |
| headline | talking head with bold words rising above it | |
| world | a story told inside one cinematic 3D world, the camera returning under new light | |
| dusk | flat 2D scenes with depth at dusk, one literal picture per spoken line | |
| zebra | 16:9 YouTube commentary with a webcam host | 16:9 |
| big-number | carousel posts led by one huge number | 4:5 post |
| steps | editorial step-by-step carousels | 4:5 post |

Each folder has `STYLE.md` (the full spec) and `preview.png`. To make your own style from any
reel you love, use the `video-breakdown` skill.

## Folder map

```
ravyn.exe, ravyn.app     double-click: the ravyn app (Windows, Mac)
Open ravyn.bat           double-click: opens the editor in your browser (Windows)
Open ravyn.command       the same, on a Mac
Render example.bat       double-click: renders the example reel, your setup test (Windows)
Render example.command   the same, on a Mac
CLAUDE.md, AGENTS.md     the brain (fill in About me first)
rules/                   your taste: TASTE.md (confirmed), PENDING.md (waiting for your yes)
.claude/skills/          the procedures
styles/                  the styles
docs/                    setup and craft
scripts/  briefs/        your scripts and topic briefs
studio/                  the video project: ravyn/, tools/, fonts/, sfx/, assets/, projects/, renders/
```

## Licence

Free to use, not for resale. Use it for anything, including paid client work, and the videos you
make are yours to sell. You may not sell the kit itself or charge for it. Full terms in
[LICENSE](LICENSE). Fonts are SIL Open Font License and preview photos are CC0: details in
[CREDITS.md](CREDITS.md).
