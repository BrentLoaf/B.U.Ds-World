// B.U.D's brain layout: regions, how neurons inside them are organized (maps and
// cortical layers), and the "genetic" wiring rules between them.
// Shared by the brain (core process) and the world (viewer labels).
// Units are roughly centimeters. Facing +z: x+ is B.U.D's LEFT side.

// kind: 'cortex' = 6-layer cortex columns, 'nucleus' = deep structure, 'retina', 'cochlea'
export const REGIONS = [
  { id: 'pfc', name: 'Prefrontal cortex', color: '#5aa9ff', share: 1300, kind: 'cortex', group: 'Cortex',
    desc: 'Planning, working memory, choosing goals and holding back impulses. B.U.D\'s "executive".' },
  { id: 'broca', name: "Broca's area", color: '#ff7ac8', share: 260, kind: 'cortex', group: 'Language',
    desc: 'Left frontal. Speech production. Sends to the face and voice part of the motor cortex.' },
  { id: 'motor', name: 'Motor cortex', color: '#ff9b54', share: 520, kind: 'cortex', group: 'Cortex',
    desc: 'Laid out as a body map: legs and trunk, arms and hands, neck, face, tongue and voice. Its deep layer 5 cells move B.U.D.' },
  { id: 'somato', name: 'Somatosensory cortex', color: '#ffd166', share: 520, kind: 'cortex', group: 'Cortex',
    desc: 'Touch and body sense, laid out as a body map. Lights up when B.U.D is touched.' },
  { id: 'parietal', name: 'Parietal cortex', color: '#c3e88d', share: 900, kind: 'cortex', group: 'Cortex',
    desc: 'Space, attention and where things are relative to the body ("where" pathway).' },
  { id: 'visual', name: 'Visual cortex', color: '#4fd6c4', share: 950, kind: 'cortex', group: 'Senses',
    desc: 'A map of what the eyes see, with stripes that take turns between the left and right eye (ocular dominance columns).' },
  { id: 'auditory', name: 'Auditory cortex', color: '#b28dff', share: 320, kind: 'cortex', group: 'Senses',
    desc: 'Laid out from low to high pitch (tonotopic), fed by the ears via the thalamus.' },
  { id: 'wernicke', name: "Wernicke's area", color: '#ff5d8f', share: 260, kind: 'cortex', group: 'Language',
    desc: 'Left posterior temporal. Links speech sounds to meaning. Connected to Broca\'s area by the arcuate fasciculus.' },
  { id: 'temporal', name: 'Temporal cortex', color: '#8ecae6', share: 700, kind: 'cortex', group: 'Cortex',
    desc: 'Recognizing objects, faces and sounds ("what" pathway); a hub for concepts.' },
  { id: 'insula', name: 'Insula', color: '#f4a261', share: 200, kind: 'cortex', group: 'Cortex',
    desc: 'Senses the inner body: hunger, heartbeat, comfort. Linked to feelings.' },
  { id: 'cingulate', name: 'Cingulate cortex', color: '#e9c46a', share: 300, kind: 'cortex', group: 'Cortex',
    desc: 'Detects conflict and errors, links emotion with action.' },
  { id: 'lgn', name: 'Thalamus: visual relay (LGN)', color: '#ffffff', share: 110, kind: 'nucleus', group: 'Thalamus',
    desc: 'Passes what the eyes see to the visual cortex, keeping each eye separate and the picture mapped.' },
  { id: 'mgn', name: 'Thalamus: hearing relay (MGN)', color: '#e6e6ff', share: 60, kind: 'nucleus', group: 'Thalamus',
    desc: 'Passes sound, sorted by pitch, to the auditory cortex.' },
  { id: 'vpl', name: 'Thalamus: touch relay (VPL)', color: '#fff2cc', share: 60, kind: 'nucleus', group: 'Thalamus',
    desc: 'Passes touch from each body part to the somatosensory cortex.' },
  { id: 'vl', name: 'Thalamus: movement relay (VL)', color: '#ffe0cc', share: 60, kind: 'nucleus', group: 'Thalamus',
    desc: 'Loops the basal ganglia and cerebellum back to the motor cortex.' },
  { id: 'md', name: 'Thalamus: thinking relay (MD/pulvinar)', color: '#dfe9ff', share: 80, kind: 'nucleus', group: 'Thalamus',
    desc: 'Links the prefrontal and association cortex; also part of the fast face-detection route.' },
  { id: 'hypothalamus', name: 'Hypothalamus', color: '#ff6b6b', share: 130, kind: 'nucleus', group: 'Deep',
    desc: 'Homeostasis: hunger, sleep and body clock. Controls the hormone system.' },
  { id: 'hippocampus', name: 'Hippocampus', color: '#06d6a0', share: 420, kind: 'nucleus', group: 'Deep',
    desc: 'Episodic memory and maps of places. Replays the day during sleep.' },
  { id: 'amygdala', name: 'Amygdala', color: '#ef476f', share: 160, kind: 'nucleus', group: 'Deep',
    desc: 'Detects what is important or scary, and tags memories with emotion.' },
  { id: 'basal', name: 'Basal ganglia', color: '#a0c4ff', share: 420, kind: 'nucleus', group: 'Deep',
    desc: 'Action selection and habits, driven by dopamine.' },
  { id: 'brainstem', name: 'Brainstem', color: '#ffbe0b', share: 420, kind: 'nucleus', group: 'Deep',
    desc: 'Wakefulness, breathing and newborn reflexes. Home of the dopamine, serotonin and norepinephrine cells.' },
  { id: 'cerebellum', name: 'Cerebellum', color: '#80ed99', share: 1400, kind: 'nucleus', group: 'Deep',
    desc: 'Coordination and timing. Predicts the results of movements.' },
  { id: 'retina', name: 'Eyes (retina)', color: '#9ef0ff', share: 0, kind: 'retina', group: 'Senses',
    desc: 'Two eyes. Every pixel has an ON cell (fires when it gets brighter) and an OFF cell (fires when it gets darker).' },
  { id: 'cochlea', name: 'Ears (cochlea)', color: '#d7b8ff', share: 0, kind: 'cochlea', group: 'Senses',
    desc: 'Two ears. Each splits sound into 32 frequency bands, low to high.' },
];
export const R = REGIONS.length; // 24
export const RI = Object.fromEntries(REGIONS.map((r, i) => [r.id, i]));
export const KIND = { cortex: 1, nucleus: 0, retina: 2, cochlea: 3 };

