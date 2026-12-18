// Small Windows helpers using built-in PowerShell (no extra installs).
import { execFile, spawn } from 'node:child_process';
const isWin = process.platform === 'win32';

function ps(script, timeoutMs = 120000) {
  return new Promise((resolve) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
      { windowsHide: true, timeout: timeoutMs }, (err, stdout) => resolve(err ? '' : String(stdout).trim()));
  });
}

// Dedicated graphics memory in bytes (largest adapter), or 0 if unknown.
export async function detectVram() {
  if (process.env.BUD_VRAM_GB) return +process.env.BUD_VRAM_GB * 1024 ** 3;
  if (!isWin) return 0;
  const out = await ps(`Get-ItemProperty -Path 'HKLM:\\SYSTEM\\ControlSet001\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}\\0*' -Name 'HardwareInformation.qwMemorySize' -ErrorAction SilentlyContinue | ForEach-Object { $_.'HardwareInformation.qwMemorySize' }`, 20000);
  const vals = out.split(/\s+/).map(Number).filter(n => n > 0);
  return vals.length ? Math.max(...vals) : 0;
}

const esc = (s) => String(s).replace(/'/g, "''").replace(/[<>&]/g, '');

export async function notify(title, text) {
  console.log(`[notify] ${title}: ${text}`);
  if (!isWin) return;
  await ps(`
[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null
[Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime] | Out-Null
$x = New-Object Windows.Data.Xml.Dom.XmlDocument
$x.LoadXml('<toast><visual><binding template="ToastGeneric"><text>${esc(title)}</text><text>${esc(text)}</text></binding></visual></toast>')
$app = '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe'
[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($app).Show([Windows.UI.Notifications.ToastNotification]::new($x))`, 20000);
}

// Asked when the browser window closes. Resolves 'pause' | 'keep' | 'shutdown' | 'timeout'.
export async function askOnClose(seconds = 60) {
  if (!isWin) return 'timeout';
  const out = await ps(`
Add-Type -AssemblyName System.Windows.Forms
$f = New-Object Windows.Forms.Form
$f.Text = 'B.U.D'; $f.Width = 430; $f.Height = 190; $f.TopMost = $true; $f.StartPosition = 'CenterScreen'
$f.FormBorderStyle = 'FixedDialog'; $f.MaximizeBox = $false; $f.MinimizeBox = $false
$l = New-Object Windows.Forms.Label
$l.Text = "You closed B.U.D's window. What should he do?\`n(If you don't choose, he pauses in ${seconds} seconds.)"
$l.AutoSize = $false; $l.Width = 400; $l.Height = 50; $l.Left = 12; $l.Top = 14
$f.Controls.Add($l)
function B($t, $res, $x) { $b = New-Object Windows.Forms.Button; $b.Text = $t; $b.Width = 120; $b.Height = 34; $b.Left = $x; $b.Top = 80; $b.DialogResult = $res; $f.Controls.Add($b) }
B 'Pause him' ([Windows.Forms.DialogResult]::Yes) 12
B 'Keep running' ([Windows.Forms.DialogResult]::No) 146
B 'Shut down' ([Windows.Forms.DialogResult]::Abort) 280
$t = New-Object Windows.Forms.Timer; $t.Interval = ${seconds * 1000}; $t.Add_Tick({ $f.Close() }); $t.Start()
$res = $f.ShowDialog()
if ($res -eq 'Yes') { 'pause' } elseif ($res -eq 'No') { 'keep' } elseif ($res -eq 'Abort') { 'shutdown' } else { 'timeout' }`, (seconds + 10) * 1000);
  return ['pause', 'keep', 'shutdown'].includes(out) ? out : 'timeout';
}

// Native folder picker. Resolves the chosen folder, or '' if cancelled.
export async function chooseFolder(start = '') {
  if (!isWin) return '';
  const esc = (t) => String(t).replace(/'/g, "''");
  return ps(`
Add-Type -AssemblyName System.Windows.Forms
$o = New-Object Windows.Forms.Form; $o.TopMost = $true; $o.ShowInTaskbar = $false; $o.WindowState = 'Minimized'; $o.Show(); $o.Hide()
$d = New-Object Windows.Forms.FolderBrowserDialog
$d.Description = "Choose where B.U.D's brain backup is kept"
$d.ShowNewFolderButton = $true
if ('${esc(start)}' -ne '') { $d.SelectedPath = '${esc(start)}' }
if ($d.ShowDialog($o) -eq 'OK') { $d.SelectedPath }`, 10 * 60 * 1000);
}

export function openBrowser(url) {
  if (isWin) spawn('cmd', ['/c', 'start', '', url], { detached: true, windowsHide: true }).unref();
  else console.log(`Open ${url} in your browser`);
}
