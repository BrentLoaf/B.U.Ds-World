// WGSL for B.U.D's brain. One thread = one neuron.
export const RMAX = 32;

const UNIFORMS = /* wgsl */`
struct G {
  step: u32, seed: u32, K: u32, R: u32,
  retinaStart: u32, retinaCount: u32, cochleaStart: u32, cochleaCount: u32,
  sensCoch: u32, sensTouch: u32, motorR: u32, vplR: u32,
  plastic: u32, cochPer: u32, pad0: u32, pad1: u32,
  lrPlus: f32, lrMinus: f32, targetRate: f32, adapt: f32,
  bias: array<vec4<f32>, 8>,
  ext: array<vec4<f32>, 8>,
  cap: array<vec4<f32>, 8>,
  starts: array<vec4<u32>, 8>,
  grid: array<vec4<u32>, 8>,
  kinds: array<vec4<u32>, 8>,
};
struct C { start: u32, count: u32, rowStride: u32, p: u32 };
fn hash(x0: u32) -> u32 {
  var x = x0 * 747796405u + 2891336453u;
  let w = ((x >> ((x >> 28u) + 4u)) ^ x) * 277803737u;
  return (w >> 22u) ^ w;
}
fn rnd(a: u32, b: u32) -> f32 { return f32(hash(a ^ hash(b)) >> 8u) / 16777216.0; }
fn st(r: u32) -> u32 { return g.starts[r / 4u][r % 4u]; }
fn regionOf(i: u32) -> u32 { // binary search: the last region starting at or before i
  var lo = 0u; var hi = g.R - 1u;
  loop { if (lo >= hi) { break; } let mid = (lo + hi + 1u) / 2u; if (st(mid) <= i) { lo = mid; } else { hi = mid - 1u; } }
  return lo;
}
fn f4(a: array<vec4<f32>, 8>, r: u32) -> f32 { return a[r / 4u][r % 4u]; }
`;
const LEARN = /* wgsl */`
// ---- learning (engine v3) ----
// Each synapse holds two half-floats: its weight and an eligibility trace (a short memory
// of "these two cells just fired in order"). Two things change a weight:
//  hebb: unsupervised spike-timing learning (cells that fire in order wire together)
//  rl:   dopamine learning. When things turn out better or worse than expected (M, the
//        reward prediction error), synapses that were recently eligible are strengthened
//        or weakened: "do more of what just worked".
struct Lp { M: f32, ach: f32, slowDecay: f32, pad: f32,
  hebb: array<vec4<f32>, 8>, rl: array<vec4<f32>, 8>, slow: array<vec4<f32>, 8> };
fn learnSyn(ev: u32, d: f32, hb: f32, rlr: f32, cap: f32) -> u32 {
  let we = unpack2x16float(ev);
  let el = we.y * 0.7 + d;
  let w = clamp(we.x + hb * L.ach * d + rlr * L.M * el, 0.0, cap);
  return pack2x16float(vec2<f32>(w, el));
}
`;