// ---- Cortical layers. Local index j: slot = j % 5, column = floor(j / 5) ----
// slots 0,1 = layer 2/3, 2 = layer 4, 3 = layer 5, 4 = layer 6
export const L23 = 1, L4 = 2, L5 = 4, L6 = 8, ALL = 15;
export const SLOT_LAYER = [L23, L23, L4, L5, L6];
export const MASK_SLOTS = Array.from({ length: 16 }, (_, m) => [0, 1, 2, 3, 4].filter(s => SLOT_LAYER[s] & m));
export const LAYER_SLOTS = { [L23]: [0, 1], [L4]: [2], [L5]: [3], [L6]: [4] };

export const COCHLEA_PER = 16; // hair-cell groups per band per ear
export const TOUCH_PARTS = 8;  // head, face/mouth, chest, back, left hand, right hand, left leg, right leg

// ---- Motor body map (motor cortex, layer 5). Opponent pairs. ----
// The motor cortex map coordinate u is split into these bands, medial to lateral like the
// real homunculus. Each band's v halves are the two opposing muscles.
export const MOTOR_CHANNELS = [
  ['crawl', 'forward', 'back'], ['turn', 'left', 'right'],
  ['armL', 'reach', 'pull in'], ['armR', 'reach', 'pull in'],
  ['handL', 'close', 'open'], ['handR', 'close', 'open'],
  ['headYaw', 'left', 'right'], ['headPitch', 'up', 'down'],
  ['jaw', 'open', 'close'], ['lips', 'round', 'spread'],
  ['tongueFB', 'front', 'back'], ['tongueH', 'raise', 'lower'],
  ['voice', 'on', 'off'], ['pitch', 'up', 'down'],
];
export const MC = MOTOR_CHANNELS.length; // 14 -> 28 pools
export const POOL_BASE = 32;              // pools are counted after the 32 region slots

