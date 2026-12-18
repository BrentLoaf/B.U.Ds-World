# B.U.D — agreed plan (confirmed with changerlater, 2026-12-18)

## Architecture
- [ ] Windows .exe = launcher/host only. User still uses B.U.D in their browser (localhost).
- [ ] Brain + body chemistry (hormones, hunger, sleep) run in a SEPARATE process from the world
      (e.g. Node + dawn.node WebGPU, same WGSL shaders). World (browser room) talks to it over WebSocket.
      World can crash/reload/be rebuilt without touching the brain.
- [ ] Tiny stable core holds brain state in memory; everything else is a hot-swappable module.
- [ ] Brain/eye size: no UI controls. Auto max = half of the GPU's VRAM (exe detects VRAM). Eyes at max res.
- [ ] Learning ALWAYS on, speech ALWAYS on (he speaks when he wants). No toggles for either.
- [ ] Mute button (speaker output only).
- [ ] Pause button (freezes brain + world).
- [ ] Emergency shutdown: back up brain, then stop everything.
- [ ] Backup every hour. NEVER more than ONE backup: write temp file, verify, then atomically replace.
      Also refresh the backup before installing any update.
- [ ] Desktop notifications (from the exe, native Windows toasts) when he falls asleep / wakes up.
- [ ] When browser window closes: exe shows native popup: Pause / Keep running / Shut down.
      No answer in ~1 min -> he goes to sleep until the world reconnects.

## Updates (no shutdown ever)
- [ ] GitHub repo (user creating it; will add GitHub token in space API keys, tell me the repo name).
- [ ] Each update = a GitHub release, signed with a project key; exe verifies signature.
- [ ] Exe checks every few minutes; room shows "Update ready: ... Install?"; nothing installs without a click.
- [ ] World update = page reload, brain keeps running. Brain update = hot-swap code, weights stay in GPU memory
      (~1 s freeze at most). Core update (rare) = handover to new core process, few seconds, no shutdown.
- [ ] Must be as easy as possible for the user: one click.

## World
- [ ] Real time: day/night follows the user's real clock. Remove the time-speed buttons.
- [ ] Click into window = pointer lock (mouse look). Esc releases.
- [ ] User can walk around (WASD / joystick — exists; make sure it's obvious).
- [ ] User can pick up B.U.D and put him anywhere (bed, playmat, etc.). He's a physics body.
- [ ] B.U.D can move (crawl/roll/turn/reach) on his own, driven by his brain's motor output
      (random flailing at first = motor babbling).
- [ ] TV: paste a YouTube link -> exe downloads/streams it with yt-dlp -> plays as a normal video texture.
      He SEES and HEARS everything on the TV (also files, screen share, camera). No "only me" mode.
      (YouTube's rules don't allow downloading; user accepted the yt-dlp approach.)

## Brain wiring ("growing up") — explained to user, awaiting yes
- Genetic-style rules: topographic maps (retinotopic, tonotopic, somatotopic), 6-layer cortex columns,
  excitatory + inhibitory cell types, canonical microcircuit, anatomical long-range pathways.
- Prenatal phase: spontaneous retinal waves + cochlear bursts with learning on, to pre-tune before "birth".
- Overproduce synapses, prune unused ones over time.
- Innate biases: face preference, voice preference, newborn reflexes (brainstem).

## Learning (AFTER we finish confirming everything)
- Always on. Local plasticity (STDP / three-factor with dopamine), predictive coding, hippocampal replay in sleep, etc.
  See bud-research/report.html for the design.

## Already done (v0, in Bash preview)
- Room, toys, physics, TV (channels/file/screen/camera), voice tract, 13 hormones (now nerve/gland driven,
  no direct hormone edits), CPU 10k brain + GPU brain (up to ~8M neurons/1B synapses), stereo eyes up to 256².

## Confirmed 2026-12-18 (round 2)
- Growing-up wiring: YES.
- Overproduce + prune: YES.
- Innate biases: YES, plus give the USER a face/avatar in the world that B.U.D can look at.
- Prenatal practice: user asked how long -> answered ~30-60 min fast-forward on their GPU (he's "asleep, before birth").
- Updates via GitHub: YES (repo created; waiting on token in space API keys + repo name).
- User pasted a GitHub PAT in public chat -> told them to revoke it; NOT using it. Waiting for a new key in space API keys + repo name.
- Face: default to drawn avatar face (blinks, looks, mouth moves with talking); webcam option later.
- After all changes: write a guide for the user on how THEY make updates to his world.

## Round 3 (key + repo)
- Repo: BrentLoaf/B.U.Ds-World (private, empty). Key works but reaches ALL 13 repos -> asked user to restrict to this repo. Only ever touch B.U.Ds-World.
- Private repo -> exe needs read token, or make public. Asked.
- Dropped custom signing (told user): GitHub account access is the trust boundary.
- Test GPU here: lavapipe at /tmp/lvp (VK_ICD_FILENAMES=/tmp/lvp/x/usr/share/vulkan/icd.d/lvp_icd.json), node 'webgpu' (dawn.node) works.

## Build layout (repo root = ~/bud)
- world/  : Vite browser app (room, physics, avatar, senses capture, viewer). Talks to core over WS /ws.
- core/   : Node host (stable): http+ws server, GPU device, owns buffers ("store"), backup (single file, tmp+rename),
            notifications (PowerShell toast), close popup (PowerShell WinForms), updates (GitHub releases), yt-dlp, VRAM detect.
- brain/  : hot-swappable engine (wiring gen, step, plasticity, prenatal, motor readout, reflexes, body chemistry).
- launcher/: BUD.exe (Node SEA) -> spawns runtime/node.exe core/main.mjs hidden, opens browser.
- .github/workflows/release.yml : build Windows zip on windows runner, publish release.

## Status (Dec 18)
- Done: separate core (brain + body) with WebSocket link, VRAM auto-size, pause/mute/shut down,
  single atomic backup (hourly, birth, before updates, on shutdown), restore tested,
  one-click updates (hot-swap brain, reload world, core handover), yt-dlp TV, close-window popup,
  sleep/wake notifications, real clock, pointer lock, pick up/put down, motor-driven body + voice,
  caregiver avatar face, BUD.exe + GitHub Actions release with a Windows smoke test (v0.2.1).
- Next: "growing up" wiring review + prenatal timing on real hardware, then learning.

## Learning, engine v3 (Dec 18)
- Synapses store [half weight, half eligibility]. Old brains are upgraded once on the GPU (C.wfmt = 2).
- Spike-timing learning (hebb) per area, scaled by attention (acetylcholine-like: novelty and surprise).
- Dopamine learning (rl): reward prediction error M = reward - expected; eligible synapses move with M.
  Reward = body wellbeing change + faces/voices/touch + curiosity (sensory surprise, novelty).
- Slow (NMDA-like) input share per area -> persistent activity (working memory), strongest in PFC.
- Hippocampus learns ~6x faster awake; in sleep it learns little and fires sharp-wave ripples
  (bursts every ~1.5 s) so cortex relearns the day's patterns (replay / consolidation).
- Not yet: explicit global-workspace ignition, cerebellar error learning, explicit predictive coding,
  self-model. These are next.
