// ravyn.exe: double-click to open ravyn. No terminal, no commands.
//   1. finds Node.js (tells you how to get it if it is missing)
//   2. starts the ravyn server hidden, unless it is already running
//   3. opens ravyn in its own window (Chrome or Edge app window; else your browser)
//   4. sits in the tray: Open ravyn / Open the kit folder / Show the log / Quit ravyn
// Closing the window quits ravyn, unless your agent is still working: then it keeps going in the
// tray and tells you. ravyn itself checks your agent and your login on start (Setup check).
// Build: node studio/ravyn/app/build.mjs (uses the C# compiler that comes with Windows).
using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Threading;
using System.Windows.Forms;

static class Ravyn {
  static readonly int PORT = PortFromEnv();
  static int PortFromEnv() { int p; return int.TryParse(Environment.GetEnvironmentVariable("RAVYN_PORT"), out p) && p > 1000 && p < 65536 ? p : 3140; }   // RAVYN_PORT picks another port
  static readonly string URL = "http://localhost:" + PORT;          // what the window shows
  static readonly string API = "http://127.0.0.1:" + PORT;          // what the app checks (ravyn listens on 127.0.0.1; "localhost" may try IPv6 first)
  static string kit, studio, log;
  static Process server, window;
  static NotifyIcon tray;
  static bool quitting;
  static Control ui;          // the app's own thread: process events arrive on other threads
  static void OnUi(Action a) { if (ui != null && ui.IsHandleCreated) ui.BeginInvoke(a); else a(); }
  /* what the app did, for when something goes wrong: studio/.ravyn/ravyn-app.log */
  static void Log(string line) { try { File.AppendAllText(Path.Combine(studio, ".ravyn", "ravyn-app.log"), DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + "  " + line + Environment.NewLine); } catch { } }

  [STAThread]
  static void Main() {
    // anything unexpected: say it and write it down, never vanish without a word
    AppDomain.CurrentDomain.UnhandledException += (s, e) => Oops(e.ExceptionObject as Exception);
    Application.ThreadException += (s, e) => Oops(e.Exception);
    try { Start(); } catch (Exception ex) { Oops(ex); }
  }
  static void Oops(Exception ex) {
    string why = ex == null ? "unknown" : ex.Message;
    try { if (studio != null) File.AppendAllText(Path.Combine(studio, ".ravyn", "ravyn-app.log"), DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + "  ERROR " + (ex == null ? "" : ex.ToString()) + Environment.NewLine); } catch { }
    try { MessageBox.Show("ravyn couldn't start:\n\n" + why + "\n\nThe details are in studio\\.ravyn\\ravyn-app.log. Try again, or send that file to get help.", "ravyn", MessageBoxButtons.OK, MessageBoxIcon.Error); } catch { }
    try { Kill(); } catch { }
    Environment.Exit(1);
  }
  static void Start() {
    kit = FindKit();
    if (kit == null) return;
    studio = Path.Combine(kit, "studio");
    // one log per ravyn: a second one (another port) never fights the first for the same file
    log = Path.Combine(studio, ".ravyn", PORT == 3140 ? "ravyn.log" : "ravyn-" + PORT + ".log");
    bool first;
    using (var one = new Mutex(true, "ravyn-launcher-" + PORT, out first)) {
      if (!first) { if (Up()) OpenWindow(); return; }   // already open: just show it again
      Run();
    }
  }

