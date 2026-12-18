// B.U.D's brain engine. Hot-swappable: the core keeps the GPU buffers ("store")
// and can load a new version of this file while B.U.D keeps running.
import { Worker } from 'node:worker_threads';
import { REGIONS, R, RI, KIND, planCounts, MC, POOL_BASE, MOTOR_CHANNELS, TOUCH_PARTS, COCHLEA_PER, positionOf } from './brainmap.mjs';
import { buildTables } from './wiring.mjs';
import { STEP_WGSL, STEP_PUSH_WGSL, PRUNE_WGSL, GATHER_WGSL, COMPACT_WGSL, ARGS_WGSL, PUSH_WGSL, DEG_WGSL, FILL_WGSL, MAX_SPIKES, CONVERT_WGSL } from './shaders.mjs';
import { createReflexes } from './reflexes.mjs';

export const ENGINE_VERSION = 3; // 2: push mode (only neurons that fire do work). 3: dopamine learning, working memory, replay
export const K = 128;
export const STEP_DT = 1 / 40;           // one step = 25 ms of brain time
export const PRENATAL_STEPS = +(process.env.BUD_PRENATAL_STEPS || 90000); // ~37 minutes of brain time before birth
// synapses (8 B) + push index (4 B) per slot, neuron state, spike bits, per-chunk offsets
export const BYTES_PER_NEURON = K * 12 + 16 + 0.25 + 8 * 4 + 8;
export const PRENATAL_SPEED = +(process.env.BUD_PRENATAL_SPEED || 8); // before birth: 8x real time, so the card isn't flat out
const GPU = () => globalThis.GPUBufferUsage;

export function planFor(budgetBytes, eyeRes) {
  return planCounts(Math.floor(budgetBytes / BYTES_PER_NEURON), eyeRes);
}

// ---------------- allocation (owned by the core, survives engine swaps) ----------------
export function allocate(device, plan, seed, limits) {
  const S = GPU();
  const mk = (size, usage) => device.createBuffer({ size: Math.max(16, Math.ceil(size / 16) * 16), usage });
  const N = plan.N;
  const maxBind = Math.min(limits.maxStorageBufferBindingSize, limits.maxBufferSize, 1024 ** 3);
  const chunkMax = Math.floor(maxBind / (K * 8) / 256) * 256;
  const chunks = [];
  for (let s = 0; s < N; s += chunkMax) {
    const count = Math.min(chunkMax, N - s);
    const wg = Math.ceil(count / 256), x = Math.min(wg, 65535), y = Math.ceil(wg / x);
    const ubuf = mk(16, S.UNIFORM | S.COPY_DST);
    device.queue.writeBuffer(ubuf, 0, new Uint32Array([s, count, x * 256, 0]));
    chunks.push({ start: s, count, x, y, ubuf, buf: mk(count * K * 8, S.STORAGE | S.COPY_DST | S.COPY_SRC) });
  }
  const words = Math.ceil(N / 32);
  const store = {
    device, plan, seed, K, chunks, words,
    state: mk(N * 16, S.STORAGE | S.COPY_DST | S.COPY_SRC),
    spikes: [mk(words * 4, S.STORAGE | S.COPY_DST), mk(words * 4, S.STORAGE | S.COPY_DST)],
    cnts: [mk(256, S.STORAGE | S.COPY_DST), mk(256, S.STORAGE | S.COPY_DST)],
    acc: mk(256, S.STORAGE | S.COPY_DST | S.COPY_SRC),
    sensLen: plan.counts[RI.retina] + 64 + TOUCH_PARTS,
    g: mk(848, S.UNIFORM | S.COPY_DST),
    prune: mk(16, S.UNIFORM | S.COPY_DST),
    live: mk(16, S.STORAGE | S.COPY_DST | S.COPY_SRC),
    carry: null, // JS-side state handed from engine to engine
  };
  store.sens = mk(store.sensLen * 4, S.STORAGE | S.COPY_DST);
  store.bytes = N * K * 8 + N * 16 + words * 8;
  return store;
}

// a plan read back from a backup's JSON header: restore its typed arrays
export function revivePlan(p) {
  return { ...p, start: Uint32Array.from(Array.isArray(p.start) ? p.start : Object.values(p.start)) };
}

export function initState(store) {
  const N = store.plan.N, slice = 1 << 20, a = new Float32Array(slice * 4);
  for (let k = 0; k < slice; k++) { a[k * 4] = 0; a[k * 4 + 1] = 0.05; a[k * 4 + 2] = 0; a[k * 4 + 3] = 1; }
  for (let s = 0; s < N; s += slice) store.device.queue.writeBuffer(store.state, s * 16, a, 0, Math.min(slice, N - s) * 4);
}

