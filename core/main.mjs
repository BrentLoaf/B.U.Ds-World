// B.U.D core: the small, stable program that holds his brain and body.
// The world (the room in your browser) connects to it over a WebSocket. The world can
// be closed, reloaded or rebuilt at any time without touching his brain.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { WebSocketServer } from 'ws';
import { create, globals } from 'webgpu';
import { backupPath, readHeader, writeBackup, loadBackup, cleanPartial } from './backup.mjs';
import { detectVram, notify, askOnClose, openBrowser, chooseFolder } from './win.mjs';
import { latestRelease, download, partHashes, tidyVersions } from './updates.mjs';
import { createTv } from './tv.mjs';

Object.assign(globalThis, globals);
const isWin = process.platform === 'win32';
const APP_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = process.env.BUD_DATA || (isWin ? path.join(process.env.LOCALAPPDATA || os.homedir(), 'BUD') : path.join(os.homedir(), '.bud-data'));
const PORT = +process.env.BUD_PORT || 7777;
const ARGS = new Set(process.argv.slice(2));
fs.mkdirSync(DATA, { recursive: true });
// settings: where his one brain backup lives (any folder, e.g. another drive), and where it was last saved
const SETTINGS = path.join(DATA, 'settings.json');
const settings = (() => { try { return JSON.parse(fs.readFileSync(SETTINGS, 'utf8')); } catch { return {}; } })();
const saveSettings = () => { fs.writeFileSync(SETTINGS + '.tmp', JSON.stringify(settings, null, 2)); fs.renameSync(SETTINGS + '.tmp', SETTINGS); };
const backupDir = () => settings.backupDir || DATA;
const freeBytes = (dir) => { try { const f = fs.statfsSync(dir); return f.bavail * f.bsize; } catch { return Infinity; } };
const GB = (b) => (b / 1024 ** 3).toFixed(1);
let needBytes = 0, folderWaiters = [], backupProblem = null, lastProblemNote = 0;
const logFile = fs.createWriteStream(path.join(DATA, 'core.log'), { flags: 'a' });
const log = (...a) => { const s = `[${new Date().toISOString()}] ${a.join(' ')}`; console.log(s); logFile.write(s + '\n'); };
const VERSION = JSON.parse(fs.readFileSync(path.join(APP_DIR, 'version.json'), 'utf8'));
log(`B.U.D core ${VERSION.tag} starting from ${APP_DIR}`);

// ---------------- state ----------------
let appDir = APP_DIR;
let worldDir = path.join(APP_DIR, 'world', 'dist');
let engine, bodyMod, rt, body, store, device, gpuName = 'GPU';
// keep the GPU instance and adapter referenced forever: if they are garbage collected, Dawn crashes
const KEEP = {};
let paused = false, shuttingDown = false, phase = 'starting', phaseText = 'Starting', phaseFrac = 0;
let missingBrain = false, backupBusy = false, lastBackup = 0, update = null, updateBusy = false;
const clients = new Set();

const send = (ws, msg) => { if (ws.readyState === 1) ws.send(typeof msg === 'string' || Buffer.isBuffer(msg) ? msg : JSON.stringify(msg)); };
const broadcast = (msg) => { const s = Buffer.isBuffer(msg) ? msg : JSON.stringify(msg); for (const c of clients) send(c, s); };
const setPhase = (p, text, frac = 0) => { phase = p; phaseText = text; phaseFrac = frac; broadcast({ t: 'phase', phase, text, frac }); };