// ---- Genetic wiring rules ----
// [from, to, fromLayers, toLayers, share, totalWeight, sigma, special]
// share: relative number of synapses on each target neuron in toLayers.
// totalWeight: summed drive from this pathway (negative = inhibitory projection).
// sigma: topographic spread in map units (small = precise map, 1 = diffuse).
// special: 'eye' (keep eye/ocular stripes), 'band' (tonotopic), 'parts' (body map), 'pool' (motor channel)
export const LOCAL = { cortex: { share: 0.62, exc: 0.95, inh: 0.5, sigmaE: 0.05, sigmaI: 0.025 },
                       nucleus: { share: 0.5, exc: 0.7, inh: 0.4, sigmaE: 0.08, sigmaI: 0.04 } };
// Within a cortical column, which layers excite which (canonical microcircuit)
export const LOCAL_LAYERS = { [L23]: L23 | L4, [L4]: L4 | L6, [L5]: L23 | L5, [L6]: L4 | L6 };

const CTX = ['pfc', 'broca', 'motor', 'somato', 'parietal', 'visual', 'auditory', 'wernicke', 'temporal', 'insula', 'cingulate'];
export const PATHWAYS = [
  // senses -> thalamus -> layer 4 (precise maps)
  ['retina', 'lgn', ALL, ALL, 3, 0.55, 0.012, 'eye'],
  ['lgn', 'visual', ALL, L4 | L6, 3, 0.5, 0.02, 'eye'],
  ['cochlea', 'mgn', ALL, ALL, 3, 0.6, 0.02, 'band'],
  ['mgn', 'auditory', ALL, L4 | L6, 3, 0.5, 0.03, 'band'],
  ['vpl', 'somato', ALL, L4 | L6, 3, 0.5, 0.03, 'parts'],
  ['vl', 'motor', ALL, L4 | L23, 2, 0.3, 0.05],
  ['md', 'pfc', ALL, L4 | L23, 2, 0.3, 0.2],
  ['md', 'amygdala', ALL, ALL, 1, 0.12, 1], // pulvinar: fast face route
  // corticothalamic feedback (layer 6 -> its relay)
  ['visual', 'lgn', L6, ALL, 2, 0.15, 0.03, 'eye'],
  ['auditory', 'mgn', L6, ALL, 1, 0.12, 0.04],
  ['somato', 'vpl', L6, ALL, 1, 0.12, 0.04],
  ['pfc', 'md', L6, ALL, 1, 0.12, 0.3],
  // feedforward cortex: layer 2/3 -> layer 4 of the next area (coarse maps)
  ['visual', 'temporal', L23, L4, 2, 0.22, 0.2], ['visual', 'parietal', L23, L4, 2, 0.22, 0.2],
  ['auditory', 'wernicke', L23, L4, 2, 0.24, 0.15], ['auditory', 'temporal', L23, L4, 1, 0.12, 0.25],
  ['somato', 'parietal', L23, L4, 1, 0.14, 0.25], ['somato', 'insula', L23, L4, 1, 0.12, 0.4],
  ['somato', 'motor', L23, L23 | L5, 1, 0.12, 0.08], // touch -> same body part's muscles
  ['parietal', 'pfc', L23, L4, 1, 0.14, 0.4], ['temporal', 'pfc', L23, L4, 1, 0.12, 0.4],
  ['wernicke', 'broca', L23, L4 | L23, 2, 0.22, 0.2], // arcuate fasciculus
  ['broca', 'motor', L23, L23 | L5, 2, 0.2, 0.1, 'pool'], // to face, tongue and voice bands
  ['pfc', 'motor', L23, L23, 1, 0.12, 0.4], ['pfc', 'broca', L23, L23, 1, 0.1, 0.4],
  ['parietal', 'motor', L23, L23, 1, 0.12, 0.3],
  ['insula', 'cingulate', L23, L4, 1, 0.12, 0.5], ['cingulate', 'pfc', L23, L23, 1, 0.12, 0.5],
  // feedback cortex: higher -> lower, into layers 2/3 and 6 (predictions)
  ['temporal', 'visual', L23 | L5, L23 | L6, 1, 0.1, 0.3], ['parietal', 'visual', L23 | L5, L23 | L6, 1, 0.08, 0.3],
  ['wernicke', 'auditory', L23 | L5, L23 | L6, 1, 0.1, 0.3], ['pfc', 'parietal', L23 | L5, L23, 1, 0.08, 0.5],
  ['pfc', 'temporal', L23 | L5, L23, 1, 0.08, 0.5], ['motor', 'somato', L23, L23, 1, 0.1, 0.1],
  // memory and emotion
  ['temporal', 'hippocampus', L23 | L5, ALL, 2, 0.2, 1], ['parietal', 'hippocampus', L23 | L5, ALL, 1, 0.12, 1],
  ['pfc', 'hippocampus', L5, ALL, 1, 0.08, 1], ['hippocampus', 'pfc', ALL, L23 | L5, 1, 0.12, 1],
  ['hippocampus', 'temporal', ALL, L23 | L5, 1, 0.1, 1],
  ['auditory', 'amygdala', L5, ALL, 1, 0.12, 1], ['temporal', 'amygdala', L5, ALL, 1, 0.12, 1],
  ['amygdala', 'hypothalamus', ALL, ALL, 2, 0.18, 1], ['amygdala', 'brainstem', ALL, ALL, 1, 0.12, 1],
  ['amygdala', 'pfc', ALL, L23, 1, 0.08, 1], ['amygdala', 'hippocampus', ALL, ALL, 1, 0.08, 1],
  ['hypothalamus', 'brainstem', ALL, ALL, 2, 0.14, 1], ['hypothalamus', 'insula', ALL, L4, 1, 0.12, 1],
  ['brainstem', 'md', ALL, ALL, 1, 0.1, 1], ['brainstem', 'lgn', ALL, ALL, 1, 0.06, 1],
  // action loops: cortex layer 5 -> basal ganglia -> thalamus (inhibitory) -> cortex
  ['motor', 'basal', L5, ALL, 2, 0.14, 0.15], ['pfc', 'basal', L5, ALL, 2, 0.12, 0.4],
  ['basal', 'vl', ALL, ALL, 2, -0.2, 0.15], ['basal', 'md', ALL, ALL, 1, -0.12, 0.4],
  ['motor', 'cerebellum', L5, ALL, 2, 0.14, 0.1], ['somato', 'cerebellum', L5, ALL, 1, 0.1, 0.1],
  ['cerebellum', 'vl', ALL, ALL, 2, 0.16, 0.1],
  ['motor', 'brainstem', L5, ALL, 1, 0.1, 0.2],
];