// Build the newborn wiring with worker threads, streaming into GPU memory.
export async function wire(store, onProgress, threads = 4) {
  const { plan, seed, device } = store;
  const per = 32768;
  const jobs = [];
  for (const ch of store.chunks) for (let s = ch.start; s < ch.start + ch.count; s += per) jobs.push({ ch, first: s, count: Math.min(per, ch.start + ch.count - s) });
  let next = 0, done = 0;
  const workers = Array.from({ length: Math.max(1, threads) }, () => new Worker(new URL('./wireworker.mjs', import.meta.url), { workerData: { plan, K, seed } }));
  await Promise.all(workers.map(w => new Promise((resolve, reject) => {
    const give = () => {
      if (next >= jobs.length) { resolve(); return; }
      const id = next++; w.postMessage({ id, first: jobs[id].first, count: jobs[id].count });
    };
    w.on('message', (m) => {
      const job = jobs[m.id];
      device.queue.writeBuffer(job.ch.buf, (m.first - job.ch.start) * K * 8, m.out);
      done++; if (done % 8 === 0 || done === jobs.length) onProgress?.(done / jobs.length);
      give();
    });
    w.on('error', reject);
    give();
  })));
  await Promise.all(workers.map(w => w.terminate()));
  await device.queue.onSubmittedWorkDone();
}

// ---------------- how each brain area learns ----------------
// hebb: spike-timing learning (finding patterns in what it receives)
// rl:   dopamine learning (keeping what led to good surprises)
// slow: share of input that lingers (~1 s), which lets an area hold a thought (working memory)
const LEARN_RULES = {
  visual: [1, 0.2, 0.1], auditory: [1, 0.2, 0.15], somato: [1, 0.3, 0.1],
  parietal: [1, 0.6, 0.3], temporal: [1, 0.6, 0.3], wernicke: [1, 0.8, 0.35], insula: [0.8, 0.8, 0.2], cingulate: [0.8, 1, 0.3],
  pfc: [0.6, 1.5, 0.5], broca: [0.6, 1.5, 0.35], motor: [0.5, 1.5, 0.1],
  basal: [0.2, 3, 0.1], cerebellum: [0.6, 0.3, 0.05], amygdala: [1.2, 2, 0.2],
  hippocampus: [6, 0.5, 0.4], // fast, one-shot-like memory while awake
  lgn: [0.3, 0.1, 0.05], mgn: [0.3, 0.1, 0.05], vpl: [0.3, 0.1, 0.05], vl: [0.3, 0.5, 0.05], md: [0.4, 0.8, 0.3],
  hypothalamus: [0.2, 0.2, 0.1], brainstem: [0.2, 0.2, 0.05], retina: [0, 0, 0], cochlea: [0, 0, 0],
};

