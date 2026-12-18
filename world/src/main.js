// B.U.D's room. This page is only the world: his brain and body chemistry run in the
// core program (started by BUD.exe). The room sends what his eyes, ears and skin sense,
// and gets back his movements and voice. Closing or reloading this page never touches his brain.
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { buildRoom } from './room.js';
import { buildBud } from './bud.js';
import { createPlayer } from './player.js';
import { createAudio } from './audio.js';
import { createTV } from './tv.js';
import { createVoice } from './voice.js';
import { createAvatar } from './avatar.js';
import { createLink } from './link.js';
import { createViewer, centroidsFrom } from './viewer.js';
import { HORMONES } from '../../brain/body.mjs';
import { REGIONS } from '../../brain/brainmap.mjs';

const $ = (id) => document.getElementById(id);
const isTouch = matchMedia('(pointer: coarse)').matches;
if (isTouch) document.body.classList.add('touch');
addEventListener('pointerdown', (e) => { document.body.classList.toggle('touch', e.pointerType === 'touch'); }, true);

// ---------- renderer / scene ----------
const canvas = $('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x101322);
const camera = new THREE.PerspectiveCamera(70, 1, 0.03, 50);

const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -9.82, 0) });
world.broadphase = new CANNON.SAPBroadphase(world);
world.allowSleep = true;
world.defaultContactMaterial.friction = 0.4;

const room = buildRoom(scene, world);
const bud = buildBud(scene, world, room.mats);
const audio = createAudio();
const player = createPlayer(camera, world, canvas, room.mats);
player.bud = bud;
player.interactables = [...room.interactables, { object3d: bud.root, kind: 'bud', name: 'B.U.D' }];
const tv = createTV(room, audio);
const voice = createVoice(audio, bud);
const avatar = createAvatar(scene);
const link = createLink();

function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
}
resize(); addEventListener('resize', resize);

addEventListener('pointerdown', () => audio.ensure(), { once: true, capture: true });
addEventListener('keydown', () => audio.ensure(), { once: true, capture: true });

// ---------- UI helpers ----------
let toastT;
function toast(text) { const el = $('toast'); el.textContent = text; el.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('show'), 4200); }
let capT;
function caption(text) { const el = $('caption'); el.textContent = text; el.classList.add('show'); clearTimeout(capT); capT = setTimeout(() => el.classList.remove('show'), 3500); }
const fmtN = (n) => n >= 1e9 ? `${(n / 1e9).toFixed(1)} billion` : n >= 1e6 ? `${(n / 1e6).toFixed(1)} million` : Math.round(n).toLocaleString();

const panels = ['tvPanel', 'bodyPanel', 'voicePanel'];
const panelBtn = { tvPanel: 'btnTV', bodyPanel: 'btnBody', voicePanel: 'btnVoice' };
function freeMouse() { if (document.pointerLockElement) document.exitPointerLock(); }
function togglePanel(id, force) {
  const el = $(id), show = force ?? el.classList.contains('hidden');
  for (const p of panels) { $(p).classList.add('hidden'); $(panelBtn[p]).classList.remove('on'); }
  if (show) { el.classList.remove('hidden'); $(panelBtn[id]).classList.add('on'); freeMouse(); }
}
$('btnTV').onclick = () => togglePanel('tvPanel');
$('btnBody').onclick = () => togglePanel('bodyPanel');
$('btnVoice').onclick = () => togglePanel('voicePanel');
document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => {
  const id = b.dataset.close;
  if (id === 'brainView') closeBrain(); else togglePanel(id, false);
});

// ---------- top bar: pause, mute, shut down ----------
let muted = localStorage.getItem('bud.muted') === '1';
voice.setMute(muted);
function refreshTop() {
  $('btnPause').textContent = link.paused ? 'Resume' : 'Pause';
  $('btnPause').classList.toggle('on', link.paused);
  $('btnMute').textContent = muted ? 'Unmute' : 'Mute';
  $('btnMute').classList.toggle('on', muted);
  $('pausedCard').classList.toggle('hidden', !(link.connected && link.paused));
  for (const id of ['btnPause', 'btnStop']) $(id).disabled = !link.connected;
}
$('btnPause').onclick = () => link.send({ t: 'pause', on: !link.paused });
$('btnMute').onclick = () => { muted = !muted; localStorage.setItem('bud.muted', muted ? '1' : '0'); voice.setMute(muted); refreshTop(); };
$('btnStop').onclick = () => { freeMouse(); $('confirmStop').classList.remove('hidden'); };
$('stopNo').onclick = () => $('confirmStop').classList.add('hidden');
$('stopYes').onclick = () => { $('confirmStop').classList.add('hidden'); link.send({ t: 'shutdown' }); toast('Backing up his brain, then shutting down…'); };
link.on('pause', refreshTop); link.on('open', refreshTop); link.on('close', refreshTop);

