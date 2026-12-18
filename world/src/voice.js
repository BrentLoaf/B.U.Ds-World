// B.U.D's vocal tract. His motor cortex drives it (see V.drive).
const PRESETS = {
  'ah': { tongueIndex: 13.5, tongueDiameter: 2.6, lips: 1.5, velum: 0.01 },
  'ee': { tongueIndex: 27, tongueDiameter: 2.05, lips: 1.5, velum: 0.01 },
  'eh': { tongueIndex: 24, tongueDiameter: 2.5, lips: 1.5, velum: 0.01 },
  'oh': { tongueIndex: 17, tongueDiameter: 2.25, lips: 0.85, velum: 0.01 },
  'oo': { tongueIndex: 21.5, tongueDiameter: 2.05, lips: 0.55, velum: 0.01 },
  'mm': { tongueIndex: 20, tongueDiameter: 2.8, lips: 0, velum: 0.45 },
};

export function createVoice(audio, bud) {
  const V = {
    node: null, src: null, on: false, ready: false,
    params: { pitch: 260, tenseness: 0.6, loudness: 0, tongueIndex: 20, tongueDiameter: 2.8, lips: 1.5, velum: 0.01, constriction: null },
    userLoud: 0.6,
    diameter: new Array(44).fill(1.5), nose: 0.01, amp: 0,
    babbling: false,
    motorActivity: 0, // fed to the brain viewer's motor/Broca areas
  };

  async function init() {
    const ctx = audio.ensure();
    if (!V.ready) {
      await ctx.audioWorklet.addModule('/voice-worklet.js');
      V.node = new AudioWorkletNode(ctx, 'vocal-tract', { numberOfInputs: 0, outputChannelCount: [1] });
      V.src = audio.spatialSource(bud.headPosition(), { budDirect: true });
      V.node.connect(V.src.input);
      V.node.port.onmessage = (e) => { V.diameter = e.data.diameter; V.nose = e.data.nose; V.amp = e.data.amp; };
      V.ready = true;
    }
  }
  function send() { if (V.node) V.node.port.postMessage(V.params); }

  V.set = (p) => { Object.assign(V.params, p); send(); };
  V.muted = false;
  V.setMute = (m) => {
    V.muted = m;
    if (!V.src) return;
    try { V.src.panner.disconnect(); } catch {}
    if (!m) V.src.panner.connect(audio.master);
  };

  // B.U.D's brain drives the voice box: motor commands are -1..1 per channel
  const lim = (x) => Math.max(-1, Math.min(1, x || 0));
  V.drive = async (m, asleep) => {
    if (!V.ready) { if (!audio.ctx || audio.ctx.state !== 'running') return; await init(); V.setMute(V.muted); }
    V.on = true;
    const voice = asleep ? -1 : lim(m.voice), jaw = lim(m.jaw), lips = lim(m.lips);
    V.set({
      loudness: voice > 0.1 ? Math.min(1, (voice - 0.1) * 1.1) : 0,
      pitch: 330 + lim(m.pitch) * 110,
      tenseness: 0.55 + 0.25 * Math.max(0, voice),
      lips: Math.max(0, Math.min(1.5, 0.9 + jaw * 0.6 - Math.max(0, lips) * 0.6)),
      tongueIndex: 20.5 + lim(m.tongueFB) * 8,
      tongueDiameter: 2.75 - lim(m.tongueH) * 0.7,
      velum: 0.01, constriction: null,
    });
  };
  V.readout = () => `Voice ${V.params.loudness > 0.01 ? 'on' : 'off'} · pitch ${Math.round(V.params.pitch)} Hz · lips ${V.params.lips.toFixed(2)} · tongue ${V.params.tongueIndex.toFixed(1)} / ${V.params.tongueDiameter.toFixed(2)}${V.muted ? ' · muted for you' : ''}`;

  V.update = () => {
    if (V.src) V.src.setPos(bud.headPosition());
    const lipOpen = Math.min(1, V.params.lips / 1.2);
    bud.state.mouthOpen += ((V.on ? Math.min(1, V.amp * 25) * (0.3 + 0.7 * lipOpen) : 0) - bud.state.mouthOpen) * 0.3;
    V.motorActivity = V.on ? Math.min(1, V.amp * 20 + 0.15) : 0;
  };

  V.draw = () => {
    const cv = document.getElementById('tractCanvas');
    if (!cv || cv.offsetParent === null) return;
    const g = cv.getContext('2d'), W = cv.width, H = cv.height;
    g.clearRect(0, 0, W, H);
    const x0 = W * 0.06, x1 = W * 0.94, cy = H * 0.55, scale = H * 0.22 / 3;
    const n = V.diameter.length;
    const xs = (i) => x0 + (i / (n - 1)) * (x1 - x0);
    // labels
    g.fillStyle = 'rgba(238,242,250,0.45)'; g.font = '13px system-ui'; g.textAlign = 'center';
    g.fillText('throat', xs(3), H - 12); g.fillText('tongue', xs(22), H - 12); g.fillText('lips', xs(42), H - 12);
    g.fillText('nose', xs(30), 22);
    // nose branch
    const ns = 17;
    g.strokeStyle = 'rgba(180,140,255,0.6)'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(xs(ns), cy - 1.5 * scale); g.quadraticCurveTo(xs(ns + 2), H * 0.12, xs(43), H * 0.14); g.stroke();
    g.fillStyle = `rgba(180,140,255,${Math.min(1, V.nose * 2)})`;
    g.beginPath(); g.arc(xs(ns), cy - 1.5 * scale - 8, 6 + V.nose * 14, 0, 7); g.fill();
    // tract tube
    const grad = g.createLinearGradient(x0, 0, x1, 0);
    grad.addColorStop(0, '#ff8fa3'); grad.addColorStop(1, '#ffb38a');
    g.fillStyle = 'rgba(255,143,163,0.18)'; g.strokeStyle = grad; g.lineWidth = 3;
    g.beginPath();
    for (let i = 0; i < n; i++) g.lineTo(xs(i), cy - V.diameter[i] * scale);
    for (let i = n - 1; i >= 0; i--) g.lineTo(xs(i), cy + V.diameter[i] * scale);
    g.closePath(); g.fill(); g.stroke();
    // sound energy at lips
    const a = Math.min(1, V.amp * 20);
    if (a > 0.01) {
      g.strokeStyle = `rgba(158,240,255,${a})`; g.lineWidth = 2;
      for (let k = 1; k <= 3; k++) { g.beginPath(); g.arc(xs(43) + 6, cy, k * 10 * (0.5 + a), -0.8, 0.8); g.stroke(); }
    }
    // glottis
    g.fillStyle = V.on ? '#9ef0ff' : 'rgba(255,255,255,0.3)';
    g.fillRect(x0 - 10, cy - 6, 6, 12);
  };

  return V;
}
