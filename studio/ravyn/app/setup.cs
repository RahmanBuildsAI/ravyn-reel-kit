// ravyn-setup.exe: the one download for Windows. Pick a folder (your home folder by default) and
// press Install. It installs what ravyn needs that you don't have yet (Node.js, ffmpeg, Python +
// Whisper, Chrome) with Windows' own installer (winget), downloads the latest ravyn from GitHub into
// your folder, adds Desktop and Start menu shortcuts, and opens ravyn. Anything already there is
// skipped. Nothing is sent anywhere except the downloads themselves. Crafted by @rahmanbuilds.
// Test hooks: RAVYN_SETUP_ZIP=<a local kit zip> instead of the GitHub download; RAVYN_SETUP_NOLAUNCH=1;
// RAVYN_SETUP_DIR=<folder> (where to install); RAVYN_SETUP_CHECKONLY=1 (say what it would install, install nothing);
// RAVYN_SETUP_LINKS=<folder> (shortcuts go there); RAVYN_SETUP_AUTO=<log file> (press Install by itself, write the log, close);
// RAVYN_SETUP_SHOT=<png> (save a picture of the window when it is done, for checking the design).
// RAVYN_SETUP_URL=<zip url> (download this instead of the latest release: for testing a shaky download).
// Build: node studio/ravyn/app/build.mjs (the C# compiler that ships with Windows).
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Text;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

/* ------------------------------------------------------------------ the look (ravyn's Glass Keys) */
static class Look {
  public static readonly Color Bg = Color.FromArgb(14, 13, 18), Card = Color.FromArgb(22, 21, 28), Line = Color.FromArgb(40, 38, 50);
  public static readonly Color Ink = Color.FromArgb(236, 236, 242), Dim = Color.FromArgb(150, 146, 166), Faint = Color.FromArgb(95, 92, 110);
  public static readonly Color Lilac = Color.FromArgb(201, 184, 255), Violet = Color.FromArgb(124, 92, 255), Green = Color.FromArgb(95, 203, 142), Red = Color.FromArgb(255, 110, 125);
  public static Font F(float size, bool bold = false) { return new Font(bold ? "Segoe UI Semibold" : "Segoe UI", size, GraphicsUnit.Point); }
  public static GraphicsPath Round(RectangleF r, float rad) {
    var p = new GraphicsPath(); float d = rad * 2;
    p.AddArc(r.X, r.Y, d, d, 180, 90); p.AddArc(r.Right - d, r.Y, d, d, 270, 90);
    p.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90); p.AddArc(r.X, r.Bottom - d, d, d, 90, 90); p.CloseFigure(); return p;
  }
  public static void Smooth(Graphics g) { g.SmoothingMode = SmoothingMode.AntiAlias; g.TextRenderingHint = TextRenderingHint.ClearTypeGridFit; g.PixelOffsetMode = PixelOffsetMode.HighQuality; }
}