// ---------- phase card (growing, before birth, offline…) ----------
function showPhase() {
  const p = link.phase, card = $('phaseCard');
  const hide = p.phase === 'live' || p.phase === 'needFolder';
  card.classList.toggle('hidden', hide);
  if (hide) return;
  const texts = {
    offline: [p.text, link.everConnected ? '' : 'Start BUD.exe on your computer. This page will find him by itself.'],
    wiring: ['Growing his newborn brain', 'Wiring every neuron by its genetic rules. This happens once.'],
    prenatal: ['Asleep before birth', 'His brain is practicing on its own signals, like a baby in the womb. This happens once.'],
    loading: ['Waking B.U.D from his backup', ''],
    stopping: ['Saving his brain', 'Then everything shuts down.'],
    off: [p.text, 'Start BUD.exe to wake him.'],
    error: ['Something went wrong', p.text],
    needFolder: ['Choose where to save his brain', ''],
    starting: ['Starting', ''],
  };
  const [title, sub] = texts[p.phase] || [p.text, ''];
  $('phaseText').textContent = title;
  $('phaseSub').textContent = sub;
  const showBar = ['wiring', 'prenatal', 'loading', 'stopping'].includes(p.phase);
  card.querySelector('.bar').style.display = showBar ? '' : 'none';
  $('phaseBar').style.width = `${Math.round((p.frac || 0) * 100)}%`;
}
link.on('phase', showPhase);
// ---------- "his brain can't be saved here" ----------
let folderNeed = false, folderProblem = null;
function showFolderCard() {
  const c = $('folderCard');
  if (link.phase.phase === 'needFolder') { $('folderTitle').textContent = 'Choose where to save his brain'; $('folderText').textContent = link.phase.text; c.classList.remove('hidden'); return; }
  if (folderProblem) { $('folderTitle').textContent = "His brain couldn't be saved"; $('folderText').textContent = `${folderProblem.error}. Choose a folder on a drive with more space and he'll be saved there right away.`; c.classList.remove('hidden'); return; }
  c.classList.add('hidden');
}
link.on('phase', showFolderCard);
link.on('backupProblem', (m) => { folderProblem = m.problem; if (m.onShutdown) toast("He wasn't shut down, because his brain couldn't be saved yet"); showFolderCard(); });
$('folderChoose').onclick = () => { if (document.pointerLockElement) document.exitPointerLock(); link.send({ t: 'backupBrowse' }); toast('Choose a folder in the window that opened (it may be behind your browser)'); };
$('folderGo').onclick = () => { const d = $('folderInput').value.trim(); if (d) link.send({ t: 'backupMove', dir: d }); };
showPhase();
link.on('notify', (m) => toast(m.text));
link.on('backup', (m) => {
  if (m.error) toast(`Backup failed: ${m.error}`);
  $('btnBackupNow').disabled = !!m.busy;
  if (m.busy) $('btnBackupNow').textContent = `Saving ${Math.round((m.frac || 0) * 100)}%`; else $('btnBackupNow').textContent = 'Back up now';
});
let backupMoving = false;
link.on('backupInfo', (m) => {
  const when = m.at ? new Date(m.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : 'not yet';
  $('backupWhere').textContent = m.moving ? `Moving to ${m.moving}…` : `${m.file} · last saved ${when}`;
  $('backupDirInput').value ||= m.dir || '';
  if (m.moving) { backupMoving = true; $('btnBackupMove').disabled = true; return; }
  if (m.error) toast(m.error);
  if (m.browsed) $('backupManual').classList.remove('hidden'); // no folder picker (or cancelled): type it instead
  if (m.moved) { toast(`His brain will be saved in ${m.dir}`); $('backupManual').classList.add('hidden'); folderProblem = null; showFolderCard(); }
  if (m.browsed) $('folderInput').focus?.();
  if (backupMoving && !m.moving) { backupMoving = false; $('btnBackupMove').disabled = false; }
});
$('btnBackupMove').onclick = () => { if (document.pointerLockElement) document.exitPointerLock(); link.send({ t: 'backupBrowse' }); toast('Choose a folder in the window that opened (it may be behind your browser)'); };
$('btnBackupGo').onclick = () => { const d = $('backupDirInput').value.trim(); if (d) link.send({ t: 'backupMove', dir: d }); };
$('btnBackupNow').onclick = () => link.send({ t: 'backupNow' });

// ---------- updates ----------
let updateHidden = false;
link.on('update', (m) => {
  const u = m.update;
  const when = m.checked ? new Date(m.checked).toLocaleTimeString([], { timeStyle: 'short' }) : 'not yet';
  $('updateWhere').textContent = u?.error ? `${u.error} · checked ${when}` : u ? `${u.name} is ready (you have ${m.current})` : `Up to date (${m.current || '?'}) · checked ${when}`;
  $('btnUpdInstall').classList.toggle('hidden', !u || !!u.error);
  $('btnUpdCheck').disabled = false; $('btnUpdCheck').textContent = 'Check now';
  if (!u || u.error) { $('updateBar').classList.add('hidden'); return; }
  $('updateText').textContent = `Update ready: ${u.name}`;
  if (!updateHidden) $('updateBar').classList.remove('hidden');
});
$('btnUpdCheck').onclick = () => { link.send({ t: 'checkUpdate' }); $('btnUpdCheck').disabled = true; $('btnUpdCheck').textContent = 'Checking…'; };
$('btnUpdInstall').onclick = () => { link.send({ t: 'installUpdate' }); $('btnUpdInstall').disabled = true; };
$('updateGo').onclick = () => { link.send({ t: 'installUpdate' }); $('updateGo').disabled = true; };
$('updateLater').onclick = () => { updateHidden = true; $('updateBar').classList.add('hidden'); };
link.on('updateStatus', (m) => {
  $('updateBar').classList.remove('hidden');
  $('updateText').textContent = m.text;
  $('updateGo').classList.add('hidden');
  if (m.done || m.error) setTimeout(() => { $('updateBar').classList.add('hidden'); $('updateGo').classList.remove('hidden'); $('updateGo').disabled = false; }, 5000);
});

// ---------- interactions in the world ----------
player.onHover = (it) => {
  $('crosshair').classList.toggle('hot', !!it);
  const tip = $('hoverTip');
  if (it) { tip.textContent = it.kind === 'toy' ? (isTouch ? it.name : `${it.name} · E to pick up`) : it.kind === 'tv' ? 'TV' : it.kind === 'bud' ? 'Click to pat · E to pick up' : it.name; tip.classList.add('show'); }
  else tip.classList.remove('show');
};
player.onInteract = (it) => {
  audio.ensure();
  if (it.kind === 'tv') togglePanel('tvPanel', true);
  else if (it.kind === 'switch') setCeiling(!room.state.ceilingOn);
  else if (it.kind === 'lamp') room.setLamp(!room.state.lampOn);
  else if (it.kind === 'bud') { bud.state.touchT = 1; link.send({ t: 'touch', s: 0.35, part: 0 }); if (!link.connected) bud.orientToward(camera.position); }
};
player.onCarry = (on) => { caption(on ? 'You picked B.U.D up' : 'You put B.U.D down'); refreshCarry(); };
function refreshCarry() {
  const b = $('btnCarry');
  b.classList.toggle('hidden', !(player.carrying || player.canCarry()));
  b.textContent = player.carrying ? 'Put down' : 'Pick up';
}
player.onTooFar = () => toast('Walk closer to B.U.D to pick him up');
$('btnCarry').onclick = () => { player.toggleCarry(); refreshCarry(); };
function setCeiling(on) { room.setCeiling(on); $('lightBtn').textContent = on ? 'Lights off' : 'Lights on'; }
$('btnJump').onclick = () => player.jump();
$('btnDrop').onclick = () => { player.drop(false); refreshHeld(); };
$('btnThrow').onclick = () => { player.drop(true, 0.45); refreshHeld(); };
function refreshHeld() { $('btnThrow').classList.toggle('hidden', !player.held); $('btnDrop').classList.toggle('hidden', !player.held); }
player.onHint = (t) => toast(t);
player.onCharge = (c) => { const b = $('throwBar'); b.classList.toggle('hidden', c < 0); if (c >= 0) b.firstElementChild.style.width = `${Math.round(c * 100)}%`; };
player.onLockChange = (locked) => document.body.classList.toggle('locked', locked);

// collisions -> sounds and touch
for (const toy of room.toys) {
  toy.body.addEventListener('collide', (e) => {
    const v = Math.abs(e.contact.getImpactVelocityAlongNormal());
    if (v < 0.35) return;
    const p = toy.body.position;
    audio.impact({ x: p.x, y: p.y, z: p.z }, toy.sound, v / 4);
    if (e.body === bud.body) {
      bud.state.touchT = Math.min(1, v / 3);
      const rel = p.y - bud.body.position.y;
      // how hard it hits depends on weight and speed, so a dropped or handed toy is just a touch
      const hit = Math.min(1, v * toy.body.mass / 3.5);
      link.send({ t: 'touch', s: hit, part: rel > 0.4 ? 0 : 2 });
    }
  });
}
// a landing after being dropped is a bump too
bud.body.addEventListener('collide', (e) => {
  const v = Math.abs(e.contact.getImpactVelocityAlongNormal());
  if (v > 1.5 && !bud.state.carried && !e.body.toy) link.send({ t: 'touch', s: Math.min(1, (v - 1.5) / 4), part: 3 });
});

// where a sound is, relative to his head: az + = his left, el + = up
const _m = new THREE.Matrix4(), _v = new THREE.Vector3();
function relToHead(pos) {
  _m.copy(bud.head.matrixWorld).invert();
  _v.set(pos.x, pos.y, pos.z).applyMatrix4(_m);
  return { az: Math.atan2(_v.x, _v.z) / (Math.PI / 2), el: Math.atan2(_v.y, Math.hypot(_v.x, _v.z)) / (Math.PI / 2) };
}
audio.onSound = (pos, loud) => {
  if (!link.connected && loud > 0.05) bud.orientToward(new THREE.Vector3(pos.x, pos.y, pos.z), loud);
  const r = relToHead(pos);
  link.send({ t: 'sound', az: r.az, el: r.el, loud });
  if (loud > 0.15) link.send({ t: 'startle', s: Math.min(1, loud * 1.4) });
  link.send({ t: 'new', s: Math.min(0.3, loud * 0.5) });
};

// ---------- talk (mic) & say (text) ----------
const talkBtn = $('btnTalk');
// Talk is a toggle: click (or press V) to start, again to stop
let talking = false;
async function talkStart() {
  talking = true; talkBtn.classList.add('live'); talkBtn.querySelector('span:last-child')?.replaceChildren('Talking');
  try { await audio.startMic(() => camera.position); }
  catch { talkEnd(); toast('Microphone is blocked here. Open the app in its own tab, or use Say to type instead.'); }
}
function talkEnd() { talking = false; audio.stopMic(); talkBtn.classList.remove('live'); talkBtn.querySelector('span:last-child')?.replaceChildren('Talk'); }
const talkToggle = () => (talking ? talkEnd() : talkStart());
talkBtn.addEventListener('click', (e) => { e.preventDefault(); talkToggle(); });
addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT') return;
  if (e.code === 'KeyV' && !e.repeat) talkToggle();
  if (e.code === 'Enter') { e.preventDefault(); openSay(); }
  if (e.code === 'Escape') { togglePanel('tvPanel', false); closeBrain(); $('sayBox').classList.add('hidden'); $('confirmStop').classList.add('hidden'); }
});

