import * as THREE from 'three';
const _f = new THREE.Vector3(), _u = new THREE.Vector3();
// Audio: what the player hears (spatial) and what B.U.D's ears pick up (a separate mix).
export function createAudio() {
  const A = {
    ctx: null, master: null, earBus: null, earAnalyser: null,
    budPos: { x: 0, y: 0.5, z: 0 },
    onSound: null, // (pos, loudness, label) -> void
    mic: null, micLevel: 0,
    voices: [],
  };

  function recoverStalledAudio(ctx) {
    let last = -1, restarting = false, resuming = false;
    const timer = setInterval(async () => {
      if (ctx.state === 'closed') return clearInterval(timer);
      if (document.hidden) { last = -1; return; }
      if (restarting) {
        if (resuming) return;
        resuming = true; last = -1;
        try { await ctx.resume(); restarting = false; } catch {} finally { resuming = false; }
        return;
      }
      if (ctx.state !== 'running') { last = -1; return; }
      if (ctx.currentTime === last) { restarting = true; await ctx.suspend(); return; }
      last = ctx.currentTime;
    }, 1000);
  }

  A.ensure = () => {
    if (A.ctx) { if (A.ctx.state === 'suspended') A.ctx.resume(); return A.ctx; }
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    A.ctx = ctx;
    A.master = ctx.createGain(); A.master.gain.value = 0.9; A.master.connect(ctx.destination);
    A.earBus = ctx.createGain();
    A.earAnalyser = ctx.createAnalyser(); A.earAnalyser.fftSize = 2048; A.earAnalyser.smoothingTimeConstant = 0.5;
    A.earBus.connect(A.earAnalyser);
    A.freq = new Float32Array(A.earAnalyser.frequencyBinCount);
    A.wave = new Float32Array(A.earAnalyser.fftSize);
    const nb = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = nb.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    A.noise = nb;
    recoverStalledAudio(ctx);
    return ctx;
  };

  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
  const budGainFor = (p) => 1 / (1 + 0.6 * dist(p, A.budPos) ** 2);

  // A persistent positioned source (TV, B.U.D's voice). Returns { input, setPos }
  A.spatialSource = (pos, { toBud = true, budDirect = false } = {}) => {
    const ctx = A.ensure();
    const input = ctx.createGain();
    const panner = ctx.createPanner();
    panner.panningModel = 'HRTF'; panner.distanceModel = 'inverse'; panner.refDistance = 0.8; panner.rolloffFactor = 1.2;
    input.connect(panner).connect(A.master);
    const bg = ctx.createGain();
    if (toBud) input.connect(bg).connect(A.earBus);
    const src = {
      input, panner,
      setPos(p) {
        panner.positionX.value = p.x; panner.positionY.value = p.y; panner.positionZ.value = p.z;
        bg.gain.value = budDirect ? 1 : budGainFor(p);
      },
    };
    src.setPos(pos);
    return src;
  };

  A.updateListener = (camera) => {
    if (!A.ctx) return;
    const l = A.ctx.listener, p = camera.position;
    const F = _f.set(0, 0, -1).applyQuaternion(camera.quaternion);
    const U = _u.set(0, 1, 0).applyQuaternion(camera.quaternion);
    if (l.positionX) {
      l.positionX.value = p.x; l.positionY.value = p.y; l.positionZ.value = p.z;
      l.forwardX.value = F.x; l.forwardY.value = F.y; l.forwardZ.value = F.z;
      l.upX.value = U.x; l.upY.value = U.y; l.upZ.value = U.z;
    } else {
      l.setPosition(p.x, p.y, p.z); l.setOrientation(F.x, F.y, F.z, U.x, U.y, U.z);
    }
  };

  // One-shot impact sound for physics collisions
  let lastImpact = 0;
  A.impact = (pos, kind, strength) => {
    if (!A.ctx || A.ctx.state !== 'running') return;
    const ctx = A.ctx, now = ctx.currentTime;
    if (now - lastImpact < 0.012) return;
    lastImpact = now;
    const s = Math.min(1, strength);
    const out = ctx.createGain(); out.gain.value = 0.35 * s;
    const panner = ctx.createPanner(); panner.panningModel = 'HRTF'; panner.refDistance = 0.7;
    panner.positionX.value = pos.x; panner.positionY.value = pos.y; panner.positionZ.value = pos.z;
    out.connect(panner).connect(A.master);
    const bg = ctx.createGain(); bg.gain.value = budGainFor(pos); out.connect(bg).connect(A.earBus);
    const env = (node, a, d) => { node.gain.setValueAtTime(0.0001, now); node.gain.exponentialRampToValueAtTime(a, now + 0.004); node.gain.exponentialRampToValueAtTime(0.0001, now + d); };
    const tone = (f0, f1, d, type = 'sine', a = 1) => {
      const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, now); o.frequency.exponentialRampToValueAtTime(f1, now + d);
      const g = ctx.createGain(); env(g, a, d); o.connect(g).connect(out); o.start(now); o.stop(now + d + 0.02);
    };
    const noise = (freq, q, d, a = 1) => {
      const n = ctx.createBufferSource(); n.buffer = A.noise; n.playbackRate.value = 0.8 + Math.random() * 0.4;
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
      const g = ctx.createGain(); env(g, a, d); n.connect(f).connect(g).connect(out); n.start(now, Math.random() * 0.5); n.stop(now + d + 0.02);
    };
    const v = 0.9 + Math.random() * 0.2;
    switch (kind) {
      case 'wood': tone(900 * v, 700 * v, 0.06, 'triangle', 0.6); noise(2500, 2, 0.04, 0.6); break;
      case 'rubber': tone(180 * v, 90, 0.12, 'sine', 1); noise(400, 1, 0.05, 0.3); break;
      case 'soft': noise(300, 0.7, 0.09, 0.7); break;
      case 'drum': tone(140 * v, 60, 0.35, 'sine', 1); noise(1800, 0.8, 0.12, 0.5); break;
      case 'squeak': tone(1400 * v, 2300 * v, 0.18, 'sine', 0.5); break;
      default: tone(1300 * v, 1000 * v, 0.04, 'square', 0.15); noise(3500, 3, 0.03, 0.5);
    }
    A.onSound?.(pos, s * budGainFor(pos), kind);
  };

  // Microphone: the player's voice reaches B.U.D's ears (never the speakers, to avoid feedback)
  A.startMic = async (getPlayerPos) => {
    const ctx = A.ensure();
    if (!A.mic) {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      const src = ctx.createMediaStreamSource(stream);
      const gate = ctx.createGain(); gate.gain.value = 0;
      const toBud = ctx.createGain();
      const an = ctx.createAnalyser(); an.fftSize = 1024;
      src.connect(gate); gate.connect(an); gate.connect(toBud).connect(A.earBus);
      A.mic = { stream, gate, toBud, an, buf: new Float32Array(1024), getPlayerPos };
    }
    A.mic.gate.gain.setTargetAtTime(1, ctx.currentTime, 0.02);
    A.mic.open = true;
  };
  A.stopMic = () => {
    if (!A.mic) return;
    A.mic.gate.gain.setTargetAtTime(0, A.ctx.currentTime, 0.05);
    A.mic.open = false;
  };

  A.update = () => {
    if (!A.ctx) return;
    if (A.mic) {
      const p = A.mic.getPlayerPos();
      A.mic.toBud.gain.value = budGainFor(p) * 2;
      A.mic.an.getFloatTimeDomainData(A.mic.buf);
      let s = 0; for (const x of A.mic.buf) s += x * x;
      A.micLevel = A.mic.open ? Math.sqrt(s / A.mic.buf.length) : 0;
    }
  };

  // Spoken text: played through speech synthesis; B.U.D gets the loudness and the words as an event
  A.say = (text) => {
    A.ensure();
    if ('speechSynthesis' in window) {
      const u = new SpeechSynthesisUtterance(text);
      u.rate = 0.95; u.pitch = 1.1;
      speechSynthesis.cancel();
      speechSynthesis.speak(u);
    }
  };

  // B.U.D's ears: 32 log-spaced bands, 0..1 (a simple cochlea)
  const bands = new Float32Array(32);
  A.earBands = () => {
    if (!A.earAnalyser) return bands.fill(0);
    A.earAnalyser.getFloatFrequencyData(A.freq);
    const sr = A.ctx.sampleRate, nBins = A.freq.length;
    for (let b = 0; b < 32; b++) {
      const f0 = 80 * Math.pow(8000 / 80, b / 32), f1 = 80 * Math.pow(8000 / 80, (b + 1) / 32);
      const i0 = Math.max(1, Math.floor((f0 / (sr / 2)) * nBins)), i1 = Math.max(i0 + 1, Math.floor((f1 / (sr / 2)) * nBins));
      let m = -140;
      for (let i = i0; i < i1; i++) m = Math.max(m, A.freq[i]);
      bands[b] = Math.max(0, Math.min(1, (m + 95) / 65));
    }
    return bands;
  };
  A.earLevel = () => {
    if (!A.earAnalyser) return 0;
    A.earAnalyser.getFloatTimeDomainData(A.wave);
    let s = 0; for (const x of A.wave) s += x * x;
    return Math.sqrt(s / A.wave.length);
  };

  return A;
}