/* the main key: backlit dark glass with a lilac edge (no gradient fill) */
class Key : Control {
  bool hover, down; public bool Primary = true;
  public Key() { SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.UserPaint | ControlStyles.ResizeRedraw | ControlStyles.SupportsTransparentBackColor, true); Cursor = Cursors.Hand; BackColor = Color.Transparent; }
  protected override void OnMouseEnter(EventArgs e) { hover = true; Invalidate(); base.OnMouseEnter(e); }
  protected override void OnMouseLeave(EventArgs e) { hover = false; down = false; Invalidate(); base.OnMouseLeave(e); }
  protected override void OnMouseDown(MouseEventArgs e) { down = true; Invalidate(); base.OnMouseDown(e); }
  protected override void OnMouseUp(MouseEventArgs e) { down = false; Invalidate(); base.OnMouseUp(e); }
  protected override void OnEnabledChanged(EventArgs e) { Cursor = Enabled ? Cursors.Hand : Cursors.Default; Invalidate(); base.OnEnabledChanged(e); }
  protected override void OnTextChanged(EventArgs e) { Invalidate(); base.OnTextChanged(e); }
  protected override void OnPaint(PaintEventArgs e) {
    var g = e.Graphics; Look.Smooth(g);
    var r = new RectangleF(1.5f, 1.5f + (down ? 1 : 0), Width - 3, Height - 4);
    if (Primary && Enabled) for (int i = 4; i >= 1; i--) using (var glow = new Pen(Color.FromArgb(hover ? 26 : 16, Look.Violet), i * 3)) using (var gp = Look.Round(r, 12)) g.DrawPath(glow, gp);
    using (var gp = Look.Round(r, 12)) {
      Color fill = !Enabled ? Color.FromArgb(24, 23, 30) : Primary ? (hover ? Color.FromArgb(40, 31, 72) : Color.FromArgb(31, 25, 55)) : (hover ? Color.FromArgb(32, 31, 40) : Look.Card);
      using (var b = new SolidBrush(fill)) g.FillPath(b, gp);
      using (var pen = new Pen(!Enabled ? Look.Line : Primary ? Color.FromArgb(hover ? 230 : 170, Look.Lilac) : (hover ? Color.FromArgb(120, Look.Lilac) : Look.Line), 1.2f)) g.DrawPath(pen, gp);
      // a lit top edge, like a key with light behind it
      if (Enabled) using (var top = new Pen(Color.FromArgb(Primary ? 60 : 25, 255, 255, 255), 1f)) g.DrawLine(top, r.X + 12, r.Y + 1.5f, r.Right - 12, r.Y + 1.5f);
    }
    TextRenderer.DrawText(g, Text, Font, Rectangle.Round(r), Enabled ? Look.Ink : Look.Faint, TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter);
  }
}

/* one line of the checklist: waiting, working (a turning arc), done, already there, or failed */
enum St { Wait, Work, Done, Have, Fail, Would }
class Row : Control {
  public string Title, Sub; public St State = St.Wait; public string Note = ""; float spin;
  readonly System.Windows.Forms.Timer timer = new System.Windows.Forms.Timer { Interval = 40 };
  public Row(string title, string sub) {
    Title = title; Sub = sub; Height = 46;
    SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.UserPaint | ControlStyles.ResizeRedraw | ControlStyles.SupportsTransparentBackColor, true); BackColor = Color.Transparent;
    timer.Tick += (s, e) => { spin = (spin + 14) % 360; Invalidate(); };
  }
  public void Set(St st, string note) { State = st; Note = note ?? ""; timer.Enabled = st == St.Work; Invalidate(); }
  protected override void OnPaint(PaintEventArgs e) {
    var g = e.Graphics; Look.Smooth(g);
    var c = new RectangleF(4, 11, 22, 22);
    if (State == St.Wait) using (var p = new Pen(Look.Faint, 1.6f)) g.DrawEllipse(p, c);
    else if (State == St.Work) { using (var p = new Pen(Color.FromArgb(50, Look.Lilac), 2.2f)) g.DrawEllipse(p, c); using (var p = new Pen(Look.Lilac, 2.4f) { StartCap = LineCap.Round, EndCap = LineCap.Round }) g.DrawArc(p, c, spin, 110); }
    else if (State == St.Fail) { using (var b = new SolidBrush(Look.Red)) g.FillEllipse(b, c); TextRenderer.DrawText(g, "\u2715", Look.F(9f, true), Rectangle.Round(c), Color.FromArgb(40, 8, 12), TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter); }
    else {
      bool full = State == St.Done; Color col = State == St.Would ? Look.Lilac : Look.Green;
      if (full) using (var b = new SolidBrush(col)) g.FillEllipse(b, c); else using (var p = new Pen(col, 1.8f)) g.DrawEllipse(p, c);
      using (var p = new Pen(full ? Color.FromArgb(8, 32, 18) : col, 2.2f) { StartCap = LineCap.Round, EndCap = LineCap.Round, LineJoin = LineJoin.Round })
        if (State == St.Would) g.DrawLine(p, c.X + 7, c.Y + 11, c.Right - 7, c.Y + 11);
        else g.DrawLines(p, new[] { new PointF(c.X + 6.5f, c.Y + 11.5f), new PointF(c.X + 10, c.Y + 15), new PointF(c.X + 16, c.Y + 7.5f) });
    }
    TextRenderer.DrawText(g, Title, Look.F(10.5f, true), new Point(38, 5), State == St.Wait ? Look.Dim : Look.Ink, TextFormatFlags.NoPadding);
    string sub = Note.Length > 0 ? Note : Sub;
    Color sc = State == St.Fail ? Look.Red : State == St.Done || State == St.Have ? Look.Green : State == St.Work ? Look.Lilac : Look.Faint;
    TextRenderer.DrawText(g, sub, Look.F(9f), new Rectangle(38, 25, Width - 40, 18), sc, TextFormatFlags.NoPadding | TextFormatFlags.EndEllipsis);
  }
}