  /* ---------------------------------------------------------------- which kit
     Next to the app: that kit (and remember it). A copy anywhere else (the desktop, a shortcut
     folder): the kit it last opened, from %APPDATA%\ravyn\kit.txt. Never seen one: ask once. */
  static bool IsKit(string dir) { try { return !string.IsNullOrEmpty(dir) && File.Exists(Path.Combine(dir, "studio", "ravyn", "server.mjs")); } catch { return false; } }
  static string Memory { get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "ravyn", "kit.txt"); } }
  static void Remember(string dir) { try { Directory.CreateDirectory(Path.GetDirectoryName(Memory)); File.WriteAllText(Memory, dir); } catch { } }
  static string FindKit() {
    string here = Path.GetDirectoryName(Application.ExecutablePath);
    if (IsKit(here)) { Remember(here); return here; }
    try { string saved = File.Exists(Memory) ? File.ReadAllText(Memory).Trim() : null; if (IsKit(saved)) return saved; } catch { }
    Application.EnableVisualStyles();
    MessageBox.Show("ravyn doesn't know where your ravyn folder is yet.\n\nPick the folder you downloaded (the one with studio, styles and scripts inside). ravyn remembers it, so you only do this once.", "ravyn", MessageBoxButtons.OK, MessageBoxIcon.Information);
    for (int tries = 0; tries < 3; tries++) {
      using (var pick = new FolderBrowserDialog { Description = "Pick your ravyn folder (it has studio, styles and scripts inside)", ShowNewFolderButton = false }) {
        if (pick.ShowDialog() != DialogResult.OK) return null;
        string dir = pick.SelectedPath;
        // they may pick the studio folder itself, or a folder that holds the kit
        foreach (var d in new[] { dir, Path.GetDirectoryName(dir) ?? "" }) if (IsKit(d)) { Remember(d); return d; }
        try { foreach (var sub in Directory.GetDirectories(dir)) if (IsKit(sub)) { Remember(sub); return sub; } } catch { }
        MessageBox.Show("That isn't a ravyn folder (it needs studio\\ravyn inside). Try again.", "ravyn", MessageBoxButtons.OK, MessageBoxIcon.Warning);
      }
    }
    return null;
  }

  static void Run() {
    Application.EnableVisualStyles();
    Directory.CreateDirectory(Path.Combine(studio, ".ravyn"));
    ui = new Control(); var handle = ui.Handle;   // creates it on this thread
    Log("start, port " + PORT);
    // an update renamed the running exe out of the way: the old copy can go now
    try { var old = Path.Combine(kit, "ravyn.old.exe"); if (File.Exists(old)) File.Delete(old); } catch { }
    if (!Up()) {
      string node = FindNode();
      if (node == null) {
        var r = MessageBox.Show("ravyn needs Node.js, and it is not on this computer yet.\n\nInstall it (docs\\SETUP.md, Step 1), then double-click ravyn again.\n\nOpen the Node.js download page now?", "ravyn", MessageBoxButtons.YesNo, MessageBoxIcon.Information);
        if (r == DialogResult.Yes) Shell("https://nodejs.org/en/download");
        return;
      }
      Directory.CreateDirectory(Path.GetDirectoryName(log));
      logw = new StreamWriter(new FileStream(log, FileMode.Create, FileAccess.Write, FileShare.ReadWrite)) { AutoFlush = true };
      StartServer(node);
      // wait for it (a first start can take a few seconds)
      for (int i = 0; i < 60 && !Up(); i++) { if (server.HasExited) break; Thread.Sleep(250); }
      if (!Up()) {
        MessageBox.Show("ravyn did not start. The reason is in the log:\n" + log + "\n\nIf another program uses port " + PORT + ", close it and try again.", "ravyn", MessageBoxButtons.OK, MessageBoxIcon.Error);
        Shell(log); Kill(); return;
      }
    }
    MakeTray();
    OpenWindow();
    Application.Run();
  }

  static StreamWriter logw;
  static void StartServer(string node) {
    var si = new ProcessStartInfo(node, "ravyn\\server.mjs " + PORT) {
      WorkingDirectory = studio, UseShellExecute = false, CreateNoWindow = true,
      RedirectStandardOutput = true, RedirectStandardError = true,
    };
    var sp = new Process { StartInfo = si, EnableRaisingEvents = true };
    var w = logw;
    sp.OutputDataReceived += (s, e) => { if (e.Data != null) lock (w) w.WriteLine(e.Data); };
    sp.ErrorDataReceived += (s, e) => { if (e.Data != null) lock (w) w.WriteLine(e.Data); };
    sp.Exited += (s, e) => OnUi(() => {
      int code = -1; try { code = sp.ExitCode; } catch { }
      Log("server stopped, code " + code);
      if (quitting || sp != server) return;
      // 75 = ravyn updated itself: start the new version, the window reloads by itself
      if (code == 75) { Log("restarting after an update"); StartServer(node); return; }
      quitting = true; Gone();
    });
    server = sp;
    sp.Start(); sp.BeginOutputReadLine(); sp.BeginErrorReadLine();
    Log("server started: " + node);
  }

  /* ---------------------------------------------------------------- the window */
  static void OpenWindow() {
    string browser = FindBrowser();
    Log("window: " + (browser ?? "no Chrome or Edge, your browser"));
    if (browser == null) { Shell(URL); return; }
    // its own profile: a real app window (no tabs, no address bar) that we can tell has closed
    // its own window profile per ravyn (a second ravyn on another port must not hand its window to the first)
    string profile = Path.Combine(studio, ".ravyn", PORT == 3140 ? "window" : "window-" + PORT);
    var si = new ProcessStartInfo(browser, "--app=" + URL + " --user-data-dir=\"" + profile + "\" --window-size=1600,960 --no-first-run --no-default-browser-check") { UseShellExecute = false };
    try {
      var p = Process.Start(si);
      if (tray == null) return;   // a second double-click: the first ravyn.exe owns the tray
      window = p; p.EnableRaisingEvents = true;
      var opened = DateTime.Now;
      p.Exited += (s, e) => OnUi(() => {
        // gone within seconds: Chrome handed the window to one already open; that is not you closing it
        if ((DateTime.Now - opened).TotalSeconds < 4) { Log("window handed to an open browser; ravyn stays in the tray"); if (window == p) window = null; return; }
        Log("window closed"); if (window == p) Closed();
      });
    } catch (Exception ex) { Log("window failed: " + ex.Message); Shell(URL); }
  }

  /* the window closed: quit, unless the agent is in the middle of something */
  static void Closed() {
    if (quitting) return;
    if (Busy()) {
      tray.ShowBalloonTip(6000, "ravyn is still working", "Your agent is finishing a task, so ravyn keeps going in the tray. Click the icon to open it again, or right-click > Quit ravyn.", ToolTipIcon.Info);
      return;
    }
    Quit();
  }

  /* ---------------------------------------------------------------- the tray */
  static void MakeTray() {
    var menu = new ContextMenuStrip();
    menu.Items.Add("Open ravyn", null, (s, e) => OpenWindow());
    menu.Items.Add("Open the kit folder", null, (s, e) => Shell(kit));
    menu.Items.Add("Show the log", null, (s, e) => Shell(log));
    menu.Items.Add(new ToolStripSeparator());
    menu.Items.Add("Quit ravyn", null, (s, e) => {
      // quitting stops your agent mid-task (it runs inside ravyn): say so first
      if (Busy() && MessageBox.Show("Your agent is still working. Quit anyway?\n\nIt stops mid-task, and you would have to ask again.", "ravyn", MessageBoxButtons.YesNo, MessageBoxIcon.Warning, MessageBoxDefaultButton.Button2) != DialogResult.Yes) return;
      Quit();
    });
    tray = new NotifyIcon {
      Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath), Text = "ravyn", Visible = true, ContextMenuStrip = menu,
    };
    tray.MouseClick += (s, e) => { if (e.Button == MouseButtons.Left) OpenWindow(); };
  }

  static void Quit() {
    if (quitting && server == null) { Application.Exit(); return; }
    quitting = true;
    try { Post(API + "/api/quit"); } catch { }
    for (int i = 0; i < 12 && server != null && !server.HasExited; i++) Thread.Sleep(250);
    Kill();
    CloseWindows();
    if (tray != null) tray.Visible = false;
    Application.Exit();
  }
  /* the server stopped by itself (Quit ravyn in the gear menu, or it crashed) */
  static void Gone() {
    if (tray != null) { tray.Visible = false; }
    CloseWindows();
    Application.Exit();
  }
  /* every ravyn window (a second double-click opens one more in the same window profile): close them all */
  static void CloseWindows() {
    if (window == null) return;
    try { if (!window.HasExited) Process.Start(new ProcessStartInfo("taskkill", "/pid " + window.Id + " /T") { CreateNoWindow = true, UseShellExecute = false }).WaitForExit(4000); } catch { }
    try { if (!window.WaitForExit(1500)) Process.Start(new ProcessStartInfo("taskkill", "/pid " + window.Id + " /T /F") { CreateNoWindow = true, UseShellExecute = false }).WaitForExit(4000); } catch { }
  }
  static void Kill() {
    if (server == null || server.HasExited) return;
    try { Process.Start(new ProcessStartInfo("taskkill", "/pid " + server.Id + " /T /F") { CreateNoWindow = true, UseShellExecute = false }).WaitForExit(4000); } catch { }
  }

  /* ---------------------------------------------------------------- helpers */
  static bool Up() {
    try {
      var rq = (HttpWebRequest)WebRequest.Create(API + "/api/state"); rq.Timeout = 800; rq.Proxy = null;
      using (var rs = (HttpWebResponse)rq.GetResponse()) return rs.StatusCode == HttpStatusCode.OK;
    } catch { return false; }
  }
  static bool Busy() {
    try {
      var rq = (HttpWebRequest)WebRequest.Create(API + "/api/agent"); rq.Timeout = 1500; rq.Proxy = null;
      using (var rs = rq.GetResponse()) using (var rd = new StreamReader(rs.GetResponseStream())) return rd.ReadToEnd().Contains("\"running\":true");
    } catch { return false; }
  }
  static void Post(string url) {
    var rq = (HttpWebRequest)WebRequest.Create(url); rq.Method = "POST"; rq.ContentType = "application/json"; rq.Timeout = 2000; rq.Proxy = null;
    var b = System.Text.Encoding.UTF8.GetBytes("{}"); rq.ContentLength = b.Length;
    using (var st = rq.GetRequestStream()) st.Write(b, 0, b.Length);
    using (rq.GetResponse()) { }
  }
  static string FindNode() {
    foreach (var d in (Environment.GetEnvironmentVariable("PATH") ?? "").Split(';')) {
      try { var f = Path.Combine(d.Trim().Trim('"'), "node.exe"); if (File.Exists(f)) return f; } catch { }
    }
    foreach (var f in new[] {
      Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "nodejs", "node.exe"),
      Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", "nodejs", "node.exe"),
    }) if (File.Exists(f)) return f;
    return null;
  }
  static string FindBrowser() {
    string pf = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), pf86 = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), la = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
    foreach (var f in new[] {
      Path.Combine(pf, "Google", "Chrome", "Application", "chrome.exe"), Path.Combine(pf86, "Google", "Chrome", "Application", "chrome.exe"), Path.Combine(la, "Google", "Chrome", "Application", "chrome.exe"),
      Path.Combine(pf86, "Microsoft", "Edge", "Application", "msedge.exe"), Path.Combine(pf, "Microsoft", "Edge", "Application", "msedge.exe"),
    }) if (File.Exists(f)) return f;
    return null;
  }
  static void Shell(string what) { try { Process.Start(new ProcessStartInfo(what) { UseShellExecute = true }); } catch { } }
}
