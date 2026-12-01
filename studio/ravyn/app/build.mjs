// Builds the double-click apps in the kit folder (run it on Windows, after changing ravyn.cs or
// mac-launcher.sh):   node studio/ravyn/app/build.mjs
//   ravyn.exe  the Windows app (C#, compiled with the compiler that ships with Windows)
//   ravyn.app  the Mac app (a bundle around mac-launcher.sh)
// Both get the gem icon, drawn from ui/ravyn.svg by headless Chrome.
import { readFileSync, writeFileSync, mkdirSync, existsSync, copyFileSync, rmSync, renameSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";

const HERE = dirname(fileURLToPath(import.meta.url));
const KIT = join(HERE, "..", "..", "..");
const TMP = join(tmpdir(), "ravyn-app-build"); rmSync(TMP, { recursive: true, force: true }); mkdirSync(TMP, { recursive: true });

/* ---- the icon: the gem on a dark rounded tile */
const CHROMES = [process.env.CHROME_PATH, "C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  join(process.env.LOCALAPPDATA || "", "Google/Chrome/Application/chrome.exe"), "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].filter(Boolean);
const chrome = CHROMES.find(existsSync);
if (!chrome) { console.log("needs Chrome or Edge to draw the icon"); process.exit(1); }
const svg = readFileSync(join(HERE, "..", "ui", "ravyn.svg"), "utf8").replace(/<title>.*?<\/title>/, "");
function png(size) {
  const html = join(TMP, `icon-${size}.html`), out = join(TMP, `icon-${size}.png`);
  const r = size * 0.225, pad = size * 0.14, small = size <= 32;
  writeFileSync(html, `<!doctype html><html><body style="margin:0;background:transparent">
<div style="width:${size}px;height:${size}px;border-radius:${small ? size * 0.18 : r}px;box-sizing:border-box;overflow:hidden;
background:radial-gradient(circle at 50% 35%,#211a3d 0%,#121016 62%,#0b0b0d 100%);
box-shadow:inset 0 0 0 ${Math.max(1, size / 128)}px rgba(201,184,255,.22),inset 0 ${Math.max(1, size / 96)}px 0 rgba(255,255,255,.10);
display:grid;place-items:center">
<div style="width:${size - pad * 2 * (small ? 0.55 : 1)}px;height:${size - pad * 2 * (small ? 0.55 : 1)}px;filter:drop-shadow(0 0 ${size / 18}px rgba(124,92,255,.65))">${svg.replace("<svg ", '<svg width="100%" height="100%" ')}</div></div></body></html>`);
  const res = spawnSync(chrome, ["--headless=new", "--disable-gpu", "--hide-scrollbars", "--default-background-color=00000000", `--window-size=${size},${size}`, `--screenshot=${out}`, pathToFileURL(html).href], { encoding: "utf8" });
  if (!existsSync(out)) { console.log("icon render failed", res.stderr); process.exit(1); }
  return readFileSync(out);
}
const sizes = [16, 24, 32, 48, 64, 128, 256, 512, 1024], P = {};
for (const s of sizes) P[s] = png(s);
copyFileSync(join(TMP, "icon-256.png"), join(HERE, "icon-256.png"));

/* Windows .ico: PNG images inside (Windows Vista and later read them) */
function ico(list) {
  const head = Buffer.alloc(6); head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(list.length, 4);
  const dir = Buffer.alloc(16 * list.length); let off = 6 + dir.length;
  list.forEach((s, i) => { const b = P[s]; dir.writeUInt8(s >= 256 ? 0 : s, i * 16); dir.writeUInt8(s >= 256 ? 0 : s, i * 16 + 1); dir.writeUInt16LE(1, i * 16 + 4); dir.writeUInt16LE(32, i * 16 + 6); dir.writeUInt32LE(b.length, i * 16 + 8); dir.writeUInt32LE(off, i * 16 + 12); off += b.length; });
  return Buffer.concat([head, dir, ...list.map((s) => P[s])]);
}
/* Mac .icns: PNG images inside, one chunk per size */
function icns() {
  const parts = [["icp4", 16], ["icp5", 32], ["icp6", 64], ["ic07", 128], ["ic08", 256], ["ic09", 512], ["ic10", 1024], ["ic11", 32], ["ic12", 64], ["ic13", 256], ["ic14", 512]].map(([t, s]) => {
    const h = Buffer.alloc(8); h.write(t, 0, "ascii"); h.writeUInt32BE(P[s].length + 8, 4); return Buffer.concat([h, P[s]]);
  });
  const body = Buffer.concat(parts), h = Buffer.alloc(8); h.write("icns", 0, "ascii"); h.writeUInt32BE(body.length + 8, 4);
  return Buffer.concat([h, body]);
}
const icoFile = join(TMP, "ravyn.ico"); writeFileSync(icoFile, ico([16, 24, 32, 48, 64, 128, 256]));

/* ---- ravyn.exe */
const csc = ["C:/Windows/Microsoft.NET/Framework64/v4.0.30319/csc.exe", "C:/Windows/Microsoft.NET/Framework/v4.0.30319/csc.exe"].find(existsSync);
if (!csc) console.log("skipped ravyn.exe: the C# compiler that ships with Windows was not found (build it on Windows)");
else {
  const built = join(TMP, "ravyn.exe"), dest = join(KIT, "ravyn.exe");
  const r = spawnSync(csc, ["/nologo", "/target:winexe", "/optimize+", `/win32icon:${icoFile}`, `/out:${built}`, "/r:System.Windows.Forms.dll", "/r:System.Drawing.dll", join(HERE, "ravyn.cs")], { encoding: "utf8" });
  if (r.status !== 0) { console.log(r.stdout, r.stderr); process.exit(1); }
  // ravyn.exe may be open right now: Windows lets a running exe be renamed, so step it aside (it cleans up on its next start)
  try { copyFileSync(built, dest); }
  catch { const old = join(KIT, "ravyn.old.exe"); rmSync(old, { force: true }); renameSync(dest, old); copyFileSync(built, dest); console.log("ravyn.exe was open: the new one is in place, the running one was moved to ravyn.old.exe"); }
  console.log("built ravyn.exe");
}

/* ---- ravyn-setup.exe: the one Windows download (a separate file on the release, not inside the kit) */
if (csc) {
  const REL = join(KIT, "..", "release"); mkdirSync(REL, { recursive: true });
  const r2 = spawnSync(csc, ["/nologo", "/target:winexe", "/optimize+", `/win32icon:${icoFile}`, `/out:${join(REL, "ravyn-setup.exe")}`, `/resource:${join(HERE, "icon-256.png")},ravyn.png`, "/r:System.Windows.Forms.dll", "/r:System.Drawing.dll", "/r:System.IO.Compression.dll", "/r:System.IO.Compression.FileSystem.dll", join(HERE, "setup.cs")], { encoding: "utf8" });
  if (r2.status !== 0) { console.log(r2.stdout, r2.stderr); process.exit(1); }
  console.log("built release/ravyn-setup.exe");
}
/* ---- Install ravyn (Mac).command: the one Mac download (LF line ends; git marks it runnable) */
{
  const REL = join(KIT, "..", "release"); mkdirSync(REL, { recursive: true });
  writeFileSync(join(REL, "Install ravyn (Mac).command"), readFileSync(join(HERE, "mac-install.sh"), "utf8").replace(/\r\n/g, "\n"));
  console.log("built release/Install ravyn (Mac).command");
  // a browser download of a bare .command loses its run bit ("could not be executed because you do
  // not have appropriate access privileges"); inside a zip the bit survives (the Mac unzips it on open).
  // NEVER attach this zip to a release: ravyn 2.0.1 installers and updaters take the FIRST .zip on the
  // release, so a second zip there breaks every install. Share it some other way if ever needed.
  const py = `import zipfile,sys,stat\nz=zipfile.ZipFile(sys.argv[2],"w",zipfile.ZIP_DEFLATED)\ni=zipfile.ZipInfo("Install ravyn.command",(2026,1,1,0,0,0))\ni.create_system=3\ni.external_attr=(stat.S_IFREG|0o755)<<16\ni.compress_type=zipfile.ZIP_DEFLATED\nz.writestr(i,open(sys.argv[1],"rb").read())\nz.close()`;
  const zr = ["python", "python3"].map((p) => spawnSync(p, ["-I", "-c", py, join(REL, "Install ravyn (Mac).command"), join(REL, "Install-ravyn-Mac.zip")], { encoding: "utf8" })).find((r) => r.status === 0);
  console.log(zr ? "built release/Install-ravyn-Mac.zip (the double-click Mac download, keeps the run bit)" : "skipped Install-ravyn-Mac.zip: Python not found");
}

/* ---- ravyn.app */
const APP = join(KIT, "ravyn.app", "Contents");
rmSync(join(KIT, "ravyn.app"), { recursive: true, force: true });
mkdirSync(join(APP, "MacOS"), { recursive: true }); mkdirSync(join(APP, "Resources"), { recursive: true });
writeFileSync(join(APP, "MacOS", "ravyn"), readFileSync(join(HERE, "mac-launcher.sh"), "utf8").replace(/\r\n/g, "\n"));
writeFileSync(join(APP, "Resources", "ravyn.icns"), icns());
writeFileSync(join(APP, "Info.plist"), `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>ravyn</string>
  <key>CFBundleDisplayName</key><string>ravyn</string>
  <key>CFBundleIdentifier</key><string>app.ravyn.reelkit</string>
  <key>CFBundleExecutable</key><string>ravyn</string>
  <key>CFBundleIconFile</key><string>ravyn</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>2.0</string>
  <key>CFBundleVersion</key><string>2.0</string>
  <key>LSMinimumSystemVersion</key><string>10.13</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSDocumentsFolderUsageDescription</key><string>ravyn opens your reels, scripts and recordings from the kit folder.</string>
  <key>NSDesktopFolderUsageDescription</key><string>ravyn opens your reels, scripts and recordings from the kit folder.</string>
  <key>NSDownloadsFolderUsageDescription</key><string>ravyn opens your reels, scripts and recordings from the kit folder.</string>
  <key>NSAppleEventsUsageDescription</key><string>ravyn shows short messages and opens Terminal when you log in to your agent.</string>
</dict>
</plist>
`);
console.log("built ravyn.app (git must mark ravyn.app/Contents/MacOS/ravyn as executable: git update-index --chmod=+x)");