// Leaky integrate-and-fire with adaptive threshold, STDP gated by dopamine.
// state: x = membrane, y = slow firing rate (homeostasis), z = spike trace, w = threshold
// Two ways to collect input:
//  pull: every neuron checks all of its incoming synapses each step (simple, heavy)
//  push: only neurons that just fired send to their targets (same result, far less work)
export const FIX = 65536.0; // fixed-point scale for summed input in push mode
function makeStep(push) { return /* wgsl */`
${UNIFORMS}
@group(0) @binding(0) var<uniform> g: G;
@group(0) @binding(1) var<uniform> c: C;
@group(0) @binding(2) var<storage, read_write> syn: array<vec2<u32>>;
@group(0) @binding(3) var<storage, read_write> state: array<vec4<f32>>;
${push ? '' : '@group(0) @binding(4) var<storage, read> spPrev: array<u32>;'}
@group(0) @binding(5) var<storage, read_write> spNext: array<atomic<u32>>;
@group(0) @binding(6) var<storage, read> cPrev: array<u32>;
@group(0) @binding(7) var<storage, read_write> cNext: array<atomic<u32>>;
@group(0) @binding(8) var<storage, read> sens: array<f32>;
@group(0) @binding(9) var<storage, read_write> acc: array<atomic<u32>>;
${push ? '@group(0) @binding(10) var<storage, read_write> inp: array<atomic<i32>>;' : ''}
@group(0) @binding(11) var<uniform> L: Lp;
@group(0) @binding(12) var<storage, read_write> slowc: array<f32>;
${LEARN}

@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let li = gid.x + gid.y * c.rowStride;
  if (li >= c.count) { return; }
  let i = c.start + li;
  var s = state[i];
  let r = regionOf(i);
  let j = i - st(r);
  let kind = g.kinds[r / 4u][r % 4u];
  let gs = g.grid[r / 4u][r % 4u];
  var col = j;
  if (kind == 1u) { col = j / 5u; }
  let u = (f32(col % gs) + 0.5) / f32(gs);
  let v = (f32(col / gs) + 0.5) / f32(gs);

  var sum = 0.0;
  let base = li * g.K;
  let plastic = g.plastic != 0u && kind < 2u;
  let cap = f4(g.cap, r); let hb = f4(L.hebb, r); let rlr = f4(L.rl, r);
${push ? `  sum = f32(atomicExchange(&inp[i], 0)) / ${FIX.toFixed(1)};
` : `  if (kind < 2u) {
    for (var k = 0u; k < g.K; k = k + 1u) {
      let e = syn[base + k];
      if (e.x == 0xffffffffu) { continue; }
      if ((spPrev[e.x >> 5u] & (1u << (e.x & 31u))) != 0u) {
        let w = unpack2x16float(e.y).x;
        sum = sum + w;
        // pre fired after post: depression (proportional to the post trace)
        if (plastic && w > 0.0) {
          let d = select(0.0, -g.lrMinus * s.z * w, s.z > 0.05);
          syn[base + k].y = learnSyn(e.y, d, hb, rlr, cap);
        }
      }
    }
  }
`}
  var ext = 0.0;
  if (kind == 2u) { ext = sens[j]; }
  else if (kind == 3u) {
    let band = (j / g.cochPer) % 32u; let ear = j / (32u * g.cochPer);
    ext = sens[g.sensCoch + ear * 32u + band] * 0.35;
  } else {
    ext = f4(g.ext, r) * rnd(i, g.step * 7u + 1u);
    if (r == g.vplR) { ext = ext + sens[g.sensTouch + min(7u, u32(u * 8.0))] * 0.45; }
  }
  // part of the input arrives slowly (NMDA-like): lets cells keep a thought going (working memory)
  let sf = f4(L.slow, r);
  let sc = slowc[i] * L.slowDecay + (1.0 - L.slowDecay) * sf * sum;
  slowc[i] = sc;
  var x = s.x * 0.86 + sum * (1.0 - sf) + sc + ext;
  if (rnd(i ^ g.seed, g.step * 7u + 3u) < f4(g.bias, r)) { x = x + 0.9; }
  let n = max(1u, st(r + 1u) - st(r));
  if (f32(cPrev[r]) / f32(n) > 0.03) { x = x * 0.5; }
  let spiked = x > s.w;
  if (spiked) {
    atomicOr(&spNext[i >> 5u], 1u << (i & 31u));
    atomicAdd(&cNext[r], 1u);
    atomicAdd(&acc[r], 1u);
    if (r == g.motorR && j % 5u == 3u) {
      let pool = min(13u, u32(u * 14.0)) * 2u + select(0u, 1u, v >= 0.5);
      atomicAdd(&acc[32u + pool], 1u);
    }
    x = -0.4;
    // post fired after pre: potentiation (proportional to each pre trace), soft bound at cap
    if (plastic) {
      for (var k = 0u; k < g.K; k = k + 1u) {
        let e = syn[base + k];
        if (e.x == 0xffffffffu) { continue; }
        let we = unpack2x16float(e.y);
        if (we.x <= 0.0) { continue; }
        let pre = state[e.x].z;
        if (pre <= 0.05 && abs(we.y) < 1e-5) { continue; }
        let d = select(0.0, g.lrPlus * pre * max(0.0, cap - we.x), pre > 0.05);
        syn[base + k].y = learnSyn(e.y, d, hb, rlr, cap);
      }
    }
    s.z = min(1.0, s.z + 1.0);
    s.w = s.w + g.adapt;
  } else {
    s.z = s.z * 0.6;
  }
  // homeostasis: slow rate estimate pulls the threshold so each cell fires near the target rate
  s.y = s.y * 0.9995 + select(0.0, 0.0005, spiked);
  let thrBase = clamp(1.0 + 12.0 * (s.y - g.targetRate), 0.55, 2.5);
  s.w = thrBase + (s.w - thrBase) * 0.97;
  s.x = x;
  state[i] = s;
}`; }
export const STEP_WGSL = makeStep(false);
export const STEP_PUSH_WGSL = makeStep(true);