// ---- size plan ----
export function planCounts(total, eyeRes) {
  const brainShare = REGIONS.reduce((a, r) => a + r.share, 0);
  const retina = 2 * eyeRes * eyeRes * 2, cochlea = 2 * 32 * COCHLEA_PER;
  const rest = Math.max(brainShare * 5, total - retina - cochlea);
  const counts = REGIONS.map(r => {
    if (r.kind === 'retina') return retina;
    if (r.kind === 'cochlea') return cochlea;
    let n = Math.max(40, Math.round(r.share / brainShare * rest));
    if (r.kind === 'cortex') n = Math.ceil(n / 5) * 5;
    return n;
  });
  const start = new Uint32Array(R + 1);
  for (let i = 0; i < R; i++) start[i + 1] = start[i] + counts[i];
  // map grid side for each region (columns for cortex)
  const grid = counts.map((n, r) => {
    const k = REGIONS[r].kind;
    if (k === 'retina') return eyeRes;
    if (k === 'cochlea') return 32;
    const cols = k === 'cortex' ? n / 5 : n;
    return Math.max(1, Math.ceil(Math.sqrt(cols)));
  });
  return { counts, start, grid, N: start[R], eyeRes };
}

// ---- maps: local index <-> map coordinate (u, v in 0..1) ----
// Retina: j = eye*2P + type*P + y*res + x. LGN: j = col*2 + eye.
export function mapOf(plan, r, j, out) {
  const k = REGIONS[r].kind, g = plan.grid[r];
  if (k === 'retina') {
    const res = plan.eyeRes, P = res * res, eye = (j / (2 * P)) | 0, px = j % P;
    out.u = ((px % res) + 0.5) / res; out.v = (((px / res) | 0) + 0.5) / res; out.eye = eye; out.layer = ALL;
    out.type = ((j / P) | 0) % 2; return out;
  }
  if (k === 'cochlea') {
    const ear = (j / (32 * COCHLEA_PER)) | 0, band = ((j / COCHLEA_PER) | 0) % 32;
    out.u = (band + 0.5) / 32; out.v = ((j % COCHLEA_PER) + 0.5) / COCHLEA_PER; out.eye = ear; out.layer = ALL; return out;
  }
  let col = j, layer = ALL, eye = 0;
  if (k === 'cortex') { layer = SLOT_LAYER[j % 5]; col = (j / 5) | 0; }
  if (REGIONS[r].id === 'lgn') { eye = j % 2; col = j >> 1; }
  const gg = REGIONS[r].id === 'lgn' ? Math.max(1, Math.ceil(Math.sqrt(plan.counts[r] / 2))) : g;
  out.u = ((col % gg) + 0.5) / gg; out.v = (((col / gg) | 0) + 0.5) / gg; out.layer = layer; out.eye = eye;
  if (REGIONS[r].id === 'visual') out.eye = Math.floor(out.u * 24) % 2; // ocular dominance stripes
  return out;
}

