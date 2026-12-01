// ravyn-setup.exe: the one download for Windows. Pick a folder (your home folder by default) and
// press Install. It installs what ravyn needs that you don't have yet (Node.js, ffmpeg, Python +
// Whisper, Chrome) with Windows' own installer (winget), downloads the latest ravyn from GitHub into
// your folder, adds Desktop and Start menu shortcuts, and opens ravyn. Anything already there is
// skipped. Nothing is sent anywhere except the downloads themselves.
// Test hooks: RAVYN_SETUP_ZIP=<a local kit zip> instead of the GitHub download; RAVYN_SETUP_NOLAUNCH=1;
// RAVYN_SETUP_DIR=<folder> (where to install); RAVYN_SETUP_CHECKONLY=1 (say what it would install, install nothing);
// RAVYN_SETUP_LINKS=<folder> (shortcuts go there); RAVYN_SETUP_AUTO=<log file> (press Install by itself, write the log, close).
// Build: node studio/ravyn/app/build.mjs (the C# compiler that ships with Windows).
using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

static class Setup {
  const string REPO = "RahmanBuildsAI/ravyn-reel-kit";
  static Form form; static TextBox where, logBox; static Button go, browse; static Label status;
  static bool failed;
  static string Env(string k) { return Environment.GetEnvironmentVariable(k); }