// Push mode, part 1: list the neurons that fired last step. list[0] = how many.
export const MAX_SPIKES = 65535 * 64;
export const COMPACT_WGSL = /* wgsl */`
@group(0) @binding(0) var<storage, read> spPrev: array<u32>;
@group(0) @binding(1) var<storage, read_write> list: array<atomic<u32>>;
@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) gid: vec3<u32>, @builtin(num_workgroups) nw: vec3<u32>) {
  let q = gid.x + gid.y * nw.x * 256u;
  if (q >= arrayLength(&spPrev)) { return; }
  var w = spPrev[q];
  if (w == 0u) { return; }
  let n = countOneBits(w);
  let base = atomicAdd(&list[0], n);
  var k = 0u;
  loop {
    if (w == 0u) { break; }
    let b = firstTrailingBit(w);
    if (base + k < ${MAX_SPIKES}u) { atomicStore(&list[1u + base + k], q * 32u + b); }
    w = w & (w - 1u);
    k = k + 1u;
  }
}`;
// part 2: how many threads part 3 needs (indirect dispatch)
export const ARGS_WGSL = /* wgsl */`
@group(0) @binding(0) var<storage, read> list: array<u32>;
@group(0) @binding(1) var<storage, read_write> args: array<u32>;
@compute @workgroup_size(1)
fn main() { let n = min(list[0], ${MAX_SPIKES}u); args[0] = (n + 63u) / 64u; args[1] = 1u; args[2] = 1u; }`;
// part 3: each neuron that fired adds its weight to every target (and depresses
// synapses onto targets that fired just before it: pre-after-post STDP)
export const PUSH_WGSL = /* wgsl */`
${UNIFORMS}
@group(0) @binding(0) var<uniform> g: G;
@group(0) @binding(1) var<uniform> c: C;
@group(0) @binding(2) var<storage, read_write> syn: array<vec2<u32>>;
@group(0) @binding(3) var<storage, read> state: array<vec4<f32>>;
@group(0) @binding(4) var<storage, read> list: array<u32>;
@group(0) @binding(5) var<storage, read> off: array<u32>;
@group(0) @binding(6) var<storage, read> idx: array<u32>;
@group(0) @binding(7) var<storage, read_write> inp: array<atomic<i32>>;
@group(0) @binding(8) var<uniform> L: Lp;
${LEARN}
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let q = gid.x;
  if (q >= min(list[0], ${MAX_SPIKES}u)) { return; }
  let s = list[1u + q];
  let a = off[s]; let b = off[s + 1u];
  for (var e = a; e < b; e = e + 1u) {
    let slot = idx[e];
    let ev = syn[slot];
    if (ev.x != s) { continue; } // pruned since the index was built
    let we = unpack2x16float(ev.y);
    let t = c.start + slot / g.K;
    atomicAdd(&inp[t], i32(round(we.x * ${FIX.toFixed(1)})));
    if (g.plastic != 0u && we.x > 0.0) {
      let z = state[t].z;
      if (z > 0.05 || abs(we.y) >= 1e-5) {
        let r = regionOf(t);
        let d = select(0.0, -g.lrMinus * z * we.x, z > 0.05);
        syn[slot].y = learnSyn(ev.y, d, f4(L.hebb, r), f4(L.rl, r), f4(g.cap, r));
      }
    }
  }
}`;
// Building the push index (once per engine start): count, then fill, each target's slots by source.
export const DEG_WGSL = /* wgsl */`
struct C { start: u32, count: u32, rowStride: u32, p: u32 };
@group(0) @binding(0) var<uniform> c: C;
@group(0) @binding(1) var<storage, read> syn: array<vec2<u32>>;
@group(0) @binding(2) var<storage, read_write> cnt: array<atomic<u32>>;
@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let li = gid.x + gid.y * c.rowStride;
  if (li >= c.count) { return; }
  let K = arrayLength(&syn) / c.count;
  for (var k = 0u; k < K; k = k + 1u) { let e = syn[li * K + k]; if (e.x != 0xffffffffu) { atomicAdd(&cnt[e.x], 1u); } }
}`;
export const FILL_WGSL = /* wgsl */`
struct C { start: u32, count: u32, rowStride: u32, p: u32 };
@group(0) @binding(0) var<uniform> c: C;
@group(0) @binding(1) var<storage, read> syn: array<vec2<u32>>;
@group(0) @binding(2) var<storage, read_write> cur: array<atomic<u32>>;
@group(0) @binding(3) var<storage, read_write> idx: array<u32>;
@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let li = gid.x + gid.y * c.rowStride;
  if (li >= c.count) { return; }
  let K = arrayLength(&syn) / c.count;
  for (var k = 0u; k < K; k = k + 1u) {
    let e = syn[li * K + k];
    if (e.x != 0xffffffffu) { let p = atomicAdd(&cur[e.x], 1u); idx[p] = li * K + k; }
  }
}`;

