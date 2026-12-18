// B.U.D's virtual vocal tract.
// A physical model in the style of Pink Trombone (Neil Thapen, 2017):
//  - Glottis: Liljencrants-Fant (LF) glottal pulse model with aspiration noise
//  - Vocal tract: 44-segment Kelly-Lochbaum waveguide (throat -> lips)
//  - Nasal cavity: 28-segment waveguide branching at the velum
// Parameters are sent from the main thread (later: from B.U.D's motor cortex).

class Biquad {
  constructor(type, f, q, sr) {
    const w = 2 * Math.PI * f / sr, a = Math.sin(w) / (2 * q), c = Math.cos(w);
    // bandpass (constant skirt gain)
    const b0 = a, b1 = 0, b2 = -a, a0 = 1 + a, a1 = -2 * c, a2 = 1 - a;
    this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = b2 / a0; this.a1 = a1 / a0; this.a2 = a2 / a0;
    this.x1 = this.x2 = this.y1 = this.y2 = 0;
  }
  run(x) {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1; this.x1 = x; this.y2 = this.y1; this.y1 = y;
    return y;
  }
}

class Glottis {
  constructor(sr) {
    this.sr = sr;
    this.timeInWaveform = 0; this.totalTime = 0;
    this.oldFrequency = 140; this.newFrequency = 140; this.targetFrequency = 140; this.smoothFrequency = 140;
    this.oldTenseness = 0.6; this.newTenseness = 0.6; this.targetTenseness = 0.6;
    this.intensity = 0; this.loudness = 1; this.targetIntensity = 0;
    this.vibratoAmount = 0.005; this.vibratoFrequency = 6;
    this.setupWaveform(0);
  }
  setupWaveform(lambda) {
    this.frequency = this.oldFrequency * (1 - lambda) + this.newFrequency * lambda;
    const tenseness = this.oldTenseness * (1 - lambda) + this.newTenseness * lambda;
    this.Rd = 3 * (1 - tenseness);
    this.waveformLength = 1 / this.frequency;
    let Rd = this.Rd;
    if (Rd < 0.5) Rd = 0.5;
    if (Rd > 2.7) Rd = 2.7;
    const Ra = -0.01 + 0.048 * Rd, Rk = 0.224 + 0.118 * Rd;
    const Rg = (Rk / 4) * (0.5 + 1.2 * Rk) / (0.11 * Rd - Ra * (0.5 + 1.2 * Rk));
    const Ta = Ra, Tp = 1 / (2 * Rg), Te = Tp + Tp * Rk;
    const epsilon = 1 / Ta, shift = Math.exp(-epsilon * (1 - Te)), Delta = 1 - shift;
    let RHSIntegral = (1 / epsilon) * (shift - 1) + (1 - Te) * shift;
    RHSIntegral = RHSIntegral / Delta;
    const totalLowerIntegral = -(Te - Tp) / 2 + RHSIntegral, totalUpperIntegral = -totalLowerIntegral;
    const omega = Math.PI / Tp, s = Math.sin(omega * Te);
    const y = -Math.PI * s * totalUpperIntegral / (Tp * 2), z = Math.log(y);
    const alpha = z / (Tp / 2 - Te), E0 = -1 / (s * Math.exp(alpha * Te));
    Object.assign(this, { alpha, E0, epsilon, shift, Delta, Te, omega });
  }
  normalizedLFWaveform(t) {
    let out;
    if (t > this.Te) out = (-Math.exp(-this.epsilon * (t - this.Te)) + this.shift) / this.Delta;
    else out = this.E0 * Math.exp(this.alpha * t) * Math.sin(this.omega * t);
    return out * this.intensity * this.loudness;
  }
  getNoiseModulator() {
    const voiced = 0.1 + 0.2 * Math.max(0, Math.sin(Math.PI * 2 * this.timeInWaveform / this.waveformLength));
    return this.newTenseness * this.intensity * voiced + (1 - this.newTenseness * this.intensity) * 0.3;
  }
  runStep(lambda, noise) {
    const dt = 1 / this.sr;
    this.timeInWaveform += dt; this.totalTime += dt;
    if (this.timeInWaveform > this.waveformLength) { this.timeInWaveform -= this.waveformLength; this.setupWaveform(lambda); }
    let out = this.normalizedLFWaveform(this.timeInWaveform / this.waveformLength);
    let aspiration = this.intensity * (1 - Math.sqrt(this.newTenseness)) * this.getNoiseModulator() * noise;
    aspiration *= 0.2 + 0.02 * Math.random();
    return out + aspiration;
  }
  finishBlock(blockTime) {
    let vibrato = this.vibratoAmount * Math.sin(2 * Math.PI * this.totalTime * this.vibratoFrequency);
    vibrato += 0.02 * Math.sin(this.totalTime * 4.07) * 0.2 + 0.04 * Math.sin(this.totalTime * 2.15) * 0.2;
    if (this.targetFrequency > this.smoothFrequency) this.smoothFrequency = Math.min(this.smoothFrequency * 1.1, this.targetFrequency);
    if (this.targetFrequency < this.smoothFrequency) this.smoothFrequency = Math.max(this.smoothFrequency / 1.1, this.targetFrequency);
    this.oldFrequency = this.newFrequency;
    this.newFrequency = this.smoothFrequency * (1 + vibrato);
    this.oldTenseness = this.newTenseness;
    this.newTenseness = this.targetTenseness + 0.1 * Math.sin(this.totalTime * 0.46) * 0.05 + 0.05 * Math.sin(this.totalTime * 0.36) * 0.05;
    const step = blockTime * 4;
    this.intensity += Math.max(-step, Math.min(step, this.targetIntensity - this.intensity));
    this.loudness = Math.pow(Math.max(0, this.targetTenseness), 0.25);
  }
}