function openSay() { freeMouse(); $('sayBox').classList.remove('hidden'); $('sayInput').focus(); }
$('btnSay').onclick = () => { $('sayBox').classList.toggle('hidden'); if (!$('sayBox').classList.contains('hidden')) { freeMouse(); $('sayInput').focus(); } };
let speechPulse = 0;
$('sayBox').addEventListener('submit', (e) => {
  e.preventDefault();
  const text = $('sayInput').value.trim();
  if (!text) { $('sayBox').classList.add('hidden'); return; }
  audio.say(text);
  caption(`You: ${text}`);
  speechPulse = Math.min(6, 0.6 + text.length * 0.07);
  $('sayInput').value = '';
  $('sayBox').classList.add('hidden');
});

// ---------- TV panel ----------
const chList = $('channelList');
tv.channels.forEach((c, i) => {
  const b = document.createElement('button'); b.textContent = c.name;
  b.onclick = () => { audio.ensure(); tv.setChannel(i); refreshTV(); };
  chList.appendChild(b);
});
function refreshTV() {
  [...chList.children].forEach((b, i) => b.classList.toggle('on', tv.on && tv.mode === 'channel' && tv.channel === i));
  $('tvPower').textContent = tv.on ? 'Turn off' : 'Turn on';
  $('vPlay').textContent = tv.video && !tv.video.paused ? 'Pause' : 'Play';
  $('videoControls').classList.toggle('hidden', tv.mode !== 'video');
}
document.querySelectorAll('#tvTabs button').forEach(b => b.onclick = () => {
  document.querySelectorAll('#tvTabs button').forEach(x => x.classList.toggle('on', x === b));
  document.querySelectorAll('#tvPanel .tab').forEach(t => t.classList.toggle('hidden', t.dataset.tab !== b.dataset.tab));
});
const tvMsg = (text, err) => { const el = $('tvMsg'); el.textContent = text; el.classList.toggle('err', !!err); };
$('videoFile').onchange = async (e) => { const f = e.target.files[0]; if (f) { await tv.playFile(f); refreshTV(); } };
$('videoUrlGo').onclick = async () => {
  const u = $('videoUrl').value.trim(); if (!u) return;
  audio.ensure();
  if (link.connected) { link.send({ t: 'tv', url: u }); tvMsg('Asking for the video…'); }
  else { await tv.playUrl(u); refreshTV(); }
};
link.on('tvStatus', (m) => tvMsg(m.text, m.error));
link.on('tvPlay', async (m) => { await tv.playUrl(m.src, true); tvMsg(''); refreshTV(); });
$('vPlay').onclick = () => { if (!tv.video) return; tv.video.paused ? tv.video.play() : tv.video.pause(); refreshTV(); };
$('vSeek').oninput = (e) => { if (tv.video?.duration) tv.video.currentTime = (e.target.value / 1000) * tv.video.duration; };
$('screenGo').onclick = async () => { await tv.shareScreen(); refreshTV(); };
$('camGo').onclick = async () => { await tv.camera(); refreshTV(); };
$('tvVol').oninput = (e) => tv.setVolume(parseFloat(e.target.value));
$('tvPower').onclick = () => { audio.ensure(); tv.power(!tv.on); refreshTV(); };
refreshTV();

