// B.U.D's body chemistry: a small physiological model (no learning).
// Time is in simulated hours. Each hormone relaxes toward a target set by
// the circadian clock, light, food, sleep, stress and social contact.
// Levels are normalized 0..1 (1 = high end of a healthy range).

export const HORMONES = [
  { key: 'melatonin', name: 'Melatonin', group: 'Sleep & clock', color: '#8f9cff', gland: 'Pineal gland',
    desc: 'Rises in darkness at night and makes B.U.D sleepy. Light, especially bright light, suppresses it.' },
  { key: 'adenosine', name: 'Adenosine', group: 'Sleep & clock', color: '#b2a6d9', gland: 'Brain (neuromodulator)',
    desc: 'Sleep pressure. Builds up while awake and clears during sleep.' },
  { key: 'growth', name: 'Growth hormone', group: 'Sleep & clock', color: '#9fe3c1', gland: 'Pituitary gland',
    desc: 'Released in pulses during deep sleep. Drives growth and repair.' },
  { key: 'cortisol', name: 'Cortisol', group: 'Stress & alertness', color: '#ffb05c', gland: 'Adrenal glands',
    desc: 'Peaks just after waking, falls through the day. Rises with stress, hunger or a scare.' },
  { key: 'adrenaline', name: 'Adrenaline', group: 'Stress & alertness', color: '#ff6b6b', gland: 'Adrenal glands',
    desc: 'Fast "fight or flight" spike from sudden loud sounds or impacts. Fades in minutes.' },
  { key: 'norepinephrine', name: 'Norepinephrine', group: 'Stress & alertness', color: '#ff8fa3', gland: 'Locus coeruleus (brainstem)',
    desc: 'Alertness and surprise. High when something new or unexpected happens.' },
  { key: 'dopamine', name: 'Dopamine', group: 'Mood & motivation', color: '#ffd84d', gland: 'VTA / substantia nigra',
    desc: 'Novelty and reward signal. Will carry reward-prediction errors once B.U.D learns.' },
  { key: 'serotonin', name: 'Serotonin', group: 'Mood & motivation', color: '#7fd8ff', gland: 'Raphe nuclei (brainstem)',
    desc: 'Calm, stable mood and patience. Made from tryptophan in food; the raphe neurons are more active when awake and in daylight. Long stress lowers it.' },
  { key: 'oxytocin', name: 'Oxytocin', group: 'Mood & motivation', color: '#ff9fd2', gland: 'Hypothalamus / pituitary',
    desc: 'Social bonding. Gentle touch excites special skin nerves (C-tactile fibers); the hypothalamus answers by releasing oxytocin over a few minutes. Repeated pats have less effect.' },
  { key: 'endorphins', name: 'Endorphins', group: 'Mood & motivation', color: '#c7a0ff', gland: 'Pituitary / brain',
    desc: 'Natural painkillers and comfort. Rise after bumps, cuddles and play.' },
  { key: 'ghrelin', name: 'Ghrelin', group: 'Hunger & energy', color: '#ffa07a', gland: 'Stomach',
    desc: 'Hunger signal. Climbs as time passes since the last feed.' },
  { key: 'leptin', name: 'Leptin', group: 'Hunger & energy', color: '#9ccf7a', gland: 'Fat tissue',
    desc: 'Fullness and long-term energy reserves.' },
  { key: 'insulin', name: 'Insulin', group: 'Hunger & energy', color: '#6fd1b5', gland: 'Pancreas',
    desc: 'Rises as glucose from the stomach reaches the blood, and moves it into cells.' },
];