const GN = 8192, GTAB = new Float32Array(GN * 2);
for (let i = 0; i < GN; i++) { const a = Math.sqrt(-2 * Math.log(1 - (i + 0.5) / GN)), t = Math.random() * 6.2831853; GTAB[i * 2] = a * Math.cos(t); GTAB[i * 2 + 1] = a * Math.sin(t); }
// pick a neuron of region r near (u, v) with a layer in layerMask. rnd() -> [0,1)
export function pickNear(plan, r, u, v, sigma, layerMask, eye, rnd) {
  const k = REGIONS[r].kind, n = plan.counts[r];
  if (sigma >= 1) { u = rnd(); v = rnd(); }
  else {
    // gaussian offset from a table, reflect at edges
    const gi = ((rnd() * GN) | 0) * 2;
    u += GTAB[gi] * sigma; v += GTAB[gi + 1] * sigma;
    u = u < 0 ? -u : u > 1 ? 2 - u : u; v = v < 0 ? -v : v > 1 ? 2 - v : v;
    u = Math.min(0.9999, Math.max(0, u)); v = Math.min(0.9999, Math.max(0, v));
  }
  if (k === 'retina') {
    const res = plan.eyeRes, P = res * res, e = eye ?? ((rnd() * 2) | 0), type = (rnd() * 2) | 0;
    return e * 2 * P + type * P + ((v * res) | 0) * res + ((u * res) | 0);
  }
  if (k === 'cochlea') {
    const ear = (rnd() * 2) | 0, band = (u * 32) | 0;
    return ear * 32 * COCHLEA_PER + band * COCHLEA_PER + ((rnd() * COCHLEA_PER) | 0);
  }
  if (REGIONS[r].id === 'lgn') {
    const cols = Math.max(1, n >> 1), gg = Math.max(1, Math.ceil(Math.sqrt(cols)));
    let col = ((v * gg) | 0) * gg + ((u * gg) | 0); if (col >= cols) col = (rnd() * cols) | 0;
    return col * 2 + (eye ?? ((rnd() * 2) | 0));
  }
  const g = plan.grid[r];
  if (k === 'cortex') {
    const cols = n / 5;
    let col = ((v * g) | 0) * g + ((u * g) | 0); if (col >= cols) col = (rnd() * cols) | 0;
    // choose a layer allowed by the mask
    const opts = MASK_SLOTS[layerMask];
    return col * 5 + opts[(rnd() * opts.length) | 0];
  }
  let col = ((v * g) | 0) * g + ((u * g) | 0); if (col >= n) col = (rnd() * n) | 0;
  return col;
}