/* the window: borderless, rounded, a soft glow at the top, a real shadow */
class Win : Form {
  [DllImport("user32.dll")] static extern bool ReleaseCapture();
  [DllImport("user32.dll")] static extern IntPtr SendMessage(IntPtr h, int m, int w, int l);
  [DllImport("gdi32.dll")] static extern IntPtr CreateRoundRectRgn(int a, int b, int c, int d, int e, int f);
  public Win() { FormBorderStyle = FormBorderStyle.None; DoubleBuffered = true; BackColor = Look.Bg; StartPosition = FormStartPosition.CenterScreen; }
  protected override CreateParams CreateParams { get { var cp = base.CreateParams; cp.ClassStyle |= 0x20000; return cp; } }   // drop shadow
  protected override void OnResize(EventArgs e) { base.OnResize(e); Region = Region.FromHrgn(CreateRoundRectRgn(0, 0, Width + 1, Height + 1, 26, 26)); Invalidate(); }
  public void Drag() { ReleaseCapture(); SendMessage(Handle, 0xA1, 2, 0); }
  protected override void OnMouseDown(MouseEventArgs e) { if (e.Button == MouseButtons.Left && e.Y < 120) Drag(); base.OnMouseDown(e); }
  protected override void OnPaint(PaintEventArgs e) {
    var g = e.Graphics; Look.Smooth(g);
    // the glow behind the logo (light, not a fill)
    using (var path = new GraphicsPath()) {
      path.AddEllipse(-120, -260, Width + 240, 480);
      using (var b = new PathGradientBrush(path) { CenterColor = Color.FromArgb(46, Look.Violet), SurroundColors = new[] { Color.FromArgb(0, Look.Violet) } }) g.FillPath(b, path);
    }
    using (var p = new Pen(Color.FromArgb(60, Look.Lilac), 1f)) using (var gp = Look.Round(new RectangleF(0.5f, 0.5f, Width - 1.5f, Height - 1.5f), 13)) g.DrawPath(p, gp);
    base.OnPaint(e);
  }
}

static class Setup {
  const string REPO = "RahmanBuildsAI/ravyn-reel-kit";
  const string CREDIT_URL = "https://rahmanbuilds.com";
  static Win form; static Label path, status, details, credit, tagline; static Key go, change; static Panel card, bar, barFill, logWrap; static TextBox logBox;
  static readonly Dictionary<string, Row> rows = new Dictionary<string, Row>();
  static bool failed; static string kitDone;
  static string Env(string k) { return Environment.GetEnvironmentVariable(k); }