export function createBody() {
  const B = {
    hours: 8.0, // clock time: follows the real local clock
    day: 1,
    speed: 1,   // always real time
    asleep: false,
    glucose: 0.6, energy: 0.8, lastMeal: 0, // hours since last meal
    stress: 0, social: 0, novelty: 0, pain: 0,
    light: 1, loudness: 0,
    h: {}, history: {},
  };
  const init = { melatonin: 0.05, adenosine: 0.1, growth: 0.1, cortisol: 0.75, adrenaline: 0.05, norepinephrine: 0.3, dopamine: 0.45,
    serotonin: 0.6, oxytocin: 0.3, endorphins: 0.2, ghrelin: 0.3, leptin: 0.6, insulin: 0.2 };
  for (const H of HORMONES) { B.h[H.key] = init[H.key]; B.history[H.key] = new Float32Array(120); }
  const vit = ['glucose', 'energy'];
  for (const v of vit) B.history[v] = new Float32Array(120);
  let histT = 0;

  const clamp = (x) => Math.max(0, Math.min(1, x));
  // relax value toward target with time constant tau (hours)
  const relax = (v, target, tau, dtH) => v + (target - v) * (1 - Math.exp(-dtH / tau));

  // ---- Senses -> body. Events never set a hormone directly. ----
  // They create nerve signals (touch, pain, taste, alarm) or put food in the
  // stomach. Glands then respond to those signals over time, as in a real body.
  B.sig = { ct: 0, pain: 0, alarm: 0, taste: 0, hab: 0 }; // ct = C-tactile (gentle, social touch) afferents
  B.stomach = 0; B.tryptophan = 0.5;
  // gentle touch (pat, stroke). Repeated touch habituates; a hard bump is felt as pain instead.
  B.touch = (s) => {
    if (s > 0.6) { B.sig.pain = clamp(B.sig.pain + 0.5 * s); B.sig.alarm = clamp(B.sig.alarm + 0.3 * s); return; }
    B.sig.ct = clamp(B.sig.ct + s * 0.5 * (1 - B.sig.hab));
    B.sig.hab = clamp(B.sig.hab + 0.12 * s);
  };
  // a cuddle = several seconds of gentle, warm contact
  B.cuddleT = 0;
  B.cuddle = () => { B.cuddleT = 6; };
  // sudden loud sound or impact -> brainstem startle reflex
  B.startle = (s) => { B.sig.alarm = clamp(B.sig.alarm + 0.7 * s); if (B.asleep && s > 0.35) B.wake('startled'); };
  // a bottle: milk goes into the stomach and is absorbed gradually; sweet taste is a brief reward signal
  B.feed = () => { B.stomach = clamp(B.stomach + 0.45); B.sig.taste = 1; B.lastMeal = 0; };
  B.newThing = (s) => { B.novelty = clamp(B.novelty + s); };
  // seeing a face / hearing a voice: a small social signal (eye contact raises oxytocin a little)
  B.socialCue = (s) => { B.sig.ct = clamp(B.sig.ct + 0.04 * s); };
  B.wake = (why) => { B.asleep = false; B.wakeReason = why; };

  B.step = (dtReal) => {
    const dtH = dtReal / 3600;
    const now = new Date();
    const hrs = now.getHours() + now.getMinutes() / 60 + now.getSeconds() / 3600;
    if (hrs < B.hours - 12) B.day++;
    B.hours = hrs;
    const t = B.hours, h = B.h;

    // Circadian drive (process C): ~1 at 4am (sleepiest), ~0 mid-afternoon
    const circ = 0.5 + 0.5 * Math.cos(((t - 4) / 24) * Math.PI * 2);
    const night = clamp((circ - 0.45) * 2.2);
    const light = B.light;

    // Sleep pressure (process S)
    h.adenosine = B.asleep ? relax(h.adenosine, 0, 2.5, dtH) : relax(h.adenosine, 1, 16, dtH);

    // Melatonin: night-time, suppressed by light
    h.melatonin = relax(h.melatonin, clamp(night * (1 - 0.92 * light) * 1.05), 0.7, dtH);

    // Sleep/wake switch (two-process model with hysteresis)
    const sleepDrive = h.adenosine * 0.65 + h.melatonin * 0.55 - h.adrenaline * 0.8 - h.cortisol * 0.15 - B.loudness * 0.6;
    if (!B.asleep && sleepDrive > 0.62) { B.asleep = true; B.wakeReason = null; }
    else if (B.asleep && sleepDrive < 0.2) B.wake('rested');

    // Cortisol: morning peak (~8am) + stress + hunger
    const cortCirc = 0.15 + 0.6 * Math.max(0, Math.cos(((t - 8.5) / 24) * Math.PI * 2)) ** 2;
    h.cortisol = relax(h.cortisol, clamp(cortCirc + B.stress * 0.4 + h.ghrelin * 0.15 - h.oxytocin * 0.1), 0.8, dtH);

    // Nerve signals fade (time constants in sim hours; real time when speed = 1x)
    const sg = B.sig, dtS = dtReal; // some signals are neural and fade in real seconds
    if (B.cuddleT > 0) { B.cuddleT -= dtReal; B.touch(0.25 * dtReal); }
    sg.ct = sg.ct * Math.exp(-dtS / 4); sg.taste = sg.taste * Math.exp(-dtS / 6);
    sg.hab = sg.hab * Math.exp(-dtH / 0.05);      // touch habituation recovers over ~3 min
    sg.pain = sg.pain * Math.exp(-dtS / 3);
    sg.alarm = sg.alarm * Math.exp(-dtS / 2);
    // social touch accumulates into a slower "being cared for" signal in the hypothalamus
    B.social = relax(B.social, clamp(B.social + sg.ct * 0.6), 0.02, dtH);
    B.social = relax(B.social, 0, 0.25, dtH);
    B.pain = relax(clamp(Math.max(B.pain, sg.pain)), 0, 0.1, dtH);
    B.stress = clamp(B.stress + sg.alarm * 0.3 * dtH / 0.05 + sg.pain * 0.2 * dtH / 0.05);

    // Fast signals: locus coeruleus (neural, seconds) and adrenal medulla (seconds to minutes)
    h.adrenaline = relax(h.adrenaline, clamp(0.03 + B.stress * 0.15 + sg.alarm * 0.9 + sg.pain * 0.4), sg.alarm > h.adrenaline ? 0.004 : 0.05, dtH);
    h.norepinephrine = relax(h.norepinephrine, clamp((B.asleep ? 0.05 : 0.3) + B.novelty * 0.4 + sg.alarm * 0.7 + h.adrenaline * 0.2), 0.003, dtH);
    B.stress = relax(B.stress, 0, 0.4, dtH);
    B.novelty = relax(B.novelty, 0, 0.15, dtH);
    B.pain = relax(B.pain, 0, 0.1, dtH);

    // Mood & motivation
    // dopamine: fast bursts for sweet taste and novelty (VTA neurons), tonic level follows wakefulness
    h.dopamine = relax(h.dopamine, clamp((B.asleep ? 0.2 : 0.4) + B.novelty * 0.4 + sg.taste * 0.35 + B.social * 0.1 - h.ghrelin * 0.1), sg.taste > 0.3 ? 0.01 : 0.25, dtH);
    // serotonin (raphe nuclei): more active awake and in daylight, needs tryptophan from food,
    // suppressed by long-lasting cortisol. Touch does NOT raise it directly.
    h.serotonin = relax(h.serotonin, clamp(0.2 + light * 0.22 + (B.asleep ? 0 : 0.12) + B.tryptophan * 0.3 - h.cortisol * B.stress * 0.4), 3, dtH);
    // oxytocin (hypothalamus): released in response to the C-tactile touch signal and closeness
    h.oxytocin = relax(h.oxytocin, clamp(0.12 + B.social * 0.7), 0.08, dtH);
    // endorphins: pain relief, plus a little from sustained comfort
    h.endorphins = relax(h.endorphins, clamp(0.12 + B.pain * 0.6 + B.social * 0.15), 0.15, dtH);

    // Metabolism
    B.lastMeal += dtH;
    // gastric emptying (~1 h half-life): stomach -> blood glucose and tryptophan
    const absorbed = B.stomach * (1 - Math.exp(-dtH / 1.0));
    B.stomach -= absorbed;
    B.tryptophan = relax(clamp(B.tryptophan + absorbed * 0.6), 0.3, 8, dtH);
    B.glucose = clamp(B.glucose + absorbed * 0.8 - dtH * (B.asleep ? 0.03 : 0.06) * (0.5 + h.insulin));
    // ghrelin falls as the stomach stretches, then climbs as it empties
    h.ghrelin = relax(h.ghrelin, clamp(B.lastMeal / 5 - B.stomach * 1.6), B.stomach > 0.1 ? 0.15 : 0.5, dtH);
    h.insulin = relax(h.insulin, clamp(0.1 + Math.max(0, B.glucose - 0.5) * 1.2), 0.4, dtH);
    h.leptin = relax(h.leptin, clamp(0.3 + B.glucose * 0.5), 12, dtH);
    B.energy = clamp(relax(B.energy, clamp(B.glucose * 0.6 + (1 - h.adenosine) * 0.4), 0.5, dtH));

    // Growth hormone: pulses in deep sleep
    const gPulse = B.asleep ? 0.5 + 0.5 * Math.max(0, Math.sin(t * Math.PI * 2 / 1.5)) : 0.05;
    h.growth = relax(h.growth, gPulse, 0.3, dtH);

    for (const k in h) h[k] = clamp(h[k]);

    histT += dtReal;
    if (histT > 0.5) {
      histT = 0;
      for (const k in B.history) {
        const a = B.history[k]; a.copyWithin(0, 1); a[a.length - 1] = k in h ? h[k] : B[k];
      }
    }
  };

  // overall arousal used by the brain simulation: 0 deep sleep .. 1 highly alert
  B.arousal = () => {
    const h = B.h;
    const a = 0.35 + h.cortisol * 0.25 + h.norepinephrine * 0.35 + h.adrenaline * 0.3 - h.melatonin * 0.3 - h.adenosine * 0.15;
    return Math.max(0.05, Math.min(1, B.asleep ? a * 0.35 : a));
  };

  B.save = () => JSON.stringify({ hours: B.hours, day: B.day, h: B.h, glucose: B.glucose, stomach: B.stomach, tryptophan: B.tryptophan, lastMeal: B.lastMeal, asleep: B.asleep, speed: B.speed });
  B.load = (s) => { try { const o = JSON.parse(s); Object.assign(B, { hours: o.hours, day: o.day, glucose: o.glucose, lastMeal: o.lastMeal, asleep: o.asleep, speed: 1, stomach: o.stomach ?? 0, tryptophan: o.tryptophan ?? 0.5 }); Object.assign(B.h, o.h); } catch {} };

  return B;
}