// motor pool of a motor-cortex neuron (layer 5 only), or -1
export function motorPool(u, v) { return Math.min(MC - 1, (u * MC) | 0) * 2 + (v < 0.5 ? 0 : 1); }
// body part for touch / somatosensory map
export function bodyPart(u) { return Math.min(TOUCH_PARTS - 1, (u * TOUCH_PARTS) | 0); }

// interneurons: 20%, fixed per neuron (same hash in JS and WGSL)
export function hash32(x) {
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d); x = Math.imul(x ^ (x >>> 15), 0x846ca68b); return (x ^ (x >>> 16)) >>> 0;
}
export const isInh = (n) => hash32(n ^ 0x5bd1e995) % 100 < 20;

// ---------------- positions (viewer only) ----------------
export const HEMI = { cx: 2.75, cy: 0.6, rx: 2.95, ryUp: 4.3, ryDown: 3.1, rz: 7.2 };
function hemiRadius(x, y, z, side) {
  const dx = (x - side * HEMI.cx) / HEMI.rx, dy = (y - HEMI.cy) / (y > HEMI.cy ? HEMI.ryUp : HEMI.ryDown), dz = z / (HEMI.rz * (z > 0 ? 1 : 0.97));
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}
const rnd = (a, b) => a + Math.random() * (b - a);
function cortexLobe(x, y, z) {
  const ax = Math.abs(x), lateral = ax > 3.6;
  if (z < -5.0) return 'visual';
  if (x > 3.7 && z > -4.2 && z < -1.6 && y > -1.9 && y < 0.7) return 'wernicke';
  if (lateral && z > -1.6 && z < 1.0 && y > -1.6 && y < 0.2) return 'auditory';
  if (x > 3.9 && z > 2.0 && z < 4.3 && y > -1.0 && y < 1.3) return 'broca';
  if (ax > 3.5 && ax < 4.1 && y > -1.3 && y < 0.7 && z > -0.8 && z < 2.2) return 'insula';
  if (y < -0.5 && z < 3.4 && ax > 1.8) return 'temporal';
  if (ax < 1.1 && y > 0.8 && y < 3.0 && z > -3.5 && z < 4) return 'cingulate';
  if (z > 2.0) return 'pfc';
  if (z > 0.5 && y > 0.3) return 'motor';
  if (z > -1.2 && y > 0.3) return 'somato';
  if (z > -5.0) return 'parietal';
  return null;
}
function ell(c, r) {
  for (;;) { const u = [rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)]; if (u[0] ** 2 + u[1] ** 2 + u[2] ** 2 <= 1) return [c[0] + u[0] * r[0], c[1] + u[1] * r[1], c[2] + u[2] * r[2]]; }
}
function cortexPoint(id) {
  if (id === 'insula') { const s = Math.random() < 0.5 ? -1 : 1; return ell([s * 3.75, -0.3, 0.7], [0.3, 1.0, 1.5]); }
  for (let t = 0; t < 400000; t++) {
    const side = Math.random() < 0.5 ? -1 : 1;
    const x = rnd(0, HEMI.rx * 2) * side, y = rnd(-HEMI.ryDown + HEMI.cy, HEMI.ryUp + HEMI.cy), z = rnd(-HEMI.rz, HEMI.rz);
    const r = hemiRadius(x, y, z, side), ax = Math.abs(x), medial = ax < 1.1;
    if (r > 1 || ax < 0.18) continue;
    if (!(r > 0.86 || (medial && r > 0.4 && ax > 0.2))) continue;
    if (y < -1.8 && z < -2.5) continue;
    let lobe = cortexLobe(x, y, z);
    if (lobe === 'insula') lobe = null;
    if (lobe !== id) continue;
    if (lobe === 'cingulate' && !medial) continue;
    if (medial && lobe !== 'cingulate' && r < 0.86) continue;
    return [x, y, z];
  }
  return [0, 0, 0];
}
// Position for neuron j of region r (map-aware for sensory parts)
export function positionOf(plan, r, j) {
  const id = REGIONS[r].id, s = Math.random() < 0.5 ? -1 : 1, m = mapOf(plan, r, j, {});
  switch (id) {
    case 'retina': {
      const e = m.eye ? -1 : 1, u = (m.u - 0.5) * 1.6, v = (m.v - 0.5) * 1.6;
      const zc = -Math.sqrt(Math.max(0, 1 - (u * 0.6) ** 2 - (v * 0.6) ** 2));
      return [e * 3.1 - u * 0.9, -1.0 - v * 0.9, 8.4 + zc * 0.7 - m.type * 0.12];
    }
    case 'cochlea': {
      const e = m.eye ? -1 : 1, band = m.u * 32, a = band * 0.55 + m.v * 0.3, rr = 0.6 - band * 0.014;
      return [e * (6.3 + band * 0.008), -1.4 + Math.sin(a) * rr, -0.4 + Math.cos(a) * rr];
    }
    case 'lgn': return ell([s * 1.05, -0.05, -1.35], [0.25, 0.25, 0.3]);
    case 'mgn': return ell([s * 0.85, -0.25, -1.5], [0.2, 0.2, 0.25]);
    case 'vpl': return ell([s * 1.0, 0.15, -0.6], [0.25, 0.3, 0.35]);
    case 'vl': return ell([s * 0.95, 0.25, 0.05], [0.25, 0.3, 0.3]);
    case 'md': return ell([s * 0.4, 0.2, -0.6], [0.25, 0.4, 0.8]);
    case 'hypothalamus': return ell([0, -0.95, 0.7], [0.45, 0.35, 0.55]);
    case 'amygdala': return ell([s * 2.4, -1.8, 1.5], [0.45, 0.45, 0.5]);
    case 'basal': return ell([s * 1.9, 0.3, 1.0], [0.65, 0.9, 1.6]);
    case 'hippocampus': { const t = Math.random(), q = ell([0, 0, 0], [0.35, 0.3, 0.35]); return [s * (2.5 - 0.9 * t) + q[0], -1.7 + 1.9 * t * t + q[1], 0.9 - 4.0 * t + q[2]]; }
    case 'brainstem': { const t = Math.random(), rad = 0.8 - 0.25 * t, a = Math.random() * 6.283, rr = Math.sqrt(Math.random()) * rad; return [Math.cos(a) * rr, -0.9 - 5.0 * t, -0.6 - 1.4 * t + Math.sin(a) * rr * 0.8]; }
    case 'cerebellum': for (;;) { const p = ell([0, -3.3, -5.1], [4.0, 1.8, 2.3]); if (Math.abs(p[0]) < 0.5 && p[2] > -4.5) continue; if (Math.random() < (Math.sin(p[1] * 7 + p[2] * 3) * 0.5 + 0.5) * 0.6) continue; return p; }
  }
  return cortexPoint(id);
}