// ---------------- HTTP: serves the world and TV videos ----------------
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.json': 'application/json', '.mp4': 'video/mp4', '.wasm': 'application/wasm' };
const tv = createTv(DATA, (m) => broadcast(m));
function serveFile(req, res, file) {
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404); return res.end('not found'); }
    const type = MIME[path.extname(file)] || 'application/octet-stream';
    const range = req.headers.range?.match(/bytes=(\d*)-(\d*)/);
    if (range) {
      const a = range[1] ? +range[1] : 0, b = range[2] ? +range[2] : st.size - 1;
      res.writeHead(206, { 'Content-Type': type, 'Content-Range': `bytes ${a}-${b}/${st.size}`, 'Accept-Ranges': 'bytes', 'Content-Length': b - a + 1 });
      return fs.createReadStream(file, { start: a, end: b }).pipe(res);
    }
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': st.size, 'Accept-Ranges': 'bytes', 'Cache-Control': type === 'text/html' ? 'no-cache' : 'public, max-age=3600' });
    fs.createReadStream(file).pipe(res);
  });
}
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname.startsWith('/tv/')) return serveFile(req, res, path.join(tv.cacheDir, path.basename(url.pathname)));
  if (url.pathname === '/api/health') { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ ok: true, phase, version: VERSION.tag })); }
  let p = path.normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, '');
  if (p === '/' || p === '\\') p = '/index.html';
  const file = path.join(worldDir, p);
  if (!file.startsWith(worldDir)) { res.writeHead(403); return res.end(); }
  if (!fs.existsSync(file)) return serveFile(req, res, path.join(worldDir, 'index.html'));
  serveFile(req, res, file);
});
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 8 * 1024 * 1024 });
wss.on('error', () => {}); // server errors are handled in listen()

// ---------------- GPU + brain ----------------
async function loadModules(dir, bust = '') {
  engine = await import(pathToFileURL(path.join(dir, 'brain', 'engine.mjs')).href + bust);
  bodyMod = await import(pathToFileURL(path.join(dir, 'brain', 'body.mjs')).href + bust);
}

