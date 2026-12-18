import * as THREE from 'three';

// The TV: your computer screen inside the room. B.U.D can watch it, but never control it.
export function createTV(room, audio) {
  const screen = room.tvScreen;
  const cv = document.createElement('canvas'); cv.width = 640; cv.height = 360;
  const g = cv.getContext('2d');
  const chanTex = new THREE.CanvasTexture(cv); chanTex.colorSpace = THREE.SRGBColorSpace;
  const sampler = document.createElement('canvas'); sampler.width = 4; sampler.height = 4;
  const sg = sampler.getContext('2d', { willReadFrequently: true });

  const TV = { on: true, mode: 'channel', channel: 0, video: null, stream: null, volume: 0.7, src: null, mediaNode: null, glow: new THREE.Color(0x000000) };
  const msg = (t) => { const el = document.getElementById('tvMsg'); if (el) el.textContent = t || ''; };

  function ensureAudio() {
    if (!TV.src) {
      TV.src = audio.spatialSource(screen.getWorldPosition(new THREE.Vector3()));
      TV.out = audio.ctx.createGain(); TV.out.gain.value = TV.volume; TV.out.connect(TV.src.input);
    }
  }
  function chime(freq) {
    if (!audio.ctx || audio.ctx.state !== 'running' || !TV.on) return;
    ensureAudio();
    const ctx = audio.ctx, now = ctx.currentTime;
    for (const [f, d] of [[freq, 0], [freq * 1.5, 0.12]]) {
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f;
      const e = ctx.createGain(); e.gain.setValueAtTime(0.0001, now + d); e.gain.exponentialRampToValueAtTime(0.25, now + d + 0.01); e.gain.exponentialRampToValueAtTime(0.0001, now + d + 0.6);
      o.connect(e).connect(TV.out); o.start(now + d); o.stop(now + d + 0.7);
    }
  }

  // ---------- built-in channels (drawn live) ----------
  const SHAPES = [
    { name: 'circle', color: '#ff6b6b' }, { name: 'square', color: '#4da3ff' }, { name: 'triangle', color: '#ffd23f' },
    { name: 'star', color: '#a77bff' }, { name: 'heart', color: '#ff7fbf' },
  ];
  const COLORS = [['red', '#ff3b3b'], ['blue', '#2f7bff'], ['yellow', '#ffd400'], ['green', '#2ecc71'], ['orange', '#ff8c1a'], ['purple', '#9b59ff']];
  const drawShape = (name, x, y, r, color) => {
    g.fillStyle = color; g.beginPath();
    if (name === 'circle') g.arc(x, y, r, 0, 7);
    else if (name === 'square') g.rect(x - r, y - r, r * 2, r * 2);
    else if (name === 'triangle') { g.moveTo(x, y - r); g.lineTo(x + r, y + r * 0.8); g.lineTo(x - r, y + r * 0.8); }
    else if (name === 'star') for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2 - Math.PI / 2, rr = i % 2 ? r * 0.45 : r; g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
    else if (name === 'heart') { g.moveTo(x, y + r * 0.8); g.bezierCurveTo(x - r * 1.6, y - r * 0.2, x - r * 0.6, y - r * 1.3, x, y - r * 0.4); g.bezierCurveTo(x + r * 0.6, y - r * 1.3, x + r * 1.6, y - r * 0.2, x, y + r * 0.8); }
    g.closePath(); g.fill();
  };
  const label = (text, y = 320, size = 46) => {
    g.fillStyle = '#fff'; g.font = `bold ${size}px ui-rounded, Arial Rounded MT Bold, Arial, sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 320, y);
  };
  let lastIdx = -1;
  const CHANNELS = [
    { name: 'Shapes', draw(t) {
      g.fillStyle = '#1d2340'; g.fillRect(0, 0, 640, 360);
      const idx = Math.floor(t / 4) % SHAPES.length, s = SHAPES[idx], k = (t % 4) / 4;
      if (idx !== lastIdx) { lastIdx = idx; chime(392 + idx * 66); }
      const pop = Math.min(1, k * 6) * (1 + 0.05 * Math.sin(t * 6));
      drawShape(s.name, 320, 160, 95 * pop, s.color); label(s.name);
    } },
    { name: 'Colors', draw(t) {
      const idx = Math.floor(t / 3.5) % COLORS.length;
      if (idx !== lastIdx) { lastIdx = idx; chime(330 + idx * 55); }
      g.fillStyle = COLORS[idx][1]; g.fillRect(0, 0, 640, 360);
      g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(0, 270, 640, 90);
      label(COLORS[idx][0], 315);
    } },
    { name: 'Letters', draw(t) {
      const L = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', idx = Math.floor(t / 3) % 26;
      if (idx !== lastIdx) { lastIdx = idx; chime(262 * Math.pow(2, (idx % 12) / 12)); }
      g.fillStyle = '#fff7e6'; g.fillRect(0, 0, 640, 360);
      g.fillStyle = ['#ff6b6b', '#4da3ff', '#2ecc71', '#a77bff', '#ff8c1a'][idx % 5];
      g.font = 'bold 230px ui-rounded, Arial Rounded MT Bold, Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      const b = 1 + 0.04 * Math.sin(t * 5);
      g.save(); g.translate(320, 175); g.scale(b, b); g.fillText(L[idx] + L[idx].toLowerCase(), 0, 0); g.restore();
    } },
    { name: 'Faces', draw(t) {
      const moods = ['happy', 'surprised', 'sleepy', 'happy', 'sad'];
      const idx = Math.floor(t / 4) % moods.length, m = moods[idx];
      if (idx !== lastIdx) { lastIdx = idx; chime(440); }
      g.fillStyle = '#ffe3b3'; g.fillRect(0, 0, 640, 360);
      g.fillStyle = '#f6c08a'; g.beginPath(); g.arc(320, 180, 140, 0, 7); g.fill();
      const blink = (t % 3) < 0.12 || m === 'sleepy';
      const look = Math.sin(t * 0.8) * 8;
      g.fillStyle = '#2a1d14';
      for (const s of [-1, 1]) {
        if (blink) { g.fillRect(320 + s * 50 - 18, 150, 36, 6); continue; }
        g.beginPath(); g.ellipse(320 + s * 50 + look, 150, m === 'surprised' ? 18 : 14, m === 'surprised' ? 24 : 18, 0, 0, 7); g.fill();
      }
      g.strokeStyle = '#7a3b2a'; g.lineWidth = 9; g.lineCap = 'round'; g.beginPath();
      if (m === 'happy') g.arc(320, 205, 55, 0.2, Math.PI - 0.2);
      else if (m === 'sad') g.arc(320, 265, 50, Math.PI + 0.4, -0.4);
      else if (m === 'surprised') { g.ellipse(320, 235, 20, 26, 0, 0, 7); }
      else { g.moveTo(290, 240); g.lineTo(350, 240); }
      g.stroke();
      g.fillStyle = 'rgba(255,120,120,0.35)';
      for (const s of [-1, 1]) { g.beginPath(); g.arc(320 + s * 90, 210, 22, 0, 7); g.fill(); }
    } },
    { name: 'Night sky', draw(t) {
      g.fillStyle = '#081030'; g.fillRect(0, 0, 640, 360);
      for (let i = 0; i < 80; i++) {
        const x = (i * 97.3) % 640, y = (i * 53.7) % 360, tw = 0.5 + 0.5 * Math.sin(t * 2 + i);
        g.fillStyle = `rgba(255,255,230,${0.3 + tw * 0.7})`; g.beginPath(); g.arc(x, y, 1 + (i % 3), 0, 7); g.fill();
      }
      g.fillStyle = '#fff6d0'; g.beginPath(); g.arc(470, 110, 46, 0, 7); g.fill();
      g.fillStyle = '#081030'; g.beginPath(); g.arc(492, 96, 42, 0, 7); g.fill();
    } },
    { name: 'Test pattern', draw() {
      const cols = ['#c0c0c0', '#c0c000', '#00c0c0', '#00c000', '#c000c0', '#c00000', '#0000c0'];
      cols.forEach((c, i) => { g.fillStyle = c; g.fillRect(i * 640 / 7, 0, 640 / 7 + 1, 250); });
      for (let i = 0; i < 640; i += 4) { g.fillStyle = `rgb(${i / 2.5},${i / 2.5},${i / 2.5})`; g.fillRect(i, 250, 4, 110); }
    } },
  ];
  TV.channels = CHANNELS;

  function stopMedia() {
    if (TV.video) { TV.video.pause(); TV.video.removeAttribute('src'); TV.video.srcObject = null; TV.video.load(); }
    if (TV.stream) { TV.stream.getTracks().forEach(t => t.stop()); TV.stream = null; }
    if (TV.mediaNode) { try { TV.mediaNode.disconnect(); } catch {} TV.mediaNode = null; }
    if (TV.videoTex) { TV.videoTex.dispose(); TV.videoTex = null; }
  }
  function show(tex) {
    screen.material.map = tex; screen.material.color.set(0xffffff); screen.material.needsUpdate = true;
  }
  function power(on) {
    TV.on = on;
    if (!on) { stopMedia(); screen.material.map = null; screen.material.color.set(0x050507); screen.material.needsUpdate = true; room.tvLed.material.color.set(0xff4444); }
    else room.tvLed.material.color.set(0x44ff88);
  }

  TV.setChannel = (i) => {
    stopMedia(); power(true);
    TV.mode = 'channel'; TV.channel = i; lastIdx = -1; TV.t0 = performance.now() / 1000;
    show(chanTex);
  };

  function videoElement() {
    if (!TV.video) {
      const v = document.createElement('video');
      v.playsInline = true; v.loop = true; v.crossOrigin = 'anonymous';
      TV.video = v;
    }
    return TV.video;
  }
  function attachVideo(v, stream) {
    TV.videoTex = new THREE.VideoTexture(v); TV.videoTex.colorSpace = THREE.SRGBColorSpace;
    show(TV.videoTex);
    ensureAudio();
    try {
      if (stream) { if (stream.getAudioTracks().length) { TV.mediaNode = audio.ctx.createMediaStreamSource(stream); TV.mediaNode.connect(TV.out); } }
      else { if (!v._srcNode) v._srcNode = audio.ctx.createMediaElementSource(v); TV.mediaNode = v._srcNode; TV.mediaNode.connect(TV.out); }
    } catch (e) { console.warn('TV audio', e); }
  }

  TV.playFile = async (file) => {
    audio.ensure(); stopMedia(); power(true);
    const v = videoElement(); v.muted = false; v.srcObject = null; v.src = URL.createObjectURL(file);
    TV.mode = 'video'; attachVideo(v);
    try { await v.play(); msg(''); } catch (e) { msg('Could not play that file.'); }
  };
  TV.playUrl = async (url, direct = false) => {
    audio.ensure(); stopMedia(); power(true);
    if (!direct && /youtube\.com|youtu\.be|netflix|twitch\.tv/i.test(url)) { msg('YouTube links need B.U.D\'s app running on your computer.'); TV.setChannel(TV.channel); return; }
    const v = videoElement(); v.srcObject = null; v.src = url;
    TV.mode = 'video'; attachVideo(v);
    try { await v.play(); msg(''); } catch (e) { msg('That link didn\'t play. It needs to be a direct video file that allows sharing.'); }
  };
  TV.shareScreen = async () => {
    audio.ensure();
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
      stopMedia(); power(true);
      TV.stream = stream;
      const v = videoElement(); v.src = ''; v.removeAttribute('src'); v.srcObject = stream; v.muted = true;
      TV.mode = 'screen'; attachVideo(v, stream);
      await v.play();
      stream.getVideoTracks()[0].addEventListener('ended', () => { if (TV.mode === 'screen') TV.setChannel(TV.channel); });
      msg('');
    } catch (e) {
      msg(e?.name === 'NotAllowedError' ? 'Screen sharing was blocked. In the embedded preview, open the app in its own tab to share your screen.' : 'Screen sharing isn\'t available in this browser.');
    }
  };
  TV.camera = async () => {
    audio.ensure();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true });
      stopMedia(); power(true);
      TV.stream = stream;
      const v = videoElement(); v.removeAttribute('src'); v.srcObject = stream; v.muted = true;
      TV.mode = 'camera'; attachVideo(v, stream);
      await v.play(); msg('');
    } catch (e) { msg('Camera was blocked or isn\'t available.'); }
  };
  TV.setVolume = (x) => { TV.volume = x; if (TV.out) TV.out.gain.value = x; };
  TV.power = (on) => { if (on) TV.setChannel(TV.channel); else power(false); };

  let sampleT = 0;
  TV.update = (dt) => {
    if (TV.on && TV.mode === 'channel') {
      CHANNELS[TV.channel].draw(performance.now() / 1000 - (TV.t0 || 0));
      chanTex.needsUpdate = true;
    }
    sampleT -= dt;
    if (sampleT < 0) {
      sampleT = 0.2;
      let col = [0, 0, 0];
      if (TV.on) {
        try {
          const src = TV.mode === 'channel' ? cv : TV.video;
          if (src && (TV.mode === 'channel' || src.readyState >= 2)) {
            sg.drawImage(src, 0, 0, 4, 4);
            const d = sg.getImageData(0, 0, 4, 4).data;
            for (let i = 0; i < 64; i += 4) { col[0] += d[i]; col[1] += d[i + 1]; col[2] += d[i + 2]; }
            col = col.map(c => c / 16 / 255);
          }
        } catch {}
      }
      TV.glow.setRGB(col[0], col[1], col[2]);
      room.tvGlow.color.copy(TV.glow);
      room.tvGlow.intensity = TV.on ? 1.2 + (col[0] + col[1] + col[2]) : 0;
    }
  };

  TV.setChannel(0);
  return TV;
}