class Tract {
  constructor(sr, glottis) {
    this.sr = sr; this.glottis = glottis;
    this.n = 44; this.bladeStart = 10; this.tipStart = 32; this.lipStart = 39;
    this.noseLength = 28; this.noseStart = this.n - this.noseLength + 1;
    this.glottalReflection = 0.75; this.lipReflection = -0.85;
    this.fade = 1.0; this.movementSpeed = 15; this.velumTarget = 0.01;
    const n = this.n, F = (k) => new Float64Array(k);
    this.R = F(n); this.L = F(n); this.reflection = F(n + 1); this.newReflection = F(n + 1);
    this.junctionOutputR = F(n + 1); this.junctionOutputL = F(n + 1); this.A = F(n);
    this.diameter = F(n); this.restDiameter = F(n); this.targetDiameter = F(n);
    for (let i = 0; i < n; i++) {
      let d = 0;
      if (i < 7 * n / 44 - 0.5) d = 0.6; else if (i < 12 * n / 44) d = 1.1; else d = 1.5;
      this.diameter[i] = this.restDiameter[i] = this.targetDiameter[i] = d;
    }
    const nl = this.noseLength;
    this.noseR = F(nl); this.noseL = F(nl); this.noseJunctionOutputR = F(nl + 1); this.noseJunctionOutputL = F(nl + 1);
    this.noseReflection = F(nl + 1); this.noseDiameter = F(nl); this.noseA = F(nl);
    for (let i = 0; i < nl; i++) {
      const d = 2 * (i / nl);
      let diameter = d < 1 ? 0.4 + 1.6 * d : 0.5 + 1.5 * (2 - d);
      this.noseDiameter[i] = Math.min(diameter, 1.9);
    }
    this.reflectionLeft = this.reflectionRight = this.reflectionNose = 0;
    this.newReflectionLeft = this.newReflectionRight = this.newReflectionNose = 0;
    this.lipOutput = 0; this.noseOutput = 0;
    this.constriction = { index: 0, diameter: 5, fricative: 0 };
    this.calculateReflections(); this.calculateNoseReflections();
    this.noseDiameter[0] = this.velumTarget;
  }
  setShape(tongueIndex, tongueDiameter, lips, constriction) {
    const gridOffset = 1.7;
    for (let i = this.bladeStart; i < this.lipStart; i++) {
      const t = 1.1 * Math.PI * (tongueIndex - i) / (this.tipStart - this.bladeStart);
      const fixedTongueDiameter = 2 + (tongueDiameter - 2) / 1.5;
      let curve = (1.5 - fixedTongueDiameter + gridOffset) * Math.cos(t);
      if (i === this.bladeStart - 2 || i === this.lipStart - 1) curve *= 0.8;
      if (i === this.bladeStart || i === this.lipStart - 2) curve *= 0.94;
      this.restDiameter[i] = 1.5 - curve;
    }
    for (let i = 0; i < this.n; i++) this.targetDiameter[i] = this.restDiameter[i];
    for (let i = this.lipStart; i < this.n; i++) this.targetDiameter[i] = Math.min(this.restDiameter[i], lips);
    if (constriction && constriction.diameter < 3) {
      const index = constriction.index, diameter = Math.max(0, constriction.diameter);
      let width = 2;
      if (index < 25) width = 10; else if (index >= this.tipStart) width = 5; else width = 10 - 5 * (index - 25) / (this.tipStart - 25);
      if (index >= 2 && index < this.n) {
        for (let i = -Math.ceil(width) - 1; i < width + 1; i++) {
          const k = Math.round(index) + i;
          if (k < 0 || k >= this.n) continue;
          let relpos = Math.abs(k - index) - 0.5, shrink;
          if (relpos <= 0) shrink = 0; else if (relpos > width) shrink = 1; else shrink = 0.5 * (1 - Math.cos(Math.PI * relpos / width));
          if (diameter < this.targetDiameter[k]) this.targetDiameter[k] = diameter + (this.targetDiameter[k] - diameter) * shrink;
        }
      }
    }
    this.constriction = constriction || { index: 0, diameter: 5 };
  }
  reshapeTract(deltaTime) {
    const amount = deltaTime * this.movementSpeed;
    let newLastObstruction = -1;
    for (let i = 0; i < this.n; i++) {
      const d = this.diameter[i], td = this.targetDiameter[i];
      if (d <= 0) newLastObstruction = i;
      let slowReturn;
      if (i < this.noseStart) slowReturn = 0.6; else if (i >= this.tipStart) slowReturn = 1.0;
      else slowReturn = 0.6 + 0.4 * (i - this.noseStart) / (this.tipStart - this.noseStart);
      this.diameter[i] = moveTowards(d, td, slowReturn * amount, 2 * amount);
    }
    this.noseDiameter[0] = moveTowards(this.noseDiameter[0], this.velumTarget, amount * 0.25, amount * 0.1);
    this.noseA[0] = this.noseDiameter[0] * this.noseDiameter[0];
  }
  calculateReflections() {
    for (let i = 0; i < this.n; i++) this.A[i] = this.diameter[i] * this.diameter[i];
    for (let i = 1; i < this.n; i++) {
      this.reflection[i] = this.newReflection[i];
      if (this.A[i] === 0) this.newReflection[i] = 0.999;
      else this.newReflection[i] = (this.A[i - 1] - this.A[i]) / (this.A[i - 1] + this.A[i]);
    }
    this.reflectionLeft = this.newReflectionLeft; this.reflectionRight = this.newReflectionRight; this.reflectionNose = this.newReflectionNose;
    const sum = this.A[this.noseStart] + this.A[this.noseStart + 1] + this.noseA[0];
    this.newReflectionLeft = (2 * this.A[this.noseStart] - sum) / sum;
    this.newReflectionRight = (2 * this.A[this.noseStart + 1] - sum) / sum;
    this.newReflectionNose = (2 * this.noseA[0] - sum) / sum;
  }
  calculateNoseReflections() {
    for (let i = 0; i < this.noseLength; i++) this.noseA[i] = this.noseDiameter[i] * this.noseDiameter[i];
    for (let i = 1; i < this.noseLength; i++) this.noseReflection[i] = (this.noseA[i - 1] - this.noseA[i]) / (this.noseA[i - 1] + this.noseA[i]);
  }
  addTurbulenceNoise(noise) {
    const c = this.constriction;
    if (!c || c.index < 2 || c.index > this.n || c.diameter <= 0 || !c.fricative) return;
    this.addTurbulenceNoiseAtIndex(0.66 * noise * c.fricative, c.index, c.diameter);
  }
  addTurbulenceNoiseAtIndex(turbulenceNoise, index, diameter) {
    const i = Math.floor(index), delta = index - i;
    turbulenceNoise *= this.glottis.getNoiseModulator();
    const thinness0 = clamp(8 * (0.7 - diameter), 0, 1), openness = clamp(30 * (diameter - 0.3), 0, 1);
    const noise0 = turbulenceNoise * (1 - delta) * thinness0 * openness, noise1 = turbulenceNoise * delta * thinness0 * openness;
    if (i + 2 >= this.n) return;
    this.R[i + 1] += noise0 / 2; this.L[i + 1] += noise0 / 2;
    this.R[i + 2] += noise1 / 2; this.L[i + 2] += noise1 / 2;
  }
  runStep(glottalOutput, turbulenceNoise, lambda) {
    this.addTurbulenceNoise(turbulenceNoise);
    const n = this.n;
    this.junctionOutputR[0] = this.L[0] * this.glottalReflection + glottalOutput;
    this.junctionOutputL[n] = this.R[n - 1] * this.lipReflection;
    for (let i = 1; i < n; i++) {
      const r = this.reflection[i] * (1 - lambda) + this.newReflection[i] * lambda;
      const w = r * (this.R[i - 1] + this.L[i]);
      this.junctionOutputR[i] = this.R[i - 1] - w;
      this.junctionOutputL[i] = this.L[i] + w;
    }
    const i = this.noseStart;
    let r = this.newReflectionLeft * (1 - lambda) + this.reflectionLeft * lambda;
    this.junctionOutputL[i] = r * this.R[i - 1] + (1 + r) * (this.noseL[0] + this.L[i]);
    r = this.newReflectionRight * (1 - lambda) + this.reflectionRight * lambda;
    this.junctionOutputR[i] = r * this.L[i] + (1 + r) * (this.R[i - 1] + this.noseL[0]);
    r = this.newReflectionNose * (1 - lambda) + this.reflectionNose * lambda;
    this.noseJunctionOutputR[0] = r * this.noseL[0] + (1 + r) * (this.L[i] + this.R[i - 1]);
    for (let k = 0; k < n; k++) {
      this.R[k] = this.junctionOutputR[k] * 0.999;
      this.L[k] = this.junctionOutputL[k + 1] * 0.999;
    }
    this.lipOutput = this.R[n - 1];
    const nl = this.noseLength;
    this.noseJunctionOutputL[nl] = this.noseR[nl - 1] * this.lipReflection;
    for (let k = 1; k < nl; k++) {
      const w = this.noseReflection[k] * (this.noseR[k - 1] + this.noseL[k]);
      this.noseJunctionOutputR[k] = this.noseR[k - 1] - w;
      this.noseJunctionOutputL[k] = this.noseL[k] + w;
    }
    for (let k = 0; k < nl; k++) {
      this.noseR[k] = this.noseJunctionOutputR[k] * this.fade;
      this.noseL[k] = this.noseJunctionOutputL[k + 1] * this.fade;
    }
    this.noseOutput = this.noseR[nl - 1];
  }
  finishBlock(blockTime) { this.reshapeTract(blockTime); this.calculateReflections(); }
}