// ---------- Body panel (values come from his body in the core) ----------
$('feedBtn').onclick = () => { if (!link.live()) return toast('He can\'t be fed right now.'); link.send({ t: 'feed' }); caption('B.U.D had a bottle'); };
$('lightBtn').onclick = () => setCeiling(!room.state.ceilingOn);
$('cuddleBtn').onclick = () => { link.send({ t: 'cuddle' }); bud.state.touchT = 1; };
const hList = $('hormoneList');
const hRows = {}, hHist = {};
let lastGroup = '';
for (const H of HORMONES) {
  if (H.group !== lastGroup) { const g = document.createElement('div'); g.className = 'hgroup'; g.textContent = H.group; hList.appendChild(g); lastGroup = H.group; }
  const row = document.createElement('div'); row.className = 'hrow';
  row.innerHTML = `<span>${H.name}</span><div class="bar"><i style="background:${H.color}"></i></div><span class="val"></span><div class="desc">${H.gland}. ${H.desc}</div><canvas width="300" height="22"></canvas>`;
  row.onclick = () => row.classList.toggle('open');
  hList.appendChild(row);
  hRows[H.key] = { bar: row.querySelector('i'), val: row.querySelector('.val'), cv: row.querySelector('canvas'), row, color: H.color };
  hHist[H.key] = [];
}
const vitals = $('vitals');
vitals.innerHTML = `<div>State<b id="vState"></b></div><div>Blood sugar<b id="vGlu"></b></div><div>Energy<b id="vEn"></b></div><div>Stomach<b id="vSt"></b></div>`;
let histT = 0;
link.on('state', (s) => {
  if (Date.now() - histT > 30000) { histT = Date.now(); for (const H of HORMONES) { const a = hHist[H.key]; a.push(s.h[H.key]); if (a.length > 120) a.shift(); } }
});
function updateBodyPanel() {
  const s = link.state;
  if (!s) { $('vState').textContent = 'Not connected'; return; }
  for (const H of HORMONES) {
    const r = hRows[H.key], x = s.h[H.key] ?? 0;
    r.bar.style.width = `${x * 100}%`; r.val.textContent = Math.round(x * 100);
    if (r.row.classList.contains('open')) {
      const g = r.cv.getContext('2d'), a = hHist[H.key];
      g.clearRect(0, 0, 300, 22); g.strokeStyle = r.color; g.lineWidth = 1.5; g.beginPath();
      for (let i = 0; i < a.length; i++) g.lineTo((i / Math.max(1, a.length - 1)) * 300, 21 - a[i] * 20);
      g.stroke();
    }
  }
  $('vState').textContent = s.paused ? 'Paused' : s.asleep ? 'Asleep' : 'Awake';
  $('vGlu').textContent = Math.round(s.glucose * 100);
  $('vEn').textContent = Math.round(s.energy * 100);
  $('vSt').textContent = Math.round(s.stomach * 100);
}

