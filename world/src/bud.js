import * as THREE from 'three';
import * as CANNON from 'cannon-es';

// B.U.D's body in the room. His brain (in the core) moves it through motor commands;
// breathing and blinking are automatic.
export function buildBud(scene, world, mats) {
  const root = new THREE.Group();
  root.position.set(0.55, 0, -0.55);
  root.rotation.y = 0.25;
  scene.add(root);

  const skin = new THREE.MeshStandardMaterial({ color: 0xf4efe6, roughness: 0.55 });
  const accent = new THREE.MeshStandardMaterial({ color: 0x8fd6c2, roughness: 0.5 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x1b1f2e, roughness: 0.25 });
  const leafMat = new THREE.MeshStandardMaterial({ color: 0x6cc76a, roughness: 0.6, side: THREE.DoubleSide });

  const torso = new THREE.Group(); root.add(torso);
  const belly = new THREE.Mesh(new THREE.SphereGeometry(0.16, 32, 24), skin);
  belly.scale.set(1, 1.08, 0.92); belly.position.y = 0.2; torso.add(belly);
  const bib = new THREE.Mesh(new THREE.SphereGeometry(0.161, 32, 24, Math.PI / 2 - 0.9, 1.8, 0.9, 1.1), accent);
  bib.scale.copy(belly.scale); bib.position.copy(belly.position); torso.add(bib);

  // legs (sitting, pointing forward)
  for (const s of [-1, 1]) {
    const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.055, 0.12, 8, 16), skin);
    leg.rotation.x = Math.PI / 2; leg.position.set(s * 0.08, 0.06, 0.1); torso.add(leg);
    const foot = new THREE.Mesh(new THREE.SphereGeometry(0.06, 16, 12), accent);
    foot.scale.set(1, 0.9, 0.8); foot.position.set(s * 0.085, 0.07, 0.2); torso.add(foot);
  }
  // arms
  const arms = [], hands = [];
  for (const s of [-1, 1]) {
    const pivot = new THREE.Group(); pivot.position.set(s * 0.15, 0.27, 0); torso.add(pivot);
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.042, 0.11, 8, 16), skin);
    arm.position.set(s * 0.02, -0.08, 0.02); arm.rotation.z = s * 0.35; pivot.add(arm);
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.045, 16, 12), accent); hand.position.set(s * 0.05, -0.16, 0.04); pivot.add(hand);
    arms.push(pivot); hands.push(hand);
  }

  // head
  const neck = new THREE.Group(); neck.position.y = 0.36; root.add(neck);
  const head = new THREE.Group(); head.position.y = 0.15; neck.add(head);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.17, 40, 30), skin);
  skull.scale.set(1.08, 0.96, 1); head.add(skull);
  const face = new THREE.Mesh(new THREE.SphereGeometry(0.171, 40, 30, Math.PI / 2 - 1.05, 2.1, 0.75, 1.45), dark);
  face.scale.copy(skull.scale); head.add(face);

  const eyes = [];
  const eyeGlow = new THREE.MeshBasicMaterial({ color: 0x9ef0ff });
  for (const s of [-1, 1]) {
    const eye = new THREE.Group(); eye.position.set(s * 0.06, 0.015, 0.162); head.add(eye);
    const iris = new THREE.Mesh(new THREE.CircleGeometry(0.03, 32), eyeGlow);
    iris.scale.y = 1.25; eye.add(iris);
    const shine = new THREE.Mesh(new THREE.CircleGeometry(0.009, 16), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    shine.position.set(s * -0.008 + 0.006, 0.014, 0.001); eye.add(shine);
    eye.rotation.y = s * 0.36;
    eyes.push(eye);
  }
  const mouth = new THREE.Mesh(new THREE.CircleGeometry(0.018, 24), new THREE.MeshBasicMaterial({ color: 0x9ef0ff }));
  mouth.position.set(0, -0.06, 0.165); mouth.scale.set(1.3, 0.25, 1); head.add(mouth);
  for (const s of [-1, 1]) {
    const cheek = new THREE.Mesh(new THREE.CircleGeometry(0.018, 20), new THREE.MeshBasicMaterial({ color: 0xff9eb5, transparent: true, opacity: 0.7 }));
    cheek.position.set(s * 0.105, -0.035, 0.14); cheek.rotation.y = s * 0.65; head.add(cheek);
    const ear = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.045, 0.03, 24), accent);
    ear.rotation.z = Math.PI / 2; ear.position.set(s * 0.182, 0, 0); head.add(ear);
  }
  // sprout on top: the "bud"
  const sprout = new THREE.Group(); sprout.position.y = 0.16; head.add(sprout);
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.008, 0.07, 8), leafMat); stem.position.y = 0.035; sprout.add(stem);
  const leafShape = new THREE.Shape();
  leafShape.moveTo(0, 0); leafShape.quadraticCurveTo(0.04, 0.03, 0.08, 0); leafShape.quadraticCurveTo(0.04, -0.025, 0, 0);
  const leafGeo = new THREE.ShapeGeometry(leafShape, 8);
  for (const s of [-1, 1]) {
    const leaf = new THREE.Mesh(leafGeo, leafMat);
    leaf.position.y = 0.07; leaf.rotation.y = s > 0 ? 0 : Math.PI; leaf.rotation.z = 0.5; sprout.add(leaf);
  }

  root.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });

  // eye camera: what B.U.D sees
  const eyeCam = new THREE.PerspectiveCamera(95, 1, 0.03, 30);
  eyeCam.position.set(0, 0.015, 0.17);
  eyeCam.rotation.y = Math.PI; // cameras look down -z, head faces +z
  head.add(eyeCam);
  // two real eyes (stereo): index 0 = B.U.D's left eye (+x), 1 = right eye
  const eyeCams = [1, -1].map(s => {
    const c = new THREE.PerspectiveCamera(100, 1, 0.02, 30);
    c.position.set(s * 0.06, 0.015, 0.165);
    c.rotation.set(0, Math.PI - s * 0.1, 0); // slight outward turn, like real eyes
    c.layers.enable(1); // he can see the caregiver's avatar
    head.add(c);
    return c;
  });

  // physics: a real body that can fall, be carried and crawl. Stays upright (like sitting).
  const body = new CANNON.Body({ mass: 9, material: mats.soft, fixedRotation: true, linearDamping: 0.5, allowSleep: false });
  body.addShape(new CANNON.Sphere(0.17), new CANNON.Vec3(0, 0.17, 0));
  body.addShape(new CANNON.Sphere(0.15), new CANNON.Vec3(0, 0.5, 0));
  body.position.set(root.position.x, 0.02, root.position.z);
  world.addBody(body);
  body.isBud = true;

  const state = {
    asleep: false, eyeOpen: 1, blinkT: 2 + Math.random() * 3, mouthOpen: 0,
    attention: null, attentionT: 0, yaw: 0, pitch: 0, touchT: 0,
    heading: root.rotation.y, carried: false, motor: null, onGround: true, cry: 0,
  };

  const tmp = new THREE.Vector3();
  const invRoot = new THREE.Matrix4();
  const lim = (x) => Math.max(-1, Math.min(1, x || 0));

  // used only when his brain isn't connected (simple idle look-around)
  function orientToward(point, strength = 1) { state.attention = point.clone(); state.attentionT = 2.5 * strength; }

  function setCarried(on) {
    state.carried = on;
    body.type = on ? CANNON.Body.KINEMATIC : CANNON.Body.DYNAMIC;
    body.velocity.set(0, 0, 0);
    body.updateMassProperties();
    body.wakeUp();
  }
  function carryTo(p, facingYaw) {
    body.position.set(p.x, p.y, p.z);
    state.heading += Math.atan2(Math.sin(facingYaw - state.heading), Math.cos(facingYaw - state.heading)) * 0.2;
  }

  function update(dt, t) {
    const m = state.motor;
    // breathing
    const breath = Math.sin(t * (state.asleep ? 1.4 : 2.2)) * 0.5 + 0.5;
    torso.scale.set(1 + breath * 0.015, 1 + breath * 0.02, 1 + breath * 0.015);
    neck.position.y = 0.36 + breath * 0.004;

    // movement from his motor cortex: crawl/scoot and turn (random at first: motor babbling)
    state.onGround = Math.abs(body.velocity.y) < 0.05;
    if (m && !state.carried && !state.asleep) {
      const turn = Math.abs(m.turn) > 0.12 ? m.turn : 0;
      state.heading += turn * 0.9 * dt; // + = his left
      if (state.onGround) {
        const c = Math.abs(m.crawl) > 0.15 ? lim(m.crawl) : 0;
        const sp = c * (c > 0 ? 0.22 : 0.08);
        body.velocity.x += (Math.sin(state.heading) * sp - body.velocity.x) * Math.min(1, dt * 6);
        body.velocity.z += (Math.cos(state.heading) * sp - body.velocity.z) * Math.min(1, dt * 6);
      }
    }
    root.position.set(body.position.x, body.position.y - 0.0, body.position.z);
    root.rotation.y = state.heading;

    // blinking
    let targetOpen = state.asleep ? 0 : 1;
    state.blinkT -= dt;
    if (!state.asleep && state.blinkT < 0) {
      if (state.blinkT < -0.14) state.blinkT = 2 + Math.random() * 4;
      else targetOpen = 0;
    }
    state.eyeOpen += (targetOpen - state.eyeOpen) * Math.min(1, dt * (state.asleep ? 3 : 30));
    for (const e of eyes) e.scale.y = Math.max(0.06, state.eyeOpen);

    // head: from his brain (headYaw/headPitch), or idle drift without a brain
    let ty, tp;
    if (m) { ty = lim(m.headYaw) * 1.1; tp = -lim(m.headPitch) * 0.55; }
    else {
      ty = Math.sin(t * 0.3) * 0.25; tp = Math.sin(t * 0.21) * 0.08;
      if (state.attention && state.attentionT > 0 && !state.asleep) {
        state.attentionT -= dt;
        invRoot.copy(root.matrixWorld).invert();
        tmp.copy(state.attention).applyMatrix4(invRoot).sub(new THREE.Vector3(0, 0.51, 0));
        ty = THREE.MathUtils.clamp(Math.atan2(tmp.x, tmp.z), -1.2, 1.2);
        tp = THREE.MathUtils.clamp(-Math.atan2(tmp.y, Math.hypot(tmp.x, tmp.z)), -0.6, 0.5);
      }
    }
    if (state.asleep) { ty = 0.1; tp = 0.35; }
    const k = Math.min(1, dt * 5);
    state.yaw += (ty - state.yaw) * k; state.pitch += (tp - state.pitch) * k;
    neck.rotation.set(state.pitch, state.yaw, state.asleep ? 0.15 : 0);

    // mouth follows the voice box and jaw
    const mo = Math.max(state.mouthOpen, m && !state.asleep ? Math.max(0, lim(m.jaw)) * 0.4 : 0);
    mouth.scale.set(1.3 - mo * 0.3, 0.25 + mo * 1.2, 1);

    // arms and hands from his motor cortex (+ a wiggle when touched)
    state.touchT = Math.max(0, state.touchT - dt);
    const wig = state.touchT > 0 ? Math.sin(t * 22) * 0.3 * state.touchT : 0;
    const a = m && !state.asleep ? [lim(m.armL), lim(m.armR)] : [0, 0];
    const hnd = m && !state.asleep ? [lim(m.handL), lim(m.handR)] : [0, 0];
    arms.forEach((arm, i) => {
      const s = i ? 1 : -1;
      arm.rotation.x += (-a[i] * 1.3 - arm.rotation.x) * k;
      arm.rotation.z += ((s * 0.1) + s * Math.max(0, -a[i]) * 0.4 + (i ? -wig : wig) - arm.rotation.z) * k;
      arm.children[1].scale.setScalar(1 - Math.max(0, hnd[i]) * 0.3);
    });

    sprout.rotation.z = Math.sin(t * 1.7) * 0.08;
  }

  const headWorld = new THREE.Vector3();
  return {
    root, head, eyeCam, eyeCams, body, state, update, orientToward, setCarried, carryTo,
    headPosition() { return head.getWorldPosition(headWorld); },
    hands, // [left, right] hand meshes (for touch and gripping)
    handClosed(i) { const m = state.motor; return m && !state.asleep ? lim(i ? m.handR : m.handL) : 0; },
    meshes: [skull, face, belly, bib],
  };
}