async function startBrain() {
  const gpu = create([]);
  const adapter = await gpu.requestAdapter({ powerPreference: 'high-performance' });
  KEEP.gpu = gpu; KEEP.adapter = adapter;
  if (!adapter) throw new Error('No graphics card found (WebGPU)');
  gpuName = adapter.info?.description || adapter.info?.vendor || 'GPU';
  const L = adapter.limits;
  device = await adapter.requestDevice({ requiredLimits: {
    maxBufferSize: L.maxBufferSize, maxStorageBufferBindingSize: L.maxStorageBufferBindingSize,
    maxStorageBuffersPerShaderStage: Math.min(10, L.maxStorageBuffersPerShaderStage),
  } });
  KEEP.device = device;
  device.lost.then((e) => { log('GPU device lost:', e.message); if (!shuttingDown) { setPhase('error', 'The graphics card stopped the brain. Restart B.U.D to load his last backup.'); } });
  device.addEventListener?.('uncapturederror', (e) => log('GPU error:', e.error?.message));
  log(`GPU: ${gpuName}`);
  await loadModules(appDir);
  body = bodyMod.createBody();
  let bfile = backupPath(backupDir());
  if (!fs.existsSync(bfile)) {
    const others = [settings.brainAt, backupPath(DATA)].filter(f => f && fs.existsSync(f));
    if (others.length) { bfile = others[0]; settings.backupDir = path.dirname(bfile); if (settings.backupDir === DATA) delete settings.backupDir; saveSettings(); }
    else if (settings.brainAt) {
      log(`His backup is missing: ${settings.brainAt}`);
      setPhase('error', `Can't find his brain backup at ${settings.brainAt}. If it's on another drive, plug it in, then start B.U.D again. (He won't start over without it.)`);
      missingBrain = true;
      return;
    }
  }
  cleanPartial(path.dirname(bfile));
  if (fs.existsSync(bfile)) {
    const header = readHeader(bfile);
    header.plan = engine.revivePlan ? engine.revivePlan(header.plan) : header.plan;
    setPhase('loading', 'Waking B.U.D from his backup', 0);
    log(`Loading backup from ${header.savedAt}: ${header.plan.N} neurons`);
    store = engine.allocate(device, header.plan, header.seed, L);
    await loadBackup(bfile, header, store, (f) => setPhase('loading', 'Waking B.U.D from his backup', f));
    if (header.body) body.load(header.body);
    rt = engine.attach(store, header.carry || {});
    if (settings.brainAt !== bfile) { settings.brainAt = bfile; saveSettings(); }
  } else {
    // a new B.U.D: the biggest brain that fits in half of the graphics memory
    const vram = await detectVram();
    let budget = vram ? vram / 2 : (+process.env.BUD_BUDGET_GB || 0.5) * 1024 ** 3;
    const eyeRes = +process.env.BUD_EYES || 256;
    log(`Graphics memory ${(vram / 1024 ** 3).toFixed(1)} GB -> brain budget ${(budget / 1024 ** 3).toFixed(2)} GB, eyes ${eyeRes}x${eyeRes}`);
    // never grow a brain that can't be saved: check the backup drive has room first
    {
      const p0 = engine.planFor(budget, eyeRes);
      needBytes = p0.N * (16 + engine.K * 8) * 1.02 + 64 * 1024 ** 2;
      while (freeBytes(backupDir()) < needBytes) {
        const dir = backupDir();
        log(`Not enough space to save his brain in ${dir}: needs ${GB(needBytes)} GB, ${GB(freeBytes(dir))} GB free`);
        setPhase('needFolder', `His brain needs about ${GB(needBytes)} GB to be saved, but ${dir} only has ${GB(freeBytes(dir))} GB free. Choose a folder on a drive with more space.`);
        await new Promise((r) => folderWaiters.push(r));
      }
    }
    for (let tries = 0; tries < 8; tries++) {
      const plan = engine.planFor(budget, eyeRes);
      device.pushErrorScope('out-of-memory');
      const s = engine.allocate(device, plan, (Math.random() * 2 ** 32) >>> 0, L);
      const err = await device.popErrorScope();
      if (!err) { store = s; break; }
      log(`Not enough memory for ${plan.N} neurons, trying smaller`);
      for (const c of s.chunks) c.buf.destroy(); s.state.destroy();
      budget *= 0.85;
    }
    if (!store) throw new Error('Not enough graphics memory for a brain');
    engine.initState(store);
    setPhase('wiring', 'Growing his newborn brain', 0);
    const t0 = Date.now();
    await engine.wire(store, (f) => setPhase('wiring', 'Growing his newborn brain', f), Math.max(1, os.cpus().length - 1));
    log(`Wired ${store.plan.N} neurons in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    rt = engine.attach(store, {});
    await doBackup('first');
  }
  phase = rt.C.born ? 'live' : 'prenatal';
  setPhase(phase, phase === 'live' ? 'Awake' : 'Practicing before birth', rt.prenatalFraction);
  broadcast(info());
}

function info() {
  if (!store || !rt) return { t: 'info', ready: false, version: VERSION.tag };
  return {
    t: 'info', ready: true, version: VERSION.tag, gpuName, N: store.plan.N, K: store.K, bytes: store.bytes,
    counts: store.plan.counts, eyeRes: store.plan.eyeRes, born: rt.C.born, engine: rt.version,
  };
}

// ---------------- backups ----------------
let holdTicks = false, backupPromise = null;
function doBackup(why, dir) {
  if (!store) return Promise.resolve(false);
  if (backupBusy) return backupPromise.then(() => why === 'shutdown' || why === 'handover' || why === 'before update' || dir ? doBackup(why, dir) : false);
  backupPromise = doBackupNow(why, dir || backupDir());
  return backupPromise;
}
function backupInfo(extra = {}) {
  return { t: 'backupInfo', dir: backupDir(), file: backupPath(backupDir()), at: lastBackup ? new Date(lastBackup).toISOString() : null, ...extra };
}
async function doBackupNow(why, dir) {
  backupBusy = true;
  const t0 = Date.now();
  log(`Backup (${why}) starting`);
  broadcast({ t: 'backup', busy: true, why });
  try {
    holdTicks = true;
    await rt.idle();
    holdTicks = false;
    const meta = { engine: rt.version, plan: store.plan, seed: store.seed, carry: { ...rt.C, reflex: rt.reflex.save() }, body: body.save(), version: VERSION.tag };
    fs.mkdirSync(dir, { recursive: true });
    try { const f = fs.statfsSync(dir), free = f.bavail * f.bsize, have = fs.existsSync(backupPath(dir)) ? 0 : 0;
      if (free - have < store.bytes * 1.05 + 64 * 1024 ** 2) throw new Error(`not enough free space in ${dir} (needs ${(store.bytes / 1024 ** 3).toFixed(1)} GB)`); } catch (e) { if (/free space/.test(e.message)) throw e; }
    const r = await writeBackup(dir, store, meta, (f) => broadcast({ t: 'backup', busy: true, frac: f, why }));
    lastBackup = Date.now();
    if (backupProblem) { backupProblem = null; broadcast({ t: 'backupProblem', problem: null }); }
    if (settings.brainAt !== backupPath(dir)) { settings.brainAt = backupPath(dir); saveSettings(); }
    if (dir === backupDir()) broadcast(backupInfo());
    log(`Backup done: ${(r.bytes / 1024 ** 3).toFixed(2)} GB in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    broadcast({ t: 'backup', busy: false, at: new Date().toISOString() });
    return true;
  } catch (e) {
    log('Backup failed:', e.message);
    const full = /ENOSPC|free space/i.test(e.message);
    backupProblem = { dir, error: full ? `${dir} is full` : e.message };
    broadcast({ t: 'backup', busy: false, error: e.message });
    broadcast({ t: 'backupProblem', problem: backupProblem });
    if (Date.now() - lastProblemNote > 30 * 60_000) { lastProblemNote = Date.now(); notify("B.U.D's brain couldn't be saved", `${backupProblem.error}. Open his room and choose another folder.`); }
    return false;
  } finally { backupBusy = false; holdTicks = false; }
}

async function shutdown(why) {
  if (shuttingDown) return;
  shuttingDown = true; paused = true;
  log(`Shutting down (${why})`);
  const before = [phase, phaseText, phaseFrac];
  setPhase('stopping', 'Saving his brain, then shutting down', 0);
  const ok = !store || !rt || await doBackup('shutdown');
  if (!ok && !/SIG/.test(why)) {
    log('Not shutting down: his brain could not be saved');
    shuttingDown = false; paused = false;
    setPhase(...before);
    broadcast({ t: 'pause', paused });
    broadcast({ t: 'backupProblem', problem: backupProblem, onShutdown: true });
    return;
  }
  broadcast({ t: 'phase', phase: 'off', text: 'B.U.D is shut down safely. His brain is backed up.' });
  setTimeout(() => process.exit(0), 300);
}

// Move his backup to another folder: write a fresh, checked backup there first,
// then switch to it, and only then remove the old file (so there is still only one).
async function moveBackup(dir) {
  dir = path.resolve(String(dir || '').trim());
  const say = (error, extra) => broadcast(backupInfo({ error, ...extra }));
  if (!String(dir || '').trim()) return say('No folder chosen');
  const oldFile = backupPath(backupDir()), newFile = backupPath(dir);
  try { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, '.bud-test'), 'ok'); fs.unlinkSync(path.join(dir, '.bud-test')); }
  catch (e) { return say(`Can't write to ${dir}`); }
  const need = store ? store.plan.N * (16 + store.K * 8) * 1.02 + 64 * 1024 ** 2 : needBytes;
  if (need && freeBytes(dir) < need && !fs.existsSync(newFile)) return say(`${dir} only has ${GB(freeBytes(dir))} GB free; his brain needs about ${GB(need)} GB`);
  if (!rt) { // no brain yet (or still growing): remember the folder; the first backup goes there
    settings.backupDir = path.resolve(dir) === path.resolve(DATA) ? undefined : dir; saveSettings();
    log(`His backups will be saved in ${dir}`);
    say(null, { moved: true });
    const w = folderWaiters; folderWaiters = []; w.forEach((r) => r());
    return;
  }
  if (path.resolve(oldFile).toLowerCase() === newFile.toLowerCase()) return doBackup('manual');
  if (fs.existsSync(newFile)) {
    try { if (readHeader(newFile).seed !== store.seed) return say('That folder already has a different B.U.D brain in it. Move that file somewhere else first.'); }
    catch { return say('That folder already has a file called brain.bud. Move it somewhere else first.'); }
  }
  log(`Moving his backup to ${dir}`);
  broadcast(backupInfo({ moving: dir }));
  const ok = await doBackup('move', dir);
  if (!ok) return say(`Couldn't save his brain to ${dir}. It stays where it was.`);
  settings.backupDir = path.resolve(dir) === path.resolve(DATA) ? undefined : dir;
  settings.brainAt = newFile; saveSettings();
  try { fs.unlinkSync(oldFile); } catch {}
  try { fs.unlinkSync(oldFile + '.saving'); } catch {}
  log(`His backup now lives at ${newFile}`);
  say(null, { moved: true });
}