// ---------- B.U.D's eyes (two eyes, stereo) ----------
let EYE = 0, eyeRT, eyePix, eyeMsg, eyeImg;
const eyeCanvas = $('eyeCanvas'), eyeCtx = eyeCanvas.getContext('2d');
function setEyeRes(res) {
  if (res === EYE) return;
  EYE = res;
  eyeRT?.dispose();
  eyeRT = new THREE.WebGLRenderTarget(EYE, EYE, { colorSpace: THREE.SRGBColorSpace });
  eyePix = [new Uint8Array(EYE * EYE * 4), new Uint8Array(EYE * EYE * 4)];
  eyeMsg = new Uint8Array(3 + 2 * EYE * EYE);
  eyeMsg[0] = 1; eyeMsg[1] = EYE & 255; eyeMsg[2] = EYE >> 8;
  eyeCanvas.width = EYE * 2; eyeCanvas.height = EYE;
  eyeImg = eyeCtx.createImageData(EYE * 2, EYE);
}
setEyeRes(64);
link.on('info', (m) => { if (m.ready) { setEyeRes(m.eyeRes); sizeNote(); } });
let eyesBusy = false;
async function seeThroughEyes() {
  if (eyesBusy) return; // the last picture is still on its way; never make the room wait
  eyesBusy = true;
  try {
    const open = bud.state.eyeOpen, P = EYE * EYE;
    for (let e = 0; e < 2; e++) {
      const pix = eyePix[e], o = 3 + e * P;
      if (open < 0.2) { pix.fill(0); eyeMsg.fill(0, o, o + P); continue; }
      renderer.setRenderTarget(eyeRT);
      renderer.render(scene, bud.eyeCams[e]);
      renderer.setRenderTarget(null);
      if (renderer.readRenderTargetPixelsAsync) await renderer.readRenderTargetPixelsAsync(eyeRT, 0, 0, EYE, EYE, pix);
      else renderer.readRenderTargetPixels(eyeRT, 0, 0, EYE, EYE, pix);
      if (pix.length !== EYE * EYE * 4) return; // eye size changed meanwhile
      for (let y = 0; y < EYE; y++) for (let x = 0; x < EYE; x++) {
        const p = ((EYE - 1 - y) * EYE + x) * 4; // row 0 = top
        eyeMsg[o + y * EYE + x] = (pix[p] * 0.3 + pix[p + 1] * 0.59 + pix[p + 2] * 0.11) * open;
      }
    }
    link.sendBin(eyeMsg);
  } catch (e) { report(e); } finally { eyesBusy = false; }
}
function drawEyes() {
  const W = EYE * 2;
  for (let e = 0; e < 2; e++) {
    const pix = eyePix[e];
    for (let y = 0; y < EYE; y++) for (let x = 0; x < EYE; x++) {
      const s = ((EYE - 1 - y) * EYE + x) * 4, d = (y * W + x + e * EYE) * 4;
      eyeImg.data[d] = pix[s]; eyeImg.data[d + 1] = pix[s + 1]; eyeImg.data[d + 2] = pix[s + 2]; eyeImg.data[d + 3] = 255;
    }
  }
  eyeCtx.putImageData(eyeImg, 0, 0);
}
const earCtx = $('earCanvas').getContext('2d');
function drawEars(bands) {
  const W = 128, H = 64;
  const img = earCtx.getImageData(1, 0, W - 1, H);
  earCtx.putImageData(img, 0, 0);
  for (let b = 0; b < 32; b++) {
    const x = bands[b];
    earCtx.fillStyle = `rgb(${Math.round(60 + x * 195)},${Math.round(40 + x * 160)},${Math.round(90 + x * 165)})`;
    earCtx.fillRect(W - 1, H - (b + 1) * 2, 1, 2);
  }
}