  [STAThread]
  static void Main() {
    ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12;
    Application.EnableVisualStyles();
    var dark = Color.FromArgb(17, 17, 20); var ink = Color.FromArgb(236, 236, 242); var lilac = Color.FromArgb(201, 184, 255);
    form = new Form { Text = "Install ravyn", Width = 620, Height = 560, StartPosition = FormStartPosition.CenterScreen, BackColor = dark, ForeColor = ink, FormBorderStyle = FormBorderStyle.FixedSingle, MaximizeBox = false, Font = new Font("Segoe UI", 10f) };
    try { form.Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }
    var title = new Label { Text = "Install ravyn", Font = new Font("Segoe UI Semibold", 18f), Left = 24, Top = 18, Width = 560, Height = 40, ForeColor = ink };
    var sub = new Label { Text = "Your reel editor, with your AI agent inside. This installs what ravyn needs (Node.js, ffmpeg, Python + Whisper, Chrome), skips anything you already have, and opens ravyn when it's done.", Left = 24, Top = 60, Width = 560, Height = 48, ForeColor = Color.FromArgb(170, 166, 185) };
    var lbl = new Label { Text = "Install ravyn in (your reels live here too):", Left = 24, Top = 118, Width = 560, Height = 22, ForeColor = lilac };
    where = new TextBox { Left = 24, Top = 142, Width = 452, Text = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "ravyn"), BackColor = Color.FromArgb(10, 10, 12), ForeColor = ink, BorderStyle = BorderStyle.FixedSingle };
    browse = new Button { Text = "Change...", Left = 484, Top = 140, Width = 100, Height = 30, FlatStyle = FlatStyle.Flat, ForeColor = ink };
    browse.Click += (s, e) => { using (var f = new FolderBrowserDialog { Description = "Pick where ravyn goes (a folder named ravyn is made inside it)", ShowNewFolderButton = true }) if (f.ShowDialog() == DialogResult.OK) where.Text = Path.Combine(f.SelectedPath, "ravyn"); };
    go = new Button { Text = "Install", Left = 24, Top = 184, Width = 560, Height = 42, FlatStyle = FlatStyle.Flat, BackColor = Color.FromArgb(40, 30, 70), ForeColor = Color.White, Font = new Font("Segoe UI Semibold", 11f) };
    go.FlatAppearance.BorderColor = lilac;
    status = new Label { Text = "Takes 10 to 30 minutes the first time (Whisper is a big download). Windows may ask for permission once or twice: say yes.", Left = 24, Top = 234, Width = 560, Height = 40, ForeColor = Color.FromArgb(170, 166, 185) };
    logBox = new TextBox { Left = 24, Top = 278, Width = 560, Height = 220, Multiline = true, ReadOnly = true, ScrollBars = ScrollBars.Vertical, BackColor = Color.FromArgb(10, 10, 12), ForeColor = Color.FromArgb(200, 196, 214), BorderStyle = BorderStyle.FixedSingle, Font = new Font("Consolas", 9f) };
    form.Controls.AddRange(new Control[] { title, sub, lbl, where, browse, go, status, logBox });
    go.Click += (s, e) => { go.Enabled = false; browse.Enabled = false; where.ReadOnly = true; new Thread(Install) { IsBackground = true }.Start(); };
    if (!string.IsNullOrEmpty(Env("RAVYN_SETUP_DIR"))) where.Text = Env("RAVYN_SETUP_DIR");
    if (!string.IsNullOrEmpty(Env("RAVYN_SETUP_AUTO"))) form.Shown += (s, e) => go.PerformClick();
    Application.Run(form);
  }

  /* ---------------------------------------------------------------- the install */
  static void Install() {
    string dir = null; form.Invoke((Action)(() => dir = where.Text.Trim()));
    try {
      Log("Installing ravyn in " + dir);
      if (!HasWinget()) { Fail("Windows' installer (winget) isn't on this PC. Install \"App Installer\" from the Microsoft Store, then run this setup again."); return; }
      Step("Node.js (runs ravyn)", () => Ver("node", "--version", "v"), "OpenJS.NodeJS.LTS");
      Step("ffmpeg (reads and writes video)", () => Ver("ffmpeg", "-version", "ffmpeg version"), "Gyan.FFmpeg");
      Step("Python (runs Whisper)", () => Ver("python", "--version", "Python 3"), "Python.Python.3.11");
      Whisper();
      Step("Google Chrome (draws every frame of a render)", HasChrome, "Google.Chrome");
      if (failed) return;
      string kit = GetRavyn(dir); if (kit == null) return;
      if (Env("RAVYN_SETUP_CHECKONLY") != "1") Remember(kit);
      Shortcuts(kit);
      Say("Done. ravyn is installed in " + kit);
      Log("\r\nDone. Opening ravyn. Next time, use the ravyn shortcut on your Desktop or in the Start menu.");
      if (Environment.GetEnvironmentVariable("RAVYN_SETUP_NOLAUNCH") != "1") {
        Process.Start(new ProcessStartInfo(Path.Combine(kit, "ravyn.exe")) { WorkingDirectory = kit, UseShellExecute = true });
        Thread.Sleep(1500); form.Invoke((Action)(() => form.Close()));
      } else form.Invoke((Action)(() => { go.Text = "Installed"; if (!string.IsNullOrEmpty(Env("RAVYN_SETUP_AUTO"))) form.Close(); }));
    } catch (Exception ex) { Fail("Something went wrong: " + ex.Message); }
  }

  /* a tool: there already? skip. Else install it with winget, then check again */
  static void Step(string name, Func<bool> has, string wingetId) {
    if (failed) return;
    Say("Checking " + name + "...");
    if (has()) { Log("OK  " + name + ": already installed"); return; }
    if (Env("RAVYN_SETUP_CHECKONLY") == "1") { Log("--  " + name + ": would install (winget " + wingetId + ")"); return; }
    Log("..  " + name + ": installing (winget " + wingetId + ")");
    Say("Installing " + name + "...");
    int code = Run("winget", "install -e --id " + wingetId + " --silent --accept-source-agreements --accept-package-agreements", 40);
    RefreshPath();
    if (has()) { Log("OK  " + name + ": installed"); return; }
    if (code == 0) { Log("OK  " + name + ": installed (it shows up after a restart of your PC if ravyn can't find it)"); return; }
    Fail(name + " didn't install (code " + code + "). Install it by hand with docs\\SETUP.md, then run this setup again.");
  }
  static void Whisper() {
    if (failed) return;
    Say("Checking Whisper (turns your voice into timed words)...");
    if (Run("python", "-c \"import whisper\"", 2, true) == 0) { Log("OK  Whisper: already installed"); return; }
    if (Env("RAVYN_SETUP_CHECKONLY") == "1") { Log("--  Whisper: would install (pip install openai-whisper)"); return; }
    Log("..  Whisper: installing (pip install openai-whisper). This one is big (a few GB) and takes a while.");
    Say("Installing Whisper. This is the big one: it can take 10 to 20 minutes...");
    int code = Run("python", "-m pip install --upgrade openai-whisper", 60);
    if (Run("python", "-c \"import whisper\"", 2, true) == 0) { Log("OK  Whisper: installed"); return; }
    Fail("Whisper didn't install (code " + code + "). Run  python -m pip install openai-whisper  in a terminal, then run this setup again.");
  }

  /* ---------------------------------------------------------------- ravyn itself */
  static bool IsKit(string d) { try { return File.Exists(Path.Combine(d, "studio", "ravyn", "server.mjs")); } catch { return false; } }
  static string GetRavyn(string dir) {
    if (IsKit(dir)) { Log("OK  ravyn is already in " + dir + ": keeping it (it updates itself from inside ravyn)"); return dir; }
    if (Directory.Exists(dir) && Directory.GetFileSystemEntries(dir).Length > 0) { Fail("The folder " + dir + " already has other files in it. Pick an empty folder (or a new name) and press Install again."); Unlock(); return null; }
    string zip = Environment.GetEnvironmentVariable("RAVYN_SETUP_ZIP");
    string tmp = Path.Combine(Path.GetTempPath(), "ravyn-setup-" + DateTime.Now.Ticks);
    Directory.CreateDirectory(tmp);
    if (string.IsNullOrEmpty(zip)) {
      Say("Downloading ravyn from GitHub...");
      string url = LatestZip(); if (url == null) { Fail("Couldn't find the ravyn download on GitHub. Check your internet and run this setup again."); return null; }
      zip = Path.Combine(tmp, "ravyn.zip");
      using (var wc = new WebClient()) { wc.Headers.Add("User-Agent", "ravyn-setup"); wc.DownloadFile(url, zip); }
      Log("OK  downloaded ravyn (" + (new FileInfo(zip).Length / 1048576) + " MB)");
    } else Log("OK  using the local ravyn zip " + zip);
    Say("Unpacking ravyn...");
    string unpacked = Path.Combine(tmp, "x"); ZipFile.ExtractToDirectory(zip, unpacked);
    // a GitHub source zip has one top folder; a ravyn release zip has the files at the top
    string root = unpacked;
    while (!IsKit(root)) { var kids = Directory.GetDirectories(root); if (kids.Length != 1 || Directory.GetFiles(root).Length > 0) break; root = kids[0]; }
    if (!IsKit(root)) { Fail("The download isn't a ravyn kit. Try again later."); return null; }
    // an older ravyn (GitHub can serve the previous release for a minute after a new one) has no app
    if (!File.Exists(Path.Combine(root, "ravyn.exe"))) { Fail("GitHub sent an older ravyn. Wait a minute and press Install again."); Unlock(); return null; }
    Directory.CreateDirectory(Path.GetDirectoryName(dir));
    if (Directory.Exists(dir)) Directory.Delete(dir);   // empty (checked above)
    Directory.Move(root, dir);
    try { Directory.Delete(tmp, true); } catch { }
    Log("OK  ravyn is in " + dir);
    return dir;
  }
  static string LatestZip() {
    try {
      using (var wc = new WebClient()) {
        wc.Headers.Add("User-Agent", "ravyn-setup"); wc.Headers.Add("Accept", "application/vnd.github+json");
        string j = wc.DownloadString("https://api.github.com/repos/" + REPO + "/releases/latest");
        var m = Regex.Match(j, "\"browser_download_url\"\\s*:\\s*\"([^\"]+\\.zip)\""); if (m.Success) return m.Groups[1].Value;
        m = Regex.Match(j, "\"zipball_url\"\\s*:\\s*\"([^\"]+)\""); return m.Success ? m.Groups[1].Value : null;
      }
    } catch (Exception ex) { Log("!!  GitHub: " + ex.Message); return null; }
  }
  static void Remember(string kit) {
    try { string f = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "ravyn", "kit.txt"); Directory.CreateDirectory(Path.GetDirectoryName(f)); File.WriteAllText(f, kit); } catch { }
  }
  static void Shortcuts(string kit) {
    string exe = Path.Combine(kit, "ravyn.exe");
    var places = string.IsNullOrEmpty(Env("RAVYN_SETUP_LINKS")) ? new[] { Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), Environment.GetFolderPath(Environment.SpecialFolder.Programs) } : new[] { Env("RAVYN_SETUP_LINKS") };
    foreach (var place in places) {
      string lnk = Path.Combine(place, "ravyn.lnk");
      string ps = "$s=(New-Object -ComObject WScript.Shell).CreateShortcut('" + lnk.Replace("'", "''") + "');$s.TargetPath='" + exe.Replace("'", "''") + "';$s.WorkingDirectory='" + kit.Replace("'", "''") + "';$s.IconLocation='" + exe.Replace("'", "''") + ",0';$s.Description='ravyn, the reel editor';$s.Save()";
      Run("powershell", "-NoProfile -NonInteractive -Command \"" + ps.Replace("\"", "\\\"") + "\"", 1, true);
    }
    Log("OK  shortcuts on your Desktop and in the Start menu");
  }

  /* ---------------------------------------------------------------- helpers */
  static bool HasWinget() { return Run("winget", "--version", 1, true) == 0; }
  static bool HasChrome() {
    string pf = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), pf86 = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), la = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
    foreach (var f in new[] { Path.Combine(pf, @"Google\Chrome\Application\chrome.exe"), Path.Combine(pf86, @"Google\Chrome\Application\chrome.exe"), Path.Combine(la, @"Google\Chrome\Application\chrome.exe") }) if (File.Exists(f)) return true;
    return false;
  }
  static bool Ver(string exe, string args, string starts) { string o; return Run(exe, args, 1, true, out o) == 0 && o.Trim().StartsWith(starts, StringComparison.OrdinalIgnoreCase); }
  static int Run(string exe, string args, int minutes, bool quiet = false) { string o; return Run(exe, args, minutes, quiet, out o); }
  static int Run(string exe, string args, int minutes, bool quiet, out string output) {
    output = "";
    try {
      var si = new ProcessStartInfo(exe, args) { UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true, RedirectStandardError = true };
      var p = new Process { StartInfo = si }; var sb = new System.Text.StringBuilder();
      DataReceivedEventHandler h = (s, e) => { if (e.Data == null) return; lock (sb) sb.AppendLine(e.Data); if (!quiet && e.Data.Trim().Length > 0 && !Regex.IsMatch(e.Data, @"^[\s\-\\|/]*\d*%?\s*$")) Log("    " + e.Data.Trim()); };
      p.OutputDataReceived += h; p.ErrorDataReceived += h;
      p.Start(); p.BeginOutputReadLine(); p.BeginErrorReadLine();
      if (!p.WaitForExit(minutes * 60000)) { try { p.Kill(); } catch { } return -2; }
      p.WaitForExit(); output = sb.ToString(); return p.ExitCode;
    } catch { return -1; }
  }
  /* a new install changes PATH in the registry: read it again so the next step finds it */
  static void RefreshPath() {
    try {
      string m = (string)Registry.LocalMachine.OpenSubKey(@"SYSTEM\CurrentControlSet\Control\Session Manager\Environment").GetValue("Path", "", RegistryValueOptions.None);
      string u = (string)(Registry.CurrentUser.OpenSubKey("Environment").GetValue("Path", "") ?? "");
      Environment.SetEnvironmentVariable("PATH", m + ";" + u);
    } catch { }
  }
  static void Log(string line) {
    try { form.Invoke((Action)(() => { logBox.AppendText(line + "\r\n"); })); } catch { }
    try { if (!string.IsNullOrEmpty(Env("RAVYN_SETUP_AUTO"))) File.AppendAllText(Env("RAVYN_SETUP_AUTO"), line + "\r\n"); } catch { }
  }
  static void Say(string line) { try { form.Invoke((Action)(() => { status.Text = line; })); } catch { } }
  static void Fail(string why) { failed = true; Log("!!  " + why); Say(why); if (!string.IsNullOrEmpty(Env("RAVYN_SETUP_AUTO"))) { try { form.BeginInvoke((Action)(() => form.Close())); } catch { } } try { form.Invoke((Action)(() => { status.ForeColor = Color.FromArgb(255, 138, 154); })); } catch { } }
  static void Unlock() { try { form.Invoke((Action)(() => { failed = false; go.Enabled = true; browse.Enabled = true; where.ReadOnly = false; status.ForeColor = Color.FromArgb(170, 166, 185); })); } catch { } }
}