  [STAThread]
  static void Main() {
    ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12;
    Application.EnableVisualStyles(); Application.SetCompatibleTextRenderingDefault(false);
    form = new Win { Width = 640, Height = 708, Text = "Install ravyn", Font = Look.F(10f) };
    try { form.Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }

    // the head: the gem, the name, one line on what it is, and a close key
    var gem = new PictureBox { Left = 36, Top = 34, Width = 64, Height = 64, SizeMode = PictureBoxSizeMode.Zoom, BackColor = Color.Transparent };
    try { var s = Assembly.GetExecutingAssembly().GetManifestResourceStream("ravyn.png"); if (s != null) gem.Image = Image.FromStream(s); } catch { }
    var name = new Label { Text = "ravyn", Left = 112, Top = 36, AutoSize = true, Font = Look.F(24f, true), ForeColor = Look.Ink, BackColor = Color.Transparent };
    tagline = new Label { Text = "Your reel editor, with your AI agent inside.", Left = 116, Top = 78, AutoSize = true, Font = Look.F(10.5f), ForeColor = Look.Dim, BackColor = Color.Transparent };
    var close = new Label { Text = "\u2715", Left = 596, Top = 16, Width = 28, Height = 28, TextAlign = ContentAlignment.MiddleCenter, Font = Look.F(11f), ForeColor = Look.Faint, BackColor = Color.Transparent, Cursor = Cursors.Hand };
    close.MouseEnter += (s, e) => close.ForeColor = Look.Ink; close.MouseLeave += (s, e) => close.ForeColor = Look.Faint; close.Click += (s, e) => form.Close();
    foreach (Control c in new Control[] { gem, name, tagline }) c.MouseDown += (s, e) => form.Drag();

    // where it goes
    card = new Panel { Left = 36, Top = 122, Width = 568, Height = 70, BackColor = Color.Transparent };
    card.Paint += (s, e) => { var g = e.Graphics; Look.Smooth(g); using (var gp = Look.Round(new RectangleF(0.5f, 0.5f, card.Width - 1.5f, card.Height - 1.5f), 12)) { using (var b = new SolidBrush(Look.Card)) g.FillPath(b, gp); using (var p = new Pen(Look.Line)) g.DrawPath(p, gp); } };
    var where = new Label { Text = "INSTALL IN", Left = 16, Top = 12, AutoSize = true, Font = Look.F(8f, true), ForeColor = Look.Lilac, BackColor = Color.Transparent };
    path = new Label { Text = Env("RAVYN_SETUP_DIR") ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "ravyn"), Left = 16, Top = 32, Width = 430, Height = 24, AutoEllipsis = true, Font = Look.F(10.5f), ForeColor = Look.Ink, BackColor = Color.Transparent };
    change = new Key { Text = "Change", Left = 460, Top = 17, Width = 94, Height = 36, Primary = false, Font = Look.F(9.5f, true) };
    change.Click += (s, e) => { using (var f = new FolderBrowserDialog { Description = "Pick where ravyn goes (a folder named ravyn is made inside it). Your reels live there too.", ShowNewFolderButton = true }) if (f.ShowDialog() == DialogResult.OK) path.Text = Path.Combine(f.SelectedPath, "ravyn"); };
    card.Controls.AddRange(new Control[] { where, path, change });

    // the checklist
    int y = 210;
    foreach (var it in new[] {
      new[] { "node", "Node.js", "runs ravyn" }, new[] { "ffmpeg", "ffmpeg", "reads and writes video" },
      new[] { "python", "Python", "runs Whisper" }, new[] { "whisper", "Whisper", "turns your voice into timed words (the big one)" },
      new[] { "chrome", "Google Chrome", "draws every frame of a render" }, new[] { "ravyn", "ravyn", "the editor, your styles and skills, plus shortcuts" } }) {
      var r = new Row(it[1], it[2]) { Left = 40, Top = y, Width = 560 }; rows[it[0]] = r; y += 46;
    }