// ---------- Brain viewer (a sample of his real neurons, sent by the core) ----------
let brainOpen = false, viewer = null, sample = null;
const regionList = $('regionList');
const regionRows = [];
REGIONS.forEach((r, i) => {
  const row = document.createElement('div'); row.className = 'reg'; row.style.color = r.color;
  row.innerHTML = `<span class="sw" style="background:${r.color}"></span><span style="color:var(--text)">${r.name}</span><span class="act"><i style="width:0"></i></span>`;
  row.onclick = () => viewer?.select(viewer.sel === i ? -1 : i);
  row.ondblclick = () => { if (!viewer) return; viewer.vis[i] = viewer.vis[i] ? 0 : 1; row.classList.toggle('off', !viewer.vis[i]); };
  regionList.appendChild(row); regionRows.push(row);
});
function showRegionInfo(i) {
  regionRows.forEach((r, k) => r.classList.toggle('sel', k === i));
  const el = $('regionInfo');
  if (i < 0) { el.innerHTML = `<h4>B.U.D's brain</h4><p>Tap a region to see what it does. Double-tap a region in the list to hide it.</p>`; return; }
  const r = REGIONS[i], n = link.info?.counts?.[i];
  el.innerHTML = `<h4 style="color:${r.color}">${r.name}</h4><p>${r.desc}</p><p class="dim" style="margin-top:6px">${n ? fmtN(n) + ' neurons · ' : ''}<span id="selRate"></span></p>`;
}
link.on('bin', (b) => {
  if (b[0] === 2) { // positions of the sampled neurons
    const dv = new DataView(b.buffer, b.byteOffset);
    const total = dv.getUint32(1, true);
    const pos = new Float32Array(b.buffer.slice(b.byteOffset + 5, b.byteOffset + 5 + total * 12));
    const reg = new Uint8Array(b.buffer.slice(b.byteOffset + 5 + total * 12, b.byteOffset + 5 + total * 13));
    sample = { pos, reg, act: new Float32Array(total) };
    buildViewer();
  } else if (b[0] === 3 && sample) {
    const a = sample.act, n = Math.min(a.length, b.length - 1);
    for (let i = 0; i < n; i++) a[i] = b[i + 1] / 255;
  }
});
function buildViewer() {
  $('brainStage').innerHTML = '<canvas id="brainCanvas"></canvas>';
  viewer?.renderer.dispose();
  const c = $('brainCanvas');
  viewer = createViewer({ canvas: c, eventEl: c, pickPositions: sample.pos, pickRegion: sample.reg, centroids: centroidsFrom(sample.pos, sample.reg),
    cpuPoints: { positions: sample.pos, region: sample.reg, act: sample.act } });
  viewer.onSelect = showRegionInfo;
  showRegionInfo(-1);
}
function openBrain() {
  brainOpen = true; freeMouse();
  $('brainView').classList.remove('hidden');
  $('btnBrain').classList.add('on');
  if (link.connected) link.send({ t: 'viewer', on: true });
  $('brainLoading').classList.toggle('hidden', link.connected);
  if (!link.connected) { $('ldText').textContent = 'His brain isn\'t connected'; $('ldBar').style.width = '0'; $('ldSub').textContent = 'Start BUD.exe on your computer.'; }
  viewer?.resize();
}
function closeBrain() {
  if (!brainOpen) return;
  brainOpen = false;
  $('brainView').classList.add('hidden');
  $('btnBrain').classList.remove('on');
  link.send({ t: 'viewer', on: false });
}
link.on('open', () => { if (brainOpen) { link.send({ t: 'viewer', on: true }); $('brainLoading').classList.add('hidden'); } });
$('btnBrain').onclick = () => (brainOpen ? closeBrain() : openBrain());
function sizeNote() {
  const i = link.info;
  $('sizeNote').textContent = i?.ready ? `Running on ${i.gpuName} · ${(i.bytes / 1024 ** 3).toFixed(2)} GB of graphics memory · eyes ${i.eyeRes}×${i.eyeRes} each · version ${i.version}` : '';
}

// ---------- main loop ----------
const clock = new THREE.Clock();
let t = 0, eyeT = 0, uiT = 0, earT = 0, socialT = 0, lightT = 0, carryT = 0;
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const fmtTime = (d) => `${DAYS[d.getDay()]} · ${((d.getHours() + 11) % 12) + 1}:${String(d.getMinutes()).padStart(2, '0')} ${d.getHours() >= 12 ? 'PM' : 'AM'}`;
const ears = new Array(64).fill(0);

link.on('motor', (m) => {
  if (!link.live()) return;
  bud.state.motor = m.m;
  voice.drive(m.m, bud.state.asleep);
});