// ---------------- runtime ----------------
// carry: plain JS state from a previous engine (or a backup)
export function attach(store, carry = {}) {
  const { device, plan } = store;
  const S = GPU();
  const N = plan.N, start = plan.start, counts = plan.counts;
  const tables = buildTables(plan, K);

  // per-region weight caps for learning (3x the strongest initial excitatory mean)
  const cap = new Float32Array(32);
  for (const [key, entries] of tables) {
    const r = +key.split(':')[0];
    for (const e of entries) if (e.w > 0) cap[r] = Math.max(cap[r], e.w * 3);
  }

  const mod = (code) => device.createShaderModule({ code });

  // ---- learning state owned by this engine ----
  const Lbuf = device.createBuffer({ size: 400, usage: S.UNIFORM | S.COPY_DST });
  const Larr = new Float32Array(100);
  const slowBuf = device.createBuffer({ size: Math.max(16, N * 4), usage: S.STORAGE | S.COPY_DST });
  REGIONS.forEach((reg, r) => { const L = LEARN_RULES[reg.id] || [0.5, 0.5, 0.1]; Larr[4 + r] = L[0]; Larr[36 + r] = L[1]; Larr[68 + r] = L[2]; });
  const hebbBase = Larr.slice(4, 36);
  Larr[0] = 0; Larr[1] = 1; Larr[2] = 0.96;
  device.queue.writeBuffer(Lbuf, 0, Larr);
  const stepPipe = device.createComputePipeline({ layout: 'auto', compute: { module: mod(STEP_WGSL), entryPoint: 'main' } });
  const prunePipe = device.createComputePipeline({ layout: 'auto', compute: { module: mod(PRUNE_WGSL), entryPoint: 'main' } });
  const stepBG = store.chunks.map(ch => [0, 1].map(p => device.createBindGroup({ layout: stepPipe.getBindGroupLayout(0), entries: [
    { binding: 0, resource: { buffer: store.g } }, { binding: 1, resource: { buffer: ch.ubuf } },
    { binding: 2, resource: { buffer: ch.buf } }, { binding: 3, resource: { buffer: store.state } },
    { binding: 4, resource: { buffer: store.spikes[p] } }, { binding: 5, resource: { buffer: store.spikes[1 - p] } },
    { binding: 6, resource: { buffer: store.cnts[p] } }, { binding: 7, resource: { buffer: store.cnts[1 - p] } },
    { binding: 8, resource: { buffer: store.sens } }, { binding: 9, resource: { buffer: store.acc } },
    { binding: 11, resource: { buffer: Lbuf } }, { binding: 12, resource: { buffer: slowBuf } }] })));
  const pruneBG = store.chunks.map(ch => device.createBindGroup({ layout: prunePipe.getBindGroupLayout(0), entries: [
    { binding: 0, resource: { buffer: store.g } }, { binding: 1, resource: { buffer: ch.ubuf } },
    { binding: 2, resource: { buffer: ch.buf } }, { binding: 3, resource: { buffer: store.live } }, { binding: 4, resource: { buffer: store.prune } }] }));

  // ---- push mode: built in the background; pull mode runs until it is ready ----
  const pushPipe = device.createComputePipeline({ layout: 'auto', compute: { module: mod(PUSH_WGSL), entryPoint: 'main' } });
  const stepPushPipe = device.createComputePipeline({ layout: 'auto', compute: { module: mod(STEP_PUSH_WGSL), entryPoint: 'main' } });
  const compactPipe = device.createComputePipeline({ layout: 'auto', compute: { module: mod(COMPACT_WGSL), entryPoint: 'main' } });
  const argsPipe = device.createComputePipeline({ layout: 'auto', compute: { module: mod(ARGS_WGSL), entryPoint: 'main' } });
  let push = null, pushState = 'building', pushDead = false;
  const pushBufs = [];
  async function buildPush() {
    const t0 = Date.now();
    const B = (size, usage) => { const b = device.createBuffer({ size: Math.max(16, Math.ceil(size / 16) * 16), usage }); pushBufs.push(b); return b; };
    device.pushErrorScope('out-of-memory');
    device.pushErrorScope('validation');
    const words = store.words;
    const inp = B(N * 4, S.STORAGE | S.COPY_DST);
    const list = B((MAX_SPIKES + 1) * 4 > (N + 1) * 4 ? (N + 1) * 4 : (MAX_SPIKES + 1) * 4, S.STORAGE | S.COPY_DST);
    const args = B(16, S.STORAGE | S.INDIRECT);
    const cnt = B(N * 4, S.STORAGE | S.COPY_DST | S.COPY_SRC);
    const cntRead = device.createBuffer({ size: Math.max(16, N * 4), usage: S.MAP_READ | S.COPY_DST });
    const degPipe = device.createComputePipeline({ layout: 'auto', compute: { module: mod(DEG_WGSL), entryPoint: 'main' } });
    const fillPipe = device.createComputePipeline({ layout: 'auto', compute: { module: mod(FILL_WGSL), entryPoint: 'main' } });
    const per = [];
    for (const ch of store.chunks) {
      if (pushDead) break;
      // count each source's synapses in this chunk
      let enc = device.createCommandEncoder();
      enc.clearBuffer(cnt);
      let pass = enc.beginComputePass(); pass.setPipeline(degPipe);
      pass.setBindGroup(0, device.createBindGroup({ layout: degPipe.getBindGroupLayout(0), entries: [
        { binding: 0, resource: { buffer: ch.ubuf } }, { binding: 1, resource: { buffer: ch.buf } }, { binding: 2, resource: { buffer: cnt } }] }));
      pass.dispatchWorkgroups(ch.x, ch.y); pass.end();
      enc.copyBufferToBuffer(cnt, 0, cntRead, 0, N * 4);
      device.queue.submit([enc.finish()]);
      await cntRead.mapAsync(globalThis.GPUMapMode.READ);
      const deg = new Uint32Array(cntRead.getMappedRange().slice(0, N * 4)); cntRead.unmap();
      const off = new Uint32Array(N + 1);
      for (let i = 0; i < N; i++) off[i + 1] = off[i] + deg[i];
      const total = off[N];
      const offBuf = B((N + 1) * 4, S.STORAGE | S.COPY_DST);
      const idxBuf = B(total * 4, S.STORAGE);
      device.queue.writeBuffer(offBuf, 0, off);
      device.queue.writeBuffer(cnt, 0, off, 0, N); // cursor starts at each source's offset
      enc = device.createCommandEncoder();
      pass = enc.beginComputePass(); pass.setPipeline(fillPipe);
      pass.setBindGroup(0, device.createBindGroup({ layout: fillPipe.getBindGroupLayout(0), entries: [
        { binding: 0, resource: { buffer: ch.ubuf } }, { binding: 1, resource: { buffer: ch.buf } }, { binding: 2, resource: { buffer: cnt } }, { binding: 3, resource: { buffer: idxBuf } }] }));
      pass.dispatchWorkgroups(ch.x, ch.y); pass.end();
      device.queue.submit([enc.finish()]);
      await device.queue.onSubmittedWorkDone();
      per.push({ ch, offBuf, idxBuf });
    }
    cntRead.destroy();
    const vErr = await device.popErrorScope(), mErr = await device.popErrorScope();
    if (pushDead) return;
    if (vErr || mErr) {
      for (const b of pushBufs) b.destroy(); pushBufs.length = 0;
      pushState = `off (${(mErr || vErr).message.slice(0, 80)})`;
      console.log(`[brain] push mode unavailable, staying in pull mode: ${pushState}`);
      return;
    }
    const compactBG = [0, 1].map(p => device.createBindGroup({ layout: compactPipe.getBindGroupLayout(0), entries: [
      { binding: 0, resource: { buffer: store.spikes[p] } }, { binding: 1, resource: { buffer: list } }] }));
    const argsBG = device.createBindGroup({ layout: argsPipe.getBindGroupLayout(0), entries: [
      { binding: 0, resource: { buffer: list } }, { binding: 1, resource: { buffer: args } }] });
    const pushBG = per.map(({ ch, offBuf, idxBuf }) => device.createBindGroup({ layout: pushPipe.getBindGroupLayout(0), entries: [
      { binding: 0, resource: { buffer: store.g } }, { binding: 1, resource: { buffer: ch.ubuf } }, { binding: 2, resource: { buffer: ch.buf } },
      { binding: 3, resource: { buffer: store.state } }, { binding: 4, resource: { buffer: list } }, { binding: 5, resource: { buffer: offBuf } },
      { binding: 6, resource: { buffer: idxBuf } }, { binding: 7, resource: { buffer: inp } }, { binding: 8, resource: { buffer: Lbuf } }] }));
    const stepBGp = store.chunks.map(ch => [0, 1].map(p => device.createBindGroup({ layout: stepPushPipe.getBindGroupLayout(0), entries: [
      { binding: 0, resource: { buffer: store.g } }, { binding: 1, resource: { buffer: ch.ubuf } },
      { binding: 2, resource: { buffer: ch.buf } }, { binding: 3, resource: { buffer: store.state } },
      { binding: 5, resource: { buffer: store.spikes[1 - p] } },
      { binding: 6, resource: { buffer: store.cnts[p] } }, { binding: 7, resource: { buffer: store.cnts[1 - p] } },
      { binding: 8, resource: { buffer: store.sens } }, { binding: 9, resource: { buffer: store.acc } }, { binding: 10, resource: { buffer: inp } },
      { binding: 11, resource: { buffer: Lbuf } }, { binding: 12, resource: { buffer: slowBuf } }] })));
    const cw = Math.ceil(words / 256), cx = Math.min(cw, 65535), cy = Math.ceil(cw / cx);
    // in-flight steps already queued in pull mode don't touch inp, so it starts clean
    push = { list, args, compactBG, argsBG, pushBG, stepBGp, cx, cy };
    pushState = 'on';
    console.log(`[brain] push mode on (index built in ${((Date.now() - t0) / 1000).toFixed(1)} s)`);
  }
  if (process.env.BUD_PULL) pushState = 'off (forced)'; else buildPush().catch((e) => { pushState = `off (${e.message})`; console.log('[brain] push build failed:', e.message); });

  // uniforms
  const gU = new Uint32Array(212), gF = new Float32Array(gU.buffer);
  const retinaCount = counts[RI.retina];
  gU.set([0, store.seed, K, R, start[RI.retina], retinaCount, start[RI.cochlea], counts[RI.cochlea],
    retinaCount, retinaCount + 64, RI.motor, RI.vpl, 1, COCHLEA_PER, 0, 0]);
  const kinds = new Uint32Array(32); REGIONS.forEach((r, i) => { kinds[i] = KIND[r.kind]; });
  const bias = new Float32Array(32), ext = new Float32Array(32);
  // the uniform struct is 848 bytes: [16 u32][4 f32][bias 32][ext 32][cap 32][starts 32][grid 32][kinds 32] = 212 words
  // (bias at 20, ext at 52, cap at 84, starts at 116, grid at 148, kinds at 180)
  const OFF = { bias: 20, ext: 52, cap: 84, starts: 116, grid: 148, kinds: 180 };
  gU.fill(0, 16);
  gF.set([0.004, 0.0042, 0.05, 0.05], 16);
  gF.set(cap, OFF.cap); gU.set(start, OFF.starts); gU.set(plan.grid, OFF.grid); gU.set(kinds, OFF.kinds);

  // ---- JS-side state (carried across engine swaps and saved in backups) ----
  const { reflex: reflexSaved, ...rest } = carry || {};
  const C = Object.assign({ step: 0, prenatal: 0, born: false, V: 0, liveSyn: N * K, lastPrune: 0, births: 0, wfmt: 1 }, rest);
  // brains from before v3 keep plain 32-bit weights: upgrade them once, on the graphics card
  if (C.wfmt !== 2) {
    const convPipe = device.createComputePipeline({ layout: 'auto', compute: { module: device.createShaderModule({ code: CONVERT_WGSL }), entryPoint: 'main' } });
    const enc = device.createCommandEncoder();
    const pass = enc.beginComputePass(); pass.setPipeline(convPipe);
    for (const ch of store.chunks) {
      pass.setBindGroup(0, device.createBindGroup({ layout: convPipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: ch.ubuf } }, { binding: 1, resource: { buffer: ch.buf } }] }));
      pass.dispatchWorkgroups(ch.x, ch.y);
    }
    pass.end(); device.queue.submit([enc.finish()]);
    C.wfmt = 2;
  }
  const reflex = createReflexes(reflexSaved);
  const sens = new Float32Array(store.sensLen);
  const eyeRes = plan.eyeRes, P = eyeRes * eyeRes;
  const prevEye = [new Float32Array(P), new Float32Array(P)];
  const touch = new Float32Array(TOUCH_PARTS);
  const input = { cochlea: new Float32Array(64), touch, eyesAt: 0 };

  // readback
  const accRead = device.createBuffer({ size: 256, usage: S.MAP_READ | S.COPY_DST });
  let accBusy = false;
  const regionRate = new Float32Array(R), poolRate = new Float32Array(MC * 2);
  let accSteps = 0;
  const motor = Object.fromEntries(MOTOR_CHANNELS.map(m => [m[0], 0]));
  const motorRaw = new Float32Array(MC);
  let parity = 0, inflight = 0, stepsDone = 0, statT = 0, stepsPerSec = 0, spikesPerSec = 0, spikeSum = 0;

  // ---- viewer sample ----
  let sample = null;
  function makeSample(S_ = 150000) {
    const target = Math.min(N, S_);
    const per = counts.map(c => Math.min(c, Math.max(600, Math.round(c / N * target))));
    const total = per.reduce((a, b) => a + b, 0);
    const idx = new Uint32Array(total), pos = new Float32Array(total * 3), reg = new Uint8Array(total);
    let k = 0;
    for (let r = 0; r < R; r++) for (let q = 0; q < per[r]; q++) {
      const j = Math.floor((q + 0.5) * counts[r] / per[r]);
      idx[k] = start[r] + j; reg[k] = r; pos.set(positionOf(plan, r, j), k * 3); k++;
    }
    const idxBuf = device.createBuffer({ size: idx.byteLength, usage: S.STORAGE | S.COPY_DST });
    device.queue.writeBuffer(idxBuf, 0, idx);
    const outBytes = Math.ceil(total / 4) * 4;
    const outBuf = device.createBuffer({ size: Math.max(16, outBytes), usage: S.STORAGE | S.COPY_SRC });
    const readBuf = device.createBuffer({ size: Math.max(16, outBytes), usage: S.MAP_READ | S.COPY_DST });
    const pipe = device.createComputePipeline({ layout: 'auto', compute: { module: mod(GATHER_WGSL), entryPoint: 'main' } });
    const bg = device.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries: [
      { binding: 0, resource: { buffer: idxBuf } }, { binding: 1, resource: { buffer: store.state } }, { binding: 2, resource: { buffer: outBuf } }] });
    sample = { total, pos, reg, idxBuf, outBuf, readBuf, pipe, bg, busy: false, outBytes };
    return sample;
  }

  // ---- inputs per region (spontaneous activity, arousal, body signals) ----
  function regionInputs(d) {
    const ar = d.arousal, slow = d.asleep ? Math.max(0, Math.sin(C.step * STEP_DT * Math.PI * 2 * 0.9)) ** 3 : 1;
    for (let r = 0; r < R; r++) {
      const g = REGIONS[r].group;
      let b = 0.03 * ar;
      if (REGIONS[r].kind === 'cortex' && d.asleep) b *= 2.5 * slow; // slow waves in sleep
      if (g === 'Thalamus') b = 0.01 + 0.015 * ar;
      bias[r] = b; ext[r] = 0;
    }
    bias[RI.brainstem] = 0.02 + 0.03 * ar;
    bias[RI.hypothalamus] = 0.01 + 0.04 * (d.hunger + d.melatonin) * 0.5;
    bias[RI.amygdala] = 0.004 + 0.06 * d.fear + 0.02 * d.face;
    bias[RI.md] += 0.03 * d.face; // pulvinar face route
    bias[RI.insula] = 0.004 + 0.03 * d.hunger;
    // sleep: sharp-wave ripples, short bursts (about every 1.5 s) that reactivate what was learned today
    const ripple = d.asleep && (C.step % 60) < 4;
    bias[RI.hippocampus] = d.asleep ? (ripple ? 0.12 : 0.01) : 0.006 + 0.01 * ar;
    bias[RI.basal] = 0.004 + 0.012 * d.dopamine;
    bias[RI.retina] = 0; bias[RI.cochlea] = 0;
  }

  // ---- senses from the world ----
  function setEyes(left, right, res) {
    if (res !== eyeRes) return; // world will resize to match
    let ch = 0;
    [left, right].forEach((img, e) => {
      const o = e * 2 * P, prev = prevEye[e];
      for (let p = 0; p < P; p++) {
        const l = img[p] / 255, dl = l - prev[p];
        sens[o + p] = 0.12 * l + 2.0 * Math.max(0, dl);            // ON cells
        sens[o + P + p] = 0.1 * (1 - l) + 2.0 * Math.max(0, -dl);  // OFF cells
        prev[p] = l; ch += Math.abs(dl);
      }
    });
    input.change = (input.change || 0) * 0.5 + 0.5 * Math.min(1, ch / (2 * P) * 20);
    reflex.see(left, res);
    input.eyesAt = C.step;
  }

  // ---- prenatal practice: retinal waves, cochlear bursts, twitches ----
  const waves = [0, 1].map(() => ({ x: Math.random(), y: Math.random(), dx: 0, dy: 0, t: 0 }));
  function prenatalSenses() {
    for (let e = 0; e < 2; e++) {
      const w = waves[e];
      w.t -= STEP_DT;
      if (w.t <= 0) { w.x = Math.random(); w.y = Math.random(); const a = Math.random() * 6.283; w.dx = Math.cos(a) * 0.35; w.dy = Math.sin(a) * 0.35; w.t = 1.5 + Math.random() * 3; }
      w.x += w.dx * STEP_DT; w.y += w.dy * STEP_DT;
      const o = e * 2 * P, rad = 0.12;
      for (let y = 0; y < eyeRes; y++) for (let x = 0; x < eyeRes; x++) {
        const d2 = ((x + 0.5) / eyeRes - w.x) ** 2 + ((y + 0.5) / eyeRes - w.y) ** 2;
        const a = d2 < rad * rad * 4 ? Math.exp(-d2 / (rad * rad)) * 1.3 : 0;
        sens[o + y * eyeRes + x] = a; sens[o + P + y * eyeRes + x] = a * 0.6;
      }
    }
    const co = retinaCount;
    for (let b = 0; b < 64; b++) sens[co + b] *= 0.85;
    if (Math.random() < 0.08) { const c = (Math.random() * 32) | 0, ear = Math.random() < 0.5 ? 0 : 32; for (let b = Math.max(0, c - 2); b < Math.min(32, c + 3); b++) sens[co + ear + b] = 2.5; }
    for (let t = 0; t < TOUCH_PARTS; t++) sens[co + 64 + t] = Math.random() < 0.004 ? 1.5 : sens[co + 64 + t] * 0.8;
  }

  // ---- dopamine: reward prediction error (better or worse than expected) ----
  // Reward comes from his body (fed, comforted, not hurting), from people (faces, voices,
  // being held) and from curiosity (things that change or are new, which wears off as
  // they become familiar). Only the SURPRISE part teaches: once something is expected,
  // it no longer changes his brain much.
  let lastWell = null, surpriseAvg = 0;
  const learn = { M: 0, ach: 1, reward: 0, rpe: 0 };
  function learningSignal(body, dt) {
    const h = body.h;
    const well = (1 - h.ghrelin) * 0.3 + h.oxytocin * 0.4 + h.endorphins * 0.1 - body.pain * 0.8 - body.stress * 0.3;
    const sur = input.change || 0; // how much his senses just changed
    const surprise = Math.max(0, sur - surpriseAvg); surpriseAvg += (sur - surpriseAvg) * Math.min(1, dt * 0.2);
    const r = (lastWell == null ? 0 : (well - lastWell) * 40) + body.novelty * 0.05 + reflex.state.face * 0.03
      + (body.social || 0) * 0.03 + surprise * 0.5 + (input.testReward || 0); // testReward: only used by tests
    lastWell = well;
    C.V += (r - C.V) * Math.min(1, dt * 0.3);
    const rpe = r - C.V;
    learn.reward = r; learn.rpe = rpe;
    learn.M = body.asleep ? 0 : Math.max(-1, Math.min(1, rpe * 2 * (0.6 + h.dopamine)));
    // acetylcholine-like attention: new or surprising things are learned more strongly
    learn.ach = body.asleep ? 0.6 : Math.max(0.4, Math.min(2, 0.7 + body.novelty + surprise * 3));
    return learn;
  }

  function encodeStep(enc, d, lr) {
    C.step++;
    Larr[0] = lr.M; Larr[1] = lr.ach;
    // hippocampus learns fast while awake and mostly replays (rather than rewrites) in sleep
    Larr[4 + RI.hippocampus] = hebbBase[RI.hippocampus] * (d.asleep ? 0.1 : 1);
    device.queue.writeBuffer(Lbuf, 0, Larr);
    regionInputs(d);
    gU[0] = C.step;
    gU[12] = 1; // learning is always on
    gF[16] = 0.004; gF[17] = 0.0042; gF[18] = 0.05; gF[19] = 0.05;
    gF.set(bias, OFF.bias); gF.set(ext, OFF.ext);
    device.queue.writeBuffer(store.g, 0, gU);
    enc.clearBuffer(store.spikes[1 - parity]); enc.clearBuffer(store.cnts[1 - parity]);
    if (push) {
      enc.clearBuffer(push.list, 0, 16);
      const pass = enc.beginComputePass();
      pass.setPipeline(compactPipe); pass.setBindGroup(0, push.compactBG[parity]); pass.dispatchWorkgroups(push.cx, push.cy);
      pass.setPipeline(argsPipe); pass.setBindGroup(0, push.argsBG); pass.dispatchWorkgroups(1);
      pass.setPipeline(pushPipe);
      push.pushBG.forEach((bg) => { pass.setBindGroup(0, bg); pass.dispatchWorkgroupsIndirect(push.args, 0); });
      pass.setPipeline(stepPushPipe);
      store.chunks.forEach((ch, ci) => { pass.setBindGroup(0, push.stepBGp[ci][parity]); pass.dispatchWorkgroups(ch.x, ch.y); });
      pass.end();
    } else {
      const pass = enc.beginComputePass();
      pass.setPipeline(stepPipe);
      store.chunks.forEach((ch, ci) => { pass.setBindGroup(0, stepBG[ci][parity]); pass.dispatchWorkgroups(ch.x, ch.y); });
      pass.end();
    }
    parity = 1 - parity;
    accSteps++;
  }

  function readAcc() {
    if (accBusy) return;
    accBusy = true;
    const steps = accSteps; accSteps = 0;
    const enc = device.createCommandEncoder();
    enc.copyBufferToBuffer(store.acc, 0, accRead, 0, 256);
    enc.clearBuffer(store.acc);
    device.queue.submit([enc.finish()]);
    accRead.mapAsync(globalThis.GPUMapMode.READ).then(() => {
      const c = new Uint32Array(accRead.getMappedRange().slice(0)); accRead.unmap(); accBusy = false;
      if (!steps) return;
      let sum = 0;
      for (let r = 0; r < R; r++) { const rate = c[r] / counts[r] / (steps * STEP_DT); regionRate[r] = regionRate[r] * 0.7 + rate * 0.3; sum += c[r]; }
      spikeSum = sum / (steps * STEP_DT);
      const motorN = counts[RI.motor] / 5 / (MC * 2);
      for (let p = 0; p < MC * 2; p++) poolRate[p] = poolRate[p] * 0.6 + (c[POOL_BASE + p] / Math.max(1, motorN) / (steps * STEP_DT)) * 0.4;
      for (let m = 0; m < MC; m++) {
        const a = poolRate[m * 2], b = poolRate[m * 2 + 1];
        motorRaw[m] = (a - b) / (a + b + 0.5);
      }
    }).catch(() => { accBusy = false; });
  }

  let pruneBusy = false;
  function prune() {
    if (pruneBusy) return;
    pruneBusy = true;
    device.queue.writeBuffer(store.prune, 0, new Float32Array([0.05, 0.01, 0, 0]));
    const enc = device.createCommandEncoder();
    enc.clearBuffer(store.live);
    const pass = enc.beginComputePass(); pass.setPipeline(prunePipe);
    store.chunks.forEach((ch, ci) => { pass.setBindGroup(0, pruneBG[ci]); pass.dispatchWorkgroups(ch.x, ch.y); });
    pass.end();
    const rb = device.createBuffer({ size: 16, usage: GPU().MAP_READ | GPU().COPY_DST });
    enc.copyBufferToBuffer(store.live, 0, rb, 0, 16);
    device.queue.submit([enc.finish()]);
    rb.mapAsync(globalThis.GPUMapMode.READ).then(() => { C.liveSyn = new Uint32Array(rb.getMappedRange())[0]; rb.unmap(); rb.destroy(); pruneBusy = false; });
  }

  // ---- main tick: run as many steps as brain time allows ----
  // mode: 'prenatal' (fast as possible), 'live' (real time), 'paused'
  let acc = 0, readT = 0, preAcc = 0;
  async function tick(dt, body, mode) {
    if (mode === 'paused') return;
    statT += dt;
    if (statT >= 1) { stepsPerSec = stepsDone / statT; spikesPerSec = spikeSum; stepsDone = 0; statT = 0; }
    if (inflight >= 2) return;
    let n;
    if (mode === 'prenatal') { preAcc = Math.min(preAcc + dt * PRENATAL_SPEED / STEP_DT, 16); n = Math.min(8, Math.floor(preAcc)); preAcc -= n; }
    else { acc = Math.min(acc + dt, STEP_DT * 8); n = Math.floor(acc / STEP_DT); acc -= n * STEP_DT; }
    if (!n) return;
    const d = {
      arousal: mode === 'prenatal' ? 0.3 : body.arousal(), asleep: mode === 'prenatal' || body.asleep,
      hunger: body.h.ghrelin, fear: body.h.adrenaline, melatonin: body.h.melatonin, dopamine: body.h.dopamine,
      face: reflex.state.face,
    };
    const lr = mode === 'prenatal' ? { M: 0, ach: 1 } : learningSignal(body, dt);
    for (let k = 0; k < n; k++) {
      if (mode === 'prenatal') { prenatalSenses(); C.prenatal++; }
      else {
        sens.set(input.cochlea, retinaCount);
        for (let t = 0; t < TOUCH_PARTS; t++) { sens[retinaCount + 64 + t] = touch[t]; touch[t] *= 0.9; }
      }
      device.queue.writeBuffer(store.sens, 0, sens);
      const enc = device.createCommandEncoder();
      encodeStep(enc, d, lr);
      device.queue.submit([enc.finish()]);
    }
    inflight++;
    device.queue.onSubmittedWorkDone().then(() => { inflight--; stepsDone += n; });
    readT += dt;
    if (readT > 0.05) { readT = 0; readAcc(); }
    if (mode !== 'prenatal' && body.asleep && C.step - C.lastPrune > 1200) { C.lastPrune = C.step; prune(); }
    if (mode === 'prenatal' && C.prenatal >= PRENATAL_STEPS && !C.born) { C.born = true; C.births++; }
  }

  // motor commands: learned/babbling cortex output + innate reflexes
  function motorOut(body) {
    const awake = !body.asleep;
    MOTOR_CHANNELS.forEach((m, i) => { motor[m[0]] = motor[m[0]] * 0.7 + motorRaw[i] * 0.3; });
    const out = {};
    for (const m of MOTOR_CHANNELS) out[m[0]] = awake ? Math.max(-1, Math.min(1, motor[m[0]] * 2.5)) : 0;
    return reflex.apply(out, body);
  }

  async function sampleActivity() {
    if (!sample) makeSample();
    if (sample.busy) return null;
    sample.busy = true;
    const enc = device.createCommandEncoder();
    const pass = enc.beginComputePass(); pass.setPipeline(sample.pipe); pass.setBindGroup(0, sample.bg);
    pass.dispatchWorkgroups(Math.ceil(sample.total / 4 / 256)); pass.end();
    enc.copyBufferToBuffer(sample.outBuf, 0, sample.readBuf, 0, sample.outBytes);
    device.queue.submit([enc.finish()]);
    await sample.readBuf.mapAsync(globalThis.GPUMapMode.READ);
    const out = new Uint8Array(sample.readBuf.getMappedRange().slice(0, sample.total));
    sample.readBuf.unmap(); sample.busy = false;
    return out;
  }

  return {
    version: ENGINE_VERSION, C, regionRate, input, reflex, learn,
    get stepsPerSec() { return stepsPerSec; }, get spikesPerSec() { return spikesPerSec; },
    get prenatalFraction() { return Math.min(1, C.prenatal / PRENATAL_STEPS); },
    tick, motorOut, setEyes, sampleActivity,
    viewerSample() { if (!sample) makeSample(); return { pos: sample.pos, reg: sample.reg, total: sample.total }; },
    touchPart(part, s) { touch[part] = Math.min(2, touch[part] + s); },
    setCochlea(bands) { input.cochlea.set(bands.subarray ? bands.subarray(0, 64) : bands.slice(0, 64)); },
    async idle() { while (inflight > 0) await new Promise(r => setTimeout(r, 2)); await device.queue.onSubmittedWorkDone(); },
    get pushMode() { return pushState; },
    detach() { // hand over to the next engine version
      pushDead = true; push = null; for (const b of pushBufs) b.destroy(); Lbuf.destroy(); slowBuf.destroy();
      sample?.idxBuf.destroy(); sample?.outBuf.destroy(); sample?.readBuf.destroy(); accRead.destroy();
      return { ...C, reflex: reflex.save() };
    },
  };
}