// ---------------- updates ----------------
let lastCheck = 0;
const updateMsg = () => ({ t: 'update', current: VERSION.tag, checked: lastCheck ? new Date(lastCheck).toISOString() : null,
  update: update && { tag: update.tag, name: update.name, notes: update.notes, error: update.error } });
async function checkUpdate() {
  try {
    const rel = await latestRelease(DATA);
    if (rel.error) { update = { error: rel.error }; }
    else if (rel.tag && rel.tag !== VERSION.tag && rel.asset && rel.tag !== update?.installed) update = { tag: rel.tag, name: rel.name, notes: rel.notes, rel };
    else update = null;
    lastCheck = Date.now();
    broadcast(updateMsg());
  } catch (e) { log('Update check failed:', e.message); update = { error: `Couldn't reach GitHub (${e.message})` }; lastCheck = Date.now(); broadcast(updateMsg()); }
}

async function installUpdate() {
  if (!update?.rel || updateBusy) return;
  updateBusy = true;
  const rel = update.rel;
  try {
    broadcast({ t: 'updateStatus', text: 'Downloading update…' });
    let lastPct = -1;
    const dir = await download(DATA, rel, (f) => { const p = Math.round(f * 100); if (p !== lastPct && p % 5 === 0) { lastPct = p; broadcast({ t: 'updateStatus', text: `Downloading update… ${p}%` }); } });
    const before = partHashes(appDir), after = partHashes(dir);
    broadcast({ t: 'updateStatus', text: 'Backing up his brain first…' });
    await doBackup('before update');
    fs.writeFileSync(path.join(DATA, 'current.txt'), dir);
    if (after.core !== before.core) {
      // rare: the core itself changed -> hand over to the new core (brain reloads from the fresh backup)
      log(`Core changed, handing over to ${dir}`);
      broadcast({ t: 'updateStatus', text: 'Restarting the core. He will be back in a moment…' });
      paused = true; shuttingDown = true;
      await doBackup('handover');
      server.close(); for (const c of clients) c.close();
      const node = process.execPath;
      spawn(node, [path.join(dir, 'core', 'main.mjs'), '--handover'], { detached: true, stdio: 'ignore', windowsHide: true, env: process.env }).unref();
      setTimeout(() => process.exit(0), 200);
      return;
    }
    if (after.brain !== before.brain) {
      log('Hot-swapping brain engine');
      broadcast({ t: 'updateStatus', text: 'Swapping in the new brain code…' });
      const wasPaused = paused; paused = true;
      await rt.idle();
      const carry = rt.detach();
      const bodySaved = body.save();
      await loadModules(dir, `?v=${Date.now()}`);
      if (engine.migrate) await engine.migrate(store, carry);
      rt = engine.attach(store, carry);
      body = bodyMod.createBody(); body.load(bodySaved);
      paused = wasPaused;
    }
    appDir = dir;
    if (after.world !== before.world) { worldDir = path.join(dir, 'world', 'dist'); broadcast({ t: 'reload' }); }
    tidyVersions(DATA, [dir]);
    update.installed = rel.tag;
    VERSION.tag = rel.tag;
    update = null;
    broadcast({ t: 'updateStatus', text: `Updated to ${rel.tag}`, done: true });
    broadcast({ t: 'update', update: null });
    broadcast(info());
    log(`Updated to ${rel.tag}`);
  } catch (e) {
    log('Update failed:', e.message);
    broadcast({ t: 'updateStatus', text: `Update failed: ${e.message}`, error: true });
  } finally { updateBusy = false; }
}