// Pruning: weak excitatory synapses are removed (overproduce, then trim). Counts live synapses.
export const PRUNE_WGSL = /* wgsl */`
${UNIFORMS}
@group(0) @binding(0) var<uniform> g: G;
@group(0) @binding(1) var<uniform> c: C;
@group(0) @binding(2) var<storage, read_write> syn: array<vec2<u32>>;
@group(0) @binding(3) var<storage, read_write> live: array<atomic<u32>>;
@group(0) @binding(4) var<uniform> pr: vec4<f32>; // x = threshold fraction of cap, y = probability

@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let li = gid.x + gid.y * c.rowStride;
  if (li >= c.count) { return; }
  let i = c.start + li;
  let r = regionOf(i);
  let cap = f4(g.cap, r);
  var n = 0u;
  for (var k = 0u; k < g.K; k = k + 1u) {
    let e = syn[li * g.K + k];
    if (e.x == 0xffffffffu) { continue; }
    let w = unpack2x16float(e.y).x;
    if (w > 0.0 && w < pr.x * cap && rnd(i * 131u + k, g.step) < pr.y) {
      syn[li * g.K + k] = vec2<u32>(0xffffffffu, 0u);
    } else { n = n + 1u; }
  }
  atomicAdd(&live[0], n);
}`;

// Copies the spike trace of a sample of neurons for the 3D viewer.
export const GATHER_WGSL = /* wgsl */`
@group(0) @binding(0) var<storage, read> idx: array<u32>;
@group(0) @binding(1) var<storage, read> state: array<vec4<f32>>;
@group(0) @binding(2) var<storage, read_write> out: array<u32>;
@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let q = gid.x;
  if (q * 4u >= arrayLength(&idx)) { return; }
  var p = 0u;
  for (var b = 0u; b < 4u; b = b + 1u) {
    let k = q * 4u + b;
    if (k < arrayLength(&idx)) { p = p | (u32(clamp(state[idx[k]].z, 0.0, 1.0) * 255.0) << (b * 8u)); }
  }
  out[q] = p;
}`;

// One-time upgrade of old brains: weights from 32-bit floats to [half weight, half eligibility].
export const CONVERT_WGSL = /* wgsl */`
struct C { start: u32, count: u32, rowStride: u32, p: u32 };
@group(0) @binding(0) var<uniform> c: C;
@group(0) @binding(1) var<storage, read_write> syn: array<vec2<u32>>;
@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let li = gid.x + gid.y * c.rowStride;
  if (li >= c.count) { return; }
  let K = arrayLength(&syn) / c.count;
  for (var k = 0u; k < K; k = k + 1u) {
    let e = syn[li * K + k];
    if (e.x != 0xffffffffu) { syn[li * K + k].y = pack2x16float(vec2<f32>(bitcast<f32>(e.y), 0.0)); }
  }
}`;
