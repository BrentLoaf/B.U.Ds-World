// Newborn reflexes and innate biases (brainstem and subcortical). These are
// fixed, like the ones a baby is born with. Everything else is learned.
//  - Face preference (CONSPEC): a fast detector for "two dark spots above one",
//    which makes him look at faces and sends a signal to the amygdala and pulvinar.
//  - Orienting: turns toward sudden sounds.
//  - Crying when hungry, hurting or scared. Calms with comfort.
//  - Startle (Moro): arms fling out after a loud noise or a bump.
//  - Palmar grasp: closes his hand when something touches the palm.
// Motor commands are -1..1 per channel (see MOTOR_CHANNELS).
export function createReflexes(saved) {
  const S = Object.assign({ face: 0, faceX: 0.5, faceY: 0.5, cry: 0, cryPhase: 0, moro: 0, grasp: [0, 0], soundAz: 0, soundEl: 0, soundT: 0 }, saved || {});
  const G = 24, small = new Float32Array(G * G), integ = new Float32Array((G + 1) * (G + 1));

  function boxMean(x0, y0, w, h) {
    const W = G + 1;
    x0 = Math.max(0, Math.min(G, x0)); y0 = Math.max(0, Math.min(G, y0));
    const x1 = Math.max(0, Math.min(G, x0 + w)), y1 = Math.max(0, Math.min(G, y0 + h));
    const a = (x1 - x0) * (y1 - y0);
    if (a <= 0) return 0;
    return (integ[y1 * W + x1] - integ[y0 * W + x1] - integ[y1 * W + x0] + integ[y0 * W + x0]) / a;
  }

  // CONSPEC on one eye's image (row 0 = top)
  function see(img, res) {
    const f = res / G;
    for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) {
      let s = 0, n = 0;
      const y0 = Math.floor(y * f), y1 = Math.floor((y + 1) * f), x0 = Math.floor(x * f), x1 = Math.floor((x + 1) * f);
      for (let yy = y0; yy < y1; yy += 2) for (let xx = x0; xx < x1; xx += 2) { s += img[yy * res + xx]; n++; }
      small[y * G + x] = n ? s / n / 255 : 0;
    }
    const W = G + 1;
    for (let y = 0; y < G; y++) { let row = 0; for (let x = 0; x < G; x++) { row += small[y * G + x]; integ[(y + 1) * W + x + 1] = integ[y * W + x + 1] + row; } }
    let best = 0, bx = 0.5, by = 0.5;
    for (const w of [5, 7, 10, 14]) {
      const e = Math.max(1, Math.round(w * 0.22));
      for (let y = 0; y + w * 1.2 <= G; y++) for (let x = 0; x + w <= G; x++) {
        const h = Math.round(w * 1.2);
        const face = boxMean(x, y, w, h);
        if (face < 0.3) continue;
        const eyeY = y + Math.round(h * 0.3);
        const eL = boxMean(x + Math.round(w * 0.18), eyeY, e, e), eR = boxMean(x + w - Math.round(w * 0.18) - e, eyeY, e, e);
        const mouth = boxMean(x + Math.round(w * 0.5 - e), y + Math.round(h * 0.68), e * 2, e);
        const between = boxMean(x + Math.round(w * 0.5 - e / 2), eyeY, e, e);
        const dark = Math.max(eL, eR, mouth);
        const score = Math.min(between, face) - dark;
        if (score > best) { best = score; bx = (x + w / 2) / G; by = (y + h / 2) / G; }
      }
    }
    const strength = Math.max(0, Math.min(1, (best - 0.12) * 5));
    S.face = S.face * 0.6 + strength * 0.4;
    if (strength > 0.2) { S.faceX = bx; S.faceY = by; }
  }

  return {
    state: S,
    see,
    hear(az, el, loud) { if (loud > 0.12) { S.soundAz = az; S.soundEl = el; S.soundT = 1.5; } },
    startle(s) { if (s > 0.3) S.moro = 0.6; },
    palm(side) { S.grasp[side] = 2; },
    save() { return { ...S }; },
    // add reflexes on top of the cortex's commands
    apply(out, body, dt = 0.05) {
      const awake = !body.asleep, h = body.h;
      if (!awake) { S.cry = 0; return out; }
      // orienting: faces first, then sounds
      if (S.face > 0.25) {
        out.headYaw += -(S.faceX - 0.5) * 3 * S.face;
        out.headPitch += (0.5 - S.faceY) * 3 * S.face;
      } else if (S.soundT > 0) {
        S.soundT -= dt;
        out.headYaw += Math.max(-1, Math.min(1, S.soundAz * 1.5));
        out.headPitch += Math.max(-1, Math.min(1, S.soundEl * 1.5));
      }
      // crying: hunger, pain, fear. Comfort (oxytocin, endorphins) calms it.
      const need = Math.max(h.ghrelin - 0.65, body.pain * 1.2, h.adrenaline - 0.45, body.stress - 0.55) - h.oxytocin * 0.25 - h.endorphins * 0.15;
      S.cry = S.cry * 0.97 + (need > 0.1 ? Math.min(1, need * 3) : 0) * 0.03;
      if (S.cry > 0.25) {
        S.cryPhase = (S.cryPhase + dt) % 1.6;
        const on = S.cryPhase < 1.15;
        out.voice = on ? 0.6 + S.cry * 0.4 : -1;
        out.pitch = on ? 0.4 + 0.3 * Math.sin(S.cryPhase * 5) : 0;
        out.jaw = on ? 0.8 : 0.2; out.lips = -0.4; out.tongueFB = 0.1; out.tongueH = -0.6;
        out.armL += Math.sin(S.cryPhase * 9) * 0.5; out.armR += Math.cos(S.cryPhase * 9) * 0.5;
      }
      // startle
      if (S.moro > 0) { S.moro -= dt; out.armL = out.armR = S.moro > 0.3 ? 1 : -0.6; out.handL = out.handR = S.moro > 0.3 ? -1 : 0.5; }
      // grasp
      for (let s = 0; s < 2; s++) if (S.grasp[s] > 0) { S.grasp[s] -= dt; out[s ? 'handR' : 'handL'] = 1; }
      for (const k in out) out[k] = Math.max(-1, Math.min(1, out[k]));
      return out;
    },
  };
}