// ---------------- world connection ----------------
let viewers = new Set(), lastWorldSeen = Date.now(), asking = false, pausedByClose = false;
wss.on('connection', (ws) => {
  clients.add(ws);
  ws.binaryType = 'nodebuffer';
  if (pausedByClose) { pausedByClose = false; paused = false; log('World reconnected: waking up'); }
  send(ws, { t: 'phase', phase, text: phaseText, frac: phaseFrac });
  send(ws, info());
  send(ws, backupInfo());
  if (backupProblem) send(ws, { t: 'backupProblem', problem: backupProblem });
  send(ws, { t: 'pause', paused });
  send(ws, updateMsg());
  ws.on('message', (data, isBinary) => {
    if (isBinary) {
      // eyes: [1][res lo][res hi][left res*res][right res*res]
      if (data[0] === 1 && rt) {
        const res = data[1] | (data[2] << 8), P = res * res;
        if (data.length >= 3 + 2 * P) rt.setEyes(data.subarray(3, 3 + P), data.subarray(3 + P, 3 + 2 * P), res);
      }
      return;
    }
    let m; try { m = JSON.parse(data); } catch { return; }
    onMessage(ws, m);
  });
  ws.on('close', () => { clients.delete(ws); viewers.delete(ws); if (!clients.size) lastWorldSeen = Date.now(); });
});

