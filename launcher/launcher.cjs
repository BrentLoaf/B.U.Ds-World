// BUD.exe: only starts things. It finds the newest installed version of B.U.D's app,
// starts his core in the background (hidden), and the core opens the room in your browser.
// If he's already running, the core just opens the room again.
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

const exeDir = path.dirname(process.execPath);
const data = path.join(process.env.LOCALAPPDATA || require('node:os').homedir(), 'BUD');
fs.mkdirSync(data, { recursive: true });

function appDir() {
  try {
    const cur = fs.readFileSync(path.join(data, 'current.txt'), 'utf8').trim();
    if (cur && fs.existsSync(path.join(cur, 'core', 'main.mjs')) && fs.existsSync(path.join(cur, 'node_modules'))) return cur;
  } catch {}
  return path.join(exeDir, 'app');
}

const app = appDir();
const node = path.join(exeDir, 'runtime', 'node.exe');
if (!fs.existsSync(node)) { fail(`Missing ${node}. Please unzip the whole BUD folder.`); }
const log = fs.openSync(path.join(data, 'launcher.log'), 'a');
const child = spawn(node, [path.join(app, 'core', 'main.mjs')], {
  cwd: app, detached: true, windowsHide: true, stdio: ['ignore', log, log],
  env: { ...process.env, BUD_DATA: data, BUD_EXE: process.execPath },
});
child.unref();
setTimeout(() => process.exit(0), 300);

function fail(msg) {
  try {
    spawn('powershell.exe', ['-NoProfile', '-Command', `Add-Type -AssemblyName PresentationFramework; [System.Windows.MessageBox]::Show('${msg.replace(/'/g, "''")}', 'B.U.D')`], { windowsHide: true, detached: true }).unref();
  } catch {}
  setTimeout(() => process.exit(1), 300);
}
