// Builds B.U.D's newborn wiring from the genetic rules in brainmap.mjs.
// Every neuron gets K incoming synapse slots ("overproduction"); pruning removes
// unused ones over time. Runs in worker threads, chunk by chunk.
import { REGIONS, R, KIND, PATHWAYS, LOCAL, LOCAL_LAYERS, SLOT_LAYER, ALL, MC, RI, mapOf, pickNear, isInh } from './brainmap.mjs';

export const INVALID = 0xffffffff;
const FACE_BAND = 8; // motor channels >= 8 are face / tongue / voice

function mulberry(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// Entry tables per (region, target layer slot, face flag)
export function buildTables(plan, K) {
  const tables = new Map();
  for (let r = 0; r < R; r++) {
    const kind = REGIONS[r].kind;
    if (kind === 'retina' || kind === 'cochlea') continue;
    const layers = kind === 'cortex' ? [0, 2, 3, 4] : [-1];
    for (const slot of layers) for (const face of (REGIONS[r].id === 'motor' ? [0, 1] : [0])) {
      const L = slot < 0 ? ALL : SLOT_LAYER[slot];
      const loc = kind === 'cortex' ? LOCAL.cortex : LOCAL.nucleus;
      const paths = PATHWAYS.filter(p => RI[p[1]] === r && (p[3] & L) && !(p[7] === 'pool' && !face));
      const sumShare = paths.reduce((a, p) => a + p[4], 0);
      const fLocal = paths.length ? loc.share : 1;
      const entries = [];
      const add = (p, e) => entries.push({ ...e, p, w: e.total / Math.max(1e-6, K * p) });
      add(fLocal * 0.8, { type: 'le', src: r, srcLayers: kind === 'cortex' ? LOCAL_LAYERS[L] ?? ALL : ALL, total: loc.exc, sigma: loc.sigmaE });
      add(fLocal * 0.2, { type: 'li', src: r, srcLayers: ALL, total: -loc.inh, sigma: loc.sigmaI });
      for (const p of paths) add((1 - fLocal) * p[4] / sumShare, { type: 'p', src: RI[p[0]], srcLayers: p[2], total: p[5], sigma: p[6], special: p[7] });
      let c = 0; for (const e of entries) { c += e.p; e.cum = c; }
      tables.set(`${r}:${slot}:${face}`, entries);
    }
  }
  return tables;
}

// out: Uint32Array(count * K * 2) = [src, weightBits] per slot
export function wireRange(plan, tables, K, seed, first, count, out) {
  const rnd = mulberry(seed ^ Math.imul(first + 1, 0x9e3779b1));
  const f32 = new Float32Array(1), u32 = new Uint32Array(f32.buffer);
  const m = {}, start = plan.start;
  let r = 0;
  while (first >= start[r + 1]) r++;
  for (let li = 0; li < count; li++) {
    const i = first + li;
    while (i >= start[r + 1]) r++;
    const kind = REGIONS[r].kind, base = li * K * 2;
    if (kind === 'retina' || kind === 'cochlea') { for (let k = 0; k < K; k++) { out[base + k * 2] = INVALID; out[base + k * 2 + 1] = 0; } continue; }
    const j = i - start[r];
    mapOf(plan, r, j, m);
    const slot = kind === 'cortex' ? (j % 5 === 1 ? 0 : j % 5) : -1;
    const face = REGIONS[r].id === 'motor' && (m.u * MC | 0) >= FACE_BAND ? 1 : 0;
    const entries = tables.get(`${r}:${slot}:${face}`);
    const ne = entries.length;
    for (let k = 0; k < K; k++) {
      const q = rnd();
      let ei = 0; while (ei < ne - 1 && q >= entries[ei].cum) ei++;
      const e = entries[ei];
      const sk = REGIONS[e.src].kind;
      const sensory = sk === 'retina' || sk === 'cochlea';
      let eye;
      if (e.special === 'eye') eye = REGIONS[r].id === 'visual' ? (rnd() < 0.85 ? m.eye : 1 - m.eye) : m.eye;
      let src = -1;
      for (let t = 0; t < 10; t++) {
        const s = pickNear(plan, e.src, m.u, m.v, e.sigma, e.srcLayers, eye, rnd) + start[e.src];
        if (s === i) continue;
        const inh = !sensory && isInh(s);
        if (e.type === 'li' ? inh : (e.total < 0 || !inh)) { src = s; break; }
        src = s;
      }
      if (src < 0) src = start[e.src] + ((rnd() * plan.counts[e.src]) | 0);
      f32[0] = e.w * (0.5 + rnd());
      out[base + k * 2] = src; out[base + k * 2 + 1] = u32[0];
    }
  }
  return out;
}