function moveTowards(current, target, up, down) {
  if (current < target) return Math.min(current + up, target);
  return Math.max(current - down, target);
}
function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }

class VocalTractProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.glottis = new Glottis(sampleRate);
    this.tract = new Tract(sampleRate, this.glottis);
    this.aspFilter = new Biquad('bp', 500, 0.5, sampleRate);
    this.fricFilter = new Biquad('bp', 1000, 0.5, sampleRate);
    this.params = { pitch: 200, tenseness: 0.6, loudness: 0, tongueIndex: 20, tongueDiameter: 2.8, lips: 1.5, velum: 0.01, constriction: null };
    this.frame = 0;
    this.port.onmessage = (e) => {
      Object.assign(this.params, e.data);
      const p = this.params;
      this.glottis.targetFrequency = p.pitch;
      this.glottis.targetTenseness = p.tenseness;
      this.glottis.targetIntensity = p.loudness;
      this.tract.velumTarget = p.velum;
      this.tract.setShape(p.tongueIndex, p.tongueDiameter, p.lips, p.constriction);
    };
  }
  process(inputs, outputs) {
    const out = outputs[0][0];
    if (!out) return true;
    const N = out.length;
    let amp = 0;
    for (let j = 0; j < N; j++) {
      const lambda1 = j / N, lambda2 = (j + 0.5) / N;
      const w1 = Math.random() * 2 - 1, w2 = Math.random() * 2 - 1;
      const asp = this.aspFilter.run(w1), fric = this.fricFilter.run(w2);
      const g = this.glottis.runStep(lambda1, asp);
      let v = 0;
      this.tract.runStep(g, fric, lambda1); v += this.tract.lipOutput + this.tract.noseOutput;
      this.tract.runStep(g, fric, lambda2); v += this.tract.lipOutput + this.tract.noseOutput;
      out[j] = v * 0.125;
      amp += out[j] * out[j];
    }
    const blockTime = N / sampleRate;
    this.glottis.finishBlock(blockTime);
    this.tract.finishBlock(blockTime);
    if ((this.frame++ & 3) === 0) {
      this.port.postMessage({ diameter: Array.from(this.tract.diameter), nose: this.tract.noseDiameter[0], amp: Math.sqrt(amp / N), intensity: this.glottis.intensity });
    }
    return true;
  }
}
registerProcessor('vocal-tract', VocalTractProcessor);