// how smoothly the room runs; written to core.log so problems can be seen
const perf = { n: 0, t: 0, worst: 0, sent: -1, stuckT: 0, lastPos: null,
  frame(dt) {
    this.n++; this.t += dt; this.worst = Math.max(this.worst, dt);
    const k = player.keys, wants = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].some(c => k.has(c)) || player.move.lengthSq() > 0.01;
    const p = player.body.position;
    if (wants && this.lastPos && Math.hypot(p.x - this.lastPos.x, p.z - this.lastPos.z) < 0.002 * Math.max(1, dt * 60)) this.stuckT += dt; else this.stuckT = 0;
    this.lastPos = { x: p.x, z: p.z };
    if (this.stuckT > 1.5) { this.stuckT = -30; link.send({ t: 'log', msg: `walking is blocked at x ${p.x.toFixed(2)} y ${p.y.toFixed(2)} z ${p.z.toFixed(2)}` }); }
    if (this.t >= 10) {
      const fps = this.n / this.t;
      const now = performance.now() / 1000;
      if (this.sent < 0 || fps < 25 || now - this.sent > 600) {
        this.sent = now;
        link.send({ t: 'log', msg: `room ${fps.toFixed(0)} frames/s (slowest frame ${(this.worst * 1000).toFixed(0)} ms), eyes ${EYE}x${EYE}, at x ${p.x.toFixed(2)} z ${p.z.toFixed(2)}` });
      }
      this.n = 0; this.t = 0; this.worst = 0;
    }
  } };
// ---------- his hands: feel toys and grip them ----------
// A toy touching his palm is felt (and triggers his newborn grasp reflex). If his hand is
// closed while a light toy is in it, he holds it until his hand opens or it's pulled away.
const grip = { held: [null, null], feelT: [0, 0], holdT: [0, 0] };
const handPos = [new THREE.Vector3(), new THREE.Vector3()], gTmp = new THREE.Vector3();
const TEST_GRIP = new URLSearchParams(location.search).has('testgrip');
let testT = 4;

function updateGrip(dt) {
  if (TEST_GRIP && link.live()) {
    testT -= dt;
    const t = room.toys.find(t => t.body.mass <= 0.8 && !grip.held.includes(t));
    if (testT < 0 && testT > -0.1 && t) { bud.hands[0].getWorldPosition(gTmp); t.body.position.set(gTmp.x, gTmp.y + 0.05, gTmp.z); t.body.velocity.set(0, 0, 0); t.body.wakeUp(); }
    if (testT < -8 && testT > -8.1) link.send({ t: 'log', msg: `test: holding ${grip.held.map(h => h?.name || '-').join(', ')}` });
  }
  for (let i = 0; i < 2; i++) {
    bud.hands[i].getWorldPosition(handPos[i]);
    grip.feelT[i] -= dt; grip.holdT[i] -= dt;
    const hp = handPos[i], closed = bud.handClosed(i);
    let toy = grip.held[i];
    if (toy) {
      const b = toy.body;
      const gone = player.held === toy;
      gTmp.set(b.position.x - hp.x, b.position.y - hp.y, b.position.z - hp.z);
      if (gone || closed < 0.1 || bud.state.asleep || gTmp.length() > 0.45) { // lets go
        b.angularDamping = 0.15; grip.held[i] = null; continue;
      }
      // follow the hand with a spring (still collides with things)
      const r = Math.min(0.08, b.boundingRadius * 0.6);
      const tx = hp.x, ty = hp.y - r * 0.5, tz = hp.z;
      b.wakeUp();
      b.velocity.set((tx - b.position.x) * 16, (ty - b.position.y) * 16, (tz - b.position.z) * 16);
      b.angularVelocity.scale(0.85, b.angularVelocity);
      if (grip.holdT[i] < 0) { grip.holdT[i] = 0.5; link.send({ t: 'touch', s: 0.25, part: 4 + i }); }
      continue;
    }
    // nearest toy surface to the palm
    let best = null, bestD = 0.07;
    for (const t of room.toys) {
      if (t === player.held || grip.held.includes(t)) continue;
      const b = t.body, d = Math.hypot(b.position.x - hp.x, b.position.y - hp.y, b.position.z - hp.z) - Math.min(b.boundingRadius, 0.25);
      if (d < bestD) { bestD = d; best = t; }
    }
    if (!best) continue;
    if (grip.feelT[i] < 0) { grip.feelT[i] = 0.4; link.send({ t: 'touch', s: 0.5, part: 4 + i }); } // felt -> grasp reflex
    if (closed > 0.35 && best.body.mass <= 0.8) { grip.held[i] = best; if (TEST_GRIP) link.send({ t: 'log', msg: `test: gripped ${best.name} with hand ${i}` }); best.body.angularDamping = 0.9; link.send({ t: 'new', s: 0.3 }); }
  }
}