function onMessage(ws, m) {
  if (m.t === 'backupMove') return moveBackup(m.dir);
  if (m.t === 'backupBrowse') return chooseFolder(backupDir()).then((d) => { if (d) moveBackup(d); else send(ws, backupInfo({ browsed: true })); });
  if (!rt || !body) { if (m.t === 'shutdown') shutdown('button'); return; }
  const live = phase === 'live' && !paused;
  switch (m.t) {
    case 'ears': if (live) rt.setCochlea(Float32Array.from(m.b)); body.loudness = m.loud ?? body.loudness; break;
    case 'light': body.light = m.v; break;
    case 'touch': if (!live) break; body.touch(m.s); rt.touchPart(m.part ?? 2, m.s * 2); if (m.part === 4 || m.part === 5) rt.reflex.palm(m.part - 4); break;
    case 'feed': if (live) body.feed(); break;
    case 'cuddle': if (live) { body.cuddle(); rt.touchPart(2, 1); rt.touchPart(3, 1); } break;
    case 'startle': if (live) { body.startle(m.s); rt.reflex.startle(m.s); } break;
    case 'sound': if (live) rt.reflex.hear(m.az, m.el, m.loud); break;
    case 'new': if (live) body.newThing(m.s); break;
    case 'social': if (live) body.socialCue(Math.min(1, +m.s || 0) * 0.25); break;
    case 'viewer': if (m.on) { viewers.add(ws); const s = rt.viewerSample(); const b = Buffer.alloc(5 + s.pos.byteLength + s.reg.byteLength); b[0] = 2; b.writeUInt32LE(s.total, 1); Buffer.from(s.pos.buffer, s.pos.byteOffset, s.pos.byteLength).copy(b, 5); Buffer.from(s.reg).copy(b, 5 + s.pos.byteLength); send(ws, b); } else viewers.delete(ws); break;
    case 'pause': if (phase === 'live' || phase === 'prenatal') { paused = !!m.on; pausedByClose = false; broadcast({ t: 'pause', paused }); log(paused ? 'Paused' : 'Resumed'); } break;
    case 'shutdown': shutdown('emergency button'); break;
    case 'installUpdate': installUpdate(); break;
    case 'checkUpdate': checkUpdate(); break;
    case 'tv': tv.play(String(m.url || '')); break;
    case 'backupNow': doBackup('manual'); break;
    case 'backupMove': moveBackup(m.dir); break;
    case 'backupBrowse': chooseFolder(backupDir()).then((d) => { if (d) moveBackup(d); else ws.send(JSON.stringify(backupInfo({ browsed: true }))); }); break;
    case 'log': log(`[room] ${String(m.msg).slice(0, 600)}`); break;
  }
}