    // the key, the bar, the line under it
    go = new Key { Text = "Install ravyn", Left = 36, Top = 500, Width = 568, Height = 52, Font = Look.F(12f, true) };
    bar = new Panel { Left = 36, Top = 500, Width = 568, Height = 6, Visible = false, BackColor = Color.Transparent };
    bar.Paint += (s, e) => { var g = e.Graphics; Look.Smooth(g); using (var gp = Look.Round(new RectangleF(0, 0, bar.Width - 1, 5), 2.5f)) using (var b = new SolidBrush(Look.Line)) g.FillPath(b, gp); };
    barFill = new Panel { Left = 0, Top = 0, Width = 0, Height = 6, BackColor = Look.Lilac }; bar.Controls.Add(barFill);
    status = new Label { Text = "Takes 10 to 30 minutes the first time (Whisper is a big download). Anything you already have is skipped. Windows may ask for permission once or twice: say yes.", Left = 36, Top = 562, Width = 568, Height = 40, Font = Look.F(9f), ForeColor = Look.Dim, BackColor = Color.Transparent };
    details = new Label { Text = "Show details", Left = 36, Top = 606, AutoSize = true, Font = Look.F(9f, true), ForeColor = Look.Faint, BackColor = Color.Transparent, Cursor = Cursors.Hand, Visible = false };
    logWrap = new Panel { Left = 36, Top = 210, Width = 568, Height = 276, Visible = false, BackColor = Color.FromArgb(10, 10, 13) };
    logBox = new TextBox { Dock = DockStyle.Fill, Multiline = true, ReadOnly = true, ScrollBars = ScrollBars.Vertical, BackColor = Color.FromArgb(10, 10, 13), ForeColor = Look.Dim, BorderStyle = BorderStyle.None, Font = new Font("Consolas", 8.5f) };
    logWrap.Controls.Add(logBox);
    details.Click += (s, e) => { logWrap.Visible = !logWrap.Visible; if (logWrap.Visible) logWrap.BringToFront(); details.Text = logWrap.Visible ? "Hide details" : "Show details"; };

    // the credit
    credit = new Label { Text = "Crafted by @rahmanbuilds", Left = 36, Top = 664, AutoSize = true, Font = Look.F(9f, true), ForeColor = Look.Dim, BackColor = Color.Transparent, Cursor = Cursors.Hand };
    credit.MouseEnter += (s, e) => credit.ForeColor = Look.Lilac; credit.MouseLeave += (s, e) => credit.ForeColor = Look.Dim;
    credit.Click += (s, e) => { try { Process.Start(new ProcessStartInfo(CREDIT_URL) { UseShellExecute = true }); } catch { } };
    var free = new Label { Text = "Free to use, not for resale", AutoSize = true, Top = 664, Font = Look.F(9f), ForeColor = Look.Faint, BackColor = Color.Transparent };
    free.Left = 604 - TextRenderer.MeasureText(free.Text, free.Font).Width;
    var rule = new Panel { Left = 36, Top = 648, Width = 568, Height = 1, BackColor = Look.Line };