// one error must never freeze the room: report it to the core log and keep going
const reported = new Set();
function report(e) {
  const msg = String(e?.stack || e?.message || e).slice(0, 600);
  if (reported.has(msg) || reported.size > 20) return;
  reported.add(msg); console.error(e);
  link.send({ t: 'log', msg });
}
addEventListener('error', (e) => report(e.error || e.message));
addEventListener('unhandledrejection', (e) => report(e.reason));
function frame() {
  requestAnimationFrame(frame);
  try { frameBody(); } catch (e) { report(e); }
}
function frameBody() {
  const dt = Math.min(0.15, clock.getDelta());
  perf.frame(dt);
  t += dt;

  player.update(dt);
  updateGrip(dt);
  world.step(1 / 60, dt, 10);
  for (const toy of room.toys) { toy.mesh.position.copy(toy.body.position); toy.mesh.quaternion.copy(toy.body.quaternion); }

  // the room follows your real clock
  const now = new Date();
  room.setTimeOfDay(now.getHours() + now.getMinutes() / 60 + now.getSeconds() / 3600);

  // his state from the core; asleep when not connected or before birth
  const live = link.live();
  const s = link.state;
  bud.state.asleep = !link.connected || link.phase.phase !== 'live' || !!s?.asleep;
  if (!live) { bud.state.motor = link.connected && link.paused ? bud.state.motor : null; if (!link.paused && voice.on) voice.set({ loudness: 0 }); }
  if (link.paused) voice.set({ loudness: 0 });
  bud.update(link.paused ? 0 : dt, t);

  // your avatar, so he can see you
  const talk = Math.max(audio.micLevel || 0, speechPulse > 0 ? 0.08 : 0);
  avatar.update(dt, player.body.position, player.yaw, player.pitch, talk, bud.headPosition());
  speechPulse = Math.max(0, speechPulse - dt);

  audio.budPos = bud.headPosition();
  audio.update();
  audio.updateListener(camera);
  voice.update();
  tv.update(dt);

  // senses -> core
  eyeT -= dt;
  if (eyeT < 0) { eyeT = 1 / 15; if (link.live()) seeThroughEyes(); if (brainOpen && EYE) drawEyes(); }
  const bands = audio.earBands();
  earT -= dt;
  if (earT < 0 && link.connected) {
    earT = 0.05;
    for (let b = 0; b < 32; b++) { let x = bands[b]; if (speechPulse > 0 && b >= 4 && b < 20) x = Math.max(x, 0.4 + 0.4 * Math.random()); ears[b] = ears[b + 32] = x; }
    link.send({ t: 'ears', b: ears, loud: Math.min(1, audio.earLevel() * 6) });
  }
  lightT -= dt;
  if (lightT < 0) { lightT = 1; link.send({ t: 'light', v: room.lightLevelAt(bud.headPosition()) }); }
  socialT -= dt;
  if (socialT < 0) {
    socialT = 0.25;
    const d = camera.position.distanceTo(bud.headPosition());
    const near = d < 1.6 ? 0.3 : 0, talking = talk > 0.02 ? 1 / (1 + d) : 0;
    if (near || talking) link.send({ t: 'social', s: near + talking });
  }
  if (player.carrying) { carryT -= dt; if (carryT < 0) { carryT = 0.5; link.send({ t: 'touch', s: 0.2, part: 3 }); } }

  // UI
  uiT -= dt;
  if (uiT < 0) {
    uiT = 0.2;
    $('clockTime').textContent = fmtTime(now);
    $('budState').textContent = !link.connected ? 'Brain not connected' : link.phase.phase === 'prenatal' ? 'Not born yet' : link.phase.phase !== 'live' ? '' : link.paused ? 'Paused' : s?.asleep ? 'B.U.D is asleep' : 'B.U.D is awake';
    if (!$('bodyPanel').classList.contains('hidden')) updateBodyPanel();
    if (!$('voicePanel').classList.contains('hidden')) $('voiceReadout').textContent = voice.readout();
    if (isTouch || document.body.classList.contains('touch')) refreshCarry();
    refreshTop();
    if (brainOpen && s) {
      const i = link.info;
      $('brainStats').textContent = `${fmtN(i?.N || 0)} neurons · ${fmtN((s.live || 0))} synapses · ${fmtN(s.spikes || 0)} spikes/s · ${Math.round(s.sps || 0)} steps/s (40 = real time) · ${s.learn ? `Dopamine surprise ${s.learn.M >= 0 ? '+' : ''}${s.learn.M.toFixed(2)} · Attention ${s.learn.ach.toFixed(1)}` : 'Learning: on'}`;
      REGIONS.forEach((r, k) => { regionRows[k].querySelector('i').style.width = `${Math.min(100, Math.sqrt((s.rates[k] || 0) / 4) * 100)}%`; });
      const sr = $('selRate'); if (sr && viewer?.sel >= 0) sr.textContent = `${(s.rates[viewer.sel] || 0).toFixed(1)} spikes/s per neuron`;
      sizeNote();
    }
  }
  if (brainOpen) drawEars(bands);

  if (brainOpen && viewer) viewer.render();
  else if (!brainOpen) renderer.render(scene, camera);
  if (!$('voicePanel').classList.contains('hidden')) voice.draw();
}
requestAnimationFrame(frame);

// Bash preview capture
window.bash?.preview?.onCapture(async ({ capture, signal }) => {
  if (signal.aborted) return;
  if (brainOpen && viewer) viewer.render(); else renderer.render(scene, camera);
  capture();
});