// ---------------- main loop ----------------
let last = performance.now(), motorT = 0, stateT = 0, viewT = 0, wasAsleep = null;
async function loop() {
  const now = performance.now(), dt = Math.min(0.25, (now - last) / 1000); last = now;
  if (rt && body && !shuttingDown && !holdTicks) {
    if (!paused) body.step(dt);
    if (phase === 'prenatal') {
      body.asleep = true;
      if (!paused) rt.tick(dt, body, 'prenatal');
      if (rt.C.born) {
        phase = 'live'; body.asleep = false; body.wakeReason = 'born';
        setPhase('live', 'Born! Awake for the first time');
        notify('B.U.D was born', 'He finished practicing and just opened his eyes for the first time.');
        broadcast(info());
        doBackup('birth');
      }
    } else if (phase === 'live') rt.tick(dt, body, paused ? 'paused' : 'live');
    // face seen -> small social signal
    if (phase === 'live' && !paused && rt.reflex.state.face > 0.3) body.socialCue(rt.reflex.state.face * dt);
    // sleep / wake notifications
    if (phase === 'live') {
      if (wasAsleep !== null && wasAsleep !== body.asleep) {
        const text = body.asleep ? 'B.U.D fell asleep' : `B.U.D woke up${body.wakeReason === 'startled' ? ' (something startled him)' : ''}`;
        notify('B.U.D', text);
        broadcast({ t: 'notify', text, asleep: body.asleep });
      }
      wasAsleep = body.asleep;
    }
    motorT += dt; stateT += dt; viewT += dt;
    if (motorT > 0.05 && phase === 'live') { motorT = 0; if (!paused) broadcast({ t: 'motor', m: rt.motorOut(body), cry: rt.reflex.state.cry }); }
    if (stateT > 0.25) {
      stateT = 0;
      broadcast({
        t: 'state', asleep: body.asleep, hours: body.hours, h: body.h, glucose: body.glucose, energy: body.energy, stomach: body.stomach,
        rates: Array.from(rt.regionRate), sps: rt.stepsPerSec, spikes: rt.spikesPerSec, live: rt.C.liveSyn, prenatal: rt.prenatalFraction,
        face: rt.reflex.state.face, paused, lastBackup, push: rt.pushMode, learn: rt.learn && { M: +rt.learn.M.toFixed(3), ach: +rt.learn.ach.toFixed(2) },
      });
      if (phase === 'prenatal') broadcast({ t: 'phase', phase, text: 'Practicing before birth', frac: rt.prenatalFraction });
    }
    if (viewT > 0.08 && viewers.size) {
      viewT = 0;
      rt.sampleActivity().then((a) => { if (!a) return; const b = Buffer.alloc(1 + a.length); b[0] = 3; Buffer.from(a.buffer, a.byteOffset, a.length).copy(b, 1); for (const v of viewers) send(v, b); }).catch(() => {});
    }
    // hourly backup
    if (Date.now() - lastBackup > 3600_000 && lastBackup) doBackup('hourly');
    // world window closed?
    if (!clients.size && !asking && Date.now() - lastWorldSeen > 5000 && isWin && phase !== 'off' && !process.env.BUD_HEADLESS) {
      asking = true;
      askOnClose(60).then((choice) => {
        log(`Window closed -> ${choice}`);
        if (choice === 'shutdown') return shutdown('window closed');
        if (clients.size) return; // came back already
        if (choice === 'pause') paused = true;
        if (choice === 'timeout') { paused = true; pausedByClose = true; } // sleeps until the room opens again
      }).finally(() => { asking = false; lastWorldSeen = Infinity; });
    }
    if (clients.size) lastWorldSeen = Date.now();
  }
  setTimeout(loop, 4);
}

// ---------------- start ----------------
process.on('uncaughtException', (e) => log('Error:', e.stack || e.message));
process.on('unhandledRejection', (e) => log('Error:', e?.stack || e));
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => shutdown(sig));

// Listen first: if another B.U.D core already owns the port, don't load a second copy of his brain.
const HOST = process.env.BUD_LISTEN_ALL ? '0.0.0.0' : '127.0.0.1';
function listen(tries = 0) {
  const onErr = (e) => {
    if (e.code === 'EADDRINUSE' && ARGS.has('--handover') && tries < 40) return setTimeout(() => listen(tries + 1), 250);
    if (e.code === 'EADDRINUSE') { log('B.U.D is already running; opening his room instead.'); if (!ARGS.has('--no-browser')) openBrowser(`http://localhost:${PORT}`); setTimeout(() => process.exit(0), 500); return; }
    log('Server error:', e.message); process.exit(1);
  };
  server.once('error', onErr);
  server.listen(PORT, HOST, () => {
    server.off('error', onErr);
    log(`World at http://localhost:${PORT}`);
    if (!ARGS.has('--handover') && !ARGS.has('--no-browser')) openBrowser(`http://localhost:${PORT}`);
    startBrain().then(() => { lastBackup ||= Date.now(); loop(); }).catch((e) => { log('Could not start brain:', e.stack || e.message); setPhase('error', `Could not start his brain: ${e.message}`); });
  });
}
listen();
setTimeout(checkUpdate, 5000); setInterval(checkUpdate, 10 * 60_000);
