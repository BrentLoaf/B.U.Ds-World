import * as THREE from 'three';

// Your body in the room, so B.U.D has a caregiver to look at. You don't see it yourself
// (it is on layer 1, which only his eyes render). The face is drawn: light skin, dark eyes
// and mouth, the pattern newborns are drawn to. It blinks, glances around and talks.
export function createAvatar(scene) {
  const root = new THREE.Group();
  scene.add(root);
  const skinC = '#f2c9a5';
  const cloth = new THREE.MeshStandardMaterial({ color: 0x5b7bd5, roughness: 0.8 });
  const skin = new THREE.MeshStandardMaterial({ color: skinC, roughness: 0.7 });
  const hairM = new THREE.MeshStandardMaterial({ color: 0x3b2a20, roughness: 0.9 });

  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.55, 8, 16), cloth);
  torso.position.y = 1.0; root.add(torso);
  for (const s of [-1, 1]) {
    const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.08, 0.6, 6, 12), new THREE.MeshStandardMaterial({ color: 0x2d3447 }));
    leg.position.set(s * 0.1, 0.4, 0); root.add(leg);
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.5, 6, 12), cloth);
    arm.position.set(s * 0.28, 1.05, 0); arm.rotation.z = s * 0.12; root.add(arm);
  }
  const neck = new THREE.Group(); neck.position.y = 1.5; root.add(neck);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.15, 32, 24), skin);
  head.scale.set(0.95, 1.1, 1); neck.add(head);
  const hair = new THREE.Mesh(new THREE.SphereGeometry(0.155, 32, 24, 0, Math.PI * 2, 0, 1.25), hairM);
  hair.scale.copy(head.scale); hair.rotation.x = 0.35; neck.add(hair);

  // drawn face on a canvas
  const cv = document.createElement('canvas'); cv.width = cv.height = 256;
  const g = cv.getContext('2d');
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping; tex.repeat.x = -1; // sphere UVs run right-to-left seen from the front
  const face = new THREE.Mesh(new THREE.SphereGeometry(0.151, 32, 24, Math.PI / 2 - 1.0, 2.0, 0.7, 1.55),
    new THREE.MeshStandardMaterial({ map: tex, roughness: 0.7 }));
  face.scale.copy(head.scale); neck.add(face);

  const S = { blink: 0, blinkT: 2, lookX: 0, lookY: 0, lookT: 0, tx: 0, ty: 0, talk: 0, mouth: 0 };
  function draw() {
    g.fillStyle = skinC; g.fillRect(0, 0, 256, 256);
    const ex = 128 + S.lookX * 7, ey = 100 + S.lookY * 5;
    // eyebrows
    g.strokeStyle = '#3b2a20'; g.lineWidth = 7; g.lineCap = 'round';
    for (const s of [-1, 1]) { g.beginPath(); g.moveTo(128 + s * 28, 70); g.quadraticCurveTo(128 + s * 45, 60, 128 + s * 62, 70); g.stroke(); }
    // eyes
    for (const s of [-1, 1]) {
      const cx = 128 + s * 45;
      const open = 1 - S.blink;
      g.fillStyle = '#fff'; g.beginPath(); g.ellipse(cx, 100, 19, 14 * open + 0.5, 0, 0, 7); g.fill();
      if (open > 0.2) { g.fillStyle = '#2a1c14'; g.beginPath(); g.arc(cx + (ex - 128), ey, 10 * Math.min(1, open * 1.3), 0, 7); g.fill(); }
      g.strokeStyle = '#3b2a20'; g.lineWidth = 3; g.beginPath(); g.ellipse(cx, 100, 19, 14 * open + 0.5, 0, Math.PI, 0); g.stroke();
    }
    // nose
    g.strokeStyle = '#c99a78'; g.lineWidth = 4; g.beginPath(); g.moveTo(128, 112); g.quadraticCurveTo(120, 140, 132, 146); g.stroke();
    // mouth: a smile that opens when talking
    const mo = S.mouth;
    g.fillStyle = '#5a1f22';
    g.beginPath(); g.ellipse(128, 178, 30 - mo * 6, 6 + mo * 18, 0, 0, Math.PI * 2); g.fill();
    if (mo < 0.15) { g.strokeStyle = '#5a1f22'; g.lineWidth = 5; g.beginPath(); g.arc(128, 160, 32, 0.25 * Math.PI, 0.75 * Math.PI); g.stroke(); }
    tex.needsUpdate = true;
  }
  draw();

  root.traverse(o => { o.layers.set(1); });
  const target = new THREE.Vector3();
  let drawT = 0;
  return {
    root,
    // level: 0..1 how much you're talking right now
    update(dt, pos, yaw, pitch, level, lookAt) {
      root.position.set(pos.x, pos.y, pos.z);
      root.rotation.y = yaw + Math.PI; // avatar faces +z by default; you face -z
      neck.rotation.x = -pitch * 0.7;
      S.blinkT -= dt;
      if (S.blinkT < 0) { S.blink = 1; if (S.blinkT < -0.12) { S.blinkT = 2 + Math.random() * 4; S.blink = 0; } } else S.blink = 0;
      S.lookT -= dt;
      if (S.lookT < 0) {
        S.lookT = 0.8 + Math.random() * 2.5;
        if (lookAt && Math.random() < 0.7) {
          target.copy(lookAt); neck.worldToLocal(target);
          S.tx = Math.max(-1, Math.min(1, target.x * 3)); S.ty = Math.max(-1, Math.min(1, -target.y * 3));
        } else { S.tx = Math.random() * 2 - 1; S.ty = Math.random() * 1.2 - 0.6; }
      }
      S.lookX += (S.tx - S.lookX) * Math.min(1, dt * 12); S.lookY += (S.ty - S.lookY) * Math.min(1, dt * 12);
      S.talk = level;
      const want = level > 0.02 ? Math.min(1, level * 8) * (0.5 + 0.5 * Math.sin(performance.now() / 70)) : 0;
      S.mouth += (want - S.mouth) * Math.min(1, dt * 20);
      drawT -= dt;
      if (drawT < 0) { drawT = 1 / 20; draw(); }
    },
  };
}