    form.Controls.AddRange(new Control[] { gem, name, tagline, close, card, go, bar, status, details, logWrap, rule, credit, free });
    foreach (var r in rows.Values) form.Controls.Add(r);
    go.Click += (s, e) => Go();
    if (!string.IsNullOrEmpty(Env("RAVYN_SETUP_AUTO"))) form.Shown += (s, e) => Go();
    Application.Run(form);
  }
  static void Go() {
    if (kitDone != null) { Launch(kitDone); return; }
    go.Enabled = false; change.Enabled = false; go.Visible = false; bar.Visible = true; details.Visible = true;
    new Thread(Install) { IsBackground = true }.Start();
  }

  /* ---------------------------------------------------------------- the install */
  static int stepsDone; const int STEPS = 6;
  static void Progress() { stepsDone++; UI(() => { barFill.Width = bar.Width * Math.Min(stepsDone, STEPS) / STEPS; }); }
  static void Install() {
    string dir = null; UI(() => dir = path.Text.Trim());
    try {
      Log("Installing ravyn in " + dir);
      if (!HasWinget()) { Fail("node", "Windows' installer (winget) isn't on this PC. Install \"App Installer\" from the Microsoft Store, then run this setup again."); return; }
      Step("node", "Node.js", () => Ver("node", "--version", "v"), "OpenJS.NodeJS.LTS");
      Step("ffmpeg", "ffmpeg", () => Ver("ffmpeg", "-version", "ffmpeg version"), "Gyan.FFmpeg");
      Step("python", "Python", () => Ver("python", "--version", "Python 3"), "Python.Python.3.11");
      Whisper();
      Step("chrome", "Google Chrome", HasChrome, "Google.Chrome");
      if (failed) return;
      Row("ravyn", St.Work, "downloading the latest ravyn...");
      string kit = GetRavyn(dir); if (kit == null) return;
      if (Env("RAVYN_SETUP_CHECKONLY") != "1") Remember(kit);
      Shortcuts(kit);
      Row("ravyn", St.Done, "installed in " + kit + ", shortcuts on your Desktop and in the Start menu"); Progress();
      kitDone = kit;
      Log("\r\nDone. Next time, open ravyn from the shortcut on your Desktop or in the Start menu.");
      UI(() => {
        status.ForeColor = Look.Green; status.Text = "ravyn is ready. Next time, open it from the ravyn shortcut on your Desktop or in the Start menu.";
        bar.Visible = false; go.Visible = true; go.Enabled = true; go.Text = "Open ravyn";
      });
      Shot();
      if (!string.IsNullOrEmpty(Env("RAVYN_SETUP_AUTO"))) { UI(() => form.Close()); return; }
      if (Env("RAVYN_SETUP_NOLAUNCH") != "1") { Thread.Sleep(900); UI(() => Launch(kit)); }
    } catch (Exception ex) { Fail("ravyn", "Something went wrong: " + ex.Message + " Press Install again: anything already done is skipped."); Unlock(); }
  }
  static void Launch(string kit) {
    try { Process.Start(new ProcessStartInfo(Path.Combine(kit, "ravyn.exe")) { WorkingDirectory = kit, UseShellExecute = true }); } catch { }
    form.Close();
  }

  /* a tool: there already? skip. Else install it with winget, then check again */
  static void Step(string key, string name, Func<bool> has, string wingetId) {
    if (failed) return;
    Row(key, St.Work, "checking..."); Say("Checking " + name + "...");
    if (has()) { Log("OK  " + name + ": already installed"); Row(key, St.Have, "already installed"); Progress(); return; }
    if (Env("RAVYN_SETUP_CHECKONLY") == "1") { Log("--  " + name + ": would install (winget " + wingetId + ")"); Row(key, St.Would, "would install (test mode)"); Progress(); return; }
    Log("..  " + name + ": installing (winget " + wingetId + ")");
    Row(key, St.Work, "installing..."); Say("Installing " + name + "...");
    int code = Run("winget", "install -e --id " + wingetId + " --silent --accept-source-agreements --accept-package-agreements", 40);
    RefreshPath();
    if (has()) { Log("OK  " + name + ": installed"); Row(key, St.Done, "installed"); Progress(); return; }
    if (code == 0) { Log("OK  " + name + ": installed (shows up after a restart if ravyn can't find it)"); Row(key, St.Done, "installed (restart your PC if ravyn can't find it)"); Progress(); return; }
    Fail(key, name + " didn't install (code " + code + "). Install it by hand with docs\\SETUP.md, then run this setup again.");
  }
  static void Whisper() {
    if (failed) return;
    Row("whisper", St.Work, "checking..."); Say("Checking Whisper...");
    if (Run("python", "-c \"import whisper.transcribe\"", 5, true) == 0) { Log("OK  Whisper: already installed"); Row("whisper", St.Have, "already installed"); Progress(); return; }
    if (Env("RAVYN_SETUP_CHECKONLY") == "1") { Log("--  Whisper: would install (pip install openai-whisper)"); Row("whisper", St.Would, "would install (test mode)"); Progress(); return; }
    Log("..  Whisper: installing (pip install openai-whisper). This one is big (a few GB) and takes a while.");
    Row("whisper", St.Work, "installing: the big one, 10 to 20 minutes..."); Say("Installing Whisper. This is the big one: it can take 10 to 20 minutes.");
    int code = Run("python", "-m pip install --upgrade openai-whisper", 60);
    if (Run("python", "-c \"import whisper.transcribe\"", 5, true) == 0) { Log("OK  Whisper: installed"); Row("whisper", St.Done, "installed"); Progress(); return; }
    Fail("whisper", "Whisper didn't install (code " + code + "). Run  python -m pip install openai-whisper  in a terminal, then run this setup again.");
  }

  /* ---------------------------------------------------------------- ravyn itself */
  static bool IsKit(string d) { try { return File.Exists(Path.Combine(d, "studio", "ravyn", "server.mjs")); } catch { return false; } }
  static string GetRavyn(string dir) {
    if (IsKit(dir)) { Log("OK  ravyn is already in " + dir + ": keeping it (it updates itself from inside ravyn)"); return dir; }
    if (Directory.Exists(dir) && Directory.GetFileSystemEntries(dir).Length > 0) { Fail("ravyn", "The folder " + dir + " already has other files in it. Pick an empty folder (Change), then press Install again."); Unlock(); return null; }
    string zip = Env("RAVYN_SETUP_ZIP");
    string tmp = Path.Combine(Path.GetTempPath(), "ravyn-setup-" + DateTime.Now.Ticks);
    Directory.CreateDirectory(tmp);
    if (string.IsNullOrEmpty(zip)) {
      Say("Downloading ravyn from GitHub...");
      string url = string.IsNullOrEmpty(Env("RAVYN_SETUP_URL")) ? LatestZip() : Env("RAVYN_SETUP_URL"); if (url == null) { Fail("ravyn", "Couldn't find the ravyn download on GitHub. Check your internet and run this setup again."); return null; }
      // kept outside tmp, named after the download: pressing Install again carries on where it stopped
      zip = Path.Combine(Path.GetTempPath(), "ravyn-setup-" + (url.GetHashCode() & 0x7fffffff) + ".zip");
      if (!Download(url, zip)) { Unlock(); return null; }
      Log("OK  downloaded ravyn (" + (new FileInfo(zip).Length / 1048576) + " MB)");
    } else Log("OK  using the local ravyn zip " + zip);
    Row("ravyn", St.Work, "unpacking..."); Say("Unpacking ravyn...");
    string unpacked = Path.Combine(tmp, "x");
    try { ZipFile.ExtractToDirectory(zip, unpacked); }
    catch (Exception ex) {
      // a broken download: throw it away so the next try downloads it fresh
      if (string.IsNullOrEmpty(Env("RAVYN_SETUP_ZIP"))) try { File.Delete(zip); } catch { }
      Fail("ravyn", "The download came out broken (" + ex.Message + "). Press Install again to download it fresh."); Unlock(); return null;
    }
    // a GitHub source zip has one top folder; a ravyn release zip has the files at the top
    string root = unpacked;
    while (!IsKit(root)) { var kids = Directory.GetDirectories(root); if (kids.Length != 1 || Directory.GetFiles(root).Length > 0) break; root = kids[0]; }
    if (!IsKit(root)) { Fail("ravyn", "The download isn't a ravyn kit. Try again later."); return null; }
    // an older ravyn (GitHub can serve the previous release for a minute after a new one) has no app
    if (!File.Exists(Path.Combine(root, "ravyn.exe"))) { Fail("ravyn", "GitHub sent an older ravyn. Wait a minute and press Install again."); Unlock(); return null; }
    Directory.CreateDirectory(Path.GetDirectoryName(dir));
    if (Directory.Exists(dir)) Directory.Delete(dir);   // empty (checked above)
    Directory.Move(root, dir);
    try { Directory.Delete(tmp, true); } catch { }
    if (string.IsNullOrEmpty(Env("RAVYN_SETUP_ZIP"))) try { File.Delete(zip); } catch { }
    Log("OK  ravyn is in " + dir);
    return dir;
  }
  /* slow or shaky internet: a dropped connection resumes from the last byte (HTTP Range), up to 30
     tries with a growing pause, instead of failing at 66% and starting over */
  static bool Download(string url, string file) {
    long total = -1; Exception last = null;
    for (int attempt = 1; attempt <= 30; attempt++) {
      long have = File.Exists(file) ? new FileInfo(file).Length : 0;
      if (total > 0 && have >= total) return true;
      try {
        var rq = (HttpWebRequest)WebRequest.Create(url);
        rq.UserAgent = "ravyn-setup"; rq.Timeout = 60000; rq.ReadWriteTimeout = 60000; rq.AllowAutoRedirect = true;
        if (have > 0) rq.AddRange(have);
        using (var rs = (HttpWebResponse)rq.GetResponse()) {
          bool resumed = rs.StatusCode == HttpStatusCode.PartialContent;
          if (!resumed) have = 0;   // the server sent the whole file: start the file again
          if (rs.ContentLength > 0) total = have + rs.ContentLength;
          using (var src = rs.GetResponseStream())
          using (var dst = new FileStream(file, resumed ? FileMode.Append : FileMode.Create, FileAccess.Write)) {
            var buf = new byte[81920]; int n; long got = have; int lastPct = -1;
            while ((n = src.Read(buf, 0, buf.Length)) > 0) {
              dst.Write(buf, 0, n); got += n;
              int pct = total > 0 ? (int)(got * 100 / total) : -1;
              if (pct != lastPct) { lastPct = pct; Row("ravyn", St.Work, "downloading... " + (pct >= 0 ? pct + "%" : (got / 1048576) + " MB")); }
            }
          }
        }
        long now = new FileInfo(file).Length;
        if (total <= 0 || now >= total) return true;
        throw new IOException("the connection closed early");
      } catch (Exception ex) {
        // asked to resume past the end (416): the file is already complete
        var wex = ex as WebException;
        if (wex != null && wex.Response is HttpWebResponse && (int)((HttpWebResponse)wex.Response).StatusCode == 416) return true;
        last = ex;
        int wait = Math.Min(30, attempt * 3);
        Log("..  download interrupted (" + ex.Message + "), trying again in " + wait + " s (try " + attempt + " of 30)");
        long kept = File.Exists(file) ? new FileInfo(file).Length : 0;
        Row("ravyn", St.Work, "internet dropped, carrying on in " + wait + " s" + (total > 0 ? " (" + (kept * 100 / total) + "% done)" : ""));
        Thread.Sleep(wait * 1000);
      }
    }
    Fail("ravyn", "The download keeps stopping (" + (last != null ? last.Message : "no connection") + "). Check your internet and press Install again: it carries on from where it stopped.");
    return false;
  }
  static string LatestZip() {
    try {
      using (var wc = new WebClient()) {
        wc.Headers.Add("User-Agent", "ravyn-setup"); wc.Headers.Add("Accept", "application/vnd.github+json");
        string j = wc.DownloadString("https://api.github.com/repos/" + REPO + "/releases/latest");
        // the kit by name: a release can carry other zips, never take the first .zip blindly
        var m = Regex.Match(j, "\"browser_download_url\"\\s*:\\s*\"([^\"]+/ravyn-reel-kit\\.zip)\""); if (m.Success) return m.Groups[1].Value;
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
  static void UI(Action a) { try { if (form.InvokeRequired) form.Invoke(a); else a(); } catch { } }
  static void Row(string key, St st, string note) { Row r; if (rows.TryGetValue(key, out r)) UI(() => r.Set(st, note)); }
  static void Log(string line) {
    UI(() => logBox.AppendText(line + "\r\n"));
    try { if (!string.IsNullOrEmpty(Env("RAVYN_SETUP_AUTO"))) File.AppendAllText(Env("RAVYN_SETUP_AUTO"), line + "\r\n"); } catch { }
  }
  static void Say(string line) { UI(() => { status.ForeColor = Look.Dim; status.Text = line; }); }
  static void Fail(string key, string why) {
    failed = true; Log("!!  " + why); Row(key, St.Fail, "didn't work: see the message below");
    UI(() => { status.ForeColor = Look.Red; status.Text = why; logWrap.Visible = false; details.Visible = true; });
    Shot();
    if (!string.IsNullOrEmpty(Env("RAVYN_SETUP_AUTO"))) UI(() => form.BeginInvoke((Action)(() => form.Close())));
  }
  static void Unlock() { UI(() => { failed = false; stepsDone = 0; barFill.Width = 0; bar.Visible = false; go.Visible = true; go.Enabled = true; change.Enabled = true; }); }
  /* for checking the design: a picture of the window (RAVYN_SETUP_SHOT) */
  static void Shot() {
    string f = Env("RAVYN_SETUP_SHOT"); if (string.IsNullOrEmpty(f)) return;
    UI(() => { form.Refresh(); using (var bmp = new Bitmap(form.Width, form.Height)) { form.DrawToBitmap(bmp, new Rectangle(0, 0, form.Width, form.Height)); bmp.Save(f, System.Drawing.Imaging.ImageFormat.Png); } });
  }
}
